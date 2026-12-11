/* Encore loading screen.

     import { loader } from './loader.js';
     ... load what the app needs ...
     loader.ready();            // the app is ready; the screen leaves when the status line is done, never sooner
     await loader.done;         // resolves once the loading screen is gone and #app is showing

   Order: the opening video (intro.js: notice, Encore, Powered by Cloak), then the lines, under the opening's last chord. Startup work waits for the intro too (nothing loads while it plays).
   Timing: each line holds for 2.6 s (the design system's status cadence). The screen always shows at least
   MIN_LINES lines, so it reads as a deliberate intro. If the app takes longer, it keeps going through the lines
   and leaves at the end of the line on screen once ready() was called: it never cuts a line short. */
import { played } from './intro.js';   // the opening plays first; the lines start as its picture ends

const LINES = ['Loading Encore', 'Tuning the instruments', 'Setting the levels', 'Warming up the stage', 'Almost there', 'Still tuning', 'Nearly ready'];
const HOLD = 2600;      // ms per line (design-system.html status(): setInterval 2600)
const MIN_LINES = 3;    // ≈ 7.8 s minimum
const LOOP_FROM = 4;    // when it runs long, cycle the later lines instead of starting over at "Loading Encore"

const host = document.querySelector('#loaderText');
const screen = document.querySelector('#loader');
const app = document.querySelector('#app');
let shown = 0, isReady = false, resolveDone;
const done = new Promise((r) => { resolveDone = r; });

function line(text) {
  const old = host.querySelector('span:not(.out)');
  if (old) { old.classList.add('out'); setTimeout(() => old.remove(), 200); }
  const n = document.createElement('span');
  n.textContent = text; n.setAttribute('data-t', text);
  host.appendChild(n);
}

function finish() {
  screen.classList.add('gone');
  if (app) app.hidden = false;
  setTimeout(() => { screen.remove(); resolveDone(); }, 340);
}

function tick() {
  if (isReady && shown >= MIN_LINES) return finish();   // the line on screen has had its full hold
  const i = shown < LINES.length ? shown : LOOP_FROM + ((shown - LOOP_FROM) % (LINES.length - LOOP_FROM));
  line(LINES[i]); shown++;
  setTimeout(tick, HOLD);
}
played.then(tick);

export const loader = { ready() { isReady = true; }, done };
