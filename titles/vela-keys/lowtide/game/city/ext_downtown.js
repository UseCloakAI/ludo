/* Downtown exteriors (towers, mid-rise offices, the Pier 9 parking garage, the Vela Keys PD
   precinct). Frame space: u along the street front, v into the lot (v < 0 is the sidewalk side),
   y up. Floors are 3.5 m so every facade wall starts on a multiple of 3.5 (texture rows line up),
   every piece sits on something (no floating parts), and anything that would share a plane with
   another face is pushed off it by >= 0.1 m (no z-fighting). */
import * as THREE from "three";
import { emit } from "./build.js?v=dev";

const C = (h, k = 0) => new THREE.Color(h).multiplyScalar(1 - k);
const pick = (R, a) => a[(R() * a.length) | 0];
const sign = (kit, name) => Math.max(0, kit.signs.index(name));
const title = (s) => s.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
const FL = 3.5;
const snapF = (y) => Math.max(FL, Math.round(y / FL) * FL);

const GLASS = ["#B8C2CC", "#9FB0C2", "#929EA8", "#C2C4C6", "#A6BCC0"];
const STONE = ["#CEC6B4", "#C2BAA8", "#D6CFC2", "#B8B0A0", "#D4C4A8"];
const LIME = ["#CFC6B4", "#C2B8A6", "#D6CCBA", "#B9B4AA"];
const CONC = ["#E2DCD0", "#D6D2CA", "#E8E0CE"];
const ROOF = C("#5c5e62");

/* The city's shared R stream also drives placement in world.js, so these builders burn exactly the
   R() calls the previous versions made (keeping the whole city layout identical) and take their new
   variety from a local PRNG seeded off those draws. */
const mulberry = (a) => () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
function tap(R) { const vals = []; const r = () => { const x = R(); vals.push(x); return x; }; r.local = () => mulberry(((vals[0] || 0.5) * 2147483647) ^ (vals.length * 7919) ^ (((vals[vals.length - 1] || 0.25) * 1e9) | 0)); return r; }
function burnClutter(r) { const n = 1 + ((r() * 3) | 0); for (let i = 0; i < n * 6; i++) r(); }
const posSeed = (F) => mulberry(((F.o[0] * 73856093) ^ (F.o[2] * 19349663)) | 0);

// open-topped parapet ring (4 strips, 16 quads). Front/back strips carry their own end faces.
export function ring(kit, F, u0, u1, v0, v1, y, h, t, col) {
  const P = kit.B.plain;
  F.box(P, P, u0, u1, v0, v0 + t, y, y + h, col, col, 8, 8);
  F.box(P, P, u0, u1, v1 - t, v1, y, y + h, col, col, 8, 8);
  F.box(P, P, u0, u0 + t, v0 + t, v1 - t, y, y + h, col, col, 8, 8, "lr");
  F.box(P, P, u1 - t, u1, v0 + t, v1 - t, y, y + h, col, col, 8, 8, "lr");
}

// sloped deck between (v0, y0) and (v1, y1): top, underside and both edges
export function ramp(B, F, u0, u1, v0, v1, y0, y1, th, col) {
  const len = Math.hypot(v1 - v0, y1 - y0), up = [0, 1, 0], uv = [[0, 0], [(u1 - u0) / 4, 0], [(u1 - u0) / 4, len / 4], [0, len / 4]];
  const s = (y1 - y0) / len, c = (v1 - v0) / len, nn = F.d(0, -s), n = [nn[0], c, nn[2]];
  emit(B, F.p(u0, v0, y0), F.p(u1, v0, y0), F.p(u1, v1, y1), F.p(u0, v1, y1), n, uv, col);
  emit(B, F.p(u0, v1, y1 - th), F.p(u1, v1, y1 - th), F.p(u1, v0, y0 - th), F.p(u0, v0, y0 - th), [-n[0], -n[1], -n[2]], uv, col, 0.75, 0.75);
  const sUV = [[0, 0], [len / 4, 0], [len / 4, 0.2], [0, 0.2]];
  emit(B, F.p(u0, v1, y1 - th), F.p(u0, v0, y0 - th), F.p(u0, v0, y0), F.p(u0, v1, y1), F.d(-1, 0), sUV, col);
  emit(B, F.p(u1, v0, y0 - th), F.p(u1, v1, y1 - th), F.p(u1, v1, y1), F.p(u1, v0, y0), F.d(1, 0), sUV, col);
  void up;
}

