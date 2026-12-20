/* Encore DJ analysis: tempo + beat grid, downbeats, phrases, key, energy and three-band waveforms.
   Pure functions over Float32Arrays, so the same code runs in the analysis worker and under Node for tests.
   Everything assumes a steady tempo (true for nearly all produced music); the grid can be nudged by hand. */

export const ANALYSIS_VERSION = 3;
const SR = 11025;          // analysis rate: plenty for rhythm, key up to ~4 kHz and the waveform colours
const HOP = 128;           // ~11.6 ms per onset frame
const N = 1024;            // onset/waveform frame
const KEY_N = 4096;        // key frame (~2.7 Hz per bin)
export const ENV_RATE = SR / HOP;
const FRAME_LAG = 0.073; // seconds from a frame's index time to the onset it reports (measured on clicks and kicks)

/* ---------- small DSP helpers ---------- */

function fftInPlace(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
        const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
      }
    }
  }
}

function hann(n) {
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  return w;
}

// Mono, low-passed and decimated to ~SR. channels: Float32Array[] at rate `rate`.
export function toAnalysisRate(channels, rate) {
  const step = Math.max(1, Math.round(rate / SR));
  const len = Math.floor(channels[0].length / step);
  const out = new Float32Array(len);
  const nc = channels.length;
  for (let i = 0; i < len; i++) {
    let s = 0;
    const o = i * step;
    for (let c = 0; c < nc; c++) {
      const ch = channels[c];
      for (let k = 0; k < step; k++) s += ch[o + k] || 0;
    }
    out[i] = s / (step * nc);
  }
  return { data: out, rate: rate / step };
}

/* ---------- onset envelope + band energies ---------- */

function spectralFrames(x, rate) {
  const frames = Math.max(1, Math.floor((x.length - N) / HOP) + 1);
  const win = hann(N);
  const re = new Float64Array(N), im = new Float64Array(N);
  const binHz = rate / N;
  const lowTop = Math.round(180 / binHz), midTop = Math.round(2200 / binHz), half = N / 2;
  const flux = new Float32Array(frames), lowFlux = new Float32Array(frames);
  const low = new Float32Array(frames), mid = new Float32Array(frames), high = new Float32Array(frames);
  let prev = new Float32Array(half), cur = new Float32Array(half);
  for (let f = 0; f < frames; f++) {
    const o = f * HOP;
    for (let i = 0; i < N; i++) { re[i] = (x[o + i] || 0) * win[i]; im[i] = 0; }
    fftInPlace(re, im);
    let fl = 0, lf = 0, el = 0, em = 0, eh = 0;
    for (let k = 1; k < half; k++) {
      const p = re[k] * re[k] + im[k] * im[k];
      const m = Math.log1p(100 * Math.sqrt(p));
      cur[k] = m;
      const d = m - prev[k];
      if (d > 0) { fl += d; if (k <= lowTop) lf += d; }
      if (k <= lowTop) el += p; else if (k <= midTop) em += p; else eh += p;
    }
    flux[f] = fl; lowFlux[f] = lf;
    low[f] = Math.sqrt(el); mid[f] = Math.sqrt(em); high[f] = Math.sqrt(eh);
    const t = prev; prev = cur; cur = t;
  }
  return { flux, lowFlux, low, mid, high };
}

// Remove the slow trend and keep the rises, so the envelope is just "how much new sound starts here".
function whiten(env) {
  const n = env.length, out = new Float32Array(n), w = 16;
  let acc = 0;
  const q = [];
  for (let i = 0; i < n + w; i++) {
    if (i < n) { acc += env[i]; q.push(env[i]); }
    if (q.length > 2 * w + 1) acc -= q.shift();
    const c = i - w;
    if (c >= 0 && c < n) out[c] = Math.max(0, env[c] - acc / q.length);
  }
  let max = 0;
  for (let i = 0; i < n; i++) if (out[i] > max) max = out[i];
  if (max > 0) for (let i = 0; i < n; i++) out[i] /= max;
  return out;
}

