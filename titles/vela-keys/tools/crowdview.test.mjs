import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { HOLLIS, randomPerson } from "../lowtide/game/human.js?v=dev";
import { BONE_DEFS, computeMetrics, buildBodyGeometry, buildHeadGeometry, buildOutfitGeometry,
  buildShoesGeometry, buildHairGeometry } from "../lowtide/game/ps1char_geo.js?v=dev";
import { OUTFIT_DEFS } from "../lowtide/game/ps1char_tex.js?v=dev";
import { seeded } from "../lowtide/lge/runtime.js?v=dev";
import { walkingMesh, closeDetail, poseDue, CrowdView } from "../lowtide/game/crowdview.js?v=dev";

test("each wardrobe builds one smaller skinned mesh with valid attachments", () => {
  const rng = seeded(93);
  for (const outfit of Object.keys(OUTFIT_DEFS)) {
    const p={...randomPerson(rng),outfit};
    const m=computeMetrics(p);
    m.lite=true;
    const full = [buildBodyGeometry(m,outfit),buildHeadGeometry(m),buildOutfitGeometry(m,outfit),
      buildShoesGeometry(m),buildHairGeometry(m,p.hair)].filter(Boolean);
    const geo = walkingMesh(p);
    const {color,position,normal,skinWeight,skinIndex}=geo.attributes;
    assert.ok(geo.index.count < full.reduce((n,g)=>n+g.index.count,0)*.35, outfit);
    assert.equal(geo.groups.length,0);
    assert.equal(position.count,color.count);
    assert.ok(geo.index.array.every(i=>i<position.count));
    assert.ok(skinIndex.array.every(i=>i<BONE_DEFS.length));
    for (const attr of [position,color,normal,skinWeight]) assert.ok(attr.array.every(Number.isFinite));
    for (let i=0;i<position.count;i++) {
      const w=new T.Vector4().fromBufferAttribute(skinWeight,i);
      assert.ok(Math.abs(w.x+w.y+w.z+w.w-1)<1e-5);
    }
    geo.computeBoundingBox();
    assert.ok(Math.abs(geo.boundingBox.max.y-m.H)<.05);
    assert.ok(Math.abs(geo.boundingBox.min.y)<.025);
  }
});

function setup() {
  const scene=new T.Scene();
  const cam=new T.PerspectiveCamera(70,16/9,.2,500);
  const p=HOLLIS;
  const h={p,lite:true,height:computeMetrics(p).H,group:new T.Group(),parts:{}};
  const part=()=>new T.SkinnedMesh(new T.BoxGeometry(),new T.MeshLambertMaterial());
  const head=part(), hat=part(), body=h.body=part();
  hat.visible=false;
  h.group.add(body,head,hat);
  scene.add(h.group);
  h.group.position.set(0,0,-22);
  const pd={h}, list=[pd];
  const view=new CrowdView(list);
  function begin(tier=2) {
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    const frustum=new T.Frustum().setFromProjectionMatrix(new T.Matrix4()
      .multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse));
    view.begin(list,cam,frustum,432,tier);
  }
  return {cam,pd,view,begin,body,head,hat};
}

test("zoom, quality and hysteresis control detail while the original hierarchy survives",()=>{
  const {cam,pd,view,begin,body,head,hat}=setup();
  const original=body.geometry, material=body.material;
  begin();
  assert.equal(view.compact,1);
  assert.notEqual(body.geometry,original);
  assert.ok(!head.visible && !hat.visible && body.visible);
  view.restore();
  assert.equal(body.geometry,original);
  assert.equal(body.material,material);
  assert.ok(head.visible && !hat.visible);
  const edge=432*cam.projectionMatrix.elements[5]*.5*pd.h.height/62;
  pd.h.group.position.z=-edge;
  begin();
  assert.equal(view.compact,1);
  view.restore();
  cam.zoom=3;
  begin();
  assert.equal(view.compact,0);
  view.restore();
  cam.zoom=1;
  begin();
  assert.equal(view.compact,0);
  view.restore();
  pd.h.group.position.z=-13;
  begin(0);
  assert.equal(view.compact,0);
  view.restore();
});

