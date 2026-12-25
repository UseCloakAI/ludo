import { test } from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { SurfaceView } from "../lowtide/game/city/batches.js";
import { DrawTimer, FrameBudget, HighScale, PropView, renderSize } from "../lowtide/game/graphics.js";
import { DriverSurface, steerToward } from "../lowtide/game/handling.js";
import { MODELS, distantBody, distantWheel } from "../lowtide/game/carmodels.js";
import { Player } from "../lowtide/game/player.js";

test("camera cuts rebuild only visible runs, including large edge triangles and aerial views",()=>{
  const mesh=new T.Mesh(new T.BufferGeometry().setAttribute("position",new T.Float32BufferAttribute([
    -1,0,-8, 1,0,-8, 0,1,-8,
    0,0,110, 1,0,110, 1,1,110,
    0,0,-500, 1,0,-500, 1,1,-500,
    0,0,-20, 195,0,-20, 195,5,-20
  ],3)));
  const view=new SurfaceView([mesh]),cam=new T.PerspectiveCamera(60,1,.1,1000);
  const geo=mesh.geometry;
  view.update(cam,2,false);
  assert.equal(geo.drawRange.count,6);
  const version=geo.index.version;
  view.update(cam,2,false);
  assert.equal(geo.index.version,version);
  cam.rotation.y=Math.PI;
  view.update(cam,2,false);
  assert.equal(geo.drawRange.count,3);
  assert.deepEqual([...geo.index.array.slice(0,3)],[3,4,5]);
  cam.rotation.y=0;
  view.update(cam,2,true);
  assert.equal(geo.drawRange.count,9);
  cam.position.x=4200;
  view.update(cam,0,false);
  assert.equal(mesh.visible,false);
});

test("compacting instances preserves source slots and updates a changed colour or transform",()=>{
  const scene=new T.Scene(), m=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshBasicMaterial(),3);
  scene.add(m);
  m.setMatrixAt(0,new T.Matrix4().makeTranslation(0,0,-90));
  m.setMatrixAt(1,new T.Matrix4().makeTranslation(0,0,-10));
  m.setMatrixAt(2,new T.Matrix4().makeScale(0,0,0));
  m.setColorAt(1,new T.Color(1,0,0));
  const v=new PropView(scene,[m]),draw=v.groups[0].draw;
  const update=()=>v.update(new T.Frustum().setFromProjectionMatrix(new T.PerspectiveCamera().projectionMatrix),new T.Vector3(),40,false);
  update();
  assert.equal(draw.count,1);
  assert.equal(draw.instanceMatrix.array[14],-10);
  assert.equal(m.instanceMatrix.array[14],-90);
  assert.equal(draw.instanceColor.array[0],1);
  m.setColorAt(1,new T.Color(0,1,0));m.instanceColor.needsUpdate=true;
  update();
  assert.equal(draw.instanceColor.array[1],1);
  m.setMatrixAt(1,new T.Matrix4().makeTranslation(0,0,-20));m.instanceMatrix.needsUpdate=true;
  update();
  assert.equal(draw.instanceMatrix.array[14],-20);
  m.visible=false;
  update();
  assert.equal(draw.visible,false);
});

test("a changed prop beyond the submitted prefix returns with its new transform",()=>{
  const scene=new T.Scene(),m=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshBasicMaterial(),2);
  m.setMatrixAt(0,new T.Matrix4().makeTranslation(0,0,-6));
  m.setMatrixAt(1,new T.Matrix4().makeTranslation(0,0,-20));
  const view=new PropView(scene,[m]),draw=view.groups[0].draw;
  const frustum=new T.Frustum().setFromProjectionMatrix(new T.PerspectiveCamera().projectionMatrix);
  const render=r=>view.update(frustum,new T.Vector3(),r,false);
  render(30);
  m.setMatrixAt(1,new T.Matrix4().makeTranslation(0,0,-22));
  m.instanceMatrix.needsUpdate=true;
  render(10);
  assert.equal(draw.count,1);
  render(30);
  assert.equal(draw.instanceMatrix.array[30],-22);
});

