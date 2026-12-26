/* Building types for Vela Keys: weathered gritty Florida Gothic architecture,
   proper 3D detail (porch posts, fire escapes, 4-leg water towers, true vertical
   neon blades, hill foundation skirts, walkable Bellwether backyards), and 5
   authored landmark builders (Hospital, Precinct, Club Velvet, Gun Shop, Chop Shop). */
import { BRANDS, brandForSign } from "./brands.js?v=dev";
import * as THREE from "three";
import { suburbHouse } from "./ext_suburb.js?v=dev";
import * as XP from "./ext_port.js?v=dev";
import * as XT from "./ext_tideline.js?v=dev";
import * as XD from "./ext_downtown.js?v=dev";
import { lrand, quad, facade, bays, band, ledge, pier, sills, storefront, awning, parapetRing, ironEscape, waterTower, stairHut, rod, shifted, IRON } from "./ext_midtown.js?v=dev";

const C = (h, k = 0) => new THREE.Color(h).multiplyScalar(1 - k);
const pick = (R, a) => a[(R() * a.length) | 0];

// Sun-bleached, salt-worn Florida coastal Gothic palettes (no toy pastels)
export const PALETTES = {
  deco: ["#C9A692", "#8FB0A6", "#CBB88E", "#B6909E", "#99A6B8", "#CFCBC0", "#8DAEB0", "#C4A07E"],
  stucco: ["#C6BA9E", "#B8A284", "#A4AE9C", "#BFA494", "#9DA7B0", "#C8C0B0", "#B5947E", "#A0A896"],
  house: ["#C8C0B0", "#9FB0B8", "#C2B09C", "#B0BC9E", "#C4AAA8", "#D2CEC4", "#B2ACB8"],
  metal: ["#A8ACA8", "#8D979C", "#A4947E", "#84907E", "#9C7E6A"],
  office: ["#B8C2CC", "#9FB0C2", "#929EA8", "#C2C4C6"],
  awning: ["#8E2A20", "#225042", "#22466A", "#B27E24", "#5C2A52", "#2C2E32"],
  trim: ["#D6D0C4", "#C8C0B2", "#2D3036"]
};

export const SIGNS = {
  hotel: ["HOTEL MARISOL", "THE SANDPIPER", "CASA LUNA", "HOTEL CORALINE", "THE GULF ARMS"],
  shop: ["KEYS LIQUOR", "LAVANDERIA", "PHARMACY", "TACOS EL FARO", "SALT & PEPPER DELI", "PAWN & LOAN", "CHECKS CASHED", BRANDS.brinebird.sign, "SEABREEZE CAFE", "BODEGA", "HARDWARE", "BARBER", "BAR OPEN", BRANDS.moonwake.sign, BRANDS.sunspoke.sign]
};
// a hotel's name, or the next one nobody has while there are any left (the city's dice are left alone)
const fresh = (kit, name, all) => { const used = kit.named ||= new Set(); for (let i = 0, k = all.indexOf(name); i < all.length; i++) { const n = all[(k + i) % all.length]; if (!used.has(n)) { used.add(n); return n; } } return name; };
const sign = (kit, name) => Math.max(0, kit.signs.index(name));

export const SHOP_KIND = {
  "KEYS LIQUOR": "liquor", "LAVANDERIA": "laundry", "PHARMACY": "pharmacy",
  "TACOS EL FARO": "cafe", "SALT & PEPPER DELI": "cafe", "PAWN & LOAN": "pawn",
  "CHECKS CASHED": "checks", [BRANDS.brinebird.sign]: BRANDS.brinebird.kind, "SEABREEZE CAFE": "cafe",
  "BODEGA": "store", "HARDWARE": "hardware", "BARBER": "barber",
  "BAR OPEN": "bar", [BRANDS.moonwake.sign]: BRANDS.moonwake.kind, [BRANDS.sunspoke.sign]: BRANDS.sunspoke.kind,
  "KEYS GUN & TACKLE": "gunshop", "CLUB VELVET": "club",
  "SALT LINE CUSTOMS": "garage", "MARLOWE GENERAL EMERGENCY": "hospital",
  "VELA KEYS POLICE DEPT": "precinct", "KEYS FEDERAL": "bank"
};
const title = (s) => brandForSign.get(s)?.label ?? s.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()).replace(" C", " c");

function clutter(kit, F, R, u0, u1, v0, v1, y) {
  const B = kit.B, n = 1 + ((R() * 3) | 0);
  for (let i = 0; i < n; i++) {
    const w = 1.4 + R() * 2.8, d = 1.4 + R() * 2.8;
    const u = u0 + 1 + R() * Math.max(0.1, u1 - u0 - w - 2);
    const v = v0 + 1 + R() * Math.max(0.1, v1 - v0 - d - 2);
    F.box(B.concrete, B.roof, u, u + w, v, v + d, y, y + 0.9 + R() * 1.5, C("#9c978d", R() * 0.2), C("#6a6660"), 4, 4);
  }
}
function parapet(kit, F, u0, u1, v0, v1, y, col) {
  F.box(kit.B.plain, kit.B.plain, u0, u1, v0, v0 + 0.35, y, y + 0.85, col, col, 8, 8);
  F.box(kit.B.plain, kit.B.plain, u0, u1, v1 - 0.35, v1, y, y + 0.85, col, col, 8, 8);
}
// exterior iron fire escape zig-zag on tenement / brick walk-ups
function fireEscape(kit, F, u, v, floors) {
  const B = kit.B, iron = C("#26292e");
  for (let f = 1; f < floors; f++) {
    const y = f * 3.5;
    F.slab(B.plain, B.plain, u, u + 2.6, v - 1.15, v, y, y + 0.12, iron);
    F.box(B.plain, null, u, u + 2.6, v - 1.15, v - 1.07, y + 0.12, y + 1.0, iron, null, 4, 4);
    if (f < floors - 1) {
      // diagonal ladder flight between landings
      const sx = f % 2 ? u + 0.4 : u + 1.9;
      F.box(B.plain, null, sx, sx + 0.24, v - 0.95, v - 0.78, y + 0.12, y + 3.55, iron, null, 4, 4);
    }
  }
}

/* ---------- Tideline ---------- */
export function decoHotel(kit, F, W, D, R, o = {}) {
  const B = kit.B, fl = o.floors || 3 + ((R() * 4) | 0), H = fl * 3.5, sk = o.skirt || 0;
  // coherent per-building pastel scheme (same two world-RNG rolls the old palette picks used)
  const S = XT.decoScheme(R(), R()), wall = S.wall, acc = S.accent, trim = S.trim, roofC = C("#6e6a64");
  const rc = R() < 0.55 ? Math.min(5, W * 0.25) : 0;
  R(); if (!rc) R(); // old door / blade position rolls, kept so the city's RNG stream is unchanged
  F.skirt(B.concrete, 0, W, 0, D, sk);
  F.wall(B.shop, rc, 0, W, 0, 0, 3.5, wall, 16, 3.5);
  F.wall(B.deco, rc, 0, W, 0, 3.5, H, wall);
  F.wall(B.deco, W, 0, W, D, 0, H, wall); F.wall(B.deco, W, D, 0, D, 0, H, wall); F.wall(B.deco, 0, D, 0, rc, 0, H, wall);
  if (rc) { F.arc(B.deco, rc, rc, rc, Math.PI, Math.PI * 1.5, 0, H, wall, B.roof, roofC, 6); F.top(B.roof, 0, rc, rc, D, H, roofC); }
  F.top(B.roof, rc, W, 0, D, H, roofC);
  // central entrance tower: shallow accent bay rising through the roofline into a stepped crown
  const pm = (rc + W) / 2, bw = Math.min(4.6, Math.max(2.6, (W - rc) * 0.2)), bd = 0.45, b0 = pm - bw / 2, b1 = pm + bw / 2;
  const cw = Math.min(bw / 2 + 1.1, (W - rc) / 2 - 0.3), cv = -2.2;
  // eyebrow ledges over every window row, wrapping the rounded corner, split only by the tower
  for (let f = 1; f < fl; f++) {
    const y0 = f * 3.5 + 2.72, y1 = y0 + 0.16;
    XT.ledge(F, B.plain, rc, b0, 0.55, y0, y1, trim); XT.ledge(F, B.plain, b1, W, 0.55, y0, y1, trim);
    if (rc) XT.ringLedge(F, B.plain, rc, rc, rc, Math.PI, Math.PI * 1.5, 3, 0.55, y0, y1, trim);
  }
  // accent belt course over the storefronts, stopping either side of the canopy
  XT.ledge(F, B.plain, rc, pm - cw, 0.22, 3.5, 3.72, acc); XT.ledge(F, B.plain, pm + cw, W, 0.22, 3.5, 3.72, acc);
  // cantilevered entrance canopy (accent fascia, neon lip); the tower stands on it
  F.box(B.plain, null, pm - cw, pm + cw, cv, 0, 3.18, 3.5, acc, null, 4, 4, "flr"); F.top(B.plain, pm - cw, pm + cw, cv, 0, 3.5, trim);
  F.wall(B.lamp, pm - cw, cv - 0.02, pm + cw, cv - 0.02, 3.2, 3.27, S.neon);
  const tTop = H + 1.9, w2 = bw * 0.62, w3 = Math.max(0.5, bw * 0.22);
  F.box(B.plain, B.plain, b0, b1, -bd, 1.2, 3.5, tTop, trim, trim, 4, 4);
  // accent fins on the tower edges, running past the crown cornice
  for (const fu of [b0, b1 - 0.3]) F.box(B.plain, B.plain, fu, fu + 0.3, -bd - 0.2, 1.2, 3.5, tTop + 0.6, acc, acc, 4, 4, "flrb");
  F.box(B.plain, B.plain, pm - w2 / 2, pm + w2 / 2, -bd + 0.2, 1.0, tTop, tTop + 1.2, acc, trim, 4, 4);
  F.box(B.plain, B.plain, pm - w3 / 2, pm + w3 / 2, -bd + 0.35, 0.8, tTop + 1.2, tTop + 3.0, trim, acc, 4, 4);
  // low parapet ringing the roof: front with a coping lip, sides/back as thin double-sided walls
  F.box(B.plain, null, rc, W, 0, 0.3, H, H + 0.8, wall, null, 4, 4, rc ? "fbr" : "fblr"); F.top(B.plain, rc, W, -0.06, 0.3, H + 0.8, trim);
  F.wall(B.plain, W, 0.3, W, D, H, H + 0.8, wall); F.wall(B.plain, W, D, 0, D, H, H + 0.8, wall); F.wall(B.plain, 0, D, 0, rc || 0.3, H, H + 0.8, wall);
  if (rc) F.arc(B.plain, rc, rc, rc, Math.PI, Math.PI * 1.5, H, H + 0.8, wall, null, null, 6);
  if (o.name) (kit.named ||= new Set()).add(o.name);
  const hotel = o.name || fresh(kit, pick(R, SIGNS.hotel), SIGNS.hotel);
  // vertical neon blade on the tower face (1:6 atlas cell, so the letters keep their proportions)
  const hb = Math.min(H + 1.5 - 5.3, 8.4), out = Math.max(0.95, Math.min(1.4, hb / 6)), by1 = H + 1.5, by0 = by1 - hb;
  F.box(B.plain, B.plain, pm - 0.14, pm + 0.14, -bd - out - 0.05, -bd, by0, by1, S.dark, S.dark, 4, 4, "flr");
  F.vblade(B.blades, null, kit, hotel.includes("MARISOL") ? "MARISOL" : "HOTEL", pm, -bd, by0, by1, out, C("#ffffff"));
  // name lightbox standing on the canopy lip (4:1, like its atlas cell)
  const sw = Math.min(2 * cw - 0.5, 4.4);
  F.sign3D(B.signs, B.plain, kit, sign(kit, hotel), pm - sw / 2, pm + sw / 2, cv + 0.08, 3.6, 3.6 + sw / 4, C("#ffffff"));
  // rooftop plant set back >= 2m from every edge and clear of the crown (same RNG draws as the old clutter)
  const n = 1 + ((R() * 3) | 0), ru0 = rc + 2, ru1 = W - 2, rv0 = 2.6, rv1 = D - 2, placed = [];
  for (let i = 0; i < n; i++) {
    const a = R(), b = R(), cu = R(), cvv = R(), hh = R(), k = R();
    const w = i ? 1.2 + a * 0.8 : Math.min(3.2, 2 + a * 1.4), d = i ? 1.0 + b * 0.6 : Math.min(3.2, 2 + b * 1.4), h = i ? 0.8 + hh * 0.4 : 2.0 + hh * 0.6;
    if (ru1 - ru0 < w + 0.2 || rv1 - rv0 < d + 0.2) continue;
    const u = ru0 + cu * (ru1 - ru0 - w), v = rv0 + cvv * (rv1 - rv0 - d);
    if (placed.some(([pu, pv, pw, pd]) => u < pu + pw + 0.5 && u + w > pu - 0.5 && v < pv + pd + 0.5 && v + d > pv - 0.5)) continue;
    placed.push([u, v, w, d]);
    F.box(B.concrete, B.roof, u, u + w, v, v + d, H, H + h, i ? C("#a8a59e", k * 0.15) : wall.clone().multiplyScalar(0.86), C("#6a6660"), 4, 4);
  }
  const h = tTop + 3.0;
  return { h, solid: [[0, W, 0, D, h]], doors: [{ u: pm, v: 0, kind: "hotel", name: title(hotel), u0: rc, u1: W, depth: D, face: "shop", ws: rc }] };
}

