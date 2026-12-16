/* Ember & Empire, admin beta build: title, new game (blank sky), the planet maker (planet, species, founders,
   era), loading, and the planet with its people: the habit-tier life sim (life.js), their bodies and camp
   (creatures.js) and sound (audio.js). No API calls yet. Screens are <section data-screen> in index.html. */
import { VERSION, TIME, PLANET_TYPES, ERAS, PATHS, PATH_LEAN_MAX, BODY_PLANS, SIZES, MEMORY, REPRODUCTION, SKIN, EYES, PATTERNS,
  SLIDERS, SLIDER_POINTS, SEASONS, SYLLABLES, PLAYER, PLANET, xpToNext, slotsFor } from './data.js';
import { createTerrain, typeOf } from './planet.js';
import { LAYOUTS } from './layouts.js';
import { createView } from './view.js';
import { listGames, getGame, newGame, saveGame, deleteGame, exportGame, importGame } from './save.js';
import { navigate, focusables, readPad } from './input.js';
import { isLite } from './quality.js';
import { rng, hashSeed } from './noise.js';
import { createLoop } from '../lge/index.js';
import { createLife, RES_NAMES } from './life.js';
import { createWorldLayer } from './creatures.js';
import { createMinds } from './minds.js';
import { cloudLore } from './lore.js';
import { api } from './api.js';
import * as THREE from '../vendor/three/three.module.min.js';
import { createAudio } from './audio.js';
import { shapeSpecies, describeTraits } from './species.js';
import { createGodFx, groundUnder } from './godfx.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lite = isLite();
document.documentElement.classList.toggle('lite', lite);

// Ludo's quick menu (` / Home, hold Create, left edge) and Quit. Optional: the game also runs on its own.
let ludo = { hosted: false, quit() {} };
import('../../../src/bridge.js').then((m) => { ludo = m.ludo; $('#btnQuit').hidden = !ludo.hosted; }).catch(() => {});

let view;
try { view = createView($('#view'), { lite }); }
catch (e) {
  document.body.innerHTML = '<div style="display:grid;place-items:center;height:100%;padding:24px;text-align:center;color:#f3ece2;font:16px system-ui">Ember &amp; Empire needs WebGL, and this browser didn\'t start it. Try turning on hardware acceleration in your browser settings.</div>';
  throw e;
}

/* ---------- screens ---------- */
let screen = '', game = null, planet = null;
const backs = {};   // screen -> back action
function show(id) {
  screen = id;
  for (const s of document.querySelectorAll('[data-screen]')) s.hidden = s.dataset.screen !== id;
  const root = $(`[data-screen="${id}"]`);
  // mouse first: only put focus on a button when the player is driving the menus with keys or a controller
  requestAnimationFrame(() => { if (lastInput === 'mouse') return; const f = root.querySelector('.primary:not([disabled])') || focusables(root)[0]; if (f) f.focus({ preventScroll: true }); });
}
let lastInput = 'mouse';
addEventListener('pointerdown', () => { lastInput = 'mouse'; }, true);
addEventListener('keydown', (e) => { if (e.key !== 'Escape' || lastInput !== 'mouse') lastInput = 'key'; }, true);
document.addEventListener('click', (e) => { const b = e.target.closest('[data-back]'); if (b && backs[screen]) backs[screen](); });

let toastT = 0;
function toast(text) { const t = $('#toast'); t.textContent = text; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600); }

/* ---------- settings (kept in this browser) ---------- */
const SET_KEY = 'ee.settings';
const settings = Object.assign({ vol: 70, tips: true, feed: true, bubbles: true, minds: 'off', q: 'auto' }, (() => { try { return JSON.parse(localStorage.getItem(SET_KEY) || '{}'); } catch { return {}; } })());
const saveSettings = () => { try { localStorage.setItem(SET_KEY, JSON.stringify(settings)); } catch {} };
const audio = createAudio();
// browsers only allow sound after the player does something
const wake = () => { audio.start(); audio.setVolume(settings.vol / 100); };
addEventListener('pointerdown', wake, { capture: true }); addEventListener('keydown', wake, { capture: true });
addEventListener('visibilitychange', () => (document.hidden ? audio.suspend() : audio.resume()));
let settingsFrom = 'title';
function openSettings(from) {
  settingsFrom = from;
  $('#setVol').value = settings.vol; $('#setVolOut').textContent = settings.vol ? `${settings.vol}%` : 'Off';
  $('#setTips').checked = settings.tips; $('#setFeed').checked = settings.feed; $('#setBubbles').checked = settings.bubbles;
  for (const b of document.querySelectorAll('#setMinds [data-m]')) b.classList.toggle('on', b.dataset.m === (settings.minds === 'off' ? 'off' : 'local'));
  for (const b of document.querySelectorAll('#setQuality [data-q]')) b.classList.toggle('on', b.dataset.q === settings.q);
  showDonation(); $('#donMsg').textContent = '';
  show('settings');
  refreshPool();
}
/* ---------- donate an NVIDIA key (worker/ember.js keeps it encrypted; this device keeps only the mask and a removal code) ---------- */
const DON_KEY = 'ee.donation';
const donation = () => { try { return JSON.parse(localStorage.getItem(DON_KEY) || 'null'); } catch { return null; } };
function showDonation() {
  const d = donation();
  $('#donForm').hidden = !!d; $('#donHave').hidden = !d;
  if (d) $('#donMask').textContent = `Your key ${d.mask} is in the pool. Thank you.`;
}
async function refreshPool() {
  try {
    const { ok, j } = await api('pool', { timeout: 6000 });
    $('#mindsLine').textContent = ok ? `Minds think in the cloud, with ${j.donors} donated key${j.donors === 1 ? '' : 's'} helping. If the cloud is busy they think on this computer.` : '';
    if (ok && !j.donations) $('#donMsg').textContent = 'Key donations are not switched on yet.';
  } catch { $('#mindsLine').textContent = 'The cloud is out of reach, so minds think on this computer.'; }
}
$('#donGo').addEventListener('click', async () => {
  const key = $('#donKey').value.trim(), msg = $('#donMsg');
  if (!/^nvapi-/.test(key)) { msg.textContent = 'An NVIDIA key starts with nvapi-.'; return; }
  $('#donGo').disabled = true; msg.textContent = 'Checking the key with NVIDIA…';
  try {
    const { ok, j } = await api('keys', { method: 'POST', body: { key }, timeout: 25000 });
    if (ok) { try { localStorage.setItem(DON_KEY, JSON.stringify({ id: j.id, mask: j.mask, token: j.token })); } catch {} $('#donKey').value = ''; msg.textContent = ''; showDonation(); toast('Key donated. Thank you!'); refreshPool(); }
    else msg.textContent = j.message || 'That did not work. Try again in a minute.';
  } catch { msg.textContent = 'Could not reach the server. Try again in a minute.'; }
  $('#donGo').disabled = false;
});
$('#donKey').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#donGo').click(); } });
$('#donRemove').addEventListener('click', async () => {
  const d = donation(), msg = $('#donMsg');
  if (!d) return showDonation();
  $('#donRemove').disabled = true; msg.textContent = 'Removing…';
  try {
    const { ok, j } = await api('keys/remove', { method: 'POST', body: { id: d.id, token: d.token } });
    if (ok) { try { localStorage.removeItem(DON_KEY); } catch {} msg.textContent = 'Your key was removed from the pool.'; showDonation(); refreshPool(); }
    else msg.textContent = j.message || 'That did not work. Try again in a minute.';
  } catch { msg.textContent = 'Could not reach the server. Try again in a minute.'; }
  $('#donRemove').disabled = false;
});
backs.settings = () => { if (settingsFrom === 'play') { show('play'); requestAnimationFrame(() => $('#pResume').focus()); } else title(); };
let helpFrom = 'title';
function openHelp(from) { helpFrom = from; try { localStorage.setItem('ee.helped', '1'); } catch {} show('help'); }
backs.help = () => { if (helpFrom === 'play') { show('play'); requestAnimationFrame(() => $('#pResume').focus()); } else title(); };
$('#setVol').addEventListener('input', (e) => { settings.vol = Number(e.target.value); $('#setVolOut').textContent = settings.vol ? `${settings.vol}%` : 'Off'; audio.setVolume(settings.vol / 100); saveSettings(); });
$('#setTips').addEventListener('change', (e) => { settings.tips = e.target.checked; saveSettings(); if (!settings.tips) $('#hudTip').hidden = true; });
$('#setBubbles').addEventListener('change', (e) => { settings.bubbles = e.target.checked; saveSettings(); if (!settings.bubbles) clearBubbles(); });
$('#setFeed').addEventListener('change', (e) => { settings.feed = e.target.checked; saveSettings(); $('#hudFeed').hidden = !settings.feed; });
$('#setMinds').addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (!b) return; settings.minds = b.dataset.m; saveSettings(); for (const x of document.querySelectorAll('#setMinds [data-m]')) x.classList.toggle('on', x === b); if (minds) minds.mode = mindsMode(); });
$('#setQuality').addEventListener('click', (e) => { const b = e.target.closest('[data-q]'); if (!b) return; settings.q = b.dataset.q; saveSettings(); for (const x of document.querySelectorAll('#setQuality [data-q]')) x.classList.toggle('on', x === b); });
$('#setReset').addEventListener('click', () => { settings.tips = true; $('#setTips').checked = true; saveSettings(); try { localStorage.removeItem('ee.tips'); } catch {} tipDone = 0; toast('Tips will show again'); });

const name = (r, parts = 2) => { let s = ''; for (let i = 0; i < parts; i++) s += SYLLABLES[Math.floor(r() * SYLLABLES.length)]; return s[0].toUpperCase() + s.slice(1); };

