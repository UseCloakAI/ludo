/* LGE: Pulse — active ragdolls (pulse/ragdoll.js). Pulse is the Ludo Games Engine's (LGE) procedural
   animation system: this module is its physics half; pulse/animate.js layers idle and reaction animation on
   top of a game's clips. No trained models anywhere: every movement is computed.

   A body that fights to stay up. Pulse sits on top of a passive point-mass ragdoll (the 19-point
   skeleton below) and drives it with muscles every physics substep. Nothing here plays an animation:
   every reaction comes out of the simulation, from what the body senses (where its weight is, which feet
   are on the ground, how fast it is falling, what is in reach) and what state it is in (how hurt, how
   much blood it has lost, how much pain it is in).

   What it does
   - Muscles:    each point is pulled toward a relaxed standing pose by a PD motor working against its
                 parent point (internal forces: a body can't push itself along). Strength = tone x limb health.
   - Support:    planted feet carry the body's weight through the legs. Each leg carries what its strength
                 allows, so a broken knee folds and the hips drop over it.
   - Balance:    the capture point (where the weight would come to rest) is kept over the feet with a
                 ground-reaction push; when it leaves the feet, a step is taken toward it, several if needed.
                 Too many steps, too far to reach, too little support: the body gives up and falls.
   - Falling:    arms brace toward the ground where the body is going, face turned up off it; a backward
                 fall reaches back and tucks the chin; a fast tumble covers the head.
   - Grabbing:   a free hand reaches for the nearest car edge in range and holds on while the arm can.
   - Airborne:   arms windmill and legs pedal until the ground is close, then brace.
   - On the ground, alive: hands find the worst wounds and hold them, hurt legs are drawn up, the body
                 props itself on an elbow or pushes up if it has the strength, pain comes in spasms.
   - Getting up: from the ground through a crouch to standing, then the game hands back to animation.
   - Dying:      tone drains over seconds (fast for heavy blood loss): the same balance and bracing play out
                 with less and less strength, so people stagger, sag to their knees and go down by themselves.
   - Water:      every passive ragdoll floats (buoyancy and drag per point); a live one keeps its face up
                 and paddles.

   Injuries (per body part: damage, fracture, bleeding; plus pain, blood loss, adrenaline, shock) are the
   one input that changes how the muscles behave, both while ragdolled and while walking (limp strength).

   Quality tiers: a fixed number of bodies get an active controller at a time (the closest ones), with a frame-time
   governor on top; the rest stay on the passive ragdoll. Low tiers also solve the ragdoll with fewer
   constraint passes and drop the costlier reflexes.

   It is optional for a game: it needs only a ragdoll exposing p/o (current/previous positions), im (inverse
   masses), pen (ground penetration per point), gone (cut points), cars (nearby boxes), w.heightAt(x, z) and
   the point layout PTS below. */
import * as THREE from "three";

// The 19-point skeleton (same order as the game's ragdoll)
export const PTS = ["hips", "spine", "chest", "neck", "top", "shL", "elL", "haL", "shR", "elR", "haR",
  "thL", "knL", "anL", "toL", "thR", "knR", "anR", "toR"];
const I = Object.fromEntries(PTS.map((n, i) => [n, i]));
const N = PTS.length;
const PARENT = { hips: -1, spine: "hips", chest: "spine", neck: "chest", top: "neck", shL: "chest", shR: "chest", elL: "shL", elR: "shR",
  haL: "elL", haR: "elR", thL: "hips", thR: "hips", knL: "thL", knR: "thR", anL: "knL", anR: "knR", toL: "anL", toR: "anR" };
const PAR = PTS.map((n) => (PARENT[n] === -1 ? -1 : I[PARENT[n]]));
const ZONE = { hips: "pelvis", spine: "pelvis", chest: "chest", neck: "neck", top: "head", shL: "armL", elL: "armL", haL: "armL",
  shR: "armR", elR: "armR", haR: "armR", thL: "legL", knL: "legL", anL: "legL", toL: "legL", thR: "legR", knR: "legR", anR: "legR", toR: "legR" };
const ZONES = ["head", "neck", "chest", "pelvis", "armL", "armR", "legL", "legR"];
const ZI = PTS.map((n) => ZONE[n]);
// how much each zone's damage hurts and bleeds (per unit of damage)
const PAIN = { head: 1.2, neck: 1.3, chest: 1.0, pelvis: 1.1, armL: 0.7, armR: 0.7, legL: 0.85, legR: 0.85 };
// how much a hit there jolts the whole body (the knees, the tone) for a moment: a limb far less than the trunk
const SHOCK = { head: 1.0, neck: 1.0, chest: 1.0, pelvis: 0.9, armL: 0.3, armR: 0.3, legL: 0.65, legR: 0.65 };
// the points a hit to a zone lands on (momentum goes to these first)
const ZN = { head: ["top", "neck"], neck: ["neck", "top", "chest"], chest: ["chest", "spine", "shL", "shR"], pelvis: ["hips", "spine", "thL", "thR"],
  armL: ["elL", "shL", "haL"], armR: ["elR", "shR", "haR"], legL: ["knL", "thL", "anL"], legR: ["knR", "thR", "anR"] };
const BLEED = { head: 0.010, neck: 0.030, chest: 0.018, pelvis: 0.016, armL: 0.006, armR: 0.006, legL: 0.009, legR: 0.009 };
// a wound sits on a segment between two points
const SEGS = { head: [["neck", "top"]], neck: [["chest", "neck"]], chest: [["spine", "chest"], ["chest", "neck"]], pelvis: [["hips", "spine"]],
  armL: [["shL", "elL"], ["elL", "haL"]], armR: [["shR", "elR"], ["elR", "haR"]], legL: [["thL", "knL"], ["knL", "anL"]], legR: [["thR", "knR"], ["knR", "anR"]] };

const H = 1 / 90, G = 9.8 * H * H;
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const sm = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
const R = () => Pulse.random();

/* ---------------- quality tiers ---------------- */
const TIERS = [
  { name: "high",    slots: 6, iter: 8, grab: true,  flail: true,  spasm: true,  budget: 2.4 },
  { name: "low",     slots: 3, iter: 6, grab: true,  flail: true,  spasm: true,  budget: 1.4 },
  { name: "verylow", slots: 1, iter: 5, grab: false, flail: false, spasm: false, budget: 0.8 }
];
export const Pulse = {
  random: Math.random,
  label: "LGE: Pulse",
  tier: 0, cfg: TIERS[0], slots: TIERS[0].slots, live: new Set(), ear: null,
  poseCost: 0, steps: 0, sleeping: 0,
  cost: 0, costAvg: 0, frames: 0,
  // the game's ragdoll class, if it wants solver settings applied per tier
  Ragdoll: null,
  setTier(t) {
    this.tier = Math.max(0, Math.min(2, t | 0)); this.cfg = TIERS[this.tier]; this.slots = this.cfg.slots;
    if (this.Ragdoll) this.Ragdoll.iter = this.cfg.iter;
    // over budget now: the farthest ones go passive
    while (this.live.size > this.slots) { const f = this.farthest(); if (!f) break; f.demote(); }
  },
  dist(c) { const e = this.ear, h = c.r.p[0]; return e ? Math.hypot(h.x - e.x, h.z - e.z) : 0; },
  // Evict lower-priority bodies first, then use distance within a class.
  farthest() {
    let far = null, distance = -1, rank = Infinity;
    for (const c of this.live) {
      const priority = c.priority || 0;
      if (priority > rank) continue;
      const d = this.dist(c);
      if (priority < rank || d > distance) { far = c; distance = d; rank = priority; }
    }
    return far;
  },
  // a slot for c: free, or taken from someone farther away
  claim(c) {
    // a body the game stopped stepping (dropped, culled, handed back to animation) gives its slot back
    if (!this.canClaim(c.r.p[0], c.priority)) return false;
    if (this.live.size >= this.slots) this.farthest().demote();
    this.live.add(c);
    return true;
  },
  prune() {
    for (const c of this.live) if (!c.on || this.frames - c.seen > 20) c.demote();
  },
  canClaim(point, priority = 0) {
    if (this.free()) return true;
    const f = this.farthest(), e = this.ear;
    if (f && priority !== (f.priority || 0)) return priority > (f.priority || 0);
    return !!(e && f && this.dist(f) > Math.hypot(point.x - e.x, point.z - e.z) + 2);
  },
  free() { this.prune(); return this.live.size < this.slots; },
  // once per frame: keep the time the controllers take inside the tier's budget (ms) by giving up slots, and take them back when there's room
  frame() {
    this.frames++;
    this.prune();
    this.last = { physics: this.cost - this.poseCost, pose: this.poseCost, steps: this.steps, sleeping: this.sleeping };
    this.poseCost = this.steps = this.sleeping = 0;
    this.costAvg += (this.cost - this.costAvg) * 0.1; this.cost = 0;
    if ((this.frames & 15) !== 0) return;
    const b = this.cfg.budget;
    if (this.costAvg > b && this.slots > 1) { this.slots--; while (this.live.size > this.slots) { const f = this.farthest(); if (!f) break; f.demote(); } }
    else if (this.costAvg < b * 0.5 && this.slots < this.cfg.slots) this.slots++;
  },
  stats() { return { ...this.last, tier: this.cfg.name, slots: this.slots, live: this.live.size, ms: +this.costAvg.toFixed(3) }; }
};


