/* A title running. It lives inside Ludo in a full-screen frame, so the hand-off is one continuous fade and Ludo's
   quick menu can sit over it. The frame is only made when Play is pressed (a game takes no memory until it's
   launched) and shown once it has loaded; when it's same-origin, Play's press also counts as the game's own
   "press any key", so it starts straight into its opening.

   While a game has the screen its input is its own: Ludo stops reading controllers and keys, except what opens
   the quick menu (` or Home, a held Create / Share / View, or the mouse pushed against the left edge). */
import { S, redraw, redrawNow } from './state.js';
import { byId, nameOf } from '../data/titles.js';
import { GAMES, isApp } from '../games.js';
import * as disk from '../disk.js';
import * as lic from '../licenses.js';
import { playtime } from '../playtime.js';
import { account } from '../account.js';
import { sfx } from '../sfx.js';
import * as pad from './pad.js';
import { toast } from './overlays.js';
import { time, lands } from './motion.js';

let gframe = null, frameFor = null, hooks = {};
export const setHooks = (h) => { hooks = h; };       // { get(g), beforePlay(id), closed(id), update(id), input(name) }
export const running = () => (gframe ? frameFor : null);
export const frame = () => gframe;
pad.setFrame(frame);
const $ = (s) => document.querySelector(s);
export const quickOpen = () => document.body.classList.contains('quick');
export const inGame = () => S.phase === 'game' && !!gframe;

// Where a game runs from: its install on this computer (served by sw.js), or the web where installs aren't supported.
// A licensed game only plays for the account that has it, and only from an install (it has no public page).
const playUrl = (g) => lic.gated(g.id) && (!lic.owns(g.id) || !disk.supported) ? null : !disk.supported ? g.url : disk.installed(g.id) ? disk.localUrl(g.id) : null;

export function drop() { if (gframe) gframe.remove(); gframe = null; frameFor = null; setTimeout(pad.dsOpen, 800); }
export const forget = (id) => { if (frameFor === id && S.phase !== 'game') drop(); };

function preload(g, join) {
  let src = playUrl(g); if (src && join) src += '#join=' + join;   // a friend's server: the game goes straight there
  if (!src || (frameFor === g.id && gframe && gframe.dataset.src === src)) return;
  if (gframe) gframe.remove();
  pad.dsRelease();                                   // the game opens the DualSense itself
  gframe = Object.assign(document.createElement('iframe'), { src, title: nameOf(g.id), className: 'gameframe' });
  gframe.dataset.src = src;
  if (!g.fullscreen) gframe.classList.add('inset');   // apps and windowed games stay clear of the notch and home bar
  gframe.allow = 'autoplay; fullscreen; pointer-lock; gamepad; keyboard-map';
  document.body.append(gframe); frameFor = g.id;
  muzzle();
  gframe.addEventListener('load', () => {
    gframe.dataset.loaded = '1'; host(); muzzle();
    try { ['pointerdown', 'keydown'].forEach((t) => gframe.contentWindow.addEventListener(t, fsRetry, true)); } catch (e) {}
  });                                                // every load, so a frame that navigates stays muzzled
}
// A game asking for full screen gets Ludo's full screen instead, and only if its catalogue entry has
// `fullscreen: true`. If the game's own page went full screen, its frame would sit in the browser's top layer,
// above everything Ludo draws, and closing the game would drop Ludo out of it.
function host() {
  try {
    const w = gframe.contentWindow, id = frameFor;
    w.Element.prototype.requestFullscreen = function () { if (byId(id)?.fullscreen && (S.phase === 'game' || S.launching)) gameFullscreen(); return Promise.resolve(); };
  } catch (e) {}
}
/* Until the game is up (and while the quick menu is over it) its frame sees no controllers, and every key event in
   it is swallowed before its own listeners: otherwise a preloading game hears Play's press as "any key", starts
   its music and goes full screen over the menus. The game's controller code also types keys for a DualSense read
   over WebHID; those only count for the quick menu when Ludo can't see the pad itself (ChromeOS), not twice. */
const NOPADS = () => [], HOLD = ['keydown', 'keyup', 'keypress'];
const ludoPads = () => navigator.getGamepads && [...navigator.getGamepads()].some((p) => p && p.connected);
const NAMES = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'ok', ' ': 'ok', Escape: 'back', Backspace: 'back', '`': 'quick', Home: 'quick' };
const swallow = (e) => {
  e.stopImmediatePropagation(); e.preventDefault();
  if (quickOpen() && e.type === 'keydown' && !e.repeat && NAMES[e.key] && (e.isTrusted || !ludoPads())) hooks.input(NAMES[e.key]);
};
export function muzzle() {
  if (!gframe || (S.phase === 'game' && !quickOpen())) return;
  try {
    const w = gframe.contentWindow;
    if (w.navigator.getGamepads !== NOPADS) w.navigator.getGamepads = NOPADS;
    if (!w.__ludoHeld) { w.__ludoHeld = true; HOLD.forEach((t) => w.addEventListener(t, swallow, true)); }
  } catch (e) {}
}
function unmuzzle() {
  try {
    const w = gframe.contentWindow;
    delete w.navigator.getGamepads;
    HOLD.forEach((t) => w.removeEventListener(t, swallow, true)); w.__ludoHeld = false;
  } catch (e) {}
}

