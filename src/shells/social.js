/* People on screen: the feed, conversations, friends, search and privacy. The same pieces sit on the Social page of
   every shell, in Desktop's side column and in the panel Console and Mobile open from the bell. data/people.js has the data. */
import { S, layer } from '../core/state.js';
import { html, raw, esc } from '../core/dom.js';
import { ico, key } from '../core/glyphs.js';
import { at, attr, face, count, bones, empty, tabs, ib, hint, wait, pane, flow, carry } from './parts.js';
import { events } from '../data/brief.js';
import { ago } from '../data/titles.js';
import { P, conversations, friends, person, playing, stateOf, field, unreadChats, requests, DM, REASONS, MSG_MAX } from '../data/people.js';
import { notices } from '../data/activity.js';
import { noteIcon } from '../core/overlays.js';
import { account } from '../account.js';

const EV = { release: 'notes', news: 'horn', played: 'play' };
const near = (iso) => { const t = +new Date(iso), s = (Date.now() - t) / 1000; return s < 60 ? 'now' : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : s < 6 * 86400 ? `${Math.floor(s / 86400)}d` : new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };
const thumb = (g) => html`<span class="thumb" ${carry('art', g.id)}><img src="${g.image}" alt="" style="object-position:${g.focus || ''}" loading="lazy" draggable="false"></span>`;
export const signedOut = (why) => empty({ icon: 'social', title: 'Sign in to see your people', text: why || 'Friends, messages and requests live with your Ludo account. It’s free, with no email or phone number needed.', act: 'signin:', label: 'Sign In' });
const failed = (m) => empty({ icon: navigator.onLine ? 'warn' : 'offline', title: navigator.onLine ? 'Couldn’t load this' : 'You’re offline', text: navigator.onLine ? m : 'Messages and friends come back when you’re connected.', act: 'repeople:', label: 'Try Again' });

/* ---------- the feed: messages, requests, new friends, releases, announcements and what you've played ---------- */
export function feed(n, g = 'feed', skip) {      // skip: a kind to leave out (Home already says what you've played)
  const L = events().filter((e) => e.kind !== skip).slice(0, n);
  if (account.signedIn && !P.ov && !P.err) return bones(Math.min(n, 5));
  if (!L.length) return html`<p class="none">Nothing yet. New versions, messages and friends show up here.</p>`;
  return html`<div class="feed" ${flow(g)} data-g="${g}" data-dir="y">${L.map((e) => e.kind === 'request' ? request(e.user, e.at, 'e') : html`<button class="ev ${e.kind}" ${at('e:' + e.id, e.act, e.user ? { menu: 'person:' + e.user.username } : e.g ? { menu: 'title:' + e.g.id } : {})}>
    ${e.user ? face(e.user) : e.g ? thumb(e.g) : html`<span class="evi">${ico(EV[e.kind] || 'bell')}</span>`}
    <span class="tx"><b>${e.title}</b><small>${e.text}</small></span><time>${near(e.at)}</time>${count(e.n)}</button>`)}</div>`;
}
const request = (f, when, k) => html`<div class="ev request" data-key="${k}ask:${f.username}"><button class="who" ${at(`${k}:req:${f.username}`, 'menu:person:' + f.username, { menu: 'person:' + f.username })}>${face(f)}<span class="tx"><b>${f.display_name}</b><small>Wants to be friends</small></span></button>
  <span class="btns" data-g="${k}rq:${f.username}" data-dir="x"><button class="btn main" ${at(`${k}acc:${f.username}`, 'accept:' + f.username, { first: true })}>Accept</button><button class="btn" ${at(`${k}dec:${f.username}`, 'decline:' + f.username)}>Decline</button></span></div>`;

