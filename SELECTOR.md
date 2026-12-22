# Focus motion on Ludo 0.8.1-alpha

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

## Current implementation

The classic rotating light, art tint, stroke, gap, glow and press feedback are retained. The frame wraps the entire search box with one outline. All distances use a directional wipe, including small moves in Lite mode.

The frame stays at the outgoing control during an 85 ms gradient wipe. It changes bounds while transparent and reveals the incoming control in the same direction over 130 ms. The new control receives its highlight after the reveal. These timings are Ludo choices. The measured shelf motion above is separate from the outline animation.

Logical focus (`data-on`) updates immediately so Enter or the controller confirm button always acts on the latest destination. Only the visual highlight (`data-lit`) waits. A direction change consumes the remaining visible portion of the old outline and replaces the pending destination. Reduced motion bypasses the wipe. Pointer input uses native hover and editing.

## Navigation checks

- Use arrows or the D-pad for spatial movement. On cards with a separate primary action, Right enters the action and Left returns to the card.
- Tab and Shift+Tab cycle within the active page or overlay. Clicking the right or left controller stick does the same. Disabled items and outgoing views are skipped.
- Type into a clicked field, a controller-selected field and the on-screen keyboard. Check that letters bound to shortcuts, spaces, caret keys and Backspace edit the text. Enter completes the on-screen keyboard.
- Run `node tools/shelltest/run.js inputs` with Playwright Chromium for the focused regression tests. The complete suite also exercises simulated controllers, the different layouts, mock accounts and the quick menu.
