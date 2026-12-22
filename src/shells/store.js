/* The Store: every title gets a page of its own art, one after another, like a magazine. Below them, what came out lately. */
import { S } from '../core/state.js';
import { html } from '../core/dom.js';
import { ico } from '../core/glyphs.js';
import { at, pic, logo, play, stage, tabs, empty, facts, bones, flow, carry } from './parts.js';
import { all, size, day } from '../data/titles.js';
import * as disk from '../disk.js';
import { checked } from '../data/installs.js';
import { P } from '../data/people.js';

const KINDS = () => { const L = all(), k = [['all', 'Everything'], ['game', 'Games'], ['app', 'Apps']]; return k.filter(([id]) => id === 'all' || L.some((t) => t.app === (id === 'app'))); };
export function storePage(shell) {
  const kind = S.route.arg || 'all', L = all().filter((t) => kind === 'all' || t.app === (kind === 'app'));
  const line = (t) => [t.g.genre, t.g.studio, t.size ? size(t.size) : checked || !disk.online() ? '' : 'Checking size'].filter(Boolean);
  const down = !disk.online(), bad = checked && !down && L.some((t) => !t.far && !t.here && !t.get);
  const note = down ? html`<p class="offline">${ico('offline')}<span>You’re offline. You can look around, and anything installed still plays.</span></p>`
    : bad ? html`<p class="offline">${ico('warn')}<span>Some downloads can’t be reached right now.</span><button class="btn" ${at('retry', 'recheck:')}>Try Again</button></p>` : '';
  const slabs = L.map((t, i) => html`<article class="slab" data-show data-key="sl:${t.id}" data-flow="sl:${t.id}"><span class="gart" ${shell === 'console' ? '' : carry('art', t.id)}>${shell === 'console' ? '' : pic(t, i > 0)}</span>
      <div class="sx">${stage(t)}${logo(t)}<p class="blurb">${t.g.blurb}</p><p class="facts">${line(t).map((x) => html`<span>${x}</span>`)}</p>
        <div class="gacts" data-g="sa:${t.id}" data-dir="x">${play(t, { first: true, sel: t.id })}<button class="btn" ${at('s:' + t.id, 'go:game/' + t.id, { menu: 'title:' + t.id, sel: t.id })}>${ico('info')}Details</button></div></div>
      ${t.g.cards?.length ? html`<div class="peek" data-g="sp:${t.id}" data-dir="${shell === 'console' ? 'y' : 'x'}" data-out="left">${t.g.cards.slice(0, 3).map((c, j) => html`<button class="shot" ${at(`c:${t.id}:${j}`, `shot:${t.id}/${j}`, { sel: t.id })}><img src="${c.img}" alt="${c.cap}" loading="lazy" decoding="async" draggable="false"><span>${c.cap}</span></button>`)}</div>` : ''}</article>`);
  const rel = L.flatMap((t) => ((t.far || t.here)?.history || []).slice(0, 3).map((h, i) => ({ ...h, t, i }))).sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 6);
  return { nav: tabs(KINDS(), kind, 'kind', 'kd'), note, slabs: html`<div class="slabs" ${flow('slabs')}>${slabs}</div>`,
    news: html`<section class="fresh"><h2>Fresh updates</h2>${rel.length ? html`<div class="feed" ${flow('fresh')} data-g="fresh" data-dir="y">${rel.map((h) => html`<button class="ev" ${at(`h:${h.t.id}:${h.version}`, 'notesof:' + h.t.id + '/' + h.version, { sel: h.t.id })}><span class="thumb">${pic(h.t, true)}</span><span class="tx"><b>${h.t.name} ${h.version}</b><small>${h.title || ''}</small></span><time>${day(h.date)}</time></button>`)}</div>` : checked || down ? html`<p class="none">${down ? 'Release notes need a connection.' : 'Nothing published lately.'}</p>` : bones(3)}</section>` };
}
