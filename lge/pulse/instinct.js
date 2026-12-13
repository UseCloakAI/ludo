/* LGE: Pulse Instinct — trained neural controller for the rig.js ragdoll.
   A small network (Light: 148-64-64-16, built for Chromebooks) reads the
   body 30 times a second and sets 16 joint targets; PD "muscles" pull the body toward them inside
   the ragdoll's own solver, capped by strength that injuries, pain and blood loss turn down.
   It keeps a hit person on their feet (stagger, catch, recover) and lets go the moment they are
   really going down: LGE: Pulse Reflex (procedural) takes the fall from there.
   Trained offline (tools/pulse-instinct: a numba copy of rig.js + PPO, CPU only); this file must
   match tools/pulse-instinct/sim.py + env.py line for line (muscles, frames, observation).
   No extra runtime: synchronous Float32 matmuls, ~14k MACs per decision for Light. */
// the 19-point ragdoll this runs on (Vela Keys: game/rig.js RAG_PTS, same order)
export const POINTS = ["hips", "spine", "chest", "neck", "top", "shL", "elL", "haL", "shR", "elR", "haR", "thL", "knL", "anL", "toL", "thR", "knR", "anR", "toR"];
const RAG = Object.fromEntries(POINTS.map((n, i) => [n, i]));

const H = 1 / 90, ITER = 8, SUB = 3, NG = 6;
const PEL = [RAG.hips, RAG.spine, RAG.thL, RAG.thR], RIB = [RAG.spine, RAG.neck, RAG.shL, RAG.shR];
const TORSO = [0, 1, 2, 3, 4, 5, 8];
const FEET = [RAG.anL, RAG.toL, RAG.anR, RAG.toR];
// mirror of sim.py MUSCLES: kind (0 ball, 1 hinge), joint, child, anchor, frame, side, lo1, hi1, lo2, hi2, stiff, damp, fmax, group
const M = (k, j, c, a, fr, sd, l1, h1, l2, h2, st, dp, fm, g) => ({ k, j: RAG[j], c: RAG[c], a: RAG[a], fr, sd, l1, h1, l2, h2, st, al: 1 - Math.pow(1 - st, 1 / ITER), dp, fm, g });
const MUSCLES = [
  M(0, "spine", "chest", "spine", 0, 0, -0.35, 1.20, -0.45, 0.45, 0.30, 0.12, 900, 0),
  M(0, "neck", "top", "neck", 1, 0, -0.60, 0.80, -0.50, 0.50, 0.25, 0.12, 160, 1),
  M(0, "shL", "elL", "shL", 1, -1, -0.80, 2.80, -0.20, 2.60, 0.22, 0.10, 220, 2),
  M(0, "shR", "elR", "shR", 1, 1, -0.80, 2.80, -0.20, 2.60, 0.22, 0.10, 220, 3),
  M(1, "elL", "haL", "shL", 1, -1, 0.05, 2.40, 0, 0, 0.25, 0.10, 160, 2),
  M(1, "elR", "haR", "shR", 1, 1, 0.05, 2.40, 0, 0, 0.25, 0.10, 160, 3),
  M(0, "thL", "knL", "thL", 0, -1, -0.50, 1.80, -0.35, 0.70, 0.35, 0.12, 1400, 4),
  M(0, "thR", "knR", "thR", 0, 1, -0.50, 1.80, -0.35, 0.70, 0.35, 0.12, 1400, 5),
  M(1, "knL", "anL", "thL", 0, -1, 0.02, 2.20, 0, 0, 0.45, 0.12, 2200, 4),
  M(1, "knR", "anR", "thR", 0, 1, 0.02, 2.20, 0, 0, 0.45, 0.12, 2200, 5)
];
const NA = 16, NOBS = 148;
export const ZONE_GROUP = { head: 1, neck: 1, chest: 0, pelvis: 0, armL: 2, armR: 3, legL: 4, legR: 5 };

