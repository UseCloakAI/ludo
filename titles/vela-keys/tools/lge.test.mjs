import { Bone, Quaternion, PerspectiveCamera, Vector3 } from "three";
import { Travel } from "../lowtide/game/travel.js?v=dev";
import { Motion, gait } from "../lowtide/game/motion.js?v=dev";
import { buildClips, HOLLIS } from "../lowtide/game/human.js?v=dev";
import { BONE_DEFS, computeMetrics, buildBodyGeometry, buildHeadGeometry,
  buildOutfitGeometry, buildHairGeometry, buildShoesGeometry, HAIR_STYLES } from "../lowtide/game/ps1char_geo.js?v=dev";
import { OUTFIT_DEFS } from "../lowtide/game/ps1char_tex.js?v=dev";

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { seeded } from "../lowtide/lge/index.js?v=dev";
import { Pulse as Core, Active, buoy } from "../lowtide/lge/pulse/ragdoll.js?v=dev";
import { Pulse } from "../lowtide/game/pulse.js?v=dev";
import { hollisLife } from "./hollis-fixture.mjs";
import { Ragdoll } from "../lowtide/game/rig.js?v=dev";
import { makeRag } from "./lge-test/fixture.mjs";

function rag(x = 0) {
  const points = [[0,1,0],[0,1.2,0],[0,1.42,0],[0,1.56,0],[0,1.8,0]];
  for (const s of [-1,1]) points.push([s*.18,1.5,0],[s*.24,1.2,0],[s*.26,.94,0]);
  for (const s of [-1,1]) points.push([s*.1,.94,0],[s*.1,.51,.02],[s*.1,.08,0],[s*.1,.06,.17]);
  return makeRag(points.map(([a,b,c]) => [a+x,b,c]));
}
beforeEach(() => {
  for (const c of Core.live) c.demote();
  Core.random = seeded(42);
  Pulse.setTier(0);
  Pulse.frame(0,{x:0,z:0},[]);
});

test("dead pedestrian drains tone and releases grounded controller", () => {
  const pd = { dead:true, rag:rag() };
  const c = Pulse.drive(pd,{ dying:1, state:"ground" });
  for (let n=0;n<65;n++) { Pulse.frame(1/60,null,[pd]); if (c.on) c.sub(); }
  assert.equal(c.tone,0);
  assert.equal(c.awake(),false);
  assert.equal(Core.live.size,0);
});

test("water exit, elevation and Classic mode clear wet contacts", () => {
  const r = rag();
  let level = 2;
  r.w = { ...r.w, waterAt: () => level };
  buoy(r); assert.equal(r.wet,19);
  level = null;
  for(let n=0;n<12;n++) buoy(r);
  assert.equal(r.wet,0);
  r._wq=0; level=2; buoy(r); r.p[0].y=4; buoy(r);
  assert.equal(r.wet,0);
  globalThis.window = { LT_SET: { get: () => "off" } };
  try {
    Pulse.frame(0,null,[]);
    r.p[0].y=1;
    Ragdoll.water(r);
    assert.equal(r.wet,0);
  } finally { delete globalThis.window; }
});

test("shared admission, priority and eviction", () => {
  Pulse.setTier(2);
  const near = new Active(rag(12));
  assert.equal(near.on,true);
  assert.equal(Core.live.size,1);
  const far = rag(20), before = structuredClone(far.rad);
  assert.equal(Core.canClaim(far.p[0]),false);
  assert.equal(new Active(far).on,false);
  assert.deepEqual(far.rad,before);
  assert.equal(far.ctl,null);
  const closer = new Active(rag());
  assert.equal(closer.on,true);
  assert.equal(near.on,false);
  assert.equal(Core.live.size,1);
});

test("tier changes affect a live rig and metrics include the solver", () => {
  const r = rag();
  let count=0;
  const collide=r.collide.bind(r);
  r.collide=(...args)=>{count++;collide(...args);};
  r.step(1/90);
  assert.equal(count,19*8);
  Pulse.setTier(2); count=0;
  r.step(1/90);
  assert.equal(count,19*5);
  Pulse.frame(1/60,null,[]);
  assert.ok(Pulse.stats().physics>0);
  assert.equal(Pulse.stats().steps,2);
});

test("a released ragdoll settles to sleep on flat ground", () => {
  const pd = { dead:true, rag:rag() };
  const c = Pulse.drive(pd,{ dying:.2, state:"ground" });
  for (let i=0;i<900;i++) {
    Pulse.frame(1/90,null,[pd]);
    if (!pd.rag.step(1/90)) break;
  }
  assert.equal(c.on,false);
  assert.ok(pd.rag.sleep>1.5, String(pd.rag.sleep));
  assert.equal(pd.rag.step(1/90),false);
});

test("Hollis motion loops close without a pose jump", () => {
  const motion = JSON.parse(readFileSync(new URL("../lowtide/assets/human/motion.json", import.meta.url)));
  const m = computeMetrics(HOLLIS);
  const clips = buildClips({ motion }, {
    ...m, height: m.H, parents: BONE_DEFS.map(b => b.parent),
    bones: BONE_DEFS.map(({name}, i) => ({name, position: m.heads[i]}))
  });
  assert.equal(clips.length, 6);
  assert.ok(clips.find(c => c.name === "sneak_pose").duration >= 2);
  for (const clip of clips) for (const track of clip.tracks) {
    const v = track.values, size = track.getValueSize();
    const sign = size === 4 && v.slice(0,4).reduce((dot,x,i) => dot+x*v[v.length-4+i],0) < 0 ? -1 : 1;
    assert.ok(v.every(Number.isFinite));
    for (let i=0; i<size; i++)
      assert.ok(Math.abs(v[i]-sign*v[v.length-size+i]) < .0001, clip.name+" "+track.name);
  }
});