/* ---------------- injuries ---------------- */
export class Injuries {
  constructor() {
    this.part = {}; for (const z of ZONES) this.part[z] = { dmg: 0, frac: 0, bleed: 0 };
    this.pain = 0; this.blood = 0; this.adren = 0; this.shock = 0; this.wounds = []; this.t = 0; this.dying = 0; this.dieT = 0; this.down = 0;
  }
  static of(holder) { return holder.inj || (holder.inj = new Injuries()); }
  /* a hit: zone, damage (game hp), kind ("bullet" | "blade" | "blunt" | "car" | "blast" | "fall"), where (point), the body's points now (for the wound's place) */
  add(zone, damage, kind = "bullet", point = null, pts = null, energy = 0) {
    const p = this.part[zone] || this.part.chest, z = this.part[zone] ? zone : "chest", d = clamp(damage / 100, 0, 1.5);
    p.dmg = clamp(p.dmg + d * (kind === "blunt" ? 0.6 : 1));
    // bones: blunt force and cars break limbs (more with energy); a round that lands on a knee or elbow shatters it
    if (z.startsWith("leg") || z.startsWith("arm")) {
      let chance = kind === "car" ? clamp((energy - 4) / 10) : kind === "blunt" ? clamp(d * 0.9 + energy * 0.03) : kind === "fall" ? clamp((energy - 7) / 6) : kind === "blast" ? 0.3 * d : 0.18 * d;
      if (pts && point && (kind === "bullet" || kind === "blunt")) {
        const j = pts[I[z === "legL" ? "knL" : z === "legR" ? "knR" : z === "armL" ? "elL" : "elR"]];
        if (j && j.distanceTo(point) < 0.11) chance = Math.max(chance, kind === "bullet" ? 0.85 : 0.5);
      }
      if (R() < chance) p.frac = 1;
    }
    p.bleed += (kind === "blunt" || kind === "fall" ? 0.15 : kind === "blade" ? 1.6 : 1) * BLEED[z] * d * 10;
    this.pain = clamp(this.pain + d * PAIN[z] * 1.4 + (p.frac ? 0.35 : 0), 0, 2);
    this.shock = clamp(this.shock + (0.15 + d * 0.8) * SHOCK[z]);
    // the moment of the hit: the flinch reads it (where, how bad, when)
    this.hitT = this.t; this.hitZ = z; this.hitSev = clamp(d * 1.6 + 0.15); if (point) (this.hitP || (this.hitP = new THREE.Vector3())).copy(point); else this.hitP = null;
    this.adren = clamp(this.adren + 0.45);
    if (pts && point && kind !== "blast" && kind !== "fall") this.anchor(z, point, pts, d);
    return p;
  }
  // a wound on the nearest segment of the zone: where along it, and which way round
  anchor(zone, point, pts, sev) {
    let best = null, bd = 1e9;
    for (const [a, b] of SEGS[zone]) {
      const A = pts[I[a]], B = pts[I[b]]; _s.copy(B).sub(A); const L2 = _s.lengthSq() || 1e-6;
      const t = clamp(_t.copy(point).sub(A).dot(_s) / L2); _u.copy(A).addScaledVector(_s, t); const d = _u.distanceToSquared(point);
      if (d < bd) { bd = d; best = { a: I[a], b: I[b], t }; }
    }
    if (!best) return;
    frameOf(pts, best.a, best.b, _x, _y); _t.copy(point).sub(_u.copy(pts[best.a]).lerp(pts[best.b], best.t));
    const c1 = _t.dot(_x), c2 = _t.dot(_y), l = Math.hypot(c1, c2) || 1;
    const w = this.wounds.find((q) => q.a === best.a && q.b === best.b && Math.abs(q.t - best.t) < 0.25);
    if (w) { w.sev = clamp(w.sev + sev); return; }
    this.wounds.push({ zone, a: best.a, b: best.b, t: best.t, c1: c1 / l, c2: c2 / l, sev: clamp(sev + 0.2) });
    if (this.wounds.length > 6) { this.wounds.sort((p, q) => q.sev - p.sev); this.wounds.length = 6; }
  }
  // the wound's place on the body now
  where(w, pts, out) {
    frameOf(pts, w.a, w.b, _x, _y);
    return out.copy(pts[w.a]).lerp(pts[w.b], w.t).addScaledVector(_x, w.c1 * 0.075).addScaledVector(_y, w.c2 * 0.075);
  }
  tick(dt) {
    this.t += dt;
    const clot = Math.exp(-dt / 90); let bleed = 0; for (const z of ZONES) { const p = this.part[z]; bleed += p.bleed; p.bleed *= clot; }   // clots, slowly
    this.blood = clamp(this.blood + bleed * dt * 0.02);
    this.shock *= Math.exp(-dt / 0.7); this.adren *= Math.exp(-dt / 40);
    this.pain = Math.max(this.pain * Math.exp(-dt / 240), this.hurt() * 0.6);
    if (this.dying > 0) this.dieT += dt;
  }
  hurt() { let s = 0; for (const z of ZONES) s += this.part[z].dmg * PAIN[z] + this.part[z].frac * 0.3; return s; }
  // overall muscle strength 0..1
  get tone() {
    let t = 1 - 0.42 * Math.max(0, this.pain - this.adren * 0.6) - 1.6 * Math.max(0, this.blood - 0.12) - 0.55 * this.shock;
    if (this.dying > 0) t *= Math.max(0, 1 - Math.pow(this.dieT / this.dying, 1.4));
    return clamp(t);
  }
  // a limb's (or the torso's) strength 0..1
  str(zone, tone = this.tone) { const p = this.part[zone]; return p ? tone * (1 - 0.72 * p.dmg) * (p.frac ? 0.05 : 1) : tone; }
  // walking about hurt: how much of a limp (0..1) and on which side
  limp() {
    const L = 1 - this.str("legL", 1), Rr = 1 - this.str("legR", 1);
    return L > Rr ? { side: "L", k: clamp(L * 1.4) } : { side: "R", k: clamp(Rr * 1.4) };
  }
  canStand() { return this.tone > 0.4 && this.str("legL") > 0.3 && this.str("legR") > 0.3 && this.blood < 0.35; }
  // dying: tone runs out over secs
  kill(secs) { if (!(this.dying > 0) || secs < this.dying - this.dieT) { this.dying = Math.max(0.05, secs); this.dieT = 0; } }
}
const _s = new THREE.Vector3(), _t = new THREE.Vector3(), _u = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3();
// two axes across a segment (one roughly to the body's right)
function frameOf(pts, a, b, X, Y) {
  const A = pts[a], B = pts[b]; _s.copy(B).sub(A).normalize();
  X.copy(pts[I.thR]).sub(pts[I.thL]); X.addScaledVector(_s, -X.dot(_s)); if (X.lengthSq() < 1e-6) X.set(1, 0, 0).addScaledVector(_s, -_s.x); X.normalize();
  Y.crossVectors(_s, X).normalize();
}

/* ---------------- the controller ---------------- */
const STATES = ["balance", "kneel", "fall", "air", "ground", "rise", "stood", "limp", "swim"];
// relaxed standing pose built from the body's own bone lengths (x: right, y: up, z: forward, from the hips)
function relaxedPose(r) {
  const P = r.p, ref = new Float32Array(N * 3);
  _x.copy(P[I.thR]).sub(P[I.thL]).setY(0); if (_x.lengthSq() < 1e-6) _x.set(1, 0, 0); _x.normalize();
  _y.set(0, 1, 0); _s.crossVectors(_y, _x).normalize();   // forward
  const L = (a, b) => P[I[a]].distanceTo(P[I[b]]);
  const put = (n, x, y, z) => { const k = I[n] * 3; ref[k] = x; ref[k + 1] = y; ref[k + 2] = z; };
  const at = (n) => [ref[I[n] * 3], ref[I[n] * 3 + 1], ref[I[n] * 3 + 2]];
  put("hips", 0, 0, 0);
  put("spine", 0, L("hips", "spine"), -0.01); { const s = at("spine"); put("chest", 0, s[1] + L("spine", "chest"), 0); }
  { const c = at("chest"); put("neck", 0, c[1] + L("chest", "neck"), 0.01); } { const n = at("neck"); put("top", 0, n[1] + L("neck", "top"), 0.02); }
  for (const [s, sd] of [["L", -1], ["R", 1]]) {
    const c = at("chest"), half = L("shL", "shR") / 2, shY = c[1] + Math.sqrt(Math.max(0.0001, L("chest", "sh" + s) ** 2 - half * half));
    put("sh" + s, sd * half, shY, 0); put("el" + s, sd * (half + 0.03), shY - L("sh" + s, "el" + s), 0.01);
    put("ha" + s, sd * (half + 0.04), shY - L("sh" + s, "el" + s) - L("el" + s, "ha" + s) + 0.02, 0.06);
    const th = _t.copy(P[I["th" + s]]).sub(P[I.hips]), tx = th.dot(_x), ty = th.y;
    put("th" + s, tx, ty, 0); const kn = ty - L("th" + s, "kn" + s); put("kn" + s, tx, kn, 0.03);
    const an = kn - L("kn" + s, "an" + s); put("an" + s, tx, an, -0.01); put("to" + s, tx * 1.05, an - 0.05, Math.max(0.08, L("an" + s, "to" + s) * 0.95));
  }
  return ref;
}

