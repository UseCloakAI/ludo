/* Desktop: a launcher for a mouse and a keyboard. Everything is one click from anywhere: sections and installed
   titles down the left, people and chat down the right, and the page between them. */
import { S, SECTIONS, sectionOf, routeKey } from '../core/state.js';
import { html, raw } from '../core/dom.js';
import { ico, mark } from '../core/glyphs.js';
import { shelf as shelfList, library, info, byId, primary, size, span, ago, all, FILTERS, SORTS } from '../data/titles.js';
import { at, facts, lineFor, attr, pic, logo, play, shelf, face, count, ib, empty, tabs, stage, offlineBar, pane, flow, carry, pageKey } from './parts.js';
import { briefs, unread } from '../data/brief.js';
import { account } from '../account.js';
import { pages } from './pages.js';
import { gameBody, shots } from './gamepage.js';
import { dock } from './dock.js';
import { feed } from './social.js';

const NAV = [['home', 'Home'], ['library', 'Library'], ['store', 'Store'], ['social', 'Social']];
function side() {
  const cur = sectionOf(), n = unread(), L = shelfList().filter((t) => t.ready || t.job);
  return html`<nav class="side" aria-label="Ludo"><button class="brand" ${at('brand', 'go:home')} aria-label="Ludo, home">${mark()}<b>Ludo</b></button>
    <button class="find" ${at('find', 'search:')}>${ico('search')}<span>Search</span><kbd>/</kbd></button>
    <div class="sect" data-g="nav" data-dir="y">${NAV.map(([id, l], i) => html`<button class="nv ${id === cur ? 'on' : ''}" ${at('nav:' + id, 'go:' + id)} ${attr(id === cur, 'aria-current="page"')} title="${l} (${i + 1})">${ico(id)}<span>${l}</span>${id === 'social' ? count(n.social) : ''}</button>`)}</div>
    <h3>Installed</h3>
    <div class="mine" ${flow('mine')} data-scroll="y" data-g="mine" data-dir="y">${L.length ? L.map((t) => html`<button class="mn ${S.route.name === 'game' && S.route.arg === t.id ? 'on' : ''}" ${at('m:' + t.id, 'go:game/' + t.id, { menu: 'title:' + t.id })} data-dbl="play:${t.id}"><span class="thumb">${pic(t)}</span><span><b>${t.name}</b><small>${t.job || t.update ? t.status : ago(t.last, true)}</small></span>${t.job ? html`<i class="bar" style="width:${t.pct}%"></i>` : t.update ? html`<i class="dot"></i>` : ''}</button>`) : html`<p class="none">Titles you download show up here.</p>`}</div>
    <div class="foot" data-g="foot" data-dir="x"><button class="me" ${at('nav:me', 'me:')}>${account.profile ? face(account.profile) : html`<span class="av guest">${ico('user')}</span>`}<span><b>${account.profile ? account.profile.display_name : 'Sign in'}</b><small>${account.profile ? '@' + account.profile.username : 'You’re playing as a guest'}</small></span></button>${ib('gear', 'Settings (,)', 'nav:settings', 'go:settings', { c: cur === 'settings' ? 'on' : '' })}</div></nav>`;
}
// Social is the same people at full width: the column steps aside there
const people = () => ['social', 'messages'].includes(S.route.name) && S.dock !== 'notes';
const strip = () => {
  const n = unread();
  return html`<div class="strip" ${flow('strip')} data-g="strip" data-dir="x">${people() ? '' : ib('social', 'Friends and chat (C)', 'dk:people', 'dock:people', { c: S.dock === 'people' || S.dock === 'chat' ? 'on' : '', n: n.chats + n.requests })}${ib('bell', 'Notifications', 'dk:notes', 'dock:notes', { c: S.dock === 'notes' ? 'on' : '', n: n.notes })}${ib('help', 'Keyboard shortcuts (?)', 'dk:keys', 'keys:')}</div>`;
};

function home() {
  const L = shelfList();
  return html`${offlineBar()}<section class="shelf" ${flow('shelf')} data-g="shelf" data-dir="x" aria-label="Your titles">${shelf(L, { act: (t) => html`<span class="fx">${play(t, { still: true })}</span>`, room: 7, tail: true })}</section>
    <div class="split" ${flow('split')}><section><header class="sh"><h2>Latest</h2><button class="more" ${at('allsocial', 'go:social')}>See all</button></header>${feed(5)}</section>
      <section><header class="sh"><h2>From the Store</h2><button class="more" ${at('allstore', 'go:store')}>Open Store</button></header><div class="picks" ${flow('picks')} data-g="picks" data-dir="y">${all().slice(0, 4).map((t) => html`<button class="pick" ${at('s:' + t.id, 'go:game/' + t.id, { menu: 'title:' + t.id })}><span class="thumb" ${carry('art', t.id)}>${pic(t, true)}</span><span><b>${t.name}</b><small>${t.g.genre}</small></span><em>${t.ready ? 'Installed' : t.get ? 'Free' : t.status}</em></button>`)}</div></section></div>`;
}

