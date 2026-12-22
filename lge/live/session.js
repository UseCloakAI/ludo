/* Ludo Live session: one running game world on the server. It keeps the fixed clock, the players, their commands and
   their snapshots; the game supplies the rules. Knows nothing about any particular game.

   game = { version, schema, cues, keys, tickHz, snapHz, max,
            join(player, hello) → their entity, leave(player), run(player, cmd, dt), step(dt), collect(add),
            at(player) → { x, z }, own(player) → bytes, action(player, name, args) → reply?, welcome(player) → value }
   A player whose link drops keeps their place for `grace` seconds; coming back with the same account picks it up.

   Messages: client → 1 hello, 2 commands, 3 action, 4 ping.   server → 1 welcome, 2 snapshot, 3 note, 4 pong. */
import { Writer, Reader, writeAny, readAny } from "./codec.js";
import { Host, FRAME } from "./host.js";
import { readCommands } from "./input.js";

export const PROTOCOL = 1;
/* What players can do on any game's server. Muting, blocking and reporting are each player's own business: their screen
   hides the chat, and reports go to Ludo's moderators with the account's id. */
const SOCIAL = {
  chat(p, text) {
    text = String(text ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, " ").replace(/\s+/g, " ").trim().slice(0, 160); if (!text) return { ok: false };
    p.says = Math.min(4, (p.says ?? 4) + (this.t - (p.saidAt ?? this.t)) * 0.5); p.saidAt = this.t; if (p.says < 1) return { ok: false, msg: "Slow down a little." };
    p.says--; this.tell({ k: "chat", id: p.id, name: p.user.name, text }); return { ok: true };
  },
  // a majority of everyone else, at least two people, within a minute
  votekick(p, id) {
    const q = this.players.get(id); if (!q || q === p) return { ok: false, msg: "They're not here anymore." };
    if (!this.open) { if (p.user.id !== this.owner) return { ok: false, msg: "Only whoever made this server can remove people." }; this.bar(q); return { ok: true, done: true }; }
    const others = this.online - (q.link ? 1 : 0); if (others < 2) return { ok: false, msg: "It takes at least two other players to vote someone off." };
    let v = this.votes.get(id); if (!v || v.t < this.t) { if ((p.voteAt || 0) > this.t) return { ok: false, msg: "You can start another vote in a minute." }; p.voteAt = this.t + 60; v = { t: this.t + 60, by: new Set() }; this.votes.set(id, v); }
    v.by.add(p.user.id); const need = Math.max(2, Math.floor(others / 2) + 1); this.tell({ k: "vote", id, name: q.user.name, votes: v.by.size, need }); if (v.by.size >= need) this.bar(q); return { ok: true, votes: v.by.size, need };
  }
};
const msg = (type, v) => writeAny(new Writer(256).u8(type), v).done();

const HOLD = 0.25, pace = () => ({ sent: 0, ran: 0, play: 0, base: null, hold: 0.02, owed: 0 });   // seconds: sent and run so far, how far to run, how late they come
export class Session {
  // open: anyone can find it (votes instead of an owner); owner: the account that made a private one
  constructor(game, { send, close, log = () => {}, grace = 45, open = true, owner = null, now = () => performance.now() }) {
    this.open = open; this.owner = owner; this.barred = new Map(); this.votes = new Map();
    this.game = game; this.send = send; this.close = close; this.log = log; this.grace = grace; this.clock = now;
    this.host = new Host(game.schema, game.cues, game.host);
    this.players = new Map(); this.byLink = new Map(); this.t = 0; this.next = 1; this.last = null; this.acc = 0; this.nTick = 0;
    this.every = Math.max(1, Math.round(game.tickHz / game.snapHz)); this.dt = 1 / game.tickHz;
    this.load = { ms: 0, max: 0, n: 0, over: 0 }; this.bad = 0; this.draining = false;
  }
  get count() { return this.players.size; }
  get online() { let n = 0; for (const p of this.players.values()) if (p.link) n++; return n; }

  // a socket arrived for this account (already signed in and let in by the server around us)
  connect(link, user) { this.byLink.set(link, { link, user, p: null, budget: 40, at: this.clock(), strikes: 0 }); }
  disconnect(link, why = "left") {
    const s = this.byLink.get(link); this.byLink.delete(link); const p = s && s.p; if (!p || p.link !== link) return;
    p.link = null; p.away = this.t; p.cmds.length = 0; p.idle = true;
    if (why === "quit" || this.grace <= 0) this.drop(p, "left"); else this.tell({ k: "away", id: p.id }, p);
  }
  drop(p, why) {
    if (!this.players.delete(p.id)) return;
    this.game.leave(p, why); if (p.link) { const l = p.link; p.link = null; this.byLink.delete(l); this.close(l, why); }
    this.tell({ k: "left", id: p.id, name: p.user.name, why });
  }
  bar(p) { this.votes.delete(p.id); this.barred.set(p.user.id, this.t + 900); this.drop(p, "kicked"); }
  note(p, v) { if (p.link) this.send(p.link, msg(FRAME.note, v)); }
  tell(v, except) { const b = msg(FRAME.note, v); for (const p of this.players.values()) if (p !== except && p.link) this.send(p.link, b); }
  roster() { return [...this.players.values()].map((p) => ({ id: p.id, name: p.user.name, user: p.user.id, handle: p.user.handle, away: !p.link, ...(this.game.card ? this.game.card(p) : {}) })); }

