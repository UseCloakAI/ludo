/* Running the game without a browser: just enough of a page for its modules to load in Node. The city is textured on
   canvases nobody will see, so those draw nothing. Server and tests only; never shipped to players. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
if (typeof globalThis.document === "undefined") {
  const grad = { addColorStop() {} }, G = globalThis;
  const ctx = (c) => new Proxy({ canvas: c }, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === "getImageData") return (x, y, w, h) => ({ data: new Uint8ClampedArray((w || 1) * (h || 1) * 4), width: w, height: h });
      if (k === "createImageData") return (w, h) => ({ data: new Uint8ClampedArray((w || 1) * (h || 1) * 4), width: w, height: h });
      if (k === "measureText") return (s) => ({ width: String(s).length * 8 });
      if (/^create.*Gradient$|createPattern/.test(String(k))) return () => grad;
      return () => {};
    }, set(t, k, v) { t[k] = v; return true; }
  });
  const el = (tag) => ({
    tagName: tag, style: { setProperty() {} }, classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }, children: [], childNodes: [], dataset: {}, width: 300, height: 150,
    appendChild(c) { return c; }, append() {}, remove() {}, insertBefore() {}, setAttribute() {}, getAttribute() { return null; }, addEventListener() {}, removeEventListener() {},
    get parentElement() { return el("x"); }, get parentNode() { return el("x"); },
    querySelector() { return el("x"); }, querySelectorAll() { return []; }, getContext(k) { return k === "2d" ? (this._c ||= ctx(this)) : null; }, focus() {},
    getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 100 }; }, toDataURL() { return ""; }
  });
  G.Path2D = class { addPath() {} };
  G.Image = class { set src(v) { setTimeout(() => this.onload && this.onload(), 0); } addEventListener(k, f) { if (k === "load") setTimeout(f, 0); } removeEventListener() {} };
  G.document = { createElement: el, createElementNS: (n, t) => el(t), body: el("body"), documentElement: el("html"), head: el("head"), addEventListener() {}, removeEventListener() {}, querySelector() { return el("x"); }, getElementById() { return null; }, fonts: { load: async () => {}, ready: Promise.resolve() }, hidden: false };
  G.window = G; G.self = G; G.location = { href: "http://sim/", search: "", origin: "http://sim", hostname: "sim" }; G.innerWidth = 1280; G.innerHeight = 720;
  G.addEventListener = () => {}; G.removeEventListener = () => {}; G.requestAnimationFrame = (f) => setTimeout(() => f(performance.now()), 0); G.cancelAnimationFrame = () => {};
  const store = new Map(); G.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  // the game's own files, off the disk, and nothing else
  G.fetch = async (u) => {
    u = String((u && u.url) || u).replace(/\?.*$/, "");
    const p = u.startsWith("file:") ? fileURLToPath(u) : path.resolve(ROOT, u.replace(/^http:\/\/sim\//, "").replace(/^\/+/, ""));
    if (p !== ROOT && !p.startsWith(ROOT + path.sep)) throw new Error("outside the game: " + p);
    return new Response(fs.readFileSync(p));
  };
}
export { ROOT };