/* ---------- people ---------- */
const row = (u, k, act, sub, extra = '', o = {}) => html`<button class="pr ${o.c || ''}" ${at(k + ':' + u.username, act, { menu: 'person:' + u.username, first: o.first })}>${face(u)}<span class="tx"><b>${u.display_name}</b><small>${sub}</small></span>${extra}</button>`;
export function friendsView(k = 'f') {
  if (!account.signedIn) return signedOut();
  if (!P.fr) return P.frErr ? failed(P.frErr) : bones(5);
  const { incoming, outgoing } = P.fr, L = friends(), on = L.filter((f) => f.online), off = L.filter((f) => !f.online);
  const group = (title, list, f) => list.length ? html`<h3 data-key="h:${title}">${title}</h3><div class="prs" ${flow(k + title)} data-g="${k}${title}" data-dir="y">${list.map(f)}</div>` : '';
  if (!incoming.length && !outgoing.length && !L.length) return empty({ icon: 'adduser', title: 'No friends yet', text: 'Find someone by their username and send a request. Once they accept, they show up here.', act: 'go:social/find', label: 'Find Players' });
  return html`${incoming.length ? html`<h3 data-key="h:Requests">Requests</h3><div class="feed" ${flow(k + 'Requests')}>${incoming.map((f) => request(f, f.at, k))}</div>` : ''}
    ${group('Online', on, (f) => row(f, k, 'chat:' + f.username, playing(f.username), ico('chat')))}
    ${group('Offline', off, (f) => row(f, k, 'chat:' + f.username, f.last_seen ? `Last online ${low(ago(+new Date(f.last_seen)))}` : '@' + f.username, ico('chat')))}
    ${group('Sent', outgoing, (f) => row(f, k, 'menu:person:' + f.username, 'Waiting for an answer'))}`;
}
const low = (s) => /^(Yesterday|Just)/.test(s) ? s.toLowerCase() : s;

export function findView(o = {}) {
  if (!account.signedIn) return signedOut();
  const q = (S.text.find || '').trim();
  return html`<label class="flt big">${ico('search')}<input ${at('find', '', { first: true })} data-field="find" value="${S.text.find || ''}" placeholder="Username" aria-label="Find a player by username" maxlength="16" autocapitalize="off" autocomplete="off" spellcheck="false"></label>
    ${P.searching && !P.results.length ? bones(3) : q.length < 2 ? html`<p class="none">Type at least two letters of a username. Players can hide from search in Privacy.</p>`
    : !P.results.length ? (P.found ? html`<p class="none">Nobody called “${q}”. Check the spelling, or they may be hidden from search.</p>` : '')
    : html`<div class="prs" ${flow('found')} data-g="found" data-dir="y">${P.results.map((u) => { const st = stateOf(u.username);
      return html`<div class="pr" data-key="fu:${u.username}">${face(u)}<span class="tx"><b>${u.display_name}</b><small>@${u.username}</small></span><span class="btns" data-g="fd:${u.username}" data-dir="x">${u.blocked ? html`<button class="btn" ${at('ub:' + u.username, 'unblock:' + u.username)}>Unblock</button>`
        : html`<button class="btn" ${at('ms:' + u.username, 'chat:' + u.username, { first: true })}>Message</button>${st === 'friends' ? html`<span class="was">${ico('check')}Friends</span>` : st === 'requested' ? html`<button class="btn quiet" ${at('rq:' + u.username, 'unrequest:' + u.username)}>Cancel Request</button>` : st === 'incoming' ? html`<button class="btn main" ${at('rq:' + u.username, 'accept:' + u.username)}>Accept</button>` : html`<button class="btn main" ${at('rq:' + u.username, 'befriend:' + u.username)}>Add Friend</button>`}`}
        ${ib('more', 'More', 'mr:' + u.username, 'menu:person:' + u.username)}</span></div>`; })}</div>`}`;
}

