/* Ludo accounts: the client for the `account` edge function (supabase/functions/account). Username + password; email
   optional (the easy way back in); two security questions as the other way back in. Guests can play, but their saves
   only live in this browser; signed-in saves sync (src/sync.js). The screens are in shells/forms.js. */
const SB = 'https://ueveeulategzpqgluvam.supabase.co';
const KEY = 'sb_publishable_xnjptYKJu0rBW3cgoACOUw_c78IGA27';
const FN = SB + '/functions/v1/account';
export const SUPABASE = { url: SB, key: KEY };
const LS = { session: 'ludo.session', profile: 'ludo.profile', guest: 'ludo.guest' };
export const QUESTIONS = [
  'What was the name of your first pet?',
  'What city were you born in?',
  'What was the first game you ever played?',
  'What is your favourite food?',
  'What was the name of your first school?',
  'What was the make of your first car or bike?',
  "What is your oldest cousin's first name?",
  'What street did you grow up on?',
];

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
  playAsGuest() { write(LS.guest, Date.now()); changed(); },
};

/* ---------- a password reset link from the email lands here: #access_token=…&type=recovery ---------- */
let reset = null, resetError = '';
{
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get('type') === 'recovery' && h.get('access_token')) reset = h.get('access_token');
  else if (h.get('error_code') || (h.get('error') && !h.get('save'))) resetError = h.get('error_code') === 'otp_expired' ? 'That reset link has expired. Ask for a new one.' : 'That reset link didn’t work. Ask for a new one.';
  if (reset || resetError) history.replaceState(null, '', location.pathname + location.search);
}
export const resetLink = { get token() { return reset; }, get error() { const e = resetError; resetError = ''; return e; }, drop() { reset = null; } };
// save a new password with the link's own short-lived session, then sign in with it. Resolves to the username, or null.
export async function resetPassword(password) {
  const r = await fetch(SB + '/auth/v1/user', { method: 'PUT', headers: { apikey: KEY, Authorization: 'Bearer ' + reset, 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) }).catch(() => null);
  if (!r || !r.ok) { const j = r ? await r.json().catch(() => ({})) : {}; throw new Error(/same|different/i.test(j.msg || j.message || '') ? 'Pick a password you haven’t used before.' : r && r.status === 401 ? 'That reset link has expired. Ask for a new one.' : 'Couldn’t save the password. Try again.'); }
  const u = await r.json(); reset = null;
  return (u.user_metadata && u.user_metadata.username) || null;
}

// announcement types, in the order the picker shows them
export const SEVERITY = [
  { id: 'general', label: 'General announcement' },
  { id: 'info', label: 'Informational warning' },
  { id: 'status', label: 'Status update' },
  { id: 'critical', label: 'Critical' },
];
