/* The pieces all three shells are built from. They carry no layout of their own: sizes come from the tokens each
   shell sets (src/css/), so a button is the same button at ten feet and under a thumb. */
import { S } from '../core/state.js';
import { html, raw, esc } from '../core/dom.js';
import { ico, mark, key } from '../core/glyphs.js';
import { primary, ago, span, size } from '../data/titles.js';

// Attributes for something that can be focused and pressed
export const at = (k, act, o = {}) => raw(`data-f data-key="${esc(k)}"${act ? ` data-act="${esc(act)}"` : ''}${o.menu ? ` data-menu="${esc(o.menu)}"` : ''}${o.first ? ' data-first' : ''}${o.sel ? ` data-sel="${esc(o.sel)}"` : ''}${o.adjust ? ` data-adjust="${esc(o.adjust)}"` : ''}${o.off ? ' disabled' : ''}`);
export const attr = (b, s) => b ? raw(s) : '';
// What core/motion.js needs to know (its header explains them): a page or tab that takes turns in one place, a list, the same thing on two pages
export const pane = (slot, k) => raw(`data-pane="${slot}" data-key="${esc(k)}"`);
export const flow = (name, k = 'fl:' + name) => raw(`data-flow="${esc(name)}" data-key="${esc(k)}"`);
export const carry = (what, id) => raw(`data-carry="${what}:${esc(id)}"`);
// Social and Messages are one page with tabs; a title's page is one per title
export const pageKey = (r = S.route) => r.name === 'messages' ? 'social' : r.name === 'game' ? 'game/' + r.arg : r.name;

/* ---------- titles ---------- */
export const pic = (t, lazy) => html`<img src="${t.g.image}" alt="" style="object-position:${t.g.focus || '50% 50%'}" ${lazy ? raw('loading="lazy"') : ''} decoding="async" draggable="false">`;
export const logo = (t) => t.g.logo ? html`<span class="logo" ${carry('logo', t.id)}>${t.g.logoThe && html`<i>${t.g.logoThe}</i>`}<img src="${t.g.logo}" alt="${t.name}" draggable="false"></span>` : html`<span class="logo word" ${carry('logo', t.id)}>${t.name}</span>`;
// The play button: one solid button. A download fills a bar along its foot.
export const play = (t, o = {}) => {
  const p = primary(t), pct = p.pct;
  const inner = html`<span class="pb-disc">${ico(p.icon)}<b>${p.label}</b>${pct != null && html`<i class="pb-bar" style="scale:${pct / 100} 1"></i>`}</span>`;
  const c = `pb ${pct != null ? 'busy' : ''} ${o.c || ''}`;
  return o.still ? html`<span class="${c}" ${carry('play', t.id)}>${inner}</span>` : html`<button class="${c}" ${carry('play', t.id)} ${at(o.k || 'play:' + t.id, p.act, { menu: 'title:' + t.id, first: o.first })}>${inner}</button>`;
};
export const facts = (t) => [t.last ? `Played ${/ago|now|yesterday/i.test(ago(t.last)) ? ago(t.last).toLowerCase() : 'on ' + ago(t.last)}` : t.ready ? 'Not played yet' : '', t.seconds >= 60 ? `${span(t.seconds)} total` : ''].filter(Boolean);
export const stage = (t) => t.stage && html`<span class="tag">${t.stage}</span>`;
export const lineFor = (t) => t.job || t.update ? t.status : t.ready ? facts(t)[0] : [t.g.genre, t.size ? size(t.size) : ''].filter(Boolean).join(', ');

