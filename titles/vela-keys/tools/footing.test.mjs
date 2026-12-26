import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Scene, Vector3 } from "three";
import { hollisLife } from "./hollis-fixture.mjs";
import { Player } from "../lowtide/game/player.js?v=dev";
import { buildClips, EXAMPLE_BLONDE_MALE, HOLLIS } from "../lowtide/game/human.js?v=dev";
import { BONE_DEFS, computeMetrics } from "../lowtide/game/ps1char_geo.js?v=dev";
import { Clips } from "../../../lge/pulse/graph.js";
import { Moves, stubs } from "../lowtide/game/people/moves.js?v=dev";
import { Pulse } from "../lowtide/game/pulse.js?v=dev";

const motion = JSON.parse(readFileSync(new URL("../lowtide/assets/human/motion.json", import.meta.url)));
const idle = {down:()=>false};
const jump = {down:(...keys)=>keys.includes("Space")};
const close = (actual, expected, tolerance=.001) =>
  assert.ok(Math.abs(actual-expected)<tolerance, actual+" vs "+expected);

function scene(fallback=false, params=HOLLIS, pack=null) {
  const life = hollisLife(0,params);
  const model = life.player.model, m = computeMetrics(params);
  const human = {...m, height:m.H, parents:BONE_DEFS.map(b=>b.parent),
    bones:BONE_DEFS.map(b=>model.getObjectByName(b.name))};
  if (pack) {
    human.group = model;
    human.seed = 1;
    human.moves = new Moves(human,pack);
    human.moves.fit(params);
  }
  const clips = pack ? stubs() : buildClips(fallback ? {} : {motion},human);
  life.world.spawn = {x:0,z:0,yaw:0};
  const p = life.player = new Player(new Scene(),life.world,{scene:model,human,clips});
  p.onLand = (v,s)=>life.land(v,s);
  return life;
}

function drop(life, height, fps) {
  const p = life.player;
  p.pos.y = height;
  p.ground = false;
  let peakBrace = 0;
  for(let i=0; i<fps*3 && !p.ground; i++) {
    p.update(1/fps,idle,0);
    peakBrace = Math.max(peakBrace,p.brace);
  }
  assert.ok(p.ground);
  return peakBrace;
}

test("normal jumps land once on the new surface with the same energy across frame rates",()=>{
  for(const fps of [30,60,120]) {
    const life = scene(), p = life.player, contacts = [];
    life.world.surfaceAt = ()=>p.pos.z<-.6 ? "wood" : "stone";
    p.vel.z = -4;
    p.speed = 4;
    const input = {down:(...keys)=>keys.includes("Space")||keys.includes("KeyW")};
    p.onLand = (v,s)=>{ contacts.push({v,s}); life.land(v,s); };
    let peak = 0, bend = 0;
    for(let i=0;i<fps;i++) {
      p.update(1/fps,input,0);
      peak = Math.max(peak,p.pos.y);
      bend = Math.max(bend,p.compression);
    }
    close(peak,25/36,.003);
    assert.equal(contacts.length,1);
    close(contacts[0].v,5);
    assert.equal(contacts[0].s,"wood");
    close(bend,.3,.006);
    assert.equal(life.hp,100);
    assert.ok(p.ground && !life.down);
  }
});

test("a buffered jump clears landing compression and never repeats while held",()=>{
  const p = scene().player;
  p.pos.y=.04; p.ground=false; p.vel.y=-5;
  p.update(1/30,jump,0);
  assert.ok(p.ground && p.compression>0);
  p.update(1/30,jump,0);
  assert.ok(!p.ground && p.vel.y>0);
  assert.equal(p.compression,0);
  for(let i=0;i<30;i++) p.update(1/30,jump,0);
  assert.ok(p.ground);
});

test("Hollis braces, compresses at the hips and keeps both ankles above the floor",()=>{
  const life = scene(), p = life.player;
  const bones=p.motion.b, v=new Vector3();
  const peakBrace=drop(life,2,60);
  assert.ok(peakBrace>.9);
  for(let i=0;i<5;i++) p.update(1/60,idle,0);
  const low=bones.root.getWorldPosition(v).y;
  assert.ok(p.compression>.6 && low<.86);
  for(const ankle of [bones.foot_L,bones.foot_R]) close(ankle.getWorldPosition(v).y,.09,.012);
  for(let i=0;i<60;i++) p.update(1/60,idle,0);
  assert.ok(bones.root.getWorldPosition(v).y>low+.1);
  assert.equal(life.hp,100);
});

