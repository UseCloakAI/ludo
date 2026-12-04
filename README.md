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
Arrows move, Enter selects, Esc goes back, M toggles sound.

## Deploy
Pushes to `main` deploy to GitHub Pages via `.github/workflows/pages.yml`. Moving to Cloudflare later.