  message(link, bytes) {
    const s = this.byLink.get(link); if (!s) return;
    const now = this.clock(); s.budget = Math.min(80, s.budget + (now - s.at) / 1000 * 70); s.at = now;
    if (--s.budget < 0) { if (++s.strikes > 200) this.fault(s, "too many messages"); return; }
    try {
      const type = bytes[0];
      if (type === 1) return this.hello(s, readAny(new Reader(bytes.subarray(1))));
      if (type === 4) return this.send(link, new Writer(24).u8(FRAME.pong).f64(new Reader(bytes.subarray(1)).f64()).f64(this.t * 1000).done());
      const p = s.p; if (!p) return;
      if (type === 2) return this.commands(p, readCommands(bytes, this.game.keys));
      if (type === 3) return this.action(p, readAny(new Reader(bytes.subarray(1))));
      throw new RangeError("unknown message");
    } catch (e) { if (++s.strikes > 8) this.fault(s, "bad messages"); else this.log("bad message: " + (e && e.message)); }
  }
  fault(s, why) { this.bad++; if (s.p) this.drop(s.p, why); else { this.byLink.delete(s.link); this.close(s.link, why); } }
  refuse(s, code, text) { this.send(s.link, msg(FRAME.hello, { ok: false, code, msg: text, version: this.game.version })); }

  hello(s, h) {
    if (s.p || !h || typeof h !== "object") return;
    if (h.protocol !== PROTOCOL || h.version !== this.game.version) return this.refuse(s, "version", "This server runs a different version of the game. Refresh to update.");
    if ((this.barred.get(s.user.id) || 0) > this.t) return this.refuse(s, "kicked", "You were removed from this server. Try another one.");
    let p = [...this.players.values()].find((q) => q.user.id === s.user.id);
    if (this.draining && !p) return this.refuse(s, "updating", "This server is about to update. Try again in a moment.");
    const back = !!p;
    if (p) {   // the same account: back after a drop, or on another screen (which takes over)
      if (p.link) { const l = p.link; this.byLink.delete(l); this.close(l, "elsewhere"); }
      p.link = s.link; p.away = null; p.cmds.length = 0; p.idle = true; p.pace = pace();
    } else {
      if (this.players.size >= this.game.max) return this.refuse(s, "full", "That server is full.");
      p = { id: this.next++, user: s.user, link: s.link, cmds: [], pace: pace(), ack: 0, credit: 0.3, viewT: 0, away: null, idle: true, acts: 12, actAt: this.t };
      try { p.entity = this.game.join(p, h); } catch (e) { this.log("join failed: " + (e && e.stack)); return this.refuse(s, "join", "The server couldn't put you in the world. Try again."); }
      this.players.set(p.id, p);
    }
    s.p = p; p.ack = 0; p.credit = 0.3; p.view = this.host.client();
    this.send(s.link, msg(FRAME.hello, { ok: true, id: p.id, back, tickHz: this.game.tickHz, snapHz: this.game.snapHz, t: this.t * 1000, open: this.open, mine: this.owner === p.user.id, roster: this.roster(), cues: this.game.cues.names(), game: this.game.welcome ? this.game.welcome(p) : null }));
    this.tell({ k: back ? "back" : "join", id: p.id, name: p.user.name, user: p.user.id, handle: p.user.handle, ...(this.game.card ? this.game.card(p) : {}) }, p);
    this.snapshot(p);   // the whole world as it stands, before they take their first step
  }
  commands(p, m) {
    p.viewT = Math.min(this.t, Math.max(this.t - 0.6, m.viewT / 1000));   // how far back they were looking, for lag compensation (never more than 0.6 s)
    const P = p.pace;
    for (const c of m.cmds) { if (c.seq <= (p.cmds.length ? p.cmds[p.cmds.length - 1].seq : p.ack)) continue; c.viewT = p.viewT; p.cmds.push(c); P.sent += c.ms / 1000; }
    if (p.cmds.length > 60) for (const c of p.cmds.splice(0, p.cmds.length - 60)) P.ran += c.ms / 1000;
    // how late they tend to arrive: the earliest are the truest, the spread of the rest is what `pacing` has to hide
    const off = this.clock() / 1000 - P.sent; if (P.base === null || off < P.base || off > P.base + 1) { P.base = off; P.owed = 0; } else P.base += (off - P.base) * 0.0005;
    const late = Math.min(HOLD, off - P.base); P.hold = late > P.hold ? late : P.hold + (late - P.hold) * 0.001;
  }
  action(p, a) {
    if (!a || typeof a.name !== "string" || a.name.length > 40 || !Array.isArray(a.args || [])) throw new RangeError("bad action");
    p.acts = Math.min(12, p.acts + (this.t - p.actAt) * 6); p.actAt = this.t; if (--p.acts < 0) { p.acts = 0; return; }
    const r = Object.hasOwn(SOCIAL, a.name) ? SOCIAL[a.name].call(this, p, ...(a.args || [])) : this.game.action(p, a.name, a.args || []); if (a.id !== undefined || r) this.note(p, { k: "reply", id: a.id, r: r === undefined ? null : r });
  }

