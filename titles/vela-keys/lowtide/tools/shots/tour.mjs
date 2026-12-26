/* A picture of every district from its own pavement, at eye level.   node lowtide/tools/shots/tour.mjs <out dir> [--quality high] [--time 870] [--weather sunny] [--n 2] [--only port,midtown] */
import { createRequire } from "node:module"; import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url"; import { TYPES } from "./types.mjs";
const { chromium } = createRequire(import.meta.url)("playwright"), argv = process.argv.slice(2), flag = (k, d) => { const i = argv.indexOf("--" + k); return i < 0 ? d : argv[i + 1]; }, ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."), out = path.resolve(argv[0]);
const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(new URL(q.url, "http://x").pathname)); fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" }); r.end(b); }); }); await new Promise((o) => srv.listen(0, "127.0.0.1", o)); fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] }), p = await b.newPage({ viewport: { width: 800, height: 450 } }); p.on("pageerror", (e) => console.log("page error", e.message));
await p.goto(`http://127.0.0.1:${srv.address().port}/tools/shots/index.html?quality=${flag("quality", "high")}&w=800&h=450`); await p.waitForFunction(() => window.SHOT_READY || window.SHOT_ERR, null, { timeout: 150000 });
const list = await p.evaluate(async (n) => {
  const { districtOf } = await import("./game/world.js?v=dev"), { at } = await import("./game/city/roads.js?v=dev"), a = SHOT.api, E = a.world.roads.edges, by = {};
  for (const e of E) { if (e.w < 7 || e.L < 30) continue; const q = at(e.pl, e.L / 2), k = e.w / 2 + 1.6; (by[districtOf(q.x, q.z)] ||= []).push({ x: q.x + q.nx * k, z: q.z + q.nz * k, yaw: Math.atan2(q.tx, q.tz) }); }
  return Object.entries(by).flatMap(([d, l]) => Array.from({ length: Math.min(n, l.length) }, (_, k) => ({ d: d + k, ...l[Math.floor((k + .5) * l.length / n)] })));
}, +flag("n", 2));
for (const v of list) { if (flag("only") && !flag("only").split(",").some((o) => v.d.startsWith(o))) continue;
  const u = await p.evaluate(({ v, time, weather }) => { SHOT.place({ x: v.x, z: v.z, yaw: v.yaw, time, weather }); SHOT.step(10); const y = SHOT.api.world.heightAt(v.x, v.z), s = Math.sin(v.yaw), c = Math.cos(v.yaw); return SHOT.still({ pos: [v.x - s * 2, y + 1.75, v.z - c * 2], at: [v.x + s * 10, y + 2.1, v.z + c * 10], fov: 62 }); }, { v, time: +flag("time", 870), weather: flag("weather", "sunny") });
  fs.writeFileSync(path.join(out, v.d + ".png"), Buffer.from(u.split(",")[1], "base64")); console.log(v.d, v.x | 0, v.z | 0, v.yaw.toFixed(2)); }
await b.close(); srv.close();
