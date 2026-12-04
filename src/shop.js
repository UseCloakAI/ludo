/* The Store (and the Game Library, which is the same page showing only what's installed): a featured game
   with its art, logo, size and Download / Play / Update, and a row of every game underneath. */
import * as disk from './disk.js';

export function createShop(ctx) {
  const { el, sfx, toast, paint, dialog, games } = ctx;
  const S = { open: false, mode: 'store', pick: 0, zone: 'btns', btn: 0 };
  const list = () => S.mode === 'library' ? games.filter((g) => disk.installed(g.id) || disk.job(g.id)) : games;
  const esc = (x) => String(x).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const pct = (j) => j && j.total ? Math.floor(j.done / j.total * 100) : 0;

  function buttons(g) {
    const j = disk.job(g.id), inst = disk.installed(g.id), r = disk.remote(g.id);
    if (!disk.supported) return [{ label: 'Play', run: () => ctx.play(g) }];
    if (j) return [{ label: j.phase === 'finish' ? 'Installing…' : `${inst ? 'Updating' : 'Downloading'} ${pct(j)}%`, prog: pct(j), run: () => dialog({ title: `Cancel the ${inst ? 'update' : 'download'}?`, text: inst ? 'The version you have stays installed.' : 'Nothing will be kept.', buttons: [{ label: 'Cancel Download', run: () => disk.cancel(g.id) }, { label: 'Keep Going' }] }) }];
    const b = [];
    if (inst) b.push({ label: 'Play', run: () => ctx.play(g) });
    if (inst && disk.hasUpdate(g.id)) b.push({ label: 'Update', run: () => ctx.download(g) });
    if (!inst) b.push({ label: r ? `Download · ${disk.fmtSize(r.size)}` : 'Download', run: () => ctx.download(g) });
    if (inst) b.push({ label: 'Delete', run: () => dialog({ title: `Delete ${g.title}?`, text: 'You can download it again from the Store.', buttons: [{ label: 'Delete', run: () => ctx.remove(g) }, { label: 'Cancel' }] }) });
    return b;
  }
  function status(g) {
    const j = disk.job(g.id), inst = disk.installed(g.id);
    if (j) return `${pct(j)}%`;
    if (inst && disk.hasUpdate(g.id)) return 'Update available';
    if (inst) return 'Installed';
    return 'Free';
  }

  function render() {
    if (!S.open) return;
    const L = list();
    if (!L.length) {
      el.innerHTML = `<header class="pg-head"><h2>${S.mode === 'library' ? 'Game Library' : 'Store'}</h2></header>
        <div class="shop-empty"><b>No games installed</b><small>Download games from the Store and they’ll show up here.</small><button class="btn primary" data-go>Go to Store</button></div>`;
      el.querySelector('[data-go]').addEventListener('click', () => { S.mode = 'store'; render(); });
      S.zone = 'empty'; return paint();
    }
    S.pick = Math.min(S.pick, L.length - 1);
    const g = L[S.pick], r = disk.remote(g.id) || disk.installed(g.id), B = buttons(g);
    S.btn = Math.min(S.btn, B.length - 1);
    const meta = [g.studio, g.genre, r && disk.fmtSize(r.size), disk.installed(g.id) && `Version ${disk.installed(g.id).version}`].filter(Boolean).join('  ·  ');
    el.innerHTML = `<header class="pg-head"><h2>${S.mode === 'library' ? 'Game Library' : 'Store'}</h2>${disk.online() ? '' : '<span class="pg-note">Offline</span>'}</header>
      <section class="feat">
        <div class="feat-art"><img src="${g.image}" alt=""></div>
        <div class="feat-copy">
          ${g.logo ? `<div class="feat-logo">${g.logoThe ? `<span class="bd-the">${esc(g.logoThe)}</span>` : ''}<img src="${g.logo}" alt="${esc(g.title)}"></div>` : `<h1>${esc(g.title)}</h1>`}
          <p class="feat-meta">${esc(meta)}</p>
          <p class="feat-blurb">${esc(g.blurb)}</p>
          <div class="actions">${B.map((b, i) => `<button class="btn ${i ? '' : 'primary'} ${b.prog != null ? 'prog' : ''}" style="--p:${b.prog || 0}%" data-i="${i}">${esc(b.label)}</button>`).join('')}</div>
        </div>
      </section>
      <h3 class="shop-h">${S.mode === 'library' ? 'Installed' : 'All Games'}</h3>
      <div class="shop-row">${L.map((x, i) => `<div class="shop-card ${i === S.pick ? 'cur' : ''}" data-i="${i}"><div class="sc-art"><img src="${x.icon}" alt=""></div><b>${esc(x.title)}</b><small>${esc(status(x))}</small></div>`).join('')}</div>`;
    el.querySelectorAll('.feat .btn').forEach((n) => n.addEventListener('click', () => { S.zone = 'btns'; S.btn = +n.dataset.i; act(); }));
    el.querySelectorAll('.shop-card').forEach((n) => n.addEventListener('click', () => { S.pick = +n.dataset.i; S.zone = 'btns'; S.btn = 0; render(); }));
    if (S.zone === 'empty') S.zone = 'btns';
    paint();
  }
  function focused() {
    if (!S.open) return null;
    if (S.zone === 'empty') return el.querySelector('[data-go]');
    return S.zone === 'btns' ? el.querySelectorAll('.feat .btn')[S.btn] : el.querySelectorAll('.shop-card')[S.pick];
  }
  function act() { const L = list(); if (!L.length) return; const b = buttons(L[S.pick])[S.btn]; if (b) { sfx.select(); b.run(); } }

  function key(k, mv) {
    const back = k === 'Escape' || k === 'Backspace';
    if (back) { sfx.back(); close(); return true; }
    if (S.zone === 'empty') { if (k === 'Enter' || k === ' ') { sfx.select(); S.mode = 'store'; render(); return true; } return false; }
    const n = S.zone === 'btns' ? buttons(list()[S.pick]).length : list().length;
    if (k === 'ArrowLeft' || k === 'ArrowRight') {
      const d = k === 'ArrowRight' ? 1 : -1;
      if (S.zone === 'btns') { const j = S.btn + d; if (j < 0 || j >= n) return mv.bump(d, 0); S.btn = j; }
      else { const j = S.pick + d; if (j < 0 || j >= n) return mv.bump(d, 0); S.pick = j; }
      mv.dir(d, 0); sfx.move(d); render();
    } else if (k === 'ArrowDown' || k === 'ArrowUp') {
      const z = k === 'ArrowDown' ? 'cards' : 'btns';
      if (z === S.zone) return mv.bump(0, k === 'ArrowDown' ? 1 : -1);
      S.zone = z; if (z === 'btns') S.btn = 0; mv.dir(0, k === 'ArrowDown' ? 1 : -1); sfx.section(k === 'ArrowDown' ? 1 : -1); render();
    } else if (k === 'Enter' || k === ' ') {
      if (S.zone === 'btns') act(); else { sfx.select(); S.zone = 'btns'; S.btn = 0; render(); }
    } else return false;
    return true;
  }
  function open(mode = 'store', g) {
    S.open = true; S.mode = mode; S.zone = 'btns'; S.btn = 0;
    S.pick = Math.max(0, g ? list().indexOf(g) : 0);
    el.classList.add('on'); render();
    if (mode === 'store') games.forEach((x) => disk.check(x.id));
  }
  function close() { S.open = false; el.classList.remove('on'); ctx.closed(); }
  disk.onChange(() => S.open && render());
  addEventListener('online', () => S.open && render()); addEventListener('offline', () => S.open && render());
  return { open, close, key, focused, render, get isOpen() { return S.open; } };
}
