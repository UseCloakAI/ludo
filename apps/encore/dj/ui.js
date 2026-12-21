/* Small UI parts for DJ mode: knobs, waveform drawing, formatting. No app state here. */

export const fmtTime = (s) => {
  if (!Number.isFinite(s)) return '0:00';
  const neg = s < 0;
  s = Math.abs(s);
  const m = Math.floor(s / 60), x = Math.floor(s % 60);
  return `${neg ? '−' : ''}${m}:${String(x).padStart(2, '0')}`;
};
export const fmtBpm = (b) => (Number.isFinite(b) ? b.toFixed(b >= 100 ? 1 : 2) : '–');
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- Knob ----------
   A round control: drag up/down (Shift for fine), wheel, arrow keys, double-click/tap twice to reset.
   value in [min, max]; `center` draws the arc from the middle (EQ, filter). */
export class Knob {
  constructor(el, { min = -1, max = 1, value = 0, def = 0, center = true, label = '', step = 0.01, format = null, onInput }) {
    Object.assign(this, { el, min, max, value, def, center, onInput, step, format });
    el.classList.add('dj-knob');
    el.tabIndex = 0;
    el.setAttribute('role', 'slider');
    el.setAttribute('aria-label', label);
    el.setAttribute('aria-valuemin', String(min));
    el.setAttribute('aria-valuemax', String(max));
    el.innerHTML = `<svg viewBox="0 0 40 40" aria-hidden="true"><circle class="k-track" cx="20" cy="20" r="15"/><path class="k-arc"/><g class="k-cap"><circle cx="20" cy="20" r="11"/><line x1="20" y1="11.5" x2="20" y2="16"/></g></svg>`;
    this.arc = el.querySelector('.k-arc');
    this.cap = el.querySelector('.k-cap');
    let drag = null, lastTap = 0;
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const now = performance.now();
      if (now - lastTap < 300) { this.set(this.def, true); lastTap = 0; return; }
      lastTap = now;
      drag = { y: e.clientY, x: e.clientX, v: this.value, id: e.pointerId };
      el.setPointerCapture(e.pointerId);
      el.classList.add('is-active');
      e.preventDefault();
    });
    el.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const d = (drag.y - e.clientY) + (e.clientX - drag.x) * 0.5;
      const span = (this.max - this.min) / (e.shiftKey ? 600 : 160);
      this.set(drag.v + d * span, true);
    });
    const end = (e) => { if (drag && e.pointerId === drag.id) { drag = null; el.classList.remove('is-active'); } };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('dblclick', () => this.set(this.def, true));
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.set(this.value - Math.sign(e.deltaY) * (this.max - this.min) * (e.shiftKey ? 0.005 : 0.025), true);
    }, { passive: false });
    el.addEventListener('keydown', (e) => {
      const s = (this.max - this.min) * (e.shiftKey ? 0.1 : 0.025);
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); this.set(this.value + s, true); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); this.set(this.value - s, true); }
      else if (e.key === 'Home' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); this.set(this.def, true); }
    });
    this.draw();
  }

  set(v, fromUser = false) {
    v = Math.max(this.min, Math.min(this.max, v));
    // A little detent at the default, so hands find "flat" without looking.
    if (fromUser && Math.abs(v - this.def) < (this.max - this.min) * 0.012) v = this.def;
    if (v === this.value && !fromUser) return;
    this.value = v;
    this.draw();
    if (fromUser) this.onInput?.(v);
  }

  draw() {
    const f = (this.value - this.min) / (this.max - this.min);
    const a0 = -135, a = a0 + 270 * f;
    const from = this.center ? 0 : a0;
    const lo = Math.min(from, a), hi = Math.max(from, a);
    const pt = (deg) => { const r = (deg - 90) * Math.PI / 180; return `${20 + 15 * Math.cos(r)} ${20 + 15 * Math.sin(r)}`; };
    this.arc.setAttribute('d', hi - lo < 0.5 ? '' : `M ${pt(lo)} A 15 15 0 ${hi - lo > 180 ? 1 : 0} 1 ${pt(hi)}`);
    this.cap.setAttribute('transform', `rotate(${a} 20 20)`);
    this.el.setAttribute('aria-valuenow', this.value.toFixed(2));
    this.el.setAttribute('aria-valuetext', this.format ? this.format(this.value) : this.value.toFixed(2));
    this.el.classList.toggle('is-off', Math.abs(this.value - this.def) < 1e-6);
    this.el.classList.toggle('is-kill', this.center && this.min === -1 && this.value <= -0.99);
  }
}

