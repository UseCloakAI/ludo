/* The smart DJ: plans a transition for a pair of songs with Cloak's smart model. One call per pair, made in the
   background as soon as both songs are known, cached on this device by the pair. A transition never waits for it:
   until a plan is back (or if it's late, offline, rate-limited or wrong), the rule-based planner plays. Every
   plan the model sends is checked (types, ranges, beats on the grid, key moves within the cap) before it's used. */

import { chat } from '../../../src/cloak.js';
import { checkPlan, planTransition, PRESETS } from './transitions.js';
import { camelotLabel, keyLong, bestShift, tempoRatio, fit } from './keys.js';
import { ANALYSIS_VERSION } from './analyze.js';

const PLAN_V = 1;
const STORE = 'encore_dj_plans_v1';
const KEEP = 80;

export const SYSTEM = `You are the transition planner inside Encore's DJ mode: a world-class club and radio DJ who mixes with stems
(vocals, drums, bass, other), a 3-band EQ, a filter and channel faders. You plan ONE transition from the song playing
now (OUT) to the next song (IN). The audio engine runs your plan exactly, beat-locked, so think like a DJ who knows
both records by heart: phrase structure, where the vocals are, where the energy sits, and what will sound clean.

How the engine works (follow it literally)
- Both songs are already tempo-synced to OUT and phase-aligned. Beat 0 of the transition is a downbeat of OUT at
  bar "mix_out_bar" of OUT. IN starts playing from bar "mix_in_bar" of IN when the transition reaches "in_enters_beat".
- Bars count from each song's first downbeat; a phrase is 8 bars (32 beats). Put mix_out_bar and mix_in_bar on
  phrase starts (multiples of 8) unless a song's phrase list shows otherwise.
- "beats" is the length of the transition: 8, 16, 32 or 64 (4 only for an echo out). OUT is stopped at the end, so
  OUT must be silent by then (fader 0, all its stems 0, or a cut).
- Controls you can move, per deck ("out" or "in"):
  vocals, drums, bass, other: stem volume 0..1 (only when both songs have stems)
  low, mid, high: EQ, -1 = killed, 0 = flat, 1 = +6 dB
  filter: -1..1, below 0 low-pass (dark), above 0 high-pass (thin), 0 = off
  fader: channel volume 0..1
  cut (out only): 1 = playing, 0 = silent instantly (for cuts on the one)
- "in_start" sets IN's controls before it is heard (anything not set starts neutral: stems 1, EQ 0, filter 0,
  fader 1). By the end of the transition every IN control must be back to neutral.
- A move is {"deck","target","at","to","over"}: from beat "at", go to "to" over "over" beats (0 = instant).
  Beats are on a quarter-beat grid. Moves on one control must not overlap in time.
- fx: [{"type":"echo","at":beat,"beat":0.5|0.75|1,"amount":0.2..0.9}] echoes OUT (pair it with a cut of OUT on a
  downbeat to "echo out"); [{"type":"spinback","at":beat,"beats":1..4}] spins OUT back like a record and stops it;
  [{"type":"brake","at":beat,"beats":1..4}] slows OUT to a stop. With spinback or brake, IN should enter when OUT stops.
- "key": "match" moves IN's key up to ${'${cap}'} semitones to fit OUT (it costs a little sound quality); "leave" keeps
  it. If the keys already fit (same, relative, or one step on the Camelot wheel) or a key confidence is below 0.5,
  choose "leave".
- "glide_beats": after the transition, IN glides back to its own tempo over this many beats (16..64).

How to choose (in order)
1. Never let two lead vocals overlap. If OUT sings during the window and IN sings early, hand the vocals over on a
   phrase line: OUT's vocals out over 1-2 beats just before the change, IN's vocals in on the one.
2. Never let two basslines play together. Kill one (EQ low -1 or bass stem 0) and swap them on a downbeat, with
   "over" 0 to 0.5 beats, usually halfway or on a phrase line.
3. Use IN's intro: if IN starts with drums only or low energy and no vocals, a drum swap (drums first on the one,
   then bass, then the rest) or a long blend fits. Long intros earn 32 beats; short ones 8-16.
4. Respect energy: going up, build with a high-pass on OUT or a filter opening on IN, and land IN's drop on the one.
   Going down, blend longer and softer.
5. Tempos far apart (more than 12% after half/double time) or keys that clash even after a move: don't overlap
   tonal parts. Use an echo out, a drum-only overlap, a spinback or a cut on the one.
6. Avoid repeating the transition types used in the last few transitions (given in "recent") unless it's clearly best.
7. Keep levels even: when both songs are fully up, one of them has its lows killed.

Types: blend, bass (bass swap), vocals (vocal handoff), drums (drum swap), filter (filter build), echo (echo out),
cut (cut on the one), spin (spinback), brake.

Reply with one JSON object only, exactly this shape:
{"type":"vocals","beats":32,"mix_out_bar":64,"mix_in_bar":0,"in_enters_beat":0,
 "in_start":{"fader":0,"vocals":0,"low":-1},
 "moves":[{"deck":"in","target":"fader","at":0,"to":1,"over":8}],
 "fx":[],"key":"leave","glide_beats":32,
 "reason":"One plain sentence a DJ would say about why this works (under 120 characters)."}`;

