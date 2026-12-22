/* The focus ring. One ring for the whole app, drawn over everything, that wraps whatever has focus and glides to the
   next thing when focus moves (a spring, so it settles with a touch of give), resizing and re-rounding on the way.
   Its edge is a gradient that sweeps round once on each move, tinted by the art, and it fades in and out with the
   controller or keyboard: the mouse and touch never see it.

   Cost: it only runs while something moves. Once the ring and the thing under it are still, it stops (no per-frame
   work while Ludo sits idle). Lite keeps the glide but drops the sweep and glow; Reduce Motion jumps. */
import { calm } from './prefs.js';

// what the ring wraps when focus is on something bigger: the play button on an open title, the picture of a shot
const PART = [['.slot.open', '.pb'], ['.shot', 'img'], ['.cov', '.cv'], ['.ix', 'b']];
const K = 560, D = 36;                                 // spring: stiffness, damping (a little under critical: a touch of give)
let ring, edge, el = null, raf = 0, last = 0, still = 0, r = null, v = null, sweepAnim = null;

function make() {
  ring = document.createElement('div'); ring.id = 'ring'; ring.setAttribute('aria-hidden', 'true');
  edge = document.createElement('i'); ring.append(edge); document.body.append(ring);
}
const lite = () => document.documentElement.classList.contains('lite');
const partOf = (n) => { for (const [a, b] of PART) if (n.matches(a)) return n.querySelector(b) || n; return n; };
function goal() {
  const t = partOf(el), b = t.getBoundingClientRect(), cs = getComputedStyle(ring), pad = (parseFloat(cs.columnGap) || 3) + (parseFloat(cs.paddingTop) || 2);
  const tr = getComputedStyle(t).borderTopLeftRadius, rad = tr.endsWith('%') ? parseFloat(tr) / 100 * Math.min(b.width, b.height) : parseFloat(tr) || 0;
  // clipped to what scrolls it, so it never hangs over a header
  // every scroller it sits in counts, each along its own axis (a row of shots inside a page that scrolls down)
  let clip = null;
  for (let sc = t.closest('[data-scroll]'); sc; sc = sc.parentElement?.closest('[data-scroll]')) {
    const c = sc.getBoundingClientRect(), y = sc.dataset.scroll === 'y'; clip ||= { top: -1e5, bottom: 1e5, left: -1e5, right: 1e5 };
    if (y) { clip.top = Math.max(clip.top, c.top); clip.bottom = Math.min(clip.bottom, c.bottom); } else { clip.left = Math.max(clip.left, c.left); clip.right = Math.min(clip.right, c.right); }
  }
  return { x: b.left - pad, y: b.top - pad, w: b.width + pad * 2, h: b.height + pad * 2, rad: rad ? rad + pad : Math.min(b.height, b.width) * .14 + pad, pad, clip, up: !!t.closest('.layer, #quick'), gone: !b.width && !b.height };
}
function paint(g) {
  const s = ring.style;
  s.transform = `translate(${r.x}px, ${r.y}px)`; s.width = r.w + 'px'; s.height = r.h + 'px'; s.borderRadius = r.rad + 'px';
  const c = g.clip, m = g.pad + 1;                  // the ring may stand out past the scroller by its own width, no more
  s.clipPath = c ? `inset(${Math.max(0, c.top - m - r.y)}px ${Math.max(0, r.x + r.w - c.right - m)}px ${Math.max(0, r.y + r.h - c.bottom - m)}px ${Math.max(0, c.left - m - r.x)}px)` : '';
  ring.classList.toggle('up', g.up); ring.classList.toggle('on', !g.gone);
}
function step(t) {
  raf = 0;
  if (!el || !el.isConnected) { off(); return; }
  const g = goal(), dt = Math.min(.034, (t - last) / 1000 || .016); last = t;
  let moving = false;
  if (calm()) { r = g; v = { x: 0, y: 0, w: 0, h: 0, rad: 0 }; paint(g); return; }   // Reduce Motion: it stays on its control, no spring
  for (const k of ['x', 'y', 'w', 'h', 'rad']) {
    const a = -K * (r[k] - g[k]) - D * v[k]; v[k] += a * dt; r[k] += v[k] * dt;
    if (Math.abs(r[k] - g[k]) > .3 || Math.abs(v[k]) > 4) moving = true; else { r[k] = g[k]; v[k] = 0; }
  }
  paint(g);
  still = moving ? 0 : still + 1;
  if (still < 6) raf = requestAnimationFrame(step);   // a few still frames in a row (scrolling and layout have settled), then rest
}
const kick = () => { still = 0; if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); } };

// focus landed on n. moved: it came from somewhere else (sweep the edge)
export function track(n, moved = true) {
  if (!ring) make();
  // the quick menu can sit in the browser's top layer (a popover), over anything with any z-index: the ring goes in with it
  const q = n.closest('#quick'); let top = false; try { top = !!q && q.matches(':popover-open'); } catch (e) {}
  const host = top ? q : document.body;
  if (ring.parentElement !== host) host.append(ring);
  const was = el; el = n;
  if (!r || !was || !ring.classList.contains('on') || calm()) { r = goal(); v = { x: 0, y: 0, w: 0, h: 0, rad: 0 }; paint(r); }
  if (moved && was !== n && !calm() && !lite()) sweep();
  kick();
}
// something may have moved under the ring (a redraw, a scroll, a resize)
export const nudge = () => { if (el && ring) kick(); };
export function off() { el = null; if (ring) ring.classList.remove('on'); if (raf) cancelAnimationFrame(raf); raf = 0; }
function sweep() {
  try { sweepAnim?.cancel(); sweepAnim = edge.animate([{ '--ring-a': '-150deg' }, { '--ring-a': '210deg' }], { duration: 1250, easing: 'cubic-bezier(.22, 1, .36, 1)' }); } catch (e) {}
  try { ring.animate([{ opacity: 1 }, { opacity: .45 }], { duration: 800, easing: 'ease-out', pseudoElement: '::before' }); } catch (e) {}
}
addEventListener('resize', nudge, { passive: true });
addEventListener('scroll', nudge, { passive: true, capture: true });
