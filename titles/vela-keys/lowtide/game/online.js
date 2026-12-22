/* Vela Keys Online, on your screen. A server runs the world (sim/world.js, the same game code); this shows it.

   - You: your buttons are played here at once and sent to the server, which plays them too. What it says about you comes
     back with the number of the last step it ran; any difference from what we had then is eased into the present (mend).
   - The car you're in works the same way. One you've just hit, or just left, moves here straight away and then eases
     back to the server's (borrow).
   - Everyone and everything else is shown a moment in the past, between the server's updates (lge/live/mirror.js), and
     what happens to them (shots, dents, falls) arrives as cues in the same order.
   No rules live here: what counts, hurts, costs or scares is the server's. docs/online-sync.md has the whole picture. */
import * as THREE from "three";
import { cues } from "../sim/shared.js?v=dev";
import { schema, KEYS } from "../sim/components.js?v=dev";
import { VERSION } from "../sim/version.js?v=dev";
import { showOn } from "../sim/effects.js?v=dev";
import { Mirror } from "../lge/live/mirror.js?v=dev";
import { Link } from "../lge/live/link.js?v=dev";
import { createHuman, EXAMPLE_BLONDE_MALE } from "./human.js?v=dev";
import { MODEL } from "./carmodels.js?v=dev";
import { setPanel } from "./carpanels.js?v=dev";
import { ride } from "./carphys.js?v=dev";
import { person } from "./occupants.js?v=dev";
import { seated } from "./riders.js?v=dev";
import { CAST } from "../sim/cast.js?v=dev";
import { Player } from "./player.js?v=dev";
import { Arsenal } from "./weapons.js?v=dev";
import { Life } from "./life.js?v=dev";
import { Pulse } from "./pulse.js?v=dev";
import { Ragdoll } from "./rig.js?v=dev";
import { Pace, Names, fuse } from "./pace.js?v=dev";
import { gearUp, copLegs, copArms } from "./police.js?v=dev";

const SYNCED = new Set(KEYS), MOVE = ["x", "y", "z", "a", "flip", "vx", "vz", "om", "speed", "airT", "roll", "pitch", "airPitchV", "steer", "brake", "door", "door2"];
const CAR = ["x", "y", "z", "a", "vx", "vz", "om", "steer", "flip", "vy", "airT", "speed"], ON_FOOT = 3, AT_WHEEL = 6;   // metres out before we stop easing and jump
const SHOWN = 250, TAG = 60, NONE = { hit: () => false, down: () => false, keys: new Set(), take: () => [0, 0], pad: null, wheel: 0, locked: true };
const turn = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a)), clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const _v = new THREE.Vector3();

/* your controls for one step: the buttons the server also gets, as it will see them; everything else (the weapon wheel,
   number keys) straight from the keyboard */
class Hands {
  constructor(real) { this.real = real; this.keys = real.keys; this.hits = new Set(); this.was = new Set(); }
  next(live) {
    const now = live ? KEYS.filter((k) => this.real.keys.has(k)) : [], hit = now.filter((k) => !this.was.has(k)); this.was = new Set(now); this.hits = new Set(hit);
    const p = this.real.pad; return { held: now, hit, pad: live && p && p.on ? { lx: p.lx, ly: p.ly, r2: p.r2, l2: p.l2 } : null };
  }
  down(...k) { return this.real.down(...k); }
  hit(k) { return SYNCED.has(k) ? this.hits.delete(k) : this.real.hit(k); }
  take() { return this.real.take(); }
  get pad() { return this.real.pad; } get wheel() { return this.real.wheel; } set wheel(v) { this.real.wheel = v; } get locked() { return true; }
}

/* G: what main.js made: { scene, camera, world, player, input, rig, hud, peds, arsenal, vehicles, traffic, life, gore, sky, sfx, you, dress(group), low(), look }
   on: { note(value), welcome(info), refused(code, msg), joined() } for the menus round it (onlineui.js) */