export function motel(kit, F, W, D, R, o = {}) {
  // two-storey MiMo motor court: units on a 4m rhythm (texture starts exactly at uS so posts,
  // balusters and painted doors line up), cantilevered roof over the upper walkway, an end stair
  // that lands on the walkway, and a twin-pylon roadside sign
  const B = kit.B, sk = o.skirt || 0, v0 = D - 11, H = 7, FL = 3.5;
  const wall = C("#E4D9C2"), acc = C("#2E7C74"), trim = C("#F1EBDD"), coral = C("#D27A5E"), roofC = C("#6e6a64"), deck = C("#bdb5a8");
  const nU = Math.max(2, Math.floor((W - 2) / 4)), uS = (W - nU * 4) / 2, uE = uS + nU * 4;
  F.skirt(B.concrete, 0, W, v0, D, sk);
  F.wall(B.plain, 0, v0, uS, v0, 0, H, wall, 16, 16); F.wall(B.motel, uS, v0, uE, v0, 0, H, wall, 16, FL); F.wall(B.plain, uE, v0, W, v0, 0, H, wall, 16, 16);
  F.wall(B.plain, W, v0, W, D, 0, H, wall, 16, 16); F.wall(B.plain, W, D, 0, D, 0, H, wall, 16, 16); F.wall(B.plain, 0, D, 0, v0, 0, H, wall, 16, 16);
  // flat roof slab overhanging the walkway: teal fascia, cream soffit
  const wv = v0 - 2.0, rv = wv - 0.3;
  F.box(B.plain, null, -0.3, W + 0.3, rv, D + 0.3, H, H + 0.7, acc, null, 4, 4); F.top(B.roof, -0.3, W + 0.3, rv, D + 0.3, H + 0.7, roofC); F.under(B.plain, -0.3, W + 0.3, rv, v0, H, trim);
  // upper walkway slab (concrete deck, teal edge)
  F.box(B.plain, null, 0, W, wv, v0, FL - 0.22, FL, acc, null, 4, 4, "flr"); F.top(B.plain, 0, W, wv, v0, FL, deck);
  // painted unit doors in alternating accent colours (ground floor unit 0 is the office: real door goes there)
  for (let f = 0; f < 2; f++) for (let k = 0; k < nU; k++) {
    if (!f && !k) continue;
    F.wall(B.plain, uS + 4 * k + 0.5, v0 - 0.02, uS + 4 * k + 1.75, v0 - 0.02, f * FL + 0.02, f * FL + 2.6, k % 2 ? coral : acc, 4, 4);
  }
  // columns every second unit boundary, ground to roof soffit
  const solid = [[0, W, v0, D, H + 0.7]];
  const sU0 = W - 5.6, sU1 = W - 1.6, sv0 = wv - 1.3, sv1 = wv - 0.08; // stair footprint (in front of the walkway)
  for (let k = 0; k <= nU; k += 2) {
    const pu = Math.min(W - 0.25, Math.max(0.05, uS + 4 * k - 0.1));
    F.box(B.plain, null, pu, pu + 0.2, wv, wv + 0.2, -sk, H, trim, null, 4, 4); solid.push([pu, pu + 0.2, wv, wv + 0.2, H]);
  }
  // pipe railing: top + mid rails, balusters on every unit boundary (stops where the stair lands)
  const rEnd = sU1;
  for (const [y0, y1] of [[FL + 0.92, FL + 1.0], [FL + 0.46, FL + 0.52]]) { F.box(B.plain, null, 0, rEnd, wv, wv + 0.06, y0, y1, acc, null, 4, 4, "fb"); F.top(B.plain, 0, rEnd, wv, wv + 0.06, y1, acc); }
  for (let k = 1; k < nU; k++) { const bu = uS + 4 * k; if (bu < rEnd - 0.3 && k % 2) F.wall(B.plain, bu - 0.03, wv + 0.03, bu + 0.03, wv + 0.03, FL, FL + 0.92, acc, 4, 4); }
  F.wall(B.plain, 0.02, wv + 0.03, 0.08, wv + 0.03, FL, FL + 0.92, acc, 4, 4);
  // end stair: ground at sU0 up to a landing that joins the walkway; landing on its own column
  XT.stair(F, B.plain, B.plain, sU0, sU1, sv0, sv1, FL, 10, deck, wall, sk);
  F.box(B.plain, null, sU1, W, sv0, wv, FL - 0.22, FL, acc, null, 4, 4, "flr"); F.top(B.plain, sU1, W, sv0, wv, FL, deck);
  F.box(B.plain, null, W - 0.3, W - 0.1, sv0 + 0.05, sv0 + 0.25, -sk, FL - 0.22, trim, null, 4, 4);
  for (const [y0, y1] of [[FL + 0.92, FL + 1.0], [FL + 0.46, FL + 0.52]]) {
    F.box(B.plain, null, sU1, W, sv0, sv0 + 0.06, y0, y1, acc, null, 4, 4, "fb"); F.top(B.plain, sU1, W, sv0, sv0 + 0.06, y1, acc);
    F.box(B.plain, null, W - 0.06, W, sv0, wv, y0, y1, acc, null, 4, 4, "lr"); F.top(B.plain, W - 0.06, W, sv0, wv, y1, acc);
  }
  solid.push([sU0, W, sv0, sv1, FL + 0.95]);
  if (sk) F.skirt(B.concrete, sU0, sU1, sv0, sv1, sk);
  // rooftop condensers, set back from the fascia
  for (const au of [W * 0.3, W * 0.62]) F.box(B.concrete, B.roof, au, au + 1.6, v0 + 4, v0 + 5.2, H + 0.7, H + 1.6, C("#a8a59e"), C("#6a6660"), 4, 4);
  // lit courtyard pool in the front lot, with coping and a diving board
  const pu0 = W * 0.52, pu1 = Math.min(W - 3, pu0 + 10), pv0 = 5, pv1 = Math.max(pv0 + 5, v0 - 6);
  const pool = (pu1 - pu0 > 5 && pv1 - pv0 > 4) ? { u0: pu0, u1: pu1, v0: pv0, v1: pv1, y: 0.19 } : null;
  if (pool) {
    F.skirt(B.concrete, pool.u0 - 0.5, pool.u1 + 0.5, pool.v0 - 0.5, pool.v1 + 0.5, sk);
    F.slab(B.concrete, B.concrete, pool.u0 - 0.5, pool.u1 + 0.5, pool.v0 - 0.5, pool.v1 + 0.5, 0, 0.18, C("#c4bcb0"));
    F.top(B.water, pool.u0, pool.u1, pool.v0, pool.v1, 0.19, C("#ffffff"), 4);
    const pm = (pool.v0 + pool.v1) / 2;
    F.box(B.plain, B.plain, pool.u1 + 0.05, pool.u1 + 0.45, pm - 0.25, pm + 0.25, 0.18, 0.5, trim, trim, 4, 4);
    F.box(B.plain, B.plain, pool.u1 - 1.4, pool.u1 + 0.45, pm - 0.22, pm + 0.22, 0.5, 0.58, C("#e8e2d4"), C("#e8e2d4"), 4, 4);
  }
  // twin-pylon roadside sign: name lightbox over the VACANCY box, teal cap with a neon lip
  const pv = 1.38, pl = [0.75, 4.75];
  for (const pu of pl) { F.box(B.plain, B.plain, pu, pu + 0.3, pv, pv + 0.3, -sk, 9.4, acc, acc, 4, 4); solid.push([pu, pu + 0.3, pv, pv + 0.3, 9.4]); }
  F.sign3D(B.signs, B.plain, kit, sign(kit, "SEAGRAPE MOTOR INN"), 0.55, 5.25, 1.1, 7.6, 8.78, C("#ffffff"));
  F.sign3D(B.signs, B.plain, kit, sign(kit, "MOTEL VACANCY"), 1.45, 4.05, 1.1, 6.0, 6.65, C("#ffffff"));
  F.box(B.plain, B.plain, 0.3, 5.5, 1.0, 1.9, 9.4, 9.75, coral, trim, 4, 4);
  F.wall(B.lamp, 0.3, 0.98, 5.5, 0.98, 9.42, 9.5, C("#48dce8"));
  return {
    h: H + 1, pool, solid,
    lot: { u0: 0, u1: pool ? pool.u0 - 1.2 : W, v0: 0.5, v1: v0 - 2, avoid: [[0.2, 5.6, 0.8, 2.0]] },
    doors: [{ u: uS + 1.125, v: v0, kind: "motel", name: "Seagrape Motor Inn", u0: uS, u1: uS + 8, depth: 11, face: "motel", ws: uS }]
  };
}

export function diner(kit, F, W, D, R, o = {}) {
  // streamline roadside diner: glazed front wrapping two rounded corners, stainless skirt,
  // red enamel fascia between chrome speed-lines, a flat entry hood and a rooftop neon on legs
  const B = kit.B, H = 4.3, sk = o.skirt || 0, r = Math.min(2.6, D / 3, W / 6), G = H - 0.9;
  const steel = C("#C4CACE"), red = C("#962B20"), chrome = C("#E2E8EC"), roofC = C("#6e6a64");
  F.skirt(B.concrete, 0, W, 0, D, sk);
  F.wall(B.shop, r, 0, W - r, 0, 0, G, steel, 16, 3.4);
  F.wall(B.metal, r, 0, W - r, 0, G, H, red, 8, 1);
  // rounded glazed corners (window bay of the shop strip) + red fascia, sharing the front's bands
  for (const [cu, a0] of [[r, Math.PI], [W - r, Math.PI * 1.5]]) {
    F.arc(B.shop, cu, r, r, a0, a0 + Math.PI / 2, 0, G, steel, null, null, 4, 16, 3.4);
    F.arc(B.metal, cu, r, r, a0, a0 + Math.PI / 2, G, H, red, B.roof, roofC, 4, 8, 1);
  }
  // stainless sides & back, fascia band carried round the sides
  F.wall(B.metal, 0, D, 0, r, 0, G, steel, 8, 4); F.wall(B.metal, 0, D, 0, r, G, H, red, 8, 1);
  F.wall(B.metal, W, r, W, D, 0, G, steel, 8, 4); F.wall(B.metal, W, r, W, D, G, H, red, 8, 1);
  F.wall(B.metal, W, D, 0, D, 0, H, steel, 8, 4);
  F.top(B.roof, r, W - r, 0, D, H, roofC); F.top(B.roof, 0, r, r, D, H, roofC); F.top(B.roof, W - r, W, r, D, H, roofC);
  // chrome speed-lines: window head + fascia cap, wrapping both rounded corners
  for (const [y0, y1, wrap] of [[G - 0.06, G + 0.05, 1], [H - 0.04, H + 0.08, 0]]) {
    XT.ledge(F, B.plain, wrap ? r : r - 0.4, wrap ? W - r : W - r + 0.4, 0.12, y0, y1, chrome);
    if (wrap) XT.ringLedge(F, B.plain, r, r, r, Math.PI, Math.PI * 1.5, 3, 0.12, y0, y1, chrome);
    if (wrap) XT.ringLedge(F, B.plain, W - r, r, r, Math.PI * 1.5, Math.PI * 2, 3, 0.12, y0, y1, chrome);
  }
  // fluted stainless kick plate below the glass (split around the door)
  const du = W / 2;
  F.wall(B.metal, r, -0.03, du - 1.0, -0.03, 0.02, 0.6, steel, 4, 2); F.wall(B.metal, du + 1.0, -0.03, W - r, -0.03, 0.02, 0.6, steel, 4, 2);
  // entry hood with a neon lip, clear above the door lamp
  F.box(B.plain, null, du - 1.4, du + 1.4, -1.0, 0, 2.95, 3.12, red, null, 4, 4, "flr"); F.top(B.plain, du - 1.4, du + 1.4, -1.0, 0, 3.12, chrome);
  F.wall(B.lamp, du - 1.4, -1.02, du + 1.4, -1.02, 2.96, 3.02, C("#48dce8"));
  // rooftop lightbox on two legs, set back from the fascia (4:1 like its atlas cell)
  const sw = Math.min(7.2, W - 2 * r - 1), sh = sw / 4, sy = H + 0.8;
  for (const su of [du - sw * 0.38, du + sw * 0.38 - 0.2]) F.box(B.plain, null, su, su + 0.2, 1.42, 1.62, H, sy, C("#303438"), null, 4, 4, "fblr");
  F.sign3D(B.signs, B.plain, kit, sign(kit, "NITE OWL DINER"), du - sw / 2, du + sw / 2, 1.12, sy, sy + sh, C("#ffffff"));
  return { h: sy + sh + 0.1, doors: [{ u: du, v: 0, kind: "diner", name: "Nite Owl Diner", u0: 0, u1: W, depth: D, face: "shop", ws: r }] };
}

