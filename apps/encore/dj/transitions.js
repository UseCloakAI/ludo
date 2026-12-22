/* Transitions. A transition is a plan: who comes in when, and a list of moves (a stem, EQ band, filter or channel
   fader of either deck heading to a value over a few beats), plus a few actions (echo out, spinback, brake). Plans
   come from the presets, the rule-based planner here, or the smart planner (brain.js), and all of them are checked
   and compiled the same way, so a bad plan can't leave a deck silent, stuck, or clashing.
   Beats are the outgoing song's beats from the start of the transition. */

import { fit, tempoRatio, bestShift } from './keys.js';

export const LENGTHS = [8, 16, 32, 64];
const STEMS = ['vocals', 'drums', 'bass', 'other'];
const TARGETS = [...STEMS, 'low', 'mid', 'high', 'filter', 'fader', 'cut'];
const RANGE = { low: [-1, 1], mid: [-1, 1], high: [-1, 1], filter: [-1, 1] };
const neutral = (target) => (RANGE[target] ? 0 : 1);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const q = (b) => Math.round(b * 4) / 4;   // quarter-beat grid

/* Presets: each makes a plan for L beats. stems: needs stems on both songs. */
export const PRESETS = {
  handoff: {
    label: 'Short handoff', hint: 'One voice at a time.',
    plan: L => ({ inEnters: L - 1, inStart: { fader: 0 },
      moves: [['in', 'fader', L - 1, 1, 0.75], ['out', 'fader', L - 0.75, 0, 0.75]] }),
  },
  exchange: {
    label: 'Eight-bar exchange', hint: 'Drums first, bass on bar five.', stems: true,
    plan: L => ({
      inStart: { fader: 1, drums: 0, vocals: 0, bass: 0, other: 0 },
      moves: [
        ['in', 'drums', 0, 1, 4], ['out', 'drums', 0, 0, 4],
        ['in', 'other', 4, 1, 12], ['out', 'other', 4, 0, 12],
        ['out', 'bass', 15.75, 0, 0.5], ['in', 'bass', 15.75, 1, 0.5],
        ['out', 'vocals', 15, 0, 1], ['in', 'vocals', 16, 1, 0.5],
        ['out', 'fader', 16, 0, L - 16],
      ],
    }),
  },
  blend: {
    label: 'Blend', hint: 'Both songs play together; the bass swaps halfway.',
    plan: (L) => ({
      inStart: { fader: 0, low: -1, mid: -0.35 },
      moves: [
        // Faders are squared and the isolator uses a 1.7 power curve. Ease the
        // midrange overlap and cross the lows at -3 dB instead of -10.
        ['in', 'fader', 0, 0.96, L / 2], ['in', 'fader', L / 2, 1, L / 2],
        // Trade the leads over two beats, letting the percussion ride out longer.
        ['in', 'mid', L / 2 - 1, 0, 2], ['out', 'mid', L / 2 - 1, -0.35, 2],
        ['out', 'fader', 0, 0.96, L / 2], ['out', 'fader', L / 2, 0.72, L / 4],
        ['out', 'fader', 3 * L / 4, 0, L / 4],
        ['in', 'low', L / 2 - 0.5, -0.18, 0.5], ['out', 'low', L / 2 - 0.5, -0.18, 0.5],
        ['in', 'low', L / 2, 0, 0.5], ['out', 'low', L / 2, -1, 0.5],
      ],
    }),
  },
  bass: {
    label: 'Bass swap', hint: 'The new song comes in without its bass, then the basslines swap on the one.',
    plan: (L) => ({
      inStart: { fader: 0, low: -1, mid: -0.5 },
      moves: [
        // Let the top rhythm through first. Exchange the lead parts around
        // the downbeat instead of stacking two full synth lines for bars.
        ['in', 'fader', 0, 1, L / 2],
        ['in', 'mid', L / 2 - 2, 0, 3], ['out', 'mid', L / 2 - 1, -0.65, 3],
        ['out', 'low', L / 2 - 0.25, -1, 0.5], ['in', 'low', L / 2 - 0.25, 0, 0.5],
        ['out', 'fader', L / 2, 0, L / 2],
      ],
    }),
  },
  vocals: {
    label: 'Vocal handoff', hint: 'The beds blend, then one singer hands over to the next.',
    stems: true,
    plan: (L) => ({
      inStart: { fader: 0, vocals: 0, low: -1 },
      moves: [
        ['in', 'fader', 0, 1, L / 4],
        ['out', 'vocals', L / 2 - 1, 0, 2], ['in', 'vocals', L / 2, 1, 1],
        ['out', 'low', L / 2, -1, 0.25], ['in', 'low', L / 2, 0, 0.25],
        ['out', 'fader', (3 * L) / 4, 0, L / 4],
      ],
    }),
  },
  drums: {
    label: 'Drum swap', hint: 'The drums swap on the one, then the bass, then the music and voice.',
    stems: true,
    plan: (L) => ({
      inStart: { fader: 1, drums: 0, bass: 0, other: 0, vocals: 0 },
      moves: [
        ['in', 'drums', 0, 1, 0.25], ['out', 'drums', 0, 0, 0.25],
        ['in', 'bass', L / 2, 1, 0.25], ['out', 'bass', L / 2, 0, 0.25],
        ['in', 'other', (3 * L) / 4, 1, 2], ['out', 'other', (3 * L) / 4, 0, L / 4],
        ['in', 'vocals', (3 * L) / 4, 1, 2], ['out', 'vocals', (3 * L) / 4, 0, 2],
      ],
    }),
  },
  filter: {
    label: 'Filter build', hint: 'The old song thins out as the new one opens up.',
    plan: (L) => ({
      inStart: { fader: 0, filter: -0.85 },
      moves: [
        ['in', 'fader', 0, 1, L / 4], ['in', 'filter', 0, 0, L],
        ['out', 'filter', 0, 0.85, L], ['out', 'fader', (3 * L) / 4, 0, L / 4],
      ],
    }),
  },
  echo: {
    label: 'Echo out', hint: 'The old song echoes away; the new one drops in on the one.',
    max: 16,
    plan: (L) => ({
      inEnters: L, inStart: { fader: 1 },
      moves: [['out', 'high', 0, -0.4, L], ['out', 'cut', L, 0, 0]],
      fx: [{ type: 'echo', at: Math.max(0, L - 2), beat: 0.75, amount: 0.75 }],
      tail: 8,
    }),
  },
  cut: {
    label: 'Cut', hint: 'A clean switch on the one.', fixed: 0,
    plan: () => ({ inEnters: 0, inStart: { fader: 1 }, moves: [['out', 'cut', 0, 0, 0]] }),
  },
  spin: {
    label: 'Spinback', hint: 'The old song spins back like a record; the new one hits after.', fixed: 2,
    plan: () => ({ inEnters: 2, inStart: { fader: 1 }, moves: [], fx: [{ type: 'spinback', at: 0, beats: 2 }] }),
  },
  brake: {
    label: 'Brake', hint: 'The old song slows to a stop like a turntable; the new one hits after.', fixed: 2,
    plan: () => ({ inEnters: 2, inStart: { fader: 1 }, moves: [], fx: [{ type: 'brake', at: 0, beats: 2 }] }),
  },
};
// Older saved choices.
const ALIAS = { stems: 'drums' };
export const presetId = (id) => ALIAS[id] || id;

