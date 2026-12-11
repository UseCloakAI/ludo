import { moved as carried } from './migrate.js';   // first: a save carried in the link is written before anything reads storage
import { BETA_HOST, isBeta, betaSource } from './channel.js';
import { GAMES, APPS, GLYPHS, isApp } from './games.js';
import { initAudio, sfx, setMuted, isMuted, setVolume, soundLevel } from './sfx.js';
import * as disk from './disk.js';
import * as lic from './licenses.js';
import { createSettings, prefs, save as savePrefs } from './settings.js';
import { createSync } from './sync.js';
import { createShop, GEAR } from './shop.js';
import { createSocial } from './social.js';
import { createProfile } from './profile.js';
import { playtime } from './playtime.js';
import { createAccount, account } from './account.js';
import { startAnnouncements } from './announce.js';
import { haptics } from './haptics.js';
import * as ds from './dualsense.js';
import { createSetup, kindOf, padName } from './setup.js';
import { playBoot, preloadBoot } from './boot.js';
import { initPointerScroll, reset as resetScroll, isFree } from './pscroll.js';

const $ = (s) => document.querySelector(s);
const screens = { power: $('#power'), setup: $('#setup'), boot: $('#boot'), home: $('#home') };
preloadBoot(screens.boot);   // the intro video downloads while the power screen is up
const row = $('#row'), hero = $('#hero'), tabs = [...document.querySelectorAll('.tab')];
let actions = [];
const gear = $('#gear'), search = $('#search'), socialBtn = $('#socialBtn'), avatar = $('#avatar'), top = [...tabs, search, socialBtn, gear, avatar];   // the top bar: Games, Apps, then Search, Social, Settings and your account
const acct = createAccount({ el: $('#account'), sfx, toast: (m) => toast(m), announced: (a) => news && news.mark(a), via: () => via, padKind: () => inputKind() });

// First time on Ludo on this browser? (checked before anything writes Ludo's own keys)
const firstRun = !['ludo.seen', 'ludo.settings', 'ludo.inputTip'].some((k) => localStorage.getItem(k));
let onHome = null;   // run once the home screen is up (a migration's welcome)
const state = { screen: 'power', tab: 'games', zone: 'row', sel: 0, act: 0, card: 0, tabFocus: 0, launching: false };

/* ---------- Frame loops ----------
   Every per-frame job in the shell runs through loop(). While a game has the screen (no quick menu over it)
   they all park: no rAF callbacks at all, so the game gets the whole CPU. wake() restarts them. A loop can
   also take its own condition (the controller loop only runs while a pad is connected). */
const parked = () => state.screen === 'game' && !quick.open;   // short-circuits until a game is up, so quick is defined by then
const loops = new Set();
function loop(fn, when = () => true) {
  let on = false;
  const run = (t) => {
    if (parked() || !when()) { on = false; return; }
    fn(t); requestAnimationFrame(run);
  };
  const start = () => { if (!on && !parked() && when()) { on = true; requestAnimationFrame(run); } };
  loops.add(start); start();
  return start;
}
const wake = () => loops.forEach((s) => s());

/* ---------- Ambient background ----------
   Two layers so it stays light on low-power machines (Chromebooks) without looking any different:
   - soft: base gradient, glowing orbs and vignette. Pure gradients, so it's drawn at 1/4 resolution and
     scaled up by the compositor: identical to the eye, 1/16 of the pixels to fill.
   - fine: the light ribbons and dust, which need sharp edges, at screen resolution (lowered a step at a
     time only if frames start running long).
   The drift is slow, so it's redrawn at 30 fps; the interface itself animates at the full frame rate.
   Nothing is drawn while it can't be seen (a game, Settings or the Store in front, or the tab hidden). */
const cv = $('#ambient'), g = cv.getContext('2d', { alpha: false });
const cf = $('#ambientFx'), gf = cf.getContext('2d');
const SOFT = 4;                                   // soft layer: 1 canvas pixel per 4 CSS pixels
let W, H, DPR, FW, FH, hueA = 220, hueB = 260, tA = 220, tB = 260;
const quality = { dpr: Math.min(devicePixelRatio || 1, 2), slow: 0 };
// Lite: low-end machines (ChromeOS, <= 4 cores or <= 4 GB) get solid panels instead of backdrop-filter blur,
// which re-blurs whatever's under it (a running game, under the quick menu) every frame. The governor below
// also switches it on if frames still run long at 1x.
// Lite mode: picked automatically (Chromebooks, low-end machines, the frame governor) unless
// Settings > Accessibility > Performance Mode pins it to Lite or Full Effects.
const autoLite = { on: /CrOS/.test(navigator.userAgent) || (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4 };
function lite(on) { if (on) autoLite.on = true; const p = prefs.perf; document.documentElement.classList.toggle('lite', p === 'lite' || (p !== 'full' && autoLite.on)); }
lite();
const orbs = Array.from({ length: 5 }, (_, i) => ({ x: Math.random(), y: Math.random(), r: .35 + Math.random() * .35, s: .02 + Math.random() * .03, p: i * 1.7 }));
const dust = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), v: .004 + Math.random() * .01, a: Math.random() }));

function resize() {
  W = cv.width = Math.ceil(innerWidth / SOFT); H = cv.height = Math.ceil(innerHeight / SOFT);
  DPR = quality.dpr; FW = cf.width = Math.round(innerWidth * DPR); FH = cf.height = Math.round(innerHeight * DPR);
  lastDraw = 0;
}
addEventListener('resize', () => { resize(); if (state.screen === 'home') { placeRow(); paintFocus(); } });

const lerpHue = (a, b, k) => { let d = ((b - a + 540) % 360) - 180; return (a + d * k + 360) % 360; };
const hidden = () => document.hidden || !document.body.classList.contains('lit') || state.screen === 'game' || (state.screen === 'home' && typeof settings === 'object' && settings.isOpen);

let still = 0, lastDraw = 0, prevT = 0;
function frame(ms) {
  if (hidden() || ms - lastDraw < 31) return;    // 30 fps, and only when visible
  const dt = Math.min(.1, (ms - (prevT || ms)) / 1000); prevT = ms; lastDraw = ms;
  if (prefs.ambient) still = ms;                 // Settings > Accessibility: the background holds still
  const t = still / 1000;
  const k = 1 - Math.pow(.97, dt * 60);          // same hue glide as before, frame-rate independent
  hueA = lerpHue(hueA, tA, k); hueB = lerpHue(hueB, tB, k);

  // soft layer
  const base = g.createLinearGradient(0, 0, 0, H);
  base.addColorStop(0, `hsl(${hueA} 45% 13%)`); base.addColorStop(1, `hsl(${hueB} 40% 4%)`);
  g.globalCompositeOperation = 'source-over'; g.fillStyle = base; g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'lighter';
  orbs.forEach((o, i) => {
    const x = (o.x + Math.sin(t * o.s + o.p) * .18) * W, y = (o.y + Math.cos(t * o.s * .8 + o.p) * .14) * H;
    const r = o.r * Math.max(W, H), h = i % 2 ? hueA : hueB;
    const rg = g.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, `hsla(${h} 80% 55% / .16)`); rg.addColorStop(1, `hsla(${h} 80% 40% / 0)`);
    g.fillStyle = rg; g.fillRect(0, 0, W, H);
  });
  g.globalCompositeOperation = 'source-over';
  const vg = g.createRadialGradient(W / 2, H * .4, Math.min(W, H) * .2, W / 2, H / 2, Math.max(W, H) * .75);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.55)');
  g.fillStyle = vg; g.fillRect(0, 0, W, H);

  // fine layer: ribbons across the lower half, rising dust
  gf.clearRect(0, 0, FW, FH);
  gf.lineWidth = 1.2 * DPR;
  for (let r = 0; r < 4; r++) {
    gf.beginPath();
    for (let x = 0; x <= FW; x += 12 * DPR) {
      const u = x / FW;
      const y = FH * (.62 + r * .05) + Math.sin(u * 5 + t * .35 + r) * FH * .05 + Math.sin(u * 11 - t * .2 + r * 2) * FH * .015;
      x ? gf.lineTo(x, y) : gf.moveTo(x, y);
    }
    gf.strokeStyle = `hsla(${r % 2 ? hueA : hueB} 90% 75% / ${.1 - r * .018})`; gf.stroke();
  }
  for (const d of dust) {
    if (prefs.ambient) { d.y -= d.v * dt; if (d.y < -.02) { d.y = 1.02; d.x = Math.random(); } }
    const tw = .25 + .25 * Math.sin(t * 1.5 + d.a * 9);
    gf.fillStyle = `rgba(255,255,255,${tw * .5})`;
    gf.beginPath(); gf.arc(d.x * FW, d.y * FH, (1 + d.a) * DPR, 0, 7); gf.fill();
  }
}
resize();
loop(frame);

/* Frame-time governor: watches how long frames really take while the home screen is up. If they run long
   for a couple of seconds, the fine layer's resolution steps down (2x -> 1.5x -> 1x). Motion is never
   dropped or slowed: only pixels you can't tell apart go. */
(() => {
  let last = 0, n = 0, long = 0;
  const tick = (ms) => {
    const d = ms - last; last = ms;
    if (hidden() || state.screen !== 'home' || d > 250) return;   // ignore pauses and background tabs
    n++; if (d > 24) long++;
    if (n < 120) return;
    if (long > 40) { if (quality.dpr > 1) { quality.dpr = Math.max(1, quality.dpr - .5); resize(); } else lite(true); }
    n = 0; long = 0;
  };
  loop(tick);
})();

/* ---------- Rendering ---------- */
const LIBRARY = { id: 'library', title: 'Game Library', genre: 'All installed games', blurb: 'Everything on Ludo, in one place.', hue: [215, 230], glyph: 'library', tileDark: true };
GLYPHS.library = '<g fill="#fff">' + [0,1,2].flatMap(r => [0,1,2].map(c => `<rect x="${24 + c*19}" y="${24 + r*19}" width="14" height="14" rx="2"/>`)).join('') + '</g>';
const STORE = { id: 'store', title: 'Store', genre: 'Games for Ludo', blurb: 'Browse and download games. Everything you download runs from this computer, even offline.', hue: [205, 250], glyph: 'store' };
// Store: a shopping bag with a download chevron knocked out of it; 100 grid, one 5.5 stroke for handle and chevron (brand/store-icon.svg)
GLYPHS.store = '<path d="M24.64 41.6A4 4 0 0 1 28.62 38L71.38 38A4 4 0 0 1 75.36 41.6L78.01 68.1A9 9 0 0 1 69.06 78L30.94 78A9 9 0 0 1 21.99 68.1ZM41.94 50.06A2.75 2.75 0 0 0 38.06 53.94L48.06 63.94A2.75 2.75 0 0 0 51.94 63.94L61.94 53.94A2.75 2.75 0 0 0 58.06 50.06L50 58.11Z" fill="#fff" fill-rule="evenodd"/><path d="M37 42V38A13 13 0 0 1 63 38V42" fill="none" stroke="#fff" stroke-width="5.5" stroke-linecap="round"/>';
// Games row, as on PS5: the Store first, then the games installed on Ludo, then the Library.
STORE.cards = GAMES.map((g) => ({ cap: g.title, img: g.image, game: g }));
LIBRARY.cards = [];
const onLudo = (g) => !disk.supported || disk.installed(g.id) || disk.job(g.id);
// Apps tab: built-in apps, then downloadable apps installed on Ludo (they launch like games).
const items = () => (state.tab === 'games' ? [STORE, ...GAMES.filter((g) => !isApp(g) && onLudo(g)), LIBRARY] : [...APPS, ...GAMES.filter((g) => isApp(g) && onLudo(g))]);
const list = items;

const bg = (it) => it.tileDark ? 'background:rgba(20,24,32,.85)' :
  `background:linear-gradient(145deg,hsl(${it.hue[0]} 70% 44%),hsl(${it.hue[1]} 75% 18%))`;
const art = (it) => it.icon ? `<div class="art img"><img src="${it.icon}" alt=""></div>`
  : `<div class="art" style="${bg(it)}"><svg viewBox="0 0 100 100">${GLYPHS[it.glyph] || ''}</svg></div>`;
const esc = (x) => String(x).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Big right-side "key art": layered rings, a glow and the game's glyph at poster scale.
function keyart(it) {
  const [h1, h2] = it.hue;
  return `<svg viewBox="0 0 800 700" preserveAspectRatio="xMidYMid slice">
    <defs><radialGradient id="kg" cx="55%" cy="50%" r="55%"><stop offset="0" stop-color="hsl(${h1} 85% 60%)" stop-opacity=".75"/>
    <stop offset="1" stop-color="hsl(${h2} 80% 20%)" stop-opacity="0"/></radialGradient></defs>
    <circle cx="460" cy="360" r="330" fill="url(#kg)"/>
    ${[300, 240, 180].map((r, i) => `<circle cx="460" cy="360" r="${r}" fill="none" stroke="hsl(${h1} 90% 80%)" stroke-opacity="${.08 + i * .05}" stroke-width="${1 + i}"/>`).join('')}
    <g transform="translate(290 190) scale(3.4)" opacity=".95">${GLYPHS[it.glyph] || ''}</g></svg>`;
}

// Bottom row: per-game media cards (Store shows games, Library shows installed games, games show their screenshots).
const cardsFor = (it) => (it.id === 'library'
  ? GAMES.filter((g) => !disk.supported || disk.installed(g.id)).map((g) => ({ cap: g.title, img: g.image, game: g }))
  : it.cards) || [];

