/* Knitted hats and caps. Neither came with the models, so they're made from the head they go on: the skull's own surface
   above a line, stood off a little. That fits anybody. */
import * as THREE from "three";
import { boneMap, normals } from "./shape.js?v=dev";
import { lin } from "./look.js?v=dev";
import { tile } from "./crowd.js?v=dev";

const KINDS = { beanie01: { color: "#4a4440", front: 0.074, back: 0.128, out: 0.017, tall: 1.05 }, cap01: { color: "#26354a", front: 0.072, back: 0.112, out: 0.013, tall: 1.03, bill: true } };
export function headgear(pack, V, id) {
  const K = KINDS[id]; if (!K) return null; const b = pack.meta.body, rv = pack.get(b.rv), ix = pack.get(b.head[1]), N = normals(V, rv, pack.get(b.index)); let top = -1, z0 = 9, z1 = -9; for (const i of rv) top = Math.max(top, V[i * 3 + 1]);
  for (const i of ix) { const r = rv[i] * 3; if (V[r + 1] > top - 0.09) { z0 = Math.min(z0, V[r + 2]); z1 = Math.max(z1, V[r + 2]); } }
  const rim = (z) => { const k = Math.min(1, Math.max(0, (z - z0) / (z1 - z0))); return top - (K.back + (K.front - K.back) * k); }, head = boneMap(pack, "core").includes(5) ? 5 : 0;
  const P = [], at = new Map(), index = []; const add = (i) => { const r = rv[i] * 3; if (at.has(r)) return at.get(r); const z = V[r + 2], line = rim(z), low = V[r + 1] < line, y = low ? line : V[r + 1], k = K.out; const nx = N[r], ny = low ? 0 : N[r + 1], nz = N[r + 2], l = Math.hypot(nx, ny, nz) || 1; P.push(V[r] + nx / l * k, line + (y - line) * K.tall + (low ? 0 : ny / l * k), z + nz / l * k); at.set(r, P.length / 3 - 1); return P.length / 3 - 1; };
  const over = (i) => V[rv[i] * 3 + 1] > rim(V[rv[i] * 3 + 2]);
  for (let i = 0; i < ix.length; i += 3) { const t = [ix[i], ix[i + 1], ix[i + 2]]; if (t.some(over)) index.push(...t.map(add)); }
  if (K.bill) {   // a curved peak off the front of the rim
    const n = 12, w = (z1 - z0) * 0.36, base = P.length / 3; for (let r = 0; r < 2; r++) for (let i = 0; i <= n; i++) { const a = (i / n - 0.5) * 2, x = a * w * (r ? 0.98 : 1), front = z1 + K.out - Math.abs(a) ** 2.4 * w * 0.62; P.push(x, top - K.front + 0.006 - a * a * 0.012 - r * 0.012, r ? front + 0.068 * Math.sqrt(Math.max(0, 1 - a * a * 0.86)) : front - 0.012); }
    for (let i = 0; i < n; i++) { const a = base + i, c = a + n + 1; index.push(a, c, a + 1, a + 1, c, c + 1); }
  }
  const n = P.length / 3, pos = Float32Array.from(P), self = Uint16Array.from({ length: n }, (_, i) => i), si = new Uint8Array(n * 4), sw = new Uint8Array(n * 4), idx = Uint16Array.from(index), c = lin(K.color), dyes = new Float32Array(n * 3); for (let i = 0; i < n; i++) { si[i * 4] = head; sw[i * 4] = 255; dyes.set(c, i * 3); }
  return { P: pos, rv: self, N: normals(pos, self, idx), index: idx, uv: new Float32Array(n * 2).fill(0.5), skinIndex: si, skinWeight: sw, mapped: true, tile: tile("white"), dyes, color: K.color, rim, face: z0 + (z1 - z0) * 0.7 };
}
// hair that would be inside the hat goes, and so does a fringe left hanging from under it
export function under(ix, rv, P, hat) { const o = [], y = (i) => { const r = (rv ? rv[i] : i) * 3; return P[r + 1] > hat.rim(P[r + 2]) + 0.004 || P[r + 2] > hat.face; }; for (let i = 0; i < ix.length; i += 3) if (!(y(ix[i]) || y(ix[i + 1]) || y(ix[i + 2]))) o.push(ix[i], ix[i + 1], ix[i + 2]); return ix.constructor.from(o); }
