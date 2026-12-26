/* A chase, from the first siren to the moment they lose you. police.js runs the officers, traffic.js drives the cruisers;
   this says what the pursuit as a whole is doing.

   Three stages, and the stars show which one you're in:
     chase  somebody has eyes on you. Cruisers take places behind and beside you (`formation`) so they work as a team
            rather than all going for the same bumper. Keep running and it becomes a bigger case (`Flight`).
     trail  they've just lost sight. Nobody slows down: they know the street, the way you were heading and how fast, so
            they carry on along it at full speed. Each car takes a different guess at the next junction (`Trail`), and
            the last one goes to check the corner where you vanished. Nothing counts towards getting away yet.
     hunt   the trail has gone cold. They search outward from there and set up round it, and now it's on you: stay out of
            sight for long enough (`escapeRate`) and they give up. Speeding past people in the car they're after gets you
            called in and puts them back on the trail. Slow down, hide, or change cars.

   All of it works from the last thing an officer or a caller really saw. Nothing here is told where you are. No scene in
   here either, so tools/chase.test.mjs can run it. */

// per difficulty. trail: s at full speed after losing sight. lose: how long out of sight it takes, against the table below.
// tip: s between calls from the public. relief: s before a car you've lost is replaced.
// sight: how far a cruiser can follow you by eye, m. heli: its speed, m/s. flight: s of running before the case grows, at one star and at two
export const CHASE = {
  easy: { trail: 8, lose: .8, tip: 20, relief: 15, sight: 92, heli: 31, flight: [32, 110] },
  normal: { trail: 12, lose: 1, tip: 14, relief: 10, sight: 112, heli: 37, flight: [22, 75] },
  hard: { trail: 16, lose: 1.3, tip: 10, relief: 7, sight: 130, heli: 43, flight: [15, 50] }
};
// seconds out of sight before they give up, by stars, once the trail is cold
export const LOSE = [0, 34, 46, 60, 73, 86, 99];

const heading = (a, b) => Math.atan2(b.x - a.x, b.z - a.z), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/* Where you'd be by now if you kept going: down the road from the last sighting, at the speed you were doing. At a
   junction the first car assumes you went straight on, and the others take the turnings. */
export class Trail {
  constructor() { this.on = false; this.memo = []; }
  // x, z, vx, vz: the last sighting. nav: the road network (nav.js)
  start(nav, x, z, vx, vz) {
    this.x = x; this.z = z; this.v = Math.hypot(vx, vz); this.a = Math.atan2(vx, vz); this.memo.length = 0;
    this.lane = this.v > 2 && nav ? nav.nearest(x, z, this.a) : null; this.s = 0; this.on = true;
    if (this.lane) {   // how far along that lane
      const P = this.lane.pts; let best = Infinity, s = 0;
      for (let i = 1; i < P.length; i++) { const d = Math.hypot(P[i].x - x, P[i].z - z); s += Math.hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z); if (d < best) { best = d; this.s = s; } }
      if (best > 45) this.lane = null;   // nowhere near a road: it's just a direction
    }
    return this;
  }
  stop() { this.on = false; this.lane = null; this.memo.length = 0; }
  // the streets guess number k takes, at least `far` metres of them
  way(k, far) {
    const w = this.memo[k] || (this.memo[k] = { lanes: [this.lane], L: this.lane.L - this.s });
    while (w.L < far && w.lanes.length < 24) {
      const l = w.lanes[w.lanes.length - 1], n = l.pts.length, h = heading(l.pts[n - 2], l.pts[n - 1]);
      const out = l.out.filter((m) => m.e !== l.e && !w.lanes.includes(m)).map((m) => ({ m, d: wrap(heading(m.pts[0], m.pts[1]) - h) })).sort((p, q) => Math.abs(p.d) - Math.abs(q.d));
      if (!out.length) break;
      // guess 1 turns off at the first junction it can, 2 the other way, 3 and 4 at the second one
      const j = w.lanes.length - 1, turnAt = k <= 2 ? 0 : 1; let pick = out[0].m;
      if (k && j === turnAt && out.length > 1) pick = (out.slice(1).find((q) => (k & 1 ? q.d > 0 : q.d < 0)) || out[1]).m;
      w.lanes.push(pick); w.L += pick.L;
    }
    return w;
  }
  // guess k's best idea of where you are, `age` seconds after the sighting; ahead: metres further on
  at(k, age, ahead = 0, out = {}) {
    // people ease off once they think they're clear
    const far = this.v * (age < 6 ? age : 6 + (age - 6) * .75) + ahead;
    out.vx = Math.sin(this.a) * this.v; out.vz = Math.cos(this.a) * this.v; out.speed = this.v;
    if (!this.lane) { const d = Math.min(far, 60); out.x = this.x + Math.sin(this.a) * d; out.z = this.z + Math.cos(this.a) * d; return out; }
    const w = this.way(k, far); let u = this.s + far;
    for (let i = 0; i < w.lanes.length; i++) {
      const l = w.lanes[i], P = l.pts;
      if (u > l.L && i < w.lanes.length - 1) { u -= l.L; continue; }
      u = Math.min(u, l.L);
      for (let j = 1; j < P.length; j++) {
        const d = Math.hypot(P[j].x - P[j - 1].x, P[j].z - P[j - 1].z);
        if (u > d && j < P.length - 1) { u -= d; continue; }
        const t = Math.min(1, u / (d || 1)), a = heading(P[j - 1], P[j]);
        out.x = P[j - 1].x + (P[j].x - P[j - 1].x) * t; out.z = P[j - 1].z + (P[j].z - P[j - 1].z) * t; out.a = a;
        out.vx = Math.sin(a) * this.v; out.vz = Math.cos(a) * this.v; return out;
      }
    }
    return out;
  }
}

