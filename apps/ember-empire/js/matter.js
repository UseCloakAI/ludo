/* Matter (roadmap phase 3, design doc "Hardcoded vs emergent elements"). The engine owns every number:
   12 properties per material, ~20 Stone Age base materials, 8 processes with fixed formulas, and the archetypes
   (shapes) the sim understands with their property thresholds. Creatures (and later the AI) only choose
   inputs, a process and a target shape; the result's properties are always computed here. */

export const PROPS = ['density', 'hardness', 'sharpness', 'flammability', 'ignition', 'burn', 'conductivity', 'malleability', 'durability', 'nutrition', 'toxicity', 'state'];
// state: 0 solid, 50 paste or soft, 100 liquid. ignition is °C / 20 (so 100 = 2,000 °C).

const M = (name, kind, p) => ({ name, kind, props: Object.fromEntries(PROPS.map((k) => [k, p[k] ?? 0])) });
export const MATERIALS = {
  flint: M('Flint', 'stone', { density: 70, hardness: 70, sharpness: 15, durability: 55, conductivity: 10 }),
  granite: M('Granite', 'stone', { density: 80, hardness: 65, sharpness: 5, durability: 80, conductivity: 12 }),
  wood: M('Wood', 'plant', { density: 35, hardness: 30, flammability: 70, ignition: 15, burn: 60, malleability: 10, durability: 45 }),
  branch: M('Branch', 'plant', { density: 30, hardness: 25, flammability: 75, ignition: 14, burn: 45, malleability: 15, durability: 35 }),
  tinder: M('Dry grass', 'plant', { density: 5, hardness: 2, flammability: 95, ignition: 9, burn: 15, malleability: 60, durability: 5 }),
  fiber: M('Plant fiber', 'plant', { density: 10, hardness: 5, flammability: 60, ignition: 12, burn: 10, malleability: 85, durability: 30 }),
  bone: M('Bone', 'animal', { density: 55, hardness: 50, sharpness: 10, durability: 50, flammability: 10, ignition: 30 }),
  hide: M('Hide', 'animal', { density: 25, hardness: 10, flammability: 30, ignition: 18, burn: 15, malleability: 60, durability: 40, toxicity: 10 }),
  sinew: M('Sinew', 'animal', { density: 15, hardness: 8, malleability: 80, durability: 45, flammability: 25, ignition: 15 }),
  clay: M('Clay', 'earth', { density: 60, hardness: 10, malleability: 90, durability: 15, state: 50 }),
  sand: M('Sand', 'earth', { density: 55, hardness: 40, malleability: 30, durability: 10 }),
  water: M('Water', 'water', { density: 40, state: 100, conductivity: 30 }),
  meat: M('Raw meat', 'food', { density: 40, nutrition: 60, toxicity: 15, malleability: 50, durability: 5, flammability: 20, ignition: 15 }),
  berries: M('Berries', 'food', { density: 20, nutrition: 30, malleability: 40, durability: 4, toxicity: 3 }),
  roots: M('Roots', 'food', { density: 35, nutrition: 40, durability: 20, toxicity: 8 }),
  seeds: M('Wild seeds', 'food', { density: 30, nutrition: 35, durability: 60 }),
  fish: M('Fish', 'food', { density: 35, nutrition: 55, toxicity: 12, durability: 4 }),
  ochre: M('Ochre', 'earth', { density: 60, hardness: 25, malleability: 30, durability: 50 }),
  copperOre: M('Green stone', 'stone', { density: 85, hardness: 45, conductivity: 40, durability: 60 }),
  tinOre: M('Grey stone', 'stone', { density: 82, hardness: 40, conductivity: 38, durability: 55 }),
  ironOre: M('Red stone', 'stone', { density: 90, hardness: 60, conductivity: 36, durability: 70 }),
  ash: M('Ash', 'earth', { density: 8, malleability: 40, durability: 5 }),
};

