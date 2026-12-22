/* The world of Vela Keys, run by a server. It's the game itself: the same city, crowd, traffic, cars, damage, police,
   guns and health modules the browser plays alone (game/), stepped here once for everybody and drawn by nobody. The
   only things written here are who's who: a hero per player, whose turn it is, and who gets the blame.

   createWorld({ max }) → { schema, cues, keys, tickHz, snapHz, max, join, leave, run, step, collect, at, own, action,
   welcome, card } — the shape lge/live/session.js runs. */
import { open as openSave } from "./progress.js?v=dev";
import * as THREE from "three";
import { cues } from "./shared.js?v=dev";
import { schema, KEYS } from "./components.js?v=dev";
import { playRules } from "./rules.js?v=dev";
import { Weather, nightAt, START, MINUTE, DAY } from "./weather.js?v=dev";
import { CAST, DRIVERS } from "./cast.js?v=dev";
import { soundsAt, fxAt, noFx } from "./effects.js?v=dev";
import { ThreatBus } from "../lge/ai.js?v=dev";
import { buildWorld } from "../game/world.js?v=dev";
import { spawnPeds } from "../game/peds.js?v=dev";
import { Gore } from "../game/gore.js?v=dev";
import { Traffic } from "../game/traffic.js?v=dev";
import { Vehicles } from "../game/vehicles.js?v=dev";
import { Player } from "../game/player.js?v=dev";
import { Arsenal } from "../game/weapons.js?v=dev";
import { Life } from "../game/life.js?v=dev";
import { Police, gearUp } from "../game/police.js?v=dev";
import { createHuman, EXAMPLE_BLONDE_MALE } from "../game/human.js?v=dev";

export const TUNE = {
  peds: 90, pedsEach: 18, cars: 96, carsEach: 13, drivers: 14, cops: 40, copsEach: 8,   // how many the server keeps going, in all and round each player
  spawnGuard: 12, near: 55, mid: 120, sight: 130, reach: 6, blame: 12, away: 45
};
const NOTHING = { hit: () => false, down: () => false, keys: new Set(), take: () => [0, 0], pad: null, wheel: 0, locked: true };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const _d = new THREE.Vector3();

// a player's controls as the game reads them, filled from what their screen sends
class Hands {
  constructor() { this.keys = new Set(); this.hits = new Set(); this.pad = null; this.wheel = 0; this.locked = true; this.pressed = new Set(); }
  set(c) { this.keys.clear(); this.hits.clear(); if (c) { for (const k of c.held) this.keys.add(k); for (const k of c.hit) { this.hits.add(k); this.keys.add(k); } this.pad = c.pad; } else this.pad = null; }
  down(...k) { return k.some((x) => this.keys.has(x)); }
  hit(k) { return this.hits.delete(k); }
  take() { return [0, 0]; }
}

