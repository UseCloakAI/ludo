/* Pointer scrolling: with a mouse wheel, a trackpad or a finger, Ludo's menus scroll like a normal page.
   Most menus move by sliding a node (CSS transform) so the controller's focus stays in view. Here a wheel or a drag
   moves that same node by pixels instead, smoothly, with momentum after a flick. While a node is moved this way it
   carries `data-free`, and its owner (shop.js, settings.js, app.js) leaves it where the player put it. The first key
   or controller press calls reset(): the flags go and each owner slides back to its focused item, as before.
   Lists that already scroll natively (overflow: auto) are left to the browser. */

// Sliders, moved by transform. `ax`: the axis. `box`: the clipping box the content scrolls inside (else the page).
// `range(node)` overrides the limits. `pad`: room left past the end, in --u units.
const SLIDERS = [
  { sel: '#store .st-body', ax: 'y', box: (n) => n.parentElement, pad: 4 },
  { sel: '#store .st-grid', ax: 'y', box: (n) => n.parentElement, pad: 4 },
  { sel: '#store .lib-grid', ax: 'y', box: (n) => n.parentElement, pad: 4 },
  { sel: '#settings .set-list', ax: 'y', box: (n) => n.parentElement, pad: 4 },
  { sel: '#store .st-track', ax: 'x' },
  { sel: '#store .cards', ax: 'x' },
  { sel: '#cards', ax: 'x' },
  { sel: '#row', ax: 'x', range: (n) => [-Math.max(0, n.children.length - 1) * opts.rowStep(), 0] },
];
// Boxes that clip their content (overflow: hidden) and are moved with scrollTop
const TOPS = ['#settings .set-main', '.sr-right'];
// The page's main scroller: what the wheel moves when the pointer isn't over anything that scrolls
const MAIN = ['#store .st-body', '#store .st-grid', '#store .lib-grid', '#settings .set-list', '#settings .set-main'];

let opts = { u: () => 10, rowStep: () => 60, live: () => true, use: () => {}, home: () => null };
const shown = (n) => n && n.isConnected && n.getClientRects().length > 0;
const spec = (n) => SLIDERS.find((s) => n.matches(s.sel));
// where the node is right now (mid-slide included), from its computed transform
const pos = (n, ax) => { const t = getComputedStyle(n).transform; if (!t || t === 'none') return 0; const m = new DOMMatrixReadOnly(t); return ax === 'x' ? m.m41 : m.m42; };

function limits(n, s) {
  if (s.range) return s.range(n);
  const pad = (s.pad || 0) * opts.u();
  if (s.ax === 'y') {
    const box = s.box ? s.box(n) : document.documentElement;
    return [Math.min(0, box.clientHeight - (n.offsetTop + n.scrollHeight) - pad), 0];
  }
  // sideways: the last item may come in as far as the first one starts from the left edge
  const box = s.box ? s.box(n) : n.closest('.page, .screen') || document.documentElement;
  const br = box.getBoundingClientRect(), nr = n.getBoundingClientRect(), last = n.lastElementChild;
  if (!last) return [0, 0];
  const left = nr.left - br.left - pos(n, 'x'), inset = left + (parseFloat(getComputedStyle(n).paddingLeft) || 0);
  const end = last.getBoundingClientRect().right - nr.left;
  return [Math.min(0, br.width - inset - (left + end)), 0];
}
// Move a scroller by d pixels along ax. Returns how far it actually moved.
function move(t, d) {
  if (t.kind === 'top') {
    const was = t.n.scrollTop; t.n.scrollTop = was + d; t.n.dataset.free = '1';
    return t.n.scrollTop - was;
  }
  const n = t.n, [lo, hi] = limits(n, t.s), was = pos(n, t.s.ax);
  const v = Math.max(lo, Math.min(hi, was + d));
  if (v === was) return 0;
  const x = t.s.ax === 'x' ? v : pos(n, 'x'), y = t.s.ax === 'y' ? v : pos(n, 'y');
  n.dataset.free = '1'; n.classList.add('pfree');
  n.dataset.tx = x; n.dataset.ty = y; n.style.transform = n.id === 'row' || n.id === 'cards' ? `translateX(${x}px)` : `translate(${x}px, ${y}px)`;
  return v - was;
}
// Room to move from here, in the direction of d
function room(t, d) {
  if (t.kind === 'top') { const n = t.n; return d > 0 ? n.scrollTop < n.scrollHeight - n.clientHeight - 1 : n.scrollTop > 0; }
  const [lo, hi] = limits(t.n, t.s), p = pos(t.n, t.s.ax);
  return d > 0 ? p < hi - .5 : p > lo + .5;
}
// The scroller under the pointer for this axis: sliders and clipped boxes here, or null when a native list owns it.
// `delta` is in "content moves" terms: positive moves content right / down.
function find(target, ax, delta) {
  for (let n = target; n && n !== document.body; n = n.parentElement) {
    if (n.matches('input, textarea, select, #account, dialog, #dialog')) return { native: true };
    const cs = getComputedStyle(n);
    const ov = ax === 'y' ? cs.overflowY : cs.overflowX;
    if ((ov === 'auto' || ov === 'scroll') && (ax === 'y' ? n.scrollHeight > n.clientHeight : n.scrollWidth > n.clientWidth)) return { native: true };
    const s = spec(n);
    if (s && s.ax === ax) { const t = { n, s }; if (room(t, delta)) return t; }
    if (ax === 'y' && TOPS.some((q) => n.matches(q)) && n.scrollHeight > n.clientHeight) { const t = { n, kind: 'top' }; if (room(t, -delta)) return t; }
  }
  return null;
}
function main(ax) {
  if (ax === 'y') {
    for (const q of MAIN) for (const n of document.querySelectorAll(q)) if (shown(n) && n.closest('.page.on')) {
      if (n.matches(TOPS.join(','))) return { n, kind: 'top' };
      return { n, s: spec(n) };
    }
    return null;
  }
  const h = opts.home(); return h ? { n: h, s: spec(h) } : null;
}
// apply a content delta (positive = content moves right / down) to a scroller
const apply = (t, d) => t.kind === 'top' ? -move(t, -d) : move(t, d);