export class Active {
  /* rag: the ragdoll; o: { inj, state, alive, hard (impact speed), dying (secs), owner } */
  constructor(rag, o = {}) {
    this.r = rag;
    this.seen = Pulse.frames;
    this.priority = o.priority || 0;
    this.on = Pulse.claim(this);
    if (!this.on) return;
    rag.ctl = this;
    this.inj = o.inj || new Injuries(); this.alive = o.alive !== false; this.owner = o.owner || null;
    if (o.dying) this.inj.kill(o.dying);
    this.ref = relaxedPose(rag);
    const P = rag.p;
    this.leg = P[I.thL].distanceTo(P[I.knL]) + P[I.knL].distanceTo(P[I.anL]);
    this.arm = P[I.shL].distanceTo(P[I.elL]) + P[I.elL].distanceTo(P[I.haL]);
    this.hipsH = Math.max(0.6, -this.ref[I.anL * 3 + 1] + 0.07);
    // points the animation sank into the ground come up without a kick (moving both ends of their velocity)
    // (the body comes up as one: the foot is a rigid triangle with the shin, so a sunk toe lifts the whole body)
    let lift = 0;
    for (let i = 0; i < N; i++) { const p = P[i], d = rag.w.heightAt(p.x, p.z) + rag.rad[i] - p.y; if (d > lift && d < 0.2) lift = d; }
    if (lift > 0) for (let i = 0; i < N; i++) { P[i].y += lift; rag.o[i].y += lift; }
    // the ankle's own height off the ground (from the skeleton when it's standing on it)
    const g0 = rag.w.heightAt(P[I.anL].x, P[I.anL].z), a0 = Math.min(P[I.anL].y, P[I.anR].y) - g0, ar = rag.rad[I.anL] || 0.06;
    this.ankH = a0 >= ar - 0.005 && a0 < 0.14 ? a0 : ar + 0.01;
    // the rig's foot is a rigid triangle with the shin: the heel under the ankle stands as tall as the ankle does,
    // so a flat foot stays flat instead of rocking forward onto the toe
    rag.rad[I.anL] = rag.rad[I.anR] = Math.max(ar, this.ankH);
    this.anc = [new THREE.Vector3(), new THREE.Vector3()]; this.ancOn = [0, 0];
    this.hard = o.hard || 0;
    this.state = ""; this.st = 0; this.t = 0; this.steps = 0; this.swing = null; this.calm = 0; this.low = 0; this.air = 0;
    this.grip = [null, null]; this.gripCd = [0, 0]; this.want = null; this.tries = 0; this.seed = R() * 100;
    this.com = new THREE.Vector3(); this.vcom = new THREE.Vector3(); this.f = new THREE.Vector3(); this.rt = new THREE.Vector3(); this.up = new THREE.Vector3();
    this.fy = new THREE.Vector3(); this.ry = new THREE.Vector3(); this.cp = new THREE.Vector3(); this.sup = new THREE.Vector3();
    this.plant = [0, 0]; this.gnd = [0, 0];
    this.mass = 0; for (let i = 0; i < N; i++) this.mass += 1 / rag.im[i];

    // struck hard (a car, a blast): the feet are already gone
    this.go(o.state || (!this.alive ? "limp" : this.hard > 4 ? "fall" : "balance"));
  }
  get tone() { return this.alive ? this.inj.tone : 0; }
  str(z) { return this.alive ? this.inj.str(z) : 0; }
  // what holds the trunk up: the back and core, weakened by a wound there but far less than the wound's own muscles
  trunk() { if (!this.alive) return 0; const p = this.inj.part; return this.tone * (1 - 0.35 * Math.max(p.chest.dmg, p.pelvis.dmg)) * (p.pelvis.frac ? 0.3 : 1); }
  go(s) { if (this.state === s) return; this.state = s; this.st = 0; if (s === "balance") { this.steps = 0; this.swing = null; } if (s !== "balance") this.swing = null; this.r.sleep = 0; }
  demote() { this.on = false; Pulse.live.delete(this); }
  release() { this.demote(); }
  awake() { return this.on && this.state !== "limp"; }
  // the game asks them to get up (or not)
  rise() { if (this.state === "ground" || this.state === "fall") this.want = "up"; else if (this.state === "kneel" && this.canRise()) { this.tries++; this.go("rise"); } }
  canRise() { return this.alive && this.inj.canStand(); }

  // PD motor on point i toward (tx, ty, tz); a >= 0: pushes off point a (internal), else external. gc lifts against gravity (0..1)
  motor(i, a, tx, ty, tz, kp, kd, gc = 0) {
    const r = this.r; if (r.gone[i] || (a >= 0 && r.gone[a]) || kp <= 0) return;
    const p = r.p[i], o = r.o[i];
    if (a < 0) {
      if (tx === tx) o.x -= (tx - p.x) * kp - (p.x - o.x) * kd;
      if (ty === ty) o.y -= (ty - p.y) * kp - (p.y - o.y) * kd;
      if (tz === tz) o.z -= (tz - p.z) * kp - (p.z - o.z) * kd;
    } else {
      const P = r.p[a], A = r.o[a], m = r.im[a] / r.im[i];
      if (tx === tx) { const dv = (tx - p.x) * kp - ((p.x - o.x) - (P.x - A.x)) * kd; o.x -= dv; A.x += dv * m; }
      if (ty === ty) { const dv = (ty - p.y) * kp - ((p.y - o.y) - (P.y - A.y)) * kd; o.y -= dv; A.y += dv * m; }
      if (tz === tz) { const dv = (tz - p.z) * kp - ((p.z - o.z) - (P.z - A.z)) * kd; o.z -= dv; A.z += dv * m; }
    }
    if (gc) o.y -= G * gc;
  }
  // the point's relaxed-pose place in the upright frame at the hips (+ dx, dy, dz in that frame)
  refAt(i, out, dx = 0, dy = 0, dz = 0) {
    const k = i * 3, h = this.r.p[I.hips];
    return out.set(h.x, h.y, h.z).addScaledVector(this.ry, this.ref[k] + dx).addScaledVector(this.fy, this.ref[k + 2] + dz).setY(h.y + this.ref[k + 1] + dy);
  }
  // to a point's ref relative to its parent (holds the shape without holding the place)
  hold(i, kp, kd, gc) {
    const a = PAR[i]; if (a < 0) return;
    const k = i * 3, ka = a * 3, A = this.r.p[a];
    const dx = this.ref[k] - this.ref[ka], dy = this.ref[k + 1] - this.ref[ka + 1], dz = this.ref[k + 2] - this.ref[ka + 2];
    this.motor(i, a, A.x + this.ry.x * dx + this.fy.x * dz, A.y + dy, A.z + this.ry.z * dx + this.fy.z * dz, kp, kd, gc);
  }
  sense() {
    const r = this.r, P = r.p;
    this.com.set(0, 0, 0); this.vcom.set(0, 0, 0); let m = 0;
    for (let i = 0; i < N; i++) { if (r.gone[i]) continue; const w = 1 / r.im[i], p = P[i], o = r.o[i]; m += w; this.com.addScaledVector(p, w); this.vcom.x += (p.x - o.x) * w; this.vcom.y += (p.y - o.y) * w; this.vcom.z += (p.z - o.z) * w; }
    this.com.multiplyScalar(1 / m); this.vcom.multiplyScalar(1 / (m * H));
    this.rt.copy(P[I.thR]).sub(P[I.thL]); if (this.rt.lengthSq() < 1e-6) this.rt.set(1, 0, 0); this.rt.normalize();
    this.up.copy(P[I.neck]).sub(P[I.hips]); if (this.up.lengthSq() < 1e-6) this.up.set(0, 1, 0); this.up.normalize();
    this.f.crossVectors(this.up, this.rt); if (this.f.lengthSq() < 1e-6) this.f.copy(r.fwd); this.f.normalize();
    // the upright frame: facing from the body's forward (or its hips when that lies flat)
    this.fy.copy(this.f).setY(0); if (this.fy.lengthSq() < 0.04) this.fy.copy(this.up).multiplyScalar(-Math.sign(this.f.y || 1)).setY(0);
    if (this.fy.lengthSq() < 1e-6) this.fy.copy(r.fwd); this.fy.normalize();
    this.ry.set(-this.fy.z, 0, this.fy.x);   // right = forward x up
    const w = r.w;
    for (let s = 0; s < 2; s++) {
      const an = s ? I.anR : I.anL, to = s ? I.toR : I.toL, A = P[an], g = w.heightAt(A.x, A.z); this.gnd[s] = g;
      // planted with a little give either way, so a foot doesn't flicker on and off the ground
      const lift = A.y - g - this.ankH, was = this.plant[s];
      this.plant[s] = !r.gone[an] && (r.pen[an] > 0 || r.pen[to] > 0 && lift < 0.06 || lift < (was ? 0.05 : 0.025)) ? 1 : 0;
      if (!this.plant[s] || (this.swing && this.swing.s === s)) this.ancOn[s] = 0;
    }
    this.gY = w.heightAt(P[I.hips].x, P[I.hips].z);
    this.hh = P[I.hips].y - this.gY;
    let c = 0; for (let i = 0; i < N; i++) if (r.pen[i] > 0) c++; this.contacts = c;
  }
  // every physics substep, from the ragdoll's step
  sub() {
    const r = this.r; this.t += H; this.st += H; this.seen = Pulse.frames;
    const tone = this.tone;
    if (!this.alive || tone < 0.06) this.go("limp");
    // limp in the air is still nothing to do: give the slot to someone who can use it
    if (this.state === "limp") { this.demote(); return; }
    this.sense();
    // in deep water the body floats and treads water (buoy); on the way out it's a stumble onto the shore
    if (r.wet >= 4 && this.alive) { if (this.state !== "swim") this.go("swim"); return; }
    if (this.state === "swim") this.go(this.plant[0] || this.plant[1] ? "balance" : "fall");

    this.air = this.contacts === 0 && !this.plant[0] && !this.plant[1] ? this.air + H : 0;
    for (let s = 0; s < 2; s++) this.gripCd[s] = Math.max(0, this.gripCd[s] - H);
    if (this.air > 0.12 && !this.plant[0] && !this.plant[1] && this.state !== "air" && this.state !== "ground" && this.hh > this.hipsH * 0.6) this.go("air");
    switch (this.state) {
      case "balance": this.balance(tone); break;
      case "fall": this.fall(tone); break;
      case "kneel": this.kneel(tone); break;
      case "air": this.airborne(tone); break;
      case "ground": this.ground(tone); break;
      case "rise": this.rising(tone); break;
      case "stood": this.balance(tone, true); break;
    }
    if (Pulse.cfg.grab && (this.state === "balance" || this.state === "fall" || this.state === "air")) this.grab(tone);
    else this.letGo();
  }

