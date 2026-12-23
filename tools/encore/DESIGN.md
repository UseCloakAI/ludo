# Encore design: audit and system

The system lives in two files that ship with the app:

- `apps/encore/system.css`: every token (motion, type, space, shape, colour, depth, states) and a few primitives.
  Loaded before `app.css`.
- `apps/encore/motion.js`: springs, `enter` / `exit` / `presence` / `flip` / `pressable` on the Web Animations API.

New screens and components take their values from these. Don't write a raw duration, curve, font size, radius or
shadow in `app.css`; if a token is missing, add it to `system.css`.

## Applied in 0.6.0-alpha

Tokens replace raw values across `app.css` (durations, curves, font sizes, radii; lyrics motion left as tuned to
the music). A "Design system pass" block at the end of `app.css` sets the type pairing, flat surfaces, Limelight,
floating materials and exits. `app.js`: menus and Up next leave with motion, library / Up next / playlist lists
use `flip`, every button and row gets press feedback. Spacing was left as it was, so no layout moved.

## Audit (0.4.0-alpha, Dec 2026)

What made Encore read as generic or machine-made, from `app.css` (3,938 lines), `app.js` and `index.html`:

**Motion**
1. 111 transitions with 25 different durations (60 to 620 ms) and 10 hand-written curves. No shared timing, so
   nothing feels like it belongs to the same product.
2. 63 transitions use the browser's plain `ease` / `linear`. Default easing is the clearest "nobody designed this" tell.
3. No springs. Everything moves on fixed curves, so a second click mid-animation snaps instead of carrying on.
4. Things leave with no motion: the song menu, Up next, toasts and rows set `hidden = true` and blink out, while
   they arrive with an animation. Arrival without departure feels broken.
5. Lists rebuild with `innerHTML` on every change, so reordering Up next or a playlist teleports rows instead of
   moving them. No continuity.
6. Three transitions animate `width` / `max-height` (layout every frame). Costly on mid phones and Chromebooks.
7. Reduced motion handled in 6 separate places, each covering only its own block.

**Visual**
8. 43 different font sizes (0.66rem to 4.2rem), mostly 0.68 to 0.86rem. No type scale, so hierarchy comes from
   tiny differences that read as noise.
9. Space Grotesk for everything, including 11px meta and body text. It's a display face; at small sizes its
   quirky shapes read as the default "AI startup" look.
10. Spacing uses 31 different values (1 to 76 px), off any grid.
11. 43 box-shadows, many one-layer `0 Npx Mpx rgba(0,0,0,.7)` on things that don't float. Heavy, muddy depth.
12. Radii from 1 to 18 px plus pills, with no rule for which goes where.
13. "Siri" glowing breathing caret, warm glow spills, glass on 22 surfaces: the glow-and-glass aesthetic every
    generated UI reaches for. It stays where it means something (the search caret is the product's signature),
    and goes where it's decoration.
14. Gradients used as fill on buttons and pills (24), another default tell.
15. Focus: some controls have a custom ring, others have none or the browser's.
16. No single accent. Amber appears as "problem" colour and in the mark, white elsewhere, so the eye can't tell
    what's live.

## System

### Motion
- **Springs for movement**, plain curves only for colour and opacity. `smooth` (no bounce) for rows and panels,
  `snappy` (tiny overshoot) for small things answering input, `page` for view-level changes, `bouncy` only for a
  confirmation landing. Each has a settle-time duration token so transitions never cut a spring short.
  CSS: `transition: transform var(--spring-smooth-dur) var(--spring-smooth)`.
- **Interruptible**: `motion.js` starts every animation from where the element is now.
- **Continuity**: things move from where they were (`flip` for lists, shared position for menus from their
  button). Nothing appears without coming from somewhere, nothing disappears without leaving.
- **Exits are faster than entrances** (`--dur-exit` 160 ms, ease-in) so the UI never waits on an animation.
- **Stagger** lists by 22 ms, capped at 10 items, so a long list still lands in under ~0.5 s.
- **Press**: buttons scale to `--press-scale` in `--dur-press` and spring back.
- **Only transform and opacity** animate. Layout changes (width, height) use FLIP or are instant.
- **Reduced motion**: the tokens switch to short cross-fades with no travel, so anything built on tokens is
  covered automatically.

### Type
- Display: Space Grotesk (the Cloak brand face) at title sizes only, tracked tight.
- Text: Instrument Sans (free, OFL) for everything read or clicked. Calm, slightly narrow, legible at 12px.
- Eight sizes: 11, 12, 13, 14, 16, 20, 28, 40. Weights 400, 500, 600 only.
- Tabular numbers on anything that counts or ticks.
- Small caps labels kept to section labels, tracked `--track-caps`.

### Space and shape
- 4 px grid, tokens `--s-1` to `--s-12`.
- Radii by role: 5 inner, 8 rows and buttons, 12 menus and cards, 16 panels, 6 / 10 album art, pill for chips.

### Colour and depth
- Warm neutrals stay (they're good). One accent, Limelight `#FFC27A` from the brand (tools/encore/brand.py):
  the one lit thing per screen, the playhead and what's playing. Keyboard focus uses a pale version of it.
- Shadows only on floating things, always two layers (contact + ambient): `--elev-1` to `--elev-3`, `--elev-art`.
- Surfaces on the page get tone and a hairline, not a shadow.

### States
Every control has designed hover, press, focus (one keyboard ring, `--focus-ring`), disabled
(`--disabled-opacity`), loading (skeleton sweep), empty and error. None left to browser defaults.

## DJ mode (0.7.0-alpha)

`apps/encore/dj/` (plan: `DJ-PLAN.md`). Its own full-screen layer over Encore, loaded on first open. Same tokens:
warm neutral surfaces with hairlines, amber only for the playhead, the playing deck's play button and the live beat
dot. Knobs and faders are drawn by `dj/ui.js` (no browser range styling); dB-style meters stay neutral and turn
`--danger-ink` only when clipping. Simple and Pro are one DOM: `[data-mode]` hides the `.pro` / `.simple-only`
parts. Phones get one deck at a time (tabs or a swipe) and sheets from the bottom.

## Covers (0.8.2-alpha)

Every square that shows a song's cover is a `.cover` box filled by app.js `setCover`: a record icon with the status
line's light passing over it while covers.js looks the cover up, then the art, or a still note when there is none.
Lists that change while you look at them keep their elements and update them; they never rebuild with `innerHTML`.

## Stems

`stems-view.js` + `stems.css`: one lane for a whole song, one per stem once it's separated. Lanes are kept and updated
in place. Separating slides the stems out from under the full song's lane: each starts with its waveform and settles
into its own. A lane's wave is the state of its volume (it sinks, a muted one is a dotted line), so its controls never
dim, move or go away, with Smart Mix on too. The playhead is amber; each lane keeps its own colour.

`waveform.js` draws bars only when their shape changes. Playing moves transforms and draws nothing.

Tests: `node --test tools/encore/stems.test.mjs` (and `dj.test.mjs`).
