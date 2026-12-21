/* Mashups: one song's beat (drums, bass and the rest) under another song's vocals. The master side keeps its own
   tempo and key; the other side is stretched and pitched to it and lined up so the vocal comes in on a downbeat.
   A mashup is saved as a recipe (which songs, which stems, offsets, tempo, key, mix and FX), never as audio, and
   rendered on this device when it's played from the library. */

import { DJEngine } from './engine.js';

export const RECIPE_VERSION = 1;

/* state: { beat: Deck, vocals: Deck, master: 'beat' | 'vocals', entryBar, beatStartBar, loopBeat: bars|0 } */
export function defaultState(engine, beat, vocals) {
  return { beat, vocals, master: 'beat', entryBar: 8, beatStartBar: 0, loopBeat: 0, engine };
}

// Stems: the beat side without its singer, the vocal side with nothing but.
export function applyStems(st) {
  for (const r of st.beat.stems()) st.beat.stemState[r] = { vol: 1, mute: r === 'vocals', solo: false };
  for (const r of st.vocals.stems()) st.vocals.stemState[r] = { vol: 1, mute: r !== 'vocals', solo: false };
  st.beat.applyStems(); st.vocals.applyStems();
}

/* Tempo and key: the master side plays at its own tempo and key, the other follows (tempo always, key when it
   fits inside the cap). */
export function applyMaster(st) {
  const eng = st.engine;
  const m = st.master === 'beat' ? st.beat : st.vocals, s = m === st.beat ? st.vocals : st.beat;
  eng.setMaster(m.id);
  m.tempo = 1; m.keyShift = 0; m.applyRate(); m.applySemis();
  s.sync = true;
  eng.matchKey(s, { atDownbeat: false });
  s.applyRate();
  return { master: m, follower: s };
}

/* Where each side starts so the vocal's first line lands on beat-bar `entryBar`. Returns, in master beats from the
   mashup's start, when each deck starts and from where. */
export function plan(st) {
  const { beat, vocals } = st;
  const beatStart = beat.downbeat() + st.beatStartBar * 4 * beat.period();
  const entryBeat = st.entryBar * 4;                          // in master beats after the start
  const vEntry = vocals.track.vocalStart ?? vocals.phraseAnchor();
  const vEntryBeat = Math.round(vocals.barBeat(vEntry) / 4) * 4;
  let vStartBeat = vEntryBeat - entryBeat;                     // vocal deck's beat (from its downbeat) at τ = 0
  let vDelay = 0;
  if (vStartBeat < 0) { vDelay = -vStartBeat; vStartBeat = 0; }
  return {
    beat: { input: beatStart, delayBeats: 0 },
    vocals: { input: vocals.downbeat() + vStartBeat * vocals.period(), delayBeats: vDelay },
  };
}

// Play the mashup from its start (both decks scheduled on the master's grid).
export function play(st, { at = null } = {}) {
  const eng = st.engine;
  const { master } = applyMaster(st);
  applyStems(st);
  for (const d of [st.beat, st.vocals]) { d.stop(); d.exitLoop(); d.set('fader', 1); }
  eng.setXfade(0.5);
  eng.xcurve = 'dip';
  eng.applyXfade();
  const p = plan(st);
  const t0 = at ?? eng.ctx.currentTime + eng.lead + 0.12;
  const beatSec = 60 / master.bpm();
  for (const [side, d] of [['beat', st.beat], ['vocals', st.vocals]]) {
    const q = p[side];
    d.play({ at: t0 + q.delayBeats * beatSec, input: q.input });
  }
  if (st.loopBeat) {
    const s = p.beat.input;
    setTimeout(() => st.beat.setLoop(s, s + st.loopBeat * 4 * st.beat.period()), Math.max(0, (t0 - eng.ctx.currentTime) * 1000 + 50));
  }
  return t0;
}

// How long the mashup runs: until the vocals finish (the beat loops or runs out first).
export function length(st) {
  const p = plan(st);
  const m = st.master === 'beat' ? st.beat : st.vocals;
  const per = 60 / m.bpm();
  const vocalsLeftBeats = (st.vocals.duration() - p.vocals.input) / st.vocals.period();
  const beatLeftBeats = st.loopBeat ? Infinity : (st.beat.duration() - p.beat.input) / st.beat.period();
  const beats = Math.min(p.vocals.delayBeats + vocalsLeftBeats, beatLeftBeats);
  return Math.min(600, beats * per);
}

export function toRecipe(st, { name } = {}) {
  const side = (d) => ({
    entryId: d.track.id, songKey: d.track.songKey, title: d.track.title, artist: d.track.artist, art: d.track.art,
    gridShift: d.gridShift, bpm: d.bpmOverride, ...d.snapshot(),
  });
  return {
    v: RECIPE_VERSION,
    name: name || `${st.vocals.track.title} × ${st.beat.track.title}`,
    master: st.master, entryBar: st.entryBar, beatStartBar: st.beatStartBar, loopBeat: st.loopBeat,
    beat: side(st.beat), vocals: side(st.vocals),
    created: Date.now(),
  };
}

