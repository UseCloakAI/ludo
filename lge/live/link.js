/* Ludo Live link: the client's end of a session. Sends commands, keeps the mirror fed, reports what happens.
   transport = { send(bytes), close() }; feed what arrives to receive(bytes).
   on = { welcome(info), refused(code, msg), note(value), self(bytes, ack, t) } */
import { Writer, Reader, writeAny, readAny } from "./codec.js";
import { writeCommands } from "./input.js";
import { PROTOCOL } from "./session.js";

export class Link {
  constructor({ transport, mirror, keys, version, on = {}, now = () => performance.now() / 1000 }) {
    Object.assign(this, { transport, mirror, keys, version, on, now });
    this.seq = 0; this.out = []; this.w = new Writer(512); this.ready = false; this.ping = 0; this.waits = new Map(); this.nextAct = 1; this.sent = 0; this.pingAt = 0;
  }
  hello(extra = {}) { this.ready = false; this.seq = 0; this.out.length = 0; this.raw(writeAny(new Writer(512).u8(1), { protocol: PROTOCOL, version: this.version, ...extra }).done()); }
  raw(b) { this.sent += b.length; this.transport.send(b); }
  receive(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (b[0] === 2) return this.mirror.read(b, this.now());
    if (b[0] === 4) { const r = new Reader(b.subarray(1)); this.ping = Math.max(0, this.now() - r.f64()); return; }
    const v = readAny(new Reader(b.subarray(1)));
    if (b[0] === 1) { if (v.ok) { this.ready = true; this.me = v.id; if (v.cues) this.mirror.cues.adopt(v.cues); this.info = v; this.on.welcome && this.on.welcome(v); } else this.on.refused && this.on.refused(v.code, v.msg, v); return; }
    if (v && v.k === "reply") { const f = this.waits.get(v.id); this.waits.delete(v.id); if (f) f(v.r); return; }
    if (this.on.note) this.on.note(v);
  }
  // one step of play; returns its number (the server says which it has run)
  command(c) { c.seq = ++this.seq; this.out.push(c); return c.seq; }
  flush() {
    if (!this.ready) { this.out.length = 0; return; }
    if (this.out.length) { this.w.reset(); writeCommands(this.w, this.keys, this.out.splice(0, 40), this.mirror.now * 1000); this.raw(this.w.done()); }
    if (this.now() - this.pingAt > 2) { this.pingAt = this.now(); this.raw(new Writer(16).u8(4).f64(this.now()).done()); }
  }
  // ask the server to do something ("equip", "chat"); it decides
  act(name, ...args) { return new Promise((done) => { const id = this.nextAct++; this.waits.set(id, done); this.raw(writeAny(new Writer(128).u8(3), { id, name, args }).done()); setTimeout(() => { if (this.waits.delete(id)) done(null); }, 5000); }); }
}