/* ---------- Midtown ---------- */
export function shopRow(kit, F, W, D, R, o = {}) {
  // NOTE: shared-RNG calls (R) are made in exactly the same order/count as before; new detail uses a local RNG
  const B = kit.B, fl = o.floors || 1 + ((R() * 3) | 0);
  const wall = C(pick(R, PALETTES.stucco), R() * 0.12);
  const upperB = R() < 0.35 ? B.tenement : R() < 0.5 ? B.brick : B.stucco;
  const raw = [];
  for (let u = 0; u < W - 2; u += 7 + R() * 5) {
    const u1 = Math.min(W, u + 5 + R() * 3), col = C(pick(R, PALETTES.awning)), name = pick(R, SIGNS.shop);
    raw.push({ a: u, b: u1, col, name, awn: R() < 0.78 });
  }
  const escape = fl >= 3 && W > 10 && R() < 0.45;
  const blade = R() < 0.28 ? (R() < 0.5 ? "BAR" : "LOAN") : null;
  const L = lrand(F, W, D, 11), sk = o.skirt || 0;
  const G = 4.15, nf = fl - 1, yT = G + nf * 3.5, H = yT + 0.45, P = 0.8;
  const trim = C(pick(L, ["#D6D0C4", "#C8C0B2", "#E2DCCE", "#8E8476"])), kick = wall.clone().multiplyScalar(0.6);
  const fascia = L() < 0.5 ? trim : wall.clone().multiplyScalar(0.86);
  const [nb, bw] = bays(W), [nd, bd] = bays(D);
  F.skirt(B.concrete, 0, W, 0, D, sk);
  // ---- ground storey: piered storefronts, never overlapping (units clamped to the next one)
  for (let i = 0; i < raw.length; i++) raw[i].b = Math.min(raw[i].b, i + 1 < raw.length ? raw[i + 1].a : W);
  const pw = 0.42, edges = new Set([0, W]), doors = [];
  let cur = 0;
  const gapWall = (a, b) => {
    if (b - a < 0.05) return;
    const [n, w] = bays(b - a);
    if (b - a > 1.6) { facade(F, upperB, a, 0, b, 0, 0.62, G - 0.55, wall, w, 0.62); band(F, B.plain, a, 0, b, 0, 0, 0.62, kick); band(F, B.plain, a, 0, b, 0, G - 0.55, 3.6, wall); }
    else band(F, B.plain, a, 0, b, 0, 0, 3.6, wall);
  };
  for (const s of raw) {
    gapWall(cur, s.a + (s.a > 0 ? pw / 2 : pw));
    const a = s.a + (s.a > 0 ? pw / 2 : pw), b = s.b - pw / 2 - (s.b >= W ? pw / 2 : 0);
    edges.add(s.a); edges.add(s.b); cur = s.b - pw / 2 - (s.b >= W ? pw / 2 : 0);
    if (b - a < 3) { gapWall(a, b); continue; }
    const du = (a + b) / 2;
    if (kit.tenant) s.name = kit.tenant(F, du, s.name);
    if (!s.name) { gapWall(a,b); continue; }
    storefront(F, B, a, b, du, wall, kick);
    if (s.awn) awning(F, B.awning, a + 0.12, b - 0.12, 3.0, 1.4, 0.55, s.col);
    const sw = Math.min(b - a - 0.7, 4.6);
    F.sign3D(B.signs, B.plain, kit, sign(kit, s.name), du - sw / 2, du + sw / 2, -0.2, 3.16, 3.9, C("#ffffff"));
    doors.push({ u: du, v: 0, kind: SHOP_KIND[s.name] || "store", name: title(s.name), u0: s.a, u1: s.b, depth: D, face: "shop", ws: 0 });
  }
  gapWall(cur, W);
  for (const e of edges) pier(F, B.plain, Math.max(0, e - pw / 2), Math.min(W, e + pw / 2), 0.14, 0, 3.6, fascia);
  // ---- fascia, upper floors on whole bays/floors, cornices
  band(F, B.plain, 0, 0, W, 0, 3.6, nf ? G : H + P, fascia);
  if (nf) {
    ledge(F, B.plain, -0.05, W + 0.05, -0.22, 0, G - 0.15, G, trim);
    facade(F, upperB, 0, 0, W, 0, G, yT, wall, bw, G);
    band(F, B.plain, 0, 0, W, 0, yT, H + P, wall);
    for (let f = 0; f < nf; f++) sills(F, B.plain, 0, nb, bw, G + f * 3.5, trim);
  }
  ledge(F, B.plain, -0.05, W + 0.05, -0.34, 0, H - 0.12, H + 0.08, trim);
  // sides and back (floors aligned with the front)
  for (const [a0, b0, a1, b1, len, n, w] of [[W, 0, W, D, D, nd, bd], [W, D, 0, D, W, nb, bw], [0, D, 0, 0, D, nd, bd]]) {
    facade(F, upperB, a0, b0, a1, b1, 0, yT, wall, w, G);
    band(F, B.plain, a0, b0, a1, b1, yT, H + P, wall);
  }
  F.top(B.roof, 0, W, 0, D, H, C("#6e6a64"));
  parapetRing(F, B.plain, W, D, H, P, wall);
  if (escape) ironEscape(F, B.plain, (nb - 0.5) * bw, Array.from({ length: nf }, (_, f) => G + f * 3.5 + 0.02));
  // corner neon blade on walk-ups only (it needs a wall to hang on)
  if (blade && nf && doors.some(d => d.kind === (blade === "BAR" ? "bar" : "pawn"))) F.vblade(B.blades, B.plain, kit, blade, 0.3, 0, G + 0.3, Math.min(G + 3.4, yT + 0.2), 0.95, C("#ffffff"));
  clutter(kit, F, R, 0.4, W - 0.4, Math.max(0.4, D * 0.3), D - 0.4, H);
  return { h: H + P, solid: [[0, W, 0, D, H + P]], doors };
}

export function apartment(kit, F, W, D, R, o = {}) {
  // NOTE: shared-RNG calls (R) are made in exactly the same order/count as before; new detail uses a local RNG
  const B = kit.B, fl = o.floors || 3 + ((R() * 5) | 0);
  const wall = C(pick(R, PALETTES.stucco), R() * 0.14), rail = C(pick(R, PALETTES.trim));
  const shop = R() < 0.12, upperB = R() < 0.45 ? B.tenement : B.stucco;
  const escape = fl >= 3 && W > 12 && R() < 0.55;
  const names = []; if (shop) for (let u = 0.5; u < W - 3; u += 9) names.push(pick(R, SIGNS.shop));
  const tank = R() < 0.65 && W > 7 && D > 7 ? [R(), R()] : null;
  const L = lrand(F, W, D, 23), sk = o.skirt || 0;
  const G = 4.15, nf = fl - 1, yT = G + nf * 3.5, H = yT + 0.45, P = 0.8;
  const trim = C(pick(L, ["#D6D0C4", "#C8C0B2", "#E2DCCE"])), kick = wall.clone().multiplyScalar(0.6);
  const [nb, bw] = bays(W), [nd, bd] = bays(D);
  const li = nb % 2 ? (nb - 1) / 2 : nb / 2 - (L() < 0.5 ? 1 : 0);   // lobby bay
  const esc = escape ? nb - 1 : -1, balc = L() < 0.7;
  F.skirt(B.concrete, 0, W, 0, D, sk);
  const doors = [];
  // ---- ground storey
  const lu0 = li * bw, lu1 = lu0 + bw, ldu = lu0 + bw / 2;
  storefront(F, B, lu0 + 0.2, lu1 - 0.2, ldu, wall, kick);
  for (const e of [lu0, lu1]) pier(F, B.plain, e - (e > 0 ? 0.2 : 0), e + (e < W ? 0.2 : 0), 0.22, 0, 3.6, trim);
  ledge(F, B.plain, ldu - 1.4, ldu + 1.4, -1.1, 0, 2.95, 3.12, trim);       // entry canopy
  if (shop) {
    const groups = [[0, li], [li + 1, nb]], units = [];
    for (const [g0, g1] of groups) { let k = g0; while (k < g1) { const n = g1 - k === 3 || g1 - k === 1 ? g1 - k : 2; units.push([k, k + n]); k += n; } }
    units.forEach(([k0, k1], i) => {
      const a = k0 * bw, b = k1 * bw, du = (a + b) / 2, preferred = names[i % names.length];
      const name = kit.tenant ? kit.tenant(F,du,preferred) : preferred;
      if (!name) {
        facade(F, upperB, a, 0, b, 0, .65, 3.6, wall, bw, .65);
        band(F, B.plain, a, 0, b, 0, 0, .65, kick);
        return;
      }
      storefront(F, B, a + 0.2, b - 0.2, du, wall, kick);
      if (L() < 0.6) awning(F, B.awning, a + 0.3, b - 0.3, 3.0, 1.3, 0.5, C(pick(L, PALETTES.awning)));
      const sw = Math.min(b - a - 0.9, 4.6);
      F.sign3D(B.signs, B.plain, kit, sign(kit, name), du - sw / 2, du + sw / 2, -0.2, 3.16, 3.9, C("#ffffff"));
      doors.push({ u: du, v: 0, kind: SHOP_KIND[name] || "store", name: title(name), u0: a, u1: b, depth: D, face: "shop", ws: 0 });
      for (const e of [a, b]) if (e !== lu0 && e !== lu1) pier(F, B.plain, Math.max(0, e - 0.2), Math.min(W, e + 0.2), 0.14, 0, 3.6, wall);
    });
    band(F, B.plain, 0, 0, W, 0, 3.6, G, wall);
  } else {
    for (const [a, b] of [[0, lu0], [lu1, W]]) if (b - a > 0.1) {
      facade(F, upperB, a, 0, b, 0, 0.65, G, wall, bw, 0.65);
      band(F, B.plain, a, 0, b, 0, 0, 0.65, kick);
    }
    band(F, B.plain, lu0, 0, lu1, 0, 3.6, G, wall);
  }
  doors.push({ u: ldu, v: 0, kind: "apartment", name: "Apartments", u0: lu0, u1: lu1, depth: D, face: shop ? "shop" : "stucco", ws: 0 });
  // ---- upper floors: whole bays, balconies stacked over alternate windows, sills elsewhere
  ledge(F, B.plain, -0.05, W + 0.05, -0.22, 0, G - 0.15, G, trim);
  facade(F, upperB, 0, 0, W, 0, G, yT, wall, bw, G);
  const hasBalc = (k) => balc && k % 2 === 1 && k !== esc;
  for (let f = 0; f < nf; f++) {
    const yb = G + f * 3.5;
    sills(F, B.plain, 0, nb, bw, yb, trim, (k) => hasBalc(k));
    for (let k = 0; k < nb; k++) if (hasBalc(k)) {
      const c = (k + 0.5) * bw, a = c - 1.35, b = c + 1.35;
      // balcony slab: front, top and underside only (its 16 cm ends sit behind the rails)
      { const sc = C("#b5afa4"); F.box(B.plain, B.plain, a, b, -1.15, 0, yb + 0.02, yb + 0.18, sc, sc, 4, 4, "f"); F.under(B.plain, a, b, -1.15, 0, yb + 0.02, sc); }
      band(F, B.plain, a, -1.15, b, -1.15, yb + 0.18, yb + 1.05, rail);
      band(F, B.plain, a, 0, a, -1.15, yb + 0.18, yb + 1.05, rail); band(F, B.plain, b, -1.15, b, 0, yb + 0.18, yb + 1.05, rail);
    }
  }
  if (escape) ironEscape(F, B.plain, (nb - 0.5) * bw, Array.from({ length: nf }, (_, f) => G + f * 3.5 + 0.02));
  // ---- crown
  band(F, B.plain, 0, 0, W, 0, yT, H + P, wall);
  ledge(F, B.plain, -0.08, W + 0.08, -0.4, 0, H - 0.14, H + 0.08, trim);
  for (const [a0, b0, a1, b1, w] of [[W, 0, W, D, bd], [W, D, 0, D, bw], [0, D, 0, 0, bd]]) {
    facade(F, upperB, a0, b0, a1, b1, 0, yT, wall, w, G);
    band(F, B.plain, a0, b0, a1, b1, yT, H + P, wall);
  }
  F.top(B.roof, 0, W, 0, D, H, C("#6e6a64"));
  parapetRing(F, B.plain, W, D, H, P, wall);
  // rooftop: stair hut back-right, water tank set back on the left, AC clutter front-right
  stairHut(F, kit, W - 4.2, W - 1.0, D - 4.2, D - 1.0, H, wall);
  let th = H;
  if (tank && W >= 14) {
    const u = 1.1 + tank[0] * Math.max(0, W * 0.5 - 4.2), v = Math.max(1.1, D * 0.45) + tank[1] * Math.max(0, D - 3.1 - Math.max(1.1, D * 0.45));
    waterTower(F, kit, u, Math.min(v, D - 3.1), H); th = H + 5.2;
  }
  clutter(kit, F, L, W * 0.5, W - 0.4, 0.4, D - 4.6, H);
  return { h: Math.max(H + 2.75, th), doors };
}

