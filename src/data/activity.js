/* Notifications: every notice Ludo has shown on this device, newest first, kept in localStorage (there's no
   server-side history yet). `act` is the action that opens it again. */
import { redraw } from '../core/state.js';
import { account } from '../account.js';

const LS = 'ludo.notices', MAX = 60;
let L = (() => { try { return JSON.parse(localStorage.getItem(LS)) || []; } catch (e) { return []; } })();
const save = () => { try { localStorage.setItem(LS, JSON.stringify(L)); } catch (e) {} };
const uid = () => account.profile?.id || '';
const own = (n) => !n.uid || n.uid === uid();          // a friend's message belongs to the account it came to

export function log({ title, text, icon, sev, act, personal, body }) {
  L = [{ id: Date.now().toString(36) + L.length, at: Date.now(), title, text, icon, sev, act, body, uid: personal ? uid() : '', seen: false }, ...L].slice(0, MAX);
  save(); redraw();
}
export const notices = () => L.filter(own);
export const unseen = () => L.filter((n) => !n.seen && own(n)).length;
export function markSeen() { if (!unseen()) return; L.forEach((n) => { if (own(n)) n.seen = true; }); save(); redraw(); }
export function clear() { L = L.filter((n) => !own(n)); save(); redraw(); }
