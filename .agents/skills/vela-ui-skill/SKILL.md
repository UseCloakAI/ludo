---
name: vela-ui-skill
description: Vela UI Skill (VUS) — high-fidelity browser video game UI framework for Ludo games. Builds uncluttered GTA 6 / Rockstar-caliber title sequences, left-rail home/pause menus, sunset-plum settings, full-bleed interactive maps, translucent 3D minimaps, and tactile four-corner HUDs in vanilla HTML/CSS/ES modules with physical foley + convolution room sound design while eliminating AI-generated vibecoded UI slop via a 48-gate binary audit.
---

# Vela UI Skill (VUS)

Framework skill for generating console-grade video game interfaces inside **Ludo** (browser game console, zero build, vanilla HTML/CSS/ES modules, Chromebook-first).

VUS solves three problems simultaneously:
1. **Browser games look like cluttered web dashboards.** Multi-card hero showcases, rounded SaaS boxes, subtitle text under every menu row, and stacked badges immediately ruin console immersion.
2. **AI-generated UIs look vibecoded.** Unconstrained models regress to recognizable "AI slop" tells: neon glows on `#000`, frosted glass on every panel, pill badges above headings, bouncy elastic springs, generic marketing copy, and em-dash crutches.
3. **AI-generated WebAudio sounds cheap and robotic.** Raw sine/triangle oscillator blips instantly scream "procedural web toy." Real console UIs layer recorded physical mechanical foley through spatial room convolution reverb and mastered music beds.

VUS replaces web-app reflexes with **authentic GTA 6 visual restraint** (verified directly against GTA VI console UI: open breathing world frames, left slate navigation sidebar, luminous white-to-fade highlight bars, sunset-plum skewed-tab settings, full-bleed indigo map, outlined tactile HUD icons, and light-frosted rounded 3D perspective minimap) and enforces a **48-gate binary Pre-Flight Audit** synthesized from Anthropic `frontend-design`, `Impeccable`, `Hallmark`, `Taste Skill`, and Emil Kowalski motion craft.

---

## Reference Modules (Load Before Building)

Read the relevant reference file before writing markup or CSS:

| Module | Path | When to read |
|---|---|---|
| **GTA 6 & AAA UI Patterns** | [`references/gta6-ui-patterns.md`](references/gta6-ui-patterns.md) | Designing Home/Pause sidebars, Sunset-Plum Settings & Control Schemes, Full-Bleed Maps, Four-Corner HUDs, 3D Minimap, or Intro/Title sequences |
| **48-Gate Anti-Slop Audit** | [`references/anti-slop-gates.md`](references/anti-slop-gates.md) | Before shipping any screen; every gate is binary PASS/FAIL |
| **Ludo Browser UI Kit** | [`references/ludo-browser-kit.md`](references/ludo-browser-kit.md) | Wiring `--u` 16:9 scaling, Keyboard/Mouse/DualSense/Xbox parity, Ludo iframe bridge, Chromebook Lite mode, Recorded Foley + Convolution Room Audio, and cue-sheet choreography |
| **Game UI Brief Template** | [`templates/game-ui-brief.md`](templates/game-ui-brief.md) | Starting any new game UI or redesign; fill out before coding |
| **Reference Implementation** | [`examples/vela-keys-home/index.html`](examples/vela-keys-home/index.html) | Live benchmark: complete uncluttered GTA 6-faithful Intro, Home, Map, Settings, and HUD/Minimap suite for *The Vela Keys* |

---

## Operating Modes (VUS Verbs)

Invoke VUS with an explicit verb when building or refining a screen:

- **`vus study`**: Inspect the game's story bible, art assets, world map coordinates, audio stems, typography, and `CLAUDE.md`. Produce a filled `Game UI Brief` before touching code.
- **`vus build`**: Construct screens (intro, title, home/pause sidebar, settings + controls diagram, full-bleed map, four-corner HUD + minimap) strictly from the brief, using Ludo's zero-build vanilla stack.
- **`vus audit`**: Run the full 48-gate binary Anti-Slop Audit (`references/anti-slop-gates.md`) plus live browser visual inspection across desktop (`1440x900`) and Chromebook (`1366x768`) + `low-ui` mode.
- **`vus distill`**: Ruthlessly strip clutter — delete dashboard cards, redundant subtitles, decorative containers, borders, badges, and filler text until 70%+ of the viewport breathes open to the game world.
- **`vus harden`**: Verify DualSense/Xbox/Keyboard/Mouse parity, `prefers-reduced-motion`, `body.low-ui` degradation, real foley + convolution audio unlock/mute hygiene, and Ludo iframe pause/resume handshakes.

---

## The Five-Step VUS Pipeline

Never jump straight into HTML/CSS. Execute in order:

### 1. Study the World First (Never Start From Generic Components)
Read the game's actual visual and spatial DNA before inventing tokens:
- Extract **tinted darks and atmospheric backdrops** from the game's sky and dusk light (deep blue-slate `#1C1E2C`, coastal indigo `#292E55`, sunset plum `#4B2252`). Never default to sterile `#000000` or Tailwind slate `#0F172A`.
- Use the game's **real geography, art, and audio** (real coastline/roads from `world.js`, real in-game stills, real WebGL horizon, real CC0 recorded foley, real mastered music tracks). Never draw crude placeholder boxes, fake dashboards, or invent generic districts.
- Pull copy straight from the game's actual lore, landmarks, characters, and controls.

