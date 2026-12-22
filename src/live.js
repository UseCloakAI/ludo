/* Ludo Live SDK: multiplayer for any game Ludo runs. One import, no setup:
     import { live } from '/src/live.js';          // from a game or app on Ludo's origin
     const room = await live.quick({ game: 'my-game', max: 4 });   // or live.create({...}) / live.join('K7QXW')
     live.on('snap', (s) => { ... });              // other players' latest states, 20 times a second
     live.state({ x, y, z, yaw });                 // yours: call it every frame, only the newest is sent
     live.send({ type: 'honk' });                  // an event to everyone (or live.send(d, playerId))
   The server is Cloak Brain (UseCloakAI/cloak brain/live.js), reached through /api/live (worker/live.js).
   Players need a Ludo account: the SDK asks the Ludo shell for the session (it never stores it).
   It reconnects on its own (and rejoins the room) when the brain restarts for an update.

   Events (live.on(name, fn)):
     status  'connecting' | 'online' | 'offline' | 'sign_in'
     room    the room you're in (or null): { code, game, host, max, public, name, data, players }
     join    a player came in: { id, user, name }      left   { id, why }      host   new host's id
     snap    { [playerId]: state }   (also kept in live.peers with the previous state, for smoothing)
     ev      (data, fromId)           data   (key, value)   error  { code, msg }
     correct (lastState)  a server-run room refused your last state (too fast to be real); it kept this one
   Handy: live.me, live.room, live.isHost, live.peers, live.ping (round trip, ms),
          live.set(k, v) / live.kick(id) (host), live.leave(), live.close(), live.rooms(game), live.status(). */

/* Worlds: games whose server runs the whole game (lge/live). One binary socket to one of its servers, same sign-in:
     const w = world({ game, version, to: 'quick' | 'new' | 'K7QXW' }, { open(info, send), message(bytes), closed({ code, why, again }) });
     w.send(bytes);  w.close();
   info = { code, open, max }. It dials again by itself after a drop (same server first, then any); `again: false` in
   closed() means it's over: code says why (WORLD_WHY). */
import { isBeta, BETA_HOST } from './channel.js';
const DOOR = new URL('/api/live/', isBeta() ? BETA_HOST : location.origin).href;   // the Beta channel talks to the beta build's worker
export const WORLD_WHY = { 4001: 'elsewhere', 4010: 'version', 4011: 'full', 4012: 'gone', 4013: 'unavailable', 4014: 'kicked', 4401: 'sign_in' };
export function world({ game, version, to = 'quick' }, on) {
  let sock = null, over = false, tries = 0, code = null, timer = 0, quiet = 0, since = performance.now();
  // a connection can die without closing (Wi-Fi gone, computer asleep). A world never stops talking, so six silent seconds mean it's lost
  const watch = setInterval(() => { if (sock && sock.readyState === 1 && ++quiet > 6) { const s = sock; s.close(); s.onclose({ code: 1006 }); } }, 1000);
  const end = (c, why) => { over = true; clearInterval(watch); on.closed({ code: c, why, again: false }); };
  async function dial() {
    const token = await askToken(); if (over) return; if (!token) return end(4401, 'sign_in');
    const s = sock = new WebSocket(`${DOOR.replace(/^http/, 'ws')}world?${new URLSearchParams({ game, v: version, to: code || to })}`, ['ludo-live', 'bearer.' + token]);
    s.binaryType = 'arraybuffer'; quiet = 0;
    s.onmessage = (e) => {
      if (sock !== s) return; quiet = 0; if (typeof e.data !== 'string') return on.message(new Uint8Array(e.data));
      let m; try { m = JSON.parse(e.data); } catch (x) { return; }
      if (m.t === 'world') { code = m.code; tries = 0; on.open(m, (b) => { if (s.readyState === 1) s.send(b); }); }
    };
    s.onclose = (e) => {
      if (sock !== s || over) return; sock = null;
      if (!tries) since = performance.now();
      const was = code; if (e.code === 4012 && was) { code = null; to = 'quick'; }   // that server is gone: any other will do
      else if (WORLD_WHY[e.code] && e.code !== 4013) return end(e.code, WORLD_WHY[e.code]);
      if (performance.now() - since > (was || tries > 3 ? 90000 : 12000)) return end(4013, 'unavailable');
      on.closed({ code: e.code, why: 'lost', again: true }); timer = setTimeout(dial, Math.min(5000, 400 * 2 ** tries++) + Math.random() * 300);
    };
  }
  dial();
  return { send(b) { if (sock && sock.readyState === 1) sock.send(b); }, again() { if (sock) { tries ||= 1; sock.close(4000); } }, close() { if (over) return; over = true; clearTimeout(timer); clearInterval(watch); if (sock) sock.close(4001); }, get code() { return code; } };
}
export async function worlds(game, version) {
  const token = await askToken(), r = await fetch(`${DOOR}worlds?${new URLSearchParams({ game, v: version })}`, token ? { headers: { Authorization: 'Bearer ' + token } } : {}).catch(() => null);
  return r && r.ok ? r.json() : { up: false, servers: [], friends: [] };
}

