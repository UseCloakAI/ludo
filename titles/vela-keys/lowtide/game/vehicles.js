import { cues, online } from "../sim/shared.js?v=dev";
import { compress, advanceCrush, spreadImpact, recess } from "./structure.js?v=dev";
import { impactLoad, acceptImpact, suspensionHit, yieldSpeed } from "./carimpact.js?v=dev";
/* Stage 5: the cars of Vela Keys and you in them.

   Every car on the island is one of the models in carmodels.js, drawn by carrender.js, moved by carphys.js:
   parked ones sit still (solid) until something hits them; traffic (traffic.js) drives on its lanes; yours, and any
   car that's been knocked loose, runs the full model (tyres, weight transfer, gearbox, springs) at 120 Hz, with
   impulse collisions against the world and every other car. Hits dent the body where they land, scrape the paint,
   break glass and lamps, bend wheels; hurt cars smoke, burn and go up.

   Getting in and out is animated on your body (occupants.js): walk to the driver's door, open it, get in, shut it;
   out the same way, pushing the door shut behind you. A car with someone at the wheel: E pulls them out and throws
   them on the road (they get up and run, or come for you). At speed, E throws you out of the door: a ragdoll at the
   car's speed, and the car carries on without you. The people driving near you are real people from the crowd,
   at the wheel and steering; further off, a figure through the glass.

   Controls: W/S throttle and brake (S again at a stop for reverse), A/D steer (less lock at speed), Space the
   handbrake, E out (or bail). */
import * as THREE from "three";
import { flat } from "./ps1.js?v=dev";
import { MODEL, MODELS, pickModel, pickPaint, carName } from "./carmodels.js?v=dev";
import { advancePanels, nearestPanel, setPanel, windshieldLaunch } from "./carpanels.js?v=dev";
import { TyreTracks } from "./tyretracks.js?v=dev";
import { Fleet } from "./carrender.js?v=dev";
import { initPhys, step, ride, kin, impulse, boxBox, circleBox, gridBox, fwdSpeed, tumble } from "./carphys.js?v=dev";
import { Damage, dmgOf } from "./cardamage.js?v=dev";
import { Seats, person } from "./occupants.js?v=dev";
import { seated } from "./riders.js?v=dev";
import { Ragdoll } from "./rig.js?v=dev";
import { Pulse } from "./pulse.js?v=dev";   // LGE: Pulse: a car hitting someone already in a ragdoll
import { Boom } from "./boom.js?v=dev";

const _xAxis = new THREE.Vector3(1,0,0), _yAxis = new THREE.Vector3(0,1,0);
const UP = new THREE.Vector3(0, 1, 0), _v = new THREE.Vector3(), _u = new THREE.Vector3(), _m = new THREE.Matrix4(), _mi = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3();
import { tyreScrub, DriverSurface, steerToward } from "./handling.js?v=dev";
const PAVED = ["road","road","road","road"];
const HZ = 120, REST = { thr: 0, brk: 0, steer: 0, hand: true, park: true }, COAST = { thr: 0, brk: 0.06, steer: 0, hand: false };
const WRECK = { thr: 0, brk: 0.28, steer: 0, hand: false };   // a burnt-out shell: no handbrake, just dragging on its rims
const FLOODED = { thr: 0, brk: 0.1, steer: 0, hand: false };   // the sea got in
const hash = (x, z) => { const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return s - Math.floor(s); };
const seeded = (x, z) => { let k = 0; return () => hash(x + (k += 1.618), z - k * 0.7); };

// a trigger as a pedal: the free travel is progressive so a light squeeze is a light touch (up to 85%);
// the last part of the pull, where the DualSense's trigger stiffens (game/feel.js, from 70% of the travel),
// takes it from 85% to floored
export const PEDAL_WALL = 0.7;
export function pedal(v) {
  if (v < 0.04) return 0;
  if (v < PEDAL_WALL) return 0.85 * Math.pow((v - 0.04) / (PEDAL_WALL - 0.04), 1.6);
  return Math.min(1, 0.85 + 0.15 * (v - PEDAL_WALL) / (0.96 - PEDAL_WALL));
}
// the brake has no wall: firm and progressive all the way, full at the end of the pull
export function brakePedal(v) { return v < 0.04 ? 0 : Math.min(1, Math.pow((v - 0.04) / 0.9, 1.35)); }