  /* ---- standing: support, posture, capture point, stepping ---- */
  balance(tone, stood = false) {
    const r = this.r, P = r.p, inj = this.inj;
    // each planted leg takes the share of the weight that's over it, and holds what its strength allows of that share
    const aL = P[I.anL], aR = P[I.anR], c = this.com;
    const dL = Math.hypot(aL.x - c.x, aL.z - c.z), dR = Math.hypot(aR.x - c.x, aR.z - c.z);
    let shL = this.plant[0] ? (this.plant[1] ? dR / (dL + dR + 1e-6) : 1) : 0, shR = this.plant[1] ? 1 - shL : 0;
    if (this.swing) { if (this.swing.s) { shR = 0; shL = this.plant[0] ? 1 : 0; } else { shL = 0; shR = this.plant[1] ? 1 : 0; } }
    const sL = this.plant[0] ? this.str("legL") : 0, sR = this.plant[1] ? this.str("legR") : 0;
    const cL = shL > 0 ? clamp(sL / Math.max(0.05, shL)) : 0, cR = shR > 0 ? clamp(sR / Math.max(0.05, shR)) : 0;
    const upright = this.up.y;
    const legs = shL * cL + shR * cR;
    let sup = legs * sm((upright - 0.3) / 0.45);
    // the shock of a hit takes the knees for a moment
    sup *= 1 - 0.5 * inj.shock;
    // where the weight is going: the capture point, against the planted feet
    const h = Math.max(0.4, this.com.y - Math.min(this.gnd[0], this.gnd[1])), w0 = Math.sqrt(h / 9.8);
    this.cp.set(this.com.x + this.vcom.x * w0, 0, this.com.z + this.vcom.z * w0);
    let n = 0; this.sup.set(0, 0, 0);
    for (let s = 0; s < 2; s++) if (this.plant[s] && !(this.swing && this.swing.s === s)) { const A = P[s ? I.anR : I.anL]; this.sup.x += A.x; this.sup.z += A.z; n++; }
    if (!n) { this.low += H; if (this.low > 0.25) this.go("fall"); return; }
    this.sup.multiplyScalar(1 / n); this.sup.addScaledVector(this.fy, 0.02);
    // where the weight is headed against the feet: inside them is fine, past their edge needs a step
    const cpOff = this.offFeet(this.cp.x, this.cp.z);
    let ex, ez;
    if (cpOff > 0) { ex = this.cp.x - this.nx; ez = this.cp.z - this.nz; } else { ex = (this.cp.x - this.sup.x) * 0.4; ez = (this.cp.z - this.sup.z) * 0.4; }
    const err = Math.hypot(this.cp.x - this.sup.x, this.cp.z - this.sup.z);
    // the feet only hold up what's over them: weight past their edge pivots the body over them (an inverted pendulum)
    const over = this.offFeet(this.com.x, this.com.z), tx = this.com.x - this.nx, tz = this.com.z - this.nz;
    sup *= sm(1 - (over - 0.18) / 0.25); this.supK = sup; this.over = over;
    if (over > 0) { const hh = Math.max(0.5, this.com.y - this.gY), a = 9.8 * over / hh / (over + 0.09); for (const i of CORE) if (!r.gone[i]) { r.o[i].x -= tx * a * H * H; r.o[i].z -= tz * a * H * H; } }
    // carry the weight: lift (ground reaction through the legs) and hold the hips at standing height
    const hT = this.hipsH * (this.swing ? 0.95 : 0.97) * (0.82 + 0.18 * sup);
    for (let i = 0; i < N; i++) {
      const z = ZI[i], leg = z === "legL" ? 0 : z === "legR" ? 1 : -1;
      if (leg < 0) r.o[i].y -= G * sup;
      else if (i === I.thL || i === I.thR) r.o[i].y -= G * Math.min(sup, this.plant[leg] ? (leg ? cR : cL) : sup);
      else if (i === I.knL || i === I.knR) r.o[i].y -= G * (this.plant[leg] ? (leg ? cR : cL) : 0.6 * sup);
    }
    this.motor(I.hips, -1, NaN, Math.min(this.gnd[0], this.gnd[1]) + hT, NaN, 0.05 * sup, 0.3 * sup);
    // posture: torso and head upright over the hips, shoulders square; strength from tone and the torso's health
    const sT = this.trunk() * (0.4 + 0.6 * sup), sN = this.str("neck");
    for (const i of [I.spine, I.chest]) this.hold(i, 0.05 * sT, 0.3 * sT, 0);
    this.hold(I.neck, 0.045 * sT, 0.3 * sT, 0); this.hold(I.top, 0.04 * sN, 0.28 * sN, 0);
    for (const i of [I.shL, I.shR]) this.hold(i, 0.04 * sT, 0.28 * sT, 0);
    this.flinch(tone);
    // ankle/hip strategy: push the weight back over the feet (bounded by friction and leg strength)
    const ka = clamp(sup), amax = 2.5 * ka * (1 - 0.6 * inj.shock);
    let ax = -(25 * ex + 4 * this.vcom.x), az = -(25 * ez + 4 * this.vcom.z);
    const al = Math.hypot(ax, az); if (al > amax) { ax *= amax / al; az *= amax / al; }
    for (const i of CORE) if (!r.gone[i]) { r.o[i].x -= ax * H * H; r.o[i].z -= az * H * H; }
    // arms: hang, or out to the sides when the balance is going
    const wob = clamp((err - 0.06) / 0.25);
    this.arms(tone, wob, ex, ez);
    // legs: planted ones stay under the hips (knee a little forward, toes flat), a swing leg steps
    for (let s = 0; s < 2; s++) {
      if (this.swing && this.swing.s === s) continue;
      const kn = s ? I.knR : I.knL, an = s ? I.anR : I.anL, to = s ? I.toR : I.toL, th = s ? I.thR : I.thL, ls = s ? sR : sL;
      const T = P[th], A = P[an];
      this.motor(kn, th, (T.x + A.x) / 2 + this.fy.x * 0.06, (T.y + A.y) / 2, (T.z + A.z) / 2 + this.fy.z * 0.06, 0.03 * (0.3 + ls), 0.25, 0);
      if (this.plant[s]) {
        // a planted foot stays where it landed (static friction) unless it's dragged too far
        const Q = this.anc[s], O = r.o[an], fv = Math.hypot(A.x - O.x, A.z - O.z) / H;
        // a foot swept faster than friction can hold just slides
        if (fv > 1.6) { this.ancOn[s] = 0; continue; }
        if (!this.ancOn[s] || Math.hypot(A.x - Q.x, A.z - Q.z) > 0.12) { Q.set(A.x, 0, A.z); this.ancOn[s] = 1; }
        // held by friction: as much as the ground can take each substep, no more
        let mx = (Q.x - A.x) * 0.3, mz = (Q.z - A.z) * 0.3; const ml = Math.hypot(mx, mz), cap = 0.004;
        if (ml > cap) { mx *= cap / ml; mz *= cap / ml; }
        A.x += mx; A.z += mz; r.o[an].x += mx * 0.6; r.o[an].z += mz * 0.6;
        if (A.y > this.gnd[s] + this.ankH) A.y -= Math.min(0.003, (A.y - this.gnd[s] - this.ankH) * 0.2);
        this.motor(to, an, A.x + this.fy.x * 0.12, this.gnd[s] + this.ankH - 0.04, A.z + this.fy.z * 0.12, 0.04, 0.3, 0);
      }
      else this.motor(an, th, T.x, this.gnd[s] + this.ankH, T.z, 0.03 * tone, 0.2, 0.5 * tone);
    }
    // stepping
    const maxStep = this.leg * 0.85;
    if (this.swing) this.stepOn(tone, maxStep);
    else if ((cpOff > 0.03 || err > 0.3) && sup > 0.15 && this.st > 0.05) {
      if (this.steps >= 2 + Math.round(4 * tone) || err > maxStep * 1.5) { this.go("fall"); return; }
      // the foot that helps most: farther from where the weight is going (unless the other leg can't hold us)
      const dL = Math.hypot(P[I.anL].x - this.cp.x, P[I.anL].z - this.cp.z), dR = Math.hypot(P[I.anR].x - this.cp.x, P[I.anR].z - this.cp.z);
      let s = dL > dR ? 0 : 1; if ((s ? sL : sR) < 0.12 && (s ? sR : sL) > 0.25) s = 1 - s;
      const A = P[s ? I.anR : I.anL];
      this.swing = { s, u: 0, dur: 0.2 + 0.12 * (1 - tone) + 0.05 * R(), fx: A.x, fy: A.y, fz: A.z, tx: 0, tz: 0 };
      this.steps++;
    }
    // the legs are going (not a push): down onto the knees under control rather than folding
    // (staying up takes more than bare strength to hold the weight: weak legs sink well before they'd fold)
    if (clamp((sL + sR) / 1.6) < 0.5 && this.st > 0.25 && this.plant[0] && this.plant[1] && cpOff < 0.1 && !this.swing && this.canKneel(upright)) { this.sink = (this.sink || 0) + H; if (this.sink > 0.15) { this.sink = 0; this.go("kneel"); return; } } else this.sink = 0;
    // too low, too bent, too little left to stand on: it's a fall
    if (sup < 0.18 || this.hh < this.hipsH * 0.55 || upright < 0.45) { this.low += H; if (this.low > 0.12) { this.go(this.canKneel(upright) ? "kneel" : "fall"); return; } } else this.low = 0;
    // settled: back on their feet
    if (cpOff < 0.01 && Math.hypot(this.vcom.x, this.vcom.z) < 0.3 && upright > 0.92 && this.plant[0] && this.plant[1] && !this.swing) { this.calm += H; if (this.calm > 0.35) this.go("stood"); }
    else this.calm = 0;
  }
  /* the flinch: for a moment after a hit the body curls around it (trunk toward the wound and down, a hit arm
     drawn in), scaled by how bad the hit was and the strength to do it. The shift of weight it makes is what
     the balance then has to catch: a stagger, steps, or the knees */
  flinch(tone) {
    const inj = this.inj, age = inj.t - (inj.hitT ?? -9); if (age > 0.6 || !inj.hitP) return;
    const k = inj.hitSev * tone * sm(1 - age / 0.6) * sm(age / 0.05), P = this.r.p, W = inj.hitP, z = inj.hitZ;
    if (k < 0.02) return;
    if (z === "armL" || z === "armR") {
      const s = z === "armR" ? 1 : 0, ha = s ? I.haR : I.haL, el = s ? I.elR : I.elL, C = P[I.chest], sa = this.str(z);
      this.motor(ha, I.chest, C.x + this.fy.x * 0.16 + this.ry.x * (s ? 0.08 : -0.08), C.y - 0.12, C.z + this.fy.z * 0.16 + this.ry.z * (s ? 0.08 : -0.08), 0.05 * k * (0.3 + sa), 0.3, 0);
      this.motor(el, I.chest, C.x + this.ry.x * (s ? 0.2 : -0.2), C.y - 0.22, C.z + this.ry.z * (s ? 0.2 : -0.2), 0.03 * k * (0.3 + sa), 0.3, 0);
      this.motor(I.top, I.chest, P[I.top].x + (W.x - P[I.top].x) * 0.15, NaN, P[I.top].z + (W.z - P[I.top].z) * 0.15, 0.015 * k, 0.25, 0);
      return;
    }
    // the trunk folds toward the wound: the top of the body pulled toward it and down, the shoulders round
    const hp = P[I.hips], T = P[I.top], C = P[I.chest];
    let dx = W.x - hp.x, dz = W.z - hp.z; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
    const fold = z === "legL" || z === "legR" ? 0.08 : z === "head" || z === "neck" ? 0.12 : 0.24;
    this.motor(I.top, I.hips, T.x + dx * fold * 1.4, T.y - fold * 0.9, T.z + dz * fold * 1.4, 0.035 * k, 0.25, 0);
    this.motor(I.chest, I.hips, C.x + dx * fold, C.y - fold * 0.5, C.z + dz * fold, 0.03 * k, 0.25, 0);
    for (const sh of [I.shL, I.shR]) this.motor(sh, I.chest, P[sh].x + dx * fold * 0.6, P[sh].y - 0.03, P[sh].z + dz * fold * 0.6, 0.015 * k, 0.25, 0);
  }
  // the legs went but the body is still upright and not being thrown: down onto the knees, not flat
  canKneel(upright) {
    const v = Math.hypot(this.vcom.x, this.vcom.z), sT = this.trunk();
    return this.alive && this.tone > 0.08 && upright > 0.7 && v < 1.4 && sT > 0.07 && this.hard <= 4 && !this.r.gone[I.knL] && !this.r.gone[I.knR];
  }
  /* on the knees: the knees take the weight, the trunk is held up as far as its strength (tone, the chest and
     pelvis) allows, hands on the wound. Weakening tips the trunk forward or to the side until it goes over
     (the fall then braces); strength coming back stands them up again */
  kneel(tone) {
    const r = this.r, P = r.p, inj = this.inj, hp = P[I.hips], g = this.gY;
    const sT = this.trunk(), sLg = Math.max(this.str("legL"), this.str("legR"));
    const hold = clamp(sT * 1.3) * (0.55 + 0.45 * clamp(sLg * 1.5)), k1 = sm(this.st / 0.45);
    // knees down under and a little ahead of the hips, shins back along the ground
    const kr = r.rad[I.knL] || 0.06, th = r.thigh || 0.42;
    // where the knees go is picked once, as they go down (chasing the hips each step walks them round in circles)
    if (this.st <= H || !this.kAt) { const f = this.fy, q = this.ry; this.kAt = [hp.x + f.x * 0.1, hp.z + f.z * 0.1, f.x, f.z, q.x, q.z]; }
    const [bx, bz, fx, fz, rx, rz] = this.kAt;
    for (let s = 0; s < 2; s++) {
      const kn = s ? I.knR : I.knL, an = s ? I.anR : I.anL, to = s ? I.toR : I.toL, sd = s ? 1 : -1;
      const kx = bx + rx * sd * 0.13, kz = bz + rz * sd * 0.13, kg = r.w.heightAt(kx, kz);
      this.motor(kn, -1, kx, kg + kr, kz, 0.035 * k1, 0.35, 0);
      // the foot is rigid to the shin here, so the toes tuck under on their own; only the shin is laid back
      this.motor(an, kn, kx - fx * 0.36, kg + 0.12, kz - fz * 0.36, 0.025 * k1, 0.3, 0);
      r.o[to].lerp(P[to], 0.15 * k1);   // and the foot's spin about the shin is damped, not left to whirl
    }
    // the knees carry it: everything above them is held up as far as the trunk can manage
    const kneeDown = r.pen[I.knL] > 0 || r.pen[I.knR] > 0 || Math.min(P[I.knL].y, P[I.knR].y) < g + kr + 0.05;
    const lift = kneeDown ? hold : Math.max(0.4 * hold, 0.75 * (1 - k1));   // on the way down the legs lower it, then the knees carry it
    for (let i = 0; i < N; i++) { const zz = ZI[i]; if (zz !== "legL" && zz !== "legR") r.o[i].y -= G * lift * 0.92; else if (i === I.thL || i === I.thR) r.o[i].y -= G * lift * 0.6; }
    this.motor(I.hips, -1, bx - fx * 0.12, g + th * (0.55 + 0.4 * hold), bz - fz * 0.12, 0.04 * hold * k1, 0.35, 0);   // hips over the knees
    // trunk and head, held as strength allows (it sags as it goes)
    for (const i of [I.spine, I.chest]) this.hold(i, 0.045 * hold, 0.3 * hold, 0);
    this.hold(I.neck, 0.04 * hold, 0.3 * hold, 0); this.hold(I.top, 0.035 * this.str("neck") * (0.5 + 0.5 * hold), 0.28, 0);
    for (const i of [I.shL, I.shR]) this.hold(i, 0.035 * hold, 0.28 * hold, 0);
    this.flinch(tone);
    // hands: on the wounds; a free hand goes down to the ground in front when the trunk starts to go
    const cl = this.clutch(tone, 1), tip = clamp((0.92 - this.up.y) / 0.35);
    for (let s = 0; s < 2; s++) {
      if (cl[s] && tip < 0.6) continue;
      const sh = s ? I.shR : I.shL, el = s ? I.elR : I.elL, ha = s ? I.haR : I.haL, sa = this.str(s ? "armR" : "armL"), S = P[sh];
      if (tip > 0.05) {
        const D = _c2.set(this.up.x, 0, this.up.z); if (D.lengthSq() < 1e-4) D.copy(this.fy); D.normalize();
        const gx = S.x + D.x * this.arm * 0.7, gz = S.z + D.z * this.arm * 0.7;
        this.motor(ha, sh, gx, r.w.heightAt(gx, gz) + 0.05, gz, 0.05 * sa * tip, 0.3, 0.4 * sa);
      } else { this.hold(el, 0.02 * sa, 0.2, 0.4 * sa); this.hold(ha, 0.02 * sa, 0.2, 0.4 * sa); }
    }
    // over it goes: the trunk can't hold, or it's been pushed past upright
    if (this.up.y < 0.5 || tone < 0.1 || (this.st > 0.5 && this.hh < th * 0.35) || Math.hypot(this.vcom.x, this.vcom.z) > 1.8) { this.go("fall"); return; }
    // can't get up from here: after a while on the knees they sink the rest of the way
    if (this.st <= H) this.kneelFor = 1.5 + 3 * R();
    if (!this.canRise() && this.st > this.kneelFor * (0.5 + tone)) { this.go("fall"); return; }
    // the strength came back: up again (the game hands back once they're standing)
    if (this.st > 1.2 + 1.5 * clamp(inj.pain) && inj.shock < 0.15 && this.canRise() && tone > 0.55 && this.want !== "stay") { this.tries++; this.go("rise"); }
  }
  // how far (m) a point on the ground lies outside the planted feet (0 = over them)
  offFeet(x, z) {
    const P = this.r.p, F = 0.09;
    const fs = [];
    for (let s = 0; s < 2; s++) if (this.plant[s] && !(this.swing && this.swing.s === s)) fs.push(s);
    if (!fs.length) return 9;
    const a = P[fs[0] ? I.anR : I.anL], b = P[fs[fs.length - 1] ? I.anR : I.anL];
    // the feet as a segment from ankle to ankle, pushed forward to the middle of the foot
    const ox = this.fy.x * 0.05, oz = this.fy.z * 0.05;
    const ax = a.x + ox, az = a.z + oz, bx = b.x + ox, bz = b.z + oz, dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const u = l2 > 1e-6 ? clamp(((x - ax) * dx + (z - az) * dz) / l2) : 0;
    const nx = ax + dx * u, nz = az + dz * u, d = Math.hypot(x - nx, z - nz);
    // the nearest point of the feet, toward (x, z)
    const k = d > F ? F / d : 1; this.nx = nx + (x - nx) * k; this.nz = nz + (z - nz) * k;
    return Math.max(0, d - F);
  }
  stepOn(tone, maxStep) {
    const r = this.r, P = r.p, S = this.swing, s = S.s;
    const th = s ? I.thR : I.thL, kn = s ? I.knR : I.knL, an = s ? I.anR : I.anL, to = s ? I.toR : I.toL, hp = P[I.hips];
    S.u += H / S.dur; const u = clamp(S.u), k = sm(u);
    // aim a little past the capture point, kept within a step of the hips and on this foot's side
    let tx = this.cp.x + (this.cp.x - this.sup.x) * 0.15, tz = this.cp.z + (this.cp.z - this.sup.z) * 0.15;
    let dx = tx - hp.x, dz = tz - hp.z; const dl = Math.hypot(dx, dz); if (dl > maxStep) { dx *= maxStep / dl; dz *= maxStep / dl; }
    const side = dx * this.ry.x + dz * this.ry.z, want = (s ? 1 : -1) * 0.06;
    if ((s && side < want) || (!s && side > want)) { dx += this.ry.x * (want - side); dz += this.ry.z * (want - side); }
    tx = hp.x + dx; tz = hp.z + dz;
    const g = r.w.heightAt(tx, tz), x = S.fx + (tx - S.fx) * k, z = S.fz + (tz - S.fz) * k, y = g + this.ankH + 0.12 * Math.sin(Math.PI * u) * (0.6 + 0.4 * tone);
    const sw = this.str(s ? "legR" : "legL");
    this.motor(an, th, x, y, z, 0.11 * (0.4 + 0.6 * sw), 0.45, 0.9);
    this.motor(to, an, x + this.fy.x * 0.14, y - 0.04, z + this.fy.z * 0.14, 0.05, 0.3, 0.8);
    this.motor(kn, th, (hp.x + x) / 2 + this.fy.x * (0.1 + 0.1 * Math.sin(Math.PI * u)), (P[th].y + y) / 2 + 0.05, (hp.z + z) / 2 + this.fy.z * (0.1 + 0.1 * Math.sin(Math.PI * u)), 0.05, 0.3, 0.6);
    if (u >= 1 || (u > 0.55 && r.pen[an] > 0)) this.swing = null;
  }
  // arms while upright: out to the sides against a fall, or hang; clutch the worst wound
  arms(tone, wob, ex, ez) {
    const P = this.r.p, cl = this.clutch(tone, 0.6);
    for (let s = 0; s < 2; s++) {
      if (cl[s] || this.grip[s]) continue;
      const sh = s ? I.shR : I.shL, el = s ? I.elR : I.elL, ha = s ? I.haR : I.haL, sa = this.str(s ? "armR" : "armL"), sd = s ? 1 : -1;
      if (wob > 0.02) {
        const S = P[sh], L = this.arm * 0.95, ox = this.ry.x * sd * 0.8 - ex * 1.2, oz = this.ry.z * sd * 0.8 - ez * 1.2, ol = Math.hypot(ox, oz) || 1;
        this.motor(ha, sh, S.x + ox / ol * L * 0.85, S.y + 0.05 + 0.2 * wob, S.z + oz / ol * L * 0.85, 0.05 * wob * sa, 0.3, 0.8 * sa);
        this.motor(el, sh, S.x + ox / ol * L * 0.45, S.y - 0.02, S.z + oz / ol * L * 0.45, 0.03 * wob * sa, 0.3, 0.6 * sa);
      } else { this.hold(el, 0.02 * sa, 0.2, 0.5 * sa); this.hold(ha, 0.02 * sa, 0.2, 0.5 * sa); }
    }
  }
  // hands to wounds: [left busy, right busy]
  clutch(tone, k) {
    const out = this._cl || (this._cl = [false, false]); out[0] = out[1] = false;
    const W = this.inj.wounds; if (!W.length || this.inj.pain < 0.12) return out;
    const P = this.r.p;
    let a = null, b = null; for (const w of W) { if (!a || w.sev > a.sev) { b = a; a = w; } else if (!b || w.sev > b.sev) b = w; }
    for (let s = 0; s < 2; s++) {
      const arm = s ? "armR" : "armL", sa = this.str(arm); if (sa < 0.1 || this.grip[s]) continue;
      // the worst wound not on this arm; the second hand goes to it too unless a second wound needs one
      let w = a && a.zone !== arm ? a : b && b.zone !== arm ? b : null;
      if (s === 1 && out[0] && b && b.sev > 0.3 && b.zone !== arm && w === a) w = b;   // two bad wounds: a hand on each
      if (!w) continue;
      const T = this.inj.where(w, P, _c1), sh = s ? I.shR : I.shL, ha = s ? I.haR : I.haL, el = s ? I.elR : I.elL;
      if (T.distanceTo(P[sh]) > this.arm * 1.05) continue;
      const g = clamp(this.inj.pain) * sa * k;
      this.motor(ha, I.chest, T.x + this.rt.x * (s ? 0.03 : -0.03), T.y, T.z + this.rt.z * (s ? 0.03 : -0.03), 0.06 * g, 0.35, 0.7 * sa);
      this.motor(el, sh, (P[sh].x + T.x) / 2 + this.rt.x * (s ? 0.1 : -0.1), (P[sh].y + T.y) / 2 - 0.06, (P[sh].z + T.z) / 2 + this.rt.z * (s ? 0.1 : -0.1), 0.02 * g, 0.25, 0.4 * sa);
      out[s] = true;
    }
    return out;
  }

