/* The on-screen keyboard: typing with a controller. It docks along the bottom and shows what you're writing on its
   own line, so nothing it covers matters. X deletes, Y is space, LT is shift, LB / RB move the caret, Start is
   done. A real keyboard still types into the same field. */
import { S, openLayer, closeLayer, layer, redrawNow } from '../core/state.js';
import { html, raw } from '../core/dom.js';
import { ico, key } from '../core/glyphs.js';
import { on, fields, split } from '../core/actions.js';
import { at, hint } from './parts.js';
import * as focus from '../core/focus.js';
import { sfx } from '../sfx.js';

const ABC = ['1234567890', 'qwertyuiop', 'asdfghjkl’', 'zxcvbnm,.?'], SYM = ['!@#$%^&*()', '-_=+/\\|~`"', '[]{}<>:;‘’', '…,.?!’€£¥•'];
const PLAIN = ['1234567890', 'qwertyuiop', 'asdfghjkl@', 'zxcvbnm._-'];       // usernames, emails, passwords: no curly quotes
const PSYM = ['!@#$%^&*()', "-_=+/\\|~`'", '[]{}<>:;",', '.?1234567'];
const val = (l) => S.text[l.field] || '';
function put(l, v) { S.text[l.field] = v; const [n, a] = split(l.field); fields[n]?.input?.(a, v, null); redrawNow(); }
function type(l, c) {
  const v = val(l); if (v.length >= l.max) return sfx.bump(1);
  sfx.key(c === ' ' ? 'space' : ''); l.at = Math.min(l.at, v.length);
  const s = l.shift ? c.toUpperCase() : c; if (l.shift === 1) l.shift = 0;
  const nv = v.slice(0, l.at) + s + v.slice(l.at); l.at += s.length; put(l, nv);
}
function del(l) { const v = val(l); if (!l.at) return sfx.bump(-1); sfx.key('delete'); const nv = v.slice(0, l.at - 1) + v.slice(l.at); l.at--; put(l, nv); }
const shift = (l) => { sfx.key(); l.shift = ((l.shift || 0) + 1) % 3; redrawNow(); };
function done(l) { closeLayer(l); const [n, a] = split(l.field); fields[n]?.enter?.(a, S.text[l.field] || '', null); }
export const oskOpen = () => layer('osk');
on({
  osk: (f, el) => {
    if (layer('osk')) return;
    sfx.open();
    const l = openLayer({ kind: 'osk', field: f, label: el.getAttribute('aria-label') || '', type: el.type, max: +el.maxLength > 0 ? +el.maxLength : 200, at: (S.text[f] || '').length, plain: el.type !== 'text' || el.getAttribute('autocapitalize') === 'off', go: el.getAttribute('enterkeyhint') === 'send' ? 'Send' : 'Done',
      shift: 0, page: 0, back: () => { sfx.close('back', 0); closeLayer(l); },
      key: (name, ev) => {
        const d = { options: () => del(l), alt: () => type(l, ' '), pageup: () => shift(l), pagedown: () => { l.page ^= 1; sfx.key(); redrawNow(); }, prev: () => { l.at = Math.max(0, l.at - 1); sfx.key(); redrawNow(); }, next: () => { l.at = Math.min(val(l).length, l.at + 1); sfx.key(); redrawNow(); }, menu: () => done(l), enter: () => done(l) }[name];
        if (!d) return false; d(); return true;
      } });
    focus.set('k:q', { quiet: true });
  },
  k: (c) => type(layer('osk'), c), kdel: () => del(layer('osk')), kshift: () => shift(layer('osk')), kpage: () => { const l = layer('osk'); l.page ^= 1; sfx.key(); redrawNow(); }, kdone: () => { sfx.select(); done(layer('osk')); },
});
// a real keyboard typing while this is up (app.js hands the character over)
export function oskType(e) { const l = layer('osk'); if (!l) return false; if (e.key === 'Backspace') del(l); else if (e.key.length === 1) { l.shift = 0; type(l, e.key); } else return false; return true; }
export function oskView(l) {
  const v = val(l), pw = l.type === 'password', show = (s) => pw ? '•'.repeat(s.length) : s, R = l.plain ? (l.page ? PSYM : PLAIN) : l.page ? SYM : ABC;
  const K = (act, label, c, k) => html`<button class="k ${c}" ${at(k, act)}>${label}</button>`;
  return html`<section class="osk" role="dialog" aria-label="Keyboard"><div class="line"><small>${l.label}</small><p>${show(v.slice(0, l.at))}<i class="caret"></i>${show(v.slice(l.at))}</p>${l.max - v.length < 40 ? html`<em>${l.max - v.length}</em>` : ''}</div>
    <div class="ks" data-g="osk" data-dir="grid">${R.map((r) => [...r].map((c, i) => html`<button class="k" ${at('k:' + (l.page ? '~' + r + i : c), 'k:' + c)} aria-label="${c}">${l.shift ? c.toUpperCase() : c}</button>`))}
      ${K('kshift:', l.shift === 2 ? 'CAPS' : 'Shift', 'w2 mod ' + (l.shift ? 'on' : ''), 'k:shift')}${K('kpage:', l.page ? 'abc' : '#+=', 'mod', 'k:page')}${K('k: ', 'Space', 'w4', 'k:space')}${K('kdel:', 'Delete', 'mod', 'k:del')}${K('kdone:', l.go, 'w2 go', 'k:done')}</div>
    <footer>${S.mod === 'pad' ? html`${hint('options', 'Delete')}${hint('alt', 'Space')}${hint('pageup', 'Shift')}${hint('menu', l.go)}${hint('back', 'Close')}` : html`<span class="hint">Your keyboard types here too</span>`}</footer></section>`;
}