// Age ceilings: results are clamped so the Stone Age can reach its gate but not the next age's tools.
export const CEILINGS = { stone: { sharpness: 60, ignition: 55, hardness: 75 }, bronze: { sharpness: 75, ignition: 70, hardness: 85 }, iron: { sharpness: 90, ignition: 85, hardness: 95 },
  classical: { sharpness: 92, ignition: 88, hardness: 96 }, medieval: { sharpness: 95, ignition: 92, hardness: 98 } };

// The eight verbs. Each takes the input property sets and returns new properties (or null if it can't work).
const clamp = (v) => Math.max(0, Math.min(100, v));
const avg = (ps, k) => ps.reduce((s, p) => s + p[k], 0) / ps.length;
const blend = (ps, w) => Object.fromEntries(PROPS.map((k) => [k, ps.reduce((s, p, i) => s + p[k] * (w ? w[i] : 1 / ps.length), 0)]));
export const PROCESSES = {
  strike(ps, { heat } = {}) {   // knap or smash: hard brittle stone flakes into an edge
    const p = { ...ps[0] };
    if (p.hardness < 35 || p.malleability > 50) return null;
    p.sharpness = clamp(p.sharpness + p.hardness * 0.75); p.durability = clamp(p.durability - 10);
    return p;
  },
  grind(ps) { const p = { ...ps[0] }; p.sharpness = clamp(p.sharpness * 0.4 + p.hardness * 0.15); p.state = Math.max(p.state, 20); p.durability = clamp(p.durability * 0.5); return p; },
  mix(ps) { if (ps.length < 2) return null; const p = blend(ps); p.malleability = clamp(Math.max(...ps.map((q) => q.malleability)) * 0.9); return p; },
  soak(ps) { const p = { ...ps[0] }; p.malleability = clamp(p.malleability + 25); p.hardness = clamp(p.hardness - 8); p.state = clamp(p.state + 15); return p; },
  dry(ps) { const p = { ...ps[0] }; p.malleability = clamp(p.malleability - 25); p.hardness = clamp(p.hardness + 10); p.state = clamp(p.state - 30); p.durability = clamp(p.durability + 10); p.flammability = clamp(p.flammability + 10); return p; },
  bind(ps) {   // join parts with something flexible: the weakest strong link decides
    if (ps.length < 2) return null;
    const cord = ps.reduce((a, b) => (b.malleability > a.malleability ? b : a));
    if (cord.malleability < 55 || cord.durability < 20) return null;
    const p = blend(ps); p.sharpness = Math.max(...ps.map((q) => q.sharpness)); p.hardness = Math.max(...ps.map((q) => q.hardness));
    p.durability = clamp(Math.min(...ps.map((q) => q.durability)) + cord.durability * 0.2);
    return p;
  },
  heat(ps, { heat = 30, sealed = false } = {}) {   // heat in ignition units (30 = open fire ~600 °C, 55 = kiln ~1,100 °C, 75 = forge with bellows)
    const p = { ...ps[0] };
    // wood heated with the air shut out chars instead of burning away
    if (sealed && p.flammability > 50 && heat >= p.ignition) return { ...p, density: 20, hardness: 15, flammability: 95, ignition: 20, burn: 95, malleability: 5, durability: 20, nutrition: 0 };
    if (p.flammability > 50 && heat >= p.ignition) return { ...p, state: 0, burn: 0, flammability: 0, hardness: 2, durability: 2, nutrition: 0, _becomes: 'ash' };
    if (p.malleability > 60 && p.state >= 20 && p.state < 90) {   // clay-like: fires hard
      const f = Math.min(1, heat / 45);
      p.hardness = clamp(p.hardness + 55 * f); p.durability = clamp(p.durability + 50 * f); p.malleability = clamp(p.malleability - 80 * f); p.state = 0;
      return p;
    }
    if (p.conductivity >= 35 && heat >= (p.density >= 88 ? 75 : 55)) { p.malleability = clamp(70); p.state = 100; p.conductivity = clamp(p.conductivity + 30); p.hardness = 40; return p; }   // smelt
    p.durability = clamp(p.durability - 5);
    return p;
  },
  cook(ps, { heat = 30 } = {}) {
    const p = { ...ps[0] };
    if (p.nutrition <= 0 || heat < 15) return null;
    p.toxicity = clamp(p.toxicity * 0.2); p.nutrition = clamp(p.nutrition * 1.15); p.durability = clamp(p.durability + 15);
    return p;
  },
};