  /* ---- falling: brace, protect the head ---- */
  fall(tone) {
    const r = this.r, P = r.p;
    const hs = Math.hypot(this.vcom.x, this.vcom.z), D = _c2;
    if (hs > 0.35) D.set(this.vcom.x / hs, 0, this.vcom.z / hs); else { D.set(this.up.x, 0, this.up.z); if (D.lengthSq() < 1e-4) D.copy(this.fy); D.normalize(); }
    const front = D.x * this.f.x + D.z * this.f.z;
    const spin = P[I.top].distanceTo(P[I.hips]) > 0.2 ? _c3.copy(P[I.top]).sub(r.o[I.top]).sub(_c4.copy(P[I.hips]).sub(r.o[I.hips])).length() / H / P[I.top].distanceTo(P[I.hips]) : 0;
    const cover = (this.hard > 9 || spin > 7) && tone > 0.15;
    const cl = this.clutch(tone, 0.25);
    for (let s = 0; s < 2; s++) {
      if (this.grip[s] || (cl[s] && !cover)) continue;
      const sh = s ? I.shR : I.shL, el = s ? I.elR : I.elL, ha = s ? I.haR : I.haL, sa = this.str(s ? "armR" : "armL"), sd = s ? 1 : -1, S = P[sh];
      if (sa < 0.05) continue;
      if (cover) {
        // forearms round the head
        const T = P[I.top], N2 = P[I.neck];
        this.motor(ha, I.chest, T.x + this.rt.x * sd * 0.09 + this.f.x * 0.04, (T.y + N2.y) / 2 + 0.04, T.z + this.rt.z * sd * 0.09 + this.f.z * 0.04, 0.07 * sa, 0.35, 0.6 * sa);
        this.motor(el, sh, N2.x + this.f.x * 0.18 + this.rt.x * sd * 0.12, N2.y, N2.z + this.f.z * 0.18 + this.rt.z * sd * 0.12, 0.05 * sa, 0.3, 0.5 * sa);
        continue;
      }
      // brace: the hands go to the ground where the body is going, shoulder-width apart
      const L = this.arm * (front > -0.35 ? 0.95 : 0.75);
      const gx = S.x + D.x * L + this.rt.x * sd * 0.1, gz = S.z + D.z * L + this.rt.z * sd * 0.1, g = r.w.heightAt(gx, gz);
      const k = 0.06 * sa * (0.5 + 0.5 * tone);
      this.motor(ha, sh, gx, Math.max(g + 0.05, S.y - L), gz, k, 0.32, 0.4 * sa);
      this.motor(el, sh, (S.x + gx) / 2 + this.rt.x * sd * 0.08, (S.y + g) / 2 + 0.06, (S.z + gz) / 2 + this.rt.z * sd * 0.08, k * 0.4, 0.25, 0.3 * sa);
    }
    // the head: face up off the ground going forward, chin tucked going back
    const N2 = P[I.neck], hl = P[I.neck].distanceTo(P[I.top]), sN = this.str("neck");
    if (front > -0.35) this.motor(I.top, I.neck, N2.x + this.up.x * hl * 0.8 - D.x * 0.06, N2.y + hl * 0.9, N2.z + this.up.z * hl * 0.8 - D.z * 0.06, 0.04 * sN, 0.3, 0.6 * sN);
    else this.motor(I.top, I.neck, N2.x + this.up.x * hl * 0.7 + this.f.x * 0.1, N2.y + hl * 0.6, N2.z + this.up.z * hl * 0.7 + this.f.z * 0.1, 0.05 * sN, 0.3, 0.6 * sN);
    // knees give a little
    for (const [kn, th] of [[I.knL, I.thL], [I.knR, I.thR]]) this.motor(kn, th, P[kn].x + this.f.x * 0.05, NaN, P[kn].z + this.f.z * 0.05, 0.01 * tone, 0.2, 0);
    // down: torso on the ground and slowed
    let torso = 0; for (const i of [I.hips, I.spine, I.chest]) if (r.pen[i] > 0) torso++;
    if ((torso >= 2 || this.hh < 0.3) && Math.hypot(this.vcom.x, this.vcom.y, this.vcom.z) < 1.2) this.go("ground");
    if (this.st > 4) this.go("ground");
  }
  airborne(tone) {
    const r = this.r, P = r.p;
    // ground coming: brace for it
    const vy = this.vcom.y, ttg = vy < -0.1 ? this.hh / -vy : 9;
    if (this.contacts > 0 || ttg < 0.28) { this.go("fall"); return; }
    if (!Pulse.cfg.flail || tone < 0.25) return;
    const w = this.t * (9 + this.seed % 3), k = tone;
    for (let s = 0; s < 2; s++) {
      const sh = s ? I.shR : I.shL, ha = s ? I.haR : I.haL, sa = this.str(s ? "armR" : "armL"), S = P[sh], ph = w + s * Math.PI, L = this.arm * 0.85;
      // arms windmill round the shoulder
      this.motor(ha, sh, S.x + (this.rt.x * (s ? 1 : -1) * 0.5 + this.f.x * Math.cos(ph)) * L, S.y + Math.sin(ph) * L, S.z + (this.rt.z * (s ? 1 : -1) * 0.5 + this.f.z * Math.cos(ph)) * L, 0.04 * sa * k, 0.25, 0);
      // legs pedal
      const th = s ? I.thR : I.thL, an = s ? I.anR : I.anL, kn = s ? I.knR : I.knL, T = P[th], sl = this.str(s ? "legR" : "legL"), pl = w * 0.8 + s * Math.PI;
      this.motor(kn, th, T.x + this.f.x * (0.2 + 0.15 * Math.cos(pl)), T.y - 0.3 + 0.1 * Math.sin(pl), T.z + this.f.z * (0.2 + 0.15 * Math.cos(pl)), 0.03 * sl * k, 0.25, 0);
      this.motor(an, kn, P[kn].x - this.f.x * 0.1, P[kn].y - 0.35, P[kn].z - this.f.z * 0.1, 0.02 * sl * k, 0.2, 0);
    }
  }

