# VUS Game UI Brief

Complete this brief before writing HTML, CSS, or JavaScript for any Ludo game screen. Concrete choices here eliminate generic on-distribution defaults.

---

## 1. Game World & Tone
- **Title**:
- **Studio**:
- **Genre & Setting**:
- **Emotional Tone (3 concrete words, no buzzwords)**:
- **What this UI is NOT (explicit anti-references)**:

## 2. Color System (Extracted From the World)
- **Tinted Void / Shadow Dark** (never `#000000`):
- **Primary Panel Plate** (translucent + Chromebook solid fallback):
- **Primary Ink** (warm or cool off-white):
- **Muted Ink** (alpha of primary ink, never muddy gray):
- **Single Primary Focus Accent**:
- **Semantic State Accents (max 2, state-only)**:

## 3. Typography & Mark
- **Wordmark format**: Outlined inline SVG? Anchor geometry (e.g., horizon line)?
- **Display / Menu Face (OFL, self-hosted)**:
- **Body / Utility Face (OFL, self-hosted)**:
- **Numerals**: `tabular-nums` confirmed on all counters/clocks/ammo/currency?

## 4. Living Scene & Real Assets
- **Background Plate**: Live WebGL shader / pre-rendered video / parallax key-art still?
- **Chromebook `low-ui` Fallback**:
- **Real Asset Inventory** (paths to real stills, marks, fonts):

## 5. Spatial Architecture & Screen States
- **State Machine**: (e.g., `gate -> slate -> establish -> title -> home -> subview`)
- **Primary Spatial Layout**: (e.g., asymmetric left command rail + right GTA VI picture-tile showcase)
- **Perimeter Anchors**:
  - Top-Left:
  - Top-Right:
  - Bottom-Left:
  - Bottom-Right (Key/Button Legend):

## 6. Input, Motion & Audio Budget
- **Inputs Supported**: Keyboard (`↑↓←→`, `Enter`, `Esc`, `Q/E`), Mouse, Gamepad (PS5 DualSense / Xbox).
- **Intro Cue Sheet** (key timestamps in seconds):
- **WebAudio Cues**: (Ambient bed, intro hit, move tick, confirm, back, tab).
- **Reduced Motion Behavior**:

## 7. Pre-Flight Sign-Off
- [ ] All 48 gates in `references/anti-slop-gates.md` verified.
- [ ] Tested at `1440x900` and `1366x768` + `body.low-ui` mode in real browser.
- [ ] Zero em-dashes in visible UI text.
- [ ] Zero console errors.
