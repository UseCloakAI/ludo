/* Profile: the account's own page, opened from the avatar or Settings › Users and Accounts. A full-screen page
   like Social and the Store, with tabs (L1 / R1, or the top bar):
   - Overview: a hero (avatar, name, online, member since), stat tiles and recently played games (play time
     from src/playtime.js, synced through the `profile` action when signed in).
   - Friends:  players you've messaged both ways, online first. Opening one goes straight into the chat.
   - Account:  email, password, security questions, online status, announcements (admins), sign out, delete.
               Forms open as the account card (src/account.js, mode 'page') over this page and close back to it.
   Keys, controller and mouse: arrows move by layout (nearest item that way), Enter opens, Escape goes back.
   Light: one `profile` call per open (the last answer paints instantly next time), no timers. */
import { call, account, signOut } from './account.js';
import { playtime } from './playtime.js';

const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const hue = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
const initial = (u) => (u.display_name || u.username || '?').slice(0, 1).toUpperCase();
const BACK = '<button class="pg-back" data-back aria-label="Back"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>';
const I = (d) => `<svg viewBox="0 0 24 24">${d}</svg>`;
const ICO = {
  time: I('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  games: I('<path d="M7 7.5h10a4.5 4.5 0 0 1 4.3 3.2l1 3.9a2.6 2.6 0 0 1-4.5 2.3L15.6 15H8.4l-2.2 1.9a2.6 2.6 0 0 1-4.5-2.3l1-3.9A4.5 4.5 0 0 1 7 7.5z"/><path d="M7 10v3M5.5 11.5h3"/>'),
  friends: I('<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 20c.7-3.6 3.3-5.5 6.5-5.5s5.8 1.9 6.5 5.5"/><path d="M15.5 5.3a3.5 3.5 0 0 1 0 6.4M18 14.8c2 .8 3.2 2.5 3.6 5.2"/>'),
  chat: I('<path d="M5 5.5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8l-4.5 3.5v-3.5H5a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z"/>'),
  snap: I('<rect x="4" y="5" width="16" height="14" rx="3"/><circle cx="9.5" cy="10" r="1.6"/><path d="M5 17l4.5-4.5 3 3 2.5-2.5L20 18"/>'),
  cloud: I('<path d="M7 18.5h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.6 9.6 4.5 4.5 0 0 0 7 18.5z"/>'),
  mail: I('<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="M3.5 6.5l8.5 6.5 8.5-6.5"/>'),
  key: I('<circle cx="8" cy="14" r="4"/><path d="M11 11.5l7.5-7.5M15.5 7l2.5 2.5M13.5 9l2 2"/>'),
  shield: I('<path d="M12 3l7.5 3v5c0 5-3.2 8.5-7.5 10-4.3-1.5-7.5-5-7.5-10V6z"/><path d="M8.8 12l2.2 2.2 4.2-4.5"/>'),
  eye: I('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>'),
  horn: I('<path d="M4 10v4a1 1 0 0 0 1 1h2.5l7 4V5l-7 4H5a1 1 0 0 0-1 1z"/><path d="M17.5 9c1 .8 1.5 1.8 1.5 3s-.5 2.2-1.5 3"/>'),
  out: I('<path d="M14 4.5h4a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5h-4"/><path d="M10 8l-4 4 4 4M6 12h10"/>'),
  trash: I('<path d="M4.5 6.5h15M9.5 6.5V4.5h5v2M6.5 6.5l1 13h9l1-13"/>'),
  find: I('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5l5 5"/>'),
  user: I('<circle cx="12" cy="8.5" r="4"/><path d="M4.5 20c1-4 4-6 7.5-6s6.5 2 7.5 6"/>'),
};

const hm = (s) => {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return h ? `${h.toLocaleString()}h ${m}m` : m ? `${m}m` : s ? '<1m' : '0m';
};
const ago = (t) => {
  if (!t) return '';
  const s = (Date.now() - new Date(t)) / 1000;
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 7 * 86400) return `${Math.round(s / 86400)} d ago`;
  return new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' });
};

