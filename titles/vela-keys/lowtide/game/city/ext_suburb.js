/* Bellwether Bluff suburban houses: Florida ranch, two-storey colonial, Spanish stucco and
   cracker-style homes. Roofs with real eaves (soffit + fascia) whose planes pass exactly
   through the wall tops, gable ends sitting on the wall plane, porches whose posts run from
   deck to ceiling, recessed garage doors with driveway aprons, and window-aligned facades
   (texture bays centred on each wall so no window is ever cut by a corner or the door). */
import * as THREE from "three";
import { emit, tri } from "./build.js?v=dev";
import { GFX } from "../gfx/mode.js?v=dev";

const C = (h, k = 0) => new THREE.Color(h).multiplyScalar(1 - k);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/* planar polygon (3 or 4 local [u,v,y] points), oriented toward `hint` (local du,dv,dy), world-planar UVs */
function face(B, F, L, hint, col, s = 2, both = false) {
  let P = L.map(([u, v, y]) => F.p(u, v, y));
  let n = cross(sub(P[1], P[0]), sub(P[2], P[0]));
  if (Math.hypot(...n) < 1e-6 && P.length === 4) n = cross(sub(P[2], P[0]), sub(P[3], P[0]));
  if (Math.hypot(...n) < 1e-6) return;
  n = norm(n);
  const h = F.d(hint[0], hint[1]); h[1] = hint[2];
  if (dot(n, h) < 0) { P = P.slice().reverse(); n = n.map((x) => -x); }
  const a1 = Math.abs(n[1]) > 0.95 ? norm(F.d(1, 0)) : norm(cross([0, 1, 0], n)), a2 = cross(n, a1);
  const uv = P.map((p) => [dot(p, a1) / s, dot(p, a2) / s]);
  const put = (Q, N, T) => (Q.length === 4 ? emit(B, Q[0], Q[1], Q[2], Q[3], N, T, col) : tri(B, Q[0], Q[1], Q[2], N, T, col));
  put(P, n, uv);
  if (both) put(P.slice().reverse(), n.map((x) => -x), uv.slice().reverse());
}

/* textured facade wall whose 4 m window bays are centred on the wall (returns the bay start offset) */
function bayShift(L) { const rm = L - 4 * Math.floor(L / 4); return rm >= 2.6 ? (rm - 4) / 2 : rm / 2; }
function facade(F, M, ua, va, ub, vb, y0, y1, col, tw, th) {
  const s = bayShift(Math.hypot(ub - ua, vb - va));
  F.wall(M, ua, va, ub, vb, y0, y1, col, tw, th, -s / tw);
  return s;
}

/* soffit + fascia ring between the wall rectangle and the eave rectangle */
function eaves(kit, F, u0, u1, v0, v1, U0, U1, V0, V1, ye, sides, soff, fas) {
  const P = kit.B.plain, lo = ye - 0.17, hi = ye + 0.02;
  if (sides.includes("f") && V0 < v0) { face(P, F, [[U0, V0, lo], [U1, V0, lo], [U1, V0, hi], [U0, V0, hi]], [0, -1, 0], fas); }
  if (sides.includes("b") && V1 > v1) { face(P, F, [[U1, V1, lo], [U0, V1, lo], [U0, V1, hi], [U1, V1, hi]], [0, 1, 0], fas); }
  if (sides.includes("l") && U0 < u0) { face(P, F, [[U0, V1, lo], [U0, V0, lo], [U0, V0, hi], [U0, V1, hi]], [-1, 0, 0], fas); }
  if (sides.includes("r") && U1 > u1) { face(P, F, [[U1, V0, lo], [U1, V1, lo], [U1, V1, hi], [U1, V0, hi]], [1, 0, 0], fas); }
}

