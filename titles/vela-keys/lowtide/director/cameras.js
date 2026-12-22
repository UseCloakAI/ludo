/* Director Mode cameras. Each rig works out a pose (position, aim, lens) for the film's clock; the film
   cuts or blends between them. None of them moves anything in the world: the same simulation can be
   filmed by any number of rigs, and the result of a crash never depends on where a camera was. */
import * as THREE from "three";
import { where } from "./actors.js?v=dev";

const ease = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));
const easeIO = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
export const EASE = { linear: (k) => Math.max(0, Math.min(1, k)), smooth: ease, inOut: easeIO, out: (k) => 1 - Math.pow(1 - Math.max(0, Math.min(1, k)), 3), in: (k) => Math.pow(Math.max(0, Math.min(1, k)), 3) };
// a full-frame lens: focal length in mm to vertical field of view
export const fovOf = (mm) => THREE.MathUtils.radToDeg(2 * Math.atan(12 / mm));
const V = (p) => (p && p.isVector3 ? p.clone() : Array.isArray(p) ? new THREE.Vector3(p[0], p[1], p[2]) : new THREE.Vector3(p.x, p.y, p.z));
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _m = new THREE.Matrix4();
// smooth, repeatable noise for hand-held movement (no random numbers: the same take every time)
const wob = (t, s) => Math.sin(t * 1.31 + s) * 0.55 + Math.sin(t * 2.17 + s * 2.3) * 0.3 + Math.sin(t * 4.73 + s * 0.7) * 0.15;

export class Rig {
  constructor(film, o = {}) {
    this.film = film; this.o = o; this.name = o.name || this.constructor.name.toLowerCase();
    this.fov = o.focal ? fovOf(o.focal) : o.fov || 40; this.roll = o.roll || 0;
    this.handheld = o.handheld || 0; this.dof = o.dof || null; this.grade = o.grade || null; this.shake = o.shake ?? 1;
    this.pos = new THREE.Vector3(); this.aim = new THREE.Vector3(0, 0, -1);
  }
  // fill this.pos, this.aim (and fov) for film time t; t0 is when the shot began (t can be a little before it)
  solve(t, t0) {}
  focusDistance() {
    if (!this.dof) return 0;
    if (typeof this.dof.focus === "number") return this.dof.focus;
    const p = where(this.dof.focus || this.o.look || this.o.target, this.film, _c);
    return p ? p.distanceTo(this.pos) : this.pos.distanceTo(this.aim);
  }
  // any rig can zoom: focalAt(s, t) in mm, or zoom: { from, to, dur }. It can roll (roll: radians, or roll(s)) and travel (travel(s, t): metres right, up and forward of where it would be)
  lens(t, t0) { const f = this.o.focalAt && this.o.focalAt(t - t0, t); if (f) return fovOf(f); const z = this.o.zoom; if (!z) return this.fov; const k = (z.ease ? EASE[z.ease] : ease)((t - t0 - (z.at || 0)) / (z.dur || 1)); return THREE.MathUtils.lerp(z.from ? (z.from > 10 ? z.from : fovOf(z.from)) : this.fov, z.to > 10 && z.mm !== true ? z.to : fovOf(z.to), k); }
}
const lookAt = (rig, o) => { const p = where(o.look ?? o.target, rig.film, _a); if (p) rig.aim.copy(p); };

// a fixed camera
export class Still extends Rig { solve() { this.pos.copy(V(this.o.at || this.o.pos)); lookAt(this, this.o); } }

// any move that can be worked out: at(s, t) and look(s, t) return a place for shot time s (film time t). near(target, [right, up, forward])
// from the film gives a place beside a car or a person, so a move can be written relative to it
export class Free extends Rig {
  solve(t, t0) {
    const s = t - t0, put = (f, v) => { const p = typeof f === "function" ? f(s, t) : f, q = Array.isArray(p) || (p && p.isVector3) ? V(p) : where(p, this.film, _a); if (q) v.copy(q); };
    put(this.o.at, this.pos); put(this.o.look ?? this.o.target, this.aim);
  }
}

