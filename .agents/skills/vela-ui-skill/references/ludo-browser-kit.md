# Ludo Browser UI Kit & Engineering Contract

Technical primitives for building zero-build, Chromebook-fast browser game UIs that run inside Ludo's full-screen iframe shell with authentic studio sound design.

---

## 1. Scaling & Safe Frame (`--u` 16:9 System)

Ludo sizes console chrome using a 16:9 proportional unit so menus look crisp on 1366x768 Chromebooks, 1440x900 laptops, and ultrawide monitors without elements colliding:

```css
:root {
  --u: min(1vw, 1.7778vh);
  --gut: clamp(20px, 3.6vw, 56px);
  --safe-top: clamp(20px, 3.0vh, 38px);
  --safe-bottom: clamp(16px, 2.4vh, 30px);
  --bar: min(11vh, max(0px, calc((100vh - 100vw / 2.39) / 2)));
}

html, body {
  width: 100%;
  height: 100dvh;
  overflow: hidden;
  user-select: none;
  -webkit-font-smoothing: antialiased;
}
```

Rules:
- Put `min-height: 0` on CSS Grid / Flex children inside `100dvh` layouts so sub-panels never push legends off-screen.
- Keep an `aria-hidden="true"` `.img-pool` container (`width: 2px; height: 2px; opacity: 0.001`) holding dynamically swapped scene `<img>` tags at initial load so Chromium retains decoded bitmaps in `MemoryCache` with zero flash or sandbox refetch issues.

---

## 2. Motion Token Standard

Copy these exact curves into every VUS stylesheet. Never invent elastic/bounce curves for navigation:

```css
:root {
  --e-out: cubic-bezier(0.16, 1, 0.3, 1);     /* Entrances, screen swaps, camera settle */
  --e-in:  cubic-bezier(0.7, 0, 0.84, 0);     /* Exits, dimming out */
  --e-io:  cubic-bezier(0.65, 0, 0.35, 1);    /* Letterbox bars, transitions */
  --e-ui:  cubic-bezier(0.2, 0.8, 0.2, 1);    /* Highlight bar, tab switch, pill toggle */

  --t-snap: 120ms;   /* Row focus, hover response, toggle knob */
  --t-ui:   220ms;   /* Screen fade, tab swap, tooltip reveal */
  --t-view: 380ms;   /* Map / Settings / HUD mode crossfade */
  --t-cine: 900ms;   /* Letterbox retract, title-to-home handover */
}
```

### Cancellation Rule (No Stranded Animations)
Store every Web Animations API handle in an active array (`activeAnims`) and expose `clearAnims(finish)` so skipping an intro or rapidly switching screens never strands an element at `opacity: 0`.

---

## 3. Input Modality & Live Glyph System

Track the active input device on `document.documentElement.dataset.input` (`kb` | `ps` | `xbox`):

```js
const GLYPHS = {
  kb:   { ok: 'Enter', back: 'Esc', prev: 'Q',  next: 'E',  aux: 'F', view: 'V', center: 'C', reset: 'R', mute: 'M' },
  ps:   { ok: '✕',     back: '○',   prev: 'L1', next: 'R1', aux: '□', view: 'R3', center: 'L3', reset: '△', mute: 'TOUCH' },
  xbox: { ok: 'A',     back: 'B',   prev: 'LB', next: 'RB', aux: 'X', view: 'RS', center: 'LS', reset: 'Y', mute: 'VIEW' }
};
```

Behavior rules:
- **Mouse vs Console Focus**: Moving the mouse adds `body.mouse` for seamless hover focus; pressing any keyboard key or gamepad input removes `body.mouse` so a parked cursor never fights console focus.
- **Gamepad Polling**: Poll `navigator.getGamepads()` in `requestAnimationFrame` with `0.45` deadzone, `320ms` initial hold delay, and `110ms` repeat interval. Auto-detect DualSense vs Xbox controllers and switch the Settings `Control Scheme` diagram live between Controller and Keyboard layouts.
- **Keyboard Lock in Fullscreen**: Request fullscreen only on a user gesture and attempt `navigator.keyboard?.lock?.(['Escape']).catch(() => {})` so `Esc` controls in-game back/pause rather than exiting fullscreen.

---

## 4. Chromebook-First Performance (`body.low-ui`)

Every VUS screen must support `body.low-ui` without losing visual fidelity:

