/* The Vanes' house in Bellwether, the suburbs: the player's home. One of a kind, placed on purpose
   (world.js) rather than whichever building happened to be nearest the spawn.
   A two-storey Florida stucco house on a proper lot: tile hip roof with real eaves and a chimney through the
   roof plane, a deep covered porch on four posts with steps down to a front walk, an attached garage you can
   drive into and walk round (one car's space; its door tilts up and out, homegarage.js) with a driveway apron to the kerb, hedges along the front with gaps for the walk and the drive, side windows,
   and a pool in the back yard. Frame: u along the street, v into the lot (the kerb side is v < 0). */
import * as THREE from "three";

const C = (h) => new THREE.Color(h);

export function playerHouse(kit, F, W, D, R, o = {}) {
  const B = kit.B, platforms = [];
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
  const wall = C("#E4D6BE"), trim = C("#F2ECE0"), teal = C("#2F7F86"), roofC = C("#ffffff"), conc = C("#C9C2B6"), hedge = C("#3E6B34");
  // the house: 12 m along the street, 9.5 m deep, two floors
  const u0 = 2.5, u1 = 14.5, v0 = 4.2, v1 = 13.7, H = 6.2;
  F.skirt(B.concrete, u0, u1, v0, v1, localSkirt(u0, u1, v0, v1));
  F.box(B.stucco, null, u0, u1, v0, v1, 0, H, wall, null, 14, 12);
  // a band between the floors and a plinth: the stucco reads as built, not a box
  F.box(B.plain, null, u0 - 0.06, u1 + 0.06, v0 - 0.06, v1 + 0.06, 2.95, 3.15, trim, null, 4, 4);
  F.box(B.plain, null, u0 - 0.05, u1 + 0.05, v0 - 0.05, v1 + 0.05, 0, 0.35, C("#B9AE9C"), null, 4, 4);
  // the roof: hip, tile, eaves 0.6 m past the walls, a fascia under the eave edge so it meets the walls cleanly
  F.slab(B.plain, B.plain, u0 - 0.6, u1 + 0.6, v0 - 0.6, v1 + 0.6, H - 0.05, H + 0.12, trim);
  F.hip(B.tile, u0 - 0.6, u1 + 0.6, v0 - 0.6, v1 + 0.6, H + 0.12, 2.6, roofC);
  // chimney: rises from inside the footprint, through the roof plane, capped
  F.box(B.brick || B.stucco, B.plain, u0 + 1.2, u0 + 2.1, v1 - 2.6, v1 - 1.7, H, H + 3.4, C("#9A6A52"), C("#5a4a40"), 4, 4);
  F.box(B.plain, B.plain, u0 + 1.1, u0 + 2.2, v1 - 2.7, v1 - 1.6, H + 3.4, H + 3.55, C("#6a5e54"), C("#5a4a40"), 4, 4);

  // the porch: deck slab, four posts on the deck, a roof under the house's eave, three steps down to the walk
  const pu0 = u0 + 0.6, pu1 = u0 + 7.4, pv0 = v0 - 2.4, door = u0 + 4.0;
  { const d = localSkirt(pu0, pu1, pv0, v0); if (d > 0.05) F.box(B.concrete, null, pu0, pu1, pv0, v0, -d, 0, C("#7d7970"), null, 4, 4, "flr"); }
  F.slab(B.wood, B.wood, pu0, pu1, pv0, v0, 0, 0.32, C("#8a6e52"));
  platforms.push([pu0, pu1, pv0, v0, 0.32]);
  for (let k = 0; k < 3; k++) {   // steps, centred on the door, each 0.1 lower and 0.3 further out
    const y = Math.max(0.04, 0.32 - (k + 1) * 0.1), sv0 = pv0 - 0.3 * (k + 1), sv1 = pv0 - 0.3 * k;
    const d = localSkirt(door - 0.9, door + 0.9, sv0, sv1);
    F.slab(B.concrete, B.concrete, door - 0.9, door + 0.9, sv0, sv1, -d, y, conc);
    platforms.push([door - 0.9, door + 0.9, sv0, sv1, y]);
  }
  const posts = [pu0 + 0.1, pu0 + 2.3, pu1 - 2.4, pu1 - 0.3];
  for (const pu of posts) F.box(B.plain, null, pu, pu + 0.2, pv0 + 0.08, pv0 + 0.28, 0.32, 2.95, trim, null, 4, 4);
  F.slab(B.plain, B.plain, pu0 - 0.15, pu1 + 0.15, pv0 - 0.15, v0, 2.95, 3.15, trim);
  F.awning(B.tile, pu0 - 0.25, pu1 + 0.25, v0, 3.75, 2.6, 0.6, roofC);   // the porch roof, sloping off the house wall
  // porch rail either side of the steps
  for (const [a, b] of [[pu0 + 0.3, door - 1.0], [door + 1.0, pu1 - 0.2]]) {
    F.box(B.plain, null, a, b, pv0 + 0.12, pv0 + 0.2, 1.1, 1.18, trim, null, 4, 4);
    for (let u = a; u <= b; u += 0.32) F.box(B.plain, null, u, u + 0.05, pv0 + 0.13, pv0 + 0.19, 0.32, 1.1, trim, null, 4, 4);
  }

  // the garage, attached on the right: one floor, its own hip roof, open inside (walls 15 cm thick), a door that
  // tilts up and out over the opening (homegarage.js owns the door, the saved car and what's inside)
  const g0 = u1 + 0.05, g1 = u1 + 5.6, gv0 = v0 + 0.8, gv1 = v1 - 0.6, GH = 3.1, gt = 0.15, gi = C("#d6cfc2");
  F.skirt(B.concrete, g0, g1, gv0, gv1, localSkirt(g0, g1, gv0, gv1));
  F.box(B.stucco, null, g0, g1, gv0, gv1, 0, GH, wall, null, 16, 14, "brl");
  F.wall(B.stucco, g0, gv0, g0 + 0.5, gv0, 0, GH, wall, 16, 14); F.wall(B.stucco, g1 - 0.5, gv0, g1, gv0, 0, GH, wall, 16, 14);
  F.wall(B.stucco, g0 + 0.5, gv0, g1 - 0.5, gv0, 2.5, GH, wall, 16, 14);
  // inside: the walls' inner faces, the door's jambs and head, a concrete floor (walkable, a platform at its height)
  F.wall(B.plain, g0 + gt, gv0 + gt, g0 + gt, gv1 - gt, 0, GH - 0.05, gi, 4, 4); F.wall(B.plain, g1 - gt, gv1 - gt, g1 - gt, gv0 + gt, 0, GH - 0.05, gi, 4, 4);
  F.wall(B.plain, g0 + gt, gv1 - gt, g1 - gt, gv1 - gt, 0, GH - 0.05, gi, 4, 4);
  F.wall(B.plain, g0 + 0.5, gv0 + gt, g0 + gt, gv0 + gt, 0, GH - 0.05, gi, 4, 4); F.wall(B.plain, g1 - gt, gv0 + gt, g1 - 0.5, gv0 + gt, 0, GH - 0.05, gi, 4, 4);
  F.wall(B.plain, g1 - 0.5, gv0 + gt, g0 + 0.5, gv0 + gt, 2.5, GH - 0.05, gi, 4, 4);
  F.wall(B.plain, g0 + 0.5, gv0, g0 + 0.5, gv0 + gt, 0, 2.5, gi, 4, 4); F.wall(B.plain, g1 - 0.5, gv0 + gt, g1 - 0.5, gv0, 0, 2.5, gi, 4, 4);
  F.under(B.plain, g0 + 0.5, g1 - 0.5, gv0, gv0 + gt, 2.5, gi);
  F.top(B.concrete, g0 + gt, g1 - gt, gv0, gv1 - gt, 0.05, C("#b8b2a6"), 4);
  platforms.push([g0 + gt, g1 - gt, gv0, gv1 - gt, 0.05]);
  F.slab(B.plain, B.plain, g0 - 0.4, g1 + 0.45, gv0 - 0.45, gv1 + 0.45, GH - 0.05, GH + 0.1, trim);
  F.hip(B.tile, g0 - 0.4, g1 + 0.45, gv0 - 0.45, gv1 + 0.45, GH + 0.1, 1.3, roofC);
  // a coach light either side of the garage door
  for (const u of [g0 + 0.25, g1 - 0.25]) F.box(B.lamp, B.lamp, u - 0.1, u + 0.1, gv0 - 0.18, gv0 - 0.02, 2.1, 2.42, null, null, 4, 4);

  // the drive: apron from the kerb to the garage door; the front walk from the kerb to the steps
  { const d = localSkirt(g0 + 0.2, g1 - 0.2, -0.3, gv0); F.slab(B.concrete, B.concrete, g0 + 0.2, g1 - 0.2, -0.3, gv0, -d, 0.05, conc); }
  { const d = localSkirt(door - 0.65, door + 0.65, -0.3, pv0 - 0.9); F.slab(B.concrete, B.concrete, door - 0.65, door + 0.65, -0.3, pv0 - 0.9, -d, 0.05, conc); }
  // hedges along the front, open for the walk and the drive; a low hedge down each side of the lot
  const solid = [[u0, u1, v0, v1, H], [g0, g0 + gt, gv0, gv1, GH], [g1 - gt, g1, gv0, gv1, GH], [g0, g1, gv1 - gt, gv1, GH], [g0, g0 + 0.5, gv0, gv0 + gt, GH], [g1 - 0.5, g1, gv0, gv0 + gt, GH]];
  const hed = (a, b, va, vb) => {
    if (b - a < 0.4 || vb - va < 0.2) return;
    const yl = yLocal((a + b) / 2, (va + vb) / 2);
    const yBot = Math.min(yLocal(a, va), yLocal(b, va), yLocal(a, vb), yLocal(b, vb), yl) - 0.25;
    const yTop = yl + 0.85;
    F.box(B.plain, B.plain, a, b, va, vb, yBot, yTop, hedge, C("#4A7A3E"), 4, 4);
    solid.push([a, b, va, vb, yTop]);
  };
  hed(0.3, door - 1.2, 0.1, 0.8); hed(door + 1.2, g0 - 0.2, 0.1, 0.8);
  hed(0.1, 0.8, 1.2, D - 1); hed(W - 0.8, W - 0.1, gv1 + 1, D - 1);
  for (const pu of posts) solid.push([pu, pu + 0.2, pv0 + 0.08, pv0 + 0.28, 3]);
  // shrubs under the front windows, either side of the porch
  for (const u of [pu1 + 0.6, pu1 + 2.6]) if (u + 1.4 < u1) {
    const y0 = Math.min(0, yLocal(u, v0 - 0.9), yLocal(u + 1.4, v0 - 0.9)) - 0.15;
    F.box(B.plain, B.plain, u, u + 1.4, v0 - 0.9, v0 - 0.15, y0, 0.7, hedge, C("#4A7A3E"), 4, 4);
  }

  // the back yard: a pool with a deck
  const pool = { u0: u0 + 1.5, u1: u0 + 8.5, v0: v1 + 3.2, v1: Math.min(D - 1.5, v1 + 7.6) };
  if (pool.v1 - pool.v0 > 2.5) {
    const ppu0 = pool.u0 - 0.6, ppu1 = pool.u1 + 0.6, ppv0 = pool.v0 - 0.6, ppv1 = pool.v1 + 0.6;
    const pyMin = Math.min(yLocal(ppu0, ppv0), yLocal(ppu1, ppv0), yLocal(ppu0, ppv1), yLocal(ppu1, ppv1));
    const pyMax = Math.max(yLocal(ppu0, ppv0), yLocal(ppu1, ppv0), yLocal(ppu0, ppv1), yLocal(ppu1, ppv1));
    const pTop = pyMax + 0.12;
    F.box(B.concrete, B.concrete, ppu0, ppu1, ppv0, ppv1, pyMin - 0.4, pTop, C("#D2CBBE"), C("#D2CBBE"), 4, 4);
    F.top(B.water, pool.u0, pool.u1, pool.v0, pool.v1, pTop + 0.04, C("#ffffff"), 4);
    platforms.push([ppu0, ppu1, ppv0, ppv1, pTop]);
    pool.y = pTop + 0.04;   // the water surface, for swimming (world.waterAt)
  }
  return {
    h: H + 2.6, pool: pool.v1 - pool.v0 > 2.5 ? pool : null, yard: true, solid, platforms,
    doors: [{ u: door, v: v0, kind: "house", name: "Home", u0, u1, depth: v1 - v0, face: "stucco", ws: u0, home: true }],
    porch: { u: door, v: 0.6, face: true },   // where you start: on the front walk by the hedge gap, facing the house
    // the garage's inside (u, v in this frame), its door opening and floor height: homegarage.js
    garage: { u0: g0 + gt, u1: g1 - gt, v0: gv0 + gt, v1: gv1 - gt, du0: g0 + 0.5, du1: g1 - 0.5, dv: gv0, dh: 2.5, h: GH, floor: 0.05 }
  };
}
