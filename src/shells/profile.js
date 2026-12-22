/* You: who you are on Ludo, how long you've played what, and the way to your account. */
import { S } from '../core/state.js';
import { html } from '../core/dom.js';
import { ico } from '../core/glyphs.js';
import { at, face, pic, empty, bones, flow, carry } from './parts.js';
import { all, ago, span } from '../data/titles.js';
import { P } from '../data/people.js';
import { account } from '../account.js';

export function profilePage() {
  const p = account.profile;
  if (!p) return empty({ icon: 'user', title: 'You’re playing as a guest', text: 'Sign in to keep your saves on every device, message friends and see your play time in one place. It’s free.', act: 'signin:', label: 'Sign In', act2: 'go:settings', label2: 'Settings' });
  const d = P.prof, L = all().filter((t) => t.last || t.seconds).sort((a, b) => b.last - a.last), sum = L.reduce((n, t) => n + t.seconds, 0);
  const since = d?.since ? new Date(d.since).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : '';
  const s = d?.stats, stat = (v, l) => html`<div><dt>${l}</dt><dd>${v ?? (P.profErr ? 'Offline' : '…')}</dd></div>`;
  return html`<section class="you">${face(p, { c: 'huge' })}<div class="tx"><h1>${p.display_name}</h1><p class="facts"><span>@${p.username}</span>${since ? html`<span>Here since ${since}</span>` : ''}${p.admin ? html`<span>Admin</span>` : ''}</p>
      <div class="btns" data-g="youb" data-dir="x"><button class="btn main" ${at('ysoc', 'go:social/friends', { first: true })}>${ico('social')}Friends</button><button class="btn" ${at('yacc', 'go:settings/account')}>${ico('key')}Account</button>${S.shell === 'mobile' ? '' : html`<button class="btn" ${at('yset', 'go:settings')}>${ico('gear')}Settings</button>`}</div></div></section>
    ${!p.has_email && !p.questions?.length ? html`<p class="offline">${ico('warn')}<span>Add an email or security questions so you can get back in if you forget your password.</span></p>` : ''}
    <dl class="stats">${stat(sum ? span(sum) : 'None yet', 'Time played')}${stat(L.length, 'Titles played')}${stat(s?.friends, 'Friends')}${stat(s?.messages?.toLocaleString(), 'Messages sent')}${stat(s?.snaps, 'Snaps sent')}${stat(s?.saves, 'Cloud saves')}</dl>
    <section class="lately"><h2>Lately</h2>${L.length ? html`<div class="feed" ${flow('lately')} data-g="lately" data-dir="y">${L.map((t) => html`<button class="ev" ${at('p:' + t.id, 'go:game/' + t.id, { menu: 'title:' + t.id })}><span class="thumb" ${carry('art', t.id)}>${pic(t, true)}</span><span class="tx"><b>${t.name}</b><small>${span(t.seconds)} played${t.plays > 1 ? ` over ${t.plays} sessions` : ''}</small></span><time>${ago(t.last)}</time></button>`)}</div>`
      : d || P.profErr ? html`<p class="none">Nothing played yet. Your time shows up here once you start something.</p>` : bones(2)}</section>`;
}
