import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import {RoofProfiles} from "../lowtide/game/city/roof-profile.js";
import {WindowSkyline} from "../lowtide/game/city/skyline.js";
import {interiorRooms,setRoomDetail} from "../lowtide/game/city/build.js";

function block(x,z,h,base=0,r=5,angle=0) {
  const c=Math.cos(angle), s=Math.sin(angle);
  const pts=[[-r,-r],[r,-r],[r,r],[-r,r]].map(([u,v])=>({x:x+u*c-v*s,z:z+u*s+v*c}));
  return {pts,h,base};
}
const pixel=(job,row,col)=>Array.from(job.data.slice(row*1024+4*col,row*1024+4*col+4));

test("roof rows exclude their own building and keep both a near facade and a distant tower",()=>{
  const job=new RoofProfiles([block(0,0,120),block(30,0,7,3),block(80,0,82),block(0,-290,92)]);
  while(job.next<4) job.row();
  assert.deepEqual(pixel(job,0,0),[25,10,75,82]);
  assert.deepEqual(pixel(job,0,255),pixel(job,0,0),"direction wraps at +x");
  assert.deepEqual(pixel(job,0,192),[0,0,0,0],"beyond reflection range");
  assert.deepEqual(pixel(job,0,65),[0,0,0,0]);
  assert.deepEqual(pixel(job,1,128),[25,120,25,120]);
  assert.deepEqual(pixel(job,3,0),[0,0,0,0]);
});

test("rotated lots preserve the visible wall depth and the four compass directions",()=>{
  const job=new RoofProfiles([block(0,0,10),block(0,50,20,0,10,Math.PI/4),
    block(0,-40,13),block(-60,0,18),block(25,0,11)]);
  job.row();
  assert.deepEqual(pixel(job,0,64),[36,20,36,20]);
  assert.deepEqual(pixel(job,0,192),[35,13,35,13]);
  assert.deepEqual(pixel(job,0,128),[55,18,55,18]);
  assert.deepEqual(pixel(job,0,0),[20,11,20,11]);
});

test("low presets skip the texture, a downgrade suspends the job, re-enabling reuses the same map",()=>{
  const buildings=[block(0,0,10),block(60,0,44)];
  const view=new WindowSkyline(), pending=[];
  view.schedule=fn=>pending.push(fn);
  const {uRoofMix,uRoofScale,uRoofProfile}=view.uniforms;
  view.enable(buildings,false);
  assert.equal(view.job,null);
  assert.equal(pending.length,0);
  view.enable(buildings,true);
  view.enable(buildings,true);
  assert.equal(pending.length,1);
  view.enable(buildings,false);
  pending.shift()();
  assert.equal(view.job.next,0);
  assert.equal(uRoofMix.value,0);
  assert.equal(uRoofProfile.value,null);
  view.enable(buildings,true);
  while(pending.length) pending.shift()();
  const texture=uRoofProfile.value;
  assert.ok(texture.isDataTexture);
  assert.equal(texture.image.data.byteLength,2048);
  assert.equal(texture.wrapS,T.RepeatWrapping);
  assert.equal(texture.type,T.UnsignedByteType);
  assert.equal(uRoofScale.value,.5);
  assert.equal(view.job,null);
  view.update(.25);
  assert.equal(uRoofMix.value,.5);
  view.update(2);
  assert.equal(uRoofMix.value,1);
  view.enable(buildings,false);
  view.update(1);
  assert.equal(uRoofMix.value,0);
  view.enable(buildings,true);
  assert.equal(pending.length,0);
  assert.equal(uRoofProfile.value,texture);
  texture.dispose();
});

test("both window shaders share the profile and only the full mode includes the shop renderer",()=>{
  const skyline=new WindowSkyline();
  const tile={cells:[4,4],room:[4,3.5,4.5]};
  for (const mode of ["simple","full"]){
    setRoomDetail(mode);
    const m=new T.MeshLambertMaterial();
    interiorRooms(m,tile,skyline);
    const shader={...T.ShaderLib.lambert,uniforms:{}};
    m.onBeforeCompile(shader);
    assert.equal(shader.uniforms.uRoofMix,skyline.uniforms.uRoofMix);
    assert.equal(shader.fragmentShader.includes("bool shopRoom("),mode==="full");
    assert.equal(shader.fragmentShader.includes("uRooms;"),mode==="full");
    assert.equal(shader.vertexShader.match(/attribute float aBld/g).length,1);
    assert.equal(shader.fragmentShader.match(/varying float vBld/g).length,1);
    assert.ok(shader.fragmentShader.includes("windowLight(ray"));
    m.dispose();
  }
});

test("a stale worker cannot upload a profile after downgrade and worker failure uses idle work",()=>{
  const previous=globalThis.Worker;
  try {
    const workers=[];
    globalThis.Worker=class {
      constructor(url){assert.ok(url.pathname.endsWith("/roof-profile.js"));workers.push(this);}
      postMessage(buildings){this.count=buildings.length;}
      terminate(){this.stopped=true;}
    };
    const buildings=[block(0,0,11),block(40,0,22)];
    const view=new WindowSkyline(), pending=[];
    view.schedule=fn=>pending.push(fn);
    view.enable(buildings,true);
    view.enable(buildings,true);
    assert.equal(workers.length,1);
    assert.equal(workers[0].count,2);
    view.enable(buildings,false);
    assert.ok(workers[0].stopped);
    view.enable(buildings,true);
    workers[0].onmessage({data:new Uint8Array(2048)});
    assert.equal(view.uniforms.uRoofProfile.value,null);
    assert.equal(view.worker,workers[1]);
    workers[1].onerror();
    assert.ok(workers[1].stopped);
    assert.equal(pending.length,1);
    while(pending.length) pending.shift()();
    const map=view.uniforms.uRoofProfile.value;
    assert.equal(map.image.width,256);
    assert.equal(map.image.height,2);
    assert.deepEqual(Array.from(map.image.data.slice(0,4)),[35,22,35,22]);
    map.dispose();
  } finally {
    if(previous===undefined) delete globalThis.Worker;
    else globalThis.Worker=previous;
  }
});
