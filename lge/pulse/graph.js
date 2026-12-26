/* LGE: Pulse — the animation graph (pulse/graph.js). Plays authored clips and mixes them the way bodies move.

   - Moving:       walks and runs are blended by speed with their footfalls lined up, so a heel never lands in the middle
                   of the other clip's stride. Walking and running are two families: people don't half run.
   - Changing:     any switch is inertialized. Only the new clip is read; what is left of the old motion (its offset and its
                   speed, joint by joint) dies away on top. No cross-fades, no double sampling, no floating arms.
   - Layers:       a clip on part of the body (a punch or a gesture over a walk), with per-bone weights.
   - Carriage:     how someone holds themselves (old, heavy, sad ...), a fixed change on top; and how loose their arms are.
   - Mirroring:    any clip can be played left for right.

   LGE: Pulse's Animator (pulse/animate.js) goes on top for breath, looks, leans and flinches. Nothing here needs three.js:
   a pose is a Float32Array, and write() hands it to any bones with .quaternion and .position. No objects are made per tick.

   Bones are parent first: root, three of spine, neck, head, then for each side clavicle, upper arm, forearm, wrist, then
   for each side thigh, shin, foot, toes. x is left, y up, z forward. */
export const NB = 22, NF = 30;
const K = 1 / 16384, L_ARM = 6, R_ARM = 10, L_LEG = 14, R_LEG = 18;
const FLIP = Uint8Array.from({ length: NB }, (_, i) => (i < 6 ? i : i < 14 ? (i < 10 ? i + 4 : i - 4) : i < 18 ? i + 4 : i - 4));
export const MASKS = {   // how much of each bone a layer takes
  all: new Float32Array(NB).fill(1),
  upper: Float32Array.from([0, 0.35, 0.7, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0]),
  arms: Float32Array.from([0, 0, 0.15, 0.3, 0.6, 0.6, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0]),
  armL: Float32Array.from([0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  armR: Float32Array.from([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0])
};

export class Pose { constructor() { this.q = new Float32Array(NB * 4); this.p = new Float32Array(3); this.f = new Float32Array(NF); for (let i = 3; i < NB * 4; i += 4) this.q[i] = 1; } copy(o) { this.q.set(o.q); this.p.set(o.p); this.f.set(o.f); return this; } }

export class Clips {
  constructor(buffer) {   // an ArrayBuffer of motion.bin
    const v = new DataView(buffer), n = v.getUint32(4, true); if (v.getUint32(0, true) !== 0x314d474c) throw new Error("not a motion file");
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, n))), at = 8 + n, m = v.getUint32(at, true);
    this.q = new Int16Array(buffer, at + 4, m); this.c = new Int8Array(buffer, at + 4 + m * 2); this.hip = head.hip; this.bones = head.bones; this.list = head.clips; this.styles = {};
    for (const [name, c] of Object.entries(head.clips)) { c.name = name; c.at = new Uint32Array(NB); let o = c.q; for (let b = 0; b < NB; b++) { c.at[b] = o; o += (c.still[b] ? 1 : c.n) * 4; } }
    for (const [name, s] of Object.entries(head.styles)) { const q = new Float32Array(NB * 4); s.forEach((x, i) => q.set(x || [0, 0, 0, 1], i * 4)); this.styles[name] = q; }
  }
  has(name) { return name in this.list; }

  // the pose of a clip at u (0..1 through it), optionally left for right
  sample(clip, u, out, mirror = false) {
    const n = clip.n, D = this.q, x = clip.loop ? (u - Math.floor(u)) * n : Math.min(1, Math.max(0, u)) * (n - 1); let i = Math.floor(x), j = i + 1; const k = x - i; if (clip.loop) { if (i >= n) i = 0; if (j >= n) j = 0; } else if (j >= n) j = n - 1;
    const Q = out.q; let a, b;
    for (let s = 0; s < NB; s++) {
      a = clip.at[s]; b = a; if (!clip.still[s]) { b = a + j * 4; a += i * 4; }
      const t = (mirror ? FLIP[s] : s) * 4, ax = D[a], ay = D[a + 1], az = D[a + 2], aw = D[a + 3]; let bx = D[b], by = D[b + 1], bz = D[b + 2], bw = D[b + 3]; if (ax * bx + ay * by + az * bz + aw * bw < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; }
      const x0 = ax + (bx - ax) * k, y0 = ay + (by - ay) * k, z0 = az + (bz - az) * k, w0 = aw + (bw - aw) * k, l = 1 / Math.sqrt(x0 * x0 + y0 * y0 + z0 * z0 + w0 * w0), g = mirror ? -l : l;
      Q[t] = x0 * l; Q[t + 1] = y0 * g; Q[t + 2] = z0 * g; Q[t + 3] = w0 * l;
    }
    a = clip.p + i * 3; b = clip.p + j * 3; for (let s = 0; s < 3; s++) out.p[s] = (D[a + s] + (D[b + s] - D[a + s]) * k) * 0.0001; if (mirror) out.p[0] = -out.p[0];
    const C = this.c, h = mirror ? 15 : 0; a = clip.c + (clip.grip ? 0 : i * NF); b = clip.c + (clip.grip ? 0 : j * NF); for (let s = 0; s < NF; s++) out.f[(s + h) % NF] = C[a + s] + (C[b + s] - C[a + s]) * k;
    return out;
  }
  // how far a clip has carried the character by u: metres to the left and ahead, degrees turned to the left
  moved(clip, u, out, mirror = false) {
    if (clip.m === undefined) { out[0] = 0; out[1] = clip.speed ? clip.stride * u : 0; out[2] = 0; return out; }
    const n = clip.n, x = Math.min(1, Math.max(0, u)) * (n - 1), i = Math.min(n - 2, Math.floor(x)), k = x - i, a = clip.m + i * 3, D = this.q; for (let s = 0; s < 3; s++) out[s] = (D[a + s] + (D[a + 3 + s] - D[a + s]) * k) * (s < 2 ? 0.0001 : 0.01); if (mirror) { out[0] = -out[0]; out[2] = -out[2]; } return out;
  }
}