/* ---------------- high-rise tower (also the ASHBY TIDEWATER landmark) ---------------- */
export function tower(kit, F, W, D, R0, o = {}) {
  const r = tap(R0), H0 = o.h || 40 + r() * 90;
  r(); r(); r(); r();
  if ((H0 > 75 ? H0 * (0.55 + r() * 0.15) : H0) < H0) r();
  burnClutter(r); if (r() >= 0.5) r();
  const R = r.local();
  const B = kit.B, land = !!o.name, sk = o.skirt || 0;
  // 0 glass curtain wall, 1 punched limestone, 2 banded concrete, 3 landmark (glass + stone piers)
  const sr = R(), style = land ? 3 : sr < 0.5 ? 0 : sr < 0.8 ? 1 : 2;
  const stone = C(pick(R, STONE)), stoneDk = stone.clone().multiplyScalar(0.82);
  let shB, shCol, shTw = 16;
  if (style === 0) { shB = R() < 0.5 ? B.office_dark : B.office; shCol = C(pick(R, GLASS)); shTw = 12; }
  else if (style === 1) { shB = B.deco; shCol = C(pick(R, LIME)); }
  else if (style === 2) { shB = B.concrete_wall; shCol = C(pick(R, CONC)); }
  else { shB = B.office; shCol = C("#9DB8C0"); shTw = 12; }
  const podB = style === 2 ? B.concrete_wall : B.deco;
  const P = land ? 14 : R() < 0.5 ? 7 : 10.5;
  const H = P + snapF(H0 - P);

  // podium: double-height lobby glazing, stone band, podium floors
  F.skirt(B.concrete, 0, W, 0, D, sk);
  F.wall(B.shop, 0, 0, W, 0, 0, 4.5, stone, 16, 4.5);
  F.wall(B.plain, 0, 0, W, 0, 4.5, 7, stoneDk, 8, 8);
  if (P > 7) F.wall(podB, 0, 0, W, 0, 7, P, stone);
  F.wall(podB, W, 0, W, D, 0, P, stone); F.wall(podB, W, D, 0, D, 0, P, stone); F.wall(podB, 0, D, 0, 0, 0, P, stone);
  F.top(B.roof, 0, W, 0, D, P, C("#6a6660"));
  // cantilevered entrance canopy (stays inside the 1 m street envelope; no posts)
  const cw = land ? Math.min(9, W * 0.32) : Math.min(6, W * 0.28), canCol = C(land ? "#2a3a3c" : pick(R, ["#2f3236", "#3c3a36", "#24343c"]));
  F.box(B.plain, B.plain, W / 2 - cw, W / 2 + cw, -0.95, 0, 3.85, 4.2, canCol, canCol, 8, 8, "f");
  F.under(B.plain, W / 2 - cw, W / 2 + cw, -0.95, 0, 3.85, canCol);
  if (land) F.sign3D(B.signs, B.plain, kit, sign(kit, o.name), W / 2 - 6, W / 2 + 6, -0.3, 4.6, 6.6, C("#ffffff"));

  // tiers (setbacks), each footprint >= 9 m square
  const nT = land ? 3 : H > 100 ? 3 : H > 68 ? 2 : 1;
  const breaks = nT === 3 ? [0.5 + R() * 0.08, 0.76 + R() * 0.06] : nT === 2 ? [0.58 + R() * 0.15] : [];
  const ys = [P, ...breaks.map((f) => P + snapF((H - P) * f)), H];
  let a0 = R() < 0.35 && !land ? 0.8 : 1.6 + R() * 1.4, l0 = 1.6 + R() * 1.6;     // front / side setbacks
  let x0 = l0, x1 = W - l0, z0 = a0, z1 = D - (1.6 + R() * 1.4);
  const fit = () => { if (x1 - x0 < 9) { const m = (x0 + x1) / 2; x0 = m - 4.5; x1 = m + 4.5; } if (z1 - z0 < 9) { const m = (z0 + z1) / 2; z0 = m - 4.5; z1 = m + 4.5; } };
  fit();
  // podium parapet only where a terrace is visible from the street
  if (z0 >= 1.4) F.box(B.plain, B.plain, 0, W, 0, 0.35, P, P + 0.9, stoneDk, stoneDk, 8, 8, "flr");
  const tiers = [];
  for (let i = 0; i < ys.length - 1; i++) {
    if (i > 0) { const d = 2 + R() * 1.6; x0 += d; x1 -= d; z0 += d; z1 -= d * 0.8; fit(); }
    const last = i === ys.length - 2;
    F.box(shB, last ? null : B.roof, x0, x1, z0, z1, ys[i], ys[i + 1], shCol, ROOF, shTw, 14);
    tiers.push([x0, x1, z0, z1, ys[i], ys[i + 1]]);
    // landmark: stone corner piers run up every tier
    if (land) for (const [pu, pv, f] of [[x0, z0, "fl"], [x1, z0, "fr"], [x0, z1, "bl"], [x1, z1, "br"]]) {
      F.box(B.plain, B.plain, pu - 0.7, pu + 0.7, pv - 0.7, pv + 0.7, ys[i], ys[i + 1] + 0.6, stone, stone, 8, 8, f);
    }
  }
  // cornice / coping over the top tier
  const glassy = style === 0 || style === 3, co = glassy ? 0.18 : 0.38, ch = glassy ? 0.6 : 0.9;
  const coCol = glassy ? C("#7c8286") : stone;
  F.box(B.plain, B.plain, x0 - co, x1 + co, z0 - co, z1 + co, H, H + ch, coCol, C("#6a6660"), 8, 8);
  const Y = H + ch, tw = x1 - x0, td = z1 - z0;
  let top = Y;
  const mast = (u, v, y, h) => {
    F.box(B.plain, null, u - 0.2, u + 0.2, v - 0.2, v + 0.2, y, y + h, C("#b2b4b8"), null, 8, 8);
    F.box(B.lamp, B.lamp, u - 0.3, u + 0.3, v - 0.3, v + 0.3, y + h, y + h + 0.6, C("#ff3a28"), C("#ff3a28"), 4, 4);
    return y + h + 0.6;
  };
  if (land) {
    // stepped deco crown + spire with aviation beacon, name lightbox on the top tier
    let cu0 = x0 + 1.2, cu1 = x1 - 1.2, cv0 = z0 + 1.2, cv1 = z1 - 1.2, y = Y;
    for (const h of [6, 5, 4]) {
      F.box(B.deco, B.roof, cu0, cu1, cv0, cv1, y, y + h, stone, C("#7a7468"), 16, 14);
      F.box(B.plain, B.plain, cu0 - 0.25, cu1 + 0.25, cv0 - 0.25, cv1 + 0.25, y + h - 0.5, y + h, stoneDk, stoneDk, 8, 8, "fblr");
      y += h; cu0 += 2.2; cu1 -= 2.2; cv0 += 2.2; cv1 -= 2.2;
    }
    top = mast((x0 + x1) / 2, (z0 + z1) / 2, y, 24);
    const sw = Math.min(tw - 3.2, 18), sh = sw / 4.2;
    F.sign3D(B.signs, B.plain, kit, sign(kit, o.name), (x0 + x1) / 2 - sw / 2, (x0 + x1) / 2 + sw / 2, z0 - 0.3, H - 1.2 - sh, H - 1.2, C("#ffffff"));
  } else {
    const crown = (R() * 4) | 0;
    const pin = Math.max(2.5, Math.min(tw, td) * 0.22);
    const pen = () => { F.box(B.metal, B.roof, x0 + pin, x1 - pin, z0 + pin + 0.6, z1 - pin, Y, Y + 4.2, C("#8e9294"), C("#5c5e62"), 8, 8); return Y + 4.2; };
    if (crown === 0) { const y = pen(); top = mast((x0 + x1) / 2, (z0 + z1) / 2 + 0.3, y, 8 + R() * 12); }
    else if (crown === 1) {
      const rise = Math.min(tw, td) * (0.3 + R() * 0.15);
      F.hip(B.plain, x0 + 0.2, x1 - 0.2, z0 + 0.2, z1 - 0.2, Y, rise, C(pick(R, ["#5E8A7A", "#4A5058", "#6c7a80"])));
      top = Y + rise;
    } else if (crown === 2) {
      F.box(B.glass, B.plain, x0 + 1.4, x1 - 1.4, z0 + 1.4, z1 - 1.4, Y, Y + 4.5, C("#ffffff"), C("#7a848c"), 8, 8);
      top = Y + 4.5;
    } else {
      F.box(podB, B.roof, x0 + 1.8, x1 - 1.8, z0 + 1.8, z1 - 1.8, Y, Y + 3.5, shCol, ROOF, 16, 14);
      F.box(B.metal, B.roof, x0 + pin + 1.5, x1 - pin - 1.5, z0 + pin + 1.5, z1 - pin - 1.5, Y + 3.5, Y + 6.5, C("#8e9294"), ROOF, 8, 8);
      top = Y + 6.5;
    }
  }
  void top;
  return { h: H, doors: [{ u: W / 2, v: 0, kind: "office", name: o.name ? title(o.name) : "Lobby", u0: 0, u1: W, depth: D, face: "shop", ws: 0 }] };
}

