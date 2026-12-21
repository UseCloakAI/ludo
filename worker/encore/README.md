# Encore: MP3 Stems + Stem Splitting Backend

Encore is a **Ludo app** (Store → Download → Apps tab → Open), typed `kind: 'app'`.
Type a song, pull pre-separated MP3 stems from searches and websites—or, if none are available, find the best matching MP3 and split it into stems (`Vocals`, `Drums`, `Bass`, `Other`) for synchronized multi-stem playback and scrubbing.

## How search & stem splitting work
Everything is pulled **server-side through Cloak's server** (`cloak-api` `/v1/raw` for files, `/v1/file` for pages, `/v1/search` for web search). The browser only ever talks to `/api/encore`.

1. **Identify (`POST /api/encore/search { q }`)**:
   - Fast model (`plan()` via Cloak gateway) identifies the song: title, artist, year, genre, key, BPM, approximate duration, and targeted queries for both MP3 stems and full-mix MP3 tracks.
2. **Pass 1 — Pre-separated MP3 stems**:
   - Searches **Internet Archive** (`archive.org` JSON metadata API) and **Cloak web search** + page crawling (`extractMp3Links` scanning `<a href>`, `<audio>`, `<source>`, `data-mp3`, and embedded `.mp3` links) for isolated stem packs (`vocals`, `drums`, `bass`, `guitar`, `keys`, `synth`, `instrumental`, `other`).
   - Downloads up to 6 stems per pack with bounded concurrency (2 at a time to stay light on Worker RAM), verifies real MPEG audio frames via `parseMp3()`, checks stem duration alignment, and stores content-addressed blobs at `audio/<sha256>.mp3`.
3. **Pass 2 — Best matching full-mix MP3 fallback + Stem splitting**:
   - When no verified pre-separated MP3 stem pack is found, searches **Internet Archive** (`mediatype:audio`) and **Cloak web search** + page crawling for the best matching full-song MP3 (≤ 10 MB, verified via `parseMp3()`).
   - **Nemotron 3 Ultra** (`rank()`) ranks candidates against the requested song (title/artist/ID3 match, duration closeness to the original, bitrate/channels, penalizing 30s previews).
   - Since v8, search never splits: a full-mix result comes back as `mode: "mp3-split-client"` and plays as the full song. Stems are made only when the player's **Separate stems** button calls `/split` (below).
   - **Stem Splitting (`worker/encore/split.js`, on demand)**:
     - If `STEM_SPLITTER_URL` (custom Demucs / Cloak Brain HTTP splitter, optional `STEM_SPLITTER_TOKEN`) or `REPLICATE_API_TOKEN` (Replicate HTDemucs) is configured in Worker secrets/vars, splits the MP3 server-side into 4 cached MP3 stems (`mode: "mp3-stems"`, `split: "server"`, cached 90 days in KV at `encore:split:v1:<sha256>`).
     - Otherwise returns `mode: "mp3-split-client"` (`split: "client"`) with the verified MP3 URL so Encore's browser splitter (`apps/encore/splitter.js`) splits it immediately into 4 phase-coherent complementary `AudioBuffer` stems (`Vocals`, `Drums`, `Bass`, `Other`) with zero external keys required.
4. **Caching & Limits**:
   - Search responses cached 7 days in KV (`encore:q:v5:<hash>`). Each song stored at `encore:song:<id>` for 90 days.
   - Fresh searches rate-limited to 8/min/IP (`CLOAK_RL_LOW`); cached searches are free.
   - Audio blobs stored in `env.R2` if bound, else `env.KV` (`encore:blob:audio/<sha256>.mp3`).

## API contract (v3)
Base: same origin (`/api/encore/...`). Errors: `{ error, message }`.

