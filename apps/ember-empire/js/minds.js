/* Ember & Empire — minds: the Thought and Council tiers that sit on top of life.js's Habit tier.

   Habit (life.js) runs every tick for everyone and never waits on anything. This file adds, behind a flag:
   - Thought: now and then a person reflects on their day and settles on what they mean to do next. That
     becomes a nudge on their habit choices and, when it matters, a memory.
   - Council: once a season the band as a whole settles how it feels about each neighbour and what to put
     its effort into.
   Thoughts come from a provider. 'local' writes them here from the person's own state and needs no network;
   'cloud' asks Ludo's Worker (/api/ember/think, worker/ember.js: Cloak's models, then donated keys) and falls
   back to local on any failure. Everything a provider returns passes the Warden before it touches the world.
   Requests share one token bucket (70 a minute by default) and are batched, several people per request. */

import { api } from './api.js';

export const INTENTS = {
  food: ['gather', 'hunt', 'tend'],
  build: ['build', 'startbuild'],
  craft: ['craft'],
  explore: ['explore'],
  kin: ['talk', 'teach', 'follow'],
  rest: ['idle', 'rest'],
};
const FOCI = ['food', 'build', 'craft', 'explore', 'kin'];
const STANCES = ['welcome', 'wary', 'avoid'];

