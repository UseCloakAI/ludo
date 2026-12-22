/* Encore backend, mounted at /api/encore on Ludo's Worker. Routes (JSON unless noted):
   GET  /api/encore/status                     Cloak Brain PC yt-dlp & Demucs readiness
   POST /api/encore/search                     AI search → Pass 1: Real studio multitracks / MP3 stems (Archive.org + web),
                                                           Pass 2: Cloak Brain PC YouTube MP3 + Demucs neural split,
                                                           Pass 3: Strictly verified web MP3 fallback
   POST /api/encore/split                      Split a cached MP3 by sha256 into stems (only when the player's Separate button
                                               asks; searches return the full song). { stream: true } streams status like search
   POST /api/encore/lyrics                     Lyrics for a song, synced where a source has timings (lyrics.js)
   GET  /api/encore/song/:id                   One stored result
   GET  /api/encore/audio/:sha.mp3             Verified MP3 bytes with Range support (immutable)
   GET  /api/encore/stem/:pack/:stem.mp3       Lazy-cached multitrack stem MP3 with Range support (immutable)
   GET  /api/encore/midi/:sha.mid              Legacy MIDI bytes (immutable)
   GET  /api/encore/sf/:bank/:inst.json        Legacy SoundFont notes (immutable) */

import { firework, studio, studioMatch } from '../../apps/encore/dj/catalog.js';
import { plan, rank } from './ai.js';
import {
  findStemPacks, prepareVerifiedStemPack,
  archiveMp3s, webFindMp3s, loadMp3, match, artistMatch, MAX_MP3_BYTES,
} from './sources.js';
import { brainPullAndSplit } from './brain.js';
import { officialTrack, LENGTH_SLACK } from './official.js';
import { splitMp3Stems } from './split.js';
import { findLyrics } from './lyrics.js';
import { DEFAULT_SPLIT_STEMS, parseMp3 } from './mp3.js';
import { soundfont } from './soundfont.js';
import { blobs } from './store.js';
import { preferredVersion, withPreferred, handlePrefer } from './prefs.js';
import { cloakRaw } from '../cloak.js';
import { err, send, originOk } from '../http.js';

const DAY = 86400;
const VERSION = 12; // v12: beta's play-first search (stems only on Separate) with main's official-track search (v9-v11); v11: web search confirms the song, upload titles cleaned; v10: typed words pick the release; v9: official track picks the version; v8: full song, split on request

const norm = (q) => String(q || '').toLowerCase().normalize('NFKC').replace(/\s+/g, ' ').trim().slice(0, 200);
const hash = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))]
  .slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');

// Strict guard for non-YouTube fallback candidates so unrelated Archive/web songs never slip through
function isVerifiedMatch(target, cand) {
  const hay = cand.kind === 'mp3'
    ? `${cand.name} ${cand.audio.title || ''} ${cand.audio.artist || ''} ${cand.url || ''}`
    : `${cand.name} ${cand.page || ''}`;
  const titleHit = match(target, hay);
  if (titleHit < 0.6) return false;
  if (target.artist) {
    const artHit = artistMatch(target, hay);
    if (artHit < 0.5) return false;
  }
  const sec = cand.kind === 'stem-pack' ? cand.durationSec : cand.audio.durationSec;
  if (target.durationSec && sec && (sec < target.durationSec * 0.35 || sec > target.durationSec * 2.4)) {
    return false;
  }
  // the original recording's exact length is known: a cover, live take or other cut runs a different length
  if (target.official && target.durationSec && sec && Math.abs(sec - target.durationSec) > LENGTH_SLACK) return false;
  return true;
}

