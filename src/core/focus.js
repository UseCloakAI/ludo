/* Moving around without a mouse. One engine for the whole Console shell (and arrow keys on Desktop).

   Anything with data-f and a data-key can hold focus. Direction presses go to the nearest one that way, judged on
   where things are on screen. Groups (data-g="name" data-dir="x|y|grid") steer it: a press along a row stays in
   the row, and coming back to a row lands where you left it.

   Focus can't get lost: it's kept as a key, not an element, one per page and one per layer. After every redraw
   sync() finds that key again; if it's gone (a deleted game, an answered request) the nearest neighbour takes
   over. Closing a menu goes back to what opened it, because the page under it never lost its own. */
import { S, routeKey, topLayer } from './state.js';
import { $$ } from './dom.js';
import { calm } from './prefs.js';
import * as ring from './ring.js';

const mem = {};                    // context -> { key, group, i }
const groups = {};                 // context/group -> key
let el = null, hook = {};
export const setHooks = (h) => { hook = h; };   // { moved(el, dir, repeat), edge(el, dir) }

const ctxId = () => { const l = topLayer(); return l ? 'l:' + l.id : 'r:' + routeKey(); };
const root = () => { const l = topLayer(); return l ? document.querySelector(`[data-layer="${l.id}"]`) : document.getElementById('app'); };
const ctx = () => (mem[ctxId()] ||= {});
const shown = (n) => !n.disabled && !n.closest('[inert], [data-ghost]') && n.getClientRects().length > 0 && getComputedStyle(n).visibility === 'visible';
const all = (r = root()) => r ? $$('[data-f]', r).filter(shown) : [];
const find = (r, key) => r && key ? r.querySelector(`[data-f][data-key="${CSS.escape(key)}"]`) : null;
const groupOf = (n) => n.closest('[data-g]');
const gkey = (g) => ctxId() + '/' + g.dataset.g;

export const current = () => (el && el.isConnected ? el : null);
export function clearRing() {
  ring.off();
  current()?.setAttribute('data-lit', '');
}
export const keyMode = () => S.mod === 'pad' || S.mod === 'key';

/* ---------- geometry: where things will be once scrolling settles ---------- */
const sc = new Map();              // scroller -> { x, y } it's heading for
function rect(n) {
  const r = n.getBoundingClientRect(); let dx = 0, dy = 0;
  for (const [s, t] of sc) if (s.contains(n)) { dx += s.scrollLeft - t.x; dy += s.scrollTop - t.y; }
  return { l: r.left + dx, r: r.right + dx, t: r.top + dy, b: r.bottom + dy, w: r.width, h: r.height };
}
const FAR = { left: (c, n) => c.l - n.r, right: (c, n) => n.l - c.r, up: (c, n) => c.t - n.b, down: (c, n) => n.t - c.b };
function nearest(from, dir, list) {
  const c = rect(from), hor = dir === 'left' || dir === 'right';
  let best = null, score = Infinity;
  for (const n of list) {
    if (n === from || n.contains(from) || from.contains(n)) continue;
    const r = rect(n), gap = FAR[dir](c, r);
    if (gap < -Math.min(hor ? c.w : c.h, hor ? r.w : r.h) * .5) continue;                 // not that way
    if (hor ? Math.sign((r.l + r.r) - (c.l + c.r)) !== (dir === 'right' ? 1 : -1) : Math.sign((r.t + r.b) - (c.t + c.b)) !== (dir === 'down' ? 1 : -1)) continue;
    const off = hor ? Math.max(0, r.t - c.b, c.t - r.b) : Math.max(0, r.l - c.r, c.l - r.r);   // how far out of line
    const mid = hor ? Math.abs((r.t + r.b) - (c.t + c.b)) / 2 : Math.abs((r.l + r.r) - (c.l + c.r)) / 2;
    const v = Math.max(0, gap) + off * 3 + mid * .35;
    if (v < score) { score = v; best = n; }
  }
  return best;
}

// Sideways, only things alongside count: level with this one, or in a group that sits next to its group. Otherwise
// Right at the end of a row would jump to whatever happens to be further right, half a screen up.
function beside(cur, g) {
  const c = rect(cur), G = g ? rect(g) : c, boxes = new Map(), over = (a, b) => Math.min(a.b, b.b) - Math.max(a.t, b.t) > 2;
  return (n) => { if (over(c, rect(n))) return true; const h = groupOf(n); if (!h) return false; if (!boxes.has(h)) boxes.set(h, over(G, rect(h))); return boxes.get(h); };
}

