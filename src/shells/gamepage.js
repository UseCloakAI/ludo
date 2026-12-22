/* What a title's page says under its art: screenshots, what it is, the facts, and what changed lately. */
import { html } from '../core/dom.js';
import { ico } from '../core/glyphs.js';
import { at } from './parts.js';
import { day, size } from '../data/titles.js';
import * as disk from '../disk.js';
import * as lic from '../licenses.js';
import { S } from '../core/state.js';

export const shots = (t) => t.g.cards && t.g.cards.length ? html`<section class="shots" data-g="shots" data-dir="x" data-scroll="x" data-show aria-label="Screenshots">${t.g.cards.map((c, i) => html`<button class="shot" ${at('shot:' + i, `shot:${t.id}/${i}`)}><img src="${c.img}" alt="${c.cap}" loading="lazy" decoding="async" draggable="false"><span>${c.cap}</span></button>`)}</section>` : '';
const row = (k, v) => v && html`<div><dt>${k}</dt><dd>${v}</dd></div>`;
export function gameBody(t, media = '') {
  const m = t.update ? t.far : t.here || t.far, r = m && m.release;
  const more = (m && m.history || []).slice(0, 3);
  return html`<div class="gbody"><section class="about">${media}<h2>About</h2><p>${t.g.blurb}</p>
      <dl class="meta">${row('Made by', t.g.studio)}${row('Genre', t.g.genre)}${row('Plays with', t.g.inputs || 'Controller, keyboard and mouse')}${row('Price', lic.price(t.id))}${row(t.here ? 'On this device' : 'Download', t.size ? size(t.size) : '')}${row('Version', t.version)}${row('Built', m && day(m.built))}</dl></section>
    <section class="news"><h2>${t.update ? `What’s new in ${t.far.version}` : 'Latest version'}</h2>
      ${r ? html`<button class="rel" ${at('rel', 'release:' + t.id + (t.update ? '/new' : ''))}><b>${r.title || m.version}</b><small>${[m.version, day(r.date)].filter(Boolean).join(', ')}</small><ul>${(r.notes || []).slice(0, S.shell === 'console' ? 2 : 4).map((n) => html`<li>${n}</li>`)}</ul>${(r.notes || []).length > (S.shell === 'console' ? 2 : 4) ? html`<em>All ${r.notes.length} changes</em>` : ''}</button>`
      : html`<p class="none">${disk.online() ? (m ? 'No release notes for this version.' : 'Checking for the latest version.') : 'Release notes need a connection.'}</p>`}
      ${more.length ? html`<ul class="hist">${more.map((h) => html`<li><b>${h.version}</b><span>${h.title}</span><small>${day(h.date)}</small></li>`)}</ul>` : ''}</section></div>`;
}