test("current character meshes have valid bones and normalized weights at both detail levels", () => {
  for (const lite of [true, false]) {
    const m = {...computeMetrics(HOLLIS), lite};
    function check(mesh) {
      const {position, skinIndex, skinWeight} = mesh.attributes;
      for (const attr of Object.values(mesh.attributes)) assert.ok(attr.array.every(Number.isFinite));
      assert.ok(skinIndex.array.every(i => i >= 0 && i < BONE_DEFS.length));
      assert.equal(position.count, skinWeight.count);
      if (mesh.index) assert.ok(mesh.index.array.every(i => i < position.count));
      for (let i=0; i<skinWeight.array.length; i+=4) {
        const w = skinWeight.array;
        assert.ok(Math.abs(w[i]+w[i+1]+w[i+2]+w[i+3]-1) < .00001);
      }
    }
    check(buildHeadGeometry(m));
    check(buildShoesGeometry(m));
    for (const id of Object.keys(OUTFIT_DEFS)) {
      check(buildBodyGeometry(m,id));
      check(buildOutfitGeometry(m,id));
    }
    for (const {id} of HAIR_STYLES) if (id !== "bald") check(buildHairGeometry(m,id));
  }
});

test("walk and run stay in phase across a speed change", () => {
  const action = duration => ({ time: .3, getClip: () => ({ duration }) });
  const walk = action(1), run = action(.6);
  for (const speed of [1, 2, 3, 5]) {
    gait({walk, run}, speed, speed/5, 1.7);
    walk.time += walk.timeScale / 30;
    run.time += run.timeScale / 30;
    assert.ok(Math.abs(walk.time - run.time/.6) < 1e-6);
  }
});

test("swim stroke stays continuous through entry and repeated cycles", () => {
  const bones = BONE_DEFS.map(({name}) => Object.assign(new Bone(), {name}));
  const motion = new Motion({ bones, height: 1.7 });
  const prev = new Quaternion();
  for (let i=0; i<180; i++) {
    for (const bone of bones) bone.quaternion.identity();
    motion.pose({swim:true, swimLay:1, speed:1.5, vel:{y:0}}, 1/60);
    const arm = motion.b.upperarm01_R.quaternion;
    assert.ok(prev.angleTo(arm) < .2);
    prev.copy(arm);
  }
});

test("fast travel lands once, restores the camera and stops the audio at 30 and 60 Hz", () => {
  for (const fps of [30, 60]) for (const x of [20, 500, 850]) {
    const camera = new PerspectiveCamera(70, 1, .1, 250);
    camera.position.set(0, 2, 4);
    const player = {pos: new Vector3(), vel: new Vector3(1,0,0), yaw: 0};
    const rig = {
      baseFov: 70,
      update() { camera.position.copy(player.pos); camera.position.z += 4; }
    };
    const events = [];
    let trips = 0, stops = 0, landings = 0, duration;
    const sfx = {
      switchRise() { events.push("wind"); },
      switchHop() { events.push("cut"); },
      glideWhoosh() { events.push("glide"); },
      skyBed: () => ({ stop() { stops++; } }),
      switchLand() { events.push("land"); landings++; },
      duckAll(sec) { duration = sec; }
    };
    const travel = new Travel({camera, player, rig, sfx, world: { heightAt: () => 10 }});
    const spot = {ok:true, x, z:0};
    assert.ok(travel.start(spot, () => trips++));
    assert.equal(travel.start(spot), false);
    let altitude, orientation, fov;
    let frames = 0, maxWarp = 0, maxSpeed = 0;
    while (travel.active && frames < 10*fps) {
      const previousX = travel._f.x;
      travel.update(1/fps);
      if (travel.segs[travel.i]?.cue === "glide") {
        altitude ??= camera.position.y;
        orientation ??= camera.quaternion.clone();
        fov ??= camera.fov;
        assert.ok(Math.abs(camera.position.y - altitude) < 1e-6);
        assert.ok(camera.quaternion.angleTo(orientation) < 1e-5);
        assert.equal(camera.fov, fov);
        maxWarp = Math.max(maxWarp, travel.fx.lens);
        maxSpeed = Math.max(maxSpeed, Math.abs(travel._f.x - previousX) * fps);
      }
      assert.ok(camera.position.toArray().every(Number.isFinite));
      frames++;
    }
    const glide = travel.segs.find(s => s.cue === "glide");
    assert.ok(maxSpeed > 2.5 * x / glide.dur);
    assert.ok(maxWarp > .25 && maxWarp <= .42);
    assert.equal(travel.fx.lens, 0);
    assert.deepEqual(events, ["wind","cut","wind","cut","glide","wind","cut","wind","land"]);
    assert.ok(duration >= 8 && duration <= 9.1);
    assert.ok(Math.abs(frames/fps - duration) < .04);
    assert.deepEqual([trips, stops, landings], [1,1,1]);
    assert.equal(camera.far, 250);
    assert.equal(camera.fov, 70);
    assert.deepEqual(player.pos.toArray(), [spot.x,10,0]);
    assert.equal(player.vel.length(), 0);
    assert.ok(travel.cooldown > 0);
  }
});

import { districtOf, islandOutline } from "../lowtide/game/world.js?v=dev";
import { Mask, buildRoads, inPoly } from "../lowtide/game/city/roads.js?v=dev";
import { Interiors } from "../lowtide/game/interiors.js?v=dev";
import { Carry } from "../lowtide/game/carry.js?v=dev";
import { startle, flinch } from "../lowtide/game/reactions.js?v=dev";

test("Cypress Sound has connected streets on dry land", () => {
  const outline = islandOutline();
  const { edges, nodes } = buildRoads(new Mask(-450, -596, 450, 336));
  assert.equal(districtOf(0, -460), "sound");
  const north = nodes.filter(n => n.z < -380);
  assert.ok(north.length >= 7);
  for (const n of north) assert.ok(n.deg >= 2);
  for (const e of edges) for (const p of e.pl.pts) {
    if (p.z < -380) assert.ok(inPoly(p.x, p.z, outline), e.name);
  }
});

