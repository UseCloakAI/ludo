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
  // fill this.pos, this.aim (and fov) for film time t; t0 is when the shot began
  solve(t, t0) {}
  focusDistance() {
    if (!this.dof) return 0;
    if (typeof this.dof.focus === "number") return this.dof.focus;
    const p = where(this.dof.focus || this.o.look || this.o.target, this.film, _c);
    return p ? p.distanceTo(this.pos) : this.pos.distanceTo(this.aim);
  }
  lens(t, t0) { const z = this.o.zoom; if (!z) return this.fov; const k = (z.ease ? EASE[z.ease] : ease)((t - t0 - (z.at || 0)) / (z.dur || 1)); return THREE.MathUtils.lerp(z.from ? (z.from > 10 ? z.from : fovOf(z.from)) : this.fov, z.to > 10 && z.mm !== true ? z.to : fovOf(z.to), k); }
}
const lookAt = (rig, o) => { const p = where(o.look ?? o.target, rig.film, _a); if (p) rig.aim.copy(p); };

// a fixed camera
export class Still extends Rig { solve() { this.pos.copy(V(this.o.at || this.o.pos)); lookAt(this, this.o); } }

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

export const RIGS = { still: Still, path: Path, dolly: Path, crane: Path, spline: Path, follow: Follow, track: Follow, chase: Chase, pursuit: Chase, mount: Mount, interior: Mount, orbit: Orbit, drone: Orbit, helicopter: Orbit, closeup: Closeup, reveal: Reveal, zoomOut: Reveal };

/* The camera that films a frame: the active shot (or a blend of two), hand-held sway and impact shake. */
export class Operator {
  constructor(film, cam) { this.film = film; this.cam = cam; this.prevQ = new THREE.Quaternion(); this.prevP = new THREE.Vector3(); this.first = true; }
  pose(rig, t, t0, dt) {
    rig.solve(t, t0, dt);
    return { pos: rig.pos.clone(), aim: rig.aim.clone(), fov: rig.lens(t, t0), roll: rig.roll, handheld: rig.handheld, shake: rig.shake, rig };
  }
  // shot: { rig, t0 }, blend: { from: shot, k } for a crossfade between two moves
  apply(shot, prev, k, t, dt) {
    let P = this.pose(shot.rig, t, shot.t0, dt);
    if (prev && k < 1) {
      const A = this.pose(prev.rig, t, prev.t0, dt), e = ease(k);
      P = { pos: A.pos.lerp(P.pos, e), aim: A.aim.lerp(P.aim, e), fov: THREE.MathUtils.lerp(A.fov, P.fov, e), roll: THREE.MathUtils.lerp(A.roll, P.roll, e), handheld: THREE.MathUtils.lerp(A.handheld, P.handheld, e), shake: P.shake, rig: P.rig };
    }
    const cam = this.cam;
    cam.position.copy(P.pos); cam.up.set(0, 1, 0); cam.lookAt(P.aim);
    // hand-held: a slow breathing sway; impact shake: what the cars just did, by how close the camera was
    const hh = P.handheld || 0, sh = (P.shake ?? 1) * this.film.shakeAt(P.pos);
    if (hh || sh || P.roll) {
      cam.rotateZ(P.roll + wob(t * 1.1, 3) * 0.012 * hh + wob(t * 23, 5) * 0.02 * sh);
      cam.rotateX(wob(t * 0.9, 9) * 0.016 * hh + wob(t * 29, 1) * 0.03 * sh);
      cam.rotateY(wob(t * 0.8, 2) * 0.02 * hh + wob(t * 27, 8) * 0.03 * sh);
    }
    if (Math.abs(cam.fov - P.fov) > 1e-4) { cam.fov = P.fov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld(true);
    // motion blur from how far the view turned and moved since the last frame (a 180 degree shutter)
    const look = { blurX: 0, blurY: 0, blurRad: 0 };
    if (!this.first && !this.cut) {
      const q = cam.quaternion, inv = this.prevQ.clone().invert().multiply(q), e = new THREE.Euler().setFromQuaternion(inv, "YXZ");
      const tanH = Math.tan(THREE.MathUtils.degToRad(cam.fov) * 0.5);
      look.blurX = THREE.MathUtils.clamp(-e.y / (2 * tanH * cam.aspect) * 0.5, -0.012, 0.012);
      look.blurY = THREE.MathUtils.clamp(e.x / (2 * tanH) * 0.5, -0.012, 0.012);
      const fwd = _a.set(0, 0, -1).applyQuaternion(q), v = _b.copy(cam.position).sub(this.prevP).dot(fwd) / Math.max(1e-3, dt);
      look.blurRad = THREE.MathUtils.clamp((Math.abs(v) - 10) * 0.00028, 0, 0.007);
    }
    this.prevQ.copy(cam.quaternion); this.prevP.copy(cam.position); this.first = false; this.cut = false;
    return Object.assign(look, { rig: P.rig });
  }
}
