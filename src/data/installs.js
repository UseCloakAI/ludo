/* Getting titles, keeping them up to date and saying what changed. The downloading itself is disk.js; this is
   everything around it: licenses, errors in words, automatic updates, the Beta channel, release notes. */
import { S, go, redraw } from '../core/state.js';
import { BETA_HOST, isBeta, betaSource } from '../channel.js';
import { GAMES } from '../games.js';
import * as disk from '../disk.js';
import * as lic from '../licenses.js';
import { account } from '../account.js';
import { prefs } from '../core/prefs.js';
import { sfx } from '../sfx.js';
import { on } from '../core/actions.js';
import { dialog, toast, notify, closeDialogs } from '../core/overlays.js';
import { byId, nameOf, day, size } from './titles.js';
import * as game from '../core/game.js';

let signIn = async () => {};
export const setSignIn = (f) => { signIn = f; };

export async function download(g, { auto, hush } = {}) { // auto: a background update, which fails quietly and tries again later. hush: something else just said it's coming
  const n = nameOf(g.id);
  if (!disk.online()) { sfx.error(); return toast('You’re offline. Connect to the internet to download.'); }
  if (lic.gated(g.id) && !lic.owns(g.id)) return getGame(g);
  const upd = !!disk.installed(g.id);
  if (!auto) { if (!hush) sfx.drop(); toast(`${upd ? 'Updating' : 'Downloading'} ${n}`); }
  redraw();
  try {
    await disk.install(g.id); game.forget(g.id);
    if (upd && disk.installed(g.id)?.release) announce(g.id);          // the update notice, with its release notes
    else { announce(g.id, { silent: true }); if (!auto) sfx.ready(); toast(`${n} is ${upd ? 'up to date' : 'ready to play'}`); }
  } catch (e) {
    if (e.message === 'cancelled') toast(`${upd ? 'Update' : 'Download'} cancelled`);
    else if (auto) console.warn(`Ludo: automatic update of ${g.id}`, e);
    else {                                               // say which file failed and why, never just hang or shrug
      sfx.error(); console.warn(e);
      const d = disk.describe(g.id, e);
      dialog({ title: d.title, text: d.text, buttons: [{ label: 'Try Again', run: () => download(g) }, { label: 'OK' }] });
    }
  }
  redraw();
}
// "Get": add the game's license to this account (free games), then download it. Licensed games are only
// delivered to accounts that have them (licenses.js), so a guest is asked to sign in first.
let getting = false;
export async function getGame(g) {
  const n = nameOf(g.id);
  if (getting) return;
  if (!account.signedIn) return dialog({ title: `Sign in to get ${n}`, text: 'Games you get are tied to your Ludo account, so they’re yours on any computer you sign in on.',
    buttons: [{ label: 'Sign In', run: async () => { await signIn(); if (account.signedIn) { await lic.load(); if (!lic.owns(g.id)) getGame(g); } } }, { label: 'Not Now' }] });
  if (!disk.online()) { sfx.error(); return toast('You’re offline. Connect to the internet to get games.'); }
  if (!disk.supported) { sfx.error(); return dialog({ title: 'This browser can’t install games', text: 'Open Ludo in Chrome or Edge to get and play games.' }); }
  getting = true;
  try { await lic.get(g.id); }
  catch (e) { sfx.error(); getting = false; return dialog({ title: `Couldn’t get ${n}`, text: e.message }); }
  getting = false;
  sfx.ready(); toast(`${n} is in your library`);
  await disk.check(g.id);
  if (!disk.installed(g.id)) download(g, { hush: true }); else redraw();
}
export async function remove(g) { game.forget(g.id); await disk.remove(g.id); sfx.remove(); toast(`${nameOf(g.id)} deleted`); redraw(); }
export async function updateLudo() {
  try { await disk.install('ludo'); }
  catch (e) {
    sfx.error(); if (e.message === 'cancelled') return toast('Update cancelled');
    console.warn(e); const d = disk.describe('ludo', e);
    return dialog({ title: d.title, text: d.text, buttons: [{ label: 'Try Again', run: updateLudo }, { label: 'OK' }] });
  }
  sfx.ready(); dialog({ title: 'Update installed', text: 'Restart Ludo to finish.', buttons: [{ label: 'Restart Now', run: restart }, { label: 'Later' }] });
}
export function restart() { sfx.powerOff(); const f = document.getElementById('fade'); f.style.background = '#0b0b0d'; f.classList.add('on'); setTimeout(() => location.reload(), 1400); }