function renderRow() {
  row.innerHTML = items().map((it, i) =>
    `<div class="tile" data-i="${i}" data-id="${it.id}">${art(it)}<span class="name">${esc(it.title)}</span><span class="tprog"><i></i></span><span class="tbadge"></span></div>`).join('');
  tileState();
  row.querySelectorAll('.tile').forEach((el) => el.addEventListener('click', () => {
    const i = +el.dataset.i;
    if (i === state.sel && state.zone === 'row') return activate();
    state.zone = 'row'; select(i);
    if (document.body.classList.contains('phone')) {        // bring the picked item's details up if they're below the fold
      const r = hero.getBoundingClientRect(); if (r.bottom > innerHeight - 80) hero.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }));
}

// Download progress bar and update dot on game tiles.
function tileState() {
  row.querySelectorAll('.tile').forEach((t) => {
    const id = t.dataset.id, j = disk.job(id);
    t.classList.toggle('dl', !!j);
    if (j) t.querySelector('.tprog i').style.width = (j.total ? j.done / j.total * 100 : 0) + '%';
    t.classList.toggle('upd', disk.hasUpdate(id) || (id === 'social' && !!social && social.unread > 0));
  });
}

function renderCards(it) {
  const cards = $('#cards');
  cards.innerHTML = cardsFor(it).map((c, i) => {
    const h = it.hue[i % 2];
    if (c.img) return `<div class="card" data-i="${i}"><div class="bg" style="background:#111 url('${c.img}') center/cover"></div>
      ${c.play ? '<span class="pl"></span>' : ''}<span class="cap">${esc(c.cap)}</span></div>`;
    return `<div class="card" data-i="${i}"><div class="bg" style="background:linear-gradient(135deg,hsl(${h} 55% 30%),hsl(${it.hue[1 - i % 2]} 60% 12%))">
      <svg viewBox="0 0 100 100" style="opacity:${.35 + (i % 3) * .2}">${GLYPHS[it.glyph] || ''}</svg></div>
      ${c.play ? '<span class="pl"></span>' : ''}<span class="cap">${esc(c.cap)}</span></div>`;
  }).join('');
  cards.querySelectorAll('.card').forEach((el) => el.addEventListener('click', () => {
    state.zone = 'cards'; state.card = +el.dataset.i; activate();
  }));
  state.card = Math.max(0, Math.min(state.card, cards.children.length - 1));
  cards.style.transform = 'translateX(0)';
}

const vw = () => Math.min((innerWidth <= innerHeight ? 2.3 : 1) * innerWidth / 100, innerHeight * 1.7778 / 100); // matches CSS --u
function placeRow() {
  if (isFree(row)) return;                    // scrolled by wheel or finger: stays put until a key is pressed
  // Unselected tiles are --t (5.5vw) + gap (.62vw); selected tile sits at the row's left edge.
  row.style.transform = `translateX(${-state.sel * 6.12 * vw()}px)`;
}

let heroTimer;
function select(i, quiet) {
  const its = items();
  state.sel = Math.max(0, Math.min(its.length - 1, i));
  [...row.children].forEach((el, j) => {
    el.classList.toggle('sel', j === state.sel);
    el.classList.toggle('dim', j < state.sel - 1);
  });
  placeRow();
  const it = its[state.sel];
  const front = typeof shop === 'object' && shop.isOpen;   // the Store owns the art and colours while it's up
  if (!front) { tA = it.hue[0]; tB = it.hue[1]; }
  hero.classList.add('swap'); $('#keyart').classList.add('swap');
  clearTimeout(heroTimer);
  heroTimer = setTimeout(() => {
    $('#heroMeta').textContent = [it.studio, it.genre].filter(Boolean).join('  |  ');
    const ht = $('#heroTitle');
    if (it.wordmark) { ht.innerHTML = `<img class="wordmark" src="${it.wordmark}" alt="${esc(it.title)}">`; ht.classList.add('logo'); }
    else { ht.textContent = it.title; ht.classList.remove('logo'); }
    $('#heroBlurb').textContent = it.blurb;
    renderActions(it);
    if (!(typeof shop === 'object' && shop.isOpen)) setBackdrop(it);
    renderCards(it);
    hero.classList.remove('swap'); $('#keyart').classList.remove('swap');
    paintFocus();
  }, quiet ? 0 : 150);
  paintFocus();
}

// Hero buttons for the focused item: Play / Update / Downloading n% / Open, then •••
function actionsFor(it) {
  if (it.empty) return [];
  if (it.id === 'store' || it.id === 'library' || it.id === 'social') return [{ act: 'open', label: 'Open' }];
  if (!GAMES.includes(it)) return [{ act: 'open', label: 'Open' }, { act: 'more', label: '•••' }];   // built-in app
  const j = disk.job(it.id), pc = j && j.total ? Math.floor(j.done / j.total * 100) : 0;
  if (lic.gated(it.id) && !lic.owns(it.id)) return [{ act: 'get', label: 'Get' }, { act: 'more', label: '•••' }];
  if (j) return [{ act: 'progress', label: j.phase === 'finish' ? 'Installing…' : `${j.retry ? 'Retrying' : disk.installed(it.id) ? 'Updating' : 'Downloading'} ${pc}%`, prog: pc }, { act: 'more', label: '•••' }];
  const a = [{ act: 'play', label: isApp(it) ? 'Open' : 'Play' }];
  if (disk.hasUpdate(it.id)) a.push({ act: 'update', label: 'Update' });
  a.push({ act: 'more', label: '•••' });
  return a;
}
function renderActions(it) {
  const A = actionsFor(it), box = $('#actions');
  const same = actions.length === A.length && actions.every((b, i) => b.dataset.act === A[i].act);
  if (!same) {
    box.innerHTML = A.map((a, i) => `<button class="btn ${a.act === 'more' ? 'round' : 'primary'}" data-act="${a.act}" data-i="${i}"${a.act === 'more' ? ' aria-label="More"' : ''}></button>`).join('');
    actions = [...box.children];
    actions.forEach((b, i) => b.addEventListener('click', () => { state.zone = 'actions'; state.act = i; activate(); }));
    state.act = Math.min(state.act, actions.length - 1);
  }
  A.forEach((a, i) => { actions[i].textContent = a.label; actions[i].classList.toggle('prog', a.prog != null); actions[i].style.setProperty('--p', (a.prog || 0) + '%'); });
  if (!same) paintFocus();
}

/* ---------- Selector cursor ---------- */
const cursor = $('#cursor');
let curEl = null, moveDir = { x: 1, y: 0 }, moved = false;
const focusedEl = () =>
  acct.open || lb.open ? null
  : dlg.open ? dlg.el.querySelectorAll('.btn')[dlg.i]
  : page() ? page().focused()
  : state.zone === 'tabs' ? top[state.tabFocus]
  : state.zone === 'row' ? row.children[state.sel]
  : state.zone === 'actions' ? actions[state.act]
  : state.zone === 'cards' ? document.querySelectorAll('.card')[state.card]
  : null;

// Smooth-follow the focused element: exponential ease toward the target, frame-rate independent,
// no overshoot. Its velocity drives a gentle stretch/lean along the motion and a fade while travelling.
const P = { x: 0, y: 0, w: 0, h: 0 }, V = { x: 0, y: 0 };
let placed = false, ringDirty = true, settled = false, idleN = 0, ringSq = 0, last = performance.now();
/* Jump (PS5-style): on a real move the ring doesn't travel. It nudges a little toward the next item while it
   fades out as a gradient along the move (trailing side first), then appears on the new item, easing in the
   last little way from the side it came from while it fades back in (leading side first). Fast but smooth.
   The gradient is a mask, written only during the jump; lite mode fades the whole ring instead (no mask), and
   Reduce Motion drops the nudge. Small hops (and the first placement) just glide. */
let wipeNew = false, JP = null;
const J_OUT = 110, J_IN = 170;   // ms
const easeOut = (t) => 1 - (1 - t) ** 3;
function setWipe(m) { cursor.style.maskImage = cursor.style.webkitMaskImage = m; }
// The glow: a big soft radial light inside the ring's shape (clipped to it) that sweeps toward the new item
// as the ring fades out, and is gone before the ring lands. Transform and opacity only, and only during a jump.
const glowBox = document.createElement('b'); glowBox.className = 'cglow'; glowBox.innerHTML = '<b></b>'; cursor.append(glowBox);
const glow = glowBox.firstChild;
let lastRad = 0;
function jumpStart(T, u) {
  const dx = T.x + T.w / 2 - (P.x + P.w / 2), dy = T.y + T.h / 2 - (P.y + P.h / 2), x = Math.abs(dx) >= Math.abs(dy);
  if (Math.abs(x ? dx : dy) < 24) return null;
  const now = performance.now(), s = JP ? JP.s : 0;   // a new move mid-jump carries on fading from where it is: no pop
  const j = { from: { ...P }, x, dir: Math.sign(x ? dx : dy), s, rad0: JP ? JP.rad0 : lastRad, nudge: prefs.reduceMotion ? 0 : Math.max(5, .6 * u),
    lite: document.documentElement.classList.contains('lite'), t0: now - J_OUT * (1 - Math.sqrt(1 - Math.min(1, s / 200))) };
  j.glow = !j.lite && !prefs.reduceMotion;
  return j;
}
function glowFrame(t) {
  if (!JP.glow) return;
  const k = Math.min(1, t / (J_OUT + J_IN * .35));   // the out phase plus the very start of the in phase
  const e = k * (2 - k), d = -25 + 75 * e;           // centre slides from behind the middle to past the leading edge (% of the ring)
  glow.style.transform = `translate(${JP.x ? d * JP.dir : 0}%, ${JP.x ? 0 : d * JP.dir}%)`;
  glow.style.opacity = (k < 1 ? Math.sin(Math.PI * k) : 0).toFixed(3);
}
// One frame of the jump: sets P to where the ring sits, returns its nudge offset and how faded it is (0..200)
function jumpFrame(T) {
  const t = performance.now() - JP.t0;
  glowFrame(t);
  let off, s;
  if (t < J_OUT) { const e = t / J_OUT; Object.assign(P, JP.from); off = JP.nudge * e * (2 - e); s = 200 * e * (2 - e); }
  else { const e = Math.min(1, (t - J_OUT) / J_IN), q = easeOut(e); Object.assign(P, T); off = -JP.nudge * (1 - q); s = 200 * (1 - q); }
  JP.s = s;
  if (t >= J_OUT + J_IN) { JP = null; setWipe(''); glow.style.opacity = 0; return { ox: 0, oy: 0, op: 1 }; }
  if (!JP.lite) setWipe(`linear-gradient(${(JP.x ? 90 : 180) + (JP.dir < 0 ? 180 : 0)}deg, transparent ${s - 100}%, #000 ${s}%)`);
  // the ring keeps the old item's shape (size and corner radius) until it reappears on the new one
  return { ox: JP.x ? off * JP.dir : 0, oy: JP.x ? 0 : off * JP.dir, op: JP.lite ? 1 - s / 200 : 1, rad: t < J_OUT ? JP.rad0 : null };
}
function follow(now) {
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  // at rest, only glance at the target every 8th frame (focus changes wake it straight away)
  if (curEl && state.screen === 'home' && curEl.isConnected && (!settled || ringDirty || JP || wipeNew || ++idleN % 8 === 0)) {
    const pg = !dlg.open && page(), r = (pg && pg.targetRect && pg.targetRect()) || curEl.getBoundingClientRect(), u = vw();   // a dialog's buttons don't scroll with the page
    // ring proportions scale with the layout: an even gap, then the stroke; the ring's radius is the
    // item's radius plus that offset, so its corners stay concentric with the item's at any size
    const stroke = Math.max(2, .22 * u), gap = Math.max(2, .34 * u), o = gap + stroke;
    const T = { x: r.left - o, y: r.top - o, w: r.width + 2 * o, h: r.height + 2 * o };
    if (!placed) { Object.assign(P, T); placed = true; wipeNew = false; }
    if (wipeNew) { wipeNew = false; JP = jumpStart(T, u) || (JP && null); if (!JP) setWipe(''); }
    // Settled (on target, not moving, target still): nothing to write, so the ring costs nothing at rest.
    // The spin itself runs on the compositor.
    const off = Math.max(Math.abs(T.x - P.x), Math.abs(T.y - P.y), Math.abs(T.w - P.w), Math.abs(T.h - P.h));
    if (JP || off > .05 || Math.abs(V.x) + Math.abs(V.y) > 2 || ringDirty) {
      ringDirty = false;
      let J = null;
      if (JP) { J = jumpFrame(T); V.x = V.y = 0; }
      else {
        const k = 1 - Math.exp(-dt * 10);   // glide (small hops, lists sliding under the ring)
        const px = P.x, py = P.y;
        for (const key in P) P[key] += (T[key] - P[key]) * k;
        // px/s, lightly smoothed so the stretch eases in and out rather than snapping
        V.x += ((P.x - px) / Math.max(dt, 1e-3) - V.x) * .3;
        V.y += ((P.y - py) / Math.max(dt, 1e-3) - V.y) * .3;
        if (off <= .05 && Math.abs(V.x) + Math.abs(V.y) <= 2) { Object.assign(P, T); V.x = V.y = 0; }
      }
      settled = false;
      const ax = Math.min(1, Math.abs(V.x) / 2400), ay = Math.min(1, Math.abs(V.y) / 1800);
      const sx = 1 + ax * .16 - ay * .05, sy = 1 + ay * .14 - ax * .07;
      const rad = J && J.rad != null ? J.rad : (lastRad = (parseFloat(getComputedStyle(curEl).borderTopLeftRadius) || 0) + o);
      const ring = cursor.firstElementChild;
      if (ring.style.padding !== stroke + 'px') ring.style.padding = stroke + 'px';
      const sq = Math.max(256, 2 ** Math.ceil(Math.log2(Math.hypot(P.w, P.h) * 1.15)));   // covers the ring, plus its stretch
      if (sq !== ringSq) { ringSq = sq; ring.style.setProperty('--sq', sq + 'px'); }
      Object.assign(cursor.style, { width: P.w + 'px', height: P.h + 'px', borderRadius: rad + 'px',
        transform: `translate(${P.x + (J ? J.ox : 0)}px, ${P.y + (J ? J.oy : 0)}px)` });
      ring.style.transform = `scale(${sx}, ${sy}) skewX(${-Math.sign(V.x) * ax * 3}deg)`;
      ring.style.opacity = J ? J.op : 1 - Math.min(.6, Math.max(ax, ay) * .9);
    } else settled = true;
  }
}
loop(follow);

// In the game row the focused slot stays put while the row slides, so there's no travel to follow:
// give the ring one smooth lean toward the move and ease it back (no bounce).
function moveCursor(from, to) {
  const { x, y } = moveDir, d = x || y || 1;
  if (state.zone === 'row' && x && !page() && !dlg.open) {
    cursor.animate([
      { translate: '0 0', scale: '1 1', opacity: 1 },
      { translate: `${x * 6}px 0`, scale: '1.05 .975', opacity: .7, offset: .45 },
      { translate: '0 0', scale: '1 1', opacity: 1 },
    ], { duration: 380, easing: 'cubic-bezier(.45,.05,.3,1)', composite: 'add' });
  }
}

function paintFocus() {
  const home = !page() && !dlg.open;
  top.forEach((t, i) => {
    t.classList.toggle('active', t.dataset.tab === state.tab);
    t.classList.toggle('focus', home && state.zone === 'tabs' && i === state.tabFocus);
  });
  actions.forEach((b, i) => b.classList.toggle('focus', state.zone === 'actions' && i === state.act));
  const cards = [...document.querySelectorAll('.card')];
  cards.forEach((c, i) => c.classList.toggle('focus', state.zone === 'cards' && i === state.card));
  const shift = state.zone === 'cards' ? Math.max(0, state.card - 2) * 20.8 * vw() : 0;
  if (!isFree($('#cards'))) $('#cards').style.transform = `translateX(${-shift}px)`;

  const el = focusedEl();
  // pages and dialogs: the focused control gets the white PS5 fill too
  document.querySelectorAll('.page .focus, #dialog .focus').forEach((n) => n !== el && n.classList.remove('focus'));
  if (el && !home) el.classList.add('focus');
  cursor.classList.toggle('on', !!el);
  // pages re-render their DOM (progress, toggles): a new element in the same spot isn't a move
  if (el && el !== curEl && curEl && (curEl.isConnected || moved)) moveCursor(curEl, el);
  moved = false;
  if (el !== curEl) { ringDirty = true; if (el && curEl && placed) wipeNew = true; }
  curEl = el || curEl;
  if (!el) { curEl = null; placed = false; }
}

function switchTab(name) {
  if (name === state.tab) return;
  state.tab = name; state.sel = 0;
  renderRow(); select(0, true);
}

/* ---------- Actions ---------- */
let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 2200);
}

