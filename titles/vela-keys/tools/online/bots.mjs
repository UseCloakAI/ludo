/* Headless players for testing a Vela Keys server: each has the real link and mirror a browser uses, over a pretend
   network with delay, jitter and loss, and its own copy of what it's been told. */
import { Cues } from "../../lowtide/lge/live/cues.js?v=dev";
import { Mirror } from "../../lowtide/lge/live/mirror.js?v=dev";
import { Link } from "../../lowtide/lge/live/link.js?v=dev";
import { schema, KEYS } from "../../lowtide/sim/components.js?v=dev";
import { VERSION } from "../../lowtide/sim/version.js?v=dev";
import { createServer } from "../../lowtide/sim/server.js?v=dev";

export const DT = 1 / 30;
export async function lab({ rtt = 0.15, jitter = 0.03, loss = 0.02, seed = 7, ms = 33, ...opt } = {}) {
  let t = 0, s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const pipes = new Map(), faults = [];
  // one way of a link: in order, late by the delay; a lost packet arrives a resend later, and holds up what's behind it
  const pipe = (to) => { const q = []; let last = 0; return { put(b) { let at = t + rtt / 2 + rnd() * jitter; if (rnd() < loss) at += rtt + 0.05; last = at = Math.max(at, last); q.push([at, b]); }, run() { while (q.length && q[0][0] <= t) to(q.shift()[1]); }, q }; };
  const server = await createServer({ auto: false, now: () => t * 1000, log: (m) => faults.push(m), ...opt, send: (l, b) => { const p = pipes.get(l); if (p) p.down.put(b); }, close: (l, why) => { const p = pipes.get(l); if (p) { p.bot.closed = why; pipes.delete(l); } } });
  const I = server.game.info, base = ["car", "lamp", "hydrant"].map((k) => [k, k === "car" ? I.vehicles.cars : k === "lamp" ? I.world.props.lamps : I.world.props.hydrants]);
  const first = base.map(([k, list]) => [k, list.map((o) => { const F = schema.byName[k].fields, c = { m: o.m, h: null }; for (const f of F) { const v = f.ref ? 0 : f.unpack(f.pack(f.get(o))); if (f.key !== "model") c[f.key] = v; } if (k === "car") { c.obb = o.obb ? {} : null; c.dmg = null; } return c; })]);
  const L = {
    saves: {}, server, I, session: server.session, bots: [], faults, get t() { return t; },
    bot(name, hello = {}, version = VERSION) {
      const cues = new Cues(); cues.mode = "client"; cues.quiet = true;
      const b = { name, id: "user-" + name, cues, played: [], notes: [], keys: [], hits: [], yaw: 0, pitch: 0.05, gun: 0, cam: [0, 1.7, 0], go: null, own: null, spawned: 0, gone: 0 };
      b.mirror = new Mirror(schema, cues, { spawn: (k) => { b.spawned++; return k.name === "car" ? { kind: k.name } : k.name === "world" ? { kind: "world", weather: {} } : { kind: k.name, net: {} }; }, despawn: () => { b.gone++; }, self: (bytes, ack) => { b.own = new Float32Array(bytes.slice().buffer); b.ack = ack; } });
      for (const [k, list] of first) b.mirror.baseline(k, list.map((o) => ({ ...o })));
      const dial = () => {
        const up = pipe((m) => server.message(b.sock, m)), down = pipe((m) => b.link.receive(m)); b.sock = { name }; b.closed = null; pipes.set(b.sock, { up, down, bot: b });
        b.link = new Link({ transport: { send: (m) => up.put(m), close() {} }, mirror: b.mirror, keys: KEYS, version, now: () => t, on: { refused: (code) => { b.refused = code; }, note: (v) => b.notes.push(v), welcome: (v) => { b.info = v; for (const n of v.cues) if (!cues.byName.has(n)) cues.cue(n, (...a) => b.played.push([n, a])); cues.adopt(v.cues); } } });
        server.join(b.sock, { id: b.id, name, save: L.saves[b.id] }); b.link.hello(hello);
      };
      b.dial = dial; b.drop = () => { pipes.delete(b.sock); server.leave(b.sock, "lost"); }; b.quit = () => { pipes.delete(b.sock); server.leave(b.sock, "quit"); };
      Object.defineProperty(b, "hero", { get: () => I.crew.find((h) => h.user === b.id) });
      b.see = (e) => { const id = server.session.host.ids.get(e), m = id && b.mirror.ents.get(id); return m && !m.goneAt ? m : null; };
      dial(); L.bots.push(b); return b;
    },
    // play on for some seconds; each(b) may change what a bot is holding
    async run(secs, each) {
      for (let i = 0, n = Math.round(secs / DT); i < n; i++) {
        t += DT;
        for (const b of L.bots) {
          if (!pipes.has(b.sock)) continue; const p = pipes.get(b.sock); if (each) each(b, i * DT); p.up.run();
          if (b.link.ready) { for (let k = 0, m = Math.round(33 / ms); k < m; k++) { b.link.command({ ms: Math.floor(33 / m), held: b.keys, hit: b.hits, yaw: b.yaw, pitch: b.pitch, extra: [...b.cam, b.gun] }); b.hits = []; } if (i % 2) b.link.flush(); }
          if (b.deaf) p.down.q.length = 0; else { p.down.run(); b.mirror.show(t, DT); }   // deaf: plays, but doesn't look (load.mjs)
        }
        server.session.advance(t * 1000); if (L.watch) L.watch(t);
      }
    },
    // hold the world still until everybody has heard everything
    async settle() { for (let i = 0; i < 40; i++) { t += DT; if (i % 2) server.session.nTick++, server.session.publish(); for (const [, p] of pipes) { p.up.q.length = 0; p.down.run(); } for (const b of L.bots) if (pipes.has(b.sock)) b.mirror.show(t, DT); } server.session.last = t * 1000; },
    // where a client's picture differs from the server's, for everything near it
    differences(b, reach = 100) {
      const host = server.session.host, out = [], at = b.hero.player.pos;
      for (const e of host.ents.values()) {
        const d = Math.hypot(e.x - at.x, e.z - at.z); if (!e.kind.always && d > reach) continue;
        const m = b.mirror.ents.get(e.id); if (!m) { out.push(`${e.kind.name} ${e.id}: not there`); continue; }
        if (m.kind.name !== e.kind.name) { out.push(`${e.id}: a ${m.kind.name}, not a ${e.kind.name}`); continue; }
        e.p.forEach((v, i) => { if (m.p[i] !== v) out.push(`${e.kind.name} ${e.id}.${e.kind.fields[i].key}: ${m.p[i]} not ${v}`); });
      }
      for (const [id, m] of b.mirror.ents) if (!m.base && !m.goneAt && !host.ents.has(id)) out.push(`${m.kind.name} ${id}: a ghost`);
      return out;
    }
  };
  return L;
}