/* ---------------- mid-rise office block ---------------- */
export function office(kit, F, W, D, R0, o = {}) {
  const r = tap(R0), fl = 6 + ((r() * 9) | 0), k = r();
  r(); burnClutter(r);
  const R = r.local();
  const B = kit.B, H = fl * FL, sk = o.skirt || 0;
  const style = k < 0.35 ? "brick" : k < 0.65 ? "glass" : k < 0.85 ? "dark" : "conc";
  const facB = style === "brick" ? B.brick : style === "glass" ? B.office : style === "dark" ? B.office_dark : B.concrete_wall;
  const wall = C(style === "brick" ? pick(R, ["#A86854", "#986450", "#B48670", "#C0B6A6"]) : style === "conc" ? pick(R, CONC) : pick(R, GLASS));
  const base = C(style === "brick" ? pick(R, STONE) : style === "conc" ? "#9c978d" : pick(R, ["#3a3c40", "#4a4c50", "#8c8a84"]));
  F.skirt(B.concrete, 0, W, 0, D, sk);
  F.wall(B.shop, 0, 0, W, 0, 0, FL, base, 16, FL);
  F.wall(facB, 0, 0, W, 0, FL, H, wall, style === "glass" || style === "dark" ? 12 : 16);
  for (const [a, b, c, d] of [[W, 0, W, D], [W, D, 0, D], [0, D, 0, 0]]) F.wall(facB, a, b, c, d, 0, H, wall);
  // belt course over the storefronts, returning round both corners
  F.box(B.plain, B.plain, -0.2, W + 0.2, -0.25, 0.1, FL - 0.05, FL + 0.3, base, base, 8, 8, "flr");
  let yTop;
  if (style === "brick") {
    // brick piers at the corners + heavy stone cornice, striped awnings over the shops
    for (const [p0, p1, f] of [[-0.25, 0.75, "fl"], [W - 0.75, W + 0.25, "fr"]]) F.box(B.brick, null, p0, p1, -0.25, 0.1, FL + 0.3, H, wall.clone().multiplyScalar(0.9), null, 16, 14, f);
    F.slab(B.plain, B.plain, -0.45, W + 0.45, -0.6, D + 0.3, H, H + 0.9, base);
    yTop = H + 0.9;
    const aw = C(pick(R, ["#8E2A20", "#225042", "#22466A", "#B27E24", "#2C2E32"]));
    for (const [a, b] of [[0.8, W / 2 - 1.3], [W / 2 + 1.3, W - 0.8]]) if (b - a > 2.4) F.awning(B.awning, a, b, 0, 3.15, 0.9, 0.45, aw);
  } else {
    const deep = style === "conc";
    F.slab(deep ? B.concrete : B.plain, deep ? B.concrete : B.plain, deep ? -0.5 : -0.15, W + (deep ? 0.5 : 0.15), deep ? -0.6 : -0.2, D + (deep ? 0.4 : 0.15), H, H + (deep ? 1.2 : 0.6), deep ? C("#a8a298") : C("#7c8286"));
    yTop = H + (deep ? 1.2 : 0.6);
    const cc = C("#2f3236");
    F.box(B.plain, B.plain, W / 2 - 2.4, W / 2 + 2.4, -0.9, 0, 2.95, 3.2, cc, cc, 8, 8, "f");
    F.under(B.plain, W / 2 - 2.4, W / 2 + 2.4, -0.9, 0, 2.95, cc);
  }
  // mechanical penthouse held back from every edge
  if (W > 11 && D > 11) {
    const i = Math.max(2.6, W * 0.2), pu0 = i + R() * 1.5;
    F.box(B.metal, B.roof, pu0, Math.max(pu0 + 4, W - i - R() * 1.5), D * 0.35, D - 2.6, yTop, yTop + 3.2, C("#8e9294"), ROOF, 8, 8);
    if (style === "brick" && W > 14) F.box(B.concrete, B.roof, 1.6, 4.2, D - 4.6, D - 2, yTop, yTop + 1.4, C("#9c978d"), C("#6a6660"), 4, 4);
  }
  return { h: H + 0.9, doors: [{ u: W / 2, v: 0, kind: "office", name: "Lobby", u0: 0, u1: W, depth: D, face: "shop", ws: 0 }] };
}