export function theatre(kit, F, W, D, R, o = {}) {
  const B = kit.B, H = 13.5, wall = C("#B28C72"), face = C("#D2B48E"), trim = C("#E6DCC6"), red = C("#7A1E1E"), dark = C("#2a2422");
  const sk = o.skirt || 0, du = W / 2, P = 1.0;
  F.skirt(B.concrete, 0, W, 0, D, sk);
  // brick flanks & back with whole bays; the street front is a smooth deco stucco face
  const [, bd] = bays(D), [, bw] = bays(W);
  for (const [a0, b0, a1, b1, w] of [[W, 0, W, D, bd], [W, D, 0, D, bw], [0, D, 0, 0, bd]]) {
    facade(F, B.brick, a0, b0, a1, b1, 0, H - 0.5, wall, w, -0.5);
    band(F, B.plain, a0, b0, a1, b1, H - 0.5, H + P, wall);
  }
  // ground: glass entrance doors in the middle, lit poster cases either side, piers at the ends
  storefront(F, B, du - 4.4, du + 4.4, du, face, dark);
  for (const [a, b] of [[0, du - 4.4], [du + 4.4, W]]) band(F, B.plain, a, 0, b, 0, 0, 3.7, face);
  for (const pu of [1.7, 4.3, W - 6.1, W - 3.5]) {
    F.box(B.plain, B.plain, pu - 0.1, pu + 1.9, -0.14, 0, 0.75, 2.85, dark, dark, 4, 4, "flr");
    quad(F, B.lamp, pu + 0.05, -0.15, pu + 1.75, -0.15, 0.9, 2.7, C("#e8c890"), 0, 1, 0, 1, false);
  }
  for (const e of [0, du - 4.4, du + 4.4, W]) pier(F, B.plain, Math.max(0, e - 0.3), Math.min(W, e + 0.3), 0.2, 0, 3.7, trim);
  // upper face with deco pilasters
  // upper face: plain band over the marquee, brick window bays either side of a smooth centre panel
  const fb = W / 5, yw = 6.5;
  band(F, B.plain, 0, 0, W, 0, 3.7, yw, face);
  for (const [a, b] of [[0, 2 * fb], [3 * fb, W]]) facade(F, B.brick, a, 0, b, 0, yw, H, wall, fb, yw);
  band(F, B.plain, 2 * fb, 0, 3 * fb, 0, yw, H, face);
  band(F, B.plain, 0, 0, W, 0, H, H + P, face);
  for (const y of [yw - 0.12]) ledge(F, B.plain, 0, W, -0.22, 0, y, y + 0.14, trim);
  for (const pu of [0.0, fb - 0.3, 2 * fb - 0.3, 3 * fb - 0.3, 4 * fb - 0.3, W - 0.6]) pier(F, B.plain, Math.max(0, pu), Math.min(W, pu + 0.6), 0.3, 4.6, H + P + 0.3, trim);
  for (const fu of [du - 1.7, du + 1.4]) pier(F, B.plain, fu, fu + 0.3, 0.35, 6.8, H + 4.2, trim);
  ledge(F, B.plain, -0.1, W + 0.1, -0.35, 0, H + P, H + P + 0.25, trim);
  // stepped central pylon the vertical blade hangs from
  F.box(B.plain, B.plain, du - 2.6, du + 2.6, 0, 1.4, H, H + 4.2, face, trim, 4, 4);
  F.box(B.plain, B.plain, du - 1.6, du + 1.6, 0.1, 1.2, H + 4.2, H + 4.9, trim, trim, 4, 4);
  F.top(B.roof, 0, W, 0, D, H, C("#6e6a64"));
  parapetRing(F, B.plain, W, D, H, P + 0.25, wall);
  // marquee: canopy box, chaser-light strips, soffit lamps, readerboard, tie rods
  const m0 = 2.2, m1 = W - 2.2;
  F.box(B.plain, B.plain, m0, m1, -3.2, 0, 3.75, 4.45, red, dark, 4, 4, "flr");
  F.under(B.plain, m0, m1, -3.2, 0, 3.75, C("#d8cfbe"));
  for (const y of [3.8, 4.3]) quad(F, B.lamp, m0, -3.22, m1, -3.22, y, y + 0.1, C("#ffe6a0"), 0, 1, 0, 1, false);
  for (let i = 0; i < 5; i++) { const lu = m0 + 1.4 + i * (m1 - m0 - 2.8) / 4; F.under(B.lamp, lu - 0.35, lu + 0.35, -2.2, -1.5, 3.73, C("#fff0c8")); }
  F.sign3D(B.signs, B.plain, kit, sign(kit, "PALM SQUARE THEATRE"), du - 4.8, du + 4.8, -3.0, 4.5, 6.45, C("#ffffff"));
  for (const [lu, wu] of [[m0 + 0.6, m0 + 0.6], [m1 - 0.6, m1 - 0.6]]) rod(F, B.plain, [lu, -2.9, 4.45], [wu, -0.05, 6.3], 0.12, IRON);
  F.vblade(B.blades, B.plain, kit, "THEATRE", du, 0, 6.8, H + 3.8, 1.55, C("#ffffff"));
  // ticket booth tucked beside the doors
  F.box(B.plain, B.plain, du - 3.9, du - 2.3, -1.3, 0, 0, 2.6, trim, red, 4, 4, "flr");
  quad(F, B.lamp, du - 3.75, -1.31, du - 2.45, -1.31, 1.2, 2.1, C("#f2d8a0"), 0, 1, 0, 1, false);
  const solid = [[0, W, 0, D, H + 4.9], [du - 3.9, du - 2.3, -1.3, 0, 2.6]];
  const doors = [{ u: du, v: 0, kind: "theatre", name: "Palm Square Theatre", u0: 0, u1: W, depth: D, face: "shop", ws: 2 }];
  return { h: H + 4.9, solid, doors };
}

export function gasStation(kit, F, W, D, R, o = {}) {
  const B = kit.B, sh = 10, sk = o.skirt || 0, kv = D - sh, red = C("#9A2B20"), white = C("#E4E0D6"), kw = C("#DAD3C6");
  // ---- kiosk: glazed front, red fascia, roof overhang, ice chest & propane cage
  const k0 = 2, k1 = W - 2, du = W / 2;
  F.skirt(B.concrete, k0, k1, kv, D - 1, sk);
  const K = shifted(F, 0, kv);
  storefront(K, B, k0 + 0.3, k1 - 0.3, du, kw, C("#7a7468"));
  for (const e of [k0, k1]) pier(K, B.plain, e - (e === k0 ? 0 : 0.3), e + (e === k0 ? 0.3 : 0), 0.12, 0, 3.6, kw);
  band(F, B.plain, k0, kv, k1, kv, 3.6, 4.4, red);
  for (const [a0, b0, a1, b1] of [[k1, kv, k1, D - 1], [k1, D - 1, k0, D - 1], [k0, D - 1, k0, kv]]) F.wall(B.plain, a0, b0, a1, b1, 0, 3.6, kw, 4, 4);
  for (const [a0, b0, a1, b1] of [[k1, kv, k1, D - 1], [k1, D - 1, k0, D - 1], [k0, D - 1, k0, kv]]) band(F, B.plain, a0, b0, a1, b1, 3.6, 4.4, red);
  F.top(B.roof, k0, k1, kv, D - 1, 4.4, C("#6e6a64"));
  F.box(B.plain, B.plain, k0 - 0.3, k1 + 0.3, kv - 1.0, kv, 4.4, 4.62, white, white, 4, 4, "flr"); F.under(B.plain, k0 - 0.3, k1 + 0.3, kv - 1.0, kv, 4.4, white);
  F.sign3D(B.signs, B.plain, kit, sign(kit, BRANDS.sawgrass.sign), du - 3.0, du + 3.0, kv - 0.2, 3.7, 4.3, C("#ffffff"));
  F.box(B.plain, B.plain, k0 + 1.0, k0 + 2.6, kv - 0.9, kv, 0, 1.1, C("#e8ecee"), C("#c8ccd0"), 4, 4, "flr");
  F.box(B.plain, B.plain, k1 - 2.4, k1 - 0.8, kv - 1.0, kv, 0, 1.7, C("#3a4a3c"), C("#3a4a3c"), 4, 4, "flr");
  const solid = [[k0, k1, kv, D - 1, 4.62], [k0 + 1.0, k0 + 2.6, kv - 0.9, kv, 1.1], [k1 - 2.4, k1 - 0.8, kv - 1.0, kv, 1.7]], avoid = [];
  // ---- canopy: white deck, red stripe all round, lamp panels underneath
  const c0 = 3, c1 = kv - 3, a0 = 2.5, a1 = W - 2.5, cy = 4.6, ct = 5.45;
  F.box(B.plain, B.plain, a0, a1, c0, c1, cy, ct, white, C("#bcb8b0"), 4, 4);
  F.under(B.plain, a0, a1, c0, c1, cy, C("#d6d2c8"));
  const sy0 = cy + 0.25, sy1 = cy + 0.55;
  band(F, B.plain, a0, c0 - 0.02, a1, c0 - 0.02, sy0, sy1, red); band(F, B.plain, a1 + 0.02, c0, a1 + 0.02, c1, sy0, sy1, red);
  band(F, B.plain, a1, c1 + 0.02, a0, c1 + 0.02, sy0, sy1, red); band(F, B.plain, a0 - 0.02, c1, a0 - 0.02, c0, sy0, sy1, red);
  const vm = (c0 + c1) / 2, isl = [];
  for (let u = 7; u < W - 6; u += 6.5) isl.push(u + 0.4);
  for (const iu of isl) for (const lv of [vm - 2.6, vm + 2.6]) F.under(B.lamp, iu - 1.6, iu + 1.6, lv - 0.6, lv + 0.6, cy - 0.02, C("#fff4d8"));
  // ---- pump islands (long, along the fuelling lanes), dispensers, bollards, canopy columns
  isl.forEach((iu, i) => {
    F.skirt(B.concrete, iu - 0.6, iu + 0.6, vm - 2.3, vm + 2.3, sk);
    F.slab(B.concrete, B.concrete, iu - 0.6, iu + 0.6, vm - 2.3, vm + 2.3, 0, 0.2, C("#9c968c"));
    avoid.push([iu - 0.8, iu + 0.8, vm - 2.5, vm + 2.5]);
    F.box(B.plain, B.plain, iu - 0.35, iu + 0.35, vm - 0.55, vm + 0.55, 0.2, 1.7, C("#d0ccc4"), red, 4, 4);
    F.box(B.plain, B.plain, iu - 0.38, iu + 0.38, vm - 0.58, vm + 0.58, 1.7, 2.05, red, red, 4, 4);
    for (const s of [-1, 1]) quad(F, B.lamp, iu + s * 0.36, vm - s * 0.38, iu + s * 0.36, vm + s * 0.38, 1.1, 1.45, C("#a8e8d0"), 0, 1, 0, 1, false);
    solid.push([iu - 0.6, iu + 0.6, vm - 2.3, vm + 2.3, 2.05]);
    const outer = i === 0 || i === isl.length - 1;
    for (const pv of [vm - 1.85, vm + 1.85]) {
      if (outer) { F.box(B.plain, null, iu - 0.25, iu + 0.25, pv - 0.25, pv + 0.25, 0.2, cy, C("#c4c0b8"), null, 4, 4); solid.push([iu - 0.25, iu + 0.25, pv - 0.25, pv + 0.25, cy]); }
      else F.box(B.plain, B.plain, iu - 0.12, iu + 0.12, pv - 0.12, pv + 0.12, 0.2, 1.1, C("#d8b02a"), C("#d8b02a"), 4, 4);
    }
  });
  // ---- price pylon: two legs, price panel with lit rows, logo sign on top
  for (const lu of [0.45, 3.15]) { F.box(B.plain, null, lu, lu + 0.3, 0.6, 0.9, -sk, 4.4, C("#2a2d32"), null, 4, 4); solid.push([lu, lu + 0.3, 0.6, 0.9, 6.3]); }
  F.box(B.plain, B.plain, 0.3, 3.6, 0.55, 0.95, 2.4, 4.4, C("#1e2024"), C("#1e2024"), 4, 4);
  for (const y of [2.65, 3.25, 3.85]) quad(F, B.lamp, 0.6, 0.53, 3.3, 0.53, y, y + 0.35, C("#ffb040"), 0, 1, 0, 1, false);
  F.sign3D(B.signs, B.plain, kit, sign(kit, BRANDS.sawgrass.sign), 0.3, 3.6, 0.5, 4.5, 6.15, C("#ffffff"));
  F.box(B.plain, B.plain, 0.2, 3.7, 0.5, 0.92, 6.23, 6.4, red, red, 4, 4);
  avoid.push([0.1, 3.8, 0.3, 1.2]);
  return {
    h: 5.45, lot: { u0: 1, u1: W - 1, v0: 1, v1: kv - 1.5, avoid }, solid,
    doors: [{ u: du, v: kv, kind: "store", name: BRANDS.sawgrass.label, u0: 2, u1: W - 2, depth: sh - 1, face: "shop", ws: 2 }]
  };
}

