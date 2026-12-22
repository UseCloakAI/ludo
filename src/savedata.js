/* Save slots: which localStorage keys make up each cloud save. `ludo` is Ludo's own settings; every game with
   a `save` in games.js is one slot (its key prefix). Fields listed in `local` stay per computer: they're left
   out of what's uploaded and kept as they are when a save comes down. No imports beyond the catalogue, so
   migrate.js can run before anything else reads storage. */
import { GAMES } from './games.js';

const SPECS = {
  ludo: { keys: ['ludo.settings'], local: { 'ludo.settings': ['perf', 'shell', 'dock'] } },
  ...Object.fromEntries(GAMES.filter((g) => g.save).map((g) => [g.id, g.save])),
};
export const SLOTS = Object.keys(SPECS);
const owns = (s, k) => s.keys ? s.keys.includes(k) : k.startsWith(s.prefix) && !(s.skip || []).includes(k);
export const slotOf = (k) => SLOTS.find((id) => owns(SPECS[id], k)) || null;

function strip(fields, v, keepFrom) {
  try {
    const o = JSON.parse(v);
    if (!o || typeof o !== 'object' || Array.isArray(o)) return v;
    const old = keepFrom ? JSON.parse(keepFrom) || {} : {};
    for (const f of fields) { if (keepFrom && f in old) o[f] = old[f]; else delete o[f]; }
    return JSON.stringify(o);
  } catch (e) { return v; }
}

// { key: string } for a slot. raw: the values exactly as stored (a migration carries everything).
export function readSlot(id, { raw = false } = {}) {
  const s = SPECS[id], out = {};
  if (!s) return out;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!owns(s, k)) continue;
    const v = localStorage.getItem(k);
    out[k] = !raw && s.local && s.local[k] ? strip(s.local[k], v) : v;
  }
  return out;
}
// Replace a slot's keys with `data` (keys it doesn't have are removed). Per-computer fields survive.
export function writeSlot(id, data, { raw = false } = {}) {
  const s = SPECS[id]; if (!s) return;
  for (const k of Object.keys(readSlot(id, { raw: true }))) if (!(k in data)) localStorage.removeItem(k);
  for (const [k, v] of Object.entries(data)) {
    if (typeof v !== 'string' || !owns(s, k)) continue;
    const cur = localStorage.getItem(k);
    localStorage.setItem(k, !raw && s.local && s.local[k] && cur ? strip(s.local[k], v, cur) : v);
  }
}

// A short fingerprint of a slot's data (order of keys doesn't matter)
export function hash(data) {
  const str = JSON.stringify(Object.keys(data).sort().map((k) => [k, data[k]]));
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36) + ':' + str.length;
}
export const same = (a, b) => hash(a) === hash(b);
export const empty = (d) => !d || !Object.keys(d).length;
