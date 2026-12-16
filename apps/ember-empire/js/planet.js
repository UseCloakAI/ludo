/* Planet terrain: a cube-sphere split into 32 x 32 quad chunks (frustum-culled one by one), heights from seeded
   noise, colors from the planet type. Pure data: the renderer (view.js) turns the arrays into meshes. */
import { simplex3, rng } from './noise.js';
import { PLANET, PLANET_TYPES } from './data.js';
import { LAYOUTS } from './layouts.js';

export const typeOf = (id) => PLANET_TYPES.find((t) => t.id === id) || PLANET_TYPES[0];

const LAND_M = 230;   // metres for h = 1 above sea
const SEA_M = 160;    // metres for h = -1 below sea

const D2R = Math.PI / 180;
const dirOf = (lat, lon) => [Math.cos(lat * D2R) * Math.sin(lon * D2R), Math.sin(lat * D2R), Math.cos(lat * D2R) * Math.cos(lon * D2R)];
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

// Face frames: normal, u, v with u x v = normal, so triangles wind outward.
const FACES = [
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
];

// Prepares a layout: centres as unit vectors, radii in radians, ranges as great-circle segments.
function prepare(L) {
  const blob = (a) => ({ c: dirOf(a[0], a[1]), r: a[2] * D2R, v: a[3] });
  const ranges = (L.ranges || []).map(([la1, lo1, la2, lo2, w, h]) => {
    const a = dirOf(la1, lo1), b = dirOf(la2, lo2);
    let n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const nl = Math.hypot(...n) || 1; n = n.map((v) => v / nl);
    return { a, b, n, len: Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))), w: w * D2R, h };
  });
  return { land: (L.land || []).map(blob), sea: (L.sea || []).map(blob), hills: (L.hills || []).map(blob), cones: (L.cones || []).map(blob),
    basins: (L.basins || []).map(blob), ranges, base: L.base === 'land' ? 1 : -1, landing: L.landing };
}
const angle = (p, c) => Math.acos(Math.max(-1, Math.min(1, p[0] * c[0] + p[1] * c[1] + p[2] * c[2])));
function arcDist(p, g) {
  const pn = p[0] * g.n[0] + p[1] * g.n[1] + p[2] * g.n[2];
  const fx = p[0] - g.n[0] * pn, fy = p[1] - g.n[1] * pn, fz = p[2] - g.n[2] * pn, fl = Math.hypot(fx, fy, fz) || 1;
  const foot = [fx / fl, fy / fl, fz / fl];
  if (angle(foot, g.a) + angle(foot, g.b) <= g.len + 1e-4) return Math.abs(Math.asin(Math.max(-1, Math.min(1, pn))));
  return Math.min(angle(p, g.a), angle(p, g.b));
}

// up / east / north at a unit direction (east falls back to +x at the poles)
export function surfaceFrameAt(c, f) {
  const x = c.x ?? c[0], y = c.y ?? c[1], z = c.z ?? c[2];
  f.up[0] = x; f.up[1] = y; f.up[2] = z;
  let ex = z, ez = -x; const el = Math.hypot(ex, ez);
  if (el < 1e-6) { ex = 1; ez = 0; } else { ex /= el; ez /= el; }
  f.east[0] = ex; f.east[1] = 0; f.east[2] = ez;
  f.north[0] = y * ez - z * 0; f.north[1] = z * ex - x * ez; f.north[2] = x * 0 - y * ex;
  return f;
}

