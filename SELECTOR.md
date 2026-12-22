# The selector since Ludo 0.8.1-alpha

Weston asked (Dec 22) for the selector's old look and behaviour from before the 0.5.0 redesign, in the new colours. `src/core/ring.js` is a port of the pre-0.5.0 cursor (`moveCursor`/`follow` in `src/app.js` at 7bda1a2):

- A ring of light that turns slowly (a compositor rotation of a conic square behind a stroke mask, 4 s a turn) with a soft glow. Old palette: white and ice blue. Now: white and the art's tint (`--h`, and `--h` + 80), as in 0.6.0-0.8.0.
- Stroke `max(2px, .22u)`, gap `max(2px, .34u)` on Console, as before; corners concentric with the item.
- A real move jumps: nudge toward the next item while fading out along the move (110 ms), then appear on it easing in from the side it came from (170 ms), a light sweeping through toward it. Moves under 24 px glide (exponential, k = 10) with a speed stretch and lean. Focus changing in place (a row sliding under it) leans 6 px toward the move and back (380 ms).
- A press tightens it to .955 and brightens it 1.6x (420 ms); a bump at the end of a row moves it with the item.
- Lite: no mask or glow, the whole ring fades on a jump. Reduce Motion: on the item at once, light still.
- A field inside a search box (`.flt`) gets the ring around the whole box, and fields drop their own outline while the ring shows.

The 0.7.0 notes below describe the selector that this replaced.

# Focus motion on Ludo 0.7.0-alpha

## Reference measurements

The supplied 1920 × 1080 screen recording lasts 23.097 seconds and contains 1,072 frames. It captures a YouTube player with variable frame intervals and repeated images. These are presentation timestamps, not input latency or native PS5 render times. Frame numbers start at 1.

The clearest home transfer is Share Factory to Astro’s Playroom. In a 1280 × 500 crop starting at (260, 180), the neighboring yellow Plus icon stays compact while the two active covers change size. Tracking the median x of bright yellow pixels separates the row translation from cover scaling. The top edge sample uses the brightest row mean across x 170–244, y 134–140, RGB channels averaged. It includes background and compression, so it only indicates relative brightness.

| Frame | Time (s) | Plus center x (px) | Edge sample (0–255) |
|---|---:|---:|---:|
| 931 | 20.550 | 395 | 106 |
| 932 | 20.563 | 396 | 38 |
| 934 | 20.598 | 362 | 25 |
| 936 | 20.633 | 335 | 25 |
| 937 | 20.653 | 323 | 32 |
| 939 | 20.688 | 320 | 33 |
| 941 | 20.723 | 319 | 39 |
| 945 | 20.793 | 319 | 76 |
| 949 | 20.862 | 319 | 122 |

The frame dims before most of the movement. Roughly 45% of the displacement is complete after 35 ms and 80% after 70 ms. The row settles around 160 ms, while the highlight continues recovering until about 300 ms. There is no clear overshoot. The selected outline spans about 120 px versus roughly 73 px for compact art, with a narrow, unevenly illuminated border. The trophy list at 0.87–1.39 s shows the lower outline fading, a brief intermediate selection, then the upper outline gaining contrast. The recording does not establish precise controller repeat timing or a complete reversal curve.

## Adaptation and checks

The redesigned Console keeps its wide title and focuses its action button. The selector follows that button instead of transplanting the reference's square geometry. The shelf uses a 160 ms deceleration. The edge dims to 9% and starts a 160 ms recovery 136 ms into the move. Interrupted moves reuse the rendered box, shorten travel and raise the minimum visibility to 28%. Those values and the idle lighting cycle are Ludo choices. Desktop retains its existing cover expansion. Lite drops idle lighting and reduced motion skips frame travel.

Headless Chromium at 1280 × 720, local server with external requests blocked, returning via `/?home`. In Console and Desktop, move from Encore to Store, down and back up, alternate left and right 12 times at about 48 ms intervals, continue at the boundary, then switch to mouse and back with reduced motion. A separate simulated Gamepad API run held right, reversed across the shelf and navigated to Sign in and the top tabs. The mouse hid the frame and reduced motion kept the edge at full strength. An initial recording exposed an empty outline during title entry. Starting the face at 68% opacity kept the action visible on the second capture.

In the final Console trace the button reached its resting x by 150 ms and edge opacity reached 99% at 300 ms, relative to the first sampled frame of that step. Across 233 samples the callback intervals had a 17 ms median, 34 ms 95th percentile and 67 ms maximum. This does not establish sustained 60 FPS. Physical controllers and Chromebook hardware were not tested.
