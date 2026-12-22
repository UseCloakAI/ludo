/* Encore main UI controller.
   Orchestrates the Powered-by-Cloak intro + loader handoff, the blank-space search pill
   with glowing caret, smooth FLIP transition into the full sidebar + stem-viewer workspace,
   streaming right-pane pull status, library persistence with visual delete confirmation,
   and synchronized high-DPI audio scrubbing across master and per-stem lanes.
   Inputs: keyboard, mouse and phone (touch) only. No controller support, on purpose. */

import { loader } from './loader.js';
import { played } from './intro.js';
import { searchSongs, splitSong, fetchLyrics, loadLibrary, saveLibrary, preferVersion } from './api.js';
import { LyricsView, timeLyrics, syncedMatches } from './lyrics.js';
import { fetchSongArtwork, loadCorsImage } from './artwork.js';
import { VisualizerBackground } from './visualizer-bg.js';
import { VisualizerControls } from './visualizer-ui.js';
import {
  loadVizConfig,
  saveSongVizConfig,
  resetSongVizConfig,
  applyAlbumVizConfig,
  albumVizKey,
  songVizKey,
  resolveActivePalette,
} from './visualizer-store.js';
import { EncorePlayer } from './player.js';
import { SiriCaret } from './caret.js';
import { onLite, isLite, isAuto, reportSlow } from './quality.js';
import { rejected, studio } from './dj/catalog.js';
import { SETS, setItems } from './dj/sets.js';
import { Collections } from './collections.js';
import { similarSongs, songKey, seedSig } from './similar.js';
import { Covers, coverKey } from './covers.js';
import { makeSortable } from './sortable.js';
import { Spring } from './spring.js';
import { enter, flip, pressFeedback } from './motion.js';

const STATUS_MIN_HOLD_MS = 650;

/* Phone notch and home bar. Inside Ludo's frame iOS reports no safe area (only the top page gets one), so the
   insets are measured on Ludo's page and passed in as --safe-*, less however far the frame already sits from
   each edge. Standalone Encore uses env() straight from app.css. */
function syncSafeArea() {
  if (window.parent === window) return;
  try {
    const pd = window.parent.document, fr = window.frameElement;
    const probe = pd.createElement('div');
    probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
      'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
    pd.body.append(probe);
    const cs = window.parent.getComputedStyle(probe);
    const r = fr ? fr.getBoundingClientRect() : { top: 0, left: 0, right: window.parent.innerWidth, bottom: window.parent.innerHeight };
    const W = window.parent.innerWidth, H = window.parent.innerHeight;
    const px = (v) => Math.max(0, Math.round(v)) + 'px';
    const root = document.documentElement.style;
    root.setProperty('--safe-t', px(parseFloat(cs.paddingTop) - r.top));
    root.setProperty('--safe-r', px(parseFloat(cs.paddingRight) - (W - r.right)));
    root.setProperty('--safe-b', px(parseFloat(cs.paddingBottom) - (H - r.bottom)));
    root.setProperty('--safe-l', px(parseFloat(cs.paddingLeft) - r.left));
    probe.remove();
  } catch {}
}
syncSafeArea();
addEventListener('resize', syncSafeArea);
addEventListener('orientationchange', () => setTimeout(syncSafeArea, 250));

/* The search service reports its work in studio terms (stems, multitracks, splitting). The status line talks about
   finding and playing the song instead, so those lines get a plain version by stage. */
const STAGE_TEXT = {
  search: 'Finding your song',
  pull: 'Getting the audio',
  prep: 'Picking the best version',
  split: 'Separating the instruments',
  retry: 'Checking a few more places',
  finish: 'Almost ready',
};
const STUDIO_WORDS = /stem|multi-?track|isolat|split|separat|demucs|pulling/i;
function friendlyStatus(ev) {
  const t = String(ev.text || '');
  if (ev.stage === 'search' && /^Searching for /.test(t)) return t.replace(/^Searching for /, 'Finding ');
  if (STUDIO_WORDS.test(t)) return STAGE_TEXT[ev.stage] || 'Getting your song ready';
  return t;
}
const RATES = [0.75, 1.0, 1.25];
const SEARCH_MAX_MS = 6 * 60_000;  // the backend's slowest path (Cloak Brain pull + split, up to ~4 min, then a fallback) ends before this

const FAMILY_COLORS = {
  mix: '#E9E1D4',
  vocals: '#EDE6DA',
  drums: '#D69E82',
  bass: '#8DAAB9',
  guitar: '#CCA485',
  keys: '#E2D8C8',
  piano: '#E6DFD3',
  organ: '#DCD3C5',
  chromatic: '#D9B68E',
  strings: '#A3B8A0',
  ensemble: '#B0BEA9',
  instrumental: '#B0BEA9',
  brass: '#D4BC84',
  reed: '#C9B18A',
  pipe: '#A4B5BA',
  synth: '#A8ACC2',
  synth_lead: '#B5B2C8',
  synth_pad: '#A3A8BC',
  synth_fx: '#A7A3B2',
  ethnic: '#C3A694',
  percussive: '#D69E82',
  other: '#A7B4AA',
  sfx: '#9F998E',
};

const $ = (sel, root = document) => root.querySelector(sel);

const el = {
  app: $('#app'),
  sidebar: $('#sidebar'),
  sidebarScrim: $('#sidebarScrim'),
  menuBtn: $('#menuBtn'),
  sidebarScroll: $('#sidebarScroll'),
  newSearchBtn: $('#newSearchBtn'),
  libraryCount: $('#libraryCount'),
  songList: $('#songList'),

  searchSlot: $('#searchSlot'),
  searchForm: $('#searchForm'),
  searchField: $('#searchField'),
  searchInput: $('#searchInput'),
  searchMirror: $('#searchMirror'),
  siriCaret: $('#siriCaret'),
  searchPlaceholder: $('#searchPlaceholder'),
  searchSubmit: $('#searchSubmit'),

  versionWrap: $('#versionWrap'),
  versionBtn: $('#versionBtn'),
  versionLabel: $('#versionLabel'),
  versionMenu: $('#versionMenu'),

  stagePull: $('#stagePull'),
  pullStatusText: $('#pullStatusText'),
  pullProgress: $('#pullProgress'),
  pullProgressFill: $('#pullProgressFill'),
  pullActions: $('#pullActions'),
  pullCancelBtn: $('#pullCancelBtn'),

  stagePlayer: $('#stagePlayer'),
  stage: $('#stage'),
  stageTop: $('#stageTop'),
  npHead: $('#npHead'),
  npCollapse: $('#npCollapse'),
  npBar: $('#npBar'),
  npBarOpen: $('#npBarOpen'),
  npBarArt: $('#npBarArt'),
  npBarAdd: $('#npBarAdd'),
  npBarSeek: $('#npBarSeek'),
  npBarTitle: $('#npBarTitle'),
  npBarArtist: $('#npBarArtist'),
  npBarPlay: $('#npBarPlay'),
  npBarNext: $('#npBarNext'),
  trackArt: $('#trackArt'),
  trackTitle: $('#trackTitle'),
  trackMeta: $('#trackMeta'),
  resetMixBtn: $('#resetMixBtn'),
  rateBtn: $('#rateBtn'),
  masterVolSlider: $('#masterVolSlider'),

  restartBtn: $('#restartBtn'),
  playBtn: $('#playBtn'),
  loopBtn: $('#loopBtn'),
  addBtn: $('#addBtn'),
  timeCurrent: $('#timeCurrent'),
  timeTotal: $('#timeTotal'),
  masterScrubber: $('#masterScrubber'),
  masterCanvas: $('#masterCanvas'),
  scrubberHover: $('#scrubberHover'),
  scrubberTip: $('#scrubberTip'),
  masterPlayhead: $('#masterPlayhead'),
  stemsList: $('#stemsList'),
  stemsSection: $('#stemsSection'),
  separateCta: $('#separateCta'),
  separateBtn: $('#separateBtn'),
  separateLabel: $('#separateLabel'),
  separateStatus: $('#separateStatus'),
  lyricsBtn: $('#lyricsBtn'),
  stemsBtn: $('#stemsBtn'),
  viewSwitch: $('#viewSwitch'),
  lyricsView: $('#lyricsView'),
  vizBgCanvas: $('#vizBgCanvas'),
  npBackdrop: $('#npBackdrop'),
  wrongVersionBtn: $('#wrongVersionBtn'),
  versionAsk: $('#versionAsk'),
  versionYesBtn: $('#versionYesBtn'),
  versionNoBtn: $('#versionNoBtn'),

  stageEmpty: $('#stageEmpty'),

  playlistList: $('#playlistList'),
  newPlaylistBtn: $('#newPlaylistBtn'),
  upNextBtn: $('#upNextBtn'),
  upNextCount: $('#upNextCount'),
  upNextPanel: $('#upNextPanel'),
  upNextList: $('#upNextList'),
  upNextClear: $('#upNextClear'),
  stagePlaylist: $('#stagePlaylist'),
  plCover: $('#plCover'),
  plName: $('#plName'),
  plMeta: $('#plMeta'),
  plPlayBtn: $('#plPlayBtn'),
  plQueueBtn: $('#plQueueBtn'),
  plMixBtn: $('#plMixBtn'),
  djBtn: $('#djBtn'),
  plDeleteBtn: $('#plDeleteBtn'),
  plSongs: $('#plSongs'),
  plEmpty: $('#plEmpty'),
  similar: $('#similar'),
  similarStatus: $('#similarStatus'),
  similarList: $('#similarList'),
  similarRefresh: $('#similarRefresh'),
  rowMenu: $('#rowMenu'),
};

/* ---------- Utilities ---------- */

function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function stemColor(stem) {
  if (stem.drums || stem.channel === 9 || stem.role === 'drums') return FAMILY_COLORS.drums;
  return FAMILY_COLORS[stem.role] || FAMILY_COLORS[stem.family] || '#E2DBD0';
}

function updateSliderFill(input) {
  const min = Number(input.min || 0);
  const max = Number(input.max || 100);
  const val = Number(input.value || 0);
  const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
  input.style.setProperty('--val', `${pct.toFixed(1)}%`);
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

// Set text only when it changed, so nothing on screen is redrawn for no reason.
function put(node, text) { if (node.textContent !== text) node.textContent = text; }

/* ---------- Right-Pane Status Line Queue (mirrors loader.js cadence) ---------- */

class PullStatusDisplay {
  constructor(hostEl) {
    this.host = hostEl;
    this.queue = [];
    this.currentText = null;
    this.shownAt = 0;
    this.timer = null;
  }

  reset() {
    clearTimeout(this.timer);
    this.timer = null;
    this.queue = [];
    this.currentText = null;
    this.shownAt = 0;
    this.host.innerHTML = '';
  }

  push(text, { problem = false, immediate = false } = {}) {
    if (!text) return;
    const lastQueued = this.queue.length ? this.queue[this.queue.length - 1].text : this.currentText;
    if (text === lastQueued) return;

    if (immediate) {
      clearTimeout(this.timer);
      this.timer = null;
      this.queue = [];
      this._render(text, problem);
      return;
    }

    this.queue.push({ text, problem });
    this._drain();
  }

  _drain() {
    if (this.timer || !this.queue.length) return;
    const elapsed = performance.now() - this.shownAt;
    const wait = this.currentText ? Math.max(0, STATUS_MIN_HOLD_MS - elapsed) : 0;
    if (wait <= 12) {
      const next = this.queue.shift();
      this._render(next.text, next.problem);
      if (this.queue.length) {
        this.timer = setTimeout(() => { this.timer = null; this._drain(); }, STATUS_MIN_HOLD_MS);
      }
    } else {
      this.timer = setTimeout(() => {
        this.timer = null;
        this._drain();
      }, wait);
    }
  }

  _render(text, problem) {
    const old = this.host.querySelector('span:not(.out)');
    if (old) {
      old.classList.add('out');
      setTimeout(() => old.remove(), 220);
    }
    const span = document.createElement('span');
    span.textContent = text;
    span.setAttribute('data-t', text);
    if (problem) span.classList.add('is-problem');
    this.host.appendChild(span);
    this.currentText = text;
    this.shownAt = performance.now();
  }

  // Wait briefly so the latest status line reads naturally before revealing the stem viewer
  waitTail(minMs = 420) {
    return new Promise((resolve) => {
      const check = () => {
        if (this.queue.length) {
          setTimeout(check, 120);
          return;
        }
        const elapsed = performance.now() - this.shownAt;
        const left = Math.max(0, minMs - elapsed);
        setTimeout(resolve, left);
      };
      check();
    });
  }
}

/* ---------- App State ---------- */

let library = [];
let activeEntryId = null;
let confirmDeleteId = null;
const MAX_PULLS = 3;
let pulls = [];          // { id, query, skipStems, state: queued|pulling|stems|choose|error, text, problem, done, total, stemAsk, choices, data, abortCtl, fresh }
let viewingPull = null;  // id of the request shown in the right pane
let pullSeq = 0;
let lastSearchQuery = '';
let rateIndex = 1; // 1.0x
let rafId = null;
let isScrubbing = false;
let stemRows = new Map(); // channel -> { row, dot, statusEl, muteBtn, soloBtn, slider, lane, canvas, playhead }

const caret = new SiriCaret(el.searchInput, el.siriCaret, el.searchMirror, el.searchPlaceholder);
const pullStatus = new PullStatusDisplay(el.pullStatusText);

/* What's audible: the player, or Smart Mix once it has taken over. The now playing page and bar show and move
   whichever it is through this, so they work the same in both. */
let playerBusy = false;
const liveMix = () => (mix?.started ? mix : null);
const tp = {
  get ready() { return liveMix() ? true : player.ready; },
  get playing() { const m = liveMix(); return m ? !m.paused : player.playing; },
  time() { const m = liveMix(); return m ? m.time() : player.getCurrentTime(); },
  duration() { return liveMix()?.duration() || player.getDuration(); },
  seek(sec) {
    const m = liveMix();
    if (m) { m.seek(sec); updatePlayheadsAndCanvases(); if (lyricsOn) lyrics.update(tp.time(), { instant: true }); }
    else player.seek(sec);
  },
  toggle() {
    const m = liveMix();
    if (m) return m.toggle();
    const start = !mix && !player.playing && queueMode !== 'off' && recording(entryById(activeEntryId));
    player.togglePlay();
    if (start) startMix(null, null, false);
  },
};

const player = new EncorePlayer({
  onStateChange({ loading, splitting, playing, ended }) {
    playerBusy = !!loading || !!splitting;
    syncTransport();
    if (ended && !mix) setTimeout(playNextFromQueue, 0);   // Up next: the next song starts when this one ends
    if (!tp.playing) {
      stopFrameLoop();
      updatePlayheadsAndCanvases();
      if (lyricsOn) lyrics.update(tp.time());
    }
  },
  onTrackLoaded({ duration }) {
    el.timeTotal.textContent = formatTime(duration);
    resizeAndDrawAllCanvases();
  },
  onStemStatus(stemId, status) {
    const ui = stemRows.get(stemId);
    if (!ui) return;
    if (status === 'loading') ui.statusEl.textContent = 'Loading…';
    else if (status === 'splitting') ui.statusEl.textContent = 'Getting ready…';
    else if (status === 'ready') ui.statusEl.textContent = ui.readyLabel;
    else if (status === 'error') ui.statusEl.textContent = 'Unavailable';
    else if (status === 'fallback') ui.statusEl.textContent = 'Synth';
  },
  onStemReady(stemId) {
    const ui = stemRows.get(stemId);
    if (ui) drawStemCanvas(ui);
    el.timeTotal.textContent = formatTime(player.getDuration());
    drawMasterCanvas();
  },
  onMixChange() {
    syncStemMixerUI();
    drawMasterCanvas();
  },
  onSeek() {
    updatePlayheadsAndCanvases();
    if (lyricsOn) lyrics.update(tp.time(), { instant: !tp.playing });
  },
});

const lyrics = new LyricsView(el.lyricsView, {
  onSeek: (t) => { if (tp.ready) tp.seek(t); },
  onManualChange: (state) => { if (vizControls) vizControls.updateManualBar(state); },
});
const vizBg = new VisualizerBackground(el.vizBgCanvas);
let lyricsOn = false;
let lyricsFor = null;          // entry id whose lyrics are showing (or loading)
const lyricsCache = new Map(); // entry id -> timed lyrics (null = none found)
const artCache = new Map();    // entry id -> artInfo | null
const splitAhead = new Map();  // song sha -> server split result fetched for lyric timing (makes Separate instant)
let separating = null;         // entry id being separated
let activeArt = null;          // artInfo for currently selected entry
let activeVizConfig = null;
let vizRafId = null;

/* The now playing bar wears the song's colours (custom ones if the song has them, else its album's), as a
   small version of the moving background: see .np-bar in app.css. */
function syncBarPalette() {
  if (!el.npBar) return;
  const cfg = activeVizConfig || vizBg.config;
  if (!cfg) return;
  const hexes = resolveActivePalette(cfg, vizBg.albumPalette);
  hexes.forEach((h, i) => { if (/^#[0-9a-f]{6}$/i.test(h || '')) el.npBar.style.setProperty(`--npb-${i}`, h); });
}

function applyVisualizerConfig(cfg, { save = false, scope } = {}) {
  activeVizConfig = cfg;
  lyrics.setConfig(cfg);
  vizBg.setConfig(cfg);
  syncBarPalette();
  const entry = entryById(activeEntryId);
  if (save && entry) saveSongVizConfig(entry, cfg);
  if (scope !== undefined) vizControls.setState({ config: cfg, albumInfo: activeArt, scope });
  vizControls.updateManualBar(lyrics.getManualState());
}

const vizControls = new VisualizerControls(el.lyricsView, {
  onChange(nextCfg) {
    applyVisualizerConfig(nextCfg, { save: true });
    if (lyricsOn) lyrics.update(tp.time(), { instant: true });
  },
  onStep(delta) {
    lyrics.step(delta);
  },
  onFullscreenChange() {
    placeVizCanvas();
    vizBg.resize();
    lyrics.relayout();
  },
  onApplyAlbum() {
    const entry = entryById(activeEntryId);
    if (!entry || !activeArt) return false;
    const ak = albumVizKey(activeArt, entry);
    if (!ak) return false;
    // Clear song-specific overrides for any other library entries belonging to this same album
    const matchingKeys = [];
    for (const item of library) {
      const otherArt = artCache.get(item.id) || item.artwork || null;
      if (albumVizKey(otherArt, item) === ak) matchingKeys.push(songVizKey(item));
    }
    return applyAlbumVizConfig(activeArt, entry, activeVizConfig, matchingKeys);
  },
  onReset() {
    const entry = entryById(activeEntryId);
    if (!entry) return;
    const { config, scope } = resetSongVizConfig(entry, activeArt);
    applyVisualizerConfig(config, { save: false, scope });
    if (lyricsOn) lyrics.update(tp.time(), { instant: true });
  },
});

/* Light mode (Ludo Performance Mode, quality.js): the background paints at ~30 fps. In Automatic, frames that
   keep running long (about 3 s averaging under ~30 fps) switch Encore to light mode for the rest of the session. */
onLite((on) => { vizBg.setLite(on); lyrics.setLite(on); });
let vizLastPaint = 0;
let vizSlowFor = 0;
let vizPrevTs = 0;
function startVizLoop() {
  if (vizRafId !== null) return;
  vizPrevTs = 0;
  const tick = (ts) => {
    if (!(lyricsOn || npArtActive()) || el.stagePlayer.hidden || document.hidden) {
      vizRafId = null;
      return;
    }
    const dt = vizPrevTs ? ts - vizPrevTs : 16;
    vizPrevTs = ts;
    if (!isLite() && isAuto() && tp.playing) {
      vizSlowFor = dt > 34 && dt < 250 ? vizSlowFor + dt : Math.max(0, vizSlowFor - dt * 2);
      if (vizSlowFor > 3000) reportSlow();
    }
    if (!isLite() || ts - vizLastPaint >= 31) {
      vizLastPaint = ts;
      const audio = tp.playing ? player.getVisualizerData({ live: !!liveMix() }) : null;
      vizBg.render(ts, audio, tp.playing);
      lyrics.setAudioLevel(audio);
      vizControls.updateMeter(audio);
    }
    vizRafId = requestAnimationFrame(tick);
  };
  vizRafId = requestAnimationFrame(tick);
}

function stopVizLoop() {
  if (vizRafId !== null) {
    cancelAnimationFrame(vizRafId);
    vizRafId = null;
  }
}

/* ---------- Mode & FLIP Transitions ---------- */

function setStageView(view) {
  const prev = stageView;
  // What the now playing page goes back to when it closes.
  if (view === 'player' && prev !== 'player') npReturn = { view: prev, playlist: viewingPlaylist, pull: viewingPull, scroll: el.stagePlaylist.scrollTop };
  stageView = view;
  el.upNextPanel.hidden = view !== 'queue';
  el.upNextBtn.setAttribute('aria-pressed', String(view === 'queue'));
  el.searchPlaceholder.textContent = view === 'queue' ? 'Search to queue' : 'Search a song';
  el.searchInput.setAttribute('aria-label', el.searchPlaceholder.textContent);
  if (view === 'queue') renderUpNext();
  else if (prev === 'queue') stopSuggesting();
  if (view !== 'pull') viewingPull = null;
  const leftPlaylist = view !== 'playlist' && viewingPlaylist;
  if (view !== 'playlist') viewingPlaylist = null;
  el.stagePlaylist.hidden = view !== 'playlist';
  if (leftPlaylist) { similarAbort?.abort(); renderPlaylistList(); }
  el.stagePull.hidden = view !== 'pull';
  el.stagePlayer.hidden = view !== 'player';
  el.stageEmpty.hidden = view !== 'empty';
  if (view !== 'player') {
    el.versionWrap.hidden = true;
    closeVersionMenu();
    vizControls.setOpen(false);
    vizControls.setFullscreen(false);
    stopVizLoop();
  } else {
    const entry = entryById(activeEntryId);
    el.versionWrap.hidden = !(entry && (entry.versions?.length || 0) > 1);
    startVizLoop();
  }
  if (view === 'player' && prev !== 'player') moveNowPlaying(true, prev);
  else if (prev === 'player' && view !== 'player') moveNowPlaying(false, view);
  else syncNowBar();
}

/* ---------- Now playing ----------
   The song you're listening to lives in two places: the now playing page (the player, stems and lyrics) and,
   while you browse a playlist or anything else, the now playing bar at the bottom of the stage. Opening one
   from the other is one motion on a spring (spring.js): the page rises out of the bar while what was under it
   settles back, and a tap or Escape mid-way turns it around. A drag down on the page's handle follows the
   finger and lets go with its speed. --np runs 0 (in the bar) to 1 (page open). */
let stageView = 'empty';
let npReturn = null;
let npUnder = null;        // the view painted under the page while it moves
let npDrag = null;
const STAGE_VIEWS = () => ({ queue: el.upNextPanel, player: el.stagePlayer, playlist: el.stagePlaylist, pull: el.stagePull, empty: el.stageEmpty });
const npSpring = new Spring({
  value: 0,
  response: 0.5,
  onUpdate: (p) => {
    el.app.style.setProperty('--np', p.toFixed(4));
    el.npBar.inert = p > 0.5;
  },
  onRest: (p) => {
    if (p === 0) setNpArt(false);
    if (!el.stage.classList.contains('is-np-moving')) return;
    el.stage.classList.remove('is-np-moving');
    el.stagePlayer.classList.remove('np-leaving');
    npUnder?.classList.remove('np-under');
    npUnder = null;
    syncNowBar();
    if (p === 1 && !el.stagePlayer.hidden) resizeAndDrawAllCanvases();
  },
});

function hasNowPlaying() {
  return el.app.dataset.mode === 'workspace' && !!activeEntryId && !!entryById(activeEntryId);
}

// The song the bar and the queue call "now": what's audible, or the first song of a mix that's still loading.
function nowPlayingEntry() {
  if (mix && !mix.started && !player.playing) return mix.current()?.entry || null;
  return liveMix()?.landing().item?.entry || entryById(activeEntryId);
}

function syncNowBar() {
  const moving = el.stage.classList.contains('is-np-moving');
  const entry = nowPlayingEntry();
  const starting = !!mix && !mix.started && !player.playing;
  const show = el.app.dataset.mode === 'workspace' && !!entry && (stageView !== 'player' || moving);
  // Appearing on its own (a song started from a playlist): it rises in. Out of the page, the spring moves it.
  if (show && el.npBar.hidden && !moving) {
    el.npBar.classList.add('is-entering');
    el.npBar.addEventListener('animationend', () => el.npBar.classList.remove('is-entering'), { once: true });
  }
  el.npBar.hidden = !show;
  el.stage.classList.toggle('has-np-bar', show && stageView !== 'player');
  syncAddButtons(entry);
  if (!show) return;
  put(el.npBarTitle, entryTitle(entry));
  if (!barDrag) put(el.npBarArtist, entryArtist(entry));
  setCover(el.npBarArt, entry, { large: true, first: true });
  const m = liveMix();
  el.npBarOpen.disabled = starting;
  el.npBarPlay.disabled = starting;
  el.npBarNext.disabled = mix ? !m || !m.next?.ok || !!m.engine.transition || !!m.paused : !collections.queue.some((id) => entryById(id));
  el.npBarSeek.setAttribute('aria-disabled', String(!tp.ready || starting));
  setBarProgress();
}

/* Play / pause state everywhere it shows, from what's audible. */
function syncTransport() {
  const starting = !!mix && !mix.started && !player.playing;
  const playing = tp.playing && !starting;
  const busy = starting || (playerBusy && !liveMix());
  for (const b of [el.playBtn, el.npBarPlay]) {
    b.classList.toggle('is-loading', busy);
    b.classList.toggle('is-playing', playing);
    b.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  }
  el.npBar.classList.toggle('is-playing', playing);
  el.app.classList.toggle('is-mixing', !!liveMix());
  renderLibraryPlayingState();
  syncPlaylistPlaying();
  renderUpNext();
  if (playing) startFrameLoop();
}

/* ---------- The bar's slider ----------
   Press anywhere on it or drag; the song moves when you let go, and the artist line shows the time meanwhile. */
let barDrag = null;   // { id, rect, frac }
let barSaid = '';

function setBarProgress() {
  const dur = tp.duration();
  const starting = !!mix && !mix.started && !player.playing;
  const frac = barDrag ? barDrag.frac : !starting && dur > 0 ? Math.max(0, Math.min(1, tp.time() / dur)) : 0;
  el.npBarSeek.style.setProperty('--p', frac.toFixed(4));
  const at = starting ? '' : `${formatTime(frac * dur)} of ${formatTime(dur)}`;
  if (barDrag) put(el.npBarArtist, at.replace(' of ', ' / '));
  if (at === barSaid) return;   // once a second is enough for screen readers
  barSaid = at;
  el.npBarSeek.setAttribute('aria-valuenow', String(Math.round(frac * 100)));
  el.npBarSeek.setAttribute('aria-valuetext', at);
}

function bindBarSlider() {
  const bar = el.npBarSeek;
  const at = (e) => Math.max(0, Math.min(1, (e.clientX - barDrag.rect.left) / Math.max(1, barDrag.rect.width)));
  const off = () => bar.getAttribute('aria-disabled') === 'true';
  bar.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || off() || barDrag) return;
    e.preventDefault();
    try { bar.setPointerCapture(e.pointerId); } catch {}
    barDrag = { id: e.pointerId, rect: bar.querySelector('.np-bar-track').getBoundingClientRect() };
    barDrag.frac = at(e);
    bar.classList.add('is-held');
    setBarProgress();
  });
  bar.addEventListener('pointermove', (e) => {
    if (!barDrag || e.pointerId !== barDrag.id) return;
    barDrag.frac = at(e);
    setBarProgress();
  });
  const end = (e) => {
    if (!barDrag || e.pointerId !== barDrag.id) return;
    const { frac } = barDrag;
    barDrag = null;
    bar.classList.remove('is-held');
    if (e.type === 'pointerup') tp.seek(frac * tp.duration());
    syncNowBar();
  };
  bar.addEventListener('pointerup', end);
  bar.addEventListener('pointercancel', end);
  bar.addEventListener('keydown', (e) => {
    const t = tp.time(), dur = tp.duration();
    const to = { ArrowLeft: t - 5, ArrowDown: t - 5, ArrowRight: t + 5, ArrowUp: t + 5, PageDown: t - 15, PageUp: t + 15, Home: 0, End: dur - 1 }[e.key];
    if (to === undefined && e.code !== 'Space') return;
    e.preventDefault();
    e.stopPropagation();
    if (off()) return;
    if (e.code === 'Space') { if (!e.repeat) tp.toggle(); return; }
    tp.seek(Math.max(0, Math.min(dur, to)));
    setBarProgress();
  });
}

/* ---------- Add to library (+ on the bar and the player) ---------- */
function syncAddButtons(entry) {
  const have = inLibrary(entry);
  for (const b of [el.npBarAdd, el.addBtn]) {
    b.disabled = have || !entry?.id;
    if (b.classList.contains('is-in') !== have || !b.firstChild) {
      b.classList.toggle('is-in', have);
      b.innerHTML = have ? ICON.check : ICON.plus;
    }
    b.title = have ? 'In your library' : 'Add to library';
    b.setAttribute('aria-label', b.title);
  }
}

function addNowToLibrary() {
  const entry = nowPlayingEntry();
  if (!entry?.id || inLibrary(entry)) return;
  library = [Object.assign(entry, { addedAt: Date.now(), activeIndex: 0 }), ...library];
  guests.delete(entry.id);
  syncAddButtons(entry);
  saveLibrary(library);
  renderLibrary(entry.id);
  renderUpNext();
  showToast(`Added “${entryTitle(entry)}” to your library`);
}

// open: the page rises from the bar over `other` (the view it came from); else it tucks down to show `other`.
function moveNowPlaying(open, other) {
  const fromBar = open ? !el.npBar.hidden : hasNowPlaying();
  const under = STAGE_VIEWS()[other];
  if (!fromBar || !under || el.app.dataset.mode !== 'workspace') {
    el.stage.classList.remove('is-np-moving');
    el.stagePlayer.classList.remove('np-leaving');
    npUnder?.classList.remove('np-under');
    npUnder = null;
    if (open && el.app.dataset.mode === 'workspace') {
      // No bar to rise from (a song you just searched for): the page is already in place and the art fades in.
      setNpArt(true);
      if (npSpring.value > 0.98) npSpring.hold(0);
      npSpring.set(1, { response: 0.6 });
    } else npSpring.jump(open ? 1 : 0);
    syncNowBar();
    return;
  }
  if (open) setNpArt(true);
  npUnder?.classList.remove('np-under');
  npUnder = open ? under : null;
  npUnder?.classList.add('np-under');
  el.stagePlayer.classList.toggle('np-leaving', !open);
  el.stage.style.setProperty('--np-top', `${el.stageTop.offsetHeight}px`);
  el.stage.style.setProperty('--np-h', `${Math.max(1, el.stage.clientHeight - el.stageTop.offsetHeight)}px`);
  el.stage.classList.add('is-np-moving');
  syncNowBar();
  const velocity = npDrag?.release;
  npDrag = null;
  // Opening arrives a little slower than closing leaves.
  npSpring.set(open ? 1 : 0, { response: open ? 0.5 : 0.42, velocity });
}

/* While the now playing page is open the lyrics background (the same canvas, renderer and settings as Lyrics)
   moves out of the lyrics card and fills the whole app behind the page, the sidebar and the top bar, for Stems
   as much as Lyrics. It fades with --np. Lyrics fullscreen takes the canvas back into its card. */
function npArtActive() {
  return el.app.classList.contains('is-np-art');
}

function setNpArt(on) {
  if (on === npArtActive()) return;
  el.app.classList.toggle('is-np-art', on);
  placeVizCanvas();
  if (on) startVizLoop();
  else if (!lyricsOn) stopVizLoop();
}

function placeVizCanvas() {
  const home = npArtActive() && !vizControls.fullscreen ? el.npBackdrop : el.lyricsView;
  if (el.vizBgCanvas.parentElement === home) return;
  home.prepend(el.vizBgCanvas);
  requestAnimationFrame(() => vizBg.resize());
}

function openNowPlaying() {
  if (!hasNowPlaying()) return;
  setStageView('player');
  renderLibrary();
}

// Back to whatever the page opened over: the playlist, the song being fetched, or the plain stage.
function closeNowPlaying() {
  if (stageView !== 'player') return;
  const back = npReturn || { view: 'empty' };
  if (back.view === 'queue') return setStageView('queue');
  if (back.view === 'playlist' && back.playlist && collections.get(back.playlist)) return openPlaylist(back.playlist, { back });
  const pull = back.view === 'pull' && pulls.find((x) => x.id === back.pull);
  if (pull) return showPull(pull);
  setStageView('empty');
  renderLibrary();
}

function bindVersions() {
  el.wrongVersionBtn.addEventListener('click', () => notCorrectVersion(activeEntryId));
  el.versionNoBtn.addEventListener('click', () => notCorrectVersion(activeEntryId));
  el.versionYesBtn.addEventListener('click', confirmVersion);
}

function bindNowPlaying() {
  el.npBarOpen.addEventListener('click', openNowPlaying);
  el.npBarPlay.addEventListener('click', () => tp.toggle());
  el.npBarNext.addEventListener('click', () => mix ? mix.advance() : playNextFromQueue());
  el.npBarAdd.addEventListener('click', addNowToLibrary);
  el.addBtn.addEventListener('click', addNowToLibrary);
  bindBarSlider();
  el.npCollapse.addEventListener('click', closeNowPlaying);
  collections.onChange(() => syncNowBar());

  // Drag the page down by its handle (mouse or finger); let go past a third of the way, or with a flick, to close.
  el.npHead.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button') || stageView !== 'player' || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const back = STAGE_VIEWS()[(npReturn && npReturn.view !== 'player' && npReturn.view) || 'empty'];
    if (!back || !hasNowPlaying()) return;
    e.preventDefault();
    try { el.npHead.setPointerCapture(e.pointerId); } catch {}
    const h = Math.max(1, el.stage.clientHeight - el.stageTop.offsetHeight);
    npDrag = { id: e.pointerId, y0: e.clientY, h, back, samples: [[performance.now(), e.clientY]] };
    npUnder = back;
    back.classList.add('np-under');
    el.stage.style.setProperty('--np-top', `${el.stageTop.offsetHeight}px`);
    el.stage.style.setProperty('--np-h', `${h}px`);
    el.stage.classList.add('is-np-moving', 'is-np-dragging');
    npSpring.hold(npSpring.value);
    syncNowBar();
  });
  el.npHead.addEventListener('pointermove', (e) => {
    if (!npDrag || e.pointerId !== npDrag.id) return;
    const dy = e.clientY - npDrag.y0;
    // Past the top the page resists, like pulling on something already fully open.
    const p = dy >= 0 ? 1 - dy / npDrag.h : 1 + (-dy / npDrag.h) * 0.12 / (1 + -dy / npDrag.h);
    npSpring.hold(Math.max(0, p));
    npDrag.samples.push([performance.now(), e.clientY]);
    if (npDrag.samples.length > 6) npDrag.samples.shift();
  });
  const endDrag = (e) => {
    if (!npDrag || e.pointerId !== npDrag.id) return;
    el.stage.classList.remove('is-np-dragging');
    const [t0, y0] = npDrag.samples[0];
    const [t1, y1] = npDrag.samples[npDrag.samples.length - 1];
    const vy = t1 > t0 ? (y1 - y0) / ((t1 - t0) / 1000) : 0;       // px/s, down is positive
    const close = e.type !== 'pointercancel' && (npSpring.value < 0.68 || vy > 700);
    npDrag.release = -vy / npDrag.h;                                 // in --np per second
    if (close) return closeNowPlaying();
    npSpring.set(1, { response: 0.42, velocity: npDrag.release });
    npDrag = null;
  };
  el.npHead.addEventListener('pointerup', endDrag);
  el.npHead.addEventListener('pointercancel', endDrag);
}