/* ---------- title ---------- */
function title() {
  view.mode = 'sky'; view.disposePlanet(); planet = null;
  const games = listGames();
  $('#btnContinue').hidden = !games.length;
  $('#btnLoad').disabled = !games.length;
  $('#btnQuit').hidden = !ludo.hosted;
  $('#buildLine').textContent = `Admin beta ${VERSION} · ${lite ? 'Lite' : 'Full'} graphics · Turn on Thinking minds in Settings for AI thoughts`;
  show('title');
}
$('#titleMenu').addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]')?.dataset.go;
  if (go === 'continue') { const g = listGames()[0]; if (g) openSky(g.id); }
  else if (go === 'new') { $('#newName').value = `Sky of ${name(rng(Date.now()))}`; show('new'); setTimeout(() => $('#newName').select(), 30); }
  else if (go === 'load') loadList();
  else if (go === 'settings') openSettings('title');
  else if (go === 'help') openHelp('title');
  else if (go === 'quit') ludo.quit();
});
backs.title = () => { if (ludo.hosted) ludo.quick(); };

/* ---------- new game ---------- */
backs.new = title;
function startNew() {
  const n = $('#newName').value.trim() || 'My sky';
  const g = newGame(n.slice(0, 32));
  openSky(g.id);
}
$('#newGo').addEventListener('click', startNew);
$('#newName').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); startNew(); } });

/* ---------- load ---------- */
backs.load = title;
function loadList() {
  const games = listGames(), box = $('#loadList');
  box.innerHTML = games.length ? games.map((g) => `<div class="item"><div class="grow"><b>${esc(g.name)}</b><small>Level ${g.level} · ${g.planets.length} planet${g.planets.length === 1 ? '' : 's'} · ${new Date(g.updated).toLocaleDateString()}</small></div>
    <button class="btn primary" data-load="${g.id}">Load</button><button class="btn ghost" data-del="${g.id}">Delete</button></div>`).join('') : '<p class="empty">No saved games yet.</p>';
  show('load');
}
$('#loadList').addEventListener('click', (e) => {
  const l = e.target.closest('[data-load]'), d = e.target.closest('[data-del]');
  if (l) openSky(l.dataset.load);
  if (d) {
    if (d.dataset.sure) { deleteGame(d.dataset.del); toast('Game deleted'); listGames().length ? loadList() : title(); }
    else { d.dataset.sure = '1'; d.textContent = 'Delete for good?'; }
  }
});

/* ---------- sky (the game's home) ---------- */
backs.sky = title;
const orbCss = (T) => {
  const c = (a, k = 1) => `rgb(${a.map((v) => Math.round(v * 255 * k)).join(',')})`;
  const land = T.bands[Math.min(1, T.bands.length - 1)][1];
  return `background: radial-gradient(circle at 35% 30%, ${c(land, 1.25)}, ${c(T.ocean)} 45%, ${c(T.deep, 0.6)} 80%)`;
};
function openSky(id) {
  game = getGame(id);
  if (!game) return title();
  view.mode = 'sky'; view.disposePlanet(); planet = null;
  $('#skyName').textContent = game.name;
  $('#skyLevel').textContent = game.level;
  $('#skyXp').textContent = game.xp;
  $('#skyXpBar').style.width = `${Math.min(100, (game.xp / xpToNext(game.level)) * 100)}%`;
  $('#skyInf').textContent = game.influence;
  const slots = slotsFor(game.level), out = [];
  for (const p of game.planets) {
    const T = typeOf(p.type), era = ERAS.find((e) => e.id === p.era);
    out.push(`<button class="slot" data-planet="${p.id}"><span class="orb" style="${orbCss(T)}"></span><b>${esc(p.name)}</b><small>${T.name} · ${p.summary ? p.summary.age : era.name} · Year ${Math.floor(p.months / 12) + 1}</small><small>${esc(p.species.name)}${p.summary ? p.summary.pop ? ` · ${p.summary.pop} living` : ' · none left' : ''}</small></button>`);
  }
  if (game.planets.length < slots) {
    const first = !game.planets.length;
    out.push(`<button class="slot new" data-make><b>${first ? 'Make your first planet' : 'Make a planet'}</b><small>${first ? 'Your sky is empty. The first planet is free, in any era.' : `Costs ${PLAYER.laterPlanetCost} Influence plus the era`}</small></button>`);
  }
  const nextSlot = PLAYER.planetSlots.find(([lv]) => lv > game.level);
  const nextType = PLANET_TYPES.filter((t) => t.level > game.level).sort((a, b) => a.level - b.level)[0];
  if (nextSlot) out.push(`<div class="slot locked"><b>Planet slot ${nextSlot[1]}</b><small>Unlocks at level ${nextSlot[0]}</small>${nextType ? `<small>${nextType.name} planets unlock at level ${nextType.level}</small>` : ''}</div>`);
  $('#skySlots').innerHTML = out.join('');
  show('sky');
}
$('#skyExport').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([exportGame(game)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `${game.name.replace(/[^\w -]+/g, '').trim() || 'ember'}.ember.json` });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast('Save exported');
});
$('#loadImport').addEventListener('click', () => $('#loadFile').click());
$('#loadFile').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  const r = importGame(await f.text());
  if (r.error) return toast(r.error);
  toast(`Imported ${r.game.name}`); loadList();
});
$('#skySlots').addEventListener('click', (e) => {
  const p = e.target.closest('[data-planet]');
  if (p) return enterPlanet(p.dataset.planet);
  if (e.target.closest('[data-make]')) openMaker();
});

/* ---------- planet maker ---------- */
const STEPS = ['Planet', 'Species', 'Founders', 'Era', 'Review'];
let mk = null, step = 0, previewT = 0, previewKey = '';
function freshMaker() {
  const r = rng(Date.now() ^ (Math.random() * 1e9));
  const sp = { name: name(r, 2), body: 'biped', size: 'medium', skin: SKIN[Math.floor(r() * SKIN.length)], eyes: EYES[Math.floor(r() * EYES.length)], pattern: 'Plain', voice: 50, memory: 'average' };
  const sliders = Object.fromEntries(SLIDERS.map((s) => [s.id, 50]));
  return { name: name(r, 3), type: 'temperate', map: 0, seed: String(Math.floor(r() * 899999) + 100000), species: sp, repro: 'pairs',
    founders: [name(r, 2), name(r, 2), name(r, 2)], sliders, era: 'stone', lean: { path: '', weight: 5 } };
}
function openMaker() {
  mk = freshMaker(); step = 0; previewKey = '';
  view.mode = 'preview';
  renderStep(); show('maker'); schedulePreview();
}
backs.maker = () => { if (step > 0) { step--; renderStep(); focusFirst(); } else { view.disposePlanet(); previewKey = ''; openSky(game.id); } };
$('#makerBack').addEventListener('click', backs.maker);
$('#makerNext').addEventListener('click', () => {
  const err = validate(step);
  if (err) return toast(err);
  if (step < STEPS.length - 1) { step++; renderStep(); focusFirst(); }
  else createPlanet();
});
const focusFirst = () => requestAnimationFrame(() => { const f = focusables($('#makerBody'))[0]; f && f.focus({ preventScroll: true }); });

function schedulePreview() {
  const key = mk.type + ':' + mk.map + ':' + mk.seed;
  if (key === previewKey) return;
  previewKey = key;
  clearTimeout(previewT);
  previewT = setTimeout(async () => {
    const t = createTerrain({ type: mk.type, seed: hashSeed(mk.seed), map: mk.map });
    await view.setPlanet(t, { perFace: 1 });
    view.mode = screen === 'maker' ? 'preview' : view.mode;
  }, 180);
  const T = typeOf(mk.type);
  $('#previewLabel').innerHTML = `<b>${esc(mk.name || 'Unnamed')}</b><span>${T.name} planet · seed ${esc(mk.seed)}</span>`;
}

const parents = () => REPRODUCTION.find((r) => r.id === mk.repro).parents;
const spent = () => SLIDERS.reduce((n, s) => n + mk.sliders[s.id], 0);
const firstPlanet = () => !game.planets.length;
const eraCost = (e) => (firstPlanet() ? 0 : PLAYER.laterPlanetCost + e.cost);

function validate(i) {
  if (i === 0 && !mk.name.trim()) return 'Give your planet a name';
  if (i === 0 && typeOf(mk.type).level > game.level) return 'That planet type is still locked';
  if (i === 1 && !mk.species.name.trim()) return 'Give your species a name';
  if (i === 2 && mk.founders.slice(0, parents()).some((f) => !f.trim())) return 'Every founder needs a name';
  if (i === 2 && spent() > SLIDER_POINTS) return `Use ${SLIDER_POINTS} points or fewer`;
  if (i === 3 && eraCost(ERAS.find((e) => e.id === mk.era)) > game.influence) return 'Not enough Influence for that era';
  return '';
}

function cards(items, cur, attr, { cls = '', meta } = {}) {
  return `<div class="cards ${cls}">${items.map((it) => `<button class="card${it.id === cur ? ' on' : ''}" data-${attr}="${it.id}"${it.locked ? ' disabled' : ''}><b>${esc(it.name)}</b>${it.note ? `<small>${esc(it.note)}</small>` : ''}${meta ? `<span class="meta">${meta(it)}</span>` : ''}</button>`).join('')}</div>`;
}

