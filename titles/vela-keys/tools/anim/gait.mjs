/* Walking and running. The legs follow how people's joints really move (see REFERENCE.md); the ground then has the last
   word: while a foot is down it travels backwards at exactly the speed of the walk, rolls from heel to ball, and nothing
   can make it slide. Phase 0 is the left foot landing, 0.5 the right. */
import { ankle, toeTip, DIM } from "./solve.mjs";
const R = Math.PI / 180, TAU = Math.PI * 2, cos = (p) => Math.cos(TAU * p), wrap = (p) => p - Math.floor(p), mix = (a, b, k) => a + (b - a) * k, ease = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
// a smooth loop through ten evenly spaced values
function loop(v) { const n = v.length, H = []; for (let k = 0; k <= 4; k++) { let a = 0, b = 0; v.forEach((x, i) => { a += x * Math.cos(TAU * k * i / n); b += x * Math.sin(TAU * k * i / n); }); H.push([a / n * (k ? 2 : 1), b / n * 2]); } return (p) => H.reduce((s, [a, b], k) => s + a * Math.cos(TAU * k * p) + b * Math.sin(TAU * k * p), 0); }
// a loop through [phase, value] points that never overshoots them
export function curve(pts, period = 1) {
  const n = pts.length, t = (i) => pts[((i % n) + n) % n][0] + Math.floor(i / n) * period, y = (i) => pts[((i % n) + n) % n][1], s = (i) => (y(i + 1) - y(i)) / (t(i + 1) - t(i)), m = (i) => { const a = s(i - 1), b = s(i); return a * b <= 0 ? 0 : 2 * a * b / (a + b); };
  return (p) => { p = ((p % period) + period) % period; if (p < pts[0][0]) p += period; let i = 0; while (i < n - 1 && pts[i + 1][0] <= p) i++; const h = t(i + 1) - t(i), u = (p - t(i)) / h, a = u * u * (3 - 2 * u), g = u * (1 - u) * (1 - u), k = u * u * (u - 1); return y(i) + (y(i + 1) - y(i)) * a + h * (m(i) * g + m(i + 1) * k); };
}
const RUN = {   // averages of 12 runners, every 10% of the cycle
  2.5: { hip: [31, 30, 22, 5, -4, 0, 11, 30, 41, 38], knee: [10, 34, 39, 22, 14, 40, 75, 90, 69, 28] }, 3.5: { hip: [36, 34, 21, 0, -8, -2, 12, 38, 51, 47], knee: [10, 36, 39, 19, 16, 53, 91, 104, 78, 32] }, 4.5: { hip: [40, 38, 21, -5, -11, -5, 14, 45, 58, 54], knee: [11, 38, 39, 15, 22, 64, 105, 115, 85, 36] } };
const WALK = { hip: [28, 25, 17, 6, -4, -10, -3, 15, 28, 31], knee: [4, 16, 14, 7, 5, 12, 36, 60, 50, 17] };
const scale = (c, h, k) => ({ hip: c.hip.map((x) => x * h), knee: c.knee.map((x) => x * k) });

