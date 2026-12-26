import { source } from "./acoustics.js?v=dev";
/* Stage 5: traffic. Vela Keys drives on the right.

   Every car is a little physical car (the same bicycle model as yours): it steers
   toward a point a few metres up the road (pure pursuit, looking further ahead
   the faster it goes), so it follows the road's curves and swings wide or tight
   through turns like a driver would, and it can be knocked off line and find its
   way back.

   What a driver sees: the road ahead as one line (the horizon): the rest of its
   lane, the way it's taking through the next junction, the street after that,
   and on along its route, out to past where it could stop. Everything (other
   cars, you, people in the road, parked cars) is placed against that line: how
   far along it, how far across it, which way it's facing. Something is in the
   way only if its footprint actually overlaps the strip the car is driving
   down, so an oncoming car on a bend, a car waiting on a side street or a row of
   parked cars is never mistaken for one in front.

   Speed: the Intelligent Driver Model (the IDM+ form, the standard model of
   human car-following) for the car in front and the stop line, and a speed for
   every bend along the horizon (as fast as the driver's happy to corner),
   braked for at a steady rate from as far back as it takes, the way you'd lift
   off and brake into a corner. Each driver has their own cruising speed,
   following gap, acceleration, braking and cornering. Acceleration changes at a
   human rate (no instant stamping on the pedals) unless it's an emergency.

   Routes: every driver is going somewhere. They pick a destination across town and plan the way there with A*
   over the lanes (nav.js, on ngraph.path): quickest by time, with turns costing what that driver thinks a turn
   is worth (most would rather stay on the same street), lefts more than rights, signals a little. Get there and
   they may park; otherwise they pick somewhere new. Get knocked off the route and they plan again.

   Junctions: every way through a junction is a path of its own (built once, as a smooth curve from one lane to
   the next), and it's known which of them cross, merge into the same street or pass too close to share the box.
   On the avenues the signals cycle (a green for each pair of roads, then a moment of all-red to clear the box);
   a left turn on green waits for a gap in the oncoming traffic. Elsewhere it's priority: the avenue first, then
   whoever got there first, then whoever's on the right, a left turn giving way to oncoming. A driver commits to
   the junction (and is counted in it) only when nothing that crosses their way is in it or coming first, and
   there's room on the street they're turning into, so nobody blocks the box. Committed and too close to stop, they
   go; otherwise a light going amber stops them. A siren coming: they hold back and let it through.

   Drivers have a temperament (calm, hurried, aggressive): how fast they like to
   go, how close they follow, how long they'll sit behind something before they
   honk or pull out and pass it on the other side of the road (when it's clear),
   and whether they run an amber. A driver boxed in for too long backs up and
   tries again. Brake lights come on when they brake; they signal for turns and
   for passing.

   Panic: gunfire or an explosion nearby and drivers get out of there: quicker,
   through lights and right of way, but they still brake and swerve for people.
   The one person they won't stop for is whoever's doing the shooting.

   Cars are spawned evenly across the network out of sight round the player and
   recycled far behind; one stuck for a long time quietly leaves. Each is one of
   the island's models (carmodels.js) with someone at the wheel, drawn by
   carrender.js; a car that's hit comes off its lane into the full physics
   (vehicles.js) and, if its driver can, finds its lane again once it's stopped.

   Parking: now and then a driver on a street with kerbside spaces picks a free one
   ahead, indicates, slows and pulls in on a smooth curve; they get out and walk off
   and the car stays there. Someone from the crowd may walk up to a parked car, get
   in and pull out into the traffic (vehicles.js adopts it into the pool here). */
import * as THREE from "three";
import { at } from "./city/roads.js?v=dev";
import { MODEL, pickModel, pickPaint } from "./carmodels.js?v=dev";
import { kin, ride, boxBox, tune } from "./carphys.js?v=dev";
import { Nav } from "./nav.js?v=dev";
import { difficulty, perfProfile } from "./dispatch.js?v=dev";

import { crossingGap, maneuverGap, roadGrip } from "./traffic-safety.js?v=dev";
import { pursuitControl } from "./handling.js?v=dev";

// Use actual motion for a free-driving emergency vehicle. Its old lane
// reference may be several blocks away after a pursuit or a theft.
export function sirenApproaching(car, x, z, y, width, seconds) {
  const dx = x-car.x, dz = z-car.z;
  if (Math.abs(dx)>65 || Math.abs(dz)>65 || Math.abs(y-car.y)>3.5) return false;
  const fx = Math.sin(car.a), fz = Math.cos(car.a);
  const along = dx*fx + dz*fz;
  return along > 0 && along < Math.min(65, 6 + seconds*car.speed) &&
    Math.abs(dx*fz - dz*fx) < width;
}

export function yieldToSirens(c, sirens) {
  if (c.w.turn || c.go || c.passing || c.rev>0 || c.panic>0) return;
  for (const car of sirens) {
    if (!sirenApproaching(car,c.x,c.z,c.y,3.6,2.6)) continue;
    const alignment = Math.cos(c.a-car.a);
    // Crossing vehicles use the intersection rules. Don't hold up traffic
    // when the emergency vehicle is dropping back.
    if (Math.abs(alignment)<.76 || (alignment>0 && car.speed<c.speed-1)) continue;
    c.yieldT = 1.25;
    return;
  }
}

// Space to pull right, measured from the current lane centre. Include
// pedestrians, parked cars and the rear quarter of an adjacent vehicle.
export function shoulderOffset(c, obs) {
  let room = Math.min(1.65,c.w.kerb ?? 1.3);
  const fx = Math.sin(c.a), fz = Math.cos(c.a);
  const reach = 5 + Math.max(0,c.speed)*.9;
  for (const o of obs) {
    if (o.key === c) continue;
    const dx = o.x-c.x, dz = o.z-c.z, along = dx*fx+dz*fz;
    if (along < -5 || along > reach) continue;
    const side = dz*fx-dx*fz;
    if (side <= 0 || side > 6) continue;
    if (Math.abs(c.y-(o.y ?? o.car?.y))>2.3) continue;
    const width = o.foot ? o.hw+.6 : o.hw + Math.abs(Math.sin(o.a-c.a))*o.hl;
    room = Math.min(room, c.off+side-width-(c.S?.hw ?? .95)-.3);
    if (room<=0) return 0;
  }
  return room;
}

/* You've gone past and they're facing the wrong way: a handbrake turn, not a three-point one.
   Returns true if the car's now in one. */
export function spinRound(T,c,x,z,d) {
  if (c.swat || c.flats || c.speed<3 || c.speed>25 || d<7 || d>95 || (c.hbNext || 0)>T.t) return false;
  const fx=Math.sin(c.a), fz=Math.cos(c.a), ax=x-c.x, az=z-c.z, alpha=Math.atan2(ax*fz-az*fx,ax*fx+az*fz);
  if (Math.abs(alpha)<2) return false;
  c.hb={x,z,d:Math.sign(alpha),t:0,mode:c.mode}; c.hbNext=T.t+4;
  c.mode="direct"; c.next=null; c.passing=null; c.off=c.offT=0;
  if (T.sfx?.brakeSkid && T.P) {
    const dx=c.x-T.P.x, dz=c.z-T.P.z, dist=Math.hypot(dx,dz), right=T.V?.camera?.matrixWorld.elements;
    if (dist<70) T.sfx.brakeSkid(Math.max(9,c.speed),dist,right ? (dx*right[0]+dz*right[2])/Math.max(5,dist) : 0,T.wetness || 0);
  }
  return true;
}

// is there a car's width free at `lat` metres across, as far as `far`?
function gapBeside(obs,c,lat,far,fx,fz) {
  const hw=(c.S?.hw ?? 1)+.3;
  for (const o of obs) {
    if (o.key===c || o.player || Math.abs((o.y ?? o.car?.y)-c.y)>2.3) continue;
    const dx=o.x-c.x, dz=o.z-c.z, ahead=dx*fx+dz*fz;
    if (ahead<-2 || ahead>far+Math.max(0,-(o.v || 0)*Math.cos((o.a || 0)-c.a))*1.6) continue;
    const w=o.foot ? 1 : o.hw+Math.abs(Math.sin(o.a-c.a))*o.hl;
    if (Math.abs(-dx*fz+dz*fx-lat)<w+hw) return false;
  }
  return true;
}

const POOL = 44, NEAR_SPAWN = 80, FAR_SPAWN = 190, RECYCLE = 245, WB = 2.6, STEP = 2;
const CRUISE = { avenue: 13.5, ring: 8.5, street: 10, port: 8.5 };
const PHASE = [14, 9], CLEAR = 2, AMBER = 2.6;   // green for the through road and for the side road (its last seconds amber), all-red between
const STYLE = {   // v0, headway T, accel, patience (s) before honking or passing, cornering (lateral m/s^2), comfortable braking
  calm: [0.9, 1.5, 1.0, 5, 3.0, 1.7], hurried: [1.04, 1.15, 1.2, 3, 3.5, 2.1], aggro: [1.16, 0.85, 1.45, 1.4, 4.2, 2.6] };
const UP = new THREE.Vector3(0, 1, 0), PARK = 0.03;
const _cA = new THREE.Vector3(), _cB = new THREE.Vector3(), _cC = new THREE.Vector3();
const _hitTmp = { t: 1, nx: 0, ny: 0, nz: 0 };
const _usedLanes = new Map();
// a smooth curve from one pose to another (cubic, its ends along each heading), as a path
function curve(x0, z0, a0, x1, z1, a1, k0 = 4, k1 = 4, n = 14) {
  const P1 = { x: x0 + Math.sin(a0) * k0, z: z0 + Math.cos(a0) * k0 }, P2 = { x: x1 - Math.sin(a1) * k1, z: z1 - Math.cos(a1) * k1 }, pts = [];
  for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t; pts.push({ x: u * u * u * x0 + 3 * u * u * t * P1.x + 3 * u * t * t * P2.x + t * t * t * x1, z: u * u * u * z0 + 3 * u * u * t * P1.z + 3 * u * t * t * P2.z + t * t * t * z1 }); }
  return path(pts);
}
// how far along a lane its nearest point to (x, z) is
function laneS(l,x,z) {
  let s=0, best=Infinity;
  for (let i=1;i<l.pts.length;i++) {
    const a=l.pts[i-1], b=l.pts[i], dx=b.x-a.x, dz=b.z-a.z;
    const t=Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz || 1)));
    const d=(x-a.x-t*dx)**2+(z-a.z-t*dz)**2;
    if (d<best) { best=d; s=l.cum[i-1]+(l.cum[i]-l.cum[i-1])*t; }
  }
  return {s,d:Math.sqrt(best)};
}

function cumul(pts) { const c = [0]; for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z)); return c; }
function path(pts, extra = {}) { const cum = cumul(pts); return { pts, cum, L: cum[cum.length - 1], ...extra }; }
function pointOn(w, s) {
  const { pts, cum } = w; s = Math.max(0, Math.min(w.L, s));
  let i = 1; while (i < cum.length - 1 && cum[i] < s) i++;
  const a = pts[i - 1], b = pts[i], seg = cum[i] - cum[i - 1] || 1, k = (s - cum[i - 1]) / seg;
  return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, dx: (b.x - a.x) / seg, dz: (b.z - a.z) / seg };
}
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/* the horizon: the road ahead of a car sampled every STEP metres (x, z, its direction dx/dz, u = metres ahead) */
function hAt(H, u) {   // the point u metres ahead (straight on past the end)
  const n = H.n;
  if (u >= H.u[n - 1]) { const m = n - 1, e = u - H.u[m]; return { x: H.x[m] + H.dx[m] * e, z: H.z[m] + H.dz[m] * e, dx: H.dx[m], dz: H.dz[m] }; }
  const j = Math.max(0, Math.min(n - 2, Math.floor(u / STEP))), t = (u - H.u[j]) / (H.u[j + 1] - H.u[j] || 1);
  return { x: H.x[j] + (H.x[j + 1] - H.x[j]) * t, z: H.z[j] + (H.z[j + 1] - H.z[j]) * t, dx: H.dx[j], dz: H.dz[j] };
}
// a point against the horizon: how far along it (u, negative behind, past the end beyond), how far to its right (lat), and its direction there
const PQ = { u: 0, lat: 0, dx: 0, dz: 1 };
function hProj(H, x, z, out = PQ) {
  let bd = Infinity, bj = 0, bt = 0; const last = H.n - 2;
  for (let j = 0; j <= last; j++) {
    const ax = H.x[j], az = H.z[j], ex = H.x[j + 1] - ax, ez = H.z[j + 1] - az, L2 = ex * ex + ez * ez || 1e-6;
    const t = ((x - ax) * ex + (z - az) * ez) / L2, tc = t < 0 ? 0 : t > 1 ? 1 : t, px = ax + ex * tc - x, pz = az + ez * tc - z, d = px * px + pz * pz;
    if (d < bd) { bd = d; bj = j; bt = (j === 0 && t < 0) || (j === last && t > 1) ? t : tc; }
  }
  const ax = H.x[bj], az = H.z[bj], ex = H.x[bj + 1] - ax, ez = H.z[bj + 1] - az, L = Math.hypot(ex, ez) || 1e-6, px = ax + ex * bt, pz = az + ez * bt;
  out.u = H.u[bj] + (H.u[bj + 1] - H.u[bj]) * bt; out.lat = ((x - px) * -ez + (z - pz) * ex) / L; out.dx = ex / L; out.dz = ez / L;
  return out;
}
/* the bends along the horizon for a car doing v that's happy to corner at alat: the hardest steady braking it'd take
   to be down to each bend's speed by the time it gets there (need), and the fastest it should go where it is now (vNow) */
function bends(H, v, alat) {
  let need = 0, vNow = Infinity; const n = H.n;
  for (let j = 0; j < n; j++) {
    const a = Math.max(0, j - 2), b = Math.min(n - 1, j + 2), du = H.u[b] - H.u[a]; if (du < 1) continue;
    const k = Math.abs(wrap(Math.atan2(H.dx[b], H.dz[b]) - Math.atan2(H.dx[a], H.dz[a]))) / du; if (k < 0.003) continue;
    const vc2 = alat / k;
    if (H.u[j] < 4) vNow = Math.min(vNow, Math.sqrt(vc2));
    else if (v * v > vc2) need = Math.max(need, (v * v - vc2) / (2 * (H.u[j] - 3)));
  }
  return { need, vNow };
}

