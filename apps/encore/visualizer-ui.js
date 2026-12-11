/* Encore Lyrics Visualizer Customization Menu.
   Top-right frosted glass pencil button inside .lyrics-view that opens and closes an Apple / Siri-inspired
   translucent obsidian control surface with spring motion, 3 sliding tabs (Backdrop, Motion, Type),
   curated presets, multi-band spectrogram micro-meter, noise control, wide stretch/compress slider,
   drop shadow (opacity, blur, X/Y distance, color), text stroke (width & color), and song/album persistence. */

import {
  BG_STYLES,
  LAYOUT_STYLES,
  TRANSITION_STYLES,
  FONT_OPTIONS,
  COLOR_PALETTES,
  TEXT_COLOR_SWATCHES,
  QUICK_PRESETS,
  DEFAULT_VIZ_CONFIG,
  resolveActivePalette,
} from './visualizer-store.js';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function setSliderFill(input) {
  const min = Number(input.min || 0);
  const max = Number(input.max || 100);
  const val = Number(input.value || 0);
  const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
  input.style.setProperty('--val', `${pct.toFixed(1)}%`);
}

// Slider mapping: DOM input value <-> config numeric property
const SLIDER_SPECS = {
  bgMotion:      { scale: 100, def: 100 },
  bgReactivity:  { scale: 100, def: 85 },
  bgDim:               { scale: 100, def: 24 },
  bgNoise:             { scale: 100, def: 28 },
  radialBlurIntensity: { scale: 100, def: 45 },
  stretch:             { scale: 100, def: 100 },
  fontSize:      { scale: 100, def: 100 },
  letterSpacing: { scale: 100, def: 0 },
  textGlow:      { scale: 100, def: 28 },
  shadowOpacity: { scale: 100, def: 42 },
  shadowBlur:    { scale: 1,   def: 16 },
  shadowX:       { scale: 1,   def: 0 },
  shadowY:       { scale: 1,   def: 4 },
  strokeWidth:   { scale: 100, def: 0 }, // 0..500 => 0..5.00px
};

export class VisualizerControls {
  constructor(root, { onChange, onApplyAlbum, onReset, onStep, onFullscreenChange } = {}) {
    this.root = root;
    this.onChange = onChange;
    this.onApplyAlbum = onApplyAlbum;
    this.onReset = onReset;
    this.onStep = onStep;
    this.onFullscreenChange = onFullscreenChange;

    this.config = { ...DEFAULT_VIZ_CONFIG };
    this.albumInfo = null;
    this.scope = 'default'; // 'default' | 'song' | 'album'
    this.open = false;
    this.fullscreen = false;
    this.tab = 'backdrop'; // 'backdrop' | 'motion' | 'type'
    this._applyTimer = null;

    this._buildDom();
    this._bindEvents();
    this.syncUI();
  }

