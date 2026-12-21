/* The pages that share their content between shells, set into each shell's own frame. */
import { S } from '../core/state.js';
import { html } from '../core/dom.js';
import { socialPage, chatList, thread } from './social.js';
import { settingsPage } from './settings.js';
import { storePage } from './store.js';
import { searchView } from './search.js';
import { profilePage } from './profile.js';
import { ib, empty } from './parts.js';
import { ico } from '../core/glyphs.js';
import { account } from '../account.js';
import { primary, info, byId } from '../data/titles.js';

const mhead = (title, tools = '', back) => html`<header class="mtop">${back ? ib('back', 'Back', 'back', 'back:') : ''}<h1>${title}</h1><span>${tools}</span></header>`;
const scroll = (k, x, c = '') => html`<div class="fill ${c}" data-scroll="y" data-key="p:${k}">${x}</div>`;
const SEL = [['ok', 'Select'], ['back', 'Back']];

export const pages = {
  store(shell) {
    const v = storePage(shell);
    if (shell === 'console') return { body: html`<main class="cpage cstore" data-key="p:store"><div class="cbar">${v.nav}</div><div class="fill" data-scroll="y" data-key="p:store-s"><div data-top>${v.note}</div>${v.slabs}${v.news}</div></main>`, hints: [['ok', 'Select'], ['options', 'Options'], ['pagedown', 'Filter'], ['back', 'Home']] };
    if (shell === 'mobile') return { body: html`${mhead('Store', ib('search', 'Search', 'nav:search', 'go:search'))}${v.nav}${v.note}${v.slabs}${v.news}` };
    return { body: html`<header class="bar"><h1>Store</h1>${v.nav}</header>${v.note}${v.slabs}${v.news}` };
  },
  social(shell) {
    const v = socialPage(shell);
    if (shell === 'console') return { body: html`<main class="cpage csoc v-${v.v}" data-key="p:social"><div class="cbar">${v.nav}</div>${scroll('social/' + v.v, html`<div class="colw" data-top>${v.main}</div>`)}</main>`, hints: [['ok', 'Select'], ['options', 'Options'], ['pagedown', 'Next tab'], ['back', 'Home']] };
    if (shell === 'mobile') return { body: html`${mhead('Social', ib('adduser', 'Find players', 'fp', 'go:social/find'))}${v.nav}<div class="mpad v-${v.v}">${v.main}</div>` };
    return { body: html`<header class="bar"><h1>Social</h1>${v.nav}</header><div class="colw v-${v.v}">${v.main}</div>` };
  },
  messages(shell) {
    const u = account.signedIn ? S.route.arg : '', v = socialPage(shell);
    const none = html`<section class="thread idle" data-key="th:"><div class="msgs none">${empty({ icon: 'chat', title: 'Pick a conversation', text: 'Your messages open here.' })}</div></section>`;
    const list = scroll('messages', chatList('c', u), 'clist');
    if (shell === 'mobile') return u ? { body: thread(u, { back: 'back:' }), fixed: true, bare: true } : { body: html`${mhead('Social', ib('adduser', 'Find players', 'fp', 'go:social/find'))}${v.nav}<div class="mpad">${chatList('c')}</div>` };
    if (shell === 'console') return { body: html`<main class="cpage csoc v-messages ${u ? 'open' : ''}" data-key="p:social"><div class="cbar">${v.nav}</div><div class="two">${list}${u ? thread(u) : account.signedIn ? none : ''}</div></main>`, hints: u ? [['ok', 'Select'], ['options', 'Options'], ['back', 'Back']] : [['ok', 'Open'], ['options', 'Options'], ['back', 'Back']] };
    return { body: html`<header class="bar"><h1>Social</h1>${v.nav}</header><div class="two">${list}${u ? thread(u) : account.signedIn ? none : ''}</div>`, fixed: true };
  },
  settings(shell) {
    const v = settingsPage(shell);
    if (shell === 'mobile') return v.cur ? { body: html`${mhead(v.cur.name, '', true)}<div class="mpad">${v.rows}</div>` } : { body: html`${mhead('Settings', '', true)}<div class="mpad">${v.list}</div>` };
    if (shell === 'console') return { body: html`<main class="cpage cset" data-key="p:settings"><div class="two">${scroll('settings', v.list)}${scroll('settings/' + v.cur.id, v.rows)}</div></main>`, hints: [['ok', 'Change'], ['back', 'Back']] };
    return { body: html`<header class="bar"><h1>Settings</h1></header><div class="two set">${v.list}<div class="colw"><h2>${v.cur.name}</h2>${v.rows}</div></div>` };
  },
  search(shell) {
    const v = searchView();
    if (shell === 'console') return { body: html`<main class="cpage csearch" data-key="p:search">${v.field}${scroll('search', v.list)}</main>`, hints: [['ok', 'Select'], ['options', 'Options'], ['back', 'Back']] };
    if (shell === 'mobile') return { body: html`<div class="msearch">${ib('back', 'Back', 'back', 'back:')}${v.field}</div><div class="mpad">${v.list}</div>` };
    return { body: html`<header class="bar"><h1>Search</h1></header><div class="colw">${v.field}${v.list}</div>` };
  },
  profile(shell) {
    const x = profilePage();
    if (shell === 'console') return { body: html`<main class="cpage cyou" data-key="p:profile">${scroll('profile', html`<div data-top>${x}</div>`)}</main>`, hints: SEL };
    if (shell === 'mobile') return { body: html`${mhead('You', ib('gear', 'Settings', 'nav:settings', 'go:settings'))}<div class="mpad">${x}</div>` };
    return { body: html`<div class="colw wide youw">${x}</div>` };
  },
};
