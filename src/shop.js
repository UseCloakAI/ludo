/* The Store, Browse Catalog, Game Library and Search: one full-screen page with five views, built from the
   home screen's own parts (ambient background, full-bleed art, hero copy and buttons, media cards, tiles).
   - store:   PS5 Store home — featured spotlight hero + curated horizontal shelves (Featured, Installed,
              dynamic genre shelves, and screenshots) with live backdrop preview.
   - browse:  Full catalog built to scale to many games — dynamic genre/status filter pills + responsive
              multi-column 16:9 game grid with smooth scrolling.
   - game:    One game's detail page: hero copy, Download / Play / Update, and navigable screenshots that
              open in the full-screen Media Lightbox.
   - library: Every game installed on Ludo as a grid of app icons.
   - search:  Field + on-screen keyboard (for controllers) and live results across games, Store and Settings.
   Views stack: Back returns to the previous view, and closes the page from the first one. */
import * as disk from './disk.js';
import * as lic from './licenses.js';
import { GLYPHS } from './games.js';

const KEYROWS = ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const ICO_SEARCH = '<svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5l5 5"/></svg>';
const BACK = '<button class="pg-back" data-back aria-label="Back"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>';
const STORE_TABS = [
  { id: 'store', label: 'Latest' },
  { id: 'browse', label: 'Browse' },
  { id: 'library', label: 'Library' },
];

