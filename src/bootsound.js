// Ludo's start-up sound, scored to the boot intro (src/boot.js). Live WebAudio, no files.
// Seconds from start:  0–0.78 charge: a filtered-noise riser, an A/E pad opening up, a sub swell (the V chord).
//                      0.78  the drop: everything cuts to silence for DROP seconds.
//                      0.9   ignite: an 808-style sub that punches in high and falls to D1, a detuned saw bass
//                            growling under a filter, transient crack, low boom.
//                      0.9–5 bloom: open Dmaj9 (D A E F# C# E A) on detuned saws through a falling filter, octave
//                            shimmer on top; the pad ducks under the bass hit and swells back.
// Plays through the UI engine's input bus, so it gets its room reverb, limiter and Ludo's volume.
export const HIT = 0.9, DROP = 0.12;   // the gap before the hit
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
  const bus = ctx.createGain(); bus.gain.value = 0.85; bus.connect(dest);
  const g = (v = 0) => { const n = ctx.createGain(); n.gain.value = v; return n; };
  const osc = (type, f, at, stop) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.start(at); o.stop(stop); return o; };
  const pan = (p) => { const n = ctx.createStereoPanner(); n.pan.value = p; return n; };
  const filt = (type, f, q = 0.707) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; };
  const src = (at, dur, off = 0) => { const s = ctx.createBufferSource(); s.buffer = noise(ctx); s.loop = true; s.start(at, off); s.stop(at + dur); return s; };

  /* ---- charge ---- */
  // riser: noise through a sweeping band-pass, panning across, swelling then cut on the hit
  {
    const bp = filt('bandpass', 280, 2.2), a = g(), p = pan(-0.5);
    bp.frequency.setValueAtTime(280, t0); bp.frequency.exponentialRampToValueAtTime(6200, D);
    a.gain.setValueAtTime(0.006, t0); a.gain.exponentialRampToValueAtTime(0.17, D - 0.012); a.gain.linearRampToValueAtTime(0, D);
    p.pan.linearRampToValueAtTime(0.5, D);
    src(t0, HIT + 0.05).connect(bp); bp.connect(a); a.connect(p); p.connect(bus);
  }
  // the V chord (A, E, A) on saws, opening up and bending up into pitch
  {
    const lp = filt('lowpass', 220, 1.4), a = g();
    lp.frequency.setValueAtTime(220, t0); lp.frequency.exponentialRampToValueAtTime(2600, D);
    a.gain.setValueAtTime(0.004, t0); a.gain.exponentialRampToValueAtTime(0.06, D - 0.012); a.gain.linearRampToValueAtTime(0, D);
    [45, 52, 57].forEach((m, i) => [-7, 6].forEach((c, j) => {
      const o = osc('sawtooth', hz(m), t0, T + 0.05), p = pan((i - 1) * 0.35 + (j ? 0.15 : -0.15));
      o.detune.setValueAtTime(c - 35, t0); o.detune.linearRampToValueAtTime(c, D);
      o.connect(p); p.connect(lp);
    }));
    lp.connect(a); a.connect(bus);
  }
  // sub swell on A1
  {
    const a = g(); a.gain.setValueAtTime(0.0001, t0); a.gain.exponentialRampToValueAtTime(0.14, D - 0.012); a.gain.linearRampToValueAtTime(0, D);
    osc('sine', hz(33), t0, T + 0.05).connect(a); a.connect(bus);
  }

  /* ---- ignite ---- */
  {
    // 808: a sine that punches in at 150 Hz and falls to D1 in a quarter second, then holds and rings out;
    // soft-clipped so its harmonics carry on laptop speakers that can't play 37 Hz
    const sh = ctx.createWaveShaper(), curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const v = i / 511.5 - 1; curve[i] = Math.tanh(v * 2.6) / Math.tanh(2.6); }
    sh.curve = curve; sh.oversample = '2x';
    const o8 = osc('sine', 150, T, T + 3.2), d8 = g(), a8 = g(), l8 = filt('lowpass', 700);
    o8.frequency.setValueAtTime(150, T); o8.frequency.exponentialRampToValueAtTime(hz(38), T + 0.09); o8.frequency.exponentialRampToValueAtTime(hz(26), T + 0.26);
    d8.gain.setValueAtTime(0.0001, T); d8.gain.linearRampToValueAtTime(0.95, T + 0.003); d8.gain.setValueAtTime(0.95, T + 0.12);
    d8.gain.exponentialRampToValueAtTime(0.5, T + 0.9); d8.gain.exponentialRampToValueAtTime(0.0001, T + 3.1);
    a8.gain.value = 0.26;
    o8.connect(d8); d8.connect(sh); sh.connect(l8); l8.connect(a8); a8.connect(bus);
    // click on the front of the kick
    const ck = osc('triangle', 1400, T, T + 0.05), ca8 = g();
    ck.frequency.exponentialRampToValueAtTime(200, T + 0.025);
    ca8.gain.setValueAtTime(0.14, T); ca8.gain.exponentialRampToValueAtTime(0.0001, T + 0.03);
    ck.connect(ca8); ca8.connect(bus);
    // bass: detuned saws on D1 + a square on D2, a low-pass that snarls open on the hit and closes over two seconds
    const bl = filt('lowpass', 80, 3.5), ba2 = g();
    bl.frequency.setValueAtTime(80, T); bl.frequency.exponentialRampToValueAtTime(900, T + 0.07);
    bl.frequency.exponentialRampToValueAtTime(260, T + 0.6); bl.frequency.exponentialRampToValueAtTime(110, T + 2.4);
    ba2.gain.setValueAtTime(0.0001, T); ba2.gain.linearRampToValueAtTime(0.12, T + 0.01); ba2.gain.exponentialRampToValueAtTime(0.065, T + 0.8); ba2.gain.exponentialRampToValueAtTime(0.0001, T + 2.9);
    [['sawtooth', 26, -14], ['sawtooth', 26, 13], ['square', 38, 0]].forEach(([type, m, c]) => {
      const o = osc(type, hz(m), T, T + 3); o.detune.value = c; const v = g(type === 'square' ? 0.35 : 0.5); o.connect(v); v.connect(bl);
    });
    bl.connect(ba2); ba2.connect(bus);
    // crack: bright, very short
    const hp = filt('highpass', 2400), ca = g();
    ca.gain.setValueAtTime(0.2, T); ca.gain.exponentialRampToValueAtTime(0.0001, T + 0.07);
    src(T, 0.1, 0.3).connect(hp); hp.connect(ca); ca.connect(bus);
    // boom: dark noise body with a longer fall, the "room" around the hit
    const lp = filt('lowpass', 900), ba = g();
    lp.frequency.setValueAtTime(900, T); lp.frequency.exponentialRampToValueAtTime(140, T + 1.4);
    ba.gain.setValueAtTime(0.0001, T); ba.gain.linearRampToValueAtTime(0.13, T + 0.01); ba.gain.exponentialRampToValueAtTime(0.0001, T + 1.5);
    src(T, 1.6, 0.9).connect(lp); lp.connect(ba); ba.connect(bus);
  }

  /* ---- bloom ---- */
  // pad: open Dmaj9, three slightly uneven detuned saws a note (two in lite), filter opens on the hit then falls
  {
    const lp = filt('lowpass', 500, 0.9), a = g();
    lp.frequency.setValueAtTime(500, T); lp.frequency.exponentialRampToValueAtTime(4200, T + 0.09);
    lp.frequency.exponentialRampToValueAtTime(1500, T + 1.4); lp.frequency.exponentialRampToValueAtTime(700, END - 0.6);
    a.gain.setValueAtTime(0.0001, T); a.gain.linearRampToValueAtTime(0.35, T + 0.012); a.gain.linearRampToValueAtTime(0.75, T + 0.28);
    a.gain.exponentialRampToValueAtTime(0.5, T + 0.8); a.gain.setValueAtTime(0.5, T + 1.6); a.gain.exponentialRampToValueAtTime(0.0001, END);
    const voicing = [45, 52, 54, 61, 64, 69], det = lite ? [-6, 7] : [-9, 2, 11];
    voicing.forEach((m, i) => {
      const p = pan(((i % 2) ? 1 : -1) * (0.15 + i * 0.07)), v = g(0.026 / Math.sqrt(det.length) * (m < 50 ? 1.25 : 1));
      det.forEach((c) => { const o = osc('sawtooth', hz(m), T, END + 0.05); o.detune.value = c + (Math.random() - 0.5) * 3; o.connect(v); });
      v.connect(p); p.connect(lp);
    });
    lp.connect(a); a.connect(bus);
  }
  // shimmer: D6 and A6 breathing in late, slow vibrato
  {
    const a = g(); a.gain.setValueAtTime(0.0001, T + 0.3); a.gain.exponentialRampToValueAtTime(0.008, T + 1.6); a.gain.exponentialRampToValueAtTime(0.0001, END);
    const lfo = osc('sine', 4.6, T, END), lg = g(4); lfo.connect(lg);
    [86, 93].forEach((m, i) => { const o = osc(i ? 'sine' : 'triangle', hz(m), T + 0.3, END); lg.connect(o.detune); const p = pan(i ? 0.4 : -0.4); o.connect(p); p.connect(a); });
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
