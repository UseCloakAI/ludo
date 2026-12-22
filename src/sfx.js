/* Ludo's own sounds, made live with WebAudio (no files). Two voices: a tick, short and dry like a good switch, and a
   tone, round and warm with a little room around it. The notes come from the intro's: D, A and F sharp. Each sound
   matches a motion: the tick lands as the focus ring arrives, a sheet rises on two notes and falls on the same two
   back down, a switch clicks up or down as its knob springs across, a sent message lifts away.

   Menu sounds play in every layout, quieter on Desktop and Mobile than across the room on Console; Settings › Sound
   turns them off on their own and the volume there sets them all. Notices, launching and errors sound everywhere. */
import { S } from './core/state.js';
import { prefs } from './core/prefs.js';
import { haptics } from './haptics.js';
import { bootSound } from './bootsound.js';

let ctx, out, wet, crack, muted = false, VOL = 1, netTimer = 0, netBus = null, bootH = null;
const level = () => (muted ? 0 : VOL);
const D3 = 146.8, A3 = 220, D4 = 293.7, FS4 = 370, A4 = 440, D5 = 587.3, E5 = 659.3, FS5 = 740, A5 = 880;

export function initAudio() {
  if (ctx) { if (ctx.state !== 'running') ctx.resume().catch(() => {}); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  const n = ctx.sampleRate, lim = new DynamicsCompressorNode(ctx, { threshold: -10, ratio: 8, attack: .003, release: .12 });
  out = new GainNode(ctx, { gain: level() }); out.connect(lim).connect(ctx.destination);
  crack = ctx.createBuffer(1, n * .05, n); const c = crack.getChannelData(0); for (let i = 0; i < c.length; i++) c[i] = Math.random() * 2 - 1;
  const ir = ctx.createBuffer(2, n * .55, n); for (let k = 0; k < 2; k++) { const d = ir.getChannelData(k); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 4; }
  wet = new GainNode(ctx, { gain: .22 }); wet.connect(new ConvolverNode(ctx, { buffer: ir })).connect(out);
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
const WAY = { up: [1.09, 0], down: [.93, 0], left: [1, -.3], right: [1, .3] };

export const sfx = {
  move(dir) { haptics.menu('nav'); if (!ui()) return; const [k, pan] = WAY[dir] || [1, (+dir || 0) * .3]; stem({ f: 1420 * k, g: .085, pan }); },
  section() { haptics.menu('nav'); if (!ui()) return; stem({ f: 1100, g: .07 }); disc(D4, { g: .05, d: .16, room: .6 }); },
  tab() { haptics.menu('nav'); if (!ui()) return; stem({ f: 1240, g: .08 }); disc(A4, { g: .035 * near(), d: .1, room: .4 }); },
  // end of a row: a soft knock
  bump(dir = 0) { if (ui()) disc(118, { g: .16, d: .07, a: .002, room: 0, bend: .7, pan: (+dir || 0) * .3 }); },
  select() { haptics.menu('select'); if (!ui()) return; const k = near(); stem({ f: 1700, g: .07 }); disc(D5, { g: .11 * k, d: .17, at: .012 }); disc(A5, { g: .03 * k, d: .12, at: .03, room: .5 }); },
  // a switch: the tick as the knob lands, then a note up for on, down for off
  toggle(on) { haptics.menu('select'); if (!ui()) return; const k = near(); stem({ f: on ? 1850 : 1300, g: .075, at: .02 }); disc(on ? A4 : FS4, { g: .07 * k, d: .1, room: .3, bend: on ? 1.5 : .67, at: .015 }); },
  // a message going out: a breath of air rising, and the two high notes
  send() { haptics.menu('select'); if (!ui()) return; whoosh(.08 * near(), 900, 4200, .16); seq([A5, D5 * 2], .06, { g: .05 * near(), d: .14, at: .07, room: .5 }); },
  key() { haptics.menu('nav'); if (ui()) stem({ f: 1750 + Math.random() * 160, g: .06, d: .022 }); },
  back() { haptics.menu('back'); if (!ui()) return; stem({ f: 980, g: .06 }); disc(A4, { g: .09 * near(), d: .13, bend: .67 }); },
  open() { if (!ui()) return; whoosh(.035 * near(), 500, 2600, .2); seq([D4, A4], .055, { g: .06 * near(), d: .16 }); },
  close() { if (!ui()) return; whoosh(.03 * near(), 2400, 500, .16); seq([A4, D4], .055, { g: .05 * near(), d: .14 }); },
  error() { if (ready()) seq([185, 175], .11, { g: .13, d: .13, room: .3 }); },
  launch() { if (!ready()) return; disc(D3, { g: .13, a: .12, d: 1.1 }); disc(A3, { g: .09, a: .16, d: 1, pan: -.3 }); disc(FS4, { g: .06, a: .22, d: .95, pan: .3 }); seq([D5, A5], .12, { at: .1, g: .045, d: .5 }); },
  // the start-up sound (src/bootsound.js), scored to the boot intro; bootStop() fades it when the intro is skipped
  boot(o) { if (ready()) bootH = bootSound(ctx, out, o); },
  bootStop() { if (bootH) { bootH.stop(); bootH = null; } },
  powerOff() { if (ready()) seq([FS5, E5, A4], .1, { g: .07, d: .3 }); },
  notify() { if (ready()) seq([D5, A5], .1, { g: .085, d: .32 }); },
  // admin announcements: 'info' | 'general' | 'status' | 'critical'
  announce(sev) { if (!ready()) return; if (sev === 'critical') { seq([FS5, D5, FS5, D5], .13, { g: .14, d: .16 }); disc(D3, { g: .12, d: .5 }); } else seq(sev === 'info' ? [A4, D5] : [D5, FS5, A5], .1, { g: .09, d: .34 }); },
  pad() { if (ready()) seq([A4, E5, FS5], .075, { g: .065, d: .24 }); },       // the intro's three notes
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