function transitionToWorkspace() {
  if (el.app.dataset.mode === 'workspace') return;

  const firstRect = el.searchForm.getBoundingClientRect();

  el.app.dataset.mode = 'workspace';
  el.app.classList.add('is-morphing');
  caret.setOnboardingMode(false);
  setStageView('pull');

  const lastRect = el.searchForm.getBoundingClientRect();
  const dx = (firstRect.left + firstRect.width / 2) - (lastRect.left + lastRect.width / 2);
  const dy = (firstRect.top + firstRect.height / 2) - (lastRect.top + lastRect.height / 2);
  const sx = lastRect.width ? firstRect.width / lastRect.width : 1;
  const sy = lastRect.height ? firstRect.height / lastRect.height : 1;

  el.searchForm.style.transition = 'none';
  el.searchForm.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
  void el.searchForm.offsetWidth;

  el.searchForm.style.transition = 'transform 560ms cubic-bezier(0.22, 1, 0.36, 1)';
  el.searchForm.style.transform = 'translate3d(0, 0, 0) scale(1, 1)';

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    el.searchForm.style.transition = '';
    el.searchForm.style.transform = '';
    el.app.classList.remove('is-morphing');
    caret.sync(true);
  };
  el.searchForm.addEventListener('transitionend', cleanup, { once: true });
  setTimeout(cleanup, 620);
}

function transitionToOnboarding() {
  setNpArt(false);
  player.stop();
  activeEntryId = null;
  confirmDeleteId = null;
  el.app.classList.remove('is-sidebar-open');
  el.versionWrap.hidden = true;
  el.app.dataset.mode = 'onboarding';
  caret.setOnboardingMode(true);
  el.searchInput.value = '';
  syncSearchPillState();
  requestAnimationFrame(() => {
    el.searchInput.focus();
    caret.sync(true);
  });
}

/* ---------- Search & Streaming Pull Flow ---------- */

function syncSearchPillState() {
  const val = el.searchInput.value;
  el.searchForm.classList.toggle('has-value', val.length > 0);
  el.searchForm.classList.toggle('can-submit', val.trim().length >= 2);
}

function setPullProgress(done, total) {
  if (total > 0) {
    const pct = Math.max(4, Math.min(100, (done / total) * 100));
    el.pullProgress.classList.add('is-active');
    el.pullProgressFill.style.width = `${pct.toFixed(1)}%`;
  } else {
    el.pullProgress.classList.remove('is-active');
    el.pullProgressFill.style.width = '0%';
  }
}

function setPullErrorActions(showRetry, p = null) {
  el.pullActions.innerHTML = '';
  el.pullActions.classList.remove('has-choices');
  if (showRetry) {
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'ghost-btn is-primary';
    retryBtn.textContent = 'Edit search';
    retryBtn.addEventListener('click', () => editSearch(p));
    el.pullActions.appendChild(retryBtn);

    if (p) {
      const againBtn = document.createElement('button');
      againBtn.type = 'button';
      againBtn.className = 'ghost-btn';
      againBtn.textContent = 'Try again';
      againBtn.addEventListener('click', () => requestSong(p.query, { replace: p.id }));
      el.pullActions.appendChild(againBtn);
    }

    if (activeEntryId && entryById(activeEntryId)) {
      const backBtn = document.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 'ghost-btn';
      backBtn.textContent = 'Back to song';
      backBtn.addEventListener('click', () => {
        if (p) dropPull(p.id);
        leavePullView();
      });
      el.pullActions.appendChild(backBtn);
    }
  } else {
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'ghost-btn';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', () => (p ? cancelPull(p.id) : cancelCurrentPull()));
    el.pullActions.appendChild(cancelBtn);
  }
}

// Studio stem recordings were found while pulling: the player picks them or the song's original audio.
function setStemChoice(onPick, onCancel) {
  el.pullActions.innerHTML = '';
  el.pullActions.classList.add('has-choices');
  for (const [pick, label] of [['audio', 'Original audio'], ['studio', 'Studio stem recordings']]) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ghost-btn' + (pick === 'audio' ? ' is-primary' : '');
    btn.textContent = label;
    btn.addEventListener('click', () => onPick(pick), { once: true });
    el.pullActions.appendChild(btn);
  }
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'ghost-btn';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.addEventListener('click', onCancel);
  el.pullActions.appendChild(cancelBtn);
}

// Several releases fit the search about equally: one button per release, which searches that exact song.
function setPullChoices(choices, p) {
  el.pullActions.innerHTML = '';
  el.pullActions.classList.add('has-choices');
  const time = (sec) => (sec ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : '');
  for (const c of choices.slice(0, 4)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ghost-btn choice-btn';
    const name = document.createElement('span');
    name.className = 'choice-name';
    name.textContent = c.title;
    const meta = document.createElement('span');
    meta.className = 'choice-meta';
    meta.textContent = [c.artist, time(c.durationSec)].filter(Boolean).join(' · ');
    btn.append(name, meta);
    btn.addEventListener('click', () => requestSong(`${c.title} ${c.artist || ''}`.trim(), { replace: p.id }));
    el.pullActions.appendChild(btn);
  }
  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'ghost-btn';
  edit.textContent = 'Edit search';
  edit.addEventListener('click', () => editSearch(p));
  el.pullActions.appendChild(edit);
}

function editSearch(p) {
  if (p) dropPull(p.id);
  el.searchInput.value = p ? p.query : lastSearchQuery;
  syncSearchPillState();
  el.searchInput.focus();
  el.searchInput.select();
  caret.sync(true);
}

/* ---------- Song request queue ----------
   Every requested song sits in the sidebar right away and can be clicked to see where it is.
   Up to MAX_PULLS can be waiting or loading at once; they load one at a time, oldest first. */


const loadingCount = () => pulls.filter((p) => p.state === 'queued' || p.state === 'pulling').length;
const findPull = (id) => pulls.find((p) => p.id === id);

// into: a playlist to add the song to once it's ready. quiet: leave the screen and the search box as they are.
function requestSong(rawQuery, { skipStems = false, replace = null, into = null, quiet = false, toQueue = false, song = null } = {}) {
  const q = rawQuery.trim();
  if (q.length < 2) return null;
  const wasViewing = replace && viewingPull === replace;
  const prev = replace ? findPull(replace) : null;
  if (replace) dropPull(replace);
  if (loadingCount() >= MAX_PULLS) {
    noteQueueFull();
    return null;
  }

  const p = { id: `pull-${++pullSeq}`, query: q, skipStems, state: 'queued', text: '', problem: false, done: 0, total: 0, fresh: true };
  p.into = into || prev?.into || null;
  p.toQueue = toQueue || prev?.toQueue;
  p.song = song || prev?.song || null;   // { title, artist } when we know it, for its queue row
  if (p.toQueue) { quiet = !wasViewing; p.skipStems = true; }
  if (prev?.similarKey) p.similarKey = prev.similarKey;
  const startsNow = !pulls.some((x) => x.state === 'pulling');
  pulls.push(p);
  p.text = startsNow ? `Looking up “${q.slice(0, 56)}”` : 'Waiting for the song ahead';
  if (p.toQueue) renderUpNext();
  if (quiet && !wasViewing) {
    renderLibrary();
    pumpPulls();
    return p;
  }
  lastSearchQuery = q;

  el.app.classList.remove('is-sidebar-open');
  closeVersionMenu();
  el.searchInput.blur();
  el.searchInput.value = '';
  syncSearchPillState();
  caret.sync(true);

  if (el.app.dataset.mode === 'onboarding') {
    transitionToWorkspace();
    showPull(p);
  } else if (startsNow || wasViewing || (!activeEntryId && !viewingPull)) {
    // Pause current playback while pulling a new track
    if (!p.toQueue && player.playing) player.pause();
    showPull(p);
  } else {
    renderLibrary();
  }
  pumpPulls();
  return p;
}

// Kept for the static Cancel button in the pull pane.
function runSongSearch(rawQuery, opts) { requestSong(rawQuery, opts); }
function cancelCurrentPull() { if (viewingPull) cancelPull(viewingPull); }

function noteQueueFull() {
  let toast = el.app.querySelector('.queue-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'queue-toast';
    toast.setAttribute('role', 'status');
    el.app.appendChild(toast);
  }
  toast.textContent = `${MAX_PULLS} songs are already loading. Add another when one is done.`;
  toast.classList.remove('is-on');
  void toast.offsetWidth;
  toast.classList.add('is-on');
  clearTimeout(noteQueueFull.t);
  noteQueueFull.t = setTimeout(() => toast.classList.remove('is-on'), 2600);
}

function showPull(p) {
  if (el.app.dataset.mode !== 'onboarding') setStageView('pull');
  viewingPull = p.id;
  pullStatus.reset();
  if (p.text) pullStatus.push(p.text, { problem: p.problem, immediate: true });
  setPullProgress(p.done || 0, p.total || 0);
  renderPullSteps(p);
  renderPullActions(p);
  renderLibrary();
}

function renderPullActions(p) {
  if (viewingPull !== p.id) return;
  renderPullSteps(p);
  if (p.stemAsk) setStemChoice((pick) => pickStems(p, pick), () => cancelPull(p.id));
  else if (p.state === 'choose') setPullChoices(p.choices || [], p);
  else setPullErrorActions(p.state === 'error', p);
}

// Back from the pull pane to the song that was open (or the next thing to show).
function leavePullView() {
  viewingPull = null;
  if (mix) return setUpNextOpen(true);
  if (activeEntryId && entryById(activeEntryId)) {
    setStageView('player');
    resizeAndDrawAllCanvases();
  } else if (pulls.length) {
    showPull(pulls[0]);
    return;
  } else if (library.length === 0) {
    transitionToOnboarding();
  } else {
    setStageView('empty');
  }
  renderLibrary();
}

// Take a request off the list without changing what's on screen.
function dropPull(id) {
  const p = findPull(id);
  if (!p) return;
  if (p.abortCtl) { p.abortCtl.abort(); p.abortCtl = null; }
  pulls = pulls.filter((x) => x !== p);
  if (viewingPull === id) viewingPull = null;
  if (p.toQueue) renderUpNext();
  if (p.similarKey && similarAdds.get(p.similarKey) === id) {
    similarAdds.delete(p.similarKey);
    const row = el.similarList.querySelector(`.sim-row[data-key="${CSS.escape(p.similarKey)}"]`);
    if (row) syncSimilarRow(row);
  }
  renderLibrary();
  pumpPulls();
}

function cancelPull(id) {
  const wasViewing = viewingPull === id;
  dropPull(id);
  if (wasViewing) {
    setPullProgress(0, 0);
    leavePullView();
  }
}

function setPullStatus(p, text, { problem = false, immediate = false } = {}) {
  if (!text) return;
  p.text = text;
  p.problem = problem;
  if (viewingPull === p.id) pullStatus.push(text, { problem, immediate });
  updatePullRow(p);
}

function setPullDone(p, done, total) {
  p.done = done;
  p.total = total;
  if (viewingPull === p.id) { setPullProgress(done, total); renderPullSteps(p); }
  updatePullRow(p);
}

function pumpPulls() {
  if (pulls.some((p) => p.state === 'pulling')) return;
  const next = pulls.find((p) => p.state === 'queued');
  if (next) runPull(next);
}

function pickStems(p, pick) {
  if (!findPull(p.id)) return;
  p.stemAsk = false;
  if (pick === 'audio') {
    // Start again for the song's original audio, ahead of anything else waiting.
    if (p.abortCtl) { p.abortCtl.abort(); p.abortCtl = null; }
    p.skipStems = true;
    p.state = 'queued';
    p.data = null;
    pulls = [p, ...pulls.filter((x) => x !== p)];
    setPullDone(p, 0, 0);
    setPullStatus(p, 'Getting the original audio', { immediate: true });
    renderPullActions(p);
    renderLibrary();
    pumpPulls();
  } else if (p.state === 'stems') {
    finishPull(p, p.data);
  } else {
    renderPullActions(p);
    updatePullRow(p);
  }
}

