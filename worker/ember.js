/* Ember & Empire's backend: the creatures' cloud minds and the donated-key pool.

     POST /api/ember/think        { kind: 'thought' | 'council' | 'lore', ... } → { results } / { result }
     GET  /api/ember/pool         → { cloud, donors }
     POST /api/ember/keys         { key }        → { id, mask, token }   (donate an NVIDIA key)
     POST /api/ember/keys/remove  { id, token }  → { removed }

   Thinking draws first on Cloak's models through the Cloak gateway (cloak.js, Cloak's own NVIDIA keys), held to
   70 calls a minute for the whole game so Cloak chat keeps its share. Past that, or when Cloak fails, a donated
   key is used directly with NVIDIA, each key held to 35 a minute. Nothing here is trusted by the game: every
   thought still passes the Warden in apps/ember-empire/js/minds.js, and the game thinks locally on any error.

   Donated keys: checked once with a one-token call, encrypted with AES-GCM under the Worker secret
   EMBER_VAULT_KEY (base64, 32 bytes) and kept in KV under ember:key:<id>. A key is never sent back to any
   browser and never logged; the donor keeps a masked copy and a removal token (stored here only as a hash).
   A key NVIDIA later refuses (401/403) is deleted. Without EMBER_VAULT_KEY donations answer 503 not_set_up. */
import { err, send, originOk } from './http.js';
import { cloakChat, extractJson } from './cloak.js';

const NV = 'https://integrate.api.nvidia.com/v1';
const KEY_RE = /^nvapi-[A-Za-z0-9_-]{20,200}$/;
const POOL_MAX = 300;
const ip = (req) => req.headers.get('cf-connecting-ip') || 'anon';
const clip = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').slice(0, n);

// Rate limits: the Workers ratelimit bindings in wrangler.jsonc. Previews (the beta branch) don't get those
// bindings, so there a per-isolate count stands in (rougher: each isolate counts on its own).
const LOCAL = { EMBER_RL_IP: 20, EMBER_RL_CLOAK: 70, EMBER_RL_KEY: 35, EMBER_RL_DONATE: 5 };
const counts = new Map();
async function limit(env, name, key) {
  const b = env[name];
  if (b) { try { return (await b.limit({ key })).success; } catch { return true; } }
  const k = name + key, now = Date.now(), c = counts.get(k);
  if (!c || now - c.t > 60000) { counts.set(k, { t: now, n: 1 }); if (counts.size > 5000) counts.clear(); return true; }
  return ++c.n <= LOCAL[name];
}

/* ---------- vault ---------- */
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
let vaultCache = null;
async function vault(env) {
  if (!env.EMBER_VAULT_KEY || !env.KV) return null;
  if (vaultCache && vaultCache.raw === env.EMBER_VAULT_KEY) return vaultCache;
  const raw = unb64(env.EMBER_VAULT_KEY.trim());
  if (raw.length !== 32) return null;
  const aes = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  const mac = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  vaultCache = { raw: env.EMBER_VAULT_KEY, aes, mac };
  return vaultCache;
}
const keyId = async (v, key) => hex(await crypto.subtle.sign('HMAC', v.mac, new TextEncoder().encode('id:' + key))).slice(0, 24);
const sha = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
async function seal(v, key) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return { iv: b64(iv), ct: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, v.aes, new TextEncoder().encode(key))) };
}
async function open(v, rec) {
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(rec.iv) }, v.aes, unb64(rec.ct)));
}

// the donated pool's ids, cached for a minute per isolate (KV list is slow and counted)
let poolCache = { at: 0, ids: [] };
async function poolIds(env, fresh) {
  if (!env.KV) return [];
  if (!fresh && Date.now() - poolCache.at < 60000) return poolCache.ids;
  const ids = [];
  let cursor;
  do {
    const page = await env.KV.list({ prefix: 'ember:key:', cursor });
    for (const k of page.keys) ids.push(k.name.slice('ember:key:'.length));
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor && ids.length < POOL_MAX);
  poolCache = { at: Date.now(), ids };
  return ids;
}
const dropKey = async (env, id) => { await env.KV.delete('ember:key:' + id); poolCache.ids = poolCache.ids.filter((x) => x !== id); };

