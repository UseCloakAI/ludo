// Ludo's boot intro. The logo, light line, core and flash are CSS (index.html #boot, style.css "Boot"),
// timed off --hit (the ignition, matched to src/bootsound.js HIT). Full effects add one half-res canvas for
// the energy: streaks pulled into the core during the charge, then the shock rings and sparks at ignition.
// It draws for ~2 s and stops; nothing runs after the intro. Lite / Reduce Motion: CSS only.
import { HIT } from './bootsound.js';

export const BOOT_MS = 3700;   // when the home screen takes over (the boot screen fades out under it)
const COLS = ['38,206,170', '152,232,193', '255,255,255', '123,173,226', '80,73,204'];   // teal, mint, white, blue, indigo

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
  const streaks = Array.from({ length: 90 }, () => ({ a: rnd(0, 6.283), r0: R * rnd(0.55, 1.05), d: rnd(0, 0.45), len: rnd(0.35, 0.6), c: COLS[(Math.random() * COLS.length) | 0], w: rnd(0.6, 1.8) }));
  const sparks = Array.from({ length: 46 }, () => ({ a: rnd(0, 6.283), v: R * rnd(0.35, 1.1), c: COLS[(Math.random() * 4) | 0], w: rnd(0.8, 2.2) }));
  const t0 = performance.now(), END = HIT + 1.1;
  const easeIn = (p) => p * p * p, easeOut = (p) => 1 - Math.pow(1 - p, 3);
  const frame = (now) => {
    const t = (now - t0) / 1000;
    x.clearRect(0, 0, W, H);
    if (t > END) return;
    x.globalCompositeOperation = 'lighter'; x.lineCap = 'round';
    if (t < HIT) {   // charge: streaks accelerate into the core, tails stretching as they speed up
      streaks.forEach((s) => {
        const p = (t - s.d) / (HIT - s.d); if (p <= 0) return;
        const r = s.r0 * (1 - easeIn(Math.min(1, p))), tail = Math.min(s.r0 * 0.5, 6 + s.r0 * s.len * p * p);
        const ca = Math.cos(s.a), sa = Math.sin(s.a);
        x.strokeStyle = `rgba(${s.c},${Math.min(1, p * 1.4) * 0.8})`; x.lineWidth = s.w * u * 1.6;
        x.beginPath(); x.moveTo(cx + ca * r, cy + sa * r); x.lineTo(cx + ca * (r + tail), cy + sa * (r + tail)); x.stroke();
      });
    } else {   // ignite: two shock rings and a spray of sparks, slowing as they fly out
      const k = t - HIT;
      [[0, 'rgba(152,232,193,', 9], [0.07, 'rgba(123,173,226,', 4]].forEach(([d, c, lw]) => {
        const p = Math.min(1, Math.max(0, (k - d) / 0.85)); if (p <= 0 || p >= 1) return;
        x.strokeStyle = c + (1 - p) * 0.9 + ')'; x.lineWidth = lw * u * (1 - p) + 0.5;
        x.beginPath(); x.ellipse(cx, cy, R * 0.9 * easeOut(p), R * 0.9 * easeOut(p) * 0.55, 0, 0, 6.283); x.stroke();
      });
      const p = Math.min(1, k / 1.05), d = easeOut(p);
      sparks.forEach((s) => {
        const r = s.v * d, tail = s.v * 0.09 * (1 - p) + 1, ca = Math.cos(s.a), sa = Math.sin(s.a) * 0.7;
        x.strokeStyle = `rgba(${s.c},${(1 - p) * 0.9})`; x.lineWidth = s.w * u * 1.5;
        x.beginPath(); x.moveTo(cx + ca * r, cy + sa * r); x.lineTo(cx + ca * (r - tail), cy + sa * (r - tail)); x.stroke();
      });
    }
    setRaf(requestAnimationFrame(frame));
  };
  return requestAnimationFrame(frame);
}
