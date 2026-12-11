/* Encore API client, streaming SSE search reader, and local library persistence. */

import { isBeta, BETA_HOST } from '../../src/channel.js';

const STORAGE_KEY = 'encore_library_v1';

/* On Ludo's Beta channel the beta Encore is installed onto Ludo's regular address, whose /api runs main's Worker.
   Send Encore's API calls to the beta build's own Worker then, so beta features (lyrics, split on demand) work.
   Audio and stem files stay on this address: both Workers share the same storage. */
const API = isBeta() ? BETA_HOST.replace(/\/$/, '') : '';
const CACHE_NAME = 'encore-media-v1';

/**
 * Streams a song search via POST /api/encore/search (SSE).
 * Calls onStatus(statusEvent) for each live status/progress update.
 * Resolves with the final search result payload.
 */
export function searchSongs(query, { limit = 5, signal, onStatus } = {}) {
  return postStream(`${API}/api/encore/search`, { q: query, limit, stream: true }, { signal, onStatus });
}

/**
 * Splits a song into stems (POST /api/encore/split, SSE), only when the player's Separate button asks.
 * Resolves { mode, split, stems }: stems with urls when the server split it, url-less ones for the browser splitter.
 */
export function splitSong(sha256, { signal, onStatus } = {}) {
  return postStream(`${API}/api/encore/split`, { sha256, stream: true }, { signal, onStatus });
}

/** Lyrics for a song (POST /api/encore/lyrics): { found, synced, source, duration, lines: [{ t, text, words? }] }. */
export async function fetchLyrics({ title, artist, durationSec }, { signal } = {}) {
  const body = JSON.stringify({ title, artist, durationSec });
  let last = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 1200 * attempt));
    try {
      const res = await fetch(`${API}/api/encore/lyrics`, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal });
      if (res.ok) return await res.json();
      last = new Error(res.status === 429 ? 'Too many requests right now. Try again in a moment.' : `lyrics ${res.status}`);
      if (res.status === 404 || res.status === 403) break;
    } catch (e) {
      if (signal?.aborted) throw e;
      last = e;
    }
  }
  throw last || new Error('Couldn’t reach Encore.');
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
