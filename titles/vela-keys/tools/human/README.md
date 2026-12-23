# tools/human

Builds the people pack (bodies, faces, hair, clothes, skins) from CC0 sources: MakeHuman's data and system assets, and fabric normal maps from Poly Haven. It's an offline step; the game only loads the result.

```bash
sh tools/human/setup.sh <work folder>
```

The first run downloads about 700 MB of sources and Blender's Python module (for baking the skin's soft shading), then builds into `<work folder>/pack`. The pack isn't in git yet: it's still over its size limit.

| File | What |
|---|---|
| `setup.sh` | Everything below, in order |
| `fetch.sh` | Downloads the sources |
| `build.py`, `skin.py` | Packs meshes, sliders, skin weights and textures into `people.json`, `people.bin`, `tex/` |
| `lod.mjs` | Levels of detail and hidden skin removal. Run it after `build.py`, once |
| `check.mjs` | Is a pack sound? Exits 1 if not |
| `anims.html`, `anims.js` | The old Mixamo extraction the live game still depends on. Goes away with those clips |

The runtime is `lowtide/game/people/shape.js` and `look.js`. The live game still uses the old pack in `lowtide/assets/human`, through `lowtide/game/human.js`. Animation and the state of the whole project: `tools/anim/HANDOFF.md`.
