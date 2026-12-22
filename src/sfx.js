// UI cues respect the menu sound switch and play more quietly on desktop and mobile.
// Notices, errors and launch use the system volume in every layout.
import { Cues } from './cues.js';
import { S } from './core/state.js';
import { prefs } from './core/prefs.js';
import { haptics } from './haptics.js';
import { bootSound } from './bootsound.js';

let menu, system, ctx, out, wet, crack, muted = false, VOL = 1, netTimer = 0, netBus = null, bootH = null;
const level = () => (muted ? 0 : VOL);
const D4 = 293.7, A4 = 440, D5 = 587.3, E5 = 659.3, FS5 = 740, A5 = 880;

export function initAudio() {
  if (ctx) { if (ctx.state !== 'running') ctx.resume().catch(() => {}); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  const n = ctx.sampleRate, lim = new DynamicsCompressorNode(ctx, { threshold: -10, ratio: 8, attack: .003, release: .12 });
  out = new GainNode(ctx, { gain: level() }); out.connect(lim).connect(ctx.destination);
  crack = ctx.createBuffer(1, n * .05, n); const c = crack.getChannelData(0); for (let i = 0; i < c.length; i++) c[i] = Math.random() * 2 - 1;
  const ir = ctx.createBuffer(2, n * .55, n); for (let k = 0; k < 2; k++) { const d = ir.getChannelData(k); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 4; }
  wet = new GainNode(ctx, { gain: .22 }); wet.connect(new ConvolverNode(ctx, { buffer: ir })).connect(out);
  system = new Cues(ctx, out, wet);
  menu = new Cues(ctx, out, wet, system.pinkNoiseBuffer);
}
const apply = () => out && out.gain.setTargetAtTime(level(), ctx.currentTime, .02);
export function setMuted(m) { muted = m; apply(); }
export const isMuted = () => muted;
// 0..1: what Ludo's own sound is set to (the boot video plays at this volume)
export const soundLevel = () => level();
// Volume 0..10 (Settings > Sound), perceptual curve so each step sounds even.
export function setVolume(v) { VOL = Math.pow(Math.max(0, Math.min(10, v)) / 10, 1.6); apply(); }

const ready = () => { if (!ctx || muted) return false; if (ctx.state !== 'running') ctx.resume().catch(() => {}); return true; };
const ui = () => ready() && prefs.uiSounds !== false;
// up close (a mouse, a finger) the same sounds sit lower than across the room
const near = () => (S.shell === 'console' || S.layers.some((l) => l.kind === 'quick') ? 1 : .62);
const to = (pan, bus) => { const p = new StereoPannerNode(ctx, { pan }); p.connect(bus || out); return p; };
function env(at, peak, attack, decay) { const g = new GainNode(ctx, { gain: 0 }); g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(peak, at + attack); g.gain.exponentialRampToValueAtTime(.0001, at + attack + decay); return g; }
function stem({ f = 1500, g = .1, pan = 0, at = 0, d = .035 } = {}) {
  g *= 1.8 * near(); const t = ctx.currentTime + .004 + at, p = to(pan);
  const o = new OscillatorNode(ctx, { frequency: f }), e = env(t, g, .001, d); o.frequency.exponentialRampToValueAtTime(f * .62, t + d); o.connect(e).connect(p); o.start(t); o.stop(t + d + .02);
  const s = new AudioBufferSourceNode(ctx, { buffer: crack }), b = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: f * 1.7, Q: 1.1 }), k = env(t, g * .9, .0006, .012); s.connect(b).connect(k).connect(p); s.start(t);
}
function disc(f, { g = .1, at = 0, d = .22, a = .005, pan = 0, room = 1, bend = 1, bus } = {}) {
  const t = ctx.currentTime + .004 + at, end = t + a + d + .03, e = env(t, g, a, d), lp = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: Math.min(9000, f * 5), Q: .4 });
  lp.frequency.exponentialRampToValueAtTime(f * 1.6, t + a + d);
  for (const [m, v, type] of [[1, 1, 'sine'], [1.003, .38, 'triangle'], [2, .16, 'sine']]) { const o = new OscillatorNode(ctx, { type, frequency: f * m }), v2 = new GainNode(ctx, { gain: v }); if (bend !== 1) o.frequency.exponentialRampToValueAtTime(f * m * bend, t + a + d); o.connect(v2).connect(lp); o.start(t); o.stop(end); }
  lp.connect(e); const p = to(pan, bus); e.connect(p); if (room) { const r = new GainNode(ctx, { gain: room }); e.connect(r).connect(wet); }
}
// filtered noise swept from one pitch to another: air moving, for things that rise, fall or fly off
function whoosh(g, from, to2, d) {
  const t = ctx.currentTime + .004, s = new AudioBufferSourceNode(ctx, { buffer: crack, loop: true }), b = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: from, Q: 1.6 }), e = new GainNode(ctx, { gain: 0 });
  b.frequency.exponentialRampToValueAtTime(to2, t + d); e.gain.linearRampToValueAtTime(g, t + d * .45); e.gain.exponentialRampToValueAtTime(.0001, t + d);
  s.connect(b).connect(e).connect(out); s.start(t); s.stop(t + d + .02);
}
const seq = (notes, gap, o = {}) => notes.forEach((f, i) => disc(f, { ...o, at: (o.at || 0) + i * gap }));
const direction = dir => ({ up: -1, left: -1, down: 1, right: 1 })[dir] ?? Math.sign(+dir || 0);
function playMenu(id, feedback, arg) {
  if (feedback) haptics.menu(feedback);
  if (!ui()) return;
  menu.setLevel(near());
  menu[id](ctx.currentTime + .004, arg);
}

