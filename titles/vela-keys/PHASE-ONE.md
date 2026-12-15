# The Vela Keys | Phase One

## Presentation brief

Cloak Studios' coastal crime game follows Hollis Vane through Bellwether, Port Salt and Tideline. The tone is warm, uneasy and salt-worn. Leave the ocean loop and the world in view. Use the existing cut-through horizon mark, local Chivo for choices and Barlow Condensed for instruments. Set counters in tabular figures. Pair warm white ink with indigo shadow (#171e30) and a shell pink selection accent. Reserve teal for navigation and red for danger.

Keep the existing intro cues, title, left-side navigation, pause and map states. Let the real load drive progress over the local cast plates. Keep vitals and navigation left, cash and alerts right. Show driving feedback only at the wheel. Use the existing keyboard, mouse, pad and sound routing. Avoid extra screen effects in reduced motion and low UI modes.

## Scope and initial audit

Work starts from Ludo `2475e368`. Only the private title, its documentation and its development tools changed. Both private channels are local builds. The public listing, release number, shared `lge/`, controller mappings and existing save keys are intact. The development link under `lowtide/lge` still resolves to Ludo’s engine. No new external assets, libraries, hosted services or runtime permissions are required.

| Observation in the original build | Decision for this pass |
| --- | --- |
| Large batches and 1,002 chunk meshes submitted 329,235 triangles at the porch. The old weak-device warm-up redrew accumulated batches. Visibility updates could lag a camera cut. | Reuse world-space vertices, refresh visible index ranges before every draw and warm the first view once. Audit actual draw ranges, including instances. |
| The same seeded generator controlled painting, lots, entrances and parking. Changing a texture could move a saved property. | Keep the historical number of layout RNG calls in `world.js`. Use independent seeded painters. Compare spawn and the ordered entrance sample during browser QA. |
| Small baked facade tiles put window parts on corners. Low settings removed much of the street-level depth. Large simple crowns and uniform hedges dominated the starting view. | Align complete bays to walls, match masks and illumination to new glazing, build physical trim at the house and shops, and use cutout crowns. |
| Water read as a horizon-coloured plane. Shoreline work covered a much larger area than the visible foam. | Share a periodic mipmapped wind field between clouds, ripples and swash. Use the actual tide line for the foam strip. |
| Cars already had hinged panels, damage, drivetrain, suspension and wheel loads. Even distant cars could draw costly parts or lose their wheels. | Keep those systems. Add a third body representation and low-cost rotating wheels. Apply surface tuning only to the car being driven by the player. |
| The character rig, gait blender, room fixtures and near-door actions were functional. Skin palettes were quantized, blocked movement continued to drive the gait, and the first visit described a different home. | Keep existing clips and interaction ownership. Add secondary poses, clothing seams, landing input buffering, short movement steps and a tour matching the house. |
| The menu had an inactive Credits row, a fixed minimum loading hold and an inconsistent capture sequence. Missing cash parsed as zero. | Make Credits usable, retire loading imagery on entry, request pointer lock before fullscreen and distinguish a new balance from a saved zero. |

The rendering and simulation budgets are independent. Existing population, traffic, navigation, awareness, spawning, scheduling and AI-specific performance controls stay with the concurrent AI work. The title still calls its pre-existing quality policy. The new pressure signal is consumed only by graphics.

## Implementation map

Paths below are relative to `titles/vela-keys/lowtide`.

