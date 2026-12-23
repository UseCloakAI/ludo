# Motion: how it's made and what it's based on

Every animation here is original. Reference was studied for timing and ranges; nothing is traced, no capture data ships, and nothing comes from another game.

## Files
| File | What |
|---|---|
| `clips.mjs` | The animations: what the body does, in metres, degrees and seconds. Also the carriage styles (old, heavy, sad ...) |
| `gait.mjs` | Every walk and run, built from joint curves and then fitted to the ground so a planted foot can't slide |
| `solve.mjs`, `keys.mjs` | Pose to bones (legs and arms are solved from where feet and hands go), keyframe curves with lag |
| `bake.mjs` | Checks each clip, then writes `lowtide/assets/people/motion.bin`. Run it after any change |
| `reel.js`, `cast.json` | Films shots on six test people: `node tools/anim/reel.js <people pack> <out.mp4> [shots] [--still=8]` |
| `rig.mjs`, `rig.json` | The average adult the clips are written on. Rerun if the skeleton in `people/shape.js` changes |

The player is `lge/pulse/graph.js`. Tests: `tools/motion.test.mjs`. Cost: `node tools/motion-bench.mjs`.

## What each clip rests on
| Clips | Basis | How sure |
|---|---|---|
| jog, run | Hip and knee averages we worked out from 12 runners at 2.5, 3.5 and 4.5 m/s in the [Fukuchi running data set](https://pmc.ncbi.nlm.nih.gov/articles/PMC5426356). Published without a licence, so it was only studied: `gait.mjs` holds ten rounded averages per curve, no recordings | Measured |
| walk, brisk, stroll | The ranges found in gait studies: hip about 30° forward to 10° back, knee about 15° when loaded and 60° in swing, foot down 60 to 65% of the cycle, [pelvis and trunk moving a few degrees](https://pmc.ncbi.nlm.nih.gov/articles/PMC2843703) | Ranges sourced, curves ours |
| sprint | [Very short ground contact and quick, long steps](https://pmc.ncbi.nlm.nih.gov/articles/PMC7595692) at top speed. The joint curves carry on the trend of the measured runs | Estimate |
| sit, stand | The usual phases: [lean, weight over the feet, rise, settle](https://pubmed.ncbi.nlm.nih.gov/2217543/). Ours take 1.7 s | Phases sourced, timing ours |
| punch | [Legs, then pelvis, then trunk, then arm](https://core.ac.uk/download/189160975.pdf). Straight punches there took about 0.36 s, ours lands at 0.29 | Order sourced, poses ours |
| idles, start, stop, turn, talk, crouch | Two 1950s classroom films watched frame by frame for timing and weight (`HealthYo1953`, `abcs_of_walking_wisely`, on the Internet Archive), and ordinary observation | Ours |

The films gave timings such as a gesture up in about a quarter of a second, held for two thirds, and down in a third; and a small step back that starts from the arms and hips before the foot moves. Their subjects are mostly children, so no proportions or poses were taken from them.

## Rules the baker enforces
- A planted foot stays planted, and never goes under the floor.
- No arm or leg is asked past its length, and no joint turns faster than a body can.
- Loops close, and one-shots end where the next clip begins.