test("frame budget ignores long pauses, requires sustained recovery, caps size and preserves aspect",()=>{
  const b=new FrameBudget();
  for(let i=0;i<100;i++)b.sample(5000,false);
  assert.equal(b.pressure,0);
  for(let i=0;i<60;i++)b.sample(41,false);
  assert.equal(b.pressure,1);
  for(let i=0;i<239;i++)b.sample(33.33,true);
  assert.equal(b.pressure,1);
  b.sample(33,true);
  assert.equal(b.pressure,0);
  assert.deepEqual(renderSize(1366,768,2,0,true),{w:683,h:384});
  assert.equal(renderSize(3840,2160,0,0).h,1440);
  assert.equal(renderSize(1280,720,2,3).h,432);
  assert.deepEqual(renderSize(320,240,2,3),{w:320,h:240});
  assert.deepEqual(renderSize(0,0,2,3),{w:1,h:1});
});

test("GPU timing tolerates unsupported devices and discards disjoint queries",()=>{
  const absent=new DrawTimer({getExtension:()=>null});
  absent.begin();absent.end();
  const gl={getExtension:()=>({}),disjoint:false,getParameter:()=>gl.disjoint,
    isContextLost:()=>false,createQuery:()=>({}),beginQuery(){},endQuery(){},
    deleteQuery(){},QUERY_RESULT:1,getQueryParameter:(q,k)=>k===1?6500000:gl.ready};
  const timer=new DrawTimer(gl);
  for(let i=0;i<10;i++){timer.begin();timer.end();}
  assert.equal(timer.pending.length,6);
  gl.disjoint=true;timer.begin();timer.end();
  assert.equal(timer.ms,null);
  gl.ready=true;gl.disjoint=false;timer.begin();timer.end();
  assert.equal(timer.ms,6.5);
  assert.equal(timer.serial,1);
});

test("all distant vehicle silhouettes retain dimensions and finite buffers",()=>{
  for(const model of MODELS) {
    const g=distantBody(model);
    for(const attr of Object.values(g.attributes))assert.ok(attr.array.every(Number.isFinite),model.id);
    g.computeBoundingBox();
    const size=g.boundingBox.getSize(new T.Vector3());
    assert.ok(size.z>model.L*.85 && size.x>model.W*.9 && size.y>1,model.id);
    assert.ok(g.attributes.position.count/3<350);
  }
  assert.equal(distantWheel().attributes.position.count/3,50);
});

test("driver traction and rolling resistance ease between surfaces without airborne drag",()=>{
  const c={vx:10,vz:0}, road=new DriverSurface();
  for(let i=0;i<120;i++)road.apply(c,"sand",0,1/120);
  assert.ok(Math.abs(road.surface()-.64)<.001 && c.vx<8.4);
  const speed=c.vx;c.airT=.2;
  road.apply(c,"water",.9,.1);
  assert.equal(c.vx,speed);
  for(let i=0;i<120;i++)road.apply(c,"wood",1,1/120);
  assert.ok(Math.abs(road.surface()-.77)<.001);
  const turn=hz=>{
    let steer=0;
    for(let i=0;i<hz/2;i++)steer=steerToward(steer,.18,26,1/hz);
    return steer;
  };
  assert.ok(Math.abs(turn(30)-turn(120))<1e-6);
});

test("on-foot control buffers one landing jump and stops pushing into a wall",()=>{
  const world={spawn:{x:0,z:0,yaw:0},heightAt:()=>0,surfaceAt:()=>"wood",
    grid:{resolve:p=>{p.z=Math.max(-.5,p.z);}}};
  const p=new Player(new T.Scene(),world);
  p.animate=()=>{};
  const input={down:(...keys)=>keys.includes("Space")};
  p.pos.y=.01;p.ground=false;p.vel.y=-2;
  p.update(1/30,input,0);
  assert.ok(p.ground);
  p.update(1/30,input,0);
  assert.ok(!p.ground && p.vel.y>0);
  for(let i=0;i<48;i++)p.update(1/30,input,0);
  assert.ok(p.ground && p.surface==="wood");
  input.down=(...keys)=>keys.includes("KeyW");
  for(let i=0;i<20;i++)p.update(1/30,input,0);
  assert.equal(p.pos.z,-.5);
  assert.equal(p.speed,0);
});

