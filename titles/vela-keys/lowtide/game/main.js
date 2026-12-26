import { listen, floor, poolStep } from "./acoustics.js?v=dev";
import { breeze } from "./city/garden.js?v=dev";
import { updateMouths } from "./speechpose.js?v=dev";
/* The Vela Keys. One WebGL2 scene, a linear render target and a single display pass. */
import { CrowdView } from "./crowdview.js?v=dev";
import { GFX, pickRenderer } from "./gfx/mode.js?v=dev";
import { loadSurfaces } from "./gfx/library.js?v=dev";
import { SUN, SunShadows, install as installSun } from "./gfx/sun.js?v=dev";
import { loadProps } from "./gfx/props.js?v=dev";
import { loadLeaves } from "./gfx/flora.js?v=dev";
import { PostHD } from "./gfx/post.js?v=dev";
import { LocalSun } from "./city/sunlight.js?v=dev";
import { Market } from "./market.js?v=dev";
import { Boulevard } from "./city/boulevard.js?v=dev";
import { Fountain } from "./fountain.js?v=dev";
import { FramePacer } from "./framepacer.js?v=dev";
import { DrawTimer, FrameBudget, HighScale, PropView, renderSize } from "./graphics.js?v=dev";
import * as THREE from "three";
import { buildWorld, DISTRICT_NAMES, promenade, waterline, MARINA } from "./world.js?v=dev";
import { buildSky } from "./sky.js?v=dev";
import { Player, CamRig, Input } from "./player.js?v=dev";
import { Hud } from "./hud.js?v=dev";
import { Phone } from "./phone.js?v=dev";
import { spawnPeds } from "./peds.js?v=dev";
import { Arsenal } from "./weapons.js?v=dev";
import { Holdup } from "./gunpoint.js?v=dev";
import { Carry } from "./carry.js?v=dev";
import { Vehicles } from "./vehicles.js?v=dev";
import { Customs } from "./customs.js?v=dev";
import { HomeGarage } from "./homegarage.js?v=dev";
import { Traffic } from "./traffic.js?v=dev";
import { Life, HOSPITAL } from "./life.js?v=dev";
import { Travel } from "./travel.js?v=dev";
import { BulletCam } from "./bulletcam.js?v=dev";
import { Interiors } from "./interiors.js?v=dev";
import { Police, STATION } from "./police.js?v=dev";
import { lang } from "./lang.js?v=dev";
import { Gore } from "./gore.js?v=dev";
import { makeVoice } from "./voice.js?v=dev";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createHuman, EXAMPLE_BLONDE_MALE } from "./human.js?v=dev";
import { HomeLife } from "./homelife.js?v=dev";
import { Encounters } from "./encounters.js?v=dev";
import { StreetLife } from "./streetlife.js?v=dev";
import { Drones } from "./drones.js?v=dev";
import { describe, wearing, hairOf } from "./evidence.js?v=dev";
import { DebugMenu } from "./debug.js?v=dev";
import { Feel } from "./feel.js?v=dev";
import { NIGHT } from "./nightlights.js?v=dev";
import { PS1, configure, setPs1Grit, applyPS1, makeBlit, crunch } from "./ps1.js?v=dev";
import { ROOMS_ON, setRoomDetail } from "./city/build.js?v=dev";
import { Heist } from "./heist.js?v=dev";
import { MentalState } from "./mental.js?v=dev";
import { Pulse } from "./pulse.js?v=dev";   // LGE: Pulse active ragdolls and animation (tier follows Graphics quality)
import { ThreatBus } from "../lge/ai.js?v=dev";

// the player: custom low-poly PS1 character (game/human.js); Mixamo fallback only if something unexpected fails
async function loadCharacter(params) {
  try {
    const h = await createHuman(params || EXAMPLE_BLONDE_MALE);
    return { scene: h.group, clips: h.clips, human: h };
  } catch (e) { console.warn("Offshore: created character failed, using the fallback", e); }
  try {
    const [gltf, anims] = await Promise.all([
      new GLTFLoader().loadAsync("assets/characters/michelle.glb?v=dev"),
      fetch("assets/characters/anims.json?v=dev").then((r) => r.json())
    ]);
    return { scene: gltf.scene, clips: anims.clips.map((c) => THREE.AnimationClip.parse(c)) };
  } catch (e) { console.warn("Offshore: character failed to load, using the stand-in", e); return null; }
}

const frame = () => new Promise((r) => requestAnimationFrame(() => r()));

