/* Ember & Empire — where the game's backend lives (Ludo's Worker, worker/ember.js).

   The routes ship on Ludo's beta build first. An installed beta copy runs on ludo.usecloak.org, whose /api is
   main's, so: try this page's own /api once; if it has no Ember routes, use the beta build's address instead.
   Once the routes are on main the first check passes and nothing else changes. No cookies are sent. */
const BETA = 'https://beta-ludo.weston07052010.workers.dev/';
let base = null;
export function apiBase() {
  if (!base) base = (async () => {
    const here = new URL('/', location.href).href;
    try {
      const r = await fetch(new URL('api/ember/pool', here), { cache: 'no-store', signal: AbortSignal.timeout(5000) });
      if (r.ok) return here;
    } catch {}
    return BETA;
  })();
  return base;
}
export async function api(path, { method = 'GET', body, timeout = 15000 } = {}) {
  const url = new URL('api/ember/' + path, await apiBase());
  const res = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body && JSON.stringify(body), cache: 'no-store', signal: AbortSignal.timeout(timeout) });
  const j = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, j };
}
