/* Search and commands in one: titles, people, settings and things Ludo can do. A palette over the page on Desktop
   (Ctrl K or /), its own page on Console and Mobile. */
import { S, layer, openLayer, closeLayer, go, redrawNow } from '../core/state.js';
import { html, raw } from '../core/dom.js';
import { ico, key } from '../core/glyphs.js';
import { on, onField, run } from '../core/actions.js';
import { at, face, pic, ib, wait, carry } from './parts.js';
import { all, shelf, primary } from '../data/titles.js';
import { P, conversations, friends, search as searchPeople } from '../data/people.js';
import { CATS } from '../data/options.js';
import { prefs } from '../core/prefs.js';
import { account } from '../account.js';
import { sfx } from '../sfx.js';
import * as focus from '../core/focus.js';

const has = (q, ...w) => { const t = w.join(' ').toLowerCase(); return q.split(/\s+/).every((x) => t.includes(x)); };
const CMD = () => [
  ['home', 'Go to Home', 'go:home', '1'], ['library', 'Go to Library', 'go:library', '2'], ['store', 'Go to Store', 'go:store', '3'], ['social', 'Go to Social', 'go:social', '4'], ['chat', 'Go to Messages', 'go:messages'],
  ['bell', 'Show notifications', 'dock:notes'], ['gear', 'Open Settings', 'go:settings', ','], account.signedIn ? ['user', 'Your profile', 'go:profile'] : ['user', 'Sign in', 'signin:'],
  ['full', document.fullscreenElement ? 'Leave full screen' : 'Go full screen', 'full:', 'F'], [prefs.muted ? 'sound' : 'mute', prefs.muted ? 'Turn sound on' : 'Mute Ludo', 'mute:', 'M'],
  ['update', 'Check for updates', 'opt:check'], ['help', 'Keyboard shortcuts', 'keys:', '?'],
];
export function results() {
  const q = (S.text.search || '').trim().toLowerCase(), out = [];
  const title = (t) => ({ k: 't:' + t.id, t, title: t.name, text: t.g.genre, act: 'go:game/' + t.id, menu: 'title:' + t.id, tail: primary(t).label });
  const who = (u) => ({ k: 'u:' + u.username, u, title: u.display_name, text: '@' + u.username, act: 'chat:' + u.username, menu: 'person:' + u.username, tail: 'Message' });
  const cmd = ([icon, l, act, hint]) => ({ k: 'c:' + act, icon, title: l, act, hint });
  if (!q) {
    out.push(['Your titles', shelf().slice(0, 4).map(title)]);
    if (account.signedIn && friends().length) out.push(['Friends', [...friends()].sort((a, b) => b.online - a.online).slice(0, 4).map(who)]);
    out.push(['Go to', CMD().slice(1, S.shell === 'desktop' ? 12 : 7).map(cmd)]);
  } else {
    out.push(['Titles', all().filter((t) => has(q, t.name, t.g.genre, t.g.studio, t.kind)).map(title)]);
    const known = [...new Map([...friends(), ...conversations().map((c) => c.user)].map((u) => [u.username, u])).values()].filter((u) => has(q, u.display_name, u.username));
    out.push(['People', [...known, ...P.results.filter((u) => !known.some((k) => k.username === u.username))].slice(0, 6).map(who)]);
    out.push(['Settings', CATS().flatMap((c) => c.rows.filter((r) => has(q, r.label, c.name)).map((r) => ({ k: `o:${c.id}/${r.id}`, icon: c.icon, title: r.label, text: c.name, act: `toopt:${c.id}/${r.id}` }))).slice(0, 5)]);
    out.push(['Commands', CMD().filter((c) => has(q, c[1])).map(cmd)]);
  }
  return out.filter(([, L]) => L.length);
}
const item = (x, on) => html`<button class="res ${on ? 'on' : ''}" ${at('r:' + x.k, 'found:' + x.act, { menu: x.menu })}>${x.t ? html`<span class="thumb" ${carry('art', x.t.id)}>${pic(x.t)}</span>` : x.u ? face(x.u) : html`<span class="evi">${ico(x.icon)}</span>`}<span class="tx"><b>${x.title}</b>${x.text && html`<small>${x.text}</small>`}</span>${x.hint && S.shell === 'desktop' ? html`<kbd>${x.hint}</kbd>` : x.tail ? html`<em>${x.tail}</em>` : ''}</button>`;
const none = (q) => html`<p class="none big">Nothing for “${q}”. Try a title, a username or a setting.</p>`;
export function searchView(l) {
  const R = results(), q = (S.text.search || '').trim(); let n = 0;
  const list = R.length ? R.map(([h, L]) => html`<h3 data-key="h:${h}">${h}</h3><div class="rs" data-key="g:${h}" data-g="rs:${h}" data-dir="y">${L.map((x) => item(x, l && n++ === l.i))}</div>`) : P.searching ? wait('Searching') : none(q);
  return { q, list, n, field: html`<label class="flt big">${ico('search')}<input ${at('search', '', { first: true })} data-field="search" value="${S.text.search || ''}" placeholder="Titles, people, settings" aria-label="Search Ludo" maxlength="40" autocomplete="off" autocapitalize="off" spellcheck="false">${q ? ib('close', 'Clear', 'sclr', 'clear:search') : ''}</label>` };
}
export const paletteView = (l) => { const v = searchView(l); return html`<div class="scrim" data-act="shut:"></div><section class="palette" role="dialog" aria-label="Search">${v.field}<div class="pl" data-scroll="y">${v.list}</div><footer><span class="hint"><kbd>↑</kbd><kbd>↓</kbd>Move</span><span class="hint"><kbd>Enter</kbd>Open</span><span class="hint"><kbd>Esc</kbd>Close</span></footer></section>`; };

onField({ search: { input: (_, v) => { const l = layer('palette'); if (l) l.i = 0; searchPeople(v); } } });
on({
  search: () => {
    if (S.shell !== 'desktop') { sfx.open(); return go('search'); }
    if (layer('palette')) return;
    S.text.search = ''; P.results = []; sfx.open();
    const l = openLayer({ kind: 'palette', i: 0, key: (name) => {
      // Tab and controller navigation can put focus on a result or Clear.
      if (focus.current()?.dataset.field !== 'search') return false;
      const L = results().flatMap((g) => g[1]);
      if (name === 'up' || name === 'down') { const j = l.i + (name === 'down' ? 1 : -1); if (!L[j]) return true; l.i = j; sfx.move(name); redrawNow(); document.querySelector('.res.on')?.scrollIntoView({ block: 'nearest' }); return true; }
      if (name === 'enter') { if (L[l.i]) run('found:' + L[l.i].act); return true; }
      return false;
    } });
    document.querySelector('.palette input')?.focus();
  },
  found: (act, el) => { const l = layer('palette'); if (l) closeLayer(l); run(act, el); },
  clear: (f) => { S.text[f] = ''; P.results = []; P.found = ''; sfx.back(); redrawNow(); },
  toopt: (s) => {
    sfx.select(); go('settings', s.split('/')[0]);
    const n = document.querySelector(`[data-key="${CSS.escape('o:' + s)}"]`); if (!n) return;
    n.scrollIntoView({ block: 'center' }); focus.set(n, { quiet: true });
    if (!focus.keyMode()) n.animate([{ backgroundColor: '#ffffff30' }, { backgroundColor: '#ffffff00' }], { duration: 1200 });
  },
});
