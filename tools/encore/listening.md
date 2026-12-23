# Encore 0.9.1-alpha listening checkpoint

22 December 2026 · Codex · [Per-take evidence](master-auditions.json)

I heard all 80 stereo MP3 captures via 24 kHz mono audio input. Smart Mix passed 40/40 and Smart DJ passed 39/40. The production Chromium master at be46811 peaked at 0.876627 across these renders, with a maximum decoded MP3 sample of 0.854626. Neither measurement includes intersample peaks. Stress tests reached ±0.9375 at 44.1 and 48 kHz.

17 recordings supplied aligned stems for 13 pairs, up from seven. Eight exchanges, three vocal handoffs and two drum swaps ran. The remaining 27 DJ pairs used full songs.

- 4.4 DJ at 0:17 started another Rihanna line at the 194.303 s exit. I heard the revised 192.428 s exit clear the line before Perry entered. Only the stem cue changed.
- 2.3 DJ remains open. At 0:24 the 169.276 s exit catches an unfinished phrase. A 168.784 s trial still left a syllable. Next try 168.48 s and listen again. Neither trial shipped.
- Set 2 completed in foreground Chromium with a test player and cached media. Sets 7 and 8 completed in hidden Chromium tabs with EncorePlayer. All three ran without seeks through five handoffs, with discovery disabled. Set 2 used the earlier stem inventory and no genre hint. These transport checks do not establish uninterrupted speaker output.
- Stopped sets 1 and 3–6 at wrap-up. Repeat with `python tools/encore/playlist.py 1 --mode mix --background --cache ../scratch/byhash` and substitute each set number. Physical phones remain unverified. Live search tuning stays deferred.

Run `node --test tools/encore/dj.test.mjs`, `python tools/encore/master_test.py`, `python tools/encore/playlist_test.py` and `bash tools/build.sh`. The historical log below describes the prior release.

# Encore 0.9.0-alpha listening log

**22 December 2026 · Reviewer — Codex, using audio input**

I heard 40 of 40 Smart Mix handoffs and 40 of 40 Smart DJ handoffs, plus 81 earlier takes. There are 48 reviewed recordings and 48 usable covers across the eight sets. The check marks apply to the specified sound files and cues. Variations after user edits, manual cues, a late service or newly available stems need their own audition.

| Playback | Final listens | How the handoff ran |
| --- | ---: | --- |
| Smart Mix | 40 | 17 short handoffs, 14 bass changes, six blends and three cuts |
| Smart DJ with stems | 7 | Five eight-bar exchanges, one drum swap and one vocal handoff. Pairs 1.1 and 3.1 repeat four bars once. |
| Smart DJ with full songs | 33 | Nine bass changes, nine short handoffs, eight echo exits, four blends and three cuts. Each is a fallback. |

## Evidence and method

- I started from `96f01e9`, including the merged Queue fixes in `731ddf6`, and incorporated upstream through `69a8bf7`. The application and runner are in `e0130e0`. Takes were rendered on local working versions during development. The suffix distinguishes revisions. The final code includes later transport fixes and rounded recording cues. There is no separate Git commit for each take.
- For the initial proof I recorded the live QueueMix master in Chromium with the project's loading and pause music. I heard a wavering synth over a low pulse at 0:03 and a brighter plucked rhythm at 0:12–0:18 in `baseline.wav`. The bundle includes the original MediaRecorder WebM.
- I listened to the rendered MP3s decoded to consecutive 24 kHz mono WAV chunks through audio input, before, through and after each handoff. The files for review are stereo. Both modes used the engine's gain matching and the same monitoring setup. Stereo imaging and calibrated loudness were outside this check.
- For locked pairs, Chromium ran the production loader, analyzer, AutoDJ timing decision, transition compiler, Signalsmith Stretch worklets, gain lanes, effects and final dynamics processor in an OfflineAudioContext. Only the playlist order and source media were fixed. Each final covers 34 nominal beats before automation and at least 36 beats after the tail. The 80 final clips total about 54 minutes.
- The manifest gives each clip's SHA-256, both recording hashes, cues, tempo, key, plan, fallback, peak, RMS and review. Timestamps refer to elapsed clip time. Exit and entry cues in the tables are positions in the respective songs. The file stem also identifies the detailed plan JSON in the review bundle. Discovery fit in a sidecar applies to generated picks. It cannot skip a locked pair.
- Full-scale pre-encode RMS spans 0.196–0.299. The dynamics compressor allows brief overshoots. 38 final floating-point renders peak above 1.0, with a maximum of 1.096. This leaves a clipping risk on some outputs. These measurements supplement the listening notes.
- The source audit used two bounded finder lanes and retries. I decoded and heard excerpts from every selected recording and inspected the 48 release thumbnails together. Single edits, longer club mixes, video lead-ins and compilation covers are noted in [recordings.json](recordings.json). Some upload lengths differ from the catalogue reference. The checks establish the performances in the excerpts, without certifying identical masters or every second of each song.

## What changed by ear

**Firework first.** The live finder returned `2a163e99d1f22739`, credited to Katy Perry and Kacey Musgraves. The upload said “Made Famous by Katy Perry” and “Acoustic Version”. At 0:38 the stripped-back accompaniment was wrong. An exclusion retry also surfaced a short clip. The solo recording `b1b359780b4a42d1` has Perry's exposed verse, rising strings and a belted chorus over a full dance beat at 1:08. Its 228.4 s length is consistent with [Teenage Dream on Apple Music](https://music.apple.com/us/album/firework/716192216?i=716192625). The source and audio agreed. I exercised stale preference, cache and library cases with fixtures. I did not edit shared preferences or inspect a private library.

- **4.4** — The old blend put the start of Perry's verse under Rihanna at 0:24–0:28. A shorter exit still cut into a line. Moving it to the preceding phrase leaves the 0:25–0:26 entry clear. The Smart DJ echo dies away under the intro.
- **4.5** — After fixing a silent worklet pre-roll, I still heard the final sung note cut short at 0:17. Using the actual ending near 223.24 s preserves the resolution before Gaga. Both neighbours received full-song handoffs. The live separation service returned usable stems for Perry and client-only results for the neighbours.
- **1.4 and 1.5** — The earlier “Groovejet” was a remix. Comparing the original guitar and conga pattern at 0:48 with the release preview identified the correct performance. I discarded both earlier boundaries in both modes, then rendered and heard all four again.
- **3.1 and 3.2** — Repeating the four-bar percussion phrase let the bass change at bar five without masking the entrance on “Losing It.” On the next transition a long blend hid the opening line of “Turn Off the Lights.” A two-bar vocal handoff restored it.
- **6.5** — I moved the exit repeatedly to finish the last spoken word before the buzzer. **8.1** went to the driving part of “Rock It” in Smart DJ after the gaps in the guitar intro drained the momentum.