/* ---------- what a title's menu offers ---------- */
export const titleMenu = (id) => {
  const g = byId(id); if (!g) return null;
  const here = disk.installed(id), get = lic.gated(id) && !lic.owns(id), job = disk.job(id), can = !disk.supported || here;
  return { title: nameOf(id), text: here ? `Version ${here.version}, ${size(here.size)} on this device` : g.genre, items: [
    can && !get && { label: g.kind === 'app' ? 'Open' : 'Play', icon: 'play', run: () => game.launch(g) },
    disk.hasUpdate(id) && !job && { label: `Update to ${disk.remote(id).version}`, icon: 'update', run: () => download(g) },
    get ? { label: 'Get', icon: 'plus', run: () => getGame(g) } : !can && !job && { label: 'Download', icon: 'down', run: () => download(g) },
    job && { label: here ? 'Cancel Update' : 'Cancel Download', icon: 'close', run: () => askCancel(id) },
    !(S.route.name === 'game' && S.route.arg === id) && { label: 'Details', icon: 'info', run: () => go('game', id) },
    (here || disk.remote(id))?.release && { label: 'Release Notes', icon: 'notes', run: () => releaseNotes(id) },
    here && { label: 'Check for Update', icon: 'update', run: () => checkOne(g) },
    here && { label: 'Delete', icon: 'trash', danger: true, run: () => askRemove(g) },
  ] };
};
async function checkOne(g) {
  const r = await disk.check(g.id); if (!r) sfx.error();
  toast(!r ? 'Couldn’t reach the update server' : disk.hasUpdate(g.id) ? `Version ${r.version} is available` : `${nameOf(g.id)} is up to date`);
}
export const askRemove = (g) => dialog({ title: `Delete ${nameOf(g.id)}?`, text: 'You can download it again from the Store. Your saves stay.', buttons: [{ label: 'Delete', danger: true, run: () => remove(g) }, { label: 'Cancel' }] });
export const askCancel = (id) => dialog({ title: disk.installed(id) ? 'Cancel the update?' : 'Cancel the download?', text: disk.installed(id) ? 'The version you have stays installed.' : 'Nothing will be kept.',
  buttons: [{ label: 'Keep Going' }, { label: disk.installed(id) ? 'Cancel Update' : 'Cancel Download', danger: true, run: () => disk.cancel(id) }] });
on({
  play: (id) => game.launch(byId(id)), get: (id) => { sfx.select(); getGame(byId(id)); }, download: (id) => { sfx.select(); download(byId(id)); },
  progress: (id) => { sfx.select(); askCancel(id); }, release: (s) => { const [id, v] = s.split('/'); sfx.select(); releaseNotes(id, v === 'new' ? disk.remote(id) : undefined); }, updateludo: () => { sfx.select(); updateLudo(); }, restart: () => restart(),
});

/* ---------- versions and release notes ----------
   Every install record carries its version and that release's notes (from releases.json, via ludo.json). The last
   version each was seen at is kept here; on a newer one, a notice says so and opens the release notes. */
const VKEY = 'ludo.versions';
const seenV = (() => { try { return JSON.parse(localStorage.getItem(VKEY)) || {}; } catch (e) { return {}; } })();
export function announce(id, { silent } = {}) {
  const m = disk.installed(id); if (!m || seenV[id] === m.version) return;
  seenV[id] = m.version; try { localStorage.setItem(VKEY, JSON.stringify(seenV)); } catch (e) {}
  if (silent || !m.release) return;
  const n = (m.release.notes || []).length;
  notify({ title: `${nameOf(id)} updated to ${m.version}`, icon: 'update', act: 'release:' + id,
    text: [m.release.title, n ? `${n} change${n > 1 ? 's' : ''} in this update` : ''].filter(Boolean).join('. '),
    action: 'to read the release notes', open: () => releaseNotes(id, m) });
}
export function updateReady(id) {
  if (!disk.hasUpdate(id) || disk.job(id)) return;
  const r = disk.remote(id), g = byId(id);
  notify({ title: id === 'ludo' ? 'System update ready' : `Update ready: ${nameOf(id)}`, icon: 'update', act: id === 'ludo' ? 'go:settings/system' : 'go:game/' + id,
    text: [`${nameOf(id)} ${r.version}`, r.release?.title].filter(Boolean).join('. '),
    action: id === 'ludo' ? 'to update now' : 'to see what’s new',
    open: () => {
      closeDialogs();
      if (id === 'ludo') return go('settings', 'system');
      dialog({ title: `Update ${nameOf(id)} to ${r.version}?`, text: [r.release?.title, `${size(r.size)} download at most`].filter(Boolean).join('. '),
        list: r.release?.notes, buttons: [{ label: 'Update', run: () => download(g) }, { label: 'Later' }] });
    } });
}
export function releaseNotes(id, m = disk.installed(id) || disk.remote(id)) {
  if (!m || !m.release) { sfx.error(); return toast('No release notes for this version'); }
  dialog({ title: `${nameOf(id)} ${m.version}`, text: [m.release.title, day(m.release.date)].filter(Boolean).join('. '), list: m.release.notes });
}