test("ankles adapt to a curb from either side, without reaching down off a pier",()=>{
  for(const [high,low] of [[.12,0],[0,-.12],[0,-2]]) {
    const life=scene(), p=life.player, b=p.motion.b;
    life.world.heightAt=x=>x>0 ? high : low;
    for(let i=0;i<60;i++) p.animate(1/60);
    const v=new Vector3();
    close(b.foot_L.getWorldPosition(v).y,.09+high,.012);
    close(b.foot_R.getWorldPosition(v).y,.09+(low<-.27 ? 0 : low),.012);
    close(p.pos.y,0);
  }
});

test("foot corrections release on takeoff and the offline rig never accumulates hip or knee offsets",()=>{
  const life=scene(true), p=life.player, b=p.motion.b;
  life.world.heightAt=x=>x>.05 ? .12 : 0;
  for(let n=0;n<3;n++) {
    drop(life,1.5,30);
    for(let i=0;i<60;i++) p.update(1/30,idle,0);
    close(b.root.position.y,p.footing.rest.y);
    assert.ok(p.footing.left.lift>.11);
    close(b.foot_L.getWorldPosition(new Vector3()).y,.201,.006);
    close(b.foot_R.getWorldPosition(new Vector3()).y,.081,.006);
    p.update(1/30,jump,0);
    assert.equal(p.footing.left.lift,0);
    assert.ok(b.foot_L.quaternion.angleTo(b.foot_R.quaternion)<.1);
    p.vel.y=0;
  }
});

test("severe falls enter the active rig and recover on every simulation tier",()=>{
  for(const tier of [0,1,2]) {
    Pulse.setTier(tier);
    Pulse.frame(0,{x:0,z:0},[]);
    const life=scene(), p=life.player;
    life.armor=75;
    drop(life,5,[30,60,120][tier]);
    close(life.hp,74.89);
    assert.equal(life.armor,75);
    assert.ok(life.down && life.rag && Pulse.ctl(life)?.on);
    assert.equal(life.knockCause,"fall");
    assert.equal(p.impactSpeed,0);
    for(let n=0;n<120 && life.down;n++) life.update(1/30);
    assert.ok(!life.down && p.blend && p.ground);
    close(p.pos.y,0);
  }
});

test("soft landings and water change impact sound and consequence",()=>{
  for(const surface of ["stone","sand","grass","water"]) {
    const life=scene(), cues=[];
    life.world.surfaceAt=()=>surface;
    life.sfx={step:(_,s)=>cues.push(s),bodyFall:()=>cues.push("thud"),splash:()=>cues.push("splash")};
    drop(life,3.5,60);
    assert.equal(life.hp<100,surface==="stone");
    assert.deepEqual(cues,surface==="water" ? ["splash"] : [surface,"thud"]);
  }
});

test("entering deep water produces one plunge and no solid landing",()=>{
  const life=scene(), p=life.player;
  life.world.waterAt=()=>({y:0,bed:-10});
  let count=0;
  p.onPlunge=()=>count++;
  p.onLand=()=>assert.fail("dry landing in deep water");
  p.pos.y=5; p.ground=false;
  for(let i=0;i<150;i++)p.update(1/30,idle,0);
  assert.equal(count,1);
  assert.ok(p.swim && !life.down);
});

function moveFor(p, fps, seconds, ...keys) {
  const input = {down:(...codes)=>codes.some(code=>keys.includes(code))};
  for(let i=0;i<Math.round(fps*seconds);i++) p.update(1/fps,input,0);
}

test("a run reversal spends momentum before accelerating the other way at 30, 60 and 120 Hz",()=>{
  for(const fps of [30,60,120]) {
    const p = scene().player;
    moveFor(p,fps,.1,"KeyS");
    close(p.speed,2.035,.005);
    moveFor(p,fps,.9,"KeyS");
    close(p.pos.z,3.718,.002);
    const cut=p.pos.z;
    moveFor(p,fps,.1,"KeyW");
    close(p.vel.z,4.73,.02);
    close(Math.abs(p.yaw),0,.01);
    moveFor(p,fps,.6,"KeyW");
    close(p.pos.z-cut,1.786,.002);
    close(p.speed,0,.01);
    moveFor(p,fps,.9,"KeyW");
    close(p.vel.z,-4.56,.02);
    const start = p.pos.z;
    moveFor(p,fps,.5);
    close(start-p.pos.z,.578,.003);
    close(p.speed,0);
    assert.ok(p.wt[0]>.95);
    const phase = p.lastPh;
    moveFor(p,fps,.5);
    close(p.lastPh,phase);
  }
});

