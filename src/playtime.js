/* Play time: how long each game has been played. Counted by the shell while a game is on screen (paused
   while the tab is hidden), kept per computer in localStorage, and sent to the player's account when signed
   in (action `played`: every 5 minutes of play and when the game closes, so the profile's totals follow
   them to every computer). Reports that fail wait in `pending` and go with the next one. No timers while
   no game is running. */
import { call, account } from './account.js';

const LS = 'ludo.playtime', REPORT = 5 * 60e3, CHUNK = 300;
const read = () => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch (e) { return {}; } };
let db = read();   // { games: { id: { s, n, last } }, pending: { id: { s, start } } }
db.games = db.games || {}; db.pending = db.pending || {};
const save = () => { try { localStorage.setItem(LS, JSON.stringify(db)); } catch (e) {} };

let cur = null, since = 0, timer = 0, sending = false, again = false;

function bank() {
  if (!cur || !since) return;
  const s = Math.floor((performance.now() - since) / 1000);
  if (s < 1) return;
  since += s * 1000;
  const g = db.games[cur] = db.games[cur] || { s: 0, n: 0, last: 0 };
  g.s += s; g.last = Date.now();
  if (account.signedIn) { const p = db.pending[cur] = db.pending[cur] || { s: 0, start: false }; p.s += s; }
  save();
}
async function flush(keepalive) {
  if (!account.signedIn || !navigator.onLine) return;
  if (sending) { again = true; return; }
  sending = true; again = false;
  try {
    for (const id of Object.keys(db.pending)) {
      const p = db.pending[id];
      while (p.s > 0 || p.start) {
        const s = Math.min(CHUNK, p.s);
        await call('played', { game: id, seconds: s, start: p.start }, true, { keepalive });
        p.s -= s; p.start = false; save();
      }
      delete db.pending[id]; save();
    }
  } catch (e) { again = false; /* offline or rate-limited: it goes with the next report */ }
  finally { sending = false; if (again) flush(keepalive); }
}
const tick = () => { bank(); flush(); };
const vis = () => { if (!cur) return; if (document.hidden) { bank(); since = 0; } else since = performance.now(); };
document.addEventListener('visibilitychange', vis);
addEventListener('pagehide', () => { if (cur) { bank(); flush(true); } });

export const playtime = {
  start(id) {
    if (cur) this.stop();
    cur = id; since = document.hidden ? 0 : performance.now();
    const g = db.games[id] = db.games[id] || { s: 0, n: 0, last: 0 };
    g.n++; g.last = Date.now();
    if (account.signedIn) { const p = db.pending[id] = db.pending[id] || { s: 0, start: false }; p.start = true; }
    save(); flush();
    timer = setInterval(tick, REPORT);
  },
  stop() {
    if (!cur) return;
    bank(); clearInterval(timer); cur = null; since = 0; flush();
  },
  // this computer's totals: [{ game, seconds, plays, last_played }]
  local() { bank(); return Object.entries(db.games).map(([game, g]) => ({ game, seconds: g.s, plays: g.n, last_played: g.last ? new Date(g.last).toISOString() : null })); },
  // seconds counted here that the account hasn't heard about yet
  unsent(id) { const p = db.pending[id]; return p ? p.s : 0; },
  flush,
};