| Effect | Full Tier | Chromebook Lite (`body.low-ui`) |
|---|---|---|
| Live world background | WebGL twilight ocean shader (`0.75x` DPR, adaptive frame governor) | High-contrast dusk CSS gradient + crisp static still (0 GPU draw calls) |
| Home sidebar & Minimap blur | Single-layer `backdrop-filter: blur(16px)` | Solid calibrated slate (`#1D202F`) / light frosted slate (`rgba(196,202,214,0.88)`), `backdrop-filter: none` |
| Map & Minimap canvas | 60fps smooth inertia pan + live 3D perspective glide | Event-driven redraws / 20fps throttled glide |
| Film grain / sheen | Subtle 4% SVG noise | `display: none` |

---

## 5. Non-AI Studio Sound Design Architecture (Foley + Convolution Room + Music)

**Rule**: NEVER synthesize raw dry triangle/sine WebAudio beeps (`osc.type = 'triangle'`, `210 Hz -> 140 Hz`). Bare oscillators immediately expose an interface as cheap "AI-generated" browser slop.

Instead, build every Ludo game UI soundscape on a **3-Layer Physical Audio Pipeline** (combining real CC0 recorded mechanical foley with Ludo's `MetaPS5AudioEngine` convolution-room mastering bus from `ludo/src/ps5audio.js`):

### Layer 1: Recorded CC0 Physical Foley Samples (Micro-Trimmed)
Bundle tiny recorded mechanical hardware samples (~2–9 KB `.mp3` each, CC0 public domain from `Red-Light-Riviera/lowtide/media/sfx/` or equivalent studio recordings):
- **`switch.mp3` (2.2 KB)**: Real tactile light-switch snap -> crisp menu highlight move (trimmed to first `42ms`, low-passed at `4.6 kHz`, gain `0.24`, subtle `±2.8%` `playbackRate` humanization + alternating stereo pan `±0.08` so rapid navigation feels organic, never machine-gun identical).
- **`remote.mp3` (5.0 KB)**: Real damped plastic remote button -> confirm / select / toggle switch flip (pitched slightly down `0.94x` for Off/Back, up `1.06x` for On/Confirm, paired with a quiet physical body tap).
- **`tvon.mp3` (9.0 KB)**: Real hardware power click + subtle chassis thump -> screen transition (opening Map, Settings, or entering Story Mode HUD) and heavy waypoint lock.
- **`keys.mp3` (5.9 KB)**: Real metallic key tap -> subtle secondary hardware feedback (reset defaults, police intel ping, map marker drop).

### Layer 2: Stereo Velvet Convolution Room & Mastering Chain (`ps5audio.js` Pattern)
Route all foley and modal accents through a real studio mastering bus:
1. `28 Hz` High-Pass Filter (`Q = 0.707`, cleans sub-rumble)
2. `+1.2 dB` Low-Mid Warmth Bell at `210 Hz` (`Q = 0.9`, gives physical console body)
3. Subtle High-Shelf Air (`+1.2 dB` at `9.2 kHz`)
4. **Dry/Wet Split** feeding a **2.1s Stereo-Decorrelated Velvet Spatial Room `ConvolverNode`** (`18ms` pre-delay, asymmetric early reflections at `18/29/41/56ms` L and `21/33/47/62ms` R, progressive low-pass damping from `6.4 kHz -> 950 Hz`)
5. **Transparent Master Limiter** (`DynamicsCompressorNode`, threshold `-3.0 dB`, knee `8 dB`, ratio `12:1`, attack `2ms`, release `120ms`)

Result: even a 2 KB real switch click sits inside a rich, warm, physical console acoustic space — indistinguishable from native PS5 / Rockstar UI sound design.

### Layer 3: Real Mastered Music Beds With Context Filtering
- Stream the game's real mastered audio tracks (`theme.mp3` on Title/Intro, `pause.mp3` on Home/Map/Settings) through a `MediaElementAudioSourceNode` -> gentle `BiquadFilterNode` lowpass (`18 kHz` open on Title/Home -> muffled `1.4 kHz` underwater/studio intimacy when entering Map or Settings!) -> smooth `GainNode` crossfade (`0.65s`).
- In single-file offline previews where external `.mp3` stems aren't served, fall back cleanly to the embedded CC0 foley samples + Ludo's warm stereo-decorrelated pink-noise coastal room tone + slow modal velvet bloom (never raw buzzy synth loops).

Always wire a clean `M` mute toggle ramping master gain smoothly over `25ms` to prevent clicks.

---

## 6. Ludo Shell Iframe Bridge

Games run inside Ludo's full-screen iframe (`src/app.js` + `src/bridge.js`). Wire these hooks in every game UI:
1. Listen for `window.addEventListener('message', ...)` handling `{ ludo: 'pause' }` and `{ ludo: 'resume' }`.
2. Post `{ ludo: 'quit' }` to `window.parent` when quitting inside Ludo instead of `window.close()`.
3. Store UI preferences cleanly under the game's registered `save.prefix` while keeping hardware quality flags (`low-ui`) local.
