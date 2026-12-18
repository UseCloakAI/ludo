# The Vela Keys

The Vela Keys is an open-world crime game by Cloak Studios. It's built in HTML, has no build step, and is desktop only (phones and narrow screens get a notice).

| Path | What |
|---|---|
| `index.html` | The intro: Cloak Studios cold open, title, main menu and pause menu |
| `brand/` | The brand kit: logo, colour, type, motion, interface and a sound board |
| `js/cues.js` | The cue sheet. Every beat of the intro in seconds, read by both picture and sound |
| `js/audio.js` | All music, ambience and sound effects, made live with WebAudio (no audio files) |
| `js/scene.js` | The dusk ocean on the title screen, drawn by one WebGL fragment shader |
| `js/intro.js` | The choreography (Web Animations API) and the menus |
| `css/offshore.css` | The game's UI styles and motion tokens (Chivo throughout) |
| `assets/` | `cloak-o.svg` (the Cloak orb, from `cloak/blinks`) and `offshore-mark.svg` (app icon: the O with a coastline) |
| `media/` | Pre-rendered: `intro.mp4` (the film), `ocean.mp4` (title loop), `intro.flac`, `theme.mp3` (the Offshore theme, title loop), `loading.mp3` (Nightfall, a 24-bar loop at 92 BPM), `loading-end.mp3` (a five-second stinger with the city reveal 1.4 seconds in), `loading/` (loading-screen art, two layers per slide, made by `tools/loading`) |

| `game/` | The game, loaded on demand from Story Mode: `main.js` (renderer, loop, adaptive quality), `world.js` (Vela Keys), `sky.js` (dusk sky, sea, light), `player.js` (controller, camera, input), `hud.js` (radar, area names, map) |
| `vendor/three/` | three.js r180, pinned and served from this folder (MIT, see `LICENSE`) |
| `assets/human/` | Creator and crowd data built from MakeHuman (CC0): `human.json` / `human.bin`, `motion.json`, `tex/` |
| `assets/characters/` | Fallback player: `michelle.glb` (Mixamo, slimmed to 409 KB) and `anims.json` (idle, walk and run, retargeted onto her rig). See `CREDITS.md` |

QA deep links: `?scene=title`, `?scene=reveal`, `?scene=menu` and `?scene=pause`.

## The game (Stage 1: world and player)

Story Mode shows a loading screen, then drops you on Tideline Beach. Click to capture the mouse.

| Control | Action |
|---|---|
| Mouse | Look |
| W A S D | Move |
| Shift | Sprint |
| Ctrl or Alt | Walk |
| Space | Jump |
| Esc | Pause (the map tab shows where you are) |

### Street lighting and graphics quality

High uses a 1024 × 1024 depth map for sunlight near the camera. Ultra uses 2048 × 2048. The shadow pass follows animated people, building surfaces, vehicle silhouettes, lamp posts and hydrants. Its building index includes off-camera blocks and shares the main view's vertex buffers. The projected street map handles distance, foliage, night, Low and Very Low. Auto drops the local pass under frame pressure. The game also uses the projected map if the GPU rejects the depth attachment.

For a quick check, stand at the Palm Square crosswalk on a sunny afternoon and rotate the camera. The shadow should stay attached to Hollis. Switch to Very Low and back to High, then advance to night. In the browser console, `__lowtide.info()` reports the extra pass separately in `sunCalls` and `sunTris`. Both values should be zero on the lower tiers and at night.

### Controllers

Any pad the browser sees works (Xbox, PlayStation, generic), in the menus and in game, through `js/pad.js`. Sticks and triggers are analog: how far you push the left stick sets your pace, R2 and L2 squeeze the throttle and brake. On a DualSense the throttle is nearly free until a light wall near the end (push through it to floor it), the brake firms up steadily, and a gun only fires once its trigger breaks through the resistance. `game/feel.js` turns what's happening into haptics, trigger resistance and the light bar.

| Pad (PlayStation / Xbox) | On foot | Driving |
|---|---|---|
| Left stick | Move | Steer |
| Right stick | Look | Look |
| R2 / RT | Fire | Throttle |
| L2 / LT | Aim | Brake, reverse |
| Cross / A | Jump | |
| Square / X | Hands up (hold) | Handbrake |
| Triangle / Y | Use, enter car | Get out |
| Circle / B | Melee | |
| R1 / RB | Reload | Handbrake |
| L1 / LB | Weapon wheel (hold) | |
| D-pad left / right | Change weapon (switch target while aiming) | |
| D-pad up / down | Flashlight / talk (hold) | Flashlight |
| L3 (click) | Sprint, until you let the stick go | |
| R3 | Lock on | |
| Options, Create, touchpad | Pause, map, map | |

