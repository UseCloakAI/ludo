/* Settings, laid out like the PS5's: a full-screen list of categories (icon, name, one-line description);
   opening one shows its sections down the left and that section's description and options on the right.
   Multi-value options open a dropdown beside the row: one option under another, a check on the current one. Everything here
   is live: Update Ludo installs the new version, Storage deletes games, Sound changes the mix, and so on. */
import * as disk from './disk.js';
import { channel, setChannel, canSwitch } from './channel.js';
import { account, signOut } from './account.js';
import { haptics } from './haptics.js';

const I = (d) => `<svg viewBox="0 0 24 24">${d}</svg>`;
const ICON = {
  access: I('<circle cx="12" cy="4.5" r="2"/><path d="M4 8.5l8 1.5 8-1.5M12 10v5m0 0l-3.5 6.5M12 15l3.5 6.5"/>'),
  network: I('<path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.6 16a5 5 0 0 1 6.8 0"/><circle cx="12" cy="19.3" r="1.2" class="f"/>'),
  system: I('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'),
  storage: I('<rect x="3" y="5" width="18" height="6" rx="1.6"/><rect x="3" y="13" width="18" height="6" rx="1.6"/><circle cx="7" cy="8" r=".9" class="f"/><circle cx="7" cy="16" r=".9" class="f"/>'),
  sound: I('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>'),
  screen: I('<rect x="2.5" y="4.5" width="19" height="12.5" rx="1.8"/><path d="M9 20.5h6"/>'),
  pad: I('<path d="M7 7.5h10a4.5 4.5 0 0 1 4.3 3.2l1 3.9a2.6 2.6 0 0 1-4.5 2.3L15.6 15H8.4l-2.2 1.9a2.6 2.6 0 0 1-4.5-2.3l1-3.9A4.5 4.5 0 0 1 7 7.5z"/><path d="M7 10v3M5.5 11.5h3"/><circle cx="16.5" cy="10.6" r=".8" class="f"/><circle cx="18.2" cy="12.4" r=".8" class="f"/>'),
  users: I('<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 20c.7-3.6 3.3-5.5 6.5-5.5s5.8 1.9 6.5 5.5"/><path d="M15.5 5.3a3.5 3.5 0 0 1 0 6.4M18 14.8c2 .8 3.2 2.5 3.6 5.2"/>'),
  time: I('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
};

const LS = 'ludo.settings';
export const prefs = Object.assign({ volume: 8, muted: false, clock24: false, reduceMotion: false, ambient: true, menuHaptics: true, noticeHaptics: true, perf: 'auto' }, JSON.parse(localStorage.getItem(LS) || '{}'));
// every save tells cloud sync (src/sync.js) Ludo's settings changed
export const save = () => { localStorage.setItem(LS, JSON.stringify(prefs)); dispatchEvent(new CustomEvent('ludo-save', { detail: 'ludo' })); };

export function createSettings(ctx) {
  const { el, sfx, toast, paint, dialog, games, apply } = ctx;
  const S = { open: false, level: 0, cat: 0, side: 0, zone: 'side', row: 0, net: null, info: '', pick: null };

  const pct = (j) => j && j.total ? Math.floor(j.done / j.total * 100) : 0;
  function ludoStatus() {
    const j = disk.job('ludo');
    if (j) return j.phase === 'finish' ? 'Installing…' : `Downloading ${pct(j)}%`;
    if (!disk.supported) return 'Not supported in this browser';
    if (disk.hasUpdate('ludo')) return `Version ${disk.remote('ludo').version} available`;
    if (!disk.installed('ludo')) return disk.online() ? 'Not installed' : 'Offline';
    return S.checking ? 'Checking…' : 'Up to date';
  }
  async function updateLudo() {
    if (disk.job('ludo')) return;
    if (!disk.online()) { sfx.error(); return toast('You’re offline. Connect to the internet to update.'); }
    if (!disk.hasUpdate('ludo')) {
      S.checking = true; render(); await disk.check('ludo'); S.checking = false; render();
      if (!disk.hasUpdate('ludo') && disk.installed('ludo')) return toast('Ludo is up to date');
    }
    const r = disk.remote('ludo'); if (!r) { sfx.error(); return toast('Couldn’t reach the update server'); }
    dialog({ title: 'Update Ludo', text: `Version ${r.version}${r.release?.title ? ` (${r.release.title})` : ''} is ready to download. Ludo will restart when it’s installed.${r.release?.notes?.length ? ' What’s new:' : ''}`,
      list: r.release?.notes, buttons: [{ label: 'Update', run: () => ctx.updateLudo() }, { label: 'Later' }] });
  }

  // Update Channel (src/channel.js): switch, then fetch that channel's Ludo straight away. Ludo restarts into it;
  // installed games and apps offer their own update to the new channel afterwards.
  async function switchChannel(v) {
    if (v === channel()) return;
    if (!disk.online()) { sfx.error(); return toast('You’re offline. Connect to the internet to switch channels.'); }
    const was = channel();
    setChannel(v); ctx.applyChannel();
    S.checking = true; render();
    const r = await disk.check('ludo');
    S.checking = false; render();
    if (!r) { setChannel(was); ctx.applyChannel(); sfx.error(); return toast(v === 'beta' ? 'Couldn’t reach the beta build. Try again later.' : 'Couldn’t reach the update server'); }
    dialog({ title: v === 'beta' ? 'Switch to Beta' : 'Back to Regular',
      text: v === 'beta' ? `Beta ${r.version} has unreleased features that need testing, and may have bugs. Ludo will restart when it’s installed.`
        : `Ludo ${r.version} is the version every player has. Ludo will restart when it’s installed.`,
      buttons: [{ label: 'Install', run: () => ctx.updateLudo() }, { label: 'Not Now', run: () => { setChannel(was); ctx.applyChannel(); disk.check('ludo'); render(); } }] });
  }

  // Each category: name, icon, description, then sections (name, desc, rows).
  // Row kinds: { label, sub, value() } info; + run() for an action; toggle()/set() for a switch; slider()/set() for 0..10;
  // choice()/options [[value, label], ...]/set() for a dropdown.
  const CATS = () => [
    { name: 'Users and Accounts', icon: 'users', desc: account.signedIn ? `Signed in as ${account.profile.username}` : 'Sign in or create a free Ludo account', sections: [
      { name: 'Account', desc: 'Your Ludo account: sign in, manage your details and how you get back in.', rows: account.signedIn ? [
        { label: account.profile.display_name, sub: 'Email, password, security questions', value: () => 'Manage', run: () => ctx.account() },
        { label: 'Recovery Email', sub: 'The easiest way back in if you forget your password.', value: () => account.profile.email || 'Not added', run: () => ctx.account() },
        { label: 'Sign Out', value: () => '', run: () => dialog({ title: 'Sign out of Ludo?', text: 'Games and saves on this computer stay.', buttons: [{ label: 'Sign Out', run: () => { signOut(); toast('Signed out'); render(); } }, { label: 'Cancel' }] }) },
      ] : [
        { label: 'Sign In or Create Account', sub: 'Free. No email or phone number needed. Unlocks messaging and friends.', value: () => account.guest ? 'Playing as guest' : '', run: () => ctx.account() },
      ] }] },
    { name: 'Accessibility', icon: 'access', desc: 'Reduce motion and the animated background', sections: [
      { name: 'Display and Motion', desc: 'Make Ludo calmer and lighter to run. These apply everywhere in the system.', rows: [
        { label: 'Reduce Motion', sub: 'Cut down on animation across Ludo.', toggle: () => prefs.reduceMotion, set: (v) => { prefs.reduceMotion = v; } },
        { label: 'Animated Background', sub: 'The moving light behind the home screen.', toggle: () => prefs.ambient, set: (v) => { prefs.ambient = v; } },
        { label: 'Performance Mode', sub: 'Lite cuts blur and effects so Ludo stays smooth on Chromebooks and older computers. Automatic picks for you.',
          options: [['auto', 'Automatic'], ['lite', 'Lite'], ['full', 'Full Effects']], choice: () => prefs.perf || 'auto', set: (v) => { prefs.perf = v; } },
      ] }] },
    { name: 'Network', icon: 'network', desc: 'Check your connection and how Ludo works offline', sections: [
      { name: 'Connection Status', desc: 'See whether Ludo can reach the internet. Installed games play without one.', rows: [
        { label: 'Internet', value: () => disk.online() ? 'Connected' : 'Not Connected' },
        { label: 'Test Internet Connection', value: () => S.net || '', run: testNet },
        { label: 'Offline Play', sub: 'Ludo and every installed game run with no connection. You need one to download games and updates.', value: () => disk.installed('ludo') ? 'Ready' : 'Not Ready' },
      ] }] },
    { name: 'System', icon: 'system', desc: 'System software, date and time, Ludo information', sections: [
      { name: 'System Software', desc: 'Ludo, games and apps update on their own in the background. Turn that off to install new versions yourself.', rows: [
        { label: 'Update Ludo', sub: 'Download and install the latest version of Ludo.', value: ludoStatus, run: updateLudo, hot: () => disk.hasUpdate('ludo') },
        { label: 'Automatic Updates', sub: 'Download and install updates for Ludo, games and apps in the background, never while you’re playing.', toggle: () => prefs.autoUpdate !== false, set: (v) => { prefs.autoUpdate = v; if (v) ctx.autoUpdate?.(); } },
        { label: 'Check for Updates', sub: 'Look for new versions of Ludo, games and apps now.', value: () => '', run: async () => { S.checking = true; render(); await Promise.all(['ludo', ...games.map((g) => g.id)].map(disk.check)); S.checking = false; render(); ctx.refresh(); toast(disk.hasUpdate('ludo') || games.some((g) => disk.hasUpdate(g.id)) ? 'Updates are available' : 'Everything is up to date'); } },
        ...(canSwitch() ? [{ label: 'Update Channel', sub: 'Beta gets unreleased features that need testing, before everyone else. Regular is the version every player has.',
          options: [['regular', 'Regular'], ['beta', 'Beta']], choice: () => channel(), set: (v) => switchChannel(v) }] : []),
        { label: 'Installed Version', value: () => disk.installed('ludo')?.version || 'Web' },
        { label: 'What’s New', sub: 'Release notes for the version of Ludo on this computer.', value: () => disk.installed('ludo')?.release ? disk.installed('ludo').version : '', run: () => ctx.releaseNotes('ludo') },
      ] },
      { name: 'Date and Time', desc: 'How the clock on the home screen shows the time.', rows: [
        { label: 'Time Format', options: [['12', '12-Hour (3:45 PM)'], ['24', '24-Hour (15:45)']], choice: () => prefs.clock24 ? '24' : '12', set: (v) => { prefs.clock24 = v === '24'; } },
        { label: 'Time Zone', value: () => Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, ' ') },
      ] },
      { name: 'Ludo Information', desc: 'Details about the version of Ludo on this computer.', rows: [
        { label: 'System Name', value: () => 'Ludo' },
        { label: 'System Software', value: () => disk.installed('ludo')?.version || 'Web' },
        { label: 'Build', value: () => disk.installed('ludo')?.build || '-' },
        { label: 'Installed On', value: () => disk.installed('ludo')?.built?.slice(0, 10) || '-' },
        { label: 'Browser Storage', value: () => S.info || '…' },
      ] }] },
    { name: 'Storage', icon: 'storage', desc: 'See what’s installed and free up space', sections: [
      { name: 'Ludo Storage', desc: 'Games are stored in your browser. Delete one to free up space; you can download it again any time.', rows: [
        { label: 'Used', value: () => S.info || '…', bar: true },
        { label: 'Ludo', sub: 'System software', value: () => disk.installed('ludo') ? disk.fmtSize(disk.installed('ludo').size) : 'Not installed' },
        ...games.map((g) => ({ label: g.title, sub: disk.installed(g.id) ? `Version ${disk.installed(g.id).version}` : disk.job(g.id) ? `Downloading ${pct(disk.job(g.id))}%` : 'Not installed',
          value: () => disk.installed(g.id) ? disk.fmtSize(disk.installed(g.id).size) : '',
          run: () => disk.installed(g.id) ? dialog({ title: `Delete ${g.title}?`, text: 'You can download it again from the Store.', buttons: [{ label: 'Delete', run: () => ctx.remove(g) }, { label: 'Cancel' }] }) : ctx.openStore(g) })),
      ] }] },
    { name: 'Sound', icon: 'sound', desc: 'Volume and interface sounds', sections: [
      { name: 'Volume', desc: 'Interface sounds and how loud they are. Games have their own sound settings.', rows: [
        { label: 'Sound', sub: 'Interface sounds in Ludo.', toggle: () => !prefs.muted, set: (v) => { prefs.muted = !v; } },
        { label: 'Volume', slider: () => prefs.volume, set: (v) => { prefs.volume = v; } },
      ] }] },
    { name: 'Screen and Video', icon: 'screen', desc: 'Full screen', sections: [
      { name: 'Display', desc: 'How Ludo fills your screen.', rows: [
        { label: 'Full Screen', sub: 'Press F any time to switch.', toggle: () => !!document.fullscreenElement, set: (v) => ctx.fullscreen(v) },
      ] }] },
    { name: 'Controllers', icon: 'pad', desc: 'Connected controllers and vibration', sections: [
      { name: 'General', desc: 'Controllers connected to this computer, and how they vibrate as you use Ludo.', rows: [
        ...pads().map((p) => ({ label: p.name, value: () => 'Connected' })),
        ...(pads().length ? [] : [{ label: 'No controller connected', sub: 'Connect one with a cable or Bluetooth, then press any button.' }]),
        { label: 'Test Vibration', value: () => '', run: rumble },
        { label: 'Menu Haptics', sub: 'DualSense only: a light click as you move around Ludo.', toggle: () => prefs.menuHaptics !== false, set: (v) => { prefs.menuHaptics = v; } },
        { label: 'Notification Vibration', sub: 'A buzz for notifications. Critical announcements buzz hard.', toggle: () => prefs.noticeHaptics !== false, set: (v) => { prefs.noticeHaptics = v; } },
      ] }] },
  ];
  const pads = () => (navigator.getGamepads ? [...navigator.getGamepads()] : []).filter(Boolean)
    .map((p) => ({ p, name: p.id.replace(/\s*\(.*\)\s*/g, '').trim() || 'Controller' }));
  // through haptics.js: the DualSense over WebHID, everything else through the Gamepad API
  function rumble() {
    if (haptics.test()) return;
    sfx.error();
    toast(haptics.dualsenseConnected() ? 'Pair your DualSense for vibration: turn Ludo off and on with it connected, and follow controller setup' : 'No controller with vibration connected');
  }
  async function testNet() {
    if (!disk.online()) { S.net = 'Not Connected'; sfx.netDone(false); return render(); }
    const run = S.netRun = (S.netRun || 0) + 1;
    S.net = 'Testing…'; render(); sfx.netStart();
    const t = performance.now(), wait = new Promise((r) => setTimeout(r, 2400));
    let ok = false;
    try { const r = await fetch('ludo.json?t=' + Date.now(), { cache: 'no-store' }); ok = r.ok; S.net = ok ? `Connected · ${Math.round(performance.now() - t)} ms` : 'Failed'; }
    catch (e) { S.net = 'Failed'; }
    await wait;
    if (run !== S.netRun) return;   // Settings closed mid-test: the loop is already cut, no finished sound
    sfx.netDone(ok);
    render();
  }
  async function info() {
    const u = await disk.usage();
    S.info = u.quota ? `${disk.fmtSize(u.used)} of ${disk.fmtSize(u.quota)}` : disk.fmtSize(u.used);
    S.ratio = u.quota ? u.used / u.quota : 0;
    if (S.open) render();
  }

  let cats = CATS();
  const cur = () => cats[S.cat], sec = () => cur().sections[S.side], rows = () => sec().rows;
  const esc = (x) => String(x).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  // A row's markup holds no toggle/slider state: that is applied to the live nodes in sync(), so switches
  // slide and sliders glide instead of being replaced.
  const optLabel = (r) => (r.options.find((o) => o[0] === r.choice()) || r.options[0])[1];
  function rowHtml(r, i) {
    const v = r.toggle ? `<span class="sw"><i></i></span>`
      : r.slider ? `<span class="sl"><span class="sl-track"><i></i></span><b></b></span>`
      : r.options ? `<span class="val">${esc(optLabel(r))}</span>`
      : r.value ? `<span class="val ${r.hot && r.hot() ? 'hot' : ''}">${esc(r.value())}</span>` : '';
    const bar = r.bar ? `<span class="usebar"><i></i></span>` : '';
    return `<div class="set-row ${r.run || r.options ? 'go' : ''}" data-i="${i}"><span class="lab"><b>${esc(r.label)}</b>${r.sub ? `<small>${esc(r.sub)}</small>` : ''}${bar}</span>${v}${r.run && !r.value ? '<span class="chev"></span>' : ''}</div>`;
  }

  /* The page is built once per screen (the category list, or one category), then only patched: focus
     moves never rebuild anything, so the list's scroll and the selector glide from where they are. */
  let built = '', rowsKey = '';
  function render() {
    if (!S.open) return;
    cats = CATS();
    const key = S.level === 0 ? 'top' : 'cat' + S.cat;
    if (key !== built) {
      built = key; rowsKey = ''; S.pick = null;
      if (S.level === 0) {
        el.innerHTML = `<header class="pg-head"><button class="pg-back" data-back aria-label="Back"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button><h2>Settings</h2></header>
          <div class="set-scroll"><div class="set-list">${cats.map((c, i) => `<div class="set-item" data-i="${i}"><span class="si">${ICON[c.icon]}</span><span class="lab"><b>${c.name}</b><small>${c.desc}</small></span></div>`).join('')}</div></div>`;
        el.querySelectorAll('.set-item').forEach((n) => n.addEventListener('click', () => { S.cat = +n.dataset.i; enter(); }));
      } else {
        const c = cur();
        el.innerHTML = `<header class="pg-head"><button class="pg-back" data-back aria-label="Back"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button><h2>${c.name}</h2></header>
          <div class="set-split"><nav class="set-side">${c.sections.map((x, i) => `<div class="set-sec" data-i="${i}">${esc(x.name)}</div>`).join('')}</nav><div class="set-main"></div></div>`;
        el.querySelectorAll('.set-sec').forEach((n) => n.addEventListener('click', () => { S.side = +n.dataset.i; S.zone = 'side'; S.row = 0; render(); }));
      }
      scroll(true);
    }
    if (S.level === 0) scroll(false);
    else {
      S.row = Math.max(0, Math.min(S.row, rows().length - 1));
      el.querySelectorAll('.set-sec').forEach((n, i) => n.classList.toggle('cur', i === S.side));
      const html = `${sec().desc ? `<p class="set-desc">${esc(sec().desc)}</p>` : ''}<div class="set-rows">${rows().map(rowHtml).join('')}</div>`;
      if (html !== rowsKey) {
        rowsKey = html;
        const main = el.querySelector('.set-main'); main.innerHTML = html;
        main.querySelectorAll('.set-row').forEach((n) => n.addEventListener('click', (e) => { e.stopPropagation(); if (S.pick) return closePick(); S.zone = 'main'; S.row = +n.dataset.i; press(); }));
      }
      sync();
    }
    paint();
  }
  function sync() {
    el.querySelectorAll('.set-row').forEach((n, i) => {
      const r = rows()[i]; if (!r) return;
      if (r.toggle) n.querySelector('.sw').classList.toggle('on', !!r.toggle());
      if (r.slider) { n.querySelector('.sl-track i').style.width = r.slider() * 10 + '%'; n.querySelector('.sl b').textContent = r.slider(); }
      if (r.bar) n.querySelector('.usebar i').style.width = Math.max(1, (S.ratio || 0) * 100) + '%';
      n.classList.toggle('picking', !!S.pick && S.pick.row === i);
    });
  }
  // Category list: keep the focused row in view, sliding the list (snapped in place when first built)
  // a key was pressed after the wheel or a finger moved things: back to the focused row
  addEventListener('ludo-pscroll-reset', () => {
    if (!S.open) return;
    if (S.level === 0) scroll();
    else { const f = focused(); if (f && f.closest('.set-main')) f.scrollIntoView({ block: 'nearest' }); }
  });
  function scroll(snap) {
    const list = el.querySelector('.set-list'); if (!list || list.dataset.free) return;   // wheel / finger scrolled it (pscroll.js)
    const f = list.children[S.cat];
    const y = -Math.max(0, f.offsetTop - list.parentNode.clientHeight * .45 + f.offsetHeight);
    S.listY = y;
    if (snap) { list.style.transition = 'none'; list.style.transform = `translateY(${y}px)`; list.offsetHeight; list.style.transition = ''; }
    else list.style.transform = `translateY(${y}px)`;
  }
  // Where the focused row will be once the list has finished sliding: the selector heads straight there
  // and holds still while the list moves under it (as on PS5), instead of chasing the row mid-slide.
  function targetRect() {
    const f = focused(); if (!f) return null;
    const r = f.getBoundingClientRect();
    if (S.level !== 0) return r;
    const list = el.querySelector('.set-list');
    if (list.dataset.free) return r;
    const now = new DOMMatrixReadOnly(getComputedStyle(list).transform).m42;
    return { left: r.left, top: r.top + (S.listY - now), width: r.width, height: r.height };
  }
  function focused() {
    if (!S.open) return null;
    if (S.level === 0) return el.querySelectorAll('.set-item')[S.cat];
    if (S.pick) return el.querySelectorAll('.set-pick .pk')[S.pick.i];
    return S.zone === 'side' ? el.querySelectorAll('.set-sec')[S.side] : el.querySelectorAll('.set-row')[S.row];
  }
  function enter() { S.level = 1; S.side = 0; S.zone = 'side'; S.row = 0; sfx.select(); render(); if (cur().icon === 'storage' || cur().icon === 'system') info(); }
  function change(r, v) { r.set(v); save(); apply(); render(); }
  function press() {
    const r = rows()[S.row]; if (!r) return;
    if (r.toggle) { sfx.tab(); return change(r, !r.toggle()); }
    if (r.options) { sfx.select(); return openPick(); }
    if (r.run) { sfx.select(); return r.run(); }
    sfx.bump(0);
  }

  /* Dropdown: anchored to the right edge of its row, top-aligned with it (pushed up if it would run off the
     bottom), focus starting on the current value. It sits on the page, not in the scrolling pane. */
  function openPick() {
    const r = rows()[S.row], cur = r.choice();
    S.pick = { row: S.row, i: Math.max(0, r.options.findIndex((o) => o[0] === cur)) };
    const box = document.createElement('div');
    box.className = 'set-pick'; box.setAttribute('role', 'listbox');
    box.innerHTML = r.options.map((o, i) => `<div class="pk ${o[0] === cur ? 'on' : ''}" role="option" data-i="${i}"><span class="ck"></span>${esc(o[1])}</div>`).join('');
    box.addEventListener('click', (e) => { e.stopPropagation(); const n = e.target.closest('.pk'); if (n) { S.pick.i = +n.dataset.i; pick(); } });
    el.appendChild(box);
    sync(); placePick();
    requestAnimationFrame(() => box.classList.add('in'));
    render();
  }
  function placePick() {
    const box = el.querySelector('.set-pick'), row = el.querySelectorAll('.set-row')[S.pick?.row];
    if (!box || !row) return;
    const rr = row.getBoundingClientRect(), pr = el.getBoundingClientRect(), h = box.offsetHeight, w = box.offsetWidth;
    const top = Math.min(rr.top - pr.top, pr.height - h - 24), left = rr.right - pr.left - w;
    box.style.top = Math.max(16, top) + 'px'; box.style.left = Math.max(16, left) + 'px';
  }
  function closePick(silent) {
    if (!S.pick) return;
    S.pick = null; el.querySelector('.set-pick')?.remove();
    if (!silent) sfx.back();
    sync(); render();
  }
  function pick() {
    const r = rows()[S.pick.row], o = r.options[S.pick.i];
    S.pick = null; el.querySelector('.set-pick')?.remove();
    sfx.select();
    if (o[0] !== r.choice()) change(r, o[0]); else { sync(); render(); }
  }
  function pickKey(k, mv) {
    const n = rows()[S.pick.row].options.length;
    if (k === 'ArrowDown' || k === 'ArrowUp') { const d = k === 'ArrowDown' ? 1 : -1, j = S.pick.i + d; if (j < 0 || j >= n) return mv.bump(0, d); S.pick.i = j; mv.dir(0, d); sfx.move(d); render(); }
    else if (k === 'Enter' || k === ' ') pick();
    else if (k === 'Escape' || k === 'Backspace' || k === 'ArrowLeft') closePick();
    else if (k === 'ArrowRight') mv.bump(1, 0);
    return true;
  }

  function key(k, mv) {
    if (S.pick) return pickKey(k, mv);
    const back = k === 'Escape' || k === 'Backspace';
    if (S.level === 0) {
      const n = cats.length;
      if (k === 'ArrowDown' || k === 'ArrowUp') { const d = k === 'ArrowDown' ? 1 : -1, j = S.cat + d; if (j < 0 || j >= n) return mv.bump(0, d); S.cat = j; mv.dir(0, d); sfx.move(d); render(); }
      else if (k === 'Enter' || k === ' ' || k === 'ArrowRight') enter();
      else if (back) { sfx.close(); close(); }
      else return false;
      return true;
    }
    if (S.zone === 'side') {
      const n = cur().sections.length;
      if (k === 'ArrowDown' || k === 'ArrowUp') { const d = k === 'ArrowDown' ? 1 : -1, j = S.side + d; if (j < 0 || j >= n) return mv.bump(0, d); S.side = j; S.row = 0; mv.dir(0, d); sfx.move(d); render(); }
      else if (k === 'ArrowRight' || k === 'Enter' || k === ' ') { S.zone = 'main'; S.row = 0; mv.dir(1, 0); sfx.section(1); render(); }
      else if (back || k === 'ArrowLeft') { S.level = 0; sfx.back(); render(); }
      else return false;
      return true;
    }
    const r = rows()[S.row];
    if (k === 'ArrowDown' || k === 'ArrowUp') { const d = k === 'ArrowDown' ? 1 : -1, j = S.row + d; if (j < 0 || j >= rows().length) return mv.bump(0, d); S.row = j; mv.dir(0, d); sfx.move(d); render(); }
    else if (r && r.slider && (k === 'ArrowLeft' || k === 'ArrowRight')) {
      const d = k === 'ArrowRight' ? 1 : -1, v = r.slider() + d;
      if (v < 0 || v > 10) return mv.bump(d, 0);
      change(r, v); sfx.move(d);
    }
    else if (k === 'Enter' || k === ' ') press();
    else if (back || k === 'ArrowLeft') { S.zone = 'side'; mv.dir(-1, 0); sfx.back(); render(); }
    else return false;
    return true;
  }

  function open(path) {
    closePick(true);
    S.open = true; S.level = 0; S.cat = 0;
    if (path) { cats = CATS(); const i = cats.findIndex((c) => c.name === path[0]); if (i >= 0) { S.cat = i; S.level = 1; S.side = Math.max(0, cats[i].sections.findIndex((s) => s.name === path[1])); S.zone = 'main'; S.row = 0; info(); } }
    built = ''; el.classList.add('on'); render();
  }
  function close() { closePick(true); if (S.net === 'Testing…') { S.netRun++; S.net = null; sfx.netStop(); } S.open = false; el.classList.remove('on'); ctx.closed(); }
  el.addEventListener('click', (e) => S.pick && !e.target.closest('[data-back]') && closePick());
  addEventListener('resize', () => S.pick && placePick());
  disk.onChange(() => S.open && render());
  addEventListener('online', () => S.open && render()); addEventListener('offline', () => S.open && render());
  addEventListener('gamepadconnected', () => S.open && render()); addEventListener('gamepaddisconnected', () => S.open && render());
  // Mouse: the back button / right click goes up one screen at a time
  function back() { if (S.pick) return closePick(); if (S.level) { sfx.back(); S.level = 0; render(); } else { sfx.close(); close(); } }
  // For Search: each category with its icon, and every option label in it as search words
  const catalog = () => CATS().map((c) => ({ name: c.name, desc: c.desc, icon: ICON[c.icon],
    words: c.sections.flatMap((x) => [x.name, ...x.rows.map((r) => `${r.label} ${r.sub || ''}`)]).join(' ') }));
  return { open, close, key, focused, targetRect, render, back, catalog, get level() { return S.level; }, get isOpen() { return S.open; } };
}
