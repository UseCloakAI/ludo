import test from "node:test";
import assert from "node:assert/strict";
import {Scene} from "three";
import {createVehicle} from "../../../lge/vehicle.js";
import {Vehicles} from "../lowtide/game/vehicles.js";
import {MODEL} from "../lowtide/game/carmodels.js";
import {DriverSurface, tyreScrub, wheelSteer} from "../lowtide/game/handling.js";
import {TyreTracks} from "../lowtide/game/tyretracks.js";

test("visual front steering follows the inner and outer wheel paths",()=>{
  for(const steer of [.1,.45,.8]){
    const radius=2.7/Math.tan(steer);
    for(const x of [-.78,.78]){
      const angle=wheelSteer(steer,x,2.7);
      assert.ok(Math.abs(2.7/Math.tan(angle)+x-radius)<1e-9);
      assert.equal(wheelSteer(-steer,-x,2.7),-angle);
    }
  }
});

test("only the sliding tyre marks pavement, with a gap across a missing contact",()=>{
  const c=createVehicle();
  c.vz=14; c.a=0; c.wy=[0,0,0,0];
  const marks=new TyreTracks(new Scene(),16);
  const env=new DriverSurface();
  const tick=()=>{ c.z+=.6; marks.update(c,env,1/30,false); };
  c.patchSlip[3]=.42;
  c.slipR=.42;
  tick(); tick();
  assert.equal(marks.count,1);
  assert.equal(tyreScrub(c,2),0);
  c.lifted=8;
  env.kinds[3]="sand";
  tick(); tick();
  assert.equal(marks.count,1);
  assert.equal(tyreScrub(c,3),0);
  c.lifted=0;
  tick(); tick();
  assert.equal(marks.count,2);
});

test("a hanging tyre cannot create drag or yaw from the water below it",()=>{
  const c=createVehicle();
  c.a=0; c.vz=12; c.lifted=1;
  const road=new DriverSurface();
  for(let i=0;i<75;i++) road.apply(c,(x,z)=>x>0 && z>0?"water":"road",0,1/120);
  assert.equal(road.kind,"road");
  assert.equal(road.grip,1);
  assert.equal(c.om,0);
  assert.equal(c.vz,12);
});

function drive(fps,heightAt,duration=1) {
  const car=createVehicle({model:MODEL.marlin});
  car.a=0; car.vz=20;
  const impacts=[];
  const v=Object.assign(Object.create(Vehicles.prototype),{
    car,ctl:{thr:.05,brk:0,steer:0},env:{},dyn:new Set(),geysers:[],
    world:{heightAt,surfaceAt:()=>"road"},driverEnv:new DriverSurface(),
    nearCars(){return [];},collideWorld(){},collideCars(){},
    sfx:{crash:strength=>impacts.push(strength)}
  });
  for(let j=0;j<fps*duration;j++) v.physics(1/fps);
  return {car,impacts};
}

test("a short kerb between 30 Hz frames produces the same motion at 30, 60 and 120 Hz",()=>{
  const kerb=(x,z)=>x>0 && z>1.55 && z<1.82 ? .095 : 0;
  const baseline=drive(120,kerb,1/30).car;
  assert.ok(baseline.bump[0]>.25 && baseline.bump[0]>baseline.bump[1]);
  for(const fps of [30,60]){
    let samples=0;
    const {car}=drive(fps,(x,z)=>{samples++;return kerb(x,z);},1/30);
    assert.equal(samples,16);
    assert.deepEqual(car.bump,baseline.bump);
    for(const key of ["x","z","a","roll","pitch","speed"])
      assert.ok(Math.abs(car[key]-baseline[key])<1e-8,key);
  }
});

test("a landing inside a frame triggers one impact, independent of frame rate",()=>{
  for(const fps of [30,60,120]){
    const {impacts,car}=drive(fps,()=>-2);
    assert.equal(impacts.length,1);
    assert.ok(impacts[0]>.43 && impacts[0]<.46);
    assert.equal(car.airT,0);
  }
});
