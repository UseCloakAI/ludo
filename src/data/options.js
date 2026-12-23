/* Every setting, as data: shells/settings.js draws it (two columns on Desktop and Console, pages on Mobile) and
   search finds things in it. A row is { id, label, sub, value } plus one of: act (a press), sw + set (a switch),
   opts + cur + set (a choice), step + set (a 0 to 10 slider). */
import { S, redraw, go } from '../core/state.js';
import { prefs, save } from '../core/prefs.js';
import { on, onMenu, onAdjust, run } from '../core/actions.js';
import { dialog, toast } from '../core/overlays.js';
import { resolve } from '../core/input.js';
import { padName, kindOf } from '../setup.js';
import * as game from '../core/game.js';
import * as disk from '../disk.js';
import { channel, setChannel, canSwitch } from '../channel.js';
import { account, signOut } from '../account.js';
import { haptics } from '../haptics.js';
import { sfx } from '../sfx.js';
import { GAMES } from '../games.js';
import { P, setPriv, DM } from './people.js';
import { applyChannel, autoUpdate, updateLudo, askRemove } from './installs.js';
import { all, nameOf, size } from './titles.js';

const st = { checking: false, net: null, used: null, quota: 0 };
export const usage = st;
export async function measure() { const u = await disk.usage(); st.used = u.used; st.quota = u.quota; redraw(); }

const apply = () => { save(); dispatchEvent(new Event('ludo-prefs')); };
const set = (k, f = (v) => v) => (v) => { prefs[k] = f(v); apply(); };
export const SHELLS = [['auto', 'Automatic'], ['console', 'Console'], ['desktop', 'Desktop'], ['mobile', 'Mobile']];

function ludoStatus() {
  const j = disk.job('ludo');
  if (j) return j.phase === 'finish' ? 'Installing' : `Downloading ${j.total ? Math.floor(j.done / j.total * 100) : 0}%`;
  if (!disk.supported) return 'Not supported in this browser';
  if (st.checking) return 'Checking';
  if (disk.hasUpdate('ludo')) return `Version ${disk.remote('ludo').version} is ready`;
  return disk.installed('ludo') ? 'Up to date' : disk.online() ? 'Not installed' : 'Offline';
}
async function update() {
  if (disk.job('ludo')) return;
  if (!disk.online()) { sfx.error(); return toast('You’re offline. Connect to the internet to update.'); }
  if (!disk.hasUpdate('ludo')) {
    st.checking = true; redraw(); await disk.check('ludo'); st.checking = false; redraw();
    if (!disk.hasUpdate('ludo') && disk.installed('ludo')) return toast('Ludo is up to date');
  }
  const r = disk.remote('ludo'); if (!r) { sfx.error(); return toast('Couldn’t reach the update server'); }
  dialog({ title: `Update Ludo to ${r.version}?`, text: [r.release?.title, 'Ludo restarts when it’s installed.'].filter(Boolean).join('. '), list: r.release?.notes, buttons: [{ label: 'Update', run: updateLudo }, { label: 'Later' }] });
}
async function checkAll() {
  st.checking = true; redraw(); await Promise.all(['ludo', ...GAMES.map((g) => g.id)].map(disk.check)); st.checking = false; redraw();
  toast(['ludo', ...GAMES.map((g) => g.id)].some(disk.hasUpdate) ? 'Updates are available' : 'Everything is up to date');
}
// Update channel (src/channel.js): switch, then fetch that channel's Ludo straight away. Ludo restarts into it.
async function switchChannel(v) {
  if (v === channel()) return;
  if (!disk.online()) { sfx.error(); return toast('You’re offline. Connect to the internet to switch channels.'); }
  const was = channel(), undo = () => { setChannel(was); applyChannel(); redraw(); };
  setChannel(v); applyChannel(); st.checking = true; redraw();
  const r = await disk.check('ludo'); st.checking = false; redraw();
  if (!r) { undo(); sfx.error(); return toast(v === 'beta' ? 'Couldn’t reach the beta build. Try again later.' : 'Couldn’t reach the update server'); }
  dialog({ title: v === 'beta' ? 'Switch to Beta?' : 'Go back to Regular?', text: v === 'beta' ? `Beta ${r.version} has unreleased features that need testing, and may have bugs. Ludo restarts when it’s installed.` : `Ludo ${r.version} is the version every player has. Ludo restarts when it’s installed.`,
    buttons: [{ label: 'Install', run: updateLudo }, { label: 'Not Now', run: () => { undo(); disk.check('ludo'); } }] });
}
let netRun = 0;
async function testNet() {
  if (!disk.online()) { st.net = 'Not connected'; sfx.netDone(false); return redraw(); }
  const n = ++netRun; st.net = 'Testing'; redraw(); sfx.netStart();
  const t = performance.now(), wait = new Promise((r) => setTimeout(r, 2400)); let ok = false;
  try { ok = (await fetch('ludo.json?t=' + Date.now(), { cache: 'no-store' })).ok; st.net = ok ? `Connected, ${Math.round(performance.now() - t)} ms` : 'Failed'; } catch (e) { st.net = 'Failed'; }
  const said = st.net; st.net = 'Testing'; await wait; if (n !== netRun) return;
  st.net = said; sfx.netDone(ok); redraw();
}
export function leaveNet() { if (st.net === 'Testing') { netRun++; st.net = null; sfx.netStop(); } }
function rumble() {
  if (haptics.test()) return;
  sfx.error(); toast(haptics.dualsenseConnected() ? 'Pair your DualSense for vibration: choose Set Up a Controller' : 'No controller with vibration connected');
}
const pads = () => (navigator.getGamepads ? [...navigator.getGamepads()] : []).filter(Boolean);
const names = { console: 'Console', desktop: 'Desktop', mobile: 'Mobile' };

