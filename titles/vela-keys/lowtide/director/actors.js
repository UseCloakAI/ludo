/* Director Mode actors: people and cars driven through the game's own systems.
   The host is the game's player character: it walks with the player controller, gets in with the
   game's seat animations and drives with the game's car physics, through a virtual controller.
   Gestures (waves, looks, pointing) are layered on the game's skeleton with the game's own IK (body.js),
   after the animation clips each frame. */
import * as THREE from "three";
import { Body } from "../game/body.js?v=dev";
import { speakMouth } from "../game/speechpose.js?v=dev";
import { MODEL, pickPaint } from "../game/carmodels.js?v=dev";
import { ride } from "../game/carphys.js?v=dev";

const ang = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q = new THREE.Quaternion();
export const at = (p) => (Array.isArray(p) ? { x: p[0], z: p[p.length - 1], y: p.length > 2 ? p[1] : undefined } : p);

// where a target is in the world: [x, z], [x, y, z], a Vector3, an actor, a car, or a function
export function where(target, film, out = new THREE.Vector3()) {
  if (!target) return null;
  if (typeof target === "function") return where(target(), film, out);
  if (target === "camera") return out.copy(film.rt.cam.position);
  if (target.isVector3) return out.copy(target);
  if (Array.isArray(target)) return target.length > 2 ? out.set(target[0], target[1], target[2]) : out.set(target[0], film.ground(target[0], target[1]) + 1.5, target[1]);
  if (typeof target.head === "function") return target.head(out);
  if (target.h && target.h.group) { const g = target.rag ? target.rag.p[0] : target.h.group.position; return out.set(g.x, g.y + (target.rag ? 0.3 : 1.5), g.z); }   // a person from the game's crowd
  if (target.car) return out.set(target.car.x, (target.car.y || 0) + 1, target.car.z);
  if (target.x !== undefined) return out.set(target.x, (target.y ?? film.ground(target.x, target.z)) + (target.y === undefined ? 1 : 0), target.z);
  return null;
}

