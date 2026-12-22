/* Encore DJ mode: the screen. Simple (two songs, a transition, Mix) and Pro (everything) are one engine with two
   faces. Opened from app.js with a small host API; nothing here loads until DJ mode is opened. */

import { DJEngine, STEM_ROLES } from './engine.js';
import { PRESETS, LENGTHS, runTransition, checkPlan, presetId, planLabel, Recorder } from './transitions.js';
import { Brain, choosePlan } from './brain.js';
import { SETS, setItems } from './sets.js';
import { discover } from './discovery.js';
import { AutoDJ } from './autodj.js';
import { loadTrack, saveTrackState, songKey, parseKey } from './loader.js';
import { keyLabel, camelotLabel, fit, fitWord, fitTone, tempoRatio } from './keys.js';
import { FX_TYPES } from './fx.js';
import * as Mash from './mashup.js';
import { Knob, Fader, sizeCanvas, drawLane, drawPlayhead, drawOverview, fmtTime, fmtBpm, esc } from './ui.js';
import { animate, enter, presence, spring, pressFeedback } from '../motion.js';

const PREFS = 'encore_dj_prefs_v1';
const SMALL = matchMedia('(pointer: coarse)').matches;
const PHONE = matchMedia('(max-width: 760px)');
const STEM_LABEL = { vocals: 'Vocals', drums: 'Drums', bass: 'Bass', other: 'Music', mix: 'Full song' };
const ICON = {
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>',
  phones: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 15v-3a8 8 0 0 1 16 0v3M4 15h3v5H5a1 1 0 0 1-1-1zM20 15h-3v5h2a1 1 0 0 0 1-1z" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linejoin="round"/></svg>',
  rec: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5" fill="currentColor"/></svg>',
};

const loadPrefs = () => { try { return JSON.parse(localStorage.getItem(PREFS) || '{}'); } catch { return {}; } };
const DEFAULTS = { mode: 'simple', xcurve: 'smooth', glide: 16, autoKey: true, keyCap: 3, returnTempo: true, quantize: true, preset: 'auto', beats: 16, when: 'smart', ai: true, matchLoudness: true, autoEnd: { A: false, B: false }, zoom: 22, transitions: [], midi: {}, cueSink: '' };

