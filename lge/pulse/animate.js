/* LGE: Pulse — procedural animation (pulse/animate.js). No trained models, no AI: springs, timers and noise.

   The other half of LGE: Pulse (pulse/ragdoll.js is the physics half). An Animator sits on top of a game's own clips
   and makes a standing or walking person look alive and react to what happens to them:

   - Breathing:     rate and depth from exertion (it lingers after a run), fear, pain and blood loss; the chest lifts,
                    the shoulders rise a touch, the head stays level.
   - Idle:          the weight goes from one leg to the other every few seconds (the free knee relaxes, the feet stay
                    planted); the eyes wander (head and neck saccades); now and then a fidget: a shoulder roll, a neck
                    stretch, a back stretch, a look over the shoulder, a look at the wrist. Each person gets their own
                    seed: posture, how restless they are, how often they look around.
   - Moving:        the head leads a turn, the body leans into it, a lean on speeding up and a lean back on slowing.
   - Hurt:          from LGE: Pulse Injuries: a hunch with pain, a lean off a hurt leg, a hurt arm held in, a hand to a
                    torso wound, shaking with pain and blood loss.
   - Afraid:        knees soft, head down between the shoulders, a fast scan of the surroundings.
   - Reactions:     hits, shoves and startles are impulses on damped springs (torso, head, each arm, each knee), so a
                    round to the shoulder twists the body and throws the arm back, a leg hit buckles that knee, a shove
                    rocks them, and it all settles back on its own.

   Rules: everything is a change on top of the pose the mixer just wrote (a bone the clips don't animate is put back
   first, so it never piles up). Call update() every frame (the timers and
   springs run on); pass apply: true only on a frame the mixer rewrote the bones, or the pose piles up. Rotations are
   in the person's own frame (x left, y up, z forward, from the group), so any rig works through the bone map:
   { hips, spine, chest, neck, head, armL: [upper, lower, ...], armR, legL: [upper, lower, ...], legR }.
   Nothing allocates per frame. */
import * as THREE from "three";

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const ss = (a, b, x) => { const u = clamp((x - a) / (b - a)); return u * u * (3 - 2 * u); };
const bell = (x) => (x <= 0 || x >= 1 ? 0 : Math.sin(Math.PI * x) ** 2);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const toward = (v, to, rate, dt) => v + (to - v) * (1 - Math.exp(-rate * dt));
function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// the bones, parent first (a bone is turned after its parents, so it picks their turn up)
const HIPS = 0, SPINE = 1, CHEST = 2, NECK = 3, HEAD = 4, UAL = 5, LAL = 6, UAR = 7, LAR = 8, ULL = 9, LLL = 10, ULR = 11, LLR = 12, NB = 13;
const ORDER = [HIPS, ULL, LLL, ULR, LLR, SPINE, CHEST, UAL, LAL, UAR, LAR, NECK, HEAD];
// spring channels: torso pitch/roll/yaw, head pitch/roll/yaw, each arm's swing, each knee, the shoulders (flinch)
const TP = 0, TR = 1, TY = 2, HP = 3, HR = 4, HY = 5, AL = 6, AR = 7, KL = 8, KR = 9, SH = 10, NS = 11;
const STIFF = new Float32Array([60, 60, 55, 110, 110, 90, 45, 45, 70, 70, 80]);
const DAMP = new Float32Array([0.32, 0.32, 0.38, 0.28, 0.3, 0.35, 0.3, 0.3, 0.5, 0.5, 0.6]).map((z, i) => 2 * z * Math.sqrt(STIFF[i]));
// how much of a hit each part takes, by zone: [torso, head, arms, knees]
const ZONE = {
  head: [0.35, 1.5, 0.25, 0.15], neck: [0.5, 1.1, 0.25, 0.15], chest: [1, 0.5, 0.35, 0.2], pelvis: [0.6, 0.3, 0.3, 0.45],
  armL: [0.35, 0.3, 0.3, 0.1], armR: [0.35, 0.3, 0.3, 0.1], legL: [0.3, 0.2, 0.3, 0.2], legR: [0.3, 0.2, 0.3, 0.2], bump: [0.7, 0.35, 0.4, 0.25]
};
const FIDGETS = [1.4, 2.2, 2.0, 1.8, 2.0];   // shoulder roll, neck stretch, back stretch, over the shoulder, a look at the wrist (secs)

