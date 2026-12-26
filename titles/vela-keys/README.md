# The Vela Keys

This directory is the source for the Ludo title `vela-keys`. It was imported from Red-Light-Riviera at `13a7806889bccb8bb8601cbca16368964c29982f` with the subsequent local physics changes. Historical prototypes and brand explorations remain in the original repository.

See the [Phase One handoff](PHASE-ONE.md) for the rendering and control changes, browser measurements, remaining device tests and the proposed LGE integration order.

## Develop

From the Ludo root, run `python3 -m http.server 8000 --bind 127.0.0.1` and open [the menu](http://127.0.0.1:8000/titles/vela-keys/lowtide/?scene=menu). The [game guide](lowtide/README.md) covers assets and gameplay. Run asset tools from this title directory. Audio masters and story sources are development inputs.

The local `lowtide/lge` link points to the shared [engine](../../lge/README.md). Edit the shared modules there. On machines without symlink support use the packaged game to play locally. Target 60 FPS on Chromebooks with 30 FPS minimum.

From the Ludo root run the integration suite and package a local build.

```sh
node --import ./titles/vela-keys/tools/lge-test/three-loader.mjs --test lge/*.test.mjs titles/vela-keys/tools/*.test.mjs
python3 tools/build_vela.py
python3 tools/build_vela.py --beta
```

Each command writes a separate self-contained game to `_private/<channel>/vela-keys/`. Packaging copies the engine runtime, stamps asset URLs, checks syntax and generates a hashed install manifest. The public site build includes only Store artwork from `games/vela-keys/` for this title. Keep the private packages out of `_site/`.

## Director Mode

`lowtide/director/` films trailers and ads from the real engine with cinematic cameras, a scripting API and an offline renderer. It is an internal agent tool, never packaged or linked. See the [Director Mode guide](lowtide/director/README.md); render with `node titles/vela-keys/tools/director-render.mjs <project>`.

## Release and migration

Keep the product ID, installed path and `lowtide_` save keys stable. Record player-facing changes in `lowtide/releases.json`. Use `python3 tools/release.py titles/vela-keys/lowtide/releases.json <version> "<title>"` from the Ludo root to cut a release. Existing installations need a new release version to receive an update.

Before switching publishers, confirm the repository has the intended access controls. Configure LUDO_S3_KEY and LUDO_S3_SECRET in Ludo Actions, plus LUDO_S3_REGION if needed. Disable the old repository's private publisher during cutover so only one workflow writes the bucket. The new workflow publishes changes from beta to beta.json and main to ludo.json. With missing credentials it only builds. Verify the beta install, offline launch and an existing save before rolling out to main. The legacy public URL remains the catalog fallback for clients without an available private build.

## Street rendering and crowd checks

Use Story Mode with `?scene=menu&timing` and the [frame sampler](tools/frame-sample.js). Sample at least 600 submitted frames per route with the frame limiter on Auto. Record device, driver, viewport, power mode and chosen preset. Compare repeat runs after warm-up and after sustained play.

| Route | Conditions | Checks |
| --- | --- | --- |
| Tideline Avenue near (22, 300) | Drive east at dusk in rain, then clear the weather | Shopfronts and lamp reflections, tire spray, wet patches drying, silhouettes on the promenade |
| Palm Square near (10, 14) | Walk around the fountain at lunchtime, then after 10 PM | Five vendors during open hours, G to focus, Q for a sample, E to chat. Check that vendors leave at closing and fountain sound fades outside the square. |
| Downtown near (48, -182) | Drive through traffic at night | Moving headlights and brake reflections, local encounters on foot, smooth changes in street detail |
| Return to Tideline | Repeat after ten minutes | Compare frame times, texture and geometry counts against the first pass |

`walkerLimit` counts available pedestrian slots, separate from the market NPCs. Everyone on the street is one of these: there are no stand-in figures. People come and go only where no camera can see them (`lowtide/game/sight.js`). The frame sampler records these values alongside frame percentiles and pressure changes. Check median and 1% low on a physical Chromebook before reporting device performance.

### Pedestrian rendering

The frame sampler also reports `compactWalkers`, `detailedWalkers`, and `culledWalkers`. These count small single-mesh figures, nearby upgraded figures and characters outside the camera view in the main color pass. Other visible actors use the standard model. `sunCalls` and `sunTriangles` count the separate daylight shadow pass. `slowFramePercent` tracks the share of submitted frame intervals above 34.5 ms, allowing a little display timing jitter around the 30 FPS target.

At Palm Square, compare the same camera angle on Very Low and High. Approach a walker, zoom in, then pan past them. Clothing colors, gait and facing should stay consistent. On High and Ultra, nearby walkers can gain a higher resolution face and more detailed geometry once the browser gets idle time. In a fight, check that impacts and wounds continue to follow the original skeleton.

## Wheel and suspension checks

Drive a Barracuda through a slow turn in Palm Square and hold Space while moving. Check that the rear wheels lock while the fronts keep rolling at different speeds. Try a burnout on the Skiff and the Barracuda. Smoke should follow the driven axle. Cross the shoulder with two wheels on sand, then check the marks and spray in rain. Outside turns, the car should remain grounded over a narrow curb. A drop off the quay should still let it fall into the water.

The player samples suspension at the drivetrain substep rate on every graphics preset. Traffic keeps its cheaper ride update. The tests in `tools/wheels.test.mjs` compare a narrow bump and a landing at 30, 60 and 120 simulated frames per second. Those tests isolate the physics from rendering.

## Window lighting and reflections

Day and night, each building uses its own pattern of lit rooms and glass tints. High and Ultra use the map footprints to estimate the roofline reflected in each pane. The view is approximated from each building's center. Moving traffic and individual pedestrians are excluded. A background worker builds the profile, with short main-thread slices as a fallback. The profile holds the nearest wall and highest apparent roof in each of 256 directions. It uses 1 KiB per building and shares the window draw call.

Low, Very Low, retro rendering and automatic performance fallback disable the roofline effect. A cold start on Low skips the profile build. Switching down after High retains the texture for reuse. To check transitions, face downtown from Palm Square at sunset, switch to Very Low and back, and inspect the upper floors as the view changes. Office windows should vary between buildings. Blinds and sashes should stay opaque.

## Police searches and witnesses

The police only know what somebody saw. `game/evidence.js` keeps the case file: your face, clothes, car, weapon and whether they have you on camera, each with what it looked like at the time. Every officer, witness and camera gives what they could make out from where they stood, and the search uses the file, never your real position.

The stars say how close they are:

| Stars | Meaning |
|---|---|
| Hollow white | It's been reported, but nothing on file describes you |
| Solid white | They can see you |
| Flashing white | They've just lost sight of you |
| Red | Out of sight, and the description on file still fits you |
| Hollow red | They have a description, but nothing in it fits you now |

Each thing that ties you to the crime is a symbol under the stars: a person (face), a hanger (clothes), a car, a weapon and a camera. A symbol comes in when it goes on file and fits you, is crossed out and leaves when it stops fitting, and comes back if you go back to it. `game/wantedhud.js` draws both. It only touches the page when something changes.

How the officers work a case:

- The nearest unit drives to where it happened, the rest take the streets round it. Then two officers get out: one walks to the spot, the other goes round the block.
- With nothing on file they ask the people nearby. If you're close and look out of place (running, armed, hanging about) they stop you for a word. Stand still and you're cleared. Run and it goes out on the radio.
- With a description they check people dressed like you and cars like yours.
- When they give up, the area stays hot for a while, shown in dim red on the radar with the symbols still up. Being recognized there reopens the case. A crime somewhere else starts a new file.

To check it, commit a crime with a witness behind you and out of view of your face: the stars should be hollow, with no symbols, until somebody gives a description. Leave a reported car out of sight and its symbol should be crossed out and go. Change clothes at home, or from the open trunk of a car you've driven, and the hanger should go. You can't change while they're watching.

At one star, watch the amber line under “Under suspicion” and “Officer reporting”. Break sight before the first meter fills to let suspicion fade. Once the officer starts a call, getting behind cover still lets the report go through with the last position, movement and description the officer saw. An officer who goes down during the call cannot complete it. Nearby gunfire and explosions can also redirect an active search.

Stand near an officer with a wall between you and then step into the open. The surrender prompt and arrest should require a clear path. Repeat on Very Low and High. The six-star command drone still updates the search area while airborne. Tests are in `tools/evidence.test.mjs` and `tools/dispatch.test.mjs`.

## Foot placement and falls

Stand across the edge of a sidewalk with one foot on the road. Each ankle should follow its own surface. Try a running jump and tap Space shortly before landing. A buffered second jump should interrupt the landing pose. The same movement and impact rules apply on every graphics tier.

The controller computes impact speed at ground contact. On pavement a normal jump lands at 5 m/s. Damage starts above 10.5 m/s, about a three-metre drop from rest. At 12 m/s the active ragdoll takes over. Grass and sand reduce effective impact speed by 14%. Armor stays intact. Water uses the existing splash and swimming response. Tests in `tools/footing.test.mjs` exercise both the production clips and the offline fallback rig.

## Traffic checks

On a straight road, watch a driver approach a crossing from the curb. A walker headed into the lane should prompt earlier braking than one headed away. A person standing in front of the car should hold the queue. Once they clear the lane, the cars should move again. During a hard stop from speed, check both indicators and listen for a single short tyre sound. Rain increases the following distance.

The game uses the same prediction on every tier. The tests in `tools/traffic.test.mjs` cover approaching pedestrians, emergency braking, passing, reversing and parking. Crossing tests use dry and wet roads at 30, 60 and 120 simulated frames per second.

## Locomotion

The [reference study and tuning notes](tools/anim/LOCOMOTION.md) cover the six authored gaits and player-only corrections. Hold Alt or left Control to walk, use normal movement to run and hold Shift to sprint. Analog stick travel sets the pace. With a weapon aimed, movement changes the step direction independently of facing.

Add `&locomotion` to the development menu URL and enter Story Mode. The overlay shows velocity, the trajectory, balance and foot targets, plus contact weights, phase, gait, blend and timings. It lives under Director Mode and is omitted from private builds. Only the local player pays the cost of the terrain and lock passes.

To reproduce the checks, serve the checkout from the Ludo root on a free loopback port. The browser check needs Playwright and Chromium. Set `CHROME` to a local executable if needed. The first command starts the server. Run the other two in a separate terminal from the same directory.

```sh
python3 -m http.server 4310 --bind 127.0.0.1
node titles/vela-keys/tools/locomotion-browser.mjs http://127.0.0.1:4310
node titles/vela-keys/tools/locomotion-browser.mjs http://127.0.0.1:4310 _director/steps
```

The first browser run drives the city simulation, checks the overlay, runs the movement scenarios on the loaded rig and times the player in isolation. The capture run saves a city frame and a fixed-input sequence on a grid. Numbered images are at 30 fps. The shoe close-ups and `samples.json` use 60 simulation steps per second. The lowest vertex is relative to a level floor in metres. Positive values during a running flight or jump are expected. Compare the same input frames across builds, allowing for different step phases and supporting legs.