/* Full-bleed backdrop: the game's art, with its logo floating over the right side. Both slide in from the
   side the selector came from, the logo further and slower than the art, so they separate like layers. */
const backdrop = $('#backdrop');
let backdropFor = null;
const EASE = 'cubic-bezier(.22,.61,.36,1)';
function setBackdrop(it) {
  if (backdropFor === it.id) { $('#keyart').classList.remove('swap'); return; }
  const dir = moveDir.x || 1, prev = [...backdrop.children];
  backdropFor = it.id;
  // the outgoing layers drift away the other way and fade
  prev.forEach((el) => {
    const far = el.classList.contains('bd-logo') ? 10 : 3;
    el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${-dir * far}%)` }], { duration: 380, easing: 'ease-in', fill: 'forwards' })
      .onfinish = () => el.remove();
  });
  if (it.video || it.image) {
    $('#keyart').innerHTML = '';
    const art = document.createElement('div'); art.className = 'bd-art';
    art.innerHTML = it.video ? `<video src="${it.video}" poster="${it.poster || ''}" autoplay muted loop playsinline></video>` : `<img src="${it.image}" alt="">`;
    backdrop.append(art);
    art.animate([{ opacity: 0, transform: `translateX(${dir * 4}%) scale(1.03)` }, { opacity: 1, transform: 'none' }], { duration: 900, easing: EASE, fill: 'backwards' });
    if (it.logo) {
      // the game's title lockup: a small tracked "The" set above the wordmark, as on its own title screen
      const logo = document.createElement('div'); logo.className = 'bd-logo';
      logo.innerHTML = `${it.logoThe ? `<span class="bd-the">${esc(it.logoThe)}</span>` : ''}<img src="${it.logo}" alt="">`;
      backdrop.append(logo);
      logo.animate([{ opacity: 0, transform: `translateX(${dir * 18}%)` }, { opacity: 1, transform: 'none' }], { duration: 1250, delay: 90, easing: EASE, fill: 'backwards' });
    }
    backdrop.classList.add('on');
  } else {
    backdrop.classList.remove('on');
    $('#keyart').innerHTML = keyart(it);
  }
}

/* ---------- Launch ----------
   The game runs inside Ludo in a full-screen frame, so Ludo stays full screen and the hand-off is one
   continuous fade. The frame is only created when Play is pressed (a game takes no memory until it's
   launched) and is shown once it has loaded; when it's same-origin, Play's key press also counts as the game's own "press any key", so it starts straight into its opening. */
let gframe = null, frameFor = null;
// Where a game runs from: its install on this computer (served by sw.js), or the web where installs aren't supported.
// A licensed game only plays for the account that has it, and only from an install (it has no public page).
const playUrl = (it) => lic.gated(it.id) && (!lic.owns(it.id) || !disk.supported) ? null : !disk.supported ? it.url : disk.installed(it.id) ? disk.localUrl(it.id) : null;
function preload(it) {
  const src = it && playUrl(it);
  if (!src || (frameFor === it.id && gframe && gframe.dataset.src === src)) return;
  if (gframe) gframe.remove();
  if (dsCtl || dsBusy) dsRelease();   // the game opens the DualSense itself
  gframe = Object.assign(document.createElement('iframe'), { src, title: it.title, className: 'gameframe' });
  gframe.dataset.src = src;
  if (!it.fullscreen) gframe.classList.add('inset');   // apps and windowed games stay clear of the notch and home bar
  gframe.allow = 'autoplay; fullscreen; pointer-lock; gamepad; keyboard-map';
  document.body.append(gframe); frameFor = it.id;
  muzzle();
  gframe.addEventListener('load', () => {
    gframe.dataset.loaded = '1'; host(); muzzle();
    try { ['pointerdown', 'keydown'].forEach((t) => gframe.contentWindow.addEventListener(t, fsRetry, true)); } catch (e) {}
  });   // every load, so a frame that navigates stays muzzled
}
// A game asking for full screen gets Ludo's full screen instead, and only if its catalogue entry has
// `fullscreen: true`. If the game's own page went full screen, its frame would sit in the browser's top layer,
// above everything Ludo draws (the quick menu, toasts, fades), and closing the game would drop Ludo out of it.
const fullFor = (id) => !!GAMES.find((x) => x.id === id)?.fullscreen;
function host() {
  try {
    const w = gframe.contentWindow, id = frameFor;
    w.Element.prototype.requestFullscreen = function () { if (fullFor(id) && (state.screen === 'game' || state.launching)) gameFullscreen(); return Promise.resolve(); };
  } catch (e) {}
}
// The game reads the controller itself (standard gamepad API, or a DualSense over WebHID) and turns presses
// into key presses, so a preloaded frame would hear Ludo's A / Cross as "any key", start its intro and
// music, and go fullscreen over the home screen. Until Play the frame sees no controllers and every key
// event in it is swallowed before the game's own listeners. Re-applied on each load in case it navigated.
const NOPADS = () => [];
const HOLD = ['keydown', 'keyup', 'keypress'];
// While the quick menu is up, keys pressed in the frame are Ludo's. The game's controller code also types keys
// for a DualSense read over WebHID; those only count when Ludo can't see the pad itself (ChromeOS), not twice.
const ludoPads = () => navigator.getGamepads && [...navigator.getGamepads()].some((p) => p && p.connected);
const swallow = (e) => {
  e.stopImmediatePropagation(); e.preventDefault();
  if (quick.open && e.type === 'keydown' && !e.repeat && (e.isTrusted || !ludoPads())) input(e.key);
};
function muzzle() {
  if (!gframe || (state.screen === 'game' && !quick.open)) return;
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

let launchTimer;
function launch(it) {
  if (lic.gated(it.id) && !lic.owns(it.id)) return getGame(it);
  if (!playUrl(it)) { sfx.error(); return toast(`${it.title} isn't installed. Download it from the Store.`); }
  // a newer cloud save comes down first (a few seconds at most), then the game loads and reads it
  let pulled = false;
  sync.beforePlay(it.id).finally(() => { pulled = true; if (state.launching) preload(it); });
  state.launching = true; document.body.classList.add('launching');
  const fade = $('#fade'); fade.style.background = it.fade || '#000';
  $('#launchArt').innerHTML = art(it).replace('class="art', 'class="art launch-icon');
  $('#launch').classList.add('on'); sfx.launch();
  if (it.fullscreen) gameFullscreen();   // Play is the gesture the browser needs
  // Same-origin frame: Play's key press also activates the game's frame (for a few seconds), so once the
  // fade is black we press the game's own "any key" for the player and it opens straight into its intro.
  let started = false;
  const t0 = performance.now();
  // the launch screen stays up until the frame has loaded (at least 900 ms, at most 20 s)
  const ready = () => {
    if (!state.launching) return;
    if ((!pulled || (gframe && !gframe.dataset.loaded)) && performance.now() - t0 < 20000) { launchTimer = setTimeout(ready, 100); return; }
    fade.classList.add('on');
    launchTimer = setTimeout(() => {
      state.screen = 'game'; playtime.start(it.id);
      document.body.classList.add('ingame'); unmuzzle();
      try { const gate = gframe.contentDocument && gframe.contentDocument.getElementById('gate'); if (gate) { gate.click(); started = true; } } catch (e) {}
      gframe.classList.add('on'); gframe.dataset.started = '1'; gframe.focus();
      try { gframe.contentWindow.focus(); } catch (e) {}
      $('#launch').classList.remove('on'); state.launching = false; document.body.classList.remove('launching');
      setTimeout(() => fade.classList.remove('on'), 120);
      if (!started && !isApp(it)) toast('Press any key to start');
    }, 700);
  };
  launchTimer = setTimeout(ready, 900);
}
// backed out of the launch: drop the half-loaded game so it isn't sitting in memory
function closeLaunch() {
  clearTimeout(launchTimer); $('#launch').classList.remove('on'); state.launching = false; document.body.classList.remove('launching');
  if (gframe && !gframe.dataset.started) { gframe.remove(); gframe = null; frameFor = null; setTimeout(dsOpen, 800); }
  leaveGameFullscreen();
}

// Select: the focused item presses in and springs gently back, the ring tightens around it and brightens,
// Smooth ease, no bounce.
function pressFx() {
  const el = focusedEl(); if (!el) return;
  el.animate([{ scale: '1' }, { scale: '.94', offset: .3 }, { scale: '1' }], { duration: 380, easing: 'cubic-bezier(.3,.7,.2,1)' });
  cursor.firstElementChild.animate([{ scale: '1', filter: 'brightness(1)' }, { scale: '.955', filter: 'brightness(1.6)', offset: .3 }, { scale: '1', filter: 'brightness(1)' }],
    { duration: 420, easing: 'cubic-bezier(.3,.7,.2,1)', composite: 'add' });
}
// At the end of a row or section: a short lean against the edge, then back.
function nudge(x, y) {
  const el = focusedEl(); if (!el) return;
  const k = [{ translate: '0 0' }, { translate: `${x * 5}px ${y * 4}px`, offset: .35 }, { translate: '0 0' }], o = { duration: 300, easing: 'cubic-bezier(.3,.7,.2,1)' };
  el.animate(k, o); cursor.animate(k, { ...o, composite: 'add' });
}

function activate() {
  const it = items()[state.sel];
  pressFx();
  if (state.zone === 'row') {
    if (it.id === 'store') { sfx.select(); return shop.open('store'); }
    if (it.id === 'library') { sfx.select(); return shop.open('library'); }
    if (it.id === 'social') { sfx.open(); return social.open(); }
    if (it.empty) { sfx.bump(0); return nudge(0, 0); }
    sfx.select(); state.zone = 'actions'; state.act = 0; return paintFocus();
  }
  if (state.zone === 'tabs') {
    if (top[state.tabFocus] === gear) { sfx.open(); return settings.open(); }
    if (top[state.tabFocus] === search) { sfx.open(); return shop.open('search'); }
    if (top[state.tabFocus] === socialBtn) { sfx.open(); return social.open(); }
    if (top[state.tabFocus] === avatar) { sfx.open(); return openAccount(); }
    sfx.tab(); switchTab(tabs[state.tabFocus].dataset.tab); state.zone = 'row'; return paintFocus();
  }
  if (state.zone === 'cards') {
    const list = cardsFor(it), c = list[state.card];
    if (!c) return;
    sfx.select();
    if (c.game) return shop.open('store', c.game);
    if (c.img) return openLightbox(list, state.card, it.title);
    return dialog({ title: c.cap, text: it.blurb || '', buttons: [{ label: 'OK' }] });
  }
  const act = actions[state.act].dataset.act;
  if (act === 'open') {
    sfx.select();
    if (it.id === 'store') return shop.open('store');
    if (it.id === 'library') return shop.open('library');
    if (it.id === 'social') return social.open();
    if (it.url) return launch(it);
    return dialog({ title: it.title, text: it.blurb || '', buttons: [{ label: 'OK' }] });
  }
  if (act === 'play') return launch(it);
  if (act === 'get') { sfx.select(); return getGame(it); }
  if (act === 'update') { sfx.select(); return download(it); }
  if (act === 'progress') { sfx.select(); return dialog({ title: 'Cancel the download?', text: disk.installed(it.id) ? 'The version you have stays installed.' : 'Nothing will be kept.', buttons: [{ label: 'Cancel Download', run: () => disk.cancel(it.id) }, { label: 'Keep Going' }] }); }
  sfx.select();
  if (!GAMES.includes(it)) {
    return dialog({ anchor: actions[state.act], title: it.title, text: it.genre || '', buttons: [
      { label: `About ${it.title}`, run: () => dialog({ title: it.title, text: it.blurb || '', buttons: [{ label: 'OK' }] }) },
      { label: 'View Store', run: () => shop.open('store') },
    ] });
  }
  dialog({ anchor: actions[state.act], title: it.title, text: disk.installed(it.id) ? `Version ${disk.installed(it.id).version} · ${disk.fmtSize(disk.installed(it.id).size)} on this computer` : '', buttons: [
    ...((disk.installed(it.id) || disk.remote(it.id))?.release ? [{ label: 'Release Notes', run: () => releaseNotes(it.id) }] : []),
    { label: 'Check for Update', run: async () => { const r = await disk.check(it.id); toast(!r ? 'Couldn’t reach the update server' : disk.hasUpdate(it.id) ? `Version ${r.version} is available` : `${it.title} is up to date`); } },
    { label: 'View in Store', run: () => shop.open('store', it) },
    { label: 'Delete', run: () => dialog({ title: `Delete ${it.title}?`, text: 'You can download it again from the Store.', buttons: [{ label: 'Delete', run: () => remove(it) }, { label: 'Cancel' }] }) },
  ] });
}

top.forEach((t, i) => t.addEventListener('click', () => { if (page() || dlg.open) return; state.zone = 'tabs'; state.tabFocus = i; activate(); }));

/* ---------- Power + boot ---------- */
function show(name) {
  Object.entries(screens).forEach(([k, el]) => el.classList.toggle('on', k === name));
  state.screen = name; wake();
}

async function powerOn() {
  if (state.screen !== 'power') return;
  initAudio();
  screens.power.classList.remove('on'); state.screen = 'setup';
  await setup.run();                                  // controller setup first (skipped when one is connected)
  if (account.needed) { state.screen = 'account'; await acct.run('setup'); }   // then sign in, create an account, or play as a guest
  show('boot'); state.screen = 'booting';
  const isLite = document.documentElement.classList.contains('lite');
  bootAt = performance.now();
  boot = playBoot(screens.boot, { calm: prefs.reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches,
    volume: soundLevel(), onEnd: () => endBoot(), calmSound: () => sfx.boot({ lite: isLite }) });
}
// The intro is skippable (any select / back key, a click) once it's been up long enough not to eat the press
// that powered on.
let boot = null, bootAt = 0;
function endBoot(skipped) {
  if (state.screen !== 'booting') return;
  if (skipped) { boot.skip(); sfx.bootStop(); }
  boot.done(); enterHome();
}
const skipBoot = () => { if (performance.now() - bootAt > 450) endBoot(true); };
screens.boot.addEventListener('click', skipBoot);
function enterHome() {
  document.body.classList.add('lit'); show('home');
  renderRow(); select(0, true);
  afterBoot();
  if (!news) setTimeout(() => { news = news || startAnnouncements(showAnnouncement); }, 1800);   // admin announcements
  setTimeout(dsOpen, 1200);   // DualSense haptics over WebHID, if it's paired
  try { localStorage.setItem('ludo.seen', '1'); } catch (e) {}
  account.refresh();
  if (onHome) { const f = onHome; onHome = null; f(); }
  setTimeout(() => { sync.incoming(); syncNow(); }, carried.n ? 2400 : 600);   // cloud saves (and a moved save that needs a pick)
}
const setup = createSetup({ el: screens.setup, sfx, toast: (m) => toast(m) });
// signed in: the profile page; signed out: the account card (sign in or create)
async function openAccount() {
  if (account.signedIn && state.screen === 'home') { shop.close(); settings.close(); social.close(); profile.open(); paintFocus(); return; }
  moved = true; await acct.run('manage');
  moved = true; settings.render(); paintFocus();
  syncNow();
}
function paintAvatar() {
  const p = account.profile;
  avatar.classList.toggle('guest', !p);
  avatar.querySelector('b').textContent = account.initial();
  avatar.title = p ? `${p.display_name} (${p.username})` : 'Guest: sign in or create an account';
  avatar.setAttribute('aria-label', avatar.title);
}
account.onChange(paintAvatar); paintAvatar();
avatar.addEventListener('click', () => { if (!page() && !dlg.open && !acct.open) { sfx.open(); openAccount(); } });
screens.power.addEventListener('click', (e) => { if (!e.target.closest('#powerBtn')) powerOn(); });

/* ---------- Pages (Settings, Store), dialogs, installs ---------- */
const page = () => settings.isOpen ? settings : shop.isOpen ? shop : social && social.isOpen ? social : profile && profile.isOpen ? profile : null;
let social = null, profile = null;
const mv = {
  dir: (x, y) => { moveDir = { x, y }; moved = true; },
  bump: (x, y) => { sfx.bump(x || 0); nudge(x, y); return true; },
};
const ctxBase = {
  sfx, toast, dialog: (o) => dialog(o), lightbox: (items, i, title) => openLightbox(items, i, title), games: GAMES,
  paint: () => paintFocus(),
  closed: () => {
    moved = true; refresh();
    const it = items()[state.sel];                       // the home screen's art and colours come back
    if (it) { tA = it.hue[0]; tB = it.hue[1]; setBackdrop(it); }
  },
  vw: () => vw(),
  backdrop: (g) => {
    if (g) { tA = g.hue[0]; tB = g.hue[1]; setBackdrop(g); }
    else { backdropFor = null; backdrop.classList.remove('on'); [...backdrop.children].forEach((n) => n.remove()); }
  },
  refresh: () => refresh(),
  remove: (g) => remove(g), download: (g) => download(g), get: (g) => getGame(g),
  play: (g) => { shop.isOpen && shop.close(); launch(g); },
  openStore: (g) => { settings.close(); profile && profile.close(true); shop.open('store', g); },
  openSettings: (path) => { shop.close(); settings.open(path); paintFocus(); },
  openSocial: (view, chat) => { shop.close(); settings.close(); profile.close(true); social.open(view, chat); paintFocus(); },
  settingsCatalog: () => settings.catalog(),
  fullscreen: (v) => v ? goFullscreen() : document.fullscreenElement && document.exitFullscreen(),
  updateLudo: () => updateLudo(),
  autoUpdate: () => autoUpdate({ check: true }),
  applyChannel: () => applyChannel(),
  releaseNotes: (id, m) => releaseNotes(id, m),
  account: () => openAccount(),
  apply: () => applyPrefs(),
};
const settings = createSettings({ ...ctxBase, el: $('#settings') });
const shop = createShop({ ...ctxBase, el: $('#store') });
// Social: search players, chat, disappearing snaps (src/social.js). The unread count badges the top-bar icon and the Apps tile.
social = createSocial({ ...ctxBase, el: $('#social'), notify: (o) => notify({ icon: 'social', ...o }), via: () => via,
  badge: (n) => { socialBtn.classList.toggle('badge', n > 0); socialBtn.title = n ? `Social (${n} unread)` : 'Social'; row.querySelector('.tile[data-id="social"]')?.classList.toggle('upd', n > 0); } });
// Profile: stats, play time, friends and account options (src/profile.js). Its forms are the account card over it.
profile = createProfile({ ...ctxBase, el: $('#profile'),
  form: async (sub) => { moved = true; await acct.run('page', sub); moved = true; paintFocus(); },
  signIn: async () => { await acct.run('manage'); moved = true; if (profile.isOpen) profile.open(); paintFocus(); syncNow(); } });
// Cloud saves for signed-in players (src/sync.js)
const sync = createSync({
  dialog: (o) => dialog(o), notify: (o) => notify(o),
  busy: (id) => !!gframe && frameFor === id,                 // never swap a save under a running game
  applied: (id) => { if (id === 'ludo') { Object.assign(prefs, JSON.parse(localStorage.getItem('ludo.settings') || '{}')); applyPrefs(); settings.render(); } },
  installed: () => GAMES.filter((g) => disk.installed(g.id)).map((g) => g.id),
  offer: (ids) => {
    const gs = ids.map((id) => GAMES.find((g) => g.id === id));
    notify({ title: 'Your games are in your library', text: `${gs.map((g) => g.title).join(', ')} ${gs.length > 1 ? 'are' : 'is'} ready to download on this computer.`, icon: 'input', open: () => shop.open('store', gs[0]), action: 'to open the Store' });
  },
});
let syncedFor = null;
function syncNow() {
  const u = account.signedIn && account.profile.id;
  if (!u || u === syncedFor || !document.body.classList.contains('lit') || acct.open) return;
  syncedFor = u; sync.syncAll();
}
account.onChange(() => { if (!account.signedIn) syncedFor = null; else syncNow(); });
gear.addEventListener('click', () => { if (!page()) { sfx.open(); settings.open(); } });

// Dialog: a small card over everything with a title, a line of text and a row of buttons.
const dlg = { open: false, i: 0, el: $('#dialog'), buttons: [] };
let ptrT = 0; addEventListener('pointerdown', () => { ptrT = performance.now(); }, true);
/* With an anchor (the ••• button), the same choices open as a PS5 options stack instead: one under another,
   dropped from the button. Up / down move, A picks, B or a click anywhere off the stack closes it. */
function dialog({ title, text, list, buttons, anchor }) {
  dlg.i = 0; dlg.open = true; dlg.menu = !!anchor;
  dlg.el.classList.toggle('menu', dlg.menu);
  if (anchor) {
    buttons = buttons.filter((b) => b.label !== 'Close' && b.label !== 'Cancel');
    dlg.buttons = buttons;
    dlg.el.innerHTML = `<div class="dlg-menu" role="menu">${text ? `<small>${esc(text)}</small>` : ''}${buttons.map((b, i) => `<button class="btn pk" role="menuitem" data-i="${i}">${esc(b.label)}</button>`).join('')}</div>`;
    dlg.el.querySelectorAll('.btn').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); dlg.i = +b.dataset.i; pickDialog(); }));
    dlg.el.classList.toggle('ptr', performance.now() - ptrT < 800);   // opened by a click: no item lit until hovered or a key / pad press
    const m = dlg.el.firstElementChild, r = anchor.getBoundingClientRect(), g = .8 * vw();
    const left = Math.min(r.left, innerWidth - m.offsetWidth - 16), below = r.bottom + g + m.offsetHeight < innerHeight - 16;
    m.style.left = Math.max(16, left) + 'px';
    m.style.top = (below ? r.bottom + g : Math.max(16, r.top - g - m.offsetHeight)) + 'px';
    m.classList.toggle('up', !below);              // grows out of the button: down from under it, or up from above it
    m.style.transformOrigin = `${Math.max(0, Math.min(m.offsetWidth, r.left + r.width / 2 - Math.max(16, left)))}px ${below ? '0' : '100%'}`;
    dlg.el.classList.add('on'); requestAnimationFrame(() => m.classList.add('in')); moved = true; paintFocus();
    return;
  }
  dlg.buttons = buttons;
  dlg.el.innerHTML = `<div class="dlg-card"><h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}
    ${list && list.length ? `<ul class="dlg-notes">${list.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    <div class="dlg-btns">${buttons.map((b, i) => `<button class="btn ${i ? '' : 'primary'}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div></div>`;
  dlg.el.querySelectorAll('.btn').forEach((b) => b.addEventListener('click', () => { dlg.i = +b.dataset.i; pickDialog(); }));
  dlg.el.classList.add('on'); moved = true; paintFocus();
}
// mouse: a click anywhere off an options stack closes it
dlg.el.addEventListener('click', (e) => { if (dlg.open && dlg.menu && !e.target.closest('.dlg-menu')) { sfx.back(); closeDialog(); } });
function closeDialog() { dlg.el.querySelector('.dlg-menu')?.classList.remove('in'); dlg.open = false; dlg.el.classList.remove('on'); moved = true; paintFocus(); }
function pickDialog() { const b = dlg.buttons[dlg.i]; pressFx(); closeDialog(); b && b.run && b.run(); }
function dialogKey(k) {
  dlg.el.classList.remove('ptr');
  const n = dlg.buttons.length;
  if (dlg.menu) {
    if (k === 'ArrowDown' || k === 'ArrowUp') {
      const d = k === 'ArrowDown' ? 1 : -1, j = dlg.i + d;
      if (j < 0 || j >= n) { sfx.bump(0); nudge(0, d); return true; }
      dlg.i = j; mv.dir(0, d); sfx.move(d); paintFocus();
    } else if (k === 'ArrowLeft' || k === 'ArrowRight') { sfx.bump(k === 'ArrowRight' ? 1 : -1); nudge(k === 'ArrowRight' ? 1 : -1, 0); }
    else if (k === 'Enter' || k === ' ') { sfx.select(); pickDialog(); }
    else if (k === 'Escape' || k === 'Backspace') { sfx.back(); closeDialog(); }
    return true;
  }
  // release notes: up / down scroll the list, left / right still move between buttons
  const notes = dlg.el.querySelector('.dlg-notes');
  if (notes && (k === 'ArrowUp' || k === 'ArrowDown') && notes.scrollHeight > notes.clientHeight + 2) {
    const d = k === 'ArrowDown' ? 1 : -1, top = notes.scrollTop;
    notes.scrollBy({ top: d * notes.clientHeight * .6, behavior: prefs.reduceMotion ? 'auto' : 'smooth' });
    if (notes.scrollTop === top && (d < 0 ? top <= 0 : top + notes.clientHeight >= notes.scrollHeight - 2)) sfx.bump(0); else sfx.move(d);
    return true;
  }
  if (k === 'ArrowRight' || k === 'ArrowLeft' || k === 'ArrowDown' || k === 'ArrowUp') {
    const d = k === 'ArrowRight' || k === 'ArrowDown' ? 1 : -1, j = dlg.i + d;
    if (j < 0 || j >= n) { sfx.bump(d); nudge(d, 0); return true; }
    dlg.i = j; mv.dir(d, 0); sfx.move(d); paintFocus();
  } else if (k === 'Enter' || k === ' ') { sfx.select(); pickDialog(); }
  else if (k === 'Escape' || k === 'Backspace') { sfx.back(); closeDialog(); }
  return true;
}

// Media lightbox: full-screen screenshot viewer for Home and Store game cards.
const lb = { open: false, items: [], i: 0, title: '', el: $('#lightbox') };
function paintLightbox() {
  const c = lb.items[lb.i]; if (!c) return;
  const multi = lb.items.length > 1;
  lb.el.innerHTML = `<div class="lb-stage">
    ${multi ? `<button class="lb-nav lb-prev" data-d="-1" aria-label="Previous" ${lb.i === 0 ? 'disabled' : ''}><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>` : ''}
    <figure class="lb-frame"><img src="${c.img}" alt="${esc(c.cap || '')}"><figcaption><span><b>${esc(c.cap || '')}</b>${lb.title ? `<small>${esc(lb.title)}</small>` : ''}</span>${multi ? `<em>${lb.i + 1} / ${lb.items.length}</em>` : ''}</figcaption></figure>
    ${multi ? `<button class="lb-nav lb-next" data-d="1" aria-label="Next" ${lb.i === lb.items.length - 1 ? 'disabled' : ''}><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button>` : ''}
    <button class="lb-close" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
  </div>`;
  lb.el.querySelectorAll('.lb-nav').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); stepLightbox(+b.dataset.d); }));
  lb.el.querySelector('.lb-close').addEventListener('click', (e) => { e.stopPropagation(); sfx.back(); closeLightbox(); });
}
function openLightbox(items, i = 0, title = '') {
  const media = (items || []).filter((c) => c && c.img);
  if (!media.length) return;
  lb.items = media; lb.i = Math.max(0, Math.min(i, media.length - 1)); lb.title = title; lb.open = true;
  paintLightbox();
  lb.el.classList.add('on');
  paintFocus();
}
function stepLightbox(d) {
  const j = lb.i + d;
  if (j < 0 || j >= lb.items.length) { sfx.bump(d); return; }
  lb.i = j; sfx.move(d); paintLightbox();
}
function closeLightbox() {
  if (!lb.open) return;
  lb.open = false; lb.el.classList.remove('on'); moved = true; paintFocus();
}
lb.el.addEventListener('click', (e) => { if (lb.open && !e.target.closest('.lb-frame') && !e.target.closest('.lb-nav')) { sfx.back(); closeLightbox(); } });
function lightboxKey(k) {
  if (k === 'ArrowRight' || k === 'ArrowDown') stepLightbox(1);
  else if (k === 'ArrowLeft' || k === 'ArrowUp') stepLightbox(-1);
  else if (k === 'Escape' || k === 'Backspace' || k === 'Enter' || k === ' ') { sfx.back(); closeLightbox(); }
  return true;
}