/* Named steps with real progress for a song that's loading: which step, how far, how long so far. */
const PULL_STEPS = ['Finding the song', 'Getting the audio', 'Separating the instruments', 'Almost ready'];
const STEP_OF = { identify: 0, search: 0, pull: 1, retry: 1, split: 2, prep: 3, finish: 3, done: 3 };
const STALL_MS = 180_000;  // no word from the server this long: stop and offer Try again

function setPullStep(p, step, frac = null) {
  if (step != null && step >= 0 && step !== p.step) { p.step = step; p.frac = null; }
  if (frac != null && Number.isFinite(frac)) p.frac = Math.max(0, Math.min(1, frac));
  const overall = ((p.step || 0) + (p.frac ?? 0.12)) / PULL_STEPS.length;
  setPullDone(p, Math.round(overall * 1000), 1000);
}

function pullClock(ms) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

function renderPullSteps(p) {
  let box = el.stagePull.querySelector('.pull-steps');
  if (!box) {
    box = document.createElement('div');
    box.className = 'pull-steps';
    box.setAttribute('aria-live', 'polite');
    box.innerHTML = `<ol class="pull-step-dots">${PULL_STEPS.map((n) => `<li title="${escapeHtml(n)}"></li>`).join('')}</ol><div class="pull-step-line"></div>`;
    el.pullProgress.after(box);
  }
  const show = p && viewingPull === p.id && p.state === 'pulling';
  box.hidden = !show;
  if (!show) return;
  const dots = box.querySelectorAll('li');
  dots.forEach((d, i) => { d.classList.toggle('is-done', i < p.step); d.classList.toggle('is-now', i === p.step); });
  const now = performance.now();
  const bits = [`Step ${p.step + 1} of ${PULL_STEPS.length}`, PULL_STEPS[p.step]];
  if (p.frac != null && p.frac > 0) bits.push(`${Math.round(p.frac * 100)}%`);
  bits.push(pullClock(now - p.startedAt));
  const quiet = now - p.lastEventAt;
  if (quiet > 45_000) bits.push(`waiting for the recording ${pullClock(quiet)}`);
  box.querySelector('.pull-step-line').textContent = bits.join(' · ');
}

async function runPull(p) {
  const q = p.query;
  p.state = 'pulling';
  p.stemAsked = false;
  p.problem = false;
  const abort = new AbortController();
  p.abortCtl = abort;
  const current = () => p.abortCtl === abort && pulls.includes(p);

  if (viewingPull === p.id) pullStatus.reset();
  p.startedAt = p.lastEventAt = performance.now();
  p.step = 0;
  p.frac = null;
  setPullStep(p, 0);
  renderPullActions(p);
  setPullStatus(p, p.skipStems && p.text === 'Getting the original audio' ? p.text : `Looking up “${q.slice(0, 56)}”`, { immediate: true });

  // Never spin forever: give up once the search runs past SEARCH_MAX_MS.
  let timedOut = false;
  let stalled = false;
  const cap = setTimeout(() => { timedOut = true; abort.abort(); }, SEARCH_MAX_MS);
  // Once a second: the step line's clock, and a stop when the server has gone quiet for too long.
  const ticker = setInterval(() => {
    if (!current()) { clearInterval(ticker); return; }
    renderPullSteps(p);
    if (performance.now() - p.lastEventAt > STALL_MS) { stalled = true; abort.abort(); }
  }, 1000);
  const stopTimers = () => { clearTimeout(cap); clearInterval(ticker); };

  try {
    const data = await searchSongs(q, {
      limit: 5,
      signal: abort.signal,
      skipStems: p.skipStems,
      onStatus(ev) {
        if (!current()) return;
        p.lastEventAt = performance.now();
        const pct = typeof ev.pct === 'number' ? (ev.pct > 1 ? ev.pct / 100 : ev.pct) : null;
        const counted = (ev.stage === 'progress' || ev.stage === 'pull') && ev.total > 0 ? (ev.done || 0) / ev.total : null;
        setPullStep(p, STEP_OF[ev.stage], pct ?? counted);
        // Studio stem recordings found: ask now, while the song is pulled, whether to play those or the original audio.
        if (!p.skipStems && !p.stemAsked && ev.canSkip && ev.packs) {
          p.stemAsked = true;
          p.stemAsk = true;
          setPullStatus(p, 'Studio stem recordings found. Original audio or studio stems?');
          renderPullActions(p);
        }
        if (ev.stage === 'progress') return;
        if (ev.text) setPullStatus(p, friendlyStatus(ev), { problem: Boolean(ev.problem) });
      },
    });
    stopTimers();
    if (!current()) return;
    if (timedOut || stalled) throw new Error('timeout');
    p.abortCtl = null;

    const results = Array.isArray(data?.results) ? data.results : [];
    if (!results.length && Array.isArray(data?.choices) && data.choices.length) {
      p.state = 'choose';
      p.choices = data.choices;
      setPullDone(p, 0, 0);
      setPullStatus(p, 'A few songs match that. Which one do you mean?');
      renderPullActions(p);
      pumpPulls();
      return;
    }
    if (!results.length) {
      p.state = 'error';
      setPullDone(p, 0, 0);
      const t = data?.target || {};
      const title = t.title || q;
      // The song itself was found (official release) but no audio could be pulled: say that, not "couldn't find".
      if (t.official) setPullStatus(p, `Found “${title}”${t.artist ? ` by ${t.artist}` : ''}, but couldn’t get its audio right now. Try again in a minute.`, { problem: true });
      else setPullStatus(p, `Couldn’t find “${title}”. Try adding the artist.`, { problem: true });
      renderPullActions(p);
      pumpPulls();
      return;
    }
    if (p.stemAsk) {
      // Wait for the pick without holding up the next song.
      p.state = 'stems';
      p.data = data;
      setPullStatus(p, 'Pick one to keep going');
      renderPullActions(p);
      pumpPulls();
      return;
    }
    await finishPull(p, data);
  } catch (err) {
    stopTimers();
    if (!current()) return;
    if (!timedOut && !stalled && err.name === 'AbortError') return;
    p.abortCtl = null;
    p.state = 'error';
    setPullDone(p, 0, 0);
    if (stalled) setPullStatus(p, 'The music service stopped answering, so this one was stopped. Try again in a minute.', { problem: true });
    else if (timedOut) setPullStatus(p, 'This song is taking too long to get ready. Try again in a moment.', { problem: true });
    else setPullStatus(p, err.message || 'Something went wrong finding that song.', { problem: true });
    renderPullActions(p);
    pumpPulls();
  }
}

async function finishPull(p, data) {
  const results = data.results;
  setPullDone(p, 1, 1);
  setPullStatus(p, data.cached ? 'Found it' : 'Ready');
  if (viewingPull === p.id) await pullStatus.waitTail(data.cached ? 420 : 480);
  if (!pulls.includes(p)) return;   // cancelled meanwhile
  pulls = pulls.filter((x) => x !== p);

  const best = results[0];
  const entry = {
    id: best.id,
    query: p.query,
    addedAt: Date.now(),
    target: data.target || { title: best.title, artist: best.artist },
    versions: results,
    activeIndex: 0,
    active: best,
  };

  // Deduplicate by primary result id, placing newest at top of sidebar
  library = [entry, ...library.filter((item) => item.id !== entry.id)];
  saveLibrary(library);
  landInPlaylist(p, entry);
  if (p.toQueue) {
    collections.addToQueue(entry.id);
    showToast('Added “' + entryTitle(entry) + '” to the queue');
    if (viewingPull === p.id) setStageView('queue');
  }
  const open = !p.toQueue && !mix && (viewingPull === p.id || (!p.into && !viewingPull && !activeEntryId));
  if (viewingPull === p.id) viewingPull = null;
  renderLibrary(entry.id);
  pumpPulls();
  if (open) await selectLibraryEntry(entry.id, { reveal: true });
}

function pullRowText(p) {
  if (p.stemAsk) return 'Original audio or studio stems?';
  if (p.state === 'queued') {
    const ahead = pulls.filter((x) => x.state === 'queued' || x.state === 'pulling').indexOf(p);
    return ahead <= 1 ? 'Up next' : `Queued · ${ahead} ahead`;
  }
  if (p.state === 'choose') return 'Pick which song you mean';
  if (p.state === 'pulling' && p.step != null) return `${PULL_STEPS[p.step]}${p.frac > 0 ? ` · ${Math.round(p.frac * 100)}%` : ''}`;
  return p.text || 'Loading…';
}

function updatePullRow(p) {
  if (p.toQueue) renderUpNext();
  syncSimilarFor(p);
  const row = el.songList.querySelector(`.song-item[data-pull="${p.id}"]`);
  if (!row) return;
  row.classList.toggle('is-problem', p.state === 'error');
  row.classList.toggle('needs-pick', !!p.stemAsk || p.state === 'choose');
  const sub = row.querySelector('.song-sub');
  if (sub) sub.textContent = pullRowText(p);
  const fill = row.querySelector('.song-pull-bar i');
  if (fill) {
    const pct = p.state === 'pulling' && p.total > 0 ? Math.max(4, Math.min(100, (p.done / p.total) * 100)) : 0;
    fill.style.width = `${pct.toFixed(1)}%`;
    row.classList.toggle('has-progress', pct > 0);
  }
}

function renderPullRows() {
  for (const p of pulls) {
    const row = document.createElement('div');
    row.className = 'song-item is-pending';
    row.setAttribute('role', 'listitem');
    row.dataset.pull = p.id;
    if (p.id === viewingPull) row.classList.add('is-active');
    if (p.state === 'pulling') row.classList.add('is-loading');
    if (p.fresh) { row.classList.add('is-entering'); p.fresh = false; }
    row.innerHTML = `
      <div class="song-main">
        <button type="button" class="song-select">
          <span class="song-art is-empty is-loading" aria-hidden="true"><span class="cover-icon"></span></span>
          <span class="song-text">
            <span class="song-title-row">
              <span class="pull-dot" aria-hidden="true"></span>
              <span class="song-title">${escapeHtml(p.query)}</span>
            </span>
            <span class="song-sub"></span>
          </span>
        </button>
        <button type="button" class="song-del" title="Cancel" aria-label="Cancel ${escapeHtml(p.query)}">
          <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M6 6l8 8M14 6l-8 8"/></svg>
        </button>
      </div>
      <div class="song-pull-bar" aria-hidden="true"><i></i></div>
    `;
    row.querySelector('.song-select').addEventListener('click', () => {
      if (confirmDeleteId) setConfirmDelete(null);
      el.app.classList.remove('is-sidebar-open');
      showPull(p);
    });
    row.querySelector('.song-del').addEventListener('click', (e) => {
      e.stopPropagation();
      cancelPull(p.id);
    });
    el.songList.appendChild(row);
    updatePullRow(p);
  }
}

/* ---------- Sidebar Library & Inline "Are you sure?" Delete ---------- */

function renderLibrary(newlyAddedId = null) {
  syncNowBar();
  el.libraryCount.textContent = String(library.length + pulls.length);
  queueMicrotask(flip(el.songList, '.song-item[data-id]'));
  el.songList.innerHTML = '';
  renderPullRows();

  if (!library.length) {
    if (pulls.length) return;
    const empty = document.createElement('div');
    empty.className = 'song-list-empty';
    empty.textContent = 'Songs you play show up here.';
    el.songList.appendChild(empty);
    return;
  }

  for (const item of library) {
    const active = item.active;
    const isCurrent = item.id === activeEntryId && !viewingPull;
    const isConfirming = item.id === confirmDeleteId;
    const isPlayingThis = isCurrent && tp.playing;

    const row = document.createElement('div');
    row.className = 'song-item';
    row.setAttribute('role', 'listitem');
    row.dataset.id = item.id;
    if (isCurrent) row.classList.add('is-active');
    if (isConfirming) row.classList.add('is-confirming');
    if (item.id === newlyAddedId) row.classList.add('is-entering');

    const stemCount = active.stems?.length || 0;
    const durSec = active.audio?.durationSec || active.midi?.durationSec || 0;
    const subParts = [];
    if (active.artist) subParts.push(active.artist);
    if (durSec) subParts.push(formatTime(durSec));
    if (stemCount) subParts.push(`${stemCount} stem${stemCount === 1 ? '' : 's'}`);

    row.innerHTML = `
      <div class="song-main">
        <button type="button" class="song-select">
          ${songArtHtml(item)}
          <span class="song-text">
            <span class="song-title-row">
              ${isPlayingThis ? '<span class="eq-bars" aria-hidden="true"><i></i><i></i><i></i></span>' : ''}
              <span class="song-title">${escapeHtml(active.title || item.query)}</span>
            </span>
            <span class="song-sub">${escapeHtml(subParts.join(' · '))}</span>
          </span>
        </button>
        <button type="button" class="song-more" title="More" aria-label="More for ${escapeHtml(active.title || item.query)}" aria-haspopup="menu">${ICON.more}</button>
        <button type="button" class="song-del" title="Delete song" aria-label="Delete ${escapeHtml(active.title || item.query)}">
          <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
            <path d="M4.5 6h11M8 6V4.5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1V6"/>
            <path d="M6.2 6l.7 9.4a1.2 1.2 0 0 0 1.2 1.1h3.8a1.2 1.2 0 0 0 1.2-1.1L13.8 6"/>
          </svg>
        </button>
      </div>
      <div class="song-confirm" aria-hidden="${!isConfirming}">
        <span class="confirm-prompt">Are you sure?</span>
        <div class="confirm-actions">
          <button type="button" class="confirm-cancel">Cancel</button>
          <button type="button" class="confirm-yes">Delete</button>
        </div>
      </div>
    `;

    row.querySelector('.song-select').addEventListener('click', () => {
      if (confirmDeleteId) setConfirmDelete(null);
      el.app.classList.remove('is-sidebar-open');
      playContext = null;
      // The song that's already loaded: just bring its player back (from a playlist page), don't start it over.
      if (upNextOpen()) {
        collections.addToQueue(item.id);
        showToast('Added “' + entryTitle(item) + '” to the queue');
        return;
      }
      if (item.id === activeEntryId && stageView !== 'player' && tp.ready) {
        setStageView('player');
        resizeAndDrawAllCanvases();
        renderLibrary();
        return;
      }
      selectLibraryEntry(item.id, { reveal: true });
    });

    const moreBtn = row.querySelector('.song-more');
    moreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (rowMenuFor === row) { closeRowMenu(); return; }
      openRowMenu(moreBtn, songMenuItems(item.id));
    });
    row.addEventListener('contextmenu', (e) => {
      if (row.classList.contains('is-confirming')) return;
      e.preventDefault();
      openRowMenu(moreBtn, songMenuItems(item.id), { x: e.clientX, y: e.clientY });
    });

    row.querySelector('.song-del').addEventListener('click', (e) => {
      e.stopPropagation();
      setConfirmDelete(item.id);
    });

    row.querySelector('.confirm-cancel').addEventListener('click', (e) => {
      e.stopPropagation();
      setConfirmDelete(null);
    });

    row.querySelector('.confirm-yes').addEventListener('click', (e) => {
      e.stopPropagation();
      deleteLibraryEntry(item.id, row);
    });

    wireSongArt(row, item);
    el.songList.appendChild(row);
  }
  scheduleSidebarCut();
}

/* Sidebar covers: the song's art, or a quiet note glyph while it loads or when there is none. A song with no
   cover yet asks for one (wantArt, one lookup at a time) and its row fills in when it arrives. */
const seenArt = new Set(); // covers already shown once: drawn straight away on every later re-render, no fade
function songArtHtml(entry) {
  const thumb = entryThumb(entry);
  if (!thumb) {
    const none = covers.peek(songOf(entry)) === null;
    return `<span class="song-art is-empty${none ? '' : ' is-loading'}" aria-hidden="true">${none ? ICON.note : '<span class="cover-icon"></span>'}</span>`;
  }
  const seen = seenArt.has(thumb);
  return `<span class="song-art${seen ? ' is-loaded is-instant' : ''}" aria-hidden="true">${ICON.note}`
    + `<img alt="" ${seen ? '' : 'decoding="async" loading="lazy" '}src="${escapeHtml(thumb)}"></span>`;
}
function wireSongArt(row, entry) {
  const box = row.querySelector('.song-art');
  const img = box?.querySelector('img');
  if (!img) {
    if (entry) wantArt(entry).then((art) => { if (!art && box) { box.classList.remove('is-loading'); box.innerHTML = ICON.note; } });
    return;
  }
  const done = () => { seenArt.add(img.getAttribute('src')); box.classList.add('is-loaded'); };
  if (box.classList.contains('is-instant')) return;
  if (img.complete && img.naturalWidth) { seenArt.add(img.getAttribute('src')); box.classList.add('is-loaded', 'is-instant'); }
  else {
    img.addEventListener('load', done, { once: true });
    img.addEventListener('error', () => { img.remove(); box.classList.add('is-empty'); }, { once: true });
  }
}
function paintSongArt(id, url) {
  for (const box of document.querySelectorAll(`.song-item[data-id="${CSS.escape(id)}"] .song-art`)) {
    if (box.querySelector('img')) continue;
    box.classList.remove('is-empty', 'is-loading');
    box.insertAdjacentHTML('beforeend', `<img alt="" decoding="async" src="${escapeHtml(url)}">`);
    wireSongArt(box.closest('.song-item'), null);
  }
}

function renderLibraryPlayingState() {
  for (const row of el.songList.querySelectorAll('.song-item')) {
    const id = row.dataset.id;
    const shouldPlay = id === activeEntryId && tp.playing;
    const titleRow = row.querySelector('.song-title-row');
    if (!titleRow) continue;
    const existing = titleRow.querySelector('.eq-bars');
    if (shouldPlay && !existing) {
      const bars = document.createElement('span');
      bars.className = 'eq-bars';
      bars.setAttribute('aria-hidden', 'true');
      bars.innerHTML = '<i></i><i></i><i></i>';
      titleRow.prepend(bars);
    } else if (!shouldPlay && existing) {
      existing.remove();
    }
  }
}

function setConfirmDelete(id) {
  confirmDeleteId = id;
  for (const row of el.songList.querySelectorAll('.song-item')) {
    const match = row.dataset.id === id;
    row.classList.toggle('is-confirming', match);
    const panel = row.querySelector('.song-confirm');
    if (panel) panel.setAttribute('aria-hidden', String(!match));
  }
}

function deleteLibraryEntry(id, rowEl) {
  confirmDeleteId = null;
  rowEl?.classList.remove('is-confirming');
  rowEl?.classList.add('is-removing');

  const wasActive = activeEntryId === id;
  const mixing = wasActive && !!liveMix();   // Smart Mix keeps playing it; it just leaves the library
  if (wasActive && !mixing) player.stop();

  setTimeout(() => {
    const idx = library.findIndex((item) => item.id === id);
    if (mixing && idx !== -1) guests.set(id, library[idx]);
    if (idx !== -1) library.splice(idx, 1);
    saveLibrary(library);
    collections.prune(new Set(library.map((x) => x.id)));

    if (!library.length && !pulls.length && !mix) {
      renderLibrary();
      transitionToOnboarding();
      return;
    }

    if (wasActive && !mixing) {
      activeEntryId = null;
      if (library.length) {
        const next = library[Math.min(idx, library.length - 1)];
        renderLibrary();
        selectLibraryEntry(next.id, { reveal: false });
      } else {
        renderLibrary();
        if (!pulls.length) setStageView('empty');
        else if (!viewingPull) showPull(pulls[0]);
      }
    } else {
      renderLibrary();
    }
  }, 220);
}

/* ---------- Song & Version Loading into Stem Viewer ---------- */

// stay: keep a playlist page on screen (songs started from a playlist or Up next). Resolves true once it can play.
async function selectLibraryEntry(entryId, { reveal = false, stay = false } = {}) {
  const entry = entryById(entryId);
  if (!entry) return false;

  endMix();
  activeEntryId = entry.id;
  viewingPull = null;
  renderLibrary();
  closeVersionMenu();

  const song = entry.active;
  stay = stay && (!el.stagePlaylist.hidden || upNextOpen());
  if (stay) syncNowBar();
  if (!stay) setStageView('player');

  if (reveal) {
    el.stagePlayer.classList.remove('is-revealing');
    void el.stagePlayer.offsetWidth;
    el.stagePlayer.classList.add('is-revealing');
  }

  const separated = dressPlayer(entry);

  try {
    if (song.mashup) {
      // Mashups are recipes: mix them on this device the first time they play this session.
      if (!(await ensureMashupAudio(entry))) return false;
      if (activeEntryId !== entry.id) return false;
    }
    await player.load(song, { separated });
    return activeEntryId === entry.id;
  } catch (err) {
    if (activeEntryId !== entry.id) return false;
    if (stay && (!el.stagePlaylist.hidden || upNextOpen())) {
      showToast(`Couldn’t play “${entryTitle(entry)}”. Skipped it.`);
      setTimeout(playNextFromQueue, 0);
      return false;
    }
    setStageView('pull');
    pullStatus.reset();
    setPullProgress(0, 0);
    pullStatus.push('Could not load audio for this song.', { problem: true, immediate: true });
    setPullErrorActions(true);
    return false;
  }
}

// Put a song on the now playing page: header, art, lanes, lyrics. Returns whether it plays as separate stems.
function dressPlayer(entry) {
  const song = entry.active;
  const separated = isSeparated(song);
  if (song.mashup && !artCache.has(entry.id)) artCache.set(entry.id, entry.artwork || null);
  renderTrackHeader(entry, song);
  renderVersionSelector(entry);
  buildStemRows(separated || !song.audio?.url ? song : fullSongView(song));
  renderSeparateCta(song);
  syncArtworkAndVisualizer(entry, song);

  el.timeCurrent.textContent = '0:00';
  el.timeTotal.textContent = formatTime(song.audio?.durationSec || song.midi?.durationSec || 0);
  el.resetMixBtn.hidden = true;
  const canLyrics = lyricsAllowed(song);
  el.viewSwitch.hidden = !canLyrics;
  if (!canLyrics && lyricsOn) setLyricsOn(false);
  else if (lyricsOn) showLyricsFor(entry);
  return separated;
}

/* Smart Mix moved on to another song: the now playing page follows it. The player loads the song too, silent, for
   its waveform and lyrics, and so it can carry on from the same spot when the mix stops. */
let mixLoad = null;   // that silent load, done or not
async function showMixSong(entry) {
  if (!entryById(entry.id)) guests.set(entry.id, entry);
  activeEntryId = entry.id;
  const loaded = mixLoad = player.load(entry.active, { separated: dressPlayer(entry) }).catch(() => null);
  if (liveMix()) player._mediaKeepAlive(!mix.paused);   // loading let go of it (iPhone)
  renderLibrary();
  syncTransport();
  await loaded;
  return activeEntryId === entry.id && player.ready;
}

function showHeaderArtwork(artInfo, songTitle) {
  if (!artInfo?.url) {
    el.trackArt.hidden = true;
    el.trackArt.removeAttribute('src');
    el.trackArt.classList.remove('is-loaded');
    return;
  }
  const url = artInfo.url;
  el.trackArt.alt = artInfo.album ? `${artInfo.album} cover art` : `${songTitle || 'Song'} cover art`;
  if (el.trackArt.getAttribute('src') === url && !el.trackArt.hidden) return;
  el.trackArt.classList.remove('is-loaded');
  el.trackArt.onload = () => {
    if (el.trackArt.getAttribute('src') !== url) return;
    el.trackArt.hidden = false;
    requestAnimationFrame(() => el.trackArt.classList.add('is-loaded'));
    syncNowBar();
  };
  el.trackArt.onerror = () => {
    if (el.trackArt.getAttribute('src') !== url) return;
    el.trackArt.hidden = true;
    el.trackArt.removeAttribute('src');
    el.trackArt.classList.remove('is-loaded');
  };
  el.trackArt.src = url;
}

