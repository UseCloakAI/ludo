/* Ludo's motion, in one place. Views only describe what's on screen; when a redraw changes that, morph() (dom.js)
   says which elements really arrived, left or stayed, and this file moves those and nothing else. So a redraw, a
   refetch or a move of focus can't replay anything: if an element is still there, it doesn't animate.

   What views can say:
     data-pane="slot"   one of several things that take turns in the same place (a page, a tab's content, a chat).
                        When the data-key in a slot changes, the old one leaves as the new one comes in.
     data-flow="name"   a list. New items come in alone, gone ones fade, the rest slide to where they now belong.
     data-carry="x:id"  the same thing on two pages (a title's art, logo, play button): it travels between them.

   Everything can be interrupted. Something told to leave half-way in leaves from where it is; something reopened
   while it's leaving comes back from where it is; a page left mid-arrival hands its place to the next one.
   What's leaving is a ghost: still drawn, but out of the layout, focus and input at once, so nothing waits for it.

   Times and curves are the tokens in css/tokens.css. Only opacity, translate, scale and clip-path move (and a form
   card's height). Reduce Motion turns all of it into plain fades. Lite keeps menus and sheets, and changes pages at
   once. The focus ring isn't part of this: core/ring.js moves it, and is only told when something under it settles. */
import { S } from './state.js';
import { calm } from './prefs.js';
import { $$ } from './dom.js';
import { nudge } from './ring.js';

const root = document.documentElement, lite = () => root.classList.contains('lite');
const cache = {};
const tok = (n) => (cache[n] ??= getComputedStyle(root).getPropertyValue('--' + n).trim());
const ms = (d) => (typeof d === 'number' ? d : parseFloat(tok(d)) || 0);
const curves = {};
export const curve = (e) => (curves[e] ??= CSS.supports('animation-timing-function', tok(e)) ? tok(e) : 'cubic-bezier(.22, 1, .36, 1)');
export const time = ms;
const live = (sel, el = document) => $$(sel, el).filter((n) => !n.closest('[data-ghost]'));
const seen = (r) => r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
const radius = (el) => parseFloat(getComputedStyle(el.matches('.gart') ? el.parentElement : el).borderTopLeftRadius) || 0;

/* ---------- moving one thing ---------- */
const going = new Map();                         // element -> what's moving it
const isMoving = (el) => { const a = going.get(el); return !!a && a.playState !== 'finished'; };
export const stop = (el) => { const a = going.get(el); if (a) { going.delete(el); a.cancel(); a.over?.(); } };
export const pose = (el) => { const c = getComputedStyle(el); return { opacity: c.opacity, translate: c.translate, scale: c.scale }; };
// from there to where it belongs. both: held the whole way (a transform-origin). done: when it's there; over: then, or if it's stopped
export function play(el, from, d = 't2', e = 'glide', { both, to, delay = 0, over, done } = {}) {
  if (!el) return;
  if (calm()) { over?.(); done?.(); if (from.opacity == null) return stop(el); from = { opacity: from.opacity }; both = to = over = undefined; d = 't2'; }
  stop(el);
  const a = el.animate([{ ...from, ...both, offset: 0 }, { ...to, ...both, offset: 1 }], { duration: ms(d), easing: curve(e), delay, fill: 'both' });     // held to the last, so there's never a frame between here and its own place
  a.over = over; going.set(el, a);
  a.onfinish = () => { if (going.get(el) === a) going.delete(el); a.cancel(); over?.(); done?.(); nudge(); };
  return a;
}
// from wherever it is now, away. It stays there: whoever calls this removes it
function leave(el, to, d = 't1', e = 'leave', both) {
  const from = pose(el); stop(el);
  if (calm()) { to = { opacity: 0 }; both = undefined; }
  el.animate([{ ...from, ...both }, { ...from, ...to, ...both }], { duration: ms(d), easing: curve(e), fill: 'forwards' });
  return ms(d);
}
const x = (dir, k = 1) => (dir ? `calc(var(--shift) * ${dir * k}) 0` : 'none');

/* ---------- presses ----------
   In fast, ease back out, by a size's worth: a small button dips more than a card. A press during the last
   one carries on from there. The focus ring rides on what it's round, so these times are the ring's: leave them. */
const depth = (el) => 1 - Math.min(.045, 7 / Math.max(el.offsetWidth, el.offsetHeight, 1));
export const pressIn = (el) => { nudge(); const s = getComputedStyle(el).scale; return el.animate([{ scale: s === 'none' ? 1 : s }, { scale: depth(el) }], { duration: 80, easing: 'ease-out', fill: 'forwards' }); };
export function pressOut(el, a) {
  const k = a && a.effect.getComputedTiming().progress < .8 ? getComputedStyle(el).scale : depth(el);
  a?.cancel(); el.animate([{ scale: k }, { scale: 1 }], { duration: ms('focus-travel'), easing: curve('focus-slide') });
}
// what was pressed last: what opens next opens from there
let cause = null;
export const caused = (el, ev) => { const r = el.getBoundingClientRect(); cause = { el, x: ev?.clientX || r.left + r.width / 2, y: ev?.clientY || r.top + r.height / 2, t: performance.now() }; };
const recent = () => cause && performance.now() - cause.t < 700 ? cause : null;

/* ---------- a finger on something ----------
   grip() takes over from whatever was moving it, without a jump; drag() follows; release() lets it settle. */
export function grip(el) {
  const y = el.getBoundingClientRect(); stop(el); const z = el.getBoundingClientRect();
  el.setAttribute('data-drag', '');
  return { x: y.left - z.left, y: y.top - z.top };
}
export const drag = (el, dx, dy) => { el.style.translate = `${dx}px ${dy}px`; };
export function release(el, settle = true) {
  const at = el.style.translate; el.removeAttribute('data-drag');
  if (settle) { el.style.translate = ''; play(el, { translate: at || 'none' }, 't3', 'glide'); }
}