export const setRow = (k, act, label, sub, right, o = {}) => html`<button class="st ${o.c || ''}" ${at(k, act, o)} ${o.sw != null ? raw(`role="switch" aria-checked="${!!o.sw}"`) : ''}><span class="tx"><b>${label}</b>${sub && html`<small>${sub}</small>`}</span>${o.sw != null ? html`<i class="sw ${o.sw ? 'on' : ''}"></i>` : right ? html`<em>${right}</em>` : ''}</button>`;
export function privacyRows() {
  const p = P.ov?.prefs; if (!p) return P.err ? failed(P.err) : bones(3);
  return html`<div class="sts" data-g="priv" data-dir="y">${setRow('pv:dm', 'menu:dm', 'Who can message you', 'People you’ve blocked never can.', DM.find((d) => d[0] === p.dm)?.[1], { first: true })}
    ${setRow('pv:find', 'priv:find', 'Show me in search', 'Lets players find you by username.', '', { sw: p.find !== false })}
    ${setRow('pv:online', 'priv:online', 'Show when I’m online', 'Friends see a green dot when you’re on Ludo.', '', { sw: p.online !== false })}</div>
    <h3>Blocked players</h3>${P.ov.blocked.length ? html`<div class="prs" ${flow('blk')} data-g="blk" data-dir="y">${P.ov.blocked.map((u) => html`<div class="pr" data-key="bu:${u.username}">${face(u)}<span class="tx"><b>${u.display_name}</b><small>@${u.username}</small></span><button class="btn" ${at('ub:' + u.username, 'unblock:' + u.username)}>Unblock</button></div>`)}</div>` : html`<p class="none">Nobody. Block someone from their menu and they can’t message you or find you.</p>`}`;
}
function reportsView() {
  if (!P.reports) return bones(4);
  if (!P.reports.length) return empty({ icon: 'shield', title: 'No open reports', text: 'New ones show up here.' });
  return html`<div class="reps" ${flow('reps')} data-g="reps" data-dir="y">${P.reports.map((r) => html`<button class="rp" ${at('rep:' + r.id, 'menu:report:' + r.id, { menu: 'report:' + r.id })}><b>@${r.target}</b><span class="tag">${REASONS.find((x) => x[0] === r.reason)?.[1] || r.reason}</span>${r.target_muted ? html`<span class="tag">Muted ${r.target_muted === 'infinity' ? 'for good' : 'until ' + new Date(r.target_muted).toLocaleDateString()}</span>` : ''}${r.target_reports > 1 ? html`<span class="tag">${r.target_reports} reports</span>` : ''}
    ${r.message ? html`<q>${r.message}</q>` : ''}${r.note ? html`<span>${r.note}</span>` : ''}<small>${r.has_snap ? 'Includes a snap. ' : ''}Reported by @${r.reporter}, ${low(ago(+new Date(r.at)))}</small></button>`)}</div>`;
}

/* ---------- conversations ---------- */
export function chatList(k = 'c', cur) {
  if (!account.signedIn) return signedOut('Messages live with your Ludo account.');
  if (!P.ov) return P.err ? failed(P.err) : bones(6);
  const L = conversations();
  if (!L.length) return empty({ icon: 'chat', title: 'No messages yet', text: 'Open a friend to start a chat, or find someone by username.', act: 'go:social/find', label: 'Find Players' });
  return html`<div class="prs" ${flow(k)} data-g="${k}" data-dir="y">${L.map((c) => html`<button class="pr chat ${c.unread ? 'new' : ''} ${cur === c.user.username ? 'on' : ''}" ${at(k + ':' + c.user.username, 'chat:' + c.user.username, { menu: 'person:' + c.user.username })}>${face(withOn(c.user))}
    <span class="tx"><b>${c.user.display_name}</b><small>${c.last.mine ? 'You: ' : ''}${c.last.snap ? 'Snap' : c.last.body}</small></span><time>${near(c.last.at)}</time>${count(c.unread)}</button>`)}</div>`;
}
const withOn = (u) => ({ ...u, online: friends().some((f) => f.username === u.username && f.online) });
const dayOf = (t) => { const d = new Date(t), n = new Date(); const D = (x) => new Date(x).setHours(0, 0, 0, 0); return D(d) === D(n) ? 'Today' : D(d) === D(n) - 864e5 ? 'Yesterday' : d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }); };
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const SNAP = { sent: ['Open Snap', 'Opens once, then it’s gone'], viewed: ['Snap opened', ''], expired: ['Snap expired', ''], pending: ['Snap on its way', ''] };
const MYSNAP = { sent: ['Snap', 'Not opened yet'], viewed: ['Snap', 'Opened'], expired: ['Snap', 'Expired, never opened'], pending: ['Snap', 'Sending'] };