// The shapes the engine can simulate. A result only counts as this archetype if it meets the thresholds.
export const ARCHETYPES = {
  blade: { name: 'Blade', need: { sharpness: 40, hardness: 40 } },
  point: { name: 'Point', need: { sharpness: 35, hardness: 35 } },
  handle: { name: 'Handle', need: { hardness: 20, durability: 30 }, max: { density: 70 } },
  container: { name: 'Container', need: { hardness: 35, durability: 35 }, max: { malleability: 40, state: 10 } },
  cord: { name: 'Cord', need: { malleability: 55, durability: 25 } },
  fire: { name: 'Fire', need: { flammability: 55 } },
  shelter: { name: 'Shelter', need: { durability: 30 } },
  wheel: { name: 'Wheel', need: { hardness: 45, durability: 50 } },
  spear: { name: 'Spear', need: { sharpness: 35, hardness: 35, durability: 25 } },
  food: { name: 'Meal', need: { nutrition: 20 }, max: { toxicity: 20 } },
  metal: { name: 'Metal', need: { conductivity: 55 } },
};
export const fits = (props, arch) => {
  const A = ARCHETYPES[arch]; if (!A) return false;
  for (const [k, v] of Object.entries(A.need)) if (props[k] < v) return false;
  for (const [k, v] of Object.entries(A.max || {})) if (props[k] > v) return false;
  return true;
};

/* One crafting step: inputs (material ids or compound ids in the registry), a process, a target archetype.
   Returns { ok, id, props, quality, reason }. Nothing the caller says about the result is used. */
const PAST = { strike: 'struck', grind: 'ground', mix: 'mixed', soak: 'soaked', dry: 'dried', bind: 'bound', heat: 'heated', cook: 'cooked' };
export function createRegistry(saved) {
  const reg = saved ? { ...saved, items: { ...saved.items } } : { items: {}, next: 1 };
  const propsOf = (id) => (MATERIALS[id] ? MATERIALS[id].props : reg.items[id]?.props);
  const nameOf = (id) => (MATERIALS[id] ? MATERIALS[id].name : reg.items[id]?.name || id);
  const dist = (a, b) => Math.sqrt(PROPS.reduce((s, k) => s + (a[k] - b[k]) ** 2, 0)) / Math.sqrt(PROPS.length) ;

  function craft({ inputs, process, arch, heat, sealed, age = 'stone', name }) {
    const ps = inputs.map(propsOf);
    if (ps.some((p) => !p)) return { ok: false, reason: 'unknown input' };
    const fn = PROCESSES[process]; if (!fn) return { ok: false, reason: 'unknown process' };
    let out = fn(ps, { heat, sealed });
    if (!out) return { ok: false, reason: `${process} does nothing to that` };
    const becomes = out._becomes; delete out._becomes;
    if (becomes) return { ok: false, reason: 'it burned away', becomes };
    const cap = CEILINGS[age] || {};
    for (const [k, v] of Object.entries(cap)) if (out[k] > v) out[k] = v;
    for (const k of PROPS) out[k] = Math.round(out[k]);
    if (arch && !fits(out, arch)) return { ok: false, reason: `not good enough for a ${ARCHETYPES[arch].name.toLowerCase()}`, props: out };
    // novelty registry: anything within 10% of a known result merges into it
    for (const [id, it] of Object.entries(reg.items)) if (it.arch === arch && dist(it.props, out) < 10) return { ok: true, id, props: it.props, name: it.name, known: true };
    const id = 'c' + reg.next++;
    reg.items[id] = { props: out, arch: arch || null, name: name || `${inputs.map(nameOf).join(' and ')} ${arch ? ARCHETYPES[arch].name.toLowerCase() : PAST[process] || process}`, from: { inputs, process } };
    return { ok: true, id, props: out, name: reg.items[id].name, known: false };
  }
  return { craft, propsOf, nameOf, get state() { return reg; } };
}