// The NVIDIA model for donated keys: EMBER_NV_MODEL if set, else the first Nemotron Super the catalogue lists.
async function nvModel(env, key) {
  if (env.EMBER_NV_MODEL) return env.EMBER_NV_MODEL;
  const cached = env.KV && (await env.KV.get('ember:nvmodel'));
  if (cached) return cached;
  try {
    const r = await fetch(`${NV}/models`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(6000) });
    const ids = ((await r.json()).data || []).map((m) => m.id).filter((x) => typeof x === 'string');
    const pick = ids.find((x) => /nemotron.*super/i.test(x)) || ids.find((x) => /nemotron/i.test(x)) || ids.find((x) => /llama.*instruct/i.test(x));
    if (pick) { await env.KV?.put('ember:nvmodel', pick, { expirationTtl: 86400 }); return pick; }
  } catch {}
  return 'nvidia/llama-3.3-nemotron-super-49b-v1.5';
}

/* ---------- donations ---------- */
async function donate(req, env) {
  if (!(await limit(env, 'EMBER_RL_DONATE', 'd:' + ip(req)))) throw err(429, 'rate_limited', 'Too many tries. Wait a minute.');
  const v = await vault(env);
  if (!v) throw err(503, 'not_set_up', 'Key donations are not switched on yet.');
  const body = await req.json().catch(() => ({}));
  const key = String(body.key || '').trim();
  if (!KEY_RE.test(key)) throw err(400, 'bad_key', 'That does not look like an NVIDIA key (it starts with nvapi-).');
  const id = await keyId(v, key);
  if (await env.KV.get('ember:key:' + id)) throw err(409, 'already', 'That key is already in the pool. Thank you!');
  if ((await poolIds(env, true)).length >= POOL_MAX) throw err(503, 'pool_full', 'The pool is full right now.');
  // one cheap check: a one-token reply. Only 401/403 means the key is bad; NVIDIA checks the key before anything else.
  let r;
  try {
    r = await fetch(`${NV}/chat/completions`, {
      method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ model: await nvModel(env, key), messages: [{ role: 'user', content: 'Say ok.' }], max_tokens: 1 }),
    });
  } catch { throw err(502, 'check_failed', 'Could not reach NVIDIA to check the key. Try again soon.'); }
  if (r.status === 401 || r.status === 403) throw err(400, 'key_refused', 'NVIDIA did not accept that key.');
  if (r.status >= 500) throw err(502, 'check_failed', 'NVIDIA is not answering right now. Try again soon.');
  const token = hex(crypto.getRandomValues(new Uint8Array(16)));
  const mask = `nvapi-…${key.slice(-4)}`;
  await env.KV.put('ember:key:' + id, JSON.stringify({ ...(await seal(v, key)), mask, rm: await sha(token), at: Date.now() }));
  poolCache.at = 0;
  return send({ id, mask, token }, 200, { 'cache-control': 'no-store' });
}

async function removeKey(req, env) {
  if (!(await limit(env, 'EMBER_RL_DONATE', 'r:' + ip(req)))) throw err(429, 'rate_limited', 'Too many tries. Wait a minute.');
  const { id, token } = await req.json().catch(() => ({}));
  if (!/^[0-9a-f]{24}$/.test(String(id)) || !/^[0-9a-f]{32}$/.test(String(token))) throw err(400, 'bad_request', 'id and token required');
  const raw = env.KV && (await env.KV.get('ember:key:' + id));
  if (!raw) return send({ removed: true });   // already gone
  if (JSON.parse(raw).rm !== (await sha(token))) throw err(403, 'not_yours', 'That removal code does not match.');
  await dropKey(env, id);
  return send({ removed: true }, 200, { 'cache-control': 'no-store' });
}

/* ---------- prompts ---------- */
const SYS_PEOPLE = [
  'You give voice to the people of one small band living on their own world. Each is alive and knows it; their world is real to them.',
  'Each person speaks only of what they have seen, own and know: the lists "knows", "stores" and "memories" are all of it.',
  'Never mention anything their people do not have yet, and nothing from outside their world. No modern words.',
  'Plain first person, one or two short sentences, in the plain way a person of their age would think it. Vary the wording from person to person.',
  'Let each thought run in order: what they notice, how it makes them feel, and what they will do about it.',
  'Each person decides their own next act: pick exactly one from their list "can", the only things they are able to do right now.',
  'If they just saw something strange ("justSaw"), it is the first thing on their mind and they react as a person of their age and nature would: go and look, call the others, keep well away, or take it as a sign. If they choose to go, pick the "look:" entry in "can".',
  'If something else is on their mind (a worry, a memory, someone they love or fear), give it as "side", one short line; leave it empty if nothing is.',
  'Each also says in one short line who they are now, from their own life ("life": partner, children, what they are good at, their place in camp). It should change as their life changes; never repeat "selfBefore" if their life has moved on.',
].join(' ');

