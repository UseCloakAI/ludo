/* Turns a library entry into a DJ track: decoded stems (or the full song), measured tempo/grid/key/phrases and the
   deck's saved edits (grid nudges, BPM override, hot cues). Decoding reuses the Encore player's cache; analysis runs
   in a worker and is kept in IndexedDB per recording, so a song is only analysed once per device. */

import { inspectStems, aligned } from './separation.js';
import { brainStems, forgetStems, isOpen, stemsOf } from '../stem-store.js';
import { ANALYSIS_VERSION } from './analyze.js';
import { STEM_ROLES } from './engine.js';

const TRACK_STATE = 'encore_dj_tracks_v1';

/* ---------- IndexedDB (analysis cache) ---------- */

let dbp = null;
function db() {
  dbp ||= new Promise((resolve) => {
    try {
      const r = indexedDB.open('encore-dj', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('analysis');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  return dbp;
}
async function idbGet(key) {
  const d = await db();
  if (!d) return null;
  return new Promise((res) => { const q = d.transaction('analysis').objectStore('analysis').get(key); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); });
}
async function idbPut(key, val) {
  const d = await db();
  if (!d) return;
  try { d.transaction('analysis', 'readwrite').objectStore('analysis').put(val, key); } catch {}
}

/* ---------- analysis worker ---------- */

let wid = 0;
function analyzeInWorker(channels, rate, hint, signal) {
  signal?.throwIfAborted();
  const worker = new Worker(new URL('./analyze-worker.js', import.meta.url), { type: 'module' });
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal?.addEventListener('abort', abort, { once: true });
    worker.onerror = e => {
      signal?.removeEventListener('abort', abort);
      reject(new Error(e.message));
    };
    worker.onmessage = ({ data }) => {
      signal?.removeEventListener('abort', abort);
      if (data.error) reject(new Error(data.error));
      else resolve(data.result);
    };
    worker.postMessage({ id: ++wid, channels, rate, hint });
  }).finally(() => worker.terminate());
}

/* ---------- helpers ---------- */

export function songKey(song) { return song?.audio?.sha256 || song?.audio?.url || (song?.stems || []).map((s) => s.url).join('|'); }

export function loadTrackState(key) {
  try { return JSON.parse(localStorage.getItem(TRACK_STATE) || '{}')[key] || null; } catch { return null; }
}
export function saveTrackState(key, state) {
  try {
    const all = JSON.parse(localStorage.getItem(TRACK_STATE) || '{}');
    all[key] = { ...state, at: Date.now() };
    const keys = Object.keys(all);
    if (keys.length > 400) keys.sort((a, b) => all[a].at - all[b].at).slice(0, keys.length - 400).forEach((k) => delete all[k]);
    localStorage.setItem(TRACK_STATE, JSON.stringify(all));
  } catch {}
}

// Song metadata key text ("F minor", "F#m", "Bb") → { tonic, mode }.
export function parseKey(text) {
  const m = /^\s*([A-Ga-g])\s*([#♯b♭]?)\s*(m(?!aj)|min(?:or)?|maj(?:or)?)?/i.exec(String(text || ''));
  if (!m) return null;
  const base = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1].toLowerCase()];
  const acc = m[2] === '#' || m[2] === '♯' ? 1 : m[2] === 'b' || m[2] === '♭' ? -1 : 0;
  const minor = m[3] ? /^m(?!aj)|^min/i.test(m[3]) : false;
  return { tonic: (base + acc + 12) % 12, mode: minor ? 'minor' : 'major' };
}

function relativeOrFifth(a, b) {
  if (!a || !b) return false;
  const rel = (k) => (k.mode === 'minor' ? { tonic: (k.tonic + 3) % 12, mode: 'major' } : { tonic: (k.tonic + 9) % 12, mode: 'minor' });
  const same = (x, y) => x.tonic === y.tonic && x.mode === y.mode;
  const r = rel(a);
  return same(r, b) || (a.mode === b.mode && ((a.tonic + 7) % 12 === b.tonic || (a.tonic + 5) % 12 === b.tonic));
}

export function roleOf(s) {
  const r = String(s.role || s.id || '').toLowerCase();
  if (/voc|vox|sing|lead|choir/.test(r)) return 'vocals';
  if (/drum|perc|kick|snare|hat|beat/.test(r)) return 'drums';
  if (/bass|sub/.test(r)) return 'bass';
  return 'other';
}

// Sum several buffers (a big multitrack's guitars, keys, strings…) into one stem.
function sumBuffers(ctx, bufs) {
  if (bufs.length === 1) return bufs[0];
  const len = Math.max(...bufs.map((b) => b.length));
  const ch = Math.max(...bufs.map((b) => b.numberOfChannels));
  const out = ctx.createBuffer(ch, len, bufs[0].sampleRate);
  for (let c = 0; c < ch; c++) {
    const o = out.getChannelData(c);
    for (const b of bufs) {
      const d = b.getChannelData(Math.min(c, b.numberOfChannels - 1));
      for (let i = 0; i < d.length; i++) o[i] += d[i];
    }
  }
  return out;
}

// When the vocals actually start: the first downbeat before a stretch of sustained singing.
function vocalStart(buf, a) {
  if (!buf || !a) return null;
  const d = buf.getChannelData(0), sr = buf.sampleRate, hop = Math.round(sr / 20);
  const rms = [];
  for (let i = 0; i + hop < d.length; i += hop) { let s = 0; for (let k = i; k < i + hop; k += 4) s += d[k] * d[k]; rms.push(Math.sqrt(s / (hop / 4))); }
  const sorted = [...rms].sort((x, y) => x - y);
  const thr = (sorted[Math.floor(sorted.length * 0.9)] || 0) * 0.25;
  let run = 0;
  for (let i = 0; i < rms.length; i++) {
    run = rms[i] > thr ? run + 1 : 0;
    if (run >= 30) { // ~1.5 s of voice
      const t = (i - run + 1) / 20;
      const bar = (4 * 60) / a.bpm;
      return Math.max(0, a.downbeat + Math.floor((t - a.downbeat) / bar + 0.15) * bar);
    }
  }
  return null;
}

/* ---------- load ---------- */

/* entry: an Encore library entry. needStems: get the song's stems from Cloak Brain if there are none yet; when Brain
   can't, the track is the full song and `stemError` says why. onStatus(text) for the UI. */
export async function loadTrack(player, entry, { needStems = false, fullOnly = false, verify = null, onStatus = () => {}, signal } = {}) {
  const song = entry.active;
  if (!song.audio && !(song.stems || []).some((s) => s.url)) throw new Error('This song is a MIDI arrangement. DJ mode needs a recording.');
  const ctx = player._ensureDecodeContext();
  const key = songKey(song);
  const own = (song.stems || []).some((s) => s.url);
  let stemList = fullOnly && song.audio?.url ? [] : own || needStems || isOpen(song) ? stemsOf(song) : [];
  let stems = [];
  let stemError = null;

  const askBrain = async () => {
    onStatus('Separating stems');
    return brainStems(song, { signal }).catch((e) => { stemError = e.message; return []; });
  };
  const decode = async () => {
    onStatus('Loading stems');
    const groups = new Map();
    let i = 0;
    const work = async () => {
      while (i < stemList.length) {
        signal?.throwIfAborted();
        const s = stemList[i++];
        const b = await player._decodeAudioUrl(s.url);
        const r = roleOf(s);
        if (!groups.has(r)) groups.set(r, []);
        groups.get(r).push(b);
      }
    };
    await Promise.all([work(), work(), work()]);
    return STEM_ROLES.filter((r) => groups.has(r)).map((r) => ({ role: r, buffer: sumBuffers(ctx, groups.get(r)) }));
  };
  if (!stemList.length && song.audio?.url && needStems) stemList = await askBrain();
  // Stem files can be gone by now. With a full song to fall back on that's no reason to fail: ask once more, or play it whole.
  for (let again = needStems && !own; stemList.length && !stems.length;) {
    signal?.throwIfAborted();
    try { stems = await decode(); } catch (e) {
      if (signal?.aborted || !song.audio?.url) throw e;
      forgetStems(song);
      stemList = again ? await askBrain() : [];
      again = false;
      if (!stemList.length) stemError ||= 'The stems didn’t load.';
    }
  }
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

  if (!stems.length && song.audio?.url) {
    if (verify) return null;
    onStatus('Loading');
    stems = [{ role: 'mix', buffer: await player._decodeAudioUrl(song.audio.url) }];
  }
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  if (!stems.length) throw new Error('Couldn’t load this song’s audio.');

  let stemQuality;
  if (verify) {
    if (key !== verify.songKey || !song.audio?.url) return null;
    const reference = verify.stems.find(s => s.role === 'mix')?.buffer;
    if (!reference) return null;
    stemQuality = inspectStems(reference, stems.map(s => s.buffer));
    if (!stemQuality.ok) return null;
    stems = stems.map(s => ({ role: s.role, buffer: aligned(ctx, s.buffer, stemQuality.offset, reference.length) }));
  }
  const duration = Math.max(...stems.map((s) => s.buffer.duration));
  const rate = stems[0].buffer.sampleRate;
  const source = stemList.map(s => s.sha256 || s.url).join('|') || stems.map(s => s.role).join();
  const cacheKey = `${ANALYSIS_VERSION}:${key}:${entry.target?.bpm || 0}:${source}:${verify ? 'aligned' : 'raw'}`;
  let analysis = await idbGet(cacheKey);
  if (!analysis) {
    onStatus('Finding the beat and key');
    const by = (r) => stems.find((s) => s.role === r)?.buffer.getChannelData(0);
    const full = stems.map((s) => s.buffer.getChannelData(0));
    const rhythm = by('drums') ? [by('drums')] : null;
    const tonal = [by('bass'), by('other')].filter(Boolean);
    const vocal = by('vocals') ? [by('vocals')] : null;
    analysis = await analyzeInWorker({ full, rhythm, tonal: tonal.length ? tonal : null, vocal }, rate, { bpm: entry.target?.bpm || null }, signal);
    idbPut(cacheKey, analysis);
  }
  /* The measured key. When the song's listed key is a close neighbour of it (relative, or a fifth either way),
     the listing wins: that's the measurement's usual mistake, and listings for known songs are usually right. */
  let keyUse = analysis.key;
  const listed = parseKey(entry.target?.key);
  if (listed && analysis.key.confidence < 0.5 && relativeOrFifth(analysis.key, listed)) keyUse = { ...listed, name: entry.target.key, listed: true };
  const vocals = stems.find((s) => s.role === 'vocals')?.buffer;
  const saved = loadTrackState(key) || {};
  return {
    id: entry.id,
    entry,
    songKey: key,
    title: song.title || entry.query,
    artist: song.artist || '',
    art: entry.artwork?.thumbUrl || entry.artwork?.url || null,
    duration,
    stems,
    stemQuality,
    stemError,
    analysis,
    key: keyUse,
    vocalStart: vocals ? vocalStart(vocals, analysis) : null,
    gridShift: saved.gridShift || 0,
    bpmOverride: saved.bpm || null,
    hot: saved.hot || null,
    mixOutAt: saved.mixOut ?? null,
    mixInAt: saved.mixIn ?? null,
  };
}