export function createTerrain({ type, seed }) {
  const T = typeOf(type), M = prepare(LAYOUTS[T.id] || LAYOUTS.temperate);
  const n1 = simplex3(seed), n2 = simplex3(seed ^ 0x9e3779b9), n3 = simplex3(seed ^ 0x85ebca6b), n4 = simplex3(seed ^ 0xc2b2ae35);
  const fbm = (n, x, y, z, oct, f) => { let s = 0, a = 0.5, w = 0; for (let o = 0; o < oct; o++) { s += a * n(x * f, y * f, z * f); w += a; a *= 0.5; f *= 2.03; } return s / w; };
  const ridged = (n, x, y, z, oct, f) => { let s = 0, a = 0.5, w = 0; for (let o = 0; o < oct; o++) { const r = 1 - Math.abs(n(x * f, y * f, z * f)); s += a * r * r; w += a; a *= 0.5; f *= 2.1; } return s / w; };
  const q = [0, 0, 0];

  // h: unitless height, sea level at 0. Land is mostly flat lowland; relief comes from the map's ranges,
  // hills and peaks, so plains, seas and mountains each get room.
  function height(x, y, z) {
    // a gentle warp so coasts and ridges wander instead of tracing perfect circles
    q[0] = x + 0.05 * n4(x * 3, y * 3, z * 3); q[1] = y + 0.05 * n4(y * 3 + 5, z * 3, x * 3); q[2] = z + 0.05 * n4(z * 3, x * 3 + 9, y * 3);
    const ql = Math.hypot(q[0], q[1], q[2]); q[0] /= ql; q[1] /= ql; q[2] /= ql;

    // landness: > 0 land, < 0 sea
    let s = M.base * 0.8;
    for (const b of M.land) { const v = (b.r - angle(q, b.c)) / (0.4 * b.r); if (v > s) s = Math.min(1.2, v); }
    for (const b of M.sea) { const v = (angle(q, b.c) - b.r) / (0.4 * b.r); if (v < s) s = Math.max(-1.2, v); }
    s += 0.28 * fbm(n1, x, y, z, 4, 3.2);

    let h = s > 0
      ? 0.035 + 0.05 * smooth(s) + 0.012 * fbm(n3, x, y, z, 3, 26)            // lowland plains
      : (s > -0.3 ? s * 0.2 : -0.06 + (s + 0.3) * 1.0);                       // shelf, then open sea
    if (h < -1) h = -1;
    const k = smooth((s + 0.05) / 0.25);                                     // how much this is land

    for (const b of M.basins) { const t = smooth(1 - angle(q, b.c) / b.r); if (t > 0) h += (0.035 + b.v - h) * t * k; }
    for (const b of M.hills) { const t = smooth(1 - angle(q, b.c) / b.r); if (t > 0) h += b.v * t * (0.45 + 0.55 * Math.abs(fbm(n3, x, y, z, 3, 9))) * k; }
    for (const g of M.ranges) {
      const t = smooth(1 - arcDist(q, g) / g.w);
      if (t > 0) h += g.h * t * (0.5 + 0.5 * ridged(n2, x, y, z, 4, 8)) * Math.max(k, 0.25);
    }
    for (const b of M.cones) {
      const d = angle(q, b.c) / b.r;
      if (d < 1) { h += b.v * Math.pow(1 - d, 2.2); if (b.v > 0.6 && d < 0.16) h -= b.v * 0.4 * (1 - d / 0.16); }
    }
    if (T.craters) h -= Math.pow(Math.max(0, n2(x * 7, y * 7, z * 7) - 0.55), 2) * 1.6 + Math.pow(Math.max(0, n4(x * 18, y * 18, z * 18) - 0.62), 2) * 1.1;
    if (T.id === 'desert' && h > 0 && h < 0.2) h += 0.02 * ridged(n4, x * 1.6, y, z, 2, 40);   // dune ripples
    return h * T.amp;
  }
  const metres = (h) => (h >= 0 ? h * LAND_M : h * SEA_M);
  const hasSea = T.sea > -1.5;
  const radiusAt = (x, y, z) => PLANET.radius + metres(height(x, y, z));
  const groundAt = (x, y, z) => Math.max(radiusAt(x, y, z), hasSea ? PLANET.radius : 0);

  function color(h, x, y, z, slope, out, o) {
    let r, g, b;
    if (h < 0) {
      const t = Math.min(1, -h * 2);
      const s = T.bands[0][1];
      r = s[0] * (1 - t) + 0.18 * t; g = s[1] * (1 - t) + 0.2 * t; b = s[2] * (1 - t) + 0.22 * t;
    } else {
      const B = T.bands; let i = 0;
      while (i < B.length - 1 && h > B[i + 1][0]) i++;
      const a = B[i][1], nb = B[Math.min(B.length - 1, i + 1)];
      const t = i < B.length - 1 ? Math.max(0, Math.min(1, (h - B[i][0]) / (nb[0] - B[i][0]) * 1.6 - 0.6)) : 0;
      r = a[0] + (nb[1][0] - a[0]) * t; g = a[1] + (nb[1][1] - a[1]) * t; b = a[2] + (nb[1][2] - a[2]) * t;
      if (T.forests && h > 0.03 && h < 0.3) {
        const fo = Math.max(0, Math.min(1, (n2(x * 9, y * 9, z * 9) + 0.5 * n4(x * 30, y * 30, z * 30) - 0.05) * 2.5)) * (1 - Math.max(0, (h - 0.2) * 10));
        const fc = T.bands[2][1]; r += (fc[0] - r) * fo; g += (fc[1] - g) * fo; b += (fc[2] - b) * fo;
      }
      // steep ground shows rock
      const rock = Math.max(0, Math.min(1, (slope - 0.35) * 3));
      r += (0.42 - r) * rock; g += (0.39 - g) * rock; b += (0.36 - b) * rock;
    }
    // polar ice
    const lat = Math.abs(y) + n3(x * 4, y * 4, z * 4) * 0.06;
    if (lat > T.ice) { const t = Math.min(1, (lat - T.ice) * 12); r += (0.95 - r) * t; g += (0.97 - g) * t; b += (1 - b) * t; }
    const v = 0.92 + 0.16 * n3(x * 40, y * 40, z * 40);
    out[o] = r * v; out[o + 1] = g * v; out[o + 2] = b * v;
  }

  // Founders' landing: the map's chosen spot, nudged onto low dry ground if the seed's detail put it in water
  function landing() {
    const c = dirOf(M.landing[0], M.landing[1]), f = surfaceFrameAt(c, { up: [], east: [], north: [] });
    const good = (d) => { const h = height(d[0], d[1], d[2]); return !hasSea || (h > 0.02 && h < 0.2); };
    if (good(c)) return c;
    const r = rng(seed ^ 0x1234567);
    for (let i = 1; i < 300; i++) {
      const a = r() * Math.PI * 2, s = (i / 300) * 0.25;
      const d = [c[0] + (f.east[0] * Math.cos(a) + f.north[0] * Math.sin(a)) * s, c[1] + (f.north[1] * Math.sin(a)) * s, c[2] + (f.east[2] * Math.cos(a) + f.north[2] * Math.sin(a)) * s];
      const l = Math.hypot(...d); d[0] /= l; d[1] /= l; d[2] /= l;
      if (good(d)) return d;
    }
    return c;
  }

  // 0..1 tree cover, the same patches color() paints dark green
  function forest(x, y, z, h = height(x, y, z)) {
    if (!T.forests || h <= 0.03 || h >= 0.3) return 0;
    return Math.max(0, Math.min(1, (n2(x * 9, y * 9, z * 9) + 0.5 * n4(x * 30, y * 30, z * 30) - 0.05) * 2.5)) * (1 - Math.max(0, (h - 0.2) * 10));
  }
  // ground steepness at a direction: 0 flat, ~1 a 45 degree slope (sampled 4 m apart)
  const sf = { up: [0, 0, 0], east: [0, 0, 0], north: [0, 0, 0] };
  function slope(x, y, z) {
    surfaceFrameAt([x, y, z], sf); const e = 4 / PLANET.radius;
    const at = (a, b) => { const d = [x + sf.east[0] * a + sf.north[0] * b, y + sf.east[1] * a + sf.north[1] * b, z + sf.east[2] * a + sf.north[2] * b]; const l = Math.hypot(...d); return radiusAt(d[0] / l, d[1] / l, d[2] / l); };
    return Math.hypot(at(e, 0) - at(-e, 0), at(0, e) - at(0, -e)) / 8;
  }
  const isWater = (x, y, z, h = height(x, y, z)) => hasSea && h < 0.004;

  return { type: T, height, radiusAt, groundAt, metres, color, landing, hasSea, forest, slope, isWater };
}

