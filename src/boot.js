// Ludo's boot intro. The horizontal logo/wordmark lockup, aura, core, and anamorphic line are CSS
// (index.html #boot, style.css "Boot"), timed off --hit (matched to src/bootsound.js HIT).
// Full effects add one half-res canvas: spiral light streaks converging into the singularity during charge,
// vacuum darkness for the drop, then an optical shockwave ring, ignition sparks, and weightless floating
// stardust motes that bridge into the home screen. Stops completely after ~3.4 s. Lite / Reduce Motion: CSS only.
import { HIT, DROP } from './bootsound.js';

export const BOOT_MS = 4150;   // when the home screen takes over (the boot screen fades out under it)
const COLS = ['255,255,255', '210,242,255', '128,196,255', '84,224,196', '120,118,238'];   // white, ice, sky, mint-teal, indigo

export function playBoot(el, { lite = false, calm = false } = {}) {
  el.style.setProperty('--hit', HIT + 's');
  el.classList.toggle('lite', lite); el.classList.toggle('calm', calm);
  el.classList.remove('play', 'skip'); void el.offsetWidth; el.classList.add('play');
  const cv = el.querySelector('.boot-fx');
  let raf = 0;
  if (!lite && !calm && cv) raf = energy(cv, (id) => (raf = id));
  return {
    skip() { el.classList.add('skip'); cancelAnimationFrame(raf); },
    done() { cancelAnimationFrame(raf); setTimeout(() => { el.classList.remove('play', 'skip'); if (cv) cv.width = cv.height = 1; }, 1000); },
  };
}

function energy(cv, setRaf) {
  const S = 0.5, W = cv.width = Math.min(960, Math.round(innerWidth * S)), H = cv.height = Math.round(W * innerHeight / innerWidth);
  const x = cv.getContext('2d'), cx = W / 2, cy = H / 2, R = Math.hypot(cx, cy), u = W / 960;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const streaks = Array.from({ length: 76 }, () => ({
    a: rnd(0, 6.283), r0: R * rnd(0.5, 1.08), d: rnd(0, 0.44),
    len: rnd(0.28, 0.55), spin: rnd(-0.32, 0.32),
    c: COLS[(Math.random() * COLS.length) | 0], w: rnd(0.6, 1.8),
  }));
  const sparks = Array.from({ length: 34 }, () => ({
    a: rnd(0, 6.283), v: R * rnd(0.32, 1.05),
    c: COLS[(Math.random() * 4) | 0], w: rnd(0.8, 2.1),
  }));
  const motes = Array.from({ length: 48 }, () => ({
    a: rnd(0, 6.283), r0: rnd(14, 90) * u, v: rnd(18, 72) * u, vy: rnd(-28, -6) * u,
    sz: rnd(0.9, 2.3) * u, ph: rnd(0, 6.283), c: COLS[(Math.random() * 4) | 0],
  }));
  const t0 = performance.now(), IN = HIT - DROP, END = HIT + 2.4;
  const easeIn = (p) => p * p * p, easeOut = (p) => 1 - Math.pow(1 - p, 4);

  const frame = (now) => {
    const t = (now - t0) / 1000;
    x.clearRect(0, 0, W, H);
    if (t > END) return;
    x.globalCompositeOperation = 'lighter'; x.lineCap = 'round';

    if (t < IN) {
      // Charge: gently curving spiral streaks pulled into the singularity + breathing corona
      const cp = Math.min(1, t / IN);
      const rg = x.createRadialGradient(cx, cy, 0, cx, cy, (22 + 54 * cp) * u);
      rg.addColorStop(0, `rgba(220,248,255,${0.26 * cp})`);
      rg.addColorStop(0.5, `rgba(110,185,255,${0.1 * cp})`);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = rg; x.fillRect(0, 0, W, H);

      streaks.forEach((s) => {
        const p = (t - s.d) / (IN - s.d); if (p <= 0) return;
        const e = easeIn(Math.min(1, p)), r = s.r0 * (1 - e);
        const tail = Math.min(s.r0 * 0.45, 5 + s.r0 * s.len * p * p);
        const a1 = s.a + s.spin * (1 - e), a2 = a1 + s.spin * 0.18;
        x.strokeStyle = `rgba(${s.c},${Math.min(1, p * 1.45) * 0.58})`;
        x.lineWidth = s.w * u * 1.5;
        x.beginPath();
        x.moveTo(cx + Math.cos(a1) * r, cy + Math.sin(a1) * r);
        x.lineTo(cx + Math.cos(a2) * (r + tail), cy + Math.sin(a2) * (r + tail));
        x.stroke();
      });
    } else if (t >= HIT) {
      const k = t - HIT;
      // 1. Optical shockwave ring expanding crisply from ignition
      if (k < 0.9) {
        const rp = k / 0.9, re = easeOut(rp), rr = R * 0.62 * re;
        x.strokeStyle = `rgba(210,242,255,${(1 - rp) * (1 - rp) * 0.48})`;
        x.lineWidth = Math.max(0.8, (1 - rp) * 3.2) * u;
        x.beginPath(); x.arc(cx, cy, rr, 0, 6.283); x.stroke();
      }
      // 2. Fast horizontal-biased ignition sparks
      if (k < 0.85) {
        const p = k / 0.85, d = easeOut(p);
        sparks.forEach((s) => {
          const r = s.v * d, tail = s.v * 0.085 * (1 - p) + 1;
          const ca = Math.cos(s.a), sa = Math.sin(s.a) * 0.34;
          x.strokeStyle = `rgba(${s.c},${(1 - p) * 0.82})`;
          x.lineWidth = s.w * u;
          x.beginPath();
          x.moveTo(cx + ca * r, cy + sa * r);
          x.lineTo(cx + ca * (r - tail), cy + sa * (r - tail));
          x.stroke();
        });
      }
      // 3. Weightless twinkling stardust motes drifting outward & upward into the home screen
      const mp = Math.min(1, k / 2.4);
      const fadeIn = Math.min(1, k / 0.25), fadeOut = Math.max(0, 1 - Math.max(0, (mp - 0.55) / 0.45));
      const mAlpha = fadeIn * fadeOut;
      if (mAlpha > 0.005) {
        const drift = easeOut(mp);
        motes.forEach((m) => {
          const r = m.r0 + m.v * (0.4 + drift * 2.2);
          const mx = cx + Math.cos(m.a) * r * 1.45;
          const my = cy + Math.sin(m.a) * r * 0.72 + m.vy * k;
          const tw = 0.45 + 0.55 * Math.sin(k * 4.5 + m.ph);
          x.fillStyle = `rgba(${m.c},${mAlpha * tw * 0.65})`;
          x.beginPath(); x.arc(mx, my, m.sz, 0, 6.283); x.fill();
        });
      }
    }
    setRaf(requestAnimationFrame(frame));
  };
  return requestAnimationFrame(frame);
}
