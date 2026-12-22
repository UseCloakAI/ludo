import test from "node:test";
import assert from "node:assert/strict";
import {createVehicle, updateVehicle, ride, fwdSpeed, step, tune} from "./vehicle.js";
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

test("split grip braking yaws towards the high-grip tyres with mirrored stopping distances",()=>{
  function brake(wheelGrip) {
    const c=createVehicle();
    c.a=0; c.vz=22;
    run(c,60,-1,0,{wheelGrip,surface:()=>assert.fail("centre sample overrides wheel contacts")});
    return c;
  }
  const left=brake([1,.4,1,.4]), right=brake([.4,1,.4,1]);
  assert.ok(left.a>.01 && left.abs>.9);
  assert.ok(Math.abs(left.a+right.a)<1e-8);
  assert.ok(Math.abs(left.z-right.z)<1e-8);
  assert.ok(brake([1,1,1,1]).z<left.z && brake([.4,.4,.4,.4]).z>left.z);
});

test("uniform wheel grip retains single-surface handling on wet roads and handbrake turns",()=>{
  const a=createVehicle(), b=createVehicle();
  const single={surface:()=>.78,wetness:.7}, wheels={wheelGrip:new Float64Array(4).fill(.78),wetness:.7};
  for(let i=0;i<480;i++) {
    const turn=i>300?.68:0, lock=i>340 && i<380;
    updateVehicle(a,.85,turn,dt,single,lock);
    updateVehicle(b,.85,turn,dt,wheels,lock);
  }
  for(const k of ["x","z","a","om","speed"]) assert.ok(Math.abs(a[k]-b[k])<1e-8,k);
});

const neutral = {thr:0,brk:0,steer:0};

test("handbrake arrests only the rear wheels, then releases without a phase jump",()=>{
  const c=createVehicle();
  c.a=0; c.vz=19;
  const angle=i=>c.wheelRot+c.wheelPhase[i];
  const hand={...neutral,hand:true};
  step(c,neutral,dt,{});
  const initial=angle(2);
  for(let i=0;i<30;i++) step(c,hand,dt,{});
  assert.ok(angle(0)>10 && angle(1)>10);
  for(const i of [2,3]) {
    assert.equal(c.wheelOmega[i],0);
    assert.ok(Math.abs(angle(i)-initial)<1e-9);
    assert.equal(c.patchSlip[i],1);
  }
  step(c,neutral,dt,{});
  assert.ok(angle(2)>initial && angle(2)-initial<.6);
});

test("turning, reversing and spinning tyres accumulate distinct signed angles",()=>{
  const c=createVehicle();
  c.a=0; c.vz=8; c.om=.7;
  step(c,{...neutral,steer:.2},dt,{});
  assert.ok(c.wheelOmega[0]<c.wheelOmega[1] && c.wheelOmega[2]<c.wheelOmega[3]);
  const reverse=createVehicle();
  run(reverse,90,-1);
  assert.ok(reverse.wheelOmega.every(w=>w<0));
  const burn=createVehicle();
  const controls={...neutral,thr:1,brk:1,burn:true};
  for(let j=0;j<40;j++) step(burn,controls,dt,{});
  assert.ok(burn.wheelOmega[2]>25 && burn.wheelOmega[3]>25);
  assert.ok(Math.abs(burn.wheelOmega[0])+Math.abs(burn.wheelOmega[1])<4);
});

test("a single missing corner has limited droop and transfers load to its neighbours",()=>{
  for(let i=0;i<4;i++){
    const c=createVehicle();
    c.a=0;
    const road=(x,z)=>((x<0?1:0)+(z<0?2:0))===i ? -3 : 0;
    ride(c,dt,()=>0);
    ride(c,dt,road);
    step(c,neutral,dt,{});
    assert.equal(c.airT,0);
    assert.equal(c.lifted,1<<i);
    assert.equal(c.wy[i],-.14);
    assert.equal(c.load[i],0);
    assert.ok(c.load[i^1]>1.5 && c.load[i^2]>1.5);
    assert.ok(Math.abs(c.load.reduce((a,b)=>a+b)-4)<1e-6);
    assert.equal(c.y,0);
    run(c,150,0);
    assert.equal(c.lifted,0);
    assert.ok(c.support.every(x=>Math.abs(1-x)<.002));
  }
});