export function thread(u, { back, slot = 'chat' } = {}) {
  const t = P.threads[u], me = withOn(t?.user || person(u)), f = friends().find((x) => x.username === u);
  const head = html`<header class="thh" data-g="thh" data-dir="x">${back ? ib('back', 'Back', 'thback', back) : ''}${face(me)}<span class="tx"><b>${me.display_name}</b><small>${f ? (f.online ? 'Online' : f.last_seen ? `Last online ${low(ago(+new Date(f.last_seen)))}` : 'Friend') : '@' + u}</small></span>${ib('more', 'Options', 'thmore', 'menu:person:' + u)}</header>`;
  if (!t) return html`<section class="thread" ${pane(slot, 'th:' + u)}>${head}${P.terr[u] ? html`<div class="msgs none">${empty({ icon: navigator.onLine ? 'warn' : 'offline', title: 'Couldn’t open this chat', text: P.terr[u], act: 'rethread:' + u, label: 'Try Again' })}</div>` : html`<div class="msgs none">${wait('Loading messages')}</div>`}</section>`;
  const M = t.messages; let last = null, day = '';
  let lastMine = -1; M.forEach((m, i) => { if (m.mine && m.state !== 'failed') lastMine = i; });
  const body = M.map((m, i) => {
    const d = dayOf(m.at), sep = d !== day ? html`<h4 data-key="d${d}">${day = d}</h4>` : '', join = !sep && last && last.mine === m.mine && new Date(m.at) - new Date(last.at) < 3e5, next = M[i + 1];
    last = m;
    const ends = !next || next.mine !== m.mine || new Date(next.at) - new Date(m.at) >= 3e5, dead = m.snap && m.snap.state !== 'sent';
    const say = m.snap ? (m.mine ? MYSNAP : SNAP)[m.snap.state] || MYSNAP.sent : null, live = m.state === 'failed' || (!m.mine && !(dead && !m.id));
    const stat = m.state === 'sending' ? 'Sending' : m.state === 'failed' ? 'Not sent. Press to try again' : i === lastMine ? (m.read ? 'Read' : 'Delivered') : '';
    const inner = html`<span class="b">${m.snap ? html`${ico('image')}<span><b>${say[0]}</b>${say[1] && html`<small>${say[1]}</small>`}</span>` : m.body}</span>${ends || stat ? html`<span class="mt">${m.state ? '' : clock(m.at)}${stat && html`<i>${stat}</i>`}</span>` : ''}`;
    const c = `m ${m.mine ? 'mine' : ''} ${join ? 'join' : ''} ${m.snap ? 'snap ' + m.snap.state : ''} ${m.state || ''}`;
    const k = 'm' + (m.key || m.id);
    return html`${sep}${live ? html`<button class="${c}" ${at(k, `msg:${u}/${i}`)}>${inner}</button>` : html`<div class="${c}" data-key="${k}">${inner}</div>`}`;
  });
  const off = P.ov?.muted || (!t.can_send && t.why), v = S.text[field(u)] || '';
  return html`<section class="thread" ${pane(slot, 'th:' + u)}>${head}
    <div class="msgs" data-scroll="y" data-key="ms:${u}" data-stick="${M.length}:${M[M.length - 1]?.id || M[M.length - 1]?.key || ''}"><div class="col" ${flow('msgs')} data-g="msgs" data-dir="y">${!t.start && M.length ? html`<button class="btn quiet" ${at('older', 'older:' + u)}>${t.loading ? 'Loading' : 'Earlier messages'}</button>` : ''}${M.length ? body : html`<p class="hello" data-key="hello">${face(me)}<b>Say hi to ${me.display_name}</b><small>Never share your address, school or phone number.</small></p>`}</div></div>
    ${off ? html`<p class="cant">${ico('lock')}${off}</p>` : html`<footer class="compose" data-g="compose" data-dir="x">${ib('camera', 'Send a snap', 'cam', 'cam:' + u)}<input ${at('msgin', '', { first: true })} data-field="${field(u)}" value="${v}" placeholder="Message ${me.display_name}" aria-label="Message ${me.display_name}" maxlength="${MSG_MAX}" autocomplete="off" enterkeyhint="send">
      ${v.length > MSG_MAX - 60 ? html`<em>${MSG_MAX - v.length}</em>` : ''}<button class="ib sendb ${v.trim() ? 'go' : ''}" ${at('send', 'send:' + u)} aria-label="Send">${ico('send')}</button></footer>`}</section>`;
}
// after drawing: a conversation stays at its newest message, unless you've scrolled up to read
const stuck = new WeakMap();
export function stick() {
  for (const n of document.querySelectorAll('.msgs[data-stick]')) {
    const k = n.dataset.stick, was = stuck.get(n), h = n.clientHeight;
    if (!was) { n.scrollTop = n.scrollHeight; n.addEventListener('scroll', () => { const s = stuck.get(n); s.end = n.scrollHeight - n.scrollTop - n.clientHeight < 60; s.top = n.scrollHeight - n.scrollTop; }, { passive: true }); stuck.set(n, { k, h, end: true, top: 0 }); continue; }
    if (was.end && (was.k !== k || was.h !== h)) n.scrollTop = n.scrollHeight;
    else if (was.k !== k && was.k.split(':')[1] === k.split(':')[1]) n.scrollTop = n.scrollHeight - was.top;          // older ones came in above: hold still
    was.k = k; was.h = h;
  }
}
addEventListener('resize', () => requestAnimationFrame(stick));

