/* The art behind everything, and the colour it lends the interface. In Console the focused title's key art fills
   the screen; everywhere else only its hue is used, as a faint tint in the greys. One <img> per title, kept once
   decoded, so moving along Home's covers swaps pictures that are already there. */
import { byId } from '../data/titles.js';
import { calm } from './prefs.js';
import { time, curve } from './motion.js';

const box = () => document.getElementById('art');
const seen = {};                      // id -> { h, c } sampled hue and how colourful it is
let cur = null, lastAt = 0;
export const lite = () => document.documentElement.classList.contains('lite');

function sample(id, img) {
  if (seen[id]) return seen[id];
  try {
    const c = document.createElement('canvas'), n = 24; c.width = c.height = n;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, n, n);
    const d = x.getImageData(0, 0, n, n).data, L = (v) => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
    let X = 0, Y = 0, W = 0;
    for (let i = 0; i < d.length; i += 4) {                          // each pixel in OKLab, weighted by how colourful it is
      const r = L(d[i]), g = L(d[i + 1]), b = L(d[i + 2]);
      const l = Math.cbrt(.4122 * r + .5363 * g + .0815 * b), m = Math.cbrt(.2119 * r + .6807 * g + .1074 * b), q = Math.cbrt(.0883 * r + .2817 * g + .63 * b);
      const A = 1.978 * l - 2.4286 * m + .4506 * q, B = .0259 * l + .7828 * m - .8087 * q, w = Math.hypot(A, B);
      X += A * w; Y += B * w; W += w;
    }
    seen[id] = { h: Math.round((Math.atan2(Y, X) * 180 / Math.PI + 360) % 360), c: Math.min(1, W / (n * n) / .12) };
  } catch (e) { seen[id] = { h: 60, c: .2 }; }
  return seen[id];
}
function tint(id, img) {
  const t = id ? sample(id, img) : { h: 60, c: .15 }, s = document.documentElement.style;
  s.setProperty('--h', t.h); s.setProperty('--c', t.c.toFixed(2));
}
const imgs = {};
export function preload(ids) { for (const id of ids) { const g = byId(id); if (g && g.image && !imgs[id]) { const i = imgs[id] = new Image(); i.src = g.image; i.decode?.().catch(() => {}); } } }

/* mode: 'full' (the title is the screen), 'dim' (a page over it), 'off'. from: the cover it opens out of. */
export function setArt(id, mode = 'full', from = null) {
  const el = box(), g = byId(id); el.dataset.mode = g ? mode : 'off';
  if (id === cur) return;
  cur = id;
  const old = [...el.querySelectorAll('.pic')].filter((n) => !n.dataset.out);
  const now = performance.now(), quick = now - lastAt < 240; lastAt = now;
  const leave = (ms) => old.forEach((n) => { n.dataset.out = '1'; setTimeout(() => n.remove(), ms); });
  const soft = time(quick ? 't1' : 't2');
  if (!g || !g.image) { tint(null); old.forEach((n) => n.animate([{ opacity: 1 }, { opacity: 0 }], { duration: soft, easing: curve('ease'), fill: 'forwards' })); return leave(soft); }
  preload([id]);
  const n = document.createElement('div'); n.className = 'pic';
  const img = imgs[id].cloneNode(); img.alt = ''; img.style.objectPosition = g.focus || '50% 50%'; n.append(img); el.append(n);
  const lit = () => tint(id, img);
  img.complete && img.naturalWidth ? lit() : img.addEventListener('load', lit, { once: true });
  if (mode === 'off' || calm() || !old.length) return leave(0);
  if (from && !quick && !lite() && mode === 'full') {
    const r = from, W = innerWidth, H = innerHeight;
    n.animate([{ clipPath: `inset(${r.top}px ${W - r.right}px ${H - r.bottom}px ${r.left}px round ${r.rad || 0}px)` }, { clipPath: 'inset(0 0 0 0 round 0)' }], { duration: time('t3'), easing: curve('glide') });
    leave(time('t3'));
  } else { n.animate([{ opacity: 0 }, { opacity: 1 }], { duration: soft, easing: curve('ease') }); leave(soft); }
}
export const artId = () => cur;