### `POST /api/encore/search`
Body `{ "q": "toto africa", "limit": 5, "stream": true }`.
When `stream: true` (or `Accept: text/event-stream`), streams SSE `event: status`, then final `event: result` or `event: error`:
```jsonc
{
  "version": 3,
  "query": "toto africa",
  "cached": false,
  "ai": true,
  "target": { "title": "Africa", "artist": "Toto", "year": 1982, "genre": "soft rock", "key": "B major", "bpm": 93, "durationSec": 295 },
  "results": [{
    "id": "74b0a9db5cafbd8b",
    "mode": "mp3-stems",             // "mp3-stems" | "mp3-split-client"
    "split": "source",               // "source" (web MP3 stems) | "server" (Demucs) | "client" (browser DSP)
    "title": "Africa",
    "artist": "Toto",
    "name": "Toto - Africa",
    "score": 0.94,
    "reason": "Full 4-stem MP3 pack matching duration and arrangement",
    "rankedBy": "ai",
    "source": { "site": "archive", "page": "https://archive.org/...", "url": "https://..." },
    "audio": {
      "url": "/api/encore/audio/<sha256>.mp3", // full-mix MP3 URL when available (always set for mp3-split-client)
      "sha256": "...",
      "bytes": 4821300,
      "durationSec": 295.4,
      "bitrateKbps": 192,
      "sampleRate": 44100,
      "channels": 2
    },
    "stems": [{
      "id": "vocals",
      "role": "vocals",
      "label": "Vocals",
      "family": "vocals",
      "url": "/api/encore/audio/<stem-sha256>.mp3", // null when split === "client"
      "sha256": "...",
      "bytes": 3210400,
      "durationSec": 295.4,
      "bitrateKbps": 128
    }]
  }]
}
```

Optional `"exclude": ["<result id>", "<audio sha256>", ...]` (at most 24): a "Not correct version" retry. It skips the
query cache, leaves those versions out of every pass (a Brain pull that comes back with one of them falls through to the
web sources), and is never cached under the query.

### `POST /api/encore/prefer`
Body `{ "id": "<result id>" }`: this search result is the right version of its song (`prefs.js`). Stored in KV at
`encore:pref:v1:<hash(artist|title)>` for a year, keyed by the identified title and artist. One vote per person (salted
IP hash) per song; the first pick counts at once, and replacing a pick needs more votes than the current one has.
Later searches for the song return the pick first (from cache, or straight after identifying the song, skipping the
pulls). Returns `{ ok, shared, votes, needed }`. Rate-limited 30/min/IP (`CLOAK_RL_HIGH`).

### `GET /api/encore/audio/:sha256.mp3`
Verified `audio/mpeg` bytes with HTTP `Range` (`206 Partial Content`), `Accept-Ranges: bytes`, `Cache-Control: public, max-age=31536000, immutable`, CORS `*`.

### `POST /api/encore/split`
Body `{ "sha256": "<64-hex>", "stream"?: true }` → runs `splitMp3Stems` on a cached MP3 and returns `{ mode, split, stems }`. With `stream: true` (or `Accept: text/event-stream`) it sends SSE `status` events, then `result`. Called by the player's Separate button, and in the background by Lyrics to get isolated vocals for timing.

### `POST /api/encore/lyrics`
Body `{ "title", "artist", "durationSec" }` → `{ found, synced, source, duration, lines: [{ t, text, words? }] }` (`worker/encore/lyrics.js`). Order: LRCLIB synced (closest duration), synced LRC found by web search, LRCLIB plain, plain lyrics read from the web and cleaned by the fast model. Cached in KV `encore:lyr:v1:*` (30 days, 1 day for misses). Unsynced lyrics are timed in the browser (`apps/encore/lyrics.js`) against the vocals.

### `GET /api/encore/song/:id`
Returns one stored result (90-day TTL).

### Legacy routes (preserved for existing saved songs)
- `GET /api/encore/midi/:sha256.mid`
- `GET /api/encore/sf/:bank/:instrument.json[?lo=&hi=]`

## Optional Server-Side Neural Splitter Env Vars
Set either in Cloudflare Worker secrets/vars to automatically upgrade full-mix fallback splitting from browser DSP to server-side Demucs MP3 stems (no code change required):
- `STEM_SPLITTER_URL` (+ optional `STEM_SPLITTER_TOKEN` Bearer header): custom Demucs / Cloak Brain HTTP endpoint accepting `POST { audioUrl, format: "mp3", stems: ["vocals","drums","bass","other"] }`.
- `REPLICATE_API_TOKEN` (+ optional `REPLICATE_DEMUCS_VERSION`): Replicate HTDemucs API.
