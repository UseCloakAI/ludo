/* Encore lyrics: timing + customizable multi-layout visualizer view.

   timeLyrics(data, { duration, vocals, mix }) turns what /api/encore/lyrics found into timed lines:
   - synced lyrics (LRC) are used as they are, nudged by a single offset when the isolated vocals clearly line up better;
   - plain lyrics are laid over where the voice is singing: a vocal envelope (the isolated vocals, else a quick
     mid-minus-side band-pass of the full mix), split into sung stretches, lines spread over them by syllables and
     snapped to where a phrase starts; with no audio at all it spreads them evenly (last resort).
   Words fill left to right inside the active line: from word stamps when the LRC has them, else by syllables.

   LyricsView renders timed lyrics inside .lyr-stage across 6 layouts (Long List, Random Places, Falling Text,
   Center Stage, Editorial Strip, Depth Echo), Word-by-Word or Line-by-Line granularity, selectable enter/exit
   transitions, fonts, and single-slider stretch/compress. */

import { DEFAULT_VIZ_CONFIG, ensureFontLoaded, fontSpec } from './visualizer-store.js';

const HOP = 0.05;            // envelope frame, seconds
const GAP_DOTS = 6;          // seconds of silence that earn the three dots
const LEAD = 0.12;           // light a line this much early so it lands on the beat

/* ---------- Text helpers ---------- */

function syllables(word) {
  const w = String(word).toLowerCase().replace(/[^a-zÀ-ɏ']/g, '');
  if (!w) return /\d/.test(word) ? 2 : 1;
  const groups = w.replace(/e$/, '').match(/[aeiouyà-ÿ]+/g);
  return Math.max(1, groups ? groups.length : 1);
}

function splitWords(text) {
  return String(text).split(/\s+/).filter(Boolean);
}

function seededRand(seed) {
  let x = (seed ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/* ---------- Vocal envelope ---------- */

function frameEnergy(chs, len, sr, frames) {
  const hop = Math.round(sr * HOP);
  const out = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    const a = f * hop, b = Math.min(len, a + hop);
    let s = 0, n = 0;
    for (let i = a; i < b; i += 2) {
      let v = 0;
      for (const c of chs) v += c[i];
      s += v * v; n++;
    }
    out[f] = n ? Math.sqrt(s / n) : 0;
  }
  return out;
}

// Isolated vocals: plain RMS per frame.
function vocalsEnvelope(buf) {
  const frames = Math.floor(buf.duration / HOP);
  const chs = [];
  for (let c = 0; c < buf.numberOfChannels; c++) chs.push(buf.getChannelData(c));
  return frameEnergy(chs, buf.length, buf.sampleRate, frames);
}

// Full mix: voice band only, and the centre of the stereo image minus its sides (lead vocals sit in the middle).
async function mixEnvelope(buf) {
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!OAC) return vocalsEnvelope(buf);
  const sr = 22050;
  const ctx = new OAC(2, Math.ceil(buf.duration * sr), sr);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 200;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3800;
  src.connect(hp); hp.connect(lp); lp.connect(ctx.destination);
  src.start(0);
  const out = await ctx.startRendering();
  const L = out.getChannelData(0), R = out.numberOfChannels > 1 ? out.getChannelData(1) : L;
  const frames = Math.floor(out.duration / HOP);
  const hop = Math.round(sr * HOP);
  const env = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    const a = f * hop, b = Math.min(out.length, a + hop);
    let m = 0, s = 0, n = 0;
    for (let i = a; i < b; i += 2) {
      const mid = (L[i] + R[i]) * 0.5, side = (L[i] - R[i]) * 0.5;
      m += mid * mid; s += side * side; n++;
    }
    env[f] = n ? Math.max(0, Math.sqrt(m / n) - 0.9 * Math.sqrt(s / n)) : 0;
  }
  return env;
}

function smooth(env, r = 2) {
  const out = new Float32Array(env.length);
  for (let i = 0; i < env.length; i++) {
    let s = 0, n = 0;
    for (let j = Math.max(0, i - r); j <= Math.min(env.length - 1, i + r); j++) { s += env[j]; n++; }
    out[i] = s / n;
  }
  return out;
}

function percentile(arr, p) {
  const a = Array.from(arr).filter((v) => v > 0).sort((x, y) => x - y);
  if (!a.length) return 0;
  return a[Math.min(a.length - 1, Math.floor(p * a.length))];
}

// Sung stretches: [{ a, b }] in seconds.
function segments(env) {
  const e = smooth(env);
  const lo = percentile(e, 0.3), hi = percentile(e, 0.9);
  const thr = lo + 0.28 * (hi - lo);
  const segs = [];
  let start = -1;
  for (let i = 0; i <= e.length; i++) {
    const on = i < e.length && e[i] > thr;
    if (on && start < 0) start = i;
    else if (!on && start >= 0) { segs.push({ a: start * HOP, b: i * HOP }); start = -1; }
  }
  const merged = [];
  for (const s of segs) {
    const last = merged[merged.length - 1];
    if (last && s.a - last.b < 0.35) last.b = s.b;
    else merged.push({ ...s });
  }
  return merged.filter((s) => s.b - s.a >= 0.25);
}

// Onset strength per frame (rises in the envelope), for lining up synced lyrics.
function onsets(env) {
  const e = smooth(env, 1);
  const o = new Float32Array(e.length);
  for (let i = 1; i < e.length; i++) o[i] = Math.max(0, e[i] - e[i - 1]);
  return o;
}

/* ---------- Timing ---------- */

function estimateSung(line) {
  const syl = splitWords(line.text).reduce((s, w) => s + syllables(w), 0);
  return 0.6 + syl * 0.26;
}

function withWords(line, end) {
  if (line.words?.length) {
    const words = line.words.map((w, i) => ({ text: w.text, t: w.t, end: line.words[i + 1]?.t ?? end }));
    return { ...line, end, words };
  }
  const parts = splitWords(line.text);
  const sung = Math.max(0.4, Math.min(end - line.t, estimateSung(line)));
  const weights = parts.map(syllables);
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  let t = line.t;
  const words = parts.map((text, i) => {
    const d = (sung * weights[i]) / total;
    const w = { text, t, end: t + d };
    t += d;
    return w;
  });
  return { ...line, end, words };
}

function finish(lines, duration) {
  const out = [];
  const sung = lines.filter((l) => l.text);
  if (sung.length && sung[0].t > 4) out.push({ t: 0, end: sung[0].t, gap: true });
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const next = lines[i + 1]?.t ?? duration;
    if (!l.text) {
      if (next - l.t >= GAP_DOTS) out.push({ t: l.t, end: next, gap: true });
      continue;
    }
    const line = withWords(l, Math.max(l.t + 0.3, next));
    out.push(line);
    // a long silence after a line (unsynced timing) gets dots too
    const sungEnd = line.words[line.words.length - 1]?.end ?? line.t;
    if (lines[i + 1]?.text && next - sungEnd >= GAP_DOTS + 2) out.push({ t: sungEnd + 1, end: next, gap: true });
  }
  return out.sort((a, b) => a.t - b.t);
}