test("a body at an interior exit cannot consume E or obscure the exit prompt", () => {
  const player = { pos: new Vector3(0, 0, 1) };
  const noop = () => {};
  const room = Object.assign(Object.create(Interiors.prototype), {
    player, inside: { exit: { x: 0, z: 0 } }, tickInside: noop, showPrompt: noop,
    cut: callback => callback(), leave() { this.inside = null; }
  });
  const carry = Object.assign(Object.create(Carry.prototype), {
    player, tickFlying: noop, syncStowed: noop, tickBound: noop, showPrompt: noop,
    find: () => ({ kind: "body", at: player.pos }), pick: () => assert.fail("picked up body")
  });
  let presses = 1;
  const input = { hit: key => key === "KeyE" && presses-- === 1 };
  carry.update(.016, input, true, room);
  assert.equal(carry.offer, null);
  assert.equal(room.update(.016, input, null, .016, carry.offer), true);
  assert.equal(room.inside, null);
});

test("outside exit range a closer pickup wins over a distant counter", () => {
  const room = Object.assign(Object.create(Interiors.prototype), {
    player: { pos: new Vector3() }, inside: { exit: { x: 3, z: 0 } },
    counterNear: () => ({ x: 1.8, z: 0 }), seatNear: () => null, grabNear: () => null
  });
  assert.equal(room.preferInteraction({ x: .3, z: 0 }), false);
  assert.equal(room.preferInteraction({ x: 2, z: 0 }), true);
});

test("startle respects distance, recovery, and skipped animation frames", () => {
  const pd = { h: { group: { visible: true } } };
  startle(pd, 25);
  assert.equal(pd.flinch, undefined);
  startle(pd, 2);
  assert.ok(pd.shock > .9);
  flinch(pd, .1, false);
  startle(pd, 2);
  assert.ok(pd.flinch < .5);
  flinch(pd, 1, false);
  assert.equal(pd.flinch, 0);
});

import { Matrix4, Scene } from "three";
import { MODELS, buildModel } from "../lowtide/game/carmodels.js?v=dev";
import { Fleet } from "../lowtide/game/carrender.js?v=dev";
import { nearestPanel, setPanel, advancePanels, windshieldLaunch } from "../lowtide/game/carpanels.js?v=dev";

test("each parked car offers independently reversible panels on both sides at any heading", () => {
  for (const m of MODELS) for (const a of [0, 1.7, -2.3]) {
    const c = { m, a, x:20, z:-13, vx:0, vz:0 };
    const targets = [["hood",0,m.L/2+.45],["trunk",0,-m.L/2-.45]];
    for (const side of [-1,1]) {
      targets.push([side===1?"door":"door2",side*(m.W/2+.5),m.cab.zB+.18]);
      if (m.doors===4) targets.push([side===1?"rear":"rear2",side*(m.W/2+.5),m.axle[1]+.34]);
    }
    for (const [key,x,z] of targets) {
      const p = new Vector3(c.x+x*Math.cos(a)+z*Math.sin(a),0,c.z-x*Math.sin(a)+z*Math.cos(a));
      assert.equal(nearestPanel(c,p,2.3)?.key,key,m.id);
      setPanel(c,key,true);
      advancePanels(c,.2);
      const halfway = c.panels[key].value;
      assert.ok(halfway>0 && halfway<1);
      setPanel(c,key,false);
      advancePanels(c,.02);
      assert.ok(c.panels[key].value<halfway);
      setPanel(c,key,true);
      advancePanels(c,1);
    }
    assert.equal(Object.keys(c.panels).length,m.doors+2);
    c.vx=5;
    advancePanels(c,1);
    assert.equal(c.panels,null);
    assert.equal(c.door+c.door2,0);
  }
});

test("all fleet hinges carry their glass and accessories, damage stays on one car", () => {
  const fleet=new Fleet(new Scene());
  for (const m of MODELS) {
    const car={m,x:0,z:0,a:0,mods:{hood:1,kit:1,tint:1}};
    const d=fleet.detail(car);
    assert.equal(Object.keys(d.panels).length,m.doors,m.id);
    for (const key of Object.keys(d.panels)) setPanel(car,key,true);
    advancePanels(car,1);
    d.place(new Matrix4(),1,1);
    assert.ok(d.panels.hood.insert.visible);
    if (!m.bed) assert.ok(d.panels.trunk.insert.visible);
    if (!m.livery && !m.cargo) assert.ok(d.panels.hood.pivot.children.length>=2);
    if (!m.livery && !m.bed && !m.cargo) assert.ok(d.panels.trunk.pivot.children.length>=(m.cab.hatch?3:2));
    for (const [panes,g,pivot] of d.windows) for (const pane of panes) {
      const point=new Vector3().fromArray(pane.c);
      if (pivot) point.sub(pivot.position).applyQuaternion(pivot.quaternion).add(pivot.position);
      assert.ok(d.paneDistance(point,g,pane,pivot)<.01,m.id);
      d.smash(g,pane);
      assert.equal(pane.ok,false);
      const attr=g.attributes.position;
      for(let k=pane.start;k<pane.start+pane.count;k++)
        assert.ok(new Vector3().fromBufferAttribute(attr,k).distanceTo(new Vector3(...pane.c))<1e-5);
    }
    assert.ok(d.dirty);
    fleet.drop(car);
    const fresh=fleet.detail({m,x:0,z:0,a:0});
    assert.ok(fresh.windows.every(([list])=>list.every(p=>p.ok)));
    assert.ok(fresh.glass.attributes.position.array.some((v,i)=>v!==d.glass.attributes.position.array[i]));
    fleet.drop(fresh.c);
    for (const lod of [0,1]) {
      const g=buildModel(m,0,lod);
      for (const part of [g.body,g.door,g.door2,...g.panels.map(p=>p.body)]) {
        assert.ok(part.attributes.position.count>0);
        assert.ok(part.attributes.position.array.every(Number.isFinite));
      }
    }
  }
  fleet.shards.tick(1);
  assert.equal(fleet.shards.mesh.visible,false);
  assert.equal(fleet.details.size,0);
});

test("windshield ejection requires sudden forward deceleration in an upright frontal impact", () => {
  assert.ok(windshieldLaunch(29,2,.96,0)>0);
  for(const args of [[0,-25,1,0],[12,0,1,0],[31,23,1,0],[30,1,.3,0],[-28,0,1,0],[30,0,1,Math.PI]])
    assert.equal(windshieldLaunch(...args),0);
});