/* hip roof: every plane passes through the wall-top line at height y; eave overhang `ov` */
function hipRoof(kit, F, { u0, u1, v0, v1, y, p, ov, mat, col, soff, fas, both }) {
  const U0 = u0 - ov, U1 = u1 + ov, V0 = v0 - ov, V1 = v1 + ov, ye = y - ov * p, w = U1 - U0, d = V1 - V0;
  let top;
  if (w >= d) {
    const i = d / 2, vm = (V0 + V1) / 2, ra = [U0 + i, vm, ye + i * p], rb = [U1 - i, vm, ye + i * p]; top = ra[2];
    face(mat, F, [[U0, V0, ye], [U1, V0, ye], rb, ra], [0, -1, 1], col, 2.4, both);
    face(mat, F, [[U1, V1, ye], [U0, V1, ye], ra, rb], [0, 1, 1], col, 2.4, both);
    face(mat, F, [[U0, V1, ye], [U0, V0, ye], ra], [-1, 0, 1], col, 2.4, both);
    face(mat, F, [[U1, V0, ye], [U1, V1, ye], rb], [1, 0, 1], col, 2.4, both);
  } else {
    const i = w / 2, um = (U0 + U1) / 2, ra = [um, V0 + i, ye + i * p], rb = [um, V1 - i, ye + i * p]; top = ra[2];
    face(mat, F, [[U0, V1, ye], [U0, V0, ye], ra, rb], [-1, 0, 1], col, 2.4, both);
    face(mat, F, [[U1, V0, ye], [U1, V1, ye], rb, ra], [1, 0, 1], col, 2.4, both);
    face(mat, F, [[U0, V0, ye], [U1, V0, ye], ra], [0, -1, 1], col, 2.4, both);
    face(mat, F, [[U1, V1, ye], [U0, V1, ye], rb], [0, 1, 1], col, 2.4, both);
  }
  eaves(kit, F, u0, u1, v0, v1, U0, U1, V0, V1, ye, "fblr", soff, fas);
  return { top, at: (u, v) => ye + p * Math.min(u - U0, U1 - u, v - V0, V1 - v) };
}

/* gable roof, ridge along u (alongU) or v. ov:[side b0, side b1] eaves, rake:[end a0, end a1], ends:[a0,a1] gable walls */
function gableRoof(kit, F, o) {
  const { u0, u1, v0, v1, y, p, alongU, mat, col, endCol, soff, fas, both } = o;
  const ov = o.ov || [0.4, 0.4], rake = o.rake || [0.3, 0.3], ends = o.ends || [true, true];
  const M = alongU ? (a, b, yy) => [a, b, yy] : (a, b, yy) => [b, a, yy];
  const Hn = alongU ? (da, db, dy) => [da, db, dy] : (da, db, dy) => [db, da, dy];
  const [a0, a1, b0, b1] = alongU ? [u0, u1, v0, v1] : [v0, v1, u0, u1];
  const P = kit.B.plain, bm = (b0 + b1) / 2, yr = y + p * (b1 - b0) / 2, A0 = a0 - rake[0], A1 = a1 + rake[1];
  const B0 = b0 - ov[0], B1 = b1 + ov[1], ye0 = y - ov[0] * p, ye1 = y - ov[1] * p;
  const f = (Bm, pts, h, c, s = 2.4, bo = false) => face(Bm, F, pts.map((q) => M(...q)), Hn(...h), c, s, bo);
  f(mat, [[A0, B0, ye0], [A1, B0, ye0], [A1, bm, yr], [A0, bm, yr]], [0, -1, 1], col, 2.4, both);
  f(mat, [[A1, B1, ye1], [A0, B1, ye1], [A0, bm, yr], [A1, bm, yr]], [0, 1, 1], col, 2.4, both);
  const dark = C("#2a2c2e");
  [[a0, A0, -1, 0], [a1, A1, 1, 1]].forEach(([a, A, sg, k]) => {
    if (ends[k]) {
      f(P, [[a, b0, y], [a, b1, y], [a, bm, yr]], [sg, 0, 0], endCol, 4);
      const vy = y + (yr - y) * 0.42, vw = Math.min(0.35, (b1 - b0) * 0.06);
      if (!alongU && k === 0 && yr - y > 0.9) f(P, [[a + sg * 0.03, bm - vw, vy - 0.22], [a + sg * 0.03, bm + vw, vy - 0.22], [a + sg * 0.03, bm + vw, vy + 0.22], [a + sg * 0.03, bm - vw, vy + 0.22]], [sg, 0, 0], dark, 1);
    }
  });
  // eave soffits & fascia (only the two eave sides)
  const lo0 = ye0 - 0.17, lo1 = ye1 - 0.17;
  if (ov[0] > 0.01) { f(P, [[A0, B0, lo0], [A1, B0, lo0], [A1, B0, ye0 + 0.02], [A0, B0, ye0 + 0.02]], [0, -1, 0], fas, 4); }
  if (ov[1] > 0.01) { f(P, [[A1, B1, lo1], [A0, B1, lo1], [A0, B1, ye1 + 0.02], [A1, B1, ye1 + 0.02]], [0, 1, 0], fas, 4); }
  return { top: yr, at: (u, v) => { const b = alongU ? v : u; return y + p * Math.min(b - b0, b1 - b); } };
}

