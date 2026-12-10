# Encore brand tools

Dev only, not shipped. Python 3 with `skia-python`, `numpy`, `fonttools` (pip), plus ffmpeg (libx264, libvpx-vp9, libopus).
Space Grotesk is fetched from Google Fonts on first use into `.fonts/` (ignored).

- `brand.py`: the shared truth: palette, mark geometry (the split e on Ludo's 100 grid), lockup proportions, wordmark outlines.
- `assets.py`: writes `brand/encore/*.svg` and `games/encore/{icon,wordmark}.svg`.
- `intro.py`: the title sting, picture and sound as pure functions of time. `--still t out.png`, `--art games/encore/art.jpg`,
  `--video x.mkv --audio x.wav`.
- `build.sh`: everything above, then joins the original opening (input notice + "Powered by Cloak", taken from git history)
  with the sting into `apps/encore/intro.mp4` / `intro.webm`.

The sheet itself is `brand/encore/index.html`.