async function download(g, { auto } = {}) {   // auto: a background update, which fails quietly and tries again later
  if (!disk.online()) { sfx.error(); return toast('You’re offline. Connect to the internet to download.'); }
  if (lic.gated(g.id) && !lic.owns(g.id)) return getGame(g);
  const upd = !!disk.installed(g.id);
  toast(`${upd ? 'Updating' : 'Downloading'} ${g.title}`);
  refresh();
  try {
    await disk.install(g.id); frameFor = null;
    if (upd && disk.installed(g.id)?.release) announce(g.id);          // the update notification, with its release notes
    else { announce(g.id, { silent: true }); sfx.notify(); toast(`${g.title} is ${upd ? 'up to date' : 'ready to play'}`); }
  }
  catch (e) {
    if (e.message === 'cancelled') toast(`${upd ? 'Update' : 'Download'} cancelled`);
    else if (auto) console.warn(`Ludo: automatic update of ${g.id}`, e);
    else {   // say which file failed and why, never just hang or shrug
      sfx.error(); console.warn(e);
      const d = disk.describe(g.id, e);
      dialog({ title: d.title, text: d.text, buttons: [{ label: 'Try Again', run: () => download(g) }, { label: 'OK' }] });
    }
  }
  refresh();
}
// "Get": add the game's license to this account (free games), then download it. Licensed games are only
// delivered to accounts that have them (src/licenses.js), so a guest is asked to sign in first.
let getting = false;
async function getGame(g) {
  if (getting) return;
  if (!account.signedIn) return dialog({ title: `Sign in to get ${g.title}`, text: 'Games you get are tied to your Ludo account, so they’re yours on any computer you sign in on.',
    buttons: [{ label: 'Sign In', run: async () => { await openAccount(); if (account.signedIn) { await lic.load(); if (!lic.owns(g.id)) getGame(g); } } }, { label: 'Not Now' }] });
  if (!disk.online()) { sfx.error(); return toast('You’re offline. Connect to the internet to get games.'); }
  if (!disk.supported) { sfx.error(); return dialog({ title: 'This browser can’t install games', text: 'Open Ludo in Chrome or Edge to get and play games.', buttons: [{ label: 'OK' }] }); }
  getting = true;
  try { await lic.get(g.id); }
  catch (e) { sfx.error(); getting = false; return dialog({ title: `Couldn’t get ${g.title}`, text: e.message, buttons: [{ label: 'OK' }] }); }
  getting = false;
  sfx.notify(); toast(`${g.title} is in your library`);
  await disk.check(g.id);
  if (!disk.installed(g.id)) download(g); else refresh();
}

