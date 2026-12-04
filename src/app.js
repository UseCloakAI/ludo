import { GAMES, MEDIA, GLYPHS } from './games.js';
import { initAudio, sfx, setMuted, isMuted } from './sfx.js';

const $ = (s) => document.querySelector(s);
const screens = { power: $('#power'), boot: $('#boot'), home: $('#home') };
const row = $('#row'), hero = $('#hero'), tabs = [...document.querySelectorAll('.tab')];
const actions = [...document.querySelectorAll('#actions .btn')];

const state = { screen: 'power', tab: 'games', zone: 'row', sel: 0, act: 0, tabFocus: 0, launching: false };
const list = () => (state.tab === 'games' ? GAMES : MEDIA);

/* ---------- Ambient background ---------- */
const cv = $('#ambient'), g = cv.getContext('2d');
let W, H, DPR, hueA = 220, hueB = 260, tA = 220, tB = 260;
const orbs = Array.from({ length: 5 }, (_, i) => ({ x: Math.random(), y: Math.random(), r: .35 + Math.random() * .35, s: .02 + Math.random() * .03, p: i * 1.7 }));
const dust = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), v: .004 + Math.random() * .01, a: Math.random() }));

function resize() {
  DPR = Math.min(devicePixelRatio || 1, 2);
  W = cv.width = innerWidth * DPR; H = cv.height = innerHeight * DPR;
}
addEventListener('resize', () => { resize(); placeRow(); });
resize();

const lerpHue = (a, b, k) => { let d = ((b - a + 540) % 360) - 180; return (a + d * k + 360) % 360; };

