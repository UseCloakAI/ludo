/* Ember & Empire — the Lorekeeper.

   A planet started in a later age needs the past it would have had: a language, a people's name, names for
   the town and the land around it, the neighbours, a few remembered ancestors, what they believe, and a
   chronicle of how they got from the first fire to now. writeLore() builds all of that locally from the
   planet's seed and its founders' instincts, so every later-era start has a history with no network at all.
   The cloud Lorekeeper (behind the minds flag, route not deployed: docs/minds-worker-route.md) can only
   rewrite the wording of the myth and the chronicle; names, dates and facts always come from here. */
import { AGES } from './matter.js';

// a small seeded generator so the same planet always gets the same past
export function rng(seed) {
  let s = (typeof seed === 'number' ? seed : [...String(seed)].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619), 2166136261)) >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pick = (r, a) => a[Math.floor(r() * a.length)];
const shuffle = (r, a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const cap = (s) => s[0].toUpperCase() + s.slice(1);

/* ---------- languages ---------- */
// each people gets its own sound: a handful of consonants and vowels, and the shapes its syllables take
const CONS = ['b', 'd', 'g', 'k', 'l', 'm', 'n', 'p', 'r', 's', 't', 'v', 'z', 'h', 'f', 'th', 'sh', 'kh', 'y', 'w', 'q', 'j'];
const VOWS = ['a', 'e', 'i', 'o', 'u', 'a', 'o', 'a', 'e'];
const DIPH = ['ae', 'ia', 'ou', 'ei', 'au'];
const SHAPES = [['CV', 'CVC', 'CV'], ['CV', 'CV', 'CVC'], ['CVC', 'CV', 'CV'], ['CV', 'CVN', 'CVC'], ['CV', 'CV', 'CVN']];
export function makeLanguage(r) {
  const cons = shuffle(r, CONS).slice(0, 7 + Math.floor(r() * 5));
  const vows = [...new Set(shuffle(r, VOWS).slice(0, 4 + Math.floor(r() * 3)))];
  if (r() < 0.6) vows.push(pick(r, DIPH));
  if (!cons.some((c) => 'lmnrs'.includes(c))) cons.push(pick(r, ['l', 'n', 'r']));
  const nas = shuffle(r, ['n', 'm', 'r', 'l', 's']).slice(0, 2);
  const shapes = pick(r, SHAPES);
  const ends = { people: pick(r, ['i', 'ar', 'en', 'ani', 'ese', 'oth', 'ul', 'ai']), place: pick(r, ['a', 'or', 'um', 'enna', 'eth', 'is', 'ad', 'ova']), god: pick(r, ['', 'a', 'e', 'os', 'ir']) };
  const syl = (rr) => pick(rr, shapes).split('').map((ch) => (ch === 'C' ? pick(rr, cons) : ch === 'N' ? pick(rr, nas) : pick(rr, vows))).join('');
  const word = (rr = r, min = 2, max = 3) => {
    let w = ''; const n = min + Math.floor(rr() * (max - min + 1));
    for (let i = 0; i < n; i++) w += syl(rr);
    w = w.replace(/([aeiouy])[aeiouy]{2,}/g, '$1').replace(/(.)\1+/g, '$1').replace(/^(.{9}).*/, '$1');
    if (r() < 0.2 && /^[^aeiou]/.test(w)) w = pick(rr, ['a', 'e', 'o']) + w;   // now and then a name opens on a vowel
    return w.length < 4 ? w + pick(rr, cons) + pick(rr, vows) : w;
  };
  return { cons, vows, shapes, ends, word, name: (rr = r) => cap(word(rr, 2, 2)), place: (rr = r) => cap(word(rr, 1, 2) + ends.place), people: (root) => cap(root.replace(/[aeiouy]+$/, '') + ends.people) };
}

/* ---------- what each age leaves behind in the telling ---------- */
// spans are rough: years each age lasted before the next began, counted back from now
const SPAN = { stone: 1400, bronze: 520, iron: 430, classical: 480, medieval: 520, industrial: 130, modern: 0 };
const GOV = {
  bronze: (h) => (h.spirit ? 'a priest-chief' : h.social ? 'a council of elders' : 'a war chief'),
  iron: (h) => (h.spirit ? 'priest-kings' : h.ambition ? 'warlords' : 'an elders\' council'),
  classical: (h) => (h.social ? 'an assembly of citizens' : h.spirit ? 'temple priests' : 'a line of kings'),
  medieval: (h) => (h.spirit ? 'a high priest and the temple courts' : h.social ? 'a council of guilds' : 'a crowned house'),
  industrial: (h) => (h.social ? 'an elected parliament' : h.ambition ? 'a chancellor and the factory owners' : 'a crowned house with a parliament beside it'),
  modern: (h) => (h.social ? 'an elected assembly and a prime minister' : h.ambition ? 'a president with wide powers' : 'a quiet parliament'),
};

// one people's whole past, from its sliders, its planet and the era it starts in
export function writeLore({ seed, era, species, sliders = {}, typeId = 'temperate', sites = [], neighbours = 2 }) {
  const r = rng(String(seed) + ':lore');
  const ei = Math.max(0, AGES.indexOf(era));
  const lang = makeLanguage(r);
  const sl = (k) => (sliders[k] ?? 50);
  const h = { morals: sl('morals') >= 55, harsh: sl('morals') < 40, spirit: sl('spirituality') >= 55, curious: sl('curiosity') >= 55, social: sl('sociability') >= 55, careful: sl('caution') >= 55, ambition: sl('ambition') >= 55 };

  const root = lang.word(r, 2, 2), peopleName = lang.people(root), town = lang.place();
  const used = new Set([peopleName, town]);
  const uniq = (f) => { for (let i = 0; i < 12; i++) { const n = f(); if (!used.has(n)) { used.add(n); return n; } } return f(); };
  const person = () => uniq(() => lang.name());

  // the land: every known kind of place gets a name of its own
  const LAND = { forest: ['Wood', 'Forest'], grass: ['Fields', 'Downs', 'Plain'], rock: ['Crags', 'Heights', 'Stones'], shore: ['Shore', 'Strand', 'Bay'], ore: ['Delvings', 'Red Hills', 'Mines'] };
  const places = sites.map((s, i) => ({ site: i, kind: s.k, name: `${uniq(() => cap(lang.word(r, 1, 2)))} ${pick(r, LAND[s.k] || ['Lands'])}` }));
  const placeOf = (k) => (places.find((p) => p.kind === k) || places[0] || { name: `the ${town} hills` }).name;
  const river = `the ${cap(lang.word(r, 1, 2))}`;

  // the neighbours, each with their own tongue
  const others = Array.from({ length: Math.max(1, neighbours) }, (_, i) => {
    const lr = rng(String(seed) + ':n' + i), L = makeLanguage(lr);
    return { name: L.people(L.word(lr, 2, 2)), town: L.place(lr), lang: L };
  });
  const nb = (i) => others[i % others.length].name;

  // belief: a god of the thing that matters most where they live, or the ancestors if they are practical
  const SKY = { temperate: 'the rain', desert: 'the wells', ice: 'the fire', ocean: 'the sea', volcanic: 'the burning mountain', moon: 'the great sky' }[typeId] || 'the sky';
  const god = cap(lang.word(r, 1, 2) + lang.ends.god);
  const belief = h.spirit
    ? { god, text: `They worship ${god}, who they say is ${SKY}. Every home keeps a small shrine to ${god}, and the year turns on ${god}'s feast.` }
    : { god: null, text: `They have few rites. The dead are remembered with a stone on the family wall, and people swear oaths on their grandparents' names.` };

  const values = [
    h.morals ? 'sharing food with anyone at the door' : h.harsh ? 'strength, and taking what the weak cannot hold' : 'paying back what is owed, good or bad',
    h.curious ? 'tinkering, since half their tools began as somebody\'s mistake' : h.careful ? 'full granaries and thick walls' : h.ambition ? 'building bigger than their parents did' : h.social ? 'long talks, and deciding things together' : 'getting on with the work',
  ];
  const customs = shuffle(r, [
    `Children get their real name at seven, after the first harvest they help bring in.`,
    `Weddings last three days and the whole street eats at one table.`,
    `A guest is fed before anyone asks their name.`,
    `The dead are carried once around the ${h.spirit ? 'temple' : 'old hearth'} before burial.`,
    `They greet each other with "${cap(lang.word(r, 1, 2))}", which means something like "warm hearth".`,
    `Every spring they relight every fire in town from one flame kept at the ${ei >= 3 ? 'temple' : 'old hearth'}.`,
    `Debts are written on the doorpost and scrubbed off when paid.`,
    `Fishing boats are named after grandmothers.`,
    `Elders sit nearest the fire, and nobody argues with them before dinner.`,
  ]).slice(0, 3);

  // the chronicle: a few things from every age they lived through, counted back from now
  const heroes = [];
  const hero = (deed) => { const n = person(); heroes.push({ name: n, deed }); return n; };
  const chron = [];
  const lead = ei >= 6 ? 70 : Math.round((SPAN[era] || 100) * 0.2);   // how long they've been in the age they start in
  let yearsAgo = AGES.slice(0, ei).reduce((t, a) => t + SPAN[a], 0) + lead;
  const at = (a, frac) => Math.max(lead + 1, Math.round(yearsAgo - SPAN[a] * frac));
  const add = (y, text) => chron.push({ ago: y, text });
  for (let i = 0; i < ei; i++) {
    const a = AGES[i];
    if (a === 'stone') {
      add(at(a, 0), `A small band of ${species} lit the first fire on the banks of ${river}.`);
      add(at(a, 0.3), `${hero('found the clay beds')} found clay by ${placeOf('shore')} that held its shape in the fire. The first pots were made.`);
      add(at(a, 0.62), h.morals ? `Hunters from ${placeOf('forest')} and the river band agreed to share the winter hunt. The two became one people, the ${peopleName}.` : `The river band drove the hunters out of ${placeOf('forest')} and took the deer runs. They began calling themselves the ${peopleName}.`);
      add(at(a, 0.85), `The first fields were turned at ${placeOf('grass')}. The camp stopped moving with the seasons, and its people named it ${town}.`);
    } else if (a === 'bronze') {
      add(at(a, 0.05), `${hero('mixed the first bronze')} melted green stone with grey and made the first bronze. ${h.ambition ? 'The smith\'s family grew rich on it' : 'The secret was taught to anyone who asked'}.`);
      add(at(a, 0.4), h.harsh ? `${town} raided the ${nb(0)} for their copper and came home with cattle and captives.` : `Traders from the ${nb(0)} first came to ${town}, carrying tin for furs.`);
      add(at(a, 0.75), `${town} was ruled by ${GOV.bronze(h)}. The first wall was raised, of earth and timber.`);
    } else if (a === 'iron') {
      add(at(a, 0.1), `Smiths at the ${placeOf('ore')} learned to work red stone. Iron tools cleared more forest in a generation than bronze had in ten.`);
      add(at(a, 0.45), `${hero('held the bridge')} held the bridge over ${river} against the ${nb(1)} for a day and a night. The ${nb(1)} went home.`);
      add(at(a, 0.8), `${hero('made the first marks')} began scratching tallies of grain into clay. Within a lifetime, scribes kept the granary books. Power passed to ${GOV.iron(h)}.`);
    } else if (a === 'classical') {
      add(at(a, 0.05), `Masons cut the first dressed stone from ${placeOf('rock')}. ${town} rebuilt its old hall in stone.`);
      add(at(a, 0.35), h.spirit ? `The great temple of ${god} was finished after forty years of work.` : `A great stone market was built in the middle of ${town}.`);
      add(at(a, 0.6), `${town} struck its own coins, stamped with ${h.spirit ? `the face of ${god}` : 'a sheaf of wheat'}. Trade with the ${nb(0)} doubled.`);
      add(at(a, 0.85), `${town} was governed by ${GOV.classical(h)}. ${hero('wrote the laws')} wrote the laws on stone tablets by the market.`);
    } else if (a === 'medieval') {
      add(at(a, 0.1), `A long winter and a failed harvest killed one in five. ${h.careful ? 'The granaries built after it were never allowed to run low again' : 'The survivors moved closer together behind the walls'}.`);
      add(at(a, 0.3), `Smiths learned to fold charcoal into iron and make steel.`);
      add(at(a, 0.5), h.harsh || h.ambition ? `${hero('took the crown')} won the war with the ${nb(1)} and built the keep that still stands over ${town}.` : `A keep was built on the hill over ${town}, but its walls were only tested once, by the ${nb(1)}.`);
      add(at(a, 0.75), `Windmills went up across ${placeOf('grass')}. Power rested with ${GOV.medieval(h)}.`);
      add(at(a, 0.92), `${hero('built the first press')} built the first printing press. Books stopped being something only priests owned.`);
    } else if (a === 'industrial') {
      add(at(a, 0.05), `${hero('built the steam engine')} put a boiler to work pumping water out of the ${placeOf('ore')}. Within twenty years there were engines in every mill.`);
      add(at(a, 0.35), `The first factories went up by ${river}. Families came in from the farms for the wages and lived in brick terraces by the works.`);
      add(at(a, 0.65), h.morals ? `Factory workers struck for a shorter day, and won it.` : `Children worked twelve-hour shifts in the mills, and nobody in charge thought it strange.`);
      add(at(a, 0.9), `${town} was run by ${GOV.industrial(h)}. Coal smoke hung over the river most days.`);
    }
    yearsAgo -= SPAN[a];
  }
  if (ei >= 6) {
    add(Math.round(52 + r() * 15), `Wires carried electric light into the first homes in ${town}. Within a generation, towers of concrete and glass rose over the old terraces.`);
    add(Math.round(12 + r() * 20), `The first skyscraper went up in ${town}. Today the city is governed by ${GOV.modern(h)}.`);
  } else if (ei > 0) add(Math.max(1, Math.round(lead * (0.2 + r() * 0.5))), `Today ${town} is governed by ${(GOV[era] || GOV.modern)(h)}.`);

  const myth = h.spirit
    ? `They say ${god} reached down through ${SKY} and pulled the first ${species} out of the mud of ${river}, and the warmth of that hand is why they kept a fire burning ever since.`
    : `Their oldest story tells of a band that followed ${river} until they found a place where the fish jumped into their hands, and stayed. It is not a holy story. They tell it to children at bedtime.`;

  return {
    v: 1, era, people: peopleName, town, river, god: belief.god, belief: belief.text, values, customs, myth,
    gov: ei > 0 ? (GOV[era] || GOV.modern)(h) : null, places, heroes,
    neighbours: others.map((o) => ({ name: o.name, town: o.town })),
    chronicle: chron.sort((a, b) => b.ago - a.ago),
    langSeed: String(seed) + ':lore', source: 'local',
  };
}

// names for people born into a people with lore: their own tongue, not the generic syllables
export function namer(lore) {
  if (!lore) return null;
  const L = makeLanguage(rng(lore.langSeed));
  return (r = Math.random) => L.name(r);
}

// a Stone Age people names its camp from its own first words, once it has become a village
export function nameFromWords(words, r = Math.random) {
  const ws = Object.values(words || {}).filter((w) => w && w.length >= 3);
  if (!ws.length) return null;
  const a = pick(r, ws), b = pick(r, ws);
  return cap((a.slice(0, 3) + b.slice(-3)).replace(/(.)\1\1+/g, '$1$1'));
}

/* ---------- the cloud Lorekeeper (optional) ---------- */
// It may only reword the myth and the chronicle lines. Anything that names the world from outside, or
// brings in a name or a thing the local lore didn't, is thrown away and the local text stays.
const OUTSIDE = /\b(a\.?i\.?|artificial|language model|llm|simulat\w*|game|player|npc|program\w*|computer|prompt|assistant|chatbot|virtual|nvidia|cloak|earth|human\w*)\b/i;
export async function cloudLore(lore, { endpoint = '/api/ember/think', timeout = 12000 } = {}) {
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'include', signal: ctl.signal,
      body: JSON.stringify({ kind: 'lore', lore: { people: lore.people, town: lore.town, myth: lore.myth, chronicle: lore.chronicle.map((c) => c.text) } }) });
    if (!res.ok) return lore;
    const j = await res.json(), out = j.result || {};
    const names = new Set([lore.people, lore.town, lore.god, ...lore.heroes.map((x) => x.name), ...lore.places.map((p) => p.name.split(' ')[0]), ...lore.neighbours.map((n) => n.name)].filter(Boolean));
    const ok = (orig, t) => typeof t === 'string' && t.length > 10 && t.length < orig.length * 2 + 80 && !OUTSIDE.test(t)
      && [...t.matchAll(/\b[A-Z][a-z]{2,}\b/g)].every(([w]) => names.has(w) || orig.includes(w) || /^(The|They|Their|A|An|In|On|At|By|When|Within|After|Every|Its|It|His|Her|She|He|Children|Smiths|Masons|Traders|Families|Wires|Power|Trade|Factory|Hunters|Weddings)$/.test(w));
    const next = { ...lore, chronicle: lore.chronicle.map((c, i) => ({ ...c, text: ok(c.text, out.chronicle?.[i]) ? out.chronicle[i].trim() : c.text })) };
    if (ok(lore.myth, out.myth)) next.myth = out.myth.trim();
    next.source = 'cloud';
    return next;
  } catch { return lore; } finally { clearTimeout(to); }
}