async function remove(g) {
  if (gframe && frameFor === g.id) { gframe.remove(); gframe = null; frameFor = null; setTimeout(dsOpen, 800); }
  await disk.remove(g.id); toast(`${g.title} deleted`); refresh();
}
async function updateLudo() {
  try { await disk.install('ludo'); }
  catch (e) {
    sfx.error(); if (e.message === 'cancelled') return toast('Update cancelled');
    console.warn(e); const d = disk.describe('ludo', e);
    return dialog({ title: d.title, text: d.text, buttons: [{ label: 'Try Again', run: updateLudo }, { label: 'OK' }] });
  }
  dialog({ title: 'Update installed', text: 'Restart Ludo to finish.', buttons: [{ label: 'Restart Now', run: restart }, { label: 'Later' }] });
}
function restart() { sfx.powerOff(); const f = $('#fade'); f.style.background = '#050506'; f.classList.add('on'); setTimeout(() => location.reload(), 1400); }

// Something was installed, removed or progressed: refresh the row, tile bars, hero buttons and the gear badge.
let lastRow = '';
function refresh() {
  gear.classList.toggle('badge', disk.hasUpdate('ludo'));
  if (state.screen !== 'home') return;
  const ids = items().map((x) => x.id).join();
  if (ids !== lastRow) {
    const cur = items()[state.sel]?.id;
    lastRow = ids; renderRow();
    const j = Math.max(0, items().findIndex((x) => x.id === cur));
    select(j === -1 ? 0 : j, true);
  }
  tileState();
  const it = items()[state.sel]; if (it) renderActions(it);
}
disk.onChange(() => refresh());

function applyPrefs() {
  setMuted(prefs.muted); setVolume(prefs.volume);
  document.body.classList.toggle('calm', prefs.reduceMotion);
  document.body.classList.toggle('still', !prefs.ambient);
  lite();
  tick();
}
applyPrefs();

// After the boot animation: make sure Ludo itself is on this computer (first visit), then look for updates.
// With Automatic Updates on they install in the background (autoUpdate); off, looking only lights the Settings
// badge and the Update buttons.
async function afterBoot() {
  lastRow = items().map((x) => x.id).join();
  await diskReady;
  refresh();
  if (!disk.supported || !disk.online()) return;
  const fresh = !disk.installed('ludo');
  await disk.ensureShell();
  if (fresh && disk.installed('ludo')) toast('Ludo is installed on this computer and now works offline');
  // Updated since last time? One notification each for Ludo and every game, with the release notes a press away.
  // (Ludo's first install is the welcome, not an update.)
  announce('ludo', { silent: fresh });
  GAMES.forEach((g) => announce(g.id));
  await lic.load();                                  // which games need a license, and which this account has
  await Promise.all(['ludo', ...GAMES.map((g) => g.id)].map(disk.check));
  refresh();
  // Updates waiting: installed in the background, or with Automatic Updates off a notice for each, a press away
  // from installing (Ludo: Settings › System › Update Ludo)
  setTimeout(() => { if (autoOn()) return autoUpdate(); updateReady('ludo'); GAMES.forEach((g) => updateReady(g.id)); }, fresh ? 2600 : 0);
  autoTimer ||= setInterval(() => autoUpdate({ check: true }), AUTO_EVERY);
}
/* ---------- Automatic updates ----------
   On by default (Settings › System › Automatic Updates). Ludo checks at start and every 30 minutes and installs
   what it finds in the background: games and apps that aren't open (the tile shows Updating, then the release
   notes notice), and Ludo itself, which switches in on the next start, or now from the notice's Restart.
   Nothing downloads while a game or app is up, so play stays smooth; it waits for the player to come home. */
const AUTO_EVERY = 30 * 60e3;
const autoOn = () => prefs.autoUpdate !== false;
let autoBusy = false, autoTimer = 0, ludoNoted = null;
async function autoUpdate({ check } = {}) {
  if (!autoOn() || autoBusy || !disk.supported || !disk.online() || state.screen === 'game') return;
  autoBusy = true;
  try {
    if (check) { await Promise.all(['ludo', ...GAMES.map((g) => g.id)].map(disk.check)); refresh(); }
    for (const g of GAMES) {
      if (state.screen === 'game' || !autoOn()) return;
      if (disk.hasUpdate(g.id) && !disk.job(g.id) && frameFor !== g.id && !(lic.gated(g.id) && !lic.owns(g.id))) await download(g, { auto: true });
    }
    if (state.screen === 'game' || !autoOn() || !disk.hasUpdate('ludo') || disk.job('ludo')) return;
    const v = disk.remote('ludo').version;
    try { await disk.install('ludo', { quiet: true }); }
    catch (e) { return console.warn('Ludo: automatic update', e); }   // tried again on the next check
    refresh();
    if (ludoNoted !== v) {
      ludoNoted = v;
      notify({ title: 'System update installed', icon: 'update', text: `Ludo ${v} starts next time you open Ludo`, action: 'to restart now', open: () => { if (dlg.open) closeDialog(); restart(); } });
    }
  } finally { autoBusy = false; }
}
GAMES.forEach((g) => disk.setBase(g.id, g.url, g.mirrors));
// Beta channel (src/channel.js): Ludo, its apps and games with a beta build come from their beta builds
function applyChannel() {
  disk.setBeta('ludo', isBeta() ? BETA_HOST : null);
  GAMES.forEach((g) => { const b = betaSource(g); disk.setBeta(g.id, b?.url, b?.mirrors); });
  lic.gates();                                       // private beta builds (games.js `beta: { private: true }`)
}
applyChannel();
// licenses changed (signed in or out, got a game): owners' builds come with their file list, so look again
lic.onChange(async () => { for (const g of GAMES) if (lic.gated(g.id) && disk.online()) await disk.check(g.id); refresh(); });
const diskReady = disk.init(GAMES.map((g) => g.id));
addEventListener('online', refresh); addEventListener('offline', refresh);

/* ---------- Mouse ----------
   Ludo is built around the selector, but if someone picks up a mouse (or touches the screen) the selector
   fades away and the interface becomes a pointer UI: items lift and light up under the pointer, buttons fill on hover, pages get a back button, the wheel and a finger scroll menus like a page (pscroll.js), and
   right click goes back. The first key or controller press brings the selector straight back. Once a day,
   switching to the mouse shows a notice recommending a keyboard or controller. */
