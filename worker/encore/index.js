/* Encore backend, mounted at /api/encore on Ludo's Worker. Routes (JSON unless noted):
   POST /api/encore/search                AI search → verified MIDI + per-stem SoundFonts (KV-cached 7 days)
   GET  /api/encore/song/:id              one stored result
   GET  /api/encore/midi/:sha.mid         MIDI bytes (immutable)
   GET  /api/encore/sf/:bank/:inst.json[?lo=&hi=]   SoundFont notes (immutable) */
import { plan, rank } from './ai.js';
import { bitmidi, webFind, load, verify, words } from './sources.js';
import { soundfont } from './soundfont.js';
import { DEFAULT_BANK, BANKS } from './gm.js';
import { blobs } from './store.js';
import { err, send, originOk } from '../http.js';

const DAY = 86400;
const VERSION = 4; // bump to invalidate cached searches when the response shape changes

const norm = (q) => String(q || '').toLowerCase().normalize('NFKC').replace(/\s+/g, ' ').trim().slice(0, 200);
const hash = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');

function heuristic(target, cands) {
  return { ranked: cands.map((c) => ({ id: c.id, score: c.check.score, reason: 'heuristic (AI rank unavailable)' })).sort((a, b) => b.score - a.score) };
}

// Stem label: the file's track name only when it really names this part (short, unique to the stem, not the song
// title or credits); otherwise the instrument. Repeated instruments get numbered (Alto Sax 2).
function labels(stems, target) {
  const uses = new Map();
  for (const s of stems) for (const n of new Set(s.names)) uses.set(n, (uses.get(n) || 0) + 1);
  const title = norm(target.title);
  const seen = new Map();
  return stems.map((s) => {
    const n = (s.names[0] || '').replace(/[;|].*$/, '').replace(/\s+/g, ' ').trim();
    const good = n && uses.get(s.names[0]) === 1 && n.length <= 24 && !/[©@]|copyright|\(c\)|\(r\)|track \d+$|^untitled/i.test(n) && !(title && norm(n).includes(title));
    const base = good ? n.replace(/\b([a-z])/g, (m) => m.toUpperCase()) : s.label;
    const k = (seen.get(base) || 0) + 1; seen.set(base, k);
    return k > 1 ? `${base} ${k}` : base;
  });
}

function shape(c, r, target) {
  const banks = r.banks || {};
  const names = labels(c.midi.stems, target);
  return {
    id: c.id, title: target.title, artist: target.artist || null, name: c.name, score: r.score ?? 0, full: c.check.full, check: c.check.reason || 'ok', popularity: c.pop || null, reason: r.reason || '', rankedBy: r.via === 'fast' ? 'ai-fast' : /heuristic|unranked/.test(r.reason || '') ? 'heuristic' : 'ai',
    source: { site: c.source, page: c.page || null, url: c.url },
    midi: { url: `/api/encore/midi/${c.sha256}.mid`, sha256: c.sha256, bytes: c.bytes, format: c.midi.format, ppq: c.midi.ppq, bpm: c.midi.bpm, durationSec: c.midi.durationSec, tracks: c.midi.tracks },
    stems: c.midi.stems.map((s, i) => {
      const bank = BANKS[banks[s.channel]] ? banks[s.channel] : DEFAULT_BANK;
      return {
        id: `ch${s.channel}`, channel: s.channel, label: names[i], instrument: s.label, program: s.program,
        family: s.family, drums: s.drums, notes: s.notes, range: s.range, tracks: s.tracks,
        soundfont: { bank, instrument: s.gm, url: `/api/encore/sf/${bank}/${s.gm}.json?lo=${s.range[0]}&hi=${s.range[1]}` },
      };
    }),
  };
}