// a sheet's dimming follows the sheet; let go of, it comes back with it
export function clearVeil(el) { const o = el.style.opacity; el.removeAttribute('data-drag'); el.style.opacity = ''; if (o) play(el, { opacity: o }, 't3', 'glide'); }

/* ---------- ghosts: what's on its way out ---------- */
const ghosts = new Set();
const NAMES = ['data-f', 'data-key', 'data-on', 'data-from', 'data-g', 'data-first', 'data-field', 'data-layer', 'data-stick', 'data-tabs', 'data-flow', 'data-pane', 'data-carry', 'data-drag'];
const NAMED = NAMES.map((a) => `[${a}]`).join();
function ghost(n, o) {
  const g = { n, key: n.dataset.key, ...o, t: 0, done() { clearTimeout(g.t); ghosts.delete(g); n.remove(); } };
  for (const m of [n, ...$$(NAMED, n)]) for (const a of NAMES) m.removeAttribute(a);
  n.setAttribute('data-ghost', ''); n.classList.add('gone'); n.inert = true;
  if (o.at) Object.assign(n.style, { position: 'absolute', left: 0, top: 0, width: o.at.w + 'px', height: o.at.h + 'px', margin: 0, maxWidth: 'none', maxHeight: 'none', minHeight: 0, gridArea: 'auto', pointerEvents: 'none' });
  ghosts.add(g); g.t = setTimeout(g.done, 1500);      // whatever happens, it goes
  return g;
}
const gone = (g, d) => { clearTimeout(g.t); g.t = setTimeout(g.done, d + 30); };
const where = (n) => ({ r: n.getBoundingClientRect(), w: n.offsetWidth, h: n.offsetHeight });

/* ---------- a redraw, before and after ---------- */
let deep = 0, on = false, shown = '', added = [], left = [], trip = null, turned = false;
let panes = new Map(), flows = [], arts = [], inner = [], sources = new Map(), held = null, card = 0;
let tabWas = -1, openWas = null, navWas = null, push = 0;
const tabAt = () => { const t = live('#app [data-tabs]')[0]; return t ? $$('[role=tab]', t).findIndex((n) => n.classList.contains('on')) : -1; };
const openSlot = () => live('#app .shelf > .open')[0];

// how the page is about to change: go | back | replace
export const route = (how, from) => { trip = { how, from, to: S.route }; };
export function begin() {
  if (deep++) return;                             // a redraw inside a redraw is one change
  // another shell is another drawing altogether: nothing carries over but its own cross-fade (app.js)
  if (S.shell !== shown || root.classList.contains('turn')) { clear(); on = false; } else on = true;
  shown = S.shell; added = []; left = []; panes = new Map(); flows = []; arts = []; inner = []; sources = new Map(); push = card = 0; navWas = null; turned = false;
  tabWas = tabAt(); openWas = openSlot()?.dataset.key;
}
function clear() { for (const g of [...ghosts]) g.done(); for (const el of [...going.keys()]) stop(el); held = null; }

// what sits at the far end of a row: it moves with the edge when a row gets wider or narrower
const ENDS = '.sh > *, .sh > * > *, [data-flow] > * > *, .gbar dl > *';
const apart = (n) => { const a = n.getBoundingClientRect(), b = n.parentElement.getBoundingClientRect(); return { x: a.left - b.left, y: a.top - b.top }; };
const list = (el) => [...el.children].filter((n) => !n.hasAttribute('data-ghost'));
const order = (el) => list(el).map((n) => n.dataset.key + (el.dataset.flow === 'shelf' && n.classList.contains('open') ? '*' : '')).join();
function snapshot(box) {
  const was = new Map(), shelf = box.dataset.flow === 'shelf' && S.shell !== 'console';
  for (const n of list(box)) { const p = shelf && n.querySelector('.pane'), at = where(n); if (p) Object.assign(at, looks(p)); if (at.r.width && at.r.bottom > -200 && at.r.top < innerHeight + 200) was.set(n, { ...at, open: n.classList.contains('open') }); }
  return { box, was };
}
export const hooks = {
  before(box, next) {
    if (!on) return;
    if (box.id === 'alerts') { if (S.launching && next.querySelector('.launch') && !live('.launch', box).length && !calm() && !lite()) sources = carried(document.getElementById('app')); return; }
    if ((box.id !== 'app' && box.id !== 'over') || lite()) return;
    const slots = new Map([...next.querySelectorAll('[data-pane]')].map((n) => [n.dataset.pane, n.dataset.key])), P = live('[data-pane]', box);
    if (P.some((p) => slots.get(p.dataset.pane) !== p.dataset.key)) for (const p of P) panes.set(p, where(p));
    if (box.id === 'over') { card = live('.form', box)[0]?.offsetHeight || 0; return; }
    for (const n of live('.playbar, .dock, .bones, .wait', box)) panes.set(n, where(n));
    const now = P.find((p) => p.dataset.pane === 'page'); turned = !!now && slots.has('page') && slots.get('page') !== now.dataset.key;
    if (calm()) return;
    if (turned) { sources = carried(now); const nav = live('.mnav', box)[0]; navWas = nav?.offsetWidth ? where(nav) : null; }
    // a side panel coming or going moves the rest over
    const side = !!live('.dock', box).length !== !!next.querySelector('.dock'), to = new Map([...next.querySelectorAll('[data-flow]')].map((n) => [n.dataset.flow, order(n)]));
    const L = live('[data-flow]', box).filter((n) => to.has(n.dataset.flow) && !(turned && now.contains(n)));   // another page: its lists are new
    if (held || side || L.some((n) => to.get(n.dataset.flow) !== order(n))) flows = L.map((n) => (held?.box === n ? held : snapshot(n)));
    if (side && now && !turned) {
      arts = live('.gart', now).map((n) => [n, looks(n)]).filter((a) => seen(a[1].r));
      inner = live(ENDS, now).filter((n) => !n.closest('.shelf') && !n.parentElement.hasAttribute('data-flow')).map((n) => [n, apart(n)]);
    }
    const view = !turned && P.find((p) => p.dataset.pane === 'view'); if (view && slots.has('view') && slots.get('view') !== view.dataset.key) sources = carried(view);
    held = null;
  },
  add(n) { if (on && n.nodeType === 1) added.push(n); },
  drop(n) {
    if (!on || n.nodeType !== 1) return false;
    const at = panes.get(n), c = n.classList[0]; let g = null;
    if (c === 'layer') g = { kind: 'layer', what: n.dataset.layer.replace(/-\d+$/, ''), shell: S.shell };
    else if (['notice', 'toast', 'launch', 'power'].includes(c)) g = { kind: c };
    else if (lite()) return false;
    else if (n.hasAttribute('data-pane')) { if (at?.r.width) g = { kind: 'pane', slot: n.dataset.pane, at, thread: c === 'thread' }; }
    else if (at) { if (at.r.width && !calm()) g = { kind: c, at }; }
    else if (n.parentElement.hasAttribute('data-flow')) { const f = flows.find((f) => f.box === n.parentElement), o = f?.was.get(n); if (o && seen(o.r)) g = { kind: 'item', at: o, f }; }
    if (!g) return false;
    g = ghost(n, g); left.push(g);
    if (g.kind === 'item') n.parentElement.append(n);   // behind the ones that stay, so they're still first, last and next to each other
    return true;
  },
};