/* shed porch roof with a ceiling 0.2 below, closed by fascia on the three open sides */
function shedRoof(kit, F, { ua, ub, vw, ve, yw, ye, mat, col, ceil, fas, both, sides = true }) {
  const P = kit.B.plain, t = 0.2;
  face(mat, F, [[ua, ve, ye], [ub, ve, ye], [ub, vw, yw], [ua, vw, yw]], [0, -1, 1], col, 2.4, both);
  face(P, F, [[ua, ve, ye - t], [ub, ve, ye - t], [ub, vw, yw - t], [ua, vw, yw - t]], [0, 0, -1], ceil, 4);
  face(P, F, [[ua, ve, ye - t], [ub, ve, ye - t], [ub, ve, ye + 0.02], [ua, ve, ye + 0.02]], [0, -1, 0], fas, 4);
  if (sides) for (const [u, sg] of [[ua, -1], [ub, 1]]) face(P, F, [[u, ve, ye - t], [u, vw, yw - t], [u, vw, yw + 0.02], [u, ve, ye + 0.02]], [sg, 0, 0], fas, 4);
  return (v) => yw - t + (ye - yw) * (vw - v) / (vw - ve); // ceiling height at v
}

/* recessed sectional garage door in a plain wall (front face at v, faces the street) */
function garageFront(kit, F, a, b, v, Hg, col, doorCol) {
  const B = kit.B, w = b - a, dw = w > 5 ? w - 1.0 : w - 0.9, da = (a + b) / 2 - dw / 2, db = da + dw, dh = 2.15, rec = 0.14;
  F.wall(B.plain, a, v, da, v, 0, Hg, col, 4, 4);
  F.wall(B.plain, db, v, b, v, 0, Hg, col, 4, 4);
  F.wall(B.plain, da, v, db, v, dh, Hg, col, 4, 4);
  F.wall(B.plain, da, v, da, v + rec, 0, dh, col, 4, 4);
  F.wall(B.plain, db, v + rec, db, v, 0, dh, col, 4, 4);
  F.under(B.plain, da, db, v, v + rec, dh, col);
  F.wall(B.door, da, v + rec, db, v + rec, 0.02, dh, doorCol, dw > 3 ? dw / 2 : dw, dh);
}

const SPANISH = ["#DCC8A4", "#E2CFB2", "#CFB48C", "#D9BC9E", "#E4D8C0", "#CDAA88", "#D6C2A0"];
const CRACKER = ["#E4E0D4", "#D9D5C2", "#C9D3C3", "#D9CFAE", "#C6CED2", "#E0D2C0"];
const SHUTTER = ["#3E5A4E", "#2F4256", "#5A3A30", "#2D3036", "#5E7E80", "#6A5232"];
const TRIM = ["#E8E4DA", "#DCD6C8", "#F0ECE2"];
const HEDGE = ["#3B5A30", "#456636", "#365230"];

