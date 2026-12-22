/* Games and apps as the interface needs them: the catalogue (games.js), what's on this device (disk.js), who owns
   what (licenses.js) and how long it's been played (playtime.js + the account's own totals), in one shape. */
import { GAMES, isApp } from '../games.js';
import * as disk from '../disk.js';
import * as lic from '../licenses.js';
import { playtime } from '../playtime.js';
import { account } from '../account.js';

export const byId = (id) => GAMES.find((g) => g.id === id) || null;
// "The Vela Keys (Alpha)" -> name "The Vela Keys", stage "Alpha"
const cut = (t) => { const m = /^(.*?)\s*\((alpha|beta)\)\s*$/i.exec(t); return m ? { name: m[1], stage: m[2][0].toUpperCase() + m[2].slice(1).toLowerCase() } : { name: t, stage: '' }; };
export const nameOf = (id) => id === 'ludo' ? 'Ludo' : cut(byId(id)?.title || id).name;

/* Play time: the account's totals (every computer) when signed in, plus what this one hasn't reported yet;
   otherwise this computer's own. The last answer is kept, so Home has the right order straight away, offline too. */
const LS = 'ludo.played';
let server = (() => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch (e) { return {}; } })();   // { uid, games: [...] }
export function setPlayed(games) {
  // base: this device's totals when the account's rows were read, so play since then counts as the account's
  const base = {}; for (const l of playtime.local()) base[l.game] = { s: l.seconds - playtime.unsent(l.game), n: l.plays };   // play not sent yet stays theirs
  server = { uid: account.profile?.id, games: games || [], base };
  try { localStorage.setItem(LS, JSON.stringify(server)); } catch (e) {}
}
export function played(id) {
  const l = playtime.local().find((x) => x.game === id), mine = account.signedIn && server.uid === account.profile.id, s = mine ? server.games.find((x) => x.game === id) : null;
  // the account's own rows are in and this title isn't one: only play on this device since they were read is theirs
  // (the device's older history may be someone else's)
  if (mine && !s) {
    const b = server.base?.[id] || { s: 0, n: 0 }, sec = Math.max(0, (l?.seconds || 0) - b.s), n = Math.max(0, (l?.plays || 0) - b.n);
    return sec || n ? { seconds: sec, plays: n, last: +new Date(l?.last_played || 0) || 0 } : { seconds: 0, plays: 0, last: 0 };
  }
  const at = Math.max(+new Date(l?.last_played || 0), +new Date(s?.last_played || 0));
  return { seconds: s ? s.seconds + playtime.unsent(id) : l?.seconds || 0, plays: Math.max(s?.plays || 0, l?.plays || 0), last: at || 0 };
}

export const ready = (g) => !disk.supported ? !lic.gated(g.id) : !!disk.installed(g.id);   // can start right now
export const mine = (g) => ready(g) || !!disk.job(g.id);
export function info(g) {
  const id = g.id, here = disk.installed(id), far = disk.remote(id), job = disk.job(id), { name, stage } = cut(g.title);
  const app = isApp(g), get = lic.gated(id) && !lic.owns(id), update = disk.hasUpdate(id);
  const pct = job ? (job.total ? Math.floor(job.done / job.total * 100) : 0) : null;
  return { g, id, name, stage, app, kind: app ? 'App' : 'Game', get, here, far, job, pct, update, ready: ready(g), ...played(id),
    version: (here || far)?.version || '', size: (here || far)?.size || 0, release: (update ? far : here || far)?.release || null,
    status: job ? (job.phase === 'finish' ? 'Installing' : job.retry ? 'Retrying' : here ? `Updating ${pct}%` : `Downloading ${pct}%`)
      : update ? 'Update ready' : ready(g) ? 'Installed' : get ? lic.price(id) : 'Not installed' };
}
// The one button that matters for a title right now.
export function primary(t) {
  if (t.get) return { act: 'get:' + t.id, label: lic.price(t.id) === 'Free' ? 'Get' : 'Get for ' + lic.price(t.id), icon: 'plus' };
  if (t.job) return { act: 'progress:' + t.id, label: t.job.phase === 'finish' ? 'Installing' : `${t.job.retry ? 'Retrying' : t.here ? 'Updating' : 'Downloading'} ${t.pct}%`, icon: 'down', pct: t.pct };
  if (t.ready) return { act: 'play:' + t.id, label: t.app ? 'Open' : t.last ? 'Continue' : 'Play', icon: 'play' };
  return { act: 'download:' + t.id, label: 'Download', icon: 'down' };
}
export const all = () => GAMES.map(info);
const recent = (a, b) => (b.last - a.last) || (b.ready - a.ready);
// Home: what you were playing first, then the rest of your library, then what you haven't tried.
export const shelf = () => { const L = all(); return [...L.filter((t) => t.ready || t.job).sort(recent), ...L.filter((t) => !t.ready && !t.job)]; };

export const FILTERS = [['all', 'All'], ['game', 'Games'], ['app', 'Apps'], ['installed', 'Installed'], ['update', 'Updates']];
export const SORTS = [['recent', 'Last played'], ['name', 'Name'], ['time', 'Time played'], ['size', 'Size']];
const by = { recent, name: (a, b) => a.name.replace(/^the /i, '').localeCompare(b.name.replace(/^the /i, '')), time: (a, b) => b.seconds - a.seconds, size: (a, b) => b.size - a.size };
export function library({ filter = 'all', sort = 'recent', q = '', flip = false } = {}) {
  const k = q.trim().toLowerCase();
  const L = all().filter((t) => (filter === 'all' || (filter === 'game' ? !t.app : filter === 'app' ? t.app : filter === 'installed' ? t.ready : t.update))
    && (!k || `${t.name} ${t.g.studio} ${t.g.genre}`.toLowerCase().includes(k))).sort(by[sort] || recent);
  return flip ? L.reverse() : L;
}

/* ---------- words ---------- */
export function ago(ms, long) {
  if (!ms) return long ? 'Never played' : 'Never';
  const s = (Date.now() - ms) / 1000, d = new Date(ms), day = new Date().setHours(0, 0, 0, 0);
  if (s < 60) return 'Just now';
  if (s < 3600) { const n = Math.floor(s / 60); return `${n} min ago`; }
  if (ms >= day) { const n = Math.floor(s / 3600); return `${n} ${n === 1 ? 'hour' : 'hours'} ago`; }
  if (ms >= day - 864e5) return 'Yesterday';
  if (ms >= day - 6 * 864e5) return d.toLocaleDateString(undefined, { weekday: 'long' });
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}
export const span = (s) => s < 60 ? (s ? 'Under a minute' : 'None yet') : s < 3600 ? `${Math.floor(s / 60)} min` : s < 36e3 ? `${Math.floor(s / 3600)} h ${Math.floor(s % 3600 / 60)} min` : `${Math.floor(s / 3600)} h`;
export const size = disk.fmtSize;
export const day = (d) => { const t = d && new Date(d + (/T/.test(d) ? '' : 'T12:00:00Z')); return t && !isNaN(t) ? t.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : ''; };