export function end() {
  if (--deep) return;
  const t = trip; trip = null;
  if (!on) return;
  const o = openSlot();
  if (o && openWas && !turned && !calm() && o.dataset.key !== openWas && (S.shell === 'console' || !lite())) face(o);
  if (!(added.length || left.length || flows.length)) return;
  // what's leaving stays exactly where it was, whatever the page does under it
  const pins = left.filter((g) => g.at && g.n.isConnected).map((g) => [g, g.n.getBoundingClientRect()]);
  for (const [g, r] of pins) { g.n.style.left = g.at.r.left - r.left + 'px'; g.n.style.top = g.at.r.top - r.top + 'px'; }
  swapPanes(t);
  for (const [n, v] of arts) if (n.isConnected) open(n, v);
  if (flows.length) settle();
  inner = inner.filter(([n]) => n.isConnected); inner.forEach(([n]) => stop(n));
  for (const [n, dx, dy] of inner.map(([n, a]) => { const b = apart(n); return [n, a.x - b.x, a.y - b.y]; })) if (Math.abs(dx) + Math.abs(dy) > 1) play(n, { translate: `${dx}px ${dy}px` }, 't3');
  arrive(); depart();
  if (added.length) drawnAt = performance.now();
}

/* ---------- pages, tabs, chats: one leaves, one comes ----------
   Sections sit side by side (Console's LB / RB), so they pass sideways there and simply change over on Desktop and
   Mobile. A page you go into comes from the right and Back sends it there again; on a phone it's the whole screen. */
