import test from "node:test";
import assert from "node:assert/strict";
import { evadeTraffic } from "../lowtide/game/reactions.js";
const walker=()=>({speed:1.4,run:4,pause:0,h:{group:{visible:true,position:{x:0,y:0,z:0}}}});
const approaching={x:0,y:0,z:-10,vx:0,vz:12};
test("ignore passing, receding, elevated and crawling traffic",()=>{
  for(const change of [{x:5},{vz:-12},{y:5},{vz:2}]){
    const pd=walker();
    evadeTraffic(pd,[{...approaching,...change}],1,0,0);
    assert.equal(pd.fear,undefined);
  }
});
test("turn away from the bumper, then commit even when steering changes",()=>{
  const pd=walker();
  assert.ok(evadeTraffic(pd,[{...approaching,x:.6}],1,0,1));
  assert.ok(pd.flinch>0 && pd.fear);
  assert.equal(evadeTraffic(pd,[approaching],-1,0,1.1),false);
});
test("sidestep a reversing vehicle approaching from behind",()=>{
  const pd=walker();
  evadeTraffic(pd,[{x:.2,z:9,a:0,speed:-11}],0,-1,0);
  assert.equal(pd.nudge,-.9);
});

import { Gore, GORE_MODES } from "../lowtide/game/gore.js";
import { Mesh, Vector3 } from "three";
test("ground contact marks stay bounded and never bridge a respawn",()=>{
  const mesh=new Mesh(), point=new Vector3(4,3,0);
  mesh.visible=false;
  const pool={mesh,marks:0,at:()=>point,t:0,size:1};
  let marks=0;
  const fx={pools:[pool],M:GORE_MODES.full,poolMat:mesh.material,
    world:{heightAt:()=>0},splat(){ marks++; }};
  const step=()=>Gore.prototype.updatePools.call(fx,1/30);
  step();
  assert.equal(mesh.visible,false);
  point.y=.2;
  step();
  for(let i=0;i<15;i++){ point.x+=.3; step(); }
  assert.equal(marks,8);
  const last=mesh.position.x;
  point.x+=20;
  step();
  assert.equal(mesh.position.x,last);
  assert.equal(pool.at,null);
});