/* ---------------- the host: the player character ---------------- */
export class Host {
  constructor(film, name = "Host") {
    this.film = film; this.name = name; this.kind = "character";
    const a = film.api;
    this.player = a.player; this.vehicles = a.vehicles; this.rig = a.rig;
    this.task = null; this.gest = []; this.look = null; this.lookW = 0; this.face = null;
    this.voice = { variant: "m3", pitch: 42, speed: 168 };
    this.window = false;
    film.rt.after.push((phase, dt) => { if (phase === "before") this.before(dt); });
    film.rt.hooks.push((dt) => this.pose(dt));
  }
  get body() { const m = this.player.model; return m && Body.of(m); }
  get pos() { return this.player.pos; }
  get car() { return this.vehicles.car; }
  head(out = new THREE.Vector3()) { const B = this.body; const p = B && B.ok ? B.pos("head") : null; return p ? out.copy(p).add(_v.set(0, 0.08, 0)) : out.copy(this.player.pos).add(_v.set(0, 1.62, 0)); }
  // put the host somewhere at once
  place(p, yaw) {
    const P = at(p), y = this.film.ground(P.x, P.z);
    this.player.pos.set(P.x, P.y ?? y, P.z); this.player.vel.set(0, 0, 0);
    if (yaw !== undefined) { this.player.yaw = yaw; this.rig.yaw = yaw + Math.PI; }
    if (this.player.model) { this.player.model.position.copy(this.player.pos); this.player.model.rotation.y = this.player.yaw; }
    return this;
  }
  /* ---- movement (the game's own player controller, through a virtual stick) ---- */
  walkTo(p, o = {}) { return this._go(p, Object.assign({ pace: 0.34 }, o)); }
  runTo(p, o = {}) { return this._go(p, Object.assign({ pace: 1 }, o)); }
  _go(p, o) { const P = at(p); return new Promise((done) => { this.task = { kind: "go", x: P.x, z: P.z, pace: o.pace, near: o.near ?? 0.45, done }; }); }
  stop() { this.task = null; const pad = this.film.rt.input.pad; pad.lx = pad.ly = pad.r2 = pad.l2 = 0; return this; }
  // turn on the spot to face a target or a heading
  turnTo(target) { this.face = target; return this; }
  before(dt) {
    const pad = this.film.rt.input.pad, T = this.task, P = this.player;
    if (!this.car) { pad.lx = pad.ly = 0; }
    if (T && T.kind === "go" && !this.car) {
      const dx = T.x - P.pos.x, dz = T.z - P.pos.z, d = Math.hypot(dx, dz);
      if (d < T.near) { this.task = null; T.done(); }
      else { const yaw = Math.atan2(-dx, -dz); this.rig.yaw = yaw; pad.ly = -Math.min(T.pace, 0.2 + d * 0.35) ; pad.lx = 0; }
    }
    if (T && T.kind === "drive" && this.car) T.step(dt);
    if (this.face && !this.car && !(T && T.kind === "go")) {
      let yaw = typeof this.face === "number" ? this.face : null;
      if (yaw === null) { const w = where(this.face, this.film, _v); if (w) yaw = Math.atan2(w.x - P.pos.x, w.z - P.pos.z); }
      if (yaw !== null) { P.yaw += ang(yaw - P.yaw) * Math.min(1, dt * 5); if (P.model) P.model.rotation.y = P.yaw; }
    }
  }
  /* ---- the car (the game's seat animations and drivetrain) ---- */
  enterVehicle(v) {
    const c = v.car || v, door = this.vehicles.door(c);
    this.task = null; this.face = null;
    if (Math.hypot(door.x - this.player.pos.x, door.z - this.player.pos.z) > 3) this.place([door.x + door.lx * 0.9, door.z + door.lz * 0.9], Math.atan2(-door.lx, -door.lz));
    this.vehicles.enter(c);
    return new Promise((done) => { const wait = () => (this.vehicles.car === c ? done() : this.film.once(wait)); this.film.once(wait); });
  }
  exitVehicle() { if (this.car) this.vehicles.exit(); return this; }
  // seat the host in a car straight away (no animation): for shots that open with them already in it
  sitIn(v) { const c = v.car || v; this.vehicles.enter(c); if (this.vehicles.act) { this.vehicles.act = null; this.vehicles.seated(c); } return this; }
  // follow a path of points through the city at a target speed (m/s); the car's real physics does the rest
  drive(path, o = {}) { return new Promise((done) => { this.task = new Autopilot(this, path, o, done); }); }
  driveTo(p, o = {}) { const route = this.film.route(this.car ? [this.car.x, this.car.z] : [this.pos.x, this.pos.z], p, this.car ? this.car.a : null); return this.drive(route, o); }
  // change the pace of the drive under way (m/s)
  setSpeed(v) { if (this.task && this.task.kind === "drive") this.task.speed = v; return this; }
  brake(hard = 1) { if (this.task && this.task.kind === "drive") this.task.brake = hard; return this; }
  /* ---- gestures, looks, speech (layered after the animation clips) ---- */
  wave(o = {}) { this.gest.push({ kind: "wave", t: 0, T: o.duration || 1.8, side: o.hand === "left" ? "L" : "R" }); return this; }
  waveFromWindow(o = {}) { this.window = true; this.gest.push({ kind: "window", t: 0, T: o.duration || 2.4 }); return this; }
  point(target, o = {}) { this.gest.push({ kind: "point", t: 0, T: o.duration || 1.6, target, side: o.hand === "left" ? "L" : "R" }); return this; }
  shrug(o = {}) { this.gest.push({ kind: "shrug", t: 0, T: o.duration || 1.1 }); return this; }
  lookAt(target, o = {}) { this.look = target; this.lookFor = o.duration || Infinity; return this; }
  lookAtCamera(o) { return this.lookAt("camera", o); }
  lookAway() { this.look = null; return this; }
  // a line of dialogue in the host's voice, with the mouth moving to it; pronunciation overrides what eSpeak reads
  say(line, o = {}) {
    const spec = typeof line === "string" ? { text: line } : line;
    return this.film.audio.speak(spec, Object.assign({}, this.voice, o.voice || {}), this);
  }
  mouth(pcm, rate) { speakMouth({ h: this.player.human, dead: false, incap: false, down: 0 }, pcm, rate, performance.now()); }
  pose(dt) {
    const B = this.body; if (!B || !B.ok) return;
    const now = this.film.time;
    // the head turns to whatever it's looking at, within a natural range
    const want = this.look && now < (this.lookUntil = this.lookUntil ?? Infinity) ? 1 : 0;
    this.lookW += (want - this.lookW) * Math.min(1, dt * 6);
    if (this.lookW > 0.01 && this.look) {
      const tgt = where(this.look, this.film, _v2);
      if (tgt) {
        const head = B.pos("head"), f = B.dirs().f;
        const d = _v3.copy(tgt).sub(head); const yaw = clamp(ang(Math.atan2(d.x, d.z) - Math.atan2(f.x, f.z)), -1.1, 1.1);
        const pitch = clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)), -0.5, 0.45);
        B.turn("neck01", _v.set(0, 1, 0), yaw * 0.35 * this.lookW); B.turn("head", _v.set(0, 1, 0), yaw * 0.55 * this.lookW);
        B.turn("head", _v.set(1, 0, 0), -pitch * 0.8 * this.lookW);
      }
    }
    for (const G of this.gest) G.t += dt;
    this.gest = this.gest.filter((G) => G.t < G.T);
    for (const G of this.gest) {
      const k = Math.sin(Math.PI * Math.min(1, G.t / G.T)) ** 0.6, { f, r } = B.dirs();
      if (G.kind === "wave") {
        const s = G.side === "R" ? 1 : -1, sh = B.pos("upperarm01_" + G.side);
        _v2.copy(sh).addScaledVector(f, 0.16).addScaledVector(r, s * (0.26 + Math.sin(G.t * 11) * 0.09)); _v2.y += 0.44;
        _v3.copy(r).multiplyScalar(s); _v3.y -= 1;
        B.arm(G.side, _v2, _v3, k);
        B.openHand?.(G.side, k);
      } else if (G.kind === "window" && this.car) {
        // the driver's left arm out of the open window, waving
        const sh = B.pos("upperarm01_L");
        _v2.copy(sh).addScaledVector(r, -0.55).addScaledVector(f, 0.12 + Math.sin(G.t * 10) * 0.08); _v2.y += 0.36;
        _v3.copy(r).multiplyScalar(-1); _v3.y -= 0.6;
        B.arm("L", _v2, _v3, k);
        B.openHand?.("L", k);
      } else if (G.kind === "point") {
        const tgt = where(G.target, this.film, _v3), sh = B.pos("upperarm01_" + G.side);
        if (tgt && sh) { _v2.copy(tgt).sub(sh).normalize().multiplyScalar(0.62).add(sh); B.arm(G.side, _v2, _v.copy(r).multiplyScalar(G.side === "R" ? 1 : -1).setY(-1), k); }
      } else if (G.kind === "shrug") {
        for (const side of ["L", "R"]) { const sh = B.pos("upperarm01_" + side), s = side === "R" ? 1 : -1; _v2.copy(sh).addScaledVector(r, s * 0.32).addScaledVector(f, 0.2); _v2.y -= 0.22; _v3.copy(r).multiplyScalar(s).setY(-1); B.arm(side, _v2, _v3, k); B.openHand?.(side, k); }
      }
    }
    // an open driver's window shows as no glass in that door
    const c = this.car;
    if (c && c.detail && c.detail.pivot) for (const o of c.detail.pivot.children) if (o.material === c.detail.glassMat || o.renderOrder === 3) o.visible = !this.window;
  }
}

