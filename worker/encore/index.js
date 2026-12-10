/* Encore backend, mounted at /api/encore on Ludo's Worker. Routes (JSON unless noted):
   POST /api/encore/search                  AI search → pre-separated MP3 stems OR best matching MP3 + stem split (KV-cached 7 days)
   POST /api/encore/split                   Split a cached MP3 by sha256 into stems
   GET  /api/encore/song/:id                One stored result
   GET  /api/encore/audio/:sha.mp3          Verified MP3 bytes with Range support (immutable)
   GET  /api/encore/midi/:sha.mid           Legacy MIDI bytes (immutable)
   GET  /api/encore/sf/:bank/:inst.json     Legacy SoundFont notes (immutable) */

import { plan, rank } from './ai.js';
import {
  archiveStemPacks, webFindStemPacks, loadStemPack,
  archiveMp3s, webFindMp3s, loadMp3, match, artistMatch,
} from './sources.js';
import { brainPullAndSplit } from './brain.js';
import { splitMp3Stems } from './split.js';
import { DEFAULT_SPLIT_STEMS, parseMp3 } from './mp3.js';
import { soundfont } from './soundfont.js';
import { blobs } from './store.js';
import { err, send, originOk } from '../http.js';

const DAY = 86400;
const VERSION = 6; // v6: Cloak Brain PC YouTube MP3 pull + Demucs stem split primary, strict web fallback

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
      const stemBonus = c.kind === 'stem-pack' ? 0.18 : 0;
      const qualityBonus = c.kind === 'mp3' && c.audio.bitrateKbps >= 128 ? 0.08 : 0;
      const score = Math.min(0.98, Math.max(0.05, +(0.45 * titleHit + 0.20 * artHit + 0.25 * durScore + stemBonus + qualityBonus).toFixed(2)));
      return {
        id: c.id,
        score,
        reason: c.kind === 'stem-pack'
          ? `${c.stems.length} pre-separated MP3 stems`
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
    reason: r.reason || '',
    rankedBy: r.via === 'fast' ? 'ai-fast' : /heuristic|unranked/.test(r.reason || '') ? 'heuristic' : 'ai',
    source: { site: c.source, page: c.page || null, url: c.url },
    audio: {
      url: null,
      sha256: null,
      bytes: c.totalBytes,
      durationSec: c.durationSec,
      bitrateKbps: first?.bitrateKbps || 128,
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

async function search(req, env, ctx, origin, q, limit, emit = () => {}) {
  const nq = norm(q);
  if (nq.length < 2) throw err(400, 'bad_query', 'query must be at least 2 characters');

  const key = `encore:q:v${VERSION}:${await hash(nq)}`;
  const cached = await env.KV.get(key, 'json');
  if (cached) {
    emit('done', 'Found it');
    return { ...cached, results: cached.results.slice(0, limit), cached: true };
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
    target = { title: q, artist: null, stemTerms: [`${q} stems mp3`], audioTerms: [`${q} mp3`], urls: [], _error: e.message };
    emit('identify', 'Having trouble placing that one, searching anyway', { problem: 'ai_plan' });
  } finally {
    clearTimeout(nag);
  }

  if (!target || typeof target.title !== 'string' || !target.title.trim()) {
    target = { ...(target || {}), title: String(q).trim() };
  }

  const song = `${target.title}${target.artist ? ` by ${target.artist}` : ''}`;
  emit('search', `Searching for ${song}`, { title: target.title, artist: target.artist || null });

  /* ---------- Primary Path: Direct YouTube MP3 pull + Demucs stem split via Cloak Brain PC ---------- */
  if (env.BLINKS) {
    const brainResult = await brainPullAndSplit(env, { rawQuery: q, target }, emit).catch(() => null);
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
        env.KV.put(key, JSON.stringify(out), { expirationTtl: 7 * DAY }),
        env.KV.put(`encore:song:${brainResult.id}`, JSON.stringify({ ...brainResult, target: pub }), { expirationTtl: 90 * DAY }),
      ]));
      emit('done', 'Ready', { found: true });
      return { ...out, cached: false };
    }
  }

  /* ---------- Fallback (Brain PC offline/asleep): Pre-separated web MP3 stems → verified full MP3 ---------- */
  emit('search', 'Looking for isolated stems');
  const [archPacks, webPacks] = await Promise.all([
    archiveStemPacks(env, target).catch(() => []),
    webFindStemPacks(env, target, (n) => {
      if (n > 0) emit('search', `Checking ${n} stem source${n === 1 ? '' : 's'}`, { sources: n });
    }).catch(() => []),
  ]);

  const rawPacks = [...archPacks, ...webPacks].sort((a, b) => b.score - a.score).slice(0, 2);
  const verifiedPacks = [];

  if (rawPacks.length) {
    const totalFiles = rawPacks.reduce((acc, p) => acc + Math.min(6, p.files.length), 0);
    let doneFiles = 0;
    emit('pull', 'Pulling stems', { done: 0, total: totalFiles });
    for (const pk of rawPacks) {
      const loaded = await loadStemPack(env, pk, () => {
        doneFiles++;
        emit('progress', null, { done: doneFiles, total: totalFiles });
      });
      if (loaded && isVerifiedMatch(target, loaded)) verifiedPacks.push(loaded);
    }
  }

  /* ---------- Fallback Pass 2: Verified full-mix MP3 + stem splitting ---------- */
  const verifiedMp3s = [];
  if (!verifiedPacks.length) {
    emit('retry', 'No pre-split stems found, finding the best full track', { problem: 'no_stems' });

    const [archAudio, webAudio] = await Promise.all([
      archiveMp3s(env, target).catch(() => []),
      webFindMp3s(env, target, (n) => {
        if (n > 0) emit('retry', `Checking ${n} audio source${n === 1 ? '' : 's'}`, { sources: n });
      }).catch(() => []),
    ]);

    const directAi = (target.urls || [])
      .filter((u) => /^https?:\/\/.*\.mp3(?:$|[?#])/i.test(u))
      .slice(0, 2)
      .map((u) => ({ name: decodeURIComponent(u.split('/').pop() || target.title), source: 'ai', page: null, url: u, score: 0.7 }));

    const seenUrls = new Set();
    const audioQueue = [...archAudio, ...webAudio, ...directAi]
      .filter((c) => c.url && !seenUrls.has(c.url) && seenUrls.add(c.url))
      .sort((a, b) => (b.score || 0) - (a.score || 0))
      .slice(0, 5);

    if (audioQueue.length) {
      let done = 0, bad = 0;
      const shas = new Set();
      emit('pull', 'Pulling audio track', { done: 0, total: audioQueue.length });

      // Bounded concurrency = 2 to stay well within Worker memory limits on multi-MB MP3s
      let cursor = 0;
      const runNext = async () => {
        while (cursor < audioQueue.length) {
          const cand = audioQueue[cursor++];
          const loaded = await loadMp3(env, cand);
          done++;
          if (loaded && isVerifiedMatch(target, loaded) && !shas.has(loaded.audio.sha256) && shas.add(loaded.audio.sha256)) {
            verifiedMp3s.push(loaded);
          } else if (!loaded && ++bad === Math.ceil(audioQueue.length / 2)) {
            emit('pull', 'Some sources aren’t answering, trying the rest', { done, total: audioQueue.length, problem: 'sources_failing' });
          }
          emit('progress', null, { done, total: audioQueue.length });
        }
      };
      await Promise.all([runNext(), runNext()]);
    }
  }

  const cands = verifiedPacks.length ? verifiedPacks : verifiedMp3s;

  if (!cands.length) {
    emit('done', `Couldn’t find ${target.title}. Try adding the artist.`, { found: false });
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

  /* ---------- Rank Candidates ---------- */
  emit('prep', cands.length > 1 ? `Comparing ${cands.length} versions` : 'Prepping audio', { versions: cands.length });
  let ranked;
  if (aiOk && cands.length > 1) {
    const nag2 = setTimeout(() => emit('prep', 'Taking a closer look at each match', { problem: 'slow_ai' }), 12000);
    try {
      ranked = await rank(env, target, cands);
    } catch {
      emit('prep', 'Picking the best match another way', { problem: 'ai_rank' });
      try {
        ranked = await rank(env, target, cands, true);
        ranked.ranked?.forEach((x) => { x.via = 'fast'; });
      } catch {}
    } finally {
      clearTimeout(nag2);
    }
  }
  ranked ||= heuristic(target, cands);

  const byId = new Map(cands.map((c) => [c.id, c]));
  const order = (ranked.ranked || []).filter((r) => byId.has(r.id));
  for (const c of cands) {
    if (!order.some((r) => r.id === c.id)) order.push({ id: c.id, score: 0.2, reason: 'unranked' });
  }
  const kept = order.filter((r, i) => i === 0 || r.score >= 0.3);

  /* ---------- Shape Results (and split the best full-mix MP3 into stems) ---------- */
  const results = [];
  for (let i = 0; i < kept.length; i++) {
    const r = kept[i];
    const cand = byId.get(r.id);
    if (cand.kind === 'stem-pack') {
      results.push(shapeStemPack(cand, r, target));
    } else if (i === 0) {
      const splitInfo = await splitMp3Stems(env, origin, cand.audio, emit);
      results.push(shapeSplitTrack(cand, r, target, splitInfo));
    } else {
      results.push(shapeSplitTrack(cand, r, target, defaultClientSplitInfo(cand.audio)));
    }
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
    env.KV.put(key, JSON.stringify(out), { expirationTtl: 7 * DAY }),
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
      const { readable, done } = stream((emit) => search(req, env, ctx, url.origin, b.q, limit, emit));
      ctx.waitUntil(done);
      return new Response(readable, {
        headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' },
      });
    }
    return send(await search(req, env, ctx, url.origin, b.q, limit), 200, { 'cache-control': 'no-store' });
  }

  if (path === '/split') {
    if (req.method !== 'POST') throw err(405, 'method', 'POST only');
    if (!originOk(req, env)) throw err(403, 'origin', 'not allowed from this origin');
    const b = await req.json().catch(() => ({}));
    const sha = String(b.sha256 || '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(sha)) throw err(400, 'bad_sha', 'valid sha256 required');
    const obj = await blobs(env).get(`audio/${sha}.mp3`);
    if (!obj) return send({ error: 'not_found' }, 404);
    const meta = parseMp3(obj.body);
    const splitInfo = await splitMp3Stems(env, url.origin, {
      url: `/api/encore/audio/${sha}.mp3`,
      sha256: sha,
      ...meta,
    });
    return send(splitInfo, 200, { 'cache-control': 'no-store' });
  }

  let m = path.match(/^\/audio\/([0-9a-f]{64})\.mp3$/);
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
