/* Mobile: thumbs. Sections along the bottom (down the side when the phone is turned), sheets from the bottom edge,
   and Play stays where a thumb already is. */
import { S, sectionOf, routeKey } from '../core/state.js';
import { html, raw } from '../core/dom.js';
import { ico, mark } from '../core/glyphs.js';
import { shelf as shelfList, library, info, byId, primary, size, span, ago, FILTERS, SORTS } from '../data/titles.js';
import { at, facts, lineFor, attr, pic, logo, play, hero, card, storeCard, face, count, ib, empty, tabs, stage, offlineBar, pane, flow, carry, pageKey } from './parts.js';
import { unread } from '../data/brief.js';
import { account } from '../account.js';
import { pages } from './pages.js';
import { gameBody, shots } from './gamepage.js';
import { feed } from './social.js';

const NAV = [['home', 'Home', 'home'], ['library', 'Library', 'library'], ['store', 'Store', 'store'], ['social', 'Social', 'social'], ['profile', 'You', 'user']];
const bar = () => {
  const cur = sectionOf(), n = unread();
  return html`<nav class="mnav" aria-label="Ludo">${NAV.map(([id, l, i]) => html`<button class="${id === cur || (id === 'profile' && cur === 'settings') ? 'on' : ''}" ${at('nav:' + id, id === 'profile' ? 'me:' : 'go:' + id)} ${attr(id === cur, 'aria-current="page"')}><span>${ico(i)}${id === 'social' ? count(n.social) : ''}</span><b>${id === 'profile' && !account.signedIn ? 'Sign in' : l}</b></button>`)}</nav>`;
};
export const head = (title, tools, back) => html`<header class="mtop">${back ? ib('back', 'Back', 'back', 'back:') : ''}<h1>${title}</h1><span>${tools}</span></header>`;
const tools = () => { const n = unread(); return html`${ib('search', 'Search', 'nav:search', 'go:search')}${ib('bell', 'Notifications', 'nav:notes', 'dock:notes', { n: n.notes })}`; };

function home() {
  const [now, ...rest] = shelfList();
  return html`${head(html`${mark()}Ludo`, tools())}${offlineBar()}${now && hero(now)}
    <section class="hs"><header class="sh"><h2>${rest.some((t) => t.ready) ? 'Your library' : 'More to play'}</h2><button class="more" ${at('alllib', 'go:library')}>See all</button></header>
      <div class="cards" ${flow('cards')} data-g="cards" data-dir="y">${rest.slice(0, 4).map(card)}${storeCard()}</div></section>
    <section class="hs"><header class="sh"><h2>Friends and updates</h2><button class="more" ${at('allsocial', 'go:social')}>See all</button></header>${feed(4, 'feed', 'played')}</section>`;
}
function lib() {
  const v = S.lib, L = library({ ...v, q: '' });   // the text filter is Desktop's; it has no field here
  return html`${head('Library', html`${ib('search', 'Search', 'nav:search', 'go:search')}${ib('sort', 'Sort: ' + SORTS.find((s) => s[0] === v.sort)[1], 'sort', 'menu:libsort')}`)}
    ${tabs(FILTERS, v.filter, 'libfilter', 'lf')}
    ${L.length ? html`<div class="mrows" ${flow('rows')} data-g="rows" data-dir="y">${L.map((t) => html`<div class="mr ${t.ready ? '' : 'away'}" ${at('t:' + t.id, 'go:game/' + t.id, { menu: 'title:' + t.id, sel: t.id })} role="button" tabindex="0"><span class="thumb" ${carry('art', t.id)}>${pic(t, true)}</span><span class="tx"><b>${t.name}</b><small>${lineFor(t)}</small>${t.job ? html`<i class="bar"><s style="translate:${t.pct - 100}% 0"></s></i>` : ''}</span><button class="go" ${at('primary:' + t.id, primary(t).act)} aria-label="${primary(t).label} ${t.name}">${ico(primary(t).icon)}</button></div>`)}</div>`
    : empty({ icon: 'library', title: v.filter === 'update' ? 'Everything’s up to date' : 'Nothing here yet', text: v.filter === 'update' ? 'Updates install by themselves in the background.' : 'Titles you download from the Store show up here.', act: 'go:store', label: 'Open Store' })}`;
}
function gamePage() {
  const g = byId(S.route.arg); if (!g) return html`${head('', '', true)}${empty({ title: 'That title isn’t on Ludo', act: 'go:store', label: 'Open Store' })}`;
  const t = info(g);
  return html`<section class="ghead"><span class="gart" ${carry('art', t.id)}>${pic(t)}</span><div class="gtop">${ib('back', 'Back', 'back', 'back:')}${ib('more', 'More options', 'more', 'menu:title:' + t.id)}</div>${stage(t)}${logo(t)}</section>
    <div class="gx"><p class="facts">${facts(t).map((x) => html`<span>${x}</span>`)}</p>${gameBody(t, shots(t))}</div>`;
}
const gameBar = () => { const g = byId(S.route.arg), t = g && info(g); return t && html`<div class="playbar" data-key="playbar" data-g="gacts" data-dir="x">${play(t, { first: true })}${t.update && !t.job ? html`<button class="btn" ${at('upd', 'download:' + t.id)}>${ico('update')}Update</button>` : html`<span>${t.ready ? '' : t.size ? size(t.size) : ''}</span>`}</div>`; };

// one page per screenful: a tab or a filter changes what's in it, a chat or a settings category is a page of its own
const pageOf = (r) => 'p:' + ((r.name === 'messages' || r.name === 'settings') && r.arg ? routeKey(r) : pageKey(r));
const VIEWS = { home, library: lib, game: gamePage };
export const mobileShell = {
  art: () => [S.route.name === 'game' ? S.route.arg : S.route.name === 'home' ? shelfList()[0]?.id : S.sel === 'store' ? null : S.sel, 'off'],
  view() {
    const r = S.route, n = r.name, v = VIEWS[n] ? { body: VIEWS[n]() } : pages[n]('mobile');
    return html`<div class="mob r-${n}"><main class="page ${v.fixed ? 'fixed' : ''}" data-scroll="y" ${pane('page', pageOf(r))}>${v.body}</main>${n === 'game' ? gameBar() : v.foot || ''}${bar()}</div>`;
  },
};
