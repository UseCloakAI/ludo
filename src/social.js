/* Social: find players by username, chat one-to-one, and send disappearing snaps from the built-in camera.
   A full-screen page like the Store, with tabs (L1 / R1): Chats, Find, Privacy, and Reports for admins.
   - Chats:   conversations on the left; the open chat on the right with a compose bar (message, camera, •••).
              On a controller the message field opens an on-screen keyboard in the chat list's column, so the
              open chat keeps its full height; on a keyboard you just type.
              A real keyboard works alongside a controller: start typing anywhere in an open chat and it lands in
              the message, and Enter sends even while the on-screen keyboard is up (Find: Enter jumps to results).
   - Find:    username search (field + on-screen keyboard, results on the right). A result: Message / Block / Report.
   - Privacy: who can message you, whether you show up in search, and your blocked players.
   - Reports: admins only (the server checks too): open reports with Dismiss / Remove / Mute / Ban.
   Snaps open once: the server hands over the image and purges it; unopened ones expire after 7 days.
   A sender can have 3 unopened snaps out at once; images are JPEG, compressed in the browser (≤ 1600 px, < 10 MB).
   Everything is enforced by the `account` edge function (social.ts); this file only draws and asks.
   Light on idle: no timers while signed out; one nudge topic on the announcements socket; a slow unread poll.
   Smooth sends: a message (or snap) shows the moment you send it and is delivered in the background, one at a
   time in order. The line under your latest message goes Sending → Delivered → Read (the server nudges this
   chat when they read it); a failed send stays put, marked, and retries when pressed. Loading shows the Ludo
   mark and skeletons, and the real content fades in over them. Only new bubbles animate; rebuilds don't replay. */
import { call, callRaw, account } from './account.js';
import { listen } from './announce.js';

const SNAP_MAX = 10 * 1024 * 1024, SNAP_SIDE = 1600;
const FIND_ROWS = ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm_'];
const MSG_ROWS = ['1234567890', 'qwertyuiop', "asdfghjkl'", 'zxcvbnm,.?'];
const REASONS = [
  { id: 'bullying', label: 'Bullying or mean messages' },
  { id: 'inappropriate', label: 'Inappropriate pictures or words' },
  { id: 'scam', label: 'Asking for personal info or a scam' },
  { id: 'spam', label: 'Spam' },
  { id: 'other', label: 'Something else' },
];
const DM_OPTS = [
  { id: 'everyone', label: 'Everyone' },
  { id: 'known', label: 'Only players I’ve messaged' },
  { id: 'nobody', label: 'Nobody' },
];
const ICO = {
  search: '<svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5l5 5"/></svg>',
  cam: '<svg viewBox="0 0 24 24"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.8l1.4-2h4.6l1.4 2h1.8A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.5" r="3.4"/></svg>',
  chat: '<svg viewBox="0 0 24 24"><path d="M5 5.5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8l-4.5 3.5v-3.5H5a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z"/></svg>',
  snap: '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="14" rx="3"/><circle cx="9.5" cy="10" r="1.6"/><path d="M5 17l4.5-4.5 3 3 2.5-2.5L20 18"/></svg>',
};
const BACK = '<button class="pg-back" data-back aria-label="Back"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>';
const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const when = (t) => {
  const d = new Date(t), now = new Date();
  return d.toDateString() === now.toDateString() ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
};
const initial = (u) => (u.display_name || u.username || '?').slice(0, 1).toUpperCase();
const hue = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
const avatar = (u) => `<span class="so-av" style="--h:${hue(u.username)}">${esc(initial(u))}</span>`;
// The Ludo mark's two pieces (the pill and the D) hopping like counters: Social's loader
const mark = (sm) => `<span class="lmk${sm ? ' sm' : ''}" aria-hidden="true"><i class="a"></i><i class="b"></i></span>`;
const loading = (text) => `<div class="so-load" role="status">${mark()}<p>${esc(text)}</p></div>`;
const skelRows = (n = 6) => `<div class="so-list so-skel" aria-hidden="true">${Array.from({ length: n }, (_, i) =>
  `<div class="sk-row" style="--i:${i}"><span class="sk-av"></span><span class="sk-lines"><b style="width:${38 + (i * 23) % 40}%"></b><i></i></span></div>`).join('')}</div>`;
const SK_MSGS = [['theirs', 46], ['theirs', 30], ['mine', 38], ['theirs', 56], ['mine', 28], ['mine', 44]];
const skelMsgs = () => `<div class="so-msgs so-skel" aria-hidden="true">${SK_MSGS.map(([w, n], i) => `<span class="sk-m ${w}" style="--i:${i};width:${n}%"></span>`).join('')}</div>`;
const TICK = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const wait = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const keyOf = (m) => m.key || 'm' + m.id;
const FRIEND_TAG = { friends: ' · Friends', requested: ' · Request sent', incoming: ' · Wants to be friends' };

