/* Input for menus and the planet view. Keyboard, mouse and any standard controller.
   Menus: arrows / D-pad / left stick move focus to the nearest control in that direction, Enter / A presses it,
   Esc / B goes back (the screen's [data-back] button). On a slider, left and right change its value. */

const FOCUSABLE = 'button:not([disabled]), input, select, [data-nav]';

export function focusables(root) {
  return [...root.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null && !el.closest('[hidden]'));
}

function nearest(root, from, dx, dy) {
  const a = from.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  let best = null, bestScore = Infinity;
  for (const el of focusables(root)) {
    if (el === from) continue;
    const b = el.getBoundingClientRect(), bx = b.left + b.width / 2, by = b.top + b.height / 2;
    const vx = bx - ax, vy = by - ay;
    const along = vx * dx + vy * dy;
    if (along <= 4) continue;
    const across = Math.abs(vx * dy - vy * dx);
    const score = along + across * 2.2;
    if (score < bestScore) { bestScore = score; best = el; }
  }
  return best;
}

export function navigate(root, dx, dy) {
  const cur = document.activeElement && root.contains(document.activeElement) ? document.activeElement : null;
  if (!cur) { const f = focusables(root)[0]; f && f.focus(); return; }
  if (cur.type === 'range' && dx) {
    const step = Number(cur.step || 1) * (cur.dataset.bigstep ? Number(cur.dataset.bigstep) : 5);
    cur.value = String(Number(cur.value) + dx * step);
    cur.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  const n = nearest(root, cur, dx, dy);
  if (n) { n.focus(); n.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
}

/* Controller: polled from the game loop. Returns sticks and the buttons that went down this frame. */
const prev = new Map();
let repeatAt = 0, lastDir = '';
export function readPad(now) {
  let pad = null;
  try { pad = [...(navigator.getGamepads ? navigator.getGamepads() : [])].find((p) => p && p.connected); } catch {}
  if (!pad) return null;
  const b = (i) => !!(pad.buttons[i] && pad.buttons[i].pressed);
  const was = prev.get(pad.index) || [];
  const now_ = pad.buttons.map((x) => !!(x && x.pressed));
  prev.set(pad.index, now_);
  const down = (i) => b(i) && !was[i];
  const dz = (v) => (Math.abs(v) < 0.18 ? 0 : v);
  const lx = dz(pad.axes[0] || 0), ly = dz(pad.axes[1] || 0), rx = dz(pad.axes[2] || 0), ry = dz(pad.axes[3] || 0);
  // menu direction with hold-to-repeat
  let dir = '';
  if (b(12) || ly < -0.6) dir = 'u'; else if (b(13) || ly > 0.6) dir = 'd'; else if (b(14) || lx < -0.6) dir = 'l'; else if (b(15) || lx > 0.6) dir = 'r';
  let nav = '';
  if (dir && dir !== lastDir) { nav = dir; repeatAt = now + 380; } else if (dir && now > repeatAt) { nav = dir; repeatAt = now + 110; }
  lastDir = dir;
  return { lx, ly, rx, ry, lt: pad.buttons[6]?.value || 0, rt: pad.buttons[7]?.value || 0, lb: b(4), rb: b(5),
    a: down(0), bk: down(1), x: down(2), y: down(3), start: down(9), nav };
}
