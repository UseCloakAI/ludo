# Encore: backend + handoff

Ludo store app: type a song, get the most accurate MIDI we can find, play it in the browser with per-instrument stem control.
This folder is **only the backend** (one Cloudflare Worker). UI + player are the next agent's job; this file is their contract.

## How it works
1. `POST /v1/search {q}` → Cloak API (`api.usecloak.org` native `POST /v1/chat`, public, **no API key**; tier `kairos` = **NVIDIA Nemotron 3 Ultra 550B**, Super as backup) identifies the song: title, artist, instruments, MIDI search terms.
2. Worker searches BitMidi with those terms (+ any direct .mid links the model is sure of, host-allowlisted by `MIDI_HOSTS`).
3. Every candidate is **downloaded, parsed and verified** (real `MThd`, has notes, ≤1 MB), stored content-addressed by sha256. Nothing the model invents reaches the client.
4. Nemotron ranks the verified files against the target (title, duration, instrument set, stem count, density) and picks a SoundFont bank per stem.
5. Response is cached 7 days in KV, so repeat searches cost no AI calls. Each result is also saved as `/v1/song/:id` for 90 days.

SoundFonts come from gleitz/midi-js-soundfonts (one file per GM instrument, base64 MP3 notes), proxied and converted to plain JSON, cached forever, trimmed to the note range each stem uses. No 100 MB .sf2 downloads: Chromebook safe.

Fallbacks: AI plan fails → raw query is the search term; AI rank fails → heuristic score (`ai: false` in the response).

## Deploy (Weston)
```sh
cd workers/encore
npx wrangler deploy                       # no secrets needed
```
Then add a route/custom domain in the dashboard (suggest `encore.usecloak.org`) and put the app's origin in `ALLOWED_ORIGINS` if it isn't `ludo.usecloak.org`.
Already created: KV namespace `ENCORE_KV` (id in `wrangler.jsonc`). R2 is not enabled on the account, so MIDI/SoundFont blobs live in KV for now; enable R2 + uncomment the `r2_buckets` block to move them (no code change).
Bindings: `KV`, optional `R2`, service binding `CLOAK` → `cloak-api` (same account, no public hop), rate limit `SEARCH_LIMIT` (8 fresh searches/min/IP; cached ones are free).
Check: `GET /v1/health` → `{ ok, model, cloak }`.
Quota: model calls share cloak-api's NVIDIA free-tier key pool (governor, ~40 rpm per key). The KV cache + `SEARCH_LIMIT` keep Encore's share small; raise/lower `SEARCH_LIMIT` if Cloak chat feels it.

## API contract (v1)
Base: the Worker URL. All responses JSON unless noted. Errors: `{ error: code, message }` with HTTP status
(`400 bad_query`, `429 rate_limited`, `502` upstream/AI, `404 not_found`).

### `POST /v1/search` (or `GET /v1/search?q=&limit=`)
Body `{ "q": "toto africa", "limit": 5 }` (limit 1-10). Fresh search takes ~5-20 s (two model calls + downloads): show a progress state. Cached: ~50 ms.
```jsonc
{
  "query": "toto africa", "cached": false, "ai": true, "model": "kairos", "at": "2026-12-10T…Z",
  "target": { "title": "Africa", "artist": "Toto", "year": 1982, "genre": "soft rock", "key": "B major", "bpm": 93,
              "instruments": ["synth", "marimba", "drums", "bass", "vocals"], "terms": ["toto africa", "africa"] },
  "results": [{                       // best first; anything scored < 0.3 is dropped (first result always kept)
    "id": "74b0a9db5cafbd8b",         // stable (sha256 prefix): use for favourites / GET /v1/song/:id
    "title": "Africa", "artist": "Toto", "name": "Toto - Africa.mid",
    "score": 0.92, "reason": "full arrangement, 4:55 matches, marimba+synth+drums",
    "source": { "site": "bitmidi", "page": "https://bitmidi.com/…", "url": "https://bitmidi.com/uploads/….mid" },
    "midi": { "url": "/v1/midi/<sha256>.mid", "sha256": "…", "bytes": 48213, "format": 1, "ppq": 480, "bpm": 93,
              "durationSec": 295.4, "tracks": 12 },
    "stems": [{
      "id": "ch0", "channel": 0,       // stems are MIDI channels (0-15). channel 9 = drums
      "label": "Marimba",              // track name if the file has one, else the GM instrument
      "instrument": "Marimba", "program": 12, "family": "chromatic", "drums": false,
      "notes": 812, "range": [55, 84], "tracks": [3],
      "soundfont": { "bank": "FluidR3_GM", "instrument": "marimba",
                     "url": "/v1/sf/FluidR3_GM/marimba.json?lo=55&hi=84" }
    }]
  }]
}
```
URLs in results are **relative to the Worker base**. Empty `results` = nothing playable found: offer a rephrase.

### `GET /v1/song/:id` → one result object (same shape, plus `target`). 404 after 90 days unused.
### `GET /v1/midi/:sha256.mid` → `audio/midi` bytes. Immutable, CORS `*`. Verify sha256 if storing offline.
### `GET /v1/sf/:bank/:instrument.json[?lo=&hi=]`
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
- Ludo integration: apps live in `src/games.js` `APPS`; the app runs in the Ludo iframe like games. Store art goes in `games/<id>/`.

## Open items
- First deploy + domain (Weston).
- `/v1/chat` adds the Cloak persona prompt ahead of ours (our prompt rides in `system` as additional instructions); the Worker extracts the JSON either way.
- Sources: BitMidi only + allowlisted direct links. More catalogues (e.g. a Lakh MIDI index in KV) can plug into `src/sources.js`.
- Not live-tested from the dev sandbox (network blocks Cloak, BitMidi, gleitz): logic tested with mocks; first real deploy needs a smoke test (`/v1/health`, one search, one midi, one sf).
