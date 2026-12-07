/* Announcements from Ludo's admins (sent from Settings › Users and Accounts › Announcements; the `account`
   edge function checks the sender is an admin). Everyone reads live ones straight from the table (RLS:
   not withdrawn, not expired, last 14 days). Each is shown once per browser. A browser's first check only
   shows what's under a day old (and anything critical) so a fresh install isn't buried in old news.

   Arrival: one Supabase Realtime socket per open Ludo, joined to the public broadcast channel
   `ludo-announcements`. When an admin sends, the edge function broadcasts a nudge and every open Ludo
   re-reads the table within a couple of seconds. The nudge carries nothing trusted (anyone could send one),
   so nudges are rate-limited here and only ever cause a re-read. Light on Supabase: the socket idles with a
   heartbeat every 25 s, closes after a minute in a hidden tab, and the table is only read on a nudge, on
   start / coming back, and by a slow safety poll (10 min while the socket is up, 90 s while it's down). */
import { SUPABASE } from './account.js';

const SEEN = 'ludo.announce.seen', DAY = 864e5;
const POLL_LIVE = 10 * 60e3, POLL_DOWN = 90e3, HEARTBEAT = 25e3, HIDDEN_CLOSE = 60e3, NUDGE_GAP = 5e3;
const TOPIC = 'realtime:ludo-announcements';
let seen = (() => { try { return JSON.parse(localStorage.getItem(SEEN)); } catch (e) { return null; } })();
const first = !seen;
seen = seen || [];
const save = () => { try { localStorage.setItem(SEEN, JSON.stringify(seen.slice(-200))); } catch (e) {} };

// Other private topics riding the same socket (Social's per-player nudge). Same rule: a nudge carries nothing
// trusted, it only causes a re-read through the edge function.
const extra = new Map();   // 'realtime:<topic>' -> callback
let sendNow = null, refN = 1e6;
const joinMsg = (topic) => { const r = String(++refN); return { topic, event: 'phx_join', ref: r, join_ref: r, payload: { config: { broadcast: { ack: false, self: false }, presence: { enabled: false }, private: false } } }; };
export function listen(topic, cb) {
  const t = 'realtime:' + topic;
  extra.set(t, cb);
  if (sendNow) sendNow(joinMsg(t));
  return () => { if (extra.get(t) !== cb) return; extra.delete(t); if (sendNow) sendNow({ topic: t, event: 'phx_leave', payload: {}, ref: String(++refN) }); };
}

export function startAnnouncements(show) {
  let busy = false, again = false, firstRun = first, lastCheck = 0, nudgeT = 0;

  /* ---- read the table ---- */
  async function check() {
    if (!navigator.onLine || document.hidden) return;
    if (busy) { again = true; return; }
    busy = true; lastCheck = Date.now();
    try {
      const r = await fetch(`${SUPABASE.url}/rest/v1/announcements?select=id,severity,title,body,created_at&order=created_at.asc&limit=20`,
        { headers: { apikey: SUPABASE.key, Authorization: 'Bearer ' + SUPABASE.key }, cache: 'no-store' });
      if (!r.ok) return;
      const list = await r.json();
      const fresh = list.filter((a) => !seen.includes(a.id));
      fresh.forEach((a) => seen.push(a.id));
      if (fresh.length) save();
      fresh.filter((a) => !firstRun || a.severity === 'critical' || Date.now() - new Date(a.created_at) < DAY)
        .sort((a, b) => (b.severity === 'critical') - (a.severity === 'critical')).forEach(show);   // critical first
      firstRun = false;
    } catch (e) { /* offline or blocked: the poll tries again */ }
    finally { busy = false; if (again) { again = false; setTimeout(check, NUDGE_GAP); } }
  }
  // a nudge: re-read soon, spread over ~2 s so every open Ludo doesn't hit the table in the same instant,
  // and never more than once per NUDGE_GAP however many nudges arrive
  function nudged() {
    if (nudgeT) return;
    const wait = Math.max(0, lastCheck + NUDGE_GAP - Date.now()) + Math.random() * 2000;
    nudgeT = setTimeout(() => { nudgeT = 0; check(); }, wait);
  }

  /* ---- slow safety poll ---- */
  let pollT = 0;
  const poll = () => { clearTimeout(pollT); pollT = setTimeout(() => { check(); poll(); }, joined ? POLL_LIVE : POLL_DOWN); };

  /* ---- Realtime socket (Phoenix protocol 1.0.0, JSON text frames; no supabase-js) ---- */
  let ws = null, joined = false, ref = 0, beatT = 0, retryT = 0, retries = 0, hideT = 0;
  function open() {
    if (ws || !navigator.onLine || document.hidden || typeof WebSocket !== 'function') return;
    clearTimeout(retryT);
    const sock = ws = new WebSocket(`${SUPABASE.url.replace(/^http/, 'ws')}/realtime/v1/websocket?apikey=${encodeURIComponent(SUPABASE.key)}&vsn=1.0.0`);
    const send = (m) => { if (sock.readyState === 1) sock.send(JSON.stringify(m)); };
    sock.onopen = () => {
      const r = String(++ref);
      send({ topic: TOPIC, event: 'phx_join', ref: r, join_ref: r, payload: { config: { broadcast: { ack: false, self: false }, presence: { enabled: false }, private: false } } });
      sendNow = send; extra.forEach((_, t) => send(joinMsg(t)));
      clearInterval(beatT);
      beatT = setInterval(() => send({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(++ref) }), HEARTBEAT);
    };
    sock.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch (x) { return; }
      if (extra.has(m.topic)) { if (m.event === 'broadcast') extra.get(m.topic)(m.payload && m.payload.event); return; }
      if (m.topic !== TOPIC) return;
      if (m.event === 'phx_reply' && m.payload && m.payload.status === 'ok' && !joined) {
        joined = true; retries = 0; poll();
        check();   // anything sent while we were connecting
      } else if (m.event === 'phx_reply' && !joined && m.payload && m.payload.status !== 'ok') sock.close();
      else if (m.event === 'broadcast') nudged();
      else if (m.event === 'phx_error' || m.event === 'phx_close') sock.close();
    };
    sock.onclose = () => {
      clearInterval(beatT);
      if (ws !== sock) return;
      sendNow = null;
      ws = null; const was = joined; joined = false;
      if (was) poll();   // back to the faster poll while down
      if (!document.hidden && navigator.onLine) retryT = setTimeout(open, Math.min(60e3, 2e3 * 2 ** retries++) + Math.random() * 1e3);
    };
    sock.onerror = () => sock.close();
  }
  function shut() {
    clearTimeout(retryT); clearInterval(beatT);
    const s = ws; ws = null; joined = false; sendNow = null;
    if (s) try { s.close(); } catch (e) {}
  }

  document.addEventListener('visibilitychange', () => {
    clearTimeout(hideT);
    if (document.hidden) { hideT = setTimeout(shut, HIDDEN_CLOSE); return; }
    check(); open(); poll();
  });
  addEventListener('online', () => { check(); retries = 0; open(); });
  addEventListener('offline', shut);
  check(); open(); poll();

  // the admin's own send shows straight away
  return { check, mark(a) { if (a && !seen.includes(a.id)) { seen.push(a.id); save(); show(a); } } };
}