/* ---------------- what's in the music ---------------- */

// Vocal presence and energy of `deck`'s song between song positions a and b (from the analysis' phrases).
export function windowInfo(deck, a, b) {
  const s = deck.track?.analysis?.sections || [];
  let v = 0, lv = 0, n = 0, known = false;
  s.forEach((x, i) => {
    const t1 = s[i + 1]?.t ?? deck.duration();
    if (t1 <= a || x.t >= b) return;
    if (x.vocal != null) { known = true; v = Math.max(v, x.vocal); }
    lv += x.level; n++;
  });
  return { vocal: known ? v : null, level: n ? lv / n : 0.6 };
}

/* ---------------- the rule-based planner ---------------- */

/* A plan for out → inn starting at out's song position `outPos` with inn from `inPos`. Never waits on anything.
   Returns a plan with type, beats, moves, key decision and a one-line reason. */
export function planTransition(engine, out, inn, { outPos = out.mixOutPos(), inPos = inn.mixInPos(), beats = null } = {}) {
  const a = out.track?.analysis, b = inn.track?.analysis;
  const ka = out.key(), kb = inn.track?.key || b?.key;
  const r = a && b ? Math.abs(Math.log2(tempoRatio(inn.bpm(), out.bpm() * out.rate()))) : 0;
  const stems = out.hasStems() && inn.hasStems();
  const sure = (k) => (k?.listed || (k?.confidence ?? 0) >= 0.5);
  const raw = ka && kb ? fit(ka, kb) : 1;
  let key = 'leave', f = raw;
  // Already compatible (or not sure of a key): leave it alone. Otherwise move the new song if that fits within the cap.
  if (engine.autoKey && raw < 2 && sure(out.track?.key || a?.key) && sure(kb)) {
    const m = bestShift(kb, ka, engine.keyCap);
    if (!m.over && m.fit > raw) { key = 'match'; f = m.fit; }
  }
  const introBars = b?.introBars ?? 8;
  let L = beats || (introBars >= 8 ? 32 : introBars >= 4 ? 16 : 8);
  const outW = windowInfo(out, outPos, outPos + L * out.period());
  const inW = windowInfo(inn, inPos, inPos + L * inn.period());
  let type, why;
  if (r > 0.12) {
    type = 'echo'; L = Math.min(L, 8);
    why = 'The tempos are too far apart to blend, so the old song echoes out and the new one drops on the one.';
  } else if (f === 0) {
    if (stems) { type = 'drums'; why = 'The keys clash, so only the drums overlap and the music swaps fast at the end.'; }
    else { type = 'filter'; why = 'The keys clash, so one song filters away as the other opens up.'; }
  } else if (stems && (outW.vocal ?? 0) > 0.3 && (inW.vocal ?? 0) > 0.3) {
    type = 'vocals'; why = 'Both songs are singing here, so the vocals hand over halfway instead of overlapping.';
  } else if (stems && (inW.vocal ?? 1) < 0.3) {
    type = 'drums'; why = 'The new song starts with no vocals, so its drums take over first, then the bass, then the rest.';
  } else if (stems) {
    type = 'vocals'; why = 'The beds blend and the voices hand over, so two singers never overlap.';
  } else if (inW.level < 0.45) {
    type = 'bass'; why = 'The new song starts quietly, so it comes in early and takes the bass on the one.';
  } else {
    type = 'blend'; why = 'A long blend with the basslines swapped halfway.';
  }
  if (key === 'match') why += ' Its key moves to fit.';
  return { type, beats: L, key, glideBeats: 32, reason: why, source: 'rules' };
}

