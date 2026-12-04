// Ludo's interface sounds, built live with WebAudio (no files). Same approach as The Vela Keys' menus:
// navigation is a short filtered-noise tick with a tiny tonal body, confirms are a soft FM electric piano,
// everything sits on a small plate and goes through a gentle master (glue, tape, limiter).
// Each tick is nudged a little in pitch, tone and level so repeats never sound machine-identical.
let ctx, out, ui, plate, NZ, muted = false;
let VOL = 0.9;

const rand = (a, b) => a + Math.random() * (b - a);
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const now = () => ctx.currentTime;
const G = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
const F = (type, f, q) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; if (q !== undefined) b.Q.value = q; return b; };
const O = (type, f, t) => { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); return o; };
const P = (v) => { const p = ctx.createStereoPanner(); p.pan.value = v; return p; };
const chain = (...n) => { for (let i = 0; i < n.length - 1; i++) n[i].connect(n[i + 1]); return n[n.length - 1]; };
function perc(g, t, a, peak, d) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}
function sat(k) { const n = 4096, c = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(k * x) / k; } return c; }

function makeNoise(sec) {
  const sr = ctx.sampleRate, n = Math.floor(sr * sec);
  const w = ctx.createBuffer(1, n, sr), p = ctx.createBuffer(1, n, sr), W = w.getChannelData(0), Pk = p.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < n; i++) {
    const x = Math.random() * 2 - 1; W[i] = x;
    b0 = 0.99886 * b0 + x * 0.0555179; b1 = 0.99332 * b1 + x * 0.0750759; b2 = 0.969 * b2 + x * 0.153852;
    b3 = 0.8665 * b3 + x * 0.3104856; b4 = 0.55 * b4 + x * 0.5329522; b5 = -0.7616 * b5 - x * 0.016898;
    Pk[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + x * 0.5362) * 0.11; b6 = x * 0.115926;
  }
  return { white: w, pink: p };
}
function noise(kind, t, dur) { const s = ctx.createBufferSource(); s.buffer = NZ[kind]; s.start(t, Math.random() * 3, dur); return s; }

// a small, dark plate: short pre-delay, the tail loses its top end as it decays
function plateVerb(sec, pre, damp) {
  const sr = ctx.sampleRate, len = Math.floor(sr * sec), off = Math.floor(sr * pre), buf = ctx.createBuffer(2, len + off, sr);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c); let lp = 0;
    for (let i = 0; i < len; i++) {
      const k = i / len, a = Math.exp(-k * 5.2), cut = 1 - Math.min(0.97, k * damp);
      lp += cut * ((Math.random() * 2 - 1) - lp); d[off + i] = lp * a;
    }
  }
  const cv = ctx.createConvolver(); cv.buffer = buf; return cv;
}

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  NZ = makeNoise(6);
  // master: subsonic cut, glue compression, a touch of tape, brickwall limiter
  out = G(muted ? 0 : VOL);
  const hp = F('highpass', 30, 0.6), glue = ctx.createDynamicsCompressor(), tape = ctx.createWaveShaper(), lim = ctx.createDynamicsCompressor();
  glue.threshold.value = -20; glue.knee.value = 12; glue.ratio.value = 2.2; glue.attack.value = 0.02; glue.release.value = 0.25;
  tape.curve = sat(1.3); tape.oversample = '4x';
  lim.threshold.value = -2; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.1;
  chain(out, hp, glue, tape, G(0.92), lim, ctx.destination);
  plate = plateVerb(1.2, 0.012, 1.6); chain(plate, G(0.42), out);
  ui = G(0.8); ui.connect(out); const s = G(0.16); ui.connect(s); s.connect(plate);
}

export function setMuted(m) { muted = m; if (out) out.gain.setTargetAtTime(m ? 0 : VOL, now(), 0.02); }
export const isMuted = () => muted;
// Volume 0..10 (Settings > Sound). Perceptual curve so each step sounds like an even change.
export function setVolume(v) { VOL = 0.9 * Math.pow(Math.max(0, Math.min(10, v)) / 10, 1.6); if (out && !muted) out.gain.setTargetAtTime(VOL, now(), 0.02); }
const live = () => ctx && !muted;

