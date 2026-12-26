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

- [x] Quick taps are never lost at low frame rates (`Input.settle`), slow frames are stepped instead of dropped
- [x] Merged main at 0.22.0 (interiors)

## Phase 2: hero district (Tideline)
- [x] Scanned PBR streets, walls, roofs, sand; analytic windows with reveals, blinds and rooms
- [x] Four-cascade sun shadows to 460 m, HDR sky reflections, haze, AO, bloom, filmic tone map
- [x] Palms, trees, shrubs, scanned props, shopfront clutter, manholes, lamps, signals, water
- [x] Clear-coat car paint, smoothed panels, lens lamps, tinted glass, road film
- [x] Rain, wet-road lamp streaks, neon spill
- [x] Review round 1 (failed the bar) and its top 5: tail lamps sit in their housings, shade is readable at midday, shop signs clear of canopies, shops stocked and staffed, alleys and lots dressed, painted bumpers and real plates
- [x] Cars: curved cabins, screens and roofs on every model, liveries in real paint
- [ ] Sharper shop signs up close, wall decals
- [x] Review round 2 (the last one for this phase). Its top 5 are below, still to fix

### Review round 2: to fix
- [x] Cars up close: tail lamps stand proud, slab rear, stuck-on grilles, plates with dashes, blank taxi sign
- [x] The big empty gravel lot (x -30 to -50, z 235 to 285) and the gravel gaps along the avenue
- [ ] Shop rooms: bare lobbies, plain booths (doors and names are done)
- [x] Beach (x 40 to 90, z 330 to 366): smeared sand, no towels, loungers or footprints, flat hard-edged shallows
- [x] Faces up close on High: lit skin from a sharper picture of the face, hair that shines in bands, wet eyes that glance and blink (`people/crowd.js`)
- [x] Clothes always win over the skin just under them: no more thighs through skirts, both modes
- Left for later: tree crowns, pasted lintels, dim avenue at night, sparse rain, heavy magenta dusk, repeating stains, phone behind the pause menu, minimap over the player at 640x360

## People (asked for after the 0.22.1 recording)
- [x] Walking: real momentum (`game/stride.js`), legs match the ground, no sprinting legs at a stroll, give way, keep a lane
- [x] Life: conversations with turns, friends walking together, phones, bystanders look, a proper cower
- [x] Falling: `lying()` in `game/rig.js` says how a body lies, and nobody can gain speed from their own joints. `tools/fall.test.mjs` checks 147 falls on the real skeleton, each with and without the Rust muscles, `tools/fallstrip.mjs` draws them as stick figures
- [x] Blood is dark and in small drops, wounds take the light
- [x] Car hits and shoves: they land without the splits, get back up and walk off (`people.mjs --who car|shove --strip out.png`)
- [x] Wounds on High and fingers while walking looked at
- [ ] Rare (about 1 fall in 150): a gut shot at a jog bounces the hips 25 cm
- [ ] Far people on Low (past 12 m) still slide a little: their pose is worked out less often to save time
- [x] People cross on the stripes: 142 crossings, worst 0.30 m off (`tools/crossing.test.mjs`)

## Climbing
- [x] Hollis vaults and climbs with Space (`game/climb.js`, `tools/climb.test.mjs`)

## Phases 3 to 6
- [x] Phase 5, part: Chromebooks don't download High's 26.7 MB (optional pack in Ludo's installer)
- [ ] Phase 3 gameplay, phase 4 sound and UI, phase 5 other districts and phase 6 online

- [ ] Phase 6, part done: `tools/shots/online.mjs` puts High and Low in one room (server stood in for) and they agree on people and cars. Not tried against the real server

## SPEC status
Pass: P1 (`layout.mjs <0.21.0 folder>`), P2 (`tools/protect.test.mjs`), P3, P4, F1, F2, F3, F5, F6 (24.6 MB of 25; Low asks for none), L1, L2 to L4 (`light.mjs`), L6, G2, G3 (all five star levels), G4 (`rules.mjs`), W1 (Low draws no more than main in the view measured), W2 (Low, High and Auto, switched both ways in play), D2 (stand-in server), D3.
F4: a simulation step takes 0.026 ms (median), 0.33 ms at p95.
Can't be checked here: W3, D1.

## Checks last run
- Unit tests: 327 pass, 0 failures
- Street check (`lowtide/tools/shots/people.mjs --hz 80`): 0 gait flips, 0% calm running, legs cover 100% of the ground, 0.23 m/s foot slide
- Real keys on Low: walk, look, jump, get in a car, drive, no console errors. Aim and fire run without errors but nothing checks the hit yet
- Real keys on High: only boots and looks around here (about 1 fps in software), so High is unproven in play
- Not measured: any frame time on a real GPU, the Mac or a Chromebook

## After review round 2
- [x] Cars up close: domed lamps with ribbed lenses, readable plates, boot shut lines, exhausts, a TAXI sign. Fixed on the way: plate strokes under 1 cm were being dropped, which is why plates were dashes
- [x] Open ground: concrete round buildings, rough grass, worn tracks, kerbed car parks joined to their street (`PROPS.yards`)
- [x] Beach: footprints, weed line, striped umbrellas, loungers, towels, waves that run up and drain. No sunbathers yet
- [x] Front doors: eight kinds, by what's behind them. Hotels no longer share a name
- [x] Hands on the street hang at ease
- [ ] Interiors (bare lobbies, plain booths, surf stock)
- Cost at 800x480, software renderer (not a real GPU), before to after: car park 391 to 400 ms, beach 300 to 316, avenue 368 to 369, cars 471 to 486
- Layout against main: everything solid, every door's place and the spawn are the same; only hotel names changed
- 324 unit tests, `play.mjs`, `people.mjs`, `online.mjs` pass (stand-in server)

## After the last review (phases 3 to 6)
- [x] Air conditioners and drainpipes hung in the air: they now need a solid wall behind them (`solidAt`)
- [x] Officers' arms dropped between frames while they aimed: 1,278 of 1,278 aiming frames now have the arms up
- [x] Bystanders ignored police gunfire: `police.heard`
- [x] Number plates were mirrored and all the same: one per model now
- [x] The player's hedge on Low showed its box; hedges on High are planted everywhere
- [x] Also: lawns round houses on High, containers, sacks, rain sky, Low's blue glass, old "PS1" names, basics tips wait while you're wanted
- [x] The loading screen and the phone's Swell app: seven slides in three layers each, inked over the real game (`tools/loading/`), hand-made poses
- [x] Arms and hands going into bodies: `people/clear.js` measures each person in their clothes and keeps arms outside. Folded arms are gone from the street
- [ ] People right up close: hair is stiff, some collars show the shirt through, dithered stubble looks patchy
- [ ] **Asked for by the owner, to do later:** shop interiors seen through the windows look terrible (a night shot of a brick corner shop with a navy awning): blown-out white floor and walls, the people inside look drawn on (flat box figures in plain red and blue, beside a real character model outside): and never move: use real character models that are doing something, one dark counter, nothing on the walls or floor. They need proper fittings and stock, real people, and light that suits the hour
- [ ] Downtown's ground floors are big empty halls (the same job)
- [ ] The map: the destination panel covers the lower left, icons sit on labels
- [ ] Panicking people slide 0.73 m/s on a planted foot (the reviewer's figure; the limit is 0.35 for calm people)
- `play.mjs` needs a window of 640x360 or more: below that the menu has no Story Mode to click