export function createProfile(ctx) {
  const { el, sfx, toast, paint, dialog, games } = ctx;
  const $$ = (s) => [...el.querySelectorAll(s)];
  const S = { open: false, view: 'overview', zone: 'top', top: 0, i: 0, data: null, err: '', loading: false, anim: true };
  const TABS = [{ id: 'overview', label: 'Overview' }, { id: 'friends', label: 'Friends' }, { id: 'account', label: 'Account' }];

  /* ---------- Data ---------- */
  async function load() {
    if (!account.signedIn) return;
    S.loading = true;
    try { S.data = await call('profile', {}, true); S.err = ''; }
    catch (e) {
      // a server without the `profile` action yet: friends from Social's conversations, no online status
      try {
        const o = await call('social', {}, true);
        const friends = o.conversations.map((c) => ({ username: c.user.username, display_name: c.user.display_name, online: false, last_seen: null }));
        S.data = { since: account.profile.created_at || null, prefs: { online: o.prefs.online !== false }, games: null, friends, partial: true,
          stats: { messages: '–', snaps: '–', saves: '–', friends: friends.length } };
        S.err = '';
      } catch (x) { S.err = e.message; }
    }
    S.loading = false;
  }
  // play time: the account's totals plus anything counted here that hasn't reached it yet (guests: this computer)
  function played() {
    const loc = playtime.local(), srv = S.data && S.data.games;
    const rows = srv ? srv.map((g) => ({ ...g, seconds: g.seconds + playtime.unsent(g.game) })) : loc;
    if (srv) loc.forEach((l) => { if (!rows.some((r) => r.game === l.game) && playtime.unsent(l.game)) rows.push({ ...l, seconds: playtime.unsent(l.game) }); });
    return rows.map((r) => ({ ...r, g: games.find((x) => x.id === r.game) })).filter((r) => r.g)
      .sort((a, b) => String(b.last_played || '').localeCompare(String(a.last_played || '')));
  }

  /* ---------- Build ---------- */
  const head = () => `<header class="top">${BACK}<nav class="tabs">${TABS.map((t, i) => `<button class="tab${t.id === S.view ? ' active' : ''}" data-top="${i}">${t.label}</button>`).join('')}</nav>
    <div class="status"><span class="pg-note pf-state${S.data ? ' on' : ''}"><i></i>${S.data ? (S.data.prefs.online ? 'Online' : 'Appearing offline') : S.err ? 'Offline' : 'Connecting…'}</span></div></header>`;
  function hero() {
    const p = account.profile, since = S.data && S.data.since ? new Date(S.data.since).toLocaleDateString([], { month: 'long', year: 'numeric' }) : '';
    return `<section class="pf-hero" style="--h:${hue(p.username)}">
      <div class="pf-av${S.data && S.data.prefs.online ? ' on' : ''}"><span>${esc(initial(p))}</span><i></i></div>
      <div class="pf-id"><h1>${esc(p.display_name)}</h1>
        <p>@${esc(p.username)}${since ? ` <span class="pf-sep"></span> Member since ${esc(since)}` : ''}${p.admin ? ' <span class="pf-badge">Admin</span>' : ''}</p></div></section>`;
  }
  const stat = (ico, v, label, i) => `<div class="pf-stat" style="--i:${i}"><span class="si">${ICO[ico]}</span><b>${v}</b><small>${label}</small></div>`;
  function overviewHtml() {
    const d = S.data, st = d ? d.stats : null, rows = played(), dash = S.loading && !d ? '…' : '–';
    const total = rows.reduce((n, r) => n + r.seconds, 0);
    return `<div class="pf-stats">
        ${stat('time', rows.length || d ? hm(total) : dash, 'Played', 0)}
        ${stat('games', rows.length, rows.length === 1 ? 'Game played' : 'Games played', 1)}
        ${stat('friends', st ? st.friends : dash, st && st.friends === 1 ? 'Friend' : 'Friends', 2)}
        ${stat('chat', st ? st.messages.toLocaleString() : dash, 'Messages sent', 3)}
        ${stat('snap', st ? st.snaps : dash, 'Snaps sent', 4)}
        ${stat('cloud', st ? st.saves : dash, 'Cloud saves', 5)}</div>
      <h3 class="pf-sub">Recently played</h3>
      <div class="pf-games">${rows.length ? rows.map((r, i) => `<div class="pf-item pf-game" data-g="${esc(r.game)}" style="--i:${i + 3};--a:${r.g.hue[0]};--b:${r.g.hue[1]}">
          <span class="pf-gart">${r.g.icon ? `<img src="${esc(r.g.icon)}" alt="">` : ''}</span>
          <span class="lab"><b>${esc(r.g.title)}</b><small>${hm(r.seconds)} played${r.plays ? ` · ${r.plays} ${r.plays === 1 ? 'session' : 'sessions'}` : ''}${r.last_played ? ` · Last played ${esc(ago(r.last_played))}` : ''}</small></span>
          <span class="pf-go">Open</span></div>`).join('')
        : '<div class="pf-hint">Nothing played yet. Your play time shows up here once you start a game.</div>'}</div>`;
  }
  function friendsHtml() {
    const d = S.data;
    if (!d) return `<div class="pf-hint">${esc(S.err || 'Loading friends…')}</div>`;
    const on = d.friends.filter((f) => f.online).length;
    return `<h3 class="pf-sub">${d.friends.length ? `${d.partial ? '' : `${on} online <span class="pf-sep"></span> `}${d.friends.length} ${d.friends.length === 1 ? 'friend' : 'friends'}` : 'Friends'}</h3>
      <div class="pf-friends">${d.friends.map((f, i) => `<div class="pf-item pf-friend${f.online ? ' on' : ''}" data-u="${esc(f.username)}" style="--i:${i};--h:${hue(f.username)}">
          <span class="pf-fav"><span>${esc(initial(f))}</span><i></i></span>
          <span class="lab"><b>${esc(f.display_name)}</b><small>${f.online ? 'Online' : f.last_seen ? `Last online ${esc(ago(f.last_seen))}` : `@${esc(f.username)}`}</small></span></div>`).join('')}
        <div class="pf-item pf-friend pf-add" data-find style="--i:${d.friends.length}"><span class="pf-fav">${ICO.find}</span><span class="lab"><b>Find players</b><small>Search by username in Social</small></span></div></div>
      ${d.friends.length ? '' : '<div class="pf-hint">No friends yet. Find a player in Social and send them a friend request: once they accept, they show up here.</div>'}`;
  }
  const row = (id, ico, label, sub, val, cls = '') => `<div class="pf-item set-item pf-opt${cls}" data-o="${id}"><span class="si">${ICO[ico]}</span><span class="lab"><b>${label}</b>${sub ? `<small>${sub}</small>` : ''}</span><span class="pf-val">${val}</span></div>`;
  function accountHtml() {
    const p = account.profile, online = S.data ? S.data.prefs.online : true;
    return `<div class="pf-opts">
      ${p.has_email ? '' : '<div class="pf-tip"><b>Add an email.</b> It’s the easiest way back in if you forget your password.</div>'}
      ${row('email', 'mail', 'Email', 'Only used to get you back in. Never shown to anyone.', p.email ? esc(p.email) : 'Not added')}
      ${row('password', 'key', 'Password', '', 'Change')}
      ${row('questions', 'shield', 'Security Questions', 'A second way back in if you lose your password.', p.questions.length ? `${p.questions.length} set` : 'Not set')}
      ${S.data && S.data.partial ? '' : row('online', 'eye', 'Show when I’m online', 'Friends see a green dot when you’re on Ludo.', S.data ? (online ? 'On' : 'Off') : '…')}
      ${p.admin ? row('announce', 'horn', 'Announcements', 'Send a notice to every Ludo player.', 'Admin') : ''}
      ${row('signout', 'out', 'Sign Out', 'Games and saves on this computer stay.', '')}
      ${row('delete', 'trash', 'Delete Account', 'Your account, friends and messages go for good.', '', ' pf-danger')}</div>`;
  }
  function signedOutHtml() {
    return `<div class="so-empty pf-out"><span class="so-big">${ICO.user}</span><h2>You’re playing as a guest</h2>
      <p>Sign in to see your profile, play time across computers, and friends.</p><button class="btn primary pf-signin">Sign In</button></div>`;
  }

  function build() {
    if (!S.open) return;
    el.dataset.view = S.view;
    if (!account.signedIn) {
      S.zone = 'signin';
      el.innerHTML = `<header class="top">${BACK}<nav class="tabs"><span class="tab active">Profile</span></nav></header>${signedOutHtml()}`;
      el.querySelector('.pf-signin').addEventListener('click', () => ctx.signIn());
      el.querySelector('[data-back]')?.addEventListener('click', (e) => { e.stopPropagation(); sfx.back(); close(); });
      return paint();
    }
    const body = S.view === 'friends' ? friendsHtml() : S.view === 'account' ? accountHtml() : overviewHtml();
    el.innerHTML = head() + `<div class="pf-scroll"><div class="pf-wrap${S.anim ? ' pf-anim' : ''}">${hero()}<div class="pf-body">${body}</div></div></div>`;
    S.anim = false;
    el.querySelector('[data-back]')?.addEventListener('click', (e) => { e.stopPropagation(); sfx.back(); close(); });
    $$('[data-top]').forEach((b) => b.addEventListener('click', () => switchTab(TABS[+b.dataset.top].id)));
    $$('.pf-item').forEach((n, i) => n.addEventListener('click', () => { S.zone = 'list'; S.i = i; paint(); press(); }));
    fixZone(); paint(); reveal();
  }
  const items = () => $$('.pf-item');
  function fixZone() {
    if (S.zone === 'list' && !items().length) S.zone = 'top';
    S.i = Math.max(0, Math.min(S.i, items().length - 1));
  }

  /* ---------- Actions ---------- */
  async function press() {
    const n = items()[S.i]; if (!n) return;
    sfx.select();
    if (n.dataset.g) { const g = games.find((x) => x.id === n.dataset.g); if (g) { close(true); ctx.openStore(g); } return; }
    if (n.dataset.find != null) { close(true); return ctx.openSocial('find'); }
    if (n.dataset.u) { close(true); return ctx.openSocial('chats', n.dataset.u); }
    const o = n.dataset.o;
    if (o === 'online') {
      try { const r = await call('social-prefs', { online: !S.data.prefs.online }, true); S.data.prefs.online = r.prefs.online; toast(r.prefs.online ? 'Friends can see when you’re online' : 'You’ll appear offline'); }
      catch (e) { toast(e.message); }
      return build();
    }
    if (o === 'signout') return dialog({ title: 'Sign out of Ludo?', text: 'Games and saves on this computer stay.', buttons: [{ label: 'Sign Out', run: () => { signOut(); toast('Signed out'); close(); } }, { label: 'Cancel' }] });
    if (o) { await ctx.form(o); if (S.open) { if (!account.signedIn) return close(); build(); } }
  }

  /* ---------- Focus ---------- */
  function focused() {
    if (!S.open) return null;
    if (S.zone === 'signin') return el.querySelector('.pf-signin');
    if (S.zone === 'top') return $$('[data-top]')[S.top];
    return items()[S.i] || null;
  }
  function reveal() { const f = focused(); if (f && S.zone === 'list') f.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  // the nearest item in a direction (lists and grids alike)
  function near(dx, dy) {
    const all = items(), cur = all[S.i]; if (!cur) return -1;
    const a = cur.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let best = -1, bd = Infinity;
    all.forEach((n, i) => {
      if (i === S.i) return;
      const r = n.getBoundingClientRect(), x = r.left + r.width / 2 - ax, y = r.top + r.height / 2 - ay;
      const along = dx ? x * dx : y * dy, across = dx ? Math.abs(y) : Math.abs(x);
      if (along < 4) return;
      const d = along + across * 2.5;
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }
  function switchTab(id) {
    if (id === S.view) return;
    sfx.tab(); S.view = id; S.top = TABS.findIndex((t) => t.id === id); S.i = 0; S.anim = true;
    S.zone = 'top';
    build();
  }

  /* ---------- Keys (keyboard and controller) ---------- */
  function key(k, mv) {
    const dx = k === 'ArrowRight' ? 1 : k === 'ArrowLeft' ? -1 : 0, dy = k === 'ArrowDown' ? 1 : k === 'ArrowUp' ? -1 : 0;
    const enter = k === 'Enter' || k === ' ';
    const moved = (x, y, section) => { mv.dir(x, y); section ? sfx.section(y || x) : sfx.move(x || y); reveal(); return true; };
    if (k === 'Escape' || k === 'Backspace') { back(); return true; }
    if (S.zone === 'signin') { if (enter) { sfx.select(); ctx.signIn(); return true; } return dx || dy ? mv.bump(dx, dy) : false; }
    if (k === 'TabPrev' || k === 'TabNext') {
      const i = TABS.findIndex((t) => t.id === S.view) + (k === 'TabNext' ? 1 : -1);
      if (i < 0 || i >= TABS.length) return mv.bump(k === 'TabNext' ? 1 : -1, 0);
      switchTab(TABS[i].id); return true;
    }
    if (S.zone === 'top') {
      if (enter) { switchTab(TABS[S.top].id); if (items().length) { S.zone = 'list'; S.i = 0; paint(); } return true; }
      if (dx) { const j = S.top + dx; if (j < 0 || j >= TABS.length) return mv.bump(dx, 0); S.top = j; return moved(dx, 0); }
      if (dy > 0) {
        if (S.top !== TABS.findIndex((t) => t.id === S.view)) switchTab(TABS[S.top].id);
        if (!items().length) return mv.bump(0, 1);
        S.zone = 'list'; S.i = 0; return moved(0, 1, true);
      }
      return dy ? mv.bump(0, dy) : false;
    }
    if (enter) { press(); return true; }
    if (dx || dy) {
      const j = near(dx, dy);
      if (j < 0) { if (dy < 0) { S.zone = 'top'; S.top = TABS.findIndex((t) => t.id === S.view); return moved(0, -1, true); } return mv.bump(dx, dy); }
      S.i = j; return moved(dx, dy);
    }
    return false;
  }
  function back() {
    if (S.zone === 'list') { sfx.back(); S.zone = 'top'; S.top = TABS.findIndex((t) => t.id === S.view); paint(); return; }
    sfx.back(); close();
  }

  /* ---------- Open / close ---------- */
  function open(view = 'overview') {
    S.open = true; S.view = view; S.top = TABS.findIndex((t) => t.id === view); S.zone = 'top'; S.i = 0; S.anim = true;
    el.classList.add('on'); document.body.classList.add('inprofile');
    ctx.backdrop && ctx.backdrop(null);
    build();
    if (account.signedIn) load().then(() => {
      if (!S.open) return;
      const z = S.zone, i = S.i; build(); S.zone = z; S.i = i; fixZone(); paint();
      if (!S.data) return;
      // count up the stat numbers once they land
      $$('.pf-stat b').forEach((b) => b.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.22,.61,.36,1)' }));
    });
  }
  // quiet: handing over to another page (Store, Social) without the home screen coming back in between
  function close(quiet) {
    if (!S.open) return;
    S.open = false;
    el.classList.remove('on'); document.body.classList.remove('inprofile');
    document.activeElement?.blur?.();
    setTimeout(() => { if (!S.open) el.innerHTML = ''; }, 400);
    if (!quiet) ctx.closed();
  }
  account.onChange(() => { if (S.open && !account.signedIn && S.zone !== 'signin') build(); });
  return { open, close, key, focused, back, render: build, get isOpen() { return S.open; }, get typing() { return false; } };
}
