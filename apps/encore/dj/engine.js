/* Encore DJ engine: two decks, a mixer, tempo/key matching, sync, loops, cues, transitions and their automation.
   Audio runs in the browser's audio thread: each deck is one Signalsmith Stretch worklet node playing all of its stems
   together, then plain Web Audio nodes for the mix. Deck positions come from our own schedule of rate segments, so
   two synced decks can't drift apart. */

import SignalsmithStretch from './stretch.js';
import { DeckFX } from './fx.js';
import { bestShift, tempoRatio, shiftKey } from './keys.js';

const TC = 0.006;
const LOUD_REF = -13;        // dBFS of a song's loud parts after loudness matching            // control smoothing: fast enough to feel direct, slow enough to never click
export const STEM_ROLES = ['vocals', 'drums', 'bass', 'other'];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dbGain = (db) => Math.pow(10, db / 20);

// Knob mappings (control value → audio parameter). EQ: -1 kill, 0 flat, +1 +6 dB.
const eqGain = (p) => (p >= 0 ? dbGain(6 * p) : Math.pow(1 + p, 1.7));
const lpFreq = (p) => (p < 0 ? 20000 * Math.pow(2, p * 7.9) : 22000);
const hpFreq = (p) => (p > 0 ? 16 * Math.pow(2, p * 8.9) : 10);
export const XCURVES = {
  smooth: (x) => [Math.cos((x * Math.PI) / 2), Math.sin((x * Math.PI) / 2)],
  dip: (x) => [Math.min(1, 2 * (1 - x)), Math.min(1, 2 * x)].map((g) => g * g * (3 - 2 * g)),
  cut: (x) => [x < 0.97 ? 1 : 0, x > 0.03 ? 1 : 0],
};

function cancelHold(p, t) {
  if (p.cancelAndHoldAtTime) p.cancelAndHoldAtTime(t);
  else { const v = p.value; p.cancelScheduledValues(t); p.setValueAtTime(v, t); }
}

/* ---------------- Deck ---------------- */