export function mix(A, B, k, mask, out) {   // A toward B by k, bone by bone
  const a = A.q, b = B.q, o = out.q;
  for (let s = 0, i = 0; s < NB; s++, i += 4) {
    const w = mask ? mask[s] * k : k; if (w <= 0) { if (o !== a) { o[i] = a[i]; o[i + 1] = a[i + 1]; o[i + 2] = a[i + 2]; o[i + 3] = a[i + 3]; } continue; }
    const g = a[i] * b[i] + a[i + 1] * b[i + 1] + a[i + 2] * b[i + 2] + a[i + 3] * b[i + 3] < 0 ? -w : w, v = 1 - w, x = a[i] * v + b[i] * g, y = a[i + 1] * v + b[i + 1] * g, z = a[i + 2] * v + b[i + 2] * g, q = a[i + 3] * v + b[i + 3] * g, l = 1 / Math.sqrt(x * x + y * y + z * z + q * q);
    o[i] = x * l; o[i + 1] = y * l; o[i + 2] = z * l; o[i + 3] = q * l;
  }
  const r = mask ? mask[0] * k : k; for (let s = 0; s < 3; s++) out.p[s] = A.p[s] + (B.p[s] - A.p[s]) * r;
  for (let s = 0; s < NF; s++) { const w = mask ? mask[s < 15 ? L_ARM + 3 : R_ARM + 3] * k : k; out.f[s] = A.f[s] + (B.f[s] - A.f[s]) * w; }
  return out;
}

/* line two strides up. A cycle is split where feet land and leave; the same part of each split plays together. e: how long
   after a landing the next foot leaves (as a share of the cycle) in the shared stride, d: the same in the clip */
const warp = (p, e, d) => { const h = p >= 0.5 ? 0.5 : 0, q = p - h; return h + (q < e ? (q / e) * d : d + ((q - e) / (0.5 - e)) * (0.5 - d)); };
const split = (c) => (c.duty > 0.5 ? c.duty - 0.5 : c.duty);