import { WEATHER_DEF } from "../lowtide/game/sky.js";
import { daylight, probe, puddleGLSL, surfaceSheen } from "../lowtide/game/city/surfaces.js";
import { makeBlit } from "../lowtide/game/ps1.js";
import { Boulevard } from "../lowtide/game/city/boulevard.js";

test("dry weather states stay completely dry while rain and storm wet streets", () => {
  for (const name of ["sunny", "overcast", "fog"]) {
    assert.equal(WEATHER_DEF[name].rain, 0, name);
    assert.equal(WEATHER_DEF[name].wet, 0, name);
  }
  assert.ok(WEATHER_DEF.rain.wet >= 0.8 && WEATHER_DEF.rain.rain > 0.5);
  assert.equal(WEATHER_DEF.storm.wet, 1.0);
});

test("reflection probe, road puddles, and post SSR contain no striped band artifacts", () => {
  assert.ok(!probe.includes("fract(ray.y*32"), "skyProbe must not draw striped horizontal tower bands");
  assert.ok(!probe.includes("floor(sector)"), "skyProbe must not draw angular fake tower slices");
  assert.ok(puddleGLSL.includes("streetPuddle"), "shared organic puddle helper is exported");

  const roadMat = surfaceSheen(new T.MeshLambertMaterial());
  const sh = { uniforms: {}, fragmentShader: "#include <opaque_fragment>" };
  roadMat.onBeforeCompile(sh);
  assert.equal(sh.uniforms.coastRain, daylight.coastRain);
  assert.ok(sh.fragmentShader.includes("streetPuddle("));
  assert.ok(sh.fragmentShader.includes("gl_FragColor.a = 1. - ssrPuddle;"));

  const blit = makeBlit();
  const frag = blit.mat.fragmentShader;
  assert.ok(!frag.includes("sin(vUv.y*res.y*2.4)"), "wetStreet must not apply horizontal scanline ripples");
  assert.ok(frag.includes("dot(surfN,uUp)"), "wetStreet validates flat upward-facing surfaces");
  assert.ok(frag.includes("c.a<.97"), "wetStreet gates on road puddle alpha mask");
});

test("boulevard light reflections stay off on dry nights and enable smoothly in rain", () => {
  const prevDoc = globalThis.document;
  const ctxStub = new Proxy({}, { get: () => () => {} });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctxStub }) };
  try {
    const world = {
      districtAt: () => "downtown",
      heightAt: () => 0,
      entrances: [{ x: 4, z: 0, yaw: 0, frame: true, face: "front", seed: 1 }],
      props: { lamps: [{ x: 0, z: 6, dx: 0, dz: 1, i: 0, broken: false }] },
      lanes: []
    };
    const b = new Boulevard(new T.Scene(), world);
    assert.ok(!b.spill.material.fragmentShader.includes("fract(52."), "spill shader must not emit wavy moire stripes");
    assert.ok(b.spill.material.fragmentShader.includes("streetPuddle("));
    assert.equal(b.spill.material.blendSrcAlpha, T.ZeroFactor, "spill blending must preserve RT puddle alpha");

    const cars = { all: () => [{ S: { hl: 2.1 }, lightsOn: true, x: 0, y: 0, z: 12, a: Math.PI, brake: true }] };
    const eye = new T.Vector3(0, 2, 0);

    // Dry night: zero light-spill reflection decals
    b.update(0.1, eye, { wetness: 0, rainLevel: 0, nightFactor: 1 }, 0, 0, false, false, cars);
    assert.equal(b.spill.count, 0);
    assert.equal(b.spill.visible, false);

    // Wet rainy night: puddle-masked reflections active
    b.wet = null;
    b.next = 0;
    b.update(0.1, eye, { wetness: 0.85, rainLevel: 0.72, nightFactor: 1 }, 0, 0, false, false, cars);
    assert.ok(b.spill.count > 0);
    assert.equal(b.spill.visible, true);

    // Clearing weather back to dry immediately turns off decals once moisture drops
    b.wet = 0.04;
    b.update(0.1, eye, { wetness: 0, rainLevel: 0, nightFactor: 1 }, 0, 0, false, false, cars);
    assert.equal(b.spill.count, 0);
    assert.equal(b.spill.visible, false);
  } finally {
    globalThis.document = prevDoc;
  }
});