// Ludo's account function as the player, for what a game offers about other players ("social-block", "social-report")
export async function social(action, body = {}) {
  const [{ SUPABASE }, token] = await Promise.all([import('./account.js'), askToken()]); if (!token) throw new Error('Sign in to Ludo first.');
  const r = await fetch(`${SUPABASE.url}/functions/v1/account`, { method: 'POST', headers: { apikey: SUPABASE.key, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, action }) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {}; if (!r || !r.ok || j.error) throw new Error(j.error || 'Couldn’t reach Ludo. Try again.'); return j;
}

const HOSTED = window.parent !== window;
const handlers = new Map();
const emit = (name, ...a) => (handlers.get(name) || []).forEach((f) => { try { f(...a); } catch (e) { console.error(e); } });

let ws = null, status = 'offline', me = null, room = null, ping = 0, retry = 0, retryTimer = 0, closedByUs = false;
let want = null;   // what to rejoin after a reconnect: { code } of the last room
let pendingState = null, pendingDirty = false;
const waiting = [];   // resolvers for create/join/quick
const peers = new Map();   // id → { id, name, user, state, prev, at, prevAt }

function setStatus(s) { if (s !== status) { status = s; emit('status', s); } }

/* ---------- the session, from the Ludo shell ---------- */
function askToken() {
  if (!HOSTED) {   // Ludo's own page (dev): read the stored session
    try { const s = JSON.parse(localStorage.getItem('ludo.session') || 'null'); return Promise.resolve(s && s.access_token || null); } catch (e) { return Promise.resolve(null); }
  }
  return new Promise((resolve) => {
    const id = Math.random().toString(36).slice(2);
    const done = (t) => { removeEventListener('message', on); clearTimeout(timer); resolve(t); };
    const on = (e) => { if (e.source === window.parent && e.origin === location.origin && e.data && e.data.ludo === 'live-token' && e.data.id === id) done(e.data.token || null); };
    const timer = setTimeout(() => done(null), 5000);
    addEventListener('message', on);
    window.parent.postMessage({ ludo: 'live-token', id }, location.origin);
  });
}

/* ---------- the socket ---------- */
async function open() {
  if (ws || closedByUs) return;
  setStatus('connecting');
  const token = await askToken();
  if (!token) { setStatus('sign_in'); return; }
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/live/ws`;
  let sock;
  try { sock = new WebSocket(url, ['ludo-live', 'bearer.' + token]); } catch (e) { return later(); }
  ws = sock;
  let opened = false;
  sock.onopen = () => { opened = true; retry = 0; setStatus('online'); };
  sock.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch (x) { return; } onMessage(m); };
  sock.onclose = (e) => {
    if (ws === sock) ws = null;
    me = null;
    if (e.code === 4001 || closedByUs) { room = null; peers.clear(); emit('room', null); setStatus('offline'); return; }
    if (!opened && retry >= 2) setStatus('offline');
    later();
  };
}
function later() {
  clearTimeout(retryTimer);
  if (closedByUs) return;
  const ms = Math.min(15000, 1000 * 2 ** retry++) + Math.random() * 500;
  retryTimer = setTimeout(open, ms);
}
const out = (m) => { if (ws && ws.readyState === 1) { ws.send(JSON.stringify(m)); return true; } return false; };

function onMessage(m) {
  switch (m.t) {
    case 'hello':
      me = m.you;
      // back after a restart: rejoin, and bring the room back if the brain lost it (rooms live in its memory)
      if (want && want.code) out({ t: 'join', room: want.code, again: want.again });
      return;
    case 'room':
      room = m.room;
      peers.clear();
      if (room) for (const p of room.players) if (!me || p.id !== me.id) peers.set(p.id, { ...p, state: null, prev: null, at: 0, prevAt: 0 });
      want = room ? { code: room.code, again: { game: room.game, max: room.max, public: room.public, name: room.name, data: room.data } } : null;
      emit('room', room);
      settle(room);
      return;
    case 'join':
      if (room) room.players.push(m.p);
      peers.set(m.p.id, { ...m.p, state: null, prev: null, at: 0, prevAt: 0 });
      return emit('join', m.p);
    case 'left':
      if (room) room.players = room.players.filter((p) => p.id !== m.id);
      peers.delete(m.id);
      return emit('left', m);
    case 'host': if (room) room.host = m.id; return emit('host', m.id);
    case 'data':
      if (room) { if (m.v == null) delete room.data[m.k]; else room.data[m.k] = m.v; }
      return emit('data', m.k, m.v);
    case 'snap': {
      const now = performance.now();
      for (const [id, s] of Object.entries(m.s)) {
        const p = peers.get(id);
        if (p) { p.prev = p.state; p.prevAt = p.at; p.state = s; p.at = now; }
      }
      return emit('snap', m.s);
    }
    case 'ev': return emit('ev', m.d, m.from);
    case 'correct': return emit('correct', m.d);
    case 'pong': ping = Math.round(performance.now() - m.n); return;
    case 'error':
      if (['no_room', 'room_full', 'full', 'game'].includes(m.code)) {
        want = null; settle(null, m);
        if (room && !waiting.length && m.code !== 'game') { room = null; peers.clear(); emit('room', null); }   // a rejoin that failed
      }
      return emit('error', m);
  }
}
function settle(r, error) {
  const all = waiting.splice(0);
  for (const w of all) error ? w.reject(Object.assign(new Error(error.msg), { code: error.code })) : w.resolve(r);
}
function ask(msg) {
  closedByUs = false; want = null;   // an explicit ask replaces any automatic rejoin
  return new Promise((resolve, reject) => {
    waiting.push({ resolve, reject });
    const go = () => { if (!out(msg)) return false; return true; };
    if (go()) return;
    // not connected yet: send once online
    const on = (s) => {
      if (s === 'online') { off('status', on); setTimeout(() => go(), 0); }
      else if (s === 'sign_in') { off('status', on); settle(null, { code: 'sign_in', msg: 'Sign in to Ludo to play online.' }); }
    };
    live.on('status', on);
    open();
  });
}
function off(name, fn) { const l = handlers.get(name); if (l) l.delete(fn); }

// Your state goes out at most 20 times a second, newest only; ping every 5 s keeps the round trip fresh.
setInterval(() => { if (pendingDirty && room && out({ t: 'state', d: pendingState })) pendingDirty = false; }, 50);
setInterval(() => { out({ t: 'ping', n: performance.now() }); }, 5000);
addEventListener('pagehide', () => { if (ws) { closedByUs = true; ws.close(1000); } });

export const live = {
  on(name, fn) { if (!handlers.has(name)) handlers.set(name, new Set()); handlers.get(name).add(fn); return () => off(name, fn); },
  off,
  connect() { closedByUs = false; open(); return live; },
  create(opts = {}) { return ask({ t: 'create', game: opts.game, max: opts.max, public: opts.public, name: opts.name, data: opts.data }); },
  join(code) { return ask({ t: 'join', room: String(code || '').toUpperCase() }); },
  quick(opts = {}) { return ask({ t: 'quick', game: opts.game, max: opts.max }); },
  leave() { want = null; out({ t: 'leave' }); },
  state(d) { pendingState = d; pendingDirty = true; },
  send(d, to) { return room ? out({ t: 'ev', d, ...(to ? { to } : {}) }) : false; },
  set(k, v) { return out({ t: 'set', k, v }); },
  kick(id) { return out({ t: 'kick', id }); },
  close() { closedByUs = true; want = null; clearTimeout(retryTimer); if (ws) ws.close(1000); },
  async rooms(game) { const r = await fetch(`/api/live/rooms${game ? `?game=${encodeURIComponent(game)}` : ''}`); return r.ok ? r.json() : { up: false, rooms: [] }; },
  async status() { const r = await fetch('/api/live/status').catch(() => null); return r && r.ok ? r.json() : { up: false }; },
  get me() { return me; },
  get room() { return room; },
  get isHost() { return !!(room && me && room.host === me.id); },
  get peers() { return peers; },
  get ping() { return ping; },
  get online() { return status === 'online'; },
  get connection() { return status; },
};
