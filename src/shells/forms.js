/* Forms: signing in, making an account, looking after it, and connecting a controller. One layer whose card is
   swapped as you go (a step is { icon, title, text, fields, btns, back }), so the same flow works with keys, a
   controller or a thumb, over the start-up or over any page. */
import { S, openLayer, closeLayer, layer, redrawNow, redraw } from '../core/state.js';
import { html, raw } from '../core/dom.js';
import { ico, mark, key } from '../core/glyphs.js';
import { on, onMenu, onField } from '../core/actions.js';
import { at, face, ib } from './parts.js';
import * as focus from '../core/focus.js';
import { toast } from '../core/overlays.js';
import { sfx } from '../sfx.js';
import { account, call, signOut, QUESTIONS, SEVERITY, resetLink, resetPassword } from '../account.js';
import { announced } from '../data/news.js';

const F = (id) => 'f:' + id;
const val = (id) => S.text[F(id)] || '';
let L = null;                                                // the open form layer

/* ---------- the layer ---------- */
export function openForm(first) {
  if (L) return Promise.resolve();
  return new Promise((done) => {
    L = openLayer({ kind: 'form', step: null, picks: {}, back: () => back(), closed: () => { L = null; for (const k of Object.keys(S.text)) if (k.startsWith('f:')) delete S.text[k]; done(); } });
    first();
  });
}
export const closeForm = () => { if (L) { const o = layer('osk'); if (o) closeLayer(o); closeLayer(L); } };
export function step(o) {
  if (!L) return;
  const osk = layer('osk'); if (osk) closeLayer(osk);
  for (const f of o.fields || []) { if (f.pick) L.picks[f.id] ??= f.value || 0; else if (f.value != null || f.type === 'password') S.text[F(f.id)] = f.value || ''; }
  Object.assign(L, { step: o, err: '', busy: null, hint: {}, n: (L.n || 0) + 1, dir: L.back1 ? -1 : 1, back1: false });
  redrawNow();
  const f = (o.fields || [])[0];
  focus.set(o.at || (f ? (f.pick ? 'fp:' : 'fi:') + f.id : 'fb:0'), { quiet: true });
  if (f && !f.pick && S.mod !== 'pad' && S.mod !== 'touch') document.querySelector(`[data-key="fi:${o.at ? o.at.slice(3) : f.id}"]`)?.focus();
}
function back() { const b = L.step?.back; if (L.busy != null) return; if (!b) return sfx.bump(0); sfx.back(); L.back1 = true; b(); }
function fail(m) { if (!L) return; L.err = m; sfx.error(); redrawNow(); }
async function press(i) {
  const l = L, b = l && l.step.btns[i]; if (!b || l.busy != null || (b.wait && b.wait())) return;
  sfx.select(); l.err = '';
  if (!b.busy) return b.run();
  l.busy = i; redrawNow(); const n = l.n;
  try { await b.run(); if (L === l && l.n === n) { l.busy = null; redraw(); } }
  catch (e) { if (L === l) { l.busy = null; fail(e.message); } }
}
const order = () => (L.step.fields || []).filter((f) => !f.pick).map((f) => f.id);
onField({ f: { input: (id) => { if (!L) return; L.err = ''; L.step.onInput?.(id); }, enter: (id) => {       // Enter goes on: the next field, then the first button
  if (!L) return; const O = order(), next = O[O.indexOf(id) + 1];
  if (!next) return press(0);
  focus.set('fi:' + next, { quiet: true }); if (S.mod !== 'pad') document.querySelector(`[data-key="fi:${next}"]`)?.focus();
} } });
onMenu({ fpick: (id) => { const f = L.step.fields.find((x) => x.id === id), used = L.step.fields.filter((x) => x.pick === f.pick && x !== f).map((x) => L.picks[x.id]); return { title: f.label, items: f.pick.map((t, i) => ({ label: t, on: L.picks[id] === i, off: used.includes(i), run: () => { L.picks[id] = i; redraw(); } })) }; } });
on({ fbtn: (i) => press(+i), fback: () => back(), freveal: () => { L.show = !L.show; redrawNow(); } });
export function formView(l) {
  const o = l.step; if (!o) return '';
  const field = (f) => f.pick ? html`<button class="fld pickf" ${at('fp:' + f.id, 'menu:fpick:' + f.id)}><small>${f.label}</small><span>${f.pick[l.picks[f.id]]}</span>${ico('drop')}</button>`
    : html`<label class="fld"><small>${f.label}${f.opt ? html` <i>${f.opt}</i>` : ''}</small><input ${at('fi:' + f.id)} data-field="${F(f.id)}" type="${f.type === 'password' && l.show ? 'text' : f.type || 'text'}" value="${val(f.id)}" maxlength="${f.max || 80}" aria-label="${f.label}" autocomplete="${f.auto || 'off'}" autocapitalize="off" spellcheck="false">${f.hint || l.hint[f.id] ? html`<em class="${l.hint[f.id]?.[1] || ''}">${l.hint[f.id]?.[0] || f.hint}</em>` : ''}</label>`;
  const pw = (o.fields || []).some((f) => f.type === 'password'), list = o.list;
  return html`<div class="scrim deep"></div><section class="form ${list ? 'aslist' : ''}" role="dialog" aria-modal="true" aria-label="${o.title}"><div class="fin" data-scroll="y" data-pane="step" data-key="fs${l.n}">
    ${o.back ? html`<div class="fback">${ib('back', 'Back', 'fback', 'fback:')}</div>` : ''}
    <header>${o.who ? face(o.who, { c: 'huge' }) : o.icon === 'mark' ? mark('huge') : html`<span class="ficon">${ico(o.icon)}</span>`}<h2>${o.title}</h2>${o.text ? html`<p>${o.text}</p>` : ''}${o.body || ''}</header>
    ${o.fields ? html`<div class="flds" data-g="flds" data-dir="y">${o.fields.map(field)}${pw ? html`<button class="reveal" ${at('freveal', 'freveal:')}>${ico('eye')}${l.show ? 'Hide' : 'Show'} password</button>` : ''}</div>` : ''}
    <p class="ferr" role="alert">${l.err}</p>
    <div class="btns" data-g="fbtns" data-dir="${list ? 'y' : 'grid'}">${o.btns.map((b, i) => html`<button class="btn ${b.ghost ? 'quiet' : i ? '' : 'main'} ${b.danger ? 'danger' : ''}" ${at('fb:' + i, 'fbtn:' + i, { off: !!(b.wait && b.wait()) })}>${b.icon ? ico(b.icon) : ''}${l.busy === i ? html`<i class="spin"></i>${b.busy}` : typeof b.label === 'function' ? b.label() : b.label}${b.value ? html`<em>${b.value}</em>` : ''}</button>`)}</div></div></section>`;
}

