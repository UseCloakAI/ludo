/* Keyframes for whole-body poses. A key only names what changes; every number moves on its own smooth curve that never
   overshoots, so a foot keyed at the same spot twice does not drift in between. Lags make loose parts arrive late. */
import { hand } from "./solve.mjs";
import { curve } from "./gait.mjs";
const flat = (o, at = "", out = {}) => { for (const [k, v] of Object.entries(o)) { const n = at + k; if (k === "handL" || k === "handR") { const h = hand(v); [...h.f.flat(), ...h.t].forEach((x, i) => { out[n + ".f" + i] = x; }); } else if (Array.isArray(v)) v.forEach((x, i) => { out[n + "." + i] = x; }); else if (v && typeof v === "object") flat(v, n + ".", out); else out[n] = v; } return out; };
const lift = (f) => { const o = {}; for (const [k, v] of Object.entries(f)) { const p = k.split("."), l = p.pop(); let q = o; for (const s of p) q = q[s] ||= {}; q[l] = v; } const fix = (q) => { for (const k in q) if (q[k] && typeof q[k] === "object") { fix(q[k]); if ("0" in q[k]) q[k] = [q[k][0], q[k][1], q[k][2]]; } }; fix(o); return o; };
function open(pts) {   // like curve, but it stops at both ends
  if (pts.length === 1) return () => pts[0][1]; const a = pts[0], b = pts[pts.length - 1], s = (i) => (pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]), m = pts.map((_, i) => { if (!i || i === pts.length - 1) return 0; const x = s(i - 1), y = s(i); return x * y <= 0 ? 0 : 2 * x * y / (x + y); });
  return (t) => { if (t <= a[0]) return a[1]; if (t >= b[0]) return b[1]; let i = 0; while (pts[i + 1][0] <= t) i++; const h = pts[i + 1][0] - pts[i][0], u = (t - pts[i][0]) / h; return pts[i][1] + (pts[i + 1][1] - pts[i][1]) * u * u * (3 - 2 * u) + h * (m[i] * u * (1 - u) * (1 - u) + m[i + 1] * u * u * (u - 1)); };
}
export function keyed({ dur, loop = false, base, keys, lag = {}, live }) {
  const B = flat(base), ch = {}; for (const k in B) ch[k] = [];
  for (const [t, k] of keys) for (const [n, v] of Object.entries(flat(k))) (ch[n] ||= []).push([t, v]);
  const f = {}; for (const n in ch) { const c = ch[n]; if (!c.length) { f[n] = () => B[n]; continue; } if (loop) f[n] = c.length === 1 ? () => c[0][1] : curve(c, dur); else { if (c[0][0] > 0 && n in B) c.unshift([0, B[n]]); f[n] = open(c); } }
  const late = (n) => { for (const k in lag) if (n.startsWith(k)) return lag[k]; return 0; }, L = Object.fromEntries(Object.keys(f).map((n) => [n, late(n)]));
  return { dur, loop, pose: (t) => { const o = {}; for (const n in f) o[n] = f[n](loop ? t - L[n] : Math.max(0, t - L[n] * Math.min(1, (dur - t) / (dur * 0.2 + 1e-6)))); if (live) live(o, t); return lift(o); } };
}
// slow drift that never quite repeats inside a clip but closes with it; n counts whole waves
export const drift = (t, dur, n, seed = 0) => { const a = Math.PI * 2 * t / dur; return 0.55 * Math.sin(a * n + seed * 2.1) + 0.3 * Math.sin(a * (n * 2 + 1) + seed * 5.3) + 0.15 * Math.sin(a * (n * 3 + 1) + seed * 1.7); };
