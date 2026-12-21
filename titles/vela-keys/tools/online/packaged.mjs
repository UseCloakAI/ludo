/* Does a packaged build run as a server, in a worker, exactly as Cloak Brain will run it, and let in a client from the
   same build and nobody else?   node packaged.mjs <packaged game> <version> */
import { Worker } from "node:worker_threads";
import path from "node:path";
import { pathToFileURL } from "node:url";
const [dir, want] = process.argv.slice(2), root = path.resolve(dir), at = (f) => pathToFileURL(path.join(root, f)).href;
const { PROTOCOL } = await import(at("lge/live/session.js")), { Writer, Reader, writeAny, readAny } = await import(at("lge/live/codec.js"));
const w = new Worker(path.join(root, "sim/serve.mjs"), { execArgv: ["--import", at("sim/node-three.mjs")], workerData: { max: 2 }, stdout: true, stderr: true });
const end = (code, m) => { console[code ? "error" : "log"](m); w.terminate().then(() => process.exit(code)); };
setTimeout(() => end(1, "packaged server: nothing after 60 s"), 60000);
w.on("error", (e) => end(1, "packaged server: " + e.stack));
const hello = (link, version) => { w.postMessage({ t: "join", link, user: { id: "check-" + link, name: "Check" } }); w.postMessage({ t: "msg", link, b: writeAny(new Writer(64).u8(1), { protocol: PROTOCOL, version }).done() }); };
let refused = false;
w.on("message", (m) => {
  if (m.t === "log") return end(1, "packaged server: " + m.m);
  if (m.t === "up") { if (m.version !== want) return end(1, `packaged server says it is ${m.version}, not ${want}`); hello(1, "something-else"); hello(2, want); }
  if (m.t !== "msg") return; const b = new Uint8Array(m.b);
  if (b[0] === 1) { const v = readAny(new Reader(b.subarray(1))); if (m.link === 1) refused = v.code === "version"; else if (!v.ok) return end(1, "packaged server refused its own client: " + v.msg); }
  if (b[0] === 2 && m.link === 2) end(refused ? 0 : 1, refused ? `packaged server ${want}: up, and only its own version gets in` : "packaged server let another version in");
});
