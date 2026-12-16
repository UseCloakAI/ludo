/* Life on the focus planet, roadmap phases 4 to 6, with no AI at all: bodies and needs, senses, feelings,
   sickness, fights and flight, wildlife, founders and birth, aging and death, and each creature's own memories,
   skills, teaching and words. Everything here is the "Habit" tier of the design doc: cheap local choices. The
   AI Thought tier (phase 7) will sit on top of this and only steps in for big or new moments.

   Two clocks. The calendar runs at 1 real minute = 1 month and drives aging, births and the seasons. The body
   runs on the sun (one sunrise to the next, TIME.daySeconds): a meal a day, sleep at night, sickness and
   healing in days. Walks, work and fights play out in real seconds (times the speed setting). */
import { PLANET, LIFE, TIME, SYLLABLES, REPRODUCTION, SLIDERS, PATHS } from './data.js';
import { surfaceFrameAt } from './planet.js';
import { createRegistry, RECIPES, attempt, AGES, AGE_GATE, ageOfRecipe } from './matter.js';
import { shapeSpecies, describeTraits } from './species.js';
import { writeLore, makeLanguage, rng as loreRng, nameFromWords } from './lore.js';

const R = PLANET.radius;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; v[0] /= l; v[1] /= l; v[2] /= l; return v; };
const metresBetween = (a, b) => Math.acos(clamp(dot(a, b), -1, 1)) * R;
const F = { up: [0, 0, 0], east: [0, 0, 0], north: [0, 0, 0] };
// a point `east`/`north` metres from dir along the surface
function offset(dir, e, n) {
  surfaceFrameAt(dir, F);
  return norm([dir[0] + (F.east[0] * e + F.north[0] * n) / R, dir[1] + (F.east[1] * e + F.north[1] * n) / R, dir[2] + (F.east[2] * e + F.north[2] * n) / R]);
}
// move from a toward b by m metres along the great circle; returns a new array
function toward(a, b, m) {
  const d = metresBetween(a, b);
  if (d <= m || d < 1e-6) return b.slice();
  const t = m / d;
  return norm([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
}
const pick = (arr, r = Math.random) => arr[Math.floor(r() * arr.length)];
const wpick = (pairs) => { const tot = pairs.reduce((s, p) => s + Math.max(0, p[1]), 0); if (tot <= 0) return null; let x = Math.random() * tot; for (const p of pairs) { x -= Math.max(0, p[1]); if (x <= 0) return p[0]; } return pairs[pairs.length - 1][0]; };
const DAY_S = TIME.monthSeconds / 30;   // real seconds per in-game day at 1x

export const RES_NAMES = { plant: 'Plant food', meat: 'Raw meat', cooked: 'Cooked food', wood: 'Wood', branch: 'Branches', fiber: 'Fiber', tinder: 'Dry grass', flint: 'Flint', granite: 'Stone', clay: 'Clay', copperOre: 'Green stone', tinOre: 'Grey stone', ironOre: 'Red stone', sand: 'Sand', hide: 'Hides', sinew: 'Sinew', bone: 'Bone' };
const SITE_RES = {
  forest: { wood: 400, branch: 300, plant: 500, fiber: 80 },
  grass: { plant: 900, fiber: 220, tinder: 260 },
  rock: { flint: 160, granite: 260, ironOre: 90, sand: 120 },
  shore: { clay: 260, plant: 300, fiber: 60, sand: 300 },
  ore: { copperOre: 120, tinOre: 70, granite: 100 },
  claybank: { clay: 240, sand: 100, fiber: 40, plant: 120 },
};
const SITE_NAMES = { forest: 'trees', grass: 'grassland', rock: 'rocky ground', shore: 'shore', ore: 'green rock', claybank: 'clay bank' };
// what each building is: how long it takes, who it sleeps, where it goes, what it's called
const BUILD = {
  leanto: { kind: 'leanto', secs: 70, cap: 3, rad: 9, gap: 5, what: 'a lean-to' },
  pithouse: { kind: 'pithouse', secs: 240, cap: 5, rad: 15, gap: 7, what: 'a pit house' },
  longhouse: { kind: 'longhouse', secs: 360, cap: 10, rad: 20, gap: 11, what: 'a longhouse' },
  kiln: { kind: 'kiln', secs: 160, cap: 0, rad: 8, gap: 4, what: 'a kiln' },
  granary: { kind: 'granary', secs: 200, cap: 0, rad: 11, gap: 6, what: 'a granary' },
  forge: { kind: 'forge', secs: 220, cap: 0, rad: 11, gap: 6, what: 'a forge' },
  farming: { kind: 'field', secs: 80, cap: 0, rad: 44, gap: 12, what: 'a field' },
  // later ages: bigger, slower to raise, set further out so the old village stays at the heart of the town
  stonehouse: { kind: 'stonehouse', secs: 380, cap: 8, rad: 26, gap: 10, what: 'a stone house' },
  temple: { kind: 'temple', secs: 650, cap: 0, rad: 18, gap: 16, what: 'a temple', civic: (p) => 1 + Math.floor(p / 120) },
  timberhouse: { kind: 'timberhouse', secs: 360, cap: 10, rad: 30, gap: 10, what: 'a timber house' },
  keep: { kind: 'keep', secs: 900, cap: 0, rad: 40, gap: 20, what: 'a castle keep', civic: () => 1, upTo: 4 },
  mill: { kind: 'mill', secs: 480, cap: 0, rad: 56, gap: 12, what: 'a windmill', civic: (p) => 1 + Math.floor(p / 90), upTo: 5 },
  rowhouse: { kind: 'rowhouse', secs: 420, cap: 16, rad: 34, gap: 15, what: 'a brick terrace' },
  factory: { kind: 'factory', secs: 760, cap: 0, rad: 70, gap: 24, what: 'a factory', civic: (p) => 1 + Math.floor(p / 70) },
  apartment: { kind: 'apartment', secs: 700, cap: 30, rad: 40, gap: 20, what: 'an apartment block' },
  office: { kind: 'office', secs: 1000, cap: 0, rad: 30, gap: 22, what: 'an office tower', civic: (p) => 1 + Math.floor(p / 80) },
  skyscraper: { kind: 'skyscraper', secs: 1500, cap: 0, rad: 26, gap: 26, what: 'a skyscraper', civic: (p) => Math.floor(p / 100) },
};
const CIVIC = ['temple', 'keep', 'mill', 'factory', 'office', 'skyscraper'];
const BUILD_BY_KIND = Object.fromEntries(Object.values(BUILD).map((b) => [b.kind, b]));
const STAGE = { child: 'Child', adult: 'Adult', elder: 'Elder' };

export function createLife({ planet, terrain, light, era }) {
  const sp = planet.species;
  const mode = REPRODUCTION.find((r) => r.id === planet.repro) || REPRODUCTION[1];
  const seedNum = Number(String(planet.seed).replace(/\D/g, '').slice(0, 9)) || 1;
  let S = planet.life;
  const fresh = !S;
  let reg = fresh ? createRegistry(null) : createRegistry(S.reg);
  const rt = new Map();          // runtime per creature/animal (not saved)
  const events = [];             // sound and camera events for the frame, drained by the caller
  const listeners = new Set();
  const typeId = terrain.type.id;
  const h01 = (d) => terrain.height(d[0], d[1], d[2]);
  const ground = (d) => terrain.groundAt(d[0], d[1], d[2]);
  const walkable = (d) => { const h = h01(d); return !terrain.isWater(d[0], d[1], d[2], h) && h < 0.62; };

  /* ---------- world setup: camp, sites, wildlife ---------- */
  function waterDist(d) {
    if (!terrain.hasSea) return 0;
    let best = 1e9;
    for (let r = 15; r <= 240; r += 25) for (let a = 0; a < 12; a++) {
      const p = offset(d, Math.cos(a / 12 * 6.283) * r, Math.sin(a / 12 * 6.283) * r);
      if (terrain.isWater(p[0], p[1], p[2])) { best = Math.min(best, r); break; }
    }
    return best;
  }
  function findCamp(start) {
    let best = start, bestS = -1e9;
    for (let i = 0; i < 90; i++) {
      const r = i === 0 ? 0 : 30 + Math.random() * 260, a = Math.random() * 6.283;
      const d = i === 0 ? start : offset(start, Math.cos(a) * r, Math.sin(a) * r);
      const h = h01(d); if (terrain.isWater(d[0], d[1], d[2], h) || h > 0.3) continue;
      const sl = terrain.slope(d[0], d[1], d[2]);
      const w = waterDist(d), fo = terrain.forest(d[0], d[1], d[2], h);
      const s = -sl * 300 - (w > 140 ? 120 : w * 0.25) - r * 0.06 + (fo > 0.6 ? -20 : fo > 0.1 ? 8 : 0) - (w < 18 ? 40 : 0);
      if (s > bestS) { bestS = s; best = d; }
    }
    return best;
  }
  function classify(d) {
    const h = h01(d);
    if (terrain.isWater(d[0], d[1], d[2], h)) return null;
    const sl = terrain.slope(d[0], d[1], d[2]), fo = terrain.forest(d[0], d[1], d[2], h);
    if (h > 0.55) return null;
    if (sl > 0.45 || h > 0.28) return Math.random() < 0.12 ? 'ore' : 'rock';
    if (fo > 0.45) return 'forest';
    if (terrain.hasSea && h < 0.02) return 'shore';
    if (sl > 0.3) return 'rock';
    return typeId === 'desert' || typeId === 'moon' ? (Math.random() < 0.5 ? 'rock' : 'grass') : 'grass';
  }
  function makeSites(camp) {
    const sites = [], want = { forest: 4, grass: 4, rock: 3, shore: 2, ore: 1 }, have = {};
    for (let i = 0; i < 320 && sites.length < 22; i++) {
      const r = 40 + Math.pow(Math.random(), 0.8) * (i < 200 ? 520 : 1100), a = Math.random() * 6.283;
      const d = offset(camp, Math.cos(a) * r, Math.sin(a) * r), k = classify(d);
      if (!k || (have[k] || 0) >= want[k] + 2) continue;
      if (sites.some((s) => metresBetween(s.dir, d) < 60)) continue;
      have[k] = (have[k] || 0) + 1;
      sites.push({ id: sites.length, k, dir: d, res: { ...SITE_RES[k] }, max: { ...SITE_RES[k] }, known: r < 170 });
    }
    // make sure the basics exist somewhere (deserts and ice still need flint and fiber)
    for (const k of ['grass', 'rock', 'forest']) if (!sites.some((s) => s.k === k)) {
      const d = offset(camp, 60 + Math.random() * 60, (Math.random() - 0.5) * 120);
      sites.push({ id: sites.length, k, dir: d, res: { ...SITE_RES[k] }, max: { ...SITE_RES[k] }, known: true, sparse: true });
    }
    ensureDeposits(sites, camp);
    return sites;
  }
  // clay and green rock somewhere within a walk, even inland or on a moon, or the later ages can never be reached
  function ensureDeposits(sites, camp) {
    const add = (k, r) => { const a = Math.random() * 6.283, d = offset(camp, Math.cos(a) * r, Math.sin(a) * r); sites.push({ id: sites.length, k, dir: d, res: { ...SITE_RES[k] }, max: { ...SITE_RES[k] }, known: r < 170, sparse: true }); };
    if (!sites.some((s) => s.k === 'shore' || s.k === 'claybank')) add('claybank', 120 + Math.random() * 160);
    if (!sites.some((s) => s.k === 'ore')) add('ore', 260 + Math.random() * 240);
  }
  function makeWild(camp, sites) {
    const herds = [], animals = [];
    let id = 1;
    const grass = sites.filter((s) => s.k === 'grass' || s.k === 'forest');
    for (let i = 0; i < Math.min(2, grass.length) && typeId !== 'moon'; i++) {
      const home = grass[(i * 2 + 1) % grass.length];
      const n = LIFE.herdSize[0] + Math.floor(Math.random() * (LIFE.herdSize[1] - LIFE.herdSize[0] + 1));
      herds.push({ k: 'grazer', center: home.dir.slice(), cap: n + 2, regrow: 0 });
      for (let j = 0; j < n; j++) animals.push({ id: 'a' + id++, k: 'grazer', herd: i, dir: offset(home.dir, (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30), hp: 100 });
    }
    if (typeId !== 'moon') {
      const far = sites.slice().sort((a, b) => metresBetween(b.dir, camp) - metresBetween(a.dir, camp))[0];
      const den = far ? far.dir.slice() : offset(camp, 500, 200);
      const n = LIFE.packSize[0] + Math.floor(Math.random() * 2);
      herds.push({ k: 'wolf', center: den, den, cap: n, regrow: 0 });
      for (let j = 0; j < n; j++) animals.push({ id: 'a' + id++, k: 'wolf', herd: herds.length - 1, dir: offset(den, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12), hp: 100 });
    }
    return { herds, animals, nextAnimal: id };
  }

  const nameOf = (r = Math.random, parts = 2) => { let s = ''; for (let i = 0; i < parts; i++) s += SYLLABLES[Math.floor(r() * SYLLABLES.length)]; return s[0].toUpperCase() + s.slice(1); };
  const word = () => { let s = ''; const n = 2 + Math.floor(Math.random() * 2); for (let i = 0; i < n; i++) s += pick(SYLLABLES); return s.slice(0, 9); };
  // a people with a written past speaks its own tongue: names and new words come from it
  let tongue = null;
  const useLore = () => { tongue = S && S.lore ? makeLanguage(loreRng(S.lore.langSeed)) : null; };
  const personName = (r = Math.random) => (tongue ? tongue.name(r) : nameOf(r));

  // each creature's own memory, around its species' type: moves how well it recalls and teaches
  const MEMO_BASE = { short: 35, average: 50, long: 68 };
  const MEM_TEACH = { short: 0.45, average: 0.6, long: 0.7 }, MEM_KEEP = { short: 0.85, average: 0.9, long: 0.95 }, MEM_ACC = { short: 0.8, average: 0.9, long: 0.97 };
  function newCreature({ name, born, parents = [], gen = 0, sliders, dir, memo }) {
    const vary = (v) => v * (1 + (Math.random() - 0.5) * 0.1);
    const life = S.traits.lifespan * (1 + (Math.random() - 0.5) * 0.3);
    return {
      id: 'c' + S.nextId++, name, born, parents, gen, sl: { ...sliders },
      tr: { speed: vary(S.traits.speed), strength: vary(S.traits.strength), sight: vary(S.traits.sight), food: vary(S.traits.food), disease: vary(S.traits.disease), healing: vary(S.traits.healing), learning: vary(S.traits.learning), dies: life, adult: S.traits.adultAt * S.traits.lifespan },
      health: 100, hunger: 0, thirst: 0, inj: 0, sick: null, imm: {}, cold: 0,
      mood: { fear: 0, anger: 0, joy: 20, grief: 0, pride: 0, shame: 0 }, skills: {}, mem: [], bonds: {}, map: [], words: 0, mates: [],
      dir: dir.slice(), alive: true, kills: 0, made: 0, nextBirth: 0,
      sl0: { ...sliders }, memo: clamp(Math.round((memo ?? MEMO_BASE[sp.memory] ?? 50) + (Math.random() * 2 - 1) * 8), (MEMO_BASE[sp.memory] ?? 50) - 15, (MEMO_BASE[sp.memory] ?? 50) + 15), fled: 0, found: 0, taught: 0, quarrels: 0, tactics: [], heard: [], distrust: [],
    };
  }

  if (fresh) {
    const traits = shapeSpecies(sp, planet.sliders, typeId, seedNum);
    const camp = findCamp(planet.landing);
    const sites = makeSites(camp);
    const wild = makeWild(camp, sites);
    S = planet.life = {
      v: 1, traits, nextId: 1, camp: { dir: camp, fire: { lit: false }, shelters: [], stores: { plant: 60, meat: 0, cooked: 0, wood: 0, branch: 0, fiber: 0, tinder: 0, flint: 0, granite: 0, clay: 0, copperOre: 0, tinOre: 0, ironOre: 0, sand: 0, hide: 0, sinew: 0, bone: 0 }, items: {} },
      sites, herds: wild.herds, animals: wild.animals, nextAnimal: wild.nextAnimal,
      creatures: [], dead: [], bodies: [], log: [], known: {}, reg: reg.state, words: {}, outbreaks: [], lastDiscovery: 0, stats: { born: 0, died: 0 },
    };
    const startDay = planet.months * 30;
    const adultAge = traits.adultAt * traits.lifespan;
    planet.founders.forEach((n, i) => {
      const a = (i / planet.founders.length) * 6.283;
      const c = newCreature({ name: n, born: startDay - (adultAge + 0.5 + Math.random() * 2.5) * 360, sliders: planet.sliders, dir: offset(camp, Math.cos(a) * 3, Math.sin(a) * 3) });
      c.skills.flake = 45 + Math.round(Math.random() * 15);   // founders know how to knock a flake off flint
      c.mem.push({ d: startDay, t: 'Woke under a strange sky', s: 90 }); c.founder = true;
      S.creatures.push(c);
    });
    // founders start bonded to each other, and mated if the mode needs it
    for (const a of S.creatures) for (const b of S.creatures) if (a !== b) a.bonds[b.id] = 45;
    if (mode.parents > 1 && S.creatures.length >= mode.parents) {
      const g = S.creatures.slice(0, mode.parents);
      for (const c of g) c.mates = g.filter((x) => x !== c).map((x) => x.id);
    }
    { const f = attempt(reg, RECIPES[0], { known: S.known }); if (f.ok) S.known.flake = f.result.id; }
    if (era && era.id !== 'stone') seedEra(era, startDay);
    if (S.lore) logEvent(startDay, `The ${S.lore.people} of ${S.lore.town}: ${S.lore.chronicle.length ? `${S.lore.chronicle[0].ago.toLocaleString('en-US')} years since their first fire` : 'a people with a long past'}. Their story is in the People panel.`, 'camp');
    else logEvent(startDay, `${planet.founders.join(' and ')} made camp ${terrain.hasSea && waterDist(camp) < 150 ? 'near the water' : 'on open ground'}.`, 'camp');
  }
  S.reg = reg.state;
  useLore();
  // saves from before metals and fields: fill in what's new
  for (const k of Object.keys(RES_NAMES)) if (S.camp.stores[k] == null) S.camp.stores[k] = 0;
  for (const st of S.sites) for (const [k, n] of Object.entries(SITE_RES[st.k] || {})) if (st.max[k] == null) { st.max[k] = n; st.res[k] = n; }
  ensureDeposits(S.sites, S.camp.dir);
  if (!S.weather) S.weather = { k: 'clear', d: 2 };
  if (!S.age) S.age = 'stone';
  for (const c of S.creatures) { c.mood.pride ??= 0; c.mood.shame ??= 0; c.sl0 ??= { ...c.sl }; c.memo ??= MEMO_BASE[sp.memory] ?? 50; c.fled ??= 0; c.found ??= 0; c.taught ??= 0; c.quarrels ??= 0; }
  S.ageSince ??= planet.months * 30;
  // reading: a skill some have and others don't. A world that starts with writing, or an old save, gets its readers here
  if (S.known.writing && !S.creatures.some((c) => c.reads)) {
    const share = { stone: 0.3, copper: 0.3, bronze: 0.15, iron: 0.15, classical: 0.2, medieval: 0.3, industrial: 0.6, modern: 0.95 }[S.age] ?? 0.2;
    for (const c of S.creatures) if (c.alive && (c.born < planet.months * 30 - 360 * 6) && Math.random() < share) c.reads = 1;
  }
  for (const c of S.creatures) { c.tactics ??= []; c.heard ??= []; c.distrust ??= []; }
  S.tactics ??= {};
  if (!S.parties) S.parties = [];

  /* A later-era start: a settled people from the plan's era table. They know everything up to their own age,
     live in the houses of that age around the old hearth, and keep full stores. The Lorekeeper (or its local
     fallback) writes their history on top of this. */
  function seedEra(e, day) {
    const ei = Math.max(1, AGES.indexOf(e.id)), n = Math.min(110, e.pop || 40), adultAge = S.traits.adultAt * S.traits.lifespan;
    const r = Math.random;
    S.lore = writeLore({ seed: planet.seed, era: e.id, species: sp.name, sliders: planet.sliders, typeId, sites: S.sites, neighbours: ei >= 5 ? 3 : 2 });
    useLore();
    for (let i = S.creatures.length; i < n; i++) {
      const a = r() * 6.283, rad = 4 + r() * (18 + ei * 6);
      const age = i < n * 0.25 ? r() * adultAge : adultAge + r() * (S.traits.lifespan * 0.95 - adultAge);
      const sl = Object.fromEntries(SLIDERS.map((s) => [s.id, clamp(Math.round(planet.sliders[s.id] + (r() - 0.5) * 30), 0, 100)]));
      const c = newCreature({ name: personName(r), born: day - age * 360, sliders: sl, dir: offset(S.camp.dir, Math.cos(a) * rad, Math.sin(a) * rad), gen: 4 + ei * 3 + Math.floor(r() * 3) });
      S.creatures.push(c);
    }
    // what a settled people of this age already knows: every recipe of its own age and the ones before
    let knownIds = RECIPES.filter((rc) => AGES.indexOf(ageOfRecipe(rc)) <= ei).map((rc) => rc.id);
    if (e.id === 'bronze') knownIds = knownIds.filter((id) => !['charcoal', 'writing'].includes(id));
    if (e.id === 'iron' && r() < 0.5) knownIds = knownIds.filter((id) => id !== 'writing');
    for (const c of S.creatures) for (const id of knownIds) c.skills[id] = 45 + Math.round(r() * 45);
    const adults = S.creatures.filter((c) => ageOf(c, day) >= adultAge);
    for (let i = 0; i + mode.parents <= adults.length; i += mode.parents) { const g = adults.slice(i, i + mode.parents); for (const c of g) c.mates = g.filter((x) => x !== c).map((x) => x.id); }
    for (const a of S.creatures) for (const b of S.creatures) if (a !== b && r() < 0.15) a.bonds[b.id] = 20 + Math.round(r() * 40);
    for (const rc of RECIPES) if (knownIds.includes(rc.id)) { const res = attempt(reg, rc, { known: S.known, age: AGES[Math.min(ei, 4)] }); if (res.ok) S.known[rc.id] = res.result.id; }
    S.camp.fire = { lit: true };
    S.age = e.id; S.ageSince = day;
    // the town of its age: the old works by the hearth, then homes, public buildings and fields further out
    const add = (kind) => { const { ang, rad } = siteFor(kind); S.camp.shelters.push({ kind, ang, rad, prog: 1, done: true, cap: (BUILD_BY_KIND[kind] || {}).cap || 0, tend: 0.8 }); };
    add('kiln'); add('granary'); if (knownIds.includes('forge')) add('forge');
    const home = ['apartment', 'rowhouse', 'timberhouse', 'stonehouse', 'longhouse'].find((k) => knownIds.includes(k));
    const civic = { classical: ['temple'], medieval: ['temple', 'keep', 'mill'], industrial: ['temple', 'mill', 'factory', 'factory'], modern: ['temple', 'factory', 'office', 'office', 'skyscraper'] }[e.id] || [];
    for (const k of civic) add(k);
    if (ei >= 4) for (let i = 0; i < 2; i++) add(ei >= 5 ? 'stonehouse' : 'longhouse');   // the old quarter
    if (ei >= 6) add('rowhouse');
    let cap = S.camp.shelters.reduce((t, x) => t + x.cap, 0);
    while (cap < n + 6) { add(home); cap += BUILD_BY_KIND[home].cap; }
    for (let i = 0; i < Math.ceil(n / (ei >= 5 ? 9 : 6)); i++) add('field');
    const m = [1, 1, 1, 1.5, 2, 3, 4][ei];
    Object.assign(S.camp.stores, { plant: 300 * m, cooked: 100 * m, wood: 80 * m, branch: 40, fiber: 40, tinder: 20, flint: 20, granite: 20 * m * m, clay: 20 * m * m, copperOre: 6 * m, tinOre: 4 * m, ironOre: (ei >= 2 ? 6 : 0) * m * m, sand: ei >= 4 ? 20 * m * m : 0, hide: 10, sinew: 10, bone: 10 });
    S.camp.items = { spear: Math.ceil(n / 3), pot: Math.ceil(n / 2), clothing: n, flake: n, cord: 10, copper: 2, bronze: Math.ceil(n / 3) };
    if (ei >= 2) Object.assign(S.camp.items, { iron: Math.ceil(n / 3), charcoal: 4 });
    if (ei >= 3) S.camp.items.coins = 12;
    if (ei >= 4) S.camp.items.steel = Math.ceil(n / 3);
    for (const s of S.sites) s.known = true;
    deepen();
    S.lastDiscovery = day;
    Object.assign(S.stats, { firstCopper: 1, firstBronze: 1, firstIron: ei >= 2 ? 1 : 0, firstHarvest: 1, firstFire: 1, firstKill: 1, firstTaught: 1 });
    for (const k of ['fire', 'water', 'stone', 'tree', 'meat', 'pot', 'spear', 'house', 'wolf', 'deer', 'sun', 'night', 'child', 'friend']) S.words[k] = tongue.word();
    seedFaithAndHealers(ei, day);
    for (const c of S.creatures) c.words = Object.keys(S.words).length;
    // the elders know the old stories, and everyone knows the name of the place
    const old = S.creatures.filter((c) => ageOf(c, day) > S.traits.lifespan * 0.55);
    for (const c of old) { const hr = S.lore.heroes[Math.floor(r() * S.lore.heroes.length)]; if (hr) remember(c, `Knows the old story of ${hr.name}, who ${hr.deed}`, 55); }
    for (const c of S.creatures) remember(c, `Grew up in ${S.lore.town}`, 40);
  }

  /* ---------- helpers ---------- */
  // later ages dig deeper: quarries, clay pits and mines hold more and refill faster
  function deepen() {
    const f = [1, 1, 1, 2, 2.5, 4, 5][ageIdx()] || 1;
    for (const st of S.sites) for (const k of Object.keys(st.max)) if (k !== 'plant' && (SITE_RES[st.k] || {})[k]) { const m = Math.round(SITE_RES[st.k][k] * f); if (m > st.max[k]) { st.res[k] += m - st.max[k]; st.max[k] = m; } }
  }
  function an(w) { return (/^[aeiou]/.test(w) ? 'an ' : 'a ') + w; }
  function today() { return planet.months * 30; }
  function ageOf(c, d = today()) { return (d - c.born) / 360; }
  const stageOf = (c) => { const a = ageOf(c); return a < c.tr.adult ? 'child' : a > c.tr.dies * 0.8 ? 'elder' : 'adult'; };
  const living = () => S.creatures.filter((c) => c.alive);
  const byId = (id) => S.creatures.find((c) => c.id === id);
  const campDir = () => S.camp.dir;
  const foodTotal = () => S.camp.stores.plant + S.camp.stores.meat + S.camp.stores.cooked;
  const knows = (id) => !!S.known[id === 'fire' ? 'firemaking' : id];
  const skillOf = (c, id) => c.skills[id] || 0;
  const shelterCap = () => S.camp.shelters.reduce((n, s) => n + (s.prog >= 1 ? s.cap : 0), 0);
  const fireLit = () => S.camp.fire.lit;
  const built = (kind) => S.camp.shelters.some((x) => x.kind === kind && x.prog >= 1);
  // a recipe can be made now: materials in store, made items to use up, and the building it needs standing
  const haveNeeds = (rc) => Object.entries(rc.needs).every(([k, n]) => (S.camp.stores[k] || 0) >= n)
    && Object.entries(rc.uses || {}).every(([k, n]) => (S.camp.items[k] || 0) >= n) && (!rc.at || built(rc.at));
  // metal tools make every job with stone and wood go faster
  // later ages bring machines, so building and quarrying speed up as well
  const toolMult = () => (knows('electricity') ? 3 : knows('steam') ? 2.4 : knows('steel') ? 1.9 : (S.camp.items.iron || 0) > 0 ? 1.6 : (S.camp.items.bronze || 0) > 0 ? 1.3 : (S.camp.items.copper || 0) > 0 ? 1.12 : 1);
  // the plan's pacing: each age lasts at least this many years before its people can find the way into the next
  // (a little under the plan's low end, since Weston asked for slightly faster). A whisper from the player skips the wait.
  const AGE_MIN = { stone: 10, copper: 3, bronze: 13, iron: 17, classical: 21, medieval: 24, industrial: 28 };
  const GATE_FOR = { copper: 'stone', bronze: 'copper', iron: 'bronze', masonry: 'iron', steel: 'classical', steam: 'medieval', electricity: 'industrial' };
  const READ_FROM = new Set(['classical', 'medieval', 'industrial']);
  const readers = () => { const a = S.creatures.filter((c) => c.alive && stageOf(c) !== 'child'); return { have: a.filter((c) => c.reads).length, need: Math.max(1, Math.ceil(a.length / 10)) }; };
  const ageOrd = (a) => (a === 'copper' ? 0.5 : AGES.indexOf(a));
  const tooSoon = (rc) => { const from = GATE_FOR[rc.id]; if (!from) return false; const cur = ageOrd(S.age), f = ageOrd(from); if (cur < f) return true; if (cur > f) return false; if ((today() - (S.ageSince || 0)) / 360 < (AGE_MIN[from] || 0)) return true; if (READ_FROM.has(from)) { const rd = readers(); return rd.have < rd.need; } return false; };
  const ageNow = () => { for (let i = AGES.length - 1; i > 0; i--) if (knows(AGE_GATE[AGES[i]])) return AGES[i]; return knows('copper') ? 'copper' : 'stone'; };
  function ageIdx(a = S.age) { return Math.max(0, AGES.indexOf(a === 'copper' ? 'stone' : a)); }
  const AGE_NAMES = { stone: 'Stone Age', copper: 'Copper Age', bronze: 'Bronze Age', iron: 'Iron Age', classical: 'Classical Age', medieval: 'Medieval Age', industrial: 'Industrial Age', modern: 'Modern Age' };
  // what the place has grown into, from its people and what it's built of
  function settlement() {
    const pop = living().length, houses = S.camp.shelters.filter((x) => x.cap && x.prog >= 1).length, a = ageIdx();
    if (pop >= 100 && a >= 3 && (houses >= 8 || shelterCap() >= 100)) return a === 5 ? 'Industrial city' : 'City';
    if (pop >= 45 && (a >= 2 || houses >= 6)) return 'Town';
    if (houses >= 2 || S.camp.shelters.some((x) => x.kind === 'field')) return 'Village';
    return 'Camp';
  }
  const fieldsOf = () => S.camp.shelters.filter((x) => x.kind === 'field');
  const bestHouse = () => ['apartment', 'rowhouse', 'timberhouse', 'stonehouse', 'longhouse', 'pithouse'].find(knows) || 'leanto';
  // public buildings this place wants more of: temples, mills, keeps, factories, offices, towers
  const civicWanted = (pop) => CIVIC.filter((k) => knows(k) && ageIdx() <= (BUILD[k].upTo ?? 9) && S.camp.shelters.filter((x) => x.kind === k).length < BUILD[k].civic(pop));
  // a free spot for a new building: walk round the ring, then step out a ring if it's full
  function siteFor(kind) {
    const b = BUILD_BY_KIND[kind];
    const pos = (x) => [Math.cos(x.ang) * x.rad, Math.sin(x.ang) * x.rad];
    for (let ring = 0; ring < 14; ring++) {
      const rad = b.rad + ring * b.gap * 0.8 + (S.camp.shelters.length % 2) * 2;
      for (let i = 0; i < 40; i++) {
        const ang = (i * 2.399 + ring * 0.7) % 6.283, p = [Math.cos(ang) * rad, Math.sin(ang) * rad];
        if (S.camp.shelters.every((x) => { const q = pos(x), g = Math.max(b.gap, (BUILD_BY_KIND[x.kind] || b).gap); return Math.hypot(p[0] - q[0], p[1] - q[1]) > g; })) return { ang, rad };
      }
    }
    return { ang: Math.random() * 6.283, rad: b.rad + 40 };
  }
  const isNightAt = (d) => light(d) < -0.06;

  function logEvent(d, text, kind, who) {
    S.log.push({ d, t: text, k: kind, who });
    if (S.log.length > 120) S.log.splice(0, S.log.length - 120);
    for (const f of listeners) f({ d, t: text, k: kind, who });
  }
  function remember(c, text, s = 50) {
    const cap = { short: 10, average: 20, long: 32 }[sp.memory] || 20;
    c.mem.push({ d: Math.round(today()), t: text, s, ...(s > 80 || Math.max(c.mood.fear, c.mood.grief, c.mood.joy, c.mood.anger) > 80 ? { core: 1 } : {}) });
    if (c.mem.length > cap) { c.mem.sort((a, b) => b.s - a.s || b.d - a.d); c.mem.length = cap; c.mem.sort((a, b) => a.d - b.d); }
  }
  function coin(thing) {
    if (!S.words[thing]) { S.words[thing] = word(); return true; }
    return false;
  }
  function emit(k, dir, extra) { events.push({ k, dir, ...extra }); }

  // Season and temperature at a place (°C), so cold is real near the poles and in winter
  function tempAt(d) {
    const base = { temperate: 15, desert: 31, ice: -12, ocean: 19, volcanic: 26, moon: -40 }[typeId] ?? 15;
    const month = planet.months % 12, lat = Math.asin(clamp(d[1], -1, 1));
    const season = Math.cos(((month - 4.5) / 12) * Math.PI * 2) * 11 * Math.sign(lat || 1) * Math.min(1, Math.abs(lat) * 2.2);
    return base - 34 * Math.pow(Math.abs(lat) / (Math.PI / 2), 1.3) + season - Math.max(0, h01(d)) * 30;
  }
  const seasonYield = () => { const m = planet.months % 12, lat = campDir()[1]; const s = Math.floor((lat >= 0 ? m : (m + 6) % 12) / 3); return [1, 1.3, 1.1, 0.3][s]; };

  /* ---------- runtime state per creature ---------- */
  function R_(c) {
    let r = rt.get(c.id);
    if (!r) { r = { prev: c.dir.slice(), task: null, anim: 'idle', face: [1, 0, 0], next: 0, sense: Math.random() * 0.5, phase: Math.random() * 10, carry: null, talkT: 0, slot: Math.random() * 6.283 }; rt.set(c.id, r); }
    return r;
  }
  function A_(a) {
    let r = rt.get(a.id);
    if (!r) { r = { prev: a.dir.slice(), task: null, anim: 'idle', face: [1, 0, 0], next: 0, phase: Math.random() * 10, target: null }; rt.set(a.id, r); }
    return r;
  }
  // walking: step toward a target, steering around water; returns true when arrived
  function stepTo(obj, r, target, metres, within = 1.2) {
    const d = metresBetween(obj.dir, target);
    if (d <= within) return true;
    const m = Math.min(metres, d - within * 0.5);
    let next = toward(obj.dir, target, m);
    if (!walkable(next)) {
      surfaceFrameAt(obj.dir, F);
      const want = [target[0] - obj.dir[0], target[1] - obj.dir[1], target[2] - obj.dir[2]];
      const we = dot(want, F.east), wn = dot(want, F.north), base = Math.atan2(wn, we);
      let ok = null;
      for (const da of [0.5, -0.5, 1, -1, 1.5, -1.5, 2.2, -2.2]) {
        const a = base + da + (r.steer || 0) * 0.2; const p = offset(obj.dir, Math.cos(a) * m, Math.sin(a) * m);
        if (walkable(p)) { ok = p; r.steer = Math.sign(da); break; }
      }
      if (!ok) { r.stuck = (r.stuck || 0) + 1; return r.stuck > 30; }
      next = ok;
    }
    r.stuck = 0;
    const fx = next[0] - obj.dir[0], fy = next[1] - obj.dir[1], fz = next[2] - obj.dir[2], fl = Math.hypot(fx, fy, fz);
    if (fl > 1e-9) { r.face[0] = fx / fl; r.face[1] = fy / fl; r.face[2] = fz / fl; }
    obj.dir[0] = next[0]; obj.dir[1] = next[1]; obj.dir[2] = next[2];
    return false;
  }
  function speedOf(c) {
    const st = stageOf(c);
    let s = LIFE.walk * c.tr.speed * (sp.body === 'quadruped' ? 1.2 : sp.body === 'sixlimb' ? 0.9 : 1) * (sp.size === 'large' ? 1.1 : sp.size === 'small' ? 0.85 : 1);
    if (st === 'child') s *= 0.8; if (st === 'elder') s *= 0.75; if (c.inj > 50 || c.health < 30) s *= 0.6; if (c.hunger > LIFE.hungry.weak) s *= 0.8;
    return s;
  }
  const spot = (c, rad = 4) => { const r = R_(c); return offset(campDir(), Math.cos(r.slot) * rad, Math.sin(r.slot) * rad); };
  const siteSpot = (site) => offset(site.dir, (Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16);
  const nearestSite = (c, res) => {
    let best = null, bd = 1e9;
    for (const s of S.sites) if (s.known && (s.res[res] || 0) > 4) { const d = metresBetween(campDir(), s.dir); if (d < bd) { bd = d; best = s; } }
    return best;
  };

  /* ---------- choosing what to do (the Habit tier) ---------- */
  function needsList() {
    const pop = living().length, st = S.camp.stores, items = S.camp.items;
    const eat = pop * LIFE.eatPerDay;
    const foodDays = foodTotal() / Math.max(1, eat);
    const adults = living().filter((c) => stageOf(c) !== 'child').length;
    const wantShelter = ['leanto', 'pithouse', 'longhouse', 'stonehouse', 'timberhouse', 'rowhouse', 'apartment'].some(knows) && shelterCap() < pop;
    const building = S.camp.shelters.find((s) => s.prog < 1);
    return { pop, adults, foodDays, wantShelter, building, st, items };
  }
  // what materials the next useful craft or build is missing
  function wantedMaterials(N) {
    const want = {};
    const add = (k, n) => { if (N.st[k] < n) want[k] = Math.max(want[k] || 0, n - N.st[k]); };
    if (knows('firemaking') && (!fireLit() || N.st.wood < 6)) { add('wood', 8); if (!fireLit()) add('tinder', 2); }
    if (N.building || N.wantShelter) { const rc = RECIPES.find((r) => r.id === bestHouse()); for (const [k, n] of Object.entries(rc.needs)) add(k, n); }
    if (knows('spear') && (N.items.spear || 0) < Math.ceil(N.adults / 2)) { add('flint', 1); add('branch', 1); add('fiber', 2); }
    if (knows('pot') && (N.items.pot || 0) < Math.ceil(N.pop / 2)) add('clay', 2);
    if (knows('kiln') && !S.camp.shelters.some((s) => s.kind === 'kiln')) { add('clay', 6); add('granite', 4); }
    if (knows('kiln') && !knows('copper')) add('copperOre', 2);
    if (knows('copper')) { add('copperOre', 2); add('tinOre', 1); }
    if (knows('charcoal') && (knows('forge') || knows('bronze'))) { add('ironOre', 2); add('wood', 8); }
    if (knows('farming') && fieldsOf().length < Math.ceil(N.pop / 8)) { add('plant', 20); add('fiber', 2); }
    if (knows('granary') && !S.camp.shelters.some((x) => x.kind === 'granary')) { add('wood', 8); add('clay', 6); }
    if (knows('forge') && !S.camp.shelters.some((x) => x.kind === 'forge')) { add('clay', 6); add('granite', 8); }
    for (const k of civicWanted(N.pop)) for (const [m, n] of Object.entries(RECIPES.find((r) => r.id === k).needs)) add(m, n);
    if (knows('coins') && (N.items.coins || 0) < 6) { add('copperOre', 2); add('tinOre', 1); }
    if (knows('steel') && (N.items.steel || 0) < Math.ceil(N.adults / 3)) add('ironOre', 3);
    // what the next idea within reach would need, so curious hands have something to try with
    for (const rc of RECIPES) if (!knows(rc.id) && (rc.requires || []).every(knows)) for (const [k, n] of Object.entries(rc.needs)) add(k, n);
    // a little of everything for curious hands
    for (const k of ['flint', 'fiber', 'branch', 'tinder', 'clay', 'wood']) add(k, 3);
    return want;
  }
  const resForSite = { sand: ['shore', 'rock', 'claybank'], plant: ['grass', 'forest', 'shore', 'claybank'], wood: ['forest'], branch: ['forest'], fiber: ['grass', 'forest', 'shore', 'claybank'], tinder: ['grass'], flint: ['rock'], granite: ['rock', 'ore'], clay: ['shore', 'claybank'], copperOre: ['ore'], tinOre: ['ore'], ironOre: ['rock'] };

  // a short name for a task, the same words the minds choose from ("gather:wood", "talk:Ora", "build:pithouse")
  const actKey = (o) => o.k === 'gather' ? 'gather:' + o.res : o.k === 'startbuild' ? 'build:' + o.rid : o.k === 'craft' ? 'craft:' + o.rid
    : o.k === 'experiment' ? 'try:' + o.rid : (o.k === 'teach' || o.k === 'talk' || o.k === 'heal') ? o.k + ':' + (byId(o.who)?.name || '?') : o.k === 'idle' ? 'rest' : o.k === 'look' ? 'look:' + (SIGHT_KEY[(S.sights || []).find((x) => x.id === o.sight)?.k] || 'it') : o.k;
  function choose(c, r, N, list) {
    const st = stageOf(c), here = metresBetween(c.dir, campDir());
    const night = isNightAt(campDir());
    if (list && st === 'child') return [];
    if (!list) {
    // a night is about 90 real seconds; sleep through most of it, then keep to camp unless food runs short
    if (night && r.phase - (r.slept ?? -999) > 50 && !freshSight(c)) {
      if (here > 10) return { k: 'home', run: c.mood.fear > 40 };
      r.slept = r.phase; return { k: 'sleep', t: 25 + Math.random() * 15 };
    }
    if (c.health < 30 || (c.sick && c.health < 60)) return here > 8 ? { k: 'home' } : { k: 'rest', t: 8 };
    if ((S.weather.k === 'storm' || (S.weather.k === 'snow' && c.cold > 1)) && shelterCap() > 0 && Math.random() < 0.75) return { k: 'rest', t: 14 + Math.random() * 10, inside: true };
    if (st === 'child') {
      const parent = c.parents.map(byId).find((p) => p && p.alive);
      if (parent && Math.random() < 0.6) return { k: 'follow', who: parent.id, t: 8 + Math.random() * 8 };
      return { k: 'play', t: 6 + Math.random() * 6 };
    }
    }
    const sc = (v) => Math.max(0, v);
    const caution = c.sl.caution / 100, curious = c.sl.curiosity / 100, social = c.sl.sociability / 100, spirit = c.sl.spirituality / 100;
    const opts = [];
    // food
    const foodPush = N.foodDays < 3 ? 20 : N.foodDays < 8 ? 5 : N.foodDays < 20 ? 1.6 : 0.4;
    const darkOut = night && N.foodDays > 2;   // at night only the hungry go out
    const herdKnown = S.animals.some((a) => a.k === 'grazer' && metresBetween(a.dir, campDir()) < 700);
    const hasSpear = (N.items.spear || 0) > 0;
    opts.push([{ k: 'gather', res: 'plant' }, foodPush * 1.0 * (darkOut ? 0 : 1)]);
    if (herdKnown && !night) opts.push([{ k: 'hunt' }, (foodPush + (hasSpear && N.st.hide < 4 ? 0.8 : 0)) * (hasSpear ? 1.1 : (1 - caution) * 0.4) * (1 + skillOf(c, 'spear') / 100) * (pathIs('militarist') ? 1.2 : 1)]);
    // materials
    const want = wantedMaterials(N);
    if (!night) for (const [res, n] of Object.entries(want)) if (resForSite[res]) opts.push([{ k: 'gather', res }, 0.5 + Math.min(1.5, n / 6)]);
    // fire
    if (knows('firemaking') && !fireLit() && N.st.wood >= 1 && N.st.tinder >= 1) opts.push([{ k: 'lightfire', t: 6 }, 5]);
    // build
    if (N.building) opts.push([{ k: 'build', id: S.camp.shelters.indexOf(N.building), t: 14 }, 3]);
    else {
      const startIf = (rid, w) => { const rc = RECIPES.find((x) => x.id === rid); if (haveNeeds(rc)) opts.push([{ k: 'startbuild', rid }, w]); };
      if (N.wantShelter) startIf(bestHouse(), 3.2);
      for (const id of ['kiln', 'granary', 'forge']) if (knows(id) && !S.camp.shelters.some((s) => s.kind === id)) startIf(id, 2);
      if (knows('farming') && fieldsOf().length < Math.ceil(N.pop / 8)) startIf('farming', 1.4 + (N.foodDays < 10 ? 1.5 : 0));
      for (const k of civicWanted(N.pop)) startIf(k, 1.6);
    }
    // tending the fields: weeding, watering, keeping animals off
    const field = fieldsOf().filter((f) => f.prog >= 1).sort((a, b) => a.tend - b.tend)[0];
    if (field && field.tend < 0.7 && !night) opts.push([{ k: 'tend', id: S.camp.shelters.indexOf(field), t: 14 + Math.random() * 8 }, foodPush * 0.9 + 0.8]);
    // crafting known things the camp lacks
    const craftWant = [];
    if (knows('spear') && (N.items.spear || 0) < Math.ceil(N.adults / 2)) craftWant.push('spear');
    if (knows('pot') && (N.items.pot || 0) < Math.ceil(N.pop / 2) && fireLit()) craftWant.push('pot');
    if (knows('clothing') && (N.items.clothing || 0) < N.pop && N.st.hide >= 1) craftWant.push('clothing');
    if (knows('point') && (N.items.point || 0) < 2) craftWant.push('point');
    if (knows('cord') && (N.items.cord || 0) < 3) craftWant.push('cord');
    if (knows('flake') && (N.items.flake || 0) < N.adults) craftWant.push('flake');
    if (knows('copper') && (N.items.copper || 0) < 3) craftWant.push('copper');
    if (knows('charcoal') && (knows('forge') || knows('iron')) && (N.items.charcoal || 0) < 4) craftWant.push('charcoal');
    if (knows('bronze') && (N.items.bronze || 0) < Math.ceil(N.adults / 2)) craftWant.push('bronze');
    if (knows('iron') && (N.items.iron || 0) < Math.ceil(N.adults / 2)) craftWant.push('iron');
    if (knows('steel') && (N.items.steel || 0) < Math.ceil(N.adults / 3)) craftWant.push('steel');
    if (knows('coins') && (N.items.coins || 0) < 6) craftWant.push('coins');
    for (const id of craftWant) { const rc = RECIPES.find((x) => x.id === id); if (haveNeeds(rc)) opts.push([{ k: 'craft', rid: id, t: 10 }, 1.6 + skillOf(c, id) / 100]); }
    // trying something new
    const untried = RECIPES.filter((rc) => !knows(rc.id) && (rc.requires || []).every(knows) && haveNeeds(rc) && !tooSoon(rc));
    const cures = untried.filter((rc) => rc.cure), sickNow = cures.length ? living().filter((o) => o.sick).length : 0;
    if (list) for (const rc of untried) opts.push([{ k: 'experiment', rid: rc.id }, 1]);
    else if (untried.length) opts.push([{ k: 'experiment', rid: (sickNow && Math.random() < 0.7 ? pick(cures) : pick(untried)).id, t: 12 }, (0.6 + curious * 1.6 + (today() - S.lastDiscovery > 2 * 360 ? 1.5 : 0) + (wardenOn('explore') ? 1.5 : 0) + (sickNow ? 1 + sickNow * 0.3 : 0)) * (pathIs('theocratic') ? 0.85 : 1)]);
    // teaching and talk
    const learner = living().find((o) => o !== c && metresBetween(o.dir, campDir()) < 30 && Object.keys(c.skills).some((k) => c.skills[k] >= 50 && (o.skills[k] || 0) < c.skills[k] - 25));
    if (learner) opts.push([{ k: 'teach', who: learner.id, t: 10 }, 0.4 + social * 1.4 + (st === 'elder' ? 0.6 : 0)]);
    const friend = living().find((o) => o !== c && stageOf(o) !== 'child' && metresBetween(o.dir, c.dir) < 40);
    if (friend) opts.push([{ k: 'talk', who: friend.id, t: 6 + Math.random() * 5 }, 0.2 + social * 0.8]);
    // healing: someone who knows remedies sees to the sick and the badly hurt
    if (knows('remedy') && S.camp.stores.plant >= 2) {
      const pt = living().find((o) => o !== c && ((o.sick && !o.sick.treated) || o.inj > 30) && metresBetween(o.dir, campDir()) < 40);
      if (pt) opts.push([{ k: 'heal', who: pt.id, t: 8 }, c.role === 'healer' ? 4 : 0.3 + skillOf(c, 'remedy') / 80]);
    }
    // exploring
    const unknownSites = S.sites.filter((s) => !s.known).length;
    if (unknownSites && !night) opts.push([{ k: 'explore', t: 0 }, ((1 - caution) * 0.9 + curious * 0.3) * (pathIs('nomadic') ? 1.3 : 1)]);
    // going to see something strange: the curious and the young most, the cautious least; late ages go to study it
    const sight = (S.sights || []).filter((x) => x.k !== 'quake' && today() - x.d < 12 && metresBetween(x.dir, campDir()) < 3500).sort((a, b) => b.d - a.d)[0];
    if (sight && st !== 'child') {
      const w = (0.8 + curious * 3 + (lateAge() ? 1.5 : spirit * 1.5) - caution * 1.4 + (st === 'elder' ? -0.4 : 0)) * (sight.visits > 8 ? 0.3 : 1) * (c.saw?.id === sight.id ? 1.6 : 0.6);
      opts.push([{ k: 'look', sight: sight.id, t: 8 + Math.random() * 8 }, Math.max(0.15, w) * 2.5]);
    }
    // a quiet moment at the fire (spirituality: watching the sky, the first rituals)
    opts.push([{ k: 'idle', t: 5 + Math.random() * 5, ritual: spirit > 0.6 && Math.random() < spirit - 0.4 }, 0.15 + spirit * 0.2]);
    // what they set their mind on (Thought tier) and what the band agreed (Council tier) tip the habit weights
    const mind = c.mind && c.mind.k && today() < c.mind.until ? MIND_KINDS[c.mind.k] : null, focus = S.council?.focus ? MIND_KINDS[S.council.focus] : null;
    const fm = c.mood, F = (x) => 1 + 0.5 * Math.min(100, x || 0) / 100;
    const feel = (k) => (['home', 'rest', 'sleep'].includes(k) ? F(fm.fear) * F(fm.grief * 0.6) * F(fm.shame * 0.5) : ['teach', 'talk', 'play'].includes(k) ? F(fm.joy) : k === 'experiment' ? F(fm.joy * 0.6) * F(fm.pride) : ['build', 'startbuild'].includes(k) ? F(fm.pride * 0.7) * (0.7 + c.sl.ambition / 170) : ['gather', 'tend', 'craft'].includes(k) ? F(fm.shame) : k === 'explore' || k === 'hunt' ? F(fm.pride * 0.6) / F(fm.fear) : 1);
    const tip = (o, w) => w * feel(o.k) * (mind && mind.includes(o.k) ? 1 + c.mind.w : 1) * (focus && focus.includes(o.k) ? 1.25 : 1);
    const open = opts.filter(([, w]) => w > 0);
    if (list) return [...new Set(open.map(([o]) => actKey(o)))];
    // the Thought tier is in charge: a fresh choice from their own mind becomes the next task, if the world still allows it.
    // Habit decides only when no choice has come, or the camp is close to starving (the sick, the dark and storms are handled above).
    const plan = c.mind && c.mind.act && !c.mind.used && today() - c.mind.d < 45 && N.foodDays >= 2 ? c.mind.act : null;
    if (plan) {
      const hit = open.find(([o]) => actKey(o) === plan) || open.find(([o]) => actKey(o).split(':')[0] === plan.split(':')[0]);
      if (hit) { c.mind.used = true; S.mindLed = (S.mindLed || 0) + 1; hit[0].led = true; return hit[0]; }
    }
    return wpick(opts.map(([o, w]) => [o, sc(tip(o, w))])) || { k: 'idle', t: 5 };
  }

  /* ---------- running a task each tick ---------- */
  function begin(c, r, task) {
    r.task = task; task.phase = 'go'; task.t0 = 0; r.carry = null;
    const camp = campDir();
    switch (task.k) {
      case 'home': task.to = spot(c, 5); break;
      case 'sleep': case 'rest': case 'idle': {
        const sh = S.camp.shelters.filter((s) => s.prog >= 1 && s.cap > 0);
        if ((task.k === 'sleep' || task.inside) && sh.length) { const s = sh[Math.abs(hashId(c.id)) % sh.length]; task.to = offset(camp, Math.cos(s.ang) * s.rad, Math.sin(s.ang) * s.rad); task.inside = true; }
        else task.to = spot(c, fireLit() ? 3.2 : 4.5);
        break;
      }
      case 'gather': {
        const site = nearestSite(c, task.res);
        if (!site) { task.k = 'explore'; return begin(c, r, task); }
        task.site = site.id; task.to = siteSpot(site); break;
      }
      case 'hunt': {
        const prey = S.animals.filter((a) => a.k === 'grazer' && a.hp > 0).sort((a, b) => metresBetween(a.dir, c.dir) - metresBetween(b.dir, c.dir))[0];
        if (!prey) { task.k = 'gather'; task.res = 'plant'; return begin(c, r, task); }
        task.prey = prey.id; task.to = prey.dir.slice(); task.limit = 40; task.armed = (S.camp.items.spear || 0) > 0;
        if (task.armed) { S.camp.items.spear--; task.spear = true; }
        break;
      }
      case 'explore': {
        const target = S.sites.filter((s) => !s.known).sort((a, b) => metresBetween(a.dir, camp) - metresBetween(b.dir, camp))[0];
        if (target) { task.to = target.dir.slice(); task.site = target.id; }
        else { const a = Math.random() * 6.283, rr = 150 + Math.random() * 300; task.to = offset(camp, Math.cos(a) * rr, Math.sin(a) * rr); }
        break;
      }
      case 'follow': case 'teach': case 'talk': case 'heal': task.to = null; break;
      case 'look': {
        const ev = (S.sights || []).find((x) => x.id === task.sight);
        if (!ev) { task.k = 'idle'; task.t = 3; return begin(c, r, task); }
        task.to = offset(ev.dir, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
        const far = metresBetween(c.dir, task.to);
        task.fast = far > 60; task.ride = far > 300 ? (S.age === 'modern' ? 6 : lateAge() ? 3 : 1) : 1;   // later ages ride or drive over
        break;
      }
      case 'build': { const s = S.camp.shelters[task.id]; if (!s) { task.k = 'idle'; task.t = 3; return begin(c, r, task); } task.to = offset(camp, Math.cos(s.ang) * s.rad + (Math.random() - 0.5) * 2, Math.sin(s.ang) * s.rad + (Math.random() - 0.5) * 2); break; }
      case 'tend': {
        const f = S.camp.shelters[task.id]; if (!f) { task.k = 'idle'; task.t = 3; return begin(c, r, task); }
        task.to = offset(camp, Math.cos(f.ang) * f.rad + (Math.random() - 0.5) * 6, Math.sin(f.ang) * f.rad + (Math.random() - 0.5) * 6); break;
      }
      case 'startbuild': {
        const rc = RECIPES.find((x) => x.id === task.rid), b = BUILD[task.rid];
        if (!rc || !b || !haveNeeds(rc)) { task.k = 'idle'; task.t = 3; return begin(c, r, task); }
        for (const [k, n] of Object.entries(rc.needs)) S.camp.stores[k] -= n;
        const { ang, rad } = siteFor(b.kind);
        S.camp.shelters.push({ kind: b.kind, ang, rad, prog: 0, cap: b.cap, tend: 0.5 });
        task.k = 'build'; task.id = S.camp.shelters.length - 1; task.t = 14;
        return begin(c, r, task);
      }
      default: task.to = spot(c, 4 + Math.random() * 2);
    }
  }
  const hashId = (s) => { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) | 0; return h; };

  function run(c, r, dt, ld) {
    const t = r.task, sp_ = speedOf(c) * dt;
    const go = (to, within, fast) => { r.anim = fast ? 'run' : 'walk'; return stepTo(c, r, to, sp_ * (fast ? LIFE.run / LIFE.walk : 1), within); };
    const finish = () => { r.task = null; r.next = 0; r.anim = 'idle'; };
    switch (t.k) {
      case 'home': if (go(t.to, 1.5, t.run)) finish(); return;
      case 'sleep': case 'rest': case 'idle':
        if (t.phase === 'go') { if (go(t.to, 1)) { t.phase = 'do'; t.t0 = 0; } return; }
        r.anim = t.k === 'sleep' ? 'sleep' : t.ritual ? 'ritual' : 'sit'; t.t0 += dt;
        if (t.k === 'sleep' && Math.random() < 0.002) emit('snore', c.dir);
        if (t.ritual && !t.noted) { t.noted = true; if (Math.random() < 0.3) { remember(c, 'Sang to the sky by the fire', 40); emit('chant', c.dir, { pitch: sp.voice }); } }
        if (t.t0 > t.t) finish();
        return;
      case 'follow': case 'play': {
        const p = t.who && byId(t.who);
        const to = p && p.alive ? offset(p.dir, Math.cos(r.slot) * 2, Math.sin(r.slot) * 2) : (t.to || (t.to = spot(c, 3 + Math.random() * 6)));
        if (go(to, 1.2)) r.anim = t.k === 'play' ? 'play' : 'idle';
        t.t0 += dt; if (t.t0 > t.t) finish();
        return;
      }
      case 'gather': {
        const site = S.sites[t.site];
        /* The work goes into the stores bit by bit while the trip lasts (doubled, since nights are spent asleep). */
        {
          let rate = (LIFE.yieldPerDay[t.res] || 2) * (t.res === 'plant' ? 1.5 : 3) * (sp.size === 'large' ? 1.15 : sp.size === 'small' ? 0.85 : 1) * c.tr.strength * (stageOf(c) === 'elder' ? 0.7 : 1);
          if (t.res === 'plant') rate *= seasonYield();
          if ((t.res === 'wood' || t.res === 'branch') && (S.camp.items.flake || 0) > 0) rate *= 1.4;
          if (t.res !== 'plant') rate *= toolMult();
          const got = Math.min(site.res[t.res] || 0, rate * ld * 2);
          site.res[t.res] = Math.max(0, (site.res[t.res] || 0) - got); t.got = (t.got || 0) + got;
          S.camp.stores[t.res] = (S.camp.stores[t.res] || 0) + got;
          if ((site.res[t.res] || 0) <= 0 && t.phase !== 'back') { t.phase = 'back'; t.to = spot(c, 5); r.carry = { k: t.res, n: t.got }; }
        }
        if (t.phase === 'go') { if (go(t.to, 1.5)) { t.phase = 'work'; t.t0 = 0; t.dur = LIFE.workSeconds[0] + Math.random() * (LIFE.workSeconds[1] - LIFE.workSeconds[0]); t.got = 0; if (coin(t.res)) c.words++; } return; }
        if (t.phase === 'work') {
          r.anim = t.res === 'wood' || t.res === 'branch' ? 'chop' : t.res === 'flint' || t.res === 'granite' || /Ore$/.test(t.res) ? 'dig' : 'gather';
          if (Math.random() < dt * 0.25) emit(r.anim === 'chop' ? 'chop' : r.anim === 'dig' ? 'knap' : 'rustle', c.dir);
          t.t0 += dt;
          if (t.t0 > t.dur) { t.phase = 'back'; t.to = spot(c, 5); r.carry = { k: t.res, n: t.got }; }
          return;
        }
        if (go(t.to, 1.5)) {
          if (t.got > 3 && Math.random() < 0.25) remember(c, `Brought ${RES_NAMES[t.res].toLowerCase()} from the ${SITE_NAMES[site.k]}`, 20);
          r.carry = null; finish();
        }
        return;
      }
      case 'hunt': {
        const prey = S.animals.find((a) => a.id === t.prey);
        t.limit -= dt;
        if (t.phase === 'back') {
          if (go(t.to, 1.5)) {
            if (t.spear) S.camp.items.spear = (S.camp.items.spear || 0) + 1;
            if (t.kill) { const st = S.camp.stores; st.meat += t.kill; st.hide += 1; st.sinew += 1; st.bone += 2; }
            r.carry = null; finish();
          }
          return;
        }
        if (!prey || prey.hp <= 0 || t.limit < 0) { t.phase = 'back'; t.to = spot(c, 5); return; }
        const d = metresBetween(c.dir, prey.dir);
        if (d > 22) { go(prey.dir, 2); return; }
        const reach = t.spear ? 9 : 2.2;   // a spear is thrown; bare hands have to grab
        if (d > reach * 0.7) go(prey.dir, 1.4, true);
        r.anim = d < reach ? 'strike' : 'run';
        if (d < reach) {
          faceTo(r, c.dir, prey.dir);
          const hit = (t.spear ? 0.25 + skillOf(c, 'spear') / 300 : 0.06) * c.tr.strength * Math.sqrt(toolMult()) * dt;
          if (Math.random() < hit) {
            prey.hp = 0; S.stats.kills = (S.stats.kills || 0) + 1; c.kills++;
            t.kill = 22 + Math.round(Math.random() * 10); t.phase = 'back'; t.to = spot(c, 5); r.carry = { k: 'meat', n: t.kill };
            if (coin('deer')) c.words++;
            emit('kill', c.dir); remember(c, t.spear ? 'Brought down a grazer with a spear' : 'Caught a grazer with bare hands', 55);
            c.mood.joy += 25; if (t.spear) c.skills.spear = Math.min(100, skillOf(c, 'spear') + 2);
            if (!S.stats.firstKill) { S.stats.firstKill = 1; logEvent(today(), `${c.name} brought down the first grazer.`, 'hunt', c.id); }
          } else if (!t.spear && Math.random() < 0.004 * dt * 10) { hurt(c, 12 + Math.random() * 15, 'kicked by a grazer'); }
        }
        return;
      }
      case 'explore': {
        if (t.phase === 'go') {
          if (go(t.to, 3)) { t.phase = 'back'; t.to = spot(c, 5); }
          // discovering what's around as it walks
          if (Math.random() < dt) for (const s of S.sites) if (!s.known && metresBetween(s.dir, c.dir) < 90) {
            s.known = true; c.map.push(s.id); if (c.map.length > 64) c.map.shift();
            remember(c, `Found ${SITE_NAMES[s.k]} ${dirWord(s.dir)} of camp`, 45);
            if (s.k === 'ore' && coin('greenstone')) { c.words++; c.mood.joy += 10; }
            if (S.sites.filter((x) => x.known).length === S.sites.length) logEvent(today(), `${c.name} has walked the land all around camp.`, 'explore', c.id);
          }
          return;
        }
        if (go(t.to, 1.5)) finish();
        return;
      }
      case 'look': {
        const ev = (S.sights || []).find((x) => x.id === t.sight);
        if (!ev) return finish();
        if (t.phase === 'go') { r.anim = t.fast ? 'run' : 'walk'; if (stepTo(c, r, t.to, sp_ * (t.fast ? LIFE.run / LIFE.walk : 1) * t.ride, 3)) { t.phase = 'do'; t.t0 = 0; } return; }
        r.anim = lateAge() ? 'craft' : ev.k === 'meteor' || ev.k === 'bolt' ? 'kneel' : 'idle'; t.t0 += dt;
        if (t.t0 < t.t) return;
        if (!t.noted) {
          t.noted = true; ev.visits++;
          const late = lateAge(), stone = AGES.indexOf(S.age) <= AGES.indexOf('copper');
          const m = ev.k === 'meteor' ? (late ? 'Went to study where the star came down, and called the others over' : stone ? 'Went to where the fire fell from the sky and touched the black stone' : 'Went to see the fallen star and brought back a piece of it')
            : ev.k === 'bolt' ? (late ? 'Went to look at where the lightning hit' : 'Went to see where the lightning struck the ground')
            : ev.k === 'fire' ? 'Went to watch the trees burn' : ev.k === 'body' ? `Went to see ${ev.noun.replace(/'s body$/, '')} lying still` : `Went to see ${ev.noun}`;
          remember(c, m, 70); c.mood.joy = Math.min(100, c.mood.joy + 10); c.awe = (c.awe || 0) + (late ? 2 : 6);
          if (ev.visits === 1) logEvent(today(), ev.k === 'meteor' ? (late ? `${c.name} went to study where the star came down. Others are following.` : `${c.name} went to see where the star fell.`) : `${c.name} went to see ${ev.noun}.`, 'note', c.id);
        }
        finish(); return;
      }
      case 'lightfire': case 'craft': case 'experiment': {
        if (t.phase === 'go') { if (go(t.to, 1)) { t.phase = 'do'; t.t0 = 0; } return; }
        r.anim = t.k === 'lightfire' ? 'kneel' : 'craft'; t.t0 += dt;
        if (Math.random() < dt * 0.6) emit('knap', c.dir);
        if (t.t0 < t.t) return;
        if (t.k === 'lightfire') {
          if (S.camp.stores.wood >= 1 && S.camp.stores.tinder >= 1) {
            S.camp.stores.tinder -= 1; S.camp.stores.wood -= 1; S.camp.fire.lit = true; S.camp.fire.fuel = 4;
            if (!S.stats.firstFire) { S.stats.firstFire = 1; logEvent(today(), `${c.name} started a fire at camp.`, 'fire', c.id); }
            emit('ignite', campDir()); c.mood.joy += 10;
          }
        } else if (t.k === 'craft') doCraft(c, t.rid);
        else doExperiment(c, t.rid);
        finish(); return;
      }
      case 'build': {
        const s = S.camp.shelters[t.id];
        if (!s) return finish();
        if (t.phase === 'go') { if (go(t.to, 1)) { t.phase = 'do'; t.t0 = 0; } return; }
        r.anim = 'build'; t.t0 += dt;
        if (Math.random() < dt * 0.5) emit('chop', c.dir);
        s.prog = Math.min(1, s.prog + dt / ((BUILD_BY_KIND[s.kind] || BUILD.leanto).secs) * c.tr.strength * Math.sqrt(toolMult()) * (pathIs('nomadic') ? 0.85 : pathIs('ecological') ? 0.9 : 1));
        if (s.prog >= 1 && !s.done) {
          s.done = true; c.made++;
          const what = (BUILD_BY_KIND[s.kind] || {}).what || 'a building';
          const forWhat = s.cap ? `Room for ${s.cap}.` : { kiln: 'Hot enough for pots and green stone.', granary: 'Grain keeps far longer now.', forge: 'Hot enough for red stone.', field: 'Something to tend and harvest.', temple: 'A place to gather and give thanks.', keep: 'Walls high enough to see the whole valley.', mill: 'Grain gets ground by the wind now.', factory: 'Steam does the work of twenty hands.', office: 'The ledgers finally have a home.', skyscraper: 'You can see it from the far hills.' }[s.kind] || '';
          logEvent(today(), `${c.name} finished ${what}. ${forWhat}`, 'build', c.id);
          remember(c, `Built ${what}`, 60); if (coin(s.kind === 'house' || s.cap ? 'house' : s.kind)) c.words++;
          c.mood.joy += 20; c.mood.pride = Math.min(100, (c.mood.pride || 0) + 15 * (0.6 + c.sl.ambition / 100)); finish(); return;
        }
        if (t.t0 > t.t) finish();
        return;
      }
      case 'tend': {
        const f = S.camp.shelters[t.id];
        if (!f) return finish();
        if (t.phase === 'go') { if (go(t.to, 1.2)) { t.phase = 'do'; t.t0 = 0; } return; }
        r.anim = 'dig'; t.t0 += dt;
        if (Math.random() < dt * 0.3) emit('rustle', c.dir);
        f.tend = Math.min(1, f.tend + dt / 30 * c.tr.strength * toolMult());
        if (t.t0 > t.t) { c.skills.farming = Math.min(100, skillOf(c, 'farming') + 1); if (Math.random() < 0.15) remember(c, 'Worked the field', 20); finish(); }
        return;
      }
      case 'heal': {
        const o = byId(t.who);
        if (!o || !o.alive || (!o.sick && o.inj <= 30)) return finish();
        if (t.phase === 'go') { if (go(offset(o.dir, Math.cos(r.slot) * 1.2, Math.sin(r.slot) * 1.2), 0.8)) { t.phase = 'do'; t.t0 = 0; } t.t0 += dt; if (t.t0 > 25) finish(); return; }
        r.anim = 'kneel'; faceTo(r, c.dir, o.dir); t.t0 += dt;
        const or = R_(o); if (!or.task || ['idle', 'rest', 'sit'].includes(or.task.k)) { or.anim = 'rest'; }
        if (t.t0 < t.t) return;
        heal(c, o); finish(); return;
      }
      case 'teach': case 'talk': {
        const o = byId(t.who);
        if (!o || !o.alive) return finish();
        if (t.phase === 'go') { if (go(offset(o.dir, Math.cos(r.slot) * 1.6, Math.sin(r.slot) * 1.6), 0.8)) { t.phase = 'do'; t.t0 = 0; } t.t0 += dt; if (t.t0 > 25) finish(); return; }
        r.anim = 'talk'; faceTo(r, c.dir, o.dir); t.t0 += dt;
        if (Math.random() < dt * 0.8) emit('talk', c.dir, { pitch: c.sl ? sp.voice : 50, who: c.id });
        if (Math.random() < dt * 0.12) { const ks = Object.keys(S.words).slice(0, Math.max(2, c.words)); say(c.id, c.dir, Math.random() < 0.6 ? [pick(ks)] : [pick(ks), pick(ks)], null); }
        const or = R_(o); if (!or.task || or.task.k === 'idle' || or.task.k === 'sit') { or.anim = 'listen'; faceTo(or, o.dir, c.dir); }
        if (t.t0 < t.t) return;
        // what passes between them
        c.bonds[o.id] = Math.min(100, (c.bonds[o.id] || 0) + 4); o.bonds[c.id] = Math.min(100, (o.bonds[c.id] || 0) + 4);
        if (c.words > o.words) o.words = Math.min(Object.keys(S.words).length, o.words + 1);
        for (const id of c.map) if (!o.map.includes(id)) { o.map.push(id); if (o.map.length > 64) o.map.shift(); break; }
        if (t.k === 'teach') teach(c, o);
        if (c.reads && !o.reads && knows('writing') && Math.random() < 0.06 * (knows('printing') ? 1.6 : 1)) { o.reads = 1; remember(o, `${c.name} showed me how to read`, 55); }
        for (const id of c.distrust) if (id !== o.id && !o.distrust.includes(id) && Math.random() < 0.5) { o.distrust.push(id); if (o.distrust.length > 8) o.distrust.shift(); o.bonds[id] = (o.bonds[id] || 0) - 8; const x = byId(id); if (x) remember(o, `${c.name} says ${x.name} is a liar`, 35); break; }
        if (stageOf(c) !== 'child' && c.sl.morals < 40 && Math.random() < (40 - c.sl.morals) / 120 * (pathIs('collective') ? 0.4 : 1)) lie(c, o);
        if (S.faith && c.faith && !o.faith && Math.random() < 0.2 * (0.4 + o.sl.spirituality / 80)) { o.faith = 1; remember(o, `${c.name} told me about ${S.faith.name}`, 50); }
        else if (c.mem.length && Math.random() < 0.3) { const m = c.mem[c.mem.length - 1]; if (m.s > 40 && !o.mem.some((x) => x.t.endsWith(m.t.toLowerCase()))) remember(o, `${c.name} told of this: ${retell(c, m.t).toLowerCase()}`, m.s * 0.5 * (0.5 + (o.bonds[c.id] || 0) / 200)); }
        finish(); return;
      }
      case 'greet': {
        const p = S.parties.find((x) => x.id === t.party);
        const lead = p && S.animals.find((x) => x.party === p.id && x.lead && x.hp > 0);
        if (!p || !lead || p.phase !== 'meet') return finish();
        if (t.phase === 'go') { if (go(toward(lead.dir, campDir(), 1.8), 1, false)) { t.phase = 'do'; t.t0 = 0; } t.t0 += dt; if (t.t0 > 60) finish(); return; }
        r.anim = 'talk'; faceTo(r, c.dir, lead.dir); faceTo(A_(lead), lead.dir, c.dir); t.t0 += dt;
        if (Math.random() < dt * 0.3) { const ks = Object.keys(S.words).slice(0, Math.max(3, c.words)); say(c.id, c.dir, [pick(['friend', ...ks.slice(0, 6)])], null); emit('talk', c.dir, { pitch: sp.voice, who: c.id }); }
        if (t.t0 > t.t) { resolveMeet(p, c); finish(); }
        return;
      }
      case 'fight': case 'flee': {
        const w = S.animals.find((a) => a.id === t.foe);
        t.t0 += dt;
        if (!w || w.hp <= 0 || t.t0 > 20) return finish();
        if (t.k === 'flee') { if (!t.counted) { t.counted = 1; c.fled = (c.fled || 0) + 1; if (stageOf(c) === 'adult' && living().some((o) => o !== c && R_(o).task?.k === 'fight')) c.mood.shame = Math.min(100, (c.mood.shame || 0) + 20); } if (go(spot(c, 3), 1.5, true)) finish(); return; }
        const d = metresBetween(c.dir, w.dir);
        if (d > 2) { go(w.dir, 1.5, true); return; }
        r.anim = 'strike'; faceTo(r, c.dir, w.dir);
        const side = c.tactics?.includes('flank') && living().some((o) => o !== c && R_(o).task?.foe === w.id) ? 1.3 : 1, rush = (c.tactics?.includes('charge') && t.t0 < 5 ? 1.25 : 1) * (w.k === 'stranger' && c.tactics?.includes('ambush') && t.t0 < 3 && metresBetween(c.dir, offset(campDir(), 4.5, -3)) < 14 ? 1.5 : 1);
        const hit = (t.spear ? 0.12 + skillOf(c, 'spear') / 700 : 0.03) * c.tr.strength * dt * 10 * (w.k === 'stranger' ? 0.35 : 1) * side * rush;
        if (Math.random() < hit) {
          w.hp -= 45 * (S.camp.items.iron ? 1.4 : S.camp.items.bronze ? 1.2 : 1); emit('hit', w.dir);
          if (w.hp <= 0 && w.k === 'stranger') {
            const t = tribeOf(w.tribe), p = S.parties.find((x) => x.id === w.party); if (p) p.lost++;
            c.kills++; c.mood.fear = 0; c.mood.grief += 10 * (c.sl.morals / 50); c.mood.pride = Math.min(100, (c.mood.pride || 0) + 20);
            logEvent(today(), `${c.name} killed a raider of the ${t ? t.name : 'strangers'}.`, 'fight', c.id);
            remember(c, `Killed a man of the ${t ? t.name : 'strangers'}`, 85);
            finish();
          } else if (w.hp <= 0) {
            c.kills++; S.camp.stores.hide += 1; c.mood.joy += 30; c.mood.fear = 0;
            logEvent(today(), `${c.name} killed a ${w.k === 'wolf' ? 'prowler' : 'beast'} that came for the camp.`, 'fight', c.id);
            remember(c, 'Killed a prowler in the dark', 80); if (coin('wolf')) c.words++;
            finish();
          }
        }
        return;
      }
      default: finish();
    }
  }
  function faceTo(r, from, to) { const f = [to[0] - from[0], to[1] - from[1], to[2] - from[2]], l = Math.hypot(...f); if (l > 1e-9) { r.face[0] = f[0] / l; r.face[1] = f[1] / l; r.face[2] = f[2] / l; } }
  function dirWord(d) {
    surfaceFrameAt(campDir(), F);
    const v = [d[0] - campDir()[0], d[1] - campDir()[1], d[2] - campDir()[2]];
    const e = dot(v, F.east), n = dot(v, F.north), a = Math.atan2(n, e);
    return ['east', 'north-east', 'north', 'north-west', 'west', 'south-west', 'south', 'south-east'][((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
  }

  function doCraft(c, rid) {
    const rc = RECIPES.find((x) => x.id === rid);
    if (!haveNeeds(rc)) return;
    const res = attempt(reg, rc, { skill: skillOf(c, rid), known: S.known, age: ageNow() === 'copper' ? 'stone' : ageNow() });
    for (const [k, n] of Object.entries(rc.needs)) S.camp.stores[k] -= n;
    for (const [k, n] of Object.entries(rc.uses || {})) S.camp.items[k] -= n;
    if (!res.ok) { remember(c, `Spoiled a ${rc.name.toLowerCase()}`, 15); if (living().some((o) => o !== c && metresBetween(o.dir, c.dir) < 10)) c.mood.shame = Math.min(100, (c.mood.shame || 0) + 10); return; }
    S.camp.items[rid] = (S.camp.items[rid] || 0) + 1;
    if (rid === 'spear') { S.camp.items.point = Math.max(0, (S.camp.items.point || 0) - 1); S.camp.items.cord = Math.max(0, (S.camp.items.cord || 0) - 1); }
    c.skills[rid] = Math.min(100, skillOf(c, rid) + 2 * c.tr.learning); c.made++;
    if (Math.random() < 0.3) remember(c, `Made a ${rc.name.toLowerCase()}`, 25);
    if (rid === 'bronze' && !S.stats.firstBronze) { S.stats.firstBronze = 1; logEvent(today(), `${c.name} poured the first bronze, harder than anything the ${sp.name} have held.`, 'discovery', c.id); }
    if (rid === 'iron' && !S.stats.firstIron) { S.stats.firstIron = 1; logEvent(today(), `${c.name} hammered a bloom of iron out of the forge.`, 'discovery', c.id); }
    if (rid === 'copper' && !S.stats.firstCopper) { S.stats.firstCopper = 1; logEvent(today(), `${c.name} pulled shining metal out of the kiln's heat. The first copper.`, 'discovery', c.id); }
  }
  const IDEA = { masonry: 'how to cut stone square so it stacks into walls', steel: 'how to make steel: iron cooked longer with charcoal until it rings', printing: 'printing: carved letters pressed onto sheets, so one book becomes a hundred', steam: 'a steam engine: fire boils water and the water pushes iron', electricity: 'electricity: copper wire that carries power without fire', brick: 'how to fire clay and sand into bricks', concrete: 'concrete: stone, sand and water that dry into rock', firemaking: 'how to make fire', cooking: 'cooking', farming: 'that seeds pushed into wet ground come back as food', marks: 'cutting marks into bone to count', glyphs: 'painting signs that stand for things', writing: 'writing: signs strung together that say what a person said', charcoal: 'how to char wood so it burns hotter', bronze: 'that green and grey stone melted together make bronze', iron: 'how to get iron out of red stone', coins: 'how to stamp metal into coins that stand for goods', remedy: 'which leaves, soaked in hot water, ease a fever or a wound', boiling: 'that water boiled before drinking makes fewer people sick', quarantine: 'that keeping the sick apart stops a sickness spreading' };
  function doExperiment(c, rid) {
    const rc = RECIPES.find((x) => x.id === rid);
    if (knows(rid) || !haveNeeds(rc)) return;
    const curious = c.sl.curiosity / 100;
    const related = (rc.requires || []).length > 0;
    const chance = (LIFE.experimentBase * (0.5 + curious * 1.5) + (related ? 0.1 : 0)) * (rc.tier >= 5 ? 0.3 : rc.tier >= 4 ? 0.6 : 1) * (today() - S.lastDiscovery > 4 * 360 ? 2 : 1);   // a long dry spell sharpens minds
    for (const [k, n] of Object.entries(rc.needs)) S.camp.stores[k] -= Math.ceil(n / 2);
    S.stats.tries = (S.stats.tries || 0) + 1;
    if (Math.random() > chance) {
      remember(c, `Tried something new with ${Object.keys(rc.needs).map((k) => RES_NAMES[k].toLowerCase()).join(' and ')}. It didn't work`, 30);
      if (Math.random() < 0.02 * (1 - c.sl.caution / 100)) hurt(c, 10 + Math.random() * 20, 'hurt in a failed experiment');
      return;
    }
    const res = attempt(reg, rc, { skill: 40, known: S.known });
    if (!res.ok) { remember(c, `Tried to make ${an(rc.name.toLowerCase())}, but ${res.reason}`, 35); return; }
    S.known[rid] = res.result.id; S.lastDiscovery = today();
    c.skills[rid] = Math.round(45 + Math.random() * 15); c.made++;
    if ((rc.arch || rc.item || rid === 'copper') && !rc.idea && !rc.building && !['firemaking', 'cooking', 'leanto', 'pithouse', 'kiln'].includes(rid)) S.camp.items[rid] = (S.camp.items[rid] || 0) + 1;
    coin(rid); c.words++;
    c.mood.joy += 40; c.mood.pride = Math.min(100, (c.mood.pride || 0) + 35); c.found = (c.found || 0) + 1; if (rc.id === 'writing') c.reads = 1;
    const idea = IDEA[rc.id] || 'how to make ' + an(rc.name.toLowerCase());
    remember(c, `Found out ${idea}`, 90);
    logEvent(today(), `${c.name} worked out ${idea}.`, 'discovery', c.id);
    emit('discover', c.dir);
  }
  function teach(t, l) {
    if (t.reads && !l.reads && knows('writing') && Math.random() < 0.2 * (MEM_TEACH[sp.memory] / 0.6) * (knows('printing') ? 1.6 : 1) * (stageOf(l) === 'child' ? 1.5 : 1)) { l.reads = 1; remember(l, `${t.name} taught me to read`, 55); }
    const tk = (t.tactics || []).filter((x) => !l.tactics.includes(x));
    if (tk.length && stageOf(l) !== 'child' && Math.random() < 0.3) { const x = pick(tk); l.tactics.push(x); remember(l, `${t.name} showed me ${TACTICS[x].teach}`, 45); cultureTactic(x); }
    const keys = Object.keys(t.skills).filter((k) => t.skills[k] >= 50 && (l.skills[k] || 0) < t.skills[k] - 25);
    if (!keys.length) return;
    const k = pick(keys);
    let p = LIFE.teachPerDay * 40 * (t.sl.sociability / 50) * l.tr.learning * (MEM_TEACH[sp.memory] / 0.6) * (1 + ((t.memo ?? 50) - 50) / 250);
    if (knows('writing') && t.reads) p *= 1.3;
    if (pathIs('collective')) p *= 1.3;
    if (stageOf(t) === 'elder') p *= 1.1; if (mode.id === 'trios') p *= 1.1; if (stageOf(l) === 'child') p *= 1.5;
    if (Math.random() < Math.min(0.9, p)) {
      const before = l.skills[k] || 0;
      // nothing passes on whole: each hand-down keeps most of the teacher's hand, writing keeps more
      l.skills[k] = Math.round(Math.max(before, t.skills[k] * MEM_KEEP[sp.memory] * (t.reads && l.reads ? 1.04 : 1) * (0.88 + Math.random() * 0.08)));
      t.taught = (t.taught || 0) + 1; t.mood.pride = Math.min(100, (t.mood.pride || 0) + 6);
      const rc = RECIPES.find((x) => x.id === k);
      remember(l, `${t.name} showed me ${rc ? (rc.id === 'firemaking' ? 'how to make fire' : 'how to make ' + an(rc.name.toLowerCase())) : k}`, 45);
      S.stats.taught = (S.stats.taught || 0) + 1;
      if (!before && !S.stats.firstTaught) { S.stats.firstTaught = 1; logEvent(today(), `${t.name} taught ${l.name} ${rc ? rc.name.toLowerCase() : k}. Knowledge is spreading.`, 'teach', t.id); }
    }
  }
  function hurt(c, amount, how) {
    const mult = sp.size === 'large' ? 1 / 1.5 : sp.size === 'small' ? 1.25 : 1;
    c.inj = Math.min(100, c.inj + amount * mult); c.health = Math.max(0, c.health - amount * 0.5 * mult);
    c.mood.fear += 30; c.mood.anger += 10;
    remember(c, how[0].toUpperCase() + how.slice(1), 60);
    emit('hurt', c.dir, { pitch: sp.voice });
    if (c.health <= 0) die(c, how);
  }
  function die(c, cause) {
    if (!c.alive) return;
    c.alive = false; c.died = today(); c.cause = cause;
    if (c.sick) { const ob = S.outbreaks.find((o) => o.id === c.sick.o); if (ob) ob.dead++; }
    S.bodies.push({ id: c.id, name: c.name, dir: c.dir.slice(), d: today(), face: R_(c).face.slice() });
    if (metresBetween(c.dir, campDir()) > 40) spectacle('body', c.dir, 250, `${c.name}'s body`);
    S.dead.push({ id: c.id, name: c.name, born: c.born, died: c.died, cause, gen: c.gen, parents: c.parents });
    if (S.dead.length > 200) S.dead.shift();
    S.stats.died++;
    for (const o of living()) { const b = o.bonds[c.id] || 0; if (b > 15) { o.mood.grief += b; remember(o, `${c.name} died (${cause})`, 70 + b * 0.3); } }
    logEvent(today(), `${c.name} died at ${Math.floor(ageOf(c))}, ${cause}.`, 'death', c.id);
    // a collective leans on its elders; losing one shakes everyone
    if (pathIs('collective') && stageOf(c) === 'elder') { for (const o of living()) { o.mood.fear = Math.min(100, o.mood.fear + 15); o.mood.grief = Math.min(100, o.mood.grief + 10); } S.shock = today(); }
    emit('death', c.dir);
    for (const o of S.creatures) o.mates = o.mates.filter((m) => m !== c.id);
    if (!living().length) logEvent(today(), `The last of the ${sp.name} is gone.`, 'end');
  }

  /* ---------- daily body: needs, health, sickness, aging, births ---------- */
  // ---- ways of fighting: learned from fights, taught like skills, part of the culture once 3 know one ----
  const TACTICS = { guard: { name: 'Keeping watch', teach: 'how to keep watch for raiders' }, charge: { name: 'The charge', teach: 'how to rush a foe all at once' }, flank: { name: 'Coming round the side', teach: 'how to come at a foe from the side' }, ambush: { name: 'Lying in wait', teach: 'how to lie in wait by the stores' }, wall: { name: 'The shield wall', teach: 'how to stand shoulder to shoulder behind shields' } };
  function cultureTactic(x) {
    if (S.tactics[x]) return;
    if (living().filter((c) => c.tactics.includes(x)).length >= 3) { S.tactics[x] = today(); logEvent(today(), `${TACTICS[x].name} is now part of how the ${sp.name} fight.`, 'discovery'); }
  }
  // ---- lies: said for gain, believed as far as the speaker is trusted, sometimes found out ----
  function lie(c, o) {
    const others = living().filter((x) => x !== c && x !== o && stageOf(x) !== 'child' && !c.mates.includes(x.id));
    const trust = Math.max(0, o.bonds[c.id] || 0);
    let claim, about = null, kind;
    if (!c.kills && Math.random() < 0.5) { kind = 'boast'; claim = 'they killed a great beast alone out past the hills'; }
    else if (others.length) { const x = pick(others); kind = 'blame'; about = x.id; claim = `${x.name} has been taking from the stores at night`; o.bonds[x.id] = (o.bonds[x.id] || 0) - 10 * Math.max(0.2, trust / 60); }
    else return;
    remember(o, `${c.name} says ${claim}`, 30 + trust * 0.3);
    o.heard.push({ from: c.id, kind, about, d: today() }); if (o.heard.length > 4) o.heard.shift();
    c.lies = (c.lies || 0) + 1;
  }
  function liesFoundOut(live, ld) {
    for (const o of live) {
      if (!o.alive || !o.heard.length) continue;
      for (const h of o.heard.slice()) {
        if (today() - h.d > 720) { o.heard.splice(o.heard.indexOf(h), 1); continue; }
        if (Math.random() > 0.03 * ld * (o.sl.curiosity + o.sl.caution) / 100) continue;
        const c = byId(h.from); o.heard.splice(o.heard.indexOf(h), 1); if (!c) continue;
        o.bonds[c.id] = (o.bonds[c.id] || 0) - 30; if (!o.distrust.includes(c.id)) o.distrust.push(c.id);
        if (h.about) o.bonds[h.about] = (o.bonds[h.about] || 0) + 10;
        remember(o, `Found out ${c.name} lied to me`, 70); o.mood.anger = Math.min(100, o.mood.anger + 20);
      }
    }
  }
  // ---- the living world: wildfire, scavengers at the dead, burial, other peoples' tongues ----
  const WOODEN = new Set(['leanto', 'pithouse', 'longhouse', 'timberhouse', 'rowhouse', 'granary', 'mill']);
  function wildfireDaily(live, ld) {   // ld here is calendar days: fires and burials run on the calendar, not on lived time
    S.dry = S.weather.k === 'clear' ? (S.dry || 0) + ld : 0;
    if (!S.fires) S.fires = [];
    for (const f of S.fires.slice()) {
      if (S.weather.k === 'rain' || S.weather.k === 'storm' || S.weather.k === 'snow' || today() - f.d > 6) { S.fires.splice(S.fires.indexOf(f), 1); (S.burns ??= []).push({ dir: f.dir, r: f.r, d: f.d }); S.burns = S.burns.filter((b) => today() - b.d < 720).slice(-6); if (f.where !== 'far trees' || f.hitCamp) logEvent(today(), `The fire in the ${f.where} burned itself out${S.weather.k === 'rain' || S.weather.k === 'storm' ? ' in the rain' : ''}.`, 'world'); continue; }
      f.r = Math.min(220, f.r + 25 * ld);
      const site = S.sites[f.site]; if (site) for (const k of Object.keys(site.res)) site.res[k] = Math.max(0, site.res[k] - site.max[k] * 0.05 * ld);
      for (const g of S.animals) if (g.hp > 0 && metresBetween(g.dir, f.dir) < f.r + 40) { const h = S.herds[g.herd]; if (h && g.k === 'grazer' && metresBetween(h.center, f.dir) < f.r + 80) { let v = h.center; for (let i = 0; i < 3; i++) v = norm([v[0] * 2 - f.dir[0], v[1] * 2 - f.dir[1], v[2] * 2 - f.dir[2]]); h.center = v; } }
      const dc = metresBetween(f.dir, campDir());
      for (const c of live) { const d = metresBetween(c.dir, f.dir); if (d < f.r + 60) { c.mood.fear = Math.min(100, c.mood.fear + 8 * ld); if (!c.sawFire) { c.sawFire = 1; remember(c, `Saw the ${f.where} burn`, 75); } } if (d < f.r * 0.6 && Math.random() < 0.08 * ld) hurt(c, 8 + Math.random() * 12, 'burned in a wildfire'); }
      if (dc < f.r + LIFE.campRadius && !f.hitCamp) {
        f.hitCamp = true;
        const st = S.camp.stores; st.wood *= 0.6; st.plant *= 0.7; st.fiber *= 0.7;
        const sh = S.camp.shelters.filter((x) => WOODEN.has(x.kind) && x.prog >= 1);
        const lost = sh.length && !pathIs('nomadic') ? pick(sh) : null; if (lost) lost.prog = 0.45;   // nomads' tents are packed and moved
        logEvent(today(), `The wildfire reached the camp. It took a good part of the wood and plants${lost ? ` and half burned ${(BUILD_BY_KIND[lost.kind] || {}).what || 'a house'}` : ''}.`, 'world');
        for (const c of live) remember(c, 'Fire came into the camp', 80);
      }
    }
    const dryType = !['ice', 'moon', 'ocean'].includes(typeId);
    if (dryType && S.dry >= 3 && seasonYield() > 0.7 && S.fires.length < 1 && today() - (S.lastFire ?? -999) > 240 && Math.random() < 0.0012 * ld * Math.min(3, S.dry / 3) * (typeId === 'desert' ? 0.5 : 1) * (pathIs('ecological') ? 0.5 : 1)) {
      const forests = S.sites.filter((x) => x.k === 'forest' && metresBetween(x.dir, campDir()) < 900 && x.res.wood > 40);
      if (forests.length) {
        const site = pick(forests), lightning = Math.random() < 0.7;
        S.lastFire = today(); S.fires.push({ dir: site.dir.slice(), r: 20, d: today(), site: site.id, where: metresBetween(site.dir, campDir()) < 250 ? 'trees near the camp' : 'far trees' });
        if (lightning) emit('thunder', site.dir);
        spectacle('fire', site.dir, 1200, 'the burning trees');
        logEvent(today(), `${lightning ? 'Lightning in a dry spell set' : 'A spark in the dry grass set'} the ${metresBetween(site.dir, campDir()) < 250 ? 'trees near the camp' : 'far trees'} on fire.`, 'world');
      }
    }
  }
  const fireAt = (dir) => (S.fires || []).find((f) => metresBetween(f.dir, dir) < f.r);
  function burialDaily(live, ld) {
    for (const b of S.bodies.slice()) {
      if (b.buried || metresBetween(b.dir, campDir()) > 120) continue;
      const kin = live.filter((c) => stageOf(c) !== 'child' && metresBetween(c.dir, b.dir) < 150);
      if (!kin.length) continue;
      const spirit = kin.reduce((t, c) => t + c.sl.spirituality, 0) / kin.length;
      if (!S.custom && Math.random() > 0.08 * ld * (0.4 + spirit / 100)) continue;
      if (S.custom && Math.random() > 0.4 * ld) continue;
      if (!S.custom) {
        S.custom = knows('firemaking') && spirit < 45 && Math.random() < 0.4 ? 'burn' : 'bury';
        logEvent(today(), S.custom === 'burn' ? `The ${sp.name} burned ${b.name}'s body on a pyre. Now they do it for all their dead.` : `The ${sp.name} buried ${b.name} away from the water. Now they bury all their dead.`, 'world');
      }
      if (S.custom === 'burn') S.bodies.splice(S.bodies.indexOf(b), 1); else { b.buried = true; b.d = today(); }
      for (const c of kin) { c.mood.grief = Math.max(0, c.mood.grief - 10); if ((c.bonds[b.id] || 0) > 15) remember(c, `We ${S.custom === 'burn' ? 'burned' : 'buried'} ${b.name}`, 55); }
    }
  }
  function tonguesDaily(live, ld) {
    for (const t of S.tribes || []) {
      // a language drifts: now and then a word they use changes and must be learned again
      if (Math.random() < 0.0005 * ld && t.learned.length) { const k = pick(t.learned); t.dialect[k] = word(); t.learned.splice(t.learned.indexOf(k), 1); }
    }
  }
  // ---- the Warden: quiet checks on whether a people's minds are wearing thin. Once a year, at most 3 fixes, never knowledge or tech ----
  const WD = () => (S.wd ||= { y: Math.floor(today() / 360), fixes: 0, th: [], log: [], seen: 0, held: 0, pops: [] });
  function wardenNote(text) { const w = WD(); w.log.push({ d: Math.round(today()), t: text }); if (w.log.length > 40) w.log.shift(); w.fixes++; }
  function wardenSeen(ok, why) { const w = WD(); w.seen++; if (!ok && (why === 'out of world' || why === 'despair')) w.held++; }
  const wardenOn = (k) => today() < (S.wd?.[k] || 0);
  function wardenYear() {
    const w = WD(), live = living(), yr = Math.floor(today() / 360);
    w.y = yr; w.fixes = 0;
    const room = () => w.fixes < 3;
    // breaking belief: more than 1 in 100 thoughts this year spoke from outside the world. Re-ground memory from what really happened
    if (room() && w.seen >= 50 && w.held / w.seen > 0.01) {
      let n = 0; for (const c of live) { const before = c.mem.length; c.mem = c.mem.filter((m) => !m.th); n += before - c.mem.length; }
      w.th = []; w.vary = today() + 360; wardenNote(`belief slipping (${w.held} of ${w.seen} thoughts held back): dropped ${n} thought-made memories, fresh variety for a year`);
    }
    w.seen = 0; w.held = 0;
    // sameness: the last 200 thoughts across the people say the same few things
    if (room() && w.th.length >= 60) {
      const uniq = new Set(w.th).size / w.th.length;
      if (uniq < 0.3) { w.vary = today() + 360; w.th = []; wardenNote(`sameness: only ${Math.round(uniq * 100)}% of recent thoughts differ, variety raised for a year`); }
    }
    // loops: one person thinking the same thing 5 times running gets a spell of plain habit instead
    for (const c of live) if (room() && (c.loop?.n || 0) >= 5) { c.habit = today() + 30; c.mind = null; c.loop = null; wardenNote(`${c.name} was stuck on one thought; a month of habit`); }
    // stagnation: 20 years with nothing new, while there is still something to find
    if (room() && today() - (S.lastDiscovery || 0) > 20 * 360 && RECIPES.some((rc) => !S.known[rc.id] && !tooSoon(rc)) && !wardenOn('explore')) {
      w.explore = today() + 360; wardenNote('stagnation: 20 years without a discovery, minds pushed toward trying things');
    }
    // collapse: shrunk to under 8 people, or fewer at each of the last 3 generations. Once a generation at most
    w.pops.push(live.length); if (w.pops.length > 80) w.pops.shift();
    const g = (k) => w.pops[w.pops.length - 1 - k * 25];
    const falling = g(3) !== undefined && g(0) < g(1) && g(1) < g(2) && g(2) < g(3);
    if (room() && live.length && ((live.length < 8 && Math.max(...w.pops) > live.length + 1) || falling) && yr - (w.softYr ?? -99) >= 25) {
      w.soft = today() + 5 * 360; w.softYr = yr; wardenNote(`collapse risk (${live.length} left${falling ? ', falling 3 generations' : ''}): more children and fewer prowler attacks for 5 years`);
    }
  }
  // A view of oneself has to keep up with a life. If the mind keeps saying the same thing about itself while the life it
  // describes has changed (a mate, children, new skills, a role), the Warden drops the stale line and asks for a fresh one.
  function setSelf(c, t) {
    const sig = factsSig(lifeFacts(c)), was = c.selfSaid;
    const same = was && String(was.t).toLowerCase().replace(/[^a-z ]/g, '') === String(t).toLowerCase().replace(/[^a-z ]/g, '');
    if (same && was.sig !== sig) {
      c.selfSaid = null; c.selfStale = true;
      wardenNote(`${c.name}'s view of themself had stopped changing while their life moved on; asked for a fresh one`);
      return;
    }
    if (same && today() - was.d > 3 * 360) { c.selfSaid = null; c.selfStale = true; wardenNote(`${c.name} had said the same thing about themself for three years; asked for a fresh one`); return; }
    if (same) return;
    c.selfSaid = { t, sig, d: today() }; c.selfStale = false;
  }
  function wardenThought(c, m) {
    const w = WD(), key = `${m.intent || '-'}|${String(m.thought).toLowerCase().split(/\s+/).slice(0, 6).join(' ')}`;
    if (!m.local) { w.th.push(key); if (w.th.length > 200) w.th.shift(); }   // the plain local thoughts are set lines; sameness is about minds feeding on each other
    if (c.loop?.k === key) c.loop.n++; else c.loop = { k: key, n: 1 };
  }

  // ---- minds: feelings that spread, quarrels, a people shaped by what happens to it ----
  function feelingsSpread(live) {
    for (const c of live) {
      if (!c.alive) continue;
      const m = c.mood, k = m.fear > 60 ? 'fear' : m.anger > 60 ? 'anger' : null;
      // the calm and kind settle tempers near them
      if (c.sl.morals > 65 && stageOf(c) !== 'child') for (const o of live) if (o !== c && o.alive && o.mood.anger > 30 && metresBetween(o.dir, c.dir) < 15) o.mood.anger *= 0.85;
      if (!k) continue;
      for (const o of live) if (o !== c && o.alive && metresBetween(o.dir, c.dir) < 20) o.mood[k] = Math.min(100, Math.max(o.mood[k], m[k] * 0.25 * (o.sl.sociability / 50)));
    }
    for (const c of live) {
      if (!c.alive || stageOf(c) === 'child') continue;
      const n = needsOf(c);
      if (n.belonging < 15) c.mood.grief = Math.min(60, c.mood.grief + 0.5);
      if (n.purpose < 10 && ageOf(c) > c.tr.adult + 3) c.mood.shame = Math.min(50, (c.mood.shame || 0) + 0.4);
    }
  }
  function quarrels(live, ld) {
    for (const c of live) {
      if (!c.alive || stageOf(c) !== 'adult' || c.sl.morals > 40) continue;
      const heat = Math.max(c.mood.anger, c.sl.ambition > 70 ? 55 : 0);
      if (heat < 50 || Math.random() > 0.012 * ld * (heat / 60) * ((45 - c.sl.morals) / 25) * (pathIs('standard') ? 1.2 : pathIs('theocratic') ? 0.5 : pathIs('collective') ? 0.7 : 1)) continue;
      const o = live.find((x) => x !== c && x.alive && stageOf(x) === 'adult' && !c.mates.includes(x.id) && x.tribe === c.tribe && metresBetween(x.dir, c.dir) < 15);
      if (!o) continue;
      hurt(o, 8 + Math.random() * 10, 'quarrel'); hurt(c, 4 + Math.random() * 6, 'quarrel');
      c.bonds[o.id] = (c.bonds[o.id] || 0) - 30; o.bonds[c.id] = (o.bonds[c.id] || 0) - 30;
      c.quarrels = (c.quarrels || 0) + 1; c.mood.anger *= 0.4; o.mood.anger = Math.min(100, o.mood.anger + 30);
      remember(c, `Came to blows with ${o.name}`, 55); remember(o, `${c.name} struck me`, 65);
      logEvent(today(), `${c.name} and ${o.name} came to blows at camp.`, 'fight', c.id);
    }
  }
  // famine hardens a people, long peace softens it, disaster turns it to the gods; never more than 15 from what each was born with
  function cultureDrift(live, ld) {
    const adults = live.filter((c) => c.alive && stageOf(c) !== 'child'); if (!adults.length) return;
    const hungry = adults.filter((c) => c.hunger > LIFE.hungry.weak).length / adults.length;
    const shocked = S.shock && today() - S.shock < 180, peace = !S.lastRaid || today() - S.lastRaid > 360;
    const nudge = (c, k, v) => { const b = c.sl0?.[k] ?? c.sl[k]; c.sl[k] = clamp(c.sl[k] + v, Math.max(0, b - 15), Math.min(100, b + 15)); };
    const r = 0.12 * ld;
    for (const c of adults) {
      if (hungry > 0.3) { nudge(c, 'morals', -r * 1.5); nudge(c, 'caution', r); }
      else if (peace) { nudge(c, 'morals', r * 0.5); nudge(c, 'caution', -r * 0.3); }
      if (shocked) nudge(c, 'spirituality', r * 1.5);
    }
  }
  // a story changes a little each time it is told; how much depends on how well the teller remembers
  const DIRS8 = ['east', 'north-east', 'north', 'north-west', 'west', 'south-west', 'south', 'south-east'];
  function retell(c, t) {
    const keep = MEM_ACC[sp.memory] * (0.85 + (c.memo ?? 50) / 330);
    if (c.reads || Math.random() < keep) return t;   // a reader tells it as it was written
    const d = DIRS8.find((x) => new RegExp(`\\b${x}\\b`).test(t));
    if (d) return t.replace(new RegExp(`\\b${d}\\b`), DIRS8[(DIRS8.indexOf(d) + (Math.random() < 0.5 ? 1 : 7)) % 8]);
    if (/\d/.test(t)) return t.replace(/\d+/, (n) => String(Math.max(1, +n + (Math.random() < 0.5 ? -1 : 2))));
    const swap = [['wolf', 'great beast'], ['prowler', 'great beast'], ['beast', 'monster'], ['a ', 'two ']].find(([a]) => t.includes(a));
    return swap ? t.replace(swap[0], swap[1]) : `It is said: ${t}`;
  }
  function needsOf(c) {
    const b = Object.values(c.bonds || {}).sort((x, y) => y - x).slice(0, 3);
    const belonging = clamp(Math.round(b.reduce((n, v) => n + Math.max(0, v), 0) / 3 + (c.mates.length ? 20 : 0) + (c.faith ? 10 : 0)), 0, 100);
    const sk = Math.max(0, ...Object.values(c.skills || {}));
    const purpose = clamp(Math.round(sk * 0.5 + (c.found || 0) * 12 + (c.taught || 0) * 2 + Math.min(30, c.made || 0) + Math.min(20, (c.kills || 0) * 5)), 0, 100);
    return { belonging, purpose };
  }
  // the plain facts of a life that a view of oneself should keep up with: who they love, whom they raise, what they are good at
  function lifeFacts(c) {
    const mate = c.mates.map(byId).find((x) => x && x.alive), kids = living().filter((x) => x.parents.includes(c.id));
    const best = Object.entries(c.skills || {}).filter(([, v]) => v >= 40).sort((a, b) => b[1] - a[1]).slice(0, 3)
      .map(([k]) => ((RECIPES.find((r) => r.id === k) || {}).name || k).toLowerCase());
    return { mate: mate?.name || null, kids: kids.length, young: kids.filter((x) => stageOf(x) === 'child').length, best, role: c.role || null,
      founder: !!c.founder, elder: stageOf(c) === 'elder' };
  }
  const factsSig = (f) => [f.mate, f.kids, Math.min(3, f.best.length), f.role, f.elder].join('|');
  function selfImage(c) {
    const out = [];
    // what their own mind last said of itself comes first, as long as the Warden let it through
    if (c.selfSaid?.t) out.push(c.selfSaid.t);
    const f = lifeFacts(c);
    if (!c.selfSaid?.t) {   // the plain facts of their life, when their own mind has not yet said who they are
    if (f.role === 'healer') out.push('People come to me when they are sick.');
    if (f.founder && f.kids) out.push('I was one of the first here, and my family grew from that.');
    else if (f.founder) out.push('I was one of the first to walk this land.');
    if (f.mate) out.push(`I share my life with ${f.mate}.`);
    if (f.young) out.push(f.young === 1 ? 'I have a little one to raise.' : `I have ${f.young} little ones to raise.`);
    else if (f.kids) out.push(f.kids === 1 ? 'My child is grown now.' : 'My children are grown now.');
    if (f.best.length) out.push(`I am good at ${f.best.length > 1 ? f.best.slice(0, -1).join(', ') + ' and ' + f.best[f.best.length - 1] : f.best[0]}.`);
    if (f.elder) out.push('I have seen a great many seasons.');
    }
    if ((c.found || 0) >= 2) out.push('I find new ways of doing things.');
    if ((c.taught || 0) >= 6) out.push('Others learn from me.');
    if ((c.kills || 0) >= 2) out.push('I keep the camp safe.');
    if ((c.made || 0) >= 12) out.push('My hands are good at their work.');
    if ((c.quarrels || 0) >= 2) out.push('People had better not cross me.');
    if ((c.fled || 0) >= 4 && !c.kills) out.push('I would rather run than fight.');
    if ((c.lies || 0) >= 3) out.push('I say whatever gets me by.');
    if (c.reads && S.age !== 'modern') out.push('I can read what others wrote.');
    if (c.faith) out.push(`${S.faith?.name || 'The gods'} watch${S.faith ? 'es' : ''} over me.`);
    if (!out.length) out.push(stageOf(c) === 'child' ? 'I am small, and there is a lot to learn.' : 'I am still finding my place.');
    return out.slice(0, 4);
  }
  const FEEL_WORD = { fear: 'afraid', anger: 'angry', joy: 'glad', grief: 'grieving', pride: 'proud', shame: 'ashamed' };
  function feelWords(c) { return Object.entries(c.mood).filter(([k, v]) => FEEL_WORD[k] && v > 30).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => FEEL_WORD[k]); }
  function daily(cd, ld) {
    const live = living(), st = S.camp.stores;
    neighboursDaily();
    // spoil and burn
    st.plant -= st.plant * LIFE.spoil.plant * (built('granary') ? 0.35 : 1) * ld; st.meat -= st.meat * LIFE.spoil.meat * ld; st.cooked -= st.cooked * LIFE.spoil.cooked * ld;
    if (fireLit()) {
      const burn = LIFE.fireFuelPerDay * ld;
      if (st.wood >= burn) st.wood -= burn; else if (st.branch >= burn * 1.5) st.branch -= burn * 1.5; else { S.camp.fire.lit = false; logOnce('fireout', 'The camp fire went out. Nobody fed it wood.'); }
      if (knows('cooking') && st.meat > 0) { const n = Math.min(st.meat, 6 * ld); st.meat -= n; st.cooked += n * 1.1; }
    }
    // weather: a few days of one kind, then the sky changes
    S.weather.d -= ld;
    if (S.weather.d <= 0) rollWeather();
    skyAndSpirit(ld, live);
    if (S.weather.k === 'storm' && fireLit() && Math.random() < 0.35 * ld) { S.camp.fire.lit = false; logOnce('stormfire', 'The storm put the camp fire out.'); }
    // fields grow on their own, better when tended and watered
    for (const f of fieldsOf()) {
      if (f.prog < 1) continue;
      const wet = S.weather.k === 'rain' ? 1.25 : S.weather.k === 'storm' ? 1.1 : S.weather.k === 'clear' && typeId === 'desert' ? 0.7 : 1;
      const grow = 6 * seasonYield() * (0.3 + 0.7 * f.tend) * wet * ld * (pathIs('standard') ? 1.1 : 1) * (today() < (S.drought || 0) ? 0.35 : 1);
      st.plant += grow; S.stats.harvest = (S.stats.harvest || 0) + grow;
      f.tend = Math.max(0, f.tend - 0.07 * ld);
    }
    if (!S.stats.firstHarvest && (S.stats.harvest || 0) > 60) { S.stats.firstHarvest = 1; logEvent(today(), 'The first field came up green. Food that stays in one place.', 'discovery'); }
    // a new age, when the metal that names it is first made
    if (!S.lore && !S.placeName && settlement() !== 'Camp') { const nm = nameFromWords(S.words); if (nm) { S.placeName = nm; logEvent(today(), `People have started calling the camp ${nm}.`, 'camp'); } }
    const ageNew = ageNow();
    if (Math.floor(today() / 360) !== WD().y) wardenYear();
    if (ageNew !== S.age) { S.age = ageNew; S.ageSince = today(); deepen(); logEvent(today(), `The ${AGE_NAMES[ageNew]} begins for the ${sp.name}.`, 'discovery'); emit('discover', campDir()); }
    // weather and cold at camp
    const temp = tempAt(campDir()) + (S.traits.comfort || 0) * -1 - (S.weather.k === 'snow' || S.weather.k === 'storm' ? 4 : 0);
    S.temp = temp;
    const cold = temp < 6;
    let rawMeat = 0;
    for (const c of live) {
      const stg = stageOf(c), need = LIFE.eatPerDay * c.tr.food * (stg === 'child' ? 0.6 : 1) * (pathIs('militarist') ? 1.12 : 1) * (sp.size === 'large' ? 1.5 : sp.size === 'small' ? 0.75 : 1) * ld;
      let left = need;
      for (const k of ['cooked', 'plant', 'meat']) { const take = Math.min(st[k], left); st[k] -= take; left -= take; if (k === 'meat') rawMeat += take; }
      if (left > need * 0.5) c.hunger += ld * (left / need); else c.hunger = Math.max(0, c.hunger - ld * 2);
      if (c.hunger > LIFE.hungry.weak) { c.mood.anger += ld * 2; if (!c.hungryNoted) { c.hungryNoted = 1; remember(c, 'Went hungry for ld', 50); } }
      else c.hungryNoted = 0;
      if (c.hunger > LIFE.hungry.starving) c.health -= ld * 4;
      if (c.hunger > LIFE.hungry.dies) { die(c, 'starved'); continue; }
      // cold: fire, shelter or clothing keep it off
      const warm = fireLit() || shelterCap() >= live.length * 0.5 || (S.camp.items.clothing || 0) >= live.length * 0.7;
      if (cold && !warm) { c.cold += ld; c.health -= ld * 3; } else c.cold = Math.max(0, c.cold - ld);
      // injuries heal; untreated deep wounds can rot
      if (c.inj > 0) { c.inj = Math.max(0, c.inj - ld * 10 * c.tr.healing * (c.hunger > 5 ? 0.5 : 1)); if (c.inj > 25 && !c.sick && !c.imm.rot && Math.random() < 0.05 * ld) catchSick(c, 'rot'); }
      // sickness
      if (c.sick) {
        const K = SICK[c.sick.k], frail = stg !== 'adult' ? 2 : 1;
        const ob = S.outbreaks.find((o) => o.id === c.sick.o);
        c.health -= ld * K.drain * frail / c.tr.disease * (c.sick.treated ? 0.45 : 1) * (ageIdx() >= 6 ? 0.5 : ageIdx() >= 5 ? 0.7 : 1);   // hospitals and clean water
        if (ob && ob.dead / Math.max(1, ob.pop) >= LIFE.outbreakCap) c.health = Math.max(c.health, 8);   // the cap: no outbreak takes more than 30%
        c.sick.d -= ld;
        if (c.sick.d <= 0) { c.imm[c.sick.k] = 1; remember(c, `Got over the ${K.name}`, 40); c.sick = null; }
      } else {
        if (cold && Math.random() < 0.01 * ld * (c.cold > 3 ? 3 : 1) / c.tr.disease && !c.imm.cough) catchSick(c, 'cough');
        if (S.bodies.some((b) => !b.buried && metresBetween(b.dir, campDir()) < 60) && Math.random() < 0.01 * ld / c.tr.disease * (knows('boiling') ? 0.4 : 1) && !c.imm.fever) catchSick(c, 'fever');
      }
      c.health = Math.min(100, c.health + (c.hunger < 2 && !c.sick && c.inj < 20 ? ld * 8 : 0));
      if (c.health <= 0) { die(c, c.sick ? `of the ${SICK[c.sick.k].name}` : c.hunger > LIFE.hungry.starving ? 'starved' : c.cold > 3 ? 'of the cold' : 'of their wounds'); continue; }
      // feelings settle
      const m = c.mood; const k = Math.min(1, ld * 1.2);
      m.fear -= m.fear * k * 2 * (1.3 - c.sl.caution / 125); m.anger -= m.anger * k; m.joy -= m.joy * k * 0.7; m.grief -= m.grief * k * 0.3; m.pride -= m.pride * k * 0.5; m.shame -= m.shame * k * 0.5;
      for (const key of Object.keys(m)) m[key] = clamp(m[key], 0, 100);
      // forgetting
      const loss = { short: 3, average: 1.2, long: 0.5 }[sp.memory] * cd / 30 * (knows('writing') && c.reads ? 0.5 : knows('glyphs') || knows('writing') ? 0.75 : knows('marks') ? 0.9 : 1);
      const own = 1.2 - (c.memo ?? 50) / 125;   // a sharp elder forgets slower than a scatterbrained youngster
      for (const mm of c.mem) if (!mm.core || sp.memory === 'short') mm.s -= loss * own * (mm.core ? 0.25 : 1); c.mem = c.mem.filter((mm) => mm.s > 0);
      // aging
      const age = ageOf(c);
      if (age >= c.tr.dies) { die(c, 'of old age'); continue; }
      if (stg === 'child' && age >= c.tr.adult && !c.grown) { c.grown = 1; remember(c, 'Came of age', 70); logEvent(today(), `${c.name} came of age.`, 'grow', c.id); }
    }
    if (rawMeat > 0 && !knows('cooking')) for (const c of live) if (c.alive && !c.sick && !c.imm.food && Math.random() < 0.0025 * rawMeat / live.length) catchSick(c, 'food');
    // spread among those at camp
    for (const c of live) if (c.alive && c.sick && SICK[c.sick.k].spread) for (const o of live) if (o !== c && o.alive && !o.sick && !o.imm[c.sick.k] && metresBetween(o.dir, c.dir) < 12 && Math.random() < SICK[c.sick.k].spread * ld * (o.sl.sociability / 60) / o.tr.disease * spreadMult(c.sick.k)) catchSick(o, c.sick.k, c.sick.o);
    feelingsSpread(live); quarrels(live, ld); cultureDrift(live, ld); liesFoundOut(live, ld); wildfireDaily(live, cd); burialDaily(live, cd); tonguesDaily(live, cd);
    // bonds grow with time together, pairs and trios form
    if (Math.random() < cd * 0.3) formMates();
    births(cd);
    // the land recovers
    const sy = seasonYield();
    for (const s of S.sites) for (const k of Object.keys(s.max)) s.res[k] = Math.min(s.max[k], (s.res[k] || 0) + s.max[k] * (k === 'plant' ? 0.015 * sy : 0.004) * ld * (pathIs('ecological') ? 1.3 : 1));
    for (const [i, h] of S.herds.entries()) {
      const n = S.animals.filter((a) => a.herd === i && a.hp > 0).length;
      h.regrow += cd;
      if (n < h.cap && h.regrow > (h.k === 'wolf' ? 240 : 60)) {
        h.regrow = 0;
        const base = h.k === 'wolf' ? h.den : h.center;
        S.animals.push({ id: 'a' + S.nextAnimal++, k: h.k, herd: i, dir: offset(base, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20), hp: 100 });
      }
    }
    for (const a of S.animals) if (a.hp <= 0 && a.deadAt == null) a.deadAt = today();
    S.animals = S.animals.filter((a) => a.hp > 0 || today() - a.deadAt < 20);
    S.bodies = S.bodies.filter((b) => today() - b.d < (b.buried ? 360 : 30)).slice(-80);
    S.creatures = S.creatures.filter((c) => c.alive || today() - c.died < 1);
  }
  function rollWeather() {
    const t = tempAt(campDir());
    const wet = { temperate: 0.35, desert: 0.06, ice: 0.3, ocean: 0.5, volcanic: 0.25, moon: 0 }[typeId] ?? 0.3;
    const m = planet.months % 12, springAutumn = m % 6 >= 2 && m % 6 <= 4 ? 0.08 : 0;
    const x = Math.random();
    let k = 'clear';
    if (typeId !== 'moon') {
      if (x < wet + springAutumn) k = t < 1 ? 'snow' : Math.random() < 0.18 ? 'storm' : 'rain';
      else if (x < wet + springAutumn + 0.25) k = 'cloud';
    }
    S.weather = { k, d: 1 + Math.random() * 3 };
    if (k === 'storm') logOnce('storm', 'A storm is coming in over the camp.');
    if (k === 'snow' && !S.stats.firstSnow) { S.stats.firstSnow = 1; logEvent(today(), 'Snow fell on the camp for the first time.', 'note'); }
  }
  const once = new Set();
  function logOnce(key, text) { if (once.has(key)) return; once.add(key); logEvent(today(), text, 'note'); setTimeout(() => once.delete(key), 60000); }


  /* ---------- the player's hand: what a god can do to the world ---------- */
  function godAct(k, dir, whoId) {
    const camp = campDir(), live = living();
    const near = (list, d, m) => list.filter((x) => metresBetween(x.dir, d) < m);
    switch (k) {
      case 'rain': {
        S.weather = { k: 'rain', d: 2 }; S.drought = 0;
        for (const f of fieldsOf()) f.tend = Math.min(1, f.tend + 0.3);
        awe(camp, 5, 'Felt rain come down when the fields were dry', 800, 'the rain');
        return { ok: true, text: 'Rain is falling over the fields.' };
      }
      case 'drought': {
        S.weather = { k: 'clear', d: 4 }; S.drought = today() + 120;
        awe(camp, 6, 'Watched the sky stay hard and dry for weeks', 800, 'the dry spell');
        return { ok: true, text: 'The rain stays away. Fields will grow slowly for a few months.' };
      }
      case 'bolt': {
        emit('thunder', dir); S.lastBolt = { dir: dir.slice(), d: today() };
        for (const a of near(S.animals.filter((x) => x.hp > 0), dir, 7)) { a.hp = 0; a.deadAt = today(); }
        for (const c of near(live, dir, 5)) hurt(c, 70, 'struck by lightning');
        awe(dir, 15, 'Saw lightning strike out of a clear sky', 450, 'the lightning');
        spectacle('bolt', dir, 600, 'where the lightning struck');
        return { ok: true, text: 'Lightning strikes the ground.' };
      }
      case 'herd': {
        let best = -1, bd = 1e9;
        S.herds.forEach((h, i) => { if (h.k !== 'grazer') return; const d = metresBetween(h.center, dir); if (d < bd) { bd = d; best = i; } });
        if (best < 0) return { ok: false, text: 'There are no grazing herds on this planet.' };
        const h = S.herds[best]; h.cap += 3;
        for (let i = 0; i < 4; i++) S.animals.push({ id: 'a' + S.nextAnimal++, k: 'grazer', herd: best, dir: offset(dir, (Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16), hp: 100 });
        awe(dir, 6, 'Saw a herd appear where there was none', 350, 'the gift of the herd');
        return { ok: true, text: 'New animals join the herd.' };
      }
      case 'meteor': {
        emit('meteor', dir);
        for (const a of near(S.animals.filter((x) => x.hp > 0), dir, 45)) { a.hp = 0; a.deadAt = today(); }
        for (const c of near(live, dir, 30)) die(c, 'under fire from the sky');
        for (const c of near(live, dir, 80)) if (c.alive) hurt(c, 25, 'thrown down by fire from the sky');
        awe(dir, 40, 'Saw fire fall from the sky and shake the ground', 4000, 'the fire from the sky');
        spectacle('meteor', dir, 6000, 'where the star came down');
        const d = metresBetween(dir, camp);
        if (d < 900) { S.camp.stores.ironOre = (S.camp.stores.ironOre || 0) + 20; logEvent(today(), `The ${sp.name} dragged black stone home from where the fire fell. It is heavy, like red stone.`, 'note'); }
        return { ok: true, text: d < 900 ? 'A star falls near the camp.' : 'A star falls far from the camp.' };
      }
      case 'quake': {
        emit('quake', dir); S.shock = today();
        let cracked = 0;
        for (const s of S.camp.shelters) {
          if (s.kind === 'field' || s.prog < 1) continue;
          const sd = offset(camp, Math.cos(s.ang) * s.rad, Math.sin(s.ang) * s.rad);
          if (metresBetween(sd, dir) < 400 && Math.random() < 0.35) { s.prog = 0.7; cracked++; }
        }
        for (const c of near(live, dir, 400)) if (Math.random() < 0.1) hurt(c, 15, 'hurt when the ground shook');
        awe(dir, 30, 'Felt the ground shake under their feet', 1500, 'the shaking ground');
        spectacle('quake', dir, 1500, 'the shaking ground');
        if (cracked) logEvent(today(), `The ground shook and ${cracked === 1 ? 'one building cracked' : cracked + ' buildings cracked'}. They will need mending.`, 'note');
        return { ok: true, text: cracked ? `The ground shakes. ${cracked} building${cracked > 1 ? 's' : ''} cracked.` : 'The ground shakes.' };
      }
      case 'whisper': {
        const c = (whoId && byId(whoId)?.alive ? byId(whoId) : null) || live.filter((x) => stageOf(x) !== 'child').sort((a, b) => metresBetween(a.dir, dir) - metresBetween(b.dir, dir))[0];
        if (!c) return { ok: false, text: 'There is nobody to whisper to.' };
        const ready = RECIPES.filter((rc) => !knows(rc.id) && (rc.requires || []).every(knows)).sort((a, b) => (a.tier || 0) - (b.tier || 0));
        for (const rc of ready) {
          const res = attempt(reg, rc, { skill: 50, known: S.known });
          if (!res.ok) continue;
          S.known[rc.id] = res.result.id; S.lastDiscovery = today();
          c.skills[rc.id] = 55; coin(rc.id); c.words++; if (rc.id === 'writing') c.reads = 1;
          c.awe = (c.awe || 0) + 30; if (S.faith) c.faith = 1;
          const idea = IDEA[rc.id] || 'how to make ' + an(rc.name.toLowerCase());
          remember(c, `Woke knowing ${idea}. It came in a dream`, 95);
          logEvent(today(), `${c.name} woke up knowing ${idea}. They say it came to them in a dream.`, 'discovery', c.id);
          emit('discover', c.dir);
          S.whispers = (S.whispers || 0) + 1;
          return { ok: true, text: `${c.name} dreams of ${rc.name.toLowerCase()}.`, who: c.id };
        }
        return { ok: false, text: 'They are not ready to understand anything new yet.' };
      }
    }
    return { ok: false, text: '' };
  }

  /* ---------- awe, belief and healing ---------- */
  const pathIs = (id) => (S.path ? S.path.id === id : false);
  function spreadMult(k) { return (knows('quarantine') ? 0.5 : 1) * (knows('boiling') && k !== 'cough' ? 0.4 : 1); }
  const godName = () => { const w = tongue ? tongue.word(Math.random, 1, 2) : pick(Object.values(S.words)) || word(); return w[0].toUpperCase() + w.slice(1, 8); };
  // ---- things worth seeing: a fallen star, a lightning strike, a quake, a fire, a body. Everyone who could see or hear it
  // notices, it goes to the front of their thinking, and people go and look, gather, or keep away, as their age and nature have it.
  const SIGHT_KEY = { meteor: 'star', bolt: 'lightning', fire: 'fire', body: 'body', quake: 'quake' };
  const lateAge = () => AGES.indexOf(S.age) >= AGES.indexOf('industrial');
  function spectacle(k, dir, radius, noun) {
    S.sights = (S.sights || []).filter((x) => today() - x.d < 20);
    const ev = { id: 's' + (S.nextSight = (S.nextSight || 0) + 1), k, dir: dir.slice(), d: today(), noun, visits: 0 };
    S.sights.push(ev);
    for (const c of living()) {
      const dist = metresBetween(c.dir, dir);
      if (dist > radius) continue;
      c.saw = { id: ev.id, k, noun, far: dist > 600 ? 'far off' : dist > 150 ? 'not far away' : 'close by', way: dirWord(dir), d: today(), fresh: true };
      // the fearful close to it run for camp; anyone else drops what habit had them doing, to take it in
      const rt = R_(c), tk = rt.task;
      if (stageOf(c) === 'child' || !tk || ['fight', 'flee', 'greet'].includes(tk.k) || tk.led) continue;
      if (dist < 150 && c.mood.fear > 50 && c.sl.caution > 55) rt.task = { k: 'home', run: true, phase: 'go', t0: 0, to: spot(c, 4) };
      else if (tk.k !== 'sleep' || k === 'meteor' || k === 'quake' || dist < 200) { rt.task = null; rt.next = 0; }
    }
    return ev;
  }
  const freshSight = (c) => c.saw && today() - c.saw.d < 4 && stageOf(c) !== 'child';
  // something they cannot explain: lightning, a falling star, later the player's hand
  function awe(dir, amount, what, radius = 400, noun = 'what they saw') {
    const live = living().filter((c) => !dir || metresBetween(c.dir, dir) < radius || metresBetween(c.dir, campDir()) < 60);
    if (!live.length) return 0;
    let felt = 0;
    for (const c of live) {
      const a = amount * (0.5 + 1.5 * c.sl.spirituality / 100);
      c.awe = (c.awe || 0) + a; felt += a; c.mood.fear += amount * 0.4;
      if (Math.random() < 0.6) remember(c, what, Math.min(90, 40 + amount));
    }
    S.wonders = S.wonders || [];
    const w = { d: Math.round(today()), what, noun, dir: dir ? dir.slice() : campDir().slice(), amount };
    S.wonders.push(w); if (S.wonders.length > 40) S.wonders.shift();
    S.aweTotal = (S.aweTotal || 0) + felt / live.length;
    if (!S.faith && S.aweTotal >= 100) foundFaith(w);
    else if (S.faith && amount >= 20) {
      const near = S.wonders.find((o) => o !== w && metresBetween(o.dir, w.dir) < 250);
      if (near && !S.faith.sacred.some((s) => metresBetween(s.dir, w.dir) < 250)) {
        const nm = godName();
        S.faith.sacred.push({ name: nm, dir: w.dir.slice(), d: w.d });
        logEvent(today(), `The ${sp.name} now call the place where it happened ${nm}, and go there to pray.`, 'faith');
      }
    }
    return felt;
  }
  function foundFaith(w) {
    const live = living();
    const seer = live.slice().sort((a, b) => (b.awe || 0) - (a.awe || 0))[0];
    const name = S.lore?.god || godName();
    S.faith = { name, object: w.noun, founder: seer?.name, start: Math.round(today()), religion: false, since: null, sacred: [], season: -1 };
    for (const c of live) if ((c.awe || 0) > 25 || c === seer) c.faith = 1;
    if (seer) remember(seer, `Understood that ${name} is behind the things we cannot explain`, 90);
    logEvent(today(), `${seer ? seer.name : 'Someone'} says ${S.faith.object} was the work of ${name}. Others are starting to believe it.`, 'faith', seer?.id);
    emit('discover', campDir());
  }
  function skyAndSpirit(ld, live) {
    // storms throw lightning, and on a rare clear night a star falls
    if (S.weather.k === 'storm' && Math.random() < 1.2 * ld) {
      const a = Math.random() * 6.283, rr = 40 + Math.random() * 260, at = offset(campDir(), Math.cos(a) * rr, Math.sin(a) * rr);
      emit('thunder', at); S.lastBolt = { dir: at, d: today() };
      awe(at, 10, 'Saw lightning strike the ground', 350, 'the lightning');
      spectacle('bolt', at, 500, 'where the lightning struck');
      if (!S.stats.firstBolt) { S.stats.firstBolt = 1; logEvent(today(), S.faith ? `Lightning struck the ground near camp. People said it was ${S.faith.name}.` : 'Lightning struck the ground near camp. Nobody could say why.', 'note'); }
    }
    if (isNightAt(campDir()) && S.weather.k === 'clear' && Math.random() < 0.25 * ld) {
      awe(null, 25, 'Saw a star fall from the sky', 400, 'the falling star');
      logEvent(today(), 'A star fell across the night sky. Everyone at camp saw it.', 'note');
    }
    // belief: share of believers, a religion once it holds, feasts each season
    if (S.faith) {
      const pop = live.length || 1, n = live.filter((c) => c.faith).length, share = n / pop;
      if (!S.faith.religion) {
        if (share >= 0.3) { S.faith.since ??= today(); if (today() - S.faith.since >= 360) { S.faith.religion = true; emit(built('temple') ? 'bell' : 'discover', campDir()); logEvent(today(), `Belief in ${S.faith.name} has become the faith of the ${sp.name}. There are rites now, and people who keep them.`, 'faith'); } }
        else S.faith.since = null;
      }
      const m = planet.months % 12, season = Math.floor(((campDir()[1] >= 0 ? m : (m + 6) % 12)) / 3);
      if (season !== S.faith.season) {
        const first = S.faith.season === -1; S.faith.season = season;
        if (!first && n >= 3) {
          const cost = Math.min(S.camp.stores.plant * 0.05, pop);
          S.camp.stores.plant -= cost;
          for (const c of live) if (c.faith) { c.mood.joy += 15; c.mood.grief = Math.max(0, c.mood.grief - 15); if (Math.random() < 0.3) remember(c, `Feasted for ${S.faith.name}`, 35); }
          if (season === 0) logEvent(today(), `The year turned with a feast for ${S.faith.name}.`, 'faith');
          if (built('temple')) emit('bell', campDir());
        }
      }
    }
    // plague: crowded towns from the Bronze Age on, at most once a generation
    const pop = live.length;
    if (ageIdx() >= 1 && pop >= 30) {
      const gen = S.traits.adultAt * S.traits.lifespan * 360;
      S.lastEpidemic ??= today() - gen + 6 * 360;
      const crowd = Math.max(0.5, pop / Math.max(1, shelterCap()));
      if (today() - S.lastEpidemic > gen && Math.random() < 0.4 * ld * crowd * (knows('quarantine') ? 0.5 : 1) * [1, 1, 1, 1, 1, 0.5, 0.25][ageIdx()]) {
        const first = pick(live.filter((c) => !c.sick && !c.imm.plague));
        if (first) { S.lastEpidemic = today(); S.shock = today(); catchSick(first, 'plague'); logEvent(today(), `${first.name} has come down with a plague. It spreads where people live close.`, 'sick', first.id); }
      }
    }
    // the way of life shifts slowly with what people actually do
    if (!S.path) S.path = { id: pickPath(), lead: null, checked: today() };
    if (today() - S.path.checked >= 3600) { S.path.checked = today(); rescorePath(live); }
  }
  function pathWeights(live) {
    const avg = (id) => (live.length ? live.reduce((n, c) => n + c.sl[id], 0) / live.length : planet.sliders[id]);
    const w = Object.fromEntries(PATHS.map((p) => [p.id, p.weight]));
    w.theocratic += (avg('spirituality') - 50) * 0.4;
    w.collective += (avg('sociability') - 50) * 0.4;
    w.nomadic += (avg('curiosity') - 50) * 0.4 - (avg('caution') - 50) * 0.2;
    w.ecological += (avg('caution') - 50) * 0.3 - (avg('ambition') - 50) * 0.2;
    w.militarist += (50 - avg('morals')) * 0.4 + (avg('ambition') - 50) * 0.2;
    w.standard += (avg('ambition') - 50) * 0.2;
    const ty = { desert: 'nomadic', ocean: 'ecological', volcanic: 'militarist', ice: 'collective', temperate: 'standard', moon: 'collective' }[typeId];
    if (ty) w[ty] += 15;
    const lean = planet.lean;
    if (lean && lean.path && w[lean.path] != null) w[lean.path] += lean.weight * 3;
    for (const k of Object.keys(w)) w[k] = Math.max(1, w[k]);
    return w;
  }
  function pickPath() { const w = pathWeights(living()); return wpick(Object.entries(w)) || 'standard'; }
  function rescorePath(live) {
    const w = pathWeights(live), pop = live.length || 1;
    // what they have been doing
    if (S.faith) w.theocratic += 25 * live.filter((c) => c.faith).length / pop + (S.faith.religion ? 10 : 0);
    w.collective += Math.min(20, (S.stats.taught || 0) / pop * 2);
    w.militarist += Math.min(20, live.reduce((n, c) => n + (c.kills || 0), 0) / pop * 4);
    w.standard += Math.min(20, fieldsOf().length * 2);
    w.ecological += Math.min(15, S.sites.reduce((n, s) => n + (s.res.plant || 0) / Math.max(1, s.max.plant || 1), 0) / Math.max(1, S.sites.length) * 15);
    w.nomadic += Math.min(15, S.camp.shelters.length < 4 ? 15 : 0);
    const top = Object.entries(w).sort((a, b) => b[1] - a[1])[0][0];
    if (top === S.path.id) { S.path.lead = null; return; }
    if (!S.path.lead || S.path.lead.id !== top) { S.path.lead = { id: top, since: today() }; return; }
    if (today() - S.path.lead.since >= 2 * S.traits.adultAt * S.traits.lifespan * 360) {
      S.path = { id: top, lead: null, checked: today() };
      logEvent(today(), `Over the generations the ${sp.name} have come to live differently: ${PATH_SAY[top]}.`, 'note');
    }
  }
  const PATH_SAY_NAME = { standard: 'Towns and fields', nomadic: 'On the move', theocratic: 'Ruled by the faith', collective: 'All share alike', ecological: 'Living lightly', militarist: 'Strength first' };
  const PATH_SAY = { standard: 'towns, fields and trade', nomadic: 'always moving on to new ground', theocratic: 'everything turns on the faith and its keepers', collective: 'everyone shares the work and the stores', ecological: 'taking only what the land gives back', militarist: 'strength, raids and guarding what is theirs' };
  function heal(c, o) {
    S.camp.stores.plant = Math.max(0, S.camp.stores.plant - 1);
    const sk = skillOf(c, 'remedy');
    if (o.sick) { o.sick.treated = 1; o.sick.d -= 1 + sk / 100; }
    else o.inj = Math.max(0, o.inj - 20 - sk / 5);
    c.skills.remedy = Math.min(100, sk + 3 * c.tr.learning);
    c.bonds[o.id] = Math.min(100, (c.bonds[o.id] || 0) + 6); o.bonds[c.id] = Math.min(100, (o.bonds[c.id] || 0) + 8);
    remember(o, `${c.name} looked after me when I was ${o.sick ? 'sick' : 'hurt'}`, 55);
    if (Math.random() < 0.4) remember(c, `Treated ${o.name}`, 30);
    S.stats.healed = (S.stats.healed || 0) + 1;
    if (!c.role && c.skills.remedy >= 60 && living().filter((x) => x.role === 'healer').length < Math.ceil(living().length / 20)) { c.role = 'healer'; logEvent(today(), `${c.name} has become the one people go to when they are sick.`, 'grow', c.id); }
  }
  function seedFaithAndHealers(ei, day) {
    const live = S.creatures;
    if (S.lore?.god) {
      S.faith = { name: S.lore.god, object: 'the world', founder: null, start: Math.round(day - 360 * (20 + ei * 40)), religion: true, since: day, sacred: [], season: -1 };
      for (const c of live) if (Math.random() < 0.7 + (c.sl.spirituality - 50) / 200) c.faith = 1;
      const tp = S.camp.shelters.find((s) => s.kind === 'temple');
      if (tp) S.faith.sacred.push({ name: S.lore.town, dir: offset(S.camp.dir, Math.cos(tp.ang) * tp.rad, Math.sin(tp.ang) * tp.rad), d: S.faith.start });
    }
    if (S.known.remedy) {
      const adults = live.filter((c) => ageOf(c, day) >= S.traits.adultAt * S.traits.lifespan);
      for (let i = 0; i < Math.min(adults.length, 2 + (ei >= 4 ? 1 : 0)); i++) { const c = adults[Math.floor(Math.random() * adults.length)]; c.role = 'healer'; c.skills.remedy = 70 + Math.round(Math.random() * 20); }
    }
  }
  const SICK = {
    cough: { name: 'cough', days: 6, drain: 2, spread: 0.15 },
    fever: { name: 'fever', days: 5, drain: 7, spread: 0.06 },
    rot: { name: 'wound rot', days: 6, drain: 6, spread: 0 },
    food: { name: 'food sickness', days: 1.5, drain: 8, spread: 0 },
    plague: { name: 'plague', days: 8, drain: 9, spread: 0.1 },
  };
  function catchSick(c, k, outbreak) {
    // design doc: no outbreak kills more than 30% of a tribe
    let ob = outbreak && S.outbreaks.find((o) => o.id === outbreak);
    if (!ob) { ob = { id: 'o' + Math.round(today()) + k, k, start: today(), pop: living().length, sick: 0, dead: 0 }; S.outbreaks.push(ob); if (S.outbreaks.length > 20) S.outbreaks.shift(); }
    const deadShare = ob.dead / Math.max(1, ob.pop);
    if (deadShare >= LIFE.outbreakCap) return;
    c.sick = { k, d: SICK[k].days * (0.7 + Math.random() * 0.6), o: ob.id }; ob.sick++;
    remember(c, `Fell sick with a ${SICK[k].name}`, 55);
    if (ob.sick === 3) logEvent(today(), `A ${SICK[k].name} is going round ${S.lore?.town || S.placeName || 'the camp'}.`, 'sick');
    else if (ob.sick === 1 && k !== 'cough' && k !== 'plague') logEvent(today(), `${c.name} is sick with ${SICK[k].name}.`, 'sick', c.id);
  }
  function formMates() {
    const need = mode.parents - 1;
    if (!need) return;
    // a partner who has died or grown old no longer keeps someone from pairing again
    for (const c of living()) if (stageOf(c) === 'adult' && c.mates.length) {
      const gone = c.mates.filter((id) => { const o = byId(id); return !o || !o.alive || stageOf(o) !== 'adult'; });
      if (gone.length) { c.mates = c.mates.filter((id) => !gone.includes(id)); for (const id of gone) { const o = byId(id); if (o) o.mates = o.mates.filter((m) => m !== c.id); } }
    }
    const free = living().filter((c) => stageOf(c) === 'adult' && c.mates.length < need);
    const kin = (c, o) => c.parents.includes(o.id) || o.parents.includes(c.id) || (o.parents.length && o.parents.some((p) => c.parents.includes(p)));
    for (const c of free) {
      if (c.mates.length >= need) continue;
      let open = free.filter((o) => o !== c && o.mates.length < need && !c.mates.includes(o.id) && !kin(c, o));
      // a founding family with no one else in reach: brothers and sisters still pair, never a parent and child
      if (!open.length && living().length < 12) open = free.filter((o) => o !== c && o.mates.length < need && !c.mates.includes(o.id) && !c.parents.includes(o.id) && !o.parents.includes(c.id));
      if (!open.length) continue;
      open.sort((a, b) => (c.bonds[b.id] || 0) - (c.bonds[a.id] || 0));
      // close friends pair first; in a big town people who barely know each other still meet, more slowly
      let cand = (c.bonds[open[0].id] || 0) >= 30 ? open[0] : null;
      if (!cand && Math.random() < 0.3) cand = (c.bonds[open[0].id] || 0) >= 10 ? open[0] : Math.random() < 0.35 ? open[Math.floor(Math.random() * Math.min(open.length, 8))] : null;
      if (!cand) continue;
      c.mates.push(cand.id); cand.mates.push(c.id);
      c.bonds[cand.id] = Math.max(c.bonds[cand.id] || 0, 50); cand.bonds[c.id] = Math.max(cand.bonds[c.id] || 0, 50);
      logEvent(today(), `${c.name} and ${cand.name} have paired up.`, 'bond', c.id);
    }
  }
  function births(days) {
    const pop = living().length;
    const surplus = foodTotal() >= pop * 4;
    const shelter = shelterCap() > 0 || S.camp.shelters.length > 0;
    if (pop >= 140) return;   // keep the crowd within what a Mac can draw and think about
    const yearsPer = LIFE.birthEvery[mode.id] || 2;
    const done = new Set();
    for (const c of living()) {
      if (done.has(c.id) || stageOf(c) !== 'adult') continue;
      const group = [c, ...c.mates.map(byId).filter((o) => o && o.alive && stageOf(o) === 'adult')];
      if (group.length < mode.parents) continue;
      group.forEach((g) => done.add(g.id));
      if (today() < c.nextBirth) continue;
      const p = (days / (yearsPer * 360)) * S.traits.birth * (surplus ? 1 : 0.15) * (shelter ? 1 : 0.4) * 1.2 * (pop < 8 ? 1.6 : 1) * (wardenOn('soft') ? 1.4 : 1);   // a tiny band has children sooner, or it ends
      if (Math.random() < p) bear(group);
    }
  }
  function bear(group) {
    const d = today(), varAmt = { budding: 3, pairs: 10, trios: 15 }[mode.id] || 10;
    const sl = {};
    for (const s of SLIDERS) { const avg = group.reduce((n, g) => n + g.sl[s.id], 0) / group.length; sl[s.id] = clamp(Math.round(avg + (Math.random() * 2 - 1) * varAmt), Math.max(0, avg - 15), Math.min(100, avg + 15)); }
    const kid = newCreature({ name: personName(), born: d, parents: group.map((g) => g.id), gen: Math.max(...group.map((g) => g.gen)) + 1, sliders: sl, dir: offset(group[0].dir, 1, 0.5), memo: group.reduce((n, g) => n + (g.memo ?? 50), 0) / group.length });
    kid.mem.push({ d: Math.round(d), t: `Born to ${group.map((g) => g.name).join(' and ')}`, s: 80 });
    for (const g of group) { g.nextBirth = d + 200; kid.bonds[g.id] = 70; g.bonds[kid.id] = 70; g.mood.joy += 40; remember(g, `${kid.name} was born`, 85); }
    if (S.faith && group.some((g) => g.faith) && Math.random() < 0.85) kid.faith = 1;
    S.creatures.push(kid); S.stats.born++;
    logEvent(d, `${kid.name} was born to ${group.map((g) => g.name).join(' and ')}.`, 'birth', kid.id);
    if (coin('child')) group[0].words++;
    emit('birth', kid.dir);
  }

  /* ---------- senses, danger and the wildlife ---------- */
  function sightRange(c) {
    const l = light(c.dir);
    let r = l > 0.1 ? LIFE.sightDay : l > -0.06 ? LIFE.sightDusk : LIFE.sightNight * (1 + S.traits.night);
    if (fireLit() && metresBetween(c.dir, campDir()) < 20) r = Math.max(r, LIFE.sightFire);
    return r * c.tr.sight * (stageOf(c) === 'elder' ? 0.75 : 1);
  }
  function inCone(c, to) {
    const f = R_(c).face; if (!f) return 1;
    const v = [to[0] - c.dir[0], to[1] - c.dir[1], to[2] - c.dir[2]], l = Math.hypot(...v); if (l < 1e-9) return 1;
    return (v[0] * f[0] + v[1] * f[1] + v[2] * f[2]) / l > Math.cos(70 * Math.PI / 180) ? 1 : 0.3;
  }
  // the wind blows from a fixed quarter each season; a smell reaches whoever is downwind of it
  function downwind(at, from) {
    surfaceFrameAt(at, F); const a = (Math.floor((planet.months || 0) / 3) * 1.7 + seedNum % 7) % 6.283;
    const w = [F.east[0] * Math.cos(a) + F.north[0] * Math.sin(a), F.east[1] * Math.cos(a) + F.north[1] * Math.sin(a), F.east[2] * Math.cos(a) + F.north[2] * Math.sin(a)];
    const v = [at[0] - from[0], at[1] - from[1], at[2] - from[2]], l = Math.hypot(...v) || 1;
    return (v[0] * w[0] + v[1] * w[1] + v[2] * w[2]) / l > 0.5;
  }
  function sense(c, r) {
    const range = sightRange(c);
    let near = null, nd = 1e9;
    for (const a of S.animals) if (a.k === 'wolf' && a.hp > 0) { const d = metresBetween(a.dir, c.dir); if (d < nd) { nd = d; near = a; } }
    for (const a of S.animals) if (a.k === 'stranger' && a.hp > 0) {
      const d = metresBetween(a.dir, c.dir); if (d > range * inCone(c, a.dir)) continue;
      const p = S.parties.find((x) => x.id === a.party), t = tribeOf(a.tribe);
      if (c.sawParty !== a.party) { c.sawParty = a.party; remember(c, `Saw strangers of the ${t ? t.name : 'far hills'}`, 55); c.mood.fear = Math.min(100, c.mood.fear + (t && t.trust < 0 ? 15 : 4)); }
      const hostile = p && (p.phase === 'raid' || (p.intent === 'raid' && p.phase === 'come' && d < (S.tactics?.guard ? 150 : 60) * (p.sneak ? 0.45 : 1)) || (t && t.trust < -40 && d < 40));
      if (hostile && d < nd) { nd = d; near = a; }
    }
    if (!near) return;
    // a 140° cone ahead; behind it only what is close, or what the wind carries
    const smell = near.k === 'wolf' && downwind(c.dir, near.dir) && nd < 30;
    const seen = nd < range * inCone(c, near.dir) || smell, heard = A_(near).howled && nd < LIFE.hearLoud * (1 - (S.traits.hearing || 0) / 50);
    if (!seen && !heard) return;
    const person = near.k === 'stranger';
    c.mood.fear = Math.min(100, c.mood.fear + (seen ? (person ? 12 : 25) : 8));
    if (person) c.mood.anger = Math.min(100, c.mood.anger + 6);
    if (!person && coin('wolf')) c.words++;
    if (!person && seen && !c.sawWolf) { c.sawWolf = 1; remember(c, `Saw prowlers in the ${isNightAt(c.dir) ? 'dark' : 'open'}`, 65); }
    if (!seen || nd > (person ? 30 : 16)) return;
    const t = r.task;
    if (t && (t.k === 'fight' || t.k === 'flee')) return;
    const spear = (S.camp.items.spear || 0) > 0 || (t && t.spear);
    const group = living().filter((o) => metresBetween(o.dir, c.dir) < 12).length;
    const foes = person ? S.animals.filter((a) => a.party === near.party && a.hp > 0).length : 1;
    const metal = S.camp.items.iron ? 0.35 : S.camp.items.bronze ? 0.2 : 0;
    // morale: every one of ours the raiders have downed this time, and everyone seen running, takes the heart out of the rest
    const downed = person ? S.parties.reduce((n, p) => n + (p.intent === 'raid' && p.phase !== 'leave' ? p.killed || 0 : 0), 0) : 0;
    const panic = living().filter((o) => o !== c && R_(o).task?.k === 'flee' && metresBetween(o.dir, c.dir) < 12).length;
    const lying = person && S.tactics?.ambush && metresBetween(c.dir, offset(campDir(), 4.5, -3)) < 14 ? 0.15 : 0;   // waiting by the stores, they strike first
    const courage = (1 - c.sl.caution / 100) - downed * 0.15 - Math.min(3, panic) * 0.08 + lying + (spear ? 0.4 : -0.3) + (pathIs('militarist') ? 0.2 : 0) + metal + group * 0.1 - (person ? foes * 0.12 : 0) + (c.tr.strength - 1) - c.mood.fear / 200 + c.mood.anger / 300;
    const st = stageOf(c);
    if (st !== 'child' && courage > 0.6) { r.task = { k: 'fight', foe: near.id, spear, phase: 'do', t0: 0 }; }
    else if (person && st !== 'child' && courage > 0.25) { r.task = { k: 'home', run: true, hold: true, phase: 'go', t0: 0, to: spot(c, 2.5) }; }   // hold: close ranks by the fire
    else { r.task = { k: 'flee', foe: near.id, phase: 'do', t0: 0 }; }
  }
  function animalTick(a, dt, days) {
    const r = A_(a);
    r.prev[0] = a.dir[0]; r.prev[1] = a.dir[1]; r.prev[2] = a.dir[2];
    if (a.hp <= 0) { r.anim = 'dead'; return; }
    if (a.k === 'stranger') return strangerTick(a, r, dt);
    const herd = S.herds[a.herd];
    if (a.k === 'grazer') {
      // flee anything running at it, otherwise graze around the herd's centre
      let threat = null, td = 22;
      for (const c of S.creatures) if (c.alive) { const cr = rt.get(c.id); if (!cr) continue; const d = metresBetween(c.dir, a.dir); if (d < td && (cr.anim === 'run' || cr.anim === 'strike' || d < 8)) { td = d; threat = c; } }
      for (const w of S.animals) if (w.k === 'wolf' && w.hp > 0) { const d = metresBetween(w.dir, a.dir); if (d < 25 && d < td) { td = d; threat = w; } }
      if (threat) {
        const away = [a.dir[0] * 2 - threat.dir[0], a.dir[1] * 2 - threat.dir[1], a.dir[2] * 2 - threat.dir[2]]; norm(away);
        r.flee = (r.flee || 0) + dt;   // grazers sprint, then tire
        const tgt = toward(a.dir, away, 30); r.anim = 'run'; stepTo(a, r, tgt, Math.max(2.4, 5.2 - r.flee * 0.3) * dt, 0.5); return;
      }
      r.flee = Math.max(0, (r.flee || 0) - dt * 0.5);
      if (!r.target || r.next <= 0) { r.target = offset(herd.center, (Math.random() - 0.5) * 50, (Math.random() - 0.5) * 50); r.next = 6 + Math.random() * 14; }
      r.next -= dt;
      if (stepTo(a, r, r.target, 0.8 * dt, 1)) r.anim = 'graze'; else r.anim = 'walk';
      if (Math.random() < dt * 0.002) { const g = S.sites.filter((s) => s.k === 'grass' || s.k === 'forest'); if (g.length) herd.center = pick(g).dir.slice(); }
      return;
    }
    // prowlers: rest at the den by day, hunt at night, stay clear of a burning fire and of groups with spears
    const night = isNightAt(a.dir);
    const fireNear = fireLit() && metresBetween(a.dir, campDir()) < 26;
    if (fireNear || a.hp < 40) { r.anim = 'run'; stepTo(a, r, herd.den, 5 * dt, 2); r.target = null; return; }
    if (!night) { r.target = null; if (stepTo(a, r, herd.den, 1.6 * dt, 6)) r.anim = 'rest'; else r.anim = 'walk'; r.howled = false; return; }
    if (!r.howled && Math.random() < dt * 0.05) { r.howled = true; emit('howl', a.dir); setTimeout(() => { r.howled = false; }, 6000); }
    // pick prey: a grazer first; a creature only if it is out alone, away from camp and the firelight
    let prey = null, pd = 140;
    const lone = (c) => metresBetween(c.dir, campDir()) > LIFE.campRadius * 2 && !S.creatures.some((o) => o !== c && o.alive && metresBetween(o.dir, c.dir) < 8);
    if (!wardenOn('soft')) for (const c of S.creatures) if (c.alive && lone(c)) { const d = metresBetween(c.dir, a.dir); if (d < pd) { pd = d; prey = c; } }
    if (!prey) for (const g of S.animals) if (g.k === 'grazer' && g.hp > 0) { const d = metresBetween(g.dir, a.dir); if (d < 200 && d < pd) { pd = d; prey = g; } }
    const spears = living().filter((c) => metresBetween(c.dir, a.dir) < 10 && rt.get(c.id)?.task?.spear).length;
    if (spears >= 2) { r.anim = 'run'; stepTo(a, r, herd.den, 5 * dt, 2); return; }
    if (prey) {
      r.anim = 'run';
      if (r.next > 0) { r.next -= dt; stepTo(a, r, herd.den, 3 * dt, 2); return; }
      if (stepTo(a, r, prey.dir, 4.8 * dt, 1.3) && Math.random() < 0.15 * dt * 10) {
        if (prey.k === 'grazer') { prey.hp = 0; emit('kill', prey.dir); r.next = 30; return; }
        hurt(prey, 10 + Math.random() * 14, 'bitten by a prowler');
        if (!prey.alive) { prey.cause = 'killed by prowlers'; S.dead[S.dead.length - 1].cause = 'killed by prowlers'; }
        r.next = 8;   // a bite, then it backs off
      }
      return;
    }
    // nothing to hunt: the dead draw scavengers
    let body = null, bd = 320;
    for (const b of S.bodies) { if (b.buried) continue; const d = metresBetween(b.dir, a.dir); if (d < bd) { bd = d; body = b; } }
    if (body) { if (stepTo(a, r, body.dir, 2.6 * dt, 1.5)) { r.anim = 'graze'; body.eaten = (body.eaten || 0) + dt; if (body.eaten > 90) body.d -= 10; } else r.anim = 'walk'; return; }
    if (!r.target || r.next <= 0) { r.target = offset(herd.den, (Math.random() - 0.5) * 160, (Math.random() - 0.5) * 160); r.next = 10; }
    r.next -= dt; r.anim = 'walk'; stepTo(a, r, r.target, 2.2 * dt, 2);
  }

  const MIND_KINDS = { food: ['gather', 'hunt', 'tend'], build: ['build', 'startbuild'], craft: ['craft'], explore: ['explore'], kin: ['talk', 'teach', 'follow'], rest: ['idle', 'rest'] };
  function setMind(id, m) {
    const c = byId(id); if (!c || !c.alive || today() < (c.habit || 0)) return;
    wardenThought(c, m);
    c.mind = { t: m.thought, k: m.intent, act: m.act || null, side: m.side || null, w: 0.4 + (m.weight || 0.5) * 1.2, d: today(), until: today() + 15 };
    // a new choice takes over at once from whatever habit had them doing meanwhile; a task they chose themselves runs to its end,
    // and so do sleep, fights, flight, sheltering and the walk home with a load
    const rt = R_(c), tk = rt?.task;
    if (m.act && tk && !tk.led && !tk.inside && tk.phase !== 'back' && !['sleep', 'fight', 'flee', 'home', 'greet'].includes(tk.k) && !tk.hold && !isNightAt(campDir())) {
      if (tk.spear) S.camp.items.spear = (S.camp.items.spear || 0) + 1;   // a hunt called off hands its spear back
      rt.task = null; rt.next = 0; rt.carry = null;
    }
    if (m.self) setSelf(c, m.self);
    if (m.remember && !c.mem.some((x) => x.t === m.thought)) { remember(c, m.thought, 38); const e = c.mem.find((x) => x.t === m.thought); if (e) e.th = 1; }
  }
  function setCouncil(cn) {
    const was = S.council;
    S.council = { ...cn, d: today() };
    if (cn.focus && (!was || was.focus !== cn.focus)) logEvent(today(), `Around the fire, the elders agreed to put their effort into ${{ food: 'food', build: 'building', craft: 'making things', explore: 'exploring', kin: 'the young and each other' }[cn.focus]}.`, 'council');
    for (const [id, st] of Object.entries(cn.stance || {})) { const t = tribeOf(+id); if (t && (!was || was.stance?.[id] !== st) && st !== 'wary') logEvent(today(), st === 'avoid' ? `The band agreed to stay clear of the ${t.name}.` : `The band agreed to welcome the ${t.name}.`, 'council'); }
  }
  /* ---------- neighbours: other bands of the same kind, with their own words, who come to trade or to raid ---------- */
  const TALK_MEAN = { firemaking: 'fire', greenstone: 'green stone', copperOre: 'green stone', tinOre: 'grey stone', ironOre: 'red stone', leanto: 'shelter', pithouse: 'house', longhouse: 'hall', flake: 'sharp stone', point: 'point', clothing: 'hide', pot: 'pot', marks: 'marks', glyphs: 'signs', writing: 'writing' };
  const meanOf = (k) => TALK_MEAN[k] || k.replace(/([A-Z])/g, ' $1').toLowerCase();
  const STRANGER_SKINS = ['#7a5236', '#a8744c', '#5e3d2a', '#c49a72', '#8d5f3e'];
  const tribeOf = (id) => (S.tribes || []).find((t) => t.id === id);
  function makeTribes(n) {
    const camp = campDir(), out = [];
    for (let i = 0; i < n; i++) {
      let home = null;
      for (let k = 0; k < 40 && !home; k++) { const a = Math.random() * 6.283, rr = 650 + Math.random() * 400; const d = offset(camp, Math.cos(a) * rr, Math.sin(a) * rr); if (walkable(d) && out.every((t) => metresBetween(t.home, d) > 300)) home = d; }
      if (!home) continue;
      out.push({ id: i + 1, name: S.lore?.neighbours?.[i]?.name || nameOf(), home, skin: STRANGER_SKINS[(i + Math.floor(Math.random() * 5)) % 5], paint: ['#9c3a24', '#d9d2c0', '#c8962e', '#1d1a18'][(i + Math.floor(Math.random() * 4)) % 4], dialect: {}, learned: [], trust: Math.round((Math.random() - 0.5) * 20), met: 0, raids: 0, trades: 0, next: today() + (S.age === 'stone' ? 140 : 50) + Math.random() * 60 + i * 40 });
    }
    return out;
  }
  const dia = (t, k) => t.dialect[k] || (t.dialect[k] = word());
  function say(who, dir, keys, t) {
    keys = keys.filter(Boolean); if (!keys.length) return;
    const text = keys.map((k) => (t ? dia(t, k) : S.words[k] || word())).join(' ');
    const mean = keys.map((k) => (!t || t.learned.includes(k) ? meanOf(k) : '?')).join(', ');
    emit('say', dir, { who, text: text[0].toUpperCase() + text.slice(1) + (keys.length > 1 ? '.' : '!'), mean, tribe: t ? t.id : 0 });
  }
  function startParty(t) {
    const cold = seasonYield() < 0.5 || ['desert', 'ice'].includes(typeId);
    const pop = living().length, fighters = living().filter((c) => stageOf(c) === 'adult').length;
    // a handful of people with little in store is not worth a raid; raiding parties are sized to the camp they hit
    let intent = t.trust > 25 ? 'trade' : t.trust < -25 ? (Math.random() < 0.75 ? 'raid' : 'trade') : Math.random() < (cold ? 0.45 : 0.2) ? 'raid' : 'trade';
    if (intent === 'raid' && pop < 8) intent = 'trade';
    const n = intent === 'raid' ? clamp(Math.round(fighters * 0.4) + 1 + Math.floor(Math.random() * 3), 2, 7) : 3 + Math.floor(Math.random() * 3);
    const p = { id: 'p' + S.nextAnimal, tribe: t.id, intent, phase: 'come', t0: 0, took: 0, lost: 0, size: n, meet: toward(campDir(), t.home, LIFE.campRadius * 2.2), sneak: intent === 'raid' && (t.tactics || []).includes('ambush') };
    for (let i = 0; i < n; i++) S.animals.push({ id: 'a' + S.nextAnimal++, k: 'stranger', tribe: t.id, party: p.id, herd: -1, lead: i === 0, dir: offset(t.home, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10), hp: intent === 'raid' ? 140 : 100 });
    S.parties.push(p); t.met++; if (intent === 'raid') S.lastRaid = today();
    t.next = today() + 70 + Math.random() * 80;
  }
  function neighboursDaily() {
    if (!S.tribes) S.tribes = typeId === 'moon' ? [] : makeTribes(S.age === 'stone' ? 1 : 2);
    for (const t of S.tribes) {
      t.trust += (0 - t.trust) * 0.004;   // old quarrels and old favours both fade
      const st = S.council?.stance?.[t.id]; if (st === 'welcome') t.trust += 0.12; else if (st === 'avoid') t.trust -= 0.05;
      if (today() >= t.next && !S.parties.some((p) => p.tribe === t.id) && living().length >= 4) startParty(t);
    }
  }
  function partyDone(p) {
    const t = tribeOf(p.tribe); S.parties = S.parties.filter((x) => x !== p);
    if (!t) return;
    if (p.intent === 'raid') {
      t.raids++;
      if (p.took > 0) { t.trust -= 25; logEvent(today(), `Raiders of the ${t.name} carried off ${Math.round(p.took)} food.`, 'fight'); for (const c of living()) { c.mood.anger = Math.min(100, c.mood.anger + 25); remember(c, `The ${t.name} raided our camp`, 70); } }
      else { t.trust -= 10; logEvent(today(), `The ${t.name} raiders were driven off${p.lost ? `, leaving ${p.lost} dead` : ''}.`, 'fight'); for (const c of living()) { c.mood.joy += 10; remember(c, `We drove off the ${t.name}`, 60); } }
      t.next += 150;   // raiders lie low for a while after a raid
      if (p.lost >= p.size / 2) t.next += 120;
      // a fight teaches, win or lose
      const bronzeUp = ageOrd(S.age) >= AGES.indexOf('bronze');
      const want = p.took > 0 ? (S.tactics?.guard ? 'ambush' : 'guard') : (p.killed || 0) >= 1 && S.tactics?.charge && bronzeUp ? 'wall' : p.lost >= 2 ? 'charge' : 'flank';
      if (!p.took && !(t.tactics || []).includes('ambush') && Math.random() < 0.35) { (t.tactics ||= []).push('ambush'); }   // beaten raiders learn to come quietly
      const who = living().filter((c) => stageOf(c) === 'adult' && !c.tactics.includes(want)).sort((a, b) => b.kills - a.kills || b.sl.curiosity - a.sl.curiosity)[0];
      if (who && Math.random() < 0.45) { who.tactics.push(want); remember(who, `Worked out ${TACTICS[want].teach} after the fight with the ${t.name}`, 70); logEvent(today(), `After the fight, ${who.name} worked out ${TACTICS[want].teach}.`, 'discovery', who.id); cultureTactic(want); }
    }
  }
  function resolveMeet(p, c) {
    const t = tribeOf(p.tribe); if (!t || p.phase !== 'meet') return;
    p.phase = 'leave'; t.trades++;
    const st = S.camp.stores, give = Math.min(12, Math.floor((st.cooked + st.plant + st.meat) * 0.15));
    for (const k of ['plant', 'meat', 'cooked']) { const g = Math.min(st[k], give * (st[k] / Math.max(1, st.cooked + st.plant + st.meat))); st[k] -= g; }
    // what they bring: what we lack most, from what their land gives
    const wants = ['tinOre', 'ironOre', 'copperOre', 'hide', 'flint', 'clay', 'fiber'].filter((k) => (k !== 'ironOre' || knows('forge')) && (k !== 'tinOre' || knows('copper')));
    const got = wants.sort((a, b) => st[a] - st[b])[0], n = Math.round((4 + Math.floor(Math.random() * 6)) * (pathIs('standard') ? 1.3 : 1));   // markets: the standard path trades best
    st[got] += n;
    for (const k of Object.keys(t.dialect).filter((k) => !t.learned.includes(k)).slice(0, 2 + Math.floor(Math.random() * 2))) t.learned.push(k);
    // whoever meets them picks up their words; one who knows enough speaks for the band and gets a better deal
    c.tongues ??= {}; const had = c.tongues[t.id] || 0; c.tongues[t.id] = had + 2 + Math.floor(c.sl.curiosity / 40);
    const fluent = c.tongues[t.id] >= 8, extra = fluent ? 3 : 0;
    st[got] += extra; t.trust += (give >= 6 ? 14 : 6) + (fluent ? 4 : 0);
    let line = `${c.name} met traders of the ${t.name} and swapped ${give ? `${give} food` : 'a few words'} for ${n + extra} ${RES_NAMES[got].toLowerCase()}${fluent ? ', talking with them in their own words' : ''}.`;
    if (fluent && had < 8) { remember(c, `I can speak with the ${t.name} now`, 70); logEvent(today(), `${c.name} has picked up enough of the ${t.name}'s words to speak for the ${sp.name}.`, 'trade', c.id); }
    if (t.trust >= 45) {
      const rc = RECIPES.find((x) => !knows(x.id) && (x.requires || []).every(knows) && x.tier <= ({ stone: 3, copper: 4, bronze: 5, iron: 6 }[S.age] || 3) + 1);
      if (rc) { const res = attempt(reg, rc, { skill: 40, known: S.known }); if (res.ok) { S.known[rc.id] = res.result.id; c.skills[rc.id] = 45; coin(rc.id); line += ` They showed how to make ${rc.name.toLowerCase()}.`; } }
    }
    logEvent(today(), line, 'trade', c.id);
    remember(c, `Traded with the ${t.name}`, 65); c.mood.joy += 20;
  }
  function strangerTick(a, r, dt) {
    const p = S.parties.find((x) => x.id === a.party), t = tribeOf(a.tribe);
    if (!p || !t) { a.hp = 0; a.gone = true; return; }
    const lead = S.animals.find((x) => x.party === p.id && x.lead && x.hp > 0) || a;
    if (p.intent === 'raid' && p.phase !== 'leave' && p.lost >= Math.max(2, p.size * 0.4) || (p.phase === 'raid' && p.t0 > 300)) { p.phase = 'leave'; logEvent(today(), `The ${t.name} raiders broke and ran.`, 'fight'); }
    else if (p.intent === 'raid' && p.phase !== 'leave' && p.phase !== 'come' && S.animals.some((x) => x.party === p.id && x.lead && x.hp <= 0 && !x.gone) && p.size > 2) { p.phase = 'leave'; logEvent(today(), `When their leader fell, the ${t.name} raiders lost heart and ran.`, 'fight'); }
    if (a.hp < 35 || p.phase === 'leave') {
      r.anim = a.hp < 35 ? 'run' : 'walk';
      if (stepTo(a, r, t.home, (a.hp < 35 ? 4 : 1.8) * dt, 15)) { a.gone = true; a.hp = 0; }
      return;
    }
    p.t0 += dt / Math.max(1, S.animals.filter((x) => x.party === p.id && x.hp > 0).length);
    if (p.phase === 'come') {
      const near = metresBetween(a.dir, campDir()) < 120;
      // raiders wait out of sight for dark
      if (p.intent === 'raid' && metresBetween(lead.dir, campDir()) < 220 && !isNightAt(campDir()) && p.t0 < 1200) { r.anim = a === lead ? 'idle' : 'sit'; return; }
      if (p.intent === 'raid' && !p.seen && metresBetween(a.dir, campDir()) < 60) { p.seen = true; logEvent(today(), `The ${t.name} are raiding the camp!`, 'fight'); }
      r.anim = p.intent === 'raid' && near ? 'run' : 'walk';
      const spotAt = a === lead ? p.meet : offset(lead.dir, Math.cos(hashId(a.id)) * 2.5, Math.sin(hashId(a.id)) * 2.5);
      if (stepTo(a, r, spotAt, (r.anim === 'run' ? 3.6 : 2.2) * dt, 1.5) && a === lead) {
        p.phase = p.intent === 'raid' ? 'raid' : 'meet'; p.t0 = 0;
        if (p.phase === 'meet') {
          const greeter = S.council?.stance?.[t.id] === 'avoid' ? null : living().filter((c) => stageOf(c) !== 'child').sort((x, y) => ((y.tongues?.[t.id] || 0) >= 8) - ((x.tongues?.[t.id] || 0) >= 8) || (stageOf(y) === 'elder') - (stageOf(x) === 'elder') || y.words - x.words)[0];
          if (greeter) { const gr = R_(greeter); gr.task = null; begin(greeter, gr, { k: 'greet', party: p.id, t: 8 }); }
          logEvent(today(), `Strangers of the ${t.name} came to the edge of the camp.`, 'trade');
        } else if (!p.seen) { p.seen = true; logEvent(today(), `The ${t.name} are raiding the camp!`, 'fight'); }
      }
      if (p.t0 > 1500) p.phase = 'leave';
      return;
    }
    if (p.phase === 'meet') {
      r.anim = 'talk'; faceTo(r, a.dir, campDir());
      if (Math.random() < dt * 0.25) { say(a.id, a.dir, [pick(['friend', 'trade', 'meat', 'fire', 'stone', 'child'])].concat(Math.random() < 0.5 ? [pick(['sun', 'water', 'house', 'deer'])] : []), t); emit('talk', a.dir, { pitch: 40, who: a.id }); }
      if (p.t0 > 60) { p.phase = 'leave'; t.trust -= 3; logEvent(today(), `The ${t.name} waited, but nobody came out to meet them.`, 'trade'); }
      return;
    }
    // raid: make for the stores, grab what can be carried, hit back at anyone in the way
    const stores = offset(campDir(), 4.5, -3);
    let foe = null, fd = 2.2;
    for (const c of S.creatures) if (c.alive && stageOf(c) !== 'child') { const d = metresBetween(c.dir, a.dir); if (d < fd) { fd = d; foe = c; } }
    if (foe && Math.random() < dt * 0.6) {
      r.anim = 'strike'; faceTo(r, a.dir, foe.dir); emit('hit', foe.dir);
      const ranks = S.tactics?.wall && living().filter((o) => o !== foe && stageOf(o) !== 'child' && ['fight', 'home'].includes(R_(o).task?.k) && metresBetween(o.dir, foe.dir) < 4).length >= 2;   // shoulder to shoulder, blows glance off
      hurt(foe, (16 + Math.random() * 20) * (S.age === 'iron' ? 1.3 : 1) * (ranks ? 0.65 : 1), `wounded by a raider of the ${t.name}`);
      if (!foe.alive) { S.dead[S.dead.length - 1].cause = `killed by raiders of the ${t.name}`; p.killed = (p.killed || 0) + 1; }
      // a raid is for food, not slaughter: after a couple of deaths the raiders grab what they can and go
      if ((p.killed || 0) >= 2 && p.phase === 'raid') { p.phase = 'leave'; logEvent(today(), `The ${t.name} raiders pulled back with blood on their hands.`, 'fight'); }
      return;
    }
    if (foe && R_(foe).task?.foe === a.id) { r.anim = 'strike'; faceTo(r, a.dir, foe.dir); return; }
    if (stepTo(a, r, offset(stores, (hashId(a.id) % 5) - 2, 0), 3.2 * dt, 1.5)) {
      r.anim = 'dig'; a.grab = (a.grab || 0) + dt;
      if (a.grab > 4) {
        const st = S.camp.stores; let take = S.tactics?.guard ? 6 : 10;   // watchers raise the alarm sooner
        for (const k of ['cooked', 'meat', 'plant']) { const g = Math.min(st[k], take); st[k] -= g; take -= g; p.took += g; }
        a.grab = 0; a.carry = true;
        if (S.animals.filter((x) => x.party === p.id && x.hp > 0 && !x.carry).length === 0 || p.t0 > 120) p.phase = 'leave';
      }
    } else r.anim = 'run';
  }
  function partiesTick() {
    if (!S.parties) return;
    for (const p of S.parties.slice()) {
      const left = S.animals.filter((x) => x.party === p.id && x.hp > 0 && !x.gone);
      if (!left.length) partyDone(p);
    }
    S.animals = S.animals.filter((a) => !a.gone);
  }

  // Habit-tier interrupts: hunger and nightfall break off whatever a creature was doing
  const FOOD_TASKS = new Set(['hunt', 'fight', 'flee', 'home', 'sleep', 'rest']);
  function interrupt(c, r, N) {
    const t = r.task; if (!t) return;
    if (t.k === 'fight' || t.k === 'flee' || t.k === 'greet' || t.hold) return;
    const night = isNightAt(campDir());
    if (night && (t.k === 'explore' || t.k === 'hunt' || (t.k === 'gather' && t.res !== 'plant')) && t.phase === 'go') { r.task = null; r.next = 0; return; }
    if (!night && t.k === 'sleep' && t.phase !== 'go') { r.task = null; r.next = 0; return; }
    const starving = N.foodDays < 1.5 || c.hunger > 2;
    if (starving && stageOf(c) !== 'child' && !FOOD_TASKS.has(t.k) && !(t.k === 'gather' && (t.res === 'plant' || t.phase === 'back'))) { r.task = null; r.next = 0; }
  }

  /* ---------- the tick ---------- */
  let senseT = 0, dayAcc = 0, ldAcc = 0;
  function tick(dt, speed) {
    if (!speed) { for (const c of S.creatures) { const r = R_(c); r.prev[0] = c.dir[0]; r.prev[1] = c.dir[1]; r.prev[2] = c.dir[2]; } for (const a of S.animals) { const r = A_(a); r.prev[0] = a.dir[0]; r.prev[1] = a.dir[1]; r.prev[2] = a.dir[2]; } return; }
    const sdt = dt * speed, days = sdt / DAY_S, ld = sdt / TIME.daySeconds;
    dayAcc += days; ldAcc += ld;
    if (dayAcc >= 0.5) { daily(dayAcc, ldAcc); dayAcc = 0; ldAcc = 0; }
    senseT -= sdt;
    const doSense = senseT <= 0; if (doSense) senseT = 0.5;
    const N = needsList();
    for (const c of S.creatures) {
      const r = R_(c);
      r.prev[0] = c.dir[0]; r.prev[1] = c.dir[1]; r.prev[2] = c.dir[2];
      if (!c.alive) { r.anim = 'dead'; continue; }
      r.phase += sdt;
      if (doSense) { sense(c, r); interrupt(c, r, N); }
      if (!r.task) { r.next -= sdt; if (r.next <= 0) { begin(c, r, choose(c, r, N)); } else { r.anim = 'idle'; continue; } }
      run(c, r, sdt, ld);
    }
    for (const a of S.animals) animalTick(a, sdt, days);
    partiesTick();
  }

  /* ---------- for the screens ---------- */
  function moodWord(c) {
    const m = c.mood;
    if (!c.alive) return 'Dead';
    if (c.sick) return `Sick (${SICK[c.sick.k].name})`;
    if (c.hunger > LIFE.hungry.starving) return 'Starving';
    if (m.grief > 35) return 'Grieving';
    if (m.fear > 45) return 'Afraid';
    if (c.hunger > LIFE.hungry.weak) return 'Hungry';
    if (c.cold > 3) return 'Cold';
    if (m.anger > 45) return 'Angry';
    if ((m.shame || 0) > 45) return 'Ashamed';
    if ((m.pride || 0) > 50) return 'Proud';
    if (m.joy > 40) return 'Happy';
    if (c.inj > 30) return 'Hurting';
    return 'Calm';
  }
  const TASK_WORDS = { home: 'Heading back to camp', sleep: 'Sleeping', rest: 'Resting', idle: 'By the fire', follow: 'Following a parent', play: 'Playing', gather: 'Gathering', hunt: 'Hunting', explore: 'Exploring', lightfire: 'Lighting the fire', look: 'Going to see what happened', craft: 'Making', experiment: 'Trying something new', build: 'Building', teach: 'Teaching', talk: 'Talking', heal: 'Tending the sick', fight: 'Fighting off a prowler', flee: 'Running from a prowler', tend: 'Tending a field' };
  function doing(c) {
    const r = R_(c), t = r.task;
    if (!c.alive) return '';
    if (!t) return 'Thinking what to do';
    let s = TASK_WORDS[t.k] || t.k;
    if (t.k === 'gather') s += ' ' + RES_NAMES[t.res].toLowerCase() + (t.phase === 'back' ? ', carrying it home' : '');
    if (t.k === 'craft' || t.k === 'experiment') { const rc = RECIPES.find((x) => x.id === t.rid); if (rc && t.k === 'craft') s += ' a ' + rc.name.toLowerCase(); }
    if ((t.k === 'teach' || t.k === 'talk') && byId(t.who)) s += (t.k === 'teach' ? ' ' : ' with ') + byId(t.who).name;
    if (t.k === 'heal' && byId(t.who)) s = `Tending ${byId(t.who).name}`;
    if (t.k === 'build' && S.camp.shelters[t.id]) s += ` (${Math.round(S.camp.shelters[t.id].prog * 100)}%)`;
    if (t.k === 'idle' && t.ritual) s = S.faith && c.faith ? `Praying to ${S.faith.name}` : 'Singing to the sky';
    return s;
  }
  // what they are doing right now, as they would say it: the action thought, always there, kept to what is really happening
  const PLACE = { forest: 'the trees', grass: 'the grassland', rock: 'the rocks', shore: 'the water', ore: 'the coloured stones', claybank: 'the clay bank' };
  function plan(c) {
    const r = R_(c), t = r.task;
    if (!c.alive) return '';
    if (!t) return "I'm working out what to do next.";
    const who = (id) => byId(id)?.name || 'someone', rc = (id) => (RECIPES.find((x) => x.id === id)?.name || id).toLowerCase();
    const res = t.res ? RES_NAMES[t.res]?.toLowerCase() || t.res : '', place = t.site != null && S.sites[t.site] ? PLACE[S.sites[t.site].k] || 'the land' : 'the land';
    const going = t.phase === 'go';
    switch (t.k) {
      case 'gather': return t.phase === 'back' ? `I'm carrying ${res} back to camp.` : going ? `I'm heading to ${place} for ${res}.` : `I'm gathering ${res} at ${place}.`;
      case 'hunt': return t.phase === 'back' ? (t.kill ? "I'm bringing meat home." : "I'm heading home empty-handed.") : `I'm tracking a grazer${t.spear ? ' with my spear' : ''}.`;
      case 'explore': return `I'm going out past the edge of what we know, to the ${dirWord(t.to) || 'far side'}.`;
      case 'home': return isNightAt(campDir()) ? "I'm heading back to camp before dark." : "I'm heading back to camp.";
      case 'sleep': return "I'm asleep.";
      case 'rest': return t.inside ? "I'm staying under cover until the weather passes." : c.cold > 1 ? "I'm going to the fire to warm up." : (c.sick || c.health < 60) ? "I'm resting until I feel better." : "I'm resting a while.";
      case 'idle': return t.ritual ? (S.faith && c.faith ? `I'm praying to ${S.faith.name}.` : "I'm singing to the sky.") : "I'm sitting by the fire.";
      case 'follow': return `I'm staying close to ${who(t.who)}.`;
      case 'play': return "I'm playing.";
      case 'lightfire': return "I'm getting the fire going.";
      case 'craft': return going ? `I'm going to make a ${rc(t.rid)}.` : `I'm making a ${rc(t.rid)}.`;
      case 'experiment': return `I'm trying something new with what we have.`;
      case 'build': { const sh = S.camp.shelters[t.id]; const kind = sh ? (RECIPES.find((x) => BUILD[x.id]?.kind === sh.kind)?.name || sh.kind).toLowerCase() : 'shelter'; return going ? `I'm going to work on the ${kind}.` : `I'm building the ${kind}.`; }
      case 'tend': return "I'm tending the fields.";
      case 'teach': return `I'm going to teach ${who(t.who)} what I know.`;
      case 'talk': return `I'm going to talk with ${who(t.who)}.`;
      case 'heal': return `I'm looking after ${who(t.who)}.`;
      case 'fight': return "I'm fighting it off!";
      case 'flee': return "I'm running for camp!";
      case 'greet': return "I'm going out to meet the strangers.";
      case 'look': { const ev = (S.sights || []).find((x) => x.id === t.sight); const what = ev ? ev.noun : 'what happened';
        if (t.phase !== 'go') return lateAge() ? `I'm looking closely at ${what}.` : `I'm standing at ${what}.`;
        return lateAge() ? `I'm heading to ${what} to see it for myself, and telling the others.` : AGES.indexOf(S.age) <= AGES.indexOf('copper') ? `I'm going to ${what}. It must mean something.` : `I'm going to see ${what}.`; }
      default: return doing(c);
    }
  }
  function card(c) {
    const age = Math.floor(ageOf(c));
    return {
      id: c.id, name: c.name, age, stage: STAGE[stageOf(c)], gen: c.gen, alive: c.alive, mood: moodWord(c), doing: doing(c), plan: plan(c), side: c.alive && c.mind?.side && today() - c.mind.d < 20 ? c.mind.side : null,
      mind: c.alive && c.mind && today() - c.mind.d < 40 ? c.mind.t : null,
      health: Math.round(c.health), hunger: c.hunger, inj: Math.round(c.inj), fear: Math.round(c.mood.fear), joy: Math.round(c.mood.joy), grief: Math.round(c.mood.grief),
      parents: c.parents.map((id) => byId(id)?.name || S.dead.find((d) => d.id === id)?.name).filter(Boolean),
      mates: c.mates.map((id) => byId(id)?.name).filter(Boolean),
      kids: S.creatures.filter((o) => o.parents.includes(c.id)).map((o) => o.name),
      reads: !!c.reads, speaks: Object.entries(c.tongues || {}).filter(([, n]) => n >= 8).map(([id]) => tribeOf(+id)?.name).filter(Boolean), tactics: (c.tactics || []).map((x) => TACTICS[x]?.name || x),
      skills: Object.entries(c.skills).map(([k, v]) => ({ name: (RECIPES.find((r) => r.id === k) || {}).name || k, v: Math.round(v) })).sort((a, b) => b.v - a.v),
      mem: c.mem.slice(-6).reverse().map((m) => ({ t: m.t, d: m.d, core: !!m.core })),
      instincts: SLIDERS.map((s) => ({ name: s.name, v: c.sl[s.id] })),
      words: c.words, kills: c.kills, made: c.made,
      self: c.alive ? selfImage(c) : [], feel: feelWords(c), needs: c.alive ? needsOf(c) : null,
    };
  }
  function tribe() {
    const live = living(), N = needsList();
    return {
      pop: live.length, kids: live.filter((c) => stageOf(c) === 'child').length, elders: live.filter((c) => stageOf(c) === 'elder').length,
      born: S.stats.born, died: S.stats.died, foodDays: Math.round(N.foodDays), food: Math.round(foodTotal()), stores: Object.fromEntries(Object.entries(S.camp.stores).map(([k, v]) => [k, Math.round(v)])),
      items: { ...S.camp.items }, fire: fireLit(), shelters: S.camp.shelters.map((s) => ({ kind: s.kind, prog: s.prog })), shelterCap: shelterCap(),
      known: RECIPES.filter((r) => knows(r.id)).map((r) => r.name), unknown: RECIPES.filter((r) => !knows(r.id)).length,
      words: Object.entries(S.words).slice(0, 40), temp: Math.round(S.temp ?? tempAt(campDir())), sites: S.sites.filter((s) => s.known).length, sitesAll: S.sites.length,
      traits: describeTraits(S.traits), lifespan: S.traits.lifespan,
      spirit: (() => {
        const f = S.faith, believers = f ? live.filter((c) => c.faith).length : 0;
        return {
          faith: f ? { name: f.name, object: f.object, religion: f.religion, share: Math.round(100 * believers / Math.max(1, live.length)), believers, sacred: f.sacred.map((x) => x.name) } : null,
          wonders: (S.wonders || []).length, path: S.path ? PATH_SAY_NAME[S.path.id] : null,
          healers: live.filter((c) => c.role === 'healer').length, medicine: ['remedy', 'boiling', 'quarantine'].filter(knows).map((k) => RECIPES.find((r) => r.id === k).name),
          sick: live.filter((c) => c.sick).length, plague: live.some((c) => c.sick && c.sick.k === 'plague'),
        };
      })(),
      gate: { fire: knows('firemaking'), pot: knows('pot'), kiln: S.camp.shelters.some((s) => s.kind === 'kiln' && s.prog >= 1), metal: knows('copper'), pop: live.length >= 80 },
      road: (() => {
        const has = (k) => S.camp.shelters.some((s) => s.kind === k && s.prog >= 1);
        if (S.age === 'bronze') return ['The way to the Iron Age', [['Plant fields', fieldsOf().some((f) => f.prog >= 1)], ['Build a granary', has('granary')], ['Burn charcoal', knows('charcoal')], ['Build a forge', has('forge')], ['Smelt iron', knows('iron')]]];
        if (S.age === 'iron') return ['The way to the Classical Age', [['Write things down', knows('writing')], ['Build a longhouse', has('longhouse')], ['Cut stone square', knows('masonry')]]];
        if (S.age === 'classical') return ['The way to the Medieval Age', [['Build a temple', has('temple')], ['Mint coins', knows('coins')], ['Raise stone houses', S.camp.shelters.filter((x) => x.kind === 'stonehouse' && x.prog >= 1).length >= 3], ['Make steel', knows('steel')]]];
        if (S.age === 'medieval') return ['The way to the Industrial Age', [['Build a windmill', has('mill')], ['Raise a castle keep', has('keep')], ['Print books', knows('printing')], ['Fire bricks', knows('brick')], ['Build a steam engine', knows('steam')]]];
        if (S.age === 'industrial') return ['The way to the Modern Age', [['Open a factory', has('factory')], ['Build brick terraces', has('rowhouse')], ['Grow to 120 people', live.length >= 120], ['Harness electricity', knows('electricity')]]];
        if (S.age === 'modern') return ['A modern city', [['Pour concrete', knows('concrete')], ['Build apartment blocks', has('apartment')], ['Open an office tower', has('office')], ['Raise a skyscraper', has('skyscraper')]]];
        return null;
      })(),
      readers: READ_FROM.has(S.age) ? readers() : null,
      ageWait: AGE_MIN[S.age] ? { have: Math.floor((today() - (S.ageSince || 0)) / 360), need: AGE_MIN[S.age] } : null,
    };
  }

  return {
    get state() { return S; }, get creatures() { return S.creatures; }, get animals() { return S.animals; }, get camp() { return S.camp; }, get bodies() { return S.bodies; },
    rt: (id) => rt.get(id), tick, events, card, tribe, doing, moodWord, stageOf, ageOf, living, byId,
    onLog: (f) => { listeners.add(f); return () => listeners.delete(f); },
    log: () => S.log,
    campDir,
    season: () => { const m = planet.months % 12; return Math.floor(((campDir()[1] >= 0 ? m : (m + 6) % 12)) / 3); },
    tribes: () => S.tribes || [], tribeOf, dirWord, setMind, choicesFor: (id) => { const c = byId(id); return c && c.alive ? choose(c, R_(c), needsList(), true) : []; }, mindLed: () => S.mindLed || 0, lifeFacts: (id) => { const c = byId(id); return c ? lifeFacts(c) : null; }, selfOf: (id) => { const c = byId(id); return c ? { said: c.selfSaid?.t || null, stale: !!c.selfStale } : null; }, sawOf: (id) => { const c = byId(id); return c && c.saw && today() - c.saw.d < 10 ? c.saw : null; }, spectacle, asleep: (id) => { const c = byId(id), k = c && R_(c).task?.k; return k === 'sleep' || (k === 'home' && isNightAt(campDir())); }, setCouncil, wardenSeen, wardenVary: () => wardenOn('vary'), wardenLog: () => S.wd?.log || [], today, council: () => S.council || null, parties: () => S.parties || [],
    age: () => S.age, ageName: () => AGE_NAMES[S.age], settlement, lore: () => S.lore || null, placeName: () => S.lore?.town || S.placeName || null, weather: () => S.weather?.k || "clear", temp: () => S.temp,
    faith: () => S.faith || null, believers: () => (S.faith ? living().filter((c) => c.faith).length : 0), awe, wonders: () => S.wonders || [], lastBolt: () => S.lastBolt || null, godAct, whispers: () => S.whispers || 0,
  };
}
