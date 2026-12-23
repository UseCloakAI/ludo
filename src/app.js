/* Ludo's start-up and wiring: what's drawn when, what each button does everywhere, and the way from power on to
   Home. The rest lives in core/ (state, input, focus, overlays, the running game), data/ (titles, people, installs)
   and shells/ (Console, Desktop and Mobile, drawn from the same data). */
import { moved as carried } from './migrate.js';   // first: a save carried in the link is written before anything reads storage
import { GAMES } from './games.js';
import { S, SECTIONS, onDraw, redraw, redrawNow, go, goBack, onRoute, routeKey, sectionOf, topLayer, openLayer, closeLayer, layer } from './core/state.js';
import { html, morph, $, $$ } from './core/dom.js';
import { prefs, save, calm } from './core/prefs.js';
import { on, run, adjusts, fields, split, onMenu, onField } from './core/actions.js';
import * as focus from './core/focus.js';
import { initInput, use, refresh as refreshShell } from './core/input.js';
import * as pad from './core/pad.js';
import { setArt, preload, lite as isLite } from './core/art.js';
import * as motion from './core/motion.js';
import * as ring from './core/ring.js';
import * as game from './core/game.js';
import { dialog, layersView, layerViews, lightbox, alertsView, place, toast, notify, openNote, dismissNote, backLayer, menuFor, stepBox, closeDialogs } from './core/overlays.js';
import { quickView, launchView } from './shells/quick.js';
import { startView } from './shells/start.js';
import { initGestures } from './core/touch.js';
import { titleMenu, download, getGame, setSignIn, afterBoot, autoUpdate, diskReady } from './data/installs.js';
import { shelf, SORTS, nameOf } from './data/titles.js';
import * as people from './data/people.js';
import { markSeen } from './data/activity.js';
import { consoleShell } from './shells/console.js';
import { desktopShell } from './shells/desktop.js';
import { mobileShell } from './shells/mobile.js';
import { initAudio, sfx, setMuted, setVolume, isMuted, soundLevel } from './sfx.js';
import * as disk from './disk.js';
import { createSync } from './sync.js';
import { account } from './account.js';
import { signInFlow, accountForm, formView } from './shells/forms.js';
import { pairFlow, pairIfNew, hidOpen, setPress } from './shells/pair.js';
import { oskView, oskType } from './shells/osk.js';
import { paletteView } from './shells/search.js';
import { dockLayer } from './shells/dock.js';
import { camView, snapView, stick } from './shells/social.js';
import { leaveNet, measure } from './data/options.js';
import { notices, clear as clearNotes } from './data/activity.js';
import { startNews, read } from './data/news.js';
import { playBoot, preloadBoot } from './boot.js';

const Q = new URLSearchParams(location.search), root = document.documentElement;
// First time on Ludo on this browser? (checked before anything writes Ludo's own keys)
const firstRun = !['ludo.seen', 'ludo.settings', 'ludo.inputTip'].some((k) => localStorage.getItem(k));

/* ---------- Drawing ---------- */
Object.assign(layerViews, { form: formView, osk: oskView, palette: paletteView, dock: dockLayer, cam: camView, snap: snapView, quick: () => '' });
const SHELLS = { console: consoleShell, desktop: desktopShell, mobile: mobileShell };
S.lib = { filter: 'all', sort: 'recent', view: 'grid', q: '', flip: false };
let artFrom = null;
function draw() {
  const d = root.dataset;
  if (d.shell !== S.shell) d.shell = S.shell;
  if (d.mod !== S.mod) d.mod = S.mod;
  if (S.compact) d.compact = ''; else delete d.compact;
  if (d.phase !== S.phase) d.phase = S.phase;
  // Console's Home: the cover with focus is the one on screen, however focus got there (another layout, the mouse)
  const k = S.shell === 'console' && S.route.name === 'home' && !topLayer() && focus.keyNow(); if (k && k.startsWith('t:')) S.sel = k.slice(2);
  const L = shelf(); if (S.sel !== 'store' && !L.some((t) => t.id === S.sel)) S.sel = L[0]?.id || 'store';
  const shell = SHELLS[S.shell], put = (id, v) => morph($(id), v, motion.hooks);
  motion.begin();
  put('#starting', startView());
  if (S.phase === 'home' || S.phase === 'game') {
    const a = document.activeElement, f = a && a.dataset && a.dataset.field, at = f && a.selectionStart;
    const [id, mode] = shell.art(); setArt(id, mode, artFrom); artFrom = null;
    if (S.phase === 'home') put('#app', shell.view());
    if (f && (document.activeElement !== a || a.closest('[data-ghost]'))) { const n = $(`[data-field="${CSS.escape(f)}"]`); if (n) { n.focus({ preventScroll: true }); try { n.setSelectionRange(at, at); } catch (e) {} } }
  }
  put('#over', layersView());
  put('#quickv', quickView());
  put('#alerts', html`${launchView()}${alertsView()}`);
  place(); people.camVideo(); stick(); scrolled();
  if (S.phase !== 'game' || topLayer()) focus.sync();
  if (S.want && !topLayer() && S.shell === 'desktop') { const n = $(`[data-field="${CSS.escape(S.want)}"]`); if (n) { S.want = null; n.focus({ preventScroll: true }); } }
  motion.end();                                        // everything's where it belongs: now what changed can move there
  sentinel();
}
onDraw(draw);