function personLine(p) {
  const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] != null && o[k] !== '').map((k) => [k, o[k]]));
  const x = pick(p, ['name', 'stage', 'age', 'hunger', 'sick', 'cold', 'curiosity', 'mate', 'kid', 'lost', 'raidedBy', 'metWith', 'season', 'weather', 'fire', 'wants', 'untried']);
  x.mood = p.mood && typeof p.mood === 'object' ? Object.fromEntries(Object.entries(p.mood).slice(0, 4).map(([k, v]) => [clip(k, 10), Math.round(+v || 0)])) : undefined;
  for (const k of ['name', 'stage', 'mate', 'kid', 'lost', 'raidedBy', 'metWith', 'season', 'weather', 'wants', 'untried']) if (x[k] != null) x[k] = clip(x[k], 40);
  for (const k of ['memories', 'knows', 'stores']) x[k] = (Array.isArray(p[k]) ? p[k] : []).slice(0, k === 'knows' ? 40 : 8).map((s) => clip(s, 120));
  x.can = (Array.isArray(p.can) ? p.can : []).slice(0, 16).map((s) => clip(s, 30));
  if (p.life && typeof p.life === 'object') {
    const L = p.life;
    x.life = { mate: L.mate ? clip(L.mate, 30) : undefined, kids: +L.kids || 0, young: +L.young || 0, goodAt: (Array.isArray(L.best) ? L.best : []).slice(0, 3).map((s) => clip(s, 30)),
      role: L.role ? clip(L.role, 20) : undefined, founder: !!L.founder || undefined, elder: !!L.elder || undefined };
  }
  if (p.self && !p.selfStale) x.selfBefore = clip(p.self, 120);
  if (p.saw) x.justSaw = clip(p.saw, 90);
  if (p.fresh) x.memories = [];
  return x;
}

function thoughtMessages(body) {
  const items = (Array.isArray(body.items) ? body.items : []).slice(0, 6).map(personLine);
  if (!items.length) throw err(400, 'bad_request', 'items required');
  const w = body.world || {};
  return {
    n: items.length,
    system: SYS_PEOPLE,
    content: `World: the ${clip(w.species, 30) || 'people'}, ${clip(w.age, 30) || 'Stone Age'}, ${clip(w.season, 12) || ''}.\n` +
      `People (${items.length}):\n${items.map((x, i) => `${i + 1}. ${JSON.stringify(x)}`).join('\n')}\n\n` +
      `For each person in order: what do they notice, how do they feel, and what do they choose to do next? ` +
      `Return {"results":[{"thought":"...","act":"one entry from their can list","self":"I am ...","side":"" or a passing worry,"intent":"food|build|craft|explore|kin|rest","weight":0.0-1.0}, ...]} with exactly ${items.length} entries.`,
  };
}

function councilMessages(body) {
  const c = body.council || {};
  const tribes = (Array.isArray(c.tribes) ? c.tribes : []).slice(0, 12).map((t) => ({ id: +t.id || 0, name: clip(t.name, 30), trust: Math.round(+t.trust || 0), trades: +t.trades || 0, raids: +t.raids || 0 }));
  const facts = { pop: +c.pop || 0, foodDays: +c.foodDays || 0, roomShort: +c.roomShort || 0, unexplored: +c.unexplored || 0, untried: !!c.untried, strength: +c.strength || 1, tribes };
  return {
    system: 'You are the elders of a small band, meeting once a season. Decide plainly, as people who live this life.',
    content: `Our band: ${JSON.stringify(facts)}\nHow do we treat each neighbour, and what do we put our effort into this season? ` +
      `Return {"stance":{"<tribe id>":"welcome|wary|avoid"},"focus":"food|build|craft|explore|kin"}.`,
  };
}