/* ---------------- following a path in a car ---------------- */
class Autopilot {
  constructor(host, path, o, done) {
    this.kind = "drive"; this.host = host; this.done = done;
    this.pts = (path.pts || path).map(at); this.i = 0;
    this.speed = o.speed ?? 14; this.look = o.lookahead ?? 14; this.brake = 0; this.drift = o.drift || null; this.o = o;
  }
  step(dt) {
    const c = this.host.car, pad = this.host.film.rt.input.pad; if (!c) return;
    const sp = Math.hypot(c.vx || 0, c.vz || 0);
    // the point to aim at: the path a lookahead ahead of the nearest point
    while (this.i < this.pts.length - 1) {
      const a = this.pts[this.i], b = this.pts[this.i + 1];
      const tx = b.x - a.x, tz = b.z - a.z, L = Math.hypot(tx, tz) || 1, u = ((c.x - a.x) * tx + (c.z - a.z) * tz) / L;
      if (u > L - 0.5) this.i++; else break;
    }
    const end = this.pts[this.pts.length - 1], dEnd = Math.hypot(end.x - c.x, end.z - c.z);
    let need = this.look + sp * 0.55, k = this.i + 1, px = c.x, pz = c.z, aim = end;   // measured from the car, toward the next point ahead
    for (; k < this.pts.length; k++) { const p = this.pts[k], d = Math.hypot(p.x - px, p.z - pz); if (d >= need) { const f = need / d; aim = { x: px + (p.x - px) * f, z: pz + (p.z - pz) * f }; break; } need -= d; px = p.x; pz = p.z; }
    const want = Math.atan2(aim.x - c.x, aim.z - c.z), err = ang(want - c.a);
    // how fast to take what's coming: slower into tight corners
    let bend = 0; for (let j = this.i + 1; j < Math.min(this.pts.length - 1, this.i + 4); j++) { const a = this.pts[j - 1], b = this.pts[j], d2 = this.pts[j + 1]; bend = Math.max(bend, Math.abs(ang(Math.atan2(d2.x - b.x, d2.z - b.z) - Math.atan2(b.x - a.x, b.z - a.z)))); }
    let target = this.speed * (1 - 0.55 * clamp(bend / 1.4, 0, 1)); if (this.o.stopAtEnd !== false) target = Math.min(target, Math.max(2, dEnd * 0.9));
    if (this.brake) target = 0;
    // steer toward the aim point, gentler with speed, damped by how fast the car is already turning
    pad.lx = clamp(-err * 2 / (1 + sp * 0.06) + (c.om || 0) * 0.12, -1, 1);
    const u = (c.vx || 0) * Math.sin(c.a) + (c.vz || 0) * Math.cos(c.a);
    if (u < target - 0.5) { pad.r2 = clamp((target - u) * 0.5, 0.3, 1); pad.l2 = 0; }
    else if (u > target + 1.5) { pad.r2 = 0; pad.l2 = clamp((u - target) * 0.2, 0.1, 1); }
    else { pad.r2 = 0.12; pad.l2 = 0; }
    if (this.drift && this.host.film.time >= this.drift.at && this.host.film.time < this.drift.at + (this.drift.hold || 0.7)) this.host.film.rt.input.keys.add("Space");
    if ((this.o.stopAtEnd === false && this.i >= this.pts.length - 2 && dEnd < 4) || (dEnd < 2.5 && sp < 1.2) || (this.brake && sp < 0.4)) {
      if (this.brake) pad.r2 = pad.l2 = pad.lx = 0;
      else if (this.o.stopAtEnd !== false) { pad.r2 = 0; pad.l2 = dEnd < 2.5 ? 0.6 : 0; }
      this.host.task = null; this.done();
    }
  }
}

