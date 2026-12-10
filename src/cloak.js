/* Cloak for Ludo apps and games: one client for Cloak's models, through Ludo's gateway (/api/cloak, worker/cloak.js).
   No keys, no model names, no Cloak URLs in apps: pass your app id and a model role.

     import * as cloak from '/src/cloak.js';           // from an installed app (same origin as Ludo)
     const { text } = await cloak.chat({ app: 'encore', prompt: 'Name three jazz standards' });
     const { json } = await cloak.chat({ app: 'encore', model: 'smart', system: '…', messages, json: true });
     const { items } = await cloak.search({ app: 'encore', query: 'toto africa midi' });

   model: 'fast' (default, Nemotron 3 Super) or 'smart' (Nemotron 3 Ultra), as allowed for the app in worker/cloak.js.
   Errors throw an Error with .code (rate_limited, unknown_app, model_not_allowed, cloak_error, offline) and .status. */
const BASE = new URL('../api/cloak/', import.meta.url);

async function post(route, body, signal) {
  if (!navigator.onLine) throw Object.assign(new Error('You’re offline.'), { code: 'offline', status: 0 });
  const r = await fetch(new URL(route, BASE), {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.message || `Cloak request failed (${r.status})`), { code: j.error || 'error', status: r.status });
  return j;
}

export const chat = ({ signal, ...o }) => post('chat', o, signal);
export const search = ({ signal, ...o }) => post('search', o, signal);
