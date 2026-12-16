# Ludo's Worker (`/api`)

The `ludo` Cloudflare Worker serves the static site from `_site` (Workers Assets) and runs this code **only for `/api/*`**
(`run_worker_first`), so the shell stays as cheap as before. Same deploy as always: push to `main`.

## Cloak gateway: `/api/cloak` (`cloak.js`)
Any Ludo app or game can use Cloak's models. No keys (Cloak's `/v1/chat` and `/v1/search` are public), no model names, no Cloak URLs in app code.

**From an app/game page** (installed apps run same-origin under `/installed/<id>/`):
```js
import * as cloak from '/src/cloak.js';
const { text } = await cloak.chat({ app: 'encore', prompt: 'Suggest three songs like Africa by Toto' });
const { json } = await cloak.chat({ app: 'encore', model: 'smart', system: 'You are…', messages: [{ role: 'user', content: '…' }], json: true });
const { items } = await cloak.search({ app: 'encore', query: '…' });
```
Raw HTTP: `POST /api/cloak/chat` `{ app, model?, system?, messages | prompt, maxTokens?, json? }` → `{ text }` / `{ json }`; `POST /api/cloak/search` `{ app, query }` → `{ items }`.
Errors: `{ error, message }`. Codes: `unknown_app` 403, `model_not_allowed` 403, `origin` 403, `rate_limited` 429, `cloak_error` 502, `bad_model_output` 502.

**Model roles:** `fast` = Cloak tier `kairos-fast` (Nemotron 3 Super), `smart` = `kairos` (Nemotron 3 Ultra 550B, Super as backup). Change the mapping in `MODELS`, never in apps.

**Add an app:** one line in `APPS` in `cloak.js`: allowed roles, token cap, limit tier (`low` 8/min/IP, `high` 30/min/IP), search on/off.
**Guards:** origin check (Ludo's own origin, localhost, `EXTRA_ORIGINS`), per app+IP rate limits, token caps, message size caps.
Worker-side code (an app backend) calls `cloakChat` / `cloakSearch` directly, and pulls files and pages through Cloak's server with `cloakRaw(env, app, url)` / `cloakRead(env, app, url)` (app needs `fetch: true`; Cloak blocks private addresses, 10 MB cap).

Calls draw on cloak-api's NVIDIA free-tier key pool, shared with Cloak chat: keep caches in front of anything repeatable.

## App backends
- `/api/encore/*`: Encore (`encore/`, contract in `encore/README.md`).
- `/api/live/*`: Ludo Live (`live.js`), multiplayer for any game. `GET /api/live/status`, `GET /api/live/rooms?game=`, WebSocket `/api/live/ws` (subprotocols `ludo-live` + `bearer.<Ludo access token>`). The account is checked here; the socket goes to Cloak Brain through the `BLINKS` binding. Games use the SDK, `src/live.js`.

- `/api/ember/*`: Ember & Empire (`ember.js`): creature minds through the Cloak gateway (app `ember-empire`, 70 calls/min for the whole game), then a pool of donated NVIDIA keys (AES-GCM under secret `EMBER_VAULT_KEY`, KV `ember:key:*`). Contract in `apps/ember-empire/docs/minds-worker-route.md`.

## Local dev
`python3 -m http.server` has no `/api`. For the full thing: `sh tools/build.sh && npx wrangler dev` (http://localhost:8787).