/* q: the raw R() draws the city generator spends on a house (layout stays stable), o: {skirt}, PAL: shared palettes */
export function suburbHouse(kit, F, W, D, q, o, PAL) {
  const B = kit.B, solid = [], platforms = [];
  let seed = 0x9E3779B9; for (const x of q) seed = Math.imul(seed ^ ((x * 4294967296) >>> 0), 0x85EBCA6B) ^ (seed >>> 13);
  const r = rng(seed), pick = (a) => a[(r() * a.length) | 0];
  const FH = 3.2;
  // Terrain height relative to the house frame origin F.o[1]: lets yard features (driveway, walk,
  // fences, shrubs, AC pad, pool) follow the natural sloped lawn instead of sitting on a giant wall.
  const yLocal = (u, v) => {
    if (!o.terrainY) return 0;
    const p = F.p(u, v, 0);
    return o.terrainY(p[0], p[2]) - F.o[1];
  };
  const localSkirt = (u0, u1, v0, v1) => {
    if (!o.terrainY) return o.skirt || 0;
    let lo = 0;
    for (const u of [u0, (u0 + u1) / 2, u1]) for (const v of [v0, (v0 + v1) / 2, v1]) lo = Math.min(lo, yLocal(u, v));
    return lo < -0.04 ? -lo + 0.8 : 0;
  };
  const porchSkirt = (a, b, va, vb) => {
    const d = localSkirt(a, b, va, vb);
    if (d > 0.05) F.box(B.concrete, null, a, b, va, vb, -d, 0, C("#7d7970"), null, 4, 4, "flr");
  };
  const slopedStrip = (mat, ua, ub, va, vb, col, s, endY) => {
    const segs = Math.max(2, Math.ceil((vb - va) / 2.5));
    const yv = (u, v) => {
      const t = (v - va) / Math.max(0.01, vb - va);
      const yl = yLocal(u, v) + 0.05;
      if (endY === null) return yl;
      const y0 = yLocal(u, va) + 0.05;
      const y1 = Math.max(endY, yLocal(u, vb) + 0.05);
      return Math.max(yl, y0 + (y1 - y0) * t);
    };
    const edgeCol = col.clone().multiplyScalar(0.78);
    for (let i = 0; i < segs; i++) {
      const vA = va + (vb - va) * i / segs, vB = va + (vb - va) * (i + 1) / segs;
      const y00 = yv(ua, vA), y10 = yv(ub, vA), y11 = yv(ub, vB), y01 = yv(ua, vB);
      face(mat, F, [[ua, vA, y00], [ub, vA, y10], [ub, vB, y11]], [0, 0, 1], col, s);
      face(mat, F, [[ua, vA, y00], [ub, vB, y11], [ua, vB, y01]], [0, 0, 1], col, s);
      face(mat, F, [[ua, vB, y01 - 0.25], [ua, vA, y00 - 0.25], [ua, vA, y00], [ua, vB, y01]], [-1, 0, 0], edgeCol, s);
      face(mat, F, [[ub, vA, y10 - 0.25], [ub, vB, y11 - 0.25], [ub, vB, y11], [ub, vA, y10]], [1, 0, 0], edgeCol, s);
      if (i === 0) face(mat, F, [[ua, vA, y00 - 0.25], [ub, vA, y10 - 0.25], [ub, vA, y10], [ua, vA, y00]], [0, -1, 0], edgeCol, s);
      if (i === segs - 1) face(mat, F, [[ub, vB, y11 - 0.25], [ua, vB, y01 - 0.25], [ua, vB, y01], [ub, vB, y11]], [0, 1, 0], edgeCol, s);
    }
  };

  // ---- archetype & palette ----
  const xs = r();
  const style = xs < 0.3 ? "ranch" : xs < 0.54 ? "colonial" : xs < 0.8 ? "spanish" : "cracker";
  const fl = style === "colonial" ? 2 : style === "spanish" && r() < 0.4 ? 2 : 1;
  const H = fl === 2 ? 2 * FH : 3.45;
  const siding = style === "cracker" ? true : style === "spanish" ? false : r() < 0.5;
  const wallM = siding ? B.siding : B.stucco, tw = siding ? 8 : 16, th = siding ? 2 * FH : 4 * FH;
  const wall = C(style === "spanish" ? pick(SPANISH) : style === "cracker" ? pick(CRACKER) : PAL.house[(q[1] * PAL.house.length) | 0]);
  const trim = C(pick(TRIM)), soff = trim.clone().multiplyScalar(0.92), shutter = C(pick(SHUTTER));
  const hedge = C(pick(HEDGE), r() * 0.15), concrete = C("#BDB7AC", r() * 0.08);

  // ---- footprint (window-safe sizes: centred 4 m bays leave no cut windows) ----
  const margin = 0.7, avail = W - 2 * margin, rem = 0.85 + r() * 0.45;
  const garage = style !== "cracker", wing = garage && fl === 2;
  const side = style === "cracker" ? 3.2 : 0;
  const fits = (n, g) => 4 * n + rem + g + side <= avail;
  const n = fits(3, garage ? 3.4 : 0) && r() < 0.6 ? 3 : 2;
  const GW = !garage ? 0 : fits(n, 5.6) && r() < 0.65 ? 5.6 : fits(n, 3.4) ? 3.4 : 0;
  const bw = 4 * n + rem, bd = r() < 0.5 ? 8.9 + r() * 0.4 : 10.8 + r() * 1.4;
  const gLeft = q[5] < 0.5, TW = bw + GW, slack = Math.max(0, avail - TW - side);
  const x0 = margin + (gLeft ? side : 0) + slack * (0.35 + r() * 0.3);
  const u0 = gLeft ? x0 + GW : x0, u1 = u0 + bw, gu0 = gLeft ? x0 : u1, gu1 = gu0 + GW;
  const porch = style === "cracker" ? "full" : style === "colonial" ? "portico" : style === "spanish" ? "loggia" : r() < 0.5 ? "shed" : "stoop";
  const pd = { full: 2.4, shed: 2.3, portico: 1.8, loggia: 1.9, stoop: 1.1 }[porch];
  let v0 = Math.max(3.2, pd + 1.6) + r() * 1.2;
  if (v0 + bd > D - 2.5) v0 = Math.max(pd + 1.0, D - 2.5 - bd);
  const v1 = v0 + bd, s = bayShift(bw);
  // door between two window bays (nearest the garage / centre)
  const bays = []; for (let k = 1; k < n; k++) bays.push(u0 + s + 4 * k);
  const bk = n === 2 ? bays[0] : gLeft ? bays[0] : bays[bays.length - 1];
  const du = bk - (siding ? 0.125 : 0);

  // ---- main body ----
  const inBody = GW > 0 && !wing;
  const bU0 = inBody ? Math.min(u0, gu0) : u0, bU1 = inBody ? Math.max(u1, gu1) : u1;
  F.skirt(B.concrete, bU0, bU1, v0, v1, localSkirt(bU0, bU1, v0, v1));
  const yb = style === "cracker" ? 0.5 : 0;
  if (yb > 0) { const lat = C("#5c5246"); F.box(B.plain, null, u0, u1, v0, v1, 0, yb, lat, null, 2, 2); }
  facade(F, wallM, u0, v0, u1, v0, yb, H, wall, tw, th);
  facade(F, wallM, u1, v1, u0, v1, yb, H, wall, tw, th);
  if (!(inBody && !gLeft)) facade(F, wallM, u1, v0, u1, v1, yb, H, wall, tw, th);
  if (!(inBody && gLeft)) facade(F, wallM, u0, v1, u0, v0, yb, H, wall, tw, th);
  solid.push([bU0, bU1, v0, v1, H]);
  const doorCol = C("#F2EEE6", r() * 0.08);
  let gv0 = v0;
  if (inBody) {
    // garage under the main roof, flush with the front
    garageFront(kit, F, gu0, gu1, v0, H, wall, doorCol);
    F.wall(B.plain, gu1, v1, gu0, v1, 0, H, wall, 4, 4);
    if (gLeft) F.wall(B.plain, gu0, v1, gu0, v0, 0, H, wall, 4, 4); else F.wall(B.plain, gu1, v0, gu1, v1, 0, H, wall, 4, 4);
  } else if (wing) {
    // one-storey garage wing beside the house with a street-facing gable
    const Hg = 2.85, gd = 6.6; gv0 = v0 + 0.4 + r() * 0.8; const gv1 = gv0 + gd;
    F.skirt(B.concrete, gu0, gu1, gv0, gv1, localSkirt(gu0, gu1, gv0, gv1));
    garageFront(kit, F, gu0, gu1, gv0, Hg, wall, doorCol);
    F.wall(B.plain, gu1, gv1, gu0, gv1, 0, Hg, wall, 4, 4);
    if (gLeft) F.wall(B.plain, gu0, gv1, gu0, gv0, 0, Hg, wall, 4, 4); else F.wall(B.plain, gu1, gv0, gu1, gv1, 0, Hg, wall, 4, 4);
    const rm = style === "spanish" ? B.tile : B.shingle;
    gableRoof(kit, F, { u0: gu0, u1: gu1, v0: gv0, v1: gv1, y: Hg, p: 0.5, alongU: false, mat: rm, col: C("#ffffff"), endCol: wall, soff, fas: trim, ov: gLeft ? [0.4, 0] : [0, 0.4], rake: [0.3, 0.3] });
    solid.push([gu0, gu1, gv0, gv1, Hg]);
  }

  // ---- main roof ----
  let roof, rtop;
  const roofMat = style === "spanish" ? B.tile : style === "cracker" ? B.metal : style === "ranch" && !siding && r() < 0.3 ? B.tile : B.shingle;
  const roofCol = roofMat === B.tile ? C(pick(["#ffffff", "#F2DCC8", "#E4C2A4"])) : roofMat === B.metal ? C(pick(["#ffffff", "#D2DADC", "#BFAE9A"])) : C(pick(["#ffffff", "#DCD4CA", "#BCC4CC", "#CDBCAA"]));
  const both = roofMat === B.metal;
  if (style === "cracker") {
    roof = gableRoof(kit, F, { u0: bU0, u1: bU1, v0, v1, y: H, p: 0.8, alongU: true, mat: roofMat, col: roofCol, endCol: wall, soff, fas: trim, ov: [0, 0.4], rake: [0.35, 0.35], both });
  } else if (style === "colonial" || (style === "ranch" && r() < 0.45)) {
    roof = gableRoof(kit, F, { u0: bU0, u1: bU1, v0, v1, y: H, p: style === "colonial" ? 0.58 : 0.45, alongU: true, mat: roofMat, col: roofCol, endCol: wall, soff, fas: trim, ov: [0.42, 0.42], rake: [0.3, 0.3] });
  } else {
    roof = hipRoof(kit, F, { u0: bU0, u1: bU1, v0, v1, y: H, p: style === "spanish" ? 0.34 : 0.42, ov: style === "spanish" ? 0.38 : 0.45, mat: roofMat, col: roofCol, soff, fas: trim });
  }
  rtop = roof.top;
  // plumbing vent stack sitting on the roof plane, and a chimney on colonials
  { const vu = u0 + bw * (0.3 + r() * 0.4), vv = v0 + bd * 0.7, ry = roof.at(vu, vv); F.box(B.plain, B.plain, vu, vu + 0.12, vv, vv + 0.12, H - 0.3, ry + 0.38, C("#3a3c3e"), null, 4, 4); }
  if (style === "colonial" && r() < 0.6) {
    const cu = gLeft ? u1 - 1.6 : u0 + 0.8, vm = (v0 + v1) / 2;
    F.box(B.plain, B.plain, cu, cu + 0.85, vm - 0.35, vm + 0.35, H - 0.3, rtop + 0.7, C("#8E5E4C"), C("#3a3430"), 4, 4);
  }

  // ---- porch / entry ----
  const deckY = porch === "stoop" ? 0.15 : 0.2;
  const post = (u, v, y1, c, w = 0.16) => { F.box(B.plain, null, u - w / 2, u + w / 2, v - w / 2, v + w / 2, deckY, y1, c, null, 4, 4); solid.push([u - w / 2, u + w / 2, v - w / 2, v + w / 2, y1]); };
  const deck = (a, b, vf, mat, c) => { porchSkirt(a, b, vf, v0); F.box(mat, mat, a, b, vf, v0, 0, deckY, c, c, 4, 4, "flr"); platforms.push([a, b, vf, v0, deckY]); };
  const steps = (u, vf, w) => { porchSkirt(u - w / 2, u + w / 2, vf - 0.36, vf); F.box(B.concrete, B.concrete, u - w / 2, u + w / 2, vf - 0.36, vf, 0, deckY / 2, concrete, concrete, 4, 4, "flr"); platforms.push([u - w / 2, u + w / 2, vf - 0.36, vf, deckY / 2]); };
  let pa = du - 1, pb = du + 1, front = v0 - pd;
  if (porch === "full") {
    pa = u0; pb = u1;
    const ve = v0 - pd - 0.25, ye = H - (pd + 0.25) * 0.26;
    deck(pa, pb, front, B.wood, C("#A08468"));
    const ceil = shedRoof(kit, F, { ua: bU0 - 0.35, ub: bU1 + 0.35, vw: v0, ve, yw: H, ye, mat: roofMat, col: roofCol, ceil: trim, fas: trim, both });
    const np = Math.max(2, Math.round((pb - pa) / 2.6) + 1), pv = front + 0.12;
    const pus = []; for (let i = 0; i < np; i++) pus.push(pa + 0.12 + (pb - pa - 0.24) * i / (np - 1));
    for (const u of pus) post(u, pv, ceil(pv), trim);
    // top rail between posts, open at the steps
    for (let i = 0; i < np - 1; i++) {
      const a = pus[i] + 0.08, b = pus[i + 1] - 0.08;
      const segs = du > a && du < b ? [[a, du - 0.7], [du + 0.7, b]] : [[a, b]];
      for (const [x, y] of segs) if (y - x > 0.3) { F.box(B.plain, B.plain, x, y, pv - 0.04, pv + 0.04, 0.86, 0.94, trim, trim, 4, 4, "fb"); }
    }
    steps(du, front, 1.5);
  } else if (porch === "shed") {
    pa = u0 + 0.25; pb = u1 - 0.25;
    const ve = v0 - pd - 0.25, yw = H - 0.45 * 0.42 - 0.14, ye = yw - 0.42;
    deck(pa, pb, front, B.concrete, concrete);
    const ceil = shedRoof(kit, F, { ua: pa - 0.15, ub: pb + 0.15, vw: v0, ve, yw, ye, mat: roofMat, col: roofCol, ceil: trim, fas: trim });
    const pv = front + 0.12, np = Math.max(2, Math.round((pb - pa) / 3.2) + 1);
    for (let i = 0; i < np; i++) post(pa + 0.12 + (pb - pa - 0.24) * i / (np - 1), pv, ceil(pv), trim);
    steps(du, front, 1.6);
  } else if (porch === "portico") {
    pa = du - 1.35; pb = du + 1.35;
    deck(pa, pb, front, B.concrete, concrete);
    gableRoof(kit, F, { u0: pa, u1: pb, v0: front, v1: v0, y: 3.02, p: 0.55, alongU: false, mat: roofMat, col: roofCol, endCol: trim, soff, fas: trim, ov: [0.18, 0.18], rake: [0.2, 0], ends: [true, false] });
    F.box(B.plain, null, pa, pb, front, front + 0.22, 2.78, 3.02, trim, null, 4, 4, "fb"); F.under(B.plain, pa, pb, front, front + 0.22, 2.78, trim);
    post(pa + 0.12, front + 0.12, 2.78, trim, 0.22); post(pb - 0.12, front + 0.12, 2.78, trim, 0.22);
    rtop = Math.max(rtop, 3.02 + 1.35 * 0.55);
    steps(du, front, 1.6);
  } else if (porch === "loggia") {
    pa = du - 1.8; pb = du + 1.8;
    deck(pa, pb, front, B.concrete, C("#B07A5E"));
    const yw = fl === 2 ? 3.18 : H - 0.38 * 0.34 - 0.12, ye = yw - 0.38;
    const ceil = shedRoof(kit, F, { ua: pa - 0.2, ub: pb + 0.2, vw: v0, ve: front - 0.3, yw, ye, mat: B.tile, col: roofCol, ceil: wall, fas: wall });
    post(pa + 0.2, front + 0.2, ceil(front + 0.2), wall, 0.36); post(pb - 0.2, front + 0.2, ceil(front + 0.2), wall, 0.36);
    steps(du, front, 1.6);
  } else {
    pa = du - 1.0; pb = du + 1.0;
    deck(pa, pb, front, B.concrete, concrete);
    steps(du, front, 1.4);
  }

  // ---- shutters on stucco fronts (skipping the windows flanking the door) ----
  if (!siding && style !== "spanish" && r() < 0.75) {
    for (let f = 0; f < fl; f++) for (let k = 0; k < n; k++) {
      const b0 = u0 + s + 4 * k, mid = b0 + 2;
      if (f === 0 && Math.abs(mid - du) < 2.6) continue;
      if (f === 0 && porch === "full") continue;
      const y0 = f * FH + 0.55, y1 = f * FH + 2.38;
      for (const [a, b] of [[b0 + 0.3, b0 + 0.72], [b0 + 3.28, b0 + 3.7]]) face(B.plain, F, [[a, v0 - 0.04, y0], [b, v0 - 0.04, y0], [b, v0 - 0.04, y1], [a, v0 - 0.04, y1]], [0, -1, 0], shutter, 1);
    }
  }

  // High grows its hedges: a row of shrubs round a dark core
  const plantRow = (a, b, v, y, s, y0, y1) => {
    const n = Math.ceil((b - a) / .56);
    for (let i = 0; i < n; i++) { const u = a + (b - a) * (i + .5) / n, p = F.p(u, v, y(u)); kit.shrubs.push({ x: p[0], y: p[1], z: p[2], a: i * 2.4 + a, s: s * (1 + .08 * Math.sin(i * 14 + a)), c: i % 4 ? 0xd1df99 : 0x9fcb9a }); }
    F.box(B.plain, B.plain, a + .2, b - .2, v - .13, v + .13, y0, y1, C("#26391f"), null, 3, 3);
  };
  // ---- foundation shrubs either side of the entry ----
  if (porch !== "full" && porch !== "shed") {
    const hh = 0.55 + r() * 0.2;
    for (const [a, b] of [[u0 + 0.35, pa - 0.45], [pb + 0.45, u1 - 0.35]]) if (b - a > 0.9) {
      const y0 = Math.min(0, yLocal(a, v0 - 0.8), yLocal(b, v0 - 0.8)) - 0.15;
      if (GFX.hd) plantRow(a, b, v0 - 0.46, (u) => Math.min(0, yLocal(u, v0 - 0.46)) - .1, hh * 1.15, y0, hh - .3);
      else F.box(B.plain, B.plain, a, b, v0 - 0.8, v0 - 0.12, y0, hh, hedge, hedge.clone().multiplyScalar(1.1), 3, 3, "flr");
    }
  }

  // ---- driveway, walkway, mailbox ----
  const dA = garage && GW ? gu0 + 0.2 : gLeft ? Math.max(0.5, u0 - 3.0) : u1 + 0.25;
  const dB = garage && GW ? gu1 - 0.2 : gLeft ? u0 - 0.25 : Math.min(W - 0.5, u1 + 3.0);
  const dEnd = garage && GW ? gv0 : v0 + bd * 0.55;
  const dc = garage && GW ? concrete : C("#B4A890", r() * 0.08);
  slopedStrip(B.concrete, dA, dB, 0, dEnd, dc, 3, garage && GW ? 0.04 : null);
  const wv1 = front - 0.36;
  if (wv1 > 0.2) slopedStrip(B.concrete, du - 0.6, du + 0.6, 0, wv1, concrete, 3, 0.045);

  // ---- front fence / garden wall / hedge inside the lot, gaps at walk & drive ----
  const fr = r();
  const kind = style === "cracker" ? (fr < 0.7 ? "picket" : null) : style === "spanish" ? (fr < 0.55 ? "wall" : null) : fr < 0.4 ? "hedge" : null;
  if (kind) {
    const fh = kind === "picket" ? 0.75 : kind === "wall" ? 0.8 : 0.85, fv0 = 0.25, fv1 = kind === "picket" ? 0.31 : kind === "wall" ? 0.5 : 0.85;
    const fc = kind === "picket" ? trim : kind === "wall" ? wall : hedge, gaps = [[du - 0.95, du + 0.95], [Math.min(dA, dB) - 0.4, Math.max(dA, dB) + 0.4]].sort((a, b) => a[0] - b[0]);
    let a = 0.25; const segs = [];
    for (const [g0, g1] of gaps) { if (g0 > a) segs.push([a, g0]); a = Math.max(a, g1); }
    segs.push([a, W - 0.25]);
    for (const [x, y] of segs) if (y - x > 1.6) {
      const yl = yLocal((x + y) / 2, (fv0 + fv1) / 2);
      const yBot = Math.min(yLocal(x, fv0), yLocal(y, fv0), yl) - 0.25;
      const yTop = yl + fh;
      if (GFX.hd && kind === "hedge") plantRow(x, y, (fv0 + fv1) / 2, (u) => yLocal(u, .55) - .1, .98, yBot, yl + .4);
      else F.box(B.plain, B.plain, x, y, fv0, fv1, yBot, yTop, fc, kind === "wall" ? trim : fc, 3, 3, "fb");
      solid.push([x, y, fv0, fv1, yTop]);
    }
  }

  // ---- AC condenser on a pad behind the house ----
  { const au = gLeft ? u1 - 1.6 : u0 + 0.6, av = v1 + 0.25, m = C("#B4B6B2");
    if (av + 1 < D) {
      const yl = yLocal(au + 0.42, av + 0.47);
      F.box(B.concrete, B.concrete, au - 0.1, au + 1.0, av, av + 0.95, yl - 0.35, yl + 0.06, concrete, concrete, 4, 4);
      F.box(B.metal, B.plain, au, au + 0.85, av + 0.1, av + 0.85, yl + 0.06, yl + 0.91, m, C("#3a3c3e"), 2, 2);
      solid.push([au, au + 0.85, av + 0.1, av + 0.85, yl + 0.91]);
    } }

  // ---- backyard pool ----
  let pool = null;
  if (D - v1 > 7.2 && r() < 0.55) {
    const pw = Math.min(bw - 2, 6 + r() * 2), pu = u0 + (bw - pw) / 2, pv = v1 + 2.4, pl = Math.min(3.6 + r() * 0.8, D - pv - 1.2);
    pool = { u0: pu, u1: pu + pw, v0: pv, v1: pv + pl };
    const pu0 = pool.u0 - 0.5, pu1 = pool.u1 + 0.5, pv0 = pool.v0 - 1.2, pv1 = pool.v1 + 0.5;
    const pyMin = Math.min(yLocal(pu0, pv0), yLocal(pu1, pv0), yLocal(pu0, pv1), yLocal(pu1, pv1));
    const pyMax = Math.max(yLocal(pu0, pv0), yLocal(pu1, pv0), yLocal(pu0, pv1), yLocal(pu1, pv1));
    const pTop = pyMax + 0.14;
    F.box(B.concrete, B.concrete, pu0, pu1, pv0, pv1, pyMin - 0.4, pTop, C("#CEC6B8"), C("#CEC6B8"), 4, 4);
    F.top(B.water, pool.u0, pool.u1, pool.v0, pool.v1, pTop + 0.04, C("#ffffff"), 4);
    platforms.push([pu0, pu1, pv0, pv1, pTop]);
    pool.y = pTop + 0.04;   // the water surface, for swimming (world.waterAt)
  }

  return {
    h: rtop, pool, yard: true, solid, platforms,
    doors: [{ u: du, v: v0, kind: "house", name: "House", u0, u1, depth: bd, face: siding ? "siding" : "stucco", ws: u0 + s }]
  };
}