/* ---------- checks shared by the forms ---------- */
const USER = /^[a-z0-9_]{3,16}$/i;
function pwOk(a, b) { if (a.length < 8) throw new Error('Use at least 8 characters for your password.'); if (a !== b) throw new Error('The passwords don’t match.'); }
const qa = () => [['q1', 'a1'], ['q2', 'a2']].map(([q, a]) => ({ q: QUESTIONS[L.picks[q]], a: val(a).trim() }));
const newPw = [{ id: 'pass', label: 'New password', type: 'password', auto: 'new-password', max: 72, hint: 'At least 8 characters' }, { id: 'pass2', label: 'New password again', type: 'password', auto: 'new-password', max: 72 }];
const PERKS = html`<ul class="perks"><li><b>Free</b>Always</li><li><b>No email or phone</b>Just a username and password</li><li><b>Friends and messages</b>Unlocked with an account</li></ul>`;

/* ---------- signed out ---------- */
let mode = 'manage';
function intro() {
  const setup = mode === 'setup';
  step({ icon: 'mark', title: setup ? 'Who’s playing?' : 'Sign in to Ludo', text: 'Sign in to the account you have, or make a free one. Your saves, friends and messages come with you.', body: PERKS, back: setup ? null : closeForm,
    btns: [{ label: 'Sign In', run: () => signInStep() }, { label: 'Create Account', run: () => create1({}) }, { label: setup ? 'Play as Guest' : 'Not Now', ghost: true, run: setup ? guest : closeForm }] });
}
function guest() {
  let left = 3; const n = (L.n || 0) + 1;
  step({ icon: 'warn', title: 'Play as a guest?', text: 'Guest saves are kept only in this browser. If its data is cleared they’re gone, and there’s no way to get them back.', back: intro,
    btns: [{ label: 'Create Account', run: () => create1({}) }, { label: 'Sign In', run: () => signInStep() }, { label: () => left > 0 ? `Continue as Guest (${left})` : 'Continue as Guest', ghost: true, wait: () => left > 0, run: () => { account.playAsGuest(); closeForm(); } }] });
  const t = setInterval(() => { if (!L || L.n !== n || --left <= 0) clearInterval(t); redraw(); }, 1000);
}
function signInStep(name = '') {
  step({ icon: 'user', title: 'Sign in', back: intro, at: name ? 'fi:pass' : '',
    fields: [{ id: 'user', label: 'Username', auto: 'username', value: name, max: 16 }, { id: 'pass', label: 'Password', type: 'password', auto: 'current-password', max: 72 }],
    btns: [{ label: 'Sign In', busy: 'Signing in', run: async () => {
      if (!val('user').trim() || !val('pass')) throw new Error('Enter your username and password.');
      await call('login', { username: val('user'), password: val('pass') }); welcome();
    } }, { label: 'Forgot Password', ghost: true, run: () => forgot(val('user')) }] });
}
function create1(d) {
  let tm = 0;
  step({ icon: 'user', title: 'Create your account', text: 'Pick a name your friends will know you by.', back: intro,
    fields: [{ id: 'user', label: 'Username', auto: 'username', value: d.username || '', max: 16, hint: '3 to 16 letters, numbers or underscores' }, { id: 'pass', label: 'Password', type: 'password', auto: 'new-password', value: d.password, max: 72, hint: 'At least 8 characters' },
      { id: 'pass2', label: 'Password again', type: 'password', auto: 'new-password', value: d.password, max: 72 }, { id: 'email', label: 'Email', opt: 'optional, recommended', type: 'email', auto: 'email', value: d.email || '', max: 254, hint: 'Only used to get you back in. Never shown to anyone.' }],
    onInput: (id) => {
      if (id !== 'user') return; const u = val('user').trim(), l = L; clearTimeout(tm); delete l.hint.user; if (!USER.test(u)) return;
      tm = setTimeout(async () => { try { const r = await call('available', { username: u }); if (L === l && val('user').trim() === u) { l.hint.user = r.available ? [`${u} is available`, 'ok'] : [`${u} is taken`, 'bad']; redraw(); } } catch (e) {} }, 400);
    },
    btns: [{ label: 'Next', busy: 'Checking', run: async () => {
      const u = val('user').trim(), email = val('email').trim();
      if (!USER.test(u)) throw new Error('Usernames are 3 to 16 letters, numbers or underscores.');
      pwOk(val('pass'), val('pass2'));
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new Error('That email doesn’t look right.');
      const r = await call('available', { username: u }); if (!r.available) throw new Error(r.reason || 'That username is taken.');
      create2({ ...d, username: u, password: val('pass'), email });
    } }] });
}
const QF = (d = {}) => [{ id: 'q1', label: 'First question', pick: QUESTIONS, value: 0 }, { id: 'a1', label: 'Your answer', value: d.a1 || '' }, { id: 'q2', label: 'Second question', pick: QUESTIONS, value: 1 }, { id: 'a2', label: 'Your answer', value: d.a2 || '' }];
function create2(d) {
  step({ icon: 'shield', title: 'Two security questions', text: d.email ? 'A second way back in if you ever lose your password.' : 'You didn’t add an email, so these are your only way back in if you forget your password. Pick answers you’ll remember.', back: () => create1({ ...d, a1: val('a1'), a2: val('a2') }), fields: QF(d),
    btns: [{ label: 'Create Account', busy: 'Creating', run: async () => {
      const q = qa(); if (q.some((x) => x.a.length < 2)) throw new Error('Answer both questions (2 characters or more).');
      await call('signup', { username: d.username, password: d.password, email: d.email, questions: q }); welcome(true);
    } }] });
}
function welcome(isNew) {
  const p = account.profile; sfx.ready();
  if (!isNew && mode !== 'setup') { toast(`Signed in as ${p.display_name}`); return closeForm(); }
  step({ who: p, title: `${isNew ? 'Welcome to Ludo' : 'Welcome back'}, ${p.display_name}`, text: isNew ? 'Your account is ready. Friends and messages are unlocked.' : p.has_email ? 'You’re signed in.' : 'You’re signed in. Add an email in Settings so you can always get back in.', btns: [{ label: 'Continue', run: closeForm }] });
}
function forgot(name) {
  step({ icon: 'key', title: 'Forgot your password?', text: 'Enter your username and we’ll find the ways back in.', back: () => signInStep(), fields: [{ id: 'user', label: 'Username', auto: 'username', value: name, max: 16 }],
    btns: [{ label: 'Next', busy: 'Looking', run: async () => { const u = val('user').trim(); if (!u) throw new Error('Enter your username.'); ways(u, await call('recover-start', { username: u })); } }] });
}
function ways(u, r) {
  step({ icon: 'key', title: 'Get back in', text: r.email ? 'Answer your security questions, or we’ll email a reset link to the address on your account.' : 'Answer your security questions to set a new password.', back: () => forgot(u),
    btns: [r.questions.length && { label: 'Answer Security Questions', run: () => answers(u, r.questions) },
      r.email && { label: 'Email Me a Reset Link', busy: 'Sending', run: async () => { await call('recover-email', { username: u, redirect: location.origin + location.pathname }); sent(u); } },
      !r.questions.length && !r.email && { label: 'Try Another Username', run: () => forgot('') }].filter(Boolean) });
}
function answers(u, qs) {
  step({ icon: 'shield', title: 'Your security questions', back: () => forgot(u), fields: [...qs.map((q, i) => ({ id: 'x' + i, label: q, value: '' })), ...newPw],
    btns: [{ label: 'Reset Password', busy: 'Checking', run: async () => {
      const a = qs.map((_, i) => val('x' + i).trim()); if (a.some((x) => !x)) throw new Error('Answer each question.');
      pwOk(val('pass'), val('pass2')); await call('recover-answers', { username: u, answers: a, password: val('pass') }); toast('Password changed'); welcome();
    } }] });
}
const sent = (u) => step({ icon: 'mail', title: 'Check your email', text: 'If that account has an email, a reset link is on its way. Open it on this device to set a new password.', back: () => signInStep(u), btns: [{ label: 'OK', run: () => signInStep(u) }] });
const fromLink = () => step({ icon: 'key', title: 'Set a new password', back: () => { resetLink.drop(); intro(); }, fields: newPw,
  btns: [{ label: 'Save Password', busy: 'Saving', run: async () => { pwOk(val('pass'), val('pass2')); const pw = val('pass'), name = await resetPassword(pw); if (name) { await call('login', { username: name, password: pw }); toast('Password changed'); welcome(); } else { toast('Password changed. Sign in with it now'); signInStep(); } } }] });