/* ---------- Waveforms ---------- */

const C = {
  low: 'rgba(185, 178, 166, 0.42)',
  mid: 'rgba(237, 232, 223, 0.9)',
  high: 'rgba(255, 250, 242, 0.95)',
  played: 0.42,
  grid: 'rgba(255, 249, 238, 0.10)',
  bar: 'rgba(255, 249, 238, 0.26)',
  phrase: 'rgba(255, 249, 238, 0.55)',
  loop: 'rgba(255, 250, 242, 0.08)',
  cue: 'rgba(255, 250, 242, 0.9)',
  head: '#FFC27A',
  mark: 'rgba(255, 249, 238, 0.78)',
  region: 'rgba(255, 249, 238, 0.07)',
};

export function sizeCanvas(cv) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(cv.clientWidth * dpr)), h = Math.max(1, Math.round(cv.clientHeight * dpr));
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  return { w, h, dpr };
}

/* One deck's scrolling lane, drawn by beats so two decks at different tempos still line up beat for beat.
   area: { x, y, w, h }; pxPerBeat at device pixels; playX: where the playhead sits. */
export function drawLane(g, deck, pos, area, pxPerBeat, playX, { flip = false, live = false, region = null, markIn = false } = {}) {
  const t = deck.track;
  const { x, y, w, h } = area;
  if (!t) return;
  const a = t.analysis, wave = a.wave;
  const per = deck.period();
  const secPerPx = per / pxPerBeat;
  const mid = y + h / 2;
  const n = wave.low.length;
  // Waveform: the lows as a soft haze (they're loud in every song and would hide everything), the mids as the
  // bright body where hits and voices show, the highs as fine tips.
  for (let px = 0; px < w; px += 1) {
    const s = pos + (px - playX) * secPerPx;
    if (s < 0 || s >= t.duration) continue;
    const i = Math.min(n - 1, Math.floor(s * wave.rate));
    const lo = wave.low[i] / 255, md = wave.mid[i] / 255, hi = wave.high[i] / 255;
    const played = px < playX;
    g.globalAlpha = played ? C.played : 1;
    const hl = lo * h * 0.47, hm = md * h * 0.4, hh = hi * h * 0.4;
    g.fillStyle = C.low; g.fillRect(x + px, mid - hl, 1, hl * 2);
    g.fillStyle = C.mid; g.fillRect(x + px, mid - hm, 1, hm * 2);
    if (hh > 1.5) { const top = Math.max(hm, hh * 0.9); g.fillStyle = C.high; g.fillRect(x + px, mid - top, 1, 1.5); g.fillRect(x + px, mid + top - 1.5, 1, 1.5); }
  }
  g.globalAlpha = 1;
  // Loop region.
  if (deck.loop) {
    const lx = playX + (deck.loop.start - pos) / secPerPx, rx = playX + (deck.loop.end - pos) / secPerPx;
    g.fillStyle = C.loop; g.fillRect(x + Math.max(0, lx), y, Math.max(0, Math.min(w, rx) - Math.max(0, lx)), h);
  }
  // Grid: beats faint, bars stronger, phrases strongest with their number.
  const b0 = Math.floor(deck.barBeat(pos - playX * secPerPx)), b1 = Math.ceil(deck.barBeat(pos + (w - playX) * secPerPx));
  g.font = `${Math.round(10 * (window.devicePixelRatio || 1))}px Instrument Sans, system-ui, sans-serif`;
  g.textBaseline = flip ? 'bottom' : 'top';
  for (let b = b0; b <= b1; b++) {
    const s = deck.barPos(b);
    const px = playX + (s - pos) / secPerPx;
    if (px < 0 || px > w) continue;
    const phrase = ((b % 32) + 32) % 32 === 0, bar = ((b % 4) + 4) % 4 === 0;
    if (!bar && pxPerBeat < 6) continue;
    g.fillStyle = phrase ? C.phrase : bar ? C.bar : C.grid;
    const tick = phrase ? h : bar ? h * 0.32 : h * 0.14;
    if (flip) g.fillRect(x + px, y + h - tick, 1, tick); else g.fillRect(x + px, y, 1, tick);
    if (phrase && b >= 0) { g.fillStyle = C.phrase; g.fillText(String(b / 4 + 1), x + px + 4, flip ? y + h - 3 : y + 3); }
  }
  // The planned transition: its stretch of this song, and the mix-out / mix-in markers (drag them on the overview).
  if (region) {
    const lx = playX + (region[0] - pos) / secPerPx, rx = playX + (region[1] - pos) / secPerPx;
    const a = Math.max(0, lx), b = Math.min(w, rx);
    if (b > a) {
      g.fillStyle = C.region; g.fillRect(x + a, y, b - a, h);
      g.fillStyle = C.mark; g.fillRect(x + a, flip ? y + h - 3 : y, b - a, 3);
    }
  }
  const flag = (p, text) => {
    const px = playX + (p - pos) / secPerPx;
    if (px < -60 || px > w + 10) return;
    g.fillStyle = C.mark;
    for (let yy = 0; yy < h; yy += 6) g.fillRect(x + px, y + yy, 1.5, 3);
    g.fillText(text, x + px + 4, flip ? y + h - 30 : y + 30);
  };
  if (region) flag(region[0], 'Mix out');
  if (markIn) flag(deck.mixInPos(), 'Mix in');
  // Hot cues and the cue point.
  deck.hot.forEach((c, i) => {
    if (c == null) return;
    const px = playX + (c - pos) / secPerPx;
    if (px < -10 || px > w + 10) return;
    g.fillStyle = C.cue;
    g.fillRect(x + px, y, 1.5, h);
    g.fillText(String(i + 1), x + px + 3, flip ? y + h - 14 : y + 14);
  });
  void live;
}