function renderStep() {
  $('#makerSteps').innerHTML = STEPS.map((s, i) => `<li class="${i === step ? 'on' : i < step ? 'done' : ''}">${i + 1}. ${s}</li>`).join('');
  $('#makerBack').textContent = step ? 'Back' : 'Cancel';
  $('#makerNext').textContent = step === STEPS.length - 1 ? 'Create planet' : 'Next';
  const body = $('#makerBody');
  const T = typeOf(mk.type), sp = mk.species;
  if (step === 0) {
    body.innerHTML = `<h2>The planet</h2><p class="sub">Pick its kind and name it. The seed shapes the land, so the same seed always makes the same world.</p>
      <label class="field"><span>Planet name</span><input id="mkName" maxlength="28" value="${esc(mk.name)}" spellcheck="false"></label>
      <div class="field"><span>Seed</span><div class="seedrow"><input id="mkSeed" maxlength="12" value="${esc(mk.seed)}" spellcheck="false"><button class="btn" id="mkReroll">New seed</button></div></div>
      <p class="group">Planet type</p>
      ${cards(PLANET_TYPES.map((t) => ({ id: t.id, name: t.name, note: t.blurb, locked: t.level > game.level })), mk.type, 'type', { cls: 'two', meta: (t) => { const L = PLANET_TYPES.find((x) => x.id === t.id).level; return L > game.level ? `Unlocks at level ${L}` : ''; } })}
      <p class="group">Map</p>
      ${cards((LAYOUTS[mk.type] || LAYOUTS.temperate).map((m, i) => ({ id: String(i), name: m.name, note: m.note })), String(mk.map || 0), 'map', { cls: 'three' })}`;
  } else if (step === 1) {
    body.innerHTML = `<h2>Your species</h2><p class="sub">Looks are cosmetic. Body plan and size change how they live.</p>
      <label class="field"><span>Species name</span><input id="mkSpecies" maxlength="20" value="${esc(sp.name)}" spellcheck="false"></label>
      <p class="group">Body plan</p>${cards(BODY_PLANS, sp.body, 'body', { cls: 'three' })}
      <p class="group">Size</p>${cards(SIZES, sp.size, 'size', { cls: 'three' })}
      <p class="group">Skin</p><div class="swatches">${SKIN.map((c) => `<button class="swatch${c === sp.skin ? ' on' : ''}" data-skin="${c}" style="background:${c}" aria-label="Skin ${c}"></button>`).join('')}</div>
      <p class="group">Eyes</p><div class="swatches">${EYES.map((c) => `<button class="swatch${c === sp.eyes ? ' on' : ''}" data-eyes="${c}" style="background:${c}" aria-label="Eyes ${c}"></button>`).join('')}</div>
      <p class="group">Pattern</p>${cards(PATTERNS.map((p) => ({ id: p, name: p })), sp.pattern, 'pattern', { cls: 'three' })}
      <div class="slider"><b>Voice</b><input type="range" min="0" max="100" value="${sp.voice}" id="mkVoice" aria-label="Voice pitch"><output id="mkVoiceOut">${sp.voice}</output></div>
      <p class="slider-note">Low and deep to high and bright</p>
      <p class="group">Memory</p>${cards(MEMORY, sp.memory, 'memory', { cls: 'three' })}`;
  } else if (step === 2) {
    const n = parents();
    body.innerHTML = `<h2>The founders</h2><p class="sub">How many it takes to make a child, who the first ones are, and the instincts they pass down. Creatures never see these numbers; they feel them.</p>
      <p class="group">Reproduction</p>${cards(REPRODUCTION, mk.repro, 'repro')}
      <p class="group">Founder names</p>
      ${mk.founders.slice(0, n).map((f, i) => `<label class="field"><span>Founder ${i + 1}</span><input data-founder="${i}" maxlength="16" value="${esc(f)}" spellcheck="false"></label>`).join('')}
      <p class="group">Instincts</p>
      <div class="budget"><span>Points left</span><b id="mkLeft">${SLIDER_POINTS - spent()}</b></div>
      ${SLIDERS.map((s) => `<div class="slider"><b>${s.name}</b><input type="range" min="0" max="100" value="${mk.sliders[s.id]}" data-slider="${s.id}" aria-label="${s.name}"><output data-out="${s.id}">${mk.sliders[s.id]}</output></div><p class="slider-note" data-note="${s.id}"></p>`).join('')}`;
    for (const s of SLIDERS) sliderNote(s.id);
  } else if (step === 3) {
    body.innerHTML = `<h2>Starting era</h2><p class="sub">Start at the dawn of a people, or later in history. ${firstPlanet() ? 'Your first planet is free in any era.' : `You have ${game.influence} Influence.`}</p>
      ${cards(ERAS.map((e) => ({ id: e.id, name: e.name, note: e.starts, locked: eraCost(e) > game.influence })), mk.era, 'era', { meta: (it) => { const e = ERAS.find((x) => x.id === it.id); return `History written: ${e.history} · ${eraCost(e) ? eraCost(e) + ' Influence' : 'Free'}`; } })}
      <p class="group">Path lean (optional)</p>
      <p class="sub small">Tip the odds toward one way of life. The planet still decides.</p>
      ${cards([{ id: '', name: 'No lean' }, ...PATHS.map((p) => ({ id: p.id, name: p.name }))], mk.lean.path, 'lean', { cls: 'three' })}
      ${mk.lean.path ? `<div class="slider"><b>Lean</b><input type="range" min="1" max="${PATH_LEAN_MAX}" value="${mk.lean.weight}" id="mkLean" data-bigstep="0.2" aria-label="Lean weight"><output id="mkLeanOut">+${mk.lean.weight}</output></div>` : ''}`;
  } else {
    const era = ERAS.find((e) => e.id === mk.era), rp = REPRODUCTION.find((r) => r.id === mk.repro);
    const path = PATHS.find((p) => p.id === mk.lean.path);
    body.innerHTML = `<h2>Ready to make ${esc(mk.name)}</h2><p class="sub">Check it over. You can't change these once the planet exists.</p>
      <dl class="summary">
        <dt>Planet</dt><dd>${T.name}, seed ${esc(mk.seed)}</dd>
        <dt>Species</dt><dd>${esc(sp.name)}: ${esc(BODY_PLANS.find((b) => b.id === sp.body).name.toLowerCase())}, ${sp.size}, ${esc(sp.pattern.toLowerCase())}, ${sp.memory} memory</dd>
        <dt>Body</dt><dd>${esc(describeTraits(shapeSpecies(sp, mk.sliders, mk.type, Number(String(mk.seed).replace(/\D/g, '').slice(0, 9)) || 1)).replace(/^./, (x) => x.toUpperCase()))}</dd>
        <dt>Founders</dt><dd>${mk.founders.slice(0, rp.parents).map(esc).join(', ')} (${rp.name.toLowerCase()})</dd>
        <dt>Instincts</dt><dd>${SLIDERS.map((s) => `${s.name} ${mk.sliders[s.id]}`).join(' · ')}</dd>
        <dt>Era</dt><dd>${era.name}</dd>
        <dt>Path lean</dt><dd>${path ? `${path.name} +${mk.lean.weight}` : 'None'}</dd>
        <dt>Cost</dt><dd>${eraCost(era) ? eraCost(era) + ' Influence' : 'Free'}</dd>
      </dl>
      ${era.id !== 'stone' ? '<p class="sub small">A later-era planet starts with a settled people, their town and what they know. The Lorekeeper writes their language, beliefs and history before you land.</p>' : ''}`;
  }
}
function sliderNote(id) {
  const s = SLIDERS.find((x) => x.id === id), v = mk.sliders[id], el = $(`[data-note="${id}"]`);
  if (el) el.textContent = v >= 65 ? s.hi : v <= 35 ? s.lo : '';
}

$('#makerBody').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  const d = b.dataset, sp = mk.species;
  if (b.id === 'mkReroll') { mk.seed = String(Math.floor(Math.random() * 899999) + 100000); $('#mkSeed').value = mk.seed; schedulePreview(); return; }
  if (d.type) { if (mk.type !== d.type) mk.map = 0; mk.type = d.type; schedulePreview(); }
  else if (d.map !== undefined) { mk.map = +d.map; schedulePreview(); }
  else if (d.body) sp.body = d.body; else if (d.size) sp.size = d.size; else if (d.skin) sp.skin = d.skin; else if (d.eyes) sp.eyes = d.eyes;
  else if (d.pattern) sp.pattern = d.pattern; else if (d.memory) sp.memory = d.memory; else if (d.repro) mk.repro = d.repro;
  else if (d.era) mk.era = d.era; else if (d.lean !== undefined) mk.lean.path = d.lean;
  else return;
  const sel = Object.keys(d)[0], val = d[sel];
  renderStep();
  requestAnimationFrame(() => { const again = $(`#makerBody [data-${sel.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}="${CSS.escape(val)}"]`); again && again.focus({ preventScroll: true }); });
});
$('#makerBody').addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'mkName') { mk.name = t.value; schedulePreview(); $('#previewLabel b').textContent = mk.name || 'Unnamed'; }
  else if (t.id === 'mkSeed') { mk.seed = t.value.trim() || '1'; schedulePreview(); }
  else if (t.id === 'mkSpecies') mk.species.name = t.value;
  else if (t.id === 'mkVoice') { mk.species.voice = Number(t.value); $('#mkVoiceOut').textContent = t.value; }
  else if (t.dataset.founder) mk.founders[Number(t.dataset.founder)] = t.value;
  else if (t.dataset.slider) {
    const id = t.dataset.slider;
    let v = Math.max(0, Math.min(100, Number(t.value)));
    const others = spent() - mk.sliders[id];
    v = Math.min(v, SLIDER_POINTS - others);
    mk.sliders[id] = v; t.value = String(v);
    $(`[data-out="${id}"]`).textContent = v; $('#mkLeft').textContent = SLIDER_POINTS - spent(); sliderNote(id);
  } else if (t.id === 'mkLean') { mk.lean.weight = Number(t.value); $('#mkLeanOut').textContent = '+' + t.value; }
});

function createPlanet() {
  const rp = REPRODUCTION.find((r) => r.id === mk.repro);
  const era = ERAS.find((e) => e.id === mk.era);
  const seed = hashSeed(mk.seed);
  const p = {
    id: 'p' + Date.now().toString(36), name: mk.name.trim(), type: mk.type, seed: mk.seed, created: Date.now(),
    species: { ...mk.species, name: mk.species.name.trim() }, repro: mk.repro,
    founders: mk.founders.slice(0, rp.parents).map((f) => f.trim()), sliders: { ...mk.sliders },
    era: mk.era, lean: mk.lean.path ? { path: mk.lean.path, weight: mk.lean.weight } : null,
    months: 0, sunPhase: 0.12, map: mk.map, landing: createTerrain({ type: mk.type, seed, map: mk.map }).landing(), speed: 1,
  };
  game.influence -= eraCost(era);
  game.planets.push(p); game.focus = p.id;
  store(game);
  enterPlanet(p.id, true);
}

