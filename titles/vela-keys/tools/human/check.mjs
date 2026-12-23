#!/usr/bin/env node
/* node tools/human/check.mjs <pack folder>      is a freshly built pack sound? Exits 1 if not. */
import { readFileSync, existsSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { Pack, shapeBody, buildRig, wear, boneMap, heightMeters, RIGS } from "../../lowtide/game/people/shape.js";
const dir = process.argv[2], b = existsSync(dir + "/people.bin") ? readFileSync(dir + "/people.bin") : gunzipSync(readFileSync(dir + "/people.pak")), pack = new Pack(JSON.parse(readFileSync(dir + "/people.json")), b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), M = pack.meta;
let bad = 0; const ok = (yes, what) => { if (!yes) bad++; console.log(yes ? "  ok  " : " FAIL ", what); };
const kinds = (k) => M.proxies.filter((p) => p.kind === k), tris = (d) => (d ? d.n / 3 : 0);

let off = 0; for (const d of [M.body, ...M.proxies]) { const w = pack.get(d.skinWeight); for (let i = 0; i < w.length; i += 4) if (w[i] + w[i + 1] + w[i + 2] + w[i + 3] !== 255) off++; }
ok(!off, `every point's bone weights add up to exactly one (${off} don't)`);

const LIMIT = [24000, 9000, 2500, 600];
for (let l = 0; l < 4; l++) {
  let most = 0, who = ""; const top = (k) => Math.max(...kinds(k).map((p) => tris(p.lod[l])));
  for (const o of kinds("outfit")) { const n = tris(M.body.head[l]) + tris(M.body.skin[o.id][l]) + tris(o.lod[l]) + ["shoes", "hair", "eyes", "brows", "lashes", "teeth"].reduce((a, k) => a + top(k), 0); if (n > most) { most = n; who = o.id; } }
  ok(most <= LIMIT[l], `level ${l}: heaviest person ${most} triangles of ${LIMIT[l]} (${who})`);
}
const names = RIGS.core.map((d) => d[0]); ok(names.length === 26 && RIGS.hands.slice(0, 26).every((d, i) => d[0] === names[i]) && RIGS.full.slice(0, 26).every((d, i) => d[0] === names[i]), "all three skeletons start with the same 26 bones");
for (const k in RIGS) ok(boneMap(pack, k).every((i) => i >= 0 && i < RIGS[k].length), `every bone's skin has somewhere to go on "${k}" (${RIGS[k].length} bones)`);

const all = (v) => Object.fromEntries(M.local.map((s) => [s.key, v])), P = { age: 30, muscle: 0.5, weight: 0.5, height: 0.5, proportions: 0.5, caucasian: 1 };
let sound = true, tall = true, level = true, fits = true, worst = 0;
for (const p of [{ ...P, sex: 0 }, { ...P, sex: 1 }, { ...P, sex: 1, detail: all(1) }, { ...P, sex: 0, detail: all(-1) }, { ...P, sex: 1, age: 90, weight: 1, muscle: 1, height: 1, african: 1 }, { ...P, sex: 0, age: 18, weight: 0, muscle: 0, height: 0, asian: 1 }]) {
  const V = shapeBody(pack, p), R = buildRig(pack, V), rv = pack.get(M.body.rv); let hi = 0, lo = 9; for (const v of rv) { hi = Math.max(hi, V[v * 3 + 1]); lo = Math.min(lo, V[v * 3 + 1]); }
  sound &&= V.every(Number.isFinite) && R.bones.every((q) => [...q.at, ...q.bind, ...q.rest].every(Number.isFinite)); tall &&= Math.abs(hi - lo - heightMeters(p)) < 0.002;
  const at = (n) => R.bones[R.index[n]].at; for (const s of "LR") level &&= Math.abs(at("wrist_" + s)[1] - at("upperarm01_" + s)[1]) < 1e-6 && Math.abs(at("foot_" + s)[0] - at("upperleg01_" + s)[0]) < 1e-6;
  for (const it of M.proxies) { const w = wear(pack, it, V); for (let i = 0; i < w.length; i++) if (!Number.isFinite(w[i])) fits = false; else if (i % 3 === 1) worst = Math.max(worst, w[i] - hi); }
}
ok(sound, "shapes and skeletons stay finite with every slider at either end"); ok(tall, "people are as tall as their height says"); ok(level, "T-pose: arms level, legs straight"); ok(fits && worst < 0.2, `everything worn fits (tallest thing ${(worst * 100).toFixed(0)} cm over the head)`);
const t = performance.now(); for (let i = 0; i < 20; i++) buildRig(pack, shapeBody(pack, { ...P, sex: 1, detail: all(0.4) })); console.log(`  shaping one person: ${((performance.now() - t) / 20).toFixed(1)} ms here`);
process.exit(bad ? 1 : 0);
