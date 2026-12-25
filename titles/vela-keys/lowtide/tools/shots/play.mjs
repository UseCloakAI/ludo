/* Plays the shipped page the way a player does: title, Story Mode, then walk, sprint, jump, look, shoot, drive.
   node lowtide/tools/shots/play.mjs <out dir> [--part foot|drive|fight] [--quality high] [--size 640x360] [--at x,z,yaw]
   Real keys and a real mouse. Fails (exit 1) on any console error or if the player did not move, turn or drive. */
import { createRequire } from "node:module";
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url"; import http from "node:http";
const { chromium } = createRequire(import.meta.url)("playwright");
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."), argv = process.argv.slice(2);
const flag = (k, d) => { const i = argv.indexOf("--" + k); return i < 0 ? d : argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : true; };
const out = path.resolve(argv[0] || "play"), [w, h] = String(flag("size", "640x360")).split("x").map(Number), quality = flag("quality", "high"), part = flag("part", "all"), on = (k) => part === "all" || part === k;
const T = { ".js": "text/javascript", ".html": "text/html", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".css": "text/css", ".wasm": "application/wasm", ".mp3": "audio/mpeg", ".mp4": "video/mp4", ".flac": "audio/flac", ".woff2": "font/woff2" };
const srv = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(new URL(q.url, "http://x").pathname)); if (f.endsWith("/")) f += "index.html"; fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { "content-type": T[path.extname(f)] || "application/octet-stream" }); r.end(b); }); });
await new Promise((r) => srv.listen(0, "127.0.0.1", r)); fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"] });
const p = await b.newPage({ viewport: { width: w, height: h } }), errors = [], fails = [];
p.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 400)); }); p.on("pageerror", (e) => errors.push("page: " + (e.stack || e.message).slice(0, 500)));
await p.addInitScript(([q]) => { if (!localStorage.getItem("lowtide_settings")) { localStorage.setItem("lowtide_settings", JSON.stringify({ quality: q, fps: false })); } }, [quality]);
await p.goto(`http://127.0.0.1:${srv.address().port}/index.html?scene=menu`);
await p.evaluate(async () => { const m = await import("./game/human.js?v=dev"); localStorage.setItem("lowtide_character", JSON.stringify(m.HOLLIS || m.EXAMPLE_BLONDE_MALE)); });
const shot = async (n) => { await p.screenshot({ path: path.join(out, n + ".jpg"), type: "jpeg", quality: 82, timeout: 9000 }).catch(() => console.log("(no picture of " + n + ")")); };
const st = () => p.evaluate(() => { const a = window.__lowtide; return { x: a.player.pos.x, y: a.player.pos.y, z: a.player.pos.z, yaw: a.rig.yaw, driving: !!a.vehicles.driving, speed: a.vehicles.car ? a.vehicles.car.speed : a.player.speed, ammo: a.arsenal.weapon ? a.arsenal.mag?.[a.arsenal.weapon] : null, frames: a.info().frame, work: a.work() }; });
const need = (ok, what) => { console.log(ok ? "pass" : "FAIL", what); if (!ok) fails.push(what); };
await p.waitForTimeout(800); await shot("00-menu");
await p.locator("text=/Story Mode/i").first().click().catch(async () => { await p.keyboard.press("Enter"); });
const t0 = Date.now();
await p.waitForFunction(() => window.__lowtide && document.querySelector("#game.on") , null, { timeout: 180000, polling: 300 }); console.log("in game after", ((Date.now() - t0) / 1000).toFixed(1) + "s");
await p.waitForTimeout(1200); await p.mouse.click(w / 2, h / 2); await p.waitForTimeout(700);
// headless Chromium reports no movement while the pointer is locked, and a synthetic right button hangs it: send the DOM events themselves
const look = (dx, dy, n = 6) => p.evaluate(async ([dx, dy, n]) => { for (let i = 0; i < n; i++) { dispatchEvent(new MouseEvent("mousemove", { movementX: dx / n, movementY: dy / n, bubbles: true })); await new Promise((r) => requestAnimationFrame(r)); } }, [dx, dy, n]);
const button = (type, b) => p.evaluate(([type, b]) => document.querySelector("#gl canvas").dispatchEvent(new MouseEvent(type, { button: b, bubbles: true, cancelable: true })), [type, b]);
const stop = setTimeout(() => { console.log("FAIL ran out of time"); process.exit(1); }, 100000);
const hold = async (k, ms) => { await p.keyboard.down(k); await p.waitForTimeout(ms); await p.keyboard.up(k); };
if (flag("at")) { const [x, z, yaw] = String(flag("at")).split(",").map(Number); await p.evaluate(([x, z, yaw]) => { const a = window.__lowtide; a.player.pos.set(x, a.world.heightAt(x, z), z); a.player.yaw = yaw; a.rig.yaw = yaw + Math.PI; }, [x, z, yaw]); await p.waitForTimeout(600); }
await shot("01-start"); need(await p.evaluate(() => window.__lowtide.input.locked), "pointer captured by a click");
let a = await st(), c;
if (on("foot")) {
await p.keyboard.down("KeyW"); for (let i = 0; i < 60; i++) { c = await st(); if (Math.hypot(c.x - a.x, c.z - a.z) > 1.5) break; await p.waitForTimeout(400); } await p.keyboard.up("KeyW"); await shot("02-walk"); need(Math.hypot(c.x - a.x, c.z - a.z) > 1, "W moves the player");
a = c; await look(260, 0); await p.waitForTimeout(500); c = await st(); need(Math.abs(c.yaw - a.yaw) > 0.1, "mouse turns the camera"); await shot("03-look");
await p.keyboard.down("ShiftLeft"); await p.keyboard.down("KeyW"); await p.waitForTimeout(2000); await shot("04-sprint"); await p.keyboard.up("KeyW"); await p.keyboard.up("ShiftLeft");
const y0 = (await st()).y; await p.keyboard.press("Space"); let top = y0; for (let i = 0; i < 40 && top <= y0 + 0.2; i++) { await p.waitForTimeout(70); top = Math.max(top, (await st()).y); } need(top > y0 + 0.2, "Space jumps");
}
// into the nearest parked car
if (on("drive")) {
const car = await p.evaluate(() => { const a = window.__lowtide, c = a.vehicles.all().filter((c) => !c.hidden && c.m && !c.driver).sort((p, q) => Math.hypot(p.x - a.player.pos.x, p.z - a.player.pos.z) - Math.hypot(q.x - a.player.pos.x, q.z - a.player.pos.z))[0]; if (!c) return null; const s = c.a + Math.PI / 2, x = c.x + Math.sin(s) * 1.7, z = c.z + Math.cos(s) * 1.7; a.player.pos.set(x, a.world.heightAt(x, z), z); return [c.x, c.z]; });
if (car) { await p.keyboard.press("Digit1"); await p.waitForTimeout(500); await p.keyboard.press("KeyE"); for (let i = 0; i < 60 && !(await p.evaluate(() => !!window.__lowtide.vehicles.car && !!window.__lowtide.vehicles.driving)); i++) await p.waitForTimeout(400); need((await st()).driving, "E gets into a car"); await shot("07-car");
  a = await st(); const c0 = await p.evaluate(() => { const c = window.__lowtide.vehicles.car; return c && [c.x, c.z]; }); await p.keyboard.down("KeyW");
  const far = () => p.evaluate((c0) => { const c = window.__lowtide.vehicles.car; return c ? Math.hypot(c.x - c0[0], c.z - c0[1]) : 0; }, c0);
  for (let i = 0; i < 40 && await far() < 12; i++) await p.waitForTimeout(400);   // a software renderer runs the game in slow motion: wait for distance, not time
  await p.keyboard.up("KeyW"); await shot("08-drive"); await p.keyboard.down("KeyW"); await hold("KeyA", 900); await p.keyboard.up("KeyW"); await shot("09-turn");
  const c1 = await p.evaluate(() => { const c = window.__lowtide.vehicles.car; return c && [c.x, c.z]; }); need(c0 && c1 && Math.hypot(c1[0] - c0[0], c1[1] - c0[1]) > 3, "W drives the car"); }
}
if (on("fight")) {
await p.keyboard.press("Digit2"); await p.waitForTimeout(700); await button("mousedown", 2); await p.waitForTimeout(600); await shot("10-aim"); await button("mousedown", 0); await p.waitForTimeout(120); await shot("11-fire"); await button("mouseup", 0); await button("mouseup", 2);
}
await p.keyboard.press("Escape"); await p.waitForTimeout(900); await shot("12-pause");
const f = await st(); console.log("main-thread work per frame", f.work.toFixed(2), "ms;", f.frames, "frames");
if (errors.length) { console.log("console errors:", errors.length); for (const e of [...new Set(errors)].slice(0, 12)) console.log("  ", e); } else console.log("no console errors");
await b.close(); srv.close(); process.exit(fails.length || errors.length ? 1 : 0);
