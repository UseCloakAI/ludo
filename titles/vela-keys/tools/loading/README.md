# Loading-screen art

Shot in the real game on High, with the character creator's cast. Each slide is two layers from one camera:

- `<slide>-bg.jpg`: the city with the people invisible (their shadows stay)
- `<slide>-fg.webp`: the people alone

The game pans them at different speeds, with tilted letterbox bars between the two (`nextSlide` in `lowtide/js/intro.js`). The phone's Swell app uses the same pictures.

    node tools/loading/render.js [slide ...]   # PNGs into tools/loading/out/ (Playwright). --draft: small and quick
    python3 tools/loading/pack.py              # -> lowtide/media/loading/

Places, cast, poses and cameras are in `slides.json`: `curb` is [district, n-th longest street, side], `home` your own front walk, or give `at` and `yaw`. Captions are in `LD` in `intro.js`. Shoot them again after a big change to how High looks.
