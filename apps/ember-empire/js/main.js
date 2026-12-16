/* Ember & Empire, admin beta build: title, new game (blank sky), the planet maker (planet, species, founders,
   era), loading, and the planet itself with day and night. No creatures or AI yet: those are later roadmap
   phases. Screens are <section data-screen> in index.html; one is shown at a time. */
import { VERSION, TIME, PLANET_TYPES, ERAS, PATHS, PATH_LEAN_MAX, BODY_PLANS, SIZES, MEMORY, REPRODUCTION, SKIN, EYES, PATTERNS,
  SLIDERS, SLIDER_POINTS, SEASONS, SYLLABLES, PLAYER, PLANET, xpToNext, slotsFor } from './data.js';
import { createTerrain, typeOf } from './planet.js';
import { createView } from './view.js';
import { listGames, getGame, newGame, saveGame, deleteGame } from './save.js';
import { navigate, focusables, readPad } from './input.js';
import { isLite } from './quality.js';
import { rng, hashSeed } from './noise.js';
import { createLoop, SphereWorld } from '../lge/index.js';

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

const name = (r, parts = 2) => { let s = ''; for (let i = 0; i < parts; i++) s += SYLLABLES[Math.floor(r() * SYLLABLES.length)]; return s[0].toUpperCase() + s.slice(1); };