function bestOffset(lines, env, range) {
  const on = onsets(env);
  const starts = lines.filter((l) => l.text).map((l) => l.t);
  if (starts.length < 8) return 0;
  const score = (off) => {
    let s = 0;
    for (const t of starts) {
      const a = Math.max(0, Math.floor((t + off - 0.1) / HOP)), b = Math.min(on.length, Math.ceil((t + off + 0.3) / HOP));
      let m = 0;
      for (let i = a; i < b; i++) if (on[i] > m) m = on[i];
      s += m;
    }
    return s;
  };
  const base = score(0);
  let best = 0, bestS = base;
  for (let off = -range; off <= range; off += HOP) {
    const s = score(off);
    if (s > bestS) { bestS = s; best = off; }
  }
  return bestS > base * 1.15 ? Math.round(best * 100) / 100 : 0;
}

function alignPlain(lines, env, duration) {
  const text = lines.filter((l) => l.text);
  const segs = env ? segments(env) : [];
  const active = segs.reduce((s, x) => s + (x.b - x.a), 0);
  if (!text.length) return [];
  if (active < text.length * 0.6) {
    // nothing usable: spread over the song, leaving room for an intro and an outro
    const a = duration * 0.06, b = duration * 0.94;
    const tot = text.reduce((s, l) => s + estimateSung(l), 0);
    let t = a;
    return text.map((l) => { const at = t; t += ((b - a) * estimateSung(l)) / tot; return { t: at, text: l.text }; });
  }
  // active-time → song-time
  const toReal = (x) => {
    for (const s of segs) {
      const d = s.b - s.a;
      if (x <= d) return s.a + x;
      x -= d;
    }
    return segs[segs.length - 1].b;
  };
  const total = text.reduce((s, l) => s + estimateSung(l), 0);
  let acc = 0;
  const out = [];
  for (const l of text) {
    let t = toReal((acc / total) * active);
    // snap to the nearest phrase start within a second
    let snap = null, dist = 1.0;
    for (const s of segs) {
      const d = Math.abs(s.a - t);
      if (d < dist) { dist = d; snap = s.a; }
    }
    if (snap !== null) t = snap;
    if (out.length && t <= out[out.length - 1].t + 0.4) t = out[out.length - 1].t + 0.4;
    out.push({ t, text: l.text });
    acc += estimateSung(l);
  }
  return out;
}

/**
 * data: { found, synced, source, duration, lines: [{ t?, text, words? }] } from /api/encore/lyrics.
 * Returns { lines: [{ t, end, text, words } | { t, end, gap: true }], note } or null when there's nothing to show.
 */
export const MATCH_SEC = 2;   // max gap between the lyrics' track length and the audio's for synced timings
export const syncedMatches = (data, duration) =>
  Boolean(data?.synced && data.duration && duration && Math.abs(data.duration - duration) <= MATCH_SEC);

export async function timeLyrics(data, { duration, vocals = null, mix = null } = {}) {
  if (!data?.found || !data.lines?.length) return null;
  let env = null;
  const getEnv = async () => {
    if (env) return env;
    if (vocals) env = vocalsEnvelope(vocals);
    else if (mix) env = await mixEnvelope(mix);
    return env;
  };
  const source = data.source || 'the web';
  if (syncedMatches(data, duration)) {
    let lines = data.lines.map((l) => ({ ...l }));
    if (vocals) {
      const e = await getEnv().catch(() => null);
      if (e) {
        const off = bestOffset(lines, e, 3);
        if (off) lines = lines.map((l) => ({ ...l, t: Math.max(0, l.t + off), words: l.words?.map((w) => ({ ...w, t: Math.max(0, w.t + off) })) }));
      }
    }
    return { lines: finish(lines, duration), note: `Lyrics from ${source}` };
  }
  const e = await getEnv().catch(() => null);
  const timed = alignPlain(data.lines.map(({ text }) => ({ text })), e, duration);
  return {
    lines: finish(timed, duration),
    note: `Lyrics from ${source} · timing ${e ? (vocals ? 'matched to the vocals' : 'estimated from the song') : 'estimated'}`,
  };
}

/* ---------- View ---------- */

export class LyricsView {
  constructor(root, { onSeek, onManualChange } = {}) {
    this.root = root;
    this.onSeek = onSeek;
    this.onManualChange = onManualChange;

    // Dedicated lyrics stage inside .lyrics-view so background canvas & edit popover stay unmasked
    this.stage = document.createElement('div');
    this.stage.className = 'lyr-stage';
    root.append(this.stage);

    this.track = document.createElement('div');
    this.track.className = 'lyr-track';
    this.stage.append(this.track);

    this.dynLayer = document.createElement('div');
    this.dynLayer.className = 'lyr-dyn';
    this.stage.append(this.dynLayer);

    this.foot = document.createElement('p');
    this.foot.className = 'lyr-note';

    this.config = { ...DEFAULT_VIZ_CONFIG };
    this.timed = null;
    this.untimedData = null;
    this.static = false;
    this.lines = [];
    this.flatTokens = [];      // flattened words for word-by-word dynamic modes
    this.els = [];
    this.active = -2;
    this.activeTokenKey = '';
    this.y = 0;
    this.lastTime = 0;
    this.manualUntil = 0;
    this.manualIndex = 0;
    this._manualSteps = [];
    this.reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Scattered / dynamic mode state
    this._scatterCurrent = null; // { key, el, rect: { x, y, w, h } }
    this._scatterLastRect = null;
    this._fallingNodes = new Map(); // tokenKey -> { el, col, drift }
    this._spotlightCurrent = null;  // { key, el }
    this._spotlightNextEl = null;
    this._tickerLineIdx = -2;
    this._echoKey = '';

    this.lite = false; // Ludo Performance Mode lite (quality.js): no per-word blur, one drop-shadow at most
    this._bindScroll();
    this._bindManualClick();
    this.setConfig(this.config);
  }

  setLite(on) {
    if (this.lite === Boolean(on)) return;
    this.lite = Boolean(on);
    this.setConfig(this.config);
  }

