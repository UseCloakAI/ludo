/* The short answers: what's new, how many are waiting, what a feed of real events looks like. Nothing here is
   invented: every line is a message, a request, a friendship, a release or an announcement that happened. */
import { account } from '../account.js';
import * as disk from '../disk.js';
import { P, conversations, friends, online, requests, unreadChats } from './people.js';
import { notices, unseen } from './activity.js';
import { all, ago, span } from './titles.js';

export const unread = () => { const c = unreadChats(), r = requests(); return { chats: c, requests: r, social: c + r, notes: unseen() }; };
const said = (c) => (c.last.mine ? 'You: ' : '') + (c.last.snap ? 'Snap' : c.last.body);

// Home's strip in Console: at most n, most pressing first
export function briefs(n) {
  const L = [];
  if (!account.signedIn) L.push({ id: 'signin', icon: 'user', title: 'Sign in', text: 'Friends, messages and saves on every device', act: 'me:' });
  for (const f of P.fr?.incoming || []) L.push({ id: 'req:' + f.username, user: f, title: f.display_name, text: 'Wants to be friends', act: 'go:social/friends' });
  for (const c of conversations().filter((c) => c.unread)) L.push({ id: 'c:' + c.user.username, user: c.user, title: c.user.display_name, text: said(c), act: 'chat:' + c.user.username, n: c.unread });
  const on = online(); if (on.length) L.push({ id: 'online', icon: 'social', title: `${on.length} online`, text: on.map((f) => f.display_name).join(', '), act: 'dock:people' });
  for (const t of all()) if (t.release && t.here) L.push({ id: 'rel:' + t.id, icon: 'notes', title: `${t.name} ${t.version}`, text: t.release.title || 'Release notes', act: 'release:' + t.id });
  const m = disk.installed('ludo'); if (m?.release) L.push({ id: 'rel:ludo', icon: 'notes', title: `Ludo ${m.version}`, text: m.release.title || 'Release notes', act: 'release:ludo' });
  for (const x of notices()) if (x.act && !x.act.startsWith('release:') && !x.act.startsWith('chat:') && L.length < n) L.push({ id: 'x:' + x.id, icon: 'bell', title: x.title, text: x.text, act: 'reopen:' + x.id });
  return L.slice(0, n);
}

// The feed: everything with a date on it, newest first
export function events() {
  const L = [];
  for (const f of P.fr?.incoming || []) L.push({ id: 'req:' + f.username, at: +new Date(f.at), user: f, kind: 'request', title: f.display_name, text: 'wants to be friends' });
  for (const c of conversations()) L.push({ id: 'c:' + c.user.username, at: +new Date(c.last.at), user: c.user, kind: 'message', title: c.user.display_name, text: said(c), n: c.unread, act: 'chat:' + c.user.username });
  for (const f of friends()) if (f.at) L.push({ id: 'f:' + f.username, at: +new Date(f.at), user: f, kind: 'friend', title: f.display_name, text: 'You became friends', act: 'chat:' + f.username });
  const rel = (id, name, m, g) => m?.release?.date && L.push({ id: 'rel:' + id, at: +new Date(m.release.date + 'T12:00:00Z'), kind: 'release', title: `${name} ${m.version}`, text: m.release.title || (m.release.notes || [])[0] || '', act: 'release:' + id, g });
  for (const t of all()) { rel(t.id, t.name, t.far || t.here, t.g); if (t.last) L.push({ id: 'p:' + t.id, at: t.last, kind: 'played', title: t.name, text: t.seconds >= 60 ? `You’ve played ${span(t.seconds)} in total` : 'You opened this', act: 'go:game/' + t.id, g: t.g }); }
  rel('ludo', 'Ludo', disk.installed('ludo') || disk.remote('ludo'));
  for (const x of notices()) if (x.sev) L.push({ id: 'x:' + x.id, at: x.at, kind: 'news', sev: x.sev, title: x.title, text: x.text, act: 'reopen:' + x.id });
  return L.sort((a, b) => b.at - a.at);
}
export { ago };
