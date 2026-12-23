#!/usr/bin/env node
/* node tools/human/lod.mjs <pack folder>       after build.py
   Levels of detail for everything in the pack. Each level is a triangle list over the vertices that are already there
   (meshoptimizer never moves or adds one), so the game shapes a person once and every level follows.
   Skin that an outfit covers is left out here, per outfit, rather than drawn and hidden. */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { Pack, shapeBody, wear, normals } from "../../lowtide/game/people/shape.js";
const dir = process.argv[2], from = createRequire(pathToFileURL((process.env.NODE_MODULES_FROM || process.cwd()) + "/x.js"));
const { MeshoptSimplifier: S } = await import(pathToFileURL(from.resolve("meshoptimizer")).href); await S.ready;
const raw = readFileSync(dir + "/people.bin"), meta = JSON.parse(readFileSync(dir + "/people.json")), pack = new Pack(meta, raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
const mid = shapeBody(pack, { sex: 0.5, age: 32, muscle: 0.55, weight: 0.5, height: 0.55, proportions: 0.6, caucasian: 1 });

// triangles at each level: close up, near, middle distance, far
const BUDGET = { head: [8400, 2600, 700, 150], skin: [3000, 1500, 400, 110], outfit: [6400, 2540, 780, 215], shoes: [1500, 560, 180, 44], hair: [2500, 1300, 340, 90], hat: [900, 420, 140, 40], eyes: [1000, 260, 56, 0], brows: [192, 96, 40, 0], lashes: [368, 0, 0, 0], teeth: [440, 0, 0, 0] };
let blob = Buffer.from(raw), parts = [blob], size = blob.length;
const put = (a) => { const pad = (4 - (size % 4)) % 4; if (pad) { parts.push(Buffer.alloc(pad)); size += pad; } const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), o = size; parts.push(b); size += b.length; return { o, n: a.length, t: a instanceof Uint16Array ? "u16" : "u32" }; };

function levels(kind, P, rv, uv, index, floor) {
  const n = rv.length, pos = new Float32Array(n * 3), N = normals(P, rv, index), attr = new Float32Array(n * 5);
  for (let i = 0; i < n; i++) { for (let a = 0; a < 3; a++) { pos[i * 3 + a] = P[rv[i] * 3 + a]; attr[i * 5 + a] = N[rv[i] * 3 + a]; } attr[i * 5 + 3] = uv[i * 2]; attr[i * 5 + 4] = uv[i * 2 + 1]; }
  const out = []; let prev = new Uint32Array(index);
  for (const want of BUDGET[kind]) {
    if (!want) { out.push(null); continue; }
    if (prev.length / 3 > want) {
      const wide = want > 1500 ? 0.35 : 0.12, flags = floor && want > 500 ? ["LockBorder"] : want > 900 ? [] : ["Permissive", "Prune"];
      let [r] = S.simplifyWithAttributes(prev, pos, 3, attr, 5, [wide, wide, wide, 0.4, 0.4], null, want * 3, 1, flags);
      if (r.length / 3 > want * 1.12 && !floor) [r] = S.simplifySloppy(prev, pos, 3, null, want * 3, 1);
      prev = new Uint32Array(r);
    }
    out.push(prev);
  }
  return out;
}
const store = (L, n) => L.map((l) => (l ? put(n < 65536 ? new Uint16Array(l) : l) : null)), count = (L) => L.map((l) => (l ? l.length / 3 : 0)).join(" / ");