/* ---------- launching ---------- */
const fade = (on, color, fast = false) => { const f = $('#fade'); if (color) f.style.background = color; f.classList.toggle('fast', fast); f.classList.toggle('on', on); };
let timer = 0;
export function launch(g, { join } = {}) {
  if (S.launching || S.phase !== 'home') return;
  if (lic.gated(g.id) && !lic.owns(g.id)) return hooks.get(g);
  if (!playUrl(g)) { sfx.error(); return toast(`${nameOf(g.id)} isn’t installed. Download it from the Store.`); }
  // a newer cloud save comes down first (a few seconds at most), then the game loads and reads it
  let pulled = false;
  S.launching = g.id; document.body.classList.add('launching'); redrawNow(); sfx.launch();
  hooks.beforePlay(g.id).finally(() => { pulled = true; if (S.launching === g.id) preload(g, join); });
  if (g.fullscreen) gameFullscreen();                // Play is the gesture the browser needs
  const t0 = performance.now(); let started = false;
  // the launch screen stays up until the frame has loaded (at least 900 ms, at most 20 s)
  const ready = () => {
    if (S.launching !== g.id) return;
    if ((!pulled || (gframe && !gframe.dataset.loaded)) && performance.now() - t0 < 20000) { timer = setTimeout(ready, 100); return; }
    fade(true, g.fade || '#000');
    timer = setTimeout(() => {
      if (S.launching !== g.id || !gframe) return;
      S.phase = 'game'; S.launching = null; playtime.start(g.id);
      document.body.classList.add('ingame'); unmuzzle();
      try { const gate = gframe.contentDocument && gframe.contentDocument.getElementById('gate'); if (gate) { gate.click(); started = true; } } catch (e) {}
      gframe.classList.add('on'); gframe.dataset.started = '1'; gframe.focus();
      try { gframe.contentWindow.focus(); } catch (e) {}
      document.body.classList.remove('launching'); redraw();
      setTimeout(() => fade(false), 120);
      if (!started && !isApp(g)) toast(S.mod === 'touch' ? 'Tap to start' : 'Press any key to start');
    }, 700);
  };
  timer = setTimeout(ready, 900);
}
// backed out of the launch: drop the half-loaded game so it isn't sitting in memory
export function closeLaunch() {
  if (!S.launching) return;
  clearTimeout(timer); S.launching = null; document.body.classList.remove('launching'); fade(false);
  if (gframe && !gframe.dataset.started) drop();
  leaveGameFullscreen(); redrawNow();
}

/* ---------- full screen ----------
   Ludo runs in the window; F or Settings › Screen switches. Titles with `fullscreen: true` take it while they run
   and Ludo hands the window back when they close (unless the player had it on already). Browsers need a gesture:
   Play's key or click counts; a controller press doesn't, so the next click or key in the game tries again. Esc is
   locked to Ludo where the browser allows it, so it goes back instead of leaving full screen. */