export function createShop(ctx) {
  const { el, sfx, toast, paint, dialog, lightbox, games } = ctx;
  const S = {
    open: false, view: 'store', g: null, zone: 'btns',
    btn: 0, top: 0, row: 0, col: [], pick: 0,
    filter: 'all', fIdx: 0, media: 0,
    q: '', kr: 1, kc: 0, res: 0, stack: [],
  };
  const lib = () => games.filter((g) => !disk.supported || disk.installed(g.id) || disk.job(g.id));
  const esc = (x) => String(x).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const pct = (j) => j && j.total ? Math.floor(j.done / j.total * 100) : 0;
  const short = (t) => t.replace(/\s*\((alpha|beta)\)\s*$/i, '');
  const featured = () => games.find((g) => g.featured) || games[0];
  const $$ = (s) => [...el.querySelectorAll(s)];

  /* ---------- Buttons and status for a game (hero of the Store and of a game's page) ---------- */
  function buttons(g) {
    if (!g) return [{ label: 'Browse Store', run: () => go('browse') }];
    const j = disk.job(g.id), inst = disk.installed(g.id), r = disk.remote(g.id);
    const del = { label: '•••', round: true, run: () => dialog({ anchor: el.querySelector('.hero .actions .round'), title: g.title, text: inst ? `Version ${inst.version} · ${disk.fmtSize(inst.size)} on Ludo` : '', buttons: [
      ...((inst || r)?.release ? [{ label: 'Release Notes', run: () => ctx.releaseNotes(g.id) }] : []),
      { label: 'Check for Update', run: async () => { const x = await disk.check(g.id); toast(!x ? 'Couldn’t reach the update server' : disk.hasUpdate(g.id) ? `Version ${x.version} is available` : `${g.title} is up to date`); } },
      ...(inst ? [{ label: 'Delete', run: () => dialog({ title: `Delete ${g.title}?`, text: 'You can download it again from the Store.', buttons: [{ label: 'Delete', run: () => ctx.remove(g) }, { label: 'Cancel' }] }) }] : []),
      { label: 'Close' }] }) };
    if (lic.gated(g.id) && !lic.owns(g.id)) return [{ label: `Get  ·  ${lic.price(g.id)}`, run: () => ctx.get(g) }, del];
    if (!disk.supported) return [{ label: g.kind === 'app' ? 'Open' : 'Play', run: () => ctx.play(g) }];
    if (j) return [{ label: j.phase === 'finish' ? 'Installing…' : `${inst ? 'Updating' : 'Downloading'} ${pct(j)}%`, prog: pct(j),
      run: () => dialog({ title: `Cancel the ${inst ? 'update' : 'download'}?`, text: inst ? 'The version you have stays installed.' : 'Nothing will be kept.', buttons: [{ label: 'Cancel Download', run: () => disk.cancel(g.id) }, { label: 'Keep Going' }] }) }, del];
    const b = [];
    if (inst) b.push({ label: g.kind === 'app' ? 'Open' : 'Play', run: () => ctx.play(g) });
    if (inst && disk.hasUpdate(g.id)) b.push({ label: 'Update', run: () => ctx.download(g) });
    if (!inst) b.push({ label: r ? `Download  ·  ${disk.fmtSize(r.size)}` : 'Download', run: () => ctx.download(g) });
    b.push(del);
    return b;
  }
  function status(g) {
    const j = disk.job(g.id), inst = disk.installed(g.id);
    if (j) return `${inst ? 'Updating' : 'Downloading'} ${pct(j)}%`;
    if (inst && disk.hasUpdate(g.id)) return 'Update available';
    if (inst || !disk.supported && !lic.gated(g.id)) return 'Installed';
    if (lic.gated(g.id) && lic.owns(g.id)) return 'In your library';
    return lic.price(g.id);
  }
  function badgeKind(g) {
    const j = disk.job(g.id), inst = disk.installed(g.id);
    if (j) return 'dl';
    if (inst && disk.hasUpdate(g.id)) return 'upd';
    if (inst || !disk.supported && !lic.gated(g.id)) return 'inst';
    return 'free';
  }
  const heroG = () => S.view === 'store' ? featured() : S.view === 'game' ? S.g : null;

  /* ---------- Store shelves (scales from 1 game to dozens) ---------- */
  function rowsDef() {
    const f = featured(), R = [];
    const genres = [...new Set(games.map((g) => g.genre).filter(Boolean))];
    const primary = games.slice(0, 12).map((g) => ({ g }));
    if (games.length > 6) primary.push({ more: true, label: 'Browse All Games', sub: `${games.length} games in Store` });
    R.push({ name: games.length > 1 ? 'Featured & New' : 'All Games', items: primary });
    if (disk.supported && games.length > 1) {
      const installed = games.filter((g) => disk.installed(g.id));
      if (installed.length && installed.length < games.length) {
        R.push({ name: 'Installed on Ludo', items: installed.map((g) => ({ g })) });
      }
    }
    if (genres.length > 1) {
      genres.forEach((x) => {
        const gs = games.filter((g) => g.genre === x);
        if (gs.length) R.push({ name: x, items: gs.map((g) => ({ g })) });
      });
    }
    if (f && f.cards && f.cards.length) {
      R.push({ name: `Screenshots · ${short(f.title)}`, items: f.cards.map((c, idx) => ({ g: f, media: c, mediaIdx: idx })) });
    }
    return R;
  }

  /* ---------- Browse filters & filtered game list ---------- */
  function filtersDef() {
    const F = [{ id: 'all', label: `All (${games.length})` }];
    const genres = [...new Set(games.map((g) => g.genre).filter(Boolean))];
    genres.forEach((g) => F.push({ id: `genre:${g}`, label: g }));
    if (disk.supported) {
      const instN = games.filter((g) => disk.installed(g.id)).length;
      if (instN > 0) F.push({ id: 'installed', label: `Installed (${instN})` });
      if (instN < games.length) F.push({ id: 'available', label: `Available (${games.length - instN})` });
    }
    return F;
  }
  function browseGames() {
    if (S.filter === 'installed') return games.filter((g) => !disk.supported || disk.installed(g.id));
    if (S.filter === 'available') return games.filter((g) => disk.supported && !disk.installed(g.id));
    if (S.filter.startsWith('genre:')) { const gn = S.filter.slice(6); return games.filter((g) => g.genre === gn); }
    return games;
  }

  const gameCardHtml = (g, extraCls = '', dataAttr = '') => {
    const bg = g.image ? `background:#111 url('${g.image}') center/cover` : `background:linear-gradient(145deg,hsl(${g.hue[0]} 70% 34%),hsl(${g.hue[1]} 75% 14%))`;
    const ico = g.icon ? `<img src="${g.icon}" alt="">` : `<span class="st-ico-glyph"><svg viewBox="0 0 100 100">${GLYPHS[g.glyph] || ''}</svg></span>`;
    return `<div class="card st-game ${extraCls}" data-id="${g.id}" ${dataAttr}>
      <div class="bg" style="${bg}"></div>
      <span class="st-pill ${badgeKind(g)}">${esc(status(g))}</span>
      <span class="st-meta">${ico}<span><b>${esc(g.title)}</b><small>${esc([g.studio, g.genre].filter(Boolean).join(' · '))}</small></span></span>
    </div>`;
  };
  const cardHtml = (it) => {
    if (it.more) return `<div class="card st-game st-more"><div class="st-more-in"><b>${esc(it.label)}</b><small>${esc(it.sub)}</small></div></div>`;
    if (it.media) return `<div class="card"><div class="bg" style="background:#111 url('${it.media.img}') center/cover"></div><span class="cap">${esc(it.media.cap)}</span></div>`;
    return gameCardHtml(it.g);
  };

  /* ---------- Search ---------- */
  function searchItems() {
    const gearSvg = '<svg viewBox="0 0 24 24"><path fill-rule="evenodd" d="' + GEAR + '"/></svg>';
    const glyph = (k, bg) => `<span class="sr-ico" style="background:${bg}"><svg viewBox="0 0 100 100">${GLYPHS[k] || ''}</svg></span>`;
    return [
      ...games.map((g) => ({ title: g.title, sub: [g.genre, status(g)].join(' · '), words: [g.studio, g.genre, g.kind === 'app' ? 'app' : 'game'].join(' '),
        ico: `<span class="sr-ico"><img src="${g.icon}" alt=""></span>`, run: () => go('game', g) })),
      { title: 'Store · Latest', sub: 'Featured games and collections', words: 'shop buy download latest featured', ico: glyph('store', 'linear-gradient(145deg,#2a62c9,#1b2a6b)'), run: () => go('store') },
      { title: 'Store · Browse All', sub: `Filter and browse all ${games.length} ${games.length === 1 ? 'game' : 'games'}`, words: 'catalog browse all genres filter', ico: glyph('store', 'linear-gradient(145deg,#2a62c9,#1b2a6b)'), run: () => go('browse') },
      { title: 'Game Library', sub: 'Every game installed on Ludo', words: 'library installed games', ico: glyph('library', 'rgba(40,44,56,.9)'), run: () => go('library') },
      { title: 'Social', sub: 'Find players, chat and send snaps', words: 'friends chat message messages snap snaps camera people username dm', ico: glyph('social', 'linear-gradient(145deg,#2a86c9,#2a2f8f)'), run: () => ctx.openSocial() },
      { title: 'Settings', sub: 'Everything you can change on Ludo', words: 'options preferences', ico: `<span class="sr-ico set">${gearSvg}</span>`, run: () => ctx.openSettings() },
      ...ctx.settingsCatalog().map((c) => ({ title: c.name, sub: `Settings · ${c.desc}`, words: c.words, ico: `<span class="sr-ico set">${c.icon}</span>`, run: () => ctx.openSettings([c.name]) })),
    ];
  }
  function results() {
    const q = S.q.trim().toLowerCase(), all = searchItems();
    if (!q) return all.slice(0, Math.min(all.length, games.length + 3));
    const words = q.split(/\s+/);
    return all.map((x) => ({ x, hay: `${x.title} ${x.sub} ${x.words || ''}`.toLowerCase(), t: x.title.toLowerCase() }))
      .filter((o) => words.every((w) => o.hay.includes(w)))
      .sort((a, b) => (b.t.startsWith(q) - a.t.startsWith(q)) || (b.t.includes(q) - a.t.includes(q)))
      .map((o) => o.x);
  }
  let resKey = '', resList = [];
  function paintResults() {
    resList = results();
    const key = S.q + '|' + resList.map((r) => r.title + r.sub).join();
    if (key === resKey) return;
    resKey = key;
    S.res = Math.min(S.res, Math.max(0, resList.length - 1));
    if (S.zone === 'results' && !resList.length) S.zone = 'keys';
    el.querySelector('.sr-head').textContent = !S.q.trim() ? 'Suggested' : resList.length ? `Results for “${S.q.trim()}”` : `No results for “${S.q.trim()}”`;
    const box = el.querySelector('.sr-res');
    box.innerHTML = resList.map((r, i) => `<div class="set-item sr-item" data-i="${i}">${r.ico}<span class="lab"><b>${esc(r.title)}</b><small>${esc(r.sub)}</small></span></div>`).join('');
    box.querySelectorAll('.sr-item').forEach((n) => n.addEventListener('click', () => { S.zone = 'results'; S.res = +n.dataset.i; pressResult(); }));
  }
  function type(ch) {
    if (ch === 'del') S.q = S.q.slice(0, -1);
    else if (ch === 'clear') S.q = '';
    else if (S.q.length < 40) S.q += ch;
    const inp = el.querySelector('.sr-field input'); if (inp && inp.value !== S.q) inp.value = S.q;
    update();
  }
  function pressResult() { const r = resList[S.res]; if (r) { sfx.select(); r.run(); } }

  /* ---------- Build (once per view) ---------- */
  let built = '', btnSig = '';
  const hasTabs = () => S.view === 'store' || S.view === 'browse' || S.view === 'library';
  const head = (title, extra = '') => {
    if (hasTabs()) {
      const tabsHtml = STORE_TABS.map((t, i) => `<button class="tab${t.id === S.view ? ' active' : ''}" data-top="${i}" data-tab="${t.id}">${t.label}</button>`).join('');
      return `<header class="top">${BACK}<nav class="tabs">${tabsHtml}</nav>
        <div class="status"><span class="pg-note" hidden>Offline</span>${extra}<button class="ico gear" data-top="${STORE_TABS.length}" data-tab="search" aria-label="Search" title="Search">${ICO_SEARCH}</button></div></header>`;
    }
    return `<header class="top">${BACK}<nav class="tabs"><span class="tab active">${title}</span></nav>
      <div class="status"><span class="pg-note" hidden>Offline</span>${extra}</div></header>`;
  };
  const heroHtml = (g) => `<div class="hero"><div class="hero-meta"></div><h1 class="hero-title">${esc(g ? g.title : 'No games yet')}</h1>
    <p class="hero-blurb">${esc(g ? g.blurb : 'Download games from the Store and they’ll show up here.')}</p><div class="actions"></div></div>`;
  function sigOf() {
    if (S.view === 'browse') return `browse:${S.filter}:${browseGames().map((g) => g.id).join()}`;
    if (S.view === 'library') return `library:${lib().map((g) => g.id).join()}`;
    return S.view + ':' + (S.g ? S.g.id : '');
  }
  function wireTopNav() {
    $$('[data-top]').forEach((btn) => btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      if (!target || target === S.view) return;
      sfx.tab();
      if (target === 'search') go('search');
      else switchStoreTab(target);
    }));
  }
  function build() {
    built = sigOf(); btnSig = ''; resKey = '';
    el.dataset.view = S.view;
    const g = heroG();
    if (S.view === 'store') {
      const R = rowsDef();
      el.innerHTML = head('Store') +
        `<div class="st-scroll"><div class="st-body">
          <section class="st-hero">${heroHtml(g)}</section>
          ${R.map((r, i) => `<section class="st-row" data-r="${i}"><h3>${esc(r.name)}</h3><div class="st-track">${r.items.map(cardHtml).join('')}</div></section>`).join('')}
        </div></div>`;
      S.col = R.map((_, i) => Math.min(S.col[i] || 0, Math.max(0, R[i].items.length - 1)));
      $$('.st-row').forEach((r, ri) => r.querySelectorAll('.card').forEach((c, ci) => c.addEventListener('click', () => { S.zone = 'rows'; S.row = ri; S.col[ri] = ci; pressCard(); })));
      wireTopNav();
    } else if (S.view === 'browse') {
      const F = filtersDef(), L = browseGames();
      if (!F.some((f) => f.id === S.filter)) S.filter = 'all';
      S.fIdx = Math.max(0, F.findIndex((f) => f.id === S.filter));
      el.innerHTML = head('Browse', `<span class="lib-count">${L.length} ${L.length === 1 ? 'game' : 'games'}</span>`) +
        `<div class="st-filters">${F.map((f, i) => `<button class="btn st-chip${f.id === S.filter ? ' active' : ''}" data-fi="${i}" data-f="${esc(f.id)}">${esc(f.label)}</button>`).join('')}</div>` +
        (L.length
          ? `<div class="st-grid-scroll"><div class="st-grid">${L.map((x, i) => gameCardHtml(x, 'st-grid-card', `data-i="${i}"`)).join('')}</div></div>`
          : `<div class="st-empty"><p>No games match this filter.</p><button class="btn primary" data-reset>Show All Games</button></div>`);
      $$('.st-chip').forEach((b) => b.addEventListener('click', () => { S.filter = b.dataset.f; S.fIdx = +b.dataset.fi; S.pick = 0; sfx.tab(); build(); }));
      $$('.st-grid-card').forEach((c) => c.addEventListener('click', () => { S.zone = 'grid'; S.pick = +c.dataset.i; pressBrowseTile(); }));
      el.querySelector('[data-reset]')?.addEventListener('click', () => { S.filter = 'all'; S.pick = 0; S.zone = 'grid'; sfx.select(); build(); });
      if (!L.length && S.zone === 'grid') S.zone = 'filters';
      S.pick = Math.min(S.pick, Math.max(0, L.length - 1));
      wireTopNav();
    } else if (S.view === 'game') {
      const cards = g.cards || [];
      el.innerHTML = head('Store') + `<div class="st-spacer"></div>${heroHtml(g)}` +
        (cards.length ? `<div class="cardwrap"><div class="cards">${cards.map((c, i) => `<div class="card" data-i="${i}"><div class="bg" style="background:#111 url('${c.img}') center/cover"></div><span class="cap">${esc(c.cap)}</span></div>`).join('')}</div></div>` : '<div class="st-spacer short"></div>');
      S.media = Math.min(S.media, Math.max(0, cards.length - 1));
      $$('.cards .card').forEach((c) => c.addEventListener('click', () => { S.zone = 'media'; S.media = +c.dataset.i; pressMedia(); }));
    } else if (S.view === 'library') {
      const L = lib();
      el.innerHTML = head('Game Library', `<span class="lib-count">${L.length} ${L.length === 1 ? 'game' : 'games'}</span>`) +
        (L.length ? `<div class="lib-scroll"><div class="lib-grid">${L.map((x, i) => `<div class="tile gt" data-i="${i}" data-id="${x.id}"><div class="art img"><img src="${x.icon}" alt=""></div>
          <span class="name">${esc(x.title)}</span><span class="tprog"><i></i></span><span class="tbadge"></span></div>`).join('')}</div></div>`
          : `<div class="st-spacer"></div>${heroHtml(null)}<div class="st-spacer short"></div>`);
      $$('.lib-grid .tile').forEach((t) => t.addEventListener('click', () => { S.zone = 'grid'; S.pick = +t.dataset.i; pressTile(); }));
      if (!L.length) S.zone = 'btns';
      wireTopNav();
    } else if (S.view === 'search') {
      el.innerHTML = head('Search') + `<div class="sr-wrap">
        <div class="sr-left"><label class="sr-field">${ICO_SEARCH}<input type="text" spellcheck="false" autocomplete="off" placeholder="Search games, apps and settings" aria-label="Search"></label>
          <div class="sr-keys">${KEYROWS.map((r) => `<div class="sr-krow">${[...r].map((c) => `<button class="btn key" data-k="${c}">${c}</button>`).join('')}</div>`).join('')}
            <div class="sr-krow"><button class="btn key wide" data-k=" ">Space</button><button class="btn key mid" data-k="del">Delete</button><button class="btn key mid" data-k="clear">Clear</button></div></div></div>
        <div class="sr-right"><h3 class="sr-head"></h3><div class="sr-res"></div></div></div>`;
      const inp = el.querySelector('.sr-field input');
      inp.value = S.q;
      inp.addEventListener('input', () => { S.q = inp.value.slice(0, 40); update(); });
      inp.addEventListener('focus', () => { S.zone = 'field'; paint(); });
      $$('.sr-krow').forEach((r, ri) => r.querySelectorAll('.key').forEach((k, ci) => k.addEventListener('click', () => { S.zone = 'keys'; S.kr = ri; S.kc = ci; sfx.select(); type(k.dataset.k); })));
    }
    // Backdrop: full-bleed game art on Store & Game views; subtle ambient on Browse/Library/Search
    ctx.backdrop(S.view === 'store' || S.view === 'game' ? g : null);
    const body = el.querySelector('.st-body, .lib-grid, .st-grid'); if (body) { body.style.transition = 'none'; }
    update();
    if (body) { body.offsetHeight; body.style.transition = ''; }
  }

  /* ---------- Patch (every change: focus, progress, installs) ---------- */
  function update() {
    if (!S.open) return;
    if (sigOf() !== built) return build();
    const note = el.querySelector('.pg-note'); if (note) note.hidden = disk.online();
    const g = heroG();
    const hero = el.querySelector('.hero');
    if (hero) {
      const src = g && (disk.remote(g.id) || disk.installed(g.id));
      hero.querySelector('.hero-meta').textContent = g ? [g.studio, g.genre, g.inputs, src && disk.fmtSize(src.size), status(g)].filter(Boolean).join('  |  ') : '';
      const B = buttons(g), box = hero.querySelector('.actions');
      const sig = B.map((b) => (b.round ? 'r' : 'p') + (b.prog != null ? 'g' : '') + b.label.replace(/\d+%/, '')).join('|');
      if (sig !== btnSig) {
        btnSig = sig;
        box.innerHTML = B.map((b, i) => `<button class="btn ${b.round ? 'round' : 'primary'}" data-i="${i}"${b.round ? ' aria-label="More"' : ''}></button>`).join('');
        box.querySelectorAll('.btn').forEach((n) => n.addEventListener('click', () => { S.zone = 'btns'; S.btn = +n.dataset.i; act(); }));
      }
      S.btn = Math.min(S.btn, B.length - 1);
      box.querySelectorAll('.btn').forEach((n, i) => { n.textContent = B[i].label; n.classList.toggle('prog', B[i].prog != null); n.style.setProperty('--p', (B[i].prog || 0) + '%'); });
    }
    $$('.st-game[data-id]').forEach((c) => {
      const x = games.find((y) => y.id === c.dataset.id); if (!x) return;
      const pill = c.querySelector('.st-pill');
      if (pill) { pill.textContent = status(x); pill.className = `st-pill ${badgeKind(x)}`; }
    });
    $$('.lib-grid .tile').forEach((t) => {
      const id = t.dataset.id, j = disk.job(id);
      t.classList.toggle('dl', !!j); if (j) t.querySelector('.tprog i').style.width = pct(j) + '%';
      t.classList.toggle('upd', disk.hasUpdate(id));
    });
    if (S.view === 'store' && S.zone === 'rows') {
      const it = rowsDef()[S.row]?.items[S.col[S.row] || 0];
      if (it && it.g) ctx.backdrop(it.g);
    } else if (S.view === 'store' && g) {
      ctx.backdrop(g);
    }
    if (S.view === 'search') paintResults();
    place();
    paint();
  }

  // Slide the scrolling parts so the focused item is in view. The target is kept on the node so the
  // selector can head straight for where the item will be (see targetRect), as Settings does.
  const u = () => ctx.vw();
  function slide(node, x, y) { if (!node || node.dataset.free) return; node.dataset.tx = x; node.dataset.ty = y; node.style.transform = `translate(${x}px, ${y}px)`; }
  addEventListener('ludo-pscroll-reset', () => { if (S.open) place(); });   // a key was pressed: back to the focused item
  function place() {
    if (S.view === 'store') {
      const rows = $$('.st-row');
      const r = S.zone === 'rows' ? rows[S.row] : null;
      slide(el.querySelector('.st-body'), 0, r ? -Math.max(0, r.offsetTop - 3 * u()) : 0);
      el.classList.toggle('deep', !!r);
      rows.forEach((row, i) => {
        const cs = row.querySelectorAll('.card'), c = cs[S.col[i] || 0];
        slide(row.querySelector('.st-track'), c && cs[1] ? -Math.max(0, c.offsetLeft - cs[1].offsetLeft) : 0, 0);
      });
    } else el.classList.remove('deep');
    if (S.view === 'browse') {
      const t = $$('.st-grid-card')[S.pick], box = el.querySelector('.st-grid-scroll'), grid = el.querySelector('.st-grid');
      if (t && box && grid) {
        const maxY = Math.max(0, grid.scrollHeight - box.clientHeight + 4 * u());
        slide(grid, 0, -Math.max(0, Math.min(t.offsetTop - box.clientHeight * .28, maxY)));
      }
    }
    if (S.view === 'library') {
      const t = $$('.lib-grid .tile')[S.pick], box = el.querySelector('.lib-scroll'), grid = el.querySelector('.lib-grid');
      if (t && box && grid) {
        const maxY = Math.max(0, grid.scrollHeight - box.clientHeight + 4 * u());
        slide(grid, 0, -Math.max(0, Math.min(t.offsetTop - box.clientHeight * .35, maxY)));
      }
    }
    if (S.view === 'game') {
      const cards = el.querySelector('.cards');
      if (cards) {
        const shift = S.zone === 'media' ? Math.max(0, S.media - 2) * 20.8 * u() : 0;
        slide(cards, -shift, 0);
      }
    }
  }
  function targetRect() {
    const f = focused(); if (!f) return null;
    const r = f.getBoundingClientRect(); let dx = 0, dy = 0;
    for (let n = f.parentElement; n && n !== el; n = n.parentElement) if (n.dataset.ty != null) {
      const t = getComputedStyle(n).transform, m = t && t !== 'none' ? new DOMMatrixReadOnly(t) : { m41: 0, m42: 0 };
      dx += +n.dataset.tx - m.m41; dy += +n.dataset.ty - m.m42;
    }
    return { left: r.left + dx, top: r.top + dy, width: r.width, height: r.height };
  }

  function focused() {
    if (!S.open) return null;
    switch (S.zone) {
      case 'top': return $$('[data-top]')[S.top];
      case 'filters': return $$('.st-chip')[S.fIdx];
      case 'btns': return $$('.actions .btn')[S.btn];
      case 'rows': { const r = $$('.st-row')[S.row]; return r && r.querySelectorAll('.card')[S.col[S.row] || 0]; }
      case 'media': return $$('.cards .card')[S.media];
      case 'grid': return S.view === 'browse' ? $$('.st-grid-card')[S.pick] : $$('.lib-grid .tile')[S.pick];
      case 'keys': { const r = $$('.sr-krow')[S.kr]; return r && r.children[S.kc]; }
      case 'results': return $$('.sr-item')[S.res];
      case 'field': return el.querySelector('.sr-field');
    }
    return null;
  }

  /* ---------- Actions ---------- */
  function act() { const b = buttons(heroG())[S.btn]; if (b) { sfx.select(); b.run(); } }
  function pressCard() {
    const it = rowsDef()[S.row]?.items[S.col[S.row] || 0];
    if (!it) return;
    sfx.select();
    if (it.more) return switchStoreTab('browse');
    if (it.media && lightbox) return lightbox(it.g.cards, it.mediaIdx || 0, it.g.title);
    go('game', it.g);
  }
  function pressMedia() {
    const g = heroG();
    if (g && g.cards && g.cards.length && lightbox) { sfx.select(); lightbox(g.cards, S.media, g.title); }
  }
  function pressBrowseTile() { const g = browseGames()[S.pick]; if (g) { sfx.select(); go('game', g); } }
  function pressTile() { const g = lib()[S.pick]; if (g) { sfx.select(); go('game', g); } }
  const snap = () => ({ view: S.view, g: S.g, zone: S.zone, btn: S.btn, top: S.top, row: S.row, col: [...S.col], pick: S.pick, filter: S.filter, fIdx: S.fIdx, media: S.media, kr: S.kr, kc: S.kc, res: S.res });
  function switchStoreTab(view) {
    if (view === S.view) return;
    S.stack = [];
    show(view, null);
  }
  function show(view, g) {
    S.view = view; S.g = g || null; S.btn = 0; S.media = 0;
    const ti = STORE_TABS.findIndex((t) => t.id === view);
    S.top = ti >= 0 ? ti : 0;
    S.zone = view === 'library' ? 'grid' : view === 'browse' ? (browseGames().length ? 'grid' : 'filters') : view === 'search' ? 'keys' : 'btns';
    if (view === 'search') { S.kr = 1; S.kc = 0; S.res = 0; }
    if (view === 'library' || view === 'browse') S.pick = 0;
    if (view === 'store') { S.row = 0; S.col = []; }
    if (view === 'store' || view === 'browse' || view === 'game') games.forEach((x) => disk.check(x.id));
    build();
  }
  function go(view, g) {
    if (view === S.view && (g || null) === S.g) return;
    S.stack.push(snap());
    show(view, g);
  }
  function back() {
    const p = S.stack.pop();
    if (!p) return close();
    Object.assign(S, p); S.col = p.col;
    build();
  }

  // nearest key in another keyboard row, by horizontal position
  function nearKey(ri) {
    const cur = focused(), row = $$('.sr-krow')[ri]; if (!row) return 0;
    const cx = cur ? cur.offsetLeft + cur.offsetWidth / 2 : 0;
    let best = 0, bd = Infinity;
    [...row.children].forEach((k, i) => { const d = Math.abs(k.offsetLeft + k.offsetWidth / 2 - cx); if (d < bd) { bd = d; best = i; } });
    return best;
  }
  const gridCols = (sel) => { const t = $$(sel); if (!t.length) return 1; const y = t[0].offsetTop; return t.filter((x) => x.offsetTop === y).length; };

  /* ---------- Keys (keyboard and controller share this) ---------- */
  function key(k, mv) {
    const isBack = k === 'Escape' || (k === 'Backspace' && !(S.view === 'search' && S.q));
    if (isBack) {
      if (S.view === 'search' && document.activeElement && document.activeElement.tagName === 'INPUT') document.activeElement.blur();
      sfx.back(); back(); return true;
    }
    // L1 / R1 switches between Latest, Browse, Library tabs
    if ((k === 'TabPrev' || k === 'TabNext') && hasTabs()) {
      const i = STORE_TABS.findIndex((t) => t.id === S.view) + (k === 'TabNext' ? 1 : -1);
      if (i < 0 || i >= STORE_TABS.length) return mv.bump(k === 'TabNext' ? 1 : -1, 0);
      sfx.tab(); switchStoreTab(STORE_TABS[i].id); return true;
    }
    const dx = k === 'ArrowRight' ? 1 : k === 'ArrowLeft' ? -1 : 0, dy = k === 'ArrowDown' ? 1 : k === 'ArrowUp' ? -1 : 0;
    const enter = k === 'Enter' || (k === ' ' && S.view !== 'search');
    const moved = (x, y, section) => { mv.dir(x, y); section ? sfx.section(y || x) : sfx.move(x || y); update(); return true; };

    if (S.view === 'search') {
      if (k === 'Backspace') { type('del'); sfx.move(-1); return true; }
      if (k.length === 1) { type(k.toLowerCase()); return true; }
      if (S.zone === 'field') {
        if (enter) { if (resList.length) { S.res = 0; document.activeElement?.blur(); pressResult(); } return true; }
        if (dy > 0) { document.activeElement?.blur(); S.zone = 'keys'; S.kr = 0; S.kc = 0; return moved(0, 1, true); }
        return false;
      }
      if (S.zone === 'keys') {
        const rows = $$('.sr-krow'), n = rows[S.kr].children.length;
        if (enter) { sfx.select(); type(rows[S.kr].children[S.kc].dataset.k); return true; }
        if (dx) {
          const j = S.kc + dx;
          if (j >= n && resList.length) { S.zone = 'results'; return moved(1, 0, true); }
          if (j < 0 || j >= n) return mv.bump(dx, 0);
          S.kc = j; return moved(dx, 0);
        }
        if (dy) { const j = S.kr + dy; if (j < 0 || j >= rows.length) return mv.bump(0, dy); S.kc = nearKey(j); S.kr = j; return moved(0, dy); }
        return false;
      }
      if (S.zone === 'results') {
        if (enter) { pressResult(); return true; }
        if (dx < 0) { S.zone = 'keys'; S.kc = $$('.sr-krow')[S.kr].children.length - 1; return moved(-1, 0, true); }
        if (dy) { const j = S.res + dy; if (j < 0 || j >= resList.length) return mv.bump(0, dy); S.res = j; return moved(0, dy); }
        if (dx) return mv.bump(dx, 0);
        return false;
      }
      return false;
    }

    // Top bar navigation (Latest, Browse, Library, Search)
    if (S.zone === 'top') {
      const tops = $$('[data-top]');
      if (enter) {
        const target = tops[S.top]?.dataset.tab;
        if (target === 'search') { sfx.select(); go('search'); }
        else if (target && target !== S.view) { sfx.tab(); switchStoreTab(target); }
        else sfx.select();
        return true;
      }
      if (dx) { const j = S.top + dx; if (j < 0 || j >= tops.length) return mv.bump(dx, 0); S.top = j; return moved(dx, 0); }
      if (dy > 0) {
        if (S.view === 'browse') { S.zone = 'filters'; return moved(0, 1, true); }
        if (S.view === 'library') { S.zone = lib().length ? 'grid' : 'btns'; return moved(0, 1, true); }
        S.zone = 'btns'; S.btn = 0; return moved(0, 1, true);
      }
      if (dy < 0) return mv.bump(0, dy);
      return false;
    }

    // Browse view: filter chips + multi-column game grid
    if (S.view === 'browse') {
      const F = filtersDef(), L = browseGames();
      if (S.zone === 'filters') {
        if (enter) { S.filter = F[S.fIdx].id; S.pick = 0; sfx.tab(); build(); return true; }
        if (dx) { const j = S.fIdx + dx; if (j < 0 || j >= F.length) return mv.bump(dx, 0); S.fIdx = j; return moved(dx, 0); }
        if (dy < 0) { S.zone = 'top'; return moved(0, -1, true); }
        if (dy > 0) { if (!L.length) return mv.bump(0, 1); S.zone = 'grid'; return moved(0, 1, true); }
        return false;
      }
      if (S.zone === 'grid') {
        const n = L.length, c = gridCols('.st-grid-card');
        if (enter) { pressBrowseTile(); return true; }
        if (dx) { const j = S.pick + dx; if (j < 0 || j >= n || (dx > 0 && j % c === 0) || (dx < 0 && S.pick % c === 0)) return mv.bump(dx, 0); S.pick = j; return moved(dx, 0); }
        if (dy) {
          const j = S.pick + dy * c;
          if (j < 0) { S.zone = 'filters'; return moved(0, -1, true); }
          if (j >= n) { if (Math.floor(S.pick / c) === Math.floor((n - 1) / c)) return mv.bump(0, dy); S.pick = n - 1; }
          else S.pick = j;
          return moved(0, dy);
        }
        return false;
      }
    }

    if (S.view === 'library' && S.zone === 'grid') {
      const n = lib().length, c = gridCols('.lib-grid .tile');
      if (enter) { pressTile(); return true; }
      if (dx) { const j = S.pick + dx; if (j < 0 || j >= n || (dx > 0 && j % c === 0) || (dx < 0 && S.pick % c === 0)) return mv.bump(dx, 0); S.pick = j; return moved(dx, 0); }
      if (dy) {
        const j = S.pick + dy * c;
        if (j < 0) { S.zone = 'top'; return moved(0, -1, true); }
        if (j >= n) { if (Math.floor(S.pick / c) === Math.floor((n - 1) / c)) return mv.bump(0, dy); S.pick = n - 1; }
        else S.pick = j;
        return moved(0, dy);
      }
      return false;
    }

    // Game page screenshot strip
    if (S.view === 'game' && S.zone === 'media') {
      const n = (heroG()?.cards || []).length;
      if (enter) { pressMedia(); return true; }
      if (dx) { const j = S.media + dx; if (j < 0 || j >= n) return mv.bump(dx, 0); S.media = j; return moved(dx, 0); }
      if (dy < 0) { S.zone = 'btns'; return moved(0, -1, true); }
      if (dy > 0) return mv.bump(0, 1);
      return false;
    }

    // Store, a game's page, and the empty Library: header > hero buttons > rows / media
    const B = buttons(heroG()), R = S.view === 'store' ? rowsDef() : [];
    const mediaN = S.view === 'game' ? (heroG()?.cards || []).length : 0;
    if (enter) {
      if (S.zone === 'btns') act();
      else if (S.zone === 'rows') pressCard();
      return true;
    }
    if (dx) {
      if (S.zone === 'btns') { const j = S.btn + dx; if (j < 0 || j >= B.length) return mv.bump(dx, 0); S.btn = j; }
      else if (S.zone === 'rows') { const n = R[S.row].items.length, j = (S.col[S.row] || 0) + dx; if (j < 0 || j >= n) return mv.bump(dx, 0); S.col[S.row] = j; }
      else return mv.bump(dx, 0);
      return moved(dx, 0);
    }
    if (dy) {
      if (S.zone === 'btns') {
        if (dy < 0) { if (!hasTabs()) return mv.bump(0, dy); S.zone = 'top'; return moved(0, dy, true); }
        if (S.view === 'game' && mediaN) { S.zone = 'media'; return moved(0, dy, true); }
        if (!R.length) return mv.bump(0, dy);
        S.zone = 'rows'; S.row = 0; return moved(0, dy, true);
      }
      if (S.zone === 'rows') {
        const j = S.row + dy;
        if (j >= R.length) return mv.bump(0, dy);
        if (j < 0) { S.zone = 'btns'; S.btn = 0; } else S.row = j;
        return moved(0, dy, true);
      }
    }
    return false;
  }

  function open(view = 'store', g) {
    S.open = true; S.stack = []; S.filter = 'all';
    document.body.classList.add('instore');
    el.classList.add('on');
    if (view === 'store' && g) { S.view = ''; show('game', g); }   // "View in Store": straight to the game's page
    else { S.view = ''; show(view); }
  }
  function close() { S.open = false; el.classList.remove('on', 'deep'); document.body.classList.remove('instore'); document.activeElement?.blur?.(); ctx.closed(); }
  disk.onChange(() => S.open && update());
  addEventListener('online', () => S.open && update()); addEventListener('offline', () => S.open && update());
  addEventListener('resize', () => S.open && update());
  return { open, close, key, focused, targetRect, render: update, back: () => { sfx.back(); back(); },
    get isOpen() { return S.open; }, get typing() { return S.open && S.view === 'search'; } };
}

// A plain eight-tooth gear (evenodd: the hole is cut out). Shared with the top bar and quick menu.
export const GEAR = 'M19.19 9.54L21.76 9.82L21.76 14.18L19.19 14.46L18.83 15.34L20.44 17.36L17.36 20.44L15.34 18.83L14.46 19.19L14.18 21.76L9.82 21.76L9.54 19.19L8.66 18.83L6.64 20.44L3.56 17.36L5.17 15.34L4.81 14.46L2.24 14.18L2.24 9.82L4.81 9.54L5.17 8.66L3.56 6.64L6.64 3.56L8.66 5.17L9.54 4.81L9.82 2.24L14.18 2.24L14.46 4.81L15.34 5.17L17.36 3.56L20.44 6.64L18.83 8.66Z M12 8.4a3.6 3.6 0 1 0 0 7.2a3.6 3.6 0 1 0 0-7.2Z';
