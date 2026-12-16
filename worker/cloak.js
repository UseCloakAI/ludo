/* Cloak gateway: one place where Ludo, its apps and games reach Cloak's models (api.usecloak.org, worker
   `cloak-api`, over a service binding). No keys anywhere: Cloak's native /v1/chat and /v1/search are public.
   Apps never name Cloak tiers or routes: they ask for a model *role* and Ludo maps it here.

   HTTP (browser):  POST /api/cloak/chat    { app, model?, system?, messages | prompt, maxTokens?, json?, effort?, timeoutMs? }
                                             → { text } or, with json:true, { json }
                    POST /api/cloak/search  { app, query } → { items: [{ title, url, snippet }] }
   In the Worker:   import { cloakChat, cloakSearch, cloakRaw, cloakRead } from './cloak.js' (same checks, no HTTP hop).
                    cloakRaw / cloakRead pull files and pages through Cloak's server (/v1/raw, /v1/file), never the browser.

   Each app is registered in APPS with its allowed roles, token cap and rate-limit tier. Unknown app = 403. */
import { err, send, originOk } from './http.js';

// Model roles → Cloak tiers. kairos = Nemotron 3 Ultra 550B (Super as backup); kairos-fast = Nemotron 3 Super first.
export const MODELS = { smart: 'kairos', fast: 'kairos-fast' };

// Registry: who may use Cloak and how much. limit 'low' = 8 calls/min/IP, 'high' = 30 (wrangler.jsonc ratelimits).
export const APPS = {
  ludo: { models: ['fast'], maxTokens: 800, limit: 'high', search: true },
  encore: { models: ['smart', 'fast'], maxTokens: 2000, limit: 'low', search: true, fetch: true },
  'vela-keys': { models: ['fast'], maxTokens: 600, limit: 'high', search: false },
  // Ember & Empire's minds: called only from worker/ember.js, which holds the whole game to 70 calls a minute
  'ember-empire': { models: ['fast'], maxTokens: 1400, limit: 'high', search: false },
};

const ip = (req) => req?.headers.get('cf-connecting-ip') || 'anon';

async function gate(env, app, req, check) {
  const cfg = APPS[app];
  if (!cfg) throw err(403, 'unknown_app', `app "${app}" is not registered for Cloak (worker/cloak.js APPS)`);
  check?.(cfg);   // permission checks run before the limiter so a refused call doesn't spend a slot
  const rl = cfg.limit === 'high' ? env.CLOAK_RL_HIGH : env.CLOAK_RL_LOW;
  if (rl && req) {
    const { success } = await rl.limit({ key: `${app}:${ip(req)}` });
    if (!success) throw err(429, 'rate_limited', 'Too many requests. Try again in a minute.');
  }
  return cfg;
}

const cloakFetch = (env, path, body, ms) => (env.CLOAK || globalThis).fetch(`${env.CLOAK_API_BASE.replace(/\/$/, '')}${path}`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms),
});