const RATE = 13;   // how fast what is left of the old motion dies away: about a third of a second
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class Graph {
  /* clips: a Clips; opt: { walks: names slowest first (the first may be a standing clip), runs: names, seed } */
  constructor(clips, { idle = "idle", walks = ["stroll", "walk", "brisk"], runs = ["jog", "run", "sprint"], sneak = "sneak", seed = 0 } = {}) {
    const g = (n) => clips.list[n]; this.clips = clips; this.idle = g(idle); this.walks = walks.map(g); this.runs = runs.map(g); this.sneak = g(sneak);
    this.out = new Pose(); this.base = new Pose(); this.a = new Pose(); this.b = new Pose(); this.w1 = new Pose(); this.w2 = new Pose(); this.hang = clips.sample(this.idle, 0, new Pose());
    this.x0 = new Float32Array(NB * 3 + 3); this.v0 = new Float32Array(NB * 3 + 3); this.age = 9; this.dt = 1 / 60;
    this.speed = this.near = 0; this.phase = 0; this.rest = (seed * 0.618034) % 1; this.running = false; this.sneaking = false; this.one = null; this.u = 0; this.rate = 1; this.flip = false; this.done = null; this.hold = false;
    // Optional controller sample. A collision-resolved distance drives the
    // clock independently of the speed used to choose a pose.
    this.travel = null;
    this.stride = this.blend = 0;
    this.duty = 1;
    this.from = this.to = this.idle;
    this.decay = this.legDecay = RATE;
    this.layers = [0, 1].map(() => ({ clip: null, u: 0, w: 0, to: 0, rate: 1, fade: 8, mask: MASKS.upper, flip: false, loop: false }));
    this.style = new Float32Array(NB * 4); for (let i = 3; i < NB * 4; i += 4) this.style[i] = 1; this.styled = false; this.loose = 1; this.pace = 1; this.mv = new Float32Array(3); this.m1 = new Float32Array(3); this.step = new Float32Array(3); this.fresh = true; this.cut = false; this.moving = false;
  }
  // how they carry themselves: { old: 0.8, sad: 0.3 }. loose: how much their arms swing (1 as authored). Do this once, not per tick
  carry(styles = {}, loose = 1) {
    const S = this.style; for (let b = 0; b < NB; b++) { let x = 0, y = 0, z = 0; for (const n in styles) { const q = this.clips.styles[n], i = b * 4; if (!q) continue; const s = Math.hypot(q[i], q[i + 1], q[i + 2]), a = s > 1e-6 ? (2 * Math.atan2(s, q[i + 3]) / s) * styles[n] : 0; x += q[i] * a; y += q[i + 1] * a; z += q[i + 2] * a; } const a = Math.hypot(x, y, z), s = a > 1e-6 ? Math.sin(a / 2) / a : 0; S.set([x * s, y * s, z * s, Math.cos(a / 2)], b * 4); if (a > 1e-6) this.styled = true; }
    this.loose = loose; return this;
  }
  /* play a whole-body clip once (or until something else, if it loops). then: called when it ends; hold: stay on its last pose */
  play(name, { rate = 1, mirror = false, then = null, hold = false, at = 0 } = {}) { const c = this.clips.list[name]; if (!c) return false; this.one = c; this.u = at; this.rate = rate; this.flip = mirror; this.done = then; this.hold = hold; this.cut = true; return true; }
  stop() { if (this.one) { this.one = null; this.done = null; this.cut = true; } }
  /* a clip on part of the body, over whatever the rest is doing */
  layer(name, { slot = 0, mask = "upper", weight = 1, rate = 1, fade = 8, mirror = false } = {}) { const l = this.layers[slot], c = this.clips.list[name]; if (!c) return false; if (l.clip !== c || !c.loop) l.u = 0; l.clip = c; l.to = weight; l.rate = rate; l.fade = fade; l.mask = MASKS[mask] || mask; l.flip = mirror; return true; }
  unlayer(slot = 0, fade = 6) { const l = this.layers[slot]; l.to = 0; l.fade = fade; }

  _move(dt, speed, sneak) {   // standing, walking and running
    const C = this.clips, was = this.running; this.speed = speed; if (sneak !== this.sneaking) { this.sneaking = sneak; this.age = -1; }
    this.running = !sneak && (was ? speed > 2.05 : speed > 2.35); if (was !== this.running) this.age = -1;
    const travel = this.travel;
    if (speed < 0.05 && !sneak) {
      this.rest = (this.rest + dt * this.pace / this.idle.dur) % 1;
      if (this.moving) { this.moving = false; this.age = -1; }
      this.stride = this.blend = 0;
      this.duty = 1;
      this.from = this.to = this.idle;
      // Retain phase on a tap. A controller can choose the supporting
      // foot again after both feet have settled.
      if (travel && this.age < 0) C.sample(this.idle, this.rest - dt * this.pace / this.idle.dur, this.a);
      return C.sample(this.idle, this.rest, this.base);
    }
    if (!this.moving) { this.moving = true; if (speed >= 0.05) this.age = -1; }
    const gap = speed - this.near;
    if (Math.abs(gap) > 1.2) { this.near = speed; this.age = -1; }
    else this.near += clamp(gap, -14 * dt, 14 * dt);
    const near = this.near, S = sneak ? null : this.running ? this.runs : this.walks;
    let a = sneak ? this.sneak : S[0], b = a, k = 0;
    if (S) for (let i = 0; i + 1 < S.length; i++) if (near > S[i].speed) {
      a = S[i]; b = S[i + 1]; k = clamp((near - a.speed) / (b.speed - a.speed), 0, 1);
    }
    this.from = a; this.to = b; this.blend = k;
    this.duty = a.duty + (b.duty - a.duty) * k;
    const short = k > 0 ? 1 : Math.max(travel ? 0.44 : 0.72, Math.sqrt(Math.min(1, near / a.speed)));
    this.stride = (a.stride + (b.stride - a.stride) * k) * short * (travel ? travel.scale : 1);
    const distance = travel ? travel.distance : dt * (sneak && speed < 0.05 ? 0 : speed);
    const ea = split(a), eb = split(b), e = ea + (eb - ea) * k;
    // Only on a switch, sample the incoming trajectory one tick back.
    // The outgoing velocity alone would be added to the new swing twice.
    if (travel && this.age < 0) this._pair(a,b,k,e,ea,eb,this.phase,this.a);
    this.phase = (this.phase + distance / Math.max(0.2, this.stride)) % 1;
    this._pair(a,b,k,e,ea,eb,this.phase,this.base);
    if (short < 1 && !sneak) {
      this.rest = (this.rest + dt / this.idle.dur) % 1;
      mix(this.base, this.hang, 1 - short, null, this.base);
      if (travel && this.age < 0) mix(this.a, this.hang, 1 - short, null, this.a);
    }
    if (this.loose < 1) mix(this.base, this.hang, 1 - this.loose, MASKS.arms, this.base);
    return this.base;
  }

  _pair(a,b,k,e,ea,eb,phase,out) {
    this.clips.sample(a, warp(phase,e,ea), out);
    if (k > 0) mix(out, this.clips.sample(b, warp(phase,e,eb), this.b), k, null, out);
  }

  /* every tick. speed: how fast they are going (m/s), sneak: crouched. Returns the pose; .step is how far a one-shot moved
     them since the last tick: [left m, ahead m, turned left deg], in the frame they were in when it began. */
  update(dt, speed = 0, sneak = false) {
    const C = this.clips; let P; this.step.fill(0); if (dt <= 0) return this.out; if (this.cut) { this.cut = false; this.age = -1; }
    if (this.one) {
      const c = this.one, was = this.u; this.u += dt * this.rate / c.dur; if (c.loop) this.u %= 1; const u = Math.min(1, this.u);
      if (this.travel && this.age < 0) C.sample(c, was, this.a, this.flip);
      C.sample(c, u, this.base, this.flip); P = this.base; C.moved(c, u, this.mv, this.flip); C.moved(c, was, this.m1, this.flip); for (let i = 0; i < 3; i++) this.step[i] = this.mv[i] - this.m1[i];
      if (!c.loop && this.u >= 1 && !this.hold) { const f = this.done, to = c.to; this.one = null; this.done = null; this.cut = true; if (to) { this.moving = true; this.running = false; this.phase = to[1] + (this.flip ? 0.5 : 0); } if (f) f(this); }
    } else P = this._move(dt, speed, sneak);
    this._settle(P, dt); this.w2.copy(this.w1); this.w1.copy(P); this.dt = dt;
    // layers, then carriage
    const O = this.out.copy(P);
    for (let i = 0; i < 2; i++) { const l = this.layers[i]; if (!l.clip) continue; l.w += clamp(l.to - l.w, -dt * l.fade, dt * l.fade); if (l.w <= 0 && l.to <= 0) { l.clip = null; continue; } l.u += dt * l.rate / l.clip.dur; if (l.clip.loop) l.u %= 1; else if (l.u >= 1 - 0.9 / (l.fade * l.clip.dur)) l.to = 0; const w = l.w * l.w * (3 - 2 * l.w); mix(O, C.sample(l.clip, l.u, this.b, l.flip), w, l.mask, O); }
    if (this.styled) { const Q = O.q, S = this.style; for (let i = 4; i < L_LEG * 4; i += 4) { const ax = Q[i], ay = Q[i + 1], az = Q[i + 2], aw = Q[i + 3], bx = S[i], by = S[i + 1], bz = S[i + 2], bw = S[i + 3]; Q[i] = aw * bx + ax * bw + ay * bz - az * by; Q[i + 1] = aw * by - ax * bz + ay * bw + az * bx; Q[i + 2] = aw * bz + ax * by - ay * bx + az * bw; Q[i + 3] = aw * bw - ax * bx - ay * by - az * bz; } }
    return O;
  }

  /* inertialization: on a switch, measure how far the last pose (and its motion) is from the new one, and let that die away */
  _settle(P, dt) {
    const X = this.x0, V = this.v0, Q = P.q, A = this.w1.q, B = this.w2.q, n = NB * 3; if (this.fresh) { this.fresh = false; this.age = 9; this.w1.copy(P); this.w2.copy(P); return; }
    if (this.age === -1) {
      const tracked = this.travel;
      this.decay = tracked ? (this.one ? 21 : this.moving ? 19 : 16) : RATE;
      this.legDecay = tracked ? (this.running ? 34 : 27) : RATE;
      for (let i = 0, o = 0; i < NB*4; i += 4, o += 3) {
        rot(A, Q, i, X, o);
        rot(A, B, i, V, o);
        if (tracked) rot(Q, this.a.q, i, this.mv, 0);
        for (let j = 0; j < 3; j++) {
          const incoming = tracked ? this.mv[j] / dt : 0;
          V[o+j] = clamp(V[o+j] / this.dt - incoming, -18, 18);
          X[o+j] += incoming * dt;
        }
      }
      for (let j = 0; j < 3; j++) {
        const incoming = tracked ? (P.p[j] - this.a.p[j]) / dt : 0;
        X[n+j] = this.w1.p[j] - P.p[j] + incoming * dt;
        V[n+j] = clamp((this.w1.p[j] - this.w2.p[j]) / this.dt - incoming, -1.5, 1.5);
      }
      this.age = 0;
    }
    this.age += dt;
    const t = this.age, rate = this.decay;
    if (t * rate > 8) return;
    const e = Math.exp(-rate*t), leg = this.legDecay === rate ? e : Math.exp(-this.legDecay*t);
    for (let s = 0, i = 0, o = 0; s < NB; s++, i += 4, o += 3) {
      const r = s >= L_LEG ? this.legDecay : rate, fade = s >= L_LEG ? leg : e;
      const x = (X[o] + (V[o] + r * X[o]) * t) * fade;
      const y = (X[o+1] + (V[o+1] + r * X[o+1]) * t) * fade;
      const z = (X[o+2] + (V[o+2] + r * X[o+2]) * t) * fade;
      const a = Math.sqrt(x*x + y*y + z*z);
      if (a < 1e-5) continue;
      const h = Math.sin(a / 2) / a, bx = x * h, by = y * h, bz = z * h, bw = Math.cos(a / 2), ax = Q[i], ay = Q[i + 1], az = Q[i + 2], aw = Q[i + 3]; Q[i] = bw * ax + bx * aw + by * az - bz * ay; Q[i + 1] = bw * ay - bx * az + by * aw + bz * ax; Q[i + 2] = bw * az + bx * ay - by * ax + bz * aw; Q[i + 3] = bw * aw - bx * ax - by * ay - bz * az;
    }
    for (let a = 0; a < 3; a++) P.p[a] += (X[n + a] + (V[n + a] + rate * X[n + a]) * t) * e;
  }
}
// the turn from b to a as a rotation vector: a * inverse(b)
function rot(A, B, i, out, o) {
  const ax = A[i], ay = A[i + 1], az = A[i + 2], aw = A[i + 3], bx = -B[i], by = -B[i + 1], bz = -B[i + 2], bw = B[i + 3]; let x = aw * bx + ax * bw + ay * bz - az * by, y = aw * by - ax * bz + ay * bw + az * bx, z = aw * bz + ax * by - ay * bx + az * bw, w = aw * bw - ax * bx - ay * by - az * bz; if (w < 0) { x = -x; y = -y; z = -z; w = -w; }
  const s = Math.sqrt(x * x + y * y + z * z), k = s > 1e-6 ? (2 * Math.atan2(s, w)) / s : 2; out[o] = x * k; out[o + 1] = y * k; out[o + 2] = z * k;
}