// keyframes: dolly, crane, jib and spline moves. keys: [{ t, at, look, fov | focal }], times from the start of the shot
export class Path extends Rig {
  constructor(film, o) { super(film, o); this.keys = o.keys.map((k) => ({ t: k.t, at: V(k.at), look: k.look, fov: k.focal ? fovOf(k.focal) : k.fov })); this.curve = this.keys.length > 2 ? new THREE.CatmullRomCurve3(this.keys.map((k) => k.at), false, "centripetal") : null; }
  solve(t, t0) {
    const K = this.keys, s = t - t0, e = EASE[this.o.ease || "inOut"];
    const T0 = K[0].t, T1 = K[K.length - 1].t, k = e((s - T0) / Math.max(0.001, T1 - T0));
    // where on the path: time-mapped through the keys, smoothed over the whole move
    const g = T0 + k * (T1 - T0); let i = 0; while (i < K.length - 2 && g > K[i + 1].t) i++;
    const a = K[i], b = K[Math.min(K.length - 1, i + 1)], f = b.t > a.t ? (g - a.t) / (b.t - a.t) : 0;
    if (this.curve) this.pos.copy(this.curve.getPoint((i + f) / (K.length - 1))); else this.pos.copy(a.at).lerp(b.at, f);
    const la = where(a.look ?? this.o.look, this.film, _a), lb = where(b.look ?? this.o.look, this.film, _b);
    if (la && lb) this.aim.copy(la).lerp(lb, ease(f)); else if (la) this.aim.copy(la);
    const fa = a.fov ?? this.fov, fb = b.fov ?? fa; this.cfov = THREE.MathUtils.lerp(fa, fb, ease(f));
  }
  lens() { return this.cfov ?? this.fov; }
}

// follows a subject from a fixed offset (world or the subject's own frame), with lag
export class Follow extends Rig {
  solve(t, t0, dt) {
    const s = typeof this.o.target === "function" ? this.o.target() : this.o.target, p = where(s, this.film, _a); if (!p) return;
    const off = V(this.o.offset || [0, 2, -6]);
    const yaw = this.o.yaw ?? (s.car ? s.car.a : s.player ? s.player.yaw : s.h && s.h.group ? s.h.group.rotation.y : 0);
    if (this.o.local !== false) off.applyAxisAngle(_b.set(0, 1, 0), yaw);
    const want = _c.copy(p).add(off);
    if (!this.init || !dt) { this.pos.copy(want); this.init = true; } else this.pos.lerp(want, 1 - Math.exp(-dt * (this.o.stiffness || 4)));
    this.aim.copy(where(this.o.look || s, this.film, _b) || p);
    if (s !== this.last) { this.init = false; this.last = s; }
  }
}

// behind a car along where it's travelling: the pursuit camera
export class Chase extends Rig {
  solve(t, t0, dt) {
    const c = (this.o.target.car || this.o.target); const sp = Math.hypot(c.vx || 0, c.vz || 0);
    const head = sp > 2 ? Math.atan2(c.vx, c.vz) : c.a; this.h = this.h === undefined || !dt ? head : this.h + Math.atan2(Math.sin(head - this.h), Math.cos(head - this.h)) * (1 - Math.exp(-dt * (this.o.stiffness || 3)));
    const d = (this.o.dist || 8) + sp * (this.o.stretch ?? 0.08), side = this.o.side || 0, hgt = this.o.height || 2.4;
    this.pos.set(c.x - Math.sin(this.h) * d + Math.cos(this.h) * side, (c.y || 0) + hgt, c.z - Math.cos(this.h) * d - Math.sin(this.h) * side);
    this.aim.set(c.x + Math.sin(this.h) * 6, (c.y || 0) + (this.o.aimHeight ?? 1.1), c.z + Math.cos(this.h) * 6);
  }
}

// bolted to a car: bumper, hood, door, roof or inside the cabin. offset and look are in the car's frame (x right, y up, z forward)
export class Mount extends Rig {
  solve() {
    const c = this.o.target.car || this.o.target, f = this.film.api.vehicles.fleet;
    if (f && f.matrix) f.matrix(c, _m); else _m.makeRotationY(c.a).setPosition(c.x, c.y || 0, c.z);
    this.pos.copy(V(this.o.offset || [0, 1.2, 2.6])).applyMatrix4(_m);
    if (this.o.look && !Array.isArray(this.o.look)) lookAt(this, this.o); else this.aim.copy(V(this.o.look || [0, 1, 12])).applyMatrix4(_m);
  }
}

