// Ludo's tonal cues. Both players share a room and send bass straight to the master.
export class Cues {
  constructor(ctx, out, room, noise) {
    this.ctx = ctx;
    this.inputBus = ctx.createGain();
    this.bassBus = ctx.createGain();
    this.inputBus.connect(new GainNode(ctx, { gain: 0.76 })).connect(out);
    this.bassBus.connect(out);
    this.setLevel(1);
    this.inputBus.connect(room);
    this.pinkNoiseBuffer = noise || this._createPinkNoiseBuffer(2);
  }

  setLevel(value) {
    this.inputBus.gain.value = value;
    this.bassBus.gain.value = 0.76 * value;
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

  nav_tick(t, dir = 0) {
    this.drop(t, 493 + 12 * dir, 0.092, 0.145, dir * 0.09, 1.44, 0.0015);
  }
  nav_hover(t) { this.drop(t, 506, 0.07, 0.09); }
  nav_edge(t, dir) { this.drop(t, 182, 0.108, 0.16, dir * 0.2, 1.8); }
  nav_section(t, dir) {
    this.drop(t, 294, 0.14, 0.13);
    this.drop(t + 0.023, dir < 0 ? 660 : 440, 0.125, 0.085, 0, 0.87);
  }
  nav_tab(t) {
    this.boom(t, 92.5, 0.23, 0.125);
    this.drop(t, 370, 0.15, 0.14, -0.15);
    this.drop(t + 0.042, 554, 0.19, 0.115, 0.15);
  }
  slider(t, value) { this.drop(t, 440 * 2 ** (value / 10), 0.065, 0.11); }
  toggle(t, on) {
    this.drop(t, on ? 440 : 740, 0.069, 0.12);
    this.drop(t + 0.029, on ? 740 : 440, 0.112, 0.12);
  }
  confirm(t) {
    this.boom(t, 82.4, 0.29, 0.16);
    this.chime(t, 494, 659, 0.065, 0.112);
  }
  cancel(t) {
    this.chime(t, 440, 294, 0.054, 0.107);
  }
  error(t) {
    this.drop(t, 208, 0.19, 0.19);
    this.drop(t + 0.104, 165, 0.24, 0.18);
  }

  // Sweep a narrow band of air past the tonal landing point.
  slide(t, opening, wide) {
    if (!wide) this.boom(t + 0.04, opening ? 73.4 : 65.4, 0.37, 0.205);
    const length = wide ? 0.46 : 0.29;
    this.playAirSwell(t, length, {
      attackRatio: 0.31, gain: 1.15, Q: 2.2, panOffset: wide ? 0.72 : 0.38,
      freqStart: opening ? 270 : 2300, freqPeak: opening ? 1740 : 690,
      freqEnd: opening ? 3300 : 190
    });
    this.drop(t, opening ? 220 : 330, length, 0.085, 0, opening ? 0.84 : 1.22, 0.035);
    this.drop(t + length * 0.29, opening ? 440 : 220, length, 0.082, 0, opening ? 0.93 : 1.08, 0.012);
  }
  control_open(t) { this.slide(t, true, false); }
  control_close(t) { this.slide(t, false, false); }
  details_in(t) {
    this.drop(t, 587, 0.14, 0.125);
    this.slide(t, true, true);
    this.boom(t + 0.075, 73.4, 0.72, 0.38);
    this.drop(t + 0.154, 740, 0.52, 0.065, 0.23, 0.99);
  }
  details_out(t) {
    this.slide(t, false, true);
    this.boom(t + 0.098, 55, 0.55, 0.30);
  }
  game_launch(t) {
    this.playAirSwell(t, 0.7, { gain: 0.65, freqPeak: 2600 });
    this.drop(t, 294, 0.32, 0.15, -0.18);
    this.drop(t + 0.071, 440, 0.42, 0.14, 0.18);
    this.boom(t + 0.146, 55, 1.04, 0.46);
    this.drop(t + 0.16, 659, 0.78, 0.11, -0.12, 0.98);
    this.drop(t + 0.182, 880, 0.86, 0.065, 0.18, 1.01);
  }
  controller_connect(t) {
    this.boom(t, 82.4, 0.34, 0.17);
    this.chime(t, 330, 494, 0.096, 0.13);
  }
  notification(t) {
    this.chime(t, 587, 740, 0.115, 0.118);
    this.drop(t + 0.118, 370, 0.58, 0.063, 0, 1, 0.024);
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
