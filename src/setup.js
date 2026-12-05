/* Controller setup, between power on and the boot animation (PS5 style).
   - A controller is already connected: no prompt, unless it's a DualSense that isn't paired for its extras yet;
     then a short walk-through pairs it over WebHID and shows off the light bar, haptics and adaptive triggers.
   - No controller: pick the kind (PS5 / PS4, Xbox, Other), follow the directions, press a button on it.
   Skip is always there. Keys, controller and mouse all work. */
import * as ds from './dualsense.js';
import { haptics } from './haptics.js';
import { prefs, save } from './settings.js';

export function kindOf(id = '') {
  id = id.toLowerCase();
  if ((/054c/.test(id) && /(0ce6|0df2)/.test(id)) || /dualsense/.test(id)) return 'dualsense';
  if (/xbox|xinput|045e/.test(id)) return 'xbox';
  if (/054c/.test(id) || /dualshock|wireless controller/.test(id)) return 'dualshock';
  return 'generic';
}
// the button held for Ludo's quick menu in a game (standard button 8), by what it's called on that controller
export const quickBtn = (k) => ({ dualsense: 'Create', dualshock: 'Share', xbox: 'View' }[k] || 'Select / View');
// the button's own symbol, as printed on that controller
const BTN = {
  dualsense: '<svg viewBox="0 0 24 24"><path d="M8 17l8.5-8.5"/><path d="M5.5 9.5L7 11M9.5 5.5L11 7M5 5l2 2"/></svg>',
  dualshock: '<svg viewBox="0 0 34 24"><rect x="12.5" y="9" width="9" height="13" rx="4.5"/><text x="17" y="6.4">SHARE</text></svg>',
  xbox: '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="11" height="9" rx="1.6"/><rect x="9" y="10" width="11" height="9" rx="1.6" class="fl"/></svg>',
  generic: '<svg viewBox="0 0 24 24"><rect x="5" y="8" width="14" height="8" rx="4"/></svg>',
};
const btnChip = (k) => `<span class="su-key su-key-${BTN[k] ? k : 'generic'}">${BTN[k] || BTN.generic}</span>`;
const quickTip = (k) => `<p class="su-tip">${btnChip(k)}<span><b>Tip:</b> in a game, hold <b>${quickBtn(k)}</b> to open the quick menu: go back to Ludo’s home screen or exit full screen.</span></p>`;
export const padName = (k) => ({ dualsense: 'DualSense', dualshock: 'DualShock 4', xbox: 'Xbox controller' }[k] || 'Controller');
const pads = () => (navigator.getGamepads ? [...navigator.getGamepads()] : []).filter((p) => p && p.connected);