// Gaussian blur (sigma in frames): onset peaks are a frame or two wide; folding needs them a little wider.
function blur(env, sigma = 1.5) {
  const r = Math.ceil(sigma * 3), k = [];
  let ks = 0;
  for (let i = -r; i <= r; i++) { const v = Math.exp(-0.5 * (i / sigma) ** 2); k.push(v); ks += v; }
  const out = new Float32Array(env.length);
  for (let i = 0; i < env.length; i++) {
    let s = 0;
    for (let j = -r; j <= r; j++) s += (env[i + j] || 0) * k[j + r];
    out[i] = s / ks;
  }
  return out;
}

function sampleAt(env, pos) {
  const i = Math.floor(pos);
  if (i < 0 || i + 1 >= env.length) return 0;
  const f = pos - i;
  return env[i] * (1 - f) + env[i + 1] * f;
}

/* ---------- tempo ---------- */

// Score of a beat period (in frames) and the best phase, by folding the envelope on that period.
function foldScore(env, period, phases = 0) {
  phases = phases || Math.ceil(period * 2);
  let best = 0, bestPhase = 0;
  const beats = Math.floor((env.length - 1) / period);
  for (let p = 0; p < phases; p++) {
    const ph = (p / phases) * period;
    let s = 0;
    for (let k = 0; k < beats; k++) s += sampleAt(env, ph + k * period);
    if (s > best) { best = s; bestPhase = ph; }
  }
  return { score: beats ? best / beats : 0, phase: bestPhase };
}

function autocorrTempo(env, minBpm, maxBpm) {
  const minLag = Math.floor((60 / maxBpm) * ENV_RATE), maxLag = Math.ceil((60 / minBpm) * ENV_RATE);
  const n = env.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += env[i];
  mean /= n;
  const ac = new Float32Array(maxLag * 2 + 2);
  for (let lag = 1; lag < ac.length; lag++) {
    let s = 0;
    for (let i = 0; i + lag < n; i++) s += (env[i] - mean) * (env[i + lag] - mean);
    ac[lag] = s / (n - lag);
  }
  // A beat period is supported by its multiples too (bars), and weighted gently toward 120 BPM.
  const cands = [];
  for (let lag = minLag; lag <= maxLag; lag++) {
    let s = ac[lag] + 0.5 * (ac[lag * 2] || 0) + 0.25 * (ac[lag * 4] || ac[lag * 2] || 0);
    const bpm = (60 * ENV_RATE) / lag;
    const w = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120) / 1.0, 2));
    cands.push({ lag, s: s * (0.6 + 0.4 * w) });
  }
  cands.sort((a, b) => b.s - a.s);
  return cands.slice(0, 6).map((c) => (60 * ENV_RATE) / c.lag);
}

export function detectTempo(env, { hintBpm = null, min = 68, max = 182 } = {}) {
  const coarse = autocorrTempo(env, min, max);
  let best = null;
  for (const c of coarse) {
    for (let d = -1.2; d <= 1.2; d += 0.1) {
      const bpm = c + d;
      if (bpm < min || bpm > max) continue;
      const r = foldScore(env, (60 * ENV_RATE) / bpm);
      if (!best || r.score > best.score) best = { bpm, ...r };
    }
  }
  if (!best) return null;
  // Fine pass to 0.005 BPM, which keeps a 5 minute track within ~10 ms of its grid at the end.
  let fine = best;
  for (let d = -0.12; d <= 0.12; d += 0.005) {
    const bpm = best.bpm + d;
    const r = foldScore(env, (60 * ENV_RATE) / bpm);
    if (r.score > fine.score) fine = { bpm, ...r };
  }
  // Produced music sits on whole (or half) BPMs; snap when it costs almost nothing.
  for (const snap of [Math.round(fine.bpm), Math.round(fine.bpm * 2) / 2]) {
    const r = foldScore(env, (60 * ENV_RATE) / snap);
    if (r.score >= fine.score * 0.985) { fine = { bpm: snap, ...r }; break; }
  }
  // Octave: half/double time by the metadata hint if there is one, else keep into the DJ range 85-175.
  let bpm = fine.bpm;
  if (hintBpm) {
    for (const m of [0.5, 2, 2 / 3, 1.5]) if (Math.abs(bpm * m - hintBpm) / hintBpm < 0.03) bpm *= m;
  }
  // Without a hint, prefer double time below 90 BPM when every beat is as strong as every other one.
  const doubleScore = foldScore(env, (60 * ENV_RATE) / (bpm * 2)).score;
  if (!hintBpm && bpm < 90 && bpm * 2 <= max && doubleScore >= fine.score * (bpm < 78 ? 0.6 : 0.88)) bpm *= 2;
  if (bpm !== fine.bpm) {
    const r = foldScore(env, (60 * ENV_RATE) / bpm);
    fine = { bpm, ...r };
  }
  return { bpm: fine.bpm, firstBeat: fine.phase / ENV_RATE + FRAME_LAG, confidence: Math.min(1, fine.score * 2) };
}