export class Deck {
  constructor(engine, id) {
    this.engine = engine;
    this.ctx = engine.ctx;
    this.id = id;
    const ctx = this.ctx;
    this.track = null;
    this.node = null;
    this.segs = [{ t: 0, input: 0, rate: 1, semis: 0, playing: false, loop: null }];
    this.tempo = 1;            // tempo fader (ratio)
    this.tempoRange = 0.08;
    this.keylock = true;
    this.pitch = 0;            // manual semitones
    this.keyShift = 0;         // auto key match semitones
    this.sync = false;
    this.quantize = true;
    this.cue = 0;
    this.hot = new Array(8).fill(null);
    this.loop = null;
    this.gridShift = 0;        // user grid nudge (seconds)
    this.bpmOverride = null;
    this.stemState = Object.fromEntries(STEM_ROLES.concat('mix').map((r) => [r, { vol: 1, mute: false, solo: false }]));
    this.ctl = { trim: 0, low: 0, mid: 0, high: 0, filter: 0, fader: 1 };
    this.lanes = {};

    // Chain: stems (the DJ's gain → the listener's) → sum → trim → 3-band isolator → filter → FX → fader → crossfader side → bus
    this.sum = ctx.createGain();
    this.autoG = ctx.createGain();   // loudness match: brings every song to about the same level
    this.trimG = ctx.createGain();
    this.sum.connect(this.autoG).connect(this.trimG);
    const bq = (type, f) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = Math.SQRT1_2; return b; };
    this.eqOut = ctx.createGain();
    this.lowG = ctx.createGain(); this.midG = ctx.createGain(); this.highG = ctx.createGain();
    const chain = (...n) => n.reduce((a, b) => a.connect(b));
    chain(this.trimG, bq('lowpass', 250), bq('lowpass', 250), this.lowG, this.eqOut);
    chain(this.trimG, bq('highpass', 250), bq('highpass', 250), bq('lowpass', 2600), bq('lowpass', 2600), this.midG, this.eqOut);
    chain(this.trimG, bq('highpass', 2600), bq('highpass', 2600), this.highG, this.eqOut);
    this.lp = bq('lowpass', 22000); this.hp = bq('highpass', 10);
    this.fx = new DeckFX(ctx, () => this.bpmNow());
    this.faderG = ctx.createGain();
    this.xG = ctx.createGain();
    chain(this.eqOut, this.lp, this.hp, this.fx.input);
    chain(this.fx.output, this.faderG, this.xG, engine.deckOut(id));
    this.cueG = ctx.createGain(); this.cueG.gain.value = 0;
    this.fx.output.connect(this.cueG).connect(engine.cueBus);
    this.stemGains = new Map();
    this.hand = null;                // role → level the listener set by hand (Encore's stem lanes), on top of the DJ's own moves
  }

  /* ----- timing model ----- */

  segAt(t) {
    let s = this.segs[0];
    for (const x of this.segs) { if (x.t <= t) s = x; else break; }
    return s;
  }

  posAt(t) {
    const s = this.segAt(t);
    if (!s.playing) return s.input;
    let p = s.input + (t - s.t) * s.rate;
    const L = s.loop;
    if (L && s.input < L.end && p >= L.end) p = L.start + ((p - L.start) % (L.end - L.start));
    return clamp(p, 0, this.duration());
  }

  now() { return this.ctx.currentTime; }
  pos() { return this.posAt(this.engine.audibleTime()); }
  playing() { return this.segAt(this.now()).playing; }
  rate() { return this.segAt(this.now()).rate; }
  duration() { return this.track?.duration || 0; }

  // Beat grid in song seconds.
  bpm() { return this.bpmOverride || this.track?.analysis?.bpm || 120; }
  bpmNow() { return this.bpm() * this.rate(); }
  period() { return 60 / this.bpm(); }
  gridOrigin() { return (this.track?.analysis?.grid || 0) + this.gridShift; }
  downbeat() { return (this.track?.analysis?.downbeat ?? this.gridOrigin()) + this.gridShift; }
  phraseAnchor() { return (this.track?.analysis?.phrase ?? this.downbeat()) + this.gridShift; }
  // Songs played by a live drummer carry a beat map (every beat's time) instead of a fixed grid.
  beatMap() { return this.bpmOverride ? null : this.track?.analysis?.beats || null; }
  beatIndex(pos) {
    const m = this.beatMap();
    if (!m) return (pos - this.gridOrigin()) / this.period();
    const p = pos - this.gridShift, n = m.length;
    if (p <= m[0]) return (p - m[0]) / (m[1] - m[0] || this.period());
    if (p >= m[n - 1]) return n - 1 + (p - m[n - 1]) / (m[n - 1] - m[n - 2] || this.period());
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const k = (lo + hi) >> 1; if (m[k] <= p) lo = k; else hi = k; }
    return lo + (p - m[lo]) / (m[hi] - m[lo]);
  }
  beatPos(index) {
    const m = this.beatMap();
    if (!m) return this.gridOrigin() + index * this.period();
    const n = m.length;
    if (index <= 0) return m[0] + index * (m[1] - m[0] || this.period()) + this.gridShift;
    if (index >= n - 1) return m[n - 1] + (index - n + 1) * (m[n - 1] - m[n - 2] || this.period()) + this.gridShift;
    const k = Math.floor(index);
    return m[k] + (index - k) * (m[k + 1] - m[k]) + this.gridShift;
  }
  // Tempo of the song around `pos` (the same everywhere on a fixed grid).
  localBpm(pos) {
    if (!this.beatMap()) return this.bpm();
    const i = this.beatIndex(pos);
    return 60 / Math.max(0.05, (this.beatPos(i + 2) - this.beatPos(i - 2)) / 4);
  }
  // Beat number counted from the downbeat (so `% 4 === 0` is beat one of a bar, `% 32 === 0` a phrase).
  barBeat(pos) { return this.beatIndex(pos) - this.beatIndex(this.downbeat()); }
  barPos(bb) { return this.beatPos(this.beatIndex(this.downbeat()) + bb); }
  snap(pos) { return this.beatPos(Math.round(this.beatIndex(pos))); }
  // Where this song hands over to the next (mix-out) and where it comes in (mix-in): the user's markers, else the analysis.
  // (Order: a marker the user dragged, then the smart DJ's pick for the next song, then the analysis.)
  mixOutPos() { return this.track?.mixOutAt ?? this.track?.planOut ?? ((this.track?.analysis?.mixOut ?? this.duration() - 32 * this.period()) + this.gridShift); }
  mixInPos() { return this.track?.mixInAt ?? this.track?.planIn ?? ((this.track?.analysis?.mixIn ?? 0) + this.gridShift); }
  setMixPoint(which, pos) {
    if (!this.track) return;
    const p = this.barPos(Math.round(this.barBeat(clamp(pos, 0, this.duration())) / 4) * 4);
    this.track[which === 'out' ? 'mixOutAt' : 'mixInAt'] = p;
    this.engine.emit('deck', this);
    this.engine.saveTrackState(this);
  }

  key() {
    const k = this.track?.key || this.track?.analysis?.key;
    if (!k) return null;
    return shiftKey(k, this.semis());
  }
  semis() {
    const s = this.segAt(this.now()).semis;
    return s;
  }
  wantSemis(rate = this.rate()) { return (this.keylock ? 0 : 12 * Math.log2(rate)) + this.pitch + this.keyShift; }

  /* Push a change onto the schedule at context time `at`; later changes are dropped (the stretcher does the same). */
  sched(at, change) {
    const prev = this.segAt(at);
    const input = change.input ?? this.posAt(at);
    this.segs = this.segs.filter((x) => x.t <= at);
    const seg = {
      t: at,
      input,
      rate: change.rate ?? prev.rate,
      semis: change.semis ?? prev.semis,
      playing: change.playing ?? prev.playing,
      loop: change.loop !== undefined ? change.loop : prev.loop,
    };
    if (this.segs.length && this.segs[this.segs.length - 1].t === at) this.segs[this.segs.length - 1] = seg;
    else this.segs.push(seg);
    if (this.segs.length > 400) this.segs = this.segs.slice(-200);
    this.send(seg);
    this.engine.emit('deck', this);
    return seg;
  }

  send(seg) {
    const L = seg.loop;
    // The stretcher reads `outputTime` (not `output`): with the wrong key every change landed "now" and
    // dropped whatever was scheduled after it (glides, brakes, delayed starts).
    this.node?.schedule({
      outputTime: seg.t,
      input: seg.input,
      rate: seg.rate,
      semitones: seg.semis,
      formantCompensation: Math.abs(seg.semis) > 0.01,
      active: seg.playing,
      loopStart: L ? L.start : 0,
      loopEnd: L ? L.end : 0,
    });
  }

  /* ----- loading ----- */

  /* track: { id, title, artist, art, duration, analysis, key, stems: [{ role, buffer }] } */
  async load(track) {
    this.stop(true);
    const old = this.node;
    this.original?.dispose();
    this.original = null;
    this.hand = null;
    const oldGains = [...this.stemGains.values()];
    this.track = track;
    this.loop = null;
    this.keyShift = 0;
    this.pitch = 0;
    this.gridShift = track.gridShift || 0;
    this.bpmOverride = track.bpmOverride || null;
    this.hot = (track.hot || new Array(8).fill(null)).slice(0, 8);
    this.cue = track.mixInAt ?? ((track.analysis?.mixIn ?? 0) + this.gridShift);
    this.applyAutoGain();
    for (const r of Object.keys(this.stemState)) this.stemState[r] = { vol: 1, mute: false, solo: false };
    this.segs = [{ t: 0, input: this.cue, rate: this.tempo, semis: this.wantSemis(this.tempo), playing: false, loop: null }];

    const source = await this.prepareSource(track);
    if (this.track !== track) { source.dispose(); return; }
    this.installSource(source);
    this.sched(this.now(), { input: this.cue, playing: false });
    this.applyStems();
    // Old node: fade out, then free.
    for (const g of oldGains) cancelHold(g.gain, this.now()), g.gain.setTargetAtTime(0, this.now(), 0.01);
    if (old) setTimeout(() => { try { old.stop?.(); old.disconnect(); old.dropBuffers?.(); } catch {} }, 200);
    this.engine.emit('load', this);
    this.engine.onDeckLoaded(this);
  }

  // Build in silence. Late separation never touches the running node.
  async prepareSource(track) {
    const ctx = this.ctx;
    const mono = this.engine.small;
    const stems = track.stems.filter((s) => s.buffer);
    const chans = [];
    for (const s of stems) {
      const b = s.buffer;
      if (mono || b.numberOfChannels === 1) {
        if (b.numberOfChannels === 1) chans.push(b.getChannelData(0));
        else {
          const l = b.getChannelData(0), r = b.getChannelData(1), m = new Float32Array(b.length);
          for (let i = 0; i < m.length; i++) m[i] = 0.5 * (l[i] + r[i]);
          chans.push(m);
        }
      } else chans.push(b.getChannelData(0), b.getChannelData(1));
    }
    const per = mono ? 1 : 2;
    const anyStereo = stems.some((s) => s.buffer.numberOfChannels > 1);
    const width = mono || !anyStereo ? 1 : 2;
    // Pad mono stems when the rest are stereo, so every stem has `width` channels.
    const laid = [];
    let ci = 0;
    for (const s of stems) {
      const n = (mono || s.buffer.numberOfChannels === 1) ? 1 : per;
      const a = chans.slice(ci, ci + n); ci += n;
      while (a.length < width) a.push(a[0]);
      laid.push(...a.slice(0, width));
    }
    const node = await SignalsmithStretch(ctx, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [laid.length] });

    // One addBuffers call: the stretcher plays silence when the song arrives in several pieces.
    await node.addBuffers(laid);

    const split = ctx.createChannelSplitter(laid.length);
    node.connect(split);
    const gains = new Map(), hands = new Map();
    stems.forEach((s, i) => {
      const g = ctx.createGain(), h = ctx.createGain();
      g.gain.value = 0;
      if (width === 2) {
        const m = ctx.createChannelMerger(2);
        split.connect(m, i * 2, 0); split.connect(m, i * 2 + 1, 1);
        m.connect(g);
      } else split.connect(g, i, 0);
      g.connect(h).connect(this.sum);
      gains.set(s.role, g);
      hands.set(s.role, h);
    });
    // Smaller blocks answer faster; phones keep the cheaper default for CPU.
    try { await node.configure(this.engine.small ? { blockMs: 0, preset: 'cheaper' } : { blockMs: 80 }); } catch {}
    const latency = (await node.latency().catch(() => 0.1)) || 0.1;
    // "Now" actions are scheduled this far ahead so the stretcher lands them exactly (it covers its own latency).
    this.engine.lead = Math.max(this.engine.lead, latency + 0.012);
    return { node, split, gains, hands, latency, track, dispose() {
      node.disconnect();
      node.dropBuffers();
      for (const g of [...gains.values(), ...hands.values()]) g.disconnect();
    } };
  }

  installSource(source) {
    this.source = source;
    this.node = source.node;
    this.splitter = source.split;
    this.stemGains = source.gains;
    this.latency = source.latency;
    this.track = source.track;
  }

  // Commit a verified source, preserving every transport setting, the
  // current input position and whatever is still scheduled (a tempo glide).
  useStems(source) {
    const old = this.source, gains = this.stemGains;
    if (source.track.stemQuality || source.track.byHand) this.original = old;
    else this.original = null;
    const at = this.now() + this.engine.lead + 0.04;
    const seg = this.segAt(at), later = this.segs.filter((x) => x.t > at);
    this.installSource(source);
    if (this.hand) this.setHand(this.hand, { now: true });
    this.sched(at, { ...seg, input: this.posAt(at) });
    for (const x of later) { this.segs.push(x); this.send(x); }
    this.applyAutoGain();
    for (const g of gains.values()) {
      g.gain.setValueAtTime(1, at);
      g.gain.linearRampToValueAtTime(0, at + 0.05);
    }
    for (const g of source.gains.values()) {
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(1, at + 0.05);
    }
    if (this.original === old) {
      old.node.schedule({ outputTime: at + 0.06, active: false, input: 0 });
    } else this.engine.at(at + 0.1, () => old.dispose());
  }

  // The listener's own stem levels: their own gain, so automation, transitions and resets never undo a mute.
  setHand(levels, { now = false } = {}) {
    this.hand = levels;
    const t = this.now();
    for (const [role, g] of this.source?.hands || []) {
      const v = levels?.get(role) ?? 1;
      cancelHold(g.gain, t);
      if (now) g.gain.setValueAtTime(v, t);
      else g.gain.setTargetAtTime(v, t, TC);
    }
  }

  stems() { return this.track ? this.track.stems.map((s) => s.role) : []; }
  hasStems() { return this.stems().some((r) => r === 'vocals'); }

  /* ----- transport ----- */

  play({ at = null, input = null } = {}) {
    if (!this.track || !this.node) return;
    const eng = this.engine;
    let t = at ?? this.now() + this.engine.lead;
    let from = input ?? this.pos();
    if (at == null && this.sync && eng.masterDeck() && eng.masterDeck() !== this && eng.masterDeck().playing()) {
      ({ t, input: from } = eng.alignedStart(this, from, 'bar'));
    }
    const rate = this.targetRate();
    this.sched(t, { input: from, playing: true, rate, semis: this.wantSemis(rate) });
    eng.recorder?.started(this);
    this.fx.alignTo(t + (this.beatPos(Math.ceil(this.beatIndex(from))) - from) / rate);
  }

  pause() {
    if (!this.playing()) return;
    const t = this.now() + this.engine.lead;
    this.sched(t, { playing: false, input: this.posAt(t) });
  }

  stop(silent = false) {
    const t = this.now();
    this.segs = [{ t, input: this.posAt(t), rate: this.rate(), semis: this.semis(), playing: false, loop: this.loop }];
    this.node?.schedule({ outputTime: t, active: false, input: this.segs[0].input });
    if (!silent) this.engine.emit('deck', this);
  }

  togglePlay() { this.playing() ? this.pause() : this.play(); }

  /* Cue button, CDJ style: playing → back to the cue and stop; stopped → set the cue here (on the beat). */
  cueButton() {
    if (this.playing()) { const t = this.now() + this.engine.lead; this.sched(t, { playing: false, input: this.cue }); return; }
    this.cue = this.quantize ? this.snap(this.pos()) : this.pos();
    this.seek(this.cue);
  }

  seek(pos) {
    pos = clamp(pos, 0, this.duration());
    const t = this.now() + this.engine.lead;
    if (this.playing() && this.quantize && this.engine.isSyncedPlaying(this)) {
      // Keep the beat phase: land on the same fraction of a beat we'd be at.
      const ph = this.beatIndex(this.posAt(t)) % 1;
      pos = this.beatPos(Math.floor(this.beatIndex(pos)) + ph);
    }
    this.sched(t, { input: pos, loop: this.loop && pos >= this.loop.start && pos < this.loop.end ? this.loop : null });
    if (this.loop && !(pos >= this.loop.start && pos < this.loop.end)) this.loop = null;
  }

  // Hot cues: tap an empty pad to set, tap a set one to jump (quantized to keep phase while playing).
  hotCue(i, { clear = false } = {}) {
    if (clear) { this.hot[i] = null; this.engine.emit('deck', this); this.engine.saveTrackState(this); return; }
    if (this.hot[i] == null) {
      this.hot[i] = this.quantize ? this.snap(this.pos()) : this.pos();
      this.engine.emit('deck', this);
      this.engine.saveTrackState(this);
      return;
    }
    if (!this.playing()) { this.seek(this.hot[i]); this.play(); return; }
    this.jumpTo(this.hot[i]);
  }

  // Jump while playing: on the next beat when quantized, so the groove carries straight through.
  jumpTo(pos) {
    if (!this.playing() || !this.quantize) return this.seek(pos);
    const now = this.now() + this.engine.lead, cur = this.posAt(now), r = this.rate();
    const nb = this.beatPos(Math.ceil(this.beatIndex(cur) + 1e-6));
    const at = now + (nb - cur) / r;
    const target = this.beatPos(Math.round(this.beatIndex(pos)));
    this.sched(at, { input: target, loop: null });
    this.loop = null;
  }

  beatJump(beats) {
    const p = this.pos() + beats * this.period();
    if (this.playing() && this.quantize) {
      const t = this.now() + this.engine.lead;
      this.sched(t, { input: clamp(this.posAt(t) + beats * this.period(), 0, this.duration()), loop: this.loop ? { start: this.loop.start + beats * this.period(), end: this.loop.end + beats * this.period() } : null });
      if (this.loop) this.loop = this.segAt(t).loop;
    } else this.seek(p);
  }

  /* ----- loops ----- */

  autoLoop(beats) {
    if (this.loop && Math.abs((this.loop.end - this.loop.start) - beats * this.period()) < 1e-3) return this.exitLoop();
    const t = this.now() + this.engine.lead, cur = this.posAt(t);
    const start = this.quantize ? this.beatPos(Math.floor(this.beatIndex(cur) + 1e-6)) : cur;
    this.setLoop(start, start + beats * this.period());
  }

  loopIn() { this.loopInPos = this.quantize ? this.snap(this.pos()) : this.pos(); this.engine.emit('deck', this); }
  loopOut() {
    if (this.loopInPos == null) return;
    let end = this.quantize ? this.snap(this.pos()) : this.pos();
    if (end <= this.loopInPos + 0.05) end = this.loopInPos + this.period();
    this.setLoop(this.loopInPos, end);
    this.loopInPos = null;
  }

  setLoop(start, end) {
    this.loop = { start, end };
    const t = this.now() + this.engine.lead;
    const cur = this.posAt(t);
    // Already past the end (a loop set behind the playhead): bring it back into the loop on the same phase.
    const input = cur >= end ? start + ((cur - start) % (end - start)) : cur;
    this.sched(t, { input, loop: this.loop });
  }

  loopSize(f) { if (this.loop) this.setLoop(this.loop.start, this.loop.start + (this.loop.end - this.loop.start) * f); }

  exitLoop() {
    if (!this.loop) return;
    this.loop = null;
    const t = this.now() + this.engine.lead;
    this.sched(t, { loop: null, input: this.posAt(t) });
  }

  /* ----- tempo, key, sync ----- */

  targetRate() {
    const m = this.engine.masterDeck();
    if (this.sync && ((m && m !== this) || this.engine.manual)) return tempoRatio(this.bpm(), this.engine.masterBpm());
    return this.tempo;
  }

  setTempo(ratio, { glideBeats = 0 } = {}) {
    this.tempo = clamp(ratio, 0.5, 2);
    if (this.sync && this.engine.masterDeck() !== this) this.sync = false;
    this.applyRate({ glideBeats });
    this.engine.onTempoChange(this);
  }

  // Ride the rate to where it should be: instantly, or over `glideBeats` beats with the phase corrected on the way.
  applyRate({ glideBeats = 0, phase = null } = {}) {
    const target = this.targetRate();
    const t0 = this.now() + this.engine.lead;
    if (!this.playing() || glideBeats <= 0) {
      this.sched(t0, { rate: target, semis: this.wantSemis(target) });
      this.fx.retime();
      if (phase && this.playing()) this.engine.phaseAlign(this, phase);
      return;
    }
    const r0 = this.rate();
    const D = (glideBeats * this.period()) / ((r0 + target) / 2);
    // About four rate steps a beat, so a glide never steps audibly.
    const steps = Math.max(8, Math.min(160, Math.round(glideBeats * 4)));
    this.glideUntil = t0 + D;
    // Where the phase would land if we just ramped, and the small extra speed that lands it on the master's beat.
    let corr = 0;
    const m = this.engine.masterDeck();
    if (phase && m && m !== this && m.playing()) {
      const p0 = this.posAt(t0);
      const pEnd = p0 + D * (r0 + target) / 2;
      const want = this.engine.alignedPos(this, pEnd, t0 + D, phase);
      corr = clamp((want - pEnd) / D, -0.06, 0.06);
    }
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const e = f * f * (3 - 2 * f); // smoothstep, so the change itself is eased
      const r = r0 + (target - r0) * e + (i < steps ? corr : 0);
      const t = t0 + D * f;
      this.sched(t, { rate: r, semis: this.wantSemis(r) });
    }
    this.fx.retime();
  }

  setPitch(semis) {
    this.pitch = clamp(Math.round(semis), -12, 12);
    this.applySemis();
  }

  setKeylock(on) { this.keylock = on; this.applySemis(); }

  applySemis({ atDownbeat = false } = {}) {
    let t = this.now() + this.engine.lead;
    if (atDownbeat && this.playing()) {
      const cur = this.posAt(t), bb = this.barBeat(cur);
      const next = this.barPos(Math.ceil(bb / 4 + 1e-6) * 4);
      t += (next - cur) / this.rate();
    }
    this.sched(t, { semis: this.wantSemis(this.segAt(t).rate) });
    this.engine.emit('deck', this);
  }

  /* ----- grid ----- */

  nudgeGrid(sec) { this.gridShift += sec; this.engine.emit('deck', this); this.engine.saveTrackState(this); }
  setBpm(bpm) { this.bpmOverride = bpm; this.applyRate(); this.engine.emit('deck', this); this.engine.saveTrackState(this); }
  // "Beat one is here": shift the grid so a downbeat sits on the playhead.
  gridHere() {
    if (!this.track?.analysis) return;
    const bb = this.barBeat(this.pos());
    let off = ((bb % 4) + 4) % 4;
    if (off > 2) off -= 4;
    this.gridShift += this.pos() - this.barPos(bb - off);
    this.engine.emit('deck', this);
    this.engine.saveTrackState(this);
  }

  // Temporary pitch-bend nudge (jog): speed up / slow down by `amount` while held.
  bend(amount) {
    this.bending = amount !== 0;
    const base = this.targetRate();
    const r = base * (1 + amount);
    this.sched(this.now() + 0.01, { rate: r, semis: this.wantSemis(r) });
  }

  /* ----- mixer controls ----- */

  params(name) {
    switch (name) {
      case 'trim': return [[this.trimG.gain, (v) => dbGain(v)]];
      case 'low': return [[this.lowG.gain, eqGain]];
      case 'mid': return [[this.midG.gain, eqGain]];
      case 'high': return [[this.highG.gain, eqGain]];
      case 'filter': return [[this.lp.frequency, lpFreq], [this.hp.frequency, hpFreq], [this.lp.Q, (p) => (p < -0.02 ? 1.4 : Math.SQRT1_2)], [this.hp.Q, (p) => (p > 0.02 ? 1.4 : Math.SQRT1_2)]];
      case 'fader': return [[this.faderG.gain, (v) => v * v]];
      case 'cut': return [[this.sum.gain, (v) => v]];
      default:
        if (name.startsWith('stem:')) {
          const g = this.stemGains.get(name.slice(5));
          return g ? [[g.gain, (v) => v * this.stemHeadroom()]] : [];
        }
        return [];
    }
  }

  // Set a control now (smoothly). A hand on a control takes it back from any automation running on it.
  set(name, v, { auto = false } = {}) {
    this.engine.recorder?.log(this, name, v);
    if (!auto && this.lanes[name]) this.engine.transition?.took?.(this, name);
    if (name.startsWith('stem:')) { this.stemState[name.slice(5)].vol = v; delete this.lanes[name]; this.applyStems(); return; }
    this.ctl[name] = v;
    delete this.lanes[name];
    const now = this.now();
    for (const [p, map] of this.params(name)) { cancelHold(p, now); p.setTargetAtTime(map(v), now, TC); }
    this.engine.emit('ctl', this);
  }

  get(name, t = this.now()) {
    const lane = this.lanes[name];
    if (lane) return laneValue(lane, t);
    if (name.startsWith('stem:')) return this.stemState[name.slice(5)].vol;
    return name === 'cut' ? 1 : this.ctl[name];
  }

  /* Automate a control: pts = [[contextTime, value], ...] (two points at one time make a step). */
  automate(name, pts) {
    if (!pts.length) return;
    this.lanes[name] = pts;
    const params = this.params(name);
    const t0 = pts[0][0];
    for (const [p, map] of params) {
      cancelHold(p, Math.max(this.now(), t0 - 0.001));
      p.setValueAtTime(map(pts[0][1]), t0);
      for (let i = 1; i < pts.length; i++) {
        const [ta, va] = pts[i - 1], [tb, vb] = pts[i];
        if (tb <= ta + 1e-4) { p.setValueAtTime(map(vb), tb); continue; }
        // Ramps run in control space: sample them so non-linear mappings (EQ, filter) still sweep evenly.
        const n = Math.max(1, Math.ceil((tb - ta) / 0.05));
        for (let k = 1; k <= n; k++) p.linearRampToValueAtTime(map(va + (vb - va) * (k / n)), ta + (tb - ta) * (k / n));
      }
    }
    const end = pts[pts.length - 1];
    this['laneEnd_' + name]?.();
    this['laneEnd_' + name] = this.engine.at(end[0] + 0.03, () => {
      if (this.lanes[name] !== pts) return;
      delete this.lanes[name];
      if (name.startsWith('stem:')) this.stemState[name.slice(5)].vol = end[1];
      else if (name !== 'cut') this.ctl[name] = end[1];
      this.engine.emit('ctl', this);
    });
  }

  stopAutomation() {
    const now = this.now();
    for (const name of Object.keys(this.lanes)) {
      const v = laneValue(this.lanes[name], now);
      this['laneEnd_' + name]?.();
      delete this.lanes[name];
      if (name.startsWith('stem:')) { this.stemState[name.slice(5)].vol = v; this.applyStems(); }
      else if (name === 'cut') { cancelHold(this.sum.gain, now); this.sum.gain.setTargetAtTime(1, now, TC); }
      else this.set(name, v, { auto: true });
    }
  }

  resetControls() {
    this.stopAutomation();
    for (const k of ['trim', 'low', 'mid', 'high', 'filter']) this.set(k, 0, { auto: true });
    this.set('fader', 1, { auto: true });
    const now = this.now();
    cancelHold(this.sum.gain, now); this.sum.gain.setTargetAtTime(1, now, TC);
    for (const r of Object.keys(this.stemState)) this.stemState[r] = { vol: 1, mute: false, solo: false };
    this.applyStems();
    this.fx.setOn(false);
  }

  stemHeadroom() { return 1; }

  // Loudness match: every song to about the same level, so a mix doesn't jump when the next one comes in.
  applyAutoGain(fixedDb = null) {
    const loud = this.track?.analysis?.loud;
    const db = fixedDb ?? (this.engine.matchLoudness && Number.isFinite(loud) ? clamp(LOUD_REF - loud, -9, 4.5) : 0);
    this.autoDb = db;
    cancelHold(this.autoG.gain, this.now());
    this.autoG.gain.setTargetAtTime(dbGain(db), this.now(), 0.05);
  }

  stemAudible(role) {
    const st = this.stemState[role];
    const anySolo = this.stems().some((r) => this.stemState[r]?.solo);
    return anySolo ? st.solo && !st.mute : !st.mute;
  }

  applyStems() {
    const now = this.now();
    for (const [role, g] of this.stemGains) {
      if (this.lanes['stem:' + role]) continue;
      const v = this.stemAudible(role) ? this.stemState[role].vol : 0;
      cancelHold(g.gain, now);
      g.gain.setTargetAtTime(v, now, TC);
    }
    this.engine.emit('ctl', this);
  }

  toggleStem(role, what) {
    const s = this.stemState[role];
    if (!s) return;
    s[what] = !s[what];
    this.applyStems();
    // Recorded as the stem's audible level, which is what a replay needs.
    if (this.engine.recorder) for (const r of this.stems()) this.engine.recorder.log(this, 'stem:' + r, this.stemAudible(r) ? this.stemState[r].vol : 0);
  }

  setCue(on) { this.cueOn = on; this.cueG.gain.setTargetAtTime(on ? 1 : 0, this.now(), TC); this.engine.emit('ctl', this); }

  // The deck's state for a mashup recipe or a saved transition.
  snapshot() {
    return {
      ctl: { ...this.ctl },
      stems: JSON.parse(JSON.stringify(this.stemState)),
      pitch: this.pitch, keyShift: this.keyShift, keylock: this.keylock, autoDb: this.autoDb || 0,
      fx: { type: this.fx.type, on: this.fx.on, amount: this.fx.amount, beat: this.fx.beat },
    };
  }
}