const SECT = ['home', 'library', 'store', 'social', 'profile'];
const top = (r) => (r.name === 'messages' && !r.arg ? 'social' : r.name === 'game' ? r.from : r.name);
const isTop = (r) => SECT.includes(r.name) || (r.name === 'messages' && !r.arg);
const nth = (r) => { const i = SECT.indexOf(top(r)); return i < 0 ? 9 : i; };
function way(slot, old, neu, t) {
  if (slot === 'page' && t) {
    if (isTop(t.to) && (isTop(t.from) || t.how === 'go')) return { dir: S.shell === 'console' ? Math.sign(nth(t.to) - nth(t.from)) || -1 : 0 };
    const dir = t.how === 'back' ? -1 : t.how === 'go' ? 1 : 0;
    return { dir, id: t.to.name === 'game' ? t.to.arg : t.from.name === 'game' ? t.from.arg : null, slide: S.shell === 'mobile' && dir !== 0 };
  }
  if (slot === 'tab') { const now = tabAt(); return { dir: tabWas < 0 || now < 0 ? 0 : Math.sign(now - tabWas) }; }
  if (slot === 'chat' || slot === 'dock') { const a = !!old?.thread, b = neu.matches('.thread'); return { dir: b - a }; }
  if (slot === 'step') return { dir: S.layers.find((l) => l.kind === 'form')?.dir || 0 };
  if (slot === 'shot') return { dir: S.layers.find((l) => l.kind === 'lightbox')?.dir || 0, k: 4 };
  return { dir: 0 };
}
function swapPanes(t) {
  if (lite()) return;
  const olds = left.filter((g) => g.kind === 'pane');
  for (const n of added.filter((n) => n.hasAttribute('data-pane'))) {
    const slot = n.dataset.pane, i = olds.findIndex((g) => g.slot === slot), old = i < 0 ? null : olds.splice(i, 1)[0];
    swap(slot, old, n, way(slot, old, n, t));
  }
  for (const g of olds) gone(g, leave(g.n, { opacity: 0 }));
}
function swap(slot, old, n, w) {
  const page = slot === 'page', d = page ? 't3' : 't2';
  const back = [...ghosts].find((g) => g !== old && g.kind === 'pane' && g.slot === slot && g.key === n.dataset.key);   // it was still leaving: it comes back from there
  const was = back && pose(back.n); back?.done();
  if (page && w.id && !calm() && travel(old, n, w)) return;
  if (page && w.slide && !calm()) return slide(old, n, w.dir, was);
  if (slot === 'view' && !calm() && sources.size) {
    const els = live('[data-carry^="art:"]', n).filter((el) => sources.has(el.dataset.carry) && seen(el.getBoundingClientRect())).slice(0, 30);
    for (const el of els) { const o = sources.get(el.dataset.carry); o.el.style.visibility = 'hidden'; open(el, o); }
    around(n, els).forEach((c) => play(c, { opacity: 0 }));
    if (old) gone(old, leave(old.n, { opacity: 0 }));
    return;
  }
  if (slot === 'step' && card && !calm()) { const f = n.closest('.form'), h = f.offsetHeight; if (Math.abs(h - card) > 1) play(f, { height: card + 'px', maxHeight: 'none' }, 't2', 'glide', { to: { height: h + 'px', maxHeight: 'none' } }); if (old) old.n.style.top = parseFloat(old.n.style.top) + old.at.r.top - old.n.getBoundingClientRect().top + 'px'; }   // the card is its old height again: the old step sits where it was in it
  // scrubbing through: the one before was still coming in, so this one takes its place and carries on, solid enough to read at any speed
  if (old && !was && isMoving(old.n) && pose(old.n).opacity < .6) { const at = pose(old.n); old.done(); return play(n, { ...at, opacity: Math.max(at.opacity, .6) }, d); }
  if (old) gone(old, leave(old.n, { opacity: 0, translate: x(-w.dir, .5 * (w.k || 1)) }));
  if (!page || was || calm()) return play(n, was || { opacity: 0, translate: x(w.dir, w.k) }, d);
  // a whole page is a big thing to fade, so that part is over as soon as it can't be seen any more, and only the slide runs on
  if (w.dir) n.animate([{ translate: x(w.dir, w.k) }, { translate: 'none' }], { duration: ms(d), easing: curve('glide') });
  play(n, { opacity: 0 }, 't2', 'ease');
}
// a phone's own way: the page slides over the one before it, and off again
const OVER = { backgroundColor: 'var(--bg)', zIndex: 4 }, UNDER = { zIndex: 1 };
function slide(old, n, dir, was) {
  const nav = live('.mnav')[0], below = []; push = dir; if (was?.translate === 'none') was = null;
  if (dir > 0) {
    if (old && nav && !nav.offsetWidth && navWas) {     // a chat hides the sections: they go with the page they belong to
      const c = nav.cloneNode(true); c.style.cssText = 'display: flex !important'; nav.parentElement.append(c);
      const g = ghost(c, { kind: 'nav', at: navWas }), r = c.getBoundingClientRect(); c.style.left = navWas.r.left - r.left + 'px'; c.style.top = navWas.r.top - r.top + 'px';
      gone(g, leave(c, { translate: '-25% 0', opacity: .5 }, 't3', 'glide', UNDER)); below.push(g);
    }
    if (old) { gone(old, leave(old.n, { translate: '-25% 0', opacity: .5 }, 't3', 'glide', UNDER)); below.push(old); }
    play(n, { translate: was?.translate || '100% 0' }, 't3', 'glide', { both: OVER, done: () => below.forEach((g) => g.done()) });   // what's under it goes the moment it lands
  } else {
    if (old) gone(old, leave(old.n, { translate: '100% 0' }, 't-back', 'glide', OVER));
    const from = was || { translate: '-25% 0', opacity: .5 };
    play(n, from, 't-back', 'glide', { both: UNDER });
    if (old && nav?.offsetWidth && !navWas) play(nav, from, 't-back', 'glide', { both: UNDER });
  }
}

/* ---------- the same thing on both pages ----------
   A title's art, logo and play button travel from where they were; what's around them fades. */
const ringed = () => S.mod === 'pad' || S.mod === 'key';     // the focus ring is on something: what it's going to stays where it belongs, so the ring's own path is untouched
let origin = null;                               // what a title was opened from, so Back returns to it
const keyOf = (el) => el.closest('[data-f]')?.dataset.key;
function carried(box) {
  const m = new Map(), c = recent();
  for (const el of live('[data-carry]', box)) {
    const name = el.dataset.carry, r = shape(el); if (!seen(r) || (m.has(name) && !c?.el.contains(el))) continue;
    m.set(name, { el, ...looks(el), key: keyOf(el), img: el.querySelector('img')?.getBoundingClientRect(), font: parseFloat(getComputedStyle(el).fontSize) * (r.width / (el.offsetWidth || r.width)) });
  }
  return m;
}
// what shows of an element that's part-way through opening (its clip counts, not only its box)
function shape(el) {
  const r = el.getBoundingClientRect(); if (!isMoving(el)) return r;
  const m = /^inset\((.*?)(?: round.*)?\)$/.exec(getComputedStyle(el).clipPath); if (!m) return r;
  const k = r.width / (el.offsetWidth || 1), [a, b = a, c = a, d = b] = m[1].split(' ').map(parseFloat);
  return new DOMRect(r.left + d * k, r.top + a * k, Math.max(0, r.width - (b + d) * k), Math.max(0, r.height - (a + c) * k));
}
/* A picture in a frame: what shows, how round it is, and where the whole picture is drawn (most of it is usually
   cropped away). With both ends known the crop itself moves, so a thumbnail turns into a header without a jump. */
