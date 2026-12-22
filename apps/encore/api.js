/* Encore API client, streaming SSE search reader, and local library persistence. */

import { isBeta, BETA_HOST } from '../../src/channel.js';
import { firework, studioMatch } from './dj/catalog.js';
import { MATCH_SEC } from './lyrics.js';

const STORAGE_KEY = 'encore_library_v1';

/* On Ludo's Beta channel the beta Encore is installed onto Ludo's regular address, whose /api runs main's Worker.
   Only the lyrics fallback tries the beta build's own Worker (then this address). Search and split stay on this
   address, as they always have: the beta Worker can't be reached from the browser there. */
const API = isBeta() ? BETA_HOST.replace(/\/$/, '') : '';
const CACHE_NAME = 'encore-media-v1';

/**
 * Streams a song search via POST /api/encore/search (SSE).
 * Calls onStatus(statusEvent) for each live status/progress update.
 * Resolves with the final search result payload.
 */
// exclude: result ids and audio hashes marked "Not correct version"; the search looks again without them.
export function searchSongs(query, { limit = 5, signal, onStatus, skipStems = false, exclude = null } = {}) {
  return postStream('/api/encore/search', { q: query, limit, stream: true, ...(skipStems ? { skipStems: true } : {}),
    ...(exclude?.length ? { exclude } : {}) }, { signal, onStatus }).then(data => {
    if (!firework(query) || !data.results) return data;
    return { ...data, results: data.results.filter(studioMatch) };
  });
}

/**
 * Tells Encore's server this search result is the right version of its song (POST /api/encore/prefer), so later
 * searches for the song play it first. Resolves { shared, votes, needed }: shared is false while the song already
 * has a version more people agreed on.
 */
export async function preferVersion(id) {
  const res = await fetch('/api/encore/prefer', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(j.message || `Encore prefer ${res.status}`), { status: res.status });
  return j;
}

/**
 * A song's stems from Cloak Brain (POST /api/encore/split, SSE). Resolves { mode, split, stems } or throws with a
 * message for the player (Brain offline, or it couldn't separate this one). Ask through stem-store.js, which
 * remembers the answer and never asks twice at once.
 */
export function splitSong(sha256, { signal, onStatus } = {}) {
  return postStream('/api/encore/split', { sha256, stream: true }, { signal, onStatus });
}

/* ---------- Lyrics ----------
   1. LRCLIB straight from the browser (free, public, CORS-open): line-synced LRC when a match's length is close.
   2. Encore's backend (/api/encore/lyrics): LRCLIB again plus web LRC pages and plain lyrics read off the web.
      On the Beta channel it tries the beta Worker first, then this address.
   3. LRCLIB's plain lyrics (Encore times them against the vocals).
   Only when every one of these failed to answer does it throw; "nothing found" resolves { found: false }. */

const STAMP = /\[(\d{1,2}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g;
const stampSec = (m, s) => +m * 60 + parseFloat(String(s).replace(':', '.'));

export function parseLrc(text) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const stamps = [...raw.matchAll(STAMP)];
    if (!stamps.length) continue;
    let body = raw.replace(STAMP, '').trim();
    let words;
    if (/<\d{1,2}:\d{1,2}(?:\.\d{1,3})?>/.test(body)) {
      words = [];
      const re = /<(\d{1,2}):(\d{1,2}(?:\.\d{1,3})?)>\s*([^<]*)/g;
      let m;
      while ((m = re.exec(body))) if (m[3].trim()) words.push({ t: stampSec(m[1], m[2]), text: m[3].trim() });
      body = words.map((w) => w.text).join(' ');
      if (!words.length) words = undefined;
    }
    for (const st of stamps) out.push({ t: stampSec(st[1], st[2]), text: body, ...(words ? { words } : {}) });
  }
  out.sort((a, b) => a.t - b.t);
  return out.filter((l, i) => l.text || (i > 0 && out[i - 1].text));
}

const plainLines = (text) => String(text || '').split(/\r?\n/).map((x) => x.trim())
  .filter((x, i, a) => (x && !/^\[.*\]$/.test(x)) || (!x && a[i - 1]))
  .map((x) => ({ t: null, text: x }));

