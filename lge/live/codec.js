/* Ludo Live wire format: a growable binary writer and its reader. Numbers are varints, so small values cost one byte.
   `any` carries the arguments of a cue (cues.js): plain values, vectors and references to entities. */
export class Writer {
  constructor(size = 1024) { this.b = new Uint8Array(size); this.v = new DataView(this.b.buffer); this.n = 0; }
  room(k) {
    if (this.n + k <= this.b.length) return;
    const b = new Uint8Array(Math.max(this.b.length * 2, this.n + k)); b.set(this.b); this.b = b; this.v = new DataView(b.buffer);
  }
  u8(x) { this.room(1); this.b[this.n++] = x; return this; }
  f32(x) { this.room(4); this.v.setFloat32(this.n, x); this.n += 4; return this; }
  f64(x) { this.room(8); this.v.setFloat64(this.n, x); this.n += 8; return this; }
  // unsigned, up to 2^53
  uint(x) { this.room(8); while (x >= 128) { this.b[this.n++] = (x % 128) | 128; x = Math.floor(x / 128); } this.b[this.n++] = x; return this; }
  int(x) { return this.uint(x < 0 ? -x * 2 - 1 : x * 2); }
  bytes(a) { this.uint(a.length); this.room(a.length); this.b.set(a, this.n); this.n += a.length; return this; }
  str(s) { return this.bytes(enc.encode(s)); }
  done() { return this.b.slice(0, this.n); }
  reset() { this.n = 0; return this; }
}
const enc = new TextEncoder(), dec = new TextDecoder();

export class Reader {
  constructor(b) { this.b = b instanceof Uint8Array ? b : new Uint8Array(b); this.v = new DataView(this.b.buffer, this.b.byteOffset, this.b.byteLength); this.n = 0; }
  get left() { return this.b.length - this.n; }
  need(k) { if (this.n + k > this.b.length) throw new RangeError("Ludo Live: message cut short"); }
  u8() { this.need(1); return this.b[this.n++]; }
  f32() { this.need(4); const x = this.v.getFloat32(this.n); this.n += 4; return x; }
  f64() { this.need(8); const x = this.v.getFloat64(this.n); this.n += 8; return x; }
  uint() { let x = 0, m = 1; for (let i = 0; i < 8; i++) { const c = this.u8(); x += (c & 127) * m; if (c < 128) return x; m *= 128; } throw new RangeError("Ludo Live: bad number"); }
  int() { const x = this.uint(); return x % 2 ? -(x + 1) / 2 : x / 2; }
  bytes() { const k = this.uint(); this.need(k); const a = this.b.subarray(this.n, this.n + k); this.n += k; return a; }
  str() { return dec.decode(this.bytes()); }
}

/* Any plain value. refs.name(o) turns a game object into a small plain description of it (or undefined when it isn't an
   entity), refs.find(d) turns that back into the object on the other side. Functions and unknown objects are dropped. */
const T = { undef: 0, nul: 1, no: 2, yes: 3, int: 4, num: 5, str: 6, arr: 7, obj: 8, vec: 9, ref: 10 };
export function writeAny(w, v, refs, depth = 0) {
  if (v === undefined || typeof v === "function" || depth > 6) return w.u8(T.undef);
  if (v === null) return w.u8(T.nul);
  if (v === true) return w.u8(T.yes);
  if (v === false) return w.u8(T.no);
  if (typeof v === "number") {
    if (Number.isInteger(v) && Math.abs(v) < 1e15) return w.u8(T.int).int(v);
    return w.u8(T.num).f32(v);
  }
  if (typeof v === "string") return w.u8(T.str).str(v);
  if (v.isVector3 === true) return w.u8(T.vec).f32(v.x).f32(v.y).f32(v.z);
  if (Array.isArray(v) || ArrayBuffer.isView(v)) { w.u8(T.arr).uint(v.length); for (const x of v) writeAny(w, x, refs, depth + 1); return w; }
  const r = refs && refs.name(v);
  if (r !== undefined) { w.u8(T.ref); return writeAny(w, r, null, depth + 1); }
  if (Object.getPrototypeOf(v) !== Object.prototype) return w.u8(T.undef);
  const keys = Object.keys(v).filter((k) => v[k] !== undefined && typeof v[k] !== "function");
  w.u8(T.obj).uint(keys.length);
  for (const k of keys) { w.str(k); writeAny(w, v[k], refs, depth + 1); }
  return w;
}
export function readAny(r, refs, depth = 0) {
  if (depth > 8) throw new RangeError("Ludo Live: value nested too deep");
  const t = r.u8();
  switch (t) {
    case T.undef: return undefined;
    case T.nul: return null;
    case T.yes: return true;
    case T.no: return false;
    case T.int: return r.int();
    case T.num: return r.f32();
    case T.str: return r.str();
    case T.vec: { const x = r.f32(), y = r.f32(), z = r.f32(); return refs && refs.vec ? refs.vec(x, y, z) : { x, y, z }; }
    case T.arr: { const n = r.uint(); if (n > r.left) throw new RangeError("Ludo Live: bad list"); const a = []; for (let i = 0; i < n; i++) a.push(readAny(r, refs, depth + 1)); return a; }
    case T.obj: { const n = r.uint(); if (n > r.left) throw new RangeError("Ludo Live: bad object"); const o = {}; for (let i = 0; i < n; i++) { const k = r.str(), v = readAny(r, refs, depth + 1); if (k !== "__proto__") o[k] = v; } return o; }
    case T.ref: { const d = readAny(r, null, depth + 1); return refs ? refs.find(d) : d; }
  }
  throw new RangeError("Ludo Live: unknown value");
}