/* ---------- Pages remember their place ---------- */
const spots = {};
const pageEl = () => $('#app [data-scroll="y"][data-key^="p:"]') || $('#app [data-scroll="y"]:not([data-ghost], [data-ghost] *)');
const spot = (k = routeKey()) => S.shell + '|' + k;
// Where the page about to be drawn starts: a new one at its top, back where it was left. A tab on Desktop leaves it be.
let startAt = null, tabOn = null;
function scrolled() {
  if (startAt != null) { const n = pageEl(); if (n) n.scrollTop = startAt; startAt = null; }
  // the open tab stays in view: at once on a new page, gliding there when it's changed by hand
  const t = $('#app [data-tabs] .on'), box = t && t.parentElement;
  if (t && (t !== tabOn) && box.scrollWidth > box.clientWidth + 1 && !focus.keyMode()) box.scrollTo({ left: t.offsetLeft - (box.clientWidth - t.offsetWidth) / 2, behavior: box.contains(tabOn) && !calm() ? 'smooth' : 'instant' });
  tabOn = t;
}
onRoute((how, from) => {
  if (S.route.name === 'game' && how !== 'back') sfx.detailsIn();
  motion.route(how, from);
  const el = pageEl(); if (el) spots[spot(routeKey(from))] = el.scrollTop;
  startAt = how === 'back' ? spots[spot()] || 0 : how === 'replace' && S.shell !== 'mobile' && from.name === S.route.name ? null : 0;
  if (how === 'replace') focus.carry(routeKey(from)); else if (how === 'go') focus.forgetPage(S.route.name === 'home' ? '' : routeKey());
  const d = layer('dock'); if (d) closeLayer(d);
  if (S.route.name === 'messages' && S.route.arg) people.loadThread(S.route.arg);
  if (S.route.name === 'social' && S.route.arg === 'reports') people.loadReports();
  if (S.route.name === 'profile') people.loadProfile();
  if (S.route.name === 'settings') { if (['storage', 'about'].includes(S.route.arg)) measure(); if (S.route.arg !== 'network') leaveNet(); }
  if (S.route.name === 'search') { S.text.search = ''; people.search(''); }
  if (S.route.name === 'social' && S.route.arg === 'find') people.search(S.text.find || '');
});

/* ---------- Changing shell ----------
   One short cross-fade between two drawings of the same state. What's focused, open, scrolled to and half-typed is
   in S (or found again by key), so it's all still there on the other side. */