async function syncArtworkAndVisualizer(entry, song) {
  const entryId = entry.id;
  const cached = artCache.has(entryId) ? artCache.get(entryId) : (entry.artwork || null);
  activeArt = cached;

  // Apply immediately with whatever we already know (song override > album override > default)
  const initial = loadVizConfig(entry, cached);
  applyVisualizerConfig(initial.config, { save: false, scope: initial.scope });
  showHeaderArtwork(cached, song.title || entry.query);
  vizBg.setAlbumArt(cached, null);
  syncBarPalette();

  let art = cached;
  if (!artCache.has(entryId)) {
    art = await fetchSongArtwork({
      title: song.title || entry.query,
      artist: song.artist || entry.target?.artist || '',
      durationSec: song.audio?.durationSec || 0,
    }).catch(() => undefined);
    // Couldn't ask just now: covers.js keeps trying and brings it here when it has it.
    if (art === undefined) {
      art = null;
      wantArt(entry).then((late) => { if (late && activeEntryId === entryId) syncArtworkAndVisualizer(entry, song); });
    } else artCache.set(entryId, art);
    if (art) {
      entry.artwork = {
        url: art.url,
        thumbUrl: art.thumbUrl,
        album: art.album,
        albumId: art.albumId,
        artist: art.artist,
        palette: art.palette,
      };
      saveLibrary(library);
      if (art.thumbUrl) paintSongArt(entryId, art.thumbUrl);
    }
  }

  if (activeEntryId !== entryId) return;
  activeArt = art;
  showHeaderArtwork(art, song.title || entry.query);

  // Re-resolve config now that album identity is known (picks up album-wide style if song has no override)
  const resolved = loadVizConfig(entry, art);
  applyVisualizerConfig(resolved.config, { save: false, scope: resolved.scope });
  renderTrackHeader(entry, song);

  // Load CORS-safe thumbnail image for fluid Apple Music orb/aura canvas blending
  let imgEl = null;
  if (art?.thumbUrl) {
    imgEl = await loadCorsImage(art.thumbUrl).catch(() => null);
  }
  if (activeEntryId !== entryId) return;
  vizBg.setAlbumArt(art, imgEl);
  syncBarPalette();
}

function renderTrackHeader(entry, song) {
  el.trackTitle.textContent = song.title || entry.query;
  const meta = [];
  if (song.artist) meta.push(song.artist);
  const album = activeArt?.album || entry.artwork?.album;
  if (album && album.toLowerCase() !== String(song.title || '').toLowerCase()) meta.push(album);
  if (entry.target?.year) meta.push(String(entry.target.year));
  const bpm = song.midi?.bpm || entry.target?.bpm;
  if (bpm) meta.push(`${bpm} BPM`);
  if (entry.target?.key) meta.push(entry.target.key);
  const count = song.stems?.length || 0;
  if (isSeparated(song)) {
    meta.push(`${count} stem${count === 1 ? '' : 's'}`);
    if (song.split === 'source') meta.push('Isolated MP3 stems');
    else if (song.split === 'brain') meta.push('Smart stems');
    else if (song.split === 'server' || song.split === 'client') meta.push('Split MP3 stems');
  } else {
    meta.push('Full song');
  }

  el.trackMeta.innerHTML = meta
    .map((part) => `<span>${escapeHtml(part)}</span>`)
    .join('<span class="meta-sep" aria-hidden="true">·</span>');
  syncNowBar();
  syncVersionAsk();
}

/* ---------- Versions: "Not correct version" ----------
   Marks the playing version wrong and moves to the next one the search found; when there are none left, Encore
   searches again without the wrong ones (server: search `exclude`). The new version asks "Is this the right
   version?"; Yes saves it on Encore's server as the song's preferred version (worker/encore/prefs.js), so later
   searches for the song play it first. The choice also stays in this library, so it always wins here. */
const versionRetries = new Set();   // entry ids looking for another version right now

function isRejected(entry, v) {
  const no = entry.rejected || [];
  return no.includes(v.id) || Boolean(v.audio?.sha256 && no.includes(v.audio.sha256));
}

async function notCorrectVersion(entryId) {
  const entry = entryById(entryId);
  if (!entry || versionRetries.has(entryId)) return;
  const versions = entry.versions || (entry.versions = [entry.active]);
  const wrong = entry.active;
  entry.rejected = [...new Set([...(entry.rejected || []), wrong?.id, wrong?.audio?.sha256].filter(Boolean))];
  entry.askVersion = false;
  saveLibrary(library);
  let idx = versions.findIndex((v) => v !== wrong && !isRejected(entry, v));
  if (idx < 0) {
    versionRetries.add(entryId);
    syncVersionAsk();
    showToast(`Looking for another version of “${entryTitle(entry)}”`);
    try {
      const exclude = [...new Set([...entry.rejected, ...versions.flatMap((v) => [v.id, v.audio?.sha256])].filter(Boolean))].slice(-24);
      const data = await searchSongs(entry.query, { exclude, limit: 5 });
      const fresh = (data.results || []).filter((r) => !versions.some((v) => v.id === r.id) && !isRejected(entry, r));
      if (!entryById(entryId)) return;
      if (!fresh.length) {
        showToast(`Couldn’t find another version of “${entryTitle(entry)}”`);
        return;
      }
      versions.push(...fresh);
      idx = versions.indexOf(fresh[0]);
    } catch (err) {
      showToast(err.message || `Couldn’t look for another version of “${entryTitle(entry)}”`);
      return;
    } finally {
      versionRetries.delete(entryId);
      syncVersionAsk();
    }
  }
  entry.activeIndex = idx;
  entry.active = versions[idx];
  entry.askVersion = true;
  saveLibrary(library);
  const wasPlaying = activeEntryId === entryId && player.playing;
  const ok = await selectLibraryEntry(entryId, { reveal: false, stay: activeEntryId === entryId });
  if (ok && activeEntryId === entryId && (wasPlaying || stageView === 'player') && player.ready && !player.playing) await player.play();
  showToast(`Playing version ${idx + 1} of “${entryTitle(entry)}”`);
}

async function confirmVersion() {
  const entry = entryById(activeEntryId);
  if (!entry?.active) return;
  entry.askVersion = false;
  entry.confirmed = entry.active.id;
  saveLibrary(library);
  syncVersionAsk();
  try {
    const r = await preferVersion(entry.active.id);
    showToast(r.shared
      ? `Saved. Encore will play this version of “${entryTitle(entry)}” first.`
      : `Saved for you. It becomes everyone’s version once more people pick it.`);
  } catch (err) {
    showToast(err.status === 404 ? 'Saved on this device. This version is too old to share.' : 'Saved on this device. Couldn’t reach Encore’s server.');
  }
}

function syncVersionAsk() {
  const entry = entryById(activeEntryId);
  const busy = Boolean(entry && versionRetries.has(entry.id));
  el.versionAsk.hidden = !entry?.askVersion || busy;
  el.wrongVersionBtn.disabled = !entry || busy;
  el.wrongVersionBtn.hidden = Boolean(entry?.active?.mashup);
  el.wrongVersionBtn.textContent = busy ? 'Finding another version…' : 'Not correct version';
}

function renderVersionSelector(entry) {
  const versions = entry.versions || [entry.active];
  if (versions.length <= 1) {
    el.versionWrap.hidden = true;
    return;
  }

  el.versionWrap.hidden = false;
  const activeIdx = entry.activeIndex || 0;
  el.versionLabel.textContent = `Version ${activeIdx + 1} of ${versions.length}`;
  el.versionMenu.innerHTML = '';

  versions.forEach((v, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'version-opt' + (i === activeIdx ? ' is-selected' : '');
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', String(i === activeIdx));

    const dur = formatTime(v.audio?.durationSec || v.midi?.durationSec || 0);
    const stems = v.stems?.length || 0;
    const reason = v.reason ? v.reason : `${stems} stems · ${dur}`;

    btn.innerHTML = `
      <span class="version-opt-top">
        <span>Version ${i + 1}</span>
        <span>${stems} stems · ${dur}</span>
      </span>
      <span class="version-opt-meta">${escapeHtml(reason)}</span>
    `;

    btn.addEventListener('click', () => {
      if (i === entry.activeIndex) {
        closeVersionMenu();
        return;
      }
      entry.activeIndex = i;
      entry.active = versions[i];
      saveLibrary(library);
      closeVersionMenu();
      selectLibraryEntry(entry.id, { reveal: false });
    });

    el.versionMenu.appendChild(btn);
  });
}

function closeVersionMenu() {
  el.versionMenu.hidden = true;
  el.versionBtn.setAttribute('aria-expanded', 'false');
}

/* ---------- Separate on demand ---------- */

// A song is separated once the player's button was pressed (older library entries and MIDI songs count as not / n/a).
function isSeparated(song) {
  return Boolean(song?.separated) || (!song?.audio && Boolean(song?.midi));
}

// While not separated, the stem list shows one lane: the full song.
function fullSongView(song) {
  return { ...song, stems: [{ id: 'mix', role: 'mix', label: 'Full song' }] };
}

function renderSeparateCta(song) {
  const show = !isSeparated(song) && song.mode !== 'midi' && Boolean(song.audio || song.stems?.length);
  el.separateCta.hidden = !show;
  el.stemsList.hidden = show && !song.audio?.url; // stem-pack songs play their stems summed until revealed
  el.separateBtn.disabled = separating === activeEntryId;
  el.separateLabel.textContent = separating === activeEntryId ? 'Separating…' : 'Separate stems';
  if (separating !== activeEntryId) el.separateStatus.textContent = 'Vocals, drums, bass and the rest, each on its own lane.';
}

async function separateActive() {
  const entry = entryById(activeEntryId);
  if (!entry || separating || !player.ready) return;
  const song = entry.active;
  separating = entry.id;
  renderSeparateCta(song);
  const say = (text) => { if (activeEntryId === entry.id) el.separateStatus.textContent = text; };
  say('Pulling the stems apart. The song keeps playing.');
  try {
    let next = { ...song, separated: true };
    const needsSplit = song.audio?.url && !(song.stems || []).some((s) => s.url);
    if (needsSplit && song.audio.sha256) {
      let res = splitAhead.get(song.audio.sha256);
      if (!res) {
        res = await splitSong(song.audio.sha256, { onStatus: (ev) => say(friendlyStatus(ev)) }).catch(() => null);
      }
      if (res?.stems?.length) next = { ...next, mode: res.mode, split: res.split, stems: res.stems };
    }
    if (next.mode === 'mp3-split-client' || next.split === 'client') say('Separating on this device. This can take a few seconds.');
    const map = await player.buildSeparated(next);
    if (!map || activeEntryId !== entry.id) return;
    const idx = entry.activeIndex || 0;
    if (entry.versions?.[idx] === song) entry.versions[idx] = next;
    entry.active = next;
    saveLibrary(library);
    buildStemRows(next);
    player.adopt(next, map);
    for (const [id, st] of map) player.cb.onStemStatus?.(id, st.status);
    renderTrackHeader(entry, next);
    renderSeparateCta(next);
    el.stemsList.hidden = false;
    el.stemsList.classList.remove('is-revealing');
    void el.stemsList.offsetWidth;
    el.stemsList.classList.add('is-revealing');
    resizeAndDrawAllCanvases();
    syncStemMixerUI();
  } catch {
    say('Couldn’t separate this one. Try again in a moment.');
  } finally {
    if (separating === entry.id) separating = null;
    if (activeEntryId === entry.id && !isSeparated(entry.active)) {
      el.separateBtn.disabled = false;
      el.separateLabel.textContent = 'Separate stems';
    }
  }
}

/* ---------- Lyrics ---------- */

/* Lyrics for the original recording and remixes (a remix gets its own lyrics, see api.js): not for public multitracks or MIDI, and not for demos, live
   takes, covers, sped-up/slowed edits or music-video cuts, whose timing won't match the record's lyrics. */
const NOT_ORIGINAL_TAG = /\b(demo|live|cover|acoustic|unplugged|instrumental|karaoke|sped[\s-]*up|slowed|reverb|nightcore|8d|mashup|bootleg|extended|mv|m\/v|music video|official video|video)\b/i;
const NOT_ORIGINAL_ANY = /\b(music video|official video|sped[\s-]*up|slowed (?:\+|and|&) reverb|nightcore|karaoke|8d audio)\b/i;
const OK_VIDEO = /lyric|visuali[sz]er|audio/i;

function versionTags(text, dashFrom) {
  const t = String(text || '');
  const tags = [...t.matchAll(/[([]([^)\]]{1,60})[)\]]/g)].map((m) => m[1]);
  const parts = t.replace(/[([][^)\]]*[)\]]/g, '').split(/\s[-–—|]\s/);
  if (parts.length > dashFrom) { const last = parts[parts.length - 1].trim(); if (last.split(/\s+/).length <= 4) tags.push(last); }
  return tags;
}

// Which lyrics a song gets: 'original' (timed), 'remix' (its own lyrics timed, else the original's untimed),
// 'version' (demo, live, video cut…: the original's words, untimed), 'studio' (multitracks: untimed), or null (MIDI).
const REMIX_RE = /\b(remix|rmx)\b/i;
function lyricsKind(song) {
  if (!song || song.mashup || song.mode === 'midi' || (!song.audio && song.midi)) return null;
  if (song.split === 'source') return 'studio';
  const texts = [song.title, song.name];
  if (texts.some((t) => REMIX_RE.test(String(t || '')))) return 'remix';
  if (texts.some((t) => NOT_ORIGINAL_ANY.test(String(t || '')))) return 'version';
  const tags = [...versionTags(song.title, 1), ...versionTags(song.name, 2)];
  return tags.some((tag) => {
    const m = tag.match(NOT_ORIGINAL_TAG);
    return m && !(/video/i.test(m[1]) && OK_VIDEO.test(tag));
  }) ? 'version' : 'original';
}
function lyricsAllowed(song) { return lyricsKind(song) !== null; }

// The title without its version tags ("Washed (Live)" -> "Washed"), to look up the original's lyrics.
function originalTitle(title) {
  const t = String(title || '');
  const bare = t.replace(/\s*[([]([^)\]]{1,60})[)\]]/g, (m, tag) => (NOT_ORIGINAL_TAG.test(tag) || REMIX_RE.test(tag) ? '' : m))
    .replace(/\s+[-–—|]\s+[^-–—|]*\b(demo|live|remix|acoustic|unplugged|version|edit|video)\b[^-–—|]*$/i, '');
  return bare.trim() || t;
}

const UNTIMED_STUDIO = 'Lyric timing is unavailable for this song';
const UNTIMED_ORIGINAL = 'Untimed lyrics for the original version';

function setLyricsOn(on) {
  lyricsOn = on;
  setViewSwitch(on ? 0 : 1);
  el.lyricsView.hidden = !on;
  el.stemsSection.hidden = on;
  el.stagePlayer.classList.toggle('is-lyrics', on);
  const entry = entryById(activeEntryId);
  if (on) {
    if (entry) showLyricsFor(entry);
    requestAnimationFrame(() => {
      vizBg.resize();
      lyrics.relayout();
      startVizLoop();
    });
  } else {
    vizControls.setOpen(false);
    vizControls.setFullscreen(false);
    if (!npArtActive()) stopVizLoop();
    resizeAndDrawAllCanvases();
  }
}

/* ---------- View switch (Lyrics | Stems) ----------
   One pill with a glass thumb. Tap a side, drag the thumb across (it follows the finger and snaps to the nearer
   side), or use the arrow keys. --pos is 0 for Lyrics, 1 for Stems. */
function setViewSwitch(pos) {
  el.viewSwitch.style.setProperty('--pos', String(pos));
  el.lyricsBtn.setAttribute('aria-checked', String(pos === 0));
  el.stemsBtn.setAttribute('aria-checked', String(pos === 1));
  el.lyricsBtn.tabIndex = pos === 0 ? 0 : -1;
  el.stemsBtn.tabIndex = pos === 1 ? 0 : -1;
}

function pickView(lyricsView) {
  if (lyricsView !== lyricsOn) setLyricsOn(lyricsView);
  else setViewSwitch(lyricsOn ? 0 : 1);
}

function bindViewSwitch() {
  const sw = el.viewSwitch;
  let drag = null; // { id, x0, pos0, half, moved }
  let swallowClick = false;
  el.lyricsBtn.addEventListener('click', () => { if (!swallowClick) pickView(true); });
  el.stemsBtn.addEventListener('click', () => { if (!swallowClick) pickView(false); });
  sw.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      pickView(e.key === 'ArrowLeft');
      (lyricsOn ? el.lyricsBtn : el.stemsBtn).focus();
    }
  });
  sw.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    swallowClick = false;
    drag = { id: e.pointerId, x0: e.clientX, pos0: lyricsOn ? 0 : 1, half: Math.max(1, sw.clientWidth / 2), moved: false };
  });
  sw.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x0;
    if (!drag.moved) {
      if (Math.abs(dx) < 5) return;
      drag.moved = true;
      try { sw.setPointerCapture(e.pointerId); } catch {}
      sw.classList.add('is-dragging');
    }
    const pos = Math.max(0, Math.min(1, drag.pos0 + dx / drag.half));
    sw.style.setProperty('--pos', pos.toFixed(3));
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (!d.moved) return;
    swallowClick = true;           // the click after a drag is not a tap
    setTimeout(() => { swallowClick = false; }, 0);
    sw.classList.remove('is-dragging');
    const pos = Number(sw.style.getPropertyValue('--pos')) || 0;
    pickView(e.type === 'pointercancel' ? lyricsOn : pos < 0.5);
  };
  sw.addEventListener('pointerup', end);
  sw.addEventListener('pointercancel', end);
}

async function showLyricsFor(entry) {
  if (lyricsFor === entry.id && lyricsCache.has(entry.id)) {
    const timed = lyricsCache.get(entry.id);
    if (timed?.untimed) lyrics.setUntimed(timed);
    else if (timed) lyrics.set(timed); else lyrics.message('No lyrics found for this song.');
    lyrics.update(tp.time(), { instant: true });
    return;
  }
  lyricsFor = entry.id;
  const song = entry.active;
  if (lyricsCache.has(entry.id)) return showLyricsFor(entry);
  lyrics.message('Finding the lyrics…', true);
  const still = () => lyricsFor === entry.id && activeEntryId === entry.id;
  try {
    const kind = lyricsKind(song);
    const title = song.title || entry.query;
    const data = await fetchLyrics({
      // a demo, live take or video cut has no lyrics of its own here: look up the original's
      title: kind === 'version' ? originalTitle(title) : title,
      artist: song.artist || '',
      durationSec: kind === 'original' || kind === 'remix' ? (song.audio?.durationSec || player.getDuration() || 0) : 0,
    });
    if (!still()) return;
    if (!data?.found) {
      lyricsCache.set(entry.id, null);
      lyrics.message('No lyrics found for this song.');
      return;
    }
    // Studio stems, and the original's words on another version: shown, never synced to this audio.
    const banner = kind === 'studio' ? UNTIMED_STUDIO
      : kind === 'version' || (kind === 'remix' && data.forOriginal) ? UNTIMED_ORIGINAL : null;
    if (banner) {
      const untimed = { untimed: true, banner, lines: data.lines.map(({ text }) => ({ text })), note: `Lyrics from ${data.source || 'the web'}` };
      lyricsCache.set(entry.id, untimed);
      lyrics.setUntimed(untimed);
      return;
    }
    if (!syncedMatches(data, player.getDuration())) lyrics.message('Timing the lyrics to the vocals…', true);
    await waitReady(entry);
    if (!still()) return;
    let timed = await timeLyrics(data, { duration: player.getDuration(), vocals: player.vocalsBuffer(), mix: player.mixBuffer() })
      .catch(() => timeLyrics(data, { duration: player.getDuration() })); // audio analysis failed: estimate instead
    if (!still()) return;
    if (!timed) { lyricsCache.set(entry.id, null); lyrics.message('No lyrics found for this song.'); return; }
    lyricsCache.set(entry.id, timed);
    lyrics.set(timed);
    lyrics.update(tp.time(), { instant: true });
    // Unsynced: pull the real vocals in the background and re-time on them (stems stay hidden).
    if (!syncedMatches(data, player.getDuration()) && !player.vocalsBuffer() && song.audio?.sha256) {
      const res = await splitSong(song.audio.sha256).catch(() => null);
      const v = res?.stems?.find((s) => s.role === 'vocals' && s.url);
      if (!v) return;
      splitAhead.set(song.audio.sha256, res);
      const buf = await player._decodeAudioUrl(v.url).catch(() => null);
      if (!buf || !still()) return;
      timed = await timeLyrics(data, { duration: player.getDuration(), vocals: buf });
      if (!timed || !still()) return;
      lyricsCache.set(entry.id, timed);
      lyrics.set(timed);
      lyrics.update(tp.time(), { instant: true });
    }
  } catch (e) {
    if (still()) { lyricsFor = null; lyrics.message('Couldn’t load lyrics right now. Tap Lyrics to try again.', false, e?.detail || e?.message || ''); }
  }
}

// Lyric timing needs the song decoded; wait for the player to finish loading this entry.
function waitReady(entry) {
  return new Promise((resolve) => {
    const tick = () => (player.ready || activeEntryId !== entry.id ? resolve() : setTimeout(tick, 150));
    tick();
  });
}

/* ---------- Stem Rows & Mixer Controls ---------- */

function buildStemRows(song) {
  el.stemsList.innerHTML = '';
  stemRows.clear();

  const isAudioSong = Boolean(song.audio) || song.mode === 'mp3-stems' || song.mode === 'mp3-split-client' || song.mode === 'mashup';

  for (const s of (song.stems || [])) {
    const stemId = s.id || s.role || `ch${s.channel}`;
    const color = stemColor(s);
    const row = document.createElement('div');
    row.className = 'stem-row';
    row.style.setProperty('--stem-color', color);
    row.dataset.stemId = String(stemId);

    const readyLabel = s.role === 'mix' ? 'Full song' : song.mode === 'mashup' ? 'Mashup lane' : isAudioSong
      ? (s.url && s.bitrateKbps ? `${s.bitrateKbps} kbps` : (song.split === 'source' ? 'MP3 stem' : 'Split stem'))
      : `${s.notes || 0} notes`;

    row.innerHTML = `
      <div class="stem-controls">
        <div class="stem-top">
          <div class="stem-id">
            <span class="stem-dot" aria-hidden="true"></span>
            <span class="stem-name" title="${escapeHtml(s.label)}">${escapeHtml(s.label)}</span>
          </div>
          <span class="stem-status">${escapeHtml(isAudioSong ? 'Loading…' : readyLabel)}</span>
        </div>
        <div class="stem-bottom">
          <div class="stem-ms">
            <button type="button" class="ms-btn btn-mute" title="Mute ${escapeHtml(s.label)}" aria-label="Mute ${escapeHtml(s.label)}" aria-pressed="false">M</button>
            <button type="button" class="ms-btn btn-solo" title="Solo ${escapeHtml(s.label)}" aria-label="Solo ${escapeHtml(s.label)}" aria-pressed="false">S</button>
          </div>
          <input type="range" class="range-slider stem-vol" min="0" max="125" value="100" title="Volume (double-click to reset)" aria-label="${escapeHtml(s.label)} volume">
        </div>
      </div>
      <div class="stem-lane" title="Click or drag to scrub">
        <canvas class="stem-canvas"></canvas>
        <div class="stem-playhead" aria-hidden="true"></div>
      </div>
    `;

    const dot = row.querySelector('.stem-dot');
    const statusEl = row.querySelector('.stem-status');
    const muteBtn = row.querySelector('.btn-mute');
    const soloBtn = row.querySelector('.btn-solo');
    const slider = row.querySelector('.stem-vol');
    const lane = row.querySelector('.stem-lane');
    const canvas = row.querySelector('.stem-canvas');
    const playhead = row.querySelector('.stem-playhead');

    updateSliderFill(slider);

    muteBtn.addEventListener('click', () => player.toggleMute(stemId));
    soloBtn.addEventListener('click', () => player.toggleSolo(stemId));

    slider.addEventListener('input', () => {
      updateSliderFill(slider);
      player.setStemVolume(stemId, Number(slider.value) / 100);
    });
    slider.addEventListener('dblclick', () => {
      slider.value = '100';
      updateSliderFill(slider);
      player.setStemVolume(stemId, 1.0);
    });

    attachScrubHandlers(lane, false);

    stemRows.set(stemId, {
      id: stemId,
      channel: s.channel,
      color,
      readyLabel,
      row,
      dot,
      statusEl,
      muteBtn,
      soloBtn,
      slider,
      lane,
      canvas,
      playhead,
    });

    el.stemsList.appendChild(row);
  }
}