  setConfig(nextConfig) {
    const prevLayout = this.config.layout;
    const prevGran = this.config.granularity;
    const prevAdvance = this.config.advanceMode;
    const prevStretch = this.config.stretch;
    this.config = { ...DEFAULT_VIZ_CONFIG, ...nextConfig };

    const f = fontSpec(this.config.font);
    ensureFontLoaded(f.id);

    const s = this.stage.style;
    s.setProperty('--lyr-font', f.stack);
    s.setProperty('--lyr-weight', String(f.weight));
    s.setProperty('--lyr-stretch', this.config.stretch.toFixed(3));
    s.setProperty('--lyr-scale', this.config.fontSize.toFixed(3));
    s.setProperty('--lyr-tracking', `${this.config.letterSpacing.toFixed(3)}em`);
    s.setProperty('--lyr-color', this.config.textColor);
    s.setProperty('--lyr-glow', this.config.textGlow.toFixed(2));
    s.setProperty('--lyr-case', this.config.textCase === 'upper' ? 'uppercase' : this.config.textCase === 'lower' ? 'lowercase' : 'none');
    s.setProperty('--lyr-align', this.config.align);
    s.setProperty('--lyr-origin', this.config.align === 'center' ? 'center center' : this.config.align === 'right' ? 'right center' : 'left center');

    // Drop shadow (composed cleanly for both solid text-shadow and gradient-clipped filter: drop-shadow)
    const shA = this.config.shadowOpacity ?? 0;
    const shCol = this.config.shadowColor || '#000000';
    const hm = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(shCol);
    const shRgba = hm
      ? `rgba(${parseInt(hm[1], 16)},${parseInt(hm[2], 16)},${parseInt(hm[3], 16)},${shA.toFixed(3)})`
      : `rgba(0,0,0,${shA.toFixed(3)})`;
    const sx = `${(this.config.shadowX ?? 0).toFixed(1)}px`;
    const sy = `${(this.config.shadowY ?? 0).toFixed(1)}px`;
    const sb = `${(this.config.shadowBlur ?? 0).toFixed(1)}px`;
    const glow = this.config.textGlow ?? 0;

    const textShadows = [];
    if (shA > 0.005) textShadows.push(`${sx} ${sy} ${sb} ${shRgba}`);
    if (glow > 0.005) textShadows.push(`0 0 ${(26 * glow).toFixed(1)}px rgba(255,248,236,${(0.42 * glow).toFixed(3)})`);
    s.setProperty('--lyr-text-shadow', textShadows.length ? textShadows.join(', ') : 'none');

    const filters = [];
    if (shA > 0.005) filters.push(`drop-shadow(${sx} ${sy} ${sb} ${shRgba})`);
    if (glow > 0.005 && !this.lite) filters.push(`drop-shadow(0 0 ${(16 * glow).toFixed(1)}px rgba(255,248,236,${(0.34 * glow).toFixed(3)}))`);

    // Outer text stroke (native paint-order: stroke fill on solid text, crisp outer drop-shadow ring behind background-clip:text words)
    const sw = this.config.strokeWidth ?? 0;
    const stCol = this.config.strokeColor || '#0B0A09';
    if (sw > 0.01 && !this.lite) {
      const r = sw.toFixed(2);
      filters.unshift(
        `drop-shadow(${r}px 0 0 ${stCol})`,
        `drop-shadow(-${r}px 0 0 ${stCol})`,
        `drop-shadow(0 ${r}px 0 ${stCol})`,
        `drop-shadow(0 -${r}px 0 ${stCol})`,
      );
    }
    s.setProperty('--lyr-filter-shadow', filters.length ? filters.join(' ') : 'none');
    s.setProperty('--lyr-stroke-w', sw > 0.01 ? `${sw.toFixed(2)}px` : '0px');
    s.setProperty('--lyr-stroke-color', sw > 0.01 ? stCol : 'transparent');

    // Text radial blur (isolated strictly to text layer so background stays sharp when target is 'text')
    const rbT = this.config.radialBlurTarget;
    const textRb = (rbT === 'text' || rbT === 'both') ? (this.config.radialBlurIntensity ?? 0) : 0;
    s.setProperty('--lyr-rb', textRb.toFixed(3));
    this.stage.dataset.radialText = textRb > 0.01 && !this.lite ? '1' : '0';

    this.stage.dataset.bg = this.config.bgStyle;
    this.root.dataset.bg = this.config.bgStyle;
    this.stage.dataset.layout = this.config.layout;
    this.stage.dataset.granularity = this.config.granularity;
    this.stage.dataset.advance = this.config.advanceMode;
    this.stage.dataset.transition = this.config.transition;
    this.stage.dataset.align = this.config.align;
    this.stage.classList.toggle('has-stroke', sw > 0.01);

    const advanceChanged = prevAdvance !== this.config.advanceMode;
    const layoutChanged = prevLayout !== this.config.layout || prevGran !== this.config.granularity;

    // If untimed lyrics are showing and user toggles Manual <-> Auto, rebuild interactively or statically
    if (advanceChanged && this.untimedData) {
      if (this.config.advanceMode === 'manual') {
        this._loadSyntheticUntimed(this.untimedData);
      } else {
        this._renderStaticUntimed(this.untimedData);
      }
      this._notifyManual();
      return;
    }

    if (layoutChanged || advanceChanged) {
      const prevStep = this._manualSteps[this.manualIndex];
      this._rebuildManualSteps();

      if (advanceChanged && this.config.advanceMode === 'manual') {
        // Seed manual cursor right at the currently playing word or line
        this.manualIndex = this._nearestManualIndexForTime(this.lastTime + LEAD);
      } else if (prevGran !== this.config.granularity && this.config.advanceMode === 'manual' && prevStep) {
        // Keep manual position aligned when toggling word <-> line
        this.manualIndex = this._nearestManualIndexForLine(prevStep.lineIdx);
      } else {
        this.manualIndex = Math.max(0, Math.min(Math.max(0, this._manualSteps.length - 1), this.manualIndex));
      }

      this._resetDynamicState();
      this._syncModeVisibility();

      if (this.lines.length) {
        if (this.config.advanceMode === 'manual') {
          this.active = -2;
          this._renderManual({ instant: true });
        } else {
          if (this.config.layout === 'list') {
            this.active = -2;
            this._follow(this._index(this.lastTime + LEAD), true);
          }
          this.update(this.lastTime, { instant: true });
        }
      }
      this._notifyManual();
    } else if (this.lines.length && prevStretch !== this.config.stretch && this.config.layout === 'list') {
      this.relayout();
    }
  }

  // Subtle live vocal bloom on active lyrics (throttled write only when value moves meaningfully)
  setAudioLevel(audio) {
    const react = this.config.bgReactivity ?? 0.85;
    const raw = audio && react > 0 ? Math.min(1, (audio.vocals || 0) * react) : 0;
    this._sVocal = (this._sVocal || 0) + (raw - (this._sVocal || 0)) * 0.18;
    const q = Math.round(this._sVocal * 40) / 40;
    if (q !== this._lastVocalProp) {
      this._lastVocalProp = q;
      this.stage.style.setProperty('--lyr-vocal', q.toFixed(3));
    }
  }

  _syncModeVisibility() {
    const isList = this.static || this.config.layout === 'list' || !this.lines.length;
    this.track.hidden = !isList;
    this.dynLayer.hidden = isList;
    this.stage.classList.toggle('is-list-mode', isList && (this.lines.length > 0 || this.static));
  }

  _resetDynamicState() {
    this.dynLayer.innerHTML = '';
    this._scatterCurrent = null;
    this._scatterLastRect = null;
    this._fallingNodes.clear();
    this._spotlightCurrent = null;
    this._spotlightNextEl = null;
    this._tickerLineIdx = -2;
    this._echoKey = '';
    this.activeTokenKey = '';
  }

