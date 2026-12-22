/* Encore DJ analysis: tempo + beat grid, downbeats, phrases, key, energy and three-band waveforms.
   Pure functions over Float32Arrays, so the same code runs in the analysis worker and under Node for tests.
   Everything assumes a steady tempo (true for nearly all produced music); the grid can be nudged by hand. */

export const ANALYSIS_VERSION = 6;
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

/* Tempo. env: onset envelope (all rises), low: kick-band rises (both blurred, at ENV_RATE).
   1. Scan every tempo 68-182 BPM by folding the envelope (how much onset lands on one phase of that period).
   2. Metrical level: among the half/double/two-thirds relatives of the best, the beat is the level whose every
      beat has a kick (low-band fold), leaning to 120 when it's close. A metadata hint decides outright.
   3. Fine pass to 0.005 BPM and snap to whole/half BPMs when that costs nothing. */
export function detectTempo(env, { low = env, hintBpm = null, min = 68, max = 182 } = {}) {
  const per = (bpm) => (60 * ENV_RATE) / bpm;
  const mixEnv = new Float32Array(env.length);
  for (let i = 0; i < env.length; i++) mixEnv[i] = env[i] + 1.5 * low[i];
  let best = null;
  for (let bpm = min; bpm <= max; bpm += 0.25) {
    const r = foldScore(mixEnv, per(bpm));
    const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120) / 1.2, 2));
    const sc = r.score * (0.75 + 0.25 * prior);
    if (!best || sc > best.sc) best = { bpm, sc, ...r };
  }
  if (!best) return null;
  const refine = (bpm0, span, step) => {
    let f = null;
    for (let d = -span; d <= span + 1e-9; d += step) {
      const bpm = bpm0 + d;
      if (bpm < 40 || bpm > 240) continue;
      const r = foldScore(mixEnv, per(bpm));
      if (!f || r.score > f.score) f = { bpm, ...r };
    }
    return f;
  };
  let fine = refine(best.bpm, 0.3, 0.01);
  fine = refine(fine.bpm, 0.02, 0.002);
  // Metrical level.
  const lowScore = (bpm) => foldScore(low, per(bpm)).score;
  let bpm = fine.bpm;
  if (hintBpm) {
    for (const m of [0.5, 2, 2 / 3, 1.5, 0.75, 4 / 3]) if (Math.abs(bpm * m - hintBpm) / hintBpm < 0.03) bpm *= m;
  } else {
    // Double when the in-between beats carry kicks as strongly (drum & bass, fast house counted in half).
    if (bpm * 2 <= max && lowScore(bpm * 2) >= 0.82 * lowScore(bpm)) bpm *= 2;
    // Halve when only every other "beat" has a kick and the result is still a normal tempo.
    else if (bpm / 2 >= 70 && bpm > 150 && lowScore(bpm / 2) > 1.6 * lowScore(bpm)) bpm /= 2;
    // A 4:3 or 3:4 slip (triplet feel): take the relative whose beats carry more kick.
    for (const m of [0.75, 4 / 3]) {
      const alt = bpm * m;
      if (alt >= min && alt <= max && lowScore(alt) > 1.25 * lowScore(bpm)) { bpm = alt; break; }
    }
  }
  if (Math.abs(bpm - fine.bpm) > 0.01) fine = refine(bpm, 0.05, 0.002);
  for (const snap of [Math.round(fine.bpm), Math.round(fine.bpm * 2) / 2]) {
    const r = foldScore(mixEnv, per(snap));
    if (r.score >= fine.score * 0.985) { fine = { bpm: snap, ...r }; break; }
  }
  return { bpm: fine.bpm, firstBeat: fine.phase / ENV_RATE + FRAME_LAG, confidence: Math.min(1, fine.score * 2) };
}

/* Beat tracking by dynamic programming (Ellis 2007): each beat is placed where onsets are strong while keeping
   close to the tempo. Follows a live drummer's drift; on a steady track it lands on the fixed grid. Returns beat
   times in seconds. */