import { boxBox, impulse, initPhys, crash } from "../lowtide/game/carphys.js?v=dev";
import { acceptImpact, impactLoad, mechanicalLoad, suspensionHit } from "../lowtide/game/carimpact.js?v=dev";
import { Vehicles } from "../lowtide/game/vehicles.js?v=dev";
import { Damage } from "../lowtide/game/cardamage.js?v=dev";

const sedan=MODELS.find(m=>m.id==="marlin");
const frontLoad=(speed,x=0,share=1,width=0)=>impactLoad(sedan,
  new Vector3(x,.54,sedan.L/2),new Vector3(0,0,-1),speed,share,width);

test("wall contacts centre on the overlap, including rotated and partial hits",()=>{
  for (const a of [0,.73,-1.94]) {
    const sn=Math.sin(a), cs=Math.cos(a);
    const ct=boxBox(0,0,a,.9,2,2.45*sn,2.45*cs,a,5,.5);
    assert.ok(Math.abs(ct.width-1.8)<1e-6);
    assert.ok(Math.abs(ct.p[0]*cs-ct.p[1]*sn)<1e-6);
    const c={x:0,z:0,a,vx:sn*15,vz:cs*15};
    initPhys(c,sedan);
    impulse(c,null,ct.n,ct.p);
    assert.ok(Math.abs(c.om)<1e-6);
  }
  const edge=boxBox(0,0,0,.9,2,1.1,2.45,0,.5,.5);
  assert.ok(Math.abs(edge.p[0]-.75)<1e-6);
  assert.ok(Math.abs(edge.width-.3)<1e-6);
});

test("damage uses normal speed, mass share, contact width and one load per impact",()=>{
  assert.equal(frontLoad(3),null);
  assert.equal(frontLoad(6,0,.5),null);
  assert.ok(frontLoad(5).depth<.02);
  assert.ok(frontLoad(15,.83).depth<frontLoad(15).depth);
  assert.ok(frontLoad(15,0,1,1.8).depth<frontLoad(15).depth);
  const c={}, first=frontLoad(9);
  assert.ok(acceptImpact(c,first,0));
  assert.ok(!acceptImpact(c,frontLoad(9),.03));
  const second=frontLoad(13), third=frontLoad(17);
  assert.ok(acceptImpact(c,second,.04));
  assert.ok(acceptImpact(c,third,.05));
  assert.ok(Math.abs(first.depth+second.depth+third.depth-frontLoad(17).depth)<1e-6);
  assert.ok(acceptImpact(c,frontLoad(10),.3));
});

test("crush zones protect mechanical parts, direct wheel hits stay local",()=>{
  const m=sedan, c={m};
  const minor=mechanicalLoad(m,frontLoad(9)), moderate=mechanicalLoad(m,frontLoad(14));
  assert.equal(minor.radiator+minor.engine,0);
  assert.ok(moderate.radiator>0 && moderate.engine===0);
  assert.ok(mechanicalLoad(m,frontLoad(25)).engine>0);
  const rear=impactLoad(m,new Vector3(0,.46,-m.L/2),new Vector3(0,0,1),30);
  assert.ok(mechanicalLoad(m,rear).tank>0);
  assert.equal(mechanicalLoad(m,rear).engine,0);
  const side=impactLoad(m,new Vector3(m.W/2,.43,m.axle[0]),new Vector3(-1,0,0),24);
  for(let i=0;i<15;i++) suspensionHit(c,side);
  assert.ok(c.bent[0]<0 && c.bent[0]>=-.115);
  assert.deepEqual(c.bent.slice(1),[0,0,0]);
  assert.ok(c.camber[0]>0 && c.camber[0]<=.22);
  initPhys(c,m); c.a=0;
  crash(c,[0,-1],25);
  assert.equal(c.airT,0);
  crash(c,[1,0],22);
  assert.ok(c.airT>0 && c.flipV<0);
});

const movedPanel=g=>g.attributes.position.array.some((v,i)=>v!==g.userData.orig[i]);
test("all model variants buckle the impacted panels without mutating the shared model",()=>{
  const fleet=new Fleet(new Scene());
  for (const m of MODELS) {
    const c={m,x:0,z:0,a:0}, d=fleet.detail(c);
    const point=new Vector3(0,.53,m.L/2), dir=new Vector3(0,0,-1);
    const original=d.panels.hood.shell.userData.orig.slice();
    const result=d.hit(point,dir,34);
    assert.ok(movedPanel(d.panels.hood.shell),m.id);
    assert.ok(!movedPanel(d.panels.trunk.shell) && !movedPanel(d.door) && !movedPanel(d.door2),m.id);
    const bumper=result.parts.find(p=>p.tag==="bumperF");
    assert.ok(bumper && bumper.positions.length>36*3 && bumper.positions.every(Number.isFinite),m.id);
    assert.ok(!d.hit(point,dir,34).parts.some(p=>p.tag==="bumperF"));
    for (const g of d.shells) assert.ok(g.attributes.position.array.every(Number.isFinite),m.id);
    fleet.drop(c);
    const fresh=fleet.detail(c);
    assert.deepEqual(fresh.panels.hood.shell.attributes.position.array,original);
    const side=new Vector3(m.W/2,.53,(m.cab.zB+m.cab.zf)*.5);
    fresh.hit(side,new Vector3(-1,0,0),12);
    assert.ok(movedPanel(fresh.door) && !movedPanel(fresh.door2),m.id);
    fleet.drop(c);
  }
});

