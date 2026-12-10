# Encore: backend + handoff

Encore is a **Ludo app** (Store → Download → Apps tab → Open), installed and updated exactly like The Vela Keys, typed `kind: 'app'`.
Type a song, get the most accurate MIDI we can find, play it in the browser with per-instrument stem control.
Done: backend (this folder, on Ludo's own Worker at `/api/encore`), catalogue entry, install plumbing, placeholder page.
Next agent: the UI + player in `apps/encore/` (build inside `#app` in `index.html`; keep the loader).

State now: installed from the Store and opened in Ludo, Encore plays the Powered by Cloak intro (`apps/encore/intro.js`, `intro.webm`/`.mp4`, 1080p; starts only when Ludo shows the app, via its `#gate` click), then the loader, then an empty `#app` (blank `#0B0A09` screen). Ludo's quick menu works throughout via `src/bridge.js` (keep the import in `index.html`; pause anything playing on `ludo-pause`). Store art is a placeholder: `games/encore/icon.svg`, `art.svg`, `wordmark.svg` (games.js `logo`); swap them for real art. Still `draft: true` in games.js (localhost / `?dev` only) until the UI ships.

## Where things are
| What | Where |
|---|---|
| Catalogue entry | `src/games.js` `encore` (`kind: 'app'`, `draft: true` = only visible on localhost or with `?dev`; drop `draft` to ship) |
| Loading screen | `apps/encore/loader.js` + `loader.css`: design-system status line (no blink), “Loading Encore” then lines every 2.6 s, ≥3 lines; start startup work only after `await played` (intro.js: nothing loads during the intro), call `loader.ready()` when the app is set up, `await loader.done` before animating in. It never leaves mid-line |
| App files (UI) | `apps/encore/` → served at `ludo.usecloak.org/apps/encore/`, own `ludo.json` built by `tools/build.sh`, installs to `/installed/encore/` |
| App version | `apps/encore/releases.json` (bump the version to offer players an update) |
| Store art | `games/encore/icon.svg`, `games/encore/art.svg` (placeholders) |
| Backend | `worker/encore/` mounted by `worker/index.js`; models via the shared Cloak gateway (`worker/cloak.js`, app `encore`, role `smart`) |

## How search works
Everything is pulled **server-side through Cloak's server** (cloak-api `/v1/raw` for files, `/v1/file` for pages, `/v1/search` for web search). The browser only ever talks to `/api/encore`.
1. `POST /api/encore/search {q}` → Nemotron 3 Ultra (role `smart` via the gateway) identifies the song: title, artist, instruments, search terms.
2. **BitMidi** search with those terms (+ any direct .mid links the model is sure of).
3. **Web fallback** when fewer than 2 verified files look like the song: 3 Cloak web searches (`artist title midi`, …) → direct `.mid` links + the 5 best-looking pages → each page is read and its MIDI download links pulled out (`.mid/.midi/.kar` hrefs and download-style links). Social/video/wiki sites are skipped.
4. Every candidate is **downloaded, parsed and verified** (real `MThd`, has notes, ≤1 MB), stored content-addressed by sha256. Nothing invented or dead reaches the client.
5. Nemotron ranks the verified files against the target (title, source, duration, instrument set, stem count, density) and picks a SoundFont bank per stem.
6. Response cached 7 days in KV (repeat searches cost no AI or search calls). Each result saved as `/api/encore/song/:id` for 90 days.
Bounded to ~37 upstream calls per fresh search (incl. warming up to 6 instrument sounds) (Cloudflare's per-request cap is 50 on the free plan). `web: true` in the response says the fallback ran.

SoundFonts come from gleitz/midi-js-soundfonts (one file per GM instrument, base64 MP3 notes), pulled through Cloak, converted to JSON, cached forever, trimmed to each stem's note range. No 100 MB .sf2 downloads: Chromebook safe.
Accuracy: every file is verified before it can be returned (`sources.js` `verify`): its name, link, page, embedded title and track names must carry the song title (every word for titles of ≤4 words), or it's dropped. Full versions always sort ahead of cut-down ones; among them, popularity (plays/downloads) is a strong boost. Fewer than 2 full versions → web search too: the player's own words + the identified title, plus a music-site query (onlinesequencer / bitmidi / vgmusic / midiworld / freemidi); onlinesequencer song pages map straight to their MIDI export. Generic words (theme, song, ost…) are optional in the title check, and the player's raw words count as a match too (the model may rename a song). Nothing verified → `results: []` with an honest status, never a different song.

Fallbacks: AI plan fails → raw query is the search term; AI rank fails → heuristic score (`ai: false`).
Limits: 8 fresh searches/min/IP (cached ones free). Storage: KV `LUDO_KV` (keys `encore:*`); R2 isn't enabled on the account, add an `R2` binding later and blobs move there with no code change.

## API contract (v1)
Base: Ludo's own origin (same origin as the installed app, so plain `fetch('/api/encore/…')`). All responses JSON unless noted. Errors: `{ error: code, message }` with HTTP status
(`400 bad_query`, `403 origin`, `405 method`, `429 rate_limited`, `502` upstream/AI, `404 not_found`).

### `POST /api/encore/search` (POST only)
Body `{ "q": "toto africa", "limit": 5, "stream": true }` (limit 1-10; `stream` for live status, below). Fresh search takes ~5-20 s (two model calls + downloads): show a progress state. Cached: ~50 ms.
```jsonc
{
  "query": "toto africa", "cached": false, "ai": true, "web": false, "model": "smart (Nemotron 3 Ultra via Cloak)", "at": "2026-12-10T…Z",
  "target": { "title": "Africa", "artist": "Toto", "year": 1982, "genre": "soft rock", "key": "B major", "bpm": 93,
              "instruments": ["synth", "marimba", "drums", "bass", "vocals"], "terms": ["toto africa", "africa"] },
  "results": [{                       // best first; anything scored < 0.3 is dropped (first result always kept)
    "id": "74b0a9db5cafbd8b",         // stable (sha256 prefix): use for favourites / GET /api/encore/song/:id
    "title": "Africa", "artist": "Toto", "name": "Toto - Africa.mid",
    "score": 0.92, "reason": "full arrangement, 4:55 matches, marimba+synth+drums",
    "rankedBy": "ai",                 // ai (Nemotron Ultra) | ai-fast (Super fallback) | heuristic
    "full": true,                     // verified: right title, real length (≥55% of the song), not a one-part reduction
    "check": "ok",                    // or why it isn't full: "too short (76 s of ~239 s)", "single-part reduction"
    "popularity": 12000,              // plays/downloads the source reports (null = unknown); boosts ranking among matches
    "source": { "site": "bitmidi", "page": "https://bitmidi.com/…", "url": "https://bitmidi.com/uploads/….mid" },   // site: bitmidi | web | ai
    "midi": { "url": "/api/encore/midi/<sha256>.mid", "sha256": "…", "bytes": 48213, "format": 1, "ppq": 480, "bpm": 93,
              "durationSec": 295.4, "tracks": 12 },
    "stems": [{
      "id": "ch0", "channel": 0,       // stems are MIDI channels (0-15). channel 9 = drums
      "label": "Marimba",              // the part's own track name when it names just this stem, else the instrument (repeats numbered: "Alto Sax 2")
      "instrument": "Marimba", "program": 12, "family": "chromatic", "drums": false,
      "notes": 812, "range": [55, 84], "tracks": [3],
      "soundfont": { "bank": "FluidR3_GM", "instrument": "marimba",
                     "url": "/api/encore/sf/FluidR3_GM/marimba.json?lo=55&hi=84" }
    }]
  }]
}
```
URLs in results are root-relative (`/api/encore/…`). Empty `results` = nothing playable found: offer a rephrase.

### Live status (streaming search)
Same `POST /api/encore/search`, with `"stream": true` in the body (or `Accept: text/event-stream`). Server-sent events, read with `fetch` + a stream reader (EventSource can't POST):
```
event: status
data: {"seq":3,"stage":"search","text":"Searching for Joy to the World","title":"Joy to the World","artist":null,"t":1765349000000}

event: status
data: {"seq":6,"stage":"progress","text":null,"done":2,"total":5,"t":…}

event: result
data: { …same JSON as the plain response… }
```
or a final `event: error` with `{ error, message, status }`. `: ping` comments every 10 s keep the connection open.

Every status comes from something that really happened (counts, failures, retries), never a timer. `text` is player-ready: it never mentions websites, files or MIDI, only sources, versions and the song.

| stage | when | example text |
|---|---|---|
| `identify` | working out the song | “Looking up “joy to the world””, on AI trouble “Having trouble placing that one, searching anyway” |
| `search` | song known, catalogue checked | “Searching for Joy to the World by …”, “Found 6 possible versions” |
| `retry` | first pass came up short | “Nothing yet, trying different sources”, “Those didn’t work out, trying different sources”, “Looking for better versions”, “Checking 5 more sources”, “Coming up short on sources” |
| `pull` | downloading + checking candidates | “Pulling song”, on failures “Some sources aren’t answering, trying the rest” |
| `progress` | each candidate checked (`text: null`, use `done/total` for a bar) | |
| `prep` | ranking | “Prepping song”, “Comparing 4 versions”, “Picking the best version another way” |
| `finish` | warming the best version’s instrument sounds | “Adding finishing touches”, “One instrument is filling in with a stand-in sound” |
| `done` | end | “Ready”, “Found it” (cached), “Couldn’t find X. Try adding the artist.” (`found: false`) |

Extra fields: `problem` (machine code when something went wrong: `ai_plan`, `none_found`, `weak_matches`, `all_failed`, `wrong_song`, `partial_only`, `no_match`, `sources_failing`, `no_more_sources`, `ai_rank`, `instrument_missing`), `done`/`total`, `count`, `versions`, `instruments`, `found`.
UI tips: show the latest non-null `text`; hold each line ≥600 ms so fast steps don't flicker; tint lines that carry `problem`.

### `GET /api/encore/song/:id` → one result object (same shape, plus `target`). 404 after 90 days unused.
### `GET /api/encore/midi/:sha256.mid` → `audio/midi` bytes. Immutable, CORS `*`. Verify sha256 if storing offline.
### `GET /api/encore/sf/:bank/:instrument.json[?lo=&hi=]`
```json
{ "bank": "FluidR3_GM", "instrument": "marimba", "mime": "audio/mpeg", "notes": { "A3": "<base64 mp3>", "Bb3": "…" } }
```
Note names use flats (`Db Eb Gb Ab Bb`), octave per MIDI convention (C4 = 60). Banks: `FluidR3_GM` (default, small), `MusyngKite` (realistic, bigger), `FatBoy` (punchy/game). Unknown bank or missing instrument falls back to FluidR3_GM. Drums: instrument `percussion`. Immutable, CORS `*`.

## Player notes (for the UI agent)
- Parse the MIDI client-side (small hand parser or a tiny lib, no npm build: vanilla ES modules like the rest of Ludo).
- One `GainNode` per stem → master. Mute/solo/volume = gain ramps (`setTargetAtTime`), never stop/restart notes.
- Load only stems that will be heard; fetch SoundFonts with the given `lo/hi` URL. Decode base64 → `decodeAudioData` lazily per note on first use, cache `AudioBuffer`s. Missing note → nearest sample + `playbackRate = 2^(semis/12)` (we include a ±2 semitone margin).
- Schedule with a lookahead loop (~100 ms window, `setTimeout` 25 ms), not per-frame work. Cap polyphony (~48 voices) for Chromebooks; steal oldest.
- Respect sustain (CC64), volume (CC7), expression (CC11), pan (CC10) per channel; pitch bend is a nice-to-have.
- Fresh search can take up to ~20 s and hit 429: show it nicely.
- Runs in Ludo's full-screen iframe like a game. Offline: the app's files are installed, but search/MIDI/SoundFonts need the network; cache what the player opened (Cache Storage) if you want offline replay.
- Need extra model calls (e.g. "describe this arrangement")? Use `import * as cloak from '/src/cloak.js'` with `app: 'encore'`; never call Cloak directly.
- Controller: the game side of the bridge is in RLR `lowtide/js/ludo.js`; mirror what you need (quit/back, pad input).
- Local dev: `sh tools/build.sh && npx wrangler dev`, then open `http://localhost:8787` (Encore shows because it's localhost).

## Open items
- Ship: drop `draft: true` in games.js once the UI is in, and add a line to Ludo's `releases.json` unreleased notes.
- Pricing/licensing: Encore is free and public (no `products` row). To gate it like Vela Keys later, add a product + private bucket upload.
- Sources: BitMidi, then Cloak web search + page crawl. More catalogues (e.g. a Lakh MIDI index) plug into `sources.js`.
- Cloak Brain PC: it has no file-fetch route (its own web reads go through blinks-api's `/internal/net`, and it needs `BRAIN_TOKEN`). If some MIDI sites block Cloudflare IPs, adding a token-gated fetch route on the brain (home IP) is the next step.
- Not live-tested from the dev sandbox (network blocks Cloak, BitMidi, gleitz): tested with mocks. After the first deploy: `/api/health`, one search, one midi, one sf.