On-screen prompts follow whatever you last touched: they show the pad's buttons (PlayStation shapes on a DualSense or DualShock, coloured A B X Y on an Xbox pad, position diamonds and neutral labels on anything else) and go back to keys the moment you use the keyboard or mouse. The same key can be a different button depending on what you're doing (W is the left stick on foot, R2 at the wheel).

Xbox and other pads get rumble for the big events (shots, crashes, gear changes, wheelspin, hits, the heartbeat), plus trigger rumble where the browser supports it. A DualSense gets the full set once it's paired in Settings > Controller (WebHID, so Chrome or Edge, one click, and it reconnects by itself after that): adaptive triggers (pedal resistance, wheelspin and ABS through the pedals, a gun trigger that breaks like a sear and goes slack when it's empty), the light bar (health, the heartbeat, police lights while you're wanted, stars on the player LEDs) and, over Bluetooth, HD haptics: footsteps that change with the ground, the engine's firing pulse, asphalt grain, tar seams, sand and pier planks under the tyres. HD haptics run two ways. Over USB (Settings > HD haptics over USB) the DualSense is a 4-channel sound card whose channels 3 and 4 drive the actuators, so the synth runs in an AudioWorklet and plays straight into them at 48 kHz: Sony's own PC path, best quality, and the only way on a Mac. Chrome asks for the microphone once, only so it can name the DualSense's sound device. Over Bluetooth the page streams a 3 kHz waveform in report `0x32`, a reverse-engineered format (from [SAxense](https://github.com/egormanga/SAxense)), which needs ~94 reports a second. Chrome on a Mac sends Bluetooth reports one at a time (~32 a second), so there it falls back to rumble emulation by itself; Linux and ChromeOS should keep up. Settings > Test HD haptics shows the live stream rate.

The island layout and entrance IDs come from a fixed seed. Material painters have separate random streams. City meshes share vertex buffers by material, with visible index runs selected by camera and distance. Lamps and movable street furniture retain stable world slots and use compact render instances. Lighting combines sky and local lights, a moving ground projection and short-range contact shadows.

Choose Auto, High, Balanced or Performance in Display. Existing settings and balances carry over. The retro filter starts off on new saves. When frames run long, the visual controller narrows fine detail and local lighting before cutting render resolution. The older Auto policy also changes the base tier. See [Phase One](../PHASE-ONE.md) for measured results and the limits of software WebGL testing.

Open Story Mode with `?timing` for asynchronous WebGL timings in `window.__lowtide.info()`. Run [the frame sampler](../tools/frame-sample.js) in the game frame and call `await sampleVelaFrames(600)`. Keep the page in the foreground.

The driving display shows mph, selected gear and engine speed. In Hollis’s house, inspect the Ottoline case board, move between mapped leads with the arrow keys and press Enter to set GPS. E steps back.

The player is Michelle, a rigged Mixamo character. Her idle, walk and run animations blend by speed, sprint plays the run faster, and footsteps fire on the foot contacts. A dusk environment map baked from the sky lights her, so she isn't a silhouette against the sun. If the model can't load, a procedural stand-in takes over.

To add animations to a character, run the retarget tool. It turns each source bone's world-space rotation from T-pose into the target's local space, so rigs with different bone axes still match:

```bash
node tools/retarget/run.js tools/retarget/src/Xbot.glb lowtide/assets/characters/michelle.glb idle,walk,run lowtide/assets/characters/anims.json
```

The source rig isn't committed. Download `Xbot.glb` from the three.js examples into `tools/retarget/src/`.

## Characters (creator) and pedestrians (Stage 2)

Characters are built from MakeHuman's CC0 data (`tools/human/`, see its README). `game/human.js` turns slider values into a rigged, clothed, animated person. `game/creator.js` is the creator, opened by Story Mode the first time and by Character in the menu. The result is saved in `localStorage` and becomes the player.

`game/peds.js` fills the streets with 18 unique people from the same generator, built on MakeHuman's 1,600-vertex body proxy. They walk the block sidewalks, stop now and then, wait for you to pass, and are recycled out of sight. Animation only runs within 70 m.

## Cars (Stage 5)

Six original models (the Marlin saloon, Skiff hatchback, Heron estate, Tarpon pickup, Barracuda coupe and Pelican van) plus the police cruiser and the cab, built in `game/carmodels.js` from side profiles: solid nose and tail, an open cabin with seats, dash and wheel, see-through glass. `game/carrender.js` draws every car on the island from its state: clean cars as instances, packed each frame with only what's in view; a hit car gets its own subdivided copy of the same model that dents where it's struck (paint scraped to metal, glass and lamps broken, wheels bent), with no limit and no drop in quality.

`game/carphys.js` is the driving model: magic-formula tyres sharing a friction circle with drive and brakes, load moving front to back, a torque curve through a five-speed automatic, ABS, a rear-locking handbrake, springs under the body (pitch, roll, kerbs, landing off a jump), and impulse collisions with the world and with other cars. Parked cars and traffic come loose into the same physics when they're hit, then settle (traffic finds its lane again).

`game/traffic.js` drives everyone else. Each driver sees the road ahead as one line along their route (the rest of the lane, the way through the next junction, the street after) and places every car, person and parked car against it by its real footprint, so oncoming cars on a bend or a parked row are never mistaken for something in the way. Speed is IDM+ car-following plus a speed for every bend ahead, braked for steadily; stop lines brake to a stop just short of the line; pedals move at a human rate. Junctions are built from one curve per way through, with a table of which ways cross or merge: signals give the through road the longer green and lefts wait for a gap, elsewhere it's the avenue first, then first come, then the car on the right, and nobody commits into a box they can't get out of. Routes are A* over the lanes (`game/nav.js` on `ngraph.path`, vendored in `vendor/ngraph`): drivers head for somewhere and may park when they arrive; police route to you (aimed ahead of your car, spread over different streets), pass queues on the other side and slow into junctions with traffic crossing.

`game/occupants.js` animates people and cars on the real bodies: getting in (door handle, door swung wide, duck, inside leg first, door pulled shut, hands to the wheel), getting out, pulling a driver out and throwing them on the road, and diving out of a moving car. The nearest drivers are real people at the wheel; further off, a figure through the glass. Traffic parks in free kerbside spaces (the driver gets out and walks off), and people walk up to parked cars, get in and pull out. Ragdolls (`game/rig.js`) have weighted limbs, hinged knees and elbows, real ground friction, and land on and roll off cars.

| Key | In a car |
|---|---|
| E | Get in (or pull the driver out) / get out (at speed: bail out) |
| W / S | Throttle / brake, reverse from a stop |
| A / D | Steer (less lock at speed) |
| Space | Handbrake |
| H / press left stick | Sound the horn |
| J / D-pad right | Toggle the lights and siren in a Safety Cruiser or MKPD Tactical |

Stealing a cruiser leaves its officers on foot. With the siren running, drivers ahead slow and signal before moving right when the shoulder is clear. Cross traffic waits for an approaching emergency vehicle. Pursuing units share available grip between braking and steering, with less grip in rain and on flat tyres.

The player car samples terrain under all four tyres. Braking on mixed surfaces pulls the car toward the higher-grip wheels. Sand adds rolling resistance and leaves tracks behind individual wheels. The controls and tyre simulation are shared across graphics presets.

Hollis uses Pulse Reflex for knockdowns. A second hit adds momentum to the existing body. The get-up starts during the stun and blends into locomotion after the animation pass. The player gets first use of one of the existing 6 / 3 / 1 active body slots. Classic mode keeps passive falls and the same stun timer. Torso impacts trigger a sound based on vertical speed and the material under the body.

`tools/carlab/index.html` renders every model side by side for checking them.

## Five stars (`game/drones.js`)

A citywide siren winds up and down over the island. Police loudspeaker drones cruise the streets round you with searchlights, broadcasting a wanted notice that describes you as you look right now (a woman or a man, roughly how old, the hair, the outfit you're wearing, change it in the wardrobe and the description changes) and where you were last seen. Strike drones come in high, lock on (a red line on you, a beep that speeds up, DRONE LOCKED ON), nose over, and dive at where you'll be, steering until the last 16 m. Break the line of sight during the lock (cover, indoors) and it has to find you again; cut sideways the moment it noses over and it misses (the blast still knocks you about); stand still and it won't. They can be shot down: one round for a strike drone, four for a loudspeaker.

From four stars the police helicopter locks on (a red line on you, the beeping, HELICOPTER LOCKED ON) while it can see you, then fires a pair of rockets at where you were heading, each with its own error, steering only gently once they're away: get out of its sight during the lock, or move hard sideways once they're fired.

## Convenience stores (`game/interiors.js`, `convenience()`)

Bodegas, the Gas Open 24 marts and Keys Liquor share one realistic build in PS1 dress: VCT or checker floor, painted cinderblock with a brand stripe, a drop ceiling with 2x4 troffers, reach-in coolers with a lit header, stocked gondolas (chips, cartons, cans, jugs) with price channels, end caps of cases and aisle signs, a chip wall, a coffee bar with a roller grill, an ATM, an ice chest, a news rack, hanging promo signs and a convex mirror. The checkout has a POS, card reader, receipt printer, lotto and candy racks, a tobacco (or spirits) power wall, a CCTV monitor, rubber mats and an employees-only door. Narrow shotgun stores stock both walls instead. The cash drawer is its own mesh and slides open toward the clerk during a hold-up.

Surfaces are CC0 scans from ambientCG, box-downscaled to 64x64 with 15-bit colour and a 4x4 ordered dither (`assets/tex/cs_*.png`, credits in `assets/tex/LICENSE.md`); packaging art is drawn on 32 to 64 px canvases.

## Hold-ups (`game/interiors.js`, `robTick()`)

Aim a gun at a convenience-store clerk. Most comply: hands up, step to the register, pop the drawer (bell and roll-out), scoop the bills onto the counter in handfuls, then hold the wad out over the counter; **E** takes it and your hand reaches for it. About a quarter hit the hold-up alarm under the counter first: the bell rings, you're at two stars and the MKPD breach team comes through the door if you stay. One in five (three in ten at a liquor store) ducks behind the counter and comes up with a pump shotgun. Everything only moves while you hold them at gunpoint; leave a clerk alone for five seconds and they call it in. Kill the clerk and **E** at the register opens the till yourself (or grabs what's already on the counter).

## Debug menu

Hold 1, 2, 3, 8, 9 and 0 together for three seconds. Up/Down select, Left/Right change, Enter picks, Esc closes: wanted level, rapid-fire pistol, invincible, infinite ammo, heal.

## The street (`game/streetlife.js`)

Pavement bins go over when you run into them, a car hits them or something blows up near them: the drum tips about its foot, the lid flies, the rubbish spills out (they're put back up once you're far away). Litter in the gutters and on the pavements (more in the port and downtown), cans and bottles you and cars kick down the street, black bags by the walls, sheets of paper blown along by the wind. People sleeping rough by shop fronts in the poorer districts, on cardboard with a blanket and a bag, some asking for change, some asleep, some with a shopping cart; hurt or scared, they get up and go. Cats on the pavements ("Simple Cat" by Drummyfish, CC0, `assets/models/cat/`), walking, sitting, washing, bolting from you, gunfire and cars.

| Key | On foot |
|---|---|
| Q (hold, unarmed) | Lock on to the person in front of you |
| E / R (while holding Q) | Positive (greet/defuse/help) / negative (taunt/heckle) response |

## The intro

1. **Cloak Studios.** A cold open in the style of a big studio logo. Black, with room tone and a reversed swell sucking everything in. A line of light opens across the frame, the sound cuts to silence for a beat, then a hit (sub drop, punch, crack, a low D-minor braam and a struck-metal shimmer in a big dark hall) hard-cuts to the on-dark CL(O)AK lockup, over-exposed and split for a few frames. It pushes in slowly while it holds, a light sweep rakes across it, and the orb blinks twice (a soft tick on each close, a water-drop note on each open: D, then A). Then it all sinks to black.
2. **Out of the black.** The dusk ocean comes up out of the dark, with ambience and the opening of the track.
3. **Offshore.** Letterbox bars come in over the water. On the downbeat of the drop, the logo (the O with a coastline) lands in the sky, the letters slide out of it one by one to spell OFFSHORE, and it closes into the O. Then the line, *Don't wait up.*, and Press Enter.
4. **Enter.** The same move in reverse: the letters slide back into the O one at a time, nearest first, and it opens into the coastline logo on its way to the top-left corner as the menu comes in.

The wordmark is one SVG path per letter in `index.html` (Chivo Black Italic, re-spaced, the two Fs sharing one bar). Letters are clipped at the O's right edge, so they appear from and vanish into it. `?scene=reveal` plays the reveal without the film.

Picture and sound both read `js/cues.js`. Picture time zero is set after the audio's output latency, so hits land on the frame they belong to.

## Performance: the intro is a film

To run on low-end devices, the expensive parts are pre-rendered:

- **The film**: the Cloak Studios cold open and the ocean up to the drop, as 1920x1080 H.264.
- **The title background**: a seamless 10 s ocean loop.
- **The sound**: the film's soundtrack, as FLAC. The title loop is the Offshore theme (`theme.mp3`). The old 8-bar engine loop still bakes with `--kinds=loop`.

The page plays the film muted, keeps it in step with the audio clock, and cuts to the live title exactly on the drop. A flash and a small camera punch hide the cut. Only the logo, the menus and the UI sounds run live. If the media can't load, it falls back to the fully live intro.

To re-render after changing the choreography, shader or sound (needs Playwright and ffmpeg):

```bash
node tools/render-intro.js
```

The page has a render mode (`?render=intro` or `?render=ocean`) that runs on a virtual clock. The script steps it one frame at a time, so the output is frame-exact however slow the machine. The audio comes from the same engine on an `OfflineAudioContext`.

## Audio

Everything is synthesized: an FM electric piano, a detuned pad, sub bass, drums, ocean surf built from filtered noise, generated reverbs and a ping-pong delay. All of it runs through a glue compressor, soft saturation and a limiter. The same engine runs on an `OfflineAudioContext`, so you can render the whole intro to a file to check levels.

See the [title guide](../README.md) for local development and private packaging.
