/* Connecting a controller: how to pair each kind, and a DualSense's extras (haptics, adaptive triggers, light bar),
   which need its WebHID pairing once. Asked at start-up only when a DualSense is there and not paired yet; any time
   from Settings › Controllers. */
import { S, redraw } from '../core/state.js';
import { html } from '../core/dom.js';
import { mark } from '../core/glyphs.js';
import { openForm, closeForm, step } from './forms.js';
import { kindOf, padName, quickBtn } from '../setup.js';
import * as ds from '../dualsense.js';
import * as pad from '../core/pad.js';
import { haptics } from '../haptics.js';
import { prefs, save } from '../core/prefs.js';
import { toast } from '../core/overlays.js';
import { layer } from '../core/state.js';
import { sfx } from '../sfx.js';

const GUIDE = {
  ps: ['Connect a PlayStation controller', ['With a cable: plug it in over USB, then press the PS button.', 'Wireless DualSense: hold Create and PS together until the light bar flashes, then choose DualSense Wireless Controller in Bluetooth settings.', 'Wireless DualShock 4: hold Share and PS together until the light bar flashes, then choose Wireless Controller in Bluetooth settings.']],
  xbox: ['Connect an Xbox controller', ['With a cable: plug it in over USB, then press the Xbox button.', 'Wireless: turn it on, then hold the small Pair button on the top edge until the Xbox button flashes quickly.', 'Choose Xbox Wireless Controller in Bluetooth settings.']],
  other: ['Connect a controller', ['With a cable: plug it in over USB.', 'Wireless: put it in pairing mode (its manual says how), then choose it in Bluetooth settings.', 'Most controllers work. Ones made for Windows (XInput) work best.']],
};
const pads = () => (navigator.getGamepads ? [...navigator.getGamepads()] : []).filter((p) => p && p.connected);
const steps = (L) => html`<ol class="steps">${L.map((x) => html`<li>${x}</li>`)}</ol>`;
const tip = (k) => `In a game, hold ${quickBtn(k)} for the quick menu.`;
let ctl = null, trig = [0, 0], waiting = false;

function choose() {
  waiting = true;
  step({ icon: 'pad', title: 'Which controller?', text: 'Pick yours for the steps. If it’s already connected, press any button on it.', back: finish, list: true,
    btns: [{ label: 'PlayStation', run: () => guide('ps') }, { label: 'Xbox', run: () => guide('xbox') }, { label: 'Something else', run: () => guide('other') }] });
}
const guide = (t) => { waiting = true; step({ icon: 'pad', title: GUIDE[t][0], body: html`${steps(GUIDE[t][1])}<p>Then press any button on it. This page moves on by itself.</p>`, back: choose, btns: [{ label: 'Done', run: finish }] }); };
function found(gp) {
  waiting = false; const k = kindOf(gp.id); sfx.pad();
  if (k === 'dualsense') return ds.paired().then((p) => p ? all(k) : ds.supported ? intro() : step({ icon: 'pad', title: 'DualSense connected', text: 'It works for everything. HD haptics, adaptive triggers and the light bar need Chrome or Edge.', btns: [{ label: 'Continue', run: finish }] }));
  all(k);
}
const all = (k) => step({ icon: 'check', title: `${padName(k)} connected`, text: `You’re all set. ${tip(k)}`, btns: [{ label: 'Continue', run: finish }] });
addEventListener('gamepadconnected', (e) => { if (waiting && layer('form')) found(e.gamepad); });

/* ---------- DualSense ---------- */
function intro() {
  waiting = false;
  step({ icon: 'pad', title: 'Set up your DualSense', text: 'Choose Set Up, then pick DualSense Wireless Controller in the window your browser opens. Browsers want a click or a key press for this, so use one of those.', back: finish,
    body: html`<ul class="perks"><li><b>HD haptics</b>Feel the road and every step</li><li><b>Adaptive triggers</b>Push-back in L2 and R2</li><li><b>Light bar</b>Colours that follow the game</li></ul>`,
    btns: [{ label: 'Set Up', run: pair }, { label: 'Not Now', ghost: true, run: finish }] });
}
async function pair() {
  let dev;
  try { dev = await ds.pair(); } catch (e) { if (e && e.name === 'SecurityError') { sfx.error(); return toast('Click Set Up with the mouse, or press Enter on a keyboard'); } console.warn(e); }
  if (!dev) { sfx.error(); return toast('No DualSense was picked. Try Set Up again'); }
  try { ctl = await ds.open(dev, buttons); } catch (e) { console.warn(e); sfx.error(); return toast('Couldn’t open the DualSense. Try again'); }
  sfx.pad(); ctl.light(255, 91, 46); ctl.leds(0x04); ctl.rumble(90, 90, 120);
  step({ icon: 'pad', title: 'Light bar', text: 'It’s glowing Ludo’s ember, and the light under the touchpad shows you’re player 1. Games change its colour as you play.', btns: [{ label: 'Next', run: feel }] });
}
function feel() {
  setTimeout(() => ctl && ctl.pulses(), 300);
  step({ icon: 'pulse', title: 'Haptics', text: 'Hold the controller. You’ll feel a pulse in the left grip, then the right.', btns: [{ label: 'Next', run: triggers }, { label: 'Feel It Again', run: () => ctl.pulses() }] });
}
function triggers() {
  ctl.triggers(true);
  step({ icon: 'pad', title: 'Adaptive triggers', text: 'Pull L2 and R2. Feel them push back?', body: html`<div class="trigs"><i></i><i></i></div>`, btns: [{ label: 'Next', run: () => { ctl.triggers(false); clicks(); } }] });
}
function clicks() {
  haptics.via('setup', (pat) => { const [, d, s, w] = pat[0]; ctl && ctl.rumble(Math.round(s * 255), Math.round(w * 255), d); return !!ctl; });
  const set = (v) => { prefs.menuHaptics = v; save(); finish(); };
  step({ icon: 'pulse', title: 'Menu haptics', text: `A light click as you move around Ludo, and a firmer one when you select. Your DualSense is ready. ${tip('dualsense')}`, btns: [{ label: 'Keep Them On', run: () => set(true) }, { label: 'Turn Off', run: () => set(false) }] });
  setTimeout(() => haptics.preview('select'), 250);
}
// the controller's own reports while it's open here: they drive the form and show the trigger pulls
let prev = new Set(), press = () => {};
function buttons(set, an) {
  const k = { 0: 'ok', 1: 'back', 12: 'up', 13: 'down', 14: 'left', 15: 'right' };
  set.forEach((b) => { if (!prev.has(b) && k[b]) press(k[b]); }); prev = set;
  document.querySelectorAll('.trigs i').forEach((n, i) => n.style.setProperty('--v', i ? an.r2 : an.l2));
}
async function finish() { waiting = false; if (ctl) { const c = ctl; ctl = null; haptics.via('setup', null); await c.close(); } closeForm(); pad.dsOpen(); }
export const hidOpen = () => !!ctl;
export const setPress = (f) => { press = f; };
export const pairFlow = () => openForm(choose);
// at power on: only when a DualSense is there and its extras aren't set up yet
export async function pairIfNew() { const gp = pads()[0]; if (gp && kindOf(gp.id) === 'dualsense' && ds.supported && !(await ds.paired())) await openForm(intro); }
