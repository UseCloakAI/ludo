import { test } from "node:test";
import assert from "node:assert/strict";
import { Scene, Group, Vector3 } from "three";
import { Encounters } from "../lowtide/game/encounters.js";
import { Fountain } from "../lowtide/game/fountain.js";

function street(kind) {
  const player = { pos: new Vector3() };
  const hud = {
    cash: 10, tip() {}, addCash(n) { this.cash += n; },
    getDestination() { return this.dest; },
    setDestination(d) { return this.dest = {...d}; },
    clearDestination() { this.dest = null; }
  };
  const pd = { h: { group: new Group() }, w: { onLane: {} } };
  pd.h.group.position.z = 14;
  const peds = { peds: [pd], stare() {}, react() {} };
  const world = { heightAt: () => 0, entrances: [{ name:"Deli", x:80, z:0 }] };
  const lines = [];
  const e = new Encounters({scene:new Scene(), world, player, peds, hud, say: (text, actor) => lines.push({text,actor})});
  if (kind) {
    e.pickKind = () => kind;
    assert.ok(e.start());
    player.pos.z = 10;
  }
  return {e,pd,player,hud,lines};
}

test("lunch run respects existing GPS, pays once and cancels on rerouting", () => {
  for (const cancel of [true, false]) {
    const {e,pd,player,hud} = street("courier");
    const prior = hud.setDestination({x:200,z:200});
    e.interact(pd,"greet");
    assert.equal(hud.dest,prior);
    hud.clearDestination();
    e.interact(pd,"greet");
    assert.equal(hud.dest.name,"Deli");
    assert.equal(e.scene.children.length,0);
    if (cancel) hud.setDestination(prior);
    player.pos.set(80,0,0);
    e.update(.1,true);
    e.update(.1,true);
    assert.equal(hud.cash,cancel ? 10 : 45);
    if (cancel) assert.deepEqual(hud.dest,prior);
  }
});

test("five-second challenge runs during conversation and rejects late stops", () => {
  for (const time of [5,7]) {
    const {e,pd,hud} = street("clock");
    e.interact(pd,"greet");
    assert.equal(e.promptLabel(pd),"Stop the clock");
    e.update(time,false);
    e.interact(pd,"greet");
    assert.equal(hud.cash,time === 5 ? 15 : 10);
    assert.equal(e.interact(pd,"greet"),false);
  }
});

test("both jelly bean guesses settle exactly once", () => {
  for (const mode of ["taunt","greet"]) {
    const {e,pd,hud} = street("jar");
    e.interact(pd,"greet");
    e.cur.guess = 37;
    e.interact(pd,mode);
    assert.equal(hud.cash,mode === "taunt" ? 20 : 10);
    assert.equal(e.cur,null);
  }
});

test("two-part performances play a closing line without duplicate charges", () => {
  for (const kind of ["busker","audition"]) {
    const {e,pd,hud,lines} = street(kind);
    e.interact(pd,"greet");
    e.interact(pd,"greet");
    e.update(6,true);
    assert.equal(lines.length,2);
    assert.equal(hud.cash,kind === "busker" ? 7 : 10);
    assert.equal(e.cur,null);
  }
});

test("pavement conversations alternate speakers and leave crossings alone", () => {
  const {e,pd,lines} = street();
  pd.h.group.position.z = 6;
  const other = {h:{group:new Group()},w:{onLane:null}};
  other.h.group.position.z = 8;
  e.peds.peds.push(other);
  e.update(4,true);
  assert.equal(lines.length,0);
  other.w.onLane = pd.w.onLane;
  e.update(3,true);
  e.update(3.5,true);
  assert.deepEqual(lines.map(l=>l.actor), [pd,other]);
});

