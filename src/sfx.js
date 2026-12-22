/* What Ludo sounds like. Every interface sound is a recording made in tools/sounds (struck bars, glass, real buttons,
   cloth and doors, all in D) and lives in one file, src/sounds/ui.flac. Here they're played:
   - Where: a sound comes from where it happened on screen (`from`), a little to the left or right, and what slides in
     from the side is heard sliding in. All of it stands in one small room, so nothing is bone dry.
   - Never twice the same: what's heard all the time has several takes, and speed and level drift a hair.
   - One press, one sound: the biggest thing a press did is what's heard (`RANK`), not a pile of clicks.
   - Lighter than drawing: a sound is four nodes, and nothing runs in between.
   Menu sounds follow Settings > Sound > Menu sounds and sit lower up close (Desktop, Mobile). Notices, errors and
   starting a game always play. Announcements (cues.js) and the start-up sound (bootsound.js) keep their own desk. */
import { Cues } from './cues.js';
import { CLIPS } from './sounds/map.js';
import { S } from './core/state.js';
import { prefs } from './core/prefs.js';
import { haptics } from './haptics.js';
import { bootSound } from './bootsound.js';

let ctx, desk, hall, vol, out, cues, tape = null, muted = false, VOL = 1, netTimer = 0, netBus = null, bootH = null;
const level = () => (muted ? 0 : VOL);

/* ---------- the file ---------- */
// Fetched with the page and unpacked straight away, so the very first press can be heard.
const file = fetch(new URL('./sounds/ui.flac', import.meta.url)).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); });
const unpack = async (c) => { tape = await c.decodeAudioData((await file).slice(0)); };
const unpacked = file.then(() => unpack(new OfflineAudioContext(2, 1, 48000))).catch((e) => console.warn('Ludo: sounds', e));
export const loaded = () => unpacked;