function loreMessages(body) {
  const L = body.lore || {};
  const chronicle = (Array.isArray(L.chronicle) ? L.chronicle : []).slice(0, 24).map((s) => clip(s, 300));
  return {
    system: 'You are a chronicler of this people. Rewrite each line as they would tell it. Keep every name, number and fact. Plain words, one or two sentences each.',
    content: `People: ${clip(L.people, 40)}. Town: ${clip(L.town, 40)}.\nMyth: ${clip(L.myth, 600)}\nChronicle:\n${chronicle.map((s, i) => `${i + 1}. ${s}`).join('\n')}\n\n` +
      `Return {"myth":"...","chronicle":["...", ...]} with exactly ${chronicle.length} chronicle lines.`,
    tokens: 1400,
  };
}

/* ---------- providers ---------- */
async function viaCloak(env, m, tokens) {
  const { json } = await cloakChat(env, {
    app: 'ember-empire', model: 'fast', system: m.system, messages: [{ role: 'user', content: m.content }],
    json: true, effort: 'minimal', maxTokens: tokens, timeoutMs: 14000,
  }, null);
  return json;
}

async function viaDonated(env, m, tokens) {
  const v = await vault(env);
  if (!v) return null;
  const ids = [...(await poolIds(env))].sort(() => Math.random() - 0.5);
  for (const id of ids.slice(0, 4)) {
    if (!(await limit(env, 'EMBER_RL_KEY', 'k:' + id))) continue;
    const raw = await env.KV.get('ember:key:' + id);
    if (!raw) continue;
    let key;
    try { key = await open(v, JSON.parse(raw)); } catch { continue; }
    let r;
    try {
      r = await fetch(`${NV}/chat/completions`, {
        method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, signal: AbortSignal.timeout(14000),
        body: JSON.stringify({ model: await nvModel(env, key), temperature: 0.8, max_tokens: tokens,
          messages: [{ role: 'system', content: m.system + '\n\nReply with ONE JSON object only, no prose.' }, { role: 'user', content: m.content }] }),
      });
    } catch { continue; }
    if (r.status === 401 || r.status === 403) { await dropKey(env, id); continue; }   // revoked: forget it
    if (!r.ok) continue;
    const text = (await r.json().catch(() => ({}))).choices?.[0]?.message?.content || '';
    try { return extractJson(text); } catch { continue; }
  }
  return null;
}

async function think(req, env) {
  if (!(await limit(env, 'EMBER_RL_IP', 't:' + ip(req)))) throw err(429, 'rate_limited', 'busy');
  const body = await req.json().catch(() => ({}));
  const m = body.kind === 'council' ? councilMessages(body) : body.kind === 'lore' ? loreMessages(body) : thoughtMessages(body);
  const tokens = m.tokens || (body.kind === 'council' ? 300 : 200 * (m.n || 1) + 120);
  let out = null, via = null;
  if (await limit(env, 'EMBER_RL_CLOAK', 'cloak')) {
    try { out = await viaCloak(env, m, Math.min(tokens, 1400)); via = 'cloak'; } catch {}
  }
  if (!out) { out = await viaDonated(env, m, tokens); if (out) via = 'donated'; }
  if (!out) throw err(429, 'rate_limited', 'busy');
  const h = { 'cache-control': 'no-store', 'x-ember-via': via };
  if (body.kind === 'council' || body.kind === 'lore') return send({ result: out.result || out }, 200, h);
  const results = Array.isArray(out.results) ? out.results : Array.isArray(out) ? out : [];
  return send({ results: results.slice(0, m.n).map((x) => ({ thought: clip(x?.thought, 300), act: clip(x?.act, 30), self: clip(x?.self, 160), side: clip(x?.side, 160), intent: clip(x?.intent, 10), weight: +x?.weight || 0.5 })) }, 200, h);
}

export async function handleEmber(req, env, path) {
  if (path === '/api/ember/pool' && req.method === 'GET') {
    const ids = await poolIds(env);
    return send({ cloud: true, donors: ids.length, donations: !!(await vault(env)) }, 200, { 'cache-control': 'no-store' });
  }
  if (req.method !== 'POST') throw err(405, 'method', 'POST only');
  if (!originOk(req, env)) throw err(403, 'origin', 'not allowed from this origin');
  if (path === '/api/ember/think') return think(req, env);
  if (path === '/api/ember/keys') return donate(req, env);
  if (path === '/api/ember/keys/remove') return removeKey(req, env);
  throw err(404, 'not_found', 'unknown Ember route');
}