- **Scene submission** — `game/city/batches.js`, `game/world.js`, `game/graphics.js`, `game/main.js`. Each static world-space material has an index buffer. Cells retain conservative bounds around the original triangles, including triangles that cross a cell. Only a change in visibility rebuilds the index prefix. Ground and tall silhouettes reach farther than small fittings. Aerial views bypass distance gates. Prop owners retain their slot numbers, matrices and colours while the renderer compacts visible slots into separate draw buffers. Signal and lamp owners can continue updating original instances.
- **Materials and exterior lighting** — `game/city/{build,surfaces,shade,playerhome,ext_midtown,garden}.js`, `game/sky.js`, `game/ps1.js`. Facade painters enlarge source tiles fourfold per axis and line up mullions with emission and room masks. A live sky gradient supplies view-dependent reflections. Rain, solar direction and water depth change street, paint and beach highlights. Projected building footprints and tree silhouettes use a 512² local ground texture over 128 m, refreshed on changes of block or light direction. Character contacts have soft edges. The sea and clouds share a 128² wind field. The game still has a single display pass.
- **Adaptive quality** — `game/graphics.js` and `game/main.js`. High uses up to 1440 vertical pixels. Balanced starts at 78% with an 800 px ceiling. Performance starts at 63% with a 600 px ceiling. Hardware rendering floors at 432 px unless the window is smaller. Software WebGL at the lowest tier starts at 50% with a 360 px floor. In Auto and the two lighter presets, a 60-frame window needs at least 15 frames above 36 ms to increase visual pressure. Four good windows allow a recovery step. First shrink fitting and prop range, window depth and local light counts, then reduce render size. High is manual. The pre-existing Auto tier changes still have their own thresholds. The independent pressure controller recovers within a tier.
- **Characters and control** — `game/{player,motion,ps1char_geo,ps1char_tex}.js`. Close clothing adds a turned collar and trouser cuffs. Both character levels use smooth mipmapped painters. The player's additive shoulder and arm poses follow turns, changes of speed, takeoff, bracing and door reaches. Movement resolves in steps shorter than the capsule radius. Gait uses achieved horizontal speed when blocked. Jump input has 116 ms of buffering and 85 ms of grace after leaving ground. Swimming, burden and wading rules still gate jumping.
- **Fleet, driving and audio** — `game/{carmodels,carrender,handling,vehicles}.js`, `js/audio.js`. Far silhouettes use actual model outlines, roof rake, lights and livery. Camera projection scales the thresholds. Draw buffers upload the used prefix. Damaged or moving panels keep their close representation when needed. Driver-only steering has separate return and turn rates. Grip and rolling resistance approach the new surface over time, with no new drag in flight. The existing 120 Hz drivetrain receives the resulting grip. Tyre noise tracks speed, loose ground and wetness. Foot contacts alternate in stereo with a quieter toe scuff and material-dependent filtering.
- **Rooms, missions and UI** — `game/{interiors,homelife,heist,hud}.js`, `index.html`, `js/{intro,settings}.js`, `css/offshore.css`. One feathered contact layer grounds furniture in each generated room. A brief reach precedes a door cut. Closed bank prompts hide the action key. The home tour uses exterior light outside. The Ottoline board resolves actual named entrances and lets the player select a lead with arrows or W/S and set GPS with Enter. Unmapped notes stay readable. The bag display reports distance home. The driving display shows mph, gear and a rev bar. Legacy saves retain their filter preference. The existing map and route code is unchanged.

## Validation and measurements

[Matched captures](qa/comparison.jpg) · [Gameplay captures](qa/gameplay.jpg) · [Machine-readable samples](qa/profile.json) · [Frame sampler](tools/frame-sample.js) · [Regression tests](tools/graphics.test.mjs)

Rows in the comparison show the Vane house, Tideline Beach, the beachfront avenue and a liquor store. Images are from the live WebGL game. The original standalone prompt and Ludo migration notice remain in the left captures. The later run dismissed the migration notice, and a normal click captured the pointer. Screenshot sheets scale the original captures to fit. The game has no dependency on these files.

### Environment and method

Chromium 156.0.8078.79 on Linux, 1366 × 768 CSS viewport, two CPU cores of quota on a Xeon Platinum 8573C host, 8 GB memory allocation, WebGL 2 via ANGLE Vulkan SwiftShader. No hardware GPU was exposed. Tests used a new profile, local HTTP, Story Mode via `?scene=menu&timing`, Auto quality, character setup already completed and sunny weather unless specified. The original used the source tree. The updated game ran from the main package. The original used animation frame intervals and the update counted rendered frames. Both were well below the cap. Pointer capture, scene activity, cache state and garbage collection differed, so these are diagnostic comparisons.

The baseline load reached the game API in **72.1 s** and the visible play state in **85.3 s**. The final isolated package run took **46.0 s** and **61.6 s** respectively. An earlier package test with a concurrent menu browser took 85.4 s and 98.4 s. Host contention matters. These are wall times from a Story Mode click, including shader work and transition scheduling. First input latency was not isolated. The package contains 303 files totalling 79,739,701 bytes. It uses a local engine copy and existing media.

