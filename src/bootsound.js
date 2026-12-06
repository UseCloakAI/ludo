// Ludo's start-up sound, scored to the boot intro (src/boot.js). Live WebAudio, no files.
// Seconds from start:  0–0.85 charge: sweeping wide air riser, V-chord (A/E/A) opening up, A1 sub swell,
//                             and a delicate ascending crystalline overtone pulling into the singularity.
//                      0.85   the drop: everything cuts cleanly to silence for DROP seconds.
//                      0.98   ignite: warm saturated 808 sub drop (165 Hz -> D2 -> D1), velvety analog bass,
//                             crisp transient click, bright crack, and deep room boom.
//                      1.02+  signature & bloom: a 3-note glassy console motif (A4 -> E5 -> F#5) gliding
//                             across the stereo field over a lush open Dmaj9 pad and high octave air shimmer.
// Plays through the UI engine's input bus, so it gets its room reverb, limiter and Ludo's volume.
export const HIT = 0.98, DROP = 0.13;   // vacuum gap before ignition
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);

let noiseBuf = null;
function noise(ctx) {
  if (noiseBuf) return noiseBuf;
  const n = ctx.sampleRate * 2, b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {   // pinkish (Kellet), a channel each so it's wide
    const d = b.getChannelData(c); let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
    }
  }
  return (noiseBuf = b);
}

