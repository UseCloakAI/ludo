/* Encore quality: follows Ludo's Settings > System > Performance Mode, so Encore has no setting of its own.
   Reads localStorage['ludo.settings'].perf: 'lite' = light Encore, 'full' = full effects, 'auto' = light on a
   Chromebook / slow machine, when the Ludo shell itself went lite, or once Encore sees its own frames running long.
   Light mode sets html.lite (CSS swaps frosted glass and blur for solid fills) and tells subscribers (visualizer, lyrics). */
const LS = 'ludo.settings';
const weak = /CrOS/.test(navigator.userAgent) || (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
const subs = new Set();
let slow = false;
let on = null;

function perf() {
  try { return JSON.parse(localStorage.getItem(LS) || '{}').perf || 'auto'; } catch { return 'auto'; }
}

function shellLite() {
  try { return window.parent !== window && window.parent.document.documentElement.classList.contains('lite'); } catch { return false; }
}

function apply() {
  const p = perf();
  const next = p === 'lite' || (p !== 'full' && (weak || slow || shellLite()));
  if (next === on) return;
  on = next;
  document.documentElement.classList.toggle('lite', on);
  for (const fn of subs) fn(on);
}

export const isLite = () => on;
export const isAuto = () => perf() === 'auto';
export function onLite(fn) { subs.add(fn); fn(on); }
// Automatic mode only: called when Encore's own frames keep running long.
export function reportSlow() { if (slow || perf() !== 'auto') return; slow = true; apply(); }

addEventListener('storage', (e) => { if (e.key === LS || e.key === null) apply(); });
addEventListener('focus', apply);
apply();