function syncStemMixerUI() {
  for (const [id, ui] of stemRows) {
    const st = player.stems.get(id);
    if (!st) continue;
    const audible = player.isStemAudible(id);
    ui.row.classList.toggle('is-silenced', !audible);
    ui.muteBtn.classList.toggle('is-mute-on', st.muted);
    ui.muteBtn.setAttribute('aria-pressed', String(st.muted));
    ui.soloBtn.classList.toggle('is-solo-on', st.solo);
    ui.soloBtn.setAttribute('aria-pressed', String(st.solo));

    const pct = Math.round(st.volume * 100);
    if (Number(ui.slider.value) !== pct) {
      ui.slider.value = String(pct);
      updateSliderFill(ui.slider);
    }
  }
  el.resetMixBtn.hidden = !player.hasCustomMix();
}

/* ---------- High-DPI Canvas Rendering (Master Waveform + Per-Stem Waveforms) ---------- */

function resizeCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return null;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(rect.width * dpr);
  const h = Math.round(rect.height * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, width: rect.width, height: rect.height };
}

function drawBarsWaveform(ctx, width, height, bins, peak, progress, playedStyle, unplayedStyle, maxPadding = 10) {
  const binsCount = bins.length;
  const barGap = 2.4;
  const targetBars = Math.max(40, Math.min(binsCount, Math.floor(width / 5.4)));
  const step = binsCount / targetBars;
  const barW = Math.max(2, (width - barGap * (targetBars - 1)) / targetBars);
  const midY = height / 2;
  const maxBarH = Math.max(8, height - maxPadding);

  for (let i = 0; i < targetBars; i++) {
    const b0 = Math.floor(i * step);
    const b1 = Math.max(b0 + 1, Math.floor((i + 1) * step));
    let sum = 0;
    for (let b = b0; b < b1; b++) sum += bins[b] || 0;
    const norm = peak > 0 ? (sum / (b1 - b0)) / peak : 0;
    const barH = Math.max(2.5, Math.pow(norm, 0.85) * maxBarH);

    const x = i * (barW + barGap);
    const frac = (x + barW * 0.5) / width;
    ctx.fillStyle = frac <= progress ? playedStyle : unplayedStyle;

    const y = midY - barH / 2;
    const r = Math.min(barW / 2, barH / 2, 2);
    ctx.beginPath();
    ctx.roundRect(x, y, barW, barH, r);
    ctx.fill();
  }
}

function drawMasterCanvas() {
  const info = resizeCanvas(el.masterCanvas);
  if (!info) return;
  const { ctx, width, height } = info;
  ctx.clearRect(0, 0, width, height);

  const progress = playedPart();

  if (!player.ready) {
    ctx.fillStyle = 'rgba(237, 232, 223, 0.10)';
    ctx.fillRect(0, height / 2 - 1, width, 2);
    return;
  }

  let binsCount = 0;
  let combined = null;
  let peak = 0;

  if (player.kind === 'audio') {
    for (const [id, st] of player.stems) {
      if (!st.peaks || !player.isStemAudible(id)) continue;
      if (!combined) {
        binsCount = st.peaks.length;
        combined = new Float32Array(binsCount);
      }
      const weight = st.volume;
      for (let i = 0; i < binsCount; i++) {
        const v = combined[i] + st.peaks[i] * weight;
        combined[i] = v;
        if (v > peak) peak = v;
      }
    }
  } else if (player.midi) {
    binsCount = player.midi.binsCount;
    combined = new Float32Array(binsCount);
    for (const [id, st] of player.stems) {
      const chData = player.midi.byChannel.get(st.channel);
      if (!chData || !player.isStemAudible(id)) continue;
      for (let i = 0; i < binsCount; i++) {
        const v = combined[i] + chData.bins[i] * st.volume;
        combined[i] = v;
        if (v > peak) peak = v;
      }
    }
  }

  if (!combined) {
    ctx.fillStyle = 'rgba(237, 232, 223, 0.10)';
    ctx.fillRect(0, height / 2 - 1, width, 2);
    return;
  }

  drawBarsWaveform(
    ctx, width, height, combined, peak, progress,
    'rgba(237, 232, 223, 0.88)',
    'rgba(237, 232, 223, 0.19)',
    10,
  );
}