test("parking taps skip private meshes and small dents survive distant batching",()=>{
  const scene=new Scene(), fleet=new Fleet(scene);
  const v=Object.assign(Object.create(Vehicles.prototype),{fleet,sfx:{}});
  v.damage=new Damage({scene,vehicles:v,world:{}});
  const c={a:0,x:0,z:0,vx:27,vz:2};
  initPhys(c,sedan);
  const p=[0,c.S.hl], n=[0,-1];
  v.hit(c,p,n,impulse(c,null,n,p));
  assert.ok(!c.detail && !c.dmg && fleet.details.size===0);
  v.hit(c,p,n,6,{S:c.S});
  assert.ok(!c.detail);
  v.hit(c,p,n,5);
  const d=c.detail, hood=d.panels.hood.shell;
  assert.ok(movedPanel(hood));
  const cam=new PerspectiveCamera(60,1,.1,200);
  cam.position.z=75;
  fleet.render([c],cam,1/60);
  assert.ok(!d.group.visible && fleet.byId[sedan.id].nF===1);
  cam.position.z=9;
  fleet.render([c],cam,1/60);
  assert.ok(d.group.visible && movedPanel(hood));
  d.smash(d.glass,d.panes[0]);
  cam.position.z=75;
  fleet.render([c],cam,1/60);
  assert.ok(d.group.visible && !d.panes[0].ok);
  fleet.drop(c);
});

test("a lamp follows its mount, goes dark, then comes loose only once",()=>{
  const fleet=new Fleet(new Scene());
  const car={x:0,z:0,a:0,m:sedan};
  const d=fleet.detail(car), n=new Vector3(0,0,-1);
  const lens=d.body.userData.ranges.find(r=>r.tag==="head0");
  const p=new Vector3(...lens.c);
  d.hit(p,n,6);
  assert.ok(d.lamps.head0 && d.mounts.head0.z<0);
  const first=d.hit(p,n,11);
  assert.ok(!d.lamps.head0 && d.lamps.head1);
  assert.ok(!first.parts.some(part=>part.tag==="head0"));
  const second=d.hit(p,n,18);
  assert.ok(second.parts.some(part=>part.tag==="head0"));
  assert.ok(!d.hit(p,n,18).parts.some(part=>part.tag==="head0"));
  fleet.drop(car);
});

import { BRANDS as islandBrands, brandForSign } from "../lowtide/game/city/brands.js?v=dev";
import { SIGNS, SHOP_KIND } from "../lowtide/game/city/types.js?v=dev";
import { sign, svg } from "./ident/ink.mjs";

test("the studio film, storefronts and exported trade signs share the island brands",()=>{
  assert.equal(brandForSign.size,Object.keys(islandBrands).length);
  for (const [key,b] of Object.entries(islandBrands)) {
    assert.equal(brandForSign.get(b.lines.join(" ")),b);
    if (key!=="sawgrass") {
      assert.ok(SIGNS.shop.includes(b.sign));
      assert.equal(SHOP_KIND[b.sign],b.kind);
    }
    const art=readFileSync(new URL("./ident/signs/"+key+".svg",import.meta.url),"utf8");
    assert.equal(art,svg(sign(key),"-168 -64 336 128"));
  }
});

import { SearchGrid, difficulty, DIFFS } from "../lowtide/game/dispatch.js?v=dev";
import { call as witnessCall, credibility as witnessCredibility } from "../lowtide/game/witness.js?v=dev";
import { Nav as IndoorNav } from "../lowtide/game/routines.js?v=dev";
import { Nav as RoadNav } from "../lowtide/game/nav.js?v=dev";
import { MentalState } from "../lowtide/game/mental.js?v=dev";
import { ThreatBus } from "../../../lge/ai.js?v=dev";

test("SearchGrid diffuses heat continuously and releases claimed cells cleanly on owner removal", () => {
  const lanes = [
    { major: true, to: { deg: 4 }, pts: [{ x: 10, z: 10 }, { x: 20, z: 10 }, { x: 50, z: 10 }, { x: 60, z: 10 }, { x: 90, z: 10 }] },
    { major: false, to: { deg: 2 }, pts: [{ x: 10, z: 50 }, { x: 20, z: 50 }, { x: 50, z: 50 }] }
  ];
  const sg = new SearchGrid(lanes);
  const count = sg.build(20, 20, 120, 60, 20);
  assert.ok(count >= 3 && sg.cells.length === count);
  const c0 = sg.assign(7, 12, 12);
  assert.ok(c0 && c0.owner === 7);
  sg.releaseOwner(7);
  assert.equal(c0.owner, -1);
  // Clear c0 at t=0; leave adjacent cells hot; after reheatDelay, diffuse() should raise c0's heat and eventually reopen it
  sg.markDone(c0, 0);
  assert.equal(c0.done, true);
  assert.equal(c0.heat, 0);
  for (let i = 0; i < 15; i++) sg.diffuse(1.0, 25 + i, 10);
  assert.ok(c0.heat > 0.35, `cleared cell next to hot neighbor should reheat (got ${c0.heat})`);
  assert.equal(c0.done, false);
  const d = difficulty();
  assert.ok(d.attackTokens >= 1 && d.flankWeight > 0 && DIFFS.hard.attackTokens >= DIFFS.easy.attackTokens);
});

test("Witness call grammar handles null info, masked/empty weapon, and credibility scoring", () => {
  const safeLines = witnessCall(null, "Main Street", 0.4);
  assert.ok(Array.isArray(safeLines) && safeLines.length >= 2);
  for (const line of safeLines) {
    assert.equal(typeof line, "string");
    assert.ok(line.length > 0 && !line.includes("undefined") && !line.includes("null"));
    assert.ok(!/\$[A-Za-z]/.test(line) && !line.includes("[") && !line.includes("]"));
  }
  const maskedLines = witnessCall({ kind: "shots", masked: true, weapon: "", perp: "woman", carDesc: "red sedan", fleeDir: "north", dist: 12, night: 0 }, "Bay Ave", 0.3);
  assert.ok(Array.isArray(maskedLines) && maskedLines.length >= 2);
  const joined = maskedLines.join(" ");
  assert.ok(!joined.includes("undefined") && !joined.includes("null"));
  assert.ok(!/\$[A-Za-z]/.test(joined) && !joined.includes("[") && !joined.includes("]"));
  const hi = witnessCredibility({ dist: 8, masked: false, night: 0 });
  const lo = witnessCredibility({ dist: 50, masked: true, night: 1 });
  assert.ok(hi > lo && hi <= 1 && lo >= 0.1);
});