function laneValue(pts, t) {
  if (t <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [ta, va] = pts[i - 1], [tb, vb] = pts[i];
    if (t <= tb) return tb <= ta ? vb : va + (vb - va) * ((t - ta) / (tb - ta));
  }
  return pts[pts.length - 1][1];
}

/* ---------------- Engine ---------------- */

export class DJEngine extends EventTarget {
  /* split: each deck to its own pair of output channels (A = 0-1, B = 2-3) with no limiter, for rendering. */
  constructor(ctx, { small = false, split = false } = {}) {
    super();
    this.ctx = ctx;
    this.small = small;
    this.split = split;
    this.bus = ctx.createGain();
    this.masterG = ctx.createGain();
    this.masterG.gain.value = 0.9;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -5.5;
    compressor.knee.value = 2;
    compressor.ratio.value = 20;
    compressor.attack.value = 0.0005;
    compressor.release.value = 0.12;
    // The compressor has automatic makeup gain and can overshoot on attacks.
    // Leave ~2 dB headroom, then round exceptional peaks without buffering.
    // WaveShaper clamps outside [-1, 1], so even an isolated spike is bounded.
    const trim = ctx.createGain();
    trim.gain.value = 0.8;
    this.limiter = ctx.createWaveShaper();
    this.limiter.curve = Float32Array.from({ length: 4097 }, (_, i) => {
      const x = i / 2048 - 1, over = Math.abs(x) - 0.875;
      return over <= 0 ? x : Math.sign(x) * (0.875 + over * (1 - 4 * over));
    });
    if (split) {
      this.merger = ctx.createChannelMerger(4);
      this.merger.connect(ctx.destination);
      this.outs = [0, 1].map((i) => {
        const g = ctx.createGain(), sp = ctx.createChannelSplitter(2);
        g.channelCount = 2; g.channelCountMode = 'explicit';
        g.connect(sp); sp.connect(this.merger, 0, i * 2); sp.connect(this.merger, 1, i * 2 + 1);
        return g;
      });
    } else this.bus.connect(this.masterG).connect(compressor).connect(trim).connect(this.limiter).connect(ctx.destination);
    this.cueBus = ctx.createGain();
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.limiter.connect(this.analyser);
    this.decks = [new Deck(this, 'A'), new Deck(this, 'B')];
    this.masterId = null;        // 'A' | 'B' | null (auto)
    this.manual = null;          // { bpm, key } when the master is set by hand
    this.autoKey = true;
    this.keyCap = 3;
    this.glideBeats = 16;
    this.xfade = 0.5;
    this.xcurve = 'smooth';
    this.transition = null;
    this.lead = 0.05;
    this.matchLoudness = !split;   // renders keep the levels the mix was made at
    this.applyXfade();
    // Songs with a live drummer drift: a synced deck follows the master's beats, not just its average tempo.
    if (!split && !ctx.startRendering) this.phaseTimer = setInterval(() => this.followBeats(), 200);
  }

