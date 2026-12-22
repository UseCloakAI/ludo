/* The selector: one floating ring that follows focus, as Ludo had it before 0.5.0, in today's colours. Its edge is a
   turning conic light (white, tinted by the art), with a soft glow. Width and gap come from the shell (--ring and
   --ring-gap); its corners stay concentric with whatever it wraps.

   How it moves (the pre-0.5.0 cursor):
   - A real move jumps, PS5-style: the ring nudges a little toward the next item while it fades out along the move,
     trailing side first, then appears on the new item, easing in the last little way from the side it came from
     while it fades back in, leading side first. A soft light sweeps through it toward the new item on the way.
   - Small hops, and anything sliding under it, glide: an exponential follow that stretches and leans a touch with
     its speed and dims a little while it travels.
   - When focus changes but the new item sits where the old one was (a row sliding under a fixed focus), it leans
     toward the move and eases back.
   - A press tightens it and brightens it; at the end of a row it leans against the edge with the item.

   Cost: the turning light is a compositor rotation (no repaint). Everything else runs only while something moves and
   stops once the ring is still. Lite fades the whole ring on a jump (no mask, no glow); Reduce Motion puts it on its
   item at once and stills the light. */
import { calm } from './prefs.js';

// what the ring wraps when focus is on something bigger, or on a field inside a box
const PART = [['.tile', '.cv'], ['.shot', 'img'], ['.cov', '.cv'], ['.ix', 'b']];
const J_OUT = 110, J_IN = 170;                         // ms: fade out along the move, then in on the new item
const easeOut = (t) => 1 - (1 - t) ** 3;
let ring, edge, glow, el = null, raf = 0, last = 0, still = 0;
let P = null, V = { x: 0, y: 0 }, JP = null, jumpNext = false, lastRad = 0, sq = 0, lean = null;

function make() {
  ring = document.createElement('div'); ring.id = 'ring'; ring.setAttribute('aria-hidden', 'true');
  edge = document.createElement('i');
  const box = document.createElement('b'); box.className = 'glow'; glow = document.createElement('b'); box.append(glow);
  ring.append(edge, box); document.body.append(ring);
}
const lite = () => document.documentElement.classList.contains('lite');
function partOf(n) {
  if (n.matches('input, textarea')) return n.closest('.flt') || n;    // a field inside a search box: the whole box
  for (const [a, b] of PART) if (n.matches(a)) return n.querySelector(b) || n;
  return n;
}
function goal() {
  const t = partOf(el), b = t.getBoundingClientRect(), cs = getComputedStyle(ring), stroke = parseFloat(cs.paddingTop) || 2, pad = (parseFloat(cs.columnGap) || 3) + stroke;
  const tr = getComputedStyle(t).borderTopLeftRadius, rad = tr.endsWith('%') ? parseFloat(tr) / 100 * Math.min(b.width, b.height) : parseFloat(tr) || 0;
  // clipped to every scroller it sits in, each along its own axis (a row of shots inside a page that scrolls down)
  let clip = null;
  for (let sc = t.closest('[data-scroll]'); sc; sc = sc.parentElement?.closest('[data-scroll]')) {
    const c = sc.getBoundingClientRect(), y = sc.dataset.scroll === 'y'; clip ||= { top: -1e5, bottom: 1e5, left: -1e5, right: 1e5 };
    if (y) { clip.top = Math.max(clip.top, c.top); clip.bottom = Math.min(clip.bottom, c.bottom); } else { clip.left = Math.max(clip.left, c.left); clip.right = Math.min(clip.right, c.right); }
  }
  return { x: b.left - pad, y: b.top - pad, w: b.width + pad * 2, h: b.height + pad * 2, rad: (rad ? Math.min(rad, b.height / 2, b.width / 2) : Math.min(b.height, b.width) * .14) + pad,
    pad, clip, up: !!t.closest('.layer, #quick'), gone: !b.width && !b.height };
}