const _ax = new THREE.Vector3(), _q = new THREE.Quaternion(), _p = new THREE.Quaternion();

export class Animator {
  /* group: the person's root (rotation.y is where they face); B: the bone map above; seed: any integer */
  constructor(group, B, seed = 1) {
    this.g = group;
    this.bones = [B.hips, B.spine, B.chest, B.neck, B.head, B.armL[0], B.armL[1], B.armR[0], B.armR[1], B.legL[0], B.legL[1], B.legR[0], B.legR[1]];
    this.ok = this.bones.every(Boolean);
    this.rnd = mulberry(seed * 2654435761);
    const r = this.rnd;
    this.slouch = 0.01 + r() * 0.07; this.tilt = (r() - 0.5) * 0.08; this.restless = 0.6 + r() * 0.9; this.curious = 0.6 + r() * 0.8;
    this.n1 = r() * 6.28; this.n2 = r() * 6.28; this.n3 = r() * 6.28;
    this.acc = new Float32Array(NB * 3);
    this.base = new Float64Array(NB * 4); this.res = new Float64Array(NB * 4); this.wrote = false;
    this.x = new Float32Array(NS); this.v = new Float32Array(NS);
    this.reset();
  }
  // back to calm (after a ragdoll hands back, or a respawn)
  reset() {
    this.x.fill(0); this.v.fill(0); this.wrote = false;
    this.t = 0; this.yaw = null; this.spd = 0; this.yr = 0; this.ac = 0; this.idle = 1; this.fear = 0; this.exert = 0; this.lookK = 0;
    this.ph = this.rnd() * 6.28; this.flash = 0;
    this.ws = 0; this.wsV = 0; this.wsTo = (this.rnd() - 0.5) * 1.2; this.wsT = 1 + this.rnd() * 3;
    this.gy = 0; this.gp = 0; this.gyV = 0; this.gpV = 0; this.gyTo = 0; this.gpTo = 0; this.gzT = 0.5 + this.rnd() * 2;
    this.fid = -1; this.fidT = 0; this.fidS = 1; this.fidIn = (5 + this.rnd() * 10) / this.restless;
  }
  // leaving the layer (out of range, over the cap, Pulse switched off): take back what is still applied, so a bone
  // the clips don't animate isn't left holding the last pose
  release() {
    if (!this.wrote) return;
    const Q = this.base, W = this.res;
    for (let b = 0; b < NB; b++) {
      const q = this.bones[b].quaternion, k = b * 4;
      if (q.x === W[k] && q.y === W[k + 1] && q.z === W[k + 2] && q.w === W[k + 3]) q.set(Q[k], Q[k + 1], Q[k + 2], Q[k + 3]);
    }
    this.wrote = false;
  }
  // into the person's own frame: (dx, dz) a direction in the world, returns the lateral (x, left) and forward (z) parts
  local(dx, dz) {
    const y = this.g.rotation.y, s = Math.sin(y), c = Math.cos(y);
    return [dx * c - dz * s, dx * s + dz * c];
  }
  /* a hit that doesn't floor them. (dx, dz): the way it pushes (world), zone: where it lands, k: how hard (0..1.5) */
  hit(dx, dz, zone = "chest", k = 1) {
    if (!this.ok) return;
    const [lx, lz] = this.local(dx, dz), L = Math.hypot(lx, lz) || 1, x = lx / L, z = lz / L;
    const w = ZONE[zone] || ZONE.chest, J = clamp(k, 0, 1.5) * 6, r = this.rnd, v = this.v;
    const sp = zone === "pelvis" ? -0.6 : 1;   // a push at the hips swings them under, the shoulders go the other way
    v[TP] += z * J * w[0] * sp; v[TR] -= x * J * w[0] * sp;
    v[TY] += (zone === "armL" ? 1 : zone === "armR" ? -1 : (r() - 0.5) * 0.6) * -z * J * 0.8 * w[0];
    v[HP] += z * J * w[1] + (zone === "bump" ? 0 : J * 0.15); v[HR] -= x * J * w[1]; v[HY] += (r() - 0.5) * J * w[1] * 0.8;
    const thrown = -z * J * 1.6;   // the arm on the side it lands is thrown back
    v[AL] += zone === "armL" ? thrown : (-z * 0.3 + (r() - 0.5) * 0.4) * J * w[2];
    v[AR] += zone === "armR" ? thrown : (-z * 0.3 + (r() - 0.5) * 0.4) * J * w[2];
    if (zone === "legL" || zone === "legR") {   // that knee goes, the body drops toward it
      const left = zone === "legL";
      v[left ? KL : KR] += J * 1.6; v[TR] += (left ? -1 : 1) * J * 0.5;
    } else { v[KL] += J * w[3] * 0.5; v[KR] += J * w[3] * 0.5; }
    if (zone !== "bump") { v[SH] += J * 0.9; this.flash = Math.max(this.flash, clamp(k)); }
  }
  // a shove or a brush past: a rock, no flinch
  bump(dx, dz, k = 0.5) { this.hit(dx, dz, "bump", clamp(k) * 0.5); }
  // a bang nearby: shoulders up, head in
  startle(k = 1) { const J = clamp(k) * 6; this.v[SH] += J; this.v[HP] += J * 0.3; this.v[AL] -= J * 0.2; this.v[AR] -= J * 0.2; }
  // still moving from a reaction?
  get busy() { let e = 0; for (let i = 0; i < NS; i++) e += Math.abs(this.x[i]) + Math.abs(this.v[i]) * 0.1; return e > 0.01; }