export function drawPlayhead(g, x, y, h, dpr) {
  g.fillStyle = C.head;
  g.fillRect(Math.round(x - dpr), y, Math.max(2, Math.round(2 * dpr)), h);
}

/* The whole song, small: where you are, the cues and the suggested mix points. */
export function drawOverview(cv, deck, pos) {
  const g = cv.getContext('2d');
  const { w, h, dpr } = sizeCanvas(cv);
  g.clearRect(0, 0, w, h);
  const t = deck.track;
  if (!t) return;
  const wave = t.analysis.wave, n = wave.low.length;
  const mid = h / 2, px = (pos / t.duration) * w;
  for (let xx = 0; xx < w; xx++) {
    const i0 = Math.floor((xx / w) * n), i1 = Math.max(i0 + 1, Math.floor(((xx + 1) / w) * n));
    let m = 0, l = 0;
    for (let i = i0; i < i1; i++) { m = Math.max(m, wave.mid[i]); l = Math.max(l, wave.low[i]); }
    g.globalAlpha = xx < px ? 0.38 : 0.9;
    g.fillStyle = C.low; g.fillRect(xx, mid - (l / 255) * mid * 0.92, 1, (l / 255) * h * 0.92);
    g.fillStyle = C.mid; g.fillRect(xx, mid - (m / 255) * mid * 0.8, 1, (m / 255) * h * 0.8);
  }
  g.globalAlpha = 1;
  const mark = (s, color, wd = 1) => { g.fillStyle = color; g.fillRect(Math.round((s / t.duration) * w), 0, wd * dpr, h); };
  // Mix-in and mix-out markers: tall with a tab, so they read as things you can grab.
  for (const p of [deck.mixInPos(), deck.mixOutPos()]) {
    const xx = Math.round((p / t.duration) * w);
    g.fillStyle = C.mark; g.fillRect(xx - dpr * 0.75, 0, 1.5 * dpr, h);
    g.fillRect(xx - 3 * dpr, 0, 6 * dpr, 4 * dpr);
  }
  deck.hot.forEach((c) => c != null && mark(c, C.cue));
  if (deck.loop) { g.fillStyle = C.loop; g.fillRect((deck.loop.start / t.duration) * w, 0, ((deck.loop.end - deck.loop.start) / t.duration) * w, h); }
  mark(pos, C.head, 1.5);
}

