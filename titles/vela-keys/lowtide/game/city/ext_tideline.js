/* Exterior helpers for the Tideline beachfront & Marina (deco hotels, motel, diner, club):
   coherent MiMo / art-deco pastel schemes, cheap eyebrow ledges that wrap rounded corners,
   sloped stair stringers, and a position-seeded local RNG so the city's shared RNG stream
   is never disturbed by exterior detailing. */
import * as THREE from "three";
import { emit } from "./build.js?v=dev";

export const C = (h, k = 0) => new THREE.Color(h).multiplyScalar(1 - k);

// local deterministic RNG seeded from the frame origin (does NOT consume the world RNG)
export function lrng(F, salt = 0) {
  let s = (Math.abs(Math.sin(F.o[0] * 12.9898 + F.o[2] * 78.233 + salt * 3.17) * 43758.5453) * 2147483647) | 0;
  s = (s % 2147483646) + 1;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

// Miami-deco schemes: body / accent (bands, crown, canopy fascia) / trim (eyebrows, coping)
const DECO = [
  { wall: "#E4C6AE", accent: "#C9705E", trim: "#F1E9DC", neon: "#ff5fa8" }, // peach + coral
  { wall: "#BFD9CB", accent: "#3C8A80", trim: "#EFEBE0", neon: "#48dce8" }, // mint + teal
  { wall: "#EADBA8", accent: "#C47A46", trim: "#F3EDDD", neon: "#ffb050" }, // butter + rust
  { wall: "#E2BEC6", accent: "#A65474", trim: "#F2EAE3", neon: "#ff5fa8" }, // flamingo + plum
  { wall: "#BDD0DE", accent: "#46709E", trim: "#EFEDE6", neon: "#62e2d4" }, // sky + navy
  { wall: "#D2C6DC", accent: "#755C98", trim: "#F0EBE6", neon: "#ff5fa8" }, // lilac + violet
  { wall: "#E6E0D2", accent: "#3A9AA0", trim: "#F5F1E7", neon: "#48dce8" }, // bone + aqua
  { wall: "#C4DED6", accent: "#D56E7C", trim: "#F2EDE4", neon: "#ff5fa8" }  // seafoam + flamingo
];
// r1, r2: the two world-RNG rolls the old wall/trim picks used (kept so the stream is unchanged)
export function decoScheme(r1, r2) {
  const s = DECO[(r1 * DECO.length) | 0], k = r2 * 0.1;
  return { wall: C(s.wall, k), accent: C(s.accent, k * 0.5), trim: C(s.trim, k * 0.5), neon: C(s.neon), dark: C("#2a2e34") };
}

// eyebrow ledge on the street face (v = 0): front, ends and top only (plain is double-sided,
// so the top doubles as the soffit when seen from below)
export function ledge(F, B, u0, u1, out, y0, y1, col) {
  if (u1 - u0 < 0.2) return;
  F.box(B, null, u0, u1, -out, 0, y0, y1, col, null, 4, 4, "flr");
  F.top(B, u0, u1, -out, 0, y1, col);
}

// ledge ring hugging a rounded corner (same centre/angles as F.arc)
export function ringLedge(F, B, cu, cv, r, a0, a1, segs, out, y0, y1, col) {
  const R1 = r + out;
  for (let i = 0; i < segs; i++) {
    const t0 = a0 + (a1 - a0) * i / segs, t1 = a0 + (a1 - a0) * (i + 1) / segs;
    const ou0 = cu + Math.cos(t0) * R1, ov0 = cv + Math.sin(t0) * R1, ou1 = cu + Math.cos(t1) * R1, ov1 = cv + Math.sin(t1) * R1;
    const iu0 = cu + Math.cos(t0) * r, iv0 = cv + Math.sin(t0) * r, iu1 = cu + Math.cos(t1) * r, iv1 = cv + Math.sin(t1) * r;
    F.wall(B, ou0, ov0, ou1, ov1, y0, y1, col, 4, 4);
    emit(B, F.p(iu0, iv0, y1), F.p(ou0, ov0, y1), F.p(ou1, ov1, y1), F.p(iu1, iv1, y1), [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], col);
  }
}

// free quad given 4 frame points [u,v,y] (double-sided materials only)
export function quad(F, B, a, b, c, d, col, n = [0, 1, 0]) {
  emit(B, F.p(...a), F.p(...b), F.p(...c), F.p(...d), n, [[0, 0], [1, 0], [1, 1], [0, 1]], col);
}

// straight stair rising along +u from (u0, y=0) to (u1, y=rise) between v0..v1:
// closed treads + risers and two solid stucco balustrade stringers with a cap line
export function stair(F, B, Bcap, u0, u1, v0, v1, rise, steps, col, capCol, sk = 0) {
  const run = (u1 - u0) / steps, h = rise / steps;
  for (let i = 0; i < steps; i++) {
    const a = u0 + i * run, y = (i + 1) * h;
    F.wall(B, a, v1, a, v0, y - h, y, col, 4, 4); // riser (faces -u, toward the foot of the stair)
    F.top(B, a, a + run, v0, v1, y, col);
  }
  const lo = 0.35, hi = 0.95;
  for (const v of [v0, v1]) {
    // balustrade plate: bottom follows the soffit, top runs 0.95 above the nosings
    quad(F, B, [u0, v, -sk], [u1, v, rise - lo], [u1, v, rise + hi], [u0, v, hi], capCol || col, [0, 0, 1]);
  }
  // sloped soffit underneath
  quad(F, B, [u0, v0, -sk], [u0, v1, -sk], [u1, v1, rise - lo], [u1, v0, rise - lo], col, [0, -1, 0]);
  if (Bcap) for (const v of [v0, v1]) quad(F, Bcap, [u0, v - 0.06, hi], [u1, v - 0.06, rise + hi], [u1, v + 0.06, rise + hi], [u0, v + 0.06, hi], capCol, [0, 1, 0]);
}