const CELL = 24, cellOf = (x, z) => Math.floor(x / CELL) * 4096 + Math.floor(z / CELL);
export class Vehicles {
  constructor({ world, player, rig, camera, hud, peds, sfx, prompt, scene, fx, traffic, low }) {
    this.me = this.hero({ player, rig, camera, hud, prompt }); this.crew = player ? [this.me] : [];
    Object.assign(this, { world, peds, sfx: sfx || {}, scene, fx, traffic });
    this.fleet = new Fleet(scene, { range: low ? 170 : 270 });
    this.tracks = new TyreTracks(scene,low ? 256 : 640);
    this.seats = new Seats({ fleet: this.fleet, world });
    this.others = [];   // online, everyone else's seat records: shown, not driven from here
    this.nextI = 0; this.env = { surface: (x, z) => (world.heightAt(x, z) < -0.05 ? 0.6 : 1) };
    // the parked cars: a model each (the same one every time, from where it stands)
    this.cars = world.cars ? world.cars.list : [];
    for (const c of this.cars) {
      const R = seeded(c.x, c.z), m = c.model ? MODEL[c.model] : pickModel(R); this.init(c, m, pickPaint(m, R)); c.y = world.heightAt(c.x, c.z); c.parked = true; ride(c, 1 / 60, world.heightAt);
      if (c.obb) world.grid.remove(c.obb); c.obb = world.grid.obb(c.x, c.z, c.S.hw, c.S.hl, -c.a, c.y + m.cab.roof); c.obb.car = c;   // solid, the model's own size
    }
    if (traffic) traffic.attach(this);
    this.dyn = new Set(); this.npcActs = []; this.drivers = []; this.faces = 0; this.assignT = 0; this.unparkT = 8;
    this.props = world.props || { lamps: [], hydrants: [] };
    for (const L of this.props.lamps) if (L.obj) L.obj.lamp = L;
    for (const H of this.props.hydrants) if (H.obj) H.obj.hydrant = H;
    this.falling = []; this.geysers = []; this.burning = new Set(); this.blastHooks = [];   // others that want to feel a blast (the police chopper's wreck)
    // the geysers' spray: one pool of square points
    const N = 360, g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3).fill(-999), 3));
    this.spray = { N, pts: Array.from({ length: N }, () => ({ p: new THREE.Vector3(0, -999, 0), v: new THREE.Vector3(), life: 0 })), k: 0, g };
    if (scene) { const pm = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xbfe2ff, size: 0.12, transparent: true, opacity: 0.75, depthWrite: false })); pm.frustumCulled = false; scene.add(pm); }
    if (scene) this.boomKit(scene);
    // what breaks: engine, radiator, the fuel tank and its leaks, fires (cardamage.js)
    this.damage = scene ? new Damage({ scene, world, vehicles: this }) : null;
    // what everyone sees when it happens, and what only the game itself decides (sim/shared.js)
    const here = (c) => c;
    cues.cues(this, "car", {
      crumple: { at: here, keep: here, max: 24 }, crumpleFlat: { at: here, keep: here, max: 6 }, pock: { at: here, keep: here, max: 24, drawn: true }, char: { at: here, keep: here, max: 1 },
      boomShow: { at: (x, y, z) => ({ x, z }), reach: 260, drawn: true }, breakLamp: { at: here, keep: here, max: 1 }, breakHydrant: { at: here, keep: here, max: 1 },
      moves: { at: (k, w, c) => c, predicted: true }
    });
    cues.rules(this, ["hit", "shot", "hurt", "driverKilled", "burnOut", "explode", "killInside", "blastHarm", "settle", "haul", "throwOut", "runDown", "npcExit", "unpark", "parked"]);
    // people who go down near a car can land on it, roll over its bonnet, be carried along by it
    Ragdoll.cars = (x, z, rag) => this.boxesNear(x, z, rag);
    // the dentable versions of each model, built a little at a time once the game's running (no hitch on the first crash)
    MODELS.forEach((m, i) => setTimeout(() => this.fleet.warm(m), 4000 + i * 700));
  }
  /* Whoever drives. Everything about one person at the wheel (their car, their hands on it, the door they're reaching
     for, their engine's note) lives in a hero's own record; the cars are shared. Alone there's one, online one each.
     `me` is whoever's turn it is: the fields below read and write theirs (this.car is me.car), and a car knows who has
     it (c.by). Work done on a car switches to its driver, or whoever's nearest (see HERO_WORK at the end). */
  hero(o) {
    return Object.assign({ player: null, rig: null, camera: null, hud: null, prompt: null, life: null, on: null, near: null, act: null, _car: null, ride: null, passive: false,
      ctl: { thr: 0, brk: 0, steer: 0, hand: false, rev: false }, reach: null, leaving: false, lastCar: null, engine: null, skid: null, driverSiren: null, hornDelay: 0, breath: null, drownT: 0, underK: 0, toldDrown: false,
      frontal: 0, crashLoss: 0, driverEnv: new DriverSurface(), pOn: false, promptLabel: undefined, panelLabel: null, uwEl: null, _uk: 0,
      you: o.player && o.player.model ? person(o.player.model, o.player.mixer, o.player.act) : null }, o);
  }
  join(o) { const h = this.hero(o); this.crew.push(h); if (this.crew.length === 1) this.me = h; return h; }
  // gone for good (left the server): out of the seat without a trace; the car stays, rolling to a stop
  quit(h) {
    this.as(h, () => { if (h.act) { const c = h.act.c; h.act = null; if (c) this.letGo(c); } if (h.ride) this.alight(true); if (this.car) this.exit(true); });
    const i = this.crew.indexOf(h); if (i >= 0) this.crew.splice(i, 1); if (this.me === h) this.me = this.crew[0] || this.nobody;
  }
  get nobody() { return this._nobody || (this._nobody = this.hero({ player: { pos: new THREE.Vector3(0, 0, 0), vel: new THREE.Vector3() } })); }
  as(h, fn) { const was = this.me; this.me = h; try { return fn(); } finally { this.me = was; } }
  // the hero a car's business concerns: its driver, else whoever's nearest
  whose(c) { return c && c.by ? c.by : this.closest(c ? c.x : 0, c ? c.z : 0); }
  closest(x, z) {
    if (this.crew.length === 1) return this.crew[0];
    let best = null, bd = Infinity; for (const h of this.crew) { const p = h.player.pos, d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = h; } }
    return best || this.nobody;
  }
  range(x, z) { const p = this.closest(x, z).player.pos; return Math.hypot(p.x - x, p.z - z); }
  // how far a car is from whoever could be looking at it
  viewed(c) { return this.crew.length < 2 && this.camera ? Math.hypot(c.x - this.camera.position.x, c.z - this.camera.position.z) : this.range(c.x, c.z); }
  // a car somebody was getting into (or out of) when they were stopped: standing free again
  letGo(c) {
    c.held = false; if (c.door > 0 && !c.detail) c.door = 0;
    if (!c.obb && !c.hidden && !this.dyn.has(c) && c.S && c.m) { c.obb = this.world.grid.obb(c.x, c.z, c.S.hw, c.S.hl, -c.a, (c.y || 0) + c.m.cab.roof); c.obb.car = c; }
  }
  // a car's model, paint and physical state
  init(c, m, paint) {
    c.panels = null; c.door2 = 0; c.lastImpact=null; c.structure=null; c.airPitchV=0; c.righting=false; c.rockT=0;
    c.i = this.nextI++; initPhys(c, m); c.paint = paint; c.health = c.health ?? 100; c.door = 0; c.hidden = false; c.dmg = null; c.stalled = false; c.flood = false; c.inWater = false; c.wet = false; c.pwr = 1; c.miss = 0; c.mods = null; c.factory = undefined;   // a fresh car: no garage work on it
    return c;
  }
  get driving() { return !!this.car; }
  get busy() { return !!this.act; }
  // every car there is (parked, in traffic, the police, yours)
  all() {
    if (this.close) return this.close;   // online, on your screen: the ones near enough to matter (look)
    const out = this._all || (this._all = []); out.length = 0;
    for (const c of this.cars) out.push(c);
    if (this.traffic) for (const c of this.traffic.cars) if (c.active || c.taken) out.push(c);
    return out;
  }
  // online there are hundreds of cars across town and every part of a frame goes through them: work out now and then
  // which are anywhere near you, and leave the rest be
  look(now = false) {
    const p = this.camera.position, at = this.lookAt || (this.lookAt = { n: 0, x: 1e9, z: 0 }); if (!now && --at.n > 0 && Math.abs(p.x - at.x) + Math.abs(p.z - at.z) < 15) return;
    const was = this.close, r = Math.max(210, this.fleet.range + 30), out = []; at.n = 10; at.x = p.x; at.z = p.z; at.no = (at.no || 0) + 1;
    for (const c of this.cars) out.push(c); for (const c of this.traffic.cars) if (c.active || c.taken) out.push(c);
    let n = 0; for (const c of out) if ((Math.abs(c.x - p.x) < r && Math.abs(c.z - p.z) < r) || c === this.car) { c.looked = at.no; out[n++] = c; } out.length = n;
    if (was) for (const c of was) if (c.looked !== at.no && c.detail) c.detail.hide(); this.close = out;
  }
  /* ---- explosions: a flash, debris, scorch marks ---- */
  boomKit(scene) {
    const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d"), rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    rg.addColorStop(0, "rgba(255,250,220,1)"); rg.addColorStop(0.3, "rgba(255,190,90,.9)"); rg.addColorStop(0.7, "rgba(255,90,20,.35)"); rg.addColorStop(1, "rgba(255,60,0,0)"); g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c); t.magFilter = THREE.NearestFilter;
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); this.flash.visible = false; scene.add(this.flash); this.flashT = 0;
    this.boom = new Boom(scene, this.world);
    const DN = 64; this.debris = { N: DN, k: 0, mesh: new THREE.InstancedMesh(new THREE.BoxGeometry(0.35, 0.12, 0.5), new THREE.MeshLambertMaterial({ color: 0x2a2826, flatShading: true }), DN), list: Array.from({ length: DN }, () => ({ p: new THREE.Vector3(0, -99, 0), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), life: 0, s: new THREE.Vector3(1, 1, 1), hot: 0, tr: 0 })) };
    this.debris.mesh.frustumCulled = false; this.debris.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(this.debris.mesh);
    for (let i = 0; i < DN; i++) this.debris.mesh.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
    this.scorchMat = new THREE.MeshBasicMaterial({ color: 0x0a0908, transparent: true, opacity: 0.7, depthWrite: false, ...flat(-5) }); this.scorches = [];
  }
  boomFx(dt) {
    if (this.boom) this.boom.update(dt);
    if (this.flash && this.flashT > 0) { this.flashT -= dt; const k = Math.max(0, this.flashT / 0.4); this.flash.material.opacity = k; this.flash.scale.setScalar(10 + (1 - k) * 10); if (this.flashT <= 0) this.flash.visible = false; }
    const D = this.debris; if (!D) return; let any = false;
    for (let i = 0; i < D.N; i++) {
      const q = D.list[i]; if (q.life <= 0) continue; any = true; q.life -= dt;
      q.v.y -= 9.8 * dt; q.v.multiplyScalar(Math.exp(-0.15 * dt)); q.p.addScaledVector(q.v, dt); q.r.x += q.w.x * dt; q.r.y += q.w.y * dt; q.r.z += q.w.z * dt;
      const g = this.world.heightAt(q.p.x, q.p.z) + 0.06 * q.s.y; if (q.p.y < g) { q.p.y = g; q.v.y *= -0.3; q.v.x *= 0.6; q.v.z *= 0.6; q.w.multiplyScalar(0.5); if (q.hot > 0) q.hot *= 0.5; }
      // burning chunks trail fire and smoke while they fly, and smoulder once down
      if (q.hot > 0 && this.boom) { q.hot -= dt; if ((q.tr -= dt) <= 0) { q.tr = Math.hypot(q.v.x, q.v.y, q.v.z) > 2 ? 0.045 : 0.3; this.boom.trail(q.p, q.hot > 1.2); } }
      _m.compose(q.p, _q.setFromEuler(q.r), q.life > 0 ? q.s : new THREE.Vector3(0, 0, 0)); D.mesh.setMatrixAt(i, _m);
    }
    if (any) D.mesh.instanceMatrix.needsUpdate = true;
  }

  /* ---- damage ---- */
  // a blow to car c at world (x, z), pushing along (dx, dz) (into the car), closing speed v (gunfire, blasts, the old callers)
  impactCar(c, x, z, dx, dz, v, y) {
    if (v < 1.5) return;
    const l = Math.hypot(dx, dz) || 1;
    this.hit(c, [x, z], [dx / l, dz / l], v, null, y);
  }
  /* a hit on car c at world point p ([x, z]), normal n ([x, z], into the car), closing speed v, from `other` (a car) */
  hit(c, p, n, v, other, y, width=0, structural=false) {
    if (!c.m || c.hidden || c.charred) return;
    const share=other?.S ? other.S.mass/(other.S.mass+c.S.mass) : 1;
    // Do this before promoting an instance to a private dentable mesh.
    if (v*share<=yieldSpeed) return;
    this.fleet.matrix(c,_m);
    _mi.copy(_m).invert();
    const py=y ?? (c.y||0)+Math.min(.72,c.m.clear+.27);
    const lp=_v.set(p[0],py,p[1]).applyMatrix4(_mi);
    const ln=_u.set(n[0],0,n[1]).transformDirection(_mi);
    const load=impactLoad(c.m,lp,ln,v,share,width);
    if (!load || !acceptImpact(c,load,this.crashClock||0)) return;
    if (structural) compress(c,load);
    if (this.damage) this.damage.crash(c,load,p[0],p[1]);
    else this.hurt(c,load.depth*32);
    this.crumple(c,lp.clone(),ln.clone(),v,share,load,py);
    v=load.speed;
    suspensionHit(c,load);
    // whoever's inside feels it
    if (c === this.car && v > 9) { if (this.rig) this.rig.shake = Math.max(this.rig.shake || 0, Math.min(1.2, v / 18)); if (this.life && v > 14) this.life.damage((v - 14) * 2.2, { force: 0, cause: "crash" }); }
    if (c.occ && !c.occ.player && v > 20 && Math.random() < 0.5) c.occ.dead = true;
    if (c.occ && v > 6) c.stun = Math.max(c.stun || 0, 1.5 + v * 0.1);
    if (c.runaway && !c.runaway.crashed && v > 2.2) { c.runaway.crashed = true; c.coast = false; }
    return load;
  }
  // the look of it: the metal folds where it was struck (lp, ln: in the car's own space), and what breaks flies off
  crumple(c,lp,ln,v,share,load,py) {
    const d=this.fleet.detail(c), broke=d.hit(lp,ln,v,share,load);
    this.fleet.matrix(c,_m);
    const at=lp.clone().applyMatrix4(_m), dir=ln.clone().transformDirection(_m), p=[at.x,at.z], n=[dir.x,dir.z];
    v=load.speed;
    // anything knocked off falls to the road as its own piece
    if (broke.parts && this.damage) for (const part of broke.parts) { const wp = part.c.clone().applyMatrix4(_m); this.damage.shed(wp, part.size, part.col, c.vx * 0.6 - n[0] * 2, c.vz * 0.6 - n[1] * 2, c.a, part); if (this.sfx.impact) this.sfx.impact("hard", Math.hypot(wp.x - this.player.pos.x, wp.z - this.player.pos.z), 0); }
    if (broke.parts && broke.parts.some((q) => q.burst) && this.sfx.glass) this.sfx.glass(0.35);
    if (broke.pops && this.fx) for (const pt of broke.pops) {   // a lamp or grille bursting: a small shower of sparks and shards
      const wp = pt.clone().applyMatrix4(_m); this.fx.sparks(wp, 8, new THREE.Vector3(n[0] * -1, 0.8, n[1] * -1), 3.2, 0xfff2c0, 0.4);
      for (let i = 0; i < 3; i++) this.damage && this.damage.shed(wp, [0.05, 0.03, 0.05], new THREE.Color(0xdfeaf2), c.vx * 0.6 + (Math.random() - 0.5) * 4, c.vz * 0.6 + (Math.random() - 0.5) * 4, Math.random() * 6);
    }
    if (broke.glass && this.sfx.glass) this.sfx.glass(Math.min(1, 0.4 + broke.glass * 0.25));
    if (broke.glass && this.fx) this.fx.sparks(new THREE.Vector3(p[0], py + 0.4, p[1]), 10 + broke.glass * 6, new THREE.Vector3(n[0] * -1, 0.6, n[1] * -1), 2.5, 0xbfe2ff, 0.5);
    if (load.depth>.18 && this.fx) this.fx.sparks(new THREE.Vector3(p[0],py,p[1]),
      Math.min(16,Math.floor(v*.6)),new THREE.Vector3(-n[0],.45,-n[1]),3+v*.12,0xffc070,.35);
  }
  crumpleFlat(c,point,up,v) { this.fleet.detail(c).hit(point,new THREE.Vector3(0,up,0),v); }
  // an NPC driver was shot and killed at the wheel: keep driving how it was until it crashes, then stop
  driverKilled(c) {
    if (!c || c.by) return;
    if (c.occ) { c.occ.dead = true; if (c.occ.pd) { c.occ.pd.dead = true; c.occ.pd.hp = 0; } }
    const sp = Math.max(c.speed || 0, Math.hypot(c.vx || 0, c.vz || 0));
    if (c.ai && sp > 0.1) { c.vx = Math.sin(c.a) * sp; c.vz = Math.cos(c.a) * sp; }
    c.ai = false; c.wasAi = false; c.pursue = false;
    if (this.traffic) this.traffic.uncommit(c);
    this.wake(c);
    if (sp > 0.8) {
      c.runaway = { thr: Math.max(0.45, Math.min(0.85, sp / 16)), steer: Math.max(-0.35, Math.min(0.35, (c.steer || 0) * 0.6)), crashed: false, t: 0 };
      c.coast = false;
    } else {
      c.runaway = null; c.coast = true;
    }
  }
  // a round hits car c at (x, y, z), travelling along (dx, dz): a small dent going in, the glass it goes through,
  // and whoever's at the wheel if it finds them (the car keeps driving until it crashes)
  shot(c, x, y, z, dx, dz) {
    const k = this.seats.keys(c); this.fleet.matrix(c, _m); _mi.copy(_m).invert();
    const lp = _v.set(x, y, z).applyMatrix4(_mi), ln = _u.set(dx, 0, dz).transformDirection(_mi);
    if (this.damage) this.damage.bullet(c, lp); else this.hurt(c, 9);
    this.pock(c, lp.clone(), ln.clone());
    // somebody else's window: whoever's behind it (never your own car: rules.js)
    if (c.by && c.by !== this.me && c.by.life && lp.y > k.belt - 0.25 && Math.abs(lp.x - k.sx) < 0.5 && lp.z > k.sz - 0.6 && lp.z < k.sz + 0.5) c.by.life.damage(26, { cause: "gun", dir: new THREE.Vector3(dx, 0, dz), point: new THREE.Vector3(x, y, z), force: 1 });
    if (c.occ && !c.occ.player && !c.occ.dead && lp.y > k.belt - 0.25 && Math.abs(lp.x - k.sx) < 0.5 && lp.z > k.sz - 0.6 && lp.z < k.sz + 0.5) {
      if (this.peds && this.peds.fx && this.life && this.life.gore) this.life.gore.hit(new THREE.Vector3(x, y, z), new THREE.Vector3(dx, 0, dz), 1.6, this.peds.fx);
      this.driverKilled(c);
      if (this.peds) this.peds.alarm(c.x, c.z, 30, true, "gun");
    }
  }
  // a bullet hole, and the glass it goes through (lp, ln: in the car's own space)
  pock(c, lp, ln) {
    const k = this.seats.keys(c), d = this.fleet.detail(c); this.fleet.matrix(c, _m);
    d.hit(lp, ln, 3, 0.25);
    if (lp.y > k.belt - 0.05) for (const [list, g, pivot] of d.windows) for (const pn of list) if (pn.ok && d.paneDistance(lp,g,pn,pivot) < .27) { d.smash(g, pn); if (this.sfx.glass) this.sfx.glass(0.6); if (this.fx) this.fx.sparks(lp.clone().applyMatrix4(_m), 12, new THREE.Vector3(ln.x, 0, ln.z).transformDirection(_m).setY(0.4), 2.2, 0xbfe2ff, 0.45); }
  }
  // hits are tested against the car's real outline
  touching(c, x, z, r) { const S = c.S, s = Math.sin(c.a), co = Math.cos(c.a), rx = x - c.x, rz = z - c.z, lx = rx * co - rz * s, lz = rx * s + rz * co; return Math.abs(lx) < (S ? S.hw : 0.95) + r && Math.abs(lz) < (S ? S.hl : 2.2) + r; }
  // health down; smoke and fire take over below half
  hurt(c, amount) {
    if (c.wreck || amount <= 0) return;
    if (this.damage && c.m) { const D = dmgOf(c); D.body = Math.min(300, D.body + amount); this.damage.touch(c); if (c.detail) c.detail.tint(Math.max(0.45, 1 - D.body / 260)); return; }
    c.health = Math.max(0, (c.health ?? 100) - amount);
    if (c.detail) c.detail.tint(0.75 + 0.25 * Math.min(1, c.health / 70));
    if (c.health < 55) this.burning.add(c);
  }
  char(c) { this.fleet.detail(c).char(); }
  // burnt out without going up (a fire with next to no fuel behind it): charred, dead, still in one piece
  burnOut(c) {
    if (c.wreck) return;
    c.wreck = true; c.health = 0; c.charred = true; c.stalled = true;
    this.char(c);
    if (this.car === c) this.exit(true);
    if (c.occ && !c.occ.player) c.occ.dead = true;
    this.burning.add(c); c.smoke = 25;
    if (this.damage) { const D = dmgOf(c); D.efire = 0; D.tfire = 0; D.burnT = 6; this.damage.touch(c); }
    if (c.ai && this.traffic) { c.ai = false; c.taken = true; }
  }
  explode(c) {
    c.wreck = true; c.health = 0; c.charred = true; this.burning.delete(c);
    this.char(c);
    const was = this.car === c; if (was) this.exit(true);
    this.killInside(c, was);
    // thrown into the air, turning over
    const ka = Math.random() * 6.283, kh = 1.5 + Math.random() * 3;
    this.wake(c); c.vy = 6.5 + Math.random() * 4; c.airT = 0.01; c.flipV = (Math.random() < 0.5 ? -1 : 1) * (3 + Math.random() * 5); c.om += (Math.random() - 0.5) * 5;
    c.vx += Math.cos(ka) * kh; c.vz += Math.sin(ka) * kh;
    this.burning.add(c); c.smoke = 40;
    if (this.damage) this.damage.exploded(c);
    this.blast(c.x, (c.y || 0) + 1, c.z, 1, c);
    if (c.ai && this.traffic) { c.ai = false; c.taken = true; }
  }
  // everyone in (or getting in or out of) a car that goes up dies with it: at the wheel, slumped and burnt in their
  // seat; halfway out of a door, thrown by the blast; police riding in it; you
  killInside(c, you) {
    const at = new THREE.Vector3(c.x, (c.y || 0) + 1, c.z);
    if (you && this.life) this.life.damage(9999, { point: this.player.pos.clone().setY(this.player.pos.y + 1), dir: new THREE.Vector3(Math.random() - 0.5, 1.2, Math.random() - 0.5).normalize(), force: 11, cause: "blast" });
    for (const h of [...this.crew]) if ((h.act && h.act.c === c) || (h.ride && h.ride.c === c)) this.as(h, () => { this.act = null; if (h.ride) this.alight(true); if (this.life) this.life.damage(9999, { point: at, dir: new THREE.Vector3(this.player.pos.x - c.x, 1.2, this.player.pos.z - c.z).normalize(), force: 11, cause: "blast" }); });
    // anyone mid-door: out of the animation and into a ragdoll, blown clear
    for (let i = this.npcActs.length - 1; i >= 0; i--) {
      const a = this.npcActs[i].a; if (a.c !== c) continue; this.npcActs.splice(i, 1); if (a.cop) a.cop.boarding = a.cop.exiting = false;
      const d = this.drivers.find((x) => x.w === a.w), pd = d ? d.pd : a.cop || (a.w && this.peds && this.peds.peds.find((q) => q.h.group === a.w.g));
      if (d) this.releaseDriver(d.pd);
      if (pd && this.peds) { pd.inCar = null; pd.exiting = false; const g = pd.h.group.position; this.peds.damage(pd, { point: g.clone().setY(g.y + 1), dir: new THREE.Vector3(g.x - c.x, 1.3, g.z - c.z).normalize(), damage: 9999, from: { x: c.x, z: c.z }, force: 12, blast: true, blastDist: 1.5 }); }
    }
    // whoever's at the wheel
    if (c.occ && !c.occ.player) {
      c.occ.dead = true;
      if (c.occ.pd && this.peds) this.peds.damage(c.occ.pd, { point: at, dir: new THREE.Vector3(0, 1, 0), damage: 9999, from: { x: c.x, z: c.z }, blast: true, blastDist: 1.0 });
    }
    // the police riding in it (police.js)
    if (this.onCarDestroyed) this.onCarDestroyed(c);
  }
  // a blast at (x, y, z): the show, and everything nearby takes it
  blast(x, y, z, size = 1, from = null, harm = 1) { this.boomShow(x, y, z, size); this.blastHarm(x, y, z, size, from, harm); }
  boomShow(x, y, z, size = 1) {
    const at = new THREE.Vector3(x, y, z), P = this.player, dist = Math.hypot(x - P.pos.x, z - P.pos.z);
    if (this.boom) this.boom.blast(at, size, { onPop: (p, s) => { if (this.sfx.boom) this.sfx.boom(Math.hypot(p.x - P.pos.x, p.z - P.pos.z) * 0.6 + 8, 0); if (this.rig) { const k = Math.max(0, 1 - Math.hypot(p.x - P.pos.x, p.z - P.pos.z) / 50); this.rig.shake = Math.max(this.rig.shake || 0, 0.5 * k); } } });
    else if (this.flash) { this.flash.position.set(x, y + 1, z); this.flash.visible = true; this.flashT = 0.4; }
    // chunks: a spread of sizes, the big ones slower, a good few of them on fire
    const D = this.debris;
    if (D) for (let n = 0; n < Math.round(20 * Math.min(1.6, size)); n++) {
      const q = D.list[D.k++ % D.N], big = Math.random() < 0.3, sc = big ? 1.4 + Math.random() * 0.9 : 0.35 + Math.random() * 0.7, sp = (big ? 6 : 14) * Math.sqrt(size);
      q.p.copy(at).add(_v.set((Math.random() - 0.5), Math.random() * 0.6, (Math.random() - 0.5)));
      q.v.set((Math.random() - 0.5) * sp * 1.6, (big ? 4 : 6) + Math.random() * sp * 0.8, (Math.random() - 0.5) * sp * 1.6);
      q.w.set((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18); q.life = 9 + Math.random() * 5;
      q.s.set(sc * (0.6 + Math.random() * 0.8), sc * (0.5 + Math.random()), sc * (0.6 + Math.random() * 0.8)); q.hot = Math.random() < 0.55 ? 1.5 + Math.random() * 2.5 : 0; q.tr = 0;
    }
    if (this.scorchMat) {
      if (!this.scorchGeo) this.scorchGeo = new THREE.CircleGeometry(1, 12).rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(this.scorchGeo, this.scorchMat); m.scale.setScalar(3.2 + Math.random()); m.position.set(x, this.world.heightAt(x, z) + 0.07, z); m.renderOrder = 2; this.scene.add(m); this.scorches.push(m); if (this.scorches.length > 14) this.scene.remove(this.scorches.shift());
    }
    if (this.sfx.explosion) this.sfx.explosion(dist); else if (this.sfx.boom) this.sfx.boom(dist * 0.3, 0);
    if (this.rig) {
      const k = Math.max(0, 1 - dist / 90); this.rig.shake = Math.max(this.rig.shake || 0, 1.9 * k * Math.min(1.3, size)); this.rig.recoil = (this.rig.recoil || 0) + 0.04 * k;
      if (this.rig.kick && dist < 60) this.rig.kick(_v.set(P.pos.x - x, 0.35, P.pos.z - z).normalize(), 3.2 * k * k * Math.min(1.4, size));
    }
  }
  blastHarm(x, y, z, size, from, harm) {
    const at = new THREE.Vector3(x, y, z);
    for (const f of this.blastHooks) f(x, y, z, size);
    // the people: you, the street (living, incapacitated, and nearby corpses get scorched & launched)
    for (const h of this.crew) this.as(h, () => {
      const P = this.player, dist = Math.hypot(x - P.pos.x, z - P.pos.z);
      if (this.life && dist < 11) { const k = 1 - dist / 11; this.life.damage((this.driving || h.ride ? 70 : 130) * harm * Math.pow(k, 1.2 + (1 - harm) * 2), { point: at, dir: new THREE.Vector3(P.pos.x - x, 1.4, P.pos.z - z).normalize(), force: 10 * k, cause: "blast" }); }
    });
    if (this.peds) {
      for (const pd of this.peds.peds) {
        if (!pd.h.group.visible || pd.hero) continue;
        const g = pd.rag ? pd.rag.p[0] : pd.h.group.position, d = Math.hypot(g.x - x, g.z - z);
        if (d < (pd.dead ? 7.5 : 9.5)) {
          this.peds.damage(pd, { point: g.clone().setY(g.y + (pd.dead ? 0.3 : 1)), dir: new THREE.Vector3(g.x - x, 1.3, g.z - z).normalize(), damage: (d < 6 ? 320 : 65) * harm, from: { x, z }, force: 11 * (1 - d / 10) + 2.5, blast: true, blastDist: d });
        }
      }
      this.peds.alarm(x, z, 80);
    }
    if (this.traffic) this.traffic.panic(x, z, 90);
    // other cars take it: shoved away, dented on the near side (and may go up too); lamp posts go over
    for (const o of this.all()) {
      if (o === from || o.hidden || !o.S) continue; const d = Math.hypot(o.x - x, o.z - z); if (d > 9) continue;
      const k = 1 - d / 9, nx = (o.x - x) / (d || 1), nz = (o.z - z) / (d || 1);
      if (o.wreck) { this.wake(o); o.vx += nx * 9 * k; o.vz += nz * 9 * k; o.om += (Math.random() - 0.5) * 3 * k; if (k > 0.35) { o.vy = 3 + 5 * k; o.airT = 0.01; o.flipV = (o.flipV || 0) + (Math.random() < 0.5 ? -1 : 1) * 4 * k; } continue; }
      this.wake(o); o.vx += nx * 7 * k; o.vz += nz * 7 * k; o.om += (Math.random() - 0.5) * 2 * k; if (k > 0.5) { o.vy = 2 + 3 * k; o.airT = 0.01; }
      this.impactCar(o, o.x - nx * o.S.hw, o.z - nz * o.S.hw, nx, nz, 16 * k + 3); if (this.damage) this.damage.blast(o, k); else this.hurt(o, 55 * k);
    }
    if (this.damage) this.damage.ignite(x, z, 6 * size, 1);
    for (const L of this.props.lamps) { if (L.broken) continue; const d = Math.hypot(L.x - x, L.z - z); if (d < 5.5) this.breakLamp(L, L.x - x, L.z - z, 10); }
  }
  // smoke, then fire, then the bang, for any hurt car (driven or not)
  burn(dt) {
    for (const c of this.burning) {
      c.smokeT = (c.smokeT || 0) - dt;
      if (c.wreck) {
        if ((c.smoke -= dt) <= 0 && !(c.airT > 0)) { this.burning.delete(c); continue; }
        if (c.smokeT <= 0 && this.fx) { c.smokeT = 0.12; this.fx.puff(new THREE.Vector3(c.x + (Math.random() - 0.5), c.y + 1.2, c.z + (Math.random() - 0.5)), new THREE.Vector3((Math.random() - 0.5) * 0.4, 2 + Math.random(), (Math.random() - 0.5) * 0.4), 1.8, 2.6, Math.random() < 0.2 ? 0xff7a30 : 0x161412, 0.6); }
        continue;
      }
      if (this.damage) { this.burning.delete(c); continue; }   // live cars: cardamage.js (smoke, steam, fires, the bang)
      if (c.health < 18) c.fire = (c.fire || 0) + dt;
      if (c.fire > 5) { this.explode(c); continue; }
      if (c.smokeT > 0 || !this.fx) continue;
      c.smokeT = c.health < 18 ? 0.07 : 0.14;
      const fx = Math.sin(c.a), fz = Math.cos(c.a), nose = c.m ? c.m.axle[0] + 0.3 : 1.5, hood = new THREE.Vector3(c.x + fx * nose, c.y + (c.m ? c.m.cab.belt + 0.1 : 1.05), c.z + fz * nose);
      const col = c.health < 18 ? (Math.random() < 0.5 ? 0xff8a30 : 0x2a2624) : c.health < 32 ? 0x3a3634 : 0x9a968e;
      this.fx.puff(hood, new THREE.Vector3((Math.random() - 0.5) * 0.4, 1.4 + Math.random(), (Math.random() - 0.5) * 0.4), c.health < 32 ? 1.2 : 0.8, 1.4, col, 0.55);
    }
  }
  // a lamp post snapped off at its foot, falling the way it was hit
  breakLamp(L, dirx, dirz, v) {
    L.broken = true; this.world.grid.remove(L.obj);
    const M = this.props.lampMeshes, zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const im of [M.pI, M.hI, M.lI]) { im.setMatrixAt(L.i, zero); im.instanceMatrix.needsUpdate = true; }
    if (!this.lampHeadMat) this.lampHeadMat = new THREE.MeshLambertMaterial({ color: 0x3a3a3a });
    const grp = new THREE.Group(), pole = new THREE.Mesh(M.pole, M.pI.material), head = new THREE.Mesh(M.head, this.lampHeadMat);
    grp.add(pole, head); grp.position.set(L.x, L.y || 0, L.z); this.scene.add(grp);
    const yaw = Math.atan2(L.dx, L.dz), l = Math.hypot(dirx, dirz) || 1, dir = new THREE.Vector3(dirx / l, 0, dirz / l);
    this.falling.push({ grp, yaw: new THREE.Quaternion().setFromAxisAngle(UP, yaw), axis: new THREE.Vector3().crossVectors(UP, dir).normalize(), th: 0.02, w: Math.min(2.6, 0.4 + v * 0.16), vx: dir.x * v * 0.35, vz: dir.z * v * 0.35, rest: false, hits: 0 });
    if (this.fx) this.fx.sparks(new THREE.Vector3(L.x, 0.4, L.z), 22, dir, 4, 0xffc060, 0.5);
    if (this.sfx.crash) this.sfx.crash(Math.min(1, v / 18));
    if (this.sfx.glass) this.sfx.glass(0.5);
  }
  fall(dt) {
    for (const f of this.falling) {
      if (f.rest) continue;
      f.w += 2.1 * Math.sin(f.th) * dt; f.th += f.w * dt;
      f.grp.position.x += f.vx * dt; f.grp.position.z += f.vz * dt; const fr = Math.max(0, 1 - dt * 2.5); f.vx *= fr; f.vz *= fr;
      if (f.th > 1.52) {
        f.th = 1.52; f.hits++;
        if (f.hits === 1) { const tip = new THREE.Vector3(0, 6.8, 1.5).applyQuaternion(f.grp.quaternion).add(f.grp.position); if (this.fx) { this.fx.sparks(tip, 14, new THREE.Vector3(0, 1, 0), 3, 0xffd080, 0.4); this.fx.puff(tip, new THREE.Vector3(0, 0.5, 0), 1.2, 0.9, 0x9a948a, 0.5); } if (this.sfx.glass) this.sfx.glass(1); if (this.sfx.crash) this.sfx.crash(0.5); }
        f.w = -f.w * 0.22; if (Math.abs(f.w) < 0.25) f.rest = true;
      }
      f.grp.quaternion.setFromAxisAngle(f.axis, f.th).multiply(f.yaw);
    }
  }
  breakHydrant(H) {
    H.broken = true; this.world.grid.remove(H.obj);
    const im = this.props.hydrantMesh, i = this.props.hydrants.indexOf(H); if (im && i >= 0) { im.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0)); im.instanceMatrix.needsUpdate = true; }
    this.geysers.push({ x: H.x, z: H.z, t: 30, hiss: this.sfx.hiss ? this.sfx.hiss() : null });
    if (this.sfx.crash) this.sfx.crash(0.4);
  }
  geyser(dt) {
    const S = this.spray, pa = S.g.attributes.position;
    for (const G of this.geysers) {
      if (G.t <= 0) continue; G.t -= dt;
      const strength = Math.min(1, G.t / 4);
      if (G.hiss) { G.hiss.set(strength, Math.hypot(G.x - this.player.pos.x, G.z - this.player.pos.z)); if (G.t <= 0) { G.hiss.stop(); G.hiss = null; } }
      for (let n = 0; n < Math.ceil(dt * 140 * strength); n++) { const q = S.pts[S.k++ % S.N]; q.p.set(G.x + (Math.random() - 0.5) * 0.2, 0.5, G.z + (Math.random() - 0.5) * 0.2); q.v.set((Math.random() - 0.5) * 1.4, (8 + Math.random() * 3) * strength, (Math.random() - 0.5) * 1.4); q.life = 1.8; }
    }
    for (let i = 0; i < S.N; i++) { const q = S.pts[i]; if (q.life > 0) { q.life -= dt; q.v.y -= 9.8 * dt; q.p.addScaledVector(q.v, dt); if (q.p.y < 0.05) { q.p.y = 0.05; q.v.set(q.v.x * 0.5, 0, q.v.z * 0.5); } if (q.life <= 0) q.p.y = -999; } pa.setXYZ(i, q.p.x, q.p.y, q.p.z); }
    pa.needsUpdate = true;
  }
  liftAt(x, z) { let l = 0; for (const G of this.geysers) if (G.t > 0) { const d = Math.hypot(G.x - x, G.z - z); if (d < 1.8) l = Math.max(l, (1 - d / 1.8) * 0.9 * Math.min(1, G.t / 4)); } return l; }

  /* ---- physics ---- */
  // a car comes loose: off the grid, off its lane, under the full model until it settles
  wake(c) {
    if (online()) return this.borrow(c);
    if (c.by || c.hidden) return;
    if (c.obb) { this.world.grid.remove(c.obb); c.obb = null; }
    if (!this.dyn.has(c)) { this.dyn.add(c); c.restT = 0; if (c.ai) { c.wasAi = true; } }
    c.dynT = 0;
  }
  // online, a car you've hit or let go of: it moves here at once, then eases back to where the server has it (game/online.js)
  borrow() {}
  loose(c) { if (online()) this.borrow(c); else this.dyn.add(c); }
  settle(c) {
    this.dyn.delete(c); c.vx = c.vz = c.om = 0; c.speed = 0;
    // back into traffic if whoever's driving can (and isn't you); otherwise it stays where it is, solid
    // road rage: a brave driver you've bumped gets out and comes for you; the rest lean on the horn and drive on
    if (c.rage && c.wasAi && c.occ && !c.occ.dead && c.occ.pd && c.occ.pd.brave > 0.45 && this.car && Math.hypot(this.car.x - c.x, this.car.z - c.z) < 25) {
      c.rage = false; c.wasAi = false; c.ai = false; c.taken = true; const pd = c.occ.pd;
      if (!c.obb && !c.hidden) { c.obb = this.world.grid.obb(c.x, c.z, c.S.hw, c.S.hl, -c.a, (c.y || 0) + c.m.cab.roof); c.obb.car = c; }
      this.npcExit(c, false, () => { if (this.peds && !pd.dead) { pd.anger = 4; this.peds.squareUp(pd); } });
      return;
    }
    if (c.rage && this.sfx.horn) { this.sfx.horn(Math.hypot(c.x - this.player.pos.x, c.z - this.player.pos.z)); } c.rage = false;
    const flipped = Math.abs(c.flip || 0) > 0.9;
    if (c.wasAi && c.ai && !c.wreck && !flipped && c.occ && !c.occ.dead && c.health > 25 && !c.stalled && !(c.dmg && (c.dmg.efire || c.dmg.tfire)) && this.traffic && this.traffic.resume(c)) { c.wasAi = false; return; }
    c.wasAi = false; c.runaway = null;
    // Police cruisers that can't resume driving (wrecked, flipped, stalled) stay owned by PD (c.taken stays false) so police.js deploys crew on foot
    if (c.ai) { c.ai = false; if (!c.cop) c.taken = true; }
    if (!c.obb && !c.hidden) { c.obb = this.world.grid.obb(c.x, c.z, c.S.hw, c.S.hl, -c.a, (c.y || 0) + (c.m ? c.m.cab.roof : 1.5)); c.obb.car = c; }
    // a driver that can still walk gets out after a crash and gets away from it (police crew handled by police.js deploy)
    if (!c.cop && c.occ && !c.occ.dead && !c.occ.player && c.occ.pd && !c.occ.leaving) this.npcExit(c, true);
  }
  // only: one hero (their own car, stepped with their own controls) or null (everything nobody's driving); left out: all of it
  physics(dt, only) {
    if (dt <= 1e-6) return;
    const list = this._list || (this._list = []); list.length = 0;
    let taken = 0; if (only !== null) for (const h of this.crew) if (h._car && !h.act && (!only || h === only)) { list.push(h._car); taken++; }
    if (!only) for (const c of this.dyn) if (!(only === null && c.by && c.by._car === c && this.crew.includes(c.by))) list.push(c);
    const mine = only === undefined ? undefined : only ? (p) => p.a.by === only || (p.b && p.b.by === only) : (p) => !p.a.by && !(p.b && p.b.by);
    if (!list.length) return;
    const n = Math.min(8, Math.ceil(dt * HZ)), h = dt / n, near = this.nearCars(list);
    // All loose cars use the same suspension and roll timestep. Keep
    // destructive landing effects once per frame, including after ejection.
    for (const c of list) c.landing=0;
    this.crushPulses ||= [];
    this.crushStep=h;
    for (let k = 0; k < n; k++) {
      for (const c of list) {
        let ctl;
        if (c.by) ctl = c.by.ctl;
        else if (c.ctl) ctl = c.ctl;
        else if (c.runaway) {
          c.runaway.t += h;
          if (c.runaway.t > 12) c.runaway.crashed = true;
          ctl = c.runaway.crashed ? { thr: 0, brk: 0.75, steer: 0 } : { thr: c.runaway.thr, brk: 0, steer: c.runaway.steer };
        } else if (c.occ && !c.occ.dead) ctl = { thr: 0, brk: c.stun > 0 ? 0.5 : 0.25, steer: 0 };
        else ctl = c.wreck ? WRECK : c.coast ? COAST : REST;
        if (c.flood) ctl = FLOODED;   // water in the engine: nothing answers
        if (!c.airT && Math.abs(c.flip || 0) > .7) this.slide(c, h); else if(c.by && this.world.surfaceAt) {
          c.by.driverEnv.apply(c,this.world.surfaceAt,this.env.wetness,h);
          step(c,ctl,h,c.by.driverEnv);
        } else step(c, ctl, h, this.env);
        if (!c.by) c.brake = ctl.brk > 0.15;
      }
      if (this.crushPulses.length) advanceCrush(this.crushPulses,h,mine);
      for (const q of this.crew) { q.before = q._car ? fwdSpeed(q._car) : 0; q.wasCar = q._car; q.frontal = q.crashLoss = 0; }
      for (const c of list) { this.collideWorld(c); this.collideCars(c, near); }
      // Both bodies must integrate active crush pulses together. Ordinary
      // traffic already took its full bicycle step before light contact.
      if (only===undefined && this.crushPulses.length && this.dyn.size+taken>list.length)
        for (const c of this.dyn) if (!list.includes(c)) { c.landing=0; list.push(c); }
      for (const c of list) {
        const land=ride(c,h,this.world.heightAt);
        c.landing=Math.max(c.landing,land);
        tumble(c,h,land);
      }
      for (const q of this.crew) {
        const driver = q._car;
        if (!driver || driver!==q.wasCar || !q.frontal || q.act || q.life?.down) continue;
        const launch = windshieldLaunch(q.before,Math.min(fwdSpeed(driver),q.before-q.crashLoss),q.frontal,driver.flip);
        if (launch) this.as(q, () => this.eject(driver,launch));
      }
    }
    for (const c of list) this.afterPhysics(c, dt);
  }
  // what a loose car's last step led to: the people it hit, the water, how it landed, whether it's come to rest
  afterPhysics(c, dt) {
    {
      if (c !== this.car && this.peds && Math.hypot(c.vx, c.vz) > 3) this.runDown(c, false);
      this.water(c, dt);
      const land=c.landing;
      // on its side or roof with you in it: hold the throttle (or rock the wheel) and it rolls back onto its wheels
      if (c === this.car && Math.abs(c.flip || 0) > 1.1 && !(c.airT > 0) && !c.righting && Math.hypot(c.vx, c.vz) < 1.5) {
        const k = this.ctl; c.rockT = (k.thr > 0.2 || Math.abs(k.steer) > 0.3 || k.rev) ? (c.rockT || 0) + dt : Math.max(0, (c.rockT || 0) - dt);
        if (c.rockT > 1.1) { c.righting = true; c.rockT = 0; c.flipV = 0; if (this.sfx.crash) this.sfx.crash(0.25); }
      }
      if (c.righting && !c.airT) {
        c.flip*=Math.exp(-dt*3.2);
        if (Math.abs(c.flip)<.02) {
          c.flip=c.flipV=0; c.righting=false; c.hv-=1.2;
          this.sfx.crash?.(.35);
        }
      }
      if (land>3 && c.m) {
        this.sfx.crash?.(Math.min(1,land/14));
        if (land>9) {
          this.damage?.landing(c,land);
          const roof=Math.abs(c.flip||0)>1.58;
          const point=_v.set(0,roof?c.m.cab.roof:.05,roof?0:c.m.axle[0]);
          this.crumpleFlat(c,point.clone(),roof?-1:1,land-5);
        }
        if (c===this.car && this.rig) this.rig.shake=Math.min(1,land/10);
      }
      c.lift = (c.lift || 0) + (this.liftAt(c.x, c.z) - (c.lift || 0)) * Math.min(1, dt * 4);
      if (c !== this.car) {
        c.dynT += dt; if (c.stun > 0) c.stun -= dt;
        // Once the tyres have caught and the driver is pointing down
        // the road again, retain speed instead of stopping after a nudge.
        if (c.pursue && c.wasAi && c.ai && c.occ && !c.occ.dead && !c.wreck && !c.stalled &&
            c.health>25 && !c.dmg?.efire && !c.dmg?.tfire && !c.flip && !c.airT &&
            c.dynT>.42 && Math.abs(c.om)<.65 && fwdSpeed(c)>2 &&
            Math.abs(c.vx*Math.cos(c.a)-c.vz*Math.sin(c.a))<1.5 && this.traffic?.resume(c)) {
          this.dyn.delete(c);
          c.wasAi=false;
          c.speed=c._u=fwdSpeed(c);
          c.stun=c.rev=0;
          c.regroup=1.45;
          return;
        }
        const still = !c.flipV && Math.hypot(c.vx, c.vz) < 0.15 && Math.abs(c.om) < 0.06 && !(c.airT > 0);
        c.restT = still ? c.restT + dt : 0;
        if (c.restT > 0.7 && c.dynT > 1) this.settle(c);
      }
    }
  }
  /* the sea, the marina, a pool: a car that goes in floats for a few seconds (air in the cabin), then
     sinks to the bottom; the water drags it to a stop and floods the engine for good. You, inside: once
     the cabin goes under you're holding your breath, and then you drown. Get out ({E}) and swim up. */
  water(c, dt) {
    const wt = this.world.waterAt && this.world.waterAt(c.x, c.z);
    const sub = wt ? wt.y - (c.y || 0) : 0, roof = c.m ? c.m.cab.roof : 1.5;
    if (!wt || sub < 0.25) { c.wet = false; if (!wt) c.inWater = false; if (c === this.car) this.breath = 8; return; }
    if (!c.inWater) {   // going in
      c.inWater = true; c.floatT = 0;
      const sp = Math.hypot(c.vx, c.vz, Math.min(0, c.vy || 0));
      if (this.sfx.plunge) this.sfx.plunge(Math.min(1, 0.5 + sp / 20));
      if (c === this.car && this.rig) this.rig.shake = Math.max(this.rig.shake || 0, Math.min(1, 0.3 + sp / 25));
    }
    c.floatT += dt;
    // water over the intake: the engine's done
    if (!c.flood && sub > 0.85) { c.flood = true; c.stalled = true; c.pwr = 0; }
    // drag: the deeper it sits, the harder the water holds it
    const k = Math.exp(-dt * (0.5 + 2.4 * Math.min(1, sub / 1.2)));
    c.vx *= k; c.vz *= k; c.om *= k;
    // afloat, then down: only while it's above the bottom (on the bed, the ground takes over)
    if (c.y > wt.bed + 0.03) {
      c.wet = true; c.airT = Math.max(c.airT || 0, 0.06);
      const want = c.floatT < 3.2 ? THREE.MathUtils.clamp((wt.y - roof * 0.55 - c.y) * 2.2, -2.5, 1.2) : -0.8 - Math.min(0.6, (c.floatT - 3.2) * 0.15);
      c.vy = (c.vy || 0) + (want - (c.vy || 0)) * Math.min(1, dt * 2.5);
      c.flipV = (c.flipV || 0) * (1 - Math.min(1, dt * 3));
      if (Math.random() < dt * 3 && this.sfx.bubbles && c === this.car) this.sfx.bubbles(2);
    } else c.wet = false;
    // you, in it
    if (c === this.car) {
      const under = wt.y - (c.y + roof * 0.7);
      if (this.breath == null) this.breath = 8;
      if (under > 0) {
        if (!this.toldDrown) { this.toldDrown = true; if (this.hud && this.hud.notify) this.hud.notify("You're going under. Get out: {E}", 5000); }
        this.breath -= dt;
        if (this.breath < 0 && this.life && (this.drownT = (this.drownT || 0) - dt) <= 0) { this.drownT = 0.5; this.life.damage(9, { force: 0, cause: "drown" }); if (this.sfx.bubbles) this.sfx.bubbles(5); }
      } else this.breath = Math.min(8, this.breath + dt * 2);
      this.underK = THREE.MathUtils.clamp(under / 1.2, 0, 1);
    }
  }
  // on its roof (or side): it slides and scrapes to a stop
  slide(c, h) {
    const sp = Math.hypot(c.vx, c.vz), dec = Math.min(sp, (c.wreck ? 4.8 : 6.5) * h);
    if (sp > 1e-4) { c.vx -= c.vx / sp * dec; c.vz -= c.vz / sp * dec; }
    c.om *= 1 - Math.min(1, h * 2.5); c.a += c.om * h; c.x += c.vx * h; c.z += c.vz * h; c.speed = fwdSpeed(c);
    if (sp > 2 && this.fx && Math.random() < h * 30) { this.fx.sparks(new THREE.Vector3(c.x, c.y + 0.1, c.z), 3, new THREE.Vector3(-c.vx, 1, -c.vz).normalize(), 3, 0xffc070, 0.3); if (this.damage && Math.random() < 0.3) this.damage.ignite(c.x, c.z, 1.5, 0.35); }
  }
  // the cars that could be within reach of p. Online they're sorted by place once a tick (chart): a server asks for
  // every player, a screen for everybody on the ground; alone, it's simply all of them
  chart() {
    const M = this.places || (this.places = new Map()); for (const l of M.values()) l.length = 0;
    for (const c of this.all()) { const k = cellOf(c.x, c.z); let l = M.get(k); if (!l) M.set(k, l = []); l.push(c); }
  }
  about(p) {
    if (!this.places) return this.all();
    const out = this._about || (this._about = []); out.length = 0; const i = Math.floor(p.x / CELL), j = Math.floor(p.z / CELL);
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) { const l = this.places.get(a * 4096 + b); if (l) for (const c of l) out.push(c); }
    return out;
  }
  nearCars(list) {
    const out = this._near || (this._near = []); out.length = 0;
    for (const o of list.length === 1 ? this.about(list[0]) : this.all()) { if (o.hidden || !o.S) continue; for (const c of list) if (Math.abs(o.x - c.x) < 14 && Math.abs(o.z - c.z) < 14) { out.push(o); break; } }
    return out;
  }
  collideWorld(c) {
    const W = this.world, r = c.S.hl + 0.6, top = (c.y || 0) + (c.m ? c.m.cab.roof : 1.5);
    for (const o of W.grid.near(c.x - r, c.z - r, c.x + r, c.z + r)) {
      if (o.car) continue;
      if ((o.h ?? 50) < (c.y || 0) + 0.3 || (o.y0 || -10) > top) continue;   // under the bumper, or overhead
      const ct = o.r ? circleBox(c, o.x, o.z, o.r) : gridBox(c, o); if (!ct) continue;
      ct.depth-=recess(c,ct);
      if (ct.depth<=0) continue;
      const sp = Math.max(0,-c.vx*ct.n[0]-c.vz*ct.n[1]);
      if (o.lamp && !o.lamp.broken && sp > 4) { this.breakLamp(o.lamp, c.vx, c.vz, sp); c.vx *= 0.8; c.vz *= 0.8; this.hit(c, ct.p, ct.n, sp * 0.45, null); continue; }
      if (o.hydrant && !o.hydrant.broken && sp > 1.5) { this.breakHydrant(o.hydrant); c.vx *= 0.9; c.vz *= 0.9; this.hit(c, ct.p, ct.n, Math.min(sp, 5), null, (c.y || 0) + 0.3); continue; }
      c.x += ct.n[0] * ct.depth; c.z += ct.n[1] * ct.depth;
      const v = impulse(c, null, ct.n, ct.p, 0.12, 0.5, ct.width,ct);
      if (v > 1.5) {
        const travel=this.contact(c,null,ct,v);
        if (travel) spreadImpact(this.crushPulses,c,null,ct,v,travel,this.crushStep);
      }
    }
  }
  collideCars(c, near) {
    for (const o of near) {
      if (o === c || o.hidden || (o.by && o.by.act)) continue;
      if (Math.abs(o.x - c.x) > c.S.hl + o.S.hl + 1 || Math.abs(o.z - c.z) > c.S.hl + o.S.hl + 1) continue;
      const dy=(o.y||0)-(c.y||0);
      if (dy>(c.m?.cab?.roof ?? 1.5) || -dy>(o.m?.cab?.roof ?? 1.5)) continue;
      const ct = boxBox(c.x, c.z, c.a, c.S.hw, c.S.hl, o.x, o.z, o.a, o.S.hw, o.S.hl); if (!ct) continue;
      ct.depth-=recess(c,ct)+recess(o,ct,-1);
      if (ct.depth<=0) continue;
      const free = this.dyn.has(o) || !!o.by;
      // closing speed at the contact
      const rv = (c.vx + c.om * (ct.p[1] - c.z) - (free || o.ai ? o.vx + o.om * (ct.p[1] - o.z) : 0)) * ct.n[0] + (c.vz - c.om * (ct.p[0] - c.x) - (free || o.ai ? o.vz - o.om * (ct.p[0] - o.x) : 0)) * ct.n[1];
      // a gentle lean on a parked or driving car pushes you, not it; anything more and it comes loose
      if (online() ? -rv > .3 : !free && (-rv > 1.2 || o.ai)) { this.wake(o); }
      if (this.dyn.has(o) || o.by) {
        const ia = 1 / c.S.mass, ib = 1 / o.S.mass, s = ct.depth / (ia + ib);
        c.x += ct.n[0] * s * ia; c.z += ct.n[1] * s * ia; o.x -= ct.n[0] * s * ib; o.z -= ct.n[1] * s * ib;
        const v = impulse(c, o, ct.n, ct.p, 0.2, 0.35, ct.width,ct);
        if (v>1.5) {
          const first=this.contact(c,o,ct,v);
          const second=this.contact(o,c,{n:[-ct.n[0],-ct.n[1]],p:ct.p,width:ct.width,jx:-ct.jx,jz:-ct.jz},v);
          if (first || second) spreadImpact(this.crushPulses,c,o,ct,v,(first||0)+(second||0),this.crushStep);
        }
      } else {
        c.x += ct.n[0] * ct.depth; c.z += ct.n[1] * ct.depth;
        const v = impulse(c, null, ct.n, ct.p, 0.15, 0.4);
        if (v > 1.5) this.contact(c, o, ct, v);
      }
    }
  }
  contact(c, o, ct, v) {
    if (c===this.car && v>12) {
      const sn=Math.sin(c.a), cs=Math.cos(c.a);
      if ((ct.p[0]-c.x)*sn+(ct.p[1]-c.z)*cs > c.m.L*.22) {
        this.frontal=Math.max(this.frontal,-ct.n[0]*sn-ct.n[1]*cs);
        if (ct.jx!=null) this.crashLoss=Math.max(this.crashLoss,-(ct.jx*sn+ct.jz*cs)/c.S.mass);
      }
    }
    const load=this.hit(c,ct.p,ct.n,v,o,undefined,ct.width,true);
    // you ran into them: some drivers get out about it
    if (o && o.by && c.occ && !c.occ.player && v > 2 && v < 12) c.rage = true;
    if (o && o.ai && v > 3) { o.stun = o.pursue ? .4 : 3; o.panic = Math.max(o.panic || 0, 0); }
    // the sound, once a hit (not every substep)
    const now = performance.now();
    if (now - (c.crashT || 0) > 180 && v > 2) { c.crashT = now; const d = Math.hypot(c.x - this.player.pos.x, c.z - this.player.pos.z); if (this.sfx.crash) this.sfx.crash(Math.min(1, v / 22) / (1 + d / 25)); }
    return load?.travel;
  }
  // boxes for ragdolls to land on: near (x, z), each car as a box with its roofline
  boxesNear(x, z, rag) {
    const out = this._boxes || (this._boxes = []); out.length = 0;
    for (const c of this.about({ x, z })) {
      if (c.hidden || !c.S || Math.abs(c.x - x) > 5 || Math.abs(c.z - z) > 5) continue;
      if (rag && rag.skip === c && rag.t < (rag.skipT || 0.8)) continue;
      out.push(c);
    }
    return out;
  }
  // you on foot: not through cars that aren't on the grid (moving ones)
  pushOut(p, r) {
    for (const c of this.about(p)) {
      if (c.obb || c.hidden || c === this.car || !c.S || Math.abs(c.x - p.x) > 4 || Math.abs(c.z - p.z) > 4) continue;
      const ct = circleBox(c, p.x, p.z, r); if (!ct) continue;
      p.x -= ct.n[0] * ct.depth; p.z -= ct.n[1] * ct.depth;
    }
  }

  /* ---- the frame ---- */
  update(dt, input) {
    this.shared(dt);
    const used = this.turn(dt, input);
    this.physics(dt);
    this.after(dt);
    this.people(dt);
    if ((this.unparkT -= dt) <= 0) { this.unparkT = 5 + Math.random() * 6; this.unpark(); }
    return used;
  }
  // the water closing over your own windows
  murk() {
    // in a sunk car: the picture goes murky green-blue as the water closes over the windows
    if (!this.uwEl && this.hud && this.hud.root) { const d = document.createElement("div"); d.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:3;opacity:0;transition:opacity .5s;background:radial-gradient(ellipse at 50% 42%,rgba(28,82,86,.38),rgba(4,24,30,.92))"; this.hud.root.appendChild(d); this.uwEl = d; }
    { const uk = this.car && !this.act ? (this.underK || 0) : 0; if (this.uwEl && Math.abs(uk - (this._uk || 0)) > 0.02) { this._uk = uk; this.uwEl.style.opacity = uk.toFixed(2); } if (!this.car) { this.underK = 0; this.toldDrown = false; } }
  }
  // the cars' own business, whoever's about: fires, falling lamps, panels
  shared(dt) {
    if (this.hud) this.murk();
    this.crashClock=(this.crashClock||0)+dt;
    this.burn(dt); this.fall(dt); this.geyser(dt); this.boomFx(dt);
    if (this.damage) this.damage.update(dt, this.camera ? this.camera.position : null);
    for (const c of this.all()) if (c.panels) advancePanels(c,dt,key=>{
      if (Math.hypot(this.player.pos.x-c.x,this.player.pos.z-c.z)<12)
        (key==="trunk" && this.sfx.trunk ? this.sfx.trunk : this.sfx.door)?.call(this.sfx);
    });
    for (const c of this.cars) if (c.obb && !c.obb.car) c.obb.car = c;
    if (this.traffic) for (const c of this.traffic.cars) if (c.obb && !c.obb.car) c.obb.car = c;
  }
  // one person's go: at the wheel, at a door, or on foot
  turn(dt, input) {
    let used = false;
    // knocked down (or worse) halfway into a car: let go of it
    if (this.act && this.life && this.life.down) {
      const a = this.act, c = a.c; this.act = null;
      if (a.victim && a.victim.pd) { const d = this.drivers.find((x) => x.pd === a.victim.pd); if (d) d.busy = false; }
      if (c) this.letGo(c);
    }
    if (this.act) { used = true; this.stepAct(dt); }
    else if (this.me.ride) used = this.riding(dt, input);
    else if (this.car) used = this.drive(dt, input);
    else used = this.onFoot(dt, input);
    return used;
  }
  after(dt) {
    this.tracks.update(this.car,this.driverEnv,dt,this.fleet.veryLow);
    if (this.car && !this.act) this.sitIn(dt);
    else if (this.me.ride && !this.act) this.rideIn(dt);
  }
  // drawn last thing before the frame, once every system has moved its cars
  draw(dt) {
    if (this.peds && !this.peopled && !online()) this.castRiders();   // indoors at the start, before the cars have moved
    for (const c of this.all()) { c.riders = c.occ && !c.occ.player && !c.occ.pd && !c.occ.dead ? this.crewOf(c) : null; if (!online() || c.by === this.me) c.lightsOn = !c.wreck && !c.charred && (!!c.by || ((c.ai || c.cop) && !c.hidden) || !!(c.occ && !c.occ.dead)); }
    this.fleet.player = this.car;
    this.fleet.render(this.all(), this.camera, dt);
  }
  // on foot: is a door handle within reach? show the E over it
  onFoot(dt, input) {
    const p = this.player.pos;
    let target = null;
    for (const c of this.about(p)) {
      if (c.wreck || c.hidden || !c.m || Math.abs(c.x-p.x)>5 || Math.abs(c.z-p.z)>5) continue;
      if (Math.abs(c.speed||0)>3.5 || (c.cop && c.ai) || c.occ?.leaving) continue;
      if (Math.abs(c.flip||0)>1.1 || this.npcActs.some(n=>n.a?.c===c) || (c.by && c.by.passive) || this.crew.some(h=>h.act?.c===c) || this.others.some(h=>h.act?.c===c)) continue;
      target = nearestPanel(c,p,target?.distance ?? 2.3) || target;
    }
    this.near = target?.c || null;
    if (!target || this.life?.down || this.player.aimYaw!=null || this.reach) {
      this.showPrompt(null);
      return false;
    }
    const {c,key,label} = target, driver = key==="door", open = !!c.panels?.[key]?.open;
    const parked = !c.occ && !c.ai && Math.hypot(c.vx||0,c.vz||0)<.6;
    // somebody's at the wheel and it's their passenger door: ride along
    if (c.by && !driver && this.seatFree(c)) { this.showPrompt(target,"Ride"); if (input.hit("KeyE")) { this.showPrompt(null); this.board(c); return true; } return false; }
    if (driver && input.hit("KeyE")) { this.enter(c); return true; }
    const action = (open?"Close ":"Open ")+label;
    const toggle = this.prompt?.ownerDocument?.documentElement.classList.contains("lt-pad") ? "D-pad left" : "V";
    this.showPrompt(target,driver ? "Enter"+(parked?"   ·   "+toggle+"  "+action:"") : action);
    if (!parked || !input.hit(driver?"KeyV":"KeyE")) return false;
    this.showPrompt(null);
    this.reach = {target,open:!open,t:0};
    return true;
  }
  // Reach for the latch before moving the panel. Abort if the car rolls away.
  panelPose(dt) {
    const a=this.reach;
    if (!a) return;
    const {target:q,open}=a, {c,key}=q, p=this.player;
    if (c.hidden || c.wreck || this.life?.down || this.car || this.act ||
        Math.hypot(p.pos.x-q.x,p.pos.z-q.z)>2.4 || Math.hypot(c.vx,c.vz)>1) {
      this.reach=null; return;
    }
    a.t+=dt;
    if (!a.started && a.t>=.19) {
      a.started=true;
      setPanel(c,key,open);
      if (open) this.sfx.door?.();
    }
    if (a.t>=.58) { this.reach=null; return; }
    const b=this.you?.body;
    if (!b?.ok) return;
    const angle=Math.atan2(q.x-p.pos.x,q.z-p.pos.z)-p.yaw;
    p.yaw+=Math.atan2(Math.sin(angle),Math.cos(angle))*Math.min(dt*16,1);
    p.model.rotation.y=p.yaw;
    p.model.updateMatrixWorld(true);
    const weight=Math.min(1,a.t/.18,(.58-a.t)/.25);
    const hand=new THREE.Vector3(q.x,q.y,q.z);
    if (key==="hood" || key==="trunk") {
      const panel=c.detail?.panels[key];
      if (panel) {
        const {pivot,angle}=panel.spec;
        hand.set(0,q.y-(c.y||0),(key==="hood"?1:-1)*c.m.L/2).sub(pivot);
        hand.applyAxisAngle(_xAxis,angle*(c.panels?.[key]?.value||0)).add(pivot);
        hand.applyMatrix4(this.fleet.matrix(c,_m));
      }
    } else {
      const side=key.endsWith("2")?-1:1, front=key.startsWith("door");
      const hingeZ=front?c.m.cab.zf-.02:c.m.cab.zB;
      const hinge=_u.set(side*c.m.W/2,0,hingeZ).applyAxisAngle(_yAxis,c.a);
      hinge.x+=c.x; hinge.z+=c.z;
      hand.sub(hinge).applyAxisAngle(_yAxis,-side*(front?1.15:1.09)*(c.panels?.[key]?.value||0)).add(hinge);
    }
    b.lean(Math.max(-.1,Math.min(.36,p.pos.y+1.25-hand.y))*weight);
    b.arm("R",hand,b.armPole("R",.6),weight);
    b.grip("R",weight);
  }
  // the driver's door handle, in the world
  door(c) { const k = this.seats.keys(c), sn = Math.sin(c.a), cs = Math.cos(c.a), lx = k.hw + 0.05, lz = k.zD + 0.18; return { x: c.x + lx * cs + lz * sn, y: (c.y || 0) + k.belt - 0.1, z: c.z - lx * sn + lz * cs, lx: cs, lz: -sn }; }
  showPrompt(at, label="") {
    const el = this.prompt; if (!el) return;
    if (!at) { if (this.pOn) { el.classList.remove("on"); this.pOn = false; } return; }
    if (label!==this.promptLabel) {
      this.promptLabel=label;
      if (!this.panelLabel) {
        this.panelLabel=document.createElement("span");
        this.panelLabel.className="carry-label";
        el.appendChild(this.panelLabel);
      }
      this.panelLabel.textContent=label;
    }
    _p.set(at.x, at.y + 0.35, at.z).project(this.camera);
    if (_p.z > 1) { el.classList.remove("on"); this.pOn = false; return; }
    el.style.transform = `translate(${((_p.x + 1) / 2 * innerWidth).toFixed(0)}px, ${((1 - _p.y) / 2 * innerHeight).toFixed(0)}px)`;
    if (!this.pOn) { el.classList.add("on"); this.pOn = true; if (this.on) this.on("near-car"); }
  }
  // in: walk up and get in (or pull whoever's driving out first)
  enter(c) {
    this.reach=null;
    if (c.by) this.haul(c);
    if (c.panels) delete c.panels.door;
    if (!this.you) return this.seated(c);
    const occupied = c.occ && !c.occ.player && !c.occ.dead;
    if (this.traffic && c.ai) this.traffic.take(c);
    c.held = true; c.speed = 0; this.dyn.delete(c); c.vx = c.vz = c.om = 0;
    if (c.obb) { this.world.grid.remove(c.obb); c.obb = null; }
    if (c.slot) { c.slot.car = null; c.slot = null; }
    if (c.park && c.park.slot && c.park.slot.car === c) { c.park.slot.car = null; c.park = null; }
    this.showPrompt(null);
    const sfx = (k) => { if (k === "open" && this.sfx.door) this.sfx.door(); if (k === "close" && this.sfx.door) this.sfx.door(); };
    let victim = null;
    if (occupied) { const d = this.realDriver(c, true); if (d) victim = { w: d.w, pd: d.pd }; }
    // a dead driver: hauled out the same way, just limp
    if (c.occ && c.occ.dead && c.occ.pd) victim = { w: this.drivers.find((d) => d.pd === c.occ.pd)?.w, pd: c.occ.pd, dead: true };
    this.act = this.begin(victim || (online() && occupied) ? "jack" : "enter", this.you, c, { victim, onSfx: sfx, onThrow: (a) => this.throwOut(a), onDone: () => this.seated(c) });
    if (victim && victim.pd && this.peds) { victim.pd.anger = 3.2; if (this.peds.say) this.peds.say(victim.pd, "jacked"); }
    if (this.rig) { this.rig.yaw = c.a + Math.PI * 0.75; }
  }
  // another player at the wheel: pulled out onto the road (they keep their feet if they're quick about it)
  haul(c) {
    const by = c.by, from = this.me;
    this.as(by, () => {
      this.exit(true); this.dyn.delete(c); c.vx = c.vz = c.om = 0; c.coast = false;
      const sn = Math.sin(c.a), cs = Math.cos(c.a);
      if (this.life) this.life.fling({ point: this.player.pos.clone().setY(this.player.pos.y + 1), dir: new THREE.Vector3(cs * .8 - sn * .4, .3, -sn * .8 - cs * .4).normalize(), force: 4.5 }, 1.4);
    });
    if (this.onJacked) this.onJacked(by, from, c);
  }
  // somebody getting in, out, dragged out: the same animation for everyone watching (moves: the cue below)
  begin(kind, w, c, o = {}) { this.moves(kind, this.whoIs(w), c, { side: o.side || 1, rate: o.rate || 1, seat: o.seat || 0, victim: o.victim ? this.whoIs(o.victim.w) : null }); return this.seats.start(kind, w, c, o); }
  whoIs(w) { if (!w) return null; const h = this.crew.find((q) => q.you === w); if (h) return h.owner || null; return (this.peds && this.peds.peds.find((pd) => pd.h.group === w.g)) || null; }
  moves(...a) { if (cues.replaying && this.onMoves) this.onMoves(...a); }   // (a client plays it on the figures it has: game/online.js)
  /* ---- riding along ---- */
  seatsOf(c) { return c.m.doors === 4 ? 3 : 1; }
  riders(c) { return this.crew.concat(this.others).filter((h) => h.ride && h.ride.c === c); }
  seatFree(c) { const used = this.riders(c).map((h) => h.ride.seat); for (let i = 0; i < this.seatsOf(c); i++) if (!used.includes(i)) return i + 1; return 0; }
  board(c) {
    const seat = this.seatFree(c) - 1; if (seat < 0 || !this.you) return false;
    if (this.rig) this.rig.yaw = c.a + Math.PI * 1.25;
    this.act = this.begin("enter", this.you, c, { side: -1, rate: 1.3, seat, onSfx: () => this.sfx.door?.(), onDone: () => { this.act = null; this.me.ride = { c, seat }; if (this.rig) this.rig.yaw = c.a + Math.PI; } });
    return true;
  }
  // in someone else's car: look about, shoot from the window, {E} to get out
  riding(dt, input) {
    const c = this.me.ride.c;
    if (c.wreck || c.hidden || (this.life && this.life.down)) { this.alight(true); return false; }
    if (!input.hit("KeyE")) return true;
    if (Math.hypot(c.vx || 0, c.vz || 0) > 3.2) { this.alight(true); this.launch(c); } else this.alight(false);
    return true;
  }
  rideIn(dt) {
    const { c, seat } = this.me.ride, P = this.player;
    P.pos.set(c.x, c.y || 0, c.z); P.speed = Math.abs(c.speed || 0); P.yaw = c.a; P.vel.set(c.vx || 0, 0, c.vz || 0);
    if (this.you) this.seats.sit(this.you, c, seat, { dt });
  }
  alight(thrown) {
    const r = this.me.ride; this.me.ride = null; if (!r) return; const c = r.c;
    if (thrown || !this.you) {
      const k = this.seats.keys(c), at = this.seats.ground(c, -(k.hw + .7), r.seat ? k.sz - .9 : k.sz), P = this.player;
      P.pos.copy(at); P.vel.set(c.vx || 0, 0, c.vz || 0); if (P.model) { P.model.position.copy(P.pos); P.model.rotation.set(0, c.a, 0); if (this.you && this.you.body.ok) this.you.body.reset(); P.model.updateMatrixWorld(true); }
      return;
    }
    this.act = this.begin("exit", this.you, c, { side: -1, rate: 1.2, onSfx: () => this.sfx.door?.(), onDone: () => this.outside(c, true) });
  }
  // the carjacked driver lands on the road: a ragdoll that gets up angry (or scared)
  throwOut(a) {
    const v = a.victim; if (!v || !v.pd) return;
    const c = a.c, pd = v.pd, sn = Math.sin(c.a), cs = Math.cos(c.a), ox = cs, oz = -sn, bx = -sn, bz = -cs;
    this.releaseDriver(pd);
    if (c.occ) c.occ = null;
    pd.vx = ox * 1.7 + bx * 2.1; pd.vz = oz * 1.7 + bz * 2.1;
    const g = pd.h.group.position;
    if (this.peds) {
      const hit = { point: new THREE.Vector3(g.x, g.y + 1.2, g.z), dir: new THREE.Vector3(ox * 0.6 + bx * 0.8, 0.35, oz * 0.6 + bz * 0.8).normalize(), force: 4.5 };
      pd.dead = false; this.peds.toStreet(pd, g.x, g.z, { scared: Math.random() < 0.6 });
      if (v.dead) this.peds.damage(pd, Object.assign({ damage: 9999, from: { x: c.x, z: c.z } }, hit)); else this.peds.knock(pd, hit);
      if (pd.rag) { pd.rag.skip = c; pd.rag.skipT = 0.6; }
      if (this.sfx.grunt) this.sfx.grunt(pd.voice, 0);
      this.peds.alarm(c.x, c.z, 25, true, "fight");
    }
  }
  seated(c) {
    this.driverEnv=new DriverSurface();
    this.act = null; this.leaving = false; this.car = c; c.held = false; c.door = 0; c.occ = { player: true };
    if (this.hud && this.hud.tip && !c.m.livery) this.hud.tip(carName(c.m), 1600);   // the badge on the wheel
    c.coast = false; c.ctl = null; this.dyn.delete(c);
    if (this.player.model) this.player.model.visible = true;
    this.engine = this.sfx.engine && !c.stalled ? this.sfx.engine() : null;
    this.skid = this.sfx.skid ? this.sfx.skid() : null;
    if (this.rig) { this.rig.yaw = c.a + Math.PI; this.rig.pitch = 0.22; }
    if (this.on) this.on("in-car");
    if (c.m.livery==="police" || c.m.livery==="swat")
      this.hud?.tipOnce?.("siren", "{J} toggles the lights and siren. Traffic will give you room.");
  }
  // out: thrown (dying, or the car blowing up) puts you beside it at once; otherwise the animation
  exit(thrown) {
    this.leaving = false;
    const c = this.car; if (!c) return;
    if (this.engine) { this.engine.stop(); this.engine = null; } if (this.skid) { this.skid.stop(); this.skid = null; }
    this.stopSignals(c);
    this.car = null; c.occ = null; this.ctl.thr = this.ctl.brk = 0;
    if (thrown) {
      const d = this.door(c), P = this.player, x = d.x + d.lx * 0.6, z = d.z + d.lz * 0.6;
      P.pos.set(x, this.world.heightAt(x, z), z); P.vel.set(c.vx || 0, 0, c.vz || 0); this.lastCar = c;
      // standing beside it (whatever happens to the body next starts from there)
      if (this.you && this.you.body.ok) { const m = this.player.model; m.position.copy(P.pos); m.rotation.set(0, c.a + Math.PI / 2, 0); for (const k in this.player.act) this.player.act[k].setEffectiveWeight(k === "idle" ? 1 : 0); this.player.mixer.update(0); this.you.body.reset(); m.updateMatrixWorld(true); }
      this.wake(c); c.coast = true;
      return;
    }
    this.act = this.begin("exit", this.you, c, { onSfx: (k) => { if (this.sfx.door) this.sfx.door(); void k; }, onDone: () => this.outside(c) });
  }
  outside(c, rider = false) {
    this.act = null; const P = this.player, g = this.player.model.position;
    P.pos.set(g.x, this.world.heightAt(g.x, g.z), g.z); P.yaw = this.player.model.rotation.y; P.vel.set(0, 0, 0); P.speed = 0;
    if (this.player.model) this.player.model.rotation.set(0, P.yaw, 0);
    if (rider) return;   // it's not theirs to park
    c.door = 0;
    if (c.inWater) { this.wake(c); return; }   // still going down: the water keeps working on it
    c.speed = 0; c.vx = c.vz = c.om = 0;
    // a car left standing: solid again
    if (!c.obb) { c.obb = this.world.grid.obb(c.x, c.z, c.S.hw, c.S.hl, -c.a, (c.y || 0) + c.m.cab.roof); c.obb.car = c; }
  }
  // out of a moving car: the door flung open and a dive, the car carrying on
  bail() {
    this.leaving = false;
    const c = this.car; if (!c || !this.you) return this.exit(true);
    if (this.engine) { this.engine.stop(); this.engine = null; } if (this.skid) { this.skid.stop(); this.skid = null; }
    this.stopSignals(c);
    this.car = null; c.occ = null; this.ctl = { thr: 0, brk: 0, steer: 0, hand: false, rev: false };
    this.loose(c); c.restT = 0; c.dynT = 0; c.coast = true;
    this.act = this.begin("bail", this.you, c, { onSfx: () => this.sfx.door && this.sfx.door(), onLaunch: () => this.launch(c) });
  }
  eject(c,speed) {
    const P=this.player;
    if (!this.life || !P.model || !this.you?.body?.ok) return;
    const d=this.fleet.detail(c), windshield=d.panes[0];
    if (windshield.ok) { d.smash(d.glass,windshield); this.sfx.glass?.(1); }
    const point = new THREE.Vector3(...windshield.c).applyMatrix4(this.fleet.matrix(c,_m));
    const dir=new THREE.Vector3(Math.sin(c.a),.39,Math.cos(c.a)).normalize();
    this.fx?.sparks(point,24,dir,5,0xc5edff,.55);
    // Seed the ragdoll from the seated animation and carry momentum through the aperture.
    this.sitIn(0);
    P.vel.set(dir.x*speed,0,dir.z*speed);
    this.life.fling({point,dir,force:7},3.5);
    const rag=this.life.rag;
    if (!rag) return;
    // Lift the hips over the dashboard before the forward tumble.
    const lift = new THREE.Vector3(0,Math.min(5.4,3.2+speed*.12),0);
    for (let i=0;i<rag.p.length;i++) rag.kick(i,lift);
    rag.skip=c; rag.skipT=.65; rag.spin(speed*.36);
    this.engine?.stop(); this.skid?.stop(); this.engine=this.skid=null;
    this.stopSignals(c);
    this.car=null; this.lastCar=c; this.leaving=false; c.occ=null;
    this.ctl={thr:0,brk:0,steer:0,hand:false,rev:false};
    this.loose(c); c.restT=c.dynT=0; c.coast=true;
    P.speed=0;
  }
  launch(c) {
    this.act = null; const P = this.player, sn = Math.sin(c.a), cs = Math.cos(c.a), ox = cs, oz = -sn;
    const g = this.player.model.position; P.pos.set(g.x, g.y, g.z);
    P.vel.set(c.vx + ox * 3.2, 0, c.vz + oz * 3.2);
    this.lastCar = c;
    if (this.life) {
      this.life.fling({ point: P.pos.clone().setY(P.pos.y + 0.9), dir: new THREE.Vector3(ox * 0.7 + sn * 0.2, 0.55, oz * 0.7 + cs * 0.2).normalize(), force: 5.5 }, 2.4 + Math.min(1.5, Math.hypot(c.vx, c.vz) * 0.05));
      if (this.life.rag) { this.life.rag.skip = c; this.life.rag.skipT = 0.7; this.life.rag.spin(Math.hypot(c.vx, c.vz)); }
      const sp = Math.hypot(c.vx, c.vz); if (sp > 14) this.life.damage((sp - 14) * 2, { force: 0, cause: "bail" });
    }
    if (this.sfx.grunt) this.sfx.grunt({ female: true, pitch: 1 }, 0);
  }
  stepAct(dt) {
    const a = this.act; this.showPrompt(null);
    this.seats.step(a, dt);
    const g = this.player.model ? this.player.model.position : null;
    if (g && this.act === a) { this.player.pos.set(g.x, Math.max(this.world.heightAt(g.x, g.z), g.y - 0.0), g.z); this.player.speed = 0; this.player.vel.set(0, 0, 0); }
    // a car stopped to be got into stays stopped
    if (a.c && a.c !== this.car && a.kind !== "bail") { if (!a.c.by) { a.c.vx = a.c.vz = a.c.om = 0; a.c.speed = 0; } }
    if (a.kind === "bail" && this.dyn.has(a.c)) { /* the car carries on under its own physics */ }
  }
  stopSignals(c) {
    this.driverSiren?.stop();
    this.driverSiren = null;
    c.siren = false;
    this.hornDelay = 0;
  }
  signals(c,input,dt) {
    this.hornDelay = Math.max(0,(this.hornDelay || 0)-dt);
    if (c.wreck || c.flood) { this.stopSignals(c); return; }
    if (input.hit("KeyH") && !this.hornDelay) {
      this.hornDelay = .38;
      this.sfx.horn?.(0, c.m.phys?.mass);
      this.peds?.horn?.(c);
    }
    if ((c.m.livery==="police" || c.m.livery==="swat") && input.hit("KeyJ")) {
      if (c.siren) this.stopSignals(c);
      else {
        c.siren = true;
        this.driverSiren = this.sfx.siren?.();
      }
      this.hud?.tip?.(c.siren ? "Siren on" : "Siren off", 900);
    }
    this.driverSiren?.set(6,true);
  }
  // you at the wheel
  drive(dt, input) {
    const c = this.car, u = fwdSpeed(c), sp = Math.hypot(c.vx || 0, c.vz || 0);   // sp: a car sliding sideways is still moving
    if (input.hit("KeyE")) { if (this.leaving) this.leaving = false; else if (sp > 3.2) { this.bail(); return true; } else this.leaving = true; }   // E again cancels
    this.signals(c,input,dt);
    // keys are all-or-nothing; a controller's triggers squeeze (R2 throttle, L2 brake / reverse), its stick steers
    const pad = input.pad && input.pad.on ? input.pad : null, ctl = this.ctl;
    const aW = Math.max(input.down("KeyW", "ArrowUp") ? 1 : 0, pad ? pedal(pad.r2) : 0), aS = Math.max(input.down("KeyS", "ArrowDown") ? 1 : 0, pad ? brakePedal(pad.l2) : 0);
    const W = aW > 0.04, S = aS > 0.04;
    // throttle and brakes; S at a stop is reverse, W while reversing brakes
    // the throttle is a key, but the foot isn't: it squeezes in over a fifth of a second and comes off quicker
    // (the brake pedal's pressure builds in the physics)
    let thr = 0;
    if (this.leaving) { thr = 0; ctl.brk = 1; ctl.rev = false; if ((sp < 0.6 && !(c.airT > 0)) || (c.inWater && sp < 2.5)) { this.leaving = false; this.exit(); return true; } }   // in the water: the door opens as soon as it's slowed
    else if (c.gear < 0) { ctl.rev = S || u < -0.5; thr = S ? aS : 0; ctl.brk = W ? aW : 0; if (W && u > -0.6) { ctl.rev = false; thr = aW; ctl.brk = 0; } }
    else { thr = W ? aW : 0; ctl.brk = S && u > 0.8 ? aS : 0; ctl.rev = S && u <= 0.8; if (ctl.rev) { thr = aS; ctl.brk = 0; } }
    // both pedals at a crawl: a burnout (carphys.js step); let go of the brake to launch
    ctl.burn = !this.leaving && W && S && u > -1.2 && u < 6 && !(c.airT > 0);
    if (ctl.burn) { thr = aW; ctl.brk = aS; ctl.rev = false; }
    ctl.thr = thr > ctl.thr ? Math.min(thr, ctl.thr + dt * 5) : Math.max(thr, ctl.thr - dt * 9);
    if (ctl.thr < 0.02 && !thr) ctl.thr = 0;
    ctl.hand = input.down("Space"); c.brake = ctl.brk > 0.05 || (ctl.hand && Math.abs(u) > 1);
    // steering: tight lock at low speed, smoothly tapering as speed builds so turn radius varies with speed
    let want = (input.down("KeyA", "ArrowLeft") ? 1 : 0) - (input.down("KeyD", "ArrowRight") ? 1 : 0);
    if (pad && Math.abs(pad.lx) > 0.01) want = -Math.sign(pad.lx) * Math.pow(Math.abs(pad.lx), 1.35);   // a little finer round the centre
    ctl.want = want;
    const v = Math.abs(u), maxLock = 0.78;
    const lock = maxLock / (1 + v * 0.062 + v * v * 0.0030);
    const beta = Math.abs(u) > 4 ? Math.atan2(c.vx * Math.cos(c.a) - c.vz * Math.sin(c.a), Math.abs(u)) : 0;
    // sideways in a drift the hands catch it: more opposite lock the further the tail is out
    const dr = c.drift || 0, cs = want === 0 ? 0.55 + 0.25 * dr : 0.25 + 0.45 * dr;
    const csTerm = beta * cs * Math.sign(u || 1);
    const aligned = want * csTerm > 0 ? Math.max(0.15, 1 - Math.abs(want) * 0.85) : 1;
    const target = Math.max(-maxLock, Math.min(maxLock, want * lock * (1 - 0.35 * dr) + csTerm * aligned));
    ctl.steer=steerToward(ctl.steer,target,v,dt);
    if (c.flats) ctl.steer += Math.sin(performance.now() / 160) * 0.04 * Math.min(1, Math.abs(u) / 8);
    if (c.camber) ctl.steer += (c.bent ? c.bent.reduce((x, y) => x + y, 0) : 0) * 0.15 * Math.min(1, Math.abs(u) / 6);
    // people in the way go down (and land on the bonnet)
    if (this.peds && Math.hypot(c.vx, c.vz) > 2) this.runDown(c, true);
    // the engine note: a stutter when it misfires, gone when it's dead
    if (this.engine) { if (c.stalled) { this.engine.stop(); this.engine = null; if (this.sfx.crash) this.sfx.crash(0.15); } else this.engine.set(Math.max(0, (c.rpm - 850) / 5650) * 0.9 * (c.miss > 0 ? 0.35 : 1), c.miss > 0 ? 0 : ctl.thr, sp, this.driverEnv.kind, this.env.wetness); }
    const patches=this.driverEnv?.kinds || PAVED;
    const wet=this.env?.wetness || 0;
    if (this.fx && sp>5 && !c.inWater && !c.airT && !c.flip) {
      c.sprayT=(c.sprayT||0)-dt;
      if(c.sprayT<=0) {
        c.sprayT=Math.max(this.fleet.veryLow ? .12 : .07,1.35/sp);
        const sn=Math.sin(c.a), cs=Math.cos(c.a), lz=c.m.axle[1];
        for(let i=2;i<4;i++){
          if (c.lifted & (1 << i)) continue;
          const sand=patches[i]==="sand";
          if(!sand && (wet<.24 || sp<8)) continue;
          const lx=c.S.wx[i];
          _p.set(c.x+lx*cs+lz*sn,(c.wy?.[i] ?? c.y)+.09,c.z-lx*sn+lz*cs);
          _v.set(lx*cs-c.vx*.13,sand?.8:.53,-lx*sn-c.vz*.13);
          if(sand) this.fx.puff(_p,_v,.95,.82,0xdeb77f,.3*(1-.75*wet));
          else this.fx.puff(_p,_v,.52,.57,0xb7c9d1,.22*wet);
        }
      }
    }
    if (this.skid || this.fx) {
      // Resolve each tyre separately so sliding on a shoulder doesn't
      // leave smoke on both sides or make a free wheel squeal.
      const dry=1-.8*wet, speedGain=Math.min(1,sp/6);
      let loudest=0;
      for(let i=0;i<4;i++){
        const sk=tyreScrub(c,i);
        if(!sk || patches[i]==="water") continue;
        const loose=patches[i]==="sand" || patches[i]==="grass";
        const strength=Math.min(1,sk*Math.max(speedGain,c.spin?.[i] || 0));
        loudest=Math.max(loudest,strength*(loose?.14:1));
        if(loose || strength<.3 || !this.fx || Math.random()>=dt*12*dry*strength) continue;
        const sn=Math.sin(c.a), cs=Math.cos(c.a), lx=c.S.wx[i], lz=c.m.axle[i>>1];
        _p.set(c.x+lx*cs+lz*sn,(c.wy?.[i] ?? c.y)+.2,c.z-lx*sn+lz*cs);
        _v.set(-c.vx*.08,.6,-c.vz*.08);
        this.fx.puff(_p,_v,1.1+strength*.6,1.4+strength,0xb8b4ac,dry*(.22+.12*strength));
      }
      this.skid?.set(loudest*dry);
    }
    return true;
  }
  // you ride along: the camera follows the car, the body sits in it
  sitIn(dt) {
    const c = this.car, P = this.player;
    P.pos.set(c.x, c.y || 0, c.z); P.speed = Math.abs(c.speed); P.yaw = c.a; P.vel.set(c.vx, 0, c.vz);
    if (this.you) this.seats.drive(this.you, c, { steer: this.ctl.steer, dt });
  }
  // anyone in front of a moving car c gets hit by it
  runDown(c, byPlayer) {
    const S = c.S, co = Math.cos(c.a), sn = Math.sin(c.a);
    if (this.peds.crush) this.peds.crush(c, byPlayer);   // anyone already on the ground goes under the tyres
    for (let i = 0; i < this.peds.peds.length; i++) {
      const pd = this.peds.peds[i]; if (pd.inCar || pd.carried || pd.stowedIn || !pd.h.group.visible) continue;
      // someone already in a ragdoll (stumbling, bracing, getting up, down, dead): the car meets their body, not where
      // they last stood. Only while the hips are above tyre height; lower down the tyres have them (peds.crush)
      const rag = pd.rag; if (!rag && (pd.dead || pd.down > 0)) continue;
      const g = rag ? rag.p[0] : pd.h.group.position, rx = g.x - c.x, rz = g.z - c.z, lx = rx * co - rz * sn, lz = rx * sn + rz * co;
      if (rag && g.y - (c.y || 0) < 0.42) continue;
      if (Math.abs(lx) > S.hw + 0.25 || Math.abs(lz) > S.hl + 0.25) continue;
      if (pd.hitBy === c && performance.now() / 1000 - (pd.hitT || 0) < 1.5) continue; pd.hitBy = c; pd.hitT = performance.now() / 1000;
      const vx = c.vx + c.om * rz, vz = c.vz - c.om * rx, v = Math.hypot(vx, vz); if (v < 2) continue;
      // struck at the knees: the legs go, the body folds onto the bonnet (rig.js lets them land on the car)
      const dir = new THREE.Vector3(vx / v, 0.25, vz / v).normalize();
      const at = rag ? new THREE.Vector3(g.x, Math.min(g.y, (c.y || 0) + 0.7), g.z) : new THREE.Vector3(g.x, g.y + 0.45, g.z);
      this.peds.damage(pd, { point: at, dir, damage: v * 9, from: { x: c.x, z: c.z }, force: Math.min(11, v * 0.75), byPlayer, car: c, speed: v, zone: rag ? "chest" : undefined });
      if (pd.rag) {
        // into LGE: Pulse: the body takes the car's push, and whatever it was doing (balance, rise) turns into a fall
        if (rag && !pd.dead) { pd.rag.impulse(at, dir, Math.min(11, v * 0.75), "pelvis"); if (Pulse.ctl(pd)) Pulse.drive(pd, { hard: v }); }
        pd.rag.carry(c);
      }
      c.vx *= 0.96; c.vz *= 0.96; if (this.sfx.impact) this.sfx.impact("flesh", 0, 0);
      this.peds.alarm(c.x, c.z, 35, true, "car");
      if (v > 5) this.hit(c, [g.x, g.z], [-vx / v, -vz / v], Math.min(v * 0.35, 5), null, (c.y || 0) + 0.7);
    }
  }

  /* ---- the people at the wheel ---- */
  // who's in a car nobody is being animated in: the same faces for as long as it's the same car and crew
  crewOf(c) {
    const kind = c.cop ? (c.swat ? "swat" : "police") : "driver", n = Math.max(1, Math.min(3, c.crew || 1)), R = this.fleet.riders;
    if (c._crew && c._crew.kind === kind && c._crew.occ === c.occ && c._crew.length === n && c._crew.of === R.length) return c._crew;
    let who = R.map((r, i) => i).filter((i) => R[i].kind === kind); if (!who.length && kind === "swat") who = R.map((r, i) => i).filter((i) => R[i].kind === "police");
    if (!who.length) return null;
    const crew = []; for (let k = 0; k < n; k++) crew.push(kind === "driver" && c.look !== undefined && k === 0 ? c.look : who[(c.face ??= this.faces++) + k] ?? who[(c.face + k) % who.length]);
    crew.kind = kind; crew.occ = c.occ; crew.of = R.length; return (c._crew = crew);
  }
  // each driver, and a couple of officers, as someone who can sit in any car: one a step, once they've loaded
  castRiders() {
    const pool = this.peds.drivers || [];
    if (!online() && !this.drivers.length && pool.length) this.drivers = pool.map((pd) => ({ pd, w: person(pd.h.group, pd.mixer, pd.act), car: null }));
    if (this.castSet) return;   // online the same people are in the cars on every screen (sim/cast.js)
    const cast = this.cast ||= new Set(), add = (pd, kind, key) => { cast.add(key); try { const m = seated(this.seats, person(pd.h.group, pd.mixer, pd.act), pd.h); if (m) return this.fleet.addRider(kind, m); } catch (e) { console.warn("Offshore: nobody to put in the cars", e); } };
    for (const d of this.drivers) if (!d.own && !d.car && !d.pd.out && !d.pd.dead && !cast.has(d.pd)) { d.pd.rider = add(d.pd, "driver", d.pd); return; }
    const cops = this.peds.cops.filter((q) => !q.active && !q.dead && !q.rag && !cast.has(q));
    if (cops.length && this.fleet.riders.filter((r) => r.kind === "police").length < 2) return void add(cops[0], "police", cops[0]);
    if (cops.length && !cast.has("swat")) { const q = cops[0], was = q.swat; this.peds.setSwat(q, true); add(q, "swat", "swat"); this.peds.setSwat(q, was); }
  }
  // real drivers go to the cars nearest the camera; everyone further off is a figure through the glass
  people(dt) {
    if (this.peds) this.castRiders();
    this.peopled = true;
    if (!online() && (this.assignT -= dt) <= 0) {
      this.assignT = 0.3;
      const want = [];
      for (const c of this.all()) { if (!c.occ || c.occ.player || c.hidden || c.occ.own) continue; const d = this.viewed(c); if (d < (c.occ.pd ? 44 : 36)) want.push([d, c]); }
      want.sort((a, b) => a[0] - b[0]);
      const keep = new Set(want.slice(0, this.drivers.length).map((x) => x[1]));
      for (const d of this.drivers) if (d.car && !d.own && (!keep.has(d.car) || d.car.occ == null || d.car.occ.pd !== d.pd)) if (!d.busy) this.unseat(d);
      for (const [, c] of want) { if (!keep.has(c) || c.occ.pd) continue; const free = (x) => !x.car && !x.busy && !x.pd.out && !x.own, d = this.drivers.find((x) => free(x) && x.pd.rider !== undefined && x.pd.rider === c._crew?.[0]) || this.drivers.find(free); if (!d) break; this.seat(d, c); }
      // someone from the crowd who drove off: back to the crowd once they're well away
      for (let i = this.drivers.length - 1; i >= 0; i--) { const d = this.drivers[i]; if (!d.own || d.busy) continue; const c = d.car; if (!c || c.hidden || !c.active || !c.occ || c.occ.pd !== d.pd || this.viewed(c) > 90) { if (c && c.occ && c.occ.pd === d.pd) { c.occ.pd = null; c.occ.own = false; } d.pd.inCar = null; if (this.peds) this.peds.hide(d.pd); this.drivers.splice(i, 1); } }
    }
    // pose them, at the wheel (or slumped over it)
    for (const d of this.drivers) {
      if (!d.car || d.busy) continue; const c = d.car;
      // Traffic can clear or reuse a seat between the 300 ms assignment passes.
      // Leave crowd-owned drivers for the existing release pass.
      if (!online() && c.occ?.pd !== d.pd) {
        if (!d.own) this.unseat(d);
        continue;
      }
      d.pd.h.group.visible = !c.hidden;
      if (c.hidden) continue;
      const near = this.viewed(c), me = this.whose(c);
      if (near > 60) continue;
      const react = c.held || (me.act && me.act.c === c) ? Math.min(1, (d.react = (d.react || 0) + dt * 3)) : (d.react = 0);
      const look = (c.held || near < 8) && me.player.model ? me.player.model.position.clone().add(_v.set(0, 1.5, 0)) : null;
      this.seats.drive(d.w, c, { steer: c.steer, dead: c.occ.dead, react, look, dt });
    }
    // other people's comings and goings
    for (let i = this.npcActs.length - 1; i >= 0; i--) { const n = this.npcActs[i]; if (n.a.cop && (n.a.cop.dead || n.a.cop.rag)) { n.a.cop.exiting = false; n.a.cop.boarding = false; this.npcActs.splice(i, 1); continue; } if (!this.seats.step(n.a, dt)) this.npcActs.splice(i, 1); }
  }
  seat(d, c) { d.car = c; if (d.pd.rider !== undefined) { c.look = d.pd.rider; c._crew = null; } c.occ.pd = d.pd; d.pd.inCar = c; d.pd.out = false; d.pd.dead = false; d.pd.rag = null; d.pd.h.group.visible = true; }
  unseat(d) { if (d.car && d.car.occ && d.car.occ.pd === d.pd) d.car.occ.pd = null; d.car = null; d.pd.inCar = null; if (!d.pd.out) d.pd.h.group.visible = false; }
  // a car's driver as a real person, right now (a carjack needs one)
  realDriver(c, force) {
    let d = this.drivers.find((x) => x.car === c); if (d) { d.busy = true; return d; }
    if (!force) return null;
    d = this.drivers.find((x) => !x.car && !x.busy && !x.pd.out && !x.own) || this.drivers.filter((x) => x.car && !x.busy && !x.pd.out && !x.own).sort((a, b) => Math.hypot(b.car.x - c.x, b.car.z - c.z) - Math.hypot(a.car.x - c.x, a.car.z - c.z))[0];
    if (!d) return null; if (d.car) this.unseat(d);
    this.seat(d, c); d.busy = true; return d;
  }
  releaseDriver(pd) { const d = this.drivers.find((x) => x.pd === pd); if (!d) return; if (d.car && d.car.occ && d.car.occ.pd === pd) d.car.occ.pd = null; d.car = null; d.busy = false; pd.inCar = null; pd.out = true; if (d.own) this.drivers.splice(this.drivers.indexOf(d), 1); }   // an own driver is back on the street, not a seat to clean up (that hid them)
  // a driver gets out (after a crash, or parked) and walks off; then: done(c)
  npcExit(c, scared, done) {
    const d = this.drivers.find((x) => x.car === c); if (!d || !c.occ) { if (c.occ && !c.occ.pd) c.occ = null; if (done) done(c); return; }
    c.occ.leaving = true; d.busy = true;
    const a = this.begin("exit", d.w, c, { onSfx: () => { const dist = Math.hypot(c.x - this.player.pos.x, c.z - this.player.pos.z); if (this.sfx.door && dist < 30) this.sfx.door(); },
      onDone: () => { const g = d.pd.h.group.position; this.releaseDriver(d.pd); c.occ = null; if (this.peds) this.peds.toStreet(d.pd, g.x, g.z, { scared }); if (done) done(c); } });
    this.npcActs.push({ a });
  }
  // a police officer out of a stopped car by their side's door, then done(); false if it can't be animated
  copOut(c, pd, side, done) {
    if (!c.m || c.hidden || !pd.h || !pd.mixer) return false;
    const w = person(pd.h.group, pd.mixer, pd.act); if (!w.body || !w.body.ok) return false;
    pd.h.group.visible = true; if (pd.gun) pd.gun.visible = false;
    const a = this.begin("exit", w, c, { side, rate: 1.35, onSfx: () => { if (this.sfx.door && Math.hypot(c.x - this.player.pos.x, c.z - this.player.pos.z) < 40) this.sfx.door(); },
      onDone: () => { pd.h.group.rotation.set(0, pd.h.group.rotation.y, 0); done(); } });
    a.cop = pd; this.npcActs.push({ a }); return true;
  }
  // the spot outside a car's door to walk up to (side 1 the driver's, -1 the passenger's)
  doorSpot(c, side = 1) { const k = this.seats.keys(c); return this.seats.ground(c, k.A.x * side, k.A.z); }
  // a police officer back into a stopped car by their side's door, then done()
  copIn(c, pd, side, done, rate = 1.3) {
    if (!c.m || c.hidden || !pd.h || !pd.mixer) return false;
    const w = person(pd.h.group, pd.mixer, pd.act); if (!w.body || !w.body.ok) return false;
    const a = this.begin("enter", w, c, { side, rate, onSfx: () => { if (this.sfx.door && Math.hypot(c.x - this.player.pos.x, c.z - this.player.pos.z) < 40) this.sfx.door(); }, onDone: () => done() });
    a.from = pd.h.group.position.clone(); a.yaw0 = pd.h.group.rotation.y; a.cop = pd; this.npcActs.push({ a }); return true;
  }
  // someone from the crowd walks to a parked car near you, gets in and drives off
  unpark() {
    if (this.crew.length > 1) this.me = this.crew[(Math.random() * this.crew.length) | 0];   // near a different player each time
    if (!this.peds || !this.traffic || this.car || this.npcActs.length > 1) return;
    const P = this.player.pos, cands = this.cars.filter((c) => c.slot && c.slot.e && !c.panels && !c.wreck && !c.hidden && c.health > 60 && c.obb && !c.occ && c !== this.lastCar && Math.hypot(c.x - P.x, c.z - P.z) > 18 && Math.hypot(c.x - P.x, c.z - P.z) < 70);
    if (!cands.length) return;
    const c = cands[(Math.random() * cands.length) | 0], k = this.seats.keys(c);
    const pd = this.peds.nearest(c.x, c.z, 22); if (!pd) return;
    const A = this.seats.ground(c, k.A.x, k.A.z);
    this.peds.goTo(pd, A.x, A.z, () => {
      if (!c.obb || c.occ || c.by) { this.peds.walkBack(pd); return; }
      c.occ = { pd, own: true }; pd.inCar = c;
      const w = person(pd.h.group, pd.mixer, pd.act);
      this.world.grid.remove(c.obb); c.obb = null;
      const a = this.begin("enter", w, c, { onSfx: () => { if (this.sfx.door && Math.hypot(c.x - this.player.pos.x, c.z - this.player.pos.z) < 30) this.sfx.door(); },
        onDone: () => {
          if (c.wreck || c.by) { pd.inCar = null; c.occ = null; this.peds.toStreet(pd, pd.h.group.position.x, pd.h.group.position.z, { scared: !!c.wreck }); return; }   // burnt out (or taken) while they walked up
          const t = this.traffic.adopt(c);
          if (!t) { pd.inCar = null; c.occ = null; this.peds.toStreet(pd, pd.h.group.position.x, pd.h.group.position.z, {}); c.obb = this.world.grid.obb(c.x, c.z, c.S.hw, c.S.hl, -c.a, (c.y || 0) + c.m.cab.roof); c.obb.car = c; return; }
          this.cars.splice(this.cars.indexOf(c), 1); if (c.slot) c.slot.car = null; c.hidden = true;   // the parked copy is gone: no ghost left sharing its damage
          if (c.detail) { t.detail = c.detail; t.detail.c = t; c.detail = null; }
          // the one who got in is the one driving it away
          t.occ = { pd, own: true }; pd.inCar = t; this.drivers.push({ pd, w, car: t, own: true });
        } });
      a.from = pd.h.group.position.clone(); a.yaw0 = pd.h.group.rotation.y;
      this.npcActs.push({ a });
    });
  }
  // a traffic car pulled into a slot: its driver gets out, and it's a parked car from now on
  parked(t, slot) {
    const c = { x: t.x, z: t.z, a: t.a, slot, obb: null };
    const finish = () => {
      this.init(c, t.m, t.paint); Object.assign(c, { y: t.y, health: t.health, gp: t.gp, gr: t.gr, wy: t.wy ? t.wy.slice() : null, parked: true, charred: t.charred, camber: t.camber, bent: t.bent, flats: t.flats, dmg: t.dmg || null });
      if (t.detail) { c.detail = t.detail; t.detail = null; c.detail.c = c; }
      c.obb = this.world.grid.obb(c.x, c.z, c.S.hw, c.S.hl, -c.a, (c.y || 0) + c.m.cab.roof); c.obb.car = c;
      slot.car = c; this.cars.push(c); this.traffic.release(t);
    };
    if (t.occ && t.occ.pd) this.npcExit(t, false, finish); else { t.occ = null; finish(); }
  }
}
// (one hero by default, made the first time they're asked for)
Object.defineProperty(Vehicles.prototype, "me", { configurable: true, get() { return this._me || (this._me = this.hero({})); }, set(h) { this._me = h; } });
Object.defineProperty(Vehicles.prototype, "crew", { configurable: true, get() { return this._crew || (this._crew = [this.me]); }, set(l) { this._crew = l; } });
/* a hero's own fields, read through whoever's turn it is; putting somebody in a car (this.car = c) marks it theirs */
for (const k of ["player", "rig", "camera", "hud", "prompt", "life", "on", "near", "act", "ctl", "reach", "leaving", "lastCar", "engine", "skid", "driverSiren", "hornDelay", "breath", "drownT", "underK", "toldDrown",
  "frontal", "crashLoss", "driverEnv", "pOn", "promptLabel", "panelLabel", "uwEl", "_uk", "you"])
  Object.defineProperty(Vehicles.prototype, k, { configurable: true, get() { return this.me[k]; }, set(v) { this.me[k] = v; } });
Object.defineProperty(Vehicles.prototype, "car", { configurable: true, get() { return this.me._car; }, set(c) { const h = this.me; if (h._car && h._car.by === h) h._car.by = null; h._car = c || null; if (c) c.by = h; } });
// what happens to a car happens to whoever has it: these run as its driver, or as whoever's nearest it
const HERO_WORK = ["hit", "shot", "burnOut", "explode", "killInside", "settle", "afterPhysics", "contact", "runDown", "npcExit", "copOut", "copIn"];
for (const k of HERO_WORK) {
  const fn = Vehicles.prototype[k];
  Vehicles.prototype[k] = function (c, ...a) {
    if (this.crew.length < 2) return fn.call(this, c, ...a);
    const was = this.me; this.me = this.whose(c); try { return fn.call(this, c, ...a); } finally { this.me = was; }
  };
}
