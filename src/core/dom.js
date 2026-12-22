/* Rendering without a framework: views return html`...` (values are escaped unless they're html themselves), and
   morph() patches the live page to match, keeping nodes with the same data-key. So a view can be redrawn on any
   change (a download tick, a message) without losing focus, scroll, a playing video or a half-typed field.
   Attributes the interface sets on live nodes (data-on: focus) are left alone, and so is the style of something
   being dragged (data-drag).
   morph() also says what it did: `m` (core/motion.js) hears which nodes really came and went, so only those move.
   Something on its way out stays in the page as a ghost (data-ghost) until it's gone; morph steps around those. */
export const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(String(s));
const str = (v) => v == null || v === false || v === true ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(str).join('') : esc(v);
export function html(parts, ...vals) {
  let out = parts[0];
  for (let i = 0; i < vals.length; i++) out += str(vals[i]) + parts[i + 1];
  return new Raw(out);
}
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const LIVE = new Set(['data-on', 'data-lit', 'data-from', 'data-word', 'data-bad', 'data-drag']);
const ghost = (n) => n.nodeType === 1 && n.hasAttribute('data-ghost');
const skip = (n) => { while (n && ghost(n)) n = n.nextSibling; return n; };
let watch = null;
const tpl = document.createElement('template');
const drawn = new WeakMap();
// Patch `root`'s children to `content`. Returns true if anything could have changed.
export function morph(root, content, m = null) {
  const s = str(content);
  if (drawn.get(root) === s) return false;
  drawn.set(root, s);
  tpl.innerHTML = s;
  watch = m; m?.before(root, tpl.content);
  kids(root, tpl.content);
  watch = null;
  return true;
}
export const forget = (root) => drawn.delete(root);
const keyOf = (n) => n.nodeType === 1 ? n.getAttribute('data-key') : null;
function kids(a, b) {
  const keyed = new Map();
  for (const c of a.children) { const k = keyOf(c); if (k && !ghost(c)) keyed.set(k, c); }
  let cur = skip(a.firstChild), n = b.firstChild;
  while (n) {
    const next = n.nextSibling, k = keyOf(n);
    let m = null;
    if (k) { m = keyed.get(k); if (m && m.nodeName !== n.nodeName) m = null; }
    else for (m = cur; m && (m.nodeType !== n.nodeType || m.nodeName !== n.nodeName || keyOf(m) || ghost(m)); m = m.nextSibling);
    if (!m) { let at = cur; for (let p; (p = at ? at.previousSibling : a.lastChild) && ghost(p); at = p); a.insertBefore(n, at); watch?.add(n); }   // ahead of what's leaving, so the live one is found first
    else { if (m === cur) cur = skip(cur.nextSibling); else a.insertBefore(m, cur); patch(m, n); }
    n = next;
  }
  while (cur) { const x = skip(cur.nextSibling); if (!watch?.drop(cur)) cur.remove(); cur = x; }
}
function patch(a, b) {
  if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
  const held = a.hasAttribute('data-drag');
  for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value && !(held && name === 'style')) a.setAttribute(name, value);
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name) && !LIVE.has(name) && !(held && name === 'style')) a.removeAttribute(name);
  if (a.nodeName === 'INPUT' || a.nodeName === 'TEXTAREA') {
    const v = a.nodeName === 'INPUT' ? b.getAttribute('value') || '' : b.textContent;
    if (a.value !== v) a.value = v;
    if (a.nodeName === 'TEXTAREA') return;
  }
  if (a.hasAttribute('data-own')) return;       // its owner draws the inside
  kids(a, b);
}
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
