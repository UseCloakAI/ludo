/* Ludo Live mirror: the client side of replication. It keeps each entity's last few states with their server times and
   shows them slightly in the past, so movement is smooth between snapshots; cues play when that moment comes round.

   hooks: spawn(kind, id, values) → the game's object for it (or null: not yet, asked again), despawn(kind, object, id),
          self(bytes, ack, tick)  → the player's own private state, applied by the game's prediction */
import { Reader } from "./codec.js";

export class Mirror {
  constructor(schema, cues, hooks) {
    this.schema = schema; this.cues = cues; this.hooks = hooks;
    this.ents = new Map(); this.objs = new WeakMap(); this.base = new Map(); this.queue = []; this.lastCue = 0;
    this.busy = new Set();   // the entities with something to do this frame; one at rest waits outside until news of it arrives
    this.offset = null; this.jitter = 0; this.gap = 1 / 15; this.lastT = 0; this.now = 0; this.delay = 0.14; this.stats = { bytes: 0, frames: 0, cues: 0, late: 0 };
    cues.refs = { name: (o) => this.objs.get(o), find: (d) => { if (typeof d === "number") { const e = this.ents.get(d); if (e && !e.obj) this.missing = e; return e ? e.obj : null; } return hooks.find ? hooks.find(d) : null; }, vec: hooks.vec };
  }
  baseline(kindName, list) {
    const kind = this.schema.byName[kindName];
    list.forEach((obj, i) => {
      const id = this.base.size + 1, p = kind.fields.map((f) => (f.ref ? 0 : f.pack(f.get(obj))));
      const e = { id, kind, obj, base: true, p, buf: [], lag: 0, marks: null, shown: p.slice(), p0: p.slice() };
      this.base.set(id, e); this.ents.set(id, e); this.objs.set(obj, id);
    });
  }
  objOf(id) { const e = this.ents.get(id); return e ? e.obj : null; }
  idOf(o) { return this.objs.get(o) || 0; }

