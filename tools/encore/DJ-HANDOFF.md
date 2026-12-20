# DJ mode handoff (keep current)

Branch: claude/encore-dj-mode. Plan: tools/encore/DJ-PLAN.md.

## Done
- Stage 1: Signalsmith Stretch 1.3.2 vendored at apps/encore/dj/stretch.mjs (MIT). Analyzer apps/encore/dj/analyze.js
  + analyze-worker.js. Synthetic tests (5 tracks, 87-174 BPM): tempo exact, grid within 5 ms, downbeats right except
  half-time ambiguity; key right on 2/5 synthetic, others a fourth/relative away (synthetic chords are ambiguous).
  Real tracks can't be fetched from the build sandbox (ludo.usecloak.org blocked by its proxy).

## Left
- Stages 2-8 of the plan.