/* ---------------- checking and compiling ---------------- */

/* Normalise a plan from any source: preset expanded, values clamped, beats on the quarter-beat grid, stem moves
   dropped when a song has no stems. Returns null when the plan isn't usable (the caller falls back). */
export function checkPlan(plan, { stems = true } = {}) {
  if (!plan || typeof plan !== 'object') return null;
  const type = presetId(plan.type);
  const pre = PRESETS[type];
  if (!Object.hasOwn(PRESETS, type) || !pre) return null;
  if (type === 'exchange' && plan.beats !== 32) return null;
  if (pre.stems && !stems) return null;
  let L = pre.fixed ?? Math.round(+plan.beats || 16);
  if (pre.fixed == null) {
    if (!(L >= 4 && L <= 64)) return null;
    L = Math.min(pre.max || 64, Math.max(4, Math.round(L / 4) * 4));
  }
  const base = pre.plan(L);
  const useOwn = Array.isArray(plan.moves) && plan.moves.length;
  const raw = useOwn ? plan.moves : base.moves;
  const moves = [];
  if (raw.length > 64) return null;
  for (const m of raw) {
    if (!m || typeof m !== 'object') return null;
    const [deck, target, at, to, over] = Array.isArray(m) ? m : [m.deck, m.target, m.at, m.to, m.over];
    if (deck !== 'in' && deck !== 'out') return null;
    if (!TARGETS.includes(target)) return null;
    if (target === 'cut' && deck !== 'out') return null;
    if (STEMS.includes(target) && !stems) continue;
    const A = +at, O = +over, V = +to;
    if (![A, O, V].every(Number.isFinite)) return null;
    if (A < 0 || A > L + 8 || O < 0 || O > L + 8) return null;
    const [lo, hi] = RANGE[target] || [0, 1];
    moves.push({ deck, target, at: q(A), over: q(O), to: clamp(V, lo, hi) });
  }
  const inStart = {};
  for (const [k, v] of Object.entries(useOwn && plan.inStart ? plan.inStart : base.inStart || {})) {
    if (!TARGETS.includes(k) || k === 'cut' || !Number.isFinite(+v)) continue;
    if (STEMS.includes(k) && !stems) continue;
    const [lo, hi] = RANGE[k] || [0, 1];
    inStart[k] = clamp(+v, lo, hi);
  }
  const fx = [];
  if (plan.fx != null && (!Array.isArray(plan.fx) || plan.fx.length > 4)) return null;
  for (const x of (useOwn && plan.fx ? plan.fx : base.fx) || []) {
    if (!['echo', 'spinback', 'brake'].includes(x?.type)) return null;
    fx.push({ type: x.type, at: q(clamp(+x.at || 0, 0, L)), beats: clamp(+x.beats || 2, 1, 4), beat: [0.5, 0.75, 1].includes(+x.beat) ? +x.beat : 0.75, amount: clamp(+x.amount || 0.75, 0.2, 0.9) });
  }
  const inEnters = q(clamp(useOwn && plan.inEnters != null ? +plan.inEnters : base.inEnters ?? 0, 0, L));
  if (!Number.isFinite(inEnters)) return null;
  return {
    type, beats: L, inEnters, inStart, moves, fx,
    tail: base.tail || 0,
    key: plan.key === 'match' ? 'match' : 'leave',
    glideBeats: clamp(Math.round(+plan.glideBeats || 32), 0, 64),
    reason: String(plan.reason || pre.hint).slice(0, 160),
    source: plan.source || 'preset',
    mixOutBar: Number.isInteger(plan.mixOutBar) ? plan.mixOutBar : null,
    mixInBar: Number.isInteger(plan.mixInBar) ? plan.mixInBar : null,
  };
}

