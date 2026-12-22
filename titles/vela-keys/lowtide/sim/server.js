/* A Vela Keys server: one world and its session. Whoever hosts it (Cloak Brain, or a test) hands over the sockets:
     const s = await createServer({ send(link, bytes), close(link, why) }); s.join(link, { id, name }); s.message(link, bytes); s.leave(link);
   Runs in Node, usually in a worker of its own. */
import "./headless.mjs";
import { Session } from "../lge/live/session.js?v=dev";
import { VERSION } from "./version.js?v=dev";
const { createWorld } = await import("./world.js?v=dev");

export async function createServer({ send, close, log = () => {}, max = 16, grace, open = true, owner = null, tune, now, auto = true, event = () => {} }) {
  const game = await createWorld({ max, tune, event }); game.version = VERSION;
  const s = new Session(game, { send, close, log, grace: grace ?? 45, open, owner, ...(now ? { now } : {}) }); game.attach(s);
  let timer = null; if (auto) timer = setInterval(() => { try { s.advance(); } catch (e) { log("tick failed: " + (e && e.stack)); } }, 8);
  const kick = (id, why = "kicked") => { const p = s.players.get(id); if (p) s.drop(p, why); return !!p; };
  return {
    session: s, kick, game, version: VERSION, join: (link, user) => s.connect(link, user), leave: (link, why) => s.disconnect(link, why), message: (link, b) => s.message(link, b), info: () => s.info(),
    drain() { s.draining = true; s.tell({ k: "updating" }); }, stop() { clearInterval(timer); for (const p of [...s.players.values()]) game.leave(p, "stop"); }
  };
}