function drawStemCanvas(ui) {
  const info = resizeCanvas(ui.canvas);
  if (!info) return;
  const { ctx, width, height } = info;
  ctx.clearRect(0, 0, width, height);

  const progress = playedPart();

  // Subtle horizontal center guide
  ctx.fillStyle = 'rgba(255, 249, 238, 0.04)';
  ctx.fillRect(0, Math.round(height / 2), width, 1);

  if (player.kind === 'audio') {
    const st = player.stems.get(ui.id);
    if (!st?.peaks) return;
    let peak = 0;
    for (let i = 0; i < st.peaks.length; i++) if (st.peaks[i] > peak) peak = st.peaks[i];
    if (peak <= 0) return;

    const barGap = 2.2;
    const targetBars = Math.max(48, Math.min(st.peaks.length, Math.floor(width / 5.2)));
    const step = st.peaks.length / targetBars;
    const barW = Math.max(2, (width - barGap * (targetBars - 1)) / targetBars);
    const midY = height / 2;
    const maxBarH = Math.max(10, height - 16);

    ctx.fillStyle = ui.color;
    for (let i = 0; i < targetBars; i++) {
      const b0 = Math.floor(i * step);
      const b1 = Math.max(b0 + 1, Math.floor((i + 1) * step));
      let sum = 0;
      for (let b = b0; b < b1; b++) sum += st.peaks[b] || 0;
      const norm = (sum / (b1 - b0)) / peak;
      const barH = Math.max(2.5, Math.pow(norm, 0.88) * maxBarH);
      const x = i * (barW + barGap);
      const passed = (x + barW * 0.5) / width <= progress;

      ctx.globalAlpha = passed ? 0.86 : 0.30;
      const y = midY - barH / 2;
      const r = Math.min(barW / 2, barH / 2, 1.8);
      ctx.beginPath();
      ctx.roundRect(x, y, barW, barH, r);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    return;
  }

  // Legacy MIDI piano-roll rendering
  const midi = player.midi;
  if (!midi) return;
  const chData = midi.byChannel.get(ui.channel);
  if (!chData || !chData.notes.length) return;

  const dur = player.getDuration();
  const playX = progress * width;
  const padY = 9;
  const spanY = Math.max(12, height - padY * 2);
  const pitchSpan = Math.max(6, chData.hi - chData.lo);
  const noteH = Math.max(3, Math.min(5, spanY / Math.min(14, pitchSpan + 2)));

  ctx.fillStyle = ui.color;
  for (const n of chData.notes) {
    const x = (n.start / dur) * width;
    const w = Math.max(2.5, (n.duration / dur) * width);
    const normPitch = chData.hi === chData.lo ? 0.5 : (n.note - chData.lo) / pitchSpan;
    const y = padY + (1 - normPitch) * (spanY - noteH);

    const passed = x <= playX;
    ctx.globalAlpha = passed ? (0.58 + n.velocity * 0.40) : (0.28 + n.velocity * 0.28);
    ctx.beginPath();
    ctx.roundRect(x, y, w, noteH, Math.min(noteH / 2, w / 2, 1.8));
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function resizeAndDrawAllCanvases() {
  drawMasterCanvas();
  for (const ui of stemRows.values()) drawStemCanvas(ui);
  updatePlayheadPositions();
}

// Where the playhead is, 0 to 1: under the finger while scrubbing a mix (it moves when you let go), else the song.
let scrubTo = null;   // seconds
function playedPart() {
  const dur = tp.duration();
  return dur > 0 ? Math.max(0, Math.min(1, (scrubTo ?? tp.time()) / dur)) : 0;
}

function updatePlayheadPositions() {
  const frac = playedPart();
  const cur = frac * tp.duration();

  el.timeCurrent.textContent = formatTime(cur);
  el.masterScrubber.setAttribute('aria-valuenow', String(Math.round(frac * 100)));
  if (!el.npBar.hidden) setBarProgress();

  const mW = el.masterScrubber.clientWidth;
  el.masterPlayhead.style.transform = `translate3d(${(frac * mW).toFixed(2)}px, 0, 0)`;

  for (const ui of stemRows.values()) {
    const lW = ui.lane.clientWidth;
    ui.playhead.style.transform = `translate3d(${(frac * lW).toFixed(2)}px, 0, 0)`;

    const act = player.getStemActivity(ui.id);
    if (act > 0.02) {
      ui.dot.style.opacity = String((0.72 + act * 0.28).toFixed(2));
      ui.dot.style.transform = `scale(${(1 + act * 0.32).toFixed(2)})`;
      ui.dot.style.boxShadow = `0 0 ${(act * 10).toFixed(1)}px ${ui.color}`;
    } else {
      ui.dot.style.opacity = '';
      ui.dot.style.transform = '';
      ui.dot.style.boxShadow = '';
    }
  }
}

let lastCanvasPaint = 0;
let lastLitePaint = 0;
function updatePlayheadsAndCanvases(forceCanvases = true) {
  updatePlayheadPositions();
  if (forceCanvases) {
    drawMasterCanvas();
    for (const ui of stemRows.values()) drawStemCanvas(ui);
  }
}

function startFrameLoop() {
  if (rafId !== null) return;
  const step = (ts) => {
    if (!tp.playing) {
      rafId = null;
      return;
    }
    if (isLite() && ts - lastLitePaint < 31) { rafId = requestAnimationFrame(step); return; } // light mode: ~30 fps
    lastLitePaint = ts;
    updatePlayheadPositions();
    if (lyricsOn) lyrics.update(tp.time());
    // Repaint played/unplayed fill on canvases at ~18fps (super light on Chromebooks; playhead stays 60fps!)
    if (ts - lastCanvasPaint >= 55) {
      lastCanvasPaint = ts;
      drawMasterCanvas();
      for (const ui of stemRows.values()) drawStemCanvas(ui);
    }
    rafId = requestAnimationFrame(step);
  };
  rafId = requestAnimationFrame(step);
}

function stopFrameLoop() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

/* ---------- Scrubbing Interaction (Master + Stem Lanes) ---------- */

function attachScrubHandlers(targetEl, showHoverTooltip) {
  const timeFromEvent = (e) => {
    const rect = targetEl.getBoundingClientRect();
    const frac = rect.width > 0 ? Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) : 0;
    return { frac, sec: frac * tp.duration(), x: frac * rect.width };
  };

  targetEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !tp.ready) return;
    isScrubbing = true;
    targetEl.setPointerCapture(e.pointerId);
    const { sec } = timeFromEvent(e);
    if (liveMix()) scrubTo = sec; else player.seek(sec);
    updatePlayheadsAndCanvases(true);
  });

  targetEl.addEventListener('pointermove', (e) => {
    if (!tp.ready) return;
    const { sec, x } = timeFromEvent(e);
    if (showHoverTooltip) {
      el.scrubberHover.classList.add('is-visible');
      el.scrubberHover.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0)`;
      el.scrubberTip.textContent = formatTime(sec);
    }
    if (isScrubbing && targetEl.hasPointerCapture(e.pointerId)) {
      if (scrubTo !== null) scrubTo = sec; else player.seek(sec);
      updatePlayheadsAndCanvases(true);
    }
  });

  const endScrub = (e) => {
    if (isScrubbing && targetEl.hasPointerCapture(e.pointerId)) {
      targetEl.releasePointerCapture(e.pointerId);
      isScrubbing = false;
      const to = scrubTo;
      scrubTo = null;
      if (to !== null && e.type === 'pointerup') tp.seek(to);
    }
  };
  targetEl.addEventListener('pointerup', endScrub);
  targetEl.addEventListener('pointercancel', endScrub);

  if (showHoverTooltip) {
    targetEl.addEventListener('pointerleave', () => {
      el.scrubberHover.classList.remove('is-visible');
    });
  }
}

/* ---------- Event Wiring ---------- */

/* ---------- Up Next & Playlists ----------
   State lives in collections.js (localStorage). Songs come from the library; a playlist or the queue only lists ids.
   Up Next: songs play one after another when the current one ends (loop off). Playlists: a page in the right pane,
   drag to reorder, and Similar songs underneath (similar.js), each added with one tap. */

const collections = new Collections();
let viewingPlaylist = null;  // playlist id shown in the right pane
let playContext = null;      // playlist the current song was started from (for its Play / Pause button)
let plDeleteArmed = 0;
const enteringSongs = new Set();   // playlist song ids to animate in on the next render
const similarStatus = new PullStatusDisplay(el.similarStatus);

// Songs Smart Mix found that aren't in the library (yet): playable and shown like any other until the page closes.
const guests = new Map();
const inLibrary = (e) => !!e && library.some((x) => x.id === e.id ||
  (e.active?.audio?.sha256 && x.active?.audio?.sha256 === e.active.audio.sha256));
const entryById = (id) => library.find((x) => x.id === id) || guests.get(id) || null;
const entryTitle = (e) => e?.active?.title || e?.target?.title || e?.query || 'Song';
const entryArtist = (e) => e?.active?.artist || e?.target?.artist || '';
const entryDur = (e) => e?.active?.audio?.durationSec || e?.active?.midi?.durationSec || 0;
const entryThumb = (e) => e?.artwork?.thumbUrl || '';
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function longTime(sec) {
  const m = Math.round(sec / 60);
  if (m < 60) return `${Math.max(1, m)} min`;
  return `${Math.floor(m / 60)} hr ${m % 60} min`;
}

const ICON = {
  more: '<svg viewBox="0 0 20 20" width="15" height="15" fill="currentColor" aria-hidden="true"><circle cx="4.8" cy="10" r="1.45"/><circle cx="10" cy="10" r="1.45"/><circle cx="15.2" cy="10" r="1.45"/></svg>',
  grip: '<svg viewBox="0 0 20 20" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="7.5" cy="5.5" r="1.25"/><circle cx="12.5" cy="5.5" r="1.25"/><circle cx="7.5" cy="10" r="1.25"/><circle cx="12.5" cy="10" r="1.25"/><circle cx="7.5" cy="14.5" r="1.25"/><circle cx="12.5" cy="14.5" r="1.25"/></svg>',
  x: '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8"/></svg>',
  plus: '<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M10 4.5v11M4.5 10h11"/></svg>',
  check: '<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.8 10.4l3.4 3.3 7-7.4"/></svg>',
  note: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 14.5V5l8-1.8v9.3"/><circle cx="6" cy="14.5" r="2"/><circle cx="14" cy="12.5" r="2"/></svg>',
  play: '<svg viewBox="0 0 20 20" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M6.3 4.4c0-.7.75-1.15 1.36-.8l8.6 5.1c.6.35.6 1.25 0 1.6l-8.6 5.1c-.61.35-1.36-.1-1.36-.8V4.4z"/></svg>',
  pause: '<svg viewBox="0 0 20 20" width="13" height="13" fill="currentColor" aria-hidden="true"><rect x="5.2" y="4.2" width="3.4" height="11.6" rx="1.2"/><rect x="11.4" y="4.2" width="3.4" height="11.6" rx="1.2"/></svg>',
};

function showToast(text) {
  let toast = el.app.querySelector('.queue-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'queue-toast';
    toast.setAttribute('role', 'status');
    el.app.appendChild(toast);
  }
  toast.textContent = text;
  toast.classList.remove('is-on');
  void toast.offsetWidth;
  toast.classList.add('is-on');
  clearTimeout(showToast.t);
  showToast.t = setTimeout(() => toast.classList.remove('is-on'), 2200);
}

/* Cover art: 2x2 of the first four covers, one cover, or a soft note glyph. */
function renderCover(node, entries) {
  const thumbs = entries.map(entryThumb).filter(Boolean);
  node.className = node.className.replace(/\bis-(grid|one|blank)\b/g, '').trim();
  if (thumbs.length >= 4) {
    node.classList.add('is-grid');
    node.innerHTML = thumbs.slice(0, 4).map((u) => `<img src="${escapeHtml(u)}" alt="" decoding="async" loading="lazy">`).join('');
  } else if (thumbs.length) {
    node.classList.add('is-one');
    node.innerHTML = `<img src="${escapeHtml(thumbs[0])}" alt="" decoding="async" loading="lazy">`;
  } else {
    node.classList.add('is-blank');
    node.innerHTML = ICON.note;
  }
}

/* ---------- Covers ----------
   Every square that shows a song's cover is a .cover box: a record icon with the status line's light sweeping across
   it while the cover is looked up (covers.js), then the art, or a still note when the song has none. */
const covers = new Covers();
const songOf = (e) => ({ title: entryTitle(e), artist: entryArtist(e), durationSec: entryDur(e) });

// A cover for a library song (or one Smart Mix found), kept on the entry. Resolves with it, or null.
function wantArt(entry, opts) {
  if (entry.artwork) return Promise.resolve(entry.artwork);
  return covers.want(songOf(entry), opts).then((art) => {
    if (art && !entry.artwork) {
      entry.artwork = { url: art.url, thumbUrl: art.thumbUrl, album: art.album, albumId: art.albumId, artist: art.artist, palette: art.palette };
      if (inLibrary(entry)) artArrived(entry);
    }
    return entry.artwork || null;
  });
}

function artArrived(entry) {
  saveLibrary(library);
  const url = entryThumb(entry);
  if (!url) return;
  paintSongArt(entry.id, url);
  for (const img of document.querySelectorAll(`.pl-song[data-id="${CSS.escape(entry.id)}"] .pl-thumb`)) {
    img.src = url;
    img.hidden = false;
  }
  renderPlaylistList();
  const pl = collections.get(viewingPlaylist);
  if (pl) renderCover(el.plCover, pl.songs.map(entryById).filter(Boolean));
}

/* source: an entry, a { title, artist }, or null for a song that isn't known yet (it stays loading). */
function setCover(box, source, { large = false, first = false } = {}) {
  const entry = source?.active ? source : null;
  const song = entry ? songOf(entry) : source;
  const key = song ? coverKey(song) : '?';
  const art = entry?.artwork || (song ? covers.peek(song) : undefined);
  if (!box.firstChild) box.innerHTML = '<span class="cover-icon"></span>';
  if (box.dataset.cover !== key) {
    box.dataset.cover = key;
    box.classList.remove('is-none', 'is-loading');
    if (!art) {
      box.classList.remove('is-loaded');
      for (const img of box.querySelectorAll('img')) img.remove();
    }
  }
  const show = (a) => {
    if (box.dataset.cover !== key) return;
    if (a) paintCover(box, (large && a.url) || a.thumbUrl || a.url);
    else noCover(box);
  };
  if (art !== undefined) return show(art);
  if (box.classList.contains('is-loading')) return;
  box.classList.add('is-loading');
  if (song) (entry ? wantArt(entry, { first }) : covers.want(song, { first })).then(show);
}

function noCover(box) {
  box.classList.remove('is-loading', 'is-loaded');
  box.classList.add('is-none');
}

function paintCover(box, url) {
  if (box.querySelector('img:last-of-type')?.getAttribute('src') === url) return;
  const img = document.createElement('img');
  img.alt = '';
  if (seenArt.has(url)) img.className = 'is-instant';
  const current = () => img.parentNode === box && box.querySelector('img:last-of-type') === img;
  img.addEventListener('load', () => {
    if (!current()) return;
    seenArt.add(url);
    img.classList.add('is-in');
    box.classList.remove('is-loading', 'is-none');
    box.classList.add('is-loaded');
    setTimeout(() => { while (img.previousElementSibling?.tagName === 'IMG') img.previousElementSibling.remove(); }, 400);
  }, { once: true });
  img.addEventListener('error', () => { if (!current()) return; img.remove(); if (!box.querySelector('img')) noCover(box); }, { once: true });
  img.src = url;
  box.append(img);
}

/* ---------- Playing from the queue ---------- */

async function playEntry(id, { context = null } = {}) {
  const stay = !el.stagePlaylist.hidden || upNextOpen();
  playContext = context;
  const ok = await selectLibraryEntry(id, { reveal: !stay, stay });
  if (ok && activeEntryId === id && player.ready && !player.playing) {
    await player.play();
    if (!mix && queueMode !== 'off' && activeEntryId === id) startMix();
  }
  syncPlaylistPlaying();
  renderUpNext();
}

async function playNextFromQueue() {
  if (mix) return false;
  const id = collections.takeNext((x) => Boolean(entryById(x)));
  if (!id) { syncPlaylistPlaying(); return false; }
  await playEntry(id, { context: playContext });
  return true;
}

function playFromPlaylist(pl, index) {
  const ids = pl.songs.filter((s) => entryById(s));
  if (!ids.length) return;
  const i = Math.max(0, Math.min(index, ids.length - 1));
  collections.setQueue(ids.slice(i + 1));
  playEntry(ids[i], { context: pl.id });
}

/* ---------- Song menu (⋯ on any song row, or right-click) ---------- */

let rowMenuFor = null;
// Floating things leave with motion (system.css --dur-exit), then hide. `open` flags say what the user sees.
const EXIT_MS = 170;
let rowMenuOpen = false, rowMenuHideT = 0;

function closeRowMenu(instant = false) {
  if (!rowMenuOpen) return false;
  rowMenuOpen = false;
  el.rowMenu.classList.remove('is-open');
  rowMenuFor?.classList.remove('is-menu-open');
  rowMenuFor = null;
  clearTimeout(rowMenuHideT);
  if (instant) el.rowMenu.hidden = true;
  else rowMenuHideT = setTimeout(() => { if (!rowMenuOpen) el.rowMenu.hidden = true; }, EXIT_MS);
  return true;
}

function openRowMenu(anchor, items, at = null) {
  closeRowMenu(true);
  clearTimeout(rowMenuHideT);
  el.rowMenu.innerHTML = '';
  for (const it of items) {
    if (it.sep) { el.rowMenu.appendChild(Object.assign(document.createElement('div'), { className: 'row-menu-sep' })); continue; }
    if (it.heading) {
      el.rowMenu.appendChild(Object.assign(document.createElement('div'), { className: 'row-menu-head', textContent: it.heading }));
      continue;
    }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'row-menu-item' + (it.danger ? ' is-danger' : '') + (it.done ? ' is-done' : '');
    b.setAttribute('role', 'menuitem');
    b.innerHTML = `<span>${escapeHtml(it.label)}</span>${it.done ? ICON.check : ''}`;
    if (it.done) b.disabled = true;
    b.addEventListener('click', (e) => { e.stopPropagation(); closeRowMenu(); it.action(); });
    el.rowMenu.appendChild(b);
  }
  el.rowMenu.hidden = false;
  rowMenuOpen = true;
  rowMenuFor = anchor.closest('.song-item, .pl-song') || anchor;
  rowMenuFor.classList.add('is-menu-open');
  const mw = el.rowMenu.offsetWidth, mh = el.rowMenu.offsetHeight;
  const r = at ? { left: at.x, right: at.x, top: at.y, bottom: at.y } : anchor.getBoundingClientRect();
  let x = at ? r.left : r.right - mw;
  let y = r.bottom + 6;
  if (y + mh > innerHeight - 10) y = Math.max(10, r.top - mh - 6);
  x = Math.max(10, Math.min(innerWidth - mw - 10, x));
  el.rowMenu.style.left = `${Math.round(x)}px`;
  el.rowMenu.style.top = `${Math.round(y)}px`;
  el.rowMenu.style.transformOrigin = `${y < r.top ? 'bottom' : 'top'} ${at ? 'left' : 'right'}`;
  requestAnimationFrame(() => el.rowMenu.classList.add('is-open'));
  el.rowMenu.querySelector('button')?.focus({ preventScroll: true });
}

function songMenuItems(entryId, { inPlaylist = null } = {}) {
  const e = entryById(entryId);
  const name = entryTitle(e);
  const items = [
    { label: 'Play next', action: () => { collections.playNext(entryId); showToast(`“${name}” plays next`); } },
    { label: 'Add to queue', action: () => { collections.addToQueue(entryId); showToast(`Added “${name}” to Up next`); } },
    { label: versionRetries.has(entryId) ? 'Finding another version…' : 'Not correct version', done: versionRetries.has(entryId),
      action: () => notCorrectVersion(entryId) },
  ];
  if (e?.active?.mashup) items.splice(2, 1, { label: 'Edit in DJ', action: () => openDJ({ recipe: e.active.mashup }) });
  else if (e?.active?.audio || (e?.active?.stems || []).some((s) => s.url)) items.splice(2, 0, { label: 'Mix in DJ', action: () => openDJ({ load: e }) });
  if (inPlaylist) {
    items.push({ sep: true }, { label: 'Remove from playlist', danger: true, action: () => removeFromPlaylist(inPlaylist, entryId) });
    return items;
  }
  items.push({ sep: true }, { heading: 'Add to playlist' });
  for (const pl of collections.playlists.slice(0, 8)) {
    const has = pl.songs.includes(entryId);
    items.push({ label: pl.name, done: has, action: () => addToPlaylist(pl.id, entryId) });
  }
  items.push({ label: 'New playlist', action: () => {
    const pl = collections.create('', [entryId]);
    showToast(`Added “${name}” to ${pl.name}`);
  } });
  return items;
}

function addToPlaylist(plId, entryId) {
  const pl = collections.get(plId);
  if (!pl) return;
  enteringSongs.add(entryId);
  if (collections.addSong(plId, entryId)) showToast(`Added “${entryTitle(entryById(entryId))}” to ${pl.name}`);
}

function removeFromPlaylist(plId, entryId) {
  const row = el.plSongs.querySelector(`.pl-song[data-id="${CSS.escape(entryId)}"]`);
  const go = () => collections.removeSong(plId, entryId);
  if (row && viewingPlaylist === plId) { row.classList.add('is-removing'); setTimeout(go, 200); } else go();
}

/* ---------- Queue page ---------- */
let mix = null, mixRun = 0, mixLeaving = false, queueBack = null;
const upNextOpen = () => stageView === 'queue';
const recording = (e) => e && !e.active?.mashup && (e.active?.audio?.url || e.active?.stems?.some((s) => s.url));
const queuedEntries = () => collections.queue.map(entryById).filter(recording);

function setUpNextOpen(open) {
  if (open) {
    if (upNextOpen()) return;
    queueBack = { view: stageView, playlist: viewingPlaylist };
    if (el.app.dataset.mode === 'onboarding') transitionToWorkspace();
    setStageView('queue');
    el.app.classList.remove('is-sidebar-open');
  } else if (upNextOpen()) {
    if (queueBack?.playlist && collections.get(queueBack.playlist)) return openPlaylist(queueBack.playlist);
    if (queueBack?.view === 'player' && hasNowPlaying()) return openNowPlaying();
    setStageView('empty');
  }
}

// song: the suggestion it came from ({ title, artist }), if any.
function queueSearch(query, song = null) {
  const q = query.trim();
  if (q.length < 2) return;
  const saved = library.find((e) => !rejected(e.active) && [entryTitle(e), entryTitle(e) + ' ' + entryArtist(e)].some((v) => v.toLowerCase() === q.toLowerCase()));
  if (saved) {
    collections.addToQueue(saved.id);
    showToast('Added “' + entryTitle(saved) + '” to the queue');
  } else {
    if (pulls.some((p) => p.toQueue && p.query === q && p.state !== 'error')) return;
    if (!requestSong(q, { quiet: true, skipStems: true, toQueue: true, song })) return;
    showToast('Finding “' + q + '” for the queue');
  }
  if (song) return;
  el.searchInput.value = '';
  syncSearchPillState();
  caret.sync(true);
}

/* Suggested next: always four cards. A card that's been used gives its place to a spare; the rest stay put. New ones
   are asked for when the song changes or on Refresh, and take their places only once they're here. */
const SLOTS = 4;
let picks = new Array(SLOTS).fill(null);   // { title, artist }, or null while one is being found
let spares = [];
let passed = [];                           // refreshed away: not offered again this session
let picksFor = null;                       // the song the cards were picked for
let picksAsk = null, picksTimer = 0;
const keyOf = (s) => songKey(s.title, s.artist);
const upcomingItems = () => (mix ? mix.order.slice(mix.pos + (mix.started ? (mix.landing().deck === mix.deck ? 1 : 2) : nowPlayingEntry() === mix.current()?.entry ? 1 : 0)).map((i) => mix.items[i]) : []);

function stopSuggesting() {
  picksAsk?.abort();
  picksAsk = null;
  clearTimeout(picksTimer);
}

function queueSuggestions(refresh = false) {
  const now = nowPlayingEntry();
  const seeds = [now, ...collections.queue.map(entryById)].filter(Boolean).map((e) => ({ title: entryTitle(e), artist: entryArtist(e) }));
  const taken = () => new Set([...seeds, ...upcomingItems().map((it) => songOf(it.entry)), ...pulls.map((p) => p.toQueue && p.song).filter(Boolean)].map(keyOf));
  const fill = (pool, all) => {
    const used = taken();
    const next = () => {
      while (pool.length) {
        const s = pool.shift(), k = keyOf(s);
        if (s.title && !used.has(k)) { used.add(k); return { title: s.title, artist: s.artist || '' }; }
      }
      return null;
    };
    const keep = picks.map((s) => (!all && s && !used.has(keyOf(s)) ? (used.add(keyOf(s)), s) : null));
    picks = keep.map((s) => s || next());
  };

  if (refresh) {
    passed.push(...picks.filter(Boolean));
    picks = picks.map(() => null);
    spares = [];
  }
  fill(spares, false);
  picks.forEach((s, i) => drawPick(i, s));

  const about = now ? keyOf(songOf(now)) : '';
  if (!refresh && picksAsk) { if (picksAsk.about === about) return; }
  else if (!refresh && picksFor === about && picks.every(Boolean)) return;
  stopSuggesting();
  const ask = picksAsk = new AbortController();
  ask.about = about;
  const { signal } = ask;
  const swap = picksFor !== about;
  const land = (found) => {
    if (signal.aborted) return;
    picksAsk = null;
    picksFor = about;
    spares = found.filter((s) => !passed.some((p) => keyOf(p) === keyOf(s)));
    fill(spares, swap);
    if (picks.some((s) => !s)) fill(localPicks(), false);
    picks.forEach((s, i) => drawPick(i, s));
  };
  if (!seeds.length) return land([]);
  picksTimer = setTimeout(async () => {
    const exclude = [...seeds, ...picks.filter(Boolean), ...passed.slice(-20)];
    land(await similarSongs(seeds.slice(-5), { exclude, signal, count: 10 }).catch(() => []));
  }, 450);
}

// Songs to offer when none came back: the library's and the sets', closest in style and tempo first.
function localPicks() {
  const like = nowPlayingEntry()?.target || entryById(collections.queue.at(-1))?.target;
  const genre = String(like?.genre || mix?.genre || '').toLowerCase();
  const bpm = +like?.bpm;
  const score = (s) => (genre && String(s.genre || '').toLowerCase().includes(genre) ? 20 : 0)
    - (bpm ? Math.min(30, Math.abs(bpm - (s.bpm || bpm + 15))) : 0);
  const all = [
    ...library.filter(recording).map((e) => ({ ...e.target, title: entryTitle(e), artist: entryArtist(e) })),
    ...SETS.flatMap((s) => s.tracks.map((t) => ({ ...t, genre: s.genre }))),
  ].sort((a, b) => score(b) - score(a));
  const fresh = all.filter((s) => !passed.some((p) => keyOf(p) === keyOf(s)));
  if (fresh.length < SLOTS) passed = [];
  return fresh.length < SLOTS ? all : fresh;
}

function drawPick(i, s) {
  const list = $('#queueSuggestions');
  while (list.childElementCount < SLOTS) {
    const card = document.createElement('div');
    card.className = 'sim-row';
    card.setAttribute('role', 'listitem');
    card.innerHTML = `<span class="sim-art cover" aria-hidden="true"></span>
      <span class="sim-text"><span class="sim-title"></span><span class="sim-sub"></span></span>
      <button type="button" class="sim-add">${ICON.plus}</button>`;
    const slot = list.childElementCount;
    card.querySelector('.sim-add').addEventListener('click', () => addPick(slot));
    list.append(card);
  }
  const card = list.children[i], key = s ? keyOf(s) : '';
  if (card.dataset.key === key) return;
  card.dataset.key = key;
  card.classList.toggle('is-finding', !s);
  put(card.querySelector('.sim-title'), s?.title || '');
  put(card.querySelector('.sim-sub'), s?.artist || '');
  const add = card.querySelector('.sim-add');
  add.disabled = !s;
  add.setAttribute('aria-label', s ? `Add ${s.title} to queue` : 'Finding a song');
  setCover(card.querySelector('.cover'), s);
  card.querySelector('.sim-text').animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: 'ease-out' });
}

function addPick(i) {
  const s = picks[i];
  if (!s) return;
  const have = libraryMatch(s);
  if (have) collections.addToQueue(have.id);
  else queueSearch(`${s.title} ${s.artist}`.trim(), s);
}

/* ---------- Smart Mix ---------- */

function endMix() {
  mixRun++;
  if (!mix) return;
  const old = mix;
  mix = null;
  if (old.running) old.stop();
  syncTransport();
  syncNowBar();
  updatePlayheadsAndCanvases();
}

/* Smart Mix off: the song that's playing stays, at the same spot. The player already has it loaded (showMixSong),
   so it picks up where the deck is and the mix fades out under it. */
// Off leaves the remaining set dormant. Only resume it for this recording,
// and retain descriptors rather than deck nodes, requests or timers.
let leaving, suspendedSet;
function leaveMix() {
  if (mixLeaving) return leaving;
  return leaving = transferToPlayer();
}
async function transferToPlayer() {
  const session = mix;
  if (!session || mixLeaving) return;
  if (!session.started) return endMix();   // it hasn't taken over yet: whatever was playing still is
  mixLeaving = true;
  session.transferring = true;
  session.dropTransition();
  const { item, deck } = session.landing();
  renderUpNext();
  try {
    if (item.queued && !item.consumed) {
      item.consumed = true;
      collections.removeFromQueue(collections.queue.indexOf(item.entry.id));
    }
    const same = activeEntryId === item.entry.id && player.song === item.entry.active;
    if (!same) await showMixSong(item.entry);
    else if (!player.ready) await mixLoad;
    if (session !== mix) return;
    const playing = !session.paused;
    if (!player.ready) {
      rememberMode(session.mode);
      showToast('Keeping the mix playing until the player is ready.');
      return;
    }
    if (player.ready) {
      const remaining = session.order.slice(session.pos + 1).map(i => session.items[i])
        .filter(it => !it.queued && !it.discovered)
        .map(({ entry, resolve, curated }) => ({ entry, resolve, curated }));
      suspendedSet = remaining.length ? {
        remaining, entry: item.entry, genre: session.genre, name: session.name, curated: item.curated,
      } : null;
      if (playing) await player._wake();
      if (session !== mix) return;
      player.seek(deck.posAt(session.engine.ctx.currentTime + 0.025));
      if (playing) player.play();
    }
    endMix();
  } finally {
    session.transferring = false;
    mixLeaving = false;
    renderUpNext();
  }
}

const MODES = { off: 'Off', mix: 'Smart Mix', dj: 'Smart DJ' };
let queueMode = 'off', selection = 0;
try {
  const saved = localStorage.getItem('encore_queue_mode');
  if (Object.hasOwn(MODES, saved)) queueMode = saved;
} catch {}
const automatic = () => queueMode === 'dj' ? 'dj' : 'mix';
function rememberMode(mode) {
  queueMode = mode;
  try { localStorage.setItem('encore_queue_mode', mode); } catch {}
  for (const radio of document.querySelectorAll('[name=queueMode]')) radio.checked = mode === radio.value;
  put($('#setHeading'), 'Play with ' + MODES[automatic()]);
  put(el.plMixBtn, MODES[automatic()]);
}
async function selectMode(mode) {
  selection++;
  rememberMode(mode);
  renderUpNext();
  if (mode === 'off') { mixRun++; return leaveMix(); }
  if (mix && !mixLeaving) return mix.setMode(mode);
  if (mixLeaving) { await leaving; if (mode !== queueMode) return; }
  if (recording(entryById(activeEntryId)) || queuedEntries().length) return startMix(null, null, true);
}

async function startMix(set = null, playlist = null, preservePause = false) {
  player.unlock();
  const ticket = ++selection;
  rememberMode(automatic());
  if (mixLeaving) await leaving;
  if (ticket !== selection) return;
  await leaveMix();   // a mix that's on hands its song to the player, which plays until the new one takes over
  if (ticket !== selection) return;
  endMix();
  if (set || playlist) setUpNextOpen(true);
  const run = mixRun;
  const queued = queuedEntries().map((entry) => ({ entry, queued: true }));
  const current = entryById(activeEntryId);
  const resume = !set && !playlist && current && current === suspendedSet?.entry ? suspendedSet : null;
  suspendedSet = null;
  let items;
  if (set) items = setItems(set, library);
  else if (playlist) items = playlist.songs.map(entryById).filter(recording).map((entry) => ({ entry }));
  else {
    items = queued;
    // The song that's on, playing or paused part-way, stays on.
    if (recording(current) && (resume || player.playing || player.getCurrentTime() > 0 || !items.length || preservePause)) {
      items = [{ entry: current, curated: resume?.curated }, ...items.filter(it => it.entry !== current)];
    }
    if (resume) {
      items.push(...resume.remaining.filter(it => !it.entry.id || !items.some(i => i.entry.id === it.entry.id)));
    }
  }
  if (!items.length) return showToast('Search for a song or choose a mix below.');
  try {
    const { QueueMix } = await import('./queue-mix.js');
    if (run !== mixRun || ticket !== selection) return;
    playContext = null;
    const session = mix = new QueueMix(player, items, set?.genre || resume?.genre, (id) => {
      const index = collections.queue.indexOf(id);
      if (index >= 0) collections.removeFromQueue(index);
    }, queueMode, preservePause && !player.playing && items[0].entry === current);
    session.name = set?.name || playlist?.name || resume?.name;
    session.addEventListener('change', () => {
      if (session !== mix) return;
      if (!session.running) {
        if (session.status) showToast(session.status);
        endMix();
        return;
      }
      const now = session.started && !mixLeaving && session.landing().item?.entry;
      if (now && (now.id !== activeEntryId || player.song !== now.active)) showMixSong(now);
      syncTransport();
      syncNowBar();
    });
    const started = session.start();
    session.findAll();
    await started;
    if (session === mix && (set || playlist)) session.updateQueue(queuedEntries());
  } catch (err) {
    if (run === mixRun) { endMix(); showToast(err.message || 'Couldn’t start ' + MODES[queueMode] + '.'); }
  }
}

/* ---------- The queue page's list ----------
   One list: songs you queued, songs being searched for, then what Smart Mix has lined up. Rows are kept and updated
   in place, never rebuilt, so covers don't reload and only what changed moves. */
const MIX_TAG = { waiting: 'Waiting', finding: 'Finding', missing: 'Not found' };

function queueRows() {
  const rows = collections.queue.filter((id) => entryById(id)).map((id) => {
    const e = entryById(id);
    return { id: `q:${id}`, kind: 'queued', cover: e, title: entryTitle(e), sub: entryArtist(e), x: `Remove ${entryTitle(e)} from Up next`,
      open: () => playQueued(id), drop: (row) => {
        row.classList.add('is-removing');
        setTimeout(() => collections.removeFromQueue(collections.queue.indexOf(id)), 180);
      } };
  });
  for (const p of pulls) {
    if (!p.toQueue) continue;
    rows.push({ id: p.id, kind: p.state === 'error' ? 'problem' : 'search', cover: p.song, still: p.state === 'error', title: p.song?.title || p.query, sub: pullRowText(p),
      x: 'Cancel search', open: () => showPull(p), drop: () => cancelPull(p.id) });
  }
  if (!mix || mixLeaving) return rows;
  const lined = upcomingItems();
  for (const it of lined) {
    if (it.queued) continue;
    const removable = it !== mix.current() && (!mix.engine.transition || it !== mix.upcoming());
    rows.push({ id: `m:${it.i}`, x: removable && 'Remove ' + entryTitle(it.entry),
      drop: () => mix?.removeFuture(it), kind: it.state === 'missing' ? 'mix is-missing' : 'mix', cover: it.entry, title: entryTitle(it.entry), sub: entryArtist(it.entry), tag: MIX_TAG[it.state] || MODES[queueMode] });
  }
  if (!lined.length && mix.started) {
    const looking = !!mix.next || mix.retryAt != null || !!mix.engine.transition;
    rows.push({ id: 'm:next', kind: 'mix', cover: null, still: !looking, title: looking ? 'Finding the next song' : 'Nothing lined up', sub: looking ? 'Something that mixes well with this one' : 'Search above to add a song', tag: MODES[queueMode] });
  }
  return rows;
}

function playQueued(id) {
  if (mix) {
    collections.playNext(id);
    mix.playRequested(id);
    return;
  }
  const ids = collections.queue.filter((x) => entryById(x));
  collections.setQueue(ids.slice(ids.indexOf(id) + 1));
  playEntry(id, { context: playContext });
}

function makeQueueRow() {
  const row = document.createElement('div');
  row.setAttribute('role', 'listitem');
  row.innerHTML = `<span class="upnext-grip" data-grip title="Drag to reorder">${ICON.grip}</span>
    <button type="button" class="upnext-main" data-focus><span class="cover" aria-hidden="true"></span>
      <span class="upnext-text"><span class="upnext-song-title"></span><span class="upnext-song-sub"></span></span></button>
    <span class="upnext-kicker"></span>
    <button type="button" class="upnext-x">${ICON.x}</button>`;
  row.querySelector('.upnext-main').addEventListener('click', () => row.item.open?.());
  row.querySelector('.upnext-x').addEventListener('click', () => row.item.drop?.(row));
  return row;
}

function drawQueueRow(row, item) {
  row.item = item;
  const cls = `upnext-row is-${item.kind}${row.classList.contains('is-removing') ? ' is-removing' : ''}`;
  if (row.className !== cls) row.className = cls;
  const main = row.querySelector('.upnext-main');
  main.disabled = !item.open;
  main.title = item.kind === 'queued' ? 'Play now' : '';
  put(row.querySelector('.upnext-song-title'), item.title);
  put(row.querySelector('.upnext-song-sub'), item.sub);
  put(row.querySelector('.upnext-kicker'), item.tag || '');
  row.querySelector('.upnext-x').hidden = !item.x;
  if (item.x) row.querySelector('.upnext-x').setAttribute('aria-label', item.x);
  const cover = row.querySelector('.cover');
  if (item.still && !item.cover) { if (!cover.firstChild) setCover(cover, null); noCover(cover); }
  else setCover(cover, item.cover);
}

function renderUpNext() {
  const ids = collections.queue.filter((id) => entryById(id));
  if (el.upNextCount.textContent !== String(ids.length)) el.upNextCount.textContent = String(ids.length);
  el.upNextCount.hidden = !ids.length;
  if (el.upNextPanel.hidden) return;
  const list = el.upNextList;
  if (list.classList.contains('is-sorting')) return;
  const on = !!mix && !mixLeaving;

  // Where everything is now; what moved because of this update glides from there.
  const page = list.closest('.pl-page');
  const first = !list.childElementCount;
  const settle = [flip(list, '.upnext-row'), flip(page, 'section[data-id]')];

  el.upNextClear.hidden = !ids.length;
  const label = MODES[queueMode];
  const help = { off: 'Play your queue in order, then stop.', mix: 'Blend songs and continue with similar music.',
    dj: 'Mix live with stems and loops when the songs fit.' };
  put($('#mixStatus'), !on ? help[queueMode]
    : mix.engine.transition ? label + ' · Mixing into ' + entryTitle(mix.upcoming()?.entry)
      : mix.status || (mix.started ? (mix.name || label) + ' · Songs you add play first' : 'Starting ' + (mix.name || label)));

  const now = nowPlayingEntry(), card = $('#upNextNow');
  card.hidden = !now;
  if (now) {
    put(card.querySelector('.upnext-kicker'), mix && !mix.started && !player.playing ? 'Starting' : tp.playing ? 'Now playing' : 'Current song');
    put(card.querySelector('.upnext-song-title'), entryTitle(now));
    put(card.querySelector('.upnext-song-sub'), entryArtist(now));
    setCover(card.querySelector('.cover'), now, { first: true });
  }

  const rows = queueRows();
  const have = new Map([...list.children].map((n) => [n.dataset.id, n]));
  const want = new Set(rows.length ? rows.map((x) => x.id) : ['empty']);
  for (const [id, n] of have) if (!want.has(id)) { n.remove(); have.delete(id); }
  let at = list.firstElementChild;
  const place = (n) => { if (n === at) at = at.nextElementSibling; else list.insertBefore(n, at); };
  for (const item of rows) {
    const row = have.get(item.id) || makeQueueRow();
    row.dataset.id = item.id;
    drawQueueRow(row, item);
    place(row);
  }
  if (!rows.length && !have.has('empty')) {
    list.append(Object.assign(document.createElement('p'), { className: 'upnext-empty', textContent: 'Search above or tap a suggestion to add your next song.' }));
    list.lastElementChild.dataset.id = 'empty';
  }
  queueMicrotask(() => {
    for (const go of settle) go();
    if (first) enter(list.querySelectorAll('.upnext-row'));
  });
  queueSuggestions();
}

/* ---------- Playlists: sidebar ---------- */

function renderPlaylistList() {
  const list = el.playlistList;
  list.innerHTML = '';
  scheduleSidebarCut();
  if (!collections.playlists.length) {
    list.appendChild(Object.assign(document.createElement('p'), { className: 'pl-list-empty', textContent: 'Make a playlist with +' }));
    return;
  }
  for (const pl of collections.playlists) {
    const entries = pl.songs.map(entryById).filter(Boolean);
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'pl-row' + (viewingPlaylist === pl.id ? ' is-active' : '') + (pl.fresh ? ' is-entering' : '');
    pl.fresh = false;
    row.setAttribute('role', 'listitem');
    row.dataset.pl = pl.id;
    row.innerHTML = `<span class="pl-cover pl-cover-sm" aria-hidden="true"></span>
      <span class="pl-row-text"><span class="pl-row-name">${escapeHtml(pl.name)}</span>
      <span class="pl-row-sub">${entries.length ? plural(entries.length, 'song') : 'Empty'}</span></span>`;
    renderCover(row.querySelector('.pl-cover'), entries);
    row.addEventListener('click', () => openPlaylist(pl.id));
    list.appendChild(row);
  }
}

/* ---------- Playlists: page ---------- */

// back: returning from the now playing page, so the page comes back as it was left (no reveal, same scroll).
function openPlaylist(id, { rename = false, back = null } = {}) {
  const pl = collections.get(id);
  if (!pl) return;
  if (confirmDeleteId) setConfirmDelete(null);
  closeRowMenu();
  el.app.classList.remove('is-sidebar-open');
  const same = viewingPlaylist === id && !el.stagePlaylist.hidden;
  setStageView('playlist');
  viewingPlaylist = id;
  plDeleteArmed = 0;
  el.plDeleteBtn.classList.remove('is-armed');
  el.plDeleteBtn.textContent = 'Delete';
  if (!same && !back) {
    el.stagePlaylist.classList.remove('is-revealing');
    void el.stagePlaylist.offsetWidth;
    el.stagePlaylist.classList.add('is-revealing');
    el.stagePlaylist.scrollTop = 0;
  }
  renderPlaylistPage();
  if (back) el.stagePlaylist.scrollTop = back.scroll || 0;
  renderPlaylistList();
  renderLibrary();
  if (!same) loadSimilar(pl);
  if (rename) requestAnimationFrame(() => { el.plName.focus(); el.plName.select(); });
}

function closePlaylistPage() {
  if (el.stagePlaylist.hidden) return;
  if (mix) return setUpNextOpen(true);
  if (activeEntryId && entryById(activeEntryId)) {
    setStageView('player');
    resizeAndDrawAllCanvases();
  } else if (pulls.length) {
    showPull(pulls[0]);
  } else if (!library.length) {
    setStageView('empty');
    transitionToOnboarding();
  } else {
    setStageView('empty');
  }
  renderLibrary();
}

function renderPlaylistPage() {
  const pl = collections.get(viewingPlaylist);
  if (!pl) return;
  if (document.activeElement !== el.plName) el.plName.value = pl.name;
  const entries = pl.songs.map(entryById).filter(Boolean);
  const total = entries.reduce((a, e) => a + entryDur(e), 0);
  el.plMeta.textContent = entries.length ? `${plural(entries.length, 'song')}${total ? ` · ${longTime(total)}` : ''}` : 'No songs yet';
  renderCover(el.plCover, entries);
  el.plPlayBtn.disabled = !entries.length;
  el.plQueueBtn.disabled = !entries.length;
  el.plMixBtn.disabled = entries.filter((e) => !e.active?.mashup && (e.active?.audio || (e.active?.stems || []).some((x) => x.url))).length < 2;
  el.plEmpty.hidden = entries.length > 0;
  syncPlaylistPlaying();

  if (el.plSongs.classList.contains('is-sorting')) return;
  queueMicrotask(flip(el.plSongs, '.pl-song[data-id]'));
  el.plSongs.innerHTML = '';
  entries.forEach((e, i) => {
    const row = document.createElement('div');
    row.className = 'pl-song' + (enteringSongs.has(e.id) ? ' is-entering' : '');
    row.setAttribute('role', 'listitem');
    row.dataset.id = e.id;
    const thumb = entryThumb(e);
    row.innerHTML = `
      <span class="pl-grip" data-grip title="Drag to reorder">${ICON.grip}</span>
      <button type="button" class="pl-song-main" data-focus title="Play">
        <span class="pl-idx"><span class="pl-num">${i + 1}</span><span class="eq-bars" aria-hidden="true"><i></i><i></i><i></i></span></span>
        <img class="pl-thumb" alt="" decoding="async" loading="lazy" ${thumb ? `src="${escapeHtml(thumb)}"` : 'hidden'}>
        <span class="pl-song-text"><span class="pl-song-title">${escapeHtml(entryTitle(e))}</span>
        <span class="pl-song-sub">${escapeHtml(entryArtist(e))}</span></span>
        <span class="pl-song-dur">${entryDur(e) ? formatTime(entryDur(e)) : ''}</span>
      </button>
      <button type="button" class="pl-song-more" aria-label="More for ${escapeHtml(entryTitle(e))}">${ICON.more}</button>`;
    row.querySelector('.pl-song-main').addEventListener('click', () => {
      // The song that's on: open its player (lyrics, stems) instead of starting it over.
      if (e.id === activeEntryId && playContext === pl.id && player.ready) {
        setStageView('player');
        resizeAndDrawAllCanvases();
        renderLibrary();
        return;
      }
      playFromPlaylist(pl, i);
    });
    const more = row.querySelector('.pl-song-more');
    more.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (rowMenuFor === row) { closeRowMenu(); return; }
      openRowMenu(more, songMenuItems(e.id, { inPlaylist: pl.id }));
    });
    row.addEventListener('contextmenu', (ev) => { ev.preventDefault(); openRowMenu(more, songMenuItems(e.id, { inPlaylist: pl.id }), { x: ev.clientX, y: ev.clientY }); });
    el.plSongs.appendChild(row);
    if (!thumb) wantArt(e);
  });
  enteringSongs.clear();
  syncPlaylistPlaying();
}

// Play / Pause label and the playing row, without rebuilding the page.
function syncPlaylistPlaying() {
  if (el.stagePlaylist.hidden || !viewingPlaylist) return;
  const here = playContext === viewingPlaylist && collections.get(viewingPlaylist)?.songs.includes(activeEntryId);
  const playing = here && player.playing;
  el.plPlayBtn.innerHTML = `${playing ? ICON.pause : ICON.play}<span>${playing ? 'Pause' : here && player.ready ? 'Resume' : 'Play'}</span>`;
  for (const row of el.plSongs.querySelectorAll('.pl-song')) {
    row.classList.toggle('is-current', row.dataset.id === activeEntryId);
    row.classList.toggle('is-playing', row.dataset.id === activeEntryId && player.playing);
  }
}

/* ---------- Similar ---------- */

let similarRun = 0;
let similarAbort = null;
const similarAdds = new Map();   // song key -> pull id, while a Similar song is being fetched into a playlist

function similarSeeds(pl) {
  return pl.songs.map(entryById).filter(Boolean).map((e) => ({ title: entryTitle(e), artist: entryArtist(e) }));
}

function libraryMatch(s) {
  const k = songKey(s.title, s.artist);
  return library.find((e) => !rejected(e.active) && songKey(entryTitle(e), entryArtist(e)) === k) || null;
}

function similarRow(s, i) {
  const row = document.createElement('div');
  row.className = 'sim-row is-entering';
  row.style.animationDelay = `${Math.min(i, 8) * 70}ms`;
  row.setAttribute('role', 'listitem');
  row.dataset.key = songKey(s.title, s.artist);
  row.innerHTML = `
    <span class="sim-art">${s.thumbUrl ? `<img src="${escapeHtml(s.thumbUrl)}" alt="" decoding="async">` : ICON.note}</span>
    <span class="sim-text"><span class="sim-title">${escapeHtml(s.title)}</span>
    <span class="sim-sub">${escapeHtml(s.artist)}</span></span>
    <button type="button" class="sim-add" aria-label="Add ${escapeHtml(s.title)} to this playlist">${ICON.plus}</button>`;
  row.querySelector('.sim-add').addEventListener('click', () => addSimilar(s, row));
  row.addEventListener('click', (ev) => {
    if (ev.target.closest('.sim-add')) return;
    const pid = similarAdds.get(row.dataset.key);
    const p = pid && findPull(pid);
    if (p && (p.state === 'choose' || p.stemAsk || p.state === 'error')) showPull(p);
  });
  syncSimilarRow(row);
  return row;
}

function skeletonRow(i) {
  const row = document.createElement('div');
  row.className = 'sim-row is-skeleton';
  row.style.animationDelay = `${i * 60}ms`;
  row.innerHTML = '<span class="sim-art"></span><span class="sim-text"><span class="sk sk-a"></span><span class="sk sk-b"></span></span>';
  return row;
}

async function loadSimilar(pl, { fresh = false } = {}) {
  const run = ++similarRun;
  similarAbort?.abort();
  similarAbort = null;
  const seeds = similarSeeds(pl);
  el.similar.classList.remove('is-loading', 'is-error');
  el.similarRefresh.hidden = !seeds.length;
  if (!seeds.length) {
    similarStatus.reset();
    el.similarList.innerHTML = '';
    el.similarList.appendChild(Object.assign(document.createElement('p'), { className: 'similar-empty', textContent: 'Add a song and similar ones show up here.' }));
    return;
  }
  const sig = seedSig(seeds);
  const inPl = new Set(seeds.map((s) => songKey(s.title, s.artist)));
  const cached = (pl.similar?.songs || []).filter((s) => !inPl.has(songKey(s.title, s.artist)));
  if (!fresh && (pl.similar?.sig === sig ? cached.length : cached.length >= 3)) {
    similarStatus.reset();
    el.similarList.innerHTML = '';
    cached.forEach((s, i) => el.similarList.appendChild(similarRow(s, i)));
    return;
  }

  // Loading: Ludo-style status lines over shimmering placeholders that turn into songs one at a time.
  el.similar.classList.add('is-loading');
  el.similarList.innerHTML = '';
  const SLOTS = 6;
  for (let i = 0; i < SLOTS; i++) el.similarList.appendChild(skeletonRow(i));
  similarStatus.reset();
  similarStatus.push('Listening to your playlist', { immediate: true });
  const later = [
    setTimeout(() => run === similarRun && similarStatus.push('Finding similar songs'), 1500),
    setTimeout(() => run === similarRun && similarStatus.push('Picking the best matches'), 3600),
  ];
  const ctl = new AbortController();
  similarAbort = ctl;
  const stillHere = () => run === similarRun && viewingPlaylist === pl.id;
  try {
    const exclude = fresh ? (pl.similar?.songs || []) : [];
    const cands = await similarSongs(seeds, { exclude, count: 10, signal: ctl.signal });
    later.forEach(clearTimeout);
    if (!stillHere()) return;
    if (!cands.length) throw new Error('none');
    similarStatus.push('Checking each song');

    // Keep the ones a music catalogue knows (with their covers); show each as soon as it checks out.
    const found = [];
    const unchecked = [];
    let next = 0;
    const place = (s) => {
      const sk = el.similarList.querySelector('.sim-row.is-skeleton');
      const row = similarRow(s, 0);
      row.style.animationDelay = '0ms';
      if (sk) sk.replaceWith(row); else el.similarList.appendChild(row);
    };
    const worker = async () => {
      while (next < cands.length && found.length < SLOTS) {
        const s = cands[next++];
        const art = await fetchSongArtwork({ title: s.title, artist: s.artist }).catch(() => null);
        if (!stillHere()) return;
        if (!art || found.length >= SLOTS) { unchecked.push(s); continue; }
        const song = { title: s.title, artist: s.artist, thumbUrl: art.thumbUrl };
        found.push(song);
        place(song);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    if (!stillHere()) return;
    // The catalogue was unreachable: show the list as it came.
    if (!found.length) for (const s of unchecked.slice(0, SLOTS)) { found.push(s); place(s); }
    for (const sk of el.similarList.querySelectorAll('.sim-row.is-skeleton')) {
      sk.classList.add('is-leaving');
      setTimeout(() => sk.remove(), 260);
    }
    collections.setSimilar(pl.id, sig, found);
    el.similar.classList.remove('is-loading');
    similarStatus.reset();
  } catch (err) {
    later.forEach(clearTimeout);
    if (!stillHere() || err?.name === 'AbortError') return;
    el.similar.classList.remove('is-loading');
    el.similar.classList.add('is-error');
    for (const sk of el.similarList.querySelectorAll('.sim-row.is-skeleton')) sk.remove();
    similarStatus.push(err?.code === 'rate_limited'
      ? 'Give it a minute, then tap refresh for more'
      : err?.code === 'offline' ? 'You’re offline. Similar songs show up when you’re back.' : 'Couldn’t load similar songs right now', { problem: true, immediate: true });
  } finally {
    if (similarAbort === ctl) similarAbort = null;
  }
}

function addSimilar(s, row) {
  const pl = collections.get(viewingPlaylist);
  if (!pl) return;
  const have = libraryMatch(s);
  if (have) {
    addToPlaylist(pl.id, have.id);
    markSimilarAdded(row);
    return;
  }
  const failed = pulls.find((x) => x.similarKey === row.dataset.key && x.state === 'error');
  const p = requestSong(`${s.title} ${s.artist}`, { skipStems: true, into: pl.id, quiet: true, replace: failed?.id || null });
  if (!p) return;
  similarAdds.set(row.dataset.key, p.id);
  p.similarKey = row.dataset.key;
  syncSimilarRow(row);
}

function markSimilarAdded(row) {
  if (!row) return;
  row.classList.remove('is-adding', 'is-problem');
  row.classList.add('is-added');
  const add = row.querySelector('.sim-add');
  add.innerHTML = ICON.check;
  add.disabled = true;
  setTimeout(() => {
    row.classList.add('is-leaving');
    setTimeout(() => {
      row.remove();
      if (!el.similarList.querySelector('.sim-row')) {
        el.similarList.appendChild(Object.assign(document.createElement('p'), { className: 'similar-empty', textContent: 'All added. Tap refresh for more like these.' }));
      }
    }, 280);
  }, 900);
}

// A Similar song that's being fetched mirrors its loading state from the sidebar.
function syncSimilarRow(row) {
  const pid = similarAdds.get(row.dataset.key);
  const p = pid ? findPull(pid) : null;
  const sub = row.querySelector('.sim-sub');
  if (!sub.dataset.artist) sub.dataset.artist = sub.textContent;
  if (!p) {
    row.classList.remove('is-adding', 'is-problem');
    if (!row.classList.contains('is-added')) {
      sub.textContent = sub.dataset.artist;
      row.querySelector('.sim-add').disabled = false;
    }
    return;
  }
  row.classList.toggle('is-adding', p.state !== 'error');
  row.classList.toggle('is-problem', p.state === 'error');
  row.querySelector('.sim-add').disabled = p.state !== 'error';
  sub.textContent = p.state === 'error' ? 'Couldn’t get this one. Tap + to try again'
    : p.state === 'queued' ? 'Waiting for the song ahead' : pullRowText(p);
}

function syncSimilarFor(p) {
  if (!p?.similarKey || el.stagePlaylist.hidden) return;
  const row = el.similarList.querySelector(`.sim-row[data-key="${CSS.escape(p.similarKey)}"]`);
  if (!row) return;
  if (p.state === 'error') similarAdds.delete(p.similarKey);
  syncSimilarRow(row);
  if (p.state === 'error') {
    row.classList.add('is-problem');
    row.querySelector('.sim-sub').textContent = 'Couldn’t get this one. Tap + to try again';
  }
}

// finishPull hands a song that was asked for into a playlist here.
function landInPlaylist(p, entry) {
  if (!p.into || !collections.get(p.into)) return;
  enteringSongs.add(entry.id);
  collections.addSong(p.into, entry.id);
  if (p.similarKey) {
    similarAdds.delete(p.similarKey);
    if (viewingPlaylist === p.into) markSimilarAdded(el.similarList.querySelector(`.sim-row[data-key="${CSS.escape(p.similarKey)}"]`));
  }
}

function bindCollections() {
  collections.onChange((what) => {
    if (what !== 'queue') {
      renderPlaylistList();
      if (!el.stagePlaylist.hidden) {
        if (!collections.get(viewingPlaylist)) closePlaylistPage();
        else renderPlaylistPage();
      }
    }
    if (what !== 'playlists') {
      mix?.updateQueue(queuedEntries());
      renderUpNext();
    }
  });

  el.newPlaylistBtn.addEventListener('click', () => {
    const pl = collections.create('');
    pl.fresh = true;
    renderPlaylistList();
    openPlaylist(pl.id, { rename: true });
  });

  el.plName.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); el.plName.blur(); }
    else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      el.plName.value = collections.get(viewingPlaylist)?.name || '';
      el.plName.blur();
    }
  });
  el.plName.addEventListener('blur', () => {
    const pl = collections.get(viewingPlaylist);
    if (!pl) return;
    if (!collections.rename(pl.id, el.plName.value)) el.plName.value = pl.name;
  });

  el.plPlayBtn.addEventListener('click', () => {
    const pl = collections.get(viewingPlaylist);
    if (!pl) return;
    const here = playContext === pl.id && pl.songs.includes(activeEntryId) && player.ready;
    if (here) player.togglePlay();
    else playFromPlaylist(pl, 0);
  });
  el.plQueueBtn.addEventListener('click', () => {
    const pl = collections.get(viewingPlaylist);
    if (!pl) return;
    const ids = pl.songs.filter((s) => entryById(s) && s !== activeEntryId);
    collections.setQueue([...collections.queue.filter((x) => !ids.includes(x)), ...ids]);
    showToast(`Added ${plural(ids.length, 'song')} to Up next`);
  });
  el.plMixBtn.addEventListener('click', () => { if (viewingPlaylist) startMix(null, collections.get(viewingPlaylist)); });
  el.djBtn.addEventListener('click', () => openDJ());
  el.plDeleteBtn.addEventListener('click', () => {
    const pl = collections.get(viewingPlaylist);
    if (!pl) return;
    if (Date.now() - plDeleteArmed > 3000) {
      plDeleteArmed = Date.now();
      el.plDeleteBtn.classList.add('is-armed');
      el.plDeleteBtn.textContent = 'Delete playlist?';
      setTimeout(() => {
        if (Date.now() - plDeleteArmed >= 3000) { el.plDeleteBtn.classList.remove('is-armed'); el.plDeleteBtn.textContent = 'Delete'; }
      }, 3050);
      return;
    }
    if (playContext === pl.id) playContext = null;
    collections.remove(pl.id);
    showToast(`Deleted ${pl.name}. Its songs stay in your library.`);
  });
  el.similarRefresh.addEventListener('click', () => {
    const pl = collections.get(viewingPlaylist);
    if (!pl) return;
    el.similarRefresh.classList.remove('is-spinning');
    void el.similarRefresh.offsetWidth;
    el.similarRefresh.classList.add('is-spinning');
    loadSimilar(pl, { fresh: true });
  });

  makeSortable(el.plSongs, { rowSelector: '.pl-song', onMove: (from, to) => {
    const pl = collections.get(viewingPlaylist);
    if (!pl) return;
    const ids = pl.songs.filter((s) => entryById(s));
    collections.moveSong(pl.id, pl.songs.indexOf(ids[from]), pl.songs.indexOf(ids[to]));
  } });
  makeSortable(el.upNextList, { rowSelector: '.upnext-row.is-queued', onMove: (from, to) => {
    const ids = collections.queue.filter((x) => entryById(x));
    collections.moveInQueue(collections.queue.indexOf(ids[from]), collections.queue.indexOf(ids[to]));
  } });

  // Updates that came in while a row was being dragged show once it's let go.
  for (const t of ['pointerup', 'pointercancel']) el.upNextList.addEventListener(t, () => requestAnimationFrame(renderUpNext));

  $('#queueStart').onclick = () => setUpNextOpen(true);
  rememberMode(queueMode);
  for (const radio of document.querySelectorAll('[name=queueMode]')) {
    radio.addEventListener('change', () => { if (radio.checked) selectMode(radio.value); });
  }
  $('#queueRefresh').onclick = () => queueSuggestions(true);
  $('#queueSets').innerHTML = SETS.map((set, i) => `
    <div class="dj-set-row">
      <details><summary>${escapeHtml(set.name)} <span>${set.tracks.length} songs</span></summary>
        <ol>${set.tracks.map((t) => `<li><span class="cover"></span><span>${escapeHtml(t.title)} · ${escapeHtml(t.artist)}</span></li>`).join('')}</ol>
      </details>
      <button type="button" class="ghost-btn" data-set="${i}" aria-label="Play ${escapeHtml(set.name)}">${ICON.play} Play</button>
    </div>`).join('');
  // A set's covers are looked up the first time it's opened.
  $('#queueSets').querySelectorAll('details').forEach((d, i) => d.addEventListener('toggle', () => {
    if (d.open) d.querySelectorAll('.cover').forEach((box, k) => setCover(box, SETS[i].tracks[k]));
  }));
  $('#queueSets').onclick = (e) => {
    const button = e.target.closest('[data-set]');
    if (button) startMix(SETS[+button.dataset.set]);
  };
  el.upNextBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    closeRowMenu();
    setUpNextOpen(!upNextOpen());
  });
  el.upNextClear.addEventListener('click', (e) => {
    e.stopPropagation();
    collections.clearQueue();
  });

  document.addEventListener('pointerdown', (e) => {
    if (rowMenuOpen && !e.target.closest('#rowMenu') && !e.target.closest('.song-more, .pl-song-more')) closeRowMenu();

  });
  el.rowMenu.addEventListener('keydown', (e) => {
    const items = [...el.rowMenu.querySelectorAll('button:not(:disabled)')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
    } else if (e.key === 'Tab') closeRowMenu();
  });
  addEventListener('resize', () => closeRowMenu());
}

// Escape closes the song menu, then the Up next panel.
function closeCollectionOverlays() {
  if (closeRowMenu()) return true;
  if (upNextOpen()) { setUpNextOpen(false); return true; }
  return false;
}

/* Sidebar section labels stick to the top as the list scrolls. They have no fill of their own (so they always
   match the sidebar, plain or over artwork); instead, whatever scrolls up under the label in charge dissolves
   into it: a soft mask on just the rows (and the label it covers) that cross its lower edge. */
let sidebarCutRaf = 0;
const sidebarCut = new Set();
function scheduleSidebarCut() { if (!sidebarCutRaf) sidebarCutRaf = requestAnimationFrame(syncSidebarCut); }
function syncSidebarCut() {
  sidebarCutRaf = 0;
  const box = el.sidebarScroll;
  const top = box.getBoundingClientRect().top;
  const labels = [...box.querySelectorAll(':scope > .sidebar-section')];
  let lead = null;
  if (box.scrollTop > 1) for (const l of labels) if (l.getBoundingClientRect().top - top < 1) lead = l;
  for (const l of labels) l.classList.toggle('is-stuck', l === lead);
  const cut = lead ? lead.getBoundingClientRect().bottom : -Infinity;
  const FADE = 14;
  const reads = [];
  // The next label hands over smoothly: as it slides up into the one in charge, that one fades out of its way.
  const next = lead ? labels[labels.indexOf(lead) + 1] : null;
  for (const l of labels) {
    let o = '';
    if (l === lead && next) {
      const overlap = cut - next.getBoundingClientRect().top;
      if (overlap > 0) o = String(Math.max(0, 1 - overlap / Math.max(1, cut - top)));
    }
    l.style.opacity = o;
  }
  if (lead) {
    for (const l of labels.slice(0, labels.indexOf(lead))) reads.push(l); // labels it covers
    for (const row of box.querySelectorAll('.pl-row, .pl-list-empty, .song-item, .song-list-empty')) {
      const r = row.getBoundingClientRect();
      if (r.top >= cut) break;               // rows are in order: the rest are below the label
      if (r.bottom > top - 200) reads.push(row);
    }
  }
  const now = new Map();
  for (const n of reads) {
    const r = n.getBoundingClientRect();
    if (r.top >= cut || r.height === 0) continue;
    now.set(n, Math.min(r.height + FADE, cut - r.top));
  }
  for (const n of sidebarCut) if (!now.has(n)) { n.style.removeProperty('-webkit-mask-image'); n.style.removeProperty('mask-image'); }
  sidebarCut.clear();
  for (const [n, hide] of now) {
    const m = `linear-gradient(to bottom, transparent ${hide.toFixed(1)}px, #000 ${(hide + FADE).toFixed(1)}px)`;
    n.style.setProperty('-webkit-mask-image', m);
    n.style.setProperty('mask-image', m);
    sidebarCut.add(n);
  }
}

function bindEvents() {
  initPlayerHeader();
  // Every button dips when pressed and springs back; rows dip a touch less (motion.js, system.css).
  pressFeedback(document, 'button:not(:disabled), [role="button"]', {
    rowSelector: '.song-item, .pl-song, .upnext-row, .sim-row, .pl-row',
  });
  // Search form + Siri pill interactions
  el.searchForm.addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    el.searchInput.focus();
  });

  el.searchInput.addEventListener('input', syncSearchPillState);

  el.searchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (upNextOpen() || mix || player.playing) queueSearch(el.searchInput.value);
    else runSongSearch(el.searchInput.value);
  });

  // In onboarding blank space, clicking anywhere focuses the Siri search pill
  el.app.addEventListener('click', (e) => {
    if (el.app.dataset.mode === 'onboarding' && !e.target.closest('.search-pill')) {
      el.searchInput.focus();
      caret.sync(true);
    }
    // Dismiss open delete confirmation, version menu, or visualizer menu when clicking elsewhere
    if (confirmDeleteId && !e.target.closest('.song-item')) {
      setConfirmDelete(null);
    }
    if (!el.versionMenu.hidden && !e.target.closest('.version-wrap')) {
      closeVersionMenu();
    }
    if (vizControls.open && !e.target.closest('.viz-menu') && !e.target.closest('.viz-edit-btn')) {
      vizControls.setOpen(false);
    }
  });

  // Sidebar controls
  el.newSearchBtn.addEventListener('click', () => {
    el.app.classList.remove('is-sidebar-open');
    el.searchInput.focus();
    el.searchInput.select();
    caret.sync(true);
  });

  el.menuBtn.addEventListener('click', () => {
    if (wideScreen.matches) setSidebarCollapsed(!sidebarCollapsed);
    else el.app.classList.toggle('is-sidebar-open');
    syncMenuBtn();
  });
  // Rows' ⋯ menus are placed against the row, so they close once the list moves under them.
  el.sidebarScroll.addEventListener('scroll', () => closeRowMenu(), { passive: true });
  el.sidebarScroll.addEventListener('scroll', scheduleSidebarCut, { passive: true });
  el.sidebarScrim.addEventListener('click', () => {
    el.app.classList.remove('is-sidebar-open');
  });

  // Version dropdown
  el.versionBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const willOpen = el.versionMenu.hidden;
    el.versionMenu.hidden = !willOpen;
    el.versionBtn.setAttribute('aria-expanded', String(willOpen));
  });

  // Pull cancel button
  el.pullCancelBtn.addEventListener('click', cancelCurrentPull);

  // Transport controls
  el.playBtn.addEventListener('click', () => tp.toggle());

  el.restartBtn.addEventListener('click', () => {
    if (!tp.ready) return;
    const cur = tp.time();
    tp.seek(cur > 3 ? Math.max(0, cur - 10) : 0);
  });

  el.loopBtn.addEventListener('click', () => {
    const next = !player.loop;
    player.setLoop(next);
    el.loopBtn.setAttribute('aria-pressed', String(next));
  });

  el.rateBtn.addEventListener('click', () => {
    rateIndex = (rateIndex + 1) % RATES.length;
    const r = RATES[rateIndex];
    player.setRate(r);
    el.rateBtn.textContent = `${r}×`;
  });

  el.resetMixBtn.addEventListener('click', () => player.resetMix());
  el.separateBtn.addEventListener('click', () => separateActive());
  bindViewSwitch();

  updateSliderFill(el.masterVolSlider);
  el.masterVolSlider.addEventListener('input', () => {
    updateSliderFill(el.masterVolSlider);
    player.setMasterVolume(Number(el.masterVolSlider.value) / 100);
    mix?.engine.setMasterVolume(player.masterVolume);
  });

  // Master scrubber
  attachScrubHandlers(el.masterScrubber, true);

  // Resize observer for crisp canvas scaling
  // While the sidebar is moving the stage resizes every frame: the canvases wait and redraw once it lands.
  const ro = new ResizeObserver(() => {
    if (!el.app.classList.contains('is-sidebar-moving')) onStageResize();
  });
  ro.observe(el.stagePlayer);
  ro.observe(el.searchForm);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopVizLoop();
    else if ((lyricsOn || npArtActive()) && !el.stagePlayer.hidden) startVizLoop();
  });

  // Space is play / pause everywhere except while typing. A button or slider you clicked with the mouse doesn't
  // keep focus (so no ring lingers on it and Space can't press it again); one you reached with Tab keeps its
  // ring and Space still presses it, so the keyboard works as it should.
  let pointerFocus = false;
  // Focus rings only ever show after Tab: html.kbd-nav is set by Tab and cleared by any click or tap, and every
  // ring in Encore's CSS is gated on it. Space, arrows and the rest never bring a ring up.
  const root = document.documentElement;
  addEventListener('pointerdown', () => { pointerFocus = true; root.classList.remove('kbd-nav'); }, { capture: true, passive: true });
  addEventListener('keydown', (e) => { if (e.key === 'Tab') { pointerFocus = false; root.classList.add('kbd-nav'); } }, { capture: true });
  const typing = (n) => n && (n.isContentEditable || n.tagName === 'TEXTAREA' || n.tagName === 'SELECT'
    || (n.tagName === 'INPUT' && !['range', 'checkbox', 'radio', 'button', 'submit'].includes(n.type)));
  addEventListener('pointerup', () => {
    requestAnimationFrame(() => {
      const a = document.activeElement;
      if (!pointerFocus || !a || a === document.body || typing(a)) return;
      if (a.matches('button, input[type="range"], [role="radio"], [role="button"], [role="slider"], [tabindex]') && !a.closest('[role="menu"], #rowMenu, .version-menu')) a.blur();
    });
  }, { capture: true, passive: true });
  addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || djOpen()) return;
    const a = document.activeElement;
    if (typing(a) || e.metaKey || e.ctrlKey || e.altKey) return;
    const onControl = a && a !== document.body && a.matches('button, input, [role="radio"], [role="button"], [tabindex]');
    if (onControl && !pointerFocus) return;   // reached by keyboard: Space presses it, as usual
    if (onControl && a.closest('[role="menu"], #rowMenu, .version-menu')) return; // an open menu's item: Space picks it
    if (!tp.ready) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (onControl) a.blur();
    if (!e.repeat) tp.toggle();
  }, { capture: true });
  addEventListener('keyup', (e) => {
    const a = document.activeElement;
    if (e.code !== 'Space' || !pointerFocus || typing(a)) return;
    if (a && a.closest?.('[role="menu"], #rowMenu, .version-menu')) return; // an open menu's item: let Space pick it
    e.preventDefault();
  }, { capture: true });

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (djOpen()) return;
    const active = document.activeElement;
    const inInput = active === el.searchInput;
    const inFormControl = active && ['INPUT', 'SELECT', 'TEXTAREA'].includes(active.tagName);

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      el.searchInput.focus();
      el.searchInput.select();
      caret.sync(true);
      return;
    }

    if (e.key === 'Escape') {
      if (closeCollectionOverlays()) return;
      if (vizControls.open) { vizControls.setOpen(false); return; }
      if (vizControls.fullscreen) { vizControls.setFullscreen(false); return; }
      if (confirmDeleteId) { setConfirmDelete(null); return; }
      if (!el.versionMenu.hidden) { closeVersionMenu(); return; }
      if (el.app.classList.contains('is-sidebar-open')) { el.app.classList.remove('is-sidebar-open'); return; }
      if (inInput && el.app.dataset.mode === 'workspace') { el.searchInput.blur(); return; }
      if (!inFormControl && stageView === 'player' && hasNowPlaying()) { closeNowPlaying(); return; }
      return;
    }

    if (inInput || inFormControl) return;

    if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      el.searchInput.focus();
      caret.sync(true);
      return;
    }

    if ((e.key === 'f' || e.key === 'F') && !e.metaKey && !e.ctrlKey && !e.altKey && lyricsOn && !el.stagePlayer.hidden) {
      e.preventDefault();
      vizControls.toggleFullscreen();
      return;
    }

    const manualLyrics = lyricsOn && !el.stagePlayer.hidden && activeVizConfig?.advanceMode === 'manual';

    if (e.code === 'Space' && !el.stagePlayer.hidden && tp.ready) {
      // a control reached with Tab: Space presses it (the capture handler above took every other Space)
      if (active && active !== document.body && active.matches('button, [role="radio"], [role="button"]')) return;
      e.preventDefault();
      tp.toggle();
    } else if (manualLyrics && (e.key === 'ArrowRight' || e.key === 'ArrowDown')) {
      e.preventDefault();
      lyrics.step(1);
    } else if (manualLyrics && (e.key === 'ArrowLeft' || e.key === 'ArrowUp')) {
      e.preventDefault();
      lyrics.step(-1);
    } else if (e.key === 'ArrowLeft' && !el.stagePlayer.hidden && tp.ready) {
      e.preventDefault();
      tp.seek(Math.max(0, tp.time() - 5));
    } else if (e.key === 'ArrowRight' && !el.stagePlayer.hidden && tp.ready) {
      e.preventDefault();
      tp.seek(Math.min(tp.duration(), tp.time() + 5));
    }
  });
}

