/* Walks into interiors at their real in-game size, measures and photographs them.
     node lowtide/tools/interiors/run.js list
     node lowtide/tools/interiors/run.js <what> [--shots dir] [--json out.json] [--views '[[x,y,z,tx,ty,tz],...]']
     add --jobs 4 to split a big run over 4 browsers (timings get noisy: leave it off when measuring entry ms)
   <what>: comma list of room numbers (4,31), kinds (bank,store) and kind:N for the first N of a kind; or all.
   Prints one line per room: size, tris, draw meshes, sign textures, entry ms (warm), then what's wrong with it.
   Colour: magenta in a picture is a hole in the room. Exit code 1 if any room throws. */
const path = require("path"), fs = require("fs");
const { chromium } = require("playwright");
const ROOT = path.resolve(__dirname, "../.."), HOST = "http://ia.local/";
const TYPES = { ".js": "text/javascript", ".html": "text/html", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".css": "text/css", ".svg": "image/svg+xml" };
const what = process.argv[2] || "list", arg = (n) => { const i = process.argv.indexOf("--" + n); return i > 0 ? process.argv[i + 1] : null; };
const shots = arg("shots"), json = arg("json"), views = arg("views") ? JSON.parse(arg("views")) : null;

const jobs = +(arg("jobs") || 1);
(async () => {
  const part = async (j) => {
  const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on("pageerror", (e) => console.log("[pageerror]", e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/404/.test(m.text())) console.log("[page]", m.text().slice(0, 300)); });
  await page.route(HOST + "**", (route) => {
    const f = path.join(ROOT, decodeURIComponent(new URL(route.request().url()).pathname));
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return route.fulfill({ status: 404, body: "" });
    route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { "content-type": TYPES[path.extname(f)] || "application/octet-stream" } });
  });
  await page.goto(HOST + "tools/interiors/index.html");
  await page.waitForFunction(() => window.IA && (IA.ready || IA.error), null, { timeout: 600000 });
  const err = await page.evaluate(() => IA.error); if (err) { console.error(err); throw new Error(err); }
  const list = await page.evaluate(() => IA.list());
  if (what === "list") { for (const r of list) console.log(`#${r.i} ${r.kind} ${r.w}x${r.d} ${r.name}`); await browser.close(); return []; }
  const pick = new Set();
  for (const p of what.split(",")) {
    if (p === "all") list.forEach((r) => pick.add(r.i));
    else if (/^\d+$/.test(p)) pick.add(+p);
    else { const [k, n] = p.split(":"); list.filter((r) => r.kind === k).slice(0, n ? +n : 1e9).forEach((r) => pick.add(r.i)); }
  }
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const all = [];
  for (const i of [...pick].filter((_, n) => n % jobs === j)) {
    const r = await page.evaluate(([i, o]) => IA.room(i, o), [i, { views, shots: !!shots }]), m = r.m || r; all.push(m);
    m.line = (`#${m.i} ${m.kind} ${m.name || ""} ${m.w}x${m.d} tris ${m.tris} meshes ${m.meshes} boards ${m.boards} enter ${m.enterMs2}ms oob ${m.oob} reach ${m.floorReachable}` + (m.issues.length ? "\n    " + m.issues.join("\n    ") : ""));
    if (jobs === 1) console.log(m.line);
    if (r.jpg) fs.writeFileSync(path.join(shots, `${String(i).padStart(3, "0")}_${m.kind}.jpg`), Buffer.from(r.jpg.split(",")[1], "base64"));
  }
  await browser.close(); return all;
  };
  const all = (await Promise.all(Array.from({ length: what === "list" ? 1 : jobs }, (_, j) => part(j)))).flat().sort((a, b) => a.i - b.i);
  if (what === "list") return;
  if (jobs > 1) for (const m of all) console.log(m.line);
  const n = {}; for (const m of all) for (const s of m.issues) { const k = m.kind + ": " + s.replace(/ @.*/, "").slice(0, 60); n[k] = (n[k] || 0) + 1; }
  console.log(`\n${all.length} rooms, ${all.filter((m) => m.issues.length).length} with issues`); for (const [k, v] of Object.entries(n).sort((a, b) => b[1] - a[1])) console.log(`  ${v}  ${k}`);
  if (json) fs.writeFileSync(json, JSON.stringify(all, (k, v) => (k === "line" ? undefined : v), 1));
  process.exit(all.some((m) => m.issues.some((s) => s.startsWith("THROWS"))) ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