let mouseMode = false, moveAcc = 0, moveT = 0, hoverEl = null, hoverT = 0;
function setMouse(on, touch = false) {
  if (touch) document.body.classList.add('touch');
  if (on === mouseMode) return;
  mouseMode = on;
  if (!on) resetScroll();
  document.body.classList.toggle('mouse', on);
  if (on && !touch && !document.body.classList.contains('touch')) recommendInput();   // phones don't get the keyboard/controller tip
  if (noteCur) paintNoteHint();
  else { hoverEl = null; ringDirty = true; paintFocus(); }
}
const live = () => state.screen === 'home' && !state.launching;
// Phones: a touch-only layout (body.phone in style.css): menus stack and scroll natively, settings and social sit in
// a bottom dock. Same test as a phone's screen, so a touch laptop or tablet keeps the TV layout.
const PHONE = matchMedia('(pointer: coarse) and (max-width: 600px), (pointer: coarse) and (max-height: 500px)');
const phoneMode = () => document.body.classList.toggle('phone', PHONE.matches);
PHONE.addEventListener?.('change', phoneMode); phoneMode();
addEventListener('pointermove', (e) => {
  if (!live()) return;
  if (e.pointerType === 'touch') return setMouse(true, true);
  if (e.timeStamp - moveT > 250) moveAcc = 0;      // ignore a nudge of the desk: it takes a real move
  moveT = e.timeStamp; moveAcc += Math.abs(e.movementX) + Math.abs(e.movementY);
  if (moveAcc > 24) setMouse(true);
}, { passive: true });
addEventListener('pointerdown', (e) => { if (live()) setMouse(true, e.pointerType === 'touch'); }, true);

// hover: a light tick, once per item
const HOVER = '.tile, .btn, .card, .tab, .gear, .set-item, .set-row, .set-sec, .pg-back, .pf-item';
document.addEventListener('pointerover', (e) => {
  if (!mouseMode || !live()) return;
  const el = e.target.closest(HOVER);
  if (!el || el === hoverEl) return;
  hoverEl = el;
  const t = performance.now(); if (t - hoverT > 45) sfx.hover(); hoverT = t;
});
document.addEventListener('pointerout', (e) => { if (hoverEl && !hoverEl.contains(e.relatedTarget)) hoverEl = null; });

// back: the page's back button, or right click anywhere
const goBack = () => {
  if (lb.open) { sfx.back(); return closeLightbox(); }
  if (dlg.open) { sfx.back(); return closeDialog(); }
  const pg = page(); if (pg) { pg.back(); return paintFocus(); }
  if (state.zone !== 'row') { sfx.back(); state.zone = 'row'; paintFocus(); }
};
document.addEventListener('click', (e) => { if (e.target.closest('[data-back]')) goBack(); });
addEventListener('contextmenu', (e) => { if (!live()) return; e.preventDefault(); goBack(); });

// wheel, trackpad and touch: every menu scrolls like a normal page (pscroll.js); the selector's slides come back
// with the first key or controller press (setMouse(false) -> resetScroll)
initPointerScroll({
  u: vw, rowStep: () => 6.12 * vw(),
  live: () => live() && !dlg.open && !lb.open,
  use: (touch) => setMouse(true, touch),
  home: () => page() ? null : row,
});
addEventListener('ludo-pscroll-reset', () => { placeRow(); paintFocus(); });

// The notice: once a day, the first time the mouse takes over
function recommendInput() {
  const last = +localStorage.getItem('ludo.inputTip') || 0;
  if (Date.now() - last < 864e5) return;
  localStorage.setItem('ludo.inputTip', Date.now());
  notify({ title: 'Ludo is best with a keyboard or controller',
    text: 'Move with the arrow keys or D-pad, select with Enter or A, go back with Esc or B. Your mouse still works.', icon: 'input' });
}
const NOTE_ICONS = {
  input: '<svg viewBox="0 0 48 48"><path d="M15 15h18a8 8 0 0 1 7.7 5.8l2.6 9.4a4.6 4.6 0 0 1-7.9 4.3L31 30H17l-4.4 4.5a4.6 4.6 0 0 1-7.9-4.3l2.6-9.4A8 8 0 0 1 15 15z"/><path d="M15 20v6M12 23h6"/><circle cx="32" cy="20.5" r="1.6" class="f"/><circle cx="36" cy="24.5" r="1.6" class="f"/></svg>',
};
NOTE_ICONS.social = '<svg viewBox="0 0 48 48"><path d="M10 13h28a3 3 0 0 1 3 3v15a3 3 0 0 1-3 3H22l-8 6v-6h-4a3 3 0 0 1-3-3V16a3 3 0 0 1 3-3z"/></svg>';
NOTE_ICONS.update = '<svg viewBox="0 0 48 48"><path d="M24 9v20M16 21l8 8 8-8"/><path d="M11 31v4a4 4 0 0 0 4 4h18a4 4 0 0 0 4-4v-4"/></svg>';

/* Notices queue up (Ludo and a game can both have updated) and each stays 8 s (12 s with something to open).
   A notice with `open` shows which button opens it, drawn for whatever the player is using right now:
   N on a keyboard, Triangle on a PlayStation pad, Y on Xbox, the top face button on anything else, or a
   click with the mouse. That button (or a click) opens it; the hint redraws if the player switches. */
let noteTimer, noteCur = null;
const noteQ = [];
function notify(o) {
  if (o.sev === 'critical') { const i = noteQ.findIndex((x) => x.sev !== 'critical'); noteQ.splice(i < 0 ? noteQ.length : i, 0, o); }   // critical goes to the front
  else noteQ.push(o);
  if (!noteCur) nextNote();
}
function nextNote() {
  const o = noteCur = noteQ.shift(), n = $('#notice');
  if (!o) return;
  const ms = o.ms || (o.open ? 12000 : 8000);
  n.innerHTML = `<span class="nt-ico">${NOTE_ICONS[o.icon] || ''}</span><span class="nt-copy"><b>${esc(o.title)}</b><small>${esc(o.text)}</small>${o.open ? `<span class="nt-act">${esc(o.action || 'Open')}</span>` : ''}</span><i class="nt-time" style="animation-duration:${ms}ms"></i>`;
  n.classList.toggle('act', !!o.open);
  n.className = n.className.replace(/\bsev-\S+/g, '').trim(); if (o.sev) n.classList.add('sev-' + o.sev);
  paintNoteHint(true);
  n.classList.remove('on'); void n.offsetWidth; n.classList.add('on'); document.body.classList.add('noted');
  o.sev ? sfx.announce(o.sev) : sfx.notify();
  haptics.notice(o.sev || (o.icon === 'update' ? 'update' : 'general'));
  clearTimeout(noteTimer); noteTimer = setTimeout(dismissNote, ms);
}
function dismissNote() {
  clearTimeout(noteTimer);
  $('#notice').classList.remove('on'); document.body.classList.remove('noted');
  noteCur = null;
  if (noteQ.length) setTimeout(nextNote, 450);
}
function openNote() {
  const o = noteCur; if (!o || !o.open) return false;
  dismissNote(); sfx.select(); o.open(); return true;
}
$('#notice').addEventListener('click', () => { if (!openNote()) dismissNote(); });

// What the player is using: 'mouse', 'key' or a controller kind (dualsense / dualshock / xbox / generic)
let keyAt = -1e9, via = null;
addEventListener('keydown', () => { keyAt = performance.now(); }, true);
const firstPad = () => (navigator.getGamepads ? [...navigator.getGamepads()] : []).find(Boolean);
function inputKind() {
  if (mouseMode) return 'mouse';
  const pad = firstPad();
  if (via === 'pad' && pad) return kindOf(pad.id);
  if (via === 'key' || !pad) return 'key';
  return kindOf(pad.id);
}
const FACE = {   // the top face button, as printed on each controller
  dualsense: '<svg viewBox="0 0 24 24"><path class="ps-tri" d="M12 5.2 19.2 17.6H4.8Z"/></svg>',
  xbox: '<svg viewBox="0 0 24 24"><circle class="xb-y" cx="12" cy="12" r="9.5"/><text x="12" y="16.2">Y</text></svg>',
  generic: '<svg viewBox="0 0 24 24"><circle cx="12" cy="5.5" r="3.2" class="on"/><circle cx="5.5" cy="12" r="3.2"/><circle cx="18.5" cy="12" r="3.2"/><circle cx="12" cy="18.5" r="3.2"/></svg>',
};
FACE.dualshock = FACE.dualsense;
function noteHint(k) {
  if (k === 'mouse') return 'Click <span class="nt-key nt-click"><svg viewBox="0 0 24 24"><rect x="6.5" y="3" width="11" height="18" rx="5.5"/><path d="M12 3v6.5"/><path class="on" d="M12 3a5.5 5.5 0 0 0-5.5 5.5v1H12Z"/></svg></span>';
  if (k === 'key') return 'Press <kbd class="nt-key nt-kbd">N</kbd>';
  return `Press <span class="nt-key nt-pad nt-${FACE[k] ? k : 'generic'}">${FACE[k] || FACE.generic}</span>`;
}
let hintKind = '';
function paintNoteHint(force) {
  const a = $('#notice .nt-act'); if (!a || !noteCur) return;
  const k = inputKind(); if (!force && k === hintKind) return;
  hintKind = k;
  a.innerHTML = `${noteHint(k)}<span>${esc(noteCur.action || 'to open')}</span>`;
}

/* ---------- Announcements from Ludo's admins: a notice in the type's colour and sound; open it for the
   whole message. Critical ones jump the queue, stay 20 s and show over a running game too. ---------- */
NOTE_ICONS.info = '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="17"/><path d="M24 22v11"/><circle cx="24" cy="15.5" r="1.8" class="f"/></svg>';
NOTE_ICONS.general = '<svg viewBox="0 0 48 48"><path d="M8 20v8a2 2 0 0 0 2 2h5l14 8V10l-14 8h-5a2 2 0 0 0-2 2z"/><path d="M35 18c2 1.6 3 3.6 3 6s-1 4.4-3 6"/></svg>';
NOTE_ICONS.status = '<svg viewBox="0 0 48 48"><path d="M5 25h8l4-9 6 18 5-13 3 4h12"/></svg>';
NOTE_ICONS.critical = '<svg viewBox="0 0 48 48"><path d="M24 7L43 40H5z"/><path d="M24 19v10"/><circle cx="24" cy="34.5" r="1.6" class="f"/></svg>';
const SEV_NAME = { info: 'Heads up', general: 'Announcement', status: 'Status update', critical: 'Critical' };
let news = null;
function showAnnouncement(a) {
  const sev = SEV_NAME[a.severity] ? a.severity : 'general';
  const short = a.body && a.body.length > 110 ? a.body.slice(0, 107).trimEnd() + '…' : a.body;
  notify({ title: a.title, text: [SEV_NAME[sev] + ' from Ludo', short].filter(Boolean).join(' · '), icon: sev, sev,
    ms: sev === 'critical' ? 20000 : 12000, action: 'to read',
    open: () => { if (state.screen !== 'home') return; if (dlg.open) closeDialog(); dialog({ title: a.title, text: `${SEV_NAME[sev]} from Ludo · ${new Date(a.created_at).toLocaleString(undefined, { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`, list: a.body ? [a.body] : [], buttons: [{ label: 'OK' }] }); } });
}

/* ---------- Versions and release notes ----------
   Every install record carries its version (0.1.0-alpha ...) and that release's notes (from releases.json, via
   ludo.json). The last version each was seen at is kept here; when Ludo or a game comes up on a newer one,
   a notice says so and opens the release notes. */
const VKEY = 'ludo.versions';
const seenV = (() => { try { return JSON.parse(localStorage.getItem(VKEY)) || {}; } catch (e) { return {}; } })();
const nameOf = (id) => id === 'ludo' ? 'Ludo' : (GAMES.find((g) => g.id === id)?.title || id).replace(/\s*\((alpha|beta)\)\s*$/i, '');
function announce(id, { silent } = {}) {
  const m = disk.installed(id); if (!m || seenV[id] === m.version) return;
  seenV[id] = m.version; try { localStorage.setItem(VKEY, JSON.stringify(seenV)); } catch (e) {}
  if (silent || !m.release) return;
  const n = (m.release.notes || []).length;
  notify({ title: `${nameOf(id)} updated to ${m.version}`, icon: 'update',
    text: [m.release.title, n ? `${n} change${n > 1 ? 's' : ''} in this update` : ''].filter(Boolean).join(' · '),
    action: 'for release notes', open: () => releaseNotes(id, m) });
}
function updateReady(id) {
  if (!disk.hasUpdate(id) || disk.job(id)) return;
  const r = disk.remote(id), g = GAMES.find((x) => x.id === id);
  notify({ title: id === 'ludo' ? 'System update ready' : `Update ready: ${nameOf(id)}`, icon: 'update',
    text: [`${nameOf(id)} ${r.version}`, r.release?.title].filter(Boolean).join(' · '),
    action: id === 'ludo' ? 'to update now' : 'to see what’s new and update',
    open: () => {
      if (dlg.open) closeDialog();
      if (id === 'ludo') { if (shop.isOpen) shop.close(); return settings.open(['System', 'System Software']); }
      dialog({ title: `Update ${nameOf(id)} to ${r.version}?`, text: [r.release?.title, `${disk.fmtSize(r.size)} download at most`].filter(Boolean).join(' · '),
        list: r.release?.notes, buttons: [{ label: 'Update', run: () => download(g) }, { label: 'Later' }] });
    } });
}
const fmtDay = (d) => { const t = d && new Date(d + 'T12:00:00Z'); return t && !isNaN(t) ? t.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : ''; };
function releaseNotes(id, m = disk.installed(id) || disk.remote(id)) {
  if (!m || !m.release) { sfx.error(); return toast('No release notes for this version'); }
  dialog({ title: `${nameOf(id)} ${m.version}`, text: [m.release.title, fmtDay(m.release.date)].filter(Boolean).join(' · '),
    list: m.release.notes, buttons: [{ label: 'OK' }] });
}
$('#powerBtn').addEventListener('click', powerOn);