/* ---------- DJ mode ----------
   dj/view.js and dj.css load the first time DJ mode opens, so Encore pays nothing for it until then. Mashups made
   there are library entries whose song is a recipe (song.mashup); the first play each session mixes it on this
   device (dj/mashup.js render) into two lanes, beat and vocals, which the player then plays like any stems. */
let dj = null;
let djLoading = null;
const djOpen = () => Boolean(dj?.isOpen);

async function getDJ() {
  if (dj) return dj;
  djLoading ||= (async () => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = new URL('./dj/dj.css', import.meta.url).href;
    const css = new Promise((r) => { link.onload = r; link.onerror = r; });
    document.head.appendChild(link);
    const [{ createDJ }] = await Promise.all([import('./dj/view.js'), css]);
    dj = createDJ({
      mount: el.app,
      player,
      getLibrary: () => library,
      collections,
      entryTitle, entryArtist, entryThumb,
      toast: showToast,
      saveMashup: addMashupEntry,
      onOpenChange: (open) => {
        el.app.classList.toggle('is-dj', open);
        el.stage.inert = open;
        el.sidebar.inert = open || el.sidebar.inert;
        if (!open) syncSidebarInert();
      },
    });
    return dj;
  })();
  return djLoading;
}

async function openDJ(opts = {}) {
  el.djBtn.disabled = true;
  try {
    const d = await getDJ();
    // Prime the manual decks while Smart Mix is still audible. Hand off
    // only the recordings, never the planner or its generated markers.
    if (mix?.started && !opts.load && !opts.recipe) {
      const source = mix;
      source.transferring = true;
      source.dropTransition();
      const decks = [source.deck];
      if (source.next?.ok) decks.push(source.next.deck);
      const [a] = d.engine.decks;
      await Promise.all(decks.map(async (from, i) => {
        const deck = d.engine.decks[i];
        deck.resetControls();
        deck.tempo = 1;
        deck.sync = false;
        await deck.load({ ...from.track, planIn: null, planOut: null });
      }));
      if (source !== mix || source.deck !== decks[0]) return;
      d.engine.setXfade(0);
      d.engine.setMaster(a.id);
      if (source.paused) a.seek(source.deck.pos());
      else {
        const at = d.engine.ctx.currentTime + d.engine.lead;
        a.play({ at, input: source.deck.posAt(at) });
        await new Promise(resolve => d.engine.at(at, resolve));
        if (source !== mix) { a.stop(); return; }
      }
    }
    endMix();
    if (player.playing) player.pause();
    await d.open(opts);
  } catch (err) {
    showToast('DJ mode couldn’t start in this browser.');
    console.error(err);
  } finally {
    if (mix) mix.transferring = false;
    el.djBtn.disabled = false;
  }
}

