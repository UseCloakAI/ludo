/* People: conversations, friends, search, privacy, snaps and (for admins) reports. This is the data side, shared by
   every shell; shells/social.js draws it. Everything is enforced by the `account` edge function (social.ts); this
   only asks. Light on idle: nothing runs while signed out; one nudge topic on the announcements socket, plus a
   slow unread poll.
   Sends are smooth: a message (or snap) shows the moment you send it and is delivered in the background, one at a
   time in order. A failed send stays put, marked, and goes again when pressed. */
import { S, redraw, go, openLayer, closeLayer, layer } from '../core/state.js';
import { call, callRaw, account } from '../account.js';
import { listen } from '../announce.js';
import { on, onMenu, onField } from '../core/actions.js';
import { dialog, menu, notify, toast, lightbox, dropPersonal } from '../core/overlays.js';
import { sfx } from '../sfx.js';
import { setPlayed, nameOf } from './titles.js';
import { GAMES } from '../games.js';
import { BETA_HOST, isBeta } from '../channel.js';
import * as game from '../core/game.js';

const SNAP_MAX = 10 * 1024 * 1024, SNAP_SIDE = 1600, POLL = 3 * 60e3;
export const MSG_MAX = 500;
export const REASONS = [['bullying', 'Bullying or mean messages'], ['inappropriate', 'Inappropriate pictures or words'], ['scam', 'Asking for personal info or a scam'], ['spam', 'Spam'], ['other', 'Something else']];
export const DM = [['everyone', 'Everyone'], ['known', 'Only players I’ve messaged'], ['nobody', 'Nobody']];

export const P = { ov: null, err: '', fr: null, frErr: '', threads: {}, terr: {}, results: [], searching: false, found: '', reports: null, prof: null, profErr: '', live: {} };
const wait = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const convos = () => (P.ov ? P.ov.conversations : []);
export const conversations = convos;
export const friends = () => (P.fr ? P.fr.friends : []);
export const online = () => friends().filter((f) => f.online);
export const unreadChats = () => convos().reduce((n, c) => n + c.unread, 0);
export const requests = () => (P.fr ? P.fr.incoming.length : P.ov ? P.ov.requests || 0 : 0);
export const person = (u) => convos().find((c) => c.user.username === u)?.user || friends().find((f) => f.username === u) || P.results.find((f) => f.username === u) || P.threads[u]?.user || { username: u, display_name: u };
// the conversation in front of the player, if any (Desktop's dock only counts where it's drawn: not on Social or Messages)
export const reading = () => S.phase !== 'home' || document.hidden ? null : layer('dock')?.view === 'chat' || (S.dock === 'chat' && S.shell === 'desktop' && !['social', 'messages'].includes(S.route.name)) ? S.chat : S.route.name === 'messages' ? S.route.arg : null;

