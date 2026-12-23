// The tunes that announce a notice from Ludo's team (info, general, status, critical). Everything else Ludo plays is in
// src/sfx.js. They have their own room, and bass goes straight to the master.
export class Cues {
  constructor(ctx, out, room) {
    this.ctx = ctx;
    this.inputBus = ctx.createGain();
    this.bassBus = ctx.createGain();
    this.inputBus.connect(new GainNode(ctx, { gain: 0.76 })).connect(out);
    this.bassBus.connect(out);
    this.bassBus.gain.value = 0.76;
    this.inputBus.connect(room);
    this.pinkNoiseBuffer = this._createPinkNoiseBuffer(2);
  }

  _createPinkNoiseBuffer(duration = 3.6) {
    const sr = this.ctx.sampleRate;
    const len = Math.floor(sr * duration);
    const buf = this.ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const out = buf.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      let seed = ch === 0 ? 314159 : 271828;
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        return (seed / 4294967296) * 2 - 1;
      };
      for (let i = 0; i < len; i++) {
        const w = rand();
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.06;
        b6 = w * 0.115926;
      }
    }
    return buf;
  }

  _panner(pan = 0) {
    const p = this.ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    return p;
  }

  playAirSwell(startTime, duration = 0.9, options = {}) {
    const {
      attackRatio = 0.25, gain = 0.09, freqStart = 320, freqPeak = 2100, freqEnd = 650,
      Q = 1.6, panOffset = 0.38, dest = this.inputBus
    } = options;
    const attack = Math.max(0.01, duration * attackRatio);
    [-panOffset, panOffset].forEach((p, idx) => {
      const src = this.ctx.createBufferSource();
      src.buffer = this.pinkNoiseBuffer;
      src.loop = true;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.Q.value = Q;
      const m = idx === 0 ? 0.96 : 1.04;
      flt.frequency.setValueAtTime(freqStart * m, startTime);
      flt.frequency.exponentialRampToValueAtTime(freqPeak * m, startTime + attack);
      flt.frequency.exponentialRampToValueAtTime(freqEnd * m, startTime + duration);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, startTime);
      g.gain.linearRampToValueAtTime(gain, startTime + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

      const panner = this._panner(p);
      src.connect(flt); flt.connect(g); g.connect(panner); panner.connect(dest);
      src.start(startTime, idx * 0.4);
      src.stop(startTime + duration + 0.06);
    });
  }

  // A soft pitch scoop and a short, slightly inharmonic rim. Keep the
  // rim much shorter than the body so held navigation stays clean.
  drop(t, hz, length, level, pan = 0, bend = 1.24, attack = 0.003) {
    const out = this._panner(pan);
    out.connect(this.inputBus);
    const partial = (ratio, amp, duration) => {
      const osc = this.ctx.createOscillator(), env = this.ctx.createGain();
      osc.frequency.setValueAtTime(hz * ratio * bend, t);
      osc.frequency.exponentialRampToValueAtTime(hz * ratio, t + duration * 0.24);
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(level * amp, t + Math.min(attack, duration * 0.3));
      env.gain.exponentialRampToValueAtTime(0.00008, t + duration);
      env.gain.linearRampToValueAtTime(0, t + duration + 0.004);
      osc.connect(env).connect(out);
      osc.start(t);
      osc.stop(t + duration + 0.005);
    };
    partial(1, 1, length);
    partial(2.03, 0.24, length * 0.52);
    partial(3.81, 0.09, length * 0.23);
  }

  // Keep the low end centered and out of the room reverb. The second
  // and third harmonics carry the impact on small speakers.
  boom(t, hz, length, level) {
    this.bassWave ??= this.ctx.createPeriodicWave(
      new Float32Array(4), new Float32Array([0, 1, 0.38, 0.19])
    );
    const osc = this.ctx.createOscillator(), env = this.ctx.createGain();
    osc.setPeriodicWave(this.bassWave);
    osc.frequency.setValueAtTime(hz * 1.96, t);
    osc.frequency.exponentialRampToValueAtTime(hz * 1.07, t + 0.045);
    osc.frequency.exponentialRampToValueAtTime(hz, t + length * 0.5);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level, t + 0.012);
    env.gain.exponentialRampToValueAtTime(level * 0.55, t + length * 0.22);
    env.gain.exponentialRampToValueAtTime(0.0001, t + length);
    env.gain.linearRampToValueAtTime(0, t + length + 0.01);
    osc.connect(env).connect(this.bassBus);
    osc.start(t);
    osc.stop(t + length + 0.012);
  }

  // Two overlapping notes with a soft onset and a quiet octave tail.
  chime(t, first, last, spacing, level) {
    this.drop(t, first, 0.32, level, -0.06, 0.975, 0.009);
    this.drop(t + spacing, last, 0.53, level * 0.86, 0.06, 1.012, 0.014);
    this.drop(t + spacing + 0.026, last * 2, 0.46, level * 0.12, 0.16, 1, 0.021);
  }

  // A sustained bell with a rounded attack. The octave fades early,
  // leaving the fundamental to carry the phrase on small speakers.
  bell(t, hz, duration, level, pan = 0) {
    const out = this._panner(pan);
    out.connect(this.inputBus);
    const voice = (ratio, gain, length) => {
      const osc = this.ctx.createOscillator(), env = this.ctx.createGain();
      osc.frequency.value = hz * ratio;
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(gain, t + 0.015);
      env.gain.exponentialRampToValueAtTime(gain * 0.42, t + length * 0.43);
      env.gain.exponentialRampToValueAtTime(0.0001, t + length);
      env.gain.linearRampToValueAtTime(0, t + length + 0.005);
      osc.connect(env).connect(out);
      osc.start(t);
      osc.stop(t + length + 0.006);
    };
    voice(1, level, duration);
    voice(2.007, level * 0.23, duration * 0.54);
  }

  // Heads up. Three light taps and a softer answer an octave above the bass.
  announce_info(t) {
    this.drop(t, 440, 0.36, 0.12, -0.15);
    this.drop(t + 0.105, 554, 0.38, 0.10);
    this.bell(t + 0.21, 659, 0.86, 0.095, 0.15);
    this.bell(t + 0.74, 494, 0.64, 0.082, -0.12);
    this.bell(t + 1.04, 740, 0.85, 0.083, 0.13);
    this.bell(t + 1.55, 330, 1.38, 0.083);
    this.bell(t + 1.59, 659, 1.12, 0.062, 0.1);
  }

  // General. A rising fifth opens into a broad D major fanfare.
  announce_general(t) {
    this.boom(t, 73.4, 0.82, 0.29);
    this.chime(t, 294, 440, 0.13, 0.15);
    this.bell(t + 0.38, 587, 0.72, 0.12, -0.16);
    this.bell(t + 0.78, 740, 0.82, 0.12, 0.16);
    this.playAirSwell(t + 0.94, 1.5, { gain: 0.32, attackRatio: 0.37, freqPeak: 1600 });
    this.bell(t + 1.24, 659, 0.64, 0.095);
    this.bell(t + 1.52, 440, 0.78, 0.11, -0.14);
    this.boom(t + 1.91, 73.4, 1.13, 0.32);
    this.bell(t + 1.91, 294, 1.75, 0.125);
    this.bell(t + 1.96, 370, 1.53, 0.085, -0.24);
    this.bell(t + 2.03, 587, 1.47, 0.092, 0.22);
    this.drop(t + 2.32, 880, 0.94, 0.067, 0.1, 1.01);
  }

  // Status. Two measured pairs, then a suspended chord.
  announce_status(t) {
    for (const beat of [t, t + 1.04]) {
      this.boom(beat, 61.74, 0.75, 0.31);
      this.bell(beat, 370, 0.47, 0.145, -0.1);
      this.drop(beat + 0.24, 247, 0.51, 0.16, 0.1, 1.1);
      this.bell(beat + 0.24, 494, 0.72, 0.096, 0.1);
    }
    this.bell(t + 2.08, 440, 0.58, 0.122);
    this.boom(t + 2.46, 55, 1.08, 0.29);
    this.bell(t + 2.46, 220, 1.64, 0.124, -0.09);
    this.bell(t + 2.52, 330, 1.51, 0.088, 0.12);
    this.bell(t + 2.73, 494, 1.21, 0.073);
  }

  // Critical. Match the controller's accelerating pulses, repeat once,
  // then leave a tense falling interval hanging over the final impact.
  announce_critical(t) {
    for (const beat of [t, t + 1.76]) {
      this.boom(beat, 73.4, 0.62, 0.36);
      [0, 0.16, 0.32, 0.48, 0.70, 0.83, 0.96].forEach((offset, i) => {
        const hz = i % 2 ? 440 : 622;
        this.bell(beat + offset, hz, 0.23, 0.137);
        this.drop(beat + offset, hz / 2, 0.24, 0.125, 0, 1.06);
      });
      this.boom(beat + 1.15, 55, 0.79, 0.38);
      this.bell(beat + 1.15, 311, 0.88, 0.15, -0.1);
      this.bell(beat + 1.15, 440, 0.83, 0.12, 0.1);
    }
    this.bell(t + 3.54, 311, 0.56, 0.135);
    this.boom(t + 3.82, 55, 1.08, 0.39);
    this.bell(t + 3.82, 220, 1.45, 0.15);
    this.bell(t + 3.85, 311, 1.24, 0.085);
  }
}
