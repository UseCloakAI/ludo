# Ludo — notes for Claude

Browser game console (PS5-style shell). Static site, vanilla ES modules, **no build, no npm, no tests**.
Must stay light on Chromebooks. Run: `python3 -m http.server 8000`. Deploy: push to `main` → Cloudflare (Workers Builds `ludo`, ludo.usecloak.org) via `tools/build.sh` → `_site/`. GitHub Pages (`pages.yml`) only serves `tools/moved/` ("Ludo has moved" + save handoff).

## Online check (every feature)

**Every new feature needs an online check before it's done. Online may need to be updated too.** Vela Keys Online runs this same game on a server; [docs/adding-content.md](docs/adding-content.md) sorts changes into "works automatically", "needs a sync declaration" and "needs real online work", with a short checklist to run every time.
- Say the online impact in the commit or PR: `Online impact: automatic`, `declaration added` or `online updated`.
- Changing how online works? Update [docs/online-sync.md](docs/online-sync.md) in the same change. Outdated docs count as unfinished work.
- Shipping before its online support? Turn it off online and list it under "Not online yet" there.
- `node titles/vela-keys/tools/online-check.mjs` fails on gameplay state nobody declared; `titles/vela-keys/tools/online.test.mjs` fails if clients disagree about the world. Both block releases.