/* ---------- Fader ----------
   A DJ fader: drag the cap (or anywhere on the track), wheel, arrows, double-click resets. Same interface as Knob
   (min, max, value, set) so MIDI and automation treat them alike. */
export class Fader {
  constructor(el, { min = 0, max = 1, value = 1, def = 1, vertical = true, label = '', onInput }) {
    Object.assign(this, { el, min, max, value, def, vertical, onInput });
    el.classList.add('dj-fader', vertical ? 'is-v' : 'is-h');
    el.tabIndex = 0;
    el.setAttribute('role', 'slider');
    el.setAttribute('aria-label', label);
    el.setAttribute('aria-orientation', vertical ? 'vertical' : 'horizontal');
    el.innerHTML = '<span class="f-track"><span class="f-fill"></span></span><span class="f-cap"></span>';
    this.cap = el.querySelector('.f-cap');
    this.fill = el.querySelector('.f-fill');
    let drag = null;
    const valAt = (e) => {
      const r = el.getBoundingClientRect();
      const f = vertical ? 1 - (e.clientY - r.top - 9) / Math.max(1, r.height - 18) : (e.clientX - r.left - 9) / Math.max(1, r.width - 18);
      return this.min + Math.max(0, Math.min(1, f)) * (this.max - this.min);
    };
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      el.setPointerCapture(e.pointerId);
      drag = e.pointerId;
      el.classList.add('is-active');
      this.set(valAt(e), true);
      e.preventDefault();
    });
    el.addEventListener('pointermove', (e) => { if (drag === e.pointerId) this.set(valAt(e), true); });
    const end = (e) => { if (drag === e.pointerId) { drag = null; el.classList.remove('is-active'); } };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('dblclick', () => this.set(this.def, true));
    el.addEventListener('wheel', (e) => { e.preventDefault(); this.set(this.value - Math.sign(e.deltaY) * (this.max - this.min) * 0.04, true); }, { passive: false });
    el.addEventListener('keydown', (e) => {
      const s = (this.max - this.min) * (e.shiftKey ? 0.2 : 0.05);
      const up = vertical ? 'ArrowUp' : 'ArrowRight', down = vertical ? 'ArrowDown' : 'ArrowLeft';
      if (e.key === up) { e.preventDefault(); e.stopPropagation(); this.set(this.value + s, true); }
      else if (e.key === down) { e.preventDefault(); e.stopPropagation(); this.set(this.value - s, true); }
    });
    this.draw();
  }
  set(v, fromUser = false) {
    v = Math.max(this.min, Math.min(this.max, v));
    if (v === this.value && !fromUser) return;
    this.value = v;
    this.draw();
    if (fromUser) this.onInput?.(v);
  }
  draw() {
    const f = (this.value - this.min) / (this.max - this.min);
    this.el.style.setProperty('--f', f.toFixed(4));
    this.el.setAttribute('aria-valuenow', this.value.toFixed(2));
  }
}