/* The Stone Age recipe book the habit tier knows how to try (no AI): each step is a real craft() call, so a
   recipe only works if the physics says so. `needs` = materials gathered, `tool` = items that must exist first. */
export const RECIPES = [
  { id: 'flake', name: 'Flint flake', arch: 'blade', steps: [{ inputs: ['flint'], process: 'strike', arch: 'blade' }], needs: { flint: 1 }, tier: 0 },
  { id: 'point', name: 'Stone point', arch: 'point', steps: [{ inputs: ['flint'], process: 'strike', arch: 'point' }], needs: { flint: 1 }, tier: 0 },
  { id: 'cord', name: 'Cord', arch: 'cord', steps: [{ inputs: ['fiber'], process: 'dry', arch: 'cord' }], needs: { fiber: 2 }, tier: 0 },
  { id: 'firemaking', name: 'Fire making', arch: 'fire', steps: [{ inputs: ['tinder'], process: 'strike', arch: 'fire', check: 'firemaking' }], needs: { tinder: 1, wood: 2 }, tier: 1 },
  { id: 'spear', name: 'Spear', arch: 'spear', steps: [{ inputs: ['point', 'branch', 'cord'], process: 'bind', arch: 'spear' }], needs: { flint: 1, branch: 1, fiber: 2 }, requires: ['point', 'cord'], tier: 1 },
  { id: 'cooking', name: 'Cooking', arch: 'food', steps: [{ inputs: ['meat'], process: 'cook', arch: 'food', heat: 30 }], needs: { meat: 1 }, requires: ['fire'], tier: 2 },
  { id: 'leanto', name: 'Lean-to', arch: 'shelter', steps: [{ inputs: ['branch', 'fiber'], process: 'bind', arch: 'shelter' }], needs: { branch: 6, fiber: 3 }, requires: ['cord'], tier: 1 },
  { id: 'clothing', name: 'Hide clothing', arch: 'shelter', steps: [{ inputs: ['hide'], process: 'dry' }, { inputs: ['_prev', 'sinew'], process: 'bind' }], needs: { hide: 1, sinew: 1 }, requires: ['flake'], tier: 2 },
  { id: 'pot', name: 'Fired pot', arch: 'container', steps: [{ inputs: ['clay', 'water'], process: 'mix' }, { inputs: ['_prev'], process: 'heat', heat: 32, arch: 'container' }], needs: { clay: 2 }, requires: ['fire'], tier: 2 },
  { id: 'pithouse', name: 'Pit house', arch: 'shelter', steps: [{ inputs: ['wood', 'clay'], process: 'mix', arch: 'shelter' }], needs: { wood: 8, clay: 4 }, requires: ['leanto', 'flake'], tier: 3 },
  { id: 'kiln', name: 'Kiln', arch: 'container', steps: [{ inputs: ['clay', 'granite'], process: 'mix' }, { inputs: ['_prev'], process: 'heat', heat: 40, arch: 'container' }], needs: { clay: 6, granite: 4 }, requires: ['pot'], tier: 3, heatReach: 55 },
  { id: 'copper', name: 'Smelted copper', arch: null, steps: [{ inputs: ['copperOre'], process: 'heat', heat: 55, arch: 'metal' }], needs: { copperOre: 2 }, requires: ['kiln'], at: 'kiln', tier: 4 },
  // Farming to writing. `at` = a building that has to stand finished; `uses` = made items used up.
  { id: 'marks', name: 'Tally marks', arch: null, steps: [{ inputs: ['bone'], process: 'strike' }], needs: { bone: 1 }, requires: ['flake'], tier: 2, idea: true },
  { id: 'farming', name: 'Planted field', arch: 'food', steps: [{ inputs: ['seeds'], process: 'soak', arch: 'food' }], needs: { plant: 20, fiber: 2 }, requires: ['point', 'pot'], tier: 2, idea: true },
  // medicine: a poultice of chewed leaves, water boiled before drinking, and keeping the sick apart
  { id: 'remedy', name: 'Herb remedy', arch: 'food', steps: [{ inputs: ['seeds'], process: 'soak', arch: 'food' }], needs: { plant: 6, fiber: 1 }, requires: ['pot', 'cooking'], tier: 3, idea: true, cure: true },
  { id: 'boiling', name: 'Boiled water', arch: 'food', steps: [{ inputs: ['seeds'], process: 'soak', arch: 'food' }], needs: { wood: 2 }, requires: ['pot', 'remedy'], tier: 3, idea: true, cure: true },
  { id: 'quarantine', name: 'Keeping the sick apart', arch: 'food', steps: [{ inputs: ['seeds'], process: 'soak', arch: 'food' }], needs: { plant: 1 }, requires: ['remedy', 'granary'], tier: 6, idea: true, cure: true },
  { id: 'granary', name: 'Granary', arch: 'shelter', steps: [{ inputs: ['wood', 'clay'], process: 'mix', arch: 'shelter' }], needs: { wood: 8, clay: 6 }, requires: ['farming', 'pot'], tier: 3, building: true },
  { id: 'glyphs', name: 'Painted signs', arch: null, steps: [{ inputs: ['clay', 'fiber'], process: 'mix' }, { inputs: ['_prev'], process: 'dry' }], needs: { clay: 2 }, requires: ['marks', 'pot'], tier: 3, idea: true },
  { id: 'longhouse', name: 'Longhouse', arch: 'shelter', steps: [{ inputs: ['clay', 'fiber'], process: 'mix' }, { inputs: ['_prev'], process: 'dry', arch: 'shelter' }], needs: { wood: 14, clay: 10, fiber: 6 }, requires: ['pithouse', 'kiln'], tier: 4, building: true },
  { id: 'charcoal', name: 'Charcoal', arch: 'fire', steps: [{ inputs: ['wood'], process: 'heat', heat: 40, sealed: true, arch: 'fire' }], needs: { wood: 4 }, requires: ['kiln'], at: 'kiln', tier: 4 },
  { id: 'bronze', name: 'Bronze', arch: null, steps: [{ inputs: ['copperOre', 'tinOre'], process: 'mix' }, { inputs: ['_prev'], process: 'heat', heat: 60, arch: 'metal' }], needs: { copperOre: 2, tinOre: 1 }, requires: ['copper'], at: 'kiln', tier: 5 },
  { id: 'forge', name: 'Forge', arch: 'container', steps: [{ inputs: ['clay', 'granite'], process: 'mix' }, { inputs: ['_prev'], process: 'heat', heat: 40, arch: 'container' }], needs: { clay: 6, granite: 8 }, requires: ['bronze', 'charcoal'], tier: 5, building: true, heatReach: 80 },
  { id: 'iron', name: 'Smelted iron', arch: null, steps: [{ inputs: ['ironOre'], process: 'heat', heat: 78, arch: 'metal' }], needs: { ironOre: 2 }, uses: { charcoal: 1 }, requires: ['forge'], at: 'forge', tier: 6 },
  { id: 'writing', name: 'Writing', arch: null, steps: [{ inputs: ['clay', 'fiber'], process: 'mix' }], needs: { clay: 1 }, requires: ['glyphs', 'granary', 'bronze'], tier: 6, idea: true },
  // Classical: dressed stone, stone houses, temples, coins. `age` = the age a recipe belongs to (era starts and
  // the age gates read it); `gate` marks the discovery that opens that age.
  { id: 'masonry', name: 'Dressed stone', arch: 'shelter', steps: [{ inputs: ['granite'], process: 'strike', arch: 'shelter' }], needs: { granite: 6 }, requires: ['iron', 'writing'], tier: 7, idea: true, age: 'classical', gate: true },
  { id: 'stonehouse', name: 'Stone house', arch: 'shelter', steps: [{ inputs: ['granite', 'clay'], process: 'mix', arch: 'shelter' }], needs: { granite: 14, clay: 6, wood: 6 }, requires: ['masonry'], tier: 7, building: true, age: 'classical' },
  { id: 'temple', name: 'Temple', arch: 'shelter', steps: [{ inputs: ['granite', 'clay'], process: 'mix', arch: 'shelter' }], needs: { granite: 24, wood: 8, clay: 4 }, requires: ['masonry', 'writing'], tier: 7, building: true, age: 'classical' },
  { id: 'coins', name: 'Coins', arch: null, steps: [{ inputs: ['copperOre', 'tinOre'], process: 'mix' }, { inputs: ['_prev'], process: 'heat', heat: 60, arch: 'metal' }], needs: { copperOre: 2, tinOre: 1 }, requires: ['bronze', 'writing'], at: 'forge', tier: 7, age: 'classical', item: true },
  // Medieval: steel, mills, timber towns, castles, printing
  { id: 'steel', name: 'Steel', arch: null, steps: [{ inputs: ['ironOre'], process: 'heat', heat: 82, arch: 'metal' }], needs: { ironOre: 3 }, uses: { charcoal: 1 }, requires: ['iron', 'masonry'], at: 'forge', tier: 8, age: 'medieval', gate: true, item: true },
  { id: 'mill', name: 'Windmill', arch: 'shelter', steps: [{ inputs: ['granite', 'wood'], process: 'mix', arch: 'shelter' }], needs: { wood: 20, granite: 10 }, requires: ['masonry', 'farming'], tier: 8, building: true, age: 'medieval' },
  { id: 'timberhouse', name: 'Timber house', arch: 'shelter', steps: [{ inputs: ['wood', 'clay'], process: 'mix', arch: 'shelter' }], needs: { wood: 18, clay: 6, granite: 4 }, requires: ['steel', 'masonry'], tier: 8, building: true, age: 'medieval' },
  { id: 'keep', name: 'Castle keep', arch: 'shelter', steps: [{ inputs: ['granite', 'clay'], process: 'mix', arch: 'shelter' }], needs: { granite: 40, wood: 10, clay: 6 }, requires: ['steel', 'masonry'], tier: 8, building: true, age: 'medieval' },
  { id: 'printing', name: 'Printing', arch: null, steps: [{ inputs: ['clay', 'fiber'], process: 'mix' }], needs: { clay: 1, fiber: 2 }, requires: ['writing', 'steel'], tier: 8, idea: true, age: 'medieval' },
  // Industrial: brick, steam, terraces, factories
  { id: 'brick', name: 'Fired brick', arch: 'shelter', steps: [{ inputs: ['clay', 'sand'], process: 'mix' }, { inputs: ['_prev'], process: 'heat', heat: 55, arch: 'shelter' }], needs: { clay: 4, sand: 2 }, requires: ['steel', 'kiln'], at: 'kiln', tier: 9, age: 'industrial' },
  { id: 'steam', name: 'Steam engine', arch: null, steps: [{ inputs: ['ironOre'], process: 'heat', heat: 82, arch: 'metal' }], needs: { ironOre: 4, wood: 10 }, requires: ['steel', 'brick', 'printing'], at: 'forge', tier: 9, idea: true, age: 'industrial', gate: true },
  { id: 'rowhouse', name: 'Brick terrace', arch: 'shelter', steps: [{ inputs: ['clay', 'sand'], process: 'mix' }, { inputs: ['_prev'], process: 'heat', heat: 55, arch: 'shelter' }], needs: { clay: 20, sand: 6, wood: 8 }, requires: ['brick'], tier: 9, building: true, age: 'industrial' },
  { id: 'factory', name: 'Factory', arch: 'shelter', steps: [{ inputs: ['clay', 'sand'], process: 'mix' }, { inputs: ['_prev'], process: 'heat', heat: 55, arch: 'shelter' }], needs: { clay: 30, granite: 10, ironOre: 8 }, requires: ['steam', 'brick'], tier: 9, building: true, age: 'industrial' },
  // Modern: electricity, concrete, flats, offices and towers
  { id: 'electricity', name: 'Electricity', arch: 'metal', steps: [{ inputs: ['copperOre'], process: 'heat', heat: 60, arch: 'metal' }], needs: { copperOre: 4 }, requires: ['steam', 'copper'], at: 'factory', tier: 10, idea: true, age: 'modern', gate: true },
  { id: 'concrete', name: 'Concrete', arch: 'shelter', steps: [{ inputs: ['granite', 'sand', 'water'], process: 'mix' }, { inputs: ['_prev'], process: 'dry', arch: 'shelter' }], needs: { granite: 4, sand: 4 }, requires: ['steam'], at: 'factory', tier: 10, age: 'modern' },
  { id: 'apartment', name: 'Apartment block', arch: 'shelter', steps: [{ inputs: ['granite', 'sand', 'water'], process: 'mix' }, { inputs: ['_prev'], process: 'dry', arch: 'shelter' }], needs: { granite: 30, sand: 20, ironOre: 6 }, requires: ['concrete', 'steel'], tier: 10, building: true, age: 'modern' },
  { id: 'office', name: 'Office tower', arch: 'shelter', steps: [{ inputs: ['granite', 'sand', 'water'], process: 'mix' }, { inputs: ['_prev'], process: 'dry', arch: 'shelter' }], needs: { granite: 40, sand: 30, ironOre: 10 }, requires: ['concrete', 'electricity'], tier: 10, building: true, age: 'modern' },
  { id: 'skyscraper', name: 'Skyscraper', arch: 'shelter', steps: [{ inputs: ['granite', 'sand', 'water'], process: 'mix' }, { inputs: ['_prev'], process: 'dry', arch: 'shelter' }], needs: { granite: 80, sand: 60, ironOre: 30 }, requires: ['office', 'steel'], tier: 11, building: true, age: 'modern' },
];
// the ages in order, the discovery that opens each, and which age a recipe belongs to
export const AGES = ['stone', 'bronze', 'iron', 'classical', 'medieval', 'industrial', 'modern'];
export const AGE_GATE = { bronze: 'bronze', iron: 'iron', classical: 'masonry', medieval: 'steel', industrial: 'steam', modern: 'electricity' };
export const ageOfRecipe = (rc) => rc.age || (rc.tier >= 6 ? 'iron' : rc.tier >= 5 ? 'bronze' : 'stone');

