/* What's on screen, in one place. Every shell draws from S, so switching shells (or redrawing after a download
   tick) can't lose the page, the open title, a half-typed message or an open dialog.
   Views never change S while drawing; actions do, then call redraw(). */
export const S = {
  phase: 'power',                 // power | setup | account | boot | home | game
  launching: null,                // id of the title being launched
  landing: null,                  // id of the title just closed, while its picture goes back to its cover
  shell: 'desktop',               // console | desktop | mobile (decided in core/input.js)
  compact: false,                 // Console on a phone-sized screen
  mod: 'mouse',                   // pad | key | mouse | touch: what's being used right now
  pad: null,                      // the connected controller's kind: dualsense | dualshock | xbox | generic
  route: { name: 'home', arg: '' },
  stack: [],                      // routes behind this one
  sel: null,                      // the title open on Home (shared by every shell)
  text: {},                       // every text field by name, drafts included
  layers: [],                     // what's over the page: dialog, menu, lightbox, search, keyboard, side panel
  dock: null,                     // Desktop's right column: null | 'people' | 'notes' | 'chat'
  want: null,                     // a field to put the cursor in once it's drawn (Desktop)
  chat: null,                     // username of the conversation in the dock
  toast: null, note: null,
};

let draw = () => {}, queued = 0;
export const onDraw = (f) => { draw = f; };
export function redraw() { if (!queued) queued = requestAnimationFrame(() => { queued = 0; draw(); }); }
export function redrawNow() { cancelAnimationFrame(queued); queued = 0; draw(); }

/* ---------- pages ---------- */
export const SECTIONS = ['home', 'library', 'store', 'social'];
export const routeKey = (r = S.route) => r.name + (r.arg ? '/' + r.arg : '');
// which top-level section a page belongs to (lit in the navigation)
export const sectionOf = (r = S.route) => ({ game: r.from || 'library', messages: 'social', settings: 'settings', profile: 'profile', search: 'search' }[r.name] || r.name);
const subs = new Set();
export const onRoute = (f) => subs.add(f);
const told = (how, from) => subs.forEach((f) => f(how, from));

export function go(name, arg = '', o = {}) {
  const from = S.route;
  if (from.name === name && from.arg === arg) return;
  const next = { name, arg, from: name === 'game' ? (o.from || sectionOf(from)) : undefined };
  if (o.replace) { S.route = next; told('replace', from); return redrawNow(); }
  // sections are siblings: moving between them doesn't pile up behind Back, it leaves Home there
  if (o.root ?? (SECTIONS.includes(name) || name === 'profile')) S.stack = name === 'home' ? [] : [{ name: 'home', arg: '' }];
  else S.stack = [...S.stack.filter((r) => routeKey(r) !== routeKey(next)), from];
  S.route = next;
  told('go', from); redrawNow();
}
export function goBack() {
  if (!S.stack.length) return false;
  const from = S.route;
  S.route = S.stack.pop();
  told('back', from); redrawNow();
  return true;
}

/* ---------- layers ---------- */
let n = 0;
export const topLayer = () => S.layers[S.layers.length - 1] || null;
export function openLayer(l) {
  l.id = l.kind + '-' + (++n);
  S.layers.push(l); redrawNow();
  return l;
}
export function closeLayer(l = topLayer()) {
  const i = S.layers.indexOf(l); if (i < 0) return;
  S.layers.splice(i, 1);
  l.closed && l.closed();
  redrawNow();
}
export const layer = (kind) => S.layers.find((l) => l.kind === kind) || null;