test("a wall cancels pressure without stealing the tangential stride",()=>{
  const p = scene().player;
  p.w.grid.resolve = pos=>{ pos.x = Math.min(.5,pos.x); };
  moveFor(p,60,1,"KeyS","KeyD");
  close(p.pos.x,.5);
  close(p.vel.x,0);
  close(p.vel.z,5/Math.SQRT2,.003);
  moveFor(p,60,.1,"KeyA");
  assert.ok(p.vel.x < -2.3 && p.vel.z > 1);
  moveFor(p,60,.5,"KeyA");
  assert.ok(p.vel.x < -4.7);
});

test("aimed steps follow travel while the player keeps facing the target",()=>{
  for(const key of ["KeyD","KeyA","KeyW","KeyS"]) {
    const p = scene().player, foot = new Vector3();
    p.aimYaw = 0;
    moveFor(p,60,.5,key);
    let count = 0;
    for(let i=0;i<60;i++) {
      moveFor(p,60,1/60,key);
      close(p.yaw,0);
      const phase = p.lastPh;
      if(phase < .21 || phase > .28) continue;
      p.motion.b.foot_L.getWorldPosition(foot).sub(p.pos);
      if(key==="KeyD") assert.ok(foot.x>.24);
      if(key==="KeyA") assert.ok(foot.x<.15);
      if(key==="KeyW") assert.ok(foot.z<-.18);
      if(key==="KeyS") assert.ok(foot.z>.18);
      count++;
    }
    assert.ok(count>0);
  }
});

test("Cole and Hollis build pace, bank through a corner and recover stride",()=>{
  for(const params of [EXAMPLE_BLONDE_MALE,HOLLIS]) for(const fps of [30,60,120]) {
    const p = scene(false,params).player;
    moveFor(p,fps,.3,"KeyS","ShiftLeft");
    assert.ok(p.speed > 2.8 && p.speed < 3.4 && !p.sprinting);
    moveFor(p,fps,.4,"KeyS","ShiftLeft");
    close(p.speed,5,.2);
    moveFor(p,fps,1,"KeyS","ShiftLeft");
    close(p.speed,7.4,.01);
    const z = p.pos.z;
    moveFor(p,fps,.1,"KeyD","ShiftLeft");
    assert.ok(p.vel.z > p.vel.x && p.vel.x > .20 && p.lean < -.10);
    moveFor(p,fps,.5,"KeyD","ShiftLeft");
    close(p.pos.z-z,3.08,.04);
    close(p.vel.x,4.51,.08);
    moveFor(p,fps,1.1,"KeyD","ShiftLeft");
    close(p.vel.x,7.4,.03);
    close(p.lean,0,.01);
    moveFor(p,fps,1/fps,"KeyA");
    assert.ok(p.locomotion.skid.active && p.vel.x>7);
  }
});

test("only real sprinting costs stamina, recovery and a release rearm it",()=>{
  for (const fps of [30,60,120]) {
    const p = scene().player;
    p.w.grid.resolve = pos=>{pos.z=0;};
    moveFor(p,fps,2,"KeyS","ShiftLeft");
    close(p.stamina,1);
    p.w.grid.resolve = ()=>{};
    moveFor(p,fps,12,"KeyS","ShiftLeft");
    assert.ok(p.exhausted && !p.sprinting && p.stamina < .1);
    close(p.speed,5);
    moveFor(p,fps,4,"KeyS","ShiftLeft");
    assert.ok(p.exhausted && p.stamina > .3);
    moveFor(p,fps,.2);
    assert.ok(!p.exhausted);
    moveFor(p,fps,2,"KeyS","ShiftLeft");
    close(p.speed,7.4,.01);
    p.conditioning = 100;
    p.rest();
    moveFor(p,fps,12,"KeyS","ShiftLeft");
    close(p.stamina,1/3,.005);
  }
});

test("repeated risers shorten the stride and flat ground restores it",()=>{
  for(const fps of [30,60,120]) {
    const p = scene().player;
    p.w.heightAt = (_,z)=>.15*Math.floor(Math.min(8,z)/.35);
    moveFor(p,fps,1.5,"KeyS");
    assert.ok(p.ground && p.climb > .25 && p.speed < 4.6 && p.footing.extend < 0);
    moveFor(p,fps,2,"KeyS");
    close(p.climb,0);
    close(p.speed,5);
  }
});