/* ---------- Downtown ---------- */
export function tower(kit, F, W, D, R, o = {}) {
  return XD.tower(kit, F, W, D, R, o);
}

export function office(kit, F, W, D, R, o = {}) {
  return XD.office(kit, F, W, D, R, o);
}

export function garage(kit, F, W, D, R, o = {}) {
  return XD.garage(kit, F, W, D, R, o);
}

/* ---------- Port Salt ---------- */
// Corrugated dock warehouse: front-gable, barrel-vault or north-light sawtooth roof, dock-height
// roll-up doors with rubber bumpers, concrete dock stairs, gutters/downpipes, faded livery band,
// rust patch panels and an optional stucco dock office. Extra variety comes from a local hash RNG
// so the shared R() stream is consumed exactly as before (5 calls, 6 with the office annex).
export function warehouse(kit, F, W, D, R, o = {}) {
  const B = kit.B, H = 8 + R() * 5, wall = C(pick(R, PALETTES.metal), R() * 0.15);
  const roofPick = R(), annex = R() < 0.6, annexCol = annex ? C(pick(R, PALETTES.stucco)) : null;
  const r = XP.rng(F, H), sk = o.skirt || 0, dockY = 1.1, dockV = -2.2, aV = -3.4;
  const kind = roofPick < 0.5 ? (r() < 0.5 ? "gable" : "barrel") : "saw";
  const roofCol = C(pick(r, ["#7c8286", "#86807a", "#6e7478", "#857a70"]), r() * 0.12);
  const steel = C("#55595c"), conc = C("#948e82"), glass = C("#55585a");
  const ruv = (len, sl) => [[0, 0], [len / 8, 0], [len / 8, sl / 8], [0, sl / 8]];
  F.skirt(B.concrete, 0, W, 0, D, sk);
  F.box(B.metal, null, 0, W, 0, D, 0, H, wall, null, 8, 8);
  let top = H, sidePipes = true;
  if (kind === "gable") {
    // street-facing gable, ridge running back into the lot, 0.45 m side eaves with gutters
    const rise = W / 12, ov = 0.45, s = rise / (W / 2), yE = H - ov * s, m = W / 2, f0 = -0.3, f1 = D + 0.3, sl = Math.hypot(m + ov, rise + ov * s);
    XP.quad(B.metal, F, [-ov, f0, yE], [-ov, f1, yE], [m, f1, H + rise], [m, f0, H + rise], roofCol, [-s, 0, 1], ruv(f1 - f0, sl));
    XP.quad(B.metal, F, [W + ov, f1, yE], [W + ov, f0, yE], [m, f0, H + rise], [m, f1, H + rise], roofCol, [s, 0, 1], ruv(f1 - f0, sl));
    const tuv = [[0, H / 8], [W / 8, H / 8], [W / 16, (H + rise) / 8]];
    XP.tri3(B.metal, F, [0, 0, H], [W, 0, H], [m, 0, H + rise], wall, [0, -1, 0], tuv);
    XP.tri3(B.metal, F, [W, D, H], [0, D, H], [m, D, H + rise], wall, [0, 1, 0], tuv);
    for (const [u, f] of [[-ov - 0.02, -1], [W + ov + 0.02, 1]]) XP.quad(B.plain, F, [u, f0, yE - 0.3], [u, f1, yE - 0.3], [u, f1, yE + 0.02], [u, f0, yE + 0.02], steel, [f, 0, 0]);
    // skylight strips on both slopes
    const a = W * 0.17, b = W * 0.26, v0 = D * 0.18, v1 = D * 0.82, y = (u) => H + u * s + 0.05;
    XP.quad(B.glass, F, [a, v0, y(a)], [a, v1, y(a)], [b, v1, y(b)], [b, v0, y(b)], glass, [-s, 0, 1]);
    XP.quad(B.glass, F, [W - a, v1, y(a)], [W - a, v0, y(a)], [W - b, v0, y(b)], [W - b, v1, y(b)], glass, [s, 0, 1]);
    top = H + rise;
  } else if (kind === "barrel") {
    // low segmental barrel vault spanning the width, arched end walls facing the street
    const rise = W * 0.11, Rr = (W * W / 4 + rise * rise) / (2 * rise), yc = H + rise - Rr, half = Math.asin(W / 2 / Rr), N = 5, pts = [], th = [];
    for (let i = 0; i <= N; i++) { const t = -half + 2 * half * i / N; th.push(t); pts.push([W / 2 + Rr * Math.sin(t), yc + Rr * Math.cos(t)]); }
    const seg = Rr * 2 * half / N;
    for (let i = 0; i < N; i++) {
      const [ua, ya] = pts[i], [ub, yb] = pts[i + 1], tm = (th[i] + th[i + 1]) / 2, out = [Math.sin(tm), 0, Math.cos(tm)];
      XP.quad(B.metal, F, [ua, -0.25, ya], [ua, D + 0.25, ya], [ub, D + 0.25, yb], [ub, -0.25, yb], roofCol, out, ruv(D + 0.5, seg));
      XP.tri3(B.metal, F, [ua, 0, ya], [ub, 0, yb], [W / 2, 0, H], wall, [0, -1, 0], [[ua / 8, ya / 8], [ub / 8, yb / 8], [W / 16, H / 8]]);
      XP.tri3(B.metal, F, [ub, D, yb], [ua, D, ya], [W / 2, D, H], wall, [0, 1, 0], [[ub / 8, yb / 8], [ua / 8, ya / 8], [W / 16, H / 8]]);
      if (i === 2) { // crown roof-light, lifted off the sheeting
        const e = 0.06, A = [ua + out[0] * e, ya + out[2] * e], Bq = [ub + out[0] * e, yb + out[2] * e];
        XP.quad(B.glass, F, [A[0], D * 0.12, A[1]], [A[0], D * 0.88, A[1]], [Bq[0], D * 0.88, Bq[1]], [Bq[0], D * 0.12, Bq[1]], glass, out);
      }
    }
    for (const [u, f] of [[-0.06, -1], [W + 0.06, 1]]) XP.quad(B.plain, F, [u, -0.25, H - 0.3], [u, D + 0.25, H - 0.3], [u, D + 0.25, H + 0.03], [u, -0.25, H + 0.03], steel, [f, 0, 0]);
    top = H + rise;
  } else {
    // north-light sawtooth: teeth run back into the lot so the street sees the serrated profile
    const n = Math.max(3, Math.round(W / 10)), tw = W / n, rise = 2.3, sl = Math.hypot(tw, rise);
    for (let i = 0; i < n; i++) {
      const ua = i * tw, ub = ua + tw;
      XP.quad(B.metal, F, [ua, -0.25, H], [ua, D + 0.25, H], [ub, D + 0.25, H + rise], [ub, -0.25, H + rise], roofCol, [-rise, 0, tw], ruv(D + 0.5, sl));
      XP.quad(B.glass, F, [ub, 0, H], [ub, D, H], [ub, D, H + rise - 0.05], [ub, 0, H + rise - 0.05], glass, [1, 0, 0]);
      XP.tri3(B.metal, F, [ua, 0, H], [ub, 0, H], [ub, 0, H + rise], wall, [0, -1, 0], [[ua / 8, H / 8], [ub / 8, H / 8], [ub / 8, (H + rise) / 8]]);
      XP.tri3(B.metal, F, [ub, D, H], [ua, D, H], [ub, D, H + rise], wall, [0, 1, 0], [[ub / 8, H / 8], [ua / 8, H / 8], [ub / 8, (H + rise) / 8]]);
    }
    top = H + rise; sidePipes = false;
  }
  // downpipes: down the side walls from the eave gutters, or down the front corners (sawtooth valleys)
  const pipe = C("#66696b");
  if (sidePipes) for (const [u, f] of [[-0.12, -1], [W + 0.12, 1]]) XP.quad(B.plain, F, [u, 0.25, 0], [u, 0.5, 0], [u, 0.5, H - 0.1], [u, 0.25, H - 0.1], pipe, [f, 0, 0]);
  else {
    XP.panel(B.plain, F, 0.12, 0.36, -0.12, dockY, H, pipe);
    XP.panel(B.plain, F, W - 0.36, W - 0.12, -0.12, annex ? 3.5 : dockY, H, pipe);
  }
  // faded company livery band + pinstripe, and replacement / rust-through sheeting
  const livery = C(pick(r, ["#8E3A2C", "#2E4E6A", "#3A5A46", "#A88A44", "#D8D2C2"]), 0.12 + r() * 0.2);
  XP.panel(B.metal, F, 0.4, W - 0.4, -0.04, H - 2.0, H - 1.1, livery, -1, 8, 8);
  if (H - 2.6 - 5.4 > 0.8) {
    const pw = 2.5 + r() * 3.5, pu = 0.6 + r() * (W - pw - 1.2), py = 5.4 + r() * 0.6;
    XP.panel(B.metal, F, pu, pu + pw, -0.02, py, H - 2.6, C(pick(r, ["#8a6a54", "#9a9890", "#86705e"]), r() * 0.1), -1, 8, 8);
  }
  // loading dock: concrete platform at truck-bed height with a worn safety-yellow nosing
  const dockU1 = annex ? W - 7 : W;
  F.skirt(B.concrete, 0, dockU1, dockV, 0, sk);
  F.box(B.concrete, B.concrete, 0, dockU1, dockV, 0, 0, dockY, conc, conc, 4, 4, annex ? "fl" : "flr");
  XP.panel(B.plain, F, 0, dockU1, dockV - 0.01, dockY - 0.16, dockY, C("#b39a3e", 0.2 + r() * 0.15), -1);
  // roll-up doors at dock height: steel jamb surround, slatted door, black rubber dock bumpers
  const doorEnd = annex ? W - 7.3 : W - 0.5;
  for (let uc = 5.25, k = 0; uc + 2.25 <= doorEnd && k < 3; uc += 9, k++) {
    XP.panel(B.plain, F, uc - 2.0, uc + 2.0, -0.03, dockY, dockY + 3.85, C("#3c3f42"));
    XP.panel(B.door, F, uc - 1.75, uc + 1.75, -0.07, dockY, dockY + 3.6, C("#ffffff", r() * 0.2));
    for (const bu of [uc - 1.75, uc + 1.4]) XP.panel(B.plain, F, bu, bu + 0.35, dockV - 0.03, 0.3, 1.0, C("#1c1c1e"));
  }
  // dock stairs down to the yard at the left end
  XP.dockStairs(B.concrete, F, 0.4, 1.9, dockV, dockY, conc, C("#8a8478"));
  const solid = [[0, W, 0, D, top], [0, dockU1, dockV, 0, dockY]];
  if (annex) {
    // stucco dock office with coping and a steel man-door
    F.skirt(B.concrete, W - 7, W, aV, 0, sk);
    F.box(B.stucco, B.roof, W - 7, W, aV, 0, 0, 3.5, annexCol, C("#6e6a64"), 16, 14, "flr");
    XP.panel(B.plain, F, W - 7.04, W + 0.04, aV - 0.06, 3.3, 3.72, C("#c8c2b6"));
    XP.quad(B.plain, F, [W - 7.04, aV - 0.06, 3.72], [W + 0.04, aV - 0.06, 3.72], [W + 0.04, aV + 0.3, 3.72], [W - 7.04, aV + 0.3, 3.72], C("#c8c2b6"), [0, 0, 1]);
    XP.panel(B.door, F, W - 2.0, W - 1.0, aV - 0.03, 0.04, 2.2, C("#7a8a8c"));
    XP.panel(B.lamp, F, W - 1.7, W - 1.3, aV - 0.05, 2.45, 2.65, null);
    solid.push([W - 7, W, aV, 0, 3.5]);
  }
  const doors = [{ u: 5.25, v: -2.2, kind: "warehouse", name: "Warehouse", roller: true, u0: 0, u1: W, depth: D, face: "none", ws: 0, front: 0 }];
  return { h: top, solid, doors };
}