function anchor() {
  const el = pageEl(); if (!el) return null;
  const box = el.getBoundingClientRect(), n = $$('[data-f][data-key]', el).find((x) => { const r = x.getBoundingClientRect(); return r.height && r.top >= box.top - 4 && r.bottom <= box.bottom; });
  return n && el.scrollTop > 8 ? { key: n.dataset.key, y: (n.getBoundingClientRect().top - box.top) / box.height } : null;
}
let turning = '', turnN = 0;
function setShell(shell, compact, { typing } = {}) {
  if (turning === shell + compact) return;               // already on its way
  turning = shell + compact;
  const from = S.shell, a = S.phase === 'home' ? anchor() : null, el = pageEl(); if (el) spots[spot()] = el.scrollTop;
  const now = () => {
    turning = ''; S.shell = shell; S.compact = compact;
    // the same side panel, where that shell keeps it
    const pal = layer('palette'), k = layer('osk'); if (pal && shell !== 'desktop') { const q = S.text.search; closeLayer(pal); go('search'); S.text.search = q; people.search(q); } if (k && shell !== 'console') closeLayer(k);
    if (from === 'desktop' && shell !== 'desktop' && S.dock && S.dockTouched) { const d = openLayer({ kind: 'dock', view: S.dock }); S.layers.splice(S.layers.indexOf(d), 1); S.layers.unshift(d); }   // under anything already open
    else if (shell === 'desktop') { const d = layer('dock'); if (d) { S.dock = d.view; closeLayer(d); } }
    redrawNow();
    const n = pageEl();
    if (n) { const t = a && n.querySelector(`[data-key="${CSS.escape(a.key)}"]`); if (t) n.scrollTop += t.getBoundingClientRect().top - n.getBoundingClientRect().top - a.y * n.clientHeight; else if (spots[spot()]) n.scrollTop = spots[spot()]; }
    if (focus.keyMode()) focus.ensure();
    // the on-screen keyboard gives way to a real one, in the same field
    const f = k && shell !== 'console' && S.mod === 'key' && $(`[data-field="${CSS.escape(k.field)}"]`); if (f) { f.focus({ preventScroll: true }); try { f.setSelectionRange(k.at, k.at); } catch (e) {} }
  };
  // One cross-fade, with the open cover growing into the screen (or back). `turn` holds every other entrance still.
  if (S.phase === 'home' && from !== shell) {
    const n = ++turnN, done = () => n === turnN && root.classList.remove('turn'); root.classList.add('turn');
    if (!typing && document.startViewTransition && !calm()) { const t = document.startViewTransition(now); t.ready.catch(() => {}); t.finished.then(done, done); } else { now(); setTimeout(done, 60); }
  } else now();
  if (S.phase === 'home' && from !== shell) sfx.section();
}

/* ---------- Back, everywhere ---------- */
function back() {
  if (S.launching) { sfx.back(); return game.closeLaunch(); }
  if (topLayer()) return backLayer();
  const a = document.activeElement;
  if (a && a.matches('input, textarea') && S.mod !== 'pad') { a.blur(); return; }
  const leavingGame = S.route.name === 'game';
  if (goBack()) return leavingGame ? sfx.detailsOut() : sfx.back();
  const L = shelf();
  if (S.route.name === 'home' && L[0] && S.sel !== L[0].id) { sfx.back(); S.sel = L[0].id; focus.remember('t:' + S.sel); return redrawNow(); }
  if (S.route.name === 'home' && focus.keyMode() && !String(focus.keyNow()).startsWith('t:')) { sfx.back(); focus.set('t:' + S.sel); return; }
  sfx.bump(0);
}
// A phone's back button (or gesture) does the same: one spare history entry sits there while there's somewhere to go back to.
let spare = false;
function sentinel() {
  const deep = S.phase === 'home' && (S.stack.length > 0 || S.layers.length > 0);
  if (deep && !spare) { spare = true; try { history.pushState({ ludo: 1 }, ''); } catch (e) {} }
}
addEventListener('popstate', () => { spare = false; if (S.phase === 'game') { sentinel(); return game.openQuick(); } if (S.phase === 'home' && (S.stack.length || S.layers.length || S.launching)) { back(); redraw(); } });