function drawn(img, flat) {
  if (!img?.naturalWidth) return null;
  const b = (flat ? img.parentElement : img).getBoundingClientRect(); if (!flat && isMoving(img)) return b;
  const k = img.naturalWidth / img.naturalHeight, [x, y] = getComputedStyle(img).objectPosition.split(' ').map((v) => (v.endsWith('%') ? parseFloat(v) / 100 : .5)), width = Math.max(b.width, b.height * k), height = width / k;
  return { left: b.left + (b.width - width) * x, top: b.top + (b.height - height) * y, width, height };
}
const looks = (el) => ({ r: shape(el), rad: radius(el), pic: el.matches('img') ? null : drawn(el.querySelector(':scope > img')) });
const settling = (img) => img.getAnimations().some((a) => a.transitionProperty);     // a hover on its way out
// the picture inside its frame, from one crop to the other (both in the frame's own pixels)
function crop(img, a, b, d) { play(img, { translate: `${a.x}px ${a.y}px`, scale: String(a.w / b.w) }, d, 'glide', { to: { translate: `${b.x}px ${b.y}px`, scale: '1' }, both: { width: b.w + 'px', height: b.h + 'px', maxWidth: 'none', maxHeight: 'none', objectFit: 'fill', transformOrigin: '0 0' } }); }
function frame(el, from, rad) {
  const n = el.getBoundingClientRect(), s = Math.max(from.width / n.width, from.height / n.height), ix = Math.max(0, (n.width - from.width / s) / 2), iy = Math.max(0, (n.height - from.height / s) / 2);
  return { n, s, there: { translate: `${from.left + from.width / 2 - n.left - n.width / 2}px ${from.top + from.height / 2 - n.top - n.height / 2}px`, scale: String(s), clipPath: `inset(${iy}px ${ix}px ${iy}px ${ix}px round ${rad / s}px)` },
    here: { translate: '0px 0px', scale: '1', clipPath: `inset(0px 0px 0px 0px round ${radius(el)}px)` },
    of: (q) => ({ x: n.width / 2 + (q.left - from.left - from.width / 2) / s, y: n.height / 2 + (q.top - from.top - from.height / 2) / s, w: q.width / s }) };
}
function open(el, v, d = 't3', o = {}) {
  const img = el.matches('img') ? null : el.querySelector(':scope > img'), box = el.matches('.slab > .gart, .tr .thumb') ? el.parentElement : null;
  stop(el); if (img) stop(img);
  const f = frame(el, v.r, v.rad), p = img && v.pic && drawn(img, settling(img));
  if (p) o = { ...o, both: { ...o.both, backgroundColor: 'transparent' } }, crop(img, f.of(v.pic), { x: p.left - f.n.left, y: p.top - f.n.top, w: p.width, h: p.height }, d);
  if (box) { box.style.overflow = 'visible'; o = { ...o, over: () => { box.style.overflow = ''; } }; }   // the card's own edge would cut it off on the way
  if (el.matches('.gart') && !v.el?.matches('.gart')) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms(d), easing: curve('ease'), pseudoElement: '::after' });
  if (v.el) for (const c of el.children) if (c !== img) play(c, { opacity: 0 }, 't2', 'ease', { delay: ms('t1') });
  return play(el, f.there, d, 'glide', { to: f.here, ...o });
}
// words and buttons move whole, sized by their picture or their type
function bring(el, o) {
  const n = el.getBoundingClientRect(), im = el.querySelector('img')?.getBoundingClientRect(), s = o.img && im?.width ? o.img.width / im.width : el.matches('.pb') ? o.r.height / n.height : o.font / parseFloat(getComputedStyle(el).fontSize);
  return play(el, { translate: `${o.r.left - n.left}px ${o.r.top - n.top}px`, scale: String(s) }, 't3', 'glide', { both: { transformOrigin: '0 0' } });
}
// everything on a page but the things that travel, in as few pieces as possible
function around(n, els) {
  const L = [];
  (function rest(box) { for (const c of box.children) if (!els.includes(c) && c.nodeName !== 'svg') { if (els.some((e) => c.contains(e))) rest(c); else if (seen(c.getBoundingClientRect())) L.push(c); } })(n);
  return L;
}
function travel(old, n, w) {
  const keep = new Map(), art = 'art:' + w.id, wide = (r) => S.shell !== 'mobile' || r.width > 80, first = (el) => (origin?.id === w.id && keyOf(el) === origin.key ? 0 : 1);
  for (const el of live('[data-carry]', n).filter((el) => el.dataset.carry.endsWith(':' + w.id)).sort((a, b) => first(a) - first(b))) {
    const name = el.dataset.carry, o = sources.get(name); if (!o || keep.has(name) || (ringed() && el.matches('[data-f]'))) continue;
    const r = el.getBoundingClientRect(); if (seen(r) && (name !== art || (wide(r) && wide(o.r)))) keep.set(name, { el, o });
  }
  if (!keep.size || (S.shell === 'mobile' && !keep.has(art))) return false;
  if (w.dir > 0) origin = { id: w.id, key: (sources.get(art) || [...keep.values()][0].o).key };
  const rest = around(n, [...keep.values()].map((k) => k.el));
  const lift = old && w.dir < 0 && !keep.has('logo:' + w.id); if (lift) old.n.style.zIndex = 7;      // a title's header fades off its picture, which leaves from under it
  for (const [name, { el, o }] of keep) { const im = lift && name === art && o.el.matches('.gart') && o.el.querySelector('img'); (im || o.el).style.visibility = 'hidden'; if (im) o.el.style.background = 'none'; if (name === art) open(el, o, 't3', el.matches('.cv, .thumb, .pane') ? { both: { zIndex: 6 } } : {}); else bring(el, o); }
  rest.forEach((c) => play(c, { opacity: 0 }));
  if (old) gone(old, leave(old.n, { opacity: 0 }));
  return true;
}