/* Who goes where round a moving car. 0 strikes (the PIT), 1 comes up alongside to box it in, 2 runs a parallel street or
   gets ahead, the rest hold a line behind, ready to take over when one of them spins out. */
const ROLES = ["lead", "box", "flank"];
const _near = [];
export function formation(units, x, z, level) {
  _near.length = 0;
  for (const u of units) {
    const c = u.car; if (!c?.pursue || !c.ai || u.perim || u.roadblock || c.wreck) continue;
    u._d = Math.hypot(c.x - x, c.z - z) - (c.rank === 0 ? 7 : 0);   // whoever's on your bumper keeps the job unless someone's clearly closer
    _near.push(u);
  }
  _near.sort((a, b) => a._d - b._d);
  for (let i = 0; i < _near.length; i++) {
    const c = _near[i].car; c.rank = i;
    c.role = level < 2 ? (i ? "tail" : "lead") : ROLES[i] || "tail";
  }
  return _near.length;
}

/* Running from them with one on your tail makes it worse, up to three stars. Past that it takes a crime. */
export class Flight {
  constructor() { this.t = 0; }
  // returns true when the case should go up a star
  tick(dt, running, level, D) {
    if (level < 1 || level > 2) { this.t = 0; return false; }
    this.t = running ? this.t + dt : Math.max(0, this.t - dt * .5);
    if (this.t < D.flight[level - 1]) return false;
    this.t = 0; return true;
  }
}

/* How fast you're getting away, as a share of the whole per second. Only counts while nobody has eyes on you and the
   trail is cold.
   near: metres to the closest unit still looking. known: they have a description. fits: it still describes you.
   out: outside their search area. still: keeping your head down. fast: tearing about in a car they'd recognise.
   scene: somebody has been to where you were last seen */
export function escapeRate({ level, near = 99, fits = true, known = true, out = false, still = false, fast = false, scene = true }, C) {
  let k = 1;
  if (near < 45) k *= .25 + .75 * Math.max(0, near - 12) / 33;    // you can hear the siren: you haven't lost them
  if (known && !fits) k *= 1.7;                                   // changed cars or clothes
  if (out) k *= 1.35; else if (fits && known && !still) k *= .6;  // moving about inside their net
  if (fast) k *= .55;
  if (!scene && !out) k *= .5;                                    // nobody has even looked yet
  return k / (LOSE[Math.max(1, Math.min(6, level))] * C.lose);
}