test("manual limits detect missed frames without penalizing scheduled skips",()=>{
  const b=new FrameBudget();
  for(let i=0;i<60;i++)b.sample(i%3===0?1000/30:1000/60,false,45);
  assert.equal(b.pressure,0);
  for(let i=0;i<60;i++)b.sample(i===8?750:1000/30,false,30);
  assert.equal(b.pressure,0);
  for(let i=0;i<60;i++)b.sample(50,false,20);
  assert.equal(b.pressure,0);
  for(let i=0;i<60;i++)b.sample(50,false,30);
  assert.equal(b.pressure,1);
  for(let i=0;i<240;i++)b.sample(1000/30,false,30);
  assert.equal(b.pressure,0);
  assert.ok(renderSize(3840,2160,2,3).h<renderSize(3840,2160,2,1).h);
});

test("contact patches follow wheel positions, cache stationary samples and pull towards sand",()=>{
  const c={x:0,z:0,a:0,vx:0,vz:15,om:0,m:{axle:[1.35,-1.3]},
    S:{wx:[.8,-.8,.8,-.8],mass:1500,track:1.6,Iz:2200}};
  const env=new DriverSurface();
  let reads=0;
  const surface=(x,z)=>{reads++;return x>0?"sand":"road";};
  for(let i=0;i<120;i++)env.apply(c,surface,0,1/120);
  assert.equal(reads,4);
  assert.ok(c.om>0 && c.vz<15 && c.vz>12);
  assert.ok(Math.abs(env.grip-.82)<.001);
  assert.equal(env.wheelGrip[1],1);
  assert.ok(env.wheelGrip[2]<.641);
  c.a=Math.PI/2;
  env.apply(c,surface,0,1/120);
  assert.deepEqual(env.kinds,["sand","sand","road","road"]);
  c.x=-5;
  env.apply(c,surface,0,1/120);
  assert.deepEqual(env.kinds,["road","road","road","road"]);
  assert.equal(reads,12);
});

test("tyre marks use wheel contacts, break across jumps, wrap and fade", async()=>{
  const {TyreTracks}=await import("../lowtide/game/tyretracks.js");
  const tracks=new TyreTracks(new T.Scene(),8);
  const env={wetness:0,kinds:["road","road","road","road"]};
  const c={x:0,z:0,a:0,vx:0,vz:10,wy:[.1,.1,.1,.1],slipR:1,
    m:{axle:[1,-1]},S:{wx:[1,-1,1,-1],R:.3}};
  const advance=()=>{c.z+=.6;tracks.update(c,env,1/30,false);};
  advance(); advance();
  assert.equal(tracks.count,2);
  assert.ok(Math.abs(tracks.data.array[1]-.122)<.0001);
  c.airT=.2; advance(); c.airT=0; advance();
  assert.equal(tracks.count,2);
  c.z=90; advance();
  assert.equal(tracks.count,2);
  for(let i=0;i<6;i++)advance();
  assert.equal(tracks.mesh.geometry.drawRange.count,48);
  assert.ok(tracks.data.array.every(Number.isFinite));
  tracks.update(null,env,17,true);
  assert.ok(!tracks.mesh.visible);
  c.slipR=0;
  env.kinds=["water","sand","water","road"];
  advance(); advance();
  assert.equal(tracks.count,15);
  assert.ok(tracks.mesh.visible);
});

test("the street scenery never draws stand-in people", () => {
  const prevDoc = globalThis.document;
  const ctxStub = new Proxy({}, { get: () => () => {} });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctxStub }) };
  try {
    const lane = { L: 60, pts: [{ x: 0, z: 20 }, { x: 0, z: 80 }], cum: [0, 60] };
    const world = { districtAt: () => "tideline", heightAt: () => 0, entrances: [], props: { lamps: [] }, lanes: [lane] };
    const b = new Boulevard(new T.Scene(), world), eye = new T.Vector3(0, 2, 0);
    for (let i = 0; i < 40; i++) b.update(0.1, eye, { wetness: .5, rainLevel: .4, nightFactor: .5 }, 0, 0, true, false, { all: () => [] });
    let drawn = 0;
    b.root.traverse(o => { if (o.isInstancedMesh && !b.market.getObjectById(o.id)) drawn += o.count; });
    assert.equal(drawn, 0, "an empty pavement stays empty");
  } finally { globalThis.document = prevDoc; }
});