export const sfx = {
  move(dir) { playMenu('nav_tick', 'nav', direction(dir)); },
  hover() { playMenu('nav_hover'); },
  section(dir) { playMenu('nav_section', 'nav', direction(dir)); },
  tab() { playMenu('nav_tab', 'nav'); },
  bump(dir) { playMenu('nav_edge', null, direction(dir)); },
  select() { playMenu('confirm', 'select'); },
  toggle(on) { playMenu('toggle', 'select', on); },
  slider(value) { playMenu('slider', 'nav', value); },
  detailsIn() { playMenu('details_in', 'select'); },
  detailsOut() { playMenu('details_out', 'back'); },
  // a message going out: a breath of air rising, and the two high notes
  send() { haptics.menu('select'); if (!ui()) return; whoosh(.08 * near(), 900, 4200, .16); seq([A5, D5 * 2], .06, { g: .05 * near(), d: .14, at: .07, room: .5 }); },
  key() { haptics.menu('nav'); if (ui()) stem({ f: 1750 + Math.random() * 160, g: .06, d: .022 }); },
  back() { playMenu('cancel', 'back'); },
  open(feedback) { playMenu('control_open', feedback); },
  close(feedback) { playMenu('control_close', feedback); },
  error() { if (ready()) system.error(ctx.currentTime + .004); },
  launch() { if (ready()) system.game_launch(ctx.currentTime + .004); },
  // the start-up sound (src/bootsound.js), scored to the boot intro; bootStop() fades it when the intro is skipped
  boot(o) { if (ready()) bootH = bootSound(ctx, out, o); },
  bootStop() { if (bootH) { bootH.stop(); bootH = null; } },
  powerOff() { if (ready()) seq([FS5, E5, A4], .1, { g: .07, d: .3 }); },
  notify() { if (ready()) system.notification(ctx.currentTime + .004); },
  announce(sev) {
    if (!ready()) return;
    const kind = ['info', 'status', 'critical'].includes(sev) ? sev : 'general';
    system['announce_' + kind](ctx.currentTime + .004);
  },
  pad() { if (ready()) system.controller_connect(ctx.currentTime + .004); },
  // Settings › Network › Test. The pulses go through their own gain, so stopping cuts them off.
  netStart() {
    this.netStop(); if (!ready()) return;
    netBus = new GainNode(ctx); netBus.connect(out);
    const pulse = () => ready() && netBus && [0, .4, .8].forEach((at, i) => disc([D4, A4, D4][i], { g: .035, d: .3, at, room: 0, bus: netBus }));
    pulse(); netTimer = setInterval(pulse, 1200);
  },
  netStop() {
    clearInterval(netTimer); if (!netBus) return;
    const b = netBus; netBus = null; b.gain.setTargetAtTime(0, ctx.currentTime, .015); setTimeout(() => b.disconnect(), 150);
  },
  netDone(ok) { this.netStop(); if (ok) this.pad(); else this.error(); },
};
