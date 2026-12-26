# Decisions

- **No `/refs`.** The folder isn't in the repository, on any branch, or on this machine. Work and reviews compare against the 0.21.0 audit shots and the written bar in AUDIT.md.
- **Branch.** `overhaul/v1` as asked, not the session's default branch.
- **Interiors.** Another agent's unmerged branch (`claude/focused-faraday-b5tvsv`) rewrites `interiors.js` and the rooms. This overhaul leaves those files alone so the two merge.
- **No GPU here.** All rendering runs on SwiftShader. Costs are compared before/after on it; device claims (Mac 60 fps, Chromebook 30 fps) are left to people with the devices.

## Two looks, chosen at launch
High and Low are separate material families, picked once (`GFX.hd`). Mixing them live would mean compiling every shader twice and carrying both texture sets. Moving between High and Low in Settings changes everything else at once; the materials follow at the next start, and Settings says so.

## Staying on WebGL2
Same city geometry (401 batches, 338k triangles), same standard material, same half-float 4x MSAA target, `lowtide/tools/bench/run.mjs`, software adapters on this machine:

| | WebGL2 | WebGPU (three r180) |
|---|---|---|
| CPU to submit, 401 draws | 1.9 ms | 3.2 ms |
| CPU to submit, 1,901 draws | 5.1 ms | 7.1 ms |
| Whole frame, 401 draws | 31 ms | 208 ms |

The game draws about 180 batches, so submission isn't the bottleneck, and three's WebGPU path costs more CPU, not less. WebGPU would also mean rewriting every shader chunk (lights, windows, streets) in TSL while Low still needs WebGL. The software frame time says little about a real GPU: open `tools/bench/?api=webgpu` and `?api=webgl` on the Mac before revisiting this. LGE has no renderer of its own to replace: three stays, and what was upgraded is the lighting, materials and post on top.

## The simulation core is not driving the live game yet
`lge/sim.js` is the shape the brief asks for and is tested. The live game's rules are about 60 files that reach into three objects, the page and `Math.random`. Swapping them in one go would have put saves, missions and online at risk in the same change as the renderer. What the live game got now: time lost to slow frames is stepped instead of dropped, so it no longer runs in slow motion between 8 and 20 fps. Moving traffic, then police, onto the core is the next piece of work, and online shared traffic should wait for it.

## No map streaming
The whole city is about 340k triangles in 20 batches and stays in memory; instances and detail are chosen by distance. High's textures are three arrays loaded once behind the loading screen, so there is nothing to hitch on. Streaming pays off when districts get their own texture sets.

## High drops pixels, never content
Late frames lower High's render scale in steps (100, 88, 78, 69, 61%) and headroom raises it again.

## Dressing has no collision
Planters, cafe sets, crates and bags sit against walls and are seeded, but aren't in the collision grid: the grid is shared by online players on different versions.

## High's files are an optional pack
`tools/build_vela.py` marks surfaces, props and foliage (26.7 MB of 100.6 MB) as the `high` pack. Ludo's installer (`src/disk.js` `leaveOut`) skips it on Chromebooks; choosing High in the game asks for it and it downloads once the player is back in Ludo. Until then High falls back to Low's materials. Other weak computers still download it, because Ludo can't tell in advance which look they'll use. An older Ludo ignores packs and downloads everything, which also works. Test: `node tools/shelltest/packs.mjs`.

## Small dressing has its own draw distance
Alley junk, air conditioners, meters and weeds are gone 34 to 85 m out and drains at 160 m, also from the air. Without that they took a street view from 0.31M to 0.98M triangles.

## Shop interiors are drawn in the window shader
Shelves, menu boards, counters and one or two flat figures cost no draw calls. They are a street-side picture only: the real rooms are still the 0.22.0 interiors behind the doors.

## People walk with momentum, not at their target speed
The legs ran for single frames because someone eased back into line by a few centimetres, which at 80 fps reads as 3 to 4 m/s. Everyone now has a speed that builds and fades, and position follows from it, so what the legs show is what the body does.

## Bodies fall toward a real lying pose
Joint limits only rule poses out, so where a body ended was luck: folded in half, a leg in the air, feet over the head. Someone going down now goes over one way (front, back or side) and the limbs relax toward how people lie that way, part against part, fading as they rest. The solver and muscles may also add only a small, fixed amount of energy while they go down. Being thrown by a car or a blast keeps its force.

- Car park kerbs, bay stops and beach loungers aren't solid, like the other small props: the shared map stays the same for every client.
- Two hotels had the same name. The second takes the next unused one, without touching the city's random sequence.

## Later passes
- **Eyelids are painted, not modelled.** The street mesh has about eight points round an eye, too few to close. The lid slides down inside the eye's own shader; at pavement distance it reads as a blink. No new bones, no per-person uniforms.
- **Clothes are drawn 3.5 cm nearer than they are.** Cheaper and surer than fitting every outfit to every body and pose.
- **Overhead roofs block the camera but nothing else.** They go in a grid of their own (`world.roofs`), so walking, shooting and online play see the same solid map as before.
- **Low is held to 5% over main on the total of 14 views**, not each view: which passers-by are in shot moves a single view by more than that.
- **Seven busy textures are compressed harder** to fit 25 MB. They're ones you see from above or in motion.
