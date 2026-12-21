#!/usr/bin/env node
/* Render a Director Mode project to video, headless, from the command line.

   node titles/vela-keys/tools/director-render.mjs chromebook-trailer
   node titles/vela-keys/tools/director-render.mjs chromebook-trailer --res 1080x1920 --fps 30 --ss 1.5 --out _director/chromebook-trailer
   node titles/vela-keys/tools/director-render.mjs my-shot --preview          (quick 360p check of framing and timing)

   Projects live in titles/vela-keys/lowtide/director/projects/<name>.js. Frames are drawn by the real game
   in headless Chromium, one simulation step at a time, so slow machines still produce perfectly smooth
   footage. Output: frames/<camera>/%05d.png, dialogue.wav, sfx.wav, music.wav, <name>.mp4 (and one mp4 per
   extra camera). A render that stops part way picks up where it left off when run again (the simulation is
   replayed from the start, only the missing frames are drawn). Needs ffmpeg on PATH. Chromium comes from
   CHROME=/path/to/chrome, or puppeteer-core + @sparticuz/chromium installed on first run into
   ~/.cache/vela-director (DIRECTOR_DEPS to change). Run from anywhere; it serves the repository itself. */
import { createRequire } from "node:module";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import os from "node:os";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../..");
const argv = process.argv.slice(2);
const flag = (k, d) => { const i = argv.indexOf("--" + k); return i < 0 ? d : argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : true; };
const VALUED = new Set(["--out", "--fps", "--res", "--ss", "--seed", "--range"]);
const project = argv.find((a, i) => !a.startsWith("--") && !VALUED.has(argv[i - 1])) || "chromebook-trailer";
const preview = !!flag("preview", false);
const out = path.resolve(flag("out", path.join(root, "_director", project + (preview ? "-preview" : ""))));
const fpsArg = flag("fps", null), resArg = flag("res", preview ? "360x640" : null), ss = +flag("ss", preview ? 1 : 0) || null;
const seed = flag("seed", null), keepFrames = !flag("no-frames", false), noDraw = !!flag("no-draw", false), rangeArg = flag("range", null);
const range = noDraw ? [1e9, -1] : rangeArg ? rangeArg.split("-").map(Number) : null;   // seconds of film to draw
fs.mkdirSync(out, { recursive: true });

function deps() {
  const dir = process.env.DIRECTOR_DEPS || path.join(os.homedir(), ".cache", "vela-director");
  const req = createRequire(path.join(dir, "index.js"));
  try { return { puppeteer: req("puppeteer-core"), chromium: req("@sparticuz/chromium") }; } catch (e) { /* not yet */ }
  console.log("Installing puppeteer-core and @sparticuz/chromium into", dir);
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(path.join(dir, "package.json"))) fs.writeFileSync(path.join(dir, "package.json"), '{"name":"vela-director-deps","private":true}');
  execFileSync("npm", ["i", "--no-audit", "--no-fund", "puppeteer-core", "@sparticuz/chromium"], { cwd: dir, stdio: "inherit" });
  return { puppeteer: req("puppeteer-core"), chromium: req("@sparticuz/chromium") };
}
// a static server over the repository (the game loads its modules, models and textures from it)
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".mp3": "audio/mpeg", ".mp4": "video/mp4", ".bin": "application/octet-stream", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".glb": "model/gltf-binary", ".wasm": "application/wasm", ".flac": "audio/flac" };
function serve() {
  return new Promise((ok) => {
    const s = http.createServer((q, r) => {
      const p = decodeURIComponent(new URL(q.url, "http://x").pathname); let f = path.join(root, p);
      if (!f.startsWith(root)) { r.writeHead(403); return r.end(); }
      try { if (fs.statSync(f).isDirectory()) f = path.join(f, "index.html"); const b = fs.readFileSync(f); r.writeHead(200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream", "cache-control": "no-store" }); r.end(b); }
      catch (e) { r.writeHead(404); r.end(); }
    });
    s.listen(0, "127.0.0.1", () => ok(s));
  });
}
const ff = (args, o = {}) => { const r = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], Object.assign({ stdio: "inherit" }, o)); if (r.status !== 0) throw new Error("ffmpeg failed: " + args.join(" ")); };
const done = (cam) => { const d = path.join(out, "frames", cam); return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith(".png")).length : 0; };