/* The shelf: the open title is wide, the rest rest beside it as spines. Same markup in every shell. */
export function shelf(L, { act, room = 9, tail } = {}) {
  const i = Math.max(0, L.findIndex((t) => t.id === S.sel)), from = Math.max(0, i - 1), end = S.sel === 'store' && tail;
  const slot = (t, open) => html`<button class="slot ${open ? 'open' : t.ready ? '' : 'away'}" ${at('t:' + t.id, open ? primary(t).act : S.shell === 'console' ? primary(t).act : 'sel:' + t.id, { menu: 'title:' + t.id, sel: t.id, first: open })} aria-label="${open ? `${t.name}. ${primary(t).label}` : t.name}">
    <span class="pane" ${S.shell === 'console' ? '' : carry('art', t.id)}>${pic(t)}</span><span class="spine"><b>${t.name}</b>${t.job ? html`<i class="fill" style="scale:1 ${t.pct / 100}"></i>` : t.update ? html`<i class="dot"></i>` : ''}</span>
    <span class="face">${stage(t)}${logo(t)}<span class="facts">${(t.ready || t.job ? facts(t) : [t.g.genre, t.size ? size(t.size) : 'Free']).filter(Boolean).map((x) => html`<span>${x}</span>`)}</span>${act && act(t)}</span></button>`;
  const k = end ? L.length : i;
  return html`${L.slice(end ? Math.max(0, L.length - 1) : from, k + room).map((t) => slot(t, !end && t.id === L[i].id))}
    ${tail && k + room >= L.length ? html`<button class="slot tail ${end ? 'open' : ''}" ${at('t:store', end || S.shell === 'console' ? 'go:store' : 'go:store', { sel: 'store' })} aria-label="Browse the Store"><span class="pane"></span><span class="spine">${ico('store')}<b>Store</b></span>
      <span class="face"><span class="logo word">Find something new</span><span class="facts"><span>Everything on Ludo, ready to download</span></span>${act && html`<span class="pb"><span class="pb-disc">${ico('store')}<b>Open Store</b></span></span>`}</span></button>` : ''}`;
}

/* ---------- people ---------- */
export const face = (u, o = {}) => html`<span class="av ${o.c || ''} ${u.online ? 'on' : ''}" style="--a:${hue(u.username || '')}"><b>${(u.display_name || u.username || '?').slice(0, 1).toUpperCase()}</b></span>`;
const hue = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };

/* ---------- small things ---------- */
export const count = (n) => n > 0 && html`<span class="n" aria-label="${n} new">${n > 99 ? '99+' : n}</span>`;
export const hint = (id, text) => html`<span class="hint">${key(id)}${text}</span>`;
export const ib = (icon, label, k, act, o = {}) => html`<button class="ib ${o.c || ''}" ${at(k, act, o)} aria-label="${label}" title="${S.shell === 'desktop' ? label : ''}">${ico(icon)}${o.n ? count(o.n) : ''}</button>`;
export const empty = ({ icon, title, text, act, label, k = 'empty', act2, label2 }) => html`<div class="empty">${icon === 'mark' ? mark() : ico(icon || 'mark')}<h2>${title}</h2>${text && html`<p>${text}</p>`}
  ${act && html`<div class="btns" data-g="empty" data-dir="x"><button class="btn main" ${at(k, act, { first: true })}>${label}</button>${act2 && html`<button class="btn" ${at(k + '2', act2)}>${label2}</button>`}</div>`}</div>`;
export const wait = (label = 'Loading') => html`<div class="wait" data-key="wait" role="status" aria-label="${label}"><span></span><span></span></div>`;
export const bones = (n, c = '') => html`<div class="bones ${c}" data-key="bones" aria-hidden="true">${Array.from({ length: n }, () => raw('<i><s></s><b></b></i>'))}</div>`;
export const tabs = (L, cur, act, g = 'tabs') => html`<div class="tabs" role="tablist" data-g="${g}" data-dir="x" data-tabs data-scroll="x">${L.map(([id, label, n]) => html`<button role="tab" aria-selected="${id === cur}" class="${id === cur ? 'on' : ''}" ${at(`${g}:${id}`, `${act}:${id}`, { first: id === cur })}>${label}${count(n)}</button>`)}</div>`;
export const offlineBar = () => !navigator.onLine && html`<p class="offline">${ico('offline')}<span>You’re offline. Installed titles still play.</span></p>`;
export const clock = () => html`<time>${S.clock}</time>`;
