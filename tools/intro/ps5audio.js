// MetaPS5AudioEngine — 25-Sound Zero-Dependency Standalone ES Module
// Musical Palette: E-flat Major 9 / F Lydian (Includes Switch x Meta Internet Speed Test Suite)
export const NOTES = {
  "Eb2": 77.78,
  "Bb2": 116.54,
  "Eb3": 155.56,
  "F3": 174.61,
  "G3": 196,
  "Bb3": 233.08,
  "C4": 261.63,
  "D4": 293.66,
  "Eb4": 311.13,
  "F4": 349.23,
  "G4": 392,
  "A4": 440,
  "Bb4": 466.16,
  "C5": 523.25,
  "D5": 587.33,
  "Eb5": 622.25,
  "F5": 698.46,
  "G5": 783.99,
  "A5": 880,
  "Bb5": 932.33,
  "C6": 1046.5,
  "D6": 1174.66,
  "Eb6": 1244.51,
  "F6": 1396.91
};

export class MetaPS5AudioEngine {
      constructor(ctx, options = {}) {
        this.ctx = ctx;
        this.glassShimmer = options.glassShimmer ?? 0.65;
        this.organicWood = options.organicWood ?? 0.60;
        this.spatialDepth = options.spatialDepth ?? 0.70;
        this.masterVolume = options.masterVolume ?? 0.88;
        this.isOffline = options.isOffline ?? false;
        this._navSide = 1;

        // Input Bus
        this.inputBus = ctx.createGain();
        this.inputBus.gain.value = 1.0;

        // 1. 28Hz High-Pass Filter (sub-rumble cleanup)
        this.hpf = ctx.createBiquadFilter();
        this.hpf.type = 'highpass';
        this.hpf.frequency.value = 28;
        this.hpf.Q.value = 0.707;

        // 2. Subtle Low-Mid Warmth Bell (+1.2dB @ 210Hz, Q=0.9)
        this.warmthBell = ctx.createBiquadFilter();
        this.warmthBell.type = 'peaking';
        this.warmthBell.frequency.value = 210;
        this.warmthBell.Q.value = 0.9;
        this.warmthBell.gain.value = 1.2;

        // 3. +1.5dB High-Shelf Air Shimmer at 9.2kHz
        this.airShelf = ctx.createBiquadFilter();
        this.airShelf.type = 'highshelf';
        this.airShelf.frequency.value = 9200;
        this.airShelf.gain.value = 1.5;

        // 4. Dry / Procedural 2.1s Velvet Spatial Room Reverb (~18ms pre-delay)
        this.dryGain = ctx.createGain();
        this.wetGain = ctx.createGain();
        this.reverbSendBus = ctx.createGain();
        this.reverbSendBus.gain.value = 1.0;

        this.convolver = ctx.createConvolver();
        this.convolver.buffer = this._createVelvetRoomImpulse(2.1, 0.018);

        // 5. Master Volume + Transparent Master Limiter (-3dB, ratio 12, 2ms/120ms)
        this.masterGain = ctx.createGain();
        this.masterGain.gain.value = this.masterVolume;

        this.limiter = ctx.createDynamicsCompressor();
        this.limiter.threshold.value = -3.0;
        this.limiter.knee.value = 8.0;
        this.limiter.ratio.value = 12.0;
        this.limiter.attack.value = 0.002;
        this.limiter.release.value = 0.12;

        if (!this.isOffline) {
          this.analyser = ctx.createAnalyser();
          this.analyser.fftSize = 2048;
          this.analyser.smoothingTimeConstant = 0.82;
        }

        // Wire Master Bus
        this.inputBus.connect(this.hpf);
        this.hpf.connect(this.warmthBell);
        this.warmthBell.connect(this.airShelf);

        this.airShelf.connect(this.dryGain);
        this.dryGain.connect(this.masterGain);

        this.airShelf.connect(this.reverbSendBus);
        this.reverbSendBus.connect(this.convolver);
        this.convolver.connect(this.wetGain);
        this.wetGain.connect(this.masterGain);

        this.masterGain.connect(this.limiter);
        if (this.analyser) {
          this.limiter.connect(this.analyser);
          this.analyser.connect(ctx.destination);
        } else {
          this.limiter.connect(ctx.destination);
        }

        this.pinkNoiseBuffer = this._createPinkNoiseBuffer(3.6);
        this.updateMacros(this.glassShimmer, this.organicWood, this.spatialDepth, this.masterVolume);
      }

      updateMacros(glassShimmer, organicWood, spatialDepth, masterVolume = this.masterVolume) {
        this.glassShimmer = glassShimmer;
        this.organicWood = organicWood;
        this.spatialDepth = spatialDepth;
        this.masterVolume = masterVolume;
        const now = this.ctx.currentTime;
        this.dryGain.gain.setTargetAtTime(1.0 - spatialDepth * 0.24, now, 0.02);
        this.wetGain.gain.setTargetAtTime(spatialDepth * 0.65, now, 0.02);
        this.airShelf.gain.setTargetAtTime(0.6 + glassShimmer * 1.8, now, 0.02);
        this.masterGain.gain.setTargetAtTime(masterVolume, now, 0.02);
      }

      /** 2.1s Stereo-Decorrelated Velvet Spatial Room IR with ~18ms pre-delay & early reflections */
      _createVelvetRoomImpulse(duration = 2.1, preDelaySec = 0.018) {
        const sr = this.ctx.sampleRate;
        const len = Math.floor(sr * duration);
        const preSamples = Math.floor(sr * preDelaySec);
        const impulse = this.ctx.createBuffer(2, len, sr);
        const earlyL = [0.018, 0.029, 0.041, 0.056];
        const earlyR = [0.021, 0.033, 0.047, 0.062];

        for (let ch = 0; ch < 2; ch++) {
          const data = impulse.getChannelData(ch);
          let seed = ch === 0 ? 192837 : 837291;
          const rand = () => {
            seed = (seed * 1664525 + 1013904223) % 4294967296;
            return (seed / 4294967296) * 2 - 1;
          };
          const erSamples = (ch === 0 ? earlyL : earlyR).map(s => Math.floor(s * sr));
          let lp = 0;

          for (let i = 0; i < len; i++) {
            if (i < preSamples) {
              data[i] = 0;
              continue;
            }
            const t = (i - preSamples) / (len - preSamples);
            const fadeIn = (i - preSamples) < sr * 0.01 ? (i - preSamples) / (sr * 0.01) : 1.0;
            const decay = Math.pow(1 - t, 2.7) * Math.exp(-t * 3.1);
            const cutoff = 6400 * (1 - t) + 950 * t;
            const alpha = Math.min(1, (2 * Math.PI * cutoff) / (sr + 2 * Math.PI * cutoff));

            let sample = rand();
            erSamples.forEach((es, idx) => {
              if (i === es) sample += 0.55 / (idx + 1);
            });

            lp = lp + alpha * (sample - lp);
            data[i] = lp * decay * fadeIn * 0.72;
          }
        }
        return impulse;
      }

