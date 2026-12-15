# Nightfall

The game uses a 24-bar Nightfall loop in F minor at 92 BPM and a separate five-second stinger. The single-stinger path in `songEnd()` fades the loop over 140 ms and cues the city at 1.4 seconds.

## Previous loading theme

The scripts and rebuild steps below are for the previous score. Copying their outputs into the game replaces Nightfall.


`lowtide/media/loading.mp3` (lossless master: `audio-src/lowtide-loading.flac`) is made here, from code. It's a cinematic hip-hop instrumental in D minor at 90 bpm, in the vein of GTA IV's menu theme and GTA V's loading music, kept in Lowtide's own colours: the brand FM electric piano, the Dm9 / Bbmaj9 / Gm9 harmony, and the Cloak orb's water-drop blink (D, then A).

It's one seamless loop of 24 bars, exactly 64.000 s (3,072,000 samples at 48 kHz). The loading screen plays it with `loop = true`.

| Bars | Section | What happens |
|---|---|---|
| 1-4 | Intro | The band heard through a filter that opens over four bars (like a party next door). A tremolo baritone guitar plays the hook, dry and up front. Water drops. A one-beat gap, then the drop. |
| 5-12 | Hook x2 | Full beat, 808, analog lead on the hook. The second time adds celli, claps, a shaker, piano doubling and guitar answers. |
| 13-20 | B | A line cliché under a held D-F-A: D, C#, C, B, Bb, then G, E, A. The 808 slides down the line, the guitar carries the melody, then the lead and violins take it into the last hook. |
| 21-24 | Hook | Everything, plus violins, choir and tambourine. On bar 24 the filter closes again, which carries the loop back into bar 1. |

## How it ends

When the city is ready, the song doesn't fade. It stops on its next beat, the way a band would, so you wait at most two thirds of a second. The band chokes on that beat and its last moment rings on in the engine's hall. A two-beat riff plays in the gap, then the last hit lands on D minor (kick, 808, crash, strings, choir) and rings out into the Cloak blink (D, then A). The city cuts in on that hit.

It changes with where the song is. Inside the intro you get a soft ending: the guitar alone, a filtered hit, the sea washing out. Anywhere else the whole band plays it. On a dominant bar (A7b9, Em7b5) the riff falls as a V-i lick (E D C# Bb A C#, then D). Everywhere else it's the hook's own opening rising (A D E F E C#, then D). `ending.py` renders the four endings 6 s apart in `lowtide/media/loading-end.mp3`, and `songEnd()` in `lowtide/js/audio.js` picks one from the bar the beat lands in. Without that file the song fades out as before.

## How it loops cleanly

- Every part is rendered once, then three copies are overlap-added, so the tails from the end of the loop land on its start. The whole mix and master runs on the three copies, and the middle copy is cut out. Every reverb, echo, compressor and the limiter is in steady state there.
- Everything that moves over time has a whole number of cycles per loop: the filter, the autopan, the tremolo, the chorus and the surf (8 waves). The noise beds are built in the frequency domain, so they repeat exactly.
- The MP3 keeps the LAME gapless header. Checked in headless Chromium: `decodeAudioData` returns exactly 3,072,000 samples with no offset, and a looping `AudioBufferSourceNode` matches the buffer bit for bit across the seam.

## Rebuild

```bash
cd tools/music
./fetch.sh            # one time: FluidSynth + soundfont, Python deps, CC0 sample packs, drum one-shots
python3 song.py       # instruments -> out/stems.npz (about 25 s)
python3 mix.py        # mix the three copies -> out/premaster.npy (about 2 min)
python3 master.py     # -12 LUFS, -2.1 dB ceiling -> out/loading.mp3, out/lowtide-loading.flac
python3 ending.py     # the four endings -> out/loading-end.mp3, plus out/ending-preview.mp3 (three loading screens)
python3 analyze.py    # optional: out/analysis.png
cp out/loading.mp3 out/loading-end.mp3 ../../lowtide/media/ && cp out/lowtide-loading.flac ../../audio-src/
```

It's deterministic (fixed seeds), so the same code gives the same master. `audio-src/lowtide-loading-end.flac` is the endings' lossless master (`out/loading-end.wav`).

| File | What |
|---|---|
| `song.py` | Tempo, form, chords, melodies, drum patterns, humanising (swing, late snare, ghost notes). Renders every part. |
| `instruments.py` | Upright piano sampler, drum sampler, FM electric piano (the `rhodes()` recipe from `lowtide/js/audio.js`), 808, analog lead, Juno-style pad, Karplus-Strong guitar, water drop, surf, risers |
| `dsp.py` | Filters, oscillators, compressor, tape saturation, generated reverbs (plate, hall, room, spring), echoes, limiter, loudness |
| `fs_render.py` | Strings and choir through FluidSynth |
| `mix.py`, `master.py` | Mix, sends, sidechain, the intro filter, master. They save the stem gains and master gain for `ending.py`. |
| `ending.py` | The four endings, built with the loop's own chains and levels, and the ending preview |

Master: about -12 LUFS integrated, -1.6 dBTP after MP3 encoding. The old loading song was -12.5 LUFS.

## Sources and credits

- Upright Piano KW (FreePats): CC0
- FreePats Synthesizer Percussion: CC0
- MuseScore General soundfont, MIT: © 2018-2021 S. Christian Collins. Its strings are from VSCO 2 CE (CC0, Versilian Studios) and its drumline from MDL (CC0). FluidR3 Mono parts are MIT.
- Everything else is synthesized here.

## To fix later (this is a demo cut)

1. **Ear pass.** It was balanced by meters, not by ear: loudness per stem and section, the spectrum against `lowtide-theme.flac`, pitch tracking of the lead and guitar. Check the lead against the strings and the kick against the 808 first.
2. **Guitar.** It's synthesized (Karplus-Strong with vibrato and bends, a tremolo amp and a spring) and the least convincing part. Swap in a sampled clean guitar, for example FreePats' CC0 FSBS. Its download is on GitHub, which the build machine couldn't reach.
3. **Strings and choir** are soundfont grade. A proper string library would lift the last hook.
4. **Kick and 808.** The kick is now short so its ring doesn't beat against the 808. Tuning the kick to D would tighten it more.
5. **B section** is only about 1 LU quieter than the hook. It could breathe more.
6. **Stereo.** The mids are fairly narrow (side about -10 dB under mid).
7. **MP3 overshoot.** The limiter sits at -2.1 dB so the MP3 lands at -1.6 dBTP. A true-peak limiter pass after encoding would win back about 0.5 dB.
8. **Browsers.** The gapless loop is checked in Chromium only. Firefox and Safari need a listen.
9. **44.1 kHz devices.** The browser resamples the 48 kHz loop to 2,822,399 samples, one short, so the wrap skips about 23 µs. That should be inaudible, and the old song did the same. Shipping a 44.1 kHz copy as well would make it exact.
10. **Ending.** Only two riffs for now. A riff written for each chord would vary it more. The choke (a 70 ms fade plus the hall throw) needs a listen on real speakers.
