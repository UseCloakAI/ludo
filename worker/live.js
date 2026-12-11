/* Ludo Live: multiplayer for any Ludo game. The server runs on Cloak Brain (UseCloakAI/cloak brain/live.js);
   this Worker is its front door: it checks the player's Ludo account, then hands the socket to
   cloak-blinks-api over the BLINKS service binding, which adds the brain's token and goes through the tunnel.
     GET /api/live/status            is Live up? players, rooms (public)
     GET /api/live/rooms?game=<id>   public rooms of a game
     GET /api/live/ws                WebSocket. Subprotocols: "ludo-live" + "bearer.<Ludo access token>"
                                     (browsers can't set headers on a WebSocket; the token never reaches the brain)
   Client: src/live.js. Protocol: the header of brain/live.js. */
import { send, originOk } from './http.js';

const GAME_RE = /^[a-z0-9][a-z0-9._-]{0,39}$/;
const seen = new Map();   // token hash → { who, until }: one account check a minute per token per isolate

async function sha(s) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}

// The player's own profile row (RLS: read own) proves the token and gives the name in one call.
async function who(env, token) {
  const k = await sha(token);
  const hit = seen.get(k);
  if (hit && hit.until > Date.now()) return hit.who;
  const r = await fetch(`${env.LUDO_SUPABASE_URL}/rest/v1/profiles?select=id,username,display_name&limit=1`, {
    headers: { apikey: env.LUDO_SUPABASE_KEY, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!r || !r.ok) return null;
  const row = (await r.json().catch(() => []))[0];
  if (!row) return null;
  const w = { id: row.id, name: row.display_name || row.username };
  if (seen.size > 2000) seen.clear();
  seen.set(k, { who: w, until: Date.now() + 60_000 });
  return w;
}

const brain = (env, path, init) => env.BLINKS.fetch(new Request(`https://ludo.internal/service/live${path}`, init));

export async function handleLive(req, env, url) {
  const path = url.pathname.slice('/api/live'.length).replace(/\/+$/, '') || '/';
  if (!env.BLINKS) return send({ error: 'live_offline', message: 'Ludo Live isn’t set up here.' }, 503);

  if (path === '/ws') {
    if ((req.headers.get('upgrade') || '').toLowerCase() !== 'websocket') return send({ error: 'websocket_only' }, 426);
    if (!originOk(req, env)) return send({ error: 'origin' }, 403);
    const protos = (req.headers.get('sec-websocket-protocol') || '').split(',').map((s) => s.trim());
    const token = (protos.find((p) => p.startsWith('bearer.')) || '').slice(7);
    if (!protos.includes('ludo-live') || !token) return send({ error: 'sign_in', message: 'Sign in to play online.' }, 401);
    const w = await who(env, token);
    if (!w) return send({ error: 'sign_in', message: 'Sign in again to play online.' }, 401);
    const res = await brain(env, '/ws', { headers: { Upgrade: 'websocket', 'Sec-WebSocket-Protocol': 'ludo-live', 'X-Ludo-User': w.id, 'X-Ludo-Name': encodeName(w.name) } });
    if (res.status === 101) return res;   // Cloudflare joins the two ends
    return send({ error: 'live_offline', message: 'Ludo Live is offline right now.' }, 503);
  }
  if (req.method !== 'GET') return send({ error: 'not_found' }, 404);
  if (path === '/status') {
    const res = await brain(env, '/status').catch(() => null);
    const j = res && res.ok ? await res.json().catch(() => null) : null;
    return send(j ? { up: true, players: j.players, rooms: j.rooms, games: j.games } : { up: false }, 200, { 'cache-control': 'no-store' });
  }
  if (path === '/rooms') {
    const game = (url.searchParams.get('game') || '').toLowerCase();
    if (game && !GAME_RE.test(game)) return send({ error: 'game' }, 400);
    const res = await brain(env, `/rooms${game ? `?game=${encodeURIComponent(game)}` : ''}`).catch(() => null);
    if (!res || !res.ok) return send({ up: false, rooms: [] }, 200, { 'cache-control': 'no-store' });
    return send({ up: true, ...(await res.json()) }, 200, { 'cache-control': 'no-store' });
  }
  return send({ error: 'not_found' }, 404);
}

// Headers are Latin-1: names with other letters travel percent-encoded and the brain shows them as sent.
const encodeName = (n) => (/^[\x20-\x7e]*$/.test(n) ? n : encodeURIComponent(n)).slice(0, 72);