/* ---------------- model loading + inference ---------------- */
function f32(b64, dtype) {
  const s = atob(b64), u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  if (dtype !== "f16") return new Float32Array(u.buffer);
  const h = new Uint16Array(u.buffer), o = new Float32Array(h.length);
  for (let i = 0; i < h.length; i++) { const x = h[i], e = (x >> 10) & 31, m = x & 1023, sg = x & 32768 ? -1 : 1;
    o[i] = e === 0 ? sg * m * 5.960464477539063e-8 : e === 31 ? (m ? NaN : sg * Infinity) : sg * (1 + m / 1024) * Math.pow(2, e - 15); }
  return o;
}
export class Model {
  constructor(doc) {
    this.name = doc.model; this.doc = doc;
    this.mean = f32(doc.mean); this.std = f32(doc.std); this.clip = doc.clip || 8;
    this.rest = doc.rest; this.smooth = doc.smooth || 1;   // applied action eases toward each new one (as trained)
    this.L = doc.layers.map((l) => ({ i: l.i, o: l.o, w: f32(l.w, doc.dtype), b: f32(l.b, doc.dtype) }));
    const big = Math.max(...this.L.map((l) => l.o), NOBS);
    this.x = new Float32Array(big); this.y = new Float32Array(big);
    this.macs = this.L.reduce((s, l) => s + l.i * l.o, 0);
  }
  // obs (Float32Array NOBS) -> out (Float32Array NA), deterministic (the mean action)
  run(obs, out) {
    let x = this.x, y = this.y;
    for (let k = 0; k < NOBS; k++) { const v = (obs[k] - this.mean[k]) / this.std[k]; x[k] = v > this.clip ? this.clip : v < -this.clip ? -this.clip : v; }
    for (let li = 0; li < this.L.length; li++) {
      const { i: n, o: m, w, b } = this.L[li], last = li === this.L.length - 1;
      for (let r = 0; r < m; r++) {
        let s = b[r]; const off = r * n;
        for (let c = 0; c < n; c++) s += w[off + c] * x[c];
        y[r] = last ? Math.tanh(s) : s > 0 ? s : Math.expm1(s);
      }
      const t = x; x = y; y = t;
    }
    for (let k = 0; k < NA; k++) out[k] = x[k];
    return out;
  }
}
const cache = Object.create(null);
export function loadModel(name) {   // "light" (the trainer can also make "heavy"; it isn't shipped)
  if (!cache[name]) cache[name] = fetch(new URL(`./instinct-${name}.json?v=dev`, import.meta.url)).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((d) => new Model(d)).catch((e) => { delete cache[name]; console.warn("Pulse Instinct: no " + name + " model", e); return null; });
  return cache[name];
}

/* ---------------- frames (mirror of sim.py _frame) ---------------- */
function frame(P, a0, a1, b0, b1, F) {
  let rx = P[b1].x - P[b0].x, ry = P[b1].y - P[b0].y, rz = P[b1].z - P[b0].z, l = Math.hypot(rx, ry, rz);
  if (l < 1e-3) { rx = 1; ry = 0; rz = 0; } else { rx /= l; ry /= l; rz /= l; }
  let ux = P[a1].x - P[a0].x, uy = P[a1].y - P[a0].y, uz = P[a1].z - P[a0].z; l = Math.hypot(ux, uy, uz);
  if (l < 1e-3) { ux = 0; uy = 1; uz = 0; } else { ux /= l; uy /= l; uz /= l; }
  let fx = uy * rz - uz * ry, fy = uz * rx - ux * rz, fz = ux * ry - uy * rx; l = Math.hypot(fx, fy, fz);
  if (l < 1e-3) { fx = 0; fy = 0; fz = 1; } else { fx /= l; fy /= l; fz /= l; }
  F[0] = rx; F[1] = ry; F[2] = rz; F[3] = ux; F[4] = uy; F[5] = uz; F[6] = fx; F[7] = fy; F[8] = fz;
  return F;
}

