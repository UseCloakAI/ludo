# GTA 6 & Rockstar AAA UI Architecture Patterns

Distilled directly from **Grand Theft Auto VI** console UI references (Home/Pause sidebar, Sunset-Plum Settings & Control Scheme, Full-Bleed Indigo Map, Four-Corner Tactile HUD, and Translucent Light 3D Perspective Minimap), translated into exact specs for browser games on Ludo.

---

## 1. The Core Lesson: Radical Visual Quietness

The biggest mistake AI-generated game UIs make when aiming for "GTA 6" is **over-designing** — stacking showcase cards, right-hand info panels, italic shouty headers, neon borders, and subtitles under every button.

Real GTA 6 UI is **shockingly uncluttered, architectural, and calm**:
- **Let the screen breathe**: On Home/Pause, ~72% of the viewport is open blurred world. On Settings, the right side breathes open violet-plum sky with quiet palm silhouettes. On the Map, 100% of the screen is live cartography.
- **One signature selection highlight**: The luminous white-to-translucent horizontal fade bar (on Home and Settings lists) and solid white skewed parallelogram (on Settings tabs).
- **Calm sentence-case operational copy**: Menu labels (`Map`, `Game`, `Photo Studio`, `Settings`, `Speaker Names`) are regular-weight upright sans in calm sentence case — never giant screaming all-caps italics.
- **Condensed uppercase strictly for structure**: Screen headers (`SETTINGS`), slanted category tabs (`CONTROL SCHEME`, `UI`), section dividers (`SUBTITLES & CAPTIONS`), POI card titles, cash/distance readouts, and bare bottom-right key legends.

---

## 2. Exact Five-Screen GTA 6 Blueprint

### Screen A: Home / Pause Sidebar
- **Layout**: Edge-to-edge full-height left column (`width: clamp(290px, 27.5vw, 410px)`, `height: 100dvh`), zero outer margin, zero border-radius, crisp `1px solid rgba(255,255,255,0.10)` vertical right seam.
- **Surface**: Translucent dark blue-slate (`rgba(29, 32, 46, 0.85)` with subtle bottom-left ambient lift `linear-gradient(160deg, rgba(28,31,45,0.88) 0%, rgba(36,41,58,0.84) 100%)` and single-layer `backdrop-filter: blur(18px)` disabled in `body.low-ui`).
- **Right 72% Viewport**: Completely open softly blurred live world (WebGL twilight ocean / skyline still). **Zero right-side feature cards, zero 3-tile mosaics, zero floating marketing copy.**
- **Top-Left Brand Crest**: Slender thin-outlined geometric monogram in pastel rose-pink (`#F29BC0` stroke `1.8px`, hollow interior) anchored top-left with generous negative space beneath before the first row.
- **Menu Rows**: 6 single-line items max (`Map`, `Story Mode`, `Vela Keys Online`, `Game`, `Photo Studio`, `Settings`). Each row is `height: 52px`, `18px` monochrome line icon + `17px` calm upright sentence-case label (`Chivo` 400). Zero subtitles, zero badges, zero row numbers.
- **Signature Luminous Highlight Bar**:
  ```css
  background: linear-gradient(90deg, rgba(255,255,255,0.97) 0%, rgba(255,255,255,0.82) 52%, rgba(255,255,255,0.20) 100%);
  border: 1px solid rgba(255,255,255,0.52);
  color: #161924;
  border-radius: 0;
  ```

### Screen B: Settings (Sunset-Plum Canvas, Skewed Tabs, Controls & Hairline List)
- **Backdrop**: Rich warm sunset plum-to-violet gradient (`linear-gradient(148deg, #4B2050 0%, #603D79 48%, #6D5C93 100%)`), layered with delicate low-contrast dark-violet coastal palm silhouettes (`opacity: 0.24`) anchored bottom-right.
- **Header + Skewed Parallelogram Tabs**:
  - Top-left condensed uppercase bold **`SETTINGS`** (`Barlow Condensed` 700, `28px`, white).
  - Directly beneath: `[L1]` pill -> row of skewed parallelogram tabs (`transform: skewX(-11deg)`, counter-skewed inner upright condensed text `CONTROL SCHEME`, `CONTROLLER`, `GAMEPLAY`, `DISPLAY`, `UI`, `CAMERA`, `AUDIO`, `ACCESSIBILITY`) -> `[R1]` pill.
  - Inactive tab: `background: rgba(255,255,255,0.11); color: rgba(255,255,255,0.88);`
  - Active tab: `background: #FFFFFF; color: #161222;`
