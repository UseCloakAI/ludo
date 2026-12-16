// Catalogue of everything the Store sells and installs: games and downloadable apps (`kind: 'app'`), all on the
// same download / license / update / launch path. Apps show on the Apps tab, games on the Games tab.
// `hue` drives the ambient background; `url` is where its build (and ludo.json) is hosted; `save` is what
// cloud saves carry (src/sync.js). `draft: true` = only on localhost, with ?dev or on the Beta channel (not ready for players).
// `inputs` = what it can be played with, when that's not "everything" (shown on its Store page).
// `fullscreen: true` = Ludo goes full screen while it runs (and lets it ask for full screen). Everything else
// opens in the window as it is; players can still switch with F or Settings > Full Screen.
import { BETA_HOST, isBeta, onBetaHost } from './channel.js';
// `beta: { url, mirrors }` = where its beta build is hosted (src/channel.js); apps built here get one automatically.
const DEV = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) || new URLSearchParams(location.search).has('dev') || isBeta() || onBetaHost();
// Apps built in this repo (apps/<id>/) are hosted by Ludo itself, next to it.
const here = (path) => new URL(`../${path}`, import.meta.url).href;
const CATALOGUE = [
  { id: 'vela-keys', title: 'The Vela Keys (Alpha)', studio: 'Cloak Studios', genre: 'Open-world crime',
    blurb: 'A disgraced harbor pilot takes one night job and finds a sunken ship\'s lost cargo in her van.',
    hue: [295, 265], url: 'https://usecloakai.github.io/Red-Light-Riviera/', fullscreen: true,
    // Beta channel: this repo's `beta` branch publishes games/vela-keys/beta.json to Ludo's private bucket;
    // testers get it through the same private delivery as the regular build (src/licenses.js, store.ts `deliver`)
    beta: { private: true },
    // Cloud save: its localStorage keys. `local` fields stay per computer (graphics suit the machine).
    save: { prefix: 'lowtide_', skip: ['lowtide_ludo', 'lowtide_slow'], local: { lowtide_settings: ['quality', 'dynRes', 'pixels', 'fps', 'fpsLimit', 'padHDFmt'] } },
    // Art: in-game shot of Tideline Pier, from the game's own loading-screen renderer (ink-and-paint pass)
    icon: 'games/vela-keys/icon.svg', image: 'games/vela-keys/art.jpg', logo: 'games/vela-keys/wordmark.svg', logoThe: 'The', fade: '#07090C',
    cards: [
      { cap: 'Tideline Pier', img: 'games/vela-keys/pier.jpg' },
      { cap: 'Marlowe Marina', img: 'games/vela-keys/marina.jpg' },
      { cap: 'Downtown', img: 'games/vela-keys/downtown.jpg' },
      { cap: 'Midtown', img: 'games/vela-keys/midtown.jpg' },
    ] },
  // Encore: in the Store for everyone (0.3.0-alpha). Keyboard, mouse and phone; no controllers.
  // Brand: brand/encore/ (sheet + assets from tools/encore/).
  { id: 'encore', kind: 'app', title: 'Encore (Beta)', studio: 'Cloak Studios', genre: 'Music',
    blurb: 'Search any song and start listening in seconds. Encore finds it, plays it, and lets you pull any part forward when you want to hear more. Keyboard, mouse and phone.',
    hue: [30, 22], url: here('apps/encore/'),
    inputs: 'Keyboard, mouse or phone only. No controllers.',
    icon: 'games/encore/icon.svg', image: 'games/encore/art.jpg', fade: '#0B0A09', cards: [] },
  // Ember & Empire: admin beta, Beta channel only (draft). Built in this repo: apps/ember-empire/.
  { id: 'ember-empire', title: 'Ember & Empire (Admin beta)', studio: 'Cloak Studios', genre: 'God sim',
    blurb: 'Make a small round world, give it a people, and watch them build something. Early build: make planets and land on them.',
    hue: [24, 90], url: here('apps/ember-empire/'), draft: true,
    icon: 'games/ember-empire/icon.svg', image: 'games/ember-empire/art.svg', fade: '#0C0B0A', cards: [] },
];
// Apps built in this repo: on the Beta channel they come from the beta build, next to beta Ludo.
const HERE = new URL('../', import.meta.url).href;
for (const g of CATALOGUE) if (!g.beta && g.url.startsWith(HERE)) g.beta = { url: new URL(g.url.slice(HERE.length), BETA_HOST).href };
export const GAMES = CATALOGUE.filter((g) => !g.draft || DEV);
export const isApp = (g) => g.kind === 'app';