/* ---------- moving ---------- */
export function move(dir, repeat = false) {
  const cur = current();
  if (!cur) { ensure(true); return true; }
  const hor = dir === 'left' || dir === 'right', g = groupOf(cur), list = all();
  // Cards have a separate action on their right. Do not let it steal
  // vertical movement between cards, or skip it when leaving the card.
  const parent = cur.parentElement.closest('[data-f]');
  if (dir === 'left' && parent) return set(parent, { dir, repeat });
  const child = dir === 'right' && cur.querySelector('[data-f]');
  if (child && shown(child)) return set(child, { dir, repeat });
  let to = null;
  if (g) {
    const axis = g.dataset.dir, along = axis === 'grid' || (axis === 'x') === hor;
    if (along) {
      to = nearest(cur, dir, list.filter((n) => groupOf(n) === g));
    }
  }
  if (!to) {
    const near = hor ? beside(cur, g) : null;
    to = nearest(cur, dir, list.filter((n) => (!g || groupOf(n) !== g) && (!near || near(n))));
    if (!to) return edge(cur, dir);
    if (repeat && g && g.dataset.hold) return edge(cur, dir);        // holding a direction stops at the end of a long list
    const h = groupOf(to);
    if (h && h !== g && (h.dataset.dir === 'x') === !hor && h.dataset.dir !== 'grid') {
      const choices = list.filter(n => groupOf(n) === h);
      to = choices.find(n => n.dataset.key === groups[gkey(h)]) || choices.find(n => n.hasAttribute('data-first')) || to;
    }
  }
  set(to, { dir, repeat });
  return true;
}
// Tab stays inside the frontmost layer, even when its contents change.
export function cycle(backward) {
  const list = all();
  if (!list.length) return false;
  const i = list.indexOf(current()), d = backward ? -1 : 1;
  return set(list[i < 0 ? (backward ? list.length - 1 : 0) : (i + d + list.length) % list.length]);
}
function edge(n, dir) { hook.edge?.(n, dir); ring.nudge(); return true; }

export function set(n, { dir = '', repeat = false, quiet = false, scroll = true } = {}) {
  if (typeof n === 'string') n = find(root(), n);
  if (!n || !shown(n)) return false;
  const was = current(), c = ctx(), g = groupOf(n);
  if (was && was !== n) { was.removeAttribute('data-on'); was.removeAttribute('data-lit'); was.removeAttribute('data-from'); }
  el = n; c.key = n.dataset.key;
  c.group = g ? g.dataset.g : ''; c.i = g ? $$('[data-f]', g).indexOf(n) : 0;
  if (g) groups[gkey(g)] = c.key;
  if (dir) n.setAttribute('data-from', dir); else n.removeAttribute('data-from');
  n.setAttribute('data-on', '');
  if (!keyMode()) { ring.off(); n.setAttribute('data-lit', ''); }
  else {
    const field = n.matches('input, textarea');
    if (S.mod === 'pad' && field) document.activeElement?.blur?.();   // a phone's own keyboard stays away
    else if (document.activeElement !== n && !(topLayer()?.kind === 'osk')) n.focus({ preventScroll: true });
    if (scroll) reveal(n, repeat);
    ring.track(n, !quiet && was !== n, dir);
  }
  if (!quiet && was !== n && hook.moved) hook.moved(n, dir, repeat);
  return true;
}
// Where a page starts: its own marked item, else the first thing in its content, never the navigation around it
const FRAME = '[data-tabs], .cnav, .ctools, .thh, .side, .strip, .mnav, .mtop, .dh, .dock, .fback';
const start = (L) => { const C = L.filter((x) => !x.closest(FRAME)); return C.find((x) => x.hasAttribute('data-first')) || C[0] || L.find((x) => x.hasAttribute('data-first')) || L[0]; };
// Something has focus after this, whatever it takes.
export function ensure(show) {
  const r = root(); if (!r) return null;
  const c = ctx();
  let n = find(r, c.key);
  if (!n || !shown(n)) {
    const g = c.group && r.querySelector(`[data-g="${CSS.escape(c.group)}"]`), L = g ? all(g) : [];
    n = L.length ? L[Math.min(c.i || 0, L.length - 1)] : start(all(r));
  }
  if (n) set(n, { quiet: !show });
  return n;
}
// After a redraw: same key, maybe a new element.
export function sync() {
  const c = ctx(), n = find(root(), c.key);
  if (n && n === el && n.hasAttribute('data-on') && shown(n)) { if (keyMode()) ring.nudge(); return; }
  if (el) { el.removeAttribute('data-on'); el.removeAttribute('data-lit'); el.removeAttribute('data-from'); }
  if (n && shown(n)) return set(n, { quiet: true, scroll: !!el });
  el = null; ring.off();
  if (keyMode()) ensure();
}
// a tab swapped the page in place: focus stays on the same thing if it's still there
export const carry = (from) => { mem['r:' + routeKey()] = { ...mem['r:' + from] }; };
export const forgetPage = (key) => { delete mem['r:' + key]; };
export const remember = (key) => { ctx().key = key; };        // where focus should be next time this page is up
export const keyNow = () => ctx().key || null;
// the mouse, a finger or Tab landed on something: carry on from there
export function follow(n) {
  const t = n && n.closest && n.closest('[data-f]'); if (!t || !root()?.contains(t)) return;
  if (t !== current()) set(t, { quiet: true, scroll: false });
}

