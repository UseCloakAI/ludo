/* Procedural body work on top of the animation clips: find the bones that
   matter on either rig (MakeHuman from game/human.js, or the Mixamo fallback),
   point a bone at something, two-bone IK for the arms, and a 19-point
   anatomical verlet ragdoll with articulated spine/chest, joint constraints,
   bone-targeted bullet impacts, blast launches, and live pain-writhing for
   incapacitated characters. */
import * as THREE from "three";
import { arsaHit, arsaStep } from "./arsa.js?v=dev";
import { groundPose } from "./groundpose.js?v=dev";

const skipCar = o => !!o.car;
const MH = { hips: "root", spine: "spine04", chest: "spine02", neck: "neck01", head: "head",
  armL: ["upperarm01_L", "lowerarm01_L", "wrist_L", "finger3-1_L"], armR: ["upperarm01_R", "lowerarm01_R", "wrist_R", "finger3-1_R"],
  legL: ["upperleg01_L", "lowerleg01_L", "foot_L", "toe1-1_L"], legR: ["upperleg01_R", "lowerleg01_R", "foot_R", "toe1-1_R"] };
const MX = { hips: "Hips", spine: "Spine", chest: "Spine2", neck: "Neck", head: "Head",
  armL: ["LeftArm", "LeftForeArm", "LeftHand", "LeftHandMiddle1"], armR: ["RightArm", "RightForeArm", "RightHand", "RightHandMiddle1"],
  legL: ["LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase"], legR: ["RightUpLeg", "RightLeg", "RightFoot", "RightToeBase"] };

