/* Announcements from Ludo's admins (sent from Settings › Users and Accounts › Announcements; the `account`
   edge function checks the sender is an admin). Everyone reads live ones straight from the table (RLS:
   not withdrawn, not expired, last 14 days). Polled on start, every 90 s while Ludo is visible and online,
   and when the tab comes back. Each is shown once per browser. A browser's first check only shows what's
   under a day old (and anything critical) so a fresh install isn't buried in old news. */
import { SUPABASE } from './account.js';

const SEEN = 'ludo.announce.seen', EVERY = 90e3, DAY = 864e5;
let seen = (() => { try { return JSON.parse(localStorage.getItem(SEEN)); } catch (e) { return null; } })();
const first = !seen;
seen = seen || [];
const save = () => { try { localStorage.setItem(SEEN, JSON.stringify(seen.slice(-200))); } catch (e) {} };

export function startAnnouncements(show) {
  let timer = 0, busy = false, firstRun = first;
  async function check() {
    if (busy || !navigator.onLine || document.hidden) return;
    busy = true;
    try {
      const r = await fetch(`${SUPABASE.url}/rest/v1/announcements?select=id,severity,title,body,created_at&order=created_at.asc&limit=20`,
        { headers: { apikey: SUPABASE.key, Authorization: 'Bearer ' + SUPABASE.key }, cache: 'no-store' });
      if (!r.ok) return;
      const list = await r.json();
      const fresh = list.filter((a) => !seen.includes(a.id));
      fresh.forEach((a) => seen.push(a.id));
      if (fresh.length) save();
      fresh.filter((a) => !firstRun || a.severity === 'critical' || Date.now() - new Date(a.created_at) < DAY)
        .sort((a, b) => (b.severity === 'critical') - (a.severity === 'critical')).forEach(show);   // critical first
      firstRun = false;
    } catch (e) { /* offline or blocked: try again next round */ }
    finally { busy = false; }
  }
  const loop = () => { clearInterval(timer); timer = setInterval(check, EVERY); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { check(); loop(); } });
  addEventListener('online', check);
  check(); loop();
  // the admin's own send shows straight away, with no wait for the next round
  return { check, mark(a) { if (a && !seen.includes(a.id)) { seen.push(a.id); save(); show(a); } } };
}
