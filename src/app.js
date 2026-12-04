import { GAMES, MEDIA, GLYPHS } from './games.js';
import { initAudio, sfx, setMuted, isMuted, setVolume } from './sfx.js';
import * as disk from './disk.js';
import { createSettings, prefs } from './settings.js';
import { createShop } from './shop.js';

const $ = (s) => document.querySelector(s);
const screens = { power: $('#power'), boot: $('#boot'), home: $('#home') };
const row = $('#row'), hero = $('#hero'), tabs = [...document.querySelectorAll('.tab')];
let actions = [];
const gear = $('#gear'), top = [...tabs, gear];   // the top bar: Games, Media, then Settings (as on PS5)

const state = { screen: 'power', tab: 'games', zone: 'row', sel: 0, act: 0, card: 0, tabFocus: 0, launching: false };

/* ---------- Ambient background ---------- */
const cv = $('#ambient'), g = cv.getContext('2d');
let W, H, DPR, hueA = 220, hueB = 260, tA = 220, tB = 260;
const orbs = Array.from({ length: 5 }, (_, i) => ({ x: Math.random(), y: Math.random(), r: .35 + Math.random() * .35, s: .02 + Math.random() * .03, p: i * 1.7 }));
const dust = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), v: .004 + Math.random() * .01, a: Math.random() }));

function resize() {
  DPR = Math.min(devicePixelRatio || 1, 2);
  W = cv.width = innerWidth * DPR; H = cv.height = innerHeight * DPR;
}
addEventListener('resize', () => { resize(); if (state.screen === 'home') { placeRow(); paintFocus(); } });
resize();

const lerpHue = (a, b, k) => { let d = ((b - a + 540) % 360) - 180; return (a + d * k + 360) % 360; };