## Map (read only what the task needs)
| Path | What |
|---|---|
| `index.html` | All screens' markup (power, setup, boot, home, launch, dialogs) |
| `src/app.js` | Shell controller. Sections marked `/* ---------- Name ---------- */`: Ambient background, Rendering, Selector cursor, Actions, Launch, Power + boot, Pages/dialogs/installs, Mouse, Keyboard, Controller. Grep the banner, then read that range |
| `src/style.css` | All styles (one file, ~40 KB): grep the selector, don't read whole. Phones get their own stacked layout under `body.phone` (block at the end; app.js sets the class, pscroll.js steps aside) |
| `src/games.js` | Catalogue (`GAMES` = everything the Store installs: games + apps with `kind: 'app'`; `APPS` = built-in apps; `GLYPHS`). `draft: true` = localhost/`?dev` only. `fullscreen: true` = goes full screen while it runs (Ludo is windowed by default; only The Vela Keys has it) |
| `src/shop.js` | Store (hero + rows), game page, Game Library grid, Search (on-screen keyboard); one page with stacked views |
| `src/settings.js` | Settings pages; prefs in `localStorage['ludo.settings']` |
| `src/setup.js`, `src/dualsense.js` | Controller setup flow; DualSense WebHID extras |
| `src/account.js` | Accounts client → Supabase edge fn `supabase/functions/account/index.ts`; schema in `supabase/migrations/` |
| `src/social.js` | Social page (Chats / Friends / Find / Privacy / admin Reports, camera snaps; friend requests: table `social_friends`). Server side: `supabase/functions/account/social.ts` (all limits, blocks, mutes enforced there); tables `dm_messages`, `snaps`, `social_*`, bucket `snaps` |
| `src/profile.js`, `src/playtime.js` | Profile page (avatar → Overview stats + recently played / Friends + online / Account options; forms open as the `account.js` card in mode `'page'`). Play time counted by the shell, reported via action `played`; server data via action `profile` (social.ts, table `playtime`, `profiles.last_seen`) |
| `src/licenses.js` | Game licenses: which games are private (`products`), which the account owns, "Get". Server `supabase/functions/account/store.ts` (actions `catalog`/`license-get`/`deliver`/`license-grant`/`license-revoke`), tables `products`/`licenses`, private bucket `games/<id>/{ludo.json,blobs/<sha>}` filled by the game repo's CI. disk.js `setGate` swaps a game's public host for signed links |
| `src/sync.js`, `src/savedata.js`, `src/migrate.js` | Cloud saves (slots = Ludo settings + each game's `save` keys in games.js; table `public.saves`, actions `saves`/`save`); `?migrate` save handoff, imported first by app.js |
| `src/channel.js` | Update channels: Regular (main) and Beta (the `beta` branch, deployed by Workers Builds to its own preview address `BETA_HOST`). Switch in Settings > System > Update Channel, shown with `?dev`. Beta pulls Ludo, in-repo apps and any game with `beta: { url }` in games.js from their beta builds; drafts show. Each beta build is versioned `<release>+beta.<sha>` (tools/build.sh, manifest.py `--channel beta`) |
| `src/disk.js`, `sw.js` | Offline installs: download a game's `ludo.json` (files + sha256), verify, switch atomically; SW serves from Cache Storage. Downloads: stall timeout, 2 MB ranged chunks, retry with backoff across hosts (`url` + `mirrors` in games.js), resume after reload (`__partial/<id>`), `describe()` turns failures into player text |
| `src/sfx.js`, `src/ps5audio.js` | UI sounds, synthesized live (no audio files). `ps5audio.js` is a self-contained engine; rarely needs reading |
| `tools/manifest.py` | Builds Ludo's own `ludo.json` at deploy |
| `src/boot.js`, `brand/boot.mp4/.webm`, `tools/intro/` | Boot intro = pre-rendered video with baked sound; re-render with `sh tools/intro/build.sh` (see its README) |
| `games/<id>/` | Store art only (jpg/svg). Don't open images unless the task is about art |
| `brand/` | Brand sheet + mark |
| `worker/` | The `ludo` Worker, runs only for `/api/*` (static files skip it). `cloak.js` = Cloak gateway for every app/game (`/api/cloak`, app registry + limits; client `src/cloak.js`); `encore/` = Encore backend (`/api/encore`). Encore is keyboard, mouse and phone only: no controller support, on purpose. See `worker/README.md`. Not in `_site` |
| `src/pscroll.js` | Wheel, trackpad and touch scrolling for every menu (moves the transform sliders by pixels; owners leave a `data-free` node alone until a key or pad press calls `reset()`) |
| `src/live.js`, `worker/live.js` | **Ludo Live**, multiplayer for any game: SDK games import from `/src/live.js` (rooms, quick join, 20 Hz state snapshots, events, host room data; token comes from the shell via `live-token` postMessage in app.js). Worker `/api/live/*` checks the Ludo account and hands the WebSocket to Cloak Brain through `BLINKS` (server: UseCloakAI/cloak `brain/live.js`). Runs on Weston's home PC on purpose: no paid Cloudflare, no fallback |
| `lge/live/` | Ludo Live's shared-world core, for any game: sessions, fixed ticks, declared components, snapshots, cues, client mirror. Vela Keys' half is `titles/vela-keys/lowtide/sim/` (the server world, rules, declarations). Read [docs/online-sync.md](docs/online-sync.md) first |
| `src/bridge.js` | Ludo bridge for apps in the game frame: quick menu via ` / Home, hold Create/Share/View, mouse on the left edge; `ludo-pause`/`ludo-resume` events. Apps import `../../src/bridge.js` (games have their own, RLR `lowtide/js/ludo.js`) |
| `apps/<id>/` | Downloadable apps built in this repo (catalogued in games.js with `kind: 'app'`); each gets its own `ludo.json` at build, versioned by `apps/<id>/releases.json` |
| `titles/vela-keys/lowtide/director/` | **Director Mode**: internal tool for Vela Keys trailers, ads and shots on the real engine (cameras, host, real physics, deterministic offline render). Never packaged or linked. Guide in its README; render with `node titles/vela-keys/tools/director-render.mjs <project>` |
| `.agents/skills/vela-ui-skill/` | **Vela UI Skill (VUS)**: framework skill for generating AAA browser video game UI for Ludo games (GTA VI-inspired patterns, 48-gate binary anti-slop audit, Chromebook Lite + controller/keyboard/mouse parity, plus Vela Keys home menu example). Also symlinked at `.claude/skills/vela-ui-skill` (not shipped to `_site`) |
| `.agents/skills/game-ai-behavior/` | **Game AI Behavior**: skill for designing and implementing game AI systems (behavior trees, FSMs, GOAP, utility AI, pathfinding, steering, perception, tactical AI, and performance budgeting), sourced from `omer-metin/skills-for-antigravity`. Also symlinked at `.claude/skills/game-ai-behavior` (not shipped to `_site`) |
| `.agents/skills/game-ui-design/` | **Game UI Design**: skill for designing game HUDs, menus, diegetic/spatial interfaces, controller/gamepad navigation, accessibility, and responsive scaling, sourced from `omer-metin/skills-for-antigravity`. Also symlinked at `.claude/skills/game-ui-design` (not shipped to `_site`) |

## Conventions
- Games run in a full-screen iframe; the game side of the bridge lives in `titles/vela-keys/lowtide/js/ludo.js`.
- Beta first: unreleased work goes to players on the Beta channel by merging its branch into `beta`, never into `main` until it's released. A game repo with a beta build adds `beta: { url, mirrors }` to its games.js entry.
- Updates install automatically in the background (app.js `autoUpdate`: at start + every 30 min, never while a game is up; Ludo itself switches in on next start). Players can turn it off in Settings > System > Automatic Updates, then Update Ludo / a game's Update button.
- Low-end first: ambient bg renders at 1/4 res, 30 fps, with a frame governor. Don't add per-frame work to the idle shell.
- Asset URLs and installs are hash-checked: if you add a shipped file, it must be under a path `tools/build.sh` copies (`index.html sw.js src brand games apps`).
