/* Encore lyrics visualizer configuration, typography catalog, presets, and song/album persistence. */

const STORE_KEY = 'encore_viz_v1';

export const DEFAULT_VIZ_CONFIG = Object.freeze({
  // Background
  bgStyle: 'orbs',          // 'orbs' | 'spectrogram' | 'bars' | 'gradient' | 'aura' | 'wave' | 'rings' | 'mesh' | 'solid'
  colorMode: 'album',       // 'album' | 'preset' | 'custom'
  colorPreset: 'amber',     // key in COLOR_PALETTES
  colors: ['#C26D4A', '#3B5683', '#7E4773'],
  bgMotion: 1.0,            // 0 .. 2
  bgReactivity: 0.85,       // 0 .. 1.5
  bgDim: 0.24,              // 0 .. 0.72
  bgNoise: 0.28,            // 0 .. 1 (analog film noise intensity)
  radialBlurTarget: 'off',  // 'off' | 'bg' | 'text' | 'both'
  radialBlurIntensity: 0.45,// 0 .. 1

  // Lyrics layout & motion
  layout: 'list',           // 'list' | 'scattered' | 'falling' | 'spotlight' | 'ticker' | 'echo'
  granularity: 'word',      // 'word' | 'line'
  advanceMode: 'auto',      // 'auto' | 'manual'
  transition: 'fade',       // 'fade' | 'cut' | 'blur' | 'slide-up' | 'scale' | 'slide-x' | 'tilt'
  align: 'left',            // 'left' | 'center' | 'right'

  // Typography
  font: 'space-grotesk',
  stretch: 1.0,             // 0.35 .. 2.40 (wide compress ↔ stretch range!)
  fontSize: 1.0,            // 0.75 .. 1.45
  letterSpacing: 0,         // -0.04 .. 0.14 (em)
  textCase: 'normal',       // 'normal' | 'upper' | 'lower'
  textColor: '#F2EDE4',
  textGlow: 0.28,           // 0 .. 1

  // Drop shadow
  shadowOpacity: 0.42,      // 0 .. 1
  shadowBlur: 16,           // 0 .. 48 (px)
  shadowX: 0,               // -24 .. 24 (px)
  shadowY: 4,               // -24 .. 24 (px)
  shadowColor: '#000000',

  // Stroke (outline)
  strokeWidth: 0,           // 0 .. 5 (px)
  strokeColor: '#0B0A09',
});

export const BG_STYLES = [
  { id: 'orbs', label: 'Glowing Orbs', desc: 'Apple Music orbs split by bass, vocals & highs' },
  { id: 'spectrogram', label: 'Spectrogram', desc: 'Live frequency waterfall split by bass, vocals & highs' },
  { id: 'aura', label: 'Album Aura', desc: 'Softly drifting cover art reactive to bass & vocals' },
  { id: 'bars', label: 'Audio Bars', desc: '64-band log spectrogram analyzer' },
  { id: 'gradient', label: 'Shifting Gradient', desc: 'Chromatic drift pulsing with bass & vocals' },
  { id: 'wave', label: 'Silk Ribbon', desc: 'Separate bass, vocal & treble ribbons' },
  { id: 'rings', label: 'Sonic Ripples', desc: 'Kick rings, vocal core glow & hi-hat shimmer' },
  { id: 'mesh', label: 'Aurora Veil', desc: 'Three band-driven vertical light curtains' },
  { id: 'christmas', label: 'Christmas', desc: '35mm winter hearth, fairy-light bokeh & parallax snowfall' },
  { id: 'halloween', label: 'Halloween', desc: '16mm horror mist, crimson dread pulse & drifting ash' },
  { id: 'solid', label: 'Solid Color', desc: 'Clean studio backdrop' },
];

export const LAYOUT_STYLES = [
  { id: 'list', label: 'Long List', desc: 'Classic scrolling lyric sheet' },
  { id: 'scattered', label: 'Random Places', desc: 'Safe-bounded editorial scatter' },
  { id: 'falling', label: 'Falling Text', desc: 'Cascading gravity flow' },
  { id: 'spotlight', label: 'Center Stage', desc: 'Single bold kinetic focus' },
  { id: 'ticker', label: 'Editorial Strip', desc: 'Horizontal kinetic stream' },
  { id: 'echo', label: 'Depth Echo', desc: 'Active lyric forward, past receding' },
];

export const TRANSITION_STYLES = [
  { id: 'fade', label: 'Fade in / out' },
  { id: 'cut', label: 'Cut in / out' },
  { id: 'blur', label: 'Blur in / out' },
  { id: 'slide-up', label: 'Slide up & fade' },
  { id: 'scale', label: 'Pop & scale' },
  { id: 'slide-x', label: 'Drift sideways' },
  { id: 'tilt', label: '3D kinetic tilt' },
];

