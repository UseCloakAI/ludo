/* Planet terrain: a cube-sphere split into 32 x 32 quad chunks (frustum-culled one by one), heights from seeded
   noise, colors from the planet type. Pure data: the renderer (view.js) turns the arrays into meshes. */
import { simplex3, rng } from './noise.js';
import { PLANET, PLANET_TYPES } from './data.js';

export const typeOf = (id) => PLANET_TYPES.find((t) => t.id === id) || PLANET_TYPES[0];

const LAND_M = 115;   // metres for h = 1 above sea
const SEA_M = 70;     // metres for h = -1 below sea

// Face frames: normal, u, v with u x v = normal, so triangles wind outward.
const FACES = [
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
];

export function createTerrain({ type, seed }) {
  const T = typeOf(type);
  const n1 = simplex3(seed), n2 = simplex3(seed ^ 0x9e3779b9), n3 = simplex3(seed ^ 0x85ebca6b), n4 = simplex3(seed ^ 0xc2b2ae35);
  const fbm = (n, x, y, z, oct, f) => { let s = 0, a = 0.5, w = 0; for (let o = 0; o < oct; o++) { s += a * n(x * f, y * f, z * f); w += a; a *= 0.5; f *= 2.03; } return s / w; };
  const ridged = (n, x, y, z, oct, f) => { let s = 0, a = 0.5, w = 0; for (let o = 0; o < oct; o++) { const r = 1 - Math.abs(n(x * f, y * f, z * f)); s += a * r * r; w += a; a *= 0.5; f *= 2.1; } return s / w; };

  // h: unitless height, sea level at 0, roughly -1..1
  function height(x, y, z) {
    // light domain warp keeps coastlines from looking like blobs
    const wx = x + 0.18 * n4(x * 2, y * 2, z * 2), wy = y + 0.18 * n4(y * 2 + 5, z * 2, x * 2), wz = z + 0.18 * n4(z * 2, x * 2 + 9, y * 2);
    const c = fbm(n1, wx, wy, wz, 5, 1.1);
    const land = Math.max(0, Math.min(1, (c + 0.05) * 4));
    const m = ridged(n2, wx, wy, wz, 4, 3.2);
    const d = fbm(n3, x, y, z, 3, 11);
    let h = c * 0.9 + m * m * 0.85 * land + d * 0.06;
    if (T.craters) h = c * 0.5 + d * 0.1 - Math.pow(Math.max(0, n2(x * 6, y * 6, z * 6) - 0.55), 2) * 2.2 + Math.pow(Math.max(0, n4(x * 14, y * 14, z * 14) - 0.6), 2) * -1.6;
    return h * T.amp - T.sea * 0.35 - 0.12;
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

  // Founders' landing: low, dry land near the equator-ish band
  function landing() {
    const r = rng(seed ^ 0x1234567);
    let best = null;
    for (let i = 0; i < 400; i++) {
      const u = r() * 2 - 1, th = r() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      const x = s * Math.cos(th), y = u * 0.8, z = s * Math.sin(th);
      const l = Math.hypot(x, y, z), nx = x / l, ny = y / l, nz = z / l;
      const h = height(nx, ny, nz);
      const ok = hasSea ? h > 0.03 && h < 0.3 : true;
      if (ok && Math.abs(ny) < T.ice - 0.1) { best = [nx, ny, nz]; break; }
      if (!best && h > 0) best = [nx, ny, nz];
    }
    return best || [0, 0, 1];
  }

  return { type: T, height, radiusAt, groundAt, metres, color, landing, hasSea };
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