/* ---------------- Pier 9 parking garage ---------------- */
export function garage(kit, F, W, D, R0, o = {}) {
  const R = posSeed(F);   // the old garage drew nothing from R0
  const B = kit.B, lv = 4, FH = 3, th = 0.35, sk = o.skirt || 0;
  const col = C(pick(R, ["#A6A196", "#9E9A90", "#B0AA9E"])), dk = col.clone().multiplyScalar(0.86);
  const acc = C(pick(R, ["#2E6D76", "#B27E24", "#8E3A2A", "#22466A"]));
  const T = 4.0;                                     // stair/elevator core, front-left corner
  const ru1 = W - 0.4, ru0 = ru1 - (W < 17 ? 4.4 : 5.2), rv0 = 3.6, rv1 = D - 3.6;  // ramp lane on the right
  F.skirt(B.concrete, 0, W, 0, D, sk);
  F.top(B.concrete, 0, W, 0, D, 0.05, dk);          // ground deck
  // decks with the ramp well cut out of the lane
  for (let k = 1; k <= lv; k++) {
    const y = k * FH;
    F.slab(B.concrete, B.concrete, 0, ru0, 0, D, y - th, y, col);
    F.box(B.concrete, B.concrete, ru0, W, 0, rv0, y - th, y, col, col, 4, 4, "fbr");
    F.box(B.concrete, B.concrete, ru0, W, rv1, D, y - th, y, col, col, 4, 4, "fbr");
    F.under(B.concrete, ru0, W, 0, rv0, y - th, col); F.under(B.concrete, ru0, W, rv1, D, y - th, col);
  }
  // stacked ramps, one per storey, rising away from the street
  for (let k = 0; k < lv; k++) ramp(B.concrete, F, ru0 + 0.12, ru1, rv0, rv1, k * FH + (k ? 0 : 0.05), (k + 1) * FH, th, dk);
  // spandrel barriers on every deck (single double-sided panel + cap), front-left skips the core
  const bh = 1.05, P = B.plain;
  for (let k = 1; k <= lv; k++) {
    const y = k * FH;
    F.wall(B.concrete, T, -0.06, W + 0.06, -0.06, y - th, y + bh, col, 4, 4);
    F.wall(B.concrete, W + 0.06, -0.06, W + 0.06, D + 0.06, y - th, y + bh, col, 4, 4);
    F.wall(B.concrete, W + 0.06, D + 0.06, -0.06, D + 0.06, y - th, y + bh, col, 4, 4);
    F.wall(B.concrete, -0.06, D + 0.06, -0.06, T, y - th, y + bh, col, 4, 4);
    F.top(P, T, W + 0.06, -0.06, 0.2, y + bh, dk); F.top(P, W - 0.2, W + 0.06, 0.2, D + 0.06, y + bh, dk);
    F.top(P, -0.06, W - 0.2, D - 0.2, D + 0.06, y + bh, dk); F.top(P, -0.06, 0.2, T, D - 0.2, y + bh, dk);
    // painted accent stripe on the street face
    F.wall(P, T, -0.12, W + 0.1, -0.12, y + bh - 0.28, y + bh - 0.08, acc, 8, 8);
  }
  // roof: drop barrier along the open ramp well
  F.box(P, P, ru0 - 0.1, ru0 + 0.12, rv0, rv1 - 2, lv * FH, lv * FH + bh, col, dk, 8, 8, "lrb");
  F.box(P, P, ru0 - 0.1, ru1, rv0 - 0.22, rv0, lv * FH, lv * FH + bh, col, dk, 8, 8, "fb");
  // columns: street face bays (lane opening kept clear) + back corners
  const cols = [ru0 - 0.5, W - 0.2];
  const n = Math.max(1, Math.round((ru0 - 0.5 - T) / 6.5));
  for (let i = 1; i < n; i++) cols.push(T + (ru0 - 0.5 - T) * i / n);
  for (const c of cols) F.box(B.concrete, null, c - 0.15, c + 0.3, -0.16, 0.3, 0, lv * FH + bh, col, null, 4, 4);
  for (const [c0, c1] of [[-0.16, 0.3], [W - 0.3, W + 0.16]]) F.box(B.concrete, null, c0, c1, D - 0.3, D + 0.16, 0, lv * FH + bh, col, null, 4, 4);
  // ground floor knee wall between the core and the vehicle entrance
  if (ru0 - 0.6 > T + 0.5) F.box(B.concrete, B.concrete, T, ru0 - 0.6, 0, 0.25, 0, 1.0, col, dk, 4, 4, "fb");
  // stair / elevator core with lightbox on top
  const cH = lv * FH + 3.4, coreCol = col.clone().lerp(acc, 0.35).multiplyScalar(1.08);
  F.box(B.concrete_wall, B.roof, -0.12, T, -0.12, T, 0, cH, coreCol, ROOF, 16, 14);
  F.sign3D(B.signs, B.plain, kit, sign(kit, "PIER 9"), 0.2, T - 0.3, -0.42, cH - 2.3, cH - 0.9, C("#ffffff"));
  // vehicle entrance: header sign + barrier gate lined up with the ramp lane
  F.sign3D(B.signs, B.plain, kit, sign(kit, "PIER 9"), ru0 + 0.4, ru1 - 0.4, -0.34, FH + 0.05, FH + bh - 0.05, C("#ffffff"));
  const gu = ru0 + 0.1, yel = C("#d8b030");
  F.box(P, P, gu, gu + 0.35, 1.2, 1.55, 0, 1.1, C("#2a2c30"), C("#2a2c30"), 4, 4);
  F.box(P, P, gu + 0.35, ru1 - 0.6, 1.3, 1.45, 0.95, 1.05, yel, yel, 4, 4, "fb");
  // roof: one lamp standard + painted stalls
  const Y = lv * FH;
  F.box(P, null, 1.4, 1.6, D - 1.6, D - 1.4, Y, Y + 4.6, C("#3a3c40"), null, 4, 4);
  F.box(B.lamp, B.lamp, 1.1, 2.4, D - 1.75, D - 1.25, Y + 4.6, Y + 4.85, C("#ffe0a8"), C("#3a3c40"), 4, 4);
  for (let u = T + 9; u < ru0 - 2; u += 9) {
    F.box(P, null, u - 0.1, u + 0.1, D - 0.55, D - 0.35, Y, Y + 4.6, C("#3a3c40"), null, 4, 4);   // behind the parked row
    F.box(B.lamp, B.lamp, u - 0.65, u + 0.65, D - 0.7, D - 0.3, Y + 4.6, Y + 4.85, C("#ffe0a8"), C("#3a3c40"), 4, 4);
  }
  /* What reads from the street: every level gets its own colour band (on the columns and the core) so the
     decks tell apart, painted stalls and a dashed drive aisle, parked cars, a row of strip lights under each
     deck, a clearance bar over the lane and a pay booth by the gate. Lines lift 12 mm off their deck. */
  const LV = ["#c0392b", "#2e6fb0", "#2f9a5a", "#d8a428", "#8a4ab0"].map((h) => C(h));
  const PAINT = ["#b8b4aa", "#2a2c30", "#7a1e1a", "#1f3a5a", "#d6d2c6", "#5a6a3a", "#8c8f94", "#3a2a22", "#b06a20", "#26484a"].map((h) => C(h));
  const line = C("#e6e2d6"), tyre = C("#141416"), glassC = C("#1e2a34");
  const car = (cu, v0, y) => {
    const pc = PAINT[(R() * PAINT.length) | 0], v1 = v0 + 4.2, back = R() < 0.5;
    F.box(P, null, cu - 0.78, cu + 0.78, v0 + 0.5, v1 - 0.5, y, y + 0.32, tyre, null, 8, 8);
    F.box(P, P, cu - 0.88, cu + 0.88, v0, v1, y + 0.32, y + 0.92, pc, pc, 8, 8);
    const c0 = back ? v0 + 1.3 : v0 + 1.0, c1 = back ? v1 - 1.0 : v1 - 1.3;
    F.box(P, P, cu - 0.74, cu + 0.74, c0, c1, y + 0.92, y + 1.36, glassC, pc, 8, 8);
  };
  const stalls = (y, front, k) => {
    const rows = front ? [[0.6, 5.4, 1.0], [D - 5.4, D - 0.6, D - 5.1]] : [[D - 5.4, D - 0.6, D - 5.1]];
    for (const [v0, v1, cv] of rows) for (let u = T + 1.5; u < ru0 - 1; u += 2.7) {
      F.top(P, u, u + 0.12, v0, v1, y + 0.012, line);
      if (u + 2.82 < ru0 - 0.8 && R() < 0.62 - k * 0.1) car(u + 1.41, cv, y);
    }
    if (D > 14) for (let u = T + 0.8; u < ru0 - 1.4; u += 2.4) F.top(P, u, u + 1.2, D / 2 - 0.06, D / 2 + 0.06, y + 0.012, line);   // the drive aisle
  };
  stalls(0.05, false, 0);
  for (let k = 1; k <= lv; k++) stalls(k * FH, true, k);
  for (let k = 0; k < lv; k++) {
    const b = k * FH + (k ? 1.3 : 1.25), lc = LV[k % LV.length];
    for (const c of cols) F.box(P, null, c - 0.19, c + 0.34, -0.2, 0.34, b, b + 0.5, lc, null, 8, 8);
    F.wall(P, 0.25, -0.17, T - 0.4, -0.17, k * FH + 1.9, k * FH + 2.3, lc, 8, 8);
    // strip lights hung 5 cm under the deck above, two rows down the bays
    {
      const yl = (k + 1) * FH - th - 0.05;
      for (const v of [3.2, D - 3.2]) for (let u = T + 1.2; u < ru0 - 1.6; u += 4.5) {
        F.box(B.lamp, null, u, u + 1.4, v - 0.09, v + 0.09, yl - 0.08, yl, C("#f4f6ff"), null, 4, 4);
        F.under(B.lamp, u, u + 1.4, v - 0.09, v + 0.09, yl - 0.08, C("#f4f6ff"));
      }
    }
  }
  // clearance bar over the lane: black and yellow blocks on two chains, 5 cm below the deck
  const cy = FH - th - 0.05, n0 = Math.max(2, Math.round((ru1 - ru0 - 0.6) / 0.5));
  for (const cu of [ru0 + 0.35, ru1 - 0.35]) F.box(P, null, cu - 0.015, cu + 0.015, 0.46, 0.49, 2.32, cy, C("#2a2a2e"), null, 8, 8);
  for (let i = 0; i < n0; i++) {
    const a = ru0 + 0.3 + (ru1 - ru0 - 0.6) * i / n0, b2 = ru0 + 0.3 + (ru1 - ru0 - 0.6) * (i + 1) / n0, cc = i % 2 ? C("#18181a") : yel;
    F.box(P, P, a, b2, 0.4, 0.55, 2.17, 2.32, cc, cc, 8, 8, "fb"); F.under(P, a, b2, 0.4, 0.55, 2.17, cc);
    if (i === 0) F.box(P, null, a, b2, 0.4, 0.55, 2.17, 2.32, cc, null, 8, 8, "l");
    if (i === n0 - 1) F.box(P, null, a, b2, 0.4, 0.55, 2.17, 2.32, cc, null, 8, 8, "r");
  }
  // the pay booth beside the gate: a block base, glass all round, a flat cap and a light over the window
  if (ru0 - 2.4 > T + 0.6) {
    const b0 = ru0 - 2.3, b1 = ru0 - 0.8;
    F.box(B.concrete, null, b0, b1, 0.6, 2.0, 0, 1.0, dk, null, 4, 4);
    F.box(B.glass, null, b0 + 0.05, b1 - 0.05, 0.65, 1.95, 1.0, 2.1, C("#c8d4dc"), null, 4, 4);
    F.box(P, P, b0 - 0.1, b1 + 0.1, 0.5, 2.1, 2.1, 2.26, acc, acc, 8, 8); F.under(P, b0 - 0.1, b1 + 0.1, 0.5, 2.1, 2.1, acc);
    F.box(B.lamp, null, b1 - 0.5, b1 - 0.1, 0.42, 0.5, 2.12, 2.24, C("#ffe8b0"), null, 4, 4, "f");
  }
  const solid = [[0, W, 0, D, Y + bh], [-0.12, T, -0.12, T, cH]];
  return { h: Y + bh, solid, doors: [{ u: T / 2, v: -0.12, kind: "garage", name: "Pier 9 Garage", u0: 0, u1: W, depth: D, face: "none", ws: 0 }] };
}

