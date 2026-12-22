/* Ludo Live cues: one-off things that happen (a shot, a dent, someone going down), shared without a message per feature.

   A game marks a function as shared once:
     die = cues.cue("ped.die", die, { at: (pd) => pd.h.group.position, keep: (pd) => pd });
     damage = cues.rule(damage);
   - a CUE shows something or moves a body from one state to another. The server runs it and records the call; every
     client nearby runs the same function with the same arguments. `keep` stores it on an entity (a dent, a lost lamp), so
     someone who arrives later has it replayed when that entity comes into view.
   - a RULE decides something (damage, crime, who panics). Only the server (or a single-player game) runs it; on a client
     it does nothing and the server's cues and state say what came of it.
   Playing alone, both are the plain function. Each cue has a number and is applied once, in order. */
import { Writer, Reader, writeAny, readAny } from "./codec.js";

const nothing = () => undefined;
export class Cues {
  constructor() { this.mode = "alone"; this.list = []; this.byName = new Map(); this.depth = 0; this.replaying = 0; this.actor = null; this.sink = null; this.refs = null; this.kept = new WeakMap(); this.markNo = 0; this.outer = null; }
  /* opt.at(...args) → { x, z } where it happened (null: everyone gets it); opt.keep(...args) → the entity it stays on;
     opt.same(...args) → a key: a newer kept cue with the same key replaces the older; opt.max → how many stay (default 16);
     opt.predicted: the player who causes it has already seen it on their own screen, so it isn't sent back to them;
     opt.drawn: nothing but drawing: a server passes it on without running it;
     opt.reach: how far away it's sent; opt.args(args) → what to send, when that's less than what was passed */
  cue(name, fn, opt = {}) {
    if (this.byName.has(name)) { const d = this.byName.get(name); d.fn = fn; return d.call; }
    const self = this, d = { name, fn, opt, id: this.list.length };
    d.call = function (...a) {
      if (self.mode === "alone") return d.fn.apply(this, a);
      if (self.mode === "client") return self.replaying || opt.predicted ? d.fn.apply(this, a) : undefined;
      if (opt.drawn) { self.record(d, a); return undefined; }
      const outer = self.outer, c = self.record(d, a); if (!self.depth) self.outer = c;
      self.depth++;
      try { return d.fn.apply(this, a); } finally { self.depth--; self.outer = outer; }
    };
    this.list.push(d); this.byName.set(name, d);
    return d.call;
  }
  rule(fn, onClient = nothing) {
    const self = this;
    return function (...a) {
      if (self.mode === "alone") return fn.apply(this, a);
      if (self.mode === "client") return onClient.apply(this, a);
      const d = self.depth, o = self.outer; self.depth = 0; self.outer = null;   // what a rule sets off is recorded on its own, even inside a cue
      try { return fn.apply(this, a); } finally { self.depth = d; self.outer = o; }
    };
  }
  // the same for methods of an object
  cues(obj, prefix, table) { for (const [k, opt] of Object.entries(table)) if (typeof obj[k] === "function") obj[k] = this.cue(prefix + "." + k, obj[k].bind(obj), opt || {}); return obj; }
  rules(obj, names) { for (const k of names) if (typeof obj[k] === "function") obj[k] = this.rule(obj[k].bind(obj)); return obj; }

  record(d, a) {
    const o = d.opt, keep = o.keep && o.keep(...a);
    if (this.depth && !keep) return null;
    const w = this.w || (this.w = new Writer(256)); w.reset();
    const args = o.args ? o.args(a) : a; w.uint(d.id).uint(args.length); for (const x of args) writeAny(w, x, this.refs);
    const bytes = w.done(); let mark = 0;
    if (keep) {
      mark = ++this.markNo;
      let l = this.kept.get(keep); if (!l) this.kept.set(keep, (l = []));
      const key = o.same ? d.name + ":" + o.same(...a) : null;
      if (key) { const i = l.findIndex((k) => k.key === key); if (i >= 0) l.splice(i, 1); }
      l.push({ key, bytes, d, n: mark }); const mine = l.filter((k) => k.d === d);
      if (mine.length > (o.max || 16)) l.splice(l.indexOf(mine[0]), 1);
    }
    if (!this.sink) return null;
    const p = o.at ? o.at(...a) : null;
    // `outer`: it happened as part of another cue, which draws it for whoever gets that one
    const c = { bytes, x: p ? p.x : 0, z: p ? p.z : 0, all: !p, reach: o.reach || 140, skip: o.predicted ? this.actor : null, keep, mark, outer: this.depth ? this.outer : null };
    this.sink(c); return c;
  }
  marks(e) { const l = this.kept.get(e); return l && l.length ? l : null; }
  forget(e) { this.kept.delete(e); }
  // run one on a client; a bad one is dropped, never thrown
  play(bytes, late = false) {
    this.replaying++; this.late = late; this.lastKeep = null;
    try {
      const r = new Reader(bytes), d = (this.wire || this.list)[r.uint()]; if (!d) return false;
      const n = r.uint(), a = []; for (let i = 0; i < n; i++) a.push(readAny(r, this.refs));
      if (d.opt.needs && !d.opt.needs(...a)) return d;
      if (d.opt.keep) { this.lastKeep = d.opt.keep(...a) || null; if (!this.lastKeep) return d; }
      d.fn(...a); return d;
    } catch (e) { if (!this.quiet) console.warn("Ludo Live: a cue failed", e); return false; }
    finally { this.replaying--; this.late = false; }
  }
  // the other side may have marked its functions in a different order: it says which number is which when you join
  names() { return this.list.map((d) => d.name); }
  adopt(names) { this.wire = names.map((n) => this.byName.get(n) || null); return names.filter((n) => !this.byName.has(n)); }
}