const server = await serve();
const port = server.address().port;
let { puppeteer, chromium } = deps(); puppeteer = puppeteer.default || puppeteer; chromium = chromium.default || chromium;
const exe = process.env.CHROME || await chromium.executablePath();
const browser = await puppeteer.launch({ executablePath: exe, headless: true, protocolTimeout: 0,
  args: [...chromium.args.filter((a) => !/single-process|use-gl|angle/.test(a)), "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"] });
const page = await browser.newPage();
await page.setViewport({ width: 640, height: 360 });
page.on("console", (m) => { const t = m.text(); if (!/GL Driver|GPU stall|meSpeak: Not in browser|DevTools/.test(t)) console.log("[page]", t.slice(0, 400)); });
page.on("pageerror", (e) => console.log("[page error]", e.message));

let meta = null, pipes = {}, t0 = Date.now(), from = 0, endInfo = null;
const opts = {};
if (resArg) opts.resolution = resArg.split("x").map(Number);
if (fpsArg) opts.fps = +fpsArg;
if (ss) opts.supersample = ss;
if (seed) opts.seed = +seed;
if (flag("trace", false)) opts.trace = true;
await page.exposeFunction("__dh_begin", (m) => {
  meta = m; from = Math.min(...m.cameras.map(done));
  console.log(`${m.name}: ${m.frames} frames at ${m.width}x${m.height}, ${m.fps} fps, cameras ${m.cameras.join(", ")}${from ? `, resuming at frame ${from}` : ""}`);
  for (const cam of m.cameras) {
    const dir = path.join(out, "frames", cam); fs.mkdirSync(dir, { recursive: true });
    const p = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${m.width}x${m.height}`, "-r", String(m.fps), "-i", "-", "-vf", "vflip", "-start_number", String(from), path.join(dir, "%05d.png")], { stdio: ["pipe", "inherit", "inherit"] });
    pipes[cam] = p;
  }
  return from;
});
await page.exposeFunction("__dh_frame", async (cam, i, b64) => {
  const p = pipes[cam]; const buf = Buffer.from(b64, "base64");
  if (!p.stdin.write(buf)) await new Promise((r) => p.stdin.once("drain", r));
  if (cam === "main" && (i % 10 === 0 || i === meta.frames - 1)) { const el = (Date.now() - t0) / 1000, n = i - from + 1, eta = (meta.frames - i - 1) * el / Math.max(1, n); console.log(`frame ${i + 1}/${meta.frames}  ${(el / Math.max(1, n)).toFixed(2)} s/frame  eta ${Math.round(eta / 60)} min`); }
});
await page.exposeFunction("__dh_stem", (name, b64) => { fs.writeFileSync(path.join(out, name === "sfx-log" ? "sfx-log.json" : name + ".wav"), Buffer.from(b64, "base64")); });
await page.exposeFunction("__dh_end", (info) => { endInfo = info; fs.writeFileSync(path.join(out, "edit.json"), JSON.stringify(info, null, 1)); });
await page.evaluateOnNewDocument((opts) => {
  window.__directorHost = { opts: opts.film, range: opts.range, from: 0,
    begin: async (m) => { window.__directorHost.from = await window.__dh_begin(m); return window.__directorHost.from; },
    frame: (c, i, b) => window.__dh_frame(c, i, b), stem: (n, b) => window.__dh_stem(n, b), end: (i) => window.__dh_end(i) };
}, { film: opts, range });
await page.goto(`http://127.0.0.1:${port}/titles/vela-keys/lowtide/director/?project=${encodeURIComponent(project)}&headless=1`, { waitUntil: "load" });
await page.waitForFunction("window.__directorDone || window.__directorFailed", { timeout: 0, polling: 2000 });
const failed = await page.evaluate(() => window.__directorFailed || null);
if (failed) { console.error("Render failed:", failed); process.exit(1); }
for (const p of Object.values(pipes)) { p.stdin.end(); await new Promise((r) => p.on("close", r)); }
if (noDraw) { await browser.close(); server.close(); console.log("Simulated only (--no-draw)"); process.exit(0); }

// effects: replay what the game's sound engine was asked for, offline, through the game's own audio code
if (fs.existsSync(path.join(out, "sfx-log.json"))) {
  console.log("Rendering the effects stem");
  await page.goto(`http://127.0.0.1:${port}/titles/vela-keys/lowtide/director/sound.html`, { waitUntil: "load" });
  const log = JSON.parse(fs.readFileSync(path.join(out, "sfx-log.json"), "utf8"));
  const b64 = await page.evaluate(async (log, dur) => window.renderEffects(log, dur), log, meta.duration);
  if (b64) fs.writeFileSync(path.join(out, "sfx.wav"), Buffer.from(b64, "base64"));
}
await browser.close(); server.close();

// music: the project's track, ducked under the dialogue, faded at the end
const dur = meta.duration.toFixed(3), mus = endInfo && endInfo.music;
const inputs = [], mix = [];
const dlg = path.join(out, "dialogue.wav"), sfx = path.join(out, "sfx.wav");
if (mus) {
  const src = path.resolve(root, "titles/vela-keys/lowtide", mus.file);
  const start = mus.at || 0, offset = mus.offset || 0, fadeOut = mus.fadeOut ?? 2;
  ff(["-ss", String(offset), "-i", src, "-t", String(meta.duration - start), "-af", `volume=${mus.gain ?? 0.8},afade=t=in:d=${mus.fadeIn ?? 0.4},afade=t=out:st=${Math.max(0, meta.duration - start - fadeOut)}:d=${fadeOut},adelay=${Math.round(start * 1000)}|${Math.round(start * 1000)},apad`, "-t", dur, "-ar", "48000", "-ac", "2", path.join(out, "music.wav")]);
}
const has = (f) => fs.existsSync(f);
let fc = "", idx = 0;
const add = (f) => { inputs.push("-i", f); return idx++; };
const iD = has(dlg) ? add(dlg) : -1, iS = has(sfx) ? add(sfx) : -1, iM = has(path.join(out, "music.wav")) ? add(path.join(out, "music.wav")) : -1;
if (iD >= 0 && mus && mus.dialogueGain) { fc += `[${iD}:a]volume=${mus.dialogueGain},alimiter=limit=0.9[dl];`; }
const dIn = iD >= 0 && mus && mus.dialogueGain ? "[dl]" : `[${iD}:a]`;
if (iM >= 0 && iD >= 0) { fc += `${dIn}asplit=2[d1][dk];[${iM}:a][dk]sidechaincompress=threshold=0.02:ratio=${mus.duckRatio || 6}:attack=15:release=400[m];`; mix.push("[d1]", "[m]"); }
else { if (iD >= 0) mix.push(dIn); if (iM >= 0) mix.push(`[${iM}:a]`); }
if (iS >= 0) { fc += `[${iS}:a]volume=${(endInfo && endInfo.sfxGain) || 0.7}[s];`; mix.push("[s]"); }
if (mix.length) {
  fc += `${mix.join("")}amix=inputs=${mix.length}:normalize=0,alimiter=limit=0.93,apad[a]`;
  ff([...inputs, "-filter_complex", fc, "-map", "[a]", "-t", dur, "-ar", "48000", "-ac", "2", path.join(out, "mix.wav")]);
}
for (const cam of meta.cameras) {
  const name = cam === "main" ? meta.name : `${meta.name}-${cam}`;
  const args = ["-framerate", String(meta.fps), "-i", path.join(out, "frames", cam, "%05d.png")];
  if (has(path.join(out, "mix.wav"))) args.push("-i", path.join(out, "mix.wav"));
  args.push("-c:v", "libx264", "-preset", preview ? "veryfast" : "slow", "-crf", preview ? "26" : "16", "-pix_fmt", "yuv420p", "-movflags", "+faststart");
  if (has(path.join(out, "mix.wav"))) args.push("-c:a", "aac", "-b:a", "256k", "-shortest");
  args.push(path.join(out, name + ".mp4"));
  ff(args);
  console.log("Wrote", path.join(out, name + ".mp4"));
}
if (!keepFrames) fs.rmSync(path.join(out, "frames"), { recursive: true, force: true });
console.log(`Done in ${Math.round((Date.now() - t0) / 60000)} min`);