function heuristic(target, cands) {
  return {
    ranked: cands.map((c) => {
      const hay = c.kind === 'mp3'
        ? `${c.name} ${c.audio.title || ''} ${c.audio.artist || ''}`
        : c.name;
      const titleHit = match(target, hay);
      const artHit = target.artist ? artistMatch(target, hay) : titleHit * 0.5;
      const sec = c.kind === 'stem-pack' ? c.durationSec : c.audio.durationSec;
      const durScore = target.durationSec && sec
        ? Math.max(0.1, 1 - Math.abs(sec - target.durationSec) / Math.max(90, target.durationSec))
        : (sec >= 60 ? 0.9 : sec >= 30 ? 0.55 : 0.25);
      const stemBonus = c.kind === 'stem-pack' ? Math.min(0.24, 0.12 + c.stems.length * 0.008) : 0;
      const score = Math.min(0.98, Math.max(0.05, +(0.45 * titleHit + 0.20 * artHit + 0.22 * durScore + stemBonus).toFixed(2)));
      return {
        id: c.id,
        score,
        reason: c.kind === 'stem-pack'
          ? `${c.stems.length} pre-separated multitrack stems (${c.source === 'archive' ? 'Internet Archive' : 'web'})`
          : `Matched MP3 audio (${Math.round(sec)}s, ${c.audio.bitrateKbps} kbps)`,
      };
    }).sort((a, b) => b.score - a.score),
  };
}

function shapeStemPack(c, r, target) {
  const first = c.stems[0];
  return {
    id: c.id,
    mode: 'mp3-stems',
    split: 'source',
    title: target.title,
    artist: target.artist || null,
    name: c.name,
    score: r.score ?? 0,
    reason: r.reason || `${c.stems.length} isolated multitrack stems`,
    rankedBy: r.via === 'fast' ? 'ai-fast' : /heuristic|unranked/.test(r.reason || '') ? 'heuristic' : 'ai',
    source: { site: c.source, page: c.page || null, url: c.url },
    audio: {
      url: null,
      sha256: null,
      bytes: c.totalBytes,
      durationSec: c.durationSec,
      bitrateKbps: first?.bitrateKbps || 160,
      sampleRate: first?.sampleRate || 44100,
      channels: first?.channels || 2,
    },
    stems: c.stems,
  };
}

function shapeSplitTrack(c, r, target, splitInfo) {
  return {
    id: c.id,
    mode: splitInfo.mode,
    split: splitInfo.split,
    title: target.title,
    artist: target.artist || c.audio.artist || null,
    name: c.name,
    score: r.score ?? 0,
    reason: r.reason || '',
    rankedBy: r.via === 'fast' ? 'ai-fast' : /heuristic|unranked/.test(r.reason || '') ? 'heuristic' : 'ai',
    source: { site: c.source, page: c.page || null, url: c.url },
    audio: {
      url: c.audio.url,
      sha256: c.audio.sha256,
      bytes: c.audio.bytes,
      durationSec: c.audio.durationSec,
      bitrateKbps: c.audio.bitrateKbps,
      sampleRate: c.audio.sampleRate,
      channels: c.audio.channels,
    },
    stems: splitInfo.stems,
  };
}

function defaultClientSplitInfo(audio) {
  return {
    mode: 'mp3-split-client',
    split: 'client',
    stems: DEFAULT_SPLIT_STEMS.map((s) => ({
      ...s,
      url: null,
      sha256: null,
      bytes: audio.bytes,
      durationSec: audio.durationSec,
      bitrateKbps: audio.bitrateKbps,
    })),
  };
}