export const CATS = () => [
  { id: 'account', name: 'Account', icon: 'user', rows: account.signedIn ? [
    { id: 'me', label: account.profile.display_name, sub: '@' + account.profile.username, value: 'Profile', act: 'go:profile' },
    { id: 'email', label: 'Email', sub: 'Only used to get you back in. Never shown to anyone.', value: account.profile.email || 'Not added', act: 'form:email' },
    { id: 'password', label: 'Password', value: 'Change', act: 'form:password' },
    { id: 'questions', label: 'Security questions', sub: 'A second way back in if you lose your password.', value: account.profile.questions.length ? `${account.profile.questions.length} set` : 'Not set', act: 'form:questions' },
    account.profile.admin && { id: 'announce', label: 'Announcements', sub: 'Send a notice to every Ludo player.', value: 'Admin', act: 'form:announce' },
    { id: 'signout', label: 'Sign out', sub: 'Games and saves on this device stay.', act: 'signout:' },
    { id: 'delete', label: 'Delete account', sub: 'Your account, friends and messages go for good.', act: 'form:delete', danger: true },
  ] : [{ id: 'signin', label: 'Sign in or create an account', sub: 'Free, with no email or phone number needed. Unlocks messages, friends and saves on every device.', value: account.guest ? 'Playing as a guest' : '', act: 'signin:' }] },
  { id: 'interface', name: 'Interface', icon: 'layout', rows: [
    { id: 'shell', label: 'Layout', sub: prefs.shell && prefs.shell !== 'auto' ? 'Stays on this layout whatever you use.' : `Follows what you’re using. A controller opens Console, a mouse or keyboard opens Desktop, touch opens Mobile. Now: ${names[S.shell]}.`, opts: SHELLS, cur: prefs.shell || 'auto', set: set('shell') },
    document.fullscreenEnabled && { id: 'full', label: 'Full screen', sub: S.shell === 'desktop' ? 'Press F any time to switch.' : '', sw: !!document.fullscreenElement, set: () => game.toggleFullscreen(), live: true },
    { id: 'clock', label: 'Clock', opts: [['12', '12-hour (3:45 PM)'], ['24', '24-hour (15:45)']], cur: prefs.clock24 ? '24' : '12', set: set('clock24', (v) => v === '24') },
    { id: 'motion', label: 'Reduce motion', sub: 'Cut down on animation across Ludo.', sw: !!prefs.reduceMotion, set: set('reduceMotion') },
    { id: 'ambient', label: 'Moving artwork', sub: 'The slow drift behind titles in Console.', sw: prefs.ambient !== false, set: set('ambient') },
    { id: 'perf', label: 'Performance', sub: 'Lite keeps Ludo smooth on Chromebooks and older computers. Automatic picks for you.', opts: [['auto', 'Automatic'], ['lite', 'Lite'], ['full', 'Full effects']], cur: prefs.perf || 'auto', set: set('perf') },
  ] },
  { id: 'sound', name: 'Sound', icon: 'sound', rows: [
    { id: 'sound', label: 'Sound', sub: 'Everything Ludo plays. Games have their own settings.', sw: !prefs.muted, set: set('muted', (v) => !v) },
    { id: 'volume', label: 'Volume', step: prefs.volume, off: prefs.muted, set: set('volume') },
    { id: 'uisounds', label: 'Menu sounds', sub: 'Clicks, moves and switches, in every layout. Notifications still make a sound.', sw: prefs.uiSounds !== false, set: set('uiSounds') },
  ] },
  { id: 'controllers', name: 'Controllers', icon: 'pad', rows: [
    ...pads().map((p, i) => ({ id: 'pad' + i, label: padName(kindOf(p.id)), sub: p.id.replace(/\s*\(.*\)\s*/g, '').trim(), value: 'Connected' })),
    !pads().length && { id: 'nopad', label: 'No controller connected', sub: 'Plug one in or pair it over Bluetooth, then press any button on it.' },
    { id: 'pair', label: 'Set up a controller', sub: 'How to connect PlayStation, Xbox and other controllers.', act: 'pair:' },
    { id: 'rumble', label: 'Test vibration', act: 'opt:rumble' },
    { id: 'mhap', label: 'Menu haptics', sub: 'DualSense only: a light click as you move around Ludo.', sw: prefs.menuHaptics !== false, set: set('menuHaptics') },
    { id: 'nhap', label: 'Notification vibration', sub: 'Critical announcements buzz hard.', sw: prefs.noticeHaptics !== false, set: set('noticeHaptics') },
  ] },
  account.signedIn && P.ov && { id: 'privacy', name: 'Privacy', icon: 'shield', rows: [
    { id: 'dm', label: 'Who can message you', sub: 'People you’ve blocked never can.', opts: DM, cur: P.ov.prefs.dm, set: (v) => setPriv({ dm: v }) },
    { id: 'find', label: 'Show me in search', sub: 'Lets players find you by username.', sw: P.ov.prefs.find !== false, set: (v) => setPriv({ find: v }) },
    { id: 'online', label: 'Show when I’m online', sub: 'Friends see a green dot when you’re on Ludo.', sw: P.ov.prefs.online !== false, set: (v) => setPriv({ online: v }) },
    { id: 'blocked', label: 'Blocked players', value: P.ov.blocked.length || 'Nobody', act: 'go:social/privacy' },
  ] },
  { id: 'system', name: 'Updates', icon: 'update', rows: [
    { id: 'update', label: 'Update Ludo', sub: 'Download and install the latest version.', value: ludoStatus(), hot: disk.hasUpdate('ludo'), act: 'opt:update' },
    { id: 'auto', label: 'Automatic updates', sub: 'Ludo, games and apps, in the background and never while you’re playing.', sw: prefs.autoUpdate !== false, set: (v) => { set('autoUpdate')(v); if (v) autoUpdate(); } },
    { id: 'check', label: 'Check for updates', sub: 'Look for new versions of everything now.', value: st.checking ? 'Checking' : '', act: 'opt:check' },
    canSwitch() && { id: 'channel', label: 'Update channel', sub: 'Beta gets unreleased features that need testing. Regular is the version every player has.', opts: [['regular', 'Regular'], ['beta', 'Beta']], cur: channel(), set: switchChannel },
    { id: 'new', label: 'What’s new', sub: 'Release notes for the version on this device.', value: disk.installed('ludo')?.version || 'Web', act: 'release:ludo' },
  ] },
  { id: 'storage', name: 'Storage', icon: 'disk', rows: [
    { id: 'used', label: 'Used', value: st.used == null ? 'Measuring' : st.quota ? `${size(st.used)} of ${size(st.quota)}` : size(st.used), bar: st.quota ? st.used / st.quota : 0 },
    { id: 'ludo', label: 'Ludo', value: disk.installed('ludo') ? size(disk.installed('ludo').size) : 'Not installed' },
    ...all().map((t) => ({ id: 't-' + t.id, label: t.name, sub: t.here ? `Version ${t.version}` : t.job ? t.status : 'Not installed', value: t.here ? size(t.here.size) : '', act: t.here ? 'opt:delete/' + t.id : 'go:game/' + t.id, hint: t.here ? 'Delete' : '' })),
  ] },
  { id: 'network', name: 'Network', icon: 'wifi', rows: [
    { id: 'net', label: 'Internet', value: disk.online() ? 'Connected' : 'Not connected' },
    { id: 'test', label: 'Test connection', value: st.net || '', act: 'opt:net' },
    { id: 'offline', label: 'Offline play', sub: 'Ludo and everything installed run with no connection. You need one to download.', value: disk.installed('ludo') ? 'Ready' : 'Not ready' },
  ] },
  { id: 'about', name: 'About', icon: 'info', rows: [
    { id: 'ver', label: 'Version', value: disk.installed('ludo')?.version || 'Web' },
    { id: 'build', label: 'Build', value: disk.installed('ludo')?.build || 'Web' },
    { id: 'built', label: 'Built on', value: disk.installed('ludo')?.built?.slice(0, 10) || 'Unknown' },
    { id: 'tz', label: 'Time zone', value: Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, ' ') },
    { id: 'keys', label: 'Keyboard shortcuts', act: 'keys:' },
  ] },
].filter(Boolean).map((c) => ({ ...c, rows: c.rows.filter(Boolean) }));