export function bootSound(ctx, dest, { lite = false } = {}) {
  const t0 = ctx.currentTime + 0.03, T = t0 + HIT, D = T - DROP, END = T + 5.2;
  const bus = ctx.createGain(); bus.gain.value = 0.88; bus.connect(dest);
  const g = (v = 0) => { const n = ctx.createGain(); n.gain.value = v; return n; };
  const osc = (type, f, at, stop) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.start(at); o.stop(stop); return o; };
  const pan = (p) => { const n = ctx.createStereoPanner(); n.pan.value = p; return n; };
  const filt = (type, f, q = 0.707) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; };
  const src = (at, dur, off = 0) => { const s = ctx.createBufferSource(); s.buffer = noise(ctx); s.loop = true; s.start(at, off); s.stop(at + dur); return s; };

  /* ---- charge (0 -> D) ---- */
  // sweeping air riser panning across the stereo field, cutting cleanly at the drop
  {
    const bp = filt('bandpass', 260, 2.4), a = g(), p = pan(-0.55);
    bp.frequency.setValueAtTime(260, t0); bp.frequency.exponentialRampToValueAtTime(6800, D);
    a.gain.setValueAtTime(0.005, t0); a.gain.exponentialRampToValueAtTime(0.16, D - 0.014); a.gain.linearRampToValueAtTime(0, D);
    p.pan.linearRampToValueAtTime(0.55, D);
    src(t0, HIT + 0.05).connect(bp); bp.connect(a); a.connect(p); p.connect(bus);
  }
  // V chord (A, E, A) on detuned saws, opening up and bending smoothly into pitch
  {
    const lp = filt('lowpass', 200, 1.4), a = g();
    lp.frequency.setValueAtTime(200, t0); lp.frequency.exponentialRampToValueAtTime(2800, D);
    a.gain.setValueAtTime(0.004, t0); a.gain.exponentialRampToValueAtTime(0.062, D - 0.014); a.gain.linearRampToValueAtTime(0, D);
    [45, 52, 57].forEach((m, i) => [-7, 6].forEach((c, j) => {
      const o = osc('sawtooth', hz(m), t0, T + 0.05), p = pan((i - 1) * 0.35 + (j ? 0.15 : -0.15));
      o.detune.setValueAtTime(c - 32, t0); o.detune.linearRampToValueAtTime(c, D);
      o.connect(p); p.connect(lp);
    }));
    lp.connect(a); a.connect(bus);
  }
  // crystalline harmonic pull: delicate stereo sine overtones gliding upward into the singularity
  if (!lite) {
    [[76, 81, -0.32], [81, 88, 0.32]].forEach(([m0, m1, pv]) => {
      const o = osc('sine', hz(m0), t0 + 0.08, D + 0.02), a = g(), p = pan(pv);
      o.frequency.exponentialRampToValueAtTime(hz(m1), D);
      a.gain.setValueAtTime(0.0001, t0 + 0.08);
      a.gain.exponentialRampToValueAtTime(0.016, D - 0.015);
      a.gain.linearRampToValueAtTime(0, D);
      o.connect(a); a.connect(p); p.connect(bus);
    });
  }
  // sub swell on A1
  {
    const a = g(); a.gain.setValueAtTime(0.0001, t0); a.gain.exponentialRampToValueAtTime(0.15, D - 0.014); a.gain.linearRampToValueAtTime(0, D);
    osc('sine', hz(33), t0, T + 0.05).connect(a); a.connect(bus);
  }

  /* ---- ignite (T) ---- */
  {
    // 808 sub drop: punches in at 165 Hz and glides down to D2 -> D1, warm tanh saturation so laptop speakers feel it
    const sh = ctx.createWaveShaper(), curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const v = i / 511.5 - 1; curve[i] = Math.tanh(v * 2.5) / Math.tanh(2.5); }
    sh.curve = curve; sh.oversample = '2x';
    const o8 = osc('sine', 165, T, T + 3.4), d8 = g(), a8 = g(), l8 = filt('lowpass', 680);
    o8.frequency.setValueAtTime(165, T); o8.frequency.exponentialRampToValueAtTime(hz(38), T + 0.085); o8.frequency.exponentialRampToValueAtTime(hz(26), T + 0.28);
    d8.gain.setValueAtTime(0.0001, T); d8.gain.linearRampToValueAtTime(0.95, T + 0.003); d8.gain.setValueAtTime(0.95, T + 0.14);
    d8.gain.exponentialRampToValueAtTime(0.52, T + 0.95); d8.gain.exponentialRampToValueAtTime(0.0001, T + 3.3);
    a8.gain.value = 0.27;
    o8.connect(d8); d8.connect(sh); sh.connect(l8); l8.connect(a8); a8.connect(bus);

    // crisp front-end transient click
    const ck = osc('triangle', 1500, T, T + 0.05), ca8 = g();
    ck.frequency.exponentialRampToValueAtTime(190, T + 0.024);
    ca8.gain.setValueAtTime(0.14, T); ca8.gain.exponentialRampToValueAtTime(0.0001, T + 0.028);
    ck.connect(ca8); ca8.connect(bus);

    // velvety analog bass: detuned saws on D1 + warm square on D2, smooth falling filter
    const bl = filt('lowpass', 90, 2.8), ba2 = g();
    bl.frequency.setValueAtTime(90, T); bl.frequency.exponentialRampToValueAtTime(840, T + 0.075);
    bl.frequency.exponentialRampToValueAtTime(240, T + 0.65); bl.frequency.exponentialRampToValueAtTime(105, T + 2.5);
    ba2.gain.setValueAtTime(0.0001, T); ba2.gain.linearRampToValueAtTime(0.115, T + 0.012); ba2.gain.exponentialRampToValueAtTime(0.06, T + 0.85); ba2.gain.exponentialRampToValueAtTime(0.0001, T + 3.0);
    [['sawtooth', 26, -12], ['sawtooth', 26, 12], ['square', 38, 0]].forEach(([type, m, c]) => {
      const o = osc(type, hz(m), T, T + 3.1); o.detune.value = c; const v = g(type === 'square' ? 0.32 : 0.48); o.connect(v); v.connect(bl);
    });
    bl.connect(ba2); ba2.connect(bus);

    // air crack: bright, silky short transient
    const hp = filt('highpass', 2600), ca = g();
    ca.gain.setValueAtTime(0.18, T); ca.gain.exponentialRampToValueAtTime(0.0001, T + 0.065);
    src(T, 0.1, 0.3).connect(hp); hp.connect(ca); ca.connect(bus);

    // low room boom: warm dark body
    const lp = filt('lowpass', 820), ba = g();
    lp.frequency.setValueAtTime(820, T); lp.frequency.exponentialRampToValueAtTime(130, T + 1.5);
    ba.gain.setValueAtTime(0.0001, T); ba.gain.linearRampToValueAtTime(0.125, T + 0.012); ba.gain.exponentialRampToValueAtTime(0.0001, T + 1.6);
    src(T, 1.7, 0.9).connect(lp); lp.connect(ba); ba.connect(bus);
  }

  /* ---- signature glassy 3-note console motif (A4 -> E5 -> F#5) ---- */
  // Pure sine + gentle 2nd harmonic with soft 14ms attack — velvety Sony-style crystalline resonance, no harsh bells
  {
    const notes = [
      [69, T + 0.04, -0.28, 0.042],   // A4 (5th)
      [76, T + 0.19,  0.00, 0.048],   // E5 (9th)
      [78, T + 0.36,  0.28, 0.056],   // F#5 (major 3rd — warm resolution)
    ];
    notes.forEach(([m, at, pv, amp]) => {
      const dur = 2.6, p = pan(pv), a = g();
      a.gain.setValueAtTime(0.0001, at);
      a.gain.linearRampToValueAtTime(amp, at + 0.014);
      a.gain.exponentialRampToValueAtTime(amp * 0.32, at + 0.55);
      a.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      osc('sine', hz(m), at, at + dur + 0.05).connect(a);
      if (!lite) {
        const h2 = osc('sine', hz(m + 12), at, at + dur * 0.55), g2 = g(0.18);
        h2.connect(g2); g2.connect(a);
      }
      a.connect(p); p.connect(bus);
    });
  }

  /* ---- bloom (open Dmaj9 pad + high air shimmer) ---- */
  {
    const lp = filt('lowpass', 460, 0.85), a = g();
    lp.frequency.setValueAtTime(460, T); lp.frequency.exponentialRampToValueAtTime(4400, T + 0.11);
    lp.frequency.exponentialRampToValueAtTime(1600, T + 1.5); lp.frequency.exponentialRampToValueAtTime(680, END - 0.5);
    a.gain.setValueAtTime(0.0001, T); a.gain.linearRampToValueAtTime(0.32, T + 0.016); a.gain.linearRampToValueAtTime(0.76, T + 0.3);
    a.gain.exponentialRampToValueAtTime(0.52, T + 0.9); a.gain.setValueAtTime(0.52, T + 1.7); a.gain.exponentialRampToValueAtTime(0.0001, END);
    const voicing = [38, 45, 52, 54, 61, 64, 69], det = lite ? [-6, 7] : [-9, 2, 10];
    voicing.forEach((m, i) => {
      const p = pan(((i % 2) ? 1 : -1) * (0.14 + i * 0.065)), v = g(0.024 / Math.sqrt(det.length) * (m < 50 ? 1.15 : 1));
      det.forEach((c) => { const o = osc('sawtooth', hz(m), T, END + 0.05); o.detune.value = c + (Math.random() - 0.5) * 3; o.connect(v); });
      v.connect(p); p.connect(lp);
    });
    lp.connect(a); a.connect(bus);
  }
  // airy high octave shimmer (D6 and A6 breathing in late with slow organic vibrato)
  {
    const a = g(); a.gain.setValueAtTime(0.0001, T + 0.28); a.gain.exponentialRampToValueAtTime(0.01, T + 1.5); a.gain.exponentialRampToValueAtTime(0.0001, END);
    const lfo = osc('sine', 4.2, T, END), lg = g(4.5); lfo.connect(lg);
    [86, 93].forEach((m, i) => { const o = osc(i ? 'sine' : 'triangle', hz(m), T + 0.28, END); lg.connect(o.detune); const p = pan(i ? 0.42 : -0.42); o.connect(p); p.connect(a); });
    a.connect(bus);
  }

  return {
    start: t0,
    stop(fade = 0.4) {
      const t = ctx.currentTime;
      bus.gain.cancelScheduledValues(t); bus.gain.setValueAtTime(bus.gain.value, t); bus.gain.linearRampToValueAtTime(0, t + fade);
      setTimeout(() => bus.disconnect(), fade * 1000 + 120);
    },
  };
}
