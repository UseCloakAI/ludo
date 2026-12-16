/* Sound, made on the fly with Web Audio (no sound files): wind that grows with height, insects at night, the
   camp fire, and the sounds of what creatures and animals do (talk, knapping, chopping, howls, a birth, a death).
   Every sound comes from a place on the planet, so it is quieter the farther the camera is from it, and goes
   silent past hearing range. Starts on the first click or key press, as browsers require. */
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function createAudio() {
  let ctx = null, master = null, volume = 0.7, muted = false;
  let rain = null, rainGain = null, thunderT = 20;
  let wind = null, windGain = null, windFilter = null, night = null, nightGain = null, fireGain = null, fireNode = null;
  const recent = new Map();

  function noiseBuffer(sec = 2) {
    const b = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate), d = b.getChannelData(0);
    let last = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }   // brown noise
    return b;
  }
  function whiteBuffer(sec = 1) { const b = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; }
  let white = null;

  function start() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = muted ? 0 : volume; master.connect(ctx.destination);
    white = whiteBuffer(4);
    // wind: looping brown noise through a slow-moving band filter
    wind = ctx.createBufferSource(); wind.buffer = noiseBuffer(4); wind.loop = true;
    windFilter = ctx.createBiquadFilter(); windFilter.type = 'bandpass'; windFilter.frequency.value = 400; windFilter.Q.value = 0.6;
    windGain = ctx.createGain(); windGain.gain.value = 0;
    wind.connect(windFilter).connect(windGain).connect(master); wind.start();
    // rain: white-ish noise through a high band, louder the harder it falls
    rain = ctx.createBufferSource(); { const b = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; rain.buffer = b; }
    rain.loop = true; const rf = ctx.createBiquadFilter(); rf.type = 'bandpass'; rf.frequency.value = 2600; rf.Q.value = 0.5;
    rainGain = ctx.createGain(); rainGain.gain.value = 0; rain.connect(rf).connect(rainGain).connect(master); rain.start();
    // night insects: a high tone, chopped into chirps
    night = ctx.createOscillator(); night.type = 'sine'; night.frequency.value = 4300;
    const am = ctx.createGain(); am.gain.value = 0;
    const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 17; const lfoG = ctx.createGain(); lfoG.gain.value = 0.5;
    lfo.connect(lfoG).connect(am.gain); lfo.start();
    nightGain = ctx.createGain(); nightGain.gain.value = 0;
    night.connect(am).connect(nightGain).connect(master); night.start();
    // the fire: crackle bursts scheduled while it is close
    fireGain = ctx.createGain(); fireGain.gain.value = 0; fireGain.connect(master);
    fireNode = ctx.createBufferSource(); fireNode.buffer = noiseBuffer(3); fireNode.loop = true;
    const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 700;
    fireNode.connect(fl).connect(fireGain); fireNode.start();
  }

  function env(g, t, a, peak, d) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
  function burst(t, { freq = 1200, q = 1, peak = 0.3, a = 0.002, d = 0.08, type = 'bandpass' }) {
    const s = ctx.createBufferSource(); s.buffer = white; const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); env(g, t, a, peak, d); s.connect(f).connect(g).connect(master); s.start(t, Math.random() * 0.5); s.stop(t + a + d + 0.05);
  }
  function tone(t, { f0, f1 = f0, type = 'sine', peak = 0.2, a = 0.01, d = 0.3, glide }) {
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + (glide || a + d));
    const g = ctx.createGain(); env(g, t, a, peak, d); o.connect(g).connect(master); o.start(t); o.stop(t + a + d + 0.05);
  }
  // babble: a few short vowel-like syllables at the species' pitch
  function voice(t, pitch, peak, n = 2 + Math.floor(Math.random() * 3)) {
    const base = 110 + pitch * 2.2;
    for (let i = 0; i < n; i++) {
      const tt = t + i * (0.11 + Math.random() * 0.07), f = base * (0.85 + Math.random() * 0.35);
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f, tt); o.frequency.linearRampToValueAtTime(f * (0.9 + Math.random() * 0.2), tt + 0.1);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 600 + Math.random() * 900; bp.Q.value = 4;
      const g = ctx.createGain(); env(g, tt, 0.015, peak, 0.09);
      o.connect(bp).connect(g).connect(master); o.start(tt); o.stop(tt + 0.15);
    }
  }

  // a sound at a distance (metres) from the camera
  const RANGE = { talk: 22, snore: 10, chant: 60, knap: 35, chop: 50, rustle: 18, kill: 70, hit: 50, hurt: 70, death: 60, birth: 40, ignite: 30, discover: 30, howl: 700, thunder: 2500, meteor: 9000, quake: 4000, bell: 900 };
  function play(k, dist, extra = {}) {
    if (!ctx || muted || ctx.state !== 'running') return;
    const range = RANGE[k] || 40; if (dist > range) return;
    // don't stack the same sound many times in one moment
    const now = ctx.currentTime, key = k + (extra.who || ''); if ((recent.get(key) || 0) > now - (k === 'talk' ? 0.5 : 0.12)) return; recent.set(key, now);
    const v = clamp(1 / (1 + dist / 8), 0, 1) * (k === 'howl' ? clamp(1.4 - dist / 600, 0.1, 1) * 2.5 : k === 'thunder' ? clamp(1.2 - dist / 2500, 0.15, 1) * 12 : k === 'meteor' || k === 'quake' ? clamp(1.2 - dist / 9000, 0.2, 1) * 14 : 1);
    const t = now + 0.01, pitch = extra.pitch ?? 50;
    switch (k) {
      case 'talk': voice(t, pitch, 0.07 * v); break;
      case 'chant': voice(t, pitch * 0.7, 0.05 * v, 5); break;
      case 'snore': tone(t, { f0: 90, f1: 70, type: 'triangle', peak: 0.04 * v, a: 0.4, d: 0.5 }); break;
      case 'knap': burst(t, { freq: 3200, q: 3, peak: 0.35 * v, d: 0.03 }); break;
      case 'chop': burst(t, { freq: 420, q: 1.2, peak: 0.5 * v, d: 0.09 }); burst(t + 0.005, { freq: 1800, q: 2, peak: 0.12 * v, d: 0.04 }); break;
      case 'rustle': burst(t, { freq: 2500, q: 0.6, peak: 0.08 * v, a: 0.05, d: 0.25, type: 'highpass' }); break;
      case 'hit': case 'kill': burst(t, { freq: 180, q: 0.8, peak: 0.6 * v, d: 0.18, type: 'lowpass' }); if (k === 'kill') tone(t + 0.05, { f0: 380, f1: 160, type: 'triangle', peak: 0.12 * v, d: 0.45 }); break;
      case 'hurt': tone(t, { f0: 300 + pitch * 4, f1: 180 + pitch * 2, type: 'sawtooth', peak: 0.08 * v, a: 0.01, d: 0.25 }); break;
      case 'death': tone(t, { f0: 140, f1: 90, type: 'triangle', peak: 0.12 * v, a: 0.2, d: 1.6 }); break;
      case 'birth': tone(t, { f0: 520, f1: 640, type: 'sine', peak: 0.06 * v, a: 0.05, d: 0.6 }); tone(t + 0.25, { f0: 780, type: 'sine', peak: 0.04 * v, a: 0.05, d: 0.8 }); break;
      case 'ignite': burst(t, { freq: 900, q: 0.5, peak: 0.3 * v, a: 0.08, d: 0.7, type: 'lowpass' }); break;
      case 'discover': tone(t, { f0: 330, type: 'triangle', peak: 0.07 * v, d: 0.5 }); tone(t + 0.12, { f0: 495, type: 'triangle', peak: 0.06 * v, d: 0.7 }); break;
      case 'thunder': {
        // a crack, then a long low rumble that arrives later the further away the strike was
        const lag = Math.min(4, dist / 343);
        burst(t + lag, { freq: 2600, q: 0.4, peak: 0.25 * v, a: 0.004, d: 0.18, type: 'highpass' });
        burst(t + lag + 0.05, { freq: 120, q: 0.7, peak: 0.55 * v, a: 0.08, d: 2.4, type: 'lowpass' });
        burst(t + lag + 0.6, { freq: 70, q: 0.6, peak: 0.35 * v, a: 0.3, d: 2.2, type: 'lowpass' });
        break;
      }
      case 'meteor': {
        // a rising hiss as it comes down, then the blast once it lands (the fall takes 1.6 s)
        burst(t, { freq: 1400, q: 0.5, peak: 0.12 * v, a: 1.4, d: 0.25, type: 'bandpass' });
        const hit = t + 1.6 + Math.min(4, dist / 343);
        burst(hit, { freq: 90, q: 0.6, peak: 0.8 * v, a: 0.01, d: 2.8, type: 'lowpass' });
        burst(hit, { freq: 1800, q: 0.4, peak: 0.3 * v, a: 0.003, d: 0.4, type: 'highpass' });
        tone(hit, { f0: 55, f1: 32, type: 'sine', peak: 0.25 * v, a: 0.02, d: 2.5 });
        break;
      }
      case 'bell': {
        // a temple bell: a few slow strikes, each a cluster of out-of-tune partials that ring on
        for (let i = 0; i < 3; i++) for (const [m, a] of [[1, 1], [2, 0.5], [2.4, 0.35], [3, 0.25], [4.2, 0.15]]) tone(t + i * 1.4, { f0: 220 * m, type: 'sine', peak: 0.05 * v * a, a: 0.005, d: 2.6 - m * 0.3 });
        break;
      }
      case 'quake': {
        burst(t, { freq: 60, q: 0.5, peak: 0.6 * v, a: 0.5, d: 2.6, type: 'lowpass' });
        tone(t, { f0: 38, f1: 30, type: 'sine', peak: 0.2 * v, a: 0.4, d: 2.4 });
        for (let i = 0; i < 5; i++) burst(t + 0.3 + Math.random() * 1.8, { freq: 600 + Math.random() * 900, q: 2, peak: 0.08 * v, d: 0.06 });
        break;
      }
      case 'howl': {
        const o = ctx.createOscillator(); o.type = 'sine'; const g = ctx.createGain(); const f = 360 + Math.random() * 80;
        o.frequency.setValueAtTime(f * 0.75, t); o.frequency.linearRampToValueAtTime(f, t + 0.5); o.frequency.linearRampToValueAtTime(f * 0.92, t + 1.8); o.frequency.linearRampToValueAtTime(f * 0.6, t + 2.4);
        const vib = ctx.createOscillator(); vib.frequency.value = 5.5; const vg = ctx.createGain(); vg.gain.value = 6; vib.connect(vg).connect(o.frequency); vib.start(t); vib.stop(t + 2.6);
        g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.09 * v, t + 0.4); g.gain.linearRampToValueAtTime(0.07 * v, t + 1.9); g.gain.linearRampToValueAtTime(0.0001, t + 2.5);
        o.connect(g).connect(master); o.start(t); o.stop(t + 2.6); break;
      }
    }
  }

  // continuous beds: called every frame with what the camera hears
  let crackleT = 0;
  let birdT = 2, townT = 8, humNode = null, humGain = null;
  function ambience(dt, { alt, night: isNight, fireDist, fireLit, rain: wet = 0, storm = false, town = 0 }) {
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const w = clamp(0.04 + Math.log10(Math.max(2, alt)) * 0.05, 0.03, 0.22);
    windGain.gain.setTargetAtTime(muted ? 0 : w, t, 0.6);
    windFilter.frequency.setTargetAtTime(280 + Math.sin(t * 0.13) * 120 + Math.sin(t * 0.37) * 60, t, 0.5);
    nightGain.gain.setTargetAtTime(muted || !isNight || alt > 600 ? 0 : 0.012 * clamp(1 - alt / 600, 0, 1), t, 1.2);
    rainGain.gain.setTargetAtTime(muted ? 0 : wet * 0.05 * clamp(1 - alt / 900, 0, 1), t, 0.8);
    if (storm) { thunderT -= dt; if (thunderT <= 0) { thunderT = 12 + Math.random() * 25; burst(t + 0.02, { freq: 70 + Math.random() * 40, q: 0.7, peak: 0.5 * clamp(1 - alt / 1500, 0.2, 1), d: 2.2 }); } }
    const fv = fireLit ? clamp(1 / (1 + fireDist / 3), 0, 1) : 0;
    fireGain.gain.setTargetAtTime(muted ? 0 : fv * 0.06, t, 0.3);
    crackleT -= dt;
    if (fv > 0.05 && crackleT <= 0) { crackleT = 0.05 + Math.random() * 0.35; burst(t + 0.01, { freq: 2000 + Math.random() * 3000, q: 2, peak: 0.25 * fv, d: 0.015 }); }
    if (muted) return;
    // birds by day, close to the ground and out of the rain
    const near = clamp(1 - alt / 220, 0, 1);
    birdT -= dt;
    if (birdT <= 0) {
      birdT = 1.5 + Math.random() * 4.5;
      if (!isNight && wet < 0.5 && near > 0.05) {
        const f = 2400 + Math.random() * 2200, n = 2 + Math.floor(Math.random() * 4), gap = 0.07 + Math.random() * 0.06;
        for (let i = 0; i < n; i++) tone(t + i * gap, { f0: f * (1 + (Math.random() - 0.3) * 0.2), f1: f * (0.8 + Math.random() * 0.5), type: 'sine', peak: 0.012 * near, a: 0.005, d: 0.06 });
      }
    }
    // a settled town: work sounds from Classical on, a steam whistle from the Industrial Age, a low hum of machines
    const townNear = clamp(1 - fireDist / 500, 0, 1) * clamp(1 - alt / 500, 0, 1);
    townT -= dt;
    if (townT <= 0) {
      townT = 4 + Math.random() * 9;
      if (town >= 3 && townNear > 0.05 && !isNight) {
        if (town >= 5 && Math.random() < 0.15) { tone(t, { f0: 740, f1: 720, type: 'triangle', peak: 0.03 * townNear, a: 0.15, d: 1.3 }); tone(t, { f0: 932, f1: 905, type: 'triangle', peak: 0.02 * townNear, a: 0.15, d: 1.3 }); }
        else { const n = 2 + Math.floor(Math.random() * 4); for (let i = 0; i < n; i++) burst(t + i * 0.45, { freq: 1500 + Math.random() * 600, q: 6, peak: 0.07 * townNear, d: 0.05 }); }
      }
    }
    if (town >= 5 && !humNode) {
      humNode = ctx.createOscillator(); humNode.type = 'sawtooth'; humNode.frequency.value = 55;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 180;
      humGain = ctx.createGain(); humGain.gain.value = 0; humNode.connect(lp).connect(humGain).connect(master); humNode.start();
    }
    if (humGain) humGain.gain.setTargetAtTime(town >= 5 ? 0.012 * townNear : 0, t, 1);
  }

  function setVolume(v) { volume = clamp(v, 0, 1); muted = volume === 0; if (master) master.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.05); }
  function suspend() { if (ctx && ctx.state === 'running') ctx.suspend(); }
  function resume() { if (ctx && ctx.state === 'suspended') ctx.resume(); }
  return { start, play, ambience, setVolume, suspend, resume, get running() { return !!ctx && ctx.state === 'running'; } };
}
