# Ludo

Browser game console. Static site, no build step.

- `index.html`, `src/` — console UI (power screen, boot, home, ambient background, synthesised SFX)
- `brand/` — brand sheet and mark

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
- Each game's own deploy publishes its `ludo.json` (The Vela Keys: `Red-Light-Riviera/.github/scripts/ludo_manifest.py`).

## Controls
Keyboard: arrows move, Enter selects, Esc goes back, F fullscreen, M toggles sound.
Mouse: moving it swaps the selector for a pointer UI (hover, back button, wheel, right click = back); any key or pad press brings the selector back.
Controller (any standard pad): D-pad or left stick moves (hold to repeat), A / Cross selects, B / Circle goes back, LB / RB switches tabs, Start powers on.

## Deploy
Pushes to `main` deploy to GitHub Pages via `.github/workflows/pages.yml`. Moving to Cloudflare later.