  /* Keep synced decks on the master's beat when either song has a beat map (a fixed grid can't drift: its schedule
     is exact). A small speed nudge, never a jump: at most 2% for under a second. */
  followBeats(rendering = false) {
    const m = this.masterDeck();
    if (!m || !m.playing() || (!rendering && this.ctx.state !== 'running')) return;
    const t = this.ctx.currentTime + this.lead + 0.03;
    for (const d of this.decks) {
      if (d === m || !d.sync || !d.playing() || d.bending || d.braking || !(d.beatMap() || m.beatMap())) continue;
      if ((d.glideUntil || 0) > t) continue;
      const mp = m.posAt(t), dp = d.posAt(t);
      if (d.segAt(t).loop || m.segAt(t).loop) continue;
      const diff = m.barBeat(mp) - d.barBeat(dp);
      const err = diff - Math.round(diff);                       // beats the synced deck is behind (+) or ahead (−)
      const mBps = (m.localBpm(mp) / 60) * m.rate();               // master beats per second now
      const base = tempoRatio(d.localBpm(dp), mBps * 60);                    // rate that matches the master's local tempo
      // Make up the error over about a second.
      const want = clamp(base * (1 + clamp(err / Math.max(0.5, mBps), -0.02, 0.02)), d.targetRate() * 0.98, d.targetRate() * 1.02);
      if (Math.abs(want / d.rate() - 1) < 0.0004) continue;
      d.sched(t, { rate: want, semis: d.wantSemis(want) });
    }
  }

