/* From what a body is doing (where the hips are, how the back bends, where each foot stands, what the arms do) to bone
   rotations. Animations are written in those terms, never as raw bone angles, so a planted foot is planted by construction.

   Space: metres, the character faces +z, its left is +x. Angles in degrees. Everything is relative to standing straight. */
import { readFileSync } from "node:fs";
export const RIG = JSON.parse(readFileSync(new URL("rig.json", import.meta.url)));
export const IX = Object.fromEntries(RIG.map((b, i) => [b.name, i]));
const D = Math.PI / 180;
export const V = { add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len: (a) => Math.hypot(a[0], a[1], a[2]), unit: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; } };
export const Q = {   // x y z w
  axis: (x, y, z, deg) => { const h = deg * D / 2, s = Math.sin(h); return [x * s, y * s, z * s, Math.cos(h)]; },
  mul: (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]],
  inv: (a) => [-a[0], -a[1], -a[2], a[3]],
  rot: (q, v) => { const t = V.mul(V.cross(q, v), 2); return V.add(V.add(v, V.mul(t, q[3])), V.cross(q, t)); },
  cols: (x, y, z) => { const m = [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]], t = m[0] + m[4] + m[8]; let s;
    if (t > 0) { s = Math.sqrt(t + 1) * 2; return [(m[7] - m[5]) / s, (m[2] - m[6]) / s, (m[3] - m[1]) / s, s / 4]; }
    if (m[0] > m[4] && m[0] > m[8]) { s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2; return [s / 4, (m[1] + m[3]) / s, (m[2] + m[6]) / s, (m[7] - m[5]) / s]; }
    if (m[4] > m[8]) { s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2; return [(m[1] + m[3]) / s, s / 4, (m[5] + m[7]) / s, (m[2] - m[6]) / s]; }
    s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2; return [(m[2] + m[6]) / s, (m[5] + m[7]) / s, s / 4, (m[3] - m[1]) / s]; },
  slerp: (a, b, t) => { let c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], s = 1; if (c < 0) { c = -c; s = -1; } const k = c > 0.9995 ? [1 - t, t] : (() => { const o = Math.acos(c), d = Math.sin(o); return [Math.sin((1 - t) * o) / d, Math.sin(t * o) / d]; })(); const r = a.map((x, i) => x * k[0] + b[i] * s * k[1]), l = Math.hypot(...r); return r.map((x) => x / l); },
  angle: (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) / D
};
const X = (d) => Q.axis(1, 0, 0, d), Y = (d) => Q.axis(0, 1, 0, d), Z = (d) => Q.axis(0, 0, 1, d), chain = (...q) => q.reduce(Q.mul);
const REST = RIG.map((b) => Q.cols([b.rest[0], b.rest[3], b.rest[6]], [b.rest[1], b.rest[4], b.rest[7]], [b.rest[2], b.rest[5], b.rest[8]]));
const seg = (a, b) => V.len(V.sub(RIG[IX[a]].at, RIG[IX[b]].at));
export const DIM = { thigh: seg("upperleg01_L", "lowerleg01_L"), shin: seg("lowerleg01_L", "foot_L"), upper: seg("upperarm01_L", "lowerarm01_L"), fore: seg("lowerarm01_L", "wrist_L"), ankle: RIG[IX.foot_L].at[1], hip: RIG[0].at[1],
  hipX: RIG[IX.upperleg01_L].at[0], ball: V.sub(RIG[IX["toe1-1_L"]].at, RIG[IX.foot_L].at), heel: -0.055, footZ: RIG[IX.foot_L].at[2] };
DIM.leg = DIM.thigh + DIM.shin; DIM.ball[0] = 0;