/* Turn a checked plan into lanes ([beat, value] per deck control) and timed actions. Two guards: the incoming deck
   ends with every control back to neutral, and the outgoing deck is silent by the time it stops. */
export function compilePlan(plan, out) {
  const L = plan.beats;
  const lanes = new Map();
  const cur = (deck, target) => {
    const k = `${deck}|${target}`;
    if (!lanes.has(k)) {
      const v0 = deck === 'in' ? (plan.inStart[target] ?? neutral(target)) : target === 'cut' ? 1 : out.get(target.startsWith?.('stem:') ? target : STEMS.includes(target) ? 'stem:' + target : target);
      lanes.set(k, [[0, v0]]);
    }
    return lanes.get(k);
  };
  for (const k of Object.keys(plan.inStart)) cur('in', k);
  const sorted = [...plan.moves].sort((x, y) => x.at - y.at);
  for (const m of sorted) {
    const pts = cur(m.deck, m.target);
    const [lt, lv] = pts[pts.length - 1];
    const at = Math.max(lt, m.at);
    pts.push([at, lv], [at + m.over, m.to]);
  }
  const outFx = plan.fx.find((x) => x.type === 'spinback' || x.type === 'brake');
  let outEnd = L + (plan.tail || 0);
  if (outFx) outEnd = Math.max(outFx.at + outFx.beats + 0.5, plan.inEnters);
  // Guard: incoming deck neutral by the end.
  for (const [k, pts] of lanes) {
    const [deck, target] = k.split('|');
    if (deck !== 'in') continue;
    const [lt, lv] = pts[pts.length - 1];
    if (Math.abs(lv - neutral(target)) > 0.01) { const at = Math.max(lt, L - 2); pts.push([at, lv], [at + 2, neutral(target)]); }
  }
  // Guard: outgoing deck silent at the end (unless an action stops it).
  const endVal = (target) => { const p = lanes.get(`out|${target}`); return p ? p[p.length - 1][1] : target === 'cut' ? 1 : out.get(STEMS.includes(target) ? 'stem:' + target : target); };
  const stemsOn = out.hasStems() ? STEMS.filter((r) => out.stems().includes(r)).some((r) => endVal(r) > 0.05 && out.stemAudible(r)) : true;
  const audible = !outFx && endVal('cut') > 0.05 && endVal('fader') > 0.05 && stemsOn;
  if (audible) {
    const p = cur('out', 'fader');
    const [lt, lv] = p[p.length - 1];
    const at = Math.max(lt, L - 4);
    p.push([at, lv], [at + Math.max(1, L - at), 0]);
    outEnd = Math.max(outEnd, at + Math.max(1, L - at));
  }
  const specLanes = [];
  for (const [k, pts] of lanes) {
    const [role, target] = k.split('|');
    specLanes.push({ role, ctl: STEMS.includes(target) ? 'stem:' + target : target, pts });
  }
  const xEnd = Math.max(outEnd, plan.inEnters);
  specLanes.push({ role: 'x', pts: [[0, 0], [plan.inEnters, 0], [plan.inEnters, 0.5], [xEnd, 0.5], [xEnd, 1]] });
  const actions = plan.fx.map((x) => ({ beat: x.at, act: x.type, beats: x.beats, beat_: x.beat, amount: x.amount }));
  return { startBeat: plan.inEnters, lanes: specLanes, actions, endBeat: Math.max(xEnd, ...specLanes.map((l) => l.pts[l.pts.length - 1][0])) };
}