const find = (s) => { const [c, r] = s.split('/'); return CATS().find((x) => x.id === c)?.rows.find((x) => x.id === r); };
on({
  opt: (s) => { const [k, a] = s.split('/'); sfx.select(); ({ rumble, update, check: checkAll, net: testNet, delete: () => askRemove(GAMES.find((g) => g.id === a)) })[k](); },
  flip: (s) => { const r = find(s), on = !r.sw; if (!on) sfx.toggle(false); r.set(on); if (on) sfx.toggle(true); redraw(); },
  signout: () => { sfx.select(); dialog({ title: 'Sign out of Ludo?', text: 'Games and saves on this device stay.', buttons: [{ label: 'Sign Out', run: () => { sfx.powerOff(); signOut(); toast('Signed out'); if (S.route.name === 'profile') go('home'); } }, { label: 'Cancel' }] }); },
  voltap: (s, el, ev) => { if (!Number.isFinite(ev?.clientX) || ev.detail === 0) return;   // Enter or a pad's confirm: arrows change it
    const r = el.querySelector('.track').getBoundingClientRect(); volume(Math.round(Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * 10)); },
});
onMenu({ opts: (s) => { const r = find(s); return r && { title: r.label, items: r.opts.map(([v, label]) => ({ label, on: v === r.cur, run: () => { if (v !== r.cur) r.set(v); redraw(); } })) }; } });
export function volume(v) {
  v = Math.max(0, Math.min(10, v)); if (v === prefs.volume && !prefs.muted) return sfx.bump(v ? 1 : -1);
  const up = v > prefs.volume; prefs.volume = v; prefs.muted = false; apply(); sfx.slider(v); return up;
}
onAdjust({ volume: (_, d) => volume((prefs.muted ? 0 : prefs.volume) + d) });
export const current = () => resolve();
