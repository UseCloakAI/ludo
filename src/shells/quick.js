import { S, layer } from '../core/state.js';
import { html, raw } from '../core/dom.js';
import { ico, mark, key } from '../core/glyphs.js';
import { at, pic, logo, wait, play } from './parts.js';
import { byId, info } from '../data/titles.js';
import { running, inGame, noun } from '../core/game.js';
import { prefs } from '../core/prefs.js';

const row = (k, icon, label, act, o = {}) => html`<button class="mi ${o.danger ? 'danger' : ''}" ${at(k, act, o)}>${ico(icon)}<span>${label}</span>${o.hint ? html`<em>${o.hint}</em>` : ''}</button>`;
export function quickView() {
  const l = layer('quick'); if (!l) return '';
  const live = inGame(), g = live && byId(running()), t = g && info(g), full = !!document.fullscreenElement;
  return html`<div class="layer quick-l" data-layer="${l.id}" data-key="${l.id}"><div class="scrim" data-act="quickshut:"></div>
    <aside class="qp" role="dialog" aria-label="Quick menu"><header>${live ? html`<span class="thumb">${pic(t)}</span><span><small>Now playing</small><b>${t.name}</b></span>` : html`${mark()}<span><small>Quick menu</small><b>Ludo</b></span>`}<time>${S.clock}</time></header>
      <div class="items" data-g="quick" data-dir="y">${live ? html`${row('q:back', 'play', `Return to ${noun()}`, 'quickshut:', { first: true })}${row('q:quit', 'exit', `Close ${noun()}`, 'quit:')}`
      : html`${row('q:back', 'back', 'Back to Ludo', 'quickshut:', { first: true })}${row('q:people', 'social', 'Friends', 'quickgo:dock:people')}${row('q:notes', 'bell', 'Notifications', 'quickgo:dock:notes')}${row('q:set', 'gear', 'Settings', 'quickgo:go:settings')}`}
        <hr><button class="mi" ${at('q:vol', 'mute:', { adjust: 'volume:' })} aria-label="Volume ${prefs.muted ? 'off' : prefs.volume}">${ico(prefs.muted ? 'mute' : 'sound')}<span>Volume</span><i class="steps ${prefs.muted ? 'off' : ''}">${Array.from({ length: 10 }, (_, i) => raw(`<s class="${i < prefs.volume ? 'on' : ''}"></s>`))}</i></button>
        ${row('q:full', 'full', full ? 'Leave full screen' : 'Full screen', 'full:')}</div>
      <footer>${S.mod === 'touch' || S.mod === 'mouse' ? '' : html`<span class="hint">${key('back')}${live ? `Return to ${noun()}` : 'Close'}</span>`}</footer></aside></div>`;
}
export function launchView() {
  const on = S.launching, g = byId(on || S.landing); if (!g) return '';
  const t = info(g);
  return html`<div class="launch" data-key="launch" ${on ? html`role="status" aria-label="Starting ${t.name}"` : raw('aria-hidden="true"')}><span class="bgart" data-id="${t.id}">${pic(t)}</span>${logo(t)}${on && wait('Starting')}</div>`;
}