export const FONT_OPTIONS = [
  { id: 'space-grotesk', label: 'Space Grotesk', stack: "'Space Grotesk', system-ui, sans-serif", weight: 700 },
  { id: 'arial', label: 'Arial', stack: "Arial, 'Helvetica Neue', Helvetica, sans-serif", weight: 700 },
  { id: 'system', label: 'SF / System Sans', stack: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', sans-serif", weight: 700 },
  { id: 'inter', label: 'Inter', stack: "'Inter', system-ui, sans-serif", weight: 700, google: 'Inter:wght@500;700;800' },
  { id: 'georgia', label: 'Georgia', stack: "Georgia, 'Times New Roman', serif", weight: 700 },
  { id: 'playfair', label: 'Playfair Display', stack: "'Playfair Display', Georgia, serif", weight: 700, google: 'Playfair+Display:wght@600;700;800' },
  { id: 'cinzel', label: 'Cinzel', stack: "'Cinzel', Georgia, serif", weight: 600, google: 'Cinzel:wght@500;600;700' },
  { id: 'syne', label: 'Syne', stack: "'Syne', sans-serif", weight: 700, google: 'Syne:wght@600;700;800' },
  { id: 'bebas', label: 'Bebas Neue', stack: "'Bebas Neue', Impact, sans-serif", weight: 400, google: 'Bebas+Neue' },
  { id: 'jetbrains', label: 'JetBrains Mono', stack: "'JetBrains Mono', ui-monospace, monospace", weight: 600, google: 'JetBrains+Mono:wght@500;700' },
  { id: 'impact', label: 'Impact', stack: "Impact, 'Arial Narrow', Haettenschweiler, sans-serif", weight: 400 },
];

export const COLOR_PALETTES = [
  { id: 'amber', label: 'Warm Studio', colors: ['#C26D4A', '#3B5683', '#7E4773', '#120D0B'] },
  { id: 'midnight', label: 'Midnight Indigo', colors: ['#3559A8', '#6B3FA0', '#1F8099', '#090D1A'] },
  { id: 'crimson', label: 'Velvet Crimson', colors: ['#B8354C', '#5E2447', '#D67B43', '#16090C'] },
  { id: 'emerald', label: 'Deep Pine', colors: ['#2C7E6B', '#1E4C6B', '#88A65E', '#081412'] },
  { id: 'sunset', label: 'Golden Dusk', colors: ['#D86B3B', '#A8385D', '#4A3478', '#150B0E'] },
  { id: 'mono', label: 'Obsidian', colors: ['#5C5750', '#35322E', '#8A8378', '#0A0908'] },
  { id: 'cobalt', label: 'Electric Blue', colors: ['#2266D9', '#00A3C4', '#4B32B3', '#070E1C'] },
  { id: 'rose', label: 'Dusty Rose', colors: ['#C46B84', '#7C4B76', '#D49A7A', '#160D12'] },
  { id: 'christmas', label: 'Winter Hearth', colors: ['#7E232E', '#D99B52', '#DFD5C3', '#08110E'] },
  { id: 'halloween', label: '16mm Horror', colors: ['#8F1922', '#7D633A', '#B8B1A6', '#070506'] },
];

export const TEXT_COLOR_SWATCHES = [
  '#F2EDE4', // Warm Ivory (default)
  '#FFFFFF', // Pure White
  '#FFD89E', // Soft Gold
  '#F6B8C8', // Blush
  '#B8DCFF', // Ice Blue
  '#B9F0D3', // Mint
];

export const QUICK_PRESETS = [
  {
    id: 'apple',
    label: 'Apple Music',
    patch: {
      bgStyle: 'orbs', colorMode: 'album', bgMotion: 1.0, bgReactivity: 0.85, bgDim: 0.24, bgNoise: 0.28,
      radialBlurTarget: 'off', radialBlurIntensity: 0.45,
      layout: 'list', granularity: 'word', transition: 'fade', align: 'left',
      font: 'space-grotesk', stretch: 1.0, fontSize: 1.0, letterSpacing: 0, textCase: 'normal', textColor: '#F2EDE4', textGlow: 0.28,
      shadowOpacity: 0.42, shadowBlur: 16, shadowX: 0, shadowY: 4, shadowColor: '#000000', strokeWidth: 0, strokeColor: '#0B0A09',
    },
  },
  {
    id: 'christmas',
    label: 'Christmas',
    patch: {
      bgStyle: 'christmas', colorMode: 'preset', colorPreset: 'christmas', bgMotion: 0.9, bgReactivity: 0.85, bgDim: 0.16, bgNoise: 0.26,
      radialBlurTarget: 'off', radialBlurIntensity: 0.35,
      layout: 'list', granularity: 'word', transition: 'fade', align: 'center',
      font: 'playfair', stretch: 1.0, fontSize: 1.04, letterSpacing: 0.01, textCase: 'normal', textColor: '#F7EFE2', textGlow: 0.40,
      shadowOpacity: 0.56, shadowBlur: 18, shadowX: 0, shadowY: 4, shadowColor: '#0A0806', strokeWidth: 0, strokeColor: '#0B0A09',
    },
  },
  {
    id: 'halloween',
    label: 'Halloween',
    patch: {
      bgStyle: 'halloween', colorMode: 'preset', colorPreset: 'halloween', bgMotion: 0.95, bgReactivity: 1.05, bgDim: 0.18, bgNoise: 0.54,
      radialBlurTarget: 'both', radialBlurIntensity: 0.28,
      layout: 'list', granularity: 'word', transition: 'blur', align: 'center',
      font: 'cinzel', stretch: 0.94, fontSize: 1.02, letterSpacing: 0.07, textCase: 'upper', textColor: '#E8DFD2', textGlow: 0.16,
      shadowOpacity: 0.82, shadowBlur: 22, shadowX: 0, shadowY: 6, shadowColor: '#000000', strokeWidth: 0, strokeColor: '#120506',
    },
  },
  {
    id: 'spec',
    label: 'Spectrogram',
    patch: {
      bgStyle: 'spectrogram', colorMode: 'album', bgMotion: 1.0, bgReactivity: 1.1, bgDim: 0.22, bgNoise: 0.24,
      radialBlurTarget: 'off', radialBlurIntensity: 0.45,
      layout: 'list', granularity: 'word', transition: 'fade', align: 'left',
      font: 'space-grotesk', stretch: 1.0, fontSize: 1.0, letterSpacing: 0, textCase: 'normal', textColor: '#FFFFFF', textGlow: 0.34,
      shadowOpacity: 0.55, shadowBlur: 18, shadowX: 0, shadowY: 4, shadowColor: '#000000', strokeWidth: 0, strokeColor: '#0B0A09',
    },
  },
  {
    id: 'poster',
    label: 'Kinetic Poster',
    patch: {
      bgStyle: 'gradient', colorMode: 'album', bgMotion: 1.15, bgReactivity: 0.95, bgDim: 0.26, bgNoise: 0.42,
      radialBlurTarget: 'off', radialBlurIntensity: 0.45,
      layout: 'scattered', granularity: 'word', transition: 'slide-up', align: 'center',
      font: 'bebas', stretch: 0.72, fontSize: 1.24, letterSpacing: 0.04, textCase: 'upper', textColor: '#FFFFFF', textGlow: 0.16,
      shadowOpacity: 0.65, shadowBlur: 0, shadowX: 5, shadowY: 6, shadowColor: '#000000', strokeWidth: 1.5, strokeColor: '#0A0908',
    },
  },
  {
    id: 'club',
    label: 'Spectrum',
    patch: {
      bgStyle: 'bars', colorMode: 'album', bgMotion: 1.1, bgReactivity: 1.25, bgDim: 0.30, bgNoise: 0.12,
      radialBlurTarget: 'off', radialBlurIntensity: 0.45,
      layout: 'spotlight', granularity: 'word', transition: 'cut', align: 'center',
      font: 'arial', stretch: 1.65, fontSize: 1.12, letterSpacing: -0.02, textCase: 'upper', textColor: '#FFFFFF', textGlow: 0.42,
      shadowOpacity: 0.5, shadowBlur: 20, shadowX: 0, shadowY: 6, shadowColor: '#000000', strokeWidth: 0, strokeColor: '#0B0A09',
    },
  },
  {
    id: 'rain',
    label: 'Falling',
    patch: {
      bgStyle: 'aura', colorMode: 'album', bgMotion: 0.85, bgReactivity: 0.7, bgDim: 0.34, bgNoise: 0.34,
      radialBlurTarget: 'off', radialBlurIntensity: 0.45,
      layout: 'falling', granularity: 'word', transition: 'blur', align: 'center',
      font: 'playfair', stretch: 1.0, fontSize: 1.05, letterSpacing: 0.01, textCase: 'normal', textColor: '#F2EDE4', textGlow: 0.35,
      shadowOpacity: 0.48, shadowBlur: 18, shadowX: 0, shadowY: 5, shadowColor: '#000000', strokeWidth: 0, strokeColor: '#0B0A09',
    },
  },
  {
    id: 'minimal',
    label: 'Editorial',
    patch: {
      bgStyle: 'solid', colorMode: 'preset', colorPreset: 'mono', bgMotion: 0.5, bgReactivity: 0.0, bgDim: 0.15, bgNoise: 0.30,
      radialBlurTarget: 'off', radialBlurIntensity: 0.45,
      layout: 'list', granularity: 'line', transition: 'fade', align: 'left',
      font: 'georgia', stretch: 1.0, fontSize: 0.98, letterSpacing: 0, textCase: 'normal', textColor: '#F2EDE4', textGlow: 0.0,
      shadowOpacity: 0, shadowBlur: 0, shadowX: 0, shadowY: 0, shadowColor: '#000000', strokeWidth: 0, strokeColor: '#0B0A09',
    },
  },
];

/* ---------- Lazy Google Font Loader ---------- */
const loadedFonts = new Set(['space-grotesk', 'arial', 'system', 'georgia', 'impact']);

export function ensureFontLoaded(fontId) {
  if (loadedFonts.has(fontId)) return;
  const opt = FONT_OPTIONS.find((f) => f.id === fontId);
  if (!opt?.google) return;
  loadedFonts.add(fontId);
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = `https://fonts.googleapis.com/css2?family=${opt.google}&display=swap`;
  document.head.appendChild(link);
}

export function fontSpec(fontId) {
  return FONT_OPTIONS.find((f) => f.id === fontId) || FONT_OPTIONS[0];
}

/* ---------- Sanitization & Palette Resolution ---------- */

const clamp = (v, lo, hi, fb) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fb;
};