Frame percentiles and the Work and GPU columns are milliseconds. Work is the game's instrumented main-thread time including submission and possible stalls, measured without CPU counters. The GPU column is a mean of asynchronous WebGL elapsed queries around the scene and display draws on this software driver. The two overlap. Calls and triangles are main-scene means, excluding the final blit. Heap is sampled JS heap in MiB, excluding GPU resources. The 1% low is the reciprocal of the slowest 1% mean interval. Each short sample has just one such frame. Tails are indicative only. The JSON includes actual buffer sizes at sample end and graphics resource counts.
| Scene | Frames | Buffer | FPS | 1% low | Median | p95 | p99 | Work | GPU | Calls | Triangles | Heap |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Porch · original | 24 | 683 × 384 | 1.48 | 0.97 | 583.4 | 1016.6 | 1033.2 | 35.58 | — | 200 | 329,235 | 214.16 |
| Porch · updated | 24 | 683 × 384 | 1.33 | 0.85 | 683.3 | 1150 | 1183.2 | 28.45 | 696.76 | 142 | 71,990 | 268.05 |
| Beach · original | 15 | 683 × 384 | 2.39 | 2 | 400 | 500 | 500 | 12.54 | — | 81 | 279,459 | 214.48 |
| Beach · updated | 15 | 683 × 384 | 3.24 | 1.71 | 300 | 583.3 | 583.3 | 16.27 | 264.39 | 51 | 55,450 | 284.72 |
| Avenue · original | 20 | 683 × 384 | 1.88 | 1.43 | 550 | 666.7 | 699.9 | 50.29 | — | 165 | 297,540 | 216.2 |
| Avenue · updated | 20 | 683 × 384 | 2.29 | 1.18 | 416.7 | 550 | 850 | 19.7 | 386.67 | 135 | 69,347 | 276.99 |
| Liquor store · original | 16 | 683 × 384 | 3.44 | 1.94 | 283.3 | 516.6 | 516.6 | 9.42 | — | 92 | 114,136 | 208.91 |
| Liquor store · updated | 16 | 640 × 360 | 3.64 | 2 | 266.6 | 500 | 500 | 9.57 | 231.87 | 91 | 37,022 | 145.14 |
| Night rain · updated | 12 | 640 × 360 | 1.94 | 0.73 | 450 | 1366.6 | 1366.6 | 25.95 | 424.41 | 136 | 69,285 | 139.86 |
| Driving · updated | 22 | 640 × 360 | 2.03 | 1.09 | 466.6 | 816.7 | 916.7 | 22.11 | 445.35 | 102 | 74,959 | 155.85 |

Compared with the original, the updated porch submitted 78% fewer triangles and 29% fewer calls. The scene had 417 direct children and 32 city meshes, down from 1,380 and 1,002. Porch main-thread work fell from 35.58 to 28.45 ms. The porch frame rate still **fell** from 1.48 to 1.33 FPS. Beach and avenue rates rose, but their slowest frames worsened. The store ran at a smaller buffer after the adaptive controller reacted. Early heap readings reached 285 MiB before dropping near 140 MiB in the same run. An earlier iteration sampled 138 MiB at the porch. The measurements do not establish a lower peak or a leak-free session.

### Reproduction and coverage

From the Ludo root, use these checks. The benchmark commands measure simulation or first-impact work alone.

```sh
node --import ./titles/vela-keys/tools/pulse-instinct/three-loader.mjs --test lge/*.test.mjs titles/vela-keys/tools/*.test.mjs
node lge/vehicle-bench.mjs
node --import ./titles/vela-keys/tools/pulse-instinct/three-loader.mjs titles/vela-keys/tools/vehicle-damage-bench.mjs
python3 tools/build_vela.py
python3 tools/build_vela.py --beta
python3 -m http.server 7301 --directory _private/main/vela-keys --bind 127.0.0.1
```