/* ---------- Wheel ---------- */
// phones (body.phone): every list is a plain native scroller, so the finger and the browser own scrolling
const phone = () => document.body.classList.contains('phone');
function onWheel(e) {
  if (!opts.live() || e.ctrlKey || phone()) return;
  const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight * .8 : 1;
  let dx = e.deltaX * k, dy = e.deltaY * k;
  if (e.shiftKey && !dx) { dx = dy; dy = 0; }
  const ax = Math.abs(dy) >= Math.abs(dx) ? 'y' : 'x', d = -(ax === 'y' ? dy : dx);
  if (!d) return;
  let t = find(e.target, ax, d);
  if (t && t.native) return;
  if (!t) t = main(ax);
  // a plain mouse wheel on a page that only scrolls sideways (the home row): the wheel moves it sideways
  if (!t && ax === 'y') { t = find(e.target, 'x', d) || main('x'); if (t && t.native) return; }
  if (!t) return;
  opts.use(false);
  stopFling();
  // a mouse notch jumps ~100 px: glide there over a few frames, like a page does; trackpads send small steps anyway
  if (glide.t && glide.t.n !== t.n) glide.rem = 0;
  glide.t = t; glide.rem += d;
  if (!glide.raf) glide.raf = requestAnimationFrame(glideStep);
}
const glide = { t: null, rem: 0, raf: 0 };
function glideStep() {
  glide.raf = 0;
  if (!glide.t || Math.abs(glide.rem) < .5) { glide.rem = 0; return; }
  const step = Math.abs(glide.rem) < 2 ? glide.rem : glide.rem * .35;
  const done = apply(glide.t, step);
  glide.rem = done ? glide.rem - step : 0;                                  // hit the end: drop the rest
  if (glide.rem) glide.raf = requestAnimationFrame(glideStep);
}

/* ---------- Touch: drag with an axis lock, then momentum ---------- */
let drag = null, fling = 0, eatClick = 0;
function stopFling() { cancelAnimationFrame(fling); fling = 0; }
function stopGlide() { cancelAnimationFrame(glide.raf); glide.raf = 0; glide.rem = 0; }
function onStart(e) {
  stopFling(); stopGlide();
  if (!opts.live() || e.touches.length !== 1 || phone()) { drag = null; return; }
  const p = e.touches[0];
  drag = { x: p.clientX, y: p.clientY, lx: p.clientX, ly: p.clientY, target: e.target, t: null, ax: null, v: 0, lt: e.timeStamp, moved: false };
}
function onMove(e) {
  if (!drag || e.touches.length !== 1) return;
  const p = e.touches[0], dx = p.clientX - drag.x, dy = p.clientY - drag.y;
  if (!drag.ax) {
    if (Math.hypot(dx, dy) < 8) return;
    drag.ax = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    const d = drag.ax === 'x' ? dx : dy;
    const t = find(drag.target, drag.ax, d) || main(drag.ax);           // anywhere on the page moves its main list
    if (!t || t.native) { drag = null; return; }
    drag.t = t; drag.moved = true; opts.use(true);
  }
  const step = drag.ax === 'x' ? p.clientX - drag.lx : p.clientY - drag.ly, dt = Math.max(1, e.timeStamp - drag.lt);
  drag.lx = p.clientX; drag.ly = p.clientY; drag.lt = e.timeStamp;
  drag.v = drag.v * .2 + (step / dt) * .8;                                  // px per ms, smoothed
  apply(drag.t, step);
  if (e.cancelable) e.preventDefault();
}
function onEnd() {
  if (!drag) return;
  const { t, v, moved } = drag; drag = null;
  if (!moved || !t) return;
  eatClick = performance.now() + 350;                                       // the lift after a drag isn't a tap
  let vel = Math.abs(v) < .08 ? 0 : v, last = performance.now();
  const go = (now) => {
    const dt = Math.min(40, now - last); last = now;
    if (Math.abs(vel) < .02 || !apply(t, vel * dt)) { fling = 0; return; }
    vel *= Math.pow(.995, dt);                                              // about a second of glide from a quick flick
    fling = requestAnimationFrame(go);
  };
  if (vel) fling = requestAnimationFrame(go);
}

/* ---------- Back to the selector ---------- */
export function reset() {
  stopFling(); stopGlide();
  let any = false;
  document.querySelectorAll('[data-free]').forEach((n) => { delete n.dataset.free; n.classList.remove('pfree'); any = true; });
  if (any) dispatchEvent(new Event('ludo-pscroll-reset'));
}
export const isFree = (n) => !!(n && n.dataset && n.dataset.free);

export function initPointerScroll(o) {
  opts = { ...opts, ...o };
  addEventListener('wheel', onWheel, { passive: true });
  addEventListener('touchstart', onStart, { passive: true });
  addEventListener('touchmove', onMove, { passive: false });
  addEventListener('touchend', onEnd, { passive: true });
  addEventListener('touchcancel', onEnd, { passive: true });
  addEventListener('click', (e) => { if (performance.now() < eatClick) { e.stopPropagation(); e.preventDefault(); eatClick = 0; } }, true);
}
