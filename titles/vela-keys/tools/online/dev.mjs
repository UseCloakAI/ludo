/* A Vela Keys server on this machine, to play online with yourself while working on the game:

     node titles/vela-keys/tools/online/dev.mjs [--port 8200] [--rtt 150] [--jitter 30] [--loss 2] [--max 16]
     The whole thing, menus included: http://localhost:8200/index.html?scene=menu (sign in as anyone with
     localStorage["ludo.session"] = '{"access_token":"Ana"}').
     then open  http://localhost:8200/?name=Ana   and   http://localhost:8200/?name=Bo   side by side

   The world runs exactly as on Cloak Brain (sim/serve.mjs in a worker); the network in between is made as bad as you
   ask: rtt and jitter in ms, loss in percent (a lost packet arrives a resend later and holds up what's behind it, which
   is what a WebSocket does). Any name signs in. Nothing here ships. */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Worker } from "node:worker_threads";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url)), GAME = path.join(HERE, "../../lowtide"), REPO = path.join(GAME, "../../..");
const TYPE = { js: "text/javascript", mjs: "text/javascript", html: "text/html", css: "text/css", json: "application/json", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", webp: "image/webp", woff2: "font/woff2", wasm: "application/wasm", mp3: "audio/mpeg", ogg: "audio/ogg", glb: "model/gltf-binary" };

export function pipe(net, to) {   // one way of a link
  let last = 0; const q = []; return (b) => { let at = performance.now() + net.rtt / 2 + Math.random() * net.jitter; if (Math.random() * 100 < net.loss) at += net.rtt + 50; last = at = Math.max(at, last); q.push(b); setTimeout(() => to(q.shift()), at - performance.now()); };   // (always in order, whichever timer goes off first)
}
export async function serve({ port = 8200, rtt = 0, jitter = 0, loss = 0, max = 16, grace = 45, here = false, log = console.log } = {}) {
  const net = { rtt, jitter, loss }, links = new Map(); let next = 1, info = null, up, version;
  const ready = new Promise((r) => { up = r; });
  // here: the world in this process, for tests that want to look inside it (run node with --import sim/node-three.mjs)
  let server = null, w;
  if (here) {
    const { createServer } = await import("../../lowtide/sim/server.js"), on = []; w = { on: (k, f) => k === "message" && on.push(f), terminate: async () => server.stop() }; const say = (m) => { for (const f of on) f(m); };
    server = await createServer({ max, grace, log: (m) => say({ t: "log", m }), send: (link, b) => say({ t: "msg", link, b }), close: (link, why) => say({ t: "close", link, why }) });
    w.postMessage = (m) => { if (m.t === "msg") server.message(m.link, m.b); else if (m.t === "join") server.join(m.link, m.user); else if (m.t === "leave") server.leave(m.link, m.why); }; up(server.version);
  } else w = new Worker(path.join(GAME, "sim/serve.mjs"), { execArgv: ["--import", path.join(GAME, "sim/node-three.mjs")], workerData: { max, grace } });
  w.on("message", (m) => {
    const l = links.get(m.link);
    if (m.t === "msg") { if (l) { l.sent += m.b.length; l.down(Buffer.from(m.b)); } } else if (m.t === "close") { if (l) { links.delete(m.link); setTimeout(() => l.sock.end(frame(8, Buffer.from([0x0f, 0xa0, ...Buffer.from(String(m.why || ""))]))), net.rtt); } }
    else if (m.t === "info") info = m; else if (m.t === "log") log("server:", m.m); else if (m.t === "up") up(m.version);
  });
  w.on("error", (e) => log("server stopped:", e));
  const frame = (op, p) => { const n = p.length, h = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : (() => { const b = Buffer.alloc(10); b[0] = 0x80 | op; b[1] = 127; b.writeBigUInt64BE(BigInt(n), 2); return b; })(); return Buffer.concat([h, p]); };
  const web = http.createServer((q, r) => {
    const u = decodeURIComponent(q.url.split("?")[0]);
    if (u === "/info") { r.setHeader("content-type", "application/json"); return r.end(JSON.stringify({ ...info, links: [...links.values()].map((l) => ({ name: l.name, sent: l.sent, got: l.got, secs: (performance.now() - l.at) / 1000 })) })); }
    if (u === "/api/live/worlds") { r.setHeader("content-type", "application/json"); return r.end(JSON.stringify({ up: true, servers: [{ code: "LOCAL", players: links.size, max, version }], friends: [] })); }
    if (u === "/") { r.setHeader("content-type", "text/html"); return r.end(page()); }
    const f = path.normalize(path.join(u.startsWith("/src/") ? REPO : GAME, u)); if (!f.startsWith(REPO)) { r.statusCode = 403; return r.end(); }
    fs.readFile(f, (e, b) => { if (e) { r.statusCode = 404; return r.end(); } r.setHeader("content-type", TYPE[path.extname(f).slice(1)] || "application/octet-stream"); r.setHeader("cache-control", "no-cache"); r.end(b); });
  });
  web.on("upgrade", (q, sock) => {
    const url = new URL(q.url, "http://x"), door = url.pathname === "/api/live/world", token = /bearer\.([\w-]+)/.exec(q.headers["sec-websocket-protocol"] || ""), name = (door ? token && token[1] : url.searchParams.get("name")) || "Player", id = next++;   // the game's own menus come through the door, with their name for a token
    sock.setNoDelay(true); sock.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + crypto.createHash("sha1").update(q.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64") + (door ? "\r\nSec-WebSocket-Protocol: ludo-live" : "") + "\r\n\r\n");
    if (door) sock.write(frame(1, Buffer.from(JSON.stringify({ t: "world", code: "LOCAL", open: true, max }))));
    const L = { sock, name, sent: 0, got: 0, at: performance.now(), down: pipe(net, (b) => { if (!sock.destroyed) sock.write(frame(2, b)); }) }, upw = pipe(net, (b) => w.postMessage({ t: "msg", link: id, b })); links.set(id, L);
    w.postMessage({ t: "join", link: id, user: { id: "dev-" + name.toLowerCase(), name } });
    let buf = Buffer.alloc(0); const gone = (why) => { if (links.delete(id)) w.postMessage({ t: "leave", link: id, why }); };
    sock.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 6) {
        const op = buf[0] & 15; let n = buf[1] & 127, o = 2; if (n === 126) { if (buf.length < 8) return; n = buf.readUInt16BE(2); o = 4; } else if (n === 127) return sock.destroy();
        if (buf.length < o + 4 + n) return; const k = buf.subarray(o, o + 4), p = Buffer.from(buf.subarray(o + 4, o + 4 + n)); for (let i = 0; i < n; i++) p[i] ^= k[i & 3]; buf = buf.subarray(o + 4 + n);
        if (op === 2) { L.got += n; upw(new Uint8Array(p)); } else if (op === 8) { gone(n >= 2 && p.readUInt16BE(0) === 4001 ? "quit" : "lost"); sock.end(frame(8, p)); } else if (op === 9) sock.write(frame(10, p));
      }
    });
    sock.on("close", () => gone("lost")); sock.on("error", () => gone("lost"));
  });
  version = await ready; await new Promise((r) => web.listen(port, r));
  return { port, version, net, server, links, info: () => info, ask: (t) => w.postMessage(t), stop: async () => { web.close(); web.closeAllConnections?.(); await w.terminate(); } };
}
// the game's own page, without the title sequence: straight into the world
function page() {
  const html = fs.readFileSync(path.join(GAME, "index.html"), "utf8");
  return html.replace(/<script src="js\/(intro|scene|ludo|version)\.js[^>]*><\/script>/g, "").replace("</body>", `<script type="module">
const Q = new URLSearchParams(location.search), name = Q.get("name") || "Player";
for (const s of document.querySelectorAll("body > *")) if (s.id !== "game" && s.tagName !== "SCRIPT" && s.tagName !== "CANVAS") s.style.display = "none";
const el = document.querySelector("#game"); el.classList.add("on"); el.style.cssText += ";display:block;opacity:1;visibility:visible"; document.body.dataset.state = "game";
if (Q.get("quality")) LT_SET.set?.("quality", Q.get("quality"));
const { start } = await import("./game/main.js?v=dev"); let look; try { look = JSON.parse(Q.get("look")); } catch (e) {}
const solo = Q.has("solo"), online = window.ON = solo ? undefined : { refused: (c, m) => { window.REFUSED = c; console.error(m); }, note: (v) => (window.NOTES ||= []).push(v), joined() { window.JOINED = performance.now(); } };
const G = window.GAME = await start({ mount: document.querySelector("#gl"), hud: document.querySelector("#game .hud"), sfx: window.LT && LT.sfx, character: look, online });
document.querySelector("#gl").addEventListener("click", () => G.lock());
if (!solo) window.DIAL = () => { const ws = window.WS = new WebSocket("ws://" + location.host + "/ws?name=" + encodeURIComponent(name)); ws.binaryType = "arraybuffer";
  ws.onopen = () => G.net.open({ send: (b) => ws.readyState === 1 && ws.send(b), close: () => ws.close(4001) }); ws.onmessage = (e) => G.net.receive(new Uint8Array(e.data)); ws.onclose = () => { G.net.closed(); if (!window.STAY) setTimeout(DIAL, 1000); }; };
if (!solo) DIAL(); window.READY = true;
</script></body>`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? +process.argv[i + 1] : d; };
  const s = await serve({ port: a("port", 8200), rtt: a("rtt", 0), jitter: a("jitter", 0), loss: a("loss", 0), max: a("max", 16) });
  console.log(`Vela Keys server ${s.version} on http://localhost:${s.port}/?name=You`);
}