const validHex = (s, fb) => (/^#[0-9a-f]{6}$/i.test(String(s || '')) ? String(s) : fb);

export function normalizeVizConfig(raw = {}) {
  const d = DEFAULT_VIZ_CONFIG;
  const inColors = Array.isArray(raw.colors) ? raw.colors : d.colors;
  const legacyNoise = typeof raw.bgGrain === 'boolean' ? (raw.bgGrain ? d.bgNoise : 0) : d.bgNoise;
  return {
    bgStyle: BG_STYLES.some((x) => x.id === raw.bgStyle) ? raw.bgStyle : d.bgStyle,
    colorMode: ['album', 'preset', 'custom'].includes(raw.colorMode) ? raw.colorMode : d.colorMode,
    colorPreset: COLOR_PALETTES.some((x) => x.id === raw.colorPreset) ? raw.colorPreset : d.colorPreset,
    colors: [
      validHex(inColors[0], d.colors[0]),
      validHex(inColors[1], d.colors[1]),
      validHex(inColors[2], d.colors[2]),
    ],
    bgMotion: clamp(raw.bgMotion, 0, 2, d.bgMotion),
    bgReactivity: clamp(raw.bgReactivity, 0, 1.5, d.bgReactivity),
    bgDim: clamp(raw.bgDim, 0, 0.72, d.bgDim),
    bgNoise: raw.bgNoise !== undefined ? clamp(raw.bgNoise, 0, 1, d.bgNoise) : legacyNoise,
    radialBlurTarget: ['off', 'bg', 'text', 'both'].includes(raw.radialBlurTarget) ? raw.radialBlurTarget : d.radialBlurTarget,
    radialBlurIntensity: clamp(raw.radialBlurIntensity, 0, 1, d.radialBlurIntensity),

    layout: LAYOUT_STYLES.some((x) => x.id === raw.layout) ? raw.layout : d.layout,
    granularity: ['word', 'line'].includes(raw.granularity) ? raw.granularity : d.granularity,
    advanceMode: ['auto', 'manual'].includes(raw.advanceMode) ? raw.advanceMode : d.advanceMode,
    transition: TRANSITION_STYLES.some((x) => x.id === raw.transition) ? raw.transition : d.transition,
    align: ['left', 'center', 'right'].includes(raw.align) ? raw.align : d.align,

    font: FONT_OPTIONS.some((x) => x.id === raw.font) ? raw.font : d.font,
    stretch: clamp(raw.stretch, 0.35, 2.4, d.stretch),
    fontSize: clamp(raw.fontSize, 0.75, 1.45, d.fontSize),
    letterSpacing: clamp(raw.letterSpacing, -0.04, 0.14, d.letterSpacing),
    textCase: ['normal', 'upper', 'lower'].includes(raw.textCase) ? raw.textCase : d.textCase,
    textColor: validHex(raw.textColor, d.textColor),
    textGlow: clamp(raw.textGlow, 0, 1, d.textGlow),

    shadowOpacity: clamp(raw.shadowOpacity, 0, 1, d.shadowOpacity),
    shadowBlur: clamp(raw.shadowBlur, 0, 48, d.shadowBlur),
    shadowX: clamp(raw.shadowX, -24, 24, d.shadowX),
    shadowY: clamp(raw.shadowY, -24, 24, d.shadowY),
    shadowColor: validHex(raw.shadowColor, d.shadowColor),

    strokeWidth: clamp(raw.strokeWidth, 0, 5, d.strokeWidth),
    strokeColor: validHex(raw.strokeColor, d.strokeColor),
  };
}

function darkenHex(hex, factor = 0.16) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  if (!m) return '#0E0C0A';
  const r = Math.round(parseInt(m[1], 16) * factor);
  const g = Math.round(parseInt(m[2], 16) * factor);
  const b = Math.round(parseInt(m[3], 16) * factor);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

export function resolveActivePalette(config, albumPalette) {
  if (config.colorMode === 'custom') {
    return [config.colors[0], config.colors[1], config.colors[2], darkenHex(config.colors[0], 0.18)];
  }
  if (config.colorMode === 'preset') {
    const p = COLOR_PALETTES.find((x) => x.id === config.colorPreset) || COLOR_PALETTES[0];
    return p.colors;
  }
  if (Array.isArray(albumPalette) && albumPalette.length >= 3) {
    return [albumPalette[0], albumPalette[1], albumPalette[2], albumPalette[3] || darkenHex(albumPalette[0], 0.16)];
  }
  // Fallback when album art isn't available yet: warm studio palette matching Encore's aesthetic
  return COLOR_PALETTES[0].colors;
}

/* ---------- Song & Album Persistence ---------- */

const foldKey = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

export function songVizKey(entry) {
  if (!entry) return null;
  return entry.id ? `s:${entry.id}` : `t:${foldKey(entry.active?.title || entry.query)}|${foldKey(entry.active?.artist)}`;
}

export function albumVizKey(artInfo, entry) {
  if (artInfo?.albumId) return `aid:${artInfo.albumId}`;
  const album = artInfo?.album || entry?.target?.album;
  const artist = artInfo?.artist || entry?.active?.artist;
  if (album) return `an:${foldKey(album)}|${foldKey(artist)}`;
  return null;
}

function readStore() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return { songs: {}, albums: {} };
    const p = JSON.parse(raw);
    return {
      songs: p && typeof p.songs === 'object' && p.songs ? p.songs : {},
      albums: p && typeof p.albums === 'object' && p.albums ? p.albums : {},
    };
  } catch {
    return { songs: {}, albums: {} };
  }
}