const I = {
  pad: '<svg viewBox="0 0 48 48"><path d="M15 15h18a8 8 0 0 1 7.7 5.8l2.6 9.4a4.6 4.6 0 0 1-7.9 4.3L31 30H17l-4.4 4.5a4.6 4.6 0 0 1-7.9-4.3l2.6-9.4A8 8 0 0 1 15 15z"/><path d="M15 20v6M12 23h6"/><circle cx="32" cy="20.5" r="1.6" class="f"/><circle cx="36" cy="24.5" r="1.6" class="f"/></svg>',
  ps: '<svg viewBox="0 0 48 48"><path d="M14 14h20c4 0 7 2.4 8 6l2.4 9.6c.9 3.6-1.6 6.6-4.6 6.6-1.7 0-3-.8-4-2.2L32.5 30h-17L12.2 34c-1 1.4-2.3 2.2-4 2.2-3 0-5.5-3-4.6-6.6L6 20c1-3.6 4-6 8-6z"/><circle cx="18.5" cy="26" r="3" /><circle cx="29.5" cy="26" r="3"/><path d="M13 18.5v4M11 20.5h4"/><circle cx="35" cy="18.5" r="1.3" class="f"/><circle cx="35" cy="22.5" r="1.3" class="f"/><circle cx="33" cy="20.5" r="1.3" class="f"/><circle cx="37" cy="20.5" r="1.3" class="f"/><path d="M20 15.5h8" /></svg>',
  xbox: '<svg viewBox="0 0 48 48"><path d="M13 15h22c4 0 6.5 2.3 7.5 5.8l2.8 10c.9 3.3-1.4 6.2-4.4 6.2-1.6 0-2.9-.7-3.9-2L33.5 31h-19L11 35c-1 1.3-2.3 2-3.9 2-3 0-5.3-2.9-4.4-6.2l2.8-10C6.5 17.3 9 15 13 15z"/><circle cx="14" cy="21" r="2.6"/><circle cx="29.5" cy="26.5" r="2.6"/><path d="M19 25v4M17 27h4"/><circle cx="35" cy="19.3" r="1.3" class="f"/><circle cx="35" cy="23.3" r="1.3" class="f"/><circle cx="33" cy="21.3" r="1.3" class="f"/><circle cx="37" cy="21.3" r="1.3" class="f"/><circle cx="24" cy="19" r="2" class="f"/></svg>',
  light: '<svg viewBox="0 0 48 48"><path d="M10 30c4-5 9-8 14-8s10 3 14 8"/><path d="M14 34c3-3.5 6.5-5 10-5s7 1.5 10 5" class="lit"/><path d="M24 10v5M13 14l3 4M35 14l-3 4"/></svg>',
  wave: '<svg viewBox="0 0 48 48"><path d="M6 24h5l3-8 5 16 5-20 5 20 5-16 3 8h5"/></svg>',
  trig: '<svg viewBox="0 0 48 48"><path d="M17 38V20a7 7 0 0 1 14 0v18"/><path d="M17 27h14"/><path d="M24 6v6M20 9l4 4 4-4"/></svg>',
  check: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="17"/><path d="M16 24.5l5.5 5.5L32.5 19"/></svg>',
};
const GUIDE = {
  ps: { title: 'Connect a PS5 or PS4 controller', icon: I.ps, steps: [
    ['With a cable', 'Plug the controller into this computer with a USB cable, then press the <b>PS</b> button.'],
    ['Wireless (DualSense)', 'Hold <b>Create</b> and the <b>PS</b> button together until the light bar flashes, then choose <b>DualSense Wireless Controller</b> in this computer’s Bluetooth settings.'],
    ['Wireless (DualShock 4)', 'Hold <b>Share</b> and the <b>PS</b> button together until the light bar flashes, then choose <b>Wireless Controller</b> in this computer’s Bluetooth settings.'],
  ] },
  xbox: { title: 'Connect an Xbox controller', icon: I.xbox, steps: [
    ['With a cable', 'Plug the controller in with a USB cable, then press the <b>Xbox</b> button.'],
    ['Wireless', 'Turn it on with the <b>Xbox</b> button, then hold the small <b>Pair</b> button on the top edge until the Xbox button flashes quickly.'],
    ['Then', 'Choose <b>Xbox Wireless Controller</b> in this computer’s Bluetooth settings.'],
  ] },
  other: { title: 'Connect a controller', icon: I.pad, steps: [
    ['With a cable', 'Plug the controller into this computer with a USB cable.'],
    ['Wireless', 'Put the controller in pairing mode (see its manual), then choose it in this computer’s Bluetooth settings.'],
    ['Then', 'Most controllers work. Ones made for Windows (XInput) work best.'],
  ] },
};

