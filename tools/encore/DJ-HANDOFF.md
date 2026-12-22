# DJ mode handoff (keep current)

Shipped: 0.7.0-alpha (DJ mode), 0.7.1-alpha (sound fix), 0.8.0-alpha (auto transitions, smart planner, analysis
rewrite; branch claude/encore-dj-brain), 0.8.1-alpha (Codex review fixes on #73: spinback/brake cancel, stem loudness, mashup render gain, cached smart markers; ANALYSIS_VERSION 5). Plan: tools/encore/DJ-PLAN.md.

## How it fits together
- Engine (dj/engine.js): decks on Signalsmith Stretch (dj/stretch.js, MIT, one patch marked "Encore patch":
  upstream applied any change scheduled ahead at once, which broke glides, brakes and delayed starts/stops). Our
  own schedule model gives positions. Beat maps: songs with a live drummer carry every beat's time
  (analysis.beats); Deck.beatIndex/beatPos/barPos use it, and engine.followBeats() nudges a synced deck (max 2%)
  to stay on the master's beats (drifting test song: 97 ms → 1 ms mean phase error). Loudness match: autoG per
  deck from analysis.loud to -13 dBFS (clamped -9..+4.5 dB), off in renders.
- Analyzer (dj/analyze.js, ANALYSIS_VERSION 4): tempo by comb scan with kick-band octave check + hint, Ellis DP
  beat tracker for drift, key with bass-note weighting (confidence softened), per-phrase energy + vocal presence
  (from the vocal stem), mix-in/out, intro/outro bars, loudness. 12 synthetic songs: tempo, key, downbeat 12/12,
  grid error 5.6 ms mean. Real songs untested.
- Transitions (dj/transitions.js): a plan = type, beats, inEnters, inStart, moves [deck,target,at,to,over], fx
  (echo, spinback, brake), key match/leave, glide. checkPlan() validates/normalises any plan (presets, rules, smart);
  compilePlan() turns it into lanes with two guards (incoming deck back to neutral, outgoing silent by the end).
  9 types: blend, bass, vocals, drums, filter, echo, cut, spin (reversed copy through the deck channel), brake.
  planTransition() is the rule planner (vocals, intro, energy, tempo gap, key clash). Recorded transitions still
  run the old lane format.
- smart planner (dj/brain.js): Cloak 'smart' model through the existing gateway (app 'encore', no Worker change),
  one call per song pair, cached in localStorage (encore_dj_plans_v1, 80 pairs), checked by checkPlan + bars in
  range + key move within the cap. Never waited on: choosePlan() uses it only when it's back and meant for about
  this spot, else rules. Its mix-out/in bars show as markers unless the user dragged their own.
- Queue (app.js and queue-mix.js) runs Smart Mix on background decks. Queue edits replace pending
  picks, with edits during a transition applied after the incoming track takes over. Search adds
  recordings in the background. Suggestions use recent queue entries and fall back to local tracks and sets.
- The queue page (app.js renderUpNext) keeps its rows and updates them in place. `tp` in app.js is what's audible,
  the player or the mix; the now playing page and mini bar read and move the song through it. The player loads the
  mix's song silently (showMixSong), so its waveform and lyrics show and Smart Mix off carries on from the same spot
  (leaveMix). Songs the mix found that aren't in the library live in `guests` until the + saves them.
- DJ mode (dj/view.js) takes over the current position and loads the next deck when available.
  The user chooses transitions, cues and effects. The queue planner stops on takeover.

## Tested (headless Chromium, synthetic songs, real audio measured at each deck and the master)
- All 9 types: no gaps (min master level -23 to -47 dB, never silent), limiter at most 3.7 dB, click count no
  higher than each song alone; Transition now countdown/cancel/Shift; end-of-song start lands exactly on the
  marker; tempo glide steps 0.04%; beat following on a drifting song; smart plan checker refuses bad types, lengths,
  targets and bars. Scripts: /tmp/hb/t20.mjs, t21, t23 (not in the repo).

## Not checked
- A live call to Cloak's model (the gateway isn't reachable from the build sandbox), real songs, real speakers,
  MIDI hardware, Safari/Firefox. Mashup render beat lane can still peak above 1 (no limiter in split mode).

## Web mix

Start Smart Mix from the queue or a saved playlist. Web picks stay in the session.
The seed or selected set guides discovery.

- `dj/discovery.js` searches Cloak for both similar tracks and genre playlists. The fast model extracts
  candidates. Require the artist and title in a single result, rank for key, tempo and artist variety,
  and try up to three through Encore search. Check recording identity and genre before decoding. Check
  the measured tempo, confident key clashes and remaining music before loading the idle deck.
- `dj/autodj.js` asks for one track ahead. A failed search gets one different query pair after 65 seconds
  if the mix point is far enough away. A late preload uses the next bar and shortens the blend to fit.
  If no track is available in time, the song can end before the next recording is ready.
- Run `node --test tools/encore/dj.test.mjs`. Chromium checks used local MP3s with fixture search responses
  for 16-beat and late 4-beat handoffs. Live Cloak discovery was checked separately with One More Time.
  No live recording download or speaker listening test was part of that check.

### Listening pass

Captured Chromium's post-limiter output and auditioned the recordings in both directions for the
loading/pause pair and SoundHelix examples 1/2 and 2/4. Tested rule plans with no manual mix points.
The blend lets the percussion ride while the mids trade over two beats. Bass swap trades leads near
the downbeat. Smart Mix aligns a quiet intro's first strong section with the bass handoff when possible.
For SoundHelix 2 into 4 the new entry is 20.78 s and for 2 into 1 it is 7.84 s. The model planner and
user cues keep their own timings. Source recordings from https://www.soundhelix.com/audio-examples
remain outside the app.

### Built-in Smart Mix sets

Open Queue, expand a set to inspect its songs or press Play to start. The track list in
`dj/sets.js` supplies a starting order and approximate tempos for browsing. The recording
determines each transition. All of a set's tracks are searched when it starts (queue-mix.js findAll, two at a
time, waiting out the search limit), using saved audio first, then Encore search. A result whose title or upload
name says live, remix, unplugged and so on is passed over and searched again without it. The next recording must pass the measured mixability check. After the
curated list, Web Mix continues using the set genre. These sets do not edit saved playlists.