/* ---------- One place for every press ---------- */
function key(name, ev) {
  if (S.phase === 'power') { if (['ok', 'menu', 'enter'].includes(name)) powerOn(); return; }
  if (S.phase === 'boot') { if (['ok', 'back', 'menu', 'enter'].includes(name)) skipBoot(); return; }
  if (S.phase === 'game' && !game.quickOpen()) { if (name === 'quick') game.openQuick(); return; }
  const rep = !!(ev && ev.repeat), l = topLayer(), cur = focus.current();
  if (name === 'focusPrev' || name === 'focusNext') return focus.cycle(name === 'focusPrev');
  if (l && l.key && l.key(name, ev)) return;
  if (S.launching) { if (name === 'back') back(); return; }
  switch (name) {
    case 'up': case 'down': case 'left': case 'right': {
      if (l?.kind === 'lightbox') return stepBox(name === 'left' || name === 'up' ? -1 : 1);
      if (l?.kind === 'dialog' && (name === 'up' || name === 'down')) { const n = $(`[data-layer="${l.id}"] .notes`); if (n && n.scrollHeight > n.clientHeight + 2) { n.scrollBy({ top: (name === 'down' ? 1 : -1) * n.clientHeight * .6, behavior: calm() ? 'auto' : 'smooth' }); return sfx.move(); } }
      if (cur && cur.dataset.adjust && (name === 'left' || name === 'right')) { const [n, a] = split(cur.dataset.adjust); return adjusts[n] && adjusts[n](a, name === 'right' ? 1 : -1, rep); }
      return focus.move(name, rep);
    }
    case 'ok': return press(cur, ev);
    case 'enter': { const f = ev.target && ev.target.dataset.field; if (f) { const [n, a] = split(f); fields[n]?.enter?.(a, ev.target.value, ev.target); } return; }
    case 'back': return back();
    case 'options': if (l && l.kind !== 'dock') return; if (!menuFor(cur)) sfx.bump(0); else sfx.open('select'); return;
    case 'alt': if (S.note?.open) return openNote(); if (!l) { sfx.open(); go('search'); } return;
    case 'search': if (!l) run('search:'); return;
    case 'prev': case 'next': {
      if (l) return tab(name === 'next' ? 1 : -1);
      const i = SECTIONS.indexOf(sectionOf()), j = i < 0 ? 0 : i + (name === 'next' ? 1 : -1);
      if (!SECTIONS[j]) return sfx.bump(name === 'next' ? 1 : -1);
      sfx.tab(name === 'next' ? 1 : -1); return go(SECTIONS[j]);
    }
    case 'pageup': case 'pagedown': return tab(name === 'pagedown' ? 1 : -1);
    case 'menu': case 'quick': return game.quickOpen() ? game.closeQuick() : game.openQuick();
  }
}
// LT / RT (and swipes on a phone): the next tab on this page
export function tab(d) {
  const l = topLayer(), box = l ? $(`[data-layer="${l.id}"] [data-tabs]`) : $('#app [data-tabs]'); if (!box) return false;
  const L = $$('[role=tab]', box), i = L.findIndex((n) => n.classList.contains('on')), n = L[i + d];
  if (!n) { sfx.bump(d); return false; }
  sfx.tab(d); focus.keyMode() && focus.set(n, { quiet: true }); run(n.dataset.act, n); return true;
}
// A tab picked by hand sounds like going that way along the row; the one that's already open is only a tap.
function turn(el) {
  const L = el ? $$('[role=tab]', el.parentElement) : [], to = L.indexOf(el), d = to - L.findIndex((n) => n.classList.contains('on'));
  if (to >= 0 && !d) sfx.tap(); else sfx.tab(to < 0 ? 1 : d);
}
// Whatever's pressed is heard: what it does makes its own sound (sfx.js), and anything that doesn't gets a tap.
function sounded(fn) { const n = sfx.calls; fn(); if (sfx.calls === n) sfx.tap(); }
const pressable = (el) => el && !el.disabled && !calm() && !el.matches('.ix, input, textarea');
function press(el, ev) {
  if (!el) return focus.ensure(true);
  sfx.from(el);
  if (el.matches('input, textarea')) { if (S.mod === 'pad') run('osk:' + el.dataset.field, el); else { el.focus(); sfx.tap(); } return; }
  motion.caused(el);
  if (pressable(el)) { const a = motion.pressIn(el); setTimeout(() => motion.pressOut(el, a), 70); ring.press(); }
  if (el.dataset.act) sounded(() => run(el.dataset.act, el, ev));
}
function shortcut(k, ev) {
  if (layer('osk')) return oskType(ev);
  if (S.phase !== 'home') { if (S.phase === 'power' && k.length === 1) powerOn(); return false; }
  const l = topLayer();
  if ((k === 'n' || k === 'N') && S.note?.open) return openNote();
  if (k === 'f' || k === 'F') { run('full:'); return true; }
  if (k === 'm' || k === 'M') { run('mute:'); toast(isMuted() ? 'Sound off' : 'Sound on'); return true; }
  if (l) return false;
  if (k === '/') { run('search:'); return true; }
  if (k === ',') { run('go:settings'); return true; }
  if (k === '?') { run('keys:'); return true; }
  if (k === 'c' || k === 'C') { run('dock:people'); return true; }
  if (k === '[' || k === ']') { key(k === ']' ? 'next' : 'prev'); return true; }
  if (/^[1-4]$/.test(k)) { run('go:' + SECTIONS[+k - 1]); return true; }
  if (k === 'PageDown' || k === 'PageUp') { tab(k === 'PageDown' ? 1 : -1); return true; }
  return false;
}
/* Automatic performance: 14 frames are timed after a move (never while nothing's happening). Four slow moves in a
   row and Ludo goes Lite until it's next started. */