  /* ---- hands on things: car edges ---- */
  grab(tone) {
    const r = this.r, P = r.p, cars = r.cars;
    for (let s = 0; s < 2; s++) {
      const ha = s ? I.haR : I.haL, sh = s ? I.shR : I.shL, sa = this.str(s ? "armR" : "armL"), gp = this.grip[s];
      if (gp) {
        gp.t += H; const c = gp.c, W = carPoint(c, gp.lx, gp.ly, gp.lz, _c1), p = P[ha], o = r.o[ha];
        const ex = W.x - p.x, ey = W.y - p.y, ez = W.z - p.z, e = Math.hypot(ex, ey, ez);
        if (e > 0.24 || gp.t > gp.hold || sa < 0.12 || c.hidden) { this.grip[s] = null; this.gripCd[s] = 1; continue; }
        p.x += ex * 0.5; p.y += ey * 0.5; p.z += ez * 0.5;
        const vx = (c.vx || 0) * H, vz = (c.vz || 0) * H; o.x += ((p.x - o.x) - vx) * 0.3; o.z += ((p.z - o.z) - vz) * 0.3; o.y += (p.y - o.y) * 0.3;
        continue;
      }
      if (!cars || !cars.length || this.gripCd[s] > 0 || sa < 0.25 || tone < 0.3) continue;
      // the nearest point on a car's top within reach of this shoulder
      let best = null, bd = this.arm * 1.05;
      for (const c of cars) {
        const q = carTop(c, P[ha], _c2); if (!q) continue; const d = q.distanceTo(P[sh]);
        if (d < bd) { bd = d; best = c; _c3.copy(q); }
      }
      if (!best) continue;
      this.motor(ha, sh, _c3.x, _c3.y + 0.02, _c3.z, 0.09 * sa, 0.35, 0.8 * sa);
      if (_c3.distanceTo(P[ha]) < 0.09) {
        const l = carLocal(best, _c3, _c4); const hold = 0.35 + 1.4 * sa * tone;
        this.grip[s] = { c: best, lx: l.x, ly: l.y, lz: l.z, t: 0, hold };
      }
    }
  }
  letGo() { this.grip[0] = this.grip[1] = null; }

