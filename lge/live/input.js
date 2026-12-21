/* Ludo Live input: what a player sends. Clients say which buttons are down and where they're looking, never what
   came of it. Every control goes through the same list of keys, so a new control needs no new message. */
import { Reader } from "./codec.js";

export const STEP_MAX = 60;   // ms of play one command may cover
const TAU = Math.PI * 2, q16 = (a) => Math.round((((a % TAU) + TAU) % TAU) / TAU * 65535), b8 = (v) => Math.round(Math.max(-1, Math.min(1, v || 0)) * 127) + 128;

// cmd: { seq, ms, held: [key…], hit: [key…], yaw, pitch, pad: { lx, ly, r2, l2 } | null, extra: number[] }
export function writeCommands(w, keys, cmds, viewT) {
  w.u8(2).f64(viewT).uint(cmds.length);
  for (const c of cmds) {
    w.uint(c.seq).u8(Math.min(STEP_MAX, Math.max(1, Math.round(c.ms))));
    for (const l of [c.held, c.hit]) { const i = l.map((k) => keys.indexOf(k)).filter((x) => x >= 0); w.u8(Math.min(24, i.length)); for (const x of i.slice(0, 24)) w.u8(x); }
    const y = q16(c.yaw), p = q16(c.pitch); w.u8(y >> 8).u8(y & 255).u8(p >> 8).u8(p & 255);
    w.u8((c.pad ? 1 : 0) | (c.extra && c.extra.length ? 2 : 0)); if (c.pad) w.u8(b8(c.pad.lx)).u8(b8(c.pad.ly)).u8(b8(c.pad.r2)).u8(b8(c.pad.l2));
    if (c.extra && c.extra.length) { w.u8(c.extra.length); for (const x of c.extra) w.f32(x); }
  }
  return w;
}
// strict: anything out of shape throws, and the sender is dropped after a few
export function readCommands(bytes, keys) {
  const r = new Reader(bytes); r.u8(); const viewT = r.f64(), n = r.uint(), out = [];
  if (n > 40 || !Number.isFinite(viewT)) throw new RangeError("too many commands");
  const list = () => { const k = r.u8(), a = []; if (k > 24) throw new RangeError("too many keys"); for (let i = 0; i < k; i++) { const key = keys[r.u8()]; if (!key) throw new RangeError("unknown key"); a.push(key); } return a; };
  for (let i = 0; i < n; i++) {
    const seq = r.uint(), ms = r.u8(); if (!ms || ms > STEP_MAX) throw new RangeError("bad step");
    const held = list(), hit = list(), yaw = ((r.u8() << 8) | r.u8()) / 65535 * TAU, p = ((r.u8() << 8) | r.u8()) / 65535 * TAU, f = r.u8();
    const pad = f & 1 ? { on: true, lx: (r.u8() - 128) / 127, ly: (r.u8() - 128) / 127, r2: Math.max(0, (r.u8() - 128) / 127), l2: Math.max(0, (r.u8() - 128) / 127) } : null;
    let extra = null; if (f & 2) { const k = r.u8(); if (k > 8) throw new RangeError("too much"); extra = []; for (let j = 0; j < k; j++) { const x = r.f32(); if (!Number.isFinite(x)) throw new RangeError("bad number"); extra.push(x); } }
    out.push({ seq, ms, held, hit, yaw, pitch: p > Math.PI ? p - TAU : p, pad, extra });
  }
  return { viewT, cmds: out };
}