/* Full screen: Ludo runs in the window by default; F or Settings > Full Screen switches. Games and apps with
   `fullscreen: true` in games.js take it while they run, and Ludo hands the window back when they close
   (unless the player had full screen on already). Browsers need a gesture: Play's key or click usually counts;
   a controller press doesn't, so the next click or key in the game tries again. Esc is locked to Ludo where
   the browser allows it, so it goes back instead of leaving full screen. */
function goFullscreen() {
  const d = document.documentElement;
  if (document.fullscreenElement || !d.requestFullscreen) return Promise.resolve(false);
  const p = d.requestFullscreen({ navigationUI: 'hide' });
  return (p && p.then ? p : Promise.resolve()).then(() => { navigator.keyboard?.lock?.(['Escape']).catch(() => {}); return true; }).catch(() => false);
}
let fsGame = null;   // { auto: Ludo went full screen for this game, retry: still waiting for a gesture }
function gameFullscreen() {
  if (document.fullscreenElement) { if (!fsGame) fsGame = { auto: false }; return; }
  if (!fsGame || !fsGame.retry) fsGame = { auto: true, retry: true };
  goFullscreen().then((ok) => { if (ok && fsGame) fsGame.retry = false; });
}
function leaveGameFullscreen() {
  const g = fsGame; fsGame = null;
  if (g && g.auto && document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
// the player left full screen themselves (Esc held, F, the browser's own control): don't pull them back in
addEventListener('fullscreenchange', () => { if (fsGame && !document.fullscreenElement && !fsGame.retry) fsGame = { auto: false }; });
const fsRetry = () => { if (fsGame?.retry && state.screen === 'game') goFullscreen().then((ok) => { if (ok && fsGame) fsGame.retry = false; }); };

/* ---------- Keyboard ---------- */
const ZONES = ['tabs', 'row', 'actions', 'cards'];
const FIELD_KEYS = new Set(['ArrowUp', 'ArrowDown', 'Enter', 'Escape']);   // in a text field, everything else is typing
addEventListener('keydown', (e) => {
  // a key press means keys are driving, except a shortcut (Cmd/Ctrl/Alt + key, like a screenshot)
  if (!/^(Shift|Control|Alt|Meta|CapsLock)$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) setMouse(false);
  if (e.target && e.target.tagName === 'INPUT' && !FIELD_KEYS.has(e.key)) return;
  if (e.isComposing) return;
  if (e.repeat && (quick.open || state.screen === 'game') && QUICK_KEYS.has(e.key)) return e.preventDefault();   // holding ` must not toggle the quick menu
  if (input(e.key)) e.preventDefault();
});

// One input path for keyboard and controller. Returns true when the key was used.
let navT = 0;
const NAV = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'TabPrev', 'TabNext', 'Home', 'End']);
function input(key) {
  if (NAV.has(key)) navT = performance.now();
  via = performance.now() - keyAt < 60 ? 'key' : 'pad';
  if (noteCur) paintNoteHint();
  const e = { key };
  if (state.screen === 'power') { if (key === 'Enter' || key === ' ') { powerOn(); return true; } return false; }
  if (state.screen === 'setup') return setup.key(key);
  if (state.screen === 'booting') { if (key === 'Enter' || key === 'Escape' || key === ' ') skipBoot(); return true; }
  if (acct.open) return acct.key(key);
  if (state.screen === 'game') return quick.open ? quickKey(key) : QUICK_KEYS.has(key) ? (openQuick(), true) : false;
  if (state.screen !== 'home') return false;
  if (quick.open) return quickKey(key);
  const typing = key.length === 1 && page() && page().typing;   // Search: letters are letters, not shortcuts
  if ((key === 'Notice' || (!typing && (key === 'n' || key === 'N'))) && noteCur?.open) return openNote();
  // on the home screen: ` or the controller's Create / Share (View). Home stays "jump to the start of the row" here.
  if ((key === '`' || key === 'Quick') && !state.launching && !dlg.open) { if (page()) { page().close(); placed = false; ringDirty = true; paintFocus(); } openQuick(); return true; }
  if (!typing && (e.key === 'f' || e.key === 'F')) { return document.fullscreenElement ? document.exitFullscreen() : goFullscreen(); }
  if (!typing && (e.key === 'm' || e.key === 'M')) { prefs.muted = !prefs.muted; savePrefs(); applyPrefs(); settings.render(); return toast(isMuted() ? 'Sound off' : 'Sound on'); }
  if (state.launching) { if (e.key === 'Escape' || e.key === 'Backspace') { closeLaunch(); sfx.back(); } return true; }
  if (lb.open) return lightboxKey(key);
  if (dlg.open) return dialogKey(key);
  if (page()) { const r = page().key(key, mv); if (r !== false) paintFocus(); return r !== false; }

  const n = items().length, z = state.zone;
  const step = (d) => {
    moveDir = { x: d, y: 0 };
    const end = () => { sfx.bump(d); nudge(d, 0); };
    if (z === 'row') { const j = state.sel + d; if (j < 0 || j >= n) return end(); select(j); }
    else if (z === 'actions') { const j = state.act + d; if (j < 0 || j >= actions.length) return end(); state.act = j; }
    else if (z === 'tabs') { const j = state.tabFocus + d; if (j < 0 || j >= top.length) return end(); state.tabFocus = j; }
    else if (z === 'cards') { const j = state.card + d; if (j < 0 || j >= document.querySelectorAll('.card').length) return end(); state.card = j; }
    sfx.move(d); paintFocus();
  };
  const vert = (d) => {
    const j = ZONES.indexOf(z) + d; if (j < 0 || j >= ZONES.length) { sfx.bump(0); return nudge(0, d); }
    if ((ZONES[j] === 'cards' && !document.querySelector('.card')) || (ZONES[j] === 'actions' && !actions.length)) { sfx.bump(0); return nudge(0, d); }
    state.zone = ZONES[j];
    if (state.zone === 'tabs') state.tabFocus = tabs.findIndex((t) => t.dataset.tab === state.tab);
    if (state.zone === 'actions') state.act = 0;
    moveDir = { x: 0, y: d }; sfx.section(d); paintFocus();
  };
  switch (e.key) {
    case 'ArrowRight': step(1); break;
    case 'ArrowLeft': step(-1); break;
    case 'ArrowDown': vert(1); break;
    case 'ArrowUp': vert(-1); break;
    case 'Enter': case ' ': activate(); break;
    case 'Escape': case 'Backspace':
      if (z !== 'row') { state.zone = 'row'; sfx.back(); paintFocus(); }
      else if (state.sel > 0) { select(0); sfx.back(); }
      break;
    case 'Home': if (z === 'row') { select(0); sfx.move(-1); } break;
    case 'End': if (z === 'row') { select(n - 1); sfx.move(1); } break;
    case 'TabPrev': case 'TabNext': {
      const i = tabs.findIndex((t) => t.dataset.tab === state.tab) + (key === 'TabNext' ? 1 : -1);
      if (i < 0 || i >= tabs.length) { sfx.bump(key === 'TabNext' ? 1 : -1); break; }
      sfx.tab(); switchTab(tabs[i].dataset.tab); state.zone = 'row'; paintFocus(); break;
    }
    default: return false;
  }
  return true;
}

/* ---------- Controller ----------
   Standard-mapping gamepads (Xbox, PlayStation, Switch Pro, most others): D-pad or left stick to move
   (hold to repeat, speeding up), A / Cross to select, B / Circle to go back, LB / RB (L1 / R1) to switch
   tabs, Start / Options to power on. Polled every frame; paused while a game is running in front. */
const PAD = { 12: 'ArrowUp', 13: 'ArrowDown', 14: 'ArrowLeft', 15: 'ArrowRight', 0: 'Enter', 1: 'Escape', 3: 'Notice', 4: 'TabPrev', 5: 'TabNext', 9: 'Enter', 8: 'Quick' };
const REPEAT = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const held = new Map();   // key -> { next, n }
let padSeen = false, padSeed = false;
let dsCtl = null, dsBusy = null, hidKeys = null, dsUnpaired = false;   // Ludo's own WebHID hold on the DualSense (see dsOpen)
const padsOn = () => !!hidKeys || (!!navigator.getGamepads && [...navigator.getGamepads()].some(Boolean));
function padKeys(gp) {
  const keys = new Set();
  gp.buttons.forEach((b, i) => { if ((b.pressed || b.value > 0.5) && PAD[i]) keys.add(PAD[i]); });
  const [x = 0, y = 0] = gp.axes, dz = 0.5;
  if (Math.abs(x) > dz && Math.abs(x) >= Math.abs(y)) keys.add(x > 0 ? 'ArrowRight' : 'ArrowLeft');
  else if (Math.abs(y) > dz) keys.add(y > 0 ? 'ArrowDown' : 'ArrowUp');
  return keys;
}
function pollPads(t) {
  const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
  const down = new Set();
  // while Ludo has the DualSense over WebHID its buttons come from its own reports, not the Gamepad API
  pads.forEach((gp) => { if (!(hidKeys && kindOf(gp.id) === 'dualsense')) padKeys(gp).forEach((k) => down.add(k)); });
  if (hidKeys) hidKeys.forEach((i) => PAD[i] && down.add(PAD[i]));
  // first frame after (re)starting: whatever is already down was pressed for something else (the game, or
  // the Create hold that opened the quick menu), so it counts as held, not as a new press
  if (quick.latch && !down.has('Quick')) quick.latch = false;
  if (quick.latch && down.has('Quick') && !held.has('Quick')) held.set('Quick', { next: Infinity, n: 0 });
  if (padSeed || (state.screen === 'game' && !quick.open) || setup.hidOpen) { padSeed = false; held.clear(); down.forEach((k) => held.set(k, { next: Infinity, n: 0 })); }
  else {
    down.forEach((k) => {
      const h = held.get(k);
      if (!h) { held.set(k, { next: t + 380, n: 0 }); setMouse(false); haptics.fromPad(k); input(k); }                       // first press
      else if (REPEAT.has(k) && t >= h.next) { h.n++; h.next = t + Math.max(70, 150 - h.n * 12); haptics.fromPad(k); input(k); }   // hold: repeat, speeding up
    });
  }
  for (const k of [...held.keys()]) if (!down.has(k)) held.delete(k);
}
// Only polled while a controller is connected and Ludo is in front; idle otherwise.
const padLoop = loop(pollPads, padsOn);
// back from a parked game: anything already down was the game's, so seed it as held
const padWake = () => { padSeed = true; held.clear(); padLoop(); };
loops.delete(padLoop); loops.add(padWake);
addEventListener('gamepadconnected', (e) => {
  padLoop();   // no seed: browsers announce a pad on its first press, and that press should count
  if (state.screen === 'home') sfx.pad();
  if (!padSeen && state.screen === 'home') toast('Controller connected');
  padSeen = true; document.body.classList.add('pad');
  dsUnpaired = false;
  if (state.screen === 'home') dsOpen();
});
addEventListener('gamepaddisconnected', () => { if (state.screen === 'home') toast('Controller disconnected'); });

/* ---------- Clock ---------- */
function tick() { $('#clock').textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: !prefs.clock24 }); }
tick(); setInterval(tick, 10000);

/* ---------- Quick menu ----------
   Over a running game, like the PS5's control center. Opened from inside the game (the game tells Ludo):
   push the mouse against the left edge and hold it there for 2 seconds, press ` (or Home), or hold Create /
   Share (View on Xbox). The game pauses under it; Return to Game picks up where you were, Close Game goes
   straight to the home screen. The controller pulses as it opens and closes. */