export function createDJ(host) {
  const prefs = { ...DEFAULTS, ...loadPrefs() };
  const savePrefs = () => { try { localStorage.setItem(PREFS, JSON.stringify(prefs)); } catch {} };
  // 0.8: transitions now start on the next phrase when it's close (the old default was always the next bar).
  if (!prefs.v8) { if (prefs.when === 'bar') prefs.when = 'smart'; prefs.preset = presetId(prefs.preset); prefs.v8 = true; savePrefs(); }
  const ctx = host.player._ensureContext();
  const engine = new DJEngine(ctx, { small: SMALL });
  engine.autoKey = prefs.autoKey; engine.keyCap = prefs.keyCap; engine.glideBeats = prefs.glide; engine.xcurve = prefs.xcurve;
  engine.autoSync = prefs.mode === 'simple'; // Simple matches everything for you; Pro leaves Sync to your hands
  engine.onSaveTrack = (d) => d.track && saveTrackState(d.track.songKey, { gridShift: d.gridShift, bpm: d.bpmOverride, hot: d.hot, mixOut: d.track.mixOutAt ?? null, mixIn: d.track.mixInAt ?? null });
  engine.matchLoudness = prefs.matchLoudness;
  // The AI DJ: plans each pair in the background; transitions never wait for it.
  const brain = new Brain(engine);
  brain.enabled = prefs.ai;
  brain.addEventListener('plan', () => { applyAiMarks(); paint(); });
  for (const d of engine.decks) d.quantize = prefs.quantize;
  try { if (localStorage.getItem('encore_dj_debug')) globalThis.__encoreDJ = engine; } catch {}

  const root = document.createElement('section');
  root.className = 'dj';
  root.id = 'dj';
  root.hidden = true;
  root.setAttribute('aria-label', 'DJ');
  root.dataset.mode = prefs.mode;
  root.innerHTML = template();
  host.mount.appendChild(root);
  const $ = (s, r = root) => r.querySelector(s);
  const $$ = (s, r = root) => [...r.querySelectorAll(s)];
  pressFeedback(root, 'button');

  let open = false, focusDeck = engine.decks[0], auto = null, mash = null, recorder = null, phoneDeck = 'A';
  const loading = new Map(); // deck id → AbortController

  /* ---------------- decks ---------------- */

  const knobs = new Map(); // `${deck}.${ctl}` → Knob
  for (const d of engine.decks) bindDeck(d);
  bindMixer();
  bindTop();
  bindKeys();
  bindMidi();

  function deckEl(d) { return $(`.dj-deck[data-deck="${d.id}"]`); }

  function bindDeck(d) {
    const el = deckEl(d);
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b || b.disabled) return;
      focusDeck = d;
      const act = b.dataset.act;
      if (act === 'load') return openPicker(d);
      if (act === 'autoend') { prefs.autoEnd = { ...prefs.autoEnd, [d.id]: !prefs.autoEnd[d.id] }; savePrefs(); endArmed.delete(d); paint(); return; }
      if (!d.track) return act === 'play' ? openPicker(d) : undefined;
      switch (act) {
        case 'play': d.togglePlay(); break;
        case 'cue': d.cueButton(); break;
        case 'sync': engine.setSync(d, !d.sync); break;
        case 'master': engine.setMaster(engine.masterId === d.id ? null : d.id); break;
        case 'keylock': d.setKeylock(!d.keylock); break;
        case 'hot': d.hotCue(+b.dataset.i, { clear: e.shiftKey || e.altKey }); break;
        case 'loop': d.autoLoop(+b.dataset.beats); break;
        case 'loop-in': d.loopIn(); break;
        case 'loop-out': d.loopOut(); break;
        case 'loop-exit': d.exitLoop(); break;
        case 'loop-half': d.loopSize(0.5); break;
        case 'loop-double': d.loopSize(2); break;
        case 'jump': d.beatJump(+b.dataset.beats * (d.jumpSize || 4)); break;
        case 'jumpsize': d.jumpSize = { 1: 4, 4: 16, 16: 32, 32: 1 }[d.jumpSize || 4]; break;
        case 'pitch': d.setPitch(d.pitch + +b.dataset.d); engine.matchKey(d); break;
        case 'stem-mute': d.toggleStem(b.dataset.role, 'mute'); break;
        case 'stem-solo': d.toggleStem(b.dataset.role, 'solo'); break;
        case 'stem-toggle': d.toggleStem(b.dataset.role, 'mute'); break;
        case 'split': loadInto(d, d.track.entry, { needStems: true, keepPlace: true }); break;
        case 'fx-type': d.fx.setType(d.fx.type === b.dataset.fx ? null : b.dataset.fx); break;
        case 'fx-beat': d.fx.setBeat(+b.dataset.beat); break;
        case 'fx-on': d.fx.setOn(!d.fx.on); if (d.fx.on) d.fx.alignTo(nextBeatTime(d)); break;
        case 'grid-left': d.nudgeGrid(-0.01); break;
        case 'grid-right': d.nudgeGrid(0.01); break;
        case 'grid-half': d.setBpm(d.bpm() / 2); engine.resync(); break;
        case 'grid-double': d.setBpm(d.bpm() * 2); engine.resync(); break;
        case 'grid-here': d.gridHere(); break;
        case 'grid-reset': d.gridShift = 0; d.setBpm(null); engine.resync(); break;
        case 'tap': tapTempo(d); break;
        case 'key-reset': d.setPitch(0); break;
      }
      paint();
    });
    // Hold-to-bend (nudge) buttons.
    for (const b of $$('[data-bend]', el)) {
      const go = (e) => { if (!d.track) return; e.preventDefault(); b.setPointerCapture?.(e.pointerId); d.bend(+b.dataset.bend); };
      const stop = () => d.track && d.applyRate();
      b.addEventListener('pointerdown', go);
      b.addEventListener('pointerup', stop);
      b.addEventListener('pointercancel', stop);
    }
    // Tempo fader (range follows the deck's tempo range).
    const tf = $('.dk-tempo-fader', el);
    tf.addEventListener('input', () => { if (!d.track) return; d.setTempo(1 + +tf.value * d.tempoRange); paint(); });
    tf.addEventListener('dblclick', () => { tf.value = 0; d.setTempo(1); paint(); });
    $('.dk-range', el).addEventListener('change', (e) => { d.tempoRange = +e.target.value; paint(); });
    // Stem volume sliders.
    el.addEventListener('input', (e) => {
      const s = e.target.closest('.dk-stem-vol');
      if (s && d.track) d.set('stem:' + s.dataset.role, +s.value);
    });
    // FX amount knob.
    const fk = new Knob($('.dk-fx-amount', el), { min: 0, max: 1, value: 0.5, def: 0.5, center: false, label: `Deck ${d.id} effect amount`, onInput: (v) => d.fx.setAmount(v) });
    knobs.set(`${d.id}.fxamt`, fk);
    // Overview: tap or drag to move through the song.
    // The mix-out and mix-in markers can be dragged (they snap to bars); anywhere else seeks.
    const ov = $('.dk-over', el);
    let scrub = null, mark = null;
    const posOf = (e) => { const r = ov.getBoundingClientRect(); return ((e.clientX - r.left) / r.width) * d.duration(); };
    const seekTo = (e) => d.seek(posOf(e));
    const markerAt = (e) => {
      const r = ov.getBoundingClientRect(), x = e.clientX - r.left, near = (p) => Math.abs((p / d.duration()) * r.width - x) < 9;
      return near(d.mixOutPos()) ? 'out' : near(d.mixInPos()) ? 'in' : null;
    };
    ov.addEventListener('pointerdown', (e) => {
      if (!d.track) return;
      ov.setPointerCapture(e.pointerId);
      mark = markerAt(e);
      if (mark) { d.setMixPoint(mark, posOf(e)); return; }
      scrub = e.pointerId; seekTo(e);
    });
    ov.addEventListener('pointermove', (e) => {
      if (!d.track) return;
      if (mark) { d.setMixPoint(mark, posOf(e)); return; }
      if (scrub === e.pointerId && !d.playing()) seekTo(e);
      ov.style.cursor = markerAt(e) ? 'ew-resize' : '';
    });
    ov.addEventListener('pointerup', () => {
      if (mark) say(mark === 'out' ? `Deck ${d.id} mixes out at bar ${Math.round(d.barBeat(d.mixOutPos()) / 4) + 1}.` : `Deck ${d.id} comes in from bar ${Math.round(d.barBeat(d.mixInPos()) / 4) + 1}.`);
      scrub = null; mark = null;
    });
  }

  function nextBeatTime(d) {
    const now = ctx.currentTime + engine.lead, p = d.posAt(now);
    return now + (d.beatPos(Math.ceil(d.beatIndex(p))) - p) / Math.max(0.01, d.rate());
  }

  const taps = new Map();
  function tapTempo(d) {
    const now = performance.now(), arr = (taps.get(d) || []).filter((t) => now - t < 2500);
    arr.push(now);
    taps.set(d, arr);
    if (arr.length >= 4) {
      const iv = (arr[arr.length - 1] - arr[0]) / (arr.length - 1);
      const bpm = 60000 / iv;
      // Taps are human: only take them when they settle near the song's own tempo or one of its octaves.
      d.setBpm(Math.round(bpm * 100) / 100);
      engine.resync();
    }
  }

  async function loadInto(d, entry, { needStems = false, keepPlace = false, signal, check } = {}) {
    if (!signal && auto?.running) auto.stop();
    signal?.throwIfAborted();
    loading.get(d.id)?.abort();
    const ac = new AbortController();
    const cancel = () => ac.abort();
    signal?.addEventListener('abort', cancel);
    loading.set(d.id, ac);
    const el = deckEl(d);
    const status = $('.dk-status', el);
    const say = (t) => { status.textContent = t; el.classList.toggle('is-loading', Boolean(t)); };
    const place = keepPlace && d.track ? { pos: d.pos(), playing: d.playing() } : null;
    say('Loading');
    try {
      const track = await loadTrack(host.player, entry, { needStems, signal: ac.signal, onStatus: (t) => say(t) });
      if (ac.signal.aborted) return null;
      if (check && !check(track)) { say(''); return null; }
      say('Getting it ready');
      await d.load(track);
      if (ac.signal.aborted) return null;
      if (place) {
        // Same song with stems now: carry on from where it was, on the beat.
        d.seek(place.pos);
        if (place.playing) d.play();
      } else if (prefs.mode === 'simple' || engine.decks.some((o) => o !== d && o.playing())) {
        d.sync = true;
        engine.onDeckLoaded(d);
      }
      say('');
      endArmed.delete(d);
      prepareBrain();
      paint();
      return track;
    } catch (err) {
      if (ac.signal.aborted || err?.name === 'AbortError') return null;
      say('');
      host.toast(err?.message || 'Couldn’t load that song.');
      throw err;
    } finally {
      signal?.removeEventListener('abort', cancel);
      if (loading.get(d.id) === ac) {
        if (ac.signal.aborted) say('');
        loading.delete(d.id);
      }
    }
  }

  /* ---------------- mixer ---------------- */

  function bindMixer() {
    for (const d of engine.decks) {
      const strip = $(`.mx-strip[data-deck="${d.id}"]`);
      const mk = (cls, ctl, o) => knobs.set(`${d.id}.${ctl}`, new Knob($(cls, strip), { ...o, onInput: (v) => d.set(ctl, v) }));
      mk('.mx-trim', 'trim', { min: -12, max: 12, def: 0, label: `Deck ${d.id} gain`, format: (v) => `${v.toFixed(1)} dB` });
      mk('.mx-high', 'high', { min: -1, max: 1, def: 0, label: `Deck ${d.id} high` });
      mk('.mx-mid', 'mid', { min: -1, max: 1, def: 0, label: `Deck ${d.id} mid` });
      mk('.mx-low', 'low', { min: -1, max: 1, def: 0, label: `Deck ${d.id} low` });
      mk('.mx-filter', 'filter', { min: -1, max: 1, def: 0, label: `Deck ${d.id} filter`, format: (v) => (Math.abs(v) < 0.01 ? 'Off' : v < 0 ? 'Low-pass' : 'High-pass') });
      // The simple face has one knob per deck: the filter.
      knobs.set(`${d.id}.filter2`, new Knob($(`.dj-deck[data-deck="${d.id}"] .dk-filter-simple`), { min: -1, max: 1, def: 0, label: `Deck ${d.id} filter`, onInput: (v) => d.set('filter', v) }));
      knobs.set(`${d.id}.fader`, new Fader($('.mx-fader', strip), { min: 0, max: 1, value: 1, def: 1, label: `Deck ${d.id} volume`, onInput: (v) => d.set('fader', v) }));
      $('.mx-cue', strip).addEventListener('click', () => { d.setCue(!d.cueOn); setupCueOut(); });
      // Kill buttons under the EQ: tap to kill, tap again to bring back.
      strip.addEventListener('click', (e) => {
        const k = e.target.closest('[data-kill]');
        if (!k) return;
        const ctl = k.dataset.kill;
        d.set(ctl, d.ctl[ctl] <= -0.99 ? 0 : -1);
        paint();
      });
    }
    for (const [cls, key] of [['.mx-xfader', 'x'], ['.dj-xfader-big', 'x2']]) {
      knobs.set(key, new Fader($(cls), { min: 0, max: 1, value: 0.5, def: 0.5, vertical: false, label: 'Crossfader', onInput: (v) => engine.setXfade(v) }));
    }
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tx]');
      if (!b) return;
      const what = b.dataset.tx;
      if (what === 'preset') { prefs.preset = b.dataset.v; savePrefs(); }
      else if (what === 'beats') { prefs.beats = +b.dataset.v; savePrefs(); }
      else if (what === 'when') { prefs.when = b.dataset.v; savePrefs(); }
      else if (what === 'mix') transitionNow({ bar: e.shiftKey });
      else if (what === 'cancel') engine.transition?.cancel();
      else if (what === 'record') toggleRecord();
      else if (what === 'forget') { prefs.transitions = prefs.transitions.filter((t) => t.id !== b.dataset.v); if (prefs.preset === b.dataset.v) prefs.preset = 'auto'; savePrefs(); renderPresets(); }
      paint();
    });
    renderPresets();
  }

  function renderPresets() {
    const box = $('.tx-presets');
    const user = prefs.transitions.map((t) => `<button type="button" class="dj-chip is-user" data-tx="preset" data-v="${esc(t.id)}" title="Your transition, ${t.beats} beats">${esc(t.name)}</button>`).join('');
    box.innerHTML = `<button type="button" class="dj-chip" data-tx="preset" data-v="auto">Auto</button>`
      + Object.entries(PRESETS).map(([id, p]) => `<button type="button" class="dj-chip${p.stems ? ' needs-stems' : ''}" data-tx="preset" data-v="${id}" title="${esc(p.hint)}">${esc(p.label)}</button>`).join('')
      + user;
  }

  function mixPair() {
    const m = engine.masterDeck();
    const playing = engine.decks.filter((d) => d.playing());
    const out = playing.length === 1 ? playing[0] : (m && m.playing() ? m : playing[0]) || null;
    return out ? { out, inn: engine.other(out) } : null;
  }

  // The plan for out → inn starting at out's song position `outPos`: the one picked, or Auto (AI, else rules).
  function chosenTransition(out, inn, outPos = out.pos()) {
    const stems = out.hasStems() && inn.hasStems();
    if (prefs.preset !== 'auto') {
      const user = prefs.transitions.find((t) => t.id === prefs.preset);
      if (user) return { recorded: user, type: 'yours', reason: '' };
      const p = PRESETS[presetId(prefs.preset)];
      const plan = p && checkPlan({ type: presetId(prefs.preset), beats: prefs.beats }, { stems });
      if (plan) return plan;
      const alt = choosePlan(engine, brain, out, inn, { outPos, inPos: inn.playing() ? inn.pos() : inn.mixInPos() });
      return { ...alt, reason: `${p?.label || 'That one'} needs stems on both songs, so I picked ${planLabel(alt).toLowerCase()}.` };
    }
    return choosePlan(engine, brain, out, inn, { outPos, inPos: inn.playing() ? inn.pos() : inn.mixInPos(), beats: null });
  }

  /* When "Transition now" starts: the next phrase if it's within 8 bars, else the next bar (Smart); or always the
     next bar / phrase. bar: true forces the next bar (Shift or a long press). Returns context time. */
  function startTime(out, { bar = false } = {}) {
    const now = ctx.currentTime + engine.lead + 0.08;
    const p = out.posAt(now), bb = out.barBeat(p);
    const next = (unit) => out.barPos(Math.ceil(bb / unit - 1e-6) * unit);
    let target = next(4);
    if (!bar && prefs.when === 'phrase') target = next(32);
    else if (!bar && prefs.when !== 'bar') {
      // Smart: the next phrase (8 bars) when it's within 4 bars, else the next 4-bar line, so it never waits long.
      const ph = next(32);
      target = out.barBeat(ph) - bb <= 16 + 1e-6 ? ph : next(16);
    }
    // Never "now" on a beat already passing: at least a beat of countdown.
    if ((target - p) / out.rate() < 0.12) target = out.barPos(out.barBeat(target) + 4);
    return now + (target - p) / out.rate();
  }

  function startPlan(out, inn, plan, at, { auto = false } = {}) {
    const inStart = inn.playing() ? inn.posAt(at) : inn.mixInPos();
    const h = plan.recorded
      ? runTransition(engine, { out, inn, def: plan.recorded, at, inStart, returnTempo: prefs.returnTempo })
      : runTransition(engine, { out, inn, plan, at, inStart, returnTempo: prefs.returnTempo });
    h.auto = auto;
    brain.noteUsed(plan);
    paint();
    return h;
  }

  // "Transition now": pressed again before it starts, it cancels.
  function transitionNow({ bar = false } = {}) {
    const tr = engine.transition;
    if (tr) { if (tr.pending()) { tr.cancel(); say('Transition cancelled.'); } return; }
    if (auto?.running && auto.deck?.playing()) {
      if (!auto.next?.ok) return say(auto.status || 'Waiting for the next song.');
      const at = startTime(auto.deck, { bar });
      return auto.mixFrom(auto.deck, auto.next.deck, at);
    }
    const pair = mixPair();
    if (!pair) {
      // Nothing playing: start whichever deck has a song.
      const d = engine.decks.find((x) => x.track);
      if (!d) return openPicker(engine.decks[0]);
      engine.setXfade(d.id === 'A' ? 0 : 1);
      d.play();
      return paint();
    }
    const { out, inn } = pair;
    if (!inn.track) { openPicker(inn); return; }
    const at = startTime(out, { bar });
    startPlan(out, inn, chosenTransition(out, inn, out.posAt(at)), at);
  }
  const doMix = () => transitionNow();

  /* At the end of a song: with the deck's "Mix at the end" on, the transition starts by itself at its mix-out marker
     (or the next bar after it if you're already past it), into the song on the other deck. */
  const endArmed = new Set();
  setInterval(() => {
    if (!open || auto?.running || mash || engine.transition) return;
    for (const d of engine.decks) {
      const o = engine.other(d);
      const now = ctx.currentTime, pos = d.posAt(now);
      const mo = d.mixOutPos();
      if (endArmed.has(d) && pos < mo - 8 * d.period()) endArmed.delete(d);   // moved back before the marker: arm again
      if (!prefs.autoEnd[d.id] || !d.playing() || !o.track || o.playing() || endArmed.has(d)) continue;
      let at = now + (mo - pos) / d.rate();
      if (at - now > 1.5) continue;
      if (at - now < engine.lead + 0.1) {
        // Past the marker: next bar, as long as there's room for a short transition.
        at = startTime(d, { bar: true });
        if (d.posAt(at) > d.duration() - 8 * d.period()) continue;
      }
      endArmed.add(d);
      const plan = chosenTransition(d, o, d.posAt(at));
      startPlan(d, o, plan, at, { auto: true });
      say(`Mixing into ${o.track.title} at the end of ${d.track.title}.`);
    }
  }, 250);

  // Ask the AI DJ about the pair on the decks (the playing one going out), in the background.
  function prepareBrain() {
    const [A, B] = engine.decks;
    if (!A.track || !B.track || !brain.enabled) return;
    const out = B.playing() && !A.playing() ? B : A;
    brain.prepare(out, engine.other(out));
  }
  // The AI's mix-out/in bars show on the waveforms (your own markers still win).
  function applyAiMarks() {
    for (const d of engine.decks) {
      const o = engine.other(d);
      if (!d.track || !o.track) continue;
      const p = brain.get(d, o);
      if (p?.mixOutBar != null) d.track.planOut = d.barPos(p.mixOutBar * 4);
      if (p?.mixInBar != null) o.track.planIn = o.barPos(p.mixInBar * 4);
    }
  }

  function toggleRecord() {
    if (recorder) {
      const rec = recorder.finish(`My transition ${prefs.transitions.length + 1}`);
      engine.recorder = recorder = null;
      if (rec.lanes.length < 1) { say('Nothing moved, so there was nothing to save.'); return; }
      askName(rec.name, (name) => {
        rec.name = name || rec.name;
        prefs.transitions.push(rec);
        prefs.preset = rec.id;
        savePrefs();
        renderPresets();
        paint();
        say(`Saved “${rec.name}”. Pick it and press Transition now to use it.`);
      });
      return;
    }
    const pair = mixPair();
    if (!pair) { say('Start a song first, then record what you do as you mix into the next one.'); return; }
    engine.recorder = recorder = new Recorder(engine, pair.out);
    say('Recording. Mix by hand, then press Stop.');
  }

  /* ---------------- top bar ---------------- */

  function bindTop() {
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-top]');
      if (!b) return;
      const t = b.dataset.top;
      if (t === 'close') close();
      else if (t === 'mode') setMode(b.dataset.v);
      else if (t === 'master') { if (b.dataset.v === 'auto') { engine.masterId = null; engine.manual = null; engine.emit('master'); } else engine.setMaster(b.dataset.v); }
      else if (t === 'manual') openManual();
      else if (t === 'mashup') openMashup();
      else if (t === 'auto') openAuto();
      else if (t === 'settings') openSettings();
      else if (t === 'help') openHelp();
      else if (t === 'midi') toggleLearn();
      else if (t === 'tab') { phoneDeck = b.dataset.v; root.dataset.phoneDeck = phoneDeck; }
      paint();
    });
    root.dataset.phoneDeck = phoneDeck;
    // Phone: swipe between decks.
    let sw = null;
    $('.dj-body').addEventListener('pointerdown', (e) => { if (PHONE.matches && !e.target.closest('input, .dj-knob, canvas')) sw = { x: e.clientX, y: e.clientY }; });
    $('.dj-body').addEventListener('pointerup', (e) => {
      if (!sw) return;
      const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
      sw = null;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) { phoneDeck = dx < 0 ? 'B' : 'A'; root.dataset.phoneDeck = phoneDeck; paint(); }
    });
  }

  function setMode(m) {
    prefs.mode = m; savePrefs();
    root.dataset.mode = m;
    engine.autoSync = m === 'simple';
    paint();
    requestAnimationFrame(draw);
  }

  let sayTimer = 0;
  function say(text) {
    const n = $('.dj-say');
    n.textContent = text;
    n.hidden = !text;
    clearTimeout(sayTimer);
    if (text) sayTimer = setTimeout(() => { n.hidden = true; }, 5200);
  }

  /* ---------------- sheets ---------------- */

  const sheet = $('.dj-sheet');
  let sheetKind = null;
  function showSheet(kind, html, { wide = false } = {}) {
    sheetKind = kind;
    // A fresh body each time, so listeners from the last sheet don't stack up.
    const body = document.createElement('div');
    body.className = 'dj-sheet-body';
    body.innerHTML = html;
    $('.dj-sheet-body').replaceWith(body);
    sheet.classList.toggle('is-wide', wide);
    presence(sheet, true, { y: 12 });
    $('.dj-scrim').hidden = false;
    animate($('.dj-scrim'), [{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    enter($$('.dj-sheet-body > *').slice(0, 10), { y: 6 });
  }
  function closeSheet() {
    if (!sheetKind) return false;
    sheetKind = null;
    presence(sheet, false, { y: 12 });
    const s = $('.dj-scrim');
    animate(s, [{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: 'cubic-bezier(0.4, 0, 1, 1)' })?.finished.then(() => { if (!sheetKind) s.hidden = true; }).catch(() => {});
    return true;
  }
  $('.dj-scrim').addEventListener('click', closeSheet);
  sheet.addEventListener('click', (e) => { if (e.target.closest('[data-sheet="close"]')) closeSheet(); });

  function songRows(entries, act) {
    if (!entries.length) return '<p class="dj-empty">Nothing here yet.</p>';
    return entries.map((en) => {
      const thumb = host.entryThumb(en);
      const midi = !en.active?.audio && !(en.active?.stems || []).some((s) => s.url);
      const mashup = Boolean(en.active?.mashup);
      return `<button type="button" class="dj-song" data-${act}="${esc(en.id)}" ${midi || mashup ? 'disabled' : ''}>
        <span class="dj-song-art">${thumb ? `<img alt="" src="${esc(thumb)}" loading="lazy" decoding="async">` : ''}</span>
        <span class="dj-song-txt"><span class="dj-song-t">${esc(host.entryTitle(en))}</span><span class="dj-song-a">${esc(midi ? 'MIDI arrangement, can’t mix' : mashup ? 'Mashup' : host.entryArtist(en))}</span></span>
        <span class="dj-song-meta e-num">${esc(metaFor(en))}</span></button>`;
    }).join('');
  }

  function metaFor(en) {
    const bpm = en.target?.bpm;
    const k = parseKey(en.target?.key);
    return [bpm ? `${bpm}` : '', k ? camelotLabel(k) : ''].filter(Boolean).join(' · ');
  }

  function openPicker(d, { then = null, title = null } = {}) {
    const lib = host.getLibrary();
    const playlists = host.collections.playlists;
    const queue = host.collections.queue.map((id) => lib.find((e) => e.id === id)).filter(Boolean);
    showSheet('pick', `
      <div class="dj-sheet-head"><h3 class="dj-sheet-title">${esc(title || `Load deck ${d.id}`)}</h3><button type="button" class="icon-btn" data-sheet="close" aria-label="Close">${ICON.close}</button></div>
      <input type="search" class="dj-filter" placeholder="Filter your songs" aria-label="Filter your songs" spellcheck="false" autocomplete="off">
      <div class="dj-pick-tabs" role="tablist">
        <button type="button" class="dj-chip is-on" data-tab="lib">Your songs</button>
        ${queue.length ? '<button type="button" class="dj-chip" data-tab="queue">Up next</button>' : ''}
        ${playlists.map((p) => `<button type="button" class="dj-chip" data-tab="pl:${esc(p.id)}">${esc(p.name)}</button>`).join('')}
      </div>
      <div class="dj-songs" role="list">${songRows(lib, 'pick')}</div>`);
    const list = $('.dj-songs'), filt = $('.dj-filter');
    let source = lib;
    const draw = () => {
      const q = filt.value.trim().toLowerCase();
      list.innerHTML = songRows(source.filter((en) => !q || `${host.entryTitle(en)} ${host.entryArtist(en)}`.toLowerCase().includes(q)), 'pick');
    };
    filt.addEventListener('input', draw);
    $('.dj-pick-tabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-tab]');
      if (!b) return;
      $$('.dj-pick-tabs .dj-chip').forEach((c) => c.classList.toggle('is-on', c === b));
      const t = b.dataset.tab;
      source = t === 'lib' ? lib : t === 'queue' ? queue : (playlists.find((p) => `pl:${p.id}` === t)?.songs || []).map((id) => lib.find((x) => x.id === id)).filter(Boolean);
      draw();
    });
    list.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pick]');
      if (!b) return;
      const en = lib.find((x) => x.id === b.dataset.pick);
      closeSheet();
      if (then) then(en);
      else loadInto(d, en).catch(() => {});
    });
    if (!SMALL) setTimeout(() => filt.focus(), 60);
  }

  function openManual() {
    const cur = engine.manual?.bpm || engine.masterBpm();
    showSheet('manual', `
      <div class="dj-sheet-head"><h3 class="dj-sheet-title">Set the tempo yourself</h3><button type="button" class="icon-btn" data-sheet="close" aria-label="Close">${ICON.close}</button></div>
      <p class="dj-note">Both decks follow this tempo and key instead of either song’s own.</p>
      <label class="dj-field"><span>Tempo</span><input type="number" class="dj-in e-num" id="djManBpm" min="60" max="200" step="0.1" value="${cur.toFixed(1)}"> <span class="dj-unit">BPM</span></label>
      <label class="dj-field"><span>Key</span><select class="dj-in" id="djManKey"><option value="">Keep each song’s key</option>${[...Array(24)].map((_, i) => { const k = { tonic: i % 12, mode: i < 12 ? 'minor' : 'major' }; return `<option value="${i}">${camelotLabel(k)} · ${keyLabel(k)}</option>`; }).join('')}</select></label>
      <div class="dj-row-end"><button type="button" class="ghost-btn" data-man="off">Follow a deck instead</button><button type="button" class="ghost-btn is-primary" data-man="set">Use this tempo</button></div>`);
    $('.dj-sheet-body').addEventListener('click', (e) => {
      const b = e.target.closest('[data-man]');
      if (!b) return;
      if (b.dataset.man === 'off') { engine.manual = null; engine.emit('master'); }
      else {
        const bpm = Math.max(60, Math.min(200, +$('#djManBpm').value || cur));
        const kv = $('#djManKey').value;
        const key = kv === '' ? null : { tonic: +kv % 12, mode: +kv < 12 ? 'minor' : 'major' };
        engine.setManual(bpm, key);
        for (const d of engine.decks) if (d.track) { d.sync = true; engine.matchKey(d); d.applyRate({ glideBeats: d.playing() ? engine.glideBeats : 0, phase: null }); }
      }
      closeSheet();
      paint();
    });
  }

  /* ----- Mashup ----- */

  const mashPick = { beat: null, vocals: null };
  function openMashup() {
    if (!mashPick.beat && mash) mashPick.beat = mash.beat.track?.entry || null;
    if (!mashPick.vocals && mash) mashPick.vocals = mash.vocals.track?.entry || null;
    const slot = (k, label) => {
      const en = mashPick[k];
      return `<button type="button" class="dj-slot${en ? ' is-set' : ''}" data-slot="${k}">
        <span class="dj-slot-k">${label}</span>
        <span class="dj-slot-v">${en ? esc(host.entryTitle(en)) : 'Choose a song'}</span>
        <span class="dj-slot-a">${en ? esc(host.entryArtist(en)) : ''}</span></button>`;
    };
    const ok = mashPick.beat && mashPick.vocals && mashPick.beat !== mashPick.vocals;
    showSheet('mashup', `
      <div class="dj-sheet-head"><h3 class="dj-sheet-title">Make a mashup</h3><button type="button" class="icon-btn" data-sheet="close" aria-label="Close">${ICON.close}</button></div>
      <p class="dj-note">One song’s beat under another song’s vocals. The beat keeps its tempo and key, and the vocals are moved to fit and come in on a downbeat. You can switch that around after.</p>
      <div class="dj-slots">${slot('beat', 'Beat from')}${slot('vocals', 'Vocals from')}</div>
      <div class="dj-row-end"><button type="button" class="ghost-btn is-primary" data-mash="build" ${ok ? '' : 'disabled'}>Build mashup</button></div>`);
    $('.dj-sheet-body').addEventListener('click', (e) => {
      const s = e.target.closest('[data-slot]');
      if (s) {
        const k = s.dataset.slot;
        openPicker(engine.decks[k === 'beat' ? 0 : 1], { title: k === 'beat' ? 'Beat from' : 'Vocals from', then: (en) => { mashPick[k] = en; openMashup(); } });
        return;
      }
      if (e.target.closest('[data-mash="build"]')) buildMashup(mashPick.beat, mashPick.vocals);
    });
  }

  async function buildMashup(beatEntry, vocalEntry, recipe = null) {
    if (!beatEntry || !vocalEntry) return;
    closeSheet();
    auto?.stop(); auto = null;
    engine.transition?.cancel();
    for (const d of engine.decks) { d.stop(); d.resetControls(); }
    const [A, B] = engine.decks;
    root.dataset.mashup = 'loading';
    say('Separating both songs into stems. The first time can take a little while.');
    try {
      await Promise.all([loadInto(A, beatEntry, { needStems: true }), loadInto(B, vocalEntry, { needStems: true })]);
    } catch { root.dataset.mashup = ''; return; }
    if (!A.track || !B.track) { root.dataset.mashup = ''; return; }
    if (!A.hasStems() || !B.hasStems()) { say('One of these songs couldn’t be split into stems, so a mashup won’t work with it.'); root.dataset.mashup = ''; return; }
    mash = recipe ? Mash.applyRecipe(engine, recipe, A, B) : Mash.defaultState(engine, A, B);
    mash.name = recipe?.name || '';
    Mash.applyStems(mash);
    Mash.applyMaster(mash);
    root.dataset.mashup = 'on';
    say('');
    paint();
  }

  function mashBar() {
    if (!mash) return '';
    const m = mash.master === 'beat' ? mash.beat : mash.vocals, f = m === mash.beat ? mash.vocals : mash.beat;
    const km = f.keyMatch;
    const r = tempoRatio(f.bpm(), m.bpm());
    const moved = km ? (km.over ? `Key kept (would need ${km.semitones > 0 ? '+' : ''}${km.semitones})` : km.semitones ? `${km.semitones > 0 ? '+' : ''}${km.semitones} semitone${Math.abs(km.semitones) === 1 ? '' : 's'}` : 'No key change') : '';
    return { m, f, km, r, moved };
  }

  function mashAct(act, v) {
    if (!mash) return;
    if (act === 'master') { mash.master = v; Mash.applyMaster(mash); if (mash.beat.playing()) Mash.play(mash); }
    else if (act === 'entry') { mash.entryBar = Math.max(0, mash.entryBar + +v); if (mash.beat.playing() || mash.vocals.playing()) Mash.play(mash); }
    else if (act === 'start') { mash.beatStartBar = Math.max(0, mash.beatStartBar + +v); if (mash.beat.playing()) Mash.play(mash); }
    else if (act === 'loop') { mash.loopBeat = +v; if (mash.beat.playing()) Mash.play(mash); }
    else if (act === 'play') { if (mash.beat.playing() || mash.vocals.playing()) { mash.beat.pause(); mash.vocals.pause(); } else Mash.play(mash); }
    else if (act === 'save') saveMashup();
    else if (act === 'export') exportMashup();
    else if (act === 'exit') { mash = null; root.dataset.mashup = ''; for (const d of engine.decks) { d.stop(); d.resetControls(); } engine.xcurve = prefs.xcurve; engine.setMaster(null); }
    paint();
  }

  function saveMashup() {
    askName(mash.name || `${mash.vocals.track.title} × ${mash.beat.track.title}`, async (name) => {
      const recipe = Mash.toRecipe(mash, { name });
      mash.name = recipe.name;
      await host.saveMashup(recipe);
      say(`“${recipe.name}” is in your library. It mixes on this device when you play it.`);
    });
  }

  async function exportMashup() {
    const recipe = Mash.toRecipe(mash);
    say('Rendering 0%');
    try {
      const out = await Mash.render(recipe, { beat: mash.beat.track, vocals: mash.vocals.track }, { onProgress: (p) => say(`Rendering ${Math.round(p * 100)}%`) });
      const blob = wavBlob([out.beat, out.vocals]);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${recipe.name.replace(/[^\w\- ×]+/g, '').slice(0, 80) || 'Mashup'}.wav`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      say('Saved as a WAV file.');
    } catch (err) { say(`Couldn’t render it: ${err?.message || err}`); }
  }

  /* ----- Auto DJ ----- */

  function openAuto(playlistId = null) {
    const live = engine.decks.find((d) => d.playing())?.track?.entry;
    const pls = host.collections.playlists;
    if (auto && !playlistId) return showAuto();
    const sources = [
      ...pls.map((p) => ({ id: `pl:${p.id}`, name: p.name, songs: p.songs })),
      ...(host.collections.queue.length ? [{ id: 'queue', name: 'Up next', songs: host.collections.queue }] : []),
    ];
    if (playlistId) {
      const src = sources.find((s) => s.id === `pl:${playlistId}`);
      if (src) return startAutoFrom(src);
    }
    showSheet('auto-src', `
      <div class="dj-sheet-head"><h3 class="dj-sheet-title">Auto DJ</h3><button type="button" class="icon-btn" data-sheet="close" aria-label="Close">${ICON.close}</button></div>
      <p class="dj-note">Play a set to start Auto DJ. Encore checks each recording as it loads, skips unavailable or incompatible tracks and keeps going with similar songs from the web.</p>
      <div class="dj-set-list">${SETS.map((set, i) => `
        <div class="dj-set-row">
          <details>
            <summary>${esc(set.name)} <span class="dj-song-meta">${set.tracks.length} songs · ~${set.tracks[0].bpm} BPM</span></summary>
            <ol class="dj-note">${set.tracks.map((t) => `<li>${esc(t.title)} · ${esc(t.artist)}</li>`).join('')}</ol>
          </details>
          <button type="button" class="ghost-btn" data-set="${i}" aria-label="Play ${esc(set.name)}">${ICON.play} Play</button>
        </div>`).join('')}</div>
      <p class="dj-note">Web mix searches for songs in the same genre and checks their tempo and key. Picks stay in this mix.</p>
      <div class="dj-row">
        ${live ? '<button type="button" class="ghost-btn is-primary" data-web="live">Continue from the playing song</button>' : ''}
        <button type="button" class="ghost-btn" data-web="pick">Start a web mix from one song</button>
      </div>
      <div class="dj-songs">${sources.length ? sources.map((s) => `<button type="button" class="dj-song" data-src="${esc(s.id)}"><span class="dj-song-txt"><span class="dj-song-t">${esc(s.name)}</span><span class="dj-song-a">${s.songs.length} song${s.songs.length === 1 ? '' : 's'}</span></span></button>`).join('') : '<p class="dj-empty">You can also mix a playlist or queue here.</p>'}</div>`);
    $('.dj-sheet-body').addEventListener('click', (e) => {
      const play = e.target.closest('[data-set]');
      if (play) {
        const set = SETS[+play.dataset.set];
        setupAuto(setItems(set, host.getLibrary()), set.name, true, set.genre);
        closeSheet();
        auto.start();
        return;
      }
      const web = e.target.closest('[data-web]');
      if (web) {
        const begin = (entry) => setupAuto([{ entry }], 'Web mix', true);
        if (web.dataset.web === 'live') begin(live);
        else openPicker(focusDeck, { title: 'Start a web mix', then: begin });
        return;
      }
      const b = e.target.closest('[data-src]');
      if (b) startAutoFrom(sources.find((s) => s.id === b.dataset.src));
    });
  }

  function startAutoFrom(src) {
    const lib = host.getLibrary();
    const items = src.songs.map((id) => lib.find((e) => e.id === id)).filter((e) => e && (e.active?.audio || (e.active?.stems || []).some((s) => s.url)) && !e.active?.mashup).map((entry) => ({ entry }));
    if (items.length < 2) { say('Auto DJ needs at least two songs that are recordings.'); return; }
    setupAuto(items, src.name);
  }

  function setupAuto(items, name, web = false, genre = null) {
    mash = null; root.dataset.mashup = '';
    auto?.stop();
    auto = new AutoDJ(engine, items, {
      load: (en, d, o) => loadInto(d, en, o), brain, discover: web ? discover : null, genre,
    });
    auto.name = name;
    auto.returnTempo = prefs.returnTempo;
    auto.addEventListener('change', () => {
      if (sheetKind === 'auto') renderAuto();
      if (genre && !auto.running && auto.status && !sheetKind && open) say(auto.status);
      paint();
    });
    if (!genre) showAuto();
  }

  function showAuto() {
    showSheet('auto', `
      <div class="dj-sheet-head"><h3 class="dj-sheet-title">Auto DJ · ${esc(auto.name)}</h3><button type="button" class="icon-btn" data-sheet="close" aria-label="Close">${ICON.close}</button></div>
      <div class="dj-row"><button type="button" class="ghost-btn is-primary" data-auto="go"></button><button type="button" class="ghost-btn" data-auto="source">Change source</button><button type="button" class="ghost-btn" data-auto="harmonic" title="Reorder so keys and tempos flow (your playlist stays as it is)">Harmonic order</button><button type="button" class="ghost-btn" data-auto="undo">Undo order</button></div>
      <div class="dj-auto-list"></div>`, { wide: true });
    $('.dj-sheet-body').addEventListener('click', (e) => {
      const b = e.target.closest('[data-auto]');
      if (!b) return;
      const a = b.dataset.auto;
      if (a === 'go') { if (auto.running) auto.stop(); else { closeSheet(); auto.start(Math.max(0, auto.pos)); } }
      else if (a === 'source') { auto.stop(); auto = null; return openAuto(); }
      else if (a === 'harmonic') { auto.harmonic(analysisFor); say('Reordered for smooth keys and tempos. Your playlist is unchanged.'); }
      else if (a === 'undo') auto.undoOrder();
      else if (a === 'out') { const it = auto.items[+b.dataset.i]; it.gap.outShift += +b.dataset.d; }
      else if (a === 'up') auto.move(+b.dataset.k, +b.dataset.k - 1);
      renderAuto();
    });
    $('.dj-sheet-body').addEventListener('change', (e) => {
      const s = e.target.closest('[data-gap]');
      if (!s) return;
      const it = auto.items[+s.dataset.i];
      if (s.dataset.gap === 'preset') it.gap.preset = s.value || null;
      else it.gap.beats = +s.value;
    });
    renderAuto();
  }

  function analysisFor(entry) {
    const d = engine.decks.find((x) => x.track?.id === entry.id);
    return d ? { bpm: d.bpm(), key: d.track.key } : null;
  }

  function renderAuto() {
    if (!auto) return;
    $('[data-auto="go"]').textContent = auto.running ? 'Stop the mix' : auto.pos > 0 ? 'Carry on' : 'Start the mix';
    for (const action of ['harmonic', 'undo']) {
      const button = $('[data-auto="' + action + '"]');
      button.hidden = Boolean(auto.discover);
      button.disabled = Boolean(engine.transition);
    }
    $('[data-auto="undo"]').disabled = !auto.prevOrder || Boolean(engine.transition);
    const rows = auto.order.map((i, k) => {
      const it = auto.items[i], en = it.entry;
      const now = k === auto.pos, done = k < auto.pos;
      const gap = k < auto.order.length - 1 ? `
        <div class="dj-gap">
          <select class="dj-in" data-gap="preset" data-i="${i}" aria-label="Transition after this song"><option value="">Auto</option>${Object.entries(PRESETS).map(([id, p]) => `<option value="${id}" ${it.gap.preset === id ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select>
          <select class="dj-in" data-gap="beats" data-i="${i}" aria-label="Length">${LENGTHS.map((b) => `<option value="${b}" ${it.gap.beats === b ? 'selected' : ''}>${b} beats</option>`).join('')}</select>
          <span class="dj-gap-out">Mix out ${it.gap.outShift ? `${it.gap.outShift > 0 ? '+' : ''}${it.gap.outShift} phrase${Math.abs(it.gap.outShift) === 1 ? '' : 's'}` : 'at the suggested point'}</span>
          <button type="button" class="icon-btn" data-auto="out" data-i="${i}" data-d="-1" aria-label="Mix out a phrase earlier">‹</button><button type="button" class="icon-btn" data-auto="out" data-i="${i}" data-d="1" aria-label="Mix out a phrase later">›</button>
        </div>` : '';
      return `<div class="dj-auto-row${now ? ' is-now' : ''}${done ? ' is-done' : ''}">
        <span class="dj-auto-n e-num">${k + 1}</span>
        <span class="dj-song-txt"><span class="dj-song-t">${esc(host.entryTitle(en))}</span><span class="dj-song-a">${esc(host.entryArtist(en))} ${metaFor(en) ? '· ' + esc(metaFor(en)) : ''}</span></span>
        ${k > auto.pos + 1 && !auto.discover && !engine.transition ? `<button type="button" class="icon-btn" data-auto="up" data-k="${k}" aria-label="Move up">↑</button>` : ''}
      </div>${gap}`;
    }).join('');
    $('.dj-auto-list').innerHTML = rows + (auto.status ? `<p class="dj-note">${esc(auto.status)}</p>` : '');
  }

  /* ----- settings + help ----- */

  function openSettings() {
    const seg = (key, opts) => `<div class="dj-seg" data-pref="${key}">${opts.map(([v, l]) => `<button type="button" class="dj-chip${String(prefs[key]) === String(v) ? ' is-on' : ''}" data-v="${v}">${l}</button>`).join('')}</div>`;
    const canSink = 'setSinkId' in HTMLMediaElement.prototype;
    showSheet('settings', `
      <div class="dj-sheet-head"><h3 class="dj-sheet-title">DJ settings</h3><button type="button" class="icon-btn" data-sheet="close" aria-label="Close">${ICON.close}</button></div>
      <div class="dj-set"><span>Crossfader</span>${seg('xcurve', [['smooth', 'Smooth'], ['dip', 'Full in the middle'], ['cut', 'Sharp (scratch)']])}</div>
      <div class="dj-set"><span>Tempo matching glides over</span>${seg('glide', [[0, 'Instant'], [8, '8 beats'], [16, '16'], [32, '32']])}</div>
      <div class="dj-set"><span>Match keys</span>${seg('autoKey', [[true, 'On'], [false, 'Off']])}</div>
      <div class="dj-set"><span>Furthest key move</span>${seg('keyCap', [[2, '2 semitones'], [3, '3'], [4, '4']])}<small>Bigger moves make vocals sound processed. Past this, the key stays and the readout turns red.</small></div>
      <div class="dj-set"><span>AI transitions</span>${seg('ai', [[true, 'On'], [false, 'Off']])}<small>Plans each transition for the two songs with Cloak’s model, in the background. If a plan isn’t ready, the built-in planner mixes.</small></div>
      <div class="dj-set"><span>Even out loudness</span>${seg('matchLoudness', [[true, 'On'], [false, 'Off']])}<small>Quiet and loud recordings play at about the same level.</small></div>
      <div class="dj-set"><span>After a transition</span>${seg('returnTempo', [[true, 'Glide back to the song’s own tempo'], [false, 'Stay at the mix tempo']])}</div>
      <div class="dj-set"><span>Snap to the beat (quantize)</span>${seg('quantize', [[true, 'On'], [false, 'Off']])}</div>
      ${canSink ? `<div class="dj-set"><span>Headphones (pre-listen)</span><select class="dj-in" id="djCueSink"><option value="">Off</option></select><small>Sends decks with the headphones button on to a second output, like a DJ mixer’s cue.</small></div>` : ''}
      ${navigator.requestMIDIAccess ? `<div class="dj-set"><span>MIDI controller</span><div class="dj-row"><button type="button" class="ghost-btn" data-top="midi">Learn controls</button><button type="button" class="ghost-btn" data-midi-clear>Clear mappings</button></div><small>Press Learn, click a control here, then move a knob, fader or button on your controller.</small></div>` : ''}`);
    $('.dj-sheet-body').addEventListener('click', (e) => {
      const b = e.target.closest('.dj-seg [data-v]');
      if (b) {
        const key = b.parentElement.dataset.pref;
        let v = b.dataset.v;
        v = v === 'true' ? true : v === 'false' ? false : isNaN(+v) ? v : +v;
        prefs[key] = v; savePrefs();
        $$('.dj-chip', b.parentElement).forEach((c) => c.classList.toggle('is-on', c === b));
        engine.autoKey = prefs.autoKey; engine.keyCap = prefs.keyCap; engine.glideBeats = prefs.glide;
        if (key === 'xcurve') engine.setCurve(v);
        if (key === 'quantize') for (const d of engine.decks) d.quantize = v;
        if (key === 'autoKey' || key === 'keyCap') for (const d of engine.decks) if (d.track) engine.matchKey(d);
        if (auto) auto.returnTempo = prefs.returnTempo;
        brain.enabled = prefs.ai;
        if (key === 'ai' && v) prepareBrain();
        if (key === 'matchLoudness') { engine.matchLoudness = v; for (const d of engine.decks) if (d.track) d.applyAutoGain(); }
        paint();
      }
      if (e.target.closest('[data-midi-clear]')) { prefs.midi = {}; savePrefs(); say('MIDI mappings cleared.'); }
    });
    if (canSink) fillSinks();
  }

  async function fillSinks() {
    const sel = $('#djCueSink');
    if (!sel) return;
    const devs = (await navigator.mediaDevices?.enumerateDevices?.().catch(() => [])) || [];
    const outs = devs.filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default');
    sel.innerHTML = '<option value="">Off</option>' + outs.map((d, i) => `<option value="${esc(d.deviceId)}" ${prefs.cueSink === d.deviceId ? 'selected' : ''}>${esc(d.label || `Output ${i + 1}`)}</option>`).join('');
    sel.addEventListener('change', () => { prefs.cueSink = sel.value; savePrefs(); setupCueOut(); });
  }

  let cueAudio = null;
  function setupCueOut() {
    if (!prefs.cueSink) { if (cueAudio) { cueAudio.pause(); cueAudio = null; } if (engine.decks.some((d) => d.cueOn)) say('Pick a headphones output in DJ settings to pre-listen.'); return; }
    if (!cueAudio) {
      const dest = ctx.createMediaStreamDestination();
      engine.cueBus.connect(dest);
      cueAudio = new Audio();
      cueAudio.srcObject = dest.stream;
    }
    cueAudio.setSinkId(prefs.cueSink).then(() => cueAudio.play()).catch(() => say('Couldn’t use that output for headphones.'));
  }

  function openHelp() {
    const rows = [
      ['Play / pause', 'Z', 'M'], ['Cue', 'X', 'N'], ['Sync on / off', 'C', 'B'], ['Hot cues 1 to 4 (Shift clears)', '1 2 3 4', '7 8 9 0'],
      ['Loop 4 beats on / off', 'A', 'J'], ['Loop half / double', 'S  D', 'K  L'], ['Jump back / forward', 'Q  W', 'O  P'],
      ['Nudge slower / faster (hold)', 'E  R', 'U  I'], ['Filter down / up', 'F  G', 'H  ;'], ['Low kill', 'V', '/'],
    ];
    showSheet('help', `
      <div class="dj-sheet-head"><h3 class="dj-sheet-title">Keyboard</h3><button type="button" class="icon-btn" data-sheet="close" aria-label="Close">${ICON.close}</button></div>
      <table class="dj-keys"><thead><tr><th></th><th>Deck A</th><th>Deck B</th></tr></thead><tbody>
      ${rows.map(([a, b, c]) => `<tr><td>${a}</td><td><kbd>${b.split(/\s+/).join('</kbd> <kbd>')}</kbd></td><td><kbd>${c.split(/\s+/).join('</kbd> <kbd>')}</kbd></td></tr>`).join('')}
      </tbody></table>
      <table class="dj-keys"><tbody>
      <tr><td>Space</td><td>Play / pause the deck you used last</td></tr>
      <tr><td><kbd>←</kbd> <kbd>→</kbd></td><td>Crossfader (Shift for big steps, Home / End for all the way)</td></tr>
      <tr><td><kbd>↑</kbd> <kbd>↓</kbd></td><td>Master volume</td></tr>
      <tr><td><kbd>Enter</kbd></td><td>Transition now (Shift+Enter: on the next bar)</td></tr>
      <tr><td><kbd>T</kbd> / <kbd>Y</kbd></td><td>Next transition / next length</td></tr>
      <tr><td><kbd>-</kbd> <kbd>=</kbd></td><td>Zoom the waveforms</td></tr>
      <tr><td><kbd>?</kbd></td><td>This sheet</td></tr>
      </tbody></table>`, { wide: true });
  }

  function askName(def, cb) {
    showSheet('name', `
      <div class="dj-sheet-head"><h3 class="dj-sheet-title">Name it</h3><button type="button" class="icon-btn" data-sheet="close" aria-label="Close">${ICON.close}</button></div>
      <input type="text" class="dj-in dj-name" maxlength="80" value="${esc(def)}" aria-label="Name" spellcheck="false" autocomplete="off">
      <div class="dj-row-end"><button type="button" class="ghost-btn is-primary" data-name="ok">Save</button></div>`);
    const inp = $('.dj-name');
    setTimeout(() => { inp.focus(); inp.select(); }, 60);
    const done = () => { const v = inp.value.trim(); closeSheet(); cb(v); };
    $('[data-name="ok"]').addEventListener('click', done);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done(); } });
  }

  /* ---------------- keyboard ---------------- */

  function bindKeys() {
    const typing = (n) => n && (n.isContentEditable || ['TEXTAREA', 'SELECT'].includes(n.tagName) || (n.tagName === 'INPUT' && !['range', 'checkbox', 'radio', 'button'].includes(n.type)));
    const [A, B] = engine.decks;
    const held = new Set();
    let lastShift = false;
    addEventListener('keydown', (e) => { lastShift = e.shiftKey; }, { capture: true });
    const map = {
      KeyZ: () => A.togglePlay(), KeyX: () => A.cueButton(), KeyC: () => engine.setSync(A, !A.sync),
      KeyM: () => B.togglePlay(), KeyN: () => B.cueButton(), KeyB: () => engine.setSync(B, !B.sync),
      KeyA: () => A.autoLoop(4), KeyS: () => A.loopSize(0.5), KeyD: () => A.loopSize(2),
      KeyJ: () => B.autoLoop(4), KeyK: () => B.loopSize(0.5), KeyL: () => B.loopSize(2),
      KeyQ: () => A.beatJump(-4), KeyW: () => A.beatJump(4), KeyO: () => B.beatJump(-4), KeyP: () => B.beatJump(4),
      KeyF: () => A.set('filter', Math.max(-1, A.ctl.filter - 0.1)), KeyG: () => A.set('filter', Math.min(1, A.ctl.filter + 0.1)),
      KeyH: () => B.set('filter', Math.max(-1, B.ctl.filter - 0.1)), Semicolon: () => B.set('filter', Math.min(1, B.ctl.filter + 0.1)),
      KeyV: () => A.set('low', A.ctl.low <= -0.99 ? 0 : -1), Slash: () => B.set('low', B.ctl.low <= -0.99 ? 0 : -1),
      KeyT: () => { const ids = ['auto', ...Object.keys(PRESETS), ...prefs.transitions.map((t) => t.id)]; prefs.preset = ids[(ids.indexOf(prefs.preset) + 1) % ids.length]; savePrefs(); },
      KeyY: () => { prefs.beats = LENGTHS[(LENGTHS.indexOf(prefs.beats) + 1) % LENGTHS.length]; savePrefs(); },
      Enter: () => transitionNow({ bar: held.has('ShiftLeft') || held.has('ShiftRight') || lastShift }),
      Minus: () => { prefs.zoom = Math.max(6, prefs.zoom / 1.25); savePrefs(); },
      Equal: () => { prefs.zoom = Math.min(90, prefs.zoom * 1.25); savePrefs(); },
    };
    const bend = { KeyE: [A, -0.04], KeyR: [A, 0.04], KeyU: [B, -0.04], KeyI: [B, 0.04] };
    const cues = { Digit1: [A, 0], Digit2: [A, 1], Digit3: [A, 2], Digit4: [A, 3], Digit7: [B, 0], Digit8: [B, 1], Digit9: [B, 2], Digit0: [B, 3] };
    addEventListener('keydown', (e) => {
      if (!open) return;
      const a = document.activeElement;
      if (e.key === 'Escape') { e.stopImmediatePropagation(); if (learn) toggleLearn(); else closeSheet(); return; }
      if (typing(a) || e.metaKey || e.ctrlKey || e.altKey) { if (typing(a)) e.stopImmediatePropagation(); return; }
      if (sheetKind && sheetKind !== 'help') return;
      // Knobs and sliders own their arrows when focused.
      if (a?.classList?.contains('dj-knob') && e.key.startsWith('Arrow')) return;
      const code = e.code;
      let handled = true;
      if (code === 'Space') { if (!e.repeat && focusDeck.track) focusDeck.togglePlay(); }
      else if (e.key === '?') openHelp();
      else if (bend[code]) { if (!e.repeat) { const [d, amt] = bend[code]; if (d.track) { d.bend(amt); held.add(code); } } }
      else if (cues[code]) { const [d, i] = cues[code]; if (d.track && !e.repeat) { focusDeck = d; d.hotCue(i, { clear: e.shiftKey }); } }
      else if (code === 'ArrowLeft' || code === 'ArrowRight') engine.setXfade(engine.xfade + (code === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 0.25 : 0.05));
      else if (code === 'Home') engine.setXfade(0);
      else if (code === 'End') engine.setXfade(1);
      else if (code === 'ArrowUp' || code === 'ArrowDown') engine.setMasterVolume(Math.max(0, Math.min(1, (engine.masterVol ?? 0.9) + (code === 'ArrowUp' ? 0.05 : -0.05))));
      else if (map[code]) { if (!e.repeat) { const fn = map[code]; const deckKey = /Key[ZXCASDQWFGV]/.test(code) ? A : /Key[MNBJKLOPH]|Semicolon|Slash/.test(code) ? B : null; if (deckKey && !deckKey.track) handled = true; else fn(); if (deckKey) focusDeck = deckKey; } }
      else handled = false;
      if (handled) { e.preventDefault(); e.stopImmediatePropagation(); if (a && a !== document.body && a.matches('button')) a.blur(); paint(); }
    }, { capture: true });
    addEventListener('keyup', (e) => {
      if (!open) return;
      if (held.has(e.code)) { held.delete(e.code); const [d] = bend[e.code]; d.applyRate(); }
      if (e.code === 'Space') e.preventDefault();
    }, { capture: true });
  }

  /* ---------------- MIDI ---------------- */

  let learn = false, armed = null, midi = null;
  function bindMidi() {
    $('[data-top="midi"]').hidden = !navigator.requestMIDIAccess;
    root.addEventListener('pointerdown', (e) => {
      if (!learn) return;
      const t = e.target.closest('[data-midi]');
      if (!t) return;
      e.preventDefault(); e.stopPropagation();
      $$('.is-armed').forEach((x) => x.classList.remove('is-armed'));
      armed = t.dataset.midi;
      t.classList.add('is-armed');
      say('Now move a control on your controller.');
    }, true);
    if (Object.keys(prefs.midi || {}).length) connectMidi();
  }
  async function connectMidi() {
    if (midi || !navigator.requestMIDIAccess) return midi;
    try { midi = await navigator.requestMIDIAccess(); } catch { say('This browser didn’t allow MIDI.'); return null; }
    const hook = () => { for (const inp of midi.inputs.values()) inp.onmidimessage = onMidi; };
    hook();
    midi.onstatechange = hook;
    return midi;
  }
  async function toggleLearn() {
    learn = !learn;
    root.classList.toggle('is-learning', learn);
    armed = null;
    $$('.is-armed').forEach((x) => x.classList.remove('is-armed'));
    if (learn) { closeSheet(); if (!(await connectMidi())) { learn = false; root.classList.remove('is-learning'); return; } say('MIDI learn: click a control, then move one on your controller. Esc when done.'); }
    else say('');
  }
  function onMidi(ev) {
    const [st, d1, d2] = ev.data;
    const type = st & 0xf0, ch = st & 0x0f;
    if (type !== 0xb0 && type !== 0x90 && type !== 0x80) return;
    const sig = `${type === 0xb0 ? 'cc' : 'n'}:${ch}:${d1}`;
    if (learn && armed) {
      prefs.midi[sig] = armed; savePrefs();
      const el = $(`[data-midi="${CSS.escape(armed)}"]`);
      el?.classList.remove('is-armed');
      say(`Mapped. Click the next control, or Esc to finish.`);
      armed = null;
      return;
    }
    const target = prefs.midi[sig];
    if (!target) return;
    const el = $(`[data-midi="${CSS.escape(target)}"]`);
    if (!el) return;
    const v = type === 0x80 ? 0 : d2 / 127;
    const k = [...knobs.values()].find((kn) => kn.el === el);
    if (k) { k.set(k.min + v * (k.max - k.min), true); return; }
    if (el.tagName === 'INPUT') { el.value = +el.min + v * (+el.max - +el.min); el.dispatchEvent(new Event('input', { bubbles: true })); return; }
    if (type === 0x90 && d2 > 0) el.click();
    else if (type === 0xb0 && d2 > 63) el.click();
  }

  /* ---------------- painting ---------------- */

  let paintQueued = false;
  function paint() {
    if (paintQueued) return;
    paintQueued = true;
    requestAnimationFrame(() => { paintQueued = false; paintNow(); });
  }
  for (const t of ['deck', 'ctl', 'load', 'xfade', 'master', 'transition']) engine.addEventListener(t, paint);

  function paintNow() {
    if (!open) return;
    for (const d of engine.decks) {
      const o = engine.other(d);
      if (d.track && o.track && !engine.transition) { const g = chosenTransition(d, o, d.mixOutPos()); plannedBeats.set(d, g.recorded ? g.recorded.beats : g.beats); }
    }
    const master = engine.masterDeck();
    const mk = engine.masterKey();
    for (const d of engine.decks) {
      const el = deckEl(d), t = d.track;
      el.classList.toggle('has-track', Boolean(t));
      el.classList.toggle('is-playing', d.playing());
      el.classList.toggle('is-master', master === d);
      $('.dk-title', el).textContent = t ? t.title : 'Choose a song';
      $('.dk-artist', el).textContent = t ? t.artist : `Deck ${d.id}`;
      const img = $('.dk-art img', el);
      if (t?.art) { if (img.getAttribute('src') !== t.art) img.src = t.art; img.hidden = false; } else img.hidden = true;
      $('.dk-play', el).innerHTML = d.playing() ? ICON.pause : ICON.play;
      $('.dk-play', el).setAttribute('aria-label', d.playing() ? `Pause deck ${d.id}` : `Play deck ${d.id}`);
      pressed($('[data-act="sync"]', el), d.sync);
      pressed($('[data-act="master"]', el), engine.masterId === d.id);
      pressed($('[data-act="keylock"]', el), d.keylock);
      $('.dk-bpm', el).textContent = t ? fmtBpm(d.bpm() * d.targetRate()) : '–';
      $('.dk-bpm-own', el).textContent = t ? `${fmtBpm(d.bpm())} own` : '';
      const k = t ? d.key() : null;
      $('.dk-cam', el).textContent = k ? camelotLabel(k) : '–';
      $('.dk-keyname', el).textContent = k ? keyLabel(k) : '';
      const match = $('.dk-match', el);
      if (t && mk && master !== d) {
        const f = fit(mk, k);
        const km = d.keyMatch;
        const moved = d.keyShift ? `${d.keyShift > 0 ? '+' : ''}${d.keyShift} st` : '';
        match.textContent = km?.over ? `${fitWord(f)} · key kept` : [fitWord(f), moved].filter(Boolean).join(' · ');
        match.dataset.tone = km?.over ? 'bad' : fitTone(f);
        match.hidden = false;
      } else match.hidden = true;
      const tv = $('.dk-tempo-fader', el);
      if (document.activeElement !== tv) tv.value = String(((d.sync ? d.targetRate() : d.tempo) - 1) / d.tempoRange);
      $('.dk-tempo-val', el).textContent = t ? `${(((d.sync ? d.targetRate() : d.tempo) - 1) * 100).toFixed(2)}%` : '0.00%';
      $('.dk-pitch', el).textContent = d.pitch ? `${d.pitch > 0 ? '+' : ''}${d.pitch}` : '0';
      $$('[data-act="hot"]', el).forEach((b, i) => { b.classList.toggle('is-set', d.hot[i] != null); b.title = d.hot[i] != null ? `Hot cue ${i + 1} at ${fmtTime(d.hot[i])} (Shift-click clears)` : `Set hot cue ${i + 1}`; });
      const len = d.loop ? (d.loop.end - d.loop.start) / d.period() : 0;
      $$('[data-act="loop"]', el).forEach((b) => pressed(b, Math.abs(len - +b.dataset.beats) < 1e-3));
      $('[data-act="loop-exit"]', el).disabled = !d.loop;
      $('[data-act="jumpsize"]', el).textContent = String(d.jumpSize || 4);
      // Stems
      const stems = t ? d.stems() : [];
      const box = $('.dk-stems', el);
      const sig = stems.join(',');
      if (box.dataset.sig !== sig) {
        box.dataset.sig = sig;
        box.innerHTML = !t ? '' : stems[0] === 'mix'
          ? `<button type="button" class="ghost-btn dk-split" data-act="split">Split into stems</button><span class="dj-note">Vocals, drums, bass and music on their own faders.</span>`
          : stems.map((r) => `<div class="dk-stem" data-role="${r}">
              <button type="button" class="dj-chip dk-stem-name" data-act="stem-toggle" data-role="${r}" data-midi="${d.id}.stem.${r}">${STEM_LABEL[r]}</button>
              <input type="range" class="dk-stem-vol pro" data-role="${r}" min="0" max="1" step="0.01" value="1" aria-label="${STEM_LABEL[r]} volume" data-midi="${d.id}.stemvol.${r}">
              <button type="button" class="dk-sm pro" data-act="stem-solo" data-role="${r}" aria-label="Solo ${STEM_LABEL[r]}">S</button>
            </div>`).join('');
      }
      for (const r of stems) {
        if (r === 'mix') continue;
        const row = $(`.dk-stem[data-role="${r}"]`, box);
        if (!row) continue;
        const st = d.stemState[r];
        row.classList.toggle('is-muted', !d.stemAudible(r));
        pressed($('[data-act="stem-toggle"]', row), d.stemAudible(r));
        pressed($('[data-act="stem-solo"]', row), st.solo);
        const vol = $('.dk-stem-vol', row);
        if (document.activeElement !== vol) vol.value = String(d.get('stem:' + r));
      }
      // FX
      $$('[data-act="fx-type"]', el).forEach((b) => pressed(b, d.fx.type === b.dataset.fx));
      const def = FX_TYPES.find((f) => f.id === d.fx.type);
      const bb = $('.dk-fx-beats', el);
      const bsig = def ? def.id : '';
      if (bb.dataset.sig !== bsig) {
        bb.dataset.sig = bsig;
        bb.innerHTML = def ? def.beats.map((b) => `<button type="button" class="dj-chip" data-act="fx-beat" data-beat="${b}">${beatLabel(b)}</button>`).join('') : '';
      }
      $$('[data-act="fx-beat"]', el).forEach((b) => pressed(b, +b.dataset.beat === d.fx.beat));
      pressed($('[data-act="fx-on"]', el), d.fx.on);
      $('[data-act="fx-on"]', el).disabled = !d.fx.type;
      $('.dk-grid-bpm', el).textContent = t ? `${d.bpm().toFixed(2)} BPM${d.bpmOverride ? ' (set by you)' : ''}${d.gridShift ? ` · grid ${d.gridShift > 0 ? '+' : ''}${Math.round(d.gridShift * 1000)} ms` : ''}` : '';
      // Mixer strip
      const strip = $(`.mx-strip[data-deck="${d.id}"]`);
      for (const c of ['trim', 'low', 'mid', 'high', 'filter']) knobs.get(`${d.id}.${c}`)?.set(d.get(c));
      knobs.get(`${d.id}.filter2`)?.set(d.get('filter'));
      knobs.get(`${d.id}.fxamt`)?.set(d.fx.amount);
      knobs.get(`${d.id}.fader`)?.set(d.get('fader'));
      pressed($('.mx-cue', strip), Boolean(d.cueOn));
      $$('[data-kill]', strip).forEach((b) => pressed(b, d.ctl[b.dataset.kill] <= -0.99));
    }
    // Top
    $$('[data-top="master"]').forEach((b) => pressed(b, (b.dataset.v === 'auto' && !engine.masterId && !engine.manual) || b.dataset.v === engine.masterId));
    $('.dj-master-bpm').textContent = `${fmtBpm(engine.masterBpm())}${engine.manual ? ' set' : ''}`;
    pressed($('[data-top="manual"]'), Boolean(engine.manual));
    $$('[data-top="mode"]').forEach((b) => pressed(b, b.dataset.v === prefs.mode));
    $$('[data-top="tab"]').forEach((b) => pressed(b, b.dataset.v === phoneDeck));
    pressed($('[data-top="auto"]'), Boolean(auto?.running));
    $('.dj-auto-now').hidden = !auto?.running;
    if (auto?.running) {
      const up = auto.upcoming();
      const detail = auto.status || (up ? 'Next · ' + host.entryTitle(up.entry) : auto.discover ? 'Web mix' : 'Last song');
      $('.dj-auto-now').textContent = `${auto.genre ? auto.name : 'Auto DJ'} · ${auto.pos + 1} of ${auto.order.length} · ${detail}`;
    }
    // Crossfader
    const xf = engine.xfadeNow();
    knobs.get('x')?.set(xf); knobs.get('x2')?.set(xf);
    // Transition panel
    const pair = mixPair();
    $$('[data-tx="preset"]').forEach((b) => pressed(b, b.dataset.v === prefs.preset));
    $$('[data-tx="beats"]').forEach((b) => pressed(b, +b.dataset.v === prefs.beats));
    $$('[data-tx="when"]').forEach((b) => pressed(b, b.dataset.v === prefs.when));
    for (const d of engine.decks) {
      const b = $('[data-act="autoend"]', deckEl(d));
      pressed(b, prefs.autoEnd[d.id]);
      b.disabled = !d.track;
    }
    const both = pair && pair.out.hasStems() && pair.inn.hasStems();
    $$('.tx-presets .needs-stems').forEach((b) => { b.classList.toggle('is-unavailable', !both); b.title = both ? PRESETS[b.dataset.v].hint : `${PRESETS[b.dataset.v].hint} Needs stems on both songs.`; });
    const mixBtn = $('[data-tx="mix"]');
    const tr = engine.transition;
    let label, why = '';
    if (tr) {
      label = tr.pending() ? `${tr.label} starts in ${beatsUntil(tr)} · tap to cancel` : `${tr.label} · mixing`;
      why = tr.reason ? `${tr.source === 'ai' ? 'AI: ' : ''}${tr.reason}` : '';
    } else if (!pair) label = engine.decks.some((d) => d.track) ? 'Play' : 'Choose a song';
    else if (!pair.inn.track) label = `Load deck ${pair.inn.id}`;
    else {
      const g = chosenTransition(pair.out, pair.inn);
      label = `Transition now · ${g.recorded ? g.recorded.name : planLabel(g)}`;
      why = g.reason ? `${g.source === 'ai' ? 'AI: ' : ''}${g.reason}` : '';
    }
    $('.tx-why').textContent = why;
    mixBtn.querySelector('span').textContent = label;
    mixBtn.disabled = Boolean(tr && !tr.pending());
    mixBtn.classList.toggle('is-pending', Boolean(tr?.pending()));
    $('[data-tx="cancel"]').hidden = !tr;
    const rec = $('[data-tx="record"]');
    pressed(rec, Boolean(recorder));
    rec.querySelector('span').textContent = recorder ? 'Stop recording' : 'Record a transition';
    $$('[data-tx="forget"]').forEach((b) => b.remove());
    const userSel = prefs.transitions.find((t) => t.id === prefs.preset);
    if (userSel) $('.tx-presets').insertAdjacentHTML('beforeend', `<button type="button" class="dj-chip is-quiet" data-tx="forget" data-v="${esc(userSel.id)}">Delete “${esc(userSel.name)}”</button>`);
    // Mashup bar
    const mb = $('.mx-mash');
    mb.hidden = root.dataset.mashup !== 'on';
    if (mash && root.dataset.mashup === 'on') {
      const info = mashBar();
      $('.mash-tempo').textContent = `${fmtBpm(info.m.bpm())} BPM from the ${mash.master === 'beat' ? 'beat' : 'vocals'}`;
      $('.mash-key').textContent = info.moved ? `${mash.master === 'beat' ? 'Vocals' : 'Beat'}: ${info.moved}` : '';
      $('.mash-key').dataset.tone = info.km ? (info.km.over ? 'bad' : fitTone(info.km.fit)) : 'good';
      $('.mash-entry').textContent = `Vocals come in at bar ${mash.entryBar + 1}`;
      $('.mash-start').textContent = mash.beatStartBar ? `Beat starts at its bar ${mash.beatStartBar + 1}` : 'Beat starts at its top';
      $$('[data-mash-master]').forEach((b) => pressed(b, b.dataset.mashMaster === mash.master));
      $$('[data-mash-loop]').forEach((b) => pressed(b, +b.dataset.mashLoop === mash.loopBeat));
      const pl = mash.beat.playing() || mash.vocals.playing();
      $('[data-mash-act="play"]').innerHTML = `${pl ? ICON.pause : ICON.play}<span>${pl ? 'Pause' : 'Play from the top'}</span>`;
    }
  }

  // Mashup bar clicks.
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mash-act], [data-mash-master], [data-mash-loop]');
    if (!b) return;
    if (b.dataset.mashMaster) mashAct('master', b.dataset.mashMaster);
    else if (b.dataset.mashLoop != null) mashAct('loop', b.dataset.mashLoop);
    else mashAct(b.dataset.mashAct, b.dataset.v);
  });

  const beatLabel = (b) => (b >= 1 ? String(b) : b === 0.75 ? '3/4' : `1/${Math.round(1 / b)}`);
  function pressed(el, on) { if (el) { el.setAttribute('aria-pressed', on ? 'true' : 'false'); el.classList.toggle('is-on', Boolean(on)); } }

  /* ---------------- frame loop ---------------- */

  let raf = 0, lastPlayState = '', lastPending = false;
  const plannedBeats = new Map();
  function beatsUntil(tr) {
    const n = Math.max(1, Math.ceil((tr.at - ctx.currentTime) / Math.max(0.05, tr.per) - 0.05));
    return n > 8 ? `${Math.ceil(n / 4)} bars` : `${n} beat${n === 1 ? '' : 's'}`;
  }
  function draw() {
    raf = 0;
    if (!open) return;
    const t = engine.audibleTime();
    const cv = $('.dj-wave');
    const g = cv.getContext('2d');
    const { w, h, dpr } = sizeCanvas(cv);
    g.clearRect(0, 0, w, h);
    const playX = Math.round(w * (PHONE.matches ? 0.5 : 0.4));
    const ppb = prefs.zoom * dpr;
    const lane = (h - 2 * dpr) / 2;
    const tr = engine.transition;
    engine.decks.forEach((d, i) => {
      if (!d.track) return;
      const o = engine.other(d);
      let region = null, markIn = false;
      if (tr && tr.out === d) region = [d.posAt(tr.at), d.posAt(tr.at) + tr.beats * d.period()];
      else if (!tr && o.track && !auto?.running) {
        // Which way the next transition goes: from the playing deck into the other.
        const goingOut = d.playing() || (!o.playing() && i === 0);
        if (goingOut) { const mo = d.mixOutPos(); region = [mo, mo + (plannedBeats.get(d) || 16) * d.period()]; }
        else markIn = true;
      } else if (auto?.running && auto.deck === d && o.track) { const mo = auto.outAt(); region = [mo, mo + 16 * d.period()]; }
      else if (auto?.running && auto.deck !== d) markIn = true;
      drawLane(g, d, d.posAt(t), { x: 0, y: i ? lane + 2 * dpr : 0, w, h: lane }, ppb, playX, { flip: i === 1, region, markIn });
    });
    g.fillStyle = 'rgba(255,249,238,0.06)';
    g.fillRect(0, lane, w, 2 * dpr);
    const empty = engine.decks.every((d) => !d.track) ? 'Choose a song for each deck to see them lined up here' : '';
    if (cv.parentElement.dataset.empty !== empty) cv.parentElement.dataset.empty = empty;
    drawPlayhead(g, playX, 0, h, dpr);
    // Play state flips at a scheduled time, not on an event: repaint when it does.
    const ps = engine.decks.map((d) => d.playing()).join();
    if (ps !== lastPlayState) { lastPlayState = ps; paint(); }
    for (const d of engine.decks) {
      const el = deckEl(d);
      const pos = d.posAt(t);
      if (d.track) {
        drawOverview($('.dk-over', el), d, pos);
        $('.dk-time', el).textContent = `${fmtTime(pos)} · ${fmtTime(-(d.duration() - pos) / Math.max(0.01, d.rate()))}`;
        // Beat counter in the bar (1-4), and bars left to the next phrase.
        const bb = d.barBeat(pos);
        const beat = ((Math.floor(bb) % 4) + 4) % 4;
        $$('.dk-beat i', el).forEach((n, k) => n.classList.toggle('is-on', k === beat && d.playing()));
        const toPhrase = 32 - (((Math.floor(bb) % 32) + 32) % 32);
        $('.dk-phrase', el).textContent = `${Math.ceil(toPhrase / 4)} bar${Math.ceil(toPhrase / 4) === 1 ? '' : 's'} to phrase`;
        // Automation moves the knobs.
        if (Object.keys(d.lanes).length) for (const c of ['low', 'mid', 'high', 'filter', 'trim']) knobs.get(`${d.id}.${c}`)?.set(d.get(c));
      }
    }
    if (engine.xLane) { knobs.get('x')?.set(engine.xfadeNow()); knobs.get('x2')?.set(engine.xfadeNow()); }
    for (const d of engine.decks) if (d.lanes.fader) knobs.get(`${d.id}.fader`)?.set(d.get('fader'));
    // Countdown before a transition starts (the bar empties), then its progress (the bar fills).
    const fill = tr ? (tr.pending() ? Math.max(0, (tr.at - ctx.currentTime) / Math.max(0.01, tr.at - tr.created)) : tr.progress()) : 0;
    $('.tx-progress i').style.transform = `scaleX(${fill})`;
    const pend = Boolean(tr?.pending());
    if (pend) { const sp = $('[data-tx="mix"] span'); const txt = `${tr.label} starts in ${beatsUntil(tr)} · tap to cancel`; if (sp.textContent !== txt) sp.textContent = txt; }
    if (pend !== lastPending) { lastPending = pend; paint(); }
    // Level meter
    const meter = $('.mx-meter i');
    const buf = new Float32Array(engine.analyser.fftSize);
    engine.analyser.getFloatTimeDomainData(buf);
    let peak = 0;
    for (let i = 0; i < buf.length; i += 2) peak = Math.max(peak, Math.abs(buf[i]));
    const db = 20 * Math.log10(peak + 1e-6);
    meter.style.transform = `scaleY(${Math.max(0, Math.min(1, (db + 48) / 48))})`;
    meter.parentElement.classList.toggle('is-hot', db > -1);
    raf = requestAnimationFrame(draw);
  }

  // Wheel on the waveforms zooms; drag on them while stopped scrubs.
  const wave = $('.dj-wave');
  wave.addEventListener('wheel', (e) => { e.preventDefault(); prefs.zoom = Math.max(6, Math.min(90, prefs.zoom * (e.deltaY > 0 ? 0.9 : 1.1))); savePrefs(); }, { passive: false });
  let wscrub = null;
  wave.addEventListener('pointerdown', (e) => {
    const r = wave.getBoundingClientRect();
    const d = engine.decks[e.clientY - r.top < r.height / 2 ? 0 : 1];
    if (!d.track || d.playing()) return;
    wscrub = { d, x: e.clientX, pos: d.pos(), id: e.pointerId };
    wave.setPointerCapture(e.pointerId);
  });
  wave.addEventListener('pointermove', (e) => {
    if (!wscrub || e.pointerId !== wscrub.id) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const secPerPx = wscrub.d.period() / prefs.zoom;
    wscrub.d.seek(wscrub.pos - (e.clientX - wscrub.x) * secPerPx * (dpr / dpr));
  });
  wave.addEventListener('pointerup', () => { if (wscrub) { const d = wscrub.d; wscrub = null; if (d.quantize) d.seek(d.snap(d.pos())); } });

  /* ---------------- open / close ---------------- */

  async function show(opts = {}) {
    if (!open) {
      open = true;
      host.player.pause?.();
      ctx.resume?.();
      root.hidden = false;
      host.onOpenChange?.(true);
      const s = spring('page');
      animate(root, [{ opacity: 0, transform: 'translate3d(0, 18px, 0) scale(0.985)' }, { opacity: 1, transform: 'none' }], s);
      paint();
      if (!raf) raf = requestAnimationFrame(draw);
      if (!localStorage.getItem('encore_dj_seen')) { localStorage.setItem('encore_dj_seen', '1'); say(prefs.mode === 'simple' ? 'Pick a song for each deck, press play on one, then Mix.' : 'Press ? for keyboard shortcuts.'); }
    }
    if (opts.load) {
      const d = engine.decks.find((x) => !x.track) || engine.decks.find((x) => !x.playing()) || engine.decks[1];
      loadInto(d, opts.load).catch(() => {});
    }
    if (opts.autoPlaylist) openAuto(opts.autoPlaylist);
    if (opts.recipe) {
      const lib = host.getLibrary();
      const b = lib.find((e) => e.id === opts.recipe.beat.entryId), v = lib.find((e) => e.id === opts.recipe.vocals.entryId);
      if (b && v) buildMashup(b, v, opts.recipe); else say('One of the songs in this mashup isn’t in your library any more.');
    }
  }

  function close() {
    if (!open) return;
    open = false;
    closeSheet();
    if (learn) toggleLearn();
    auto?.stop();
    engine.transition?.cancel();
    // Fade the DJ out rather than cutting it.
    const now = ctx.currentTime;
    engine.masterG.gain.setTargetAtTime(0, now, 0.08);
    setTimeout(() => { for (const d of engine.decks) d.stop(); engine.masterG.gain.setTargetAtTime(engine.masterVol ?? 0.9, ctx.currentTime, 0.01); }, 400);
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    const hide = () => { if (!open) root.hidden = true; };
    animate(root, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translate3d(0, 12px, 0) scale(0.99)' }], { duration: 160, easing: 'cubic-bezier(0.4, 0, 1, 1)' })?.finished.then(hide, hide);
    setTimeout(hide, 260); // in case the animation never reports back (hidden tab, reduced effects)
    host.onOpenChange?.(false);
  }

  return {
    open: show,
    close,
    get isOpen() { return open; },
    engine,
    renderRecipe: (recipe, tracks, o) => Mash.render(recipe, tracks, o),
  };
}