export function goFullscreen() {
  const d = document.documentElement;
  if (document.fullscreenElement || !d.requestFullscreen) return Promise.resolve(false);
  const p = d.requestFullscreen({ navigationUI: 'hide' });
  return (p && p.then ? p : Promise.resolve()).then(() => { navigator.keyboard?.lock?.(['Escape']).catch(() => {}); return true; }).catch(() => false);
}
export const toggleFullscreen = () => document.fullscreenElement ? document.exitFullscreen().catch(() => {}) : goFullscreen();
let fsGame = null;                                   // { auto: Ludo went full screen for this game, retry: still waiting for a gesture }
function gameFullscreen() {
  if (document.fullscreenElement) { if (!fsGame) fsGame = { auto: false }; return; }
  if (!fsGame || !fsGame.retry) fsGame = { auto: true, retry: true };
  goFullscreen().then((ok) => { if (ok && fsGame) fsGame.retry = false; });
}
function leaveGameFullscreen() {
  const g = fsGame; fsGame = null;
  if (g && g.auto && document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
// the player left full screen themselves: don't pull them back in
addEventListener('fullscreenchange', () => { if (fsGame && !document.fullscreenElement && !fsGame.retry) fsGame = { auto: false }; setTimeout(redraw, 60); });
const fsRetry = () => { if (fsGame?.retry && S.phase === 'game') goFullscreen().then((ok) => { if (ok && fsGame) fsGame.retry = false; }); };

/* ---------- the quick menu ----------
   Over a running game (which pauses under it) or over Ludo. In the browser's top layer, so nothing covers it. */
const toGame = (m) => { try { gframe.contentWindow.postMessage({ ludo: m }, '*'); } catch (e) {} };
let closing = 0;
export function openQuick() {
  if (quickOpen() || S.launching || !(inGame() || S.phase === 'home')) return;
  clearTimeout(closing);
  document.body.classList.add('quick'); S.quick = { from: S.mod };
  pad.latchQuick(); pad.wake(); pad.pulse(true); sfx.open();
  if (inGame()) {
    toGame('pause'); muzzle();
    try { gframe.contentDocument.exitPointerLock(); } catch (e) {}
    gframe.blur(); window.focus();
    if (document.fullscreenElement === gframe) goFullscreen();
  }
  const el = $('#quick');
  try { if (el.showPopover && !el.matches(':popover-open')) el.showPopover(); } catch (e) {}
  hooks.quick(true); redrawNow();
}
function hide() {
  document.body.classList.remove('quick'); $('#quick').classList.add('out');
  closing = setTimeout(() => { S.quick = null; $('#quick').classList.remove('out'); try { $('#quick').hidePopover?.(); } catch (e) {} redraw(); }, 200);
}
// Back to the game only once the buttons are let go, so the press that closed the menu isn't the game's too.
function released(fn) {
  const t0 = performance.now();
  const check = () => { if (pad.anyDown() && performance.now() - t0 < 1500) return requestAnimationFrame(check); fn(); };
  check();
}
export function closeQuick() {
  if (!quickOpen()) return;
  pad.pulse(false); sfx.close(); hooks.quick(false);
  if (!inGame()) { hide(); return redrawNow(); }
  released(() => {
    if (!quickOpen()) return;
    hide(); unmuzzle(); toGame('resume');
    if (gframe) { gframe.focus(); try { gframe.contentWindow.focus(); } catch (e) {} }
  });
}
// Close the game and land where you left Ludo: from the quick menu, or the game's own Quit. It's the launch the other
// way round and quicker: black over the game while its frame goes, then its picture settles back into its cover.
export function closeGame() {
  if (S.phase !== 'game') return;
  const id = frameFor;
  hooks.flush();                                     // the game's save goes up now
  playtime.stop();
  if (quickOpen()) { pad.pulse(false); hooks.quick(false); hide(); }
  if (document.fullscreenElement === gframe) goFullscreen();
  leaveGameFullscreen(); sfx.close(); fade(true, '#000', true);
  setTimeout(() => {
    if (gframe) { gframe.remove(); gframe = null; frameFor = null; }
    document.body.classList.remove('ingame');
    if (document.pointerLockElement) document.exitPointerLock();
    S.phase = 'home'; window.focus();
    pad.wake({ seeded: true }); setTimeout(pad.dsOpen, 800);
    redrawNow(); hooks.closed(id);
    if (lands(id)) { S.landing = id; redrawNow(); }
    setTimeout(() => { fade(false, '', true); if (S.landing) setTimeout(() => { S.landing = null; redrawNow(); }, 90); }, 60);
  }, time('t2') + 40);
}
// The controller went away in the middle of a game that was using it: hold the game.
export function padLost() { if (inGame() && !quickOpen() && !pad.gameHasPad()) openQuick(); }

addEventListener('message', (e) => {
  if (!gframe || e.source !== gframe.contentWindow || !e.data) return;
  if (e.data.ludo === 'quick') openQuick();
  else if (e.data.ludo === 'quit') closeGame();
  // an online server runs a newer build than this install (which can happen within one version): fetch it now
  else if (e.data.ludo === 'update' && e.origin === location.origin) { const id = frameFor; closeGame(); setTimeout(() => hooks.update(id), 900); }
  // Ludo Live (src/live.js) asks for the player's session to open its socket. Same-origin frames only.
  else if (e.data.ludo === 'live-token' && e.origin === location.origin) {
    const reply = (token) => { try { gframe && gframe.contentWindow.postMessage({ ludo: 'live-token', id: e.data.id, token }, location.origin); } catch (x) {} };
    if (!account.signedIn) reply(null);
    else account.accessToken().then(reply, () => reply(null));
  }
});
export const noun = () => { const g = GAMES.find((x) => x.id === frameFor); return g && isApp(g) ? 'app' : 'game'; };