// FM electric piano note (carrier + modulator + a fast "tine" partial), the same voice the game's menus use
function keys(m, t, vel, dur, pan = 0, dest = ui) {
  const f = mtof(m), car = O('sine', f, t), mod = O('sine', f, t), tine = O('sine', f * 7.01, t);
  const mi = G(0), ti = G(0), amp = G(0), p = P(pan);
  mi.gain.setValueAtTime(f * (0.8 + 1.7 * vel), t); mi.gain.setTargetAtTime(f * 0.16, t, 0.5);
  ti.gain.setValueAtTime(f * 1.3 * vel, t); ti.gain.setTargetAtTime(0, t, 0.022);
  chain(mod, mi); mi.connect(car.frequency); chain(tine, ti); ti.connect(car.frequency);
  const pk = 0.11 * (0.3 + 0.7 * vel);
  amp.gain.setValueAtTime(0, t); amp.gain.linearRampToValueAtTime(pk, t + 0.005);
  amp.gain.setTargetAtTime(pk * 0.3, t + 0.006, 0.7); amp.gain.setTargetAtTime(0, t + dur, 0.1);
  chain(car, amp, p, dest);
  [car, mod, tine].forEach((o) => { o.start(t); o.stop(t + dur + 0.8); });
}

// the navigation tick: a crisp noise transient (the "click") over a tiny tonal body (the "tock")
function tick({ f = 4200, body = 1900, lvl = 0.15, pan = 0, q = 2.5, len = 0.016 }) {
  const t = now() + 0.002, j = rand(0.94, 1.06), pn = P(pan + rand(-0.04, 0.04));
  const n = noise('white', t, 0.03), bp = F('bandpass', f * j, q), g = G(0);
  perc(g, t, 0.0008, lvl * rand(0.85, 1.05), len * rand(0.9, 1.15)); chain(n, bp, g, pn, ui);
  const o = O('sine', body * j, t), og = G(0);
  o.frequency.exponentialRampToValueAtTime(body * j * 0.82, t + 0.03);
  perc(og, t, 0.001, lvl * 0.15, 0.03); chain(o, og, pn); o.start(t); o.stop(t + 0.06);
}

