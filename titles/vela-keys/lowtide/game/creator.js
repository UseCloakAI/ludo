/* Custom PS1 Character Creator. A studio at dusk with live sculpted PS1 character
   preview and full facial/body/hair/clothing customization driving game/human.js.
   Two modes, saved separately:
   - Story: Protagonist look (hair, outfit, colours, shoes, hat).
   - Online / Custom: Full custom PS1 character creator (presets, body, height in
     ft/in, skin colour, eye colour & shape, eyebrows, sculpted facial features,
     facial hair, 14 hairstyles, outfits & custom clothing colours). */
import * as THREE from "three";
import {
  loadHumanData, Human, HOLLIS, EXAMPLE_BLONDE_MALE, SWATCHES, lockStory,
  EYE_COLORS, EYE_SHAPES, BROW_STYLES, EXPRESSIONS, FACIAL_HAIR_STYLES,
  HAIR_STYLES, HAT_STYLES, OUTFIT_DEFS, SHOE_DEFS, formatFeetInches
} from "./human.js?v=dev";

const KEY = { story: "lowtide_character", online: "lowtide_online_character" };
const load = (k) => { try { const s = localStorage.getItem(KEY[k]); return s ? JSON.parse(s) : null; } catch (e) { return null; } };
const store = (k, p) => { try { localStorage.setItem(KEY[k], JSON.stringify(p)); } catch (e) {} };
export function savedCharacter() { const s = load("story"); return s ? lockStory(s) : null; }
export function savedOnlineCharacter() { return load("online"); }

const base = (o) => Object.assign(JSON.parse(JSON.stringify(HOLLIS)), o, { detail: Object.assign({}, o.detail || {}) });

/* Presets showcasing full PS1 customizability — led by the 6'0" blonde blue-eyed male example */
export const PRESETS = [
  { name: "Cole Mercer", tag: "6'0\" Blonde · Blue Eyes", p: JSON.parse(JSON.stringify(EXAMPLE_BLONDE_MALE)) },
  { name: "June Mori", tag: "Classic PS1 Bob", p: base({
    sex: 0, age: 23, muscle: 0.38, weight: 0.34, height: 0.28, skinColor: "#f1d4be", tone: 0.02,
    hair: "bob01", hairColor: "#14100d", eyes: "brown", eyeShape: "almond", brows: "natural", browColor: "#14100d",
    expression: "neutral", facialHair: "none", blush: 0.24, underEye: 0.14,
    outfit: "female_elegantsuit01", topColor: "#cbb58e", pantsColor: "#1b1918", shoes: "shoes03", hat: null,
    detail: { cheekbones: 0.32, face_fullness: -0.14, jaw: -0.10, nose_width: -0.15, lower_lip: 0.22 }
  }) },
  { name: "Marcus Dell", tag: "Dock Enforcer", p: base({
    sex: 1, age: 34, muscle: 0.82, weight: 0.62, height: 0.72, skinColor: "#6a412a", tone: 0.04,
    hair: "short02", hairColor: "#14100d", eyes: "brown", eyeShape: "sharp", brows: "thick", browColor: "#14100d",
    expression: "serious", facialHair: "beard", blush: 0.08, underEye: 0.18,
    outfit: "male_worksuit01", topColor: "#46525e", pantsColor: "#262b30", shoes: "shoes05", hat: null,
    detail: { jaw: 0.50, chin_width: 0.30, neck: 0.35, shoulders: 0.45, cheekbones: 0.35 }
  }) },
  { name: "Rina Castellanos", tag: "Ghost Auditor", p: base({
    sex: 0, age: 31, muscle: 0.52, weight: 0.38, height: 0.36, skinColor: "#c4946c", tone: 0.0,
    hair: "long01", hairColor: "#261a13", eyes: "hazel", eyeShape: "sharp", brows: "arched", browColor: "#281c14",
    expression: "smirk", facialHair: "none", blush: 0.22, underEye: 0.12,
    outfit: "male_casualsuit05", topColor: "#3a4533", pantsColor: "#212832", shoes: "shoes04", hat: null,
    detail: { cheekbones: 0.45, face_fullness: -0.22, jaw: 0.15, eye_tilt: 0.22, lower_lip: 0.25 }
  }) },
  { name: "Dante Morales", tag: "Salvage Driver", p: base({
    sex: 1, age: 33, muscle: 0.68, weight: 0.48, height: 0.60, skinColor: "#b58056", tone: -0.04,
    hair: "short04", hairColor: "#261a13", eyes: "brownlight", eyeShape: "hooded", brows: "straight", browColor: "#281c14",
    expression: "smirk", facialHair: "stubble", blush: 0.12, underEye: 0.20,
    outfit: "male_casualsuit06", topColor: "#ded9ce", pantsColor: "#2b3d54", shoes: "shoes01", hat: null,
    detail: { jaw: 0.35, cheekbones: 0.30, nose_bridge: 0.22, shoulders: 0.25 }
  }) },
  { name: "Elena Vance", tag: "Retro Horror", p: base({
    sex: 0, age: 25, muscle: 0.40, weight: 0.36, height: 0.32, skinColor: "#e9c1a1", tone: 0.06,
    hair: "ponytail01", hairColor: "#8c3822", eyes: "green", eyeShape: "wide", brows: "arched", browColor: "#5e432c",
    expression: "neutral", facialHair: "none", freckles: true, blush: 0.26, underEye: 0.24,
    outfit: "female_dress01", topColor: "#486b4a", pantsColor: "#3c5a3e", shoes: "shoes02", hat: null,
    detail: { cheekbones: 0.28, face_fullness: -0.15, eye_size: 0.18, lower_lip: 0.18 }
  }) }
];

