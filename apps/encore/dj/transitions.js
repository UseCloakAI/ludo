/* Transitions: beat-aware presets, user recordings, the runner that turns either into automation, and the picker
   that chooses one for a pair of songs. A transition is lanes of [beat, value] for the outgoing ("out") and
   incoming ("in") deck and the crossfader (0 = all out, 1 = all in), plus a few timed actions. */

import { fit, tempoRatio } from './keys.js';

export const LENGTHS = [4, 8, 16, 32];

const stepAt = (b, from, to, len = 1) => [[0, from], [b, from], [b + len, to]];

export const PRESETS = {
  blend: {
    label: 'Blend', hint: 'Both songs play together, the bass swaps halfway.',
    build: (L) => ({
      lanes: [
        { role: 'in', ctl: 'low', pts: stepAt(L / 2, -1, 0) },
        { role: 'out', ctl: 'low', pts: stepAt(L / 2, 0, -1) },
        { role: 'x', pts: [[0, 0], [L / 2, 0.5], [L, 1]] },
      ],
    }),
  },
  echo: {
    label: 'Echo out', hint: 'The old song echoes away; the new one drops in on the one.',
    tail: 8,
    build: (L) => ({
      startBeat: L,
      lanes: [
        { role: 'out', ctl: 'cut', pts: [[0, 1], [L, 1], [L, 0]] },
        { role: 'out', ctl: 'high', pts: [[0, 0], [L, -0.4]] },
        { role: 'x', pts: [[0, 0], [L, 0], [L, 0.5], [L + 8, 1]] },
      ],
      actions: [{ beat: Math.max(0, L - 2), act: 'echoOn' }],
    }),
  },
  filter: {
    label: 'Filter sweep', hint: 'The old song thins out as the new one opens up.',
    build: (L) => ({
      lanes: [
        { role: 'out', ctl: 'filter', pts: [[0, 0], [L, 0.88]] },
        { role: 'in', ctl: 'filter', pts: [[0, -0.88], [L, 0]] },
        { role: 'x', pts: [[0, 0], [L * 0.25, 0.5], [L * 0.75, 0.5], [L, 1]] },
      ],
    }),
  },
  cut: {
    label: 'Cut', hint: 'A clean switch on the downbeat.',
    fixed: true,
    build: () => ({ lanes: [{ role: 'x', pts: [[0, 0], [0, 1]] }] }),
  },
  brake: {
    label: 'Brake', hint: 'The old song slows to a stop like a turntable; the new one hits after.',
    fixed: true,
    build: () => ({ startBeat: 2, lanes: [{ role: 'x', pts: [[0, 0], [2, 0], [2, 1]] }], actions: [{ beat: 0, act: 'brake', beats: 2 }] }),
  },
  vocals: {
    label: 'Vocal handoff', hint: 'The beds blend, then the singer hands over to the next song’s singer.',
    stems: true,
    build: (L) => ({
      lanes: [
        { role: 'in', ctl: 'stem:vocals', pts: stepAt(L / 2, 0, 1) },
        { role: 'out', ctl: 'stem:vocals', pts: stepAt(L / 2, 1, 0) },
        { role: 'in', ctl: 'low', pts: stepAt(L / 2, -1, 0) },
        { role: 'out', ctl: 'low', pts: stepAt(L / 2, 0, -1) },
        { role: 'x', pts: [[0, 0], [L / 4, 0.5], [(3 * L) / 4, 0.5], [L, 1]] },
      ],
    }),
  },
  stems: {
    label: 'Stem swap', hint: 'Drums first, then bass, then everything else.',
    stems: true,
    build: (L) => ({
      lanes: [
        { role: 'out', ctl: 'stem:drums', pts: [[0, 1], [1, 0]] },
        { role: 'out', ctl: 'stem:bass', pts: stepAt(L / 2, 1, 0) },
        { role: 'out', ctl: 'stem:other', pts: stepAt((3 * L) / 4, 1, 0, 2) },
        { role: 'out', ctl: 'stem:vocals', pts: stepAt((3 * L) / 4, 1, 0, 2) },
        { role: 'in', ctl: 'stem:bass', pts: stepAt(L / 2, 0, 1) },
        { role: 'in', ctl: 'stem:other', pts: stepAt((3 * L) / 4, 0, 1, 2) },
        { role: 'in', ctl: 'stem:vocals', pts: stepAt((3 * L) / 4, 0, 1, 2) },
        { role: 'x', pts: [[0, 0], [1, 0.5], [L - 1, 0.5], [L, 1]] },
      ],
    }),
  },
};