test("analog sprint preserves walking precision and fades back to a walk",()=>{
  const p = scene().player;
  const input = {pad:{on:true,lx:0,ly:0},down:(...keys)=>keys.includes("ShiftLeft")};
  for (const [stick,speed] of [[.1,1.214],[.25,1.686],[.5,2.9],[1,7.4],[.25,1.686]]) {
    input.pad.ly = stick;
    for(let i=0;i<120;i++) p.update(1/60,input,0);
    close(p.speed,speed);
    assert.equal(p.sprinting, speed>5);
    if(stick===.5) close(p.stamina,1);
    if(stick===1) assert.ok(p.stamina<.9);
  }
  close(p.stamina,1);
});

test("a one-degree change near the pivot never adds a full step",()=>{
  for(const fps of [30,60,120]) for(const side of [-1,1]) {
    let previous;
    for(const degrees of [133,134,135,136,137,138,139,140]) {
      const p = scene().player;
      moveFor(p,fps,2,"KeyS","ShiftLeft");
      const start = p.pos.z;
      let distance = 0;
      const input = {down:(...codes)=>codes.includes("KeyS") || codes.includes("ShiftLeft")};
      for(let i=0;i<fps*1.4;i++) {
        p.update(1/fps,input,side*degrees*Math.PI/180);
        distance = Math.max(distance,p.pos.z-start);
      }
      if(previous !== undefined) assert.ok(Math.abs(previous-distance)<.05);
      previous = distance;
    }
  }
});

test("a short release resumes a run and a full stop resets the launch",()=>{
  const p = scene().player;
  moveFor(p,60,2,"KeyS");
  moveFor(p,60,.05);
  moveFor(p,60,.2,"KeyS");
  assert.ok(p.speed>4.7);
  moveFor(p,60,.6);
  moveFor(p,60,.2,"KeyS");
  assert.ok(p.speed<3);
});

test("the people pack sees metres per second and interrupts a foot-matched stop",()=>{
  const raw = readFileSync(new URL("../lowtide/assets/people/motion.bin",import.meta.url));
  const pack = new Clips(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength));
  for (const params of [EXAMPLE_BLONDE_MALE,HOLLIS]) {
    const p = scene(false,params,pack).player;
    moveFor(p,60,2,"KeyS","ShiftLeft");
    close(p.graph.speed,7.4);
    moveFor(p,60,.15);
    assert.equal(p.graph.one,null);
    assert.ok(p.graph.running && p.speed > 3.9);
    moveFor(p,60,1/60);
    const right = p.footing.rightLeads(p.yaw);
    moveFor(p,60,1/60);
    assert.equal(p.graph.one,pack.list.stop);
    assert.equal(p.graph.flip,right);
    moveFor(p,60,1/60,"KeyS");
    assert.equal(p.graph.one,null);
    moveFor(p,60,.5,"KeyS");
    close(p.graph.speed,5);
  }
});

test("the sprint stop sheds speed across a final stride, independent of frame rate",()=>{
  for(const fps of [30,60,120]) {
    const p = scene().player;
    moveFor(p,fps,2,"KeyS","ShiftLeft");
    const z = p.pos.z;
    moveFor(p,fps,.1);
    close(p.speed,5.68,.01);
    moveFor(p,fps,.1);
    close(p.speed,2.34,.01);
    assert.ok(p.brake>.65);
    moveFor(p,fps,.2);
    close(p.speed,0);
    close(p.pos.z-z,1.184);
    moveFor(p,fps,.5);
    close(p.pos.z-z,1.184);
    close(p.brake,0);
  }
});

test("hips follow travel through both bends while the eyes lead",()=>{
  for(const fps of [30,60,120]) for(const side of [-1,1]) {
    const p = scene().player;
    moveFor(p,fps,2,"KeyS","ShiftLeft");
    for(let i=0;i<fps*.4;i++) {
      moveFor(p,fps,1/fps,side>0?"KeyD":"KeyA","ShiftLeft");
      const travel = Math.atan2(p.vel.x,p.vel.z);
      assert.ok(Math.abs(p.yaw-travel)<.24);
      if(i<fps*.15) assert.ok(p.turnLead*side>0 && p.lean*side<0);
    }
    close(p.yaw,side*.64,.03);
    moveFor(p,fps,.6,side>0?"KeyD":"KeyA","ShiftLeft");
    close(p.yaw,side*Math.PI/2,.02);
  }
});

