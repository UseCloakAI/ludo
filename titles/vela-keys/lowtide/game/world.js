import { stalls } from "./market.js?v=dev";
import { fountainStone, parkBench, plazaStone } from "./city/square.js?v=dev";
import { crown, leaves, palmBark } from "./city/garden.js?v=dev";
import { StreetShade } from "./city/shade.js?v=dev";
/* Vela Keys (~860 m x 896 m): expanded open-world island with real 3D elevation
   (Bellwether +10.5 m coastal bluff, Downtown rise, Central Park knoll), carved
   Marlowe Marina Basin with moored boats, Port Salt cargo freighter, drivable
   Mainland Viaduct Bridge, authored landmarks (Marlowe General Hospital, Vela
   Keys PD, Club Velvet, Keys Gun & Tackle, Salt Line Chop Shop, Marlowe Central
   Park, lit 220 m Tideline Pier + enterable Ruelas Bait & Ice), dense sidewalk
   props, and authentic PS1 weathered textures & vertex AO. */
import { CollisionGrid } from "../lge/grid.js?v=dev";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { buildRoads, Mask, promenade, PROMENADE_GLSL, SIDEWALK, KERB, at, inPoly } from "./city/roads.js?v=dev";
import { makeKit, Frame, geometry, ptex, canvas, speckle, setBuilding, resetZf, ROOMS, ROOFS } from "./city/build.js?v=dev";
import * as TY from "./city/types.js?v=dev";
import { streetTile, crossingPaint, surfaceSheen, timber } from "./city/surfaces.js?v=dev";
import { GFX } from "./gfx/mode.js?v=dev";
import * as PROPS from "./gfx/props.js?v=dev";
import * as FLORA from "./gfx/flora.js?v=dev";
import { streetMaterial } from "./gfx/city.js?v=dev";
import { SurfaceView } from "./city/batches.js?v=dev";
import { playerHouse } from "./city/playerhome.js?v=dev";
import { flat } from "./ps1.js?v=dev";
import { pickHome, homeFront } from "./home.js?v=dev";
export { lanePoint, linkPath, laneEndPos } from "./city/roads.js?v=dev";

// Expanded island bounds (~860 m x 896 m)
export const EDGE = { w: -430, e: 430, n: -576, s: 320 };
export const PIER = { x0: 36, x1: 48, z0: promenade(42) - 0.5, z1: 520, y: 0.25 };
export const SHORE = 352;
export const SEABED = -4.2, MARINA_BED = -3.6;   // depth of open water off the quays, and in the marina
export const MARINA = { x0: 192, x1: 342, z0: 204 };
export const BRIDGE = { x0: 398, x1: 668, zc: -150, hw: 8.2, deckY: 8.0, rampX: 474 };
export const HOSPITAL_POS = { x: -135, z: 32, yaw: Math.PI };
export const STATION_POS = { x: 48, z: -182, yaw: 0 };
export { promenade };

export const SEA = -0.6;
const coast = (x) => 0.16 * Math.sin(x * 0.021 + 1.3) + 0.09 * Math.sin(x * 0.057 + 4.1) + 0.05 * Math.sin(x * 0.13 + 0.7);
const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function beachY(x, z) { const d = z - promenade(x); return -Math.max(0, d - 2) * 0.017 - Math.max(0, d - 40) * 0.01 + coast(x) * ss(10, 30, d); }
export const BEACH_GLSL = PROMENADE_GLSL + `float coast(float x){return .16*sin(x*.021+1.3)+.09*sin(x*.057+4.1)+.05*sin(x*.13+.7);}
float beachY(vec2 p){float d=p.y-promenade(p.x);return -max(0.,d-2.)*.017-max(0.,d-40.)*.01+coast(p.x)*smoothstep(10.,30.,d);}`;
export function waterline(x) { const z0 = promenade(x); let lo = z0 + 2, hi = z0 + 160; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (beachY(x, m) > SEA) lo = m; else hi = m; } return lo; }

export function inMarina(x, z) {
  return x > MARINA.x0 && x < MARINA.x1 && z > MARINA.z0 && z < promenade(x) + 12;
}

/* Smooth 3D inland elevation (ALWAYS >= 0 on dry land so beach sand checks
   `heightAt < -0.01` never false-trigger!):
   - Bellwether Coastal Bluff rises up to +10.5 m on the eastern hills
   - Downtown rises gently +2.2 m
   - Marlowe Central Park knoll rises +1.2 m
   - Tideline Beach, Port Salt, Marina Quay, and Palm Square sit flat near sea level */
export function terrainY(x, z) {
  if (z >= promenade(x) - 4 || inMarina(x, z)) return 0;
  // Bellwether Coastal Bluff (+10.5 m summit near (278, -18), smoothly tapered to coast & marina)
  const bx = (x - 276) / 115, bz = (z + 18) / 118;
  const bluffFade = ss(130, 195, x) * ss(178, 108, z) * ss(-225, -130, z) * ss(408, 352, x);
  const bluff = 10.6 * Math.exp(-(bx * bx + bz * bz) * 1.15) * bluffFade;
  // Downtown gentle rise (+2.2 m)
  const dx = (x - 10) / 135, dz = (z + 215) / 105;
  const dt = 2.2 * Math.exp(-(dx * dx + dz * dz)) * ss(-95, -155, z) * ss(-260, -190, x);
  // Marlowe Central Park grassy knoll (+1.2 m)
  const px = (x + 195) / 72, pz = (z + 252) / 68;
  const pk = 1.2 * Math.exp(-(px * px + pz * pz)) * ss(-135, -175, x);
  return Math.max(0, bluff + dt + pk);
}

export function bridgeDeckY(x, z) {
  if (x < BRIDGE.x0 - 2 || x > BRIDGE.x1 || Math.abs(z - BRIDGE.zc) > BRIDGE.hw) return null;
  const base = terrainY(BRIDGE.x0, BRIDGE.zc);
  if (x <= BRIDGE.x0) return base;
  if (x >= BRIDGE.rampX) return BRIDGE.deckY;
  const t = (x - BRIDGE.x0) / (BRIDGE.rampX - BRIDGE.x0);
  return base + (BRIDGE.deckY - base) * (t * t * (3 - 2 * t));
}

// Island outline with carved southeast Marlowe Marina Basin (ocean water fills it live!)
export function islandOutline() {
  const P = [];
  const north = (x) => -386 - ss(-396,-100,x) * ss(423,160,x) * 170 - 68 * ss(170,350,x) + 10 * Math.sin(x * 0.016 + 1.0) + 6 * Math.sin(x * 0.041);
  const east = (z) => 414 + 8 * Math.sin(z * 0.014 + 2.0) + 4 * Math.sin(z * 0.044);
  for (let x = -422; x <= 416; x += 14) P.push({ x, z: north(x) });
  for (let z = north(416) + 12; z < promenade(416) - 2; z += 14) P.push({ x: east(z), z });
  // South coast running east-to-west, carving inward around Marlowe Marina Basin!
  for (let x = 416; x > MARINA.x1; x -= 10) P.push({ x, z: promenade(x) });
  P.push({ x: MARINA.x1, z: promenade(MARINA.x1) });
  P.push({ x: MARINA.x1, z: MARINA.z0 });
  P.push({ x: MARINA.x0, z: MARINA.z0 });
  P.push({ x: MARINA.x0, z: promenade(MARINA.x0) });
  for (let x = MARINA.x0 - 10; x >= -422; x -= 10) P.push({ x, z: promenade(x) });
  for (let z = promenade(-422) - 12; z > north(-422); z -= 22) P.push({ x: -422, z });
  return P;
}