export function findBones(root) {
  const by = {};
  root.traverse((o) => { if (o.isBone) by[o.name.replace(/^mixamorig:?/, "")] = o; });
  const T = by.root && by.spine04 ? MH : by.Hips ? MX : null;
  if (!T) return null;
  const get = (n) => by[n] || null, out = {};
  for (const [k, v] of Object.entries(T)) out[k] = Array.isArray(v) ? v.map(get) : get(v);
  return Object.values(out).flat().every(Boolean) ? out : null;
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _wq = new THREE.Quaternion(), _id = new THREE.Quaternion();
export const wpos = (b, out = new THREE.Vector3()) => out.setFromMatrixPosition(b.matrixWorld);

// rotate a bone by a world-space rotation, and bring its children along
export function turnWorld(b, q) {
  b.parent.getWorldQuaternion(_pq); b.getWorldQuaternion(_wq);
  b.quaternion.copy(_pq.invert().multiply(_wq.premultiply(q)));
  b.updateMatrixWorld(true);
}
// turn bone b so the line from it to `child` points along dir (weight w)
export function point(b, child, dir, w = 1) {
  wpos(b, _a); wpos(child, _b); _b.sub(_a);
  if (_b.lengthSq() < 1e-8 || dir.lengthSq() < 1e-8) return;
  _b.normalize();
  _q.setFromUnitVectors(_b, dir); if (w < 1) _q.slerpQuaternions(_id, _q, w);
  turnWorld(b, _q);
}

// two-bone IK: put chain[2] (the hand) at target, elbow bending toward pole
const _A = new THREE.Vector3(), _B = new THREE.Vector3(), _C = new THREE.Vector3(), _D = new THREE.Vector3(), _P = new THREE.Vector3(), _E = new THREE.Vector3(), _T = new THREE.Vector3();
export function ik(chain, target, pole, w = 1) {
  const [a, b, c] = chain; b.placed = true;   // put there on purpose, on a gun or a door: people/clear.js leaves it be
  wpos(a, _A); wpos(b, _B); wpos(c, _C);
  const l1 = _A.distanceTo(_B), l2 = _B.distanceTo(_C);
  _T.copy(_C).lerp(target, w);
  _D.copy(_T).sub(_A); const d = THREE.MathUtils.clamp(_D.length(), 0.02, (l1 + l2) * 0.999); _D.normalize();
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  _P.copy(pole).addScaledVector(_D, -pole.dot(_D));
  if (_P.lengthSq() < 1e-8) _P.set(0, 1, 0); else _P.normalize();
  _E.copy(_A).addScaledVector(_D, x).addScaledVector(_P, h);
  point(a, b, _B.copy(_E).sub(_A).normalize());
  point(b, c, _B.copy(_A).addScaledVector(_D, d).sub(_E).normalize());
}

/* ---------------- 19-point anatomical ragdoll ----------------
   Pelvis, mid-spine, chest, neck, head-top, plus shoulders/elbows/wrists and
   hips/knees/ankles/toes. Articulated spine lets bodies curl over bonnets,
   double over on gut shots, snap back on headshots, and writhe/clutch wounds
   while incapacitated on the ground. */
const PTS = [
  "hips", "spine", "chest", "neck", "top",
  "shL", "elL", "haL", "shR", "elR", "haR",
  "thL", "knL", "anL", "toL", "thR", "knR", "anR", "toR"
];
const I = Object.fromEntries(PTS.map((n, i) => [n, i]));
export const RAG_PTS = PTS, RAG = I;
const MASS = {
  hips: 9.0, spine: 6.5, chest: 7.5, neck: 3.0, top: 4.5,
  shL: 2.2, shR: 2.2, elL: 1.4, elR: 1.4, haL: 0.65, haR: 0.65,
  thL: 5.0, thR: 5.0, knL: 3.0, knR: 3.0, anL: 1.2, anR: 1.2, toL: 0.4, toR: 0.4
};
const RAD = { hips: 0.13, spine: 0.125, chest: 0.13, neck: 0.10, top: 0.11, shL: 0.085, shR: 0.085, knL: 0.07, knR: 0.07 };
const STICKS = [
  // articulated torso core + ribcage triangle
  ["hips", "spine"], ["spine", "chest"], ["chest", "neck"], ["neck", "top"],
  ["chest", "shL"], ["chest", "shR"], ["neck", "shL"], ["neck", "shR"], ["shL", "shR"],
  ["spine", "shL"], ["spine", "shR"],
  // pelvis triangle
  ["hips", "thL"], ["hips", "thR"], ["thL", "thR"], ["spine", "thL"], ["spine", "thR"],
  // arms
  ["shL", "elL"], ["elL", "haL"], ["shR", "elR"], ["elR", "haR"],
  // legs & feet
  ["thL", "knL"], ["knL", "anL"], ["anL", "toL"], ["knL", "toL"],
  ["thR", "knR"], ["knR", "anR"], ["anR", "toR"], ["knR", "toR"]
];
// anatomical minimum separation distances (prevent folding flat or inverting spine/neck/limbs)
const MINS = [
  ["hips", "chest", 0.84], ["spine", "neck", 0.84], ["hips", "neck", 0.76],
  ["chest", "top", 0.82], ["shL", "top", 0.78], ["shR", "top", 0.78],
  ["thL", "shL", 0.74], ["thR", "shR", 0.74],
  ["thL", "anL", 0.48], ["thR", "anR", 0.48],
  ["shL", "haL", 0.36], ["shR", "haR", 0.36],
  ["knL", "knR", 0.14], ["anL", "anR", 0.12],
  ["elL", "spine", 0.18], ["elR", "spine", 0.18]
];
// a body has some thickness: how near (metres, on a 0.42 m thigh) these may come before flesh is in the way. It also stops
// a hip folding past what a hip can do, which is what sent people over their own heads
const BULK = [
  ["knL", "chest", 0.50], ["knR", "chest", 0.50], ["knL", "neck", 0.52], ["knR", "neck", 0.52], ["knL", "spine", 0.36], ["knR", "spine", 0.36],
  ["anL", "chest", 0.50], ["anR", "chest", 0.50], ["anL", "spine", 0.36], ["anR", "spine", 0.36], ["anL", "hips", 0.27], ["anR", "hips", 0.27],
  ["anL", "top", 0.42], ["anR", "top", 0.42], ["haL", "chest", 0.17], ["haR", "chest", 0.17], ["haL", "spine", 0.17], ["haR", "spine", 0.17], ["haL", "top", 0.15], ["haR", "top", 0.15],
  ["elL", "chest", 0.19], ["elR", "chest", 0.19], ["knL", "anR", 0.13], ["knR", "anL", 0.13]
];
// how stiffly two joined parts move together, a second: skin, sinew and what's left of the muscle. Nobody is on ball bearings
/* how people lie: [hip bend, knee bend, how far out] for the straighter leg and the bent one; arms as directions (out to the
   side, up the body, forward) for the upper arm then the forearm */
const LIE = {
  front: { long: [0.05, 0.12, 0.12], bent: [0.45, 0.8, 0.45], arm: [0.7, 0.5, 0.2, 0.1, 1, 0.15], arm2: [0.55, -0.8, 0.1, 0.25, -0.9, 0.1] },
  back: { long: [0.08, 0.15, 0.16], bent: [0.4, 0.75, 0.5], arm: [0.8, -0.45, 0, 0.6, 0.6, 0.15], arm2: [0.45, -0.85, 0, 0.1, -0.8, 0.45] },
  left: { long: [0.25, 0.45, 0], bent: [0.65, 0.95, 0], arm: [0.1, -0.35, 0.9, -0.1, 0.3, 0.9], arm2: [0.1, -0.6, 0.7, 0, -0.1, 1] }
};
LIE.right = LIE.left;
const NONE = [], STIFF = 13, STIFF_TRUNK = 13;
const ZONE_NODES = {
  head: [I.top, I.neck],
  neck: [I.neck, I.top, I.chest],
  chest: [I.chest, I.spine, I.shL, I.shR],
  pelvis: [I.hips, I.spine, I.thL, I.thR],
  armL: [I.elL, I.shL, I.haL],
  armR: [I.elR, I.shR, I.haR],
  legL: [I.knL, I.thL, I.anL],
  legR: [I.knR, I.thR, I.anR]
};

const H = 1 / 90, GIVE = (2.2 * H) ** 2, ITER = 8, MU_S = 0.76, MU_K = 0.52;
export const RAG_H = H;
const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _up = new THREE.Vector3(), _l = new THREE.Vector3(), _w = new THREE.Vector3();

// a car's roofline at a point along it (car space z): bonnet, glass, roof, boot
const PROFILE = new Map();
function profile(m) {
  let P = PROFILE.get(m.id); if (P) return P;
  const o = m.outline, c = m.cab, N = 24, hl = m.L / 2; P = { n: N, hl, y: new Float32Array(N + 1) };
  for (let i = 0; i <= N; i++) {
    const z = -hl + 2 * hl * i / N; let y = m.clear + 0.3;
    for (let k = 0; k < o.length - 1; k++) { const [z0, y0] = o[k], [z1, y1] = o[k + 1]; if ((z - z0) * (z - z1) <= 0 && z0 !== z1) y = Math.max(y, y0 + (y1 - y0) * (z - z0) / (z1 - z0)); }
    if (z <= c.zf && z >= c.zr) { const r = z >= c.zrr && z <= c.zrf ? c.roof : z > c.zrf ? c.roof - (c.roof - c.belt) * (z - c.zrf) / Math.max(0.01, c.zf - c.zrf) : c.roof - (c.roof - c.belt) * (c.zrr - z) / Math.max(0.01, c.zrr - c.zr); y = Math.max(y, r); }
    if (m.bed && z > m.bed.z0 && z < m.bed.z1) y = Math.min(y, m.bed.floor + 0.05);
    P.y[i] = y;
  }
  PROFILE.set(m.id, P); return P;
}
export const roofAt = (m, lz) => { const P = profile(m), u = (lz + P.hl) / (2 * P.hl) * P.n, i = Math.max(0, Math.min(P.n - 1, Math.floor(u))), k = Math.max(0, Math.min(1, u - i)); return P.y[i] + (P.y[i + 1] - P.y[i]) * k; };

export class Ragdoll {
  constructor(B, world, vel, hit) {
    this.B = B; this.w = world; this.t = 0; this.sleep = 0; this.iter = Ragdoll.iter || ITER;   // LGE: Pulse sets fewer passes on low quality
    const hips = wpos(B.hips), spine = wpos(B.spine), chest = wpos(B.chest), neck = wpos(B.neck);
    const top = wpos(B.head).add(wpos(B.head, _a).sub(neck).multiplyScalar(1.55));
    const src = {
      hips, spine, chest, neck, top,
      shL: wpos(B.armL[0]), elL: wpos(B.armL[1]), haL: wpos(B.armL[2]),
      shR: wpos(B.armR[0]), elR: wpos(B.armR[1]), haR: wpos(B.armR[2]),
      thL: wpos(B.legL[0]), knL: wpos(B.legL[1]), anL: wpos(B.legL[2]), toL: wpos(B.legL[3]),
      thR: wpos(B.legR[0]), knR: wpos(B.legR[1]), anR: wpos(B.legR[2]), toR: wpos(B.legR[3])
    };
    this.p = PTS.map((n) => src[n].clone());
    this.im = PTS.map((n) => 1 / MASS[n]);
    this.rad = PTS.map((n) => RAD[n] || 0.06);
    this.pen = new Float32Array(PTS.length);
    this.landingSpeed = this.nextLanding = 0;
    this.o = this.p.map((p) => p.clone().addScaledVector(vel || _a.set(0, 0, 0), -H));
    this.sticks = STICKS.map(([a, b]) => [I[a], I[b], Math.max(0.04, this.p[I[a]].distanceTo(this.p[I[b]]))]);
    this.mins = MINS.map(([a, b, k]) => [I[a], I[b], Math.max(0.04, this.p[I[a]].distanceTo(this.p[I[b]]) * k)]);
    this.thigh = Math.max(0.2, this.p[I.thL].distanceTo(this.p[I.knL]));
    this.bulk = []; for (const [a, b, L] of BULK) this.bulk.push([I[a], I[b], Math.min(L * this.thigh / 0.42, this.p[I[a]].distanceTo(this.p[I[b]]) * 0.97)]);
    this.armLen = Math.max(0.18, this.p[I.shL].distanceTo(this.p[I.elL]));
    this.gone = new Uint8Array(PTS.length); this.pin = []; this.cutBones = []; this.broken = {}; this.beh = null; this.gY = 0;
    // standing measurements, for the dying behaviours (kneel heights, torso length, facing)
    {
      const g0 = world.heightAt(hips.x, hips.z);
      _r.copy(this.p[I.thR]).sub(this.p[I.thL]).setY(0); if (_r.lengthSq() < 1e-6) _r.set(1, 0, 0); else _r.normalize();
      this.fwd = new THREE.Vector3(0, 1, 0).cross(_r).normalize();
      this.stand = { hips: Math.max(0.6, hips.y - g0), torso: Math.max(0.35, hips.distanceTo(neck)), home: hips.clone() };
    }
    if (hit) this.impulse(hit.point, hit.dir, hit.force || 4, hit.zone);
    if (hit && hit.calm) { this.acc = 0; this.skip = null; this.skipT = 0; this.writhing = false; return; }
    // anatomical stumble collapse based on hit zone
    const dir = hit && hit.dir ? _b.copy(hit.dir).setY(0) : _b.set(0, 0, 1);
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1); else dir.normalize();
    const side = (Math.random() - 0.5) * 1.4;
    const lat = _A.set(-dir.z, 0, dir.x).multiplyScalar(side);
    const z = hit && hit.zone;
    if (z === "head" || z === "neck") {
      // headshot whiplash: head & upper torso snap backward sharply while knees buckle straight down
      this.kick(I.top, _a.copy(dir).multiplyScalar(3.4).setY(0.8));
      this.kick(I.neck, _a.copy(dir).multiplyScalar(2.4));
      for (const n of ["knL", "knR"]) this.kick(I[n], _a.set(0, -1.2, 0));
    } else if (z === "legL" || z === "legR") {
      // leg shot: swept leg kicks back/up while torso drops toward the struck side
      const kn = z === "legL" ? I.knL : I.knR, an = z === "legL" ? I.anL : I.anR;
      this.kick(kn, _a.copy(dir).multiplyScalar(2.6).setY(0.6));
      this.kick(an, _a.copy(dir).multiplyScalar(2.0).setY(0.4));
      this.kick(I.hips, _a.set(0, -1.5, 0));
      for (const n of ["chest", "neck", "shL", "shR"]) this.kick(I[n], _a.copy(dir).multiplyScalar(-0.4).add(lat));
    } else if (z === "pelvis") {
      // gut shot: mid-spine folds backward/inward while chest pitches forward
      this.kick(I.spine, _a.copy(dir).multiplyScalar(2.0));
      this.kick(I.chest, _a.copy(dir).multiplyScalar(-0.6).setY(-0.8));
      this.kick(I.top, _a.copy(dir).multiplyScalar(-0.8).setY(-0.6));
    } else {
      for (const n of ["chest", "neck", "top", "shL", "shR"]) this.kick(I[n], _a.copy(dir).multiplyScalar(1.5).add(lat));
      for (const n of ["knL", "knR"]) this.kick(I[n], _a.copy(dir).multiplyScalar(-0.5).setY(-0.6));
    }
    this.acc = 0; this.skip = null; this.skipT = 0; this.writhing = false;
  }
  kick(i, v) { this.o[i].addScaledVector(v, -H); }
  // a hit at point along dir: bone-targeted if zone is provided, plus localized falloff
  impulse(point, dir, force, zone) {
    if (!point || !dir) return;
    arsaHit(this, zone, force);
    this.sleep = 0;
    const zNodes = zone && ZONE_NODES[zone];
    if (zNodes) {
      for (let k = 0; k < zNodes.length; k++) {
        const idx = zNodes[k], mult = k === 0 ? 1.15 : 0.65;
        this.kick(idx, _b.copy(dir).multiplyScalar(force * mult * Math.min(1.6, Math.sqrt(this.im[idx] * 4))));
      }
    }
    this.p.forEach((p, i) => {
      const d = p.distanceTo(point), k = Math.max(0, 1 - d / 0.68);
      if (k > 0) this.kick(i, _b.copy(dir).multiplyScalar(force * k * (zNodes ? 0.55 : 1.0) * Math.min(1.6, Math.sqrt(this.im[i] * 4))));
    });
  }
  // explosion shockwave: blasts entire skeleton outward + upward with chaotic limb tumble
  blast(origin, force = 11, mangle = false) {
    this.sleep = 0;
    const h = this.p[I.hips], dir = _b.set(h.x - origin.x, 0, h.z - origin.z);
    if (dir.lengthSq() < 1e-4) dir.set(Math.random() - 0.5, 0, Math.random() - 0.5);
    dir.normalize();
    for (let i = 0; i < this.p.length; i++) {
      const limbBias = i >= I.shL ? 1.15 : 0.95;
      const vx = dir.x * force * limbBias + (Math.random() - 0.5) * force * 0.45;
      const vy = force * (0.48 + Math.random() * 0.35) * limbBias;
      const vz = dir.z * force * limbBias + (Math.random() - 0.5) * force * 0.45;
      this.kick(i, _a.set(vx, vy, vz));
    }
    if (mangle && !this.mangled) {
      this.mangled = true;   // once: chained blasts used to compound it until the body folded flat
      // loosen minimum limb folding limits so exploded bodies look violently twisted
      for (const m of this.mins) m[2] *= 0.72;
    }
  }
  carry(c) { this.hitCar = c; this.sleep = 0; }
  // a part came off: its points stop being body (no sticks, no collisions) and ride on the stump
  cut(names, pivot) {
    let pv = I[pivot]; for (let k = 0; k < 4 && this.gone[pv]; k++) { const q = this.pin.find((x) => x[0] === pv); if (!q) break; pv = q[1]; }
    const g = names.map((n) => I[n]).filter((i) => !this.gone[i]); if (!g.length) return;
    for (const i of g) this.gone[i] = 1;
    for (const q of this.pin) if (this.gone[q[1]]) q[1] = pv;   // older pins whose pivot just went
    for (const i of g) this.pin.push([i, pv]);
    const keep = ([a, b]) => !this.gone[a] && !this.gone[b];
    this.sticks = this.sticks.filter(keep); this.mins = this.mins.filter(keep); this.bulk = (this.bulk || NONE).filter(keep);
    this.sleep = 0;
  }
  /* ---- dying on their feet: active muscle behaviours before the body goes limp ----
     "collapse": a headshot. Lights out: the knees go, they drop where they stand, one arm locks out stiff
                 (the fencing response) and the legs twitch, then nothing.
     "kneel":    shot through the chest/neck/gut (or the head taken off): a stagger, hands to the wound,
                 down onto the knees, a sway, then over on the face or the side.
     options: clutch ("chest" | "neck" | "gut" | null), stagger s, kneel s, fall ("front" | "side" | "back"), dir (the hit) */
  behave(kind, o = {}) {
    const side = Math.random() < 0.5 ? 1 : -1;
    const dir = o.dir ? new THREE.Vector3(o.dir.x, 0, o.dir.z) : new THREE.Vector3(); if (dir.lengthSq() > 1e-6) dir.normalize();
    this.beh = { kind, t: 0, side, dir, clutch: o.clutch || null, ts: o.stagger ?? 0.4 + Math.random() * 0.5, tk: o.kneel ?? 0.7 + Math.random() * 0.9,
      fall: o.fall || (Math.random() < 0.62 ? "front" : "side"), fell: false, twitch: 0, fence: Math.random() < 0.7 };
    this.sleep = 0;
    if (kind === "collapse") {
      // the strings cut: knees forward and down, the hips drop straight
      for (const n of ["knL", "knR"]) this.kick(I[n], _a.copy(this.fwd).multiplyScalar(1.1).setY(-0.6));
      this.kick(I.hips, _a.copy(this.fwd).multiplyScalar(-0.35).setY(-1.2));
      if (dir.lengthSq()) { this.kick(I.top, _a.copy(dir).multiplyScalar(1.3)); this.kick(I.neck, _a.copy(dir).multiplyScalar(0.5)); }
    }
  }
  // PD drive on one point toward a target (per substep); NaN on an axis leaves it free
  drive(i, tx, ty, tz, s) {
    if (this.gone[i] || s <= 0) return;
    const p = this.p[i], o = this.o[i], kp = 0.02 * s, kd = 0.22 * s;
    if (tx === tx) o.x -= (tx - p.x) * kp - (p.x - o.x) * kd;
    if (ty === ty) o.y -= (ty - p.y) * kp - (p.y - o.y) * kd + 9.8 * H * H * s;
    if (tz === tz) o.z -= (tz - p.z) * kp - (p.z - o.z) * kd;
  }
  // the same, but pushing off anchor point a (internal muscle: no net sideways force, so a body can't scoot itself along)
  driveOff(i, a, tx, ty, tz, s) {
    if (this.gone[i] || this.gone[a] || s <= 0) return;
    const p = this.p[i], o = this.o[i], P = this.p[a], A = this.o[a], kp = 0.02 * s, kd = 0.22 * s, m = this.im[a] / this.im[i];
    if (tx === tx) { const dv = (tx - p.x) * kp - ((p.x - o.x) - (P.x - A.x)) * kd; o.x -= dv; A.x += dv * m; }
    if (ty === ty) o.y -= (ty - p.y) * kp - (p.y - o.y) * kd + 9.8 * H * H * s;
    if (tz === tz) { const dv = (tz - p.z) * kp - ((p.z - o.z) - (P.z - A.z)) * kd; o.z -= dv; A.z += dv * m; }
  }
  /* ---- how a body lies ----
     Joints only rule out what can't happen; this says what does. Once someone is going down they go over one way (on
     their front, back or a side) and their limbs relax toward how people lie that way: trunk straight, legs nearly
     straight, a knee a little bent. It pushes part against part, never the whole body, and fades out as they come to rest */
  lieDown(way) { this.lay = { way, t: 0, v: 0.75 + Math.random() * 0.5, m: Math.random() < 0.5 ? 1 : -1 }; this.sleep = 0; }
  lying() {
    const c = this.ctl?.on ? this.ctl : null, P = this.p;
    if (this.mangled || this.wet > 0) return;
    if (c && c.state !== "fall" && c.state !== "ground") { this.lay = null; if (this.sole) { this.rad[I.anL] = this.rad[I.anR] = this.sole; this.sole = 0; } return; }
    if (!this.lay) {
      if (!c && this.beh) return;
      if (P[I.hips].y > this.gY + 0.62 * this.stand.hips) { this.held = (this.held || 0) + H; if (c || this.held < 1 || this.cars?.length) return; }   // (nobody dead stays balanced on their feet)
      // whichever way they're already going
      _a.copy(P[I.neck]).sub(P[I.hips]).setY(0); const x = _a.dot(this.fwd), z = _a.x * -this.fwd.z + _a.z * this.fwd.x;
      this.lieDown(Math.abs(z) > Math.abs(x) || Math.random() < 0.25 ? (z > 0 ? "right" : "left") : x > 0 ? "front" : "back");
    }
    const L = this.lay; L.t += H; if (c) L.held = true; else if (L.held) { L.held = false; L.t = Math.min(L.t, 0.4); }   // the strength just left them: now they really go slack
    // standing, an ankle rides as high as the heel is tall; lying down it rests on the ground
    if (L.t > 0.3 && !this.sole) this.sole = this.rad[I.anL]; if (this.sole) this.rad[I.anL] = this.rad[I.anR] = Math.max(0.06, this.rad[I.anL] - 0.2 * H);
    // a shin can balance on its knee like a broom handle: tip it over, away from the hips
    if (!c && L.t > 0.5) for (const [kn, an] of [[I.knL, I.anL], [I.knR, I.anR]]) if (P[an].y > P[kn].y + 0.12) {
      _a.copy(P[kn]).sub(P[I.hips]).setY(0); if (_a.lengthSq() > 1e-5) { _a.normalize().multiplyScalar(22 * H); this.kick(an, _a); this.kick(an + 1, _a); }
    }
    const k = Math.min(1, L.t / 0.35) * (L.t < 2 ? 1 : Math.max(0, 1 - (L.t - 2) / 1.2)) * (c && c.state === "ground" && L.t > 1.1 ? 0.35 : 1); if (k <= 0) { if (!c) this.drag = Math.max(0.6, 0.96 - (L.t - 3.2) * 0.1); return; }   // done: the last of the movement goes out of them
    // the body's frame, from the hips and shoulders together
    _up.copy(P[I.neck]).sub(P[I.hips]).normalize();
    _r.copy(P[I.thR]).sub(P[I.thL]).add(_a.copy(P[I.shR]).sub(P[I.shL]).multiplyScalar(0.4)); _r.addScaledVector(_up, -_r.dot(_up)); if (_r.lengthSq() < 1e-5) return; _r.normalize();
    _f.crossVectors(_up, _r).normalize();
    const w = LIE[L.way] || LIE.front;
    // over they go: a push on the top half against the bottom, until the trunk is down
    const tall = P[I.neck].y - this.gY; if (tall > 0.24 && L.t < 1.8) {
      if (L.way === "front") _a.copy(_f); else if (L.way === "back") _a.copy(_f).negate(); else _a.copy(_r).multiplyScalar(L.way === "right" ? 1 : -1);
      _a.setY(0); if (_a.lengthSq() < 0.05) _a.copy(_up).setY(0); if (_a.lengthSq() > 1e-4) { _a.normalize().multiplyScalar(5.5 * H * Math.min(1, L.t / 0.25)); for (const n of [I.top, I.neck, I.chest, I.shL, I.shR]) this.kick(n, _a); _a.multiplyScalar(-0.35); this.kick(I.hips, _a); }
    }
    // nothing holds a knee up any more: it falls open
    if (!c && L.t > 0.3) for (const [n, sd] of [[I.knL, -1], [I.knR, 1]]) if (P[n].y > this.gY + 0.2) {
      _a.copy(_r).multiplyScalar(sd).setY(0); if (_a.lengthSq() < 0.15) _a.copy(_f).setY(0); if (_a.lengthSq() > 1e-4) this.kick(n, _a.normalize().multiplyScalar(9 * H));
    }
    // trunk straight, head in line
    this.ease(I.spine, I.hips, 0, 1, 0, 0.012 * k, 1); this.ease(I.chest, I.spine, 0, 1, 0.05, 0.012 * k, 1); this.ease(I.neck, I.chest, 0, 1, 0, 0.012 * k, 1); this.ease(I.top, I.neck, 0, 0.95, 0.12, 0.008 * k, 1);
    // legs and arms: hip and knee bend, then shoulder and elbow
    for (let s = 0; s < 2; s++) {
      const sd = s ? 1 : -1, bent = L.m === sd, [h, kn, out] = bent ? w.bent : w.long, a = h * L.v, b = a - kn * L.v, bk = this.broken, th = s ? I.thR : I.thL, sh = s ? I.shR : I.shL;
      if (!bk[s ? "legR" : "legL"]) { this.ease(th + 1, th, sd * out, -Math.cos(a), Math.sin(a), 0.014 * k); this.ease(th + 2, th + 1, sd * out * 0.4, -Math.cos(b), Math.sin(b), 0.012 * k); }
      if (!bk[s ? "armR" : "armL"] && !(this.beh && L.t < 1) && !c) { const A = bent ? w.arm : w.arm2; this.ease(sh + 1, sh, sd * A[0], A[1], A[2], 0.007 * k); this.ease(sh + 2, sh + 1, sd * A[3], A[4], A[5], 0.007 * k); }
    }
  }
  // bring point i toward lying (x, y, z) in the body's frame from the point it hangs off, each taking its share
  ease(i, a, x, y, z, kp) {
    if (this.gone[i] || this.gone[a]) return;
    const p = this.p[i], o = this.o[i], q = this.p[a], u = this.o[a], w = this.im, n = 1 / Math.sqrt(x * x + y * y + z * z), L = p.distanceTo(q) * n;
    _a.set(0, 0, 0).addScaledVector(_r, x * L).addScaledVector(_up, y * L).addScaledVector(_f, z * L).add(q);
    if (i >= I.shL && q.y < this.gY + 0.35) _a.y = Math.min(_a.y, Math.max(this.gY + this.rad[i], q.y - L * 0.5));   // limbs lie on the ground, they don't point up off it
    _a.sub(p).multiplyScalar(kp);
    const kd = Math.min(0.2, kp * 14); _a.x -= ((p.x - o.x) - (q.x - u.x)) * kd; _a.y -= ((p.y - o.y) - (q.y - u.y)) * kd; _a.z -= ((p.z - o.z) - (q.z - u.z)) * kd;
    const t = 1 / (w[i] + w[a]); o.addScaledVector(_a, -t * w[i]); u.addScaledVector(_a, t * w[a]);
  }
  muscle() {
    const b = this.beh, P = this.p, g = this.gY, S = this.stand, F = this.fwd; b.t += H; const t = b.t;
    // the body's own frame as it is now
    _up.copy(P[I.chest]).sub(P[I.hips]); if (_up.lengthSq() < 1e-6) _up.set(0, 1, 0); else _up.normalize();
    _r.copy(P[I.thR]).sub(P[I.thL]); if (_r.lengthSq() < 1e-6) _r.set(1, 0, 0); else _r.normalize();
    _f.crossVectors(_up, _r); if (_f.lengthSq() < 1e-6) _f.copy(F); else _f.normalize();
    const hand = (h, x, y, z, s, a = I.chest) => this.driveOff(h, a, x, y, z, s);
    if (b.kind === "collapse") {
      if (t > 2.6) { this.beh = null; return; }
      // hips held over the feet for a beat so they fold down rather than topple like a plank
      if (t < 0.3) { const hm = S.home; this.drive(I.hips, hm.x, NaN, hm.z, 0.5); for (const n of ["knL", "knR"]) this.driveOff(I[n], I.hips, P[I.hips].x + F.x * 0.3, NaN, P[I.hips].z + F.z * 0.3, 0.35); }
      if (t > 0.3 && !this.lay) this.lieDown(Math.abs(b.dir.dot(F)) < 0.5 || Math.random() < 0.45 ? (b.side > 0 ? "right" : "left") : b.dir.dot(F) < 0 ? "back" : "front");
      // fencing response: one arm locks out stiff, the other curls in, fading as the tone goes
      if (b.fence && t > 0.08) {
        const s = t < 1.7 ? 0.55 : 0.55 * Math.max(0, 1 - (t - 1.7) / 0.9);
        const [shE, haE, shC, haC] = b.side > 0 ? [I.shR, I.haR, I.shL, I.haL] : [I.shL, I.haL, I.shR, I.haR];
        const L = this.armLen * 1.9, e = _l.copy(_f).multiplyScalar(0.8).addScaledVector(_up, 0.5).normalize();
        hand(haE, P[shE].x + e.x * L, NaN, P[shE].z + e.z * L, s, shE);
        hand(haC, P[shC].x + _up.x * 0.12 + _f.x * 0.12, NaN, P[shC].z + _up.z * 0.12 + _f.z * 0.12, s * 0.7, shC);
      }
      // a few involuntary twitches in the legs
      if (t > 0.7 && t < 2.0 && (b.twitch -= H) <= 0) {
        b.twitch = 0.18 + Math.random() * 0.35; const n = Math.random() < 0.5 ? I.anL : I.anR;
        this.kick(n, _a.set((Math.random() - 0.5) * 0.35, 0.12 + Math.random() * 0.18, (Math.random() - 0.5) * 0.35));
      }
      return;
    }
    // kneel
    const tA = b.ts, tB = tA + b.tk, end = tB + 1.4;
    if (t > end) { this.beh = null; return; }
    const hp = P[I.hips];
    // hands to the wound
    if (b.clutch) {
      const s = t < tB ? 0.45 : 0.45 * Math.max(0, 1 - (t - tB) / 1.4);
      const C = b.clutch === "neck" ? P[I.neck] : b.clutch === "gut" ? P[I.spine] : P[I.chest];
      const cx = C.x + _f.x * 0.13, cy = C.y + _f.y * 0.13 - (b.clutch === "neck" ? 0.02 : 0.04), cz = C.z + _f.z * 0.13;
      hand(I.haL, cx - _r.x * 0.04, cy, cz - _r.z * 0.04, s); hand(I.haR, cx + _r.x * 0.04, cy + 0.03, cz + _r.z * 0.04, s);
      hand(I.elL, NaN, C.y - 0.12, NaN, s * 0.3, I.shL); hand(I.elR, NaN, C.y - 0.12, NaN, s * 0.3, I.shR);
    }
    if (t < tA) {
      // the stagger: still up, a step back with the hit, hunching over it
      const k = t / tA, bx = S.home.x + b.dir.x * 0.35 * k, bz = S.home.z + b.dir.z * 0.35 * k;
      this.drive(I.hips, bx, g + S.hips * (1 - 0.08 * k), bz, 0.8);
      this.driveOff(I.chest, I.hips, hp.x + F.x * 0.06 * k, hp.y + S.torso * 0.6, hp.z + F.z * 0.06 * k, 0.7);
      this.driveOff(I.neck, I.hips, hp.x + F.x * 0.12 * k, hp.y + S.torso * 0.97, hp.z + F.z * 0.12 * k, 0.4);
      return;
    }
    if (t < tB) {
      // onto the knees: hips sink to thigh height, knees down in front, shins flat behind, chest folded forward, a sway
      const k = Math.min(1, (t - tA) / 0.38), kh = g + this.thigh * 0.95, sw = Math.sin((t - tA) * 3.1) * 0.05;
      this.drive(I.hips, NaN, g + S.hips + (kh - g - S.hips) * k, NaN, 0.9);
      for (const [kn, an, sd] of [[I.knL, I.anL, -1], [I.knR, I.anR, 1]]) {
        const sx = _r.x * sd * 0.12, sz = _r.z * sd * 0.12;
        this.driveOff(kn, I.hips, hp.x + F.x * 0.16 + sx, k > 0.6 ? g + 0.08 : NaN, hp.z + F.z * 0.16 + sz, 0.6);
        if (k > 0.5) this.driveOff(an, I.hips, hp.x - F.x * 0.28 + sx, g + 0.06, hp.z - F.z * 0.28 + sz, 0.45);
      }
      const lean = 0.25 + 0.2 * (t - tA) / b.tk;
      this.driveOff(I.chest, I.hips, hp.x + F.x * (lean * 0.6) + _r.x * sw, hp.y + S.torso * 0.55, hp.z + F.z * (lean * 0.6) + _r.z * sw, 0.7);
      this.driveOff(I.neck, I.hips, hp.x + F.x * lean + _r.x * sw * 1.5, hp.y + S.torso * 0.9, hp.z + F.z * lean + _r.z * sw * 1.5, 0.45);
      return;
    }
    // over they go: one push the way they fall, then limp
    if (!b.fell) {
      b.fell = true;
      const d = b.fall === "front" ? _a.copy(F) : b.fall === "back" ? _a.copy(F).negate() : _a.copy(_r).multiplyScalar(b.side);
      for (const n of ["chest", "neck", "top", "shL", "shR"]) this.kick(I[n], _b.copy(d).multiplyScalar(n === "top" ? 1.6 : 1.1).setY(-0.3));
    }
  }
  spin(v) {
    const k = Math.min(1, v / 18); if (k <= 0) return;
    let mx = 0, mz = 0; for (let i = 0; i < this.p.length; i++) { mx += this.p[i].x - this.o[i].x; mz += this.p[i].z - this.o[i].z; }
    const l = Math.hypot(mx, mz) || 1; _w.set(mx / l, 0, mz / l);
    for (const n of ["top", "neck", "chest", "shL", "shR"]) this.kick(I[n], _a.copy(_w).multiplyScalar(2.2 * k).setY(-1.6 * k));
    for (const n of ["anL", "anR", "toL", "toR"]) this.kick(I[n], _a.copy(_w).multiplyScalar(-1.8 * k).setY(1.8 * k));
  }
  // active Euphoria-style neuromuscular writhing while alive & disabled on the ground
  writhe(dt, injury) {
    if (!injury) return;
    this.sleep = 0; this.writhing = true;
    const P = this.p, t = this.t, gY = this.w.heightAt(P[I.hips].x, P[I.hips].z);
    // compute body frame
    _r.copy(P[I.thR]).sub(P[I.thL]); if (_r.lengthSq() < 1e-6) _r.set(1, 0, 0); else _r.normalize();
    _up.copy(P[I.chest]).sub(P[I.hips]); if (_up.lengthSq() < 1e-6) _up.set(0, 1, 0); else _up.normalize();
    _f.crossVectors(_up, _r).normalize();

    const pull = (idx, target, strength) => {
      _a.copy(target).sub(P[idx]);
      const d = _a.length();
      if (d > 0.02) this.kick(idx, _a.multiplyScalar(Math.min(strength, strength * d) * dt * 16));
    };

    // hands clutch the injured limb or gut
    const hurtPt = injury.zone === "legL" ? P[I.knL] : injury.zone === "legR" ? P[I.knR]
      : injury.zone === "armL" ? P[I.elL] : injury.zone === "armR" ? P[I.elR] : P[I.spine];
    const clutchL = injury.zone !== "armL", clutchR = injury.zone !== "armR";
    if (clutchL) pull(I.haL, hurtPt, 2.4);
    if (clutchR) pull(I.haR, hurtPt, 2.4);

    // sit up slightly / curl upper torso and lift head in pain, shaking head side to side
    const sitY = gY + 0.44 + Math.sin(t * 2.1) * 0.06;
    if (P[I.chest].y < sitY) this.kick(I.chest, _a.set(0, (sitY - P[I.chest].y) * 5.2 * dt * 16, 0));
    const headY = gY + 0.56 + Math.sin(t * 2.8) * 0.05;
    if (P[I.top].y < headY) this.kick(I.top, _a.set(Math.cos(t * 3.4) * 0.35 * dt * 16, (headY - P[I.top].y) * 4.5 * dt * 16, Math.sin(t * 3.4) * 0.35 * dt * 16));

    // roll shoulders gently in agony & draw injured knee up while bracing/kicking good leg
    const roll = Math.sin(t * 1.45) * (injury.rollDir || 1);
    this.kick(I.shL, _a.set(0, roll * 1.4 * dt * 16, 0));
    this.kick(I.shR, _a.set(0, -roll * 1.4 * dt * 16, 0));
    if (injury.zone === "legL" || injury.zone === "legR") {
      const hurtKn = injury.zone === "legL" ? I.knL : I.knR;
      const goodKn = injury.zone === "legL" ? I.knR : I.knL;
      const goodAn = injury.zone === "legL" ? I.anR : I.anL;
      if (P[hurtKn].y < gY + 0.34) this.kick(hurtKn, _a.set(0, 1.8 * dt * 16, 0));
      const kick = Math.sin(t * 2.6) * 0.8;
      this.kick(goodAn, _a.copy(_up).multiplyScalar(kick * dt * 16));
      if (P[goodKn].y < gY + 0.24) this.kick(goodKn, _a.set(0, 1.1 * dt * 16, 0));
    } else {
      // curl both knees in pain
      if (P[I.knL].y < gY + 0.3) this.kick(I.knL, _a.set(0, 1.4 * dt * 16, 0));
      if (P[I.knR].y < gY + 0.3) this.kick(I.knR, _a.set(0, 1.2 * dt * 16, 0));
    }
  }
  step(dt) {
    this.landingSpeed = 0;
    const m = Ragdoll.metrics;
    if (!m) return this.advance(dt);
    const start = performance.now();
    const result = this.advance(dt);
    m.cost += performance.now() - start;
    if (result) m.steps++; else if (this.sleep > 1.5) m.sleeping++;
    return result;
  }
  advance(dt) {
    this.t += dt; if (!this.writhing && !this.beh && this.sleep > 1.5 && !(this.ctl && this.ctl.awake())) return false;
    this.gY = this.w.heightAt(this.p[0].x, this.p[0].z);
    this.writhing = false;
    this.acc = Math.min(this.acc + dt, 0.1);
    let moved = 0, steps = 0;
    while (this.acc >= H) {
      this.acc -= H; steps++;
      // Save downward speeds before the constraints cancel them. A render
      // frame can contain several solver contacts with the same torso.
      const hipDrop = this.o[0].y - this.p[0].y;
      const chestDrop = this.o[2].y - this.p[2].y;
      const drag = this.drag || 0.996; this.drag = 0;
      this.dropV = Math.max(hipDrop, (this.dropV || 0) * 0.997);
      const spent = this.energy();
      for (let i = 0; i < this.p.length; i++) {
        const p = this.p[i], o = this.o[i], vx = (p.x - o.x) * drag, vy = (p.y - o.y) * drag, vz = (p.z - o.z) * drag;
        o.copy(p); p.x += vx; p.y += vy - 9.8 * H * H; p.z += vz;
        moved += vx * vx + vy * vy + vz * vz;
      }
      this.settle();
      if (Ragdoll.water) Ragdoll.water(this);   // floats (LGE: Pulse)
      if (this.beh) this.muscle();
      if (this.ctl?.on) { this.ctl.sub(); arsaStep(this, H); }
      this.lying();
      this.cars = Ragdoll.cars ? Ragdoll.cars(this.p[0].x, this.p[0].z, this) : null;
      this.pen.fill(0);
      const NI = Ragdoll.iter || this.iter;
      for (let it = 0; it < NI; it++) {
        for (const [a, b, L] of this.sticks) this.fix(a, b, L, 0);
        for (const [a, b, L] of this.mins) this.fix(a, b, L, 1);
        for (const [a, b, L] of this.bulk || NONE) this.apart(a, b, L);
        this.split(I.knL, I.knR, 1.45 * this.thigh); this.split(I.anL, I.anR, 2.1 * this.thigh);
        this.joints();
        for (let i = 0; i < this.p.length; i++) if (!this.gone[i]) this.collide(i, it === NI - 1);
      }
      if (this.t >= this.nextLanding && !(this.wet >= 4) && this.ctl?.state !== "rise") {
        let drop = Math.max(this.pen[0] ? hipDrop : 0, this.pen[2] ? chestDrop : 0);
        // a long drop is loud even when the legs take the worst of it
        if (this.dropV > 4 * H && (drop > 2.05 * H || hipDrop < 0.4 * this.dropV)) { drop = Math.max(drop, this.dropV * 0.6); this.dropV = 0; this.long = true; }
        if (drop > 2.05 * H) this.landingSpeed = Math.max(this.landingSpeed, drop / H);
      }
      this.tire(spent);
      // severed points ride on the stump they came off
      for (const [g, pv] of this.pin) { this.p[g].copy(this.p[pv]); this.o[g].copy(this.o[pv]); }
      // friction where they touch the ground: kinetic while sliding, caught and held once slow enough
      for (let i = 0; i < this.p.length; i++) {
        const d = this.pen[i]; if (d <= 0 || this.gone[i]) continue;
        const p = this.p[i], o = this.o[i], tx = p.x - o.x, tz = p.z - o.z, t = Math.hypot(tx, tz);
        if (t < MU_S * d + 2e-4) { p.x = o.x; p.z = o.z; }
        else { const k = Math.max(0, 1 - (MU_K * d + 1e-4) / t); p.x = o.x + tx * k; p.z = o.z + tz * k; }
      }
    }
    if (!this.sane()) { for (let i = 0; i < this.p.length; i++) { if (this.good && this.good[i]) this.p[i].copy(this.good[i]); this.o[i].copy(this.p[i]); } this.sleep = 2; return false; }
    if (!this.good) this.good = this.p.map((p) => p.clone()); else for (let i = 0; i < this.p.length; i++) this.good[i].copy(this.p[i]);
    if (this.landingSpeed) { this.nextLanding = this.t + (this.long ? 1 : .32); this.long = false; }
    if (steps > 0) this.sleep = moved / steps < (this.lay && this.lay.t > 5 && !this.ctl?.on ? 4e-6 : 2e-7) ? this.sleep + dt : 0;
    return true;
  }
  // what is moving in the body, and (fall) what dropping gave it this step: joules
  energy(fall = false) { let e = 0; for (let i = 0; i < this.p.length; i++) { if (this.gone[i]) continue; const p = this.p[i], o = this.o[i], x = p.x - o.x, y = p.y - o.y, z = p.z - o.z; e += (fall ? Math.max(0, -y) * 9.8 : (x * x + y * y + z * z) / (2 * H * H)) / this.im[i]; } return e; }
  /* someone going down can't throw themselves about: past what the drop gives them and what tired muscle can put in,
     the solver and the muscles may not speed them up. (On their feet, getting up, in water or against a car it's none
     of our business) */
  tire(before) {
    const s = this.ctl?.on ? this.ctl.state : "limp"; if (s === "balance" || s === "stood" || s === "rise" || s === "swim" || s === "air" || this.wet > 0 || (this.cars && this.cars.length)) return;
    if (this.p[0].y < this.gY + 0.45) for (let i = I.thL; i <= I.toR; i++) { const p = this.p[i], o = this.o[i]; if (p.y > this.gY + 0.4 && p.y > o.y) o.y += (p.y - o.y) * 0.5; }   // legs are heavy: they don't swing up over a body that's down
    const ke = this.energy(), over = ke - before - this.energy(true) - (s === "limp" && !(this.lay && this.lay.t < 2) ? 12 : 90) * H; if (over <= 0) return;
    const k = Math.sqrt(Math.max(0, 1 - over / (ke + 1e-6))); for (let i = 0; i < this.p.length; i++) this.o[i].lerp(this.p[i], 1 - k);
  }
  // joints resist: what moves differently on either side of one is evened out a little, momentum kept
  settle() {
    const P = this.p, O = this.o, w = this.im;
    for (const [a, b] of this.sticks) {
      const k = (a <= I.shR && b <= I.shR && a !== I.elL && b !== I.elL ? STIFF_TRUNK : STIFF) * H, A = P[a], B = P[b], Oa = O[a], Ob = O[b], m = k / (w[a] + w[b]);
      const dx = (B.x - Ob.x) - (A.x - Oa.x), dy = (B.y - Ob.y) - (A.y - Oa.y), dz = (B.z - Ob.z) - (A.z - Oa.z), give = 1 / (1 + (dx * dx + dy * dy + dz * dz) / GIVE), p = m * w[a] * give, q = m * w[b] * give;
      A.x += dx * p; A.y += dy * p; A.z += dz * p; B.x -= dx * q; B.y -= dy * q; B.z -= dz * q;
    }
  }
  sane() {
    const h = this.p[0]; if (!isFinite(h.x + h.y + h.z) || Math.abs(h.y) > 500) return false;
    for (const p of this.p) if (!isFinite(p.x + p.y + p.z) || p.distanceToSquared(h) > 9) return false;
    return true;
  }
  fix(a, b, L, minOnly) {
    const A = this.p[a], B = this.p[b], dx = B.x - A.x, dy = B.y - A.y, dz = B.z - A.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
    if (minOnly && d >= L) return;
    const wa = this.im[a], wb = this.im[b], k = (d - L) / d / (wa + wb);
    A.x += dx * k * wa; A.y += dy * k * wa; A.z += dz * k * wa; B.x -= dx * k * wb; B.y -= dy * k * wb; B.z -= dz * k * wb;
  }
  // flesh in the way: moved apart without being thrown apart (the last place moves too, so no speed comes of it)
  apart(a, b, L) {
    const A = this.p[a], B = this.p[b], dx = B.x - A.x, dy = B.y - A.y, dz = B.z - A.z, d2 = dx * dx + dy * dy + dz * dz; if (d2 >= L * L) return;
    const d = Math.sqrt(d2) || 1e-6, wa = this.im[a], wb = this.im[b], k = 0.5 * (d - L) / d / (wa + wb), Oa = this.o[a], Ob = this.o[b];
    A.x += dx * k * wa; A.y += dy * k * wa; A.z += dz * k * wa; B.x -= dx * k * wb; B.y -= dy * k * wb; B.z -= dz * k * wb;
    Oa.x += dx * k * wa; Oa.y += dy * k * wa; Oa.z += dz * k * wa; Ob.x -= dx * k * wb; Ob.y -= dy * k * wb; Ob.z -= dz * k * wb;
  }
  // anatomical joint constraints: one-way knee & elbow hinges, hip extension & shoulder cone limits, spine anti-hyperextension
  // legs only part so far: nobody lands in the splits (eased back along the ground, so a long stride isn't snapped shut and a foot isn't hung in the air by the other)
  split(a, b, L) {
    if (this.gone[a] || this.gone[b]) return;
    const A = this.p[a], B = this.p[b], d = A.distanceTo(B); if (d <= L) return;
    const k = 0.25 * (d - L) / d * 0.5; _a.copy(B).sub(A).setY(0).multiplyScalar(k); A.add(_a); this.o[a].add(_a); B.sub(_a); this.o[b].sub(_a);
  }
  joints() {
    const P = this.p;
    _r.copy(P[I.thR]).sub(P[I.thL]); if (_r.lengthSq() < 1e-6) _r.set(1, 0, 0); else _r.normalize();
    _up.copy(P[I.chest]).sub(P[I.hips]); if (_up.lengthSq() < 1e-6) _up.set(0, 1, 0); else _up.normalize();
    _f.crossVectors(_up, _r); if (_f.lengthSq() < 1e-6) _f.set(0, 0, 1); else _f.normalize();

    // (which way a knee bends is judged from the trunk: with twisted hips that can prop a dead leg up, so it lets go then)
    const bk = this.broken, slack = this.lay && this.lay.t > 0.8 && !this.ctl?.on;
    if (!bk.legL && !(slack && P[I.anL].y > P[I.knL].y + 0.12)) this.hinge(I.thL, I.knL, I.anL, 1);
    if (!bk.legR && !(slack && P[I.anR].y > P[I.knR].y + 0.12)) this.hinge(I.thR, I.knR, I.anR, 1);
    if (!bk.armL) this.hinge(I.shL, I.elL, I.haL, -1);
    if (!bk.armR) this.hinge(I.shR, I.elR, I.haR, -1);
    this.limitBack(I.thL, I.knL, .42 * this.thigh, .55);
    this.limitBack(I.thR, I.knR, .42 * this.thigh, .55);
    this.limitBack(I.shL, I.elL, .58 * this.armLen, .45);
    this.limitBack(I.shR, I.elR, .58 * this.armLen, .45);
    this.limitBack(I.hips, I.spine, .14, .4);
  }
  // Every internal correction has an equal and opposite reaction. Moving
  // just the knee or elbow lets a folded body accelerate across the road.
  hinge(a, m, b, sign) {
    const A = this.p[a], M = this.p[m], B = this.p[b], w = this.im;
    _l.copy(B).sub(A);
    const t = Math.max(0, Math.min(1, _a.copy(M).sub(A).dot(_l) / (_l.lengthSq() || 1e-6)));
    const d = _a.addScaledVector(_l, -t).dot(_f);
    if (d * sign >= 0) return;
    const u = 1 - t, k = -.65 * d / (w[m] + u*u*w[a] + t*t*w[b]);
    M.addScaledVector(_f, k*w[m]);
    A.addScaledVector(_f, -u*k*w[a]);
    B.addScaledVector(_f, -t*k*w[b]);
  }
  limitBack(a, b, limit, stiffness) {
    const A = this.p[a], B = this.p[b], w = this.im;
    const d = _a.copy(B).sub(A).dot(_f) + limit;
    if (d >= 0) return;
    const k = -d * stiffness / (w[a] + w[b]);
    B.addScaledVector(_f, k*w[b]);
    A.addScaledVector(_f, -k*w[a]);
  }
  collide(i, last) {
    const p = this.p[i], r = this.rad[i], g = this.w.heightAt(p.x, p.z) + r;
    if (p.y < g) { this.pen[i] = Math.max(this.pen[i], g - p.y); p.y = g; }
    else if (p.y < g + 0.004) this.pen[i] = Math.max(this.pen[i], 9.8 * H * H);
    _a.copy(p); this.w.grid.resolve(_a, r, p.y, 0.1, skipCar); p.x = _a.x; p.z = _a.z;
    if (this.cars) for (const c of this.cars) {
      const S = c.S, sn = Math.sin(c.a), cs = Math.cos(c.a), dx = p.x - c.x, dz = p.z - c.z, lx = dx * cs - dz * sn, lz = dx * sn + dz * cs, ly = p.y - (c.y || 0);
      const hw = S.hw + r, hl = S.hl + r; if (Math.abs(lx) > hw || Math.abs(lz) > hl) continue;
      const top = roofAt(c.m, Math.max(-S.hl, Math.min(S.hl, lz))) + r * 0.5; if (ly > top || ly < c.m.clear - 0.1) continue;
      const px = hw - Math.abs(lx), pz = hl - Math.abs(lz), py = top - ly;
      const vx = (c.vx || 0) + (c.om || 0) * dz, vz = (c.vz || 0) - (c.om || 0) * dx, o = this.o[i];
      if (py < px && py < pz) { p.y += py; this.pen[i] = Math.max(this.pen[i], Math.min(py, 0.02) * 0.6); o.x += ((p.x - o.x) - vx * H) * 0.25; o.z += ((p.z - o.z) - vz * H) * 0.25; }
      else if (px < pz) { const s = Math.sign(lx) || 1; p.x += s * px * cs; p.z -= s * px * sn; const vn = vx * cs - vz * sn, pv = ((p.x - o.x) * cs - (p.z - o.z) * sn) / H; if ((pv - vn) * s < 0) { o.x += (pv - vn) * H * cs; o.z -= (pv - vn) * H * sn; } }
      else { const s = Math.sign(lz) || 1; p.x += s * pz * sn; p.z += s * pz * cs; const vn = vx * sn + vz * cs, pv = ((p.x - o.x) * sn + (p.z - o.z) * cs) / H; if ((pv - vn) * s < 0) { o.x += (pv - vn) * H * sn; o.z += (pv - vn) * H * cs; } }
    }
  }
  // turn the skeleton to match all 19 points (including articulated spine & chest!)
  pose(headless = false) {
    const m = Ragdoll.metrics;
    if (!m) return this.applyPose(headless);
    const start = performance.now();
    this.applyPose(headless);
    const elapsed = performance.now() - start;
    m.cost += elapsed;
    m.poseCost += elapsed;
  }
  applyPose(headless) {
    if (!this.sane()) return;
    const B = this.B, P = this.p, d = (a, b) => _T.copy(P[I[b]]).sub(P[I[a]]).normalize();
    const want = basis(P[I.hips], P[I.spine], P[I.thL], P[I.thR], _m1);
    const have = basis(wpos(B.hips, _A), wpos(B.spine, _B), wpos(B.legL[0], _C), wpos(B.legR[0], _D), _m2);
    _q.setFromRotationMatrix(want.multiply(have.transpose()));
    turnWorld(B.hips, _q);
    const par = B.hips.parent; _E.copy(P[I.hips]); par.worldToLocal(_E); B.hips.position.copy(_E); B.hips.updateMatrixWorld(true);
    point(B.spine, B.chest, d("spine", "chest"));
    point(B.chest, B.neck, d("chest", "neck"));
    point(B.neck, B.head, d("neck", "top"));
    if (headless) B.head.scale.setScalar(0.001);
    for (const b of this.cutBones) b.scale.setScalar(0.001);
    this.poseLimb(B.armL, I.shL, true);
    this.poseLimb(B.armR, I.shR, true);
    this.poseLimb(B.legL, I.thL, false);
    this.poseLimb(B.legR, I.thR, false);
    groundPose(B, this.w);
  }
  poseLimb(chain, index, arm) {
    // Retarget from each actual joint. The rendered shoulder and hip can
    // differ from the solver anchors after the spine has twisted.
    for (let j = 0; j < 3; j++) {
      const a = chain[j], b = chain[j + 1];
      const base = wpos(a, _C), tip = wpos(b, _D);
      const len = base.distanceTo(tip);
      if (len < 1e-5) continue;
      const fingers = arm && j === 2;
      const target = fingers ? tip : this.p[index + j + 1];
      const dir = _T.subVectors(target, base);
      if (dir.lengthSq() < 1e-8) continue;
      dir.normalize();
      // The hand extends beyond the wrist particle. Flatten the palm
      // near contact and leave room for the distal finger segments.
      const reach = fingers ? Math.max(.19, len) : len;
      const floor = this.w.heightAt(target.x, target.z);
      const clearance = fingers ? .05 : this.rad[index + j + 1];
      const minY = Math.min(.99, (floor + clearance - base.y) / reach);
      if (dir.y < minY) {
        dir.y = 0;
        if (dir.lengthSq() < 1e-8) dir.copy(this.fwd);
        dir.setLength(Math.sqrt(1 - minY * minY)).y = minY;
      }
      point(a, b, dir);
    }
  }
}
const _m1 = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
function basis(hips, upPt, l, r, m) {
  _y.copy(upPt).sub(hips);
  if (_y.lengthSq() < 1e-6) _y.set(0, 1, 0); else _y.normalize();
  _x.copy(r).sub(l); _x.addScaledVector(_y, -_x.dot(_y));
  if (_x.lengthSq() < 1e-6) _x.set(1, 0, 0); else _x.normalize();
  _z.crossVectors(_x, _y);
  if (_z.lengthSq() < 1e-6) _z.set(0, 0, 1); else _z.normalize();
  return m.makeBasis(_x, _y, _z);
}