function trackBeats(env, bpm, duration, tightness = 90) {
  const n = env.length, tau = (60 * ENV_RATE) / bpm;
  const score = new Float32Array(n), back = new Int32Array(n).fill(-1);
  const lo = Math.round(tau * 0.6), hi = Math.round(tau * 1.6);
  for (let t = 0; t < n; t++) {
    let bestV = -1e9, bestJ = -1;
    for (let d = lo; d <= hi && t - d >= 0; d++) {
      const pen = Math.log(d / tau);
      const v = score[t - d] - tightness * pen * pen;
      if (v > bestV) { bestV = v; bestJ = t - d; }
    }
    score[t] = env[t] + (bestJ >= 0 ? Math.max(0, bestV) : 0);
    back[t] = bestV > 0 ? bestJ : -1;
  }
  // Start from the best-scoring frame in the last beat and walk back.
  let t = n - 1, bestV = -1;
  for (let k = Math.max(0, n - 1 - Math.round(tau)); k < n; k++) if (score[k] > bestV) { bestV = score[k]; t = k; }
  const out = [];
  while (t >= 0) { out.push(t / ENV_RATE + FRAME_LAG); t = back[t]; }
  out.reverse();
  return out.filter((x) => x >= 0 && x < duration);
}

// How far tracked beats stray from the steady grid (seconds, after fitting the grid's phase): the drift.
function gridDeviation(tracked, bpm, firstBeat) {
  const p = 60 / bpm;
  let devs = [];
  for (const b of tracked) { const k = Math.round((b - firstBeat) / p); devs.push(b - (firstBeat + k * p)); }
  devs.sort((x, y) => x - y);
  const med = devs[Math.floor(devs.length / 2)] || 0;
  devs = devs.map((d) => Math.abs(d - med)).sort((x, y) => x - y);
  return { p90: devs[Math.floor(devs.length * 0.9)] || 0, offset: med };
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
  const scores = [];
  for (let tonic = 0; tonic < 12; tonic++) {
    for (const [mode, prof] of [['major', MAJOR], ['minor', MINOR]]) {
      const rot = prof.map((_, i) => prof[(i - tonic + 12) % 12]);
      const r = pearson(total, rot);
      scores.push({ tonic, mode, r });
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
  return { tonic: best.tonic, mode: best.mode, r: best.r, scores, confidence: Math.max(0, Math.min(1, (best.r - second) * 8 + best.r * 0.3)), novelty: nov, noveltyRate: fr };
}

/* The bass note at the start of each phrase (and each 4-bar half), as a pitch-class histogram. Songs land on
   their home chord at phrase starts far more than anywhere else, which tells a key from its relative. */
function phraseBass(x, rate, times) {
  const N2 = 8192, win = hann(N2), re = new Float64Array(N2), im = new Float64Array(N2);
  const binHz = rate / N2, hist = new Float32Array(12);
  const k0 = Math.ceil(38 / binHz), k1 = Math.floor(270 / binHz);
  for (const [t, w] of times) {
    const o = Math.max(0, Math.floor(t * rate) - 256);
    if (o + N2 > x.length) continue;
    for (let i = 0; i < N2; i++) { re[i] = x[o + i] * win[i]; im[i] = 0; }
    fftInPlace(re, im);
    const pc = new Float32Array(12);
    for (let k = k0 + 1; k < k1; k++) {
      const m = Math.hypot(re[k], im[k]);
      if (m <= Math.hypot(re[k - 1], im[k - 1]) || m <= Math.hypot(re[k + 1], im[k + 1])) continue;
      const midi = 69 + 12 * Math.log2((k * binHz) / 440);
      pc[((Math.round(midi) % 12) + 12) % 12] += m;
    }
    let top = 0;
    for (let i = 1; i < 12; i++) if (pc[i] > pc[top]) top = i;
    if (pc[top] > 0) hist[top] += w;
  }
  const mx = Math.max(...hist);
  if (mx > 0) for (let i = 0; i < 12; i++) hist[i] /= mx;
  return hist;
}

// Integrated loudness, roughly as LUFS does it: 400 ms blocks, quiet blocks gated out. dBFS of the mix.
function loudness(x, rate) {
  const blk = Math.floor(rate * 0.4), e = [];
  for (let o = 0; o + blk <= x.length; o += Math.floor(blk / 4)) { let s = 0; for (let i = o; i < o + blk; i += 2) s += x[i] * x[i]; e.push(s / (blk / 2)); }
  const db = (v) => 10 * Math.log10(v + 1e-12);
  let g = e.filter((v) => db(v) > -60);
  if (!g.length) return -60;
  const mean = g.reduce((a, b) => a + b, 0) / g.length;
  g = g.filter((v) => db(v) > db(mean) - 10);
  return Math.round(db(g.reduce((a, b) => a + b, 0) / Math.max(1, g.length)) * 10) / 10;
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
export function analyze({ rhythm, tonal, full, vocal = null, rate, hint = {}, fullScale = 1 }) {
  const fullSpec = spectralFrames(full || rhythm, rate);
  const rSpec = rhythm === full ? fullSpec : spectralFrames(rhythm, rate);
  const env = whiten(rSpec.flux);
  const lowEnv = whiten(rSpec.lowFlux);
  const duration = (full || rhythm).length / rate;
  const tempo = detectTempo(blur(env), { low: blur(lowEnv), hintBpm: hint.bpm || null }) || { bpm: 120, firstBeat: 0, confidence: 0 };
  const key = detectKey(tonal || full || rhythm, rate);
  // Resample chroma novelty onto the envelope rate for the downbeat search.
  const nov = new Float32Array(env.length);
  for (let i = 0; i < nov.length; i++) nov[i] = key.novelty[Math.min(key.novelty.length - 1, Math.floor((i / ENV_RATE) * key.noveltyRate))] || 0;
  let nmax = 0;
  for (const v of nov) if (v > nmax) nmax = v;
  if (nmax) for (let i = 0; i < nov.length; i++) nov[i] /= nmax;

  // Beats: the steady grid, unless the tracked beats wander off it (a live drummer), then the tracked beats.
  const comb = new Float32Array(env.length);
  for (let i = 0; i < env.length; i++) comb[i] = env[i] + 1.5 * lowEnv[i];
  const tracked = trackBeats(blur(comb, 1.2), tempo.bpm, duration);
  const dev = gridDeviation(tracked, tempo.bpm, tempo.firstBeat);
  const drifting = dev.p90 > 0.03 && tracked.length > 16;
  const beats = drifting ? tracked : beatTimes(tempo.bpm, tempo.firstBeat, duration);
  const down = downbeatOffset(beats, lowEnv, nov);
  const rms = new Float32Array(fullSpec.low.length);
  for (let i = 0; i < rms.length; i++) rms[i] = fullSpec.low[i] + fullSpec.mid[i] + 0.5 * fullSpec.high[i];
  const bars = energyPerBar(rms, beats, down);
  const { phraseOffset, sections } = phrasesFrom(bars);
  const anchor = beats[down + phraseOffset * 4] ?? beats[down] ?? tempo.firstBeat;

  // Vocals per phrase (from the vocal stem), 0..1.
  if (vocal) {
    const blk = Math.floor(rate * 0.1), v = [];
    for (let o = 0; o + blk <= vocal.length; o += blk) { let q = 0; for (let i = o; i < o + blk; i += 2) q += vocal[i] * vocal[i]; v.push(Math.sqrt(q / (blk / 2))); }
    const ref = [...v].sort((a, b) => a - b)[Math.floor(v.length * 0.9)] || 1;
    sections.forEach((sec, i) => {
      const t1 = sections[i + 1]?.t ?? duration;
      const a0 = Math.floor(sec.t * 10), a1 = Math.max(a0 + 1, Math.floor(t1 * 10));
      let on = 0;
      for (let k = a0; k < a1 && k < v.length; k++) if (v[k] > ref * 0.2) on++;
      sec.vocal = on / (a1 - a0);
    });
  }

  // Key: the profile match, then the phrase-start bass picks between close candidates (relative, fourth, fifth).
  const bassHist = phraseBass(tonal || full, rate, sections.flatMap((sec, i) => {
    const t1 = sections[i + 1]?.t;
    const half = t1 != null ? sec.t + (t1 - sec.t) / 2 : null;
    return half != null ? [[sec.t, 1], [half, 0.5]] : [[sec.t, 1]];
  }));
  const ranked = key.scores.map((c) => ({ ...c, sc: c.r + 0.22 * bassHist[c.tonic] })).sort((x, y) => y.sc - x.sc);
  const keyPick = ranked[0];
  // Confidence: how clearly it beats the runner-up, and whether the phrase-start bass agrees.
  const keyConf = Math.max(0, Math.min(1, (keyPick.sc - ranked[1].sc) * 3 + 0.3 * bassHist[keyPick.tonic] + 0.1 * Math.max(0, keyPick.r)));

  // Mix points. In: the first downbeat where the song has really started (past silence or a spoken intro).
  // Out: where the outro starts (after the last sung phrase, or where energy drops for good), early enough that
  // a full transition fits before the end.
  const period = 60 / tempo.bpm, bar = 4 * period;
  const firstReal = sections.findIndex((x) => x.level > 0.2);
  const mixIn = firstReal > 0 ? sections[firstReal].t : (beats[down] ?? 0);
  let lastMain = -1;
  sections.forEach((x, i) => { if ((x.vocal ?? 0) > 0.25 || x.level > 0.72) lastMain = i; });
  let outro = lastMain >= 0 && sections[lastMain + 1] ? sections[lastMain + 1].t : duration - 16 * bar;
  // Leave at least 8 bars after the mix starts; if the outro is shorter, start a phrase earlier.
  while (duration - outro < 8 * bar && outro > bar) outro -= 8 * bar;
  const mixOut = Math.max(mixIn + 8 * bar, Math.min(outro, duration - 8 * bar));
  const introBars = Math.round(((sections.find((x) => (x.vocal ?? 0) > 0.25 || x.level > 0.72)?.t ?? mixIn) - mixIn) / bar);
  const outroBars = Math.max(0, Math.round((duration - mixOut) / bar));
  const r3 = (x) => Math.round(x * 1000) / 1000;
  const lows = energyPerBar(fullSpec.low, beats, down);
  const peakBass = Math.max(1e-6, ...lows.map(x => x.e));
  const loops = [];
  for (const [i, sec] of sections.entries()) {
    const j = (sec.beat - down) / 4;
    const bass = lows.slice(j, j + 8);
    sec.bass = r3(bass.reduce((v, x) => v + x.e, 0) / (peakBass * Math.max(1, bass.length)));
    sec.kind = i === 0 ? 'intro' : sec.level > 0.7 && sec.jump > 3 && sec.bass > 0.25 ? 'drop'
      : sec.level < 0.6 || sec.jump < -4 ? 'breakdown' : 'phrase';
    sec.confidence = r3(Math.min(1, Math.abs(sec.jump) / 8 + tempo.confidence * 0.4));
    if (drifting || sec.vocal == null || sec.vocal > 0.1 || sec.level < 0.65) continue;
    for (const k of [j, j + 4]) {
      if (!bars[k + 4]) continue;
      const energy = bars.slice(k, k + 4).map(x => x.e);
      const confidence = tempo.confidence * Math.min(...energy) / Math.max(...energy, 1e-6);
      if (confidence > 0.7) loops.push({ start: bars[k].t, end: bars[k + 4].t, confidence: r3(confidence) });
    }
  }
  return {
    loops, confidence: { grid: tempo.confidence, key: keyConf, vocals: vocal ? 1 : 0, drift: Math.min(1, tracked.length / 64) },
    v: ANALYSIS_VERSION,
    duration,
    bpm: Math.round(tempo.bpm * 1000) / 1000,
    // The grid: a beat at `grid` seconds, every 60/bpm; downbeat (beat 1 of a bar) and phrase (bar 1 of 8) too.
    // `beats`: tracked beat times when the tempo drifts (live drummers); the decks then follow those instead.
    grid: beats[0],
    downbeat: beats[down] ?? beats[0],
    phrase: anchor,
    beats: drifting ? Float32Array.from(beats) : null,
    drift: r3(dev.p90),
    beatConfidence: tempo.confidence,
    key: { tonic: keyPick.tonic, mode: keyPick.mode, name: keyName(keyPick.tonic, keyPick.mode), confidence: Math.round(keyConf * 100) / 100 },
    sections: sections.map((x) => ({ t: r3(x.t), bass: x.bass, kind: x.kind, confidence: x.confidence, level: Math.round(x.level * 100) / 100, jump: Math.round(x.jump * 10) / 10, vocal: x.vocal != null ? Math.round(x.vocal * 100) / 100 : null })),
    mixIn: Math.max(0, mixIn),
    mixOut: Math.max(0, mixOut),
    introBars, outroBars,
    // `full` is the average of the stems; the deck plays their sum, so the level is fullScale times higher.
    loud: loudness(full || rhythm, rate) + 20 * Math.log10(Math.max(1, fullScale)),
    wave: waveform(fullSpec.low, fullSpec.mid, fullSpec.high),
  };
}
