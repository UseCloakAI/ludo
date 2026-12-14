/* Midtown / Palm Square exterior kit: low-tri facade pieces used by shop rows, apartments,
   the theatre, gas station, hospital and gun shop (see types.js). Everything is built in a
   building's Frame space (u along the street front, v into the lot, y up) and is careful to
   stay clear of the entry doors world.js adds (frame u±0.78, lamp at y 2.62-2.8, v -0.3..0). */
import * as THREE from "three";
import { emit, tri, Frame } from "./build.js?v=dev";
// a facing direction tilted up by k (0 = straight out, 1 = straight up), normalised
const norm3 = (d, k) => { const x = d[0] * (1 - k), y = k, z = d[2] * (1 - k), l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };

export const col = (h, k = 0) => new THREE.Color(h).multiplyScalar(1 - k);
export const IRON = col("#26292e");

// local deterministic RNG for new detail decisions, so the shared city RNG stream is untouched
export function lrand(F, W, D, salt = 0) {
  let s = (Math.abs(Math.sin(F.o[0] * 12.9898 + F.o[2] * 78.233 + W * 3.71 + D * 1.37 + salt * 7.1) * 43758.5453) * 1e6 | 0) % 2147483646 + 1;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

// same orientation, origin moved to (u, v) of F (for set-back fronts like the gas kiosk)
export function shifted(F, u, v) { const p = F.p(u, v, 0); return new Frame(p[0], p[2], F.n[0], F.n[2], F.o[1]); }

// vertical quad (u0,v0)->(u1,v1) with explicit texture coordinates; faces like Frame.wall
export function quad(F, B, u0, v0, u1, v1, y0, y1, c, s0, s1, t0, t1, ground = true) {
  const a = F.p(u0, v0, y0), b = F.p(u1, v1, y0), cc = F.p(u1, v1, y1), d = F.p(u0, v0, y1);
  const dx = b[0] - a[0], dz = b[2] - a[2], L = Math.hypot(dx, dz) || 1, n = [-dz / L, 0, dx / L];
  const aoBot = !ground ? 1 : y0 <= 0.15 ? 0.68 : (y0 < 2.2 ? 0.85 : 0.96);
  emit(B, a, b, cc, d, n, [[s0, t0], [s1, t0], [s1, t1], [s0, t1]], c, aoBot, 1);
}

// 4-bay x 4-floor facade tile laid so windows land on whole bays (width bw) and whole floors
// (height fh, counted from yBase) - no half windows at corners, no sliver of window under the roof
export function facade(F, B, u0, v0, u1, v1, y0, y1, c, bw, yBase, fh = 3.5, uo = 0) {
  const L = Math.hypot(u1 - u0, v1 - v0);
  quad(F, B, u0, v0, u1, v1, y0, y1, c, uo, uo + L / bw / 4, (y0 - yBase) / fh / 4, (y1 - yBase) / fh / 4);
}
export const bays = (L, target = 4) => { const n = Math.max(1, Math.round(L / target)); return [n, L / n]; };

// plain painted band (fascia, frieze, parapet face)
export function band(F, B, u0, v0, u1, v1, y0, y1, c) { quad(F, B, u0, v0, u1, v1, y0, y1, c, 0, Math.hypot(u1 - u0, v1 - v0) / 4, y0 / 4, y1 / 4); }

// projecting ledge / cornice / canopy slab with no back face (it sits against a wall)
export function ledge(F, B, u0, u1, v0, v1, y0, y1, c, back = false) {
  F.box(B, B, u0, u1, v0, v1, y0, y1, c, c, 4, 4, back ? "fblr" : "flr");
  F.under(B, u0, u1, v0, v1, y0, c);
}
// protruding pilaster / pier (front + both sides)
export function pier(F, B, u0, u1, out, y0, y1, c) { F.box(B, null, u0, u1, -out, 0, y0, y1, c, null, 4, 4, "flr"); }

// window sill under each window of a bay row
export function sills(F, B, u0, nb, bw, yb, c, skip) {
  for (let k = 0; k < nb; k++) {
    if (skip && skip(k)) continue;
    const a = u0 + k * bw + bw * 0.17, b = u0 + k * bw + bw * 0.83;
    // one sloped quad: reads as a sill from the street at a quarter of the cost of a box
    emit(B, F.p(a, -0.13, yb + 0.46), F.p(b, -0.13, yb + 0.46), F.p(b, 0, yb + 0.6), F.p(a, 0, yb + 0.6), norm3(F.d(0, -1), 0.7), [[0, 0], [1, 0], [1, 0.1], [0, 0.1]], c);
  }
}

// storefront glazing for [u0,u1] (one store, door at du or none) on B.shop, using only the
// door-less bays of the shop texture so no painted door ever sits next to the real one.
// Glass runs 0..2.7, light transom band 2.7..yTop. Adds a kick-plate bulkhead and transom bar.
export function storefront(F, B, u0, u1, du, wall, kick, yTop = 3.6) {
  const segs = du == null ? [[u0, u1]] : [[u0, du], [du, u1]];
  let k = 0;
  for (const [a, b] of segs) {
    const n = Math.max(1, Math.round((b - a) / 3.4)), w = (b - a) / n;
    for (let i = 0; i < n; i++, k++) { const s0 = (k % 2) * 0.5; quad(F, B.shop, a + i * w, 0, a + (i + 1) * w, 0, 0, yTop, wall, s0, s0 + 0.25, 0, yTop / 3.6); }
  }
  // bulkhead (kick plate) stops short of the entry frame world.js adds at du +- 0.78
  const kb = du == null ? [[u0, u1]] : [[u0, du - 0.82], [du + 0.82, u1]];
  for (const [a, b] of kb) if (b - a > 0.3) F.box(B.plain, B.plain, a, b, -0.1, 0, 0, 0.5, kick, kick, 4, 4, du == null ? "flr" : "f");
  // Aluminum caps and divided display windows stand forward of the painted
  // facade. Leave the entire opening clear for the separate door assembly.
  for(const [a,b] of kb) if(b-a>.95) {
    const count=Math.ceil((b-a)/2.35);
    F.box(B.plain,B.plain,a+.02,b-.02,-.135,-.02,.5,.548,kick,kick,3,3,"flr");
    for(let i=0;i<=count;i++) {
      const u=a+.055+(b-a-.11)*i/count;
      F.box(B.plain,null,u-.028,u+.028,-.065,-.005,.55,2.69,kick,null,2,2,"flr");
    }
  }
  // transom bar: flush strip (stays behind the entry lamp, which ends at v = -0.04)
  band(F, B.plain, u0, -0.02, u1, -0.02, 2.7, 2.8, kick);
}

// striped awning with closed cloth side cheeks (and no posts in the sidewalk)
export function awning(F, B, u0, u1, y, out, drop, cc) {
  F.awning(B, u0, u1, 0, y, out, drop, cc);
  for (const u of [u0, u1]) {
    const a = F.p(u, 0, y), b = F.p(u, -out, y - drop), c = F.p(u, -out, y - drop - 0.35), d = F.p(u, 0, y - drop * 0.8);
    const n = F.d(u === u0 ? -1 : 1, 0);
    tri(B, a, b, c, n, [[0, 1], [0.5, 1], [0.5, 0.85]], cc);
    tri(B, a, c, d, n, [[0, 1], [0.5, 0.85], [0, 0.85]], cc);
  }
}

// closed parapet: inner faces + caps (outer faces are the facade bands, drawn by the caller)
export function parapetRing(F, B, W, D, y, h, c, t = 0.3) {
  const y1 = y + h;
  band(F, B, W - t, t, t, t, y, y1, c); band(F, B, t, t, t, D - t, y, y1, c);
  band(F, B, t, D - t, W - t, D - t, y, y1, c); band(F, B, W - t, D - t, W - t, t, y, y1, c);
  F.top(B, 0, W, 0, t, y1, c); F.top(B, 0, W, D - t, D, y1, c);
  F.top(B, 0, t, t, D - t, y1, c); F.top(B, W - t, W, t, D - t, y1, c);
}

// iron fire escape: landings on each floor line, diagonal stair flights between them,
// side rails, and a retracted drop ladder below the first landing. Centered on a window bay.
export function ironEscape(F, B, uc, ys, hw = 1.4, out = 1.15) {
  const iron = IRON;
  ys.forEach((y, i) => {
    F.box(B, B, uc - hw, uc + hw, -out, 0, y, y + 0.1, iron, iron, 4, 4, "flr"); F.under(B, uc - hw, uc + hw, -out, 0, y, iron);
    band(F, B, uc - hw, -out, uc + hw, -out, y + 0.1, y + 1.0, iron);
    band(F, B, uc - hw, 0, uc - hw, -out, y + 0.62, y + 1.0, iron); band(F, B, uc + hw, -out, uc + hw, 0, y + 0.62, y + 1.0, iron);
    const nx = ys[i + 1];
    if (nx != null) {
      // flight from this landing up to the next one, alternating direction
      const s = i % 2 ? -1 : 1, ua = uc + s * (hw - 0.25), ub = uc - s * (hw - 0.35);
      const a = F.p(ua, -out + 0.2, y + 0.1), b = F.p(ub, -out + 0.2, nx), c = F.p(ub, -out + 0.75, nx), d = F.p(ua, -out + 0.75, y + 0.1);
      emit(B, a, b, c, d, [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], iron);
    }
  });
  if (ys.length) { const y = ys[0]; band(F, B, uc + hw - 0.6, -out + 0.12, uc + hw - 0.2, -out + 0.12, y - 1.0, y, iron); }
}

// four-legged wooden rooftop water tank with a deck and conical lid; footprint u-0.5..u+2.5
export function waterTower(F, kit, u, v, y) {
  const B = kit.B, leg = col("#3a3c40");
  for (const [du, dv] of [[0, 0], [1.8, 0], [0, 1.8], [1.8, 1.8]]) F.box(B.plain, null, u + du, u + du + 0.18, v + dv, v + dv + 0.18, y, y + 2.1, leg, null, 4, 4);
  F.slab(B.plain, B.plain, u - 0.25, u + 2.23, v - 0.25, v + 2.23, y + 2.0, y + 2.12, leg);
  const cu = u + 0.99, cv = v + 0.99, r = 1.4, top = y + 4.3;
  F.arc(B.wood, cu, cv, r, 0, Math.PI * 2, y + 2.12, top, col("#8c7358"), null, null, 8, 6, 4);
  const apex = F.p(cu, cv, top + 0.9), lid = col("#4a4c50");
  for (let i = 0; i < 8; i++) {
    const t0 = i / 8 * Math.PI * 2, t1 = (i + 1) / 8 * Math.PI * 2;
    const a = F.p(cu + Math.cos(t0) * (r + 0.12), cv + Math.sin(t0) * (r + 0.12), top), b = F.p(cu + Math.cos(t1) * (r + 0.12), cv + Math.sin(t1) * (r + 0.12), top);
    tri(B.shingle, b, a, apex, [0, 1, 0], [[0, 0], [1, 0], [0.5, 1]], lid);
  }
}

// rooftop stair bulkhead with a door facing the street
export function stairHut(F, kit, u0, u1, v0, v1, y, c) {
  const B = kit.B;
  F.box(B.plain, B.roof, u0, u1, v0, v1, y, y + 2.6, c, col("#6e6a64"), 4, 4);
  F.box(B.plain, B.plain, u0 - 0.12, u1 + 0.12, v0 - 0.12, v1 + 0.12, y + 2.6, y + 2.75, c, c, 4, 4);
  const m = (u0 + u1) / 2; quad(F, B.entry, m - 0.5, v0 - 0.02, m + 0.5, v0 - 0.02, y, y + 2.1, null, 0, 1, 0, 1, false);
}

// thin square rod between two Frame-space points (tie rods, chains)
export function rod(F, B, a, b, w, c) {
  const h = w / 2;
  const A = (du, dv) => F.p(a[0] + du, a[1] + dv, a[2]), Bp = (du, dv) => F.p(b[0] + du, b[1] + dv, b[2]);
  const sides = [[[-h, -h], [h, -h]], [[h, -h], [h, h]], [[h, h], [-h, h]], [[-h, h], [-h, -h]]];
  for (const [[pu, pv], [qu, qv]] of sides) emit(B, A(pu, pv), A(qu, qv), Bp(qu, qv), Bp(pu, pv), F.d(pv + qv, -(pu + qu)).map((x) => -x), [[0, 0], [1, 0], [1, 1], [0, 1]], c);
}