/* ---------- loading ---------- */
// a reply that lands after a sign-out or an account switch is dropped: it belongs to whoever asked
const me = () => account.signedIn && account.profile.id;
let loadingOv = null;
export function load() {
  if (!account.signedIn) return Promise.resolve();
  const id = me();
  if (loadingOv && loadingOv.id === id) return loadingOv;
  const pr = (async () => {
    try { const r = await call('social', {}, true); if (me() === id) { P.ov = r; P.err = ''; } }
    catch (e) { if (me() === id) P.err = e.message; }
    if (loadingOv === pr) loadingOv = null; redraw();
  })();
  pr.id = id; return loadingOv = pr;
}
export async function loadFriends() {
  if (!account.signedIn) return;
  const id = me();
  try { const r = await call('friends', {}, true); if (me() !== id) return; P.fr = r; P.frErr = ''; } catch (e) { if (me() !== id) return; P.frErr = e.message; }
  redraw(); if (online().length) loadLive(id);
}
// which friends are on a game's server right now (worker/live.js; private servers don't say which one)
async function loadLive(id) {
  const now = {};
  try {
    const auth = { Authorization: 'Bearer ' + await account.accessToken() };
    for (const g of GAMES) if (g.live) {
      const r = await fetch(new URL('/api/live/worlds?game=' + g.id, isBeta() ? BETA_HOST : location.origin), { headers: auth });
      for (const f of r.ok ? (await r.json()).friends || [] : []) now[f.user] = { ...f, g };
    }
  } catch (e) { /* no servers to join is all this means */ }
  if (me() === id) { P.live = now; redraw(); }
}
export const playing = (u) => (P.live[u] ? `Playing ${nameOf(P.live[u].g.id)}` : 'Online');
export async function loadProfile() {
  if (!account.signedIn) return;
  const id = me();
  try { const r = await call('profile', {}, true); if (me() !== id) return; P.prof = r; P.profErr = ''; setPlayed(P.prof.games); } catch (e) { if (me() !== id) return; P.profErr = e.message; }
  redraw();
}
export async function loadThread(u, quiet) {
  if (!account.signedIn || !u) return;
  const id = me();
  try {
    const t = await call('social-thread', { with: u }, true), old = P.threads[u];
    if (me() !== id) return;
    // sends still in flight (or just confirmed but not in this read yet) stay on screen, newest last; so do older pages
    const ids = new Set(t.messages.map((m) => m.id)), oldest = t.messages[0]?.id ?? Infinity;
    // one you sent keeps the key it was drawn with, so the server's copy is the same bubble and not a new one
    for (const m of old?.messages || []) if (m.key && m.id) { const s = t.messages.find((x) => x.id === m.id); if (s) s.key = m.key; }
    outbox.filter((o) => o.to === u).forEach((o) => { if (o.id && ids.has(o.id)) outbox.splice(outbox.indexOf(o), 1); else t.messages.push(o); });
    if (old && old.paged) { t.messages = [...old.messages.filter((m) => m.id && m.id < oldest), ...t.messages]; t.paged = true; t.start = old.start; }
    else t.start = t.messages.length < 50;
    P.threads[u] = t; delete P.terr[u];
    const c = convos().find((x) => x.user.username === u); if (c) c.unread = 0;
  } catch (e) { if (me() !== id) return; if (!P.threads[u]) P.terr[u] = e.message; else if (!quiet) toast(e.message); }
  redraw();
}
export async function older(u) {
  const t = P.threads[u]; if (!t || t.start || t.loading || !t.messages[0]?.id) return;
  t.loading = true; redraw();
  try {
    const r = await call('social-thread', { with: u, before: t.messages[0].id }, true);
    const have = new Set(t.messages.map((m) => m.id)), more = r.messages.filter((m) => !have.has(m.id));
    t.messages = [...more, ...t.messages]; t.paged = true; t.start = r.messages.length < 50 || !more.length;
  } catch (e) { toast(e.message); }
  t.loading = false; redraw();
}

/* ---------- nudges and the slow poll ---------- */
let who = null, stop = null, pollT = 0, nudgeT = 0, before = {};
async function fresh(tell) {
  if (!account.signedIn || document.hidden || !navigator.onLine) return;
  const reqs = new Set(P.fr ? P.fr.incoming.map((f) => f.username) : []), hadF = !!P.fr;
  await Promise.all([load(), loadFriends()]);
  const now = Object.fromEntries(convos().map((c) => [c.user.username, c.unread])), at = reading();
  if (at) await loadThread(at, true);
  if (tell) {
    for (const c of convos()) if (c.unread > (before[c.user.username] || 0) && c.user.username !== at)
      notify({ title: c.user.display_name, text: c.last.snap ? 'Sent you a snap' : c.last.body, icon: 'social', personal: true, act: 'chat:' + c.user.username, action: 'to reply', open: () => openChat(c.user.username) });
    if (hadF) for (const f of P.fr?.incoming || []) if (!reqs.has(f.username))
      notify({ title: `${f.display_name} wants to be friends`, text: '@' + f.username, icon: 'friend', personal: true, act: 'go:social/friends', action: 'to answer', open: () => go('social', 'friends') });
  }
  before = now;
}
function nudged(ev) {
  clearTimeout(nudgeT);
  nudgeT = setTimeout(() => { if (ev === 'seen') { const at = reading(); if (at) loadThread(at, true); } else fresh(true); }, 400 + Math.random() * 800);
}
export function wire() {
  const id = account.signedIn && account.profile.id;
  if (id === who) return;
  who = id; stop && stop(); stop = null; clearInterval(pollT); outbox.length = 0; before = {};
  Object.assign(P, { ov: null, err: '', fr: null, frErr: '', threads: {}, terr: {}, results: [], found: '', reports: null, prof: null, profErr: '' });
  for (const k in S.text) if (k.startsWith('msg:')) delete S.text[k];   // unsent messages are the last player's
  dropPersonal(); loadingOv = null;
  if (S.chat) { S.chat = null; if (S.dock === 'chat') S.dock = 'people'; }
  if (!id) return redraw();
  stop = listen('ludo-dm-' + id, nudged);
  pollT = setInterval(async () => {                         // cheap check; the full read only when something changed
    if (document.hidden || !navigator.onLine) return;
    try { const r = await call('social-unread', {}, true); if (r.unread !== unreadChats() || (r.requests || 0) !== requests()) fresh(true); } catch (e) {}
  }, POLL);
  fresh(false); loadProfile();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && who) fresh(true); });
