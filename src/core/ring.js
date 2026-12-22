/* Focus changes immediately. Wipe the old outline away, swap bounds while
   transparent, then reveal the new outline before lighting its control. */
import { calm } from './prefs.js';

// what the ring wraps when focus is on something bigger: the picture of a tile or a shot
const PART = [['.tile', '.cv'], ['.shot', 'img'], ['.cov', '.cv'], ['.ix', 'b']];
let ring, el = null, raf = 0, still = 0, r = null, move = null;
let release, acquire, edge, glow, flash, bump;

function make() {
  ring = document.createElement('div'); ring.id = 'ring'; ring.setAttribute('aria-hidden', 'true');
  edge = document.createElement('i');
  const box = document.createElement('b'); box.className = 'glow'; glow = document.createElement('b'); box.append(glow);
  ring.append(edge, box); document.body.append(ring);
  const css = getComputedStyle(ring);
  release = parseFloat(css.getPropertyValue('--focus-release'));
  acquire = parseFloat(css.getPropertyValue('--focus-recover'));
}
function partOf(n) {
  if (n.matches('input, textarea')) return n.closest('.flt') || n;    // a field inside a search box: the whole box
  for (const [a, b] of PART) if (n.matches(a)) return n.querySelector(b) || n;
  return n;
}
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
  const side = Math.ceil(Math.hypot(r.w, r.h) / 128) * 128;
  s.setProperty('--sq', side + 'px');
  const c = g.clip, m = g.pad + 1;                  // the ring may stand out past the scroller by its own width, no more
  s.clipPath = c ? `inset(${Math.max(0, c.top - m - r.y)}px ${Math.max(0, r.x + r.w - c.right - m)}px ${Math.max(0, r.y + r.h - c.bottom - m)}px ${Math.max(0, c.left - m - r.x)}px)` : '';
  ring.classList.toggle('up', g.up); ring.classList.toggle('on', !g.gone);
}
const angles = { right: 90, left: 270, down: 180, up: 0 };
function direction(from, to) {
  const dx = to.x + to.w / 2 - from.x - from.w / 2;
  const dy = to.y + to.h / 2 - from.y - from.h / 2;
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 90 : 270) : (dy > 0 ? 180 : 0);
}

// Move the soft edge all the way beyond each end of the control.
function wipe(angle, progress, incoming) {
  const d = -25 + 75 * progress;
  const x = angle === 90 ? d : angle === 270 ? -d : 0;
  const y = angle === 180 ? d : angle === 0 ? -d : 0;
  glow.style.transform = `translate(${x}%, ${y}%)`;
  glow.style.opacity = incoming ? 0 : Math.sin(Math.PI * progress);
  const end = progress * 145;
  const a = incoming ? 'black' : 'transparent', b = incoming ? 'transparent' : 'black';
  ring.style.maskImage = `linear-gradient(${angle}deg, ${a} ${end - 45}%, ${b} ${end}%)`;
}

function step(t) {
  raf = 0;
  if (!el?.isConnected) return off();
  const previous = r;
  if (calm()) move = null;
  if (move && t < move.swap) {
    // If interrupted, finish erasing the currently visible portion only.
    const p = Math.max(0, (t - move.start) / (move.swap - move.start));
    move.visible = move.initial * (1 - p);
    wipe(move.out, 1 - move.visible, false);
  } else {
    if (bump?.playState !== 'running' || move) r = goal();
    if (move) {
      move.visible = Math.min(1, (t - move.swap) / move.duration);
      move.incoming = true;
      wipe(move.angle, move.visible, true);
      if (move.visible >= 1) move = null;
    }
    if (!move) { ring.style.maskImage = ''; glow.style.opacity = 0; }
    paint(r);
    // Delay only the visual state. Enter/A always acts on logical focus.
    if (!move && !el.hasAttribute('data-lit')) el.setAttribute('data-lit', '');
  }
  const changed = previous.x !== r.x || previous.y !== r.y || previous.w !== r.w || previous.h !== r.h;
  still = changed || move ? 0 : still + 1;
  if (still < 6) raf = requestAnimationFrame(step);
}
const kick = () => { still = 0; if (!raf) raf = requestAnimationFrame(step); };

// A redraw may replace the node without changing the logical destination.
export function track(n, moved = true, dir = '') {
  if (!ring) make();
  // the quick menu can sit in the browser's top layer (a popover), over anything with any z-index: the ring goes in with it
  const q = n.closest('#quick'); let top = false; try { top = !!q && q.matches(':popover-open'); } catch (e) {}
  const host = top ? q : document.body;
  if (ring.parentElement !== host) host.append(ring);
  const was = el; el = n;
  if (was !== n) { flash?.cancel(); bump?.cancel(); }
  if (!r || !was || !ring.classList.contains('on') || calm()) {
    move = null; ring.style.maskImage = ''; r = goal(); paint(r);
  } else if (moved && was !== n) {
    const start = performance.now();
    const angle = angles[dir] ?? direction(r, goal());
    const initial = move?.visible ?? 1, speed = move ? .55 : 1;
    // Reversing the gradient on acquisition preserves the exact mask.
    const out = !move ? angle : move.incoming ? (move.angle + 180) % 360 : move.out;
    move = { start, swap: start + release * initial * speed, duration: acquire * speed,
      initial, visible: initial, angle, out };
  }
  if (!move) n.setAttribute('data-lit', '');
  kick();
}
export const nudge = () => { if (el && ring) kick(); };
export function press() {
  if (!el || calm()) return;
  flash?.cancel();
  flash = edge.animate([{ scale: '1', filter: 'brightness(1)' }, { scale: '.955', filter: 'brightness(1.6)', offset: .3 }, { scale: '1', filter: 'brightness(1)' }],
    { duration: 420, easing: 'cubic-bezier(.3,.7,.2,1)', composite: 'add' });
}
export function shove(k, o) {
  if (!el || calm()) return;
  bump?.cancel();
  bump = ring.animate(k, { ...o, composite: 'add' });
}
export function off() {
  flash?.cancel(); bump?.cancel();
  if (glow) glow.style.opacity = 0;
  el = move = null;
  if (ring) { ring.classList.remove('on'); ring.style.maskImage = ''; }
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
}
addEventListener('resize', nudge, { passive: true });
addEventListener('scroll', nudge, { passive: true, capture: true });
