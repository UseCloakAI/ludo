/* MIDI sources: BitMidi search + AI-suggested direct URLs. Every file is downloaded, parsed and stored (R2 or KV)
   by sha256 before it can be returned, so results are real, playable files (no hallucinated links). */
import { parseMidi } from './midi.js';
import { blobs } from './store.js';
import { gmName, label, family } from './gm.js';

const MAX_BYTES = 1 << 20; // 1 MB: real song MIDIs are 5-200 KB
const UA = { 'user-agent': 'LudoEncore/0.1 (+https://ludo.usecloak.org)' };

export async function bitmidi(term, limit = 6) {
  try {
    const r = await fetch(`https://bitmidi.com/api/midi/search?q=${encodeURIComponent(term)}&page=0&pageSize=${limit}`,
      { headers: UA, signal: AbortSignal.timeout(8000), cf: { cacheTtl: 86400, cacheEverything: true } });
    if (!r.ok) return [];
    const j = await r.json();
    return (j.result?.results || []).slice(0, limit).map((m) => ({
      name: m.name, source: 'bitmidi', page: m.url ? new URL(m.url, 'https://bitmidi.com').href : null,
      url: new URL(m.downloadUrl, 'https://bitmidi.com').href,
    })).filter((m) => m.url);
  } catch { return []; }
}

export function allowed(env, url) {
  try {
    const u = new URL(url);
    const hosts = env.MIDI_HOSTS.split(',').map((h) => h.trim());
    return u.protocol === 'https:' && hosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  } catch { return false; }
}

async function sha256(buf) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Download, verify, describe, store. Returns null for anything that isn't a usable MIDI.
export async function load(env, cand) {
  try {
    const r = await fetch(cand.url, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(8000) });
    if (!r.ok || +(r.headers.get('content-length') || 0) > MAX_BYTES) return null;
    const buf = await r.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) return null;
    const midi = parseMidi(buf);
    midi.stems = midi.stems.map((s) => ({ ...s, gm: s.drums ? 'percussion' : gmName(s.program), label: s.drums ? 'Drums' : label(s.program), family: s.drums ? 'drums' : family(s.program) }));
    const sha = await sha256(buf);
    const key = `midi/${sha}.mid`;
    if (!(await blobs(env).head(key))) await blobs(env).put(key, buf);
    return { ...cand, id: sha.slice(0, 16), sha256: sha, bytes: buf.byteLength, midi };
  } catch { return null; }
}