addEventListener('online', () => { if (who) fresh(true); });

/* ---------- messages ---------- */
const outbox = [];
let chain = Promise.resolve(), n = 0, listT = 0;
export const field = (u) => 'msg:' + u;
export function openChat(u) {
  if (S.shell === 'desktop' && !['social', 'messages'].includes(S.route.name)) { S.chat = u; S.dock = 'chat'; S.dockTouched = true; redraw(); }
  else { const d = layer('dock'); if (d) closeLayer(d); go('messages', u); }
  if (S.shell === 'desktop') { S.want = field(u); setTimeout(() => { if (S.want === field(u)) S.want = null; }, 4000); }   // the cursor goes in the box
  loadThread(u);
}
export function send(u, body = (S.text[field(u)] || '').trim()) {
  if (!body || !P.threads[u]) return sfx.bump(0);
  sfx.send(); S.text[field(u)] = '';
  post(u, { body: body.slice(0, MSG_MAX), snap: null });
}
function post(u, fields) {
  const m = { key: 'l' + (++n), mine: true, at: new Date().toISOString(), read: false, to: u, ...fields };
  P.threads[u].messages.push(m); deliver(m);
}
function deliver(m) {
  m.state = 'sending'; if (!outbox.includes(m)) outbox.push(m);
  redraw();
  chain = chain.then(async () => {
    const t0 = performance.now();
    try {
      const msg = m.blob ? await upload(m) : (await call('social-send', { to: m.to, body: m.body }, true)).message;
      await wait(450 - (performance.now() - t0));            // long enough to read as "sending", never a flicker
      Object.assign(m, msg); m.state = null; m.blob = null;
    } catch (e) {
      await wait(300 - (performance.now() - t0));
      m.state = 'failed'; sfx.error(); toast(e.message || 'Couldn’t send that. Press it to try again.');
    }
    redraw(); clearTimeout(listT); listT = setTimeout(load, 600);      // chat list and snap quota
  }).catch((e) => console.error('Ludo: send', e));          // the queue keeps going whatever happens to one send
}
onField({ msg: { input() {}, enter: (u) => send(u) }, find: { input: (_, v) => search(v), enter() {} } });
on({
  chat: (u) => { sfx.select(); openChat(u); },
  send: (u) => send(u),
  older: (u) => older(u),
  rethread: (u) => { delete P.terr[u]; redraw(); loadThread(u); },
  repeople: () => { P.err = P.frErr = ''; redraw(); load(); loadFriends(); },
  msg: (s, el) => {                                          // msg:<user>/<index>
    const i = s.lastIndexOf('/'), t = P.threads[s.slice(0, i)], m = t && t.messages[+s.slice(i + 1)]; if (!m) return;
    if (m.mine && m.state === 'failed') { sfx.select(); return deliver(m); }
    if (m.snap && !m.mine && m.snap.state === 'sent') return openSnap(t.user, m);
    if (m.mine) return;
    sfx.select(); menu({ title: t.user.display_name, text: m.snap ? 'Snap' : m.body.length > 60 ? m.body.slice(0, 58) + '…' : m.body, anchor: el, items: [{ label: m.snap ? 'Report Snap' : 'Report Message', icon: 'flag', run: () => report(t.user, m) }] });
  },
});

