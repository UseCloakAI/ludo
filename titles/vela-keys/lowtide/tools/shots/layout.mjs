/* The map as players and other computers know it: roads, lanes, buildings, doors, spawn, districts and everything solid.
     node lowtide/tools/shots/layout.mjs [other game folder] [--quality low]   prints a hash per part; with a second folder, compares and exits 1 on a difference */
import { createRequire } from "node:module"; import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright"), here = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(here, "../.."), other = process.argv[2]?.startsWith("--") ? null : process.argv[2], qi = process.argv.indexOf("--quality"), quality = qi > 0 ? process.argv[qi + 1] : "high";
const T = { ".js": "text/javascript", ".html": "text/html", ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm" };
async function read(root) {
  const srv = http.createServer((q, r) => { const p = decodeURIComponent(new URL(q.url, "http://x").pathname), f = p.startsWith("/tools/shots/") ? path.join(here, p.slice(13)) : path.join(root, p); fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { "content-type": T[path.extname(f)] || "application/octet-stream" }); r.end(b); }); });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] }), p = await b.newPage({ viewport: { width: 320, height: 180 } });
  await p.goto(`http://127.0.0.1:${srv.address().port}/tools/shots/index.html?quality=${quality}`); await p.waitForFunction(() => window.SHOT?.api?.world, null, { timeout: 90000, polling: 300 });
  const out = await p.evaluate(() => {
    const w = SHOT.api.world, seen = new Set(), num = (v) => Math.round(v * 1000) / 1000;
    const flat = (v, d = 0) => { if (typeof v === "number") return num(v); if (v === null || typeof v !== "object") return typeof v === "function" ? 0 : v; if (d > 9 || v.isObject3D || v.isMaterial || v.isTexture || v.isBufferGeometry) return 0; if (ArrayBuffer.isView(v)) v = Array.from(v); if (Array.isArray(v)) return v.map((x) => flat(x, d + 1)); if (seen.has(v)) return "again"; seen.add(v); const o = {}; for (const k of Object.keys(v).sort()) o[k] = flat(v[k], d + 1); seen.delete(v); return o; };
    const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return h.toString(16); }, res = {};
    const add = (k, v) => { const s = JSON.stringify(flat(v)); res[k] = { hash: hash(s), n: Array.isArray(v) ? v.length : s.length }; };
    for (const k of Object.keys(w.map)) if (k !== "tris") /* a developer's triangle count */ add("map." + k, w.map[k]);
    add("spawn", w.spawn); add("door names", w.entrances.map((e) => e.name || "")); add("doors", w.entrances.map((e) => Object.keys(e).sort().filter((k) => k !== "name" && /^(string|number|boolean)$/.test(typeof e[k])).map((k) => [k, e[k]])));
    // sorted, because the order things were added in doesn't matter; which cars happen to be parked isn't the map
    add("solid", w.grid.all.filter((o) => !o.car && !o.veh).map((o) => [o.ob ? 1 : o.r ? 2 : 0, o.x0 ?? o.cx ?? o.x, o.z0 ?? o.cz ?? o.z, o.x1 ?? o.hx ?? o.r, o.z1 ?? o.hz ?? 0, o.cs ?? 0, o.sn ?? 0, o.h ?? 0, o.y0 ?? 0].map(num).join()).sort());
    const g = []; for (let x = -800; x <= 800; x += 11) for (let z = -800; z <= 800; z += 11) g.push(w.heightAt(x, z)); add("ground", g); return res;
  }); await b.close(); srv.close(); return out;
}
const [a, o] = await Promise.all([read(ROOT), other ? read(path.resolve(other)) : null]); let bad = 0;
for (const k of new Set([...Object.keys(a), ...Object.keys(o || {})])) { const same = a[k]?.n > 0 && (!o || a[k].hash === o[k]?.hash); if (!same) bad++; console.log(o ? (same ? "same" : "DIFF") : "    ", k, a[k]?.n, a[k]?.hash, same ? "" : `was ${o[k]?.n} ${o[k]?.hash}`); }
process.exit(bad ? 1 : 0);
