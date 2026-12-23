# Vela Keys people and motion: where it stands and what's next

For whoever picks this up. Branch `claude/vigilant-shannon-5jx62s`, draft PR UseCloakAI/ludo#89. Read this, then `REFERENCE.md` beside it, then `lge/AGENTS.md`. Delete this file when the work is released.

## What was asked, in the user's words
- "Redesign the base character system for The Vela Keys. Upgrade it so that the animations can be advanced. While being optimized for chromebooks and upwards to macs alike. With as good looking and realistic looks as possible."
- "Hybrid of original code and high quality realistic public assets. Make sure the facial features and stuff is customizeable. I want GTA 5 level modeling."
- "We study reference and make our own original changing animations and system like GTA 5 and 6 that is advanced and mixes animations"
- "I want you to build professional quality animation, you are capable of it"
- On reel 1: "It should look more fluid."
- Latest: "Upgrade the mechanics significantly to be smooth, naturally animated, and fluid like GTA 5s fluid animation system."

**Decided:** the models stay as they are, only the flaws below get fixed. Everyone in the game gets them, scaled by tier. Blender only as an offline tool, if at all.
**Rules:** every clip and line of code is original. Study reference, never trace it. No mocap and nothing of Rockstar's ships. `beta` and `main` only when the user says so.

## Built and working (not in the game yet)
| Part | Where |
|---|---|
| People: 51 sliders, 26/60/67-bone rigs, skin, hair, eyes, cloth, four detail levels | `lowtide/game/people/shape.js`, `look.js` |
| People pack builder | `tools/human/`, see its README |
| 18 clips written in code, with a baker that rejects bad ones | `tools/anim/`, table in `REFERENCE.md` |
| Player: blending by speed, inertialized switches, layers, carriage, mirroring, root motion | `lge/pulse/graph.js` |
| Breath, looks, leans, flinches, damped springs. Already in the live game | `lge/pulse/animate.js`, `lowtide/game/pulse.js` |

The live game still runs the old people: `game/human.js`, the 21 MB `assets/human` pack and 6 Mixamo clips on `AnimationMixer`.

## Set up and look at things
From `titles/vela-keys`, with any work folder `W` outside the repo:
```bash
sh tools/human/setup.sh W                                       # about 700 MB the first time; leaves W/pack
node tools/anim/bake.mjs                                        # checks, then writes motion.bin. Writes nothing if a check fails
node tools/anim/fluid.mjs                                       # how fluid, in numbers
node tools/anim/reel.js W/pack W/x.png clip-punch,ramp --still=16   # stills of a clip or a shot
node tools/anim/reel.js W/pack W/reel.mp4                       # the whole reel, about 3 minutes
node tools/motion-bench.mjs
```
Tests, from the repo root (226 pass, 1 skipped):
```bash
node --import ./titles/vela-keys/tools/lge-test/three-loader.mjs --test lge/*.test.mjs titles/vela-keys/tools/*.test.mjs
```

## Why it isn't fluid yet
### In the clips and their player
| Cause | Where | Way in |
|---|---|---|
| Moves brake at every pose: a value has zero speed wherever it changes direction, and at both ends, so parts stop together. `fluid.mjs` counts 49 such moments: idle 13, idle_wait 10, talk 10, stop 5, turn_left 3, walk, brisk and punch 2 each, start and stand 1 each. Some are real pauses | `open` and `keyed` in `keys.mjs`, `curve` in `gait.mjs` | Splines that carry speed through a pose, a little overshoot allowed, feet kept exact. Stagger the keys: hips, chest, shoulder, elbow, wrist, fingers |
| Loops over 3 s are stored at 12 frames a second, one-shots at 30, gaits at 40, and all are joined by straight lines, so joint speed jumps at each stored frame | `bake.mjs` (`fps`), `Clips.sample` in `graph.js` | Cubic sampling, higher rates where `kink` is high |
| Nothing trails: spine, hands and head arrive with whatever moves them | `solve.mjs`, `graph.js` | Overlap in the clips, and springs at runtime on chest, head, arms and hands |
| A loop repeats exactly | `graph.js` | Small seeded changes in stride, swing and timing |
| **Reel 1 was filmed without `animate.js`**, so none of its leans, breath or springs show, and at 30 fps with no motion blur | `reel.js` | Run the Animator on top, film at 60 |

### In how the game moves people
Smooth clips can't fix these. This is the "mechanics" half of the request.

| Today | Where | What it does to the look |
|---|---|---|
| Speed eases straight to its target: about 95% in 0.4 s, whether that's a walk or a sprint. A stop from a sprint takes about 0.3 s and 0.7 m | `player.js` `update` (`acc`, `k`) | No push off, no braking, no weight |
| Facing eases at 11 a second, so half a turn is nearly done in 0.3 s at any speed | same, `this.yaw` | Spins on the spot instead of turning, planting or pivoting |
| Pedestrians have no acceleration: each step is `speed * dt`, facing eases at 10 a second | `peds.js`, "move, out of walls" | They snap between standing and moving |
| Clip playback chases the speed | `player.js` around `act.walk.timeScale`, `gait()` in `peds.js` | Feet are corrected after the fact by `footing.js` |

## Step 1: fluid motion and movement
Target: people have weight. They gather speed, brake, bank, plant and pivot, and everything about them flows from one thing to the next. It must still feel quick in the hands: input shows on screen within a frame or two, and nothing takes control away for long.