### 2. Lock the Visual Grammar (Fill Out `templates/game-ui-brief.md`)
Write down exact decisions before coding:
- **Type Pairing (Max 2 UI families + Outlined SVG Wordmark)**:
  - **Condensed Architectural Display** (`Barlow Condensed` 500/600/700, upright, uppercase) for screen headers (`SETTINGS`), skewed tabs, map labels, POI titles, cash, distances, and bottom-right button legends.
  - **Calm Upright Operational Sans** (`Chivo` 400/500, sentence case) for Home sidebar rows (`Map`, `Story Mode`, `Settings`), settings option labels (`Speaker Names`, `Minimap Blip Size`), picker values (`Mission Only`), and 2-line descriptions. Never shout in oversized italic caps on routine menus.
- **Uncluttered Breathing Space (The 70% Open Rule)**: On the Home / Pause screen, keep the left navigation sidebar compact (~27–29% width, full-height, edge-to-edge) and leave the remaining ~71% completely open to the blurred/dimmed live world. Zero showcase cards, zero hero feature grids, zero explanatory paragraphs cluttering the right side.
- **Consistent Selection Signature**: Use GTA 6's **luminous white-to-translucent gradient sweep bar** (`border-radius: 0px`, crisp hairline edge, dark ink) for active menu rows and settings rows, and **solid white skewed parallelograms** for active Settings tabs.

### 3. Architect Spatial Zones & Input Parity
Every Ludo game UI operates inside a `100dvh` full-viewport console frame (no document scrolling on menus, maps, or HUD):
- **Scale from a 16:9 safe unit**: `--u: min(1vw, 1.7778vh)` plus responsive `clamp()` floors so 1366x768 Chromebooks and 1440x900+ desktops stay sharp and unclipped.
- **Three first-class inputs from frame one**:
  1. **Keyboard**: Arrow keys / WASD navigate, `Enter` confirms, `Esc` / `Backspace` backs out, `Q` / `E` switches tabs, `←` / `→` adjusts fractional pickers/toggles.
  2. **Gamepad (Standard Mapping + DualSense/Xbox glyphs)**: D-pad / Left Stick navigates with hold-repeat, `✕ / A` confirms, `○ / B` goes back, `L1/R1` or `LB/RB` switches tabs, `R3` toggles 2D/3D Map view.
  3. **Mouse**: Pointer hover focuses rows cleanly without fighting keyboard focus; clicking selects/cycles directly.
- **Bare Bottom-Right Legend**: Flat crisp condensed text + button glyphs (`SET DESTINATION [✕]   EXIT [○]`) with NO heavy container box behind the legend.

### 4. Choreograph Motion & Non-AI Sound Design
- **Cue-Sheet Synchronization**: Intros and major transitions run off a single numeric cue table shared by visuals and audio.
- **No Elastic Bounce**: Use decisive curves (`--e-out: cubic-bezier(.16, 1, .3, 1)`, `--e-ui: cubic-bezier(.2, .8, .2, 1)`). Zero rubbery spring overshoot.
- **Non-AI Studio Sound Design (Mandatory)**:
  - **NEVER** use raw dry triangle/sine WebAudio oscillator beeps for UI navigation.
  - Decode and trigger **real CC0 recorded mechanical foley** (`switch.mp3`, `remote.mp3`, `tvon.mp3`, `keys.mp3`) with subtle ±2.5% playbackRate/gain humanization, routed through **Ludo's stereo velvet convolution room IR + warmth EQ + `-3dB` mastering limiter** (adapted from `ludo/src/ps5audio.js`).
  - Layer **real mastered game music** (`theme.mp3` / `pause.mp3`) with smooth low-pass filter ducking when pausing or opening the Map, respecting mute (`M`) and clean first-gesture unlock.
- **Chromebook Tiering (`body.low-ui`)**: Every shader pass, blur, and film grain layer must have a zero-cost crisp fallback when `body.low-ui` or `prefers-reduced-motion` is active.

### 5. Pass the 48-Gate Binary Anti-Slop Audit
Before declaring any screen done, execute every gate in [`references/anti-slop-gates.md`](references/anti-slop-gates.md):
- Binary scoring only: **PASS** or **FAIL**.
- **Zero em-dashes (`—`) in user-facing UI text.**
- **Zero SaaS tells** and **zero cheap synthetic oscillator beeps**.
- **Live Browser Verification**: Always render and visually inspect every screen (Home, Map, Settings Controls, Settings List, HUD + Minimap) in a real browser at `1440x900` and `1366x768`, verifying 0 console errors and clean visual match to GTA 6 references.

---

## Ludo Platform Integration Checklist

Every UI built for a Ludo game must honor Ludo's runtime conventions:
- **Zero build step**: Vanilla HTML, Vanilla CSS, Vanilla ES modules. No npm, no React, no external CDN fonts or scripts.
- **Self-hosted OFL fonts**: Bundle `.woff2` fonts locally under `assets/fonts/` with `font-display: swap`.
- **Iframe Bridge**: Support `postMessage` `{ ludo: 'pause' }` / `{ ludo: 'resume' }` from the Ludo shell quick menu, and delegate `Quit` cleanly back to the Ludo shell when hosted inside Ludo.
- **Fullscreen + Esc Lock**: Request fullscreen only inside a user gesture and lock `Escape` (`navigator.keyboard.lock(['Escape'])`) when available.
- **Shipped paths**: Keep dev skills and preview harnesses under `.agents/skills/` so `ludo/tools/build.sh` never ships them into `_site/`.
