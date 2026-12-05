// Ludo's start-up sound, scored to the boot intro (src/boot.js). Live WebAudio, no files.
// Seconds from start:  0–0.9 charge: a filtered-noise riser, an A/E pad opening up, a sub swell (the V chord).
//                      0.9   ignite: sub thump, transient crack, low boom; the riser cuts dead into it.
//                      0.9–5 bloom: open Dmaj9 (D A E F# C# E A) on detuned saws through a falling filter, glass
//                            bells strummed upward, a late high E for the light sweep, octave shimmer on top.
// Plays through the UI engine's input bus, so it gets its room reverb, limiter and Ludo's volume.
export const HIT = 0.9;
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
  const t0 = ctx.currentTime + 0.03, T = t0 + HIT, END = T + 5.2;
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
    bp.frequency.setValueAtTime(280, t0); bp.frequency.exponentialRampToValueAtTime(6200, T);
    a.gain.setValueAtTime(0.006, t0); a.gain.exponentialRampToValueAtTime(0.16, T - 0.015); a.gain.linearRampToValueAtTime(0, T + 0.01);
    p.pan.linearRampToValueAtTime(0.5, T);
    src(t0, HIT + 0.05).connect(bp); bp.connect(a); a.connect(p); p.connect(bus);
  }
  // the V chord (A, E, A) on saws, opening up and bending up into pitch
  {
    const lp = filt('lowpass', 220, 1.4), a = g();
    lp.frequency.setValueAtTime(220, t0); lp.frequency.exponentialRampToValueAtTime(2600, T);
    a.gain.setValueAtTime(0.004, t0); a.gain.exponentialRampToValueAtTime(0.06, T - 0.02); a.gain.linearRampToValueAtTime(0, T + 0.012);
    [45, 52, 57].forEach((m, i) => [-7, 6].forEach((c, j) => {
      const o = osc('sawtooth', hz(m), t0, T + 0.05), p = pan((i - 1) * 0.35 + (j ? 0.15 : -0.15));
      o.detune.setValueAtTime(c - 35, t0); o.detune.linearRampToValueAtTime(c, T);
      o.connect(p); p.connect(lp);
    }));
    lp.connect(a); a.connect(bus);
  }
  // sub swell on A1
  {
    const a = g(); a.gain.setValueAtTime(0.0001, t0); a.gain.exponentialRampToValueAtTime(0.14, T - 0.03); a.gain.linearRampToValueAtTime(0, T + 0.01);
    osc('sine', hz(33), t0, T + 0.05).connect(a); a.connect(bus);
  }

  /* ---- ignite ---- */
  {
    // thump: a falling sine with a triangle an octave up so small speakers still feel it
    [['sine', 160, 44, 0.55], ['triangle', 320, 88, 0.12]].forEach(([type, f0, f1, v]) => {
      const o = osc(type, f0, T, T + 0.9), a = g();
      o.frequency.setValueAtTime(f0, T); o.frequency.exponentialRampToValueAtTime(f1, T + 0.16);
      a.gain.setValueAtTime(0.0001, T); a.gain.linearRampToValueAtTime(v, T + 0.004); a.gain.exponentialRampToValueAtTime(0.0001, T + 0.8);
      o.connect(a); a.connect(bus);
    });
    // crack: bright, very short
    const hp = filt('highpass', 2400), ca = g();
    ca.gain.setValueAtTime(0.32, T); ca.gain.exponentialRampToValueAtTime(0.0001, T + 0.07);
    src(T, 0.1, 0.3).connect(hp); hp.connect(ca); ca.connect(bus);
    // boom: dark noise body with a longer fall, the "room" around the hit
    const lp = filt('lowpass', 900), ba = g();
    lp.frequency.setValueAtTime(900, T); lp.frequency.exponentialRampToValueAtTime(140, T + 1.4);
    ba.gain.setValueAtTime(0.0001, T); ba.gain.linearRampToValueAtTime(0.2, T + 0.01); ba.gain.exponentialRampToValueAtTime(0.0001, T + 1.5);
    src(T, 1.6, 0.9).connect(lp); lp.connect(ba); ba.connect(bus);
  }

  /* ---- bloom ---- */
  // pad: open Dmaj9, three slightly uneven detuned saws a note (two in lite), filter stabs open then falls
  {
    const lp = filt('lowpass', 500, 0.9), a = g();
    lp.frequency.setValueAtTime(500, T); lp.frequency.exponentialRampToValueAtTime(4200, T + 0.09);
    lp.frequency.exponentialRampToValueAtTime(1500, T + 1.4); lp.frequency.exponentialRampToValueAtTime(700, END - 0.6);
    a.gain.setValueAtTime(0.0001, T); a.gain.linearRampToValueAtTime(1, T + 0.012);
    a.gain.exponentialRampToValueAtTime(0.5, T + 0.6); a.gain.setValueAtTime(0.5, T + 1.6); a.gain.exponentialRampToValueAtTime(0.0001, END);
    const voicing = [38, 45, 52, 54, 61, 64, 69], det = lite ? [-6, 7] : [-9, 2, 11];
    voicing.forEach((m, i) => {
      const p = pan(((i % 2) ? 1 : -1) * (0.15 + i * 0.07)), v = g(0.026 / Math.sqrt(det.length) * (m < 50 ? 1.25 : 1));
      det.forEach((c) => { const o = osc('sawtooth', hz(m), T, END + 0.05); o.detune.value = c + (Math.random() - 0.5) * 3; o.connect(v); });
      v.connect(p); p.connect(lp);
    });
    lp.connect(a); a.connect(bus);
    // weight under it: a plain sine root
    const s = g(); s.gain.setValueAtTime(0.0001, T); s.gain.linearRampToValueAtTime(0.16, T + 0.02); s.gain.exponentialRampToValueAtTime(0.0001, T + 3.2);
    osc('sine', hz(38), T, T + 3.3).connect(s); s.connect(bus);
  }
  // bells: two-op FM (inharmonic 3.5 ratio, index falling fast = glass), strummed up left to right,
  // into a ping-pong delay
  {
    const dIn = g(1), dl = ctx.createDelay(1), dr = ctx.createDelay(1), fb = g(0.34), lpD = filt('lowpass', 3200), pl = pan(-0.7), pr = pan(0.7), dOut = g(0.5);
    dl.delayTime.value = 0.3; dr.delayTime.value = 0.3;
    dIn.connect(dl); dl.connect(pl); pl.connect(dOut); dl.connect(lpD); lpD.connect(fb); fb.connect(dr); dr.connect(pr); pr.connect(dOut); dr.connect(dl);
    dOut.connect(bus);
    // the feedback loop keeps its nodes alive: open it once the tail has died
    setTimeout(() => { try { fb.disconnect(); dOut.disconnect(); } catch (e) {} }, (END - ctx.currentTime + 1) * 1000);
    const bell = (m, at, v, p, dec) => {
      const f = hz(m), c = osc('sine', f, at, at + dec + 0.1), mo = osc('sine', f * 3.5, at, at + dec + 0.1), mi = g(), a = g(), pn = pan(p);
      mi.gain.setValueAtTime(f * 1.4, at); mi.gain.exponentialRampToValueAtTime(f * 0.04, at + 0.35);
      mo.connect(mi); mi.connect(c.frequency);
      a.gain.setValueAtTime(0.0001, at); a.gain.linearRampToValueAtTime(v, at + 0.003); a.gain.exponentialRampToValueAtTime(0.0001, at + dec);
      c.connect(a); a.connect(pn); pn.connect(bus); pn.connect(dIn);
    };
    [69, 73, 76, 78, 81].forEach((m, i) => bell(m, T + 0.03 + i * 0.055, 0.06 - i * 0.004, -0.6 + i * 0.3, 2.4 - i * 0.2));
    bell(88, T + 0.95, 0.035, 0.35, 2.2);   // the sweep across the logo
  }
  // shimmer: D6 and A6 breathing in late, slow vibrato
  {
    const a = g(); a.gain.setValueAtTime(0.0001, T + 0.3); a.gain.exponentialRampToValueAtTime(0.018, T + 1.6); a.gain.exponentialRampToValueAtTime(0.0001, END);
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
