import { S } from '../core/state.js';
import { html } from '../core/dom.js';
import { mark, key } from '../core/glyphs.js';
import { account } from '../account.js';
export function startView() {
  if (S.phase !== 'power') return '';
  const p = account.profile;
  return html`<section class="power" data-key="power">${mark()}<h1>${p ? `Welcome back, ${p.display_name}` : 'Welcome to Ludo'}</h1><p>${S.mod === 'touch' ? 'Tap to start' : S.mod === 'pad' ? html`${key('ok')}Start` : html`${key('ok', 'key')}or click to start`}</p></section>`;
}