let slow = 0, timing = false;
function pace() {
  if (timing || prefs.perf === 'full' || isLite()) return;
  timing = true; const T = []; let l = 0;
  requestAnimationFrame(function f(t) { if (l) T.push(t - l); l = t; if (T.length < 14) return requestAnimationFrame(f); timing = false; slow = T.sort((a, b) => a - b)[7] > 26 ? slow + 1 : 0; if (slow > 3) { autoLite.on = true; applyPrefs(); } });
}
let edgeFeedback;
focus.setHooks({
  moved(el, dir, rep) {
    edgeFeedback?.cancel();
    pace();
    sfx.from(el); if (focus.keyMode()) sfx.move(dir);
    if (el.dataset.peek && S.shell === 'console') return split(el.dataset.peek)[1] !== S.route.arg && run(el.dataset.peek);
    const s = el.dataset.sel; if (s && s !== S.sel && (S.shell === 'console' || S.route.name === 'home')) { const r = (el.querySelector('.cv') || el).getBoundingClientRect(); artFrom = S.route.name === 'home' && !rep ? r : null; S.sel = s; redrawNow(); }
  },
  edge(el, dir) {
    sfx.from(el); if (focus.keyMode()) sfx.bump(dir === 'right' ? 1 : dir === 'left' ? -1 : 0);
    if (calm() || edgeFeedback?.playState === 'running') return;
    const x = { left: -5, right: 5 }[dir] || 0, y = { up: -4, down: 4 }[dir] || 0;
    const k = [{ translate: '0 0' }, { translate: `${x}px ${y}px`, offset: .35 }, { translate: '0 0' }], o = { duration: 220, easing: 'ease-out' };
    edgeFeedback = el.animate(k, o); ring.shove(k, o);
  },
});

/* ---------- Mouse, touch and text ---------- */
let eat = -1e4, twice = null;
document.addEventListener('click', (e) => {
  if (performance.now() - eat < 700) { eat = -1e4; e.preventDefault(); return e.stopPropagation(); }
  if (S.phase === 'power') return powerOn();
  if (S.phase === 'boot') return skipBoot();
  const el = e.target.closest('[data-act]'), field = e.target.closest('input, textarea'); if (e.detail) sfx.from(null, e.clientX);
  if (field && !el?.matches('input, textarea')) { sfx.tap(); return; }
  if (!el || el.disabled) return;
  focus.follow(el); motion.caused(el, e);
  // a second click on a cover starts it (the first one already opened its page)
  if (twice && e.timeStamp - twice.t < 380 && Math.hypot(e.clientX - twice.x, e.clientY - twice.y) < 6) { const a = twice.act; twice = null; return run(a); }
  twice = el.dataset.dbl && e.pointerType === 'mouse' ? { act: el.dataset.dbl, t: e.timeStamp, x: e.clientX, y: e.clientY } : null;
  sounded(() => run(el.dataset.act, el, e));
});
// Art that can't load (offline, never downloaded) leaves its name, or a gap, never a broken picture
addEventListener('error', (e) => { const n = e.target; if (n.nodeName !== 'IMG') return; const l = n.closest('.logo'); if (l) l.setAttribute('data-word', n.alt); else n.setAttribute('data-bad', ''); }, true);
addEventListener('load', (e) => { const n = e.target; if (n.nodeName === 'IMG') { n.removeAttribute('data-bad'); n.closest('.logo')?.removeAttribute('data-word'); motion.loaded(n); } }, true);
document.addEventListener('focusin', (e) => { if (S.mod === 'key' || e.target.matches('[data-field]')) focus.follow(e.target); });
let held = null;
document.addEventListener('pointerdown', (e) => {
  if (e.button || S.phase !== 'home') return;
  const el = e.target.closest('[data-act]'); if (!pressable(el)) return;
  held = { el, a: motion.pressIn(el) };
  if (e.pointerType === 'mouse' && !el.matches('.scrim')) { sfx.from(null, e.clientX); sfx.press(); }   // a finger may only be scrolling
}, { passive: true });
for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, () => { if (held) { motion.pressOut(held.el, held.a); held = null; } }, { passive: true });
let hoverAt = 0;
document.addEventListener('pointerover', (e) => {
  if (e.pointerType !== 'mouse' || S.mod !== 'mouse') return;
  const tile = e.target.closest('.tile:not(.open)'), on = tile || e.target.closest('[data-f]:not(input, textarea, :disabled)');
  if (on && !on.contains(e.relatedTarget) && e.timeStamp - hoverAt > 60 && (e.movementX || e.movementY)) {   // not when the page scrolls under a still mouse
    hoverAt = e.timeStamp; sfx.from(null, e.clientX); sfx.hover(!!tile);
  }
  if (S.shell === 'console') { focus.follow(e.target); if (tile) redraw(); }
}, { passive: true });
addEventListener('contextmenu', (e) => {
  if (S.phase === 'game' || e.target.closest('input, textarea')) return;
  e.preventDefault(); if (S.mod === 'touch') return;
  sfx.from(null, e.clientX);
  if (menuFor(e.target, { x: e.clientX, y: e.clientY })) sfx.open('select');
});
document.addEventListener('input', (e) => {
  const f = e.target.dataset.field; if (!f) return;
  S.text[f] = e.target.value; const [n, a] = split(f); fields[n]?.input?.(a, e.target.value, e.target); redraw();
});
// A phone's keyboard covers the page on some browsers instead of shrinking it: Mobile follows what's left.
const vv = window.visualViewport;
vv?.addEventListener('resize', () => { const up = S.shell === 'mobile' && innerHeight - vv.height > 120 && vv.scale === 1; root.style.setProperty('--vh', up ? vv.height + 'px' : ''); if (up) scrollTo(0, 0); stick(true); });
initGestures({ tab, eat: (off) => { eat = off ? -1e4 : performance.now(); } });

