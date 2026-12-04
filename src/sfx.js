// All sounds are synthesised with WebAudio: no audio files, nothing borrowed.
let ctx, master, verb, muted = false;

function impulse(seconds = 2.6, decay = 3) {
  const len = ctx.sampleRate * seconds, buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** decay;
  }
  return buf;
}

export function initAudio() {
  if (ctx) { ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain(); master.gain.value = 0.55; master.connect(ctx.destination);
  verb = ctx.createConvolver(); verb.buffer = impulse();
  const wet = ctx.createGain(); wet.gain.value = 0.35; verb.connect(wet).connect(master);
}

export function setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : 0.55; }
export const isMuted = () => muted;

function tone({ f = 440, f2, type = 'sine', t = 0, dur = 0.12, vol = 0.2, att = 0.004, wet = true, q }) {
  if (!ctx || muted) return;
  const now = ctx.currentTime + t, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, now);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, now + dur);
  g.gain.setValueAtTime(0, now);
  g.gain.linearRampToValueAtTime(vol, now + att);
  g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  let out = o.connect(g);
  if (q) { const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = q; out = out.connect(lp); }
  out.connect(master); if (wet) out.connect(verb);
  o.start(now); o.stop(now + dur + 0.05);
}

export const sfx = {
  move()   { tone({ f: 1320, f2: 1180, dur: 0.07, vol: 0.07, wet: false }); tone({ f: 2640, dur: 0.03, vol: 0.02, wet: false }); },
  tab()    { tone({ f: 880, f2: 990, dur: 0.09, vol: 0.08 }); },
  select() { tone({ f: 660, dur: 0.18, vol: 0.12 }); tone({ f: 990, t: 0.06, dur: 0.32, vol: 0.12 }); },
  back()   { tone({ f: 740, f2: 520, dur: 0.16, vol: 0.09 }); },
  error()  { tone({ f: 220, type: 'triangle', dur: 0.14, vol: 0.1 }); tone({ f: 196, type: 'triangle', t: 0.09, dur: 0.18, vol: 0.1 }); },
  launch() { [523, 659, 784, 1046].forEach((f, i) => tone({ f, t: i * 0.07, dur: 0.6, vol: 0.08 })); },
  // Power-on: a slow detuned pad swell, then a bright bell on top.
  boot() {
    if (!ctx || muted) return;
    const now = ctx.currentTime, lp = ctx.createBiquadFilter(), g = ctx.createGain();
    lp.type = 'lowpass'; lp.frequency.setValueAtTime(200, now); lp.frequency.exponentialRampToValueAtTime(3200, now + 2.2);
    g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(0.16, now + 1.2); g.gain.exponentialRampToValueAtTime(0.0001, now + 4.2);
    lp.connect(g); g.connect(master); g.connect(verb);
    [130.8, 196, 261.6, 329.6, 392].forEach((f, i) => [-6, 6].forEach(cents => {
      const o = ctx.createOscillator(); o.type = i < 2 ? 'sawtooth' : 'triangle';
      o.frequency.value = f; o.detune.value = cents; o.connect(lp); o.start(now); o.stop(now + 4.3);
    }));
    tone({ f: 1568, t: 1.35, dur: 2.2, vol: 0.07 });
    tone({ f: 2093, t: 1.5, dur: 2.0, vol: 0.04 });
  },
};