  // UI bookkeeping follows the rendering clock even across a suspended tab.
  // AudioParam curves and worklet schedules already run on the audio thread.
  at(time, fn) {
    const tick = this.ctx.createConstantSource();
    tick.offset.value = 0;
    tick.connect(this.bus);
    tick.onended = () => { tick.disconnect(); fn(); };
    tick.start(time);
    tick.stop(time + 0.001);
    return () => { tick.onended = null; tick.disconnect(); };
  }

  deckOut(id) { return this.split ? this.outs[id === 'A' ? 0 : 1] : this.bus; }

  emit(type, deck) { this.dispatchEvent(new CustomEvent(type, { detail: deck })); }
  deck(id) { return this.decks.find((d) => d.id === id); }
  other(d) { return d === this.decks[0] ? this.decks[1] : this.decks[0]; }

  // The time the listener is hearing now (output latency taken off), for playheads and waveforms.
  audibleTime() {
    const ctx = this.ctx;
    // A suspended or interrupted context can retain its last output timestamp
    // while the wall clock continues. Never extrapolate beyond rendered audio.
    const ts = ctx.getOutputTimestamp?.();
    if (ts?.contextTime > 0 && ts.performanceTime > 0) {
      if (ctx.state !== 'running') return ts.contextTime;
      return Math.min(ctx.currentTime, ts.contextTime + (performance.now() - ts.performanceTime) / 1000);
    }
    return ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
  }