function writeStore(store) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch {}
}

export function loadVizConfig(entry, artInfo) {
  const store = readStore();
  const sk = songVizKey(entry);
  const ak = albumVizKey(artInfo, entry);
  if (sk && store.songs[sk]) {
    return { config: normalizeVizConfig(store.songs[sk]), scope: 'song' };
  }
  if (ak && store.albums[ak]) {
    return { config: normalizeVizConfig(store.albums[ak]), scope: 'album' };
  }
  return { config: normalizeVizConfig(DEFAULT_VIZ_CONFIG), scope: 'default' };
}

export function saveSongVizConfig(entry, config) {
  const sk = songVizKey(entry);
  if (!sk) return;
  const store = readStore();
  store.songs[sk] = normalizeVizConfig(config);
  writeStore(store);
}

export function resetSongVizConfig(entry, artInfo) {
  const sk = songVizKey(entry);
  const store = readStore();
  if (sk) delete store.songs[sk];
  writeStore(store);
  const ak = albumVizKey(artInfo, entry);
  if (ak && store.albums[ak]) {
    return { config: normalizeVizConfig(store.albums[ak]), scope: 'album' };
  }
  return { config: normalizeVizConfig(DEFAULT_VIZ_CONFIG), scope: 'default' };
}

/**
 * Applies a visualizer configuration to an entire album and clears any conflicting per-song
 * overrides for library entries belonging to that same album so every track updates at once.
 */
export function applyAlbumVizConfig(artInfo, entry, config, matchingSongKeys = []) {
  const ak = albumVizKey(artInfo, entry);
  if (!ak) return false;
  const store = readStore();
  const clean = normalizeVizConfig(config);
  store.albums[ak] = clean;
  const currentKey = songVizKey(entry);
  if (currentKey) delete store.songs[currentKey];
  for (const sk of matchingSongKeys) {
    if (sk) delete store.songs[sk];
  }
  writeStore(store);
  return true;
}
