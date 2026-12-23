/* One waveform: bars that are drawn only when their shape changes. Playing costs no drawing at all, the played part
   is a second copy uncovered by a transform. A new shape doesn't replace the old one, every bar travels to its new
   height from wherever it is, so shapes can change as often as a finger moves without a jump.

     const w = new Waveform(host);
     w.set(bins, { level, from });   // 0..1 heights; level scales them; from (0..1): the change spreads out from there
     w.progress(0.4);                // played part, with the playhead at its edge
     w.resize();                     // after the host changed size                                                  */

import { reduced } from './motion.js';

const RESPONSE = 0.36;                       // seconds, critically damped
const K = (2 * Math.PI / RESPONSE) ** 2, C = 4 * Math.PI / RESPONSE;
const STEP = 1 / 120;
const SPREAD = 0.34;                         // seconds for a spreading change to reach the far end

export class Waveform {
  constructor(host, { bins = 320, gap = 2.2, pitch = 5.2, pad = 18, least = 2.5 } = {}) {
    this.host = host;
    this.look = { gap, pitch, pad, least };
    this.now = new Float32Array(bins);       // bar heights as drawn
    this.goal = new Float32Array(bins);      // where they're heading
    this.speed = new Float32Array(bins);
    this.hold = null;                        // seconds each bar still waits (a spreading change)
    this.raf = 0;
    this.w = this.h = this.x = 0;
    host.classList.add('wave');
    host.innerHTML = '<canvas class="wave-rest"></canvas><span class="wave-lit"><canvas></canvas></span><i class="wave-head" aria-hidden="true"></i>';
    [this.rest, this.lit, this.head] = host.children;
    this.top = this.lit.firstChild;
    this.tick = this.tick.bind(this);
  }

  /* bins: heights 0..1 (null: flat). */
  set(bins, { level = 1, from = null, jump = false } = {}) {
    const n = this.goal.length;
    let moved = false;
    for (let i = 0; i < n; i++) {
      const v = bins ? Math.min(1.2, bins[Math.min(bins.length - 1, Math.floor(i * bins.length / n))] * level) : 0;
      if (Math.abs(v - this.goal[i]) > 0.0005) moved = true;
      this.goal[i] = v;
    }
    if (jump || reduced() || !this.w) {
      this.now.set(this.goal);
      this.speed.fill(0);
      this.hold = null;
      this.draw();
      return;
    }
    if (!moved) return;
    if (from != null) {
      this.hold = new Float32Array(n);
      for (let i = 0; i < n; i++) this.hold[i] = Math.abs(i / n - from) * SPREAD;
    }
    if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.tick); }
  }

  /* Start out looking like another waveform (a stem leaving the full song). */
  copy(other) {
    this.now.set(other.now);
    this.goal.set(other.now);
    this.draw();
  }

  tick(t) {
    const dt = Math.min(0.05, (t - this.last) / 1000);
    this.last = t;
    const { now, goal, speed, hold } = this;
    let busy = false;
    for (let i = 0; i < now.length; i++) {
      let left = dt;
      if (hold && hold[i] > 0) {
        left = dt - hold[i];
        hold[i] -= dt;
        if (left <= 0) { busy = true; continue; }
      }
      for (; left > 1e-5; left -= STEP) {
        const s = Math.min(STEP, left);
        speed[i] += (K * (goal[i] - now[i]) - C * speed[i]) * s;
        now[i] += speed[i] * s;
      }
      if (Math.abs(goal[i] - now[i]) > 0.002 || Math.abs(speed[i]) > 0.02) busy = true;
      else { now[i] = goal[i]; speed[i] = 0; }
    }
    if (!busy) this.hold = null;
    this.draw();
    this.raf = busy && this.host.isConnected ? requestAnimationFrame(this.tick) : 0;
  }

  resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (w < 2 || h < 2) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    Object.assign(this, { w, h, dpr });
    for (const c of [this.rest, this.top]) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    this.draw();
    this.x = this.at = -1;
    this.progress(this.played || 0);
  }

  draw() {
    if (!this.w) return;
    const { gap, pitch, pad, least } = this.look;
    const { now, w, h, dpr } = this;
    const count = Math.max(24, Math.min(now.length, Math.floor(w / pitch)));
    const step = now.length / count;
    const bar = Math.max(1.5, (w - gap * (count - 1)) / count);
    const full = Math.max(8, h - pad);
    const shape = new Path2D();
    for (let i = 0; i < count; i++) {
      const a = Math.floor(i * step), b = Math.max(a + 1, Math.floor((i + 1) * step));
      let sum = 0;
      for (let k = a; k < b; k++) sum += now[k];
      const v = Math.max(0, sum / (b - a));
      const tall = Math.min(h - 4, Math.max(least, v * full));
      shape.roundRect(i * (bar + gap), (h - tall) / 2, bar, tall, Math.min(bar / 2, tall / 2));
    }
    this.ink ||= getComputedStyle(this.host).color;
    for (const c of [this.rest, this.top]) {
      const g = c.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      g.fillStyle = this.ink;
      g.fill(shape);
    }
  }

  // The host's colour changed.
  recolour() { this.ink = null; this.draw(); }

  /* Uncover the played part. Whole pixels only, so the bars under the moving edge never shimmer. In percent, so
     while the layout is moving (the sidebar) all of it stretches together until resize() draws it sharp again. */
  progress(frac) {
    this.played = frac;
    if (!this.w) return;
    const at = Math.round(frac * this.w * this.dpr * 4) / (this.w * this.dpr * 4) * 100;
    if (at === this.at) return;
    this.at = at;
    this.head.style.transform = `translate3d(${at.toFixed(3)}%, 0, 0)`;
    const x = Math.round(frac * this.w * this.dpr) / (this.w * this.dpr) * 100;
    if (x === this.x) return;
    this.x = x;
    this.lit.style.transform = `translate3d(${(x - 100).toFixed(4)}%, 0, 0)`;
    this.top.style.transform = `translate3d(${(100 - x).toFixed(4)}%, 0, 0)`;
  }
}
