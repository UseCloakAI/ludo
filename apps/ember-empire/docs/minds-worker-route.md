# Minds Worker route

Live on Ludo's beta build as `worker/ember.js` (Ludo's own Worker, not the Cloak Worker). With Thinking minds
on, the game asks this route and thinks locally whenever it fails or is busy. `?minds=local` keeps it local.

## What it does now

- `POST /api/ember/think` (`thought`, `council`, `lore`). Origin-checked like `/api/cloak`, 20 calls a minute per IP.
- Thinking goes through the Cloak gateway first (`cloakChat`, app `ember-empire`, role `fast`), on Cloak's own
  keys, held to 70 calls a minute for the whole game. Past that, or if Cloak fails, a donated key is used
  directly with NVIDIA (35 a minute per key). Nothing left: `429`, and the game rests the cloud for 20 s.
- `POST /api/ember/keys { key }` donates a key: format check, one 1-token call to NVIDIA (only 401/403 counts
  as refused), then AES-GCM under `EMBER_VAULT_KEY` into KV `ember:key:<id>`. The browser gets back only a
  masked key and a removal code; KV holds only the code's hash. `POST /api/ember/keys/remove { id, token }`.
  A key NVIDIA later refuses is deleted. `GET /api/ember/pool` → `{ cloud, donors, donations }`.
- Rate limits are Workers ratelimit bindings in production (`EMBER_RL_*`); on previews (beta) those bindings
  don't exist, so a per-isolate count stands in.

## Setup

- Secret `EMBER_VAULT_KEY` on the `ludo` Worker: 32 random bytes, base64 (`openssl rand -base64 32`). Without it
  donations answer `503 not_set_up`; cloud thinking through Cloak still works.
- Optional var `EMBER_NV_MODEL`: the NVIDIA model for donated keys. Unset, the Worker picks the first Nemotron
  Super from NVIDIA's model list and caches it in KV for a day.
- An installed beta copy runs on ludo.usecloak.org, whose `/api` is main's, so the game (`js/api.js`) checks
  its own `/api/ember/pool` once and otherwise calls the beta build's address. No cookies are sent.

## Original draft (kept for reference)

### Route

`POST /api/ember/think`, admin-only (same session check as other admin routes), same origin, cookies included.

### Request

```json
{ "kind": "thought", "world": { "species": "Kin", "age": "Bronze Age", "season": "autumn" },
  "items": [ { "id": 12, "name": "Moash", "stage": "adult", "age": 31, "hunger": 0.4, "sick": false, "cold": false,
               "mood": { "fear": 10, "anger": 0, "joy": 40, "grief": 0 }, "curiosity": 0.6,
               "mate": "Kava", "kid": null, "lost": null, "raidedBy": null, "metWith": "Oru",
               "season": "autumn", "weather": "rain", "fire": true, "wants": "flint", "untried": "red stone",
               "memories": ["..."], "knows": ["fire", "flake", "copper"], "stores": ["food", "wood"], "fresh": false } ] }
```

Up to 6 items per request. `fresh: true` means the person's last few thoughts were rejected; start their
prompt with no prior thoughts.

```json
{ "kind": "council", "world": { ... },
  "council": { "pop": 14, "foodDays": 9, "roomShort": 2, "unexplored": 3, "untried": true, "strength": 1.3,
               "tribes": [ { "id": 1, "name": "Oru", "trust": 42, "trades": 2, "raids": 0 } ] } }
```

### Response

```json
{ "results": [ { "thought": "first person, one or two sentences", "intent": "food|build|craft|explore|kin|rest", "weight": 0.0 } ] }
{ "result": { "stance": { "1": "welcome|wary|avoid" }, "focus": "food|build|craft|explore|kin" } }
```

Results are in the same order as `items`. Anything malformed is dropped and that person thinks locally.
Return `429` when over the rate limit; the game rests the cloud for 20 s and keeps thinking locally.

### Lore (one call per later-era planet)

```json
{ "kind": "lore", "lore": { "people": "Gehamani", "town": "Khelakhum", "myth": "…", "chronicle": ["line", "line", "…"] } }
{ "result": { "myth": "reworded myth", "chronicle": ["reworded line", "…"] } }
```

The Lorekeeper only rewords. `js/lore.js` writes the whole past locally first (language, names, places,
belief, chronicle) and keeps it if the call fails. A reworded line is kept only if it brings in no new
capitalised names, stays near the original length and passes the out-of-world check; otherwise the local
line stays. Prompt shape: "Rewrite each line as a chronicler of this people would tell it. Keep every name,
number and fact. Plain words, one or two sentences each. Return JSON."

## Model and keys

- Model: the free Nemotron model from the plan, via NVIDIA's OpenAI-compatible chat completions endpoint.
  Confirm the exact model id before wiring.
- Two keys on separate accounts, stored as Worker secrets (for example `NVIDIA_KEY_A`, `NVIDIA_KEY_B`),
  used round-robin. Never sent to the client.
- Budget: 70 requests a minute for the game (keys share with Cloak chat, which keeps about 10). The game
  already holds itself to 70/min with a token bucket; the Worker should enforce it too, per account, with a
  KV or Durable Object counter.

## Prompt shape (thought)

System: each person is a living member of a small band. They speak only of what they have seen, own and
know (`knows`, `stores`, `memories`). Plain first person, one or two sentences, no modern words. Reply as
JSON only. One user message carries all items; ask for a JSON array in the same order.

## What the game checks anyway (the Warden, `js/minds.js`)

Everything returned is checked before it touches the world, so the route does not need to be perfect:
out-of-world words (AI, game, model, ...), despair ("nothing is real"), things the band doesn't know yet
(iron before iron), things no band here has (wheels, cities, money, clocks), and near-repeats of the
person's last five thoughts. Three bad answers in a row mark the person `fresh` for a clean context.

## Draft handler

```js
// worker: route sketch, not wired
async function emberThink(req, env) {
  if (!(await isAdmin(req, env))) return new Response('forbidden', { status: 403 });
  if (!(await takeToken(env, 'ember', 70))) return new Response('busy', { status: 429 });
  const body = await req.json();
  const key = (await nextKey(env)) ? env.NVIDIA_KEY_A : env.NVIDIA_KEY_B;
  const messages = body.kind === 'council' ? councilPrompt(body) : thoughtPrompt(body);
  const r = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: env.EMBER_MODEL, messages, temperature: 0.8, max_tokens: 600 }),
  });
  if (r.status === 429) return new Response('busy', { status: 429 });
  if (!r.ok) return new Response('upstream', { status: 502 });
  const text = (await r.json()).choices?.[0]?.message?.content || '';
  const parsed = safeJson(text);
  return Response.json(body.kind === 'council' ? { result: parsed || {} } : { results: Array.isArray(parsed) ? parsed : [] });
}
```

`isAdmin`, `takeToken`, `nextKey`, `safeJson` and the two prompt builders are left to match the Worker's
existing helpers.