  _buildDom() {
    this.topActions = document.createElement('div');
    this.topActions.className = 'viz-top-actions';

    this.fsBtn = document.createElement('button');
    this.fsBtn.type = 'button';
    this.fsBtn.className = 'viz-fs-btn';
    this.fsBtn.setAttribute('aria-label', 'Enter fullscreen');
    this.fsBtn.setAttribute('aria-pressed', 'false');
    this.fsBtn.title = 'Fullscreen (F)';
    this.fsBtn.innerHTML = `
      <svg class="viz-ico-expand" viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M4.5 8V4.5H8M12 4.5h3.5V8M15.5 12v3.5H12M8 15.5H4.5V12"/>
      </svg>
      <svg class="viz-ico-compress" viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M8 4.5V8H4.5M15.5 8H12V4.5M12 15.5V12h3.5M4.5 12H8v3.5"/>
      </svg>
    `;

    this.btn = document.createElement('button');
    this.btn.type = 'button';
    this.btn.className = 'viz-edit-btn';
    this.btn.setAttribute('aria-label', 'Customize lyrics visualizer');
    this.btn.setAttribute('aria-expanded', 'false');
    this.btn.title = 'Customize lyrics';
    this.btn.innerHTML = `
      <svg class="viz-ico-pencil" viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M13.6 3.6a1.9 1.9 0 0 1 2.7 2.7l-8.6 8.6-3.7.9.9-3.7 8.7-8.5z"/>
        <path d="M11.9 5.3l2.8 2.8"/>
      </svg>
      <svg class="viz-ico-close" viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true">
        <path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/>
      </svg>
    `;

    this.topActions.append(this.fsBtn, this.btn);

    this.menu = document.createElement('div');
    this.menu.className = 'viz-menu';
    this.menu.setAttribute('role', 'dialog');
    this.menu.setAttribute('aria-label', 'Lyrics visualizer settings');
    this.menu.hidden = true;

    this.menu.innerHTML = `
      <div class="viz-menu-head">
        <div class="viz-presets" role="group" aria-label="Quick styles">
          ${QUICK_PRESETS.map((p) => `<button type="button" class="viz-chip" data-preset="${p.id}">${esc(p.label)}</button>`).join('')}
        </div>
        <div class="viz-tabs" role="tablist">
          <span class="viz-tab-thumb" aria-hidden="true"></span>
          <button type="button" class="viz-tab is-active" role="tab" aria-selected="true" data-tab="backdrop">Backdrop</button>
          <button type="button" class="viz-tab" role="tab" aria-selected="false" data-tab="motion">Motion</button>
          <button type="button" class="viz-tab" role="tab" aria-selected="false" data-tab="type">Type</button>
        </div>
      </div>

      <div class="viz-menu-body">
        <!-- TAB 1: BACKDROP -->
        <div class="viz-pane is-active" data-pane="backdrop">
          <div class="viz-field">
            <label class="viz-label" for="vizBgStyle">Style</label>
            <div class="viz-select-wrap">
              <select id="vizBgStyle" class="viz-select" data-key="bgStyle">
                ${BG_STYLES.map((b) => `<option value="${b.id}">${esc(b.label)}</option>`).join('')}
              </select>
            </div>
            <p class="viz-hint" data-bg-desc></p>
          </div>

          <div class="viz-field">
            <span class="viz-label">Colors</span>
            <div class="viz-seg" data-seg="colorMode">
              <button type="button" class="viz-seg-btn" data-val="album">Album art</button>
              <button type="button" class="viz-seg-btn" data-val="preset">Palette</button>
              <button type="button" class="viz-seg-btn" data-val="custom">Custom</button>
            </div>
          </div>

          <div class="viz-color-block" data-color-panel="album">
            <div class="viz-album-strip">
              <span class="viz-dots" data-album-dots><i></i><i></i><i></i></span>
              <span class="viz-album-note" data-album-note>Sampled from artwork</span>
            </div>
          </div>

          <div class="viz-color-block" data-color-panel="preset" hidden>
            <div class="viz-palettes">
              ${COLOR_PALETTES.map((p) => `
                <button type="button" class="viz-pal-btn" data-palette="${p.id}" title="${esc(p.label)}">
                  <span class="viz-dots">
                    <i style="background:${p.colors[0]}"></i>
                    <i style="background:${p.colors[1]}"></i>
                    <i style="background:${p.colors[2]}"></i>
                  </span>
                  <span class="viz-pal-name">${esc(p.label)}</span>
                </button>
              `).join('')}
            </div>
          </div>

          <div class="viz-color-block" data-color-panel="custom" hidden>
            <div class="viz-custom-colors">
              <label class="viz-color-well" data-cidx="0">
                <input type="color" class="viz-color-input" data-color-idx="0" aria-label="Bass / Primary color">
                <span class="viz-color-swatch"></span>
                <span class="viz-color-cap">Bass</span>
              </label>
              <label class="viz-color-well" data-cidx="1">
                <input type="color" class="viz-color-input" data-color-idx="1" aria-label="Vocals / Secondary color">
                <span class="viz-color-swatch"></span>
                <span class="viz-color-cap">Vocals</span>
              </label>
              <label class="viz-color-well" data-cidx="2">
                <input type="color" class="viz-color-input" data-color-idx="2" aria-label="Highs / Accent color">
                <span class="viz-color-swatch"></span>
                <span class="viz-color-cap">Highs</span>
              </label>
            </div>
          </div>

          <div class="viz-field viz-slider-field">
            <div class="viz-row-top">
              <label class="viz-label" for="vizBgReact">Audio reactivity</label>
              <span class="viz-val" data-val-for="bgReactivity">85%</span>
            </div>
            <input id="vizBgReact" type="range" class="range-slider viz-slider" min="0" max="150" step="5" value="85" data-slider="bgReactivity">
            <div class="viz-band-meter" aria-hidden="true">
              <span class="viz-band-pill"><span>Bass</span><i class="viz-band-bar"><b data-meter="bass"></b></i></span>
              <span class="viz-band-pill"><span>Vocals</span><i class="viz-band-bar"><b data-meter="vocals"></b></i></span>
              <span class="viz-band-pill"><span>Highs</span><i class="viz-band-bar"><b data-meter="treble"></b></i></span>
            </div>
          </div>

          <div class="viz-field viz-slider-field">
            <div class="viz-row-top">
              <label class="viz-label" for="vizBgMotion">Motion speed</label>
              <span class="viz-val" data-val-for="bgMotion">100%</span>
            </div>
            <input id="vizBgMotion" type="range" class="range-slider viz-slider" min="0" max="200" step="5" value="100" data-slider="bgMotion">
          </div>

          <div class="viz-field viz-slider-field">
            <div class="viz-row-top">
              <label class="viz-label" for="vizBgNoise">Noise / Film grain</label>
              <span class="viz-val" data-val-for="bgNoise">28%</span>
            </div>
            <input id="vizBgNoise" type="range" class="range-slider viz-slider" min="0" max="100" step="2" value="28" data-slider="bgNoise" title="Double-click to reset">
          </div>

          <div class="viz-field viz-slider-field">
            <div class="viz-row-top">
              <label class="viz-label" for="vizBgDim">Backdrop dim</label>
              <span class="viz-val" data-val-for="bgDim">24%</span>
            </div>
            <input id="vizBgDim" type="range" class="range-slider viz-slider" min="0" max="72" step="2" value="24" data-slider="bgDim">
          </div>

          <div class="viz-group">
            <div class="viz-group-head">
              <span class="viz-group-title">Radial blur</span>
            </div>
            <div class="viz-seg" data-seg="radialBlurTarget">
              <button type="button" class="viz-seg-btn" data-val="off">Off</button>
              <button type="button" class="viz-seg-btn" data-val="bg">Bg</button>
              <button type="button" class="viz-seg-btn" data-val="text">Text</button>
              <button type="button" class="viz-seg-btn" data-val="both">Both</button>
            </div>
            <div class="viz-field viz-slider-field viz-radial-details" data-radial-details>
              <div class="viz-row-top">
                <label class="viz-label" for="vizRadialInt">Intensity</label>
                <span class="viz-val" data-val-for="radialBlurIntensity">45%</span>
              </div>
              <input id="vizRadialInt" type="range" class="range-slider viz-slider" min="0" max="100" step="2" value="45" data-slider="radialBlurIntensity" title="Double-click to reset">
            </div>
          </div>
        </div>

        <!-- TAB 2: MOTION & LAYOUT -->
        <div class="viz-pane" data-pane="motion">
          <div class="viz-field">
            <label class="viz-label" for="vizLayout">Appearance</label>
            <div class="viz-select-wrap">
              <select id="vizLayout" class="viz-select" data-key="layout">
                ${LAYOUT_STYLES.map((l) => `<option value="${l.id}">${esc(l.label)}</option>`).join('')}
              </select>
            </div>
            <p class="viz-hint" data-layout-desc></p>
          </div>

          <div class="viz-field">
            <span class="viz-label">Pacing</span>
            <div class="viz-seg" data-seg="granularity">
              <button type="button" class="viz-seg-btn" data-val="word">Word by word</button>
              <button type="button" class="viz-seg-btn" data-val="line">Line by line</button>
            </div>
          </div>

          <div class="viz-field">
            <span class="viz-label">Advance</span>
            <div class="viz-seg" data-seg="advanceMode">
              <button type="button" class="viz-seg-btn" data-val="auto">Auto sync</button>
              <button type="button" class="viz-seg-btn" data-val="manual">Manual</button>
            </div>
            <p class="viz-hint" data-advance-note></p>
          </div>

          <div class="viz-field" data-transition-field>
            <label class="viz-label" for="vizTransition">Transition</label>
            <div class="viz-select-wrap">
              <select id="vizTransition" class="viz-select" data-key="transition">
                ${TRANSITION_STYLES.map((t) => `<option value="${t.id}">${esc(t.label)}</option>`).join('')}
              </select>
            </div>
            <p class="viz-hint" data-transition-note></p>
          </div>

          <div class="viz-field" data-align-field>
            <span class="viz-label">Alignment</span>
            <div class="viz-seg" data-seg="align">
              <button type="button" class="viz-seg-btn" data-val="left">Left</button>
              <button type="button" class="viz-seg-btn" data-val="center">Center</button>
              <button type="button" class="viz-seg-btn" data-val="right">Right</button>
            </div>
          </div>
        </div>

        <!-- TAB 3: TYPOGRAPHY -->
        <div class="viz-pane" data-pane="type">
          <div class="viz-field">
            <label class="viz-label" for="vizFont">Font</label>
            <div class="viz-select-wrap">
              <select id="vizFont" class="viz-select" data-key="font">
                ${FONT_OPTIONS.map((f) => `<option value="${f.id}">${esc(f.label)}</option>`).join('')}
              </select>
            </div>
          </div>

          <div class="viz-field viz-slider-field">
            <div class="viz-row-top">
              <label class="viz-label" for="vizStretch">Stretch / Compress</label>
              <span class="viz-val" data-val-for="stretch">100%</span>
            </div>
            <div class="viz-slider-notched">
              <span class="viz-notch" aria-hidden="true"></span>
              <input id="vizStretch" type="range" class="range-slider viz-slider" min="35" max="240" step="1" value="100" data-slider="stretch" title="Double-click to reset to 100%">
            </div>
            <div class="viz-scale-ends"><span>35%</span><span>Normal</span><span>240%</span></div>
          </div>

          <div class="viz-field viz-slider-field">
            <div class="viz-row-top">
              <label class="viz-label" for="vizFontSize">Text size</label>
              <span class="viz-val" data-val-for="fontSize">100%</span>
            </div>
            <input id="vizFontSize" type="range" class="range-slider viz-slider" min="75" max="145" step="2" value="100" data-slider="fontSize" title="Double-click to reset to 100%">
          </div>

          <div class="viz-field viz-slider-field">
            <div class="viz-row-top">
              <label class="viz-label" for="vizTracking">Letter spacing</label>
              <span class="viz-val" data-val-for="letterSpacing">0.00em</span>
            </div>
            <input id="vizTracking" type="range" class="range-slider viz-slider" min="-4" max="14" step="1" value="0" data-slider="letterSpacing" title="Double-click to reset">
          </div>

          <div class="viz-field">
            <span class="viz-label">Case</span>
            <div class="viz-seg" data-seg="textCase">
              <button type="button" class="viz-seg-btn" data-val="normal">Aa</button>
              <button type="button" class="viz-seg-btn" data-val="upper">AA</button>
              <button type="button" class="viz-seg-btn" data-val="lower">aa</button>
            </div>
          </div>

          <div class="viz-field">
            <span class="viz-label">Text color</span>
            <div class="viz-text-colors">
              ${TEXT_COLOR_SWATCHES.map((c) => `
                <button type="button" class="viz-dot-btn" data-text-color="${c}" style="--dot:${c}" aria-label="Text color ${c}"></button>
              `).join('')}
              <label class="viz-dot-picker" title="Custom text color">
                <input type="color" class="viz-color-input" data-text-color-input aria-label="Custom text color">
                <span class="viz-dot-plus">+</span>
              </label>
            </div>
          </div>

          <div class="viz-field viz-slider-field">
            <div class="viz-row-top">
              <label class="viz-label" for="vizGlow">Text glow</label>
              <span class="viz-val" data-val-for="textGlow">28%</span>
            </div>
            <input id="vizGlow" type="range" class="range-slider viz-slider" min="0" max="100" step="2" value="28" data-slider="textGlow">
          </div>

          <!-- Drop Shadow Group -->
          <div class="viz-group">
            <div class="viz-group-head">
              <span class="viz-group-title">Drop shadow</span>
              <label class="viz-mini-color" title="Shadow color">
                <input type="color" class="viz-color-input" data-single-color="shadowColor" aria-label="Drop shadow color">
                <span class="viz-mini-swatch" data-swatch-for="shadowColor"></span>
              </label>
            </div>
            <div class="viz-field viz-slider-field">
              <div class="viz-row-top">
                <label class="viz-label" for="vizShadowOp">Opacity</label>
                <span class="viz-val" data-val-for="shadowOpacity">42%</span>
              </div>
              <input id="vizShadowOp" type="range" class="range-slider viz-slider" min="0" max="100" step="2" value="42" data-slider="shadowOpacity" title="Double-click to reset">
            </div>
            <div class="viz-shadow-details" data-shadow-details>
              <div class="viz-field viz-slider-field">
                <div class="viz-row-top">
                  <label class="viz-label" for="vizShadowBlur">Blur</label>
                  <span class="viz-val" data-val-for="shadowBlur">16px</span>
                </div>
                <input id="vizShadowBlur" type="range" class="range-slider viz-slider" min="0" max="48" step="1" value="16" data-slider="shadowBlur" title="Double-click to reset">
              </div>
              <div class="viz-xy-grid">
                <div class="viz-field viz-slider-field">
                  <div class="viz-row-top">
                    <label class="viz-label" for="vizShadowX">Distance X</label>
                    <span class="viz-val" data-val-for="shadowX">0px</span>
                  </div>
                  <input id="vizShadowX" type="range" class="range-slider viz-slider" min="-24" max="24" step="1" value="0" data-slider="shadowX" title="Double-click to reset to 0">
                </div>
                <div class="viz-field viz-slider-field">
                  <div class="viz-row-top">
                    <label class="viz-label" for="vizShadowY">Distance Y</label>
                    <span class="viz-val" data-val-for="shadowY">4px</span>
                  </div>
                  <input id="vizShadowY" type="range" class="range-slider viz-slider" min="-24" max="24" step="1" value="4" data-slider="shadowY" title="Double-click to reset">
                </div>
              </div>
            </div>
          </div>

          <!-- Text Stroke Group -->
          <div class="viz-group">
            <div class="viz-group-head">
              <span class="viz-group-title">Stroke</span>
              <label class="viz-mini-color" title="Stroke color">
                <input type="color" class="viz-color-input" data-single-color="strokeColor" aria-label="Text stroke color">
                <span class="viz-mini-swatch" data-swatch-for="strokeColor"></span>
              </label>
            </div>
            <div class="viz-field viz-slider-field">
              <div class="viz-row-top">
                <label class="viz-label" for="vizStrokeW">Width</label>
                <span class="viz-val" data-val-for="strokeWidth">Off</span>
              </div>
              <input id="vizStrokeW" type="range" class="range-slider viz-slider" min="0" max="500" step="25" value="0" data-slider="strokeWidth" title="Double-click to turn off">
            </div>
          </div>
        </div>
      </div>

      <div class="viz-menu-foot">
        <span class="viz-scope" data-scope-label>Saved for this song</span>
        <div class="viz-foot-actions">
          <button type="button" class="viz-foot-btn" data-action="reset">Reset</button>
          <button type="button" class="viz-foot-btn is-accent" data-action="apply-album">Apply to album</button>
        </div>
      </div>
    `;

    this.manualBar = document.createElement('div');
    this.manualBar.className = 'viz-manual-bar';
    this.manualBar.hidden = true;
    this.manualBar.innerHTML = `
      <button type="button" class="viz-step-btn" data-step="-1" title="Previous (←)" aria-label="Previous lyric">
        <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.5L5.5 8 10 12.5"/></svg>
      </button>
      <span class="viz-step-count" data-step-count>Word 1 / 1</span>
      <button type="button" class="viz-step-btn" data-step="1" title="Next (→ or click)" aria-label="Next lyric">
        <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5L10.5 8 6 12.5"/></svg>
      </button>
    `;

    this.root.append(this.topActions, this.menu, this.manualBar);
    this._meterEls = {
      bass: this.menu.querySelector('[data-meter="bass"]'),
      vocals: this.menu.querySelector('[data-meter="vocals"]'),
      treble: this.menu.querySelector('[data-meter="treble"]'),
    };
  }

