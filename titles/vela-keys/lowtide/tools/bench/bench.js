import * as THREE from "three";
const q = new URLSearchParams(location.search), C = window.DIRECTOR_CLOCK, clock = () => (C?.real ? C.real.now() : performance.now()), api = q.get("api") || "webgl", N = +(q.get("n") || 300);
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(2); };
// The game boots in a frame of its own and hands over arrays, so the renderer under test never shares a page with its WebGL context.
async function dump() {
  const { start } = await import("../../game/main.js?v=dev"), { HOLLIS } = await import("../../game/human.js?v=dev");
  const doc = new DOMParser().parseFromString(await (await fetch("index.html")).text(), "text/html"), wrap = document.createElement("section");
  wrap.id = "game"; wrap.className = "scene on"; wrap.innerHTML = doc.querySelector("#game").innerHTML; document.body.appendChild(wrap);
  const game = await start({ mount: wrap.querySelector("#gl"), hud: wrap.querySelector(".hud"), character: HOLLIS, sfx: {}, progress() {}, peds: 0, cars: 10, director: { renderSize: () => ({ w: 64, h: 36 }) } }), list = [];
  game.__gfx.scene.traverse((o) => {
    const A = o.geometry?.attributes, p = A?.position; if (!o.isMesh || o.isSkinnedMesh || !p?.count || !A.normal || o.material.isShaderMaterial || o.material.transparent || list.length > 400 || (o.isInstancedMesh && !o.count)) return;
    list.push({ p: p.array, n: A.normal.array, c: A.color?.array, i: o.geometry.index?.array, side: o.material.side, m: o.matrixWorld.toArray(), inst: o.isInstancedMesh ? o.instanceMatrix.array.slice(0, o.count * 16) : null });
  });
  parent.postMessage({ bench: list }, "*");
}
const city = () => new Promise((ok) => {
  const f = document.createElement("iframe"); f.style.cssText = "width:320px;height:180px;opacity:.01"; f.src = "tools/bench/index.html?dump=1";
  addEventListener("message", (e) => { if (e.data?.bench) { f.remove(); ok(e.data.bench); } }); document.body.appendChild(f);
});
if (q.has("dump")) dump(); else (async () => {
  // the same city for both: its geometry and instance lists, one plain lit material per batch
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x9fc4e0); let tris = 0, meshes = 0;
  scene.add(new THREE.HemisphereLight(0xbcd4ff, 0x6a5a48, 1.6)); const sun = new THREE.DirectionalLight(0xfff0dd, 3); sun.position.set(60, 90, 40); scene.add(sun);
  for (const o of await city()) {
    const g = new THREE.BufferGeometry(); for (const [k, a] of [["position", o.p], ["normal", o.n], ["color", o.c]]) if (a) g.setAttribute(k, new THREE.BufferAttribute(a instanceof Float32Array ? a : Float32Array.from(a), 3)); if (o.i) g.setIndex(new THREE.BufferAttribute(o.i, 1));
    const m = new THREE.MeshStandardMaterial({ vertexColors: !!o.c, roughness: .7, side: o.side }), n = o.inst ? o.inst.length / 16 : 1, k = o.inst ? new THREE.InstancedMesh(g, m, n) : new THREE.Mesh(g, m); if (o.inst) k.instanceMatrix.array.set(o.inst);
    k.frustumCulled = false; k.matrixAutoUpdate = false; k.matrix.fromArray(o.m); scene.add(k); meshes++; tris += (g.index ? g.index.count : g.attributes.position.count) / 3 * n;
  }
  // many small draws is what a renderer change could help: optional extra objects, one draw each
  const extra = +(q.get("draws") || 0), box = new THREE.BoxGeometry(1, 1, 1); for (let i = 0; i < extra; i++) { const b = new THREE.Mesh(box, new THREE.MeshStandardMaterial({ color: (i * 7919) % 0xffffff })); b.position.set((i % 60) * 3 - 90, 1, 180 + (i / 60 | 0) * 3); scene.add(b); }
  const R = api === "webgpu" ? new (await import("three/webgpu")).WebGPURenderer({ antialias: true, powerPreference: "high-performance" }) : new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  if (R.init) await R.init(); const real = api === "webgpu" ? (R.backend.isWebGPUBackend ? "webgpu" : "webgl2 fallback") : "webgl2";
  // both draw into the same kind of target the game uses (half float, 4x MSAA), never the page's canvas
  const rt = new THREE.RenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 }), target = api === "webgpu" ? rt : new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 }); R.setRenderTarget(target); const cam = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, .3, 900);
  const cpu = [], frame = [], raf = window.DIRECTOR_CLOCK?.real?.raf || requestAnimationFrame.bind(window), done = async () => { if (real === "webgpu") await R.backend.device.queue.onSubmittedWorkDone(); else { R.readRenderTargetPixels(target, 0, 0, 1, 1, new Uint16Array(4)); } };
  for (let i = -5; i < N; i++) {
    const a = i / N * 6.283; cam.position.set(22 + Math.sin(a) * 4, 2, 300); cam.lookAt(22 + Math.cos(a) * 50, 6, 300 - Math.abs(Math.sin(a)) * 50); cam.updateMatrixWorld();
    const t = clock(); if (R.renderAsync && i < 0) await R.renderAsync(scene, cam); else R.render(scene, cam); const c = clock(); await done(); if (i >= 0) { cpu.push(c - t); frame.push(clock() - t); }
  }
  window.BENCH = { api: real, size: innerWidth + "x" + innerHeight, meshes: meshes + extra, tris: Math.round(tris), cpu50: pct(cpu, .5), cpu95: pct(cpu, .95), frame50: pct(frame, .5), frame95: pct(frame, .95), ua: navigator.userAgent.slice(-60) };
  const pre = document.createElement("pre"); pre.style.cssText = "position:fixed;left:8px;top:8px;background:#000c;padding:8px"; pre.textContent = JSON.stringify(window.BENCH, null, 1); document.body.appendChild(pre);
})().catch((e) => { console.error(e); window.BENCH = { error: String(e.stack || e) }; });
