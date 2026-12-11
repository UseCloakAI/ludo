/* Ludo accounts: the client for the `account` edge function (supabase/functions/account) and the account
   screens. Username + password; email optional (recommended: it's the easy way back in); two security
   questions as the other way back in. Guests can play, but their saves only live in this browser; signed-in saves sync (src/sync.js).
   The screens are one full-screen card, used in the start-up (after controller setup, before the boot) and
   from the home screen (the avatar, or Settings › Users and Accounts). Keys, controller and mouse all work:
   Up / Down move between fields and buttons, Left / Right change a question, Enter goes on, Escape goes back.
   On a controller, A on a field opens an on-screen keyboard docked under the card (see oskOpen). */
const SB = 'https://ueveeulategzpqgluvam.supabase.co';
const KEY = 'sb_publishable_xnjptYKJu0rBW3cgoACOUw_c78IGA27';
const FN = SB + '/functions/v1/account';
export const SUPABASE = { url: SB, key: KEY };
const LS = { session: 'ludo.session', profile: 'ludo.profile', guest: 'ludo.guest' };
const QUESTIONS = [
  'What was the name of your first pet?',
  'What city were you born in?',
  'What was the first game you ever played?',
  'What is your favourite food?',
  'What was the name of your first school?',
  'What was the make of your first car or bike?',
  "What is your oldest cousin's first name?",
  'What street did you grow up on?',
];
const GUEST_WAIT = 3;

/* ---------- client ---------- */
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
const write = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
let session = read(LS.session), profile = read(LS.profile);
const listeners = new Set();
const changed = () => listeners.forEach((f) => f());

function keep(r) {
  if (r.session) { session = r.session; write(LS.session, session); write(LS.guest, null); }
  if (r.profile) { profile = r.profile; write(LS.profile, profile); }
  changed(); return r;
}
export function signOut() { session = profile = null; write(LS.session, null); write(LS.profile, null); changed(); }

