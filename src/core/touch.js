/* Fingers: a long press opens an item's options, the shelf opens under a swipe, sheets pull down to close, and a
   sideways swipe on a page with tabs goes to the next one. Taps are ordinary clicks.
   What's under the finger follows it, gives a little where there's nothing further, and carries on from where it's
   let go (core/motion.js), whether that's on to the next thing or back to rest. */
import { S, closeLayer, redrawNow, topLayer } from './state.js';
import { menuFor } from './overlays.js';
import { remember } from './focus.js';
import { shelf } from '../data/titles.js';
import { sfx } from '../sfx.js';
import * as motion from './motion.js';

export function initGestures({ tab, eat }) {
  let g = null;                      // { x, y, t, kind, el, press }
  const end = () => { if (g) clearTimeout(g.press); g = null; };
  const one = (sel) => [...document.querySelectorAll(sel)].find((n) => !n.closest('[data-ghost]'));
  // the thing a gesture moves, held from wherever it is now
  const hold = (el) => { if (!el) return null; const at = motion.grip(el); return { el, x: at.x, y: at.y }; };
  const pull = (sel, d) => { const L = [...document.querySelectorAll(sel)].filter((n) => !n.closest('[data-ghost]')), i = L.findIndex((n) => n.classList.contains('on')); return !!L[i + d]; };
  const shelfNext = (d) => { const L = [...shelf().map((x) => x.id), 'store']; return L[L.indexOf(S.sel) + d]; };
  const drop = () => { if (!g) return; const { kind, held, scrim, shelf: box } = g; end(); if (held) motion.release(held.el); if (scrim) motion.clearVeil(scrim); if (kind === 'shelf' && box) motion.letGo(box, () => slack(box)); };
  const slack = (box) => { box.style.removeProperty('--drag'); box.style.removeProperty('--pull'); };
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
      else if (!side && dy > 0 && sheet && !(g.el.closest('[data-scroll=y]')?.scrollTop > 0)) { g.kind = 'sheet'; g.held = hold(sheet); g.high = sheet.offsetHeight; g.scrim = sheet.parentElement.querySelector(':scope > .scrim'); g.scrim?.setAttribute('data-drag', ''); }
      else if (side && S.shell === 'mobile' && !topLayer() && !(sc && sc.scrollWidth > sc.clientWidth + 4) && document.querySelector('#app [data-tabs]')) g.kind = 'tab';
      else return end();
      if (g.kind === 'shelf') g.shelf = one('#app .shelf');
      else if (g.kind === 'box') g.held = hold(one('.box img'));
      else if (g.kind === 'tab') g.held = hold(one('#app [data-pane=tab]'));
    }
    g.dx = dx; g.dy = dy;
    const d = dx < 0 ? 1 : -1;
    if (g.kind === 'shelf' && g.shelf) {               // one cover narrows as the next one widens
      const by = Math.min(170, Math.abs(dx) * (shelfNext(d) ? .8 : .12)) + 'px', st = g.shelf.style;
      slack(g.shelf); st.setProperty(d > 0 ? '--drag' : '--pull', d > 0 ? '-' + by : by);
    } else if (g.kind === 'sheet') { const y = g.held.y + (dy > 0 ? dy : dy * .12); motion.drag(g.held.el, 0, y); if (g.scrim) g.scrim.style.opacity = Math.max(0, 1 - Math.max(0, y) / g.high); }
    else if (g.kind === 'tab' && g.held) motion.drag(g.held.el, g.held.x + dx * (pull('#app [data-tabs] [role=tab]', d) ? .35 : .08), 0);
    else if (g.kind === 'box' && g.held) { const b = one(d > 0 ? '.boxn.nx' : '.boxn.pv'); motion.drag(g.held.el, g.held.x + dx * (b && !b.disabled ? .6 : .12), 0); }
  }, { passive: true });
  addEventListener('touchend', () => {
    if (!g) return;
    const { kind, dx = 0, dy = 0, t, held } = g, fast = performance.now() - t < 260;
    const far = Math.abs(dx) > (fast ? 28 : 64), d = dx < 0 ? 1 : -1;
    if (kind) eat();
    if (kind === 'shelf') {
      const box = g.shelf, n = shelfNext(d); if (!far || !n || !box) { drop(); if (far) sfx.bump(d); return; }
      end(); motion.keep(box); slack(box); S.sel = n; remember('t:' + n); sfx.move(d); redrawNow();
    } else if (kind === 'box') {
      const b = one(d > 0 ? '.boxn.nx' : '.boxn.pv'); if (!far || !b || b.disabled) return drop();
      end(); setTimeout(() => { eatOff(); b.click(); });
    } else if (kind === 'sheet') {
      if (dy <= (fast ? 40 : 110)) return drop();
      end(); sfx.back(); closeLayer(topLayer());
    } else if (kind === 'tab') {
      if (!far) return drop();
      end(); tab(d); if (held && held.el.isConnected && !held.el.hasAttribute('data-ghost')) motion.release(held.el);   // a filter: the same list, so it only settles
    } else end();
  }, { passive: true });
  addEventListener('touchcancel', drop, { passive: true });
  const eatOff = () => eat(true);
}
