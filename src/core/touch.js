/* Fingers: a long press opens an item's options, the shelf opens under a swipe, sheets pull down to close, and a
   sideways swipe on a page with tabs goes to the next one. Taps are ordinary clicks. */
import { S, closeLayer, redrawNow, topLayer } from './state.js';
import { menuFor } from './overlays.js';
import { remember } from './focus.js';
import { shelf } from '../data/titles.js';
import { sfx } from '../sfx.js';

export function initGestures({ tab, eat }) {
  let g = null;                      // { x, y, t, kind, el, press }
  const end = () => { if (g) clearTimeout(g.press); g = null; };
  addEventListener('touchstart', (e) => {
    end(); if (e.touches.length > 1 || S.phase !== 'home') return;
    const t = e.touches[0], el = e.target; if (el.closest('input, textarea, .range')) return;
    g = { x: t.clientX, y: t.clientY, t: performance.now(), el, kind: '' };
    if (el.closest('[data-menu]')) g.press = setTimeout(() => { if (!g || g.kind) return; const n = g.el; end(); if (menuFor(n)) { eat(); sfx.select(); navigator.vibrate?.(12); } }, 420);
  }, { passive: true });
  addEventListener('touchmove', (e) => {
    if (!g) return;
    const t = e.touches[0], dx = t.clientX - g.x, dy = t.clientY - g.y;
    if (!g.kind) {
      if (Math.hypot(dx, dy) < 9) return;
      clearTimeout(g.press);
      const side = Math.abs(dx) > Math.abs(dy) * 1.2, sheet = g.el.closest('[data-shell=mobile] :is(.menu, .dialog, .dockp)');
      const sc = g.el.closest('[data-scroll=x]');
      if (side && g.el.closest('[data-swipe=shelf]')) g.kind = 'shelf';
      else if (side && g.el.closest('[data-swipe=box]')) g.kind = 'box';
      else if (!side && dy > 0 && sheet && !(g.el.closest('[data-scroll=y]')?.scrollTop > 0)) { g.kind = 'sheet'; g.sheet = sheet; }
      else if (side && S.shell === 'mobile' && !topLayer() && !(sc && sc.scrollWidth > sc.clientWidth + 4) && document.querySelector('#app [data-tabs]')) g.kind = 'tab';
      else return end();
    }
    g.dx = dx; g.dy = dy;
    if (g.kind === 'shelf') { const s = document.querySelector('#app .shelf'); s.classList.add('drag'); s.style.setProperty('--drag', Math.max(-170, Math.min(0, dx * .8)) + 'px'); }
    else if (g.kind === 'sheet') { g.sheet.style.transform = `translateY(${Math.max(0, dy)}px)`; g.sheet.style.transition = 'none'; }
  }, { passive: true });
  addEventListener('touchend', () => {
    if (!g) return;
    const { kind, dx = 0, dy = 0, t, sheet } = g, fast = performance.now() - t < 260; end();
    const far = Math.abs(dx) > (fast ? 28 : 64), d = dx < 0 ? 1 : -1;
    if (kind) eat();
    if (kind === 'shelf') {
      const s = document.querySelector('#app .shelf'); s.classList.remove('drag'); s.style.removeProperty('--drag');
      const L = [...shelf().map((x) => x.id), 'store'], n = L[L.indexOf(S.sel) + d];
      if (far && n) { S.sel = n; remember('t:' + n); sfx.move(d); redrawNow(); } else if (far) sfx.bump(d);
    } else if (kind === 'box' && far) { const b = document.querySelector(d > 0 ? '.boxn.nx' : '.boxn.pv'); b && !b.disabled && setTimeout(() => { eatOff(); b.click(); }); }
    else if (kind === 'sheet') {
      if (dy > (fast ? 40 : 110)) { sfx.back(); closeLayer(topLayer()); }
      else { sheet.style.transition = 'transform .2s'; sheet.style.transform = ''; }
    } else if (kind === 'tab' && far) tab(d);
  }, { passive: true });
  addEventListener('touchcancel', end, { passive: true });
  const eatOff = () => eat(true);
}