const LOOKS = [
  { name: "Harbour",     tag: "Default", p: { hair: "ponytail01", hairColor: "#3d291d", outfit: "male_casualsuit05", topColor: null, pantsColor: null, shoes: "shoes02", hat: null } },
  { name: "Night out",   tag: "Formal",  p: { hair: "bob02",      hairColor: "#261a13", outfit: "female_elegantsuit01", topColor: null, pantsColor: null, shoes: "shoes03", hat: null } },
  { name: "On the job",  tag: "Work",    p: { hair: "short02",    hairColor: "#261a13", outfit: "male_worksuit01", topColor: null, pantsColor: null, shoes: "shoes05", hat: null } },
  { name: "Low profile", tag: "Casual",  p: { hair: "braid01",    hairColor: "#3d291d", outfit: "female_casualsuit01", topColor: null, pantsColor: null, shoes: "shoes01", hat: "fedora01" } }
];

const pct = (v) => Math.round(v * 100) + "%";
const signed = (v) => (v > 0 ? "+" : "") + Math.round(v * 100);

export async function openCreator(o) {
  const root = o.root, D = await loadHumanData();
  const chars = { story: savedCharacter() || lockStory(null), online: savedOnlineCharacter() || JSON.parse(JSON.stringify(PRESETS[0].p)) };
  let mode = o.mode === "story" ? "story" : "online", p = chars[mode];
  if (o.progress) o.progress(0.6);

  /* ---------- studio tuned for crisp low-poly PS1 characters ---------- */
  const SET = window.LT_SET || { get: () => undefined };
  const cb = !!SET.isChromebook || /\bCrOS\b/i.test(navigator.userAgent || "");
  const q = SET.get("quality");
  const easy = !cb && q !== "low" && q !== "verylow";
  const renderer = new THREE.WebGLRenderer({ antialias: easy, powerPreference: easy ? "high-performance" : "default" });
  renderer.setPixelRatio(easy ? Math.min(devicePixelRatio || 1, 2) : 1); renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = easy; if (easy) renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  root.querySelector(".cc-view").appendChild(renderer.domElement);
  const scene = new THREE.Scene();

  // Moody PS1 studio sweep backdrop
  const sweep = new THREE.Mesh(new THREE.SphereGeometry(30, 36, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: "varying vec3 vP;void main(){vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: "varying vec3 vP;void main(){float h=normalize(vP).y;vec3 c=mix(vec3(.13,.09,.15),vec3(.03,.04,.065),smoothstep(-.05,.45,h));c+=vec3(.36,.16,.22)*exp(-abs(h+.02)*8.)*.28;gl_FragColor=vec4(c,1.);}"
  }));
  scene.add(sweep);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(6, 48).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x1e1a24 }));
  floor.receiveShadow = easy; scene.add(floor);

  const hemi = new THREE.HemisphereLight(0xcbd8ec, 0x2e262c, 0.85);
  const key = new THREE.DirectionalLight(0xfff0dc, 1.95); key.position.set(-2.0, 3.4, 3.6); key.castShadow = easy;
  key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0005;
  Object.assign(key.shadow.camera, { left: -1.5, right: 1.5, top: 2.4, bottom: -0.2, near: 0.5, far: 12 });
  const rim = new THREE.DirectionalLight(0x7ca6e8, 0.95); rim.position.set(2.4, 2.5, -2.8);
  const fill = new THREE.DirectionalLight(0xf5b89a, 0.55); fill.position.set(2.8, 1.4, 2.4);
  scene.add(hemi, key, rim, fill);
  const camera = new THREE.PerspectiveCamera(26, innerWidth / innerHeight, 0.05, 100);

  const human = new Human(D, p);
  scene.add(human.group);
  const mixer = new THREE.AnimationMixer(human.group);
  let action = null;
  const playIdle = () => {
    const t = action ? action.time : 0;
    mixer.stopAllAction(); mixer.uncacheRoot(human.group);
    const clip = human.clips.find((c) => c.name === "idle") || human.clips[0];
    if (clip) { action = mixer.clipAction(clip); action.play(); action.time = t % clip.duration; }
  };
  playIdle();
  if (o.progress) o.progress(0.9);

  /* ---------- customization panels ---------- */
  const eyeOptions = Object.entries(EYE_COLORS).map(([id, v]) => ({ id, label: v.label }));
  const outfitOptions = Object.entries(OUTFIT_DEFS).map(([id, v]) => ({ id, label: v.label }));
  const shoeOptions = Object.entries(SHOE_DEFS).map(([id, v]) => ({ id, label: v.label }));
  const detail = (group) => D.meta.local.filter((l) => l.group === group).map((l) => ({ type: "slider", label: l.label, min: -1, max: 1, step: 0.02, path: ["detail", l.key], fmt: signed }));

  const hairRows = [
    { type: "pick", label: "Hairstyle", path: ["hair"], options: HAIR_STYLES },
    { type: "swatch", label: "Hair colour", path: ["hairColor"], colors: SWATCHES.hair },
    { type: "pick", label: "Facial hair", path: ["facialHair"], options: FACIAL_HAIR_STYLES }
  ];
  const styleRows = [
    { type: "pick", label: "Outfit", path: ["outfit"], options: outfitOptions },
    { type: "swatch", label: "Top colour", path: ["topColor"], colors: SWATCHES.cloth },
    { type: "swatch", label: "Pants colour", path: ["pantsColor"], colors: SWATCHES.pants },
    { type: "pick", label: "Shoes", path: ["shoes"], options: shoeOptions },
    { type: "pick", label: "Hat", path: ["hat"], options: [{ id: null, label: "None" }, ...HAT_STYLES] }
  ];

  const MODES = {
    story: [
      { id: "looks", label: "Looks", cam: "body", rows: [
        { type: "presets", list: LOOKS },
        { type: "note", text: "Story character preset. Switch to Online / Custom (Tab) for full PS1 face, skin, eye & body customization." }] },
      { id: "hair", label: "Hair", cam: "face", rows: hairRows.slice(0, 2) },
      { id: "style", label: "Clothes", cam: "body", rows: styleRows }
    ],
    online: [
      { id: "presets", label: "Presets", cam: "body", rows: [{ type: "presets", list: PRESETS }] },
      { id: "body", label: "Body", cam: "body", rows: [
        { type: "slider", label: "Sex / Frame", min: 0, max: 1, step: 0.02, path: ["sex"], fmt: (v) => (v < 0.35 ? "Feminine" : v > 0.65 ? "Masculine" : "Androgynous") },
        { type: "slider", label: "Age", min: 18, max: 75, step: 1, path: ["age"], fmt: (v) => v + " yrs" },
        { type: "slider", label: "Height", min: 0, max: 1, step: 0.008, path: ["height"], fmt: () => formatFeetInches(human.height || 1.829) },
        { type: "slider", label: "Build", min: 0.1, max: 0.95, step: 0.02, path: ["weight"], fmt: pct },
        { type: "slider", label: "Muscle", min: 0.1, max: 0.95, step: 0.02, path: ["muscle"], fmt: pct },
        { type: "swatch", label: "Skin colour", path: ["skinColor"], colors: SWATCHES.skin },
        { type: "slider", label: "Skin tone fine", min: -0.6, max: 0.6, step: 0.02, path: ["tone"], fmt: signed },
        ...detail("body")
      ] },
      { id: "face", label: "Face", cam: "face", rows: [
        { type: "pick", label: "Eye colour", path: ["eyes"], options: eyeOptions },
        { type: "pick", label: "Eye shape", path: ["eyeShape"], options: EYE_SHAPES },
        { type: "pick", label: "Eyebrows", path: ["brows"], options: BROW_STYLES },
        { type: "swatch", label: "Brow colour", path: ["browColor"], colors: SWATCHES.brow },
        { type: "pick", label: "Expression", path: ["expression"], options: EXPRESSIONS },
        { type: "pick", label: "Facial hair", path: ["facialHair"], options: FACIAL_HAIR_STYLES },
        { type: "slider", label: "Under-eye shadow", min: 0, max: 0.85, step: 0.02, path: ["underEye"], fmt: pct },
        { type: "slider", label: "Cheek warmth", min: 0, max: 0.7, step: 0.02, path: ["blush"], fmt: pct },
        ...["cheekbones", "jaw", "face_width", "face_fullness", "nose_width", "nose_bridge", "eye_size", "eye_tilt"].map((k) => detail("face").find((r) => r.path[1] === k)).filter(Boolean),
        { type: "more", label: "All facial sculpt", rows: detail("face").filter((r) => !["cheekbones", "jaw", "face_width", "face_fullness", "nose_width", "nose_bridge", "eye_size", "eye_tilt"].includes(r.path[1])) }
      ] },
      { id: "hair", label: "Hair", cam: "face", rows: hairRows },
      { id: "style", label: "Clothes", cam: "body", rows: styleRows }
    ]
  };

  let TABS = MODES[mode];
  const get = (path) => path.reduce((o, k) => (o == null ? undefined : o[k]), p) ?? 0;
  const set = (path, v) => { let o = p; for (let i = 0; i < path.length - 1; i++) o = o[path[i]] = o[path[i]] || {}; o[path[path.length - 1]] = v; };

  const tabsEl = root.querySelector(".cc-tabs"), listEl = root.querySelector(".cc-rows"), ink = root.querySelector(".cc-ink");
  const modeEl = root.querySelector(".cc-mode"), titleEl = root.querySelector(".cc-title"), kickerEl = root.querySelector(".cc-kicker");
  let tab = 0, row = 0, camMode = "body", rows = [], openMore = {}, presetName = { story: "Hollis Vane", online: (savedOnlineCharacter() && savedOnlineCharacter().name) || PRESETS[0].name };

  function buildTabs() {
    tabsEl.innerHTML = TABS.map((t, i) => `<button data-i="${i}">${t.label}</button>`).join("");
    tabsEl.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => showTab(+b.dataset.i)));
  }
  function setMode(m, quiet) {
    mode = m; p = chars[m]; TABS = MODES[m];
    modeEl.querySelectorAll("button").forEach((b) => b.classList.toggle("sel", b.dataset.m === m));
    kickerEl.textContent = m === "story" ? "Story Mode" : "Custom PS1 Character";
    titleEl.textContent = m === "story" ? "Hollis Vane" : presetName.online;
    root.querySelector(".cc-random").hidden = false;
    buildTabs(); if (!quiet) schedule(true); showTab(0, quiet);
  }
  const ac = new AbortController(), sig = { signal: ac.signal };
  modeEl.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { if (b.dataset.m !== mode) setMode(b.dataset.m); }, sig));

  function flat(list) { const out = []; for (const r of list) { out.push(r); if (r.type === "more" && openMore[r.label]) out.push(...r.rows); } return out; }
  function rowHtml(r, i) {
    const v = r.path ? get(r.path) : null;
    if (r.type === "slider") return `<div class="cc-row" data-i="${i}"><label>${r.label}<b>${r.fmt ? r.fmt(v) : v}</b></label><input type="range" min="${r.min}" max="${r.max}" step="${r.step}" value="${v}" aria-label="${r.label}"></div>`;
    if (r.type === "pick") { const k = Math.max(0, r.options.findIndex((x) => x.id === (v || null))); return `<div class="cc-row pick" data-i="${i}"><label>${r.label}</label><div class="cc-pick"><button class="prev" aria-label="Previous">‹</button><span>${r.options[k] ? r.options[k].label : ""}</span><button class="next" aria-label="Next">›</button></div></div>`; }
    if (r.type === "presets") return `<div class="cc-row presets" data-i="${i}"><div class="cc-cards">${r.list.map((x, k) => `<button data-k="${k}" class="${x.name === presetName[mode] || (mode === "story" && matchLook(x)) ? "on" : ""}"><b>${x.name}</b><span>${x.tag}</span></button>`).join("")}</div></div>`;
    if (r.type === "note") return `<div class="cc-row note" data-i="${i}"><p>${r.text}</p></div>`;
    if (r.type === "more") return `<div class="cc-row more" data-i="${i}"><button aria-expanded="${!!openMore[r.label]}">${openMore[r.label] ? "Hide" : "Show"} ${r.label.toLowerCase()}<i>${openMore[r.label] ? "−" : "+"}</i></button></div>`;
    return `<div class="cc-row sw" data-i="${i}"><label>${r.label}</label><div class="cc-sw">${r.colors.map((c) => `<button style="background:${c}" data-c="${c}" class="${c === v ? "on" : ""}" aria-label="${c}"></button>`).join("")}</div></div>`;
  }
  const matchLook = (x) => Object.keys(x.p).every((k) => (p[k] ?? null) === x.p[k]);
  function renderRows() {
    rows = flat(TABS[tab].rows);
    listEl.innerHTML = rows.map(rowHtml).join("");
    listEl.querySelectorAll(".cc-row").forEach((el) => wire(el, rows[+el.dataset.i]));
  }
  function showTab(i, quiet) {
    tab = (i + TABS.length) % TABS.length; row = 0;
    const T = TABS[tab]; camMode = T.cam;
    tabsEl.querySelectorAll("button").forEach((b, k) => b.classList.toggle("sel", k === tab));
    const b = tabsEl.children[tab]; ink.style.transform = `translateX(${b.offsetLeft}px) scaleX(${b.offsetWidth})`;
    renderRows(); focusRow(0);
    listEl.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 280, easing: "cubic-bezier(.16,1,.3,1)" });
    if (o.sfx && !quiet) o.sfx("tab");
  }
  function focusRow(i) {
    const els = listEl.querySelectorAll(".cc-row"); if (!els.length) return;
    row = (i + els.length) % els.length;
    els.forEach((el, k) => el.classList.toggle("sel", k === row));
    els[row].scrollIntoView({ block: "nearest" });
  }
  function refreshLabel(el, r) { const b = el.querySelector("label b"); if (b) b.textContent = r.fmt ? r.fmt(get(r.path)) : get(r.path); }
  function applyPreset(x) {
    if (mode === "story") Object.assign(p, x.p);
    else { chars.online = p = JSON.parse(JSON.stringify(x.p)); presetName.online = x.name; titleEl.textContent = x.name; }
    schedule(true); renderRows(); focusRow(row); if (o.sfx) o.sfx("select");
  }
  function wire(el, r) {
    el.addEventListener("pointerenter", () => focusRow(+el.dataset.i));
    if (r.type === "slider") {
      const inp = el.querySelector("input");
      inp.addEventListener("input", () => { set(r.path, +inp.value); refreshLabel(el, r); schedule(); });
      inp.addEventListener("change", () => schedule(true));
    } else if (r.type === "pick") {
      const step = (d) => { const cur = get(r.path) || null; let k = r.options.findIndex((x) => x.id === cur); k = (k + d + r.options.length) % r.options.length; set(r.path, r.options[k].id); el.querySelector("span").textContent = r.options[k].label; schedule(true); if (o.sfx) o.sfx("move"); };
      el.querySelector(".prev").addEventListener("click", () => step(-1)); el.querySelector(".next").addEventListener("click", () => step(1));
      el._step = step;
    } else if (r.type === "presets") {
      el.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => applyPreset(r.list[+b.dataset.k])));
      el._step = (d) => { const btns = [...el.querySelectorAll("button")]; const k = Math.max(0, btns.findIndex((b) => b.classList.contains("on"))); applyPreset(r.list[(k + d + r.list.length) % r.list.length]); };
    } else if (r.type === "more") {
      const toggle = () => { openMore[r.label] = !openMore[r.label]; const at = row; renderRows(); focusRow(at); if (o.sfx) o.sfx("move"); };
      el.querySelector("button").addEventListener("click", toggle); el._step = toggle;
    } else if (r.type === "note") {
      el._step = () => {};
    } else {
      el.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { set(r.path, b.dataset.c); el.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); schedule(true); if (o.sfx) o.sfx("move"); }));
      el._step = (d) => { const i = r.colors.indexOf(get(r.path)); const c = r.colors[(i + d + r.colors.length) % r.colors.length]; el.querySelector(`button[data-c="${c}"]`).click(); };
    }
  }
  function nudge(d) {
    const el = listEl.querySelectorAll(".cc-row")[row], r = rows[row]; if (!el) return;
    if (r.type === "slider") { const inp = el.querySelector("input"); inp.value = Math.min(r.max, Math.max(r.min, +inp.value + d * (r.max - r.min) / 20)); inp.dispatchEvent(new Event("input")); schedule(true); }
    else el._step(d);
  }

  let pending = false, full = false, clipT = 0, schedRaf = 0;
  function schedule(final) {
    if (final) full = true;
    if (pending) return; pending = true;
    schedRaf = requestAnimationFrame(() => {
      pending = false; schedRaf = 0;
      if (!running) return;
      human.update(p);
      clearTimeout(clipT); clipT = setTimeout(() => { if (running) playIdle(); }, full ? 0 : 120); full = false;
      listEl.querySelectorAll(".cc-row").forEach((el) => { const r = rows[+el.dataset.i]; if (r && r.type === "slider") refreshLabel(el, r); });
    });
  }
  function randomize() {
    const R = Math.random, pick = (a) => a[(R() * a.length) | 0];
    if (mode === "story") {
      p.hair = pick(HAIR_STYLES).id; p.hairColor = pick(SWATCHES.hair.slice(0, 9));
      p.outfit = pick(outfitOptions).id; p.topColor = null; p.pantsColor = null;
      p.shoes = pick(shoeOptions).id; p.hat = R() < 0.15 ? pick(HAT_STYLES).id : null;
    } else {
      const g = () => (R() + R() + R()) / 3;
      p.sex = R() < 0.5 ? 0 : 1; p.age = Math.round(20 + R() * R() * 48);
      p.height = (p.sex ? 0.45 : 0.20) + g() * 0.40; p.weight = 0.25 + g() * 0.50; p.muscle = 0.25 + g() * 0.55;
      p.skinColor = pick(SWATCHES.skin); p.tone = (R() - 0.5) * 0.2;
      p.detail = {}; for (const l of D.meta.local) p.detail[l.key] = (g() - 0.5) * 0.75;
      p.eyes = pick(eyeOptions).id; p.eyeShape = pick(EYE_SHAPES).id;
      p.brows = pick(BROW_STYLES).id; p.browColor = pick(SWATCHES.brow);
      p.expression = pick(EXPRESSIONS).id; p.facialHair = p.sex && R() < 0.5 ? pick(FACIAL_HAIR_STYLES).id : "none";
      p.underEye = 0.08 + R() * 0.24; p.blush = p.sex ? 0.12 : 0.22;
      p.hair = pick(HAIR_STYLES).id; p.hairColor = pick(SWATCHES.hair);
      p.outfit = pick(outfitOptions).id; p.topColor = pick(SWATCHES.cloth); p.pantsColor = pick(SWATCHES.pants);
      p.shoes = pick(shoeOptions).id; p.hat = R() < 0.14 ? pick(HAT_STYLES).id : null;
      presetName.online = "Custom Citizen"; titleEl.textContent = presetName.online;
    }
    schedule(true); showTab(tab, true); if (o.sfx) o.sfx("select");
  }

  /* ---------- camera, orbit, loop ---------- */
  let spin = 0.28, spinV = 0, drag = null, zoom = 0;
  const view = root.querySelector(".cc-view");
  view.addEventListener("pointerdown", (e) => { drag = e.clientX; view.setPointerCapture(e.pointerId); }, sig);
  view.addEventListener("pointermove", (e) => { if (drag != null) { spinV = (e.clientX - drag) * 0.01; spin += spinV; drag = e.clientX; } }, sig);
  view.addEventListener("pointerup", () => { drag = null; }, sig);
  view.addEventListener("pointercancel", () => { drag = null; }, sig);
  view.addEventListener("wheel", (e) => { zoom = Math.max(-0.55, Math.min(0.6, zoom + e.deltaY * 0.0015)); e.preventDefault(); }, { passive: false, signal: ac.signal });
  const cur = { pos: new THREE.Vector3(0.7, 1.0, 5.2), look: new THREE.Vector3(0, 0.94, 0) };
  let running = true, last = performance.now(), raf = 0;
  scene.add(key.target);
  function frame(now) {
    if (!running) return; raf = requestAnimationFrame(frame);
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); last = now;
    if (drag == null) { spinV *= 0.92; spin += spinV; }
    human.group.rotation.y = spin;
    const head = human.headPosition(), face = camMode === "face";
    const lookT = face ? new THREE.Vector3(0, head.y + 0.10, 0) : new THREE.Vector3(0, human.height * 0.52, 0);
    const dist = (face ? 1.05 : 4.4) * (1 + zoom), side = face ? 0.08 : 0.36;
    const posT = new THREE.Vector3(side, lookT.y + (face ? 0.02 : 0.06), dist);
    const k = 1 - Math.exp(-dt * 6);
    cur.pos.lerp(posT, k); cur.look.lerp(lookT, k);
    camera.position.copy(cur.pos); camera.lookAt(cur.look);
    camera.setViewOffset(innerWidth, innerHeight, -innerWidth * 0.14, 0, innerWidth, innerHeight);
    key.target.position.set(0, 1, 0);
    mixer.update(dt);
    renderer.render(scene, camera);
  }
  const onResize = () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
  addEventListener("resize", onResize);

  const onKey = (e) => {
    if (!running) return;
    const k = e.key;
    if (k === "q" || k === "Q") showTab(tab - 1);
    else if (k === "e" || k === "E") showTab(tab + 1);
    else if (k === "ArrowDown") { focusRow(row + 1); e.preventDefault(); }
    else if (k === "ArrowUp") { focusRow(row - 1); e.preventDefault(); }
    else if (k === "ArrowLeft") { nudge(-1); e.preventDefault(); }
    else if (k === "ArrowRight") { nudge(1); e.preventDefault(); }
    else if (k === "r" || k === "R") randomize();
    else if (k === "Tab") { setMode(mode === "story" ? "online" : "story"); e.preventDefault(); }
    else if (k === "Enter") { e.preventDefault(); done(); }
    else if (k === "Escape") cancel();
  };
  addEventListener("keydown", onKey);
  root.querySelector(".cc-random").onclick = randomize;
  root.querySelector(".cc-reset").onclick = () => {
    if (mode === "story") chars.story = p = lockStory(null);
    else { const x = PRESETS.find((x) => x.name === presetName.online) || PRESETS[0]; chars.online = p = JSON.parse(JSON.stringify(x.p)); presetName.online = x.name; titleEl.textContent = x.name; }
    schedule(true); showTab(tab, true);
  };
  root.querySelector(".cc-done").onclick = () => done();

  let resolveDone;
  const result = new Promise((r) => (resolveDone = r));
  function close() {
    if (!running) return;
    running = false; cancelAnimationFrame(raf); cancelAnimationFrame(schedRaf); clearTimeout(clipT);
    ac.abort(); removeEventListener("keydown", onKey); removeEventListener("resize", onResize);
    human.dispose(); sweep.geometry.dispose(); sweep.material.dispose(); floor.geometry.dispose(); floor.material.dispose();
    renderer.dispose(); renderer.domElement.remove();
  }
  function done() {
    const story = lockStory(chars.story);
    const custom = Object.assign({}, chars.online, { name: presetName.online });
    const chosen = mode === "online" ? custom : story;
    store("story", chosen); store("online", custom);
    if (o.sfx) o.sfx("select"); close(); resolveDone(chosen);
  }
  function cancel() { if (o.sfx) o.sfx("back"); close(); resolveDone(null); }

  setMode(mode, true);
  requestAnimationFrame(frame);
  return result;
}
