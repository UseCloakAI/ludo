/* Ludo bridge for apps (any page Ludo runs in its game frame). Import it once from the app:
     import '../../src/bridge.js';     // from apps/<id>/ (installed at /installed/<id>/, Ludo's files at /src/)
   It gives the app the same ways back to Ludo's quick menu as the games (Red-Light-Riviera lowtide/js/ludo.js):
   - the ` key or Home
   - holding Create / Share (View on Xbox) for 450 ms
   - the mouse held against the left edge for 2 s (a Ludo tab with a ring slides out)
   Ludo answers by pausing the app: it fires `ludo-pause` / `ludo-resume` on window. Quit: ludo.quit(). */
const HOSTED = window.parent !== window;
const post = (m) => { try { window.parent.postMessage({ ludo: m }, '*'); } catch (e) {} };
const held = () => !!window.__ludoHeld;   // Ludo holds the frame's input while its menu is up
let disarm = () => {};   // the left-edge tab, set up below when hosted
function quick() { if (HOSTED && !held()) { disarm(); post('quick'); } }
export const ludo = { hosted: HOSTED, quick, quit: () => HOSTED && post('quit') };

addEventListener('message', (e) => {
  if (e.source !== window.parent || !e.data) return;
  if (e.data.ludo === 'pause') dispatchEvent(new Event('ludo-pause'));
  else if (e.data.ludo === 'resume') dispatchEvent(new Event('ludo-resume'));
});

if (HOSTED) {
  addEventListener('keydown', (e) => {
    if ((e.code === 'Backquote' || e.key === 'Home') && !e.repeat && !held()) { e.preventDefault(); e.stopImmediatePropagation(); quick(); }
  }, true);

  // Create / Share / View = button 8 in the standard mapping. Polled every 60 ms (cheap): Ludo hides the pads from
  // the frame until it's shown, so there's no gamepadconnected to wait for.
  let since = 0;
  setInterval(() => {
    let down = false;
    try { down = [...(navigator.getGamepads ? navigator.getGamepads() : [])].some((p) => p && p.buttons[8] && p.buttons[8].pressed); } catch (e) {}
    if (!down) since = 0;
    else if (!since) since = performance.now();
    else if (since > 0 && performance.now() - since > 450) { since = -1; quick(); }
  }, 60);

  // The left edge: hold the mouse there for 2 s
  const HOLD = 2000; let armed = false, timer = 0, tab = null;
  const css = '#ludo-edge{position:fixed;left:0;top:50%;z-index:2147483647;width:64px;height:64px;margin-top:-32px;border-radius:0 18px 18px 0;' +
    'background:rgba(14,14,18,.88);backdrop-filter:blur(10px);box-shadow:0 8px 30px rgba(0,0,0,.45);display:grid;place-items:center;' +
    'transform:translateX(-110%);transition:transform .32s cubic-bezier(.22,.61,.36,1);pointer-events:none}#ludo-edge.on{transform:none}' +
    '#ludo-edge svg{position:absolute;inset:6px;width:52px;height:52px;transform:rotate(-90deg)}#ludo-edge circle{fill:none;stroke-width:3}' +
    '#ludo-edge .tr{stroke:rgba(255,255,255,.14)}#ludo-edge .rg{stroke:#fff;stroke-linecap:round;stroke-dasharray:138.2;stroke-dashoffset:138.2}' +
    `#ludo-edge.on .rg{transition:stroke-dashoffset ${HOLD}ms linear;stroke-dashoffset:0}#ludo-edge .mk{position:static;transform:none;width:24px;height:24px;color:#fff}`;
  const build = () => {
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    tab = document.createElement('div'); tab.id = 'ludo-edge'; tab.setAttribute('aria-hidden', 'true');
    tab.innerHTML = '<svg viewBox="0 0 52 52"><circle class="tr" cx="26" cy="26" r="22"/><circle class="rg" cx="26" cy="26" r="22"/></svg>' +
      '<svg class="mk" viewBox="0 0 100 100"><rect x="16" y="10" width="24" height="80" rx="12" fill="currentColor"/>' +
      '<path d="M52 34 A12 12 0 0 1 71.2 24.4 A32 32 0 0 1 71.2 75.6 A12 12 0 0 1 52 66 Z" fill="currentColor"/></svg>';
    document.body.appendChild(tab);
  };
  function arm() {
    if (armed || held() || document.pointerLockElement) return;
    if (!tab) build();
    armed = true; void tab.offsetWidth; tab.classList.add('on');
    timer = setTimeout(quick, HOLD);
  }
  disarm = () => { if (!armed) return; armed = false; clearTimeout(timer); tab && tab.classList.remove('on'); };
  addEventListener('mousemove', (e) => { if (e.clientX <= 3) arm(); else if (e.clientX > 48) disarm(); }, true);
  document.addEventListener('mouseout', (e) => { if (!e.relatedTarget && e.clientX <= 3) arm(); else if (!e.relatedTarget) disarm(); });
  addEventListener('blur', disarm);
}
