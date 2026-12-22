/* Settings: categories beside their options on Desktop and Console, one page each on Mobile. data/options.js has them. */
import { S } from '../core/state.js';
import { html, raw } from '../core/dom.js';
import { ico } from '../core/glyphs.js';
import { at, flow } from './parts.js';
import { CATS } from '../data/options.js';
import { prefs } from '../core/prefs.js';

const slider = (r) => html`<span class="track ${r.off ? 'off' : ''}">${Array.from({ length: 10 }, (_, i) => raw(`<s class="${i < r.step ? 'on' : ''}"></s>`))}</span><em>${r.off ? 'Off' : r.step}</em>`;
export function optRow(cat, r, first) {
  const id = `${cat}/${r.id}`, k = 'o:' + id;
  const act = r.sw != null ? 'flip:' + id : r.opts ? 'menu:opts:' + id : r.step != null ? 'voltap:' : r.act;
  const right = r.sw != null ? html`<i class="sw ${r.sw ? 'on' : ''}"></i>` : r.step != null ? slider(r) : r.opts ? html`<em class="pickv">${r.opts.find((o) => o[0] === r.cur)?.[1]}${ico('drop')}</em>` : html`${r.value ? html`<em class="${r.hot ? 'hot' : ''}">${r.value}</em>` : ''}${r.act && /^(go|form|pair|keys)/.test(r.act) ? ico('next') : ''}`;
  const body = html`<span class="tx"><b>${r.label}</b>${r.sub ? html`<small>${r.sub}</small>` : ''}${r.bar != null ? html`<i class="use"><s style="width:${Math.max(1, r.bar * 100)}%"></s></i>` : ''}</span>${right}`;
  const c = `st ${r.danger ? 'danger' : ''} ${r.step != null ? 'slide' : ''}`;
  // information rows hold focus too, so a controller can read down the page
  return html`<button class="${c} ${act ? '' : 'info'}" ${at(k, act, { first, adjust: r.step != null ? 'volume:' : '' })} ${r.sw != null ? raw(`role="switch" aria-checked="${r.sw}"`) : ''}>${body}</button>`;
}
export function settingsPage(shell) {
  const C = CATS(), cur = C.find((c) => c.id === S.route.arg) || (shell === 'mobile' ? null : C[1]);
  const rows = cur && html`<div class="sts" ${flow('opts', 'opts:' + cur.id)} data-g="opts" data-dir="y">${cur.rows.map((r) => optRow(cur.id, r))}</div>`;
  const list = html`<nav class="cats" data-g="cats" data-dir="y" aria-label="Settings">${C.map((c) => html`<button class="cat ${c === cur ? 'on' : ''}" ${at('cat:' + c.id, 'cat:' + c.id, { first: c === cur })} data-peek="cat:${c.id}">${ico(c.icon)}<span>${c.name}</span>${shell === 'mobile' ? ico('next') : ''}</button>`)}</nav>`;
  return { cur, rows, list };
}