test("culling is temporary and leaves passenger, wounded and ragdoll poses alone",()=>{
  const {pd,view,begin}=setup(), g=pd.h.group;
  g.position.z=24;
  begin();
  assert.equal(view.culled,1);
  assert.equal(g.visible,false);
  view.restore();
  assert.ok(g.visible);
  for (const k of ["inCar","carried","stowedIn","rag","held","getup","blend"]) {
    pd[k]={}; begin();
    assert.equal(view.culled,0,k);
    view.restore();
    delete pd[k];
  }
  g.position.z=-24;
  pd.wounds=[{}];
  begin();
  assert.equal(view.compact,0);
  view.restore();
  g.visible=false;
  begin(); view.restore();
  assert.equal(g.visible,false);
});

test("nearby poses update every frame and distant walkers get a pose at least every third frame",()=>{
  for (let tier=0;tier<3;tier++) for (let index=0;index<15;index++) {
    for (let i=0;i<30;i+=3) {
      const frames=[i,i+1,i+2];
      assert.ok(frames.every(n=>poseDue(tier,6,n,index)));
      for (const d of [18,40,55,110]) assert.ok(frames.some(n=>poseDue(tier,d,n,index)));
    }
  }
});

test("close detail uses the same rig and restores the original face, body and shoes",()=>{
  const {pd,view,begin,body,head}=setup();
  pd.h.group.position.z=-3;
  const outfit=new T.SkinnedMesh(), shoes=new T.SkinnedMesh();
  pd.h.group.add(outfit,shoes);
  pd.h.parts={head:{mesh:head},outfit:{mesh:outfit},shoes:{mesh:shoes}};
  const original=[body.geometry,head.geometry,outfit.geometry,shoes.geometry];
  const face=head.material.map=new T.Texture();
  const detailed=new T.Texture();
  const m=view.models.get(pd.h);
  const jobs=[];
  view.schedule=fn=>jobs.push(fn);
  begin(2); view.restore();
  assert.equal(jobs.length,0);
  begin(0); view.restore();
  begin(0); view.restore();
  assert.equal(jobs.length,1);
  begin(1); view.restore();
  jobs[0]();
  assert.equal(m.detail,null,"stepping down cancels pending work");
  m.detail=closeDetail(pd.h,()=>detailed);
  begin(0);
  assert.equal(view.detailed,1);
  assert.equal(head.material.map,detailed);
  assert.notEqual(body.geometry,original[0]);
  assert.notEqual(shoes.geometry,original[3]);
  view.restore();
  assert.equal(head.material.map,face);
  for (const [i,part] of [body,head,outfit,shoes].entries()) assert.equal(part.geometry,original[i]);
  begin(1);
  assert.equal(view.detailed,0);
  assert.equal(body.geometry,original[0]);
  view.restore();
});

test("pose staggering preserves at least 15 pose updates per second at 30 and 60 Hz",()=>{
  for (const fps of [30,60]) for (let i=0;i<15;i++) {
    let count=0;
    for (let frame=0;frame<fps;frame++) count+=Number(poseDue(2,55,frame,i,1/fps));
    assert.ok(count>=15);
  }
});

test("frame sampler counts only submitted frames and splits the shadow and crowd counters",async()=>{
  const times=[0,16,33,83,100], indices=[0,0,1,2,3];
  let i=-1;
  const renderer={info:{memory:{}},getContext:()=>({
    getExtension:()=>null,getParameter:()=>"Test",isContextLost:()=>false
  })};
  const game={__gfx:{renderer},work:()=>0,info:()=>({
    frame:indices[i],calls:70,tris:1100,pressure:0,
    sunCalls:4,sunTris:155,compactWalkers:indices[i],detailedWalkers:2,culledWalkers:3
  })};
  const window={__lowtide:game};
  runInNewContext(readFileSync(new URL("frame-sample.js",import.meta.url),"utf8"),{
    window,document:{hidden:false},innerWidth:1280,innerHeight:720,performance:{},
    requestAnimationFrame:fn=>fn(times[++i])
  });
  const result=await window.sampleVelaFrames(3);
  assert.equal(result.fps,30);
  assert.equal(result.slowFramePercent,33.33);
  assert.equal(result.compactWalkers.mean,2);
  assert.equal(result.detailedWalkers.mean,2);
  assert.equal(result.culledWalkers.mean,3);
  assert.equal(result.calls,70);
  assert.equal(result.sunCalls,4);
  assert.equal(result.sunTriangles,155);
});
