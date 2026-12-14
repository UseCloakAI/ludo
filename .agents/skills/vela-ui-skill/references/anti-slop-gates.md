# VUS 48-Gate Binary Anti-Slop Audit

Synthesized from **Anthropic `frontend-design`**, **Paul Bakaus `Impeccable` (68 AI Design Tells)**, **Together AI / Nutlope `Hallmark` (57 Slop-Test Gates)**, **Leonxlnx `Taste Skill`**, **Emil Kowalski motion craft**, and direct verification against **Grand Theft Auto VI** console UI — adapted for browser video games on Ludo.

**Scoring rule**: Every gate is binary (**PASS** or **FAIL**). No partial credit. If any gate fails on a shipped screen, fix it before handoff.

---

## A. Visual Surface & Anti-Clutter Gates (1–12)

1. **No Pure `#000000` UI Chrome**: Menus, sidebars, maps, and HUD surfaces use world-tinted darks (deep blue-slate `#1C1E2C`, coastal indigo `#151B30`, sunset plum `#4B2050`), never dead `#000` or Tailwind `#0F172A`.
2. **No Neon-on-Black Cyberpunk Slop**: Zero unsolicited cyan/magenta/purple neon outer glows (`box-shadow: 0 0 24px #a855f7`) on dark chrome.
3. **No Frosted Glass Everywhere**: Never apply `backdrop-filter: blur()` to every button, row, and tooltip. Use blur intentionally only where the live world sits behind a single chrome plane (Home sidebar or translucent light minimap), and disable blur cleanly in `body.low-ui`.
4. **No Decorative Grid-Line or Particle-Mesh Backgrounds**: Zero CSS repeating linear-gradient tech grids, dot matrices, or floating canvas particle webs behind menus.
5. **Architectural Surface Discipline**: Home sidebars, luminous highlight bars, and Map POI tooltips stay crisp `0px` sharp-edged; Settings tabs use crisp `skewX(-11deg)` parallelograms; only the GTA 6 light-frosted minimap (`14px`) and pill toggles use intentional curvature. Never drop bulbous SaaS `16px–24px` cards everywhere.
6. **No Tacky Side-Stripe Cards**: Never stick a `4px` colored `border-left` onto a rounded card container. Use GTA 6's luminous white-to-fade gradient bar for active rows and solid white parallelograms for active tabs.
7. **No Hairline-Border + Wide-Shadow "Ghost Cards"**: Depth comes from luminance contrast, directional world dimming, and real cartography/art — never stacked blurred drop shadows.
8. **No Nested Cards (Card Inside Card)**: Maximum container depth is 1. Settings lists sit directly on the plum backdrop separated only by hairline dividers — never wrapped inside inner boxes.
9. **No Gradient Text Fills on Headlines**: Never use `background-clip: text; color: transparent` rainbow CSS gradients across headlines or menu labels.
10. **No Ambient Neon Radial Blobs Behind Menus**: Atmosphere comes from the live WebGL world, real photography, or calibrated sunset-plum sky + delicate silhouettes.
11. **No Cluttered Home Dashboards or 3-Card Hero Mosaics**: On the Home/Pause screen, keep navigation to a calm ~28% left sidebar with single-line items and leave ~72% of the viewport open to the blurred live world. Zero right-hand marketing decks, zero multi-card promo grids, zero explanatory paragraphs under every menu button.
12. **No Crude Placeholder Boxes or Unfinished Art**: Maps render real game island geography and roads; controllers/diagrams render crisp technical vectors; backgrounds use real game art or live WebGL shaders.

---

## B. Typography & Copy Gates (13–24)

13. **Zero Em-Dashes (`—`) in Visible UI Copy**: Strictly binary. Zero em-dashes anywhere a player reads text (subtitles, menus, tooltips, taglines, setting notes, captions). Use periods, colons, middle dots (max 1 per line), or line breaks.
14. **No Overused Web-Slop Fonts**: Never default to `Inter`, `Roboto`, `Poppins`, `Open Sans`, or `Plus Jakarta Sans`. Pair self-hosted OFL condensed display (`Barlow Condensed`) with a calm upright operational sans (`Chivo`).
15. **Maximum Two Font Families Per Game UI**: One condensed display/structural face + one calm operational sans (plus outlined SVG brand wordmark).
16. **No Headline Biscuit/Pill Badges**: Never place rounded pill badges (`NEW UPDATE`, `ALPHA v0.4`, `LIVE NOW` with a dot) above titles or menu headings.
17. **No Decorative Numbered Section Labels**: Never prepend `01 /`, `00 //`, or `02 -` to menu headers or tabs unless it is an actual fractional item index (`2 / 3`, `10 / 70`).
18. **No Icon Tile Stacked Above Headings**: Sidebar icons sit inline left of calm sentence-case labels (`18px`), never inside `40x40` tinted rounded boxes above headings.
19. **Calm Sentence Case vs. Condensed Uppercase Hierarchy**: Primary menu items and setting labels use calm upright sentence case (`Map`, `Story Mode`, `Speaker Names`); structural headers, tabs, POI titles, and key legends use tight upright condensed uppercase (`SETTINGS`, `CONTROL SCHEME`, `RUELAS BAIT & ICE`). Never shout in oversized italics on routine rows.
20. **No Tiny Unreadable UI Text**: Minimum `11px` for tracked uppercase micro-labels/keycaps and `14px–16px` for readable menu/setting rows at `1366x768`.
21. **Tabular Numerals on All Live Data**: Clocks (`7:12 pm`), cash (`$4,820`), fractions (`2 / 3`, `10 / 70`), distances (`1.68 mi`), and ammo (`14 / 84`) must declare `font-variant-numeric: tabular-nums`.
22. **No All-Caps Paragraphs**: Uppercase is strictly for short headers, tabs, button hints, and POI names. Descriptions and subtitles stay sentence case.
23. **No Generic Marketing or LLM Cliché Copy**: Zero "Experience the ultimate...", "Embark on an unforgettable...", or forced-contrast slogans. Copy sounds like real game UI strings.
24. **No Invented Placeholder Entities**: Pull real island names, streets, landmarks, and characters straight from the game's world files.