// Brick union hall: granite plinth, pilasters framing the sign frieze, overhanging cornice,
// tie-rod hung entrance canopy, wall sconces and a flagpole with the local's colours.
export function longshoreHall(kit, F, W, D, R, o = {}) {
  const B = kit.B, H = 10.5, m = W / 2, brick = C("#A86854"), dark = C("#8e5444"), stone = C("#c4bcae");
  F.skirt(B.concrete, 0, W, 0, D, o.skirt || 0);
  F.box(B.brick, B.roof, 0, W, 0, D, 0, H, brick, C("#6e6a64"));
  // granite base course (split around the door the world frames at u = m)
  XP.panel(B.concrete, F, 0, m - 1.5, -0.03, 0, 0.9, stone, -1);
  XP.panel(B.concrete, F, m + 1.5, W, -0.03, 0, 0.9, stone, -1);
  // stone door surround behind the entry frame
  XP.panel(B.plain, F, m - 1.5, m + 1.5, -0.02, 0, 3.0, stone, -1);
  // pilasters framing the central bay, running up under the cornice
  // (snapped to the brick facade's 4 m window-bay joints, same texture offset hash as Frame.box)
  const uo = Math.abs(Math.sin(F.o[0] * 12.9898 + F.o[2] * 78.233) * 43758.5453) % 1, off = (((-16 * uo) % 4) + 4) % 4;
  const snap = (u) => off + 4 * Math.round((u - off) / 4), pL = snap(m - 7.5), pR = snap(m + 7.5);
  // faces are UV-pinned to the solid brick between window columns so no window fragments show on them
  const pv = (w) => [[15 / 64, 0], [15 / 64 + w / 16, 0], [15 / 64 + w / 16, H / 14], [15 / 64, H / 14]];
  for (const pc of [pL, pR]) {
    const a = pc - 0.25, b = pc + 0.25, d = -0.36;
    XP.quad(B.brick, F, [a, d, 0], [b, d, 0], [b, d, H], [a, d, H], dark, [0, -1, 0], pv(0.5));
    XP.quad(B.brick, F, [a, 0, 0], [a, d, 0], [a, d, H], [a, 0, H], dark, [-1, 0, 0], pv(0.36));
    XP.quad(B.brick, F, [b, d, 0], [b, 0, 0], [b, 0, H], [b, d, H], dark, [1, 0, 0], pv(0.36));
  }
  // sign frieze between the pilasters
  F.sign3D(B.signs, B.plain, kit, sign(kit, "LONGSHORE HALL"), pL + 0.5, pR - 0.5, -0.3, H - 2.7, H - 0.5, C("#ffffff"));
  // cornice parapet (front overhangs the facade) + back parapet
  const cap = C("#d2cabc");
  F.box(B.plain, B.plain, -0.15, W + 0.15, -0.5, 0.3, H, H + 0.9, cap, cap, 8, 8, "flr");
  F.box(B.plain, B.plain, 0, W, D - 0.35, D, H, H + 0.85, C("#98604E"), C("#98604E"), 8, 8, "fb");
  // entrance canopy hung on tie-rods
  const cy = 3.2, cv = -2.4;
  F.box(B.plain, B.plain, m - 3, m + 3, cv, 0, cy, cy + 0.3, C("#D8D0C2"), C("#D8D0C2"), 4, 4, "flr");
  F.under(B.plain, m - 3, m + 3, cv, 0, cy, C("#bcb4a6"));
  for (const u of [m - 2.6, m + 2.6]) XP.strut(B.plain, F, [u, -0.02, cy + 2.8], [u, cv + 0.15, cy + 0.3], [0.04, 0, 0], C("#2a2c30"), [0, -1, 0]);
  // wall sconces flanking the doors
  for (const u of [m - 2.1, m + 2.1]) XP.panel(B.lamp, F, u - 0.15, u + 0.15, -0.08, 2.3, 2.75, null);
  // flagpole with the union flag
  F.box(B.plain, null, 1.0, 1.15, -1.0, -0.85, -(o.skirt || 0), 12, C("#cccccc"), null, 8, 8);
  XP.quad(B.plain, F, [1.15, -0.92, 10.6], [3.2, -0.92, 10.75], [3.2, -0.92, 11.75], [1.15, -0.92, 11.9], C("#9c2a22"), [0, -1, 0]);
  return { h: H + 0.9, doors: [{ u: m, v: 0, kind: "hall", name: "Longshore Hall", u0: 0, u1: W, depth: D, face: "stucco", ws: 0 }] };
}

// Ship-to-shore container crane: red portal legs on rail bogies, braced sill/portal beams,
// boom with seaward outreach and landside backreach, A-frame apex with fore/back stays,
// machinery house, trolley cab with hoist ropes and container spreader.
export function crane(kit, F, R) {
  const B = kit.B, red = C("#9A2E22"), white = C("#D4D0C8"), yel = C("#C88E24"), g = 16, H = 26, P = B.plain;
  for (const [u, v] of [[0, 0], [g, 0], [0, 12], [g, 12]]) {
    F.box(P, null, u, u + 0.9, v, v + 0.9, 1.4, H, red, null, 8, 8);
    // rail bogie (wheel truck) under each leg
    F.box(B.concrete, B.concrete, u - 0.35, u + 1.25, v - 0.45, v + 1.35, 0, 1.4, C("#3e4044"), C("#3e4044"), 4, 4);
  }
  // crane rails along the quay (u) under both leg lines
  for (const v of [0.45, 12.45]) XP.quad(P, F, [-6, v - 0.12, 0.04], [g + 7, v - 0.12, 0.04], [g + 7, v + 0.12, 0.04], [-6, v + 0.12, 0.04], C("#4a4c4e"), [0, 0, 1]);
  // sill beams (along v, joining sea & land legs) and portal ties (along u)
  for (const y of [8, 17]) {
    F.box(P, P, 0.2, 0.7, 0, 12.9, y, y + 0.6, red, red, 4, 4, "lr");
    F.box(P, P, g + 0.2, g + 0.7, 0, 12.9, y, y + 0.6, red, red, 4, 4, "lr");
  }
  F.box(P, P, 0, g + 0.9, 0.2, 0.7, 8, 8.6, white, white, 4, 4, "fb");
  F.box(P, P, 0, g + 0.9, 12.2, 12.7, 8, 8.6, white, white, 4, 4, "fb");
  // K-bracing in the side frames between the sill beams
  for (const u of [0.45, g + 0.45]) {
    XP.strut(P, F, [u, 0.9, 8.6], [u, 6.45, 17], [0, 0, 0.2], white, [1, 0, 0]);
    XP.strut(P, F, [u, 12, 8.6], [u, 6.45, 17], [0, 0, 0.2], white, [1, 0, 0]);
  }
  // portal head beam & boom (seaward outreach to v=-40, backreach to v=26), red boom tip
  F.box(P, P, -1, g + 2, -1, 13.5, H, H + 2.2, red, red, 8, 8);
  F.box(P, P, g / 2 - 1, g / 2 + 1.5, -40, 26, H + 2.2, H + 3.4, white, white, 8, 8);
  F.under(P, g / 2 - 1, g / 2 + 1.5, -40, -1, H + 2.2, C("#a8a49c"));
  F.box(P, P, g / 2 - 1.05, g / 2 + 1.55, -40.3, -36, H + 2.15, H + 3.5, red, red, 4, 4, "flr");
  // machinery house on the backreach
  F.box(P, P, g / 2 - 1.6, g / 2 + 2.1, 15, 22, H + 3.4, H + 6.2, white, C("#8a8680"), 8, 8);
  // A-frame apex & stays to boom tip and backreach
  const ap = [g / 2 + 0.25, 4.5, H + 13];
  for (const du of [-0.9, 1.4]) {
    const u = g / 2 + du, au = ap[0] + du * 0.3;
    XP.strut(P, F, [u, 1.5, H + 3.4], [au, ap[1], ap[2]], [0, 0.25, 0], red, [1, 0, 0]);
    XP.strut(P, F, [u, 8.5, H + 3.4], [au, ap[1], ap[2]], [0, 0.25, 0], red, [1, 0, 0]);
    XP.strut(P, F, [au, ap[1], ap[2]], [u, -36, H + 3.4], [0, 0, 0.07], C("#2e3034"), [1, 0, 0]);
    XP.strut(P, F, [au, ap[1], ap[2]], [u, 24, H + 3.4], [0, 0, 0.07], C("#2e3034"), [1, 0, 0]);
  }
  // trolley cab under the boom, hoist ropes and spreader
  F.box(P, P, g / 2 - 1.5, g / 2 + 2, -8, -4, H - 3.5, H, yel, yel, 8, 8);
  F.under(P, g / 2 - 1.5, g / 2 + 2, -8, -4, H - 3.5, C("#8a6a2a"));
  for (const v of [-7.4, -4.6]) XP.strut(P, F, [g / 2 + 0.25, v, H - 3.5], [g / 2 + 0.25, v, 13.4], [0.05, 0, 0], C("#26282c"), [1, 0, 0]);
  F.box(P, P, g / 2 - 1.1, g / 2 + 1.6, -9.2, -2.8, 12.8, 13.4, yel, yel, 4, 4);
  return { h: H + 6.2 };
}

