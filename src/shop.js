/* The Store (and the Game Library: the same screen showing only what's installed). Built from the home
   screen's own parts so it feels like the rest of Ludo: the ambient background, the game's art full-bleed
   with its logo floating on the right, a row of game tiles, the hero copy and buttons, and media cards.
   The page is built once when it opens and then only patched, so the selector glides and buttons fill. */
import * as disk from './disk.js';

export function createShop(ctx) {
  const { el, sfx, toast, paint, dialog, games } = ctx;
  const S = { open: false, mode: 'store', pick: 0, zone: 'row', btn: 0 };
  const list = () => S.mode === 'library' ? games.filter((g) => disk.installed(g.id) || disk.job(g.id)) : games;
  const esc = (x) => String(x).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const pct = (j) => j && j.total ? Math.floor(j.done / j.total * 100) : 0;
  const title = () => S.mode === 'library' ? 'Game Library' : 'Store';

  function buttons(g) {
    if (!g) return [{ label: 'Go to Store', run: () => { S.mode = 'store'; build(); } }];
    const j = disk.job(g.id), inst = disk.installed(g.id), r = disk.remote(g.id);
    const del = { label: '•••', round: true, run: () => dialog({ title: g.title, text: inst ? `Version ${inst.version} · ${disk.fmtSize(inst.size)} on Ludo` : '', buttons: [
      { label: 'Check for Update', run: async () => { const x = await disk.check(g.id); toast(!x ? 'Couldn’t reach the update server' : disk.hasUpdate(g.id) ? `Version ${x.version} is available` : `${g.title} is up to date`); } },
      ...(inst ? [{ label: 'Delete', run: () => dialog({ title: `Delete ${g.title}?`, text: 'You can download it again from the Store.', buttons: [{ label: 'Delete', run: () => ctx.remove(g) }, { label: 'Cancel' }] }) }] : []),
      { label: 'Close' }] }) };
    if (!disk.supported) return [{ label: 'Play', run: () => ctx.play(g) }];
    if (j) return [{ label: j.phase === 'finish' ? 'Installing…' : `${inst ? 'Updating' : 'Downloading'} ${pct(j)}%`, prog: pct(j),
      run: () => dialog({ title: `Cancel the ${inst ? 'update' : 'download'}?`, text: inst ? 'The version you have stays installed.' : 'Nothing will be kept.', buttons: [{ label: 'Cancel Download', run: () => disk.cancel(g.id) }, { label: 'Keep Going' }] }) }, del];
    const b = [];
    if (inst) b.push({ label: 'Play', run: () => ctx.play(g) });
    if (inst && disk.hasUpdate(g.id)) b.push({ label: 'Update', run: () => ctx.download(g) });
    if (!inst) b.push({ label: r ? `Download  ·  ${disk.fmtSize(r.size)}` : 'Download', run: () => ctx.download(g) });
    b.push(del);
    return b;
  }
  function status(g) {
    const j = disk.job(g.id), inst = disk.installed(g.id);
    if (j) return `${inst ? 'Updating' : 'Downloading'} ${pct(j)}%`;
    if (inst && disk.hasUpdate(g.id)) return 'Update available';
    if (inst) return 'Installed';
    return 'Free';
  }

  // Built once per open (or when the list itself changes); everything else is patched in update().
  let builtFor = '';
  function build() {
    const L = list();
    builtFor = S.mode + ':' + L.map((g) => g.id).join();
    S.pick = Math.max(0, Math.min(S.pick, L.length - 1));
    el.innerHTML = `<header class="top"><button class="pg-back" data-back aria-label="Back"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button><nav class="tabs"><span class="tab active">${title()}</span></nav>
        <div class="status"><span class="pg-note" hidden>Offline</span></div></header>
      <div class="rowwrap"><div class="row">${L.map((g, i) => `<div class="tile" data-i="${i}" data-id="${g.id}"><div class="art img"><img src="${g.icon}" alt=""></div><span class="name">${esc(g.title)}</span><span class="tprog"><i></i></span><span class="tbadge"></span></div>`).join('')}</div></div>
      <div class="hero"><div class="hero-meta"></div><h1 class="hero-title"></h1><p class="hero-blurb"></p><div class="actions"></div></div>
      <div class="cardwrap"><div class="cards"></div></div>`;
    el.querySelectorAll('.tile').forEach((t) => t.addEventListener('click', () => { const i = +t.dataset.i; if (i === S.pick && S.zone === 'row') return enterBtns(); S.zone = 'row'; pick(i); }));
    btnSig = ''; heroFor = null;
    update();
  }
  let btnSig = '', heroFor = null;
  function update() {
    if (!S.open) return;
    const L = list();
    if (S.mode + ':' + L.map((g) => g.id).join() !== builtFor) return build();
    const g = L[S.pick];
    el.querySelector('.pg-note').hidden = disk.online();
    // tiles: selection, row slide, progress bars, update dots
    el.querySelectorAll('.tile').forEach((t, i) => {
      const id = t.dataset.id, j = disk.job(id);
      t.classList.toggle('sel', i === S.pick); t.classList.toggle('dim', i < S.pick - 1);
      t.classList.toggle('dl', !!j); if (j) t.querySelector('.tprog i').style.width = pct(j) + '%';
      t.classList.toggle('upd', disk.hasUpdate(id));
    });
    const row = el.querySelector('.row'); if (row) row.style.transform = `translateX(${-S.pick * 6.12 * ctx.vw()}px)`;
    // hero copy (swapped with the home screen's soft fade when the game changes)
    const meta = g ? [g.studio, g.genre, (disk.remote(g.id) || disk.installed(g.id)) && disk.fmtSize((disk.remote(g.id) || disk.installed(g.id)).size), status(g)].filter(Boolean).join('  |  ') : '';
    const hero = el.querySelector('.hero');
    if (heroFor !== (g ? g.id : '-')) {
      const first = heroFor === null; heroFor = g ? g.id : '-';
      const fill = () => {
        hero.querySelector('.hero-title').textContent = g ? g.title : 'No games installed';
        hero.querySelector('.hero-blurb').textContent = g ? g.blurb : 'Download games from the Store and they’ll show up here.';
        el.querySelector('.cards').innerHTML = (g && g.cards || []).map((c) => `<div class="card"><div class="bg" style="background:#111 url('${c.img}') center/cover"></div><span class="cap">${esc(c.cap)}</span></div>`).join('');
        hero.classList.remove('swap');
      };
      if (first) fill(); else { hero.classList.add('swap'); setTimeout(fill, 150); }
      g ? ctx.backdrop(g) : ctx.backdrop(null);
    }
    hero.querySelector('.hero-meta').textContent = meta;
    // buttons: rebuilt only when the set of buttons changes, otherwise labels and fill are patched
    const B = buttons(g), box = hero.querySelector('.actions');
    const sig = B.map((b) => (b.round ? 'r' : 'p') + (b.prog != null ? 'g' : '') + b.label.replace(/\d+%/, '')).join('|');
    if (sig !== btnSig) {
      btnSig = sig;
      box.innerHTML = B.map((b, i) => `<button class="btn ${b.round ? 'round' : 'primary'}" data-i="${i}"${b.round ? ' aria-label="More"' : ''}></button>`).join('');
      box.querySelectorAll('.btn').forEach((n) => n.addEventListener('click', () => { S.zone = 'btns'; S.btn = +n.dataset.i; act(); }));
    }
    S.btn = Math.min(S.btn, B.length - 1);
    box.querySelectorAll('.btn').forEach((n, i) => { n.textContent = B[i].label; n.classList.toggle('prog', B[i].prog != null); n.style.setProperty('--p', (B[i].prog || 0) + '%'); });
    if (!g) S.zone = 'btns';
    paint();
  }
  function focused() {
    if (!S.open) return null;
    return S.zone === 'btns' ? el.querySelectorAll('.actions .btn')[S.btn] : el.querySelectorAll('.tile')[S.pick];
  }
  function act() { const b = buttons(list()[S.pick])[S.btn]; if (b) { sfx.select(); b.run(); } }
  function pick(i) { S.pick = i; update(); }
  function enterBtns() { sfx.select(); S.zone = 'btns'; S.btn = 0; update(); }

  function key(k, mv) {
    const L = list(), back = k === 'Escape' || k === 'Backspace';
    if (back) {
      if (S.zone === 'btns' && L.length) { sfx.back(); S.zone = 'row'; mv.dir(0, -1); update(); return true; }
      sfx.back(); close(); return true;
    }
    if (k === 'ArrowLeft' || k === 'ArrowRight') {
      const d = k === 'ArrowRight' ? 1 : -1;
      if (S.zone === 'btns') { const j = S.btn + d; if (j < 0 || j >= buttons(L[S.pick]).length) return mv.bump(d, 0); S.btn = j; }
      else { const j = S.pick + d; if (j < 0 || j >= L.length) return mv.bump(d, 0); S.pick = j; }
      mv.dir(d, 0); sfx.move(d); update();
    } else if (k === 'ArrowDown' || k === 'ArrowUp') {
      const d = k === 'ArrowDown' ? 1 : -1, z = d > 0 ? 'btns' : 'row';
      if (z === S.zone || !L.length) return mv.bump(0, d);
      S.zone = z; S.btn = 0; mv.dir(0, d); sfx.section(d); update();
    } else if (k === 'Enter' || k === ' ') {
      if (S.zone === 'btns') act(); else enterBtns();
    } else return false;
    return true;
  }
  function open(mode = 'store', g) {
    S.open = true; S.mode = mode; S.zone = 'row'; S.btn = 0;
    S.pick = Math.max(0, g ? list().indexOf(g) : 0);
    if (g) S.zone = 'btns';
    document.body.classList.add('instore');
    el.classList.add('on'); build();
    if (mode === 'store') games.forEach((x) => disk.check(x.id));
  }
  function close() { S.open = false; el.classList.remove('on'); document.body.classList.remove('instore'); ctx.closed(); }
  disk.onChange(() => S.open && update());
  addEventListener('online', () => S.open && update()); addEventListener('offline', () => S.open && update());
  addEventListener('resize', () => S.open && update());
  return { open, close, key, focused, render: update, back: () => { sfx.back(); close(); }, get isOpen() { return S.open; } };
}