/* hands: how far each joint closes, [knuckle, middle, tip] for the four fingers (first to little) and the thumb */
export const HANDS = {
  flat: { f: [[2, 4, 2], [2, 4, 2], [2, 4, 2], [2, 4, 2]], t: [0, 4, 4] },
  relaxed: { f: [[12, 20, 10], [17, 26, 13], [21, 30, 15], [25, 33, 16]], t: [13, 16, 16] },
  loose: { f: [[24, 38, 20], [30, 44, 23], [35, 48, 25], [39, 50, 25]], t: [12, 18, 20] },
  runner: { f: [[38, 58, 30], [44, 66, 34], [48, 70, 36], [50, 72, 36]], t: [18, 26, 26] },
  blade: { f: [[6, 9, 5], [8, 10, 6], [10, 12, 7], [13, 15, 8]], t: [10, 16, 12] },
  fist: { f: [[78, 98, 62], [82, 100, 64], [84, 100, 64], [86, 98, 62]], t: [34, 40, 46] },
  point: { f: [[4, 6, 4], [64, 88, 50], [72, 92, 54], [76, 92, 54]], t: [26, 34, 34] },
  open: { f: [[-4, 8, 5], [0, 11, 6], [3, 14, 7], [7, 17, 8]], t: [-8, 2, 6] },
  brace: { f: [[-14, 6, 4], [-14, 7, 4], [-14, 8, 4], [-14, 10, 5]], t: [-14, -2, 2] }
};
const mixHand = (a, b, k) => ({ f: a.f.map((r, i) => r.map((x, j) => x + (b.f[i][j] - x) * k)), t: a.t.map((x, i) => x + (b.t[i] - x) * k) });
export const hand = (h) => (h && h.f0 !== undefined ? { f: [0, 1, 2, 3].map((f) => [0, 1, 2].map((k) => h["f" + (f * 3 + k)])), t: [0, 1, 2].map((k) => h["f" + (12 + k)]) } : Array.isArray(h) ? mixHand(HANDS[h[0]], HANDS[h[1]], h[2]) : typeof h === "string" ? HANDS[h] : h || HANDS.relaxed);

const FOREARM = 27;   // the turn the forearm was sculpted with; the elbow end keeps it, only the wrist end turns over
export const REACH = { over: 0 };   // how far past its length a limb was asked to go (the baker reports it)
function bend(a, b, l1, l2, pole) {   // where the middle joint goes, and how short the reach fell
  let d = V.sub(b, a), L = V.len(d); const max = (l1 + l2) * 0.9994; if (L > max) { REACH.over = Math.max(REACH.over, L - max); d = V.mul(d, max / L); L = max; b = V.add(a, d); }
  const u = V.unit(d), c = Math.min(1, Math.max(-1, (l1 * l1 + L * L - l2 * l2) / (2 * l1 * L))), k = V.unit(V.sub(pole, V.mul(u, V.dot(pole, u)))); return { mid: V.add(a, V.add(V.mul(u, l1 * c), V.mul(k, l1 * Math.sqrt(1 - c * c)))), end: b };
}

/* where an ankle is for a foot standing at (x, z), turned out, tipped by pitch (+ up on the ball, - on the heel), lifted */
export const toeTip = (pitch) => Math.max(0, pitch - 36) * 0.62;   // late in a push the toes come up too, and the last touch is their tip
export function ankle(f) {
  const y = Y(f.yaw || 0), p = X(f.pitch || 0), b = DIM.ball, h = DIM.ankle; let o;
  if ((f.pitch || 0) >= 0) { const t = [0, -(h + b[1]), 0.062], tp = X(toeTip(f.pitch || 0)), ball = V.sub(V.add([0, h + b[1], b[2]], t), Q.rot(tp, t)); o = V.sub(ball, Q.rot(p, [0, b[1], b[2]])); } else { const c = [0, -h, DIM.heel]; o = V.sub([0, 0, DIM.heel], Q.rot(p, c)); }
  const w = Q.rot(y, o); return [f.x + w[0], w[1] + (f.lift || 0), f.z + w[2]];
}

/* s: { hips:{x,y,z,tilt,list,yaw}, spine:{flex,side,twist}, head:{pitch,yaw,roll}, footL/R:{x,z,yaw,pitch,lift,toe,knee}, armL/R:{...}, handL/R, shrugL/R }
   head is where the face points in the world, not relative to the chest: people hold their heads level.
   arms, either { flex, abd, rot, elbow } from hanging straight, or { hand:[x,y,z], elbowOut } reaching for a point in chest space; both take pron, bendW, devW */
