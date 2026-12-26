# Locomotion study

## Observations from footage

Times are relative to each clip. These are visual cues, not claims about Rockstar's implementation. The edited shots don't establish input latency, distances, turn radii or acceleration. Only the Vela rig is used for measurements of player motion.

- [GTA V, A Picket Fence and a Dog Named Skip](https://store.steampowered.com/app/271590/) at 10–11 s and 22–23 s, sampled every four and three frames respectively at 29.97 fps. On the promenade the forward walker shifts over the advancing leg, with a relatively quiet eye line. A different background walker crosses the shot without matching the first one's cadence. The skating shot is unsuitable for estimating a running gait.
- [Red Dead Redemption 2, launch trailer](https://store.steampowered.com/app/1174180/) at 27.9–28.9 s, six-frame intervals at 60 fps. The armed runners' hips change direction under braced upper bodies. One bends around a post while the weapon stays up. Keep the leg solution independent of hand constraints.
- [GTA VI, official media](https://www.rockstargames.com/VI/media), Jason and Lucia video clips at 30 fps. The short upper-body actions show gaze held on target during shoulder movement. They don't show sustained foot contact. I could not validate the full gait progression or recover controller timing from official footage.
- Daniel Holden's [walking and running examples](https://theorangeduck.com/page/code-vs-data-driven-displacement), 60 fps. Viewed frames 378–393 of the walk consecutively and at six-frame intervals around 6.1–7.6 s. During the turn the face starts looking across while the trailing foot stays behind. The torso comes around over roughly half a second with a new step. In the run around 1–2.5 s, the outside elbow opens as the trunk banks. These are capture examples, not measurements of player input.

## Implementation evidence

| Source examined | Finding and consequence for Vela |
| --- | --- |
| [Unity GTA controller](https://github.com/ADEMOLA200/GTA-5-Locomotion-System-Unity-Engine/blob/develop/Assets/BlinkStudios.GTALocomotion/Runtime/Logic/Character/Components/ThirdPersonGtaController.cs) | Queues foot-specific stops and has separate left/right reversal transitions. Select support from the live feet, allow an immediate interruption. |
| [Unity advanced controller](https://github.com/Ademola-Game-dev/Advanced-Locomotion-System-Unity/tree/main/Assets/CustomController/Scripts) | CharacterMotor separates ground distance, air control and damped input. IK handles gaze. RagDoll switches rigid bodies. Vela already has active recovery, so keep its handoff. |
| [Unity MotionMatching](https://github.com/JLPM22/MotionMatching/tree/main/com.jlpm.motionmatching/Runtime) | SpringCharacterController predicts position and orientation. MotionMatchingController limits searches and releases overextended toe locks. Inertialization stores rotational and hip velocity offsets. |
| [ALS Refactored](https://github.com/Sixze/ALS-Refactored/blob/main/Source/ALS/Private/AlsAnimationInstance.cpp) | RefreshFootLock distinguishes world and base space and handles discontinuities. Vela's walkable height service exposes static samples, with no platform transform. |
| [Epic Game Animation Sample](https://dev.epicgames.com/documentation/en-us/unreal-engine/game-animation-sample-project-in-unreal-engine) and [Pose Search](https://dev.epicgames.com/documentation/en-us/unreal-engine/motion-matching-in-unreal-engine) | Trajectory queries, normalized features, continuing pose and orientation warping need diverse motion coverage. |
| [Ubisoft's GDC session](https://www.gdcvault.com/play/1023280/Motion-Matching-and-The-Road) and [Learned Motion Matching](https://theorangeduck.com/page/learned-motion-matching) | Searching a motion library and learning its search and playback both depend on coverage. The latter trades the database for trained networks. Neither supplies missing pivot examples. |
| [Root motion](https://docs.unity3d.com/Manual/RootMotion.html), [springs](https://theorangeduck.com/page/spring-roll-call), [velocity propagation](https://theorangeduck.com/page/propagating-velocities-through-animation-systems), [two-joint IK](https://theorangeduck.com/page/simple-two-joint) | Keep displacement in the collision controller. Preserve velocity differences on switches, solve legs in world space and convert rotations into local bone space. |
| [DeepMimic](https://www.cs.ubc.ca/~van/papers/2018-TOG-deepMimic/index.html), [LaFAN1](https://github.com/ubisoft/ubisoft-laforge-animation-dataset) | Physical imitation needs training and simulation. LaFAN1 is noncommercial and prohibits derivatives. No external motion, assets or source code were imported. |

## Engineering choice

The 211 KiB pack contains 23 clips with six forward gaits, one turn, one start and one stop. Each gait has two synchronized contacts, stride and support duration. It lacks continuous turning, reversal and lateral capture sequences. Scoring nearby poses from those few cycles would keep choosing the same example. Use the existing original [joint curves and bake checks](REFERENCE.md), interpolate by phase and correct the live pose for travel, contact and proportions. Target a visible weight shift within the first 100 ms, overlapping head and hip turns, double support at walking pace, flight at running pace, and stationary contact points during stance. These are design goals.

## Controller and tuning

The city loop supplies a bounded variable interval. The controller samples input once and partitions it into equal steps of at most 1/60 s, capped at 100 ms in total. It advances to the render instant, so the graph samples its interpolated clip pose once, without quantizing rendering to the physics rate. Ground collision, jump buffering and fall damage remain authoritative. The IK pass runs before weapon and interaction posing.

| Where | Controls |
| --- | --- |
| `game/locomotion.js` | Walk, run and sprint caps of 2, 5 and 7.4 m/s. A 0.02 stick dead zone. Forecast samples at 120, 280 and 500 ms. The first drives the camera and upper-body anticipation. |
| `game/player.js` | A 160–320 ms cubic stop, spring response to acceleration, a travel steering limit that falls from 8 to 1.62 rad/s with speed, separate yaw acceleration and an interruptible skid. |
| `lge/pulse/graph.js` | Supply a reusable `travel` object with `distance` in metres after collisions and `scale` as the ratio of desired to baked stride. Phase zero is left contact. The opposite foot is half a cycle later. A 2.05–2.35 m/s hysteresis band keeps walk/run changes stable. Transition decay rates are 16–21 per second for torso and 27–34 for legs. |
| `game/motion.js` | Distribute effort, breathing, support, impulse and gaze over the existing spine, neck, clavicle and arm chains. Arm corrections recede for interactions. |
| `game/footing.js` | Fit shoe dimensions in bind space. The step height range is ±28 cm. Release if the correction exceeds 28 cm, relative yaw exceeds 1.18 rad or the leg cannot reach without excessive hip drop. Single-foot IK uses the existing analytical solver in `game/rig.js`. |
| `game/people/moves.js` | The player bypasses the crowd's low-motion threshold so short taps advance the graph. Crowd pose scheduling and decision logic are unchanged. |

These are tuning choices. Keep ground queries under each foot independent. Adjust the stride scale before adjusting the clearance or release limits. A longer stride can move the desired contact outside the leg's reach and force an early release. Moving platforms would need a support ID and a local transform from the world. The current solver uses static world coordinates.

## Running cuts and rounded turns

A rapid change of direction beyond 2.42 radians (about 139°) can start a cut after a tenth of a second above 2.6 m/s. Walking, tapping, wading and aimed movement keep their own steering. The player can cancel a reversal by releasing input or steering back. Contact with a wall, a jump or a climb can interrupt it too.

The previous sprint reversal shed 7.4 m/s in 255 ms. The cubic velocity curve demanded peak braking of 43.5 m/s². The revised controller limits peak braking on a held reversal to 10.5 m/s². At entry speed v, the cubic needs at least 1.5 v / 10.5 seconds to stop. Integrating that curve gives the remaining distance to the plant, so the feet and camera can anticipate it.

| Straight reversal | Time to rest | Start of return drive | Forward travel |
| --- | ---: | ---: | ---: |
| Run, 5 m/s | 714 ms | 779 ms | 1.79 m |
| Sprint, 7.4 m/s | 1,057 ms | 1,122 ms | 3.91 m |

The gait continues to follow distance during the braking strides. During the last half second, the leading leg takes the outside of the turn. The heel slides up to 14.5 cm, catches and rolls off as the other leg takes the load. The pelvis lowers, the arms counterbalance and the player turns over the support foot. A slower velocity spring rebuilds speed after the weight transfer. See `Skid.begin`, `Skid.progress` and `Skid.facing` in `game/locomotion.js`.

On a curve, turn rate falls with speed. The change in velocity has a shared braking and lateral acceleration budget. The signed change of travel direction sets the lean. The inside foot travels a shorter arc than the outside foot. The scripted checks cover these responses at 20, 30, 60, 90, 120 and 144 Hz. These are design values for Vela on level ground. The player still uses an animated skeleton over a collision capsule, with no dynamic friction simulation.

## Initial overhaul measurements

The following sections describe the first comparison, before the running cuts and rounded turns pass above.

Baseline was Vela 0.21.0 at `6b5f305`. The comparison uses Hollis Vane, the game's skin and original clips, a fixed level grid and identical input at 60 Hz for eight seconds. The video shows 30 frames per second followed by slow replays. The [browser capture tool](../locomotion-browser.mjs) measures all 480 simulation frames, including the ones between displayed frames. It records the lowest vertex across both skinned shoes in world space. The table counts depth below the grid only while the controller is grounded, including running flight phases. Each build had 447 such frames.

| Maximum depth below floor | Before | After |
| --- | ---: | ---: |
| First steps, frames 0–25 | 72.29 mm | 2.38 mm |
| Walk, frames 26–81 | 18.85 mm | 2.59 mm |
| Sprint reversal, frames 202–230 | 113.95 mm | 4.88 mm |
| Stop, frames 259–320 | 40.14 mm | 1.69 mm |
| Entire sequence | 113.95 mm | 5.14 mm |
| **Frames deeper than 10 mm** | **306** | **0** |

The review covered consecutive frames, both sides, front, rear, three-quarter, elevated and shoe-level views. In the original reversal, a shoe cut through the floor as the body changed direction. Staging the turn over a loaded leg and limiting hip drop kept the support visible. A second pass shortened the reach of sideways steps and added clearance for the passing foot. A separate stair test exposed the pelvis following a 12 cm rise in a single tick. The controller now accepts the rise immediately while the visible hips settle over several frames. Tests also check a continuous walk across double support, flight during sprint and one audio event per phase crossing.

The floor result is specific to this rig and sequence. The solver still permits small intersections, releases an unreachable plant, and can miss detail between terrain samples. Rapid lateral motion and reversals still draw from forward cycles. Dedicated side, retreat and pivot captures would give more variation in how the body catches its weight.

## Verification and cost

The [reproduction instructions](../../README.md#locomotion) cover the scene check, automated movement tests, captures and optional overlay. The street check boots the real game in Director Mode. Repeatable routes then use the loaded rig with controlled terrain, collision and input. This separates changes in animation from changes in traffic and spawn position.

- Chromium completed 10,362 scripted updates, including a minute at rest, short taps, interrupted starts and stops, sprint cuts, circles, a figure eight, camera orbits, aimed turns, analog movement, grades, stairs, a wall, jumps, drops and a 350 ms frame spike. Across 12,528 samples with a planted foot and lock weight above 0.95, all ankles were within 5 mm of their IK targets. That measures solver accuracy. Shoe penetration is evaluated separately above.
- At 20, 30, 60, 90, 120 and 144 Hz, the largest pairwise endpoint difference after two seconds of sprint, a one-second corner and half a second of stopping was 2.46 cm. Final gait phase varied by up to 0.072 cycles. Input sampling and pose timing still vary with the frame interval.
- The combined engine and Vela test run passed 283 tests with zero skips, including the Director film export. Both private builds passed syntax checks and verification of all 366 manifest entries per build. Neither package included the debug overlay.

| Measured work on the Linux cloud host | Median | 95th percentile |
| --- | ---: | ---: |
| Node player update, skeleton fixture, baseline | 8.47 µs | 10.12 µs |
| Node player update, skeleton fixture, revised | 12.89 µs | 16.16 µs |
| Chromium player update, loaded rig, revised | 17.00 µs | 21.33 µs |

These are per-update costs from warmed batch averages. Node used 80 batches of 900 updates through walking, running, sprinting and stopping. Chromium used 40 batches of 300 updates on a flat surface with changing camera direction. These isolates exclude scene drawing, city simulation and gameplay callbacks. Compare the two Node rows to estimate the additional CPU work in that fixture.

In a separate city run, headless Chromium used SwiftShader software rendering at 720 × 540 on Low, with two cars and two pedestrians requested and the overlay enabled. Across 16 draws after six warm-up frames the median game tick took 3.0 ms. The median including drawing and forced synchronous pixel readback was 492.3 ms. The cloud run cannot establish interactive frame rates on a Chromebook, mainstream GPU or M1 Pro. Those hardware targets remain unverified.
