/* Route planning on the road network (ngraph.path's A*, vendor/ngraph).

   The graph: one node per driving lane (traffic.js builds them, stop line to stop line), a link from each lane to
   every lane it can turn onto at the junction it ends at. A link costs the time to drive the lane it leads onto
   (its length over its cruising speed) plus a little for turning (more for a left across traffic, a lot for a
   U-turn) and for a signalled junction. The heuristic is the straight-line distance over the fastest cruise, so it
   never overestimates and A* stays exact.

   Drivers ask for a route to somewhere (a lane, or the lane nearest a point) and follow it turn by turn; they ask
   again when they're knocked off it. How much a turn costs is the driver's own taste (opt.turn): someone out on
   an errand would rather stay on the same street than save ten seconds with three turns, a cop wouldn't. Cops
   also ask with a bias: lanes another unit is already using cost more, so a few cars sent after you come in down
   different streets instead of nose to tail. */
import { createGraph, aStar } from "../vendor/ngraph/ngraph.module.min.js";
import { PathBudget, SpatialHash2D } from "../lge/ai.js?v=dev";

const VMAX = 30;   // fastest anyone plans to go (m/s), for the heuristic
const TIE = 1.001; // A* heuristic tie-breaker favors nodes closer to goal

function heading(a, b) { return Math.atan2(b.x - a.x, b.z - a.z); }
function turnCost(l, m) {
  const P = l.pts, Q = m.pts, h0 = heading(P[P.length - 2], P[P.length - 1]), h1 = heading(Q[0], Q[1]);
  const d = Math.atan2(Math.sin(h1 - h0), Math.cos(h1 - h0));   // >0: turning left (Vela Keys drives on the right)
  if (m.e === l.e) return 12;              // turning round at a dead end
  if (Math.abs(d) < 0.4) return 0;         // straight on
  return d > 0 ? 3.5 : 1.5;                // left across the traffic, right on the inside
}

export class Nav {
  constructor(lanes, opts = {}) {
    this.lanes = lanes; this.signalled = opts.signalled || (() => false);
    this._spatial = new SpatialHash2D(32);
    lanes.forEach((l, i) => {
      l.nid = i; l.mid = l.pts[l.pts.length >> 1]; l.time = l.L / Math.max(1, l.cruise);
      for (let k = 0; k < l.pts.length - 1; k += 2) {
        const p = l.pts[k], n = l.pts[k + 1];
        this._spatial.insert({ l, x: p.x, z: p.z, h: heading(p, n) }, p.x, p.z);
      }
    });
    const g = this.g = createGraph();
    for (const l of lanes) g.addNode(l.nid, l);
    for (const l of lanes) for (const m of l.out) g.addLink(l.nid, m.nid, { t: m.time, turn: turnCost(l, m), sig: this.signalled(l.to) ? 2.5 : 0 });
    this.bias = null; this.turnK = 1;   // set around a search: (lane) => extra seconds, and how much turns count
    this.finder = aStar(g, {
      oriented: true,
      distance: (a, b, link) => { const d = link.data; return d.t + d.sig + d.turn * this.turnK + (this.bias ? this.bias(b.data) : 0); },
      heuristic: (a, b) => (Math.hypot(a.data.mid.x - b.data.mid.x, a.data.mid.z - b.data.mid.z) / VMAX) * TIE,
    });
    // Per-frame priority budget prevents synchronous bursts when multiple cruisers/civilians replan together.
    this.budget = new PathBudget({ maxPerFrame: opts.maxPerFrame ?? 3, maxMs: opts.maxMs ?? 1.4 });
  }
  // Spatial-hash accelerated nearest lane query (falls back to full scan only if very far from roads)
  nearest(x, z, a = null) {
    let best = null, bd = Infinity;
    const scan = (r) => {
      this._spatial.forEachNear(x, z, r, (s) => {
        const dx = s.x - x, dz = s.z - z, d = dx * dx + dz * dz;
        if (d >= bd) return;
        if (a !== null && Math.cos(s.h - a) < 0) return;
        bd = d; best = s.l;
      });
    };
    scan(48);
    if (!best) scan(140);
    if (best) return best;
    for (const l of this.lanes) for (let i = 0; i < l.pts.length - 1; i += 2) {
      const p = l.pts[i], d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d >= bd) continue;
      if (a !== null) { const n = l.pts[i + 1]; if (Math.cos(heading(p, n) - a) < 0) continue; }
      bd = d; best = l;
    }
    return best;
  }
  /* lanes to drive from `from` to `to` (from first, to last), or null.
     opt.bias(lane): extra seconds on a lane; opt.turn: how much the turns count (1 as they are, 0 not at all) */
  route(from, to, opt = {}) {
    if (!from || !to) return null;
    if (from === to) return [from];
    const prevBias = this.bias, prevTurn = this.turnK;
    this.bias = opt.bias || null; this.turnK = opt.turn ?? 1;
    let p;
    try { p = this.finder.find(from.nid, to.nid); }
    finally { this.bias = prevBias; this.turnK = prevTurn; }
    if (!p || !p.length) return null;
    return p.map((n) => n.data).reverse();
  }
  // Queue a route under the per-frame pathfinding budget (deduplicated per ownerId, highest priority first)
  requestRoute(ownerId, priority, from, to, opt, onDone) {
    if (!from || !to) { if (onDone) onDone(null); return null; }
    if (from === to) { if (onDone) onDone([from]); return null; }
    return this.budget.request(ownerId, priority, () => this.route(from, to, opt), onDone);
  }
  // Queue a custom multi-lane search task under the same per-frame budget
  requestTask(ownerId, priority, runner, onDone) {
    return this.budget.request(ownerId, priority, runner, onDone);
  }
  cancel(ownerId) { this.budget.cancel(ownerId); }
  stepBudget(maxPerFrame, maxMs) { return this.budget.process(maxPerFrame, maxMs); }
  // a lane somewhere between lo and hi metres (as the crow flies) from `l`, for a driver to head for
  destination(l, R = Math.random, lo = 150, hi = 600) {
    for (let k = 0; k < 30; k++) {
      const m = this.lanes[(R() * this.lanes.length) | 0], d = Math.hypot(m.mid.x - l.mid.x, m.mid.z - l.mid.z);
      if (d >= lo && d <= hi) return m;
    }
    return this.lanes[(R() * this.lanes.length) | 0];
  }
}
