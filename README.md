# Ludo

Browser game console. Static site, no build step.

- `index.html`, `src/` — console UI (power screen, boot, home, ambient background, synthesised SFX)
- `brand/` — brand sheet and mark

## Run locally
ES modules need a server:

```bash
python3 -m http.server 8000
```

## Controls
Keyboard: arrows move, Enter selects, Esc goes back, F fullscreen, M toggles sound.
Controller (any standard pad): D-pad or left stick moves (hold to repeat), A / Cross selects, B / Circle goes back, LB / RB switches tabs, Start powers on.

## Deploy
Pushes to `main` deploy to GitHub Pages via `.github/workflows/pages.yml`. Moving to Cloudflare later.