1. **Clips and sampling:** fix the first table.
2. **Locomotion (new, `lge/pulse/`, no three.js, works for the player, peds and online people):**
   - A motion model between "wanted direction and speed" and the body: acceleration and braking limits that depend on speed, a turn rate that shrinks as speed grows, so runs curve. Critically damped, frame-rate independent.
   - A short look ahead (about half a second) of where they're going, for choosing clips and turning the head and shoulders first.
   - Moves chosen from it, at the right foot: start in any direction, stop from a walk and a run, plant and pivot on a reversal, turn in place, small shuffle steps.
   - Strafing and walking backward for aiming and fighting, blended by direction.
   - Root motion and the model must agree, so feet don't slide and the capsule still decides where they can go.
3. **On top, every frame it's needed:** foot placement on slopes, kerbs and stairs with the hips following (grow `footing.js`), lean and bank from real acceleration, head and eyes leading, springs, a stumble on a bump, landing weight by fall speed. Reuse the Animator, don't write a second one.
4. **In and out of physics:** hits blend from the current pose and speed into the ragdoll (`lge/pulse/ragdoll.js`, `game/rig.js`) and back up through a get-up that starts from the pose they landed in.
5. **Clips this needs:** starts at 90 and 180 degrees, run stop, walk and run pivots, turn 180, strafe and backward walk, jog and run bank, step up and down, stumble, jump, land light and heavy, two get-ups.
6. **Reel 2**, 60 fps: the same shots as reel 1, plus a player-style run (sudden turns, reversals, stops, a slope, stairs, a shove), with a half-speed pass on the hard moments and a side by side against the motion in commit `e8ba58f`. Drive it from scripted input through the real motion model. **Then stop for the user's notes.**

Budget: animation under 8.75 µs a person near the camera (that's today's mixer, measured in Chromium; `motion-bench.mjs` in Node reads 1.1 to 3.7 now). Springs, foot placement and look ahead drop out with distance. Garbage: no objects are made per tick, but fractions passed between functions get boxed: 16 to 300 bytes a tick per person on its own, about 840 in `motion.test.mjs`. Bring it down while reworking the sampling (pass them through typed arrays or fields), then tighten that test's limit of 1500. `motion.bin` under 300 KB; raise that limit only with a reason.

Checks to add: joint speed doesn't jump between stored frames; springs and the motion model give the same path at 30 and 60 ticks; planted feet stay put through starts, stops and pivots; time from input to first visible movement; `fluid.mjs` shows no three-part stop outside poses meant to hold.

## Steps after that
2. **Model flaws:** beards are painted on (make hair cards), hairlines have a hard bright edge, lashes don't follow a full blink, legs show through the skirt on a stride, specks of skin through the black shirt with the arms up, faces a little bright. Draws from 8 to 6 close up, then 3, 1, 1. Pack from about 19 MB compressed to 12 or less: quantize, drop duplicate index lists, 512/1K/2K skins by tier. Then commit the pack.
3. **Into the game:** `game/human.js` keeps its `Human` API (`group`, `bones`, `heads`, `parts`, `bodyMat`, `clips`, `height`, `update`, `dispose`); old saves and ids convert. An adapter keeps `act.X.setEffectiveWeight(...)` working in `peds`, `police`, `brawl`, `heist`, `routines`, `online`, `interiors`, `occupants`, `streetlife`, `customs`, `vehicles` and `horror_*` while they move over. Carry across `body.js`, `footing.js`, `rig.js`, `gore.js`, tints and helmets in `peds.js`, `riders.js`, `crowdview.js`, `speechpose.js`, `pauseview.js`, `director/extract.js`. `creator.js` gets all 51 sliders; Hollis is locked in Story Mode except hair and clothes. `horror_skinned.js` keeps the old geometry it relies on. Remove the old pack, add `CREDITS.md`.
4. **The rest of the clips, to about 60:** climb, swim, phone, smoke, armed stances, reload, kicks, hits, cower, surrender, vehicle entry. Then remove the Mixamo ones. **Stop for notes: reel 3 and in-game screenshots.**
5. **Fine-tuning** from the user's own `tools/frame-sample.js` runs on a Chromebook and a Mac (goal 60 FPS, 30 minimum; claim nothing before that), docs, `lowtide/releases.json`.

## Learned the hard way
- Clips are written as what the body does (hips, feet, hands), never as bone angles. `solve.mjs` turns that into bones. +Z is forward, left is +X, a finger curls around its own +X.
- Over-reaching legs: raise the heel earlier or land closer. Dropping the hips makes everyone squat.
- `ahead` in `gait.mjs` reaches the foot further forward so the landing knee is nearly straight. Changing a walk changes what `start` and `stop` must match: bake after every edit.
- When a check fails, `bake.mjs` leaves the old `motion.bin` in place. Look at its exit code before filming, or you film the old motion.
- Hip curves in the running data are relative to a tilted pelvis. The fit in `gait.mjs` handles it; don't feed raw values in.
- People render black without an environment map, and the shadows need `normalBias`.
- `graph.js` reaches the game through the `lowtide/lge` link. Nothing to copy.
- `tools/human/lod.mjs` rewrites the pack in place: rebuild before running it again (`setup.sh` does).
- Stills hide timing. Look at runs of neighbouring frames, and at the numbers. You can't watch it play, so say so, and let the user's eye decide.