test("IndoorNav routes around blocking furniture via GridAStar without corner clipping", () => {
  // 10m x 10m room with a solid partition wall at x=[4.5, 5.5], z=[0, 7.5] leaving gap at z>7.5
  const nav = new IndoorNav(10, 10, [[4.5, 5.5, 0.0, 7.5]]);
  const path = nav.path(2.0, 2.0, 8.0, 2.0);
  assert.ok(Array.isArray(path) && path.length >= 3);
  // Every intermediate waypoint must avoid the wall footprint
  assert.ok(path.some(([, z]) => z > 7.3));
  for (let i = 0; i < path.length - 1; i++) {
    assert.ok(nav.clear(path[i], path[i + 1]), `segment ${i} must stay clear of furniture`);
  }
});

test("RoadNav spatial nearest lookup and PathBudget prioritize urgent pursuit routes", () => {
  // Minimal 3-lane ring graph
  const mkPts = (x0, z0, x1, z1) => [
    { x: x0, z: z0 },
    { x: (x0 + x1) * 0.5, z: (z0 + z1) * 0.5 },
    { x: x1, z: z1 }
  ];
  const l0 = { e: 1, to: 1, L: 20, cruise: 12, pts: mkPts(0, 0, 20, 0), out: [] };
  const l1 = { e: 2, to: 2, L: 20, cruise: 12, pts: mkPts(20, 0, 20, 20), out: [] };
  const l2 = { e: 3, to: 3, L: 20, cruise: 12, pts: mkPts(20, 20, 0, 20), out: [] };
  l0.out.push(l1); l1.out.push(l2); l2.out.push(l0);
  const rnav = new RoadNav([l0, l1, l2], { maxPerFrame: 1, maxMs: 5 });
  assert.equal(rnav.nearest(10, 0.5), l0);
  const order = [];
  rnav.requestRoute("civ_1", 1, l0, l2, {}, (p) => order.push(["civ", p && p.length]));
  rnav.requestRoute("cop_1", 10, l0, l2, {}, (p) => order.push(["cop", p && p.length]));
  rnav.stepBudget(1, 5);
  assert.deepEqual(order, [["cop", 3]]);
  rnav.stepBudget(1, 5);
  assert.deepEqual(order, [["cop", 3], ["civ", 3]]);
});

test("MentalState social aura and rest recovery remain bounded and responsive", () => {
  const m = new MentalState({});
  m.score = 60;
  assert.ok(m.getSocialAura() > 0.4 && m.getSocialAura() <= 1);
  m.score = -80;
  m.agitation = 0.8;
  assert.ok(m.getSocialAura() < -0.7 && m.getSocialAura() >= -1);
  m.rest(2.0);
  m._t += 2; m._flushPending();   // a felt shift lands a beat after the act
  assert.ok(m.score > -80 && m.agitation < 0.8);
});

test("ThreatBus synchronized sim clock emits unique event ids and expires old events", () => {
  const bus = new ThreatBus(8);
  bus.tick(1.0);
  const a = bus.emit(10, 10, "gunshot", 0.9, 40);
  assert.ok(a.id > 0);
  bus.tick(1.0);
  const b = bus.emit(30, 30, "explosion", 1.5, 60);
  assert.ok(b.id > a.id);
  assert.equal(bus.strongestNear(28, 28, 0).id, b.id);
  bus.tick(10.0);
  assert.equal(bus.strongestNear(28, 28, 0), null);
});


test("deep contact with a thin barrier keeps the impulse and skid audio finite", () => {
  for (const a of [0, .73, -1.94]) {
    const sn = Math.sin(a), cs = Math.cos(a);
    for (const thickness of [.1, .001, 0]) {
      const ct = boxBox(0, 0, a, 1, 2, .5*sn, .5*cs, a, 5, thickness);
      assert.ok(ct && ct.p.every(Number.isFinite));
      assert.ok(Math.abs(ct.p[0]*sn + ct.p[1]*cs - .5) < 1e-6);
      const car = { x: 0, z: 0, a, vx: sn*10.73, vz: cs*10.73 };
      initPhys(car, sedan);
      assert.ok(impulse(car, null, ct.n, ct.p) > 0);
      assert.ok([car.vx, car.vz, car.om].every(Number.isFinite));
      const v = Object.assign(Object.create(Vehicles.prototype), {
        car, ctl: { steer: 0, thr: 0 }, skid: { set(s) { assert.ok(Number.isFinite(s)); } }
      });
      v.drive(1/120, { hit: () => false, down: () => false });
    }
  }
});

/* ---- LGE: Pulse animation (lge/pulse/animate.js) ---- */
import { Animator } from "../lowtide/lge/pulse/animate.js?v=dev";
import { Group } from "three";
function miniRig() {
  const g = new Group(), mk = (parent, x, y, z) => { const b = new Bone(); b.position.set(x, y, z); parent.add(b); return b; };
  const hips = mk(g, 0, 1, 0), spine = mk(hips, 0, 0.12, 0), chest = mk(spine, 0, 0.2, 0), neck = mk(chest, 0, 0.22, 0), head = mk(neck, 0, 0.1, 0);
  const arm = (s) => { const u = mk(chest, s * 0.18, 0.18, 0), l = mk(u, 0, -0.28, 0), w = mk(l, 0, -0.26, 0); return [u, l, w, mk(w, 0, -0.08, 0)]; };
  const leg = (s) => { const u = mk(hips, s * 0.1, -0.05, 0), l = mk(u, 0, -0.45, 0), f = mk(l, 0, -0.43, 0); return [u, l, f, mk(f, 0, -0.05, 0.12)]; };
  const B = { hips, spine, chest, neck, head, armL: arm(1), armR: arm(-1), legL: leg(1), legR: leg(-1) };
  const all = []; g.traverse((o) => { if (o.isBone) all.push(o); });
  return { g, B, rest: () => { for (const b of all) b.quaternion.identity(); g.updateMatrixWorld(true); } };
}
const calmS = (o = {}) => ({ speed: 0, exert: 0, fear: 0, inj: null, looking: false, busy: false, apply: true, ...o });
const angle = (q) => 2 * Math.acos(Math.min(1, Math.abs(q.w)));

