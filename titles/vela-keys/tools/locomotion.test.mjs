import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Scene, Vector3 } from "three";
import { hollisLife } from "./hollis-fixture.mjs";
import { Player } from "../lowtide/game/player.js?v=dev";
import { HOLLIS } from "../lowtide/game/human.js?v=dev";
import { BONE_DEFS, computeMetrics } from "../lowtide/game/ps1char_geo.js?v=dev";
import { Clips } from "../../../lge/pulse/graph.js";
import { Moves, stubs } from "../lowtide/game/people/moves.js?v=dev";
import { exercise } from "./locomotion-scenarios.mjs";

const raw = readFileSync(new URL("../lowtide/assets/people/motion.bin",import.meta.url));
const clips = new Clips(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength));
function player() {
  const {world,player:{model}} = hollisLife();
  const human = {group:model, height:computeMetrics(HOLLIS).H, seed:1,
    bones:BONE_DEFS.map(b=>model.getObjectByName(b.name))};
  human.moves = new Moves(human,clips);
  human.moves.fit(HOLLIS);
  world.spawn={x:0,z:0,yaw:0};
  return new Player(new Scene(),world,{human,scene:model,clips:stubs()});
}

test("production graph completes the locomotion routes and frame-rate sweep",()=>{
  const result=exercise(player());
  assert.ok(result.checked>5000);
  assert.ok(result.peakYaw<18);
});

test("the floor under a rolling planted shoe stays fixed through double support",()=>{
  const p=player(),foot=p.footing.left;
  const input={down:key=>key==="KeyS"||key==="AltLeft"};
  let samples=0,flight=0;
  const prev=new Vector3(),actual=new Vector3(),offset=new Vector3();
  let locked=false;
  for(let i=0;i<480;i++) {
    p.update(1/120,input,0);
    if (i<120)continue;
    if (!foot.planted && !p.footing.right.planted)flight++;
    if (foot.planted) {
      foot.chain[2].getWorldPosition(actual);
      offset.set(Math.sin(foot.heading)*foot.rollZ,foot.rollY,Math.cos(foot.heading)*foot.rollZ);
      actual.sub(offset);
      if (locked) {
        assert.ok(actual.distanceTo(prev)<.004);
        samples++;
      }
      prev.copy(actual);
    }
    locked=foot.planted;
  }
  assert.ok(samples>150);
  assert.equal(flight,0);
});

test("a footfall occurs once per new contact, even as the blend changes",()=>{
  const p=player();
  const keys=new Set(), input={down:(...codes)=>codes.some(code=>keys.has(code))};
  let steps=0,expected=0,flight=0;
  p.onStep=()=>steps++;
  for(let i=0;i<240;i++) {
    if(i===30){ keys.add("KeyS"); keys.add("AltLeft"); }
    if(i===90){ keys.delete("AltLeft"); keys.add("ShiftLeft"); }
    const before=p.graph.phase;
    p.update(1/60,input,0);
    const after=p.graph.phase;
    if(i>30 && (before>after || (before<.5 && after>=.5))) expected++;
    if(i>190 && !p.footing.left.planted && !p.footing.right.planted)flight++;
    assert.equal(steps,expected);
  }
  assert.ok(flight>10 && steps>6);
});

test("a ramp banks the foot, a curb keeps the sole level and a ledge releases both locks",()=>{
  const p=player(), input={down:()=>false};
  p.w.heightAt=(x,z)=>.12*x+.08*z;
  for(let i=0;i<45;i++) p.update(1/60,input,0);
  const expected=new Vector3(-.12,1,-.08).normalize();
  for(const foot of [p.footing.left,p.footing.right]) {
    assert.ok(foot.normal.angleTo(expected)<.005);
    assert.ok(foot.planted);
  }
  p.pos.z=1;
  p.w.heightAt=x=>x>.05 ? .12 : 0;
  for(let i=0;i<45;i++) p.update(1/60,input,0);
  assert.ok(p.footing.left.lift>.11);
  assert.ok(p.footing.right.lift<.001);
  assert.ok(p.footing.left.normal.y>.999);
  p.w.heightAt=()=>-2;
  p.update(1/60,input,0);
  assert.ok(!p.ground && !p.footing.left.planted && !p.footing.right.planted);
});

test("a 12 cm riser does not snap the hips up with the collision floor",()=>{
  const p=player(), input={down:key=>key==="KeyS"||key==="AltLeft"};
  p.w.heightAt=(x,z)=>z>1 ? .12 : 0;
  let last=0,peak=0;
  for(let i=0;i<90;i++) {
    p.update(1/60,input,0);
    const y=p.motion.b.root.position.y+p.pos.y;
    if(i)peak=Math.max(peak,Math.abs(y-last));
    last=y;
  }
  assert.equal(p.pos.y,.12);
  assert.ok(peak<.06, "pelvis step "+peak);
});

