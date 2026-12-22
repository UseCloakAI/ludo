/* What joins shots and where they are: transitions at a cut, and places measured along a street. Plain arithmetic, no scene. */
export class Joins {
  constructor() { this.list = []; }
  /* how one shot becomes the next, at a cut:
     whip: both cameras swing the same way through it, so the blur carries across. turn: degrees right (- left), tilt: up; out, in: seconds
     flare: a light floods the lens and the next shot comes up out of it. color, peak, x and y (0 to 1 across the frame), out, in */
  add(t, kind, o = {}) { this.list.push({ t, kind, ...({ whip: { turn: 40, tilt: 0, out: 0.14, in: 0.2 }, flare: { color: [1, 0.55, 0.3], peak: 1.6, x: 0.5, y: 0.45, out: 0.12, in: 0.35 } })[kind], ...o }); return this; }
  // how far a whip has swung the camera of a shot that began at t0: outgoing it leaves, incoming it arrives (and is already moving before it's seen)
  whipAt(t, t0) {
    let y = 0, p = 0;
    for (const J of this.list) {
      if (J.kind !== "whip") continue; const to = Math.abs(t0 - J.t) < 1e-3; let k = 0;
      if (to) { const s = 1 - (t - J.t) / J.in; if (s > 0) k = -Math.min(2, s * s * s); } else if (t0 < J.t) { const s = (t - J.t + J.out) / J.out; if (s > 0 && s < 1.5) k = s * s * s; }
      y -= k * J.turn * Math.PI / 180; p += k * J.tilt * Math.PI / 180;
    }
    return y || p ? [y, p] : null;
  }
  flareAt(t) {
    const out = { flash: [0, 0, 0], flashX: 0.5, flashY: 0.45 };
    for (const J of this.list) { if (J.kind !== "flare") continue; const s = t - J.t, k = s < 0 ? 1 + s / J.out : 1 - s / J.in; if (k <= 0) continue; const e = J.peak * k * k; if (e > Math.max(...out.flash)) Object.assign(out, { flash: J.color.map((c) => c * e), flashX: J.x, flashY: J.y }); }
    return out;
  }
}

// a line down a street from points: at(s, right, up) is a place s metres along it, yaw(s) the way it runs, near(x, z) how far along a place is
export function way(points, ground = () => 0) {
  const P = points.map((p) => (Array.isArray(p) ? { x: p[0], z: p[1] } : p)), C = [0]; for (let i = 1; i < P.length; i++) C.push(C[i - 1] + Math.hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z));
  const seg = (s) => { let i = 1; while (i < C.length - 1 && C[i] < s) i++; const a = P[i - 1], b = P[i], L = C[i] - C[i - 1] || 1; return { a, k: (s - C[i - 1]) / L, tx: (b.x - a.x) / L, tz: (b.z - a.z) / L, L }; };
  const dir = (s) => { const A = seg(s - 6), B = seg(s + 6), x = A.tx + B.tx, z = A.tz + B.tz, l = Math.hypot(x, z) || 1; return [x / l, z / l]; };   // corners between points are rounded off
  const at = (s, r = 0, y = null) => { const q = seg(s), [tx, tz] = dir(s), x = q.a.x + q.tx * q.L * q.k - tz * r, z = q.a.z + q.tz * q.L * q.k + tx * r; return y === null ? { x, z } : [x, ground(x, z) + y, z]; };
  return { length: C[C.length - 1], at, yaw: (s) => Math.atan2(...dir(s)), line: (s0, s1, r = () => 0, step = 10) => { const n = Math.ceil(Math.abs(s1 - s0) / step), o = []; for (let i = 0; i <= n; i++) { const s = s0 + (s1 - s0) * i / n; o.push(at(s, r(s))); } return o; },
    near: (x, z) => { let bs = 0, bd = Infinity; for (let s = 0; s <= C[C.length - 1]; s += 1) { const p = at(s), d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; bs = s; } } return bs; } };
}
