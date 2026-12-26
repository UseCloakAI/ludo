/* Pictures of one motion clip on someone from the street, turned to face the camera.
   node lowtide/tools/shots/pose.mjs <out dir> --clips talk,folded [--at 0.1,0.5] [--quality low] [--who 0] [--angle 0.5] */
import { createRequire } from "node:module"; import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright"), argv = process.argv.slice(2), flag = (k, d) => { const i = argv.indexOf("--" + k); return i < 0 ? d : argv[i + 1]; };
const out = argv[0]; if (!out || out.startsWith("--")) { console.log("say where the pictures go"); process.exit(1); } fs.mkdirSync(out, { recursive: true });
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."), T = { ".js": "text/javascript", ".html": "text/html", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".css": "text/css", ".wasm": "application/wasm" };
const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(new URL(q.url, "http://x").pathname)); fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { "content-type": T[path.extname(f)] || "application/octet-stream" }); r.end(b); }); });
await new Promise((r) => srv.listen(0, "127.0.0.1", r)); const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] }), p = await b.newPage({ viewport: { width: 300, height: 400 } });
p.on("pageerror", (e) => console.log("page error:", e.message)); await p.goto(`http://127.0.0.1:${srv.address().port}/tools/shots/index.html?quality=${flag("quality", "low")}`); await p.waitForFunction(() => window.SHOT_READY || window.SHOT_ERR, null, { timeout: 90000 });
const pics = await p.evaluate(([clips, at, who, ang]) => {
  if (window.SHOT_ERR) throw new Error(window.SHOT_ERR); SHOT.place({ x: 0, z: 60, time: 800 }); SHOT.step(10); const o = [], l = SHOT.api.peds.peds.filter((q) => q.h.group.visible && q.h.moves && !q.extra && !q.st), pd = l[who % l.length], g = pd.h.group, G = pd.h.moves.graph;
  for (const c of clips) for (const u of at) { if (!G.clips.has(c)) { console.log("no clip", c); continue; } G.play(c, { at: u, hold: true, rate: 1e-6 }); for (let i = 0; i < 40; i++) G.update(1 / 30, 0); pd.h.moves.body.write(G.out, true); g.updateMatrixWorld(true);
    const q = g.position, a = g.rotation.y + ang; o.push([`${c}-${u}`, SHOT.still({ pos: [q.x + Math.sin(a) * 3.1, q.y + 1.25, q.z + Math.cos(a) * 3.1], at: [q.x, q.y + 0.92, q.z], fov: 38 })]); }
  return o; }, [flag("clips", "talk").split(","), flag("at", "0.1,0.5").split(",").map(Number), +flag("who", 0), +flag("angle", 0.5)]);
for (const [n, d] of pics) fs.writeFileSync(path.join(out, n + ".png"), Buffer.from(d.split(",")[1], "base64")); await b.close(); srv.close(); console.log(pics.length, "pictures");