const fold = (x) => String(x || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/\s-\s.*$/, ' ').replace(/\b(feat|ft)\.?\s.*$/, ' ')
  .replace(/[^a-z0-9]+/g, ' ').trim();
const firstArtist = (a) => String(a || '').split(/\s*(?:&|,|\bx\b|\bfeat\.?|\bft\.?|\bwith\b|\band\b)\s*/i)[0].trim();

async function lrclib(path, signal) {
  const res = await fetch(`https://lrclib.net/api/${path}`, { signal: signal || AbortSignal.timeout(8000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`LRCLIB ${res.status}`);
  return res.json();
}

// A remix has its own lyrics (an added verse, a featured artist's part): only a release named as that remix counts.
const REMIX = /\b(remix|rmx)\b/i;
const loose = (x) => String(x || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim();
const featured = (title) => [...String(title || '').matchAll(/\b(?:feat|ft|with)\.?\s+([^)\]]+)/gi)]
  .flatMap((m) => m[1].split(/\s*(?:&|,|\band\b)\s*/i)).map(loose).filter(Boolean);

async function fromLrclibRemix({ title, artist, durationSec }) {
  const base = fold(title), who = firstArtist(artist), feats = featured(title);
  const isRemix = (x) => REMIX.test(x.trackName || '') && fold(x.trackName).includes(base)
    && (!who || fold(x.artistName).includes(fold(who).split(' ')[0]))
    && feats.every((f) => loose(`${x.trackName} ${x.artistName}`).includes(f));
  let list = [];
  if (durationSec) {
    const exact = await lrclib(`get?${new URLSearchParams({ track_name: title, ...(who ? { artist_name: who } : {}) })}&duration=${Math.round(durationSec)}`).catch(() => null);
    if (exact) list.push(exact);
  }
  const found = await lrclib(`search?${new URLSearchParams({ q: `${base} remix ${feats.join(' ')} ${who}`.replace(/\s+/g, ' ').trim() })}`).catch(() => []);
  if (Array.isArray(found)) list = list.concat(found);
  const pool = list.filter((x) => !x.instrumental && isRemix(x));
  if (!pool.length) return { found: false };
  const off = (x) => (durationSec && x.duration ? Math.abs(x.duration - durationSec) : Infinity);
  const synced = pool.filter((x) => x.syncedLyrics).sort((a, b) => off(a) - off(b))[0];
  if (synced && off(synced) <= MATCH_SEC) {
    return { found: true, synced: true, source: 'LRCLIB', duration: synced.duration || null, lines: parseLrc(synced.syncedLyrics) };
  }
  const plain = pool.find((x) => x.plainLyrics) || synced;
  return { found: true, synced: false, source: 'LRCLIB', duration: null,
    lines: plainLines(plain.plainLyrics || String(plain.syncedLyrics || '').replace(STAMP, '')) };
}

/* The song's own title from a stored label: "WASHED | ELEVATION RHYTHM" -> "WASHED" (an upload's title can carry
   the artist after a bar or a long dash). */
function songTitle(title, artist) {
  const t = String(title || '').trim();
  const who = [loose(artist), loose(firstArtist(artist))].filter(Boolean);
  const parts = t.split(/\s*[|｜•]\s*|\s+[–—]\s+/).map((x) => x.trim()).filter(Boolean);
  if (parts.length < 2) return t;
  return parts.find((x) => !who.includes(loose(x))) || t;
}

async function fromLrclib({ title, artist, durationSec }) {
  const name = fold(title) || String(title).trim();
  const who = firstArtist(artist);
  const q = new URLSearchParams({ track_name: name, ...(who ? { artist_name: who } : {}) });
  let list = [];
  if (durationSec) {
    const hit = await lrclib(`get?${q}&duration=${Math.round(durationSec)}`).catch(() => null);
    if (hit) list.push(hit);
  }
  if (!list.some((x) => x.syncedLyrics)) {
    const found = await lrclib(`search?${q}`);
    if (Array.isArray(found)) list = list.concat(found);
    if (!list.length) {
      const loose = await lrclib(`search?${new URLSearchParams({ q: `${name} ${who}`.trim() })}`).catch(() => []);
      if (Array.isArray(loose)) list = loose;
    }
  }
  const wantArtist = fold(who).split(' ')[0];
  let pool = list.filter((x) => !x.instrumental && fold(x.trackName).includes(name)
    && (!wantArtist || fold(x.artistName).includes(wantArtist)) && !REMIX.test(x.trackName || ''));
  if (!pool.length && durationSec) {
    // the artist name may be spelled another way: the title alone, kept only when its length matches this song
    const byTitle = await lrclib(`search?${new URLSearchParams({ track_name: name })}`).catch(() => []);
    pool = (Array.isArray(byTitle) ? byTitle : []).filter((x) => !x.instrumental && fold(x.trackName) === name
      && !REMIX.test(x.trackName || '') && x.duration && Math.abs(x.duration - durationSec) <= MATCH_SEC);
  }
  if (!pool.length) return { found: false };
  const off = (x) => (durationSec && x.duration ? Math.abs(x.duration - durationSec) : Infinity);
  const synced = pool.filter((x) => x.syncedLyrics).sort((a, b) => off(a) - off(b))[0];
  // a different cut (remix, live, radio edit) has other timings: only trust synced lyrics of the same length
  if (synced && off(synced) <= MATCH_SEC) {
    return { found: true, synced: true, source: 'LRCLIB', duration: synced.duration || null, lines: parseLrc(synced.syncedLyrics) };
  }
  const plain = pool.find((x) => x.plainLyrics) || synced;
  if (!plain) return { found: false };
  return { found: true, synced: false, source: 'LRCLIB', duration: null, lines: plainLines(plain.plainLyrics || String(plain.syncedLyrics || '').replace(STAMP, '')) };
}

async function fromBackend(payload, signal) {
  const body = JSON.stringify(payload);
  const bases = API ? [API, ''] : [''];
  let last = null;
  for (const base of bases) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, 1200));
      try {
        const res = await fetch(`${base}/api/encore/lyrics`, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal });
        if (res.ok) return await res.json();
        last = new Error(`Encore lyrics ${res.status}${base ? ' (beta)' : ''}`);
        if (res.status === 404 || res.status === 403) break;
      } catch (e) {
        if (signal?.aborted) throw e;
        last = new Error(`Encore lyrics unreachable${base ? ' (beta)' : ''}: ${e.message}`);
      }
    }
  }
  throw last || new Error('Encore lyrics unreachable');
}

