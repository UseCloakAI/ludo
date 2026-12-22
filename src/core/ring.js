/* A single frame follows live bounds. On navigation the edge dims before
   the shelf moves and brightens as it settles. See SELECTOR.md for samples. */
import { calm } from './prefs.js';

// what the ring wraps when focus is on something bigger: the play button on an open title, the picture of a shot
const PART = [['.slot.open', '.pb'], ['.shot', 'img'], ['.cov', '.cv'], ['.ix', 'b']];
const keys = ['x', 'y', 'w', 'h', 'rad'];
let ring, el = null, raf = 0, still = 0, r = null, move = null;
let strength = 1, travel, recover;

function make() {
  ring = document.createElement('div'); ring.id = 'ring'; ring.setAttribute('aria-hidden', 'true');
  ring.append(document.createElement('i')); document.body.append(ring);
  const css = getComputedStyle(ring);
  travel = parseFloat(css.getPropertyValue('--focus-travel'));
  recover = parseFloat(css.getPropertyValue('--focus-recover'));
}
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
  return { x: b.left - pad, y: b.top - pad, w: b.width + pad * 2, h: b.height + pad * 2, rad: rad ? Math.min(rad, b.height / 2, b.width / 2) + pad : Math.min(b.height, b.width) * .14 + pad, pad, clip, up: !!t.closest('.layer, #quick'), gone: !b.width && !b.height };
}
function paint(g) {
  const s = ring.style;
  s.transform = `translate3d(${r.x}px, ${r.y}px, 0)`;
  s.width = r.w + 'px'; s.height = r.h + 'px'; s.borderRadius = r.rad + 'px';
  s.setProperty('--strength', strength);
  const c = g.clip, m = g.pad + 1;                  // the ring may stand out past the scroller by its own width, no more
  s.clipPath = c ? `inset(${Math.max(0, c.top - m - r.y)}px ${Math.max(0, r.x + r.w - c.right - m)}px ${Math.max(0, r.y + r.h - c.bottom - m)}px ${Math.max(0, c.left - m - r.x)}px)` : '';
  ring.classList.toggle('up', g.up); ring.classList.toggle('on', !g.gone);
}
const clamp = t => Math.min(1, Math.max(0, t));
const smooth = t => t * t * (3 - 2 * t);

function step(t) {
  raf = 0;
  if (!el?.isConnected) return off();
  const g = goal();
  if (calm()) move = null;
  const previous = r, previousStrength = strength;
  r = { ...g };
  strength = 1;
  if (move) {
    const { start, from, level, fast } = move;
    const elapsed = Math.max(0, t - start);
    const duration = fast ? travel * .65 : travel;
    const progress = clamp(elapsed / duration);
    // Most travel happens while the edge is faint. Follow any movement
    // of the destination directly once the transfer is complete.
    const k = smooth(clamp((progress - .1) / .9));
    for (const key of keys) r[key] = from[key] + (g[key] - from[key]) * k;
    const low = fast ? .28 : .09;
    const release = smooth(clamp(progress * 4));
    const arrival = smooth(clamp((elapsed - duration * .85) / (fast ? recover * .6 : recover)));
    strength = level + (low - level) * release + (1 - low) * arrival;
    if (arrival === 1) move = null;
  }
  const changed = keys.some(key => previous[key] !== r[key]);
  if (!still || changed || move || strength !== previousStrength) paint(g);
  still = changed || move ? 0 : still + 1;
  if (still < 6) raf = requestAnimationFrame(step);
}
const kick = () => { still = 0; if (!raf) raf = requestAnimationFrame(step); };

// A redraw may replace the node without changing the logical destination.
export function track(n, moved = true) {
  if (!ring) make();
  // the quick menu can sit in the browser's top layer (a popover), over anything with any z-index: the ring goes in with it
  const q = n.closest('#quick'); let top = false; try { top = !!q && q.matches(':popover-open'); } catch (e) {}
  const host = top ? q : document.body;
  if (ring.parentElement !== host) host.append(ring);
  const was = el; el = n;
  if (!r || !was || !ring.classList.contains('on') || calm()) {
    move = null; strength = 1; r = goal(); paint(r);
  } else if (moved && was !== n) {
    const start = performance.now();
    move = { start, from: r, level: strength, fast: !!move && start - move.start < travel };
  }
  kick();
}
export const nudge = () => { if (el && ring) kick(); };
export function off() {
  el = move = null;
  ring?.classList.remove('on');
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
}
addEventListener('resize', nudge, { passive: true });
addEventListener('scroll', nudge, { passive: true, capture: true });
