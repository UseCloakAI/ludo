# DJ mode handoff (keep current)

Shipped: 0.7.0-alpha (DJ mode), 0.7.1-alpha (sound fix), 0.8.0-alpha (auto transitions, AI planner, analysis
rewrite; branch claude/encore-dj-brain), 0.8.1-alpha (Codex review fixes on #73: spinback/brake cancel, stem loudness, mashup render gain, cached AI markers; ANALYSIS_VERSION 5). Plan: tools/encore/DJ-PLAN.md.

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
  (echo, spinback, brake), key match/leave, glide. checkPlan() validates/normalises any plan (presets, rules, AI);
  compilePlan() turns it into lanes with two guards (incoming deck back to neutral, outgoing silent by the end).
  9 types: blend, bass, vocals, drums, filter, echo, cut, spin (reversed copy through the deck channel), brake.
  planTransition() is the rule planner (vocals, intro, energy, tempo gap, key clash). Recorded transitions still
  run the old lane format.
- AI planner (dj/brain.js): Cloak 'smart' model through the existing gateway (app 'encore', no Worker change),
  one call per song pair, cached in localStorage (encore_dj_plans_v1, 80 pairs), checked by checkPlan + bars in
  range + key move within the cap. Never waited on: choosePlan() uses it only when it's back and meant for about
  this spot, else rules. Its mix-out/in bars show as markers unless the user dragged their own.
- Screen (dj/view.js): Transition now (Smart = next phrase if within 4 bars, else next 4-bar line; Shift = next
  bar; press again before it starts = cancel), "Mix at the end" per deck, draggable mix-in/out markers on the
  overview (saved per song), planned region on the waveform, reason line, settings for AI and loudness.

## Tested (headless Chromium, synthetic songs, real audio measured at each deck and the master)
- All 9 types: no gaps (min master level -23 to -47 dB, never silent), limiter at most 3.7 dB, click count no
  higher than each song alone; Transition now countdown/cancel/Shift; end-of-song start lands exactly on the
  marker; tempo glide steps 0.04%; beat following on a drifting song; AI plan checker refuses bad types, lengths,
  targets and bars. Scripts: /tmp/hb/t20.mjs, t21, t23 (not in the repo).

## Not checked
- A live call to Cloak's model (the gateway isn't reachable from the build sandbox), real songs, real speakers,
  MIDI hardware, Safari/Firefox. Mashup render beat lane can still peak above 1 (no limiter in split mode).