/* ---------- friends ---------- */
export const stateOf = (u) => friends().some((f) => f.username === u) ? 'friends' : P.fr?.incoming.some((f) => f.username === u) ? 'incoming' : P.fr?.outgoing.some((f) => f.username === u) ? 'requested' : P.results.find((r) => r.username === u)?.friend || P.threads[u]?.friend || null;
async function act(action, u, extra, done) {
  let r; try { r = await call(action, { user: u.username, ...extra }, true); } catch (e) { return toast(e.message); }
  const st = r.state || null;
  toast(done || (st === 'friends' ? `You and ${u.display_name} are friends` : `Friend request sent to ${u.display_name}`));
  P.results.forEach((x) => { if (x.username === u.username) x.friend = st; });
  if (P.threads[u.username]) P.threads[u.username].friend = st;
  await loadFriends(); load();
}
const unfriend = (u) => dialog({ title: `Remove ${u.display_name} as a friend?`, text: 'They aren’t told. You can still chat if your settings allow it, and either of you can send a new request.',
  buttons: [{ label: 'Remove', danger: true, run: () => act('friend-remove', u, {}, `Removed ${u.display_name}`) }, { label: 'Cancel' }] });
const isBlocked = (u) => !!P.ov?.blocked.some((b) => b.username === u) || !!P.results.find((r) => r.username === u)?.blocked;
on({
  accept: (u) => { sfx.select(); act('friend-respond', person2(u), { accept: true }, `You and ${person2(u).display_name} are friends`); },
  decline: (u) => { sfx.back(); act('friend-respond', person2(u), { accept: false }, 'Request declined'); },
  befriend: (u) => { sfx.select(); act('friend-request', person2(u), {}, null); },
  unrequest: (u) => { sfx.select(); act('friend-remove', person2(u), {}, `Request to ${person2(u).display_name} cancelled`); },
  unblock: (u) => { sfx.select(); block(P.ov.blocked.find((b) => b.username === u) || person(u), false); },
});
const person2 = (u) => [...(P.fr?.incoming || []), ...(P.fr?.outgoing || [])].find((f) => f.username === u) || person(u);
onMenu({
  person: (name) => {
    const u = person2(name), st = stateOf(name), bl = isBlocked(name);
    return { title: u.display_name, text: '@' + u.username, items: [
      !bl && reading() !== name && { label: 'Message', icon: 'chat', run: () => openChat(name) },
      !bl && P.live[name]?.code && P.live[name].players < P.live[name].max && { label: 'Join Game', icon: 'play', run: () => game.launch(P.live[name].g, { join: P.live[name].code }) },
      !bl && st === 'incoming' && { label: 'Accept Request', icon: 'check', run: () => act('friend-respond', u, { accept: true }, `You and ${u.display_name} are friends`) },
      !bl && st === 'incoming' && { label: 'Decline Request', icon: 'close', run: () => act('friend-respond', u, { accept: false }, 'Request declined') },
      !bl && st === 'requested' && { label: 'Cancel Request', icon: 'close', run: () => act('friend-remove', u, {}, `Request to ${u.display_name} cancelled`) },
      !bl && !st && { label: 'Add Friend', icon: 'adduser', run: () => act('friend-request', u, {}, null) },
      !bl && st === 'friends' && { label: 'Remove Friend', icon: 'user', run: () => unfriend(u) },
      { label: bl ? 'Unblock' : 'Block', icon: 'shield', danger: !bl, run: () => block(u, !bl) },
      { label: 'Report', icon: 'flag', danger: true, run: () => report(u) },
    ] };
  },
});

/* ---------- block, report ---------- */
function block(u, yes) {
  if (!yes) return doBlock(u, false);
  dialog({ title: `Block ${u.display_name}?`, text: 'They won’t be able to message you or send you snaps, and you won’t show up when they search. They aren’t told.',
    buttons: [{ label: 'Block', danger: true, run: () => doBlock(u, true) }, { label: 'Cancel' }] });
}
async function doBlock(u, yes) {
  try { await call('social-block', { user: u.username, on: yes }, true); } catch (e) { return toast(e.message); }
  toast(yes ? `Blocked ${u.display_name}` : `Unblocked ${u.display_name}`);
  P.results.forEach((r) => { if (r.username === u.username) { r.blocked = yes; if (yes) r.friend = null; } });     // blocking ends a friendship
  if (yes) { delete P.threads[u.username]; if (S.chat === u.username) { S.chat = null; if (S.dock === 'chat') S.dock = 'people'; } if (S.route.name === 'messages' && S.route.arg === u.username) go('messages', '', { replace: true }); }
  load(); loadFriends();
}
export function report(u, m) {
  menu({ title: `Why are you reporting ${u.display_name}?`, items: REASONS.map(([id, label]) => ({ label, run: () => dialog({ title: 'Send this report?',
    text: `Ludo’s moderators will look at it. ${u.display_name} isn’t told who reported them. If anyone makes you feel unsafe, tell a parent or an adult you trust.`,
    buttons: [{ label: 'Report and Block', run: () => sendReport(u, m, id, true) }, { label: 'Report Only', run: () => sendReport(u, m, id, false) }, { label: 'Cancel' }] }) })) });
}
async function sendReport(u, m, reason, andBlock) {
  try { await call('social-report', { user: u.username, message: m ? m.id : null, reason }, true); } catch (e) { return toast(e.message); }
  toast('Thanks. Your report was sent.');
  if (andBlock) { const v = layer('snap'); if (v) closeLayer(v); doBlock(u, true); }
}