  message(text, busy = false, detail = '') {
    this.static = false;
    this.timed = null;
    this.untimedData = null;
    this.lines = [];
    this.flatTokens = [];
    this._manualSteps = [];
    this.manualIndex = 0;
    this.els = [];
    this.active = -2;
    this._resetDynamicState();
    this.track.hidden = false;
    this.dynLayer.hidden = true;
    this.stage.classList.remove('is-list-mode');
    this.track.innerHTML = '';
    this.track.style.transform = '';
    const p = document.createElement('p');
    p.className = 'lyr-msg' + (busy ? ' is-busy' : '');
    p.textContent = text;
    this.track.append(p);
    if (detail) {
      const d = document.createElement('p');
      d.className = 'lyr-note';
      d.textContent = detail;
      this.track.append(d);
    }
    this._notifyManual();
  }

  set(timed, { fromUntimed = false } = {}) {
    this.static = false;
    this.timed = timed;
    if (!fromUntimed) this.untimedData = null;
    this.lines = timed.lines || [];
    this._resetDynamicState();

    // Pre-flatten word tokens for instant binary lookup in word-by-word dynamic layouts
    this.flatTokens = [];
    for (let i = 0; i < this.lines.length; i++) {
      const l = this.lines[i];
      if (l.gap) {
        this.flatTokens.push({ key: `g:${i}`, lineIdx: i, wordIdx: -1, text: '', t: l.t, end: l.end, gap: true });
        continue;
      }
      const words = l.words || [];
      for (let k = 0; k < words.length; k++) {
        const w = words[k];
        this.flatTokens.push({
          key: `w:${i}:${k}`,
          lineIdx: i,
          wordIdx: k,
          text: w.text,
          t: w.t,
          end: w.end,
          gap: false,
        });
      }
    }

    this._rebuildManualSteps();
    this.manualIndex = 0;

    // Build Long List DOM
    this.track.innerHTML = '';
    this.els = this.lines.map((l, i) => {
      const div = document.createElement('div');
      if (l.gap) {
        div.className = 'lyr-line lyr-gap';
        div.innerHTML = '<span></span><span></span><span></span>';
      } else {
        div.className = 'lyr-line';
        const inner = document.createElement('span');
        inner.className = 'lyr-stretch';
        for (const w of l.words) {
          const s = document.createElement('span');
          s.className = 'lyr-w';
          s.textContent = w.text;
          inner.append(s, ' ');
        }
        div.append(inner);
        div.addEventListener('click', (e) => {
          if (this.config.advanceMode === 'manual') return; // stage click advances instead
          e.stopPropagation();
          this.onSeek?.(Math.max(0, l.t - 0.05));
        });
      }
      div.dataset.i = String(i);
      this.track.append(div);
      return div;
    });
    this.foot.textContent = timed.note || '';
    this.track.append(this.foot);

    this.active = -2;
    this.y = 0;
    this.track.style.transform = 'translate3d(0,0,0)';
    this._syncModeVisibility();

    if (this.config.advanceMode === 'manual' && this._manualSteps.length) {
      this._renderManual({ instant: true });
    }
    this._notifyManual();
  }

  // Words only, no timing: in Auto mode a banner shows why and scrolls by hand;
  // in Manual mode the user can step through every line or word across all layouts.
  setUntimed(data) {
    this.untimedData = data;
    if (this.config.advanceMode === 'manual') {
      this._loadSyntheticUntimed(data);
    } else {
      this._renderStaticUntimed(data);
    }
    this._notifyManual();
  }

  _loadSyntheticUntimed({ lines, note }) {
    const clean = (lines || []).filter((l) => l && l.text && l.text.trim());
    const synthetic = clean.map((l, i) => {
      const start = i * 4 + 0.1;
      const parts = splitWords(l.text);
      const step = Math.min(0.45, 3.4 / Math.max(1, parts.length));
      const words = parts.map((text, k) => ({ text, t: start + k * step, end: start + (k + 1) * step }));
      return { t: start, end: start + 3.8, text: l.text.trim(), words };
    });
    this.set({ lines: synthetic, note: note || '' }, { fromUntimed: true });
  }

  _renderStaticUntimed({ lines, banner, note }) {
    this.static = true;
    this.timed = null;
    this.lines = [];
    this.flatTokens = [];
    this._manualSteps = [];
    this.manualIndex = 0;
    this.els = [];
    this.active = -2;
    this._resetDynamicState();
    this.track.innerHTML = '';
    const top = document.createElement('p');
    top.className = 'lyr-banner';
    top.textContent = banner;
    this.track.append(top);
    for (const l of lines) {
      const div = document.createElement('div');
      div.className = 'lyr-line is-static';
      if (l.text) {
        const inner = document.createElement('span');
        inner.className = 'lyr-stretch';
        inner.textContent = l.text;
        div.append(inner);
      } else {
        div.classList.add('is-blank');
      }
      this.track.append(div);
    }
    this.foot.textContent = note || '';
    this.track.append(this.foot);
    this.y = 0;
    this.track.classList.add('is-instant');
    this.track.style.transform = 'translate3d(0,0,0)';
    this._syncModeVisibility();
  }

  /* ---------- Manual Advance Helpers ---------- */

  _rebuildManualSteps() {
    this._manualSteps = [];
    if (this.config.granularity === 'word') {
      for (const tok of this.flatTokens) {
        if (!tok.gap) this._manualSteps.push(tok);
      }
    } else {
      for (let i = 0; i < this.lines.length; i++) {
        const l = this.lines[i];
        if (!l.gap && l.text) {
          this._manualSteps.push({ key: `ml:${i}`, lineIdx: i, wordIdx: -1, text: l.text, t: l.t, end: l.end });
        }
      }
    }
  }

  _nearestManualIndexForTime(t) {
    const steps = this._manualSteps;
    if (!steps.length) return 0;
    let ans = 0;
    for (let i = 0; i < steps.length; i++) {
      if (steps[i].t <= t) ans = i;
      else break;
    }
    return ans;
  }

  _nearestManualIndexForLine(lineIdx) {
    const idx = this._manualSteps.findIndex((s) => s.lineIdx >= lineIdx);
    return idx >= 0 ? idx : Math.max(0, this._manualSteps.length - 1);
  }

  getManualState() {
    return {
      active: this.config.advanceMode === 'manual' && this._manualSteps.length > 0,
      index: this.manualIndex,
      total: this._manualSteps.length,
      unit: this.config.granularity === 'word' ? 'Word' : 'Line',
    };
  }

  _notifyManual() {
    this.onManualChange?.(this.getManualState());
  }

  step(delta = 1) {
    if (this.config.advanceMode !== 'manual' || !this._manualSteps.length) return false;
    const next = Math.max(0, Math.min(this._manualSteps.length - 1, this.manualIndex + delta));
    if (next === this.manualIndex && this.activeTokenKey) {
      // At the end: pressing next once more wraps gently back to start when delta > 0? Keep clamped cleanly.
      this._notifyManual();
      return false;
    }
    this.manualIndex = next;
    this._renderManual({ instant: false });
    this._notifyManual();
    return true;
  }