async function refreshToken() {
  const r = await fetch(SB + '/auth/v1/token?grant_type=refresh_token', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: session.refresh_token }) });
  if (!r.ok) { if (r.status >= 400 && r.status < 500) signOut(); throw new Error('Sign in again.'); }
  const j = await r.json();
  keep({ session: { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at } });
}
async function token() {
  if (!session) throw new Error('Sign in again.');
  if (!session.expires_at || session.expires_at * 1000 - Date.now() < 60e3) await refreshToken();
  return session.access_token;
}
export async function call(action, body = {}, authed = false, opts = {}) {
  const h = { apikey: KEY, 'Content-Type': 'application/json' };
  if (authed) h.Authorization = 'Bearer ' + await token();
  let r;
  const data = JSON.stringify({ action, ...body });
  try { r = await fetch(FN, { method: 'POST', headers: h, body: data, keepalive: !!opts.keepalive && data.length < 6e4 }); }   // keepalive caps bodies at 64 KB
  catch (e) { throw new Error(navigator.onLine ? 'Couldn’t reach Ludo’s servers. Try again.' : 'You’re offline. Connect to the internet first.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) { if (r.status === 401 && authed) signOut(); throw new Error(j.error || 'Something went wrong. Try again.'); }
  return keep(j);
}

// For responses that aren't JSON (a snap's image): the raw Response, errors thrown like call()
export async function callRaw(action, body = {}) {
  let r;
  try { r = await fetch(FN, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json', Authorization: 'Bearer ' + await token() }, body: JSON.stringify({ action, ...body }) }); }
  catch (e) { throw new Error(navigator.onLine ? 'Couldn’t reach Ludo’s servers. Try again.' : 'You’re offline. Connect to the internet first.'); }
  if (!r.ok) { const j = await r.json().catch(() => ({})); if (r.status === 401) signOut(); throw new Error(j.error || 'Something went wrong. Try again.'); }
  return r;
}

export const account = {
  get profile() { return profile; },
  get signedIn() { return !!(session && profile); },
  get guest() { return !session && !!read(LS.guest); },
  // the start-up asks until the player signs in or chooses to be a guest
  get needed() { return !(session && profile) && !read(LS.guest) || !!reset; },
  onChange(f) { listeners.add(f); },
  // re-read the profile in the background (signs out if the session is gone)
  async refresh() { if (session) try { await call('me', {}, true); } catch (e) {} },
  initial() { return profile ? (profile.display_name || profile.username).slice(0, 1).toUpperCase() : ''; },
  // a fresh access token (refreshed here, the one place that refreshes), e.g. for a game's Ludo Live socket
  accessToken: () => token(),
};

/* ---------- a password reset link from the email lands here: #access_token=…&type=recovery ---------- */
let reset = null, resetError = '';
{
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get('type') === 'recovery' && h.get('access_token')) reset = h.get('access_token');
  else if (h.get('error_code') || (h.get('error') && !h.get('save'))) resetError = h.get('error_code') === 'otp_expired' ? 'That reset link has expired. Ask for a new one.' : 'That reset link didn’t work. Ask for a new one.';
  if (reset || resetError) history.replaceState(null, '', location.pathname + location.search);
}

/* ---------- screens ---------- */
const I = (d) => `<svg viewBox="0 0 48 48">${d}</svg>`;
const ICO = {
  user: I('<circle cx="24" cy="17" r="8"/><path d="M9 41c1.6-8 7.6-12 15-12s13.4 4 15 12"/>'),
  key: I('<circle cx="16" cy="28" r="8"/><path d="M22 23l15-15M31 14l5 5M27 18l4 4"/>'),
  warn: I('<path d="M24 7L43 40H5z"/><path d="M24 19v10"/><circle cx="24" cy="34.5" r="1.6" class="f"/>'),
  mail: I('<rect x="6" y="11" width="36" height="26" rx="3"/><path d="M7 13l17 13 17-13"/>'),
  shield: I('<path d="M24 6l15 6v10c0 10-6.4 17-15 20-8.6-3-15-10-15-20V12z"/><path d="M17.5 24l4.5 4.5 8.5-9"/>'),
  check: I('<circle cx="24" cy="24" r="17"/><path d="M16 24.5l5.5 5.5L32.5 19"/>'),
  horn: I('<path d="M8 20v8a2 2 0 0 0 2 2h5l14 8V10l-14 8h-5a2 2 0 0 0-2 2z"/><path d="M35 18c2 1.6 3 3.6 3 6s-1 4.4-3 6"/><path d="M16 30l2 8h5l-1.6-6.5"/>'),
};
// announcement types, in the order the picker shows them
export const SEVERITY = [
  { id: 'general', label: 'General announcement' },
  { id: 'info', label: 'Informational warning' },
  { id: 'status', label: 'Status update' },
  { id: 'critical', label: 'Critical' },
];
const SEV_LABELS = SEVERITY.map((x) => x.label);
const EXPIRY = [{ label: 'Stays up for 14 days', h: 0 }, { label: 'Expires in 1 hour', h: 1 }, { label: 'Expires in 1 day', h: 24 }, { label: 'Expires in 3 days', h: 72 }];
const EXP_LABELS = EXPIRY.map((x) => x.label);
const PERKS = '<ul class="ac-perks"><li><b>Free</b><span>Always</span></li><li><b>No email or phone</b><span>Just a username and password</span></li><li><b>Messaging and friends</b><span>Unlocked with an account</span></li></ul>';

export function createAccount({ el, sfx, toast, announced, via, padKind }) {
  let S = null;   // { mode, done, view, items: [el], i, back, busy, data }
  const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const $ = (s) => el.querySelector(s);
  const val = (id) => (($(`#ac-${id}`) || {}).value || '');

  /* A view: icon, title, text, fields, buttons. Fields: { id, label, type, hint, value, auto } inputs, or
     { id, pick: [options], value } for a question picker. Buttons: { label, run, ghost, danger, wait }. */
  function view(name, o) {
    S.view = name; S.back = o.back || null; S.btns = o.btns; S.busy = false;
    if (S.osk) { S.osk = null; el.classList.remove('osk'); }   // the card is redrawn below, the keyboard with it
    el.innerHTML = `<div class="su-card ac-card ac-${name}">
      ${o.icon ? `<div class="su-ico${o.avatar ? ' ac-av' : ''}">${o.avatar ? `<span>${esc(o.avatar)}</span>` : o.icon}</div>` : ''}
      <h2>${o.title}</h2>${o.text ? `<p class="su-text">${o.text}</p>` : ''}${o.html || ''}
      ${o.fields ? `<div class="ac-form">${o.fields.map(field).join('')}</div>` : ''}
      <p class="ac-err" role="alert"></p>
      <div class="su-btns${o.list ? ' ac-list' : ''}">${o.btns.map((b, i) => `<button class="btn ${b.ghost ? 'ghost' : 'primary'}${b.danger ? ' ac-danger' : ''}" data-b="${i}">${b.html || esc(b.label)}</button>`).join('')}</div></div>`;
    S.items = [...el.querySelectorAll('.ac-field, .ac-pick, [data-b]')];
    S.picks = {};
    (o.fields || []).forEach((f) => { if (f.pick) S.picks[f.id] = f; });
    el.querySelectorAll('[data-b]').forEach((n) => n.addEventListener('click', () => { S.i = S.items.indexOf(n); paint(); press(); }));
    el.querySelectorAll('.ac-pick').forEach((n) => {
      n.querySelector('.ac-l').addEventListener('click', (e) => { e.stopPropagation(); S.i = S.items.indexOf(n); cycle(-1); });
      n.querySelector('.ac-r').addEventListener('click', (e) => { e.stopPropagation(); S.i = S.items.indexOf(n); cycle(1); });
    });
    el.querySelectorAll('input').forEach((n) => n.addEventListener('input', () => { err(''); o.onInput && o.onInput(n); }));
    el.querySelector('.su-card').animate([{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.22,.61,.36,1)' });
    const first = o.focus != null ? o.focus : S.items.findIndex((n) => n.classList.contains('ac-field'));
    S.i = Math.max(0, first);
    paint();
    o.after && o.after();
  }
  function field(f) {
    if (f.pick) return `<div class="ac-pick" data-id="${f.id}" tabindex="0"><button class="ac-l" tabindex="-1" aria-label="Previous question">‹</button><span>${esc(f.pick[f.value || 0])}</span><button class="ac-r" tabindex="-1" aria-label="Next question">›</button></div>`;
    return `<label class="ac-field"><span class="ac-lb">${f.label}</span><input id="ac-${f.id}" type="${f.type || 'text'}" value="${esc(f.value || '')}" autocomplete="${f.auto || 'off'}" ${f.type === 'password' ? '' : 'autocapitalize="off"'} spellcheck="false" maxlength="${f.max || 80}">${f.hint ? `<small class="ac-hint" id="ac-${f.id}-hint">${f.hint}</small>` : ''}</label>`;
  }
  function paint() {
    S.items.forEach((n, i) => n.classList.toggle('focus', i === S.i));
    const n = S.items[S.i], inp = n && n.querySelector('input');
    if (inp) { if (document.activeElement !== inp) inp.focus({ preventScroll: true }); }
    else if (n && n.classList.contains('ac-pick')) n.focus({ preventScroll: true });
    else if (document.activeElement && el.contains(document.activeElement)) document.activeElement.blur();
  }
  // the mouse or Tab moved focus into a field: follow it
  el.addEventListener('focusin', (e) => { if (!S) return; const n = e.target.closest('.ac-field, .ac-pick'); const i = S.items.indexOf(n); if (i >= 0 && i !== S.i) { S.i = i; paint(); } });
  function err(m) { const p = $('.ac-err'); if (p) { p.textContent = m; p.classList.toggle('on', !!m); } if (m) sfx.error(); }
  function pickVal(id) { const f = S.picks[id]; return f ? f.pick[f.value || 0] : ''; }
  function cycle(d) {
    const n = S.items[S.i]; if (!n || !n.classList.contains('ac-pick')) return;
    const f = S.picks[n.dataset.id], others = Object.values(S.picks).filter((x) => x !== f && x.pick === f.pick).map((x) => x.value || 0);
    let v = f.value || 0;
    do { v = (v + d + f.pick.length) % f.pick.length; } while (others.includes(v));
    f.value = v; n.querySelector('span').textContent = f.pick[v];
    sfx.move(d); paint();
  }
  async function press() {
    const n = S.items[S.i]; if (!n || S.busy) return;
    const b = S.btns[+n.dataset.b]; if (!b) return;
    if (n.disabled) { sfx.bump(0); return; }
    sfx.select(); err('');
    if (!b.busy) return b.run();
    S.busy = true; const was = n.innerHTML; n.innerHTML = `<span class="su-spin"></span>${esc(b.busy)}`; el.classList.add('busy');
    try { await b.run(); }
    catch (e) { if (S && n.isConnected) { n.innerHTML = was; err(e.message); } }
    finally { if (S) { S.busy = false; el.classList.remove('busy'); } }
  }
  const back = () => { if (S.back) { sfx.back(); S.back(); } };

  function key(k) {
    if (!S) return false;
    if (S.osk) return oskKey(k);
    const n = S.items[S.i], onInput = n && n.classList.contains('ac-field');
    if (k === 'ArrowDown' || k === 'ArrowUp') {
      const d = k === 'ArrowDown' ? 1 : -1, j = S.i + d;
      if (j < 0 || j >= S.items.length) sfx.bump(d); else { S.i = j; sfx.move(d); paint(); }
    } else if (k === 'ArrowLeft' || k === 'ArrowRight') {
      const d = k === 'ArrowRight' ? 1 : -1;
      if (n && n.classList.contains('ac-pick')) cycle(d);
      else if (n && n.dataset.b != null) { const j = S.i + d; if (S.items[j] && S.items[j].dataset.b != null) { S.i = j; sfx.move(d); paint(); } else sfx.bump(d); }
      else if (!onInput) sfx.bump(d);
    } else if (k === 'Enter' || k === ' ') {
      if (k === ' ' && onInput) return false;
      if (onInput && k === 'Enter' && via && via() === 'pad') oskOpen();   // a controller types on the on-screen keyboard
      else if (onInput || (n && n.classList.contains('ac-pick') && k === 'Enter')) advance();
      else if (n && n.classList.contains('ac-pick')) cycle(1);
      else press();
    } else if (k === 'Escape' || k === 'Backspace') { if (k === 'Backspace' && onInput) return false; back(); }
    else return false;
    return true;
  }

  function advance() {
    const j = S.i + 1;
    if (S.items[j] && S.items[j].dataset.b != null) { S.i = j; paint(); press(); } else if (S.items[j]) { S.i = j; sfx.move(1); paint(); }
  }

  /* ---- on-screen keyboard ----
     A controller types here without a real keyboard: A on a field opens it. It docks under the card, and the
     card shrinks and scrolls (#account.osk) so the field, its hint and the error line always stay in view.
     L1 / LB deletes, R1 / RB is shift, B closes, Done goes on like Enter. A real keyboard still types into
     the field, and Enter there is Done. */
  const OSK_ABC = ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm-_'];
  const OSK_SYM = ['1234567890', '!@#$%^&*()', '-_=+[]{};:', '\'",.?/\\|~`'];
  function oskRows() {
    const o = S.osk, up = (c) => o.shift && /[a-z]/.test(c) ? c.toUpperCase() : c;
    const rows = (o.sym ? OSK_SYM : OSK_ABC).map((r) => [...r].map((c) => ({ k: c, t: up(c) })));
    rows.push([{ k: 'shift', t: o.shift ? 'abc' : 'ABC', cls: 'mid' }, { k: 'sym', t: o.sym ? 'abc' : '#+=', cls: 'mid' }, { k: '@', t: '@' }, { k: '.', t: '.' },
      { k: ' ', t: 'Space', cls: 'wide' }, { k: 'del', t: 'Delete', cls: 'mid' }, { k: 'done', t: 'Done', cls: 'mid done' }]);
    return rows;
  }
  function oskPaint() {
    const o = S.osk; if (!o) return;
    let box = el.querySelector('.ac-osk');
    if (!box) {
      box = document.createElement('div'); box.className = 'ac-osk';
      box.addEventListener('mousedown', (e) => e.preventDefault());   // keep the caret in the field
      box.addEventListener('click', (e) => { const b = e.target.closest('[data-r]'); if (!b || !S || !S.osk) return; S.osk.r = +b.dataset.r; S.osk.c = +b.dataset.c; oskType(oskRows()[S.osk.r][S.osk.c].k); });
      el.appendChild(box);
    }
    const rows = oskRows(); o.r = Math.min(o.r, rows.length - 1); o.c = Math.min(o.c, rows[o.r].length - 1);
    const pk = padKind ? padKind() : '', xb = pk === 'xbox', ps = pk === 'dualsense' || pk === 'dualshock';
    box.innerHTML = rows.map((row, ri) => `<div class="ak-row">${row.map((b, ci) => `<button type="button" tabindex="-1" class="ak${b.cls ? ' ' + b.cls : ''}${ri === o.r && ci === o.c ? ' focus' : ''}" data-r="${ri}" data-c="${ci}">${esc(b.t)}</button>`).join('')}</div>`).join('')
      + `<p class="ak-tips"><span><b>${xb ? 'LB' : 'L1'}</b>Delete</span><span><b>${xb ? 'RB' : 'R1'}</b>Shift</span><span><b>${ps ? '○' : 'B'}</b>Close</span><span>Got a keyboard? Just type.</span></p>`;
  }
  // the field (with its hint) and any error stay on screen above the keyboard
  function keepInView() {
    requestAnimationFrame(() => {
      if (!S) return;
      const e = el.querySelector('.ac-err.on'); if (e) e.scrollIntoView({ block: 'nearest' });
      const n = S.items[S.i]; if (n) n.scrollIntoView({ block: 'nearest' });
    });
  }
  function oskOpen() {
    S.osk = { r: 1, c: 0, shift: false, sym: false };
    el.classList.add('osk'); sfx.select(); oskPaint(); keepInView();
  }
  function oskClose() {
    if (!S || !S.osk) return;
    S.osk = null; el.classList.remove('osk'); el.querySelector('.ac-osk')?.remove(); keepInView();
  }
  function oskType(k) {
    const o = S.osk, n = S.items[S.i], inp = n && n.querySelector('input');
    if (!inp) return oskClose();
    if (k === 'done') { sfx.select(); oskClose(); return advance(); }
    sfx.select();
    if (k === 'shift') { o.shift = !o.shift; return oskPaint(); }
    if (k === 'sym') { o.sym = !o.sym; o.shift = false; return oskPaint(); }
    let v = inp.value;
    if (k === 'del') v = v.slice(0, -1);
    else {
      if (v.length >= (inp.maxLength > 0 ? inp.maxLength : 80)) return;
      v += o.shift && /[a-z]/.test(k) ? k.toUpperCase() : k;
      if (o.shift && /[a-z]/.test(k)) { o.shift = false; oskPaint(); }   // one capital, like a phone keyboard
    }
    inp.value = v; inp.dispatchEvent(new Event('input', { bubbles: true }));
    try { inp.setSelectionRange(v.length, v.length); } catch (e) {}
    keepInView();
  }
  function oskKey(k) {
    const o = S.osk, rows = oskRows(), box = el.querySelector('.ac-osk');
    if (k === 'Escape') { sfx.back(); oskClose(); return true; }
    if (k === 'Enter') { if (via && via() === 'key') oskType('done'); else oskType(rows[o.r][o.c].k); return true; }
    if (k === 'Backspace' || k === 'TabPrev') { oskType('del'); return true; }
    if (k === 'TabNext') { oskType('shift'); return true; }
    const dx = k === 'ArrowRight' ? 1 : k === 'ArrowLeft' ? -1 : 0, dy = k === 'ArrowDown' ? 1 : k === 'ArrowUp' ? -1 : 0;
    if (dx) { const j = o.c + dx; if (j < 0 || j >= rows[o.r].length) { sfx.bump && sfx.bump(dx); return true; } o.c = j; sfx.move(dx); oskPaint(); return true; }
    if (dy) {
      const j = o.r + dy; if (j < 0 || j >= rows.length) { sfx.bump && sfx.bump(dy); return true; }
      // nearest key straight above / below
      const R = box ? box.querySelectorAll('.ak-row') : [], cur = R[o.r] && R[o.r].children[o.c];
      if (cur && R[j]) { const cx = cur.offsetLeft + cur.offsetWidth / 2; let best = 0, bd = Infinity; [...R[j].children].forEach((b, i) => { const d = Math.abs(b.offsetLeft + b.offsetWidth / 2 - cx); if (d < bd) { bd = d; best = i; } }); o.c = best; }
      else o.c = Math.min(o.c, rows[j].length - 1);
      o.r = j; sfx.move(dy); oskPaint(); return true;
    }
    if (k.length === 1) { oskType(k); return true; }   // a real key that reached us while the field wasn't focused
    return true;
  }

  /* ---- validation shared by the forms ---- */
  const USER = /^[a-z0-9_]{3,16}$/i;
  function pwOk(a, b) {
    if (a.length < 8) throw new Error('Use at least 8 characters for your password.');
    if (a !== b) throw new Error('The passwords don’t match.');
  }
  const qa = (ids) => ids.map(([q, a]) => ({ q: pickVal(q), a: val(a).trim() }));

  /* ---- signed out ---- */
  function intro() {
    const setup = S.mode === 'setup';
    view('intro', { icon: ICO.user, title: 'Sign in to Ludo', text: 'Make a free Ludo account, or sign in to the one you have.', html: PERKS,
      back: setup ? guest : close, focus: 0,
      btns: [{ label: 'Sign In', run: signIn }, { label: 'Create Account', run: () => create1() },
        setup ? { label: 'Play as Guest', ghost: true, run: guest } : { label: 'Close', ghost: true, run: close }] });
  }
  function guest() {
    let left = GUEST_WAIT;
    const label = () => left > 0 ? `Continue as Guest (${left})` : 'Continue as Guest';
    view('guest', { icon: ICO.warn, title: 'Play as a guest?',
      text: 'Guest saves are kept only in this browser on this computer. <b>They can disappear</b> if your browser’s data is cleared, and there’s no way to get them back.',
      html: `<p class="ac-why">A Ludo account keeps you safe, and it’s free:</p>${PERKS}`,
      back: intro, focus: 0,
      btns: [{ label: 'Create Account', run: () => create1() }, { label: 'Sign In', ghost: true, run: signIn },
        { label: label(), ghost: true, run: () => { write(LS.guest, Date.now()); changed(); finish(); } }],
      after: () => {
        const b = el.querySelector('[data-b="2"]'); b.disabled = true;
        const t = setInterval(() => {
          if (!S || S.view !== 'guest' || !b.isConnected) return clearInterval(t);
          left--; b.textContent = label();
          if (left <= 0) { clearInterval(t); b.disabled = false; }
        }, 1000);
      } });
  }
  function signIn(name = '') {
    view('signin', { icon: ICO.user, title: 'Sign In', back: S.mode === 'setup' || !account.signedIn ? intro : close,
      fields: [{ id: 'user', label: 'Username', auto: 'username', value: typeof name === 'string' ? name : '', max: 16 }, { id: 'pass', label: 'Password', type: 'password', auto: 'current-password', max: 72 }],
      focus: typeof name === 'string' && name ? 1 : 0,
      btns: [{ label: 'Sign In', busy: 'Signing in…', run: async () => {
        if (!val('user').trim() || !val('pass')) throw new Error('Enter your username and password.');
        await call('login', { username: val('user'), password: val('pass') }); welcome();
      } }, { label: 'Forgot Password?', ghost: true, run: () => forgot(val('user')) }, { label: 'Back', ghost: true, run: () => S.back() }] });
  }

  // create: username, password, email (optional), then security questions
  function create1(d = S.data || {}) {
    S.data = d;
    let tm = 0;
    view('create', { icon: ICO.user, title: 'Create your Ludo account', text: 'It’s free. No email or phone number needed.',
      back: () => { S.data = null; intro(); },
      fields: [
        { id: 'user', label: 'Username', auto: 'username', value: d.username, max: 16, hint: '3 to 16 letters, numbers or underscores' },
        { id: 'pass', label: 'Password', type: 'password', auto: 'new-password', value: d.password, max: 72, hint: 'At least 8 characters' },
        { id: 'pass2', label: 'Confirm Password', type: 'password', auto: 'new-password', value: d.password, max: 72 },
        { id: 'email', label: 'Email <em>optional, recommended</em>', type: 'email', auto: 'email', value: d.email, max: 254, hint: 'Only used to get you back in if you forget your password. Never shown to anyone.' },
      ],
      onInput: (n) => {
        if (n.id !== 'ac-user') return;
        const h = $('#ac-user-hint'), u = n.value.trim(); clearTimeout(tm);
        h.className = 'ac-hint'; h.textContent = '3 to 16 letters, numbers or underscores';
        if (!USER.test(u)) return;
        tm = setTimeout(async () => {
          try { const r = await call('available', { username: u }); if (n.value.trim() !== u || !h.isConnected) return; h.className = 'ac-hint ' + (r.available ? 'ok' : 'bad'); h.textContent = r.available ? `${u} is available` : `${u} is taken`; } catch (e) {}
        }, 400);
      },
      btns: [{ label: 'Next', busy: 'Checking…', run: async () => {
        const u = val('user').trim(), email = val('email').trim();
        if (!USER.test(u)) throw new Error('Usernames are 3 to 16 letters, numbers or underscores.');
        pwOk(val('pass'), val('pass2'));
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new Error('That email doesn’t look right.');
        const r = await call('available', { username: u });
        if (!r.available) throw new Error(r.reason || 'That username is taken.');
        Object.assign(d, { username: u, password: val('pass'), email });
        create2();
      } }, { label: 'Back', ghost: true, run: () => S.back() }] });
  }
  function create2() {
    const d = S.data;
    view('questions', { icon: ICO.shield, title: 'Security questions',
      text: d.email ? 'A second way back in if you ever lose your password.' : 'You didn’t add an email, so <b>these are your only way back in</b> if you forget your password. Pick answers you’ll remember.',
      back: () => create1(d),
      fields: [{ id: 'q1', pick: QUESTIONS, value: d.q1 ?? 0 }, { id: 'a1', label: 'Answer', value: d.a1 }, { id: 'q2', pick: QUESTIONS, value: d.q2 ?? 1 }, { id: 'a2', label: 'Answer', value: d.a2 }],
      focus: 0,
      btns: [{ label: 'Create Account', busy: 'Creating…', run: async () => {
        const q = qa([['q1', 'a1'], ['q2', 'a2']]);
        if (q.some((x) => x.a.length < 2)) throw new Error('Answer both questions (2 characters or more).');
        await call('signup', { username: d.username, password: d.password, email: d.email, questions: q });
        S.data = null; welcome(true);
      } }, { label: 'Back', ghost: true, run: () => S.back() }] });
  }
  function welcome(isNew) {
    const p = account.profile; sfx.notify();
    view('welcome', { icon: ICO.check, avatar: account.initial(), title: `${isNew ? 'Welcome to Ludo' : 'Welcome back'}, ${esc(p.display_name)}`,
      text: isNew ? 'Your account is ready. Messaging and friends are unlocked.' : 'You’re signed in.' + (p.has_email ? '' : ' Add an email in Settings › Users and Accounts so you can always get back in.'),
      focus: 0, btns: [{ label: 'Continue', run: () => finish() }] });
  }

  // forgot password: by security questions or by email
  function forgot(name = '') {
    view('forgot', { icon: ICO.key, title: 'Forgot your password?', text: 'Enter your username and we’ll find the ways back in.', back: () => signIn(),
      fields: [{ id: 'user', label: 'Username', auto: 'username', value: name, max: 16 }],
      btns: [{ label: 'Next', busy: 'Looking…', run: async () => {
        const u = val('user').trim(); if (!u) throw new Error('Enter your username.');
        const r = await call('recover-start', { username: u }); recoverWays(u, r);
      } }, { label: 'Back', ghost: true, run: () => S.back() }] });
  }
  function recoverWays(u, r) {
    const b = [];
    if (r.questions.length) b.push({ label: 'Answer Security Questions', run: () => answers(u, r.questions) });
    if (r.email) b.push({ label: 'Email Me a Reset Link', ghost: !!r.questions.length, busy: 'Sending…', run: async () => {
      await call('recover-email', { username: u, redirect: location.origin + location.pathname }); sent(u);
    } });
    b.push({ label: 'Back', ghost: true, run: () => forgot(u) });
    view('ways', { icon: ICO.key, title: 'Get back in', text: r.email ? 'Answer your security questions, or we’ll email a reset link to the address on your account.' : 'Answer your security questions to set a new password.', back: () => forgot(u), list: true, focus: 0, btns: b });
  }
  function answers(u, qs) {
    view('answers', { icon: ICO.shield, title: 'Security questions', back: () => forgot(u),
      fields: [...qs.flatMap((q, i) => [{ id: 'a' + i, label: esc(q) }]), { id: 'pass', label: 'New Password', type: 'password', auto: 'new-password', max: 72, hint: 'At least 8 characters' }, { id: 'pass2', label: 'Confirm New Password', type: 'password', auto: 'new-password', max: 72 }],
      btns: [{ label: 'Reset Password', busy: 'Checking…', run: async () => {
        const a = qs.map((_, i) => val('a' + i).trim()); if (a.some((x) => !x)) throw new Error('Answer each question.');
        pwOk(val('pass'), val('pass2'));
        await call('recover-answers', { username: u, answers: a, password: val('pass') });
        toast('Password changed'); welcome();
      } }, { label: 'Back', ghost: true, run: () => S.back() }] });
  }
  function sent(u) {
    view('sent', { icon: ICO.mail, title: 'Check your email', text: 'If that account has an email, a reset link is on its way. Open it on this computer to set a new password.', back: () => signIn(u), focus: 0,
      btns: [{ label: 'OK', run: () => signIn(u) }] });
  }
  function resetFromLink() {
    view('reset', { icon: ICO.key, title: 'Set a new password', back: () => { reset = null; intro(); },
      fields: [{ id: 'pass', label: 'New Password', type: 'password', auto: 'new-password', max: 72, hint: 'At least 8 characters' }, { id: 'pass2', label: 'Confirm New Password', type: 'password', auto: 'new-password', max: 72 }],
      btns: [{ label: 'Save Password', busy: 'Saving…', run: async () => {
        pwOk(val('pass'), val('pass2'));
        const r = await fetch(SB + '/auth/v1/user', { method: 'PUT', headers: { apikey: KEY, Authorization: 'Bearer ' + reset, 'Content-Type': 'application/json' }, body: JSON.stringify({ password: val('pass') }) }).catch(() => null);
        if (!r || !r.ok) { const j = r ? await r.json().catch(() => ({})) : {}; throw new Error(/same|different/i.test(j.msg || j.message || '') ? 'Pick a password you haven’t used before.' : r && r.status === 401 ? 'That reset link has expired. Ask for a new one.' : 'Couldn’t save the password. Try again.'); }
        // sign in with the new password: the link's own session is short-lived
        const u = await r.json(); reset = null;
        const name = u.user_metadata && u.user_metadata.username;
        if (name) { await call('login', { username: name, password: val('pass') }); toast('Password changed'); welcome(); }
        else { toast('Password changed. Sign in with it now'); signIn(); }
      } }, { label: 'Cancel', ghost: true, run: () => S.back() }] });
  }

  /* ---- signed in ---- */
  function manage() {
    const p = account.profile;
    if (!p) return intro();
    view('manage', { avatar: account.initial(), icon: true, title: esc(p.display_name), text: `Ludo account · signed in as <b>${esc(p.username)}</b>`,
      html: p.has_email ? '' : '<p class="su-tip ac-tip"><span><b>Add an email.</b> It’s the easiest way back in if you forget your password.</span></p>',
      back: close, list: true, focus: 0,
      btns: [
        { html: `<span>Email</span><em>${p.email ? esc(p.email) : 'Not added'}</em>`, run: emailView },
        { html: '<span>Password</span><em>Change</em>', run: passView },
        ...(p.admin ? [{ html: '<span>Announcements</span><em>Admin</em>', run: () => announceView() }] : []),
        { html: `<span>Security Questions</span><em>${p.questions.length ? p.questions.length + ' set' : 'Not set'}</em>`, run: questionsView },
        { html: '<span>Sign Out</span>', ghost: true, run: () => { signOut(); toast('Signed out'); S.mode === 'setup' ? intro() : close(); } },
        { html: '<span>Delete Account</span>', ghost: true, danger: true, run: deleteView },
        { label: 'Close', ghost: true, run: close },
      ] });
  }
  // where a form goes when it's done: the profile page (S.mode 'page' closes this card) or the account card
  const home = () => S.mode === 'page' ? close() : manage();
  const current = { id: 'cur', label: 'Current Password', type: 'password', auto: 'current-password', max: 72 };
  function emailView() {
    const p = account.profile;
    view('email', { icon: ICO.mail, title: p.has_email ? 'Change your email' : 'Add an email', text: 'Only used to get you back in if you forget your password. Leave it empty to remove it.', back: home,
      fields: [{ id: 'email', label: 'Email', type: 'email', auto: 'email', max: 254 }, current],
      btns: [{ label: 'Save', busy: 'Saving…', run: async () => {
        const e = val('email').trim();
        if (!e && !p.has_email) throw new Error('Enter an email.');
        if (!e && !p.questions.length) throw new Error('Set security questions before removing your email.');
        await call('set-email', { email: e, current: val('cur') }, true); toast(e ? 'Email saved' : 'Email removed'); home();
      } }, { label: 'Cancel', ghost: true, run: home }] });
  }
  function passView() {
    view('password', { icon: ICO.key, title: 'Change your password', back: home,
      fields: [current, { id: 'pass', label: 'New Password', type: 'password', auto: 'new-password', max: 72, hint: 'At least 8 characters' }, { id: 'pass2', label: 'Confirm New Password', type: 'password', auto: 'new-password', max: 72 }],
      btns: [{ label: 'Save', busy: 'Saving…', run: async () => {
        pwOk(val('pass'), val('pass2'));
        await call('set-password', { password: val('pass'), current: val('cur') }, true);
        await call('login', { username: account.profile.username, password: val('pass') });   // a fresh session for the new password
        toast('Password changed'); home();
      } }, { label: 'Cancel', ghost: true, run: home }] });
  }
  function questionsView() {
    view('questions', { icon: ICO.shield, title: 'Security questions', text: 'Pick two questions and answers you’ll remember.', back: home,
      fields: [{ id: 'q1', pick: QUESTIONS, value: 0 }, { id: 'a1', label: 'Answer' }, { id: 'q2', pick: QUESTIONS, value: 1 }, { id: 'a2', label: 'Answer' }, current],
      focus: 0,
      btns: [{ label: 'Save', busy: 'Saving…', run: async () => {
        const q = qa([['q1', 'a1'], ['q2', 'a2']]);
        if (q.some((x) => x.a.length < 2)) throw new Error('Answer both questions (2 characters or more).');
        await call('set-questions', { questions: q, current: val('cur') }, true); toast('Security questions saved'); home();
      } }, { label: 'Cancel', ghost: true, run: home }] });
  }
  /* ---- admins: send an announcement to every Ludo player (the server checks the caller is an admin) ---- */
  function announceView(d = {}) {
    view('announce', { icon: ICO.horn, title: 'Send an announcement', text: 'Every Ludo player sees it as a notice, guests too. Pick a type, then write it.', back: home,
      fields: [{ id: 'sev', pick: SEV_LABELS, value: d.sev ?? 0 }, { id: 'title', label: 'Title', value: d.title, max: 80 },
        { id: 'body', label: 'Message <em>optional</em>', value: d.body, max: 500, hint: 'Shown under the title. Players can open it to read all of it.' },
        { id: 'exp', pick: EXP_LABELS, value: d.exp ?? 0 }],
      focus: 0,
      btns: [{ label: 'Send to Everyone', busy: 'Sending…', run: async () => {
        const sev = S.picks.sev.value || 0, title = val('title').trim(), body = val('body').trim(), exp = S.picks.exp.value || 0;
        if (!title) throw new Error('Give it a title.');
        const r = await call('announce', { severity: SEVERITY[sev].id, title, body, hours: EXPIRY[exp].h }, true);
        toast('Announcement sent'); announced && announced(r.announcement); home();
      } }, { label: 'Sent Announcements', ghost: true, run: () => sentView() }, { label: 'Cancel', ghost: true, run: home }] });
  }
  async function sentView() {
    const r = await call('announcements', {}, true).catch((e) => { err(e.message); return null; });
    if (!r || !S) return;
    const live = r.announcements.filter((a) => !a.withdrawn && (!a.expires_at || new Date(a.expires_at) > new Date()));
    const sevLabel = (id) => (SEVERITY.find((x) => x.id === id) || SEVERITY[0]).label;
    const when = (t) => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    view('sent-ann', { icon: ICO.horn, title: 'Sent announcements', text: live.length ? 'Pick one to take it down. Players who already saw it keep it in their history.' : 'Nothing live right now.', back: () => announceView(), list: true, focus: 0,
      btns: [...live.map((a) => ({ html: `<span>${esc(a.title)}</span><em>${esc(sevLabel(a.severity))} · ${esc(when(a.created_at))}</em>`, run: () => withdrawView(a) })),
        { label: 'Back', ghost: true, run: () => announceView() }] });
  }
  function withdrawView(a) {
    view('withdraw', { icon: ICO.warn, title: 'Take this announcement down?', text: `<b>${esc(a.title)}</b>${a.body ? '<br>' + esc(a.body) : ''}`, back: sentView, focus: 0,
      btns: [{ label: 'Take Down', danger: true, busy: 'Removing…', run: async () => { await call('withdraw', { id: a.id }, true); toast('Announcement taken down'); sentView(); } },
        { label: 'Cancel', ghost: true, run: sentView }] });
  }

  function deleteView() {
    view('delete', { icon: ICO.warn, title: 'Delete your Ludo account?', text: 'Your account, friends and messages go for good. Games and saves on this computer stay.', back: home,
      fields: [current],
      btns: [{ label: 'Delete Account', danger: true, busy: 'Deleting…', run: async () => {
        await call('delete', { current: val('cur') }, true); signOut(); toast('Account deleted'); S.mode === 'setup' ? intro() : close();
      } }, { label: 'Cancel', ghost: true, run: home }] });
  }

  /* ---- open / close ---- */
  function finish() { close(); }
  function close() {
    if (!S) return;
    const done = S.done; S = null; el.classList.remove('osk');
    if (document.activeElement && el.contains(document.activeElement)) document.activeElement.blur();
    el.classList.remove('on'); done();
  }
  // mode 'setup' (start-up: sign in, create, or play as a guest) or 'manage' (from the home screen).
  // Resolves when the screen closes.
  // mode 'page': one form over the profile page (sub: email, password, questions, announce, delete), closing back to it.
  const FORMS = { email: () => emailView(), password: () => passView(), questions: () => questionsView(), announce: () => announceView(), delete: () => deleteView() };
  function run(mode = 'manage', sub) {
    if (S) return Promise.resolve();
    return new Promise((done) => {
      S = { mode, done, items: [], i: 0, btns: [] };
      el.classList.add('on');
      el.classList.toggle('over', mode === 'page');
      if (mode === 'page' && account.signedIn && FORMS[sub]) FORMS[sub]();
      else if (reset) resetFromLink();
      else if (account.signedIn) manage();
      else intro();
      if (resetError) { const m = resetError; resetError = ''; setTimeout(() => toast(m), 600); }
    });
  }
  return { run, key, close, get open() { return !!S; }, get typing() { return !!(S && document.activeElement && document.activeElement.tagName === 'INPUT' && el.contains(document.activeElement)); } };
}
