# Ludo

Browser game console. Static site, no build step.

- `index.html`, `src/`: the app. One set of data and components (`src/core`, `src/data`), three layouts (`src/shells`): Console for controllers, Desktop for mouse and keyboard, Mobile for touch
- `tools/shelltest/`: runs Ludo with a pretend controller, keyboard and finger (`node tools/shelltest/run.js`)
- `brand/` — brand sheet and mark

## Build a game with LGE

The [Ludo Games Engine](lge/README.md) lives in `lge/`. Start with [Harbor Circuit](lge/examples/racing/race.js) for a working game. The [engine guide](lge/README.md) covers controls, collisions, vehicles, character physics, performance targets and offline packaging.

## Run locally
ES modules need a server:

```bash
python3 -m http.server 8000
```

## Offline install
Ludo installs itself on the first visit and every game is downloaded from the Store, so after that it all runs from the player's disk with no connection.
- `sw.js`: service worker. Serves Ludo and `installed/<game>/` from the installed version, never the network.
- `src/disk.js`: downloads a version listed in a `ludo.json` manifest (made by `tools/manifest.py` at deploy: every file with its size and sha256), checks every hash, reuses unchanged files and only then switches over. An interrupted download leaves the old version in place.
- Updates install in the background, never while a game is running. Turn that off in Settings > Updates, then use Update Ludo or a title's Update button. An orange dot marks what's available.
- [The Vela Keys](titles/vela-keys/README.md) builds separately from this repository. Its private release workflow publishes licensed downloads and beta builds.

## Controls
Ludo follows whatever you pick up: a controller button opens Console, a mouse or keyboard opens Desktop, touch opens Mobile. Lock one in Settings > Interface > Layout. Your page, selection, scroll and half-typed messages carry over.

- **Controller:** D-pad or left stick moves (hold to speed up), A / Cross selects, B / Circle goes back, X / Square opens options, Y / Triangle searches, LB / RB switches sections, LT / RT switches tabs, right stick scrolls, View / Create / Share opens the quick menu.
- **Keyboard:** `/` or Ctrl+K searches and runs commands, 1 to 4 go to Home, Library, Store and Social, C opens friends and chat, N opens the notification on screen, `,` Settings, `?` lists every shortcut. Arrows, Tab, Enter and Esc work everywhere.
- **Mouse:** right-click a title, friend or message for its menu. Double-click a cover to play.
- **Touch:** press and hold for options, swipe Home's covers, drag sheets down to close.
- **In a game:** input belongs to the game. Open the quick menu by holding the mouse on the left edge for 2 s, with the ` key or Home, or by holding Create / Share / View. Close Game goes back to where you were; so does the game's own Quit.

## Deploy
`sh tools/build.sh` builds the site into `_site/` (files + `ludo.json` manifest + `_headers`) for Cloudflare.
- **Cloudflare** (ludo.usecloak.org): Workers Builds project `ludo`, Git-connected to `main`. Build command `sh tools/build.sh`, serves `_site` as static assets.
- **GitHub Pages** (usecloakai.github.io/ludo): retired. `pages.yml` only ships `tools/moved/` (a full-screen "Ludo has moved" page that carries local saves to the new address, plus a service worker that retires the old offline install).
