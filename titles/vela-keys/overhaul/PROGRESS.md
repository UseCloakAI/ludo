# Vela Keys overhaul: where it stands

Branch `overhaul/v1`. Read SPEC.md for what "done" means, DECISIONS.md for why, EFFECTS.md for what each effect costs. Update this file after every commit.

## Resume here
1. `node lowtide/tools/shots/run.mjs out --size 960x540 --only avenue-day` draws the real game headless. `play.mjs --part foot|drive|fight --quality low` plays it with real keys (High is too slow in software for timing).
2. High is a second set of materials, chosen once at launch: `GFX.hd` in `lowtide/game/gfx/mode.js`. Everything it adds is in `lowtide/game/gfx/`. Low runs the 0.21.0 materials untouched. `?classic` forces the old look for an A/B.
3. Next up is the first unticked line below.

## Phase 0: audit
- [x] AUDIT.md, SPEC.md, before shots

## Phase 1: foundation
- [x] `lge/sim.js`: headless, seeded, 60 Hz, one `step(inputs)`, flat typed arrays, save/load/hash, replay tests
- [ ] The live game's own rules moved onto it (they still run on frame time, see DECISIONS)
- [x] WebGPU against WebGL measured on the real city (`lowtide/tools/bench/`): staying on WebGL2
- [x] Compressed texture arrays (KTX2), meshopt props, instancing, distance culling, render scale that holds 60 fps
- [ ] Map streaming: not needed at the current memory use (see DECISIONS)

## Phase 2: hero district (Tideline)
- [x] Scanned PBR streets, walls, roofs, sand; analytic windows with reveals, blinds and rooms
- [x] Four-cascade sun shadows to 460 m, HDR sky reflections, haze, AO, bloom, filmic tone map
- [x] Palms, trees, shrubs, scanned props, shopfront clutter, manholes, lamps, signals, water
- [x] Clear-coat car paint, smoothed panels, lens lamps, tinted glass, road film
- [x] Rain, wet-road lamp streaks, neon spill
- [ ] New car bodies (still the old silhouettes), sharper shop signs, wall decals

## Phases 3 to 6
See the final report at the bottom of this file once written.