## Playback checks, failures and limits

- In Chromium I ran all eight sets in each mode using real cached media and seeks near the cues. These were accelerated sequence tests. Full uninterrupted sets remain unverified. The Smart DJ outage runs exercised full-song fallbacks. One stale House fixture skipped Groovejet and the test timed out. After refreshing the fixture all five House boundaries completed. Zero skipped pairs counted toward the 80 accepted listens.
- Nine earlier files failed review, including a silent pre-roll and live or acoustic substitutions. Eight earlier Groovejet renders used the remix. A 1.1 Smart DJ v6 render timed out without a file and received no listening credit.
- Standalone, Ludo iframe and 390 × 844 touch emulation covered set replacement, rapid mode switching, seeking, saving and the full player. Desktop manual takeover passed. A live loop survived audio suspension after correcting playhead extrapolation. A queued request during overlap, early and late seeks, pause and resume, a delayed Firework load and a catalogue bridge during a simulated service outage passed. Physical phones and true hidden-tab playback remain unverified.
- Live finder and separation calls worked. Eleven selected recordings supplied four downloaded lanes each. Only seven adjacent pairs used both sets of stems. The live web discovery gateway returned empty results. Candidate ranking used test responses and catalogue recovery was exercised against simulated failures. Live search tuning is deferred.

## Reproducing the renders

From the repository root, run these checks. The renderer requires Python 3, NumPy, Playwright with Chromium and FFmpeg. Keep decoded media, stems and captures outside Git.

```sh
node --test tools/encore/dj.test.mjs
bash tools/build.sh
git diff --check
python tools/encore/audition.py --mode dj --cache ../scratch/byhash --output ../scratch/runner 4.4 3.1
```

The last command reran two examples with the checked-in runner. Both v14 files were heard again. To render the full list, supply a cache of `<sha256>.mp3` files from the recording manifest, omit the pair arguments and use `--mode both`. With `--fetch`, the runner can retrieve missing hashes from Encore while they remain available. It rejects changed bytes. Use `--full` to simulate missing stems. Every new render starts unreviewed. A timing or identity change requires listening to that render again.

