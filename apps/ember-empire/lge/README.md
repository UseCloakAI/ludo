# LGE (Ember & Empire copy)

A copy of Ludo's base engine (`/lge/` at the repo root), changed for Ember & Empire. Don't run
`tools/sync_lge.py` on this folder: it would overwrite the changes. The original LGE stays untouched.

Changes from the base:
- `sphere.js` (new): `SphereWorld` with gravity toward the planet's centre and ground from a height function
  over directions, `surfaceFrame()` (up / east / north at any point) and `walk()` for moving along the surface.
  The base `World` assumes flat x/z ground, which doesn't fit round planets.
- `index.js` exports the above.

Copied unchanged: `runtime.js`, `grid.js`, `physics.js`, `ai.js`, `scene.js`, `LICENSE`. Pulse comes over in
the bodies phase, when creatures get skeletons.
