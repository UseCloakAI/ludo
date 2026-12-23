# cine: the film renderer

A small offline path tracer for Director Mode. The game runs the scene, `lowtide/director/extract.js` writes down what is in it at every step, and `cine` traces those steps: bounced light, soft shadows, real reflections in wet asphalt and paint, true shutter blur, real lens blur. It is an internal tool. It is never packaged with the game and nothing in the game loads it.

```sh
# a whole film: both shapes, with sound, resumable
node titles/vela-keys/tools/director-render.mjs example-film --film
# stills, to check framing and light before a long render
node titles/vela-keys/tools/director-render.mjs example-film --film --frames 40,95 --scale 0.5
```

`fetch.sh` downloads Intel's Embree and Open Image Denoise (Apache 2.0, pinned by hash) into `~/.cache/vela-director` the first time, builds `cine` next to them and prints its path. It needs `g++` and `curl`, and no GPU.

## What it is given

The extractor writes `<out>/scene/`:

| Path | What |
| --- | --- |
| `geo/<id>.bin`, `tex/<id>.png`, `materials.txt` | Shapes, pictures and materials, each written once. Materials are named by what the game already says they are (paint, car glass, road, facade, neon, leaf, skin) |
| `sky/<id>.bin` | The game's own sky shader as a cube of linear light |
| `frame/<step>.bin` | One step: cameras, sun, lamps, where everything is, posed people, smoke and sparks |
| `over/<shape>/<step>.png` | Titles, laid over the finished picture |

A frame needs only its own step and the one before (for blur), so frames can be traced in any order, and a stopped render carries on where it was.

## Running it by hand

```sh
cine <scene> <out> --view 0 --size 1920x810 --spp 4 --frames 40-80,95 --over wide
```

| Flag | What |
| --- | --- |
| `--view n` | Which camera: the order of `formats` in `Director.create` |
| `--size WxH`, `--spp n` | Picture size; rays per pixel (4 is final after denoising, 2 is enough to judge a frame) |
| `--over <shape>` | Lay the titles over (only at the film's own size) |
| `--keep`, `--relight` | Keep the light before grading in `<out>/hdr`, then grade again without tracing |
| `--set name=value` | Try a look: `exposure`, `sun`, `ambient`, `lamps`, `heads`, `bars_`, `signs`, `glow`, `windows`, `haze`, `sparks`, `wet`, `bloom`, `streak`, `sat`, `contrast`, `warm`, `vig`, `grain`, `fade`. The same names work in `film.grade()` |

A 1920x810 or 1080x1920 frame at 4 rays per pixel takes 7 to 10 seconds on four cores. Render with nothing else running.

## A film cut from several scenes

A longer film is easier to direct as a few projects, each exported on its own (`--export`), then cut together by `edit.mjs`. The edit is a small JSON file kept outside the repository (its shape is at the top of the script).

```sh
node titles/vela-keys/tools/cine/edit.mjs trace film.json   # only the frames the film uses; every 8th first; run again to carry on
node titles/vela-keys/tools/cine/edit.mjs cut film.json     # a master and a copy small enough to send, per shape
node titles/vela-keys/tools/cine/edit.mjs check film.json   # missing frames, flicker, pace next to the intro, loudness, a sheet of every cut
```

Look at the first pass before letting it finish: it shows every shot for an eighth of the time. 2 rays per pixel is enough for a moving film.

## What it changes, and what it doesn't

Shapes, map, cars, people, physics and damage are the game's, exactly. The renderer decides how light meets them: roughness, reflection, bounce, blur, grade. One liberty with geometry: the game lays its road 4 cm below the tyres, which a real reflection gives away, so the film export lifts the road layers to meet them. Tyre marks are written to the scene but not drawn yet.