// Pull the last balanced JSON object out of a model reply (handles <think>, ``` fences, prose around it).
export function extractJson(text) {
  const t = String(text).replace(/<think>[\s\S]*?<\/think>/g, '').replace(/```(?:json)?/g, '');
  for (let s = t.indexOf('{'); s !== -1; s = t.indexOf('{', s + 1)) {
    let depth = 0, inStr = false, esc = false;
    for (let i = s; i < t.length; i++) {
      const c = t[i];
      if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true; else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) { try { return JSON.parse(t.slice(s, i + 1)); } catch { break; } }
    }
  }
  throw err(502, 'bad_model_output', 'model returned no JSON');
}

// Effort levels Cloak understands (how long the model may think). Apps pass one per call; default 'low'.
const EFFORTS = ['minimal', 'low', 'medium', 'high'];

// Read Cloak's /v1/chat SSE stream ({think} / {delta} / {done, response} / {error}). Streaming matters: Cloak
// only fails over from a slow model (first-token deadline, stalls) on a stream, and we can report live activity.
async function readStream(res, onActivity, deadline) {
  const reader = res.body.getReader(), dec = new TextDecoder();
  let buf = '', text = '', phase = null;
  const timer = setTimeout(() => reader.cancel().catch(() => {}), Math.max(1000, deadline - Date.now()));
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) !== -1) {
        const block = buf.slice(0, i); buf = buf.slice(i + 2);
        const line = block.split('\n').find((l) => l.startsWith('data: '));
        if (!line) continue;
        let d; try { d = JSON.parse(line.slice(6)); } catch { continue; }
        if (d.error) throw err(502, 'cloak_error', String(d.error).slice(0, 200));
        if (d.think && phase !== 'thinking') { phase = 'thinking'; onActivity?.('thinking'); }
        if (d.delta) { if (phase !== 'writing') { phase = 'writing'; onActivity?.('writing'); } text += d.delta; }
        if (d.done) return d.response || text;
      }
    }
  } finally { clearTimeout(timer); }
  if (Date.now() >= deadline) throw err(504, 'cloak_timeout', 'Cloak took too long');
  return text;
}

// req = the incoming Request (for rate limiting by IP); pass null for calls already limited by the caller.
// timeoutMs caps the whole call; onActivity('thinking' | 'writing') reports what the model is doing.
export async function cloakChat(env, { app, model = 'fast', system, messages, prompt, maxTokens, json, effort = 'low', timeoutMs = 45000, onActivity }, req = null) {
  const cfg = await gate(env, app, req, (c) => {
    if (!c.models.includes(model)) throw err(403, 'model_not_allowed', `app "${app}" may use: ${c.models.join(', ')}`);
  });
  const msgs = Array.isArray(messages) ? messages : prompt ? [{ role: 'user', content: String(prompt) }] : null;
  if (!msgs?.length) throw err(400, 'bad_request', 'messages or prompt required');
  const clean = msgs.slice(-40).filter((m) => m && (m.role === 'user' || m.role === 'assistant'))
    .map((m) => ({ role: m.role, content: String(m.content ?? '').slice(0, 20000) }));
  const sys = [system, json && 'Reply with ONE JSON object only, no prose.'].filter(Boolean).join('\n\n').slice(0, 20000);
  const ms = Math.max(5000, Math.min(+timeoutMs || 45000, 90000)), deadline = Date.now() + ms;
  const r = await cloakFetch(env, '/chat', {
    model: MODELS[model], system: sys || undefined, messages: clean, stream: true,
    effort: EFFORTS.includes(effort) ? effort : 'low', max_tokens: Math.min(+maxTokens || cfg.maxTokens, cfg.maxTokens),
  }, ms).catch((e) => { throw e.name === 'TimeoutError' || e.name === 'AbortError' ? err(504, 'cloak_timeout', 'Cloak took too long') : err(502, 'cloak_error', e.message); });
  if (!r.ok) throw err(502, 'cloak_error', `Cloak ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const text = /event-stream/.test(r.headers.get('content-type') || '') ? await readStream(r, onActivity, deadline) : ((await r.json()).response || '');
  if (!text.trim()) throw err(502, 'cloak_error', 'Cloak sent an empty reply');
  return json ? { json: extractJson(text) } : { text };
}

export async function cloakSearch(env, { app, query }, req = null) {
  await gate(env, app, req, (c) => { if (!c.search) throw err(403, 'search_not_allowed', `app "${app}" can't use search`); });
  const q = String(query || '').trim().slice(0, 400);
  if (!q) throw err(400, 'bad_request', 'query required');
  const r = await cloakFetch(env, '/search', { query: q }, 20000);
  const j = await r.json().catch(() => ({}));
  return { items: (j.items || []).slice(0, 10) };
}

// Server-side only (no HTTP route): pull a file / read a page through Cloak's server. Cloak blocks private
// addresses (SSRF guard) and caps files at 10 MB. Returns the upstream Response / { content, type, binary }.
const canFetch = (app) => { if (!APPS[app]?.fetch) throw err(403, 'fetch_not_allowed', `app "${app}" can't fetch through Cloak`); };
export async function cloakRaw(env, app, url, ms = 12000) {
  canFetch(app);
  return (env.CLOAK || globalThis).fetch(`${env.CLOAK_API_BASE.replace(/\/$/, '')}/raw?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(ms) });
}
export async function cloakRead(env, app, url, maxChars = 200000) {
  canFetch(app);
  const r = await cloakFetch(env, '/file', { url, maxChars }, 15000);
  return r.ok ? r.json() : null;
}

export async function handleCloak(req, env, path) {
  if (req.method !== 'POST') throw err(405, 'method', 'POST only');
  if (!originOk(req, env)) throw err(403, 'origin', 'not allowed from this origin');
  const body = await req.json().catch(() => ({}));
  body.app = body.app || req.headers.get('x-ludo-app');
  if (path === '/api/cloak/chat') return send(await cloakChat(env, body, req), 200, { 'cache-control': 'no-store' });
  if (path === '/api/cloak/search') return send(await cloakSearch(env, body, req), 200, { 'cache-control': 'no-store' });
  throw err(404, 'not_found', 'unknown Cloak route');
}
