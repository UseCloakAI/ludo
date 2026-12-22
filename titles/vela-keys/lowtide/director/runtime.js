/* Director Mode runtime: boots the real game (game/main.js) with fixed steps, the Ultra preset and the
   director's own cameras, then steps it one frame at a time. Nothing here renders a city, a car or a person
   of its own: every frame is the game's renderer drawing the game's world, finished by post.js. */
import * as THREE from "three";
import { start } from "../game/main.js?v=dev";
import { HOLLIS } from "../game/human.js?v=dev";
import { Post } from "./post.js?v=dev";
import { Extractor, recordSigns } from "./extract.js?v=dev";

const C = window.DIRECTOR_CLOCK;

// any call into game audio during the simulation lands here; the log is replayed offline into the effects stem (sound.html)
const plain = (v, d = 0) => {
  if (v === null || typeof v === "number" || typeof v === "string" || typeof v === "boolean") return v;
  if (d > 2 || typeof v !== "object" || v.isObject3D) return null;
  if (v.isVector3) return { x: v.x, y: v.y, z: v.z };
  if (Array.isArray(v)) return v.slice(0, 16).map((x) => plain(x, d + 1));
  if (Object.getPrototypeOf(v) !== Object.prototype) return null;
  const o = {}; for (const k in v) { const x = plain(v[k], d + 1); if (x !== null && typeof v[k] !== "function") o[k] = x; } return o;
};
export function sfxRecorder(log, clock) {
  let next = 1;
  const handle = (id) => new Proxy(function () {}, {
    get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" || typeof k !== "string" ? undefined : (...args) => { log.push({ t: clock(), h: id, name: k, args: args.map((a) => plain(a)) }); return handle(0); }),
    apply: () => handle(0)
  });
  return new Proxy({}, {
    get(t, name) {
      if (typeof name !== "string" || name === "then" || name === "pcm" || name === "speechBusy") return undefined;   // no pcm: street chatter is off, so voices never draw on the simulation's random numbers
      return (...args) => { const id = next++; log.push({ t: clock(), id, name, args: args.map((a) => plain(a)) }); return handle(id); };
    }
  });
}

async function hudMarkup() {
  const html = await (await fetch(new URL("../index.html", import.meta.url))).text();
  const doc = new DOMParser().parseFromString(html, "text/html");
  const game = doc.querySelector("#game");
  const wrap = document.createElement("section"); wrap.id = "game"; wrap.className = "scene on director-game";
  wrap.innerHTML = game ? game.innerHTML : '<div id="gl"></div><div class="hud"></div>';
  return wrap;
}

export class Runtime {
  constructor(opt = {}) {
    this.opt = Object.assign({ resolution: [1920, 1080], fps: 30, supersample: 1, seed: 42, peds: 30, cars: 26, character: HOLLIS, quality: "ultra" }, Object.fromEntries(Object.entries(opt).filter(([, v]) => v !== undefined)));
    this.frame = 0; this.time = 0; this.sfxLog = []; this.hooks = []; this.after = [];
  }
  get width() { return this.opt.resolution[0]; }
  get height() { return this.opt.resolution[1]; }
  async boot(mountIn, progress) {
    const o = this.opt;
    C.reseed(o.seed);
    if (o.quality !== "ultra") window.LT_SET.set("quality", o.quality);
    const shell = await hudMarkup();
    (mountIn || document.body).appendChild(shell);
    const ss = Math.max(1, o.supersample);
    const W = o.film ? 64 : this.width, H = o.film ? 64 : this.height;   // the film renderer draws its own frames; the game's own picture is not needed then
    const signs = o.film ? recordSigns() : null;
    this.D = {
      renderSize: () => ({ w: Math.round(W * ss), h: Math.round(H * ss) }),
      skipDraw: true,
      beforeDraw: (dt) => { for (const f of this.hooks) f(dt); },
      output: null
    };
    this.api = await start({
      mount: shell.querySelector("#gl"), hud: shell.querySelector(".hud"),
      progress, sfx: sfxRecorder(this.sfxLog, () => (this.now ? this.now() : this.time)), character: o.character,
      peds: o.peds, cars: o.cars, director: this.D
    });
    this.bootedAt = C.real.now();
    const g = this.api.__director;
    this.g = g; this.renderer = g.renderer; this.simCam = g.camera;
    // the frame is drawn at the supersampled size, then graded and filtered down to the output size
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(W, H, false);
    const cv = this.renderer.domElement; cv.style.width = "100%"; cv.style.height = "100%"; cv.style.objectFit = "contain";
    this.D.output = new THREE.WebGLRenderTarget(W * ss, H * ss, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    if (signs) { signs.stop(); this.extract = new Extractor(this, o.film, signs); }
    this.post = new Post(this.renderer, { width: W, height: H, ss, depth: g.rt.depthTexture });
    this.cam = new THREE.PerspectiveCamera(40, W / H, 0.2, 4200);
    // the input the host is driven through: no real mouse or keyboard reaches the game
    const input = this.api.input;
    input.mouseLock = true; input.active = true;
    input.pad = { on: true, kind: "director", lx: 0, ly: 0, rx: 0, ry: 0, r2: 0, l2: 0 }; input.padLive = false;
    this.input = input;
    // cinematic distances and population
    this.applyCinematic();
    // let everything the load set going in real time finish first (deferred model builds, idle work), so none of it
    // lands part way through the simulation at a moment that depends on how fast this machine draws
    const settle = Math.max(0, (o.settle ?? 11000) - (C.real.now() - this.bootedAt));
    await new Promise((r) => C.real.setTimeout(r, settle));
    C.freeze();
    C.reseed(o.seed);
    return this;
  }
  applyCinematic() {
    const a = this.api, o = this.opt;
    if (!o.cinematic) return;
    if (a.vehicles.fleet) a.vehicles.fleet.range = 420;
    if (a.peds) { a.peds.lod = 0; a.peds.sight.all = true; }
  }
  // one simulation step of dt seconds (slow motion passes a smaller dt)
  step(dt) { C.step(() => this._step(dt)); }
  _step(dt) {
    this.input.keys.clear();
    for (const f of this.after) f("before", dt);
    this.g.tick(dt);
    // what drawing a frame does to the world in the game (every matrix brought up to date, the player's own camera
    // included) happens here instead, so the simulation is the same whether or not, and from wherever, it is filmed
    this.simCam.updateMatrixWorld(true);
    this.api.__gfx.scene.updateMatrixWorld();
    C.advance(dt * 1000);
    this.time += dt; this.frame++;
    for (const f of this.after) f("after", dt);
  }
  // draw the current step through one camera and finish it; returns nothing, the result is on the canvas or in post.target
  render(cam, look = {}) {
    const g = this.g;
    cam.updateMatrixWorld(true);
    C.aside(() => {
      g.draw(cam, (u) => {
        u.uBlurVec.value.set(look.blurX || 0, look.blurY || 0);
        u.uBlurRad.value = look.blurRad || 0;
        if (look.vignette !== undefined) u.uMoodVig.value = look.vignette;
      });
      this.post.step = this.frame; this.post.finish(this.D.output.texture, cam, look);
    });
  }
  readPixels() { return this.post.read(); }
}