async function search(req, env, ctx, origin, q, limit, emit = () => {}, { skipStems = false, exclude = [] } = {}) {
  const nq = norm(q);
  if (nq.length < 2) throw err(400, 'bad_query', 'query must be at least 2 characters');
  // exclude: result ids and audio hashes the player marked "Not correct version". Such a retry looks again from
  // scratch, skips them, and is never cached under the query (the usual search for it stays as it was).
  const retry = exclude.length > 0;
  const original = firework(nq);
  const excluded = (r) => Boolean(r) && ((original && !studioMatch(r)) || exclude.includes(r.id) || (r.audio?.sha256 && exclude.includes(r.audio.sha256)));
  const usable = (pick) => pick && !(skipStems && pick.split === 'source') && !excluded(pick);

  // skipStems: the player chose the original audio over studio stem recordings (Pass 1 is skipped)
  const key = `encore:q:v${VERSION}:${skipStems ? 'audio:' : ''}${await hash(nq)}`;
  const cached = retry ? null : await env.KV.get(key, 'json');
  if (cached && (!original || cached.results?.length && cached.results.every(usable))) {
    // the version players agreed on for this song (prefs.js) goes first
    const pick = await preferredVersion(env, cached.target).catch(() => null);
    const results = usable(pick) ? withPreferred(cached.results, pick) : cached.results;
    if (!skipStems && results?.[0]?.split === 'source') {
      emit('pull', 'Found studio stem recordings', { packs: results.length, canSkip: true });
    }
    emit('done', 'Found it');
    return { ...cached, results: results.slice(0, limit), cached: true };
  }

  if (original && !retry) {
    const song = await env.KV.get('encore:song:' + studio.slice(0, 16), 'json');
    if (usable(song) && song.audio?.url) {
      const { target, ...result } = song;
      emit('done', 'Found it');
      return { version: VERSION, query: q, target, results: [result], cached: true };
    }
  }

  if (env.CLOAK_RL_LOW) {
    const { success } = await env.CLOAK_RL_LOW.limit({ key: `encore-search:${req.headers.get('cf-connecting-ip') || 'anon'}` });
    if (!success) throw err(429, 'rate_limited', 'Too many searches. Try again in a minute.');
  }

  emit('identify', `Looking up “${String(q).trim().slice(0, 60)}”`);
  let target, aiOk = true;
  const nag = setTimeout(() => emit('identify', 'Still working out which song you mean', { problem: 'slow_ai' }), 9000);
  try {
    target = await plan(env, q);
  } catch (e) {
    aiOk = false;
    target = { title: q, artist: null, stemTerms: [`${q} multitracks mp3`], audioTerms: [`${q} mp3`], urls: [], _error: e.message };
    emit('identify', 'Having trouble placing that one, searching anyway', { problem: 'ai_plan' });
  } finally {
    clearTimeout(nag);
  }

  if (!target || typeof target.title !== 'string' || !target.title.trim()) {
    target = { ...(target || {}), title: String(q).trim() };
  }

  // The original release (iTunes, then MusicBrainz): exact artist, title and length steer every source below.
  // Apple Music US 716192625. A web result also pairs the song with a live duet.
  const official = original
    ? { artist: 'Katy Perry', title: 'Firework', album: 'Teenage Dream', durationSec: 227.893, via: 'itunes' }
    : await officialTrack(target, q, env);
  if (official?.choices) {
    // several releases fit what they typed about equally: let the player pick instead of guessing (not cached)
    emit('done', 'Which one do you mean?', { choices: true });
    const { _error, urls, ...pub } = target;
    return { version: VERSION, query: q, target: pub, ai: aiOk, choices: official.choices, results: [], cached: false };
  }
  if (official) {
    target = { ...target, title: official.title, artist: official.artist, album: official.album,
      durationSec: official.durationSec, official: official.via };
  }

  // A version players already agreed on for this song (prefs.js): play it, no need to look any further.
  const agreed = retry ? null : await preferredVersion(env, target).catch(() => null);
  if (usable(agreed)) {
    const { _error, urls, ...pub } = target;
    const out = { version: VERSION, query: q, target: pub, ai: aiOk, results: [agreed], model: 'preferred version', at: new Date().toISOString() };
    ctx.waitUntil(env.KV.put(key, JSON.stringify(out), { expirationTtl: 7 * DAY }).catch(() => {}));
    emit('done', 'Found it', { found: true });
    return { ...out, cached: false };
  }

  const song = `${target.title}${target.artist ? ` by ${target.artist}` : ''}`;
  emit('search', `Searching for ${song}`, { title: target.title, artist: target.artist || null });

  /* ---------- Pass 1: Real Pre-Separated Studio Multitracks & Stems (Archive.org + Web) ---------- */
  emit('search', 'Looking for original multitrack stems');
  const rawPacks = skipStems || original ? [] : await findStemPacks(env, target, (msg) => emit('search', msg)).catch(() => []);
  const verifiedPacks = [];

  if (rawPacks.length) {
    // canSkip: Encore may ask here whether to play the original audio instead (it searches again with skipStems)
    emit('pull', `Verifying ${rawPacks[0].files.length} isolated stems`, { packs: rawPacks.length, canSkip: true });
    for (const pk of rawPacks.slice(0, 2)) {
      const prepared = await prepareVerifiedStemPack(env, pk).catch(() => null);
      if (prepared && !excluded(prepared) && !(target.official && target.durationSec && prepared.durationSec
        && Math.abs(prepared.durationSec - target.durationSec) > LENGTH_SLACK)) verifiedPacks.push(prepared);
    }
  }

  if (verifiedPacks.length) {
    emit('prep', verifiedPacks.length > 1 ? `Comparing ${verifiedPacks.length} stem packs` : 'Prepping multitrack stems');
    let ranked;
    if (aiOk && verifiedPacks.length > 1) {
      try { ranked = await rank(env, target, verifiedPacks); } catch {}
    }
    ranked ||= heuristic(target, verifiedPacks);

    const byId = new Map(verifiedPacks.map((c) => [c.id, c]));
    const order = (ranked.ranked || []).filter((r) => byId.has(r.id));
    for (const c of verifiedPacks) {
      if (!order.some((r) => r.id === c.id)) order.push({ id: c.id, score: 0.7, reason: 'Verified multitrack stems' });
    }
    const results = order
      .filter((r, i) => i === 0 || r.score >= 0.4)
      .map((r) => shapeStemPack(byId.get(r.id), r, target));

    const { _error, urls, ...pub } = target;
    const out = {
      version: VERSION,
      query: q,
      target: pub,
      ai: aiOk,
      results,
      model: 'smart (Nemotron 3 Ultra via Cloak)',
      at: new Date().toISOString(),
    };
    ctx.waitUntil(Promise.all([
      retry ? null : env.KV.put(key, JSON.stringify(out), { expirationTtl: 7 * DAY }),
      ...results.map((res) => env.KV.put(`encore:song:${res.id}`, JSON.stringify({ ...res, target: pub }), { expirationTtl: 90 * DAY })),
    ]));
    emit('done', 'Ready', { found: true });
    return { ...out, results: results.slice(0, limit), cached: false };
  }

  /* ---------- Pass 2: No real multitracks found → Cloak Brain PC YouTube MP3 + Neural Demucs Split ---------- */
  const brainTried = Boolean(env.BLINKS);
  if (env.BLINKS) {
    emit('retry', 'Pulling the song');
    let brainResult = await brainPullAndSplit(env, { rawQuery: original ? 'Katy Perry Firework' : q, target, split: false }, emit).catch(() => null);
    // a retry that got the same upload back goes on to the other sources below
    if (excluded(brainResult)) brainResult = null;
    if (brainResult) {
      const { _error, urls, ...pub } = target;
      const out = {
        version: VERSION,
        query: q,
        target: pub,
        ai: aiOk,
        results: [brainResult],
        model: 'smart (Nemotron 3 Ultra via Cloak) + Cloak Brain',
        at: new Date().toISOString(),
      };
      ctx.waitUntil(Promise.all([
        retry ? null : env.KV.put(key, JSON.stringify(out), { expirationTtl: 7 * DAY }),
        env.KV.put(`encore:song:${brainResult.id}`, JSON.stringify({ ...brainResult, target: pub }), { expirationTtl: 90 * DAY }),
      ]));
      emit('done', 'Ready', { found: true });
      return { ...out, cached: false };
    }
  }

  /* ---------- Pass 3: Brain PC offline → Strictly verified full-mix MP3 fallback ---------- */
  emit('retry', retry ? 'Looking for another version' : 'Looking for the full audio track', retry ? {} : { problem: 'brain_offline' });
  const verifiedMp3s = [];
  const [archAudio, webAudio] = await Promise.all([
    archiveMp3s(env, target).catch(() => []),
    webFindMp3s(env, target, (n) => {
      if (n > 0) emit('retry', `Checking ${n} audio source${n === 1 ? '' : 's'}`, { sources: n });
    }).catch(() => []),
  ]);

  const seenUrls = new Set();
  const audioQueue = [...archAudio, ...webAudio]
    .filter((c) => c.url && !seenUrls.has(c.url) && seenUrls.add(c.url))
    .sort((a, b) => (b.score || 0) - (a.score || 0))
    .slice(0, retry ? 8 : 5);

  if (audioQueue.length) {
    let done = 0;
    const shas = new Set();
    emit('pull', 'Pulling audio track', { done: 0, total: audioQueue.length });
    let cursor = 0;
    const runNext = async () => {
      while (cursor < audioQueue.length) {
        const cand = audioQueue[cursor++];
        const loaded = await loadMp3(env, cand);
        done++;
        if (loaded && !excluded(loaded) && isVerifiedMatch(target, loaded) && !shas.has(loaded.audio.sha256) && shas.add(loaded.audio.sha256)) {
          verifiedMp3s.push(loaded);
        }
        emit('progress', null, { done, total: audioQueue.length });
      }
    };
    await Promise.all([runNext(), runNext()]);
  }

  if (!verifiedMp3s.length) {
    emit('done', retry ? `Couldn’t find another version of ${target.title}.` : `Couldn’t find ${target.title}. Try adding the artist.`, { found: false });
    return {
      version: VERSION,
      query: q,
      target: (({ _error, urls, ...p }) => p)(target),
      ai: aiOk,
      results: [],
      cached: false,
      at: new Date().toISOString(),
    };
  }

  emit('prep', verifiedMp3s.length > 1 ? `Comparing ${verifiedMp3s.length} versions` : 'Prepping audio');
  let ranked;
  if (aiOk && verifiedMp3s.length > 1) {
    try { ranked = await rank(env, target, verifiedMp3s); } catch {}
  }
  ranked ||= heuristic(target, verifiedMp3s);

  const byId = new Map(verifiedMp3s.map((c) => [c.id, c]));
  const order = (ranked.ranked || []).filter((r) => byId.has(r.id));
  for (const c of verifiedMp3s) {
    if (!order.some((r) => r.id === c.id)) order.push({ id: c.id, score: 0.2, reason: 'unranked' });
  }
  const kept = order.filter((r, i) => i === 0 || r.score >= 0.3);

  const results = [];
  for (let i = 0; i < kept.length; i++) {
    const r = kept[i];
    const cand = byId.get(r.id);
    // the full song only: stems are split later, when the player's Separate button asks (POST /split)
    results.push(shapeSplitTrack(cand, r, target, defaultClientSplitInfo(cand.audio)));
  }

  emit('finish', 'Adding finishing touches');
  const { _error, urls, ...pub } = target;
  const out = {
    version: VERSION,
    query: q,
    target: pub,
    ai: aiOk,
    results,
    model: 'smart (Nemotron 3 Ultra via Cloak)',
    at: new Date().toISOString(),
  };
  ctx.waitUntil(Promise.all([
    retry ? null : env.KV.put(key, JSON.stringify(out), { expirationTtl: 7 * DAY }),
    ...results.map((res) => env.KV.put(`encore:song:${res.id}`, JSON.stringify({ ...res, target: pub }), { expirationTtl: 90 * DAY })),
  ]));

  emit('done', 'Ready', { found: true });
  return { ...out, results: results.slice(0, limit), cached: false };
}

