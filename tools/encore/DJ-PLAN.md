# Encore DJ mode: plan

Goal: a working DJ is impressed, a first-timer makes a good mix in a minute. One engine, two faces (Simple, Pro).
Branch `claude/encore-dj-mode`. Weston (Dec 20): no beta; once DJ mode is done it ships to main as one Encore
update together with the design thread's held branch (now playing bar redesign + highlight fix).
Progress and what's left: `tools/encore/DJ-HANDOFF.md`.

## What already exists (reused, not rebuilt)
- `player.js` (EncorePlayer): one AudioContext, decode + LRU cache (`_decodeAudioUrl`), stems from Cloak Brain only
  (`stem-store.js` → `api.splitSong` → Demucs MP3 stems, remembered per recording). DJ mode borrows the context
  and the decode cache, and pauses the normal player while it plays.
- Library entries (`entry.active` = song: `audio {url, sha256, durationSec}`, `stems [{id, role, url}]`), playlists
  (`collections.js`), Up next, preferred versions. BPM/key in the header are AI metadata (`entry.target.bpm/key`),
  not measured: DJ mode measures its own and uses the metadata only as a tie-break.
- Design system: `system.css` tokens, `motion.js` springs, rules in `DESIGN.md`.

## Engine (`apps/encore/dj/`)
- **Time-stretch / pitch: Signalsmith Stretch** (`stretch.js`, vendored 1.3.2 WASM + AudioWorklet, **MIT**, fine
  for a closed product). Rubber Band is GPL/commercial and SoundTouch is LGPL, so both were ruled out. One stretch
  node per deck plays all of that deck's stems as one multichannel buffer (stems stay sample-locked), with rate,
  semitones, formant compensation (natural vocals when shifted), loops and seeks done inside the worklet. Audio
  never runs on the main thread.
- **Deck**: stretch node → channel splitter → per-stem gain (vol/mute/solo) → trim → 3-band EQ (kill) → filter
  (one knob, low-pass left, high-pass right) → FX insert → channel fader → crossfader → master; pre-fader cue tap.
  Position is computed from our own schedule of rate segments, so sync never drifts; the worklet's reported time is
  only used to check.
- **Analysis** (`analyze.js` in a worker): onset envelope → tempo (autocorrelation + fold search to 0.005 BPM, snap
  to whole BPMs), beat grid, downbeat (kick + chord-change), 8-bar phrases from energy, key (Sha'ath KeyFinder
  profiles on peak-picked chroma, bass weighted), three-band waveform, suggested mix-in / mix-out. Drums stem drives
  the beat when there is one, bass + other drive the key. Cached in IndexedDB per audio hash.
- **Master + match**: master deck (or manual BPM/key). The other deck glides to the master tempo over N beats (rate
  segments, not a jump) and shifts to the nearest compatible key on the Camelot wheel (same, ±1, relative), capped
  at ±3 semitones with a warning past it. Half/double time handled. Readout: green/amber/red + semitones moved.
- **Sync**: phase-locked to the master's grid at downbeat/phrase level; nudge and grid edit (shift, ×2, ÷2, tap).
- **Mashup**: instrumental (drums/bass/other) from one song + vocals from another, the vocal deck warped and pitched
  to the master, phrase-aligned so the vocal lands on a downbeat; slide by bars, loop sections. Saved as a recipe
  (sources, stems, offsets, tempo, key, FX) into the library, playable from playlists. Render to file if cheap
  (OfflineAudioContext + stretch node).
- **Transitions**: crossfader curves (smooth, constant power, cut). Beat-aware presets, 4/8/16/32 beats: blend (bass
  swap), echo out, filter sweep, cut on the downbeat, brake/backspin, vocal handoff, stem swap. Recorded user
  transitions are automation lanes saved and replayed the same way.
- **Auto DJ**: a playlist plays as one continuous mix: per gap, a transition picked from BPM/key/energy (or chosen),
  mix points from phrases, editable on a small timeline. Harmonic order button (non-destructive, undoable).
- **FX**: echo, reverb, filter, flanger, phaser, gate/stutter; beat-synced, wet/dry, click-free (every gain move is
  a short ramp).

## UI
- **Simple**: two songs, Mix, pick a transition. Auto-sync and auto-key on. Plain words.
- **Pro**: everything above, keyboard shortcuts for all of it (sheet on `?`), scrolling waveforms stacked and aligned
  with grid and phrase marks, hot cues 1-8, loops, beat jump.
- **Phone**: Simple first: one deck at a time (swipe), big crossfader. Pro on tablet and desktop.
- Design: DESIGN.md tokens, amber only for playheads/live. No dark bands over the art tint; nothing jumps.

## Stages
1. Plan, stretch vendored, analyzer + tests (synthetic tracks; real songs can't be fetched from this sandbox).
2. Engine: decks, mixer, EQ/filter/stems, loops/cues, master tempo + key match, sync.
3. DJ view: Simple + Pro, waveforms, shortcuts sheet, phone layout.
4. Mashups + recipes in the library and playlists.
5. Transitions + recording.
6. Auto DJ for playlists + harmonic order.
7. FX polish. Stretch: Web MIDI learn, headphone cue on a second output (`setSinkId`), render to file.
8. Merge the design thread's branch in, one version bump (0.7.0-alpha), merge to main, build + deploy, report.

## Honest limits
- Stretch latency: mixer controls (faders, EQ, filter, crossfader, FX) answer at once; play/cue/jumps go through the
  stretcher and land ~one block later (it compensates for its own latency where it can be scheduled ahead).
- Memory: stems are big. Phones load stems as mono to halve it.
- Key detection is right on most songs but can confuse a key with its relative or fourth; the deck's key readout
  can be changed by hand.