/* What the model sees about a song: compact, all of it measured. */
export function describe(deck, { markerBar }) {
  const t = deck.track, a = t.analysis, k = t.key || a.key;
  const bar = 4 * deck.period();
  const bars = Math.round((deck.duration() - deck.downbeat()) / bar);
  const phrases = (a.sections || []).map((s) => ({
    bar: Math.round(deck.barBeat(s.t + deck.gridShift) / 4),
    energy: Math.round(s.level * 9),
    vocal: s.vocal == null ? null : Math.round(s.vocal * 9),
  }));
  return {
    title: t.title, artist: t.artist || undefined,
    bpm: Math.round(deck.bpm() * 10) / 10, live_drummer: Boolean(a.drift) || undefined,
    key: k ? `${keyLong(k)} (${camelotLabel(k)})` : 'unknown', key_confidence: k?.listed ? 0.9 : a.key?.confidence ?? 0,
    bars, intro_bars: a.introBars, outro_bars: a.outroBars, loudness_db: Number.isFinite(a.loud) ? Math.round(a.loud) : undefined,
    stems: deck.hasStems(), suggested_bar: markerBar,
    phrases,
  };
}

function load() { try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { return {}; } }
function save(all) {
  const keys = Object.keys(all);
  if (keys.length > KEEP) keys.sort((x, y) => all[x].at - all[y].at).slice(0, keys.length - KEEP).forEach((k) => delete all[k]);
  try { localStorage.setItem(STORE, JSON.stringify(all)); } catch {}
}

export class Brain extends EventTarget {
  constructor(engine) {
    super();
    this.engine = engine;
    this.enabled = true;
    this.tasks = new Set();
    this.mem = new Map();          // pairKey → plan (checked) | 'failed'
    this.inflight = new Map();
    this.recent = [];              // types of the last few transitions
    this.waitUntil = 0;            // after a rate limit
  }

  cancel() {
    for (const ctl of this.tasks) ctl.abort();
    this.tasks.clear();
    this.inflight.clear();
  }

  pairKey(out, inn) { return `${PLAN_V}:${ANALYSIS_VERSION}:${out.track.songKey}>${inn.track.songKey}`; }

  // A ready plan for this pair, or null. Never waits.
  get(out, inn) {
    if (!this.enabled || !out.track || !inn.track) return null;
    const k = this.pairKey(out, inn);
    let p = this.mem.get(k);
    if (p === undefined) { const s = load()[k]; if (s) { p = s.plan; this.mem.set(k, p); } }
    if (!p || p === 'failed') return null;
    return this.check(p, out, inn);
  }

  // The plan's mix-out / mix-in bars become the songs' markers (a marker the user dragged still wins).
  mark(out, inn, p) {
    if (!p) return;
    if (p.mixOutBar != null && out.track) out.track.planOut = out.barPos(p.mixOutBar * 4);
    if (p.mixInBar != null && inn.track) inn.track.planIn = inn.barPos(p.mixInBar * 4);
    this.engine.emit('deck', out);
  }

  noteUsed(plan) { if (plan?.type) { this.recent.push(plan.type); this.recent = this.recent.slice(-4); } }

  /* Ask the model for this pair in the background (once). Resolves to the plan or null. */
  prepare(out, inn) {
    if (!this.enabled || !out.track?.analysis || !inn.track?.analysis || out.track === inn.track) return Promise.resolve(null);
    const k = this.pairKey(out, inn);
    if (this.mem.has(k) || load()[k]) { const p = this.get(out, inn); this.mark(out, inn, p); return Promise.resolve(p); }
    if (this.inflight.has(k)) return this.inflight.get(k);
    if (Date.now() < this.waitUntil) return Promise.resolve(null);
    const ta = out.track, tb = inn.track;
    const job = this.ask(out, inn).then((raw) => {
      const plan = this.fromModel(raw);
      // A deck may have changed songs while the model was thinking: keep the plan for its own pair (get() checks
      // it again when that pair is back), but don't check it against, or mark, the songs loaded now.
      if (out.track !== ta || inn.track !== tb) {
        if (plan) { this.mem.set(k, plan); const all = load(); all[k] = { at: Date.now(), plan }; save(all); }
        return null;
      }
      const ok = plan && this.check(plan, out, inn);
      this.mem.set(k, ok ? plan : 'failed');
      if (ok) { const all = load(); all[k] = { at: Date.now(), plan }; save(all); this.mark(out, inn, ok); }
      this.dispatchEvent(new CustomEvent('plan', { detail: { key: k, ok: Boolean(ok), why: ok ? null : 'checks' } }));
      return ok || null;
    }).catch((e) => {
      if (e?.name === 'AbortError') return null;
      if (e?.code === 'rate_limited') this.waitUntil = Date.now() + 60_000;
      else if (e?.code !== 'offline') this.mem.set(k, 'failed');
      this.dispatchEvent(new CustomEvent('plan', { detail: { key: k, ok: false, why: e?.code || 'error' } }));
      return null;
    }).finally(() => { if (this.inflight.get(k) === job) this.inflight.delete(k); });
    this.inflight.set(k, job);
    return job;
  }

