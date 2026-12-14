# Ludo game development

For browser games, start with [LGE](lge/README.md) and read [the engine guidelines](lge/AGENTS.md). The canonical engine source lives in this repository under `lge/`. Keep game-specific code in the game. Change reusable engine code here and sync the tested version into each game that needs it.

Target 60 FPS on Chromebooks with a minimum of 30 FPS. Measure the complete game on representative hardware before claiming that target.

[The Vela Keys](titles/vela-keys/README.md) lives in `titles/vela-keys/`. Keep its private game files separate from public Store artwork in `games/vela-keys/`. Its development engine is linked to `lge/` and packaging copies the runtime automatically.