/* ---------- automatic updates ----------
   On by default (Settings › System). Ludo checks at start and every 30 minutes and installs what it finds in the
   background: titles that aren't open, and Ludo itself, which switches in on the next start, or now from the
   notice. Nothing downloads while a game is up, so play stays smooth; it waits for the player to come home. */
const EVERY = 30 * 60e3, ids = ['ludo', ...GAMES.map((g) => g.id)];
const autoOn = () => prefs.autoUpdate !== false, away = () => S.phase === 'game';
let busy = false, timer = 0, noted = null;
export async function autoUpdate({ check } = {}) {
  if (!busy && !autoOn() && disk.supported && disk.online() && !away()) for (const g of GAMES) if (disk.missingPack(g.id) && !disk.hasUpdate(g.id) && !disk.job(g.id)) await download(g, { auto: true });   // asked for in the game, so it comes even with updates off
  if (!autoOn() || busy || !disk.supported || !disk.online() || away()) return;
  busy = true;
  try {
    if (check) { await Promise.all(ids.map(disk.check)); redraw(); }
    for (const g of GAMES) {
      if (away() || !autoOn()) return;
      if ((disk.hasUpdate(g.id) || disk.missingPack(g.id)) && !disk.job(g.id) && game.running() !== g.id && !(lic.gated(g.id) && !lic.owns(g.id))) await download(g, { auto: true });
    }
    if (away() || !autoOn() || !disk.hasUpdate('ludo') || disk.job('ludo')) return;
    const v = disk.remote('ludo').version;
    try { await disk.install('ludo', { quiet: true }); }
    catch (e) { return console.warn('Ludo: automatic update', e); }      // tried again on the next check
    redraw();
    if (noted !== v) {
      noted = v;
      notify({ title: 'System update installed', icon: 'update', act: 'restart:', text: `Ludo ${v} starts next time you open Ludo`, action: 'to restart now', open: () => { closeDialogs(); restart(); } });
    }
  } finally { busy = false; }
}

GAMES.forEach((g) => disk.setBase(g.id, g.url, g.mirrors));
// Beta channel (channel.js): Ludo, its apps and games with a beta build come from their beta builds
export function applyChannel() {
  disk.setBeta('ludo', isBeta() ? BETA_HOST : null);
  GAMES.forEach((g) => { const b = betaSource(g); disk.setBeta(g.id, b?.url, b?.mirrors); });
  lic.gates();                                          // private beta builds (games.js `beta: { private: true }`)
}
applyChannel();
// licenses changed (signed in or out, got a game): owners' builds come with their file list, so look again
lic.onChange(async () => { for (const g of GAMES) if (lic.gated(g.id) && disk.online()) await disk.check(g.id); redraw(); });
export const diskReady = disk.init(GAMES.map((g) => g.id));
export let checked = false;                             // the first look for builds is done (loading states end)
disk.onChange(() => redraw());
addEventListener('online', redraw); addEventListener('offline', redraw);

// Once Home is up: make sure Ludo itself is on this computer (first visit), then look for updates.
export async function afterBoot() {
  await diskReady; redraw();
  if (!disk.supported || !disk.online()) { checked = true; return redraw(); }
  const fresh = !disk.installed('ludo');
  await disk.ensureShell();
  if (fresh && disk.installed('ludo')) toast('Ludo is installed on this computer and now works offline');
  // Updated since last time? One notice each for Ludo and every title. (Ludo's first install is the welcome, not an update.)
  announce('ludo', { silent: fresh });
  GAMES.forEach((g) => announce(g.id));
  await lic.load();
  await Promise.all(ids.map(disk.check));
  checked = true; redraw();
  setTimeout(() => { if (autoOn()) return autoUpdate(); updateReady('ludo'); GAMES.forEach((g) => updateReady(g.id)); }, fresh ? 2600 : 0);
  timer ||= setInterval(() => autoUpdate({ check: true }), EVERY);
}