export const GAITS = {
  stroll: { ahead: 0.04, speed: 0.8, cycle: 1.32, duty: 0.645, legs: scale(WALK, 0.82, 0.92), pitch: [[0, -13], [0.09, 0], [0.38, 0], [0.54, 19], [0.645, 50], [0.75, 40], [0.88, -2], [0.96, -14]], width: 0.056, turn: 8, y: 0.013, yAt: 0.31, x: 0.027, yaw: 3.5, list: 4, listAt: 0.18, lean: 0.5, tilt: 2, chest: 3.5,
    arm: { mid: 0, swing: 11, abd: 7, rot: 9, el: 13, elUp: 10, lag: 0.04 }, hand: "relaxed" },
  walk: { ahead: 0.04, speed: 1.35, cycle: 1.05, duty: 0.615, legs: WALK, pitch: [[0, -20], [0.07, 0], [0.32, 0], [0.5, 24], [0.615, 60], [0.72, 48], [0.86, -4], [0.95, -21]], width: 0.045, turn: 7, y: 0.021, yAt: 0.30, x: 0.021, yaw: 5, list: 4, listAt: 0.17, lean: 1.5, tilt: 2, chest: 5,
    arm: { mid: -3, swing: 20, abd: 7, rot: 8, el: 14, elUp: 17, lag: 0.03 }, hand: "relaxed" },
  brisk: { ahead: 0.04, speed: 1.9, cycle: 0.91, duty: 0.585, legs: scale(WALK, 1.18, 1.06), pitch: [[0, -25], [0.06, 0], [0.29, 0], [0.47, 28], [0.585, 65], [0.7, 52], [0.85, -6], [0.95, -26]], width: 0.036, turn: 6, y: 0.028, yAt: 0.29, x: 0.017, yaw: 8, list: 5, listAt: 0.16, lean: 3.5, tilt: 3, chest: 8,
    arm: { mid: -2, swing: 29, abd: 8, rot: 12, el: 24, elUp: 27, lag: 0.03 }, hand: "loose" },
  jog: { speed: 2.7, cycle: 0.73, duty: 0.37, legs: RUN[2.5], pitch: [[0, -9], [0.05, 0], [0.17, 0], [0.28, 24], [0.37, 54], [0.54, 76], [0.72, 62], [0.88, 8], [0.96, -9]], width: 0.032, turn: 6, y: -0.040, yAt: 0.18, x: 0.010, yaw: 6, list: 5, listAt: 0.13, lean: 6, tilt: 4, chest: 11,
    arm: { mid: -6, swing: 25, abd: 13, rot: 26, el: 84, elUp: 12, lag: 0.02 }, hand: "runner" },
  run: { speed: 4.6, cycle: 0.68, duty: 0.305, legs: RUN[4.5], pitch: [[0, -5], [0.04, 0], [0.13, 0], [0.22, 24], [0.305, 58], [0.48, 88], [0.66, 78], [0.84, 14], [0.95, -6]], width: 0.022, turn: 5, y: -0.040, yAt: 0.16, x: 0.007, yaw: 8, list: 6, listAt: 0.11, lean: 8, tilt: 5, chest: 15,
    arm: { mid: -8, swing: 40, abd: 13, rot: 24, el: 88, elUp: 16, lag: 0.02 }, hand: "runner" },
  sprint: { speed: 7.4, cycle: 0.49, duty: 0.245, legs: { hip: [36, 28, 6, -16, -13, 2, 30, 62, 74, 60], knee: [18, 34, 28, 14, 40, 88, 122, 118, 82, 40] }, pitch: [[0, 7], [0.05, 9], [0.11, 14], [0.18, 34], [0.245, 62], [0.41, 98], [0.6, 84], [0.8, 18], [0.93, 2]], width: 0.014, turn: 3, y: -0.028, yAt: 0.125, x: 0.004, yaw: 10, list: 5, listAt: 0.09, lean: 11, tilt: 7, chest: 17,
    arm: { mid: -2, swing: 58, abd: 11, rot: 16, el: 88, elUp: -18, lag: 0.01 }, hand: "blade" },
  sneak: { speed: 0.85, cycle: 1.35, duty: 0.66, legs: { hip: [64, 62, 54, 44, 35, 30, 40, 60, 72, 72], knee: [46, 60, 66, 64, 62, 64, 82, 98, 88, 62] }, pitch: [[0, -8], [0.1, 0], [0.42, 0], [0.56, 18], [0.66, 38], [0.76, 34], [0.9, 2], [0.97, -9]], width: 0.075, turn: 9, y: 0.012, yAt: 0.33, x: 0.03, yaw: 6, list: 2, listAt: 0.2, lean: 26, tilt: 14, chest: 6, headDown: 4,
    arm: { mid: 24, swing: 10, abd: 17, rot: 34, el: 62, elUp: 8, lag: 0.05 }, hand: "open" }
};