  /* ---- on the ground, alive: hold the wounds, guard the hurt limbs, prop up, pain spasms; get up when asked ---- */
  ground(tone) {
    const r = this.r, P = r.p, inj = this.inj, pain = clamp(inj.pain);
    const U = _c2.copy(P[I.chest]).sub(P[I.hips]); if (U.lengthSq() < 1e-6) U.set(0, 0, 1); U.normalize();
    const F = _c3.crossVectors(U, this.rt).normalize();   // out of the front of the body
    const supine = F.y > 0.3, prone = F.y < -0.3;
    this.clutch(tone, 1);
    // guarding: a hurt leg drawn up toward the body, the others curl with the pain
    for (let s = 0; s < 2; s++) {
      const leg = s ? "legR" : "legL", p = inj.part[leg], kn = s ? I.knR : I.knL, an = s ? I.anR : I.anL, th = s ? I.thR : I.thL;
      const curl = clamp(p.dmg * 1.6 + pain * 0.35) * tone * (p.frac ? 0.5 : 1);
      if (curl < 0.05) continue;
      const T = P[th], hp = P[I.hips];
      this.motor(kn, I.hips, T.x + U.x * 0.22 + F.x * 0.3, T.y + U.y * 0.22 + F.y * 0.3, T.z + U.z * 0.22 + F.z * 0.3, 0.025 * curl, 0.25, 0.5 * curl);
      this.motor(an, kn, hp.x - U.x * 0.1 + F.x * 0.15 + this.rt.x * (s ? 0.12 : -0.12), NaN, hp.z - U.z * 0.1 + F.z * 0.15 + this.rt.z * (s ? 0.12 : -0.12), 0.012 * curl, 0.2, 0);
    }
    // prop up: on an elbow face-up, push up on the hands face-down; the head lifts
    const prop = clamp((tone - 0.3) / 0.5) * (0.6 + 0.4 * Math.sin(this.t * 0.7 + this.seed) ** 2);
    if (prop > 0.05) {
      const sC = this.str("chest");
      if (supine) this.motor(I.chest, I.hips, NaN, this.gY + 0.22 + 0.15 * prop, NaN, 0.02 * prop * sC, 0.25, 0.7 * prop * sC);
      else if (prone) this.motor(I.chest, I.hips, NaN, this.gY + 0.18 + 0.2 * prop, NaN, 0.02 * prop * sC, 0.25, 0.6 * prop * sC);
      this.motor(I.top, I.neck, NaN, P[I.neck].y + 0.1, NaN, 0.02 * prop * this.str("neck"), 0.25, 0.8 * prop * this.str("neck"));
    }
    // pain comes in waves: a spasm arches the back and kicks the good legs
    if (Pulse.cfg.spasm && pain > 0.2) {
      const n = Math.sin(this.t * 2.3 + this.seed) * Math.sin(this.t * 0.9 + this.seed * 1.7);
      if (n > 0.55) {
        const k = (n - 0.55) * 2.2 * pain * tone;
        this.motor(I.top, I.hips, NaN, P[I.top].y + 0.08, NaN, 0.02 * k, 0.2, 0.4 * k);
        for (const an of [I.anL, I.anR]) this.motor(an, I.hips, P[an].x + U.x * 0.08, NaN, P[an].z + U.z * 0.08, 0.015 * k, 0.2, 0);
      }
    }
    // asked to get up, and able to: through a crouch to standing
    if (this.want === "up" && this.st > 0.6 && Math.hypot(this.vcom.x, this.vcom.z) < 0.6) {
      if (this.canRise()) { this.want = null; this.tries++; this.go("rise"); } else this.want = null;
    }
  }
  rising(tone) {
    const r = this.r, P = r.p, hp = P[I.hips], t = this.st, k1 = sm(t / 0.7), k2 = sm((t - 0.7) / 0.6);
    // face the way the legs point
    const sL = this.str("legL"), sR = this.str("legR"), s = Math.min(sL, sR) * (0.5 + 0.5 * tone);
    const g = this.gY, crouchY = g + this.hipsH * 0.5, standY = g + this.hipsH * 0.97, hy = crouchY + (standY - crouchY) * k2;
    // feet under the hips, shoulder-width
    for (let q = 0; q < 2; q++) {
      const an = q ? I.anR : I.anL, kn = q ? I.knR : I.knL, to = q ? I.toR : I.toL, sd = q ? 1 : -1;
      const fx = hp.x + this.ry.x * sd * 0.12, fz = hp.z + this.ry.z * sd * 0.12;
      this.motor(an, -1, fx, g + this.ankH, fz, 0.06 * k1, 0.4, 1);
      this.motor(to, -1, fx + this.fy.x * 0.14, g + 0.03, fz + this.fy.z * 0.14, 0.05 * k1, 0.4, 1);
      this.motor(kn, -1, fx + this.fy.x * (0.28 * (1 - k2) + 0.03), (g + hy) / 2 + 0.05, fz + this.fy.z * (0.28 * (1 - k2) + 0.03), 0.05 * k1, 0.4, 1);
    }
    // hips up through the crouch, the torso over the feet (leaning forward while low)
    this.motor(I.hips, -1, NaN, g + 0.15 + (hy - g - 0.15) * k1, NaN, 0.05 * s, 0.4, 1);
    for (const i of [I.thL, I.thR]) r.o[i].y -= G;
    const lean = 0.3 * (1 - k2);
    for (const i of [I.spine, I.chest, I.neck, I.top, I.shL, I.shR]) { this.refAt(i, _c1, 0, 0, lean * (this.ref[i * 3 + 1] / 0.6)); this.motor(i, I.hips, _c1.x, _c1.y - lean * 0.2, _c1.z, 0.05 * s, 0.4, 1); }
    // hands on the knees while low, then down by the sides
    for (let q = 0; q < 2; q++) {
      const ha = q ? I.haR : I.haL, el = q ? I.elR : I.elL, kn = q ? I.knR : I.knL;
      if (k2 < 0.6) this.motor(ha, -1, P[kn].x, P[kn].y + 0.05, P[kn].z, 0.04 * k1, 0.3, 1); else { this.refAt(ha, _c1); this.motor(ha, -1, _c1.x, _c1.y, _c1.z, 0.03, 0.3, 1); }
      this.refAt(el, _c1); this.motor(el, -1, _c1.x, NaN, _c1.z, 0.02, 0.3, 1);
    }
    if (t > 1.3 && this.hh > this.hipsH * 0.85 && this.up.y > 0.85) { this.risen = true; this.go("balance"); this.steps = 0; return; }   // up: the game may hand back to its clips here (risen)
    if (t > 3.2 || tone < 0.25) { this.go("ground"); }
  }
}
const CORE = [I.hips, I.spine, I.chest, I.neck, I.top, I.shL, I.shR, I.thL, I.thR, I.elL, I.elR, I.haL, I.haR];
const _c1 = new THREE.Vector3(), _c2 = new THREE.Vector3(), _c3 = new THREE.Vector3(), _c4 = new THREE.Vector3();