/* ---------- the desk ---------- */
// A small, soft-walled room: a few early bounces, different in each ear, then a short tail that darkens as it goes.
function room() {
  const n = ctx.sampleRate, len = Math.round(n * .85), ir = ctx.createBuffer(2, len, n), pre = .009;
  const early = [[[.0093, .8], [.0151, -.62], [.0227, .5], [.0322, -.38], [.0437, .3]], [[.0108, .78], [.0172, .6], [.0251, -.5], [.0349, .36], [.0471, -.28]]];
  let seed = 20261; const rnd = () => (seed = seed * 16807 % 2147483647) / 1073741823.5 - 1;
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c); let low = 0, sub = 0, sub2 = 0;
    for (let i = Math.round(pre * n); i < len; i++) { const t = i / n - pre; d[i] = rnd() * .17 * (1 - Math.exp(-t / .02)) * Math.exp(-6.9 * t / .6); }
    for (const [at, g] of early[c]) d[Math.round(at * n)] += g * 2.4;
    for (let i = 0; i < len; i++) { const t = i / n; low += (.10 + .42 * Math.exp(-t / .1)) * (48000 / n) * (d[i] - low); sub += .034 * (low - sub); const v = low - sub; sub2 += .034 * (v - sub2); d[i] = (v - sub2) * Math.min(1, (len - i) / (n * .05)); }
  }
  return new ConvolverNode(ctx, { buffer: ir });
}
export function initAudio() {
  if (ctx) { if (ctx.state !== 'running') ctx.resume().catch(() => {}); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  vol = new GainNode(ctx, { gain: level() });
  // Straight through until several sounds pile up, then it rounds the peaks. A compressor would hold everything back 6 ms
  // and open slowly on the first sound of the day.
  const curve = new Float32Array(2049).map((_, i) => { const v = i / 1024 - 1, a = Math.abs(v); return a < .6 ? v : Math.sign(v) * (.6 + .4 * Math.tanh((a - .6) / .4)); });
  desk = new WaveShaperNode(ctx, { curve }); desk.connect(vol).connect(ctx.destination);
  hall = room(); hall.connect(desk);
  if (ctx.sampleRate !== 48000) unpacked.then(() => unpack(ctx)).catch(() => {});   // at this device's own rate
}
// The start-up sound and the announcements: their own limiter, and their own room once there's an announcement.
function stage() {
  if (!out) { out = new GainNode(ctx, { gain: level() }); out.connect(new DynamicsCompressorNode(ctx, { threshold: -10, ratio: 8, attack: .003, release: .12 })).connect(ctx.destination); }
  return out;
}
function announcer() {
  if (cues) return cues;
  const n = ctx.sampleRate, ir = ctx.createBuffer(2, n * .55, n), wet = new GainNode(ctx, { gain: .22 });
  for (let k = 0; k < 2; k++) { const d = ir.getChannelData(k); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 4; }
  wet.connect(new ConvolverNode(ctx, { buffer: ir })).connect(stage());
  return (cues = new Cues(ctx, out, wet));
}
function apply(late = 0) { for (const g of [vol, out]) if (g) { g.gain.cancelScheduledValues(ctx.currentTime); g.gain.setTargetAtTime(level(), ctx.currentTime + late, .02); } }
export function setMuted(m) { if (m === muted) return; muted = m; apply(m ? .26 : 0); }   // the switch that turns sound off is still heard
export const isMuted = () => muted;
// 0..1: what Ludo's own sound is set to (the boot video plays at this volume)
export const soundLevel = () => level();
// Volume 0..10 (Settings > Sound), perceptual curve so each step sounds even.
export function setVolume(v) { const n = Math.pow(Math.max(0, Math.min(10, v)) / 10, 1.6); if (n !== VOL) { VOL = n; apply(); } }

const ready = () => { if (!ctx || muted) return false; if (ctx.state !== 'running') ctx.resume().catch(() => {}); return true; };
// up close (a mouse, a finger) the same sounds sit lower than across the room
const far = () => S.shell === 'console' || S.layers.some((l) => l.kind === 'quick');

/* ---------- where ---------- */
// The last thing touched: -1 (left edge) to 1 (right edge). It stands for a moment, then sounds come from the middle.
let spotX = 0, spotAt = -1e9;
const WIDTH = { console: .5, desktop: .4, mobile: .22 };    // a phone's speakers are a hand apart
const here = () => (performance.now() - spotAt < 300 ? spotX : 0);

/* ---------- playing ---------- */
// How much of the room each one is given: close and dry for what's under your thumb, further off for what's bigger.
const ROOM = { move: .16, hover: .1, press: .08, tap: .2, key: .08, keyDelete: .08, keySpace: .1, edge: .2, step: .2, shutter: .25, error: .25, select: .32, back: .32, toggleOn: .25, toggleOff: .25, tabNext: .3, tabPrev: .3, pageNext: .3, pagePrev: .3,
  open: .42, close: .5, leave: .6, enter: .55, send: .5, receive: .4, notify: .5, ready: .55, launch: .5, power: .5, off: .55 };
// One press, one sound: when one press sets off several of these, the highest is the one that's heard.
const RANK = { press: 0, tap: 1, edge: 1, select: 2, back: 2, toggleOn: 3, toggleOff: 3, tabNext: 3, tabPrev: 3, pageNext: 3, pagePrev: 3, step: 3, receive: 3, open: 4, close: 4, send: 4, shutter: 4, remove: 4, drop: 5, leave: 5, enter: 5, notify: 6, ready: 6, padOn: 6, padOff: 6, error: 7, power: 8, launch: 8, off: 9 };
let lead = null, calls = 0, waiting = null;
const lastTake = {};
const take = (name) => { const n = CLIPS[name].length; if (n < 2) return 0; let i; do i = Math.floor(Math.random() * n); while (i === lastTake[name]); return (lastTake[name] = i); };
const drift = (d) => 1 + (Math.random() * 2 - 1) * d;
const hush = (v, s = .012) => { v.g.gain.cancelScheduledValues(ctx.currentTime); v.g.gain.setTargetAtTime(0, ctx.currentTime, s); v.src.stop(ctx.currentTime + s * 7); };

function play(name, { sys = false, gain = 1, rate = 1, at = 0, x = here(), to = x, i = take(name), bus } = {}) {
  calls++;
  if (!ready() || (!sys && prefs.uiSounds === false)) return;
  if (!tape) { const t = performance.now(); waiting = () => performance.now() - t < 400 && play(name, { sys, gain, rate, at, x, to, i, bus }); unpacked.then(() => { const f = waiting; waiting = null; tape && f && f(); }); return; }
  const t = ctx.currentTime, rank = RANK[name];
  if (rank != null && !at) {
    const gap = lead ? performance.now() - lead.when : 1e9; if (gap < 90) { if (rank < lead.rank || (rank === lead.rank && gap < 20)) return; hush(lead); }
  }
  const [start, len, loud] = CLIPS[name][i], wide = WIDTH[S.shell] || .4, when = t + .002 + at, near = sys || far() ? 1.25 : .8;
  const src = new AudioBufferSourceNode(ctx, { buffer: tape, playbackRate: rate }), g = new GainNode(ctx, { gain: loud * gain * near });
  const p = new StereoPannerNode(ctx, { pan: x * wide }), send = new GainNode(ctx, { gain: bus ? 0 : (ROOM[name] ?? .35) * (far() ? 1 : .8) });
  if (to !== x) { p.pan.setValueAtTime(x * wide, when); p.pan.linearRampToValueAtTime(to * wide, when + Math.min(.3, len * .6)); }
  src.connect(g).connect(p); p.connect(bus || desk); p.connect(send).connect(hall);
  src.start(when, start, len); src.onended = () => { p.disconnect(); send.disconnect(); };
  const v = { src, g, rank, when: performance.now() }; if (rank != null && !at) lead = v;
  return v;
}
const sign = (dir) => ({ up: -1, left: -1, down: 1, right: 1 })[dir] ?? Math.sign(+dir || 0);
const SIDE = .6;                                       // where panels slide in from
let moved = 0, held = 0, step = null;

export const sfx = {
  // Something was touched here (an element, or a point): what it sets off is heard from there.
  from(el, px) { const r = px == null && el?.getBoundingClientRect?.(); if (px == null && !r) return; spotX = Math.max(-1, Math.min(1, (px ?? r.left + r.width / 2) / innerWidth * 2 - 1)); spotAt = performance.now(); },
  // How many sounds have been asked for: app.js gives a press that made none a tap.
  get calls() { return calls; },

  // moving. Held down, it settles back instead of rattling; up is a shade brighter than down.
  move(dir) {
    haptics.menu('nav'); const t = performance.now(); held = t - moved < 135 ? Math.min(held + 1, 6) : 0; moved = t;
    play('move', { rate: ({ up: 1.05, down: .95 }[dir] || 1) * drift(.012), gain: (1 - held * .075) * drift(.06) });
  },
  hover(big = true) { play('hover', { gain: big ? 1 : .6, rate: drift(.02) }); },
  bump(dir) { const d = sign(dir); play('edge', { rate: drift(.015), x: d ? d * .9 : here() }); },
  tab(dir) { haptics.menu('nav'); play(sign(dir) < 0 ? 'tabPrev' : 'tabNext'); },
  page(dir) { haptics.menu('nav'); play(sign(dir) < 0 ? 'pagePrev' : 'pageNext', { x: 0 }); },
  section(dir) { this.page(dir); },

  // pressing
  press() { play('press', { rate: drift(.02) }); },     // a mouse button going down; letting go does the thing
  tap() { haptics.menu('select'); play('tap', { rate: drift(.006) }); },
  select() { haptics.menu('select'); play('select', { rate: drift(.003) }); },
  back() { haptics.menu('back'); play('back', { rate: drift(.003) }); },
  toggle(on) { haptics.menu('select'); play(on ? 'toggleOn' : 'toggleOff'); },
  slider(value) { haptics.menu('nav'); if (step) hush(step, .02); step = play('step', { i: Math.max(0, Math.min(10, Math.round(value))) }); },
  key(kind) { haptics.menu('nav'); play(kind === 'delete' ? 'keyDelete' : kind === 'space' ? 'keySpace' : 'key', { rate: drift(.025), gain: drift(.08) }); },

  // things coming and going. `side` is where a panel slides in from (-1 left, 1 right; Console's menus are on the right).
  open(feedback, side = feedback && S.shell === 'console' ? 1 : 0) { if (feedback) haptics.menu(feedback); play('open', { to: side ? side * SIDE : here() }); },
  close(feedback, side = feedback && S.shell === 'console' ? 1 : 0) { if (feedback) haptics.menu(feedback); play('close', side ? { x: side * SIDE, to: 0 } : {}); },
  detailsIn() { haptics.menu('select'); play('enter', { to: 0 }); },
  detailsOut() { haptics.menu('back'); play('leave', { x: 0 }); },

  // things that happen
  send() { haptics.menu('select'); play('send'); },
  receive() { play('receive', { x: 0 }); },
  drop() { play('drop'); },                             // a download starts
  remove() { play('remove'); },
  shutter() { haptics.menu('select'); play('shutter', { x: 0 }); },
  notify() { play('notify', { sys: true, x: SIDE }); },
  ready(gain = 1) { play('ready', { sys: true, gain, x: 0 }); },   // it worked, and it's yours: installed, signed in, friends
  error() { play('error', { sys: true }); },
  pad() { play('padOn', { sys: true, x: 0 }); },
  padOff() { play('padOff', { sys: true, x: 0 }); },
  announce(sev) {
    calls++; if (!ready()) return;
    const kind = ['info', 'status', 'critical'].includes(sev) ? sev : 'general';
    announcer()['announce_' + kind](ctx.currentTime + .004);
  },

  // starting up, playing, switching off
  power() { play('power', { sys: true, x: 0 }); },
  launch() { play('launch', { sys: true, to: 0 }); },
  powerOff() { play('off', { sys: true, x: 0 }); },
  // the start-up sound (src/bootsound.js), scored to the boot intro; bootStop() fades it when the intro is skipped
  boot(o) { if (ready()) bootH = bootSound(ctx, stage(), o); },
  bootStop() { if (bootH) { bootH.stop(); bootH = null; } },

  // Settings › Network › Test. The pulses go through their own gain, so stopping cuts them off.
  netStart() {
    this.netStop(); if (!ready()) return;
    const bus = netBus = new GainNode(ctx); bus.connect(desk); bus.connect(new GainNode(ctx, { gain: .7 })).connect(hall);
    const pulse = () => ready() && netBus === bus && [0, 1, 0].forEach((i, k) => play('ping', { sys: true, i, at: .02 + k * .4, x: (k - 1) * .5, bus }));
    pulse(); netTimer = setInterval(pulse, 1200);
  },
  netStop() {
    clearInterval(netTimer); if (!netBus) return;
    const b = netBus; netBus = null; b.gain.setTargetAtTime(0, ctx.currentTime, .015); setTimeout(() => b.disconnect(), 150);
  },
  netDone(ok) { this.netStop(); if (ok) this.ready(.7); else this.error(); },
};
