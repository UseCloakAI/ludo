/* Encore lyrics: timing + the Apple Music-style view.

   timeLyrics(data, { duration, vocals, mix }) turns what /api/encore/lyrics found into timed lines:
   - synced lyrics (LRC) are used as they are, nudged by a single offset when the isolated vocals clearly line up better;
   - plain lyrics are laid over where the voice is singing: a vocal envelope (the isolated vocals, else a quick
     mid-minus-side band-pass of the full mix), split into sung stretches, lines spread over them by syllables and
     snapped to where a phrase starts; with no audio at all it spreads them evenly (last resort).
   Words fill left to right inside the active line: from word stamps when the LRC has them, else by syllables.

   LyricsView renders them: big lines, the current one lit and filling word by word, the rest dimmed, the track
   gliding so the current line sits about a third of the way down. Scroll or swipe to look around (follow resumes
   after 3 s), tap a line to jump there. All per-frame work is one binary search and a few style writes. */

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
  // Line timings are only trusted when the lyrics' track length matches this audio within MATCH_SEC; any other
  // cut drifts. Otherwise the same lines are timed against the vocals (or the song) like plain lyrics.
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
  constructor(root, { onSeek } = {}) {
    this.root = root;
    this.onSeek = onSeek;
    this.track = document.createElement('div');
    this.track.className = 'lyr-track';
    this.foot = document.createElement('p');
    this.foot.className = 'lyr-note';
    root.append(this.track);
    this.lines = [];
    this.els = [];
    this.active = -2;
    this.y = 0;
    this.manualUntil = 0;
    this.reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this._bindScroll();
  }

  message(text, busy = false, detail = '') {
    this.static = false;
    this.lines = [];
    this.els = [];
    this.active = -2;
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
  }

  set(timed) {
    this.static = false;
    this.lines = timed.lines;
    this.track.innerHTML = '';
    this.els = this.lines.map((l, i) => {
      const div = document.createElement('div');
      if (l.gap) {
        div.className = 'lyr-line lyr-gap';
        div.innerHTML = '<span></span><span></span><span></span>';
      } else {
        div.className = 'lyr-line';
        for (const w of l.words) {
          const s = document.createElement('span');
          s.className = 'lyr-w';
          s.textContent = w.text;
          div.append(s, ' ');
        }
        div.addEventListener('click', () => this.onSeek?.(Math.max(0, l.t - 0.05)));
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
  }

  // Words only, no timing: a banner on top says why, nothing follows the song, the list scrolls by hand.
  setUntimed({ lines, banner, note }) {
    this.static = true;
    this.lines = [];
    this.els = [];
    this.active = -2;
    this.track.innerHTML = '';
    const top = document.createElement('p');
    top.className = 'lyr-banner';
    top.textContent = banner;
    this.track.append(top);
    for (const l of lines) {
      const div = document.createElement('div');
      div.className = 'lyr-line is-static';
      div.textContent = l.text;
      if (!l.text) div.classList.add('is-blank');
      this.track.append(div);
    }
    this.foot.textContent = note || '';
    this.track.append(this.foot);
    this.y = 0;
    this.track.classList.add('is-instant');
    this.track.style.transform = 'translate3d(0,0,0)';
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

  _follow(i, instant = false) {
    const el = this.els[Math.max(0, i)];
    if (!el) return;
    const target = -(el.offsetTop - this.root.clientHeight * 0.32);
    this.y = Math.min(0, target);
    this.track.classList.toggle('is-instant', instant || this.reduce);
    this.track.style.transform = `translate3d(0, ${this.y.toFixed(1)}px, 0)`;
  }

  // Called every frame while playing, and once after a seek or pause.
  update(time, { instant = false } = {}) {
    if (!this.lines.length) return;
    const t = time + LEAD;
    const i = this._index(t);
    if (i !== this.active) {
      const prev = this.els[this.active];
      if (prev) {
        prev.classList.remove('is-on');
        for (const w of prev.querySelectorAll('.lyr-w')) w.style.removeProperty('--p');
      }
      this.els.forEach((el, k) => el.classList.toggle('is-past', k < i));
      const cur = this.els[i];
      if (cur) cur.classList.add('is-on');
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
    const spans = el.children;
    for (let k = 0; k < line.words.length; k++) {
      const w = line.words[k];
      const p = t <= w.t ? 0 : t >= w.end ? 1 : (t - w.t) / (w.end - w.t);
      spans[k]?.style.setProperty('--p', p.toFixed(3));
    }
  }

  _bindScroll() {
    const nudge = (dy) => {
      if (!this.lines.length && !this.static) return;
      this.manualUntil = performance.now() + 3000;
      const min = -(this.track.scrollHeight - this.root.clientHeight * 0.5);
      this.y = Math.max(min, Math.min(0, this.y - dy));
      this.track.classList.add('is-instant');
      this.track.style.transform = `translate3d(0, ${this.y.toFixed(1)}px, 0)`;
      clearTimeout(this._back);
      this._back = setTimeout(() => {
        this.manualUntil = 0;
        if (!this.static) this._follow(this.active);
      }, 3000);
    };
    this.root.addEventListener('wheel', (e) => { e.preventDefault(); nudge(e.deltaY); }, { passive: false });
    let lastY = null;
    this.root.addEventListener('touchstart', (e) => { lastY = e.touches[0].clientY; }, { passive: true });
    this.root.addEventListener('touchmove', (e) => {
      if (lastY === null) return;
      const y = e.touches[0].clientY;
      nudge(lastY - y);
      lastY = y;
      e.preventDefault();
    }, { passive: false });
    this.root.addEventListener('touchend', () => { lastY = null; }, { passive: true });
  }

  relayout() {
    if (this.active >= -1 && performance.now() > this.manualUntil) this._follow(this.active, true);
  }
}
