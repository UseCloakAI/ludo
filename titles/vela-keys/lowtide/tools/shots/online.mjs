/* Two copies of the game in one room: High and Low by default, playing the real game/online.js. Only the server is a stand-in (Ludo Live's
   calls, relayed here), so this proves the clients agree, not that Cloak Brain is up.
     node lowtide/tools/shots/online.mjs <out dir> [--a high] [--b low] */
import { createRequire } from "node:module"; import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright"), ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."), out = path.resolve(process.argv[2] || "online");
const flag = (k, d) => { const i = process.argv.indexOf("--" + k); return i < 0 ? d : process.argv[i + 1]; }; fs.mkdirSync(out, { recursive: true });
const T = { ".js": "text/javascript", ".html": "text/html", ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm" };
const LIVE = `const H = {}, fire = (n, ...a) => (H[n] || []).forEach((f) => f(...a)), peers = new Map(), me = { id: window.ME, name: window.ME };
let room = null; window.LIVE_SENT = [];
window.LIVE_IN = (from, m) => { if (m.t === "state") peers.set(from, { ...(peers.get(from) || { id: from, name: from }), state: m.d }); else if (m.t === "ev") fire("ev", m.d, from);
  else if (m.t === "join") { room.players.push({ id: from, name: from }); peers.set(from, { id: from, name: from }); fire("join", { id: from, name: from }); }
  else if (m.t === "left") { room.players = room.players.filter((p) => p.id !== from); peers.delete(from); fire("left", { id: from }); } };
export const live = { on(n, f) { (H[n] ||= []).push(f); }, me, peers, ping: 1, connection: "online", get room() { return room; },
  async quick() { const others = await window.relay({ t: "enter" }); others.forEach((id) => peers.set(id, { id, name: id })); room = { name: "test", max: 8, players: [me, ...others.map((id) => ({ id, name: id }))] }; fire("room", room); },
  state(d) { window.LIVE_SENT = d; window.relay({ t: "state", d: JSON.parse(JSON.stringify(d)) }); }, send(d, to) { window.relay({ t: "ev", d: JSON.parse(JSON.stringify(d)), to }); } };`;
const srv = http.createServer((q, r) => { const p = decodeURIComponent(new URL(q.url, "http://x").pathname); if (p === "/src/live.js") { r.setHeader("content-type", "text/javascript"); return r.end(LIVE); }
  fs.readFile(path.join(ROOT, p), (e, b) => { r.writeHead(e ? 404 : 200, { "content-type": T[path.extname(p)] || "application/octet-stream" }); r.end(b); }); });
await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] }), pages = {}, inRoom = [], errors = []; let bad = 0;
const ok = (c, w) => { console.log(c ? "pass" : "FAIL", w); if (!c) bad++; }, stop = setTimeout(() => { console.log("FAIL ran out of time"); process.exit(1); }, 110000);
const tell = (to, from, m) => pages[to].evaluate(([f, m]) => window.LIVE_IN(f, m), [from, m]).catch(() => {});
const open = async (id, quality) => {
  const p = pages[id] = await (await b.newContext({ viewport: { width: 640, height: 360 } })).newPage();
  p.on("pageerror", (e) => errors.push(id + " " + e.message)); p.on("console", (m) => { if (m.type() === "error") errors.push(id + " " + m.text()); });
  await p.addInitScript((id) => { window.ME = id; }, id);
  await p.exposeFunction("relay", (m) => { const others = inRoom.filter((x) => x !== id); if (m.t === "enter") { inRoom.push(id); others.forEach((o) => tell(o, id, { t: "join" })); return others; } others.filter((o) => !m.to || m.to === o).forEach((o) => tell(o, id, m)); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/tools/shots/index.html?quality=${quality}&peds=0&cars=6`); await p.waitForFunction(() => window.SHOT_READY || window.SHOT_ERR, null, { timeout: 90000, polling: 300 }); return p;
};
const [A, B] = await Promise.all([open("ana", flag("a", "high")), open("ben", flag("b", "low"))]);
const at = (p, v) => p.evaluate((v) => { SHOT.place(v); SHOT.step(4); }, v), V = { x: 22, z: 300, yaw: Math.PI, time: 870, weather: "sunny" };
await at(A, V); await at(B, { ...V, x: 17.5, z: 294, yaw: 0 });
const joined = async (p) => { await p.evaluate(async () => { const m = await import("./game/online.js?v=dev"); await m.start(SHOT.api); }); };
await joined(A); await joined(B);
const run = async (n = 4) => { for (let i = 0; i < n; i++) await Promise.all([A, B].map((p) => p.evaluate(async () => { SHOT.step(3); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); }))); };
const others = (p) => p.evaluate(() => { const l = []; for (const o of SHOT.api.__gfx.scene.children) if (o.isSprite && o.visible) l.push(o.position.toArray()); return l; });
const save = async (p, n, cam) => fs.writeFileSync(path.join(out, n + ".png"), Buffer.from((await p.evaluate((c) => SHOT.still(c), cam)).split(",")[1], "base64"));
const pos = (p) => p.evaluate(() => { const c = SHOT.api.vehicles.car, q = c || SHOT.api.player.pos; return [q.x, q.y || 0, q.z]; });
const sees = async (p, q, what) => { const l = await others(p), w = await pos(q), d = Math.min(99, ...l.map((s) => Math.hypot(s[0] - w[0], s[2] - w[2]))); ok(l.length === 1 && d < 1, `${what}: ${d.toFixed(2)} m from where they really are`); };
await run(); await sees(A, B, "ana sees ben on foot"); await sees(B, A, "ben sees ana on foot");
await save(A, "ana-sees-ben", { pos: [22, 1.7, 299], at: [17.5, 1.1, 294], fov: 45 }); await save(B, "ben-sees-ana", { pos: [18, 1.7, 295], at: [22, 1.1, 300], fov: 45 });
const got = await B.evaluate(() => { const S = SHOT.api, P = S.player.pos, c = S.vehicles.all().filter((k) => k.m && !k.hidden && !k.driver).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0]; if (!c) return null; S.vehicles.car = c; c.x = 17; c.z = 290; c.a = 0.6; c.vx = c.vz = 0; return c.m.id; });
await run(6); const st = await B.evaluate(() => window.LIVE_SENT); ok(got && st.c?.m === got, `ben's car goes out in his state: ${JSON.stringify(st)}`.slice(0, 200)); await sees(A, B, "ana sees ben's car");
const c = await pos(B); await save(A, "ana-sees-car", { pos: [c[0] - 4, 1.8, c[2] + 6], at: [c[0], .7, c[2]], fov: 45 });
ok(!errors.length, "no page errors" + (errors.length ? ": " + [...new Set(errors)].slice(0, 5).join(" | ").slice(0, 600) : "")); clearTimeout(stop); await b.close(); srv.close(); process.exit(bad ? 1 : 0);