test("Pulse idle animation is subtle, repeatable and never piles up", () => {
  const a = miniRig(), b = miniRig(), A = new Animator(a.g, a.B, 7), Bn = new Animator(b.g, b.B, 7);
  let peak = 0;
  for (let n = 0; n < 1800; n++) {   // 30 s: breathing, weight shifts, glances, a fidget or two
    a.rest(); b.rest(); A.update(1 / 60, calmS()); Bn.update(1 / 60, calmS());
    a.g.traverse((o) => { if (o.isBone) peak = Math.max(peak, angle(o.quaternion)); });
  }
  const qa = [], qb = []; a.g.traverse((o) => o.isBone && qa.push(o.quaternion.toArray())); b.g.traverse((o) => o.isBone && qb.push(o.quaternion.toArray()));
  assert.deepEqual(qa, qb);
  assert.ok(peak > 0.005 && peak < 1.2, "peak " + peak);
  // a frame the mixer skipped: the pose it left is not touched
  const before = qa.flat(); A.update(1 / 60, calmS({ apply: false }));
  const after = []; a.g.traverse((o) => o.isBone && after.push(...o.quaternion.toArray()));
  assert.deepEqual(after, before);
});

test("Pulse weight shifts keep the feet planted", () => {
  const a = miniRig(), A = new Animator(a.g, a.B, 3), P = new Vector3();
  a.rest(); const L0 = a.B.legL[2].getWorldPosition(new Vector3()), R0 = a.B.legR[2].getWorldPosition(new Vector3());
  let worst = 0;
  for (let n = 0; n < 1200; n++) {
    a.rest(); A.update(1 / 60, calmS({ busy: true })); a.g.updateMatrixWorld(true);
    worst = Math.max(worst, a.B.legL[2].getWorldPosition(P).distanceTo(L0), a.B.legR[2].getWorldPosition(P).distanceTo(R0));
  }
  assert.ok(worst < 0.025, "feet moved " + worst);
});

test("Pulse hit reactions go the way of the push and settle", () => {
  const hit = miniRig(), base = miniRig(), H = new Animator(hit.g, hit.B, 11), Bs = new Animator(base.g, base.B, 11);
  H.hit(1, 0, "chest", 1); Bs.hit(1, 0, "chest", 0);   // same randomness used, no push on the second
  let dx = 0;
  for (let n = 0; n < 12; n++) { hit.rest(); base.rest(); H.update(1 / 60, calmS()); Bs.update(1 / 60, calmS()); }
  hit.g.updateMatrixWorld(true); base.g.updateMatrixWorld(true);
  dx = hit.B.head.getWorldPosition(new Vector3()).x - base.B.head.getWorldPosition(new Vector3()).x;
  assert.ok(dx > 0.02, "head moved " + dx);   // pushed toward +x, the top of the body goes that way
  for (let n = 0; n < 240; n++) H.update(1 / 60, calmS());
  assert.equal(H.busy, false);
  // a leg hit buckles that knee, not the other
  const k = miniRig(), K = new Animator(k.g, k.B, 5);
  K.hit(0, -1, "legL", 1);
  for (let n = 0; n < 8; n++) { k.rest(); K.update(1 / 60, calmS({ busy: true })); }
  assert.ok(angle(k.B.legL[1].quaternion) > angle(k.B.legR[1].quaternion) + 0.1);
  // turned round, the push is still read in the world
  const t = miniRig(), T = new Animator(t.g, t.B, 11), tb = miniRig(), TB = new Animator(tb.g, tb.B, 11);
  t.g.rotation.y = tb.g.rotation.y = Math.PI / 2; T.hit(1, 0, "chest", 1); TB.hit(1, 0, "chest", 0);
  for (let n = 0; n < 12; n++) { t.rest(); tb.rest(); T.update(1 / 60, calmS()); TB.update(1 / 60, calmS()); }
  t.g.updateMatrixWorld(true); tb.g.updateMatrixWorld(true);
  assert.ok(t.B.head.getWorldPosition(new Vector3()).x - tb.B.head.getWorldPosition(new Vector3()).x > 0.02);
});

test("Pulse animation: setting, distance and the per-frame cap", () => {
  Pulse.setTier(2);
  const peds = []; for (let i = 0; i < 9; i++) { const r = miniRig(); peds.push({ h: { group: r.g }, B: r.B, mixed: true }); }
  Pulse.frame(0, { x: 0, z: 0 }, []);
  let n = 0; for (const pd of peds) if (Pulse.animate(pd, pd.h.group, 1 / 60, 5, { speed: 0 })) n++;
  assert.equal(n, 6);
  assert.equal(Pulse.stats().anim, 6);
  assert.equal(Pulse.animate(peds[0], peds[0].h.group, 1 / 60, 30, {}), false);   // too far for very low
  globalThis.window = { LT_SET: { get: () => "off" } };
  try { Pulse.frame(0, null, []); assert.equal(Pulse.animate(peds[0], peds[0].h.group, 1 / 60, 2, {}), false); }
  finally { delete globalThis.window; Pulse.frame(0, null, []); }
  Pulse.react(peds[1], { dir: new Vector3(0, 0, 1), force: 4, damage: 20 }, "armR");
  assert.ok(peds[1].anim.busy);
  Pulse.reset(peds[1]); assert.equal(peds[1].anim.busy, false);
});

test("Pulse animation on bones the clips don't animate stays put", () => {
  const a = miniRig(), A = new Animator(a.g, a.B, 9);
  a.rest(); A.hit(0, 1, "chest", 1);
  let peak = 0;
  for (let n = 0; n < 600; n++) { A.update(1 / 60, calmS()); peak = Math.max(peak, angle(a.B.chest.quaternion)); }   // no rest(): nothing rewrites the bones
  assert.ok(peak < 0.6, "piled up to " + peak);
  assert.ok(angle(a.B.chest.quaternion) < 0.2);
});