/* ---------- downbeats + phrases + energy ---------- */

function beatTimes(bpm, firstBeat, duration) {
  const p = 60 / bpm;
  let t = firstBeat;
  while (t - p >= 0) t -= p;
  const out = [];
  for (; t < duration; t += p) out.push(t);
  return out;
}

function meanAround(env, t, halfFrames = 3) {
  const c = (t - FRAME_LAG) * ENV_RATE;
  let s = 0;
  for (let k = -halfFrames; k <= halfFrames; k++) s += sampleAt(env, c + k);
  return s / (2 * halfFrames + 1);
}

function downbeatOffset(beats, lowEnv, chromaNov) {
  const score = [0, 0, 0, 0];
  for (let i = 0; i < beats.length; i++) {
    score[i % 4] += meanAround(lowEnv, beats[i], 2) + 1.5 * (chromaNov ? meanAround(chromaNov, beats[i], 6) : 0);
  }
  let best = 0;
  for (let k = 1; k < 4; k++) if (score[k] > score[best]) best = k;
  return best;
}

function energyPerBar(rms, beats, start) {
  const bars = [];
  for (let b = start; b + 4 <= beats.length; b += 4) {
    const t0 = beats[b], t1 = beats[b + 4] ?? t0 + 2;
    const i0 = Math.max(0, Math.floor((t0 - FRAME_LAG) * ENV_RATE)), i1 = Math.max(i0 + 1, Math.floor((t1 - FRAME_LAG) * ENV_RATE));
    let s = 0;
    for (let i = i0; i < i1 && i < rms.length; i++) s += rms[i];
    bars.push({ beat: b, t: t0, e: s / (i1 - i0) });
  }
  return bars;
}

function phrasesFrom(bars) {
  if (!bars.length) return { phraseOffset: 0, sections: [] };
  const db = bars.map((b) => 20 * Math.log10(b.e + 1e-6));
  // Which bar inside 8 do phrases start on: the one where energy changes most, across the song.
  let bestOff = 0, bestScore = -1;
  for (let o = 0; o < 8; o++) {
    let s = 0;
    for (let i = o; i < db.length; i += 8) if (i > 0) s += Math.abs(db[i] - db[i - 1]);
    if (s > bestScore) { bestScore = s; bestOff = o; }
  }
  const sorted = [...db].sort((a, b) => a - b);
  const loud = sorted[Math.floor(sorted.length * 0.8)] || 0;
  const sections = [];
  for (let i = bestOff; i < bars.length; i += 8) {
    const seg = db.slice(i, i + 8);
    const avg = seg.reduce((a, b) => a + b, 0) / Math.max(1, seg.length);
    const prevAvg = i >= 8 ? db.slice(i - 8, i).reduce((a, b) => a + b, 0) / 8 : avg - 6;
    sections.push({ beat: bars[i].beat, t: bars[i].t, level: Math.max(0, Math.min(1, 1 + (avg - loud) / 18)), jump: avg - prevAvg });
  }
  return { phraseOffset: bestOff, sections };
}

/* ---------- key ---------- */

const PITCH = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
// Ibrahim Sha'ath's KeyFinder profiles (tuned on popular and electronic music).
const MAJOR = [7.24, 3.50, 3.58, 2.85, 5.82, 4.56, 2.45, 6.99, 3.39, 4.56, 4.07, 4.46];
const MINOR = [7.00, 3.14, 4.36, 5.41, 3.68, 4.08, 4.02, 6.20, 4.19, 4.81, 6.39, 3.55];