  /* every frame. s: { speed (m/s), exert (0..1, extra), fear (0..1), inj (Injuries or null), looking (something else
     turns the head), busy (the arms are posed by something else), apply (the mixer rewrote the bones this frame) } */
  update(dt, s) {
    if (!this.ok) return;
    dt = Math.min(Math.max(dt, 0), 0.1); this.t += dt;
    const r = this.rnd, t = this.t, yaw = this.g.rotation.y, spd = s.speed || 0;
    if (dt > 0) {
      const yr = this.yaw === null ? 0 : wrap(yaw - this.yaw) / dt;
      this.yr = toward(this.yr, clamp(yr, -6, 6), 8, dt);
      this.ac = toward(this.ac, clamp((spd - this.spd) / dt, -12, 12), 6, dt);
    }
    this.yaw = yaw; this.spd = spd;
    this.idle = toward(this.idle, 1 - ss(0.15, 0.9, spd), 4, dt);
    this.fear = toward(this.fear, clamp(s.fear || 0), s.fear > this.fear ? 6 : 0.8, dt);
    const ex = clamp(spd / 5 + (s.exert || 0));
    this.exert = ex > this.exert ? toward(this.exert, ex, 1.5, dt) : toward(this.exert, ex, 0.12, dt);   // out of breath for a while after a run
    this.lookK = toward(this.lookK, s.looking ? 1 : 0, 6, dt);
    this.flash *= Math.exp(-dt / 0.6);
    const inj = s.inj, P = inj && inj.part, pain = inj ? clamp(inj.pain * 0.7) : 0, blood = inj ? clamp(inj.blood * 3) : 0;
    const idle = this.idle, fear = this.fear, free = !s.busy;

    // springs (two half steps when the frame is long: they stay stable)
    const n = dt > 1 / 45 ? Math.ceil(dt * 60) : 1, h = dt / n, x = this.x, v = this.v;
    for (let k = 0; k < n; k++) for (let i = 0; i < NS; i++) { v[i] += (-STIFF[i] * x[i] - DAMP[i] * v[i]) * h; x[i] = clamp(x[i] + v[i] * h, -0.9, 0.9); }

    // weight from leg to leg
    if ((this.wsT -= dt) <= 0) {
      this.wsTo = (this.ws > 0 ? -1 : 1) * (0.4 + r() * 0.6); if (r() < 0.25) this.wsTo *= 0.2;
      this.wsT = fear > 0.4 ? 1.2 + r() * 2 : (4 + r() * 5) / this.restless;
    }
    // where the eyes go
    if ((this.gzT -= dt) <= 0) {
      const wide = 0.25 + 0.4 * this.curious + fear * 0.5;
      if (r() < 0.35 && fear < 0.4) { this.gyTo = 0; this.gpTo = 0; } else { this.gyTo = (r() * 2 - 1) * wide; this.gpTo = -0.1 + r() * 0.24; }
      this.gzT = fear > 0.4 ? 0.35 + r() * 1.1 : (0.8 + r() * 3.4) / this.curious;
    }
    for (let k = 0; k < n; k++) {
      this.wsV += (12 * (this.wsTo - this.ws) - 7 * this.wsV) * h; this.ws += this.wsV * h;
      this.gyV += (90 * (this.gyTo - this.gy) - 19 * this.gyV) * h; this.gy += this.gyV * h;
      this.gpV += (90 * (this.gpTo - this.gp) - 19 * this.gpV) * h; this.gp += this.gpV * h;
    }
    // a fidget now and then, standing about with nothing else on
    const calm = idle > 0.8 && free && !s.looking && fear < 0.3 && pain < 0.4;
    if (this.fid >= 0) { this.fidT += dt; if (this.fidT >= FIDGETS[this.fid]) this.fid = -1; }
    else if (calm && (this.fidIn -= dt) <= 0) {
      const p = r(); this.fid = p < 0.25 ? 0 : p < 0.45 ? 1 : p < 0.6 ? 2 : p < 0.85 ? 3 : 4;
      this.fidT = 0; this.fidS = r() < 0.5 ? -1 : 1; this.fidIn = (7 + r() * 12) / this.restless;
    }
    // breathing
    this.ph += dt * 6.283 * (0.24 + this.exert * 0.45 + fear * 0.2 + pain * 0.12 + blood * 0.2);
    if (!s.apply) return;

    const A = this.acc; A.fill(0);
    const add = (b, ax, ay, az) => { A[b * 3] += ax; A[b * 3 + 1] += ay; A[b * 3 + 2] += az; };
    const amp = 0.018 + this.exert * 0.035 + fear * 0.01 + blood * 0.015, br = Math.sin(this.ph + 0.25 * Math.sin(this.ph)) * amp;
    add(CHEST, -br * 0.6, 0, 0); add(SPINE, -br * 0.3, 0, 0); add(NECK, br * 0.4, 0, 0); add(HEAD, br * 0.5, 0, 0);
    add(UAL, 0, 0, br * 0.4); add(UAR, 0, 0, -br * 0.4);
    // their own way of standing
    add(CHEST, this.slouch * idle * 0.6, 0, 0); add(HEAD, -this.slouch * idle * 0.3, 0, this.tilt * idle);
    // weight shift: the hips roll over the standing leg, the other knee goes soft, the chest stays over it all
    const ws = this.ws * idle * (1 - fear * 0.5);
    add(HIPS, 0, ws * 0.03, ws * 0.045); add(SPINE, 0, 0, -ws * 0.03); add(CHEST, 0, 0, -ws * 0.02);
    const relL = clamp(-ws) * 0.07, relR = clamp(ws) * 0.07;
    add(ULL, -relL, 0, 0); add(LLL, relL * 2, 0, 0); add(ULR, -relR, 0, 0); add(LLR, relR * 2, 0, 0);
    // eyes and head: wandering when nothing else has the head, leading a turn
    const gw = (0.35 + 0.65 * idle) * (1 - this.lookK);
    const lead = clamp(this.yr * 0.16, -0.4, 0.4) * (1 - this.lookK);
    add(NECK, this.gp * 0.3 * gw, (this.gy * 0.35) * gw + lead * 0.4, 0); add(HEAD, this.gp * 0.7 * gw, this.gy * 0.65 * gw + lead * 0.6, 0);
    add(CHEST, 0, this.yr * 0.025, 0);
    // moving: lean into a turn, lean with the speed change
    const mv = 1 - idle;
    add(SPINE, clamp(this.ac * 0.025, -0.1, 0.12) * mv, 0, -clamp(spd * this.yr * 0.02, -0.12, 0.12) * mv);
    // fidgets
    if (this.fid >= 0) {
      const d = FIDGETS[this.fid], u = this.fidT / d, e = bell(u), sd = this.fidS;
      if (this.fid === 0) { const a = Math.sin(u * 6.283); add(UAL, 0.06 * a * e, 0, -0.09 * e); add(UAR, 0.06 * Math.sin(u * 6.283 + 0.7) * e, 0, 0.09 * e); add(CHEST, -0.04 * e, 0, 0); }
      else if (this.fid === 1) { add(HEAD, 0.12 * e, 0, 0.3 * e * Math.sin(u * 6.283) * sd); add(NECK, 0.05 * e, 0, 0); }
      else if (this.fid === 2) { add(CHEST, -0.14 * e, 0, 0); add(SPINE, -0.06 * e, 0, 0); add(HEAD, -0.12 * e, 0, 0); add(UAL, 0.22 * e, 0, 0.1 * e); add(UAR, 0.22 * e, 0, -0.1 * e); }
      else if (this.fid === 3) { add(HIPS, 0, sd * 0.05 * e, 0); add(CHEST, 0, sd * 0.25 * e, 0); add(NECK, 0, sd * 0.35 * e, 0); add(HEAD, 0.05 * e, sd * 0.45 * e * (1 - this.lookK), 0); }
      else { add(UAL, -0.35 * e, 0, -0.18 * e); add(LAL, -0.9 * e, 0, -0.4 * e); add(HEAD, 0.32 * e, 0.22 * e, 0); add(NECK, 0.1 * e, 0.08 * e, 0); }
    }
    // hurt
    if (inj) {
      const torso = Math.max(P.chest.dmg, P.pelvis.dmg), hunch = clamp(pain * 0.15 + torso * 0.25 + blood * 0.2, 0, 0.35);
      add(CHEST, hunch * 0.6, 0, 0); add(SPINE, hunch * 0.4, 0, 0); add(HEAD, -hunch * 0.3, 0, 0);
      const legs = clamp(P.legL.dmg + P.legL.frac, 0, 1) - clamp(P.legR.dmg + P.legR.frac, 0, 1);
      add(SPINE, 0, 0, legs * 0.08 * idle);   // off the bad leg
      if (free) {
        const hl = clamp(P.armL.dmg + P.armL.frac), hr = clamp(P.armR.dmg + P.armR.frac);
        add(UAL, -hl * 0.1, 0, -hl * 0.12); add(LAL, -hl * 0.35, 0, 0);
        add(UAR, -hr * 0.1, 0, hr * 0.12); add(LAR, -hr * 0.35, 0, 0);
        const guard = clamp((torso - 0.2) * 2) * idle, useR = hr <= hl;   // a hand to the body wound
        if (guard > 0) { if (useR) { add(UAR, -0.35 * guard, 0, 0.15 * guard); add(LAR, -1.0 * guard, 0, 0); } else { add(UAL, -0.35 * guard, 0, -0.15 * guard); add(LAL, -1.0 * guard, 0, 0); } }
      }
    }
    const tr = pain * 0.012 + blood * 0.015 + this.flash * 0.01 + fear * 0.004;
    if (tr > 0.0005) {
      const a = Math.sin(t * 23.1 + this.n1) * 0.6 + Math.sin(t * 31.7 + this.n2) * 0.4, b = Math.sin(t * 19.3 + this.n3) * 0.6 + Math.sin(t * 27.9 + this.n1) * 0.4;
      add(CHEST, tr * a, 0, tr * b * 0.5); add(HEAD, tr * b, tr * a * 1.5, 0);
      if (free) { add(UAL, 0, 0, tr * b * 2); add(UAR, 0, 0, -tr * a * 2); }
    }
    // afraid: knees soft, head down, shoulders up
    if (fear > 0.01) {
      const f = fear * (0.5 + 0.5 * idle);
      add(NECK, 0.12 * f, 0, 0); add(CHEST, 0.08 * f, 0, 0); add(HEAD, -0.06 * f, 0, 0);
      add(ULL, -0.08 * f * idle, 0, 0); add(LLL, 0.16 * f * idle, 0, 0); add(ULR, -0.08 * f * idle, 0, 0); add(LLR, 0.16 * f * idle, 0, 0);
      if (free) { add(UAL, -0.08 * f, 0, -0.06 * f); add(UAR, -0.08 * f, 0, 0.06 * f); }
    }
    // reactions (the springs)
    add(SPINE, x[TP] * 0.45, x[TY] * 0.4, x[TR] * 0.45); add(CHEST, x[TP] * 0.55, x[TY] * 0.6, x[TR] * 0.55);
    add(NECK, x[HP] * 0.3 + x[SH] * 0.2, x[HY] * 0.3, x[HR] * 0.3); add(HEAD, x[HP] * 0.7 - x[SH] * 0.1, x[HY] * 0.7, x[HR] * 0.7);
    add(UAL, x[AL], 0, -x[SH] * 0.15); add(UAR, x[AR], 0, x[SH] * 0.15);
    add(ULL, -x[KL] * 0.5, 0, 0); add(LLL, Math.max(0, x[KL]), 0, 0); add(ULR, -x[KR] * 0.5, 0, 0); add(LLR, Math.max(0, x[KR]), 0, 0);
    // the hips' turn stays out of the legs (feet planted)
    A[ULL * 3] -= A[HIPS * 3]; A[ULL * 3 + 1] -= A[HIPS * 3 + 1]; A[ULL * 3 + 2] -= A[HIPS * 3 + 2];
    A[ULR * 3] -= A[HIPS * 3]; A[ULR * 3 + 1] -= A[HIPS * 3 + 1]; A[ULR * 3 + 2] -= A[HIPS * 3 + 2];
    const Q = this.base, W = this.res;
    for (let i = 0; i < NB; i++) {
      const b = ORDER[i], q = this.bones[b].quaternion, k = b * 4;
      // a bone the clips left alone since last time still holds what was written here: start from what it was before
      if (this.wrote && q.x === W[k] && q.y === W[k + 1] && q.z === W[k + 2] && q.w === W[k + 3]) q.set(Q[k], Q[k + 1], Q[k + 2], Q[k + 3]);
      Q[k] = q.x; Q[k + 1] = q.y; Q[k + 2] = q.z; Q[k + 3] = q.w;
      this.turn(this.bones[b], A[b * 3], A[b * 3 + 1], A[b * 3 + 2]);
      W[k] = q.x; W[k + 1] = q.y; W[k + 2] = q.z; W[k + 3] = q.w;
    }
    this.wrote = true;
  }
  // turn bone b by the rotation vector (ax, ay, az) in the person's frame (from the group, so the world doesn't matter)
  turn(b, ax, ay, az) {
    const ang = Math.hypot(ax, ay, az); if (ang < 1e-5) return;
    _p.identity(); for (let o = b.parent; o && o !== this.g; o = o.parent) _p.premultiply(o.quaternion);
    _q.setFromAxisAngle(_ax.set(ax / ang, ay / ang, az / ang), ang);
    b.quaternion.premultiply(_p).premultiply(_q).premultiply(_p.conjugate());
  }
}
