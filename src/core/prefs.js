/* Ludo's preferences (localStorage 'ludo.settings', carried by cloud saves; `perf` and `shell` stay per device,
   see savedata.js). save() tells src/sync.js something changed. */
const LS = 'ludo.settings';
const stored = (() => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch (e) { return {}; } })();
export const prefs = Object.assign({
  shell: 'auto',            // 'auto' | 'console' | 'desktop' | 'mobile' (Settings > Interface)
  volume: 8, muted: false, uiSounds: true,
  clock24: false, reduceMotion: false, ambient: true, perf: 'auto',
  menuHaptics: true, noticeHaptics: true,
}, stored);
export const save = () => {
  try { localStorage.setItem(LS, JSON.stringify(prefs)); } catch (e) {}
  dispatchEvent(new CustomEvent('ludo-save', { detail: 'ludo' }));
};
export const calm = () => prefs.reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;