function pearson(a, b) {
  const n = a.length;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let num = 0, da = 0, dbb = 0;
  for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; num += x * y; da += x * x; dbb += y * y; }
  return num / Math.sqrt(da * dbb || 1);
}

function chromaFrames(x, rate) {
  const hop = KEY_N / 2;
  const frames = Math.max(1, Math.floor((x.length - KEY_N) / hop) + 1);
  const win = hann(KEY_N);
  const re = new Float64Array(KEY_N), im = new Float64Array(KEY_N);
  const binHz = rate / KEY_N;
  const kLo = Math.ceil(60 / binHz), kHi = Math.min(KEY_N / 2 - 1, Math.floor(Math.min(4000, rate / 2 - 100) / binHz));
  const pc = new Int8Array(KEY_N / 2), weight = new Float32Array(KEY_N / 2);
  const mags = new Float32Array(KEY_N / 2);
  for (let k = kLo; k <= kHi; k++) {
    const midi = 69 + 12 * Math.log2((k * binHz) / 440);
    const r = Math.round(midi);
    pc[k] = ((r % 12) + 12) % 12;
    // Bins between two semitones count less; the bass register (which names the tonic) counts more.
    weight[k] = Math.max(0, 1 - 2 * Math.abs(midi - r)) * (k * binHz < 260 ? 2 : 1);
  }
  const out = [];
  for (let f = 0; f < frames; f++) {
    const o = f * hop;
    for (let i = 0; i < KEY_N; i++) { re[i] = (x[o + i] || 0) * win[i]; im[i] = 0; }
    fftInPlace(re, im);
    const c = new Float32Array(12);
    for (let k = kLo - 8; k <= kHi + 8; k++) mags[k] = Math.hypot(re[k], im[k]);
    // Keep clear spectral peaks only (well above their neighbourhood): tones stay, drum noise mostly goes.
    for (let k = kLo + 1; k < kHi; k++) {
      const m = mags[k];
      if (!(m > mags[k - 1] && m > mags[k + 1])) continue;
      let nb = 0;
      for (let j = -8; j <= 8; j++) nb += mags[k + j];
      if (m < 3 * (nb / 17)) continue;
      c[pc[k]] += Math.sqrt(m) * weight[k];
    }
    out.push(c);
  }
  return { frames: out, rate: rate / hop };
}

export function detectKey(x, rate) {
  const { frames, rate: fr } = chromaFrames(x, rate);
  const total = new Float32Array(12);
  for (const c of frames) {
    let s = 0;
    for (let i = 0; i < 12; i++) s += c[i];
    if (s <= 0) continue;
    for (let i = 0; i < 12; i++) total[i] += c[i] / s;
  }
  let best = null, second = -2;
  for (let tonic = 0; tonic < 12; tonic++) {
    for (const [mode, prof] of [['major', MAJOR], ['minor', MINOR]]) {
      const rot = prof.map((_, i) => prof[(i - tonic + 12) % 12]);
      const r = pearson(total, rot);
      if (!best || r > best.r) { if (best) second = Math.max(second, best.r); best = { tonic, mode, r }; }
      else if (r > second) second = r;
    }
  }
  // Chroma change over time, for downbeats (chords tend to change on the one).
  const nov = new Float32Array(frames.length);
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i], b = frames[i - 1];
    let d = 0, sa = 0, sb = 0;
    for (let k = 0; k < 12; k++) { sa += a[k]; sb += b[k]; }
    for (let k = 0; k < 12; k++) d += Math.abs(a[k] / (sa || 1) - b[k] / (sb || 1));
    nov[i] = d;
  }
  return { tonic: best.tonic, mode: best.mode, confidence: Math.max(0, Math.min(1, (best.r - second) * 8 + best.r * 0.3)), novelty: nov, noveltyRate: fr };
}

export function keyName(tonic, mode) { return `${PITCH[tonic]} ${mode}`; }

/* ---------- waveform ---------- */