/* ---------- the jump ---------- */
function jumpStart(T) {
  const dx = T.x + T.w / 2 - (P.x + P.w / 2), dy = T.y + T.h / 2 - (P.y + P.h / 2), x = Math.abs(dx) >= Math.abs(dy);
  if (Math.abs(x ? dx : dy) < 24) return null;
  const now = performance.now(), s = JP ? JP.s : 0;     // a new move mid-jump carries on fading from where it is: no pop
  const u = Math.min(innerWidth / 100, innerHeight * 1.7778 / 100);
  const j = { from: { ...P }, x, dir: Math.sign(x ? dx : dy), s, rad0: JP ? JP.rad0 : lastRad, nudge: Math.max(5, .6 * u), lite: lite(),
    t0: now - J_OUT * (1 - Math.sqrt(1 - Math.min(1, s / 200))) };
  j.glow = !j.lite;
  return j;
}
function wipe(m) { ring.style.maskImage = ring.style.webkitMaskImage = m; }
function glowFrame(t) {
  if (!JP.glow) return;
  const k = Math.min(1, t / (J_OUT + J_IN * .35)), e = k * (2 - k), d = -25 + 75 * e;   // slides from behind the middle to past the leading edge
  glow.style.transform = `translate(${JP.x ? d * JP.dir : 0}%, ${JP.x ? 0 : d * JP.dir}%)`;
  glow.style.opacity = (k < 1 ? Math.sin(Math.PI * k) : 0).toFixed(3);
}
// one frame of the jump: where the ring sits, its nudge, how faded it is (0..200)
function jumpFrame(T) {
  const t = performance.now() - JP.t0; glowFrame(t);
  let off, s;
  if (t < J_OUT) { const e = t / J_OUT; Object.assign(P, JP.from); off = JP.nudge * e * (2 - e); s = 200 * e * (2 - e); }
  else { const e = Math.min(1, (t - J_OUT) / J_IN), q = easeOut(e); Object.assign(P, { x: T.x, y: T.y, w: T.w, h: T.h }); off = -JP.nudge * (1 - q); s = 200 * (1 - q); }
  JP.s = s;
  if (t >= J_OUT + J_IN) { JP = null; wipe(''); glow.style.opacity = 0; return { ox: 0, oy: 0, op: 1 }; }
  if (!JP.lite) wipe(`linear-gradient(${(JP.x ? 90 : 180) + (JP.dir < 0 ? 180 : 0)}deg, transparent ${s - 100}%, #000 ${s}%)`);
  // it keeps the old item's corners until it reappears on the new one
  return { ox: JP.x ? off * JP.dir : 0, oy: JP.x ? 0 : off * JP.dir, op: JP.lite ? 1 - s / 200 : 1, rad: t < J_OUT ? JP.rad0 : null };
}