/* ---------- finding players ---------- */
let findT = 0, findN = 0;
export function search(v) {
  clearTimeout(findT); const q = v.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
  if (q.length < 2 || !account.signedIn) { P.results = []; P.searching = false; P.found = ''; return redraw(); }
  P.searching = true; redraw(); const k = ++findN;
  findT = setTimeout(async () => {
    try { const r = await call('social-search', { q: q.slice(0, 16) }, true); if (k === findN) P.results = r.results; } catch (e) { if (k === findN) { P.results = []; toast(e.message); } }
    if (k === findN) { P.searching = false; P.found = q; redraw(); }
  }, 350);
}

/* ---------- privacy ---------- */
export async function setPriv(p) {
  const was = P.ov.prefs; P.ov.prefs = { ...was, ...p }; redraw();
  try { P.ov.prefs = (await call('social-prefs', p, true)).prefs; } catch (e) { P.ov.prefs = was; toast(e.message); }
  redraw();
}
onMenu({ dm: () => ({ title: 'Who can message you', items: DM.map(([id, label]) => ({ label, on: P.ov?.prefs.dm === id, run: () => setPriv({ dm: id }) })) }) });
on({ priv: (k) => { const on = P.ov.prefs[k] === false; sfx.toggle(on); setPriv({ [k]: on }); } });

/* ---------- reports (admins; the server checks every call) ---------- */
export const ACTS = [['dismiss', 'Dismiss'], ['remove', 'Remove Message'], ['mute1', 'Mute 24 Hours'], ['mute7', 'Mute 7 Days'], ['ban', 'Ban from Social'], ['unmute', 'Unmute']];
export async function loadReports() { try { P.reports = (await call('mod-reports', {}, true)).reports; } catch (e) { toast(e.message); P.reports ||= []; } redraw(); }
async function moderate(id, a) { try { P.reports = (await call('mod-act', { id, act: a }, true)).reports; toast('Done'); } catch (e) { toast(e.message); } redraw(); }
onMenu({ report: (id) => {
  const r = P.reports.find((x) => String(x.id) === id); if (!r) return null;
  return { title: '@' + r.target, items: [
    r.has_snap && { label: 'View Snap', icon: 'image', run: async () => { try { const { url } = await call('mod-snap', { id: r.id }, true); if (url) lightbox([{ img: url, cap: `Snap from @${r.target}` }], 0, 'Reported snap'); } catch (e) { toast(e.message); } } },
    ...ACTS.filter(([a]) => (a !== 'remove' || r.message) && (a !== 'unmute' || r.target_muted)).map(([a, label]) => ({ label, danger: a === 'ban', run: () => a !== 'ban' ? moderate(r.id, a)
      : dialog({ title: `Ban @${r.target} from Social?`, text: 'They won’t be able to send messages or snaps until an admin unmutes them.', buttons: [{ label: 'Ban', danger: true, run: () => moderate(r.id, a) }, { label: 'Cancel' }] }) })),
  ] };
} });

/* ---------- snaps ----------
   One photo, opened once: the server hands over the image and purges it; unopened ones expire after 7 days. A sender
   can have 3 unopened out at once. JPEG, compressed here (1600 px at most, under 10 MB). */