function waveform(low, mid, high) {
  const n = low.length;
  const norm = (a) => {
    const s = [...a].sort((x, y) => x - y);
    const ref = s[Math.floor(s.length * 0.98)] || 1;
    const o = new Uint8Array(n);
    for (let i = 0; i < n; i++) o[i] = Math.min(255, Math.round(255 * Math.sqrt(a[i] / ref)));
    return o;
  };
  return { rate: ENV_RATE, low: norm(low), mid: norm(mid), high: norm(high) };
}

/* ---------- everything ---------- */

/* rhythm: mono samples for beats (the drums stem when there is one), tonal: mono samples for key (bass + other
   stems, or the mix); both at `rate` (use toAnalysisRate). hint: { bpm } from the song's metadata. */
export function analyze({ rhythm, tonal, full, rate, hint = {} }) {
  const fullSpec = spectralFrames(full || rhythm, rate);
  const rSpec = rhythm === full ? fullSpec : spectralFrames(rhythm, rate);
  const env = whiten(rSpec.flux);
  const lowEnv = whiten(rSpec.lowFlux);
  const duration = (full || rhythm).length / rate;
  const tempo = detectTempo(blur(env), { hintBpm: hint.bpm || null }) || { bpm: 120, firstBeat: 0, confidence: 0 };
  const key = detectKey(tonal || full || rhythm, rate);
  // Resample chroma novelty onto the envelope rate for the downbeat search.
  const nov = new Float32Array(env.length);
  for (let i = 0; i < nov.length; i++) nov[i] = key.novelty[Math.min(key.novelty.length - 1, Math.floor((i / ENV_RATE) * key.noveltyRate))] || 0;
  let nmax = 0;
  for (const v of nov) if (v > nmax) nmax = v;
  if (nmax) for (let i = 0; i < nov.length; i++) nov[i] /= nmax;

  const beats = beatTimes(tempo.bpm, tempo.firstBeat, duration);
  const down = downbeatOffset(beats, lowEnv, nov);
  const rms = new Float32Array(fullSpec.low.length);
  for (let i = 0; i < rms.length; i++) rms[i] = fullSpec.low[i] + fullSpec.mid[i] + 0.5 * fullSpec.high[i];
  const bars = energyPerBar(rms, beats, down);
  const { phraseOffset, sections } = phrasesFrom(bars);
  const anchor = beats[down + phraseOffset * 4] ?? beats[down] ?? tempo.firstBeat;

  // Suggested mix points. In: the first phrase (within the first 32 bars). Out: where the transition starts on
  // the way out, the last phrase that leaves at least 8 bars, preferring one just before the outro drops.
  const period = 60 / tempo.bpm;
  const mixIn = sections.length && sections[0].t < 128 * period ? sections[0].t : (beats[down] ?? 0);
  let mixOut = Math.max(0, duration - 32 * period);
  let fallback = null;
  for (let i = sections.length - 1; i >= 0; i--) {
    const left = (duration - sections[i].t) / period;
    if (left < 32) continue;
    if (fallback == null) fallback = sections[i].t;
    const next = sections[i + 1];
    if (left <= 128 && next && next.jump < -2) { mixOut = sections[i].t; fallback = null; break; }
    if (left > 128) break;
  }
  if (fallback != null) mixOut = fallback;
  return {
    v: ANALYSIS_VERSION,
    duration,
    bpm: Math.round(tempo.bpm * 1000) / 1000,
    // The grid: a beat at `grid` seconds, every 60/bpm; downbeat (beat 1 of a bar) and phrase (bar 1 of 8) too.
    grid: beats[0],
    downbeat: beats[down] ?? beats[0],
    phrase: anchor,
    beatConfidence: tempo.confidence,
    key: { tonic: key.tonic, mode: key.mode, name: keyName(key.tonic, key.mode), confidence: key.confidence },
    sections: sections.map((s) => ({ t: Math.round(s.t * 1000) / 1000, level: Math.round(s.level * 100) / 100, jump: Math.round(s.jump * 10) / 10 })),
    mixIn: Math.max(0, mixIn),
    mixOut: Math.max(0, mixOut),
    wave: waveform(fullSpec.low, fullSpec.mid, fullSpec.high),
  };
}