  /* ----- master ----- */

  masterDeck() {
    if (this.manual) return null;
    if (this.masterId) return this.deck(this.masterId);
    // Auto: a playing deck that isn't following anyone, else the louder playing deck (ties keep the last leader).
    const free = this.decks.filter((d) => d.track && d.playing() && !d.sync);
    if (free.length === 1) return (this._autoMaster = free[0]);
    const live = this.decks.filter((d) => d.track && d.playing());
    if (live.length === 1) return (this._autoMaster = live[0]);
    if (live.length === 2) {
      const [a, b] = live;
      const ga = this.sideGain(a) * a.ctl.fader, gb = this.sideGain(b) * b.ctl.fader;
      if (Math.abs(ga - gb) > 0.3) this._autoMaster = ga > gb ? a : b;
      return this._autoMaster || a;
    }
    return this._autoMaster && this._autoMaster.track ? this._autoMaster : this.decks.find((d) => d.track) || null;
  }

  masterBpm() {
    if (this.manual) return this.manual.bpm;
    const m = this.masterDeck();
    return m ? m.bpm() * m.tempo : 120;
  }

  masterKey() {
    if (this.manual?.key) return this.manual.key;
    const m = this.masterDeck();
    return m ? m.key() : null;
  }

  setMaster(id) {
    this.masterId = id;
    this.manual = null;
    for (const d of this.decks) if (d.id === id) { if (d.sync) d.tempo = d.rate(); d.sync = false; d.keyShift = 0; d.applySemis(); }
    this.resync();
    this.emit('master', null);
  }

