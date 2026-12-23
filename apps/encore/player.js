/* Encore Web Audio Multi-Stem Player.
   Plays a song's full mix, its stems (Cloak Brain's, a studio pack's, a mashup's lanes), or an old saved MIDI song.
   A song with both starts on the full mix at once; its stems take over underneath, in time, when all are here.
   Per-stem GainNodes with smooth setTargetAtTime ramps for click-free Mute/Solo/Volume, synchronized scrubbing,
   Cache Storage backing, and Chromebook-friendly lightweight activity metering. */

import { parseMidi } from './midi.js';
import { fetchCached } from './api.js';
import { computePeaks } from './peaks.js';
import { delayOf } from './dj/separation.js';
import { stemKey } from './stem-store.js';

const LOOKAHEAD_SEC = 0.11;
const PREDECODE_AHEAD_SEC = 1.6;
const TICK_MS = 25;
const MAX_VOICES = 48;
const PEAK_BINS = 320;
const START_LEAD = 0.025;   // sources are scheduled this far ahead
const MIX_LANE = { id: 'mix', role: 'mix', label: 'Full song' };

// iPhone, iPad (iPadOS reports as a Mac with touch), iPod.
const IOS = typeof navigator !== 'undefined' &&
  (/iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
// Phones and tablets get small caches: iOS closes a tab that holds too many decoded songs.
const SMALL = IOS || (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches);

// Older Safari only has the callback form of decodeAudioData.
function decode(ctx, buf) {
  return new Promise((resolve, reject) => {
    const p = ctx.decodeAudioData(buf, resolve, reject);
    if (p && p.then) p.then(resolve, reject);
  });
}

// 0.25 s of silence as a WAV data URI (for the iOS silent-switch keep-alive).
let SILENT;
function silentWav() {
  if (SILENT) return SILENT;
  const rate = 8000, n = 2000, bytes = new Uint8Array(44 + n);
  const v = new DataView(bytes.buffer);
  const str = (o, t) => { for (let i = 0; i < t.length; i++) bytes[o + i] = t.charCodeAt(i); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
  str(36, 'data'); v.setUint32(40, n, true); bytes.fill(128, 44);
  let bin = ''; for (const b of bytes) bin += String.fromCharCode(b);
  return (SILENT = 'data:audio/wav;base64,' + btoa(bin));
}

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
    this.analyser = null;
    this._freqRaw = null;
    this._freqPrev = null;
    this._timeRaw = null;
    this._vizBins = new Float32Array(64);
    this._vizWave = new Float32Array(64);
    this._bandCeil = { sub: 0.35, bass: 0.38, lowMid: 0.32, vocals: 0.30, presence: 0.24, treble: 0.20 };
    this._vizOut = {
      subBass: 0,
      bass: 0,
      lowMid: 0,
      mid: 0,
      vocals: 0,
      presence: 0,
      treble: 0,
      drums: 0,
      energy: 0,
      kickFlux: 0,
      vocalFlux: 0,
      hihatFlux: 0,
      hasSeparatedStems: false,
      bins: this._vizBins,
      waveform: this._vizWave,
    };

    this.song = null;
    this.kind = 'audio'; // 'audio' | 'midi'
    this.midi = null;
    this.duration = 0;
    this.ready = false;

    this.stems = new Map(); // stemId -> stem state
    this.bed = null;        // { buffer, peaks, gain }: the full mix, playing while the stems load
    this.separated = false; // the lanes are stems (not the full song)
    this.fillSeq = 0;
    this.audioBufferCache = new Map(); // url -> AudioBuffer
    this.sfJsonCache = new Map();
    this.sfInFlight = new Map();

    this.playing = false;
    this.loop = false;
    this.rate = 1.0;
    this.masterVolume = 0.88;

    this.songTime = 0;
    this.startCtxTime = 0;

    // Audio mode active buffer sources
    this.activeSources = [];
    this.endTimer = null;

    // Legacy MIDI mode scheduler state
    this.noteCursor = 0;
    this.ccCursor = 0;
    this.predecodeCursor = 0;
    this.voices = [];
    this.timer = null;

    this.loadSeq = 0;
    this.stemActivity = new Map();
    this._bindUnlock();
  }

  // One AudioContext for decoding and playback. Made lazily (it can exist before a tap; it only
  // makes sound once a tap has resumed it).
  _makeContext() {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.masterVolume;

    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -10;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 4;
    this.compressor.attack.value = 0.003;
    this.compressor.release.value = 0.16;

    this.masterGain.connect(this.compressor);
    this.compressor.connect(this.ctx.destination);

    // Side-tap 2048-point FFT analyser for real spectrogram & multi-band musical reactions
    // (never sits inline with destination so audio output is completely unaffected).
    try {
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.66;
      this.analyser.minDecibels = -88;
      this.analyser.maxDecibels = -12;
      this._freqRaw = new Uint8Array(this.analyser.frequencyBinCount);
      this._freqPrev = new Uint8Array(this.analyser.frequencyBinCount);
      this._timeRaw = new Uint8Array(this.analyser.fftSize);
      this.compressor.connect(this.analyser);
    } catch {
      this.analyser = null;
    }
    return this.ctx;
  }

  _sampleStemRms(rolePredicate, curTime) {
    let sum = 0;
    let found = false;
    for (const [id, st] of this.stems) {
      if (!st.buffer || !rolePredicate(st.role, id)) continue;
      found = true;
      if (!this.isStemAudible(id)) continue;
      const buf = st.buffer;
      const idx = Math.floor(curTime * buf.sampleRate);
      if (idx < 0 || idx >= buf.length) continue;
      const ch = buf.getChannelData(0);
      const start = Math.max(0, idx - 128);
      const end = Math.min(buf.length, start + 256);
      let sq = 0;
      for (let i = start; i < end; i += 2) {
        const s = ch[i];
        sq += s * s;
      }
      const n = Math.max(1, (end - start) >> 1);
      const rms = Math.sqrt(sq / n) * st.volume;
      // Musical loudness curve (~0.25 RMS maps near 1.0)
      sum = Math.max(sum, Math.min(1, Math.pow(rms * 3.8, 0.78)));
    }
    return found ? sum : -1;
  }

  // live: something else is playing through the analyser (Smart Mix), so read it though this player is paused.
  getVisualizerData({ live = false } = {}) {
    const out = this._vizOut;
    if (!(this.playing || live) || !this.analyser || !this._freqRaw || !this.ctx) {
      out.subBass = 0; out.bass = 0; out.lowMid = 0; out.mid = 0;
      out.vocals = 0; out.presence = 0; out.treble = 0; out.drums = 0;
      out.energy = 0; out.kickFlux = 0; out.vocalFlux = 0; out.hihatFlux = 0;
      out.hasSeparatedStems = false;
      this._vizBins.fill(0);
      this._vizWave.fill(0);
      return out;
    }

    const raw = this._freqRaw;
    const prev = this._freqPrev;
    const len = raw.length; // 1024 bins
    prev.set(raw);
    this.analyser.getByteFrequencyData(raw);
    this.analyser.getByteTimeDomainData(this._timeRaw);

    const sr = this.ctx.sampleRate || 44100;
    const binHz = sr / this.analyser.fftSize; // ~21.5 Hz per bin
    const toBin = (hz) => Math.max(1, Math.min(len - 1, Math.round(hz / binHz)));

    // Compute normalized energy & positive spectral flux inside an exact Hz window
    const bandStats = (loHz, hiHz) => {
      const a = toBin(loHz);
      const b = Math.max(a + 1, toBin(hiHz));
      let eSum = 0;
      let peak = 0;
      let flux = 0;
      for (let i = a; i <= b; i++) {
        const v = raw[i] / 255;
        const p = prev[i] / 255;
        eSum += v * v;
        if (v > peak) peak = v;
        if (v > p) flux += (v - p);
      }
      const n = b - a + 1;
      const rms = Math.sqrt(eSum / n);
      // Blend RMS + peak so sustained notes and crisp harmonics both register cleanly
      return {
        level: rms * 0.72 + peak * 0.28,
        flux: Math.min(1, (flux / Math.sqrt(n)) * 3.4),
      };
    };

    const subS = bandStats(24, 85);
    const bassS = bandStats(60, 220);
    const lowMidS = bandStats(220, 520);
    // Vocal formant band: core intelligibility (700-2600 Hz) + chest/fundamental (320-700 Hz)
    const vocLow = bandStats(320, 720);
    const vocCore = bandStats(720, 2650);
    const vocLevel = vocCore.level * 0.68 + vocLow.level * 0.32;
    const vocFlux = Math.min(1, vocCore.flux * 0.75 + vocLow.flux * 0.25);
    const presS = bandStats(2650, 6200);
    const trebS = bandStats(6200, Math.min(16500, sr * 0.45));

    // Gentle adaptive per-band ceiling so both quiet ballads and loud pop tracks stay expressive
    const adapt = (key, val, floor) => {
      let c = this._bandCeil[key];
      if (val > c) c = c + (val - c) * 0.22;
      else c = Math.max(floor, c - 0.0008);
      this._bandCeil[key] = c;
      return Math.min(1, Math.pow(val / Math.max(floor, c), 1.12));
    };

    let subBass = adapt('sub', subS.level, 0.26);
    let bass = adapt('bass', bassS.level, 0.28);
    const lowMid = adapt('lowMid', lowMidS.level, 0.24);
    let vocals = adapt('vocals', vocLevel, 0.22);
    const presence = adapt('presence', presS.level, 0.18);
    const treble = adapt('treble', trebS.level, 0.14);

    const kickFlux = Math.min(1, (subS.flux * 0.65 + bassS.flux * 0.45) * 1.25);
    let drums = Math.min(1, kickFlux * 0.72 + presS.flux * 0.35 + subBass * 0.25);

    // Stem-aware upgrade: when separated stems or studio multitracks are active, fuse exact stem RMS!
    let hasSep = false;
    if (!live && this.kind === 'audio' && this.separated && this.stems.size > 1) {
      const cur = this.getCurrentTime();
      const vRms = this._sampleStemRms((r, id) => /vocal|vox|voice|lead|choir|sing/i.test(`${r} ${id}`), cur);
      const bRms = this._sampleStemRms((r, id) => /bass|sub/i.test(`${r} ${id}`), cur);
      const dRms = this._sampleStemRms((r, id) => /drum|perc|kick|snare|hat/i.test(`${r} ${id}`), cur);
      if (vRms >= 0) { hasSep = true; vocals = vRms * 0.82 + vocals * 0.18; }
      if (bRms >= 0) { hasSep = true; bass = bRms * 0.78 + bass * 0.22; subBass = Math.max(subBass * 0.5, bRms * 0.9); }
      if (dRms >= 0) { hasSep = true; drums = Math.min(1, dRms * 0.85 + kickFlux * 0.35); }
    }

    out.subBass = subBass;
    out.bass = bass;
    out.lowMid = lowMid;
    out.vocals = vocals;
    out.presence = presence;
    out.treble = treble;
    out.mid = vocals * 0.65 + lowMid * 0.35;
    out.drums = drums;
    out.kickFlux = kickFlux;
    out.vocalFlux = vocFlux;
    out.hihatFlux = Math.min(1, trebS.flux * 0.75 + presS.flux * 0.45);
    out.hasSeparatedStems = hasSep;
    out.energy = Math.min(1, bass * 0.34 + vocals * 0.32 + drums * 0.20 + treble * 0.14);

    // 64 log-spaced perceptual spectrogram bins (30 Hz -> 16 kHz) with pink-noise tilt compensation
    const n = this._vizBins.length;
    const minHz = 30;
    const maxHz = Math.min(16000, sr * 0.46);
    const ratio = maxHz / minHz;
    for (let i = 0; i < n; i++) {
      const f0 = minHz * Math.pow(ratio, i / n);
      const f1 = minHz * Math.pow(ratio, (i + 1) / n);
      const a = toBin(f0);
      const b = Math.max(a, toBin(f1));
      let peak = 0;
      let sum = 0;
      for (let k = a; k <= b; k++) {
        const v = raw[k];
        if (v > peak) peak = v;
        sum += v;
      }
      const avg = sum / (b - a + 1);
      // Natural music rolls off ~3 dB/octave; gently lift highs so vocal/air bins shine cleanly
      const tilt = 0.86 + (i / (n - 1)) * 0.46;
      const val = ((peak * 0.65 + avg * 0.35) / 255) * tilt;
      this._vizBins[i] = Math.min(1, Math.pow(val, 1.15));
    }

    // 64-point time-domain waveform slice (-1..+1)
    const wn = this._vizWave.length;
    const step = Math.floor(this._timeRaw.length / wn);
    for (let i = 0; i < wn; i++) {
      this._vizWave[i] = (this._timeRaw[i * step] - 128) / 128;
    }

    return out;
  }

  // iOS parks the context as 'suspended' before a tap and 'interrupted' after a call, Siri or a
  // trip to the home screen. Anything but 'running' gets a resume.
  _wake() {
    const ctx = this._makeContext();
    return ctx.state === 'running' ? Promise.resolve() : ctx.resume().catch(() => {});
  }

  _ensureContext() {
    this._wake();
    return this.ctx;
  }

  _ensureDecodeContext() {
    // decodeAudioData works while the context is still suspended (before any tap)
    return this._makeContext();
  }

  /* iPhone / iPad Safari. Three things keep Web Audio silent there:
     1. The context only starts inside a tap. unlock() runs on the first touch, click or key and
        plays one silent sample, which is what older iOS needs to really start the output.
     2. The ring/silent switch mutes Web Audio (but not media). iOS 17+: audioSession 'playback'.
        Older iOS: a silent looping <audio> started in the same tap puts the page in the media
        category, so the switch no longer mutes it.
     3. After a call or backgrounding the context is 'interrupted'; it resumes on the next tap
        or when the page comes back. */
  _bindUnlock() {
    if (this._unlockBound || typeof window === 'undefined') return;
    this._unlockBound = true;
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
    const tap = () => this.unlock();
    for (const ev of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(ev, tap, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.playing) this._wake();
    });
  }

  unlock() {
    const ctx = this._makeContext();
    this._blessKeep();
    if (ctx.state === 'running' && this._primed) return;
    this._wake();
    try {
      const b = ctx.createBuffer(1, 1, ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = b;
      src.connect(ctx.destination);
      src.start(0);
      this._primed = true;
    } catch {}
  }

  // Silent-switch workaround for iOS before 17 (no navigator.audioSession), and inside Ludo's frame. Only on iOS.
  _keepNeeded() { return IOS && !(navigator.audioSession && window.parent === window); }

  /* iOS only lets a media element start outside a tap once it has played inside one. In Ludo, songs often start
     with no tap in Encore (a search finishing, the quick menu closing, Ludo starting the app), so the first real
     tap blesses the keep-alive: play and pause it at once. Every later play() is allowed, tap or not. */
  _blessKeep() {
    if (this._blessed || !this._keepNeeded()) return;
    this._blessed = true;
    this._mediaKeepAlive(true);
    if (!this.playing) this._keep.pause();
  }

  _mediaKeepAlive(on) {
    // iOS 17+ has audioSession, but inside Ludo's frame the top page's session may win: keep the fallback there too.
    if (!this._keepNeeded()) return;
    if (!this._keep) {
      if (!on) return;
      const a = document.createElement('audio');
      a.setAttribute('playsinline', '');
      a.setAttribute('x-webkit-airplay', 'deny');
      a.loop = true;
      a.preload = 'auto';
      a.src = silentWav();
      this._keep = a;
    }
    if (on) this._keep.play().catch(() => {});
    else this._keep.pause();
  }

  _ensureStemNodes(st) {
    if (!this.ctx || st.stemGain) return;
    st.stemGain = this.ctx.createGain();
    st.stemGain.gain.value = this._computeStemGain(st);
    st.stemGain.connect(this.masterGain);

    if (this.kind === 'midi') {
      st.channelGain = this.ctx.createGain();
      st.channelGain.gain.value = (st.cc7 / 127) * (st.cc11 / 127);
      if (typeof this.ctx.createStereoPanner === 'function') {
        st.channelPan = this.ctx.createStereoPanner();
        st.channelPan.pan.value = (st.cc10 - 64) / 64;
        st.channelGain.connect(st.channelPan);
        st.channelPan.connect(st.stemGain);
      } else {
        st.channelPan = null;
        st.channelGain.connect(st.stemGain);
      }
    }
  }

  _hasAnySolo() {
    for (const st of this.stems.values()) if (st.solo) return true;
    return false;
  }

  isStemAudible(stemId) {
    const st = this.stems.get(stemId);
    if (!st) return false;
    if (this._hasAnySolo()) return st.solo && !st.muted;
    return !st.muted;
  }

  _computeStemGain(st) {
    if (!this.isStemAudible(st.id)) return 0;
    let audibleCount = 0;
    for (const s of this.stems.values()) if (this.isStemAudible(s.id)) audibleCount++;
    const headroom = audibleCount > 6 ? 1 / Math.sqrt(audibleCount / 4) : 1;
    return st.volume * headroom;
  }

  _refreshAllStemGains() {
    const now = this.ctx ? this.ctx.currentTime : 0;
    for (const st of this.stems.values()) {
      const target = this._computeStemGain(st);
      if (st.stemGain && this.ctx) {
        st.stemGain.gain.setTargetAtTime(target, now, 0.015);
      }
      if (this.bed?.gain) this.bed.gain.gain.setTargetAtTime(this._bedLevel(), now, 0.015);
      if (this.kind === 'midi' && this.isStemAudible(st.id) && st.sfStatus === 'idle' && this.ctx) {
        this._loadSoundFont(st);
      }
    }
    this.cb.onMixChange?.();
  }

  // The full mix can't be mixed by hand, but muting every lane still means silence.
  _bedLevel() { return [...this.stems.keys()].some((id) => this.isStemAudible(id)) ? 1 : 0; }

  _teardownStemNodes() {
    try { this.bed?.gain?.disconnect(); } catch {}
    this.bed = null;
    for (const st of this.stems.values()) {
      try { st.channelGain?.disconnect(); } catch {}
      try { st.channelPan?.disconnect(); } catch {}
      try { st.stemGain?.disconnect(); } catch {}
      st.channelGain = null;
      st.channelPan = null;
      st.stemGain = null;
    }
  }

  // Decoded audio is big (a 4-minute stereo song is ~85 MB). Keep the newest under a budget;
  // the playing song's stems stay alive through their own references either way.
  _trimAudioCache(keep) {
    const budget = (SMALL ? 160 : 640) * 1024 * 1024;
    const size = (b) => b.length * b.numberOfChannels * 4;
    let total = 0;
    for (const b of this.audioBufferCache.values()) total += size(b);
    for (const [k, b] of this.audioBufferCache) {
      if (total <= budget) break;
      if (k === keep) continue;
      this.audioBufferCache.delete(k);
      total -= size(b);
    }
  }

  async _decodeAudioUrl(url) {
    const cached = this.audioBufferCache.get(url);
    if (cached) return cached;
    const ctx = this._ensureDecodeContext();
    const raw = await fetchCached(url, 'arrayBuffer');
    // Slice before decode so cached ArrayBuffer isn't detached
    const decoded = await decode(ctx, raw.slice(0));
    this.audioBufferCache.set(url, decoded);
    this._trimAudioCache(url);
    return decoded;
  }

  // Let go of the song: silent, nothing to play until the next load.
  unload() {
    this.loadSeq++;
    this.fillSeq++;
    this.stop(true);
    this._teardownStemNodes();
    this.song = null;
    this.midi = null;
    this.ready = false;
    this.separated = false;
    this.stems.clear();
    this.stemActivity.clear();
    this.songTime = 0;
    this.duration = 0;
  }

  /* stems: the lanes to play, or null for the full song as one lane ('mix'). A song with a full mix is ready as soon
     as that is decoded; its stems fill in behind it. Songs that only exist as stems need all of theirs first. */
  async load(song, { stems = null } = {}) {
    const kept = this.hasCustomMix() && stemKey(song) === stemKey(this.song) ? this._handMix() : null;
    this.unload();
    const seq = this.loadSeq;
    this.song = song;
    this.duration = song.audio?.durationSec || song.midi?.durationSec || 0;

    const isLegacyMidi = !song.audio && Boolean(song.midi);
    this.kind = isLegacyMidi ? 'midi' : 'audio';
    if (isLegacyMidi) return this._loadLegacyMidi(song, seq);

    const mixUrl = song.audio?.url;
    this.separated = Boolean(stems?.length) || !mixUrl;
    this._setLanes(stems?.length ? stems : mixUrl ? [MIX_LANE] : song.stems || [], kept);
    this.cb.onStateChange?.({ loading: true, playing: false });
    this.cb.onMixChange?.();

    let full = null;
    if (mixUrl) {
      try { full = await this._decodeAudioUrl(mixUrl); } catch (e) { if (!this.separated && seq === this.loadSeq) throw e; }
      if (seq !== this.loadSeq) return null;
    }
    if (full && !this.separated) {
      const st = this.stems.get('mix');
      st.buffer = full;
      st.peaks = computePeaks(full, PEAK_BINS);
      st.status = 'ready';
    } else if (full) {
      this.bed = { buffer: full, peaks: computePeaks(full, PEAK_BINS), gain: null };
    } else {
      if (!(await this._fillStems())) return null;
      if (![...this.stems.values()].some((st) => st.buffer)) throw new Error('Could not decode any audio stems');
    }
    this.duration = full?.duration || Math.max(...[...this.stems.values()].map((st) => st.buffer?.duration || 0));
    this.ready = true;
    this.cb.onTrackLoaded?.({ kind: 'audio', duration: this.duration, binsCount: PEAK_BINS });
    this.cb.onStateChange?.({ loading: false, playing: false });
    if (this.bed) this._fillStems();
    return { duration: this.duration };
  }

  /* The song's stems arrived: their lanes replace the full song's, which keeps playing until they're all in.
     Also how a failed set is tried again. */
  showStems(stems) {
    const mix = this.stems.get('mix');
    if (this.kind !== 'audio' || !this.ready || !(mix?.buffer || this.bed)) return;
    if (mix) {
      this.bed = { buffer: mix.buffer, peaks: mix.peaks, gain: mix.stemGain };
    }
    this.separated = true;
    this._setLanes(stems, this._handMix());
    this.cb.onMixChange?.();
    this._fillStems();
  }

  // The stems couldn't be loaded: back to one lane, with the full song playing on as if nothing happened.
  showFull() {
    const { bed } = this;
    if (!bed) return;
    this.bed = null;
    this.separated = false;
    this._setLanes([MIX_LANE]);
    Object.assign(this.stems.get('mix'), { buffer: bed.buffer, peaks: bed.peaks, stemGain: bed.gain, status: 'ready' });
    bed.gain?.gain.setTargetAtTime(1, this.ctx.currentTime, 0.015);
    this.cb.onMixChange?.();
  }

  _setLanes(list, kept = null) {
    this.fillSeq++;
    this.stems.clear();
    for (const meta of list) {
      const id = meta.id || meta.role;
      this.stems.set(id, { id, meta, role: meta.role || id, volume: 1.0, muted: Boolean(meta.defaultMuted), solo: false,
        ...kept?.get(id), buffer: null, peaks: null, shift: 0, status: 'loading', stemGain: null });
    }
  }

  // What the listener set by hand, to carry over when the same song is loaded again.
  _handMix() {
    return new Map([...this.stems.values()].map(({ id, volume, muted, solo }) => [id, { volume, muted, solo }]));
  }

  // Decode every lane, four at a time (a studio pack can have over 20). Resolves false if the lanes changed meanwhile.
  async _fillStems() {
    const seq = ++this.fillSeq;
    const items = [...this.stems.values()];
    let next = 0;
    const work = async () => {
      while (next < items.length) {
        const st = items[next++];
        st.status = 'loading';
        this.cb.onStemStatus?.(st.id, 'loading');
        try {
          const buf = await this._decodeAudioUrl(st.meta.url);
          if (seq !== this.fillSeq) return;
          st.buffer = buf;
          st.peaks = computePeaks(buf, PEAK_BINS);
          st.status = 'ready';
        } catch {
          if (seq !== this.fillSeq) return;
          st.status = 'error';
        }
        this.cb.onStemStatus?.(st.id, st.status);
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, items.length) }, work));
    if (seq !== this.fillSeq) return false;
    if (this.bed) {
      // One lane missing would be missing from the music, so the full mix stays until every lane is here.
      if (items.every((st) => st.buffer)) this._bringInStems();
      else this.cb.onStems?.('failed');
    }
    return true;
  }

  // Cross over from the full mix to its stems at the same spot in the song, with no gap.
  _bringInStems() {
    const { bed } = this;
    const lanes = [...this.stems.values()];
    const shift = delayOf(bed.buffer, lanes.map((st) => st.buffer));
    for (const st of lanes) st.shift = shift;
    this.bed = null;
    if (this.playing) {
      const old = this.activeSources;
      this.activeSources = [];
      this._startAudioSourcesAt(this.getCurrentTime() + START_LEAD * this.rate, { fadeIn: true });
      const at = this.ctx.currentTime + START_LEAD;
      bed.gain.gain.setTargetAtTime(0, at, 0.018);
      for (const s of old) { s.onended = null; try { s.stop(at + 0.2); } catch {} }
      setTimeout(() => bed.gain.disconnect(), 400);
    } else bed.gain?.disconnect();
    if (SMALL && this.song.audio?.url) this.audioBufferCache.delete(this.song.audio.url);
    this.cb.onStems?.('ready');
  }

  // Every lane is decoded and playing as itself.
  get stemsReady() {
    return this.separated && !this.bed && this.stems.size > 0 && [...this.stems.values()].every((st) => st.buffer);
  }

  // The lanes as they should sound, for Smart Mix to follow.
  stemLevels() {
    return [...this.stems.values()].map((st) => ({ id: st.id, role: st.role, buffer: st.buffer, gain: this.isStemAudible(st.id) ? st.volume : 0 }));
  }

  // For lyric timing: the isolated vocals if the song is already separated, else null.
  vocalsBuffer() {
    for (const st of this.stems.values()) if (st.role === 'vocals' && st.buffer) return st.buffer;
    return null;
  }

  // The full song's decoded audio, when there is one.
  mixBuffer() {
    return this.bed?.buffer || this.stems.get('mix')?.buffer || (this.song?.audio?.url && this.audioBufferCache.get(this.song.audio.url)) || null;
  }

  // A lane's own waveform (an old MIDI song's comes from its notes), or null while it isn't here yet.
  lanePeaks(stemId) {
    const st = this.stems.get(stemId);
    if (!st) return null;
    if (this.kind === 'midi' && !st.peaks) {
      const bins = this.midi?.byChannel.get(st.channel)?.bins;
      const top = bins && Math.max(...bins);
      if (top) st.peaks = Float32Array.from(bins, (v) => v / top);
    }
    return st.peaks || null;
  }

  // The whole song's waveform, whatever it's made of.
  songPeaks() {
    if (this.bed) return this.bed.peaks;
    for (const id of this.stems.keys()) this.lanePeaks(id);
    const all = [...this.stems.values()].filter((st) => st.peaks);
    if (all.length < 2) return all[0]?.peaks || null;
    const sum = new Float32Array(all[0].peaks.length);
    for (const st of all) for (let i = 0; i < sum.length; i++) sum[i] += st.peaks[i];
    const top = Math.max(...sum) || 1;
    return sum.map((v) => v / top);
  }

  /* ---------- Synchronized Multi-Stem MP3 Playback ---------- */

  _stopAudioSources() {
    clearTimeout(this.endTimer);
    this.endTimer = null;
    const now = this.ctx ? this.ctx.currentTime : 0;
    for (const s of this.activeSources) {
      try {
        s.onended = null;
        s.stop(now);
        s.disconnect();
      } catch {}
    }
    this.activeSources = [];
  }

  _startAudioSourcesAt(offsetSec, { fadeIn = false } = {}) {
    this._stopAudioSources();
    const ctx = this._ensureContext();
    const startAt = ctx.currentTime + START_LEAD;
    this.startCtxTime = startAt - (offsetSec / this.rate);

    const start = (buffer, gain, shift = 0) => {
      const from = offsetSec + shift;
      if (!buffer || from >= buffer.duration) return;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = this.rate;
      src.connect(gain);
      src.start(startAt + Math.max(0, -from) / this.rate, Math.max(0, from));
      this.activeSources.push(src);
    };
    if (this.bed) {
      if (!this.bed.gain) {
        this.bed.gain = ctx.createGain();
        this.bed.gain.gain.value = this._bedLevel();
        this.bed.gain.connect(this.masterGain);
      }
      start(this.bed.buffer, this.bed.gain);
    } else {
      for (const st of this.stems.values()) {
        this._ensureStemNodes(st);
        if (fadeIn) {
          st.stemGain.gain.setValueAtTime(0, ctx.currentTime);
          st.stemGain.gain.setTargetAtTime(this._computeStemGain(st), startAt, 0.018);
        }
        start(st.buffer, st.stemGain, st.shift);
      }
    }

    const remainingRealMs = Math.max(30, ((this.duration - offsetSec) / this.rate) * 1000 + 40);
    this.endTimer = setTimeout(() => {
      if (!this.playing) return;
      if (this.loop) {
        this.seek(0);
      } else {
        this.songTime = this.duration;
        this.playing = false;
        this._stopAudioSources();
        this.cb.onStateChange?.({ loading: false, playing: false, ended: true });
      }
    }, remainingRealMs);
  }

  async play() {
    if (!this.ready || this.playing) return;
    if (this.kind === 'midi') return this._playLegacyMidi();

    if (this.songTime >= this.duration - 0.05) {
      this.songTime = 0;
    }

    // Everything before the first await still counts as the tap on iOS.
    this.unlock();
    this._mediaKeepAlive(true);
    await this._wake();

    this.playing = true;
    this._startAudioSourcesAt(this.songTime);
    this.cb.onStateChange?.({ loading: false, playing: true });
  }

  pause() {
    if (!this.playing) return;
    this.songTime = this.getCurrentTime();
    this.playing = false;
    this._mediaKeepAlive(false);
    if (this.kind === 'audio') {
      this._stopAudioSources();
    } else {
      clearTimeout(this.timer);
      this.timer = null;
      this._releaseAllVoices(0.03);
    }
    this.cb.onStateChange?.({ loading: false, playing: false });
  }

  stop(silent = false) {
    this.playing = false;
    this._mediaKeepAlive(false);
    this.songTime = 0;
    this._stopAudioSources();
    clearTimeout(this.timer);
    this.timer = null;
    this._releaseAllVoices(0.02);
    if (!silent) this.cb.onStateChange?.({ loading: false, playing: false });
  }

  togglePlay() {
    if (this.playing) this.pause();
    else this.play();
  }

  getCurrentTime() {
    if (!this.ready) return 0;
    if (!this.playing || !this.ctx) return this.songTime;
    const t = (this.ctx.currentTime - this.startCtxTime) * this.rate;
    return Math.max(0, Math.min(this.duration, t));
  }

  getDuration() {
    return this.duration || this.song?.audio?.durationSec || this.song?.midi?.durationSec || 0;
  }

  seek(sec) {
    if (!this.ready) return;
    const clamped = Math.max(0, Math.min(this.duration, sec));
    this.songTime = clamped;

    if (this.kind === 'audio') {
      if (this.playing) this._startAudioSourcesAt(clamped);
    } else {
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
    }
    this.cb.onSeek?.(clamped);
  }

  setRate(newRate) {
    const r = Math.max(0.5, Math.min(2.0, Number(newRate) || 1.0));
    if (this.playing && this.ctx) {
      const cur = this.getCurrentTime();
      this.rate = r;
      if (this.kind === 'audio') {
        this._startAudioSourcesAt(cur);
      } else {
        this.startCtxTime = this.ctx.currentTime - (cur / this.rate);
      }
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

  setStemVolume(stemId, vol) {
    const st = this.stems.get(stemId);
    if (!st) return;
    st.volume = Math.max(0, Math.min(1.25, Number(vol)));
    this._refreshAllStemGains();
  }

  toggleMute(stemId) {
    const st = this.stems.get(stemId);
    if (!st) return;
    st.muted = !st.muted;
    if (st.muted) st.solo = false;
    this._refreshAllStemGains();
  }

  toggleSolo(stemId) {
    const st = this.stems.get(stemId);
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

  // How loud a lane is at a moment of the song, 0 to 1, whoever is playing it (this player or Smart Mix's decks).
  loudness(stemId, time) {
    const st = this.stems.get(stemId);
    const buf = st?.buffer || (stemId === 'mix' && (this.mixBuffer() || this.stems.values().next().value?.buffer));
    if (buf) {
      const data = buf.getChannelData(0);
      const from = Math.floor((time + (st?.shift || 0)) * buf.sampleRate) - 512;
      if (from < 0 || from + 1024 > data.length) return 0;
      let sum = 0;
      for (let i = from; i < from + 1024; i += 8) sum += data[i] * data[i];
      return Math.min(1, Math.sqrt(sum / 128) * 3.2);
    }
    const a = this.stemActivity.get(stemId);
    return a ? a.peak * Math.max(0, 1 - (performance.now() - a.at) / 420) : 0;
  }

  /* ==========================================================================
     Legacy MIDI Playback Support (for previously saved songs in localStorage)
     ========================================================================== */

  async _loadLegacyMidi(songResult, seq) {
    for (const s of (songResult.stems || [])) {
      const id = s.id || `ch${s.channel}`;
      this.stems.set(id, {
        id,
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
        sfStatus: 'idle',
        sfEntry: null,
        buffers: new Map(),
        pendingDecodes: new Map(),
        channelGain: null,
        channelPan: null,
        stemGain: null,
      });
    }

    this.cb.onStateChange?.({ loading: true, playing: false });
    const buf = await fetchCached(songResult.midi.url, 'arrayBuffer');
    if (seq !== this.loadSeq) return null;

    const parsed = parseMidi(buf);
    if (seq !== this.loadSeq) return null;

    this.midi = parsed;
    this.duration = parsed.duration;
    this.ready = true;
    this.cb.onTrackLoaded?.({ kind: 'midi', duration: parsed.duration, parsed });
    this.cb.onStateChange?.({ loading: false, playing: false });

    for (const st of this.stems.values()) {
      if (this.isStemAudible(st.id) && st.sfUrl) this._loadSoundFont(st, seq);
    }
    return parsed;
  }

  _stemByChannel(ch) {
    for (const st of this.stems.values()) if (st.channel === ch) return st;
    return null;
  }

  async _loadSoundFont(st, seq = this.loadSeq) {
    if (!st.sfUrl) { st.sfStatus = 'fallback'; return; }
    if (st.sfStatus === 'ready' || st.sfStatus === 'loading') return;
    const cached = this.sfJsonCache.get(st.sfUrl);
    if (cached) { st.sfEntry = cached; st.sfStatus = 'ready'; return; }
    st.sfStatus = 'loading';
    try {
      let p = this.sfInFlight.get(st.sfUrl);
      if (!p) {
        p = fetchCached(st.sfUrl, 'json').then((json) => {
          const notesByMidi = new Map();
          const available = [];
          for (const [name, b64] of Object.entries(json?.notes || {})) {
            const num = noteNameToMidi(name);
            if (num >= 0 && typeof b64 === 'string' && b64.length) { notesByMidi.set(num, b64); available.push(num); }
          }
          available.sort((a, b) => a - b);
          if (!available.length) throw new Error('Empty sf');
          const entry = { notesByMidi, available };
          this.sfJsonCache.set(st.sfUrl, entry);
          return entry;
        }).finally(() => this.sfInFlight.delete(st.sfUrl));
        this.sfInFlight.set(st.sfUrl, p);
      }
      const entry = await p;
      if (seq !== this.loadSeq) return;
      st.sfEntry = entry;
      st.sfStatus = 'ready';
    } catch {
      if (seq !== this.loadSeq) return;
      st.sfStatus = 'fallback';
    }
  }

  _findNearestNote(st, midiNote) {
    const avail = st.sfEntry?.available;
    if (!avail?.length) return -1;
    if (st.sfEntry.notesByMidi.has(midiNote)) return midiNote;
    let lo = 0, hi = avail.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (avail[mid] < midiNote) lo = mid + 1; else hi = mid; }
    if (lo === 0) return avail[0];
    return Math.abs(midiNote - avail[lo - 1]) <= Math.abs(avail[lo] - midiNote) ? avail[lo - 1] : avail[lo];
  }

  _decodeNote(st, sampleMidi) {
    if (!this.ctx || !st.sfEntry || sampleMidi < 0) return Promise.resolve(null);
    if (st.buffers.has(sampleMidi)) return Promise.resolve(st.buffers.get(sampleMidi));
    if (st.pendingDecodes.has(sampleMidi)) return st.pendingDecodes.get(sampleMidi);
    const b64 = st.sfEntry.notesByMidi.get(sampleMidi);
    if (!b64) return Promise.resolve(null);
    const p = (async () => {
      try {
        const decoded = await this.ctx.decodeAudioData(base64ToArrayBuffer(b64));
        st.buffers.set(sampleMidi, decoded);
        return decoded;
      } catch { return null; }
      finally { st.pendingDecodes.delete(sampleMidi); }
    })();
    st.pendingDecodes.set(sampleMidi, p);
    return p;
  }

  async _playLegacyMidi() {
    const seq = this.loadSeq;
    this._ensureContext();
    for (const st of this.stems.values()) this._ensureStemNodes(st);
    if (this.songTime >= this.midi.duration - 0.05) this.songTime = 0;

    const loads = [];
    for (const st of this.stems.values()) {
      if (this.isStemAudible(st.id) && st.sfStatus !== 'ready' && st.sfStatus !== 'fallback') loads.push(this._loadSoundFont(st, seq));
    }
    if (loads.length) {
      this.cb.onStateChange?.({ loading: true, playing: false });
      await Promise.race([Promise.allSettled(loads), new Promise((r) => setTimeout(r, 2000))]);
      if (seq !== this.loadSeq) return;
    }

    this._applyControlsUpTo(this.songTime);
    this.noteCursor = lowerBound(this.midi.notes, this.songTime, (n) => n.start);
    this.predecodeCursor = this.noteCursor;
    this.ccCursor = lowerBound(this.midi.controls, this.songTime, (c) => c.time);
    this.playing = true;
    this.startCtxTime = this.ctx.currentTime - (this.songTime / this.rate);
    this.cb.onStateChange?.({ loading: false, playing: true });
    this._scheduleLoop();
  }

  _applyControlsUpTo(sec) {
    for (const st of this.stems.values()) {
      st.cc7 = 100; st.cc11 = 127; st.cc10 = 64; st.sustain = false; st.bend = 0;
    }
    for (const c of (this.midi?.controls || [])) {
      if (c.time > sec) break;
      const st = this._stemByChannel(c.channel);
      if (!st) continue;
      if (c.kind === 'cc') {
        if (c.cc === 7) st.cc7 = c.value;
        else if (c.cc === 11) st.cc11 = c.value;
        else if (c.cc === 10) st.cc10 = c.value;
        else if (c.cc === 64) st.sustain = c.value >= 64;
      } else if (c.kind === 'bend') st.bend = c.value;
    }
  }

  _scheduleLoop() {
    if (!this.playing || !this.ctx || !this.midi) return;
    const now = this.ctx.currentTime;
    const curSongTime = (now - this.startCtxTime) * this.rate;
    const horizon = curSongTime + LOOKAHEAD_SEC * this.rate;

    while (this.ccCursor < this.midi.controls.length && this.midi.controls[this.ccCursor].time <= horizon) {
      const c = this.midi.controls[this.ccCursor++];
      const st = this._stemByChannel(c.channel);
      if (!st) continue;
      const when = Math.max(now, this.startCtxTime + c.time / this.rate);
      if (c.kind === 'cc') {
        if (c.cc === 7) { st.cc7 = c.value; st.channelGain?.gain.setTargetAtTime((st.cc7 / 127) * (st.cc11 / 127), when, 0.012); }
        else if (c.cc === 11) { st.cc11 = c.value; st.channelGain?.gain.setTargetAtTime((st.cc7 / 127) * (st.cc11 / 127), when, 0.012); }
        else if (c.cc === 10) { st.cc10 = c.value; st.channelPan?.pan.setTargetAtTime((st.cc10 - 64) / 64, when, 0.012); }
        else if (c.cc === 64) st.sustain = c.value >= 64;
      }
    }

    const preHorizon = curSongTime + PREDECODE_AHEAD_SEC * this.rate;
    while (this.predecodeCursor < this.midi.notes.length && this.midi.notes[this.predecodeCursor].start <= preHorizon) {
      const n = this.midi.notes[this.predecodeCursor++];
      const st = this._stemByChannel(n.channel);
      if (st && st.sfStatus === 'ready' && this.isStemAudible(st.id)) {
        const nearest = this._findNearestNote(st, n.note);
        if (nearest >= 0 && !st.buffers.has(nearest) && !st.pendingDecodes.has(nearest)) this._decodeNote(st, nearest);
      }
    }

    while (this.noteCursor < this.midi.notes.length && this.midi.notes[this.noteCursor].start <= horizon) {
      const n = this.midi.notes[this.noteCursor++];
      const when = Math.max(now, this.startCtxTime + n.start / this.rate);
      const dur = Math.max(0.03, n.duration / this.rate);
      this._triggerMidiNote(n, when, dur);
    }

    if (curSongTime >= this.midi.duration + 0.15) {
      if (this.loop) { this.seek(0); return; }
      this.songTime = this.midi.duration;
      this.playing = false;
      this._releaseAllVoices(0.05);
      this.cb.onStateChange?.({ loading: false, playing: false, ended: true });
      return;
    }

    this.timer = setTimeout(() => this._scheduleLoop(), TICK_MS);
  }

  _stopVoiceAt(v, when, fade = 0.04) {
    if (v.released || v.done) return;
    v.released = true;
    try {
      v.gain.gain.cancelScheduledValues(when);
      v.gain.gain.setTargetAtTime(0.0001, when, fade / 3.5);
      v.source.stop(when + fade + 0.02);
    } catch {}
    v.stopAt = when + fade + 0.02;
  }

  _releaseAllVoices(fade = 0.02) {
    if (!this.ctx) { this.voices = []; return; }
    const now = this.ctx.currentTime;
    for (const v of this.voices) this._stopVoiceAt(v, now, fade);
    this.voices = [];
  }

  _triggerMidiNote(n, when, dur) {
    const st = this._stemByChannel(n.channel);
    if (!st || !this.isStemAudible(st.id)) return;
    this.stemActivity.set(st.id, { peak: Math.max(0.35, n.velocity), at: performance.now() });
    this._ensureStemNodes(st);

    const now = this.ctx.currentTime;
    this.voices = this.voices.filter((v) => !v.done && v.stopAt > now);
    while (this.voices.length >= MAX_VOICES) { const o = this.voices.shift(); if (o) this._stopVoiceAt(o, now, 0.015); }

    const velGain = Math.max(0.04, Math.pow(n.velocity, 1.35) * 0.62);
    const nearest = st.sfStatus === 'ready' ? this._findNearestNote(st, n.note) : -1;
    const buf = nearest >= 0 ? st.buffers.get(nearest) : null;
    if (buf) {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      if (!st.drums && n.note !== nearest) src.playbackRate.value = Math.pow(2, (n.note - nearest) / 12);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(velGain, when);
      src.connect(gain); gain.connect(st.channelGain);
      const stopAt = when + Math.min(buf.duration, st.drums ? Math.max(dur, 0.35) : dur) + 0.12;
      if (!st.drums) { gain.gain.setValueAtTime(velGain, stopAt - 0.12); gain.gain.exponentialRampToValueAtTime(0.0008, stopAt); }
      const v = { source: src, gain, released: false, done: false, stopAt };
      src.onended = () => { v.done = true; try { gain.disconnect(); } catch {} };
      src.start(when); src.stop(stopAt + 0.02);
      this.voices.push(v);
    } else if (nearest >= 0) {
      this._decodeNote(st, nearest);
    }
  }
}