/* ---------- notifications ---------- */
export function notesList(k = 'x') {
  const L = notices();
  if (!L.length) return empty({ icon: 'bell', title: 'All quiet', text: 'Updates, messages and announcements are kept here.' });
  return html`<div class="feed" ${flow(k)} data-g="${k}" data-dir="y">${L.map((n) => html`<button class="ev note ${n.seen ? '' : 'new'} sev-${n.sev || 'none'}" ${at(k + ':' + n.id, 'reopen:' + n.id)}><span class="evi">${ico(noteIcon(n.icon))}</span><span class="tx"><b>${n.title}</b><small>${n.text}</small></span><time>${near(n.at)}</time></button>`)}</div>`;
}

/* ---------- the Social page ---------- */
export const TABS = () => [['activity', 'Activity'], ['messages', 'Messages', unreadChats()], ['friends', 'Friends', requests()], ['find', 'Find'], ['privacy', 'Privacy'], ...(P.ov?.admin ? [['reports', 'Reports']] : [])];
export function socialPage(shell) {
  const v = S.route.name === 'messages' ? 'messages' : S.route.arg || 'activity', out = !account.signedIn;
  const nav = tabs(TABS(), v, 'soc', 'soc');
  const main = v === 'activity' ? html`${out ? signedOut() : P.err && !P.ov ? failed(P.err) : ''}${feed(40, 'feed')}` : v === 'friends' ? friendsView() : v === 'find' ? findView() : v === 'privacy' ? (out ? signedOut() : privacyRows()) : v === 'reports' ? reportsView() : '';
  return { nav, v, main };
}
/* The camera and an opened snap */
export const camView = (l) => html`<div class="scrim deep"></div><section class="cam" aria-label="Take a snap"><header>${ib('close', 'Close', 'camx', 'shut:')}<span class="tx"><b>To ${l.user.display_name}</b><small>Opens once, then it’s gone${P.ov ? `. ${P.ov.snaps.active} of ${P.ov.snaps.max} unopened` : ''}</small></span></header>
  <div class="shotbox">${l.url ? html`<img src="${l.url}" alt="Your snap" data-key="shot">` : l.err ? empty({ icon: 'camera', title: 'No camera', text: l.err }) : html`<video data-key="vid" class="${l.facing === 'user' ? 'flip' : ''}" autoplay muted playsinline></video>${l.stream ? '' : wait('Starting the camera')}`}</div>
  <footer class="btns" data-g="cam" data-dir="x">${l.url ? html`<button class="btn main" ${at('camsend', 'camsend:', { first: true })}>${ico('send')}Send Snap</button><button class="btn" ${at('camagain', 'camagain:')}>Retake</button>` : l.err ? '' : html`<button class="btn main shoot" ${at('camshoot', 'camshoot:', { first: true, off: !l.stream })}>${ico('camera')}Take Snap</button>${l.multi ? html`<button class="btn" ${at('camflip', 'camflip:')}>Switch Camera</button>` : ''}`}<button class="btn quiet" ${at('camcancel', 'shut:')}>Cancel</button></footer></section>`;
export const snapView = (l) => html`<div class="scrim deep"></div><section class="cam"><header>${ib('close', 'Close', 'camx', 'shut:')}<span class="tx"><b>${l.user.display_name}</b><small>This snap closes for good when you leave</small></span></header>
  <div class="shotbox">${l.url ? html`<img src="${l.url}" alt="Snap from ${l.user.display_name}">` : l.err ? empty({ icon: 'image', title: 'Couldn’t open it', text: l.err }) : wait('Opening snap')}</div>
  <footer class="btns" data-g="cam" data-dir="x"><button class="btn main" ${at('snapx', 'shut:', { first: true })}>Close</button><button class="btn danger" ${at('snaprep', 'snapreport:')}>Report</button></footer></section>`;