- **Sub-Layout 1 — Control Scheme Split**:
  - Left `27%` (separated only by a quiet vertical hairline `1px solid rgba(255,255,255,0.26)`): condensed `CONTROL SCHEME` header -> luminous white-fade bar (`Default   1 / 3   <  >`) -> condensed `PREVIEW` header -> hairline-separated radio list (`On Foot`, `Aiming`, `Melee`, `Land / Water Vehicles`, `Aircraft`, `Bicycle`) with crisp `16px` circular radio outlines on the right (active circle holds a pastel pink `#F29BC0` inner dot). Bottom-left quiet `1 / 6` index.
  - Right `70%`: Open plum sky + palm silhouettes, centered condensed mode label (`ON FOOT`) with a thin vertical pointer line down to a crisp DualSense controller diagram (switches cleanly to Keyboard + Mouse layout in `KB` mode) flanked by neat uppercase callout labels and circular button glyphs.
- **Sub-Layout 2 — Hairline Settings List (`UI`, `DISPLAY`, `GAMEPLAY`, `AUDIO`, etc.)**:
  - Open left-anchored list (`width: min(64%, 820px)`), zero outer card box, thin `1px solid rgba(255,255,255,0.16)` row separators, condensed uppercase section headers (`MINIMAP & RADAR`, `SUBTITLES & CAPTIONS`).
  - Calm upright sentence-case labels on left; right-aligned fractional pickers (`Mission Only   2 / 3   <  >`) or crisp **pill toggle switches** (`Off` + `38px x 20px` outlined pill with circular knob).
  - Focused row receives the exact **luminous white-to-fade highlight bar** with dark ink.
  - Bottom-left quiet `n / total` tabular index; bottom-right live subtitle preview (`"This is a subtitle..."`) that updates live when subtitle size, speaker names, or background change.
- **Bottom-Right Legend**: Flat bare text + circular button glyphs (`RESTORE DEFAULT [□]   BACK [○]`), zero container box.

### Screen C: Full-Bleed Interactive Map
- **Cartography Palette**:
  - Deep ocean: `#292E55` with subtle lighter coastal bathymetric shoals (`#373D6E`).
  - Landmass: `#151B30` with subtle building blocks (`#212842`), muted emerald parks/greens (`#176447`), dim local street grid (`#272F4B`), and crisp light-silver major arterial avenues & viaduct (`#A4ACBC`).
- **Top Slim Translucent Bar (`46px`, `rgba(17, 17, 30, 0.78)`)**:
  - Left: calm lowercase in-world clock (`7:12 pm`, `tabular-nums`).
  - Center: `[L1]   CHARACTER   MAP   BRIEF   PROGRESS   [R1]` in condensed uppercase, with active **`MAP`** tinted rose-pink (`#F07AA5`).
  - Floating just below top-right of the bar: bold condensed cash (`$4,820`) + compact glowing green wallet icon (`#25E658`).
- **Left Vertical Icon Filter Rail (`38px` wide)**: Dark translucent `#151726`, sharp `0px` corners, stacked 18px white filter icons. Active filter = solid white square with dark icon and vivid pink (`#F07AA5`) left vertical edge bar.
- **Waypoint, Route & Sharp `0px` POI Card**:
  - Active GPS route renders as a crisp vibrant cyan-turquoise (`#2CF2D6`) polyline ending in a vivid pink (`#F05C9C`) destination circle with cyan halo.
  - Selected POI shows a white double-bracket target ring `( [icon] )` + `0.18 mi` readout beneath it and floats a sharp `0px`-radius dark tooltip card (`rgba(19, 21, 34, 0.90)`) beside it: condensed uppercase title, 2-line sentence-case description, and bottom split metadata (`DOCKS` left / `MARINA` right).
