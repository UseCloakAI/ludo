/* The side panel: people, a chat or notifications next to whatever you're doing. A column on Desktop, a panel
   from the right on Console, a sheet on Mobile. */
import { S, layer } from '../core/state.js';
import { html } from '../core/dom.js';
import { at, ib, tabs, pane } from './parts.js';
import { chatList, friendsView, thread, notesList } from './social.js';
import { notices } from '../data/activity.js';
import { requests, unreadChats } from '../data/people.js';
import { unread } from '../data/brief.js';
import { account } from '../account.js';

const inside = (v, side) => v === 'chat' && S.chat ? thread(S.chat, { back: 'dock:back', slot: 'dock' })
  : v === 'notes' ? html`<div class="dv d-notes" ${pane('dock', 'dv:notes')}><header class="dh"><h2>Notifications</h2>${notices().length ? html`<button class="btn quiet" ${at('clr', 'clearnotes:')}>Clear</button>` : ''}${side ? ib('close', 'Close', 'dx', 'dock:notes') : ''}</header><div class="ds" data-scroll="y" data-key="ds:notes">${notesList('dn')}</div></div>`
  : html`<div class="dv" ${pane('dock', 'dv:people')}><header class="dh"><h2>People</h2>${account.signedIn ? ib('adduser', 'Find players', 'dadd', 'go:social/find') : ''}${side ? ib('close', 'Close', 'dx', 'dock:people') : ''}</header>
    ${account.signedIn ? html`${tabs([['friends', 'Friends', requests()], ['chats', 'Chats', unreadChats()]], S.people || 'friends', 'peopletab', 'pt')}` : ''}<div class="ds" data-scroll="y" data-key="ds:people"><div ${pane('people', 'pt:' + (S.people || 'friends'))} data-flow="people">${S.people === 'chats' ? chatList('dc') : friendsView('df')}</div></div></div>`;

export const dock = () => S.dock ? html`<aside class="dock d-${S.dock}" data-key="dock" aria-label="${S.dock === 'notes' ? 'Notifications' : 'People'}">${inside(S.dock, true)}</aside>` : '';
export const dockLayer = (l) => html`<div class="scrim" data-act="shut:"></div><aside class="dockp d-${l.view}" role="dialog" aria-label="${l.view === 'notes' ? 'Notifications' : 'People'}"><span class="grab"></span>${inside(l.view)}</aside>`;