  read(bytes, local) {
    const r = new Reader(bytes); r.u8();
    const tick = r.uint(), t = r.f64() / 1000, ack = r.uint(), full = r.u8() === 1, own = r.bytes();
    this.stats.bytes += bytes.byteLength; this.stats.frames++;
    this.clock(t, local);
    if (full) {   // joining, or back after a drop: start from what the server says
      for (const e of [...this.ents.values()]) if (!e.base) this.remove(e);
      for (const e of this.base.values()) { e.p = e.p0.slice(); e.buf = [{ t: t - 1, p: e.p0.slice() }]; e.goneAt = 0; this.ents.set(e.id, e); this.objs.set(e.obj, e.id); this.busy.add(e); }
      this.queue.length = 0;
    }
    const n = r.uint(); for (let i = 0; i < n; i++) { const id = r.uint(), e = this.ents.get(id); if (e) { e.goneAt = t; this.busy.add(e); } }
    r.need(2); let k = r.v.getUint16(r.n); r.n += 2;
    while (k--) this.update(r, t, full);
    const c = r.uint();
    for (let i = 0; i < c; i++) { const no = r.uint(), b = r.bytes(); if (no <= this.lastCue) continue; this.lastCue = no; this.queue.push({ t, b: b.slice() }); }
    this.tick = tick; this.lastT = t; this.ack = ack;
    if (own.length && this.hooks.self) this.hooks.self(own, ack, t);
    return t;
  }
  // our clock against the server's: the earliest arrivals are the truest; the spread of the rest is the jitter to hide
  clock(t, local) {
    const off = local - t;
    if (this.offset === null || off < this.offset) this.offset = off; else this.offset += (off - this.offset) * 0.002;
    const late = off - this.offset; this.jitter = late > this.jitter ? late : this.jitter + (late - this.jitter) * 0.01;
    if (this.lastT && t > this.lastT) this.gap += (Math.min(0.25, t - this.lastT) - this.gap) * 0.05;
    const want = Math.min(0.4, this.gap * 1.35 + this.jitter + 0.015);
    this.delay += (want - this.delay) * (want > this.delay ? 0.25 : 0.01);
  }
  update(r, t, full) {
    const id = r.uint(), bits = r.u8(), step = bits & 8 ? 4 : bits & 4 ? 2 : 1;
    let e = this.ents.get(id);
    if (bits & 1) {
      const kind = this.schema.kinds[r.u8()];
      if (!e || (!e.base && e.goneAt)) { if (e) this.remove(e); e = { id, kind, obj: null, p: kind.zero.slice(), buf: [], lag: 0, marks: null, shown: null }; this.ents.set(id, e); }
    }
    if (!e) throw new Error("Ludo Live: an update for something unknown");
    e.goneAt = 0; this.busy.add(e);
    const F = e.kind.fields, before = e.p.slice(); let i = -1; const m = r.uint();
    for (let q = 0; q < m; q++) { i += r.uint() + 1; const f = F[i]; if (!f) throw new Error("Ludo Live: unknown field"); e.p[i] = f.read(r, e.p[i]); }
    if (bits & 2) { const c = r.uint(), l = []; for (let q = 0; q < c; q++) l.push(r.bytes().slice()); e.marks = e.marks && !e.marked ? e.marks.concat(l) : l; e.marked = false; }
    // it stood still since its last update: hold it there until just before this one
    const last = e.buf[e.buf.length - 1], due = this.gap * step;
    if (!last && e.base) e.buf.push({ t: t - due, p: before });
    else if (last && t - last.t > due * 1.7) e.buf.push({ t: t - due, p: last.p });
    e.buf.push({ t, p: e.p.slice() }); if (e.buf.length > 24) e.buf.shift();
    e.step = step;
  }
  /* the game moves these fields of something itself for now (your own car, one you've just hit): what the server says
     about them waits in held(obj) until release(obj) */
  hold(obj, keys) {
    const e = this.ents.get(this.objs.get(obj)); if (!e || e.hold) { if (e) for (const k of keys) e.hold.add(k); return !!e; }
    e.hold = new Set(keys); e.seen = {}; const p = e.shown || e.p; e.kind.fields.forEach((f, i) => { if (!f.ref) e.seen[f.key] = f.unpack(p[i] ?? e.p[i]); }); return true;
  }
  held(obj) { const e = this.ents.get(this.objs.get(obj)); return e && e.hold ? e.seen : null; }
  release(obj) {
    const e = this.ents.get(this.objs.get(obj)); if (!e || !e.hold) return; this.busy.add(e); const h = e.hold, s = e.seen; e.hold = null; e.seen = null;
    e.kind.fields.forEach((f, i) => { if (!h.has(f.key) || f.ref) return; if (s[f.key] !== undefined) f.set(obj, s[f.key], false); if (e.shown) e.shown[i] = undefined; });
  }
  // the game has put this thing's object away (too far off to draw): it'll be asked for a new one when it's wanted
  shelve(obj) { const e = this.ents.get(this.objs.get(obj)); this.objs.delete(obj); if (e) { e.obj = null; e.marked = false; e.shown = null; e.hold = null; this.busy.add(e); } }
  // something that stays on its owner (a wound) is kept with them, so it's put back if their figure is built again
  playCue(b) {
    this.missing = null; const d = this.cues.play(b, this.late), opt = d && d.opt; if (!opt || !opt.keep) return;
    const o = this.cues.lastKeep, e = o ? this.ents.get(this.objs.get(o)) : this.missing; if (!e || e.base) return;
    (e.marks || (e.marks = [])).push(b); if (e.marks.length > 40) e.marks.shift(); if (o) e.marked = true; this.busy.add(e);
  }
  remove(e) { if (e.obj && this.hooks.despawn) this.hooks.despawn(e.kind, e.obj, e.id, e.base); if (e.obj) this.objs.delete(e.obj); e.shown = null; e.hold = null; if (!e.base) e.obj = null; this.ents.delete(e.id); this.busy.delete(e); }