async function startCam(l) {
  stopCam(l);
  if (!navigator.mediaDevices?.getUserMedia) { l.err = 'This browser can’t use a camera.'; return redraw(); }
  try {
    const st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: l.facing, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    if (!S.layers.includes(l)) return st.getTracks().forEach((t) => t.stop());
    l.stream = st; l.err = '';
    const d = await navigator.mediaDevices.enumerateDevices().catch(() => []); l.multi = d.filter((x) => x.kind === 'videoinput').length > 1;
  } catch (e) { l.err = e && e.name === 'NotAllowedError' ? 'Ludo needs permission to use your camera. Allow it in your browser’s site settings, then try again.' : 'Couldn’t start the camera.'; }
  redraw();
}
const stopCam = (l) => { if (l.stream) l.stream.getTracks().forEach((t) => t.stop()); l.stream = null; };
export const camVideo = () => { const l = layer('cam'), v = document.querySelector('.cam video'); if (v && l && l.stream && v.srcObject !== l.stream) v.srcObject = l.stream; };   // after drawing
async function compress(cv) {                                // steps quality, then size, down until it fits
  let q = .82;
  for (let i = 0; i < 10; i++) {
    const b = await new Promise((r) => cv.toBlob(r, 'image/jpeg', q));
    if (b && b.size < SNAP_MAX) return b;
    if (q > .55) q -= .1;
    else { const s = document.createElement('canvas'); s.width = Math.round(cv.width * .75); s.height = Math.round(cv.height * .75); s.getContext('2d').drawImage(cv, 0, 0, s.width, s.height); cv = s; }
  }
  throw new Error('too big');
}
on({
  cam: (u) => {
    const t = P.threads[u]; if (!t) return;
    if (!t.can_send || P.ov?.muted) return toast(P.ov?.muted || t.why || 'You can’t send a snap here');
    if (P.ov && P.ov.snaps.active >= P.ov.snaps.max) return toast(`You have ${P.ov.snaps.max} snaps nobody has opened yet. Wait until one is opened or expires.`);
    sfx.open(); const l = openLayer({ kind: 'cam', user: t.user, facing: 'user', closed: () => { stopCam(l); if (l.url) URL.revokeObjectURL(l.url); } });
    startCam(l);
  },
  camflip: () => { const l = layer('cam'); sfx.select(); l.facing = l.facing === 'user' ? 'environment' : 'user'; startCam(l); },
  camagain: () => { const l = layer('cam'); sfx.select(); URL.revokeObjectURL(l.url); l.url = l.shot = null; startCam(l); },
  camshoot: async () => {
    const l = layer('cam'), v = document.querySelector('.cam video'); if (!v || !v.videoWidth) return;
    sfx.select();
    const k = Math.min(1, SNAP_SIDE / Math.max(v.videoWidth, v.videoHeight)), cv = document.createElement('canvas');
    cv.width = Math.round(v.videoWidth * k); cv.height = Math.round(v.videoHeight * k);
    const g = cv.getContext('2d'); if (l.facing === 'user') { g.translate(cv.width, 0); g.scale(-1, 1); }        // what you saw is what they get
    g.drawImage(v, 0, 0, cv.width, cv.height);
    try { l.shot = await compress(cv); } catch (e) { return toast('Couldn’t take the snap'); }
    l.url = URL.createObjectURL(l.shot); stopCam(l); redraw();
  },
  camsend: () => { const l = layer('cam'); if (!l.shot || l.sent) return; l.sent = true; sfx.select(); post(l.user.username, { body: null, snap: { state: 'pending' }, blob: l.shot }); closeLayer(l); },
  snapreport: () => { const l = layer('snap'); sfx.select(); report(l.user, l.m); },
});
async function upload(m) {
  const st = await call('snap-start', { to: m.to, bytes: m.blob.size }, true);
  try {
    const r = await fetch(st.upload, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg', 'x-upsert': 'false' }, body: m.blob });
    if (!r.ok) throw new Error('The snap didn’t upload. Try again.');
    return (await call('snap-done', { id: st.id }, true)).message;
  } catch (e) { call('snap-cancel', { id: st.id }, true).catch(() => {}); throw e; }
}
async function openSnap(u, m) {
  sfx.open(); const l = openLayer({ kind: 'snap', user: u, m, closed: () => { if (l.url) URL.revokeObjectURL(l.url); load(); } });
  try { l.url = URL.createObjectURL(await (await callRaw('snap-open', { id: m.snap.id })).blob()); } catch (e) { l.err = e.message; }
  m.snap.state = 'viewed'; redraw();
}