      /** Paul Kellet stereo pink noise buffer */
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

      /** PRIMITIVE 1: Modal Frosted-Glass / Marimba Resonator */
      playModalTone(freq, startTime, duration = 0.65, options = {}) {
        const {
          gain = 0.16, pan = 0, pitchDropCents = 38, pitchDropMs = 0.011,
          crystal = false, woodiness = 0.5, dest = this.inputBus
        } = options;
        const sh = this.glassShimmer;
        const partials = crystal
          ? [
              { ratio: 1.0,  amp: 1.0,              dec: duration },
              { ratio: 2.32, amp: 0.22 * (0.3 + sh), dec: duration * 0.48 },
              { ratio: 4.18, amp: 0.09 * sh,        dec: duration * 0.28 }
            ]
          : [
              { ratio: 1.0,   amp: 1.0,                                 dec: duration },
              { ratio: 2.002, amp: 0.22 * (0.35 + sh * 0.8),            dec: duration * 0.52 },
              { ratio: 2.756, amp: 0.11 * (0.25 + this.organicWood * woodiness), dec: duration * 0.26 },
              { ratio: 5.404, amp: 0.05 * sh,                           dec: duration * 0.18 }
            ];

        const panner = this._panner(pan);
        panner.connect(dest);

        partials.forEach(p => {
          if (p.amp < 0.003) return;
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = 'sine';
          const baseF = freq * p.ratio;
          if (baseF > 15500) return;
          const startF = baseF * Math.pow(2, pitchDropCents / 1200);
          osc.frequency.setValueAtTime(startF, startTime);
          osc.frequency.exponentialRampToValueAtTime(baseF, startTime + pitchDropMs);

          const peak = gain * p.amp;
          g.gain.setValueAtTime(0.0001, startTime);
          g.gain.linearRampToValueAtTime(peak, startTime + 0.004);
          g.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.004 + p.dec);

          osc.connect(g);
          g.connect(panner);
          osc.start(startTime);
          osc.stop(startTime + p.dec + 0.05);
        });
      }

      /** PRIMITIVE 2: Organic Mallet / Tactile Exciter */
      playMalletTap(freq = 340, startTime, options = {}) {
        const {
          gain = 0.14, noiseFreq = 2200, pan = 0, duration = 0.005, dest = this.inputBus
        } = options;
        const wScale = 0.35 + this.organicWood * 0.95;
        const panner = this._panner(pan);
        panner.connect(dest);

        const src = this.ctx.createBufferSource();
        src.buffer = this.pinkNoiseBuffer;
        const flt = this.ctx.createBiquadFilter();
        flt.type = 'bandpass';
        flt.frequency.setValueAtTime(noiseFreq, startTime);
        flt.Q.value = 2.1;
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.0001, startTime);
        ng.gain.linearRampToValueAtTime(gain * wScale, startTime + 0.0015);
        ng.gain.exponentialRampToValueAtTime(0.0001, startTime + duration + 0.008);
        src.connect(flt); flt.connect(ng); ng.connect(panner);
        src.start(startTime); src.stop(startTime + duration + 0.03);

        const osc = this.ctx.createOscillator();
        const og = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq * 1.2, startTime);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.72, startTime + 0.016);
        og.gain.setValueAtTime(0.0001, startTime);
        og.gain.linearRampToValueAtTime(gain * 0.62 * wScale, startTime + 0.002);
        og.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.022);
        osc.connect(og); og.connect(panner);
        osc.start(startTime); osc.stop(startTime + 0.04);
      }

      /** PRIMITIVE 3: Stereo-Decorrelated Spatial Air & Breath Swell */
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

      /** PRIMITIVE 4: Luminous Spatial Pad Bloom */
      playSpatialBloom(freqs, startTime, duration = 2.2, options = {}) {
        const {
          attack = 0.38, gain = 0.06, filterPeak = 2900, haloNote = null, dest = this.inputBus
        } = options;
        const decay = Math.max(0.2, duration - attack);
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(380, startTime);
        lp.frequency.exponentialRampToValueAtTime(filterPeak, startTime + attack * 1.1);
        lp.frequency.exponentialRampToValueAtTime(620, startTime + duration);
        lp.connect(dest);

        freqs.forEach((freq, i) => {
          const pan = freqs.length > 1 ? -0.65 + (i / (freqs.length - 1)) * 1.3 : 0;
          [-3.2, 3.2].forEach((det, dIdx) => {
            const osc = this.ctx.createOscillator();
            const g = this.ctx.createGain();
            osc.type = dIdx === 0 ? 'sine' : 'triangle';
            osc.frequency.setValueAtTime(freq, startTime);
            osc.detune.setValueAtTime(det, startTime);

            const vGain = gain * (dIdx === 0 ? 1.0 : 0.32);
            g.gain.setValueAtTime(0.0001, startTime);
            g.gain.linearRampToValueAtTime(vGain, startTime + attack);
            g.gain.exponentialRampToValueAtTime(0.0001, startTime + attack + decay);

            const panner = this._panner(dIdx === 0 ? pan : -pan * 0.7);
            osc.connect(g); g.connect(panner); panner.connect(lp);
            osc.start(startTime); osc.stop(startTime + duration + 0.06);
          });
        });

        if (haloNote && this.glassShimmer > 0.05) {
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(haloNote, startTime + attack * 0.35);
          g.gain.setValueAtTime(0.0001, startTime + attack * 0.35);
          g.gain.linearRampToValueAtTime(gain * 0.55 * this.glassShimmer, startTime + attack * 1.15);
          g.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
          osc.connect(g);
          g.connect(lp);
          osc.start(startTime + attack * 0.35);
          osc.stop(startTime + duration + 0.06);
        }
      }

      /** PRIMITIVE 5: Silky High-Modal Crystalline Diamond Sparkle (softly rolled off >13kHz) */
      playCrystallineSparkle(freq, startTime, duration = 0.85, pan = 0, gain = 0.06) {
        if (this.glassShimmer < 0.04) return;
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 12800;
        const panner = this._panner(pan);
        lp.connect(panner);
        panner.connect(this.inputBus);

        [1.0, 2.32].forEach((ratio, idx) => {
          const f = freq * ratio;
          if (f > 14000) return;
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f, startTime);
          const amp = gain * this.glassShimmer * (idx === 0 ? 1.0 : 0.28);
          g.gain.setValueAtTime(0.0001, startTime);
          g.gain.linearRampToValueAtTime(amp, startTime + 0.008);
          g.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * (idx === 0 ? 1.0 : 0.55));
          osc.connect(g); g.connect(lp);
          osc.start(startTime); osc.stop(startTime + duration + 0.05);
        });
      }

      trigger(soundId, timeOffset = 0.01, extraArg = undefined) {
        const t = this.ctx.currentTime + timeOffset;
        if (typeof this[soundId] === 'function') {
          return this[soundId](t, extraArg);
        }
      }

      /* ================= 25 CONSOLE UI SOUND DEFINITIONS ================= */
      system_boot(t) {
        this.playAirSwell(t, 1.45, { attackRatio: 0.24, gain: 0.085, freqStart: 250, freqPeak: 2050, freqEnd: 480, panOffset: 0.45 });
        [NOTES.Eb2, NOTES.Bb2].forEach((f, i) => {
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = 'sine'; osc.frequency.setValueAtTime(f, t);
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(i === 0 ? 0.22 : 0.11, t + 0.32);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 2.35);
          osc.connect(g); g.connect(this.inputBus);
          osc.start(t); osc.stop(t + 2.45);
        });
        const motif = [
          { f: NOTES.Eb4, d: 0.12, pan: -0.55, dec: 1.15 },
          { f: NOTES.G4,  d: 0.27, pan: -0.18, dec: 1.25 },
          { f: NOTES.Bb4, d: 0.43, pan:  0.18, dec: 1.38 },
          { f: NOTES.F5,  d: 0.60, pan:  0.55, dec: 1.75 }
        ];
        motif.forEach(n => {
          this.playMalletTap(370, t + n.d, { gain: 0.11, noiseFreq: 2600, pan: n.pan, duration: 0.0045 });
          this.playModalTone(n.f, t + n.d, n.dec, { gain: 0.15, pan: n.pan, pitchDropCents: 46, woodiness: 0.65 });
        });
        this.playSpatialBloom([NOTES.Eb3, NOTES.Bb3, NOTES.D4, NOTES.G4, NOTES.F5], t + 0.48, 1.95, {
          attack: 0.42, gain: 0.06, filterPeak: 3100, haloNote: NOTES.Bb5
        });
      }

      // 2. Rest Mode / Power Off [NEW] ~2.3s
      power_off(t) {
        this.playAirSwell(t, 1.8, { attackRatio: 0.12, gain: 0.08, freqStart: 1850, freqPeak: 1100, freqEnd: 210, panOffset: 0.35 });
        const motif = [
          { f: NOTES.F5,  d: 0.06, pan:  0.48, dec: 0.85 },
          { f: NOTES.Bb4, d: 0.24, pan:  0.18, dec: 0.95 },
          { f: NOTES.G4,  d: 0.42, pan: -0.10, dec: 1.10 },
          { f: NOTES.Eb4, d: 0.62, pan:  0.00, dec: 1.45 }
        ];
        motif.forEach(n => {
          this.playMalletTap(300, t + n.d, { gain: 0.08, noiseFreq: 1600, pan: n.pan, duration: 0.005 });
          this.playModalTone(n.f, t + n.d, n.dec, { gain: 0.13, pan: n.pan, pitchDropCents: 28, woodiness: 0.75 });
        });
        this.playSpatialBloom([NOTES.Eb3, NOTES.Bb3, NOTES.G4], t + 0.45, 1.65, {
          attack: 0.25, gain: 0.055, filterPeak: 1100
        });
      }

      // 3. Spatial Loading Pulse [NEW, Seamlessly Loopable] ~3.2s
      loading(t) {
        this.playAirSwell(t, 3.05, { attackRatio: 0.45, gain: 0.042, freqStart: 380, freqPeak: 920, freqEnd: 380, Q: 1.4, panOffset: 0.35 });
        const seq = [
          { f: NOTES.Eb4, d: 0.05, pan: -0.32, g: 0.09 },
          { f: NOTES.Bb4, d: 0.85, pan:  0.30, g: 0.08 },
          { f: NOTES.F4,  d: 1.65, pan: -0.24, g: 0.085 },
          { f: NOTES.G4,  d: 2.45, pan:  0.26, g: 0.085 }
        ];
        seq.forEach(n => {
          this.playMalletTap(310, t + n.d, { gain: 0.045, noiseFreq: 1800, pan: n.pan, duration: 0.004 });
          this.playModalTone(n.f, t + n.d, 1.05, { gain: n.g, pan: n.pan, pitchDropCents: 24, woodiness: 0.7 });
        });
      }

      // 4. Control Center Open ~0.55s
      control_open(t) {
        this.playAirSwell(t, 0.48, { attackRatio: 0.28, gain: 0.09, freqStart: 360, freqPeak: 2300, freqEnd: 820, panOffset: 0.38 });
        this.playMalletTap(360, t, { gain: 0.11, noiseFreq: 2500, pan: -0.15 });
        this.playModalTone(NOTES.Eb4, t + 0.01, 0.38, { gain: 0.13, pan: -0.25, pitchDropCents: 40 });
        this.playModalTone(NOTES.Bb4, t + 0.075, 0.44, { gain: 0.14, pan: 0.25, pitchDropCents: 38 });
      }

      // 5. Control Center Close ~0.45s
      control_close(t) {
        this.playAirSwell(t, 0.38, { attackRatio: 0.12, gain: 0.08, freqStart: 1900, freqPeak: 1100, freqEnd: 260, panOffset: 0.24 });
        this.playModalTone(NOTES.Bb4, t + 0.01, 0.24, { gain: 0.11, pan: 0.18, pitchDropCents: 28, woodiness: 0.75 });
        this.playModalTone(NOTES.Eb4, t + 0.07, 0.32, { gain: 0.12, pan: -0.12, pitchDropCents: 26, woodiness: 0.85 });
      }

      // 6. Game Launch ~2.2s
      game_launch(t) {
        const sub = this.ctx.createOscillator();
        const sg = this.ctx.createGain();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(NOTES.Eb2 * 1.18, t);
        sub.frequency.exponentialRampToValueAtTime(NOTES.Eb2, t + 0.42);
        sg.gain.setValueAtTime(0.0001, t);
        sg.gain.linearRampToValueAtTime(0.28, t + 0.24);
        sg.gain.exponentialRampToValueAtTime(0.0001, t + 1.95);
        sub.connect(sg); sg.connect(this.inputBus);
        sub.start(t); sub.stop(t + 2.05);

        this.playAirSwell(t, 1.85, { attackRatio: 0.24, gain: 0.115, freqStart: 240, freqPeak: 2850, freqEnd: 580, panOffset: 0.52 });
        this.playSpatialBloom([NOTES.Eb3, NOTES.Bb3, NOTES.G4, NOTES.D5, NOTES.F5], t + 0.10, 1.9, {
          attack: 0.36, gain: 0.068, filterPeak: 3400, haloNote: NOTES.Bb5
        });
        this.playModalTone(NOTES.F5, t + 0.36, 1.35, { gain: 0.13, pan: 0.22, crystal: true });
      }

      // 7. Controller Connected [NEW] ~0.70s
      controller_connect(t) {
        this.playMalletTap(420, t, { gain: 0.18, noiseFreq: 3400, pan: -0.05, duration: 0.003 });
        this.playMalletTap(360, t + 0.032, { gain: 0.16, noiseFreq: 2800, pan: 0.05, duration: 0.0035 });
        this.playModalTone(NOTES.Eb4, t + 0.045, 0.36, { gain: 0.14, pan: -0.04, pitchDropCents: 44, woodiness: 0.8 });
        this.playModalTone(NOTES.Bb4, t + 0.11, 0.50, { gain: 0.16, pan: 0.04, pitchDropCents: 38, woodiness: 0.7 });
      }

      // 8. Error / Blocked ~0.45s
      error(t) {
        [{ d: 0.0, f: NOTES.F3, g: 0.25 }, { d: 0.09, f: NOTES.Eb3, g: 0.22 }].forEach(k => {
          const osc = this.ctx.createOscillator();
          const lp = this.ctx.createBiquadFilter();
          const g = this.ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(k.f * 1.08, t + k.d);
          osc.frequency.exponentialRampToValueAtTime(k.f * 0.85, t + k.d + 0.075);
          lp.type = 'lowpass'; lp.frequency.value = 390;
          g.gain.setValueAtTime(0.0001, t + k.d);
          g.gain.linearRampToValueAtTime(k.g, t + k.d + 0.005);
          g.gain.exponentialRampToValueAtTime(0.0001, t + k.d + 0.11);
          osc.connect(lp); lp.connect(g); g.connect(this.inputBus);
          osc.start(t + k.d); osc.stop(t + k.d + 0.14);
          this.playMalletTap(230, t + k.d, { gain: 0.13, noiseFreq: 620, pan: 0, duration: 0.006 });
        });
      }

      // 9. Navigation Tick ~0.14s
      nav_tick(t) {
        const jitter = this.isOffline ? 1.0 : (0.985 + Math.random() * 0.03);
        const pan = this.isOffline ? 0.08 : (this._navSide *= -1) * 0.14;
        this.playMalletTap(390 * jitter, t, { gain: 0.13, noiseFreq: 2700 * jitter, pan, duration: 0.003 });
        this.playModalTone(NOTES.Eb4 * jitter, t, 0.07, { gain: 0.075, pan, pitchDropCents: 34, woodiness: 0.85 });
      }

      // 10. Tile Focus / Hover ~0.24s
      tile_focus(t) {
        this.playAirSwell(t, 0.16, { attackRatio: 0.3, gain: 0.045, freqStart: 900, freqPeak: 2400, freqEnd: 1100, panOffset: 0.22 });
        this.playModalTone(NOTES.Bb4, t + 0.005, 0.18, { gain: 0.065, pan: 0.06, pitchDropCents: 22, crystal: true });
      }

      // 11. Confirm / Select ~0.42s
      confirm(t) {
        this.playMalletTap(390, t, { gain: 0.14, noiseFreq: 2700, pan: -0.05 });
        this.playModalTone(NOTES.G4, t, 0.22, { gain: 0.14, pan: -0.06, pitchDropCents: 50 });
        this.playModalTone(NOTES.Bb4, t + 0.045, 0.34, { gain: 0.16, pan: 0.18, pitchDropCents: 44, crystal: true });
      }

      // 12. Cancel / Back ~0.36s
      cancel(t) {
        this.playMalletTap(280, t, { gain: 0.11, noiseFreq: 1400, pan: 0.06 });
        this.playModalTone(NOTES.G4, t, 0.15, { gain: 0.11, pan: 0.12, pitchDropCents: 28, woodiness: 0.8 });
        this.playModalTone(NOTES.Eb4, t + 0.055, 0.26, { gain: 0.12, pan: -0.08, pitchDropCents: 24, woodiness: 0.85 });
      }

      // 13. Message Sent [NEW] ~0.42s
      msg_sent(t) {
        this.playMalletTap(410, t, { gain: 0.12, noiseFreq: 3000, pan: -0.1, duration: 0.003 });
        this.playAirSwell(t, 0.22, { attackRatio: 0.35, gain: 0.075, freqStart: 700, freqPeak: 3200, freqEnd: 1600, panOffset: 0.32 });
        this.playModalTone(NOTES.G4, t + 0.008, 0.18, { gain: 0.12, pan: -0.05, pitchDropCents: 52 });
        this.playModalTone(NOTES.Bb4, t + 0.052, 0.24, { gain: 0.13, pan: 0.22, pitchDropCents: 45, crystal: true });
        this.playCrystallineSparkle(NOTES.D5, t + 0.095, 0.28, 0.42, 0.055);
      }

      // 14. Message Received [NEW] ~0.72s
      msg_received(t) {
        this.playMalletTap(290, t, { gain: 0.11, noiseFreq: 1650, pan: -0.35, duration: 0.005 });
        this.playModalTone(NOTES.Bb4, t, 0.34, { gain: 0.14, pan: -0.35, pitchDropCents: 60, pitchDropMs: 0.014, woodiness: 0.7 });
        this.playMalletTap(320, t + 0.105, { gain: 0.10, noiseFreq: 1950, pan: 0.02, duration: 0.0045 });
        this.playModalTone(NOTES.F5, t + 0.105, 0.54, { gain: 0.15, pan: 0.02, pitchDropCents: 55, pitchDropMs: 0.013, woodiness: 0.6 });
      }

      // 15. Party Invite [NEW] ~1.65s
      party_invite(t) {
        // Pulse 1: G4 + D5 warm hospitality knock
        this.playMalletTap(340, t, { gain: 0.12, noiseFreq: 2100, pan: -0.32 });
        this.playModalTone(NOTES.G4, t, 0.65, { gain: 0.13, pan: -0.35, woodiness: 0.75 });
        this.playModalTone(NOTES.D5, t + 0.015, 0.68, { gain: 0.11, pan: -0.15, crystal: true });
        // Pulse 2: Bb4 + F5 luminous spatial bloom swinging right
        this.playMalletTap(370, t + 0.24, { gain: 0.11, noiseFreq: 2500, pan: 0.28 });
        this.playModalTone(NOTES.Bb4, t + 0.24, 1.15, { gain: 0.14, pan: 0.18, woodiness: 0.65 });
        this.playModalTone(NOTES.F5, t + 0.26, 1.25, { gain: 0.13, pan: 0.42, crystal: true });
        this.playSpatialBloom([NOTES.Eb3, NOTES.Bb3, NOTES.G4, NOTES.F5], t + 0.28, 1.25, {
          attack: 0.28, gain: 0.048, filterPeak: 2500, haloNote: NOTES.Bb5
        });
      }

      // 16. Party Member Joined [NEW] ~0.85s
      party_join(t) {
        const notes = [
          { f: NOTES.Eb4, d: 0.00, pan: -0.25 },
          { f: NOTES.Bb4, d: 0.075, pan: 0.02 },
          { f: NOTES.G5,  d: 0.155, pan: 0.30 }
        ];
        notes.forEach(n => {
          this.playMalletTap(380, t + n.d, { gain: 0.11, noiseFreq: 2600, pan: n.pan, duration: 0.004 });
          this.playModalTone(n.f, t + n.d, 0.58, { gain: 0.13, pan: n.pan, pitchDropCents: 48, crystal: n.f === NOTES.G5 });
        });
      }

      // 17. Friend Online [NEW] ~0.75s
      friend_online(t) {
        this.playMalletTap(320, t, { gain: 0.10, noiseFreq: 1900, pan: -0.14, duration: 0.0045 });
        this.playModalTone(NOTES.F4, t, 0.58, { gain: 0.13, pan: -0.14, pitchDropCents: 34, woodiness: 0.75 });
        this.playModalTone(NOTES.C5, t + 0.09, 0.60, { gain: 0.11, pan: 0.16, pitchDropCents: 28, crystal: true });
      }

      // 18. System Notification ~0.95s
      notification(t) {
        this.playAirSwell(t, 0.55, { attackRatio: 0.25, gain: 0.055, freqStart: 700, freqPeak: 2200, freqEnd: 900, panOffset: 0.28 });
        this.playModalTone(NOTES.F4, t, 0.48, { gain: 0.12, pan: -0.24, pitchDropCents: 44 });
        this.playModalTone(NOTES.C5, t + 0.085, 0.62, { gain: 0.13, pan: 0.05, pitchDropCents: 40, crystal: true });
        this.playModalTone(NOTES.G5, t + 0.175, 0.70, { gain: 0.11, pan: 0.28, pitchDropCents: 35, crystal: true });
      }

      // 19. Diamond Achievement (Ultra-Rare) [NEW] ~4.6s
      diamond_achievement(t) {
        // 0.00s–0.45s: Tactile sub-swell + sweeping stereo crystalline inhale
        const sub = this.ctx.createOscillator();
        const sg = this.ctx.createGain();
        sub.type = 'sine'; sub.frequency.setValueAtTime(NOTES.Eb2, t);
        sg.gain.setValueAtTime(0.0001, t);
        sg.gain.linearRampToValueAtTime(0.24, t + 0.42);
        sg.gain.exponentialRampToValueAtTime(0.0001, t + 3.9);
        sub.connect(sg); sg.connect(this.inputBus);
        sub.start(t); sub.stop(t + 4.0);

        this.playAirSwell(t, 1.55, { attackRatio: 0.30, gain: 0.10, freqStart: 320, freqPeak: 3400, freqEnd: 800, panOffset: 0.58 });

        // 0.12s–1.45s: Wide prismatic cascading Lydian arpeggio (Eb4 -> G4 -> Bb4 -> D5 -> F5 -> A5 -> Bb5)
        const arp = [NOTES.Eb4, NOTES.G4, NOTES.Bb4, NOTES.D5, NOTES.F5, NOTES.A5, NOTES.Bb5];
        arp.forEach((f, idx) => {
          const d = 0.12 + idx * 0.135;
          const pan = -0.62 + (idx / (arp.length - 1)) * 1.24;
          this.playMalletTap(360 + idx * 25, t + d, { gain: 0.095, noiseFreq: 2600 + idx * 260, pan, duration: 0.004 });
          this.playModalTone(f, t + d, 1.75 + idx * 0.16, {
            gain: 0.13 - idx * 0.006, pan, pitchDropCents: 44, crystal: idx >= 3, woodiness: 0.55
          });
        });

        // 0.55s–3.80s: Majestic Ebmaj9(#11) spatial chord bloom
        this.playSpatialBloom([NOTES.Eb3, NOTES.Bb3, NOTES.G4, NOTES.D5, NOTES.F5, NOTES.A5], t + 0.55, 3.35, {
          attack: 0.65, gain: 0.062, filterPeak: 3800, haloNote: NOTES.Bb5
        });

        // 1.05s–2.90s: Refracted diamond stardust micro-sparkles panning organically L/R
        const stardust = [
          { f: NOTES.C6,  d: 1.08, pan: -0.55 },
          { f: NOTES.F6,  d: 1.28, pan:  0.48 },
          { f: NOTES.D6,  d: 1.52, pan: -0.35 },
          { f: NOTES.Eb6, d: 1.78, pan:  0.58 },
          { f: NOTES.Bb5, d: 2.05, pan: -0.42 },
          { f: NOTES.F6,  d: 2.38, pan:  0.28 },
          { f: NOTES.D6,  d: 2.72, pan: -0.18 }
        ];
        stardust.forEach(s => {
          this.playCrystallineSparkle(s.f, t + s.d, 1.15, s.pan, 0.055);
        });
      }

      // 20. Platinum Trophy ~2.8s
      platinum_trophy(t) {
        const seq = [
          { f: NOTES.Eb4, d: 0.02, pan: -0.42 },
          { f: NOTES.Bb4, d: 0.13, pan: -0.12 },
          { f: NOTES.F5,  d: 0.25, pan:  0.18 },
          { f: NOTES.G5,  d: 0.38, pan:  0.45 }
        ];
        seq.forEach(n => {
          this.playMalletTap(370, t + n.d, { gain: 0.10, noiseFreq: 2800, pan: n.pan, duration: 0.004 });
          this.playModalTone(n.f, t + n.d, 1.65, { gain: 0.13, pan: n.pan, pitchDropCents: 42, crystal: true });
        });
        this.playSpatialBloom([NOTES.Eb3, NOTES.Bb3, NOTES.D4, NOTES.G4, NOTES.F5], t + 0.25, 2.35, {
          attack: 0.42, gain: 0.06, filterPeak: 3300, haloNote: NOTES.Bb5
        });
      }

      // 21. Screenshot Capture ~0.38s
      screenshot(t) {
        this.playMalletTap(470, t, { gain: 0.22, noiseFreq: 4200, pan: -0.05, duration: 0.0028 });
        this.playMalletTap(320, t + 0.022, { gain: 0.17, noiseFreq: 2300, pan: 0.05, duration: 0.0032 });
        this.playCrystallineSparkle(NOTES.Bb5, t + 0.045, 0.28, 0.14, 0.065);
      }

      // 22. Speed Test Scanning Loop [NEW, 2.40s Exact 8-Step Loop @ 100 BPM]
      net_test_pulse(t) {
        // Gentle breathing warm low-mid sine/triangle bed wrapping smoothly at 2.40s
        [NOTES.Eb3, NOTES.Bb3].forEach((f, idx) => {
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = idx === 0 ? 'sine' : 'triangle';
          osc.frequency.setValueAtTime(f, t);
          const peak = idx === 0 ? 0.065 : 0.022;
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(peak, t + 0.55);
          g.gain.linearRampToValueAtTime(peak * 0.75, t + 1.20);
          g.gain.linearRampToValueAtTime(peak, t + 1.80);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 2.36);
          osc.connect(g); g.connect(this.inputBus);
          osc.start(t); osc.stop(t + 2.39);
        });

        // 8-step syncopated stereo ping-pong rhythm (step = 0.30s)
        const steps = [
          { f: NOTES.Eb5, pan: -0.42, accent: true,  air: false },
          { f: NOTES.Bb4, pan:  0.42, accent: false, air: true  },
          { f: NOTES.F5,  pan:  0.00, accent: false, air: false },
          { f: NOTES.G5,  pan: -0.35, accent: false, air: true  },
          { f: NOTES.Eb5, pan:  0.45, accent: true,  air: false },
          { f: NOTES.C5,  pan: -0.38, accent: false, air: true  },
          { f: NOTES.G5,  pan:  0.22, accent: false, air: false },
          { f: NOTES.F5,  pan: -0.22, accent: false, air: true  }
        ];

        steps.forEach((s, i) => {
          const st = t + i * 0.30;
          if (s.accent) {
            this.playMalletTap(380, st, { gain: 0.13, noiseFreq: 2600, pan: s.pan, duration: 0.004 });
          } else {
            this.playMalletTap(340, st, { gain: 0.065, noiseFreq: 2200, pan: s.pan, duration: 0.003 });
          }
          this.playModalTone(s.f, st, s.accent ? 0.34 : 0.24, {
            gain: s.accent ? 0.125 : 0.095,
            pan: s.pan,
            pitchDropCents: 44,
            woodiness: 0.72,
            crystal: s.air
          });
          if (s.air) {
            this.playCrystallineSparkle(s.f * 2, st + 0.015, 0.22, s.pan, 0.028);
          }
        });
      }

      // 23. Network Check Verified [NEW, 0.85s]
      net_test_step(t, stepBoost = 0) {
        const pitchMult = Math.pow(2, stepBoost / 12);
        const energy = 1 + Math.min(stepBoost, 2) * 0.05;
        this.playMalletTap(390 * pitchMult, t, { gain: 0.12 * energy, noiseFreq: 2700, pan: -0.18, duration: 0.0038 });
        this.playModalTone(NOTES.Bb4 * pitchMult, t, 0.38, { gain: 0.13 * energy, pan: -0.18, pitchDropCents: 46, woodiness: 0.65 });
        this.playMalletTap(420 * pitchMult, t + 0.085, { gain: 0.10 * energy, noiseFreq: 3100, pan: 0.22, duration: 0.0035 });
        this.playModalTone(NOTES.F5 * pitchMult, t + 0.085, 0.56, { gain: 0.145 * energy, pan: 0.22, pitchDropCents: 42, crystal: true });
        this.playCrystallineSparkle(NOTES.Bb5 * pitchMult, t + 0.14, 0.48, 0.26, 0.052 * energy);
      }

      // 24. Speed Test Complete [NEW, 2.85s]
      net_test_complete(t) {
        this.playAirSwell(t, 1.35, { attackRatio: 0.28, gain: 0.085, freqStart: 420, freqPeak: 2900, freqEnd: 780, panOffset: 0.45 });
        const cascade = [
          { f: NOTES.Eb5, d: 0.00, pan: -0.35, vel: 0.12 },
          { f: NOTES.G5,  d: 0.08, pan: -0.18, vel: 0.13 },
          { f: NOTES.Bb5, d: 0.16, pan:  0.00, vel: 0.14 },
          { f: NOTES.D6,  d: 0.25, pan:  0.18, vel: 0.13 },
          { f: NOTES.Eb6, d: 0.34, pan:  0.35, vel: 0.15 }
        ];
        cascade.forEach((n, idx) => {
          this.playMalletTap(390 + idx * 30, t + n.d, { gain: 0.10, noiseFreq: 2800 + idx * 250, pan: n.pan, duration: 0.0035 });
          this.playModalTone(n.f, t + n.d, idx === 4 ? 1.65 : 0.72, {
            gain: n.vel, pan: n.pan, pitchDropCents: 48, crystal: idx >= 2, woodiness: 0.6
          });
        });

        // Radiant open Ebmaj9 spatial bloom
        this.playSpatialBloom([NOTES.Eb4, NOTES.Bb4, NOTES.F5, NOTES.G5], t + 0.32, 2.35, {
          attack: 0.34, gain: 0.064, filterPeak: 3500, haloNote: NOTES.Bb5
        });
        this.playCrystallineSparkle(NOTES.F6, t + 0.42, 1.45, 0.32, 0.055);
        this.playCrystallineSparkle(NOTES.D6, t + 0.62, 1.25, -0.28, 0.042);
      }

      // 25. Connection Test Failed [NEW, 1.55s]
      net_test_fail(t) {
        // Warm, damped woody marimba double-drop (G4 -> Eb4)
        this.playMalletTap(290, t, { gain: 0.14, noiseFreq: 1350, pan: -0.14, duration: 0.005 });
        this.playModalTone(NOTES.G4, t, 0.38, { gain: 0.135, pan: -0.14, pitchDropCents: 26, woodiness: 0.9 });

        this.playMalletTap(260, t + 0.16, { gain: 0.13, noiseFreq: 1150, pan: 0.12, duration: 0.0055 });
        this.playModalTone(NOTES.Eb4, t + 0.16, 0.48, { gain: 0.13, pan: 0.12, pitchDropCents: 24, woodiness: 0.92 });

        // Soft, rounded muted glass settle on D4 / C4 with gentle low-pass rolloff
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(1150, t + 0.34);
        lp.frequency.exponentialRampToValueAtTime(480, t + 1.45);
        lp.connect(this.inputBus);

        this.playModalTone(NOTES.D4, t + 0.34, 0.95, { gain: 0.105, pan: -0.06, pitchDropCents: 18, woodiness: 0.85, dest: lp });
        this.playModalTone(NOTES.C4, t + 0.36, 1.05, { gain: 0.11, pan: 0.06, pitchDropCents: 18, woodiness: 0.85, dest: lp });
      }

      /* ---- Announcements (from Ludo's admins). Same marimba / glass / air kit as the rest; hand-placed
         timings and velocities so they don't sound sequenced. ---- */

      // 26. Announcement: Info / Heads-up ~1.0s. Two woody knocks a sixth apart (F4 then D5, the second a touch
      // late and softer, like a knuckle on a desk), then a muted Bb4 under a lowpass: "worth a look", not alarm.
      announce_info(t) {
        this.playMalletTap(335, t, { gain: 0.12, noiseFreq: 1900, pan: -0.16, duration: 0.0045 });
        this.playModalTone(NOTES.F4, t, 0.42, { gain: 0.125, pan: -0.16, pitchDropCents: 36, woodiness: 0.9 });
        this.playMalletTap(352, t + 0.118, { gain: 0.095, noiseFreq: 2150, pan: 0.14, duration: 0.004 });
        this.playModalTone(NOTES.D5, t + 0.118, 0.5, { gain: 0.105, pan: 0.14, pitchDropCents: 30, woodiness: 0.8 });
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(1600, t + 0.25);
        lp.frequency.exponentialRampToValueAtTime(700, t + 1.0);
        lp.connect(this.inputBus);
        this.playModalTone(NOTES.Bb4, t + 0.262, 0.68, { gain: 0.1, pan: 0.02, pitchDropCents: 20, woodiness: 0.85, dest: lp });
        this.playAirSwell(t + 0.04, 0.5, { attackRatio: 0.3, gain: 0.032, freqStart: 600, freqPeak: 1500, freqEnd: 700, panOffset: 0.22 });
      }

      // 27. Announcement: General ~1.9s. A warm "gather round" figure: low Bb3 knock, then Eb4-G4-C5 rolled
      // like a hand on a marimba (uneven gaps), landing on an open Eb6/9 bloom with a single glass ping on top.
      announce_general(t) {
        this.playMalletTap(270, t, { gain: 0.11, noiseFreq: 1500, pan: -0.3, duration: 0.005 });
        this.playModalTone(NOTES.Bb3, t, 0.62, { gain: 0.13, pan: -0.3, pitchDropCents: 40, woodiness: 0.85 });
        const roll = [
          { f: NOTES.Eb4, d: 0.142, pan: -0.12, g: 0.12 },
          { f: NOTES.G4,  d: 0.205, pan:  0.08, g: 0.115 },
          { f: NOTES.C5,  d: 0.281, pan:  0.26, g: 0.135 }
        ];
        roll.forEach((n, i) => {
          this.playMalletTap(345 + i * 22, t + n.d, { gain: 0.085, noiseFreq: 2300 + i * 200, pan: n.pan, duration: 0.004 });
          this.playModalTone(n.f, t + n.d, 0.7 + i * 0.22, { gain: n.g, pan: n.pan, pitchDropCents: 44, woodiness: 0.7, crystal: i === 2 });
        });
        this.playSpatialBloom([NOTES.Eb3, NOTES.Bb3, NOTES.G4, NOTES.C5, NOTES.F5], t + 0.3, 1.55, {
          attack: 0.3, gain: 0.046, filterPeak: 2600, haloNote: NOTES.Bb5
        });
        this.playCrystallineSparkle(NOTES.G5, t + 0.44, 0.7, 0.34, 0.045);
      }

      // 28. Announcement: Status ~2.1s. Weight first: a felt sub thump and a damped low knock. Then the
      // Lydian A against Eb (the tritone) struck twice, the second harder and later, with a dark mallet under
      // it. It doesn't resolve home: it settles on a muted D4 / Bb3 so it reads "stop and read this".
      announce_status(t) {
        const sub = this.ctx.createOscillator();
        const sg = this.ctx.createGain();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(NOTES.Bb2 * 1.12, t);
        sub.frequency.exponentialRampToValueAtTime(NOTES.Bb2 * 0.94, t + 0.2);
        sg.gain.setValueAtTime(0.0001, t);
        sg.gain.linearRampToValueAtTime(0.26, t + 0.012);
        sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
        sub.connect(sg); sg.connect(this.inputBus);
        sub.start(t); sub.stop(t + 0.55);
        this.playMalletTap(210, t, { gain: 0.15, noiseFreq: 700, pan: 0, duration: 0.007 });

        const hits = [
          { d: 0.105, g: 0.115, pan: -0.2, tap: 0.1 },
          { d: 0.318, g: 0.145, pan: 0.18, tap: 0.13 }
        ];
        hits.forEach((h) => {
          this.playMalletTap(300, t + h.d, { gain: h.tap, noiseFreq: 1500, pan: h.pan * 0.5, duration: 0.005 });
          this.playModalTone(NOTES.Eb4, t + h.d, 0.5, { gain: h.g, pan: h.pan, pitchDropCents: 32, woodiness: 0.9 });
          this.playModalTone(NOTES.A4, t + h.d + 0.012, 0.56, { gain: h.g * 0.9, pan: -h.pan, pitchDropCents: 30, woodiness: 0.75 });
        });

        this.playAirSwell(t + 0.3, 1.1, { attackRatio: 0.18, gain: 0.06, freqStart: 1400, freqPeak: 1900, freqEnd: 380, Q: 1.3, panOffset: 0.4 });
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(1300, t + 0.6);
        lp.frequency.exponentialRampToValueAtTime(420, t + 2.0);
        lp.connect(this.inputBus);
        this.playModalTone(NOTES.D4, t + 0.6, 1.25, { gain: 0.12, pan: -0.08, pitchDropCents: 16, woodiness: 0.85, dest: lp });
        this.playModalTone(NOTES.Bb3, t + 0.615, 1.35, { gain: 0.11, pan: 0.08, pitchDropCents: 16, woodiness: 0.9, dest: lp });
      }

      // 29. Announcement: Critical ~2.6s. An alert, not a buzzer: three calls of a glass two-note figure
      // (A5 down to Eb5, the tritone) that come faster and louder each time, each over a soft sub pulse, so
      // it reads as "something's happening" by rhythm and repetition rather than by grit. Everything is
      // sine / modal glass under a 4.2 kHz lowpass. Ends on an Eb4 + A4 hold that pulses (7 Hz) and never
      // resolves, so the urgency hangs until the player reads the notice.
      announce_critical(t) {
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass'; lp.frequency.value = 4200; lp.Q.value = 0.5;
        lp.connect(this.inputBus);
        const calls = [{ d: 0.0, g: 0.11, gap: 0.12 }, { d: 0.46, g: 0.13, gap: 0.105 }, { d: 0.84, g: 0.155, gap: 0.09 }];
        calls.forEach((c, i) => {
          const pan = i === 1 ? 0.22 : -0.18;
          // soft sub pulse under each call
          const sub = this.ctx.createOscillator(), sg = this.ctx.createGain();
          sub.type = 'sine'; sub.frequency.setValueAtTime(NOTES.Eb2 * 1.06, t + c.d); sub.frequency.exponentialRampToValueAtTime(NOTES.Eb2, t + c.d + 0.15);
          sg.gain.setValueAtTime(0.0001, t + c.d); sg.gain.linearRampToValueAtTime(0.16 + i * 0.04, t + c.d + 0.02); sg.gain.exponentialRampToValueAtTime(0.0001, t + c.d + 0.36);
          sub.connect(sg); sg.connect(this.inputBus); sub.start(t + c.d); sub.stop(t + c.d + 0.4);
          this.playMalletTap(400, t + c.d, { gain: 0.09 + i * 0.02, noiseFreq: 3000, pan, duration: 0.0035, dest: lp });
          this.playModalTone(NOTES.A5, t + c.d, 0.26, { gain: c.g, pan, pitchDropCents: 30, crystal: true, dest: lp });
          this.playMalletTap(360, t + c.d + c.gap, { gain: 0.08 + i * 0.02, noiseFreq: 2600, pan: -pan, duration: 0.0035, dest: lp });
          this.playModalTone(NOTES.Eb5, t + c.d + c.gap, 0.34, { gain: c.g * 0.95, pan: -pan, pitchDropCents: 30, crystal: true, dest: lp });
        });
        // the hold: Eb4 + A4, pulsing like a slow alarm light
        const h = t + 1.12, trem = this.ctx.createGain(), lfo = this.ctx.createOscillator(), depth = this.ctx.createGain();
        trem.gain.value = 0.75; lfo.type = 'sine'; lfo.frequency.value = 7; depth.gain.value = 0.25;
        lfo.connect(depth); depth.connect(trem.gain); trem.connect(lp);
        lfo.start(h); lfo.stop(h + 1.6);
        [[NOTES.Eb4, -0.25, 0.1], [NOTES.A4, 0.25, 0.085], [NOTES.Eb5, 0, 0.035]].forEach(([f, pan, g]) => {
          const o = this.ctx.createOscillator(), og = this.ctx.createGain(), pn = this._panner(pan);
          o.type = 'sine'; o.frequency.value = f;
          og.gain.setValueAtTime(0.0001, h); og.gain.linearRampToValueAtTime(g, h + 0.05); og.gain.setTargetAtTime(g * 0.7, h + 0.3, 0.3); og.gain.exponentialRampToValueAtTime(0.0001, h + 1.5);
          o.connect(og); og.connect(pn); pn.connect(trem); o.start(h); o.stop(h + 1.55);
        });
        this.playModalTone(NOTES.Eb4, h, 0.9, { gain: 0.12, pan: -0.2, pitchDropCents: 24, woodiness: 0.8, dest: lp });
        this.playModalTone(NOTES.A4, h + 0.012, 0.95, { gain: 0.11, pan: 0.2, pitchDropCents: 24, woodiness: 0.7, dest: lp });
        this.playAirSwell(t + 0.8, 1.6, { attackRatio: 0.2, gain: 0.045, freqStart: 900, freqPeak: 2600, freqEnd: 600, panOffset: 0.45 });
      }
    }

// Quick-start helper with your tuned studio macros baked in:
let _engine = null;
let _netLoopTimer = null;

export function playMetaPS5Sound(soundId, extraArg) {
  if (!_engine) {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    _engine = new MetaPS5AudioEngine(ctx, {
      glassShimmer: 0.65,
      organicWood: 0.60,
      spatialDepth: 1.00,
      masterVolume: 1.00
    });
  }
  if (_engine.ctx.state === 'suspended') _engine.ctx.resume();
  _engine.trigger(soundId, 0.005, extraArg);
}

export function startNetworkTestLoop() {
  stopNetworkTestLoop();
  playMetaPS5Sound('net_test_pulse');
  _netLoopTimer = setInterval(() => playMetaPS5Sound('net_test_pulse'), 2400);
}

export function stopNetworkTestLoop() {
  if (_netLoopTimer) {
    clearInterval(_netLoopTimer);
    _netLoopTimer = null;
  }
}