export function createSocial(ctx) {
  const { el, sfx, toast, paint, dialog } = ctx;
  const $$ = (s) => [...el.querySelectorAll(s)];
  const S = {
    open: false, view: 'chats', zone: 'list', top: 0,
    ov: null, loading: false, err: '',
    li: 0, cur: null, thread: null, mi: 0, ci: 0, kb: false, kr: 0, kc: 0, shift: false, draft: '',
    q: '', results: [], res: 0, searching: false,
    pi: 0, reports: [], ri: 0, ai: 0,
    fr: null, fi: 0, frLoading: false, fadeFr: false,
    cam: null, view_: null,
    fadeList: false, fadeThread: false, fadeRes: false, rloading: false,
  };
  // what's been drawn (so only new bubbles / status changes animate), and sends not yet confirmed by the server
  const shown = new Set(), stDrawn = new Map(), outbox = [];
  let localN = 0, chain = Promise.resolve(), listT = 0;
  const reqCount = () => (S.ov ? S.ov.requests || 0 : 0);
  // friend requests need the server that knows them (it adds `requests` to the overview); until then, no Friends tab
  const friendsOn = () => !!S.ov && S.ov.requests != null;
  const tabs = () => [{ id: 'chats', label: 'Chats' }, ...(friendsOn() ? [{ id: 'friends', label: 'Friends' + (reqCount() ? ` <i class="so-tabn">${reqCount()}</i>` : '') }] : []), { id: 'find', label: 'Find' }, { id: 'privacy', label: 'Privacy' }, ...(S.ov && S.ov.admin ? [{ id: 'reports', label: 'Reports' }] : [])];
  const convos = () => (S.ov ? S.ov.conversations : []);
  const busy = (p) => p.catch((e) => { toast(e.message || 'Something went wrong'); throw e; });

  /* ---------- Data ---------- */
  async function loadOverview() {
    if (!account.signedIn) return;
    S.loading = true;
    try { const first = !S.ov; S.ov = await call('social', {}, true); S.err = ''; if (first) S.fadeList = true; setReqs(S.ov.requests || 0); setBadge(S.ov.conversations.reduce((n, c) => n + c.unread, 0)); }
    catch (e) { S.err = e.message; }
    S.loading = false;
  }
  async function loadThread(username, quiet) {
    try {
      const t = await call('social-thread', { with: username }, true);
      if (S.cur !== username) return;
      const same = S.thread && S.thread.user.username === username;
      const keep = same && S.zone === 'msgs' ? S.thread.messages.length - S.mi : null;
      // sends still in flight (or just confirmed but not in this read yet) stay on screen, newest last
      const ids = new Set(t.messages.map((x) => x.id));
      outbox.filter((o) => o.to === username).forEach((o) => { if (o.id && ids.has(o.id)) outbox.splice(outbox.indexOf(o), 1); else t.messages.push(o); });
      if (!same) S.fadeThread = true;
      S.thread = t;
      if (keep != null) S.mi = Math.max(0, t.messages.length - keep);
      const c = convos().find((x) => x.user.username === username); if (c && c.unread) { c.unread = 0; setBadge(convos().reduce((n, x) => n + x.unread, 0)); }
    } catch (e) { if (!quiet) toast(e.message); }
  }
  async function loadFriends() {
    S.frLoading = true;
    try { const first = !S.fr; S.fr = await call('friends', {}, true); if (first) S.fadeFr = true; if (S.ov) S.ov.requests = S.fr.incoming.length; setReqs(S.fr.incoming.length); } catch (e) { if (!S.fr) toast(e.message); }
    S.frLoading = false;
  }
  async function refresh() {
    if (!S.open) return;
    await loadOverview();
    if (S.view === 'friends') await loadFriends();
    if (S.view === 'chats' && S.cur) await loadThread(S.cur, true);
    if (S.view === 'reports' && S.ov && S.ov.admin) await loadReports();
    rebuild();
  }
  async function loadReports() { S.rloading = true; try { S.reports = (await call('mod-reports', {}, true)).reports; } catch (e) { toast(e.message); } S.rloading = false; S.ri = Math.min(S.ri, Math.max(0, S.reports.length - 1)); }

  /* ---------- Unread badge, nudges, slow poll (only while signed in) ---------- */
  let unread = 0, reqN = 0, stopListen = null, pollT = 0, nudgeT = 0, who = null;
  // the Social badge counts unread messages and friend requests waiting for an answer
  function setBadge(n) { unread = n; ctx.badge && ctx.badge(unread + reqN); }
  function setReqs(n) { reqN = n; ctx.badge && ctx.badge(unread + reqN); }
  async function checkUnread(notifyNew) {
    if (!account.signedIn || document.hidden || !navigator.onLine) return;
    try {
      const r = await call('social-unread', {}, true);
      if (notifyNew && r.unread > unread && r.from && !S.open) ctx.notify && ctx.notify({ title: `Message from ${r.from}`, text: 'Open Social to read it.', open: () => open('chats'), action: 'to open Social' });
      else if (notifyNew && (r.requests || 0) > reqN && r.request_from && !S.open) ctx.notify && ctx.notify({ title: `Friend request from ${r.request_from}`, text: 'Open Social to accept or decline it.', open: () => open('friends'), action: 'to open Social' });
      setReqs(r.requests || 0); setBadge(r.unread);
    } catch (e) {}
  }
  function nudged(ev) {
    clearTimeout(nudgeT);
    nudgeT = setTimeout(() => { if (S.open) refresh(); else if (ev !== 'seen') checkUnread(true); }, 400 + Math.random() * 800);
  }
  function wire() {
    const id = account.signedIn && account.profile.id;
    if (id === who) return;
    who = id; if (stopListen) { stopListen(); stopListen = null; }
    outbox.length = 0; shown.clear(); stDrawn.clear();
    clearInterval(pollT); reqN = 0; setBadge(0); S.ov = null; S.fr = null; S.cur = null; S.thread = null;
    if (!id) return;
    stopListen = listen('ludo-dm-' + id, nudged);
    pollT = setInterval(() => checkUnread(true), 3 * 60e3);
    checkUnread(false);
  }
  // every account call fires onChange: only a different player (or signing in / out) matters here
  account.onChange(() => { const was = who; wire(); if (S.open && who !== was) { if (!account.signedIn) build(); else open(S.view); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && who) checkUnread(true); });
  setTimeout(wire, 1500);   // after start-up; nothing to do for guests

  /* ---------- Build ---------- */
  const head = () => `<header class="top">${BACK}<nav class="tabs">${tabs().map((t, i) => `<button class="tab${t.id === S.view ? ' active' : ''}" data-top="${i}">${t.label}</button>`).join('')}</nav>
    <div class="status">${S.ov && S.view === 'chats' ? `<span class="pg-note so-quota" title="Snaps waiting to be opened">${ICO.snap}${S.ov.snaps.active} of ${S.ov.snaps.max} snaps unopened</span>` : ''}</div></header>`;
  const keyboard = (rows, extra) => `<div class="sr-keys">${rows.map((r) => `<div class="sr-krow">${[...r].map((c) => `<button class="btn key" data-k="${esc(c)}">${esc(S.shift && /[a-z]/.test(c) ? c.toUpperCase() : c)}</button>`).join('')}</div>`).join('')}${extra}</div>`;

  function build() {
    if (!S.open) return;
    el.dataset.view = S.view;
    if (!account.signedIn) {
      S.zone = 'signin';
      el.innerHTML = `<header class="top">${BACK}<nav class="tabs"><span class="tab active">Social</span></nav></header>
        <div class="so-empty"><span class="so-big">${ICO.chat}</span><h2>Sign in to use Social</h2><p>Find friends by username, chat, and send snaps that disappear after they’re opened.</p>
        <button class="btn primary so-signin">Sign In</button></div>`;
      el.querySelector('.so-signin').addEventListener('click', () => ctx.account());
      wireCommon(); return paint();
    }
    let body = '';
    if (!S.ov) body = S.err ? `<div class="so-empty"><p>${esc(S.err)}</p></div>`
      : S.view === 'chats' ? `<div class="so-wrap">${skelRows()}<div class="so-pane">${loading('Loading your chats')}</div></div>` : loading('Loading Social');
    else if (S.view === 'chats') body = chatsHtml();
    else if (S.view === 'friends') body = friendsHtml();
    else if (S.view === 'find') body = findHtml();
    else if (S.view === 'privacy') body = privacyHtml();
    else if (S.view === 'reports') body = reportsHtml();
    el.innerHTML = head() + body + camHtml() + viewHtml();
    wireCommon();
    if (S.view === 'chats') wireChats();
    else if (S.view === 'friends') wireFriends();
    else if (S.view === 'find') wireFind();
    else if (S.view === 'privacy') wirePrivacy();
    else if (S.view === 'reports') wireReports();
    wireOverlays();
    fixZone();
    const box = el.querySelector('.so-msgs'); if (box) box.scrollTop = box.scrollHeight;
    S.fadeList = S.fadeThread = S.fadeFr = false;
    paint(); reveal();
  }
  // rebuild without knocking the caret out of the message field (nudges and deliveries land while you type)
  function rebuild() {
    if (!S.open) return;
    const inp = el.querySelector('.so-field input'), had = !!inp && document.activeElement === inp, pos = had ? inp.selectionStart : 0;
    build();
    const n = had && el.querySelector('.so-field input');
    if (n && !n.disabled) { n.focus({ preventScroll: true }); try { n.setSelectionRange(pos, pos); } catch (e) {} }
  }
  function wireCommon() {
    el.querySelector('[data-back]')?.addEventListener('click', () => { sfx.back(); close(); });
    $$('[data-top]').forEach((b) => b.addEventListener('click', () => switchTab(tabs()[+b.dataset.top].id)));
  }
  // keep the focus on something that exists after a rebuild
  function fixZone() {
    if (S.cam) return void (S.zone = 'cam');
    if (S.view_) return void (S.zone = 'view');
    if (!S.ov) return void (S.zone = 'top');
    if (S.view === 'chats') {
      if (S.zone === 'list' && !convos().length) S.zone = S.thread ? 'compose' : 'top';
      if (S.zone === 'msgs' && !(S.thread && S.thread.messages.length)) S.zone = 'compose';
      if ((S.zone === 'compose' || S.zone === 'keys') && !S.thread) S.zone = convos().length ? 'list' : 'top';
      if (S.kb && !canReply()) S.kb = false;   // muted or blocked while the keyboard was up
      if (S.zone === 'keys' && !S.kb) S.zone = 'compose';
      S.li = Math.min(S.li, Math.max(0, convos().length - 1));
      if (S.thread) S.mi = Math.min(S.mi, Math.max(0, S.thread.messages.length - 1));
    } else if (S.view === 'find') {
      if (!['top', 'field', 'keys', 'results'].includes(S.zone)) S.zone = 'keys';
      if (S.zone === 'results' && !S.results.length) S.zone = 'keys';
    } else if (S.view === 'friends') {
      const n = $$('.so-fr').length;
      if (S.zone !== 'top') S.zone = n ? 'fr' : 'top';
      S.fi = Math.min(S.fi, Math.max(0, n - 1));
    } else if (S.view === 'privacy') { S.zone = S.zone === 'top' ? 'top' : 'prv'; S.pi = Math.min(S.pi, $$('.so-prv').length - 1); }
    else if (S.view === 'reports') { if (!S.reports.length) S.zone = 'top'; else if (S.zone !== 'top' && S.zone !== 'ract') S.zone = 'rlist'; }
  }

  /* ---------- Chats ---------- */
  function chatsHtml() {
    const C = convos(), t = S.thread;
    const list = C.length ? C.map((c, i) => `<div class="set-item so-c${c.user.username === S.cur ? ' cur' : ''}" data-i="${i}">${avatar(c.user)}
        <span class="lab"><b>${esc(c.user.display_name)}</b><small>${c.last.mine ? 'You: ' : ''}${c.last.snap ? 'Snap' : esc(c.last.body)}</small></span>
        <span class="so-when">${when(c.last.at)}</span>${c.unread ? '<i class="so-dot"></i>' : ''}</div>`).join('')
      : `<div class="so-hint">No chats yet. Find players by username in <b>Find</b>.</div>`;
    let pane = `<div class="so-pane so-none${S.fadeList ? ' so-fade' : ''}"><span class="so-big">${ICO.snap}</span><p>Pick a chat, or find someone in <b>Find</b>.</p></div>`;
    if (!t && S.cur) {
      // opening a chat: its header right away, skeleton bubbles until the messages arrive
      const u = (C.find((c) => c.user.username === S.cur) || {}).user || S.results.find((r) => r.username === S.cur) || { username: S.cur, display_name: S.cur };
      pane = `<div class="so-pane"><div class="so-who">${avatar(u)}<span><b>${esc(u.display_name)}</b><small>@${esc(u.username)}</small></span></div>
        ${skelMsgs()}<div class="so-compose"><span class="sr-field so-field"></span></div></div>`;
    }
    if (t) {
      const M = t.messages, first = S.fadeThread;
      let last = -1; for (let i = M.length - 1; i >= 0; i--) if (M[i].mine) { last = i; break; }
      const msgs = M.map((m, i) => {
        const k = keyOf(m), back = M.length - 1 - i, fresh = !shown.has(k); shown.add(k);
        const anim = (first ? back < 10 : fresh) ? ` in" style="--d:${first ? Math.min(back, 9) * 35 : 0}ms` : '';
        const fx = m.state === 'sending' ? ' pending' : m.state === 'failed' ? ' failed' : '';
        if (m.snap) {
          const st = m.snap.state, lab = m.mine ? (m.state === 'failed' ? 'Not sent · Press to retry' : m.state === 'sending' || st === 'pending' ? 'Sending…'
            : st === 'viewed' ? 'Opened' : st === 'expired' ? 'Expired' : 'Delivered')
            : (st === 'sent' ? 'Press to open' : st === 'viewed' ? 'Opened' : 'Expired');
          return `<div class="so-m snap ${m.mine ? 'mine' : 'theirs'} ${st}${fx}${anim}" data-i="${i}">${ICO.snap}<span><b>Snap</b><small>${lab}</small></span></div>`;
        }
        return `<div class="so-m ${m.mine ? 'mine' : 'theirs'}${fx}${anim}" data-i="${i}">${esc(m.body)}<small>${when(m.at)}</small></div>` + status(m, k, i === last);
      }).join('') || `<div class="so-hint${first ? ' so-fade' : ''}">Say hi to ${esc(t.user.display_name)}.</div>`;
      const off = S.ov.muted || (!t.can_send && t.why);
      pane = `<div class="so-pane"><div class="so-who">${avatar(t.user)}<span><b>${esc(t.user.display_name)}</b><small>@${esc(t.user.username)}</small></span></div>
        <div class="so-msgs">${msgs}</div>
        ${off ? `<div class="so-off">${esc(off)}</div>` : ''}
        <div class="so-compose${off ? ' off' : ''}"><label class="sr-field so-field"><input type="text" maxlength="500" spellcheck="true" autocomplete="off" placeholder="${off ? '' : `Message ${esc(t.user.display_name)}`}" ${off ? 'disabled' : ''}></label>
          <button class="btn round so-cambtn" aria-label="Camera" title="Send a snap">${ICO.cam}</button><button class="btn round so-more" aria-label="More">•••</button></div>
      </div>`;
    }
    // the on-screen keyboard takes the chat list's column, so the messages and the field keep their full height
    const kb = S.kb && t && !S.ov.muted && t.can_send;
    const left = kb ? `<div class="so-kb">${keyboard(MSG_ROWS, `<div class="sr-krow"><button class="btn key mid" data-k="shift">${S.shift ? 'abc' : 'ABC'}</button><button class="btn key" data-k="!">!</button><button class="btn key wide" data-k=" ">Space</button><button class="btn key mid" data-k="del">Delete</button><button class="btn key mid send" data-k="send">Send</button></div>`)}<p class="so-kbhint">Got a keyboard? Just type. Enter sends.</p></div>`
      : `<div class="so-list${S.fadeList ? ' so-fade' : ''}">${list}</div>`;
    return `<div class="so-wrap${kb ? ' kbon' : ''}">${left}${pane}</div>`;
  }
  // the line under my latest message (and under any send that failed): Sending → Delivered → Read
  function status(m, k, latest) {
    if (!m.mine || !(latest || m.state === 'failed')) return '';
    const s = m.state === 'failed' ? 'failed' : m.state === 'sending' ? 'sending' : m.read ? 'read' : 'delivered';
    const fresh = stDrawn.get(k) !== s; stDrawn.set(k, s);
    const lab = s === 'failed' ? 'Not delivered · Press to retry' : s === 'sending' ? mark(true) + 'Sending' : TICK + (s === 'read' ? 'Read' : 'Delivered');
    return `<div class="so-st ${s}${fresh ? ' in' : ''}" role="status">${lab}</div>`;
  }
  function wireChats() {
    $$('.so-c').forEach((n) => n.addEventListener('click', () => { S.li = +n.dataset.i; openChat(convos()[S.li].user.username); }));
    $$('.so-m').forEach((n) => n.addEventListener('click', () => { S.zone = 'msgs'; S.mi = +n.dataset.i; pressMsg(); }));
    const inp = el.querySelector('.so-field input');
    if (inp) {
      inp.value = S.draft;
      inp.addEventListener('input', () => { S.draft = inp.value.slice(0, 500); });
      inp.addEventListener('focus', () => { S.zone = 'compose'; S.ci = 0; paint(); });
    }
    el.querySelector('.so-cambtn')?.addEventListener('click', () => { S.zone = 'compose'; S.ci = 1; openCam(); });
    el.querySelector('.so-more')?.addEventListener('click', () => { S.zone = 'compose'; S.ci = 2; chatMenu(); });
    $$('.so-kb .sr-krow').forEach((r, ri) => [...r.children].forEach((k, ci) => k.addEventListener('click', () => { S.zone = 'keys'; S.kr = ri; S.kc = ci; pressKey(k.dataset.k); })));
  }
  async function openChat(username, zone = 'compose') {
    sfx.select();
    if (S.cur !== username) { S.cur = username; S.thread = null; S.draft = ''; S.kb = false; }
    S.view = 'chats'; S.ci = 0;
    build();
    await loadThread(username);
    if (S.cur !== username) return;
    const i = convos().findIndex((c) => c.user.username === username); if (i >= 0) S.li = i;
    if (S.thread) S.zone = zone;
    build();
  }
  function setDraft(v) { S.draft = v.slice(0, 500); const inp = el.querySelector('.so-field input'); if (inp && inp.value !== S.draft) inp.value = S.draft; }
  function pressKey(k) {
    if (k === 'send') return send();
    sfx.select();
    if (k === 'shift') { S.shift = !S.shift; return build(); }
    if (k === 'del') return setDraft(S.draft.slice(0, -1));
    setDraft(S.draft + (S.shift && /[a-z]/.test(k) ? k.toUpperCase() : k));
    if (S.shift && /[a-z]/i.test(k)) { S.shift = false; build(); }   // one capital, like a phone keyboard
  }
  // Show it now, deliver it in the background. Sends go one at a time so they land in the order you wrote them.
  function send() {
    const body = S.draft.trim();
    if (!body || !S.thread) return sfx.bump && sfx.bump(0);
    sfx.select();
    post({ body, snap: null });
    S.draft = '';
    rebuild();
  }
  function post(fields) {
    const m = { key: 'l' + (++localN), mine: true, at: new Date().toISOString(), read: false, to: S.thread.user.username, ...fields };
    S.thread.messages.push(m); S.mi = S.thread.messages.length - 1;
    deliver(m);
    return m;
  }
  function deliver(m) {
    m.state = 'sending';
    if (!outbox.includes(m)) outbox.push(m);
    chain = chain.then(async () => {
      const t0 = performance.now();
      try {
        const msg = m.blob ? await uploadSnap(m) : (await call('social-send', { to: m.to, body: m.body }, true)).message;
        await wait(450 - (performance.now() - t0));   // long enough to read as "sending", never a flicker
        Object.assign(m, msg); m.state = null; m.blob = null; delete m.key; shown.add(keyOf(m));
      } catch (e) {
        await wait(300 - (performance.now() - t0));
        m.state = 'failed'; sfx.error && sfx.error(); toast(e.message || 'Couldn’t send that. Press it to try again.');
      }
      if (S.open && S.view === 'chats' && S.cur === m.to) rebuild();
      clearTimeout(listT); listT = setTimeout(() => S.open && loadOverview().then(rebuild), 600);   // chat list + snap quota
    }).catch((e) => console.error('social send', e));   // the queue keeps going whatever happens to one send
  }
  function retry(m) { sfx.select(); deliver(m); rebuild(); }
  function pressMsg() {
    const m = S.thread && S.thread.messages[S.mi]; if (!m) return;
    if (m.mine && m.state === 'failed') return retry(m);
    if (m.mine && m.state === 'sending') return;
    if (m.snap && !m.mine && m.snap.state === 'sent') return openSnap(m);
    if (m.mine) return sfx.bump && sfx.bump(0);
    sfx.select();
    dialog({ anchor: $$('.so-m')[S.mi], text: m.snap ? 'Snap' : 'Message', buttons: [{ label: 'Report Message', run: () => report(S.thread.user, m) }] });
  }
  function chatMenu() {
    const u = S.thread && S.thread.user; if (!u) return;
    sfx.select();
    dialog({ anchor: el.querySelector('.so-more'), text: '@' + u.username, buttons: [
      ...(S.thread.blocked || !friendsOn() ? [] : friendButtons(u, S.thread.friend).filter((b) => b.label !== 'Message')),
      { label: S.thread.blocked ? `Unblock ${u.display_name}` : `Block ${u.display_name}`, run: () => block(u, !S.thread.blocked) },
      { label: `Report ${u.display_name}`, run: () => report(u) },
    ] });
  }

  /* ---------- Block / report ---------- */
  async function block(u, on) {
    if (on) return dialog({ title: `Block ${u.display_name}?`, text: 'They won’t be able to message you or send you snaps, and you won’t show up when they search. They aren’t told.',
      buttons: [{ label: 'Block', run: () => doBlock(u, true) }, { label: 'Cancel' }] });
    doBlock(u, false);
  }
  async function doBlock(u, on) {
    try { await busy(call('social-block', { user: u.username, on }, true)); } catch (e) { return; }
    toast(on ? `Blocked ${u.display_name}` : `Unblocked ${u.display_name}`);
    if (on && S.cur === u.username) { S.cur = null; S.thread = null; S.zone = 'list'; }
    S.results.forEach((r) => { if (r.username === u.username) { r.blocked = on; if (on) r.friend = null; } });   // blocking ends a friendship
    refresh();
  }
  function report(u, m) {
    dialog({ anchor: S.view_ ? el.querySelector('.so-view .btn:last-child') : (focused() || el), text: `Why are you reporting ${u.display_name}?`, buttons: REASONS.map((r) => ({ label: r.label, run: () => {
      dialog({ title: 'Send this report?', text: `Ludo’s moderators will look at it. ${u.display_name} isn’t told who reported them. If anyone makes you feel unsafe, tell a parent or an adult you trust.`,
        buttons: [
          { label: 'Report and Block', run: () => sendReport(u, m, r.id, true) },
          { label: 'Report Only', run: () => sendReport(u, m, r.id, false) },
          { label: 'Cancel' },
        ] });
    } })) });
  }
  async function sendReport(u, m, reason, andBlock) {
    try { await busy(call('social-report', { user: u.username, message: m ? m.id : null, reason }, true)); } catch (e) { return; }
    toast('Thanks. Your report was sent.');
    if (andBlock) { if (S.view_) closeView(); doBlock(u, true); }
  }

  /* ---------- Friends: requests you send, which the other player accepts or declines ---------- */
  const ago = (t) => { const m = (Date.now() - new Date(t)) / 60e3; return m < 2 ? 'just now' : m < 60 ? `${Math.floor(m)} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : when(t); };
  function friendsHtml() {
    const F = S.fr;
    if (!F) return `<div class="so-prv-wrap">${skelRows(5)}</div>`;
    const row = (u, k, sub, val) => `<div class="set-item so-fr" data-k="${k}" data-u="${esc(u.username)}">${avatar(u)}<span class="lab"><b>${esc(u.display_name)}</b><small>${sub}</small></span>${val ? `<span class="so-val">${val}</span>` : ''}</div>`;
    const seen = (u) => u.online ? '<i class="so-on"></i>Online' : u.last_seen ? `Seen ${ago(u.last_seen)}` : `@${esc(u.username)}`;
    return `<div class="so-prv-wrap${S.fadeFr ? ' so-fade' : ''}">
      ${F.incoming.length ? `<h3 class="so-sub">Friend requests</h3>${F.incoming.map((u) => row(u, 'in', `@${esc(u.username)} · ${ago(u.at)}`, 'Accept or decline')).join('')}` : ''}
      <h3 class="so-sub">Friends</h3>
      ${F.friends.length ? F.friends.map((u) => row(u, 'friend', seen(u), '')).join('')
        : '<div class="so-hint">No friends yet. Find players in <b>Find</b> and send a friend request. You’re friends once they accept.</div>'}
      ${F.outgoing.length ? `<h3 class="so-sub">Sent requests</h3>${F.outgoing.map((u) => row(u, 'out', `@${esc(u.username)} · ${ago(u.at)}`, 'Requested')).join('')}` : ''}</div>`;
  }
  function wireFriends() { $$('.so-fr').forEach((n, i) => n.addEventListener('click', () => { S.zone = 'fr'; S.fi = i; pressFr(); })); }
  function pressFr() {
    const n = $$('.so-fr')[S.fi]; if (!n || !S.fr) return;
    const k = n.dataset.k, list = k === 'in' ? S.fr.incoming : k === 'out' ? S.fr.outgoing : S.fr.friends;
    const u = list.find((x) => x.username === n.dataset.u); if (!u) return;
    sfx.select();
    friendMenu(u, k === 'in' ? 'incoming' : k === 'out' ? 'requested' : 'friends', n.querySelector('.so-val') || n);
  }
  // what you can do about a player, by where the two of you stand
  function friendButtons(u, state) {
    if (state === 'friends') return [{ label: 'Message', run: () => openChat(u.username) }, { label: 'Remove Friend', run: () => unfriend(u) }];
    if (state === 'requested') return [{ label: 'Cancel Request', run: () => friendAct('friend-remove', u, {}, `Request to ${u.display_name} cancelled`) }];
    if (state === 'incoming') return [
      { label: 'Accept', run: () => friendAct('friend-respond', u, { accept: true }, `You and ${u.display_name} are friends`) },
      { label: 'Decline', run: () => friendAct('friend-respond', u, { accept: false }, 'Request declined') },
    ];
    return [{ label: 'Add Friend', run: () => friendAct('friend-request', u, {}, null) }];
  }
  function friendMenu(u, state, anchor) {
    const text = state === 'incoming' ? `${u.display_name} wants to be friends` : '@' + u.username;
    dialog({ anchor, text, buttons: [...friendButtons(u, state), ...(state === 'incoming' ? [{ label: 'Block', run: () => block(u, true) }] : [])] });
  }
  function unfriend(u) {
    dialog({ title: `Remove ${u.display_name} as a friend?`, text: 'They aren’t told. You can still chat if your settings allow it, and either of you can send a new request.',
      buttons: [{ label: 'Remove', run: () => friendAct('friend-remove', u, {}, `Removed ${u.display_name}`) }, { label: 'Cancel' }] });
  }
  async function friendAct(action, u, extra, done) {
    let r; try { r = await busy(call(action, { user: u.username, ...extra }, true)); } catch (e) { return; }
    const st = r.state || null;
    toast(done || (st === 'friends' ? `You and ${u.display_name} are friends` : `Friend request sent to ${u.display_name}`));
    S.results.forEach((x) => { if (x.username === u.username) x.friend = st; });
    if (S.thread && S.thread.user.username === u.username) S.thread.friend = st;
    await loadFriends();
    if (S.view === 'find') patchFind(); else build();
  }

  /* ---------- Find ---------- */
  function findHtml() {
    const head = S.q.trim().length < 2 ? 'Type at least 2 letters of a username' : S.searching ? `Searching${mark(true)}` : S.results.length ? `Players matching “${esc(S.q.trim())}”` : `No players matching “${esc(S.q.trim())}”`;
    return `<div class="sr-wrap"><div class="sr-left"><label class="sr-field">${ICO.search}<input type="text" maxlength="16" spellcheck="false" autocomplete="off" placeholder="Search usernames" aria-label="Search usernames"></label>
      ${keyboard(FIND_ROWS, '<div class="sr-krow"><button class="btn key mid" data-k="del">Delete</button><button class="btn key mid" data-k="clear">Clear</button></div>')}</div>
      <div class="sr-right"><h3 class="sr-head">${head}</h3><div class="sr-res${S.fadeRes ? ' so-fade' : ''}">${S.results.map((r, i) => `<div class="set-item sr-item" data-i="${i}">${avatar(r)}<span class="lab"><b>${esc(r.display_name)}</b><small>@${esc(r.username)}${r.blocked ? ' · Blocked' : FRIEND_TAG[r.friend] || ''}</small></span></div>`).join('')}</div></div></div>`;
  }
  function wireFind() {
    const inp = el.querySelector('.sr-field input');
    inp.value = S.q;
    inp.addEventListener('input', () => { S.q = inp.value.slice(0, 16); search(); });
    inp.addEventListener('focus', () => { S.zone = 'field'; paint(); });
    $$('.sr-krow').forEach((r, ri) => [...r.children].forEach((k, ci) => k.addEventListener('click', () => { S.zone = 'keys'; S.kr = ri; S.kc = ci; findKey(k.dataset.k); })));
    $$('.sr-item').forEach((n) => n.addEventListener('click', () => { S.zone = 'results'; S.res = +n.dataset.i; pressResult(); }));
  }
  let searchT = 0, searchN = 0;
  function search() {
    clearTimeout(searchT);
    const q = S.q.trim();
    if (q.length < 2) { S.results = []; S.searching = false; return patchFind(); }
    S.searching = true; patchFind();
    const n = ++searchN;
    searchT = setTimeout(async () => {
      try { const r = await call('social-search', { q }, true); if (n === searchN) S.results = r.results; }
      catch (e) { if (n === searchN) { S.results = []; toast(e.message); } }
      if (n === searchN) { S.searching = false; S.res = 0; S.fadeRes = true; patchFind(); S.fadeRes = false; }
    }, 350);
  }
  // results only: the field and keyboard stay put while typing
  function patchFind() {
    if (!S.open || S.view !== 'find') return;
    const tmp = document.createElement('div'); tmp.innerHTML = findHtml();
    el.querySelector('.sr-right').replaceWith(tmp.querySelector('.sr-right'));
    $$('.sr-item').forEach((n) => n.addEventListener('click', () => { S.zone = 'results'; S.res = +n.dataset.i; pressResult(); }));
    fixZone(); paint();
  }
  function findKey(k) {
    sfx.select();
    S.q = k === 'del' ? S.q.slice(0, -1) : k === 'clear' ? '' : (S.q + k).slice(0, 16);
    const inp = el.querySelector('.sr-field input'); if (inp) inp.value = S.q;
    search();
  }
  function pressResult() {
    const r = S.results[S.res]; if (!r) return;
    sfx.select();
    dialog({ anchor: $$('.sr-item')[S.res], text: '@' + r.username, buttons: [
      ...(r.blocked ? [] : [{ label: 'Message', run: () => openChat(r.username) }]),
      ...(r.blocked || !friendsOn() ? [] : friendButtons(r, r.friend).filter((b) => b.label !== 'Message')),
      { label: r.blocked ? 'Unblock' : 'Block', run: () => block(r, !r.blocked) },
      { label: 'Report', run: () => report(r) },
    ] });
  }

  /* ---------- Privacy ---------- */
  function privacyHtml() {
    const p = S.ov.prefs, B = S.ov.blocked;
    return `<div class="so-prv-wrap">
      <div class="set-item so-prv" data-p="dm"><span class="lab"><b>Who can message you</b><small>Who can start a chat or send you snaps.</small></span><span class="so-val">${DM_OPTS.find((o) => o.id === p.dm).label}</span></div>
      <div class="set-item so-prv" data-p="find"><span class="lab"><b>Show me in search</b><small>Players can find you by your username.</small></span><span class="so-val">${p.find ? 'On' : 'Off'}</span></div>
      <div class="set-item so-prv" data-p="online"><span class="lab"><b>Show when I’m online</b><small>Friends see a green dot on your profile when you’re on Ludo.</small></span><span class="so-val">${p.online !== false ? 'On' : 'Off'}</span></div>
      <h3 class="so-sub">Blocked players</h3>
      ${B.length ? B.map((u) => `<div class="set-item so-prv" data-u="${esc(u.username)}">${avatar(u)}<span class="lab"><b>${esc(u.display_name)}</b><small>@${esc(u.username)}</small></span><span class="so-val">Unblock</span></div>`).join('') : '<div class="so-hint">You haven’t blocked anyone.</div>'}
      ${S.ov.muted ? `<div class="so-off">${esc(S.ov.muted)}</div>` : ''}</div>`;
  }
  function wirePrivacy() { $$('.so-prv').forEach((n, i) => n.addEventListener('click', () => { S.zone = 'prv'; S.pi = i; pressPrv(); })); }
  async function pressPrv() {
    const n = $$('.so-prv')[S.pi]; if (!n) return;
    sfx.select();
    if (n.dataset.p === 'dm') {
      return dialog({ anchor: n.querySelector('.so-val'), text: 'Who can message you', buttons: DM_OPTS.map((o) => ({ label: o.label, run: () => setPref({ dm: o.id }) })) });
    }
    if (n.dataset.p === 'find') return setPref({ find: !S.ov.prefs.find });
    if (n.dataset.p === 'online') return setPref({ online: S.ov.prefs.online === false });
    const u = S.ov.blocked.find((x) => x.username === n.dataset.u); if (u) doBlock(u, false);
  }
  async function setPref(p) { try { S.ov.prefs = (await busy(call('social-prefs', p, true))).prefs; build(); } catch (e) {} }

  /* ---------- Reports (admins; the server re-checks every call) ---------- */
  const ACTS = [
    { id: 'dismiss', label: 'Dismiss' }, { id: 'remove', label: 'Remove Message' }, { id: 'mute1', label: 'Mute 24 h' },
    { id: 'mute7', label: 'Mute 7 Days' }, { id: 'ban', label: 'Ban from Social' }, { id: 'unmute', label: 'Unmute' },
  ];
  function reportsHtml() {
    const R = S.reports, r = R[S.ri];
    if (S.rloading && !R.length) return `<div class="so-wrap">${skelRows(4)}<div class="so-pane">${loading('Loading reports')}</div></div>`;
    const list = R.length ? R.map((x, i) => `<div class="set-item so-r${i === S.ri ? ' cur' : ''}" data-i="${i}"><span class="lab"><b>@${esc(x.target)}</b><small>${esc(REASONS.find((q) => q.id === x.reason)?.label || x.reason)} · ${when(x.at)}</small></span>${x.target_reports > 1 ? `<span class="so-val">${x.target_reports} reports</span>` : ''}</div>`).join('')
      : '<div class="so-hint">No open reports.</div>';
    const acts = r ? ACTS.filter((a) => (a.id !== 'remove' || r.message) && (a.id !== 'unmute' || r.target_muted)) : [];
    const detail = r ? `<div class="so-pane so-rd"><h3>@${esc(r.target)}</h3>
      <p><small>Reported by @${esc(r.reporter)} · ${new Date(r.at).toLocaleString()}</small></p>
      <p><b>${esc(REASONS.find((q) => q.id === r.reason)?.label || r.reason)}</b>${r.note ? ` · ${esc(r.note)}` : ''}</p>
      ${r.message ? `<blockquote>${esc(r.message)}</blockquote>` : ''}${r.has_snap ? '<p class="so-snapnote">This report includes a snap.</p>' : ''}
      ${r.target_muted ? `<p class="so-off">Muted ${r.target_muted === 'infinity' ? 'permanently' : 'until ' + new Date(r.target_muted).toLocaleString()}</p>` : ''}
      <div class="so-acts">${r.has_snap ? '<button class="btn" data-a="snap">View Snap</button>' : ''}${acts.map((a) => `<button class="btn" data-a="${a.id}">${a.label}</button>`).join('')}</div></div>` : '';
    return `<div class="so-wrap"><div class="so-list">${list}</div>${detail}</div>`;
  }
  function wireReports() {
    $$('.so-r').forEach((n) => n.addEventListener('click', () => { S.zone = 'rlist'; S.ri = +n.dataset.i; S.ai = 0; build(); }));
    $$('.so-acts .btn').forEach((b, i) => b.addEventListener('click', () => { S.zone = 'ract'; S.ai = i; pressAct(); }));
  }
  async function pressAct() {
    const b = $$('.so-acts .btn')[S.ai], r = S.reports[S.ri]; if (!b || !r) return;
    sfx.select();
    if (b.dataset.a === 'snap') {
      try { const { url } = await busy(call('mod-snap', { id: r.id }, true)); if (url) ctx.lightbox([{ img: url, cap: `Snap from @${r.target}` }], 0, 'Reported snap'); } catch (e) {}
      return;
    }
    const go = async () => { try { S.reports = (await busy(call('mod-act', { id: r.id, act: b.dataset.a }, true))).reports; toast('Done'); } catch (e) {} S.ai = 0; S.zone = S.reports.length ? 'rlist' : 'top'; build(); };
    if (b.dataset.a === 'ban') return dialog({ title: `Ban @${r.target} from Social?`, text: 'They won’t be able to send messages or snaps until an admin unmutes them.', buttons: [{ label: 'Ban', run: go }, { label: 'Cancel' }] });
    go();
  }

  /* ---------- Camera ---------- */
  function camHtml() {
    const c = S.cam; if (!c) return '';
    const btns = c.err ? [{ a: 'cancel', l: 'Close' }] : c.shot ? [{ a: 'send', l: c.sending ? 'Sending…' : 'Send Snap' }, { a: 'retake', l: 'Retake' }, { a: 'cancel', l: 'Cancel' }]
      : [{ a: 'shoot', l: 'Take Snap' }, ...(c.multi ? [{ a: 'flip', l: 'Switch Camera' }] : []), { a: 'cancel', l: 'Cancel' }];
    return `<div class="so-cam"><div class="so-shot">${c.err ? `<p>${esc(c.err)}</p>` : c.shot ? `<img src="${c.shotUrl}" alt="">` : '<video autoplay playsinline muted></video>'}</div>
      <div class="so-cambar"><span class="so-to">To ${esc(S.thread.user.display_name)} · opens once, then it’s gone${S.ov ? ` · ${S.ov.snaps.active} of ${S.ov.snaps.max} unopened` : ''}</span>
      <div class="so-acts">${btns.map((b) => `<button class="btn${b.a === 'shoot' || b.a === 'send' ? ' primary' : ''}" data-c="${b.a}">${b.l}</button>`).join('')}</div></div></div>`;
  }
  function wireOverlays() {
    if (S.cam) {
      $$('[data-c]').forEach((b, i) => b.addEventListener('click', () => { S.zone = 'cam'; S.cb = i; pressCam(); }));
      const v = el.querySelector('.so-cam video'); if (v && S.cam.stream) { v.srcObject = S.cam.stream; v.classList.toggle('mirror', S.cam.facing === 'user'); }
    }
    if (S.view_) $$('[data-v]').forEach((b, i) => b.addEventListener('click', () => { S.zone = 'view'; S.vb = i; pressView(); }));
  }
  async function openCam() {
    if (!S.thread || !S.thread.can_send || (S.ov && S.ov.muted)) { sfx.bump && sfx.bump(0); return toast(S.ov?.muted || S.thread?.why || 'You can’t send a snap here'); }
    if (S.ov && S.ov.snaps.active >= S.ov.snaps.max) return toast(`You have ${S.ov.snaps.max} snaps nobody has opened yet. Wait until one is opened or expires.`);
    sfx.open && sfx.open();
    S.cam = { facing: 'user', stream: null, shot: null, multi: false }; S.cb = 0; S.zone = 'cam';
    build(); await startStream();
  }
  async function startStream() {
    const c = S.cam; if (!c) return;
    stopStream();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { c.err = 'This browser can’t use a camera.'; return build(); }
    try {
      c.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: c.facing, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      if (S.cam !== c) return stopStream(c.stream);
      const devs = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      c.multi = devs.filter((d) => d.kind === 'videoinput').length > 1;
      c.err = null;
    } catch (e) {
      c.err = e && e.name === 'NotAllowedError' ? 'Ludo needs permission to use your camera. Allow it in your browser’s site settings, then try again.' : 'Couldn’t start the camera.';
    }
    build();
  }
  function stopStream(s = S.cam && S.cam.stream) { if (s) s.getTracks().forEach((t) => t.stop()); if (S.cam && S.cam.stream === s) S.cam.stream = null; }
  function closeCam() { if (!S.cam) return; stopStream(); if (S.cam.shotUrl) URL.revokeObjectURL(S.cam.shotUrl); S.cam = null; S.zone = 'compose'; S.ci = 1; build(); }
  async function pressCam() {
    const b = $$('[data-c]')[S.cb]; if (!b || !S.cam) return;
    const a = b.dataset.c, c = S.cam;
    if (a === 'cancel') { sfx.back(); return closeCam(); }
    if (a === 'flip') { sfx.select(); c.facing = c.facing === 'user' ? 'environment' : 'user'; return startStream(); }
    if (a === 'retake') { sfx.select(); URL.revokeObjectURL(c.shotUrl); c.shot = null; S.cb = 0; return startStream(); }
    if (a === 'shoot') {
      const v = el.querySelector('.so-cam video'); if (!v || !v.videoWidth) return;
      sfx.select();
      const k = Math.min(1, SNAP_SIDE / Math.max(v.videoWidth, v.videoHeight));
      const cv = document.createElement('canvas'); cv.width = Math.round(v.videoWidth * k); cv.height = Math.round(v.videoHeight * k);
      const g = cv.getContext('2d');
      if (c.facing === 'user') { g.translate(cv.width, 0); g.scale(-1, 1); }   // what you saw is what they get
      g.drawImage(v, 0, 0, cv.width, cv.height);
      try { c.shot = await compress(cv); } catch (e) { return toast('Couldn’t take the snap'); }
      c.shotUrl = URL.createObjectURL(c.shot); stopStream(); S.cb = 0; return build();
    }
    if (a === 'send' && !c.sending && S.thread) {
      c.sending = true; sfx.select();
      post({ body: null, snap: { state: 'pending' }, blob: c.shot });
      closeCam();
    }
  }
  // JPEG, already ≤ 1600 px; if it's somehow over 10 MB, step quality then size down until it fits
  async function compress(cv) {
    let q = .82;
    for (let i = 0; i < 10; i++) {
      const b = await new Promise((r) => cv.toBlob(r, 'image/jpeg', q));
      if (b && b.size < SNAP_MAX) return b;
      if (q > .55) q -= .1;
      else { const s = document.createElement('canvas'); s.width = Math.round(cv.width * .75); s.height = Math.round(cv.height * .75); s.getContext('2d').drawImage(cv, 0, 0, s.width, s.height); cv = s; }
    }
    throw new Error('too big');
  }
  // a snap goes out like a message: its bubble shows now, the upload runs in the send queue
  async function uploadSnap(m) {
    const st = await call('snap-start', { to: m.to, bytes: m.blob.size }, true);
    try {
      const r = await fetch(st.upload, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg', 'x-upsert': 'false' }, body: m.blob });
      if (!r.ok) throw new Error('The snap didn’t upload. Try again.');
      return (await call('snap-done', { id: st.id }, true)).message;
    } catch (e) { call('snap-cancel', { id: st.id }, true).catch(() => {}); throw e; }
  }

  /* ---------- Snap viewer: opens once ---------- */
  function viewHtml() {
    const v = S.view_; if (!v) return '';
    return `<div class="so-view"><div class="so-shot">${v.url ? `<img class="so-fade" src="${v.url}" alt="Snap">` : v.err ? `<p>${esc(v.err)}</p>` : loading('Opening snap')}</div>
      <div class="so-cambar"><span class="so-to">From ${esc(v.from.display_name)} · this snap disappears when you close it</span>
      <div class="so-acts"><button class="btn primary" data-v="close">Close</button><button class="btn" data-v="report">Report</button></div></div></div>`;
  }
  async function openSnap(m) {
    sfx.open && sfx.open();
    S.view_ = { m, from: S.thread.user, url: null }; S.vb = 0; S.zone = 'view'; build();
    try {
      const r = await callRaw('snap-open', { id: m.snap.id });
      const b = await r.blob();
      if (!S.view_ || S.view_.m !== m) return;
      S.view_.url = URL.createObjectURL(b);
    } catch (e) { if (S.view_) S.view_.err = e.message; }
    m.snap.state = 'viewed';
    build();
  }
  function closeView() {
    const v = S.view_; if (!v) return;
    if (v.url) URL.revokeObjectURL(v.url);
    S.view_ = null; S.zone = 'msgs'; build(); loadOverview().then(() => S.open && build());
  }
  function pressView() {
    const b = $$('[data-v]')[S.vb]; if (!b) return;
    if (b.dataset.v === 'close') { sfx.back(); return closeView(); }
    sfx.select(); report(S.view_.from, S.view_.m);
  }

  /* ---------- Focus ---------- */
  function focused() {
    if (!S.open) return null;
    switch (S.zone) {
      case 'signin': return el.querySelector('.so-signin');
      case 'top': return $$('[data-top]')[S.top];
      case 'list': return $$('.so-c')[S.li];
      case 'msgs': return $$('.so-m')[S.mi];
      case 'compose': return [el.querySelector('.so-field'), el.querySelector('.so-cambtn'), el.querySelector('.so-more')][S.ci];
      case 'keys': { const r = $$('.sr-krow')[S.kr]; return r && r.children[S.kc]; }
      case 'field': return el.querySelector('.sr-field');
      case 'results': return $$('.sr-item')[S.res];
      case 'prv': return $$('.so-prv')[S.pi];
      case 'fr': return $$('.so-fr')[S.fi];
      case 'rlist': return $$('.so-r')[S.ri];
      case 'ract': return $$('.so-acts .btn')[S.ai];
      case 'cam': return $$('[data-c]')[S.cb];
      case 'view': return $$('[data-v]')[S.vb];
    }
    return null;
  }
  function reveal() { const f = focused(); if (f && (S.zone === 'msgs' || S.zone === 'list' || S.zone === 'rlist' || S.zone === 'prv' || S.zone === 'fr' || S.zone === 'results')) f.scrollIntoView({ block: 'nearest' }); }
  function nearKey(ri) {
    const cur = focused(), row = $$('.sr-krow')[ri]; if (!row) return 0;
    const cx = cur ? cur.offsetLeft + cur.offsetWidth / 2 : 0;
    let best = 0, bd = Infinity;
    [...row.children].forEach((k, i) => { const d = Math.abs(k.offsetLeft + k.offsetWidth / 2 - cx); if (d < bd) { bd = d; best = i; } });
    return best;
  }
  function switchTab(id) {
    if (id === S.view) return;
    sfx.tab(); S.view = id; S.top = tabs().findIndex((t) => t.id === id);
    S.zone = id === 'find' ? 'keys' : id === 'privacy' ? 'prv' : id === 'reports' ? 'rlist' : id === 'friends' ? 'fr' : (convos().length ? 'list' : 'top');
    S.kr = 1; S.kc = 0; S.pi = 0; S.fi = 0;
    if (id === 'reports') { loadReports().then(build); }
    if (id === 'friends') { loadFriends().then(() => S.view === 'friends' && build()); }
    build();
  }

  /* ---------- Keys (keyboard and controller) ---------- */
  function key(k, mv) {
    const dx = k === 'ArrowRight' ? 1 : k === 'ArrowLeft' ? -1 : 0, dy = k === 'ArrowDown' ? 1 : k === 'ArrowUp' ? -1 : 0;
    const enter = k === 'Enter' || (k === ' ' && !inField());
    const moved = (x, y, section) => { mv.dir(x, y); section ? sfx.section(y || x) : sfx.move(x || y); reveal(); return true; };
    const inInput = document.activeElement && document.activeElement.tagName === 'INPUT' && el.contains(document.activeElement);

    // overlays first
    if (S.zone === 'cam' || S.zone === 'view') {
      const n = $$(S.zone === 'cam' ? '[data-c]' : '[data-v]').length, idx = S.zone === 'cam' ? 'cb' : 'vb';
      if (k === 'Escape' || k === 'Backspace') { sfx.back(); S.zone === 'cam' ? closeCam() : closeView(); return true; }
      if (enter) { S.zone === 'cam' ? pressCam() : pressView(); return true; }
      if (dx) { const j = S[idx] + dx; if (j < 0 || j >= n) return mv.bump(dx, 0); S[idx] = j; return moved(dx, 0); }
      if (dy) return mv.bump(0, dy);
      return true;
    }
    if ((k === 'TabPrev' || k === 'TabNext') && account.signedIn && S.ov) {
      const T = tabs(), i = T.findIndex((t) => t.id === S.view) + (k === 'TabNext' ? 1 : -1);
      if (i < 0 || i >= T.length) return mv.bump(k === 'TabNext' ? 1 : -1, 0);
      if (inInput) document.activeElement.blur();
      switchTab(T[i].id); return true;
    }
    // a physical keyboard next to a controller: start typing from the chat list or messages and it lands in the reply
    if (canReply() && ['list', 'msgs'].includes(S.zone) && k.length === 1 && k !== ' ') {
      S.zone = 'compose'; S.ci = 0; setDraft(S.draft + k); rebuild();
      if (!S.kb) { const inp = el.querySelector('.so-field input'); if (inp) { inp.focus({ preventScroll: true }); inp.setSelectionRange(inp.value.length, inp.value.length); } }
      return true;
    }
    // typing (letters reach here when the field isn't focused: pad-typed or the page has focus)
    if (typing()) {
      if (k === 'Backspace' && (S.view === 'find' ? S.q : S.draft)) { if (S.view === 'find') findKey('del'); else setDraft(S.draft.slice(0, -1)); return true; }
      if (k.length === 1 && !(k === ' ' && S.view === 'find')) { if (S.view === 'find') findKey(k.toLowerCase().replace(/[^a-z0-9_]/, '')); else setDraft(S.draft + k); return true; }
    }
    if (k === 'Escape' || k === 'Backspace') {
      if (inInput) { document.activeElement.blur(); sfx.back(); return true; }
      if (S.kb && S.view === 'chats' && ['keys', 'compose', 'msgs'].includes(S.zone)) { S.kb = false; S.zone = 'compose'; S.ci = 0; sfx.back(); build(); return true; }
      sfx.back(); close(); return true;
    }
    if (S.zone === 'signin') { if (enter) { sfx.select(); ctx.account(); } else if (dx || dy) return mv.bump(dx, dy); return true; }
    if (!S.ov) return dx || dy ? mv.bump(dx, dy) : true;

    if (S.zone === 'top') {
      const n = tabs().length;
      if (enter) { switchTab(tabs()[S.top].id); return true; }
      if (dx) { const j = S.top + dx; if (j < 0 || j >= n) return mv.bump(dx, 0); S.top = j; return moved(dx, 0); }
      if (dy > 0) {
        if (S.view === 'chats') { if (convos().length) S.zone = 'list'; else if (S.thread) S.zone = 'compose'; else return mv.bump(0, 1); }
        else if (S.view === 'find') S.zone = 'field';
        else if (S.view === 'privacy') S.zone = 'prv';
        else if (S.view === 'friends') { if (!$$('.so-fr').length) return mv.bump(0, 1); S.zone = 'fr'; }
        else if (S.view === 'reports') { if (!S.reports.length) return mv.bump(0, 1); S.zone = 'rlist'; }
        return moved(0, 1, true);
      }
      return mv.bump(0, dy || 0);
    }
    const toTop = () => { S.zone = 'top'; S.top = Math.max(0, tabs().findIndex((t) => t.id === S.view)); return moved(0, -1, true); };

    if (S.view === 'chats') {
      const C = convos(), M = S.thread ? S.thread.messages : [];
      if (S.zone === 'list') {
        if (enter || dx > 0) { const c = C[S.li]; if (!c) return true; if (dx > 0 && S.thread && S.cur === c.user.username) { S.zone = 'compose'; S.ci = 0; return moved(1, 0, true); } openChat(c.user.username); return true; }
        if (dy) { const j = S.li + dy; if (j < 0) return toTop(); if (j >= C.length) return mv.bump(0, dy); S.li = j; return moved(0, dy); }
        return mv.bump(dx, 0);
      }
      if (S.zone === 'msgs') {
        if (enter) { pressMsg(); return true; }
        if (dy) { const j = S.mi + dy; if (j < 0) return mv.bump(0, dy); if (j >= M.length) { S.zone = 'compose'; S.ci = 0; return moved(0, 1, true); } S.mi = j; return moved(0, dy); }
        if (dx < 0 && S.kb) { S.zone = 'keys'; S.kr = 1; S.kc = $$('.sr-krow')[1].children.length - 1; return moved(-1, 0, true); }
        if (dx < 0 && C.length) { S.zone = 'list'; return moved(-1, 0, true); }
        return mv.bump(dx, 0);
      }
      if (S.zone === 'compose') {
        if (inInput && (k === 'Enter')) { send(); return true; }
        if (inInput && dy < 0) document.activeElement.blur();
        if (enter) {
          if (S.ci === 1) { openCam(); return true; }
          if (S.ci === 2) { chatMenu(); return true; }
          const off = S.ov.muted || !S.thread.can_send; if (off) return mv.bump(0, 0);
          if (ctx.via && ctx.via() === 'pad') { sfx.select(); S.kb = true; S.zone = 'keys'; S.kr = 1; S.kc = 0; build(); return true; }
          if (S.draft.trim()) { send(); return true; }
          el.querySelector('.so-field input')?.focus(); return true;
        }
        if (dx) { const j = S.ci + dx; if (j < 0) { if (S.kb) { S.zone = 'keys'; S.kr = Math.min(S.kr, $$('.sr-krow').length - 1); S.kc = $$('.sr-krow')[S.kr].children.length - 1; return moved(-1, 0, true); } if (!C.length) return mv.bump(dx, 0); S.zone = 'list'; return moved(-1, 0, true); } if (j > 2) return mv.bump(dx, 0); S.ci = j; return moved(dx, 0); }
        if (dy < 0) { if (M.length) { S.zone = 'msgs'; S.mi = M.length - 1; return moved(0, -1, true); } return toTop(); }
        if (dy > 0) return mv.bump(0, 1);
        return true;
      }
      if (S.zone === 'keys') {
        if (k === 'Enter' && viaKey()) { send(); return true; }   // Enter on a real keyboard sends, whatever key is highlighted
        const rows = $$('.sr-krow'), n = rows[S.kr].children.length;
        if (enter) { pressKey(rows[S.kr].children[S.kc].dataset.k); return true; }
        if (dx) { const j = S.kc + dx; if (j >= n) { S.zone = 'compose'; S.ci = 0; return moved(1, 0, true); } if (j < 0) return mv.bump(dx, 0); S.kc = j; return moved(dx, 0); }
        if (dy) { const j = S.kr + dy; if (j < 0 || j >= rows.length) return mv.bump(0, dy); S.kc = nearKey(j); S.kr = j; return moved(0, dy); }
        return true;
      }
    }

    if (S.view === 'find') {
      if (S.zone === 'field') {
        if (enter) { if (S.results.length) { document.activeElement?.blur(); S.res = 0; S.zone = 'results'; paint(); } else if (!inInput) el.querySelector('.sr-field input').focus(); return true; }
        if (dy > 0) { document.activeElement?.blur(); S.zone = 'keys'; S.kr = 0; S.kc = 0; return moved(0, 1, true); }
        if (dy < 0) { document.activeElement?.blur(); return toTop(); }
        if (dx > 0 && S.results.length && !inInput) { S.zone = 'results'; return moved(1, 0, true); }
        return !inInput && dx ? mv.bump(dx, 0) : false;
      }
      if (S.zone === 'keys') {
        if (k === 'Enter' && viaKey()) { if (S.results.length) { S.res = 0; S.zone = 'results'; paint(); } else sfx.bump && sfx.bump(0); return true; }
        const rows = $$('.sr-krow'), n = rows[S.kr].children.length;
        if (enter) { findKey(rows[S.kr].children[S.kc].dataset.k); return true; }
        if (dx) { const j = S.kc + dx; if (j >= n && S.results.length) { S.zone = 'results'; return moved(1, 0, true); } if (j < 0 || j >= n) return mv.bump(dx, 0); S.kc = j; return moved(dx, 0); }
        if (dy) { const j = S.kr + dy; if (j < 0) { S.zone = 'field'; return moved(0, -1, true); } if (j >= rows.length) return mv.bump(0, dy); S.kc = nearKey(j); S.kr = j; return moved(0, dy); }
        return true;
      }
      if (S.zone === 'results') {
        if (enter) { pressResult(); return true; }
        if (dx < 0) { S.zone = 'keys'; S.kc = $$('.sr-krow')[S.kr].children.length - 1; return moved(-1, 0, true); }
        if (dy) { const j = S.res + dy; if (j < 0) return toTop(); if (j >= S.results.length) return mv.bump(0, dy); S.res = j; return moved(0, dy); }
        return mv.bump(dx, 0);
      }
    }

    if (S.view === 'friends' && S.zone === 'fr') {
      const n = $$('.so-fr').length;
      if (enter) { pressFr(); return true; }
      if (dy) { const j = S.fi + dy; if (j < 0) return toTop(); if (j >= n) return mv.bump(0, dy); S.fi = j; return moved(0, dy); }
      return mv.bump(dx, 0);
    }

    if (S.view === 'privacy' && S.zone === 'prv') {
      const n = $$('.so-prv').length;
      if (enter) { pressPrv(); return true; }
      if (dy) { const j = S.pi + dy; if (j < 0) return toTop(); if (j >= n) return mv.bump(0, dy); S.pi = j; return moved(0, dy); }
      return mv.bump(dx, 0);
    }

    if (S.view === 'reports') {
      if (S.zone === 'rlist') {
        if (enter || dx > 0) { if (!$$('.so-acts .btn').length) return mv.bump(1, 0); S.zone = 'ract'; S.ai = 0; return moved(1, 0, true); }
        if (dy) { const j = S.ri + dy; if (j < 0) return toTop(); if (j >= S.reports.length) return mv.bump(0, dy); S.ri = j; S.ai = 0; build(); return moved(0, dy); }
        return mv.bump(dx, 0);
      }
      if (S.zone === 'ract') {
        const n = $$('.so-acts .btn').length;
        if (enter) { pressAct(); return true; }
        if (dx) { const j = S.ai + dx; if (j < 0) { S.zone = 'rlist'; return moved(-1, 0, true); } if (j >= n) return mv.bump(dx, 0); S.ai = j; return moved(dx, 0); }
        return mv.bump(0, dy);
      }
    }
    return false;
  }
  const inField = () => S.open && account.signedIn && !!S.ov && ((S.view === 'find' && ['field', 'keys', 'results'].includes(S.zone)) || (S.view === 'chats' && ((S.zone === 'compose' && S.ci === 0) || S.zone === 'keys')));
  const canReply = () => S.view === 'chats' && !!S.thread && !!S.ov && !S.ov.muted && S.thread.can_send;
  // a chat is open you can write in: letters typed anywhere in Chats go to the message (so "f" or "m" don't fire shortcuts)
  const typing = () => inField() || (S.open && account.signedIn && canReply() && ['list', 'msgs'].includes(S.zone));
  const viaKey = () => !!ctx.via && ctx.via() === 'key';

  // chat: a username to open straight into (from a friend on the profile page)
  function open(view = 'chats', chat = null) {
    S.open = true; S.view = view; S.zone = 'top'; S.top = 0;
    el.classList.add('on'); document.body.classList.add('insocial');
    ctx.backdrop && ctx.backdrop(null);
    build();
    if (account.signedIn) loadOverview().then(() => {
      if (!S.open) return;
      if (S.view === 'chats') S.zone = convos().length ? 'list' : 'top';
      S.top = Math.max(0, tabs().findIndex((t) => t.id === S.view));
      build();
      if (S.view === 'friends' && !friendsOn()) { S.view = 'chats'; S.zone = convos().length ? 'list' : 'top'; build(); }
      if (S.view === 'friends') { S.zone = 'fr'; loadFriends().then(() => S.open && S.view === 'friends' && build()); }
      if (chat) openChat(chat);
    });
  }
  function close() {
    if (!S.open) return;
    if (S.cam) { stopStream(); S.cam = null; }
    if (S.view_) { if (S.view_.url) URL.revokeObjectURL(S.view_.url); S.view_ = null; }
    S.open = false; S.kb = false;
    el.classList.remove('on'); document.body.classList.remove('insocial');
    document.activeElement?.blur?.();
    el.innerHTML = '';
    ctx.closed();
  }
  return { open, close, key, focused, render: build, back: () => { sfx.back(); close(); }, get isOpen() { return S.open; }, get typing() { return typing(); }, get unread() { return unread; } };
}