  _syncFullscreenUI() {
    const active = Boolean(this.fullscreen);
    this.root.classList.toggle('is-fullscreen', active);
    this.fsBtn.classList.toggle('is-fs', active);
    this.fsBtn.setAttribute('aria-pressed', String(active));
    this.fsBtn.setAttribute('aria-label', active ? 'Exit fullscreen' : 'Enter fullscreen');
    this.fsBtn.title = active ? 'Exit fullscreen (Esc)' : 'Fullscreen (F)';
    requestAnimationFrame(() => this.onFullscreenChange?.(active));
  }

  async setFullscreen(on) {
    const want = Boolean(on);
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (want) {
      this.fullscreen = true;
      this._syncFullscreenUI();
      const req = this.root.requestFullscreen || this.root.webkitRequestFullscreen;
      if (req && fsEl !== this.root) {
        try { await req.call(this.root); } catch {}
      }
    } else {
      this.fullscreen = false;
      this._syncFullscreenUI();
      if (fsEl === this.root) {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        if (exit) {
          try { await exit.call(document); } catch {}
        }
      }
    }
  }

  toggleFullscreen() {
    return this.setFullscreen(!this.fullscreen);
  }

  updateManualBar(state) {
    if (!this.manualBar) return;
    const show = Boolean(state?.active);
    this.manualBar.hidden = !show;
    if (!show) return;
    const countEl = this.manualBar.querySelector('[data-step-count]');
    if (countEl) countEl.textContent = `${state.unit} ${state.index + 1} / ${state.total}`;
    const prevBtn = this.manualBar.querySelector('[data-step="-1"]');
    const nextBtn = this.manualBar.querySelector('[data-step="1"]');
    if (prevBtn) prevBtn.disabled = state.index <= 0;
    if (nextBtn) nextBtn.disabled = state.index >= state.total - 1;
  }