export function planLabel(plan) { return PRESETS[presetId(plan?.type)]?.label || plan?.name || 'Transition'; }

/* ---------------- runner ---------------- */

/* Run a transition from `out` to `inn`, starting at context time `at` (a beat on the outgoing deck), the incoming
   deck starting from song position `inStart`. def: a checked plan, a preset id (with `beats`), or a recorded
   transition. Returns a handle with cancel(), took() and done. */
export function runTransition(engine, { out, inn, def, plan = null, beats = 16, at, inStart, returnTempo = false, onEnd }) {
  const ctx = engine.ctx;
  const stems = out.hasStems() && inn.hasStems();
  if (!plan && typeof def === 'string') plan = checkPlan({ type: def, beats }, { stems }) || checkPlan({ type: 'blend', beats }, { stems });
  const spec = plan ? compilePlan(plan, out) : { ...def, endBeat: Math.max(def.beats || 0, def.startBeat || 0) };
  // Beat b of the transition, in context time, on the outgoing song's own beats.
  const atPos = out.posAt(at), atIdx = out.beatIndex(atPos), r0 = out.rate() || 1;
  const tB = (b) => at + (out.beatPos(atIdx + b) - atPos) / r0;
  const timers = [];
  let cancelled = false, userX = false;
  const xs = (v) => (out === engine.decks[0] ? v : 1 - v);
  const innWasPlaying = inn.playing();

  // Incoming: fresh controls, synced to the outgoing deck, starting on its beat.
  inn.stopAutomation();
  for (const k of ['low', 'mid', 'high', 'filter', 'trim']) inn.set(k, 0, { auto: true });
  if (!plan) inn.set('fader', 1, { auto: true });
  engine.setMaster(out.id);
  inn.sync = plan?.rate !== 1;
  if (!inn.sync) inn.tempo = 1;
  if (!plan || plan.key === 'match') engine.matchKey(inn, { atDownbeat: false });
  else if (inn.keyShift) { inn.keyShift = 0; inn.applySemis(); }
  inn.applyRate();
  const startBeat = spec.startBeat || 0;
  const inAt = tB(startBeat);
  if (!innWasPlaying || Math.abs(inn.posAt(inAt) - inStart) > 0.05) inn.play({ at: inAt, input: inStart });

  if (plan?.loop) {
    const { start, end, beats } = plan.loop;
    inn.sched(inAt, { input: start, loop: { start, end } });
    inn.sched(tB(startBeat + beats), { loop: null, input: start });
  }

  const prevCurve = engine.xcurve;
  engine.xcurve = 'dip';
  for (const lane of spec.lanes) {
    const pts = lane.pts.map(([b, v]) => [tB(b), lane.role === 'x' ? xs(v) : v]);
    if (lane.role === 'x') engine.automateXfade(pts);
    else (lane.role === 'out' ? out : inn).automate(lane.ctl, pts);
  }
  let spin = null;
  for (const a of spec.actions || []) {
    const when = tB(a.beat);
    const dur = tB(a.beat + (a.beats || 2)) - when;
    if (a.act === 'brake') brake(out, when, dur);
    else if (a.act === 'spinback') spin = spinback(out, when, dur);
    else if (a.act === 'echoOn' || a.act === 'echo') {
      out.fx.setType('echo');
      out.fx.setBeat(a.beat_ || 3 / 4);
      out.fx.setAmount(a.amount || 0.75);
      const wet = out.fx.wetGain.gain;
      wet.setTargetAtTime(out.fx.amount * 0.9, when, 0.012);
      timers.push(() => { wet.cancelScheduledValues(ctx.currentTime); out.fx.setOn(false); });
    }
  }

  const endBeat = plan ? spec.endBeat : spec.endBeat + (spec.tail || 0);
  let resolve;
  const done = new Promise((r) => (resolve = r));
  const finish = () => {
    if (cancelled) return;
    engine.xcurve = prevCurve;
    engine.transition = null;
    if (userX) {
      // The crossfader was taken by hand: leave both decks playing where the hands put them.
      engine.emit('transition', null);
      onEnd?.(false);
      resolve(true);
      return;
    }
    out.stop();
    out.resetControls();
    out.fx.setOn(false);
    engine.setXfade(xs(1), { auto: true });
    engine.setMaster(inn.id);
    if (returnTempo && Math.abs(inn.rate() - 1) > 0.002) {
      inn.tempo = 1;
      inn.applyRate({ glideBeats: plan?.glideBeats || 32 });
    }
    // Back to its own key at the next downbeat (nobody to match now).
    if (inn.keyShift) { inn.keyShift = 0; inn.applySemis({ atDownbeat: true }); }
    engine.emit('transition', null);
    onEnd?.(true);
    resolve(true);
  };
  timers.push(engine.at(tB(endBeat) + 0.06, finish));
  const handle = {
    at, inAt, out, inn, plan, beats: endBeat, created: ctx.currentTime, label: plan ? planLabel(plan) : def.name,
    reason: plan?.reason || '', source: plan?.source || 'yours',
    per: (tB(1) - at),
    end: tB(endBeat),
    pending: () => ctx.currentTime < at,
    progress: () => Math.max(0, Math.min(1, (ctx.currentTime - at) / Math.max(0.001, tB(endBeat) - at))),
    took(deck, name) {
      // A hand on a control mid-transition: that control is theirs now (the deck already dropped its lane).
      if (name === 'x') { userX = true; delete engine.xLane; engine.xcurve = prevCurve; }
      engine.emit('transition', handle);
    },
    cancel() {
      if (cancelled) return;
      cancelled = true;
      timers.forEach((cancel) => cancel());
      engine.xcurve = prevCurve;
      const before = ctx.currentTime < at;
      out.stopAutomation(); inn.stopAutomation();
      if (plan?.loop) inn.sched(ctx.currentTime + engine.lead, { loop: null });
      spin?.cancel();
      if (out.braking) { out.braking = false; }
      if (before) {
        // Not started yet: as if it never was. The outgoing deck keeps playing (a spinback or brake had already
        // queued its stop), the incoming deck doesn't start, and the crossfader stays where it was.
        if (out.playing()) { const t = ctx.currentTime + engine.lead; out.sched(t, { input: out.posAt(t), playing: true }); }
        if (!innWasPlaying) inn.stop();
        inn.resetControls();
        engine.setXfade(xs(0), { auto: true });
      } else engine.setXfade(engine.xfadeNow(), { auto: true });
      engine.transition = null;
      engine.emit('transition', null);
      resolve(false);
    },
    done,
  };
  engine.transition = handle;
  engine.emit('transition', handle);
  return handle;
}