- All 41 tests passed, including eight new checks for visibility, changing instance slots, quality recovery, disjoint timing, distant models, surface response and landing controls. Both builds checked 93 scripts. All 303 paths in each install manifest matched their SHA-256 checksums and sizes. Both channel payloads matched. No upload, release bump or publication was performed.
- The 12-car benchmark measured a median 0.1175 ms per simulation batch at 120 Hz dynamics and 60 Hz ride. Warm-cache first-impact median / p95 milliseconds were 0 / 0 at 2 m/s, 1.203 / 5.520 at 9 m/s, 1.658 / 3.406 at 21 m/s and 1.697 / 3.352 at 30 m/s. These tests omit rendering. The existing low-speed path can measure below timer precision.
- Tested the menu, Credits opening and closing, Display and Controls tabs and map at 1440 × 900 and 1366 × 768. The smaller run used reduced motion. Settings and a stored zero survived page loads. The fresh game showed $4,820. The first five sampled entrances, spawn position and yaw matched the baseline, with 429 total doors. This does not exhaustively verify every property, parking assignment or old save.
- The browser exercised forward movement, a keyboard jump, home entry, first-visit tour, skipping, the board and GPS, and leaving. The board was opened directly in the test. The Down arrow and Enter selected Ashby Tidewater and its waypoint persisted after exit. Testing caught a cinematic opacity rule that hid the panel and the Skip prompt. The corrected panel was visible with equal scroll and client heights.
- To sample another device, open the served game with `?scene=menu&timing`. Choose Story Mode. In the game frame console run the contents of `tools/frame-sample.js`, then `await sampleVelaFrames(600)`. Keep the tab focused. Use a separate save profile for these QA steps. `window.__lowtide` exposes `setTime(minutes)`, `setWeather(name)`, `player`, `rig`, `world` and `interiors`. The test moved the player to known coordinates, reset velocities and the camera spring, waited eight display frames, captured the view and sampled. It did not change simulation policy.

| Scene | Placement | Clock and conditions |
| --- | --- | --- |
| Porch | Default spawn in Bellwether | 950 minutes, sunny |
| Coast | x 17, z 340, camera yaw 2.11, pitch 0.08 | 1040 minutes, sunny |
| Avenue | x 22, z 300, yaw −1.60, pitch 0.08 | 890 minutes, sunny |
| Night | Same avenue | 1260 minutes, rain |
| Shop | First entrance with kind `liquor`, direct entry | 1000 minutes, sunny |
| Driving | Tarpon, keyboard entry into a parked car followed by a controlled placement on the avenue at x 22, z 300, heading π/2 and 24 m/s initial eastward velocity. W held for the sample. | 850 minutes, sunny |

The test reached the Tarpon’s driver prompt, entered with E, completed the seat animation and reached 28.74 m/s (64 mph) in fourth gear after the controlled start. Camera, road sound parameters and gauges updated in motion. The session ended at 306 rendered frames after changing among Balanced, High and Performance at 900 × 540. There was no reported WebGL context loss, game exception or missing asset. Full, simplified and disabled room shader paths each linked and drew three facade samples in a separate test. The integrated game selected the simplified room path at startup on this host. The home interior still in the gameplay sheet comes from the preceding package test. The run was too short to assess long-term stability.

## Limits and next validation

- **The 30 FPS target remains open.** This host rasterizes in software. Even with fewer submitted triangles, software frame times remained far outside 33.3 ms. Extra texture lookups, masking, more detailed shading, GPU instrumentation and the active input path all affect this comparison. Do not infer integrated-GPU performance from these numbers. A single run cannot isolate the causes.
- Visual quality still reflects a procedural browser game. Foliage uses crossed cards. Shadows are soft or projected onto the ground, without full self-shadowing. Wind-driven reflections approximate sky and weather and cannot mirror arbitrary nearby buildings. Interior windows use procedural parallax, with a simplified path on weaker devices. Frustum culling does not determine visibility through intervening buildings. Mesh transitions and cutout edges can still be visible. The art pass does not replace every building, garment or venue. The controls, mission UI and case board extend existing content.
- Loading still constructs the island in memory. Warm-up now limits redundant submission, but first appearances can still compile a shader or upload assets. Test time to first *controllable* frame with a cold cache. Profile first entry into a busy shop, rapid camera turns, wet asphalt at night, a crowded intersection and fast travel. Compare an empty menu process with a single running game. Treat heap readings as samples between collections.
- No Chromebook, physical controller, speaker audition, multiplayer session, thermal soak, WebGPU path or production delivery was verified. The speech worker emits its existing meSpeak raw-output warning. Test stereo, ambience, audio focus, pause/resume, haptics, old saves and controller-only interaction on devices. Check door reach alignment across character heights and on slopes. The automated tests cover selected interaction paths, not full narrative playthroughs.
- The most useful next hardware test is a low-power ChromeOS integrated GPU, a current retail browser and a 1366 × 768 display. Record model, GPU driver, browser, power mode, memory and thermals. Warm for five minutes, then run three 600-frame windows per route on each preset, with an additional 20-minute driving and interiors loop. Save cold/warm launch, frame distribution, stalls and memory drift. Repeat with GPU timing disabled to quantify measurement overhead. Compare a fixed view at common buffer dimensions as well as the presets the player receives. Require whole-game evidence before any 30 FPS claim.
- Start profiling with fill cost and overdraw, shader compilation, graphics stalls and garbage collection. Isolate the ground shadow, alpha foliage, reflective surfaces and final tone mapping individually. Keep the stronger effect only where its measured visual benefit justifies the cost. Check mobile tilers before considering a depth prepass. Dynamic GPU occlusion, spatial streaming, off-thread city generation and a second graphics backend remain unproven here.

