/* Every icon and button symbol in the interface: one 24 grid, one 2 px stroke, square-cut where the mark is.
   ico('bell') for icons; key('ok') draws the button to press for whatever is in the player's hands right now. */
import { S } from './state.js';
import { raw } from './dom.js';

const P = {
  home: '<path d="M4 11.2 12 4.5l8 6.7V20h-5.5v-5.5h-5V20H4z"/>',
  library: '<path d="M4.5 4v16M9 4v16M13 5.2l4.6 14.6"/>',
  store: '<path d="M5 9h14l-1 11H6z"/><path d="M8.5 9V7.5a3.5 3.5 0 0 1 7 0V9"/>',
  social: '<circle cx="9" cy="8.5" r="3.5"/><path d="M2.8 19.5c.6-3.6 3-5.6 6.2-5.6s5.6 2 6.2 5.6"/><path d="M15.5 5.3a3.5 3.5 0 0 1 0 6.4M17.8 14.6c1.9.8 3 2.5 3.4 4.9"/>',
  chat: '<path d="M4 5h16v11.5H11L6.5 20.5v-4H4z"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5.5 5.5"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z"/><path d="M10 21h4"/>',
  gear: '<path d="M4 8h8.5M17.5 8H20M4 16h2.5M11.5 16H20"/><circle cx="15" cy="8" r="2.5"/><circle cx="9" cy="16" r="2.5"/>',
  play: '<path class="f" d="M7.5 5.5a1.2 1.2 0 0 1 1.9-1l8.6 6.5a1.25 1.25 0 0 1 0 2l-8.6 6.5a1.2 1.2 0 0 1-1.9-1z"/>',
  pause: '<path d="M8.5 5v14M15.5 5v14"/>',
  open: '<path d="M8 5h11v11M19 5 6 18"/>',
  down: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
  update: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3L19.5 9"/><path d="M19.5 4.5V9H15"/>',
  more: '<g class="f"><circle cx="5.5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18.5" cy="12" r="1.7"/></g>',
  back: '<path d="M14.5 5 7.5 12l7 7"/>',
  next: '<path d="m9.5 5 7 7-7 7"/>',
  drop: '<path d="m6 9.5 6 6 6-6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  user: '<circle cx="12" cy="8.5" r="4"/><path d="M4.5 20.5c.8-4 3.6-6 7.5-6s6.7 2 7.5 6"/>',
  adduser: '<circle cx="10" cy="8.5" r="4"/><path d="M2.5 20.5c.8-4 3.6-6 7.5-6 1.5 0 2.8.3 4 .9M18.5 13.5v7M15 17h7"/>',
  camera: '<path d="M3.5 7.5H8L9.5 5h5L16 7.5h4.5V19h-17z"/><circle cx="12" cy="13" r="3.5"/>',
  send: '<path d="M4 12 20 4.5 14.5 20l-3.5-6z"/><path d="m11 14 4-4.5"/>',
  sort: '<path d="M8 5v14M4.5 15.5 8 19l3.5-3.5M16 19V5M12.5 8.5 16 5l3.5 3.5"/>',
  grid: '<path d="M4.5 4.5h6v6h-6zM13.5 4.5h6v6h-6zM4.5 13.5h6v6h-6zM13.5 13.5h6v6h-6z"/>',
  list: '<path d="M4 6.5h16M4 12h16M4 17.5h16"/>',
  lock: '<path d="M5.5 10.5h13V20h-13zM8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
  globe: '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.5 2.3 3.5 5 3.5 8s-1 5.7-3.5 8c-2.5-2.3-3.5-5-3.5-8s1-5.7 3.5-8z"/>',
  wifi: '<path d="M3 9.5a13 13 0 0 1 18 0M6.2 13a8.5 8.5 0 0 1 11.6 0M9.4 16.5a4 4 0 0 1 5.2 0"/><circle class="f" cx="12" cy="19.5" r="1"/>',
  offline: '<path d="M3 9.5a13 13 0 0 1 5-3M21 9.5a13 13 0 0 0-8.5-3.7M6.2 13a8.5 8.5 0 0 1 4-2.2M9.4 16.5a4 4 0 0 1 5.2 0M4 4l16 16"/>',
  warn: '<path d="M12 4 21.5 20h-19z"/><path d="M12 10v4.5"/><circle class="f" cx="12" cy="17.3" r=".9"/>',
  info: '<circle cx="12" cy="12" r="8"/><path d="M12 11v5"/><circle class="f" cx="12" cy="8" r="1"/>',
  horn: '<path d="M4 9.5v5h3.5L17 19V5L7.5 9.5zM20 9.5v5M8 14.5 9.5 20H12"/>',
  pulse: '<path d="M3 12.5h4l2.5-6 4.5 12 3-8 1.5 2H21"/>',
  trash: '<path d="M5 7h14M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10.5 11v5M13.5 11v5"/>',
  eye: '<path d="M2.5 12c2.5-4.3 5.7-6.5 9.5-6.5s7 2.2 9.5 6.5c-2.5 4.3-5.7 6.5-9.5 6.5S5 16.3 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  pad: '<path d="M7.5 7h9c2.3 0 3.7 1.3 4.2 3.4l1 4.6c.4 2-.6 3.5-2.3 3.5-1.2 0-2-.6-2.7-1.7L15.5 15h-7l-1.2 1.8c-.7 1.1-1.5 1.7-2.7 1.7-1.7 0-2.7-1.5-2.3-3.5l1-4.6C3.8 8.3 5.2 7 7.5 7z"/><path d="M8 9.5v3M6.5 11h3"/><circle class="f" cx="16" cy="11" r="1"/>',
  keys: '<path d="M2.5 6.5h19v11h-19zM6 10h.1M9 10h.1M12 10h.1M15 10h.1M18 10h.1M7.5 14h9"/>',
  mouse: '<rect x="7" y="3.5" width="10" height="17" rx="5"/><path d="M12 7v3"/>',
  phone: '<path d="M7 3h10v18H7zM11 18h2"/>',
  screen: '<path d="M3 5h18v12H3zM8.5 20.5h7"/>',
  sound: '<path d="M4 9.5h3.5L12.5 5v14l-5-4.5H4zM16 9.2a4 4 0 0 1 0 5.6M18.5 6.5a7.5 7.5 0 0 1 0 11"/>',
  mute: '<path d="M4 9.5h3.5L12.5 5v14l-5-4.5H4zM16 9.5l5 5M21 9.5l-5 5"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  exit: '<path d="M10 4H5v16h5M14.5 8l4 4-4 4M18.5 12H9.5"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  flag: '<path d="M5.5 21V4h11l-2 4 2 4h-11"/>',
  shield: '<path d="M12 3.5 19 6v5.5c0 4.3-2.7 7.3-7 9-4.3-1.7-7-4.7-7-9V6z"/>',
  power: '<path d="M12 3.5v8M7 6.5a7.5 7.5 0 1 0 10 0"/>',
  disk: '<path d="M4 5h16v6H4zM4 13h16v6H4z"/><path d="M7 8h.1M7 16h.1"/>',
  layout: '<path d="M4 4.5h5.5v15H4zM13 4.5h2a7.5 7.5 0 0 1 0 15h-2z"/>',
  access: '<circle cx="12" cy="5" r="1.5"/><path d="M5 9l7 1 7-1M12 10v4.5L9 20.5M12 14.5l3 6"/>',
  mail: '<path d="M3.5 6h17v12.5h-17z"/><path d="m4 7 8 6.5L20 7"/>',
  key: '<circle cx="8" cy="15.5" r="4"/><path d="m11 12.5 8.5-8.5M16 7.5l3 3"/>',
  help: '<circle cx="12" cy="12" r="8"/><path d="M9.5 9.8A2.5 2.5 0 1 1 12 12.5v1"/><circle class="f" cx="12" cy="16.4" r="1"/>',
  music: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  image: '<path d="M4 5h16v14H4z"/><path d="m4 16 5-5 4 4 2.5-2.5L20 17"/><circle class="f" cx="15.5" cy="9" r="1.2"/>',
  pin: '<path d="M8 4h8l-1 6 3 3.5H6L9 10zM12 13.5V21"/>',
  notes: '<path d="M6 3.5h9l3.5 3.5v13.5H6zM9 11h6.5M9 15h6.5"/>',
};
export const ico = (n, c = '') => raw(`<svg class="i ${c}" viewBox="0 0 24 24" aria-hidden="true">${P[n] || ''}</svg>`);
export const mark = (c = '') => raw(`<svg class="mark ${c}" viewBox="0 0 100 100" aria-hidden="true"><use href="#mark"/></svg>`);