/* ---------- HTTP Range Serving for Verified MP3 Audio ---------- */

function serveAudioWithRange(req, buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const total = bytes.byteLength;
  const baseHeaders = {
    'content-type': 'audio/mpeg',
    'accept-ranges': 'bytes',
    'cache-control': 'public, max-age=31536000, immutable',
  };

  const range = req.headers.get('range');
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (m) {
      let start = m[1] ? Number(m[1]) : 0;
      let end = m[2] ? Number(m[2]) : total - 1;
      if (!m[1] && m[2]) {
        start = Math.max(0, total - Number(m[2]));
        end = total - 1;
      }
      if (start >= 0 && start < total && end >= start) {
        end = Math.min(total - 1, end);
        const slice = bytes.subarray(start, end + 1);
        return new Response(slice, {
          status: 206,
          headers: {
            ...baseHeaders,
            'content-length': String(slice.byteLength),
            'content-range': `bytes ${start}-${end}/${total}`,
          },
        });
      }
      return new Response(null, {
        status: 416,
        headers: { ...baseHeaders, 'content-range': `bytes */${total}` },
      });
    }
  }

  return new Response(bytes, {
    status: 200,
    headers: { ...baseHeaders, 'content-length': String(total) },
  });
}

// Server-sent events: `status` events while it works, then one `result` or `error`.
function stream(run) {
  const { readable, writable } = new TransformStream();
  const w = writable.getWriter(), enc = new TextEncoder();
  const put = (event, data) => w.write(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)).catch(() => {});
  let seq = 0;
  const emit = (stage, text, extra = {}) => put('status', { seq: ++seq, stage, text, ...extra, t: Date.now() });
  const keep = setInterval(() => w.write(enc.encode(': ping\n\n')).catch(() => {}), 10000);
  const done = run(emit)
    .then((r) => put('result', r), (e) => put('error', { error: e.code || 'server_error', message: e.message, status: e.status || 500 }))
    .finally(() => { clearInterval(keep); w.close().catch(() => {}); });
  return { readable, done };
}

