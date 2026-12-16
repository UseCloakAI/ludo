// A renderer-independent clock. advance() is also the headless replay API.
export function createLoop({ update, render = () => {}, hz = 90, maxSteps = 8 }) {
  if (!Number.isFinite(hz) || hz <= 0 || !Number.isInteger(maxSteps) || maxSteps < 1)
    throw new RangeError("Invalid update rate or catch-up limit");
  const dt = 1 / hz;
  let debt = 0, last, id = null;
  function advance(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError("Invalid elapsed time");
    debt += Math.min(seconds * hz, maxSteps);
    const count = Math.floor(debt + 1e-9);
    debt = Math.max(0, debt - count);
    for (let i = 0; i < count; i++) update(dt);
    render(debt);
    return count;
  }
  function frame(now) {
    const elapsed = last === undefined ? 0 : (now - last) / 1000;
    last = now;
    advance(elapsed);
    if (id !== null) id = requestAnimationFrame(frame);
  }
  return {
    advance,
    start() { if (id === null) id = requestAnimationFrame(frame); },
    stop() { if (id !== null) cancelAnimationFrame(id); id = null; last = undefined; }
  };
}

export function keyboard(codes, target = window) {
  const allowed = new Set(codes), pressed = new Set();
  function change(event) {
    if (!allowed.has(event.code)) return;
    if (event.type === "keydown" && (event.altKey || event.metaKey || event.ctrlKey)) return;
    event.preventDefault();
    if (event.type === "keydown") pressed.add(event.code);
    else pressed.delete(event.code);
  }
  const clear = () => pressed.clear();
  const events = { keydown: change, keyup: change, blur: clear };
  for (const [name, fn] of Object.entries(events)) target.addEventListener(name, fn);
  return {
    down: code => pressed.has(code),
    dispose() {
      clear();
      for (const [name, fn] of Object.entries(events)) target.removeEventListener(name, fn);
    }
  };
}

export function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function debugOverlay(read, parent = document.body) {
  const el = document.createElement("pre");
  el.style.cssText = "position:fixed;top:8px;left:8px;padding:12px;background:#091822ed;color:#abf5d3;z-index:99999;pointer-events:none";
  parent.append(el);
  const refresh = () => {
    el.textContent = Object.entries(read()).map(([k,v]) => k + "  " +
      (typeof v === "number" ? +v.toFixed(3) : v)).join("\n");
  };
  refresh();
  const timer = setInterval(refresh, 250);
  return () => { clearInterval(timer); el.remove(); };
}
