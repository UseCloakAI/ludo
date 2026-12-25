/* Matched stills of the real game, headless.
   node lowtide/tools/shots/run.mjs <out dir> [--quality ultra|high|low|verylow] [--size 1280x720] [--only a,b] [--list views.json] [--cost]
   Views live in views.json: { name: { x, z, yaw, pitch, time, weather, cam: { pos, at, fov }, steps } } */
import { createRequire } from "node:module";
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url"; import http from "node:http";
const { chromium } = createRequire(import.meta.url)("playwright");
const here = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(here, "../..");
const argv = process.argv.slice(2), flag = (k, d) => { const i = argv.indexOf("--" + k); return i < 0 ? d : argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : true; };
const out = path.resolve(argv[0] || "shots"), [w, h] = String(flag("size", "1280x720")).split("x").map(Number);
const views = JSON.parse(fs.readFileSync(flag("list", path.join(here, "views.json")))), only = flag("only", null)?.split(",");
export const TYPES = { ".js": "text/javascript", ".mjs": "text/javascript", ".html": "text/html", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".css": "text/css", ".wasm": "application/wasm", ".glb": "model/gltf-binary", ".mp3": "audio/mpeg", ".mp4": "video/mp4", ".woff2": "font/woff2" };
export const serve = (root = ROOT) => new Promise((ok) => { const s = http.createServer((q, r) => { let f = path.join(root, decodeURIComponent(new URL(q.url, "http://x").pathname)); if (f.endsWith("/")) f += "index.html";
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" }); r.end(b); } }); }).listen(0, "127.0.0.1", () => ok(s)); });
fs.mkdirSync(out, { recursive: true });
const srv = await serve(flag("root", ROOT)), base = `http://127.0.0.1:${srv.address().port}/`;
const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const p = await b.newPage({ viewport: { width: w, height: h } }); let errors = 0; const said = new Set(), say = (t) => { const k = t.slice(0, 160); if (!said.has(k)) { said.add(k); console.log(t.slice(0, 1100)); } };
p.on("console", (m) => { if (m.type() === "error" || (m.type() === "warning" && !/GPU stall|swiftshader/i.test(m.text()))) { errors++; say("[" + m.type() + "] " + m.text().replace(/[ \t]*\n\s*\n/g, "\n")); } });
p.on("pageerror", (e) => { errors++; console.log("[pageerror]", (e.stack || e.message || String(e)).slice(0, 700)); if (e.name === "SyntaxError") process.exit(1); });
const t0 = Date.now();
if (flag("without", null)) await p.route(new RegExp(flag("without")), (r) => r.fulfill({ status: 404 }));   // --without assets/surfaces: what a Chromebook without High's pack sees
await p.goto(base + `tools/shots/index.html?quality=${flag("quality", "ultra")}${flag("params", "") ? "&" + flag("params", "") : ""}`);
await p.waitForFunction(() => window.SHOT_READY || window.SHOT_ERR, null, { timeout: 900000, polling: 500 });
const err = await p.evaluate(() => window.SHOT_ERR); if (err) { console.log(err); process.exit(1); }
console.log("booted", ((Date.now() - t0) / 1000).toFixed(1) + "s");
for (const [name, v] of Object.entries(views)) {
  if (only && !only.includes(name)) continue;
  const t1 = Date.now(), r = await p.evaluate(({ v, cost }) => { const S = window.SHOT; S.place(v); S.step(v.steps ?? 12); if (v.eval) (0, eval)(v.eval); const url = S.still(v.cam); return { url, cost: cost ? S.cost() : S.api.info() }; }, { v, cost: !!flag("cost", false) });
  fs.writeFileSync(path.join(out, name + ".png"), Buffer.from(r.url.split(",")[1], "base64"));
  const c = r.cost; console.log(name, ((Date.now() - t1) / 1000).toFixed(1) + "s", JSON.stringify({ ms: c.ms && +c.ms.toFixed(1), calls: c.calls, tris: c.tris, sunCalls: c.sunCalls, sunTris: c.sunTris }));
}
console.log("console errors/warnings:", errors);
await b.close(); srv.close();