/* ---------- following ---------- */
function step(now) {
  raf = 0;
  if (!el?.isConnected) return off();
  const dt = Math.min(.05, (now - last) / 1000 || .016); last = now;
  const T = goal();
  if (!P || calm()) { P = { x: T.x, y: T.y, w: T.w, h: T.h }; V = { x: 0, y: 0 }; JP = null; jumpNext = false; wipe(''); }
  if (jumpNext) { jumpNext = false; JP = jumpStart(T) || (JP && null); if (!JP) wipe(''); }
  const far = Math.max(Math.abs(T.x - P.x), Math.abs(T.y - P.y), Math.abs(T.w - P.w), Math.abs(T.h - P.h));
  let J = null, moving = true;
  if (JP) { J = jumpFrame(T); V.x = V.y = 0; }
  else {
    const k = 1 - Math.exp(-dt * 10), px = P.x, py = P.y;       // glide (small hops, lists sliding under it)
    for (const key in P) P[key] += (T[key] - P[key]) * k;
    V.x += ((P.x - px) / Math.max(dt, 1e-3) - V.x) * .3;       // px/s, lightly smoothed so the stretch eases in and out
    V.y += ((P.y - py) / Math.max(dt, 1e-3) - V.y) * .3;
    if (far <= .05 && Math.abs(V.x) + Math.abs(V.y) <= 2) { Object.assign(P, { x: T.x, y: T.y, w: T.w, h: T.h }); V.x = V.y = 0; moving = false; }
  }
  const ax = Math.min(1, Math.abs(V.x) / 2400), ay = Math.min(1, Math.abs(V.y) / 1800);
  const sx = 1 + ax * .16 - ay * .05, sy = 1 + ay * .14 - ax * .07;
  const rad = J && J.rad != null ? J.rad : (lastRad = T.rad);
  const side = Math.max(256, 2 ** Math.ceil(Math.log2(Math.hypot(P.w, P.h) * 1.15)));   // the turning light covers the ring and its stretch
  if (side !== sq) { sq = side; ring.style.setProperty('--sq', sq + 'px'); }
  const s = ring.style;
  s.width = P.w + 'px'; s.height = P.h + 'px'; s.borderRadius = rad + 'px';
  s.transform = `translate3d(${P.x + (J ? J.ox : 0)}px, ${P.y + (J ? J.oy : 0)}px, 0)`;
  edge.style.transform = `scale(${sx}, ${sy}) skewX(${-Math.sign(V.x) * ax * 3}deg)`;
  edge.style.opacity = J ? J.op : 1 - Math.min(.6, Math.max(ax, ay) * .9);
  const c = T.clip, m = T.pad + 1;                     // it may stand out past a scroller by its own width, no more
  s.clipPath = c ? `inset(${Math.max(0, c.top - m - P.y)}px ${Math.max(0, P.x + P.w - c.right - m)}px ${Math.max(0, P.y + P.h - c.bottom - m)}px ${Math.max(0, c.left - m - P.x)}px)` : '';
  ring.classList.toggle('up', T.up); ring.classList.toggle('on', !T.gone);
  still = JP || moving ? 0 : still + 1;
  if (still < 6) raf = requestAnimationFrame(step);    // a few still frames in a row (scrolling and layout have settled), then rest
}
const kick = () => { still = 0; if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); } };

// focus landed on n. moved: it came from somewhere else. dir: which way the press went
export function track(n, moved = true, dir = '') {
  if (!ring) make();
  // the quick menu can sit in the browser's top layer (a popover), over anything with any z-index: the ring goes in with it
  const q = n.closest('#quick'); let top = false; try { top = !!q && q.matches(':popover-open'); } catch (e) {}
  const host = top ? q : document.body;
  if (ring.parentElement !== host) host.append(ring);
  const was = el; el = n;
  if (!P || !was || !ring.classList.contains('on')) { P = null; JP = null; wipe(''); }
  else if (moved && was !== n && !calm()) {
    jumpNext = true;
    // the new item sits where the old one was (a row sliding under a fixed focus): lean toward the move and back
    const x = { left: -1, right: 1 }[dir] || 0, a = x && was.isConnected && partOf(was).getBoundingClientRect(), b = a && partOf(n).getBoundingClientRect();
    if (a && Math.abs(a.left + a.width / 2 - (b.left + b.width / 2)) < 24) {
      lean?.cancel(); lean = ring.animate([{ translate: '0 0', scale: '1 1', opacity: 1 }, { translate: `${x * 6}px 0`, scale: '1.05 .975', opacity: .7, offset: .45 }, { translate: '0 0', scale: '1 1', opacity: 1 }],
        { duration: 380, easing: 'cubic-bezier(.45, .05, .3, 1)', composite: 'add' });
    }
  }
  kick();
}
export const nudge = () => { if (el && ring) kick(); };
// a press: the ring tightens round the item and brightens
export function press() {
  if (!ring || !el || calm()) return;
  edge.animate([{ scale: '1', filter: 'brightness(1)' }, { scale: '.955', filter: 'brightness(1.6)', offset: .3 }, { scale: '1', filter: 'brightness(1)' }],
    { duration: 420, easing: 'cubic-bezier(.3, .7, .2, 1)', composite: 'add' });
}
// the item leans against the end of a row: the ring goes with it
export function shove(k, o) { if (ring && el && !calm()) ring.animate(k, { ...o, composite: 'add' }); }
export function off() {
  el = JP = null; P = null; jumpNext = false;
  if (ring) { ring.classList.remove('on'); wipe(''); }
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
}
addEventListener('resize', nudge, { passive: true });
addEventListener('scroll', nudge, { passive: true, capture: true });