/* Pick a transition for out → in: { preset, beats, why }. */
export function pickTransition(out, inn) {
  const a = out.track?.analysis, b = inn.track?.analysis;
  const ka = out.track?.key || a?.key, kb = inn.track?.key || b?.key;
  const r = a && b ? Math.abs(Math.log2(tempoRatio(b.bpm, a.bpm))) : 0;
  const f = ka && kb ? fit(ka, kb) : 1;
  const stems = out.hasStems() && inn.hasStems();
  if (r > 0.12) return { preset: 'echo', beats: 4, why: 'Tempos are far apart, so it echoes out instead of stretching.' };
  if (stems && f >= 2) return { preset: 'vocals', beats: 16, why: 'Keys fit, so the vocals can hand over.' };
  if (f === 0) return { preset: 'filter', beats: 16, why: 'Keys clash, so it filters one out as the other comes in.' };
  if (stems) return { preset: 'stems', beats: 16, why: 'Both have stems: drums first, then the rest.' };
  return { preset: 'blend', beats: 16, why: 'A smooth blend with a bass swap.' };
}

/* ---------------- runner ---------------- */

/* Run a transition from `out` to `inn`, starting at context time `at` (a beat on the outgoing deck), the incoming
   deck starting from song position `inStart`. def: a preset id or a recorded transition. Returns a handle with
   cancel() and done (Promise). */
export function runTransition(engine, { out, inn, def, beats = 16, at, inStart, returnTempo = false, onEnd }) {
  const ctx = engine.ctx;
  const preset = typeof def === 'string' ? PRESETS[def] : null;
  const L = preset?.fixed ? (preset.label === 'Brake' ? 2 : 0) : beats;
  const spec = preset ? preset.build(L) : def;
  const per = 60 / (out.bpm() * out.rate());   // master beat length in seconds
  const tB = (b) => at + b * per;
  const timers = [];
  let cancelled = false;
  const xs = (v) => (out === engine.decks[0] ? v : 1 - v);

  // Incoming: fresh controls, faders up, synced to the outgoing deck, starting on its beat.
  inn.stopAutomation();
  for (const k of ['low', 'mid', 'high', 'filter', 'trim']) inn.set(k, 0);
  inn.set('fader', 1);
  out.set('fader', out.ctl.fader || 1);
  engine.setMaster(out.id);
  inn.sync = true;
  engine.matchKey(inn, { atDownbeat: false });
  inn.applyRate();
  const startBeat = spec.startBeat || 0;
  const inAt = tB(startBeat);
  if (!inn.playing() || Math.abs(inn.posAt(inAt) - inStart) > 0.05) inn.play({ at: inAt, input: inStart });

  const prevCurve = engine.xcurve;
  engine.xcurve = 'dip';
  for (const lane of spec.lanes) {
    const pts = lane.pts.map(([b, v]) => [tB(b), lane.role === 'x' ? xs(v) : v]);
    if (lane.role === 'x') engine.automateXfade(pts);
    else (lane.role === 'out' ? out : inn).automate(lane.ctl, pts);
  }
  for (const a of spec.actions || []) {
    const when = tB(a.beat);
    if (a.act === 'brake') brake(out, when, a.beats * per);
    else timers.push(setTimeout(() => {
      if (cancelled) return;
      if (a.act === 'echoOn') { out.fx.setType('echo'); out.fx.setBeat(3 / 4); out.fx.setAmount(0.75); out.fx.setOn(true); }
    }, Math.max(0, (when - ctx.currentTime) * 1000)));
  }

  const endBeat = Math.max(L, startBeat) + (preset?.tail || 0) + (spec.tail || 0);
  let resolve;
  const done = new Promise((r) => (resolve = r));
  const finish = () => {
    if (cancelled) return;
    engine.xcurve = prevCurve;
    out.stop();
    out.resetControls();
    out.fx.setOn(false);
    engine.setXfade(xs(1));
    engine.setMaster(inn.id);
    if (returnTempo && Math.abs(inn.rate() - 1) > 0.002) {
      inn.tempo = 1;
      inn.applyRate({ glideBeats: 32 });
    }
    // Back to its own key at the next downbeat (nobody to match now).
    if (inn.keyShift) { inn.keyShift = 0; inn.applySemis({ atDownbeat: true }); }
    engine.transition = null;
    engine.emit('transition', null);
    onEnd?.();
    resolve(true);
  };
  timers.push(setTimeout(finish, Math.max(0, (tB(endBeat) - ctx.currentTime) * 1000 + 60)));
  const handle = {
    at, per, beats: endBeat, out, inn, label: preset?.label || def.name,
    progress: () => Math.max(0, Math.min(1, (ctx.currentTime - at) / (endBeat * per || 1))),
    cancel() {
      if (cancelled) return;
      cancelled = true;
      timers.forEach(clearTimeout);
      engine.xcurve = prevCurve;
      out.stopAutomation(); inn.stopAutomation();
      engine.setXfade(engine.xfadeNow());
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
  const steps = 24;
  for (let i = 1; i <= steps; i++) {
    const f = i / steps;
    const r = Math.max(0.02, r0 * Math.pow(1 - f, 1.6));
    deck.sched(at + dur * (1 - Math.pow(1 - f, 1.3)) * 1, { rate: r, semis: deck.pitch + deck.keyShift + 12 * Math.log2(r / r0) });
  }
  deck.sched(at + dur + 0.02, { playing: false });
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
