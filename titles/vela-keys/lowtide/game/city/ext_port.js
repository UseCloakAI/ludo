/* Port Salt exterior helpers: cheap single-quad / single-tri primitives in Frame space
   (u along the street front, v into the lot, y up), a deterministic per-building hash RNG
   (so extra detail never shifts the world's shared R() stream), concrete dock stairs and
   slender double-sided struts for crane lattice, stays and tie-rods. */
import { emit, tri } from "./build.js?v=dev";

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const UV1 = [[0, 0], [1, 0], [1, 1], [0, 1]];

// deterministic local RNG seeded from the frame origin (+ a salt), mulberry32
export function rng(F, salt = 0) {
  let s = (Math.floor(F.o[0] * 73.1) * 374761393 + Math.floor(F.o[2] * 51.7) * 668265263 + Math.floor(salt * 1000) * 2246822519) >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0; let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// one quad from 4 frame points [u,v,y]; `out` is the frame-space direction the face should look
// toward (winding is flipped to match, so FrontSide materials show the intended side)
export function quad(B, F, a, b, c, d, col, out, uv = UV1) {
  let P = [a, b, c, d].map((q) => F.p(q[0], q[1], q[2]));
  let n = norm(cross(sub(P[1], P[0]), sub(P[3], P[0])));
  const o = F.p(out[0], out[1], out[2]), z = F.p(0, 0, 0), ow = sub(o, z);
  if (dot(n, ow) < 0) { P = [P[1], P[0], P[3], P[2]]; uv = [uv[1], uv[0], uv[3], uv[2]]; n = n.map((x) => -x); }
  emit(B, P[0], P[1], P[2], P[3], n, uv, col);
}
export function tri3(B, F, a, b, c, col, out, uv = [[0, 0], [1, 0], [0.5, 1]]) {
  let P = [a, b, c].map((q) => F.p(q[0], q[1], q[2]));
  let n = norm(cross(sub(P[1], P[0]), sub(P[2], P[0])));
  const o = F.p(out[0], out[1], out[2]), z = F.p(0, 0, 0), ow = sub(o, z);
  if (dot(n, ow) < 0) { P = [P[0], P[2], P[1]]; uv = [uv[0], uv[2], uv[1]]; n = n.map((x) => -x); }
  tri(B, P[0], P[1], P[2], n, uv, col);
}
// flat vertical quad on a plane of constant v (faces -v when out<0), from u0..u1, y0..y1
export function panel(B, F, u0, u1, v, y0, y1, col, face = -1, tw = 0, th = 0) {
  const uv = tw ? [[0, y0 / th], [(u1 - u0) / tw, y0 / th], [(u1 - u0) / tw, y1 / th], [0, y1 / th]] : UV1;
  quad(B, F, [u0, v, y0], [u1, v, y0], [u1, v, y1], [u0, v, y1], col, [0, face, 0], uv);
}
// slender member between frame points P and Q, widened by half-vector w (double-sided materials)
export function strut(B, F, P, Q, w, col, out = [0, 0, 1]) {
  quad(B, F, [P[0] - w[0], P[1] - w[1], P[2] - w[2]], [Q[0] - w[0], Q[1] - w[1], Q[2] - w[2]], [Q[0] + w[0], Q[1] + w[1], Q[2] + w[2]], [P[0] + w[0], P[1] + w[1], P[2] + w[2]], col, out);
}
// concrete stair descending from a dock edge (v = vTop, height yTop) toward the street (-v)
export function dockStairs(B, F, u0, u1, vTop, yTop, col, cheek) {
  const n = Math.max(2, Math.round(yTop / 0.28)), h = yTop / n, d = 0.32, run = (n - 1) * d;
  for (let i = 1; i < n; i++) {
    const y = yTop - i * h, va = vTop - (i - 1) * d, vb = vTop - i * d;
    if (i > 1) panel(B, F, u0, u1, va, y, y + h, col, -1); // riser (the first is the dock face itself)
    quad(B, F, [u0, vb, y], [u1, vb, y], [u1, va, y], [u0, va, y], col, [0, 0, 1]); // tread
  }
  panel(B, F, u0, u1, vTop - run, 0, h, col, -1);
  // cheek walls following the nose line (concrete is double-sided)
  for (const u of [u0, u1]) quad(B, F, [u, vTop, 0], [u, vTop - run, 0], [u, vTop - run, h + 0.06], [u, vTop, yTop + 0.06], cheek || col, [u === u0 ? -1 : 1, 0, 0]);
  return run;
}