test("player priority survives crowd pressure and a tier drop without adding slots", () => {
  const crowd = new Active(rag());
  const focus = new Active(rag(7), {priority:1});
  Pulse.setTier(2);
  assert.equal(crowd.on,false);
  assert.equal(focus.on,true);
  assert.equal(new Active(rag()).on,false);
  focus.release();
  const near = new Active(rag());
  assert.equal(near.on,true);
  assert.equal(new Active(rag(5),{priority:1}).on,true);
  assert.equal(near.on,false);
  assert.equal(Core.live.size,1);
});

test("Hollis takes a second hit on the same rig and blends back at 30 and 60 Hz on every tier", t => {
  t.mock.method(Math,"random",seeded(32));
  for (const tier of [0,1,2]) for (const fps of [30,60]) {
    Pulse.setTier(tier);
    const life = hollisLife(), p = life.player, dt = 1/fps;
    life.fling({dir:new Vector3(1,0,0),force:6},2.5);
    const r = life.rag, c = Pulse.ctl(life);
    assert.ok(c?.on);
    life.update(dt);
    const prev = r.o[0].clone();
    life.fling({dir:new Vector3(0,0,1),force:4},1);
    assert.equal(life.rag,r);
    assert.equal(Pulse.ctl(life),c);
    assert.ok(prev.distanceTo(r.o[0])>0);
    assert.ok(life.knock>2);
    const states = new Set();
    let elapsed=dt;
    while (life.down && elapsed<4) {
      states.add(c.state);
      life.update(dt);
      elapsed+=dt;
      assert.ok(Number.isFinite(p.pos.length()));
    }
    assert.ok(states.has("ground") && states.has("rise"), [...states].join());
    assert.ok(Math.abs(elapsed-2.5) < dt*1.1);
    assert.equal(p.ground,true);
    assert.equal(p.pos.y,0);
    assert.ok(p.blend);
    assert.equal(Core.live.size,0);
    for (let n=0;n<fps;n++) Pulse.settle(p,p.model,dt);
    assert.equal(p.blend,null);
  }
});

test("airborne and submerged knockdowns do not snap Hollis to the terrain", t => {
  t.mock.method(Math,"random",seeded(32));
  const air = hollisLife(70);
  air.player.vel.y = 5;
  air.fling({force:2},.1);
  assert.ok(air.rag.p[0].y > air.rag.o[0].y);
  air.update(.1);
  assert.ok(air.down);
  for (let i=0;i<85 && air.down;i++) air.update(1/60);
  assert.ok(!air.down && !air.player.ground && air.player.pos.y > 10);
  const sea = hollisLife();
  sea.world.waterAt = () => ({y:2, bed:0});
  sea.fling({force:2},.1);
  sea.update(.1);
  assert.ok(!sea.down && !sea.player.ground);
  assert.equal(sea.player.pos.y,.7);
  assert.equal(Core.live.size,0);
});

test("death and arrest interrupt an active get-up and surrender the slot", () => {
  for (const end of ["bust","die"]) {
    const life = hollisLife();
    life.fling({force:4},1);
    life[end]({});
    life.update(.1);
    assert.equal(Core.live.size,0);
    assert.ok(life.down && !life.player.blend);
  }
});

test("a hard landing produces a surface cue once, with no chatter at rest", t => {
  t.mock.method(Math,"random",seeded(32));
  for (const fps of [30,60]) {
    const life = hollisLife(2);
    const sounds = [];
    life.world.surfaceAt = () => "wood";
    life.sfx.bodyFall = (...args) => sounds.push(args);
    life.fling({force:2},3);
    for (let i=0;i<fps*2;i++) life.update(1/fps);
    assert.equal(sounds.length,1,JSON.stringify(sounds));
    assert.ok(sounds[0][0] > 3);
    assert.deepEqual(sounds[0].slice(1),["wood",0]);
    Pulse.reset(life);
  }
});

test("Classic mode stays passive and uses the same knockdown timer", t => {
  t.mock.method(Math,"random",seeded(32));
  const oldWindow = globalThis.window;
  try {
    globalThis.window = {LT_SET:{ get:()=>"off" }};
    Pulse.frame(0,null,[]);
    const life = hollisLife();
    life.fling({force:5},2);
    assert.equal(Pulse.ctl(life),null);
    for (let i=0;i<59;i++) life.update(1/30);
    assert.ok(life.down);
    for (let i=0;i<2;i++) life.update(1/30);
    assert.ok(!life.down && life.player.blend);
  } finally {
    if (oldWindow === undefined) delete globalThis.window;
    else globalThis.window = oldWindow;
    Pulse.frame(0,null,[]);
  }
});

test("joint limits cannot propel a folded body without an external force", () => {
  const r = rag();
  r.p[12].z = .68;
  r.p[16].z = -.56;
  r.p[6].z = .42;
  r.p[9].z = -.45;
  r.p[1].z = .28;
  const com = () => r.p.reduce((v,p,i) => v.addScaledVector(p,1/r.im[i]), new Vector3());
  const start = com();
  for (let n=0;n<8;n++) r.joints();
  assert.ok(r.p[12].z < .67);
  assert.ok(com().distanceTo(start)<1e-10);
});

test("Pulse animation hands the pose back when a person leaves the layer", () => {
  Pulse.setTier(0);
  const r = miniRig(), pd = { h: { group: r.g }, B: r.B, mixed: true };
  r.rest(); Pulse.frame(0, { x: 0, z: 0 }, []);
  Pulse.react(pd, { dir: new Vector3(0, 0, -1), force: 4, damage: 30 }, "legL");
  for (let n = 0; n < 6; n++) { Pulse.frame(1 / 60, { x: 0, z: 0 }, []); Pulse.animate(pd, r.g, 1 / 60, 5, {}); }   // nothing rewrites these bones
  assert.ok(angle(r.B.legL[1].quaternion) > 0.05);
  assert.equal(Pulse.animate(pd, r.g, 1 / 60, 60, {}), false);   // walked out of range
  r.g.traverse((o) => { if (o.isBone) assert.ok(angle(o.quaternion) < 1e-6); });
});