function lib() {
  const v = S.lib, L = library(v);
  const th = (id, l, c = '') => html`<button class="th ${c} ${v.sort === id ? 'on' : ''}" ${at('col:' + id, 'libsort:' + id)} aria-sort="${v.sort === id ? 'descending' : 'none'}">${l}${v.sort === id ? ico('drop', v.flip ? 'flip' : '') : ''}</button>`;
  return html`<header class="bar"><h1>Library</h1></header><div class="subbar" ${flow('subbar')}>${tabs(FILTERS, v.filter, 'libfilter', 'lf')}<label class="flt">${ico('search')}<input ${at('libq')} data-field="libq" value="${S.text.libq || ''}" placeholder="Filter" aria-label="Filter your library" maxlength="40"></label>
      <button class="btn quiet" ${at('sort', 'menu:libsort')}>${ico('sort')}${SORTS.find((s) => s[0] === v.sort)[1]}</button>
      <span class="seg" data-g="seg" data-dir="x">${ib('grid', 'Covers', 'vw:grid', 'libview:grid', { c: v.view !== 'list' ? 'on' : '' })}${ib('list', 'Details', 'vw:list', 'libview:list', { c: v.view === 'list' ? 'on' : '' })}</span></div>
    ${!L.length ? empty({ icon: 'library', title: v.q ? `Nothing called “${v.q}”` : v.filter === 'update' ? 'Everything’s up to date' : 'Nothing here yet', text: v.q ? 'Try another name, or look in the Store.' : v.filter === 'update' ? 'Updates install by themselves in the background.' : 'Titles you download from the Store show up here.', act: 'go:store', label: 'Open Store' })
    : v.view === 'list' ? html`<div class="table" ${pane('view', 'view:list')} role="table"><div class="tr hd" data-g="cols" data-dir="x">${th('name', 'Title', 'w')}${th('recent', 'Last played')}${th('time', 'Time played')}${th('size', 'Size')}<span class="th">Version</span><span class="th">Status</span></div>
        <div ${flow('rows')} data-g="rows" data-dir="y">${L.map((t) => html`<div class="tr" role="row" tabindex="-1" ${at('t:' + t.id, 'go:game/' + t.id, { menu: 'title:' + t.id, sel: t.id })} data-dbl="play:${t.id}"><span class="w"><span class="thumb" ${carry('art', t.id)}>${pic(t, true)}</span><b>${t.name}</b><small>${t.g.genre}</small></span><span>${ago(t.last)}</span><span>${t.seconds ? span(t.seconds) : ''}</span><span>${t.size ? size(t.size) : ''}</span><span>${t.version}</span><span class="${t.update ? 'hot' : ''}">${t.status}</span>
          <button class="rowplay" data-act="${primary(t).act}" tabindex="-1" aria-label="${primary(t).label} ${t.name}">${ico(primary(t).icon)}</button></div>`)}</div></div>`
    : html`<div class="grid" ${pane('view', 'view:grid')} data-flow="grid" data-g="grid" data-dir="grid">${L.map((t) => html`<div class="cov ${t.ready ? '' : 'away'}" role="button" tabindex="0" ${at('t:' + t.id, 'go:game/' + t.id, { menu: 'title:' + t.id, sel: t.id })} data-dbl="play:${t.id}"><span class="cv" ${carry('art', t.id)}>${pic(t, true)}${t.job ? html`<i class="fill" style="scale:${t.pct / 100} 1"></i>` : ''}<button class="rowplay" data-act="${primary(t).act}" tabindex="-1" aria-label="${primary(t).label} ${t.name}">${ico(primary(t).icon)}</button></span><b>${t.name}</b><small>${lineFor(t)}</small></div>`)}</div>`}`;
}

function gamePage() {
  const g = byId(S.route.arg); if (!g) return empty({ title: 'That title isn’t on Ludo', act: 'go:store', label: 'Open Store' });
  const t = info(g);
  return html`<section class="ghead"><span class="gart" ${carry('art', t.id)}>${pic(t)}</span>${stage(t)}${logo(t)}</section>
    <div class="gbar" ${flow('gbar')} data-g="gacts" data-dir="x">${play(t, { first: true })}${t.update && !t.job ? html`<button class="btn" ${at('upd', 'download:' + t.id)}>${ico('update')}Update</button>` : ''}${ib('more', 'More options', 'more', 'menu:title:' + t.id)}
      <dl><div><dt>Last played</dt><dd>${ago(t.last)}</dd></div><div><dt>Time played</dt><dd>${span(t.seconds)}</dd></div><div><dt>${t.ready ? 'Size' : 'Download'}</dt><dd>${t.size ? size(t.size) : 'Checking'}</dd></div><div><dt>Version</dt><dd>${t.version || 'Checking'}</dd></div></dl></div>
    ${gameBody(t, shots(t))}`;
}

const VIEWS = { home, library: lib, game: gamePage };
export const desktopShell = {
  art: () => [S.route.name === 'game' ? S.route.arg : S.sel === 'store' ? null : S.sel, 'off'],
  view: () => html`<div class="desk r-${S.route.name} ${S.dock && !people() ? 'docked' : ''}">${side()}
    <main class="page" data-scroll="y" data-key="p:page">${strip()}<div class="in" ${pane('page', 'pg:' + pageKey())}>${VIEWS[S.route.name] ? VIEWS[S.route.name]() : pages[S.route.name]('desktop').body}</div></main>
    ${people() ? '' : dock()}</div>`,
};