// Cylindrical tank. Port fuel tanks (tall) get a shallow cone roof, caged ladder and rust streaks;
// short bowls (Palm Square fountain tiers) become open stone basins with a coping rim so the
// water surface inside shows; mid-height drums are solid stone pedestals.
export function tank(kit, F, r, H, col) {
  const B = kit.B, segs = 12;
  const ring = (t) => [Math.cos(t), Math.sin(t)];
  if (H < 2.5) {
    F.arc(B.concrete, r, r, r, 0, Math.PI * 2, 0, H, col, null, null, segs, 8, 8);
    const ri = Math.max(0.1, r - 0.3);
    for (let i = 0; i < segs; i++) {
      const [c0, s0] = ring(i / segs * Math.PI * 2), [c1, s1] = ring((i + 1) / segs * Math.PI * 2);
      XP.quad(B.concrete, F, [r + c0 * ri, r + s0 * ri, H], [r + c0 * r, r + s0 * r, H], [r + c1 * r, r + s1 * r, H], [r + c1 * ri, r + s1 * ri, H], col, [0, 0, 1]);
    }
    return { h: H };
  }
  if (H < 8) { F.arc(B.concrete, r, r, r, 0, Math.PI * 2, 0, H, col, B.concrete, col, segs, 8, 8); return { h: H }; }
  F.arc(B.metal, r, r, r, 0, Math.PI * 2, 0, H, col, null, null, segs, 8, 8);
  // shallow cone roof with a small eave
  const ah = r * 0.18, roofC = C("#8a8a86"), re = r + 0.15;
  for (let i = 0; i < segs; i++) {
    const [c0, s0] = ring(i / segs * Math.PI * 2), [c1, s1] = ring((i + 1) / segs * Math.PI * 2);
    XP.tri3(B.metal, F, [r + c0 * re, r + s0 * re, H - 0.05], [r + c1 * re, r + s1 * re, H - 0.05], [r, r, H + ah], roofC, [0, 0, 1], [[0, 0], [r * 0.8, 0], [r * 0.4, r * 0.5]]);
  }
  // caged ladder on the v = 0 side
  XP.quad(B.plain, F, [r - 0.35, -0.12, 0.3], [r + 0.35, -0.12, 0.3], [r + 0.35, -0.12, H + 1.0], [r - 0.35, -0.12, H + 1.0], C("#3a3c40"), [0, -1, 0]);
  XP.quad(B.plain, F, [r - 0.4, -0.8, 2.4], [r + 0.4, -0.8, 2.4], [r + 0.4, -0.8, H + 1.0], [r - 0.4, -0.8, H + 1.0], C("#2e3034"), [0, -1, 0]);
  // rust / weep streaks below the roof seam
  for (const t of [0.6, 2.2, 3.9]) {
    const [ca, sa] = ring(t), rr = r + 0.03, w = 0.5;
    XP.quad(B.plain, F, [r + ca * rr - sa * w, r + sa * rr + ca * w, H * 0.45], [r + ca * rr + sa * w, r + sa * rr - ca * w, H * 0.45], [r + ca * rr + sa * w, r + sa * rr - ca * w, H - 0.2], [r + ca * rr - sa * w, r + sa * rr + ca * w, H - 0.2], C("#8a6448"), [ca, sa, 0]);
  }
  return { h: H + ah };
}

/* ---------- Bellwether Houses (walkable backyards, porch posts, hill skirts) ---------- */
export function house(kit, F, W, D, R, o = {}) {
  // Spend exactly the R() draws the old builder did (keeps the rest of the city layout stable);
  // all styling comes from a local stream seeded by them (see ext_suburb.js).
  const q = [];
  for (let i = 0; i < 9; i++) q.push(R());
  if (D - 1.2 - Math.min(D - 6, 8 + q[4] * 3) > 8) q.push(R());
  return suburbHouse(kit, F, W, D, q, o, PALETTES);
}

/* ---------- 5 Authored Landmarks (Hospital, Precinct, Club Velvet, Gun Shop, Chop Shop) ---------- */
export function hospital(kit, F, W, D, R, o = {}) {
  const B = kit.B, FH = 3.8, H = FH * 4, main = C("#CED4D6"), white = C("#E8ECEC"), accent = C("#2E6D76"), red = C("#B82626");
  const sk = o.skirt || 0, du = W / 2, P = 1.0, T = 3.2;   // T = width of the white stair towers at each end
  F.skirt(B.concrete, 0, W, 0, D, sk);
  // ---- front: glazed lobby, concrete wings, floors aligned to the 3.8 m bands
  const [, bw] = bays(W - 2 * T, 3.6), [, bd] = bays(D);
  storefront(F, B, du - 5, du + 5, du, main, C("#8c9498"), FH);
  for (const [a, b] of [[T, du - 5], [du + 5, W - T]]) facade(F, B.concrete_wall, a, 0, b, 0, 0, FH, main, bw, 0, FH);
  facade(F, B.concrete_wall, T, 0, W - T, 0, FH, H, main, bw, 0, FH);
  for (const pu of [du - 5, du + 5]) pier(F, B.plain, pu - 0.25, pu + 0.25, 0.2, 0, FH, white);
  band(F, B.plain, T, 0, W - T, 0, H, H + P, main);
  // end stair towers rise above the parapet; bands run between them (and stop either side of the cross)
  for (const [a, b] of [[0, T], [W - T, W]]) {
    F.box(B.plain, B.plain, a, b, -0.6, 0, 0, H + P + 1.4, white, white, 4, 4, "flr");
    for (let f = 0; f < 4; f++) quad(F, B.glass, a + 1.1, -0.62, b - 1.1, -0.62, f * FH + 1.0, f * FH + 3.2, C("#9fb8c4"), 0, 1, 0, 1, false);
  }
  for (let f = 1; f < 4; f++) {
    const y = f * FH, segs = f === 1 ? [[T, W - T]] : [[T, du - 2.9], [du + 2.9, W - T]];
    for (const [a, b] of segs) ledge(F, B.plain, a, b, -0.35, 0, y - 0.15, y + 0.15, accent);
  }
  // ---- sides & back
  for (const [a0, b0, a1, b1, w] of [[W, 0, W, D, bd], [W, D, 0, D, bw], [0, D, 0, 0, bd]]) {
    facade(F, B.concrete_wall, a0, b0, a1, b1, 0, H, main, w, 0, FH);
    band(F, B.plain, a0, b0, a1, b1, H, H + P, main);
  }
  F.top(B.roof, 0, W, 0, D, H, C("#5c6064"));
  parapetRing(F, B.plain, W, D, H, P, main);
  // ---- ER drive-under canopy, red fascia, sign standing on it, columns at the outer corners
  const e0 = du - 7, e1 = du + 7;
  F.box(B.plain, B.plain, e0, e1, -5.0, 0, 3.95, 4.55, white, C("#b8bcbe"), 4, 4, "flr");
  F.under(B.plain, e0, e1, -5.0, 0, 3.95, C("#dfe3e4"));
  for (const [a0, b0, a1, b1] of [[e0, -5.02, e1, -5.02], [e1 + 0.02, -5.0, e1 + 0.02, 0], [e0 - 0.02, 0, e0 - 0.02, -5.0]]) band(F, B.plain, a0, b0, a1, b1, 4.08, 4.34, red);
  for (const lu of [du - 4, du, du + 4]) F.under(B.lamp, lu - 0.8, lu + 0.8, -3.2, -1.8, 3.93, C("#f4f8ff"));
  const cols = [[e0 + 0.4, -4.6], [e1 - 0.85, -4.6]];
  for (const [pu, pv] of cols) F.box(B.concrete, null, pu, pu + 0.45, pv, pv + 0.45, -sk, 3.95, main, null, 4, 4);
  F.sign3D(B.signs, B.plain, kit, sign(kit, "MARLOWE GENERAL EMERGENCY"), du - 5.5, du + 5.5, -4.95, 4.62, 5.9, C("#ffffff"));
  // ---- lit red cross on a white plate
  F.box(B.plain, B.plain, du - 2.7, du + 2.7, -0.22, 0, 7.95, 12.95, white, white, 4, 4, "flr");
  F.box(B.lamp, B.lamp, du - 0.6, du + 0.6, -0.34, -0.22, 8.4, 12.5, red, red, 4, 4, "flr");
  for (const [a, b] of [[du - 2.2, du - 0.6], [du + 0.6, du + 2.2]]) F.box(B.lamp, B.lamp, a, b, -0.34, -0.22, 9.85, 11.05, red, red, 4, 4, "flr");
  // ---- roof: mechanical penthouse, helipad with an H, AC units in front of the penthouse
  F.box(B.metal, B.roof, 3.6, 10.6, D - 8, D - 2, H, H + 3.2, C("#a8aca8"), C("#5c6064"), 8, 6);
  const hp0 = W - 12.5, hp1 = W - 3.5, hv0 = 4.5, hv1 = 13.5, hy = H + 0.3;
  F.box(B.concrete, B.concrete, hp0, hp1, hv0, hv1, H, hy, C("#8c8c88"), C("#7a7c7a"), 4, 4);
  const hm = (hp0 + hp1) / 2, hvm = (hv0 + hv1) / 2;
  for (const [a, b, c, d] of [[hm - 2, hm - 1.3, hvm - 2.5, hvm + 2.5], [hm + 1.3, hm + 2, hvm - 2.5, hvm + 2.5], [hm - 1.3, hm + 1.3, hvm - 0.35, hvm + 0.35]]) F.top(B.plain, a, b, c, d, hy + 0.02, white);
  for (const [a, b, c, d] of [[hp0, hp1, hv0, hv0 + 0.3], [hp0, hp1, hv1 - 0.3, hv1], [hp0, hp0 + 0.3, hv0 + 0.3, hv1 - 0.3], [hp1 - 0.3, hp1, hv0 + 0.3, hv1 - 0.3]]) F.top(B.plain, a, b, c, d, hy + 0.02, C("#d8b02a"));
  clutter(kit, F, R, 3.6, hp0 - 0.6, 1.0, D - 8.6, H);
  const solid = [[0, W, 0, D, H + P + 1.4], ...cols.map(([pu, pv]) => [pu, pu + 0.45, pv, pv + 0.45, 4.55])];
  return { h: H + P + 1.4, solid, doors: [{ u: du, v: 0, kind: "hospital", name: "Marlowe General ER", u0: 0, u1: W, depth: D, face: "shop", ws: 0 }] };
}

export function precinct(kit, F, W, D, R, o = {}) {
  return XD.precinct(kit, F, W, D, R, o);
}

