# Ludo game development

For browser games, start with [LGE](lge/README.md) and read [the engine guidelines](lge/AGENTS.md). The canonical engine source lives in this repository under `lge/`. Keep game-specific code in the game. Change reusable engine code here and sync the tested version into each game that needs it.

Target 60 FPS on Chromebooks with a minimum of 30 FPS. Measure the complete game on representative hardware before claiming that target.

[The Vela Keys](titles/vela-keys/README.md) lives in `titles/vela-keys/`. Keep its private game files separate from public Store artwork in `games/vela-keys/`. Its development engine is linked to `lge/` and packaging copies the runtime automatically.

## Online check (every feature)

**Every new feature needs an online check before it's done. Online may need to be updated too.** Vela Keys Online runs this same game on a server; [docs/adding-content.md](docs/adding-content.md) sorts changes into "works automatically", "needs a sync declaration" and "needs real online work", with a short checklist to run every time.
- Say the online impact in the commit or PR: `Online impact: automatic`, `declaration added` or `online updated`.
- Changing how online works? Update [docs/online-sync.md](docs/online-sync.md) in the same change. Outdated docs count as unfinished work.
- Shipping before its online support? Turn it off online and list it under "Not online yet" there.
- `node titles/vela-keys/tools/online-check.mjs` fails on gameplay state nobody declared; `titles/vela-keys/tools/online.test.mjs` fails if clients disagree about the world. Both block releases.
