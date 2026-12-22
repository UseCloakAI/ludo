/* Console: ten feet away, controller in hand. One thing is obviously focused, the open title's art is the whole
   screen, and nothing needs a pointer. On a phone with a controller the same layout is set compact (tokens.css). */
import { S, SECTIONS, sectionOf, routeKey } from '../core/state.js';
import { html, raw } from '../core/dom.js';
import { ico, mark, key } from '../core/glyphs.js';
import { shelf as shelfList, library, info, byId, primary, size, span, ago, day, FILTERS, SORTS } from '../data/titles.js';
import { at, facts, lineFor, attr, pic, logo, play, pitch, lately, details, face, count, hint, ib, empty, tabs, stage, clock, offlineBar, pane, flow } from './parts.js';
import { briefs, unread } from '../data/brief.js';
import { account } from '../account.js';
import { pages } from './pages.js';
import { gameBody, shots } from './gamepage.js';

const NAMES = { home: 'Home', library: 'Library', store: 'Store', social: 'Social' };
const top = () => {
  const cur = sectionOf(), n = unread();
  return html`<header class="ctop"><div class="cnav" data-g="nav" data-dir="x">${mark()}
      ${key('prev')}${SECTIONS.map((s) => html`<button class="${s === cur ? 'on' : ''}" ${at('nav:' + s, 'go:' + s)} ${attr(s === cur, 'aria-current="page"')}>${NAMES[s]}${s === 'social' ? count(n.social) : ''}</button>`)}${key('next')}</div>
    <div class="ctools" data-g="tools" data-dir="x">${ib('search', 'Search', 'nav:search', 'go:search')}${ib('bell', 'Notifications', 'nav:notes', 'dock:notes', { n: n.notes })}${ib('gear', 'Settings', 'nav:settings', 'go:settings')}
      <button class="me" ${at('nav:me', 'me:')} aria-label="${account.profile ? account.profile.display_name : 'Sign in'}">${account.profile ? face(account.profile) : ico('user')}</button>${clock()}</div></header>`;
};
const hints = (L) => html`<footer class="chints">${L.filter(Boolean).map(([id, t]) => hint(id, t))}</footer>`;

/* ---------- Home: a row of covers along the bottom. The one you're on is the screen: its art, its name, and the button A presses.
   (The covers come first in the page, so focus starts on one; the name and buttons are drawn above them.) ---------- */
const tile = (t, on) => html`<button class="tile ${on ? 'open' : ''}" ${at('t:' + t.id, primary(t).act, { menu: 'title:' + t.id, sel: t.id, first: on })} aria-label="${t.name}. ${primary(t).label}"><span class="cv">${pic(t)}${t.job ? html`<i class="fill" style="scale:${t.pct / 100} 1"></i>` : ''}</span><b>${t.name}</b><small>${lately(t) || t.status}</small></button>`;
function home() {
  const L = shelfList(), shop = S.sel === 'store', open = L.find((t) => t.id === S.sel);
  return { body: html`<main class="chome" data-scroll="y" ${pane('page', 'p:home')}>${offlineBar()}<div class="ctitle" data-show>
    <section class="tiles" ${flow('tiles')} data-g="tiles" data-dir="x" data-hold="1" data-scroll="x" data-top aria-label="Your titles">${L.map((t) => tile(t, t === open))}<button class="tile shop ${shop ? 'open' : ''}" ${at('t:store', 'go:store', { sel: 'store', first: shop })}><span class="cv">${ico('store')}</span><b>Store</b><small>Find more to play</small></button></section>
    <section class="chero" ${pane('hero', 'h:' + S.sel)}>${open ? html`${logo(open)}${pitch(open)}<div class="gacts" data-g="hero" data-dir="x">${play(open, { ok: true, first: true })}${details(open)}</div>`
      : html`<span class="logo word">Find something new</span><p class="facts"><span>Everything on Ludo, ready to download</span></p><div class="gacts" data-g="hero" data-dir="x"><button class="pb" ${at('shop', 'go:store', { first: true })}><span class="pb-disc">${key('ok')}${ico('store')}<b>Open Store</b></span></button></div>`}</section></div>
    <section class="now" ${flow('now')} data-g="now" data-dir="x" aria-label="Friends and updates">${briefs(4).map((b) => html`<button class="brief" ${at('n:' + b.id, b.act)}>${b.user ? face(b.user) : ico(b.icon)}<span><b>${b.title}</b><small>${b.text}</small></span>${b.n ? count(b.n) : ''}</button>`)}</section></main>`,
  hints: [['ok', open ? primary(open).label : 'Open Store'], open && ['options', 'Options'], ['alt', 'Search'], ['quick', 'Quick menu']] };
}

