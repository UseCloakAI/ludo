/* One Vela Keys server in a worker thread, so a busy world never holds up whatever hosts it:
     new Worker("sim/serve.mjs", { execArgv: ["--import", "<game>/sim/node-three.mjs"], workerData: { max } })
   Host → worker:  { t: "join", link, user: { id, name, save? } }, { t: "msg", link, b }, { t: "leave", link, why }, { t: "drain" }, { t: "stop" }, { t: "ask", id, name, args }
   Worker → host:  { t: "up", version }, { t: "msg", link, b }, { t: "close", link, why }, { t: "info", … } every 2 s, { t: "log", m }, { t: "answer", id, r }, { t: "event", e }, { t: "stopped" }
   Links are numbers the host makes up. The host knows nothing about the game. */
import { parentPort, workerData } from "node:worker_threads";
import { createServer } from "./server.js";

const say = (m, move) => parentPort.postMessage(m, move);
const opt = workerData || {};
const s = await createServer({
  max: opt.max, grace: opt.grace, open: opt.open !== false, owner: opt.owner || null, log: (m) => say({ t: "log", m }), event: (e) => say({ t: "event", e }),
  send: (link, b) => { const c = b.slice(); say({ t: "msg", link, b: c }, [c.buffer]); },
  close: (link, why) => say({ t: "close", link, why })
});
const asked = { roster: () => s.session.roster(), kick: (id, why) => s.kick(id, why) };
parentPort.on("message", (m) => {
  if (m.t === "msg") s.message(m.link, m.b);
  else if (m.t === "join") s.join(m.link, m.user);
  else if (m.t === "leave") s.leave(m.link, m.why);
  else if (m.t === "drain") s.drain();
  else if (m.t === "stop") { s.stop(); say({ t: "stopped" }); }   // everyone's progress goes out first, as saves
  else if (m.t === "ask") { let r = null; try { r = asked[m.name] ? asked[m.name](...(m.args || [])) : null; } catch (e) { r = { error: e.message }; } say({ t: "answer", id: m.id, r }); }
});
setInterval(() => say({ t: "info", ...s.info(), mem: Math.round(process.memoryUsage().rss / 1e6) }), 2000);
say({ t: "up", version: s.version });
