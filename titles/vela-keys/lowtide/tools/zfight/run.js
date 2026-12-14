/* Runs the z-fight scanner headless and writes a JSON report.
   node lowtide/tools/zfight/run.js [ext|int|cars|all] [out.json] [jsonOpts]
   No server needed: files are served from disk through Playwright request routing. */
const path = require("path"), fs = require("fs");
const { chromium } = require("playwright");
const ROOT = path.resolve(__dirname, "../.."), HOST = "http://zf.local/";
const TYPES = { ".js": "text/javascript", ".html": "text/html", ".json": "application/json", ".bin": "application/octet-stream", ".png": "image/png", ".jpg": "image/jpeg", ".glb": "model/gltf-binary", ".svg": "image/svg+xml", ".css": "text/css", ".mp3": "audio/mpeg", ".webp": "image/webp" };
const mode = process.argv[2] || "all", out = process.argv[3] || "zfight-report.json", opts = JSON.parse(process.argv[4] || "{}");

(async () => {
  const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const page = await browser.newPage({ viewport: { width: 400, height: 225 } });
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.log("[page]", m.text().slice(0, 300)); });
  page.on("pageerror", (e) => console.log("[pageerror]", e.message));
  await page.route(HOST + "**", (route) => {
    const u = new URL(route.request().url()), f = path.join(ROOT, decodeURIComponent(u.pathname));
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return route.fulfill({ status: 404, body: "" });
    route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { "content-type": TYPES[path.extname(f)] || "application/octet-stream" } });
  });
  const t0 = Date.now();
  await page.goto(HOST + "tools/zfight/index.html");
  await page.waitForFunction(() => window.ZF && (window.ZF.ready || window.ZF.error), null, { timeout: 600000 });
  const err = await page.evaluate(() => window.ZF.error); if (err) { console.error(err); process.exit(1); }
  console.log("world built", ((Date.now() - t0) / 1000).toFixed(1) + "s");
  const res = {};
  if (mode === "ext" || mode === "all") { res.exterior = await page.evaluate((o) => window.ZF.exterior(o), opts.ext || {}); console.log("exterior", res.exterior.views, "views", res.exterior.tris, "tris", res.exterior.found.length, "pairs", ((Date.now() - t0) / 1000).toFixed(1) + "s"); }
  if (mode === "int" || mode === "all") { res.interiors = await page.evaluate((o) => window.ZF.interiors(o), opts.int || {}); console.log("interiors", res.interiors.views, "views", res.interiors.found.length, "pairs", res.interiors.errors, ((Date.now() - t0) / 1000).toFixed(1) + "s"); }
  if (mode === "cars" || mode === "all") { res.cars = await page.evaluate(() => window.ZF.cars()); console.log("cars", res.cars.views, "views", res.cars.found.length, "pairs", ((Date.now() - t0) / 1000).toFixed(1) + "s"); }
  fs.writeFileSync(out, JSON.stringify(res, null, 1));
  await browser.close();
})();