function frame(ms) {
  const t = ms / 1000;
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
    d.y -= d.v / 60; if (d.y < -.02) { d.y = 1.02; d.x = Math.random(); }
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
const art = (it) =>
  `<div class="art" style="background:linear-gradient(145deg,hsl(${it.hue[0]} 70% 42%),hsl(${it.hue[1]} 75% 16%))">` +
  `<svg viewBox="0 0 100 100">${GLYPHS[it.glyph] || ''}</svg></div>`;

function renderRow() {
  row.innerHTML = list().map((it, i) =>
    `<div class="tile" data-i="${i}">${art(it)}${it.badge ? `<span class="badge">${it.badge}</span>` : ''}<span class="name">${it.title}</span></div>`
  ).join('');
  row.querySelectorAll('.tile').forEach((el) => el.addEventListener('click', () => {
    const i = +el.dataset.i;
    if (i === state.sel && state.zone === 'row') return activate();
    state.zone = 'row'; select(i);
  }));
}

// Unselected tile size comes from a probe, so mid-transition widths never skew the offset.
const probe = Object.assign(document.createElement('div'), { style: 'position:absolute;visibility:hidden;width:var(--tile)' });
document.body.append(probe);
function placeRow() {
  const step = probe.getBoundingClientRect().width + parseFloat(getComputedStyle(row).columnGap || 14);
  row.style.transform = `translateX(${-state.sel * step}px)`;
}

let heroTimer;
function select(i, quiet) {
  const items = list();
  state.sel = Math.max(0, Math.min(items.length - 1, i));
  [...row.children].forEach((el, j) => el.classList.toggle('sel', j === state.sel));
  placeRow();
  const it = items[state.sel];
  tA = it.hue[0]; tB = it.hue[1];
  hero.classList.add('swap');
  clearTimeout(heroTimer);
  heroTimer = setTimeout(() => {
    $('#heroMeta').textContent = [it.studio, it.genre].filter(Boolean).join('  ·  ');
    $('#heroTitle').textContent = it.title;
    $('#heroBlurb').textContent = it.blurb;
    actions[0].textContent = state.tab === 'games' ? (it.url ? 'Play' : 'Coming soon') : 'Open';
    hero.classList.remove('swap');
  }, quiet ? 0 : 160);
  paintFocus();
}

function paintFocus() {
  tabs.forEach((t, i) => {
    t.classList.toggle('active', t.dataset.tab === state.tab);
    t.classList.toggle('focus', state.zone === 'tabs' && i === state.tabFocus);
  });
  [...row.children].forEach((el, j) => el.classList.toggle('ring', state.zone === 'row' && j === state.sel));
  actions.forEach((b, i) => b.classList.toggle('focus', state.zone === 'actions' && i === state.act));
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

let launchTimer;
function launch(it) {
  state.launching = true;
  $('#launchArt').innerHTML = art(it).replace('class="art"', 'class="art" style="width:100%;height:100%"');
  $('#launch').classList.add('on'); sfx.launch();
  launchTimer = setTimeout(() => {
    if (it.url) { location.href = it.url; return; }
    closeLaunch(); sfx.error(); toast(`${it.title} is coming soon`);
  }, 2000);
}
function closeLaunch() { clearTimeout(launchTimer); $('#launch').classList.remove('on'); state.launching = false; }

function activate() {
  const it = list()[state.sel];
  if (state.zone === 'row') { sfx.select(); state.zone = 'actions'; state.act = 0; return paintFocus(); }
  if (state.zone === 'tabs') { sfx.tab(); switchTab(tabs[state.tabFocus].dataset.tab); state.zone = 'row'; return paintFocus(); }
  const act = actions[state.act].dataset.act;
  if (act === 'play') { if (state.tab === 'games') launch(it); else { sfx.select(); toast(`${it.title} opens in a later build`); } }
  else { sfx.select(); toast('Game info coming soon'); }
}

actions.forEach((b, i) => b.addEventListener('click', () => { state.zone = 'actions'; state.act = i; activate(); }));
tabs.forEach((t, i) => t.addEventListener('click', () => { state.zone = 'tabs'; state.tabFocus = i; activate(); }));

/* ---------- Power + boot ---------- */
function show(name) {
  Object.entries(screens).forEach(([k, el]) => el.classList.toggle('on', k === name));
  state.screen = name;
}

function powerOn() {
  if (state.screen !== 'power') return;
  initAudio(); show('boot'); state.screen = 'booting';
  screens.boot.classList.add('play'); sfx.boot();
  setTimeout(() => {
    document.body.classList.add('lit'); show('home');
    renderRow(); select(0, true);
  }, 3600);
}
$('#powerBtn').addEventListener('click', powerOn);

/* ---------- Keyboard ---------- */
addEventListener('keydown', (e) => {
  if (state.screen === 'power') { e.preventDefault(); return powerOn(); }
  if (state.screen !== 'home') return;
  if (e.key === 'm' || e.key === 'M') { setMuted(!isMuted()); return toast(isMuted() ? 'Sound off' : 'Sound on'); }
  if (state.launching) { if (e.key === 'Escape' || e.key === 'Backspace') { closeLaunch(); sfx.back(); } return; }

  const n = list().length;
  switch (e.key) {
    case 'ArrowRight':
      if (state.zone === 'row' && state.sel < n - 1) { select(state.sel + 1); sfx.move(); }
      else if (state.zone === 'actions' && state.act < actions.length - 1) { state.act++; sfx.move(); paintFocus(); }
      else if (state.zone === 'tabs' && state.tabFocus < tabs.length - 1) { state.tabFocus++; sfx.move(); paintFocus(); }
      break;
    case 'ArrowLeft':
      if (state.zone === 'row' && state.sel > 0) { select(state.sel - 1); sfx.move(); }
      else if (state.zone === 'actions' && state.act > 0) { state.act--; sfx.move(); paintFocus(); }
      else if (state.zone === 'tabs' && state.tabFocus > 0) { state.tabFocus--; sfx.move(); paintFocus(); }
      break;
    case 'ArrowDown':
      if (state.zone === 'tabs') { state.zone = 'row'; sfx.move(); }
      else if (state.zone === 'row') { state.zone = 'actions'; state.act = 0; sfx.move(); }
      paintFocus(); break;
    case 'ArrowUp':
      if (state.zone === 'actions') { state.zone = 'row'; sfx.move(); }
      else if (state.zone === 'row') { state.zone = 'tabs'; state.tabFocus = tabs.findIndex((t) => t.dataset.tab === state.tab); sfx.move(); }
      paintFocus(); break;
    case 'Enter': case ' ':
      activate(); break;
    case 'Escape': case 'Backspace':
      if (state.zone === 'actions' || state.zone === 'tabs') { state.zone = 'row'; sfx.back(); paintFocus(); }
      else if (state.sel > 0) { select(0); sfx.back(); }
      break;
    case 'Home': select(0); sfx.move(); break;
    case 'End': select(n - 1); sfx.move(); break;
    default: return;
  }
  e.preventDefault();
});

/* ---------- Clock ---------- */
function tick() { $('#clock').textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
tick(); setInterval(tick, 10000);