/* 16-bit stereo WAV of the sum of some stereo buffers. */
function wavBlob(bufs) {
  const len = Math.max(...bufs.map((b) => b.length)), sr = bufs[0].sampleRate;
  const data = new DataView(new ArrayBuffer(44 + len * 4));
  const str = (o, s) => { for (let i = 0; i < s.length; i++) data.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); data.setUint32(4, 36 + len * 4, true); str(8, 'WAVE'); str(12, 'fmt ');
  data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, 2, true); data.setUint32(24, sr, true);
  data.setUint32(28, sr * 4, true); data.setUint16(32, 4, true); data.setUint16(34, 16, true); str(36, 'data'); data.setUint32(40, len * 4, true);
  const chs = [0, 1].map((c) => bufs.map((b) => b.getChannelData(Math.min(c, b.numberOfChannels - 1))));
  let o = 44;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < 2; c++) {
      let s = 0;
      for (const d of chs[c]) s += d[i] || 0;
      s = Math.max(-1, Math.min(1, s));
      data.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  }
  return new Blob([data], { type: 'audio/wav' });
}

/* ---------------- markup ---------------- */

function deckMarkup(id) {
  const pads = [...Array(8)].map((_, i) => `<button type="button" class="dk-pad" data-act="hot" data-i="${i}" data-midi="${id}.hot.${i}">${i + 1}</button>`).join('');
  const loops = [0.5, 1, 2, 4, 8, 16].map((b) => `<button type="button" class="dj-chip" data-act="loop" data-beats="${b}" data-midi="${id}.loop.${b}">${b === 0.5 ? '½' : b}</button>`).join('');
  const fx = FX_TYPES.map((f) => `<button type="button" class="dj-chip" data-act="fx-type" data-fx="${f.id}">${f.label}</button>`).join('');
  return `
  <div class="dj-deck" data-deck="${id}">
    <div class="dk-head">
      <button type="button" class="dk-load" data-act="load" aria-label="Choose a song for deck ${id}">
        <span class="dk-art"><img alt="" hidden decoding="async"><b>${id}</b></span>
        <span class="dk-names"><span class="dk-title">Choose a song</span><span class="dk-artist">Deck ${id}</span></span>
      </button>
      <div class="dk-stats">
        <span class="dk-bpm e-num">–</span><span class="dk-bpm-own e-num pro"></span>
        <span class="dk-key"><b class="dk-cam">–</b><span class="dk-keyname"></span></span>
        <span class="dk-match" hidden></span>
      </div>
    </div>
    <div class="dk-overwrap"><canvas class="dk-over" aria-label="Song overview: tap to move through deck ${id}"></canvas><span class="dk-status" aria-live="polite"></span></div>
    <div class="dk-timeline"><span class="dk-time e-num">0:00</span><span class="dk-beat" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="dk-phrase pro"></span><button type="button" class="dj-chip dk-autoend" data-act="autoend" aria-pressed="false" title="Starts the transition into the other deck by itself at this song’s mix-out marker">Mix at the end</button></div>
    <div class="dk-transport">
      <button type="button" class="dk-btn dk-cue" data-act="cue" data-midi="${id}.cue">Cue</button>
      <button type="button" class="dk-btn dk-play" data-act="play" data-midi="${id}.play"></button>
      <button type="button" class="dk-btn" data-act="sync" aria-pressed="false" data-midi="${id}.sync">Sync</button>
      <button type="button" class="dk-btn pro" data-act="master" aria-pressed="false">Master</button>
      <button type="button" class="dk-btn pro" data-act="keylock" aria-pressed="true" title="Key lock: tempo changes don’t change the pitch">Key lock</button>
      <span class="dk-filter-simple simple-only" data-midi="${id}.filter2"></span>
    </div>
    <div class="dk-tempo pro">
      <input type="range" class="dk-tempo-fader" min="-1" max="1" step="0.0005" value="0" aria-label="Deck ${id} tempo" data-midi="${id}.tempo">
      <span class="dk-tempo-val e-num">0.00%</span>
      <select class="dk-range dj-in" aria-label="Tempo range"><option value="0.08">±8%</option><option value="0.16">±16%</option><option value="0.5">±50%</option></select>
      <button type="button" class="dk-sm" data-bend="-0.04" aria-label="Nudge slower">‹</button><button type="button" class="dk-sm" data-bend="0.04" aria-label="Nudge faster">›</button>
      <span class="dk-sep"></span>
      <button type="button" class="dk-sm" data-act="pitch" data-d="-1" aria-label="Key down a semitone">−</button><span class="dk-pitch e-num" title="Key shift you set (semitones)">0</span><button type="button" class="dk-sm" data-act="pitch" data-d="1" aria-label="Key up a semitone">+</button>
    </div>
    <div class="dk-pads pro">${pads}</div>
    <div class="dk-loops">
      <span class="dk-label">Loop</span>${loops}
      <span class="pro dk-loopio"><button type="button" class="dj-chip" data-act="loop-in">In</button><button type="button" class="dj-chip" data-act="loop-out">Out</button><button type="button" class="dj-chip" data-act="loop-half" aria-label="Half the loop">÷2</button><button type="button" class="dj-chip" data-act="loop-double" aria-label="Double the loop">×2</button></span>
      <button type="button" class="dj-chip" data-act="loop-exit" disabled>Exit</button>
      <span class="pro dk-jump"><button type="button" class="dk-sm" data-act="jump" data-beats="-1" aria-label="Jump back">‹</button><button type="button" class="dj-chip dk-jumpsize" data-act="jumpsize" title="Jump size in beats">4</button><button type="button" class="dk-sm" data-act="jump" data-beats="1" aria-label="Jump forward">›</button></span>
    </div>
    <div class="dk-stems"></div>
    <div class="dk-fx pro"><span class="dk-label">FX</span>${fx}<span class="dk-fx-beats"></span><span class="dk-fx-amount" data-midi="${id}.fxamt"></span><button type="button" class="dj-chip dk-fx-on" data-act="fx-on" disabled data-midi="${id}.fxon">On</button></div>
    <details class="dk-grid pro"><summary>Beat grid · <span class="dk-grid-bpm e-num"></span></summary>
      <div class="dk-gridrow">
        <button type="button" class="dj-chip" data-act="grid-left">‹ 10 ms</button><button type="button" class="dj-chip" data-act="grid-right">10 ms ›</button>
        <button type="button" class="dj-chip" data-act="grid-half">÷2</button><button type="button" class="dj-chip" data-act="grid-double">×2</button>
        <button type="button" class="dj-chip" data-act="tap">Tap</button><button type="button" class="dj-chip" data-act="grid-here">Beat 1 here</button>
        <button type="button" class="dj-chip is-quiet" data-act="grid-reset">Reset</button>
      </div>
    </details>
  </div>`;
}

