#!/usr/bin/env node
/* Shoot the loading screen's slides in the real game, on High: node tools/loading/render.js [--draft] [slide ...]
   Writes three PNG layers a slide to tools/loading/out/ (bg, mid, fg), then pack.py turns them into lowtide/media/loading/.
   --store: Ludo's store pictures instead, straight from the game with no ink (store.py puts them in games/vela-keys/).
   Needs Playwright. The slides and who wears what are in slides.json; the posing and the ink are in stage.js. */
const fs = require("fs"), path = require("path"), http = require("http"), { chromium } = require("playwright");
const ROOT = path.join(__dirname, "../../lowtide"), OUT = path.join(__dirname, "out"), argv = process.argv.slice(2), only = argv.filter((a) => a[0] !== "-");
const store = argv.includes("--store"), set = JSON.parse(fs.readFileSync(path.join(__dirname, "slides.json"))), { looks } = set, slides = store ? set.store : set.slides, [W, H] = argv.includes("--draft") ? [960, 540] : store ? [1920, 1080] : [2560, 1440];
(async () => {
  const { TYPES } = await import(path.join(ROOT, "tools/shots/types.mjs")); fs.mkdirSync(OUT, { recursive: true });
  const srv = http.createServer((q, r) => { const u = decodeURIComponent(new URL(q.url, "http://x").pathname), f = u === "/_stage.js" ? path.join(__dirname, "stage.js") : path.join(ROOT, u); fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" }); r.end(b); }); });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] }), p = await b.newPage({ viewport: { width: W, height: H } }); p.setDefaultTimeout(1800000);
  p.on("pageerror", (e) => console.error("page:", e.message)); p.on("console", (m) => { if (m.type() === "error" || /picture/.test(m.text())) console.error("page:", m.text().slice(0, 400)); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/tools/shots/index.html?quality=high`); await p.waitForFunction(() => window.SHOT_READY || window.SHOT_ERR);
  await p.evaluate(() => import("/_stage.js"));
  for (const s of slides) {
    if (only.length && !only.includes(s.id)) continue;
    const r = await p.evaluate((s) => shoot(s), { ...s, looks, raw: store }); if (store) { fs.writeFileSync(path.join(OUT, `store-${s.id}.png`), Buffer.from(r.raw.split(",")[1], "base64")); console.log("store", s.id); continue; }
    for (const k of ["bg", "mid", "fg"]) fs.writeFileSync(path.join(OUT, `${s.id}-${k}.png`), Buffer.from(r[k].split(",")[1], "base64")); console.log(s.id);
  }
  await b.close(); srv.close();
})();
