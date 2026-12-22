/* Controllers. Reads every connected pad (standard mapping) while Ludo is in front, turns buttons and sticks into
   named presses, and repeats a held direction with acceleration. While a game has the screen nothing here runs:
   the controller is the game's.

   Sticks: a press starts past 0.6 and ends under 0.4, and a stick only counts once it's been seen at rest, so a
   drifting or half-pushed stick never moves anything or switches the shell. */
import { S } from './state.js';
import { prefs } from './prefs.js';
import { haptics } from '../haptics.js';
import * as ds from '../dualsense.js';
import { kindOf } from '../setup.js';

const BTN = { 0: 'ok', 1: 'back', 2: 'options', 3: 'alt', 4: 'prev', 5: 'next', 6: 'pageup', 7: 'pagedown', 8: 'quick', 9: 'menu', 10: 'focusPrev', 11: 'focusNext', 12: 'up', 13: 'down', 14: 'left', 15: 'right' };
const REPEAT = new Set(['up', 'down', 'left', 'right', 'pageup', 'pagedown']);
const FIRST = 340, FASTEST = 62, SLOWEST = 150;
const IN = .6, OUT = .4, REST = .25;

const pads = () => (navigator.getGamepads ? [...navigator.getGamepads()] : []).filter((p) => p && p.connected !== false);
export const connected = () => pads().length > 0 || !!hidKeys;
export const kind = () => { const p = pads()[0]; return p ? kindOf(p.id) : hidKeys ? 'dualsense' : null; };

let cfg = null;                    // { parked(), press(name, { repeat }), scroll(dy), setupHid() }
const held = new Map();            // name -> { next, n }
const sticks = new Map();          // pad index -> { rest, dir }
let seed = false, latch = false, on = false;

function stick(gp) {
  const s = sticks.get(gp.index) || { rest: false, dir: '' }; sticks.set(gp.index, s);
  const [x = 0, y = 0] = gp.axes, ax = Math.abs(x), ay = Math.abs(y);
  if (Math.max(ax, ay) < REST) s.rest = true;
  if (s.dir && Math.max(ax, ay) < OUT) s.dir = '';
  if (s.rest && Math.max(ax, ay) > IN) s.dir = ax > ay ? (x > 0 ? 'right' : 'left') : (y > 0 ? 'down' : 'up');
  return s.dir;
}
function poll(t) {
  const down = new Set(), hid = cfg.setupHid();
  let scroll = 0;
  for (const gp of pads()) {
    if (hidKeys && kindOf(gp.id) === 'dualsense') continue;      // open over WebHID: read from its own reports instead
    gp.buttons.forEach((b, i) => { if (BTN[i] && (b.pressed || b.value > .5)) down.add(BTN[i]); });
    const d = stick(gp); if (d) down.add(d);
    const ry = gp.axes[3] || 0; if (Math.abs(ry) > .3 && sticks.get(gp.index).rest) scroll = (ry - Math.sign(ry) * .3) / .7;
  }
  if (hidKeys) hidKeys.forEach((i) => BTN[i] && down.add(BTN[i]));
  // The button that opened the quick menu from inside a game may still be down when Ludo starts seeing the pad:
  // it counts as held, not as a new press.
  if (latch && !down.has('quick')) latch = false;
  if (latch && !held.has('quick')) held.set('quick', { next: Infinity, n: 0 });
  if (seed || hid) { seed = false; held.clear(); down.forEach((k) => held.set(k, { next: Infinity, n: 0 })); }
  else for (const k of down) {
    const h = held.get(k);
    if (!h) { held.set(k, { next: t + FIRST, n: 0 }); haptics.fromPad(k); cfg.press(k, { repeat: false }); }
    else if (REPEAT.has(k) && t >= h.next) { h.n++; h.next = t + Math.max(FASTEST, SLOWEST - h.n * 11); haptics.fromPad(k); cfg.press(k, { repeat: true }); }
  }
  for (const k of [...held.keys()]) if (!down.has(k)) held.delete(k);
  if (scroll && !cfg.parked()) cfg.scroll(scroll * 22);
}
function run(t) {
  if (cfg.parked() || !connected()) { on = false; return; }
  poll(t); requestAnimationFrame(run);
}
export function wake({ seeded = false } = {}) {
  if (seeded) { seed = true; held.clear(); }
  if (!on && cfg && !cfg.parked() && connected()) { on = true; requestAnimationFrame(run); }
}
export const latchQuick = () => { latch = true; };
export const anyDown = () => pads().some((p) => p.buttons.some((b) => b.pressed));

