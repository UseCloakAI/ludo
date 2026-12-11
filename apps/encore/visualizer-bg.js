/* Encore lyrics background visualizer engine (2D Canvas).
   Driven by EncorePlayer's 2048-point multi-band spectrogram & separated-stem RMS metering:
   distinct visual elements react separately to sub-bass/kick, bass, vocals, drums/low-mid,
   presence, and treble/hi-hat air across every backdrop style. */

import { resolveActivePalette } from './visualizer-store.js';

function hexToRgb(hex) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  if (!m) return [180, 120, 90];
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

function rgba(rgb, a) {
  return `rgba(${Math.round(rgb[0])},${Math.round(rgb[1])},${Math.round(rgb[2])},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpRgb(a, b, t) {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

function makeGrainCanvas() {
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 160;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(160, 160);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = (Math.random() * 255) | 0;
    d[i] = v; d[i + 1] = v; d[i + 2] = v;
    d[i + 3] = 46; // scaled cleanly by globalAlpha = bgNoise * 0.45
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

    // Smoothly interpolated RGB palette [c0 (bass), c1 (vocals), c2 (highs), deep]
    this.curRgb = [[194, 109, 74], [59, 86, 131], [126, 71, 115], [18, 13, 11]];
    this.targetRgb = this.curRgb.map((c) => [...c]);

    // Time & per-band smoothed musical state
    this.phase = Math.random() * 100;
    this.lastTs = 0;
    this.sSub = 0;
    this.sBass = 0;
    this.sLowMid = 0;
    this.sVocals = 0;
    this.sPresence = 0;
    this.sTreble = 0;
    this.sDrums = 0;
    this.sEnergy = 0;
    this.sKick = 0;
    this.sVocalFlux = 0;
    this.sHihat = 0;

    // 64-band log spectrum buffers for 'bars' and 'spectrogram'
    this.barCount = 64;
    this.barVals = new Float32Array(this.barCount);
    this.barPeaks = new Float32Array(this.barCount);

    // Offscreen scrolling waterfall canvas for real-time 'spectrogram' mode (240 time cols x 64 freq rows)
    this.specCanvas = null;
    this.specCtx = null;
    this.specColImg = null;
    this.specLastShift = 0;

    // Multi-band beat-reactive ripples for 'rings'
    this.ripples = [];
    this.lastKickRippleAt = 0;
    this.lastHihatRippleAt = 0;

    // Animated analog noise pattern
    this.grainPattern = null;
    this.grainOffX = 0;
    this.grainOffY = 0;
    this.lastGrainStep = 0;

    // Offscreen half-res buffer for multi-tap radial zoom blur
    this._radialCanvas = null;
    this._radialCtx = null;

    // Seasonal cinema particle pools (lazy-initialized)
    this._snow = null;
    this._bokeh = null;
    this._embers = null;
    this._scratchAt = 0;
    this._scratchX = 0.5;
    this._scratchAlpha = 0;

    this.reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.lite = false; // Ludo Performance Mode lite: lower resolution, fewer blur taps (see quality.js)
  }

  setLite(on) {
    if (this.lite === Boolean(on)) return;
    this.lite = Boolean(on);
    this.resize();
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
    const maxDpr = this.lite ? (soft ? 0.5 : 0.7) : (soft ? 0.85 : Math.min(window.devicePixelRatio || 1, 1.75));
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

  _ensureSpecCanvas() {
    if (this.specCanvas) return;
    this.specCanvas = document.createElement('canvas');
    this.specCanvas.width = 240;
    this.specCanvas.height = this.barCount;
    this.specCtx = this.specCanvas.getContext('2d', { alpha: false });
    this.specCtx.fillStyle = '#0B0A09';
    this.specCtx.fillRect(0, 0, 240, this.barCount);
    this.specColImg = this.specCtx.createImageData(1, this.barCount);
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

    // Per-band envelope followers tuned to each musical role
    const react = this.config.bgReactivity ?? 0.85;
    const on = Boolean(playing && audio);
    const follow = (cur, raw, atk, rel) => {
      const tgt = Math.min(1.5, (on ? (raw || 0) : 0) * react);
      const rate = tgt > cur ? Math.min(1, dt * atk) : Math.min(1, dt * rel);
      return lerp(cur, tgt, rate);
    };

    // Fast punch on sub/kick/hi-hats; lyrical glide on vocals; steady body on bass/lowMid
    this.sSub = follow(this.sSub, audio?.subBass, 18, 5.5);
    this.sBass = follow(this.sBass, audio?.bass, 14, 4.8);
    this.sLowMid = follow(this.sLowMid, audio?.lowMid, 11, 4.2);
    this.sVocals = follow(this.sVocals, audio?.vocals, 10, 3.8);
    this.sPresence = follow(this.sPresence, audio?.presence, 14, 5.5);
    this.sTreble = follow(this.sTreble, audio?.treble, 18, 6.8);
    this.sDrums = follow(this.sDrums, audio?.drums, 20, 6.5);
    this.sEnergy = follow(this.sEnergy, audio?.energy, 11, 4.0);
    this.sKick = follow(this.sKick, audio?.kickFlux, 28, 7.5);
    this.sVocalFlux = follow(this.sVocalFlux, audio?.vocalFlux, 16, 5.0);
    this.sHihat = follow(this.sHihat, audio?.hihatFlux, 26, 8.5);

    const speed = this.reduce ? 0 : (this.config.bgMotion ?? 1.0);
    const liveBoost = playing ? (0.95 + this.sEnergy * 0.55 + this.sKick * 0.25) : 0.45;
    this.phase += dt * speed * liveBoost;

    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    const style = this.config.bgStyle;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    if (style === 'orbs') this._drawOrbs(ctx, W, H);
    else if (style === 'spectrogram') this._drawSpectrogram(ctx, W, H, audio, playing, ts, dt);
    else if (style === 'aura') this._drawAura(ctx, W, H);
    else if (style === 'bars') this._drawBars(ctx, W, H, audio, playing, dt);
    else if (style === 'gradient') this._drawGradient(ctx, W, H);
    else if (style === 'wave') this._drawWave(ctx, W, H, audio, playing);
    else if (style === 'rings') this._drawRings(ctx, W, H, ts, dt);
    else if (style === 'mesh') this._drawAurora(ctx, W, H);
    else if (style === 'christmas') this._drawChristmas(ctx, W, H, dt);
    else if (style === 'halloween') this._drawHalloween(ctx, W, H, ts, dt);
    else this._drawSolid(ctx, W, H);

    // Multi-tap optical radial zoom blur (radiates outward from center, keeping focal core clean)
    const rbTarget = this.config.radialBlurTarget;
    const rbAmt = this.config.radialBlurIntensity ?? 0;
    if ((rbTarget === 'bg' || rbTarget === 'both') && rbAmt > 0.01) {
      this._applyRadialBlur(ctx, W, H, rbAmt);
    }

    // Continuous analog film noise overlay (animated at ~15fps when motion > 0)
    const noiseAmt = this.config.bgNoise ?? 0.28;
    if (noiseAmt > 0.005) {
      const pat = this._ensureGrain();
      if (pat) {
        if (!this.reduce && speed > 0 && ts - this.lastGrainStep > 66) {
          this.lastGrainStep = ts;
          this.grainOffX = (Math.random() * 160) | 0;
          this.grainOffY = (Math.random() * 160) | 0;
        }
        ctx.save();
        ctx.globalAlpha = Math.min(0.85, noiseAmt * 0.65);
        ctx.translate(this.grainOffX, this.grainOffY);
        ctx.fillStyle = pat;
        ctx.fillRect(-this.grainOffX, -this.grainOffY, W + 160, H + 160);
        ctx.restore();
      }
    }

    // Adjustable contrast scrim + soft edge vignette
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
  }

  /* ---------- 1. Apple Music Fluid Glowing Orbs (Multi-Band Split!) ---------- */
  _drawOrbs(ctx, W, H) {
    const [c0, c1, c2, deep] = this.curRgb;
    const t = this.phase * 0.36;
    const dim = Math.max(W, H);

    // Deep atmospheric floor subtly lifted by sub-bass warmth
    ctx.fillStyle = rgba(deep, 1);
    ctx.fillRect(0, 0, W, H);

    // Blurred drifting album cover underneath — gently pumps on sub-bass/kick hits
    if (this.config.colorMode === 'album' && this.artBlurCanvas) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.46, 0.24 + this.sBass * 0.14 + this.sKick * 0.08);
      const scale = 1.44 + this.sSub * 0.14 + this.sKick * 0.10;
      const side = dim * scale;
      ctx.translate(
        W * 0.5 + Math.sin(t * 0.43) * W * 0.06,
        H * 0.5 + Math.cos(t * 0.37) * H * 0.06 - this.sVocals * H * 0.025,
      );
      ctx.rotate(t * 0.12);
      ctx.drawImage(this.artBlurCanvas, -side / 2, -side / 2, side, side);
      ctx.restore();
    }

    // Each orb reacts to its own musical part of the spectrogram:
    const orbs = [
      // 1. BASS / KICK FOUNDATION (lower-left): heavy swell & punch on kick + bassline
      {
        cx: 0.24 + 0.22 * Math.sin(t * 0.78 + 0.4),
        cy: 0.72 + 0.16 * Math.cos(t * 0.62 + 1.1) - this.sKick * 0.05,
        r: 0.46 + this.sBass * 0.22 + this.sKick * 0.14,
        col: c0,
        a: 0.52 + this.sBass * 0.30 + this.sKick * 0.16,
      },
      // 2. VOCALS CORE BLOOM (central focal zone): swells warmly behind the active lyric when singing!
      {
        cx: 0.48 + 0.20 * Math.cos(t * 0.56 + 2.2),
        cy: 0.42 + 0.18 * Math.sin(t * 0.52 + 0.7) - this.sVocals * 0.06,
        r: 0.40 + this.sVocals * 0.26 + this.sVocalFlux * 0.08,
        col: c1,
        a: 0.44 + this.sVocals * 0.38 + this.sVocalFlux * 0.12,
      },
      // 3. DRUMS & LOW-MID GROOVE (lower-right): bounces with snare body & rhythm instruments
      {
        cx: 0.76 + 0.18 * Math.sin(t * 0.63 + 3.8),
        cy: 0.68 + 0.18 * Math.cos(t * 0.74 + 2.5),
        r: 0.42 + this.sDrums * 0.18 + this.sLowMid * 0.14,
        col: c2,
        a: 0.46 + this.sDrums * 0.28 + this.sLowMid * 0.14,
      },
      // 4. PRESENCE / HARMONICS (upper-left): guitars, synths & vocal clarity
      {
        cx: 0.22 + 0.20 * Math.cos(t * 0.69 + 4.9),
        cy: 0.26 + 0.18 * Math.sin(t * 0.85 + 1.8),
        r: 0.34 + this.sPresence * 0.20,
        col: lerpRgb(c0, c1, 0.55),
        a: 0.32 + this.sPresence * 0.32,
      },
      // 5. TREBLE / HI-HAT AIR SHIMMER (upper-right): crisp luminous highlights on cymbals & sparkle
      {
        cx: 0.78 + 0.16 * Math.sin(t * 0.96 + 5.6),
        cy: 0.24 + 0.18 * Math.cos(t * 0.58 + 3.2),
        r: 0.28 + this.sTreble * 0.18 + this.sHihat * 0.14,
        col: lerpRgb(c2, [255, 246, 232], 0.25),
        a: 0.26 + this.sTreble * 0.34 + this.sHihat * 0.24,
      },
    ];

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (const o of orbs) {
      const x = o.cx * W;
      const y = o.cy * H;
      const r = o.r * dim;
      const alpha = Math.min(0.95, o.a);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, rgba(o.col, alpha));
      g.addColorStop(0.42, rgba(o.col, alpha * 0.48));
      g.addColorStop(1, rgba(o.col, 0));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
  }

  /* ---------- 2. Real-Time Scrolling Spectrogram Waterfall ---------- */
  _drawSpectrogram(ctx, W, H, audio, playing, ts, dt) {
    this._ensureSpecCanvas();
    const [c0, c1, c2, deep] = this.curRgb;
    const n = this.barCount;
    const react = Math.max(0.2, this.config.bgReactivity ?? 0.85);
    const hasBins = playing && audio?.bins && audio.bins.length >= n;
    const t = this.phase * 1.1;

    // Update smoothed 64-band log spectrum
    for (let i = 0; i < n; i++) {
      let tgt;
      if (hasBins) {
        tgt = Math.min(1, audio.bins[i] * react * 1.18);
      } else {
        const u = i / (n - 1);
        tgt = 0.06 + 0.06 * Math.sin(t * 0.8 + u * 5.2) * Math.sin(u * Math.PI);
      }
      const prev = this.barVals[i];
      this.barVals[i] = lerp(prev, tgt, tgt > prev ? Math.min(1, dt * 22) : Math.min(1, dt * 8));
    }

    // Shift offscreen waterfall left by 1px at ~45fps (smooth, crisp, near-zero CPU)
    const speed = Math.max(0.25, this.config.bgMotion ?? 1.0);
    const shiftMs = Math.max(14, 28 / speed);
    if (!this.reduce && ts - this.specLastShift >= shiftMs) {
      this.specLastShift = ts;
      const sc = this.specCtx;
      const sw = this.specCanvas.width;
      sc.drawImage(this.specCanvas, 1, 0, sw - 1, n, 0, 0, sw - 1, n);

      const d = this.specColImg.data;
      for (let i = 0; i < n; i++) {
        // Low frequencies (bass) at bottom, vocals in middle, treble/air at top
        const row = n - 1 - i;
        const frac = i / (n - 1);
        const v = Math.min(1, Math.pow(this.barVals[i], 0.92));

        // Band color mapping: 0..0.32 Bass (c0), 0.32..0.72 Vocals/Mids (c1), 0.72..1.0 Highs (c2)
        const baseCol = frac < 0.45
          ? lerpRgb(c0, c1, frac / 0.45)
          : lerpRgb(c1, c2, (frac - 0.45) / 0.55);

        // Hot luminance core on strong peaks
        const hot = Math.max(0, (v - 0.55) / 0.45);
        const r = lerp(deep[0], lerp(baseCol[0], 255, hot * 0.48), v);
        const g = lerp(deep[1], lerp(baseCol[1], 246, hot * 0.42), v);
        const b = lerp(deep[2], lerp(baseCol[2], 232, hot * 0.36), v);

        const off = row * 4;
        d[off] = r;
        d[off + 1] = g;
        d[off + 2] = b;
        d[off + 3] = 255;
      }
      sc.putImageData(this.specColImg, sw - 1, 0);
    }

    // Draw scaled waterfall smoothly across stage
    ctx.fillStyle = rgba(deep, 1);
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.specCanvas, 0, 0, W, H);
    ctx.restore();

    // Subtle live leading-edge frequency ridge on the right edge (makes live reaction razor-obvious)
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const y = H - (i / (n - 1)) * H;
      const x = W - this.barVals[i] * Math.min(96, W * 0.14);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.lineTo(W, 0);
    ctx.lineTo(W, H);
    ctx.closePath();
    const edgeG = ctx.createLinearGradient(0, H, 0, 0);
    edgeG.addColorStop(0, rgba(c0, 0.42));
    edgeG.addColorStop(0.5, rgba(c1, 0.42));
    edgeG.addColorStop(1, rgba(c2, 0.44));
    ctx.fillStyle = edgeG;
    ctx.fill();
    ctx.restore();
  }

  /* ---------- 3. Drifting Album Aura (Kick Breath + Vocal Veil) ---------- */
  _drawAura(ctx, W, H) {
    const [c0, c1, c2, deep] = this.curRgb;
    const t = this.phase * 0.28;
    const dim = Math.max(W, H);
    ctx.fillStyle = rgba(deep, 1);
    ctx.fillRect(0, 0, W, H);

    if (this.artBlurCanvas) {
      ctx.save();
      const s1 = dim * (1.32 + this.sSub * 0.16 + this.sKick * 0.12);
      ctx.globalAlpha = 0.74;
      ctx.translate(W * 0.5 + Math.sin(t * 0.5) * W * 0.08, H * 0.5 + Math.cos(t * 0.4) * H * 0.08);
      ctx.rotate(t * 0.10);
      ctx.drawImage(this.artBlurCanvas, -s1 / 2, -s1 / 2, s1, s1);
      ctx.restore();

      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const s2 = dim * (1.16 + this.sVocals * 0.18);
      ctx.globalAlpha = 0.22 + this.sVocals * 0.30;
      ctx.translate(W * 0.5 - Math.cos(t * 0.37) * W * 0.09, H * 0.5 - Math.sin(t * 0.45) * H * 0.07);
      ctx.rotate(-t * 0.08 + 1.4);
      ctx.drawImage(this.artBlurCanvas, -s2 / 2, -s2 / 2, s2, s2);
      ctx.restore();
    } else {
      this._drawOrbs(ctx, W, H);
    }

    if (this.config.colorMode !== 'album') {
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, rgba(c0, 0.34 + this.sBass * 0.12));
      g.addColorStop(0.5, rgba(c1, 0.26 + this.sVocals * 0.14));
      g.addColorStop(1, rgba(c2, 0.34 + this.sTreble * 0.12));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
  }

  /* ---------- 4. 64-Band Log Spectrogram Bars (Bass / Vocals / Highs Split) ---------- */
  _drawBars(ctx, W, H, audio, playing, dt) {
    const [c0, c1, c2, deep] = this.curRgb;
    const t = this.phase * 1.1;

    ctx.fillStyle = rgba(deep, 1);
    ctx.fillRect(0, 0, W, H);

    // Distinct horizon glows: bass floor on left, vocal bloom in center, treble shimmer on right
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const gBass = ctx.createRadialGradient(W * 0.18, H * 0.90, 0, W * 0.18, H * 0.88, W * 0.42);
    gBass.addColorStop(0, rgba(c0, 0.24 + this.sBass * 0.28 + this.sKick * 0.16));
    gBass.addColorStop(1, rgba(c0, 0));
    ctx.fillStyle = gBass;
    ctx.fillRect(0, 0, W, H);

    const gVoc = ctx.createRadialGradient(W * 0.52, H * 0.72, 0, W * 0.52, H * 0.72, W * 0.44);
    gVoc.addColorStop(0, rgba(c1, 0.16 + this.sVocals * 0.32));
    gVoc.addColorStop(1, rgba(c1, 0));
    ctx.fillStyle = gVoc;
    ctx.fillRect(0, 0, W, H);

    const gHigh = ctx.createRadialGradient(W * 0.84, H * 0.86, 0, W * 0.84, H * 0.86, W * 0.34);
    gHigh.addColorStop(0, rgba(c2, 0.14 + this.sTreble * 0.26 + this.sHihat * 0.18));
    gHigh.addColorStop(1, rgba(c2, 0));
    ctx.fillStyle = gHigh;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    const n = this.barCount;
    const react = Math.max(0.25, this.config.bgReactivity ?? 0.85);
    const hasBins = playing && audio?.bins && audio.bins.length >= n;

    for (let i = 0; i < n; i++) {
      let target;
      if (hasBins) {
        target = Math.min(1, audio.bins[i] * react * 1.15);
      } else {
        const frac = i / (n - 1);
        target = 0.06 + 0.07 * Math.sin(t * 0.9 + frac * 6.5) * Math.sin(frac * Math.PI) + 0.03 * Math.cos(t * 0.55 - frac * 4);
      }
      const prev = this.barVals[i];
      this.barVals[i] = lerp(prev, Math.max(0.025, target), target > prev ? Math.min(1, dt * 20) : Math.min(1, dt * 7.5));
      if (this.barVals[i] > this.barPeaks[i]) this.barPeaks[i] = this.barVals[i];
      else this.barPeaks[i] = Math.max(this.barVals[i], this.barPeaks[i] - dt * 0.48);
    }

    const padX = Math.max(18, W * 0.045);
    const spanW = W - padX * 2;
    const gap = Math.max(2, Math.min(6, (spanW / n) * 0.28));
    const barW = Math.max(2, (spanW - gap * (n - 1)) / n);
    const maxH = H * 0.54;
    const baseY = H * 0.88;

    for (let i = 0; i < n; i++) {
      const frac = i / (n - 1);
      const col = frac < 0.45
        ? lerpRgb(c0, c1, frac / 0.45)
        : lerpRgb(c1, c2, (frac - 0.45) / 0.55);

      const v = this.barVals[i];
      const h = Math.max(3, v * maxH);
      const x = padX + i * (barW + gap);
      const y = baseY - h;
      const r = Math.min(barW / 2, h / 2, 3.5);

      ctx.fillStyle = rgba(col, 0.34 + v * 0.58);
      ctx.beginPath();
      ctx.roundRect(x, y, barW, h, [r, r, 1.5, 1.5]);
      ctx.fill();

      // Subtle mirrored reflection below baseline
      const refH = Math.min(H - baseY - 4, h * 0.24);
      if (refH > 2) {
        ctx.fillStyle = rgba(col, 0.10 + v * 0.14);
        ctx.fillRect(x, baseY + 3, barW, refH);
      }

      // Crisp floating peak cap
      const peakY = baseY - this.barPeaks[i] * maxH - 4;
      ctx.fillStyle = rgba(lerpRgb(col, [255, 250, 240], 0.38), 0.65);
      ctx.fillRect(x, peakY, barW, 2);
    }
  }

  /* ---------- 5. Shifting Chromatic Gradient (Multi-Band Luminance) ---------- */
  _drawGradient(ctx, W, H) {
    const [c0, c1, c2, deep] = this.curRgb;
    const t = this.phase * 0.24;
    const ang = t + this.sVocals * 0.18;
    const cx = W * 0.5, cy = H * 0.5;
    const len = Math.hypot(W, H) * 0.56;
    const dx = Math.cos(ang) * len;
    const dy = Math.sin(ang) * len;

    const g = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
    g.addColorStop(0, rgba(deep, 1));
    g.addColorStop(0.28, rgba(c0, Math.min(1, 0.68 + this.sBass * 0.26)));
    g.addColorStop(0.62, rgba(c1, Math.min(1, 0.66 + this.sVocals * 0.28)));
    g.addColorStop(1, rgba(c2, Math.min(1, 0.68 + this.sTreble * 0.26)));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Vocal focal highlight + subtle bass pulse
    const hx = W * (0.5 + 0.26 * Math.sin(t * 0.9));
    const hy = H * (0.48 + 0.22 * Math.cos(t * 0.7));
    const rg = ctx.createRadialGradient(hx, hy, 0, hx, hy, Math.max(W, H) * (0.45 + this.sVocals * 0.22 + this.sKick * 0.10));
    rg.addColorStop(0, rgba(c1, Math.min(0.68, 0.22 + this.sVocals * 0.34)));
    rg.addColorStop(1, rgba(c1, 0));
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  /* ---------- 6. Multi-Band Silk Ribbons (Bass Wave / Vocal Silk / Treble Thread) ---------- */
  _drawWave(ctx, W, H, audio, playing) {
    const [c0, c1, c2, deep] = this.curRgb;
    const t = this.phase * 0.85;
    ctx.fillStyle = rgba(deep, 1);
    ctx.fillRect(0, 0, W, H);

    const wave = playing && audio?.waveform ? audio.waveform : null;
    const react = this.config.bgReactivity ?? 0.85;

    const layers = [
      // Lower ribbon: Bass + actual live time-domain audio waveform!
      { col: c0, yBase: 0.64, amp: 0.08 + this.sBass * 0.16 + this.sKick * 0.07, freq: 2.0, speed: 0.85, thick: H * (0.20 + this.sSub * 0.14), a: 0.36 + this.sBass * 0.28, useWave: true },
      // Center ribbon: Vocals harmonic ribbon
      { col: c1, yBase: 0.48, amp: 0.07 + this.sVocals * 0.17, freq: 3.2, speed: -0.75, thick: H * (0.16 + this.sVocals * 0.14), a: 0.32 + this.sVocals * 0.34, useWave: false },
      // Upper ribbon: Treble / Hi-hat fine luminous filament
      { col: c2, yBase: 0.34, amp: 0.05 + this.sTreble * 0.14 + this.sHihat * 0.08, freq: 5.2, speed: 1.45, thick: H * (0.10 + this.sTreble * 0.10), a: 0.26 + this.sTreble * 0.32 + this.sHihat * 0.18, useWave: false },
    ];

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const steps = 60;
    for (const L of layers) {
      const grad = ctx.createLinearGradient(0, H * (L.yBase - 0.25), 0, H * (L.yBase + 0.32));
      grad.addColorStop(0, rgba(L.col, 0));
      grad.addColorStop(0.5, rgba(L.col, Math.min(0.88, L.a)));
      grad.addColorStop(1, rgba(L.col, 0));

      const yAt = (i) => {
        const u = i / steps;
        const env = Math.sin(u * Math.PI);
        let y = H * L.yBase
          + Math.sin(u * Math.PI * L.freq + t * L.speed) * H * L.amp * (0.35 + 0.65 * env)
          + Math.cos(u * Math.PI * (L.freq * 0.62) - t * 0.5) * H * 0.025;
        if (L.useWave && wave) {
          const wi = Math.min(wave.length - 1, Math.floor(u * wave.length));
          y += wave[wi] * H * 0.16 * react * env;
        }
        return y;
      };

      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const x = (i / steps) * W;
        const y = yAt(i);
        if (i === 0) ctx.moveTo(x, y - L.thick * 0.5);
        else ctx.lineTo(x, y - L.thick * 0.5);
      }
      for (let i = steps; i >= 0; i--) {
        const x = (i / steps) * W;
        const y = yAt(i);
        ctx.lineTo(x, y + L.thick * 0.5);
      }
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
    }
    ctx.restore();
  }

  /* ---------- 7. Multi-Source Sonic Ripples (Kick Rings / Vocal Halo / Hi-Hat Shimmer) ---------- */
  _drawRings(ctx, W, H, ts, dt) {
    const [c0, c1, c2, deep] = this.curRgb;
    ctx.fillStyle = rgba(deep, 1);
    ctx.fillRect(0, 0, W, H);

    const cx = W * 0.5;
    const cy = H * 0.54;
    const maxR = Math.hypot(W, H) * 0.65;

    // Breathing vocal core halo in the center
    const vocR = maxR * (0.28 + this.sVocals * 0.34);
    const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, vocR);
    core.addColorStop(0, rgba(c1, 0.24 + this.sVocals * 0.42));
    core.addColorStop(0.55, rgba(c0, 0.12 + this.sBass * 0.20));
    core.addColorStop(1, rgba(deep, 0));
    ctx.fillStyle = core;
    ctx.fillRect(0, 0, W, H);

    // Kick drum transient -> wide warm bass ring
    const kickHit = this.sKick > 0.24;
    if (ts - this.lastKickRippleAt > (kickHit ? 260 : 1550) && this.ripples.length < 14) {
      this.lastKickRippleAt = ts;
      this.ripples.push({
        r: 0.05,
        speed: 0.24 + this.sBass * 0.28,
        col: c0,
        w: kickHit ? 3.2 : 1.5,
        alpha: kickHit ? 0.72 : 0.36,
      });
    }

    // Hi-hat / snare shimmer transient -> thin fast crisp outer ring
    if (this.sHihat > 0.22 && ts - this.lastHihatRippleAt > 210 && this.ripples.length < 14) {
      this.lastHihatRippleAt = ts;
      this.ripples.push({
        r: 0.14,
        speed: 0.40 + this.sTreble * 0.32,
        col: lerpRgb(c2, [255, 248, 236], 0.3),
        w: 1.1,
        alpha: 0.52 + this.sHihat * 0.32,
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
      const a = Math.sin(Math.min(1, rp.r) * Math.PI) * rp.alpha;
      ctx.beginPath();
      ctx.arc(cx, cy, rp.r * maxR, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(rp.col, a);
      ctx.lineWidth = rp.w + (1 - rp.r) * 1.8;
      ctx.stroke();
    }
    ctx.restore();
  }

  /* ---------- 8. Aurora Veil (Left = Bass, Center = Vocals, Right = Treble) ---------- */
  _drawAurora(ctx, W, H) {
    const [c0, c1, c2, deep] = this.curRgb;
    const t = this.phase * 0.42;
    ctx.fillStyle = rgba(deep, 1);
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const bands = [
      { col: c0, x: 0.20, w: 0.38 + this.sBass * 0.16, ph: 0.2, a: 0.34 + this.sBass * 0.36 + this.sKick * 0.14 },
      { col: c1, x: 0.50, w: 0.40 + this.sVocals * 0.20, ph: 1.9, a: 0.34 + this.sVocals * 0.42 },
      { col: c2, x: 0.80, w: 0.34 + this.sTreble * 0.16, ph: 3.7, a: 0.30 + this.sTreble * 0.36 + this.sHihat * 0.20 },
    ];
    for (const b of bands) {
      const cx = W * (b.x + 0.12 * Math.sin(t * 0.7 + b.ph));
      const topY = H * (0.1 + 0.12 * Math.cos(t * 0.5 + b.ph));
      const bw = W * b.w;
      const g = ctx.createRadialGradient(cx, topY + H * 0.35, bw * 0.05, cx, topY + H * 0.42, Math.max(bw, H * 0.76));
      g.addColorStop(0, rgba(b.col, Math.min(0.92, b.a)));
      g.addColorStop(0.55, rgba(b.col, Math.min(0.45, b.a * 0.38)));
      g.addColorStop(1, rgba(b.col, 0));
      ctx.save();
      ctx.translate(cx, H * 0.5);
      ctx.transform(1, 0, 0.20 * Math.sin(t * 0.6 + b.ph), 1, -cx, -H * 0.5);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    ctx.restore();
  }

  /* ---------- 9. Christmas — 35mm Winter Hearth, Optical Bokeh & Parallax Snow ---------- */
  _ensureChristmasParticles() {
    if (this._snow && this._bokeh) return;
    // 70 snow particles across 3 optical depth layers
    this._snow = Array.from({ length: 70 }, (_, i) => {
      const layer = i < 38 ? 0 : i < 60 ? 1 : 2; // 0: distant fine, 1: mid crisp, 2: foreground soft bokeh
      return {
        x: Math.random(),
        y: Math.random(),
        r: layer === 0 ? 0.9 + Math.random() * 0.9 : layer === 1 ? 1.8 + Math.random() * 1.4 : 3.6 + Math.random() * 2.8,
        vy: layer === 0 ? 0.018 + Math.random() * 0.014 : layer === 1 ? 0.032 + Math.random() * 0.022 : 0.052 + Math.random() * 0.028,
        sway: 0.4 + Math.random() * 0.9,
        ph: Math.random() * Math.PI * 2,
        a: layer === 0 ? 0.24 + Math.random() * 0.22 : layer === 1 ? 0.36 + Math.random() * 0.26 : 0.16 + Math.random() * 0.14,
        layer,
      };
    });
    // 16 out-of-focus anamorphic fairy-light bokeh discs
    this._bokeh = Array.from({ length: 16 }, (_, i) => ({
      x: 0.06 + ((i * 0.6180339) % 1) * 0.88,
      y: 0.08 + (((i * 0.381966) + 0.17) % 1) * 0.82,
      r: 0.045 + (i % 5) * 0.022,
      kind: i % 3, // 0: warm tungsten gold, 1: champagne ivory, 2: muted cranberry/holly
      ph: i * 1.37,
      sp: 0.28 + (i % 4) * 0.11,
      twinkle: i % 4 === 0,
    }));
  }

  _drawChristmas(ctx, W, H, dt) {
    this._ensureChristmasParticles();
    const [c0, c1, c2, deep] = this.curRgb;
    const t = this.phase * 0.42;
    const dim = Math.max(W, H);

    // Deep spruce night sky gradient
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, rgba(deep, 1));
    sky.addColorStop(0.62, rgba(lerpRgb(deep, [12, 26, 21], 0.65), 1));
    sky.addColorStop(1, rgba(lerpRgb(deep, c0, 0.24), 1));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.globalCompositeOperation = 'screen';

    // Warm fireplace / hearth radiance rising from lower center-left (pulses gently with bass)
    const hearthX = W * (0.36 + 0.06 * Math.sin(t * 0.45));
    const hearthY = H * 0.96;
    const hearthR = dim * (0.62 + this.sBass * 0.16 + this.sSub * 0.10);
    const hearth = ctx.createRadialGradient(hearthX, hearthY, 0, hearthX, hearthY, hearthR);
    hearth.addColorStop(0, rgba(c1, 0.34 + this.sBass * 0.22));
    hearth.addColorStop(0.38, rgba(c0, 0.22 + this.sBass * 0.14));
    hearth.addColorStop(1, rgba(deep, 0));
    ctx.fillStyle = hearth;
    ctx.fillRect(0, 0, W, H);

    // Subtle cool moonlit frost whisper in upper-right corner (contrasts warm hearth)
    const frost = ctx.createRadialGradient(W * 0.88, H * 0.08, 0, W * 0.88, H * 0.08, dim * 0.52);
    frost.addColorStop(0, rgba(lerpRgb(c2, [198, 220, 232], 0.45), 0.13 + this.sTreble * 0.10));
    frost.addColorStop(1, rgba(deep, 0));
    ctx.fillStyle = frost;
    ctx.fillRect(0, 0, W, H);

    // Out-of-focus 35mm fairy-light bokeh discs (optical rim highlight, reactive to vocals & highs)
    for (const b of this._bokeh) {
      const bx = (b.x + Math.sin(t * b.sp + b.ph) * 0.025) * W;
      const by = (b.y + Math.cos(t * b.sp * 0.8 + b.ph) * 0.022) * H;
      const baseCol = b.kind === 0 ? c1 : b.kind === 1 ? c2 : c0;
      const vocLift = b.kind === 0 ? this.sVocals * 0.22 : b.kind === 1 ? this.sTreble * 0.22 + this.sHihat * 0.16 : this.sBass * 0.16;
      const breath = 0.72 + 0.28 * Math.sin(t * (b.twinkle ? 1.9 : 0.75) + b.ph);
      const r = b.r * Math.min(W, H) * (0.94 + vocLift * 0.32);
      const a = Math.min(0.46, (0.11 + vocLift * 0.28) * breath);

      // Authentic lens bokeh: soft center with slightly brighter delicate rim
      const g = ctx.createRadialGradient(bx, by, r * 0.12, bx, by, r);
      g.addColorStop(0, rgba(baseCol, a * 0.58));
      g.addColorStop(0.72, rgba(baseCol, a * 0.48));
      g.addColorStop(0.88, rgba(lerpRgb(baseCol, [255, 248, 232], 0.35), a * 0.88));
      g.addColorStop(1, rgba(baseCol, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 3-plane parallax snowfall with subtle winter wind gust on bass/kick
    const spd = this.reduce ? 0 : Math.max(0.15, this.config.bgMotion ?? 1.0);
    const wind = Math.sin(t * 0.35) * 0.014 + this.sBass * 0.012;
    const snowCol = lerpRgb(c2, [255, 252, 246], 0.65);

    for (const f of this._snow) {
      f.y += f.vy * dt * spd * (0.85 + this.sEnergy * 0.35);
      f.x += (wind + Math.sin(t * f.sway + f.ph) * 0.008) * dt * spd;
      if (f.y > 1.04) { f.y = -0.04; f.x = Math.random(); }
      if (f.x < -0.04) f.x = 1.04;
      if (f.x > 1.04) f.x = -0.04;

      const px = f.x * W;
      const py = f.y * H;
      const alpha = f.a * (0.85 + this.sTreble * 0.25);

      if (f.layer === 2) {
        // Foreground out-of-focus soft snowflake
        const fg = ctx.createRadialGradient(px, py, 0, px, py, f.r * 1.8);
        fg.addColorStop(0, rgba(snowCol, alpha));
        fg.addColorStop(0.55, rgba(snowCol, alpha * 0.4));
        fg.addColorStop(1, rgba(snowCol, 0));
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.arc(px, py, f.r * 1.8, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = rgba(snowCol, alpha);
        ctx.beginPath();
        ctx.arc(px, py, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /* ---------- 10. Halloween — 16mm Psychological Horror Mist, Dread Pulse & Ash ---------- */
  _ensureHalloweenParticles() {
    if (this._embers) return;
    // 38 slow-rising ashen dust & dim ember motes
    this._embers = Array.from({ length: 38 }, (_, i) => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.9 + Math.random() * 1.9,
      vy: 0.012 + Math.random() * 0.026,
      drift: (Math.random() - 0.5) * 0.016,
      ph: Math.random() * Math.PI * 2,
      hot: i % 5 === 0, // occasional dim crimson cinder among pale ash
      a: 0.16 + Math.random() * 0.26,
    }));
  }

  _drawHalloween(ctx, W, H, ts, dt) {
    this._ensureHalloweenParticles();
    const [c0, c1, c2, deep] = this.curRgb;
    const t = this.phase * 0.34;
    const dim = Math.max(W, H);

    // Subtle organic 16mm projector exposure flicker (never harsh strobe)
    const flicker = this.reduce ? 1 : (0.95 + 0.05 * Math.sin(t * 11.3) * Math.cos(t * 7.1));

    // Pitch cellar base
    ctx.fillStyle = rgba(deep, 1);
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.globalCompositeOperation = 'screen';

    // Distant eclipsed moon / cold sodium-vapor haze high in the darkness (swells ominously with vocals)
    const moonX = W * (0.52 + 0.08 * Math.sin(t * 0.27));
    const moonY = H * (0.24 + 0.04 * Math.cos(t * 0.21));
    const moonR = dim * (0.44 + this.sVocals * 0.20);
    const haze = ctx.createRadialGradient(moonX, moonY, 0, moonX, moonY, moonR);
    haze.addColorStop(0, rgba(c2, (0.14 + this.sVocals * 0.22) * flicker));
    haze.addColorStop(0.42, rgba(c1, (0.12 + this.sVocals * 0.14) * flicker));
    haze.addColorStop(1, rgba(deep, 0));
    ctx.fillStyle = haze;
    ctx.fillRect(0, 0, W, H);

    // Deep dried-oxblood crimson dread pulse on bass / kick hits
    const dread = Math.min(1, this.sBass * 0.55 + this.sKick * 0.72 + this.sDrums * 0.28);
    if (dread > 0.02) {
      const dr = ctx.createRadialGradient(W * 0.5, H * 0.78, 0, W * 0.5, H * 0.72, dim * (0.58 + dread * 0.22));
      dr.addColorStop(0, rgba(c0, Math.min(0.56, (0.16 + dread * 0.36) * flicker)));
      dr.addColorStop(0.55, rgba(c0, Math.min(0.24, dread * 0.18)));
      dr.addColorStop(1, rgba(deep, 0));
      ctx.fillStyle = dr;
      ctx.fillRect(0, 0, W, H);
    }

    // Rolling volumetric low-lying fog / mist layers (churning with bass & low-mid)
    for (let i = 0; i < 6; i++) {
      const dir = i % 2 === 0 ? 1 : -1;
      const fx = ((0.18 * i + t * 0.045 * dir + 10) % 1.4 - 0.2) * W;
      const fy = H * (0.64 + (i % 3) * 0.13 - this.sBass * 0.04);
      const rx = W * (0.34 + (i % 2) * 0.14);
      const ry = H * (0.20 + (i % 3) * 0.05 + this.sSub * 0.06);
      const fogCol = i % 3 === 0 ? c0 : lerpRgb(c1, c2, 0.45);
      const fa = (0.09 + (i % 2) * 0.04 + this.sBass * 0.08 + this.sLowMid * 0.06) * flicker;

      ctx.save();
      ctx.translate(fx, fy);
      ctx.scale(1, ry / Math.max(1, rx));
      const fg = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
      fg.addColorStop(0, rgba(fogCol, fa));
      fg.addColorStop(0.55, rgba(fogCol, fa * 0.42));
      fg.addColorStop(1, rgba(fogCol, 0));
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // Slow-rising pale ash & dim ember cinders
    const spd = this.reduce ? 0 : Math.max(0.15, this.config.bgMotion ?? 1.0);
    for (const e of this._embers) {
      e.y -= e.vy * dt * spd * (0.8 + this.sBass * 0.65);
      e.x += (e.drift + Math.sin(t * 0.9 + e.ph) * 0.008) * dt * spd;
      if (e.y < -0.04) { e.y = 1.04; e.x = Math.random(); }
      if (e.x < -0.04) e.x = 1.04;
      if (e.x > 1.04) e.x = -0.04;

      const px = e.x * W;
      const py = e.y * H;
      const col = e.hot ? lerpRgb(c0, [255, 130, 82], 0.45) : c2;
      const alpha = e.a * (e.hot ? (0.75 + this.sKick * 0.5) : 0.7) * flicker;
      ctx.fillStyle = rgba(col, alpha);
      ctx.beginPath();
      ctx.arc(px, py, e.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Occasional whisper-thin 16mm vertical film hairline triggered on hi-hat / treble transients
    if (!this.reduce) {
      if (this.sHihat > 0.24 && ts - this._scratchAt > 650) {
        this._scratchAt = ts;
        this._scratchX = 0.12 + Math.random() * 0.76;
        this._scratchAlpha = 0.09 + Math.random() * 0.08;
      }
      if (this._scratchAlpha > 0.004) {
        ctx.fillStyle = rgba(c2, this._scratchAlpha);
        ctx.fillRect(Math.round(this._scratchX * W), 0, 1, H);
        this._scratchAlpha *= Math.max(0, 1 - dt * 6.5);
      }
    }

    // Heavier psychological-horror cinema vignette closing in from the corners
    const hv = ctx.createRadialGradient(W * 0.5, H * 0.46, Math.min(W, H) * 0.16, W * 0.5, H * 0.5, Math.hypot(W, H) * 0.56);
    hv.addColorStop(0, 'rgba(0, 0, 0, 0)');
    hv.addColorStop(1, 'rgba(3, 2, 3, 0.56)');
    ctx.fillStyle = hv;
    ctx.fillRect(0, 0, W, H);
  }

  /* ---------- 11. Solid Color ---------- */
  _drawSolid(ctx, W, H) {
    const [c0, , , deep] = this.curRgb;
    const col = this.config.colorMode === 'album' ? deep : c0;
    ctx.fillStyle = rgba(col, 1);
    ctx.fillRect(0, 0, W, H);
  }

  /* ---------- Post-Process: Optical Radial Zoom Blur ---------- */
  _applyRadialBlur(ctx, W, H, intensity) {
    const sw = Math.max(64, Math.min(480, Math.round(W * 0.45)));
    const sh = Math.max(48, Math.min(360, Math.round(H * 0.45)));
    if (!this._radialCanvas) {
      this._radialCanvas = document.createElement('canvas');
      this._radialCtx = this._radialCanvas.getContext('2d', { alpha: false });
    }
    if (this._radialCanvas.width !== sw || this._radialCanvas.height !== sh) {
      this._radialCanvas.width = sw;
      this._radialCanvas.height = sh;
    }

    // Copy current frame into half-res offscreen buffer (fast hardware downsample)
    this._radialCtx.imageSmoothingEnabled = true;
    this._radialCtx.imageSmoothingQuality = 'low';
    this._radialCtx.drawImage(this.canvas, 0, 0, this.canvas.width, this.canvas.height, 0, 0, sw, sh);

    // Stamp 8 concentric zoom-expanded taps radiating outward from center (W/2, H/2)
    const taps = this.lite ? 3 : 8;
    const maxZoom = 0.04 + intensity * 0.24; // up to 28% radial streak at 100% intensity
    const baseAlpha = (0.14 + intensity * 0.24) * (this.lite ? 1.6 : 1);

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'medium';
    const cx = W * 0.5;
    const cy = H * 0.5;

    for (let i = 1; i <= taps; i++) {
      const frac = i / taps;
      const scale = 1 + frac * maxZoom;
      const dw = W * scale;
      const dh = H * scale;
      // Smooth exponential falloff so outer streaks feather organically
      ctx.globalAlpha = baseAlpha * Math.pow(1 - frac * 0.72, 1.15);
      ctx.drawImage(this._radialCanvas, 0, 0, sw, sh, cx - dw * 0.5, cy - dh * 0.5, dw, dh);
    }
    ctx.restore();
  }
}