/* the bones of one person. find: a bone by name; hips: how high their hips are, so a tall person takes a tall person's
   steps. Roll bones and fingers are filled in when the rig has them. */
export class Body {
  constructor(clips, find) {
    this.bones = clips.bones.map(find); const r = this.bones[0]; this.at = [r.position.x, r.position.y, r.position.z]; this.k = r.position.y / clips.hip; this.fingers = []; this.rolls = []; this.grip = new Float32Array(NF).fill(999);
    for (const [s, side] of ["L", "R"].entries()) {
      for (let f = 1; f <= 5; f++) for (let j = 1; j <= 3; j++) { const b = find(`finger${f}-${j}_${side}`); if (b && Math.abs(b.quaternion.w) < 0.9999) this.fingers.push([b, s * 15 + (f - 1) * 3 + j - 1, b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w]); }
      for (const [n, from, k] of [["lowerarmroll_", L_ARM + 3 + s * 4, 0.5], ["upperarmroll_", L_ARM + 1 + s * 4, -0.5]]) { const b = find(n + side); if (b) this.rolls.push([b, from * 4, k]); }
      const t = find("upperlegroll_" + side); if (t) this.rolls.push([t, (L_LEG + s * 4) * 4, -0.5, 1]);
    }
  }
  write(P, hands = true) {
    const Q = P.q, B = this.bones; for (let b = 0, i = 0; b < NB; b++, i += 4) B[b].quaternion.set(Q[i], Q[i + 1], Q[i + 2], Q[i + 3]);
    B[0].position.set(P.p[0] * this.k, this.at[1] + P.p[1] * this.k, P.p[2] * this.k);
    for (let r = 0; r < this.rolls.length; r++) { const [b, i, k, y] = this.rolls[r]; let a = 2 * Math.atan2(Q[i + (y ? 1 : 0)], Q[i + 3]); a -= Math.round(a / 6.2831853) * 6.2831853; a *= k * 0.5; if (y) b.quaternion.set(0, Math.sin(a), 0, Math.cos(a)); else b.quaternion.set(Math.sin(a), 0, 0, Math.cos(a)); }
    if (hands) for (let f = 0; f < this.fingers.length; f++) { const F = this.fingers[f], v = P.f[F[1]]; if (Math.abs(this.grip[F[1]] - v) < 0.3) continue; this.grip[F[1]] = v; const s = Math.sin(v * 0.008726646), c = Math.cos(v * 0.008726646); F[0].quaternion.set(F[2] * c + F[5] * s, F[3] * c + F[4] * s, F[4] * c - F[3] * s, F[5] * c - F[2] * s); }
  }
}