/* ---------- what to press ---------- */
const face = (id) => {                                        // drawn the way each maker prints them
  const k = S.pad;
  if (k === 'dualsense' || k === 'dualshock') return { ok: '<path d="m8 8 8 8M16 8l-8 8"/>', back: '<circle cx="12" cy="12" r="4.6"/>', options: '<path d="M7.7 7.7h8.6v8.6H7.7z"/>', alt: '<path d="m12 7 5.2 9H6.8z"/>' }[id];
  if (k === 'xbox') return `<text x="12" y="16.3">${{ ok: 'A', back: 'B', options: 'X', alt: 'Y' }[id]}</text>`;
  const at = { alt: [12, 7], back: [17, 12], ok: [12, 17], options: [7, 12] };      // unknown maker: show where it is
  return Object.entries(at).map(([n, [x, y]]) => `<circle cx="${x}" cy="${y}" r="${n === id ? 2.6 : 1.3}" class="f${n === id ? '' : ' dim'}"/>`).join('');
};
const NAMES = {
  dualsense: { prev: 'L1', next: 'R1', pageup: 'L2', pagedown: 'R2', quick: 'Create', menu: 'Options' },
  dualshock: { prev: 'L1', next: 'R1', pageup: 'L2', pagedown: 'R2', quick: 'Share', menu: 'Options' },
  xbox: { prev: 'LB', next: 'RB', pageup: 'LT', pagedown: 'RT', quick: 'View', menu: 'Menu' },
  generic: { prev: 'L1', next: 'R1', pageup: 'L2', pagedown: 'R2', quick: 'Select', menu: 'Start' },
};
const KEYS = { ok: 'Enter', back: 'Esc', options: 'Menu', alt: 'N', prev: '[', next: ']', pageup: 'PgUp', pagedown: 'PgDn', quick: '`', menu: '`' };
export const btnName = (id) => S.pad ? (NAMES[S.pad] || NAMES.generic)[id] || ({ ok: ['Cross', 'A'], back: ['Circle', 'B'], options: ['Square', 'X'], alt: ['Triangle', 'Y'] }[id] || [])[S.pad.startsWith('dual') ? 0 : 1] : KEYS[id];
export function key(id, force) {
  const m = force || (S.mod === 'pad' || (S.shell === 'console' && S.mod !== 'key' && S.pad) ? 'pad' : 'key');
  if (m === 'key') return raw(`<kbd>${KEYS[id]}</kbd>`);
  if (['ok', 'back', 'options', 'alt'].includes(id)) return raw(`<svg class="btnk" viewBox="0 0 24 24" aria-label="${btnName(id)}"><circle cx="12" cy="12" r="11"/>${face(id)}</svg>`);
  return raw(`<kbd class="pk">${(NAMES[S.pad] || NAMES.generic)[id]}</kbd>`);
}