// latch: set while the button that opened the menu is still down (the game's 450 ms Create hold, or a press on the
// home screen). Ludo often only starts seeing the pad once it takes focus back from the game, so without it that
// same held button read as a fresh press and closed the menu again: the flash.
const quick = { open: false, i: 0, el: $('#quick'), latch: false };
const inGame = () => state.screen === 'game' && !!gframe;
const QUICK_KEYS = new Set(['`', 'Home', 'Quick']);
const QICO = {
  play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z"/></svg>',
  home: '<svg viewBox="0 0 24 24"><path d="M4 11l8-6.5 8 6.5M6.5 9.5V19h11V9.5"/></svg>',
  full: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M10 6l-6 6 6 6M4 12h16"/></svg>',
  sound: '<svg viewBox="0 0 24 24"><path d="M4 9.5h4l5-4v13l-5-4H4zM16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11"/></svg>',
  mute: '<svg viewBox="0 0 24 24"><path d="M4 9.5h4l5-4v13l-5-4H4zM17 9.5l5 5M22 9.5l-5 5"/></svg>',
  gear: `<svg viewBox="0 0 24 24"><path class="gearfill" fill-rule="evenodd" d="${GEAR}"/></svg>`,
};
const LUDO_MARK = '<svg viewBox="0 0 100 100" style="width:100%;height:100%;background:#fff;color:#111;padding:14px;box-sizing:border-box"><rect x="16" y="10" width="24" height="80" rx="12" fill="currentColor"/><path d="M52 34 A12 12 0 0 1 71.2 24.4 A32 32 0 0 1 71.2 75.6 A12 12 0 0 1 52 66 Z" fill="currentColor"/></svg>';
const QFULL = () => ({ label: document.fullscreenElement ? 'Exit Full Screen' : 'Full Screen', icon: 'full', run: () => { (document.fullscreenElement ? document.exitFullscreen() : (goFullscreen(), Promise.resolve())).finally(() => setTimeout(renderQuick, 150)); } });
const frameNoun = () => { const g = GAMES.find((x) => x.id === frameFor); return g && isApp(g) ? 'App' : 'Game'; };
const quickItems = () => inGame() ? [
  { label: `Return to ${frameNoun()}`, icon: 'play', run: () => closeQuick() },
  { label: `Close ${frameNoun()}`, icon: 'home', run: () => closeGame() },
  QFULL(),
] : [
  { label: 'Back', icon: 'back', run: () => closeQuick() },
  { label: isMuted() ? 'Sound On' : 'Sound Off', icon: isMuted() ? 'mute' : 'sound', run: () => { prefs.muted = !prefs.muted; savePrefs(); applyPrefs(); settings.render(); renderQuick(); } },
  QFULL(),
  { label: 'Settings', icon: 'gear', run: () => { closeQuick(); sfx.open(); settings.open(); paintFocus(); } },
];
function renderQuick() {
  const live = inGame(), g = live && GAMES.find((x) => x.id === frameFor), L = quickItems();
  const head = live ? `<div class="qk-art">${g ? art(g) : ''}</div><div><small>Now Playing</small><b>${esc(g ? g.title : 'Game')}</b></div>`
    : `<div class="qk-art">${LUDO_MARK}</div><div><small>Quick Menu</small><b>Ludo</b></div>`;
  quick.el.innerHTML = `<div class="qk-panel"><div class="qk-head">${head}<span class="qk-clock">${$('#clock').textContent}</span></div>
    <div class="qk-btns">${L.map((b, i) => `<button class="qk-btn${i === quick.i ? ' focus' : ''}" data-i="${i}">${QICO[b.icon]}<span>${b.label}</span></button>`).join('')}</div>
    <p class="qk-keys"><kbd>Esc</kbd> or <kbd>B</kbd> / <kbd>○</kbd> to ${live ? `return to the ${frameNoun().toLowerCase()}` : 'close'}</p></div>`;
  quick.el.querySelectorAll('.qk-btn').forEach((n) => n.addEventListener('click', () => { quick.i = +n.dataset.i; sfx.select(); quickItems()[quick.i].run(); }));
}
function quickKey(k) {
  const n = quickItems().length;
  if (k === 'ArrowRight' || k === 'ArrowDown') { if (quick.i < n - 1) { quick.i++; sfx.move(1); renderQuick(); } else sfx.bump(1); }
  else if (k === 'ArrowLeft' || k === 'ArrowUp') { if (quick.i > 0) { quick.i--; sfx.move(-1); renderQuick(); } else sfx.bump(-1); }
  else if (k === 'Enter' || k === ' ') { sfx.select(); quickItems()[quick.i].run(); }
  else if (k === 'Escape' || k === 'Backspace' || QUICK_KEYS.has(k)) closeQuick();
  else return false;
  return true;
}
const toGame = (m) => { try { gframe.contentWindow.postMessage({ ludo: m }, '*'); } catch (e) {} };
// Notice haptics while a game has the DualSense over WebHID (the Gamepad API goes quiet then): play the
// pattern through the game's driver, low motor left, high motor right.
/* DualSense haptics, always over WebHID (see haptics.js for why never the Gamepad API's rumble):
   - a game frame is up (playing, parked, or preloaded behind its tile) and its driver has the pad: through it;
   - otherwise Ludo opens the paired pad itself (only while no game frame is up, and hands it back before one
     loads). While Ludo has it, its buttons come from the pad's own reports (some systems, ChromeOS among
     them, stop feeding the Gamepad API to a pad that's open over WebHID).
   A DualSense that was never paired over WebHID gets no haptics (setup pairs it). */
const gamePad = () => { try { const P = gframe && gframe.contentWindow && gframe.contentWindow.LT_PAD; return P && P.paired ? P : null; } catch (e) { return null; } };
function dsOpen() {
  if (dsBusy) return dsBusy;
  if (dsCtl || !ds.supported || gframe || setup.open || state.screen === 'game' || !haptics.dualsenseConnected()) return;
  if (prefs.menuHaptics === false && prefs.noticeHaptics === false) return;
  dsBusy = (async () => {
    const dev = await ds.paired(); dsUnpaired = !dev; if (!dev || gframe) return;
    const c = await ds.open(dev, (set) => { if (dsCtl === c) { hidKeys = set; padLoop(); } });
    if (gframe) { await c.close(); return; }   // a game turned up while we were opening it
    dsCtl = c; hidKeys = new Set(); padSeed = true; padLoop();
  })().catch((e) => console.warn('Ludo: DualSense', e)).finally(() => { dsBusy = null; });
  return dsBusy;
}
async function dsRelease() {
  const c = dsCtl; dsCtl = null; hidKeys = null; padSeed = true;
  if (c) try { await c.close(); } catch (e) {}
}
if (navigator.hid) navigator.hid.addEventListener('disconnect', () => { if (dsCtl) { dsCtl = null; hidKeys = null; padSeed = true; } });
haptics.via('dualsense', (pat) => {
  const P = gamePad();
  if (P) { pat.forEach(([t, d, s, w]) => { const pan = (w - s) / ((w + s) || 1); P.tap({ f: 110 + 60 * pan, f1: 160 + 80 * pan, a: Math.min(1, Math.max(s, w) * 0.85), dur: Math.max(d, 25) / 1000, pan: pan * 0.9, delay: t / 1000 }); }); return true; }
  const viaCtl = () => { const c = dsCtl; if (c) pat.forEach(([t, d, s, w]) => setTimeout(() => dsCtl === c && c.rumble(Math.round(s * 255), Math.round(w * 255), Math.max(d, 30)), t)); };
  if (dsCtl) { viaCtl(); return true; }
  if (haptics.dualsenseConnected() && !dsUnpaired && !gframe) { const q = dsOpen(); if (q) q.then(viaCtl); return true; }   // open it, then play
  return false;   // never the Gamepad API for a DualSense: haptics.js leaves it out
  return false;
});
// Haptics: through the game's own DualSense driver when it has the pad over WebHID, otherwise the Gamepad API.
function haptic(open) {
  try {
    const P = gframe && gframe.contentWindow.LT_PAD;
    if (P && P.paired) {
      if (open) { P.tap({ f: 90, f1: 170, a: 0.55, dur: 0.08, pan: -0.6 }); P.tap({ f: 130, f1: 230, a: 0.6, dur: 0.1, pan: 0.6, delay: 0.08 }); }
      else { P.tap({ f: 210, f1: 120, a: 0.5, dur: 0.08, pan: 0.6 }); P.tap({ f: 150, f1: 70, a: 0.5, dur: 0.11, pan: -0.6, delay: 0.07 }); }
      return;
    }
  } catch (e) {}
  const buzz = (o) => (navigator.getGamepads ? [...navigator.getGamepads()] : []).forEach((p) => p && p.vibrationActuator && p.vibrationActuator.playEffect('dual-rumble', o).catch(() => {}));
  if (open) { buzz({ duration: 70, strongMagnitude: 0.15, weakMagnitude: 0.6 }); setTimeout(() => buzz({ duration: 90, strongMagnitude: 0.3, weakMagnitude: 0.8 }), 110); }
  else { buzz({ duration: 70, strongMagnitude: 0.45, weakMagnitude: 0.3 }); setTimeout(() => buzz({ duration: 80, strongMagnitude: 0.3, weakMagnitude: 0.1 }), 100); }
}
function openQuick() {
  if (quick.open || !(inGame() || state.screen === 'home')) return;
  quick.open = true; quick.i = 0; quick.latch = true; wake();
  haptic(true); sfx.open();
  if (inGame()) {
    toGame('pause'); muzzle();
    try { gframe.contentDocument.exitPointerLock(); } catch (e) {}
    gframe.blur(); window.focus();
    if (document.fullscreenElement === gframe) goFullscreen();   // take full screen back from the game where allowed
  }
  renderQuick();
  // in the top layer, so nothing can cover it (a frame that went full screen on its own, say)
  try { if (quick.el.showPopover && !quick.el.matches(':popover-open')) quick.el.showPopover(); } catch (e) {}
  requestAnimationFrame(() => quick.el.classList.add('on'));
}
function hideQuick() {
  quick.el.classList.remove('on');
  setTimeout(() => { if (!quick.open) try { quick.el.hidePopover && quick.el.hidePopover(); } catch (e) {} }, 450);
}
// Hand back to the game only once the buttons are let go, so the press that closed the menu isn't the game's too.
function released(fn) {
  const t0 = performance.now();
  const check = () => {
    const busy = navigator.getGamepads && [...navigator.getGamepads()].some((p) => p && p.buttons.some((b) => b.pressed));
    if (busy && performance.now() - t0 < 1500) return requestAnimationFrame(check);
    fn();
  };
  check();
}
function closeQuick() {
  if (!quick.open) return;
  hideQuick(); haptic(false); sfx.close();
  if (!inGame()) { quick.open = false; return; }
  released(() => {
    quick.open = false; unmuzzle(); toGame('resume');
    if (gframe) { gframe.focus(); try { gframe.contentWindow.focus(); } catch (e) {} }
  });
}
// Close the game and go straight to the home screen (no boot): from the quick menu, or the game's own Quit.
function closeGame() {
  if (state.screen !== 'game') return;
  sync.flush();   // the game's save goes up now
  playtime.stop();
  if (quick.open) { hideQuick(); haptic(false); }
  if (document.fullscreenElement === gframe) goFullscreen();
  leaveGameFullscreen();
  sfx.close();
  const f = $('#fade'); f.style.background = '#000'; f.classList.add('on');
  setTimeout(() => {
    quick.open = false;
    if (gframe) { gframe.remove(); gframe = null; frameFor = null; }
    document.body.classList.remove('ingame');
    setTimeout(dsOpen, 800);   // the game let go of the DualSense: Ludo's haptics take it back
    if (document.pointerLockElement) document.exitPointerLock();
    state.screen = 'home'; screens.home.classList.add('on'); wake();
    lastRow = ''; refresh(); select(state.sel, true); paintFocus();
    setTimeout(() => autoUpdate(), 4000);   // updates that waited for the game to close
    window.focus();
    setTimeout(() => f.classList.remove('on'), 150);
  }, 700);
}
addEventListener('message', (e) => {
  if (!gframe || e.source !== gframe.contentWindow || !e.data) return;
  if (e.data.ludo === 'quick') openQuick();
  else if (e.data.ludo === 'quit') closeGame();
  // Ludo Live (src/live.js) asks for the player's session to open its socket. Same-origin frames only.
  else if (e.data.ludo === 'live-token' && e.origin === location.origin) {
    const reply = (token) => { try { gframe && gframe.contentWindow.postMessage({ ludo: 'live-token', id: e.data.id, token }, location.origin); } catch (x) {} };
    if (!account.signedIn) reply(null);
    else account.accessToken().then(reply, () => reply(null));
  }
});

/* ---------- Straight to the home screen ----------
   ?home (a game's Quit when it was opened outside Ludo): no power screen, setup or boot. Sound starts with
   the first key or click, as browsers require. */
/* ?migrate=<game>#save=<data>: a game's own web page (or Ludo's retired github.io copy) moving its player to Ludo. The save travels in the
   fragment (never sent to a server); src/migrate.js writes it into Ludo's storage before anything else loads,
   and the game installs straight away. */
const Q = new URLSearchParams(location.search);
if (Q.has('migrate')) {
  const g = GAMES.find((x) => x.id === Q.get('migrate'));
  const n = carried.err ? -1 : carried.n;   // written by migrate.js before start-up
  // New to Ludo: the whole start-up (power on, controller setup, boot), then the welcome on the home screen.
  // Been here before: straight to the home screen.
  history.replaceState(null, '', location.pathname + (firstRun ? '' : '?home'));
  if (g) onHome = async () => {
    await new Promise((r) => setTimeout(r, firstRun ? 1400 : 900));
    notify({ title: n > 0 ? 'Your save moved to Ludo' : n < 0 ? 'Your save couldn’t be moved' : `Welcome to Ludo`,
      text: n < 0 ? 'Open the game’s page and try again.' : `${g.title} is installing now. It’ll be on your home screen, and it runs offline once it’s in.${account.signedIn ? '' : ' Sign in to keep your saves in sync on every computer.'}`, icon: 'input' });
    await diskReady;
    if (disk.supported && !disk.installed(g.id)) { await disk.check(g.id); download(g); }
  };
}
if (new URLSearchParams(location.search).has('home')) {
  history.replaceState(null, '', location.pathname);
  screens.power.classList.remove('on');
  initAudio(); enterHome();
  const wake = () => { initAudio(); removeEventListener('keydown', wake, true); removeEventListener('pointerdown', wake, true); };
  addEventListener('keydown', wake, true); addEventListener('pointerdown', wake, true);
}
