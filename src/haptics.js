/* Controller haptics for Ludo's menus and notices.
   - DualSense: only ever over WebHID (the drivers set with `via`: the game's own driver while a game frame has
     the pad, otherwise Ludo's own connection). Never the Gamepad API's rumble: Chrome's rumble report fights
     the WebHID connection the game keeps open, which knocks the pad back to its basic mode (generic gamepad,
     red light bar).
   - Other controllers (Xbox, DualShock 4, generic): the Gamepad API's rumble, for notices only.
   - Menu haptics (Settings › Controllers, and asked in controller setup), DualSense only: a light, sharp click
     when the selector moves, a firmer one to select. Only when the move came from the controller, never the
     keyboard or mouse, and never more than one click per 45 ms however fast the selector repeats.
   - Notice haptics: one pattern per type. Critical buzzes hard and long; the rest are a tap or two.
   A pattern is a list of pulses: [start ms, length ms, strong (left, low) 0..1, weak (right, high) 0..1]. */
import { prefs } from './settings.js';

const P = {
  nav:      [[0, 12, 0, 0.34]],
  select:   [[0, 20, 0.22, 0.5]],
  back:     [[0, 16, 0.3, 0.12]],
  general:  [[0, 45, 0.18, 0.5], [130, 55, 0.12, 0.6]],
  info:     [[0, 32, 0, 0.45], [105, 32, 0, 0.45], [210, 32, 0, 0.45]],
  status:   [[0, 150, 0.35, 0.3], [240, 60, 0.2, 0.4]],
  update:   [[0, 40, 0.15, 0.45], [110, 40, 0.15, 0.45]],
  critical: [[0, 110, 1, 1], [160, 110, 1, 0.6], [320, 110, 1, 1], [480, 110, 0.6, 1],
             [700, 90, 1, 1], [830, 90, 1, 1], [960, 90, 1, 1], [1150, 380, 1, 1]],
};
const isDS = (id = '') => /dualsense/i.test(id) || (/054c/i.test(id) && /(0ce6|0df2)/i.test(id));
const all = () => (navigator.getGamepads ? [...navigator.getGamepads()] : []).filter(Boolean);
// pads the Gamepad API may rumble: never a DualSense
const pads = () => all().filter((p) => p.vibrationActuator && !isDS(p.id));
export const dualsenseConnected = () => all().some((p) => isDS(p.id));
let padAt = -1e9, lastMenu = 0, timers = [];
const drivers = {};   // name -> fn(pattern) that returns true if it played it (the game's driver, setup's open pad)

// Returns true if something played it.
function play(pat, menu) {
  timers.forEach(clearTimeout); timers = [];
  for (const f of Object.values(drivers)) { try { if (f && f(pat)) return true; } catch (e) {} }
  if (menu) return false;   // menu clicks are DualSense-only
  const ps = pads(); if (!ps.length) return false;
  pat.forEach(([t, d, s, w]) => timers.push(setTimeout(() => ps.forEach((p) =>
    p.vibrationActuator.playEffect('dual-rumble', { duration: d, strongMagnitude: s, weakMagnitude: w }).catch(() => {})), t)));
  return true;
}

export const haptics = {
  dualsenseConnected,
  // the controller just pressed something (called by the pad poll right before it acts on the press)
  fromPad() { padAt = performance.now(); },
  menu(kind) {
    if (prefs.menuHaptics === false || performance.now() - padAt > 250) return;
    const t = performance.now(); if (t - lastMenu < 45) return; lastMenu = t;
    play(P[kind] || P.nav, true);
  },
  notice(kind) { if (prefs.noticeHaptics !== false) play(P[kind] || P.general); },
  // try `fn(pattern)` before the Gamepad API; it returns true if it played it. null removes it.
  via(name, fn) { drivers[name] = fn; },
  preview(kind) { return play(P[kind] || P.nav); },
  // Settings › Controllers › Test Vibration
  test() { return play([[0, 260, 0.7, 0.5]]); },
};
