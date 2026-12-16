/* The Shaper's fallback (design doc "Species traits and the Shaper"). Until the AI Shaper exists, a species'
   body numbers are drawn at random inside the same limits and trade-off budget, from the planet's seed, so the
   same planet always gets the same species. Phases 1 to 10 use this draw. */
import { rng } from './noise.js';

const RANGES = {
  lifespan: [20, 60, 35], adultAt: [0.15, 0.30, 0.28], birth: [0.5, 1.5, 1], speed: [0.7, 1.3, 1], strength: [0.7, 1.3, 1],
  stamina: [0.7, 1.3, 1], food: [0.7, 1.4, 1], sight: [0.8, 1.2, 1], night: [0.2, 0.6, 0.3], comfort: [-10, 10, 0],
  disease: [0.7, 1.3, 1], healing: [0.7, 1.3, 1], learning: [0.85, 1.15, 1],
  hearing: [-15, 15, 0],   // how much quieter (minus) or louder (plus) a sound must be before they hear it
};
// points for a step above average (food need and adult age count the other way: needing more food is a cost)
const COST = { lifespan: (v) => (v - 35) / 5, birth: (v) => (v - 1) * 10, speed: (v) => (v - 1) * 10, strength: (v) => (v - 1) * 10, stamina: (v) => (v - 1) * 8,
  food: (v) => -(v - 1) * 10, sight: (v) => (v - 1) * 10, night: (v) => (v - 0.3) * 10, disease: (v) => (v - 1) * 8, healing: (v) => (v - 1) * 8, learning: (v) => (v - 1) * 20, hearing: (v) => -v / 3 };

export function shapeSpecies(species, sliders, planetType, seed) {
  const r = rng(seed ^ 0x5eed5eed);
  const t = {};
  for (const [k, [lo, hi, mid]] of Object.entries(RANGES)) {
    const spread = (hi - lo) * 0.22;
    t[k] = Math.max(lo, Math.min(hi, mid + (r() + r() - 1) * spread));
  }
  // realism: size leans life and breeding; body plan leans speed
  if (species.size === 'large') { t.lifespan += 6; t.birth -= 0.12; t.strength += 0.1; t.food = Math.max(t.food, 1.1); }
  if (species.size === 'small') { t.lifespan -= 6; t.birth += 0.12; t.strength -= 0.1; t.food = Math.min(t.food, 0.9); }
  if (species.body === 'quadruped') t.speed += 0.12;
  if (species.body === 'sixlimb') t.speed -= 0.06;
  if (species.memory === 'long') t.learning -= 0.03; if (species.memory === 'short') t.learning += 0.03;
  t.comfort += { ice: -8, desert: 7, volcanic: 5 }[planetType] || 0;
  t.lifespan += ((sliders.caution ?? 50) - 50) * 0.06;
  // paired limits
  const lifeBirth = (t.lifespan / 35) * t.birth;
  if (lifeBirth > 1.2) t.birth = (1.2 * 35) / t.lifespan; if (lifeBirth < 0.8) t.birth = (0.8 * 35) / t.lifespan;
  if (t.speed > 1.15 && t.strength > 1.15) t.food = Math.max(t.food, 1.2);
  if (t.learning > 1.1) t.adultAt = Math.max(t.adultAt, 0.25);
  // clamp, then trim the budget to within 5 points of zero
  const clampAll = () => { for (const [k, [lo, hi]] of Object.entries(RANGES)) t[k] = Math.max(lo, Math.min(hi, t[k])); };
  clampAll();
  for (let i = 0; i < 40; i++) {
    const total = Object.entries(COST).reduce((s, [k, f]) => s + f(t[k]), 0);
    if (Math.abs(total) <= 5) break;
    for (const k of Object.keys(COST)) t[k] += (RANGES[k][2] - t[k]) * 0.12;   // pull every trait toward average
    clampAll();
  }
  t.lifespan = Math.round(t.lifespan);
  for (const k of Object.keys(t)) if (k !== 'lifespan') t[k] = Math.round(t[k] * 100) / 100;
  return t;
}

// The species card in plain words
export function describeTraits(t) {
  const w = [];
  w.push(t.lifespan >= 42 ? 'long-lived' : t.lifespan <= 28 ? 'short-lived' : `lives about ${t.lifespan} years`);
  if (t.birth >= 1.15) w.push('quick to breed'); else if (t.birth <= 0.85) w.push('slow to breed');
  if (t.speed >= 1.12) w.push('fast'); else if (t.speed <= 0.88) w.push('slow-footed');
  if (t.strength >= 1.12) w.push('strong'); else if (t.strength <= 0.88) w.push('slight');
  if (t.sight >= 1.1) w.push('sharp-eyed'); if (t.night >= 0.45) w.push('sees well at night');
  if (t.food >= 1.15) w.push('hungry'); else if (t.food <= 0.85) w.push('eats little');
  if (t.disease >= 1.12) w.push('hardy against sickness'); else if (t.disease <= 0.88) w.push('catches sickness easily');
  if (t.learning >= 1.08) w.push('quick to learn');
  if ((t.hearing || 0) <= -6) w.push('keen-eared'); else if ((t.hearing || 0) >= 6) w.push('hard of hearing');
  if (t.comfort >= 5) w.push('likes heat'); else if (t.comfort <= -5) w.push('likes the cold');
  return w.join(', ');
}