/* ---------- lists: the new one comes in, the rest make room ---------- */
function settle() {
  const all = [], of = new Map(); rise = new Map();
  for (const f of flows) {
    if (!f.box.isConnected) continue;
    if (f.box.dataset.flow === 'shelf') { shelf(f); continue; }
    for (const el of list(f.box)) { const o = f.was.get(el); if (o) all.push({ el, o, op: isMoving(el) ? pose(el).opacity : null }); else if (!added.includes(el) && seen(el.getBoundingClientRect())) play(el, { opacity: 0 }); }
  }
  all.forEach((k) => stop(k.el));
  for (const k of all) { k.r = k.el.getBoundingClientRect(); k.dx = k.o.r.left - k.r.left; k.dy = k.o.r.top - k.r.top; of.set(k.el, k); }
  for (const k of all) {
    // a list inside a list: its own move is what's left after its parent's
    let p = k.el.parentElement?.closest('[data-flow] > *'); while (p && !of.has(p)) p = p.parentElement?.closest('[data-flow] > *');
    const q = of.get(p), dx = k.dx - (q?.dx || 0), dy = k.dy - (q?.dy || 0), a = k.o.r.width / k.r.width, b = k.o.r.height / k.r.height;
    const size = Math.abs(a - 1) > .01 && Math.abs(a - b) < .12 && !k.el.matches('.m') ? { scale: String(a) } : null, op = k.op != null ? { opacity: k.op } : null;
    if (!seen(k.r) && !seen(k.o.r)) continue;
    if (Math.abs(dx) + Math.abs(dy) > innerHeight * 1.2) play(k.el, { opacity: 0 });                          // from another screenful: it's quicker to see it fade in than fly in
    else if (Math.abs(dx) + Math.abs(dy) > 1 || size) play(k.el, { translate: `${dx}px ${dy}px`, ...size, ...op }, 't3', 'glide', size ? { both: { transformOrigin: '0 0' } } : {});
    else if (op) play(k.el, op);
  }
  for (const n of added) { const p = n.matches('.m') && n.previousElementSibling, dy = p && (of.get(p)?.dy ?? rise.get(p)); if (dy != null && dy !== false) rise.set(n, dy); }   // a new message comes up with the ones above it
}
let rise = new Map();
/* The shelf is one strip: the open cover narrows as the next one widens, edge against edge, and the spines slide along.
   Console's open title is the screen itself, so only its spines move there. */
function shelf(f) {
  const con = S.shell === 'console', L = [], mine = list(f.box);
  for (const el of mine) { const o = f.was.get(el); if (o) L.push({ el, o, pane: el.querySelector('.pane'), open: el.classList.contains('open') }); }
  for (const k of L) { stop(k.el); stop(k.pane); k.img = k.pane.querySelector('img'); if (k.img) stop(k.img); }
  for (const k of L) { k.n = k.el.getBoundingClientRect(); k.dx = k.o.r.left - k.n.left; }
  const rad = L[0] ? radius(L[0].pane) : 0;
  for (const k of L) {
    const wider = k.n.width - k.o.r.width;
    if (con) {
      if (!k.open && !k.o.open) { if (Math.abs(k.dx) > 1) play(k.el, { translate: `${k.dx}px 0` }, 'focus-travel', 'focus-slide'); }
      else if (k.open && !k.o.open) play(k.pane, { opacity: 1 }, 'focus-travel', 'focus-slide', { to: { opacity: 0 }, both: { translate: `${k.dx}px 0` } });
    }
    else if (wider > 2) open(k.pane, k.o);
    else if (wider < -2) {
      const w = k.o.r.width, side = (w - k.n.width) / 2, q = k.o.pic, p = q && drawn(k.img, true);
      if (p) crop(k.img, { x: q.left - k.o.r.left, y: q.top - k.o.r.top, w: q.width }, { x: p.left - k.n.left + side, y: p.top - k.n.top, w: p.width, h: p.height }, 't3');
      play(k.pane, { translate: `${k.dx}px 0`, clipPath: `inset(0px 0px 0px 0px round ${rad}px)` }, 't3', 'glide', { to: { translate: `${-side}px 0`, clipPath: `inset(0px ${side}px 0px ${side}px round ${rad}px)` }, both: { width: w + 'px', right: 'auto' } });
    } else if (Math.abs(k.dx) > 1) play(k.el, { translate: `${k.dx}px 0` }, 't3');
  }
  // the ones that came into the row, or went out of it, move with their end of it
  const ends = L.filter((k) => !con || (!k.open && !k.o.open)), by = (start) => (start ? ends[0] : ends[ends.length - 1])?.dx || 0;
  for (const n of added) if (n.parentElement === f.box && !n.classList.contains('open')) play(n, { opacity: 0, translate: `${by(mine.indexOf(n) < 1)}px 0` }, con ? 'focus-travel' : 't3', con ? 'focus-slide' : 'glide');
  for (const g of left) if (g.f === f) { const k = by(!L[0] || g.at.r.left < L[0].o.r.left); gone(g, leave(g.n, { opacity: 0, translate: `${-k}px 0` }, con ? 'focus-travel' : 't2', con ? 'focus-slide' : 'glide')); g.handled = true; }
}
// On Console the frame wraps the action inside the face. Keep the button
// visible on the first frame of a swap, even before the ring starts dimming.
function face(slot) {
  const content = slot.querySelector('.face');
  if (S.shell !== 'console') return play(content, { opacity: 0 }, 't2', 'ease', { delay: 60 });
  const offset = slot.dataset.from === 'left' ? -.8 : .8;
  return play(content, { opacity: .68, transform: `translateX(calc(${offset} * var(--u)))` }, 'focus-travel', 'focus-slide');
}
// a swipe moved the shelf by hand: where it was let go is where it moves on from
export const keep = (box) => { if (box && !calm() && !lite()) held = snapshot(box); };
export function letGo(box, fn) { if (calm() || lite()) return fn(); const f = snapshot(box); fn(); added = []; left = []; shelf(f); held = null; }

