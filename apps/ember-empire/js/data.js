/* Ember & Empire: every tunable number and list in one place (design doc "Ember & Empire balance plan",
   Tuning knobs). Change values here, not in the screens or the renderer. */

export const VERSION = '0.14.0-beta';

// Time. 1 real minute = 1 in-game month at 1x. The sun runs on its own clock so day and night don't strobe:
// one visible day takes DAY_SECONDS real seconds at 1x.
export const TIME = { monthSeconds: 60, daySeconds: 180, speeds: [1, 2, 4] };

// Planet size (metres). Small planets keep walks short. Target: a Mac running Chrome (Chromebooks later).
export const PLANET = { radius: 3000, chunkQuads: 32, chunksPerFace: { lite: 4, full: 6 } };

export const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];

// Planet types. `level` = player level that unlocks it (Levels and planets).
export const PLANET_TYPES = [
  { id: 'temperate', name: 'Temperate', level: 1, blurb: 'Seas, forests, plains and snowy peaks. The best place for a first people.',
    sea: 0.0, amp: 1.0, ocean: [0.10, 0.30, 0.48], deep: [0.03, 0.12, 0.25], atmo: [0.38, 0.62, 1.0], ice: 0.86, forests: true,
    bands: [[-1, [0.83, 0.77, 0.55]], [0.03, [0.42, 0.62, 0.28]], [0.22, [0.22, 0.42, 0.20]], [0.5, [0.45, 0.41, 0.36]], [0.72, [0.93, 0.94, 0.96]]] },
  { id: 'desert', name: 'Desert', level: 5, blurb: 'Dunes, mesas and rare oases. Water is life and every well is a war.',
    sea: -1.0, amp: 0.9, ocean: [0.12, 0.38, 0.45], deep: [0.05, 0.18, 0.24], atmo: [1.0, 0.72, 0.45], ice: 2,
    bands: [[-1, [0.86, 0.70, 0.46]], [0.15, [0.80, 0.58, 0.36]], [0.45, [0.62, 0.36, 0.24]], [0.75, [0.50, 0.30, 0.22]]] },
  { id: 'ice', name: 'Ice', level: 5, blurb: 'Frozen seas and blue glaciers. Fire is worth more than gold.',
    sea: -0.1, amp: 0.8, ocean: [0.55, 0.72, 0.82], deep: [0.25, 0.42, 0.55], atmo: [0.70, 0.85, 1.0], ice: 0.0,
    bands: [[-1, [0.78, 0.84, 0.88]], [0.2, [0.86, 0.91, 0.95]], [0.5, [0.62, 0.70, 0.78]], [0.7, [0.97, 0.98, 1.0]]] },
  { id: 'ocean', name: 'Ocean', level: 10, blurb: 'Island chains in an endless sea. Boats come before wheels.',
    sea: 0.45, amp: 1.0, ocean: [0.06, 0.32, 0.52], deep: [0.02, 0.10, 0.28], atmo: [0.40, 0.66, 1.0], ice: 0.95, forests: true,
    bands: [[-1, [0.90, 0.84, 0.62]], [0.5, [0.32, 0.60, 0.30]], [0.7, [0.20, 0.42, 0.22]], [0.85, [0.48, 0.44, 0.38]]] },
  { id: 'volcanic', name: 'Volcanic', level: 18, blurb: 'Black rock and glowing rivers. Metal is everywhere, and so is danger.',
    sea: -0.2, amp: 1.2, ocean: [0.95, 0.32, 0.06], deep: [0.55, 0.10, 0.02], atmo: [1.0, 0.45, 0.25], ice: 2, glow: true,
    bands: [[-1, [0.16, 0.13, 0.12]], [0.2, [0.24, 0.20, 0.18]], [0.5, [0.34, 0.28, 0.24]], [0.8, [0.46, 0.40, 0.36]]] },
  { id: 'moon', name: 'Moon', level: 30, blurb: 'Thin air and grey dust under a giant sky. Only the stubborn settle here.',
    sea: -2, amp: 0.7, ocean: [0.5, 0.5, 0.5], deep: [0.4, 0.4, 0.4], atmo: null, ice: 2, craters: true,
    bands: [[-1, [0.42, 0.41, 0.40]], [0.0, [0.55, 0.54, 0.52]], [0.5, [0.66, 0.65, 0.63]]] },
];

// Starting eras (Starting eras table). Influence cost is waived for the first planet.
export const ERAS = [
  { id: 'stone', name: 'Stone Age', starts: 'Your 1 to 3 founders, nothing else', history: 'None, history starts now', cost: 0, pop: 0 },
  { id: 'bronze', name: 'Bronze Age', starts: '1 to 2 tribes, about 40 creatures, villages', history: '1 age', cost: 50, pop: 40 },
  { id: 'iron', name: 'Iron Age', starts: '2 tribes, about 60 creatures, walled towns', history: '2 ages', cost: 75, pop: 60 },
  { id: 'classical', name: 'Classical', starts: '2 to 3 peoples, about 80 creatures, cities and temples', history: '3 ages', cost: 100, pop: 80 },
  { id: 'medieval', name: 'Medieval', starts: '3 peoples, about 95 creatures, kingdoms and castles', history: '4 ages', cost: 150, pop: 95 },
  { id: 'industrial', name: 'Industrial', starts: '3 to 4 nations, 105 thinking creatures plus a crowd, factories and rail', history: '5 ages', cost: 200, pop: 105 },
  { id: 'modern', name: 'Modern', starts: '3 to 4 nations, 105 thinking creatures plus a crowd, offices and skyscrapers', history: '6 ages', cost: 250, pop: 105 },
];

