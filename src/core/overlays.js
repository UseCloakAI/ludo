/* What sits over the page: dialogs, options menus, the screenshot viewer, the notice in the corner and the line
   at the bottom. Their state lives in S (layers, note, toast), so they survive a change of shell. */
import { S, openLayer, closeLayer, topLayer, redraw, redrawNow } from './state.js';
import { html, raw } from './dom.js';
import { on, onMenu, menus, split } from './actions.js';
import { ico, key } from './glyphs.js';
import { sfx } from '../sfx.js';
import { haptics } from '../haptics.js';
import { log } from '../data/activity.js';

/* ---------- dialogs ----------
   { title, text, list, buttons: [{ label, run, danger }], anchor }. With an anchor it's an options menu. */
export function dialog(o) {
  if (o.anchor) return menu({ ...o, items: o.buttons.filter((b) => b.label !== 'Close' && b.label !== 'Cancel') });
  return openLayer({ kind: 'dialog', buttons: [{ label: 'OK' }], ...o });
}
export const closeDialogs = () => { for (const l of [...S.layers]) if (l.kind === 'dialog' || l.kind === 'menu') closeLayer(l); };
function pick(l, i) {
  const b = (l.buttons || l.items)[+i]; if (!b || b.off) return;
  sfx.select(); closeLayer(l); b.run && b.run();
}
const layerOf = (el) => S.layers.find((l) => l.id === el.closest('[data-layer]')?.dataset.layer) || topLayer();
on({
  pick: (i, el) => pick(layerOf(el), i),
  shut: (_, el) => { const l = layerOf(el); away(l); closeLayer(l); },
});
// panels, menus and pictures slide away; a question is only answered
const away = (l) => /^(dock|menu|lightbox|palette|cam|snap)$/.test(l?.kind) ? sfx.close('back') : sfx.back();
export function backLayer() {
  const l = topLayer(); if (!l) return false;
  if (l.back) { l.back(); return true; }
  away(l);
  if (l.kind === 'dialog') { const c = l.buttons.find((b) => /^(cancel|not now|later)$/i.test(b.label) && b.run); closeLayer(l); c && c.run(); return true; }
  closeLayer(l); return true;
}

/* ---------- options menus ----------
   Desktop: at the pointer or under the button. Console: a panel from the right. Mobile: a sheet. (styles) */
export function menu({ title, text, items, at, anchor }) {
  items = items.filter(Boolean); if (!items.length) return;
  const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : null;
  return openLayer({ kind: 'menu', title, text, items, at: at || (r && { x: r.left, y: r.bottom + 6, top: r.top - 6 }) || null, pos: null });
}
// open the menu an element names (data-menu), at a point or under it
export function menuFor(el, at) {
  const t = el && el.closest('[data-menu]'); if (!t) return false;
  const [n, arg] = split(t.dataset.menu), m = menus[n] && menus[n](arg, t); if (!m) return false;
  menu({ ...m, at, anchor: t }); return true;
}
on({ menu: (s, el) => { const [n, a] = split(s), m = menus[n] && menus[n](a, el); if (m) { sfx.open('select'); menu({ ...m, anchor: el }); } } });
// after drawing: a pointer menu is measured, then kept inside the window
export function place() {
  if (S.shell !== 'desktop') return;
  for (const l of S.layers) {
    if (l.kind !== 'menu' || l.pos) continue;
    const n = document.querySelector(`[data-layer="${l.id}"] .menu`); if (!n) continue;
    const w = n.offsetWidth, h = n.offsetHeight, a = l.at || { x: (innerWidth - w) / 2, y: (innerHeight - h) / 2 };
    const below = a.y + h < innerHeight - 10;
    l.pos = { x: Math.max(10, Math.min(a.x, innerWidth - w - 10)), y: below ? a.y : Math.max(10, (a.top ?? a.y) - h), up: !below };
    redrawNow();
  }
}

/* ---------- screenshots ---------- */
export function lightbox(items, i = 0, title = '') {
  const L = (items || []).filter((c) => c && c.img); if (!L.length) return;
  openLayer({ kind: 'lightbox', items: L, i: Math.max(0, Math.min(+i, L.length - 1)), title });
}
export function stepBox(d) {
  const l = topLayer(); if (!l || l.kind !== 'lightbox') return;
  const j = l.i + d; if (j < 0 || j >= l.items.length) return sfx.bump(d);
  l.i = j; l.dir = d; sfx.page(d); redrawNow();
}
on({ boxstep: (d) => stepBox(+d) });