/** Lyrics for a song: { found, synced, source, duration, lines: [{ t, text, words? }] }. */
export async function fetchLyrics({ title, artist, durationSec }, { signal } = {}) {
  title = songTitle(title, artist);
  if (REMIX.test(String(title || ''))) {
    const remix = await fromLrclibRemix({ title, artist, durationSec }).catch(() => null);
    if (remix?.found) return remix;
    // no lyrics listed for this remix: the original's words, shown untimed and marked as the original's
    const orig = await fetchLyrics({ title: String(title).replace(/\s*[([][^)\]]*\b(remix|rmx)\b[^)\]]*[)\]]|\s+-\s+.*\b(remix|rmx)\b.*$/gi, ''), artist, durationSec: 0 }, { signal });
    return orig?.found ? { ...orig, synced: false, duration: null, forOriginal: true, lines: orig.lines.map(({ text }) => ({ t: null, text })) } : orig;
  }
  const errors = [];
  const direct = await fromLrclib({ title, artist, durationSec }).catch((e) => { errors.push(`LRCLIB: ${e.message}`); return null; });
  if (direct?.found && direct.synced) return direct;
  const server = await fromBackend({ title, artist, durationSec }, signal).catch((e) => { errors.push(e.message); return null; });
  if (server?.found && (server.synced || !direct?.found)) return server;
  if (direct?.found) return direct;
  if (server || direct) return { found: false };
  console.warn('[encore] lyrics failed:', errors.join(' | '));
  const err = new Error('Couldn’t reach the lyrics services.');
  err.detail = errors.join(' · ');
  throw err;
}