test("braking respects walls and can be interrupted mid-stride",()=>{
  const p = scene().player;
  moveFor(p,60,2,"KeyS","ShiftLeft");
  const end = p.pos.z+.48;
  p.w.grid.resolve = pos=>{pos.z=Math.min(pos.z,end);};
  moveFor(p,60,.2);
  close(p.pos.z,end);
  close(p.speed,0);
  moveFor(p,60,.1,"KeyW");
  assert.ok(p.vel.z < -2);
  moveFor(p,60,2,"KeyW","ShiftLeft");
  moveFor(p,60,.1);
  const release = p.speed;
  moveFor(p,60,.1,"KeyW","ShiftLeft");
  assert.ok(p.speed > release);
});

test("the phone scrolls, then clears the hand while the first step is already moving",()=>{
  const raw = readFileSync(new URL("../lowtide/assets/people/motion.bin",import.meta.url));
  const pack = new Clips(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength));
  for(const params of [HOLLIS,EXAMPLE_BLONDE_MALE]) for(const fps of [30,60,120]) {
    const p = scene(false,params,pack).player;
    moveFor(p,fps,5);
    assert.equal(p.idles.active,null);
    moveFor(p,fps,2.4);
    const {body,screen} = p.idles.prop;
    assert.ok(body.visible && screen.visible);
    assert.equal(body.parent,p.motion.b.wrist_R);
    const offset = screen.material.map.offset.y;
    moveFor(p,fps,1);
    assert.ok(screen.material.map.offset.y < offset);
    moveFor(p,fps,.1,"KeyS","AltLeft");
    assert.ok(p.speed>1 && body.visible);
    moveFor(p,fps,.4,"KeyS","AltLeft");
    close(p.speed,2);
    assert.ok(!body.visible && !p.idles.active);
  }
});

test("shared gestures rotate, leave the feet alone, and yield to blocked hands",()=>{
  const raw = readFileSync(new URL("../lowtide/assets/people/motion.bin",import.meta.url));
  const pack = new Clips(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength));
  const p = scene(false,HOLLIS,pack).player;
  for(const name of ["phone","glance","loosen","wrist"]) {
    p.idles.wait = 0;
    moveFor(p,60,1.5);
    assert.equal(p.idles.active.name,name);
    assert.deepEqual(p.idles.out.q.slice(56),p.graph.out.q.slice(56));
    if(name==="phone") {
      p.busyHands = true;
      moveFor(p,60,1/60);
      assert.equal(p.idles.prop.body.visible,false);
      moveFor(p,60,12);
      p.busyHands = false;
    } else moveFor(p,60,3);
    assert.equal(p.idles.active,null);
  }
  p.idles.wait=0;
  moveFor(p,60,7);
  assert.ok(!p.idles.prop.body.visible && !p.idles.active);
});

test("walking into a right angle keeps the hips over the step",()=>{
  for(const fps of [30,60,120]) {
    const p = scene().player;
    moveFor(p,fps,1,"KeyS","AltLeft");
    moveFor(p,fps,.1,"KeyD","AltLeft");
    assert.ok(Math.abs(p.yaw-Math.atan2(p.vel.x,p.vel.z))<.3);
    moveFor(p,fps,.7,"KeyD","AltLeft");
    close(p.speed,2,.01);
    close(p.yaw,Math.PI/2,.01);
  }
});

test("new rigs choose a push foot, blend by speed and return to stride",()=>{
  const raw = readFileSync(new URL("../lowtide/assets/people/motion.bin",import.meta.url));
  const pack = new Clips(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength));
  for (const params of [HOLLIS,EXAMPLE_BLONDE_MALE]) for (const fps of [30,60,120]) {
    for (const mode of ["stand","left","right"]) {
      const p=scene(false,params,pack).player;
      const keys=mode==="stand"?[]:["KeyS","ShiftLeft"];
      moveFor(p,fps,2,...keys);
      p.footing.left.planted=mode==="left";
      p.footing.right.planted=mode==="right";
      moveFor(p,fps,.1,...keys,"Space");
      assert.ok(p.jumpPose.flying);
      if (keys.length) assert.equal(p.jumpPose.mirror,mode==="left");
      moveFor(p,fps,.2,...keys);
      close(p.jumpPose.stride,keys.length?1:0);
      close(p.jumpPose.weight,1);
      assert.ok(p.jumpPose.phase>.49 && p.jumpPose.phase<.6);
      assert.ok(p.jumpPose.out.q.every(Number.isFinite));
      moveFor(p,fps,.2,...keys);
      assert.ok(p.jumpPose.phase>.84);
      moveFor(p,fps,.3,...keys);
      assert.ok(p.ground && !p.jumpPose.flying);
      close(p.jumpPose.weight,0);
      close(p.speed,keys.length?7.4:0,.01);
    }
  }
});