/* ---------------- Vela Keys PD precinct ---------------- */
export function precinct(kit, F, W, D, R0, o = {}) {
  const B = kit.B, P = B.plain, sk = o.skirt || 0, H = 10.5, PH = 14;
  const stone = C("#B8B2A4"), lime = C("#CBC4B4"), navy = C("#1E324C"), grey = C("#6a6660");
  const bay = Math.min(8, W * 0.3), bu0 = W - bay;                 // cruiser bay (right wing)
  const pc = W / 2, pu0 = pc - 5, pu1 = Math.min(pc + 5, bu0), pd = Math.min(D - 3, D * 0.6);   // central pavilion
  F.skirt(B.concrete, 0, W, 0, D, sk);
  // ground floor: lobby glazing left wing + pavilion, stone with the sally-port door on the right wing
  F.wall(B.shop, 0, 0, bu0, 0, 0, FL, stone, 16, FL);
  F.wall(P, bu0, 0, W, 0, 0, FL, stone, 8, 8);
  // upper floors: strip-window wings, tall punched-window pavilion
  F.wall(B.concrete_wall, 0, 0, pu0, 0, FL, H, stone);
  F.wall(B.concrete_wall, pu1, 0, W, 0, FL, H, stone);
  F.wall(B.deco, pu0, 0, pu1, 0, FL, PH, lime);
  F.wall(B.concrete_wall, W, 0, W, D, 0, H, stone); F.wall(B.concrete_wall, W, D, 0, D, 0, H, stone); F.wall(B.concrete_wall, 0, D, 0, 0, 0, H, stone);
  F.top(B.roof, 0, W, 0, D, H, grey);
  F.box(B.deco, null, pu0, pu1, 0, pd, H, PH, lime, null, 16, 14, "lrb");
  F.box(P, P, pu0 - 0.3, pu1 + 0.3, -0.35, pd + 0.3, PH, PH + 0.7, stone, grey, 8, 8);
  // navy belt course over the ground floor, wing parapets (split around the pavilion)
  F.box(P, P, -0.15, W + 0.15, -0.2, 0.1, FL - 0.05, FL + 0.35, navy, navy, 8, 8, "flr");
  const pt = 0.35, ph = 0.8;
  F.box(P, P, -0.15, pu0, -0.15, pt, H, H + ph, stone, stone, 8, 8, "fl");
  F.box(P, P, pu1, W + 0.15, -0.15, pt, H, H + ph, stone, stone, 8, 8, "fr");
  F.box(P, P, -0.15, W + 0.15, D - pt, D + 0.15, H, H + ph, stone, stone, 8, 8);
  F.box(P, P, -0.15, pt, pt, D - pt, H, H + ph, stone, stone, 8, 8, "lr");
  F.box(P, P, W - pt, W + 0.15, pt, D - pt, H, H + ph, stone, stone, 8, 8, "lr");

  // portico: platform, step, cheek walls, four columns, entablature carrying the lightbox
  F.skirt(B.concrete, pc - 5, pc + 5, -3.35, 0, sk);
  F.slab(B.concrete, B.concrete, pc - 5, pc + 5, -2.8, 0, 0, 0.32, C("#9c968c"));
  F.slab(B.concrete, B.concrete, pc - 3.6, pc + 3.6, -3.35, -2.8, 0, 0.16, C("#a8a298"));
  for (const [a, b] of [[pc - 5, pc - 3.6], [pc + 3.6, pc + 5]]) F.box(B.concrete, B.concrete, a, b, -2.85, -2.35, 0, 0.66, stone, stone, 4, 4);
  const cols = [pc - 4.55, pc - 1.95, pc + 1.55, pc + 4.15];
  for (const cu of cols) F.box(B.concrete, null, cu, cu + 0.4, -2.6, -2.2, 0.32, 4.0, lime, null, 4, 4);
  F.box(P, P, pc - 5, pc + 5, -2.8, 0, 4.0, 4.7, stone, stone, 8, 8, "flr");
  F.under(P, pc - 5, pc + 5, -2.8, 0, 4.0, stone.clone().multiplyScalar(0.85));
  F.box(P, null, pc - 5, pc + 5, -2.86, -2.8, 4.4, 4.7, navy, null, 8, 8, "f");
  F.sign3D(B.signs, P, kit, sign(kit, "VELA KEYS POLICE DEPT"), pc - 4.4, pc + 4.4, -2.6, 4.78, 6.58, C("#ffffff"));
  // twin blue precinct globes flanking the doors
  const globes = [pc - 1.5, pc + 1.25];
  for (const gu of globes) {
    F.box(P, null, gu, gu + 0.25, -2.2, -1.95, 0.32, 2.2, C("#242830"), null, 4, 4);
    F.box(B.lamp, B.lamp, gu - 0.08, gu + 0.33, -2.28, -1.87, 2.2, 2.65, C("#3b88ff"), C("#3b88ff"), 4, 4);
  }
  // flagpole on the left lawn
  const fu = Math.min(3.6, pc - 6.5), fv = -2.0;
  F.box(B.concrete, B.concrete, fu - 0.55, fu + 0.55, fv - 0.55, fv + 0.55, 0, 0.45, stone, stone, 4, 4);
  F.box(P, null, fu - 0.07, fu + 0.07, fv - 0.07, fv + 0.07, 0.45, 10.2, C("#c8ccd0"), null, 4, 4);
  F.box(B.lamp, B.lamp, fu - 0.14, fu + 0.14, fv - 0.14, fv + 0.14, 10.2, 10.45, C("#e0b84a"), C("#e0b84a"), 4, 4);
  const fy = 8.6, fw = 2.3;
  F.wall(P, fu + 0.07, fv, fu + 0.07 + fw, fv, fy + 1.0, fy + 1.5, C("#2a4c86"), 8, 8);
  F.wall(P, fu + 0.07, fv, fu + 0.07 + fw, fv, fy + 0.5, fy + 1.0, C("#e8e4da"), 8, 8);
  F.wall(P, fu + 0.07, fv, fu + 0.07 + fw, fv, fy, fy + 0.5, C("#a8282a"), 8, 8);
  // cruiser bay: framed roller door, navy lintel, blue lamp, yellow bollards
  const d0 = bu0 + 0.8, d1 = W - 0.8, dk = C("#2a2c30");
  F.wall(B.door, d0, -0.05, d1, -0.05, 0.03, 3.0, C("#b8bcc0"), d1 - d0, 3.0);
  F.box(P, P, d0 - 0.25, d0, -0.28, 0.0, 0, 3.0, dk, dk, 8, 8, "flr");
  F.box(P, P, d1, d1 + 0.25, -0.28, 0.0, 0, 3.0, dk, dk, 8, 8, "flr");
  F.box(P, P, d0 - 0.25, d1 + 0.25, -0.32, 0.0, 3.0, 3.45, navy, navy, 8, 8, "flr");
  F.under(P, d0 - 0.25, d1 + 0.25, -0.32, 0.0, 3.0, navy);
  F.box(B.lamp, B.lamp, (d0 + d1) / 2 - 0.3, (d0 + d1) / 2 + 0.3, -0.44, -0.32, 3.1, 3.35, C("#3b88ff"), C("#3b88ff"), 4, 4, "flr");
  const bol = [d0 - 0.55, d1 + 0.25].filter((u) => u + 0.3 < W + 0.2);
  for (const u of bol) F.box(P, P, u, u + 0.3, -0.75, -0.45, 0, 1.0, C("#d8b030"), C("#d8b030"), 4, 4);
  // roof: radio mast with cross-arms and beacon, HVAC on the left wing
  const mu = W - 3, mv = D - 3;
  F.box(P, null, mu - 0.2, mu + 0.2, mv - 0.2, mv + 0.2, H, H + 13, C("#b2b4b8"), null, 8, 8);
  for (const y of [H + 8, H + 11]) F.box(P, P, mu - 1.2, mu + 1.2, mv - 0.06, mv + 0.06, y, y + 0.12, C("#b2b4b8"), C("#b2b4b8"), 8, 8);
  F.box(B.lamp, B.lamp, mu - 0.25, mu + 0.25, mv - 0.25, mv + 0.25, H + 13, H + 13.4, C("#ff3a28"), C("#ff3a28"), 4, 4);
  F.box(B.metal, B.roof, 1.8, Math.max(3.8, pu0 - 1.8), D - 7, D - 2.2, H, H + 2.2, C("#8e9294"), ROOF, 8, 8);

  const solid = [
    [0, W, 0, D, H + 1.0],
    [pc - 5, pc + 5, -2.8, 0, 0.18],
    [pc - 5, pc - 3.6, -2.85, -2.35, 0.66],
    [pc + 3.6, pc + 5, -2.85, -2.35, 0.66],
    ...cols.map((cu) => [cu, cu + 0.4, -2.6, -2.2, 4.7]),
    ...globes.map((gu) => [gu, gu + 0.25, -2.2, -1.95, 2.7]),
    [fu - 0.55, fu + 0.55, fv - 0.55, fv + 0.55, 10.4],
    ...bol.map((u) => [u, u + 0.3, -0.75, -0.45, 1.0])
  ];
  const platforms = [
    [pc - 5, pc + 5, -2.8, 0.1, 0.32],
    [pc - 3.6, pc + 3.6, -3.35, -2.75, 0.16]
  ];
  return { h: H + 1.0, solid, platforms, doors: [{ u: pc, v: 0, kind: "precinct", name: "Vela Keys PD", u0: 0, u1: W, depth: D, face: "shop", ws: 0 }] };
}
