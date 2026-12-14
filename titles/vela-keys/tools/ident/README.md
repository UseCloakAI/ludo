# Cloak Studios opening

The 300-frame studio cut tracks a Manta GT through a staged stretch of Tideline Avenue. The existing ocean and title sequence follows it in the game. Only the baked MP4 and FLAC play on the client.

Run `python3 build.py --preview /tmp/pursuit.mp4` here to regenerate the game media and a standalone 10-second review copy. Allow 1 GB of temporary space. The offline build uses Node with the game's Three loader, Python with Pillow, SciPy and NumPy, Inkscape, DejaVu Sans and Liberation Sans, GCC with OpenMP, GLM, Embree 4 and FFmpeg with libx264.

- Edit the island brands in [brands.js](../../lowtide/game/city/brands.js). Run `node ink.mjs` to refresh the standalone signs.
- `export.mjs` poses the game meshes. The street set is in `city.hpp`. Camera cuts, materials and motion blur are in `chase.cpp`.
- `finish.py` carries light from the last pass over the original Cloak mark and double blink. `score.py` renders the stereo chase and studio effects. The build checks 17 black frames after the logo fade, original ocean frames from frame 318 and audio from 10 seconds before updating the game. The source artwork, blink frames and ocean are in `slate/`.
- On seekable hosts, the full cut, logo and final pass rotate on successive launches. Space, Enter or Escape skips to the title. Reduced motion bypasses the film.
