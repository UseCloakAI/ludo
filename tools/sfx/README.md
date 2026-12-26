# The Vela Keys listening room

Run these from the repository root. Install numpy, scipy, soundfile (with MP3 support), py7zr and curl for the sprite. Node checks use Playwright and Chromium. Set CHROME to the browser executable if needed.

```sh
python3 tools/sfx/build.py
python3 tools/sfx/reel.py /tmp/takes.wav
python3 -m http.server 8711 --bind 127.0.0.1
```

Open http://127.0.0.1:8711/tools/sfx/ or run these in another shell.

```sh
BASE=http://127.0.0.1:8711 node tools/sfx/check.cjs
BASE=http://127.0.0.1:8711 node tools/sfx/export.cjs /tmp/listen.html
node titles/vela-keys/tools/director-render.mjs foley-walk --ss 1 --out /tmp/walk
node titles/vela-keys/tools/director-render.mjs foley-fight --ss 1 --out /tmp/fight
```

The build checks the SHA-256 of each archive or existing home recording before extraction. Downloads live in ~/.cache/vela-foley. The FLAC and JSON index total 1,841,096 bytes at both quality settings. This is transfer size. Decoded Web Audio uses more RAM. See lowtide/media/sfx/CREDITS.md for attribution. Pass individual file paths after the reel output name to audition raw candidates instead. The companion TSV lists each start in seconds.

## Listening log

Baseline, seconds into the original offline reel

|Time|Observation|
|---|---|
|0.00 / 0.95|Pistol and shotgun share a hollow drum and hiss. The second has more bass but little mechanical detail.|
|1.90 / 2.85 / 3.80 / 4.75|Pump is a short scrape, shell insertion a tick, empty trigger very faint, reload a swish with a click.|
|5.70 / 6.65|Casing rings like a bell. Hard impact is mostly hiss.|
|7.60 / 8.55|Flesh is a low pop. Sand is a tap. Neither carries much information about the material.|
|9.50 / 10.45 / 11.40 / 12.35|Fist sounds like a drum, bat has a pitched bounce, chop a tap and fall lacks weight.|
|13.30 / 14.25|Stone and sand are similar ticks.|
|15.20 / 16.15 / 17.10|Glass is a tiny jingle, crash an echoing clap, blast a rumble with artificial clicks.|

Casting and revisions

- Rejected the cartoon-like squish set. Firearm attacks were overloaded. Kept pressure and reflections after cutting hot regions and synthesized new fronts. The far layer is a low-passed mid recording. No separate distant microphone or measured room response.
- First mix at 0.00 had a weak pistol attack and at 1.90 the cloth masked the pump. Increased attack and reduced fabric. Droplet at 7.60 in the gore pass was nearly lost. Added a short splash.
- Final indexed sprite reel at 0.00 and 28.34 has distinct sharp and bass-heavy attacks. The tails at 3.70 and 32.04 have pronounced scattered reflections. At 73.66 the deep breaks rumble and at 78.84 wet breaks crackle. The cloth and shoe at 87.44 and 88.66 can resemble noise in isolation. Some surface components have just one source, varied through layering, pitch and timing.
- [Blind results](blind.md) informed changes to carpet, swing, tile, road, flyby, rocket, breaks and liquids. In the final context reel the exchange at 0.00 has clear lateral contrast. The brawl at 5.05 has an audible swing and heavier fall. At 9.30 the transition to grass and sand is clearer than road to pier. Ten shots at 17.55 vary in reflection and weight but retain a similar attack.
- Context scenes measured with FFmpeg ebur128 in page order at −19.9, −20.5, −29.0 and −20.2 LUFS. Peaks were −3.2, −5.9, −11.1 and −4.3 dBFS. No full-scale samples in the new comparisons.

## Sync and limits

At 24 fps the muzzle flashes and wound events coincided on frames 14, 25 and 36, counting from zero. First clear attack at 16 ms after the event in the 48 kHz effects stem. First droplet event at frame 28. The drop hook runs at ground contact. Individual small droplets were too difficult to track in the video to validate each one, and simultaneous contacts are coalesced. Walk frames 16, 26, 37, 47, 58, 68 and 79 show heel contact or the frame before the foot goes flat. The stem crossed 0.03 amplitude 18–27 ms after the calls. The walk includes a distant horn. Fight and walk movies measured −23.0 and −35.9 LUFS, with −6.3 and −15.8 dBTP peaks. The 24 kHz listening renders have about 20 ms of master processing latency. These results do not establish sample-to-speaker latency on live devices or a one-frame bound at 60 fps.

The browser check schedules a left shot, turns the camera 180 degrees during the tail and checks the opposite channel. A 34.3 m source arrived after 100 ms before master processing. Positions are fixed at emission and refreshed per shot. Rear cues use filtering and stereo pan. There is no binaural localization or moving emitter attached to an existing tail. The stress test schedules an impact, a drop and a walker every frame plus 20 shots/s. It measures JS scheduling in an offline context with instrumentation, excluding the rest of the game and hardware output. The observed caps apply to sample sources. Existing synth voices use their own paths. No Safari device was tested.

Body breaks are inferred from the wound bone. Mass contacts share cooldowns. A legacy body fall still passes only its original arguments. Material selection uses known vehicle, glass and floor events. Unclassified vertical geometry remains hard. During load or decode failure legacy calls retain synth playback. New gore cues without a legacy equivalent remain silent.

Across two instrumented runs, Low averaged 0.060–0.076 ms per frame and High 0.122–0.228 ms. The worst observed frames were 2.3 and 13.5 ms respectively. These timings include allocations and pauses in headless Chromium on a shared machine. Both runs peaked at 14 and 32 scheduled voices. The 0.5 ms worst-frame target remains unmet.
