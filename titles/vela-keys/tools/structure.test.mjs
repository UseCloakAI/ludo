import test from "node:test";
import assert from "node:assert/strict";
import {Scene} from "three";
import {Fleet} from "../lowtide/game/carrender.js";
import {Vehicles} from "../lowtide/game/vehicles.js";
import {MODEL} from "../lowtide/game/carmodels.js";
import {createVehicle} from "../../../lge/vehicle.js";
import {impulse} from "../lowtide/game/carphys.js";
import {impactLoad} from "../lowtide/game/carimpact.js";
import {advanceCrush,spreadImpact,compress,recess,sections} from "../lowtide/game/structure.js";

const make=()=>Object.assign(createVehicle({model:MODEL.marlin,heading:Math.PI/2}),{i:1,health:100,active:true});
function barrier(tier,hz){
  const c=make(),fleet=new Fleet(new Scene(),{range:[260,165,105][tier]});
  fleet.veryLow=tier===2;
  const wall={x0:-5,x1:5,z0:c.S.hl,z1:c.S.hl+1};
  const v=Object.assign(Object.create(Vehicles.prototype),{
    player:{pos:c},car:c,fleet,sfx:{},dyn:new Set(),cars:[c],ctl:{thr:0,brk:0,steer:0},
    world:{heightAt:()=>0,grid:{near:()=>[wall]}},geysers:[],env:{},hurt(){}
  });
  c.vz=35*.44704;
  const samples=[];
  for(let j=0;j<hz/5;j++){
    v.physics(1/hz);
    c.detail.advanceDent(1/hz);
    samples.push([c.z,c.vz]);
  }
  const hood=c.detail.panels.hood.shell;
  let fold=0;
  for(let i=1;i<hood.userData.orig.length;i+=3)
    fold=Math.max(fold,hood.attributes.position.array[i]-hood.userData.orig[i]);
  const vertices=c.detail.shells.reduce((n,g)=>n+g.attributes.position.count,0);
  fleet.drop(c);
  return {samples,vertices,fold};
}

test("full overlap absorbs speed across substeps with identical trajectories at all quality levels",()=>{
  const high=barrier(0,120);
  assert.ok(high.samples[0][1]>9);
  assert.ok(high.samples[10][1]<0 && high.samples[10][1]>-1.6);
  const peak=Math.max(...high.samples.map(s=>s[0]));
  assert.ok(peak>.3 && peak<.65);
  for(const tier of [0,1,2]){
    const q=barrier(tier,30);
    assert.ok(q.fold>.14);
    if(tier)assert.ok(q.vertices<high.vertices);
    assert.deepEqual(q.samples,high.samples.filter((_,i)=>i%4===3));
    if(process.env.CRASH_STATS) console.log({tier,peak,vertices:q.vertices,fold:q.fold,samples:q.samples});
  }
});

test("offset damage stays local, hardens on a second strike and cannot hide an intact rail",()=>{
  const c=make(),n={x:0,y:0,z:-1};
  const hit=()=>impactLoad(c.m,{x:.65,y:.5,z:c.S.hl},n,15,1,.22);
  const first=hit(); compress(c,first);
  const second=hit(); compress(c,second);
  assert.ok(first.travel>second.travel && second.travel>0);
  const depth=(x,width)=>recess(c,{p:[x,c.S.hl],n:[0,-1],width});
  assert.ok(depth(.65,.15)>.25);
  assert.equal(depth(-.65,.15),0);
  assert.equal(depth(0,c.m.W),0);
  for(const tier of [0,1,2]){
    const values=sections(c.m,first,tier);
    assert.equal(values.byteLength,[260,25,13][tier]);
  }
});

test("oblique car impacts conserve momentum throughout a stroke and stop doing work after separation",()=>{
  const a=make(),b=make(),ct={},queue=[];
  a.vz=20;b.x=.4;b.z=4.65;
  const speed=impulse(a,b,[0,-1],[.3,2.32],.2,.35,1.4,ct);
  spreadImpact(queue,a,b,ct,speed,.53,1/120);
  assert.equal(queue.length,1);
  const energy=()=>[a,b].reduce((sum,c)=>sum+c.S.mass*(c.vx**2+c.vz**2)+c.S.Iz*c.om**2,0);
  for(let i=0;i<12;i++){
    const before=energy();
    advanceCrush(queue,1/120);
    assert.ok(energy()<=before+.001);
    assert.ok(Math.abs(a.vz+b.vz-20)<1e-7);
  }
  assert.equal(queue.length,0);
});

test("a narrow oblique pole hit crushes only the loaded side and stresses nearby glass",()=>{
  const c=make(),fleet=new Fleet(new Scene());
  const pole={x:c.S.hw+.127,z:.55,r:.127};
  const v=Object.assign(Object.create(Vehicles.prototype),{
    player:{pos:c},car:c,fleet,sfx:{},dyn:new Set(),cars:[c],ctl:{thr:0,brk:0,steer:0},
    world:{heightAt:()=>0,grid:{near:()=>[pole]}},geysers:[],env:{},hurt(){}
  });
  c.vx=8.64; c.vz=2.31;
  for(let j=0;j<36;j++)v.physics(1/120);
  assert.ok(c.structure.left && !c.structure.right);
  assert.ok(Math.max(...c.structure.left)>.12);
  assert.ok(c.detail.brokenGlass);
  assert.deepEqual(c.detail.door2.attributes.position.array,c.detail.door2.userData.orig);
  assert.ok(Math.abs(c.om)>0 && Math.hypot(c.vx,c.vz)<8.94);
});

test("a stoppage in a pileup cancels the rest of the impulse and pooled cars cannot inherit it",()=>{
  for(const recycle of [true,false]){
    const a=make(),ct={},queue=[];
    a.vz=17;
    const speed=impulse(a,null,[0,-1],[0,2.3],.12,.5,1.8,ct);
    spreadImpact(queue,a,null,ct,speed,.5,1/120);
    assert.equal(queue.length,1);
    if(recycle) a.i++;
    else a.vz=0;
    const before=a.vz;
    advanceCrush(queue,1/120);
    assert.equal(a.vz,before);
    assert.equal(queue.length,0);
  }
});