/* ---------- what sits over the page ----------
   Menus and dialogs open from what was pressed; sheets, panels and the keyboard come from their own edge. Each one
   goes back the way it came, faster. */
const PANEL = ':scope > :is(.menu, .dockp, .dialog, .form, .osk, .qp, .palette, .box, .cam)';
const UP = { translate: '0 100%' }, RIGHT = { opacity: 0, translate: '40% 0' }, LEFT = { opacity: 0, translate: '-40% 0' }, GROW = { opacity: 0, scale: '.96' };
const edge = (what, shell) => what === 'osk' ? UP : what === 'quick' ? LEFT : shell === 'mobile' && !['lightbox', 'cam', 'snap'].includes(what) ? UP : shell === 'console' && (what === 'menu' || what === 'dock') ? RIGHT : GROW;
const origins = new WeakMap();
function layerIn(n) {
  const l = S.layers.find((l) => l.id === n.dataset.layer); if (!l) return;
  const panel = n.querySelector(PANEL), scrim = n.querySelector(':scope > .scrim'), from = edge(l.kind, S.shell);
  const last = [...ghosts].filter((g) => g.kind === 'layer'), back = last.find((g) => g.what === l.kind && g.shell === S.shell && l.kind !== 'dialog' && l.kind !== 'lightbox');
  // the page stays dimmed between one dialog and the next
  if (scrim) { const c = getComputedStyle(scrim).backgroundColor, veil = last.map((g) => g.n.querySelector(':scope > .scrim')).reverse().find((v) => v && getComputedStyle(v).backgroundColor === c), o = veil ? getComputedStyle(veil).opacity : 0; veil?.remove(); play(scrim, { opacity: o }, 't2', 'ease'); }
  if (!panel) return;
  if (l.kind === 'lightbox') {
    const img = panel.querySelector('img'), t = !calm() && thumb(img);
    if (t) { for (const c of [panel.querySelector('figcaption'), ...n.querySelectorAll(':scope > .ib')]) play(c, { opacity: 0 }); return open(img, { r: t.getBoundingClientRect(), rad: radius(t) }); }
  }
  if (back) { const p = back.n.querySelector(PANEL), at = p && pose(p); back.done(); if (at) return play(panel, at, 't3'); }
  let both; if (from === GROW && !calm()) { const r = panel.getBoundingClientRect(), c = l.kind === 'menu' && l.at ? { x: l.at.x, y: l.pos?.up ? l.at.top ?? l.at.y : l.at.y } : recent(); both = { transformOrigin: c ? `${c.x - r.left}px ${c.y - r.top}px` : '50% 50%' }; origins.set(n, both); }
  play(panel, calm() ? { opacity: 0 } : from, l.kind === 'menu' && from === GROW ? 't2' : 't3', from === GROW ? 'spring' : 'glide', { both });
}
function layerOut(g) {
  const n = g.n, panel = n.querySelector(PANEL), scrim = n.querySelector(':scope > .scrim'), to = edge(g.what, g.shell);
  if (scrim) leave(scrim, { opacity: 0 }, 't-out', 'ease');
  for (const c of n.querySelectorAll(':scope > .ib')) leave(c, { opacity: 0 });
  if (panel) {
    const img = g.what === 'lightbox' && !calm() && panel.querySelector('img:not([data-ghost])'), t = thumb(img), c = panel.querySelector('figcaption');
    if (t) { const f = frame(img, t.getBoundingClientRect(), radius(t)); leave(img, f.there, 't2', 'glide'); leave(c, { opacity: 0 }); return gone(g, ms('t2')); }
    leave(panel, to === GROW ? { opacity: 0, scale: '.98' } : to, to === GROW ? 't1' : 't-out', 'leave', origins.get(n));
  }
  gone(g, ms('t-out'));
}
const thumb = (img) => img && live('#app .shot img').find((n) => n.getAttribute('src') === img.getAttribute('src') && seen(n.getBoundingClientRect()));