The downloadable bundle contains `review.html`, `manifest.json`, `recordings.json`, `covers.jpg`, the baseline and each MP3 with its matching JSON plan. Extract it before using the player. If the browser restricts local files, run `python -m http.server 4188 --bind 127.0.0.1` from the extracted folder and open [the review player](http://127.0.0.1:4188/review.html). The repository copy of the manifest is [auditions.json](auditions.json). Audio stays outside the repository.

## Final listening checklist

### House classics

| Pair | Transition | Smart Mix | Smart DJ |
| --- | --- | --- | --- |
| 1.1 | Modjo — Lady (Hear Me Tonight) → Stardust — Music Sounds Better With You | ☑ `1.1-mix-v6` | ☑ `1.1-dj-v10` |
| 1.2 | Stardust — Music Sounds Better With You → Daft Punk — One More Time | ☑ `1.2-mix-v4` | ☑ `1.2-dj-v8` |
| 1.3 | Daft Punk — One More Time → Roger Sanchez — Another Chance | ☑ `1.3-mix-v4` | ☑ `1.3-dj-v12` |
| 1.4 | Roger Sanchez — Another Chance → Spiller — Groovejet (If This Ain’t Love) | ☑ `1.4-mix-v13` | ☑ `1.4-dj-v13` |
| 1.5 | Spiller — Groovejet (If This Ain’t Love) → The Shapeshifters — Lola’s Theme | ☑ `1.5-mix-v13` | ☑ `1.5-dj-v13` |

| Pair and mode | Technique | Exit → entry in seconds | Listening notes |
| --- | --- | --- | --- |
| 1.1 Smart Mix | bass · 4 bars | 270.34 → 31.04 | 0:18–0:22 The last echo of “delight” fades into two bright guitar hits. A faint chopped vocal behind the riff feels rhythmic. |
| 1.1 Smart DJ | exchange · 8 bars · stems · loop | 266.53 → 31.03 | 0:19–0:24 “Delight” finishes over new hats, then a guitar response and a weightier bass. No second line cut off. |
| 1.2 Smart Mix | bass · 4 bars | 371.12 → 33.34 | 0:19–0:22 Guitar drops under a widening wash of brass. Drums thin, then return under the vocoder at 0:30. |
| 1.2 Smart DJ | exchange · 8 bars · stems | 371.10 → 0.13 | 0:19–0:25 The filtered horns swell behind a complete “together” and take over. The tension builds until a clear vocoder entry around 0:47. |
| 1.3 Smart Mix | bass · 4 bars | 302.87 → 0.08 | 0:20–0:24 Vocoder and drums recede together under the rising string sound. A single clear vocal comes forward at 0:25. |
| 1.3 Smart DJ | drums · 2 bars · stems | 298.16 → 8.98 | 0:19–0:21 The full “celebrate” comes through, with part of its higher echo behind the new strings. Plenty of space before the low verse. |
| 1.4 Smart Mix | bass · 4 bars | 221.34 → 0.34 | 0:18–0:23 The sustained rising note blends into a conga pickup. Two hollow taps lead to the full rhythm guitar at 0:26. No competing voice. |
| 1.4 Smart DJ | bass · 4 bars · fallback | 221.34 → 0.34 | 0:20–0:26 The original conga pattern comes in under the string tail. Kick goes briefly sparse for the two taps, then the scratch guitar comes through clearly. |
| 1.5 Smart Mix | blend · 4 bars | 207.19 → 38.77 | 0:19–0:24 A pair of clipped guitar notes and a rolling snare give way to a solid, single kick. The sung refrain finishes well before the change. |
| 1.5 Smart DJ | blend · 4 bars · fallback | 207.19 → 38.77 | 0:20–0:25 The syncopated guitar resolves under the snare roll and short metallic splash. Bass stays full and the bright lift around 0:40 works. |

### Piano & vocal house

| Pair | Transition | Smart Mix | Smart DJ |
| --- | --- | --- | --- |
| 2.1 | Duke Dumont — Ocean Drive → Route 94 — My Love | ☑ `2.1-mix-v4` | ☑ `2.1-dj-v3` |
| 2.2 | Route 94 — My Love → MK — 17 | ☑ `2.2-mix-v2` | ☑ `2.2-dj-v3` |
| 2.3 | MK — 17 → Gorgon City — Ready for Your Love | ☑ `2.3-mix-v4` | ☑ `2.3-dj-v4` |
| 2.4 | Gorgon City — Ready for Your Love → Joel Corry — Head & Heart | ☑ `2.4-mix-v2` | ☑ `2.4-dj-v3` |
| 2.5 | Joel Corry — Head & Heart → Calvin Harris — One Kiss | ☑ `2.5-mix-v4` | ☑ `2.5-dj-v4` |

| Pair and mode | Technique | Exit → entry in seconds | Listening notes |
| --- | --- | --- | --- |
| 2.1 Smart Mix | bass · 4 bars | 188.15 → 1.15 | 0:21–0:26 The male ad-lib reaches the piano intro, with the soft high female voice coming up alone. Clear separation and a deliberate dip. |
| 2.1 Smart DJ | exchange · 8 bars · stems | 183.97 → 0.15 | 0:18–0:26 The new hats come up under a single male line. His last grunt gives way to the soft filtered refrain over a much sparser bass. The voices stay separate. |
| 2.2 Smart Mix | blend · 4 bars | 241.15 → 39.45 | 0:19–0:22 A filtered high voice rises over the repeating piano and the bass changes smoothly. Strong lead at 0:24 without a second singer. |
| 2.2 Smart DJ | exchange · 8 bars · stems | 242.15 → 0.10 | 0:19–0:26 The piano resolves as the claps grow sharper. The rising effect opens into an exposed vocal around 0:29. No kick flam. |
| 2.3 Smart Mix | blend · 4 bars | 169.29 → 6.11 | 0:22–0:25 The hook fades into a soft sung “ah”. The low verse starts after the high voice finishes. |
| 2.3 Smart DJ | blend · 4 bars · fallback | 169.29 → 6.11 | 0:21–0:25 The last high line softens before the hummed note. The kick stays underneath the lower lead. |
| 2.4 Smart Mix | bass · 4 bars | 175.29 → 1.68 | 0:20–0:23 The answering rhythmic syllables replace the repeated hook over a clap, followed by a short whistle and a clear verse. |
| 2.4 Smart DJ | bass · 4 bars · fallback | 175.29 → 1.68 | 0:21–0:25 The vocal rhythm takes over from the repeated “love” without another verse in the way. A whistle bridges the brief break. |
| 2.5 Smart Mix | bass · 4 bars | 149.97 → 7.81 | 0:20–0:22 The last lead syllables recede over dry claps and a bare, bouncy instrumental. The female vocal enters cleanly around 0:32. |
| 2.5 Smart DJ | bass · 4 bars · fallback | 149.97 → 7.81 | 0:21–0:23 The vocal gives way to a syncopated keyboard and the snare keeps time. No trace of the doubled lyric. |

### Tech house

| Pair | Transition | Smart Mix | Smart DJ |
| --- | --- | --- | --- |
| 3.1 | Dom Dolla — Take It → FISHER — Losing It | ☑ `3.1-mix-v2` | ☑ `3.1-dj-v14` |
| 3.2 | FISHER — Losing It → Chris Lake — Turn Off the Lights | ☑ `3.2-mix-v2` | ☑ `3.2-dj-v5` |
| 3.3 | Chris Lake — Turn Off the Lights → John Summit — Deep End | ☑ `3.3-mix-v2` | ☑ `3.3-dj-v3` |
| 3.4 | John Summit — Deep End → James Hype — Ferrari | ☑ `3.4-mix-v2` | ☑ `3.4-dj-v3` |
| 3.5 | James Hype — Ferrari → Mau P — Drugs From Amsterdam | ☑ `3.5-mix-v2` | ☑ `3.5-dj-v3` |

| Pair and mode | Technique | Exit → entry in seconds | Listening notes |
| --- | --- | --- | --- |
| 3.1 Smart Mix | bass · 2 bars | 218.64 → 0.68 | 0:18–0:21 The bending high synth finishes over the new metallic hat pattern. Punchy unbroken beat and a clear vocal cue around 0:30. |
| 3.1 Smart DJ | exchange · 8 bars · stems · loop | 218.64 → 22.76 | 0:17–0:24 the sliding lead fragments over a rolling drum fill. At 0:24 the rubbery low pulse takes over cleanly. The fill repeats near 0:31 without a gap or doubled kick and the voice lands at 0:48. |
| 3.2 Smart Mix | blend · 2 bars | 230.84 → 1.06 | 0:18–0:21 The bubbling low figure falls back under a filtered chord and a clear breathy lead. The change to a sparser rhythm is pronounced. |
| 3.2 Smart DJ | vocals · 2 bars · stems | 230.12 → 0.10 | 0:18–0:22 The snare figure drops behind a clear “I’ve got a secret” this time. Lower energy for a bar but no missing first line. |
| 3.3 Smart Mix | bass · 2 bars | 179.62 → 1.47 | 0:18–0:21 Repeated vowel chops release just before the new verse over a moving bass. No doubled kick. |
| 3.3 Smart DJ | bass · 2 bars · fallback | 179.62 → 1.47 | 0:18–0:20 The vowel chop clears just as the low female lead enters. Bass stays punchy and the kick is single. |
| 3.4 Smart Mix | bass · 2 bars | 138.13 → 0.17 | 0:18–0:20 The rolling hats thin to a metallic jingle, then the little high riff. The exposed male voice follows cleanly. |
| 3.4 Smart DJ | bass · 2 bars · fallback | 138.13 → 0.17 | 0:18–0:21 The last snare tails off under a bright metallic jingle and a clipped high riff. A clear male voice enters at 0:24. |
| 3.5 Smart Mix | bass · 2 bars | 161.45 → 0.89 | 0:19–0:21 A short “hey” separates the high plucked loop from the darker, bouncing bass. The clap holds time. |
| 3.5 Smart DJ | bass · 2 bars · fallback | 161.45 → 0.89 | 0:19–0:21 A short “hey” punctuates the change to the rising synth bends. A clean accent over the new bass. |

### Dance pop

| Pair | Transition | Smart Mix | Smart DJ |
| --- | --- | --- | --- |
| 4.1 | Lady Gaga — Just Dance → Dua Lipa — Don’t Start Now | ☑ `4.1-mix-v4` | ☑ `4.1-dj-v5` |
| 4.2 | Dua Lipa — Don’t Start Now → Kylie Minogue — Can’t Get You Out of My Head | ☑ `4.2-mix-v2` | ☑ `4.2-dj-v3` |
| 4.3 | Kylie Minogue — Can’t Get You Out of My Head → Rihanna — We Found Love | ☑ `4.3-mix-v2` | ☑ `4.3-dj-v5` |
| 4.4 | Rihanna — We Found Love → Katy Perry — Firework | ☑ `4.4-mix-v2` | ☑ `4.4-dj-v14` |
| 4.5 | Katy Perry — Firework → Lady Gaga — Rain on Me | ☑ `4.5-mix-v4` | ☑ `4.5-dj-v3` |

| Pair and mode | Technique | Exit → entry in seconds | Listening notes |
| --- | --- | --- | --- |
| 4.1 Smart Mix | handoff · 1 bar | 225.52 → 0.63 | 0:18–0:20 The high vocal flourish now runs right into Dua’s opening line without the extra syllable. The break before the bass at 0:25 is intact. |
| 4.1 Smart DJ | handoff · 1 bar · fallback | 225.52 → 0.63 | 0:18–0:20 The end of the run meets Dua’s piano, then her opening line alone. No extra “just”. |
| 4.2 Smart Mix | handoff · 1 bar | 161.28 → 1.09 | 0:17–0:19 Dua’s answering lines finish, a short laugh leads straight to the clipped synth bass. The la-la entry at 0:33 has space. |
| 4.2 Smart DJ | echo · 1 bar · fallback | 161.28 → 1.09 | 0:18–0:20 The laugh bounces briefly over the first synth notes, clear kick underneath. No extra voice by the la-la hook. |
| 4.3 Smart Mix | handoff · 1 bar | 210.65 → 0.25 | 0:18 Kylie’s repeating backing line gives way to exposed high synth stabs, sharp but in time. Rihanna comes in clearly at 0:25. |
| 4.3 Smart DJ | handoff · 1 bar · fallback | 210.65 → 0.25 | 0:18–0:19 Last backing syllable gives way to exposed synth stabs. The dry change makes a clear break before Rihanna. |
| 4.4 Smart Mix | handoff · 1 bar | 193.37 → 0.66 | 0:17–0:19 The bright bouncing keys give way to a thinner pulsing intro before Rihanna starts another line. Perry enters alone around 0:25. The earlier collision is gone. |
| 4.4 Smart DJ | echo · 1 bar · fallback | 193.37 → 0.66 | 0:16–0:21 the big pumping chords narrow to a repeating hollow echo and give way to the rippling high figure. Perry comes in alone at 0:26, with a clear pickup and no competing lyric. |
| 4.5 Smart Mix | handoff · 1 bar | 223.24 → 0.12 | 0:17–0:20 The whole final sung phrase now lands, followed by the last strings and a brief breath before the horn and Gaga’s first line. A sharp dynamic change, clear words. |
| 4.5 Smart DJ | echo · 1 bar · fallback | 223.24 → 0.12 | 0:16–0:20 The last moon resolves into a brief repeating drum and synth tail, then the small brass pickup and exposed first line. No competing words. |

### Disco floor

| Pair | Transition | Smart Mix | Smart DJ |
| --- | --- | --- | --- |
| 5.1 | Chic — Good Times → Sister Sledge — He’s the Greatest Dancer | ☑ `5.1-mix-v4` | ☑ `5.1-dj-v4` |
| 5.2 | Sister Sledge — He’s the Greatest Dancer → Michael Jackson — Rock with You | ☑ `5.2-mix-v4` | ☑ `5.2-dj-v4` |
| 5.3 | Michael Jackson — Rock with You → Chic — Le Freak | ☑ `5.3-mix-v2` | ☑ `5.3-dj-v3` |
| 5.4 | Chic — Le Freak → Donna Summer — Hot Stuff | ☑ `5.4-mix-v4` | ☑ `5.4-dj-v4` |
| 5.5 | Donna Summer — Hot Stuff → Earth, Wind & Fire — September | ☑ `5.5-mix-v4` | ☑ `5.5-dj-v4` |

| Pair and mode | Technique | Exit → entry in seconds | Listening notes |
| --- | --- | --- | --- |
| 5.1 Smart Mix | bass · 2 bars | 205.29 → 2.29 | 0:19–0:23 Scratch guitar and strings thin to the quick repeated riff. Snare stays crisp. No crowd at 0:35. |
| 5.1 Smart DJ | bass · 2 bars · fallback | 205.29 → 2.29 | 0:20–0:22 The rhythm guitar gives way to the sharper double-picked line on the same pulse. No crowd call this time. |
| 5.2 Smart Mix | bass · 2 bars | 339.49 → 0.17 | 0:20–0:22 A short drum fill leads from guitar to flute and electric keys. The lighter groove leaves the opening voice exposed. |
| 5.2 Smart DJ | bass · 2 bars · fallback | 339.49 → 0.17 | 0:19–0:22 The last guitar phrase passes under the high flute, then one clear snare and chords. No drifting double hits. |
| 5.3 Smart Mix | bass · 2 bars | 199.44 → 1.64 | 0:19–0:22 The end of the falsetto hangs over scratchy guitar. The new group answers without a second kick. |
| 5.3 Smart DJ | bass · 2 bars · fallback | 199.44 → 1.64 | 0:20–0:23 The choral answer fits into the guitar pocket following Jackson’s held line. Similar to Mix, with a thinner low end until the bass returns. |
| 5.4 Smart Mix | blend · 2 bars | 195.62 → 1.53 | 0:18–0:21 The last group chant lands with a splash. The heavier snare and guitar take its place cleanly. |
| 5.4 Smart DJ | blend · 2 bars · fallback | 195.62 → 1.53 | 0:19–0:21 A clipped shout leads into the guitar stabs and kick. The ascending riff around 0:31 has space. |
| 5.5 Smart Mix | blend · 2 bars | 288.38 → 0.86 | 0:19–0:21 The repeated “yeah” resolves into a quieter guitar pickup and hand percussion. Noticeable dynamic dip before the horns. |
| 5.5 Smart DJ | blend · 2 bars · fallback | 288.38 → 0.86 | 0:19–0:21 The singer finishes her run, the lighter strummed passage builds to an emphatic brass answer. No second lead. |

### Hip-hop classics

| Pair | Transition | Smart Mix | Smart DJ |
| --- | --- | --- | --- |
| 6.1 | Dr. Dre — Still D.R.E. → 50 Cent — In Da Club | ☑ `6.1-mix-v4` | ☑ `6.1-dj-v5` |
| 6.2 | 50 Cent — In Da Club → The Notorious B.I.G. — Hypnotize | ☑ `6.2-mix-v2` | ☑ `6.2-dj-v3` |
| 6.3 | The Notorious B.I.G. — Hypnotize → 2Pac — California Love | ☑ `6.3-mix-v7` | ☑ `6.3-dj-v7` |
| 6.4 | 2Pac — California Love → Snoop Dogg — Gin and Juice | ☑ `6.4-mix-v4` | ☑ `6.4-dj-v4` |
| 6.5 | Snoop Dogg — Gin and Juice → Warren G — Regulate | ☑ `6.5-mix-v12` | ☑ `6.5-dj-v12` |

| Pair and mode | Technique | Exit → entry in seconds | Listening notes |
| --- | --- | --- | --- |
| 6.1 Smart Mix | cut · 0 bars | 241.99 → 0.91 | 0:24–0:26 A clean jump from the high piano figure after the last ad-lib to repeated “go” and a hard snare. |
| 6.1 Smart DJ | cut · 0 bars · fallback | 241.99 → 0.91 | 0:25 The brass and piano stop together, “go” picks up the beat. The snare stays very distinct. |
| 6.2 Smart Mix | handoff · 1 bar | 190.22 → 2.05 | 0:24–0:26 The clipped strings give way to a low ad-lib and high sample. No verse collision. The new rap enters cleanly. |
| 6.2 Smart DJ | echo · 1 bar · fallback | 190.22 → 2.05 | 0:25–0:27 Snare repeats on the delay just behind the incoming ad-libs then clears before the first bar of rap. |
| 6.3 Smart Mix | handoff · 1 bar | 197.22 → 2.50 | 0:23–0:25 “Paid” and the snare land together, then the bending talk-box answers. No half-started chorus. |
| 6.3 Smart DJ | handoff · 1 bar · fallback | 197.22 → 2.50 | 0:24 The short ad-lib and snare have space in front of the new riff. Clear talk-box refrain by 0:35. |
| 6.4 Smart Mix | cut · 0 bars | 259.49 → 0.70 | 0:22 The Inglewood call finishes before the bubbling sample, then chatter and a snare. A pronounced change in texture. |
| 6.4 Smart DJ | echo · 1 bar · fallback | 259.49 → 0.70 | 0:24–0:27 The low spoken call echoes into the liquid sound effect and clears before the next voice takes over. |
| 6.5 Smart Mix | cut · 0 bars | 208.55 → 0.37 | 0:17 The whole last “mind” is there. The new low synth sweep starts directly on its tail, without the distracting buzz. |
| 6.5 Smart DJ | cut · 0 bars · fallback | 208.55 → 0.37 | 0:17 The last word lands, followed by the low sweep and film dialogue. No stray buzzer. |

### Reggaeton

| Pair | Transition | Smart Mix | Smart DJ |
| --- | --- | --- | --- |
| 7.1 | Luis Fonsi — Despacito → Bad Bunny — Callaíta | ☑ `7.1-mix-v5` | ☑ `7.1-dj-v6` |
| 7.2 | Bad Bunny — Callaíta → Daddy Yankee — Con Calma | ☑ `7.2-mix-v5` | ☑ `7.2-dj-v5` |
| 7.3 | Daddy Yankee — Con Calma → Don Omar — Dile | ☑ `7.3-mix-v5` | ☑ `7.3-dj-v5` |
| 7.4 | Don Omar — Dile → Daddy Yankee — Gasolina | ☑ `7.4-mix-v2` | ☑ `7.4-dj-v3` |
| 7.5 | Daddy Yankee — Gasolina → J Balvin — Ginza | ☑ `7.5-mix-v2` | ☑ `7.5-dj-v5` |

| Pair and mode | Technique | Exit → entry in seconds | Listening notes |
| --- | --- | --- | --- |
| 7.1 Smart Mix | handoff · 1 bar | 222.70 → 0.08 | 0:24–0:26 “Apellido” completes before the gulls come up. A slow, airy break before the new verse. |
| 7.1 Smart DJ | handoff · 1 bar · fallback | 222.70 → 0.08 | 0:25–0:27 Clean end of “apellido”, one very short tag pickup then gulls and exposed bass under the new voice. No distracting repeat. |
| 7.2 Smart Mix | handoff · 1 bar | 220.99 → 5.68 | 0:25–0:26 A single “pero” goes straight to the shout and pumping kick. Buzz gone. |
| 7.2 Smart DJ | handoff · 1 bar · fallback | 220.99 → 5.68 | 0:25–0:27 The exposed vocal sets up an immediate kick and high repeated accent. No dead air. |
| 7.3 Smart Mix | handoff · 1 bar | 151.10 → 1.38 | 0:23–0:25 The end of the hook leads to the plucked riff on time. No rap fragment. |
| 7.3 Smart DJ | handoff · 1 bar · fallback | 151.10 → 1.38 | 0:24 Last “girl” finishes over the rim click and guitar. The dry break leaves the syncopation intact. |
| 7.4 Smart Mix | handoff · 1 bar | 190.31 → 0.18 | 0:23–0:25 The final repeated “otra” leads straight to the shouted responses and stuttering synth. Accents remain distinct. |
| 7.4 Smart DJ | echo · 1 bar · fallback | 190.31 → 0.18 | 0:24–0:26 Last vowel bounces once behind the synth, then the group calls lock in. The snare lead-in feels continuous. |
| 7.5 Smart Mix | handoff · 1 bar | 187.68 → 0.26 | 0:23–0:26 The descending effect and hollow tuned percussion sound like one fill. Clear lead after the tag. |
| 7.5 Smart DJ | handoff · 1 bar · fallback | 187.68 → 0.26 | 0:23–0:25 The sliding synth melts into the hollow syncopated notes. The next tag is clear. |

### Drum & bass

| Pair | Transition | Smart Mix | Smart DJ |
| --- | --- | --- | --- |
| 8.1 | Chase & Status — Baddadan → Sub Focus — Rock It | ☑ `8.1-mix-v11` | ☑ `8.1-dj-v11` |
| 8.2 | Sub Focus — Rock It → Wilkinson — Afterglow | ☑ `8.2-mix-v11` | ☑ `8.2-dj-v4` |
| 8.3 | Wilkinson — Afterglow → Netsky — Come Alive | ☑ `8.3-mix-v4` | ☑ `8.3-dj-v4` |
| 8.4 | Netsky — Come Alive → Pendulum — Watercolour | ☑ `8.4-mix-v2` | ☑ `8.4-dj-v3` |
| 8.5 | Pendulum — Watercolour → Sigma — Nobody to Love | ☑ `8.5-mix-v11` | ☑ `8.5-dj-v3` |

| Pair and mode | Technique | Exit → entry in seconds | Listening notes |
| --- | --- | --- | --- |
| 8.1 Smart Mix | handoff · 1 bar | 200.39 → 0.21 | 0:12–0:13 The drum roll runs into the first guitar strike. It feels like a defined break after the vocal now. |
| 8.1 Smart DJ | cut · 0 bars · fallback | 200.39 → 41.58 | 0:12–0:16 Immediate driving guitar and single kick pattern, then the pitched chopped hook. More momentum than the sparse intro. |
| 8.2 Smart Mix | handoff · 1 bar | 254.02 → 0.11 | 0:13 The last snare lands with the piano, leaving a clear quiet passage. Big change in energy, smoother attack. |
| 8.2 Smart DJ | echo · 1 bar · fallback | 254.02 → 0.11 | 0:12–0:15 The echo stretches a single snare roll into the piano. Soft bridge, no competing breaks. |
| 8.3 Smart Mix | handoff · 1 bar | 202.87 → 19.26 | 0:12–0:15 A sustained “oh” releases to two plucked notes and a rising snare into the straight groove. The new break is tight. |
| 8.3 Smart DJ | handoff · 1 bar · fallback | 202.87 → 19.26 | 0:13–0:16 The vocal trails into the plucked accent and one snare fill. Clean drop, no doubled kick. |
| 8.4 Smart Mix | handoff · 1 bar | 230.13 → 11.08 | 0:13–0:16 The distorted hook resolves to a sustained orchestral sound with the same high note. Smooth deceleration. |
| 8.4 Smart DJ | handoff · 1 bar · fallback | 230.13 → 11.08 | 0:13–0:17 Strings swell out of the big drum hit. No overlapping bass or voice. |
| 8.5 Smart Mix | handoff · 1 bar | 286.95 → 1.23 | 0:13 The synth resolves with a cymbal under the first piano notes. Voice at 0:23 is clear. |
| 8.5 Smart DJ | echo · 1 bar · fallback | 286.95 → 1.23 | 0:12–0:14 A short, receding drum stutter leads directly into the first piano chords. Good contrast before the exposed vocal. |

## Earlier takes and retests

Each row refers to an earlier file. The last column links it to the final listen for that boundary. A rejected recording invalidates the earlier musical verdict even if the blend sounded good.

| Earlier capture | Decision | Heard in this take | Change and final take |
| --- | --- | --- | --- |
| `1.1-mix-v4` | revise | 0:19 Hook starts again and fades mid-line into the chopped guitar. Give the riff two beats more space. | exit 270.34 s → `1.1-mix-v6` |
| `1.1-dj-v3` | revise | 0:18–0:21 The answering “Lady” starts again and fades into the guitar riff. Use longer master and exit before this line. | replace Lady (Hear Me Tonight), exchange with loop / 8 bars, exit 266.53 s → `1.1-dj-v10` |
| `1.1-dj-v4` | revise | 0:19–0:20 The extra Lady is cut short just before the two high guitar stabs. Move earlier. | exchange with loop / 8 bars, exit 266.53 s → `1.1-dj-v10` |
| `1.1-dj-v8` | revise | 0:23–0:24 The guitar swallows the second half of the next male line. Move the stem exchange two bars earlier. | exit 266.53 s → `1.1-dj-v10` |
| `1.2-dj-v3` | superseded | 0:20 The bright horn sample grows over the retreating guitar, with a clear break before the sung title. Clean full-mix fallback. | exchange / 8 bars, exit 371.1 s, entry 0.13 s → `1.2-dj-v8` |
| `1.3-dj-v3` | superseded | 0:18–0:21 The vocoder repeats on the delay and trails into a thin string sample. New lead stands alone by 0:27. | drums / 2 bars, exit 298.16 s, entry 8.98 s → `1.3-dj-v12` |
| `1.3-dj-v4` | superseded | 0:21 The filtered end of the refrain flows into the strings without extra echo. Clean entrance on the next line. | drums / 2 bars, exit 298.16 s, entry 8.98 s → `1.3-dj-v12` |
| `1.3-dj-v8` | revise | 0:20 The outgoing vocoder thins halfway through “celebrate”. Delay the drum swap a little. | exit 298.16 s → `1.3-dj-v12` |
| `1.4-mix-v4` | rejected remix | 0:17–0:20 A high sustained note bridges to a dry plunky bass. The hats line up under the last note. | replace Groovejet (If This Ain’t Love), entry 0.34 s → `1.4-mix-v13` |
| `1.4-dj-v3` | rejected remix | 0:16–0:20 A sustained high note echoes and the dry syncopated bass arrives cleanly. The new verse waits until 0:34. | replace Groovejet (If This Ain’t Love), bass / 4 bars, entry 0.34 s → `1.4-dj-v13` |
| `1.4-dj-v4` | rejected remix | 0:19–0:21 The high string falls away on the bass pickup. The sparse groove leaves the first verse at 0:31 unobstructed. | replace Groovejet (If This Ain’t Love), entry 0.34 s → `1.4-dj-v13` |
| `1.4-dj-v8` | rejected remix | 0:16–0:19 Strong kick under the high held note, then a cleanly separated bass riff. First female line comes in alone around 0:31. | replace Groovejet (If This Ain’t Love), bass / 4 bars, exit 221.34 s, entry 0.34 s → `1.4-dj-v13` |
| `1.5-mix-v4` | rejected remix | 0:22–0:25 The sung question finishes on soft backing echoes over a snare roll. Full kick comes straight through. | replace Groovejet (If This Ain’t Love), exit 207.19 s → `1.5-mix-v13` |
| `1.5-dj-v3` | rejected remix | 0:18–0:24 A truncated vocal question gives way to sparse dry claps with a steep energy drop. Bring the record in further along. | replace Groovejet (If This Ain’t Love), blend / 4 bars, exit 207.19 s, entry 38.77 s → `1.5-dj-v13` |
| `1.5-dj-v4` | rejected remix | 0:22 The whole question resolves now and the new bass has enough weight. Snare fill into the cymbal is crisp. | replace Groovejet (If This Ain’t Love), exit 207.19 s → `1.5-dj-v13` |
| `1.5-dj-v8` | rejected remix | 0:21–0:24 The hook resolves as the percussion gets brighter and the new bass comes through the fill. Crisp groove after the change. | replace Groovejet (If This Ain’t Love), exit 207.19 s → `1.5-dj-v13` |
| `2.1-mix-v2` | revise | 0:20–0:22 The end of the male line meets a louder sustained female line. The percussion disappears under the piano. Use an earlier instrumental entry. | entry 1.15 s → `2.1-mix-v4` |
| `2.3-mix-v2` | revise | 0:21–0:22 The female hook is still going as the low male verse comes in. Move Gorgon City earlier in its intro. | entry 6.11 s → `2.3-mix-v4` |
| `2.3-dj-v3` | revise | 0:22 Male verse and female chorus sing across one another for a beat. Earlier instrumental entry. | entry 6.11 s → `2.3-dj-v4` |
| `2.5-mix-v2` | revise | 0:20–0:22 Two different vocal rhythms collide and the first half of One Kiss is buried. Start on the instrumental. | entry 7.81 s → `2.5-mix-v4` |
| `2.5-dj-v3` | revise | 0:21 A second lyric appears mid-sentence under the first. Use the clean keyboard phrase instead. | entry 7.81 s → `2.5-dj-v4` |
| `3.1-dj-v3` | superseded | 0:20–0:25 Resonant synth stabs above the new percussion then the low pulse changes. Clear vocal and drop at 0:30. Prefer the longer entrance to the shorter Mix version. | exchange with loop / 8 bars, entry 22.76 s → `3.1-dj-v14` |
| `3.1-dj-v4` | comparison | 0:24–0:30 The metallic clave and kick take over cleanly then a roll into the title. Compare a repeated percussion phrase. | exchange with loop / 8 bars, entry 22.76 s → `3.1-dj-v14` |
| `3.1-dj-v5` | superseded | 0:17–0:24 The choppy synth and hi-hat build together over one kick. The figure repeats at 0:24 without a click, grows into a thicker pulsing bass, then drops away behind the rolling synth. Stronger low end than v3. | repeat with final recording and cues → `3.1-dj-v14` |
| `3.2-dj-v3` | revise | 0:20–0:24 The bass line is clean but loses its kick. The singer starts on the second phrase and the first line is missing. Delay the melody with a four-bar loop or shorten the transition. | vocals / 2 bars → `3.2-dj-v5` |
| `3.2-dj-v4` | revise | 0:20–0:25 Beat thins abruptly, vocals arrive partway into the verse. Shorten to two bars. | vocals / 2 bars → `3.2-dj-v5` |
| `4.1-mix-v2` | revise | 0:18–0:20 Gaga begins one more “just” and drops out mid-hook. Dua’s piano and breath come through clearly. Back up a beat. | exit 225.52 s → `4.1-mix-v4` |
| `4.1-dj-v3` | revise | 0:19 Echo catches an extra “just” over Dua’s pickup. Move the exit earlier. | handoff / 1 bars, exit 225.52 s → `4.1-dj-v5` |
| `4.1-dj-v4` | comparison | 0:18–0:20 Echo catches the high “dance” behind the piano. Test a dry change to leave more space. | handoff / 1 bars → `4.1-dj-v5` |
| `4.3-dj-v3` | superseded | 0:17–0:20 A brief wash of repeated backing vocals bridges to the clipped synth pattern. It clears well before Rihanna’s lead. | handoff / 1 bars → `4.3-dj-v5` |
| `4.4-mix-before` | revise | 0:24–0:28 Two leads compete as the verse starts over the repeated refrain. Shorten the filter blend. | handoff / 1 bars, exit 193.37 s → `4.4-mix-v2` |
| `4.4-mix-test` | revise | 0:17 Rihanna starts a line and is cut off after two words. End one bar sooner. | exit 193.37 s → `4.4-mix-v2` |
| `4.4-dj-v3` | superseded | 0:17–0:20 Short syncopated echo of the bouncy synth dissolves into the thin pulsing intro. The verse at 0:26 is unobstructed. | repeat with final recording and cues → `4.4-dj-v14` |
| `4.5-mix-before` | failed | 0:00–0:15 Silent pre-roll. 0:24 Gaga comes through under the repeated moon line. Flush worklet messages and protect the end of the chorus. | handoff / 1 bars, exit 223.24 s, flush worklet messages → `4.5-mix-v4` |
| `4.5-mix-test` | revise | 0:17 The belted note breaks into the first boom and drops out. Pre-roll now intact. Move to the end of the hook. | exit 223.24 s → `4.5-mix-v4` |
| `4.5-mix-v2` | revise | 0:18 Sustained vowel still cuts off sharply and the next track is very quiet before Gaga comes in at 0:20. Use the actual ending. | exit 223.24 s → `4.5-mix-v4` |
| `5.1-mix-v2` | failed | 0:18 Abrupt jump to exposed guitar, then a crowd call at 0:35. Reject the live recording. | replace He’s the Greatest Dancer, bass / 2 bars, entry 2.29 s → `5.1-mix-v4` |
| `5.1-dj-v3` | failed | 0:20–0:23 Echo trails over guitar. 0:37 A concert call to the audience confirms the wrong performance. Replace the recording. | replace He’s the Greatest Dancer, bass / 2 bars, entry 2.29 s → `5.1-dj-v4` |
| `5.2-mix-v2` | failed | 0:13–0:20 Stage call, guitar then a suddenly dry drum fill. Wrong live source. | replace He’s the Greatest Dancer, bass / 2 bars, exit 339.49 s → `5.2-mix-v4` |
| `5.2-dj-v3` | failed | 0:13 A stage call to the girls, 0:21 a shriek on repeat over the drum fill. Live take rejected. | replace He’s the Greatest Dancer, bass / 2 bars, exit 339.49 s → `5.2-dj-v4` |
| `5.4-mix-v2` | revise | 0:17 A sudden change from the chanted hook to bare bass and heavy snare. Recheck version and timing. | replace Hot Stuff, blend / 2 bars, entry 1.53 s → `5.4-mix-v4` |
| `5.4-dj-v3` | revise | 0:19–0:21 The repeated last syllable hangs over a noticeably heavier, slower opening beat. Try the longer studio master. | replace Hot Stuff, blend / 2 bars, entry 1.53 s → `5.4-dj-v4` |
| `5.5-mix-v2` | revise | 0:24 The guitar solo gets cut midway into light plucked notes. Try later in the longer version. | replace Hot Stuff, blend / 2 bars, exit 288.38 s → `5.5-mix-v4` |
| `5.5-dj-v3` | revise | 0:26–0:30 A loud trail of distorted lead guitar obscures the soft intro. Change the master and exit. | replace Hot Stuff, blend / 2 bars, exit 288.38 s → `5.5-dj-v4` |
| `6.1-mix-v2` | comparison | 0:24 A long exposed piano riff gives way to the clap and “go”. Changed source and shortened outro. | replace Still D.R.E., cut / 0 bars, exit 241.99 s → `6.1-mix-v4` |
| `6.1-dj-v3` | comparison | 0:23–0:25 A phasing roll breaks up the long high piano outro. Test the explicit studio master. | replace Still D.R.E., cut / 0 bars, exit 241.99 s → `6.1-dj-v5` |
| `6.1-dj-v4` | comparison | 0:27 The echo thickens and swirls over the opening clap. Prefer the dry cut. | cut / 0 bars → `6.1-dj-v5` |
| `6.3-mix-v2` | revise | 0:24 The singer is cut off halfway through the title. Move back to the end of the previous full hook. | exit 197.22 s → `6.3-mix-v7` |
| `6.3-mix-v5` | revise | 0:24 The horns cut in after “guess that's why”. Give the end of the hook another beat and a half. | exit 197.22 s → `6.3-mix-v7` |
| `6.3-mix-v6` | revise | 0:23–0:24 The answer is clearer but the last “paid” is clipped by the horns. Add half a second. | exit 197.22 s → `6.3-mix-v7` |
| `6.3-dj-v3` | revise | 0:23–0:25 Chopped echo of the unfinished hook over the horns. Move to the full phrase. | handoff / 1 bars, exit 197.22 s → `6.3-dj-v7` |
| `6.3-dj-v5` | revise | 0:24 No echo, but the end of the line is still missing over the horns. Move later. | exit 197.22 s → `6.3-dj-v7` |
| `6.3-dj-v6` | revise | 0:24 The little interjection masks the last syllable. Leave another half second. | exit 197.22 s → `6.3-dj-v7` |
| `6.4-mix-v2` | comparison | 0:22 Jump from talk-box accents to a rapid bubbling effect. Test new Gin and Juice source. | replace Gin and Juice, entry 0.7 s → `6.4-mix-v4` |
| `6.4-dj-v3` | comparison | 0:25 Liquid sounds and the repeated “good” run together. Substitute the explicit recording. | replace Gin and Juice, entry 0.7 s → `6.4-dj-v4` |
| `6.5-mix-v2` | revise | 0:17 A new pass through the chorus starts and cuts off. Use the later ending on the explicit version. | replace Gin and Juice, exit 208.55 s → `6.5-mix-v12` |
| `6.5-mix-v4` | revise | 0:17 The “money” line cuts off before the last “mind”. Keep another second. | exit 208.55 s → `6.5-mix-v12` |
| `6.5-mix-v9` | revise | 0:17 The spoken end is intact but a short buzzer pokes out before the synth. Shave a quarter second. | exit 208.55 s → `6.5-mix-v12` |
| `6.5-mix-v10` | revise | 0:17 Tiny tail of the buzz still comes through just before the keys. Trim another tenth. | exit 208.55 s → `6.5-mix-v12` |
| `6.5-dj-v3` | revise | 0:19 A partial sentence repeats over the incoming sweep. Try the original explicit ending. | replace Gin and Juice, cut / 0 bars, exit 208.55 s → `6.5-dj-v12` |
| `6.5-dj-v4` | revise | 0:18–0:20 Loud buzzer and echoed sibilant over low piano. Exit before it without delay. | cut / 0 bars, exit 208.55 s → `6.5-dj-v12` |
| `6.5-dj-v5` | revise | 0:17–0:18 Abrupt change to a low synth during the final line. Move the cut to its end. | exit 208.55 s → `6.5-dj-v12` |
| `6.5-dj-v9` | revise | 0:17 A coarse scrape interrupts the last ad-lib. Back up just before it. | exit 208.55 s → `6.5-dj-v12` |
| `6.5-dj-v10` | revise | 0:17 End of the last spoken word is clear, with a short raspy sound immediately behind it. Trim slightly. | exit 208.55 s → `6.5-dj-v12` |
| `7.1-mix-v2` | revise | 0:25 The last Spanish line ends mid-word, replaced by seagulls. Keep the whole last line. | exit 222.7 s → `7.1-mix-v5` |
| `7.1-dj-v3` | revise | 0:25–0:27 Several partial syllables repeat over the gulls. Finish the closing cadence first. | handoff / 1 bars, exit 222.7 s → `7.1-dj-v6` |
| `7.1-dj-v5` | revise | 0:25–0:27 The whole last line is clear, but the chopped DJ tag repeats over the gulls. Drop the delay. | handoff / 1 bars → `7.1-dj-v6` |
| `7.2-mix-v2` | revise | 0:26–0:31 A low buzz instead of a beat, then a click and a sudden kick. Bypass the video lead-in. | entry 5.68 s → `7.2-mix-v5` |
| `7.2-dj-v3` | revise | 0:26–0:32 The vocal echo fades to a hum before the drums. Cue the drums directly. | handoff / 1 bars, entry 5.68 s → `7.2-dj-v5` |
| `7.3-mix-v2` | revise | 0:24 Snow’s fast verse breaks mid-word over the guitar pickup. Exit after the hook. | exit 151.1 s → `7.3-mix-v5` |
| `7.3-dj-v3` | revise | 0:24 A repeated fragment of the rap distracts from the plucked intro. Back up two bars. | handoff / 1 bars, exit 151.1 s → `7.3-dj-v5` |
| `7.5-dj-v3` | superseded | 0:23–0:26 The rolling echo extends the drums across the bubbling percussion, well clear of the tag and first verse. | handoff / 1 bars → `7.5-dj-v5` |
| `8.1-mix-v2` | revise | 0:12 Quite a jump from the rolling drums to the isolated distorted guitar. Soften the attack. | handoff / 1 bars → `8.1-mix-v11` |
| `8.1-dj-v3` | comparison | 0:13 The beat echoes out into widely spaced guitar hits and long gaps. Try going straight to the drop. | cut / 0 bars, entry 41.58 s → `8.1-dj-v11` |
| `8.1-dj-v5` | revise | 0:12–0:20 The call resolves to a guitar stab but long spaces drain the energy. Try the drop. | entry 41.58 s → `8.1-dj-v11` |
| `8.2-mix-v2` | failed | 0:12–0:35 Sudden stop for resonant solo piano, a breath then a low solitary voice. Acoustic recording rejected. | replace Afterglow, handoff / 1 bars, entry 0.11 s → `8.2-mix-v11` |
| `8.2-mix-v4` | revise | 0:12 Loud break abruptly cut to a quiet piano. Give the chord a pickup. | handoff / 1 bars → `8.2-mix-v11` |
| `8.2-dj-v3` | failed | 0:13–0:37 Delay dissolves to a long solo piano intro before the intimate acoustic vocal. Wrong version. | replace Afterglow, entry 0.11 s → `8.2-dj-v4` |
| `8.3-mix-v2` | failed | 0:26 Swelling strings cut off abruptly before the snare roll. Wrong acoustic performance. | replace Afterglow, handoff / 1 bars, exit 202.87 s → `8.3-mix-v4` |
| `8.3-dj-v3` | failed | 0:27–0:31 A choir and strings echo over the plucked notes. This is the orchestral performance. | replace Afterglow, handoff / 1 bars, exit 202.87 s → `8.3-dj-v4` |
| `8.5-mix-v2` | revise | 0:12 The busy synth line cuts suddenly to the first piano chord. Try a shorter fade across the change. | handoff / 1 bars → `8.5-mix-v11` |