import { Sight } from "../lowtide/game/sight.js";
test("a place counts as in sight only in view, in range and with nothing in the way", () => {
  const cam = new T.PerspectiveCamera(60, 16/9, .1, 500), look = (x, z) => { cam.position.set(0, 1.7, 0); cam.lookAt(x, 1.2, z); cam.updateMatrixWorld(true); };
  let wall = null;
  const grid = { hitInto(a, b, glass, out) { out.t = wall && b.z > wall ? (wall - a.z) / (b.z - a.z) : 1; return out; } };
  const s = new Sight({ heightAt: () => 0, grid });
  assert.equal(s.sees(0, 40, 150), false, "nothing has been drawn yet");
  look(0, 40); s.step(); s.note(cam);
  assert.equal(s.sees(0, 40, 150), true);
  assert.equal(s.sees(0, -40, 150), false, "behind the camera");
  assert.equal(s.sees(0, 160, 150), false, "past the draw distance");
  wall = 20; assert.equal(s.sees(0, 40, 150), false, "behind a building"); wall = null;
  // the last picture still counts until the next one; several cameras can share a step
  s.step(); assert.equal(s.sees(0, 40, 150), true);
  s.note(cam); look(0, -40); s.note(cam);
  assert.equal(s.sees(0, 40, 150) && s.sees(0, -40, 150), true);
  s.step(); s.note(cam); assert.equal(s.sees(0, 40, 150), false);
});

import { Fleet } from "../lowtide/game/carrender.js";
test("a car's crew are the game's own characters: full up close, light further off, none without one", () => {
  const f = new Fleet(new T.Scene()), geo = new T.BoxGeometry(), mat = new T.MeshLambertMaterial();
  const id = f.addRider("police", { near: [{ name: "head", geometry: geo, material: mat }, { name: "outfit", geometry: geo, material: mat }], far: geo });
  const cam = new T.PerspectiveCamera(60, 16/9, .1, 900); cam.position.set(0, 2, 0); cam.lookAt(0, 1, 50); cam.updateMatrixWorld(true);
  const car = (z, riders) => ({ m: MODELS[0], x: 0, y: 0, z, a: 0, active: true, riders, steer: 0, speed: 0, health: 100 });
  const r = f.riders[id];
  f.render([car(12, [id, id])], cam, 1/60); assert.deepEqual([r.near[0].im.count, r.near[1].im.count, r.far.im.count], [2, 2, 0]);
  f.render([car(50, [id])], cam, 1/60); assert.deepEqual([r.near[0].im.count, r.far.im.count], [0, 1]);
  f.render([car(12, null)], cam, 1/60); assert.deepEqual([r.near[0].im.count, r.far.im.count], [0, 0]);
  f.render(Array.from({ length: 11 }, () => car(50, [id])), cam, 1/60); assert.equal(r.far.im.count, 11, "a batch grows when it runs out of room");
});

test("High gives up pixels when frames run late, and takes them back when there is room",()=>{
  const s=new HighScale(), run=(ms,n,gpu)=>{for(let i=0;i<n;i++)s.sample(ms,gpu)};
  run(16.7,900); assert.equal(s.scale,1);
  run(400,200); assert.equal(s.scale,1);
  run(25,45); assert.equal(s.scale,.88); run(25,45*9); assert.equal(s.scale,.61);
  run(16.7,45*8,14); assert.equal(s.scale,.61);
  run(16.7,45,6); assert.equal(s.scale,.69);
  run(25,45); assert.equal(s.scale,.61); run(16.7,45*8,6); assert.equal(s.scale,.61); run(16.7,45*8,6); assert.equal(s.scale,.69);
});
