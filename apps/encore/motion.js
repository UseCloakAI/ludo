// Encore motion: the JS half of system.css. Springs, continuity (FLIP), presence (enter/exit) and stagger.
// Everything animates transform and opacity only, through the Web Animations API, so it runs on the compositor
// and can be interrupted: a new animation starts from wherever the element is right now, never from a jump.
// Reduced motion: things cross-fade in place, nothing travels. See tools/encore/DESIGN.md.

const css = getComputedStyle(document.documentElement);
const supportsLinear = typeof CSS !== 'undefined' && CSS.supports?.('transition-timing-function', 'linear(0, 1)');
const rm = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

export const reduced = () => rm.matches;

/** A spring from system.css: { easing, duration } in ms. */
export function spring(name = 'smooth') {
  const easing = css.getPropertyValue(`--spring-${name}`).trim() || 'cubic-bezier(0.22, 1, 0.36, 1)';
  const duration = parseFloat(css.getPropertyValue(`--spring-${name}-dur`)) || 500;
  return { easing: supportsLinear || !easing.startsWith('linear') ? easing : 'cubic-bezier(0.22, 1, 0.36, 1)', duration };
}

const EXIT = { easing: 'cubic-bezier(0.4, 0, 1, 1)', duration: 160 };
const ENTER_FADE = { easing: 'cubic-bezier(0.22, 1, 0.36, 1)', duration: 240 };
const STAGGER = 22;
const STAGGER_CAP = 10;

const running = new WeakMap(); // element -> our Animation, so a new one can take over from it

/** Animate an element, taking over from any animation of ours already on it (interruptible). */
export function animate(el, keyframes, opts = {}) {
  if (!el || typeof el.animate !== 'function') return null;
  const prev = running.get(el);
  if (prev && prev.playState !== 'finished') {
    // Start from where it is now: freeze the in-between frame, then let the new animation begin there.
    const cs = getComputedStyle(el);
    const from = { transform: cs.transform === 'none' ? 'none' : cs.transform, opacity: cs.opacity };
    prev.cancel();
    if (Array.isArray(keyframes) && keyframes.length > 1) keyframes = [{ ...keyframes[0], ...pick(from, keyframes[0]) }, ...keyframes.slice(1)];
  }
  const a = el.animate(keyframes, { fill: 'both', ...opts });
  running.set(el, a);
  a.finished.then(() => { if (running.get(el) === a) { running.delete(el); if (opts.keep !== true) a.cancel(); } }, () => {});
  return a;
}
const pick = (from, frame) => Object.fromEntries(Object.keys(frame).filter((k) => k in from).map((k) => [k, from[k]]));

/** Bring elements in: rise a little and fade, one after another. Returns when the last has landed. */
export function enter(els, { y, scale = 1, delay = 0, springName = 'smooth' } = {}) {
  const list = [...(els?.length !== undefined ? els : [els])].filter(Boolean);
  const lift = y ?? (reduced() ? 0 : 6);
  const s = reduced() ? ENTER_FADE : spring(springName);
  return Promise.all(list.map((el, i) => {
    const d = delay + Math.min(i, STAGGER_CAP) * (reduced() ? 0 : STAGGER);
    const from = { opacity: 0, transform: `translate3d(0, ${lift}px, 0) scale(${reduced() ? 1 : scale})` };
    const a = animate(el, [from, { opacity: 1, transform: 'none' }], { ...s, delay: d });
    return a?.finished.catch(() => {});
  }));
}

/** Take an element away (quicker than it came), then hide or remove it. */
export function exit(el, { y = 4, scale = 0.98, remove = false, hide = true } = {}) {
  if (!el) return Promise.resolve();
  const to = reduced() ? { opacity: 0 } : { opacity: 0, transform: `translate3d(0, ${y}px, 0) scale(${scale})` };
  const a = animate(el, [{ opacity: 1, transform: 'none' }, to], EXIT);
  const done = () => { if (remove) el.remove(); else if (hide) el.hidden = true; };
  if (!a) { done(); return Promise.resolve(); }
  return a.finished.then(() => { a.cancel(); done(); }, () => {});
}

/**
 * Continuity for lists that re-render: keyed by data-id. Call before changing the DOM; it returns a function
 * to call after. Items that stayed glide from where they were, new ones rise in, in order.
 *   const done = flip(list); render(); done();
 */
export function flip(container, selector = '[data-id]') {
  if (!container) return () => {};
  const before = new Map();
  for (const el of container.querySelectorAll(selector)) before.set(el.dataset.id, el.getBoundingClientRect());
  return () => {
    if (!container.isConnected) return;
    const fresh = [];
    for (const el of container.querySelectorAll(selector)) {
      const was = before.get(el.dataset.id);
      if (!was) { if (!el.classList.contains('is-entering')) fresh.push(el); continue; }
      const now = el.getBoundingClientRect();
      const dx = was.left - now.left, dy = was.top - now.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      if (reduced()) continue;
      animate(el, [{ transform: `translate3d(${dx}px, ${dy}px, 0)` }, { transform: 'none' }], spring('smooth'));
    }
    if (before.size) enter(fresh); // first render of a list isn't an "add": the caller decides how it arrives
  };
}