// car boxes: (x, z, y, a, S {hw, hl}, m {clear, ...}); roof height comes from the game (Pulse.roofAt) or a flat box
function carLocal(c, p, out) { const sn = Math.sin(c.a), cs = Math.cos(c.a), dx = p.x - c.x, dz = p.z - c.z; return out.set(dx * cs - dz * sn, p.y - (c.y || 0), dx * sn + dz * cs); }
function carPoint(c, lx, ly, lz, out) { const sn = Math.sin(c.a), cs = Math.cos(c.a); return out.set(c.x + lx * cs + lz * sn, (c.y || 0) + ly, c.z - lx * sn + lz * cs); }
function carTop(c, p, out) {
  if (!c.S) return null;
  const l = carLocal(c, p, _c4), hw = c.S.hw, hl = c.S.hl;
  const lx = clamp(l.x, -hw, hw), lz = clamp(l.z, -hl, hl);
  // an edge to hold: the nearer of the side edge and the end edge
  const ex = hw - Math.abs(lx), ez = hl - Math.abs(lz), gx = ex < ez ? Math.sign(lx || 1) * hw : lx, gz = ex < ez ? lz : Math.sign(lz || 1) * hl;
  const y = Pulse.roofAt && c.m ? Pulse.roofAt(c.m, gz) : 1.3;
  return carPoint(c, gx, y, gz, out);
}

/* ---------------- water: every ragdoll floats ---------------- */
export const Water = {
  sea: -0.6,
  // the water surface at (x, z), or null on dry land. A game can replace this (pools, the marina).
  level(w, x, z) { if (w.waterAt) { const t = w.waterAt(x, z); return t == null ? null : typeof t === "number" ? t : t.y; } return w.heightAt(x, z) < this.sea - 0.05 ? this.sea : null; }
};
const FLOAT = PTS.map((n) => (n === "chest" || n === "spine" ? 1.25 : n === "hips" ? 1.05 : n === "top" || n === "neck" ? 0.95 : 0.9));
// once per substep for any ragdoll: buoyancy + drag on the points under the surface; live ones keep their face up and paddle
export function buoy(r) {
  const P = r.p, h = P[0];
  if ((r._wq = (r._wq || 0) - 1) <= 0) { r._wl = Water.level(r.w, h.x, h.z); r._wq = 12; }   // the surface, looked up now and then
  const L = r._wl; if (L == null || h.y > L + 1.2) { r.wet = 0; return; }
  let wet = 0;
  for (let i = 0; i < N; i++) {
    if (r.gone[i]) continue; const p = P[i], o = r.o[i], d = L - p.y; if (d <= -0.05) continue;
    const k = clamp((d + 0.05) / 0.25); wet++;
    o.y -= G * FLOAT[i] * k;                                   // float
    o.x += (p.x - o.x) * 0.06 * k; o.y += (p.y - o.y) * 0.1 * k; o.z += (p.z - o.z) * 0.06 * k;   // drag
  }
  r.wet = wet; if (wet) r.sleep = 0;
  const c = r.ctl; if (!c || !c.on || !c.alive || wet < 4) return;
  const tone = c.inj.tone; if (tone < 0.2) return;
  // treading water: head up, arms sculling, legs kicking
  c.motor(I.top, -1, NaN, L + 0.2, NaN, 0.03 * tone, 0.3, 0.6 * tone);
  c.motor(I.neck, -1, NaN, L + 0.02, NaN, 0.02 * tone, 0.3, 0.4 * tone);
  const w = c.t * 5;
  for (let s = 0; s < 2; s++) {
    const sh = s ? I.shR : I.shL, ha = s ? I.haR : I.haL, S = P[sh], sd = s ? 1 : -1, sa = c.str(s ? "armR" : "armL");
    c.motor(ha, sh, S.x + c.ry.x * sd * 0.35 + c.fy.x * 0.2 * Math.cos(w), L - 0.1, S.z + c.ry.z * sd * 0.35 + c.fy.z * 0.2 * Math.cos(w), 0.03 * sa * tone, 0.25, 0);
    const an = s ? I.anR : I.anL, th = s ? I.thR : I.thL;
    c.motor(an, th, NaN, P[th].y - 0.6 + 0.12 * Math.sin(w * 1.3 + s * Math.PI), NaN, 0.02 * c.str(s ? "legR" : "legL") * tone, 0.2, 0);
  }
}

/* ---------------- handing back to animation ---------------- */
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _va = new THREE.Vector3();
// remember where every bone is (world space) as the ragdoll lets go
/* a hit as momentum: J (N s) along dir at point, mostly into the struck part (by its mass), a little into what's
   near it. A round moves a limb, not the body; what the body does next is the muscles' doing */
export function shove(r, point, dir, J, zone) {
  if (!point || !dir || !(J > 0)) return; r.sleep = 0;
  const names = ZN[zone] || ZN.chest, P = r.p;
  let wsum = 0; const w = names.map((n) => { const i = I[n]; const x = r.gone[i] ? 0 : 1 / (0.06 + P[i].distanceTo(point)); wsum += x; return x; });
  for (let k = 0; k < names.length; k++) { const i = I[names[k]]; if (!w[k]) continue; r.kick(i, _sv.copy(dir).multiplyScalar(J * 0.75 * (w[k] / wsum) * r.im[i])); }
  let nsum = 0; for (let i = 0; i < N; i++) { const d = P[i].distanceTo(point); if (d < 0.4 && !r.gone[i]) nsum += 1 - d / 0.4; }
  if (nsum > 0) for (let i = 0; i < N; i++) { const d = P[i].distanceTo(point); if (d < 0.4 && !r.gone[i]) r.kick(i, _sv.copy(dir).multiplyScalar(J * 0.25 * (1 - d / 0.4) / nsum * r.im[i])); }
}
const _sv = new THREE.Vector3();
export function snapshot(bones) {
  return bones.filter(Boolean).map((b) => ({ b, q: b.getWorldQuaternion(new THREE.Quaternion()), p: b.getWorldPosition(new THREE.Vector3()) }));
}
// after the clip has posed the bones: ease from the snapshot into it over secs (bones parent-first)
export function blendIn(S, k) {
  if (!S || k >= 1) return;
  const w = 1 - sm(k);
  for (let i = 0; i < S.length; i++) {
    const e = S[i], b = e.b;
    b.updateMatrixWorld(true); b.getWorldQuaternion(_qa); _qb.copy(_qa).slerp(e.q, w);
    b.parent.getWorldQuaternion(_qp); b.quaternion.copy(_qp.invert().multiply(_qb));
    if (i === 0) { b.getWorldPosition(_va); _va.lerp(e.p, w); b.parent.worldToLocal(_va); b.position.copy(_va); }
    b.updateMatrixWorld(true);
  }
}
// the bones of a findBones() result, parent-first
export function boneList(B) { return [B.hips, B.spine, B.chest, B.neck, B.head, ...B.armL.slice(0, 3), ...B.armR.slice(0, 3), ...B.legL, ...B.legR]; }

// the 19 points from a findBones() result, before there is a ragdoll (where a wound lands on a standing body)
export function pointsOf(B) {
  const w = (b) => b.getWorldPosition(new THREE.Vector3());
  const neck = w(B.neck), head = w(B.head), top = head.clone().add(head.clone().sub(neck).multiplyScalar(1.55));
  const m = { hips: w(B.hips), spine: w(B.spine), chest: w(B.chest), neck, top,
    shL: w(B.armL[0]), elL: w(B.armL[1]), haL: w(B.armL[2]), shR: w(B.armR[0]), elR: w(B.armR[1]), haR: w(B.armR[2]),
    thL: w(B.legL[0]), knL: w(B.legL[1]), anL: w(B.legL[2]), toL: w(B.legL[3]), thR: w(B.legR[0]), knR: w(B.legR[1]), anR: w(B.legR[2]), toR: w(B.legR[3]) };
  return PTS.map((n) => m[n]);
}
export { STATES };
