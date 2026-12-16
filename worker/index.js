/* Ludo's Worker. Static files are served by Workers Assets without touching this code
   (wrangler.jsonc `run_worker_first: ["/api/*"]`); only /api/* lands here.
     /api/cloak/*    Cloak gateway for every app and game (cloak.js)
     /api/encore/*   Encore's backend (encore/)
     /api/live/*     Ludo Live, multiplayer for any game (live.js → Cloak Brain)
     /api/ember/*    Ember & Empire: creature minds and donated NVIDIA keys (ember.js) */
import { send, cors } from './http.js';
import { handleCloak } from './cloak.js';
import { handleEncore } from './encore/index.js';
import { handleLive } from './live.js';
import { handleEmber } from './ember.js';

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url), path = url.pathname;
    const pub = /^\/api\/encore\/(audio|stem|midi|sf)\//.test(path);
    const h = cors(req, env, pub);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    try {
      let res;
      if (path === '/api/health') res = send({ ok: true, cloak: env.CLOAK ? 'service-binding' : env.CLOAK_API_BASE });
      else if (path.startsWith('/api/cloak/')) res = await handleCloak(req, env, path);
      else if (path.startsWith('/api/encore/')) res = await handleEncore(req, env, ctx, url);
      else if (path === '/api/live' || path.startsWith('/api/live/')) res = await handleLive(req, env, url);
      else if (path.startsWith('/api/ember/')) res = await handleEmber(req, env, path);
      else if (path.startsWith('/api/')) res = send({ error: 'not_found' }, 404);
      else res = await env.ASSETS.fetch(req);
      if (res.status === 101) return res;   // a WebSocket (Ludo Live) goes back untouched
      if (Object.keys(h).length) { res = new Response(res.body, res); for (const [k, v] of Object.entries(h)) res.headers.set(k, v); }
      return res;
    } catch (e) {
      return send({ error: e.code || 'server_error', message: e.message }, e.status || 500, h);
    }
  },
};
