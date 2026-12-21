/* Beat-synced deck effects: echo, reverb, flanger, phaser, gate. One slot per deck, an insert with wet/dry.
   Every change is a short ramp so nothing clicks. `bpm()` gives the deck's playing tempo for beat lengths. */

export const FX_TYPES = [
  { id: 'echo', label: 'Echo', beats: [1 / 4, 1 / 2, 3 / 4, 1, 2], beat: 3 / 4 },
  { id: 'reverb', label: 'Reverb', beats: [1, 2, 4, 8], beat: 4 },
  { id: 'flanger', label: 'Flanger', beats: [2, 4, 8, 16], beat: 8 },
  { id: 'phaser', label: 'Phaser', beats: [1, 2, 4, 8], beat: 4 },
  { id: 'gate', label: 'Gate', beats: [1 / 8, 1 / 4, 1 / 2, 1], beat: 1 / 4 },
];

const T = 0.012; // ramp time constant: fast, but no clicks

function impulse(ctx, seconds) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const env = Math.pow(1 - i / len, 3.2);
      lp = lp * 0.55 + (Math.random() * 2 - 1) * 0.45; // a little darker than white noise
      d[i] = lp * env * (i < 40 ? i / 40 : 1);
    }
  }
  return buf;
}

// Smooth square for the gate: odd harmonics with a gentle roll-off (no hard edges, so no clicks).
function softSquare(ctx) {
  const n = 12, re = new Float32Array(n), im = new Float32Array(n);
  for (let k = 1; k < n; k += 2) im[k] = (4 / (Math.PI * k)) * Math.exp(-k / 9);
  return ctx.createPeriodicWave(re, im, { disableNormalization: true });
}

export class DeckFX {
  constructor(ctx, bpm) {
    this.ctx = ctx;
    this.bpm = bpm;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.dry = ctx.createGain();
    this.wetGain = ctx.createGain();
    this.wetGain.gain.value = 0;
    this.input.connect(this.dry).connect(this.output);
    this.wetGain.connect(this.output);
    this.type = null;
    this.on = false;
    this.amount = 0.5;
    this.beat = 1;
    this.nodes = null;
    this.reverbIR = null;
  }

  beatSec() { return (60 / Math.max(30, this.bpm() || 120)) * this.beat; }

  setType(id) {
    if (id === this.type) return;
    const was = this.on;
    this._teardown();
    this.type = id;
    const def = FX_TYPES.find((f) => f.id === id);
    if (def && !def.beats.includes(this.beat)) this.beat = def.beat;
    if (id) this._build();
    if (was) this.setOn(true);
  }

  setBeat(b) { this.beat = b; this.retime(); }

  setAmount(v) { this.amount = Math.max(0, Math.min(1, v)); this._mix(); }

  setOn(on) { this.on = on && Boolean(this.type); this._mix(); if (this.nodes?.lfo) this.retime(); }

  _mix() {
    const now = this.ctx.currentTime;
    const w = this.on ? this.amount : 0;
    if (this.type === 'gate') {
      // A gate replaces the signal instead of adding to it.
      this.dry.gain.setTargetAtTime(this.on ? 0 : 1, now, T);
      this.wetGain.gain.setTargetAtTime(this.on ? 1 : 0, now, T);
      if (this.nodes) this.nodes.depth.gain.setTargetAtTime(0.5 * w, now, T);
      return;
    }
    // Echo and reverb keep the dry signal; flanger and phaser cross-fade into it.
    const keepDry = this.type === 'echo' || this.type === 'reverb';
    this.dry.gain.setTargetAtTime(keepDry ? 1 : 1 - w * 0.5, now, T);
    this.wetGain.gain.setTargetAtTime(keepDry ? w * 0.9 : w * 0.7, now, T);
  }

  // Tempo changed or beat length changed: move the timing smoothly.
  retime() {
    if (!this.nodes) return;
    const now = this.ctx.currentTime, s = this.beatSec();
    const n = this.nodes;
    if (this.type === 'echo') n.delay.delayTime.setTargetAtTime(Math.min(3.9, s), now, 0.05);
    if (n.lfo) n.lfo.frequency.setTargetAtTime(1 / s, now, 0.05);
    if (this.type === 'reverb') n.pre.delayTime.setTargetAtTime(Math.min(0.12, s / 16), now, 0.05);
  }