  _renderManual({ instant = false } = {}) {
    const steps = this._manualSteps;
    if (!steps.length) return;
    const idx = Math.max(0, Math.min(steps.length - 1, this.manualIndex));
    this.manualIndex = idx;
    const st = steps[idx];
    const wordMode = this.config.granularity === 'word';
    // Synthetic timestamp positioned cleanly inside the stepped unit
    const t = wordMode
      ? st.t + Math.max(0.005, (st.end - st.t) * 0.5)
      : st.t + Math.min(0.12, Math.max(0.01, (st.end - st.t) * 0.25));

    const layout = this.config.layout;
    if (layout === 'list') {
      this.manualUntil = 0;
      const lineIdx = st.lineIdx;
      if (lineIdx !== this.active) {
        const prev = this.els[this.active];
        if (prev) {
          prev.classList.remove('is-on');
          for (const w of prev.querySelectorAll('.lyr-w')) {
            w.style.removeProperty('--p');
            w.classList.remove('is-word-now');
          }
        }
        this.els.forEach((el, k) => {
          el.classList.toggle('is-past', k < lineIdx);
          el.style.setProperty('--rb-d', String(Math.min(5, Math.abs(k - lineIdx))));
        });
        const cur = this.els[lineIdx];
        if (cur) cur.classList.add('is-on');
        this.active = lineIdx;
        this._follow(lineIdx, instant);
      }
      const line = this.lines[lineIdx];
      const el = this.els[lineIdx];
      if (line && el && !line.gap) {
        const inner = el.firstElementChild;
        const spans = inner ? inner.children : el.children;
        for (let k = 0; k < line.words.length; k++) {
          const sp = spans[k];
          if (!sp) continue;
          if (!wordMode) {
            sp.style.setProperty('--p', '1');
            sp.classList.remove('is-word-now');
          } else {
            const lit = k <= st.wordIdx ? '1' : '0';
            sp.style.setProperty('--p', lit);
            sp.classList.toggle('is-word-now', k === st.wordIdx);
          }
        }
      }
      this.activeTokenKey = st.key;
    } else if (layout === 'falling') {
      this._renderManualFalling(idx);
    } else if (layout === 'scattered') {
      this._updateScattered(t, t, instant);
    } else if (layout === 'spotlight') {
      this._updateSpotlight(t, t, instant);
    } else if (layout === 'ticker') {
      this._updateTicker(t, t);
    } else if (layout === 'echo') {
      this._updateEcho(t, t, instant);
    }
  }