// Turntable brake: tempo and pitch fall to nothing over `dur` seconds, then the deck stops.
export function brake(deck, at, dur) {
  const r0 = deck.rate();
  const steps = 32;
  deck.braking = true;
  const s0 = deck.semis();
  for (let i = 1; i <= steps; i++) {
    const f = i / steps;
    const r = Math.max(0.05, r0 * Math.pow(1 - f, 1.6));
    // Pitch falls with the speed, like a platter, but not past two octaves (the stretcher gets rough below that).
    deck.sched(at + dur * (1 - Math.pow(1 - f, 1.3)), { rate: r, semis: Math.max(s0 - 24, s0 + 12 * Math.log2(r / r0)) });
  }
  // The last of it fades rather than grinding to a halt.
  deck.automate('cut', [[at, 1], [at + dur * 0.55, 1], [at + dur, 0]]);
  deck.sched(at + dur + 0.02, { playing: false });
  setTimeout(() => { deck.braking = false; }, Math.max(0, (at + dur - deck.now()) * 1000 + 100));
}

/* Spinback: the record is pulled backwards, fast then slowing, pitch and all. The stretcher can't play backwards,
   so this plays a reversed copy of the last moment of the song (the stems as they're mixed now) through the deck's
   own mixer channel, and stops the deck under it. */
