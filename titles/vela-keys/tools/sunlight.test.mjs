import { test } from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { CasterBatch, LocalSun } from "../lowtide/game/city/sunlight.js";
import { SurfaceView } from "../lowtide/game/city/batches.js";
import { makeBlit } from "../lowtide/game/ps1.js";

const daylight = new T.Vector3(.25,.8,.5).normalize();

test("offscreen blocks can cast without changing the visible surface draw list", () => {
  const geo = new T.BufferGeometry();
  geo.setAttribute("position",new T.Float32BufferAttribute([
    0,0,-5, 2,0,-5, 0,4,-5,
    0,0,5, 2,0,5, 0,4,5,
    0,0,140, 2,0,140, 0,4,140
  ],3));
  const wall = new T.Mesh(geo);
  wall.userData.batch = {detail:true};
  const view = new SurfaceView([wall]);
  const camera = new T.PerspectiveCamera(70,1,.2,500);
  view.update(camera,0,false);
  const original = geo.index.version;
  assert.equal(geo.drawRange.count,3);
  const shadow = new CasterBatch(view.batches[0],new T.MeshBasicMaterial());
  const sun = new LocalSun();
  sun.align(camera,daylight,1024);
  shadow.update(sun.frustum);
  const proxy = shadow.mesh.geometry;
  assert.equal(proxy.drawRange.count,6);
  assert.deepEqual([...proxy.index.array.slice(0,6)],[0,1,2,3,4,5]);
  assert.equal(proxy.attributes.position,geo.attributes.position);
  const version = proxy.index.version;
  shadow.update(sun.frustum);
  assert.equal(proxy.index.version,version);
  camera.position.set(200,0,0);
  sun.align(camera,daylight,1024);
  shadow.update(sun.frustum);
  assert.equal(shadow.mesh.visible,false);
  assert.equal(geo.index.version,original);
  assert.equal(geo.drawRange.count,3);
});

test("shadow projection stays snapped while the sun camera translates", () => {
  const view = new T.PerspectiveCamera(70,1,.1,100);
  const sun = new LocalSun(), p = new T.Vector3(1,2,-8);
  for (const size of [1024,2048]) {
    sun.align(view,daylight,size);
    const prev = p.clone().applyMatrix4(sun.matrix);
    view.position.x+=.071;
    sun.align(view,daylight,size);
    const step = p.clone().applyMatrix4(sun.matrix).sub(prev).multiplyScalar(size/2);
    for (const k of [step.x,step.y]) assert.ok(Math.abs(Math.round(k)-k)<1e-8);
  }
});

function backend(complete) {
  const ctx = {FRAMEBUFFER_COMPLETE:1,checkFramebufferStatus:()=>Number(complete)};
  return {
    current:"scene", getRenderTarget(){return this.current}, setRenderTarget(t){this.current=t},
    getContext(){return ctx}, info:{render:{calls:1,triangles:20}}
  };
}

test("unsupported shadow framebuffer restores scene target and suppresses retries", () => {
  const sun = new LocalSun(), renderer = backend(false);
  assert.equal(sun.prepare(renderer,1024),false);
  assert.equal(sun.target,null);
  assert.equal(renderer.current,"scene");
  assert.equal(sun.prepare(backend(true),1024),false);
});

test("switching resolution and releasing the shadow map disposes old targets", () => {
  const sun = new LocalSun(), renderer = backend(true);
  assert.ok(sun.prepare(renderer,1024));
  const first = sun.target;
  let disposed = 0;
  first.addEventListener("dispose",()=>disposed++);
  sun.prepare(renderer,1024);
  assert.equal(first,sun.target);
  sun.prepare(renderer,2048);
  assert.equal(disposed,1);
  assert.equal(sun.target.depthTexture.image.width,2048);
  sun.target.addEventListener("dispose",()=>disposed++);
  sun.release();
  assert.equal(disposed,2);
  assert.equal(renderer.current,"scene");
});

test("hero, nearby pedestrians, vehicles and destructible props use live transforms only", () => {
  const sun = new LocalSun(), renderer = backend(true), view = new T.PerspectiveCamera();
  sun.prepare(renderer,1024);
  const coat = new T.SkinnedMesh(), head = new T.SkinnedMesh();
  const model = new T.Group().add(coat);
  const group = new T.Group().add(head);
  const geo = new T.BoxGeometry();
  const pole = new T.InstancedMesh(geo,new T.MeshBasicMaterial(),2);
  pole.setMatrixAt(1,new T.Matrix4().makeScale(0,0,0));
  const world = {surfaces:{batches:[]},props:{lampMeshes:{pI:pole}},shade:{local:{value:.8}}};
  const fleet = {byId:{car:{distant:{geometry:geo}}},matrix:(c,m)=>m.makeTranslation(c.x,1,c.z)};
  const car = {m:{id:"car"},x:3,z:5};
  const vehicles = {fleet,all:()=>[car,{...car,hidden:true},{...car,x:70}]};
  const uniforms = makeBlit().mat.uniforms;
  renderer.render = scene => {
    assert.ok(scene.children.includes(coat));
    assert.ok(scene.children.includes(head));
    assert.equal(scene.children.length,4);
    assert.equal(sun.props[0].draw.count,1);
    assert.equal(sun.cars.get("car").count,1);
    assert.equal(sun.cars.get("car").instanceMatrix.array[12],3);
  };
  const draw = ()=>sun.draw(renderer,view,daylight,uniforms,world,{model},{peds:[{h:{group}}]},vehicles);
  draw();
  assert.equal(coat.parent,model);
  assert.equal(uniforms.tSunDepth.value,sun.target.depthTexture);
  assert.equal(uniforms.uSunParams.value.w,.8);
  assert.equal(sun.scene.children.length,0);
  car.hidden=true;
  pole.visible=false;
  group.visible=false;
  renderer.render = scene => {
    assert.deepEqual(scene.children,[coat]);
    throw Error("interrupted render");
  };
  assert.throws(draw,/interrupted render/);
  assert.equal(sun.scene.children.length,0);
  assert.equal(renderer.current,"scene");
});