/* ---------- Actions that belong to no one page ---------- */
on({
  soc: (v, el) => { turn(el); const o = { replace: S.route.name === 'social' || S.route.name === 'messages' }; if (!['social', 'messages'].includes(S.route.name)) o.replace = false; v === 'messages' ? go('messages', '', o) : go('social', v === 'activity' ? '' : v, o); },
  cat: (c, el) => { if (S.route.arg !== c) { if (S.shell !== 'console') { if (S.shell === 'mobile') sfx.select(); else turn(el); } go('settings', c, { replace: S.shell !== 'mobile' }); } else if (S.shell === 'console') focus.move('right'); },
  kind: (k, el) => { turn(el); go('store', k === 'all' ? '' : k, { replace: true }); },
  peopletab: (v, el) => { turn(el); S.people = v; redrawNow(); },
  signin: () => { sfx.select(); const d = layer('dock'); if (d) closeLayer(d); signIn(); }, form: (id) => { sfx.select(); accountForm(id); }, pair: () => { sfx.select(); pairFlow(); },
  shot: (s) => { const [id, i] = s.split('/'), t = GAMES.find((g) => g.id === id); sfx.open(); lightbox(t.cards, i, nameOf(id)); },
  notesof: (s) => { const [id, v] = s.split('/'), h = (disk.remote(id) || disk.installed(id))?.history?.find((x) => x.version === v); sfx.select(); h?.notes ? dialog({ title: `${nameOf(id)} ${v}`, text: h.title, list: h.notes }) : go('game', id); },
  recheck: async () => { sfx.select(); await Promise.all(GAMES.map((g) => disk.check(g.id))); redraw(); },
  reopen: (id) => { const n = notices().find((x) => x.id === id); if (!n) return; sfx.select(); if (n.act === 'read:') read(n); else if (n.act) { const d = layer('dock'); if (d) closeLayer(d); run(n.act); } else dialog({ title: n.title, text: n.text }); },
  clearnotes: () => { sfx.remove(); clearNotes(); },
  quickgo: (a) => { game.closeQuick(); setTimeout(() => run(a), 60); },
  keys: () => { sfx.open(); dialog({ title: 'Keyboard shortcuts', body: html`<dl class="keys">${[['1 to 4', 'Home, Library, Store, Social'], ['/ or Ctrl K', 'Search and commands'], ['Arrows, Enter', 'Move and open'], ['Esc', 'Back'], ['Menu or Shift F10', 'Options'], ['C', 'People and chat'], [',', 'Settings'], ['N', 'Open the notification'], ['[ and ]', 'Previous and next section'], ['F', 'Full screen'], ['M', 'Mute'], ['`', 'Quick menu, in a game too']].map(([k, d]) => html`<div><dt><kbd>${k}</kbd></dt><dd>${d}</dd></div>`)}</dl>`, buttons: [{ label: 'Done' }] }); },
  go: (r) => { const i = r.indexOf('/'); const to = SECTIONS.indexOf(r), at = SECTIONS.indexOf(sectionOf()); if (to >= 0 && to !== at) sfx.tab(at < 0 ? 1 : to - at); else if (!r.startsWith('game/')) sfx.select(); closeDialogs(); go(i < 0 ? r : r.slice(0, i), i < 0 ? '' : r.slice(i + 1)); },
  back: () => back(),
  mute: () => { if (!prefs.muted) sfx.toggle(false); prefs.muted = !prefs.muted; save(); applyPrefs(); if (!prefs.muted) sfx.toggle(true); },
  full: () => { sfx.toggle(!document.fullscreenElement); game.toggleFullscreen(); },
  quickshut: () => game.closeQuick(), quit: () => game.closeGame(),
  libfilter: (f, el) => { turn(el); S.lib.filter = f; redrawNow(); }, libview: (v) => { S.lib.view = v; sfx.select(); redrawNow(); },
  libsort: (s) => { S.lib.flip = S.lib.sort === s ? !S.lib.flip : false; S.lib.sort = s; redrawNow(); },
  me: () => { sfx.select(); account.signedIn ? go('profile') : signIn(); },
  dock: (v) => { if (v === 'notes' && S.note) dismissNote(true);
    if (v === 'back') sfx.back();
    else if (S.shell === 'desktop' && (S.dock === v || (v === 'people' && S.dock === 'chat'))) sfx.close('select', 1);
    else sfx.open('select', S.shell === 'mobile' ? 0 : 1);
    if (v === 'back') { const d = layer('dock'); if (d) d.view = 'people'; else S.dock = 'people'; return redrawNow(); }
    if (S.shell !== 'desktop') { const d = layer('dock'); if (d) { d.view = v; redrawNow(); } else openLayer({ kind: 'dock', view: v }); }
    else { S.dock = S.dock === v || (v === 'people' && S.dock === 'chat') ? null : v; S.dockTouched = !!S.dock; prefs.dock = S.dock === 'chat' ? 'people' : S.dock; save(); redrawNow(); }
    if (v === 'notes') setTimeout(markSeen, 1200);
  },
});
onMenu({ title: (id) => titleMenu(id), libsort: () => ({ title: 'Sort by', items: SORTS.map(([id, label]) => ({ label, on: S.lib.sort === id, run: () => { S.lib.sort = id; S.lib.flip = false; redrawNow(); } })) }) });
onField({ libq: { input: (_, v) => { S.lib.q = v; } } });
async function signIn() { await signInFlow('manage'); syncNow(); }
setSignIn(signIn);

/* ---------- Preferences ---------- */
const autoLite = { on: /CrOS/.test(navigator.userAgent) || (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4 };
export function applyPrefs() {
  setMuted(prefs.muted); setVolume(prefs.volume);
  root.classList.toggle('lite', prefs.perf === 'lite' || (prefs.perf !== 'full' && autoLite.on));
  root.classList.toggle('calm', !!prefs.reduceMotion); root.classList.toggle('noart', !prefs.ambient);
  tick(); refreshShell(); redraw();
}
function tick() { const t = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: !prefs.clock24 }); if (t !== S.clock) { S.clock = t; redraw(); } }
setInterval(tick, 5000);
addEventListener('ludo-prefs', applyPrefs);

/* ---------- Cloud saves (src/sync.js) ---------- */
const sync = createSync({
  dialog, notify: (o) => notify(o),
  busy: (id) => game.running() === id,                 // never swap a save under a running game
  applied: (id) => { if (id === 'ludo') { Object.assign(prefs, JSON.parse(localStorage.getItem('ludo.settings') || '{}')); applyPrefs(); } },
  installed: () => GAMES.filter((g) => disk.installed(g.id)).map((g) => g.id),
  offer: (ids) => { const g = ids.map((id) => GAMES.find((x) => x.id === id)); notify({ title: 'Your games are in your library', text: `${g.map((x) => x.title).join(', ')} ${g.length > 1 ? 'are' : 'is'} ready to download on this computer.`, icon: 'game', act: 'go:library', open: () => go('library'), action: 'to open your library' }); },
});
let syncedFor = null;
export function syncNow() {
  const u = account.signedIn && account.profile.id;
  if (!u || u === syncedFor || S.phase !== 'home') return;
  syncedFor = u; sync.syncAll();
}
account.onChange(() => { if (!account.signedIn) syncedFor = null; else syncNow(); people.wire(); redraw(); });

/* ---------- Power, intro, Home ---------- */
let boot = null, bootAt = 0, onHome = null;
async function powerOn() {
  if (S.phase !== 'power') return;
  initAudio(); sfx.power(); S.phase = 'setup'; redrawNow();
  await pairIfNew();                                   // a DualSense that isn't set up yet, then who's playing: only when there's something to ask
  if (account.needed) await signInFlow('setup');
  S.phase = 'boot'; redrawNow(); bootAt = performance.now(); $('#boot').classList.add('on');
  boot = playBoot($('#boot'), { calm: calm(), volume: soundLevel(), onEnd: () => endBoot(), calmSound: () => sfx.boot({ lite: isLite() }) });
}
function endBoot(skipped) {
  if (S.phase !== 'boot') return;
  if (skipped) { boot.skip(); sfx.bootStop(); }
  boot.done(); enterHome();
}
// skippable once it's been up long enough not to eat the press that powered on
const skipBoot = () => { if (performance.now() - bootAt > 450) endBoot(true); };
function enterHome() {
  $('#boot').classList.remove('on');
  S.phase = 'home'; redrawNow(); if (focus.keyMode()) focus.ensure();
  preload(GAMES.map((g) => g.id)); afterBoot(); people.wire();
  setTimeout(startNews, 1800);
  setTimeout(pad.dsOpen, 1200);                        // DualSense haptics over WebHID, if it's paired
  try { localStorage.setItem('ludo.seen', '1'); } catch (e) {}
  account.refresh();
  if (onHome) { const f = onHome; onHome = null; f(); }
  setTimeout(() => { sync.incoming(); syncNow(); }, carried.n ? 2400 : 600);
}
/* ---------- Wiring it up ---------- */
game.setHooks({
  get: (g) => getGame(g), beforePlay: (id) => sync.beforePlay(id), flush: () => sync.flush(),
  closed: () => { if (focus.keyMode()) focus.ensure(); setTimeout(() => autoUpdate(), 4000); people.loadProfile(); refreshShell(); },   // updates that waited for the game to close
  input: (n) => key(n), quick: (open) => { const l = layer('quick'); if (open && !l) openLayer({ kind: 'quick', back: () => game.closeQuick() }); else if (!open && l) closeLayer(l); },
});
initInput({
  cycle: focus.cycle,
  typeHere() {
    const field = focus.current();
    if (S.mod !== 'pad' || !field?.matches('[data-field]')) return false;
    // Pad focus leaves fields blurred. Restore native editing before the
    // browser delivers the first typed character.
    field.focus({ preventScroll: true });
    return document.activeElement === field;
  },
  key, shortcut, scroll: focus.scrollBy, eat: () => { eat = performance.now(); },
  shell: setShell, mod: () => { redrawNow(); if (focus.keyMode()) focus.ensure(); else focus.clearRing(); },
  setupHid: hidOpen,
  padOn: () => { if (S.phase === 'home') { sfx.pad(); toast('Controller connected'); } redraw(); },
  padOff: () => {
    if (pad.connected()) return redraw();
    if (S.phase === 'game') { if (S.mod === 'pad') game.padLost(); return; }
    if (S.phase === 'home') { sfx.padOff(); toast('Controller disconnected'); }
    if (S.mod === 'pad' && matchMedia('(pointer: coarse)').matches) use('touch');   // a phone goes back to being a phone; a desk waits for what's touched next
    redraw();
  },
});
setPress((n) => key(n, { pad: true }));
applyPrefs();
S.dock = 'dock' in prefs ? prefs.dock : innerWidth >= 1280 ? 'people' : null;
preloadBoot($('#boot'));

/* ?migrate=<game>#save=<data>: a game's own web page (or Ludo's retired github.io copy) moving its player to Ludo.
   The save travels in the fragment (never sent to a server); migrate.js writes it before anything else loads, and
   the game installs straight away. New to Ludo: the whole start-up first. Been here before: straight to Home. */
if (Q.has('migrate')) {
  const g = GAMES.find((x) => x.id === Q.get('migrate')), n = carried.err ? -1 : carried.n;
  history.replaceState(null, '', location.pathname + (firstRun ? '' : '?home'));
  if (g) onHome = async () => {
    await new Promise((r) => setTimeout(r, firstRun ? 1400 : 900));
    notify({ title: n > 0 ? 'Your save moved to Ludo' : n < 0 ? 'Your save couldn’t be moved' : 'Welcome to Ludo', icon: 'game',
      text: n < 0 ? 'Open the game’s page and try again.' : `${g.title} is installing now. It’ll be on your home screen, and it runs offline once it’s in.${account.signedIn ? '' : ' Sign in to keep your saves in sync on every computer.'}` });
    await diskReady;
    if (disk.supported && !disk.installed(g.id)) { await disk.check(g.id); download(g); }
  };
}
// ?home (a game's Quit when it was opened outside Ludo): straight to Home. Sound starts with the first press, as browsers require.
if (new URLSearchParams(location.search).has('home')) {
  history.replaceState(null, '', location.pathname);
  enterHome();
  const wake = () => { initAudio(); removeEventListener('keydown', wake, true); removeEventListener('pointerdown', wake, true); };
  addEventListener('keydown', wake, true); addEventListener('pointerdown', wake, true);
}
redrawNow();