/* ---------- everything else that comes and goes ---------- */
const off = () => S.shell === 'mobile' ? { translate: '0 calc(-100% - 2em)' } : { translate: 'calc(100% + 3em) 0' };
const again = (kind) => { const g = [...ghosts].find((g) => g.kind === kind); if (!g) return null; const at = pose(g.n); g.done(); return at; };
const SOFT = '.empty, .offline, .none, .feed, .prs, .reps, .index, .grid, .table, .bones + *, .btns > .btn';
function arrive() {
  for (const n of added) {
    if (!n.isConnected || n.hasAttribute('data-pane')) continue;
    const box = n.parentElement;
    if (n.matches('.layer')) layerIn(n);
    else if (n.matches('.notice')) play(n, again('notice') || { ...off(), opacity: calm() ? 0 : 1 }, 't3', 'spring');
    else if (n.matches('.toast')) play(n, again('toast') || { opacity: 0, translate: '0 1em' }, 't3', 'spring');
    else if (n.matches('.launch')) launchIn(n);
    else if (lite()) continue;
    else if (n.matches('.n')) play(n, { opacity: 0, scale: '.5' }, 't3', 'spring');     // only in something that was already there: a new count, not a new page
    else if (n.matches('.dock')) { if (!calm()) { play(n, { translate: again('dock')?.translate || '100% 0' }, 't3'); const w = n.offsetWidth + 'px'; play(live('#app .page')[0], {}, 't3', 'glide', { both: { marginRight: '-' + w, paddingRight: w } }); } }   // the page stays under it until it's in
    else if (n.matches('.playbar')) push > 0 ? play(n, { translate: again('playbar')?.translate || '100% 0' }, 't3', 'glide', { both: { zIndex: 5 } }) : play(n, again('playbar') || { opacity: 0, translate: '0 40%' }, 't3');
    else if (box.hasAttribute('data-flow')) {
      if (box.dataset.flow === 'shelf' || !flows.some((f) => f.box === box) || !seen(n.getBoundingClientRect())) continue;
      play(n, rise.has(n) ? { opacity: 0, translate: `0 ${rise.get(n)}px` } : { opacity: 0, scale: '.97' }, 't3');
    } else if (n.matches(SOFT) && box.closest('#app, .layer')) play(n, { opacity: 0 });
  }
}
function depart() {
  for (const g of left) {
    if (g.handled || g.kind === 'pane') continue;
    if (g.kind === 'layer') layerOut(g);
    else if (g.kind === 'notice') gone(g, leave(g.n, off(), 't-out'));
    else if (g.kind === 'toast') gone(g, leave(g.n, { opacity: 0, translate: '0 .5em' }));
    else if (g.kind === 'power') gone(g, leave(g.n, { opacity: 0 }, 't2', 'ease'));
    else if (g.kind === 'launch') launchOut(g);
    else if (g.kind === 'dock') gone(g, leave(g.n, { translate: '100% 0' }, 't2', 'glide'));
    else if (g.kind === 'playbar') gone(g, push < 0 ? leave(g.n, { translate: '100% 0' }, 't-back', 'glide', { zIndex: 5 }) : leave(g.n, { opacity: 0, translate: '0 40%' }));
    else if (g.kind === 'item') gone(g, leave(g.n, { opacity: 0, scale: '.97' }));
    else gone(g, leave(g.n, { opacity: 0 }));
  }
}
// Play: the cover itself becomes the screen. Backing out puts it back.
function launchIn(n) {
  if (!S.launching) return;                      // a title closing: its screen is simply there, under the black
  const id = S.launching, art = sources.get('art:' + id), logo = sources.get('logo:' + id), bg = n.querySelector('.bgart'), word = n.querySelector('.logo');
  if (!art) play(n, { opacity: 0 }, 't2', 'ease');
  else { open(bg, art); play(n, { backgroundColor: 'transparent' }, 't2', 'ease'); play(n.querySelector('.wait'), { opacity: 0 }, 't2', 'ease', { delay: ms('t2') }); }
  if (logo) bring(word, logo); else if (art) play(word, { opacity: 0 });
}
const cover = (id) => S.phase === 'home' && !calm() && !lite() && live(`#app [data-carry="${CSS.escape('art:' + id)}"]`).find((n) => seen(n.getBoundingClientRect()));
export const lands = (id) => !!cover(id);           // is its cover on the page a closed title comes back to?
function launchOut(g) {
  const bg = g.n.querySelector('.bgart'), to = cover(bg.dataset.id);
  if (!to) return gone(g, leave(g.n, { opacity: 0 }, 't-out', 'ease'));
  // back from wherever it had got to
  const c0 = getComputedStyle(bg), from = { translate: c0.translate, scale: c0.scale, clipPath: c0.clipPath === 'none' ? 'inset(0px 0px 0px 0px round 0px)' : c0.clipPath };
  const img = bg.querySelector('img'), mid = isMoving(img) && getComputedStyle(img), at = mid && { translate: mid.translate, scale: mid.scale, width: mid.width, height: mid.height };
  stop(bg); stop(img); stop(g.n); g.n.style.background = 'none';
  const end = looks(to), f = frame(bg, end.r, end.rad), p = end.pic && drawn(img);
  if (p) {
    const b = f.of(end.pic), size = { width: p.width + 'px', height: p.height + 'px', maxWidth: 'none', objectFit: 'fill', transformOrigin: '0 0' };
    img.animate([{ translate: at?.translate || `${p.left}px ${p.top}px`, scale: at?.scale || '1', ...size }, { translate: `${b.x}px ${b.y}px`, scale: String(b.w / p.width), ...size, offset: .8 }, { translate: `${b.x}px ${b.y}px`, scale: String(b.w / p.width), ...size }], { duration: ms('t2'), easing: curve('ease'), fill: 'forwards' });
  }
  const word = g.n.querySelector('.logo'), back = word && live(`#app [data-carry="${CSS.escape('logo:' + bg.dataset.id)}"]`).find((n) => seen(n.getBoundingClientRect()));
  if (back) {
    const at = pose(word); stop(word); const a = word.getBoundingClientRect(), b = back.getBoundingClientRect(), wide = (n) => n.querySelector('img')?.getBoundingClientRect().width || parseFloat(getComputedStyle(n).fontSize), to = { translate: `${b.left - a.left}px ${b.top - a.top}px`, scale: String(wide(back) / wide(word)), transformOrigin: '0 0' };
    word.animate([{ ...at, transformOrigin: '0 0' }, { ...to, opacity: 1, offset: .8 }, { ...to, opacity: 0 }], { duration: ms('t2'), easing: curve('ease'), fill: 'forwards' });
  }
  for (const c of g.n.children) if (c !== bg && !(back && c === word)) leave(c, { opacity: 0 });
  bg.animate([from, { ...f.there, opacity: 1, offset: .8 }, { ...f.there, opacity: 0 }], { duration: ms('t2'), easing: curve('ease'), fill: 'forwards' }); gone(g, ms('t2'));
}

/* ---------- pictures ----------
   One that was already here is simply there. One that had to load comes in softly instead of popping. */
let drawnAt = 0;
export const loaded = (img) => { if (S.phase === 'home' && !calm() && !lite() && img.closest('#app') && !img.closest('[data-ghost]') && performance.now() - drawnAt > 140) play(img, { opacity: 0 }, 't2', 'ease'); };