for (const it of meta.proxies) {
  const P = wear(pack, it, mid), rv = pack.get(it.rv), L = levels(it.kind, P, rv, pack.get(it.uv), pack.get(it.index));
  if (it.kind === "outfit") {   // how low the trousers reach: socks stop there
    let hem = 9; for (let i = 0; i < P.length; i += 3) if (P[i + 1] < hem && P[i + 1] < 0.9) hem = P[i + 1]; it.hem = +hem.toFixed(3);
  }
  it.lod = store(L, rv.length); console.log(it.kind.padEnd(7), it.id.padEnd(24), String(it.index.n / 3).padStart(6), "->", count(L));
}
// the body: the head always shows; the rest depends on what's worn. Shoes cover the feet whatever the pair
const b = meta.body, rv = pack.get(b.rv), uv = pack.get(b.uv), idx = pack.get(b.index), si = pack.get(b.skinIndex), sw = pack.get(b.skinWeight), names = meta.skeleton.bones.map((x) => x.name);
const headBone = new Set(names.map((n, i) => (/^(head|neck0[23]|jaw|eye|orbic)/.test(n) ? i : -1)).filter((i) => i >= 0)), onHead = new Float32Array(rv.length);
for (let i = 0; i < rv.length; i++) for (let k = 0; k < 4; k++) if (headBone.has(si[i * 4 + k])) onHead[i] += sw[i * 4 + k] / 255;
const head = [], rest = []; for (let i = 0; i < idx.length; i += 3) ((onHead[idx[i]] + onHead[idx[i + 1]] + onHead[idx[i + 2]]) / 3 > 0.5 ? head : rest).push(idx[i], idx[i + 1], idx[i + 2]);
const H = levels("head", mid, rv, uv, head, true); b.head = store(H, rv.length); console.log("head   ", head.length / 3, "->", count(H));
const feet = meta.proxies.filter((p) => p.kind === "shoes").map((p) => new Set(pack.get(p.delete))).reduce((a, s) => new Set([...a].filter((v) => s.has(v))));
// is this bit of skin under the clothes? (looking straight out from it, does it meet cloth within a hand's breadth?)
function under(it) {
  const Q = wear(pack, it, mid), q = pack.get(it.rv), t = pack.get(it.index), N = normals(mid, rv, idx);
  return (a, b, c) => {
    const V = [a, b, c].map((i) => rv[i] * 3), o = [0, 1, 2].map((k) => (mid[V[0] + k] + mid[V[1] + k] + mid[V[2] + k]) / 3), d = [0, 1, 2].map((k) => N[V[0] + k] + N[V[1] + k] + N[V[2] + k]), l = Math.hypot(...d) || 1;
    for (let i = 0; i < 3; i++) { d[i] /= l; o[i] -= d[i] * 0.02; }
    for (let i = 0; i < t.length; i += 3) {
      const A = q[t[i]] * 3, B = q[t[i + 1]] * 3, C = q[t[i + 2]] * 3; if (Math.abs(Q[A + 1] - o[1]) > 0.2 || Math.abs(Q[A] - o[0]) > 0.2) continue;
      const e1 = [Q[B] - Q[A], Q[B + 1] - Q[A + 1], Q[B + 2] - Q[A + 2]], e2 = [Q[C] - Q[A], Q[C + 1] - Q[A + 1], Q[C + 2] - Q[A + 2]], h = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]], det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2];
      if (Math.abs(det) < 1e-12) continue; const s = [o[0] - Q[A], o[1] - Q[A + 1], o[2] - Q[A + 2]], u = (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]) / det; if (u < 0 || u > 1) continue;
      const w = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]], v = (d[0] * w[0] + d[1] * w[1] + d[2] * w[2]) / det; if (v < 0 || u + v > 1) continue;
      const k = (e2[0] * w[0] + e2[1] * w[1] + e2[2] * w[2]) / det; if (k > 0 && k < 0.09) return true;
    }
    return false;
  };
}
b.skin = {};
for (const it of meta.proxies.filter((p) => p.kind === "outfit")) {
  const gone = new Set([...pack.get(it.delete), ...feet]), keep = [];
  for (let i = 0; i < rest.length; i += 3) if (![0, 1, 2].every((k) => gone.has(rv[rest[i + k]]))) keep.push(rest[i], rest[i + 1], rest[i + 2]);
  const cloth = under(it), L = levels("skin", mid, rv, uv, keep, true).map((l, k) => (k < 2 ? l : Uint32Array.from([...Array(l.length / 3).keys()].filter((i) => !cloth(l[i * 3], l[i * 3 + 1], l[i * 3 + 2])).flatMap((i) => [l[i * 3], l[i * 3 + 1], l[i * 3 + 2]])))); b.skin[it.id] = store(L, rv.length); console.log("skin   ", it.id.padEnd(24), String(keep.length / 3).padStart(6), "->", count(L));
}
for (const it of meta.proxies) delete it.lod?.view;
const clean = JSON.stringify(meta, (k, v) => (k === "view" ? undefined : v));
writeFileSync(dir + "/people.bin", Buffer.concat(parts)); writeFileSync(dir + "/people.json", clean); console.log("people.bin", (size / 1024) | 0, "KB");
