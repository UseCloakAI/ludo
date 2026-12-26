# The Vela Keys: sound effects

Every effect is cut from CC0 field recordings (Freesound, through the FSD50K dataset) and played by `lowtide/js/foley.js`. From the repository root, with numpy, scipy, soundfile and ffmpeg:

```sh
python3 tools/sfx/build.py                 # download (checked by SHA-256, kept in ~/.cache/vela-foley), cut, level, pack
python3 tools/sfx/reel.py /tmp/takes.wav   # every take in a row, with a .tsv of when each starts
python3 -m http.server 8711 --bind 127.0.0.1
BASE=http://127.0.0.1:8711 node tools/sfx/check.cjs    # stereo, distance delay, voice limits (14 on Low, 32)
```

http://127.0.0.1:8711/tools/sfx/ is the listening room: the synth stand-ins against the recordings, through the game's own mixer. `export.cjs` saves it as one file.

## Changing a sound

- `takes.py` says which recordings make up each sound and where to cut them. Give anything heard often at least four takes. Then run `build.py`, and `build.py --pin <meta.json>` when a recording is new.
- The build measures every take (K-weighted, loudest 125 ms; beds over their whole length) and stores the gain that brings it to 0 dB. So a level in `foley.js` is the loudness, whatever the recording, and swapping a take never changes the mix.
- `foley.js` says what plays: layers, level, pitch, how far it carries (`reach`, metres to lose half) and how much it varies. The same take never plays twice running.

## The mix

Loudness up close in dB, as set in `foley.js`. Speech is about -19. The master limiter holds the top few back.

| Blast | Shotgun | Pistol | Wreck | Thunder | Horn | Glass | Punch | Siren, 10 m | Car door | Running | Walking, keys | Rain | Rooms, streets |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| -5 | -7 | -9 | -10 | -14 | -15 | -16 | -18 | -23 | -23 | -28 | -33 | -33 | -38 to -50 |

## What's in the bank

`core.flac` loads first (weapons, steps, impacts, cars, menus). `city`, `voice` and `home` follow, and beds and machines (`loops/`) load when they're first needed. Until a recording is in, `js/audio.js` plays its synth stand-in. Phone ring and dial tones, radios and club music are always played live.

`blind.md` is a listening test of the previous set, kept for reference.
