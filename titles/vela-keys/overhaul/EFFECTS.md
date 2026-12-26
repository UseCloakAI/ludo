# Screen effects on High: cost and verdict

Tideline Avenue by day, 960x540, SwiftShader on 4 cores (no GPU here), median of 5. Whole frame about 415 ms. Repeat runs differ by up to 13 ms, so AO and bloom are close to the noise. Use the differences, not the totals. On a real GPU read `?timing`.

| Effect | Cost | Share of frame | Kept | Why |
|---|---|---|---|---|
| Ambient occlusion, half resolution | about 15 ms | 4% | yes | Grounds kerbs, sills, cars and people. Without it everything floats |
| Bloom, 6 levels | about 18 ms | 4% | yes | Neon, lamps and the low sun read as light |
| Sun shadows, 4 cascades | about 48 ms | 11% | yes | The biggest single gain in the picture |
| 4x MSAA | about 90 ms | 21% | yes | Rails, wires, fronds. First thing to try at 2x if the Mac struggles |
| Anisotropy 8 on colour and normals | not known | | yes | Cutting it to 4 and 2 lost about 5% of road detail. One run said it saved 70 ms, a second said nothing, so the saving is unproven |
| Motion blur | as before | | player's choice | Unchanged |
| Depth of field, lens dirt, chromatic fringe | not built | | no | They cost clarity while driving |

## Street people on High
Skin, hair, eyes and cloth lit as what they are, in the same single material and draw. Software renderer, 800x480, before to after: 407 to 403, 319 to 318, 369 to 368, 485 to 491 ms (noise). Memory: about 24 MB for the face pictures. Kept.
Windows mirror more of the sky by day: no extra work, same shader.