export async function start(o) {
  const D = o.director || null;   // Director Mode (director/): fixed steps, its own camera and render size. Absent in normal play.
  let tp = performance.now(); const TIMING = /[?&]timing/.test(location.search);
  const step = async (p, what) => { if (TIMING) { console.info("offshore load", what || p, Math.round(performance.now() - tp), "ms"); tp = performance.now(); } if (o.progress) o.progress(p); await frame(); };
  await step(0.04);

  const SET = window.LT_SET || { get: () => undefined, on: () => {} };
  const ps1Load = SET.get("ps1") !== false;
  const gritLoad = ps1Load ? (SET.get("ps1Grit") || "classic") : "off";
  const isChromebook = !!SET.isChromebook || /\bCrOS\b/i.test(navigator.userAgent || "");
  const isMacChrome = !!SET.isMacChrome || (/\bMacintosh\b|\bMac OS X\b/i.test(navigator.userAgent || "") && /\bChrome\//i.test(navigator.userAgent || ""));
  configure(innerWidth / innerHeight, gritLoad);
  // One context only. A throwaway canvas that calls loseContext() before this one is created
  // drops the real context on ChromeOS (the GPU process is still tearing the first one down),
  // and powerPreference "high-performance" asks for a GPU these machines don't have.
  // logarithmicDepthBuffer=false preserves hardware Early-Z / TBDR HSR.
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: isChromebook ? "default" : "high-performance", logarithmicDepthBuffer: false, stencil: false });
  let contextLost = false;
  renderer.domElement.addEventListener("webglcontextlost", (ev) => { ev.preventDefault(); contextLost = true; console.warn("Offshore: WebGL context lost"); });
  renderer.domElement.__disposeGL = () => { try { renderer.dispose(); } catch (e) { /* already gone */ } };
  const gl0 = renderer.getContext();
  const hw = (() => {
    try {
      const ext = gl0 && gl0.getExtension("WEBGL_debug_renderer_info");
      const name = ext ? String(gl0.getParameter(ext.UNMASKED_RENDERER_WEBGL) || "") : "";
      const cores = navigator.hardwareConcurrency || 8;
      const mem = navigator.deviceMemory || 8;
      const sw = /SwiftShader|llvmpipe|Software|Basic Render/i.test(name);
      const appleSilicon = /Apple (M\d|GPU)|ANGLE.*Apple/i.test(name) || (isMacChrome && cores >= 6 && !/Intel/i.test(name));
      const weak = !appleSilicon && (sw || (/Intel|Iris|HD Graphics|UHD Graphics|Radeon (HD|R[579] M|Pro [45]\d\d)|GeForce (GT|9\d\d|[3-7]\d\dM)|Mali|Adreno|PowerVR|Mesa/i.test(name) && !/Apple M|Apple GPU|Radeon Pro [5-9]\d{3}/i.test(name)) || cores <= 2);
      const veryWeak = !appleSilicon && (sw || (isChromebook && (cores <= 4 || mem <= 4 || /Celeron|Pentium|Mali|PowerVR|UHD Graphics 600|HD Graphics 500|HD Graphics 400/i.test(name))) || cores <= 2);
      return { weak: weak || isChromebook, veryWeak, appleSilicon, name };
    } catch (e) { return { weak: isChromebook, veryWeak: isChromebook, appleSilicon: false, name: "" }; }
  })();
  const lost = () => contextLost || !gl0 || gl0.isContextLost();
  if (lost()) throw new Error("WebGL context lost");
  try { localStorage.removeItem("lowtide_slow"); } catch (e) { /* private window */ }
  const qLoad = SET.get("quality") || (isChromebook ? "low" : "auto");
  const veryLowLoad = qLoad === "verylow" || (qLoad === "auto" && hw.veryWeak);
  const lowLoad = veryLowLoad || qLoad === "low" || (qLoad === "auto" && hw.weak);
  // the shop-window raymarch is a very large fragment shader; compiling it on a Chromebook
  // (or anything on SwiftShader) wedges the GPU process and the tab stays black
  setRoomDetail(isChromebook || hw.veryWeak ? "simple" : "full");
  const software=/swiftshader|llvmpipe|software rasterizer/i.test(hw.name);
  const budget = new FrameBudget();
  const initialTier = veryLowLoad ? 2 : lowLoad ? 1 : 0;
  renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  o.mount.appendChild(renderer.domElement);
  // Render target matched 1:1 to display on High (no wasted 2.25x Retina supersampling) and scaled down on Low/Very Low
  const {w:rtW,h:rtH} = D?.renderSize ? D.renderSize(innerWidth,innerHeight) : renderSize(innerWidth,innerHeight,initialTier,0,software);
  // HDR target when the framebuffer is actually complete. Advertising EXT_color_buffer_float
  // is not enough: a half-float target that fails the completeness check draws black.
  const halfFloat = (() => {
    try {
      // EXT_color_buffer_float does not mean a half-float target can be drawn.
      // An incomplete one blits black, which is what Chromebooks were showing.
      if (!renderer.capabilities.isWebGL2) return false;
      const probe = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: true });
      renderer.setRenderTarget(probe);
      const ok = gl0.checkFramebufferStatus(gl0.FRAMEBUFFER) === gl0.FRAMEBUFFER_COMPLETE;
      renderer.setRenderTarget(null);
      probe.dispose();
      return ok;
    } catch (e) { renderer.setRenderTarget(null); return false; }
  })();
  const rt = new THREE.WebGLRenderTarget(rtW, rtH, { type: halfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, depthBuffer: true });
  // Reuse scene depth for contact shading. Keep the renderbuffer fallback on
  // GPUs that cannot attach the sampled depth format to this color target.
  if (renderer.capabilities.isWebGL2) {
    rt.depthTexture = new THREE.DepthTexture(rtW, rtH, THREE.UnsignedIntType);
    renderer.setRenderTarget(rt);
    const complete = gl0.checkFramebufferStatus(gl0.FRAMEBUFFER) === gl0.FRAMEBUFFER_COMPLETE;
    renderer.setRenderTarget(null);
    if (!complete) { rt.dispose(); rt.depthTexture = null; }
  }
  // High or Low is one choice per launch: each has its own shaders and downloads.
  pickRenderer(initialTier === 0 && halfFloat && !!rt.depthTexture && !/[?&]classic/.test(location.search));
  if (GFX.hd) {
    // shaders change only once the files are here: a Chromebook that hasn't downloaded High's pack stays on Low
    try { await Promise.all([loadSurfaces(renderer), loadLeaves(), loadProps(renderer)]); installSun(); setRoomDetail("full"); }
    catch (e) { console.warn("Offshore: High surfaces didn't load, using Low", e); pickRenderer(false); }
  }
  if (GFX.hd) { rt.dispose(); rt.samples = 4; }
  const blit = makeBlit(); blit.mat.uniforms.tSrc.value = rt.texture;
  blit.mat.uniforms.tDepth.value = rt.depthTexture;
  const scene = new THREE.Scene();
  scene.matrixAutoUpdate = false;   // the scene root never moves: no forced re-walk of every object's matrix each frame
  const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.2, veryLowLoad ? 650 : lowLoad ? 900 : 2200);
  await step(0.12);

  const charP = loadCharacter(o.character);   // download while the city builds
  const sky = buildSky(scene, renderer, { low: lowLoad || isChromebook });
  await step(0.25);
  const beforeWorld = scene.children.length;
  const world = await buildWorld(scene, {});
  const island = scene.children.slice(beforeWorld).filter((m) => m.isMesh || m.isLine || m.isPoints);   // the town's own meshes (not its lights)
  await step(0.7);
  const charM = await charP, player = new Player(scene, world, charM); player.human = charM && charM.human;
  let showMotion;
  if (new URL(import.meta.url).searchParams.get("v") === "dev" &&
      new URLSearchParams(location.search).has("locomotion")) {
    const { locomotionDebug } = await import("../director/locomotion.js?v=dev");
    showMotion = locomotionDebug(player,scene);
  }
  const input = new Input(renderer.domElement);
  const rig = new CamRig(camera, world, player.yaw);
  const hud = new Hud(o.hud, world, o.sfx);
  let leftFoot=false, streetWet=0;
  player.onStep = (n, surface) => {
    if(surface==="water") o.sfx?.step?.(.45+n*.55,"water",0,false);
    else {
      leftFoot=!leftFoot;
      poolStep(world,o.sfx,player.pos);
      o.sfx?.step?.(.45+n*.55,floor(world,player.pos,surface),leftFoot ? -.13 : .13,!interiors?.inside && streetWet>.32);
    }
  };
  // the water: a plunge going in, strokes while swimming, a splash climbing out; a tip the first time
  player.onPlunge = (k) => { if (o.sfx && o.sfx.plunge) o.sfx.plunge(0.25 + k * 0.5); if (rig) rig.shake = Math.max(rig.shake || 0, k * 0.4); };
  player.onStroke = (v) => o.sfx && o.sfx.stroke && o.sfx.stroke(v);
  player.canClimb = () => !interiors?.inside;   // rooms keep their counters and vault doors
  player.onVault = (kind) => { o.sfx?.step?.(kind === "climb" ? .9 : .7, "wood", 0); if (kind === "climb") o.sfx?.grunt?.({ female: true, pitch: 1.1 }, 6, 0); };
  player.onClimb = () => o.sfx && o.sfx.splash && o.sfx.splash(2);
  await step(0.82);
  // Stage 2: the people of Vela Keys
  let peds = null;
  const gore = new Gore(scene, world);
  gore.sfx = o.sfx;
  const voice = makeVoice(o.sfx);   // eSpeak reads the lines (and does the screaming)
  { const sp = voice.speak.bind(voice), sub = hud.subtitle.bind(hud);   // strong language on or off, for every line said or shown
    voice.speak = (t, ...a) => sp(lang(t), ...a); hud.subtitle = (t, ...a) => sub(lang(t), ...a); }
  if (o.sfx) o.sfx.scream = (who, dist, pan) => voice.scream(who, dist, pan || 0);
  const heard = (pd) => (pd ? Math.hypot(pd.h.group.position.x - player.pos.x, pd.h.group.position.z - player.pos.z) : 0);
  const panOf = (pd) => {
    if (!pd) return 0;
    const dx = pd.h.group.position.x - player.pos.x, dz = pd.h.group.position.z - player.pos.z;
    const d = Math.hypot(dx, dz); if (d < 0.8) return 0;
    const rx = Math.cos(rig.yaw), rz = -Math.sin(rig.yaw);
    return Math.max(-0.8, Math.min(0.8, ((dx * rx + dz * rz) / d) * Math.min(1, d / 4)));
  };
  const pedHooks = { gore, sfx: o.sfx, count: o.peds || (veryLowLoad ? 12 : lowLoad ? 16 : GFX.hd ? 38 : 26), near: player.pos };   // the fight callbacks get filled in once there's a player to hit
  try { peds = await spawnPeds(scene, world, Object.assign(pedHooks, { onSpeak: (t, pd, mood) => { if (pd) voice.speak(t, pd.voice, heard(pd), mood, { pan: panOf(pd), speaker: pd, onPlay: () => hud.subtitle(t) }); }, progress: (k) => o.progress && o.progress(0.82 + k * 0.14) })); }
  catch (e) { console.warn("Offshore: pedestrians failed to load", e); }
  const cops = [];   // the Vela Keys PD: officers, kept out of sight until they're needed
  if (peds) try { for (let i = 0; i < (veryLowLoad ? 4 : lowLoad ? 6 : 12); i++) { cops.push(await peds.makeCop()); await frame(); } } catch (e) { console.warn("Offshore: police failed to load", e); }
  const npcs = [];   // the people behind counters, reused room to room
  if (peds) try { for (let i = 0; i < (lowLoad ? 3 : 6); i++) { npcs.push(await peds.makeNpc()); await frame(); } } catch (e) { console.warn("Offshore: interior people failed to load", e); }
  let police = null;

  // Stage 3: weapons
  const arsenal = new Arsenal({ scene, camera, world, player, rig, hud, peds, sfx: o.sfx });
  const carry = new Carry({ player, camera, gore, peds, world, root: o.hud, sfx: o.sfx, arsenal });   // after the arsenal: its arms go on after the guns'
  const NO_INPUT = { hit: () => false, down: () => false, keys: new Set(), take: () => [0, 0] };
  // Stage 5, early: the parked cars drive
  const traffic = new Traffic(scene, world, { count: o.cars || (veryLowLoad ? 10 : lowLoad ? 14 : GFX.hd ? 28 : 18), sfx: o.sfx });
  // the people at the wheel of the cars near you (real people, seated by vehicles.js)
  if (peds) try { for (let i = 0; i < (veryLowLoad ? 2 : lowLoad ? 3 : 6); i++) { await peds.makeDriver(); await frame(); } } catch (e) { console.warn("Offshore: drivers failed to load", e); }
  NIGHT.setLamps(world.props.lamps, world.props.lampMeshes);
  if (GFX.hd) NIGHT.addNeon(world.entrances.filter((e) => e.frame && !e.homeLot && e.face !== "none" && !e.roller && ["tideline", "downtown", "marina"].includes(world.districtAt(e.x, e.z)))
    .map((e) => ({ x: e.x + Math.sin(e.yaw) * 1.3, y: world.heightAt(e.x, e.z) + 2.8, z: e.z + Math.cos(e.yaw) * 1.3, col: [[1, .16, .3], [.12, .8, 1], [1, .5, .16]][e.seed % 3] })));
  const vehicles = new Vehicles({ world, player, rig, camera, hud, peds, sfx: o.sfx, prompt: o.hud.querySelector(".prompt"), scene, fx: arsenal.fx, traffic, low: lowLoad });
  const customs = new Customs({ world, vehicles, hud, sfx: o.sfx, root: o.hud, rig, police });   // Salt Line Customs: drive into the bay, change the car
  customs.npcs = npcs;   // the mechanic is one of the counter people, on loan while you're in the bay
  customs.say = (t, pd) => { if (pd) voice.speak(t, pd.voice, heard(pd), "calm", { pan: panOf(pd), priority: true, speaker: pd, onPlay: () => hud.subtitle(t) }); else hud.subtitle(t); };
  // your health; cars and blasts take it
  const life = new Life({ player, world, rig, hud, root: o.hud, blit, sfx: o.sfx, vehicles });
  player.onLand = (v, surface) => life.land(v, floor(world,player.pos,surface), !interiors?.inside && streetWet > .32);
  const mental = new MentalState({ root: o.hud, hud, sfx: o.sfx, rig, scene, world, player, camera, voice, peds, vehicles, life, canvas: renderer.domElement });
  const threats = new ThreatBus(16);
  carry.vehicles = vehicles;
  const homeGarage = new HomeGarage({ world, vehicles, hud, sfx: o.sfx, carry, player, scene });   // the garage at home: one kept car, a chair
  arsenal.say = (t, pd) => { if (pd) voice.speak(t, pd.voice, heard(pd), "scared", { pan: panOf(pd) }); };
  // fights: a shove back, a punch landing on you, whether you're down
  arsenal.vehicles = vehicles; arsenal.traffic = traffic;
  pedHooks.isDown = () => life.dead || life.knock > 0;
  pedHooks.onShove = (pd, dx, dz) => {
    if (vehicles.driving || life.down) return;
    player.vel.x += dx * 5.5; player.vel.z += dz * 5.5; rig.shake = Math.max(rig.shake, 0.25);
    if (o.sfx && o.sfx.punch) o.sfx.punch("fist", 0);
    if (Math.random() < 0.25) life.fling({ dir: new THREE.Vector3(dx, 0.3, dz), force: 3.5 }, 1.3);
  };
  pedHooks.onHitPlayer = (pd, dmg, dir) => {
    if (vehicles.driving || life.down) return;
    life.damage(dmg, { point: player.pos.clone().setY(player.pos.y + 1.4), dir: dir.setY(0.15), force: 2.5, cause: "fist" });
    if (o.sfx && o.sfx.punch) o.sfx.punch("fist", 0);
  };
  // the police and the wanted level
  // how you look, as the police would write it down. Worked out again only when the character really changes
  let lookOf = null, look = { outfit: "", face: "", wearing: "", hair: "" };
  const looks = () => {
    const p = player.human && player.human.p;
    if (p && p !== lookOf) { lookOf = p; look = { outfit: [p.outfit, p.topColor, p.pantsColor].join("|"), face: [p.sex, p.hair, p.hairColor, p.hat].join("|"), wearing: wearing(p), hair: hairOf(p) }; }
    return look;
  };
  police = new Police({ scene, world, player, peds, traffic, vehicles, life, hud, input, sfx: o.sfx || {}, fx: arsenal.fx, arsenal, cops, camera, rig, sky, root: o.hud, threats, mental,
    outfit: () => looks().outfit, face: () => looks().face, wearing: () => looks().wearing, hair: () => looks().hair,
    say: (t, pd) => { if (pd) voice.speak(t, pd.voice, heard(pd), "angry", { pan: panOf(pd), speaker: pd, onPlay: () => hud.subtitle(t) }); } });
  police.perp = player.human && player.human.p && player.human.p.sex < 0.5 ? "woman" : "man";   // how witnesses describe you
  vehicles.onCarDestroyed = (c) => police.carDestroyed(c);
  // what the street knows about you: every moving car (for people crossing) and whether you've a gun out (people and drivers react)
  const armedNow = () => { const w = arsenal.weapon; return !!(w && !w.melee); };
  const movingCars = [];
  function pedestrianTraffic() {
    movingCars.length = 0;
    for (const c of vehicles.all()) {
      if (!c.hidden && (c.ai || c === vehicles.car || vehicles.dyn.has(c))) movingCars.push(c);
    }
    return movingCars;
  }
  if (peds && peds.bind) peds.bind({ cars: pedestrianTraffic, armed: armedNow, onDriverKilled: (c) => vehicles.driverKilled(c), mental, threats, life });
  // gunpoint: someone going for your gun (the struggle), throwing it, or turning it on you
  const holdup = new Holdup({ scene, world, player, peds, arsenal, hud, root: o.hud, sfx: o.sfx || {}, fx: arsenal.fx, life, rig, police, vehicles, mental, threats,
    say: (t, pd) => { if (pd) voice.speak(t, pd.voice, heard(pd), "angry", { pan: panOf(pd), speaker: pd, onPlay: () => hud.subtitle(t) }); } });
  if (peds && peds.bind) peds.bind({ grab: (pd) => !interiors || !interiors.inside ? holdup.grab(pd) : false });
  traffic.armed = armedNow;
  traffic.life = life; vehicles.life = life; life.gore = gore; if (peds) peds.fx = arsenal.fx;
  traffic.onImpact = (c, x, z, dx, dz, v, other, width) => {
    vehicles.hit(c, [x,z], [dx,dz], v, other, undefined, width);
    if (v > 11) threats.emit(x, z, "carCrash", Math.min(1.0, v / 22), 28, threats.time);
  };
  // gunfire: drivers panic, and cars take rounds (enough of them and they go up)
  arsenal.onShot = (pos, hit) => {
    traffic.panic(pos.x, pos.z, 75, true);
    if (!hit || !hit.point) return;
    // the first car along the round's path takes it
    const all = vehicles.all(), dx = hit.point.x - pos.x, dz = hit.point.z - pos.z, L = Math.hypot(dx, dz);
    for (let t = 0.5; t < L; t += 0.35) {
      const x = pos.x + dx * t / L, z = pos.z + dz * t / L, y = pos.y + 1.4 + (hit.point.y - pos.y - 1.4) * t / L;
      const c = all.find((k) => k !== vehicles.car && !k.hidden && Math.abs(k.x - x) < 3 && Math.abs(k.z - z) < 3 && vehicles.touching(k, x, z, 0) && y < (k.y || 0) + (k.m ? k.m.cab.roof : 1.5));
      if (c) { c.byPlayerT = performance.now(); if (!c.wreck) vehicles.shot(c, x, y, z, dx / L, dz / L); return; }
    }
    // a round into spilt fuel on the road can light it
    if (vehicles.damage) vehicles.damage.shotAt(hit.point.x, hit.point.z);
  };
  /* ---- what the pause menu shows: stats, the brief (everything said and shown), the clock ---- */
  const stats = { played: 0, foot: 0, drive: 0, shots: 0, downed: 0, deaths: 0, bills: 0, wrecks: 0, lamps: 0, hydrants: 0, trips: 0, hijacks: 0, maxWanted: 0, busted: 0, copsDowned: 0, headshots: 0, disables: 0, defuses: 0, stowed: 0, dismembers: 0 };
  pedHooks.onDisable = (pd, kind) => { stats.disables++; mental.recordDisable(pd, kind); };
  pedHooks.onGore = (pd, kind, hackCount) => { stats.dismembers++; mental.recordGore(pd, kind, hackCount); };
  const wrap = (obj, name, fn) => { if (!obj || !obj[name]) return; const f = obj[name].bind(obj); obj[name] = (...a) => { const r = f(...a); fn(...a); return r; }; };
  let interiors = null;
  const shot0 = arsenal.onShot;
  arsenal.onShot = (pos, hit) => {
    stats.shots++;
    shot0(pos, hit);
    if (mental && mental.onPlayerShot) mental.onPlayerShot(pos, hit);
    if (interiors && interiors.inside) {
      interiors.startle(pos);
      interiors.reportCrime("shots");
    }
    else if (police) police.crime("shots", pos, { weapon: arsenal.weapon ? arsenal.weapon.id : "gun" });
  };
  wrap(vehicles, "explode", () => stats.wrecks++);
  wrap(vehicles, "breakLamp", () => stats.lamps++);
  wrap(vehicles, "breakHydrant", () => stats.hydrants++);
  wrap(vehicles, "enter", (c) => { if (c && c.ai !== undefined) stats.hijacks++; });
  wrap(life, "die", () => stats.deaths++);
  if (life && life.respawn) { const r0 = life.respawn.bind(life); life.respawn = () => { const jail = !!life.busted; holdup.reset(); r0(); stats.bills += jail ? 300 : 150; }; }
  if (peds && peds.damage) { const d0 = peds.damage.bind(peds);
  const before = (pd) => ({ was: pd.dead, wasHostile: !!(pd.cop || (pd.free && pd.free.mode === "fight") || (pd.anger || 0) >= 2.2), wasHelpless: !!(pd.incap || pd.ko || (pd.hands || 0) > 0 || (pd.cower || 0) > 0) });
  // the bookkeeping after a hit: stats, the mental state, the crime. Also used for kills that skip damage() (a car crushing someone on the ground)
  const after = (pd, hit, { was, wasHostile, wasHelpless }) => {
    if (!was && pd.dead) {
      if (voice && voice.cancelSpeaker) voice.cancelSpeaker(pd);
      stats.downed++; if (pd.cop && hit && hit.byPlayer) stats.copsDowned++; if (hit && hit.decap) stats.headshots++;
      if (hit && hit.byPlayer) mental.recordKill(pd, { hostile: wasHostile, helpless: wasHelpless, car: !!(hit && hit.car) });
    }
    if (hit && hit.byPlayer && !was) {
      const crimeKind = pd.dead ? (pd.cop ? "copkill" : "murder") : (pd.cop ? "copassault" : "assault");
      if (interiors && interiors.inside) interiors.reportCrime(crimeKind);
      else if (police) {
        // what a witness saw: what it was done with, to whom, and how (witness.js puts the words together)
        const w = arsenal.weapon;
        const weapon = hit.car ? "car" : hit.blast ? "blast" : hit.melee ? (hit.blade ? "machete" : w && w.id === "melee" ? "bat" : "fists") : w && !w.melee ? w.id : "gun";
        police.crime(crimeKind, pd.rag ? pd.rag.p[0] : pd.h.group.position, { weapon, dead: !!pd.dead, decap: !!(hit.decap || (pd.dead && pd.headless)), fight: wasHostile && !pd.cop,
          victim: pd.cop ? "cop" : pd.voice && pd.voice.female ? "woman" : "man" });
      }
    }
  };
  peds.damage = (pd, hit) => { const b = before(pd); const r = d0(pd, hit); after(pd, hit, b); return r; };
  peds.onCrushKill = (pd, hit) => after(pd, hit, { was: false, wasHostile: false, wasHelpless: true }); }
  let clockMin = 19 * 60 + 12;   // dusk on Vela Keys; a game minute every two seconds (cycles through sunny day & foggy night)
  const advanceTime = (mins) => { clockMin = ((clockMin + mins) % 1440 + 1440) % 1440; };
  const clockStr = () => { const m = Math.floor(clockMin) % 1440, h = Math.floor(m / 60), mm = m % 60; return ((h + 11) % 12 + 1) + ":" + String(mm).padStart(2, "0") + (h < 12 ? " AM" : " PM"); };
  const brief = [];
  const note = (kind, text) => { brief.unshift({ kind, text: text.replace(/\{([^}]+)\}/g, "[$1]"), at: clockStr() }); if (brief.length > 40) brief.pop(); };
  let subsOn = true;
  const sub0 = hud.subtitle.bind(hud); hud.subtitle = (t) => { note("said", t); if (subsOn) sub0(t); };
  const tip0 = hud.tip.bind(hud); hud.tip = (t, ms) => { note("tip", t); tip0(t, ms); };
  SET.on((k, v, S) => {
    rig.sens = (S.sens || 100) / 100; rig.invert = !!S.invert; rig.baseFov = S.fov || 70; rig.shakeMul = S.shake === false ? 0 : 1; rig.motionBlur = S.motionBlur !== false; subsOn = S.subtitles !== false;
    arsenal.aimMode = S.aimMode || "partial";
    arsenal.aimStrength = (S.aimStrength ?? 80) / 100;
    arsenal.aimZone = S.aimZone || "chest";
    gore.mode = S.gore || "full"; arsenal.setFun(gore.mode === "confetti");   // Settings > Gore
    if (!subsOn && hud.subEl) hud.subEl.classList.remove("on");
  });
  // fast travel: haze thins with altitude so the island reads from the sky
  const fogMats = []; scene.traverse((m) => { if (m.material && m.material.uniforms && m.material.uniforms.uFogD) fogMats.push(m.material.uniforms.uFogD); });
  let FOG0 = scene.fog.density;
  // and the dusk/dawn haze (pink, purple) goes neutral up there, so the island isn't seen through a rose filter
  const _fogN = new THREE.Color();
  const setFog = (k) => {
    const d = FOG0 * (1 - 0.9 * k); scene.fog.density = d; for (const u of fogMats) u.value = d;
    if (k > 0) { const c = scene.fog.color, l = c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722; c.lerp(_fogN.setRGB(l * 0.9, l * 0.97, l * 1.1), Math.min(1, k * 1.3)); }
  };
  const travel = new Travel({ scene, sky, world, player, rig, camera, blit, sfx: o.sfx || {}, hud, vehicles, life, setFog, isFast: () => veryLow, onArrive: (sp) => { stats.trips++; hud.area = null; } });
  life.travel = travel;
  /* headshots: every one counts; the first, and every few after, rides the bullet cam */
  const bulletcam = new BulletCam({ scene, camera, rig, blit, sfx: o.sfx || {}, hud, world });
  let heads = 0, nextCine = 1;
  arsenal.onHeadshot = (hit, dir, muzzle, apply) => {
    heads++; stats.headshots++;
    mental.recordHeadshot(hit.ped);
    if (heads < nextCine || bulletcam.active || travel.active || life.down || vehicles.driving || interiors.inside) return false;
    nextCine = heads + 3 + ((Math.random() * 3) | 0);
    const pd = hit.ped;
    return bulletcam.start({ from: muzzle, to: hit.point, dir, apply, body: () => (pd.rag ? pd.rag.p[0] : pd.h.group.position) });
  };
  // interiors: nearly every building's door opens (plus shop menus, robberies, breach squads)
  interiors = new Interiors({ scene, world, player, rig, hud, sfx: o.sfx || {}, voice, npcs, peds, police, vehicles, arsenal, playerLife: life, advanceTime, root: o.hud, gore, fx: arsenal.fx, mental,
    say: (t, pd) => { if (pd) voice.speak(t, pd.voice, heard(pd), pd.surrender ? "scared" : "calm", { pan: panOf(pd), priority: true, speaker: pd, onPlay: () => hud.subtitle(t) }); else hud.subtitle(t); } });
  interiors.on = (e) => { if (e === "near-door") hud.tipOnce("door", "{E} goes in. Nearly every door on the island opens."); };
  // Keys Federal: the bank job (heist.js)
  const heist = new Heist({ interiors, police, player, hud, sfx: o.sfx || {}, voice, scene, world, arsenal, life, root: o.hud, getClock: () => clockMin, say: interiors.say });
  interiors.heist = heist; police.masked = () => heist.mask.on;
  // safehouse routines + bed/fridge/stash/caseboard
  const homeLife = new HomeLife({ interiors, player, hud, sfx: o.sfx || {}, camera, playerLife: life, arsenal, police, advanceTime, mental, heist }); interiors.life = homeLife;
  vehicles.onChange = (c) => homeLife.changeAt(c);
  hud.home = interiors.home || null; hud.blips = () => police.blips().concat(drones.blips()); travel.police = police; interiors.police = police; customs.police = police; travel.interiors = interiors; arsenal.targets = () => police.targets().concat(drones.targets(), heist.targets());
  arsenal.xBlocked = () => !!police.xNear;   // X is surrender while the police are on you, not a grab
  life.onRespawn = (jail) => { player.rest(); if (interiors.inside) interiors.forceLeave(); if (bulletcam.cancel) bulletcam.cancel(); police.reset(); if (jail) stats.busted++; };
  police.onLevel = (n) => { stats.maxWanted = Math.max(stats.maxWanted, n); if (n > 0) hud.tipOnce("wanted", TIPS.wanted); };
  police.onLead = (k) => { if (police.wanted && TIPS["lead:" + k]) hud.tipOnce("lead:" + k, TIPS["lead:" + k]); };
  { const enter0 = vehicles.enter.bind(vehicles); vehicles.enter = (c) => { if (c.cop) { police.crime("copcar", c); police.loseCruiser(c); } else if (c.ai) police.crime("carjack", c); return enter0(c); }; }
  wrap(vehicles, "explode", (c) => { if (performance.now() - (c.byPlayerT || -1e9) < 15000) police.crime("explosion", c); });
  { let ram = 0; const ic0 = vehicles.impactCar.bind(vehicles); vehicles.impactCar = (c, ...a) => { if (c.cop && vehicles.car && c !== vehicles.car && performance.now() - ram > 2000) { ram = performance.now(); police.crime("copassault", c); } return ic0(c, ...a); }; }
  // dynamic storm thunder audio hook
  sky.onThunder = (v) => { if (o.sfx && o.sfx.thunder) o.sfx.thunder(v); };

  // indie horror flashlight (KeyL toggles manually; auto-illuminates outdoors on foggy nights)
  const flashLight = new THREE.SpotLight(0xfff0d0, 0, 26, Math.PI / 5.4, 0.58, 1.45);
  const flashTarget = new THREE.Object3D();
  scene.add(flashLight); scene.add(flashTarget);
  flashLight.target = flashTarget;
  let flashOverride = null;
  const _flashDir = new THREE.Vector3(), _white = new THREE.Color(1, 1, 1), _lockdown = new THREE.Color(1, 0.42, 0.38);

  // key tips: the basics as you start, the rest the first time they matter
  const TIPS = {
    move: "{W} {A} {S} {D} to move. Hold {Shift} to sprint, {Space} to jump, {L} for flashlight.",
    weapons: "Hold {Tab} for the weapon wheel. {1} {2} {3} pick a weapon too.",
    phone: "{\u2191} or middle click takes out your phone. Arrows or the wheel move, {Enter} picks, {Backspace} goes back.",
    pause: "{Esc} pauses. {M} opens the map: pick a street there to fast travel.",
    wheel: "Point at a weapon, then let go of {Tab}. Time slows while you choose.",
    "equip:pistol": "Right click or {Q} to aim. Tap to lock the aim on, tap again to lower it. Click or {E} fires.",
    "equip:shotgun": "The shotgun loads one shell at a time. Fire to stop loading early.",
    aim: "Lock-on finds nearby targets when you aim. Nudge up for headshots, aim at limbs to disable, or press {Z} / {C} to switch targets. Adjust targeting in Settings.",
    empty: "Out of rounds. {R} reloads.",
    "near-car": "Use {E} at a hood, trunk or passenger door. At the driver door, {E} gets in and {V} opens it.",
    melee: "Unarmed, click or {F} combos punches; right-click throws a heavy knockout blow. {4} gets the bat, {5} the machete.",
    "equip:melee": "Click or {F} for a 3-hit bat combo; right-click for a heavy knockout swing.",
    "near-part": "{E} picks it up. Click or {E} throws it, or carry it to a car trunk and press {E} to stow.",
    "near-body": "{E} hoists the body over your shoulder. Walk to a car trunk to stow them.",
    "carry:body": "Heavy going: no running, no weapons. {E} sets them down, or stows them in a nearby car trunk.",
    "stow:body": "Stowed in the trunk. Walk behind the trunk with empty hands and press {E} to unload.",
    "equip:machete": "Click or {F} to slash, right-click for an overhead cleave. Aim at limbs, neck, or waist to dismember.",
    wanted: "Wanted. Hollow stars: it's been reported, but nobody can describe you. Each symbol under the stars is something that ties you to it. Break their line of sight, then hide, change cars or get out of the area on the radar.",
    "lead:car": "They've linked the car to you. Leave it where nobody's looking and that symbol goes.",
    "lead:clothes": "They know what you're wearing. Change at home, or out of the trunk of a car you've driven: open it, then {V}.",
    "lead:face": "They've seen your face. Keep your distance from officers: up close they'll know you. A new haircut changes that.",
    "lead:weapon": "They know what you're carrying. Put it away and that symbol goes.",
    "in-car": "{W} drives, {S} brakes and reverses, {A} {D} steer, {Space} is the handbrake. {H} sounds the horn. {E} gets out.",
    "near-person": "Hold {Q} while unarmed to talk to someone: {E} greets or defuses tense situations, {R} taunts."
  };
  vehicles.on = (e) => { if (TIPS[e]) hud.tipOnce(e, TIPS[e]); };
  // the street's small life: bins, litter, people sleeping rough, cats, and talking to people
  const HOLLIS = { female: true, pitch: 1.04, age: 30 };
  const street = new StreetLife({ scene, world, player, rig, peds, vehicles, hud, mental, armed: armedNow, unarmed: () => !arsenal.weapon, sfx: o.sfx || {}, root: o.hud, low: lowLoad, veryLow: veryLowLoad,
    say: (t, pd, mood) => { voice.speak(t, pd ? pd.voice : HOLLIS, pd ? heard(pd) : 0, mood, { pan: panOf(pd), priority: true, speaker: pd, onPlay: () => hud.subtitle(t) }); } });
  street.on = (e, arg) => {
    if (e === "defuse") { stats.defuses++; mental.recordDefuse(arg); return; }
    if (TIPS[e]) hud.tipOnce(e, TIPS[e]);
  };
  try { await street.load(); await street.makePeople(); } catch (e) { console.warn("Offshore: street life failed to load", e); }
  // odd little moments that turn up on their own near you (a voice from a drain, a pelican preacher...)
  const encounters = new Encounters({ scene, world, player, peds, hud, mental, getClock: () => clockMin / 60,
    say: (t, pd, mood) => { voice.speak(t, pd ? pd.voice : HOLLIS, pd ? heard(pd) : 0, mood, { pan: panOf(pd), priority: true, speaker: pd, onPlay: () => hud.subtitle(t) }); } });
  street.encounters = encounters;
  const market = street.market = new Market(world, encounters.say);
  if (peds) await market.load(peds);
  const fountain = new Fountain(scene, o.sfx || {}, encounters.say, hud);
  encounters.fountain = fountain;
  hud.blips = () => police.blips().concat(drones.blips(), encounters.blips());
  wrap(vehicles, "blast", (x, y, z) => { street.blast(x, z); threats.emit(x, z, "explosion", 1.5, 65, threats.time); });
  // the debug menu: hold 1 2 3 8 9 0 for three seconds
  // the controller: haptics, adaptive triggers and the light bar (js/pad.js does the talking to the pad)
  const feel = new Feel({ world, player, vehicles, life, arsenal, interiors, homeLife, get police() { return police; }, sfx: o.sfx });
  const sessionXpOf = () => Math.floor(stats.played * 0.4 + stats.foot * 0.08 + stats.drive * 0.03 + stats.downed * 28 + stats.headshots * 22 + stats.disables * 35 + stats.defuses * 40 + stats.stowed * 20 + stats.hijacks * 15 + stats.trips * 10 + Math.max(0, hud.cash - 4820) * 0.05);
  const levelInfo = () => {
    let baseXp = 0; try { baseXp = parseInt(localStorage.getItem("lowtide_xp_base") || "0", 10) || 0; } catch (e) {}
    const totalXp = Math.max(0, baseXp + sessionXpOf());
    let level = 1, need = 250, rem = totalXp;
    while (rem >= need && level < 99) { rem -= need; level++; need = Math.round(250 + (level - 1) * 140); }
    return { level, rem, need };
  };
  const setPlayerLevel = (lvl) => {
    const target = Math.max(1, Math.min(99, Math.round(lvl)));
    let needSum = 0;
    for (let l = 1; l < target; l++) needSum += Math.round(250 + (l - 1) * 140);
    const baseXp = needSum - sessionXpOf();
    try { localStorage.setItem("lowtide_xp_base", String(baseXp)); } catch (e) {}
  };
  const debug = new DebugMenu({ root: o.hud, scene, input, police, peds, traffic, interiors, heist, threats, arsenal, life, player, hud, sky, mental, advanceTime, getClock: clockStr, getLevel: () => levelInfo().level, setLevel: setPlayerLevel });
  // five stars: the drones (loudspeakers with your description, a citywide siren, strike drones that dive at you)
  const PA = { female: true, pitch: 0.82, age: 45 };
  const drones = new Drones({ scene, world, player, police, vehicles, life, hud, interiors, sfx: o.sfx || {}, rig, root: o.hud, low: lowLoad,
    describe: () => describe(player.human && player.human.p, police.match),
    say: (t, dist, radio) => { const line = (radio ? "" : "Police drone: ") + t; voice.speak(t, PA, radio ? 0 : (dist || 0), "calm", radio ? { priority: true, onPlay: () => hud.subtitle(line) } : { pa: true, onPlay: () => hud.subtitle(line, { priority: true }) }); } });
  police.drones = drones;
  debug.drones = drones;
  { const shot1 = arsenal.onShot; arsenal.onShot = (pos, hit) => { shot1(pos, hit); if (!interiors.inside) { street.scare(pos.x, pos.z, 35); threats.emit(pos.x, pos.z, "gunshot", 0.9, 45, threats.time); } }; }
  carry.on = (e) => {
    if (e === "stow:body") { stats.stowed++; mental.recordStow("body"); }
    else if (e === "stow:part") { stats.stowed++; mental.recordStow("part"); }
    if (TIPS[e]) hud.tipOnce(e, TIPS[e]);
  };
  arsenal.on = (e) => { if (TIPS[e]) hud.tipOnce(e, TIPS[e]); if (e === "equip:shotgun") hud.tipOnce("equip:pistol", TIPS["equip:pistol"]); };
  // the phone: how much of its body, glare and prints is worked out live follows Graphics quality (0 Very Low .. 3 Ultra)
  const _phoneSun = new THREE.Vector3(), rgb = (c, k) => [c.r * k, c.g * k, c.b * k];
  const phone = new Phone({ root: o.hud, input, hud, world, player, sfx: o.sfx || {}, life, shore: { promenade, waterline }, clock: () => clockStr().slice(0, -3),
    level: () => (tier ? 2 - tier : software ? 1 : SET.get("quality") === "ultra" ? 3 : 2),
    blocked: () => life.down || life.dead || life.busted || travel.active || bulletcam.active || !!interiors.shopMenu || !!customs.open || customs.inBay || homeLife.active || interiors.watching || interiors.grabbing || arsenal.wheelOpen || !!heist.mini || debug.open,
    calm: () => input.locked && !interiors.inside && !police.wanted && !arsenal.weapon && !vehicles.driving,
    look: () => {
      const u = sky.sky.material.uniforms, night = sky.nightFactor || 0, room = !!interiors.inside && !homeLife.outsideShot, sun = u.uSun.value, k = room ? 0.5 : 1;
      _phoneSun.copy(u.uSunDir.value);
      return { yaw: rig.yaw, pitch: rig.pitch, top: room ? [0.3, 0.28, 0.25] : rgb(u.uTop.value, 1), hor: room ? [0.5, 0.44, 0.36] : rgb(u.uHor.value, 1), ground: room ? [0.1, 0.08, 0.07] : rgb(u.uHor.value, 0.16),
        sun: rgb(sun, k * (1 - 0.8 * night) * (1 - 0.8 * sky.rainLevel)), sunDir: [_phoneSun.x, _phoneSun.y, _phoneSun.z], glare: 0.34 - 0.16 * night, lit: 1 };
    } });
  if (D) phone.nextCall = 0;   // nobody rings in the middle of a shot
  let tipClock = 0;
  let tipFlip = false;
  const startTips = (dt) => {
    const was = tipClock; tipClock += police.wanted ? 0 : dt;
    if (was < 1.5 && tipClock >= 1.5) hud.tipOnce("move", TIPS.move);
    if (was < 14 && tipClock >= 14) hud.tipOnce("weapons", TIPS.weapons);
    if (was < 26 && tipClock >= 26) hud.tipOnce("phone", TIPS.phone);
    if (was < 40 && tipClock >= 40) hud.tipOnce("pause", TIPS.pause);
    if (was < 70 && tipClock >= 70) hud.tipOnce("melee", TIPS.melee);
    const c = vehicles.car; if (c && !tipFlip && Math.abs(c.flip || 0) > 1.1 && !(c.airT > 0) && (tipFlip = true)) hud.tipOnce("rightCar", "Upside down? Hold {W} or steer to rock the car back onto its wheels, or {E} to climb out.");
  };

  // Legacy filtering remains an opt-in display setting.
  const pavingSamples=software ? 1 : hw.weak ? 2 : 4;
  crunch(scene, SET.get("ps1") !== false,pavingSamples);
  scene.traverse((m) => { const mt = m.material; if (mt && mt.isMeshPhysicalMaterial && !mt.userData.hd) { mt.sheen = 0; mt.clearcoat = 0; mt.iridescence = 0; mt.transmission = 0; mt.specularIntensity = 0.5; mt.needsUpdate = true; } });
  const sm=document.createElement("canvas");sm.width=sm.height=64;
  const ctx=sm.getContext("2d"),soft=ctx.createRadialGradient(32,32,0,32,32,32);
  soft.addColorStop(0,"#000000c0");soft.addColorStop(.46,"#00000074");soft.addColorStop(1,"#00000000");
  ctx.fillStyle=soft;ctx.fillRect(0,0,64,64);
  const blobGeo = new THREE.PlaneGeometry(1.32,1.06).rotateX(-Math.PI / 2), blobMat = new THREE.MeshBasicMaterial({ map:new THREE.CanvasTexture(sm), transparent: true, opacity: .82, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const blob = (g) => { const m = new THREE.Mesh(blobGeo, blobMat); m.position.y = 0.03; m.renderOrder = 3; g.add(m); return m; };
  const contact = player.model && blob(player.model);
  if (peds) for (const pd of peds.peds) blob(pd.h.group);

  // warm up: compile every shader before the first real frame
  rig.update(0, input, player); sky.update(0, player.pos, camera.position, clockMin, 0);
  const seen = { calls: 0, tris: 0, frame: 0 };
  const timer = TIMING || GFX.hd ? new DrawTimer(gl0) : null, highScale = new HighScale();
  const lightDir=new THREE.Vector3();
  const guests = new Set();   // other players' people and cars (online.js): in the sun pass like everyone else
  const localSun = new LocalSun(), hdSun = GFX.hd ? new SunShadows() : null, hdPost = GFX.hd ? new PostHD() : null;
  const _sunView = new THREE.Vector3(), _sunCol = new THREE.Color();
  const crowdView = new CrowdView(peds?.peds || []);
  let tier = initialTier, low = lowLoad, veryLow = veryLowLoad, ps1 = SET.get("ps1") !== false;
  const boulevard = new Boulevard(scene, world);
  const props = new PropView(scene, [...world.instances, street.binMesh, street.lidMesh, street.linerMesh, street.canMesh]);
  // in a room (not the safehouse's tour shot, which looks in from the street) or the Customs bay: the island is out of sight
  const indoorView = () => (!!interiors.inside && !homeLife.outsideShot) || customs.inBay;
  // what would still go to the GPU from in there: everything drawn without frustum culling, and the street cells left as
  // they were outside. Put away for that one render and put straight back, so whoever owns .visible never sees it changed
  const sealed = [], seal = (o) => { if (o && o.visible) { o.visible = false; sealed.push(o); } };
  const alive = (list) => { for (let i = 0; i < list.length; i++) if (list[i].life > 0) return true; return false; };
  const spray = scene.children.find((m) => m.isPoints && m.geometry === vehicles.spray?.g);   // burst hydrants
  const sealIsland = () => {
    for (const m of island) seal(m);
    for (const g of props.groups) seal(g.draw);
    for (const m of street.meshes) seal(m);
    seal(vehicles.debris?.mesh); seal(vehicles.boom?.pts); seal(spray);
    // blood, gibs and sparks happen in rooms too: left out only while none of them is alive
    if (!alive(gore.gibs.list)) seal(gore.gibMesh);
    if (!alive(gore.drops.list)) seal(gore.pts);
    if (!alive(arsenal.fx.sp)) seal(arsenal.fx.points);
  };
  const unsealIsland = () => { for (const o of sealed) o.visible = true; sealed.length = 0; };
  const refreshView = (cam = camera) => {
    const detail = 1 - budget.pressure*.09;
    if (indoorView()) {   // only the walkers' culling needs the view in here: no street cells or props to sort out
      cam.updateMatrixWorld(); const S = world.surfaces;
      S.frustum.setFromProjectionMatrix(S.matrix.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse));
      return;
    }
    if((!interiors.inside || homeLife.outsideShot) && !customs.inBay && !travel.active)world.shade.update(cam.position,
      lightDir.subVectors(sky.sun.position,sky.sun.target.position).normalize(),sky.rainLevel,sky.nightFactor);
    world.surfaces.update(cam,tier,travel.active,detail);
    props.update(world.surfaces.frustum,cam.position,(veryLow ? 84 : low ? 136 : 240)*detail,travel.active);
  };
  const litMaterials = Object.values(world.materials).filter(m=>m.emissiveMap);
  let catchUp = false;   // stepping without drawing
  const draw = (cam = camera) => {
    if (catchUp) return;
    refreshView(cam);
    if (!D) peds?.sight.note(cam);   // who can be seen: nobody comes or goes on screen (sight.js)
    updateMouths(performance.now());
    if(contact){
      const p=player.pos, lift=interiors.inside ? 0 : Math.max(0,p.y-world.heightAt(p.x,p.z));
      contact.visible=!vehicles.driving && !player.swim && lift<1.85;
      contact.position.y=.028-lift;
      contact.scale.setScalar(1+.18*lift);
    }
    const night = sky.nightFactor || 0;
    for (const mat of litMaterials) mat.emissiveIntensity = mat === world.materials.signs || mat === world.materials.blades ? .32+night : .07+.65*night;
    const now=performance.now(), drawTime=Math.max(0,(now-(draw.t || now))/1000);
    draw.t=now;
    world.skyline.update(Math.min(.1,drawTime));
    const simCam = vehicles.camera; vehicles.camera = cam;   // car detail follows the view being drawn
    try { vehicles.draw(drawTime); } finally { vehicles.camera = simCam; }
    NIGHT.update(cam, world.heightAt);
    // hidden top-level groups (pooled people, far props) skip the per-frame matrix walk; shown again, they update this same frame
    for (const c of scene.children) c.matrixWorldAutoUpdate = c.visible;
    const post=blit.mat.uniforms;
    const clearDay = Math.max(0,1-night*1.5) * (1-.84*sky.rainLevel) * Math.min(1,sky.sun.intensity*.5);
    const local = !hdSun && !tier && !ps1 && !!rt.depthTexture && budget.pressure===0 &&
      !interiors.inside && !customs.inBay && !travel.active && clearDay>.03 &&
      localSun.prepare(renderer, SET.get("quality")==="ultra" ? 2048 : 1024);
    world.shade.local.value = local ? clearDay : 0;
    post.uSunParams.value.w = 0;
    if (!local && localSun.target) {
      post.tSunDepth.value = null;
      localSun.release();
    }
    // All tiers use the same display transform.
    timer?.begin();
    if (hdSun) {
      const inside = (interiors.inside && !homeLife.outsideShot) || customs.inBay;
      if (inside || travel.active) hdSun.off();
      else {
        if (!hdSun.batches) hdSun.setup(world, [street.binMesh, street.lidMesh]);
        hdSun.prepare(renderer, SET.get("quality") === "ultra" ? 2048 : tier ? 1024 : 1536);
        hdSun.draw(renderer, cam, lightDir, 1 - .8 * sky.rainLevel * (1 - night), { player, peds, vehicles, loose: guests });
      }
      const m = cam.projectionMatrix.elements;
      post.uSunParams.value.set(1 / m[0], 1 / m[5], 0, 0);
      _sunView.copy(lightDir).transformDirection(cam.matrixWorldInverse);
      post.uSunView.value.set(_sunView.x, _sunView.y, _sunView.z, inside ? 0 : 1);
      post.uSunCol.value.copy(sky.sun.color).multiplyScalar(sky.sun.intensity * .2 * (1 - .8 * sky.cloudCov));
      post.uHaze.value = .0016 + sky.fogDensity * .5;
    }
    renderer.setRenderTarget(rt);
    if (indoorView()) sealIsland();
    try {
      if (peds) crowdView.begin(peds.peds,cam,world.surfaces.frustum,rt.height,tier,!ps1 && !budget.pressure && !travel.active);
      renderer.render(scene, cam);
    } finally {
      crowdView.restore();
      unsealIsland();
    }
    seen.detailedWalkers = crowdView.detailed;
    seen.compactWalkers = crowdView.compact;
    seen.culledWalkers = crowdView.culled;
    seen.calls = renderer.info.render.calls; seen.tris = renderer.info.render.triangles;
    if (local) localSun.draw(renderer,cam,lightDir,post,world,player,peds,vehicles);
    seen.sunCalls = hdSun ? hdSun.calls : local ? localSun.calls : 0;
    seen.sunTris = hdSun ? hdSun.triangles : local ? localSun.triangles : 0;
    post.uClip.value.set(cam.near,cam.far,rt.depthTexture && !veryLow && budget.pressure<2 ? 1 : 0);
    const ssr=Math.max(0,Math.min(1,((boulevard.wet||0)-.35)/.5));
    if (post.uClip.value.z && ssr>.01) {
      const m=cam.projectionMatrix.elements;
      post.uUp.value.set(0,1,0).transformDirection(cam.matrixWorldInverse);
      post.uStreet.value.set(m[0],m[5],0,ssr);
    } else post.uStreet.value.w=0;
    if (hdPost) hdPost.run(renderer, rt, cam, post);
    renderer.setRenderTarget(D?.output || null); renderer.render(blit.scene, blit.cam);   // Director Mode grades and finishes the frame after this
    timer?.end(); seen.frame++;
  };
  await step(0.96, "people");
  if (lost()) throw new Error("WebGL context lost");
  // compileAsync waits on KHR_parallel_shader_compile's completion bit. On ChromeOS that bit
  // stays false forever (a lost context, or a shader the driver never finishes), so the
  // loading screen never leaves. Those machines draw the view once; a desktop GPU still
  // warms every material, and gives up if a batch runs long.
  const easyGpu = !isChromebook && !hw.veryWeak;
  refreshView();
  const travelWarm = travel.warm();
  for (const m of travelWarm) m.visible = true;
  if (easyGpu && renderer.compileAsync) {
    renderer.setRenderTarget(rt);
    await Promise.race([
      renderer.compileAsync(scene, camera),
      new Promise((r) => setTimeout(r, 8000))
    ]);
    renderer.setRenderTarget(null);
  }
  for (const m of travelWarm) m.visible = false;
  await step(0.97, "shaders");
  // Draw the culled view once. The old incremental warm-up resubmitted all
  // previous batches every six meshes, including invisible pooled characters.
  if (lost()) throw new Error("WebGL context lost");
  await step(0.99, "warm-up");
  draw();
  await step(1);

  let running = false, last = 0, t = 0, raf = 0;
  const perf = { n: 0, sum: 0, stage: 0, cap30: false }, work = { ms: 0, n: 0 };   // work: time spent per frame (for testing)
  const PEDS0 = peds ? peds.limit : 0, CARS0 = traffic.limit;
  if (veryLowLoad && qLoad === "auto") perf.stage = 3;
  else if (lowLoad && qLoad === "auto") perf.stage = 2;   // Auto on a Chromebook/weak GPU: start low
  const applyRes = () => {
    const asp = innerWidth / Math.max(1, innerHeight);
    let {w,h} = D?.renderSize ? D.renderSize(innerWidth,innerHeight) : renderSize(innerWidth,innerHeight,tier,budget.pressure,software);
    if (!D && GFX.hd && !tier) { w = Math.round(w * highScale.scale); h = Math.round(h * highScale.scale); }
    rt.setSize(w, h);
    blit.mat.uniforms.res.value.set(w, h);
    blit.mat.uniforms.uRetro.value = ps1 ? 1 : 0;
    blit.mat.uniforms.uFastBlit.value = veryLow ? 1 : 0;
    const grit = ps1 ? (SET.get("ps1Grit") || "classic") : "off";
    setPs1Grit(grit, asp);
    const cv = renderer.domElement;
    if (cv.width !== w || cv.height !== h) renderer.setSize(w,h,false);
    cv.style.imageRendering = "auto";
    cv.style.width = innerWidth + "px"; cv.style.height = innerHeight + "px";
  };
  // Reuse cheaper Lambert materials when switching to a lighter preset.
  const liteMat = (m) => {
    if (m.userData.lite) return m.userData.lite;
    const l = new THREE.MeshLambertMaterial({ map: m.map, color: m.color ? m.color.clone() : 0xffffff, alphaTest: m.alphaTest, transparent: m.transparent, depthWrite: m.depthWrite, side: m.side, polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor });
    if (m.onBeforeCompile && m.userData.u) { l.onBeforeCompile = m.onBeforeCompile; l.customProgramCacheKey = () => "liteskin"; }
    applyPS1(l, { snap: true, affine: false });
    l.userData.hi = m; m.userData.lite = l; return l;
  };
  const liteHumans = (on) => {
    scene.traverse((o) => {
      if (!o.isSkinnedMesh || Array.isArray(o.material)) return;
      const m = o.material;
      if (on && !m.isMeshLambertMaterial && (m.isMeshStandardMaterial)) { const l = liteMat(m); if (m.color && l.color) l.color.copy(m.color); o.material = l; }
      else if (!on && m.userData.hi) { if (m.color && m.userData.hi.color) m.userData.hi.color.copy(m.color); o.material = m.userData.hi; }
    });
  };
  const pacer = new FramePacer();
  let fpsCap = 0;
  const visualBudget=()=>{
    world.skyline.enable(world.map.buildings,!low && !ps1 && !budget.pressure);
    ROOMS_ON.value = (veryLow ? 25 : low ? 54 : 110)*(1-.18*budget.pressure);
    NIGHT.maxLights = Math.max(3,(veryLow ? 4 : low ? 10 : GFX.hd ? 20 : 16)-budget.pressure);
  };
  const lowKit = (lv) => {
    const isLow = lv >= 1, isVLow = lv >= 2;
    FOG0 = sky.fogDensity * (isVLow ? 1.9 : isLow ? 1.4 : 1); setFog(0);
    camera.far = isVLow ? 480 : isLow ? 900 : 2200; camera.updateProjectionMatrix();
    if (sky.sky) sky.sky.scale.setScalar(isVLow ? 0.2 : isLow ? 0.36 : 0.85);
    visualBudget();
    if (sky.seaDetail) sky.seaDetail(lv);
    if (vehicles.fleet) { vehicles.fleet.range = isVLow ? 105 : isLow ? 165 : 260; vehicles.fleet.veryLow = isVLow; }
    liteHumans(isLow || ps1);
    if (peds) peds.lod = lv;
    if (hud) { hud.low = isLow; hud.veryLow = isVLow; }
    if (street) { street.low = isLow; street.veryLow = isVLow; }
    if (police && police.setPerf) police.setPerf(lv);
    if (traffic && traffic.setPerf) traffic.setPerf(lv);
    if (drones && drones.setPerf) drones.setPerf(lv);
    if (window.LT && LT.lowAudio) LT.lowAudio(isLow);
    if (document.body) document.body.classList.toggle("low-ui", isLow || isChromebook);
  };
  const crowd = (stage) => { const f = [1,.93,.85,.75,.55][Math.min(4,stage)];
    if (peds) peds.limit = Math.max(stage===4 ? 6 : 12,Math.round(PEDS0*f));
    traffic.limit = Math.max(stage===4 ? 6 : 10,Math.round(CARS0*f)); };
  const applyQuality = () => {
    const q = SET.get("quality") || "auto";
    if ((q === "high" || q === "ultra")) { perf.stage = 0; perf.cap30 = false; tier = 0; fpsCap = 0; crowd(0); try { localStorage.removeItem("lowtide_slow"); } catch (e) { /* */ } }
    else if (q === "low") { tier = 1; fpsCap = perf.cap30 ? 30 : 0; crowd(2); }
    else if (q === "verylow") { tier = 2; fpsCap = perf.cap30 ? 30 : 0; crowd(3); }
    else { tier = perf.stage >= 3 ? 2 : perf.stage >= 2 ? 1 : 0; fpsCap = perf.stage >= 4 ? 30 : 0; crowd(perf.stage); }
    low = tier >= 1; veryLow = tier >= 2;
    Pulse.setTier(tier);
    applyRes(); lowKit(tier);
  };
  SET.on((k, v, S) => {
    if (k === "fpsLimit") {
      pacer.reset();
      budget.reset();
      applyRes(); visualBudget();
      perf.n = perf.sum = 0;
      return;
    }
    if (k && k !== "quality" && k !== "ps1" && k !== "ps1Grit") return;
    if (k === "ps1" || k === null) { const on = S.ps1 !== false; if (on !== ps1) { ps1 = on; crunch(scene, on,pavingSamples); } }
    if (k === "quality" || k === null) { budget.reset(); perf.n = 0; perf.sum = 0; perf.cap30 = false; }
    applyQuality();
  });
  function adapt(dt) {   // target 60 FPS; step down quality in Auto, and drop to steady 30 FPS if even Low/Very Low can't hold 60
    const q = SET.get("quality") || "auto";
    if ((q === "high" || q === "ultra")) return;
    if (q === "auto" && perf.stage >= 4) return;
    if ((q === "low" || q === "verylow") && perf.cap30) return;
    perf.n++; if (perf.n <= 60) return;
    perf.sum += dt; if (perf.n < 150) return;
    const avg = perf.sum / 90; perf.n = 0; perf.sum = 0;
    if (q === "auto") {
      // >22 ms (<45 FPS): step down toward Low -> Very Low -> steady 30 FPS
      if (avg < 0.022) return;
      perf.stage++; applyQuality();
      if (perf.stage === 2) hud.tip("Graphics adjusted for smoother play.");
      else if (perf.stage === 3) hud.tip("Switched to Very Low quality for smoother performance.");
      else if (perf.stage === 4) hud.tip("Frame limit set to 30 FPS.");
      console.info("Offshore quality step", perf.stage, "avg frame", (avg * 1000).toFixed(1), "ms");
    } else if (avg > 0.026) {
      // Low or Very Low couldn't hold ~60 FPS (<38 FPS sustained): drop to steady 30 FPS
      perf.cap30 = true; fpsCap = 30;
      hud.tip("Frame limit set to 30 FPS.");
      console.info("Offshore 30fps fallback on", q, "avg frame", (avg * 1000).toFixed(1), "ms");
    }
  }
  /* the FPS readout (Settings > Show FPS): frames counted over half a second, top-left */
  const fpsEl = document.createElement("div");
  fpsEl.style.cssText = "position:fixed;left:8px;top:8px;z-index:60;font:600 12px/1 ui-monospace,Menlo,monospace;color:#9effa0;background:rgba(0,0,0,.55);padding:4px 6px;border-radius:4px;pointer-events:none;display:none";
  document.body.appendChild(fpsEl);
  let fpsN = 0, fpsT0 = 0;
  const fpsTick = (now) => {
    if (fpsEl.style.display === "none") return;
    fpsN++; if (!fpsT0) fpsT0 = now;
    if (now - fpsT0 >= 500) { const f = fpsN * 1000 / (now - fpsT0); fpsEl.textContent = Math.round(f) + " FPS  " + (1000 / f).toFixed(1) + " ms"; fpsN = 0; fpsT0 = now; }
  };
  SET.on((k, v, S) => { if (k && k !== "fps") return; fpsEl.style.display = S.fps ? "block" : "none"; fpsN = 0; fpsT0 = 0; fpsEl.textContent = "-- FPS"; });

  const syncAtmosphere = (dt, indoors, cam = camera, visualOnly = false) => {
    if(homeLife.outsideShot)indoors=false;
    if (customs.inBay) indoors = true;   // the garage's bay: a room's light, no sky or sea
    const inLight = customs.inBay ? customs.bay.light : indoors && interiors && interiors.inside ? interiors.inside.light : null;
    sky.update(t, homeLife.outsideShot ? cam.position : player.pos, cam.position, clockMin, dt, inLight);
    FOG0 = sky.fogDensity * (veryLow ? 1.9 : low ? 1.4 : 1);
    setFog(travel.active ? travel.alt : 0);   // after sky.update, which resets the fog every frame
    blit.mat.uniforms.uTime.value = t;
    breeze.value.set(t,.043+.115*sky.rainLevel);
    const ultra = SET.get("quality")==="ultra";
    boulevard.update(dt,cam.position,sky,tier,budget.pressure,ultra,
      indoors || travel.active || customs.inBay,vehicles);
    streetWet = boulevard.wet ?? sky.wetness;
    blit.mat.uniforms.uCinema.value.set(indoors || ps1 ? 0 : 1, sky.nightFactor,
      veryLow || budget.pressure>1 ? 0 : ultra ? 2 : 1);
    const exposure = GFX.hd ? (indoors ? .95 : .74 + sky.nightFactor*1.15) : indoors ? 1.06 : 1.1 + sky.nightFactor*.95;
    renderer.toneMappingExposure += (exposure-renderer.toneMappingExposure)*(dt ? 1-Math.exp(-3*dt) : 1);
    const baseVig = indoors ? .16 : Math.max(.13, sky.moodVig*.76);
    blit.mat.uniforms.uMoodVig.value = Math.min(0.62, baseVig + (rig.dynVig || 0));
    if (!travel.active) {
      blit.mat.uniforms.uBlurVec.value.copy(rig.blurVec);
      blit.mat.uniforms.uBlurRad.value = rig.blurRad || 0;
    }
    if (!veryLow && !vehicles.driving && !travel.active) {
      cam.updateMatrixWorld(false);
      const pDist = Math.max(0.8, cam.position.distanceTo(player.pos));
      const pBot = _flashDir.set(player.pos.x, player.pos.y + 0.28, player.pos.z).project(cam);
      blit.mat.uniforms.uPlayerBot.value.set(pBot.x * 0.5 + 0.5, pBot.y * 0.5 + 0.5);
      const pTop = _flashDir.set(player.pos.x, player.pos.y + 1.78, player.pos.z).project(cam);
      blit.mat.uniforms.uPlayerTop.value.set(pTop.x * 0.5 + 0.5, pTop.y * 0.5 + 0.5);
      blit.mat.uniforms.uPlayerRad.value = Math.min(0.28, Math.max(0.06, 0.42 / (pDist * Math.tan(THREE.MathUtils.degToRad(cam.fov * 0.5)))));
    } else {
      blit.mat.uniforms.uPlayerRad.value = 0;
    }
    blit.mat.uniforms.uMoodTint.value.copy(indoors ? _white : sky.moodTint);
    if (police.level >= 6 && !indoors) blit.mat.uniforms.uMoodTint.value.lerp(_lockdown, 0.3 + 0.04 * Math.sin(performance.now() / 700));
    if (indoors && interiors && interiors.inside && interiors.inside.alarmFlash > 0 && interiors.inside.alarmTint) {
      blit.mat.uniforms.uMoodTint.value.lerp(interiors.inside.alarmTint, Math.min(0.65, interiors.inside.alarmFlash * 0.52));
    }
    if (travel.active && travel.alt > 0) { blit.mat.uniforms.uMoodTint.value.lerp(_white, travel.alt); blit.mat.uniforms.uMoodVig.value *= 1 - 0.6 * travel.alt; blit.mat.uniforms.uBlurRad.value = 0; }
    vehicles.env.wetness = streetWet;
    if (vehicles.fleet && vehicles.fleet.setNight) vehicles.fleet.setNight(sky.nightFactor);
    NIGHT.night = sky.nightFactor; NIGHT.indoors = !!(interiors && interiors.inside);   // street lamps and headlights (nightlights.js)
    if (!visualOnly && o.sfx && o.sfx.weather) o.sfx.weather(sky.rainLevel, indoors);
    if (!visualOnly && o.sfx && o.sfx.ambience) {
      const px = player.pos.x, pz = player.pos.z;
      const dSouth = Math.max(0, promenade(px) + 18 - pz);
      const dNorth = Math.max(0, pz + 386);
      const dWest = Math.max(0, px + 422);
      const dEast = Math.max(0, 414 - px);
      const dMarina = Math.hypot(Math.max(0, MARINA.x0 - px, px - MARINA.x1), Math.max(0, MARINA.z0 - pz));
      o.sfx.ambience({
        district: world.districtAt(px, pz),
        shore: Math.min(dSouth, dNorth, dWest, dEast, dMarina),
        indoors,
        night: sky.nightFactor
      });
    }
    if (world.props.lampMeshes && world.props.lampMeshes.lI) {
      world.props.lampMeshes.lI.material.opacity = 0.04 + 0.54 * sky.nightFactor;
    }
    const autoFlash = sky.nightFactor > 0.68 && !indoors && !vehicles.driving;
    const flashOn = flashOverride === null ? autoFlash : flashOverride;
    if (flashOn && !vehicles.driving) {
      flashLight.intensity = indoors ? 1.65 : 2.55;
      flashLight.position.set(player.pos.x, player.pos.y + 1.48, player.pos.z);
      camera.getWorldDirection(_flashDir);
      flashTarget.position.copy(flashLight.position).addScaledVector(_flashDir, 12);
    } else {
      flashLight.intensity = 0;
    }
  };

  function loop(now) {
    if (!running) return;
    raf = requestAnimationFrame(loop);
    const manual = SET.get("fpsLimit");
    if (!last) pacer.reset();
    if (!pacer.due(now, manual || fpsCap)) return;
    const elapsed = last ? now-last : 0;
    const dt = Math.min(manual || fpsCap ? 0.07 : 0.05, (now - (last || now)) / 1000); last = now; t += dt;
    // below 20 fps the game used to run in slow motion: step the missing time first, undrawn (down to 8 fps)
    if (!manual && !fpsCap && elapsed > 60 && elapsed < 400) {
      const owed = Math.min(2, Math.ceil(elapsed / 50) - 1), part = Math.min(.05, elapsed / 1000 / (owed + 1)); t -= dt; catchUp = true;
      try { for (let k = 0; k < owed; k++) { t += part; tick(now, part, elapsed, manual); input.settle(); } } finally { catchUp = false; }
      t += part; tick(now, part, elapsed, manual); input.settle(); return;
    }
    tick(now, dt, elapsed, manual); input.settle();
  }
  // one frame of the game: Director Mode calls this itself with a fixed step
  function tick(now, dt, elapsed, manual) {
    listen(world,o.sfx,player,camera,interiors?.inside,low,gore,!interiors?.inside && streetWet>.32);
    if (window.LT_PAD) window.LT_PAD.poll();   // fresh sticks and buttons for this frame
    if (!catchUp) fpsTick(now); const w0 = performance.now();
    phone.update(dt);
    player.conditioning = Math.min(100, Math.round(28 + stats.foot/35 + stats.played/45));
    clockMin = (clockMin + dt / 2) % 1440; stats.played += dt;
    if (bulletcam.active) {
      if (life.dead || life.busted) { bulletcam.cancel(); input.take(); }
      else {
        const ws = bulletcam.update(dt), d2 = dt * ws;
        if (bulletcam.active || ws !== 1) {
          for (const m of Object.values(arsenal.models)) if (m.userData && m.userData.flash) m.userData.flash.visible = false;
          life.iframes = Math.max(life.iframes, 0.25);
          traffic.update(d2, player, vehicles, peds); gore.update(d2); if (peds) peds.update(d2, player); if (police) police.update(d2);
          arsenal.tickFx(d2); player.animate(d2); syncAtmosphere(d2, !!interiors.inside); draw(); return;
        }
        input.take(); input.keys.delete("Mouse0");
      }
    }
    if (travel.active) {
      traffic.update(dt, player, vehicles, peds); gore.update(dt); vehicles.update(dt, NO_INPUT);
      player.animate(dt); if (peds) peds.update(dt, player);
      if (travel.update(dt)) { syncAtmosphere(dt, false); draw(); return; }
      input.take(); rig.update(dt, input, player);
    }
    const dw = dt * arsenal.timeScale * life.timeScale;
    threats.tick(dw);
    let inCar = false;
    const px0 = player.pos.x, pz0 = player.pos.z;
    const indoors = !!interiors.inside;
    const busyMenu = !!interiors.shopMenu || !!customs.open;
    if (input.locked && !busyMenu && !homeLife.active && !interiors.watching && !interiors.grabbing && input.hit("KeyL")) {
      const cur = flashOverride === null ? (sky.nightFactor > 0.68 && !indoors) : flashOverride;
      flashOverride = !cur;
      if (o.sfx && o.sfx.click) o.sfx.click();
      hud.tip(flashOverride ? "Flashlight on." : "Flashlight off.", 1500);
    }
    if (!indoors) traffic.update(dw, player, vehicles, peds);
    life.update(dt, input, dw); gore.update(dw);
    // E picks up a severed part or a body; a part is thrown with click or E, a body set down with E
    homeGarage.update(dw);
    carry.update(dw, input, input.locked && !life.down && !vehicles.driving && !vehicles.busy && !homeLife.active && !interiors.watching && !interiors.grabbing && !busyMenu && !(interiors.fadeT > 0) && !street.lock, interiors);
    holdup.update(dw, input);
    const hands = carry.holding || holdup.busy;
    // hold Q while unarmed to talk to someone (now works on indoor patrons & clerks too)
    market.update(dw,player.pos,clockMin/60,indoors);
    const talking = street.update(dw, input, { onFoot: input.locked && !life.down && !vehicles.driving && !vehicles.busy && !homeLife.active && !interiors.watching && !interiors.grabbing && !busyMenu && !(interiors.fadeT > 0), indoors });
    const calmStreet = input.locked && !indoors && !life.down && !vehicles.driving && !vehicles.busy && !homeLife.active && !busyMenu && !hands && !(police && police.wanted);
    fountain.update(dw, player.pos, indoors, calmStreet && !talking, street.veryLow);
    encounters.update(dw, calmStreet && !talking && !fountain.man?.h.group.visible);
    const usedDoor = input.locked && !life.down && !vehicles.driving && !talking && interiors.update(dt, input, camera, dw, carry.offer);
    const down = life.down;
    const fading = interiors.fadeT > 0;
    const menuNow = !!interiors.shopMenu || (input.locked && !down && !indoors && customs.update(dt, input));
    if (input.locked && !down) {
      const used = usedDoor || fading || interiors.watching || interiors.grabbing || homeLife.active || menuNow || (indoors ? false : vehicles.update(dw, (hands || talking) ? NO_INPUT : input));
      inCar = vehicles.driving;
      if (!inCar && !used && !talking && !hands && !life.down && !vehicles.reach) arsenal.update(dt, input);
      else arsenal.suspend(inCar || vehicles.busy || homeLife.active || interiors.watching || menuNow || fading || hands);
      startTips(dt);
    } else if (down) {
      vehicles.update(dw, { hit: () => false, down: () => false, keys: new Set() });
      arsenal.suspend(true); arsenal.tickFx(dw); player.aimYaw = null; rig.aim = 0;
    } else {
      arsenal.suspend(vehicles.driving || vehicles.busy || homeLife.active || interiors.watching || menuNow);
    }
    if (inCar) { player.aimYaw = null; rig.aim = 0; arsenal.tickFx(dt); }
    if (inCar) player.endurance(dw,0,false);
    player.busyHands = !input.locked || inCar || life.down || vehicles.busy || vehicles.reach ||
      hands || talking || menuNow || fading || homeLife.active || interiors.watching || interiors.grabbing ||
      interiors.doorAction || phone.open || phone.ringing || arsenal.weapon || arsenal.atk ||
      arsenal.grabbing || arsenal.guardT > 0 || police.wanted || bulletcam.active;
    if (player.busyHands && player.idles?.active) player.idles.cancel();
    rig.car = vehicles.car;
    if (homeLife.active) { player.animate(dw); homeLife.pose(dt); }
    else if (interiors.watching) { interiors.watchStep(dt); player.animate(dw); interiors.poseWatcher(dt); }
    else if (interiors.grabbing) { interiors.grabStep(dt); player.animate(dw); interiors.poseGrab(dt); }
    else if ((menuNow || interiors.doorAction) && !inCar) { player.animate(dw); }
    else if (input.locked && !inCar && !life.down && !vehicles.busy) { player.update(dw, holdup.busy || arsenal.grabbing ? NO_INPUT : input, rig.yaw); street.afterPlayer(dw); if (peds) peds.push(player.pos, 0.32, player.speed); traffic.push(player.pos, 0.32); }
    else if (!inCar && !life.down && !vehicles.busy) player.animate(dw);
    // Blend after locomotion has written this frame's animation targets.
    if (player.blend) {
      if (inCar || vehicles.busy || life.down) player.blend = null;
      else Pulse.settle(player, player.model, dw);
    }
    if (vehicles.reach) vehicles.panelPose(dw);
    if (peds && !indoors) peds.update(dw, player);
    debug.update(dt);
    if (police && !indoors) police.update(dw);
    heist.update(dw);
    if (police) police.syncHud();   // the stars and what's under them, indoors too: changing clothes at home counts
    drones.update(dw, indoors);
    if (!input.locked || life.down || vehicles.driving || talking) interiors.update(dt, { hit: () => false }, camera, dw);   // talking indoors must not freeze the room
    rig.update(dt, input, player); interiors.watchCam(camera, dt); homeLife.cam(camera, dt); customs.cam(camera, dt);
    syncAtmosphere(dt, indoors);
    feel.update(dt);
    mental.update(dt, { indoors, paused: !input.locked || life.down || menuNow || homeLife.active || interiors.watching || interiors.grabbing, inCar, night: sky.nightFactor || 0, swimming: !!player.swim });
    hud.instruments(inCar && !customs.inBay ? vehicles.car : null);
    hud.update(player, rig.yaw);
    if (player.swim && !inCar) {
      hud.tipOnce("swim", "Swimming. {Shift} swims faster. {Space} at a wall or a pool edge climbs out.");
      if (player.farT > 0 && !player._farTold) { player._farTold = true; hud.tip("The current's too strong out here. It's turning you back.", 4200); }
    } else if (player.farT) { player.farT = 0; player._farTold = false; }
    { const m = Math.hypot(player.pos.x - px0, player.pos.z - pz0); if (m < 20) stats[inCar ? "drive" : "foot"] += m; }
    showMotion?.(dt);
    if (D?.beforeDraw) D.beforeDraw(dt);
    if (!D?.skipDraw) draw();
    const workTime = performance.now() - w0; work.ms += workTime; work.n++;
    if (D) return;   // Director Mode holds its quality fixed
    if (!manual) adapt(dt);
    if (!catchUp && !D && GFX.hd && !tier && !manual && !fpsCap && highScale.sample(elapsed, timer?.ms ?? null)) applyRes();
    if (!catchUp && !["high","ultra"].includes(SET.get("quality")) && budget.sample(elapsed, !!fpsCap, manual)) {
      applyRes();
      visualBudget();
    }
  }
  addEventListener("resize", () => {
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); applyRes();
  });

  const api = { interiors, sky,
    input, hud, player, phone,
    setWeather(w, inst = true) { sky.setWeather(w, inst); if(inst){ boulevard.wet=null; boulevard.next=0; syncAtmosphere(0, !!interiors.inside); } },
    setTime(m) { clockMin = ((m % 1440) + 1440) % 1440; syncAtmosphere(0, !!interiors.inside); },
    advanceTime,
    flashlight(on) { flashOverride = on === undefined ? null : !!on; },
    resume() { if (running) return; running = true; last = 0; input.active = true; raf = requestAnimationFrame(loop); interiors.pauseTV(false); },
    pause() { fountain.quiet(); running = false; cancelAnimationFrame(raf); input.active = false; input.keys.clear(); input.pressed.clear(); bulletcam.cancel(); interiors.pauseTV(true); },
    lock() { input.lock(); },
    drawMap(ctx, w, h, opt = {}) { const I = interiors.inside; return hud.drawFull(ctx, w, h, I ? { pos: { x: I.e.x, y: 0, z: I.e.z }, yaw: I.e.yaw + Math.PI } : player, Object.assign({ hospital: HOSPITAL, station: STATION, home: interiors.home }, opt)); },
    get police() { return police; }, get street() { return street; }, get __drones() { return drones; }, get debug() { return debug; },
    // destination & fast travel: set a persistent GPS waypoint, or double-click / fastTravel to jump there
    travelCheck(x, z) { return travel.check(x, z); },
    travelBlock() { return travel.blocked(); },
    get traveling() { return travel.active; },
    setDestination(spot) { return hud.setDestination(spot, player); },
    clearDestination() { hud.clearDestination(); },
    getDestination() { return hud.getDestination(); },
    fastTravel(spot, done) { const ok = travel.start(spot, () => { hud.clearDestination(); if (done) done(); }); if (ok) { input.keys.clear(); api.resume(); } return ok; },
    header() { return { area: DISTRICT_NAMES[world.districtAt(player.pos.x, player.pos.z)] || "Vela Keys", clock: clockStr(), cash: "$" + hud.cash.toLocaleString("en-US") }; },
    brief() { return brief; },
    stats() {
      const mi = (m) => (m / 1609.34).toFixed(1) + " mi", tm = (s) => { const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return h ? h + "h " + m + "m" : m + "m " + Math.floor(s % 60) + "s"; };
      const ms = mental.getState();
      return [["Mental state", ms.label + " (" + (ms.score > 0 ? "+" : "") + ms.score + ")"], ["Time on the island", tm(stats.played)], ["On foot", mi(stats.foot)], ["Driven", mi(stats.drive)], ["Fast trips", stats.trips],
        ["Shots fired", stats.shots], ["People downed", stats.downed], ["Non-lethal disables", stats.disables], ["Pedestrians defused", stats.defuses],
        ["Headshots", stats.headshots], ["Dismemberments", stats.dismembers], ["Stowed in trunks", stats.stowed], ["Cars wrecked", stats.wrecks], ["Cars taken", stats.hijacks],
        ["Lamp posts flattened", stats.lamps], ["Hydrants burst", stats.hydrants], ["Times dead", stats.deaths], ["Hospital bills", "$" + stats.bills.toLocaleString("en-US")],
        ["Highest wanted", stats.maxWanted ? "\u2605".repeat(stats.maxWanted) : "None"], ["Times arrested", stats.busted], ["Officers downed", stats.copsDowned]];
    },
    profile() {
      // XP & Level derived genuinely from session + saved lifetime XP
      const { level, rem, need } = levelInfo();
      const ms = mental.getState();
      const stamina = player.conditioning;
      const marksman = Math.min(100, Math.round(20 + Math.min(80, stats.headshots * 6 + stats.shots * 0.4)));
      const driving = Math.min(100, Math.round(24 + Math.min(76, stats.drive / 60 + stats.hijacks * 4)));
      const brawling = Math.min(100, Math.round(22 + Math.min(78, stats.disables * 10 + stats.dismembers * 6 + stats.downed * 2)));
      const composure = Math.max(0, Math.min(100, ms.pct));
      return {
        name: "Hollis Vane",
        area: DISTRICT_NAMES[world.districtAt(player.pos.x, player.pos.z)] || "Vela Keys",
        cash: "$" + hud.cash.toLocaleString("en-US"),
        health: Math.round(life.hp ?? 100),
        armor: Math.round(life.armor ?? 0),
        level, xp: rem, xpNext: need, xpPct: Math.min(100, Math.round((rem / need) * 100)),
        mental: ms,
        attrs: [
          ["Conditioning", stamina],
          ["Marksmanship", marksman],
          ["Driving", driving],
          ["Close Combat", brawling],
          ["Composure", composure, ms.color]
        ],
        character: (player.human && player.human.p) || o.character || null
      };
    },
    work() { const r = work.n ? work.ms / work.n : 0; work.ms = 0; work.n = 0; return r; },
    info() { return { ...seen, walkers:peds?.limit, gpuMs:timer?.ms, gpuSerial:timer?.serial, ratio:rt.height/innerHeight, scale: highScale.scale, stage:perf.stage, pressure:budget.pressure }; },
    rig, world, arsenal, vehicles, traffic, life, gore, carry, mental, homeLife, feel, threats, get peds() { return peds; },
    aiDebug(mode) { if (mode !== undefined) debug.setAiDebug(mode); return debug.getAiSnapshot(); },
    __gfx: { renderer, scene, camera, THREE, crowdView, GFX, hdSun, hdPost, guests },   // for tests and map shots
  };
  if (D) {   // Director Mode drives the frames, the clock and the post pass itself
    Object.assign(api, { heist, encounters, boulevard, customs, bulletcam, travel, homeGarage, voiceOf: voice });
    api.__director = {
      tick(dt) { t += dt; tick(performance.now(), dt, dt * 1000, 0); },
      // draw one view of the current frame; any number of cameras can film the same step
      draw(cam, before) { syncAtmosphere(0, !!interiors.inside, cam, true); if (before) before(blit.mat.uniforms); draw(cam); },
      blit, rt, sky, renderer, camera, applyRes,
      get clock() { return clockMin; }, set clock(m) { clockMin = ((m % 1440) + 1440) % 1440; },
      get time() { return t; }
    };
  }
  window.__offshore = window.__lowtide = api;   // __lowtide kept for older scripts   // handy in the console; tests drive the player through it
  input.onLock = (locked) => { if (o.onLock) o.onLock(locked); };
  if (lost()) throw new Error("WebGL context lost");
  if (!D) api.resume();
  return api;
}