export class Traffic {
  constructor(scene, world, opts = {}) {
    this.world = world; this.R = Math.random; this.t = 0; this.limit = opts.count || 18; this.sfx = opts.sfx || {}; this.onImpact = null; this.life = null;
    const roads = world.roads, N = Object.fromEntries(roads.nodes.map((n) => [n.id, n]));
    // lanes: one each way per road, on the right (roads.js's n points to the driver's right here), stop line to stop line
    this.lanes = [];
    for (const e of roads.edges) {
      // streets with parking: the travel lane sits inside the parked row, with room to pass it
      const A = N[e.a], B = N[e.b], off = e.kind === "street" && e.w >= 11 ? Math.min(e.w / 4, e.w / 2 - 3.4) : e.w / 4, s0 = A.deg > 1 ? A.r : 0, s1 = e.L - (B.deg > 1 ? B.r : 0);
      if (s1 - s0 < 4) continue;
      const fwd = [], back = [], n = Math.max(2, Math.ceil((s1 - s0) / 3));
      for (let i = 0; i <= n; i++) { const p = at(e.pl, s0 + (s1 - s0) * i / n); fwd.push({ x: p.x + p.nx * off, z: p.z + p.nz * off }); back.push({ x: p.x - p.nx * off, z: p.z - p.nz * off }); }
      back.reverse();
      const cruise = CRUISE[e.kind] || 10, major = e.kind === "avenue";
      this.lanes.push(path(fwd, { e, off, from: A, to: B, cruise, major, endIdx: B.ends.findIndex((d) => d.e === e && !d.start) }));
      this.lanes.push(path(back, { e, off, from: B, to: A, cruise, major, endIdx: A.ends.findIndex((d) => d.e === e && d.start) }));
    }
    for (const l of this.lanes) l.out = this.lanes.filter((m) => m.from === l.to && (m.e !== l.e || l.to.deg === 1));
    this.total = this.lanes.reduce((a, l) => a + l.L, 0);
    // route planning over the lanes (nav.js): drivers head somewhere, cops take the quickest way to you
    this.nav = new Nav(this.lanes, { signalled: (n) => this.signalled(n) });
    for (const l of this.lanes) {
      // which way it's heading where it reaches the junction, and how far a driver can ease over to the right without
      // touching the kerb (or, on a street with parking, a parked car: parked 1.02 m in from the kerb line)
      const P = l.pts[l.pts.length - 1], P0 = l.pts[l.pts.length - 2], d = Math.hypot(P.x - P0.x, P.z - P0.z) || 1;
      l.dir = { x: (P.x - P0.x) / d, z: (P.z - P0.z) / d };
      const parked = l.e.kind === "street" && l.e.w >= 11;
      l.kerb = Math.max(0, parked ? l.e.w / 2 - 1.02 - 1.0 - l.off - 1.0 - 0.2 : l.e.w / 2 - l.off - 1.0 - 0.6);
    }
    // every way through every junction, and which of them can't share the box
    for (const n of roads.nodes) n.res = [];
    const byNode = new Map();
    for (const l of this.lanes) for (const m of l.out) { const w = this.mv(l, m); if (!byNode.has(w.node)) byNode.set(w.node, []); byNode.get(w.node).push(w); }
    for (const list of byNode.values()) for (const A of list) for (const B of list) {
      if (A === B || A.from === B.from || A.conf.has(B)) continue;
      // they cross, end in the same lane, or pass closer than two cars side by side need
      let bd = Infinity, ia = A.pts.length - 1, ib = B.pts.length - 1;
      if (A.lane !== B.lane) for (let i = 0; i < A.pts.length; i++) for (let j = 0; j < B.pts.length; j++) { const d = (A.pts[i].x - B.pts[j].x) ** 2 + (A.pts[i].z - B.pts[j].z) ** 2; if (d < bd) { bd = d; ia = i; ib = j; } }
      if (A.lane === B.lane || bd < 2.3 * 2.3) { A.conf.add(B); B.conf.add(A); A.cu.set(B, A.cum[ia]); B.cu.set(A, B.cum[ib]); }
    }
    // the cars: a pool, each one of the island's models (vehicles.js gives them their model and physics: attach)
    this.cars = [];
    for (let i = 0; i < POOL; i++) this.cars.push({ i, active: false, ai: false, x: 0, z: 0, y: 0, a: 0, speed: 0, steer: 0, roll: 0, health: 100, hidden: true });
    this.threat = 0; this.meshes = []; this.lampMeshes = [];
    this.signals = world.props ? world.props.signals : [];
    // kerbside spaces along each lane, in the order you reach them
    const slots = world.parking || [];
    for (const l of this.lanes) { const side = l.from === N[l.e.a] ? 1 : -1; l.slots = slots.filter((sl) => sl.e === l.e && sl.side === side).map((sl) => { sl.lane = l; sl.s = laneS(l, sl.x, sl.z).s; return sl; }).sort((a, b) => a.s - b.s); }
  }
  attach(V) {
    this.V = V;
    for (const c of this.cars) { const m = pickModel(this.R); V.init(c, m, pickPaint(m, this.R)); c.hidden = true; }
  }
  hide(c) { c.hidden = true; }
  // a car moved by hand (the police put one across the road): settle it on its wheels
  place(c) { if (c.S) { c._u = c.speed; ride(c, 1 / 60, this.world.heightAt); } }
  // signals: two groups of roads take turns, with a moment of all-red between. The through road (the two arms that
  // most nearly face each other, the avenue if there's a choice) goes together and gets the longer green; the rest go
  // together after it.
  signalled(node) { return node.deg >= 3 && node.ends.some((d) => d.e.kind === "avenue") && !node.ends.some((d) => d.e.kind === "ring"); }   // Palm Square gives way, no lights
  phase(node) {
    if (node.phase) return node.phase;
    let bi = 0, bj = 1, best = Infinity; const E = node.ends;
    for (let i = 0; i < E.length; i++) for (let j = i + 1; j < E.length; j++) {
      const score = E[i].dir.x * E[j].dir.x + E[i].dir.z * E[j].dir.z - (E[i].e.kind === "avenue" && E[j].e.kind === "avenue" ? 0.5 : 0);
      if (score < best) { best = score; bi = i; bj = j; }
    }
    return (node.phase = E.map((d, k) => k === bi || k === bj ? 0 : 1));
  }
  // seconds of green left for this approach (Infinity unsignalled, 0 red)
  greenLeft(node, endIdx) {
    if (!this.signalled(node)) return Infinity;
    const g = this.phase(node)[endIdx], cyc = PHASE[0] + PHASE[1] + 2 * CLEAR, t = (this.t + node.x * 0.37 + 1000) % cyc;
    if (t < PHASE[0]) return g === 0 ? PHASE[0] - t : 0;
    if (t >= PHASE[0] + CLEAR && t < PHASE[0] + CLEAR + PHASE[1]) return g === 1 ? PHASE[0] + CLEAR + PHASE[1] - t : 0;
    return 0;
  }
  green(node, endIdx) { return this.greenLeft(node, endIdx) > 0; }
  driver(c) {   // everyone drives a little differently
    const R = this.R, r = R(); c.style = r < 0.12 ? "aggro" : r < 0.45 ? "hurried" : "calm";
    const k = STYLE[c.style];
    c.v0 = k[0] * (0.93 + R() * 0.14); c.T = k[1] * (0.9 + R() * 0.3); c.acc = (1.2 + R() * 0.6) * k[2]; c.brk = k[5] * (0.9 + R() * 0.3); c.s0 = (c.style === "aggro" ? 1.4 : 2) + R() * 1.2;
    c.alat = k[4] * (0.9 + R() * 0.2); c.patience = k[3] * (0.8 + R() * 0.5); c.turnK = 1.6 + R() * 1.6;
    Object.assign(c, { off: 0, offT: 0, blocked: 0, rev: 0, brake: false, ind: 0, passing: null, nudge: 0, ac: 0, at: 0, flashUntil: 0, gap: Infinity, queued: false, go: false, hard: false, arrT: null, resMv: null, leadK: null, route: null, dest: null });
  }
  spawn(c, near) {
    for (let tries = 0; tries < 40; tries++) {
      // a lane picked by length, so cars spread evenly over the network
      let r = this.R() * this.total, l = this.lanes[0]; for (const m of this.lanes) { r -= m.L; if (r <= 0) { l = m; break; } }
      const s = this.R() * l.L, p = pointOn(l, s), d = Math.hypot(p.x - near.x, p.z - near.z);
      if (d < NEAR_SPAWN || d > FAR_SPAWN) continue;
      if (this.cars.some((o) => o.active && Math.hypot(o.x - p.x, o.z - p.z) < 22)) continue;
      this.fresh(c, pickModel(this.R));
      // rolling at a speed it could stop from before the line ahead
      const v = Math.min(l.cruise * 0.7, Math.sqrt(2 * 1.2 * Math.max(0, l.L - s - 8)));
      Object.assign(c, { active: true, ai: true, w: l, next: null, s, x: p.x, z: p.z, y: this.world.heightAt(p.x, p.z), a: Math.atan2(p.dx, p.dz), speed: v, steer: 0,
        wait: 0, still: 0, honk: 0, stun: 0, panic: 0, health: 100, wreck: false, go: false, bend: 0, lift: 0, taken: false });
      this.driver(c); this.uncop(c); c.flats = false; c.occ = {};
      this.place(c);
      return true;
    }
    return false;
  }
  // choose the street after the junction and lay the curve onto it
  // the next lane on this driver's route: a cop's plan to you, or a driver's way to wherever they're going
  // (somewhere new once they get there; a fresh route when they've been knocked off the old one)
  nextLane(c) {
    const l = c.w; if (!this.nav || l.turn) return null;
    if (c.cop && c.pursue) { const r = c.croute, i = r ? r.indexOf(l) : -1, m = i >= 0 ? r[i + 1] : null; return m && l.out.includes(m) ? m : null; }
    if (c.dest === l) c.dest = null;
    if (!c.dest) { c.dest = this.nav.destination(l, this.R, 200, 700); c.route = null; }
    let i = c.route ? c.route.indexOf(l) : -1;
    if (i < 0 || i + 1 >= c.route.length) {
      if (this.nav.requestRoute) {
        const dest = c.dest;
        this.nav.requestRoute("civ:" + c.i, 1, l, dest, { turn: c.turnK || 2 }, (r) => {
          if (c.active && !c.cop && c.dest === dest) {
            c.route = r && r.length >= 2 ? r : null;
            if (!c.route) c.dest = null;
          }
        });
        return null;
      }
      c.route = this.nav.route(l, c.dest, { turn: c.turnK || 2 }); i = 0;
      if (!c.route || c.route.length < 2) { c.dest = c.route = null; return null; }
    }
    const m = c.route[i + 1]; return l.out.includes(m) ? m : null;
  }
  // the way through the junction after this lane along the route the car's on (for the horizon), if it's planned
  after(c, l) {
    const r = c.cop && c.pursue ? c.croute : c.route; if (!r) return null;
    const i = r.indexOf(l), m = i >= 0 ? r[i + 1] : null;
    return m && l.out.includes(m) ? this.mv(l, m) : null;
  }
  // the path through the junction from lane l onto lane m: a cubic from one to the other, its ends along each lane,
  // the handles sized so a turn is as near a circular arc as a cubic gets (built once and shared)
  mv(l, m) {
    const cache = l.mvs || (l.mvs = new Map()); let w = cache.get(m); if (w) return w;
    const P = l.pts[l.pts.length - 1], P0 = l.pts[l.pts.length - 2], Q = m.pts[0], Q1 = m.pts[1];
    const a0 = Math.atan2(P.x - P0.x, P.z - P0.z), a1 = Math.atan2(Q1.x - Q.x, Q1.z - Q.z), th = Math.abs(wrap(a1 - a0)), D = Math.hypot(Q.x - P.x, Q.z - P.z);
    const k = D * (th < 0.05 ? 1 / 3 : (2 / 3) * Math.tan(th / 4) / Math.max(0.05, Math.sin(th / 2)));
    w = curve(P.x, P.z, a0, Q.x, Q.z, a1, k, k, 16);
    const d = wrap(a1 - a0), kind = m.e === l.e ? "u" : Math.abs(d) < 0.4 ? "s" : d > 0 ? "l" : "r";   // d > 0: turning left
    Object.assign(w, { lane: m, from: l, node: l.to, turn: true, kind, cruise: Math.min(l.cruise, m.cruise), major: l.major, conf: new Set(), cu: new Map() });
    cache.set(m, w); return w;
  }
  // choose the street after the junction (the route's, else a likely one at random): the way through to it
  chooseNext(c, want = this.nextLane(c)) {
    const l = c.w, outs = l.out; if (!outs.length) return null;
    let m = want && outs.includes(want) ? want : null;
    if (!m) {
      const ws = outs.map((o) => ({ s: 3, l: 1.2, r: 1.2, u: 0.15 })[this.mv(l, o).kind]);
      let r = this.R() * ws.reduce((a, b) => a + b, 0), k = 0; while (r > ws[k] && k < ws.length - 1) r -= ws[k++];
      m = outs[k];
    }
    return this.mv(l, m);
  }
  /* ---- junctions ---- */
  // does this car still hold its place in a junction? (in it on that way, or committed to it and coming)
  holds(o) {
    const w = o.resMv;
    return !!w && o.active && o.ai && !(this.V && this.V.dyn.has(o)) && (o.w === w || (o.go && o.w === w.from && o.next === w));
  }
  commit(c) {
    const w = c.next; if (!w) return;
    c.go = true; if (c.resMv === w) return;
    this.uncommit(c); c.go = true; c.resMv = w; w.node.res.push(c);
  }
  uncommit(c) {
    if (c.resMv) { const r = c.resMv.node.res, i = r.indexOf(c); if (i >= 0) r.splice(i, 1); }
    c.resMv = null; c.go = false; c.hard = false;
  }
  // anyone in the junction (or committed to it) on a way that crosses ours and isn't yet past where it does
  boxed(c, w) {
    const res = w.node.res;
    for (let i = res.length - 1; i >= 0; i--) {
      const o = res[i]; if (!this.holds(o)) { res.splice(i, 1); continue; }
      if (o === c || !w.conf.has(o.resMv)) continue;
      if (o.w === o.resMv && o.s > o.resMv.cu.get(w) + (o.S ? o.S.hl : 2.2) + 1.2) continue;
      return true;
    }
    return false;
  }
  // which way a car's coming into the junction from, against another: on our right? head on?
  fromRight(o, c) { return c.w.dir.x * o.w.dir.z - c.w.dir.z * o.w.dir.x < -0.5; }
  headOn(o, c) { return c.w.dir.x * o.w.dir.x + c.w.dir.z * o.w.dir.z < -0.6; }
  // does o (coming to the same junction, eta seconds out) go before c?
  first(o, c, sig, eta) {
    const om = o.next, cm = c.next;
    if (sig) {
      if (this.greenLeft(o.w.to, o.w.endIdx) <= 0) return false;          // they've a red
      if (cm.kind === "l" && om.kind !== "l") return true;                  // a left on green waits for the oncoming
      if (om.kind === "l" && cm.kind !== "l") return false;
      return (o.arrT ?? Infinity) < (c.arrT ?? Infinity);
    }
    if (o.w.major !== c.w.major) return o.w.major;                          // the avenue first
    if (cm.kind === "l" && om.kind !== "l" && this.headOn(o, c)) return true;
    if (om.kind === "l" && cm.kind !== "l" && this.headOn(o, c)) return false;
    const ko = o.arrT ?? this.t + eta, kc = c.arrT ?? this.t + (c.w.L - c.s) / Math.max(0.5, c.speed);
    if (Math.abs(ko - kc) > 0.6) return ko < kc;                            // whoever got there first
    return this.fromRight(o, c);                                            // then whoever's on the right
  }
  // room on the street we're turning into for us (and for everyone already committed to it ahead of us)?
  room(c, w) {
    const m = w.lane; let need = (c.S ? c.S.hl * 2 : 4.4) + 2.5, free = Infinity;
    for (const o of this.cars) {
      if (o === c || !o.active || o.hidden) continue;
      if (o.w === m) { if (o.speed < 4) free = Math.min(free, o.s - (o.S ? o.S.hl : 2.2)); }
      else if (o.resMv && o.resMv.lane === m && this.holds(o)) need += (o.S ? o.S.hl * 2 : 4.4) + 2.5;
    }
    return free === Infinity ? need < m.L + 20 : free > need;
  }
  // may this car go into the junction now?
  mayEnter(c) {
    const l = c.w, w = c.next, node = l.to; if (!w) return true;
    if (c.panic > 0) return true;
    const sig = this.signalled(node), uLine = l.L - c.s;
    if (sig) {
      const left = this.greenLeft(node, l.endIdx);
      c.block = "signal"; if (left <= 0) return false;
      // amber: stop if you comfortably can (the aggressive ones put their foot down instead)
      if (left < AMBER && c.style !== "aggro" && this.canStop(c, uLine)) return false;
    }
    c.block = "siren";
    // a siren on its way through from another road: let it (one behind us: get on and out of its way)
    for (const k of this.sirens) {
      if (k === c) continue;
      if (!k.ai || k.mode === "direct") {
        if (Math.abs(Math.cos(k.a-c.a)) < .8 &&
            sirenApproaching(k,node.x,node.z,c.y,node.r || 7,3.2)) return false;
      } else if (k.w && k.w.e !== l.e && ((k.w.turn && k.w.node === node) ||
          (!k.w.turn && k.w.to === node && k.w.L-k.s < 60))) return false;
    }
    c.block = "box"; if (this.boxed(c, w)) return false;
    c.block = null; if (c.wait > 7) return true;   // waited long enough: edge out (the box is clear of anything crossing)
    for (const o of this.cars) {
      if (o === c || !o.active || !o.ai || o.go || !o.w || o.w.turn || o.w.to !== node || !o.next || !w.conf.has(o.next)) continue;
      if (this.V && this.V.dyn.has(o)) continue;
      const ou = o.w.L - o.s; if (ou > 45) continue;
      const waiting = ou < 10 && o.speed < 1.5, eta = ou / Math.max(0.5, o.speed);
      if (!waiting && eta > 4) continue;
      if (this.first(o, c, sig, eta)) { c.block = "give way"; return false; }
    }
    if (!this.room(c, w)) { c.block = "no room"; return false; }
    c.block = null; return true;
  }
  // could this car stop at the line without braking harder than it'd like?
  canStop(c, uLine, k = 1.3) { const d = uLine - (c.S ? c.S.hl : 2.2) - 0.4; return d > 0.5 && c.speed * c.speed / (2 * d) < Math.max(2.4 * k / 1.3, (c.brk || 2) * k) * roadGrip(c,this.wetness || 0); }
  // a siren car coming up to a junction: anything already in it that crosses its way
  busy(c) { const w = c.next; return !!w && this.boxed(c, w); }
  // everything a driver might brake for: other cars, yours, you, people in the road (pooled zero-alloc)
  obstacles(player, vehicles, peds) {
    const o = this._obs || (this._obs = []);
    const pool = this._obsPool || (this._obsPool = []);
    let len = 0;
    const put = (x, z, hw, hl, v, a, car, playerFlag, foot, shooter, key) => {
      let e = pool[len];
      if (!e) e = pool[len] = { x: 0, z: 0, hw: 0, hl: 0, v: 0, a: 0, car: null, player: false, foot: false, shooter: false, key: null };
      e.x = x; e.z = z; e.hw = hw; e.hl = hl; e.v = v; e.a = a;
      e.car = car; e.player = playerFlag; e.foot = foot; e.shooter = shooter; e.key = key;
      e.y = foot ? (playerFlag ? key.pos.y : key.h.group.position.y) : key.y;
      e.vx = foot ? (playerFlag ? key.vel?.x : key.vx) || 0 : 0;
      e.vz = foot ? (playerFlag ? key.vel?.z : key.vz) || 0 : 0;
      if (foot && (key.rag || key.waiting || key.calling || e.vx*e.vx+e.vz*e.vz>81)) e.vx=e.vz=0;
      o[len++] = e;
    };
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      if (c.active && !c.hidden && c !== vehicles?.car) put(c.x, c.z, c.S ? c.S.hw : 0.95, c.S ? c.S.hl : 2.2, c.speed, c.a, c, false, false, false, c);
    }
    if (vehicles) {
      const vc = vehicles.cars;
      for (let i = 0; i < vc.length; i++) {
        const p = vc[i];
        if (p !== vehicles.car && !p.ai && !p.hidden && (p.obb || p.wreck || vehicles.dyn.has(p)) && Math.abs(p.x - player.pos.x) < 200 && Math.abs(p.z - player.pos.z) < 200) {
          put(p.x, p.z, p.S ? p.S.hw : 0.95, p.S ? p.S.hl : 2.2, 0, p.a, p, false, false, false, p);
        }
      }
    }
    if (vehicles && vehicles.car) {
      const vc = vehicles.car;
      put(vc.x, vc.z, vc.S ? vc.S.hw : 0.95, vc.S ? vc.S.hl : 2.2, vc.speed, vc.a, null, true, false, false, vc);
    } else if (!(this.life && this.life.dead)) {
      put(player.pos.x, player.pos.z, 0.45, 0.45, 0, 0, null, true, true, this.threat > 0, player);
    }
    // Include the sidewalk so drivers can anticipate a crossing or see someone behind a parking space.
    if (peds) {
      const ps = peds.peds;
      for (let i = 0; i < ps.length; i++) {
        const pd = ps[i];
        if (pd.dead || pd.inCar || pd.stowedIn || pd.carried || !pd.h.group.visible) continue;
        const g = pd.h.group.position;
        put(g.x, g.z, 0.45, 0.45, 0, 0, null, false, true, false, pd);
      }
    }
    o.length = len;
    return o;
  }
  // something frightening at (x, z): drivers within r panic
  // shooter: the player's the one shooting (drivers won't stop for them for a while)
  panic(x, z, r = 70, shooter = false) {
    if (shooter) this.threat = 10;
    for (const c of this.cars) if (c.active && c.ai && Math.hypot(c.x - x, c.z - z) < r) { c.panic = 10 + this.R() * 6; if (this.R() < 0.3 && this.sfx.horn) this.sfx.horn(Math.hypot(c.x - x, c.z - z), c.m?.phys?.mass, source(this.world, { x: c.x, y: 0.9, z: c.z })); }
  }

  // a pool car made over as a new one: a model, a paint, no dents, nobody's yet
  fresh(c, m) {
    this.uncommit(c);
    if (this.nav) { this.nav.cancel("civ:" + c.i); this.nav.cancel("cop:" + c.i); }
    if (c.park && c.park.slot && c.park.slot.car === c) c.park.slot.car = null;
    if (this.V) { this.V.fleet.drop(c); this.V.dyn.delete(c); this.V.init(c, m, pickPaint(m, this.R)); }
    Object.assign(c, { route: null, dest: null, croute: null, planT: 0, honk2: 0, hidden: false, charred: false, camber: null, bent: null, flip: 0, flipV: 0, held: false, park: null, unpark: null, occ: null, door: 0, door2: 0, coast: false, wasAi: false, aimed: false, rage: false, swerve: 0 });
  }
  // out of the pool (parked for good, or gone)
  release(c) { this.uncommit(c); if (this.nav) { this.nav.cancel("civ:" + c.i); this.nav.cancel("cop:" + c.i); } if (c.park && c.park.slot && c.park.slot.car === c) c.park.slot.car = null; if (c.cop) this.uncop(c); if (this.V) { this.V.fleet.drop(c); this.V.dyn.delete(c); } Object.assign(c, { active: false, ai: false, taken: false, hidden: true, occ: null, park: null, unpark: null, held: false, honk2: 0 }); if (c.obb) { this.world.grid.remove(c.obb); c.obb = null; } }
  // a parked car pulled out by someone from the crowd: into the pool, off the kerb on a curve onto its lane
  adopt(src) {
    const c = this.cars.find((k) => !k.active && !k.taken && !k.wreck && !k.cop); if (!c) return null;
    let l = src.slot && src.slot.lane, s = 0;
    if (!l) { let bd = Infinity; for (const m of this.lanes) { const q = laneS(m, src.x, src.z); if (q.d < bd && Math.cos(Math.atan2(m.pts[1].x - m.pts[0].x, m.pts[1].z - m.pts[0].z) - src.a) > -0.2) { bd = q.d; l = m; s = q.s; } } if (!l || bd > 12) return null; }
    else s = laneS(l, src.x, src.z).s;
    this.fresh(c, src.m); c.paint = src.paint; c.mods = src.mods || null; c.factory = src.factory; if (c.mods) tune(c);   // the same car, garage work (and tune) and all
    const s1 = Math.min(l.L - 1, s + 9), Q = pointOn(l, s1);
    Object.assign(c, { active: true, ai: true, w: l, next: null, s: s1, x: src.x, z: src.z, y: src.y, a: src.a, speed: 0, steer: 0, wait: 0, still: 0, honk: 0, stun: 0, panic: 0,
      health: src.health, wreck: false, go: false, bend: 0, lift: 0, taken: false, gp: src.gp, gr: src.gr, wy: src.wy ? src.wy.slice() : null, camber: src.camber, bent: src.bent, flats: src.flats, dmg: src.dmg || null, stalled: !!src.stalled });
    this.driver(c); c.style = "calm"; c.v0 = 0.9;
    c.unpark = { w: curve(src.x, src.z, src.a, Q.x, Q.z, Math.atan2(Q.dx, Q.dz), 2.5, 4), s: 0 };
    return c;
  }
  setPerf(tier = 0) {
    this.perfTier = tier | 0;
    const prof = perfProfile(this.perfTier);
    this.copPlanInterval = prof.planInterval;
    if (this.nav && this.nav.budget) {
      this.nav.budget.maxPerFrame = this.perfTier >= 2 ? 1 : this.perfTier >= 1 ? 2 : 3;
      this.nav.budget.maxMs = this.perfTier >= 2 ? 0.8 : this.perfTier >= 1 ? 1.1 : 1.5;
    }
  }
  // back on the road after being knocked about (if it's anywhere near one)
  resume(c) {
    let best = null, bd = Infinity; const fx = Math.sin(c.a), fz = Math.cos(c.a);
    const maxDist = c.cop ? 18 : 7;
    for (const l of this.lanes) {
      const q=laneS(l,c.x,c.z);
      if (q.d>maxDist) continue;
      const p=pointOn(l,q.s), align=p.dx*fx+p.dz*fz;
      if (!c.cop && align<=0) continue;
      const score=q.d-(c.cop ? 1.5*align : 0);
      if (score<bd) { bd=score; best={l,s:q.s}; }
    }
    if (!best) return false;
    this.uncommit(c);
    if (c.park && c.park.slot && c.park.slot.car === c) c.park.slot.car = null;
    c.w = best.l; c.s = best.s; c.next = null; c.go = false; c.ai = true; c.speed = 0; c.ac = 0; c.arrT = null;
    c.stun = c.cop ? Math.min(c.stun || 0, 0.55) : Math.max(c.stun || 0, 1.5);
    c.park = null; c.unpark = null; c.passing = null; c.offT = c.off = 0; c.still = 0;
    if (c.cop) { c.mode = "direct"; c.planT = 0; }
    return true;
  }
  parkingSpeed(c,dt,desired,accel) {
    const gap = maneuverGap(c,this.obs,false,c.steer);
    const v0 = Math.min(desired,Math.sqrt(7*Math.max(0,gap-.6)));
    const a = Math.max(-6, Math.min(accel, (v0-c.speed)*(gap<5 ? 6 : 2)));
    const safe = Math.max(0,gap-.4)/Math.max(.001,dt);
    c.speed = Math.max(0,Math.min(c.speed+a*dt,safe));
    c.brake = c.speed<.2 || a<0 || safe<=c.speed;
    return gap;
  }
  // pull into a space: once we're close, a curve from the lane into the slot, slowing to a stop at its end
  parking(c, dt) {
    const k = c.park, sl = k.slot;
    if (!k.w) {
      if (c.s < sl.s - 11 || c.w !== sl.lane) return false;
      k.w = curve(c.x, c.z, c.a, sl.x, sl.z, sl.a, 3.5, 3.2); k.s = 0; this.uncommit(c);
      return true;
    }
    const left = k.w.L - k.s, Ld = 2.2 + c.speed * 0.3, T = pointOn(k.w, k.s + Ld), fx = Math.sin(c.a), fz = Math.cos(c.a);
    const tx = T.x - c.x, tz = T.z - c.z, alpha = Math.atan2(tx * fz - tz * fx, tx * fx + tz * fz);
    const want = Math.max(-0.6, Math.min(0.6, Math.atan(2 * WB * Math.sin(alpha) / Ld)));
    c.steer += (want - c.steer) * Math.min(1, dt * 5);
    const target = Math.min(4.2, Math.sqrt(Math.max(0, left) * 1.6) + 0.2);
    const gap = this.parkingSpeed(c,dt,target,1.2);
    c.ind = 1;
    this.move(c, dt, c.steer);
    k.s += c.speed * dt * Math.cos(Math.min(1.2, Math.abs(alpha)));
    if (gap>.5 && (left < 0.35 || (left < 1.2 && c.speed < 0.15))) {
      // parked: square it up in the space, engine off, and the driver gets out
      c.ai = false; c.speed = 0; c.brake = false; c.ind = 0; c.park = null; c.held = true;
      c.x += (sl.x - c.x) * 0.6; c.z += (sl.z - c.z) * 0.6; c.a += Math.atan2(Math.sin(sl.a - c.a), Math.cos(sl.a - c.a)) * 0.6; this.place(c);
      if (this.V) this.V.parked(c, sl); else c.active = false;
    }
    return true;
  }
  // pull out of a space onto the lane
  unparking(c, dt, lead) {
    const k = c.unpark, left = k.w.L - k.s, Ld = 2.4 + c.speed * 0.3, T = pointOn(k.w, k.s + Ld), fx = Math.sin(c.a), fz = Math.cos(c.a);
    const tx = T.x - c.x, tz = T.z - c.z, alpha = Math.atan2(tx * fz - tz * fx, tx * fx + tz * fz);
    c.steer += (Math.max(-0.6, Math.min(0.6, Math.atan(2 * WB * Math.sin(alpha) / Ld))) - c.steer) * Math.min(1, dt * 5);
    // wait for a gap in the traffic coming up behind
    this.parkingSpeed(c,dt,lead ? 0 : 4.5,1.6);
    c.ind = -1;
    this.move(c, dt, c.steer);
    k.s += c.speed * dt * Math.cos(Math.min(1.2, Math.abs(alpha)));
    if (left < 1) c.unpark = null;
  }
  // is anyone coming along the lane close behind (or alongside) a car pulling out?
  traffic(c) { for (const o of this.cars) { if (o === c || !o.active || !o.ai || o.w !== c.w) continue; const ds = c.s - o.s; if (ds > -3 && ds < 22 && o.speed > 1) return true; } return false; }

  update(dt, player, vehicles, peds) {
    this.t += dt;
    this.wetness = vehicles?.env?.wetness || 0;
    if (this.nav && this.nav.stepBudget) this.nav.stepBudget();
    const P = player.pos, obs = this.obstacles(player, vehicles, peds), W = this.world, V = this.V;
    this.obs = obs; this.P = P;
    let n = 0; for (const c of this.cars) if (c.active && c.ai && !c.cop) n++;
    for (const c of this.cars) {
      if (c.active && c.ai && !c.pursue && !c.unpark && !(c.occ && c.occ.own && c.occ.pd) && (Math.hypot(c.x - P.x, c.z - P.z) > RECYCLE || (c.still > 18 && Math.hypot(c.x - P.x, c.z - P.z) > 60))) { const wasCop = c.cop; if (c.park && c.park.slot.car === c) c.park.slot.car = null; this.release(c); if (!wasCop) n--; }
      if (!c.active && !c.taken && !c.wreck && !c.cop && n < this.limit && this.spawn(c, P)) n++;
    }
    // reclaim the pool: stolen, burnt out or abandoned cars used to stay out of it forever, so traffic and police slowly ran dry
    if ((this.reclaimT = (this.reclaimT || 0) - dt) <= 0) {
      this.reclaimT = 2;
      for (const c of this.cars) {
        if (c.cop || c.ai || c.held || c.pursue || (c.trunk && (c.trunk.bodies.length || c.trunk.parts.length)) || !(c.wreck || c.taken || !c.active)) continue;
        if (V && (c === V.car || V.dyn.has(c) || (V.act && V.act.c === c))) continue;
        if (c.occ && c.occ.pd) continue;
        if (Math.hypot(c.x - P.x, c.z - P.z) < RECYCLE) continue;
        if (c.active || c.taken) this.release(c);
        c.wreck = false; c.charred = false;
      }
    }
    this.copBumps(dt);
    if (this.threat > 0) this.threat -= dt;
    this.sirens.length = 0;
    for (const c of this.cars) {
      if (c.active && c.ai && c.cop && c.siren && !c.hidden && c.speed > 3) this.sirens.push(c);
    }
    const driver = vehicles?.car;
    if (driver?.siren && driver.speed > 3) this.sirens.push(driver);
    for (const c of this.cars) {
      if (!c.active || !c.ai || c.held || (V && V.dyn.has(c))) continue;
      if (c.honk2 > 0) { c.honk2 -= dt; if (c.honk2 <= 0 && this.sfx.horn) this.sfx.horn(Math.hypot(c.x - P.x, c.z - P.z), c.m?.phys?.mass, source(this.world, { x: c.x, y: 0.9, z: c.z })); }
      if (c.unpark) { this.unparking(c, dt, c.unpark.s < 2 && this.traffic(c)); continue; }
      if (c.park && c.park.w) { this.parking(c, dt); continue; }
      if (c.stun > 0) {   // just been hit: sit there, then lean on the horn
        c.stun -= dt; c.speed *= 1 - Math.min(1, dt * 2.5); c.brake = true; c.ind = 0; this.move(c, dt, 0);
        if (c.stun <= 0 && this.sfx.horn) { const d = Math.hypot(c.x - P.x, c.z - P.z); this.sfx.horn(d, c.m?.phys?.mass, source(this.world, { x: c.x, y: 0.9, z: c.z })); if (c.style !== "calm") c.honk2 = 0.38; }
        continue;
      }
      if (c.cop && c.pursue) { this.pursue(c, dt, P, vehicles); continue; }
      // a gun pointed at the driver (LOS-verified so walls block aiming): slow drivers bail out, others floor it
      if (!c.cop && c.occ && !c.occ.dead && this.armed && this.armed() && player.aimYaw !== null && !(vehicles && vehicles.driving)) {
        const dx = c.x - P.x, dz = c.z - P.z, dd = Math.hypot(dx, dz);
        if (dd < 16 && Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - player.aimYaw), Math.cos(Math.atan2(dx, dz) - player.aimYaw))) < 0.25 + 1.5 / Math.max(2, dd) && !c.aimed) {
          _cA.set(P.x, P.y + 1.45, P.z);
          _cB.set(c.x, (c.y || 0) + 1.15, c.z);
          const losOk = (W.grid.hitInto ? W.grid.hitInto(_cA, _cB, true, _hitTmp).t : W.grid.hit(_cA, _cB, true).t) >= 0.95;
          if (losOk) {
            c.aimed = true;
            if (c.speed < 3.5 && c.occ.pd && this.V && this.R() < 0.6) { c.ai = false; c.held = true; c.speed = 0; this.V.npcExit(c, true); continue; }
            c.panic = 12; if (this.sfx.horn) this.sfx.horn(dd, c.m?.phys?.mass, source(this.world, { x: c.x, y: 0.9, z: c.z }));
          }
        }
      }
      if (c.panic > 0) c.panic -= dt;
      // a siren behind us: slow down and pull over to the right until it's gone by
      if (!c.cop && this.sirens.length) yieldToSirens(c,this.sirens);
      // backing out of a jam: a short reverse with the wheel turned, then try again
      if (c.rev > 0) { this.reverse(c,dt,false); continue; }
      if (!this.drive(c, dt, false)) continue;
      if (c.park && !c.park.w) this.parking(c, dt) || (c.park && c.w !== c.park.slot.lane && (c.park.slot.car = null, c.park = null));
      if (c.speed > 2.5) this.runOver(c, peds, vehicles, P);
    }
    // cars bumping each other (it happens in a panic): a nudge pushes them apart; a real hit throws both into the physics
    for (let i = 0; i < this.cars.length; i++) {
      const a = this.cars[i]; if (!a.active || !a.ai || a.held || (V && V.dyn.has(a))) continue;
      for (let j = i + 1; j < this.cars.length; j++) {
        const b = this.cars[j]; if (!b.active || b.hidden || (V && (b===V.car || V.dyn.has(b))) || Math.abs(a.y-b.y)>2.3 || Math.abs(a.x - b.x) > 7 || Math.abs(a.z - b.z) > 7) continue;
        const dx = a.x - b.x, dz = a.z - b.z, d = Math.hypot(dx, dz), maxR = (a.S && b.S ? a.S.hl + b.S.hl : 4.6) + 0.5;
        if (d < maxR && d > 1e-4) {
          const ct = a.S && b.S ? boxBox(a.x, a.z, a.a, a.S.hw, a.S.hl, b.x, b.z, b.a, b.S.hw, b.S.hl) : (d < 2.5 ? { n: [dx / d, dz / d], depth: 2.5 - d } : null);
          if (!ct) continue;
          const rel = Math.abs(a.speed - b.speed * Math.cos(a.a - b.a));
          if (rel > 5 && V) { V.wake(a); V.wake(b); break; }
          const push = Math.min(0.6, ct.depth * 0.45);
          a.x += ct.n[0] * push; a.z += ct.n[1] * push; if (b.ai) { b.x -= ct.n[0] * push; b.z -= ct.n[1] * push; }
          const sp = Math.min(a.speed, b.speed); a.speed = sp * 0.6; b.speed = sp * 0.6;
        }
      }
    }
    this.lights(dt);
  }
  /* the road ahead of a car, out to len metres: the rest of its path, the way through the next junction, the street
     after, and on along its route as far as it's planned */
  horizon(c, len) {
    const H = c.H || (c.H = { x: new Float64Array(64), z: new Float64Array(64), dx: new Float64Array(64), dz: new Float64Array(64), u: new Float64Array(64), n: 0, len: 0, segs: [] });
    const segs = H.segs; segs.length = 0; segs.push(c.w, c.s, 0);
    let cur = c.w, end = c.w.L - c.s;
    for (let k = 0; end < len && k < 8; k++) {
      const nx = cur.turn ? cur.lane : cur === c.w ? c.next : this.after(c, cur);
      if (!nx) break;
      segs.push(nx, 0, end); end += nx.L; cur = nx;
    }
    H.len = Math.max(0, Math.min(len, end));
    let n = 0, si = 0;
    for (let u = 0; n < 63; u += STEP) {
      const uu = Math.min(u, H.len);
      while (si + 3 < segs.length && segs[si + 5] <= uu) si += 3;
      const p = pointOn(segs[si], segs[si + 1] + uu - segs[si + 2]);
      H.x[n] = p.x; H.z[n] = p.z; H.dx[n] = p.dx; H.dz[n] = p.dz; H.u[n] = uu; n++;
      if (uu >= H.len) break;
    }
    if (n < 2) { H.x[1] = H.x[0] + H.dx[0] * STEP; H.z[1] = H.z[0] + H.dz[0] * STEP; H.dx[1] = H.dx[0]; H.dz[1] = H.dz[0]; H.u[1] = STEP; n = 2; }
    H.n = n;
    return H;
  }
  /* one car driving for a frame: em is a cop on the siren (faster, harder cornering, through the lights but not
     blind). Steering, the speed it wants (the car in front, the stop line, the bends ahead), passing, along its path
     and on to the next. Returns false if the car's gone (driven off the end of the network). */
  drive(c, dt, em) {
    const obs = this.obs, P = this.P, panic = c.panic > 0, fx = Math.sin(c.a), fz = Math.cos(c.a);
    const hw = c.S ? c.S.hw : 0.95, hl = c.S ? c.S.hl : 2.2, wb = c.S ? c.S.L : WB;
    if (!c.w.turn && !c.next) c.next = this.chooseNext(c);
    const grip = roadGrip(c,this.wetness || 0);
    const v = Math.max(0, c.speed), bc = (em ? 6.5 : c.brk)*grip, amax = (em ? 6 : c.acc * (panic ? 1.6 : 1))*grip;
    const H = this.horizon(c, Math.max(50, Math.min(90, v * v / (2 * bc) + v * 2.2 + 18)));
    // where we want to be across the road: our lane (0), out to pass (the other lane), over to the right (a siren, someone at the kerb)
    c.off += (c.offT - c.off) * Math.min(1, dt * 1.6);
    // steering: pure pursuit on a point up the horizon, shifted across by our offset (tighter inside turns)
    if (c.w.turn) c.offT = 0;
    const Ld = c.w.turn ? Math.max(2.2, 2.3 + v * 0.24) : 2.8 + v * 0.32, T = hAt(H, Ld), Tx = T.x - T.dz * c.off, Tz = T.z + T.dx * c.off;
    const tx = Tx - c.x, tz = Tz - c.z, alpha = Math.atan2(tx * fz - tz * fx, tx * fx + tz * fz);
    const want = Math.max(-0.6, Math.min(0.6, Math.atan(2 * wb * Math.sin(alpha) / Ld)));
    c.steer += (want - c.steer) * Math.min(1, dt * (em ? 7 : 6));
    // the speed we'd like on an open road, and what the bends ahead allow
    if (c.yieldT > 0) c.yieldT = c.w.turn || c.go || panic ? 0 : c.yieldT-dt;
    let v0 = em ? Math.min(c.swat ? 27 : 37, c.w.cruise * (c.swat ? 2.1 : 2.8)) : c.w.cruise * c.v0 * (panic ? 1.35 : 1) * (c.yieldT > 0 ? 0.35 : 1);
    if (em && c.roadCap > 0) v0 = Math.min(v0, c.roadCap);
    if (!em) v0 *= 1-.12*(this.wetness || 0);
    if (c.flats) v0 *= 0.35;
    if (c.stalled) v0 = 0; else if (c.pwr < 1) v0 *= Math.max(0.35, c.pwr);   // a shot-up engine: limps along, or dies and rolls to a stop
    const bend = bends(H, v, grip*(em ? 8 : c.alat * (panic ? 1.25 : 1)));
    // the leader: the nearest thing whose footprint overlaps the strip we're driving down
    const lc = c.offT - c.off;
    let gap = Infinity, lv = 0, byPlayer = false, lead = null, edge = 0;
    const reach = H.len + 6, pedestrianReachSq=(15+v*2.6)**2;
    for (const o of obs) {
      if (o.key === c || Math.abs(o.y-c.y)>2.3) continue;
      if (panic && o.foot && o.shooter) continue;   // fleeing: they'll go straight through whoever's shooting
      const dx = o.x - c.x, dz = o.z - c.z; if (Math.abs(dx) > reach || Math.abs(dz) > reach || dx * fx + dz * fz < -4) continue;
      if (o.foot && dx*dx+dz*dz > pedestrianReachSq) continue;
      const q = hProj(H, o.x, o.z); if (q.u <= 0 || q.u > H.len + 2) continue;
      const lat = q.lat - (c.off + lc * Math.min(1, q.u / 8));
      if (o.foot) {
        const g = crossingGap(o,q.u,lat,q.dx,q.dz,v,hw,hl);
        if (g < gap) {
          if (g>4 && this.world.grid.hitInto && this.world.grid.hitInto(
            _cA.set(c.x,c.y+1.25,c.z),_cB.set(o.x,o.y+1.15,o.z),true,_hitTmp).t<1) continue;
          gap=g; lv=0; byPlayer=o.player; lead=o;
        } else if (g===Infinity && q.u<14 && Math.abs(lat)<hw+o.hw+.85) edge = lat>0 ? -1 : 1;
        continue;
      }
      const rel = o.a === undefined ? 0 : o.a - Math.atan2(q.dx, q.dz), cr = Math.abs(Math.cos(rel)), sr = Math.abs(Math.sin(rel));
      const across = sr * o.hl + cr * o.hw, along = cr * o.hl + sr * o.hw;
      const w = hw + across + (o.key === c.leadK && o.v > 0.5 ? 0.4 : 0.15);
      // coming straight at us on our side of the road (you, driving like that): civilians swerve; pursuing cops hold line!
      if (!em && o.player && !o.foot && o.a !== undefined && q.u < 30 && Math.abs(lat) < 2.2) {
        const closing = c.speed - o.v * Math.cos(o.a - c.a);
        if (o.v*Math.cos(o.a-c.a)<-1 && closing > 9 && q.u / closing < 2.2) {
          c.offT = shoulderOffset(c,obs);
          c.nudge = c.swerve = 1.5;
          if (c.honk >= 0 && this.sfx.horn) {
            this.sfx.horn(Math.hypot(c.x - P.x, c.z - P.z), c.m?.phys?.mass, source(this.world, { x: c.x, y: 0.9, z: c.z }));
            c.honk = -3;
          }
        }
      }
      // does its footprint overlap our strip? Plainly yes or plainly no from its centre; in between (a car at an angle
      // to a bend, a car parked along the street we're turning into) by its four corners against the road ahead
      let hit = Math.abs(lat) < w, g = q.u - hl - along;
      const margin = w - hw - across, R = Math.hypot(o.hl, o.hw);
      if (hit && o.a !== undefined && Math.abs(lat) > hw + Math.min(o.hw, o.hl) + margin && Math.abs(lat) < hw + R + margin) {
        const ofx = Math.sin(o.a), ofz = Math.cos(o.a), u0 = q.u, base = c.off; let lo = Infinity, hi = -Infinity, um = Infinity, inside = false;
        for (let k = 0; k < 4; k++) {
          const lz = k & 1 ? o.hl : -o.hl, lx = k & 2 ? o.hw : -o.hw, px = o.x + ofx * lz - ofz * lx, pz = o.z + ofz * lz + ofx * lx;
          const p = hProj(H, px, pz), l2 = p.lat - (base + lc * Math.min(1, p.u / 8));
          lo = Math.min(lo, l2); hi = Math.max(hi, l2); if (p.u < um) um = p.u;
          if (Math.abs(l2) < hw + margin) inside = true;
        }
        hit = inside || (lo < -hw && hi > hw); g = um - hl; q.u = u0;
      }
      if (hit) {
        if (g < gap) { gap = g; lv = o.v !== undefined && o.a !== undefined ? o.v * Math.cos(rel) : 0; byPlayer = !!o.player; lead = o; }
      }
    }
    c.leadK = lead ? lead.key : null; c.gap = gap; c.lv = lv;
    // the junction ahead: may we go? (and if not, the stop line)
    let atLine = false, lineA = Infinity;
    if (!c.w.turn && c.next) {
      const uLine = c.w.L - c.s, node = c.w.to, ctrl = node.deg >= 3;
      if (uLine < 12 && c.arrT == null) c.arrT = this.t;
      if (ctrl && em) {   // through on the siren, but not into anyone already crossing
        if (uLine < 40 && this.busy(c)) v0 = Math.min(v0, 6 + uLine * 0.35);
        else if (uLine < 40 && this.signalled(node) && this.greenLeft(node, c.w.endIdx) <= 0) v0 = Math.min(v0, 14 + uLine * 0.35);
      } else if (ctrl && uLine < Math.max(25, v * v / bc + 14)) {
        if (!c.go) { if (this.mayEnter(c)) this.commit(c); }
        else if (!c.hard && !panic && this.signalled(node)) {   // the light's changed since we decided: stop if we comfortably can
          const left = this.greenLeft(node, c.w.endIdx);
          if ((left <= 0 || (left < AMBER && c.style !== "aggro")) && this.canStop(c, uLine, 0.9)) this.uncommit(c);
        }
        if (c.go && !this.canStop(c, uLine)) c.hard = true;   // too close to stop now: we're going
        if (!c.go) {
          // the line: hold our speed until it's time, then brake steadily to stop just short of it; stopped short, creep up
          atLine = true; const d = Math.max(0, uLine - hl - 0.5), need = v * v / (2 * Math.max(0.05, d));
          lineA = need > 0.45 * bc || d < 0.3 ? -need : v < 2.2 && d > 1 ? Math.min(amax * 0.6, (Math.min(2.2, Math.sqrt(1.6 * d)) - v) * 1.5) : Infinity;
          if (c.speed < 0.4) c.wait += dt;
        }
      }
    }
    // a red further along (past the junction we're in or about to cross, a short street on): brake for its line now
    if (!em && !panic && !atLine) {
      const sg = H.segs;
      for (let k = 3; k < sg.length; k += 3) {
        const l = sg[k]; if (l.turn || !this.signalled(l.to)) continue;
        const uL = sg[k + 2] + l.L; if (uL > H.len + 1) break;
        const left = this.greenLeft(l.to, l.endIdx);
        if (left <= 0 || (left < AMBER && c.style !== "aggro" && this.canStop(c, uL))) {
          const d = Math.max(0, uL - hl - 0.5), need = v * v / (2 * Math.max(0.05, d));
          if (need > 0.45 * bc) { lineA = -need; atLine = true; }
        }
        break;
      }
    }
    // in a queue (at the line, or behind someone who is): just wait
    const lc2 = lead && lead.car && lead.car.ai && lead.car.active ? lead.car : null;
    c.queued = atLine || !!lead?.foot || !!(lc2 && lc2.queued && gap < 14) || !!(lc2 && lc2.w && lc2.w.turn);
    // passing: something stopped (or, for a cop, slow) in our lane, the other side clear far enough ahead
    // IMPORTANT: a pursuing cop NEVER overtakes the player they are chasing!
    const roomLeft = c.w.turn ? 0 : c.w.L - c.s;
    const chasingLead = em && byPlayer && !c.target;
    if (c.passing && em && lead && lead.car && !byPlayer && Math.abs(lv) < 2) c.passing = { x: lead.x, z: lead.z };   // a queue: on past the next one too
    if (c.passing) {
      const q = c.passing, behind = (q.x - c.x) * fx + (q.z - c.z) * fz;
      if (chasingLead || behind < -5 || roomLeft < (em ? 2 : 12)) { c.passing = null; c.offT = 0; }
    } else if (!(c.yieldT>0) && lead && !lead.foot && !chasingLead && (em ? lv < v0 * 0.6 && gap < 30 && roomLeft > 8 : !c.queued && Math.abs(lv) < 0.6 && gap < 16 && roomLeft > 35)) {
      c.blocked += dt;
      if (c.blocked > c.patience) {
        const across = -2 * (c.w.off || 3);   // the oncoming lane's centre
        if (this.clear(c, across, H, em ? roomLeft + 6 : 60)) { c.passing = { x: lead.x, z: lead.z }; c.offT = across; c.blocked = 0; }
        else if (!em && (byPlayer || c.style !== "calm")) { if (c.honk >= 0 && this.sfx.horn) { this.sfx.horn(Math.hypot(c.x - P.x, c.z - P.z), c.m?.phys?.mass, source(this.world, { x: c.x, y: 0.9, z: c.z })); c.honk = -3 - this.R() * 3; } }
      }
    } else { c.blocked = Math.max(0, c.blocked - dt * 2); }
    if (c.swerve > 0) c.swerve -= dt;
    if (!c.passing && !(c.swerve > 0)) { const k = c.w.kerb ?? 1.3; c.nudge = edge ? 0.6 : Math.max(0, c.nudge - dt); c.offT = c.yieldT > 0 ? shoulderOffset(c,obs) : edge ? (edge > 0 ? Math.min(0.7, k) : -0.7) : (c.nudge > 0 ? c.offT : 0); }
    // IDM+: the lesser of the open-road and the following accelerations; and the steady braking the bends ahead ask for
    const vf = Math.max(0.5, Math.min(v0, bend.vNow)), T0 = (em ? 0.6 : c.T)/grip, s0 = em ? 1.8 : c.s0;
    const aF = Math.max(-bc, amax * (1 - Math.pow(v / vf, 4))); let a = aF;
    if (gap < Infinity) { const sStar = s0 + Math.max(0, v * T0 + v * (v - lv) / (2 * Math.sqrt(amax * bc))); a = Math.min(a, amax * (1 - (sStar / Math.max(0.1, gap)) ** 2)); }
    c.why = a < aF - 0.05 ? (lead?.foot ? "crossing" : "lead") : vf < v0 - 0.3 ? "bend" : "free";
    if (lineA < a) { a = lineA; c.why = "line"; }
    // on a call and stuck behind someone who won't move: push through
    if (em) {
      if (c.still > 0.9 && lead?.car?.ai && !lead.car.cop) c.shove = this.t + 1.8;
      if (c.shove > this.t && lead && !lead.foot && !byPlayer) { a = v < 4.5 ? 2.5 : -1; c.why = "shove"; }
    }
    if (bend.need > 0.3 && -Math.min(bc * 1.6, bend.need * 1.1) < a) { a = -Math.min(bc * 1.6, bend.need * 1.1); c.why = "bend"; }
    a = Math.max(-9*grip, a);
    // feet move at a human rate: easing on and off the pedals (and not twitching at every small change in what
    // they'd like), but straight onto the brakes when it matters
    c.at = a < -3 ? a : (c.at ?? a) + (a - (c.at ?? a)) * Math.min(1, dt * 6);
    const jUp = em ? 14 : 4.5, jDown = a < -3 ? 40 : em ? 16 : 7;
    if (v < 0.05 && c.ac < -0.6) c.ac = -0.6;
    c.ac += Math.max(-jDown * dt, Math.min(jUp * dt, c.at - c.ac));
    c.ac = Math.max(-9*grip,c.ac);
    c.speed = Math.max(0, v + c.ac * dt);
    c.brake = c.speed < 0.3 || c.ac < -0.9 || (c.brake && c.ac < -0.35);
    // Warn the queue behind a panic stop. Trigger once per event and
    // limit overlapping tyre sounds when several cars brake together.
    if (!em && v>8 && c.ac < -6.4*grip && this.t >= (c.flashUntil || 0)) {
      c.flashUntil=this.t+1.65;
      const dx=c.x-P.x, dz=c.z-P.z, distance=Math.hypot(dx,dz);
      if (distance < 36 && this.t >= (this.nextSkid || 0) && this.sfx.brakeSkid) {
        const right=this.V?.camera?.matrixWorld.elements;
        const pan=right ? (dx*right[0]+dz*right[2])/Math.max(5,distance) : 0;
        this.sfx.brakeSkid(v,distance,pan,this.wetness || 0);
        this.nextSkid=this.t+.28;
      }
    }
    // the horn: stuck behind you on foot or in a car
    if (!em) {
      if (byPlayer && c.speed < 0.4 && gap < 8) { c.honk += dt; if (c.honk > c.patience * 0.6) { c.honk = -4 - this.R() * 3; if (this.sfx.horn) this.sfx.horn(Math.hypot(c.x - P.x, c.z - P.z), c.m?.phys?.mass, source(this.world, { x: c.x, y: 0.9, z: c.z })); } } else if (c.honk > 0) c.honk = 0;
      if (c.honk < 0) c.honk = Math.min(0, c.honk + dt);
    }
    c.still = c.speed < 0.3 && !atLine ? c.still + dt : 0;
    // boxed in (nose against something, nothing moving): back up and have another go (never reverse mid-intersection!)
    if (!c.w.turn && c.still > (em ? 2.5 : 7) && lead && !lead.foot && gap < 3 && !panic && (em || !c.queued) && !(lc2 && lc2.speed > 0.5)) { c.rev = em ? 1.1 : 1.3 + this.R() * 0.6; c.revSteer = (alpha > 0 ? -1 : 1) * 0.55; c.still = 0; }
    // indicators: the way the next street turns, from 30 m out; left while pulling out to pass
    c.ind = em ? 0 : c.flashUntil>this.t ? 2 : c.passing ? -1 : c.yieldT > 0 && c.offT > .2 ? 1 : this.turnSign(c);
    this.move(c, dt, c.steer);
    // along the path: how far we went toward it, kept honest against where the car actually is
    c.s += Math.max(0, c.speed * dt * Math.cos(Math.min(1.2, Math.abs(alpha))));
    { const q = pointOn(c.w, c.s), e = (c.x - q.x) * q.dx + (c.z - q.z) * q.dz; c.s += Math.max(c.w.turn ? -0.1 : -0.5, Math.min(0.5, e)) * Math.min(1, dt * 4); }
    if (!c.w.turn && atLine && !c.go && !em && !panic) { if (c.s > c.w.L - 0.15) c.s = c.w.L - 0.15; return true; }
    if (c.s >= c.w.L) {
      const over = Math.max(0, c.s - c.w.L);
      if (c.w.turn) { this.uncommit(c); c.w = c.w.lane; c.next = null; c.wait = 0; c.arrT = null; c.s = Math.min(over, c.w.L * 0.45); this.entered(c); }
      else {
        const nx = c.next || this.chooseNext(c); if (!nx) { this.release(c); return false; }
        c.next = nx; if (nx.node.deg >= 3 && c.resMv !== nx) this.commit(c);   // in the box: everyone knows it
        c.w = nx; c.next = null; c.s = Math.min(over, c.w.L * 0.45); c.passing = null; c.offT = 0;
      }
    }
    return true;
  }
  // onto a new street: the way on from it, and maybe (at the end of the trip, or now and then) a space to park in
  entered(c) {
    if (c.cop && c.pursue) return;
    const arrived = !!c.dest && c.dest === c.w;
    c.next = this.chooseNext(c);
    if (!c.cop && !c.park && c.w.slots && c.w.slots.length && c.style !== "aggro" && this.R() < (arrived ? 0.7 : PARK)) {
      const sl = c.w.slots.find((q) => !q.car && q.s > c.s + 18 && q.s < c.w.L - 6); if (sl) { sl.car = c; c.park = { slot: sl, w: null }; }
    }
  }
  /* A cruiser on a chase is solid to the cars around it: it shoves them aside (and loses speed doing it), they
     sit there stunned and lean on the horn, both take the knock. Pairs only within 7 m, so it costs nothing. */
  copBumps(dt) {
    const V = this.V;
    const L = this.cars;
    for (let i = 0; i < L.length; i++) {
      const c = L[i];
      if (!c.active || !c.cop || !c.pursue || !c.S || c.hidden || c.wreck || V?.dyn.has(c)) continue;
      const cfx = Math.sin(c.a), cfz = Math.cos(c.a);
      for (let j = 0; j < L.length; j++) {
        const o = L[j];
        if (o === c || !o.active || o.hidden || !o.S || !o.ai || o.held || (V && (o === V.car || V.dyn.has(o)))) continue;
        if (Math.abs(o.y-c.y)>2.3 || (o.cop && o.pursue && j < i)) continue;   // two cruisers: once
        const dx = o.x - c.x, dz = o.z - c.z; if (Math.abs(dx) > 7 || Math.abs(dz) > 7) continue;
        const ct=boxBox(o.x,o.z,o.a,o.S.hw,o.S.hl,c.x,c.z,c.a,c.S.hw,c.S.hl);
        if (!ct) continue;
        const [nx,nz]=ct.n;
        // Let both drivers take the physical impact at a crossing. The
        // crowd separation pass must not erase it before Vehicles runs.
        if (V && (c.vx-o.vx)*nx+(c.vz-o.vz)*nz>4) {
          V.wake(c); V.wake(o); break;
        }
        const ofx = Math.sin(o.a), ofz = Math.cos(o.a);
        const vrel = (cfx * c.speed - ofx * o.speed) * nx + (cfz * c.speed - ofz * o.speed) * nz;
        if (vrel>3 && this.onImpact && (o.bumpT||0)<this.t) {
          o.bumpT=this.t+.4;
          this.onImpact(o,ct.p[0],ct.p[1],nx,nz,vrel,c,ct.width);
          this.onImpact(c,ct.p[0],ct.p[1],-nx,-nz,vrel,o,ct.width);
        }
        // out of each other: the civilian car gives most of the way
        const push = Math.min(0.5, 0.08 + Math.max(0, vrel) * dt * 1.2), mine = o.cop ? 0.5 : 0.25;
        o.x += nx * push * (1 - mine); o.z += nz * push * (1 - mine); c.x -= nx * push * mine; c.z -= nz * push * mine;
        if (vrel > 0.5) {
          c.speed *= o.cop ? 0.75 : 0.82;
          if (!o.cop) { o.speed *= 0.35; o.stun = Math.max(o.stun || 0, 1.2 + Math.min(2, vrel * 0.15)); o.a += (Math.random() - 0.5) * Math.min(0.5, vrel * 0.03); }
        }
      }
    }
  }
  // Recheck the space on each frame. Someone can step behind the car
  // after the driver starts to turn the wheel.
  reverse(c,dt,urgent) {
    const gap = maneuverGap(c,this.obs,true,c.revSteer);
    const target = Math.min(urgent ? 4.2 : 2.2, Math.sqrt(9*Math.max(0,gap-.75)));
    c.rev -= dt;
    c.at = c.ac = c.ind = 0;
    c.brake = target < -c.speed || !target;
    const speed = c.speed + (-target-c.speed)*(1-Math.exp(-dt*(urgent ? 4 : 3)));
    c.speed = Math.max(speed,-Math.max(0,gap-.55)/Math.max(.001,dt));
    if (gap<=.75) {
      c.rev=0;
      c.speed=0;
    }
    this.move(c,dt,c.revSteer);
    if (c.rev<=0) {
      c.speed=c.vx=c.vz=c.om=0;
      c.still=0;
      if (!urgent) c.blocked=c.patience;
    }
  }
  // the bicycle model, and out of anything solid
  move(c, dt, steer) {
    const W = this.world; c.steer = steer;
    kin(c, dt);
    const fx = Math.sin(c.a), fz = Math.cos(c.a), L = c.S ? c.S.hl - c.S.hw : 1.45;
    let hit = 0, hx = 0, hz = 0, px=0, pz=0;
    for (const k of [L, 0, -L]) {
      const q = { x: c.x + fx * k, z: c.z + fz * k }, bx = q.x, bz = q.z;
      W.grid.resolve(q, 0.95, c.y + 0.3, 1.2);
      const dx = q.x - bx, dz = q.z - bz; if (dx || dz) { c.x += dx; c.z += dz; const l = Math.hypot(dx, dz); if (l > hit) { hit=l; hx=-dx/l; hz=-dz/l; px=q.x+hx*.95; pz=q.z+hz*.95; } }
    }
    if (hit>.02) {
      const normalSpeed=Math.max(0,c.speed*(fx*hx+fz*hz));
      if (normalSpeed>3) this.onImpact?.(c,px,pz,-hx,-hz,normalSpeed);
      c.speed-=Math.sign(c.speed)*normalSpeed*.5;
    }
    if (c.S) ride(c, dt, W.heightAt);
  }
  runOver(c, peds, vehicles, P = { x: c.x, z: c.z }) {
    const fx = Math.sin(c.a), fz = Math.cos(c.a), co = Math.cos(c.a), sn = Math.sin(c.a);
    const hw = c.S ? c.S.hw + 0.2 : 1.15, hl = c.S ? c.S.hl : 2.3;
    const inside = (x, z) => { const rx = x - c.x, rz = z - c.z, lx = rx * co - rz * sn, lz = rx * sn + rz * co; return Math.abs(lx) < hw && lz > -hl && lz < hl + 0.3; };
    if (peds && peds.crush) peds.crush(c, false);   // bodies in the road go under the tyres
    if (peds) for (const pd of peds.peds) {
      if (pd.dead || pd.inCar || !pd.h.group.visible) continue; const g = pd.h.group.position;   // (not anyone sitting in a car: their own driver least of all)
      if (Math.abs(g.y-c.y)>1.8 || !inside(g.x, g.z)) continue;
      // one hit per car per person, not one a frame while they're still under the bumper
      if (pd.hitBy === c && performance.now() / 1000 - (pd.hitT || 0) < 1.5) continue; pd.hitBy = c; pd.hitT = performance.now() / 1000;   // one clock for both hit paths (vehicles.js uses the same)
      const far = Math.hypot(g.x - P.x, g.z - P.z);
      // a calm driver rolling slowly only nudges someone; it takes speed (or panic) to really hit them
      if (c.ai && !(c.panic > 0) && c.speed < 4.5) { c.speed = 0; if (peds.bump) peds.bump(pd, c.x, c.z); continue; }
      peds.damage(pd, { point: new THREE.Vector3(g.x, g.y + 0.45, g.z), dir: new THREE.Vector3(fx, 0.3, fz).normalize(), damage: c.speed * 10, from: { x: c.x, z: c.z }, force: Math.min(10, c.speed * 0.75), car: c, speed: Math.abs(c.speed) });
      if (pd.rag && pd.rag.carry) pd.rag.carry(c);
      c.speed *= 0.9; if (this.sfx.impact) this.sfx.impact("flesh", far, 0); peds.alarm(c.x, c.z, 30, true, "car");
    }
    const L = this.life;
    if (L && !L.dead && !(vehicles && vehicles.driving) && Math.abs(L.player.pos.y-c.y)<=1.8 && inside(L.player.pos.x, L.player.pos.z) && L.iframes <= 0) {
      L.damage(c.speed * 7.5, { point: L.player.pos.clone().setY(L.player.pos.y + 1), dir: new THREE.Vector3(fx, 0.4, fz).normalize(), force: Math.min(10, c.speed * 0.8), cause: "car" });
      L.rag?.carry(c);
      L.iframes = Math.max(L.iframes, 0.6); c.speed *= 0.85; if (this.sfx.impact) this.sfx.impact("flesh", 0, 0);
    }
  }
  /* ---- police cars ---- */
  get sirens() { return this._sir || (this._sir = []); }
  uncop(c) { c.crew = 0; c.cop = false; c.swat = false; c.patrol = false; c.role = null; c.pursue = false; c.siren = false; c.deployed = false; c.target = null; c.chaseTarget = null; c.yieldT = 0; c.croute = null; c.roadCap = 0; c.investigateSpot = null; c.pullUp = c.urgent = false; c.lastSight = null; c.maneuver = null; c.stopT = 0; c.rank = 0; c.hb = null; c.roadT = c.shove = 0; }
  // a patrol car (or SWAT van) out of sight around `near`, sent after `target` ({x, z}); returns the car or null
  spawnCop(near, target, opt = {}) {
    const lo = opt.min ?? 70, hi = opt.max ?? 140;
    const c = this.cars.find((k) => !k.active && !k.taken && !k.wreck); if (!c) return null;
    // Collect lanes whose bounding box intersects the [lo, hi] spawn ring so we never waste 60 rolls on the far side of the island
    const cand = [];
    let candLen = 0;
    for (let i = 0; i < this.lanes.length; i++) {
      const m = this.lanes[i], half = m.L * 0.55 + hi;
      if (Math.abs(m.mid.x - near.x) <= half && Math.abs(m.mid.z - near.z) <= half) { cand.push(m); candLen += m.L; }
    }
    const pool = cand.length ? cand : this.lanes;
    const tot = cand.length ? candLen : this.total;
    // First response to a moving vehicle. Sample the incoming road behind
    // the last sighting, even when it spans several short junctions.
    const trail=opt.trail;
    const clear=p=>!this.cars.some(o=>o.active && Math.hypot(o.x-p.x,o.z-p.z)<10)
      && !this.V?.cars?.some(o=>!o.hidden && Math.hypot(o.x-p.x,o.z-p.z)<5);
    let tail=null, best=Infinity;
    if (trail) {
      const {x,z,vx,vz}=trail, speed=Math.hypot(vx,vz);
      const fx=vx/speed, fz=vz/speed;
      for (const l of pool) for (const gap of [36,48,28,60]) {
        const q=laneS(l,x-gap*fx,z-gap*fz);
        if (q.d>11) continue;
        const p=pointOn(l,q.s), d=Math.hypot(x-p.x,z-p.z);
        const align=p.dx*fx+p.dz*fz;
        const score=q.d+Math.abs(d-36)*.32+12*(1-align);
        if (d<27 || d>64 || align<.72 || score>=best || !clear(p)) continue;
        p.y=this.world.heightAt(p.x,p.z);
        if (opt.ok && !opt.ok(p)) continue;
        _cA.set(p.x,p.y+1.3,p.z);
        _cB.set(x,this.world.heightAt(x,z)+1,z);
        const grid=this.world.grid;
        if ((grid.hitInto ? grid.hitInto(_cA,_cB,true,_hitTmp) : grid.hit(_cA,_cB,true)).t<1) continue;
        best=score;
        tail={l,s:q.s,p,speed:Math.min(opt.swat?19:26,Math.max(8,speed+2))};
      }
    }
    for (let tries=0;tries<60;tries++) {
      let l,s,p;
      if (tail) ({l,s,p}=tail);
      else {
        let r=this.R()*tot;
        l=pool[0];
        for (const m of pool) { r-=m.L; if (r<=0) { l=m; break; } }
        s=this.R()*l.L; p=pointOn(l,s);
        const d=Math.hypot(p.x-near.x,p.z-near.z);
        if (d<lo || d>hi || (opt.ok && (tries<42 || d<90) && !opt.ok(p)) || !clear(p)) continue;
        if (trail && Math.hypot(p.x-trail.x,p.z-trail.z)<30) continue;
        if ((trail || opt.toward) && tries<35 && (near.x-p.x)*p.dx+(near.z-p.z)*p.dz<.35*d) continue;   // already driving this way
      }
      const model = opt.swat && MODEL.swat ? MODEL.swat : MODEL.cruiser;
      this.fresh(c, model);
      Object.assign(c, { active: true, ai: true, w: l, next: null, s, x: p.x, z: p.z, y: this.world.heightAt(p.x, p.z), a: Math.atan2(p.dx, p.dz), speed: tail?.speed ?? (opt.patrol ? 5 : 8), steer: 0,
        wait: 0, still: 0, honk: 0, stun: 0, panic: 0, health: opt.swat ? 210 : 115, wreck: false, go: false, bend: 0, lift: 0, taken: false });
      c.vx=p.dx*c.speed; c.vz=p.dz*c.speed; c.om=0;
      this.driver(c); c.v0 = opt.patrol ? 0.92 : (opt.swat ? 1.12 : 1.24); c.patience = 0.55;
      Object.assign(c, { cop: true, swat: !!opt.swat, patrol: !!opt.patrol, role: opt.role || "lead", pursue: !opt.patrol, siren: !opt.patrol, deployed: false, target, mode: "road", ramSide: 0, regroup: 0, losT: 0, slow: 0, chaseTarget: null, roadCap: 0, stopT: 0, investigateSpot: null, lastSight: null, maneuver: null, rank: 0, hb: null, occ: { own: true } });
      this.place(c);
      return c;
    }
    return null;
  }
  // back onto the nearest lane (after cutting across to you)
  snapCop(c) {
    let best = null, bd = Infinity; const fx = Math.sin(c.a), fz = Math.cos(c.a);
    for (const l of this.lanes) {
      const q=laneS(l,c.x,c.z);
      if (q.d>bd+2) continue;
      const p=pointOn(l,q.s), score=q.d-2*(p.dx*fx+p.dz*fz);
      if (score<bd) { bd=score; best={l,s:q.s}; }
    }
    if (best) { this.uncommit(c); c.w = best.l; c.s = best.s; c.next = null; c.arrT = null; c.off = c.offT = 0; }
  }
  /* a cop's route to you (A* over the lanes, nav.js), budgeted via PathBudget so multi-unit replans never spike frames.
     Flankers aim further ahead of where you're driving and penalize streets other units are on to cut you off. */
  _computeCopRoute(c, tx, tz, driving) {
    if (!c.active || !c.cop || !c.pursue || !c.w || !this.nav) return null;
    if (driving && !c.target) {
      const dist = Math.hypot(tx - c.x, tz - c.z);
      const lead = c.role === "flank" ? Math.min(5.5, 2.4 + dist / 42) : c.role === "box" ? Math.min(3.5, 1.4 + dist / 55) : Math.min(2.4, 0.7 + dist / 65);
      tx += (driving.vx ?? Math.sin(driving.a) * driving.speed) * lead;
      tz += (driving.vz ?? Math.cos(driving.a) * driving.speed) * lead;
    }
    const from = c.w.turn ? c.w.lane : c.w, near = this.nav.nearest(tx, tz); if (!from || !near) return null;
    const used = _usedLanes; used.clear();
    for (let i = 0; i < this.cars.length; i++) {
      const o = this.cars[i];
      if (o === c || !o.active || !o.cop || !o.pursue || !o.croute) continue;
      const lim = Math.max(0, o.croute.length - 2);
      for (let k = 0; k < lim; k++) { const l = o.croute[k]; used.set(l, (used.get(l) || 0) + 1); }
    }
    const spread = c.role === "flank" ? 8 : c.role === "box" ? 6 : 4;
    const opt = { turn: 0.45, bias: (l) => (used.get(l) || 0) * spread + ((l.nid * 7 + c.i * 13) % 5) * 0.35 };
    let r = null, best = Infinity;
    for (let i = 0; i < this.lanes.length; i++) {
      const goal = this.lanes[i];
      if (goal.e !== near.e) continue;
      if (goal === from) {
        // Only treat staying on the current lane as optimal if the target is actually AHEAD of us on this lane!
        const proj = laneS(from, tx, tz);
        if (proj.s >= c.s - 4) {
          const t = Math.max(0, proj.s - c.s) / Math.max(1, from.cruise);
          if (t < best) { best = t; r = [from]; }
        }
        continue;
      }
      const q = this.nav.route(from, goal, opt); if (!q) continue;
      let t = 0; for (let k = 1; k < q.length - 1; k++) t += q[k].time + 2;
      if (q.length > 1) t += laneS(goal, tx, tz).s / Math.max(1, goal.cruise);   // into the last lane only as far as you
      if (t < best) { best = t; r = q; }
    }
    return { r, from };
  }
  planCop(c, tx, tz, driving) {
    const base = this.copPlanInterval || 0.9;
    c.planT = base + this.R() * (base * 0.4);
    const dist = Math.hypot(tx - c.x, tz - c.z);
    const pri = (c.target ? 6 : 12) + Math.max(0, 120 - dist) * 0.04;
    const apply = (res) => {
      if (!res || !c.active || !c.cop || !c.pursue) return;
      const { r, from } = res;
      c.croute = r;
      if (r && c.w && !c.w.turn && c.w === from && c.w.L - c.s > 8) {
        const idx = r.indexOf(from);
        const m = idx >= 0 ? r[idx + 1] : null;
        if (m && c.w.out.includes(m) && (!c.next || c.next.lane !== m)) c.next = this.mv(c.w, m);
      }
    };
    if (this.nav && this.nav.requestTask) {
      this.nav.requestTask("cop:" + c.i, pri, () => this._computeCopRoute(c, tx, tz, driving), apply);
    } else {
      apply(this._computeCopRoute(c, tx, tz, driving));
    }
  }
  // no plan: whichever way out of the junction ends up nearest (x, z)
  towards(c, x, z) {
    let best = null, bd = Infinity;
    for (const m of c.w.out) { const e = m.pts[m.pts.length - 1], d = Math.hypot(e.x - x, e.z - z); if (d < bd) { bd = d; best = m; } }
    return best;
  }
  /* a car in pursuit, local suspicious investigation, or LKP grid search.
     - Never passes/overtakes the player: begins braking on road approach, switches early to direct intercept
       with exact kinematic stopping distance, fans out laterally, and parks at a slight tactical angle.
     - Vehicle chases use Lead (PIT), Flank (cut-off), and Box (lane pin) roles scaled by DIFFS.pitAggro. */
  pursue(c, dt, P, vehicles) {
    const W = this.world, fx = Math.sin(c.a), fz = Math.cos(c.a);
    c.maneuver = null;
    if (c.regroup>0) c.regroup-=dt;
    if (c.stun > 0) { c.stun -= dt; c.speed *= 1 - Math.min(1, dt * 3.5); c.brake = true; this.move(c, dt, 0); return; }
    if (c.rev > 0) { this.reverse(c,dt,true); return; }
    if (c.hb) { this.handbrake(c,dt,vehicles); return; }

    // Local reaction when THIS cruiser just spotted a suspicious suspect (? or !) before dispatch broadcasts
    if (c.investigateSpot && !c.investigateSpot.moving) {
      const sp = c.investigateSpot, ix = sp.x, iz = sp.z, id = Math.hypot(ix - c.x, iz - c.z);
      c.mode = "direct"; c.ac = 0; c.roadCap = 0;
      const ax = ix - c.x, az = iz - c.z, alpha = Math.atan2(ax * fz - az * fx, ax * fx + az * fz);
      const st = Math.max(-0.68, Math.min(0.68, Math.atan(2 * WB * Math.sin(alpha) / Math.max(3, id))));

      let want = id < 9 ? 0 : Math.min(11, Math.sqrt(2 * 10 * Math.max(0, id - 8)));
      if (Math.abs(alpha) > 0.9) want = Math.min(want, 4.5);
      want = Math.min(want,Math.sqrt(10*Math.max(0,maneuverGap(c,this.obs,false,st)-1)));
      pursuitControl(c,want,st,dt,vehicles?.env?.wetness);
      this.move(c, dt, c.steer);
      return;
    }

    const memory=c.investigateSpot || c.chaseTarget;
    const searching = !memory && !!c.target;
    const T = memory || c.target || P;
    const driving = memory ? (memory.moving && memory) : !searching && vehicles?.car;
    const tx0 = driving ? driving.x : T.x, tz0 = driving ? driving.z : T.z;
    const ty0 = driving ? (driving.y || 0) + 1.05 : (T.y !== undefined ? T.y : W.heightAt(tx0, tz0)) + 1.25;
    const d = Math.hypot(tx0 - c.x, tz0 - c.z);

    // while searching (player unseen), stay strictly on the road network sweeping LKP search cells at alert patrol speed
    if (searching) {
      if (T.trail && spinRound(this,c,tx0,tz0,d)) return;
      c.roadCap = T.trail ? 0 : c.pullUp ? 0.6 : c.patrol ? 13 : c.urgent && d > 42 ? 24 : 15;   // pullUp: stopping here to go round on foot. urgent: first to the scene
      if (c.mode !== "road") { c.mode = "road"; this.snapCop(c); }
      if ((c.planT = (c.planT || 0) - dt) <= 0) this.planCop(c, tx0, tz0, null);
      if (!c.w.turn && !c.next) c.next = this.chooseNext(c, this.nextLane(c) || this.towards(c, tx0, tz0));
      this.drive(c, dt, true);
      return;
    }

    // Visual LOS check (glass=true so parked car windows don't blind pursuing cruisers!)
    if ((c.losT = (c.losT || 0) - dt) <= 0) {
      c.losT = this.perfTier >= 2 ? 0.25 : 0.16;
      _cA.set(c.x, (c.y || 0) + 1.2, c.z);
      _cB.set(tx0, ty0, tz0);
      c.los = d < (driving ? 100 : 62) && (W.grid.hitInto ? W.grid.hitInto(_cA, _cB, true, _hitTmp).t : W.grid.hit(_cA, _cB, true).t) >= 1;
      if (c.los) {
        if (!c.lastSight) c.lastSight = { x: tx0, z: tz0, t: this.t };
        else { c.lastSight.x = tx0; c.lastSight.z = tz0; c.lastSight.t = this.t; }
      }
    }

    // Corner memory: stay in direct pursuit for up to 1.8s after losing sight around a corner
    const hasCornerMem = c.mode === "direct" && c.lastSight && (this.t - c.lastSight.t) < 1.8 && Math.hypot(c.lastSight.x - c.x, c.lastSight.z - c.z) > 4;
    const wantDirect = !(c.roadT > this.t) && ((c.los && d < (driving ? 78 : 52)) || hasCornerMem);

    if (!wantDirect) {
      // A* road network approach — decelerate smoothly when closing on an on-foot suspect so we NEVER fly past!
      c.roadCap = (!driving && d < 52) ? Math.max(8, Math.sqrt(2 * 11 * Math.max(0, d - 9))) : 0;
      if (c.mode !== "road") { c.mode = "road"; this.snapCop(c); }
      if ((c.planT = (c.planT || 0) - dt) <= 0) this.planCop(c, tx0, tz0, driving);
      if (!c.w.turn && !c.next) c.next = this.chooseNext(c, this.nextLane(c) || this.towards(c, tx0, tz0));
      this.drive(c, dt, true);
      if (c.los && d < 46 && !(c.roadT > this.t)) c.mode = "direct";
      return;
    }

    // ---- Direct tactical intercept ----
    c.mode = "direct"; c.ac = 0; c.roadCap = 0;
    if (driving && spinRound(this,c,tx0+(driving.vx || 0)*.6,tz0+(driving.vz || 0)*.6,d)) return;
    const aimX = c.los ? tx0 : c.lastSight.x;
    const aimZ = c.los ? tz0 : c.lastSight.z;
    const aimD = Math.hypot(aimX - c.x, aimZ - c.z);
    let tx = aimX, tz = aimZ, want = 18;
    const pitAggro = difficulty().pitAggro || 1.0;
    const maxV = c.flats ? 11 : (c.swat ? 29 : 37 + 5*pitAggro);

    if (memory?.moving || (driving && !c.los)) {
      // Close the gap through a handoff without ramming or dismounting
      // at an estimated position.
      c.stopT=0;
      want=Math.min(maxV,Math.max(9,aimD*.85+(memory?.speed || 0)));
    } else if (driving && c.los) {
      const vx = driving.vx ?? Math.sin(driving.a) * driving.speed;
      const vz = driving.vz ?? Math.cos(driving.a) * driving.speed;
      const sp = Math.hypot(vx, vz);
      const bx = Math.sin(driving.a), bz = Math.cos(driving.a);
      const rx = c.x - driving.x, rz = c.z - driving.z;
      const along = rx * bx + rz * bz;           // >0 ahead of player car, <0 behind
      const lat = rx * bz - rz * bx;             // signed lateral offset
      const side = Math.sign(lat) || ((c.i % 2) ? 1 : -1);
      const lead = Math.min(1.4, aimD / Math.max(9, c.speed + 2));
      tx = tx0 + vx * lead; tz = tz0 + vz * lead;

      if (sp < 3.5 && aimD < 15) {
        // Suspect car is slow or stopped: pull right in at an angle to pin them and deploy officers!
        const pinSide = (c.i % 2 === 0 ? 1 : -1);
        tx = driving.x + bx * 2.4 + bz * pinSide * 2.6;
        tz = driving.z + bz * 2.4 - bx * pinSide * 2.6;
        const pinD = Math.hypot(tx - c.x, tz - c.z);
        want = pinD < 3.5 ? 0 : Math.min(14, Math.sqrt(2 * 13 * Math.max(0, pinD - 2.5)));
        c.stopT = (c.stopT || 0) + dt;
        // the first crew gets out; the others stay at the wheel for a while in case you pull away
        const stay = c.rank ? 2 + Math.min(3, c.rank) : 0.4;
        if (c.stopT > 1.05 + stay && (c.speed < 2.4 || c.stopT > 1.8 + stay)) { want = 0; c.deployed = true; }
      } else {
        c.stopT = Math.max(0, (c.stopT || 0) - dt * 2);
        // Line up while there is still room to steer. At the bumper a
        // short pure-pursuit lookahead used to demand a full-lock turn,
        // so the grip controller braked through the intended hit.
        const aligned=fx*bx+fz*bz>.72;
        const behind=along<-.4 && along>-27 && Math.abs(lat)<4.6;
        if (c.regroup>0 && behind) {
          want=Math.max(4,sp-3);
          c.ramSide=0;
        } else if (sp>5 && c.rank>=(c.role==="tail" ? 1 : 2) && aligned && along<-.4 && along>-60 && Math.abs(lat)<9) {
          // Second line: hold a place behind, off to one side, ready to take over the moment the first car is out of it.
          const place=9+(c.rank-1)*7.5, off=(c.rank%2 ? 1 : -1)*1.5, reach=Math.max(8,c.speed*.55);
          tx=c.x+bx*reach+bz*(off-lat)*.6;
          tz=c.z+bz*reach-bx*(off-lat)*.6;
          want=Math.min(maxV,Math.max(3,sp+Math.max(-7,Math.min(14,(-along-place)*.7))));
          c.ramSide=0;
        } else if (sp>4 && aligned && behind && c.role!=="box") {
          if (!c.ramSide) c.ramSide=Math.abs(lat)>.45 ? Math.sign(lat) : (c.i%2 ? 1 : -1);
          const quarter=Math.min(1.22,(driving.S?.hw || .95)*1.18);
          const shoulder=c.ramSide*quarter;
          const approach=Math.max(6,c.speed*.48);
          const offset=along>-7 ? shoulder*.45 : shoulder;
          tx=c.x+bx*approach+bz*(offset-lat);
          tz=c.z+bz*approach-bx*(offset-lat);
          // Limit *relative* speed. The normal impulse at the bumper
          // supplies the shove and yaw, even against a heavy truck.
          const strike=4.8+2.4*pitAggro;
          want=Math.min(maxV,sp+Math.sqrt(strike*strike+10*Math.max(0,-along-6)));
          c.maneuver="pit";
        } else if (c.role === "box" && sp > 5 && aimD < 22 + pitAggro * 6) {
          // Box-in unit: pull beside/ahead of player's nose to cut off their lane
          tx = driving.x + bx * (3.5 + pitAggro * 0.4) + bz * side * (2.8 - pitAggro * 0.25);
          tz = driving.z + bz * (3.5 + pitAggro * 0.4) - bx * side * (2.8 - pitAggro * 0.25);
          want = Math.min(maxV, sp + 4.2 + pitAggro * 1.4);
          c.maneuver = "box";
        } else if (c.role === "flank" && sp > 7 && aimD > 16) {
          // Flank intercept: aim further down player's velocity vector
          tx = driving.x + vx * Math.min(2.4, aimD / 14);
          tz = driving.z + vz * Math.min(2.4, aimD / 14);
          want = Math.min(maxV, Math.max(sp + 4.5 + pitAggro * 0.8, 14 + aimD * 0.8));
        } else {
          c.ramSide=0;
          want = Math.min(maxV, Math.max(sp + 7, 11 + aimD * 0.85));
        }
      }
    } else {
      // On-foot suspect (or corner memory point): fan out laterally, brake cleanly using exact kinematic stopping curve, stop at tactical cover angle!
      const stopAt = c.swat ? 10.5 : 7.5;
      const fanIdx = ((c.i || 0) % 3) - 1; // -1, 0, +1
      const toX = aimX - c.x, toZ = aimZ - c.z, toL = Math.hypot(toX, toZ) || 1;
      // Lateral fan offset so 2-3 cruisers form a crescent around the player instead of colliding nose-to-tail
      const px = -toZ / toL, pz = toX / toL;
      const fanDist = fanIdx * 3.2;
      tx = aimX - (toX / toL) * (stopAt * 0.72) + px * fanDist;
      tz = aimZ - (toZ / toL) * (stopAt * 0.72) + pz * fanDist;
      // Slight GTA-style angled stop once close so doors shield officers
      if (aimD < stopAt + 6 && aimD > stopAt - 2) {
        const angSide = fanIdx >= 0 ? 1 : -1;
        tx += px * angSide * 2.2;
        tz += pz * angSide * 2.2;
      }
      const rem = Math.max(0, aimD - stopAt);
      const vStop = Math.sqrt(2 * 13.5 * rem);
      want = aimD <= stopAt ? 0 : Math.min(c.swat ? 19 : 24, vStop + 0.5);
      if (c.los && aimD < stopAt + 6) c.stopT = (c.stopT || 0) + dt;
      else c.stopT = Math.max(0, (c.stopT || 0) - dt);
      if (!memory && c.los && aimD < stopAt + 5.5 && (c.speed < 2.2 || c.stopT > 0.75)) {
        want = 0; c.deployed = true;
      }
    }

    // Forward + whisker obstacle avoidance in direct mode (zero-alloc hitInto)
    const look = Math.max(4.5, c.speed * 0.65);
    _cA.set(c.x, (c.y || 0) + 0.9, c.z);
    _cB.set(c.x + fx * look, (c.y || 0) + 0.9, c.z + fz * look);
    const hitT = W.grid.hitInto ? W.grid.hitInto(_cA, _cB, false, _hitTmp).t : W.grid.hit(_cA, _cB, false).t;
    let steerBias = 0;
    if (hitT < 1) {
      want = Math.min(want, Math.max(2.5, hitT * look * 1.4));
      // Probe left & right whiskers to steer smoothly around the obstacle
      const la = c.a + 0.55, ra = c.a - 0.55;
      _cC.set(c.x + Math.sin(la) * look, (c.y || 0) + 0.9, c.z + Math.cos(la) * look);
      const tL = W.grid.hitInto ? W.grid.hitInto(_cA, _cC, false, _hitTmp).t : W.grid.hit(_cA, _cC, false).t;
      _cC.set(c.x + Math.sin(ra) * look, (c.y || 0) + 0.9, c.z + Math.cos(ra) * look);
      const tR = W.grid.hitInto ? W.grid.hitInto(_cA, _cC, false, _hitTmp).t : W.grid.hit(_cA, _cC, false).t;
      steerBias = tL >= tR ? 0.5 : -0.5;
    }

    // Steer for target + obstacle avoidance
    const ax = tx - c.x, az = tz - c.z;
    const alpha = Math.atan2(ax * fz - az * fx, ax * fx + az * fz);
    const Ld2 = Math.max(3, Math.hypot(ax, az));
    let st = Math.max(-0.68, Math.min(0.68, Math.atan(2 * WB * Math.sin(alpha) / Ld2) + steerBias));


    // Match a slower vehicle before reaching its bumper. The previous
    // fixed 11 m cutoff was shorter than one second at pursuit speed.
    let blockedFront = false, wb = Infinity, bA = 0, bSide = 0, bW = 0, bCar = null;
    const brake = (c.swat ? 6 : 7.5) * (1-.22*(vehicles?.env?.wetness || 0)) * (c.flats ? .55 : 1);
    const horizon = Math.min(64, 9 + c.speed*.4 + c.speed*c.speed/(2*brake));
    for (const o of this.obs) {
      if (o.key === c || o.player || Math.abs((o.y ?? o.car?.y)-c.y)>2.3) continue;
      const dx = o.x-c.x, dz = o.z-c.z, ahead = dx*fx+dz*fz;
      if (ahead <= 0 || ahead > horizon) continue;
      const side = -dx*fz + dz*fx;
      if (o.foot) {
        const gap=crossingGap(o,ahead,side,fx,fz,c.speed,c.S?.hw ?? 1,c.S?.hl ?? 2.2);
        want=Math.min(want,Math.sqrt(2*brake*Math.max(0,gap-1.6)));
        continue;
      }
      if (Math.abs(side)>5) continue;
      const rel = o.a-c.a, alignment = Math.cos(rel);
      const width = o.hw + Math.abs(Math.sin(rel))*o.hl;
      if (Math.abs(side) > width + (c.S?.hw ?? 1) + .18) continue;
      const gap = ahead - (c.S?.hl ?? 2.2) - o.hl - 1.1;
      const leadSpeed = Math.max(0,o.v*alignment);
      const cap = Math.sqrt(leadSpeed*leadSpeed + 2*brake*Math.max(0,gap));
      if (cap < wb) { wb = cap; bA = ahead; bSide = side; bW = width; bCar = o.car; }
      if (gap < 1) blockedFront = true;
    }
    // Somebody's in the way: go round them, on whichever side has room, instead of sitting behind them.
    if (wb < want) {
      want = wb;
      if (driving && bA + 4 < aimD && bA < 34) {
        const hw = c.S?.hw ?? 1, room = bW + hw + .55, first = bSide > 0 ? bSide - room : bSide + room, second = bSide > 0 ? bSide + room : bSide - room;
        const reach = Math.max(6, bA);
        for (const lat of [first, second]) {
          if (Math.abs(lat) > 6.5 || !gapBeside(this.obs, c, lat, bA + 5, fx, fz)) continue;
          _cA.set(c.x, (c.y || 0) + 0.9, c.z);
          _cB.set(c.x + fx * reach - fz * lat, (c.y || 0) + 0.9, c.z + fz * reach + fx * lat);
          if ((W.grid.hitInto ? W.grid.hitInto(_cA, _cB, false, _hitTmp) : W.grid.hit(_cA, _cB, false)).t < 1) continue;
          st = Math.max(-0.6, Math.min(0.6, Math.atan(2 * WB * Math.sin(Math.atan2(-lat, reach)) / Math.hypot(reach, lat))));
          want = Math.max(want, Math.min(12, 5 + bA * .45)); blockedFront = false; bCar = null;
          break;
        }
        // hemmed in by stopped traffic: lean on them until they move
        if (bCar?.ai && !bCar.cop && Math.abs(bCar.speed) < 1.5) { want = Math.max(want, 4.5); blockedFront = false; }
      }
    }
    if (Math.abs(alpha) > 1.05) want = Math.min(want, 6.5);   // sharp turn: slow cleanly
    if (c.flats) want = Math.min(want, 11);

    // Quick J-turn reverse when suspect is behind us and close
    if (Math.abs(alpha) > 2.05 && aimD < 28 && c.speed < 4.5 && !c.deployed) {
      c.rev = 0.72; c.revSteer = alpha > 0 ? -0.62 : 0.62; c.still = 0; return;
    }

    pursuitControl(c,want,st,dt,vehicles?.env?.wetness);
    c.still = (c.speed < 0.6 && (want > 1 || blockedFront)) ? (c.still || 0) + dt : 0;

    // If blocked/stuck close to an on-foot suspect, bail out and pursue on foot instead of endless reversing!
    if (!memory && !driving && c.los && aimD < 22 && c.still > 0.9) {
      c.speed = 0; c.deployed = true; return;
    }
    if (c.still > 1.35) { if (driving && aimD > 25) c.roadT = this.t + 3.5; c.rev = 0.95; c.revSteer = alpha > 0 ? -0.6 : 0.6; c.still = 0; }
    this.move(c, dt, c.steer);
  }
  handbrake(c,dt,vehicles) {
    const h=c.hb, fx=Math.sin(c.a), fz=Math.cos(c.a), ax=h.x-c.x, az=h.z-c.z;
    const alpha=Math.atan2(ax*fz-az*fx,ax*fx+az*fz);
    h.t+=dt;
    if (h.t>1.7 || Math.abs(alpha)<.4) { c.hb=null; c.still=0; if (h.mode==="road") c.planT=0; return; }
    c.speed=Math.max(4.5,c.speed-13*dt);
    c.a+=h.d*Math.min(2.7,h.t*12)*dt;      // the tail comes round
    c.brake=true; c.ind=0;
    this.move(c,dt,h.d*.3);
    const fx3=this.V?.fx;
    if (fx3 && this.perfTier<2 && Math.random()<dt*14) {
      const k=Math.random()<.5 ? -1 : 1, hl=c.S?.hl ?? 2.2, hw=c.S?.hw ?? .95;
      fx3.puff(_cA.set(c.x-fx*hl*.65+fz*hw*k,(c.y || 0)+.2,c.z-fz*hl*.65-fx*hw*k),_cB.set(0,.6,0),1.2,1.6,0xb8b4ac,.28);
    }
  }
  // is the other side of the road clear far enough ahead to pull out and pass? (measured along the road, so bends count)
  clear(c, across, H = c.H, far = 60) {
    const check = (x, z) => {
      if (Math.abs(x - c.x) > 70 || Math.abs(z - c.z) > 70) return true;
      const q = hProj(H, x, z); if (q.u < -8 || q.u > far) return true;
      return q.u > H.len ? Math.abs(q.lat - across) > 6 : Math.abs(q.lat - across) > 2.6;   // past what we can see down the road: give it room
    };
    for (const o of this.obs) {
      if (o.key === c || Math.abs(o.y-c.y)>2.3) continue;
      if (!check(o.x, o.z)) return false;
      if (o.foot && !check(o.x+o.vx*1.4,o.z+o.vz*1.4)) return false;
    }
    return true;
  }
  // which way the next street turns (-1 left, 1 right, 0 straight on)
  turnSign(c) {
    const w = c.w.turn ? c.w : (c.next && c.w.L - c.s < 30 ? c.next : null); if (!w || !w.turn) return 0;
    const a = w.pts[0], b = w.pts[1], y = w.pts[w.pts.length - 2], z = w.pts[w.pts.length - 1];
    const h0 = Math.atan2(b.x - a.x, b.z - a.z), h1 = Math.atan2(z.x - y.x, z.z - y.z), d = Math.atan2(Math.sin(h1 - h0), Math.cos(h1 - h0));
    return Math.abs(d) < 0.35 ? 0 : d > 0 ? -1 : 1;
  }
  lights(dt) {
    if (!this.signals.length || (this.st = (this.st || 0) + dt) < 0.2) return;
    this.st = 0; const props = this.world.props, m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), zero = new THREE.Vector3(0, 0, 0), pos = new THREE.Vector3();
    this.signals.forEach((sg, i) => {
      const left = this.greenLeft(sg.node, sg.end), isRed = left <= 0, isAmb = left > 0 && left < AMBER, isGrn = left >= AMBER;
      q.setFromAxisAngle(UP, sg.a); pos.set(sg.x, sg.y || 0, sg.z);   // the housing stands on the terrain: so do its lit lenses
      m.compose(pos, q, isRed ? one : zero); props.redMesh.setMatrixAt(i, m);
      if (props.amberMesh) { m.compose(pos, q, isAmb ? one : zero); props.amberMesh.setMatrixAt(i, m); }
      m.compose(pos, q, isGrn ? one : zero); props.greenMesh.setMatrixAt(i, m);
    });
    props.redMesh.instanceMatrix.needsUpdate = props.greenMesh.instanceMatrix.needsUpdate = true;
    if (props.amberMesh) props.amberMesh.instanceMatrix.needsUpdate = true;
  }
  // you on foot: don't walk through cars (any car that isn't solid on the grid)
  push(p, r) { if (this.V) this.V.pushOut(p, r); }
  // the player takes a car: it stops being traffic
  take(c) { c.ai = false; c.taken = true; }
}
