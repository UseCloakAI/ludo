import test from "node:test";
import assert from "node:assert/strict";
import {createVehicle, updateVehicle, ride, fwdSpeed} from "./vehicle.js";
const dt = 1/120;
function run(c, frames, gas, wheel = 0, env) {
  for (let i=0; i<frames; i++) updateVehicle(c,gas,wheel,dt,env);
}

test("launch, squat, upshift, braking and reverse", () => {
  const c = createVehicle();
  run(c,120,1);
  assert.ok(c.pitch < 0 && c.travel[2] > c.travel[0]);
  run(c,600,1);
  assert.ok(c.gear >= 3 && c.speed > 27 && Math.abs(c.z)<1e-6);
  run(c,60,-1);
  assert.ok(c.pitch > 0 && c.speed > 0 && c.gear > 0);
  run(c,420,-1);
  assert.ok(c.gear === -1 && fwdSpeed(c)<-2);
});

test("mirror steering gives opposite roll and matching speed", () => {
  const a=createVehicle(), b=createVehicle();
  for (const c of [a,b]) {
    run(c,180,1);
    run(c,90,.2,c===a?1:-1);
  }
  assert.ok(a.heading>0 && b.heading<0 && a.roll*b.roll<0);
  assert.ok(Math.abs(a.speed-b.speed)<1e-5);
  assert.ok(Math.abs(a.load[0]-b.load[1])<1e-5);
});

test("one-wheel bump changes support and settles with four samples per ride", () => {
  const c=createVehicle();
  let calls=0;
  const road=(x,z)=>{calls++;return x>0 && z<0 ? .09 : 0;};
  ride(c,dt,()=>0);
  ride(c,dt,road);
  assert.equal(calls,4);
  assert.ok(c.travel[0]>c.travel[1] && c.support[0]>c.support[1]);
  run(c,240,0);
  assert.ok(c.support.every(v=>Math.abs(v-1)<.001));
  assert.ok(Math.abs(c.roll)+Math.abs(c.pitch)<.001);
});
test("wet surface reduces launch grip and large time steps are rejected", () => {
  const dry=createVehicle(), wet=createVehicle();
  run(dry,120,1); run(wet,120,1,0,{wetness:1,surface:()=>.6});
  assert.ok(wet.speed < dry.speed);
  assert.throws(()=>updateVehicle(dry,1,0,.2),RangeError);
});