/* ---------------- the brain one ragdoll carries ---------------- */
export class Instinct {
  /* opts: injuries (a live LGE: Pulse Reflex Injuries, re-read every decision) or injury { torso, neck, armL, armR,
     legL, legR (0..1 damage), pain 0..1, blood 0..1 }, onFall(rag) when it lets go mid-fall */
  constructor(model, rag, opts = {}) {
    this.budget = opts.budget;
    this.random = opts.random || this.budget?.random || Math.random;
    this.r = rag;
    this.seen = this.budget?.frames;
    this.on = !this.budget || this.budget.claim(this);
    if (!this.on) { this.up = false; return; }
    this.m = model; this.rag = rag; this.k = 0; this.t = 0; this.still = 0; this.up = true; this.settled = false;
    this.onFall = opts.onFall || null;
    this.act = new Float32Array(NA); this.clean = new Float32Array(NA); this.raw = new Float32Array(NA); this.prev = new Float32Array(NA); this.obs = new Float32Array(NOBS);
    this.str = new Float32Array(NG); this.inj = new Float32Array(NG); this.pain = 0; this.blood = 0;
    this.Fp = new Float32Array(9); this.Fr = new Float32Array(9);
    this.src = opts.injuries || null; this.setInjury(this.src ? injuryOf(this.src) : opts.injury || {});
    this.NI = ITER; this.al = new Float32Array(MUSCLES.length);
    // stand on the skeleton's own foot (see sim.py foot_radii): stature from the thigh, ankle/toe heights from the PS1 body metrics
    const P = rag.p, stature = Math.max(1.4, Math.min(2.1, P[RAG.thL].distanceTo(P[RAG.knL]) / 0.24));
    this.oldRad = FEET.map((i) => rag.rad[i]);
    // eased in over the first decisions (pre()): a jump in radius pops the feet in one frame
    this.radTo = FEET.map((i) => i === RAG.anL || i === RAG.anR ? Math.max(0.03, 0.047 * stature) : Math.max(0.015, 0.018 * stature / 1.829));
    this.shake = new Float32Array(NA);
    this.hips0 = Math.max(0.6, rag.stand ? rag.stand.hips : 0.558 * stature);
    rag.brain = this; rag.sleep = 0;
  }
  setInjury(j) {
    const g = ["torso", "neck", "armL", "armR", "legL", "legR"];
    for (let i = 0; i < NG; i++) this.inj[i] = Math.min(0.95, Math.max(0, j[g[i]] || 0));
    this.pain = Math.min(1, Math.max(0, j.pain || 0)); this.blood = Math.min(1, Math.max(0, j.blood || 0));
    const base = (1 - 0.6 * this.blood) * (1 - 0.15 * this.pain);
    for (let i = 0; i < NG; i++) this.str[i] = base * (1 - this.inj[i]);
  }
  hurt(zone, amount = 0.3, pain = 0.3) {   // a new wound while they're fighting to stay up
    const g = ZONE_GROUP[zone]; if (g === undefined) return;
    const j = { torso: this.inj[0], neck: this.inj[1], armL: this.inj[2], armR: this.inj[3], legL: this.inj[4], legR: this.inj[5], pain: Math.min(1, this.pain + pain), blood: this.blood };
    j[["torso", "neck", "armL", "armR", "legL", "legR"][g]] += amount; this.setInjury(j);
  }
  // still on their feet (hips near standing height over the ground)
  standing() { const h = this.rag.p[0]; return h.y - this.rag.w.heightAt(h.x, h.z) > 0.75 * this.hips0; }
  demote() { this.detach(); }
  detach() {
    this.on = false;
    this.budget?.live.delete(this);
    const r = this.rag; if (r.brain !== this) return;
    FEET.forEach((i, k) => { r.rad[i] = this.oldRad[k]; });
    r.brain = null; this.up = false;
  }
  observe() {
    const r = this.rag, P = r.p, O = r.o, o = this.obs, Fp = frame(P, ...PEL, this.Fp), Fr = frame(P, ...RIB, this.Fr);
    let hx = Fp[6], hz = Fp[8], l = Math.hypot(hx, hz);
    if (l < 1e-3) { hx = -Fp[2]; hz = Fp[0]; l = Math.hypot(hx, hz); if (l < 1e-6) { hx = 0; hz = 1; l = 1; } }
    hx /= l; hz /= l;
    const ox = P[0].x, oz = P[0].z, g = r.w.heightAt(ox, oz);
    let k = 0;
    for (let i = 0; i < 19; i++) { const dx = P[i].x - ox, dz = P[i].z - oz; o[k++] = -hz * dx + hx * dz; o[k++] = P[i].y - g; o[k++] = hx * dx + hz * dz; }
    for (let i = 0; i < 19; i++) { const vx = (P[i].x - O[i].x) / H, vy = (P[i].y - O[i].y) / H, vz = (P[i].z - O[i].z) / H; o[k++] = -hz * vx + hx * vz; o[k++] = vy; o[k++] = hx * vx + hz * vz; }
    for (const F of [Fp, Fr]) { o[k++] = -hz * F[3] + hx * F[5]; o[k++] = F[4]; o[k++] = hx * F[3] + hz * F[5]; }
    for (const i of FEET) o[k++] = r.pen[i] > 0 ? 1 : 0;
    for (let i = 0; i < NG; i++) o[k++] = this.str[i];
    o[k++] = this.pain; o[k++] = this.blood;
    for (let i = 0; i < NA; i++) o[k++] = this.prev[i];
    return o;
  }
  // rig.js step(): once per substep, right after integration
  pre() {
    const r = this.rag;
    this.seen = this.budget?.frames;
    // something else took the body (LGE: Pulse Reflex dying/falling, an old scripted move): never two controllers on one ragdoll
    if ((r.ctl && r.ctl.on) || r.beh) { this.detach(); return; }
    if (this.k++ % SUB === 0) {
      // between decisions: still up, or going down?
      const P = r.p, g = r.w.heightAt(P[0].x, P[0].z);
      let down = P[0].y - g < 0.5 * this.hips0;
      for (const i of TORSO) if (r.pen[i] > 0) down = true;
      if (down) { this.detach(); if (this.onFall) this.onFall(r); return; }
      this.t += SUB * H;
      const v = Math.hypot(P[0].x - r.o[0].x, P[0].z - r.o[0].z) / H;
      this.still = v < 0.3 ? this.still + SUB * H : 0;
      if (this.t > 0.9 && this.still > 0.45) this.settled = true;
      if (this.src) this.setInjury(injuryOf(this.src));
      this.prev.set(this.clean);
      this.m.run(this.observe(), this.raw);
      const sm = this.m.smooth; for (let i = 0; i < NA; i++) this.clean[i] = this.prev[i] + sm * (this.raw[i] - this.prev[i]);
      this.act.set(this.clean);
      // pain shakes, as a slow tremor at half the training noise (~N(0, 0.06 pain)): white noise at 30 Hz, or the full amount, reads as flicker on screen
      if (this.pain > 0) for (let i = 0; i < NA; i++) { const sh = this.shake[i] = this.shake[i] * 0.85 + (this.random() + this.random() + this.random() - 1.5) * 0.12 * 0.53; this.act[i] += sh * this.pain; }
      if (this.k <= SUB * 6) { const e = Math.min(1, (this.k + SUB - 1) / (SUB * 6)); FEET.forEach((i, j) => { r.rad[i] = this.oldRad[j] + (this.radTo[j] - this.oldRad[j]) * e; }); }
    }
    this.muscles(0);
  }
  // rig.js step(): every solver iteration, after joints()
  solve(r, ni) {
    // rig.js may run fewer solver passes (LGE: Pulse Reflex tiers): keep each muscle's total pull per substep the same
    if ((ni = ni || ITER) !== this.NI) { this.NI = ni; for (let i = 0; i < MUSCLES.length; i++) this.al[i] = 1 - Math.pow(1 - MUSCLES[i].st, 1 / ni); }
    this.muscles(1);
  }
  muscles(mode) {
    const r = this.rag, P = r.p, O = r.o, IMv = r.im, act = this.act, rest = this.m.rest;
    const pr = frame(P, ...PEL, this.Fp), rb = frame(P, ...RIB, this.Fr);
    let k = 0;
    for (let mi = 0; mi < MUSCLES.length; mi++) {
      const mu = MUSCLES[mi], j = mu.j, c = mu.c, a = mu.a;
      if (r.gone[j] || r.gone[c] || r.gone[a]) { k += mu.k === 0 ? 2 : 1; continue; }
      const fmax = mu.fm * this.str[mu.g];
      let x1 = Math.max(-1, Math.min(1, act[k])), ex, ey, ez, vx, vy, vz;
      const Pc = P[c], Pj = P[j], Pa = P[a], Oc = O[c], Oj = O[j], Oa = O[a];
      if (mu.k === 0) {
        const x2 = Math.max(-1, Math.min(1, act[k + 1])); k += 2;
        let t1 = x1 > 0 ? x1 * mu.h1 : -x1 * mu.l1; const t2 = x2 > 0 ? x2 * mu.h2 : -x2 * mu.l2;
        const F = mu.fr === 0 ? pr : rb, R = rest[mi];
        let sg = 1; if (mu.sd === 0) t1 = -t1; else sg = mu.sd;
        const c1 = Math.cos(t1), s1 = Math.sin(t1), u1 = R[1] * c1 + R[2] * s1, f1 = R[2] * c1 - R[1] * s1;
        const c2 = Math.cos(t2), s2 = Math.sin(t2), r2 = R[0] * c2 - sg * u1 * s2, u2 = u1 * c2 + sg * R[0] * s2;
        const dx = F[0] * r2 + F[3] * u2 + F[6] * f1, dy = F[1] * r2 + F[4] * u2 + F[7] * f1, dz = F[2] * r2 + F[5] * u2 + F[8] * f1;
        const L = Math.hypot(Pc.x - Pj.x, Pc.y - Pj.y, Pc.z - Pj.z);
        ex = Pj.x + dx * L - Pc.x; ey = Pj.y + dy * L - Pc.y; ez = Pj.z + dz * L - Pc.z;
        vx = (Pc.x - Oc.x) - (Pj.x - Oj.x); vy = (Pc.y - Oc.y) - (Pj.y - Oj.y); vz = (Pc.z - Oc.z) - (Pj.z - Oj.z);
      } else {
        k += 1;
        const br = rest[mi][0], beta = x1 > 0 ? br + x1 * (mu.h1 - br) : br + x1 * (br - mu.l1);
        const u = Math.hypot(Pj.x - Pa.x, Pj.y - Pa.y, Pj.z - Pa.z), w = Math.hypot(Pc.x - Pj.x, Pc.y - Pj.y, Pc.z - Pj.z);
        const Lt = Math.sqrt(Math.max(1e-6, u * u + w * w + 2 * u * w * Math.cos(beta)));
        let nx = Pc.x - Pa.x, ny = Pc.y - Pa.y, nz = Pc.z - Pa.z, d = Math.hypot(nx, ny, nz); if (d < 1e-4) d = 1e-4;
        nx /= d; ny /= d; nz /= d;
        const e = Lt - d; ex = nx * e; ey = ny * e; ez = nz * e;
        const vr = ((Pc.x - Oc.x) - (Pa.x - Oa.x)) * nx + ((Pc.y - Oc.y) - (Pa.y - Oa.y)) * ny + ((Pc.z - Oc.z) - (Pa.z - Oa.z)) * nz;
        vx = nx * vr; vy = ny * vr; vz = nz * vr;
      }
      const wc = IMv[c], wa = IMv[a], wt = wc + wa;
      if (mode === 0) {
        const kd = mu.dp;
        Oc.x += kd * vx * wc / wt; Oc.y += kd * vy * wc / wt; Oc.z += kd * vz * wc / wt;
        Oa.x -= kd * vx * wa / wt; Oa.y -= kd * vy * wa / wt; Oa.z -= kd * vz * wa / wt;
        continue;
      }
      const al = this.NI === ITER ? mu.al : this.al[mi];
      let Dx = ex * al, Dy = ey * al, Dz = ez * al;
      const Dm = Math.hypot(Dx, Dy, Dz), cap = fmax * wt * H * H / this.NI;
      if (Dm > cap) { const s = cap / Dm; Dx *= s; Dy *= s; Dz *= s; }
      Pc.x += Dx * wc / wt; Pc.y += Dy * wc / wt; Pc.z += Dz * wc / wt;
      Pa.x -= Dx * wa / wt; Pa.y -= Dy * wa / wt; Pa.z -= Dz * wa / wt;
    }
  }
}

