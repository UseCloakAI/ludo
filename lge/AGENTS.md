# LGE development

Target 60 FPS on Chromebooks with a minimum of 30 FPS for the whole game. Preserve fixed-step stability, avoid per-tick allocations and measure performance when changing physics. Keep expensive systems optional. Run the standalone tests and vehicle benchmark described in README.md. Distinguish simulation timing from measured device FPS.

## Online check (every feature)

**Every new feature needs an online check before it's done. Online may need to be updated too.** Vela Keys Online runs this same game on a server; [docs/adding-content.md](../docs/adding-content.md) sorts changes into "works automatically", "needs a sync declaration" and "needs real online work", with a short checklist to run every time.
- Say the online impact in the commit or PR: `Online impact: automatic`, `declaration added` or `online updated`.
- Changing how online works? Update [docs/online-sync.md](../docs/online-sync.md) in the same change. Outdated docs count as unfinished work.
- Shipping before its online support? Turn it off online and list it under "Not online yet" there.
- `node titles/vela-keys/tools/online-check.mjs` fails on gameplay state nobody declared; `titles/vela-keys/tools/online.test.mjs` fails if clients disagree about the world. Both block releases.

`lge/live/` is the generic half of online play (sessions, ticks, replication, cues). It must never name anything from a particular game.