/* a move told in a car's own frame ([left, up, forward] of it, metres), through as many places as it needs: overtaking it, dropping
   down its side to a wheel, sweeping round a wreck. keys: [{ t, at, look, focal, roll }], look in the same frame (or a target for the
   whole shot). anchor: hold the frame where the car was at the start (the car then drives through the move). free: follow every twitch of its
   nose. A camera that ends inside the bodywork covers the lens: cut there */
const spline = (K, get, s) => {
  let i = 0; while (i < K.length - 2 && s > K[i + 1].t) i++;
  const a = K[i], b = K[Math.min(K.length - 1, i + 1)], h = b.t - a.t, u = h > 0 ? Math.max(0, Math.min(1, (s - a.t) / h)) : 0, A = get(a), B = get(b); if (A === undefined || B === undefined) return undefined;
  const p = K[i - 1], n = K[i + 2], P = p && get(p), N = n && get(n), one = (x, y, w, v) => {   // eased at both ends, unbroken through the middle
    const m0 = w === undefined ? 0 : (y - w) / (b.t - p.t), m1 = v === undefined ? 0 : (v - x) / (n.t - a.t), u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * x + (u3 - 2 * u2 + u) * h * m0 + (-2 * u3 + 3 * u2) * y + (u3 - u2) * h * m1; };
  return Array.isArray(A) ? A.map((x, j) => one(x, B[j], P?.[j], N?.[j])) : one(A, B, P, N);
};
export class Travel extends Rig {
  constructor(film, o) {
    super(film, o); this.keys = o.keys; const K = o.keys;
    if (K.some((k) => k.focal)) o.focalAt ||= (s) => spline(K, (k) => k.focal, s);
    if (K.some((k) => k.roll !== undefined)) o.roll = (s) => spline(K, (k) => k.roll ?? 0, s);
  }
  solve(t, t0, dt) {
    const c = this.o.target.car || this.o.target, s = t - t0, sp = Math.hypot(c.vx || 0, c.vz || 0);
    // the frame follows the way the car is going, not every twitch of its nose
    const head = this.o.free ? c.a : sp > 3 ? Math.atan2(c.vx, c.vz) : c.a; this.h = this.h === undefined || !dt ? head : this.h + Math.atan2(Math.sin(head - this.h), Math.cos(head - this.h)) * damp(this.o.stiff ?? 0.1, dt);
    if (this.o.anchor) this.base ||= null; if (!this.base || !this.o.anchor || t < t0) this.base = { x: c.x, y: c.y || 0, z: c.z, a: this.h };
    const F = this.base, sn = Math.sin(F.a), cs = Math.cos(F.a), put = (p, v) => v.set(F.x + p[0] * cs + p[2] * sn, F.y + p[1], F.z - p[0] * sn + p[2] * cs);
    put(spline(this.keys, (k) => k.at, s), this.pos);
    const L = spline(this.keys, (k) => k.look, s); if (L) put(L, this.aim); else lookAt(this, this.o);
  }
}
const preset = (keys) => class extends Travel { constructor(film, o) { const d = o.dur || 1.6; super(film, { ...o, keys: o.keys || keys(d, o.side || 1) }); } };
// starts at the back wheel and overtakes to look back past the nose
export const Overtake = preset((d, s) => [{ t: 0, at: [s * 2.6, 0.5, -3.4], look: [s * 0.6, 0.75, 0.6], focal: 24, roll: 0.05 * s }, { t: d * 0.55, at: [s * 2.9, 0.6, 0.8], look: [0, 0.75, 0.4], focal: 27, roll: 0 }, { t: d, at: [s * 2.1, 0.8, 5.2], look: [0, 0.8, 0], focal: 32, roll: -0.05 * s }]);
// a hand above the road beside a front wheel
export const Skim = preset((d, s) => [{ t: 0, at: [s * 1.75, 0.3, -2.6], look: [s * 0.95, 0.42, 1.6], focal: 22, roll: -0.06 * s }, { t: d, at: [s * 1.6, 0.24, 0.1], look: [s * 0.9, 0.46, 4], focal: 27, roll: 0.05 * s }]);
// round a wreck, low, from the damage to the whole of it
export const Sweep = preset((d, s) => [{ t: 0, at: [s * 2.6, 0.5, 4.6], look: [0, 0.6, 1.6], focal: 32, roll: 0.09 * s }, { t: d * 0.5, at: [s * 5, 0.9, 1.6], look: [0, 0.7, 0.8], focal: 30, roll: 0 }, { t: d, at: [s * 5.2, 1.5, -3], look: [0, 0.7, 0.4], focal: 26, roll: -0.06 * s }]);