export function createOnline(G, on = {}) {
  const { scene, camera, world, player: P, rig, hud, peds, arsenal, vehicles: V, traffic, life, gore, you } = G;
  const hands = new Hands(G.input), me = V.me; me.owner = you; you.ride = me; you.net = null;
  const W = { clock: null, weather: G.sky.weather, traffic, lightsT: 0 }; G.sky.weather.shared = true;
  const heroes = new Map(), players = new Map();   // entity objects of the others by player id; everyone's names by id
  let link = null, ready = false, first = true, carry = 0, sinceSend = 0, stepping = false, clock = 0, tick = 0;

  /* ---------- everyone else's bodies ---------- */
  const bodies = new Map(), none = document.createElement("div");
  const pace = new Pace(scene, camera, world.surfaces.frustum), names = new Names(scene);   // who's animated this frame, and the names over them
  const quiet = { root: null, hitmark() {}, reticle() {}, ammo() {}, weapon() {} }, hushed = new Proxy(quiet, { get: (t, k) => t[k] || (() => {}) });
  function meet(v) {
    let b = bodies.get(v.pid); const key = JSON.stringify(v.look);
    if (b && b.key !== key) { bodies.delete(v.pid); b = null; }
    if (!b) { b = { key, h: null }; bodies.set(v.pid, b); createHuman(v.look || EXAMPLE_BLONDE_MALE, true).catch(() => createHuman(EXAMPLE_BLONDE_MALE, true)).then((h) => { b.h = h; }); }
    if (!b.h) return null; bodies.delete(v.pid);
    const h = b.h, player = new Player(scene, world, { scene: h.group, clips: h.clips, human: h }); player.human = h;
    const H = { net: {}, pid: v.pid, player, body: h, name: v.name, act: null, sink: 0 };
    H.arsenal = new Arsenal({ scene, camera, world, player, rig: null, hud: hushed, peds: null, sfx: G.sfx, fx: arsenal.fx }); H.arsenal.owner = H; if (arsenal.fun) H.arsenal.setFun(true);
    H.arsenal.near = () => ear(player.pos);
    H.life = new Life({ player, world, rig: null, hud: null, root: none, blit: null, sfx: {}, vehicles: null }); H.life.owner = H; H.life.gore = gore;
    H.ride = V.hero({ player, owner: H }); H.you = H.ride.you; V.others.push(H.ride);
    player.onStep = (n, surface) => { const e = ear(player.pos); if (e.d < 22 && G.sfx.step) G.sfx.step((0.35 + n * 0.45) / (1 + e.d / 5), surface, e.pan); };
    H.ped = { hero: H, npc: true, h: { group: player.model, height: 1.8 }, B: H.arsenal.B, hp: 100, voice: { female: !!(v.look && v.look.sex < 0.5), pitch: 1, age: 30 }, figure: h, get dead() { return H.life.dead; }, get rag() { return H.life.rag; }, get inCar() { return H.ride._car || (H.ride.ride && H.ride.ride.c) || null; }, down: 0, ko: null, incap: null, wounds: null };
    G.dress(h.group, H.ped); peds.peds.push(H.ped); H.tag = names.add();
    H.fig = pace.figure(h.group, h.skeleton, 1.8, h.group.userData.blob); const A = H.arsenal; for (const m of [...Object.values(A.realModels), ...Object.values(A.funModels), A.realBat, A.realBlade, A.funBat, A.funBlade]) pace.carry(H.fig, m);
    heroes.set(v.pid, H); return H;
  }
  /* A gun in someone else's hands is a handful of little parts, each drawn on its own. From a few metres off nobody can
     tell: draw them as one. (The parts stay where they are, out of sight, for whatever moves them.) */
  const NOWHERE = new THREE.Layers(), solidGun = new THREE.MeshLambertMaterial({ vertexColors: true }); NOWHERE.disableAll();
  function oneGun(g, far) {
    let one = g.userData.one; if (!far && !one) return;
    if (!one) {
      const pos = [], nor = [], col = [], parts = [], p = new THREE.Vector3(), nm = new THREE.Matrix3(), m = new THREE.Matrix4(); g.updateMatrixWorld(true); const inv = g.matrixWorld.clone().invert();
      g.traverse((o) => {
        if (!o.isMesh || !o.geometry.attributes.normal) return; const mat = Array.isArray(o.material) ? o.material[0] : o.material; if (mat.transparent || !mat.color) return; parts.push(o); const q = o.geometry, P0 = q.attributes.position, N0 = q.attributes.normal, n = q.index ? q.index.count : P0.count; m.multiplyMatrices(inv, o.matrixWorld); nm.getNormalMatrix(m);
        for (let i = 0; i < n; i++) { const k = q.index ? q.index.getX(i) : i; p.fromBufferAttribute(P0, k).applyMatrix4(m); pos.push(p.x, p.y, p.z); p.fromBufferAttribute(N0, k).applyMatrix3(nm).normalize(); nor.push(p.x, p.y, p.z); col.push(mat.color.r, mat.color.g, mat.color.b); }
      });
      const q = new THREE.BufferGeometry(); for (const [k, a] of [["position", pos], ["normal", nor], ["color", col]]) q.setAttribute(k, new THREE.Float32BufferAttribute(a, 3));
      one = g.userData.one = { mesh: new THREE.Mesh(q, solidGun), parts, far: false }; one.mesh.visible = false; g.add(one.mesh);
    }
    if (one.far === far) return; one.far = far; one.mesh.visible = far; for (const o of one.parts) o.layers.mask = far ? NOWHERE.mask : 1;
  }
  function part(H) {
    heroes.delete(H.pid); H.gone = true; if (H.ride._car && H.ride._car.by === H.ride) H.ride._car.by = null;
    V.others.splice(V.others.indexOf(H.ride), 1); peds.peds.splice(peds.peds.indexOf(H.ped), 1); V.npcActs = V.npcActs.filter((n) => n.a.hero !== H);
    if (H.arsenal.dispose) H.arsenal.dispose(); else for (const m of [...Object.values(H.arsenal.realModels), ...Object.values(H.arsenal.funModels), H.arsenal.realBat, H.arsenal.realBlade, H.arsenal.funBat, H.arsenal.funBlade]) scene.remove(m);
    scene.remove(H.body.group); if (H.body.dispose) H.body.dispose(); names.drop(H.tag);
  }
  const ear = (p) => { const dx = p.x - camera.position.x, dz = p.z - camera.position.z, d = Math.hypot(dx, dz); return { d, pan: d < 1 ? 0 : clamp((dx * Math.cos(rig.yaw) - dz * Math.sin(rig.yaw)) / d * Math.min(1, d / 4), -0.8, 0.8) }; };

  // one of the others for a frame: wherever the server has them, in whatever they're doing
  function showHero(H, dt) {
    const n = H.net, B = H.player, L = H.life, R = H.ride; if (n.x === undefined) return;
    const c = n.seat > 0 ? n.car : null, d = Math.hypot(n.x - camera.position.x, n.z - camera.position.z), far = d > SHOWN;
    const drives = n.seat === 1 && c ? c : null; if (R._car !== drives) { if (R._car && R._car.by === R) R._car.by = null; R._car = drives; if (drives) drives.by = R; }
    R.ride = n.seat > 1 && c ? { c, seat: n.seat - 2 } : null; R.passive = !!n.passive; R.act = H.act;
    const t = H.tag; t.visible = d < TAG && !L.dead && !(c && Math.abs(c.flip || 0) > 1);
    if (t.visible) { names.write(t, n.name || H.name, n.away ? "#9AA0A6" : n.passive ? "#9FD8C6" : n.wanted > 0 ? "#FF9C86" : "#F7F2EA"); t.size = Math.max(1, d / 8); }
    if (H.act) {
      if (L.down || L.rag) H.act = null; else { if (!V.seats.step(H.act, dt)) H.act = null; const m = B.model.position; B.pos.set(m.x, world.heightAt(m.x, m.z), m.z); B.model.visible = !far; H.arsenal.hideMeshes = true; H.arsenal.pose(dt); t.position.set(m.x, m.y + 2.1, m.z); return; }
    }
    if (n.seat > 0) {
      B.model.visible = !far && !!c && !c.hidden; H.arsenal.hideMeshes = true; H.arsenal.pose(dt); if (!c) return;
      B.pos.set(c.x, c.y || 0, c.z); B.yaw = c.a; B.speed = Math.abs(c.speed || 0); t.position.set(c.x, (c.y || 0) + c.m.cab.roof + 0.55, c.z);
      if (B.model.visible && d < 70 && !L.rag) { if (n.seat === 1) V.seats.drive(H.you, c, { steer: c.steer, dead: L.dead, dt }); else V.seats.sit(H.you, c, n.seat - 2, { dt }); } else if (d >= 70) B.model.visible = false;
      return;
    }
    const down = n.body === "down" || n.body === "dead";
    if (down && !L.rag) { B.pos.set(n.x, n.y, n.z); B.yaw = n.yaw; B.animate(0); replay(() => (n.body === "dead" ? L._die({ force: 2 }) : L._fling({ force: 2 }, 1.5))); }   // we weren't here to see it
    if (L.rag) {
      if (n.body === "up" && !L.dead) { L.knock = 0; L.recoveryWait = 9; } else L.knock = Math.max(L.knock, 0.05);
      const h = L.rag.p[0]; if (down) drag(L.rag, n.x - h.x, n.z - h.z, n.y, dt); if (!far) L.update(dt, null, dt); B.model.visible = !far; t.position.set(B.pos.x, B.pos.y + 1.2, B.pos.z); H.arsenal.hideMeshes = true; H.arsenal.pose(dt); if (L.rag) return;
    }
    if (n.body === "up" && L.dead) replay(() => L._risen());
    B.model.visible = !far; B.pos.set(n.x, n.y, n.z); B.yaw = n.yaw; B.speed = n.speed; B.ground = n.ground; B.swim = n.swim; B.vel.set(Math.sin(n.yaw) * n.speed, 0, Math.cos(n.yaw) * n.speed); t.position.set(n.x, n.y + 2.1, n.z);
    if (far) return; const step = pace.take(H.fig);
    if (!step) { const m = B.model, lay = B.swimLay || 0; m.position.set(n.x, n.y + H.sink, n.z); m.rotation.set(lay * 1.15, n.yaw, (B.lean || 0) * 0.6, "YXZ"); return; }   // not their turn to be posed: they carry on as they are
    const A = H.arsenal, w = A.weapon; if ((w ? w.id : "") !== n.weapon) A.equipId(n.weapon || null);
    A.hideMeshes = false; B.aimYaw = A.atk ? A.atk.yaw ?? null : n.aiming ? n.look1 + Math.PI : null;
    if (!(A.kick > 0.3)) { const cp = Math.cos(n.look2); A.target.set(n.x - Math.sin(n.look1) * cp * 25, n.y + 1.5 - Math.sin(n.look2) * 25, n.z - Math.cos(n.look1) * cp * 25); }
    if (w && A.models[w.id]) oneGun(A.models[w.id], d > (G.tier() ? 7 : 14));
    A.showStep(step, n.aiming); B.animate(step); if (B.blend) Pulse.settle(B, B.model, step); H.sink = B.model.position.y - n.y;
  }
  // whose turn it is to be animated (game/pace.js): everyone on their feet asks, the ones who most need it get it
  function turns(dt) {
    const q = G.tier(); pace.begin(); Ragdoll.quick = q === 2;
    for (const H of heroes.values()) { const n = H.net, L = H.life; if (n.x === undefined || H.act || n.seat > 0 || n.body !== "up" || L.rag || L.dead || H.player.blend) continue; pace.ask(H.fig, n.x, n.y, n.z, dt, q); }
    for (const pd of shownPeds) { const n = pd.net; if (n.x === undefined || !n.on || n.pedCar || pd.inCar || pd.acting || pd.thrown || pd.rag || pd.dead || pd.blend || n.body !== "up") continue; pace.ask(pd.fig, n.x, n.y, n.z, dt, q); }
    pace.share(q);
  }
  // a ragdoll here and the server's are never quite the same: keep it near where the server has it
  function drag(rag, ex, ez, y, dt) {
    const e = Math.hypot(ex, ez); if (e < (rag.sleep > 1.5 ? 1.4 : 0.7)) return; const k = e > 6 ? 1 : Math.min(1, dt * 2.5), up = e > 6 ? y + 0.95 - rag.p[0].y : 0;
    for (let i = 0; i < rag.p.length; i++) { rag.p[i].x += ex * k; rag.p[i].z += ez * k; rag.p[i].y += up; rag.o[i].x += ex * k; rag.o[i].z += ez * k; rag.o[i].y += up; } if (e > 1.4) rag.sleep = 0;
  }
  const replay = (fn) => { cues.replaying++; try { return fn(); } finally { cues.replaying--; } };

  /* ---------- pedestrians, drivers and officers: figures made from their number, kept for next time ---------- */
  const GEAR = ["gun", "shotgun", "carbine", "taser", "baton"], figs = new Map(), asked = new Map(), shownPeds = new Set(); let making = false;
  const kindOf = (v) => v.type + ":" + v.seed, reach = () => Math.min(130, peds.reach);   // how many people this computer can show, and how far off (Graphics)
  const away = (p) => Math.hypot(p.x - camera.position.x, p.z - camera.position.z);
  // how many people this computer can show (Graphics). On a weak one, players standing around you count towards it
  function room() {
    const q = G.tier(); if (!q) return 36; let n = 0; for (const H of heroes.values()) if (H.net.x !== undefined && away(H.net) < 45) n++;
    return q === 1 ? Math.max(12, 22 - Math.floor(n * 0.6)) : Math.max(8, 15 - Math.floor(n * 0.6));
  }
  // the nearest ones are shown: someone d metres off gets a place only if there's one free, or somebody's well behind them
  function makeRoom(d) {
    if (shownPeds.size < room()) return true; let f = null, fd = d + 14;
    for (const pd of shownPeds) { if (pd.rag || pd.acting || pd.inCar) continue; const q = away(pd.net); if (q > fd) { fd = q; f = pd; } }
    if (!f) return false; mirror.shelve(f); putBack(f); return shownPeds.size < room();
  }
  function greet(v) {
    const d = v.pedCar ? away(v.pedCar) + 6 : away(v); if (d > (v.pedCar ? 50 : reach())) return null;
    const k = kindOf(v), pd = figs.get(k);
    if (pd && !pd.out2) { if (!makeRoom(d)) return null; figs.delete(k); figs.set(k, pd); pd.out2 = true; pd.net = {}; shownPeds.add(pd); scene.add(pd.h.group); pd.active = v.type === "cop" ? "foot" : pd.active; return pd; }
    if (!pd) asked.set(k, { v, d, t: clock }); return null;
  }
  function putBack(pd) {
    shownPeds.delete(pd); unseat(pd); for (let i = V.npcActs.length - 1; i >= 0; i--) if (V.npcActs[i].a.pd === pd) V.npcActs.splice(i, 1);
    pd.acting = pd.thrown = null; peds.tidy(pd); if (gore.clearBody) gore.clearBody(pd); if (pd.cop) { props(pd, ""); pd.active = false; } pd.net = null; pd.out2 = false; scene.remove(pd.h.group);   // (out of the scene, or its bones are still worked out every frame)
  }
  function makePeds() {
    for (const pd of [...shownPeds]) if (!pd.inCar && away(pd.net) > reach() + 12) { mirror.shelve(pd); putBack(pd); }
    if (making || !asked.size) return; let best = null; for (const [k, a] of asked) { if (clock - a.t > 0.4) asked.delete(k); else if (!best || a.d < best.d) best = { ...a, k }; } if (!best) return;
    if (!makeRoom(best.d)) return;
    if (figs.size >= room() + 24) { const old = [...figs].find(([, pd]) => !pd.out2); if (old) { figs.delete(old[0]); const pd = old[1]; scene.remove(pd.h.group); for (const g of GEAR) if (pd[g]) scene.remove(pd[g]); peds.peds.splice(peds.peds.indexOf(pd), 1); if (pd.h.dispose) pd.h.dispose(); } }
    const { v, k } = best; asked.delete(k); making = true;
    (v.type === "cop" ? peds.makeCop(v.seed) : v.type === "driver" ? peds.makeDriver(v.seed) : peds.make(v, v.seed)).then((pd) => { ready1(pd, v.type); pd.fig = pace.figure(pd.h.group, pd.h.skeleton, pd.h.height, pd.h.group.userData.blob); for (const g of GEAR) pace.carry(pd.fig, pd[g]); figs.set(k, pd); scene.remove(pd.h.group); }).catch((e) => console.warn("Vela Keys Online: someone couldn't be drawn", e)).finally(() => { making = false; });
  }
  function ready1(pd, type) { if (type === "cop") gearUp(pd, scene); pd.h.group.visible = false; pd.seatW = person(pd.h.group, pd.mixer, pd.act); G.dress(pd.h.group, pd); }
  // the people in cars further off: the same characters, in the same order, on every screen (sim/cast.js)
  V.castSet = true;
  (async () => {
    for (const { kind, seed } of CAST) try {
      const pd = await (kind === "driver" ? peds.makeDriver(seed) : peds.makeCop(seed)); ready1(pd, kind === "driver" ? "driver" : "cop"); if (kind === "swat") peds.setSwat(pd, true); for (const g of GEAR) if (pd[g]) pd[g].visible = false;
      pd.h.group.visible = true; const m = seated(V.seats, pd.seatW, pd.h); if (m) V.fleet.addRider(kind, m);
      scene.remove(pd.h.group); for (const g of GEAR) if (pd[g]) scene.remove(pd[g]); peds.peds.splice(peds.peds.indexOf(pd), 1);
    } catch (e) { console.warn("Vela Keys Online: nobody to put in the cars", e); }
  })();
  const props = (pd, id) => { for (const g of GEAR) if (pd[g]) pd[g].visible = g === id; };
  function seatPed(pd, c) { if (pd.inCar === c) return; unseat(pd); pd.inCar = c; V.drivers.push({ pd, w: pd.seatW, car: c, own: true }); }
  function unseat(pd) { const i = V.drivers.findIndex((d) => d.pd === pd); if (i >= 0) { const c = V.drivers[i].car; if (c && c.occ && c.occ.pd === pd) c.occ.pd = null; V.drivers.splice(i, 1); } pd.inCar = null; }
  function showPeds(dt) {
    const v = P.pos; peds.showing(dt, v);
    for (const pd of shownPeds) {
      const n = pd.net; if (n.x === undefined) continue;
      if (pd.acting) continue;
      if (pd.thrown) {   // out of the car by your hand: down here already, though the server's word is still on its way
        if (n.pedCar === pd.thrown && clock < pd.thrownT) { const h = pd.rag ? pd.rag.p[0] : pd.h.group.position; pd.net = { ...n, on: true, pedCar: null, body: pd.rag ? "down" : "up", x: h.x, z: h.z, y: world.heightAt(h.x, h.z) }; peds.puppet(pd, dt, v); pd.net = n; continue; } pd.thrown = null;
      }
      if (n.pedCar) { const c = n.pedCar, near = away(c) < 46 && !c.hidden; if (n.body === "dead") pd.dead = true; if (near) { seatPed(pd, c); if (c.occ) c.occ.pd = pd; } else { unseat(pd); pd.inCar = c; pd.h.group.visible = false; } if (pd.cop) props(pd, ""); continue; }
      if (pd.inCar) { unseat(pd); pd.dead = false; pd.shownBefore = false; }
      if (pd.cop) { if (n.swat !== pd.swat) peds.setSwat(pd, n.swat); }
      const asked = pd.fig.frame === pace.frame, step = asked ? pace.take(pd.fig) : dt, near = peds.puppet(pd, dt, v, step); if (!pd.cop || !step) continue;
      const g = pd.h.group; if (!near || pd.rag || !g.visible) { props(pd, ""); continue; }
      const vs = Math.hypot(pd.vx || 0, pd.vz || 0); copLegs(pd, step, vs > 0.3, vs > 3, n.duck ? 1 : 0);
      if (n.prop) copArms(pd, step, clock, { prop: n.prop, aiming: n.pointing, swing: false, x: n.x + Math.sin(n.yaw) * 8, y: n.y + 1.2, z: n.z + Math.cos(n.yaw) * 8, w: 1 }); else props(pd, "");
    }
  }

  /* ---------- cars ---------- */
  function newCar(v) {
    const m = MODEL[v.model]; if (!m) return null;
    const c = V.init({ active: true, ai: false, x: v.x, z: v.z, y: v.y, a: v.a, speed: 0, steer: 0, roll: 0, health: 100, wheelRot: 0, online: true }, m, v.paint); traffic.cars.push(c); V.close = V.close && [...V.close, c]; return c;
  }
  function dropCar(c, base) {
    if (me._car === c) { V.exit(true); } if (me.act && me.act.c === c) me.act = null; if (me.ride && me.ride.c === c) me.ride = null;
    loans.delete(c); V.dyn.delete(c); solid(c, false); c.hidden = true; if (base) return;
    V.fleet.drop(c); const i = traffic.cars.indexOf(c); if (i >= 0) traffic.cars.splice(i, 1); V.close = V.close && V.close.filter((o) => o !== c);
  }
  function solid(c, on) {
    if (c.obb && (!on || Math.abs(c.x - c.solidX) + Math.abs(c.z - c.solidZ) + Math.abs(c.a - c.solidA) > 0.03)) { world.grid.remove(c.obb); c.obb = null; }
    if (on && !c.obb) { c.obb = world.grid.obb(c.x, c.z, c.S.hw, c.S.hl, -c.a, (c.y || 0) + c.m.cab.roof); c.obb.car = c; c.solidX = c.x; c.solidZ = c.z; c.solidA = c.a; }
  }
  function showCars(dt) {
    let nth = tick;
    for (const c of V.all()) {
      if (c.hidden) { if (c.obb) solid(c, false); continue; }
      if (++nth & 3 && c.wasX !== undefined && away(c) > 150) continue;   // too far off to make out: now and then is plenty
      const moved = Math.abs(c.x - (c.wasX ?? 1e9)) + Math.abs(c.z - (c.wasZ ?? 0)) + Math.abs(c.a - (c.wasA ?? 0)) > 0.002, mine = loans.has(c); c.wasX = c.x; c.wasZ = c.z; c.wasA = c.a;
      if (!mine) solid(c, !!c.stands);
      c.ai = !!(c.occ && !c.occ.player && !c.occ.dead && !c.stands);
      if (c.panelsWant !== c.panelsHad) { c.panelsHad = c.panelsWant; const w = c.panelsWant; if (w) for (const k in w) { if ((c.panels && c.panels[k] ? !!c.panels[k].open : false) !== !!w[k]) setPanel(c, k, !!w[k]); } }
      if (c.wreck && !c.wasWreck && c.wasWreck !== undefined) c.charT = 14; c.wasWreck = !!c.wreck;
      if (c.smoking > 3 && !c.stalled) c.pwr = 1 - 0.055 * Math.max(0, c.smoking - 3) * 1.4; else if (!c.stalled) c.pwr = 1;
      if (c.hornNo !== c.hornHad) { if (c.hornHad !== undefined && c !== me._car && G.sfx.horn) { const d = away(c); if (d < 110) G.sfx.horn(d, c.m.phys && c.m.phys.mass); } c.hornHad = c.hornNo; }
      // wheels turn and springs settle here; where the body is stays the server's
      if (!mine && moved && away(c) < 130 && !(c.airT > 0) && !c.flip) { const { x, y, z, a, roll, pitch, vx, vz, om, speed, flip } = c; c.wheelRot = (c.wheelRot || 0) + (speed || 0) / c.S.R * dt; ride(c, dt, world.heightAt); Object.assign(c, { x, y, z, a, roll, pitch, vx, vz, om, speed, flip }); }
    }
  }
  /* cars this screen moves for now: yours; one you're getting into or out of; one you've just hit. Held off the mirror
     until a moment after you've let go (long enough for the server's version of it to reach us), then eased back. */
  const loans = new Map(), lag = () => (link ? link.ping : 0.1) + mirror.delay + 0.12;
  function borrow(c, loose = true) {
    if (!c || c.hidden) return; let l = loans.get(c); if (!l) { if (!mirror.hold(c, MOVE)) return; l = { until: 0, back: 0 }; loans.set(c, l); if (c.obb) solid(c, false); }
    l.until = Math.max(l.until, clock + lag()); l.back = 0; if (loose && c !== me._car && !(me.act && me.act.c === c)) V.dyn.add(c);
  }
  V.borrow = (c) => borrow(c);
  function settleLoans(dt) {
    const c0 = me._car || (me.act && me.act.c); if (c0 && !(me.ride && me.ride.c === c0) && !(me.act && me.act.side === -1)) borrow(c0, false);
    for (const [c, l] of loans) {
      if (c === c0 || clock < l.until) continue; const s = mirror.held(c); if (!s) { loans.delete(c); V.dyn.delete(c); continue; }
      V.dyn.delete(c); l.back += dt / 0.45; const k = 1 - Math.exp(-dt * (6 + 14 * l.back)), jump = Math.hypot(s.x - c.x, s.z - c.z) > 12;
      if (l.back >= 1 || jump) { mirror.release(c); loans.delete(c); continue; }
      for (const f of ["x", "y", "z", "roll", "pitch"]) c[f] = (c[f] || 0) + ((s[f] || 0) - (c[f] || 0)) * k; c.a += turn(c.a, s.a) * k; c.flip = (c.flip || 0) + turn(c.flip || 0, s.flip || 0) * k; for (const f of ["vx", "vz", "om", "speed", "airT", "airPitchV", "steer", "brake", "door", "door2"]) c[f] = s[f];
    }
  }

  /* ---------- people getting in, out, and being pulled out ---------- */
  V.onMoves = (kind, who, c, o) => {
    if (!who || !c || !c.m) return; const hero = who.player && who !== you ? who : null, pd = hero ? null : who.h ? who : null; if (!hero && !pd) return;
    const w = hero ? hero.you : pd.seatW; if (!w || !w.body || !w.body.ok) return; let victim = null;
    if (o.victim) { const q = o.victim; if (q.seatW) { unseat(q); q.inCar = c; q.acting = true; victim = { w: q.seatW, pd: q }; } }
    const done = () => { if (pd) { pd.acting = null; unseat(pd); } if (victim) victim.pd.acting = null; };
    const a = V.seats.start(kind, w, c, { side: o.side, rate: o.rate, victim, onSfx: () => { if (away(c) < 30 && G.sfx.door) G.sfx.door(); }, onThrow: () => { if (victim) { victim.pd.acting = null; victim.pd.inCar = null; } }, onDone: done }); a.hero = hero; a.pd = pd;
    if (hero) hero.act = a; else { unseat(pd); pd.inCar = c; pd.acting = true; pd.h.group.visible = true; V.npcActs.push({ a }); }
  };
  // you've dragged a driver out: they go down here at once
  V.throwOut = (a) => {
    const v = a.victim; if (!v || !v.pd) return; const c = a.c, pd = v.pd, sn = Math.sin(c.a), cs = Math.cos(c.a), g = pd.h.group.position;
    unseat(pd); if (c.occ) c.occ = null; pd.acting = null; pd.thrown = c; pd.thrownT = clock + lag() + 0.5; pd.vx = cs * 1.7 - sn * 2.1; pd.vz = -sn * 1.7 - cs * 2.1;
    replay(() => peds.knock(pd, { point: new THREE.Vector3(g.x, g.y + 1.2, g.z), dir: new THREE.Vector3(cs * 0.6 - sn * 0.8, 0.35, -sn * 0.6 - cs * 0.8).normalize(), force: 4.5 }));
    if (pd.rag) { pd.rag.skip = c; pd.rag.skipT = 0.6; }
  };

  /* ---------- you ---------- */
  // going down: a dive out of a car happens here at once; anything the server decides arrives as a cue
  let flungAt = -9; const fling0 = life._fling.bind(life), die0 = life._die.bind(life), risen0 = life._risen.bind(life), fling = life.fling.bind(life);
  const out = (hit) => { const c = me._car || (me.act && me.act.c); if (me.act) { me.act = null; } if (me.ride) V.alight(true); if (me._car) V.exit(true); if (c && hit && hit.point && Math.hypot(hit.point.x - c.x, hit.point.z - c.z) < 5) P.pos.set(hit.point.x, Math.max(world.heightAt(hit.point.x, hit.point.z), hit.point.y - 0.9), hit.point.z); };
  life.fling = (hit, secs) => { if (stepping) { flungAt = clock; replay(() => fling0(hit, secs)); } else fling(hit, secs); };
  life._fling = (hit, secs) => { if (clock - flungAt < 1.2) return; out(hit); fling0(hit, secs); };
  life._die = (hit) => { out(hit); die0(hit); };
  life._risen = () => { risen0(); fresh = true; };
  let fresh = true, health = 100, hist = [], pend = null, odd = 0, sv = null, ammoOff = 0;
  const snap = (seq) => { const c = me._car, H = { seq, act: !!me.act, down: life.down, seat: me._car ? 1 : me.ride ? 2 + me.ride.seat : 0, x: P.pos.x, y: P.pos.y, z: P.pos.z, vx: P.vel.x, vy: P.vel.y, vz: P.vel.z, c: c || (me.ride && me.ride.c) || null, s: null }; if (c) { H.s = {}; for (const k of CAR) H.s[k] = c[k] || 0; } return H; };
  function self(bytes, ack) {
    const f = new Float32Array(bytes.slice().buffer); if (f.length < 15) return;
    sv = { x: f[0], y: f[1], z: f[2], vx: f[3], vy: f[4], vz: f[5], health: f[6], armor: f[7], iframes: f[8], ammo: f[9], left: f[10], cur: f[11], act: f[12] & 1, body: f[12] >> 1, car: f[13], seat: f[14], s: null };
    if (f.length >= 15 + CAR.length) { sv.s = {}; CAR.forEach((k, i) => { sv.s[k] = f[15 + i]; }); }
    // what you've got is the server's to say
    if (sv.health < health - 0.5 && !life.dead) { rig.shake = Math.max(rig.shake || 0, Math.min(1, (health - sv.health) / 40)); if (sv.health > 0 && G.sfx.grunt) G.sfx.grunt(you.voice || { female: false, pitch: 1 }, 0); }
    health = sv.health; life.health = life.dead ? 0 : sv.health; life.armor = sv.armor; life.iframes = sv.iframes; life.regen = 0; life.sync();
    if (fresh) { fresh = false; force(sv.car ? mirror.objOf(sv.car) : null, sv.body > 0); return; }
    let h = null; while (hist.length && hist[0].seq <= ack) h = hist.shift(); if (h) h.used = true; else return;
    const w = arsenal.weapon; if (w && sv.cur === arsenal.cur && !w.melee && (w.ammo !== sv.ammo || w.left !== sv.left)) { if (++ammoOff > 14) { w.ammo = sv.ammo; w.left = sv.left; ammoOff = 0; arsenal.hudSync(); } } else ammoOff = 0;
    reconcile(h);
  }
  function reconcile(h) {
    pend = null; const downNow = sv.body > 0;
    const carOf = sv.car ? mirror.objOf(sv.car) : null, same = !!h.act === !!sv.act && h.down === downNow && h.seat === sv.seat && (!sv.seat || h.c === carOf);
    if (!same) { if ((odd += 1 / 15) > (h.act || sv.act ? 1 : 0.5)) force(carOf, downNow); return; }
    odd = 0; if (h.act) return;
    if (downNow) { if (life.rag) { const q = life.rag.p[0]; drag(life.rag, (sv.x - h.x) * 0.5, (sv.z - h.z) * 0.5, sv.y, 0.06); void q; } return; }
    if (sv.seat === 1 && h.s && sv.s) { const e = {}; for (const k of CAR) e[k] = k === "a" || k === "flip" ? turn(h.s[k], sv.s[k]) : sv.s[k] - h.s[k]; pend = { car: me._car, e, all: Math.hypot(e.x, e.z) > AT_WHEEL }; }
    else if (!sv.seat) { const e = { x: sv.x - h.x, y: sv.y - h.y, z: sv.z - h.z, vx: sv.vx - h.vx, vy: sv.vy - h.vy, vz: sv.vz - h.vz }; pend = { car: null, e, all: Math.hypot(e.x, e.y, e.z) > ON_FOOT }; }
    if (pend) { stats.err = stats.err * 0.95 + Math.hypot(pend.e.x, pend.e.z) * 0.05; stats.worst = Math.max(stats.worst, Math.hypot(pend.e.x, pend.e.z)); if (pend.all) { stats.jumps++; mend(1); } }
  }
  // ease what's left of the difference into now, and into every step still on its way to the server
  function mend(dt) {
    if (!pend) return; const { car, e, all } = pend, k = all ? 1 : 1 - Math.exp(-dt * 9); if (car !== me._car) { pend = null; return; }
    if (car) { for (const q of CAR) { const d = e[q] * k; e[q] -= d; car[q] = (car[q] || 0) + d; for (const h of hist) if (h.s) h.s[q] += d; } if (Math.abs(car.flip || 0) < 0.02) car.flip = 0; if (!(car.airT > 0.02)) car.airT = 0; }
    else if (!me.act && !me.ride && !life.down) { const p = P.pos, v = P.vel, dx = e.x * k, dy = e.y * k, dz = e.z * k, a = e.vx * k, b = e.vy * k, c = e.vz * k; p.x += dx; p.y += dy; p.z += dz; v.x += a; v.y += P.ground ? 0 : b; v.z += c; e.x -= dx; e.y -= dy; e.z -= dz; e.vx -= a; e.vy -= b; e.vz -= c; for (const h of hist) { h.x += dx; h.y += dy; h.z += dz; h.vx += a; h.vy += b; h.vz += c; } if (all) rig.cur = null; }
    if (all) pend = null;
  }
  // we've come apart from the server for longer than any delay explains: take its word
  function force(c, down) {
    odd = 0; stats.forced++; hist.length = 0; pend = null;
    if (down) { if (!life.down) { out(null); replay(() => (sv.body === 3 ? life._bust() : sv.body === 2 ? life._die({ force: 3 }) : fling0({ force: 3 }, 1))); } return; }
    if (life.dead || life.busted) { replay(risen0); } else if (life.down) { life.knock = 0; life.recoveryWait = 9; if (life.rag) life.recover(0.01); }
    if (sv.act) { odd = 0; return; }
    if (sv.seat && c) { me.act = null; if (sv.seat === 1) { if (me._car !== c) { if (me._car) V.exit(true); me.ride = null; borrow(c, false); if (sv.s) Object.assign(c, sv.s); solid(c, false); V.seated(c); } } else { if (me._car) V.exit(true); me.ride = { c, seat: sv.seat - 2 }; } }
    else if (!sv.seat) { if (me.act) { const a = me.act.c; me.act = null; if (a) V.letGo(a); } if (me.ride) V.alight(true); if (me._car) V.exit(true); P.pos.set(sv.x, sv.y, sv.z); P.vel.set(sv.vx, sv.vy, sv.vz); rig.cur = null; }
  }

  // one step of your own play. The order is run() in sim/world.js, and has to stay that way
  function play(dt, live) {
    const input = live ? hands : NONE;
    life.update(dt, null, dt);
    const down = life.down, used = V.turn(dt, down ? NONE : input);
    V.physics(dt, me); V.after(dt);
    const inCar = !!me._car || !!me.ride;
    if (!inCar && !used && !down && !V.reach) arsenal.update(dt, input); else { arsenal.suspend(inCar || V.busy); arsenal.tickFx(dt); P.aimYaw = null; }
    if (!inCar && !down && !V.busy) { P.update(dt, input, rig.yaw); peds.push(P.pos, 0.32, P.speed); traffic.push(P.pos, 0.32); }
    if (P.blend) { if (inCar || V.busy || down) P.blend = null; else Pulse.settle(P, P.model, dt); }
    if (V.reach) V.panelPose(dt);
    if (you.net && you.net.passive && arsenal.weapon && !arsenal.weapon.melee) arsenal.equip(0);
  }

  /* ---------- the mirror ---------- */
  const mirror = new Mirror(schema, cues, {
    find: (name) => (name === "fx" ? arsenal.fx : null),   // things every screen has its own of, by name
    spawn(kind, id, v) {
      if (kind.name === "world") return W;
      if (kind.name === "hero") { if (link && v.pid === link.me) { you.net = {}; you.pid = v.pid; return you; } return meet(v); }
      return kind.name === "car" ? newCar(v) : kind.name === "ped" ? greet(v) : null;
    },
    despawn(kind, o, id, base) { if (kind.name === "car") dropCar(o, base); else if (kind.name === "ped") putBack(o); else if (kind.name === "hero" && o !== you) part(o); },
    self, vec: (x, y, z) => new THREE.Vector3(x, y, z)
  });
  mirror.baseline("car", V.cars); mirror.baseline("lamp", world.props.lamps); mirror.baseline("hydrant", world.props.hydrants);
  { const find = cues.refs.find; cues.refs.find = (d) => { const who = find(d); if (who) pace.touch(who.fig); return who; }; }   // something's about to happen to them: their bones are needed where they are now
  const mineNow = new Set(["crash", "glass"]);
  showOn({ sfx: G.sfx, fx: arsenal.fx, ear: () => ({ x: camera.position.x, z: camera.position.z, yaw: rig.yaw }), heard: (name, x, z) => mineNow.has(name) && me._car && Math.hypot(x - me._car.x, z - me._car.z) < 5 });
  { const front = scene.getObjectByName("home front"); fuse(front); if (front) G.crunch(front); }
  const stats = { err: 0, worst: 0, jumps: 0, forced: 0, fps: 0 };

  const blips = [], pool = [];
  function radar() {
    blips.length = 0; let i = 0; const add = (x, z, o) => { const b = Object.assign(pool[i] || (pool[i] = {}), { x, z, player: false, foot: false, swat: false, cop: false, passive: false, wanted: false, state: "" }, o); i++; blips.push(b); };
    for (const H of heroes.values()) if (H.net.x !== undefined) add(H.net.x, H.net.z, { player: true, passive: H.net.passive, wanted: H.net.wanted > 0 });
    const hot = (you.net && you.net.wanted > 0); if (hot) { for (const pd of shownPeds) if (pd.cop && pd.net.on && !pd.dead) add(pd.net.x, pd.net.z, { cop: true, foot: true, swat: pd.swat }); for (const c of traffic.cars) if (c.cop && !c.hidden && !c.wreck && (c.siren || c.ai)) add(c.x, c.z, { cop: true, swat: c.swat }); }
    return blips;
  }

  const self0 = {
    mirror, stats, heroes, players, you, W, radar, pace,
    pose(cam, tier) { names.update(cam); pace.walk(tier); }, posed() { pace.drawn(); },   // round the drawing of a frame (main.js)
    get link() { return link; }, get ready() { return ready && !first; }, get lag() { return lag(); }, loans, shownPeds,
    /* a socket's up: transport = { send(bytes), close() }. The caller passes what arrives to receive() */
    open(transport) {
      ready = false; hist.length = 0; pend = null; fresh = true;
      link = new Link({ transport, mirror, keys: KEYS, version: VERSION, on: {
        welcome(v) { ready = true; players.clear(); for (const p of v.roster || []) players.set(p.id, p); if (on.welcome) on.welcome(v); },
        refused(code, msg) { if (on.refused) on.refused(code, msg); },
        note(v) {
          if (v.k === "hud") { if (typeof hud[v.f] === "function") hud[v.f](...v.a); return; }
          if (v.k === "join" || v.k === "back") players.set(v.id, { ...players.get(v.id), id: v.id, name: v.name, user: v.user, handle: v.handle, away: false }); else if (v.k === "left") players.delete(v.id); else if (v.k === "away" && players.get(v.id)) players.get(v.id).away = true;
          if (on.note) on.note(v);
        } } });
      link.hello({ look: G.look }); return link;
    },
    closed() { ready = false; if (link) link.ready = false; },
    receive(b) { if (!link) return; try { link.receive(b); } catch (e) { console.warn("Vela Keys Online: out of step, joining again", e); ready = false; link.transport.close("resync"); } },
    act: (name, ...args) => (link && ready ? link.act(name, ...args) : Promise.resolve(null)),
    // one frame. live: your hands are on the controls (not in a menu)
    frame(dt, live) {
      clock += dt; const now = performance.now() / 1000; tick++; hands.locked0 = live;
      mirror.show(now, dt); if (!ready || W.clock === null || !you.net) return false; if (first) { first = false; if (on.joined) on.joined(); }
      V.look(); makePeds(); showCars(dt); settleLoans(dt);
      carry = Math.min(180, carry + dt * 1000); stepping = true;
      try {
        // (a very fast screen moves you every other frame: the server has to take every one of these steps too)
        while (carry >= 13) {
          const ms = Math.min(50, Math.floor(carry)); carry -= ms; const cp = camera.position, k = hands.next(live), c = { ms, ...k, yaw: rig.yaw, pitch: rig.pitch, extra: [cp.x - P.pos.x, cp.y - P.pos.y, cp.z - P.pos.z, 0] };
          for (let i = 0; i < 3; i++) c.extra[i] = clamp(c.extra[i], -12, 12);
          play(ms / 1000, live); c.extra[3] = arsenal.cur; hist.push(snap(link.command(c))); if (hist.length > 240) hist.shift();
        }
      } finally { stepping = false; }
      mend(dt); if ((sinceSend += dt) >= 0.03) { sinceSend = 0; link.flush(); }
      V.shared(dt); V.chart(); V.physics(dt, null); turns(dt); for (const H of heroes.values()) showHero(H, dt); showPeds(dt); V.people(dt); if (me.ride) V.rideIn(dt);
      gore.update(dt); traffic.t = W.lightsT; traffic.lights(dt); return true;
    }
  };
  return self0;
}