export function club(kit, F, W, D, R, o = {}) {
  // Club Velvet: dark deco box with a stepped crown, neon-lined portal pilasters framing a
  // marquee canopy (glowing soffit), side blade, and a velvet-rope queue beside the door
  const B = kit.B, H = 8.4, sk = o.skirt || 0, wall = C("#262030"), plum = C("#3a2440"), brass = C("#c4a038");
  const pink = C("#ff38a4"), cyan = C("#30e0ff");
  F.skirt(B.concrete, 0, W, 0, D, sk);
  F.box(B.club_neon, B.roof, 0, W, 0, D, 0, H, C("#ffffff"), C("#3a3840"));
  const du = W / 2, cw = Math.min(8, W - 4) / 2, ch = H + 1.6;
  // stepped parapet crown over the entrance bay with a cyan neon coping line
  F.box(B.plain, B.plain, du - cw, du + cw, 0, 1.0, H, ch, wall, plum, 4, 4);
  F.box(B.plain, B.plain, du - cw * 0.5, du + cw * 0.5, 0.1, 0.9, ch, ch + 0.9, plum, plum, 4, 4);
  F.wall(B.lamp, du - cw, -0.02, du + cw, -0.02, ch - 0.16, ch - 0.06, cyan);
  // portal pilasters (rise into the crown) with vertical pink neon tubes
  const pw = 0.38, pi = 2.0;
  for (const [a, b] of [[du - pi - pw, du - pi], [du + pi, du + pi + pw]]) {
    F.box(B.plain, null, a, b, -0.35, 0, 0, ch, plum, null, 4, 4, "flr");
    F.wall(B.lamp, a + 0.14, -0.37, b - 0.14, -0.37, 0.4, ch - 0.3, pink);
  }
  // marquee canopy spanning between the pilasters, glowing soffit, lightbox on its lip
  F.box(B.plain, null, du - pi, du + pi, -2.4, 0, 3.2, 3.6, wall, null, 4, 4, "flr"); F.top(B.plain, du - pi, du + pi, -2.4, 0, 3.6, wall);
  F.under(B.lamp, du - pi, du + pi, -2.4, -0.35, 3.19, C("#ff9ad0"));
  F.wall(B.lamp, du - pi, -2.42, du + pi, -2.42, 3.24, 3.32, pink);
  F.sign3D(B.signs, B.plain, kit, sign(kit, "CLUB VELVET"), du - 1.8, du + 1.8, -2.32, 3.7, 4.6, C("#ffffff"));
  // vertical blade clear of the portal (1:6 cell)
  const bu = Math.max(1.0, du - pi - pw - 3.4);
  F.vblade(B.blades, B.plain, kit, "VELVET", bu, 0, 3.6, H + 2.4, 1.3, C("#ffffff"));
  // velvet-rope queue line along the facade beside the door
  const stans = [du - pi - pw - 2.6, du - pi - pw - 0.6];
  for (const su of stans) F.box(B.plain, B.plain, su, su + 0.12, -1.66, -1.54, -sk, 1.0, brass, brass, 4, 4);
  F.box(B.plain, null, stans[0] + 0.12, stans[1], -1.63, -1.57, 0.72, 0.8, C("#8a1030"), null, 4, 4, "fb"); F.top(B.plain, stans[0] + 0.12, stans[1], -1.63, -1.57, 0.8, C("#8a1030"));
  const solid = [[0, W, 0, D, H + 2.5], ...stans.map((su) => [su, su + 0.12, -1.66, -1.54, 1.05])];
  return { h: H + 2.5, solid, doors: [{ u: du, v: 0, kind: "club", name: "Club Velvet", u0: 0, u1: W, depth: D, face: "none", ws: 0 }] };
}

// Keys Federal: a limestone bank with a columned portico on two steps, tall windows either side of the doors,
// the name on the entablature. Round the back: the staff door and the power box (heist.js uses both).
export function bank(kit, F, W, D, R, o = {}) {
  const B = kit.B, H = 8.6, sk = o.skirt || 0, du = W / 2;
  const stone = C("#d6cdb8"), trim = C("#bfb49c"), col = C("#e2dac8"), dark = C("#3c4248"), steel = C("#7a7e84");
  F.skirt(B.concrete, 0, W, 0, D, sk);
  for (const [a0, b0, a1, b1] of [[W, 0, W, D], [W, D, 0, D], [0, D, 0, 0]]) F.wall(B.concrete, a0, b0, a1, b1, 0, H, stone, 4, 4);
  F.top(B.roof, 0, W, 0, D, H, C("#6a6660"));
  parapetRing(F, B.plain, W, D, H, 0.8, trim);
  // the front: two runs of tall windows, stone piers between, a plain band up to the parapet
  for (const [a, b] of [[1.0, du - 1.4], [du + 1.4, W - 1.0]]) storefront(F, B, a, b, null, stone, dark, 3.6);
  for (const [a, b] of [[0, 1.0], [du - 1.4, du + 1.4], [W - 1.0, W]]) band(F, B.plain, a, 0, b, 0, 0, 3.6, stone);
  band(F, B.plain, 0, 0, W, 0, 3.6, H, stone);
  ledge(F, B.plain, -0.1, W + 0.1, -0.3, 0, 3.6, 3.82, trim);
  // two broad steps (walkable platforms) under a portico of four columns and the entablature
  const pu0 = Math.max(0.4, du - 5.6), pu1 = Math.min(W - 0.4, du + 5.6);
  F.box(B.concrete, B.concrete, pu0, pu1, -2.7, -0.76, 0, 0.16, trim, trim, 4, 4, "flr");
  F.box(B.concrete, B.concrete, pu0 + 0.4, pu1 - 0.4, -2.3, -0.76, 0.16, 0.32, trim, trim, 4, 4, "flr");
  const cols = [du - 4.4, du - 2.3, du + 2.3, du + 4.4].filter((u) => u - 0.3 > pu0 + 0.4 && u + 0.3 < pu1 - 0.4);
  for (const u of cols) {
    F.box(B.plain, null, u - 0.28, u + 0.28, -2.0, -1.44, 0.32, 5.9, col, null, 4, 4, "fblr");
    F.box(B.plain, B.plain, u - 0.36, u + 0.36, -2.08, -1.36, 0.32, 0.5, trim, trim, 4, 4, "fblr");
    F.box(B.plain, null, u - 0.36, u + 0.36, -2.08, -1.36, 5.9, 6.06, trim, null, 4, 4, "fblr");
  }
  F.box(B.plain, B.plain, pu0 + 0.2, pu1 - 0.2, -2.5, 0, 6.06, 7.4, trim, trim, 4, 4, "flr"); F.under(B.plain, pu0 + 0.2, pu1 - 0.2, -2.5, 0, 6.06, trim);
  F.sign3D(B.signs, B.plain, kit, sign(kit, "KEYS FEDERAL"), du - 3.4, du + 3.4, -2.72, 6.25, 7.2, C("#ffffff"));
  // round the back: the staff door with its frame, the power box beside it
  F.wall(B.entry, du + 0.6, D + 0.05, du - 0.6, D + 0.05, 0.05, 2.2, null, 1.2, 2.2);
  F.box(B.plain, B.plain, du - 0.78, du + 0.78, D, D + 0.16, 2.2, 2.36, dark, dark, 8, 8, "blr");
  F.box(B.plain, B.plain, du + 1.9, du + 2.5, D, D + 0.3, 1.0, 1.75, steel, steel, 4, 4, "blr"); F.under(B.plain, du + 1.9, du + 2.5, D, D + 0.3, 1.0, steel);
  const solid = [[0, W, 0, D, H + 0.8], ...cols.map((u) => [u - 0.3, u + 0.3, -2.0, -1.44, 6.0]), [du + 1.9, du + 2.5, D, D + 0.3, 1.75]];
  const platforms = [[pu0, pu1, -2.7, -0.76, 0.16], [pu0 + 0.4, pu1 - 0.4, -2.3, -0.76, 0.32]];
  return { h: H + 0.8, solid, platforms, doors: [{ u: du, v: 0, kind: "bank", name: "Keys Federal", u0: 0, u1: W, depth: D, face: "shop", ws: 1 }] };
}

export function gunshop(kit, F, W, D, R, o = {}) {
  const B = kit.B, H = 5.4, wall = C("#A09886"), paint = C("#8a7f70"), iron = C("#1e2024"), sk = o.skirt || 0, du = W / 2;
  F.skirt(B.concrete, 0, W, 0, D, sk);
  // concrete-block shell and parapet; the front gets a raised false front carrying the sign and blade
  for (const [a0, b0, a1, b1] of [[W, 0, W, D], [W, D, 0, D], [0, D, 0, 0]]) F.wall(B.concrete, a0, b0, a1, b1, 0, H + 0.7, wall, 4, 4);
  F.top(B.roof, 0, W, 0, D, H, C("#585450"));
  parapetRing(F, B.plain, W, D, H, 0.7, paint);
  const FT = H + 2.1;
  band(F, B.plain, 0, 0, W, 0, 3.4, FT, paint);
  ledge(F, B.plain, -0.1, W + 0.1, -0.3, 0.3, FT, FT + 0.2, iron, true);
  // barred display windows either side of the door, steel bulkheads, rolled-shutter housings
  for (const [a, b] of [[0.9, du - 1.0], [du + 1.0, W - 0.9]]) {
    storefront(F, B, a, b, null, wall, C("#4a4e54"), 3.4);
    for (let u = a + 0.25; u < b - 0.1; u += 0.32) quad(F, B.plain, u, -0.14, u + 0.06, -0.14, 0.5, 2.6, iron, 0, 0.1, 0, 1, false);
    for (const y of [0.5, 2.55]) F.box(B.plain, B.plain, a, b, -0.18, 0, y, y + 0.08, iron, iron, 4, 4, "f");
    ledge(F, B.plain, a - 0.05, b + 0.05, -0.32, 0, 2.85, 3.25, C("#5a5e64"));
  }
  for (const [a, b] of [[0, 0.9], [du - 1.0, du + 1.0], [W - 0.9, W]]) band(F, B.plain, a, 0, b, 0, 0, 3.4, paint);
  for (const [a, b] of [[0, 0.9], [W - 0.9, W]]) pier(F, B.concrete, a, b, 0.12, 0, 3.4, wall);
  F.slab(B.plain, B.plain, 0.5, W - 0.5, -1.4, 0, 3.5, 3.8, C("#2a2c30"));
  F.sign3D(B.signs, B.plain, kit, sign(kit, "KEYS GUN & TACKLE"), du - 4.3, du + 4.3, -0.2, 4.35, 6.4, C("#ffffff"));
  F.vblade(B.blades, B.plain, kit, "GUNS", 0.95, 0, 3.95, FT - 0.15, 1.2, C("#ffffff"));
  return { h: FT + 0.2, solid: [[0, W, 0, D, FT + 0.2]], doors: [{ u: du, v: 0, kind: "gunshop", name: "Keys Gun & Tackle", u0: 0, u1: W, depth: D, face: "shop", ws: 1 }] };
}

// Salt Line Customs (the old chop shop): grimy block-and-tin garage. One bay opening on a dark interior,
// the other shuttered, steel man-door with a caged bulb, boarded windows, rust-bled fascia
// and an oil-stained apron.
export function chopshop(kit, F, W, D, R, o = {}) {
  const B = kit.B, H = 6.2, wall = C("#7e807a"), sk = o.skirt || 0;
  F.skirt(B.concrete, 0, W, 0, D, sk);
  F.box(B.metal, B.roof, 0, W, 0, D, 0, H, wall, C("#56585c"), 8, 6);
  // cinder-block knee wall along the front
  XP.panel(B.concrete, F, 0, W, -0.03, 0, 1.2, C("#8a867c"), -1);
  // rust-bled fascia band under the roof edge
  XP.panel(B.metal, F, 0, W, -0.04, H - 0.7, H, C("#7a4e36"), -1, 8, 8);
  // bay 1: a dark interior (the drive-in) behind a door that tilts up and out as you drive at it (customs.js, garagedoor.js); bay 2 shut
  XP.panel(B.plain, F, 1.5, 6.2, -0.06, 0, 4.1, C("#141416"));
  if (W > 13) XP.panel(B.door, F, W - 6.2, W - 1.5, -0.06, 0, 4.1, C("#c4cab0", 0.15));
  // steel man-door between the bays + caged bulb
  const du = W / 2;
  XP.panel(B.door, F, du - 0.5, du + 0.5, -0.06, 0, 2.2, C("#6c7270"));
  XP.panel(B.lamp, F, du - 0.14, du + 0.14, -0.1, 2.45, 2.7, null);
  F.sign3D(B.signs, B.plain, kit, sign(kit, "SALT LINE CUSTOMS"), du - 4.6, du + 4.6, -0.24, 4.3, 5.4, C("#ffffff"));
  // boarded-up window on the side wall
  XP.quad(B.wood, F, [-0.04, 4, 2.2], [-0.04, 6.6, 2.2], [-0.04, 6.6, 3.5], [-0.04, 4, 3.5], C("#b8a488"), [-1, 0, 0]);
  // oil-stained concrete apron in front of the bays (only on flat lots)
  if (sk <= 0.05) {
    XP.quad(B.concrete, F, [0.6, -1.9, 0.03], [W - 0.6, -1.9, 0.03], [W - 0.6, 0, 0.03], [0.6, 0, 0.03], C("#8c877c"), [0, 0, 1]);
    XP.quad(B.plain, F, [2.4, -1.5, 0.045], [4.9, -1.5, 0.045], [4.9, -0.2, 0.045], [2.4, -0.2, 0.045], C("#2a2826"), [0, 0, 1]);
  }
  return { h: H + 0.5, doors: [{ u: 3.85, v: 0, kind: "garage", name: "Salt Line Customs", roller: true, u0: 0, u1: W, depth: D, face: "none", ws: 0 }] };
}