// a long lens on the pavement that slides round the action, so the background streams behind it. at: the middle of the arc; radius, from and
// to (radians, 0 looks along +z), height, dur
export class Arc extends Rig {
  solve(t, t0) {
    const o = this.o, k = (t - t0) / (o.dur || 2), a = o.from + (o.to - o.from) * k, c = V(o.at);
    this.pos.set(c.x + Math.sin(a) * o.radius, c.y + (o.height ?? 0) + (o.rise || 0) * k, c.z + Math.cos(a) * o.radius); lookAt(this, o);
  }
}

// circles a subject: orbit, and with height and drift, the drone or helicopter shot
export class Orbit extends Rig {
  solve(t, t0) {
    const p = where(this.o.target, this.film, _a) || new THREE.Vector3(), s = t - t0;
    const a = (this.o.start || 0) + s * (this.o.speed ?? 0.25), r = this.o.radius || 12, h = this.o.height ?? 4;
    const drift = this.o.drift || 0;
    this.pos.set(p.x + Math.sin(a) * r + wob(s * 0.4, 1) * drift, p.y + h + wob(s * 0.3, 4) * drift * 0.5, p.z + Math.cos(a) * r + wob(s * 0.4, 7) * drift);
    this.aim.copy(p);
  }
}

// a close-up of someone's face from in front of them
export class Closeup extends Rig {
  solve(t, t0, dt) {
    const s = this.o.target, P = s.player || s, B = s.body, head = s.head ? s.head(_a) : where(s, this.film, _a);
    const yaw = (P.yaw || 0) + (this.o.angle || 0.35), d = this.o.dist || 1.6;
    const want = _b.set(head.x + Math.sin(yaw) * d, head.y + (this.o.height ?? 0.02), head.z + Math.cos(yaw) * d);
    if (!this.init || !dt) { this.pos.copy(want); this.init = true; } else this.pos.lerp(want, 1 - Math.exp(-dt * 3));
    this.aim.copy(head).add(_c.set(0, -0.06, 0));
    void B;
  }
}

// map-scale moves: from a subject up and away until the island fills the frame
export class Reveal extends Rig {
  solve(t, t0) {
    const s = t - t0, k = EASE[this.o.ease || "inOut"](s / (this.o.dur || 6));
    const p = where(this.o.target, this.film, _a) || new THREE.Vector3();
    const from = this.o.from || { dist: 3, height: 1.7, angle: 0 }, to = this.o.to || { dist: 420, height: 380, angle: 0.9 };
    // distance grows geometrically so the climb reads at every scale
    const d = from.dist * Math.pow(to.dist / from.dist, k), h = THREE.MathUtils.lerp(from.height, to.height, Math.pow(k, 1.25)), a = THREE.MathUtils.lerp(from.angle || 0, to.angle || 0, k);
    const yaw = (this.o.yaw ?? 0) + a;
    this.pos.set(p.x + Math.sin(yaw) * d, p.y + h, p.z + Math.cos(yaw) * d);
    const look = where(this.o.lookEnd || this.o.target, this.film, _b) || p;
    this.aim.copy(p).lerp(look, k);
    this.cfov = THREE.MathUtils.lerp(from.fov || this.fov, to.fov || this.fov, k);
  }
  lens() { return this.cfov ?? this.fov; }
}

export const RIGS = { still: Still, free: Free, curb: Still, long: Free, path: Path, dolly: Path, crane: Path, spline: Path, follow: Follow, track: Follow, chase: Chase, pursuit: Chase, mount: Mount, interior: Mount, travel: Travel, overtake: Overtake, skim: Skim, sweep: Sweep, bumper: Mount, arc: Arc, orbit: Orbit, drone: Orbit, helicopter: Orbit, closeup: Closeup, reveal: Reveal, zoomOut: Reveal };

/* The person holding the camera: the active shot (or a blend of two), with the weight, breath and focus of someone filming
   it. A shot about to start is already being followed for half a second, so it opens settled, sharp and moving. */