export function spinback(deck, at, dur) {
  const ctx = deck.ctx, t = deck.track;
  if (!t) return null;
  const pos = deck.posAt(at);
  const span = Math.min(pos, dur * 1.9 + 0.3);
  const rate = t.stems[0].buffer.sampleRate;
  const n = Math.max(1, Math.floor(span * rate));
  const chans = Math.min(2, Math.max(...t.stems.map((s) => s.buffer.numberOfChannels)));
  const buf = ctx.createBuffer(chans, n, rate);
  for (const s of t.stems) {
    const role = s.role;
    const g = role === 'mix' ? 1 : deck.stemAudible(role) ? deck.get('stem:' + role, at) : 0;
    if (g < 0.01) continue;
    const i0 = Math.floor((pos - span) * rate);
    for (let c = 0; c < chans; c++) {
      const src = s.buffer.getChannelData(Math.min(c, s.buffer.numberOfChannels - 1)), dst = buf.getChannelData(c);
      for (let k = 0; k < n; k++) dst[k] += g * (src[i0 + n - 1 - k] || 0);
    }
  }
  const node = ctx.createBufferSource();
  node.buffer = buf;
  const env = ctx.createGain();
  node.connect(env).connect(deck.autoG);
  // Fast pull back (about 2.4x), slowing to a stop.
  node.playbackRate.setValueAtTime(2.4, at);
  node.playbackRate.exponentialRampToValueAtTime(0.12, at + dur);
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(1, at + 0.012);
  env.gain.setValueAtTime(1, at + dur * 0.6);
  env.gain.linearRampToValueAtTime(0, at + dur);
  node.start(at);
  node.stop(at + dur + 0.05);
  deck.sched(at + 0.008, { playing: false });
  return { cancel() { try { node.stop(); env.disconnect(); } catch {} } };
}

/* ---------------- recorder ---------------- */

/* Records what the hands do during a transition (both decks' controls, stems, crossfader, the incoming deck's
   start), as beats from the start, so it can be replayed on any pair of songs at any tempo. */
export class Recorder {
  constructor(engine, out) {
    this.engine = engine;
    this.out = out;
    this.t0 = engine.ctx.currentTime;
    this.per = 60 / (out.bpm() * out.rate());
    this.events = [];
    this.startBeat = null;
    for (const d of engine.decks) this.events.push({ b: 0, role: d === out ? 'out' : 'in', ctl: '*snap', v: d.snapshot() });
    this.events.push({ b: 0, role: 'x', v: engine.xfade });
  }
  beat() { return (this.engine.ctx.currentTime - this.t0) / this.per; }
  log(deck, ctl, v) { this.events.push({ b: this.beat(), role: deck ? (deck === this.out ? 'out' : 'in') : 'x', ctl, v }); }
  started(deck) { if (deck !== this.out && this.startBeat == null) this.startBeat = Math.max(0, Math.round(this.beat())); }
  finish(name) {
    const B = Math.max(1, Math.round(this.beat()));
    const lanes = new Map();
    const xFlip = this.out === this.engine.decks[0] ? (v) => v : (v) => 1 - v;
    for (const e of this.events) {
      if (e.ctl === '*snap') continue;
      const key = e.role === 'x' ? 'x' : `${e.role}|${e.ctl}`;
      if (!lanes.has(key)) lanes.set(key, []);
      const pts = lanes.get(key);
      const v = e.role === 'x' ? xFlip(e.v) : e.v;
      // Quantize to 1/16 beat and drop points that don't change the line.
      const b = Math.round(e.b * 16) / 16;
      if (pts.length && pts[pts.length - 1][0] === b) pts[pts.length - 1][1] = v; else pts.push([b, v]);
    }
    const out = [];
    for (const [key, pts] of lanes) {
      if (key === 'x') { out.push({ role: 'x', pts: [[0, xFlip(this.events.find((e) => e.role === 'x').v)], ...pts] }); continue; }
      const [role, ctl] = key.split('|');
      // A lane starts from where the control was when recording began.
      const snap = this.events.find((e) => e.ctl === '*snap' && e.role === role)?.v;
      const v0 = ctl.startsWith('stem:') ? (snap?.stems?.[ctl.slice(5)]?.vol ?? 1) : (snap?.ctl?.[ctl] ?? 0);
      out.push({ role, ctl, pts: [[0, v0], ...pts] });
    }
    return { id: `rec-${Date.now().toString(36)}`, name, beats: B, startBeat: this.startBeat ?? 0, lanes: out };
  }
}