/* ---------- Library: a type index. The names are the interface; the focused one opens up and its art takes the room. ---------- */
function lib() {
  const v = S.lib, L = library({ ...v, q: '' }),   // the text filter is Desktop's; it has no field here
    cur = L.find((t) => t.id === S.sel) || L[0];
  return { body: html`<main class="clib" ${pane('page', 'p:library')}>
    <div class="cbar">${tabs(FILTERS, v.filter, 'libfilter', 'lf')}<button class="btn quiet" ${at('sort', 'menu:libsort')}>${ico('sort')}${SORTS.find((s) => s[0] === v.sort)[1]}</button></div>
    ${L.length ? html`<div class="index" data-scroll="y" data-key="lib-scroll"><div ${flow('index')} data-g="index" data-dir="y" data-hold="1" data-top>${L.map((t) => html`<button class="ix ${t === cur ? 'open' : ''} ${t.ready ? '' : 'away'}" ${at('t:' + t.id, primary(t).act, { menu: 'title:' + t.id, sel: t.id, first: t === cur })}><b>${t.name}</b>${t.job ? html`<em>${t.pct}%</em>` : t.update ? html`<i class="dot"></i>` : ''}</button>`)}</div></div>
      <aside class="ixinfo" data-key="info">${cur && html`${cur.g.cards?.[0] ? html`<img class="still" src="${cur.g.cards[0].img}" alt="" ${pane('still', 'st:' + cur.id)} decoding="async">` : ''}<p>${cur.g.blurb}</p><dl><div><dt>Last played</dt><dd>${ago(cur.last, true)}</dd></div><div><dt>Time played</dt><dd>${span(cur.seconds)}</dd></div><div><dt>${cur.ready ? 'On this device' : 'Download'}</dt><dd>${cur.size ? size(cur.size) : 'Checking'}</dd></div></dl>${play(cur, { still: true })}`}</aside>`
    : empty({ icon: 'library', title: v.filter === 'update' ? 'Everything’s up to date' : 'Nothing here yet', text: v.filter === 'update' ? 'Updates install by themselves in the background.' : 'Titles you download from the Store show up here.', act: 'go:store', label: 'Open Store' })}</main>`,
  hints: [cur && ['ok', primary(cur).label], cur && ['options', 'Options'], ['pagedown', 'Filter'], ['back', 'Home']] };
}

/* ---------- a title's page ---------- */
function gamePage() {
  const g = byId(S.route.arg); if (!g) return { body: empty({ title: 'That title isn’t on Ludo', act: 'go:store', label: 'Open Store' }), hints: [['back', 'Back']] };
  const t = info(g);
  return { body: html`<main class="cgame" data-scroll="y" ${pane('page', 'p:' + routeKey())}>
    <section class="ghead" data-top><div>${stage(t)}${logo(t)}<p class="blurb">${g.blurb}</p>
      <div class="gacts" data-g="gacts" data-dir="x" data-top>${play(t, { first: true })}${t.update && !t.job ? html`<button class="btn" ${at('upd', 'download:' + t.id)}>${ico('update')}Update</button>` : ''}${ib('more', 'More options', 'more', 'menu:title:' + t.id)}</div>
      <p class="facts">${facts(t).map((x) => html`<span>${x}</span>`)}</p></div></section>
    ${shots(t)}${gameBody(t)}</main>`, hints: [['ok', 'Select'], ['options', 'Options'], ['back', 'Back']] };
}

const VIEWS = { home, library: lib, game: gamePage };
export const consoleShell = {
  room: 'console',
  art() {
    const r = S.route.name;
    if (r === 'home') return [S.sel === 'store' ? null : S.sel, 'full'];
    if (r === 'library' || r === 'game') return [r === 'game' ? S.route.arg : S.sel, r === 'game' ? 'full' : 'index'];
    if (r === 'store') return [S.sel, 'full'];
    return [S.sel, 'dim'];
  },
  view() {
    const v = (VIEWS[S.route.name] || (() => pages[S.route.name]('console')))();
    return html`<div class="con r-${S.route.name}">${top()}${v.body}${hints(v.hints || [['ok', 'Select'], ['back', 'Back']])}</div>`;
  },
};