- **Bottom-Right Bare Vertical Legend**: Stacked bare text + button glyphs (`RECENTER [L3]`, `2D VIEW [R3]`, `ADD MARKER [□]`, `SET DESTINATION [✕]`, `EXIT [○]`).

### Screen D: Four-Corner Tactile HUD & Translucent Light 3D Minimap
- **Bold-Outlined Tactile Iconography (Readable Over Sun OR Night)**:
  - **Top-Left Vitals**: Dark charcoal circles (`#2A2C34`) with bold `2.5px` black outlines joined seamlessly to horizontal bars:
    - Pastel Pink Heart (`#FFA0C4`) + pink bar with bold vertical divider tick (`|`)
    - Electric Cyan Bolt (`#00F0FF`) + cyan stamina bar
    - Soft Lavender Eye (`#A87BFF`) + lavender focus bar
    - Contextual circular badges: Cyan Lungs / O2, Green Wallet, and Mental State icon (cream smile / yellow neutral / orange angry).
  - **Top-Right Wanted & Police Awareness**:
    - 5/6 black-outlined 5-point stars (dark empty -> silver -> bright white -> deep crimson `#A80D0D` active heat).
    - Compact row beneath of **deep crimson (`#A80808`) black-outlined circular Police Intel icons** with crisp white pictograms: Pistol (Armed), Security Camera (CCTV), Coat Hanger (Clothing), Dual Silhouettes (Witnesses), Car Front (Vehicle), Person Silhouette (Face).
    - Compact weapon silhouette + `tabular-nums` ammo readout neatly beneath.
  - **Center Hitmarkers**: Crisp black-outlined diagonal `X` (White = hit, Yellow = downed, Red = eliminated).
- **Bottom-Left Rounded Light-Frosted 3D Perspective Minimap**:
  - **Shape & Surface**: Rounded rectangle (`border-radius: 14px`, ~`264px x 154px`), **translucent light frosted-slate** (`rgba(196, 202, 214, 0.56)`, hairline `1px solid rgba(255,255,255,0.62)` edge) — NOT GTA V's dark black box with health bars underneath!
  - **Interior**: Perspective-tilted pale-silver roads receding toward the top edge, soft translucent city blocks, subtle coastal water tint.
  - **Overlays**:
    - Top-left: crisp white black-outlined `1.68 mi` distance readout (`tabular-nums`).
    - Top perimeter: vivid magenta-pink circular waypoint dot (`#FF3B8D` with black stroke) connected down the road by a tapering **vivid magenta-pink GPS route ribbon**.
    - Bottom-center: black circular player directional arrow badge.
    - Bottom-left perimeter: black circular `N` compass badge orbiting along the rim.

### Screen E: Cinematic Cold Open & Title Sequence
- Quiet room-tone open -> clean studio emblem hit -> live world dusk horizon in `2.39:1` letterbox -> waterline-cut SVG wordmark landing on the musical downbeat -> quiet `PRESS ENTER` / `PRESS ✕` prompt -> seamless letterbox retract directly into the uncluttered Home Sidebar (zero hard reloads, zero modal popups).

---

## 3. Typography Pairing

| Role | Font Family | Weight / Style | Usage |
|---|---|---|---|
| **Condensed Display & Chrome** | `Barlow Condensed` (self-hosted OFL `.woff2`) | 500 / 600 / 700, upright uppercase | `SETTINGS`, skewed tabs, section headers, POI titles, `$4,820`, `1.68 mi`, bare key legends |
| **Operational Menu & Copy** | `Chivo` (self-hosted OFL `.woff2`) | 400 / 500, upright sentence case | Sidebar rows (`Map`, `Settings`), setting names (`Speaker Names`), picker values, descriptions, subtitles |
| **Title Wordmark & Crest** | Inline SVG geometry | Custom outlined paths | Waterline-cut title wordmark, thin pink-outlined sidebar crest |

All numeric readouts (`7:12 pm`, `$4,820`, `2 / 3`, `10 / 70`, `1.68 mi`, `14 / 84`) MUST declare `font-variant-numeric: tabular-nums`.
