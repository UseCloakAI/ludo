/* Encore main UI controller.
   Orchestrates the Powered-by-Cloak intro + loader handoff, the blank-space Siri AI search pill
   with glowing caret, smooth FLIP transition into the full sidebar + stem-viewer workspace,
   streaming right-pane pull status, library persistence with visual delete confirmation,
   and synchronized high-DPI audio scrubbing across master and per-stem lanes.
   Inputs: keyboard, mouse and phone (touch) only. No controller support, on purpose. */

import { loader } from './loader.js';
import { played } from './intro.js';
import { searchSongs, splitSong, fetchLyrics, loadLibrary, saveLibrary } from './api.js';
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
} from './visualizer-store.js';
import { EncorePlayer } from './player.js';
import { SiriCaret } from './caret.js';
import { onLite, isLite, isAuto, reportSlow } from './quality.js';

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
  trackArt: $('#trackArt'),
  trackTitle: $('#trackTitle'),
  trackMeta: $('#trackMeta'),
  resetMixBtn: $('#resetMixBtn'),
  rateBtn: $('#rateBtn'),
  masterVolSlider: $('#masterVolSlider'),

  restartBtn: $('#restartBtn'),
  playBtn: $('#playBtn'),
  loopBtn: $('#loopBtn'),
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

  stageEmpty: $('#stageEmpty'),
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

const player = new EncorePlayer({
  onStateChange({ loading, splitting, playing }) {
    const busy = !!loading || !!splitting;
    el.playBtn.classList.toggle('is-loading', busy);
    el.playBtn.classList.toggle('is-playing', !!playing);
    el.playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    renderLibraryPlayingState();
    if (playing) startFrameLoop();
    else {
      stopFrameLoop();
      updatePlayheadsAndCanvases();
      if (lyricsOn) lyrics.update(player.getCurrentTime());
    }
  },
  onTrackLoaded({ duration }) {
    el.timeTotal.textContent = formatTime(duration);
    el.timeCurrent.textContent = formatTime(0);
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
    if (lyricsOn) lyrics.update(player.getCurrentTime(), { instant: !player.playing });
  },
});

