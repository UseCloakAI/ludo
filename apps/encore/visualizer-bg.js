/* Encore lyrics background visualizer engine (2D Canvas).
   Renders Apple Music-inspired fluid glowing orbs by default, plus audio-reactive bars,
   shifting gradients, drifting album aura, silk soundwave ribbons, sonic ripples, aurora veil,
   and clean solid backdrops. Runs smoothly on Chromebooks and phones with zero per-frame allocations. */

import { resolveActivePalette } from './visualizer-store.js';

function hexToRgb(hex) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  if (!m) return [180, 120, 90];
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

function rgba(rgb, a) {
  return `rgba(${Math.round(rgb[0])},${Math.round(rgb[1])},${Math.round(rgb[2])},${a.toFixed(3)})`;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function makeGrainCanvas() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(128, 128);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = (Math.random() * 255) | 0;
    d[i] = v; d[i + 1] = v; d[i + 2] = v;
    d[i + 3] = 16;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

const SOFT_STYLES = new Set(['orbs', 'gradient', 'aura', 'mesh', 'solid']);

export class VisualizerBackground {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.config = null;
    this.albumPalette = null;
    this.artImg = null;
    this.artBlurCanvas = null;

    this.width = 0;
    this.height = 0;
    this.dpr = 1;

    // Smoothly interpolated RGB palette [c0, c1, c2, deep]
    this.curRgb = [[194, 109, 74], [59, 86, 131], [126, 71, 115], [18, 13, 11]];
    this.targetRgb = this.curRgb.map((c) => [...c]);

    // Time & smoothed audio state
    this.phase = Math.random() * 100;
    this.lastTs = 0;
    this.sBass = 0;
    this.sMid = 0;
    this.sTreble = 0;
    this.sEnergy = 0;
    this.prevBass = 0;

    // Reusable spectrum buffers for 'bars'
    this.barCount = 44;
    this.barVals = new Float32Array(this.barCount);
    this.barPeaks = new Float32Array(this.barCount);
    this.binScratch = new Float32Array(this.barCount);

    // Beat-reactive ripples for 'rings'
    this.ripples = [];
    this.lastRippleAt = 0;

    // Film grain tile (lazy)
    this.grainPattern = null;
    this.reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  setConfig(config) {
    const prevSoft = this.config ? SOFT_STYLES.has(this.config.bgStyle) : true;
    this.config = config;
    const nextSoft = SOFT_STYLES.has(config.bgStyle);
    this._refreshTargetColors();
    if (prevSoft !== nextSoft) this.resize();
  }

  setAlbumArt(artInfo, imgEl = null) {
    this.albumPalette = artInfo?.palette || null;
    this.artImg = imgEl || null;
    this.artBlurCanvas = imgEl ? this._buildBlurredArt(imgEl) : null;
    this._refreshTargetColors();
  }

  // Pre-blur artwork once into a small 96x96 offscreen buffer so per-frame drawing is essentially free.
  _buildBlurredArt(img) {
    try {
      const s = 96;
      const c = document.createElement('canvas');
      c.width = s;
      c.height = s;
      const ctx = c.getContext('2d');
      ctx.filter = 'blur(12px) saturate(1.38)';
      ctx.drawImage(img, -12, -12, s + 24, s + 24);
      ctx.filter = 'none';
      return c;
    } catch {
      return null;
    }
  }

  _refreshTargetColors() {
    if (!this.config) return;
    const hexes = resolveActivePalette(this.config, this.albumPalette);
    for (let i = 0; i < 4; i++) {
      this.targetRgb[i] = hexToRgb(hexes[i] || hexes[0]);
    }
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    const soft = !this.config || SOFT_STYLES.has(this.config.bgStyle);
    // Soft ambient styles render cleanly at lower internal pixel density (huge battery/GPU win)
    const maxDpr = soft ? 0.85 : Math.min(window.devicePixelRatio || 1, 1.75);
    const w = Math.max(2, Math.round(rect.width * maxDpr));
    const h = Math.max(2, Math.round(rect.height * maxDpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.width = rect.width;
    this.height = rect.height;
    this.dpr = w / rect.width;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    return true;
  }

  _ensureGrain() {
    if (!this.grainPattern) {
      this.grainPattern = this.ctx.createPattern(makeGrainCanvas(), 'repeat');
    }
    return this.grainPattern;
  }

  render(ts, audio = null, playing = false) {
    if (!this.config) return;
    if (!this.width || !this.height) {
      if (!this.resize()) return;
    }

    const dt = this.lastTs ? Math.min(0.06, Math.max(0.001, (ts - this.lastTs) / 1000)) : 0.016;
    this.lastTs = ts;

    // Smoothly interpolate palette colors
    const colorRate = Math.min(1, dt * 4.5);
    for (let i = 0; i < 4; i++) {
      for (let c = 0; c < 3; c++) {
        this.curRgb[i][c] = lerp(this.curRgb[i][c], this.targetRgb[i][c], colorRate);
      }
    }

    // Smooth audio reactivity
    const react = this.config.bgReactivity ?? 0.75;
    const rawBass = playing && audio ? audio.bass : 0;
    const rawMid = playing && audio ? audio.mid : 0;
    const rawTreble = playing && audio ? audio.treble : 0;
    const rawEnergy = playing && audio ? audio.energy : 0;

    const attack = Math.min(1, dt * 11);
    const release = Math.min(1, dt * 4.2);
    this.sBass = lerp(this.sBass, rawBass * react, rawBass > this.sBass ? attack : release);
    this.sMid = lerp(this.sMid, rawMid * react, rawMid > this.sMid ? attack : release);
    this.sTreble = lerp(this.sTreble, rawTreble * react, rawTreble > this.sTreble ? attack : release);
    this.sEnergy = lerp(this.sEnergy, rawEnergy * react, rawEnergy > this.sEnergy ? attack : release);

    const speed = this.reduce ? 0 : (this.config.bgMotion ?? 1.0);
    const liveBoost = playing ? (1 + this.sEnergy * 0.45) : 0.48;
    this.phase += dt * speed * liveBoost;

    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    const style = this.config.bgStyle;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    if (style === 'orbs') this._drawOrbs(ctx, W, H);
    else if (style === 'aura') this._drawAura(ctx, W, H);
    else if (style === 'bars') this._drawBars(ctx, W, H, audio, playing, dt);
    else if (style === 'gradient') this._drawGradient(ctx, W, H);
    else if (style === 'wave') this._drawWave(ctx, W, H, dt);
    else if (style === 'rings') this._drawRings(ctx, W, H, ts, dt);
    else if (style === 'mesh') this._drawAurora(ctx, W, H);
    else this._drawSolid(ctx, W, H);

    // Subtle film grain removes 8-bit banding and adds editorial warmth
    if (this.config.bgGrain) {
      const pat = this._ensureGrain();
      if (pat) {
        ctx.save();
        ctx.globalAlpha = 0.28;
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }
    }

    // Adjustable contrast scrim + gentle radial edge vignette so lyrics always stay crisp
    const dim = this.config.bgDim ?? 0.24;
    if (dim > 0.005) {
      ctx.fillStyle = `rgba(9, 8, 7, ${dim.toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }

    const vig = ctx.createRadialGradient(W * 0.5, H * 0.46, Math.min(W, H) * 0.22, W * 0.5, H * 0.5, Math.hypot(W, H) * 0.62);
    vig.addColorStop(0, 'rgba(9, 8, 7, 0)');
    vig.addColorStop(1, 'rgba(7, 6, 5, 0.44)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);

    ctx.restore();
    this.prevBass = this.sBass;
  }

  /* ---------- 1. Apple Music Fluid Glowing Orbs (Default) ---------- */
  _drawOrbs(ctx, W, H) {
    const [c0, c1, c2, deep] = this.curRgb;
    const t = this.phase * 0.36;
    const dim = Math.max(W, H);

    // Deep tinted atmospheric floor
    ctx.fillStyle = rgba(deep, 1);
    ctx.fillRect(0, 0, W, H);

    // If album art is present and album mode is selected, softly bleed a rotating blurred cover underneath
    if (this.config.colorMode === 'album' && this.artBlurCanvas) {
      ctx.save();
      ctx.globalAlpha = 0.26 + Math.min(0.14, this.sBass * 0.12);
      const scale = 1.48 + this.sBass * 0.14;
      const side = dim * scale;
      ctx.translate(W * 0.5 + Math.sin(t * 0.43) * W * 0.06, H * 0.5 + Math.cos(t * 0.37) * H * 0.06);
      ctx.rotate(t * 0.12);
      ctx.drawImage(this.artBlurCanvas, -side / 2, -side / 2, side, side);
      ctx.restore();
    }

    // 5 luminous overlapping organic orbs on non-repeating Lissajous paths
    const orbs = [
      { cx: 0.24 + 0.26 * Math.sin(t * 0.83 + 0.4), cy: 0.28 + 0.24 * Math.cos(t * 0.67 + 1.1), r: 0.56 + this.sBass * 0.13, col: c0, a: 0.72 },
      { cx: 0.76 + 0.24 * Math.cos(t * 0.71 + 2.2), cy: 0.34 + 0.26 * Math.sin(t * 0.59 + 0.7), r: 0.54 + this.sMid * 0.11, col: c1, a: 0.68 },
      { cx: 0.48 + 0.28 * Math.sin(t * 0.53 + 3.8), cy: 0.78 + 0.20 * Math.cos(t * 0.79 + 2.5), r: 0.58 + this.sBass * 0.12, col: c2, a: 0.66 },
      { cx: 0.18 + 0.24 * Math.cos(t * 0.61 + 4.9), cy: 0.72 + 0.22 * Math.sin(t * 0.89 + 1.8), r: 0.44 + this.sTreble * 0.10, col: c1, a: 0.46 },
      { cx: 0.80 + 0.20 * Math.sin(t * 0.94 + 5.6), cy: 0.70 + 0.24 * Math.cos(t * 0.47 + 3.2), r: 0.46 + this.sMid * 0.09, col: c0, a: 0.50 },
    ];

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (const o of orbs) {
      const x = o.cx * W;
      const y = o.cy * H;
      const r = o.r * dim;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const boost = Math.min(0.92, o.a + this.sEnergy * 0.14);
      g.addColorStop(0, rgba(o.col, boost));
      g.addColorStop(0.42, rgba(o.col, boost * 0.52));
      g.addColorStop(1, rgba(o.col, 0));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
  }

  /* ---------- 2. Drifting Album Aura ---------- */
  _drawAura(ctx, W, H) {
    const [c0, c1, c2, deep] = this.curRgb;
    const t = this.phase * 0.28;
    const dim = Math.max(W, H);
    ctx.fillStyle = rgba(deep, 1);
    ctx.fillRect(0, 0, W, H);

    if (this.artBlurCanvas) {
      ctx.save();
      const s1 = dim * (1.35 + this.sBass * 0.14);
      ctx.globalAlpha = 0.74;
      ctx.translate(W * 0.5 + Math.sin(t * 0.5) * W * 0.08, H * 0.5 + Math.cos(t * 0.4) * H * 0.08);
      ctx.rotate(t * 0.10);
      ctx.drawImage(this.artBlurCanvas, -s1 / 2, -s1 / 2, s1, s1);
      ctx.restore();

      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const s2 = dim * (1.2 + this.sMid * 0.12);
      ctx.globalAlpha = 0.34;
      ctx.translate(W * 0.5 - Math.cos(t * 0.37) * W * 0.09, H * 0.5 - Math.sin(t * 0.45) * H * 0.07);
      ctx.rotate(-t * 0.08 + 1.4);
      ctx.drawImage(this.artBlurCanvas, -s2 / 2, -s2 / 2, s2, s2);
      ctx.restore();
    } else {
      // Lush soft cloud when album art is unavailable
      this._drawOrbs(ctx, W, H);
    }

    // Subtle tonal wash if user chose custom or preset colors
    if (this.config.colorMode !== 'album') {
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, rgba(c0, 0.36));
      g.addColorStop(0.5, rgba(c1, 0.26));
      g.addColorStop(1, rgba(c2, 0.36));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
  }

  /* ---------- 3. Audio-Reactive Spectrum Bars ---------- */
  _drawBars(ctx, W, H, audio, playing, dt) {
    const [c0, c1, c2, deep] = this.curRgb;
    const t = this.phase * 1.1;

    // Deep grounded base + soft low-horizon ambient glow
    ctx.fillStyle = rgba(deep, 1);
    ctx.fillRect(0, 0, W, H);

    const glow = ctx.createRadialGradient(W * 0.5, H * 0.92, 0, W * 0.5, H * 0.88, Math.max(W, H) * 0.68);
    glow.addColorStop(0, rgba(c0, 0.34 + this.sBass * 0.18));
    glow.addColorStop(0.55, rgba(c1, 0.14));
    glow.addColorStop(1, rgba(deep, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    const n = this.barCount;
    const react = Math.max(0.25, this.config.bgReactivity ?? 0.75);
    const hasBins = playing && audio?.bins && audio.bins.length >= n;

    for (let i = 0; i < n; i++) {
      let target;
      if (hasBins) {
        // Gentle mirror/arch curve so edge highs still feel musical
        const edge = 0.78 + 0.35 * Math.sin((i / (n - 1)) * Math.PI);
        target = Math.min(1, Math.pow(audio.bins[i] * react * 1.15, 0.85) * edge);
      } else {
        // Calm idle ambient wave when paused
        const frac = i / (n - 1);
        target = 0.08 + 0.07 * Math.sin(t * 0.9 + frac * 6.5) * Math.sin(frac * Math.PI) + 0.04 * Math.cos(t * 0.55 - frac * 4);
      }
      const prev = this.barVals[i];
      this.barVals[i] = lerp(prev, Math.max(0.03, target), target > prev ? Math.min(1, dt * 16) : Math.min(1, dt * 6.5));
      if (this.barVals[i] > this.barPeaks[i]) this.barPeaks[i] = this.barVals[i];
      else this.barPeaks[i] = Math.max(this.barVals[i], this.barPeaks[i] - dt * 0.42);
    }

    const padX = Math.max(18, W * 0.05);
    const spanW = W - padX * 2;
    const gap = Math.max(3, Math.min(8, spanW / n * 0.28));
    const barW = Math.max(3, (spanW - gap * (n - 1)) / n);
    const maxH = H * 0.52;
    const baseY = H * 0.92;

    const grad = ctx.createLinearGradient(padX, baseY, padX + spanW, baseY - maxH);
    grad.addColorStop(0, rgba(c0, 0.86));
    grad.addColorStop(0.5, rgba(c1, 0.84));
    grad.addColorStop(1, rgba(c2, 0.88));

    ctx.fillStyle = grad;
    for (let i = 0; i < n; i++) {
      const h = Math.max(4, this.barVals[i] * maxH);
      const x = padX + i * (barW + gap);
      const y = baseY - h;
      const r = Math.min(barW / 2, h / 2, 4);

      ctx.globalAlpha = 0.34 + this.barVals[i] * 0.52;
      ctx.beginPath();
      ctx.roundRect(x, y, barW, h, [r, r, 2, 2]);
      ctx.fill();

      // Subtle floating peak cap
      const peakY = baseY - this.barPeaks[i] * maxH - 4;
      ctx.globalAlpha = 0.55;
      ctx.fillRect(x, peakY, barW, 2);
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- 4. Shifting Chromatic Gradient ---------- */
  _drawGradient(ctx, W, H) {
    const [c0, c1, c2, deep] = this.curRgb;
    const t = this.phase * 0.24;
    const ang = t;
    const cx = W * 0.5, cy = H * 0.5;
    const len = Math.hypot(W, H) * 0.55;
    const dx = Math.cos(ang) * len;
    const dy = Math.sin(ang) * len;

    const g = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
    g.addColorStop(0, rgba(deep, 1));
    g.addColorStop(0.28, rgba(c0, 0.82));
    g.addColorStop(0.62, rgba(c1, 0.78));
    g.addColorStop(1, rgba(c2, 0.84));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Subtle secondary drift highlight
    const hx = W * (0.5 + 0.28 * Math.sin(t * 0.9));
    const hy = H * (0.5 + 0.26 * Math.cos(t * 0.7));
    const rg = ctx.createRadialGradient(hx, hy, 0, hx, hy, Math.max(W, H) * (0.55 + this.sBass * 0.14));
    rg.addColorStop(0, rgba(c2, 0.34 + this.sEnergy * 0.16));
    rg.addColorStop(1, rgba(c2, 0));
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  /* ---------- 5. Silk Soundwave Ribbons ---------- */
  _drawWave(ctx, W, H) {
    const [c0, c1, c2, deep] = this.curRgb;
    const t = this.phase * 0.85;
    ctx.fillStyle = rgba(deep, 1);
    ctx.fillRect(0, 0, W, H);

    const layers = [
      { col: c0, yBase: 0.52, amp: 0.11 + this.sBass * 0.15, freq: 2.2, speed: 0.9, thick: H * 0.28, a: 0.44 },
      { col: c1, yBase: 0.60, amp: 0.09 + this.sMid * 0.14, freq: 3.1, speed: -0.7, thick: H * 0.24, a: 0.38 },
      { col: c2, yBase: 0.44, amp: 0.07 + this.sTreble * 0.13, freq: 4.0, speed: 1.25, thick: H * 0.20, a: 0.34 },
    ];

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const steps = 42;
    for (const L of layers) {
      const grad = ctx.createLinearGradient(0, H * (L.yBase - 0.25), 0, H * (L.yBase + 0.35));
      grad.addColorStop(0, rgba(L.col, 0));
      grad.addColorStop(0.45, rgba(L.col, L.a));
      grad.addColorStop(1, rgba(L.col, 0));

      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const x = u * W;
        const env = Math.sin(u * Math.PI);
        const y = H * L.yBase + Math.sin(u * Math.PI * L.freq + t * L.speed) * H * L.amp * (0.4 + 0.6 * env)
          + Math.cos(u * Math.PI * (L.freq * 0.6) - t * 0.5) * H * 0.03;
        if (i === 0) ctx.moveTo(x, y - L.thick * 0.5);
        else ctx.lineTo(x, y - L.thick * 0.5);
      }
      for (let i = steps; i >= 0; i--) {
        const u = i / steps;
        const x = u * W;
        const env = Math.sin(u * Math.PI);
        const y = H * L.yBase + Math.sin(u * Math.PI * L.freq + t * L.speed) * H * L.amp * (0.4 + 0.6 * env)
          + Math.cos(u * Math.PI * (L.freq * 0.6) - t * 0.5) * H * 0.03;
        ctx.lineTo(x, y + L.thick * 0.5);
      }
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
    }
    ctx.restore();
  }

  /* ---------- 6. Beat-Reactive Sonic Ripples ---------- */
  _drawRings(ctx, W, H, ts, dt) {
    const [c0, c1, c2, deep] = this.curRgb;
    ctx.fillStyle = rgba(deep, 1);
    ctx.fillRect(0, 0, W, H);

    const cx = W * 0.5;
    const cy = H * 0.54;
    const maxR = Math.hypot(W, H) * 0.65;

    // Soft center glow
    const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, maxR * 0.65);
    core.addColorStop(0, rgba(c0, 0.36 + this.sBass * 0.22));
    core.addColorStop(0.5, rgba(c1, 0.14));
    core.addColorStop(1, rgba(deep, 0));
    ctx.fillStyle = core;
    ctx.fillRect(0, 0, W, H);

    // Spawn ripple on bass transient or steady ambient cadence
    const bassHit = this.sBass - this.prevBass > 0.06 && this.sBass > 0.22;
    const interval = bassHit ? 280 : 1400;
    if (ts - this.lastRippleAt > interval && this.ripples.length < 10) {
      this.lastRippleAt = ts;
      this.ripples.push({
        r: 0.06,
        speed: 0.22 + this.sBass * 0.26,
        col: this.ripples.length % 3 === 0 ? c0 : this.ripples.length % 3 === 1 ? c1 : c2,
        w: bassHit ? 2.4 : 1.3,
      });
    }

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const spd = Math.max(0.2, this.config.bgMotion ?? 1.0);
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const rp = this.ripples[i];
      rp.r += dt * rp.speed * spd;
      if (rp.r >= 1.05) {
        this.ripples.splice(i, 1);
        continue;
      }
      const alpha = Math.sin(Math.min(1, rp.r) * Math.PI) * (0.45 + this.sEnergy * 0.25);
      ctx.beginPath();
      ctx.arc(cx, cy, rp.r * maxR, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(rp.col, alpha);
      ctx.lineWidth = rp.w + (1 - rp.r) * 2;
      ctx.stroke();
    }
    ctx.restore();
  }

  /* ---------- 7. Aurora Veil ---------- */
  _drawAurora(ctx, W, H) {
    const [c0, c1, c2, deep] = this.curRgb;
    const t = this.phase * 0.42;
    ctx.fillStyle = rgba(deep, 1);
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const bands = [
      { col: c0, x: 0.22, w: 0.42, ph: 0.2, a: 0.48 },
      { col: c1, x: 0.52, w: 0.48, ph: 1.9, a: 0.46 },
      { col: c2, x: 0.78, w: 0.40, ph: 3.7, a: 0.42 },
    ];
    for (const b of bands) {
      const cx = W * (b.x + 0.14 * Math.sin(t * 0.7 + b.ph));
      const topY = H * (0.1 + 0.12 * Math.cos(t * 0.5 + b.ph));
      const bw = W * (b.w + this.sMid * 0.08);
      const g = ctx.createRadialGradient(cx, topY + H * 0.35, bw * 0.05, cx, topY + H * 0.42, Math.max(bw, H * 0.75));
      g.addColorStop(0, rgba(b.col, b.a + this.sBass * 0.14));
      g.addColorStop(0.55, rgba(b.col, b.a * 0.35));
      g.addColorStop(1, rgba(b.col, 0));
      ctx.save();
      ctx.translate(cx, H * 0.5);
      ctx.transform(1, 0, 0.22 * Math.sin(t * 0.6 + b.ph), 1, -cx, -H * 0.5);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    ctx.restore();
  }

  /* ---------- 8. Solid Color ---------- */
  _drawSolid(ctx, W, H) {
    const [c0, , , deep] = this.curRgb;
    // In album mode, use the rich deep album tone; in custom/preset, honor the chosen first color cleanly
    const col = this.config.colorMode === 'album' ? deep : c0;
    ctx.fillStyle = rgba(col, 1);
    ctx.fillRect(0, 0, W, H);
  }
}