test("jets animate, audio stops outside the square, and only a new visit can roll another guest", () => {
  let roll = .05, stopped = 0;
  const f = new Fountain(new Scene(), {hiss:()=>({set(){},stop(){stopped++;}})}, ()=>{}, {tip(){}}, ()=>roll);
  const p = new Vector3(10,0,20);
  f.update(.1,p,false,true,false);
  assert.equal(f.bathing,false);
  assert.equal(f.drops.count,1024);
  const first = f.drops.instanceMatrix.array.slice();
  roll = .049;
  f.update(.1,p,false,true,true);
  assert.equal(f.bathing,false);
  assert.equal(f.drops.count,448);
  assert.notDeepEqual(first,f.drops.instanceMatrix.array);
  assert.ok(f.drops.instanceMatrix.array.every(Number.isFinite));
  f.update(.1,new Vector3(300,0,0),false,true,false);
  assert.equal(stopped,1);
  assert.equal(f.root.visible,false);
  f.man = {h:{group:new Group()}};
  f.bones = Object.fromEntries(["spine03","head","upperarm01_L","upperarm01_R","lowerarm01_L","lowerarm01_R"].map(n=>[n,new Group()]));
  f.update(.1,p,false,true,false);
  assert.ok(f.man.h.group.visible);
  f.update(.1,p,true,false,false);
  assert.equal(f.man.h.group.visible,false);
});

import { Market, stalls } from "../lowtide/game/market.js";
import { SIDE_STORIES } from "../lowtide/game/streetstories.js";

test("market uses independent animated NPCs with shop hours, chat and one sample", async()=>{
  const lines=[];
  const m=new Market({heightAt:()=>.1},line=>lines.push(line));
  await m.load({makeNpc:async()=>({npc:true,h:{group:new Group()},mixer:{update(dt){this.time=(this.time||0)+dt;}}})});
  assert.equal(new Set(m.people).size,stalls.length);
  const pd=m.people[0];
  m.update(.2,stalls[0],10,false);
  assert.ok(pd.inUse && pd.h.group.visible && pd.mixer.time>0);
  m.reply(pd,"greet");m.reply(pd,"greet");m.reply(pd,"taunt");
  assert.equal(lines[0],stalls[0].sample);
  assert.notEqual(lines[1],lines[0]);
  assert.equal(lines[2],stalls[0].chat);
  for(const [h,indoors] of [[22,false],[5,false],[12,true]]){
    m.update(.1,stalls[0],h,indoors);
    assert.ok(m.people.every(p=>!p.h.group.visible));
  }
});

test("every street story offers two working responses with one settlement",()=>{
  assert.equal(Object.keys(SIDE_STORIES).length,30);
  for(const [key,story] of Object.entries(SIDE_STORIES))for(const i of [0,1]){
    const {e,pd,hud,lines}=street(key);
    hud.cash=100;
    assert.equal(e.promptLabel(pd),story.label);
    assert.equal(e.alternateLabel(pd),story.alternate);
    e.interact(pd,i?"taunt":"greet");
    assert.equal(e.interact(pd,"greet"),false);
    assert.equal(hud.cash,100+story.choices[i][1]);
    assert.equal(lines.at(-1).text,story.choices[i][0]);
  }
});

test("district rotation never leaks out-of-town scenes and respects funds",()=>{
  const {e}=street();
  e.world.districtAt=()=>"park";
  for(let i=0;i<100;i++){
    const k=e.pickKind();
    if(SIDE_STORIES[k]) assert.ok(SIDE_STORIES[k].districts.includes("park"));
    e.used.add(k);
  }
  const run=street("fountainfund");
  run.hud.cash=1;
  run.e.interact(run.pd,"greet");
  assert.ok(run.e.cur);
  run.e.interact(run.pd,"taunt");
  assert.equal(run.hud.cash,1);
  assert.equal(run.e.cur,null);
});

import { Float32BufferAttribute } from "three";
import { speakMouth, stopMouth, updateMouths } from "../lowtide/game/speechpose.js";