/* ---------- loading + planet view ---------- */
let speed = 1, lastSpeed = 1, saveAt = 0, noticeT = 0, paused = false;
async function enterPlanet(id, fresh = false) {
  planet = game.planets.find((p) => p.id === id);
  if (!planet) return openSky(game.id);
  game.focus = id;
  $('#loadName').textContent = planet.name;
  $('#loadEyebrow').textContent = fresh ? 'Forming the planet' : 'Returning to';
  $('#loadBar').style.width = '0%';
  const steps = ['Raising continents', 'Carving mountains', 'Filling the seas', 'Painting the land', 'Lighting the sky', 'Setting the founders down'];
  $('#loadStep').textContent = steps[0];
  view.mode = 'sky';
  show('loading');
  const terrain = createTerrain({ type: planet.type, seed: hashSeed(planet.seed), map: planet.map || 0 });
  const t0 = performance.now();
  await view.setPlanet(terrain, { perFace: lite ? PLANET.chunksPerFace.lite : PLANET.chunksPerFace.full, beacon: planet.landing,
    onProgress: (f) => { $('#loadBar').style.width = `${Math.round(f * 92)}%`; $('#loadStep').textContent = steps[Math.min(steps.length - 1, Math.floor(f * steps.length))]; } });
  // keep the loading card up long enough to read
  await new Promise((r) => setTimeout(r, Math.max(0, 700 - (performance.now() - t0))));
  $('#loadBar').style.width = '100%';
  view.setSun(planet.sunPhase || 0);
  view.setSeason(planet.months || 0, planet.type);
  startLife(terrain);
  view.focus(life.campDir(), fresh ? PLANET.radius * 2.2 : PLANET.radius * 1.4);
  if (planet.cam) Object.assign(view.cam, planet.cam);
  view.mode = 'play';
  speed = planet.speed ?? 1; lastSpeed = speed || 1; paused = false;
  hud(true);
  show('play');
  const era = ERAS.find((e) => e.id === planet.era);
  $('#hudNotice').innerHTML = planet.era === 'stone'
    ? `<b>${planet.founders.map(esc).join(' and ')}</b> ${planet.founders.length === 1 ? 'has' : 'have'} made camp at the glowing light. Zoom in to find ${planet.founders.length === 1 ? 'them' : 'them'}.`
    : `<b>${era.name} start.</b> ${esc(planet.species.name)} have lived here a long time. Zoom in on the camp at the glowing light.`;
  $('#hudNotice').style.opacity = '1';
  clearTimeout(noticeT); noticeT = setTimeout(() => { $('#hudNotice').style.opacity = '0'; }, 9000);
  hintDefault();
  $('#hudFeed').hidden = !settings.feed;
  tipAt = performance.now() + 2500;
  saveAt = performance.now() + 10000;
  store(game);
}

/* The people: life.js runs them (habits, no AI), creatures.js draws them, their camp and the land around it. */
// with minds on, thoughts come from the cloud (Ludo's Worker) and fall back to local; ?minds=local keeps them local
const mindsMode = () => (settings.minds === 'off' ? 'off' : new URLSearchParams(location.search).get('minds') === 'local' ? 'local' : 'cloud');
let minds = null;
let terrain = null, life = null, layer = null, follow = null, sel = null, offLog = null;
function startLife(t) {
  stopLife();
  lastMonth = -1;
  terrain = t;
  const era = ERAS.find((e) => e.id === planet.era);
  life = createLife({ planet, terrain, light: view.lightAt, era });
  layer = createWorldLayer(view, terrain, life, planet.species);
  fx = createGodFx({ view, terrain, canvas });
  minds = createMinds({ life, planet, mode: mindsMode() });
  // with cloud minds on, the Lorekeeper may reword a later-era people's myth and chronicle; names and facts stay
  if (mindsMode() === 'cloud' && life.lore() && life.lore().source === 'local') cloudLore(life.lore()).then((L) => { if (life && life.lore() && L.source === 'cloud') { life.state.lore = L; renderTribe(); } });
  $('#hudFeed').innerHTML = '';
  for (const e of life.log().slice(-4)) feedAdd(e, true);
  offLog = life.onLog((e) => feedAdd(e));
}
function stopLife() {
  if (offLog) offLog(); offLog = null;
  if (layer) layer.dispose();
  if (fx) fx.clear(); fx = null; cancelAim(); closePowers();
  clearBubbles(); minds = null; layer = null; life = null; follow = null; sel = null;
  $('#insp').hidden = true; closeTribe();
}

// Frame a place on the ground: the camera looks ahead and down, so step back until the spot sits in view.
function lookAt(dir, alt, back, how) {
  const c0 = view.cam, from = { lat: c0.lat, lon: c0.lon, alt: c0.alt };
  view.focus(dir, how === 'keep' ? 0 : alt);
  const t = Math.max(0, Math.min(1, Math.log(alt / 4) / Math.log(2200 / 4)));
  const tilt = (12 + 72 * t) * Math.PI / 180;
  const b = (back ?? alt / Math.tan(tilt)) / PLANET.radius, c = view.cam;
  c.lat -= b * Math.cos(c.heading);
  c.lon -= b * Math.sin(c.heading) / Math.max(0.05, Math.cos(c.lat));
  if (how === 'fly') { const to = { lat: c.lat, lon: c.lon, alt }; c.lat = from.lat; c.lon = from.lon; c.alt = from.alt; view.focus([Math.sin(from.lon) * Math.cos(from.lat), Math.sin(from.lat), Math.cos(from.lon) * Math.cos(from.lat)], from.alt); view.flyTo(to); }
}
const dirOf = (kind, id) => {
  if (kind === 'shelter') return layer.shelterDir(id);
  const r = life.rt(id); if (r) return r.prev;
  const o = kind === 'c' ? life.byId(id) : life.animals.find((a) => a.id === id);
  return o && o.dir;
};

/* ---------- event feed (bottom left) ---------- */
const FEED_TONE = { council: 'hi', trade: 'good', discovery: 'hi', build: 'hi', fire: 'hi', teach: 'hi', hunt: 'hi', death: 'bad', sick: 'bad', fight: 'bad', end: 'bad', birth: 'good', bond: 'good', grow: 'good' };
function feedAdd(e, quiet) {
  const ol = $('#hudFeed'), li = document.createElement('li');
  const y = Math.floor(e.d / 360) + 1;
  li.innerHTML = `<i class="${FEED_TONE[e.k] || ''}"></i>${esc(e.t)} <span class="sub">· year ${y}</span>`;
  li.title = 'Click to look';
  if (e.who != null) li.dataset.who = e.who;
  li.dataset.at = performance.now();
  ol.append(li);
  while (ol.children.length > 6) ol.firstElementChild.remove();
  if (!quiet && life) {
    if (e.k === 'discovery' || e.k === 'end') toast(e.t);
    award(XP_FOR[e.k] || 0);
  }
}
$('#hudFeed').addEventListener('click', (e) => {
  const li = e.target.closest('li'); if (!li || !life) return;
  const id = li.dataset.who ?? null, c = id != null && life.byId(id);
  if (c) { select({ kind: 'c', id }); lookAt(dirOf('c', id), 6, undefined, 'fly'); }
  else lookAt(life.campDir(), 26, undefined, 'fly');
});

/* ---------- your progress: XP from what your people do, levels unlock planet types and slots ---------- */
const XP_FOR = { trade: 30, discovery: 60, fire: 40, build: 25, teach: 30, hunt: 25, explore: 20, birth: 12, grow: 8, bond: 5, fight: 15 };
function award(xp) {
  if (!xp || !game) return;
  game.xp += xp;
  while (game.xp >= xpToNext(game.level)) {
    game.xp -= xpToNext(game.level); game.level++;
    const types = PLANET_TYPES.filter((t) => t.level === game.level).map((t) => t.name.toLowerCase());
    const slot = PLAYER.planetSlots.find(([lv]) => lv === game.level);
    const what = [types.length ? `${types.join(' and ')} planets unlocked` : '', slot ? `room for ${slot[1]} planets in your sky` : ''].filter(Boolean).join(', ');
    toast(`Level ${game.level}${what ? `: ${what}` : ''}`);
    audio.play('discover', 0);
  }
  hud(true);
}
let lastMonth = -1;
// Influence: a living people earns it every month, more as they grow and learn
function monthly() {
  const m = Math.floor(planet.months);
  if (m === lastMonth) return;
  if (lastMonth >= 0 && life) { const n = life.living().length; game.influence += Math.round(n / 3 + Object.keys(life.state.known).length + life.believers() / 12); if (n) award(2 + Math.floor(n / 8)); }
  lastMonth = m;
  renderPowers();
}