  /* Commands arrive in clumps: a lost packet holds up everything behind it. Run as they land, a car driven at a steady
     speed would stop dead and then leap, for everybody watching. So they're held for as long as they've lately been late
     (HOLD at most) and played back at an even pace. The player doesn't feel it: they see their own moves at once. */
  pacing(P, dt) {
    if (P.base === null) return;
    const gap = this.clock() / 1000 - P.base - P.hold - P.play - dt;
    P.play = gap > 0.5 ? P.play + gap : Math.min(P.sent, P.play + dt * (1 + Math.max(-0.12, Math.min(0.2, gap * 2))));
  }

  // call often; runs as many fixed ticks as time has passed
  advance(now = this.clock()) {
    if (this.last === null) this.last = now;
    this.acc += Math.min(0.5, (now - this.last) / 1000); this.last = now;
    let n = 0; while (this.acc >= this.dt && n++ < 6) { this.acc -= this.dt; this.tick(); }
    if (this.acc > this.dt * 6) { this.load.over++; this.acc = 0; }
  }
  tick() {
    const t0 = performance.now(), dt = this.dt; this.t += dt; this.nTick++;
    for (const p of [...this.players.values()]) {
      if (p.away !== null && this.t - p.away > this.grace) { this.drop(p, "timed out"); continue; }
      // commands may only cover as much time as has really passed (plus a little to ride out a hiccup): no speeding up
      p.credit = Math.min(0.35, p.credit + dt * 1.02);
      let ran = 0, late = 0; const P = p.pace; this.pacing(P, dt);
      while (p.cmds.length && ran < 6) {
        const c = p.cmds[0], s = c.ms / 1000;
        if (P.owed >= s && !c.hit.length) { P.owed -= s; P.ran += s; p.ack = c.seq; p.cmds.shift(); late++; continue; }   // the world went on without them for this long: it isn't run twice
        if (s > p.credit + 1e-6 || P.ran + s > P.play + 0.002) break;
        p.cmds.shift(); p.credit -= s; P.ran += s; p.viewT = c.viewT; p.ack = c.seq; p.idle = false; this.guard(() => this.game.run(p, c, s)); ran++;
      }
      // nothing from them for a while: their character stands where they are, still part of the world
      if (ran || late) p.quiet = 0; else if ((p.quiet = (p.quiet || 0) + dt) > 0.25) { this.guard(() => this.game.run(p, null, dt)); p.credit = Math.max(0, p.credit - dt); P.owed = Math.min(1, P.owed + dt); }
    }
    this.guard(() => this.game.step(dt, this.t));
    if (this.nTick % this.every === 0) this.publish();
    const ms = performance.now() - t0; this.load.ms += ms; this.load.n++; if (ms > this.load.max) this.load.max = ms;
  }
  // a fault in one corner of the game is logged (each kind once) and the world carries on for everybody
  guard(fn) { try { fn(); } catch (e) { this.faults = (this.faults || 0) + 1; const k = String((e && e.stack) || e).split("\n").slice(0, 3).join(" "); const seen = this.seenFaults || (this.seenFaults = new Map()); seen.set(k, (seen.get(k) || 0) + 1); if (seen.get(k) === 1) this.log("fault: " + (e && e.stack)); if (this.strict) throw e; } }
  publish() {
    this.collect(); for (const p of this.players.values()) if (p.link) this.sendView(p);
  }
  collect() { const h = this.host; h.begin(); this.game.collect((kind, e, idle) => h.add(kind, e, idle)); h.commit(); }
  snapshot(p) { this.collect(); for (const q of this.players.values()) if (q.link) this.sendView(q); void p; }
  sendView(p) { this.send(p.link, this.host.frame(p.view, { me: p.entity, at: this.game.at(p), ack: p.ack, own: this.game.own(p), now: this.t * 1000 })); }
  info() { const l = this.load, r = { players: this.count, online: this.online, max: this.game.max, version: this.game.version, tickMs: l.n ? +(l.ms / l.n).toFixed(2) : 0, tickMax: +l.max.toFixed(1), over: l.over }; this.load = { ms: 0, max: 0, n: 0, over: 0 }; return r; }
}