const cubeToSphere = (x, y, z, out) => {
  const x2 = x * x, y2 = y * y, z2 = z * z;
  out[0] = x * Math.sqrt(1 - y2 / 2 - z2 / 2 + y2 * z2 / 3);
  out[1] = y * Math.sqrt(1 - z2 / 2 - x2 / 2 + z2 * x2 / 3);
  out[2] = z * Math.sqrt(1 - x2 / 2 - y2 / 2 + x2 * y2 / 3);
};

/* Builds every chunk. Yields between faces so the loading screen can update. Returns
   [{ position: Float32Array, normal, color, index: Uint16Array, center: [x,y,z], radius }] */
export async function buildChunks(terrain, perFace, onProgress) {
  const Q = PLANET.chunkQuads, N = Q * perFace;   // quads per face edge
  const G = N + 3;                                // grid with a 1-vertex border for seamless normals
  const P = new Float32Array(G * G * 3), H = new Float32Array(G * G), d = [0, 0, 0];
  const index = new Uint16Array(Q * Q * 6);
  { let k = 0; const W = Q + 1;
    for (let j = 0; j < Q; j++) for (let i = 0; i < Q; i++) { const a = j * W + i, b = a + 1, c = a + W + 1, e = a + W; index[k++] = a; index[k++] = b; index[k++] = c; index[k++] = a; index[k++] = c; index[k++] = e; } }
  const chunks = [];
  for (let f = 0; f < 6; f++) {
    const [n, u, v] = FACES[f];
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const a = ((i - 1) / N) * 2 - 1, b = ((j - 1) / N) * 2 - 1;
      cubeToSphere(n[0] + u[0] * a + v[0] * b, n[1] + u[1] * a + v[1] * b, n[2] + u[2] * a + v[2] * b, d);
      const l = Math.hypot(d[0], d[1], d[2]); d[0] /= l; d[1] /= l; d[2] /= l;
      const h = terrain.height(d[0], d[1], d[2]), r = PLANET.radius + terrain.metres(h), o = (j * G + i) * 3;
      P[o] = d[0] * r; P[o + 1] = d[1] * r; P[o + 2] = d[2] * r; H[j * G + i] = h;
    }
    for (let cj = 0; cj < perFace; cj++) for (let ci = 0; ci < perFace; ci++) {
      const W = Q + 1, pos = new Float32Array(W * W * 3), nor = new Float32Array(W * W * 3), col = new Float32Array(W * W * 3);
      let cx = 0, cy = 0, cz = 0;
      for (let j = 0; j <= Q; j++) for (let i = 0; i <= Q; i++) {
        const gi = ci * Q + i + 1, gj = cj * Q + j + 1, g = gj * G + gi, o = (j * W + i) * 3;
        pos[o] = P[g * 3]; pos[o + 1] = P[g * 3 + 1]; pos[o + 2] = P[g * 3 + 2];
        cx += pos[o]; cy += pos[o + 1]; cz += pos[o + 2];
        const L = (g - 1) * 3, R = (g + 1) * 3, D = (g - G) * 3, U = (g + G) * 3;
        const ax = P[R] - P[L], ay = P[R + 1] - P[L + 1], az = P[R + 2] - P[L + 2];
        const bx = P[U] - P[D], by = P[U + 1] - P[D + 1], bz = P[U + 2] - P[D + 2];
        let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
        const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
        nor[o] = nx; nor[o + 1] = ny; nor[o + 2] = nz;
        const pl = Math.hypot(pos[o], pos[o + 1], pos[o + 2]);
        const ux = pos[o] / pl, uy = pos[o + 1] / pl, uz = pos[o + 2] / pl;
        const slope = 1 - (nx * ux + ny * uy + nz * uz);
        terrain.color(H[g], ux, uy, uz, slope * 6, col, o);
      }
      const c = [cx / (W * W), cy / (W * W), cz / (W * W)];
      let rad = 0;
      for (let k = 0; k < pos.length; k += 3) rad = Math.max(rad, Math.hypot(pos[k] - c[0], pos[k + 1] - c[1], pos[k + 2] - c[2]));
      chunks.push({ position: pos, normal: nor, color: col, index, center: c, radius: rad });
    }
    onProgress && onProgress((f + 1) / 6);
    await new Promise((r) => setTimeout(r, 0));
  }
  return chunks;
}