/* Run a recipe through the engine. Returns { ok, quality (0..100), result, reason }. `skill` 0..100 shifts quality. */
export function attempt(reg, recipe, { skill = 50, age = 'stone', known = {} } = {}) {
  let prev = null, last = null;
  for (const [n, s] of recipe.steps.entries()) {
    const inputs = s.inputs.map((i) => (i === '_prev' ? prev : known[i] || i));
    if (s.check === 'firemaking') {
      // striking flint over dry grass: needs flint hard enough to spark and tinder that catches
      const f = reg.propsOf('flint'), t = reg.propsOf('tinder');
      if (!(f.hardness >= 60 && t.flammability >= 80)) return { ok: false, reason: 'no spark catches' };
      last = { ok: true, id: 'fire', props: { ...t, flammability: 100 }, name: 'Fire' };
      prev = 'fire'; continue;
    }
    last = reg.craft({ inputs, process: s.process, arch: s.arch, heat: s.heat, sealed: s.sealed, age, name: n === recipe.steps.length - 1 ? recipe.name : `${recipe.name} (part)` });
    if (!last.ok) return { ok: false, reason: last.reason };
    prev = last.id;
  }
  const quality = Math.round(Math.max(5, Math.min(100, 40 + skill * 0.6 + (last.props?.durability ?? 30) * 0.1)));
  return { ok: true, result: last, quality };
}
