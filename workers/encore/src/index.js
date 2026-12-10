/* Encore API Worker. Routes (all JSON unless noted):
   GET|POST /v1/search      AI search → verified MIDI + per-stem SoundFonts (KV-cached 7 days)
   GET  /v1/song/:id        one stored result
   GET  /v1/midi/:sha.mid   MIDI bytes (R2 or KV) (immutable)
   GET  /v1/sf/:bank/:inst.json[?lo=&hi=]   SoundFont notes (immutable)
   GET  /v1/health */
import { plan, rank } from './ai.js';
import { bitmidi, allowed, load } from './sources.js';
import { soundfont } from './soundfont.js';
import { DEFAULT_BANK, BANKS } from './gm.js';
import { blobs } from './store.js';

const DAY = 86400;
const VERSION = 1; // bump to invalidate cached searches when the response shape changes

const err = (status, code, message) => Object.assign(new Error(message), { status, code });

function cors(req, env, pub) {
  const o = req.headers.get('origin');
  const ok = pub ? '*' : o && env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).includes(o) ? o : null;
  return ok ? { 'access-control-allow-origin': ok, 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400', vary: 'origin' } : {};
}
const send = (body, status, headers = {}) => new Response(typeof body === 'string' || body instanceof ArrayBuffer || body?.getReader ? body : JSON.stringify(body),
  { status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } });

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
    midi: { url: `/v1/midi/${c.sha256}.mid`, sha256: c.sha256, bytes: c.bytes, format: c.midi.format, ppq: c.midi.ppq, bpm: c.midi.bpm, durationSec: c.midi.durationSec, tracks: c.midi.tracks },
    stems: c.midi.stems.map((s) => {
      const bank = BANKS[banks[s.channel]] ? banks[s.channel] : DEFAULT_BANK;
      return {
        id: `ch${s.channel}`, channel: s.channel, label: s.names[0] || s.label, instrument: s.label, program: s.program,
        family: s.family, drums: s.drums, notes: s.notes, range: s.range, tracks: s.tracks,
        soundfont: { bank, instrument: s.gm, url: `/v1/sf/${bank}/${s.gm}.json?lo=${s.range[0]}&hi=${s.range[1]}` },
      };
    }),
  };
}

async function search(req, env, ctx, q, limit) {
  const nq = norm(q);
  if (nq.length < 2) throw err(400, 'bad_query', 'query must be at least 2 characters');
  const key = `q:${VERSION}:${await hash(nq)}`;
  const cached = await env.KV.get(key, 'json');
  if (cached) return { ...cached, results: cached.results.slice(0, limit), cached: true };

  if (env.SEARCH_LIMIT) {
    const { success } = await env.SEARCH_LIMIT.limit({ key: req.headers.get('cf-connecting-ip') || 'anon' });
    if (!success) throw err(429, 'rate_limited', 'too many searches, try again in a minute');
  }
  if (!env.CLOAK_API_KEY) throw err(503, 'not_configured', 'CLOAK_API_KEY secret is not set');

  let target, aiOk = true;
  try { target = await plan(env, q); } catch (e) { aiOk = false; target = { title: q, terms: [q], urls: [], _error: e.message }; }
  target.terms = [...new Map([...(target.terms || []).slice(0, 3), target.artist ? `${target.artist} ${target.title}` : target.title]
    .filter((t) => typeof t === 'string' && t.trim()).map((t) => [norm(t), t.trim()])).values()].slice(0, 3);

  const found = (await Promise.all(target.terms.map((t) => bitmidi(t)))).flat();
  for (const u of (target.urls || []).slice(0, 4)) if (allowed(env, u)) found.push({ name: decodeURIComponent(u.split('/').pop()), source: 'ai', url: u });
  const seen = new Set(), list = found.filter((c) => !seen.has(c.url) && seen.add(c.url)).slice(0, 10);
  const shas = new Set(), cands = (await Promise.all(list.map((c) => load(env, c)))).filter((c) => c && !shas.has(c.sha256) && shas.add(c.sha256));

  let ranked = { ranked: [] };
  if (cands.length) {
    try { ranked = aiOk ? await rank(env, target, cands) : heuristic(target, cands); } catch { ranked = heuristic(target, cands); }
  }
  const byId = new Map(cands.map((c) => [c.id, c]));
  const order = (ranked.ranked || []).filter((r) => byId.has(r.id));
  for (const c of cands) if (!order.some((r) => r.id === c.id)) order.push({ id: c.id, score: 0.1, reason: 'unranked' });
  const results = order.filter((r, i) => i === 0 || r.score >= 0.3).map((r) => shape(byId.get(r.id), r, target));

  const { _error, urls, ...pub } = target;
  const out = { query: q, target: pub, ai: aiOk, results, model: env.CLOAK_MODEL, at: new Date().toISOString() };
  ctx.waitUntil(Promise.all([
    results.length && env.KV.put(key, JSON.stringify(out), { expirationTtl: 7 * DAY }),
    ...results.map((r) => env.KV.put(`song:${r.id}`, JSON.stringify({ ...r, target: pub }), { expirationTtl: 90 * DAY })),
  ]));
  return { ...out, results: results.slice(0, limit), cached: false };
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url), path = url.pathname;
    const pub = /^\/v1\/(midi|sf)\//.test(path);
    const h = cors(req, env, pub);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    try {
      if (path === '/v1/health') return send({ ok: true, model: env.CLOAK_MODEL, configured: !!env.CLOAK_API_KEY }, 200, h);

      if (path === '/v1/search') {
        let q = url.searchParams.get('q'), limit = +url.searchParams.get('limit') || 5;
        if (req.method === 'POST') { const b = await req.json().catch(() => ({})); q = b.q ?? q; limit = +b.limit || limit; }
        const out = await search(req, env, ctx, q, Math.max(1, Math.min(10, limit)));
        return send(out, 200, { ...h, 'cache-control': 'no-store' });
      }

      let m = path.match(/^\/v1\/song\/([0-9a-f]{16})$/);
      if (m) {
        const s = await env.KV.get(`song:${m[1]}`);
        return s ? send(s, 200, { ...h, 'cache-control': 'public, max-age=3600' }) : send({ error: 'not_found' }, 404, h);
      }

      m = path.match(/^\/v1\/midi\/([0-9a-f]{64})\.mid$/);
      if (m) {
        const o = await blobs(env).get(`midi/${m[1]}.mid`);
        return o ? send(o.body, 200, { ...h, 'content-type': 'audio/midi', 'cache-control': 'public, max-age=31536000, immutable' }) : send({ error: 'not_found' }, 404, h);
      }

      m = path.match(/^\/v1\/sf\/(\w+)\/(\w+)\.json$/);
      if (m) {
        const edge = caches.default, hit = await edge.match(req.url);
        if (hit) return new Response(hit.body, { status: 200, headers: { ...Object.fromEntries(hit.headers), ...h } });
        const sf = await soundfont(env, m[1], m[2], url);
        if (!sf) return send({ error: 'not_found' }, 404, h);
        const res = send(sf, 200, { 'cache-control': 'public, max-age=31536000, immutable' });
        ctx.waitUntil(edge.put(req.url, res.clone()));
        return new Response(res.body, { status: 200, headers: { ...Object.fromEntries(res.headers), ...h } });
      }

      return send({ error: 'not_found' }, 404, h);
    } catch (e) {
      return send({ error: e.code || 'server_error', message: e.message }, e.status || 500, h);
    }
  },
};