const forward = {down:key=>key==="KeyS" || key==="ShiftLeft"};
const reverse = {down:key=>key==="KeyW" || key==="ShiftLeft"};
const still = {down:()=>false};
function runIn(ticks=120) {
  const p=player();
  for(let i=0;i<ticks;i++) p.update(1/60,forward,0);
  return p;
}

test("the braking sole slides, catches and hands off once on either side",()=>{
  for(const side of [-1,1]) {
    const p=runIn(), s=p.locomotion.skid;
    const shoe=side>0?p.footing.right:p.footing.left;
    const y=p.motion.b.root.position.y;
    let caught=false, previous, slide=0, contacts=0;
    p.onStep=()=>contacts++;
    for(let i=0;i<92;i++) {
      p.update(1/60,forward,side*3.02);
      if(s.phase>.1) assert.ok(p.yaw*side>0);
      if (s.phase>=.31 && s.phase<1) {
        const sole=shoe.target.z-Math.cos(shoe.heading)*shoe.rollZ;
        if(previous!=null) {
          assert.ok(sole>=previous-.001);
          slide+=sole-previous;
        }
        previous=sole;
        if(s.phase<.8) assert.equal(shoe.planted,false);
        if(s.phase>.86 && shoe.planted) caught=true;
        if(s.phase>.5 && s.phase<.75) assert.ok(p.motion.b.root.position.y<y-.055);
      }
    }
    assert.ok(caught && slide>.11 && slide<.15);
    assert.ok(contacts>=4 && contacts<=6);
    assert.ok(p.speed>2 && p.vel.z<0);
  }
});

test("the torso keeps driving after foot release and eases into the return stride",()=>{
  for(const hz of [20,60,144]) {
    const p=runIn(), s=p.locomotion.skid;
    let released=false, previous=0;
    for(let i=0;i<2*hz;i++) {
      p.update(1/hz,reverse,0);
      if(s.phase>=1 && !s.active) {
        if(!released) {
          assert.equal(s.weight,0);
          assert.ok(s.push>.5);
          released=true;
        }
        assert.ok(s.push<=previous && previous-s.push<3.4/hz);
      }
      previous=s.push;
    }
    assert.ok(released);
    assert.equal(s.push,0);
  }
});

test("a skid yields to a correction, release, takeoff or wall without a delayed push",()=>{
  for(const mode of ["steer","release","jump","wall"]) {
    const p=runIn(), s=p.locomotion.skid;
    for(let i=0;i<4;i++) p.update(1/60,reverse,0);
    assert.ok(s.active);
    const wall=p.pos.z+.03;
    if(mode==="wall")p.w.grid.resolve=pos=>{pos.z=Math.min(wall,pos.z);};
    const input=mode==="jump"?{down:key=>key==="Space" || key==="KeyW"}:
      mode==="steer"?forward:mode==="release"?still:reverse;
    p.update(1/60,input,0);
    assert.equal(s.active,false);
    if(mode==="jump") assert.ok(!p.ground && p.vel.y>0);
    if(mode==="wall") assert.ok(p.pos.z<=wall && !p.speed);
    for(let i=0;i<30;i++) p.update(1/60,input,0);
    assert.equal(s.weight,0);
    if(mode==="release") assert.equal(p.speed,0);
    if(mode==="steer") assert.ok(p.vel.z>4);
  }
});

test("a long curve banks into either direction, tightens with steering and eases out",()=>{
  for(const sign of [-1,1]) {
    const p=runIn();
    let wide;
    for(const rate of [1,2.4,0]) {
      const yaw=rate===1 ? 0 : rate===0 ? 3.4 : 1;
      for(let i=1;i<=60;i++) {
        p.update(1/60,forward,sign*(yaw+rate*i/60));
        assert.ok(!p.locomotion.skid.active);
      }
      if(rate===1) wide=p.speed;
      if(rate===2.4) assert.ok(p.speed<wide-.8 && p.lean*sign<-.14);
    }
    assert.ok(Math.abs(p.lean)<.01 && p.speed>7.35);
  }
});

test("turning along a wall mid-sprint keeps the free shoe within swing speed",()=>{
  const slide={down:(...keys)=>keys.some(k=>["KeyS","KeyD","ShiftLeft"].includes(k))};
  // Meet the wall at different points in a full stride, including toe-off.
  let samples=0;
  for(let frame=0;frame<30;frame+=3) {
    const p=runIn(120+frame), wall=p.pos.z+.08;
    p.w.grid.resolve=pos=>{pos.z=Math.min(pos.z,wall);};
    const feet=[p.footing.left,p.footing.right];
    const previous=feet.map(f=>f.target.clone().sub(p.pos));
    for(let i=0;i<8;i++) {
      p.update(1/60,slide,0);
      feet.forEach((f,j)=>{
        const offset=f.target.clone().sub(p.pos);
        if(!f.planted) {
          const travel=Math.hypot(offset.x-previous[j].x,offset.z-previous[j].z);
          assert.ok(travel<.143,"swing jumped "+travel+" m");
          samples++;
        }
        previous[j].copy(offset);
      });
    }
  }
  assert.ok(samples>30);
});