export function retryDelay(response) {
  const value = response.headers.get('Retry-After');
  if (!value) return 0;
  const delay = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isFinite(delay) ? Math.max(0, delay) : 0;
}

async function postStream(url, body, { signal, onStatus } = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'text/event-stream',
    },
    body: JSON.stringify(body),
    signal,
  });

  const ctype = (res.headers.get('content-type') || '').toLowerCase();

  if (!res.ok) {
    let payload = null;
    try { payload = await res.json(); } catch {}
    const err = new Error(payload?.message || (res.status === 429
      ? 'Too many searches right now. Try again in a moment.'
      : 'Could not reach Encore search.'));
    err.code = payload?.error || `http_${res.status}`;
    err.status = res.status;
    if (res.status === 429) err.retryMs = retryDelay(res);
    throw err;
  }

  if (!ctype.includes('text/event-stream') || !res.body) {
    return await res.json();
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalResult = null;
  let streamError = null;

  const dispatchBlock = (block) => {
    if (!block.trim()) return;
    let eventName = 'message';
    const dataLines = [];
    for (const rawLine of block.split(/\r?\n/)) {
      if (!rawLine || rawLine.startsWith(':')) continue;
      const colon = rawLine.indexOf(':');
      const field = colon === -1 ? rawLine : rawLine.slice(0, colon);
      let val = colon === -1 ? '' : rawLine.slice(colon + 1);
      if (val.startsWith(' ')) val = val.slice(1);
      if (field === 'event') eventName = val;
      else if (field === 'data') dataLines.push(val);
    }
    if (!dataLines.length) return;
    let parsed;
    try { parsed = JSON.parse(dataLines.join('\n')); } catch { return; }

    if (eventName === 'status') {
      onStatus?.(parsed);
    } else if (eventName === 'result') {
      finalResult = parsed;
    } else if (eventName === 'error') {
      const err = new Error(parsed?.message || 'Search failed.');
      err.code = parsed?.error || 'server_error';
      err.status = parsed?.status || 500;
      streamError = err;
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buffer.search(/\r?\n\r?\n/)) !== -1) {
        const sepMatch = buffer.slice(idx).match(/^\r?\n\r?\n/);
        const block = buffer.slice(0, idx);
        buffer = buffer.slice(idx + (sepMatch ? sepMatch[0].length : 2));
        dispatchBlock(block);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) dispatchBlock(buffer);
  } finally {
    reader.releaseLock();
  }

  if (streamError) throw streamError;
  if (!finalResult) {
    const err = new Error('The search ended unexpectedly. Try again.');
    err.code = 'empty_stream';
    throw err;
  }
  return finalResult;
}

/**
 * Fetches an immutable audio, MIDI, or SoundFont resource with Cache Storage backing
 * so previously opened songs replay immediately and work offline.
 */
export async function fetchCached(url, type = 'arrayBuffer') {
  let cache = null;
  if (typeof caches !== 'undefined') {
    try { cache = await caches.open(CACHE_NAME); } catch {}
  }

  if (cache) {
    try {
      const hit = await cache.match(url);
      if (hit && hit.ok) {
        return type === 'json' ? await hit.json() : await hit.arrayBuffer();
      }
    } catch {}
  }

  const res = await fetch(url);
  if (!res.ok) {
    const err = new Error(`Failed to fetch ${url} (${res.status})`);
    err.status = res.status;
    throw err;
  }

  if (cache) {
    try { await cache.put(url, res.clone()); } catch {}
  }

  return type === 'json' ? await res.json() : await res.arrayBuffer();
}

export function loadLibrary() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list)
      ? list.filter((x) => x && x.id && x.active && (x.active.audio || x.active.midi || (Array.isArray(x.active.stems) && x.active.stems.length > 0)))
      : [];
  } catch {
    return [];
  }
}

export function saveLibrary(items) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {}
}