## Phase Two handoff for the next turn

No engine migration was performed. Refer to the repository’s `lge/AGENTS.md`, current engine exports, title link and `tools/sync_lge.py` before integrating. Start from this working tree including new files. Preserve the current title build for A/B measurements. Private channel builds stamp URLs from Git HEAD even with uncommitted changes, so clear the browser cache or use isolated local origins for the comparison.

| Order | Source candidate | Reusable contract and test |
| --- | --- | --- |
| 1 | `game/graphics.js` and `tools/frame-sample.js` | Extract opt-in frame counters and nonblocking timing first. Keep raw frame intervals, simulation/submission work and GPU results separate. Test unsupported extensions, disjoint queries, context loss and capped display rates. |
| 2 | `FrameBudget` and `renderSize` in `game/graphics.js` | Accept a target, limits, aspect, pressure windows and recovery thresholds. Return recommendations. Leave Chromebook detection, UI choices and resource policy in the title. Test hysteresis, pauses and resize. |
| 3 | `game/city/batches.js` | Separate numeric cell partition and visible index packing from a Three.js adapter. Require stable world-space triangles with explicit bounds. Keep street-specific heights, distances and aerial behaviour in title policy. Test indexed and non-indexed geometry, moving cameras, teleports, empty sets and large index ranges. |
| 4 | `PropView` and `upload` in `game/graphics.js`, plus `game/carrender.js` | Make instance compaction and dirty ranges opt-in. Document source ownership, colour updates, variable capacities and disposal. Test hidden suffixes, scene removal, projection changes and a non-driving sample. Keep model definitions, wheel styles, damage and livery in Vela Keys. |
| 5 | `game/city/shade.js`, `game/city/surfaces.js` and `game/sky.js` | Evaluate a generic local footprint projector, mipmapped periodic field and shared sky uniforms. Isolate renderer-specific shader hooks behind a versioned optional adapter. Keep tide line, room generator, architecture, road textures, palette, tree shapes and weather tuning local. |
| 6 | `game/handling.js`, `game/player.js`, `game/motion.js` and `js/audio.js` | Consider optional surface response, input buffers, steering damping and contact event helpers after tests on another title. Keep the current vehicle step signature, fixed timestep and surface hook. Leave controls, skeleton names, sound design and animation choices here. |
| 7 | Engine docs, isolated tests, package sync and adoption | Export additively and preserve old imports and default behaviour. Keep renderer dependencies out of simulation-only consumers. Test an independent scene, sync the runtime into staging, run all supported title suites, rebuild both channels and remeasure the same views. Remove duplicate title implementations only after comparisons pass. |

### Coordination with the AI developer

The renderer consumes existing transforms, visual states, vehicle dimensions and material data. It does not own entity lifetime. Continue supplying stable instance indices or stable entity IDs, world transforms, colour, visibility and changes to active counts. For shared Three.js buffers mark a changed source attribute `needsUpdate`. If an owner replaces a whole buffer, recreates a mesh, changes capacity or moves it under a transformed parent, coordinate a new binding. The current adapter assumes a fixed maximum capacity and world-space transforms. The compacted draw slot is private to the renderer and must never be used as an entity ID.

Keep visual culling independent of movement, collision, perception and simulation. Preserve the existing driving surface callback and public pose/seat contracts. Smarter crowd or traffic reactions, navigation, spawning, AI-specific budgets and scheduling changes are intentionally deferred. No AI integration into Phase Two is authorized. If the next profile suggests simulation pressure, relay the measured scene, frame distribution and subsystem timings to the AI developer without changing those systems.
