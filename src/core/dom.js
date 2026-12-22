/* Rendering without a framework: views return html`...` (values are escaped unless they're html themselves), and
   morph() patches the live page to match, keeping nodes with the same data-key. So a view can be redrawn on any
   change (a download tick, a message) without losing focus, scroll, a playing video or a half-typed field.
   Attributes the interface sets on live nodes (data-on: focus) are left alone. */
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

const LIVE = new Set(['data-on', 'data-from', 'data-word', 'data-bad']);
const tpl = document.createElement('template');
const drawn = new WeakMap();
// Patch `root`'s children to `content`. Returns true if anything could have changed.
export function morph(root, content) {
  const s = str(content);
  if (drawn.get(root) === s) return false;
  drawn.set(root, s);
  tpl.innerHTML = s;
  kids(root, tpl.content);
  return true;
}
export const forget = (root) => drawn.delete(root);
const keyOf = (n) => n.nodeType === 1 ? n.getAttribute('data-key') : null;
function kids(a, b) {
  const keyed = new Map();
  for (const c of a.children) { const k = keyOf(c); if (k) keyed.set(k, c); }
  let cur = a.firstChild, n = b.firstChild;
  while (n) {
    const next = n.nextSibling, k = keyOf(n);
    let m = null;
    if (k) { m = keyed.get(k); if (m && m.nodeName !== n.nodeName) m = null; }
    else for (m = cur; m && (m.nodeType !== n.nodeType || m.nodeName !== n.nodeName || keyOf(m)); m = m.nextSibling);
    if (!m) a.insertBefore(n, cur);
    else { if (m === cur) cur = cur.nextSibling; else a.insertBefore(m, cur); patch(m, n); }
    n = next;
  }
  while (cur) { const x = cur.nextSibling; cur.remove(); cur = x; }
}
function patch(a, b) {
  if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
  for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name) && !LIVE.has(name)) a.removeAttribute(name);
  if (a.nodeName === 'INPUT' || a.nodeName === 'TEXTAREA') {
    const v = a.nodeName === 'INPUT' ? b.getAttribute('value') || '' : b.textContent;
    if (a.value !== v) a.value = v;
    if (a.nodeName === 'TEXTAREA') return;
  }
  if (a.hasAttribute('data-own')) return;       // its owner draws the inside
  kids(a, b);
}
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