/* ---------- title ---------- */
function title() {
  view.mode = 'sky'; view.disposePlanet(); planet = null;
  const games = listGames();
  $('#btnContinue').hidden = !games.length;
  $('#btnLoad').disabled = !games.length;
  $('#btnQuit').hidden = !ludo.hosted;
  $('#buildLine').textContent = `Admin beta ${VERSION} · ${lite ? 'Lite' : 'Full'} graphics · Creatures and AI arrive in later builds`;
  show('title');
}
$('#titleMenu').addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]')?.dataset.go;
  if (go === 'continue') { const g = listGames()[0]; if (g) openSky(g.id); }
  else if (go === 'new') { $('#newName').value = `Sky of ${name(rng(Date.now()))}`; show('new'); setTimeout(() => $('#newName').select(), 30); }
  else if (go === 'load') loadList();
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
    out.push(`<button class="slot" data-planet="${p.id}"><span class="orb" style="${orbCss(T)}"></span><b>${esc(p.name)}</b><small>${T.name} · ${era.name} · Year ${Math.floor(p.months / 12) + 1}</small><small>${esc(p.species.name)}</small></button>`);
  }
  if (game.planets.length < slots) {
    const first = !game.planets.length;
    out.push(`<button class="slot new" data-make><b>${first ? 'Make your first planet' : 'Make a planet'}</b><small>${first ? 'Your sky is empty. The first planet is free, in any era.' : `Costs ${PLAYER.laterPlanetCost} Influence plus the era`}</small></button>`);
  }
  const nextSlot = PLAYER.planetSlots.find(([lv]) => lv > game.level);
  if (nextSlot) out.push(`<div class="slot locked"><b>Planet slot ${nextSlot[1]}</b><small>Unlocks at level ${nextSlot[0]}</small></div>`);
  $('#skySlots').innerHTML = out.join('');
  show('sky');
}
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
  return { name: name(r, 3), type: 'temperate', seed: String(Math.floor(r() * 899999) + 100000), species: sp, repro: 'pairs',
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
  const key = mk.type + ':' + mk.seed;
  if (key === previewKey) return;
  previewKey = key;
  clearTimeout(previewT);
  previewT = setTimeout(async () => {
    const t = createTerrain({ type: mk.type, seed: hashSeed(mk.seed) });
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
      ${cards(PLANET_TYPES.map((t) => ({ id: t.id, name: t.name, note: t.blurb, locked: t.level > game.level })), mk.type, 'type', { cls: 'two', meta: (t) => { const L = PLANET_TYPES.find((x) => x.id === t.id).level; return L > game.level ? `Unlocks at level ${L}` : ''; } })}`;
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
        <dt>Founders</dt><dd>${mk.founders.slice(0, rp.parents).map(esc).join(', ')} (${rp.name.toLowerCase()})</dd>
        <dt>Instincts</dt><dd>${SLIDERS.map((s) => `${s.name} ${mk.sliders[s.id]}`).join(' · ')}</dd>
        <dt>Era</dt><dd>${era.name}</dd>
        <dt>Path lean</dt><dd>${path ? `${path.name} +${mk.lean.weight}` : 'None'}</dd>
        <dt>Cost</dt><dd>${eraCost(era) ? eraCost(era) + ' Influence' : 'Free'}</dd>
      </dl>
      ${era.id !== 'stone' ? '<p class="sub small">In this build a later-era planet loads empty. Its written history and peoples come with the Lorekeeper in a later build.</p>' : ''}`;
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
  if (d.type) { mk.type = d.type; schedulePreview(); }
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
    months: 0, sunPhase: 0.12, landing: createTerrain({ type: mk.type, seed }).landing(), speed: 1,
  };
  game.influence -= eraCost(era);
  game.planets.push(p); game.focus = p.id;
  saveGame(game);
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
  const terrain = createTerrain({ type: planet.type, seed: hashSeed(planet.seed) });
  const t0 = performance.now();
  await view.setPlanet(terrain, { perFace: lite ? PLANET.chunksPerFace.lite : PLANET.chunksPerFace.full, beacon: planet.landing,
    onProgress: (f) => { $('#loadBar').style.width = `${Math.round(f * 92)}%`; $('#loadStep').textContent = steps[Math.min(steps.length - 1, Math.floor(f * steps.length))]; } });
  // keep the loading card up long enough to read
  await new Promise((r) => setTimeout(r, Math.max(0, 700 - (performance.now() - t0))));
  $('#loadBar').style.width = '100%';
  view.setSun(planet.sunPhase || 0);
  view.focus(planet.landing, fresh ? PLANET.radius * 2.2 : planet.camAlt || PLANET.radius * 1.4);
  if (planet.cam) Object.assign(view.cam, planet.cam);
  spawnFounders(terrain, fresh);
  view.mode = 'play';
  speed = planet.speed ?? 1; lastSpeed = speed || 1; paused = false;
  hud(true);
  show('play');
  const era = ERAS.find((e) => e.id === planet.era);
  $('#hudNotice').innerHTML = planet.era === 'stone'
    ? `<b>${planet.founders.map(esc).join(' and ')}</b> ${planet.founders.length === 1 ? 'has' : 'have'} landed at the glowing light. Creatures come to life in a later build.`
    : `<b>${era.name} start.</b> The Lorekeeper writes this planet's history and peoples in a later build.`;
  $('#hudNotice').style.opacity = '1';
  clearTimeout(noticeT); noticeT = setTimeout(() => { $('#hudNotice').style.opacity = '0'; }, 9000);
  $('#hudHint').textContent = matchMedia('(pointer:coarse)').matches ? '' : 'Drag to move · Scroll or pinch to zoom · Right-drag to turn · Keys: WASD, Q/E, R/F, Space, Esc';
  saveAt = performance.now() + 10000;
  saveGame(game);
}

/* Founders, on LGE's round-planet physics (lge/sphere.js). A new planet drops them from the sky as embers at
   the landing; they fall toward the centre, land on the terrain and settle. No minds yet. */
let world = null, actors = [];
function spawnFounders(terrain, fresh) {
  world = new SphereWorld({ groundAt: terrain.groundAt, gravity: 9.8 });
  const [lx, ly, lz] = planet.landing, n = planet.founders.length;
  const ex = lz, ez = -lx, el = Math.hypot(ex, ez) || 1;   // a sideways direction at the landing
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, off = n > 1 ? 2.5 : 0;
    const sx = lx + (ex / el) * Math.cos(a) * off / PLANET.radius, sy = ly + Math.sin(a) * off / PLANET.radius, sz = lz + (ez / el) * Math.cos(a) * off / PLANET.radius;
    const l = Math.hypot(sx, sy, sz), g = terrain.groundAt(sx / l, sy / l, sz / l) + (fresh ? 320 + i * 40 : 2);
    world.add({ x: sx / l * g, y: sy / l * g, z: sz / l * g, radius: 0.55, bounce: 0.35, drag: 0.15 });
  }
  actors = view.setActors(n);
  placeActors(1);
}
function placeActors(alpha) {
  if (!world) return;
  world.bodies.forEach((b, i) => { const m = actors[i]; if (m) m.position.set(b.px + (b.x - b.px) * alpha, b.py + (b.y - b.py) * alpha, b.pz + (b.z - b.pz) * alpha); });
}

function persist() {
  if (!planet || !game) return;
  planet.sunPhase = view.sunPhase; planet.speed = speed;
  planet.cam = { lat: view.cam.lat, lon: view.cam.lon, heading: view.cam.heading, alt: view.cam.alt };
  saveGame(game);
}
function leavePlanet(to) { persist(); world = null; $('#pause').hidden = true; paused = false; to === 'title' ? title() : openSky(game.id); }