let still = 0;
function frame(ms) {
  if (!prefs.ambient) still += 0; else still = ms;   // Settings > Accessibility: the background holds still
  const t = (prefs.ambient ? ms : still) / 1000;
  hueA = lerpHue(hueA, tA, .03); hueB = lerpHue(hueB, tB, .03);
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

  // Flowing light ribbons across the lower half
  g.lineWidth = 1.2 * DPR;
  for (let k = 0; k < 4; k++) {
    g.beginPath();
    for (let x = 0; x <= W; x += 12 * DPR) {
      const u = x / W;
      const y = H * (.62 + k * .05) + Math.sin(u * 5 + t * .35 + k) * H * .05 + Math.sin(u * 11 - t * .2 + k * 2) * H * .015;
      x ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.strokeStyle = `hsla(${k % 2 ? hueA : hueB} 90% 75% / ${.1 - k * .018})`; g.stroke();
  }

  dust.forEach((d) => {
    if (prefs.ambient) d.y -= d.v / 60; if (d.y < -.02) { d.y = 1.02; d.x = Math.random(); }
    const tw = .25 + .25 * Math.sin(t * 1.5 + d.a * 9);
    g.fillStyle = `rgba(255,255,255,${tw * .5})`;
    g.beginPath(); g.arc(d.x * W, d.y * H, (1 + d.a) * DPR, 0, 7); g.fill();
  });

  // Vignette
  g.globalCompositeOperation = 'source-over';
  const vg = g.createRadialGradient(W / 2, H * .4, Math.min(W, H) * .2, W / 2, H / 2, Math.max(W, H) * .75);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.55)');
  g.fillStyle = vg; g.fillRect(0, 0, W, H);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

/* ---------- Rendering ---------- */
const LIBRARY = { id: 'library', title: 'Game Library', genre: 'All installed games', blurb: 'Everything on this console, in one place.', hue: [215, 230], glyph: 'library', tileDark: true };
GLYPHS.library = '<g fill="#fff">' + [0,1,2].flatMap(r => [0,1,2].map(c => `<rect x="${24 + c*19}" y="${24 + r*19}" width="14" height="14" rx="2"/>`)).join('') + '</g>';
const STORE = { id: 'store', title: 'Store', genre: 'Games for Ludo', blurb: 'Browse and download games. Everything you download runs from this computer, even offline.', hue: [205, 250], glyph: 'store' };
GLYPHS.store = '<path d="M26 38 H74 L70 78 H30Z" fill="#fff"/><path d="M39 40 V32 a11 11 0 0 1 22 0 V40" stroke="#fff" stroke-width="5" fill="none"/><path d="M42 56 L50 64 L58 56" stroke="#2a4d8f" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>';
// Games row, as on PS5: the Store first, then the games on this console, then the Library.
STORE.cards = GAMES.map((g) => ({ cap: g.title, img: g.image }));
LIBRARY.cards = [];
const onConsole = (g) => !disk.supported || disk.installed(g.id) || disk.job(g.id);
const items = () => (state.tab === 'games' ? [STORE, ...GAMES.filter(onConsole), LIBRARY] : MEDIA);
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

// Bottom row: per-game media cards.
const cardsFor = (it) => (it.id === 'library' ? GAMES.filter((g) => disk.installed(g.id)).map((g) => ({ cap: g.title, img: g.image })) : it.cards) || [
  { cap: `${it.title}: Launch trailer`, play: true },
  { cap: 'Gameplay walkthrough', play: true },
  { cap: 'Screenshots', play: false },
  { cap: `About ${it.title}`, play: false },
  { cap: 'Soundtrack', play: true },
];

function renderRow() {
  row.innerHTML = items().map((it, i) =>
    `<div class="tile" data-i="${i}" data-id="${it.id}">${art(it)}<span class="name">${esc(it.title)}</span><span class="tprog"><i></i></span><span class="tbadge"></span></div>`).join('');
  tileState();
  row.querySelectorAll('.tile').forEach((el) => el.addEventListener('click', () => {
    const i = +el.dataset.i;
    if (i === state.sel && state.zone === 'row') return activate();
    state.zone = 'row'; select(i);
  }));
}

// Download progress bar and update dot on game tiles.
function tileState() {
  row.querySelectorAll('.tile').forEach((t) => {
    const id = t.dataset.id, j = disk.job(id);
    t.classList.toggle('dl', !!j);
    if (j) t.querySelector('.tprog i').style.width = (j.total ? j.done / j.total * 100 : 0) + '%';
    t.classList.toggle('upd', disk.hasUpdate(id));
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
  state.card = Math.max(0, Math.min(state.card, cards.children.length - 1));
  cards.style.transform = 'translateX(0)';
}

const vw = () => Math.min((innerWidth <= innerHeight ? 2.3 : 1) * innerWidth / 100, innerHeight * 1.7778 / 100); // matches CSS --u
function placeRow() {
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
  tA = it.hue[0]; tB = it.hue[1];
  if (state.tab === 'games' && it.url) setTimeout(() => preload(it), 1200);
  hero.classList.add('swap'); $('#keyart').classList.add('swap');
  clearTimeout(heroTimer);
  heroTimer = setTimeout(() => {
    $('#heroMeta').textContent = [it.studio, it.genre].filter(Boolean).join('  |  ');
    const ht = $('#heroTitle');
    if (it.wordmark) { ht.innerHTML = `<img class="wordmark" src="${it.wordmark}" alt="${esc(it.title)}">`; ht.classList.add('logo'); }
    else { ht.textContent = it.title; ht.classList.remove('logo'); }
    $('#heroBlurb').textContent = it.blurb;
    renderActions(it);
    setBackdrop(it);
    renderCards(it);
    hero.classList.remove('swap'); $('#keyart').classList.remove('swap');
    paintFocus();
  }, quiet ? 0 : 150);
  paintFocus();
}

// Hero buttons for the focused item: Play / Update / Downloading n% / Open, then •••
function actionsFor(it) {
  if (it.id === 'store' || it.id === 'library') return [{ act: 'open', label: 'Open' }];
  if (state.tab !== 'games') return [{ act: 'open', label: 'Open' }, { act: 'more', label: '•••' }];
  const j = disk.job(it.id), pc = j && j.total ? Math.floor(j.done / j.total * 100) : 0;
  if (j) return [{ act: 'progress', label: j.phase === 'finish' ? 'Installing…' : `${disk.installed(it.id) ? 'Updating' : 'Downloading'} ${pc}%`, prog: pc }, { act: 'more', label: '•••' }];
  const a = [{ act: 'play', label: 'Play' }];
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
  dlg.open ? dlg.el.querySelectorAll('.btn')[dlg.i]
  : page() ? page().focused()
  : state.zone === 'tabs' ? (top[state.tabFocus] === gear ? gear : null)
  : state.zone === 'row' ? row.children[state.sel]
  : state.zone === 'actions' ? actions[state.act]
  : state.zone === 'cards' ? document.querySelectorAll('.card')[state.card]
  : null;

// Smooth-follow the focused element: exponential ease toward the target, frame-rate independent,
// no overshoot. Its velocity drives a gentle stretch/lean along the motion and a fade while travelling.
const P = { x: 0, y: 0, w: 0, h: 0 }, V = { x: 0, y: 0 };
let placed = false, last = performance.now();
function follow(now) {
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  if (curEl && state.screen === 'home' && curEl.isConnected) {
    const r = curEl.getBoundingClientRect(), u = vw();
    // ring proportions scale with the layout: an even gap, then the stroke; the ring's radius is the
    // item's radius plus that offset, so its corners stay concentric with the item's at any size
    const stroke = Math.max(2, .22 * u), gap = Math.max(2, .34 * u), o = gap + stroke;
    cursor.firstElementChild.style.padding = stroke + 'px';
    const T = { x: r.left - o, y: r.top - o, w: r.width + 2 * o, h: r.height + 2 * o };
    if (!placed) { Object.assign(P, T); placed = true; }
    const k = 1 - Math.exp(-dt * 12);
    const px = P.x, py = P.y;
    for (const key in P) P[key] += (T[key] - P[key]) * k;
    // px/s, lightly smoothed so the stretch eases in and out rather than snapping
    V.x += ((P.x - px) / Math.max(dt, 1e-3) - V.x) * .3;
    V.y += ((P.y - py) / Math.max(dt, 1e-3) - V.y) * .3;
    const ax = Math.min(1, Math.abs(V.x) / 2400), ay = Math.min(1, Math.abs(V.y) / 1800);
    const sx = 1 + ax * .16 - ay * .05, sy = 1 + ay * .14 - ax * .07;
    const rad = parseFloat(getComputedStyle(curEl).borderTopLeftRadius) || 0;
    Object.assign(cursor.style, { width: P.w + 'px', height: P.h + 'px', borderRadius: rad + o + 'px',
      transform: `translate(${P.x}px, ${P.y}px)` });
    const ring = cursor.firstElementChild;
    ring.style.transform = `scale(${sx}, ${sy}) skewX(${-Math.sign(V.x) * ax * 3}deg)`;
    ring.style.opacity = 1 - Math.min(.6, Math.max(ax, ay) * .9);
  }
  requestAnimationFrame(follow);
}
requestAnimationFrame(follow);

// Sheen: transparent highlight sweeping across the ::after of an item. Each sweep is tracked so the next
// move can fade any sweep still on screen out quickly (from wherever it is) before the new one starts.
const active = new Map(); // el -> Animation
const sheenTarget = (el) => el.classList.contains('tile') ? el.querySelector('.art') : el.classList.contains('card') ? el.querySelector('.bg') : el;
function killSheens() {
  for (const [t, anim] of active) {
    const cs = getComputedStyle(t, '::after');
    const from = { opacity: cs.opacity, transform: cs.transform };
    anim.cancel();
    t.animate([from, { opacity: 0, transform: from.transform }], { pseudoElement: '::after', duration: 140, easing: 'ease-out' });
  }
  active.clear();
}
function sheen(el, dir, dur, delay = 0) {
  const t = el && sheenTarget(el); if (!t) return;
  const anim = t.animate([
    { opacity: 0, transform: `translateX(${-dir * 150}%) skewX(-14deg)` },
    { opacity: 1, offset: .3 },
    { opacity: 0, transform: `translateX(${dir * 150}%) skewX(-14deg)` },
  ], { pseudoElement: '::after', duration: dur, delay, easing: 'cubic-bezier(.22,.61,.36,1)', fill: 'backwards' });
  active.set(t, anim);
  anim.onfinish = () => active.get(t) === anim && active.delete(t);
}

// In the game row the focused slot stays put while the row slides, so there's no travel to follow:
// give the ring one smooth lean toward the move and ease it back (no bounce).
function moveCursor(from, to) {
  const { x, y } = moveDir, d = x || y || 1;
  if (state.zone === 'row' && x) {
    cursor.animate([
      { translate: '0 0', scale: '1 1', opacity: 1 },
      { translate: `${x * 6}px 0`, scale: '1.05 .975', opacity: .7, offset: .45 },
      { translate: '0 0', scale: '1 1', opacity: 1 },
    ], { duration: 380, easing: 'cubic-bezier(.45,.05,.3,1)', composite: 'add' });
  }
  const hadSheen = from && active.has(sheenTarget(from));
  killSheens();
  if (!hadSheen) sheen(from, d, 420);
  sheen(to, d, 600, 40);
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
  $('#cards').style.transform = `translateX(${-shift}px)`;

  const el = focusedEl();
  // pages and dialogs: the focused control gets the white PS5 fill too
  document.querySelectorAll('.page .focus, #dialog .focus').forEach((n) => n !== el && n.classList.remove('focus'));
  if (el && !home) el.classList.add('focus');
  cursor.classList.toggle('on', !!el);
  // pages re-render their DOM (progress, toggles): a new element in the same spot isn't a move
  if (el && el !== curEl && curEl && (curEl.isConnected || moved)) moveCursor(curEl, el);
  moved = false;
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
   continuous fade. The frame is preloaded while the game is focused; when it's same-origin, Play's key
   press also counts as the game's own "press any key", so it starts straight into its opening. */
let gframe = null, frameFor = null;
// Where a game runs from: its install on this computer (served by sw.js), or the web where installs aren't supported.
const playUrl = (it) => !disk.supported ? it.url : disk.installed(it.id) ? disk.localUrl(it.id) : null;
function preload(it) {
  const src = it && playUrl(it);
  if (!src || (frameFor === it.id && gframe && gframe.dataset.src === src)) return;
  if (gframe) gframe.remove();
  gframe = Object.assign(document.createElement('iframe'), { src, title: it.title, className: 'gameframe' });
  gframe.dataset.src = src;
  gframe.allow = 'autoplay; fullscreen; pointer-lock; gamepad; keyboard-map';
  document.body.append(gframe); frameFor = it.id;
  gframe.addEventListener('load', muzzle);
}
// The game reads the controller itself (standard gamepad API, or a DualSense over WebHID) and turns presses
// into key presses, so a preloaded frame would hear Ludo's A / Cross as "any key", start its intro and
// music, and go fullscreen over the home screen. Until Play the frame sees no controllers and every key
// event in it is swallowed before the game's own listeners. Re-applied every frame in case it navigated.
const NOPADS = () => [];
const HOLD = ['keydown', 'keyup', 'keypress'];
const swallow = (e) => { e.stopImmediatePropagation(); e.preventDefault(); };
function muzzle() {
  if (!gframe || state.screen === 'game') return;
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
  if (!playUrl(it)) { sfx.error(); return toast(`${it.title} isn't installed. Download it from the Store.`); }
  preload(it);
  state.launching = true;
  const fade = $('#fade'); fade.style.background = it.fade || '#000';
  $('#launchArt').innerHTML = art(it).replace('class="art', 'class="art launch-icon');
  $('#launch').classList.add('on'); sfx.launch();
  // Same-origin frame: Play's key press also activates the game's frame (for a few seconds), so once the
  // fade is black we press the game's own "any key" for the player and it opens straight into its intro.
  let started = false;
  launchTimer = setTimeout(() => {
    fade.classList.add('on');
    setTimeout(() => {
      state.screen = 'game';
      document.body.classList.add('ingame'); unmuzzle();
      try { const gate = gframe.contentDocument && gframe.contentDocument.getElementById('gate'); if (gate) { gate.click(); started = true; } } catch (e) {}
      gframe.classList.add('on'); gframe.focus();
      try { gframe.contentWindow.focus(); } catch (e) {}
      $('#launch').classList.remove('on'); state.launching = false;
      setTimeout(() => fade.classList.remove('on'), 120);
      if (!started) toast('Press any key to start');
    }, 700);
  }, 900);
}
function closeLaunch() { clearTimeout(launchTimer); $('#launch').classList.remove('on'); state.launching = false; }

// Select: the focused item presses in and springs gently back, the ring tightens around it and brightens,
// and a sheen passes over it. Smooth ease, no bounce.
function pressFx() {
  const el = focusedEl(); if (!el) return;
  el.animate([{ scale: '1' }, { scale: '.94', offset: .3 }, { scale: '1' }], { duration: 380, easing: 'cubic-bezier(.3,.7,.2,1)' });
  cursor.firstElementChild.animate([{ scale: '1', filter: 'brightness(1)' }, { scale: '.955', filter: 'brightness(1.6)', offset: .3 }, { scale: '1', filter: 'brightness(1)' }],
    { duration: 420, easing: 'cubic-bezier(.3,.7,.2,1)', composite: 'add' });
  killSheens(); sheen(el, 1, 560);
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
    sfx.select(); state.zone = 'actions'; state.act = 0; return paintFocus();
  }
  if (state.zone === 'tabs') {
    if (top[state.tabFocus] === gear) { sfx.select(); return settings.open(); }
    sfx.tab(); switchTab(tabs[state.tabFocus].dataset.tab); state.zone = 'row'; return paintFocus();
  }
  if (state.zone === 'cards') { sfx.select(); return toast(`${cardsFor(it)[state.card].cap}: coming soon`); }
  const act = actions[state.act].dataset.act;
  if (act === 'open') { sfx.select(); return it.id === 'store' ? shop.open('store') : it.id === 'library' ? shop.open('library') : toast(`${it.title} opens in a later build`); }
  if (act === 'play') return launch(it);
  if (act === 'update') { sfx.select(); return download(it); }
  if (act === 'progress') { sfx.select(); return dialog({ title: 'Cancel the download?', text: disk.installed(it.id) ? 'The version you have stays installed.' : 'Nothing will be kept.', buttons: [{ label: 'Cancel Download', run: () => disk.cancel(it.id) }, { label: 'Keep Going' }] }); }
  sfx.select();
  if (state.tab !== 'games') return toast('Options coming soon');
  dialog({ title: it.title, text: disk.installed(it.id) ? `Version ${disk.installed(it.id).version} · ${disk.fmtSize(disk.installed(it.id).size)} on this computer` : '', buttons: [
    { label: 'Check for Update', run: async () => { const r = await disk.check(it.id); toast(!r ? 'Couldn’t reach the update server' : disk.hasUpdate(it.id) ? `Version ${r.version} is available` : `${it.title} is up to date`); } },
    { label: 'View in Store', run: () => shop.open('store', it) },
    { label: 'Delete', run: () => dialog({ title: `Delete ${it.title}?`, text: 'You can download it again from the Store.', buttons: [{ label: 'Delete', run: () => remove(it) }, { label: 'Cancel' }] }) },
  ] });
}

top.forEach((t, i) => t.addEventListener('click', () => { if (page() || dlg.open) return; state.zone = 'tabs'; state.tabFocus = i; activate(); }));

/* ---------- Power + boot ---------- */
function show(name) {
  Object.entries(screens).forEach(([k, el]) => el.classList.toggle('on', k === name));
  state.screen = name;
}

function powerOn() {
  if (state.screen !== 'power') return;
  initAudio(); goFullscreen(); show('boot'); state.screen = 'booting';
  screens.boot.classList.add('play'); sfx.boot();
  setTimeout(() => {
    document.body.classList.add('lit'); show('home');
    renderRow(); select(0, true);
    afterBoot();
  }, 3600);
}

/* ---------- Pages (Settings, Store), dialogs, installs ---------- */
const page = () => settings.isOpen ? settings : shop.isOpen ? shop : null;
const mv = {
  dir: (x, y) => { moveDir = { x, y }; moved = true; },
  bump: (x, y) => { sfx.bump(x || 0); nudge(x, y); return true; },
};
const ctxBase = {
  sfx, toast, dialog: (o) => dialog(o), games: GAMES,
  paint: () => paintFocus(),
  closed: () => { moved = true; refresh(); },
  refresh: () => refresh(),
  remove: (g) => remove(g), download: (g) => download(g),
  play: (g) => { shop.isOpen && shop.close(); launch(g); },
  openStore: (g) => { settings.close(); shop.open('store', g); },
  fullscreen: (v) => v ? goFullscreen() : document.fullscreenElement && document.exitFullscreen(),
  updateLudo: () => updateLudo(),
  apply: () => applyPrefs(),
};
const settings = createSettings({ ...ctxBase, el: $('#settings') });
const shop = createShop({ ...ctxBase, el: $('#store') });
gear.addEventListener('click', () => { if (!page()) { sfx.select(); settings.open(); } });

// Dialog: a small card over everything with a title, a line of text and a row of buttons.
const dlg = { open: false, i: 0, el: $('#dialog'), buttons: [] };
function dialog({ title, text, buttons }) {
  dlg.buttons = buttons; dlg.i = 0; dlg.open = true;
  dlg.el.innerHTML = `<div class="dlg-card"><h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}
    <div class="dlg-btns">${buttons.map((b, i) => `<button class="btn ${i ? '' : 'primary'}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div></div>`;
  dlg.el.querySelectorAll('.btn').forEach((b) => b.addEventListener('click', () => { dlg.i = +b.dataset.i; pickDialog(); }));
  dlg.el.classList.add('on'); moved = true; paintFocus();
}
function closeDialog() { dlg.open = false; dlg.el.classList.remove('on'); moved = true; paintFocus(); }
function pickDialog() { const b = dlg.buttons[dlg.i]; pressFx(); closeDialog(); b && b.run && b.run(); }
function dialogKey(k) {
  const n = dlg.buttons.length;
  if (k === 'ArrowRight' || k === 'ArrowLeft' || k === 'ArrowDown' || k === 'ArrowUp') {
    const d = k === 'ArrowRight' || k === 'ArrowDown' ? 1 : -1, j = dlg.i + d;
    if (j < 0 || j >= n) { sfx.bump(d); nudge(d, 0); return true; }
    dlg.i = j; mv.dir(d, 0); sfx.move(d); paintFocus();
  } else if (k === 'Enter' || k === ' ') { sfx.select(); pickDialog(); }
  else if (k === 'Escape' || k === 'Backspace') { sfx.back(); closeDialog(); }
  return true;
}

async function download(g) {
  if (!disk.online()) { sfx.error(); return toast('You’re offline. Connect to the internet to download.'); }
  const upd = !!disk.installed(g.id);
  toast(`${upd ? 'Updating' : 'Downloading'} ${g.title}`);
  refresh();
  try { await disk.install(g.id); sfx.section(1); toast(`${g.title} is ${upd ? 'up to date' : 'ready to play'}`); frameFor = null; }
  catch (e) {
    if (e.message === 'cancelled') toast(`${upd ? 'Update' : 'Download'} cancelled`);
    else { sfx.error(); toast(e.message === 'unavailable' ? `${g.title} isn't available to download right now` : /quota|space/i.test(e.message + e.name) ? 'Not enough space on this computer' : `${upd ? 'Update' : 'Download'} failed. Try again.`); console.warn(e); }
  }
  refresh();
}
async function remove(g) {
  if (gframe && frameFor === g.id) { gframe.remove(); gframe = null; frameFor = null; }
  await disk.remove(g.id); toast(`${g.title} deleted`); refresh();
}
async function updateLudo() {
  try { await disk.install('ludo'); }
  catch (e) { sfx.error(); return toast(e.message === 'cancelled' ? 'Update cancelled' : 'Ludo couldn’t update. Try again.'); }
  dialog({ title: 'Update installed', text: 'Restart Ludo to finish.', buttons: [{ label: 'Restart Now', run: restart }, { label: 'Later' }] });
}
function restart() { const f = $('#fade'); f.style.background = '#050506'; f.classList.add('on'); setTimeout(() => location.reload(), 700); }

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
  tick();
}
applyPrefs();

// After the boot animation: make sure Ludo itself is on this computer (first visit), then look for updates.
// Looking never installs anything; it only lights the Settings badge and the Update buttons.
async function afterBoot() {
  lastRow = items().map((x) => x.id).join();
  await diskReady;
  refresh();
  if (!disk.supported || !disk.online()) return;
  const fresh = !disk.installed('ludo');
  await disk.ensureShell();
  if (fresh && disk.installed('ludo')) toast('Ludo is installed on this computer and now works offline');
  await Promise.all(['ludo', ...GAMES.map((g) => g.id)].map(disk.check));
  refresh();
  if (disk.hasUpdate('ludo')) setTimeout(() => toast('A Ludo update is available in Settings › System'), fresh ? 2600 : 0);
}
GAMES.forEach((g) => disk.setBase(g.id, g.url));
const diskReady = disk.init(GAMES.map((g) => g.id));
addEventListener('online', refresh); addEventListener('offline', refresh);
$('#powerBtn').addEventListener('click', powerOn);

/* Full screen from the first key or click (browsers need a gesture). Esc is locked to Ludo where the
   browser allows it, so it goes back instead of leaving full screen; F toggles full screen. */
function goFullscreen() {
  const d = document.documentElement;
  if (document.fullscreenElement || !d.requestFullscreen) return;
  const p = d.requestFullscreen({ navigationUI: 'hide' });
  if (p && p.then) p.then(() => navigator.keyboard?.lock?.(['Escape']).catch(() => {})).catch(() => {});
}
addEventListener('pointerdown', () => { if (state.screen === 'home') goFullscreen(); });

/* ---------- Keyboard ---------- */
const ZONES = ['tabs', 'row', 'actions', 'cards'];
addEventListener('keydown', (e) => { if (input(e.key)) e.preventDefault(); });

// One input path for keyboard and controller. Returns true when the key was used.
function input(key) {
  const e = { key };
  if (state.screen === 'power') { powerOn(); return true; }
  if (state.screen !== 'home') return false;
  if (e.key === 'f' || e.key === 'F') { return document.fullscreenElement ? document.exitFullscreen() : goFullscreen(); }
  if (e.key === 'm' || e.key === 'M') { prefs.muted = !prefs.muted; localStorage.setItem('ludo.settings', JSON.stringify(prefs)); applyPrefs(); settings.render(); return toast(isMuted() ? 'Sound off' : 'Sound on'); }
  if (state.launching) { if (e.key === 'Escape' || e.key === 'Backspace') { closeLaunch(); sfx.back(); } return true; }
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
    if (ZONES[j] === 'cards' && !document.querySelector('.card')) { sfx.bump(0); return nudge(0, d); }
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
const PAD = { 12: 'ArrowUp', 13: 'ArrowDown', 14: 'ArrowLeft', 15: 'ArrowRight', 0: 'Enter', 1: 'Escape', 4: 'TabPrev', 5: 'TabNext', 9: 'Enter' };
const REPEAT = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const held = new Map();   // key -> { next, n }
let padSeen = false;
function padKeys(gp) {
  const keys = new Set();
  gp.buttons.forEach((b, i) => { if ((b.pressed || b.value > 0.5) && PAD[i]) keys.add(PAD[i]); });
  const [x = 0, y = 0] = gp.axes, dz = 0.5;
  if (Math.abs(x) > dz && Math.abs(x) >= Math.abs(y)) keys.add(x > 0 ? 'ArrowRight' : 'ArrowLeft');
  else if (Math.abs(y) > dz) keys.add(y > 0 ? 'ArrowDown' : 'ArrowUp');
  return keys;
}
function pollPads(t) {
  muzzle();
  const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
  const down = new Set(); pads.forEach((gp) => padKeys(gp).forEach((k) => down.add(k)));
  if (state.screen === 'game') { held.clear(); down.forEach((k) => held.set(k, { next: Infinity, n: 0 })); }
  else {
    down.forEach((k) => {
      const h = held.get(k);
      if (!h) { held.set(k, { next: t + 380, n: 0 }); input(k); }                       // first press
      else if (REPEAT.has(k) && t >= h.next) { h.n++; h.next = t + Math.max(70, 150 - h.n * 12); input(k); }   // hold: repeat, speeding up
    });
  }
  for (const k of [...held.keys()]) if (!down.has(k)) held.delete(k);
  requestAnimationFrame(pollPads);
}
requestAnimationFrame(pollPads);
addEventListener('gamepadconnected', (e) => {
  if (!padSeen && state.screen === 'home') toast('Controller connected');
  padSeen = true; document.body.classList.add('pad');
});
addEventListener('gamepaddisconnected', () => { if (state.screen === 'home') toast('Controller disconnected'); });

/* ---------- Clock ---------- */
function tick() { $('#clock').textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: !prefs.clock24 }); }
tick(); setInterval(tick, 10000);