export const PATHS = [
  { id: 'standard', name: 'Standard civic', weight: 55 },
  { id: 'nomadic', name: 'Nomadic', weight: 10 },
  { id: 'theocratic', name: 'Theocratic', weight: 10 },
  { id: 'collective', name: 'Collective', weight: 8 },
  { id: 'ecological', name: 'Ecological', weight: 9 },
  { id: 'militarist', name: 'Militarist', weight: 8 },
];
export const PATH_LEAN_MAX = 10;

// Founder creator
export const BODY_PLANS = [
  { id: 'biped', name: 'Biped', note: 'Hands, best tool use' },
  { id: 'quadruped', name: 'Quadruped', note: '+20% speed and carry, −20% fine crafting' },
  { id: 'sixlimb', name: 'Six-limbed', note: '−10% speed, builds and carries at once' },
];
export const SIZES = [
  { id: 'small', name: 'Small', note: 'Eats less, easier to kill' },
  { id: 'medium', name: 'Medium', note: 'Balanced' },
  { id: 'large', name: 'Large', note: 'Eats 1.5x food, takes 1.5x damage to kill' },
];
export const MEMORY = [
  { id: 'short', name: 'Short', note: 'Forgets fast, adapts fast' },
  { id: 'average', name: 'Average', note: 'Balanced' },
  { id: 'long', name: 'Long', note: 'Remembers long, slow to change ways' },
];
export const REPRODUCTION = [
  { id: 'budding', parents: 1, name: 'Budding', note: 'One parent. Fastest births, near-copies (±3)' },
  { id: 'pairs', parents: 2, name: 'Pairs', note: 'Two parents. The balanced default (±10)' },
  { id: 'trios', parents: 3, name: 'Trios', note: 'Three parents. Slowest births, most variety (±15), teach 10% better' },
];
export const SKIN = ['#c98b5b', '#8a5a3c', '#e3b98f', '#6f8f5a', '#5d7fa6', '#a8624f', '#d9c7a6', '#7b6a8f'];
export const EYES = ['#2b1d12', '#3e7cb1', '#5c9e4a', '#c9a227', '#b0413e', '#9aa3ab'];
export const PATTERNS = ['Plain', 'Spotted', 'Striped', 'Mottled'];

export const SLIDERS = [
  { id: 'morals', name: 'Morals', hi: 'Solves conflict without killing, shares food', lo: 'Raids, takes what it wants' },
  { id: 'curiosity', name: 'Curiosity', hi: 'Experiments a lot', lo: 'Sticks to what works' },
  { id: 'sociability', name: 'Sociability', hi: 'Big tribes, fast teaching', lo: 'Small bands, little teaching' },
  { id: 'caution', name: 'Caution', hi: 'Long lives, avoids danger', lo: 'Bold, explores far' },
  { id: 'spirituality', name: 'Spirituality', hi: 'Strong myths, unity under belief', lo: 'Practical, few rituals' },
  { id: 'ambition', name: 'Ambition', hi: 'Builds big, wants status', lo: 'Content, stable' },
];
export const SLIDER_POINTS = 300;

// Player progression
export const PLAYER = { startLevel: 1, planetSlots: [[1, 1], [5, 2], [10, 3], [18, 4], [30, 5]], laterPlanetCost: 300 };
export const xpToNext = (level) => Math.round(100 * Math.pow(level, 1.5));
export const slotsFor = (level) => PLAYER.planetSlots.reduce((n, [lv, s]) => (level >= lv ? s : n), 1);

// Founder name syllables (local, no AI)
export const SYLLABLES = ['ka', 'ru', 'na', 'to', 'mi', 'sha', 'el', 'or', 'va', 'den', 'lu', 'ti', 'mo', 'rin', 'ash', 'eb', 'ya', 'ko', 'thu', 'ne'];

// Life (roadmap phases 4 to 6, no AI). 1 in-game day = 2 real seconds at 1x, so daily needs are counted in
// days while walks and work play out in real seconds (design doc "Body, health and the living world").
export const LIFE = {
  walk: 1.4, run: 3.6,                 // m/s at 1x, before species speed
  workSeconds: [14, 24],               // real seconds spent at a site per trip
  carry: 30,                           // units a creature brings back per trip
  yieldPerDay: { plant: 3.2, wood: 2.4, branch: 3, fiber: 2.6, tinder: 3, flint: 1.4, granite: 1.2, clay: 2, copperOre: 0.5, fish: 2.2 },
  spoil: { plant: 0.012, meat: 0.04, cooked: 0.012 },   // share lost per day
  eatPerDay: 1,                        // food units per adult per day (children 0.6, large x1.5)
  hungry: { weak: 5, starving: 10, dies: 30 },
  fireFuelPerDay: 0.4,                 // wood per day to keep the camp fire going
  experimentPerDay: 0.008,             // chance a curious adult tries something new on an idle day at camp
  experimentBase: 0.18,                // design doc: 18% base, x0.5 to x2 by curiosity, +10% if related known
  teachPerDay: 0.05,
  birthEvery: { budding: 2, pairs: 2, trios: 3 },   // in-game years per birth for one parent group
  sightDay: 50, sightDusk: 25, sightNight: 10, sightFire: 15, hearLoud: 80, hearTalk: 20,
  outbreakCap: 0.3,
  herdSize: [4, 7], packSize: [2, 3],
  campRadius: 14,
};
