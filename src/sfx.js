// Ludo's interface sounds: the MetaPS5AudioEngine (src/ps5audio.js), live WebAudio, no files.
// Ludo's calls map onto the engine's sounds; hover uses the navigation tick, same as the keys.
import { MetaPS5AudioEngine } from './ps5audio.js';
import { haptics } from './haptics.js';
import { bootSound } from './bootsound.js';

let ctx, eng, muted = false, VOL = 1, netTimer = null, netBus = null, bootH = null;
const MACROS = { glassShimmer: 0.65, organicWood: 0.60, spatialDepth: 1.0 };
const level = () => (muted ? 0 : VOL);

export function initAudio() {
  if (ctx) { if (ctx.state !== 'running') ctx.resume().catch(() => {}); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  eng = new MetaPS5AudioEngine(ctx, { ...MACROS, masterVolume: level() });
}
const apply = () => eng && eng.updateMacros(MACROS.glassShimmer, MACROS.organicWood, MACROS.spatialDepth, level());
export function setMuted(m) { muted = m; apply(); }
export const isMuted = () => muted;
// 0..1: what Ludo's own sound is set to (the boot video plays at this volume)
export const soundLevel = () => level();
// Volume 0..10 (Settings > Sound), perceptual curve so each step sounds even.
export function setVolume(v) { VOL = Math.pow(Math.max(0, Math.min(10, v)) / 10, 1.6); apply(); }

const play = (id, arg) => { if (!eng || muted) return; if (ctx.state !== 'running') ctx.resume().catch(() => {}); eng.trigger(id, 0.005, arg); };

export const sfx = {
  move() { play('nav_tick'); haptics.menu('nav'); },
  hover() { play('nav_tick'); },
  section() { play('nav_tick'); haptics.menu('nav'); },
  tab() { play('nav_tick'); haptics.menu('nav'); },
  // end of a row: a soft damped knock
  bump(dir = 0) { if (eng && !muted) eng.playMalletTap(230, ctx.currentTime + 0.005, { gain: 0.1, noiseFreq: 700, pan: dir * 0.3, duration: 0.006 }); },
  select() { play('confirm'); haptics.menu('select'); },
  key() { play('nav_tick'); haptics.menu('nav'); },
  back() { play('cancel'); haptics.menu('back'); },
  error() { play('error'); },
  launch() { play('game_launch'); },
  // the start-up sound (src/bootsound.js), scored to the boot intro; bootStop() fades it when the intro is skipped
  boot(opts) { if (!eng || muted) return; if (ctx.state !== 'running') ctx.resume().catch(() => {}); bootH = bootSound(ctx, eng.inputBus, opts); },
  bootStop() { if (bootH) { bootH.stop(); bootH = null; } },
  powerOff() { play('power_off'); },
  open() { play('control_open'); },
  close() { play('control_close'); },
  notify() { play('notification'); },
  // admin announcements: 'info' | 'general' | 'critical'
  announce(sev) { play('announce_' + (['critical', 'info', 'status'].includes(sev) ? sev : 'general')); },
  pad() { play('controller_connect'); },
  // Settings > Network > Test Internet Connection
  // The loop plays through its own gain node, so stopping cuts what's already scheduled (each pulse is a
  // 2.4 s pattern booked ahead) instead of letting it ring on under the finished sound.
  netStart() {
    this.netStop();
    if (!eng || muted) return;
    netBus = ctx.createGain(); netBus.connect(eng.inputBus);
    const pulse = () => { const bus = eng.inputBus; eng.inputBus = netBus; try { play('net_test_pulse'); } finally { eng.inputBus = bus; } };
    pulse(); netTimer = setInterval(pulse, 2400);
  },
  netStop() {
    clearInterval(netTimer); netTimer = null;
    if (!netBus) return;
    const b = netBus, t = ctx.currentTime; netBus = null;
    b.gain.cancelScheduledValues(t); b.gain.setValueAtTime(b.gain.value, t); b.gain.linearRampToValueAtTime(0, t + 0.06);
    setTimeout(() => b.disconnect(), 150);
  },
  netDone(ok) { this.netStop(); play(ok ? 'net_test_complete' : 'net_test_fail'); },
};