  /* The gate's on/off has to sit on the beat: restart its LFO so a peak lands on `beatTime` (context time). */
  alignTo(beatTime) {
    if (this.type !== 'gate' || !this.nodes) return;
    const ctx = this.ctx, n = this.nodes;
    const old = n.lfo;
    const lfo = ctx.createOscillator();
    lfo.setPeriodicWave(n.wave);
    lfo.frequency.value = 1 / this.beatSec();
    lfo.connect(n.depth);
    // softSquare starts at its rising zero crossing; a quarter cycle before the beat puts the open half on it.
    let start = beatTime - this.beatSec() / 4;
    while (start < ctx.currentTime + 0.01) start += this.beatSec();
    lfo.start(start);
    if (old) { try { old.stop(start); } catch {} }
    n.lfo = lfo;
  }

  _build() {
    const ctx = this.ctx, s = this.beatSec();
    const n = {};
    if (this.type === 'echo') {
      n.delay = ctx.createDelay(4);
      n.delay.delayTime.value = Math.min(3.9, s);
      n.fb = ctx.createGain(); n.fb.gain.value = 0.48;
      n.hp = ctx.createBiquadFilter(); n.hp.type = 'highpass'; n.hp.frequency.value = 220;
      n.lp = ctx.createBiquadFilter(); n.lp.type = 'lowpass'; n.lp.frequency.value = 6500;
      this.input.connect(n.delay);
      n.delay.connect(n.hp).connect(n.lp).connect(n.fb).connect(n.delay);
      n.lp.connect(this.wetGain);
    } else if (this.type === 'reverb') {
      this.reverbIR ||= impulse(ctx, 3.2);
      n.pre = ctx.createDelay(0.5); n.pre.delayTime.value = Math.min(0.12, s / 16);
      n.hp = ctx.createBiquadFilter(); n.hp.type = 'highpass'; n.hp.frequency.value = 300;
      n.conv = ctx.createConvolver(); n.conv.buffer = this.reverbIR;
      this.input.connect(n.pre).connect(n.hp).connect(n.conv).connect(this.wetGain);
    } else if (this.type === 'flanger' || this.type === 'phaser') {
      n.lfo = ctx.createOscillator(); n.lfo.type = 'sine'; n.lfo.frequency.value = 1 / s;
      n.depth = ctx.createGain();
      if (this.type === 'flanger') {
        n.delay = ctx.createDelay(0.05); n.delay.delayTime.value = 0.004;
        n.depth.gain.value = 0.0032;
        n.fb = ctx.createGain(); n.fb.gain.value = 0.55;
        n.lfo.connect(n.depth).connect(n.delay.delayTime);
        this.input.connect(n.delay); n.delay.connect(n.fb).connect(n.delay);
        n.delay.connect(this.wetGain);
      } else {
        n.depth.gain.value = 700;
        let prev = this.input;
        n.stages = [];
        for (let i = 0; i < 6; i++) {
          const ap = ctx.createBiquadFilter(); ap.type = 'allpass'; ap.frequency.value = 900; ap.Q.value = 0.6;
          n.depth.connect(ap.frequency);
          prev.connect(ap); prev = ap; n.stages.push(ap);
        }
        n.lfo.connect(n.depth);
        prev.connect(this.wetGain);
      }
      n.lfo.start();
    } else if (this.type === 'gate') {
      n.wave = softSquare(ctx);
      n.vca = ctx.createGain(); n.vca.gain.value = 0.5; // 0.5 ± depth: fully open/shut at depth 0.5
      n.depth = ctx.createGain(); n.depth.gain.value = 0;
      n.depth.connect(n.vca.gain);
      this.input.connect(n.vca).connect(this.wetGain);
      n.lfo = null;
      this.nodes = n;
      this.alignTo(ctx.currentTime);
      return;
    }
    this.nodes = n;
  }

  _teardown() {
    const n = this.nodes;
    if (!n) return;
    const now = this.ctx.currentTime;
    this.wetGain.gain.setTargetAtTime(0, now, T);
    this.dry.gain.setTargetAtTime(1, now, T);
    const nodes = Object.values(n).flat().filter((x) => x && typeof x.disconnect === 'function');
    // Let the wet tail fade before cutting it loose.
    setTimeout(() => {
      for (const x of nodes) { try { x.stop?.(); } catch {} try { x.disconnect(); } catch {} }
      try { this.input.disconnect(); } catch {}
      this.input.connect(this.dry);
      if (this.nodes) this._reconnectCurrent();
    }, 80);
    this.nodes = null;
  }

  // _teardown disconnects input from everything; a new effect built meanwhile needs its input back.
  _reconnectCurrent() {
    const n = this.nodes;
    if (this.type === 'echo') this.input.connect(n.delay);
    else if (this.type === 'reverb') this.input.connect(n.pre);
    else if (this.type === 'flanger') this.input.connect(n.delay);
    else if (this.type === 'phaser') this.input.connect(n.stages[0]);
    else if (this.type === 'gate') this.input.connect(n.vca);
  }
}