function stripMarkup(id) {
  const knob = (cls, label, kill) => `<div class="mx-k"><span class="${cls}" data-midi="${id}.${cls.slice(4)}"></span>${kill ? `<button type="button" class="mx-kl" data-kill="${kill}" title="Tap to kill ${label.toLowerCase()}, again to bring it back">${label}</button>` : `<span class="mx-kl">${label}</span>`}</div>`;
  return `<div class="mx-strip" data-deck="${id}">
    <span class="mx-id">${id}</span>
    ${knob('mx-trim', 'Gain')}${knob('mx-high', 'High', 'high')}${knob('mx-mid', 'Mid', 'mid')}${knob('mx-low', 'Low', 'low')}${knob('mx-filter', 'Filter')}
    <button type="button" class="mx-cue" aria-label="Pre-listen deck ${id} in headphones" title="Headphones">${'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 15v-3a8 8 0 0 1 16 0v3M4 15h3v5H5a1 1 0 0 1-1-1zM20 15h-3v5h2a1 1 0 0 0 1-1z" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linejoin="round"/></svg>'}</button>
    <span class="mx-fader" data-midi="${id}.fader"></span>
  </div>`;
}

function template() {
  return `
  <header class="dj-top">
    <button type="button" class="icon-btn" data-top="close" aria-label="Close DJ" title="Back to Encore">${ICON.close}</button>
    <h2 class="dj-title e-display">DJ</h2>
    <div class="dj-seg dj-modes" role="group" aria-label="Controls"><button type="button" class="dj-chip" data-top="mode" data-v="simple">Simple</button><button type="button" class="dj-chip" data-top="mode" data-v="pro">Pro</button></div>
    <div class="dj-masterbox" role="group" aria-label="Tempo comes from">
      <span class="dj-masterlabel">Tempo</span>
      <button type="button" class="dj-chip pro" data-top="master" data-v="A">A</button><button type="button" class="dj-chip pro" data-top="master" data-v="auto">Auto</button><button type="button" class="dj-chip pro" data-top="master" data-v="B">B</button>
      <button type="button" class="dj-chip dj-master-bpm e-num" data-top="manual" title="Set the tempo and key yourself">120</button>
    </div>
    <span class="dj-auto-now" hidden></span>
    <span class="dj-spacer"></span>
    <button type="button" class="ghost-btn" data-top="mashup">Mashup</button>
    <button type="button" class="ghost-btn" data-top="auto">Auto DJ</button>
    <button type="button" class="ghost-btn pro" data-top="midi" hidden>MIDI</button>
    <button type="button" class="icon-btn" data-top="settings" aria-label="DJ settings" title="Settings"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="16" cy="7" r="2" stroke="currentColor" stroke-width="1.7" fill="none"/><circle cx="10" cy="17" r="2" stroke="currentColor" stroke-width="1.7" fill="none"/></svg></button>
    <button type="button" class="icon-btn pro" data-top="help" aria-label="Keyboard shortcuts" title="Keyboard (?)">?</button>
  </header>
  <div class="dj-tabs" role="group" aria-label="Deck"><button type="button" class="dj-chip" data-top="tab" data-v="A">Deck A</button><button type="button" class="dj-chip" data-top="tab" data-v="B">Deck B</button></div>
  <div class="dj-waves"><canvas class="dj-wave" aria-label="Both decks’ waveforms, lined up by beat"></canvas></div>
  <div class="dj-body">
    ${deckMarkup('A')}
    <div class="dj-mixer">
      <div class="mx-strips pro">${stripMarkup('A')}<div class="mx-meter" aria-hidden="true"><i></i></div>${stripMarkup('B')}</div>
      <div class="mx-x">
        <span class="mx-xl">A</span>
        <span class="mx-xfader pro" data-midi="xfader"></span>
        <span class="dj-xfader-big simple-only"></span>
        <span class="mx-xl">B</span>
      </div>
      <div class="mx-trans">
        <div class="tx-presets" role="group" aria-label="Transition"></div>
        <div class="tx-row">
          <div class="dj-seg" role="group" aria-label="Length">${LENGTHS.map((b) => `<button type="button" class="dj-chip e-num" data-tx="beats" data-v="${b}">${b}</button>`).join('')}<span class="tx-unit">beats</span></div>
          <div class="dj-seg pro" role="group" aria-label="Starts"><button type="button" class="dj-chip" data-tx="when" data-v="smart" title="The next phrase when it’s close, else the next 4 bars">Smart</button><button type="button" class="dj-chip" data-tx="when" data-v="bar" title="Shift-click or Shift-Enter does this once">Next bar</button><button type="button" class="dj-chip" data-tx="when" data-v="phrase">Next phrase</button></div>
        </div>
        <button type="button" class="dj-mix" data-tx="mix" data-midi="mix"><span>Transition now</span><span class="tx-progress" aria-hidden="true"><i></i></span></button>
        <div class="tx-row"><span class="tx-why"></span><button type="button" class="dj-chip is-quiet" data-tx="cancel" hidden>Stop transition</button><button type="button" class="dj-chip pro tx-rec" data-tx="record">${'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5" fill="currentColor"/></svg>'}<span>Record a transition</span></button></div>
      </div>
      <div class="mx-mash" hidden>
        <div class="mash-row"><span class="mash-tempo e-num"></span><span class="mash-key"></span></div>
        <div class="mash-row"><span class="dk-label">Keep untouched</span><div class="dj-seg"><button type="button" class="dj-chip" data-mash-master="beat">The beat</button><button type="button" class="dj-chip" data-mash-master="vocals">The vocals</button></div></div>
        <div class="mash-row"><span class="mash-entry"></span><span><button type="button" class="dk-sm" data-mash-act="entry" data-v="-8" aria-label="Vocals 8 bars earlier">«</button><button type="button" class="dk-sm" data-mash-act="entry" data-v="-1" aria-label="Vocals a bar earlier">‹</button><button type="button" class="dk-sm" data-mash-act="entry" data-v="1" aria-label="Vocals a bar later">›</button><button type="button" class="dk-sm" data-mash-act="entry" data-v="8" aria-label="Vocals 8 bars later">»</button></span></div>
        <div class="mash-row"><span class="mash-start"></span><span><button type="button" class="dk-sm" data-mash-act="start" data-v="-4" aria-label="Beat from 4 bars earlier">‹</button><button type="button" class="dk-sm" data-mash-act="start" data-v="4" aria-label="Beat from 4 bars later">›</button></span></div>
        <div class="mash-row"><span class="dk-label">Loop the beat</span><div class="dj-seg"><button type="button" class="dj-chip" data-mash-loop="0">Off</button><button type="button" class="dj-chip" data-mash-loop="4">4 bars</button><button type="button" class="dj-chip" data-mash-loop="8">8 bars</button><button type="button" class="dj-chip" data-mash-loop="16">16 bars</button></div></div>
        <button type="button" class="dj-mix" data-mash-act="play"></button>
        <div class="mash-row"><button type="button" class="ghost-btn is-primary" data-mash-act="save">Save to library</button><button type="button" class="ghost-btn" data-mash-act="export">Download audio</button><button type="button" class="ghost-btn is-quiet" data-mash-act="exit">Done</button></div>
      </div>
    </div>
    ${deckMarkup('B')}
  </div>
  <p class="dj-say" role="status" aria-live="polite" hidden></p>
  <div class="dj-scrim" hidden></div>
  <div class="dj-sheet" role="dialog" aria-modal="true" hidden><div class="dj-sheet-body"></div></div>`;
}

void STEM_ROLES; void songKey;
