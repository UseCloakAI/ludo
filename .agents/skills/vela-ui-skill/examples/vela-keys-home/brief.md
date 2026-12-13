# Game UI Brief: The Vela Keys (v2.1 — GTA 6 Architecture × Authentic Vela Keys Identity)

## 1. Visual Architecture & Brand Alignment
- **Layout Grammar**: Uncluttered GTA 6 five-screen console architecture (left full-height navigation sidebar + ~72% open blurred world; full-bleed angled 3D interactive map; dusk Settings with skewed parallelogram tabs, hairline lists, and DualSense/Keyboard Control Scheme diagram; bold-black-outlined four-corner HUD + rounded translucent light-frosted 3D perspective minimap).
- **Authentic Logos (Pulled Directly From `Red-Light-Riviera` / `ludo/games/vela-keys/`)**:
  1. **Cold Open Slate**: Official `CL(O)AK` lockup (`Syne` 800 `#EDE8DF` with `#E5603E` blinking orb) + `STUDIOS` (`Space Grotesk` 700).
  2. **Title Wordmark**: Official sculptural waterline-cut `THE VELA KEYS` serif SVG (`viewBox="-67 -820 5435 870"`, `#FFF5EA` salt cream + `#FFE9D6` horizon hair + `"DON'T WAIT UP."`).
  3. **Home Sidebar Emblem**: Official waterline-cut Vela Keys Sail-`A` mark (`vela-keys-mark.svg`) rendered in slender hollow Sunset Gold (`#FFD36E`) outline.
- **Official Vela Keys Color Palette (`lowtide/css/offshore.css`)**:
  - Atlantic Night (`--night`): `#0B1E2D` (Home sidebar slate, map landmass)
  - Offshore Ocean: `#0E3048` (Map water, coastal reef shoals `#144260` / `#1B5474`)
  - Twilight Dusk (`--dusk`): `#3A1F55` (Settings coastal twilight gradient `#0B1E2D -> #1B2A46 -> #3A1F55 -> #682D44`)
  - Sunset Gold (`--gold`): `#FFD36E` (Sidebar crest, active Map tab, Settings radio dot, active pill tint, HUD Focus bar)
  - Sunset Coral (`--coral`): `#FF6B4A` (HUD Health bar, Map & Minimap GPS destination pin, Minimap GPS route ribbon, Cloak orb glow)
  - Vela Tide Teal (`--tide`): `#19C3B1` (HUD Stamina & O2, Map GPS route & destination halo)
  - Rust / Heat (`--rust`): `#D44D2A` / `#B42318` (Wanted stars & Police Awareness badges)
  - Salt Off-White (`--off`): `#F7F2EA` (Primary UI ink, luminous highlight bar, active skewed tabs)

## 2. Game Audio Integration (Verbatim)
- Loads the current game's verbatim `Red-Light-Riviera/lowtide/js/cues.js` and `audio.js` (`window.LT`), delegating all UI navigation (`LT.ui.move`, `LT.ui.tab`, `LT.ui.select`, `LT.ui.back`), transitions (`LT.sfx.whoosh`, `LT.sfx.wheel`, `LT.sfx.snap`), intro cues (`LT.sfx.slam`, `LT.sfx.blink`, `LT.sfx.hit`), HUD events (`LT.sfx.wantedUp`, `LT.sfx.impact`, `LT.sfx.cineImpact`), surf (`LT.amb.start`), mix (`LT.mix`, `LT.lowAudio`), and music (`theme.mp3`, `pause.mp3`, plus live D-minor Offshore track fallback in standalone HTML).