  // Controlled cascade in Falling Text when stepping manually
  _renderManualFalling(curIdx) {
    const W = Math.max(240, this.stage.clientWidth);
    const H = Math.max(200, this.stage.clientHeight);
    const steps = this._manualSteps;
    const wordMode = this.config.granularity === 'word';
    const windowSize = wordMode ? 6 : 4;
    const cols = wordMode ? 5 : 3;
    const padX = Math.max(28, W * 0.12);
    const usableW = Math.max(80, W - padX * 2);

    const visible = new Map();
    for (let i = Math.max(0, curIdx - windowSize + 1); i <= curIdx; i++) {
      const it = steps[i];
      if (!it) continue;
      const ageSteps = curIdx - i; // 0 = newest, windowSize-1 = oldest
      const frac = (ageSteps + 0.5) / windowSize;
      visible.set(it.key, { it, idx: i, frac, isCurrent: i === curIdx });
    }

    for (const [k, node] of this._fallingNodes) {
      if (!visible.has(k)) {
        node.el.remove();
        this._fallingNodes.delete(k);
      }
    }

    const rbT = this.config.radialBlurTarget;
    const textRb = (rbT === 'text' || rbT === 'both') ? (this.config.radialBlurIntensity ?? 0) : 0;

    for (const [key, info] of visible) {
      let node = this._fallingNodes.get(key);
      if (!node) {
        const el = document.createElement('div');
        el.className = 'lyr-fall-item is-manual-fall';
        const span = document.createElement('span');
        span.className = 'lyr-stretch lyr-dyn-text';
        span.textContent = info.it.text;
        el.append(span);
        this.dynLayer.append(el);

        const slot = (info.idx * 2 + Math.floor(seededRand(info.idx * 53) * 2)) % cols;
        const jitter = (seededRand(info.idx * 89 + 7) - 0.5) * (usableW / cols) * 0.42;
        const cx = padX + ((slot + 0.5) / cols) * usableW + jitter;
        const drift = (seededRand(info.idx * 31 + 3) - 0.5) * 28;
        const tilt = (seededRand(info.idx * 19 + 5) - 0.5) * 4;
        node = { el, cx, drift, tilt };
        this._fallingNodes.set(key, node);
      }

      const p = info.frac;
      const x = Math.max(padX, Math.min(W - padX, node.cx + node.drift * p));
      const y = (0.18 + p * 0.72) * H;
      const vis = info.isCurrent ? 1 : Math.max(0.22, 1 - p * 0.85);
      const scale = info.isCurrent ? 1.06 : 0.94;
      const rd = Math.min(1, Math.hypot((x - W * 0.5) / (W * 0.5), (y - H * 0.5) / (H * 0.5)));
      const rbBlur = textRb > 0.01 && !this.lite ? (0.4 + rd * 8.5) * textRb : 0;
      node.el.classList.toggle('is-current', info.isCurrent);
      node.el.style.opacity = vis.toFixed(3);
      node.el.style.filter = rbBlur > 0.2 ? `blur(${rbBlur.toFixed(1)}px)` : '';
      node.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)}) rotate(${(node.tilt * p).toFixed(2)}deg)`;
    }
    this.activeTokenKey = steps[curIdx]?.key || '';
  }

  _bindManualClick() {
    this.stage.addEventListener('click', (e) => {
      if (this.config.advanceMode !== 'manual') return;
      if (e.target.closest('.viz-menu, .viz-top-actions, .viz-edit-btn, .viz-fs-btn, .viz-manual-bar')) return;
      this.step(1);
    });
  }

  _index(t) {
    const L = this.lines;
    let lo = 0, hi = L.length - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (L[mid].t <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return ans;
  }

  _tokenIndex(t) {
    const T = this.flatTokens;
    let lo = 0, hi = T.length - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (T[mid].t <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return ans;
  }

  _follow(i, instant = false) {
    const el = this.els[Math.max(0, i)];
    if (!el) return;
    const target = -(el.offsetTop - this.stage.clientHeight * 0.34);
    this.y = Math.min(0, target);
    this.track.classList.toggle('is-instant', instant || this.reduce);
    this.track.style.transform = `translate3d(0, ${this.y.toFixed(1)}px, 0)`;
  }

  // Called every frame while playing, and once after a seek, pause, or customization edit.
  update(time, { instant = false } = {}) {
    this.lastTime = time;
    if (this.config.advanceMode === 'manual') return;
    if (!this.lines.length) return;
    const t = time + LEAD;
    const layout = this.config.layout;

    if (layout === 'list') {
      this._updateList(time, t, instant);
    } else if (layout === 'scattered') {
      this._updateScattered(time, t, instant);
    } else if (layout === 'falling') {
      this._updateFalling(time, t);
    } else if (layout === 'spotlight') {
      this._updateSpotlight(time, t, instant);
    } else if (layout === 'ticker') {
      this._updateTicker(time, t);
    } else if (layout === 'echo') {
      this._updateEcho(time, t, instant);
    }
  }

  /* ---------- Mode 1: Long List ---------- */
  _updateList(time, t, instant) {
    const i = this._index(t);
    if (i !== this.active) {
      const prev = this.els[this.active];
      if (prev) {
        prev.classList.remove('is-on');
        for (const w of prev.querySelectorAll('.lyr-w')) {
          w.style.removeProperty('--p');
          w.classList.remove('is-word-now');
        }
      }
      this.els.forEach((el, k) => {
        el.classList.toggle('is-past', k < i);
        el.style.setProperty('--rb-d', String(Math.min(5, Math.abs(k - i))));
      });
      const cur = this.els[i];
      if (cur) {
        cur.classList.add('is-on');
      }
      this.active = i;
      if (performance.now() > this.manualUntil) this._follow(i, instant);
    }

    const line = this.lines[i];
    const el = this.els[i];
    if (!line || !el) return;
    if (line.gap) {
      const p = Math.max(0, Math.min(1, (time - line.t) / Math.max(0.5, line.end - line.t)));
      el.style.setProperty('--p', p.toFixed(3));
      el.classList.toggle('is-ending', line.end - time < 0.6);
      return;
    }

    const inner = el.firstElementChild;
    const spans = inner ? inner.children : el.children;
    const wordMode = this.config.granularity === 'word';
    for (let k = 0; k < line.words.length; k++) {
      const sp = spans[k];
      if (!sp) continue;
      if (!wordMode) {
        sp.style.setProperty('--p', '1');
        sp.classList.remove('is-word-now');
      } else {
        const w = line.words[k];
        const p = t <= w.t ? 0 : t >= w.end ? 1 : (t - w.t) / Math.max(0.02, w.end - w.t);
        sp.style.setProperty('--p', p.toFixed(3));
        sp.classList.toggle('is-word-now', p > 0.02 && p < 0.99);
      }
    }
  }

  /* ---------- Mode 2: Random Places (Safe Boundaries & Proportions) ---------- */
  _activeUnit(t) {
    if (this.config.granularity === 'word') {
      const idx = this._tokenIndex(t);
      if (idx < 0) return null;
      const tok = this.flatTokens[idx];
      if (tok.gap) return { key: tok.key, gap: true, t: tok.t, end: tok.end, seed: idx * 73 + 17 };
      // Hide after a long silence past word end (e.g., before next verse)
      if (t > tok.end + 1.6) return null;
      return { key: tok.key, text: tok.text, gap: false, t: tok.t, end: tok.end, seed: tok.lineIdx * 131 + tok.wordIdx * 37 + 19, lineIdx: tok.lineIdx };
    }
    const i = this._index(t);
    if (i < 0) return null;
    const l = this.lines[i];
    if (l.gap) return { key: `lg:${i}`, gap: true, t: l.t, end: l.end, seed: i * 97 + 11 };
    if (t > l.end + 1.2) return null;
    return { key: `l:${i}`, text: l.text, gap: false, t: l.t, end: l.end, seed: i * 97 + 23, lineIdx: i };
  }

  _dismissNode(el, instant = false) {
    if (!el || !el.isConnected) return;
    if (instant || this.config.transition === 'cut' || this.reduce) {
      el.remove();
      return;
    }
    el.classList.remove('is-shown');
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 420);
  }

  _pickSafeScatterPos(boxW, boxH, seed) {
    const W = Math.max(240, this.stage.clientWidth);
    const H = Math.max(200, this.stage.clientHeight);
    const padL = Math.max(22, W * 0.07);
    const padR = Math.max(26, W * 0.08);
    const padT = Math.max(62, H * 0.12); // clears top-right pencil button row cleanly
    const padB = Math.max(28, H * 0.12);

    const maxX = Math.max(padL, W - padR - boxW);
    const maxY = Math.max(padT, H - padB - boxH);
    const spanX = Math.max(1, maxX - padL);
    const spanY = Math.max(1, maxY - padT);

    // Top-right fullscreen + edit buttons keep-out zone
    const btnZone = { x: W - 124, y: 0, w: 124, h: 72 };
    const overlaps = (a, b, m = 18) =>
      !(a.x + a.w + m <= b.x || b.x + b.w + m <= a.x || a.y + a.h + m <= b.y || b.y + b.h + m <= a.y);

    const prev = this._scatterLastRect;
    const diag = Math.hypot(W, H);
    const idealMin = diag * 0.22;
    const idealMax = diag * 0.56;

    let best = null;
    let bestScore = -Infinity;

    for (let k = 0; k < 20; k++) {
      const rx = seededRand(seed + k * 41);
      const ry = seededRand(seed + k * 67 + 13);
      const x = padL + rx * spanX;
      const y = padT + ry * spanY;
      const cand = { x, y, w: boxW, h: boxH };

      let score = 0;
      if (overlaps(cand, btnZone, 10)) score -= 500;
      if (prev) {
        if (overlaps(cand, prev, Math.max(20, Math.min(W, H) * 0.045))) score -= 240;
        const dx = (cand.x + cand.w * 0.5) - (prev.x + prev.w * 0.5);
        const dy = (cand.y + cand.h * 0.5) - (prev.y + prev.h * 0.5);
        const dist = Math.hypot(dx, dy);
        if (dist >= idealMin && dist <= idealMax) score += 120;
        else if (dist < idealMin) score -= (idealMin - dist) * 0.9;
        else score -= (dist - idealMax) * 0.35;
      } else {
        // First lyric sits cleanly near balanced upper-center
        const distCenter = Math.hypot((x + boxW * 0.5) - W * 0.5, (y + boxH * 0.5) - H * 0.45);
        score -= distCenter * 0.2;
      }

      // Gentle preference away from extreme corners
      const nx = (x + boxW * 0.5) / W - 0.5;
      const ny = (y + boxH * 0.5) / H - 0.5;
      score -= (nx * nx + ny * ny) * 28;

      if (score > bestScore) {
        bestScore = score;
        best = cand;
      }
    }

    return best || { x: padL, y: padT, w: boxW, h: boxH };
  }

  _updateScattered(time, t, instant) {
    const unit = this._activeUnit(t);
    const nextKey = unit ? unit.key : '';
    if (nextKey === this.activeTokenKey) {
      if (unit?.gap && this._scatterCurrent?.el) {
        this._scatterCurrent.el.classList.toggle('is-ending', unit.end - time < 0.6);
      }
      return;
    }

    // Dismiss previous box as the next one enters (word mode: immediate handoff; line mode: brief graceful handoff)
    const prev = this._scatterCurrent;
    if (prev?.el) {
      const delay = this.config.granularity === 'word' || instant || this.config.transition === 'cut' ? 0 : 120;
      const oldEl = prev.el;
      if (delay > 0) setTimeout(() => this._dismissNode(oldEl, false), delay);
      else this._dismissNode(oldEl, instant);
    }

    this.activeTokenKey = nextKey;
    this._scatterCurrent = null;
    if (!unit) return;

    const item = document.createElement('div');
    item.className = 'lyr-dyn-item lyr-scatter-item' + (unit.gap ? ' is-gap' : '');
    if (unit.gap) {
      item.innerHTML = '<div class="lyr-gap is-on"><span></span><span></span><span></span></div>';
      item.style.left = '50%';
      item.style.top = '50%';
      item.style.transform = 'translate(-50%, -50%)';
      this.dynLayer.append(item);
      requestAnimationFrame(() => item.classList.add('is-shown'));
      this._scatterCurrent = { key: nextKey, el: item, rect: null };
      return;
    }

    const span = document.createElement('span');
    span.className = 'lyr-stretch lyr-dyn-text';
    span.textContent = unit.text;
    item.append(span);

    // Measure actual stretched bounding box before placing so safe boundaries are exact
    item.style.visibility = 'hidden';
    item.style.left = '0px';
    item.style.top = '0px';
    this.dynLayer.append(item);
    const rect = item.getBoundingClientRect();
    const boxW = Math.min(this.stage.clientWidth * 0.84, Math.max(40, rect.width));
    const boxH = Math.max(28, rect.height);

    const pos = this._pickSafeScatterPos(boxW, boxH, unit.seed);
    item.style.left = `${pos.x.toFixed(1)}px`;
    item.style.top = `${pos.y.toFixed(1)}px`;
    const sW = Math.max(240, this.stage.clientWidth);
    const sH = Math.max(200, this.stage.clientHeight);
    const rd = Math.min(1, Math.hypot(((pos.x + pos.w * 0.5) - sW * 0.5) / (sW * 0.5), ((pos.y + pos.h * 0.5) - sH * 0.5) / (sH * 0.5)));
    item.style.setProperty('--rb-d', rd.toFixed(3));
    item.style.visibility = '';

    if (instant || this.config.transition === 'cut' || this.reduce) {
      item.classList.add('is-shown');
    } else {
      void item.offsetWidth;
      item.classList.add('is-shown');
    }

    this._scatterLastRect = pos;
    this._scatterCurrent = { key: nextKey, el: item, rect: pos };
  }

  /* ---------- Mode 3: Falling Text (Deterministic Time-Synced Cascade) ---------- */
  _updateFalling(time, t) {
    const W = Math.max(240, this.stage.clientWidth);
    const H = Math.max(200, this.stage.clientHeight);
    const wordMode = this.config.granularity === 'word';
    const source = wordMode ? this.flatTokens : this.lines;
    const fallLife = wordMode ? 3.2 : 4.6;

    // Collect items within the visible falling window [t - fallLife, t]
    const visible = new Map();
    const curIdx = wordMode ? this._tokenIndex(t) : this._index(t);
    for (let idx = Math.max(0, curIdx - 14); idx <= curIdx && idx < source.length; idx++) {
      const it = source[idx];
      if (!it || it.gap) continue;
      const age = t - it.t;
      if (age < 0 || age > fallLife) continue;
      const key = wordMode ? it.key : `fl:${idx}`;
      visible.set(key, { it, idx, age, frac: age / fallLife });
    }

    // Prune nodes no longer in window
    for (const [k, node] of this._fallingNodes) {
      if (!visible.has(k)) {
        node.el.remove();
        this._fallingNodes.delete(k);
      }
    }

    const cols = wordMode ? 5 : 3;
    const padX = Math.max(28, W * 0.12);
    const usableW = Math.max(80, W - padX * 2);
    const rbT = this.config.radialBlurTarget;
    const textRb = (rbT === 'text' || rbT === 'both') ? (this.config.radialBlurIntensity ?? 0) : 0;

    for (const [key, info] of visible) {
      let node = this._fallingNodes.get(key);
      if (!node) {
        const el = document.createElement('div');
        el.className = 'lyr-fall-item';
        const span = document.createElement('span');
        span.className = 'lyr-stretch lyr-dyn-text';
        span.textContent = info.it.text;
        el.append(span);
        this.dynLayer.append(el);

        // Spread columns evenly without consecutive overlaps
        const slot = (info.idx * 2 + Math.floor(seededRand(info.idx * 53) * 2)) % cols;
        const jitter = (seededRand(info.idx * 89 + 7) - 0.5) * (usableW / cols) * 0.45;
        const cx = padX + ((slot + 0.5) / cols) * usableW + jitter;
        const drift = (seededRand(info.idx * 31 + 3) - 0.5) * 34;
        const tilt = (seededRand(info.idx * 19 + 5) - 0.5) * 5;
        node = { el, cx, drift, tilt };
        this._fallingNodes.set(key, node);
      }

      // Smooth S-curve fall: glides briskly in, lingers gently in the reading sweet spot, accelerates out
      const p = info.frac;
      const easedY = p < 0.5
        ? 0.08 + 0.42 * (1 - Math.pow(1 - p * 2, 1.8))
        : 0.50 + 0.46 * Math.pow((p - 0.5) * 2, 1.7);

      const x = Math.max(padX, Math.min(W - padX, node.cx + node.drift * p));
      const y = easedY * H;

      // Apply chosen transition feel to entrance & exit envelope
      const tr = this.config.transition;
      const inP = tr === 'cut' ? 1 : Math.min(1, p / 0.12);
      const outP = tr === 'cut' ? (p > 0.94 ? 0 : 1) : Math.min(1, (1 - p) / 0.24);
      const vis = Math.min(inP, outP);

      const isCurrent = info.idx === curIdx;
      const scale = tr === 'scale'
        ? (0.82 + 0.22 * vis)
        : (isCurrent ? 1.04 : 0.95);
      const rd = Math.min(1, Math.hypot((x - W * 0.5) / (W * 0.5), (y - H * 0.5) / (H * 0.5)));
      const rbBlur = textRb > 0.01 && !this.lite ? (0.4 + rd * 8.5) * textRb : 0;
      const blur = this.lite ? 0 : (tr === 'blur' ? (1 - vis) * 12 : (isCurrent ? 0 : Math.max(0, (p - 0.45) * 3))) + rbBlur;
      const rot = tr === 'tilt' ? (1 - vis) * 14 + node.tilt * p : node.tilt * p;
      const extraY = tr === 'slide-up' ? (1 - inP) * 24 : 0;

      node.el.classList.toggle('is-current', isCurrent);
      node.el.style.opacity = vis.toFixed(3);
      node.el.style.filter = blur > 0.2 ? `blur(${blur.toFixed(1)}px)` : '';
      node.el.style.transform = `translate3d(${x.toFixed(1)}px, ${(y + extraY).toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)}) rotate(${rot.toFixed(2)}deg)`;
    }
  }

  /* ---------- Mode 4: Center Stage (Spotlight) ---------- */
  _updateSpotlight(time, t, instant) {
    const unit = this._activeUnit(t);
    const nextKey = unit ? unit.key : '';
    if (nextKey === this.activeTokenKey) {
      if (unit?.gap && this._spotlightCurrent?.el) {
        this._spotlightCurrent.el.classList.toggle('is-ending', unit.end - time < 0.6);
      }
      return;
    }

    if (this._spotlightCurrent?.el) {
      this._dismissNode(this._spotlightCurrent.el, instant);
    }
    this.activeTokenKey = nextKey;
    this._spotlightCurrent = null;

    if (!this._spotlightNextEl) {
      this._spotlightNextEl = document.createElement('div');
      this._spotlightNextEl.className = 'lyr-spot-next';
      this.dynLayer.append(this._spotlightNextEl);
    }

    if (!unit) {
      this._spotlightNextEl.textContent = '';
      return;
    }

    const item = document.createElement('div');
    item.className = 'lyr-dyn-item lyr-spot-item' + (unit.gap ? ' is-gap' : '');
    if (unit.gap) {
      item.innerHTML = '<div class="lyr-gap is-on"><span></span><span></span><span></span></div>';
    } else {
      const span = document.createElement('span');
      span.className = 'lyr-stretch lyr-dyn-text';
      span.textContent = unit.text;
      item.append(span);
    }
    this.dynLayer.append(item);
    if (instant || this.config.transition === 'cut' || this.reduce) {
      item.classList.add('is-shown');
    } else {
      void item.offsetWidth;
      item.classList.add('is-shown');
    }
    this._spotlightCurrent = { key: nextKey, el: item };

    // Show subtle next-line cue in line mode
    if (this.config.granularity === 'line' && !unit.gap && typeof unit.lineIdx === 'number') {
      const upcoming = this.lines.slice(unit.lineIdx + 1).find((l) => !l.gap && l.text);
      this._spotlightNextEl.textContent = upcoming ? upcoming.text : '';
    } else {
      this._spotlightNextEl.textContent = '';
    }
  }

  /* ---------- Mode 5: Editorial Strip (Horizontal Kinetic Stream) ---------- */
  _updateTicker(time, t) {
    const i = this._index(t);
    const line = this.lines[i];
    if (i !== this._tickerLineIdx) {
      this._tickerLineIdx = i;
      this.dynLayer.innerHTML = '';
      if (!line) return;
      const strip = document.createElement('div');
      strip.className = 'lyr-ticker-strip';
      if (line.gap) {
        strip.innerHTML = '<div class="lyr-gap is-on"><span></span><span></span><span></span></div>';
      } else if (this.config.granularity === 'word') {
        for (const w of line.words) {
          const item = document.createElement('span');
          item.className = 'lyr-ticker-w';
          const st = document.createElement('span');
          st.className = 'lyr-stretch';
          st.textContent = w.text;
          item.append(st);
          strip.append(item);
        }
      } else {
        const item = document.createElement('span');
        item.className = 'lyr-ticker-w is-shown is-now';
        const st = document.createElement('span');
        st.className = 'lyr-stretch';
        st.textContent = line.text;
        item.append(st);
        strip.append(item);
      }
      this.dynLayer.append(strip);
      this._tickerStrip = strip;
    }

    if (!line || line.gap || !this._tickerStrip) return;
    if (this.config.granularity === 'word') {
      const children = this._tickerStrip.children;
      let activeIdx = -1;
      for (let k = 0; k < line.words.length; k++) {
        const w = line.words[k];
        const reached = t >= w.t;
        const isNow = t >= w.t && t < w.end;
        if (reached) activeIdx = k;
        const node = children[k];
        if (!node) continue;
        node.classList.toggle('is-shown', reached);
        node.classList.toggle('is-now', isNow);
        node.classList.toggle('is-past', t >= w.end);
      }
      // Smoothly center the active word horizontally inside the viewport
      const activeNode = children[Math.max(0, activeIdx)];
      if (activeNode) {
        const stageW = this.stage.clientWidth;
        const centerOffset = activeNode.offsetLeft + activeNode.offsetWidth * 0.5;
        const shift = stageW * 0.5 - centerOffset;
        this._tickerStrip.style.transform = `translate3d(${shift.toFixed(1)}px, -50%, 0)`;
      }
    } else {
      const frac = Math.max(0, Math.min(1, (t - line.t) / Math.max(0.5, line.end - line.t)));
      const drift = (0.5 - frac) * 44;
      this._tickerStrip.style.transform = `translate3d(calc(50% + ${drift.toFixed(1)}px - 50%), -50%, 0)`;
    }
  }

  /* ---------- Mode 6: Depth Echo Stack ---------- */
  _updateEcho(time, t, instant) {
    const wordMode = this.config.granularity === 'word';
    const idx = wordMode ? this._tokenIndex(t) : this._index(t);
    const key = `${wordMode ? 'w' : 'l'}:${idx}`;
    if (key === this._echoKey) return;
    this._echoKey = key;

    this.dynLayer.innerHTML = '';
    if (idx < 0) return;

    const src = wordMode ? this.flatTokens : this.lines;
    const stack = document.createElement('div');
    stack.className = 'lyr-echo-stack';

    // Collect active + up to 2 recent non-gap predecessors
    const items = [];
    for (let k = idx; k >= 0 && items.length < 3; k--) {
      const it = src[k];
      if (!it || (it.gap && items.length > 0)) continue;
      items.push({ it, depth: items.length });
      if (it.gap) break;
    }

    for (const entry of items.reverse()) {
      const row = document.createElement('div');
      row.className = `lyr-echo-row lyr-dyn-item is-depth-${entry.depth}`;
      if (entry.it.gap) {
        row.innerHTML = '<div class="lyr-gap is-on"><span></span><span></span><span></span></div>';
      } else {
        const span = document.createElement('span');
        span.className = 'lyr-stretch lyr-dyn-text';
        span.textContent = entry.it.text;
        row.append(span);
      }
      stack.append(row);
      if (entry.depth > 0 || instant || this.config.transition === 'cut' || this.reduce) {
        row.classList.add('is-shown');
      } else {
        requestAnimationFrame(() => row.classList.add('is-shown'));
      }
    }
    this.dynLayer.append(stack);
  }

  _bindScroll() {
    const canScroll = () => this.static || (this.lines.length > 0 && this.config.layout === 'list');
    const nudge = (dy) => {
      if (!canScroll()) return;
      this.manualUntil = performance.now() + 3000;
      const min = -(this.track.scrollHeight - this.stage.clientHeight * 0.5);
      this.y = Math.max(min, Math.min(0, this.y - dy));
      this.track.classList.add('is-instant');
      this.track.style.transform = `translate3d(0, ${this.y.toFixed(1)}px, 0)`;
      clearTimeout(this._back);
      this._back = setTimeout(() => {
        this.manualUntil = 0;
        if (!this.static) this._follow(this.active);
      }, 3000);
    };
    this.stage.addEventListener('wheel', (e) => {
      if (!canScroll()) return;
      e.preventDefault();
      nudge(e.deltaY);
    }, { passive: false });
    let lastY = null;
    this.stage.addEventListener('touchstart', (e) => {
      if (!canScroll()) return;
      lastY = e.touches[0].clientY;
    }, { passive: true });
    this.stage.addEventListener('touchmove', (e) => {
      if (lastY === null || !canScroll()) return;
      const y = e.touches[0].clientY;
      nudge(lastY - y);
      lastY = y;
      e.preventDefault();
    }, { passive: false });
    this.stage.addEventListener('touchend', () => { lastY = null; }, { passive: true });
  }

  relayout() {
    if (this.config.layout === 'list' && this.active >= -1 && performance.now() > this.manualUntil) {
      this._follow(this.active, true);
    }
  }
}