export function createSetup({ el, sfx, toast }) {
  let S = null;         // { view, i, done, type, dev, ctl }
  const esc = (x) => String(x).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

  function view(v, html, btns, focus = 0) {
    S.view = v; S.btns = btns; S.i = Math.min(focus, btns.length - 1);
    el.innerHTML = `<div class="su-card su-${v}">${html}<div class="su-btns">${btns.map((b, i) => `<button class="btn ${b.ghost ? 'ghost' : 'primary'}${b.opt ? ' su-opt' : ''}" data-i="${i}">${b.html || esc(b.label)}</button>`).join('')}</div></div>`;
    el.querySelectorAll('[data-i]').forEach((n) => n.addEventListener('click', () => { S.i = +n.dataset.i; paint(); act(); }));
    el.querySelector('.su-card').animate([{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.22,.61,.36,1)' });
    paint();
  }
  function paint() { el.querySelectorAll('[data-i]').forEach((n, i) => n.classList.toggle('focus', i === S.i)); }
  function act() { const b = S.btns[S.i]; if (!b) return; sfx.select(); b.run(); }
  const head = (icon, title, text) => `<div class="su-ico">${icon}</div><h2>${title}</h2>${text ? `<p class="su-text">${text}</p>` : ''}`;

  /* ---- no controller ---- */
  function choose() {
    view('choose', head(I.pad, 'Connect a controller', 'Ludo is best with a controller. Which one are you using?'), [
      { opt: true, html: `${I.ps}<span>PS5 / PS4</span>`, run: () => guide('ps') },
      { opt: true, html: `${I.xbox}<span>Xbox</span>`, run: () => guide('xbox') },
      { opt: true, html: `${I.pad}<span>Other</span>`, run: () => guide('other') },
      { label: 'Skip', ghost: true, run: () => finish() },
    ]);
  }
  function guide(t) {
    const g = GUIDE[t]; S.type = t;
    view('guide', `${head(g.icon, g.title)}<ol class="su-steps">${g.steps.map(([a, b], i) => `<li><i>${i + 1}</i><div><b class="su-st">${a}</b><span>${b}</span></div></li>`).join('')}</ol>
      <p class="su-wait"><span class="su-spin"></span>Waiting for your controller… press any button on it once it’s connected.</p>`, [
      { label: 'Back', ghost: true, run: () => choose() },
      { label: 'Skip', ghost: true, run: () => finish() },
    ], 1);
  }
  function found(gp) {
    const k = kindOf(gp.id);
    sfx.pad();
    const more = k === 'dualsense' && ds.supported;
    view('found', head(I.check, `${padName(k)} connected`, more ? 'Next, let’s turn on its extras.' : 'You’re all set.') + (more ? '' : quickTip(k)), []);
    setTimeout(() => { if (S && S.view === 'found') next(k); }, more ? 1500 : 3800);
  }
  async function next(k) {
    if (k === 'dualsense' && !(await ds.paired())) return ds.supported ? dsIntro() : dsUnsupported();
    finish();   // menu haptics are DualSense-only and asked in its walk-through (dsDone)
  }
  // menu haptics (DualSense, while setup has it open): on by default, one press to turn off (Settings › Controllers has it too)
  function hapticsStep() {
    if (S.ctl) haptics.via('setup', (pat) => { const [, d, s, w] = pat[0]; S && S.ctl && S.ctl.rumble(Math.round(s * 255), Math.round(w * 255), d); return true; });
    const set = (v) => { prefs.menuHaptics = v; try { save(); } catch (e) {} };
    view('hx', head(I.wave, 'Menu haptics', 'A light click in your hands as you move around Ludo, and a firmer one when you select. Move between the buttons to feel it.'), [
      { label: 'Keep Them On', run: () => { set(true); finish(); } },
      { label: 'Turn Off', ghost: true, run: () => { set(false); finish(); } },
    ]);
    setTimeout(() => haptics.preview('select'), 250);
  }

  /* ---- DualSense ---- */
  function dsIntro() {
    view('ds', `${head(I.ps, 'Set up your DualSense', 'Turn on the features that make it a DualSense.')}
      <ul class="su-feat"><li>${I.wave}<b>HD haptics</b><span>Feel the road, footsteps and every shot</span></li><li>${I.trig}<b>Adaptive triggers</b><span>Resistance in L2 and R2</span></li><li>${I.light}<b>Light bar</b><span>Colours that follow the game</span></li></ul>
      <p class="su-hint">Choose <b>Set Up</b>, then pick <b>DualSense Wireless Controller</b> in the window your browser opens and choose <b>Connect</b>. Your browser needs a click or a key press for this.</p>`, [
      { label: 'Set Up', run: () => dsPair() },
      { label: 'Not Now', ghost: true, run: () => finish() },
    ]);
  }
  function dsUnsupported() {
    view('ds', head(I.ps, 'DualSense features need Chrome or Edge', 'Your controller works for everything. HD haptics, adaptive triggers and the light bar need a browser with WebHID: Chrome or Edge.') + quickTip('dualsense'), [{ label: 'Continue', run: () => finish() }]);
  }
  async function dsPair() {
    let dev;
    try { dev = await ds.pair(); }
    catch (e) {
      if (e && e.name === 'SecurityError') { sfx.error(); return toast('Click Set Up with the mouse, or press Enter on a keyboard'); }
      console.warn(e);
    }
    if (!dev) { sfx.error(); return toast('No DualSense was picked. Try Set Up again'); }
    try { S.ctl = await ds.open(dev, padButtons); }
    catch (e) { console.warn(e); sfx.error(); toast('Couldn’t open the DualSense. Try again'); return; }
    sfx.pad(); dsLight();
  }
  function dsLight() {
    S.ctl.light(124, 92, 255); S.ctl.leds(0x04);
    view('dsl', head(I.light, 'Light bar', 'Your light bar now glows Ludo purple, and the light under the touchpad shows you’re player 1. Games change its colour as you play.'), [{ label: 'Next', run: () => dsHaptics() }]);
    S.ctl.rumble(90, 90, 120);
  }
  function dsHaptics() {
    view('dsh', head(I.wave, 'Haptics', 'Hold the controller. You’ll feel a pulse on the left grip, then the right. In game the DualSense plays the full HD haptics.'), [
      { label: 'Next', run: () => dsTriggers() },
      { label: 'Feel It Again', ghost: true, run: () => S.ctl.pulses() },
    ]);
    setTimeout(() => S && S.ctl && S.ctl.pulses(), 300);
  }
  function dsTriggers() {
    S.ctl.triggers(true);
    view('dst', `${head(I.trig, 'Adaptive triggers', 'Pull <b>L2</b> and <b>R2</b>. Feel them push back? Games use this for brakes, bowstrings and trigger pulls.')}<div class="su-trigs"><span><i></i>L2</span><span><i></i>R2</span></div>`, [{ label: 'Next', run: () => dsDone() }]);
  }
  function dsDone() {
    S.ctl.triggers(false);
    view('dsd', head(I.check, 'Your DualSense is ready', 'You can pair it again any time from the game’s settings.') + quickTip('dualsense'), [{ label: 'Continue', run: () => hapticsStep() }]);
  }
  // the pad's own reports (open over WebHID): drive the screen with them and show the trigger pulls
  let prev = new Set();
  function padButtons(set, an) {
    if (!S) return;
    const k = { 0: 'Enter', 1: 'Escape', 12: 'ArrowUp', 13: 'ArrowDown', 14: 'ArrowLeft', 15: 'ArrowRight' };
    set.forEach((b) => { if (!prev.has(b) && k[b]) { haptics.fromPad(k[b]); key(k[b]); } });
    prev = set;
    const t = el.querySelectorAll('.su-trigs i'); if (t.length) { t[0].style.width = an.l2 * 100 + '%'; t[1].style.width = an.r2 * 100 + '%'; }
  }

  async function finish() {
    if (!S || S.closing) return; S.closing = true;
    const ctl = S.ctl; if (ctl) { haptics.via('setup', null); await ctl.close(); }
    const done = S.done; S = null;
    el.classList.remove('on');
    done();
  }
  function onPad(e) {
    if (!S) return;
    if (S.view === 'choose' || S.view === 'guide') found(e.gamepad);
  }
  addEventListener('gamepadconnected', onPad);

  function key(k) {
    if (!S || S.closing) return false;
    const n = S.btns.length;
    // Option cards sit in a row with Skip under them: left / right move along the row, down jumps straight to
    // Skip, up goes back to the card you were on.
    const opts = S.btns.filter((b) => b.opt).length;
    if (opts && (k === 'ArrowDown' || k === 'ArrowUp' || ((k === 'ArrowRight' || k === 'ArrowLeft') && S.i >= opts))) {
      if (k === 'ArrowDown' && S.i < opts) { S.lastOpt = S.i; S.i = opts; sfx.move(1); paint(); }
      else if (k === 'ArrowUp' && S.i >= opts) { S.i = Math.min(S.lastOpt ?? 0, opts - 1); sfx.move(-1); paint(); }
      else sfx.bump(k === 'ArrowRight' || k === 'ArrowDown' ? 1 : -1);
      return true;
    }
    if ((k === 'ArrowRight' && opts && S.i === opts - 1) || (k === 'ArrowLeft' && opts && S.i === 0)) { sfx.bump(k === 'ArrowRight' ? 1 : -1); return true; }
    if (k === 'ArrowRight' || k === 'ArrowDown') { if (S.i < n - 1) { S.i++; sfx.move(1); paint(); } else sfx.bump(1); }
    else if (k === 'ArrowLeft' || k === 'ArrowUp') { if (S.i > 0) { S.i--; sfx.move(-1); paint(); } else sfx.bump(-1); }
    else if (k === 'Enter' || k === ' ') act();
    else if (k === 'Escape' || k === 'Backspace') {
      sfx.back();
      if (S.view === 'guide') choose(); else if (S.view === 'choose' || S.view === 'ds') finish();
    } else return false;
    return true;
  }

  // Resolves when setup is over (or skipped, or not needed).
  async function run() {
    const gp = pads()[0];
    if (gp && (kindOf(gp.id) !== 'dualsense' || !ds.supported || (await ds.paired()))) return;
    await new Promise((done) => {
      S = { done, i: 0, btns: [] };
      el.classList.add('on');
      if (gp) dsIntro(); else choose();
    });
  }
  return { run, key, get open() { return !!S; }, get hidOpen() { return !!(S && S.ctl); } };
}
