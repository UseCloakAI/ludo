# LGE: Pulse Instinct — trained ragdoll brains

Neural balance controllers for the game's ragdoll (`lowtide/game/rig.js` `Ragdoll`). A knocked person
fights to stay up: steps, braces, keeps the head over the feet. If they catch themselves and settle,
they carry on standing; if they can't, the brain lets go mid-fall and the ragdoll (LGE: Pulse Reflex)
takes over. The game ships one size, Light (a `heavy` size still trains here but was dropped from the game, Dec 2026):

| Model | Net | MACs / decision | For |
|---|---|---|---|
| `light` | 148-64-64-16 ELU, tanh out | 14.6 k | every machine (it's cheap enough for Chromebooks) |

Decides at 30 Hz (every 3rd physics substep at 90 Hz). Its output is smoothed (`smooth` in the model, 0.5:
each decision moves the muscle targets halfway to the net's new output) and training penalizes jumpy output, so
bodies don't flicker on screen. Runtime is plain synchronous JS in
`lowtide/lge/pulse/instinct.js` (no ONNX Runtime download, no async). Models ship as
`lowtide/lge/pulse/instinct-light.json`. The player picks it in Settings > Ragdolls
(`ragdoll`: `on` = Pulse Reflex default, `light`, `off` = Classic; old `auto` / `heavy` saves move to `light`);
a missing model falls back to Reflex.

## Files
- `sim.py` — numba mirror of `rig.js` (same points, masses, sticks, joint limits, ground friction,
  substep 1/90, 8 iterations) plus the muscle layer. **If rig.js physics changes, change this too.**
- `env.py` — batched training env: random bodies (height, build), hits through the same impulse
  model, injuries (per limb group, pain, blood loss), curriculum on hit strength.
- `train.py` — PPO on CPU (torch). `python3 train.py light --minutes 70 --out runs/light`
  (`--resume runs/light/ckpt.pt` to continue). Logs to `log.jsonl`.
- `export.py` — `python3 export.py runs/light/ckpt.pt ../../lowtide/lge/pulse/instinct-light.json --onnx light.onnx`
  (JSON for the game, ONNX with the normalizer folded in for other engines).
- `eval.py` — share of 10 s episodes that end on their feet, brain vs no brain: `python3 eval.py runs/light/ckpt.pt --hits 1.0`
- `ref_run.py` + `check.mjs` — run the same model in Python and on the real `rig.js` in Node and
  compare; also times the network and a full ragdoll second with and without the brain:
  `python3 ref_run.py runs/light/ckpt.pt /tmp/ref.json && node --import ./three-loader.mjs check.mjs ../../lowtide/lge/pulse/instinct-light.json /tmp/ref.json`

## Interface (what the brain sees and does)
- Observation (148): 19 point positions and velocities in the hips' heading frame, pelvis and ribcage
  up vectors, 4 foot contacts, 6 group strengths, pain, blood loss, previous action.
- Action (16): waist, neck, shoulders, hips (2 axes each), elbows, knees (1 each) as targets relative
  to the standing pose; soft PBD constraints capped by muscle strength.
- Injury: `Instinct.setInjury({ torso, neck, armL, armR, legL, legR, pain, blood })`, `hurt(zone)`.

Needs: `pip install torch numba onnx numpy` (CPU torch from PyPI is fine).