  async ask(out, inn) {
    const eng = this.engine;
    const outBar = Math.round(out.barBeat(out.mixOutPos()) / 4);
    const inBar = Math.round(inn.barBeat(inn.mixInPos()) / 4);
    const ka = out.track.key || out.track.analysis.key, kb = inn.track.key || inn.track.analysis.key;
    const shift = bestShift(kb, ka, eng.keyCap);
    const input = {
      out: describe(out, { markerBar: outBar }),
      in: describe(inn, { markerBar: inBar }),
      tempo_ratio: Math.round(tempoRatio(inn.bpm(), out.bpm()) * 1000) / 1000,
      key_fit_now: ['clash', 'workable', 'fits', 'same key'][ka && kb ? fit(ka, kb) : 0],
      key_fit_if_matched: shift.over ? 'needs more than the cap' : ['clash', 'workable', 'fits', 'same key'][shift.fit],
      key_match_allowed: eng.autoKey,
      recent: this.recent,
    };
    const system = SYSTEM.replace('${cap}', String(eng.keyCap));
    const ctl = new AbortController();
    this.tasks.add(ctl);
    const timer = setTimeout(() => ctl.abort(), 40_000);
    try {
      const { json } = await chat({ app: 'encore', model: 'smart', system, json: true, maxTokens: 1400, effort: 'medium', signal: ctl.signal,
        messages: [{ role: 'user', content: `Plan the transition.\n${JSON.stringify(input)}` }] });
      return json;
    } finally { clearTimeout(timer); this.tasks.delete(ctl); }
  }

  // Model JSON → plan fields (snake_case to ours). Anything off is left for checkPlan to refuse.
  fromModel(j) {
    if (!j || typeof j !== 'object') return null;
    return {
      type: j.type, beats: j.beats, inEnters: j.in_enters_beat, inStart: j.in_start || {}, moves: Array.isArray(j.moves) ? j.moves : null,
      fx: Array.isArray(j.fx) ? j.fx : [], key: j.key, glideBeats: j.glide_beats, reason: j.reason,
      mixOutBar: Number.isInteger(j.mix_out_bar) ? j.mix_out_bar : null, mixInBar: Number.isInteger(j.mix_in_bar) ? j.mix_in_bar : null,
      source: 'smart',
    };
  }

  // Check a model plan against this pair: shape (checkPlan), bars inside the songs, key move within the cap.
  check(p, out, inn) {
    const stems = out.hasStems() && inn.hasStems();
    if (!p.moves || !p.moves.length) { if (!PRESETS[p.type]?.fixed && p.type !== 'echo') return null; }
    const plan = checkPlan(p, { stems });
    if (!plan) return null;
    const outBars = (out.duration() - out.downbeat()) / (4 * out.period());
    const inBars = (inn.duration() - inn.downbeat()) / (4 * inn.period());
    if (plan.mixOutBar != null && (plan.mixOutBar < 0 || plan.mixOutBar + plan.beats / 4 > outBars)) return null;
    if (plan.mixInBar != null && (plan.mixInBar < 0 || plan.mixInBar > inBars / 2)) return null;
    if (plan.key === 'match') {
      if (!this.engine.autoKey) plan.key = 'leave';
      else {
        const ka = out.key(), kb = inn.track.key || inn.track.analysis.key;
        if (!ka || !kb || bestShift(kb, ka, this.engine.keyCap).over) return null;
      }
    }
    return plan;
  }
}

/* The plan to play for out → inn at out's song position `outPos`: the planner's when it's ready and meant for about
   this spot, else the rule-based one for exactly this spot. */
export function choosePlan(engine, brain, out, inn, { outPos, inPos, beats = null }) {
  const smart = brain?.get(out, inn);
  if (smart) {
    const planned = smart.mixOutBar != null ? out.barPos(smart.mixOutBar * 4) : out.mixOutPos();
    if (Math.abs(out.barBeat(outPos) - out.barBeat(planned)) <= 32 + 1e-3) return smart;
  }
  const rules = planTransition(engine, out, inn, { outPos, inPos, beats });
  return checkPlan(rules, { stems: out.hasStems() && inn.hasStems() });
}