// Built-in apps (part of Ludo itself, nothing to download). Downloadable apps live in GAMES with kind 'app'. None yet: the tab shows a single "No apps for now" placeholder.
export const APPS = [
  { id: 'social', title: 'Social', genre: 'Messages and snaps', blurb: 'Find friends by username, chat, and send snaps from your camera that disappear once they’re opened.', hue: [190, 250], glyph: 'social', cards: [] },
];

// Simple original glyphs for tile art (100x100 viewBox).
export const GLYPHS = {
  rlr: '<circle cx="50" cy="44" r="18" fill="#ff3b5c"/><path d="M14 78 H86" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".8"/><path d="M24 70 H76" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".45"/>',
  ghost: '<path d="M30 80 V45 a20 20 0 0 1 40 0 V80 l-7-6 -6 6 -7-6 -7 6 -6-6Z" fill="#fff" opacity=".92"/><circle cx="43" cy="47" r="3.5" fill="#0b1a2b"/><circle cx="57" cy="47" r="3.5" fill="#0b1a2b"/>',
  drift: '<path d="M14 68 C40 68 50 32 86 32" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M14 80 C44 80 56 44 86 44" stroke="#ffb347" stroke-width="3" fill="none" stroke-linecap="round" opacity=".8"/>',
  static: '<g fill="#fff">' + Array.from({length: 7}, (_, i) => `<rect x="${18 + i * 10}" y="${50 - (i % 3 + 1) * 8}" width="6" height="${(i % 3 + 1) * 16}" rx="3" opacity="${.5 + (i % 2) * .4}"/>`).join('') + '</g>',
  ledger: '<rect x="28" y="22" width="44" height="56" rx="6" fill="none" stroke="#fff" stroke-width="4"/><path d="M38 38 H62 M38 50 H62 M38 62 H52" stroke="#e7b6ff" stroke-width="4" stroke-linecap="round"/>',
  pale: '<circle cx="50" cy="52" r="6" fill="#fff"/><path d="M36 38 a20 20 0 0 0 0 28 M64 38 a20 20 0 0 1 0 28 M26 28 a34 34 0 0 0 0 48 M74 28 a34 34 0 0 1 0 48" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round" opacity=".8"/>',
  hush: '<path d="M50 20 V62" stroke="#fff" stroke-width="7" stroke-linecap="round"/><circle cx="50" cy="78" r="4" fill="#fff"/><path d="M22 50 h10 M68 50 h10" stroke="#ffd27a" stroke-width="4" stroke-linecap="round"/>',
  social: '<path d="M22 28h44a6 6 0 0 1 6 6v22a6 6 0 0 1-6 6H44l-12 10v-10h-10a6 6 0 0 1-6-6V34a6 6 0 0 1 6-6z" fill="#fff" opacity=".95"/><circle cx="34" cy="45" r="3.5" fill="#1d4f8f"/><circle cx="44" cy="45" r="3.5" fill="#1d4f8f"/><circle cx="54" cy="45" r="3.5" fill="#1d4f8f"/>',
  apps: '<g fill="none" stroke="#fff" stroke-width="4" opacity=".55"><rect x="26" y="26" width="20" height="20" rx="5"/><rect x="54" y="26" width="20" height="20" rx="5"/><rect x="26" y="54" width="20" height="20" rx="5"/><rect x="54" y="54" width="20" height="20" rx="5" stroke-dasharray="5 5"/></g>',
  music: '<path d="M40 70 V30 L70 24 V64" stroke="#fff" stroke-width="5" fill="none" stroke-linejoin="round"/><circle cx="34" cy="70" r="8" fill="#fff"/><circle cx="64" cy="64" r="8" fill="#fff"/>',
  clips: '<rect x="20" y="30" width="60" height="42" rx="8" fill="none" stroke="#fff" stroke-width="5"/><circle cx="50" cy="51" r="10" fill="#fff"/>',
  tv: '<rect x="18" y="28" width="64" height="42" rx="8" fill="none" stroke="#fff" stroke-width="5"/><path d="M45 41 L58 49 L45 57Z" fill="#fff"/><path d="M38 80 H62" stroke="#fff" stroke-width="5" stroke-linecap="round"/>',
};
