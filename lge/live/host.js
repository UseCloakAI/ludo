/* Ludo Live host: the server side of replication. The game hands it the entities that exist right now, once per
   snapshot; it gives each a network ID, works out what every player can see, and sends only what changed since that
   player's last snapshot. Everything travels on one reliable, ordered link, so nothing needs acknowledging twice.

   Frame: 2 | tick | server ms | last command run | own state | removed IDs | updates | cues */
import { Writer } from "./codec.js";

export const FRAME = { snap: 2, hello: 1, note: 3, pong: 4 };
export class Host {
  constructor(schema, cues, opt = {}) {
    this.schema = schema; this.cues = cues; this.opt = { near: 55, mid: 120, ...opt };
    this.ids = new WeakMap(); this.ents = new Map(); this.next = opt.firstId || 100000; this.tick = 0;
    this.base = new Map(); this.gone = new Set(); this.pending = []; this.cueNo = 0; this.w = new Writer(8192); this.names = new Map();
    cues.refs = this.refs();
    cues.sink = (c) => { c.n = ++this.cueNo; this.pending.push(c); };
  }
  refs() {
    return { name: (v) => { const id = this.ids.get(v); return id !== undefined ? id : this.opt.name ? this.opt.name(v) : undefined; } };
  }
  idOf(e) { if (!e) return 0; let id = this.ids.get(e); if (id === undefined) { id = this.next++; this.ids.set(e, id); } return id; }
  // the same pooled object, but someone (or something) new: everyone drops the old one and meets the new
  renew(e) { this.cues.forget(e); const id = this.ids.get(e); if (id !== undefined && !this.base.has(id)) this.ids.set(e, this.next++); }
  // entities every client already has from building the same world: only their changes are ever sent
  baseline(kindName, list) {
    const kind = this.schema.byName[kindName];
    for (const e of list) { const id = this.base.size + 1; this.ids.set(e, id); this.base.set(id, { e, kind, p: this.pack(kind, e) }); }
  }
  pack(kind, e) {
    const F = kind.fields, p = new Array(F.length);
    for (let i = 0; i < F.length; i++) { const f = F[i], v = f.get(e); p[i] = f.ref ? this.idOf(v) : f.pack(v); }
    return p;
  }
  // once per snapshot: begin(), add(kind, entity) for everything that exists, commit()
  begin() { this.tick++; this.seen = new Map(); }
  // idle: the game says nothing is likely to have changed about it, so it's only looked over now and then
  add(kindName, e, idle = false) {
    const kind = this.schema.byName[kindName], id = this.idOf(e); if (this.seen.has(id)) return;
    if (idle && (this.tick + id) % 4) { const was = this.ents.get(id); if (was && was.e === e) { this.seen.set(id, was); return; } }
    const p = this.pack(kind, e);
    this.seen.set(id, { id, e, kind, p, x: kind.x === undefined ? 0 : kind.fields[kind.x].unpack(p[kind.x]), z: kind.z === undefined ? 0 : kind.fields[kind.z].unpack(p[kind.z]) });
  }
  commit() {
    this.ents = this.seen;
    for (const id of this.base.keys()) if (!this.ents.has(id)) this.gone.add(id); else this.gone.delete(id);
    this.cueBatch = this.pending; this.pending = [];
  }
  client(extra = {}) { return { sent: new Map(), told: new Set(), cueFrom: this.cueNo, fresh: true, bytes: 0, frames: 0, ...extra }; }
  /* what this player gets now. me: their own entity; at: { x, z } what they're looking at;
     own: their private state (any plain value) */
  frame(cl, { me, at, ack = 0, own, now }) {
    const w = this.w.reset(), full = cl.fresh; cl.fresh = false;
    w.u8(FRAME.snap).uint(this.tick).f64(now).uint(ack).u8(full ? 1 : 0);
    w.bytes(own || NONE);
    // who's in sight
    const out = [], drop = [];
    for (const [id, s] of cl.sent) { const e = this.ents.get(id); if (!e) { drop.push(id); cl.sent.delete(id); } else if (!this.base.has(id) && !this.sees(e, at, me, 1.18)) { drop.push(id); cl.sent.delete(id); } }   // (a parked car they've already been told about stays told)
    for (const id of this.gone) if (!cl.told.has(id)) { cl.told.add(id); (cl.lost || (cl.lost = new Set())).add(id); drop.push(id); }
    for (const id of cl.told) if (!this.gone.has(id)) cl.told.delete(id);
    for (const e of this.ents.values()) {
      const s = cl.sent.get(e.id); if (!s && !this.sees(e, at, me, 1)) continue;
      const d = e.e === me ? 0 : Math.hypot(e.x - at.x, e.z - at.z);
      const step = e.kind.steady || d < this.opt.near ? 1 : d < this.opt.mid ? 2 : 4;
      if (s && !full && (this.tick + e.id) % step) continue;
      out.push(e, step, d);
    }
    w.uint(drop.length); for (const id of drop) w.uint(id);
    const at0 = w.n; let n = 0; w.room(4); w.n += 2;
    for (let i = 0; i < out.length; i += 3) if (this.update(w, cl, out[i], out[i + 1])) n++;
    w.v.setUint16(at0, n);
    const cues = [];
    for (const c of this.cueBatch) {
      if (c.n <= cl.cueFrom) continue;
      let go = !c.outer && (c.all || Math.hypot(c.x - at.x, c.z - at.z) < c.reach);
      if (c.keep) {   // it stays on something: whoever has that thing gets it exactly once, however far off they are
        const id = this.ids.get(c.keep), s = cl.sent.get(id);
        if (!s) { if (!c.outer && go && !this.base.has(id) && !this.ents.has(id)) go = true; else go = false; }
        else if (c.mark <= s.mark) go = false;
        else { s.mark = c.mark; go = !(c.outer && c.outer.to === cl); }
      }
      if (go) c.to = cl;
      if (go && c.skip !== me) cues.push(c);
    }
    cl.cueFrom = this.cueNo;
    w.uint(cues.length); for (const c of cues) w.uint(c.n).bytes(c.bytes);
    const b = w.done(); cl.bytes += b.length; cl.frames++; return b;
  }
  sees(e, at, me, slack) {
    if (e.e === me || e.kind.always) return true;
    const r = (e.kind.reach || 200) * slack; return Math.abs(e.x - at.x) < r && Math.abs(e.z - at.z) < r;
  }
  update(w, cl, e, step) {
    const F = e.kind.fields; let s = cl.sent.get(e.id), isNew = false;
    // (something they started with, then heard was gone, comes back as new: they've put it away)
    const b = cl.lost && cl.lost.has(e.id) ? null : this.base.get(e.id);
    if (!s) { isNew = true; s = { p: b ? b.p.slice() : e.kind.zero.slice(), mark: 0 }; }
    let any = isNew && !b;
    const mask = this.mask || (this.mask = []); mask.length = 0;
    for (let i = 0; i < F.length; i++) if (e.p[i] !== s.p[i] && (F[i].every === 1 || isNew || (this.tick + e.id) % F[i].every === 0)) mask.push(i);
    let marks = isNew ? this.cues.marks(e.e) : null; if (marks) { marks = marks.filter((m) => m.n > s.mark); if (!marks.length) marks = null; else s.mark = marks[marks.length - 1].n; }
    if (isNew) cl.sent.set(e.id, s);
    if (!any && !mask.length && !marks) return false;
    w.uint(e.id).u8((isNew ? 1 : 0) | (marks ? 2 : 0) | (step === 4 ? 8 : step === 2 ? 4 : 0)); if (isNew) w.u8(e.kind.index);
    w.uint(mask.length); let last = -1;
    for (const i of mask) { w.uint(i - last - 1); last = i; F[i].write(w, e.p[i], s.p[i]); s.p[i] = e.p[i]; }
    if (marks) { w.uint(marks.length); for (const m of marks) w.bytes(m.bytes); }
    return true;
  }
}
const NONE = new Uint8Array(0);