  setManual(bpm, key = null) {
    this.manual = { bpm, key };
    this.masterId = null;
    this.resync();
    this.emit('master', null);
  }

  isSyncedPlaying(d) { const m = this.masterDeck(); return d.sync && m && m !== d && m.playing(); }

  // Turn sync on for a deck: tempo glides to the master, key moves to fit, and the beats line up.
  setSync(d, on, { glideBeats = this.glideBeats } = {}) {
    d.sync = on;
    if (on && this.masterId === d.id) this.masterId = null;
    if (!on) { d.tempo = d.rate(); this.emit('deck', d); return; }
    this.matchKey(d);
    d.applyRate({ glideBeats: d.playing() ? glideBeats : 0, phase: 'beat' });
    this.emit('deck', d);
  }

  resync() {
    for (const d of this.decks) if (d.sync && d !== this.masterDeck()) { this.matchKey(d); d.applyRate({ glideBeats: d.playing() ? this.glideBeats : 0, phase: 'beat' }); }
  }

  onTempoChange(d) {
    if (d === this.masterDeck()) for (const o of this.decks) if (o !== d && o.sync) o.applyRate({ phase: 'beat' });
    this.emit('deck', d);
  }

  onDeckLoaded(d) {
    if (d.sync || (this.autoSync && this.masterDeck() && this.masterDeck() !== d)) { d.sync = true; this.matchKey(d); d.applyRate(); }
  }

