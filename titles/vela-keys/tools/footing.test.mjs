import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Scene, Vector3 } from "three";
import { hollisLife } from "./hollis-fixture.mjs";
import { Player } from "../lowtide/game/player.js?v=dev";
import { buildClips, HOLLIS } from "../lowtide/game/human.js?v=dev";
import { BONE_DEFS, computeMetrics } from "../lowtide/game/ps1char_geo.js?v=dev";
import { Pulse } from "../lowtide/game/pulse.js?v=dev";

const motion = JSON.parse(readFileSync(new URL("../lowtide/assets/human/motion.json", import.meta.url)));
const idle = {down:()=>false};
const jump = {down:(...keys)=>keys.includes("Space")};
const close = (actual, expected, tolerance=.001) =>
  assert.ok(Math.abs(actual-expected)<tolerance, actual+" vs "+expected);

function scene(fallback=false) {
  const life = hollisLife();
  const model = life.player.model, m = computeMetrics(HOLLIS);
  const human = {...m, height:m.H, parents:BONE_DEFS.map(b=>b.parent),
    bones:BONE_DEFS.map(b=>model.getObjectByName(b.name))};
  const clips = buildClips(fallback ? {} : {motion},human);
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
