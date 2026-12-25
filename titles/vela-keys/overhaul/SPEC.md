# Vela Keys overhaul: what counts as done

Each line is a check something can fail. **How** names the command or measurement. Status lives in PROGRESS.md.
`shots` = `node lowtide/tools/shots/run.mjs`, `play` = `node lowtide/tools/shots/play.mjs`, `suite` = `node --import ./titles/vela-keys/tools/lge-test/three-loader.mjs --test lge/*.test.mjs titles/vela-keys/tools/*.test.mjs` from the Ludo root.

## Protect
| ID | Check | How |
|---|---|---|
| P1 | Road network, building roster, door IDs and spawn are byte-identical to 0.21.0 | `tools/layout.test.mjs` hash |
| P2 | Every `lowtide_` save key from 0.21.0 still loads | same test, key list |
| P3 | Online messages keep their 0.21.0 fields | same test, message shape |
| P4 | No change under `story/` | `git diff --stat origin/main -- titles/vela-keys/story` is empty |
| P5 | The game boots, walks, drives and shoots with 0 console errors | `play --part foot`, `drive`, `fight` |

## Foundation
| ID | Check | How |
|---|---|---|
| F1 | The simulation has one entry point, `step(inputs)`, and imports no renderer or browser API | `lge/sim.test.mjs` runs it in Node with `window`, `document` and `three` absent |
| F2 | Same seed and inputs give the same state hash after 3,600 ticks, run twice | replay test |
| F3 | The state hash is the same whether frames arrive at 30, 60 or 144 Hz | replay test |
| F4 | A full step of the simulated crowd and traffic costs under 2 ms in Node | bench in the test |
| F5 | WebGPU and WebGL are both measured on the real city, and the choice cites numbers | `lowtide/tools/bench/`, DECISIONS.md |
| F6 | High's texture download is under 25 MB, and Low never requests one of its files | network log in `shots --net` |

## Look
| ID | Check | How |
|---|---|---|
| L1 | Road at 2 m shows aggregate: the lower third of `avenue-day` has at least 2x the fine detail (Laplacian variance) of the audit shot | `shots/measure.py` |
| L2 | A building shades the street 100 m away | `shots` `shadow-far`: toggling shadows changes at least 2% of far pixels |
| L3 | Glass, paint and wet road reflect the sky: their colour changes when only the sky changes | `shots` A/B |
| L4 | No 256 px canvas ground or 16 px/m window tile is drawn on High | material audit in the page |
| L5 | Each screen effect has a cost and an A/B picture in EFFECTS.md | file |
| L6 | Day, dusk, night and rain each hold detail: under 2% of pixels crushed to black in day and dusk, under 1% clipped | `shots/measure.py` |

## Play
| ID | Check | How |
|---|---|---|
| G1 | Driving, on-foot, shooting, traffic, pedestrian and police suites pass | suite |
| G2 | Body roll, dive and squat all move the drawn car, with the right sign | suite |
| G3 | A pursuit can be lost by breaking sight, at every star level | suite |
| G4 | The camera never sits inside a wall or roof at the spawn door | `play --part foot` |

## Low
| ID | Check | How |
|---|---|---|
| W1 | Low draws at most the 0.21.0 number of calls and triangles, +5% | `shots --quality low --cost` |
| W2 | Low, High and Auto can be switched in Settings without a reload error | `play` |
| W3 | 30 fps on a real Chromebook | **a person with a Chromebook.** Cannot be tested here |

## Finish
| ID | Check | How |
|---|---|---|
| D1 | High holds 60 fps, p95 under 16.6 ms, on the owner's Mac | **the owner**, `?timing` + `tools/frame-sample.js`. Cannot be tested here |
| D2 | Two clients see each other move and drive | two pages through a relay |
| D3 | The private package builds and passes its syntax and hash checks | `python3 tools/build_vela.py` |