test("speech moves the jaw and restores the mesh on interruption and completion",()=>{
  const position=new Float32BufferAttribute([0,1,0,0,2,0],3);
  const uv=new Float32BufferAttribute([.5,.22,.5,.51],2);
  const pd={h:{group:new Group(),parts:{head:{mesh:{geometry:{attributes:{position,uv}}}}}}};
  for(const stop of [true,false]){
    speakMouth(pd,new Float32Array(1000).fill(.3),1000,0);
    updateMouths(100);
    assert.ok(position.getY(0)<1);
    assert.equal(position.getY(1),2);
    if(stop)stopMouth(pd);else updateMouths(1200);
    assert.equal(position.getY(0),1);
  }
});

import { PerspectiveCamera } from "three";
import { StreetLife } from "../lowtide/game/streetlife.js";

test("Q (unarmed) targets an open vendor, E samples and R chats, while armed blocks talk",async()=>{
  const lines=[];
  const market=new Market({heightAt:()=>0},line=>lines.push(line));
  await market.load({makeNpc:async()=>({npc:true,h:{group:new Group()},mixer:{update(){}}})});
  const pos=new Vector3(10,0,25),cam=new PerspectiveCamera();
  cam.position.copy(pos);
  cam.lookAt(10,0,27);
  let isUnarmed=true;
  const street=Object.assign(Object.create(StreetLife.prototype),{
    rig:{cam,yaw:Math.PI,pitch:0},player:{pos},market,cool:0,peds:{peds:market.people},unarmed:()=>isUnarmed
  });
  const input=(hold,hit)=>({down:k=>k===hold,hit:k=>k===hit});
  market.update(.12,pos,14,false);
  // holding G no longer activates talk
  assert.equal(street.talk(.05,input("KeyG","KeyE"),true),false);
  // holding Q while armed does not activate talk
  isUnarmed=false;
  assert.equal(street.talk(.05,input("KeyQ","KeyE"),true),false);
  // holding Q while unarmed locks on; E selects positive (sample), R selects negative/alternate (chat)
  isUnarmed=true;
  assert.equal(street.talk(.05,input("KeyQ","KeyE"),true),true);
  assert.equal(street.lock,market.people[0]);
  street.talk(3,input("KeyQ","KeyR"),true);
  assert.deepEqual(lines,[stalls[0].sample,stalls[0].chat]);
  market.update(.05,pos,23,false);
  assert.equal(street.talk(.05,input("KeyQ","KeyE"),true),false);
  assert.equal(street.lock,null);
});

test("iguana and street interactions spawn animated props and emit minimap blips",()=>{
  const {e,pd}=street("iguana");
  assert.ok(e.cur.mesh);
  assert.equal(e.scene.children.length,1);
  // iguana prop sits at the performer's gaze point (lx, lz)
  assert.equal(e.cur.mesh.position.x,e.cur.lx);
  assert.equal(e.cur.mesh.position.z,e.cur.lz);
  assert.equal(typeof e.cur.mesh.userData.animate,"function");
  e.update(.2,true);
  // minimap emits an interaction blip distinct from witnesses/police
  const blips=e.blips();
  assert.equal(blips.length,1);
  assert.equal(blips[0].interaction,true);
  assert.equal(blips[0].kind,"iguana");
  // reacting clears the minimap highlight
  e.interact(pd,"greet");
  assert.equal(e.blips().length,0);
  e.end(false);
  assert.equal(e.scene.children.length,0);
  // every side story and base encounter builds and cleans up its prop cleanly
  for (const kind of ["clock","busker","audition","jar","preacher","cooler","hurricane","mayor","tourist",...Object.keys(SIDE_STORIES)]) {
    const run=street(kind);
    assert.ok(run.e.cur.mesh,`expected prop mesh for ${kind}`);
    run.e.update(.1,true);
    assert.equal(run.e.blips().length,1);
    run.e.end(false);
    assert.equal(run.e.scene.children.length,0);
  }
});