/* ---------------- choosing a brain: settings "ragdoll" ----------------
   "light" is LGE: Pulse Instinct; anything else ("on" LGE: Pulse Reflex, "off" Classic) runs no brain. */
export function pickModel(setting) {
  // "light" (older saves may hold "auto" / "heavy" from the first beta: they get Light, the one model that ships)
  if (setting !== "light" && setting !== "auto" && setting !== "heavy") return null;
  return loadModel("light");
}

/* LGE: Pulse Reflex injuries (Injuries: part[zone] { dmg, frac, bleed }, pain 0..2, blood lost 0..1) as the brain's
   groups. zone: a fresh hit to count even before it reaches the injuries */
export function injuryOf(inj, zone) {
  const j = { torso: 0, neck: 0, armL: 0, armR: 0, legL: 0, legR: 0, pain: 0.3, blood: 0 }, G = ["torso", "neck", "armL", "armR", "legL", "legR"];
  if (inj && inj.part) {
    for (const z in ZONE_GROUP) { const q = inj.part[z]; if (!q) continue; const k = G[ZONE_GROUP[z]]; j[k] = Math.max(j[k], Math.min(0.9, q.dmg * 0.7 + q.frac * 0.6)); }
    j.pain = Math.min(1, (inj.pain || 0) / 2 + 0.15); j.blood = Math.min(1, inj.blood || 0);
  } else if (zone && ZONE_GROUP[zone] !== undefined) j[G[ZONE_GROUP[zone]]] = 0.25;
  return j;
}