export function gait(g) {
  const hip0 = loop(g.legs.hip), knee = loop(g.legs.knee), pitch0 = curve(g.pitch), stride = g.speed * g.cycle, d = g.duty, hipZ = 0; let off = 0, hip = hip0, extra = null; const pitch = (p) => { p = wrap(p); return pitch0(p) + (extra ? extra(p) : 0); };
  const fk = (p) => { const a = hip(p) * R, b = (hip(p) - knee(p)) * R; return [hipZ + DIM.thigh * Math.sin(a) + DIM.shin * Math.sin(b), -DIM.thigh * Math.cos(a) - DIM.shin * Math.cos(b)]; };
  // hip angles are published against the pelvis, which tips forward; what's wanted here is against straight down. The tip is
  // whatever lets a standing foot follow the ground best
  let grow = 1; const fit = (o, k) => { off = o; grow = k; const m = g.legs.hip.reduce((a, b) => a + b, 0) / g.legs.hip.length; hip = (p) => m + (hip0(p) - m) * grow - off; const z = [], y = []; for (let i = 0; i <= 40; i++) { const p = i / 40 * d, f = fk(p), a = ankle({ x: 0, z: 0, pitch: pitch(p) }); z.push(f[0] - a[2] + stride * p); y.push(a[1] - f[1] - g.y * cos(2 * (p - g.yAt))); } const v = (a) => { const q = a.reduce((t, w) => t + w, 0) / a.length; return a.reduce((t, w) => t + (w - q) ** 2, 0) / a.length; }; return v(z) + v(y); };
  let best = [1e9, 0, 1]; for (let k = 0.9; k <= 1.25; k += 0.05) for (let o = -4; o <= 24; o += 0.5) { const e = fit(o, k) + (k - 1) ** 2 * 0.002; if (e < best[0]) best = [e, o, k]; } fit(best[1], best[2]);
  const flat = (p) => { const k = ankle({ x: 0, z: 0, pitch: pitch(p) }); return [k[2], k[1]]; }, N = 200;
  let z0 = 0, n = 0; for (let i = 0; i < N; i++) { const p = i / N * d; z0 += fk(p)[0] - flat(p)[0] + stride * p; n++; } z0 = z0 / n + (g.ahead || 0);   // ahead: reach further in front, for a straighter leg at the landing
  const down = (p) => { const f = flat(p); return [z0 - stride * p + f[0], f[1]]; };   // ankle [z, y] while the foot is on the ground
  // how high the hips ride: as high as the curves say, but never so high that a standing leg has to stretch
  const bob = (p) => g.y * cos(2 * (p - g.yAt)), rideOf = (p) => down(p)[1] - fk(p)[1] - bob(p); let ride = 0; for (let i = 0; i < N; i++) ride += rideOf(i / N * d) / N;
  const hipsX = (p) => g.x * cos(p - d / 2);
  let near = g.speed > 2.2 ? 0.09 : 0.035;   // land this much closer in before giving up any height
  // a leg that would have to stretch: behind, the heel comes up sooner (that's what pushing off is); in front, the hips ride a little lower
  const lim = DIM.leg * 0.9955, far = (p) => { const a = down(p), dx = DIM.hipX - g.width + hipsX(p); return Math.hypot(a[0], dx, ride + bob(p) - a[1]) - lim; };
  for (let i = 0; i <= N; i++) { const p = i / N * d; if (p < d * 0.45) { let k = 0; while (far(p) > (g.ahead && p < 0.09 ? 0.006 : 0) && k++ < 60) if (near > 0) { z0 -= 0.001; near -= 0.001; } else ride -= 0.001; } }
  const T = new Array(N + 1).fill(0); for (let i = 0; i <= N; i++) { const p = i / N * d; if (p < d * 0.45) continue; let v = 0; extra = () => v; while (far(p) > 0 && v < 45) v += 0.5; T[i] = v; } extra = null;
  const S = T.map((_, i) => { let a = 0, w = 0; for (let k = -24; k <= 24; k++) { const q = Math.exp(-k * k / 130), j = Math.min(N, i + k); a += (j < 0 ? 0 : T[j]) * q; w += q; } return Math.max(a / w, i > N * 0.45 ? T[i] * 0.85 : 0); });
  extra = (p) => (p <= d ? S[Math.min(N, Math.round(p / d * N))] : S[N] * (1 - ease((p - d) / (1 - d) / 0.6)));
  const y = (p) => ride + bob(p) - (DIM.ankle + DIM.leg);   // relative to standing
  const air = (p) => { const f = fk(p); return [f[0], ride + bob(p) + f[1]]; }, e = 0.004, slope = (f, p) => { const a = f(p - e), b = f(p + e); return [(b[0] - a[0]) / (2 * e), (b[1] - a[1]) / (2 * e)]; };
  // through the air the foot follows the curves, eased to leave and meet the ground at the ground's own speed
  const at = [0, 1].map((k) => ({ off: down(d)[k] - air(d)[k], on: down(0)[k] - air(1)[k], vo: slope(down, d - e)[k] - slope(air, d)[k], vn: slope(down, e)[k] - slope(air, 1)[k] })), L = 1 - d;
  const F = 0.62, fly = (p) => { const u = (p - d) / L, a = air(p), A = Math.min(1, u / F), B = Math.max(0, (u - 1 + F) / F), h1 = 1 - ease(A), h2 = ease(B), h3 = A * (1 - A) ** 2 * L * F, h4 = B * B * (B - 1) * L * F; return a.map((v, k) => v + at[k].off * h1 + at[k].on * h2 + at[k].vo * h3 + at[k].vn * h4); };
  const lowest = (p, a) => { const q = pitch(p) * R; return a[1] - Math.max(DIM.ankle * Math.cos(q) - -DIM.heel * Math.sin(q), (-DIM.ball[1] + 0.03) * Math.cos(q) + (DIM.ball[2] + 0.062) * Math.sin(q)); }, CL = 48, need = [];
  for (let i = 0; i <= CL; i++) { const u = i / CL, p = d + L * u; need.push(i && i < CL ? Math.max(0, (g.clear || 0.022) * Math.sin(Math.PI * u) ** 0.5 - lowest(p, fly(p))) : 0); }
  const clear = (u) => { let a = 0, w = 0; for (let k = -10; k <= 10; k++) { const i = Math.round(u * CL) + k, q = Math.exp(-((i - u * CL) ** 2) / 22); a += (need[Math.min(CL, Math.max(0, i))]) * q; w += q; } return a / w * 1.25 * Math.min(1, u * 8, (1 - u) * 8); };
  const reachable = (p, a) => { const h = ride + bob(p) - a[1], l = Math.hypot(a[0], h), k = lim * 0.997, soft = 0.03; if (l < k - soft) return a; const w = k - soft * Math.exp(-(l - k + soft) / soft); return [a[0] * w / l, ride + bob(p) - h * w / l]; };
  const foot = (p, m) => { p = wrap(p); const st = p <= d, a = st ? down(p) : reachable(p, fly(p)), u = (p - d) / L, q = pitch(p); if (!st) a[1] += clear(u); const w = g.width - (st ? 0 : 0.012 * Math.sin(Math.PI * u));
    return { at: [m * w, a[1], a[0]], yaw: m * g.turn, pitch: q, toe: st ? (q > 0 ? toeTip(q) : q) : mix(toeTip(pitch(d)), q, ease(u / 0.3)), down: st }; };
  const A = g.arm, arm = (p) => { const s = -cos(p - A.lag), late = -cos(p - A.lag - 0.07); return { flex: A.mid + A.swing * s + A.swing * 0.08 * cos(2 * (p - 0.1)), abd: A.abd + (s < 0 ? 0.04 : 0.02) * A.swing * -s, rot: A.rot * (0.75 + 0.35 * s), elbow: A.el + A.elUp * (0.5 + 0.5 * late), bendW: 5 * -cos(p - A.lag - 0.16), devW: 2, pron: 12 + 8 * s, shrug: g.lean > 5 ? 2 : 0 }; };
  const step = (p, m) => { p = wrap(p); return { x: m * g.width, z: z0 - stride * p, yaw: m * g.turn, pitch: pitch(p) }; };   // a standing foot, as authored clips write them
  const pose = (p) => { const hy = -g.yaw * cos(p - 0.02), li = g.list * cos(p - g.listAt), ch = g.chest * cos(p - 0.05), f = { hips: { x: hipsX(p), y: y(p), z: 0.008 * cos(2 * (p - 0.1)), tilt: g.tilt + 1.2 * cos(2 * (p - 0.06)), list: li, yaw: hy }, spine: { flex: g.lean - g.tilt + 1.2 * cos(2 * (p - 0.12)), side: li * 0.82 - 0.8 * cos(p - d / 2), twist: ch - hy },
      head: { pitch: (g.headDown || 0) + bob(p) * 45, yaw: ch * 0.06, roll: 0.6 * cos(p - 0.2) }, footL: foot(p, 1), footR: foot(p + 0.5, -1), armL: arm(p), armR: arm(p + 0.5), handL: g.hand, handR: g.hand }; return f; };
  return { pose, step, stride, dur: g.cycle, speed: g.speed, duty: d, tip: off, grow, misfit: Math.sqrt(best[0]), curves: { hip, knee } };
}