/* ---------- signed in ---------- */
const cur = { id: 'cur', label: 'Current password', type: 'password', auto: 'current-password', max: 72 };
const FORMS = {
  email() {
    const p = account.profile;
    step({ icon: 'mail', title: p.has_email ? 'Change your email' : 'Add an email', text: 'Only used to get you back in if you forget your password. Leave it empty to remove it.', back: closeForm, fields: [{ id: 'email', label: 'Email', type: 'email', auto: 'email', max: 254, value: '' }, cur],
      btns: [{ label: 'Save', busy: 'Saving', run: async () => {
        const e = val('email').trim(); if (!e && !p.has_email) throw new Error('Enter an email.'); if (!e && !p.questions.length) throw new Error('Set security questions before removing your email.');
        await call('set-email', { email: e, current: val('cur') }, true); sfx.ready(.7); toast(e ? 'Email saved' : 'Email removed'); closeForm();
      } }] });
  },
  password() {
    step({ icon: 'key', title: 'Change your password', back: closeForm, fields: [cur, ...newPw], btns: [{ label: 'Save', busy: 'Saving', run: async () => {
      pwOk(val('pass'), val('pass2')); await call('set-password', { password: val('pass'), current: val('cur') }, true);
      await call('login', { username: account.profile.username, password: val('pass') });          // a fresh session for the new password
      sfx.ready(.7); toast('Password changed'); closeForm();
    } }] });
  },
  questions() {
    step({ icon: 'shield', title: 'Security questions', text: 'Pick two questions and answers you’ll remember.', back: closeForm, fields: [...QF(), cur], btns: [{ label: 'Save', busy: 'Saving', run: async () => {
      const q = qa(); if (q.some((x) => x.a.length < 2)) throw new Error('Answer both questions (2 characters or more).');
      await call('set-questions', { questions: q, current: val('cur') }, true); sfx.ready(.7); toast('Security questions saved'); closeForm();
    } }] });
  },
  delete() {
    step({ icon: 'warn', title: 'Delete your account?', text: 'Your account, friends and messages go for good. Games and saves on this device stay.', back: closeForm, fields: [cur], btns: [{ label: 'Delete Account', danger: true, busy: 'Deleting', run: async () => { await call('delete', { current: val('cur') }, true); signOut(); sfx.remove(); toast('Account deleted'); closeForm(); } }, { label: 'Keep It', ghost: true, run: closeForm }] });
  },
  announce() { announceStep({}); },
};
const EXPIRY = [['Stays up for 14 days', 0], ['Expires in 1 hour', 1], ['Expires in 1 day', 24], ['Expires in 3 days', 72]], SEVS = SEVERITY.map((x) => x.label), EXPS = EXPIRY.map((x) => x[0]);
function announceStep() {
  step({ icon: 'horn', title: 'Send an announcement', text: 'Every Ludo player sees it as a notice, guests too.', back: closeForm, at: 'fi:title',
    fields: [{ id: 'sev', label: 'Type', pick: SEVS }, { id: 'title', label: 'Title', max: 80 }, { id: 'body', label: 'Message', opt: 'optional', max: 500, hint: 'Shown under the title. Players can open it to read all of it.' }, { id: 'exp', label: 'How long', pick: EXPS }],
    btns: [{ label: 'Send to Everyone', busy: 'Sending', run: async () => {
      const title = val('title').trim(); if (!title) throw new Error('Give it a title.');
      const r = await call('announce', { severity: SEVERITY[L.picks.sev].id, title, body: val('body').trim(), hours: EXPIRY[L.picks.exp][1] }, true);
      toast('Announcement sent'); announced(r.announcement); closeForm();
    } }, { label: 'Sent Announcements', busy: 'Loading', run: sentAnn }] });
}
async function sentAnn() {
  const r = await call('announcements', {}, true), live = r.announcements.filter((a) => !a.withdrawn && (!a.expires_at || new Date(a.expires_at) > new Date()));
  step({ icon: 'horn', title: 'Sent announcements', text: live.length ? 'Pick one to take it down. Players who already saw it keep it in their history.' : 'Nothing live right now.', back: announceStep, list: true,
    btns: live.length ? live.map((a) => ({ label: a.title, value: (SEVERITY.find((x) => x.id === a.severity) || SEVERITY[0]).label, run: () => takeDown(a) })) : [{ label: 'Back', run: announceStep }] });
}
const takeDown = (a) => step({ icon: 'warn', title: 'Take this down?', text: [a.title, a.body].filter(Boolean).join('. '), back: () => sentAnn().catch(() => announceStep()), btns: [{ label: 'Take Down', danger: true, busy: 'Removing', run: async () => { await call('withdraw', { id: a.id }, true); sfx.remove(); toast('Announcement taken down'); await sentAnn(); } }] });

export const accountForm = (id) => { mode = 'manage'; return openForm(FORMS[id]); };
export function signInFlow(m = 'manage') {
  mode = m; const e = resetLink.error; if (e) setTimeout(() => toast(e), 600);
  if (!resetLink.token && account.signedIn) return Promise.resolve();
  return openForm(resetLink.token ? fromLink : intro);
}