const lyrics = new LyricsView(el.lyricsView, {
  onSeek: (t) => { if (player.ready) player.seek(t); },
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

function applyVisualizerConfig(cfg, { save = false, scope } = {}) {
  activeVizConfig = cfg;
  lyrics.setConfig(cfg);
  vizBg.setConfig(cfg);
  const entry = library.find((x) => x.id === activeEntryId);
  if (save && entry) saveSongVizConfig(entry, cfg);
  if (scope !== undefined) vizControls.setState({ config: cfg, albumInfo: activeArt, scope });
  vizControls.updateManualBar(lyrics.getManualState());
}

const vizControls = new VisualizerControls(el.lyricsView, {
  onChange(nextCfg) {
    applyVisualizerConfig(nextCfg, { save: true });
    if (lyricsOn) lyrics.update(player.getCurrentTime(), { instant: true });
  },
  onStep(delta) {
    lyrics.step(delta);
  },
  onFullscreenChange() {
    vizBg.resize();
    lyrics.relayout();
  },
  onApplyAlbum() {
    const entry = library.find((x) => x.id === activeEntryId);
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
    const entry = library.find((x) => x.id === activeEntryId);
    if (!entry) return;
    const { config, scope } = resetSongVizConfig(entry, activeArt);
    applyVisualizerConfig(config, { save: false, scope });
    if (lyricsOn) lyrics.update(player.getCurrentTime(), { instant: true });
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
    if (!lyricsOn || el.stagePlayer.hidden || document.hidden) {
      vizRafId = null;
      return;
    }
    const dt = vizPrevTs ? ts - vizPrevTs : 16;
    vizPrevTs = ts;
    if (!isLite() && isAuto() && player.playing) {
      vizSlowFor = dt > 34 && dt < 250 ? vizSlowFor + dt : Math.max(0, vizSlowFor - dt * 2);
      if (vizSlowFor > 3000) reportSlow();
    }
    if (!isLite() || ts - vizLastPaint >= 31) {
      vizLastPaint = ts;
      const audio = player.playing ? player.getVisualizerData() : null;
      vizBg.render(ts, audio, player.playing);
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
  if (view !== 'pull') viewingPull = null;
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
    const entry = library.find((x) => x.id === activeEntryId);
    el.versionWrap.hidden = !(entry && (entry.versions?.length || 0) > 1);
    if (lyricsOn) startVizLoop();
  }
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

    if (activeEntryId && library.some((x) => x.id === activeEntryId)) {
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

function requestSong(rawQuery, { skipStems = false, replace = null } = {}) {
  const q = rawQuery.trim();
  if (q.length < 2) return;
  const wasViewing = replace && viewingPull === replace;
  if (replace) dropPull(replace);
  if (loadingCount() >= MAX_PULLS) {
    noteQueueFull();
    return;
  }

  lastSearchQuery = q;
  const p = { id: `pull-${++pullSeq}`, query: q, skipStems, state: 'queued', text: '', problem: false, done: 0, total: 0, fresh: true };
  const startsNow = !pulls.some((x) => x.state === 'pulling');
  pulls.push(p);
  p.text = startsNow ? `Looking up “${q.slice(0, 56)}”` : 'Waiting for the song ahead';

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
    if (player.playing) player.pause();
    showPull(p);
  } else {
    renderLibrary();
  }
  pumpPulls();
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
  if (activeEntryId && library.some((x) => x.id === activeEntryId)) {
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
  if (quiet > 45_000) bits.push(`waiting on Cloak Brain ${pullClock(quiet)}`);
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
    if (stalled) setPullStatus(p, 'Cloak Brain stopped answering, so this one was stopped. Try again in a minute.', { problem: true });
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
  const open = viewingPull === p.id || (!viewingPull && !activeEntryId);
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
          <span class="song-title-row">
            <span class="pull-dot" aria-hidden="true"></span>
            <span class="song-title">${escapeHtml(p.query)}</span>
          </span>
          <span class="song-sub"></span>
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
  el.libraryCount.textContent = String(library.length + pulls.length);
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
    const isPlayingThis = isCurrent && player.playing;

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
          <span class="song-title-row">
            ${isPlayingThis ? '<span class="eq-bars" aria-hidden="true"><i></i><i></i><i></i></span>' : ''}
            <span class="song-title">${escapeHtml(active.title || item.query)}</span>
          </span>
          <span class="song-sub">${escapeHtml(subParts.join(' · '))}</span>
        </button>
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
      selectLibraryEntry(item.id, { reveal: true });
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

    el.songList.appendChild(row);
  }
}

function renderLibraryPlayingState() {
  for (const row of el.songList.querySelectorAll('.song-item')) {
    const id = row.dataset.id;
    const shouldPlay = id === activeEntryId && player.playing;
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
  if (wasActive) player.stop();

  setTimeout(() => {
    const idx = library.findIndex((item) => item.id === id);
    if (idx !== -1) library.splice(idx, 1);
    saveLibrary(library);

    if (!library.length && !pulls.length) {
      renderLibrary();
      transitionToOnboarding();
      return;
    }

    if (wasActive) {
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

async function selectLibraryEntry(entryId, { reveal = false } = {}) {
  const entry = library.find((x) => x.id === entryId);
  if (!entry) return;

  activeEntryId = entry.id;
  viewingPull = null;
  renderLibrary();
  closeVersionMenu();

  const song = entry.active;
  setStageView('player');

  if (reveal) {
    el.stagePlayer.classList.remove('is-revealing');
    void el.stagePlayer.offsetWidth;
    el.stagePlayer.classList.add('is-revealing');
  }

  const separated = isSeparated(song);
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

  try {
    await player.load(song, { separated });
  } catch (err) {
    if (activeEntryId !== entry.id) return;
    setStageView('pull');
    pullStatus.reset();
    setPullProgress(0, 0);
    pullStatus.push('Could not load audio for this song.', { problem: true, immediate: true });
    setPullErrorActions(true);
  }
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

  let art = cached;
  if (!artCache.has(entryId)) {
    art = await fetchSongArtwork({
      title: song.title || entry.query,
      artist: song.artist || entry.target?.artist || '',
      durationSec: song.audio?.durationSec || 0,
    }).catch(() => null);
    artCache.set(entryId, art);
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
    else if (song.split === 'brain') meta.push('Neural MP3 stems');
    else if (song.split === 'server' || song.split === 'client') meta.push('Split MP3 stems');
  } else {
    meta.push('Full song');
  }

  el.trackMeta.innerHTML = meta
    .map((part) => `<span>${escapeHtml(part)}</span>`)
    .join('<span class="meta-sep" aria-hidden="true">·</span>');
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
  const entry = library.find((x) => x.id === activeEntryId);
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
  if (!song || song.mode === 'midi' || (!song.audio && song.midi)) return null;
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
  const entry = library.find((x) => x.id === activeEntryId);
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
    stopVizLoop();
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
    lyrics.update(player.getCurrentTime(), { instant: true });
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
    lyrics.update(player.getCurrentTime(), { instant: true });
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
      lyrics.update(player.getCurrentTime(), { instant: true });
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

  const isAudioSong = Boolean(song.audio) || song.mode === 'mp3-stems' || song.mode === 'mp3-split-client';

  for (const s of (song.stems || [])) {
    const stemId = s.id || s.role || `ch${s.channel}`;
    const color = stemColor(s);
    const row = document.createElement('div');
    row.className = 'stem-row';
    row.style.setProperty('--stem-color', color);
    row.dataset.stemId = String(stemId);

    const readyLabel = s.role === 'mix' ? 'Full song' : isAudioSong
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

  const dur = player.getDuration();
  const progress = dur > 0 ? Math.max(0, Math.min(1, player.getCurrentTime() / dur)) : 0;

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

  const dur = player.getDuration();
  const progress = dur > 0 ? Math.max(0, Math.min(1, player.getCurrentTime() / dur)) : 0;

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

function updatePlayheadPositions() {
  const dur = player.getDuration();
  const cur = player.getCurrentTime();
  const frac = dur > 0 ? Math.max(0, Math.min(1, cur / dur)) : 0;

  el.timeCurrent.textContent = formatTime(cur);
  el.masterScrubber.setAttribute('aria-valuenow', String(Math.round(frac * 100)));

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
    if (!player.playing) {
      rafId = null;
      return;
    }
    if (isLite() && ts - lastLitePaint < 31) { rafId = requestAnimationFrame(step); return; } // light mode: ~30 fps
    lastLitePaint = ts;
    updatePlayheadPositions();
    if (lyricsOn) lyrics.update(player.getCurrentTime());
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
    return { frac, sec: frac * player.getDuration(), x: frac * rect.width };
  };

  targetEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !player.ready) return;
    isScrubbing = true;
    targetEl.setPointerCapture(e.pointerId);
    const { sec } = timeFromEvent(e);
    player.seek(sec);
    updatePlayheadsAndCanvases(true);
  });

  targetEl.addEventListener('pointermove', (e) => {
    if (!player.ready) return;
    const { sec, x } = timeFromEvent(e);
    if (showHoverTooltip) {
      el.scrubberHover.classList.add('is-visible');
      el.scrubberHover.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0)`;
      el.scrubberTip.textContent = formatTime(sec);
    }
    if (isScrubbing && targetEl.hasPointerCapture(e.pointerId)) {
      player.seek(sec);
      updatePlayheadsAndCanvases(true);
    }
  });

  const endScrub = (e) => {
    if (isScrubbing && targetEl.hasPointerCapture(e.pointerId)) {
      targetEl.releasePointerCapture(e.pointerId);
      isScrubbing = false;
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

function bindEvents() {
  // Search form + Siri pill interactions
  el.searchForm.addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    el.searchInput.focus();
  });

  el.searchInput.addEventListener('input', syncSearchPillState);

  el.searchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    runSongSearch(el.searchInput.value);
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
    el.app.classList.toggle('is-sidebar-open');
  });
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
  el.playBtn.addEventListener('click', () => player.togglePlay());

  el.restartBtn.addEventListener('click', () => {
    if (!player.ready) return;
    const cur = player.getCurrentTime();
    player.seek(cur > 3 ? Math.max(0, cur - 10) : 0);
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
  });

  // Master scrubber
  attachScrubHandlers(el.masterScrubber, true);

  // Resize observer for crisp canvas scaling
  const ro = new ResizeObserver(() => {
    if (!el.stagePlayer.hidden) resizeAndDrawAllCanvases();
    if (lyricsOn) {
      vizBg.resize();
      lyrics.relayout();
    }
    caret.sync(true);
  });
  ro.observe(el.stagePlayer);
  ro.observe(el.searchForm);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopVizLoop();
    else if (lyricsOn && !el.stagePlayer.hidden) startVizLoop();
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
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
      if (vizControls.open) { vizControls.setOpen(false); return; }
      if (vizControls.fullscreen) { vizControls.setFullscreen(false); return; }
      if (confirmDeleteId) { setConfirmDelete(null); return; }
      if (!el.versionMenu.hidden) { closeVersionMenu(); return; }
      if (el.app.classList.contains('is-sidebar-open')) { el.app.classList.remove('is-sidebar-open'); return; }
      if (inInput && el.app.dataset.mode === 'workspace') { el.searchInput.blur(); return; }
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

    if (e.code === 'Space' && !el.stagePlayer.hidden && player.ready) {
      if (active && active.tagName === 'BUTTON' && active.closest('.viz-menu')) return;
      e.preventDefault();
      player.togglePlay();
    } else if (manualLyrics && (e.key === 'ArrowRight' || e.key === 'ArrowDown')) {
      e.preventDefault();
      lyrics.step(1);
    } else if (manualLyrics && (e.key === 'ArrowLeft' || e.key === 'ArrowUp')) {
      e.preventDefault();
      lyrics.step(-1);
    } else if (e.key === 'ArrowLeft' && !el.stagePlayer.hidden && player.ready) {
      e.preventDefault();
      player.seek(Math.max(0, player.getCurrentTime() - 5));
    } else if (e.key === 'ArrowRight' && !el.stagePlayer.hidden && player.ready) {
      e.preventDefault();
      player.seek(Math.min(player.getDuration(), player.getCurrentTime() + 5));
    }
  });
}

/* ---------- Boot Sequence (respects intro.js + loader.js contract) ---------- */

async function boot() {
  bindEvents();

  let pausedByLudo = false;
  window.addEventListener('ludo-pause', () => {
    if (player.playing) {
      pausedByLudo = true;
      player.pause();
    }
  });
  window.addEventListener('ludo-resume', () => {
    if (pausedByLudo) {
      pausedByLudo = false;
      player.play();
    }
  });

  // Nothing loads during the Powered by Cloak intro.
  await played;

  // Startup work: quiet health check + restore local library.
  await fetch('/api/health').catch(() => {});
  library = loadLibrary();

  if (library.length > 0) {
    el.app.dataset.mode = 'workspace';
    caret.setOnboardingMode(false);
    renderLibrary();
    activeEntryId = library[0].id;
    selectLibraryEntry(library[0].id, { reveal: false });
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