  _bindEvents() {
    this.fsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleFullscreen();
    });

    const onNativeFs = () => {
      const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
      if (!fsEl && this.fullscreen) {
        this.fullscreen = false;
        this._syncFullscreenUI();
      } else if (fsEl === this.root && !this.fullscreen) {
        this.fullscreen = true;
        this._syncFullscreenUI();
      }
    };
    document.addEventListener('fullscreenchange', onNativeFs);
    document.addEventListener('webkitfullscreenchange', onNativeFs);

    this.btn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setOpen(!this.open);
    });

    this.manualBar.addEventListener('click', (e) => e.stopPropagation());
    this.manualBar.querySelectorAll('[data-step]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onStep?.(Number(b.dataset.step));
      });
    });

    this.menu.addEventListener('click', (e) => e.stopPropagation());
    this.menu.addEventListener('wheel', (e) => e.stopPropagation());
    this.menu.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
    this.menu.addEventListener('touchmove', (e) => e.stopPropagation(), { passive: true });

    this.menu.querySelectorAll('.viz-tab').forEach((t, idx) => {
      t.addEventListener('click', () => this._setTab(t.dataset.tab, idx));
    });

    this.menu.querySelectorAll('.viz-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const preset = QUICK_PRESETS.find((p) => p.id === chip.dataset.preset);
        if (preset) this._patch(preset.patch);
      });
    });

    this.menu.querySelectorAll('.viz-select').forEach((sel) => {
      sel.addEventListener('change', () => {
        this._patch({ [sel.dataset.key]: sel.value });
      });
    });

    this.menu.querySelectorAll('.viz-seg').forEach((seg) => {
      const key = seg.dataset.seg;
      seg.querySelectorAll('.viz-seg-btn').forEach((b) => {
        b.addEventListener('click', () => this._patch({ [key]: b.dataset.val }));
      });
    });

    this.menu.querySelectorAll('.viz-pal-btn').forEach((b) => {
      b.addEventListener('click', () => {
        this._patch({ colorMode: 'preset', colorPreset: b.dataset.palette });
      });
    });

    this.menu.querySelectorAll('[data-color-idx]').forEach((inp) => {
      const idx = Number(inp.dataset.colorIdx);
      inp.addEventListener('input', () => {
        const next = [...this.config.colors];
        next[idx] = inp.value;
        this._patch({ colorMode: 'custom', colors: next });
      });
    });

    // Single-property color pickers (shadowColor, strokeColor)
    this.menu.querySelectorAll('[data-single-color]').forEach((inp) => {
      const key = inp.dataset.singleColor;
      inp.addEventListener('input', () => this._patch({ [key]: inp.value }));
    });

    this.menu.querySelectorAll('[data-text-color]').forEach((b) => {
      b.addEventListener('click', () => this._patch({ textColor: b.dataset.textColor }));
    });
    const textColorInput = this.menu.querySelector('[data-text-color-input]');
    textColorInput?.addEventListener('input', () => {
      this._patch({ textColor: textColorInput.value });
    });

    // All sliders (live input + double-click reset)
    this.menu.querySelectorAll('[data-slider]').forEach((inp) => {
      const key = inp.dataset.slider;
      const spec = SLIDER_SPECS[key] || { scale: 100, def: 100 };
      const emit = () => {
        setSliderFill(inp);
        const raw = Number(inp.value);
        this._patch({ [key]: raw / spec.scale });
      };
      inp.addEventListener('input', emit);
      inp.addEventListener('dblclick', () => {
        inp.value = String(spec.def);
        emit();
      });
    });

    this.menu.querySelector('[data-action="reset"]')?.addEventListener('click', () => {
      this.onReset?.();
    });

    this.menu.querySelector('[data-action="apply-album"]')?.addEventListener('click', () => {
      const ok = this.onApplyAlbum?.();
      if (ok) this.flashAlbumApplied();
    });
  }

  _setTab(tabId, idx) {
    this.tab = tabId;
    const tabs = [...this.menu.querySelectorAll('.viz-tab')];
    const resolvedIdx = typeof idx === 'number' ? idx : Math.max(0, tabs.findIndex((t) => t.dataset.tab === tabId));
    tabs.forEach((t, i) => {
      const on = i === resolvedIdx;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', String(on));
    });
    const thumb = this.menu.querySelector('.viz-tab-thumb');
    if (thumb) thumb.style.transform = `translate3d(${resolvedIdx * 100}%, 0, 0)`;

    this.menu.querySelectorAll('.viz-pane').forEach((p) => {
      p.classList.toggle('is-active', p.dataset.pane === tabId);
    });
  }

  _patch(patch) {
    this.config = { ...this.config, ...patch };
    this.scope = 'song';
    this.syncUI();
    this.onChange?.(this.config);
  }

  updateMeter(audio) {
    if (!this.open || this.tab !== 'backdrop') return;
    const react = this.config.bgReactivity ?? 0.85;
    const b = audio ? Math.min(1, (audio.bass || 0) * react) : 0;
    const v = audio ? Math.min(1, (audio.vocals || 0) * react) : 0;
    const t = audio ? Math.min(1, (audio.treble || 0) * react) : 0;
    if (this._meterEls.bass) this._meterEls.bass.style.transform = `scaleX(${b.toFixed(3)})`;
    if (this._meterEls.vocals) this._meterEls.vocals.style.transform = `scaleX(${v.toFixed(3)})`;
    if (this._meterEls.treble) this._meterEls.treble.style.transform = `scaleX(${t.toFixed(3)})`;
  }

  setOpen(open) {
    if (this.open === open) return;
    this.open = open;
    this.btn.classList.toggle('is-open', open);
    this.btn.setAttribute('aria-expanded', String(open));
    this.btn.title = open ? 'Close customization' : 'Customize lyrics';
    this.btn.setAttribute('aria-label', open ? 'Close customization' : 'Customize lyrics visualizer');

    if (open) {
      this.menu.hidden = false;
      this.menu.classList.remove('is-closing');
      void this.menu.offsetWidth;
      this.menu.classList.add('is-open');
    } else {
      this.menu.classList.remove('is-open');
      this.menu.classList.add('is-closing');
      clearTimeout(this._closeTimer);
      this._closeTimer = setTimeout(() => {
        if (!this.open) {
          this.menu.hidden = true;
          this.menu.classList.remove('is-closing');
        }
      }, 220);
    }
  }

  setState({ config, albumInfo, scope } = {}) {
    if (config) this.config = { ...DEFAULT_VIZ_CONFIG, ...config };
    if (albumInfo !== undefined) this.albumInfo = albumInfo;
    if (scope !== undefined) this.scope = scope;
    this.syncUI();
  }

  flashAlbumApplied() {
    const btn = this.menu.querySelector('[data-action="apply-album"]');
    if (!btn) return;
    clearTimeout(this._applyTimer);
    const label = this.albumInfo?.album ? `Applied to ${this.albumInfo.album.slice(0, 18)}` : 'Applied to album';
    btn.textContent = label;
    btn.classList.add('is-done');
    this.scope = 'album';
    this._syncScopeLabel();
    this._applyTimer = setTimeout(() => {
      btn.classList.remove('is-done');
      this._syncAlbumButton();
    }, 2200);
  }

  _syncScopeLabel() {
    const el = this.menu.querySelector('[data-scope-label]');
    if (!el) return;
    if (this.scope === 'album') {
      el.textContent = this.albumInfo?.album ? `Album · ${this.albumInfo.album}` : 'Saved for album';
    } else if (this.scope === 'song') {
      el.textContent = 'Saved for this song';
    } else {
      el.textContent = 'Default style';
    }
  }

  _syncAlbumButton() {
    const btn = this.menu.querySelector('[data-action="apply-album"]');
    if (!btn || btn.classList.contains('is-done')) return;
    const hasAlbum = Boolean(this.albumInfo?.albumId || this.albumInfo?.album);
    btn.disabled = !hasAlbum;
    btn.textContent = 'Apply to album';
    btn.title = hasAlbum
      ? `Apply this visualizer to all songs on “${this.albumInfo.album || 'this album'}”`
      : 'Album info unavailable for this track';
  }

  syncUI() {
    const c = this.config;

    this.menu.querySelectorAll('.viz-select').forEach((sel) => {
      const k = sel.dataset.key;
      if (c[k] !== undefined) sel.value = String(c[k]);
    });

    this.menu.querySelectorAll('.viz-seg').forEach((seg) => {
      const k = seg.dataset.seg;
      seg.querySelectorAll('.viz-seg-btn').forEach((b) => {
        const on = b.dataset.val === c[k];
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', String(on));
      });
    });

    this.menu.querySelectorAll('[data-color-panel]').forEach((p) => {
      p.hidden = p.dataset.colorPanel !== c.colorMode;
    });

    const bgMeta = BG_STYLES.find((x) => x.id === c.bgStyle);
    const bgDesc = this.menu.querySelector('[data-bg-desc]');
    if (bgDesc) bgDesc.textContent = bgMeta?.desc || '';

    const pal = resolveActivePalette({ ...c, colorMode: 'album' }, this.albumInfo?.palette);
    const dots = this.menu.querySelectorAll('[data-album-dots] i');
    dots.forEach((d, i) => { d.style.background = pal[i] || pal[0]; });
    const note = this.menu.querySelector('[data-album-note]');
    if (note) {
      note.textContent = this.albumInfo?.palette
        ? (this.albumInfo.album ? `From “${this.albumInfo.album}”` : 'Sampled from cover art')
        : 'No artwork found · using studio tones';
    }

    this.menu.querySelectorAll('.viz-pal-btn').forEach((b) => {
      b.classList.toggle('is-active', c.colorMode === 'preset' && b.dataset.palette === c.colorPreset);
    });

    const isSolid = c.bgStyle === 'solid';
    this.menu.querySelectorAll('.viz-color-well').forEach((well) => {
      const idx = Number(well.dataset.cidx);
      well.hidden = isSolid && idx > 0;
      const inp = well.querySelector('input');
      const sw = well.querySelector('.viz-color-swatch');
      const col = c.colors[idx] || '#C26D4A';
      if (inp && inp.value.toLowerCase() !== col.toLowerCase()) inp.value = col;
      if (sw) sw.style.background = col;
    });

    // Single color wells (shadowColor, strokeColor)
    for (const key of ['shadowColor', 'strokeColor']) {
      const inp = this.menu.querySelector(`[data-single-color="${key}"]`);
      const sw = this.menu.querySelector(`[data-swatch-for="${key}"]`);
      const col = c[key] || '#000000';
      if (inp && inp.value.toLowerCase() !== col.toLowerCase()) inp.value = col;
      if (sw) sw.style.background = col;
    }

    const setSl = (key, raw, label) => {
      const inp = this.menu.querySelector(`[data-slider="${key}"]`);
      const out = this.menu.querySelector(`[data-val-for="${key}"]`);
      if (inp) { inp.value = String(Math.round(raw)); setSliderFill(inp); }
      if (out) out.textContent = label;
    };

    const motionPct = Math.round(c.bgMotion * 100);
    setSl('bgMotion', motionPct, motionPct === 0 ? 'Still' : `${motionPct}%`);
    setSl('bgReactivity', Math.round(c.bgReactivity * 100), c.bgReactivity === 0 ? 'Off' : `${Math.round(c.bgReactivity * 100)}%`);
    setSl('bgDim', Math.round(c.bgDim * 100), `${Math.round(c.bgDim * 100)}%`);
    const noisePct = Math.round((c.bgNoise ?? 0) * 100);
    setSl('bgNoise', noisePct, noisePct === 0 ? 'Off' : `${noisePct}%`);

    const rbPct = Math.round((c.radialBlurIntensity ?? 0.45) * 100);
    setSl('radialBlurIntensity', rbPct, rbPct === 0 ? 'Off' : `${rbPct}%`);
    const rbDetails = this.menu.querySelector('[data-radial-details]');
    if (rbDetails) rbDetails.classList.toggle('is-muted', c.radialBlurTarget === 'off');

    const stretchPct = Math.round(c.stretch * 100);
    const stretchTag = stretchPct < 96 ? `${stretchPct}% · Narrow` : stretchPct > 104 ? `${stretchPct}% · Wide` : '100%';
    setSl('stretch', stretchPct, stretchTag);
    setSl('fontSize', Math.round(c.fontSize * 100), `${Math.round(c.fontSize * 100)}%`);
    setSl('letterSpacing', Math.round(c.letterSpacing * 100), `${c.letterSpacing >= 0 ? '+' : ''}${c.letterSpacing.toFixed(2)}em`);
    setSl('textGlow', Math.round(c.textGlow * 100), c.textGlow === 0 ? 'Off' : `${Math.round(c.textGlow * 100)}%`);

    const shOp = Math.round((c.shadowOpacity ?? 0) * 100);
    setSl('shadowOpacity', shOp, shOp === 0 ? 'Off' : `${shOp}%`);
    setSl('shadowBlur', c.shadowBlur ?? 16, `${Math.round(c.shadowBlur ?? 16)}px`);
    setSl('shadowX', c.shadowX ?? 0, `${c.shadowX > 0 ? '+' : ''}${Math.round(c.shadowX ?? 0)}px`);
    setSl('shadowY', c.shadowY ?? 4, `${c.shadowY > 0 ? '+' : ''}${Math.round(c.shadowY ?? 4)}px`);

    const shadowDetails = this.menu.querySelector('[data-shadow-details]');
    if (shadowDetails) shadowDetails.classList.toggle('is-muted', shOp === 0);

    const sw = c.strokeWidth ?? 0;
    setSl('strokeWidth', Math.round(sw * 100), sw <= 0.01 ? 'Off' : `${sw.toFixed(2).replace(/\.00$/, '')}px`);

    const layoutMeta = LAYOUT_STYLES.find((x) => x.id === c.layout);
    const lDesc = this.menu.querySelector('[data-layout-desc]');
    if (lDesc) lDesc.textContent = layoutMeta?.desc || '';

    const alignField = this.menu.querySelector('[data-align-field]');
    if (alignField) alignField.hidden = !['list', 'spotlight', 'echo'].includes(c.layout);

    const advNote = this.menu.querySelector('[data-advance-note]');
    if (advNote) {
      const unit = c.granularity === 'word' ? 'word' : 'line';
      advNote.textContent = c.advanceMode === 'manual'
        ? `Click lyrics or press → / ← to step ${unit} by ${unit}.`
        : 'Follows playback automatically.';
    }

    const trNote = this.menu.querySelector('[data-transition-note]');
    if (trNote) {
      trNote.textContent = c.layout === 'list'
        ? 'Applied when lines activate; switch Appearance for full kinetic transitions.'
        : 'Controls how each word or line enters and exits.';
    }

    this.menu.querySelectorAll('[data-text-color]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.textColor.toLowerCase() === c.textColor.toLowerCase());
    });
    const tci = this.menu.querySelector('[data-text-color-input]');
    if (tci) tci.value = c.textColor;

    this.menu.querySelectorAll('.viz-chip').forEach((chip) => {
      const p = QUICK_PRESETS.find((x) => x.id === chip.dataset.preset);
      const match = p && p.patch.bgStyle === c.bgStyle && p.patch.layout === c.layout && p.patch.granularity === c.granularity && p.patch.font === c.font;
      chip.classList.toggle('is-active', Boolean(match));
    });

    this._syncScopeLabel();
    this._syncAlbumButton();
  }
}