// emit(stage, text, extra) reports what is really happening, for the live status line. Player-facing text:
// never mentions websites, files or MIDI, only "sources", "versions" and the song.
async function search(req, env, ctx, q, limit, emit = () => {}) {
  const nq = norm(q);
  if (nq.length < 2) throw err(400, 'bad_query', 'query must be at least 2 characters');
  const key = `encore:q:${VERSION}:${await hash(nq)}`;
  const cached = await env.KV.get(key, 'json');
  if (cached) { emit('done', 'Found it'); return { ...cached, results: cached.results.slice(0, limit), cached: true }; }

  if (env.CLOAK_RL_LOW) {   // fresh searches only (cached ones are free); the two model calls below skip the gateway's limit
    const { success } = await env.CLOAK_RL_LOW.limit({ key: `encore-search:${req.headers.get('cf-connecting-ip') || 'anon'}` });
    if (!success) throw err(429, 'rate_limited', 'Too many searches. Try again in a minute.');
  }

  emit('identify', `Looking up “${String(q).trim().slice(0, 60)}”`);
  let target, aiOk = true;
  // only shown if the model really is slow to answer
  const nag = setTimeout(() => emit('identify', 'Still working out which song you mean', { problem: 'slow_ai' }), 9000);
  try { target = await plan(env, q); } catch (e) {
    aiOk = false; target = { title: q, terms: [q], urls: [], _error: e.message };
    emit('identify', 'Having trouble placing that one, searching anyway', { problem: 'ai_plan' });
  } finally { clearTimeout(nag); }
  if (!target || typeof target.title !== 'string' || !target.title.trim()) target = { ...(target || {}), title: String(q).trim() };
  // the player's own words always go along (the model may rename a song: "roblox xbox theme song" → "Roblox Theme")
  target.raw = String(q).replace(/\s+/g, ' ').trim().slice(0, 120);
  target.terms = [...new Map([...(target.terms || []).slice(0, 3), target.artist ? `${target.artist} ${target.title}` : target.title, target.raw.replace(/\b(song|midi|mid)\b/gi, '').replace(/\s+/g, ' ').trim()]
    .filter((t) => typeof t === 'string' && t.trim()).map((t) => [norm(t), t.trim()])).values()];
  if (target.terms.length > 4) target.terms.splice(3, target.terms.length - 4);   // keep 3 best + the player's words
  const song = `${target.title}${target.artist ? ` by ${target.artist}` : ''}`;
  emit('search', `Searching for ${song}`, { title: target.title, artist: target.artist || null });

  const seen = new Set(), shas = new Set(), cands = [], all = [];   // cands = files whose title really matches
  // download + verify a batch, reporting progress and failures as they happen
  const take = async (list) => {
    const fresh = list.filter((c) => c.url && !seen.has(c.url) && seen.add(c.url));
    if (!fresh.length) return 0;
    let done = 0, bad = 0, got = 0;
    emit('pull', 'Pulling song', { done, total: fresh.length });
    await Promise.all(fresh.map(async (c0) => {
      const c = await load(env, c0);
      done++;
      if (c && !shas.has(c.sha256) && shas.add(c.sha256)) { c.check = verify(target, c); all.push(c); if (c.check.ok) { cands.push(c); got++; } }
      else if (!c && ++bad === Math.ceil(fresh.length / 2)) emit('pull', 'Some sources aren’t answering, trying the rest', { done, total: fresh.length, problem: 'sources_failing' });
      emit('progress', null, { done, total: fresh.length });
    }));
    return got;
  };

  // 1) main catalogue (+ any direct links the model is sure of)
  const found = [...new Map((await Promise.all(target.terms.map((t) => bitmidi(env, t)))).flat().map((c) => [c.url, c])).values()];
  for (const u of (target.urls || []).slice(0, 3)) if (/^https?:\/\//.test(u)) found.push({ name: decodeURIComponent(u.split('/').pop()), source: 'ai', url: u });
  if (!found.length) emit('retry', 'Nothing yet, trying different sources', { problem: 'none_found' });
  else emit('search', `Found ${found.length} possible version${found.length === 1 ? '' : 's'}`, { count: found.length });
  // pull the likeliest first: names that carry the whole title, then the most played / downloaded
  const named = (c) => { const t = words(target.title), n = `${c.name} ${c.url}`.toLowerCase(); return t.length && t.every((w) => n.includes(w)) ? 1 : 0; };
  found.sort((a, b) => named(b) - named(a) || (b.pop || 0) - (a.pop || 0));
  await take(found.slice(0, 8));

  // 2) not enough that look like the right song: search wider and dig through what comes back
  let web = false;
  // only full versions count: the right song, its real length, more than a one-part reduction
  const good = () => cands.filter((c) => c.check.full).length;
  if (good() < 2) {
    web = true;
    if (found.length) emit('retry', good() ? 'Looking for better versions' : cands.length ? 'Only found cut-down versions, trying different sources' : 'Those weren’t the right song, trying different sources', { problem: good() ? 'weak_matches' : cands.length ? 'partial_only' : 'wrong_song' });
    const more = await webFind(env, target, (n) => emit('retry', n ? `Checking ${n} more source${n === 1 ? '' : 's'}` : 'Still looking', { sources: n }));
    if (more.length) await take(more);
    else emit('retry', 'Coming up short on sources', { problem: 'no_more_sources' });
  }

  if (!cands.length) {
    emit('done', all.length ? `Couldn’t find a version of ${target.title} that’s really it` : `Couldn’t find ${target.title}. Try adding the artist.`, { found: false, problem: all.length ? 'no_match' : 'none_found' });
    return { query: q, target: (({ _error, urls, raw, ...p }) => p)(target), ai: aiOk, web, results: [], cached: false, at: new Date().toISOString() };
  }

  emit('prep', 'Prepping song', { versions: cands.length });
  let ranked;
  if (aiOk && cands.length > 1) {
    emit('prep', `Comparing ${cands.length} versions`);
    const nag2 = setTimeout(() => emit('prep', 'Taking a closer look at each version', { problem: 'slow_ai' }), 12000);
    try { ranked = await rank(env, target, cands); } catch {
      emit('prep', 'Picking the best version another way', { problem: 'ai_rank' });
      try { ranked = await rank(env, target, cands, true); ranked.ranked?.forEach((x) => { x.via = 'fast'; }); } catch {}
    }
    finally { clearTimeout(nag2); }
  }
  ranked ||= heuristic(target, cands);
  const byId = new Map(cands.map((c) => [c.id, c]));
  const order = (ranked.ranked || []).filter((r) => byId.has(r.id));
  for (const c of cands) if (!order.some((r) => r.id === c.id)) order.push({ id: c.id, score: 0.1, reason: 'unranked' });
  // full versions always ahead of cut-down ones, whatever the ranker said; then by score
  // Popularity (plays / downloads the source reports) is a strong signal among real matches: up to +0.3, log-scaled
  // against the most popular candidate, so the version most people use wins unless the ranker saw a real problem.
  const top = Math.max(1, ...cands.map((c) => c.pop || 0));
  for (const r of order) { const c = byId.get(r.id); r.pop = c.pop || 0; r.final = r.score + (c.pop ? 0.3 * Math.log1p(c.pop) / Math.log1p(top) : 0); }
  order.sort((a, b) => byId.get(b.id).check.full - byId.get(a.id).check.full || b.final - a.final);
  const results = order.filter((r, i) => i === 0 || r.score >= 0.3).map((r) => shape(byId.get(r.id), r, target));
  if (!results[0].full) emit('prep', 'Only found a cut-down version of this one', { problem: 'partial_only' });

  // finishing touches: warm the instrument sounds for the best version so it plays right away
  const stems = results[0].stems.slice(0, 6);
  emit('finish', 'Adding finishing touches', { instruments: stems.length });
  const warm = Promise.all(stems.map((st) => soundfont(env, st.soundfont.bank, st.soundfont.instrument, new URL('https://x/')).catch(() => null)));
  const ok = await Promise.race([warm, new Promise((r) => setTimeout(() => r(null), 6000))]);
  if (ok && ok.some((x) => !x)) emit('finish', 'One instrument is filling in with a stand-in sound', { problem: 'instrument_missing' });

  const { _error, urls, raw, ...pub } = target;
  const out = { query: q, target: pub, ai: aiOk, web, results, model: 'smart (Nemotron 3 Ultra via Cloak)', at: new Date().toISOString() };
  ctx.waitUntil(Promise.all([
    env.KV.put(key, JSON.stringify(out), { expirationTtl: 7 * DAY }),
    ...results.map((r) => env.KV.put(`encore:song:${r.id}`, JSON.stringify({ ...r, target: pub }), { expirationTtl: 90 * DAY })),
  ]));
  emit('done', 'Ready', { found: true });
  return { ...out, results: results.slice(0, limit), cached: false };
}

// Server-sent events: `status` events while it works, then one `result` (same JSON as the plain response) or `error`.
function stream(run) {
  const { readable, writable } = new TransformStream();
  const w = writable.getWriter(), enc = new TextEncoder();
  const put = (event, data) => w.write(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)).catch(() => {});
  let seq = 0;
  const emit = (stage, text, extra = {}) => put('status', { seq: ++seq, stage, text, ...extra, t: Date.now() });
  const keep = setInterval(() => w.write(enc.encode(': ping\n\n')).catch(() => {}), 10000);
  const done = run(emit).then((r) => put('result', r), (e) => put('error', { error: e.code || 'server_error', message: e.message, status: e.status || 500 }))
    .finally(() => { clearInterval(keep); w.close().catch(() => {}); });
  return { readable, done };
}

export async function handleEncore(req, env, ctx, url) {
  const path = url.pathname.slice('/api/encore'.length);
  if (path === '/search') {
    // POST only: browsers always send Origin on POST, so the origin check holds (same-origin GETs carry none)
    if (req.method !== 'POST') throw err(405, 'method', 'POST only');
    if (!originOk(req, env)) throw err(403, 'origin', 'not allowed from this origin');
    const b = await req.json().catch(() => ({}));
    const limit = Math.max(1, Math.min(10, +b.limit || 5));
    if (b.stream || (req.headers.get('accept') || '').includes('text/event-stream')) {
      const { readable, done } = stream((emit) => search(req, env, ctx, b.q, limit, emit));
      ctx.waitUntil(done);
      return new Response(readable, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' } });
    }
    return send(await search(req, env, ctx, b.q, limit), 200, { 'cache-control': 'no-store' });
  }

  let m = path.match(/^\/song\/([0-9a-f]{16})$/);
  if (m) {
    const s = await env.KV.get(`encore:song:${m[1]}`);
    return s ? send(s, 200, { 'cache-control': 'public, max-age=3600' }) : send({ error: 'not_found' }, 404);
  }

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
