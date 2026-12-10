/* Encore Web Audio SoundFont + MIDI playback engine.
   Chromebook-safe: lookahead scheduler (110ms window / 25ms tick), 48-voice polyphony cap,
   lazy per-note AudioBuffer decoding with 1.5s pre-decode horizon, smooth setTargetAtTime gain ramps,
   CC7/CC10/CC11/CC64/pitch-bend support, and Cache Storage backing. */

import { parseMidi } from './midi.js';
import { fetchCached } from './api.js';

const LOOKAHEAD_SEC = 0.11;
const PREDECODE_AHEAD_SEC = 1.6;
const TICK_MS = 25;
const MAX_VOICES = 48;

const NOTE_OFFSETS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function noteNameToMidi(name) {
  const m = /^([A-G])(b?)(-?\d)$/.exec(name);
  if (!m) return -1;
  return NOTE_OFFSETS[m[1]] - (m[2] ? 1 : 0) + (Number(m[3]) + 1) * 12;
}

function base64ToArrayBuffer(b64) {
  const bin = atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

function lowerBound(arr, target, getter) {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (getter(arr[mid]) < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export class EncorePlayer {
  constructor(callbacks = {}) {
    this.cb = callbacks;
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;

    this.song = null;       // Active version result object from /api/encore
    this.midi = null;       // Parsed MIDI structure
    this.stems = new Map(); // channel -> stem runtime state
    this.sfJsonCache = new Map(); // url -> { notesByMidi: Map<number, string>, available: number[] }
    this.sfInFlight = new Map();

    this.playing = false;
    this.loop = false;
    this.rate = 1.0;
    this.masterVolume = 0.88;

    this.songTime = 0;       // Current position in seconds when paused
    this.startCtxTime = 0;   // ctx.currentTime corresponding to songTime = 0 (adjusted for rate)
    this.noteCursor = 0;
    this.ccCursor = 0;
    this.predecodeCursor = 0;

    this.voices = [];
    this.timer = null;
    this.loadSeq = 0;
    this.stemActivity = new Map(); // channel -> { peak, at }
  }

  _ensureContext() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVolume;

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -12;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 6;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.16;

      this.masterGain.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _ensureStemNodes(st) {
    if (!this.ctx || st.stemGain) return;
    st.channelGain = this.ctx.createGain();
    st.channelGain.gain.value = (st.cc7 / 127) * (st.cc11 / 127);

    st.stemGain = this.ctx.createGain();
    st.stemGain.gain.value = this._computeStemGain(st);

    if (typeof this.ctx.createStereoPanner === 'function') {
      st.channelPan = this.ctx.createStereoPanner();
      st.channelPan.pan.value = (st.cc10 - 64) / 64;
      st.channelGain.connect(st.channelPan);
      st.channelPan.connect(st.stemGain);
    } else {
      st.channelPan = null;
      st.channelGain.connect(st.stemGain);
    }
    st.stemGain.connect(this.masterGain);
  }

  _hasAnySolo() {
    for (const st of this.stems.values()) if (st.solo) return true;
    return false;
  }

  isStemAudible(channel) {
    const st = this.stems.get(channel);
    if (!st) return false;
    const anySolo = this._hasAnySolo();
    if (anySolo) return st.solo && !st.muted;
    return !st.muted;
  }

  _computeStemGain(st) {
    return this.isStemAudible(st.channel) ? st.volume : 0;
  }

  _refreshAllStemGains() {
    const now = this.ctx ? this.ctx.currentTime : 0;
    for (const st of this.stems.values()) {
      const target = this._computeStemGain(st);
      if (st.stemGain && this.ctx) {
        st.stemGain.gain.setTargetAtTime(target, now, 0.015);
      }
      if (this.isStemAudible(st.channel) && st.sfStatus === 'idle' && this.ctx) {
        this._loadSoundFont(st);
      }
    }
    this.cb.onMixChange?.();
  }

  async load(songResult) {
    const seq = ++this.loadSeq;
    this.stop(true);
    this._teardownStemNodes();

    this.song = songResult;
    this.midi = null;
    this.stems.clear();
    this.stemActivity.clear();
    this.songTime = 0;
    this.noteCursor = 0;
    this.ccCursor = 0;
    this.predecodeCursor = 0;

    for (const s of (songResult.stems || [])) {
      this.stems.set(s.channel, {
        meta: s,
        channel: s.channel,
        drums: !!s.drums || s.channel === 9,
        volume: 1.0,
        muted: false,
        solo: false,
        cc7: 100,
        cc11: 127,
        cc10: 64,
        sustain: false,
        bend: 0,
        sfUrl: s.soundfont?.url || null,
        sfStatus: 'idle', // idle | loading | ready | fallback
        sfEntry: null,
        buffers: new Map(),
        pendingDecodes: new Map(),
        channelGain: null,
        channelPan: null,
        stemGain: null,
      });
    }

    this.cb.onStateChange?.({ loadingMidi: true, playing: false });

    const buf = await fetchCached(songResult.midi.url, 'arrayBuffer');
    if (seq !== this.loadSeq) return null;

    const parsed = parseMidi(buf);
    if (seq !== this.loadSeq) return null;

    this.midi = parsed;

    // Ensure every channel present in the MIDI exists in stems (defensive)
    for (const ch of parsed.byChannel.keys()) {
      if (!this.stems.has(ch)) {
        this.stems.set(ch, {
          meta: { id: `ch${ch}`, channel: ch, label: ch === 9 ? 'Drums' : `Channel ${ch + 1}`, instrument: 'Piano', family: ch === 9 ? 'percussive' : 'piano', drums: ch === 9 },
          channel: ch,
          drums: ch === 9,
          volume: 1.0,
          muted: false,
          solo: false,
          cc7: 100,
          cc11: 127,
          cc10: 64,
          sustain: false,
          bend: 0,
          sfUrl: null,
          sfStatus: 'fallback',
          sfEntry: null,
          buffers: new Map(),
          pendingDecodes: new Map(),
          channelGain: null,
          channelPan: null,
          stemGain: null,
        });
      }
    }

    this.cb.onMidiLoaded?.(parsed);
    this.cb.onStateChange?.({ loadingMidi: false, playing: false });

    // Quietly fetch SoundFont JSON for audible stems in background (no AudioContext needed yet)
    this._warmAudibleSoundFonts(seq);
    return parsed;
  }

  _teardownStemNodes() {
    for (const st of this.stems.values()) {
      try { st.channelGain?.disconnect(); } catch {}
      try { st.channelPan?.disconnect(); } catch {}
      try { st.stemGain?.disconnect(); } catch {}
      st.channelGain = null;
      st.channelPan = null;
      st.stemGain = null;
    }
  }

  async _warmAudibleSoundFonts(seq) {
    const tasks = [];
    for (const st of this.stems.values()) {
      if (this.isStemAudible(st.channel) && st.sfUrl) {
        tasks.push(this._loadSoundFont(st, seq));
      }
    }
    await Promise.allSettled(tasks);
  }

  async _loadSoundFont(st, seq = this.loadSeq) {
    if (!st.sfUrl) {
      st.sfStatus = 'fallback';
      this.cb.onStemStatus?.(st.channel, 'fallback');
      return;
    }
    if (st.sfStatus === 'ready' || st.sfStatus === 'loading') return;

    const cached = this.sfJsonCache.get(st.sfUrl);
    if (cached) {
      st.sfEntry = cached;
      st.sfStatus = 'ready';
      this.cb.onStemStatus?.(st.channel, 'ready');
      return;
    }

    st.sfStatus = 'loading';
    this.cb.onStemStatus?.(st.channel, 'loading');

    try {
      let p = this.sfInFlight.get(st.sfUrl);
      if (!p) {
        p = fetchCached(st.sfUrl, 'json').then((json) => {
          const notesByMidi = new Map();
          const available = [];
          if (json && json.notes) {
            for (const [name, b64] of Object.entries(json.notes)) {
              const num = noteNameToMidi(name);
              if (num >= 0 && typeof b64 === 'string' && b64.length > 0) {
                notesByMidi.set(num, b64);
                available.push(num);
              }
            }
          }
          available.sort((a, b) => a - b);
          if (!available.length) throw new Error('Empty soundfont');
          const entry = { notesByMidi, available, mime: json.mime || 'audio/mpeg' };
          this.sfJsonCache.set(st.sfUrl, entry);
          return entry;
        }).finally(() => {
          this.sfInFlight.delete(st.sfUrl);
        });
        this.sfInFlight.set(st.sfUrl, p);
      }

      const entry = await p;
      if (seq !== this.loadSeq) return;
      st.sfEntry = entry;
      st.sfStatus = 'ready';
      this.cb.onStemStatus?.(st.channel, 'ready');
    } catch {
      if (seq !== this.loadSeq) return;
      st.sfStatus = 'fallback';
      this.cb.onStemStatus?.(st.channel, 'fallback');
    }
  }

  _findNearestNote(st, midiNote) {
    const avail = st.sfEntry?.available;
    if (!avail || !avail.length) return -1;
    if (st.sfEntry.notesByMidi.has(midiNote)) return midiNote;
    let lo = 0;
    let hi = avail.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (avail[mid] < midiNote) lo = mid + 1;
      else hi = mid;
    }
    if (lo === 0) return avail[0];
    const a = avail[lo - 1];
    const b = avail[lo];
    return Math.abs(midiNote - a) <= Math.abs(b - midiNote) ? a : b;
  }

  _decodeNote(st, sampleMidi) {
    if (!this.ctx || !st.sfEntry || sampleMidi < 0) return Promise.resolve(null);
    const existing = st.buffers.get(sampleMidi);
    if (existing) return Promise.resolve(existing);
    const pending = st.pendingDecodes.get(sampleMidi);
    if (pending) return pending;

    const b64 = st.sfEntry.notesByMidi.get(sampleMidi);
    if (!b64) return Promise.resolve(null);

    const p = (async () => {
      try {
        const ab = base64ToArrayBuffer(b64);
        const decoded = await this.ctx.decodeAudioData(ab);
        st.buffers.set(sampleMidi, decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        st.pendingDecodes.delete(sampleMidi);
      }
    })();

    st.pendingDecodes.set(sampleMidi, p);
    return p;
  }

  async play() {
    if (!this.midi || this.playing) return;
    const seq = this.loadSeq;
    this._ensureContext();
    for (const st of this.stems.values()) this._ensureStemNodes(st);

    // If at end, restart cleanly
    if (this.songTime >= this.midi.duration - 0.05) {
      this.songTime = 0;
    }

    // Ensure audible stems have started loading and pre-decode upcoming notes right at the playhead
    const loadingPromises = [];
    for (const st of this.stems.values()) {
      if (this.isStemAudible(st.channel) && st.sfStatus !== 'ready' && st.sfStatus !== 'fallback') {
        loadingPromises.push(this._loadSoundFont(st, seq));
      }
    }
    if (loadingPromises.length) {
      this.cb.onStateChange?.({ buffering: true, playing: false });
      await Promise.race([
        Promise.allSettled(loadingPromises),
        new Promise((r) => setTimeout(r, 2400)),
      ]);
      if (seq !== this.loadSeq) return;
    }

    // Pre-decode the first burst of notes right after songTime so bar 1 is crisp
    const startIdx = lowerBound(this.midi.notes, this.songTime, (n) => n.start);
    const warmupDecodes = [];
    const seen = new Set();
    for (let i = startIdx; i < this.midi.notes.length && warmupDecodes.length < 18; i++) {
      const n = this.midi.notes[i];
      if (n.start > this.songTime + 1.2) break;
      const st = this.stems.get(n.channel);
      if (!st || !this.isStemAudible(n.channel) || st.sfStatus !== 'ready') continue;
      const sampleMidi = this._findNearestNote(st, n.note);
      const key = `${st.channel}:${sampleMidi}`;
      if (sampleMidi >= 0 && !seen.has(key) && !st.buffers.has(sampleMidi)) {
        seen.add(key);
        warmupDecodes.push(this._decodeNote(st, sampleMidi));
      }
    }
    if (warmupDecodes.length) {
      await Promise.race([
        Promise.allSettled(warmupDecodes),
        new Promise((r) => setTimeout(r, 450)),
      ]);
      if (seq !== this.loadSeq) return;
    }

    this._applyControlsUpTo(this.songTime);
    this.noteCursor = lowerBound(this.midi.notes, this.songTime, (n) => n.start);
    this.predecodeCursor = this.noteCursor;
    this.ccCursor = lowerBound(this.midi.controls, this.songTime, (c) => c.time);

    this.playing = true;
    this.startCtxTime = this.ctx.currentTime - (this.songTime / this.rate);
    this.cb.onStateChange?.({ buffering: false, playing: true });
    this._scheduleLoop();
  }

  pause() {
    if (!this.playing) return;
    this.songTime = this.getCurrentTime();
    this.playing = false;
    clearTimeout(this.timer);
    this.timer = null;
    this._releaseAllVoices(0.03);
    this.cb.onStateChange?.({ buffering: false, playing: false });
  }

  stop(silent = false) {
    this.playing = false;
    clearTimeout(this.timer);
    this.timer = null;
    this.songTime = 0;
    this._releaseAllVoices(0.02);
    if (!silent) this.cb.onStateChange?.({ buffering: false, playing: false });
  }

  togglePlay() {
    if (this.playing) this.pause();
    else this.play();
  }

  getCurrentTime() {
    if (!this.midi) return 0;
    if (!this.playing || !this.ctx) return this.songTime;
    const t = (this.ctx.currentTime - this.startCtxTime) * this.rate;
    return Math.max(0, Math.min(this.midi.duration, t));
  }

  getDuration() {
    return this.midi?.duration || this.song?.midi?.durationSec || 0;
  }

  seek(sec) {
    if (!this.midi) return;
    const clamped = Math.max(0, Math.min(this.midi.duration, sec));
    this.songTime = clamped;
    this._releaseAllVoices(0.015);
    this._applyControlsUpTo(clamped);

    this.noteCursor = lowerBound(this.midi.notes, clamped, (n) => n.start);
    this.predecodeCursor = this.noteCursor;
    this.ccCursor = lowerBound(this.midi.controls, clamped, (c) => c.time);

    if (this.playing && this.ctx) {
      this.startCtxTime = this.ctx.currentTime - (clamped / this.rate);
      clearTimeout(this.timer);
      this._scheduleLoop();
    }
    this.cb.onSeek?.(clamped);
  }

  setRate(newRate) {
    const r = Math.max(0.5, Math.min(2.0, Number(newRate) || 1.0));
    if (this.playing && this.ctx) {
      const cur = this.getCurrentTime();
      this.rate = r;
      this.startCtxTime = this.ctx.currentTime - (cur / this.rate);
    } else {
      this.rate = r;
    }
  }

  setLoop(enabled) {
    this.loop = !!enabled;
  }

  setMasterVolume(vol) {
    this.masterVolume = Math.max(0, Math.min(1, Number(vol)));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.015);
    }
  }

  setStemVolume(channel, vol) {
    const st = this.stems.get(channel);
    if (!st) return;
    st.volume = Math.max(0, Math.min(1.25, Number(vol)));
    this._refreshAllStemGains();
  }

  toggleMute(channel) {
    const st = this.stems.get(channel);
    if (!st) return;
    st.muted = !st.muted;
    if (st.muted) st.solo = false;
    this._refreshAllStemGains();
  }

  toggleSolo(channel) {
    const st = this.stems.get(channel);
    if (!st) return;
    st.solo = !st.solo;
    if (st.solo) st.muted = false;
    this._refreshAllStemGains();
  }

  resetMix() {
    for (const st of this.stems.values()) {
      st.muted = false;
      st.solo = false;
      st.volume = 1.0;
    }
    this._refreshAllStemGains();
  }

  hasCustomMix() {
    for (const st of this.stems.values()) {
      if (st.muted || st.solo || Math.abs(st.volume - 1.0) > 0.005) return true;
    }
    return false;
  }

  getStemActivity(channel) {
    const a = this.stemActivity.get(channel);
    if (!a || !this.playing) return 0;
    const age = performance.now() - a.at;
    if (age > 420) return 0;
    return a.peak * Math.max(0, 1 - age / 420);
  }

  _applyControlsUpTo(sec) {
    for (const st of this.stems.values()) {
      st.cc7 = 100;
      st.cc11 = 127;
      st.cc10 = 64;
      st.sustain = false;
      st.bend = 0;
    }
    if (this.midi) {
      for (const c of this.midi.controls) {
        if (c.time > sec) break;
        const st = this.stems.get(c.channel);
        if (!st) continue;
        if (c.kind === 'cc') {
          if (c.cc === 7) st.cc7 = c.value;
          else if (c.cc === 11) st.cc11 = c.value;
          else if (c.cc === 10) st.cc10 = c.value;
          else if (c.cc === 64) st.sustain = c.value >= 64;
          else if (c.cc === 121) { st.cc7 = 100; st.cc11 = 127; st.cc10 = 64; st.sustain = false; st.bend = 0; }
        } else if (c.kind === 'bend') {
          st.bend = c.value;
        }
      }
    }
    if (this.ctx) {
      const now = this.ctx.currentTime;
      for (const st of this.stems.values()) {
        if (st.channelGain) st.channelGain.gain.setTargetAtTime((st.cc7 / 127) * (st.cc11 / 127), now, 0.01);
        if (st.channelPan) st.channelPan.pan.setTargetAtTime((st.cc10 - 64) / 64, now, 0.01);
      }
    }
  }

  _scheduleLoop() {
    if (!this.playing || !this.ctx || !this.midi) return;

    const now = this.ctx.currentTime;
    const curSongTime = (now - this.startCtxTime) * this.rate;
    const horizonSongTime = curSongTime + LOOKAHEAD_SEC * this.rate;

    // 1) Process CC / pitch bend automation in window
    const controls = this.midi.controls;
    while (this.ccCursor < controls.length && controls[this.ccCursor].time <= horizonSongTime) {
      const c = controls[this.ccCursor++];
      const when = Math.max(now, this.startCtxTime + c.time / this.rate);
      this._applyControlEvent(c, when);
    }

    // 2) Pre-decode notes approaching in the next ~1.6s
    const notes = this.midi.notes;
    const preHorizon = curSongTime + PREDECODE_AHEAD_SEC * this.rate;
    while (this.predecodeCursor < notes.length && notes[this.predecodeCursor].start <= preHorizon) {
      const n = notes[this.predecodeCursor++];
      const st = this.stems.get(n.channel);
      if (st && st.sfStatus === 'ready' && this.isStemAudible(n.channel)) {
        const nearest = this._findNearestNote(st, n.note);
        if (nearest >= 0 && !st.buffers.has(nearest) && !st.pendingDecodes.has(nearest)) {
          this._decodeNote(st, nearest);
        }
      }
    }

    // 3) Schedule notes inside lookahead window
    while (this.noteCursor < notes.length && notes[this.noteCursor].start <= horizonSongTime) {
      const n = notes[this.noteCursor++];
      const when = Math.max(now, this.startCtxTime + n.start / this.rate);
      const dur = Math.max(0.03, n.duration / this.rate);
      this._triggerNote(n, when, dur);
    }

    // 4) Check end of track
    if (curSongTime >= this.midi.duration + 0.15) {
      if (this.loop) {
        this.seek(0);
        return;
      } else {
        this.songTime = this.midi.duration;
        this.playing = false;
        this._releaseAllVoices(0.05);
        this.cb.onStateChange?.({ buffering: false, playing: false, ended: true });
        return;
      }
    }

    this.timer = setTimeout(() => this._scheduleLoop(), TICK_MS);
  }

  _applyControlEvent(c, when) {
    const st = this.stems.get(c.channel);
    if (!st) return;

    if (c.kind === 'cc') {
      if (c.cc === 7) {
        st.cc7 = c.value;
        st.channelGain?.gain.setTargetAtTime((st.cc7 / 127) * (st.cc11 / 127), when, 0.012);
      } else if (c.cc === 11) {
        st.cc11 = c.value;
        st.channelGain?.gain.setTargetAtTime((st.cc7 / 127) * (st.cc11 / 127), when, 0.012);
      } else if (c.cc === 10) {
        st.cc10 = c.value;
        st.channelPan?.pan.setTargetAtTime((st.cc10 - 64) / 64, when, 0.012);
      } else if (c.cc === 64) {
        const down = c.value >= 64;
        if (st.sustain && !down) {
          // Pedal lifted: release any sustained voices on this channel
          for (const v of this.voices) {
            if (v.channel === c.channel && v.sustained && !v.released) {
              this._stopVoiceAt(v, when, 0.09);
            }
          }
        }
        st.sustain = down;
      } else if (c.cc === 120 || c.cc === 123) {
        for (const v of this.voices) {
          if (v.channel === c.channel && !v.released) this._stopVoiceAt(v, when, 0.025);
        }
      }
    } else if (c.kind === 'bend' && !st.drums) {
      st.bend = c.value;
      const cents = st.bend * 200; // ±2 semitones standard GM bend
      for (const v of this.voices) {
        if (v.channel === c.channel && !v.released && v.detuneParam) {
          try { v.detuneParam.setValueAtTime(cents, when); } catch {}
        }
      }
    }
  }

  _pruneVoices(now) {
    if (!this.voices.length) return;
    this.voices = this.voices.filter((v) => !v.done && v.stopAt > now);
  }

  _enforcePolyphony(now) {
    this._pruneVoices(now);
    while (this.voices.length >= MAX_VOICES) {
      const oldest = this.voices.shift();
      if (oldest && !oldest.done) {
        this._stopVoiceAt(oldest, now, 0.016);
      }
    }
  }

  _stopVoiceAt(v, when, fadeSec = 0.04) {
    if (v.released || v.done) return;
    v.released = true;
    const end = when + fadeSec;
    try {
      v.gain.gain.cancelScheduledValues(when);
      v.gain.gain.setTargetAtTime(0.0001, when, fadeSec / 3.5);
      v.source.stop(end + 0.02);
    } catch {}
    v.stopAt = end + 0.02;
  }

  _releaseAllVoices(fadeSec = 0.02) {
    if (!this.ctx) {
      this.voices = [];
      return;
    }
    const now = this.ctx.currentTime;
    for (const v of this.voices) {
      this._stopVoiceAt(v, now, fadeSec);
    }
    this.voices = [];
  }

  _triggerNote(n, when, dur) {
    const st = this.stems.get(n.channel);
    if (!st) return;

    // Track visual activity even if muted? Only when audible so indicator reflects sound.
    if (this.isStemAudible(n.channel)) {
      const delayMs = Math.max(0, (when - this.ctx.currentTime) * 1000);
      if (delayMs < 15) {
        this.stemActivity.set(n.channel, { peak: Math.max(0.35, n.velocity), at: performance.now() });
      } else {
        setTimeout(() => {
          if (this.playing) this.stemActivity.set(n.channel, { peak: Math.max(0.35, n.velocity), at: performance.now() });
        }, delayMs);
      }
    } else {
      return;
    }

    this._ensureStemNodes(st);
    this._enforcePolyphony(this.ctx.currentTime);

    const velGain = Math.max(0.04, Math.pow(n.velocity, 1.35) * 0.62);

    if (st.sfStatus === 'ready' && st.sfEntry) {
      const nearest = this._findNearestNote(st, n.note);
      const buf = nearest >= 0 ? st.buffers.get(nearest) : null;
      if (buf) {
        this._playSampleVoice(st, buf, n.note, nearest, velGain, when, dur);
        return;
      }
      if (nearest >= 0) this._decodeNote(st, nearest);
    }

    // Graceful synth fallback if SoundFont failed or a single note isn't decoded yet
    this._playFallbackVoice(st, n.note, velGain * 0.55, when, dur);
  }

  _playSampleVoice(st, buffer, midiNote, sampleMidi, velGain, when, dur) {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    if (!st.drums && midiNote !== sampleMidi) {
      src.playbackRate.value = Math.pow(2, (midiNote - sampleMidi) / 12);
    }
    if (!st.drums && st.bend && src.detune) {
      src.detune.setValueAtTime(st.bend * 200, when);
    }

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(velGain, when);

    src.connect(gain);
    gain.connect(st.channelGain);

    const releaseSec = st.drums ? 0.14 : 0.12;
    const sustained = !st.drums && st.sustain;
    const holdDur = st.drums
      ? Math.min(buffer.duration, Math.max(dur, 0.35))
      : (sustained ? Math.min(buffer.duration, 5.5) : Math.min(buffer.duration, dur));

    const stopAt = when + holdDur + releaseSec;

    if (!st.drums && !sustained) {
      gain.gain.setValueAtTime(velGain, when + holdDur);
      gain.gain.exponentialRampToValueAtTime(0.0008, stopAt);
    } else if (sustained) {
      gain.gain.setValueAtTime(velGain, when + holdDur);
      gain.gain.exponentialRampToValueAtTime(0.0008, stopAt);
    }

    const voice = {
      channel: st.channel,
      note: midiNote,
      source: src,
      gain,
      detuneParam: !st.drums ? src.detune : null,
      sustained,
      released: false,
      done: false,
      stopAt,
    };

    src.onended = () => {
      voice.done = true;
      try { gain.disconnect(); } catch {}
    };

    try {
      src.start(when);
      src.stop(stopAt + 0.02);
      this.voices.push(voice);
    } catch {
      try { gain.disconnect(); } catch {}
    }
  }

  _playFallbackVoice(st, midiNote, velGain, when, dur) {
    const gain = this.ctx.createGain();
    gain.connect(st.channelGain);

    let src;
    if (st.drums) {
      // Short percussive impulse
      const len = Math.floor(this.ctx.sampleRate * 0.08);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      const isKick = midiNote <= 38;
      for (let i = 0; i < len; i++) {
        const env = Math.exp(-i / (len * (isKick ? 0.35 : 0.2)));
        data[i] = isKick
          ? Math.sin(2 * Math.PI * (120 * Math.exp(-i / (len * 0.25)) + 42) * (i / this.ctx.sampleRate)) * env
          : (Math.random() * 2 - 1) * env * 0.6;
      }
      src = this.ctx.createBufferSource();
      src.buffer = buf;
      gain.gain.setValueAtTime(velGain, when);
      src.connect(gain);
      const stopAt = when + 0.1;
      const voice = { channel: st.channel, note: midiNote, source: src, gain, detuneParam: null, sustained: false, released: false, done: false, stopAt };
      src.onended = () => { voice.done = true; try { gain.disconnect(); } catch {} };
      src.start(when);
      this.voices.push(voice);
      return;
    }

    const osc = this.ctx.createOscillator();
    osc.type = st.meta.family === 'bass' ? 'triangle' : 'sine';
    const freq = 440 * Math.pow(2, (midiNote - 69) / 12);
    osc.frequency.setValueAtTime(freq, when);
    if (st.bend) osc.detune.setValueAtTime(st.bend * 200, when);

    const hold = Math.min(dur, 2.5);
    const stopAt = when + hold + 0.1;
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(velGain, when + 0.01);
    gain.gain.setTargetAtTime(velGain * 0.45, when + 0.06, 0.22);
    gain.gain.setValueAtTime(Math.max(0.001, velGain * 0.4), when + hold);
    gain.gain.exponentialRampToValueAtTime(0.0006, stopAt);

    osc.connect(gain);
    const voice = { channel: st.channel, note: midiNote, source: osc, gain, detuneParam: osc.detune, sustained: false, released: false, done: false, stopAt };
    osc.onended = () => { voice.done = true; try { gain.disconnect(); } catch {} };
    osc.start(when);
    osc.stop(stopAt + 0.02);
    this.voices.push(voice);
  }
}