/* ---------------- props and cars placed by the director ---------------- */
export class Car {
  constructor(film, c) { this.film = film; this.car = c; this.kind = "vehicle"; }
  get x() { return this.car.x; } get z() { return this.car.z; } get a() { return this.car.a; }
  get speed() { return Math.hypot(this.car.vx || 0, this.car.vz || 0); }
  static spawn(film, model, o = {}) {
    const V = film.api.vehicles, m = MODEL[model] || MODEL.marlin, P = at(o.at || [film.api.player.pos.x + 4, film.api.player.pos.z]);
    const c = { x: P.x, z: P.z, a: o.yaw ?? o.heading ?? 0, slot: null, obb: null };
    V.init(c, m, o.paint ?? pickPaint(m, Math.random));
    c.y = film.ground(c.x, c.z); c.parked = true; ride(c, 1 / 60, film.api.world.heightAt);
    c.obb = film.api.world.grid.obb(c.x, c.z, c.S.hw, c.S.hl, -c.a, c.y + m.cab.roof); c.obb.car = c;
    c.director = true; V.cars.push(c);
    return new Car(film, c);
  }
  // free physics from here: a push at a speed and heading, then the car is on its own (crashes, rolls, slides)
  launch(o = {}) {
    const c = this.car, V = this.film.api.vehicles, h = o.heading ?? c.a, v = o.speed ?? 15;
    if (c.obb) { this.film.api.world.grid.remove(c.obb); c.obb = null; }
    c.parked = false; c.vx = Math.sin(h) * v; c.vz = Math.cos(h) * v; c.om = o.spin || 0; V.dyn.add(c);
    if (V.wake) V.wake(c);
    return this;
  }
  // head and tail lamps, and the light bar and siren of a police car; the game would switch a parked car's lamps off again
  // good as new, as Customs would do it: for a car that took knocks while nobody was filming. { bodyOnly } mends
  // what shows and leaves the way it drives alone
  repair(o = {}) {
    const c = this.car; if (o.bodyOnly) { this.film.api.vehicles.fleet.refit(c); return this; }
    c.health = 100; c.dmg = null; c.lastImpact = null; c.structure = null; c.miss = 0; c.stalled = false; c.pwr = 1; c.flats = false; c.bent = null; c.camber = null;
    this.film.api.vehicles.fleet.refit(c); return this;
  }
  lights(on = true) { this.lit = on; this.hold(); return this; }
  siren(on = true) { this.car.siren = on; this.bar = on; this.hold(); return this; }
  hold() { if (this.held) return; this.held = true; this.film.rt.after.push((p) => { if (p !== "after") return; if (this.lit !== undefined) this.car.lightsOn = this.lit && !this.car.wreck; if (this.bar !== undefined) this.car.siren = this.bar; }); }
}