function seeded(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/* ---------- districts ---------- */
export const DISTRICT_NAMES = {
  sound: "Cypress Sound", port: "Port Salt", tideline: "Tideline", downtown: "Downtown", park: "Palm Square",
  centralpark: "Marlowe Central Park", marina: "Marlowe Marina", bridge: "Mainland Viaduct",
  midtown: "Midtown", bellwether: "Bellwether Bluff", beach: "Tideline Beach", pier: "Tideline Pier"
};
const DC = [10, -210], DANG = -0.11;
export function districtOf(x, z) {
  if (x > BRIDGE.x0 + 18 && x <= BRIDGE.x1 && Math.abs(z - BRIDGE.zc) <= 14) return "bridge";
  if (x > PIER.x0 && x < PIER.x1 && z > promenade(x)) return "pier";
  if (x > MARINA.x0 - 28 && x < MARINA.x1 + 32 && z > MARINA.z0 - 28 && z < promenade(x) + 18) return "marina";
  if (z > promenade(x)) return "beach";
  if (z < -369) return "sound";
  if (x < -274) return "port";
  if (x > -246 && x < -152 && z > -325 && z < -182) return "centralpark";
  if (Math.hypot(x - 10, z - 14) < 42) return "park";
  const u = (x - DC[0]) * Math.cos(DANG) + (z - DC[1]) * Math.sin(DANG), v = -(x - DC[0]) * Math.sin(DANG) + (z - DC[1]) * Math.cos(DANG);
  if (Math.abs(u) < 192 && v < 88) return "downtown";
  if (z > promenade(x) - 58) return "tideline";
  if (x > 135 && z > -135) return "bellwether";
  return "midtown";
}

/* ---------- collision: spatial hash of boxes (straight or turned) and circles ---------- */
const _slabOut = { hit: false, t: 1, axis: -1, sgn: 0 };
const _hitScratch = { t: 1, nx: 0, ny: 0, nz: 0 };

class Grid extends CollisionGrid {
  _slabInto(o, a, b, out = _slabOut) {
    let ax = a.x, az = a.z, bx = b.x, bz = b.z, x0, z0, x1, z1;
    if (o.ob) {
      const adx = a.x - o.cx, adz = a.z - o.cz;
      const bdx = b.x - o.cx, bdz = b.z - o.cz;
      ax = adx * o.cs + adz * o.sn; az = -adx * o.sn + adz * o.cs;
      bx = bdx * o.cs + bdz * o.sn; bz = -bdx * o.sn + bdz * o.cs;
      x0 = -o.hx; x1 = o.hx; z0 = -o.hz; z1 = o.hz;
    } else {
      x0 = o.x0; x1 = o.x1; z0 = o.z0; z1 = o.z1;
    }
    let t0 = 0, t1 = 1, axis = -1, sgn = 0;

    // Axis 0: X
    let d = bx - ax;
    if (Math.abs(d) < 1e-9) { if (ax < x0 || ax > x1) { out.hit = false; return false; } }
    else {
      let u = (x0 - ax) / d, v = (x1 - ax) / d, sg = -1;
      if (u > v) { const tmp = u; u = v; v = tmp; sg = 1; }
      if (u > t0) { t0 = u; axis = 0; sgn = sg; }
      if (v < t1) t1 = v;
      if (t0 > t1) { out.hit = false; return false; }
    }

    // Axis 1: Y
    const y0 = o.y0 ?? -20, y1 = o.h;
    d = b.y - a.y;
    if (Math.abs(d) < 1e-9) { if (a.y < y0 || a.y > y1) { out.hit = false; return false; } }
    else {
      let u = (y0 - a.y) / d, v = (y1 - a.y) / d, sg = -1;
      if (u > v) { const tmp = u; u = v; v = tmp; sg = 1; }
      if (u > t0) { t0 = u; axis = 1; sgn = sg; }
      if (v < t1) t1 = v;
      if (t0 > t1) { out.hit = false; return false; }
    }

    // Axis 2: Z
    d = bz - az;
    if (Math.abs(d) < 1e-9) { if (az < z0 || az > z1) { out.hit = false; return false; } }
    else {
      let u = (z0 - az) / d, v = (z1 - az) / d, sg = -1;
      if (u > v) { const tmp = u; u = v; v = tmp; sg = 1; }
      if (u > t0) { t0 = u; axis = 2; sgn = sg; }
      if (v < t1) t1 = v;
      if (t0 > t1) { out.hit = false; return false; }
    }

    out.hit = true; out.t = t0; out.axis = axis; out.sgn = sgn;
    return true;
  }
  _slab(o, a, b) {
    return this._slabInto(o, a, b, _slabOut) ? [_slabOut.t, _slabOut.axis, _slabOut.sgn] : null;
  }
  // Zero-allocation segment query; glass: bullets/sightlines pass car windows above belt line (~0.95 m)
  hitInto(a, b, glass = false, out = _hitScratch) {
    let best = 1, nx = 0, nz = 0, ny = 0;
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const x0 = (a.x < b.x ? a.x : b.x) - 1, z0 = (a.z < b.z ? a.z : b.z) - 1;
    const x1 = (a.x > b.x ? a.x : b.x) + 1, z1 = (a.z > b.z ? a.z : b.z) + 1;
    const A = dx * dx + dz * dz;
    this.forEachNear(x0, z0, x1, z1, (o) => {
      if (o.r) {
        if (A < 1e-9) return;
        const fx = a.x - o.x, fz = a.z - o.z;
        const B = 2 * (fx * dx + fz * dz), C = fx * fx + fz * fz - o.r * o.r, disc = B * B - 4 * A * C;
        if (disc < 0) return;
        const t = (-B - Math.sqrt(disc)) / (2 * A);
        if (t < 0 || t >= best || a.y + dy * t > o.h) return;
        best = t;
        const hx = a.x + dx * t - o.x, hz = a.z + dz * t - o.z, l = Math.hypot(hx, hz) || 1;
        nx = hx / l; nz = hz / l; ny = 0;
        return;
      }
      let hit;
      if (glass && o.car) {
        const h = o.h; o.h = Math.min(h, (o.car.y || 0) + 0.95);
        hit = this._slabInto(o, a, b, _slabOut);
        o.h = h;
      } else {
        hit = this._slabInto(o, a, b, _slabOut);
      }
      if (!hit || _slabOut.axis < 0 || _slabOut.t >= best) return;
      best = _slabOut.t;
      const lx = _slabOut.axis === 0 ? _slabOut.sgn : 0;
      const lz = _slabOut.axis === 2 ? _slabOut.sgn : 0;
      ny = _slabOut.axis === 1 ? _slabOut.sgn : 0;
      if (o.ob) { nx = lx * o.cs - lz * o.sn; nz = lx * o.sn + lz * o.cs; }
      else { nx = lx; nz = lz; }
    });
    out.t = best; out.nx = nx; out.ny = ny; out.nz = nz;
    return out;
  }
  // glass: bullets pass a car's windows (solid only up to the belt line, ~0.95 m)
  hit(a, b, glass = false) {
    this.hitInto(a, b, glass, _hitScratch);
    return { t: _hitScratch.t, nx: _hitScratch.nx, ny: _hitScratch.ny, nz: _hitScratch.nz };
  }
  ray(a, b) {
    let best = 1;
    const x0 = (a.x < b.x ? a.x : b.x) - 1, z0 = (a.z < b.z ? a.z : b.z) - 1;
    const x1 = (a.x > b.x ? a.x : b.x) + 1, z1 = (a.z > b.z ? a.z : b.z) + 1;
    this.forEachNear(x0, z0, x1, z1, (o) => {
      if (o.r) return;
      if (this._slabInto(o, a, b, _slabOut) && _slabOut.t < best) best = _slabOut.t;
    });
    return best;
  }
}

/* ---------- instanced prop helper ---------- */
// which front door goes with what's behind it; places of the same kind take turns by where they stand
function doorFor(kind, x, z) {
  const n = Math.abs(Math.round(x * 3 + z * 7)), of = { hotel: ["hotel"], club: ["club"], house: ["house", "panel", "house"], office: ["bronze"], bank: ["bronze"], precinct: ["bronze"], hospital: ["shop"], garage: ["steel"], ware: ["steel"], warehouse: ["steel"], cafe: ["cafe", "shop"], bar: ["panel"], liquor: ["shop"], barber: ["panel", "cafe"], pawn: ["shop", "steel"], lobby: ["bronze", "panel"], apartment: ["panel", "bronze"] }[kind] || ["shop", "bronze", "cafe"];
  return of[n % of.length];
}
function instanced(scene, geo, mat, list, opt = {}) {
  if (!list.length) return null;
  const im = new THREE.InstancedMesh(geo, mat, list.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
  list.forEach((it, n) => {
    q.setFromAxisAngle(up, it.a || 0);
    s.set(it.sx || it.s || 1, it.sy || it.s || 1, it.sz || it.s || 1);
    const py = it.y !== undefined ? it.y : terrainY(it.x, it.z);
    m.compose(p.set(it.x, py, it.z), q, s);
    im.setMatrixAt(n, m);
    if (it.c !== undefined) im.setColorAt(n, c.set(it.c));
  });
  im.castShadow = !!opt.cast; im.receiveShadow = false; im.matrixAutoUpdate = false; im.frustumCulled = false; scene.add(im);
  return im;
}
const L = (o) => new THREE.MeshLambertMaterial(o);

const breathe = () => new Promise((r) => { let done = false; if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => { done = true; r(); }); setTimeout(() => { if (!done) r(); }, 60); });
function rasterPoly(mask, P, v) {
  const c = document.createElement("canvas"); c.width = mask.w; c.height = mask.h;
  const g = c.getContext("2d"); g.fillStyle = "#fff"; g.beginPath();
  P.forEach((p, k) => (k ? g.lineTo(p.x - mask.x0, p.z - mask.z0) : g.moveTo(p.x - mask.x0, p.z - mask.z0))); g.closePath(); g.fill();
  const d = g.getImageData(0, 0, mask.w, mask.h).data; for (let i = 0; i < mask.w * mask.h; i++) if (d[i * 4 + 3] > 127) mask.a[i] = v;
}

export async function buildWorld(scene, opts = {}) {
  const firstWorldMesh = scene.children.length;
  const R = seeded(20261201), grid = new Grid(16);
  const add = (mesh, cast, recv) => { mesh.castShadow = !!cast; mesh.receiveShadow = !!recv; mesh.matrixAutoUpdate = false; mesh.updateMatrix(); scene.add(mesh); return mesh; };
  const chunks = [];
  const batch = (mesh, options = {}) => {
    mesh.userData.batch = options;
    chunks.push(add(mesh, false, true));
  };
  const X0 = EDGE.w - 20, Z0 = EDGE.n - 20, X1 = EDGE.e + 20, Z1 = EDGE.s + 16;
  const outline = islandOutline();
  const mask = new Mask(X0, Z0, X1, Z1), land = new Mask(X0, Z0, X1, Z1), occ = new Mask(X0, Z0, X1, Z1), bocc = new Mask(X0, Z0, X1, Z1);
  rasterPoly(land, outline, 1);
  const roads = buildRoads(mask);
  await breathe();

  const kit = makeKit(R), B = kit.B;
  kit.shrubs=[];
  // Allocate actual tenants before drawing signs or creating doors.
  const tenants = new Map(), counts = new Map();
  const limits = { store:4, liquor:2, pharmacy:3, hardware:2, pawn:2,
    checks:1, surf:2, laundry:4, barber:4, bar:5, cafe:12 };
  kit.tenant = (F, u, preferred) => {
    const [x,,z] = F.p(u, 0, 0);
    const options = TY.SIGNS.shop;
    const start = options.indexOf(preferred);
    for (let i=0; i<options.length; i++) {
      const name = options[(start+i)%options.length], kind = TY.SHOP_KIND[name];
      if ((counts.get(kind) || 0) >= limits[kind]) continue;
      if (kind === "surf" && z < 175) continue;
      const key = kind === "liquor" ? "store" : kind;
      const nearby = tenants.get(key) || [];
      if (nearby.length >= (key === "store" ? 6 : limits[kind]) ||
          nearby.some(q => Math.hypot(x-q.x,z-q.z) < (key === "store" ? 145 : 90))) continue;
      counts.set(kind, (counts.get(kind) || 0) + 1);
      nearby.push({x,z}); tenants.set(key,nearby);
      return name;
    }
    return null;
  };
  const map = {
    outline, roads: roads.edges.map((e) => ({ pts: e.pl.pts, w: e.w, kind: e.kind, name:e.name })),
    buildings: [], parks: [], lots: [], pools: [], labels: [], landmarks: [],
    bridge: BRIDGE, marina: MARINA
  };
  // swimmable water: pools and ponds (the sea is worked out from the coast, see waterAt)
  const pools = [];
  const addPool = (P, y, deep = 1.7) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const p of P) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
    pools.push({ P, y, bed: y - deep, x0, x1, z0, z1 });
  };

  /* ---- roads, sidewalks, kerbs, junction discs & crossings following 3D terrainY ---- */
  // Preserve the legacy seed stream used for property and parking placement.
  const reserve = n => { for (let i=0;i<n;i++) R(); };
  reserve(4*(3*260+160));
  const roadTex=streetTile("road"), walkTex=streetTile("walk");
  roadTex.wrapS=THREE.ClampToEdgeWrapping;

  const RB = { p: [], n: [], u: [], c: [] }, WB = { p: [], n: [], u: [], c: [] };
  const white = new THREE.Color(1, 1, 1), kerbCol = new THREE.Color(0.72, 0.70, 0.66);
  const push = (Bf, a, b, c, d, n, uv, col) => { for (const [v, t] of [[a, uv[0]], [b, uv[1]], [c, uv[2]], [a, uv[0]], [c, uv[2]], [d, uv[3]]]) { Bf.p.push(v[0], v[1], v[2]); Bf.n.push(...n); Bf.u.push(t[0], t[1]); Bf.c.push(col.r, col.g, col.b); } };
  const GROUND_Y = -0.09, ROAD_Y = -0.04, DISC_Y = -0.025, ZEBRA_Y = -0.01;

  const strip = (Bf, pl, o0, o1, yOff, u0, u1, vScale, col, kerb) => {
    const P = pl.pts, n = P.length, N = [];
    for (let i = 0; i < n; i++) { const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1; N.push([-dz / l, dx / l]); }
    for (let i = 1; i < n; i++) {
      const A = P[i - 1], Bq = P[i], na = N[i - 1], nb = N[i], va = pl.cum[i - 1] / vScale, vb = pl.cum[i] / vScale;
      const ax0 = A.x + na[0] * o0, az0 = A.z + na[1] * o0, ax1 = A.x + na[0] * o1, az1 = A.z + na[1] * o1;
      const bx0 = Bq.x + nb[0] * o0, bz0 = Bq.z + nb[1] * o0, bx1 = Bq.x + nb[0] * o1, bz1 = Bq.z + nb[1] * o1;
      const a0 = [ax0, terrainY(ax0, az0) + yOff, az0], a1 = [ax1, terrainY(ax1, az1) + yOff, az1];
      const b0 = [bx0, terrainY(bx0, bz0) + yOff, bz0], b1 = [bx1, terrainY(bx1, bz1) + yOff, bz1];
      push(Bf, a0, a1, b1, b0, [0, 1, 0], [[u0, va], [u1, va], [u1, vb], [u0, vb]], col);
      if (kerb) {
        const kx0 = kerb > 0 ? ax0 : ax1, kz0 = kerb > 0 ? az0 : az1, kx1 = kerb > 0 ? bx0 : bx1, kz1 = kerb > 0 ? bz0 : bz1;
        const yA = terrainY(kx0, kz0), yB = terrainY(kx1, kz1);
        const k0 = [kx0, yA + GROUND_Y, kz0], k1 = [kx1, yB + GROUND_Y, kz1];
        const kn = [na[0] * -kerb, 0, na[1] * -kerb];
        if (kerb > 0) push(Bf, k1, k0, [kx0, yA + yOff, kz0], [kx1, yB + yOff, kz1], kn, [[0, 0], [1, 0], [1, 0.1], [0, 0.1]], kerbCol);
        else push(Bf, k0, k1, [kx1, yB + yOff, kz1], [kx0, yA + yOff, kz0], kn, [[0, 0], [1, 0], [1, 0.1], [0, 0.1]], kerbCol);
      }
    }
  };
  const COL = { avenue: 0, ring: 0, street: 1, port: 2 };
  const discR = new Map();
  for (const n of roads.nodes) {
    if (n.deg === 1) { discR.set(n, n.ends[0].e.w / 2); continue; }
    let r = n.r - SIDEWALK + 0.5;
    for (let k = 0; k < n.ends.length; k++) {
      const A = n.ends[k], Bn = n.ends[(k + 1) % n.ends.length], th = Math.acos(Math.max(-1, Math.min(1, A.dir.x * Bn.dir.x + A.dir.z * Bn.dir.z)));
      r = Math.max(r, (A.e.w + Bn.e.w) / 4 / Math.tan(Math.max(0.2, th) / 2) + 0.5);
    }
    discR.set(n, Math.min(r, 24));
  }
  const trimmed = (e, s0, s1, step = 3) => { const tr = { pts: [], cum: [0] }; for (let s = s0; ; s += Math.min(step, Math.max(0.5, s1 - s))) { const p = at(e.pl, Math.min(s, s1)); tr.pts.push({ x: p.x, z: p.z }); if (s >= s1) break; } for (let i = 1; i < tr.pts.length; i++) tr.cum.push(tr.cum[i - 1] + Math.hypot(tr.pts[i].x - tr.pts[i - 1].x, tr.pts[i].z - tr.pts[i - 1].z)); return tr; };
  for (const e of roads.edges) {
    const c = COL[e.kind] ?? 1, A = roads.nodes.find((n) => n.id === e.a), Bn = roads.nodes.find((n) => n.id === e.b);
    const r0 = A.deg > 1 ? A.r - 0.3 : 0, r1 = Bn.deg > 1 ? Bn.r - 0.3 : 0;
    if (e.L - r1 > r0 + 0.5) { const tr = trimmed(e, r0, e.L - r1); if (tr.pts.length > 1) strip(RB, tr, -e.w / 2, e.w / 2, ROAD_Y, c / 3 + 0.001, (c + 1) / 3 - 0.001, 8, white); }
    if (e.s1P > e.s0P + 0.5) { const trP = trimmed(e, e.s0P, e.s1P); if (trP.pts.length > 1) strip(WB, trP, e.w / 2, e.w / 2 + SIDEWALK, KERB, 0, 1, 3, white, 1); }
    if (e.s1M > e.s0M + 0.5) { const trM = trimmed(e, e.s0M, e.s1M); if (trM.pts.length > 1) strip(WB, trM, -e.w / 2 - SIDEWALK, -e.w / 2, KERB, 0, 1, 3, white, -1); }
  }
  const fan = (inner, outer, yOff) => {
    const uv = (q) => [q[0] / 3, q[2] / 3];
    for (let i = 1; i < inner.length; i++) {
      const ia = inner[i - 1], ib = inner[i], oc = outer[i], od = outer[i - 1];
      const ya = terrainY(ia.x, ia.z), yb = terrainY(ib.x, ib.z), yc = terrainY(oc.x, oc.z), yd = terrainY(od.x, od.z);
      const a = [ia.x, ya + yOff, ia.z], b = [ib.x, yb + yOff, ib.z], c = [oc.x, yc + yOff, oc.z], d = [od.x, yd + yOff, od.z];
      push(WB, a, b, c, d, [0, 1, 0], [uv(a), uv(b), uv(c), uv(d)], white);
      const ex = b[0] - a[0], ez = b[2] - a[2], el = Math.hypot(ex, ez) || 1; let nx = -ez / el, nz = ex / el;
      if (nx * ((c[0] + d[0]) / 2 - (a[0] + b[0]) / 2) + nz * ((c[2] + d[2]) / 2 - (a[2] + b[2]) / 2) > 0) { nx = -nx; nz = -nz; }
      push(WB, [ia.x, ya + GROUND_Y, ia.z], [ib.x, yb + GROUND_Y, ib.z], b, a, [nx, 0, nz], [[0, 0], [1, 0], [1, 0.1], [0, 0.1]], kerbCol);
    }
  };
  // corner fans sit 8 mm proud of the strips they lap over at tight junctions (same mesh, so no polygonOffset)
  for (const c of roads.corners) fan(c.inner, c.outer, KERB + 0.008);
  for (const c of roads.caps) fan(c.inner, c.outer, KERB + 0.008);
  batch(new THREE.Mesh(geometry(RB), GFX.hd ? streetMaterial("road", { map: roadTex, ...flat() }) : surfaceSheen(L({ map: roadTex, vertexColors: true, ...flat() }))));
  const walkMat = GFX.hd ? streetMaterial("walk", { map: walkTex, vertexColors: true, side: THREE.DoubleSide, ...flat() }) : L({ map: walkTex, vertexColors: true, side: THREE.DoubleSide, ...flat() });
  batch(new THREE.Mesh(geometry(WB), walkMat));

  const discs = [];
  const cornersOf = new Map(); for (const c of roads.corners) { if (!cornersOf.has(c.n)) cornersOf.set(c.n, []); cornersOf.get(c.n).push(c); }
  for (const n of roads.nodes) {
    const ny = terrainY(n.x, n.z) + DISC_Y;
    if (n.deg === 1) { if (n.open) continue; discs.push(new THREE.CircleGeometry(discR.get(n), 24).rotateX(-Math.PI / 2).translate(n.x, ny, n.z).toNonIndexed()); continue; }
    const cs = cornersOf.get(n) || [], ring = [];
    n.ends.forEach((A, k) => {
      const wa = A.e.w / 2, ox = A.dir.x * 0.4, oz = A.dir.z * 0.4;
      ring.push([A.p.x - A.n.x * wa + ox, A.p.z - A.n.z * wa + oz], [A.p.x + A.n.x * wa + ox, A.p.z + A.n.z * wa + oz]);
      const c = cs[k]; if (c) for (const q of c.inner) ring.push([q.x, q.z]);
    });
    // the junction's own outline, triangulated (a fan from the middle threw dark spikes past the kerbs wherever the
    // outline wasn't convex: sharp corners, skewed arms)
    const pts = [];
    for (const q of ring) { const l = pts[pts.length - 1]; if (!l || Math.hypot(l.x - q[0], l.y - q[1]) > 0.05) pts.push(new THREE.Vector2(q[0], q[1])); }
    if (pts.length > 2 && pts[0].distanceTo(pts[pts.length - 1]) < 0.05) pts.pop();
    let tris = pts.length > 2 ? THREE.ShapeUtils.triangulateShape(pts, []) : [];
    // a tangled outline (it shouldn't be): fall back to its hull, which stays inside the kerbs' reach
    const area = (P) => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p.x * q.y - q.x * p.y; } return Math.abs(a) / 2; };
    const triA = tris.reduce((t, [i, j, k]) => t + Math.abs((pts[j].x - pts[i].x) * (pts[k].y - pts[i].y) - (pts[k].x - pts[i].x) * (pts[j].y - pts[i].y)) / 2, 0);
    let P2 = pts;
    if (!tris.length || Math.abs(triA - area(pts)) > area(pts) * 0.02) {
      const H = pts.slice().sort((a, b) => a.x - b.x || a.y - b.y), cr = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x), lo = [], hi = [];
      for (const p of H) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
      for (const p of H.slice().reverse()) { while (hi.length > 1 && cr(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
      P2 = lo.slice(0, -1).concat(hi.slice(0, -1)); tris = THREE.ShapeUtils.triangulateShape(P2, []);
    }
    const pos = [];
    // split each triangle a couple of times so the surface follows the ground (the bluff's junctions sit on a slope)
    const put = (a, b, c, lv) => {
      if (lv > 0 && Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) > 4) {
        const ab = a.clone().lerp(b, 0.5), bc = b.clone().lerp(c, 0.5), ca = c.clone().lerp(a, 0.5);
        put(a, ab, ca, lv - 1); put(ab, b, bc, lv - 1); put(ca, bc, c, lv - 1); put(ab, bc, ca, lv - 1); return;
      }
      for (const q of [a, c, b]) pos.push(q.x, terrainY(q.x, q.y) + DISC_Y, q.y);
    };
    for (const [i, j, k] of tris) put(P2[i], P2[j], P2[k], 3);
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(pos.map((v, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(new Array(pos.length / 3 * 2).fill(0), 2));
    discs.push(g);
  }
  reserve(48*4);
  const plainRoad=streetTile("junction");
  const discGeo = mergeGeometries(discs); { const p = discGeo.attributes.position, uv = discGeo.attributes.uv; for (let k = 0; k < p.count; k++) uv.setXY(k, p.getX(k) / 5.6, p.getZ(k) / 5.6); }
  batch(new THREE.Mesh(discGeo, GFX.hd ? streetMaterial("junction", { map: plainRoad, side: THREE.DoubleSide, ...flat(-1) }) : surfaceSheen(L({ map: plainRoad, side: THREE.DoubleSide, ...flat(-1) }))));

  const zeb = [];
  for (const z of roads.zebras) for (let k = -z.w / 2 + 0.8; k < z.w / 2 - 0.4; k += 1.2) {
    const zx = z.x + Math.cos(z.ang) * k, zz = z.z - Math.sin(z.ang) * k;
    zeb.push({ x: zx, y: terrainY(zx, zz) + ZEBRA_Y, z: zz, a: z.ang });
  }
  instanced(scene, new THREE.PlaneGeometry(0.6, 2.6).rotateX(-Math.PI / 2), L({ map: crossingPaint(), alphaTest: .43, ...flat(-2) }), zeb);
  await breathe();

  /* ---- Reserve Marlowe Central Park footprint so buildings never intrude ---- */
  const PARK_RECT = { x0: -242, x1: -158, z0: -316, z1: -188 };
  occ.poly([
    { x: PARK_RECT.x0, z: PARK_RECT.z0 }, { x: PARK_RECT.x1, z: PARK_RECT.z0 },
    { x: PARK_RECT.x1, z: PARK_RECT.z1 }, { x: PARK_RECT.x0, z: PARK_RECT.z1 }
  ], 1);
  map.parks.push([
    { x: PARK_RECT.x0, z: PARK_RECT.z0 }, { x: PARK_RECT.x1, z: PARK_RECT.z0 },
    { x: PARK_RECT.x1, z: PARK_RECT.z1 }, { x: PARK_RECT.x0, z: PARK_RECT.z1 }
  ]);

  // Reserve a continuous public strip outside Soundside Drive.
  const strand = [{x:-85,z:-540},{x:105,z:-540},{x:105,z:-518},{x:-85,z:-518}];
  occ.poly(strand,1);
  map.parks.push(strand);
  map.paths = [[{x:-83,z:-526},{x:103,z:-526}]];
  for (const x of [-67,22,92]) map.paths.push([{x,z:-526},{x,z:-514}]);

  /* ---- district helpers ---- */
  const district = districtOf;
  const sideFree = (pts) => pts.every(([x, z]) => mask.get(x, z) === 0 && occ.get(x, z) === 0 && land.get(x, z) === 1 && !inMarina(x, z) && z < promenade(x) - 1.5);
  const footprint = (F, W, D, step = 2) => { const out = []; for (let i = 0; i <= Math.ceil(W / step); i++) for (let j = 0; j <= Math.ceil(D / step); j++) { const p = F.p(Math.min(W, i * step), Math.min(D, j * step), 0); out.push([p[0], p[2]]); } return out; };
  const corners4 = (F, W, D, pad = 0) => [F.p(-pad, -pad, 0), F.p(W + pad, -pad, 0), F.p(W + pad, D + pad, 0), F.p(-pad, D + pad, 0)].map((p) => ({ x: p[0], z: p[2] }));
  const occluders=[];
  const solid = (F, u0, u1, v0, v1, h, drop = 4) => {
    const c = F.p((u0 + u1) / 2, (v0 + v1) / 2, 0), ang = Math.atan2(F.t[2], F.t[0]);
    if(h>.35) occluders.push({h,p:[F.p(u0,v0,0),F.p(u1,v0,0),F.p(u1,v1,0),F.p(u0,v1,0)]});
    grid.obb(c[0], c[2], (u1 - u0) / 2, (v1 - v0) / 2, ang, F.o[1] + h, F.o[1] - drop);
  };
  const platforms = [];
  const platformOBB = (F, u0, u1, v0, v1, topY) => {
    const c = F.p((u0 + u1) / 2, (v0 + v1) / 2, 0), ang = Math.atan2(F.t[2], F.t[0]);
    platforms.push({ ob: true, cx: c[0], cz: c[2], hx: (u1 - u0) / 2, hz: (v1 - v0) / 2, cs: Math.cos(ang), sn: Math.sin(ang), y: F.o[1] + topY });
  };
  const platformBox = (x0, z0, x1, z1, y) => { platforms.push({ x0, z0, x1, z1, y }); };
  let homeLot = null; const lawns = new Set();
  const lotsToPaint = [], specials = new Set(), cars = [], entrances = [], roomRows = [];
  const ROOM_KIND = {
    store: 1, liquor: 1, pharmacy: 1, hardware: 1, surf: 14, pawn: 13, checks: 17,
    cafe: 15, diner: 2, bar: 3, laundry: 4, barber: 5, hotel: 6, office: 7,
    apartment: 8, house: 8, warehouse: 9, garage: 16, hall: 10, theatre: 11, motel: 12,
    gunshop: 18, club: 19, precinct: 20, hospital: 21, baitshop: 22, bank: 7
  };

  function place(F, W, D, c, d) {
    // compute foundation skirt depth for buildings on sloped terrain
    const ys = footprint(F, W, D, 2).map(([x, z]) => terrainY(x, z));
    const minY = Math.min(...ys), maxY = Math.max(...ys);
    const isHouse = c.t === "house" || c.t === "phouse";
    if (isHouse) {
      // Houses sit near street/front-facade level instead of the highest corner of a 20-26 m backyard,
      // so sloped suburban lots never tower over the sidewalk on tall retaining walls.
      let fSum = 0;
      for (let i = 0; i <= 4; i++) { const p = F.p(W * i / 4, 0, 0); fSum += terrainY(p[0], p[2]); }
      const frontAvg = fSum / 5;
      const pv = Math.min(D * 0.22, 4.5);
      const porchMax = Math.max(
        ...[0.15, 0.5, 0.85].map((t) => { const p = F.p(W * t, pv, 0); return terrainY(p[0], p[2]); })
      );
      F.o[1] = Math.max(frontAvg - 0.15, Math.min(porchMax + 0.06, frontAvg + 0.45));
    } else {
      F.o[1] = maxY; // sit base at highest corner, skirt drops into the hill so nothing ever clips or floats
    }
    const skirt = F.o[1] - minY > 0.15 ? (F.o[1] - minY + 1.8) : 0;

    let r;
    const row = roomRows.length; roomRows.push(null); setBuilding(row + 1);
    const triCount = () => { let n = 0; for (const k in B) n += B[k].p.length; return n / 9; }, tri0 = triCount();
    switch (c.t) {
      case "deco": r = TY.decoHotel(kit, F, W, D, R, { skirt }); break;
      case "motel": r = TY.motel(kit, F, W, D, R, { skirt }); specials.add("motel"); break;
      case "diner": r = TY.diner(kit, F, W, D, R, { skirt }); specials.add("diner"); break;
      case "shop": r = TY.shopRow(kit, F, W, D, R, { floors: c.floors, skirt }); break;
      case "apt": r = TY.apartment(kit, F, W, D, R, { floors: c.floors, skirt }); break;
      case "tower": r = TY.tower(kit, F, W, D, R, { skirt }); break;
      case "ashby": r = TY.tower(kit, F, W, D, R, { h: 152, name: "ASHBY TIDEWATER", skirt }); specials.add("ashby"); break;
      case "office": r = TY.office(kit, F, W, D, R, { skirt }); break;
      case "garage": r = TY.garage(kit, F, W, D, R, { skirt }); specials.add("garage"); break;
      case "ware": r = TY.warehouse(kit, F, W, D, R, { skirt }); break;
      case "hall": r = TY.longshoreHall(kit, F, W, D, R, { skirt }); specials.add("hall"); break;
      case "house": r = TY.house(kit, F, W, D, R, { skirt, terrainY }); break;
      case "phouse": r = playerHouse(kit, F, W, D, R, { skirt, terrainY }); specials.add("phouse"); homeLot = { F, r }; break;
      case "theatre": r = TY.theatre(kit, F, W, D, R, { skirt }); specials.add("theatre"); break;
      case "gas": r = TY.gasStation(kit, F, W, D, R, { skirt }); specials.add("gas"); break;
      case "hospital": r = TY.hospital(kit, F, W, D, R, { skirt }); specials.add("hospital"); break;
      case "precinct": r = TY.precinct(kit, F, W, D, R, { skirt }); specials.add("precinct"); break;
      case "club": r = TY.club(kit, F, W, D, R, { skirt }); specials.add("club"); break;
      case "gunshop": r = TY.gunshop(kit, F, W, D, R, { skirt }); specials.add("gunshop"); break;
      case "bank": r = TY.bank(kit, F, W, D, R, { skirt }); specials.add("bank"); break;
      case "chopshop": r = TY.chopshop(kit, F, W, D, R, { skirt }); specials.add("chopshop"); break;
    }
    setBuilding(0);
    map.tris = map.tris || {}; { const t = map.tris[c.t] || (map.tris[c.t] = [0, 0]); t[0] += triCount() - tri0; t[1]++; }   // dev stat: triangles per building type

    if (c.t === "phouse") c.t = "house";   // from here on it's laid out like any house (map footprint, yard, envelope)
    const big = c.t === "motel" || c.t === "gas" || c.t === "house";
    const drop = Math.max(4, skirt + 1);
    if (r.solid) for (const s of r.solid) solid(F, ...s, drop);
    else if (c.t === "motel") solid(F, 0, W, D - 11, D, r.h, drop);
    else solid(F, 0, W, 0, D, r.h, drop);
    if (r.platforms) for (const pl of r.platforms) platformOBB(F, ...pl);

    if (!big || c.t === "house") map.buildings.push({ pts: corners4(F, W, c.t === "house" ? Math.min(D, 13) : D), h: r.h, base:F.o[1], d });
    else map.buildings.push({ pts: c.t === "motel" ? [F.p(0, D - 11, 0), F.p(W, D - 11, 0), F.p(W, D, 0), F.p(0, D, 0)].map((p) => ({ x: p[0], z: p[2] })) : corners4(F, W, D), h: r.h, base:F.o[1], d });
    if (c.t === "house") lawns.add(map.buildings[map.buildings.length - 1]);   // stands in grass on High
    if (r.lot) lotsToPaint.push({ F, ...r.lot, cars: true });
    if (r.pool) { const P = [F.p(r.pool.u0, r.pool.v0, 0), F.p(r.pool.u1, r.pool.v0, 0), F.p(r.pool.u1, r.pool.v1, 0), F.p(r.pool.u0, r.pool.v1, 0)].map((p) => ({ x: p[0], z: p[2] })); map.pools.push(P); addPool(P, F.o[1] + (r.pool.y ?? 0.19)); }
    if (r.yard) lotsToPaint.push({ F, u0: 0, u1: W, v0: 0, v1: D, yard: true });
    occ.poly(corners4(F, W, D, 1.2), 1);
    // envelope incl. awnings, canopies, balconies, blades & porticos that hang over the street side
    const FRONT = { deco: 2.5, hospital: 5.0, precinct: 3.5, theatre: 3.4, club: 2.6, ware: 4.7, hall: 2.6, gunshop: 1.8, bank: 2.8, house: 0.5, motel: 0.5, gas: 0.5, garage: 0.5, tower: 1.0, ashby: 1.0, office: 1.0, diner: 1.0 }[c.t] ?? 1.8;
    bocc.poly([F.p(-0.4, -FRONT, 0), F.p(W + 0.4, -FRONT, 0), F.p(W + 0.4, D + 0.4, 0), F.p(-0.4, D + 0.4, 0)].map((p) => ({ x: p[0], z: p[2] })), 1);

    const FALL = { tower: "office", ashby: "office" }[c.t];
    const doors = r.doors || (FALL ? [{ u: W / 2, v: 0, kind: FALL, name: "Lobby" }] : []);
    for (const dr of doors) {
      const { u, v } = dr;
      if (!dr.roller) {
        const fc = new THREE.Color({ shop: "#8f9495", hotel: "#5c4a2a", house: "#d8d2c4", cafe: "#244f49" }[doorFor(dr.kind, F.o[0] + u, F.o[2])] || "#2e2925"), sc = new THREE.Color("#9e988c");
        const look = doorFor(dr.kind, F.o[0] + u, F.o[2]); F.entry(B.entry, look, u, v - 0.06, 0.06, 2.3);
        // the frame: only the faces you can see (the backs sit in the wall; the jambs' tops sit under the header)
        F.box(B.plain, null, u - 0.78, u - 0.6, v - 0.2, v, 0, 2.3, fc, null, 8, 8, "flr");
        F.box(B.plain, null, u + 0.6, u + 0.78, v - 0.2, v, 0, 2.3, fc, null, 8, 8, "flr");
        F.box(B.plain, B.plain, u - 0.78, u + 0.78, v - 0.22, v, 2.3, 2.48, fc, fc, 8, 8, "flr"); F.under(B.plain, u - 0.6, u + 0.6, v - 0.22, v, 2.3, fc);
        // the stoop's own foundation: only as deep as the ground right under it (the building's whole-lot skirt
        // depth made a tall dark pillar under every door on a slope)
        { const ys = [[u - 0.95, v - 0.7], [u + 0.95, v - 0.7], [u - 0.95, v], [u + 0.95, v]].map(([a, b]) => { const q = F.p(a, b, 0); return terrainY(q[0], q[2]); });
          const dep = F.o[1] - Math.min(...ys); if (dep > 0.05) F.skirt(B.concrete, u - 0.95, u + 0.95, v - 0.7, v, dep + 0.15); }
        F.box(B.concrete, B.concrete, u - 0.95, u + 0.95, v - 0.7, v, 0, 0.06, sc, sc, 4, 4, "flr");   // the step: no underside, no back
        F.box(B.lamp, null, u - 0.12, u + 0.12, v - 0.3, v - 0.04, 2.62, 2.8, null, null, 8, 8, "flr"); F.under(B.lamp, u - 0.12, u + 0.12, v - 0.3, v - 0.04, 2.62, null);
      }
      const p = F.p(u, v - 1.4, 0);
      if (dr.face !== "none" && !dr.roller) {
        const rr = roomRows[row] || (roomRows[row] = { F, v, depth: dr.depth ?? D, units: [] });
        if (rr.units.length < 4) rr.units.push([dr.u0 ?? 0, dr.u1 ?? W, ROOM_KIND[dr.kind] || 1]);
      }
      const ent = {
        x: p[0], z: p[2], yaw: Math.atan2(F.n[0], F.n[2]), kind: dr.kind, name: dr.name, seed: (R() * 2147483647) | 0,
        u0: dr.u0 ?? 0, u1: dr.u1 ?? W, door: u, depth: dr.depth ?? D, face: dr.face || "shop", ws: dr.ws || 0, front: dr.front ?? v,
        frame: { ox: F.o[0], oy: F.o[1], oz: F.o[2], tx: F.t[0], tz: F.t[2], nx: F.n[0], nz: F.n[2] }, homeLot: !!dr.home
      };
      entrances.push(ent);
      if (["hospital", "precinct", "gunshop", "club", "garage", "bank"].includes(dr.kind)) {
        map.landmarks.push({ kind: dr.kind, label: dr.name, x: p[0], z: p[2] });
      }
      // convenience stores (bodegas, liquor marts) get a basket on the map; one per corner, not one per shopfront
      if ((dr.kind === "store" || dr.kind === "liquor") && !map.landmarks.some((l) => l.kind === "store" && Math.hypot(l.x - p[0], l.z - p[2]) < 30)) {
        map.landmarks.push({ kind: "store", label: dr.name, x: p[0], z: p[2] });
      }
    }
  }

  // Deterministic placement helper along a named street near a target coordinate
  function placeOnStreet(streetName, targetX, targetZ, spec, dName) {
    const candidates = roads.edges.filter((e) => e.name === streetName);
    let best = null;
    for (const e of candidates) {
      for (const s of [1, -1]) {
        for (let t = e.s0 + 3; t < e.s1 - spec.W - 3; t += 4) {
          const pc = at(e.pl, t + spec.W / 2);
          const nx = pc.nx * s, nz = pc.nz * s, off = e.w / 2 + SIDEWALK + 0.5 + (spec.set || 0);
          const F = new Frame(pc.x + nx * off - (-nz) * spec.W / 2, pc.z + nz * off - nx * spec.W / 2, nx, nz);
          if (!sideFree(footprint(F, spec.W, spec.D))) continue;
          const mid = F.p(spec.W / 2, 0, 0);
          const dist = Math.hypot(mid[0] - targetX, mid[2] - targetZ);
          if (!best || dist < best.dist) best = { F, dist };
        }
      }
    }
    if (best) {
      place(best.F, spec.W, spec.D, spec, dName);
      const mid = best.F.p(spec.W / 2, -2, 0);
      return { x: mid[0], z: mid[2], yaw: Math.atan2(best.F.n[0], best.F.n[2]) };
    }
    return null;
  }

  // Deterministically place all 5 signature authored landmarks FIRST so they always exist
  // the player's house first, so its lot is guaranteed: the flattest free lot on a Bellwether street (the bluff is
  // steep in places, and a house on a slope stands on a tall plinth above its own yard)
  {
    const spec = { t: "phouse", W: 22, D: 26, set: 1.5 }; let best = null;
    for (const e of roads.edges) {
      if (e.kind !== "street") continue;
      const m = at(e.pl, e.L / 2); if (district(m.x, m.z) !== "bellwether") continue;
      for (const s of [1, -1]) for (let t = e.s0 + 4; t < e.s1 - spec.W - 4; t += 3) {
        const pc = at(e.pl, t + spec.W / 2), nx = pc.nx * s, nz = pc.nz * s, off = e.w / 2 + SIDEWALK + 0.5 + spec.set;
        const F = new Frame(pc.x + nx * off - (-nz) * spec.W / 2, pc.z + nz * off - nx * spec.W / 2, nx, nz);
        const fp = footprint(F, spec.W, spec.D); if (!sideFree(fp)) continue;
        const ys = fp.map(([x, z]) => terrainY(x, z)), k = (Math.max(...ys) - Math.min(...ys)) + Math.abs(t + spec.W / 2 - e.L / 2) * 0.004;
        if (!best || k < best.k) best = { F, k };
      }
    }
    if (best) place(best.F, spec.W, spec.D, spec, "bellwether");
  }
  const hospSpot = placeOnStreet("Salt Street", HOSPITAL_POS.x, HOSPITAL_POS.z, { t: "hospital", W: 28, D: 22, set: 2.5 }, "midtown");
  if (hospSpot) { HOSPITAL_POS.x = hospSpot.x; HOSPITAL_POS.z = hospSpot.z; HOSPITAL_POS.yaw = hospSpot.yaw; }
  const pdSpot = placeOnStreet("Exchange Street", STATION_POS.x, STATION_POS.z, { t: "precinct", W: 26, D: 20, set: 2.0 }, "downtown");
  if (pdSpot) { STATION_POS.x = pdSpot.x; STATION_POS.z = pdSpot.z; STATION_POS.yaw = pdSpot.yaw; }
  placeOnStreet("Salt Street", -52, 16, { t: "gunshop", W: 16, D: 14, set: 0.6 }, "midtown");
  if (!placeOnStreet("Ashby Boulevard", 12, -120, { t: "bank", W: 22, D: 20, set: 1.5 }, "downtown")) placeOnStreet("Exchange Street", STATION_POS.x - 60, STATION_POS.z, { t: "bank", W: 22, D: 20, set: 1.5 }, "downtown");
  placeOnStreet("Tideline Avenue", -20, 275, { t: "club", W: 20, D: 18, set: 1.0 }, "tideline");
  placeOnStreet("Harbor Road", -240, 72, { t: "chopshop", W: 18, D: 16, set: 1.5 }, "port");

  function choose(d, e, R) {
    if (d === "sound") {
      if (e.name === "Cypress Avenue" && R() < .26) return { t:"shop", W:14, D:13, floors:2, set:1 };
      return R() < .78 ? { t:"house", W:17 + R()*6, D:21, set:2 } :
        { t:"apt", W:22, D:16, floors:2, set:2 };
    }
    if (d === "tideline") {
      if (!specials.has("motel") && e.name === "Tideline Avenue") return { t: "motel", W: 42, D: 30, set: 0 };
      if (!specials.has("diner") && e.name === "Tideline Avenue" && specials.has("motel")) return { t: "diner", W: 18, D: 9, set: 2 };
      return R() < 0.32 ? { t: "deco", W: 18 + R() * 10, D: 16 + R() * 8, set: R() * 1.5 } : { t: "shop", W: 9 + R() * 6, D: 12 + R() * 4, set: 0, floors: 1 + ((R() * 2) | 0) };
    }
    if (d === "downtown") {
      if (!specials.has("ashby") && e.name === "Ashby Boulevard") return { t: "ashby", W: 34, D: 34, set: 1.5 };
      if (!specials.has("garage") && R() < 0.16) return { t: "garage", W: 26, D: 28, set: 1 };
      return R() < 0.55 ? { t: "tower", W: 24 + R() * 12, D: 24 + R() * 12, set: 1 + R() * 2 } : { t: "office", W: 16 + R() * 10, D: 16 + R() * 10, set: 0.5 };
    }
    if (d === "port") {
      if (!specials.has("hall") && e.name === "Harbor Road") return { t: "hall", W: 26, D: 18, set: 2 };
      return R() < 0.94 ? { t: "ware", W: 26 + R() * 20, D: 20 + R() * 15, set: 3 + R() * 3 } : { t: "shop", W: 10 + R() * 6, D: 12, set: 1, floors: 1 };
    }
    if (d === "bellwether") return R() < 0.86 ? { t: "house", W: 14 + R() * 4, D: 20 + R() * 6, set: 0.5 } : { t: "apt", W: 16 + R() * 6, D: 14 + R() * 4, set: 2, floors: 2 + ((R() * 2) | 0) };
    if (d === "marina") return R() < 0.24 ? { t: "shop", W: 10 + R() * 6, D: 12 + R() * 4, set: 0.5, floors: 1 + ((R() * 2) | 0) } : { t: "deco", W: 16 + R() * 8, D: 14 + R() * 6, set: 1, floors: 2 + ((R() * 2) | 0) };
    if (d === "park") return !specials.has("theatre") ? { t: "theatre", W: 22, D: 26, set: 1 } : { t: "shop", W: 10 + R() * 6, D: 14, set: 0, floors: 2 + ((R() * 2) | 0) };
    if (!specials.has("gas") && (e.name === "Salt Street" || e.name === "Causeway Road")) return { t: "gas", W: 30, D: 26, set: 0.5 };
    return R() < 0.24 ? { t: "shop", W: 9 + R() * 8, D: 12 + R() * 6, set: 0 } : { t: "apt", W: 16 + R() * 10, D: 14 + R() * 6, set: 0.5 };
  }

  const C10 = { x: 10, z: 14 };
  for (const e of roads.edges) {
    if (e.kind === "port" && e.w <= 7) continue; // keep narrow service alleys open!
    if (e.kind === "port" && R() < 0.3) continue;
    for (const s of [1, -1]) {
      if (e.kind === "ring") { const m = at(e.pl, e.L / 2); if (Math.hypot(m.x + m.nx * s * 10 - C10.x, m.z + m.nz * s * 10 - C10.z) < Math.hypot(m.x - C10.x, m.z - C10.z)) continue; }
      let t = e.s0 + 2;
      while (t < e.s1 - 6) {
        const p0 = at(e.pl, t), d = district(p0.x + p0.nx * s * (e.w / 2 + 8), p0.z + p0.nz * s * (e.w / 2 + 8));
        // Keep the seaward verge public and leave space between gardens.
        if (d === "sound" && e.name === "Soundside Drive" && s * p0.nz < 0) break;
        if (d === "beach" || d === "pier" || d === "centralpark") { t += 6; continue; }
        const c = choose(d, e, R); let ok = false;
        for (const k of [1, 0.75, 0.55]) {
          const W = Math.max(8, c.W * (k < 1 && c.t !== "motel" && c.t !== "ashby" ? k : 1)), D = Math.max(8, c.D * (k < 0.7 ? 0.75 : 1));
          if (t + W > e.s1 - 2) continue;
          const pc = at(e.pl, t + W / 2), nx = pc.nx * s, nz = pc.nz * s, off = e.w / 2 + SIDEWALK + 0.4 + c.set;
          const F = new Frame(pc.x + nx * off - (-nz) * W / 2, pc.z + nz * off - nx * W / 2, nx, nz);
          if (!sideFree(footprint(F, W, D))) continue;
          place(F, W, D, c, d); t += W + (d === "sound" ? 7 : d === "downtown" ? 3 : d === "bellwether" ? 1.5 : 0.4 + R() * 2); ok = true; break;
        }
        if (!ok) t += 3;
      }
    }
  }
  await breathe();

  const room = (x, z, max = 7) => {
    if (bocc.get(x, z)) return 0;
    for (let r = 0.5; r <= max; r += 0.5) for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2; if (bocc.get(x + Math.cos(a) * r, z + Math.sin(a) * r)) return r - 0.5; }
    return max;
  };

  /* ---- Marlowe Central Park: Gazebo, Murky Pond, Paths, Lamps & Trees ---- */
  const trees = [], palms = [], containers = [], dumpsters = [], shelters = [], streetSigns = [], utilBoxes = [];
  {
    const gx = -198, gz = -254, gy = terrainY(gx, gz);
    // Hexagonal park gazebo (Frame normal (0,1) has tangent (-1,0,0), so u=0 starts at +x)
    const Fg = new Frame(gx + 3.6, gz - 3.6, 0, 1, gy);
    Fg.slab(B.wood, B.wood, 0, 7.2, 0, 7.2, 0, 0.35, new THREE.Color("#7d6246"));
    platformOBB(Fg, 0, 7.2, 0, 7.2, 0.35);
    platformOBB(Fg, -0.45, 7.65, -0.45, 7.65, 0.18);
    for (const [pu, pv] of [[0.4, 0.4], [6.6, 0.4], [0.4, 6.6], [6.6, 6.6]]) {
      Fg.box(B.plain, null, pu, pu + 0.24, pv, pv + 0.24, 0.35, 3.2, new THREE.Color("#d0c8b8"), null, 4, 4);
      grid.circle(Fg.p(pu + 0.12, pv + 0.12, 0)[0], Fg.p(pu + 0.12, pv + 0.12, 0)[2], 0.2, gy + 3.4);
    }
    Fg.hip(B.shingle, -0.5, 7.7, -0.5, 7.7, 3.2, 2.2, new THREE.Color("#52565c"));
    // Murky reflecting pond south of gazebo
    const px = -200, pz = -218, py = terrainY(px, pz);
    const Fp = new Frame(px + 12, pz - 7, 0, 1, py);
    Fp.slab(B.concrete, B.concrete, -0.6, 24.6, -0.6, 14.6, 0, 0.22, new THREE.Color("#8a857c"));
    Fp.top(B.water, 0, 24, 0, 14, 0.24, new THREE.Color("#7ca49e"), 6);
    map.pools.push([{ x: px - 12, z: pz - 7 }, { x: px + 12, z: pz - 7 }, { x: px + 12, z: pz + 7 }, { x: px - 12, z: pz + 7 }]);
    addPool(map.pools[map.pools.length - 1], py + 0.24, 1.1);   // the pond: shallower
    // Trees ringing the park
    for (let k = 0; k < 28; k++) {
      const tx = PARK_RECT.x0 + 6 + R() * (PARK_RECT.x1 - PARK_RECT.x0 - 12);
      const tz = PARK_RECT.z0 + 6 + R() * (PARK_RECT.z1 - PARK_RECT.z0 - 12);
      if (Math.hypot(tx - gx, tz - gz) < 8 || (Math.abs(tx - px) < 14 && Math.abs(tz - pz) < 9)) continue;
      trees.push({ x: tx, z: tz, s: 0.9 + R() * 0.65, a: R() * 6 });
    }
  }

  /* ---- Marlowe Marina Basin: Wooden Finger Piers, Slip Pilings & Moored Boats ---- */
  {
    reserve(8+120*4);
    const wood = ptex(timber("wood"));
    const dockParts = [], slipPiles = [], boatHulls = [], boatCabs = [];
    // North boardwalk quay + 4 long finger piers extending south into the basin (all walkable!)
    const dockY = 0.22;
    dockParts.push(new THREE.BoxGeometry(MARINA.x1 - MARINA.x0 + 4, 0.28, 4.2).translate((MARINA.x0 + MARINA.x1) / 2, dockY - 0.14, MARINA.z0 + 2.1));
    platformBox(MARINA.x0 - 2, MARINA.z0 - 0.5, MARINA.x1 + 2, MARINA.z0 + 4.2, dockY);
    for (const fx of [MARINA.x0 + 24, MARINA.x0 + 60, MARINA.x0 + 96, MARINA.x0 + 130]) {
      const fl = 58;
      dockParts.push(new THREE.BoxGeometry(2.6, 0.24, fl).translate(fx, dockY - 0.12, MARINA.z0 + 4 + fl / 2));
      platformBox(fx - 1.35, MARINA.z0 + 3.8, fx + 1.35, MARINA.z0 + 4 + fl, dockY);
      for (let z = MARINA.z0 + 8; z <= MARINA.z0 + fl; z += 9) {
        slipPiles.push(new THREE.CylinderGeometry(0.18, 0.2, 4.4, 6).translate(fx - 1.15, dockY - 1.6, z));
        slipPiles.push(new THREE.CylinderGeometry(0.18, 0.2, 4.4, 6).translate(fx + 1.15, dockY - 1.6, z));
      }
      // 2-3 moored low-poly boats/yachts per slip (with hull collision)
      for (let slot = 0; slot < 3; slot++) {
        const bz = MARINA.z0 + 14 + slot * 16 + (R() - 0.5) * 2.5;
        for (const side of [-1, 1]) {
          if (R() < 0.32) continue;
          const bx = fx + side * 4.6, big = R() < 0.45, bl = big ? 9.5 : 6.4, bw = big ? 3.1 : 2.3;
          boatHulls.push(new THREE.BoxGeometry(bw, 1.05, bl).translate(bx, SEA + 0.35, bz));
          boatCabs.push(new THREE.BoxGeometry(bw * 0.72, big ? 1.35 : 0.85, bl * 0.45).translate(bx, SEA + 1.25, bz - bl * 0.08));
          grid.box(bx - bw / 2, bz - bl / 2, bx + bw / 2, bz + bl / 2, SEA + 2.2, SEA - 1);
        }
      }
    }
    add(new THREE.Mesh(mergeGeometries(dockParts), L({ map: wood })), false, true);
    add(new THREE.Mesh(mergeGeometries(slipPiles), L({ color: 0x453528 })), false, false);
    if (boatHulls.length) {
      add(new THREE.Mesh(mergeGeometries(boatHulls), L({ color: 0xc8c2b6 })), false, true);
      add(new THREE.Mesh(mergeGeometries(boatCabs), L({ color: 0x3b586e })), false, true);
    }
    // Marina entrance sign at the north quay (with post collision)
    const Fm = new Frame(MARINA.x0 + 66, MARINA.z0 - 1.5, 0, -1, 0);
    Fm.box(B.wood, null, 0, 0.3, 0, 0.3, 0, 4.2, new THREE.Color("#6a503a"), null, 4, 4);
    Fm.box(B.wood, null, 6.2, 6.5, 0, 0.3, 0, 4.2, new THREE.Color("#6a503a"), null, 4, 4);
    solid(Fm, 0, 0.3, 0, 0.3, 4.2);
    solid(Fm, 6.2, 6.5, 0, 0.3, 4.2);
    Fm.sign3D(B.signs, B.plain, kit, kit.signs.index("MARLOWE MARINA"), 0.2, 6.3, -0.05, 3.1, 4.2, new THREE.Color("#ffffff"));
    map.landmarks.push({ kind: "marina", label: "Marlowe Marina", x: (MARINA.x0 + MARINA.x1) / 2, z: MARINA.z0 + 30 });
  }

  /* ---- Port Salt Cargo Freighter moored along west quay ---- */
  {
    const fx = -444, fz = -150, fl = 112, fw = 18;
    const redHull = [new THREE.BoxGeometry(fw, 3.2, fl).translate(fx, SEA + 0.6, fz)];
    const darkHull = [new THREE.BoxGeometry(fw + 0.4, 4.6, fl + 4).translate(fx, SEA + 4.4, fz)];
    const bridge = [
      new THREE.BoxGeometry(fw - 2, 9.5, 16).translate(fx, SEA + 11.4, fz - fl * 0.34),
      new THREE.BoxGeometry(fw + 3, 2.2, 6).translate(fx, SEA + 15.2, fz - fl * 0.32),
      new THREE.CylinderGeometry(1.4, 1.8, 5.5, 8).translate(fx, SEA + 18.2, fz - fl * 0.40)
    ];
    add(new THREE.Mesh(mergeGeometries(redHull), L({ color: 0x7c2a22 })), false, true);
    add(new THREE.Mesh(mergeGeometries(darkHull), L({ color: 0x262d36 })), false, true);
    add(new THREE.Mesh(mergeGeometries(bridge), L({ color: 0xd0cbc0 })), false, true);
    grid.box(fx - fw / 2 - 0.5, fz - fl / 2 - 2, fx + fw / 2 + 0.5, fz + fl / 2 + 2, SEA + 12, SEA - 2);
    // Deck containers on the freighter
    for (let z = fz - 18; z <= fz + 38; z += 13) for (let cx = -4.2; cx <= 4.2; cx += 4.2) {
      const h = 1 + ((R() * 2) | 0);
      // a: fore-and-aft along the hull (12.2 m long boxes laid athwartships 4.2 m apart overlapped by 8 m)
      for (let k = 0; k < h; k++) containers.push({ x: fx + cx, y: SEA + 8.0 + k * 2.6, z, a: Math.PI / 2, c: [0x9e3a28, 0x265670, 0xbc8c32, 0x32623c, 0x767a80][(R() * 5) | 0] });
    }
  }

  /* ---- behind the frontages: containers, car parks, trees, alley dumpsters ---- */
  for (let z = EDGE.n + 10; z < EDGE.s - 10; z += 12) for (let x = EDGE.w + 10; x < EDGE.e - 10; x += 12) {
    const free = (r) => {
      for (let i = -r; i <= r; i += 2) for (let j = -r; j <= r; j += 2) {
        if (mask.get(x + i, z + j) || occ.get(x + i, z + j) || !land.get(x + i, z + j) || inMarina(x + i, z + j) || z + j > promenade(x + i) - 2) return false;
      }
      return true;
    };
    const d = district(x, z);
    const ty = terrainY(x, z);
    if (d === "port" && free(8)) {
      for (let r = -1; r <= 1; r++) {
        const h = 1 + ((R() * 3) | 0);
        for (let k = 0; k < h; k++) containers.push({ x, y: ty + 1.3 + k * 2.6, z: z + r * 2.6, c: [0x9e3a28, 0x265670, 0xbc8c32, 0x32623c, 0x767a80, 0xa85230][(R() * 6) | 0] });
        grid.box(x - 6.1, z + r * 2.6 - 1.22, x + 6.1, z + r * 2.6 + 1.22, ty + h * 2.6, ty - 2);
      }
      occ.poly([{ x: x - 7, z: z - 5 }, { x: x + 7, z: z - 5 }, { x: x + 7, z: z + 5 }, { x: x - 7, z: z + 5 }], 1);
    } else if ((d === "midtown" || d === "downtown" || d === "tideline") && free(8) && R() < 0.22) {
      const F = new Frame(x + 8, z - 8, 0, 1, ty);
      lotsToPaint.push({ F, u0: 0, u1: 16, v0: 0, v1: 16, cars: true });
      occ.poly([{ x: x - 8, z: z - 8 }, { x: x + 8, z: z - 8 }, { x: x + 8, z: z + 8 }, { x: x - 8, z: z + 8 }], 1);
    } else if ((d === "sound" || d === "bellwether" || d === "midtown" || d === "park") && free(3) && R() < 0.52) {
      const tx = x + (R() - 0.5) * 4, tz = z + (R() - 0.5) * 4, ts = Math.min(0.8 + R() * 0.55, (room(tx, tz) - 0.3) / 2.4), ta = R() * 6;
      if (ts >= 0.5) trees.push({ x: tx, z: tz, s: ts, a: ta });
      occ.poly([{ x: x - 2, z: z - 2 }, { x: x + 2, z: z - 2 }, { x: x + 2, z: z + 2 }, { x: x - 2, z: z + 2 }], 1);
    } else if ((d === "midtown" || d === "downtown" || d === "port") && free(2) && R() < 0.14) {
      dumpsters.push({ x, z, a: R() * Math.PI * 2 });
      grid.obb(x, z, 1.0, 0.65, 0, ty + 1.3, ty - 1);
    }
  }
  instanced(scene, new THREE.BoxGeometry(12.2, 2.59, 2.44), GFX.hd ? PROPS.containerMaterial() : L({ color: 0xffffff }), containers);

  const parking = [];
  // The renderer and parked cars share bay centers. Consume the same random
  // draw even for blocked bays so the city seed stays stable across updates.
  const bays = [];
  for (const l of lotsToPaint) {
    if (!l.cars || l.v1 - l.v0 < 5.6) continue;
    const width = l.u1 - l.u0;
    const count = Math.max(0, Math.ceil((width - 3.5) / 2.8));
    const first = l.u0 + (width - (count - 1) * 2.8) / 2;
    for (let i = 0; i < count; i++) {
      const occupied = R() < .58, cu = first + i * 2.8;
      if (l.avoid?.some(([a0, a1, b0, b1]) => cu + 1.4 > a0 && cu - 1.4 < a1 && l.v0 + 5.5 > b0 && l.v0 + .55 < b1)) continue;
      bays.push({ l, cu });
      if (!occupied) continue;
      const p = l.F.p(cu, l.v0 + 3.2, 0);
      cars.push({ x: p[0], z: p[2], a: Math.atan2(l.F.n[0], l.F.n[2]) });
    }
  }

  /* ---- dense street furniture: lamps, palms, trees, signals, benches, bins, hydrants, bus shelters, stop signs, utility boxes, parked cars ---- */
  const lamps = [], benches = [], bins = [], hydrants = [], poles = [], wires = [], signals = [];
  // A low promenade with three pavement connections. All furniture shares
  // the existing park meshes and static collision batches.
  const pathColor = new THREE.Color("#c9b99d");
  const path = new Frame(103,-527.5,0,1,0);
  path.slab(B.concrete,B.concrete,0,186,0,3,-.10,.012,pathColor);
  for (const x of [-67,22,92]) {
    const spur = new Frame(x+1.5,-524.5,0,1,0);
    spur.slab(B.concrete,B.concrete,0,3,0,13,-.1,.01,pathColor);
  }
  for (let x=-79;x<=100;x+=18) {
    lamps.push([x,-528.3,0,1]);
    benches.push({x,z:-523.6,a:0});
    grid.obb(x,-523.6,.9,.3,0,.6,-1);
    palms.push([x+5,-532]);
    trees.push({x:x+7,z:-520,s:1.12,a:x});
  }
  for (const e of roads.edges) for (const s of [1, -1]) {
    for (let t = e.s0 + 6 + (s > 0 ? 0 : 13); t < e.s1 - 4; t += 26) {
      const p = at(e.pl, t), o = e.w / 2 + 0.6, x = p.x + p.nx * s * o, z = p.z + p.nz * s * o;
      if (inMarina(x, z) || (z > promenade(x) - 0.5 && e.name !== "Tideline Avenue")) continue;
      { const ix = x + p.nx * s * 1.8, iz = z + p.nz * s * 1.8; if (bocc.get(x, z) || bocc.get(ix, iz)) continue; }   // not in front of a canopy, an entrance or a sign a building hangs over the pavement
      lamps.push([x, z, -p.nx * s, -p.nz * s]);
    }
  }
  const nearPt = (list, x, z, r) => list.some((q) => { const qx = q.x ?? q[0], qz = q.z ?? q[1]; return (qx - x) ** 2 + (qz - z) ** 2 < r * r; });
  const lampGap = (x, z) => { let m = 99; for (const [lx, lz] of lamps) m = Math.min(m, Math.hypot(lx - x, lz - z)); return m; };
  for (const e of roads.edges) {
    const midP = at(e.pl, e.L / 2), dist = district(midP.x, midP.z);
    for (const s of [1, -1]) {
      let last = null;
      if ((e.name === "Tideline Avenue" && s === (at(e.pl, 1).nz > 0 ? 1 : -1)) || e.name === "Ashby Boulevard" || e.name === "Marina Quay Drive") {
        for (let t = e.s0 + 5; t < e.s1 - 4; t += 14 + R() * 4) {
          const p = at(e.pl, t), o = e.w / 2 + SIDEWALK - 0.7, x = p.x + p.nx * s * o, z = p.z + p.nz * s * o;
          const maxS = Math.min(1.2, (room(x, z, 8) - 0.3) / 4.9);
          if (!inMarina(x, z) && maxS >= 0.7 && lampGap(x, z) > 1.2) palms.push([x, z, maxS]);
        }
      }
      if (dist === "bellwether" || (dist === "midtown" && R() < 0.42)) {
        for (let t = e.s0 + 8; t < e.s1 - 4; t += 15 + R() * 6) {
          const p = at(e.pl, t), o = e.w / 2 + SIDEWALK - 0.6, x = p.x + p.nx * s * o, z = p.z + p.nz * s * o;
          const ts = Math.min(0.65 + R() * 0.35, (Math.min(room(x, z), lampGap(x, z)) - 0.3) / 2.4), ta = R() * 6;
          if (!inMarina(x, z) && ts >= 0.5 && !nearPt(palms, x, z, 3)) trees.push({ x, z, s: ts, a: ta });
        }
      }
      // Dense sidewalk props (~1 every 18-26 m)
      for (let t = e.s0 + 8 + R() * 14; t < e.s1 - 6; t += 18 + R() * 20) {
        const p = at(e.pl, t), o = e.w / 2 + SIDEWALK - 0.45, x = p.x + p.nx * s * o, z = p.z + p.nz * s * o, a = Math.atan2(-p.nx * s, -p.nz * s);
        const r = R();
        if (inMarina(x, z) || nearPt(trees, x, z, 1.9) || nearPt(palms, x, z, 1.9) || lampGap(x, z) < 1.9) continue;
        if (bocc.get(x, z) || bocc.get(x + p.nx * s * 1.2, z + p.nz * s * 1.2)) continue;   // not in front of an entrance or canopy
        const ty = terrainY(x, z);
        if (r < 0.28) { benches.push({ x, z, a }); grid.obb(x, z, 0.9, 0.3, -a, ty + 0.6, ty - 1); }
        else if (r < 0.56) { bins.push({ x, z, a, obj: grid.circle(x, z, 0.3, ty + 1.0, ty - 1) }); }
        else if (r < 0.74) { const o2 = e.w / 2 + 0.5; const hx = p.x + p.nx * s * o2, hz = p.z + p.nz * s * o2; if (lampGap(hx, hz) < 1.0) continue; hydrants.push({ x: hx, z: hz, obj: grid.circle(hx, hz, 0.2, terrainY(hx, hz) + 0.8) }); }
        else if (r < 0.88) { utilBoxes.push({ x, z, a }); grid.obb(x, z, 0.45, 0.35, -a, ty + 1.35, ty - 1); }
        else if (e.kind === "avenue" && shelters.length < 22) { shelters.push({ x, z, a }); grid.obb(x, z, 1.5, 0.45, -a, ty + 2.4, ty - 1); }
        else { const sx2 = p.x + p.nx * s * (e.w / 2 + 0.55), sz2 = p.z + p.nz * s * (e.w / 2 + 0.55); if (lampGap(sx2, sz2) >= 1.0) streetSigns.push({ x: sx2, z: sz2, a }); }
      }
      if ((dist === "port" || dist === "bellwether") && s === 1) {
        for (let t = e.s0 + 5; t < e.s1 - 3; t += 32) {
          const p = at(e.pl, t), o = e.w / 2 + SIDEWALK - 0.3, qx = p.x + p.nx * o, qz = p.z + p.nz * o, qy = terrainY(qx, qz);
          const q = [qx, qz, Math.atan2(p.tx, p.tz), qy];
          if (last) for (const dy of [9.2, 8.6]) wires.push([last, q, dy]);
          poles.push({ x: qx, y: qy, z: qz, a: q[2] }); grid.circle(qx, qz, 0.18, qy + 10); last = q;
        }
      }
      if (e.kind === "street" && e.w >= 11) for (let t = e.s0 + 6; t < e.s1 - 6; t += 7 + R() * 6.5) {
        const p = at(e.pl, t), o = e.w / 2 - 1.02, x = p.x + p.nx * s * o, z = p.z + p.nz * s * o, a = Math.atan2(p.tx * s, p.tz * s);
        const slot = { x, z, a, e, side: s, t, car: null }; parking.push(slot);
        if (R() < 0.38) { const c = { x, z, a, slot }; slot.car = c; cars.push(c); }
      }
    }
  }
  /* signals: one per approach, on the near side: a pole on the driver's right-hand kerb just behind the crossing, the
     mast arm out over their lane, the lights facing them. (They used to stand on the far side of the box, worked out
     from the opposite arm, which put them in the road or on the beach wherever a junction was a T or skewed.)
     Not on the roundabout: Palm Square gives way. */
  const ringNode = (n) => n.ends.some((d) => d.e.kind === "ring");
  for (const n of roads.nodes) if (n.deg >= 3 && !ringNode(n) && n.ends.some((d) => d.e.kind === "avenue")) for (const d of n.ends) {
    const back = 2.3;   // the zebra is 2.6 m deep, centred on the arm's mouth
    let o = d.e.w / 2 + 0.9, x = d.p.x + d.dir.x * back - d.n.x * o, z = d.p.z + d.dir.z * back - d.n.z * o;
    for (let k = 0; k < 10 && mask.get(x, z) !== 1; k++) { o += 0.3; x = d.p.x + d.dir.x * back - d.n.x * o; z = d.p.z + d.dir.z * back - d.n.z * o; }
    signals.push({ x, z, y: terrainY(x, z), a: Math.atan2(d.n.x, d.n.z), go: (n.ends.indexOf(d) % 2) === 0, node: n, end: n.ends.indexOf(d) });
    grid.circle(x, z, 0.15, terrainY(x, z) + 6);
  }
  // nothing else standing where a signal pole goes
  for (let i = lamps.length - 1; i >= 0; i--) if (signals.some((q) => Math.hypot(q.x - lamps[i][0], q.z - lamps[i][1]) < 1.6)) lamps.splice(i, 1);
  for (let i = hydrants.length - 1; i >= 0; i--) if (signals.some((q) => Math.hypot(q.x - hydrants[i].x, q.z - hydrants[i].z) < 1.2)) { grid.remove && grid.remove(hydrants[i].obj); hydrants.splice(i, 1); }
  for (const c of cars) c.obb = grid.obb(c.x, c.z, 0.95, 2.2, -c.a, terrainY(c.x, c.z) + 1.6);
  for (const t of trees) grid.circle(t.x, t.z, 0.35, terrainY(t.x, t.z) + 8);
  for (const [x, z] of palms) grid.circle(x, z, 0.3, terrainY(x, z) + 9);

  /* ---- Sculpted Palm Square Fountain & Plaza ---- */
  const round = (x, z, r) => new Frame(x + r, z - r, 0, 1, terrainY(x, z));
  add(fountainStone(),true,true);
  grid.circle(10, 14, 4.9, 1.4);
  {
    const pave = ptex(plazaStone());
    pave.userData.paving=true;
    const pg = new THREE.RingGeometry(4.8,15.6,96,1).rotateX(-Math.PI/2).translate(10,.012,14);
    const q=pg.attributes.position, uv=pg.attributes.uv;
    for(let k=0;k<q.count;k++)uv.setXY(k,q.getX(k)/3.6,q.getZ(k)/3.6);
    const floor=add(new THREE.Mesh(pg,L({map:pave,...flat(1)})),false,true);
    floor.name="Palm Square paving";
    for(const r of [5.2,5.43,10.9,14.95,15.21]){
      const band=new THREE.RingGeometry(r,r+.105,96).rotateX(-Math.PI/2).translate(10,.021,14);
      add(new THREE.Mesh(band,L({color:0x78634b})),false,true);
    }
    add(new THREE.Mesh(new THREE.CylinderGeometry(15.58,15.58,KERB+.02,96,1,true).translate(10,KERB/2-.005,14),L({color:kerbCol,side:THREE.DoubleSide})),false,true);
  }
  add(new THREE.Mesh(new THREE.CircleGeometry(4.5, 64).rotateX(-Math.PI / 2).translate(10, 0.65, 14), kit.M.water));
  add(new THREE.Mesh(new THREE.CircleGeometry(2, 64).rotateX(-Math.PI / 2).translate(10, 1.72, 14), kit.M.water));
  for (let k = 0; k < 10; k++) {
    const a = k / 10 * Math.PI * 2, px = 10 + Math.cos(a) * 12.2, pz = 14 + Math.sin(a) * 12.2;
    const bx = 10 + Math.cos(a + 0.3) * 9.0, bz = 14 + Math.sin(a + 0.3) * 9.0, ba = Math.atan2(-Math.cos(a + 0.3), -Math.sin(a + 0.3)) + Math.PI;
    palms.push([px, pz]); grid.circle(px, pz, 0.3, 9);
    benches.push({ x: bx, z: bz, a: ba }); grid.obb(bx, bz, 0.9, 0.3, -ba, 0.5);
  }

  for (const s of stalls) grid.obb(s.x,s.z,1.04,.46,-s.a,1.1);
  /* ---- props: instanced ---- */
  const dark = L({ color: 0x262930 });
  let hydrantMesh;
  if (GFX.hd) {
    const P = PROPS.propMaterial(), M = PROPS.paintMaterial(), put = (g, m, l) => instanced(scene, g, m, l);
    const bench = parkBench(); bench.setAttribute("aMetal", new THREE.BufferAttribute(new Float32Array(bench.attributes.position.count), 1));
    put(bench, M, benches);
    hydrantMesh = put(PROPS.prop("hydrant"), P, hydrants);
    put(PROPS.pole(), M, poles); put(PROPS.dumpster(), M, dumpsters); put(PROPS.shelter(), M, shelters); put(PROPS.streetSign(), M, streetSigns);
    put(PROPS.shelterGlass(), new THREE.MeshStandardMaterial({ color: 0x9fb4b8, roughness: .06, transparent: true, opacity: .24, depthWrite: false, side: THREE.DoubleSide }), shelters);
    put(PROPS.prop("utility2"), P, utilBoxes.filter((_, k) => k % 2)); put(PROPS.prop("utility1").scale(1.25, 1.1, 1.15), P, utilBoxes.filter((_, k) => !(k % 2)));
  } else {
  instanced(scene, parkBench(), L({vertexColors:true}), benches);
  hydrantMesh = instanced(scene, mergeGeometries([new THREE.CylinderGeometry(0.12, 0.15, 0.7, 6).translate(0, 0.35, 0), new THREE.SphereGeometry(0.13, 6, 4).translate(0, 0.72, 0), new THREE.BoxGeometry(0.4, 0.08, 0.08).translate(0, 0.5, 0)]), L({ color: 0xa43022 }), hydrants);
  instanced(scene, mergeGeometries([new THREE.CylinderGeometry(0.1, 0.14, 10, 6).translate(0, 5, 0), new THREE.BoxGeometry(1.8, 0.1, 0.1).translate(0, 9.2, 0)]), L({ color: 0x4e3c2a }), poles);
  // New sidewalk & alley props: dumpsters, bus shelters, street signs, utility boxes
  instanced(scene, mergeGeometries([new THREE.BoxGeometry(1.9, 1.15, 1.15).translate(0, 0.62, 0), new THREE.BoxGeometry(1.96, 0.12, 1.2).translate(0, 1.24, 0)]), L({ color: 0x2c4a38 }), dumpsters);
  instanced(scene, mergeGeometries([
    new THREE.BoxGeometry(3.0, 0.12, 1.15).translate(0, 2.35, 0),
    new THREE.BoxGeometry(3.0, 2.2, 0.08).translate(0, 1.15, 0.52),
    new THREE.BoxGeometry(0.08, 2.3, 0.08).translate(-1.42, 1.15, -0.45),
    new THREE.BoxGeometry(0.08, 2.3, 0.08).translate(1.42, 1.15, -0.45),
    new THREE.BoxGeometry(1.8, 0.1, 0.42).translate(0, 0.48, 0.25)
  ]), L({ color: 0x3b444c }), shelters);
  instanced(scene, mergeGeometries([new THREE.CylinderGeometry(0.035, 0.04, 2.7, 5).translate(0, 1.35, 0), new THREE.BoxGeometry(0.65, 0.22, 0.05).translate(0, 2.6, 0)]), L({ color: 0x2a563c }), streetSigns);
  instanced(scene, new THREE.BoxGeometry(0.85, 1.3, 0.58).translate(0, 0.65, 0), L({ color: 0x6c7274 }), utilBoxes);

  }

  {
    const pts = [];
    for (const [a, b, dy] of wires) {
      const ya = a[3] || 0, yb = b[3] || 0;
      for (let k = 0; k < 4; k++) {
        const t0 = k / 4, t1 = (k + 1) / 4;
        const y = (t) => ya + (yb - ya) * t + dy - Math.sin(t * Math.PI) * 0.7;
        pts.push(a[0] + (b[0] - a[0]) * t0, y(t0), a[1] + (b[1] - a[1]) * t0, a[0] + (b[0] - a[0]) * t1, y(t1), a[1] + (b[1] - a[1]) * t1);
      }
    }
    if (pts.length) { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3)); scene.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x16161a }))); }
  }

  const SH = { y: [5.24, 4.92, 4.6], z: 4.1, x: 0.16 };   // lights on the +x face: faces the approach (see the placement)
  const sigGeo = [
    new THREE.CylinderGeometry(0.085, 0.12, 5.9, 8).translate(0, 2.95, 0), new THREE.BoxGeometry(0.34, 0.35, 0.34).translate(0, 0.17, 0),
    new THREE.CylinderGeometry(0.05, 0.075, 4.6, 6).rotateX(Math.PI / 2).translate(0, 5.72, 2.3), new THREE.CylinderGeometry(0.025, 0.025, 1.6, 4).rotateX(-0.62).translate(0, 5.25, 0.65),
    new THREE.BoxGeometry(0.05, 0.25, 0.05).translate(0, 5.62, SH.z), new THREE.BoxGeometry(0.28, 1.04, 0.36).translate(0, 4.92, SH.z), new THREE.BoxGeometry(0.03, 1.3, 0.62).translate(-0.15, 4.92, SH.z),
    new THREE.BoxGeometry(0.26, 0.68, 0.26).translate(-0.03, 2.7, 0.25)
  ];
  for (const y of SH.y) sigGeo.push(new THREE.BoxGeometry(0.16, 0.03, 0.27).translate(SH.x + 0.07, y + 0.13, SH.z), new THREE.BoxGeometry(0.16, 0.16, 0.02).translate(SH.x + 0.07, y + 0.05, SH.z - 0.135), new THREE.BoxGeometry(0.16, 0.16, 0.02).translate(SH.x + 0.07, y + 0.05, SH.z + 0.135));
  { const im = instanced(scene, GFX.hd ? PROPS.signalPost(SH) : mergeGeometries(sigGeo.map((g) => g.index ? g.toNonIndexed() : g)), GFX.hd ? PROPS.paintMaterial() : dark, signals); }
  const redMesh = instanced(scene, GFX.hd ? PROPS.signalLens(SH, SH.y[0]) : new THREE.BoxGeometry(0.03, 0.2, 0.2).translate(SH.x, SH.y[0], SH.z), new THREE.MeshBasicMaterial({ color: 0xff3b2a }), signals);
  const amberMesh = instanced(scene, GFX.hd ? PROPS.signalLens(SH, SH.y[1]) : new THREE.BoxGeometry(0.03, 0.2, 0.2).translate(SH.x, SH.y[1], SH.z), new THREE.MeshBasicMaterial({ color: 0xffb830 }), signals);
  const greenMesh = instanced(scene, GFX.hd ? PROPS.signalLens(SH, SH.y[2]) : new THREE.BoxGeometry(0.03, 0.2, 0.2).translate(SH.x, SH.y[2], SH.z), new THREE.MeshBasicMaterial({ color: 0x3bff8a }), signals);

  const treeTrunk = new THREE.CylinderGeometry(0.15, 0.22, 3, 6).translate(0, 1.5, 0), leaf=leaves();
  if (GFX.hd) {
    // two shapes of the same tree, turned and tinted, so a row never repeats
    const turned = trees.map((t, i) => ({ ...t, a: i * 2.4, c: [0xe6ecd8, 0xf6f0da, 0xd9e6cc][i % 3] })), bark = streetMaterial("bark", {});
    for (const k of [0, 1]) {
      const set = turned.filter((_, i) => i % 2 === k);
      for (const [g, m] of [[FLORA.treeTrunk(3 + k), bark], [FLORA.treeCrown(5 + k * 8), FLORA.leafMaterial(false)]]) { const im = instanced(scene, g, m, set); if (im) im.userData.landscape = true; }
    }
    instanced(scene, FLORA.shrubCrown(), FLORA.leafMaterial(false), kit.shrubs);
  } else {
    instanced(scene,treeTrunk,L({color:0x5c4838}),trees).userData.landscape=true;
    instanced(scene,crown(5.6,5,4.4),leaf,trees.map((t,i)=>({...t,c:i%3 ? 0xc3dfa8 : 0xffe2ad}))).userData.landscape=true;
    instanced(scene,crown(1.3,1.34,.38),leaf,kit.shrubs);
  }

  const carList = cars.map((c) => { R(); const k = { x: c.x, z: c.z, a: c.a, obb: c.obb, slot: c.slot || null }; if (c.slot) c.slot.car = k; return k; });
  const carMeshes = [];
  buildPalms(scene, palms, R, add);
  const lampMeshes = buildLamps(scene, lamps, add);
  const lampList = lamps.map(([x, z, dx, dz], i) => ({ x, z, y: terrainY(x, z), dx, dz, i, obj: grid.circle(x, z, 0.15, terrainY(x, z) + 7) }));
  await breathe();

  /* ---- 3D Terrain Ground Mesh with organic blended weathered PS1 ground texture ---- */
  const GS = 0.5, GW = Math.ceil((X1 - X0) * GS), GH = Math.ceil((Z1 - Z0) * GS);
  const groundC = canvas(GW, GH, (g) => {
    const img = g.createImageData(GW, GH), D = img.data;
    const BASE = {
      sound: [90, 111, 67], port: [110, 108, 100], downtown: [130, 126, 118], midtown: [116, 112, 102],
      tideline: [142, 134, 114], bellwether: [76, 102, 54], park: [74, 102, 52],
      centralpark: [68, 98, 48], marina: [128, 124, 116], beach: [184, 168, 136], pier: [108, 90, 70]
    };
    for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
      const x = X0 + i / GS, z = Z0 + j / GS;
      // organic jittered district lookup so borders never look like straight geometric lines
      const jx = x + Math.sin(z * 0.08) * 3.5 + Math.cos(x * 0.05) * 2.5;
      const jz = z + Math.cos(x * 0.08) * 3.5 + Math.sin(z * 0.05) * 2.5;
      const d = districtOf(jx, jz), b = BASE[d] || BASE.midtown;
      const h = ((Math.sin(i * 12.9898 + j * 78.233) * 43758.5453) % 1 + 1) % 1, n = (h - 0.5) * 6;
      const patch = Math.sin(x * 0.065) * Math.sin(z * 0.085) + Math.sin(x * 0.021 + z * 0.029) > 0.75;
      const elevTint = Math.min(18, terrainY(x, z) * 1.4);
      let c = b;
      if (d === "midtown" && patch) c = [86, 98, 62];
      if (d === "park" && Math.hypot(x - 10, z - 14) < 19) c = [168, 160, 144];
      if (d === "centralpark" && (Math.abs(x + 198) < 3.2 || Math.abs(z + 254) < 3.2)) c = [150, 142, 126]; // gravel park paths
      if (d === "port" && h > 0.97) c = [52, 50, 48];
      const k = (j * GW + i) * 4;
      D[k] = Math.max(0, Math.min(255, c[0] + n - elevTint * 0.5));
      D[k + 1] = Math.max(0, Math.min(255, c[1] + n + elevTint * 0.25));
      D[k + 2] = Math.max(0, Math.min(255, c[2] + n - elevTint * 0.6));
      D[k + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    const P = (x, z) => [(x - X0) * GS, (z - Z0) * GS];
    for (const l of lotsToPaint) {
      const poly = [l.F.p(l.u0, l.v0, 0), l.F.p(l.u1, l.v0, 0), l.F.p(l.u1, l.v1, 0), l.F.p(l.u0, l.v1, 0)].map((p) => P(p[0], p[2]));
      g.beginPath(); poly.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath();
      if (l.yard) { g.fillStyle = "rgba(80,110,56,.82)"; g.fill(); continue; }
      map.lots.push(poly.map(([x, y]) => ({ x: x / GS + X0, z: y / GS + Z0 })));
    }
  });

  const groundT = ptex(groundC, false, false);
  // Subdivided 3D terrain mesh following terrainY(x, z), dipping cleanly underwater outside island outline
  const gxSeg = Math.ceil((X1 - X0) / 8), gzSeg = Math.ceil((Z1 - Z0) / 8);
  const gg = new THREE.PlaneGeometry(X1 - X0, Z1 - Z0, gxSeg, gzSeg).rotateX(-Math.PI / 2);
  gg.translate((X0 + X1) / 2, 0, (Z0 + Z1) / 2);
  {
    const p = gg.attributes.position, uv = gg.attributes.uv;
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k), z = p.getZ(k);
      const onLand = land.get(x, z) === 1 && !inMarina(x, z);
      p.setY(k, onLand ? terrainY(x, z) + GROUND_Y : -2.6);
      uv.setXY(k, (x - X0) / (X1 - X0), 1 - (z - Z0) / (Z1 - Z0));
    }
    gg.computeVertexNormals();
  }
  // Keep the district map small. A second, repeating tile supplies grit at
  // walking distance without allocating a city-sized high-resolution canvas.
  const grain = seeded(417);
  const grit = ptex(canvas(256, 256, (g, w, h) => {
    g.fillStyle = "#eeeeee"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 240; i++) {
      g.fillStyle = grain() < .5 ? "#0000000b" : "#ffffff48";
      g.fillRect(grain()*w, grain()*h, 2 + grain()*14, 2 + grain()*9);
    }
    speckle(g, w, h, 18500, .24, grain);
  }), true, false);
  groundT.userData.smoothTerrain = true;
  grit.magFilter = groundT.magFilter = THREE.LinearFilter;
  grit.minFilter = groundT.minFilter = THREE.LinearMipmapLinearFilter;
  let yard = null;
  if (GFX.hd) {
    yard = PROPS.yards({ X0, Z0, X1, Z1, buildings: map.buildings, lawns, lots: lotsToPaint.filter((l) => l.cars), bays, edges: roads.edges, at, districtAt: districtOf, heightAt: (x, z) => terrainY(x, z) + GROUND_Y });
    yard.map = new THREE.CanvasTexture(yard.canvas); yard.map.flipY = false; yard.map.generateMipmaps = true; yard.map.minFilter = THREE.LinearMipmapLinearFilter; yard.map.anisotropy = 4;
    const stone = new THREE.MeshStandardMaterial({ color: 0x9c978c, roughness: .92 }), low = instanced(scene, PROPS.kerbstone(), stone, yard.kerb), stops = instanced(scene, PROPS.kerbstone(), new THREE.MeshStandardMaterial({ color: 0xb8b2a2, roughness: .9 }), yard.stop);
    for (const im of [low, stops]) if (im) { im.userData.reach = 110; im.userData.noShadow = im === low; }
  }
  const soil = GFX.hd ? streetMaterial("soil", { map: groundT, ...flat(2), userData: { yard: { yardMap: { value: yard.map }, yardAt: { value: new THREE.Vector4(X0, Z0, 1 / (X1 - X0), 1 / (Z1 - Z0)) } } } }) : L({ map: groundT, ...flat(2) });
  if (!GFX.hd) soil.onBeforeCompile = shader => {
    shader.uniforms.detailTile = { value: grit };
    shader.fragmentShader = 'uniform sampler2D detailTile;\n' + shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
       diffuseColor.rgb *= .45 + .70 * texture2D(detailTile, vMapUv * vec2(${(X1-X0)/8}, ${(Z1-Z0)/8})).rgb;`);
  };
  batch(new THREE.Mesh(gg, soil), { ground: true, cellSize: 48 });

  // A single batch for every lot, including paint. Local coordinates follow
  // the property's rotation. Subdivide on slopes to keep paint on the tarmac.
  const pavement = { p: [], n: [], u: [], c: [] };
  const asphalt = new THREE.Color("#474950"), ivory = new THREE.Color("#fff7dc");
  const stop = new THREE.Color("#efb347"), worn = new THREE.Color("#393b41");
  function lotStrip(l, x0, x1, z0, z1, color, lift) {
    const point = (x,z) => {
      const p = l.F.p(x,z,0);
      p[1] = terrainY(p[0],p[2]) + GROUND_Y + lift;
      return p;
    };
    const step = 5.6;
    for (let u=x0; u<x1; u+=step) for (let v=z0; v<z1; v+=step) {
      const x = Math.min(x1,u+step), z = Math.min(z1,v+step);
      push(pavement, point(u,v), point(x,v), point(x,z), point(u,z), [0,1,0],
        [[u/6,v/6],[x/6,v/6],[x/6,z/6],[u/6,z/6]], color);
    }
  }
  for (const l of lotsToPaint) if (l.cars) lotStrip(l,l.u0,l.u1,l.v0,l.v1,asphalt,.035);
  let lastLot, lastEdge;
  for (const {l,cu} of bays) {
    const a = cu-1.4, b = cu+1.4, v = l.v0;
    // Share the divider between adjacent spaces.
    if (l !== lastLot || Math.abs(lastEdge-a) > .001)
      lotStrip(l,a-.075,a+.075,v+.55,v+5.5,ivory,.054);
    lotStrip(l,b-.075,b+.075,v+.55,v+5.5,ivory,.054);
    lotStrip(l,a+.075,b-.075,v+5.35,v+5.5,ivory,.054);
    lotStrip(l,cu-.72,cu+.72,v+4.77,v+4.97,stop,.054);
    for (const dx of [-.76,.76]) lotStrip(l,cu+dx-.15,cu+dx+.15,v+.8,v+4.55,worn,.045);
    lastLot = l; lastEdge = b;
  }
  const lots = new THREE.Mesh(geometry(pavement), GFX.hd ? streetMaterial("lot", { map: grit, vertexColors: true, ...flat() }) : surfaceSheen(L({map: grit, vertexColors:true, ...flat()})));
  lots.name = "Parking lots";
  batch(lots);
  await breathe();

  /* ---- coastline quay, boulders, port cranes, tanks & Connected Drivable Mainland Viaduct Bridge ---- */
  const quay = [], rocks = [];
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length];
    if (Math.abs(a.z - promenade(a.x)) < 0.8 && Math.abs(b.z - promenade(b.x)) < 0.8 && !inMarina((a.x + b.x) / 2, (a.z + b.z) / 2 - 2)) continue;
    // Leave open roadway gap where Mainland Viaduct Bridge connects at z ≈ BRIDGE.zc on east shore
    if (a.x > 395 && b.x > 395 && Math.abs((a.z + b.z) / 2 - BRIDGE.zc) < BRIDGE.hw + 2) continue;
    const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz), ang = Math.atan2(dz, dx), cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2;
    const cy = terrainY(cx, cz), zf = (i % 2) * 0.08;   // alternate blocks a touch thicker: overlapping joints never share a face
    quay.push(new THREE.BoxGeometry(len + 0.8, 4.5 + cy + zf / 2, 1.2 + zf).rotateY(-ang).translate(cx, (cy - 4.2) / 2, cz));
    quay.push(new THREE.BoxGeometry(len + 0.8, 0.85 + zf / 2, 0.55 + zf).rotateY(-ang).translate(cx, cy + 0.42, cz));
    grid.obb(cx, cz, len / 2 + 0.4, 0.55, ang, cy + 0.85, -4);   // as tall as the coping you see: cars stop at it, on foot you can hop over into the sea
    if ((a.x > -420 || b.x > -420) && !inMarina(cx, cz)) {
      for (let k = 0; k < len; k += 4) {
        const t = k / len, nx = dz / len, nz = -dx / len;
        rocks.push({ x: a.x + dx * t + nx * (1.8 + R() * 2.2), y: -0.65 + R() * 0.45, z: a.z + dz * t + nz * (1.8 + R() * 2.2), a: R() * 6, s: 1 + R() * 0.85 });
      }
    }
  }
  add(new THREE.Mesh(mergeGeometries(quay), L({ color: 0x8a847a })), false, true);
  instanced(scene, new THREE.DodecahedronGeometry(1.3, 0), L({ color: 0x6c6860, flatShading: true }), rocks);

  for (const z of [-240, -140, -20, 120]) {
    // set back off the quay road: the landward legs used to stand on the kerb and the road (x ~ -396)
    const CX0 = -415, F = new Frame(CX0, z, 1, 0, 0); TY.crane(kit, F, R);
    for (const [u, v] of [[0, 0], [16, 0], [0, 12], [16, 12]]) grid.circle(CX0 + v + 0.45, z + u + 0.45, 0.75, 26);
  }
  for (const [x, z, r] of [[-370, -295, 8], [-348, -295, 6], [-370, 185, 7], [-345, 185, 5]]) {
    // the nearest spot where the whole tank fits clear of buildings and roads (they used to vanish if a warehouse was in the way)
    const free = (cx, cz) => { for (let k = 0; k < 16; k++) { const a = k / 16 * 6.283; for (const rr of [0, r * 0.6, r + 1.5]) { const qx = cx + Math.cos(a) * rr, qz = cz + Math.sin(a) * rr; if (occ.get(qx, qz) || mask.get(qx, qz) || land.get(qx, qz) !== 1) return false; } } return true; };
    let spot = null;
    for (let d = 0; d <= 36 && !spot; d += 3) for (let k = 0; k < Math.max(1, d * 2) && !spot; k++) { const a = k / Math.max(1, d * 2) * 6.283, cx = x + Math.cos(a) * d, cz = z + Math.sin(a) * d; if (free(cx, cz)) spot = [cx, cz]; }
    if (!spot) continue;
    const [tx, tz] = spot;
    TY.tank(kit, round(tx, tz, r), r, 9 + r, new THREE.Color("#CEC9C0"));
    grid.circle(tx, tz, r, 14 + r); occ.poly(Array.from({ length: 12 }, (_, k) => ({ x: tx + Math.cos(k / 12 * 6.283) * (r + 1), z: tz + Math.sin(k / 12 * 6.283) * (r + 1) })), 1);
  }

  // Connected Drivable Mainland Viaduct Bridge (approach ramp + steel truss span + MKPD barricade checkpoint)
  {
    const deck = [], truss = [], bridgeLamps = [];
    const segs = 28, span = BRIDGE.x1 - BRIDGE.x0, dx = span / segs;
    for (let i = 0; i < segs; i++) {
      const xa = BRIDGE.x0 + i * dx, xb = xa + dx, xm = (xa + xb) / 2;
      const ya = bridgeDeckY(xa, BRIDGE.zc) ?? 0, yb = bridgeDeckY(xb, BRIDGE.zc) ?? 0, ym = (ya + yb) / 2;
      const slope = Math.atan2(yb - ya, dx), segL = Math.hypot(dx, yb - ya);
      const sL = segL + (i % 2 ? -0.25 : 0.25);   // even spans lap the joints, odd spans stop where they begin: no shared faces
      deck.push(new THREE.BoxGeometry(sL, 1.1, BRIDGE.hw * 2).rotateZ(slope).translate(xm, ym - 0.55, BRIDGE.zc));
      for (const s of [-1, 1]) {
        deck.push(new THREE.BoxGeometry(sL, 1.05, 0.45).rotateZ(slope).translate(xm, ym + 0.52, BRIDGE.zc + s * (BRIDGE.hw - 0.22)));
      }
      if (i % 3 === 1 && xm > BRIDGE.x0 + 25) {
        deck.push(new THREE.BoxGeometry(2.8, ym + 4, 11).translate(xm, (ym - 4) / 2, BRIDGE.zc));
      }
      // Steel overhead truss portals on the main over-water span
      if (xm > BRIDGE.rampX && i % 2 === 0 && xm < BRIDGE.x1 - 15) {
        for (const s of [-1, 1]) truss.push(new THREE.BoxGeometry(0.55, 7.6, 0.55).translate(xm, ym + 3.8, BRIDGE.zc + s * (BRIDGE.hw - 0.5)));
        truss.push(new THREE.BoxGeometry(0.55, 0.55, BRIDGE.hw * 2 - 1).translate(xm, ym + 7.6, BRIDGE.zc));
        for (const s of [-1, 1]) truss.push(new THREE.BoxGeometry(dx * 2 + 0.4, 0.45, 0.45).translate(xm + dx, ym + 7.6, BRIDGE.zc + s * (BRIDGE.hw - 0.5)));
        bridgeLamps.push(new THREE.BoxGeometry(0.5, 0.16, 0.9).translate(xm, ym + 7.25, BRIDGE.zc));
      }
    }
    // Bridge guardrails + closed barricade at x = BRIDGE.x1 - 10
    for (const s of [-1, 1]) grid.box(BRIDGE.x0 + 6, BRIDGE.zc + s * (BRIDGE.hw - 0.5) - 0.4, BRIDGE.x1, BRIDGE.zc + s * (BRIDGE.hw - 0.5) + 0.4, BRIDGE.deckY + 2.2, -2);
    grid.box(BRIDGE.x1 - 12, BRIDGE.zc - BRIDGE.hw, BRIDGE.x1 - 9, BRIDGE.zc + BRIDGE.hw, BRIDGE.deckY + 2.4, BRIDGE.deckY - 1);
    // Concrete Jersey barriers at closed checkpoint
    for (let bz = BRIDGE.zc - 6.5; bz <= BRIDGE.zc + 6.5; bz += 3.2) {
      deck.push(new THREE.BoxGeometry(1.1, 1.15, 2.7).translate(BRIDGE.x1 - 10.5, BRIDGE.deckY + 0.58, bz));
    }
    const Fbr = new Frame(BRIDGE.x1 - 11.2, BRIDGE.zc - 5, 1, 0, BRIDGE.deckY);
    Fbr.sign3D(B.signs, B.plain, kit, kit.signs.index("BRIDGE CLOSED"), 1, 9, -0.05, 1.3, 2.9, new THREE.Color("#ffffff"));
    add(new THREE.Mesh(mergeGeometries(deck), L({ color: 0x9c988e })), false, true);
    if (truss.length) add(new THREE.Mesh(mergeGeometries(truss), L({ color: 0x3b4852 })), false, true);
    if (bridgeLamps.length) add(new THREE.Mesh(mergeGeometries(bridgeLamps), new THREE.MeshBasicMaterial({ color: 0xffd088 })), false, false);
  }

  /* ---- Tideline Beach, Elevated Boardwalk, Lifeguard Towers, Lit 220m Pier & Enterable Ruelas Bait & Ice ---- */
  reserve(520*4);
  const sandC=streetTile("sand");
  const beachG = new THREE.PlaneGeometry(X1 - X0 + 60, 230, Math.ceil((X1 - X0 + 60) / 4), 80).rotateX(-Math.PI / 2);
  beachG.translate((X0 + X1) / 2, 0, promenade(0) + 74);
  {
    const bp = beachG.attributes.position, uv = beachG.attributes.uv;
    for (let k = 0; k < bp.count; k++) {
      const x = bp.getX(k), z = bp.getZ(k);
      bp.setY(k, (z > promenade(x) && !inMarina(x, z)) ? beachY(x, z) : -1.2);
      uv.setXY(k, x / 8, z / 8);
    }
    beachG.computeVertexNormals();
  }
  batch(new THREE.Mesh(beachG, GFX.hd ? streetMaterial("sand", { map: sandC, ...flat(2) }) : surfaceSheen(L({ map: sandC, ...flat(2) }),true)), { ground: true, cellSize: 48 });

  // No wall at the sea: the beach runs out into the water and you can swim (or drive) out into it.
  // Far out, a current turns swimmers and sinking cars back (waterAt's `far`), so nobody leaves the map.
  // Marina water guardrails along the carved marina edges (except slips)
  grid.box(MARINA.x0 - 0.5, MARINA.z0 + 4, MARINA.x0 + 0.5, promenade(MARINA.x0), 4.0, -4);
  grid.box(MARINA.x1 - 0.5, MARINA.z0 + 4, MARINA.x1 + 0.5, promenade(MARINA.x1), 4.0, -4);

  // Detailed Lifeguard Towers (stilts, deck, ladder, windowed lookout cabin, pitched roof)
  const umbrellas = [];
  for (const x of [-310, -180, -60, 125]) {
    const z = promenade(x) + 28, by = beachY(x, z), F = new Frame(x + 2, z - 2, 0, 1, by);
    for (const [u, v] of [[0, 0], [3.4, 0], [0, 3.4], [3.4, 3.4]]) F.box(B.wood, null, u, u + 0.25, v, v + 0.25, -0.4, 2.3, new THREE.Color("#b4aa9a"), null, 4, 4);
    F.slab(B.wood, B.wood, -0.5, 4.1, -0.8, 4.0, 2.25, 2.42, new THREE.Color("#8a6e52")); // wrap deck
    F.box(B.siding, null, 0.1, 3.5, 0.2, 3.4, 2.42, 4.5, new THREE.Color(["#C9A692", "#8FB0A6", "#CBB88E", "#B6909E"][(R() * 4) | 0]), null, 6, 4);
    F.hip(B.shingle, -0.4, 4.0, -0.3, 3.9, 4.5, 1.1, new THREE.Color("#d0ccc4"));
    // wooden access ladder on front
    for (let st = 0; st < 6; st++) F.box(B.wood, B.wood, 1.3, 2.3, -1.1 + st * 0.12, -0.95 + st * 0.12, st * 0.38, st * 0.38 + 0.08, new THREE.Color("#7a5e44"), new THREE.Color("#7a5e44"), 4, 4);
    grid.box(x - 2, z - 2, x + 2, z + 2, by + 5.6, by - 1);
  }
  for (let k = 0; k < 55; k++) {
    const x = EDGE.w + 25 + R() * (EDGE.e - EDGE.w - 50);
    if ((x > PIER.x0 - 5 && x < PIER.x1 + 5) || (x > MARINA.x0 - 10 && x < MARINA.x1 + 10)) continue;
    const z = promenade(x) + 8 + R() * 24;
    if (beachY(x, z) < SEA + 0.2 || [-310, -180, -60, 125].some((tx) => Math.abs(x - tx) < 5 && Math.abs(z - (promenade(tx) + 28)) < 5)) continue;
    umbrellas.push({ x, y: beachY(x, z), z, a: R() * 6, c: [0x9A2E22, 0x264D73, 0xD2C8B4, 0xBD8A2A, 0x255A4A][(R() * 5) | 0] });
  }
  if (GFX.hd) {
    const day = PROPS.beachDay(umbrellas, beachY), cloth = PROPS.cloth();
    for (const u of umbrellas) u.c = [0xc23a2c, 0x2a6da0, 0xe3a23a, 0x2d8a78, 0xd86a86][u.c % 5];
    for (const [k, l] of [["umbrella", umbrellas], ...Object.entries(day)]) { const im = instanced(scene, PROPS.BEACH[k](), cloth, l); if (im) { im.userData.reach = { umbrella: 400, lounger: 110 }[k] || 70; im.userData.noShadow = k === "towel"; } }
  } else instanced(scene, mergeGeometries([new THREE.CylinderGeometry(0.04, 0.04, 2.4, 4).translate(0, 1.2, 0), new THREE.ConeGeometry(1.4, 0.6, 8).translate(0, 2.4, 0)]), L({ color: 0xffffff, flatShading: true }), umbrellas);

  // Elevated Tideline Timber Boardwalk: smooth continuous curved ribbon flush with Tideline Avenue sidewalk (zero gap, zero blocks!)
  reserve(8+120*4);
  const wood = ptex(timber("wood"));
  const BW_X0 = -260, BW_X1 = 148, BW_N = 0, BW_S = 4.45, BW_Y = KERB + 0.04;
  {
    const bwWood = wood.clone(); bwWood.needsUpdate = true; bwWood.wrapS = bwWood.wrapT = THREE.RepeatWrapping;
    const pos = [], norm = [], uv = [], bwPosts = [], bwSteps = [];
    const pushQuad = (a, b, c, d, nx, ny, nz, u0, u1, v0, v1) => {
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
      for (let k = 0; k < 6; k++) norm.push(nx, ny, nz);
      uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
    };
    const seg = 2.5;
    let arc = 0, prevX = BW_X0, prevZN = promenade(BW_X0) + BW_N, prevZS = promenade(BW_X0) + BW_S;
    for (let x = BW_X0 + seg; x <= BW_X1 + 0.01; x += seg) {
      const cx = Math.min(BW_X1, x);
      const zN = promenade(cx) + BW_N, zS = promenade(cx) + BW_S;
      const dArc = Math.hypot(cx - prevX, (zN + zS - prevZN - prevZS) * 0.5);
      const u0 = arc / 2.2, u1 = (arc + dArc) / 2.2;
      // Top smooth curved plank deck (CCW from +Y, flush with sidewalk on north edge)
      pushQuad([prevX, BW_Y, prevZN], [prevX, BW_Y, prevZS], [cx, BW_Y, zS], [cx, BW_Y, zN], 0, 1, 0, u0, u1, 0, 1.5);
      // South timber fascia skirt down into the beach sand (CCW from +Z)
      pushQuad([prevX, BW_Y, prevZS], [prevX, -0.35, prevZS], [cx, -0.35, zS], [cx, BW_Y, zS], 0, 0, 1, u0, u1, 0, 0.35);
      // North low edge lip meeting the concrete sidewalk cleanly (CCW from -Z)
      pushQuad([cx, BW_Y, zN], [cx, 0, zN], [prevX, 0, prevZN], [prevX, BW_Y, prevZN], 0, 0, -1, u0, u1, 0, 0.2);
      // Support pilings along the beach side every ~10 m
      if (Math.floor((cx - BW_X0) / 10) !== Math.floor((prevX - BW_X0) / 10)) {
        bwPosts.push(new THREE.CylinderGeometry(0.11, 0.13, 1.3, 5).translate(cx, BW_Y - 0.72, zS - 0.35));
      }
      // Wooden beach-access stair ramps every ~60 m (skipping pier opening)
      if (Math.floor((cx - BW_X0) / 60) !== Math.floor((prevX - BW_X0) / 60) && (cx < PIER.x0 - 8 || cx > PIER.x1 + 8)) {
        bwSteps.push(new THREE.BoxGeometry(4.2, 0.14, 1.0).translate(cx, 0.06, zS + 0.5));
        platformBox(cx - 2.1, zS - 0.1, cx + 2.1, zS + 1.05, 0.1);
      }
      arc += dArc; prevX = cx; prevZN = zN; prevZS = zS;
    }
    const bwGeo = new THREE.BufferGeometry();
    bwGeo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    bwGeo.setAttribute("normal", new THREE.Float32BufferAttribute(norm, 3));
    bwGeo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    add(new THREE.Mesh(bwGeo, L({ map: bwWood })), false, true);
    if (bwSteps.length) add(new THREE.Mesh(mergeGeometries(bwSteps), L({ map: bwWood })), false, true);
    if (bwPosts.length) add(new THREE.Mesh(mergeGeometries(bwPosts), L({ color: 0x4a382a })), false, false);
  }

  // Lit 220 m Tideline Pier + Enterable Ruelas Bait & Ice
  wood.repeat.set(2, 75);
  const pierParts = [new THREE.BoxGeometry(PIER.x1 - PIER.x0, 0.32, PIER.z1 - PIER.z0).translate((PIER.x0 + PIER.x1) / 2, PIER.y - 0.16, (PIER.z0 + PIER.z1) / 2)];
  const piles = [], pr = [], pierLampHeads = [];
  for (let z = PIER.z0 + 4; z < PIER.z1; z += 6) for (const x of [PIER.x0 + 0.4, PIER.x1 - 0.4]) piles.push(new THREE.CylinderGeometry(0.2, 0.22, 5.5, 6).translate(x, PIER.y - 2.9, z));
  for (const x of [PIER.x0 + 0.1, PIER.x1 - 0.1]) {
    pr.push(new THREE.BoxGeometry(0.12, 0.12, PIER.z1 - PIER.z0).translate(x, PIER.y + 1.0, (PIER.z0 + PIER.z1) / 2));
    grid.box(x - 0.18, PIER.z0 + 6, x + 0.18, PIER.z1, PIER.y + 1.3, PIER.y - 2);
  }
  for (let z = PIER.z0 + 6; z < PIER.z1; z += 3) for (const x of [PIER.x0 + 0.1, PIER.x1 - 0.1]) pr.push(new THREE.BoxGeometry(0.08, 1.0, 0.08).translate(x, PIER.y + 0.5, z));
  // Pier warm lamp posts every 24 m
  for (let z = PIER.z0 + 18; z < PIER.z1 - 18; z += 24) {
    for (const x of [PIER.x0 + 0.45, PIER.x1 - 0.45]) {
      pr.push(new THREE.CylinderGeometry(0.06, 0.08, 3.6, 5).translate(x, PIER.y + 1.8, z));
      pierLampHeads.push(new THREE.BoxGeometry(0.26, 0.32, 0.26).translate(x, PIER.y + 3.7, z));
    }
  }
  add(new THREE.Mesh(mergeGeometries(pierParts), L({ map: wood })), false, true);
  add(new THREE.Mesh(mergeGeometries(piles), L({ color: 0x453528 })), false, false);
  add(new THREE.Mesh(mergeGeometries(pr), L({ color: 0xB8B2A6 })), false, false);
  if (pierLampHeads.length) add(new THREE.Mesh(mergeGeometries(pierLampHeads), new THREE.MeshBasicMaterial({ color: 0xffd28e })), false, false);
  grid.box(PIER.x0, PIER.z1 - 0.3, PIER.x1, PIER.z1 + 2, PIER.y + 1.4, PIER.y - 2);

  // Ruelas Bait & Ice at the end of Tideline Pier — now FULLY ENTERABLE!
  {
    const W = PIER.x1 - PIER.x0 - 2.6, D = 7.5;
    const F = new Frame(PIER.x1 - 1.3, PIER.z1 - 11.5, 0, 1, PIER.y);
    F.box(B.siding, null, 0, W, 0, D, 0, 3.3, new THREE.Color("#8FB0A6"), null, 8, 6);
    F.gable(B.tile, -0.4, W + 0.4, -0.4, D + 0.4, 3.3, 1.4, new THREE.Color("#ffffff"), true, B.siding, new THREE.Color("#8FB0A6"));
    F.awning(B.awning, 0.5, W - 0.5, 0, 2.95, 1.3, 0.5, new THREE.Color("#22466A"));
    F.sign3D(B.signs, B.plain, kit, kit.signs.index("RUELAS BAIT & ICE"), 0.4, W - 0.4, -0.18, 3.35, 4.5, new THREE.Color("#ffffff"));
    // Real door & entrance registration
    const du = W / 2;
    F.entry(B.entry, "cafe", du, -0.06, 0.06, 2.3);
    F.box(B.lamp, B.lamp, du - 0.14, du + 0.14, -0.3, -0.04, 2.6, 2.8, null, null, 4, 4);
    grid.box(PIER.x0 + 1.3, PIER.z1 - 11.5, PIER.x1 - 1.3, PIER.z1 - 11.5 + D, PIER.y + 3.8, PIER.y - 1);
    const ep = F.p(du, -1.4, 0);
    entrances.push({
      x: ep[0], z: ep[2], yaw: Math.atan2(F.n[0], F.n[2]), kind: "baitshop", name: "Ruelas Bait & Ice",
      seed: 90210, u0: 0, u1: W, door: du, depth: D, face: "siding", ws: 0, front: 0,
      frame: { ox: F.o[0], oy: F.o[1], oz: F.o[2], tx: F.t[0], tz: F.t[2], nx: F.n[0], nz: F.n[2] }
    });
    map.landmarks.push({ kind: "baitshop", label: "Ruelas Bait & Ice", x: ep[0], z: ep[2] });
  }

  // Upload window room shader DataTexture
  {
    const n = Math.max(1, roomRows.length), data = new Float32Array(8 * 4 * n);
    roomRows.forEach((rr, i) => {
      if (!rr) return; const o = i * 32, F = rr.F;
      data.set([F.o[0], F.o[2], F.t[0], F.t[2]], o);
      data.set([rr.v, rr.depth, rr.units.length, F.o[1]], o + 4);
      rr.units.forEach((un, k) => data.set([un[0], un[1], un[2], 0], o + 8 + k * 4));
    });
    const tx = new THREE.DataTexture(data, 8, n, THREE.RGBAFormat, THREE.FloatType);
    // nearest: linear filtering of a float texture needs OES_texture_float_linear, which
    // ChromeOS often lacks. Without it the texture is incomplete and the draw can kill the GPU.
    tx.magFilter = THREE.NearestFilter; tx.minFilter = THREE.NearestFilter; tx.generateMipmaps = false; tx.needsUpdate = true; ROOMS.value = tx;
  }

  // Coplanar faces are settled. Release the build-time quad registry and
  // source arrays before allocating the next material's visibility index.
  resetZf();
  for (const [k, buf] of Object.entries(B)) {
    if (!buf.p.length) continue;
    batch(new THREE.Mesh(geometry(buf), kit.M[k]), { detail: true });
    delete B[k];
  }
  const surfaces = new SurfaceView(chunks);
  const shade = new StreetShade([...chunks.filter(m=>!m.userData.batch.detail),scene.getObjectByName("Palm Square paving")],occluders,trees,palms);

  /* ---- unified 3D height query (pier, bridge, walkable platforms/docks, beach, hills + curbs) ---- */
  const platformY = (x, z) => {
    let best = -Infinity;
    for (let i = 0; i < platforms.length; i++) {
      const pl = platforms[i];
      if (pl.ob) {
        const dx = x - pl.cx, dz = z - pl.cz;
        const lx = dx * pl.cs + dz * pl.sn, lz = -dx * pl.sn + dz * pl.cs;
        if (Math.abs(lx) <= pl.hx && Math.abs(lz) <= pl.hz && pl.y > best) best = pl.y;
      } else if (x >= pl.x0 && x <= pl.x1 && z >= pl.z0 && z <= pl.z1 && pl.y > best) {
        best = pl.y;
      }
    }
    return best;
  };
  const heightAt = (x, z) => {
    const by = bridgeDeckY(x, z);
    if (by !== null) return by;
    if (x > PIER.x0 && x < PIER.x1 && z > PIER.z0 && z < PIER.z1) return PIER.y;
    if (x >= BW_X0 && x <= BW_X1) {
      const pz = promenade(x);
      if (z >= pz + BW_N && z <= pz + BW_S) return BW_Y;
    }
    const py = platformY(x, z);
    if (py > -1e6) return py;
    if (inMarina(x, z)) return MARINA_BED;
    if (z > promenade(x)) return Math.max(SEABED, beachY(x, z));
    if (land.get(x, z) !== 1) return SEABED;   // off the quay: open water down to the seabed
    return terrainY(x, z) + (mask.get(x, z) === 1 ? KERB : 0);
  };
  const surfaceAt=(x,z)=>{
    if(x>EDGE.e+200)return "stone";
    if(x>PIER.x0 && x<PIER.x1 && z>PIER.z0 && z<PIER.z1)return "wood";
    const d=z-promenade(x);
    if(x>=BW_X0 && x<=BW_X1 && d>=BW_N && d<=BW_S)return "wood";
    if(bridgeDeckY(x,z)!==null)return "road";
    const m=mask.get(x,z);
    if(m)return m===2?"road":"stone";
    if(platformY(x,z)>-1e6)return "stone";
    if(d>0)return beachY(x,z)<SEA ? "water":"sand";
    const district=districtOf(x,z);
    if(district==="park" && Math.hypot(x-10,z-14)>19 ||
      district==="centralpark" && Math.abs(x+198)>3.2 && Math.abs(z+254)>3.2 ||
      district==="bellwether")return "grass";
    return "stone";
  };
  /* ---- water: where it is, its surface and its bed. null on dry land (and on the pier, the bridge and docks).
     far: 0..1, how far out past the swim limit (a current pushes back) ---- */
  const _wt = { y: 0, bed: 0, pool: false, far: 0 };
  const waterAt = (x, z) => {
    // only the sea round the island is the sea: the interiors (and anything else staged far off the map,
    // at 4200, 4200) stand out there, and must never read as open water
    if (x < EDGE.w - 600 || x > EDGE.e + 600 || z < EDGE.n - 600 || z > EDGE.s + 900) return null;
    for (let i = 0; i < pools.length; i++) {   // pools first: some sit on a deck (the home's pool terrace)
      const q = pools[i];
      if (x < q.x0 || x > q.x1 || z < q.z0 || z > q.z1 || !inPoly(x, z, q.P)) continue;
      _wt.y = q.y; _wt.bed = q.bed; _wt.pool = true; _wt.far = 0; return _wt;
    }
    // anything you walk on over the water is solid: the bridge, the pier, the boardwalk, docks, jetties, any deck
    if (bridgeDeckY(x, z) !== null) return null;
    if (x > PIER.x0 && x < PIER.x1 && z > PIER.z0 && z < PIER.z1) return null;
    if (x >= BW_X0 && x <= BW_X1) { const pz = promenade(x); if (z >= pz + BW_N && z <= pz + BW_S) return null; }
    if (platformY(x, z) > -1e6) return null;
    let bed;
    if (inMarina(x, z)) bed = MARINA_BED;
    else if (z > promenade(x)) { bed = Math.max(SEABED, beachY(x, z)); if (bed > SEA - 0.05) return null; }
    else if (land.get(x, z) !== 1) bed = SEABED;
    else return null;
    _wt.y = SEA; _wt.bed = bed; _wt.pool = false;
    const out = Math.max(EDGE.w - x, x - EDGE.e, EDGE.n - z, z - (promenade(x) + 230), 0);
    _wt.far = Math.min(1, Math.max(0, (out - 40) / 50));
    return _wt;
  };

  map.labels = [
    ["Cypress Sound", 12, -464], ["Downtown", 10, -215], ["Port Salt", -345, -45], ["Midtown", -105, 80],
    ["Palm Square", 10, 14], ["Central Park", -198, -254], ["Tideline", -50, 272],
    ["Bellwether Bluff", 275, -10], ["Marlowe Marina", 268, 254], ["Tideline Pier", 42, 420],
    ["Mainland Bridge", 515, -150]
  ];
  map.parks.push(Array.from({ length: 24 }, (_, k) => ({ x: 10 + Math.cos(k / 24 * 6.283) * 18, z: 14 + Math.sin(k / 24 * 6.283) * 18 })));

  if (GFX.hd) {
    const covers = []; for (const e of roads.edges) for (let t = e.s0 + 11; t < e.s1 - 8; t += 47) { const p = at(e.pl, t); covers.push({ x: p.x + p.nx * e.w * .22, z: p.z + p.nz * e.w * .22, a: t, y: heightAt(p.x + p.nx * e.w * .22, p.z + p.nz * e.w * .22) + .012 }); }
    const D = PROPS.dress({ entrances, dumpsters, districtAt: district, heightAt: (x, z) => heightAt(x, z), roads: covers });
    for (const k in PROPS.SETS) { const im = instanced(scene, PROPS.SETS[k](), PROPS.propMaterial(), D[k]); if (im) { im.userData.reach = 75; if (k === "manhole") im.userData.noShadow = true; } };
    const lanes = []; for (const e of roads.edges) for (let t = e.s0; t < e.s1; t += 5) { const p = at(e.pl, t); lanes.push({ x: p.x, z: p.z, r: e.w / 2 + 3.4 }); }
    const A = PROPS.alleys({ buildings: map.buildings, lawns, entrances, roads: lanes, lots: map.lots.concat(map.pools), surfaceAt, heightAt: (x, z) => heightAt(x, z),
      solidAt: (x, z, y) => { let hit = false; grid.forEachNear(x - .1, z - .1, x + .1, z + .1, (o) => { if (hit || o.r || o.h < y || (o.y0 ?? -1e9) > y) return; if (o.ob) { const dx = x - o.cx, dz = z - o.cz; hit = Math.abs(dx * o.cs + dz * o.sn) < o.hx && Math.abs(-dx * o.sn + dz * o.cs) < o.hz; } else hit = x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1; }); return hit; } });
    for (const k in PROPS.ALLEY) { const im = instanced(scene, PROPS.ALLEY[k](), k === "pipe" ? PROPS.drainMaterial() : PROPS.propMaterial(), A[k]); if (im) { im.userData.reach = { pipe: 160, aircon: 85, meter: 65, weeds: 34 }[k] || 48; im.userData.noShadow = k === "weeds" || k === "pipe"; } }
  }
  // Start at home: on the front walk of the player's house in Bellwether, looking at it.
  // (Fallback, if the lot couldn't be found: Tideline Beach by the pier, as it used to be.)
  const sx = PIER.x0 - 16; let spawn = { x: sx, z: promenade(sx) + 3, yaw: -0.25 };
  if (homeLot && homeLot.r.porch) { const F = homeLot.F, q = F.p(homeLot.r.porch.u, homeLot.r.porch.v, 0); spawn = { x: q[0], z: q[2], yaw: Math.atan2(F.n[0], F.n[2]) }; }
  const homeE = pickHome(entrances, spawn); if (homeE) homeFront(scene, grid, homeE, { house: !!homeE.homeLot });

  const roofs = new Grid(16); for (const r of ROOFS) roofs.obb(...r);   // for the camera only
  return {
    roofs, materials: kit.M, skyline:kit.skyline, instances: scene.children.slice(firstWorldMesh).filter(m => m.isInstancedMesh),
    chunks, surfaces, shade, surfaceAt, entrances, grid, heightAt, waterAt, districtAt: districtOf, spawn, map, EDGE, PIER, SHORE,
    roads, lanes: roads.lanes, mask, outline, cars: { list: carList, meshes: carMeshes }, parking,
    // the garage at home, in the house's frame (o, t along the street, n into the lot): homegarage.js
    homeGarage: homeLot && homeLot.r.garage ? Object.assign({ o: homeLot.F.o.slice(), t: homeLot.F.t.slice(), n: homeLot.F.n.slice() }, homeLot.r.garage) : null,
    props: { lamps: lampList, lampMeshes, hydrants, hydrantMesh, signals, redMesh, amberMesh, greenMesh, bins }
  };
}

function buildPalms(scene, palms, R, add) {
  const trunk = new THREE.CylinderGeometry(0.13, 0.22, 9, 7, 8).translate(0, 4.5, 0);
  const tp = trunk.attributes.position;
  for (let k = 0; k < tp.count; k++) { const y = tp.getY(k); tp.setX(k, tp.getX(k) + (y / 9) * (y / 9) * 0.9); }
  trunk.computeVertexNormals();
  const fronds = [];
  for (let f = 0; f < 9; f++) {
    const g = new THREE.PlaneGeometry(1.48, 4, 1, 5).translate(0, 2, 0).rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) { const z = -p.getZ(k); p.setY(k, p.getY(k) + z*(.46+.24*Math.sin(f*4)) - z*z*.18); p.setX(k, p.getX(k) * (1 - z / 4.4)); }
    g.rotateZ((R() - 0.5) * 0.3).rotateY(f / 9 * Math.PI * 2 + R() * 0.3).translate(0.9, 9, 0);
    fronds.push(g);
  }
  const crown = mergeGeometries(fronds); crown.computeVertexNormals();
  const tI = new THREE.InstancedMesh(GFX.hd ? FLORA.palmTrunk() : trunk, new THREE.MeshLambertMaterial({ map:palmBark() }), palms.length);
  const cI = new THREE.InstancedMesh(GFX.hd ? FLORA.palmCrown() : crown, GFX.hd ? FLORA.leafMaterial(true) : leaves(true), palms.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  palms.forEach(([x, z, maxS], n) => {
    const s = Math.min(0.85 + R() * 0.35, maxS ?? 9), v = new THREE.Vector3(s, s, s);
    q.setFromAxisAngle(up, R() * Math.PI * 2); m.compose(new THREE.Vector3(x, terrainY(x, z), z), q, v);
    tI.setMatrixAt(n, m); cI.setMatrixAt(n, m);
  });
  tI.userData.landscape=cI.userData.landscape=true;
  add(tI, true, false); add(cI, true, false);
}

function buildLamps(scene, lamps, add) {
  const pole = GFX.hd ? PROPS.lampPost() : mergeGeometries([
    new THREE.CylinderGeometry(0.07, 0.1, 7, 6).translate(0, 3.5, 0),
    new THREE.BoxGeometry(0.08, 0.08, 1.6).translate(0, 6.9, 0.8)
  ]);
  const head = GFX.hd ? PROPS.lampLens() : new THREE.BoxGeometry(0.35, 0.12, 0.6).translate(0, 6.82, 1.5);
  const pI = new THREE.InstancedMesh(pole, GFX.hd ? PROPS.paintMaterial() : new THREE.MeshLambertMaterial({ color: 0x262930 }), lamps.length);
  const hI = new THREE.InstancedMesh(head, new THREE.MeshBasicMaterial({ color: 0xFFD08A }), lamps.length);
  const glow = document.createElement("canvas"); glow.width = glow.height = 128;
  const g = glow.getContext("2d"), rg = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  rg.addColorStop(0, "rgba(255,190,120,.9)"); rg.addColorStop(0.45, "rgba(255,160,90,.35)"); rg.addColorStop(1, "rgba(255,140,80,0)");
  g.fillStyle = rg; g.fillRect(0, 0, 128, 128);
  const gt = new THREE.CanvasTexture(glow); gt.colorSpace = THREE.SRGBColorSpace;
  const lI = new THREE.InstancedMesh(new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: gt, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.52, ...flat(-6) }), lamps.length);
  lI.renderOrder = 2;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  lamps.forEach(([x, z, dx, dz], n) => {
    const a = Math.atan2(dx, dz), y = terrainY(x, z);
    q.setFromAxisAngle(up, a);
    m.compose(new THREE.Vector3(x, y, z), q, one); pI.setMatrixAt(n, m); hI.setMatrixAt(n, m);
    m.compose(new THREE.Vector3(x + Math.sin(a) * 1.5, y + 0.18, z + Math.cos(a) * 1.5), q, one); lI.setMatrixAt(n, m);
  });
  add(pI, true, false); add(hI); add(lI);
  return { pole, head, pI, hI, lI };
}