/* ---------- the Warden: what may come back from a provider ---------- */
// Words that would break the world: nobody here knows they are made, and nobody talks like a machine.
const OUT_OF_WORLD = /\b(a\.?i\.?|artificial|language model|llm|model|simulat\w*|game|player|npc|program\w*|code|computer|prompt|tokens?|assistant|chatbot|virtual|pixels?|render\w*|server|nvidia|cloak|developer|users?|as an? (?:ai|assistant))\b/i;
const DESPAIR = /\b(nothing (?:is real|matters)|not real|we are not alive|none of this is real|meaningless|pointless|just a (?:story|dream))\b/i;
// Things a people can only speak of once they have them: the word, and what they must know first
const LATER = [
  [/\b(bronze)\b/i, 'bronze'], [/\b(iron|steel)\b/i, 'iron'], [/\b(copper|metal)\b/i, 'copper'], [/\b(pots?|pottery)\b/i, 'pot'],
  [/\b(writ\w*|letters?|books?|scrolls?)\b/i, 'writing'], [/\b(fields?|farm\w*|plough|seeds)\b/i, 'farming'], [/\b(kiln)\b/i, 'kiln'],
  [/\b(forge|smith\w*)\b/i, 'forge'], [/\b(granar\w*)\b/i, 'granary'], [/\b(longhouse|hall)\b/i, 'longhouse'],
  // later ages: towns, temples and coins, then castles and books, then engines, then wires and towers
  [/\b(cit(?:y|ies)|temples?|masons?|money|coins?|markets?)\b/i, 'masonry'], [/\b(kings?|queens?|castles?|keeps?|mills?|school|clocks?|hours?)\b/i, 'steel'],
  [/\b(books?|print\w*|newspapers?)\b/i, 'printing'], [/\b(engines?|machines?|factor(?:y|ies)|trains?|rail\w*|steam|coal)\b/i, 'steam'],
  [/\b(electric\w*|lights?|wires?|phones?|cars?|offices?|towers?|skyscrapers?|minutes?)\b/i, 'electricity'],
];
const NEVER = /\b(wheel\w*|guns?|robots?|internet|seconds?)\b/i;
const words = (s) => new Set(s.toLowerCase().replace(/[^a-z' ]/g, ' ').split(/\s+/).filter((w) => w.length > 2));
function similar(a, b) { const A = words(a), B = words(b); if (!A.size || !B.size) return 0; let n = 0; for (const w of A) if (B.has(w)) n++; return n / Math.min(A.size, B.size); }

export function warden(out, { known, history, can }) {
  if (!out || typeof out.thought !== 'string') return { ok: false, why: 'empty' };
  let t = out.thought.replace(/\s+/g, ' ').replace(/^["“']|["”']$/g, '').trim();
  if (!t) return { ok: false, why: 'empty' };
  if (t.length > 220) { const cut = t.slice(0, 220); t = cut.slice(0, Math.max(cut.lastIndexOf('.'), cut.lastIndexOf('!'), cut.lastIndexOf('?')) + 1) || cut; }
  if (OUT_OF_WORLD.test(t)) return { ok: false, why: 'out of world' };
  if (DESPAIR.test(t)) return { ok: false, why: 'despair' };
  if (NEVER.test(t)) return { ok: false, why: 'unknown thing' };
  for (const [re, need] of LATER) if (re.test(t) && !known[need]) return { ok: false, why: 'not yet known' };
  if ((history || []).some((h) => similar(h, t) > 0.7)) return { ok: false, why: 'repeating' };
  const intent = INTENTS[out.intent] ? out.intent : null;
  // the act they chose must be one of the things they can actually do right now; anything else is dropped, not obeyed
  // what they say of themselves passes the same checks as a thought; a bad one is simply left out
  let self = typeof out.self === 'string' ? out.self.replace(/\s+/g, ' ').replace(/^["“']|["”']$/g, '').trim().slice(0, 120) : '';
  if (self && (OUT_OF_WORLD.test(self) || DESPAIR.test(self) || NEVER.test(self) || LATER.some(([re, need]) => re.test(self) && !known[need]))) self = '';
  let side = typeof out.side === 'string' ? out.side.replace(/\s+/g, ' ').replace(/^["“']|["”']$/g, '').trim().slice(0, 140) : '';
  if (side && (OUT_OF_WORLD.test(side) || DESPAIR.test(side) || NEVER.test(side) || LATER.some(([re, need]) => re.test(side) && !known[need]))) side = '';
  const act = typeof out.act === 'string' && (can || []).includes(out.act.trim()) ? out.act.trim() : null;
  return { ok: true, thought: t, intent, act, self: self || null, side: side || null, weight: Math.max(0, Math.min(1, +out.weight || 0.5)) };
}

/* ---------- the local provider: thoughts written from a person's own state ---------- */
const pickR = (r, a) => a[Math.floor(r() * a.length)];
function localThought(p, r) {
  const lines = [];
  const add = (w, intent, ...opts) => lines.push([w, intent, opts]);
  const { hunger, mood, mate, kid, lost, raidedBy, metWith, season, weather, wants, untried, cold, sick, stage, fire } = p;
  if (hunger > 1) add(3 + hunger, 'food', 'My belly is empty. I will look for roots before dark.', 'There is not enough to eat. Tomorrow I go out early.', `The ${season === 'winter' ? 'cold months are hard' : 'stores are thin'}. Food first, then the rest.`);
  if (sick) add(3, 'rest', 'My body is heavy. I should stay by the fire until this passes.', 'The fever will go if I keep still and warm.');
  if (cold) add(2.5, 'build', 'The nights bite. We need more roofs.', 'Too many of us sleep in the open. Another house would help.');
  if (raidedBy) add(2 + mood.anger / 30 + mood.fear / 40, 'kin', `The ${raidedBy} came in the dark. I will keep the young ones close.`, `I do not trust the ${raidedBy}. Next time we will be ready.`, `They took our food. I will not forget the ${raidedBy}.`);
  if (metWith) add(1.4, 'kin', `The ${metWith} speak strangely, but they brought good stone.`, `I learned a word of the ${metWith} today. Maybe more will come.`);
  if (lost) add(2 + mood.grief / 25, 'kin', `I keep thinking of ${lost}. The camp is quieter without them.`, `${lost} would have known what to do.`, `I sat where ${lost} used to sit.`);
  if (kid) add(1.2, 'kin', `${kid} is growing fast. I should show them what I know.`, `${kid} tried to knock a flake today and cut a thumb. Next time I will watch.`);
  if (mate) add(0.8, 'kin', `${mate} and I should go out together tomorrow.`, `I am glad of ${mate}.`);
  if (untried) add(1 + p.curiosity * 2, 'craft', `I wonder what ${untried} would do in a hot fire.`, `If we put ${untried} to the fire, something new might come of it.`);
  if (wants) add(1.2, 'food', `We are short of ${wants}. I know where to find some.`, `Someone should bring back ${wants}. It may as well be me.`);
  if (!fire) add(2, 'build', 'The fire is out. Without it the night is dangerous.');
  if (p.curiosity > 0.6) add(0.9, 'explore', 'I want to see what lies past the far ridge.', 'There is land nobody has walked yet. I will go and look.');
  if (weather === 'rain' || weather === 'storm') add(0.9, 'rest', 'The rain will not stop. Good day to mend things under a roof.', 'Wet hands, wet wood. Better to wait it out.');
  if (weather === 'snow') add(0.9, 'rest', 'Snow on everything. We keep close and keep the fire high.');
  if (stage === 'elder') add(1, 'kin', 'I have seen many winters. The young ones should hear what I remember.', 'My knees ache, but my hands still know the work.');
  if (season === 'spring') add(0.6, 'food', 'Green shoots everywhere. The hungry months are over.');
  if (season === 'autumn') add(0.6, 'food', 'The days are shortening. We should fill the stores while we can.');
  if (mood.joy > 50) add(0.7, 'kin', 'A good day. Everyone ate and nobody was hurt.');
  if (!lines.length) add(1, 'rest', 'A quiet day. Nothing to do but the usual work.', 'The sun is warm and the camp is calm.');
  let tot = 0; for (const l of lines) tot += l[0];
  let x = r() * tot; let chosen = lines[0];
  for (const l of lines) { x -= l[0]; if (x <= 0) { chosen = l; break; } }
  return { thought: pickR(r, chosen[2]), intent: chosen[1], weight: Math.min(1, chosen[0] / 4) };
}
function localCouncil(c, r) {
  const stance = {};
  for (const t of c.tribes) stance[t.id] = t.raids > t.trades && t.trust < -20 ? (c.strength > 1.2 ? 'wary' : 'avoid') : t.trust > 20 ? 'welcome' : 'wary';
  const focus = c.foodDays < 12 ? 'food' : c.roomShort > 0 ? 'build' : c.untried ? 'craft' : c.unexplored ? 'explore' : pickR(r, FOCI);
  return { stance, focus };
}

/* ---------- the minds themselves ---------- */
export function createMinds({ life, planet, mode = 'off', rpm = 70, batch = 6 }) {
  let tokens = rpm / 6, backoff = 0, inflight = 0, thinkT = 1, lastSeason = -1;
  const history = new Map(), strikes = new Map();
  const stats = { calls: 0, cloud: 0, thoughts: 0, chose: 0, rejected: 0, fallbacks: 0, refreshes: 0, why: {} };
  let seed = (Date.now() >>> 0) || 1;
  const r = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

  // what one person knows about their own life, in their own terms: nothing from outside the world goes in
  function context(c) {
    const S = life.state, known = S.known, dead = S.dead || [];
    const lostOne = dead.slice(-8).reverse().find((d) => c.mates.includes(d.id) || c.parents.includes(d.id) || (c.bonds[d.id] || 0) > 60);
    const raid = c.mem.slice(-12).reverse().find((m) => /raided|raiders/.test(m.t));
    const met = c.mem.slice(-12).reverse().find((m) => /Traded with the/.test(m.t));
    const tribeIn = (m) => m && (m.t.match(/the ([A-Z][a-z]+)/) || [])[1];
    const mate = c.mates.map(life.byId).find((x) => x && x.alive);
    const kid = life.living().find((x) => x.parents.includes(c.id) && life.stageOf(x) === 'child');
    const tr = life.tribe();
    const stores = Object.entries(tr.stores);
    const wants = ['flint', 'clay', 'fiber', 'wood', 'hide'].find((k) => (tr.stores[k] || 0) < 3);
    const untriedOre = known.copper && !known.bronze ? 'grey stone with green' : known.forge && !known.iron ? 'red stone' : !known.copper && known.kiln ? 'green stone' : null;
    const m = planet.months % 12, season = ['spring', 'summer', 'autumn', 'winter'][Math.floor(m / 3)];
    return {
      id: c.id, name: c.name, stage: life.stageOf(c), age: life.ageOf(c), hunger: c.hunger, sick: !!c.sick, cold: (c.cold || 0) > 1,
      mood: { fear: Math.round(c.mood.fear), anger: Math.round(c.mood.anger), joy: Math.round(c.mood.joy), grief: Math.round(c.mood.grief) },
      curiosity: (c.sl?.curiosity ?? 50) / 100, mate: mate?.name, kid: kid?.name, lost: lostOne?.name,
      raidedBy: tribeIn(raid), metWith: tribeIn(met), season, weather: life.weather(), fire: tr.fire,
      wants: wants ? { flint: 'flint', clay: 'clay', fiber: 'fiber', wood: 'wood', hide: 'hides' }[wants] : null, untried: untriedOre,
      memories: c.mem.slice(-6).map((x) => x.t), knows: Object.keys(known), stores: stores.filter(([, v]) => v >= 1).map(([k]) => k),
      saw: (() => { const w = life.sawOf?.(c.id); return w ? `${w.noun}, ${w.far}, to the ${w.way}` : undefined; })(),
      life: life.lifeFacts?.(c.id) || undefined, self: life.selfOf?.(c.id)?.said || undefined, selfStale: !!life.selfOf?.(c.id)?.stale,
      fresh: (strikes.get(c.id) || 0) >= 3, can: life.choicesFor ? life.choicesFor(c.id) : [],
    };
  }

  const local = { name: 'local', async think(items) { return items.map((p) => localThought(p, r)); }, async council(c) { return localCouncil(c, r); } };
  const cloud = {
    name: 'cloud',
    async post(body) {
      const { ok, status, j } = await api('think', { method: 'POST', body, timeout: 16000 });
      if (status === 429) { backoff = 20; throw new Error('busy'); }
      if (!ok) { backoff = 30; throw new Error('http ' + status); }
      stats.cloud++;
      return j;
    },
    async think(items) { const j = await this.post({ kind: 'thought', world: worldLine(), items, ...(life.wardenVary?.() ? { temperature: 0.9 } : {}) }); return Array.isArray(j.results) ? j.results : []; },
    async council(c) { const j = await this.post({ kind: 'council', world: worldLine(), council: c }); return j.result || {}; },
  };
  const worldLine = () => ({ species: planet.species?.name, age: life.ageName(), season: ['spring', 'summer', 'autumn', 'winter'][Math.floor((planet.months % 12) / 3)] });
  const provider = () => (mode === 'cloud' && backoff <= 0 ? cloud : local);   // while the cloud is resting, minds keep going locally

  async function thinkBatch(people) {
    inflight++; stats.calls++;
    const items = people.map(context);
    for (const c of people) if (c.saw) c.saw.fresh = false;   // they have now had their first thought about it
    let outs, viaLocal = provider() === local;
    try { outs = await provider().think(items); }
    catch { stats.fallbacks++; viaLocal = true; if (backoff <= 0) backoff = 10; outs = await local.think(items); }
    inflight--;
    const known = life.state.known;
    items.forEach((p, i) => {
      let out = outs[i], v = warden(out, { known, history: history.get(p.id), can: p.can });
      life.wardenSeen?.(v.ok, v.why);
      if (!v.ok && v.why === 'repeating' && viaLocal) return;   // the stub just has nothing new to say
      if (!v.ok) {
        stats.rejected++; stats.why[v.why] = (stats.why[v.why] || 0) + 1;
        if (v.why === 'repeating' || v.why === 'despair' || v.why === 'out of world') strikes.set(p.id, (strikes.get(p.id) || 0) + 1);
        v = warden(localThought(p, r), { known, history: [] });   // a plain thought from their own state instead
        if (!v.ok) return;
      } else if (p.fresh) { strikes.set(p.id, 0); stats.refreshes++; }
      const h = history.get(p.id) || []; h.push(v.thought); if (h.length > 5) h.shift(); history.set(p.id, h);
      life.setMind(p.id, { thought: v.thought, intent: v.intent, act: v.act, self: v.self, side: v.side, weight: v.weight, remember: v.weight > 0.7, local: viaLocal });
      if (v.act) stats.chose++;
      stats.thoughts++;
    });
  }
  async function holdCouncil() {
    const tr = life.tribe(), S = life.state;
    const c = {
      pop: tr.pop, foodDays: tr.foodDays, roomShort: Math.max(0, tr.pop - tr.shelterCap), unexplored: tr.sitesAll - tr.sites,
      untried: tr.unknown > 0, strength: (S.camp.items.iron ? 1.6 : S.camp.items.bronze ? 1.3 : 1) * (S.camp.items.spear ? 1.2 : 1),
      tribes: life.tribes().filter((t) => t.met).map((t) => ({ id: t.id, name: t.name, trust: Math.round(t.trust), trades: t.trades, raids: t.raids })),
    };
    inflight++; stats.calls++;
    let out; try { out = await provider().council(c); } catch { stats.fallbacks++; out = await local.council(c); }
    inflight--;
    const stance = {}; for (const t of c.tribes) { const s = out?.stance?.[t.id]; stance[t.id] = STANCES.includes(s) ? s : 'wary'; }
    life.setCouncil({ stance, focus: FOCI.includes(out?.focus) ? out.focus : null });
  }

  function tick(dtReal, speed) {
    if (mode === 'off' || !speed) return;
    tokens = Math.min(rpm / 6, tokens + (rpm / 60) * dtReal);   // a bucket that holds ten seconds' worth
    if (backoff > 0) backoff -= dtReal;
    const season = Math.floor(planet.months / 3);
    if (season !== lastSeason && tokens >= 1 && inflight < 3) { lastSeason = season; tokens -= 1; holdCouncil(); }
    // a batch about every second of real time, so the whole budget gets used at any game speed
    thinkT -= dtReal;
    if (thinkT > 0 || tokens < 1 || inflight >= 6) return;
    thinkT = 60 / rpm;
    // who thinks next: those with the most on their mind, and those who haven't thought in a while
    const now = life.today();
    const due = life.living().filter((c) => life.stageOf(c) !== 'child' && !life.asleep?.(c.id) && (c.saw?.fresh || !c.mind || c.mind.used || now - c.mind.d > 30))
      .map((c) => [c, (c.saw?.fresh ? 50 : 0) + (!c.mind ? 99 : c.mind.used ? 30 : now - c.mind.d) / 10 + c.mood.grief / 40 + c.mood.fear / 50 + c.mood.anger / 50 + (c.hunger > 1 ? 1 : 0)])
      .sort((a, b) => b[1] - a[1]).slice(0, batch).map(([c]) => c);
    if (!due.length) return;
    tokens -= 1; thinkBatch(due);
  }
  return { tick, stats, get mode() { return mode; }, set mode(m) { mode = m; }, get tokens() { return tokens; } };
}
