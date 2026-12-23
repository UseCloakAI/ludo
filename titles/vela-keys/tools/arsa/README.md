# ARSA in The Vela Keys

The default Pulse + ARSA option runs the upstream Rust controller in host-physics mode. Pulse manages active slots (1, 3 or 6), injury tone and handback. Vela solves terrain, water, cars and constraints at 90 Hz. ARSA samples the rig at 30 Hz and on new hits, and supplies 16 joint torques. The adapter projects those torques onto Vela's points. Twist around a link and independent finger and face motion cannot be represented by this rig.

Player flings and active pedestrian knockdowns, stumbles and wound reactions share this path. Existing eligibility rules still apply. For example, police and interior actors use scripted stagger for ordinary knockdowns. Sleeping bodies, immediate limp deaths, swimming, get-up clips and Classic mode bypass the motors. If loading or execution fails, Pulse continues. Inspect Pulse.stats().arsa for readiness, controller ticks, processed hits and failures.

## Build and verify

Cargo.lock pins upstream ARSA and glam. The shipped Wasm is built with release optimization and LTO. From titles/vela-keys/tools run

```sh
rustup target add wasm32-unknown-unknown
sh arsa/build.sh
node --import ./lge-test/three-loader.mjs --import ./arsa/load.mjs lge.test.mjs
node --import ./lge-test/three-loader.mjs --import ./arsa/load.mjs ragdoll-bench.mjs
```

Omit the second import for a Pulse-only Node baseline. Serve titles/vela-keys over HTTP and open /tools/arsa/ for a player and pedestrian smoke test. Add ?bench for console timings. The tools directory is outside the packaged game.

## Measurements

Headless Chromium on the cloud host, CPU milliseconds per 30 Hz frame including bone posing on flat ground. Each tier used 750 timed frames after warmup. The baseline blocked the Wasm fetch to exercise fallback.

| Active bodies | Pulse median / p95 | Pulse + ARSA median / p95 |
| --- | --- | --- |
| 1 | 0.1 / 1.8 | 0.1 / 2.4 |
| 3 | 0.2 / 2.1 | 0.2 / 1.6 |
| 6 | 0.8 / 5.6 | 0.5 / 3.3 |

Host timing varied between runs. Lower samples do not establish a speedup. The final Node six-body run measured 0.888 / 3.389 ms versus 0.502 / 1.609 ms in the initial baseline. The initial 90 Hz ARSA version took 22,478 controller calls across tiers. Sampling at 30 Hz reduced this to 7,341 while retaining all 150 impacts. The benchmark excludes the renderer, street geometry, audio and traffic. Measure complete-game frame times on target hardware before drawing FPS conclusions.
