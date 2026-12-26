# Loading-screen art

Shot in the real game on High, then drawn over in ink: outlines, banded paint, dots in the shadows, a painted dusk sky. Each slide is three layers from one camera:

- `<slide>-bg.jpg`: the far city and the sky, with everything nearer than `cut` metres taken away
- `<slide>-mid.webp`: the street nearer than that, without the people (their shadows stay)
- `<slide>-fg.webp`: the people alone

The game drifts them at different speeds, with tilted letterbox bars behind the people (`nextSlide` in `lowtide/js/intro.js`). The phone's Swell app uses the same pictures.

    node tools/loading/render.js [slide ...]   # PNGs into tools/loading/out/ (Playwright), about 90 s each. --draft: small and quick
    python3 tools/loading/pack.py [slide ...]  # -> lowtide/media/loading/

`slides.json` has the places, cameras and cast. `looks` is what each character always wears; `arms` is [left, right], each `hang`, `hip`, `phone`, `brim` or `open`; `lean` the leg they stand on (1 left, -1 right); `fill` the light on them. `curb` is [district, n-th longest street, side], `home` your own front walk, or give `at` and `yaw`. Poses and ink are in `stage.js`. Keep arms apart: folded arms never look right. Captions are in `LD` in `intro.js`.

## Ludo's store pictures

The same places with no ink: the game as it looks on High. Views are under `store` in `slides.json`.

    node tools/loading/render.js --store
    python3 tools/loading/store.py             # -> ../../games/vela-keys/ (art, tile, four cards)