---

## C. Color, Contrast & Legibility Gates (25–32)

25. **Readable Text Over Imagery & Maps**: Overlaid text sits on calibrated translucent bars or crisp black strokes (`2px` outline on HUD numbers/icons over sunlit sky or pale minimaps) guaranteeing effortless readability in daylight and night.
26. **No Gray-on-Colored-Surface Mud**: Muted labels on dark slate or sunset plum use tinted white alpha (`rgba(255, 255, 255, 0.56–0.72)`), never dead neutral `#888888`.
27. **Open Breathing World Without Heavy Muddy Scrims**: Dim/blur the right-side world cleanly behind the Home sidebar without burying its color and depth in opaque black.
28. **Muted Hierarchy Without Disappearing**: Inactive menu rows stay clearly legible (`>= 0.78` luminance) while the focused row pops unmistakably via the luminous white-to-fade bar + dark charcoal ink.
29. **High-Contrast Selection Inversion**: Active menu rows and settings rows invert to dark ink (`#161924`) over the luminous white-fade bar; active skewed tabs invert to dark ink over solid `#FFFFFF`. Color alone is never the only focus cue.
30. **No "Cream & Brass Tasteful AI Default"**: Stay faithful to the game's coastal twilight slate, sunset plum, indigo map, and black-outlined tactile HUD colors.
31. **Disciplined Semantic Palette**: Keep menu chrome quiet (white, slate, plum, soft rose-pink `#F07AA5` accent); reserve vivid semantic hues strictly for HUD telemetry (pink health, cyan stamina, lavender focus, crimson police intel, cyan/magenta GPS).
32. **Clean Focus-Visible States**: Zero default browser blue outline rings (`outline: none` replaced by console highlight bars/tabs).

---

## D. Motion, Pacing & Non-AI Sound Gates (33–40)

33. **Zero Bounce / Elastic Spring Overshoot**: Console menus, focus bars, and screen transitions never use rubbery overshoot springs. Use decisive deceleration (`cubic-bezier(.16, 1, .3, 1)` or `.2, .8, .2, 1`).
34. **Zero Pulsing Status Dots or Blinking Terminal Cursors**: No fake pulsing green "ONLINE" dots or decorative `>_` carets.
35. **Zero Auto-Scrolling Marquees or Fake Scroll Cues**: Menus live inside `100dvh` with clean quiet scrollbars only inside dedicated long settings lists.
36. **Every Animation Is Motivated in One Sentence**: No idle floating/bobbing on menu buttons or decorative shimmer spam.
37. **Bare Rock-Steady Bottom-Right Legends**: Action legends sit cleanly as bare text + glyphs with no enclosing box and zero distracting motion.
38. **Compositor-Only Motion**: Animate `transform`, `opacity`, and `clip-path` only; never animate layout geometry (`width`, `height`, `top`, `left`) per frame.
39. **`prefers-reduced-motion` Parity**: Continuous drifts, WebGL waves, and multi-beat reveals degrade cleanly when reduced motion is requested.
40. **Zero Cheap AI-Sounding Raw Oscillator UI Beeps**: Never trigger raw dry triangle/sine WebAudio blips for menu ticks or confirms. Use **recorded CC0 physical mechanical foley samples** (with subtle pitch/gain humanization) routed through **spatial convolution room reverb + warmth EQ + mastering limiter**, paired with **real mastered game music** and clean mute (`M`) hygiene.

---

## E. Browser Console, Input & Quality Gates (41–48)

41. **True `100dvh` Non-Scrolling Viewport Lock**: Zero unintended page scrollbars, zero clipped footers, and zero overlapping elements at both `1440x900` and `1366x768`.
42. **Full Keyboard + Mouse + Gamepad Parity**: Every interactive control (Home, Map pan/zoom/route, Settings tabs/rows/scheme preview, HUD state test) works cleanly across Keyboard, Mouse, and Gamepad.
43. **Live Glyph Adaptation**: Switching between Keyboard, PlayStation (`✕ ○ △ □ L1 R1`), and Xbox (`A B Y X LB RB`) updates legends and the Control Scheme diagram seamlessly without layout jitter.
44. **Chromebook Lite (`body.low-ui`) Degradation**: Toggling `low-ui` cleanly disables WebGL shaders, grain, and backdrop blur while preserving crisp legibility across all 5 screens.
45. **Zero Broken Assets or External CDN Dependencies**: All images, fonts, and audio assets load locally or inline with graceful fallback states and preloaded `.img-pool` caching.
46. **Zero JavaScript Console Errors on Load or Interaction**: Clean console across intro playback, skip, Home, Map, Settings, and HUD/Minimap transitions.
47. **No Content Stuck at `opacity: 0`**: Skipping an intro or switching screens rapidly cancels pending WAAPI handles cleanly so no element ever strands invisible.
48. **Honest In-World States**: Every secondary view (Map Brief/Progress, Photo Studio, Save/Load Game, locked Online state) shows crisp, authentic in-world UI rather than broken stubs.