  // bring everything to the moment being shown
  show(local, dt) {
    if (this.offset === null) return;
    const now = local - this.offset - this.delay;
    this.now = now > this.now + 0.5 || now < this.now - 0.5 ? now : Math.max(this.now, this.now + dt + Math.max(-dt * 0.12, Math.min(dt * 0.12, (now - this.now - dt) * 0.15)));
    for (const e of this.busy) {
      if (e.goneAt && e.goneAt <= this.now) { this.remove(e); continue; }
      if (!e.buf.length) { this.busy.delete(e); continue; }
      const lagWant = ((e.step || 1) - 1) * this.gap; e.lag += Math.max(-dt * 0.3, Math.min(dt * 0.3, lagWant - e.lag));
      const T = this.now - e.lag, B = e.buf;
      if (B[0].t > T && !e.obj) continue;   // not there yet
      while (B.length > 1 && B[1].t <= T) B.shift();
      const a = B[0], b = B[1] && B[1].t > a.t ? B[1] : null;
      if (!e.obj && e.askAt > local) continue;   // the game wasn't ready for it a moment ago
      if (!e.obj) { e.askAt = local + 0.1; const v = this.values(e, a.p); const obj = this.hooks.spawn(e.kind, e.id, v); if (!obj) continue; e.obj = obj; this.objs.set(obj, e.id); e.shown = null; e.still = null; e.marked = false; }
      if (e.still !== a || b) this.apply(e, a, b, T);
      if (e.marks && !e.marked) { e.marked = true; for (const m of e.marks) this.cues.play(m); }
      if (e.still === a && B.length === 1 && !e.goneAt && Math.abs(lagWant - e.lag) < 1e-4) this.busy.delete(e);
    }
    while (this.queue.length && this.queue[0].t <= this.now) { const q = this.queue.shift(); this.late = this.now - q.t > 1.5; this.playCue(q.b); this.stats.cues++; }   // late: the page was asleep; catch up quietly
  }
  values(e, p) { const o = {}; e.kind.fields.forEach((f, i) => { o[f.key] = f.ref ? this.objOf(p[i]) : f.unpack(p[i]); }); return o; }
  apply(e, a, b, T) {
    const F = e.kind.fields, first = !e.shown, S = e.shown || (e.shown = new Array(F.length)), landed = b && b.t <= T;
    if (b && landed) { a = b; b = null; }
    let rest = !b;   // nothing on its way, and pointing at nobody: no need to look at it again until it changes
    let k = b ? Math.max(0, Math.min(1, (T - a.t) / (b.t - a.t))) : 0;
    // a jump (a respawn, a door) is a jump, not a slide across town
    if (b && e.kind.x !== undefined) { const fx = F[e.kind.x], dx = (b.p[e.kind.x] - a.p[e.kind.x]) * fx.step0, dz = (b.p[e.kind.z] - a.p[e.kind.z]) * fx.step0; if (Math.hypot(dx, dz) > Math.max(4, (b.t - a.t) * 90)) k = k < 0.5 ? 0 : 1; }
    for (let i = 0; i < F.length; i++) {
      const f = F[i]; let v = a.p[i]; if (f.ref && v) rest = false;
      if (f.blend && b && b.p[i] !== v) v = f.blend === "turn" ? v + ((((b.p[i] - v) % 1024) + 1536) % 1024 - 512) * k : v + (b.p[i] - v) * k;
      if (!first && S[i] === v && !f.ref) continue;
      S[i] = v; if (e.hold && !f.ref) { e.seen[f.key] = f.unpack(v); if (e.hold.has(f.key)) continue; }
      f.set(e.obj, f.ref ? this.objOf(v) : f.unpack(v), first);
    }
    e.still = rest && !e.hold ? a : null;
  }
  // each kind's entities that are up right now
  *each(name) { for (const e of this.ents.values()) if (e.obj && e.kind.name === name) yield e; }
}
