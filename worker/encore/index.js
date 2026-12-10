/* Encore backend, mounted at /api/encore on Ludo's Worker. Routes (JSON unless noted):
   POST /api/encore/search                AI search → verified MIDI + per-stem SoundFonts (KV-cached 7 days)
   GET  /api/encore/song/:id              one stored result
   GET  /api/encore/midi/:sha.mid         MIDI bytes (immutable)
   GET  /api/encore/sf/:bank/:inst.json[?lo=&hi=]   SoundFont notes (immutable) */
import { plan, rank } from './ai.js';
import { bitmidi, webFind, load, match } from './sources.js';
import { soundfont } from './soundfont.js';
import { DEFAULT_BANK, BANKS } from './gm.js';
import { blobs } from './store.js';
import { err, send, originOk } from '../http.js';

const DAY = 86400;
const VERSION = 1; // bump to invalidate cached searches when the response shape changes

const norm = (q) => String(q || '').toLowerCase().normalize('NFKC').replace(/\s+/g, ' ').trim().slice(0, 200);
const hash = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');

function heuristic(target, cands) {
  const words = norm(`${target.title} ${target.artist || ''}`).split(' ').filter((w) => w.length > 2);
  return { ranked: cands.map((c) => {
    const n = norm(c.name), hit = words.filter((w) => n.includes(w)).length / (words.length || 1);
    const stems = Math.min(c.midi.stems.length, 8) / 8, len = c.midi.durationSec > 60 ? 1 : 0.4;
    return { id: c.id, score: +(0.6 * hit + 0.25 * stems + 0.15 * len).toFixed(2), reason: 'heuristic (AI rank unavailable)' };
  }).sort((a, b) => b.score - a.score) };
}

function shape(c, r, target) {
  const banks = r.banks || {};
  return {
    id: c.id, title: target.title, artist: target.artist || null, name: c.name, score: r.score ?? 0, reason: r.reason || '',
    source: { site: c.source, page: c.page || null, url: c.url },
    midi: { url: `/api/encore/midi/${c.sha256}.mid`, sha256: c.sha256, bytes: c.bytes, format: c.midi.format, ppq: c.midi.ppq, bpm: c.midi.bpm, durationSec: c.midi.durationSec, tracks: c.midi.tracks },
    stems: c.midi.stems.map((s) => {
      const bank = BANKS[banks[s.channel]] ? banks[s.channel] : DEFAULT_BANK;
      return {
        id: `ch${s.channel}`, channel: s.channel, label: s.names[0] || s.label, instrument: s.label, program: s.program,
        family: s.family, drums: s.drums, notes: s.notes, range: s.range, tracks: s.tracks,
        soundfont: { bank, instrument: s.gm, url: `/api/encore/sf/${bank}/${s.gm}.json?lo=${s.range[0]}&hi=${s.range[1]}` },
      };
    }),
  };
}

async function search(req, env, ctx, q, limit) {
  const nq = norm(q);
  if (nq.length < 2) throw err(400, 'bad_query', 'query must be at least 2 characters');
  const key = `encore:q:${VERSION}:${await hash(nq)}`;
  const cached = await env.KV.get(key, 'json');
  if (cached) return { ...cached, results: cached.results.slice(0, limit), cached: true };

  if (env.CLOAK_RL_LOW) {   // fresh searches only (cached ones are free); the two model calls below skip the gateway's limit
    const { success } = await env.CLOAK_RL_LOW.limit({ key: `encore-search:${req.headers.get('cf-connecting-ip') || 'anon'}` });
    if (!success) throw err(429, 'rate_limited', 'Too many searches. Try again in a minute.');
  }

  let target, aiOk = true;
  try { target = await plan(env, q); } catch (e) { aiOk = false; target = { title: q, terms: [q], urls: [], _error: e.message }; }
  target.terms = [...new Map([...(target.terms || []).slice(0, 3), target.artist ? `${target.artist} ${target.title}` : target.title]
    .filter((t) => typeof t === 'string' && t.trim()).map((t) => [norm(t), t.trim()])).values()].slice(0, 3);

  // 1) BitMidi (+ any direct links the model is sure of)
  const seen = new Set(), shas = new Set(), cands = [];
  const take = async (list) => {
    const fresh = list.filter((c) => c.url && !seen.has(c.url) && seen.add(c.url));
    for (const c of await Promise.all(fresh.map((c) => load(env, c)))) if (c && !shas.has(c.sha256) && shas.add(c.sha256)) cands.push(c);
  };
  const found = (await Promise.all(target.terms.map((t) => bitmidi(env, t)))).flat();
  for (const u of (target.urls || []).slice(0, 3)) if (/^https?:\/\//.test(u)) found.push({ name: decodeURIComponent(u.split('/').pop()), source: 'ai', url: u });
  await take(found.slice(0, 8));
  // 2) Not enough that look like the right song: search the web through Cloak and dig links out of the pages
  let web = false;
  if (cands.filter((c) => match(target, c.name) >= 0.5).length < 2) { web = true; await take(await webFind(env, target)); }

  let ranked = { ranked: [] };
  if (cands.length) {
    try { ranked = aiOk ? await rank(env, target, cands) : heuristic(target, cands); } catch { ranked = heuristic(target, cands); }
  }
  const byId = new Map(cands.map((c) => [c.id, c]));
  const order = (ranked.ranked || []).filter((r) => byId.has(r.id));
  for (const c of cands) if (!order.some((r) => r.id === c.id)) order.push({ id: c.id, score: 0.1, reason: 'unranked' });
  const results = order.filter((r, i) => i === 0 || r.score >= 0.3).map((r) => shape(byId.get(r.id), r, target));

  const { _error, urls, ...pub } = target;
  const out = { query: q, target: pub, ai: aiOk, web, results, model: 'smart (Nemotron 3 Ultra via Cloak)', at: new Date().toISOString() };
  ctx.waitUntil(Promise.all([
    results.length && env.KV.put(key, JSON.stringify(out), { expirationTtl: 7 * DAY }),
    ...results.map((r) => env.KV.put(`encore:song:${r.id}`, JSON.stringify({ ...r, target: pub }), { expirationTtl: 90 * DAY })),
  ]));
  return { ...out, results: results.slice(0, limit), cached: false };
}

export async function handleEncore(req, env, ctx, url) {
  const path = url.pathname.slice('/api/encore'.length);
  if (path === '/search') {
    // POST only: browsers always send Origin on POST, so the origin check holds (same-origin GETs carry none)
    if (req.method !== 'POST') throw err(405, 'method', 'POST only');
    if (!originOk(req, env)) throw err(403, 'origin', 'not allowed from this origin');
    const b = await req.json().catch(() => ({}));
    return send(await search(req, env, ctx, b.q, Math.max(1, Math.min(10, +b.limit || 5))), 200, { 'cache-control': 'no-store' });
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