export async function createWorld({ max = 16, progress = () => {}, tune = {}, event = () => {} } = {}) {
  const T = { ...TUNE, ...tune };
  cues.mode = "server";
  const scene = new THREE.Scene(), crew = [];
  scene.matrixAutoUpdate = false;
  const world = await buildWorld(scene, {}); progress(0.3);
  const weather = new Weather(), threats = new ThreatBus(24);
  let acting = null, at0 = null, exploding = null, clock = 0;
  const where = () => at0 || (acting ? acting.player.pos : vehicles && vehicles.car ? vehicles.car : vehicles && vehicles.me.player ? vehicles.me.player.pos : null);
  const sfx = soundsAt(where), fx = fxAt();
  let vehicles = null;

  /* ---- the island, for everyone ---- */
  const gore = new Gore(scene, world);
  const pedHooks = { gore, sfx, count: T.peds, reach: T.sight, near: world.spawn, at: (p) => { at0 = p; }, onSpeak: () => {} };
  pedHooks.blind = true;
  const peds = await spawnPeds(scene, world, pedHooks); progress(0.6);
  const force = []; for (let i = 0; i < T.cops; i++) { const pd = await peds.makeCop(); pd.k = i; gearUp(pd, scene); force.push(pd); }
  for (let i = 0; i < T.drivers; i++) { const pd = await peds.makeDriver(i < DRIVERS ? CAST[i].seed : undefined); if (i < DRIVERS) pd.rider = i; }
  const traffic = new Traffic(scene, world, { count: T.carsEach, pool: T.cars, sfx }); traffic.at = (c) => { at0 = c; };
  vehicles = new Vehicles({ world, player: null, rig: null, camera: null, hud: null, peds, sfx, prompt: null, scene, fx, traffic, low: true });
  vehicles.castSet = true; vehicles.fleet.riders = CAST;   // who can be in a car: only their names here, each screen has the rest
  if (vehicles.damage) vehicles.damage.flames.emit = vehicles.damage.smoke.emit = () => {};   // every screen makes its own smoke
  vehicles.seats.blind = true; vehicles.fleet.detail = () => TIN; peds.fx = fx; peds.crew = crew; traffic.crew = crew; traffic.peds = peds;
  const sky = { get nightFactor() { return nightAt(W.clock); }, get rainLevel() { return weather.at("rain"); } };
  const W = { clock: START, weather, traffic };   // the "world" entity: what day it is

  /* ---- who did what: the shared rules, wired round whoever's acting ---- */
  const hero = () => acting || exploding || (vehicles.me && vehicles.me.owner) || null;
  const target = () => (peds.focus && peds.focus.owner) || null;
  const rules = playRules({ peds, pedHooks, traffic, vehicles, threats, street: null, hero, target, heroes: () => crew });
  peds.bind({ cars: moving, armed: () => !!(peds.focus && peds.focus.armed()), onDriverKilled: (c) => vehicles.driverKilled(c), mental: null, threats, get life() { return peds.focus && peds.focus.life; } });
  { const damage = peds.damage; peds.damage = (pd, hit) => { if (hit && hit.byPlayer) peds.actor = hero(); return damage(pd, hit); }; }
  { const explode = vehicles.explode; vehicles.explode = (c, ...a) => { const was = exploding, by = c.byWho; exploding = by && crew.includes(by) && performance.now() - (c.byPlayerT || -1e9) < 15000 ? by : was; try { return explode(c, ...a); } finally { exploding = was; } }; }
  const movers = [];
  function moving() { movers.length = 0; for (const c of vehicles.all()) if (!c.hidden && (c.ai || c.by || vehicles.dyn.has(c))) movers.push(c); return movers; }
  // officers are signed out from one shared force, so everyone's chase can be manned
  const reserve = {
    take: () => { const pd = force.pop(); if (pd) { pd.active = false; pd.h.group.visible = false; } return pd; },
    give: (pd) => { peds.tidy(pd); if (gore.clearBody) gore.clearBody(pd); W.renew && W.renew(pd); force.push(pd); }
  };

  /* ---- bodies for players, made ahead of time ---- */
  const bodies = []; for (let i = 0; i < max + 2; i++) bodies.push(await createHuman(EXAMPLE_BLONDE_MALE));
  progress(1);

  // a hud and a camera rig for someone whose screen is elsewhere: what matters is passed on to it
  const TOLD = new Set(["hitmark", "subtitle", "tip", "tipOnce", "notify", "setWanted", "searching", "searchArea", "policeStatus"]), STATE = new Set(["setWanted", "searching", "searchArea", "policeStatus"]);
  function hudFor(H) {
    const last = {};
    // money is the server's: the screen is told what's left
    const wallet = { root: null, get cash() { return H.progress.cash; }, addCash(n) { const p = H.progress, was = p.cash; p.cash = Math.max(0, p.cash + Math.round(n)); if (p.cash !== was) { H.tell({ k: "hud", f: "setCash", a: [p.cash] }); keep(H); } } };
    return new Proxy(wallet, { get: (t, k) => {
      if (k in t) return t[k]; if (typeof k !== "string" || k === "then" || !TOLD.has(k)) return k === "then" ? undefined : () => {};
      return (t[k] = (...a) => { const v = a.map((x) => (x && x.isVector3 ? { x: Math.round(x.x), z: Math.round(x.z) } : typeof x === "number" ? Math.round(x * 10) / 10 : x)); if (STATE.has(k)) { const s = JSON.stringify(v); if (last[k] === s) return; last[k] = s; } H.tell({ k: "hud", f: k, a: v }); });
    } });
  }

  // a player's progress changed: whoever hosts this world stores it (not more than every few seconds; always when they leave)
  function keep(H, now) {
    if (!H.keeps) return; if (!now) { H.saveAt = H.saveAt || clock + 5; return; }
    H.saveAt = 0; H.progress.stats.kills += H.stats.kills - H.kept.kills; H.progress.stats.deaths += H.stats.deaths - H.kept.deaths; H.kept = { ...H.stats }; event({ k: "save", user: H.user, data: JSON.parse(JSON.stringify(H.progress)) });
  }

  function join(p, hello) {
    const h = bodies.pop(); if (!h) throw new Error("no bodies left");
    for (const k in h.bones) void k;
    const player = new Player(scene, world, { scene: h.group, clips: h.clips, human: h }); player.human = h; h.group.visible = true;
    const camera = new THREE.PerspectiveCamera(70, 1.6, 0.2, 900), input = new Hands();
    const rig = { yaw: player.yaw + Math.PI, pitch: 0.1, shake: 0, recoil: 0, aim: 0, slow: 1, kick() {}, cur: new THREE.Vector3() };
    const H = { p, pid: p.id, name: String(p.user.name || "Player").slice(0, 24), user: String(p.user.id), look: cleanLook(hello && hello.look), body: h, player, rig, camera, input, passive: false, away: false, lastHurt: null, stats: { kills: 0, deaths: 0 }, npc: true, told: null, note: null, mental: null };
    { const s = openSave(p.user.save); H.keeps = !!s; H.progress = s || openSave(null); H.kept = { kills: 0, deaths: 0 }; H.saveAt = 0; }
    H.tell = (v) => { if (W.tell) W.tell(p, v); };
    H.hud = hudFor(H); H.sfx = soundsAt(() => player.pos);
    H.arsenal = new Arsenal({ scene, camera, world, player, rig, hud: H.hud, peds, sfx: noSound }); H.arsenal.aimMode = "free"; H.arsenal.unseen = true; player.unposed = 0; H.arsenal.xBlocked = () => true;   // no hold-ups online yet
     H.arsenal.fx = noFx; H.arsenal.owner = H; H.arsenal.vehicles = vehicles; H.arsenal.traffic = traffic; H.arsenal.tryGrab = () => false;
    H.life = new Life({ player, world, rig, hud: H.hud, root: document.createElement("div"), blit: { mat: { uniforms: new Proxy({}, { get: () => ({ value: { set() {}, copy() {} } }) }) } }, sfx: H.sfx, vehicles }); H.life.owner = H; H.life.guard = T.spawnGuard; H.life.gore = gore;
    H.ride = vehicles.join({ player, rig, camera: null, hud: H.hud, prompt: null, life: H.life, owner: H });
    player.onLand = (v, surface) => H.life.land(v, surface, vehicles.env.wetness > 0.32);
    H.vehicle = () => H.ride._car; H.riding = () => !!H.ride.ride; H.armed = () => { const w = H.arsenal.weapon; return !!(w && !w.melee); }; H.isDown = () => H.life.dead || H.life.knock > 0; H.owner = H;
    H.seat = () => (H.ride._car ? { car: H.ride._car, seat: 1 } : H.ride.ride ? { car: H.ride.ride.c, seat: 2 + H.ride.ride.seat } : NOSEAT);
    H.police = new Police({ scene, world, player, peds, traffic, vehicles, life: H.life, hud: H.hud, input, sfx, fx, arsenal: H.arsenal, cops: [], camera: null, rig, sky, root: null, threats, mental: null, reserve,
      at: (p0) => { at0 = p0; }, outfit: () => (H.look && H.look.outfit) || "", say: (t, pd) => { if (pd) peds.sayLine(t, pd, "angry"); },
      unseen: (q) => crew.every((o) => Math.hypot(o.player.pos.x - q.x, o.player.pos.z - q.z) > 70), patrolWant: () => (crew.length > 3 ? 0 : 1) });
    H.police.perfTier = 1; H.police.perp = H.look && H.look.sex < 0.5 ? "woman" : "man"; H.police.quarry = H;
    // hurting them: whoever did it is remembered, for the kill feed and for credit
    const damage = H.life.damage.bind(H.life), respawn = H.life.respawn.bind(H.life), die = H.life.die.bind(H.life);
    H.life.damage = (n, hit = {}) => { if (H.away) return; const by = hit.by || (acting !== H ? hero() : null); if (by && by !== H) { if (by.passive || H.passive) return; H.lastHurt = { by, how: hit.cause || (by.arsenal.weapon && by.arsenal.weapon.id) || "fists", t: clock }; } vehicles.as(H.ride, () => damage(n, hit)); };
    H.life.die = (hit) => { if (H.life.dead) return; die(hit); H.stats.deaths++; const L = H.lastHurt, by = L && clock - L.t < T.blame ? L.by : null; if (by) { by.stats.kills++; if (by.police && !by.passive) by.police.crime("murder", player.pos, { weapon: L.how, dead: true, victim: H.look && H.look.sex < 0.5 ? "woman" : "man" }); } H.lastHurt = null; W.tellAll && W.tellAll({ k: "down", id: H.pid, by: by ? by.pid : 0, how: by ? L.how : (hit && hit.cause) || "" }); };
    H.life.respawn = () => vehicles.as(H.ride, respawn);
    // the gun shop isn't online yet, so you wake up with your ammo back
    H.life.onRespawn = (jail) => { if (jail) H.progress.stats.arrests++; keep(H); H.arsenal.slots.forEach((w) => { if (w && w.reserve) { w.ammo = w.mag; w.left = Math.max(w.left, w.reserve); } }); H.police.reset(); H.lastHurt = null; };
    H.struck = (hit, by) => { if (H.life.down && H.life.dead) return "body"; const n = Math.min(120, (hit.damage || 20) * (hit.melee ? 0.8 : hit.car ? 1 : 0.9)); const was = H.life.dead; H.life.damage(n, { ...hit, by: hit.byPlayer ? by || hero() : null, cause: hit.car ? "car" : hit.blast ? "blast" : hit.melee ? "melee" : "gun" }); return H.life.dead && !was ? "dead" : "hurt"; };
    // to everyone else's bullets, fists and bumpers they're a person like any other
    H.ped = { hero: H, settle: () => { if (!H.seat().car) player.settle(); }, npc: true, h: { group: player.model }, B: H.arsenal.B, voice: { female: !!(H.look && H.look.sex < 0.5), pitch: 1, age: 30 }, hp: 100, get dead() { return H.life.dead; }, get rag() { return H.life.rag; }, get inCar() { return H.ride._car || (H.ride.ride && H.ride.ride.c) || null; }, down: 0, ko: null, incap: null };
    peds.peds.push(H.ped); crew.push(H); if (crew.length === 1) peds.focus = H;
    place(H, crew.length); rules.arm(H); H.life.iframes = T.spawnGuard;
    crowd();
    return H;
  }
  // how busy the island is: enough round each player, up to what the server can carry
  function crowd() { peds.limit = Math.min(T.peds, crew.length * T.pedsEach); traffic.each = T.carsEach; traffic.limit = Math.min(T.cars - 12, crew.length * T.carsEach); }
  // somewhere clear near the usual spot, not on top of anybody
  function place(H, k) {
    const s = world.spawn, P = H.player;
    for (let i = 0; i < 24; i++) {
      const a = (k + i) * 2.4, r = 1.5 + ((k + i) % 8) * 1.6; P.pos.set(s.x + Math.sin(a) * r, 0, s.z + Math.cos(a) * r); world.grid.resolve(P.pos, 0.4, 0.4, 1.8);
      if (crew.every((o) => o === H || Math.hypot(o.player.pos.x - P.pos.x, o.player.pos.z - P.pos.z) > 1.4)) break;
    }
    P.pos.y = world.heightAt(P.pos.x, P.pos.z); P.yaw = s.yaw; P.animate(0.016);
  }
  function leave(p) {
    const H = p.entity; if (!H) return; keep(H, true); acting = H;
    try { H.police.reset(); H.police.signOff(); for (const pd of [...H.police.cops]) { H.police.despawnCop(pd); reserve.give(pd); } H.police.cops.length = 0; if (H.police.susIcon) scene.remove(H.police.susIcon); } finally { acting = null; }
    vehicles.quit(H.ride); for (const c of traffic.cars) if (c.quarry === H) c.quarry = null;
    const i = crew.indexOf(H); if (i >= 0) crew.splice(i, 1); const j = peds.peds.indexOf(H.ped); if (j >= 0) peds.peds.splice(j, 1);
    if (peds.focus === H) peds.focus = crew[0] || null; if (peds.actor === H) peds.actor = null; for (const pd of peds.peds) if (pd.grudge && pd.grudge.who === H) pd.grudge = null; for (const c of vehicles.all()) if (c.byWho === H) c.byWho = null;
    for (const o of crew) if (o.lastHurt && o.lastHurt.by === H) o.lastHurt = null;
    H.arsenal.dispose && H.arsenal.dispose(); scene.remove(H.body.group); H.body.group.visible = false; bodies.push(H.body);
    crowd();
  }

  /* ---- one step of one player's play: exactly what their own screen just did with the same buttons ---- */
  function run(p, c, dt) {
    const H = p.entity, { player: P, input, rig, life, arsenal, camera } = H, V = vehicles;
    acting = H; cues.actor = H; V.me = H.ride; peds.actor = H; at0 = null; H.away = !p.link;
    try {
      input.set(c); if (c) { rig.yaw = c.yaw; rig.pitch = clamp(c.pitch, -1.5, 1.5); view(H, c); if (c.extra && c.extra[3] !== undefined) choose(H, Math.round(c.extra[3])); }
      life.update(dt, input, dt);
      const down = life.down, used = down ? V.turn(dt, NOTHING) : V.turn(dt, c ? input : NOTHING);
      V.physics(dt, H.ride); V.after(dt);   // their car moves with their own steps, so their screen can say exactly where it'll be
      const inCar = !!V.car || !!H.ride.ride;
      const aimed = !inCar && !used && !down && !V.reach;
      if (aimed) { const back = (input.keys.has("Mouse0") || input.keys.has("KeyE")) && arsenal.cool <= dt && H.armed() ? rewind(H, p.viewT) : null; try { arsenal.update(dt, input); } finally { if (back) back(); } }
      else { arsenal.suspend(inCar || V.busy); P.aimYaw = null; }
      if (!inCar && !down && !V.busy) { P.update(dt, c ? input : NOTHING, rig.yaw); peds.push(P.pos, 0.32, P.speed); traffic.push(P.pos, 0.32); }
      if (P.blend && (inCar || V.busy || down)) P.blend = null;
      if (V.reach) V.panelPose(dt);
      if (H.ride.ride) V.rideIn(dt);
      if (H.passive && H.armed()) arsenal.equip(0);
    } finally { acting = null; cues.actor = null; }
  }
  const noSound = new Proxy({}, { get: () => undefined });
  function choose(H, i) { if (i !== H.arsenal.cur && H.arsenal.slots[i] !== undefined && !(H.passive && i)) H.arsenal.equip(i); }
  // their camera: where they say it is, if it's somewhere it could be
  function view(H, c) {
    const P = H.player.pos, e = c.extra, cam = H.camera, head = _d.set(P.x, P.y + 1.5, P.z);
    let x = 0, y = 1.6, z = 0; if (e && e.length >= 3) { x = e[0]; y = e[1]; z = e[2]; const l = Math.hypot(x, y - 1.5, z); if (l > T.reach) { const k = T.reach / l; x *= k; z *= k; y = 1.5 + (y - 1.5) * k; } }
    cam.position.set(P.x + x, P.y + y, P.z + z);
    const h = world.grid.hit(head, cam.position, true); if (h.t < 1) cam.position.lerpVectors(head, cam.position.clone(), Math.max(0, h.t - 0.05));
    cam.rotation.set(-c.pitch, c.yaw, 0, "YXZ"); cam.updateMatrixWorld(true);
  }

  /* ---- shots land where the shooter saw people: everyone near is put back to that moment while it's traced ---- */
  const trail = []; let trailN = 0;
  function remember(t) {
    const s = trail[trailN % 24] || (trail[trailN % 24] = { t: 0, m: new Map() }); trailN++; s.t = t; s.m.clear();
    for (const pd of peds.peds) { const g = pd.h.group; if (g.visible && !pd.rag) s.m.set(pd, [g.position.x, g.position.y, g.position.z, g.rotation.y]); }
  }
  function rewind(H, t) {
    if (!t || clock - t < 0.03) return null;
    let a = null, b = null; for (const s of trail) { if (s.t <= t && (!a || s.t > a.t)) a = s; if (s.t > t && (!b || s.t < b.t)) b = s; } if (!a || !b) return null;
    const k = (t - a.t) / (b.t - a.t || 1), moved = [];
    for (const [pd, A] of a.m) { const B = b.m.get(pd), g = pd.h.group; if (!B || pd === H.ped || pd.rag || Math.abs(g.position.x - H.player.pos.x) > 90 || Math.abs(g.position.z - H.player.pos.z) > 90) continue; moved.push([g, g.position.x, g.position.y, g.position.z]); g.position.set(A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k, A[2] + (B[2] - A[2]) * k); g.updateMatrixWorld(true); }
    return () => { for (const [g, x, y, z] of moved) { g.position.set(x, y, z); g.updateMatrixWorld(true); } };
  }

  /* ---- everything else, once for everybody ---- */
  let unpark = 6;
  function step(dt, t) {
    clock = t; at0 = null; W.clock = (W.clock + dt / MINUTE) % DAY; weather.step(dt, W.clock); vehicles.env.wetness = weather.at("wet"); threats.tick(dt);
    if (!crew.length) return;
    for (const H of crew) if ((H.armed() || H.arsenal.atk) && !H.seat().car && !H.life.down) H.player.settle();   // whoever holds something: where its muzzle is
    vehicles.shared(dt); vehicles.chart(); vehicles.physics(dt, null);
    for (const H of crew) if (H.ride.ride && !H.ride.act) vehicles.as(H.ride, () => vehicles.after(dt));
    vehicles.people(dt); if ((unpark -= dt) <= 0) { unpark = 5 + Math.random() * 6; vehicles.unpark(); }
    // drivers and people on foot think as often as they're sent out (15 times a second), and take turns so no tick does it all
    half = !half; at0 = null; if (half) { traffic.update(dt * 2, null, vehicles, peds); gore.update(dt * 2); } else { peds.actor = null; for (const H of crew) look(H.camera); peds.update(dt * 2, null); }
    eyes.length = 0; for (const H of crew) for (const pd of H.police.cops) if (pd.active) eyes.push(pd);
    for (const H of crew) { acting = H; at0 = null; peds.focus = H; H.police.eyes = eyes; H.police.quarry = H; try { vehicles.as(H.ride, () => H.police.update(dt)); } finally { acting = null; } for (const u of H.police.units) if (u.car) u.car.quarry = H; }
    at0 = null; remember(t); for (const H of crew) if (H.saveAt && clock >= H.saveAt) keep(H, true);
  }
  const eyes = []; let half = false;
  // what a player can see right now: nobody turns up or goes away in it (sight.js). Wider than most screens, to be safe
  const wide = new THREE.PerspectiveCamera(75, 2.2, 0.2, 900);
  function look(cam) { wide.matrixWorld.copy(cam.matrixWorld); wide.matrixWorldInverse.copy(cam.matrixWorldInverse); peds.sight.note(wide); }
  const faces = (c) => { if (c.occ && !c.occ.player && !c._crew) vehicles.crewOf(c); };
  function collect(add) {
    add("world", W); for (const H of crew) add("hero", H);
    for (const c of vehicles.all()) faces(c);
    for (const c of vehicles.cars) add("car", c, !(c.by || c.occ || c.ai || c.panels || c.burning || c.horn || c.stun > 0 || vehicles.dyn.has(c) || performance.now() - (c.byPlayerT || -1e9) < 2000)); for (const c of traffic.cars) if (c.active || c.wreck || c.by || vehicles.dyn.has(c) || (!c.hidden && c.obb)) add("car", c);
    for (const pd of peds.peds) if (!pd.hero && pd.h.group.visible && (pd.cop ? pd.active : true)) add("ped", pd);
    for (const L of world.props.lamps) if (L.broken) add("lamp", L); for (const H of world.props.hydrants) if (H.broken) add("hydrant", H);
  }

  /* ---- things asked for by name rather than by button ---- */
  let idOf = () => 0;
  const actions = {
    passive: (H, on) => { on = !!on; if (on === H.passive) return { ok: true, on }; if (H.police.level > 0) return { ok: false, msg: "Lose the police first." }; if (clock - (H.passiveAt || -99) < 30) return { ok: false, msg: "Give it half a minute before switching again." }; if (on && H.lastHurt && clock - H.lastHurt.t < 10) return { ok: false, msg: "Not in the middle of a fight." }; H.passive = on; H.ride.passive = on; H.passiveAt = clock; if (on) H.arsenal.equip(0); return { ok: true, on }; }
  };
  function own(p) {
    const H = p.entity, P = H.player, c = H.ride._car, w = H.arsenal.weapon, a = [P.pos.x, P.pos.y, P.pos.z, P.vel.x, P.vel.y, P.vel.z, H.life.health, H.life.armor || 0, H.life.iframes, w ? w.ammo : -1, w ? w.left : -1, H.arsenal.cur, (H.ride.act ? 1 : 0) + 2 * (H.life.busted ? 3 : H.life.dead ? 2 : H.life.rag ? 1 : 0), idOf(H.seat().car), H.seat().seat];
    if (c) a.push(c.x, c.y || 0, c.z, c.a, c.vx, c.vz, c.om, c.steer || 0, c.flip || 0, c.vy || 0, c.airT || 0, c.speed || 0);
    return new Uint8Array(new Float32Array(a).buffer);
  }
  const info = { scene, world, peds, traffic, vehicles, threats, gore, weather, crew, force, state: W, get clock() { return clock; } };
  return {
    schema, cues, keys: KEYS, tickHz: 30, snapHz: 15, max, host: { near: T.near, mid: T.mid, name: (o) => (o === noFx || o === fx ? "fx" : undefined) },
    join, leave, run, step, collect, own, at: (p) => p.entity.player.pos,
    action: (p, name, args) => (actions[name] && Object.hasOwn(actions, name) ? actions[name](p.entity, ...args) : undefined),
    welcome: (p) => ({ cash: p.entity.progress.cash, stats: p.entity.progress.stats, x: p.entity.player.pos.x, z: p.entity.player.pos.z, spawnGuard: T.spawnGuard }), card: (p) => ({ look: p.entity ? p.entity.look : null }),
    // the session is up: how to reach players, and what every client already has from building the same city
    attach(s) {
      idOf = (o) => (o ? s.host.idOf(o) : 0);
      W.tell = (p, v) => s.note(p, v); W.tellAll = (v) => s.tell(v); W.renew = (e) => s.host.renew(e);
      s.host.baseline("car", vehicles.cars); s.host.baseline("lamp", world.props.lamps); s.host.baseline("hydrant", world.props.hydrants);
      traffic.onNew = (c) => s.host.renew(c); peds.onNew = (pd) => s.host.renew(pd);
    },
    info
  };
}
// folded metal and broken glass are worked out on each screen (the crumple, pock and char cues); here a car's only a box
const TIN = { hit: () => ({}), smash() {}, char() {}, paneDistance: () => 99, windows: [], panes: [{ ok: true, c: [0, 1.15, 0.7] }] };
const NOSEAT = { car: null, seat: 0 };
// what someone looks like: numbers and short words only
function cleanLook(l) {
  if (!l || typeof l !== "object") return null; const o = {}; let n = 0;
  const ok = (v) => (typeof v === "number" ? (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : 0) : typeof v === "boolean" || v === null ? v : typeof v === "string" ? v.slice(0, 32).replace(/[^\w#. -]/g, "") : undefined);
  for (const [k, v] of Object.entries(l)) {
    if (++n > 60 || !/^[A-Za-z]\w{0,23}$/.test(k)) continue;
    if (Array.isArray(v)) o[k] = v.slice(0, 16).map(ok); else if (v && typeof v === "object") { const q = {}; for (const [a, b] of Object.entries(v).slice(0, 40)) if (/^[A-Za-z]\w{0,23}$/.test(a)) q[a] = Array.isArray(b) ? b.slice(0, 8).map(ok) : ok(b); o[k] = q; } else o[k] = ok(v);
  }
  return o;
}