function setSpeed(s) { if (s) lastSpeed = s; speed = s; hud(true); }
$('#hudSpeeds').addEventListener('click', (e) => { const b = e.target.closest('[data-speed]'); if (b) setSpeed(Number(b.dataset.speed)); });

let hudKey = '';
function hud(force) {
  if (!planet) return;
  const m = planet.months, year = Math.floor(m / 12) + 1, month = Math.floor(m % 12);
  const lightNow = view.daylight();
  const key = `${year}|${month}|${speed}|${lightNow > 0.05 ? 'd' : lightNow < -0.05 ? 'n' : 't'}|${paused}`;
  if (key === hudKey && !force) return;
  hudKey = key;
  const era = ERAS.find((e) => e.id === planet.era), T = typeOf(planet.type);
  $('#hudEra').textContent = `${era.name} · ${T.name}`;
  $('#hudName').textContent = planet.name;
  $('#hudSpecies').textContent = `${planet.species.name} · founders ${planet.founders.join(', ')}`;
  $('#hudDate').textContent = `Year ${year}, ${SEASONS[Math.floor(month / 3)]}`;
  $('#hudTime').textContent = `Month ${month + 1} of 12 · ${lightNow > 0.05 ? 'Daylight' : lightNow < -0.05 ? 'Night' : 'Twilight'} where you are`;
  for (const b of document.querySelectorAll('#hudSpeeds [data-speed]')) b.classList.toggle('on', Number(b.dataset.speed) === (paused ? 0 : speed));
}

function openPause() { if (screen !== 'play') return; paused = true; $('#pause').hidden = false; hud(true); requestAnimationFrame(() => $('#pResume').focus()); persist(); }
function closePause() { paused = false; $('#pause').hidden = true; hud(true); }
$('#hudMenu').addEventListener('click', openPause);

// Close to the founders: low enough to see them, looking along the ground
function goHome() {
  const b = world && world.bodies[0];
  const d = b ? [b.x, b.y, b.z] : planet.landing, l = Math.hypot(...d);
  view.focus([d[0] / l, d[1] / l, d[2] / l], 14); view.cam.heading = 0;
  view.move(0, -20 / PLANET.radius / 0.9 / ((14 + 3) / PLANET.radius));   // step back a little so they're in front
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
$('#pSky').addEventListener('click', () => leavePlanet('sky'));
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
canvas.addEventListener('pointerdown', (e) => { if (screen !== 'play' || paused) return; canvas.classList.add('grabbing'); canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, b: e.button, shift: e.shiftKey }); pinch = 0; });
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinch) view.zoom(pinch / d); pinch = d; return;
  }
  const h = canvas.clientHeight || innerHeight;
  if (p.b === 2 || p.shift) view.turn(-dx * 0.006);
  else view.move(-dx / h * 1.1, dy / h * 1.1);
});
const lift = (e) => { pointers.delete(e.pointerId); pinch = 0; if (!pointers.size) canvas.classList.remove('grabbing'); };
canvas.addEventListener('pointerup', lift); canvas.addEventListener('pointercancel', lift);
canvas.addEventListener('wheel', (e) => { if (screen !== 'play' || paused) return; e.preventDefault(); const k = e.ctrlKey ? 0.012 : e.deltaMode === 1 ? 0.05 : 0.0018; view.zoom(Math.exp(Math.max(-1, Math.min(1, e.deltaY * k)))); }, { passive: false });

const held = new Set();
let showStats = false;
addEventListener('keydown', (e) => {
  const typing = e.target.matches && e.target.matches('input:not([type=range])');
  if (e.key === 'Escape') { e.preventDefault(); if (backs[screen]) backs[screen](); return; }
  if (screen === 'play' && !paused) {
    held.add(e.code);
    if (e.code === 'Space') { e.preventDefault(); setSpeed(speed ? 0 : lastSpeed); }
    else if (e.code === 'Digit1') setSpeed(1); else if (e.code === 'Digit2') setSpeed(2); else if (e.code === 'Digit3') setSpeed(4);
    else if (e.code === 'KeyH') goHome();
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
  }
  if (world) world.step(dt);   // physics runs even while time is paused, so falling founders still land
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
    placeActors(paused ? 1 : alpha);
    hud();
    if (showStats) { const s = view.stats(); $('#hudStats').textContent = `${s.fps} fps · ${s.scale}% res · ${s.calls} draws · ${(s.tris / 1000).toFixed(0)}k tris · ${lite ? 'Lite' : 'Full'}`; }
    if (now > saveAt) { saveAt = now + 10000; persist(); }
  }
  view.frame(dt);
}

title();
createLoop({ hz: 10, maxSteps: 20, update: tick, render: draw }).start();