  matchKey(d, { atDownbeat = true } = {}) {
    const mk = this.masterKey();
    const own = d.track?.key || d.track?.analysis?.key;
    if (!this.autoKey || !mk || !own || d === this.masterDeck()) { d.keyMatch = null; if (d.keyShift) { d.keyShift = 0; d.applySemis({ atDownbeat }); } return null; }
    const base = shiftKey(own, d.pitch + (d.keylock ? 0 : 12 * Math.log2(d.targetRate())));
    const m = bestShift(base, mk, this.keyCap);
    d.keyMatch = m;
    if (m.over) { d.keyShift = 0; } else d.keyShift = m.semitones;
    d.applySemis({ atDownbeat });
    return m;
  }

  /* ----- phase ----- */

  /* Where deck `d` should be at context time `t` to sit on the master's grid near position `near`.
     level: 'beat' lines up beats, 'bar' lines up beat one of bars, 'phrase' lines up 8-bar phrases. */
  alignedPos(d, near, t, level = 'beat') {
    const m = this.masterDeck();
    if (!m || m === d) return near;
    const unit = level === 'phrase' ? 32 : level === 'bar' ? 4 : 1;
    const mb = m.barBeat(m.posAt(t));               // master beats since its downbeat (fractional)
    const frac = ((mb % unit) + unit) % unit;        // where in its bar/phrase it is
    const db = d.barBeat(near);
    const k = Math.round((db - frac) / unit);
    return d.barPos(k * unit + frac);
  }

  // Line a playing deck up with the master now (a tiny jump on the next beat).
  phaseAlign(d, level = 'beat') {
    if (!d.playing()) return;
    const t = this.ctx.currentTime + this.lead + 0.02;
    const p = d.posAt(t);
    const want = this.alignedPos(d, p, t, level);
    if (Math.abs(want - p) > 0.002) d.sched(t, { input: want });
  }

  /* A start for deck `d` from about `from` that lands on the master's grid: the next master beat (or bar/phrase)
     at which `from`'s own position in its bar matches. Returns { t, input }. */
  alignedStart(d, from, level = 'bar') {
    const m = this.masterDeck();
    const now = this.ctx.currentTime + this.lead + 0.03;
    if (!m || !m.playing()) return { t: now, input: from };
    const unit = level === 'phrase' ? 32 : level === 'bar' ? 4 : 1;
    const start = d.quantize ? d.snap(from) : from;
    const own = ((Math.round(d.barBeat(start)) % unit) + unit) % unit;
    const mp = m.posAt(now), r = m.rate();
    const mb = m.barBeat(mp);
    let target = Math.ceil(mb);
    while ((((target % unit) + unit) % unit) !== own) target++;
    const t = now + (m.barPos(target) - mp) / r;
    return { t, input: start };
  }

  /* ----- crossfader ----- */

  sideGain(d) {
    const [a, b] = XCURVES[this.xcurve](this.xfade);
    return d === this.decks[0] ? a : b;
  }

  setXfade(x, { at = null, auto = false } = {}) {
    if (!auto && this.xLane) this.transition?.took?.(null, 'x');
    this.xfade = clamp(x, 0, 1);
    this.recorder?.log(null, 'x', this.xfade);
    delete this.xLane;
    const now = at ?? this.ctx.currentTime;
    const [a, b] = XCURVES[this.xcurve](this.xfade);
    for (const [d, g] of [[this.decks[0], a], [this.decks[1], b]]) { cancelHold(d.xG.gain, now); d.xG.gain.setTargetAtTime(g, now, TC); }
    this.emit('xfade', null);
  }
  applyXfade() { this.setXfade(this.xfade, { auto: true }); }
  setCurve(c) { this.xcurve = c; this.applyXfade(); }

  automateXfade(pts) {
    this.xLane = pts;
    const curve = XCURVES[this.xcurve === 'cut' ? 'smooth' : this.xcurve];
    this.decks.forEach((d, i) => {
      const p = d.xG.gain;
      cancelHold(p, Math.max(this.ctx.currentTime, pts[0][0] - 0.001));
      p.setValueAtTime(curve(pts[0][1])[i], pts[0][0]);
      for (let j = 1; j < pts.length; j++) {
        const [ta, va] = pts[j - 1], [tb, vb] = pts[j];
        if (tb <= ta + 1e-4) { p.setValueAtTime(curve(vb)[i], tb); continue; }
        const n = Math.max(1, Math.ceil((tb - ta) / 0.05));
        for (let k = 1; k <= n; k++) p.linearRampToValueAtTime(curve(va + (vb - va) * (k / n))[i], ta + (tb - ta) * (k / n));
      }
    });
    const end = pts[pts.length - 1];
    this.xEnd?.();
    this.xEnd = this.at(end[0] + 0.03, () => { if (this.xLane === pts) { delete this.xLane; this.xfade = end[1]; this.emit('xfade', null); } });
  }

  xfadeNow() { return this.xLane ? laneValue(this.xLane, this.ctx.currentTime) : this.xfade; }

  setMasterVolume(v) { this.masterG.gain.setTargetAtTime(v, this.ctx.currentTime, TC); this.masterVol = v; }

  /* ----- persistence hook (set by the app) ----- */
  saveTrackState(d) { this.onSaveTrack?.(d); }

  stopAll() { for (const d of this.decks) { d.stop(); d.stopAutomation(); } this.transition?.cancel?.(); }
}