export const sfx = {
  // moving along a row; `dir` pans it a little toward the way you went
  move(dir = 0) { if (live()) tick({ pan: dir * 0.18 }); },
  // mouse hover: the same tick, lighter, brighter and shorter, so sweeping across items stays quiet
  hover() { if (live()) tick({ f: 5200, body: 2400, lvl: 0.06, len: 0.01, pan: (Math.random() - .5) * .1 }); },
  // between sections (tabs / row / buttons / cards): a touch lower and rounder
  section(dir = 0) { if (live()) tick({ f: 3000, body: 1300, lvl: 0.13, q: 2, len: 0.02, pan: dir * 0.1 }); },
  tab() { if (live()) { tick({ f: 3000, body: 1500, lvl: 0.14, q: 2, len: 0.02 }); } },
  // hitting the end of a row: a soft, damped knock instead of a tick
  bump(dir = 0) {
    if (!live()) return; const t = now(), pn = P(dir * 0.3);
    const n = noise('pink', t, 0.06), lp = F('lowpass', 900, 0.8), g = G(0); perc(g, t, 0.002, 0.16, 0.05); chain(n, lp, g, pn, ui);
    const o = O('sine', 140, t), og = G(0); o.frequency.exponentialRampToValueAtTime(90, t + 0.08); perc(og, t, 0.002, 0.12, 0.07); chain(o, og, pn); o.start(t); o.stop(t + 0.12);
  },
  // confirm: a physical button. A felt-damped "thock" as it goes down (pitch-dropping body + low-mid
  // noise), a lighter click as it comes back up ~40 ms later, and one short woody note (marimba-like
  // modes, no sustain) so it still reads as "yes". Every press is a little different.
  select() {
    if (!live()) return; const t = now() + 0.002, j = rand(0.96, 1.04);
    // down: body
    const b = O('sine', 210 * j, t), bg = G(0); b.frequency.exponentialRampToValueAtTime(120 * j, t + 0.05);
    perc(bg, t, 0.0015, 0.3, 0.07); chain(b, bg, ui); b.start(t); b.stop(t + 0.12);
    // down: the plastic/felt contact
    const n = noise('pink', t, 0.05), nb = F('bandpass', 1100 * j, 1.1), ng = G(0); perc(ng, t, 0.001, 0.32, 0.035); chain(n, nb, ng, ui);
    const c = noise('white', t, 0.02), cb = F('bandpass', 3400 * j, 3), cg = G(0); perc(cg, t, 0.0006, 0.08, 0.008); chain(c, cb, cg, ui);
    // up: a lighter, higher click
    const u = t + rand(0.036, 0.046), un = noise('white', u, 0.02), ub = F('bandpass', 2600 * j, 2.5), ug = G(0);
    perc(ug, u, 0.0006, 0.09, 0.012); chain(un, ub, ug, ui);
    // the woody note: fundamental + the 3.93x and 9.2x modes of a struck bar, all dying fast
    const f0 = mtof(74) * rand(0.995, 1.005);
    [[1, 0.09, 0.22], [3.93, 0.03, 0.07], [9.2, 0.012, 0.03]].forEach(([r, a, d]) => {
      const o = O('sine', f0 * r, t + 0.004), og = G(0); perc(og, t + 0.004, 0.002, a, d); chain(o, og, ui); o.start(t); o.stop(t + d + 0.1);
    });
  },
  // back: the same two, falling
  back() { if (!live()) return; const t = now(); keys(86, t, 0.36, 0.2, 0.1); keys(81, t + 0.055, 0.34, 0.3, -0.1); },
  // not available: a low muted double knock and a dull piano note, no buzzer
  error() {
    if (!live()) return; const t = now();
    [0, 0.11].forEach((d, i) => { const n = noise('pink', t + d, 0.07), lp = F('lowpass', 700 - i * 150, 0.9), g = G(0); perc(g, t + d, 0.002, 0.2, 0.06); chain(n, lp, g, ui); });
    keys(57, t + 0.02, 0.3, 0.25, 0); keys(56, t + 0.13, 0.28, 0.35, 0);
  },
  // launching a game: a rolled D major 9 on the piano over a soft air swell
  launch() {
    if (!live()) return; const t = now();
    [62, 66, 69, 73, 76].forEach((m, i) => keys(m, t + i * 0.045, 0.45 - i * 0.03, 1.1, (i - 2) * 0.12));
    const n = noise('pink', t, 1.6), bp = F('bandpass', 700, 0.7), g = G(0);
    bp.frequency.exponentialRampToValueAtTime(3200, t + 1.2);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 0.6); g.gain.linearRampToValueAtTime(0, t + 1.5);
    chain(n, bp, g, ui);
  },
  // power on: a warm pad opens up under a soft noise breath, then the piano rings the logo in
  boot() {
    if (!live()) return; const t = now(), lp = F('lowpass', 180, 0.7), g = G(0);
    lp.frequency.exponentialRampToValueAtTime(2400, t + 2.4);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.13, t + 1.3); g.gain.setTargetAtTime(0, t + 2.6, 0.6);
    chain(lp, g, ui);
    [50, 57, 62, 66, 69].forEach((m, i) => [-7, 7].forEach((c) => {
      const o = O(i < 2 ? 'sawtooth' : 'triangle', mtof(m), t); o.detune.value = c + rand(-2, 2); o.connect(lp); o.start(t); o.stop(t + 5.5);
    }));
    const n = noise('pink', t, 2.4), nb = F('bandpass', 500, 0.6), ng = G(0);
    nb.frequency.exponentialRampToValueAtTime(2600, t + 1.8);
    ng.gain.setValueAtTime(0, t); ng.gain.linearRampToValueAtTime(0.04, t + 1.2); ng.gain.linearRampToValueAtTime(0, t + 2.3);
    chain(n, nb, ng, ui);
    keys(81, t + 1.45, 0.4, 1.4, -0.1); keys(86, t + 1.52, 0.36, 1.6, 0.1); keys(93, t + 1.6, 0.25, 1.8, 0);
  },
};
