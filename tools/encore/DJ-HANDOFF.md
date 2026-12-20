# DJ mode handoff (keep current)

Branch: claude/encore-dj-mode. Plan: tools/encore/DJ-PLAN.md. Ships as Encore 0.7.0-alpha together with the
design thread's held branch claude/encore-no-highlight (#70), merged in here.

## Done
- Engine (dj/engine.js): decks on Signalsmith Stretch (dj/stretch.js, MIT), schedule model (no drift: 4 min test
  0.00000 beat error), sync with phase-corrected glides, Camelot key matching (dj/keys.js) with cap, loops, hot cues,
  quantized jumps, LR4 3-band isolator EQ, filter, trim, stems, crossfader curves, cue bus, split outputs for render.
- Analyzer (dj/analyze.js + worker): tempo/grid/downbeat/phrases/key/waveform/mix points, IndexedDB cache.
  Synthetic tests: tempo exact, grid within 5 ms. Key: listed key wins when it's a close neighbour.
- FX (dj/fx.js), transitions + recorder (dj/transitions.js), Auto DJ (dj/autodj.js), mashups + offline render
  (dj/mashup.js), screen (dj/view.js, dj/ui.js, dj/dj.css), Encore hooks in app.js (DJ button, Mix it on playlists,
  Mix in DJ / Edit in DJ row menu items, mashup library entries rendered on first play).
- Tested in headless Chromium (npm @sparticuz/chromium + puppeteer-core; playwright's CDN is blocked here) with
  synthetic songs: load, sync, mix, all presets, Auto DJ over a playlist, mashup build/save/library playback,
  keyboard, phone layout, Space/Esc not leaking to the player.

## Not checked
- Real songs (Encore's server isn't reachable from the build sandbox), real speakers/headphones, MIDI hardware,
  Safari/Firefox (offline render of the worklet verified in Chromium only).
