# Boot intro

Ludo's start-up is a pre-rendered video (`brand/boot.mp4` H.264 1080p30 + AAC, `brand/boot.webm` VP9 + Opus,
~0.4 MB / ~0.2 MB), played by `src/boot.js`. Same picture and sound on every device, nothing drawn live.

- `render.html`: the animation, a pure function of time (`frame(t)`), canvas 2D at 1920x1080. Timing is locked to
  `src/bootsound.js` (charge to 0.85 s, silent drop, ignite at 0.98 s, motif notes at +0.04 / +0.19 / +0.36 s).
- `audio.html` / `audio.js`: renders `src/bootsound.js` offline through the UI engine (same reverb and limiter as live).
- `video.js`: steps `render.html` frame by frame with motion blur and dithering, to a lossless master.
- `build.sh`: all of the above plus the final encodes. Run from anywhere: `sh tools/intro/build.sh`.

Change the sound in `bootsound.js` or the look in `render.html`, then re-run `build.sh` and commit both videos.