test("a planar incline retains grip, a full drop loses it until touchdown",()=>{
  const c=createVehicle();
  c.a=0; c.vz=13;
  ride(c,dt,(x,z)=>x*.15+z*.1);
  assert.equal(c.lifted,0);
  const drop=()=>-2;
  ride(c,dt,drop);
  assert.ok(c.airT>0);
  const gas={...neutral,thr:1,steer:.35};
  let impact=0;
  for(let i=0;i<120 && !impact;i++){
    step(c,gas,dt,{});
    assert.ok(c.load.every(x=>x===0));
    assert.equal(c.vx,0);
    assert.ok(c.vz<=13);
    assert.equal(c.om,0);
    impact=ride(c,dt,drop);
  }
  assert.ok(impact>6 && impact<6.5);
  assert.equal(c.airT,0);
  step(c,gas,dt,{});
  assert.ok(c.load.every(x=>x>0));
});

test("a speed bump excites the springs without a false jump, a rising crest launches",()=>{
  const c=createVehicle();
  c.a=0; c.vz=23;
  let kick=0;
  const bump=(x,z)=>z>2 && z<2.3 ? .12 : 0;
  for(let i=0;i<60;i++){
    step(c,neutral,dt,{});
    ride(c,dt,bump);
    kick=Math.max(kick,Math.abs(c.pv));
    assert.equal(c.airT,0);
  }
  assert.ok(kick>.1);
  const ramp=createVehicle();
  for(let i=0;i<24;i++) ride(ramp,dt,()=>i*.03);
  ride(ramp,dt,()=>.66);
  assert.ok(ramp.airT && ramp.vy>3);
  assert.ok(ramp.wy.every(y=>Math.abs(y-ramp.y+.08)<1e-8));
});

test("tall vehicle stays upright on sustained flat-asphalt turns even with race tyres",()=>{
  const swat = {
    id: "swat", W: 1.98, L: 5.0, track: 1.7, axle: [1.62, -1.48], wheelR: 0.37, clear: 0.28,
    phys: { mass: 2800, power: 260, top: 52, grip: 1.02, cg: 0.85, brake: 0.9 }
  };
  const c = createVehicle({ model: swat });
  c.mods = { tyres: 3 };
  tune(c);
  c.a = 0; c.vz = 25;
  let maxRoll = 0;
  for (let i = 0; i < 360; i++) {
    updateVehicle(c, 1, 1, dt);
    maxRoll = Math.max(maxRoll, Math.abs(c.roll));
    assert.ok(!c.flip && c.airT === 0, `unexpected flip at tick ${i}: flip=${c.flip}, airT=${c.airT}`);
  }
  assert.ok(maxRoll > 0.08, `expected noticeable body roll, got ${maxRoll}`);
});

test("dropping trailing wheels off a curb while sliding sideways does not trip the car",()=>{
  const c = createVehicle();
  ride(c, dt, () => 0.15);
  c.a = 0; c.vx = 12; c.vz = 10;
  // Leading wheels stay at y=0.15 while trailing wheels drop off to y=0.
  ride(c, dt, (x) => x < 0 ? 0 : 0.15);
  assert.ok(!c.flipV && !c.airT);
});

test("routine 0.12m sidewalk does not flip moderate drift, but extreme 0.18m broadside kerb trips",()=>{
  const mild = createVehicle();
  ride(mild, dt, () => 0);
  mild.a = 0; mild.vx = 9; mild.vz = 14;
  ride(mild, dt, (x) => x > 0 ? 0.12 : 0);
  assert.ok(!mild.flipV && !mild.airT);

  const hard = createVehicle();
  ride(hard, dt, () => 0);
  hard.a = 0; hard.vx = 15; hard.vz = 18;
  ride(hard, dt, (x) => x > 0 ? 0.18 : 0);
  assert.ok(hard.airT > 0 && hard.flipV < 0);
});

test("lowering springs reduce physics CG height and effective lateral transfer height",()=>{
  const c = createVehicle();
  const baseH = c.S.h, baseHLat = c.S.hLat;
  c.mods = { lower: 2 };
  tune(c);
  assert.ok(c.S.h < baseH && c.S.hLat < baseHLat);
  assert.ok(Math.abs((baseH - c.S.h) - 0.07) < 1e-9);
});
