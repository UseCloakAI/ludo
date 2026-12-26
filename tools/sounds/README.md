# Interface sounds

Every sound Ludo's shells make, rendered here and played by `src/sfx.js`. Not here: the announcement tunes
(`src/cues.js`), the start-up sound (`src/bootsound.js`) and anything a game or app plays.

    python3 tools/sounds/render.py [folder]     # needs ffmpeg, numpy, scipy; a folder also gets a WAV of each

It writes `src/sounds/ui.flac` and `src/sounds/map.js`. Commit both. The same code always gives the same sounds.

- `studio.py`: the instruments and the desk. `bar` (rosewood over a tube), `glass`, `wood`, `skin`, `foley` (cuts from
  recordings), `air` (cloth and paper, moving), `Mix`.
- `render.py`: the sounds, one line each: how loud it should be, then its layers.

## Keeping it one set

- D major, like the start-up sound, so sounds that overlap agree. Errors use the F natural, on purpose.
- Going in rises, coming back falls. Next is up, previous is down. A bigger thing gets more weight, not more notes.
- Something real is always touched first (a button, a switch, cloth), then what it's made of answers.
- What's heard constantly (moving, keys) is short, has no clear note and has several takes. Chimes are for things that happened.
- No sweeps in pitch and no bare oscillators.
- Loudness is a target per sound, measured (K-weighted, loudest 125 ms) and set for you. Change the target, not the layers' levels.

## Credits

The touches and textures are cut from CC0 recordings from Freesound, in `home/`, with thanks:
remote by afectos.de.sonido, switch by tbrook, tvon by Fission9, sofa by Froey_, door_close by Profispiesser,
wardrobe_close by tompallant, clothes by WasabiWielder, towel by Soundscape_Leuphana.

| File | Recording | By |
|---|---|---|
| remote | [MECHClik_Plastic Button on off remote_SonicAgency.wav](https://freesound.org/people/afectos.de.sonido/sounds/615059/) | afectos.de.sonido |
| tvon | [On/Off Button](https://freesound.org/people/Fission9/sounds/693859/) | Fission9 |
| switch | [Switch Light 06.wav](https://freesound.org/people/tbrook/sounds/348224/) | tbrook |
| towel | [20131202_Ripping off paper towel_ZoomH2nXY.wav](https://freesound.org/people/Soundscape_Leuphana/sounds/209518/) | Soundscape_Leuphana |
| sofa | [Sitting on a sofa](https://freesound.org/people/Froey_/sounds/679755/) | Froey_ |
| clothes | [Clothes Rustling 1](https://freesound.org/people/WasabiWielder/sounds/334219/) | WasabiWielder |
| wardrobe_open, wardrobe_close | [Wardrobe_Sliding_Door_open_close_Slow_metal_006.aif](https://freesound.org/people/tompallant/sounds/208722/) | tompallant |
| door_open, door_close | [FX SaSc Door 13 Old Wood Apartment Livingroom Rattle Open Close 4 Versions Far.wav](https://freesound.org/people/Profispiesser/sounds/583238/) | Profispiesser |
