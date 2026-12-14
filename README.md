# Ludo

Browser game console. Static site, no build step.

- `index.html`, `src/` — console UI (power screen, controller setup, boot, home, quick menu, ambient background, synthesised SFX)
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
- Updates are never automatic. Ludo updates through Settings > System > Update Ludo, and games through their Update button. A blue dot marks what's available.
- [The Vela Keys](titles/vela-keys/README.md) builds separately from this repository. Its private release workflow publishes licensed downloads and beta builds.

## Controls
Keyboard: arrows move, Enter selects, Esc goes back, F full screen (Ludo starts windowed; games marked `fullscreen` take it while they run), M toggles sound.
Mouse: moving it swaps the selector for a pointer UI (hover, back button, wheel, right click = back); any key or pad press brings the selector back.
Controller (any standard pad): D-pad or left stick moves (hold to repeat), A / Cross selects, B / Circle goes back, LB / RB switches tabs, Start powers on.
Power on: Enter, click, or A / Cross. With no controller connected, a setup screen walks you through connecting one (Skip with Esc); an unpaired DualSense gets a walk-through for its light bar, haptics and adaptive triggers (WebHID, Chrome/Edge).
In a game: the quick menu opens from the game (mouse held on the left edge for 2 s, the ` key or Home, or hold Create / Share / View). Close Game goes straight back to the home screen; so does the game's own Quit.

## Deploy
`sh tools/build.sh` builds the site into `_site/` (files + `ludo.json` manifest + `_headers`) for Cloudflare.
- **Cloudflare** (ludo.usecloak.org): Workers Builds project `ludo`, Git-connected to `main`. Build command `sh tools/build.sh`, serves `_site` as static assets.
- **GitHub Pages** (usecloakai.github.io/ludo): retired. `pages.yml` only ships `tools/moved/` (a full-screen "Ludo has moved" page that carries local saves to the new address, plus a service worker that retires the old offline install).