/* ---------- scrolling ----------
   data-scroll="x|y" marks what scrolls. The target is set at once and the page eases to it, so holding a direction
   glides instead of stuttering. A wheel or a finger takes over at any time. */
function reveal(n, fast) {
  for (let s = n.parentElement; s; s = s.parentElement) {
    const ax = s.dataset && s.dataset.scroll; if (!ax) continue;
    const box = s.getBoundingClientRect(), t = n.closest('[data-show]') || n, r = rect(s.contains(t) ? t : n), cur = sc.get(s) || { x: s.scrollLeft, y: s.scrollTop };
    const to = { ...cur }, H = box.height, W = box.width;
    if (ax === 'y') {
      const m = Math.min(H * .22, Math.max(0, (H - r.h) / 2)), top = r.t - box.top, bot = r.b - box.top;
      if (top < m) to.y += top - m; else if (bot > H - m) to.y += Math.min(bot - (H - m), top - m);
      if (to.y < H * .16 && n.closest('[data-top]')) to.y = 0;
      to.y = Math.max(0, Math.min(to.y, s.scrollHeight - s.clientHeight));
    } else {
      const m = Math.min(W * .12, Math.max(0, (W - r.w) / 2)), left = r.l - box.left, right = r.r - box.left;
      if (left < m) to.x += left - m; else if (right > W - m) to.x += Math.min(right - (W - m), left - m);
      to.x = Math.max(0, Math.min(to.x, s.scrollWidth - s.clientWidth));
    }
    if (to.x !== cur.x || to.y !== cur.y || !sc.has(s)) glide(s, to, fast);
  }
}
let raf = 0, last = 0;
export function glide(s, to) {
  if (Math.abs(s.scrollLeft - to.x) < 1 && Math.abs(s.scrollTop - to.y) < 1) { sc.delete(s); return; }
  if (calm() || !keyMode()) { s.scrollTo(to.x, to.y); sc.delete(s); return; }
  to.px = s.scrollLeft; to.py = s.scrollTop;
  sc.set(s, to);
  if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); }
}
function step(t) {
  const k = 1 - Math.exp(-Math.min(.05, (t - last) / 1000) * 15); last = t;
  for (const [s, to] of sc) {
    if (!s.isConnected) { sc.delete(s); continue; }
    to.px += (to.x - to.px) * k; to.py += (to.y - to.py) * k;                 // kept here: scrollTop rounds
    const done = Math.abs(to.x - to.px) < .6 && Math.abs(to.y - to.py) < .6;
    s.scrollTo(done ? to.x : to.px, done ? to.y : to.py);
    if (done) sc.delete(s);
  }
  raf = sc.size ? requestAnimationFrame(step) : 0;
}
for (const t of ['wheel', 'touchstart']) addEventListener(t, () => sc.clear(), { passive: true, capture: true });
// the right stick: scroll whatever the focus is in
export function scrollBy(dy) {
  let s = current()?.closest('[data-scroll="y"]') || root()?.querySelector('[data-scroll="y"]');
  if (s) { sc.delete(s); s.scrollTop += dy; }
}