// Put a recipe's settings back onto two loaded decks (beat on `beat`, vocals on `vocals`).
export function applyRecipe(engine, recipe, beat, vocals) {
  const st = { ...defaultState(engine, beat, vocals), master: recipe.master, entryBar: recipe.entryBar, beatStartBar: recipe.beatStartBar || 0, loopBeat: recipe.loopBeat || 0 };
  for (const [d, r] of [[beat, recipe.beat], [vocals, recipe.vocals]]) {
    d.gridShift = r.gridShift || 0;
    if (r.bpm) d.bpmOverride = r.bpm;
    d.pitch = r.pitch || 0;
    d.keylock = r.keylock !== false;
    // A render plays at the loudness match the mashup was made with (none for mashups saved before 0.8).
    if (engine.split) d.applyAutoGain(r.autoDb || 0);
    for (const [k, v] of Object.entries(r.ctl || {})) if (k !== 'fader') d.set(k, v);
    if (r.fx?.type) { d.fx.setType(r.fx.type); d.fx.setBeat(r.fx.beat); d.fx.setAmount(r.fx.amount); d.fx.setOn(r.fx.on); }
  }
  applyStems(st);
  // Saved stem levels on top of the defaults.
  for (const [d, r] of [[beat, recipe.beat], [vocals, recipe.vocals]]) {
    for (const [role, s] of Object.entries(r.stems || {})) if (d.stemState[role]) d.stemState[role] = { ...s };
    d.applyStems();
  }
  return st;
}

/* Render a recipe to audio on this device: two stereo lanes, the beat and the vocals, each after its own deck's
   EQ, filter and FX. tracks: { beat, vocals } as loader.js returns them. onProgress(0..1). */
export async function render(recipe, tracks, { onProgress = () => {} } = {}) {
  const sr = tracks.beat.stems[0].buffer.sampleRate;
  // Only the stems you can hear go through the stretcher: less work, same sound.
  const audible = (r, side) => {
    const s = recipe[side].stems?.[r];
    if (s) return !s.mute && s.vol > 0.001 && !(Object.values(recipe[side].stems).some((x) => x.solo) && !s.solo);
    return side === 'beat' ? r !== 'vocals' : r === 'vocals';
  };
  const slim = (t, side) => ({ ...t, stems: t.stems.filter((s) => audible(s.role, side)) });
  const probe = new OfflineAudioContext(1, 1, sr);
  const eng0 = new DJEngine(probe, { split: true });
  // Length needs a plan, which needs loaded decks; plan with the real tracks' data on throwaway decks.
  const [pb, pv] = eng0.decks;
  pb.track = tracks.beat; pv.track = tracks.vocals;
  const st0 = applyRecipeTiming(eng0, recipe, pb, pv);
  const dur = length(st0) + 2;
  const LEADIN = 0.3;
  const ctx = new OfflineAudioContext(4, Math.ceil((dur + LEADIN) * sr), sr);
  const eng = new DJEngine(ctx, { split: true });
  const [b, v] = eng.decks;
  await b.load(slim(tracks.beat, 'beat'));
  await v.load(slim(tracks.vocals, 'vocals'));
  const st = applyRecipe(eng, recipe, b, v);
  play(st, { at: LEADIN });
  // Progress: suspend every few seconds of audio to report.
  const step = 4;
  for (let t = step; t < dur + LEADIN; t += step) ctx.suspend(t).then(() => { onProgress(t / (dur + LEADIN)); ctx.resume(); });
  const out = await ctx.startRendering();
  onProgress(1);
  // Split the four channels into the two lanes and drop the lead-in.
  const off = Math.round(LEADIN * sr), len = out.length - off;
  const lane = (c0) => {
    const buf = new AudioBuffer({ numberOfChannels: 2, length: len, sampleRate: sr });
    buf.copyToChannel(out.getChannelData(c0).subarray(off), 0);
    buf.copyToChannel(out.getChannelData(c0 + 1).subarray(off), 1);
    return buf;
  };
  return { beat: lane(0), vocals: lane(2), duration: len / sr };
}

function applyRecipeTiming(engine, recipe, beat, vocals) {
  beat.gridShift = recipe.beat.gridShift || 0; vocals.gridShift = recipe.vocals.gridShift || 0;
  if (recipe.beat.bpm) beat.bpmOverride = recipe.beat.bpm;
  if (recipe.vocals.bpm) vocals.bpmOverride = recipe.vocals.bpm;
  return { ...defaultState(engine, beat, vocals), master: recipe.master, entryBar: recipe.entryBar, beatStartBar: recipe.beatStartBar || 0, loopBeat: recipe.loopBeat || 0 };
}
