/* What the player is using, and which shell that means.

   Auto follows real input: a controller press brings up Console, a deliberate mouse move or any key brings back
   Desktop, a finger on a phone or tablet is Mobile. "Deliberate" is the point: 40 px of mouse travel inside 300 ms
   (or a click, or the wheel), so a bumped desk doesn't switch anything, and stick drift never gets here at all
   (core/pad.js). The press that causes a switch is used up by it, so it can't activate something the player
   hasn't seen yet. Settings › Interface locks one shell; input still drives hints and focus inside it. */
import { S, topLayer } from './state.js';
import { prefs } from './prefs.js';
import * as pad from './pad.js';

const coarse = matchMedia('(pointer: coarse)'), noPointer = matchMedia('(any-pointer: none)');
const small = () => Math.min(innerWidth, innerHeight) < 500 || innerWidth < 760;
const phone = () => Math.min(innerWidth, innerHeight) < 560;
const TV = noPointer.matches || /\b(TV|SmartTV|BRAVIA|AFT[A-Z]|CrKey|Tizen|Web0S)\b/i.test(navigator.userAgent);
const isTouchDevice = () => coarse.matches;

// the shell for whatever isn't a controller
const base = () => (TV ? 'console' : isTouchDevice() || small() ? 'mobile' : 'desktop');
let out = { shell() {}, mod() {}, key() {} };

export function resolve(mod = S.mod) {
  const lock = prefs.shell;
  if (lock && lock !== 'auto') return lock;
  if (mod === 'pad') return 'console';
  if (mod === 'mouse' || mod === 'key') return TV ? 'console' : small() ? 'mobile' : 'desktop';
  return base();
}
// Returns true when this input changed the shell (so the caller drops the press).
export function use(mod, o = {}) {
  const shell = resolve(mod), was = S.mod;
  if (mod === was && shell === S.shell) return false;
  S.mod = mod;
  const compact = shell === 'console' && phone();
  if (shell !== S.shell || compact !== S.compact) { const real = shell !== S.shell; out.shell(shell, compact, o); return real; }
  out.mod(mod, was);
  return false;
}
export const refresh = () => { const s = resolve(), c = s === 'console' && phone(); if (s !== S.shell || c !== S.compact) out.shell(s, c, {}); };

const editable = (n) => n && n.matches && n.matches('input:not([type=range]):not([type=checkbox]), textarea');
const KEY = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'ok', ' ': 'ok', Escape: 'back', Backspace: 'back', GoBack: 'back', BrowserBack: 'back', ContextMenu: 'options', '`': 'quick' };

export function initInput(h) {
  out = h;
  const busy = () => S.phase === 'game' && !document.body.classList.contains('quick');

  /* mouse */
  let acc = 0, at = 0, touchAt = -1e4;
  const real = (e) => e.pointerType === 'touch' || (e.pointerType === 'mouse' && performance.now() - touchAt < 900) ? 'touch' : 'mouse';   // taps also send mouse events
  addEventListener('pointermove', (e) => {
    if (busy() || S.mod === 'mouse' || e.pointerType === 'touch' || real(e) === 'touch') return;
    if (e.timeStamp - at > 300) acc = 0;
    at = e.timeStamp; acc += Math.hypot(e.movementX, e.movementY);
    if (acc > (S.mod === 'pad' ? 60 : 40)) { acc = 0; use('mouse'); }
  }, { passive: true });
  addEventListener('pointerdown', (e) => {
    if (busy()) return;
    if (e.pointerType === 'touch') touchAt = performance.now();
    // a click that brings back another shell is only a switch: what's under it is about to change
    if (use(real(e))) { h.eat(); e.preventDefault(); }
  }, true);
  addEventListener('wheel', () => { if (!busy()) use('mouse'); }, { passive: true, capture: true });

  /* keyboard */
  addEventListener('keydown', (e) => {
    if (S.phase === 'game' && !document.body.classList.contains('quick') && !document.querySelector('.gameframe:not(.on)')) { if (e.key === '`' || e.key === 'Home') { e.preventDefault(); if (!e.repeat) out.key('quick', e); } return; }
    if (e.isComposing || /^(Shift|Control|Alt|Meta|CapsLock|AltGraph|Dead|Unidentified|Process)$/.test(e.key)) return;
    const field = editable(e.target), touchKb = field && isTouchDevice();       // a phone's own keyboard isn't "a keyboard"
    const combo = e.ctrlKey || e.metaKey || e.altKey;
    if (combo && !(e.key.toLowerCase() === 'k' && !e.altKey)) return;            // screenshots, browser shortcuts
    // Handle typing before Auto can replace the field or close the keyboard.
    if (topLayer()?.kind === 'osk' && !combo && (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Enter')) {
      e.preventDefault();
      if (e.key === 'Enter') { if (!e.repeat) out.key('enter', e); }
      else {
        out.shortcut(e.key, e);
        if (resolve('key') !== S.shell) use('key', { typing: true });
      }
      return;
    }
    if (field && !combo && !['ArrowUp', 'ArrowDown', 'Enter', 'Escape', 'Tab'].includes(e.key)) return;
    if (!field && !combo && e.key.length === 1 && out.typeHere()) return;
    const name = KEY[e.key];
    let ate = false;
    if (!touchKb) ate = use('key', { typing: field });
    if (e.key === 'Tab' && !combo && out.cycle(e.shiftKey)) { e.preventDefault(); return; }
    // Typing into a field: everything but these is the field's own
    if (field) {
      const area = e.target.nodeName === 'TEXTAREA', v = e.target.value;
      if (e.key === 'Enter' && !(area && e.shiftKey)) { e.preventDefault(); return out.key('enter', e); }
      if (e.key === 'Escape') { e.preventDefault(); return out.key('back', e); }
      if (combo) { e.preventDefault(); return out.key('search', e); }
      if (touchKb) return;
      if ((name === 'up' || name === 'down') && !(area && v.includes('\n'))) { e.preventDefault(); return out.key(name, e); }
      return;
    }
    if (name) {
      e.preventDefault();
      if (ate && (name === 'ok' || name === 'back')) return;
      if (e.repeat && (name === 'ok' || name === 'back' || name === 'quick' || name === 'options')) return;
      return out.key(name, e);
    }
    if (e.key === 'F10' && e.shiftKey) { e.preventDefault(); return out.key('options', e); }
    if (combo) { e.preventDefault(); return out.key('search', e); }
    if (e.repeat) return;
    if (out.shortcut(e.key, e)) e.preventDefault();
  });

  /* controllers */
  pad.initPads({
    parked: busy,
    setupHid: () => h.setupHid(),
    scroll: (dy) => { if (S.shell === 'console') h.scroll(dy); },
    press: (name, o) => {
      const first = S.phase === 'power' || S.phase === 'boot';                   // the whole screen is one button there
      if (use('pad') && !first) return;
      out.key(name, { pad: true, repeat: o.repeat });
    },
    connected: h.padOn, disconnected: h.padOff,
  });

  addEventListener('resize', refresh);
  coarse.addEventListener?.('change', refresh);
  S.mod = pad.connected() ? 'pad' : TV ? 'key' : isTouchDevice() ? 'touch' : 'mouse';
  S.shell = resolve(); S.compact = S.shell === 'console' && phone();
}