function addMashupEntry(recipe) {
  const id = `mashup-${Date.now().toString(36)}`;
  const beat = library.find((x) => x.id === recipe.beat.entryId);
  const lane = (k, role, label) => ({ id: k, role, label, url: `encore-mashup:${id}/${k}` });
  const song = {
    id, title: recipe.name, artist: [recipe.vocals.artist, recipe.beat.artist].filter(Boolean).join(' × ') || 'Mashup',
    separated: true, mashup: recipe, mode: 'mashup',
    stems: [lane('beat', 'other', `Beat · ${recipe.beat.title}`), lane('vocals', 'vocals', `Vocals · ${recipe.vocals.title}`)],
  };
  const entry = { id, query: recipe.name, addedAt: Date.now(), target: { title: recipe.name, artist: song.artist }, versions: [song], activeIndex: 0, active: song, artwork: beat?.artwork || null };
  library = [entry, ...library];
  saveLibrary(library);
  el.app.dataset.mode = 'workspace';
  renderLibrary(entry.id);
  return entry;
}

const mashupRenders = new Map(); // entry id → Promise<boolean>
function ensureMashupAudio(entry) {
  const song = entry.active;
  const urls = song.stems.map((s) => s.url);
  if (urls.every((u) => player.audioBufferCache.has(u))) return Promise.resolve(true);
  if (mashupRenders.has(entry.id)) return mashupRenders.get(entry.id);
  const say = (t) => { if (activeEntryId === entry.id) el.trackMeta.textContent = t; };
  const job = (async () => {
    const r = song.mashup;
    const beatE = library.find((x) => x.id === r.beat.entryId), vocE = library.find((x) => x.id === r.vocals.entryId);
    if (!beatE || !vocE) { showToast('One of the songs in this mashup was deleted, so it can’t play.'); return false; }
    try {
      say('Mixing this mashup on your device');
      const { loadTrack } = await import('./dj/loader.js');
      const { render } = await import('./dj/mashup.js');
      const [beat, vocals] = await Promise.all([loadTrack(player, beatE, { needStems: true }), loadTrack(player, vocE, { needStems: true })]);
      const out = await render(r, { beat, vocals }, { onProgress: (p) => say(`Mixing this mashup on your device · ${Math.round(p * 100)}%`) });
      player.audioBufferCache.set(urls[0], out.beat);
      player.audioBufferCache.set(urls[1], out.vocals);
      renderTrackHeader(entry, song);
      return true;
    } catch (err) {
      console.error(err);
      say('');
      showToast('Couldn’t mix this mashup here.');
      return false;
    } finally {
      mashupRenders.delete(entry.id);
    }
  })();
  mashupRenders.set(entry.id, job);
  return job;
}

/* ---------- Boot Sequence (respects intro.js + loader.js contract) ---------- */

function onStageResize() {
  if (!el.stagePlayer.hidden) resizeAndDrawAllCanvases();
  if (lyricsOn || npArtActive()) vizBg.resize();
  if (lyricsOn) lyrics.relayout();
  caret.sync(true);
}

/* ---------- Sidebar ----------
   Wide screens: the menu button collapses the sidebar into the left edge and brings it back, on a spring
   (spring.js) that can be turned around mid-way; the choice is remembered. Narrow screens keep the drawer
   (is-sidebar-open), which picking a song closes. */
const SIDEBAR_KEY = 'encore_sidebar_v1';
const wideScreen = matchMedia('(min-width: 861px)');
let sidebarCollapsed = (() => { try { return localStorage.getItem(SIDEBAR_KEY) === 'collapsed'; } catch { return false; } })();
const sidebarSpring = new Spring({
  value: sidebarCollapsed ? 0 : 1,
  onUpdate: (p) => el.app.style.setProperty('--sb-p', p.toFixed(4)),
  onRest: () => {
    if (!el.app.classList.contains('is-sidebar-moving')) return;
    el.app.classList.remove('is-sidebar-moving');
    onStageResize();
  },
});

/* ---------- Player header: one continuous layout ----------
   On wide screens the tools (Lyrics | Stems, Not correct version, speed, volume) sit beside the title when they
   fit and under it when they don't. Instead of wrapping at a breakpoint, their place is worked out from the
   sidebar spring's own value every frame: if the two ends of the sidebar's travel want different arrangements,
   the tools drop below the title while the stage narrows to the point where they'd touch it, then slide left,
   and the header's height (and so everything under it) changes with them. One motion, on the sidebar's spring,
   reversible mid-way, nothing ever crossing anything. Phones keep the stacked layout from app.css. */
const HDR_GAP = 20;   // title to tools, side by side
const HDR_ROW = 16;   // title to tools, stacked
let hdr = null;

function initPlayerHeader() {
  const header = el.stagePlayer.querySelector('.track-header');
  if (!header) return;
  hdr = {
    header,
    identity: header.querySelector('.track-identity'),
    tools: header.querySelector('.track-tools'),
    sidebarW: parseFloat(getComputedStyle(el.app).getPropertyValue('--sidebar-w')) || 274,
    idW: 0, tW: 0, tH: 0, dirty: true,
  };
  const remeasure = () => { hdr.dirty = true; layoutPlayerHeader(); };
  new ResizeObserver(() => layoutPlayerHeader()).observe(el.stagePlayer);
  new ResizeObserver(remeasure).observe(hdr.tools);
  new MutationObserver(remeasure).observe(hdr.identity, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'src'] });
  wideScreen.addEventListener('change', remeasure);
  addEventListener('resize', remeasure, { passive: true });
  document.fonts?.ready.then(remeasure);
  remeasure();
}

function layoutPlayerHeader() {
  if (!hdr) return;
  const { header, identity, tools } = hdr;
  const on = wideScreen.matches && !el.stagePlayer.hidden;
  header.classList.toggle('is-fluid', on);
  if (!on) return;
  if (hdr.dirty) {
    // natural sizes, read once per content change, not per frame
    identity.style.width = 'max-content';
    hdr.idW = identity.offsetWidth;
    identity.style.width = '';
    hdr.tW = tools.offsetWidth;
    hdr.tH = tools.offsetHeight;
    hdr.dirty = false;
  }
  const W = header.clientWidth;
  if (!W) return;
  const idH = identity.offsetHeight;
  const { idW, tW, tH } = hdr;
  const fit = idW + HDR_GAP + tW;               // narrowest width that holds both side by side
  // Where this width sits on the sidebar's travel: p = 1 open (narrowest stage), 0 closed (widest).
  const p = Math.min(1, Math.max(0, sidebarSpring.value));
  const W0 = W + hdr.sidebarW * p;              // stage width with the sidebar closed
  const W1 = W0 - hdr.sidebarW;                 // ...and open
  let down, left;
  if (fit <= W1) { down = 0; left = 0; }         // side by side at both ends
  else if (fit > W0) { down = 1; left = 1; }     // stacked at both ends
  else {
    const pTouch = (W0 - fit) / hdr.sidebarW;    // the point where side by side would start to overlap
    down = pTouch > 0 ? Math.min(1, p / pTouch) : 1;
    // once the tools have dropped clear of the title they can start sliding left
    const yInNow = Math.max(0, idH - tH);
    const clear = Math.min(0.85, Math.max(0, (idH - yInNow) / Math.max(1, idH + HDR_ROW - yInNow)));
    const start = pTouch * clear;
    left = p <= start ? 0 : Math.min(1, (p - start) / Math.max(0.0001, 1 - start));
  }
  const yIn = Math.max(0, idH - tH), yStack = idH + HDR_ROW;
  const x = Math.max(0, (W - tW) * (1 - left));
  const y = yIn + (yStack - yIn) * down;
  const h = Math.max(idH, tH) + (yStack + tH - Math.max(idH, tH)) * down;
  header.style.setProperty('--th-x', `${x.toFixed(2)}px`);
  header.style.setProperty('--th-y', `${y.toFixed(2)}px`);
  header.style.setProperty('--th-h', `${h.toFixed(2)}px`);
}

function setSidebarCollapsed(collapsed) {
  sidebarCollapsed = collapsed;
  try { localStorage.setItem(SIDEBAR_KEY, collapsed ? 'collapsed' : 'open'); } catch {}
  el.app.classList.toggle('is-sidebar-collapsed', collapsed);
  el.app.classList.add('is-sidebar-moving');
  syncSidebarInert();
  // Opening arrives with a touch more time than closing leaves.
  sidebarSpring.set(collapsed ? 0 : 1, { response: collapsed ? 0.38 : 0.46 });
}

function syncSidebarInert() {
  el.sidebar.inert = wideScreen.matches && sidebarCollapsed;
}

function syncMenuBtn() {
  const open = wideScreen.matches ? !sidebarCollapsed : el.app.classList.contains('is-sidebar-open');
  el.menuBtn.setAttribute('aria-expanded', String(open));
  el.menuBtn.title = open ? 'Hide library' : 'Show library';
}

function initSidebar() {
  el.app.style.setProperty('--sb-p', sidebarCollapsed ? '0' : '1');
  el.app.classList.toggle('is-sidebar-collapsed', sidebarCollapsed);
  syncSidebarInert();
  syncMenuBtn();
  wideScreen.addEventListener('change', () => { syncSidebarInert(); syncMenuBtn(); });
  // The drawer opens and closes from many places (picking a song, Escape, the scrim): keep the button's state true.
  new MutationObserver(syncMenuBtn).observe(el.app, { attributes: true, attributeFilter: ['class'] });
}

async function boot() {
  initSidebar();
  bindEvents();
  bindNowPlaying();
  bindVersions();
  bindCollections();

  let pausedByLudo = false;
  window.addEventListener('ludo-pause', () => {
    if (dj?.isOpen) for (const d of dj.engine.decks) d.pause();
    if (mix?.started && !mix.paused) { pausedByLudo = mix; mix.toggle(); return; }
    if (player.playing) {
      pausedByLudo = true;
      player.pause();
    }
  });
  window.addEventListener('ludo-resume', () => {
    if (pausedByLudo) {
      if (mix && pausedByLudo === mix && mix.paused) mix.toggle();
      else if (pausedByLudo === true && !mix) player.play();
      pausedByLudo = false;
    }
  });

  // Nothing loads during the Powered by Cloak intro.
  await played;

  // Startup work: quiet health check + restore local library.
  await fetch('/api/health').catch(() => {});
  library = loadLibrary();
  collections.prune(new Set(library.map((x) => x.id)));
  // A stale finder result may still be in the persisted queue. Keep its
  // place and its original library save while resolving the studio record.
  const stale = collections.queue.filter(id => rejected(entryById(id)?.active));
  if (stale.length) {
    const saved = library.find(e => e.active?.audio?.sha256 === studio);
    const pending = 'encore-studio-' + studio;
    const replace = id => collections.setQueue(collections.queue.map(k => stale.includes(k) ? id : k));
    if (saved) replace(saved.id);
    else {
      const slot = setItems({ tracks: [{ artist: 'Katy Perry', title: 'Firework', bpm: 124 }] }, [])[0];
      guests.set(pending, { ...slot.entry, id: pending });
      replace(pending);
      slot.resolve(new AbortController().signal).then(entry => {
        if (!collections.queue.includes(pending)) return;
        guests.set(entry.id, entry);
        collections.setQueue(collections.queue.map(k => k === pending ? entry.id : k));
      }).catch(() => {
        if (!collections.queue.includes(pending)) return;
        collections.removeFromQueue(collections.queue.indexOf(pending));
        showToast('The studio recording of Firework is unavailable.');
      }).finally(() => guests.delete(pending));
    }
  }
  renderPlaylistList();
  renderUpNext();

  if (library.length > 0) {
    el.app.dataset.mode = 'workspace';
    caret.setOnboardingMode(false);
    renderLibrary();
    const first = library.find((x) => !x.active?.mashup && !rejected(x.active)) || library[0];
    activeEntryId = first.id;
    selectLibraryEntry(first.id, { reveal: false });
  } else {
    el.app.dataset.mode = 'onboarding';
    caret.setOnboardingMode(true);
  }

  loader.ready();
  await loader.done;

  requestAnimationFrame(() => {
    el.app.classList.add('is-entered');
    if (el.app.dataset.mode === 'onboarding') {
      el.searchInput.focus();
      caret.sync(true);
    } else {
      resizeAndDrawAllCanvases();
      caret.sync(true);
    }
  });
}

boot();