/** Open or close a floating thing (menu, panel, popover): scale from its origin, fade; hidden when closed. */
export function presence(el, open, { origin, y = -4 } = {}) {
  if (!el) return Promise.resolve();
  if (origin) el.style.transformOrigin = origin;
  if (open) {
    el.hidden = false;
    const from = reduced() ? { opacity: 0 } : { opacity: 0, transform: `translate3d(0, ${y}px, 0) scale(0.96)` };
    return animate(el, [from, { opacity: 1, transform: 'none' }], spring('snappy'))?.finished.catch(() => {}) ?? Promise.resolve();
  }
  if (el.hidden) return Promise.resolve();
  return exit(el, { y: y / 2, scale: 0.97 });
}

/** Press feedback for anything clickable that isn't a plain button (rows, art). Buttons get it from CSS. */
export function pressable(el) {
  if (!el || reduced()) return;
  let down = false;
  el.addEventListener('pointerdown', () => {
    down = true;
    animate(el, [{ transform: 'none' }, { transform: 'scale(0.985)' }], { duration: 90, easing: 'cubic-bezier(0.4, 0, 1, 1)', keep: true });
  });
  const up = () => {
    if (!down) return;
    down = false;
    animate(el, [{ transform: 'scale(0.985)' }, { transform: 'none' }], spring('snappy'));
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointerleave', up);
  el.addEventListener('pointercancel', up);
}

/**
 * Press feedback for a whole subtree, by delegation: anything matching `selector` dips to `scale` on pointer
 * down and springs back on release. Uses the individual `scale` property, so it never fights a component's own
 * transform or transitions.
 */
export function pressFeedback(root, selector, { scale = 0.96, rowSelector = null, rowScale = 0.988 } = {}) {
  if (!root || typeof Element === 'undefined' || !('animate' in Element.prototype)) return;
  if (typeof CSS !== 'undefined' && !CSS.supports?.('scale', '1')) return;
  let held = null; // { el, anim }
  const release = () => {
    if (!held) return;
    const { el, anim } = held;
    held = null;
    const now = parseFloat(getComputedStyle(el).scale) || 1; // from wherever the dip got to
    anim.cancel();
    if (!el.isConnected || now === 1) return;
    const s = spring('snappy');
    el.animate([{ scale: String(now) }, { scale: '1' }], { duration: s.duration, easing: s.easing });
  };
  root.addEventListener('pointerdown', (e) => {
    if (reduced() || (e.button !== undefined && e.button !== 0)) return;
    let el = e.target.closest?.(selector);
    let to = scale;
    if (!el && rowSelector) { el = e.target.closest?.(rowSelector); to = rowScale; }
    if (!el || el.disabled || e.target.closest('[data-grip]') || el.closest('.is-sorting')) return;
    release();
    const anim = el.animate([{ scale: '1' }, { scale: String(to) }], { duration: 90, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' });
    held = { el, anim };
  }, { passive: true });
  for (const t of ['pointerup', 'pointercancel', 'dragstart']) addEventListener(t, release, { passive: true, capture: true });
}

/**
 * Glide through reflows: when `root` is resized (a sidebar springing open, a window resizing) and its contents
 * re-wrap, things would jump to their new places in one frame. This watches `parts()` and, when one of them
 * jumps rather than drifts, moves it from where it was on screen to its new place on a spring. A second jump
 * mid-way takes over from wherever it is, so reversing the resize reverses the glide. Uses the individual
 * `translate` property so it never fights a component's own transforms. Positions are relative to `root`'s
 * parent, so the parent moving as a whole (the stage sliding) doesn't count as a jump.
 */
export function glideOnReflow(root, parts) {
  if (!root || typeof ResizeObserver === 'undefined' || typeof CSS === 'undefined' || !CSS.supports?.('translate', '1px')) return () => {};
  const state = new WeakMap(); // el -> { vis: {x, y}, anim }
  let lastW = 0;
  const offset = (el) => {
    const t = getComputedStyle(el).translate;
    if (!t || t === 'none') return { x: 0, y: 0 };
    const [x = 0, y = 0] = t.split(' ').map((v) => parseFloat(v) || 0);
    return { x, y };
  };
  const ro = new ResizeObserver(() => {
    const base = root.parentElement?.getBoundingClientRect();
    if (!base || !root.isConnected) return;
    const w = root.getBoundingClientRect().width;
    const dw = lastW ? Math.abs(w - lastW) : 0;
    lastW = w;
    for (const el of parts()) {
      if (!el?.isConnected || el.hidden) continue;
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      const vis = { x: r.left - base.left, y: r.top - base.top };
      const cur = offset(el);
      const layout = { x: vis.x - cur.x, y: vis.y - cur.y };
      const s = state.get(el);
      if (!s) { state.set(el, { vis, anim: null }); continue; }
      const dx = s.vis.x - layout.x, dy = s.vis.y - layout.y;
      // A wrap moves something across or down by its own size; the resize alone only drifts it by about dw.
      const jumped = dw > 0 && !reduced() && (Math.abs(dy) > 8 || Math.abs(dx) > dw + 16);
      if (jumped) {
        // Start where it was last seen on screen (s.vis stays: that's where the first frame draws it).
        s.anim?.cancel();
        const sp = spring('smooth');
        s.anim = el.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0px 0px' }], { duration: sp.duration, easing: sp.easing });
      } else {
        s.vis = vis;
      }
    }
  });
  ro.observe(root);
  return () => ro.disconnect();
}