export function initPads(o) {
  cfg = o;
  addEventListener('gamepadconnected', (e) => {
    S.pad = kindOf(e.gamepad.id); dsUnpaired = false;
    wake();                        // no seed: browsers announce a pad on its first press, and that press should count
    o.connected(e.gamepad); dsOpen();
  });
  addEventListener('gamepaddisconnected', (e) => { sticks.delete(e.gamepad.index); S.pad = kind(); o.disconnected(e.gamepad); });
  S.pad = kind();
  wake();
}

/* ---------- DualSense over WebHID (haptics) ----------
   Its rumble only ever goes over WebHID (haptics.js says why):
   - a game has it: through the game's own driver;
   - otherwise Ludo opens the paired pad itself, only while no game frame is up, and hands it back before one
     loads. While Ludo has it, its buttons come from the pad's own reports (some systems, ChromeOS among them,
     stop feeding the Gamepad API to a pad that's open over WebHID).
   A DualSense that was never paired over WebHID gets no haptics (controller setup pairs it). */
let ctl = null, busy = null, hidKeys = null, dsUnpaired = false, frame = () => null;
export const setFrame = (f) => { frame = f; };       // the running game's iframe, if any
export const gameHasPad = () => { try { const P = frame()?.contentWindow?.LT_PAD; return P && P.paired ? P : null; } catch (e) { return null; } };
export function dsOpen() {
  if (busy) return busy;
  if (ctl || !ds.supported || frame() || S.phase !== 'home' || !haptics.dualsenseConnected()) return;
  if (prefs.menuHaptics === false && prefs.noticeHaptics === false) return;
  busy = (async () => {
    const dev = await ds.paired(); dsUnpaired = !dev; if (!dev || frame()) return;
    const c = await ds.open(dev, (set) => { if (ctl === c) { hidKeys = set; wake(); } });
    if (frame()) { await c.close(); return; }        // a game turned up while we were opening it
    ctl = c; hidKeys = new Set(); wake({ seeded: true });
  })().catch((e) => console.warn('Ludo: DualSense', e)).finally(() => { busy = null; });
  return busy;
}
export async function dsRelease() {
  if (!ctl && !busy) return;
  const c = ctl; ctl = null; hidKeys = null; seed = true;
  if (c) try { await c.close(); } catch (e) {}
}
if (navigator.hid) navigator.hid.addEventListener('disconnect', () => { if (ctl) { ctl = null; hidKeys = null; seed = true; } });
haptics.via('dualsense', (pat) => {
  const P = gameHasPad();
  if (P) { pat.forEach(([t, d, s, w]) => { const pan = (w - s) / ((w + s) || 1); P.tap({ f: 110 + 60 * pan, f1: 160 + 80 * pan, a: Math.min(1, Math.max(s, w) * .85), dur: Math.max(d, 25) / 1000, pan: pan * .9, delay: t / 1000 }); }); return true; }
  const play = () => { const c = ctl; if (c) pat.forEach(([t, d, s, w]) => setTimeout(() => ctl === c && c.rumble(Math.round(s * 255), Math.round(w * 255), Math.max(d, 30)), t)); };
  if (ctl) { play(); return true; }
  if (haptics.dualsenseConnected() && !dsUnpaired && !frame()) { const q = dsOpen(); if (q) q.then(play); return true; }
  return false;                    // never the Gamepad API for a DualSense: haptics.js leaves it out
});
// the quick menu opening and closing, felt in the hands
export function pulse(open) {
  const P = gameHasPad();
  if (P) {
    if (open) { P.tap({ f: 90, f1: 170, a: .55, dur: .08, pan: -.6 }); P.tap({ f: 130, f1: 230, a: .6, dur: .1, pan: .6, delay: .08 }); }
    else { P.tap({ f: 210, f1: 120, a: .5, dur: .08, pan: .6 }); P.tap({ f: 150, f1: 70, a: .5, dur: .11, pan: -.6, delay: .07 }); }
    return;
  }
  const buzz = (o) => pads().forEach((p) => kindOf(p.id) !== 'dualsense' && p.vibrationActuator?.playEffect?.('dual-rumble', o).catch(() => {}));
  if (open) { buzz({ duration: 70, strongMagnitude: .15, weakMagnitude: .6 }); setTimeout(() => buzz({ duration: 90, strongMagnitude: .3, weakMagnitude: .8 }), 110); }
  else { buzz({ duration: 70, strongMagnitude: .45, weakMagnitude: .3 }); setTimeout(() => buzz({ duration: 80, strongMagnitude: .3, weakMagnitude: .1 }), 100); }
}