const damp = (tau, dt) => (tau <= 0 ? 1 : 1 - Math.exp(-dt / tau));
const hash1 = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
// noise with a hand in it: slow drift with smaller, quicker corrections on top
const drift = (t, s) => { let v = 0, a = 0.6; for (let o = 0, f = 0.7; o < 4; o++, f *= 2.13, a *= 0.46) { const x = t * f + s * 17.3 + o * 5.1, i = Math.floor(x), u = x - i, e = u * u * (3 - 2 * u); v += a * (2 * (hash1(i + s * 31) * (1 - e) + hash1(i + 1 + s * 31) * e) - 1); } return v; };
const _up = new THREE.Vector3(0, 1, 0), _look = new THREE.Matrix4(), _q1 = new THREE.Quaternion(), _e1 = new THREE.Euler();

export class Operator {
  constructor(film, cam, view = "main") { this.film = film; this.cam = cam; this.view = view; this.hands = new Map(); this.shot = null; }
  /* one rig for one frame. rig.o: weight (seconds the pan and tilt trail the subject), handheld (0..2), vibration (how much the
     road comes through, by the subject's speed), avoid (keep out of cars) */
  hold(rig, t, t0, dt) {
    let S = this.hands.get(rig); const live = this.film.paused; if (S && S.t === t && !live) return S;
    const fresh = !S || t - S.t > dt * 1.6; if (fresh) S = { q: new THREE.Quaternion(), pos: new THREE.Vector3(), prev: null, focus: 0, t: -1 };
    else S.prev = { pos: S.out.pos.clone(), quat: S.out.quat.clone(), fov: S.out.fov };
    if (rig._solved !== t || live) { rig.solve(t, t0, fresh && rig._solved === undefined ? 0 : dt); rig._solved = t; }   // one solve a frame, however many shapes share the rig
    const o = rig.o, pos = rig.pos.clone(), aim = rig.aim.clone(), fov = rig.lens(t, t0), tanH = Math.tan(THREE.MathUtils.degToRad(fov) / 2);
    if (o.travel) { const d = o.travel(t - t0, t); _look.lookAt(pos, aim, _up); _a.set(d[0], d[1], -d[2]).applyMatrix4(_look); pos.add(_a); aim.add(_a); }
    if (o.avoid) this.keepClear(pos, o.avoid === true ? 0.35 : o.avoid);
    _look.lookAt(pos, aim, _up); _q1.setFromRotationMatrix(_look);
    if (fresh) S.q.copy(_q1); else S.q.slerp(_q1, damp(o.weight || 0, dt));
    const quat = S.q.clone(), whip = this.film.joins?.whipAt(t, t0); if (whip) { quat.premultiply(_q1.setFromAxisAngle(_up, whip[0])); quat.multiply(_q1.setFromAxisAngle(_a.set(1, 0, 0), whip[1])); }
    const hh = rig.handheld || 0, sh = (rig.shake ?? 1) * this.film.shakeAt(pos), lens = Math.min(1.6, Math.max(0.25, tanH / 0.36));   // the same hands move a long lens's frame no more than a wide one's
    const car = o.target && (o.target.car || (o.target.vx !== undefined ? o.target : null)), sp = car ? Math.hypot(car.vx || 0, car.vz || 0) : 0, vb = (o.vibration || 0) * Math.min(1, sp / 30);
    const roll = (typeof o.roll === "function" ? o.roll(t - t0) : rig.roll) || 0;
    _e1.set(lens * (0.011 * hh * drift(t, 9) + 0.0035 * vb * drift(t * 9, 4) + 0.03 * sh * drift(t * 13, 1)), lens * (0.014 * hh * drift(t, 2) + 0.0022 * vb * drift(t * 8, 6) + 0.03 * sh * drift(t * 12, 8)), roll + 0.006 * hh * drift(t * 0.8, 3) + 0.02 * sh * drift(t * 10, 5), "YXZ");
    quat.multiply(_q1.setFromEuler(_e1));
    if (hh) pos.add(_a.set(drift(t * 0.8, 12), drift(t * 0.9, 14) * 0.7, drift(t * 0.7, 16)).multiplyScalar(0.018 * hh));
    if (vb) pos.y += 0.006 * vb * drift(t * 10, 20);
    // focus is pulled by hand: it arrives a moment after the subject does
    let focus = 0, fstop = 0;
    if (rig.dof) { const want = rig.focusDistance(); S.focus = fresh ? want : S.focus + (want - S.focus) * damp(rig.dof.pull ?? 0.12, dt); focus = S.focus; fstop = rig.dof.fstop || rig.dof.aperture || 2.8; }
    S.out = { pos, quat, fov, focus, fstop }; S.t = t; this.hands.set(rig, S);
    return S;
  }
  // slide a camera out of any car it would pass through
  keepClear(pos, gap) {
    for (const c of this.film.api.vehicles.all()) {
      if (c.hidden || !c.S || Math.abs(c.x - pos.x) > 5 || Math.abs(c.z - pos.z) > 5) continue;
      const s = Math.sin(c.a), k = Math.cos(c.a), dx = pos.x - c.x, dz = pos.z - c.z, x = dx * k - dz * s, z = dx * s + dz * k, top = (c.y || 0) + c.m.cab.roof + gap;
      const ox = c.S.hw + gap - Math.abs(x), oz = c.S.hl + gap - Math.abs(z);
      if (ox <= 0 || oz <= 0 || pos.y > top) continue;
      if (top - pos.y < Math.min(ox, oz)) pos.y = top;
      else if (ox < oz) { const p = Math.sign(x || 1) * ox; pos.x += p * k; pos.z -= p * s; } else { const p = Math.sign(z || 1) * oz; pos.x += p * s; pos.z += p * k; }
    }
  }
  // cur, prev: { rig, t0 }; k: how far a blend between them has come
  follow(cur, prev, k, t, dt) {
    const S = this.hold(cur.rig, t, cur.t0, dt); this.cutNow = this.shot !== cur.rig && !prev; this.shot = cur.rig;
    const next = this.film.comingShot(t, { name: this.view }); if (next && next.rig !== cur.rig) this.hold(next.rig, t, next.t0, dt);
    let P = S.out, before = S.prev;
    if (prev && k < 1) {
      const A = this.hold(prev.rig, t, prev.t0, dt), e = ease(k), mix = (a, b) => ({ pos: a.pos.clone().lerp(b.pos, e), quat: a.quat.clone().slerp(b.quat, e), fov: THREE.MathUtils.lerp(a.fov, b.fov, e), focus: a.focus && b.focus ? THREE.MathUtils.lerp(a.focus, b.focus, e) : b.focus || a.focus, fstop: b.fstop || a.fstop });
      P = mix(A.out, S.out); before = this.blended || (A.prev && S.prev ? mix(A.prev, S.prev) : null); this.blended = { pos: P.pos.clone(), quat: P.quat.clone(), fov: P.fov };
    } else this.blended = null;
    return { ...P, prev: before, rig: cur.rig };
  }
  apart(rig, t, dt) { return { ...this.hold(rig, t, 0, dt).out, prev: null, rig }; }
  // set the preview's camera, with its blur worked out from how far the view turned and moved since the last frame (a 180 degree shutter)
  expose(cam, P) {
    cam.position.copy(P.pos); cam.quaternion.copy(P.quat);
    if (Math.abs(cam.fov - P.fov) > 1e-4 || cam.aspect !== this.aspect) { cam.fov = P.fov; this.aspect = cam.aspect; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld(true);
    const look = { blurX: 0, blurY: 0, blurRad: 0, rig: P.rig };
    if (P.prev) {
      const e = new THREE.Euler().setFromQuaternion(P.prev.quat.clone().invert().multiply(P.quat), "YXZ"), tanH = Math.tan(THREE.MathUtils.degToRad(P.fov) * 0.5);
      look.blurX = THREE.MathUtils.clamp(-e.y / (2 * tanH * cam.aspect) * 0.5, -0.012, 0.012);
      look.blurY = THREE.MathUtils.clamp(e.x / (2 * tanH) * 0.5, -0.012, 0.012);
      const v = P.pos.clone().sub(P.prev.pos).dot(_a.set(0, 0, -1).applyQuaternion(P.quat)) * this.film.fps;
      look.blurRad = THREE.MathUtils.clamp((Math.abs(v) - 10) * 0.00028, 0, 0.007);
    }
    return look;
  }
  
}