/* ---------- views ---------- */
// The first button leads, but focus starts on the one that can't hurt.
const safe = (L) => Math.max(0, L[0]?.danger ? L.findIndex((b) => !b.danger) : 0);
const btn = (b, i, first, at) => html`<button class="btn ${first ? 'main' : ''} ${b.danger ? 'danger' : ''}" data-f data-key="b${i}" data-act="pick:${i}" ${at ? raw('data-first') : ''}>${b.label}</button>`;
export const layerViews = {
  dialog: (l) => html`<div class="scrim" data-act="shut:"></div>
    <div class="dialog" role="alertdialog" aria-modal="true" aria-label="${l.title}"><h2>${l.title}</h2>${l.text && html`<p>${l.text}</p>`}
      ${l.list && l.list.length ? html`<ul class="notes" data-scroll="y" tabindex="-1">${l.list.map((x) => html`<li>${x}</li>`)}</ul>` : ''}${l.body || ''}
      <div class="btns" data-g="btns" data-dir="grid">${l.buttons.map((b, i) => btn(b, i, !i, i === safe(l.buttons)))}</div></div>`,
  menu: (l) => html`<div class="scrim thin" data-act="shut:"></div>
    <div class="menu ${l.pos?.up ? 'up' : ''}" role="menu" aria-label="${l.title || 'Options'}" style="${l.pos && S.shell === 'desktop' ? `left:${l.pos.x}px;top:${l.pos.y}px` : ''}">
      <span class="grab"></span>${(l.title || l.text) && html`<header>${l.title && html`<b>${l.title}</b>`}${l.text && html`<small>${l.text}</small>`}</header>`}
      <div class="items" data-g="menu" data-dir="y" data-scroll="y">${l.items.map((b, i) => b.line ? html`<hr>` : html`<button role="menuitem${b.on != null ? 'radio' : ''}" ${b.on != null ? raw(`aria-checked="${!!b.on}"`) : ''} class="mi ${b.danger ? 'danger' : ''}" data-f data-key="m${i}" data-act="pick:${i}" ${b.on ? raw('data-first') : ''} ${b.off ? raw('disabled') : ''}>${b.icon ? ico(b.icon) : b.on != null ? ico(b.on ? 'check' : '') : ''}<span>${b.label}</span>${b.hint && html`<em>${b.hint}</em>`}</button>`)}</div></div>`,
  lightbox: (l) => {
    const c = l.items[l.i], many = l.items.length > 1;
    return html`<div class="scrim deep" data-act="shut:"></div>
      <figure class="box" data-swipe="box"><img src="${c.img}" alt="${c.cap || ''}" data-pane="shot" data-key="i${l.i}">
        <figcaption><b>${c.cap}</b><span>${l.title}</span>${many && html`<em>${l.i + 1} of ${l.items.length}</em>`}</figcaption></figure>
      ${many && html`<button class="ib boxn pv" data-f data-key="prev" data-act="boxstep:-1" aria-label="Previous" ${l.i ? '' : raw('disabled')}>${ico('back')}</button><button class="ib boxn nx" data-f data-key="next" data-act="boxstep:1" aria-label="Next" ${l.i < l.items.length - 1 ? '' : raw('disabled')}>${ico('next')}</button>`}
      <button class="ib boxx" data-act="shut:" data-f data-key="x" data-first aria-label="Close">${ico('close')}</button>`;
  },
};
export const layersView = () => html`${S.layers.filter((l) => l.kind !== 'quick' && (l.kind !== 'form' || l.step)).map((l) => html`<div class="layer ${l.kind}-l" data-key="${l.id}" data-layer="${l.id}">${layerViews[l.kind](l)}</div>`)}`;

/* ---------- the line at the bottom ---------- */
let toastT = 0;
export function toast(text) {
  S.toast = { text, id: performance.now() }; redraw();
  clearTimeout(toastT); toastT = setTimeout(() => { S.toast = null; redraw(); }, 2600);
}

/* ---------- notices ----------
   They queue: 8 s each, 12 s with something to open, critical ones first, for 20 s, and over a running game too.
   N, the top face button or a click opens one. Every notice is also kept in Notifications (data/activity.js);
   `act` is how it's opened again from there. */
let noteT = 0;
const q = [];
export function notify(o) {
  if (!o.quiet) log(o);
  if (o.sev === 'critical') { const i = q.findIndex((x) => x.sev !== 'critical'); q.splice(i < 0 ? q.length : i, 0, o); } else q.push(o);
  if (!S.note) next();
}
function next() {
  const o = S.note = q.shift() || null; redraw(); if (!o) return;
  o.id = 'n' + performance.now(); o.ms = o.ms || (o.open ? 12000 : 8000);
  o.sev ? sfx.announce(o.sev) : sfx.notify();
  haptics.notice(o.sev || (o.icon === 'update' ? 'update' : 'general'));
  clearTimeout(noteT); noteT = setTimeout(dismissNote, o.ms);
}
// a sign-out or account switch takes the last player's messages and friend requests off screen and out of the queue
export function dropPersonal() { for (let i = q.length - 1; i >= 0; i--) if (q[i].personal) q.splice(i, 1); if (S.note?.personal) dismissNote(); }
export function dismissNote(all) { clearTimeout(noteT); if (all) q.length = 0; S.note = null; redraw(); if (q.length) setTimeout(() => !S.note && next(), 450); }
export function openNote() { const o = S.note; if (!o) return false; if (!o.open) { dismissNote(); return true; } if (S.phase !== 'home') return false; dismissNote(); sfx.select(); o.open(); return true; }
on({ note: () => openNote(), notex: () => { sfx.close('back', 1); dismissNote(); } });
const NICO = { update: 'update', social: 'chat', input: 'pad', info: 'info', general: 'horn', status: 'pulse', critical: 'warn', friend: 'adduser', game: 'play' };
export const noteIcon = (n) => NICO[n] || 'bell';
export const alertsView = () => html`
  ${S.note && html`<div class="notice sev-${S.note.sev || 'none'}" data-key="${S.note.id}" role="status"><button class="nbody" data-act="note:">${ico(noteIcon(S.note.icon))}<span><b>${S.note.title}</b><small>${S.note.text}</small>
    ${S.note.open && S.phase === 'home' ? html`<em>${S.mod === 'pad' || S.mod === 'key' ? key('alt') : ''}${cap(S.note.action || 'to open')}</em>` : ''}</span></button>
    <button class="ib" data-act="notex:" aria-label="Dismiss">${ico('close')}</button><i class="fuse" style="animation-duration:${S.note.ms}ms"></i></div>`}
  ${S.toast && html`<div class="toast" data-key="toast" role="status">${S.toast.text}</div>`}`;
// "to restart now" reads "Restart now" next to a pointer, "(Y) to restart now" next to a button
const cap = (s) => S.mod === 'pad' || S.mod === 'key' ? s : (s = s.replace(/^to /, ''), s[0].toUpperCase() + s.slice(1));