// result ids (16 hex) and audio hashes (64 hex) only, at most 24
const cleanExclude = (x) => (Array.isArray(x) ? x : [])
  .map((v) => String(v).toLowerCase()).filter((v) => /^([0-9a-f]{16}|[0-9a-f]{64})$/.test(v)).slice(0, 24);

export async function handleEncore(req, env, ctx, url) {
  const path = url.pathname.slice('/api/encore'.length);

  if (path === '/status' && req.method === 'GET') {
    let brain = { connected: false };
    if (env.BLINKS) {
      try {
        const r = await env.BLINKS.fetch('https://ludo.internal/service/encore/status', { signal: AbortSignal.timeout(8000) });
        const j = await r.json().catch(() => null);
        brain = r.ok && j ? { connected: true, ...j } : { connected: false, status: r.status, detail: j };
      } catch (e) {
        brain = { connected: false, error: e.message };
      }
    }
    return send({ ok: true, version: VERSION, brain }, 200, { 'cache-control': 'no-store' });
  }

  if (path === '/search') {
    if (req.method !== 'POST') throw err(405, 'method', 'POST only');
    if (!originOk(req, env)) throw err(403, 'origin', 'not allowed from this origin');
    const b = await req.json().catch(() => ({}));
    const limit = Math.max(1, Math.min(10, +b.limit || 5));
    if (b.stream || (req.headers.get('accept') || '').includes('text/event-stream')) {
      const opts = { skipStems: b.skipStems === true, exclude: cleanExclude(b.exclude) };
      const { readable, done } = stream((emit) => search(req, env, ctx, url.origin, b.q, limit, emit, opts));
      ctx.waitUntil(done);
      return new Response(readable, {
        headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' },
      });
    }
    return send(await search(req, env, ctx, url.origin, b.q, limit, undefined, { skipStems: b.skipStems === true, exclude: cleanExclude(b.exclude) }), 200, { 'cache-control': 'no-store' });
  }

  if (path === '/prefer') return handlePrefer(req, env);

  if (path === '/split') {
    if (req.method !== 'POST') throw err(405, 'method', 'POST only');
    if (!originOk(req, env)) throw err(403, 'origin', 'not allowed from this origin');
    const b = await req.json().catch(() => ({}));
    const sha = String(b.sha256 || '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(sha)) throw err(400, 'bad_sha', 'valid sha256 required');
    const run = async (emit = () => {}) => {
      const obj = await blobs(env).get(`audio/${sha}.mp3`);
      if (!obj) throw err(404, 'not_found', 'that song is no longer cached');
      const meta = parseMp3(typeof obj.arrayBuffer === 'function' ? await obj.arrayBuffer() : obj.body);
      return splitMp3Stems(env, url.origin, { url: `/api/encore/audio/${sha}.mp3`, sha256: sha, ...meta }, emit);
    };
    if (b.stream || (req.headers.get('accept') || '').includes('text/event-stream')) {
      const { readable, done } = stream(run);
      ctx.waitUntil(done);
      return new Response(readable, {
        headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' },
      });
    }
    return send(await run(), 200, { 'cache-control': 'no-store' });
  }

  if (path === '/lyrics') {
    if (req.method !== 'POST') throw err(405, 'method', 'POST only');
    if (!originOk(req, env)) throw err(403, 'origin', 'not allowed from this origin');
    return send(await findLyrics(env, await req.json().catch(() => ({}))), 200, { 'cache-control': 'no-store' });
  }

  // Lazy-cached multitrack stem proxy (allows 22+ stem packs without hitting Worker search subrequest cap)
  let m = path.match(/^\/stem\/([0-9a-f]{16})\/(s\d{1,2})\.mp3$/);
  if (m) {
    const [, packId, stemId] = m;
    const blobKey = `stem/${packId}/${stemId}.mp3`;
    const cached = await blobs(env).get(blobKey);
    if (cached) return serveAudioWithRange(req, cached.body);

    const manifest = await env.KV.get(`encore:pack:${packId}`, 'json');
    const upstreamUrl = manifest?.files?.[stemId];
    if (!upstreamUrl) return send({ error: 'not_found' }, 404);

    const r = await cloakRaw(env, 'encore', upstreamUrl, 20000).catch(() => null);
    if (!r || !r.ok) return send({ error: 'upstream_failed' }, 502);
    const buf = await r.arrayBuffer();
    if (buf.byteLength < 4096 || buf.byteLength > MAX_MP3_BYTES) return send({ error: 'invalid_audio' }, 502);
    try { parseMp3(buf); } catch { return send({ error: 'invalid_audio' }, 502); }

    ctx.waitUntil(blobs(env).put(blobKey, buf).catch(() => {}));
    return serveAudioWithRange(req, buf);
  }

  m = path.match(/^\/audio\/([0-9a-f]{64})\.mp3$/);
  if (m) {
    const o = await blobs(env).get(`audio/${m[1]}.mp3`);
    return o ? serveAudioWithRange(req, o.body) : send({ error: 'not_found' }, 404);
  }

  m = path.match(/^\/song\/([0-9a-f]{16})$/);
  if (m) {
    const s = await env.KV.get(`encore:song:${m[1]}`);
    return s ? send(s, 200, { 'cache-control': 'public, max-age=3600' }) : send({ error: 'not_found' }, 404);
  }

  // Legacy MIDI & SoundFont endpoints preserved for previously saved songs
  m = path.match(/^\/midi\/([0-9a-f]{64})\.mid$/);
  if (m) {
    const o = await blobs(env).get(`midi/${m[1]}.mid`);
    return o ? send(o.body, 200, { 'content-type': 'audio/midi', 'cache-control': 'public, max-age=31536000, immutable' }) : send({ error: 'not_found' }, 404);
  }

  m = path.match(/^\/sf\/(\w+)\/(\w+)\.json$/);
  if (m) {
    const edge = caches.default, hit = await edge.match(url.href);
    if (hit) return hit;
    const sf = await soundfont(env, m[1], m[2], url);
    if (!sf) return send({ error: 'not_found' }, 404);
    const res = send(sf, 200, { 'cache-control': 'public, max-age=31536000, immutable' });
    ctx.waitUntil(edge.put(url.href, res.clone()));
    return res;
  }

  return send({ error: 'not_found' }, 404);
}
