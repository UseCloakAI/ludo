/* MIDI sources, all pulled server-side through Cloak's server (cloak-api /v1/raw, /v1/file, /v1/search):
   1. BitMidi search (fast path)
   2. Web search fallback: Cloak web search → direct .mid links + pages that may hold them → read each page and
      pull its MIDI download links
   Every candidate is downloaded, parsed and stored by sha256 before it can be returned, so results are real,
   playable files (no hallucinated or dead links). */
import { parseMidi } from './midi.js';
import { blobs } from './store.js';
import { gmName, label, family } from './gm.js';
import { cloakRaw, cloakRead, cloakSearch } from '../cloak.js';

const APP = 'encore';
const MAX_BYTES = 1 << 20; // 1 MB: real song MIDIs are 5-200 KB
const MIDI_EXT = /\.(mid|midi|kar)(?:$|[?#])/i;

export const words = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !['the', 'and', 'midi', 'mid', 'file', 'download', 'free'].includes(w));
// share of the target's title words found in a string (0..1)
export const match = (target, s) => { const t = words(target.title), n = String(s || '').toLowerCase(); return t.length ? t.filter((w) => n.includes(w)).length / t.length : 0; };

export async function bitmidi(env, term, limit = 6) {
  try {
    const r = await cloakRaw(env, APP, `https://bitmidi.com/api/midi/search?q=${encodeURIComponent(term)}&page=0&pageSize=${limit}`, 8000);
    if (!r.ok) return [];
    const j = await r.json();
    return (j.result?.results || []).slice(0, limit).map((m) => ({
      name: m.name, source: 'bitmidi', page: m.url ? new URL(m.url, 'https://bitmidi.com').href : null,
      url: new URL(m.downloadUrl, 'https://bitmidi.com').href,
    })).filter((m) => m.url);
  } catch { return []; }
}

// MIDI download links in a page: hrefs ending .mid/.midi/.kar, plus download-style links that mention midi
// (sites like freemidi / midiworld hide the extension behind a download route). Validation weeds out misses.
export function midiLinks(html, base) {
  const out = new Map();
  for (const m of String(html).matchAll(/<a\b[^>]*?href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
    let u; try { u = new URL(m[1].replace(/&amp;/g, '&'), base); } catch { continue; }
    if (!/^https?:$/.test(u.protocol)) continue;
    const text = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const direct = MIDI_EXT.test(u.pathname);
    const dl = !direct && /download|getter|get[-_]?midi|\/dl\//i.test(u.href + ' ' + text) && /mid/i.test(u.href + ' ' + text + ' ' + base);
    if ((direct || dl) && !out.has(u.href)) out.set(u.href, { url: u.href, name: text || decodeURIComponent(u.pathname.split('/').pop() || u.hostname), direct });
  }
  return [...out.values()].sort((a, b) => b.direct - a.direct);
}

// Web fallback: search, then dig .mid links out of the best-looking pages. Bounded so a search stays well under
// Cloudflare's per-request subrequest cap: ≤3 searches, ≤5 pages read, ≤10 links returned.
export async function webFind(env, target, onPages = () => {}) {
  const who = [target.artist, target.title].filter(Boolean).join(' ');
  const queries = [...new Set([`${who} midi`, `"${target.title}" midi file download`, `${target.title} ${target.artist || ''} .mid`.trim()])].slice(0, 3);
  const items = (await Promise.all(queries.map((query) => cloakSearch(env, { app: APP, query }).then((r) => r.items).catch(() => [])))).flat();
  const seen = new Set(), direct = [], pages = [];
  for (const it of items) {
    const url = it.link || it.url;
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const score = match(target, `${it.title} ${it.snippet} ${url}`) + (/midi|\.mid/i.test(`${it.title} ${url}`) ? 0.5 : 0);
    if (MIDI_EXT.test(url)) direct.push({ name: it.title || url.split('/').pop(), source: 'web', page: null, url, score: score + 1 });
    else if (!/youtube\.com|youtu\.be|spotify\.com|apple\.com|wikipedia\.org|reddit\.com|facebook\.com|tiktok\.com|instagram\.com/i.test(url)) pages.push({ url, title: it.title, score });
  }
  pages.sort((a, b) => b.score - a.score);
  onPages(Math.min(5, pages.length) + direct.length);
  const crawled = await Promise.all(pages.slice(0, 5).map(async (p) => {
    const f = await cloakRead(env, APP, p.url).catch(() => null);
    if (!f || f.binary || !f.content) return [];
    return midiLinks(f.content, f.url || p.url).slice(0, 8).map((l) => ({
      name: l.name, source: 'web', page: p.url, url: l.url, score: p.score + match(target, `${l.name} ${l.url}`) + (l.direct ? 0.3 : 0),
    }));
  }));
  return [...direct, ...crawled.flat()].sort((a, b) => b.score - a.score).slice(0, 10);
}

async function sha256(buf) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Download (through Cloak), verify, describe, store. Returns null for anything that isn't a usable MIDI.
export async function load(env, cand) {
  try {
    const r = await cloakRaw(env, APP, cand.url, 10000);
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