/* ---------- inspector (right side) ---------- */
const STAGE_WORD = { child: 'Child', adult: 'Adult', elder: 'Elder' };
const SHELTER_NAME = { leanto: 'Lean-to', pithouse: 'Pit house', longhouse: 'Longhouse', kiln: 'Kiln', granary: 'Granary', forge: 'Forge', field: 'Field', stonehouse: 'Stone house', temple: 'Temple', timberhouse: 'Timber house', keep: 'Castle keep', mill: 'Windmill', rowhouse: 'Brick terrace', factory: 'Factory', apartment: 'Apartment block', office: 'Office tower', skyscraper: 'Skyscraper' };
const SHELTER_ABOUT = {
  leanto: 'Branches leaned against a frame. Keeps off rain and wind.',
  pithouse: 'Dug into the ground with a roof of poles and turf. Warm through the cold months.',
  longhouse: 'A long timber hall with a hearth down the middle. Several families sleep here.',
  kiln: 'A clay oven that gets hot enough to harden pots and melt green stone.',
  granary: 'A store up on stilts. Grain and roots keep much longer off the damp ground.',
  forge: 'An open shed with a clay furnace and an anvil. Charcoal makes it hot enough for bronze and iron.',
  field: 'Rows of planted food. It grows best in summer and when someone weeds and waters it.',
};
const ENTERABLE = new Set(['leanto', 'pithouse', 'longhouse', 'forge', 'stonehouse', 'temple', 'timberhouse', 'keep', 'rowhouse', 'factory', 'apartment', 'office', 'skyscraper']);
const SHELTER_USE = { kiln: 'For firing pots and metal', granary: 'Keeps food from spoiling', forge: 'For working bronze and iron', field: '', temple: 'Where they gather to worship', keep: 'Seat of whoever leads them', mill: 'Grinds grain into flour', factory: 'Steam-driven workshops', office: 'Clerks, ledgers and trade', skyscraper: 'Offices stacked to the clouds' };
const WEATHER_WORD = { clear: 'Clear', cloud: 'Overcast', rain: 'Raining', storm: 'Storm', snow: 'Snowing' };
const TRUST_WORD = (t) => (t.trust >= 30 ? 'Friendly' : t.trust >= -10 ? 'Wary' : 'Hostile');
const ANIMAL = { grazer: ['Grazer', 'A shy plant-eater that moves in herds. The people hunt them for meat, hide and bone.'], wolf: ['Prowler', 'A night hunter that runs in a small pack. It stays away from fire and from groups with spears.'] };
const ANIM_WORD = { graze: 'Grazing', rest: 'Resting', sleep: 'Sleeping', walk: 'Walking', run: 'Running', idle: 'Standing still', dead: 'Dead', strike: 'Attacking' };
const meter = (label, v, bad) => `<div class="meter${bad ? ' bad' : ''}"><span>${label}</span><b><i style="width:${Math.round(Math.max(0, Math.min(1, v)) * 100)}%"></i></b></div>`;
let inspKey = '', inspT = 0;
function select(s) {
  sel = s; layer && layer.select(s);
  if (!s) { $('#insp').hidden = true; follow = null; return; }
  if (follow && (follow.kind !== s.kind || follow.id !== s.id)) follow = null;
  inspKey = ''; renderInsp(); $('#insp').hidden = false;
  tipDo('select');
}
function renderInsp() {
  if (!sel || !life) return;
  let h = '';
  const following = follow && follow.id === sel.id && follow.kind === sel.kind;
  if (sel.kind === 'c') {
    const c = life.byId(sel.id);
    if (!c) {
      const d = life.state.dead.find((x) => x.id === sel.id); if (!d) return select(null);
      h = `<button class="x" data-act="close" title="Close" aria-label="Close">×</button><h3>${esc(d.name)}</h3><p class="who">Died at ${Math.floor((d.died - d.born) / 360)}, ${esc(d.cause)}</p>`;
      if (h !== inspKey) { inspKey = h; $('#insp').innerHTML = h; }
      return;
    }
    const k = life.card(c);
    h = `<h3>${esc(k.name)}</h3><p class="who">${k.alive ? `${STAGE_WORD[k.stage] || k.stage}, ${k.age} ${k.age === 1 ? 'year' : 'years'} old` : `Died at ${k.age}`}${k.gen ? ` · generation ${k.gen + 1}` : ' · founder'}</p>`;
    if (k.alive) {
      h += `<div class="now">${esc(k.doing)}<br><span class="sub">${esc(k.mood)}</span></div>`;
      if (k.plan) h += `<p class="thought">${esc(k.plan)}</p>`;
      if (k.side) h += `<p class="thought side">${esc(k.side)}</p>`;
      h += meter('Health', k.health / 100, k.health < 40) + meter('Fed', 1 - Math.min(1, k.hunger / 10), k.hunger > 5) + meter('Unhurt', 1 - k.inj / 100, k.inj > 30) + meter('Fear', k.fear / 100, k.fear > 45);
      if (k.needs) h += meter('Belongs', k.needs.belonging / 100, k.needs.belonging < 20) + meter('Purpose', k.needs.purpose / 100, k.needs.purpose < 15);
      if (k.self?.length) h += `<h4>Thinks of themself</h4><ul class="mem">${k.self.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
    }
    const fam = [['Parents', k.parents], [k.mates.length > 1 ? 'Mates' : 'Mate', k.mates], ['Children', k.kids]].filter(([, v]) => v.length);
    if (fam.length) h += `<h4>Family</h4><ul>${fam.map(([n, v]) => `<li><span>${n}</span><span>${v.map(esc).join(', ')}</span></li>`).join('')}</ul>`;
    if (k.skills.length || k.reads || k.tactics?.length || k.speaks?.length) h += `<h4>Knows how to</h4><div class="tags">${k.reads ? '<span>Read</span>' : ''}${(k.speaks || []).map((x) => `<span title="Can talk with them in their own words">Speak with the ${esc(x)}</span>`).join('')}${(k.tactics || []).map((x) => `<span title="A way of fighting">${esc(x)}</span>`).join('')}${k.skills.map((x) => `<span title="Skill ${x.v}">${esc(x.name)}</span>`).join('')}</div>`;
    if (k.mem.length) h += `<h4>Remembers</h4><ul class="mem">${k.mem.map((m) => `<li${m.core ? ' class="core" title="Will never forget this"' : ''}><em>yr ${Math.floor(m.d / 360) + 1}</em>${esc(m.t)}</li>`).join('')}</ul>`;
    h += `<h4>Instincts</h4><ul>${k.instincts.map((x) => `<li><span>${x.name}</span><span>${x.v}</span></li>`).join('')}</ul>`;
    h += `<div class="acts">${k.alive ? `<button class="btn" data-act="follow">${following ? 'Stop following' : 'Follow'}</button>` : ''}<button class="btn" data-act="look">Look</button></div>`;
  } else if (sel.kind === 'shelter') {
    const s = life.camp.shelters[sel.id]; if (!s) return select(null);
    const nm = SHELTER_NAME[s.kind] || s.kind;
    const use = s.kind === 'field' ? `${s.tend >= 0.6 ? 'Well kept' : s.tend >= 0.3 ? 'Getting weedy' : 'Overgrown'}` : s.cap ? `Sleeps ${s.cap}` : SHELTER_USE[s.kind] || '';
    h = `<h3>${nm}</h3><p class="who">${s.prog >= 1 ? use : `${Math.round(s.prog * 100)}% ${s.kind === 'field' ? 'cleared' : 'built'}`}</p>`;
    h += `<p class="small">${SHELTER_ABOUT[s.kind] || ''}</p>`;
    h += `<div class="acts">${ENTERABLE.has(s.kind) && s.prog >= 0.5 ? '<button class="btn primary" data-act="inside">Go inside</button>' : ''}<button class="btn" data-act="look">Look</button></div>`;
  } else {
    const a = life.animals.find((x) => x.id === sel.id); if (!a) return select(null);
    if (a.k === 'stranger') {
      const t = life.tribeOf(a.tribe), p = life.parties().find((x) => x.id === a.party), r = life.rt(a.id);
      const why = !p ? '' : p.phase === 'raid' || (p.intent === 'raid' && p.phase !== 'come') ? 'Raiding the camp' : p.phase === 'meet' ? 'Waiting to trade' : p.phase === 'leave' ? 'Heading home' : 'Coming closer';
      h = `<h3>Stranger</h3><p class="who">${a.hp > 0 ? why || ANIM_WORD[r?.anim] || 'Standing' : 'Dead'}</p>`;
      if (t) h += `<p class="small">One of the ${esc(t.name)}, a band living to the ${esc(life.dirWord(t.home))}. Your people understand ${t.learned.length} of their words.</p><ul><li><span>Feeling toward you</span><span>${TRUST_WORD(t)}</span></li><li><span>Visits</span><span>${t.met}</span></li><li><span>Trades / raids</span><span>${t.trades} / ${t.raids}</span></li></ul>`;
      if (a.hp > 0) h += `<div class="acts"><button class="btn" data-act="follow">${following ? 'Stop following' : 'Follow'}</button></div>`;
      h = `<button class="x" data-act="close" title="Close" aria-label="Close">×</button>` + h;
      $('#insp').innerHTML = h; return;
    }
    const [nm, blurb] = ANIMAL[a.k] || [a.k, ''], r = life.rt(a.id);
    h = `<h3>${nm}</h3><p class="who">${a.hp > 0 ? ANIM_WORD[r?.anim] || 'Wandering' : 'Dead'}</p><p class="small">${blurb}</p>`;
    if (a.hp > 0) h += `<div class="acts"><button class="btn" data-act="follow">${following ? 'Stop following' : 'Follow'}</button></div>`;
  }
  h = `<button class="x" data-act="close" title="Close" aria-label="Close">×</button>` + h;
  if (h !== inspKey) { inspKey = h; $('#insp').innerHTML = h; }
}
$('#insp').addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]'); if (!b || !sel) return;
  const act = b.dataset.act, d = dirOf(sel.kind, sel.id);
  if (act === 'close') select(null);
  else if (act === 'follow') { follow = follow && follow.id === sel.id ? null : { ...sel }; if (follow && view.cam.alt > 40) lookAt(d, 8, undefined, 'fly'); renderInsp(); }
  else if (act === 'look' && d) lookAt(d, sel.kind === 'shelter' ? 14 : 5, undefined, 'fly');
  else if (act === 'inside' && d) { follow = null; lookAt(d, 1.5, 1.6, 'fly'); tipDo('inside'); }
});

function hintDefault() { $('#hudHint').textContent = matchMedia('(pointer:coarse)').matches ? '' : 'Click someone to see them · Drag to move · Scroll to zoom · Right-drag to turn · T people · G powers · H camp · Space pause'; }
/* ---------- powers: what the player can do to the planet, paid in Influence ---------- */
const POWERS = [
  { id: 'rain', name: 'Rain', cost: 20, says: 'Rain over the fields. Crops grow better.' },
  { id: 'drought', name: 'Dry spell', cost: 20, says: 'Keep the rain away for a few months.' },
  { id: 'herd', name: 'Bless a herd', cost: 30, aim: 'the ground near a herd', says: 'New animals join the nearest grazing herd.' },
  { id: 'bolt', name: 'Lightning', cost: 40, aim: 'the ground', says: 'Strike one spot. Deadly up close.' },
  { id: 'whisper', name: 'Whisper an idea', cost: 60, step: 40, aim: 'a person', says: 'Someone wakes up knowing their next discovery.' },
  { id: 'quake', name: 'Earthquake', cost: 120, aim: 'the ground', says: 'Shake the land. Buildings near it may crack.' },
  { id: 'meteor', name: 'Falling star', cost: 150, aim: 'the ground', says: 'A star falls where you point. Kills everything close, leaves iron.' },
];
let fx = null, aim = null;
const powerCost = (p) => p.cost + (p.step ? p.step * (life ? life.whispers() : 0) : 0);
function renderPowers() {
  if (!life || $('#powers').hidden) return;
  const b = life.believers(), f = life.faith();
  let h = `<button class="x" data-act="close" title="Close (G)" aria-label="Close">×</button><h3>Your hand</h3>`;
  h += `<p class="who">${game.influence} Influence${f ? ` · ${b} believe in ${esc(f.name)}` : ''}</p>`;
  h += `<ul class="plist">${POWERS.map((p) => { const c = powerCost(p), off = c > game.influence; return `<li><button data-power="${p.id}" ${off ? 'aria-disabled="true" class="off"' : ''}><b>${p.name}</b><span>${c}</span><em>${p.says}</em></button></li>`; }).join('')}</ul>`;
  h += `<p class="small">What they see you do, they remember. Strange things make believers, and believers bring more Influence.</p>`;
  $('#powers').innerHTML = h;
}
function openPowers() { if (!life) return; closeTribe(); $('#powers').hidden = false; $('#s-play').classList.add('powers-open'); $('#hudPowers').classList.add('on'); renderPowers(); }
function closePowers() { $('#powers').hidden = true; $('#s-play').classList.remove('powers-open'); $('#hudPowers').classList.remove('on'); }
const togglePowers = () => ($('#powers').hidden ? openPowers() : closePowers());
$('#hudPowers').addEventListener('click', togglePowers);
$('#powers').addEventListener('click', (e) => {
  if (e.target.closest('[data-act="close"]')) return closePowers();
  const b = e.target.closest('[data-power]'); if (!b || !life) return;
  const p = POWERS.find((x) => x.id === b.dataset.power);
  if (powerCost(p) > game.influence) return toast(`${p.name} needs ${powerCost(p)} Influence. You have ${game.influence}.`);
  if (!p.aim) return cast(p, life.campDir());
  aim = p; closePowers(); canvas.classList.add('aiming');
  $('#hudHint').textContent = `Click ${p.aim} for ${p.name} · Right-click or Esc to cancel`;
});
function cancelAim() { if (!aim) return; aim = null; canvas.classList.remove('aiming'); hintDefault(); }
function aimAt(nx, ny) {
  const p = aim; if (!p || !life) return cancelAim();
  let who = null, dir = null;
  if (p.id === 'whisper') { const hit = layer.pick(nx, ny); if (hit && hit.kind === 'c') { who = hit.id; dir = life.byId(who).dir; } }
  if (!dir) dir = groundUnder(view, terrain, nx, ny, PLANET.radius);
  if (!dir) return toast('Point at the planet.');
  if (p.id === 'whisper' && !who) return toast('Click a person to whisper to.');
  cancelAim();
  cast(p, dir, who);
}
function cast(p, dir, who) {
  const c = powerCost(p);
  if (c > game.influence) return toast(`${p.name} needs ${c} Influence.`);
  const res = life.godAct(p.id, dir, who);
  if (!res.ok) return toast(res.text);
  game.influence -= c;
  toast(res.text); hud(true); renderPowers();
}
/* ---------- tribe panel (left) ---------- */
let tribeT = 0;
function openTribe() { if (!life) return; $('#tribe').hidden = false; $('#s-play').classList.add('tribe-open'); $('#hudTribe').classList.add('on'); renderTribe(); tipDo('tribe'); }
function closeTribe() { $('#tribe').hidden = true; $('#s-play').classList.remove('tribe-open'); $('#hudTribe').classList.remove('on'); }
const toggleTribe = () => ($('#tribe').hidden ? openTribe() : closeTribe());
$('#hudTribe').addEventListener('click', toggleTribe);
$('#tribe').addEventListener('click', (e) => {
  if (e.target.closest('[data-act="close"]')) return closeTribe();
  const w = e.target.closest('[data-who]'); if (w && life) { const id = w.dataset.who; select({ kind: 'c', id }); lookAt(dirOf('c', id), 6, undefined, 'fly'); }
});
function renderTribe() {
  if (!life || $('#tribe').hidden) return;
  const t = life.tribe(), sp = planet.species;
  const stores = Object.entries(t.stores).filter(([, v]) => v >= 1).sort((a, b) => b[1] - a[1]);
  const items = Object.entries(t.items).filter(([, v]) => v > 0);
  const G = t.gate, gate = [['Make fire', G.fire], ['Fire clay into pots', G.pot], ['Build a kiln', G.kiln], ['Melt the first metal', G.metal], ['Grow to 80 people', G.pop]];
  const people = life.living().slice().sort((a, b) => a.id - b.id);
  const ITEM = { flake: 'Stone flakes', point: 'Stone points', cord: 'Cord', spear: 'Spears', clothing: 'Hide clothing', pot: 'Pots', copper: 'Copper', bronze: 'Bronze', charcoal: 'Charcoal', iron: 'Iron', steel: 'Steel', coins: 'Coins', brick: 'Bricks', concrete: 'Concrete' };
  let h = `<button class="x" data-act="close" title="Close (T)" aria-label="Close">×</button><h3>${esc(sp.name)}</h3><p class="who">${esc(t.traits || '')}</p>`;
  h += `<div class="nums"><div><b>${t.pop}</b><span>alive</span></div><div><b>${t.born}</b><span>born</span></div><div><b>${t.died}</b><span>died</span></div></div>`;
  h += `<ul><li><span>Food</span><span>${t.foodDays >= 60 ? 'Plenty' : `${t.foodDays} days`}</span></li><li><span>Fire</span><span>${t.fire ? 'Burning' : 'Out'}</span></li>`;
  h += `<li><span>Shelter</span><span>${t.shelterCap ? `Room for ${t.shelterCap}` : 'None yet'}</span></li><li><span>Children / elders</span><span>${t.kids} / ${t.elders}</span></li>`;
  h += `<li><span>Camp air</span><span>${t.temp}°</span></li><li><span>Places known</span><span>${t.sites} of ${t.sitesAll}</span></li></ul>`;
  h += `<h4>They know how to</h4><div class="tags">${t.known.map((k) => `<span>${esc(k)}</span>`).join('')}${t.unknown ? `<span class="off">${t.unknown} more to find</span>` : ''}</div>`;
  if (stores.length) h += `<h4>In the camp</h4><ul>${stores.map(([k, v]) => `<li><span>${RES_NAMES[k] || k}</span><span>${v}</span></li>`).join('')}${items.map(([k, v]) => `<li><span>${ITEM[k] || k}</span><span>${v}</span></li>`).join('')}</ul>`;
  const [roadName, road0] = t.road || ['The way to the Bronze Age', gate];
  const road1 = t.readers ? [...road0, [`1 in 10 adults can read (${t.readers.have} of ${t.readers.need} needed)`, t.readers.have >= t.readers.need]] : road0;
  const road = t.ageWait ? [...road1, [`${t.ageWait.need} years in this age (${Math.min(t.ageWait.have, t.ageWait.need)} so far)`, t.ageWait.have >= t.ageWait.need]] : road1;
  h += `<h4>${roadName}</h4><ul class="gate">${road.map(([n, ok]) => `<li class="${ok ? 'ok' : ''}"><span>${n}</span><span>${ok ? 'Done' : ''}</span></li>`).join('')}</ul>`;
  const cn = life.council();
  if (cn && cn.focus) h += `<p class="small">This season the elders want effort put into ${{ food: 'food', build: 'building', craft: 'making things', explore: 'exploring', kin: 'the young and each other' }[cn.focus]}.</p>`;
  const sp2 = t.spirit;
  if (sp2) {
    const rows = [];
    if (sp2.path) rows.push(['Way of life', sp2.path]);
    if (sp2.faith) rows.push([sp2.faith.religion ? 'Faith' : 'New belief', `${sp2.faith.name}, ${sp2.faith.share}% believe`]);
    else if (sp2.wonders) rows.push(['Belief', 'Wondering at things they saw']);
    if (sp2.faith && sp2.faith.sacred.length) rows.push(['Sacred places', sp2.faith.sacred.slice(0, 3).join(', ')]);
    rows.push(['Sick right now', sp2.sick ? `${sp2.sick}${sp2.plague ? ', plague' : ''}` : 'Nobody']);
    if (sp2.healers) rows.push(['Healers', String(sp2.healers)]);
    if (sp2.medicine.length) rows.push(['Medicine', sp2.medicine.join(', ')]);
    h += `<h4>Belief and health</h4><ul>${rows.map(([a, b]) => `<li><span>${esc(a)}</span><span>${esc(b)}</span></li>`).join('')}</ul>`;
  }
  h += loreHtml(life.lore());
  const tribes = life.tribes();
  if (tribes.length) h += `<h4>Neighbours</h4><ul>${tribes.map((x) => `<li><span>The ${esc(x.name)}, ${esc(life.dirWord(x.home))}</span><span>${x.met ? `${TRUST_WORD(x)} · ${x.trades} trades, ${x.raids} raids` : 'Not met yet'}</span></li>`).join('')}</ul>`;
  h += `<h4>People</h4><ul>${people.slice(0, 80).map((c) => `<li data-who="${c.id}" style="cursor:pointer"><span>${esc(c.name)}</span><span>${esc(life.doing(c).split(',')[0])}</span></li>`).join('')}</ul>${people.length > 80 ? `<p class="small">and ${people.length - 80} more</p>` : ''}`;
  if (t.words.length) h += `<h4>Words they share</h4><p class="words">${t.words.slice(0, 24).map(([w]) => esc(w)).join(' · ')}</p>`;
  $('#tribe').innerHTML = h;
}

// what the Lorekeeper wrote about a later-era people: who they are, what they believe, how they got here
let chronOpen = false;
function loreHtml(L) {
  if (!L) return '';
  const ago = (n) => (n >= 1000 ? `${n.toLocaleString('en-US')} years ago` : `${n} years ago`);
  let h = `<h4>The ${esc(L.people)} of ${esc(L.town)}</h4><p class="small">${esc(L.myth)}</p><p class="small">${esc(L.belief)}</p>`;
  h += `<ul>${L.gov ? `<li><span>Governed by</span><span>${esc(L.gov)}</span></li>` : ''}<li><span>They value</span><span>${esc(L.values[0])}</span></li><li><span>And</span><span>${esc(L.values[1])}</span></li></ul>`;
  h += `<p class="small">${L.customs.map(esc).join(' ')}</p>`;
  if (L.places.length) h += `<p class="small">Around town: ${L.places.map((p) => esc(p.name)).join(', ')}, and the river ${esc(L.river.replace(/^the /, ''))}.</p>`;
  h += `<details class="chron"${chronOpen ? ' open' : ''}><summary>Chronicle, ${L.chronicle.length} entries</summary><ol>${L.chronicle.map((c) => `<li><b>${ago(c.ago)}</b> ${esc(c.text)}</li>`).join('')}</ol></details>`;
  return h;
}
document.addEventListener('toggle', (e) => { if (e.target.classList && e.target.classList.contains('chron')) chronOpen = e.target.open; }, true);

/* ---------- tips: one at a time, each clears when the player does it ---------- */
const TIPS = [
  { id: 'zoom', text: 'Scroll to zoom in on the camp. Drag to look around.', done: () => view.cam.alt < 300 },
  { id: 'select', text: 'Click one of your people to see who they are and what they are doing.' },
  { id: 'tribe', text: 'Press People, or T, to see how the whole tribe is doing.' },
  { id: 'speed', text: 'Space pauses. The speed buttons, or 1, 2 and 3, make time run faster.', done: () => speed >= 2 },
  { id: 'inside', text: 'Click a shelter, then Go inside to look around in it.', when: () => life && life.camp.shelters.some((s) => ENTERABLE.has(s.kind) && s.prog >= 0.5) },
  { id: 'powers', text: 'Belief earns Influence. Press Powers, or G, to spend it on the planet. Menu, then How to play, has the rest.', when: () => (game?.influence || 0) >= 20 },
];
let tipDone = (() => { try { return Number(localStorage.getItem('ee.tips') || 0); } catch { return 0; } })(), tipAt = 0, tipShown = -1;
function tipDo(id) { const i = TIPS.findIndex((t) => t.id === id); if (i === tipDone) tipNext(); }
function tipNext() { tipDone++; try { localStorage.setItem('ee.tips', String(tipDone)); } catch {} $('#hudTip').hidden = true; tipShown = -1; tipAt = performance.now() + 4000; }
$('#hudTipNext').addEventListener('click', tipNext);
function tips(now) {
  if (!settings.tips || tipDone >= TIPS.length || now < tipAt) { if (!settings.tips) $('#hudTip').hidden = true; return; }
  const t = TIPS[tipDone];
  if (t.done && t.done()) return tipNext();
  if (t.when && !t.when()) { $('#hudTip').hidden = true; return; }
  if (tipShown !== tipDone) { tipShown = tipDone; $('#hudTipText').textContent = t.text; $('#hudTip').hidden = false; }
}

function persist() {
  if (!planet || !game) return;
  planet.sunPhase = view.sunPhase; planet.speed = speed;
  planet.cam = { lat: view.cam.lat, lon: view.cam.lon, heading: view.cam.heading, alt: view.cam.alt };
  if (life) planet.summary = { pop: life.living().length, age: life.ageName() };
  store(game);
}
// Save, and if this browser's storage is full, trim old memories and logs on every planet and try once more
let saveWarned = false;
function store(g) {
  if (saveGame(g)) return true;
  for (const p of g.planets) {
    const L = p.life; if (!L) continue;
    for (const c of L.creatures || []) if (c.mem && c.mem.length > 10) c.mem = c.mem.slice(-10);
    if (L.log && L.log.length > 80) L.log = L.log.slice(-80);
    if (L.dead && L.dead.length > 60) L.dead = L.dead.slice(-60);
  }
  if (saveGame(g)) return true;
  if (!saveWarned) { saveWarned = true; toast("Couldn't save: this browser's storage is full. Export your game from the sky to keep it."); }
  return false;
}
function leavePlanet(to) { persist(); stopLife(); $('#pause').hidden = true; $('#hudTip').hidden = true; paused = false; to === 'title' ? title() : openSky(game.id); }

function setSpeed(s) { if (s) lastSpeed = s; speed = s; hud(true); }
$('#hudSpeeds').addEventListener('click', (e) => { const b = e.target.closest('[data-speed]'); if (b) setSpeed(Number(b.dataset.speed)); });

let hudKey = '';
/* ---------- speech bubbles: words in the speaker's own tongue, what they mean underneath ---------- */
const bubbles = new Map(), _bv = new THREE.Vector3();
function sayBubble(x, eye, now) {
  if (!settings.bubbles) return;
  if (view.cam.alt > 90) return;
  const g = terrain.groundAt(x.dir[0], x.dir[1], x.dir[2]);
  if (Math.hypot(eye.x - x.dir[0] * g, eye.y - x.dir[1] * g, eye.z - x.dir[2] * g) > 70) return;
  let b = bubbles.get(x.who);
  if (!b) {
    if (bubbles.size >= 8) { const [k, old] = [...bubbles.entries()].sort((p, q) => p[1].until - q[1].until)[0]; old.el.remove(); bubbles.delete(k); }
    b = { el: document.createElement('div') }; b.el.className = 'bubble'; $('#bubbles').append(b.el); bubbles.set(x.who, b);
  }
  b.el.classList.toggle('them', !!x.tribe); b.el.classList.remove('fade');
  b.el.innerHTML = `${esc(x.text)}<i>${x.mean === '?' || /^\?(, \?)*$/.test(x.mean) ? 'Words they don\u2019t know yet' : esc(x.mean)}</i>`;
  b.until = now + 3400;
}
function moveBubbles(now) {
  for (const [who, b] of bubbles) {
    const d = dirOf(who.startsWith('a') ? 'a' : 'c', who);
    if (!d || now > b.until + 500 || view.cam.alt > 90) { b.el.remove(); bubbles.delete(who); continue; }
    if (now > b.until) b.el.classList.add('fade');
    const g = terrain.groundAt(d[0], d[1], d[2]) + 2.15;
    _bv.set(d[0] * g, d[1] * g, d[2] * g).project(view.camera);
    if (_bv.z > 1 || Math.abs(_bv.x) > 1.1 || Math.abs(_bv.y) > 1.1) { b.el.style.visibility = 'hidden'; continue; }
    b.el.style.visibility = '';
    b.el.style.left = ((_bv.x + 1) / 2 * innerWidth).toFixed(1) + 'px'; b.el.style.top = ((1 - _bv.y) / 2 * innerHeight).toFixed(1) + 'px';
  }
}
function clearBubbles() { for (const b of bubbles.values()) b.el.remove(); bubbles.clear(); }

function hud(force) {
  if (!planet) return;
  const m = planet.months, year = Math.floor(m / 12) + 1, month = Math.floor(m % 12);
  const lightNow = view.daylight();
  const key = `${year}|${month}|${speed}|${lightNow > 0.05 ? 'd' : lightNow < -0.05 ? 'n' : 't'}|${paused}|${game.level}|${game.xp}|${life ? life.weather() + life.age() : ''}`;
  if (key === hudKey && !force) return;
  hudKey = key;
  const era = ERAS.find((e) => e.id === planet.era), T = typeOf(planet.type);
  $('#hudEra').textContent = life ? `${life.ageName()} · ${life.settlement()}${life.placeName() ? ` of ${life.placeName()}` : ''} · ${T.name}` : `${era.name} · ${T.name}`;
  $('#hudName').textContent = planet.name;
  $('#hudSpecies').textContent = `${planet.species.name} · Level ${game.level}, ${game.xp} of ${xpToNext(game.level)} XP · ${game.influence} Influence`;
  $('#hudDate').textContent = `Year ${year}, ${SEASONS[Math.floor(month / 3)]}`;
  $('#hudTime').textContent = `Month ${month + 1} of 12 · ${life ? WEATHER_WORD[life.weather()] + ' · ' : ''}${lightNow > 0.05 ? 'Daylight' : lightNow < -0.05 ? 'Night' : 'Twilight'} where you are`;
  for (const b of document.querySelectorAll('#hudSpeeds [data-speed]')) b.classList.toggle('on', Number(b.dataset.speed) === (paused ? 0 : speed));
}

function openPause() { if (screen !== 'play') return; paused = true; $('#pause').hidden = false; hud(true); requestAnimationFrame(() => $('#pResume').focus()); persist(); }
function closePause() { paused = false; $('#pause').hidden = true; hud(true); }
$('#hudMenu').addEventListener('click', openPause);

// Over the camp, low enough to see people around the fire
function goHome() {
  follow = null;
  const d = life ? life.campDir() : planet.landing, l = Math.hypot(...d);
  lookAt([d[0] / l, d[1] / l, d[2] / l], 26, undefined, 'fly');
}
// On-screen camera buttons: click for a step, hold to keep going
const camHold = new Set();
const camStep = { in: () => view.zoom(0.7), out: () => view.zoom(1 / 0.7), left: () => view.turn(0.26), right: () => view.turn(-0.26), home: goHome };
$('#camCtl').addEventListener('pointerdown', (e) => { const b = e.target.closest('[data-cam]'); if (!b) return; e.preventDefault(); camStep[b.dataset.cam](); if (b.dataset.cam !== 'home') { camHold.add(b.dataset.cam); camHoldAt = performance.now() + 350; } });
let camHoldAt = 0;
addEventListener('pointerup', () => camHold.clear()); addEventListener('blur', () => camHold.clear());
const fmtAlt = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km up` : `${Math.round(m)} m up`);
$('#pResume').addEventListener('click', closePause);
$('#pHome').addEventListener('click', () => { goHome(); closePause(); });
$('#pSettings').addEventListener('click', () => openSettings('play'));
$('#pHelp').addEventListener('click', () => openHelp('play'));
$('#pSky').addEventListener('click', () => leavePlanet('sky'));
// Abandoning frees the slot. Two clicks, so it can't happen by accident.
$('#pAbandon').addEventListener('click', (e) => {
  const b = e.currentTarget;
  if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = `Click again to abandon ${planet.name} for good`; b.classList.add('danger'); setTimeout(() => { delete b.dataset.sure; b.textContent = 'Abandon this planet'; b.classList.remove('danger'); }, 4000); return; }
  delete b.dataset.sure; b.textContent = 'Abandon this planet'; b.classList.remove('danger');
  const id = planet.id, nm = planet.name;
  stopLife(); $('#pause').hidden = true; $('#hudTip').hidden = true; paused = false;
  game.planets = game.planets.filter((p) => p.id !== id); if (game.focus === id) game.focus = null;
  planet = null; store(game); openSky(game.id); toast(`${nm} abandoned`);
});
$('#pTitle').addEventListener('click', () => leavePlanet('title'));
backs.play = () => ($('#pause').hidden ? openPause() : closePause());
backs.loading = () => {};
addEventListener('ludo-pause', () => { if (screen === 'play' && $('#pause').hidden) openPause(); });
addEventListener('pagehide', persist);
addEventListener('visibilitychange', () => { if (document.hidden) persist(); });

/* ---------- planet controls: mouse, touch, keyboard ---------- */
const canvas = $('#view');
const pointers = new Map();
let pinch = 0;
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
let downAt = null;
canvas.addEventListener('pointerdown', (e) => { if (screen !== 'play' || paused) return; canvas.classList.add('grabbing'); canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, b: e.button, shift: e.shiftKey }); pinch = 0; downAt = pointers.size === 1 ? { x: e.clientX, y: e.clientY, b: e.button, t: performance.now() } : null; });
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinch) view.zoom(pinch / d); pinch = d; return;
  }
  const h = canvas.clientHeight || innerHeight;
  if (downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 5) downAt = null;
  if (downAt) return;   // still might be a click
  if (p.b === 2 || p.shift) view.turn(-dx * 0.006);
  else { view.move(-dx / h * 1.1, dy / h * 1.1); follow = null; }
});
const lift = (e) => { pointers.delete(e.pointerId); pinch = 0; if (!pointers.size) canvas.classList.remove('grabbing'); };
canvas.addEventListener('pointerup', (e) => {
  const d = downAt; downAt = null; lift(e);
  if (aim && d && d.b === 2) return cancelAim();
  if (!d || d.b !== 0 || !layer || performance.now() - d.t > 600) return;
  const r = canvas.getBoundingClientRect();
  if (aim) { aimAt(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); return; }
  const hit = layer.pick(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  if (hit) select(hit.kind === 'shelter' ? { kind: 'shelter', id: hit.index } : { kind: hit.kind, id: hit.id });
  else if (sel) select(null);
});
canvas.addEventListener('pointercancel', (e) => { downAt = null; lift(e); });
canvas.addEventListener('wheel', (e) => { if (screen !== 'play' || paused) return; e.preventDefault(); const k = e.ctrlKey ? 0.012 : e.deltaMode === 1 ? 0.05 : 0.0018; view.zoom(Math.exp(Math.max(-1, Math.min(1, e.deltaY * k)))); }, { passive: false });

const held = new Set();
let showStats = false;
addEventListener('keydown', (e) => {
  const typing = e.target.matches && e.target.matches('input:not([type=range])');
  if (e.key === 'Escape') { e.preventDefault(); if (aim) return cancelAim(); if (!$('#powers').hidden) return closePowers(); if (backs[screen]) backs[screen](); return; }
  if (screen === 'play' && !paused) {
    held.add(e.code);
    if (e.code === 'Space') { e.preventDefault(); setSpeed(speed ? 0 : lastSpeed); }
    else if (e.code === 'Digit1') setSpeed(1); else if (e.code === 'Digit2') setSpeed(2); else if (e.code === 'Digit3') setSpeed(4);
    else if (e.code === 'KeyH') goHome();
    else if (e.code === 'KeyT') toggleTribe();
    else if (e.code === 'KeyG') togglePowers();
    else if (e.code === 'KeyX' && sel) select(null);
    else if (e.code === 'KeyI') { showStats = !showStats; $('#hudStats').hidden = !showStats; }
    if (/^(Arrow|Key[WASDQERF]|Space)/.test(e.code)) e.preventDefault();
    return;
  }
  if (typing && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;
  const dirs = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
  if (dirs[e.key]) { e.preventDefault(); navigate(activeRoot(), ...dirs[e.key]); }
});
addEventListener('keyup', (e) => held.delete(e.code));
addEventListener('blur', () => held.clear());
const activeRoot = () => (screen === 'play' ? $('#pause') : $(`[data-screen="${screen}"]`));

/* ---------- loop: LGE's fixed clock. Simulation ticks at 10 Hz (design doc), rendering interpolates ---------- */
function tick(dt) {
  if (screen !== 'play' || !planet || paused) return;
  if (speed) {
    planet.months += (dt * speed) / TIME.monthSeconds;
    view.setSun((view.sunPhase + (dt * speed) / TIME.daySeconds) % 1);
    view.setSeason(planet.months || 0, planet.type);
  }
  if (life) { life.tick(dt, speed); monthly(); }
}

let last = performance.now();
function draw(alpha) {
  const now = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const pad = readPad(now);
  if (pad) {
    const inPlay = screen === 'play' && !paused;
    if (pad.start && screen === 'play') backs.play();
    else if (pad.bk) { if (backs[screen]) backs[screen](); }
    else if (!inPlay) {
      if (pad.nav) navigate(activeRoot(), pad.nav === 'l' ? -1 : pad.nav === 'r' ? 1 : 0, pad.nav === 'u' ? -1 : pad.nav === 'd' ? 1 : 0);
      if (pad.a && document.activeElement && activeRoot().contains(document.activeElement)) document.activeElement.click();
    } else {
      view.move(pad.lx * dt * 0.9, -pad.ly * dt * 0.9);
      view.turn(-pad.rx * dt * 1.8);
      view.zoom(Math.exp((pad.ry + pad.lt - pad.rt) * dt * 1.6));
      if (pad.y) goHome();
      if (pad.rb) setSpeed(speed === 0 ? 1 : Math.min(4, speed * 2));
      if (pad.lb) setSpeed(speed <= 1 ? 0 : speed / 2);
    }
  }
  if (screen === 'play' && planet) {
    if (!paused) {
      const k = dt * 0.9, has = (c) => held.has(c);
      const mx = (has('KeyD') || has('ArrowRight')) - (has('KeyA') || has('ArrowLeft'));
      const my = (has('KeyW') || has('ArrowUp')) - (has('KeyS') || has('ArrowDown'));
      if (mx || my) view.move(mx * k, my * k);
      if (has('KeyQ')) view.turn(dt * 1.5); if (has('KeyE')) view.turn(-dt * 1.5);
      if (has('KeyR') || has('Equal')) view.zoom(Math.exp(-dt * 1.6)); if (has('KeyF') || has('Minus')) view.zoom(Math.exp(dt * 1.6));
    }
    if (camHold.size && now > camHoldAt) for (const c of camHold) ({ in: () => view.zoom(Math.exp(-dt * 1.8)), out: () => view.zoom(Math.exp(dt * 1.8)), left: () => view.turn(dt * 1.5), right: () => view.turn(-dt * 1.5) })[c]();
    canvas.classList.toggle('grab', !paused);
    const altText = fmtAlt(view.cam.alt); if ($('#camAlt').textContent !== altText) $('#camAlt').textContent = altText;
    if (follow && life && !paused && !view.flying) { const d = dirOf(follow.kind, follow.id); if (d) lookAt(d, view.cam.alt, undefined, 'keep'); else follow = null; }
    if (layer) {
      const eye = view.eye();
      layer.update(paused || !speed ? 1 : alpha, paused ? 0 : dt, eye, view.cam.alt);
      // sounds from the sim, quieter with distance from the camera
      const ev = life.events;
      if (fx) fx.update(paused ? 0 : dt);
      for (const x of ev) { if (x.k === 'say') { sayBubble(x, eye, now); continue; } if (fx) { if (x.k === 'thunder') fx.bolt(x.dir); else if (x.k === 'meteor') fx.meteor(x.dir); else if (x.k === 'quake') fx.shake(2.2, 6); } const g = terrain.groundAt(x.dir[0], x.dir[1], x.dir[2]); const dd = Math.hypot(eye.x - x.dir[0] * g, eye.y - x.dir[1] * g, eye.z - x.dir[2] * g); audio.play(x.k, dd, x); }
      ev.length = 0;
      moveBubbles(now);
      if (minds && !paused) minds.tick(dt, speed);
      const cd = life.campDir(), cg = terrain.groundAt(cd[0], cd[1], cd[2]);
      const el = eye.length() || 1;
      audio.ambience(dt, { alt: view.cam.alt, night: view.lightAt([eye.x / el, eye.y / el, eye.z / el]) < -0.06, fireDist: Math.hypot(eye.x - cd[0] * cg, eye.y - cd[1] * cg, eye.z - cd[2] * cg), fireLit: life.camp.fire.lit, rain: { rain: 1, storm: 1.6, cloud: 0, clear: 0, snow: 0 }[life.weather()] || 0, storm: life.weather() === 'storm', town: life.settlement() === 'Camp' ? 0 : ERAS.findIndex((e) => e.id === life.age()) });
      if (sel && now > inspT) { inspT = now + 400; renderInsp(); }
      if (!$('#tribe').hidden && now > tribeT) { tribeT = now + 1000; renderTribe(); }
      for (const li of $('#hudFeed').children) if (!li.classList.contains('old') && now - li.dataset.at > 20000) li.classList.add('old');
      tips(now);
    }
    hud();
    if (showStats) { const s = view.stats(); $('#hudStats').textContent = `${s.fps} fps · ${s.scale}% res · ${s.calls} draws · ${(s.tris / 1000).toFixed(0)}k tris · ${lite ? 'Lite' : 'Full'}${minds && minds.mode !== 'off' ? ` · minds ${minds.mode}: ${minds.stats.thoughts} thoughts, ${minds.stats.calls} calls (${minds.stats.cloud} cloud), ${minds.stats.chose} chose, ${life ? life.mindLed() : 0} led, ${minds.stats.rejected} held back` : ''}${life ? ` · warden ${life.wardenLog().length}` : ''}`; if (life) $('#hudStats').title = life.wardenLog().slice(-6).map((x) => `y${Math.floor(x.d / 360)}: ${x.t}`).join('\n'); }
    if (now > saveAt) { saveAt = now + 10000; persist(); }
  }
  view.frame(dt);
}

title();
createLoop({ hz: 10, maxSteps: 20, update: tick, render: draw }).start();