export function solve(s) {
  const W = new Array(RIG.length), P = new Array(RIG.length), out = new Array(RIG.length), h = s.hips || {}, sp = s.spine || {}, hd = s.head || {};
  const put = (n, w) => { const i = IX[n]; W[i] = w; const b = RIG[i]; if (b.parent < 0) return; P[i] = V.add(P[b.parent], Q.rot(W[b.parent], b.offset)); };
  const hipRot = chain(Y(h.yaw || 0), Z(h.list || 0), X(h.tilt || 0)); W[0] = hipRot; P[0] = [h.x || 0, DIM.hip + (h.y || 0), (h.z || 0) + RIG[0].at[2]];
  // the back bends a little at every joint, more in the chest when it twists, more low down when it folds
  const part = [["spine04", 0.42, 0.34, 0.18], ["spine03", 0.33, 0.34, 0.37], ["spine02", 0.25, 0.32, 0.45]]; let w = hipRot;
  for (const [n, a, b, c] of part) { w = chain(w, Y((sp.twist || 0) * c), Z(-(sp.side || 0) * b), X((sp.flex || 0) * a)); put(n, w); }
  const chest = W[IX.spine02], face = chain(Y(hd.yaw || 0), X(hd.pitch || 0), Z(-(hd.roll || 0))), rel = Q.mul(Q.inv(chest), face); put("neck01", Q.mul(chest, Q.slerp([0, 0, 0, 1], rel, 0.45))); put("head", face);
  for (const side of ["L", "R"]) {
    const m = side === "L" ? 1 : -1, a = s["arm" + side] || {}, S = (n) => n + "_" + side; let u, n, el;
    const hang = (up) => -9 * (1 - Math.min(1, Math.max(0, up) / 50)) ** 1.5;   // shoulders drop when the arms do
    const shoulderW = (lift, fwd) => { put(S("clavicle"), chain(chest, Z(m * lift), Y(-m * fwd))); put(S("upperarm01"), [0, 0, 0, 1]); return P[IX[S("upperarm01")]]; };
    if (a.hand) {
      const o = V.add(P[IX.spine02], Q.rot(chest, [0, 0.12, 0])), frame0 = a.level ? Y(s.face || 0) : chest, target = V.add(o, Q.rot(frame0, a.hand)); let sh = shoulderW(0, 0); const d = Q.rot(Q.inv(chest), V.unit(V.sub(target, sh)));
      sh = shoulderW((a.shrug || 0) + hang(Math.asin(Math.max(-1, Math.min(1, d[1]))) / D + 62) + 16 * Math.max(0, d[1] + 0.35), (a.push || 0) + 14 * Math.max(-0.4, d[2] - 0.2) - 6 * Math.max(0, m * d[0])); const out = a.elbowOut ?? 25, pole = Q.rot(frame0, [m * Math.sin(out * D), -Math.cos(out * D), -0.45 - (a.elbowBack || 0)]), r = bend(sh, target, DIM.upper, DIM.fore, pole);
      u = V.unit(V.sub(r.mid, sh)); el = V.unit(V.sub(r.end, r.mid)); const c = V.cross(u, el); n = V.len(c) > 0.03 ? V.unit(c) : V.unit(V.cross(u, V.mul(pole, -1)));
    } else {
      const lift = (a.shrug || 0) + hang(Math.hypot(Math.max(0, (a.abd ?? 7) - 4), Math.max(0, a.flex || 0) * 0.8)) + 0.16 * Math.max(0, Math.max(a.abd || 0, a.flex || 0) - 25), r = chain(chest, X(-(a.flex || 0)), Z(m * (a.abd ?? 7)), Q.axis(0, -1, 0, m * (a.rot || 0))); shoulderW(lift, a.push ?? (a.flex || 0) * 0.12);
      u = Q.rot(r, [0, -1, 0]); n = Q.rot(r, [-1, 0, 0]); const e = a.elbow ?? 12; el = V.unit(V.add(V.mul(u, Math.cos(e * D)), V.mul(V.cross(n, u), Math.sin(e * D))));
    }
    // T-pose axes: x runs along the arm, y is square to the elbow's swing. With no turn the palm faces the thigh
    const frame = (dir) => { const x = V.mul(dir, m), y = V.mul(n, -m), z = V.unit(V.cross(x, y)); return Q.cols(x, V.unit(V.cross(z, x)), z); }, up = frame(u), fo = frame(el);
    put(S("upperarm01"), up); put(S("lowerarm01"), Q.mul(fo, X(FOREARM))); const pr = Q.axis(1, 0, 0, (a.pron || 0)), wr = chain(fo, pr, Z(-m * (a.bendW || 0)), Y(-m * (a.devW || 0))); put(S("wrist"), wr); put(S("metacarpal2"), wr);
    if (S("lowerarmroll") in IX) put(S("lowerarmroll"), Q.mul(fo, X(FOREARM + ((a.pron || 0) - FOREARM) * 0.5)));
    if (S("upperarmroll") in IX) { const cl = W[IX[S("clavicle")]], loc = Q.mul(Q.inv(cl), up), tw = Math.atan2(loc[0], loc[3]) * 2 / D; let t = ((tw + 540) % 360) - 180; put(S("upperarmroll"), Q.mul(up, Q.axis(1, 0, 0, -t * 0.5))); }
    const g = hand(s["hand" + side]);
    for (let f = 1; f <= 5; f++) for (let k = 1; k <= 3; k++) {
      const name = S(`finger${f}-${k}`), i = IX[name]; if (i === undefined) continue; const c = f === 1 ? g.t[k - 1] : g.f[f - 2][k - 1], par = W[RIG[i].parent];
      put(name, chain(par, REST[i], X(c)));
    }
    const ft = s["foot" + side] || { x: m * DIM.hipX, z: 0 }, yaw = Y(ft.yaw || 0); put(S("upperleg01"), [0, 0, 0, 1]); const hip = P[IX[S("upperleg01")]], an = ft.at || ankle(ft), kn = Q.rot(Y((ft.yaw || 0) * 0.75 + m * (ft.knee || 0)), [0, 0, 1]), r = bend(hip, an, DIM.thigh, DIM.shin, kn);
    const hinge = V.unit(V.cross(V.unit(V.sub(hip, an)), kn)), leg = (dir) => { const y = V.mul(dir, -1), z = V.unit(V.cross(hinge, y)); return Q.cols(V.cross(y, z), y, z); }, th = leg(V.unit(V.sub(r.mid, hip))); put(S("upperleg01"), th); put(S("lowerleg01"), leg(V.unit(V.sub(r.end, r.mid))));
    if (S("upperlegroll") in IX) { const loc = Q.mul(Q.inv(hipRot), th), t = Math.atan2(loc[1], loc[3]) * 2 / D; put(S("upperlegroll"), Q.mul(th, Y(-(((t + 540) % 360) - 180) * 0.5))); }
    const fw = Q.mul(yaw, chain(X(ft.pitch || 0), Z(ft.roll || 0))); put(S("foot"), fw); put(S("toe1-1"), Q.mul(yaw, X(ft.toe ?? ((ft.pitch || 0) > 0 ? (ft.lift ? (ft.pitch || 0) * Math.min(1, ft.lift * 12) + toeTip(ft.pitch) * (1 - Math.min(1, ft.lift * 12)) : toeTip(ft.pitch)) : ft.pitch || 0))));
  }
  for (let i = 0; i < RIG.length; i++) out[i] = RIG[i].parent < 0 ? W[i] : Q.mul(Q.inv(W[RIG[i].parent]), W[i]);
  return { q: out, root: [P[0][0], P[0][1], P[0][2]], at: P, world: W };
}
export { X as rx, Y as ry, Z as rz };
