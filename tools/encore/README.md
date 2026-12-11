# Encore brand tools

Dev only, not shipped. Python 3 with `skia-python`, `numpy`, `scipy`, `fonttools`, `mido` (pip); `fluidsynth` and
`fluid-soundfont-gm` (apt, the FluidR3 GM bank of recorded instruments); ffmpeg (libx264, libvpx-vp9, libopus).
Space Grotesk and Syne (Cloak's wordmark) are fetched from Google Fonts on first use into `.fonts/` (ignored).

- `brand.py`: the shared truth: palette, mark geometry (the find e on Ludo's 100 grid), lockup proportions, fonts.
- `assets.py`: writes `brand/encore/*.svg` and `games/encore/{icon,wordmark}.svg`.
- `opening.py`: the whole opening (input notice, a breath, Encore, Powered by Cloak, fade to the loader) as one piece:
  picture and score are pure functions of time on one shared timeline. The score is a list of notes played through
  FluidR3, so it's real marimba, Rhodes, harp, strings and so on, not oscillators. `--still t out.png`,
  `--art games/encore/art.jpg`, `--audio x.wav`, `--video x.mkv [--part i n]`.
- `build.sh`: everything above, rendered in 4 parts at once, encoded to `apps/encore/intro.mp4` / `intro.webm`.

`apps/encore/intro.js` hands over to the loader at `TAIL` (12.6 s, when the picture is flat Stage); keep the two in step.
The sheet itself is `brand/encore/index.html`.
