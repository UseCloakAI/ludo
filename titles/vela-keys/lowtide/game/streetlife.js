/* The street's small life: the things that make Vela Keys feel lived in.

   - Bins: the pavement bins can go over. Run into one, hit it with a car, or set something off near it and it tips
     about its foot the way it was hit, the lid comes off and skitters away, and its rubbish spills out across the
     ground. The city puts them back up once you're well away.
   - Litter: paper, newspaper, cups, wrappers, flyers, cigarette ends in the gutters and on the pavements (more of it
     in the port and downtown than in Bellwether), cans and bottles you can kick down the street, black bags piled
     by the walls, and loose sheets blown along by the wind.
   - People sleeping rough: the same people as the rest of the crowd, camped by shop fronts in the poorer districts.
     The camp is PS1 stuff painted onto flat shapes: cardboard, a striped blanket, a bag, a cup, a sign, sometimes a
     cart. They ask for change as you pass. Hurt, taunted or frightened, they get up and run, or square up and fight.
   - Cats: (the "Simple Cat" model by Drummyfish, CC0) on the pavements, wandering, sitting, washing; they bolt from
     you if you come too close or run at them, from gunfire and from cars, and a car that hits one sends it flying.
   - Talking to people: hold Q while unarmed and the camera locks on whoever's in front of you; E selects the positive
     option (greet/defuse/help), R selects the negative option (taunt/heckle). They answer back: a nod and a word, a look, or (taunted) a mouthful, a fight, or a sprint the other way. */
import { GFX } from "./gfx/mode.js?v=dev";
import { prop, propMaterial } from "./gfx/props.js?v=dev";
import * as THREE from "three";
import { at, SIDEWALK } from "./city/roads.js?v=dev";
import { Body } from "./body.js?v=dev";

// a nearest-neighbour texture painted in pixels, for the camps (the people themselves are the crowd models)
function pxTex(w, h, draw) {
  const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d"); g.imageSmoothingEnabled = false; draw(g);
  const t = new THREE.CanvasTexture(c); t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const pxMat = (map, color = 0xffffff) => new THREE.MeshLambertMaterial({ map, color, flatShading: true });
function cardboardTex() {
  return pxTex(32, 32, (g) => {
    g.fillStyle = "#c4a06a"; g.fillRect(0, 0, 32, 32);
    g.fillStyle = "#a8844c"; for (let y = 0; y < 32; y += 4) g.fillRect(0, y, 32, 1);
    g.fillStyle = "#8a6840"; g.fillRect(0, 0, 32, 2); g.fillRect(0, 30, 32, 2);
    g.fillStyle = "#d8c8a0"; g.fillRect(6, 10, 14, 4); g.fillStyle = "#6a5030"; g.fillRect(8, 18, 10, 6); g.fillRect(20, 6, 7, 5);
  });
}
function blanketTex(a, b) {
  return pxTex(32, 16, (g) => { for (let y = 0; y < 16; y++) { g.fillStyle = (y % 4) < 2 ? a : b; g.fillRect(0, y, 32, 1); } g.fillStyle = "rgba(0,0,0,.35)"; for (let x = 0; x < 32; x += 8) g.fillRect(x, 0, 1, 16); });
}
function clothTex(base, stain) {
  return pxTex(16, 16, (g) => {
    g.fillStyle = base; g.fillRect(0, 0, 16, 16); g.fillStyle = stain;
    g.fillRect(2, 3, 4, 3); g.fillRect(9, 8, 5, 4); g.fillRect(4, 12, 3, 2);
    g.fillStyle = "rgba(0,0,0,.4)"; g.fillRect(0, 7, 16, 1); g.fillRect(8, 0, 1, 16);
  });
}
function cupTex() {
  return pxTex(16, 16, (g) => { g.fillStyle = "#f2efe6"; g.fillRect(0, 0, 16, 16); g.fillStyle = "#b8302a"; g.fillRect(0, 6, 16, 4); g.fillStyle = "#3a2a20"; g.fillRect(0, 0, 16, 2); g.fillStyle = "#c8c4ba"; g.fillRect(0, 14, 16, 2); });
}
function bottleTex() {
  return pxTex(8, 16, (g) => { g.fillStyle = "#2a6a44"; g.fillRect(0, 0, 8, 16); g.fillStyle = "#e8e4da"; g.fillRect(0, 6, 8, 5); g.fillStyle = "#1a120c"; g.fillRect(1, 7, 2, 1); g.fillRect(1, 9, 4, 1); });
}
function signTex() {
  return pxTex(32, 16, (g) => {
    g.fillStyle = "#c4a06a"; g.fillRect(0, 0, 32, 16); g.fillStyle = "#8a6840"; g.fillRect(0, 0, 32, 1); g.fillRect(0, 15, 32, 1);
    const glyph = { H: ["# #", "# #", "###", "# #", "# #"], E: ["###", "#  ", "## ", "#  ", "###"], L: ["#  ", "#  ", "#  ", "#  ", "###"], P: ["## ", "# #", "## ", "#  ", "#  "] };
    g.fillStyle = "#1a120c"; let x = 2;
    for (const ch of "HELP") { glyph[ch].forEach((row, y) => { [...row].forEach((bit, i) => { if (bit === "#") g.fillRect(x + i, 4 + y, 1, 1); }); }); x += 5; }
  });
}
function wireTex() {
  return pxTex(16, 16, (g) => { g.fillStyle = "#8a9098"; g.fillRect(0, 0, 16, 16); g.fillStyle = "#d0d4da"; for (let i = 0; i < 16; i += 4) { g.fillRect(i, 0, 1, 16); g.fillRect(0, i, 16, 1); } });
}

const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _p = new THREE.Vector3(), _p2 = new THREE.Vector3(), _s = new THREE.Vector3(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
const _e = new THREE.Euler(), UP = new THREE.Vector3(0, 1, 0), _ZAX = new THREE.Vector3(0, 0, 1), _ax = new THREE.Vector3();
const _sitPose = {
  hip: new THREE.Vector3(), lean: 0, keepHead: 0,
  feet: { L: new THREE.Vector3(), R: new THREE.Vector3() },
  knee: new THREE.Vector3(),
  hands: { L: new THREE.Vector3(), R: new THREE.Vector3() },
  handW: { L: 1, R: 1 }, look: null, grip: 0
};
const seeded = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const ang = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/* ---------------- lines ---------------- */
const L = {
  greet: ["Hey.", "Evening.", "How's it going?", "Hi there.", "Looking good.", "Nice night, huh?", "What's up?"],
  taunt: ["Nice shirt. Did your mom pick it?", "Keep walking, {dumbass|loser}.", "What are you looking at?", "You lost, sweetheart?", "Smile, it might help that face.", "Move it, slowpoke.", "You smell like the pier."],
  greetBack: ["Hey yourself.", "Evening.", "Do I know you?", "Uh, hi.", "Not bad, you?", "Good night for it.", "Hey, how you doing?"],
  greetCold: ["Do I know you?", "Okay...", "Not interested.", "Weirdo."],
  tauntBack: ["Excuse me?!", "{Fuck you, lady.|Screw you, lady.}", "{Kiss my ass.|Get lost.}", "Say that again. I dare you.", "What did you just say to me?", "Real classy.", "Go to hell."],
  tauntScared: ["Okay, okay, I'm going!", "Leave me alone!", "Jesus, lady.", "I don't want any trouble!"],
  beg: ["Spare some change?", "Got a dollar, sweetheart?", "Anything helps.", "God bless.", "Spare a smoke?", "Cold one tonight, huh?", "I'm not drinking it, I swear."],
  homelessGreet: ["Bless you, sweetheart.", "Evening, darling.", "You got a dollar?", "Hey there. Stay safe out here."],
  homelessTaunt: ["{Fuck you too!|Screw you too!}", "Yeah, real tough. Walk away.", "I've been called worse by better.", "Go on, get out of here!"],
  defuseFight: ["Whoa, easy! I don't want trouble.", "Hey, calm down—I'm backing off.", "My bad, alright? Just walk away.", "Take a breath. Nobody needs to get hurt."],
  defuseWitness: ["Put the phone away. You didn't see anything.", "Hey, hang it up and walk away. We're good.", "Easy—don't make that call. Just leave.", "No need for cops. Just keep walking."],
  defuseScared: ["Hey, you're fine. Just keep walking.", "Relax, it's over. Go home.", "Easy—nobody's chasing you. Just leave.", "Calm down and walk away. We're done."],
  defuseOkFight: ["Yeah... alright. Watch yourself.", "Fine. I'm walking away.", "You're lucky I'm in a hurry.", "Whatever. Stay out of my way."],
  defuseOkWitness: ["Alright, alright—I didn't see a thing.", "Fine... I'm out of here.", "Okay! Phone's away. I'm leaving.", "I don't want any trouble. I'm gone."],
  defuseOkScared: ["Okay... okay, I'm leaving.", "Just let me go, alright?", "I'm walking away. Don't follow me.", "Alright... I'm going home."],
  defusePartial: ["You better back off...", "I'm warning you—stay back.", "Don't push your luck...", "Why should I trust you?!"],
  defuseFail: ["Save it! I'm not buying that{ shit|}!", "Too late for sorry!", "Forget it—get away from me!", "Yeah right! Psycho!"]
};
const pick = (a) => a[(Math.random() * a.length) | 0];

/* ---------------- the litter atlas: eight little things drawn on a canvas ---------------- */
function litterAtlas() {
  const c = document.createElement("canvas"); c.width = 128; c.height = 64; const g = c.getContext("2d");
  const cell = (i, f) => { g.save(); g.translate((i % 4) * 32, ((i / 4) | 0) * 32); f(); g.restore(); };
  const blot = (cx, cy, r, col, n = 9, jag = 0.35) => { g.fillStyle = col; g.beginPath(); for (let k = 0; k <= n; k++) { const a = k / n * Math.PI * 2, rr = r * (1 - jag / 2 + Math.random() * jag); g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } g.fill(); };
  cell(0, () => { blot(16, 16, 9, "#e8e4da"); g.strokeStyle = "rgba(0,0,0,.25)"; for (let k = 0; k < 6; k++) { g.beginPath(); g.moveTo(10 + Math.random() * 12, 10 + Math.random() * 12); g.lineTo(10 + Math.random() * 12, 10 + Math.random() * 12); g.stroke(); } });   // crumpled paper
  cell(1, () => { g.fillStyle = "#cfcbbf"; g.fillRect(5, 8, 22, 16); g.fillStyle = "#6a6a66"; for (let y = 11; y < 22; y += 2) g.fillRect(7, y, 8 + (y % 4) * 2, 1); g.fillStyle = "#8a8880"; g.fillRect(17, 11, 8, 6); });   // newspaper
  cell(2, () => { g.fillStyle = "#f2efe6"; g.fillRect(10, 8, 12, 16); g.fillStyle = "#b8302a"; g.fillRect(10, 13, 12, 5); g.fillStyle = "#3a2a20"; g.fillRect(10, 8, 12, 2); });   // a coffee cup on its side
  cell(3, () => { blot(16, 16, 8, "#e0b030", 7, 0.25); g.fillStyle = "#c23b2a"; g.fillRect(12, 13, 8, 5); });   // a chip bag
  cell(4, () => { for (let k = 0; k < 5; k++) { g.save(); g.translate(8 + Math.random() * 16, 8 + Math.random() * 16); g.rotate(Math.random() * 3); g.fillStyle = "#eeeae0"; g.fillRect(-3, -1, 5, 2); g.fillStyle = "#c8843a"; g.fillRect(2, -1, 2, 2); g.restore(); } });   // cigarette ends
  cell(5, () => { blot(16, 16, 11, "rgba(235,238,240,.85)", 11, 0.5); g.fillStyle = "rgba(255,255,255,.6)"; g.fillRect(12, 12, 4, 2); });   // a plastic bag
  cell(6, () => { blot(16, 16, 8, "#c23b2a", 8, 0.3); g.fillStyle = "#f0c020"; g.fillRect(11, 12, 10, 3); g.fillRect(14, 17, 5, 2); });   // a burger wrapper
  cell(7, () => { g.fillStyle = "#f08ab0"; g.fillRect(8, 6, 16, 20); g.fillStyle = "#3a2a4a"; g.fillRect(10, 9, 12, 3); g.fillRect(10, 15, 9, 2); g.fillRect(10, 19, 11, 2); });   // a club flyer
  const t = new THREE.CanvasTexture(c); t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace; return t;
}
// a flat sprite material picking its cell from a per-instance attribute
function atlasMaterial(map) {
  const m = new THREE.MeshLambertMaterial({ map, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide, depthWrite: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aCell;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\n#ifdef USE_MAP\n vMapUv = (vMapUv + vec2(mod(aCell, 4.0), 1.0 - floor(aCell / 4.0))) * vec2(0.25, 0.5);\n#endif");
  };
  m.customProgramCacheKey = () => "litter";
  return m;
}

/* ---------------- articulated low-poly cat ---------------- */
const CAT_COATS = [
  { name: "ginger",  body: 0xd9843b, dark: 0xa4521c, belly: 0xf4e3cc, paw: 0xf4e3cc, ear: 0xe6a8a8, eye: 0x8cc84b, nose: 0xe08a8a, stripe: true },
  { name: "tuxedo",  body: 0x26282e, dark: 0x17181c, belly: 0xf0eee9, paw: 0xf0eee9, ear: 0xd99e9e, eye: 0xe2b838, nose: 0xd98a8a, stripe: false },
  { name: "calico",  body: 0xf0eae0, dark: 0xc96d2c, belly: 0xf5f2ec, paw: 0xf5f2ec, ear: 0xe6a8a8, eye: 0x76b843, nose: 0xe09090, patch: 0x2a2826 },
  { name: "grey",    body: 0x7d828a, dark: 0x525760, belly: 0xc8ccd2, paw: 0xd8dce2, ear: 0xd49ea0, eye: 0xe4b840, nose: 0x4e484a, stripe: true },
  { name: "siamese", body: 0xe6d8c3, dark: 0x4a382c, belly: 0xf2e8d8, paw: 0x4a382c, ear: 0x4a382c, eye: 0x56a8e8, nose: 0x3e2e24, point: true },
  { name: "tortie",  body: 0x3b2c24, dark: 0xc47232, belly: 0x6e4a32, paw: 0xc47232, ear: 0xc48882, eye: 0xd8a832, nose: 0x4a342c, patch: 0xd89c4c }
];

function buildCatModel(coat) {
  const M = (col) => new THREE.MeshLambertMaterial({ color: col, flatShading: true });
  const mBody = M(coat.body), mDark = M(coat.dark), mBelly = M(coat.belly), mPaw = M(coat.paw);
  const mEar = M(coat.ear), mEye = M(coat.eye), mPupil = M(0x111214), mNose = M(coat.nose), mWhisk = M(0xe8e4dc);
  const addM = (parent, geo, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.scale.set(sx, sy, sz); parent.add(m); return m;
  };
  const sph = (r, w = 8, h = 6) => new THREE.SphereGeometry(r, w, h);
  const cyl = (rt, rb, len, s = 7) => new THREE.CylinderGeometry(rt, rb, len, s);

  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.set(0, 0.235, 0);
  root.add(body);

  // sleek sculpted feline torso (ribcage, tucked waist, rounded haunches, soft belly/chest bib)
  addM(body, cyl(0.068, 0.064, 0.28, 8).rotateX(Math.PI / 2), mBody, 0, 0.01, -0.01, 1.0, 0.96, 1.0);
  addM(body, sph(0.072, 8, 6), mBody, 0, 0.014, 0.125, 0.98, 0.98, 1.12);   // chest
  addM(body, sph(0.074, 8, 6), mBody, 0, 0.016, -0.145, 0.98, 1.0, 1.18);   // haunches
  addM(body, sph(0.054, 7, 5), mBelly, 0, -0.032, 0.03, 0.95, 0.55, 2.2);   // belly
  addM(body, sph(0.052, 7, 5), mBelly, 0, -0.005, 0.17, 0.88, 0.95, 0.65);  // chest bib
  if (coat.stripe) {
    for (const sz of [0.1, 0.02, -0.06, -0.14]) addM(body, cyl(0.069, 0.069, 0.028, 8).rotateX(Math.PI / 2), mDark, 0, 0.018, sz, 1.02, 0.94, 1.0);
  } else if (coat.patch) {
    addM(body, sph(0.068, 7, 5), mDark, 0.02, 0.026, 0.07, 0.85, 0.82, 1.15);
    addM(body, sph(0.068, 7, 5), M(coat.patch), -0.02, 0.026, -0.11, 0.85, 0.85, 1.15);
  }

  // articulated neck -> sculpted head (rounded cranium, soft cheeks, tapered muzzle, nose, almond eyes, ears, whiskers)
  const neck = new THREE.Group();
  neck.position.set(0, 0.052, 0.175);
  body.add(neck);
  addM(neck, cyl(0.04, 0.05, 0.085, 7).rotateX(0.32), mBody, 0, 0.022, 0.015);

  const head = new THREE.Group();
  head.position.set(0, 0.062, 0.042);
  neck.add(head);
  const headMat = coat.point ? mDark : mBody;
  addM(head, sph(0.064, 9, 7), headMat, 0, 0.018, 0.012, 1.05, 0.92, 1.04);  // cranium
  addM(head, sph(0.034, 7, 5), coat.point ? mDark : mBelly, 0, -0.006, 0.068, 1.08, 0.78, 0.95); // muzzle/cheeks
  addM(head, sph(0.012, 6, 4), mNose, 0, 0.005, 0.098, 1.15, 0.78, 0.85);   // pink/dark nose
  if (coat.stripe) addM(head, sph(0.026, 6, 4), mDark, 0, 0.062, 0.02, 0.9, 0.35, 1.35);

  // bright feline eyes with vertical pupils & blink group
  const eyes = new THREE.Group();
  head.add(eyes);
  for (const s of [-1, 1]) {
    const e = addM(eyes, sph(0.015, 7, 5), mEye, s * 0.032, 0.024, 0.062, 1.05, 0.92, 0.55);
    e.rotation.y = s * 0.28;
    const p = addM(eyes, sph(0.009, 6, 4), mPupil, s * 0.034, 0.024, 0.068, 0.45, 1.15, 0.45);
    p.rotation.y = s * 0.28;
  }

  // independent twitching pointed ears with pink inner-ear triangles
  const makeEar = (s) => {
    const eg = new THREE.Group();
    eg.position.set(s * 0.04, 0.062, 0.012);
    eg.rotation.set(0.08, s * 0.16, -s * 0.24);
    addM(eg, new THREE.ConeGeometry(0.03, 0.068, 5), coat.point ? mDark : mBody, 0, 0.028, 0, 1.0, 1.0, 0.72);
    addM(eg, new THREE.ConeGeometry(0.017, 0.044, 5), mEar, 0, 0.024, 0.009, 1.0, 1.0, 0.55);
    head.add(eg);
    return eg;
  };
  const earL = makeEar(1), earR = makeEar(-1);

  // delicate whiskers
  for (const s of [-1, 1]) {
    for (const dy of [-0.005, 0.005]) {
      const w = addM(head, new THREE.BoxGeometry(0.062, 0.003, 0.003), mWhisk, s * 0.048, -0.006 + dy, 0.076);
      w.rotation.z = s * (dy > 0 ? 0.1 : -0.14);
      w.rotation.y = -s * 0.18;
    }
  }

  // 4 sleek two-segment articulated legs with rounded paws
  const makeLeg = (x, z, front) => {
    const hip = new THREE.Group();
    hip.position.set(x, -0.015, z);
    body.add(hip);
    const legM = coat.point ? mDark : mBody;
    addM(hip, cyl(front ? 0.026 : 0.03, 0.02, 0.115, 6), legM, 0, -0.055, 0);
    const low = new THREE.Group();
    low.position.set(0, -0.108, 0);
    hip.add(low);
    addM(low, cyl(0.019, 0.016, 0.105, 6), legM, 0, -0.05, 0);
    addM(low, sph(0.022, 6, 5), mPaw, 0, -0.1, 0.012, 0.95, 0.65, 1.35);
    return { hip, low };
  };
  const legFL = makeLeg(0.046, 0.125, true), legFR = makeLeg(-0.046, 0.125, true);
  const legBL = makeLeg(0.048, -0.155, false), legBR = makeLeg(-0.048, -0.155, false);

  // 3-segment tapered articulated tail (for happy ? hook, S-sway, purr quiver)
  const tailMat = coat.point || coat.stripe ? mDark : mBody;
  const tail0 = new THREE.Group(); tail0.position.set(0, 0.048, -0.205); body.add(tail0);
  addM(tail0, cyl(0.018, 0.015, 0.115, 6).rotateX(Math.PI / 2), tailMat, 0, 0, -0.055);
  const tail1 = new THREE.Group(); tail1.position.set(0, 0, -0.105); tail0.add(tail1);
  addM(tail1, cyl(0.015, 0.013, 0.115, 6).rotateX(Math.PI / 2), tailMat, 0, 0, -0.055);
  const tail2 = new THREE.Group(); tail2.position.set(0, 0, -0.105); tail1.add(tail2);
  addM(tail2, cyl(0.013, 0.009, 0.1, 6).rotateX(Math.PI / 2), coat.belly === coat.paw && !coat.point ? mPaw : tailMat, 0, 0, -0.045);

  return { root, body, neck, head, eyes, earL, earR, legFL, legFR, legBL, legBR, tail0, tail1, tail2 };
}

// lightweight WebAudio cat meow & warm purr (reuses shared LT AudioContext, respects LT_SET volume)
let _catAC = null;
function catSound(kind, sfxCtx) {
  try {
    const S = window.LT_SET;
    const vol = S ? ((S.get("master") ?? 100) / 100) * ((S.get("sfx") ?? 100) / 100) : 1;
    if (vol <= 0.01) return;
    let ac = sfxCtx || (window.LT && window.LT.ctx) || _catAC;
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      ac = _catAC = new AC();
    }
    if (ac.state === "suspended") ac.resume();
    const t = ac.currentTime;
    if (kind === "meow") {
      const o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter();
      o.type = "triangle"; f.type = "bandpass"; f.frequency.setValueAtTime(1150, t); f.Q.value = 3.2;
      const p0 = 560 + Math.random() * 140;
      o.frequency.setValueAtTime(p0 * 0.85, t);
      o.frequency.exponentialRampToValueAtTime(p0 * 1.28, t + 0.11);
      o.frequency.exponentialRampToValueAtTime(p0 * 0.72, t + 0.34);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.11 * vol, t + 0.06);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
      o.connect(f); f.connect(g); g.connect(ac.destination);
      o.start(t); o.stop(t + 0.38);
    } else if (kind === "purr") {
      const o = ac.createOscillator(), lfo = ac.createOscillator(), lg = ac.createGain(), g = ac.createGain(), f = ac.createBiquadFilter();
      o.type = "sawtooth"; o.frequency.setValueAtTime(26 + Math.random() * 4, t);
      lfo.type = "sine"; lfo.frequency.setValueAtTime(24, t);
      lg.gain.value = 0.035 * vol;
      f.type = "lowpass"; f.frequency.setValueAtTime(160, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.08 * vol, t + 0.18);
      g.gain.setValueAtTime(0.075 * vol, t + 1.1);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.65);
      lfo.connect(lg); lg.connect(g.gain);
      o.connect(f); f.connect(g); g.connect(ac.destination);
      o.start(t); lfo.start(t); o.stop(t + 1.7); lfo.stop(t + 1.7);
    }
  } catch (e) { /* audio blocked */ }
}

/* ---------------- streetlife ---------------- */
// a tied rubbish bag: slumped, creased towards the knot
function sack() {
  const g = new THREE.SphereGeometry(1, GFX.hd ? 14 : 7, GFX.hd ? 9 : 5), p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x), up = Math.max(0, y), crease = Math.sin(a * 7 + y * 2) * .06 * (0.4 + up) + Math.sin(a * 3 + 1) * .07;
    const neck = y > .82 ? .5 : 1, k = (1 + crease) * neck; p.setXYZ(i, x * k, y > .97 ? 1.32 : y < -.45 ? -.45 : y * .95, z * k); const s = .8 + crease * 5 + up * .35; c.set([s, s, s * 1.04], i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(c, 3)); g.scale(1, .78, .94).translate(0, .36, 0); g.computeVertexNormals(); return g;
}
export class StreetLife {
  constructor(o) {
    Object.assign(this, o); this.t = 0; this.meshes = []; this.sfx = o.sfx || {}; this._timers = [];
    this.R = seeded(20261127);
    this.buildBins(); this.buildLitter(); this.buildWind(); this.buildBirds();
    this.homeless = []; this.spots = this.findSpots(); this.cats = [];
    this.lock = null; this.holdT = 0; this.cool = 0; this.gest = null; this.begT = 6;
    this.petting = null; this.petTipped = false;
    // the prompt over whoever you've locked onto
    this.el = document.createElement("div"); this.el.className = "prompt talkp";
    this.el.innerHTML = '<div class="tk"><kbd>E</kbd><span>Greet</span><kbd>R</kbd><span>Taunt</span></div>'; if (o.root) o.root.appendChild(this.el);
    // the prompt over a nearby friendly cat
    this.catEl = document.createElement("div"); this.catEl.className = "prompt talkp";
    this.catEl.innerHTML = '<div class="tk"><kbd>E</kbd><span>Pet cat</span></div>'; if (o.root) o.root.appendChild(this.catEl);
    // the prompt over an awake camper for charity
    this.giveEl = document.createElement("div"); this.giveEl.className = "prompt talkp";
    this.giveEl.innerHTML = '<div class="tk"><kbd>E</kbd><span>Give $5</span></div>'; if (o.root) o.root.appendChild(this.giveEl);
  }
  async load() {
    this.cat = true;
    const N = this.veryLow ? 2 : this.low ? 4 : 8;
    for (let i = 0; i < N; i++) {
      const coat = CAT_COATS[i % CAT_COATS.length];
      const rig = buildCatModel(coat);
      rig.root.visible = false;
      this.scene.add(rig.root);
      this.cats.push({
        rig, mesh: rig.root, coat,
        x: 0, z: 0, y: 0, a: 0, v: 0,
        mode: "none", t: 0, ph: Math.random() * 6, tgt: null,
        size: 0.92 + Math.random() * 0.22,
        sitK: 0, napK: 0, stretchK: 0, petK: 0,
        headYaw: 0, headPitch: 0, blinkT: 2 + Math.random() * 4, earT: 1 + Math.random() * 3,
        friendT: 0, meowCd: 0
      });
    }
  }

  /* ---- bins ---- */
  buildBins() {
    const B = this.world.props.bins || [];
    const L = (c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
    // a slatted municipal bin: the drum, a rim, a liner showing at the top; the lid with its handle (separate: it comes off)
    const drum = new THREE.CylinderGeometry(0.27, 0.23, 0.82, 8, 1, true).translate(0, 0.41, 0), base = new THREE.CylinderGeometry(0.23, 0.23, 0.04, 8).translate(0, 0.02, 0);
    const rim = new THREE.TorusGeometry(0.27, 0.025, 4, 8).rotateX(Math.PI / 2).translate(0, 0.82, 0), liner = new THREE.CylinderGeometry(0.25, 0.25, 0.04, 8, 1, true).translate(0, 0.84, 0);
    const join = (gs) => { const out = []; for (const g of gs) out.push(g.index ? g.toNonIndexed() : g); return mergeSimple(out); };
    this.binMesh = new THREE.InstancedMesh(join([drum, base, rim]), new THREE.MeshLambertMaterial({ color: 0x2f5d4a, flatShading: true, side: THREE.DoubleSide }), Math.max(1, B.length));
    this.linerMesh = new THREE.InstancedMesh(liner, L(0x141414), Math.max(1, B.length));
    this.lidMesh = new THREE.InstancedMesh(join([new THREE.CylinderGeometry(0.29, 0.29, 0.05, 8).translate(0, 0.025, 0), new THREE.SphereGeometry(0.27, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.35, 1).translate(0, 0.05, 0), new THREE.BoxGeometry(0.16, 0.03, 0.04).translate(0, 0.16, 0)]), L(0x26503e), Math.max(1, B.length));
    if (GFX.hd) {   // the scanned bin and its lid, on the same slots
      this.binMesh.geometry = prop("bin").scale(.98, .9, .98); this.binMesh.material = this.lidMesh.material = propMaterial();
      this.lidMesh.geometry = prop("binlid").rotateZ(-Math.PI / 2); this.lidMesh.geometry.computeBoundingBox(); { const b = this.lidMesh.geometry.boundingBox; this.lidMesh.geometry.translate(-(b.min.x + b.max.x) / 2, -b.min.y, 0); }
    }
    for (const im of [this.binMesh, this.linerMesh, this.lidMesh]) { im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.scene.add(im); this.meshes.push(im); }
    this.bins = B.map((b, i) => ({ ...b, x0: b.x, z0: b.z, a0: b.a || 0, i, tip: 0, w: 0, dx: 0, dz: 1, vx: 0, vz: 0, down: false, lid: null, dirty: true, a: b.a || 0, roll: 0 }));
    for (const b of this.bins) this.placeBin(b);
  }
  placeBin(b) {
    // tipped about the foot on the side it's going (pivot at the rim of the base), then lying, rolled a little
    const ax = _ax.set(b.dz, 0, -b.dx).normalize(), r = 0.25;
    _q.setFromAxisAngle(ax, b.tip).multiply(_q2.setFromAxisAngle(UP, b.a + b.roll));
    const piv = _v.set(b.x + b.dx * r, this.world.heightAt(b.x, b.z), b.z + b.dz * r);
    const off = _v2.set(-b.dx * r, 0, -b.dz * r).applyAxisAngle(ax, b.tip);
    _m.compose(_p.copy(piv).add(off), _q, _s.set(1, 1, 1));
    this.binMesh.setMatrixAt(b.i, _m); this.linerMesh.setMatrixAt(b.i, _m);
    if (!b.lid) this.lidMesh.setMatrixAt(b.i, _m.multiply(_m2.makeTranslation(0, 0.82, 0)));
    else { _e.set(b.lid.rx, b.lid.ry, b.lid.rz); _m.compose(b.lid.p, _q.setFromEuler(_e), _s.set(1, 1, 1)); this.lidMesh.setMatrixAt(b.i, _m); }
    this.binMesh.instanceMatrix.needsUpdate = this.linerMesh.instanceMatrix.needsUpdate = this.lidMesh.instanceMatrix.needsUpdate = true;
  }
  // over it goes: along (dx, dz) at speed v
  tipBin(b, dx, dz, v) {
    if (b.down) return; const l = Math.hypot(dx, dz) || 1; b.down = true; b.dx = dx / l; b.dz = dz / l;
    b.w = 1.5 + Math.min(6, v * 0.6); b.vx = b.dx * Math.min(6, v * 0.45); b.vz = b.dz * Math.min(6, v * 0.45);
    if (b.obj) { this.world.grid.remove(b.obj); b.obj = null; }
    b.lid = { p: new THREE.Vector3(b.x, this.world.heightAt(b.x, b.z) + 0.85, b.z), v: new THREE.Vector3(b.dx * (1.5 + v * 0.5) + (Math.random() - 0.5), 1.5 + v * 0.2, b.dz * (1.5 + v * 0.5) + (Math.random() - 0.5)), rx: 0, ry: 0, rz: 0, w: 6 + v, rest: false };
    this.busy = this.busy || new Set(); this.busy.add(b);
    // the rubbish comes out
    const spill = 6 + ((Math.random() * 5) | 0);
    for (let k = 0; k < spill; k++) this.spawnLoose(b.x + b.dx * 0.5, b.z + b.dz * 0.5, b.dx * (1 + Math.random() * 2.5 + v * 0.2) + (Math.random() - 0.5) * 1.6, b.dz * (1 + Math.random() * 2.5 + v * 0.2) + (Math.random() - 0.5) * 1.6, 0.6 + Math.random() * 0.6);
    const d = Math.hypot(b.x - this.player.pos.x, b.z - this.player.pos.z);
    if (this.sfx.crash) this.sfx.crash(Math.min(0.5, 0.2 + v * 0.03) / (1 + d / 15));
    if (this.sfx.impact) this.sfx.impact("stone", d, 0);
    if (this.onTip) this.onTip(b);
  }
  stepBins(dt) {
    const P = this.player.pos, V = this.vehicles, cars = V ? V.all() : [];
    for (const b of this.bins) {
      const dx = b.x - P.x, dz = b.z - P.z, d = Math.hypot(dx, dz);
      // put back up once nobody's near (the city's cleaners)
      if (b.down && d > 140 && !this.busy.has(b)) { Object.assign(b, { x: b.x0, z: b.z0, a: b.a0, down: false, tip: 0, w: 0, lid: null, roll: 0 }); if (!b.obj) { const ty = this.world.heightAt(b.x, b.z); b.obj = this.world.grid.circle(b.x, b.z, 0.3, ty + 1.0, ty - 1); } this.placeBin(b); continue; }   // collider on the ground it stands on, like the original
      if (b.down || d > 40) continue;
      // you, running into it
      if (!V || !V.driving) { const sp = this.player.speed || 0; if (d < 0.62 && sp > 3.8) { this.tipBin(b, this.player.vel.x, this.player.vel.z, sp); continue; } }
      // a car
      for (const c of cars) {
        if (c.hidden || Math.abs(c.x - b.x) > 4 || Math.abs(c.z - b.z) > 4) continue;
        const sp = Math.hypot(c.vx || 0, c.vz || 0); if (sp < 1.5) continue;
        if (V.touching(c, b.x, b.z, 0.3)) { this.tipBin(b, c.vx, c.vz, sp); break; }
      }
    }
    if (!this.busy) return;
    for (const b of this.busy) {
      let moving = false;
      if (b.tip < Math.PI / 2) { b.w += 9.8 * 1.4 * Math.sin(Math.max(0.15, b.tip)) * dt; b.tip = Math.min(Math.PI / 2, b.tip + b.w * dt); moving = true; if (b.tip >= Math.PI / 2 && this.sfx.impact) this.sfx.impact("stone", Math.hypot(b.x - P.x, b.z - P.z), 0); }
      const sp = Math.hypot(b.vx, b.vz); if (sp > 0.02) { moving = true; b.x += b.vx * dt; b.z += b.vz * dt; b.roll += sp * dt / 0.26 * 0.3; const k = Math.max(0, 1 - dt * (b.tip >= Math.PI / 2 ? 2.2 : 0.8)); b.vx *= k; b.vz *= k; const q = { x: b.x, z: b.z }; this.world.grid.resolve(q, 0.3, 0.3, 0.5); if (q.x !== b.x || q.z !== b.z) { b.vx *= -0.3; b.vz *= -0.3; b.x = q.x; b.z = q.z; } }
      const L = b.lid; if (L && !L.rest) {
        moving = true; L.v.y -= 9.8 * dt; L.p.addScaledVector(L.v, dt); L.rx += L.w * dt; L.rz += L.w * 0.4 * dt;
        const g = this.world.heightAt(L.p.x, L.p.z) + 0.02; if (L.p.y < g) { L.p.y = g; L.v.y *= -0.35; L.v.x *= 0.6; L.v.z *= 0.6; L.w *= 0.5; if (this.sfx.impact && Math.abs(L.v.y) > 0.6) this.sfx.impact("stone", Math.hypot(L.p.x - P.x, L.p.z - P.z), 0); if (Math.abs(L.v.y) < 0.4 && Math.hypot(L.v.x, L.v.z) < 0.3) { L.rest = true; L.rx = Math.PI * (Math.random() < 0.5 ? 0 : 1); L.rz = 0; } }
      }
      this.placeBin(b); if (!moving) this.busy.delete(b);
    }
  }
  // a blast: bins go over, lids fly
  blast(x, z, r = 9) {
    for (const b of this.bins) { if (b.down) continue; const d = Math.hypot(b.x - x, b.z - z); if (d < r) this.tipBin(b, b.x - x, b.z - z, 10 * (1 - d / r) + 2); }
    for (const q of this.loose) if (q.life > 0 && Math.hypot(q.p.x - x, q.p.z - z) < r) { q.v.set(q.p.x - x, 3, q.p.z - z).normalize().multiplyScalar(6); q.rest = false; }
    this.scare(x, z, 40);
  }

  /* ---- litter ---- */
  buildLitter() {
    const W = this.world, R = this.R, roads = W.roads, quads = [], cans = [], bags = [];
    const dens = { port: 0.32, downtown: 0.22, tideline: 0.2, midtown: 0.16, bellwether: 0.06, park: 0.05, beach: 0.08, pier: 0.12 };
    for (const e of roads.edges) {
      const mid = at(e.pl, e.L / 2), k = dens[W.districtAt(mid.x, mid.z)] ?? 0.12;
      for (const s of [1, -1]) for (let t = e.s0 + 2; t < e.s1 - 2; t += 1 / k * (0.4 + R() * 1.2)) {
        const p = at(e.pl, t), band = R(), o = band < 0.55 ? e.w / 2 - 0.2 - R() * 0.35 : e.w / 2 + 0.3 + R() * (SIDEWALK - 0.6);
        const x = p.x + p.nx * s * o, z = p.z + p.nz * s * o, r = R();
        if (r < 0.14) cans.push({ x, z, a: R() * 6.28, c: [0xc23b2a, 0x2f5d8c, 0xb8b8c0, 0x3a7a3a, 0x5a3a20][(R() * 5) | 0], bottle: R() < 0.25 });
        else quads.push({ x, z, a: R() * 6.28, cell: r < 0.3 ? 4 : (R() * 8) | 0, s: 0.24 + R() * 0.18 });
        // black bags by the wall now and then (port and downtown most)
        if (band > 0.55 && R() < k * 0.06) { const ob = e.w / 2 + SIDEWALK - 0.45; for (let n = 0; n < 2 + R() * 3; n++) bags.push({ x: p.x + p.nx * s * ob + (R() - 0.5) * 1.2, z: p.z + p.nz * s * ob + (R() - 0.5) * 1.2, s: 0.32 + R() * 0.2, a: R() * 6, c: R() < 0.7 ? 0x141416 : 0x1e2a1e }); }
      }
    }
    // flat things
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), cellA = new Float32Array(quads.length + 64);
    this.atlas = litterAtlas();
    this.flat = new THREE.InstancedMesh(geo, atlasMaterial(this.atlas), quads.length + 64);
    quads.forEach((q, i) => { cellA[i] = q.cell; _m.compose(_p.set(q.x, W.heightAt(q.x, q.z) + 0.012, q.z), _q.setFromAxisAngle(UP, q.a), _s.set(q.s, 1, q.s * (q.cell === 1 || q.cell === 7 ? 1.3 : 1))); this.flat.setMatrixAt(i, _m); });
    geo.setAttribute("aCell", new THREE.InstancedBufferAttribute(cellA, 1));
    this.flat.count = quads.length; this.quads = quads; this.flat.frustumCulled = false; this.scene.add(this.flat); this.meshes.push(this.flat);
    // cans and bottles: little cylinders on their sides (these get kicked)
    const can = new THREE.CylinderGeometry(0.033, 0.033, 0.12, 6).rotateZ(Math.PI / 2);
    this.canMesh = new THREE.InstancedMesh(can, new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), Math.max(1, cans.length));
    cans.forEach((c, i) => { c.i = i; c.y = W.heightAt(c.x, c.z) + 0.033; c.vx = 0; c.vz = 0; c.spin = 0; c.roll = 0; c.sc = c.bottle ? 1.5 : 1; this.canMesh.setColorAt(i, new THREE.Color(c.bottle ? 0x3a6a3a : c.c)); this.placeCan(c); });
    this.cans = cans; this.canMesh.frustumCulled = false; this.canMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.scene.add(this.canMesh); this.meshes.push(this.canMesh);
    // a spatial index of the cans (kicks), 8 m cells
    this.canGrid = new Map(); for (const c of cans) { const k = ((c.x / 8) | 0) + "," + ((c.z / 8) | 0); let a = this.canGrid.get(k); if (!a) this.canGrid.set(k, a = []); a.push(c); }
    // black bags
    if (bags.length) { const bg = sack(); const im = new THREE.InstancedMesh(bg, new THREE[GFX.hd ? "MeshStandardMaterial" : "MeshLambertMaterial"]({ ...(GFX.hd ? { roughness: .38 } : {}), vertexColors: true, color: 0xffffff }), bags.length);
      bags.forEach((b, i) => { _m.compose(_p.set(b.x, W.heightAt(b.x, b.z), b.z), _q.setFromAxisAngle(UP, b.a), _s.set(b.s, b.s, b.s)); im.setMatrixAt(i, _m); im.setColorAt(i, new THREE.Color(b.c)); }); im.frustumCulled = false; this.scene.add(im); this.meshes.push(im); }
    // the loose pieces: spilled rubbish and anything kicked loose (a pool, drawn as extra flat instances)
    this.loose = Array.from({ length: 64 }, (_, i) => ({ i: quads.length + i, p: new THREE.Vector3(0, -99, 0), v: new THREE.Vector3(), a: 0, w: 0, life: 0, rest: true, cell: 0, s: 0.2 }));
    this.looseK = 0; const zero = new THREE.Matrix4().makeScale(0, 0, 0); for (const q of this.loose) this.flat.setMatrixAt(q.i, zero);
  }
  placeCan(c) { _m.compose(_p.set(c.x, c.y, c.z), _q.setFromEuler(_e.set(c.roll, c.a, 0, "YXZ")), _s.set(c.sc, c.sc, c.sc)); this.canMesh.setMatrixAt(c.i, _m); this.canMesh.instanceMatrix.needsUpdate = true; }
  spawnLoose(x, z, vx, vz, vy) {
    const q = this.loose[this.looseK++ % this.loose.length]; q.p.set(x, this.world.heightAt(x, z) + 0.5, z); q.v.set(vx, vy, vz); q.a = Math.random() * 6; q.w = (Math.random() - 0.5) * 10; q.life = 90; q.rest = false; q.cell = (Math.random() * 8) | 0; q.s = 0.16 + Math.random() * 0.14;
    this.flat.geometry.attributes.aCell.array[q.i] = q.cell; this.flat.geometry.attributes.aCell.needsUpdate = true;
    this.flat.count = Math.max(this.flat.count, q.i + 1);
  }
  stepLitter(dt) {
    let dirty = false;
    for (const q of this.loose) {
      if (q.life <= 0) continue; q.life -= dt;
      if (!q.rest) {
        dirty = true; q.v.y -= 9.8 * dt; q.v.multiplyScalar(1 - dt * 0.8); q.p.addScaledVector(q.v, dt); q.a += q.w * dt;
        const g = this.world.heightAt(q.p.x, q.p.z) + 0.012; if (q.p.y < g) { q.p.y = g; q.v.y = 0; q.v.x *= 1 - Math.min(1, dt * 6); q.v.z *= 1 - Math.min(1, dt * 6); q.w *= 0.9; if (Math.hypot(q.v.x, q.v.z) < 0.05) q.rest = true; }
      }
      if (q.life <= 0) q.p.y = -99;
      _m.compose(q.p, _q.setFromAxisAngle(UP, q.a), _s.set(q.s, 1, q.s)); this.flat.setMatrixAt(q.i, _m);
      if (q.life <= 0) dirty = true;
    }
    if (dirty) this.flat.instanceMatrix.needsUpdate = true;
    // kicks: your feet, and cars, near the cans
    const P = this.player.pos, V = this.vehicles, kickers = [];
    if (!V || !V.driving) { if ((this.player.speed || 0) > 0.8) kickers.push({ x: P.x, z: P.z, r: 0.35, vx: this.player.vel.x, vz: this.player.vel.z }); }
    if (V) for (const c of V.all()) { if (c.hidden || Math.abs(c.x - P.x) > 50 || Math.abs(c.z - P.z) > 50) continue; const sp = Math.hypot(c.vx || 0, c.vz || 0); if (sp > 1.5) kickers.push({ car: c, x: c.x, z: c.z, r: 2.6, vx: c.vx, vz: c.vz }); }
    for (const k of kickers) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const a = this.canGrid.get((((k.x / 8) | 0) + i) + "," + (((k.z / 8) | 0) + j)); if (!a) continue;
      for (const c of a) { if (Math.abs(c.x - k.x) > k.r || Math.abs(c.z - k.z) > k.r) continue; if (k.car ? !V.touching(k.car, c.x, c.z, 0.05) : Math.hypot(c.x - k.x, c.z - k.z) > k.r) continue;
        const sp = Math.hypot(k.vx, k.vz) || 1; c.vx = k.vx * (k.car ? 0.9 : 1.6) + (Math.random() - 0.5) * 1.5; c.vz = k.vz * (k.car ? 0.9 : 1.6) + (Math.random() - 0.5) * 1.5; c.vy = (k.car ? 1.5 : 0.8) + Math.random(); c.spin = (Math.random() - 0.5) * 20; (this.moving || (this.moving = new Set())).add(c);
        if (this.sfx.shell && Math.random() < 0.7) this.sfx.shell(0.5, 0, "hull"); void sp; }
    }
    if (this.moving) for (const c of this.moving) {
      c.vy = (c.vy || 0) - 9.8 * dt; c.x += c.vx * dt; c.z += c.vz * dt; c.y += c.vy * dt; c.a += c.spin * dt; c.roll += Math.hypot(c.vx, c.vz) * dt / 0.033;
      const g = this.world.heightAt(c.x, c.z) + 0.033; if (c.y < g) { c.y = g; if (c.vy < -1 && this.sfx.shell) this.sfx.shell(0.4, 0, "hull"); c.vy *= -0.3; const k = 1 - Math.min(1, dt * 2.2); c.vx *= k; c.vz *= k; c.spin *= k; }
      const q = { x: c.x, z: c.z }; this.world.grid.resolve(q, 0.05, c.y, 0.2); if (q.x !== c.x || q.z !== c.z) { c.vx *= -0.4; c.vz *= -0.4; c.x = q.x; c.z = q.z; }
      this.placeCan(c);
      if (Math.hypot(c.vx, c.vz) < 0.05 && Math.abs(c.vy) < 0.2 && c.y <= g + 0.001) { this.moving.delete(c); const k0 = ((c.x / 8) | 0) + "," + ((c.z / 8) | 0); for (const [key, a] of this.canGrid) { const n = a.indexOf(c); if (n >= 0 && key !== k0) { a.splice(n, 1); let b = this.canGrid.get(k0); if (!b) this.canGrid.set(k0, b = []); b.push(c); break; } } }
    }
  }
  // loose sheets blown along by the wind, round you
  buildWind() {
    this.wind = Array.from({ length: this.low ? 4 : 8 }, () => ({ p: new THREE.Vector3(0, -99, 0), v: new THREE.Vector3(), a: 0, w: 0, life: 0, cell: [0, 1, 7, 5][(Math.random() * 4) | 0], flip: 0 }));
    const geo = new THREE.PlaneGeometry(0.3, 0.38), cell = new Float32Array(this.wind.length); this.wind.forEach((w, i) => { cell[i] = w.cell; });
    geo.setAttribute("aCell", new THREE.InstancedBufferAttribute(cell, 1));
    this.windMesh = new THREE.InstancedMesh(geo, atlasMaterial(this.atlas), this.wind.length); this.windMesh.frustumCulled = false; this.scene.add(this.windMesh); this.meshes.push(this.windMesh);
    this.windDir = new THREE.Vector2(0.8, 0.6).normalize();
  }
  stepWind(dt) {
    const P = this.player.pos, gust = 1.4 + Math.sin(this.t * 0.3) * 0.9 + Math.max(0, Math.sin(this.t * 1.7)) * 0.8;
    this.wind.forEach((w, i) => {
      if (w.life <= 0 || Math.hypot(w.p.x - P.x, w.p.z - P.z) > 40) {   // a new one, upwind, out of the way
        const a = Math.random() * 1.2 - 0.6, d = 16 + Math.random() * 18, x = P.x - this.windDir.x * d + Math.cos(a) * 10, z = P.z - this.windDir.y * d + Math.sin(a) * 10;
        w.p.set(x, this.world.heightAt(x, z) + 0.02, z); w.v.set(0, 0, 0); w.life = 10 + Math.random() * 10; w.a = Math.random() * 6; w.w = 0; w.flip = 0;
      }
      w.life -= dt; const g = this.world.heightAt(w.p.x, w.p.z) + 0.02;
      // dragged by the gust, lifting off now and then, tumbling
      const lift = Math.max(0, Math.sin(this.t * 2.3 + i * 1.7)) * gust * 0.9;
      w.v.x += (this.windDir.x * gust * 1.6 - w.v.x) * dt * 1.5; w.v.z += (this.windDir.y * gust * 1.6 - w.v.z) * dt * 1.5; w.v.y += (lift - 4.5) * dt;
      w.p.addScaledVector(w.v, dt); if (w.p.y < g) { w.p.y = g; w.v.y = 0; w.v.x *= 0.8; w.v.z *= 0.8; }
      const q = { x: w.p.x, z: w.p.z }; this.world.grid.resolve(q, 0.15, w.p.y, 0.3); w.p.x = q.x; w.p.z = q.z;
      const air = w.p.y - g; w.flip += (air > 0.05 ? 8 : 1.5) * Math.hypot(w.v.x, w.v.z) * dt; w.a += Math.sin(this.t + i) * dt;
      _m.compose(w.p, _q.setFromEuler(_e.set(-Math.PI / 2 + Math.sin(w.flip) * Math.min(1.4, air * 4 + 0.05), w.a, Math.cos(w.flip * 0.7) * Math.min(1, air * 3), "YXZ")), _s.set(1, 1, 1));
      this.windMesh.setMatrixAt(i, _m);
    });
    this.windMesh.instanceMatrix.needsUpdate = true;
  }

  /* ---- people sleeping rough ---- */
  findSpots() {
    const W = this.world, out = [], R = seeded(77);
    for (const e of W.entrances || []) {
      const d = W.districtAt(e.x, e.z); if (!["port", "downtown", "midtown", "tideline"].includes(d)) continue; if (R() > (d === "port" || d === "downtown" ? 0.45 : 0.25)) continue;
      // (an entrance's yaw looks into the building: out is the other way)
      const nx = -Math.sin(e.yaw), nz = -Math.cos(e.yaw), tx = nz, tz = -nx, side = R() < 0.5 ? 1 : -1;
      const x = e.x + nx * 0.62 + tx * side * 1.9, z = e.z + nz * 0.62 + tz * side * 1.9;
      const q = { x, z }; W.grid.resolve(q, 0.3, 0.2, 1.4); if (Math.hypot(q.x - x, q.z - z) > 0.25) continue;
      out.push({ x, z, yaw: e.yaw + Math.PI, kind: ["cup", "sit", "sleep", "sign", "cup", "sit"][(R() * 6) | 0], cart: R() < 0.35, pd: null });
    }
    return out;
  }
  // Cached camp textures & materials (prevents canvas/GPU churn on camp respawn)
  campAssets() {
    if (this._campAssets) return this._campAssets;
    const mats = {
      board: pxMat(cardboardTex()),
      blankets: [["#3a4a6a", "#1a2438"], ["#6a3a3a", "#2a1818"], ["#4a5a3a", "#24301c"]].map((p) => pxMat(blanketTex(...p))),
      bag: pxMat(clothTex("#2a2a30", "#141418")),
      cup: pxMat(cupTex()),
      bottle: pxMat(bottleTex()),
      sign: pxMat(signTex()),
      wire: pxMat(wireTex()),
      cartBags: ["#141416", "#24345a", "#5a4030"].map((col) => pxMat(clothTex(col, "#0c0c0e")))
    };
    const geos = {
      board: new THREE.BoxGeometry(0.9, 0.025, 1.35),
      blanket: new THREE.BoxGeometry(0.72, 0.06, 0.78),
      bag: new THREE.BoxGeometry(0.32, 0.28, 0.24),
      cup: new THREE.CylinderGeometry(0.05, 0.04, 0.12, 6),
      bottle: new THREE.CylinderGeometry(0.035, 0.04, 0.2, 6),
      sign: new THREE.BoxGeometry(0.46, 0.26, 0.02),
      cartBag: new THREE.BoxGeometry(0.28, 0.22, 0.22)
    };
    return (this._campAssets = { mats, geos });
  }
  // the camp, in the PS1 look: pixel textures on flat shapes. The person is a normal pedestrian.
  spotProps(sp) {
    const g = new THREE.Group();
    const { mats, geos } = this.campAssets();
    const blanket = mats.blankets[(Math.random() * mats.blankets.length) | 0];
    const add = (mesh, x, y, z, shared = true) => { mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; if (shared) mesh.userData.shared = true; g.add(mesh); return mesh; };
    add(new THREE.Mesh(geos.board, mats.board), 0, 0.012, 0.25);
    const bl = add(new THREE.Mesh(geos.blanket, blanket), 0.02, 0.06, 0.5); bl.rotation.y = 0.12; g.userData.blanket = bl;
    const bag = add(new THREE.Mesh(geos.bag, mats.bag), 0.58, 0.16, -0.08); bag.rotation.y = 0.4; bag.rotation.z = 0.08;
    if (sp.kind === "cup") g.userData.cup = add(new THREE.Mesh(geos.cup, mats.cup), -0.32, 0.07, 0.78);
    if (sp.kind !== "sign" && Math.random() < 0.55) g.userData.bottle = add(new THREE.Mesh(geos.bottle, mats.bottle), 0.28, 0.11, 0.15);
    if (sp.kind === "sign") g.userData.sign = add(new THREE.Mesh(geos.sign, mats.sign), 0.05, 0.72, 0.42);
    if (sp.cart) {
      const c = new THREE.Group();
      const piece = (w, h, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats.wire); m.position.set(x, y, z); m.userData.sharedMat = true; c.add(m); };
      for (const row of [[0.55, 0.02, 0.8, 0, 0.5, 0], [0.02, 0.4, 0.8, 0.27, 0.7, 0], [0.02, 0.4, 0.8, -0.27, 0.7, 0], [0.55, 0.4, 0.02, 0, 0.7, 0.4], [0.55, 0.4, 0.02, 0, 0.7, -0.4], [0.5, 0.03, 0.03, 0, 1.0, -0.52], [0.02, 0.5, 0.02, 0.22, 0.25, 0.32], [0.02, 0.5, 0.02, -0.22, 0.25, 0.32], [0.02, 0.5, 0.02, 0.22, 0.25, -0.32], [0.02, 0.5, 0.02, -0.22, 0.25, -0.32]]) piece(...row);
      mats.cartBags.forEach((bm, k) => { const b = new THREE.Mesh(geos.cartBag, bm); b.position.set((k - 1) * 0.16, 0.68 + k * 0.04, (k - 1) * 0.08); b.rotation.y = k; b.userData.shared = true; c.add(b); });
      c.position.set(-0.95, 0, 0.2); c.rotation.y = 0.5; g.add(c);
    }
    return g;
  }
  async makePeople() { if (!this.peds || !this.peds.makeHomeless) return; for (let i = 0; i < (this.low ? 2 : 4); i++) { try { this.homeless.push({ pd: await this.peds.makeHomeless(), spot: null, props: null, gifted: false }); } catch (e) { break; } await new Promise((r) => setTimeout(r)); } }
  disposeGroup(grp) {
    if (!grp) return;
    this.scene.remove(grp);
    grp.traverse((m) => {
      if (m.userData && m.userData.shared) return;
      if (m.geometry) m.geometry.dispose();
      if (m.userData && m.userData.sharedMat) return;
      const ms = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
      for (const mt of ms) if (mt) { if (mt.map) mt.map.dispose(); mt.dispose(); }
    });
  }
  stepHomeless(dt) {
    const P = this.player.pos;
    const driving = !!(this.vehicles && this.vehicles.driving);
    // camps come and go out of sight, like everyone else
    const reach = this.peds.reach, seen = (q) => this.peds.sight.sees(q.x, q.z, reach);
    const gone = (q) => { const d = Math.hypot(q.x - P.x, q.z - P.z); return d > reach + 20 || (d > 110 && !seen(q)); };
    for (const h of this.homeless) {
      const pd = h.pd;
      const grounded = pd.dead || pd.down > 0 || pd.rag;
      // up and gone, or on the ground: the camp stays until you're well away, and the spot can be used again
      if (pd.out || grounded) {
        if (h.spot) { h.spot.pd = null; h.left = h.props; h.props = null; h.spot = null; }
        if (h.left && gone(h.left.position)) { this.disposeGroup(h.left); h.left = null; }
        continue;
      }
      if (h.spot && gone(h.spot)) { h.spot.pd = null; this.disposeGroup(h.props); h.props = null; h.spot = null; pd.h.group.visible = false; }
      if (!h.spot) {
        const free = this.spots.filter((s) => !s.pd && Math.hypot(s.x - P.x, s.z - P.z) > 35 && Math.hypot(s.x - P.x, s.z - P.z) < 95 && !seen(s));
        if (!free.length) continue; const s = free[(Math.random() * free.length) | 0];
        if (h.left) { this.disposeGroup(h.left); h.left = null; }
        h.spot = s; s.pd = pd; h.up = 0; h.gifted = false;
        h.props = this.spotProps(s); h.props.position.set(s.x, this.world.heightAt(s.x, s.z), s.z); h.props.rotation.y = s.yaw; this.scene.add(h.props);
        pd.rise = null; pd.dead = false; pd.hp = 100; pd.fear = null; pd.free = null; pd.anger = 0; pd.down = 0; pd.rag = null; pd.w = null;
        pd.ko = null; pd.incap = false; pd.limp = null; pd.armHurt = 0; pd.calling = null; pd.hands = 0; pd.gp = null;
        pd.defuseTries = 0; pd.talked = 0; if (pd.baseSpeed) pd.speed = pd.baseSpeed;
        h.t = Math.random() * 20; h.posed = false;
      }
      const s = h.spot, g = pd.h.group, d = Math.hypot(s.x - P.x, s.z - P.z); g.visible = d < reach;
      if (!g.visible || (d > 80 && h.posed)) continue;
      h.posed = true;
      const waking = !!(pd.fear || pd.free);
      if (waking) h.up = Math.min(1.15, (h.up || 0) + dt); else h.up = 0;
      h.t += dt; this.poseSitter(pd, s, h, dt, d);
      if (h.props && h.props.userData.blanket) h.props.userData.blanket.rotation.x = Math.sin(h.t * 1.4) * 0.04;
      if (h.props && h.props.userData.cup) h.props.userData.cup.rotation.z = Math.sin(h.t * (d < 6 ? 9 : 1.5)) * (d < 6 ? 0.08 : 0.02);
      if (d < 4.2 && !waking && !driving && !h.gifted && (this.begT -= dt) <= 0 && s.kind !== "sleep") { this.begT = 14 + Math.random() * 10; this.say(pick(L.beg), pd, "calm"); }
    }
  }
  givePrompt(h) {
    const el = this.giveEl; if (!el) return;
    if (!h || !h.spot) { if (this.givePOn) { el.classList.remove("on"); this.givePOn = false; } return; }
    _p.set(h.spot.x, this.world.heightAt(h.spot.x, h.spot.z) + 1.25, h.spot.z); _p.project(this.rig.cam);
    if (_p.z > 1) { if (this.givePOn) { el.classList.remove("on"); this.givePOn = false; } return; }
    el.style.transform = `translate(${((_p.x + 1) / 2 * innerWidth).toFixed(0)}px, ${((1 - _p.y) / 2 * innerHeight).toFixed(0)}px)`;
    if (!this.givePOn) { el.classList.add("on"); this.givePOn = true; }
  }
  stepCharity(input, canGive) {
    if (!canGive || !this.hud || (this.hud.cash || 0) < 5) { this.givePrompt(null); return false; }
    const P = this.player.pos;
    let best = null, bd = 2.6;
    for (const h of this.homeless) {
      const pd = h.pd;
      if (!h.spot || h.gifted || h.spot.kind === "sleep" || pd.dead || pd.out || pd.down > 0 || pd.fear || pd.free) continue;
      const d = Math.hypot(h.spot.x - P.x, h.spot.z - P.z);
      if (d < bd) { bd = d; best = h; }
    }
    this.givePrompt(best);
    if (best && input && input.hit && input.hit("KeyE")) {
      best.gifted = true;
      this.hud.addCash(-5);
      if (this.sfx && this.sfx.cash) this.sfx.cash();
      if (this.mental && this.mental.recordCharity) this.mental.recordCharity();
      if (this.peds && this.peds.rememberFriendly) this.peds.rememberFriendly(best.pd, 180);
      this.gest = { kind: "greet", t: 0 };
      const tips = [
        "Bless you, sweetheart. Watch out by Pier 9 after midnight—MKPD runs extra patrols.",
        "Thank you, genuinely. Heard Keys Federal keeps a spare keycard in the back office.",
        "You're one of the good ones, lady. Stay safe out there tonight.",
        "God bless you. Hot meal tonight, thanks to you."
      ];
      this.say(pick(tips), best.pd, "calm");
      if (this.hud.tip) this.hud.tip("Gave $5. Composure steadied.", 2400);
      this.givePrompt(null);
      return true;
    }
    return false;
  }
  // on the cardboard, then — if something's happened — up onto their feet over about a second. After that the crowd clips run and fight.
  poseSitter(pd, s, h, dt, dist) {
    const g = pd.h.group, B = Body.of(g); if (!B || !B.ok) return;
    const k = Math.min(1, (h.up || 0) / 1.05);
    if (k >= 1) { pd.rise = 0; return; }
    for (const name in pd.act) pd.act[name].setEffectiveWeight(name === "idle" ? 1 : 0); pd.mixer.update(dist < 30 ? dt : 0);
    B.reset();
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw), rx = -fz, rz = fx, y0 = this.world.heightAt(s.x, s.z);
    g.position.set(s.x + fx * 0.55, y0, s.z + fz * 0.55); g.rotation.set(0, s.yaw, 0); g.updateMatrixWorld(true);
    const setW = (out, f, r, y) => out.set(s.x + fx * f + rx * r, y0 + y, s.z + fz * f + rz * r);
    const sleep = s.kind === "sleep", breathe = Math.sin(h.t * (sleep ? 0.9 : 1.6)) * 0.01 * (1 - k);
    const stand = B.root0 ? B.root0.y : 0.92, knees = (sleep ? 0.75 : 0.5) * (1 - k) + 0.08 * k, P = this.player.pos;
    const o = _sitPose;
    setW(o.hip, 0.18 * (1 - k), 0, (0.14 + breathe) * (1 - k) + stand * k);
    o.lean = (sleep ? 0.45 : -0.35) * (1 - k) + breathe;
    o.keepHead = sleep ? -0.3 : 0.8;
    setW(o.feet.L, knees, -0.16, 0.04);
    setW(o.feet.R, knees + (sleep ? 0.05 : 0) * (1 - k), 0.16, 0.04);
    o.knee.set(fx * 0.6, 1, fz * 0.6);
    if (sleep) setW(o.hands.L, 0.4, -0.1, 0.28);
    else setW(o.hands.L, 0.5, -0.18, 0.46);
    setW(o.hands.R, 0.5, 0.18, 0.46);
    o.handW.L = 1 - k; o.handW.R = 1 - k;
    if (s.kind === "cup") { const shake = dist < 6 ? Math.sin(h.t * 9) * 0.015 : 0; setW(o.hands.R, 0.72, 0.25, 0.32 + shake); }
    if (s.kind === "sign" && h.props && h.props.userData.sign) {
      h.props.userData.sign.getWorldPosition(_p2);
      o.hands.L.set(_p2.x - rx * 0.16, _p2.y - 0.04, _p2.z - rz * 0.16);
      o.hands.R.set(_p2.x + rx * 0.16, _p2.y - 0.04, _p2.z + rz * 0.16);
    }
    o.look = (!sleep && dist < 9 && k < 0.45) ? _v4.set(P.x, P.y + 1.5, P.z) : null;
    o.grip = 0.55 * (1 - k); B.place(o);
    if (sleep && k < 0.4) B.turn("head", _ZAX, 0.3);
  }

  /* ---- cats: friendly, dynamic, pettable ---- */
  catPrompt(c) {
    const el = this.catEl; if (!el) return;
    if (!c) { if (this.catPOn) { el.classList.remove("on"); this.catPOn = false; } return; }
    _p.set(c.x, c.y + 0.56, c.z); _p.project(this.rig.cam);
    if (_p.z > 1) { if (this.catPOn) { el.classList.remove("on"); this.catPOn = false; } return; }
    el.style.transform = `translate(${((_p.x + 1) / 2 * innerWidth).toFixed(0)}px, ${((1 - _p.y) / 2 * innerHeight).toFixed(0)}px)`;
    if (!this.catPOn) { el.classList.add("on"); this.catPOn = true; }
  }
  stepCats(dt, input, canPet) {
    if (!this.cat) return false;
    const P = this.player.pos, V = this.vehicles, W = this.world;
    const onFoot = !(V && V.driving);
    const pSpd = this.player.speed || 0;
    const gunAimed = !!(this.armed && this.armed());
    const inWater = (x, z) => !!(W.waterAt && W.waterAt(x, z) > W.heightAt(x, z) - 0.05);
    const pickWalkTarget = (c) => {
      for (let tries = 0; tries < 5; tries++) {
        const a = Math.random() * 6.28, r = 2.5 + Math.random() * 4.5;
        const tx = c.x + Math.cos(a) * r, tz = c.z + Math.sin(a) * r;
        if (!inWater(tx, tz)) return { x: tx, z: tz };
      }
      return { x: c.x, z: c.z };
    };
    let nearCat = null, nearD = 2.15;
    for (const c of this.cats) {
      // spawn on pavements near bins/benches around the player (never in water)
      if (c.mode === "none" || (Math.hypot(c.x - P.x, c.z - P.z) > 95 && c.mode !== "dead") || (c.mode === "dead" && Math.hypot(c.x - P.x, c.z - P.z) > 60)) {
        const near = this.bins.filter((b) => { const d = Math.hypot(b.x - P.x, b.z - P.z); return d > 14 && d < 65; });
        if (!near.length) { c.mesh.visible = false; c.mode = "none"; continue; }
        const b = near[(Math.random() * near.length) | 0], a = Math.random() * 6.28, x = b.x + Math.cos(a) * 1.3, z = b.z + Math.sin(a) * 1.3;
        if (inWater(x, z) || this.cats.some((o) => o !== c && o.mode !== "none" && Math.hypot(o.x - x, o.z - z) < 4)) { c.mesh.visible = false; c.mode = "none"; continue; }
        c.x = x; c.z = z; c.a = Math.random() * 6.28; c.mode = Math.random() < 0.45 ? "sit" : Math.random() < 0.5 ? "nap" : "walk";
        c.t = 4 + Math.random() * 8; c.v = 0; c.flyV = null; c.spin = 0; c.friendT = 0; c.playT = 0; c.playTarget = null;
        c.turnDir = Math.random() < 0.5 ? 1 : -1; c.stuckT = 0;
        c.mesh.visible = true;
        c.mesh.scale.setScalar(c.size);
      }
      if (c.mode === "dead") { this.drawCat(c, dt, P); continue; }
      const dx = P.x - c.x, dz = P.z - c.z, dp = Math.hypot(dx, dz);
      c.friendT = Math.max(0, c.friendT - dt);
      c.meowCd = Math.max(0, c.meowCd - dt);
      if (c.playT > 0) c.playT = Math.max(0, c.playT - dt);
      // in the air (a car hit it)
      if (c.flyV) {
        c.flyV.y -= 9.8 * dt; c.x += c.flyV.x * dt; c.z += c.flyV.z * dt; c.y += c.flyV.y * dt; c.spin += c.spinV * dt;
        const g = W.heightAt(c.x, c.z);
        if (c.y <= g) { c.y = g; if (c.lethal) { c.mode = "dead"; c.flyV = null; c.spin = Math.PI / 2; } else { c.flyV = null; c.spin = 0; c.mode = "flee"; c.t = 3; c.a = Math.atan2(c.x - (c.fromX ?? P.x), c.z - (c.fromZ ?? P.z)); } }
        this.drawCat(c, dt, P); continue;
      }
      // cars: dodge oncoming cars, or get hit
      if (V) for (const car of V.all()) {
        if (car.hidden || Math.abs(car.x - c.x) > 4 || Math.abs(car.z - c.z) > 4) continue;
        const sp = Math.hypot(car.vx || 0, car.vz || 0); if (sp < 2) continue;
        if (V.touching(car, c.x, c.z, 0.1)) { c.flyV = new THREE.Vector3(car.vx * 0.8 + (Math.random() - 0.5) * 2, 2 + sp * 0.25, car.vz * 0.8 + (Math.random() - 0.5) * 2); c.spinV = (Math.random() < 0.5 ? -1 : 1) * (6 + sp); c.spin = 0; c.lethal = sp > 9; c.fromX = car.x; c.fromZ = car.z; if (this.sfx.impact) this.sfx.impact("flesh", dp, 0); break; }
        const ah = (c.x - car.x) * car.vx + (c.z - car.z) * car.vz;
        if (ah > 0 && ah / sp < 8 && c.mode !== "flee") { c.mode = "flee"; c.t = 2.5; c.a = Math.atan2(c.x - car.x, c.z - car.z) + (Math.random() - 0.5); }
      }
      if (c.flyV) { this.drawCat(c, dt, P); continue; }

      // Sprint-startle & aimed-gun fear: sprinting directly at a cat or pointing a gun spooks it
      if (onFoot && c.mode !== "flee") {
        const runningAt = dp < 3.4 && pSpd > 4.6 && ((this.player.vel.x * (c.x - P.x) + this.player.vel.z * (c.z - P.z)) > 0);
        if (runningAt || (gunAimed && dp < 5.5)) {
          c.mode = "flee"; c.t = 3.2; c.friendT = 0; c.playT = 0;
          c.a = Math.atan2(c.x - P.x, c.z - P.z) + (Math.random() - 0.5) * 0.6;
        }
      }

      // Friendly behavior: calm cats wake up, weave around your ankles, or trot over curiously; occasionally play-chase other cats
      if (onFoot && c.mode !== "flee" && c.mode !== "pet") {
        if (dp < 2.2 && c.mode === "nap") { c.mode = "stretch"; c.t = 1.6; }
        else if (c.friendT > 0 && dp < 2.3 && dp > 0.65 && pSpd < 2.2 && c.mode !== "weave") {
          c.mode = "weave"; c.t = 4.2; c.weaveDir = Math.random() < 0.5 ? 1 : -1;
        } else if (dp > 1.3 && dp < 5.2 && (c.friendT > 0 || (c.mode === "sit" && c.t < 5 && pSpd < 4.2))) {
          if (c.mode !== "approach" && c.mode !== "weave") {
            c.mode = "approach"; c.t = 5.5;
            if (c.meowCd <= 0 && dp < 4.5) { catSound("meow", this.sfx.ctx); c.meowCd = 9 + Math.random() * 6; }
          }
        }
      }
      if (c.mode === "walk" && c.playT <= 0 && dp < 35) {
        for (const o of this.cats) {
          if (o === c || o.mode === "none" || o.mode === "dead" || o.mode === "flee" || o.mode === "pet") continue;
          const cd = Math.hypot(o.x - c.x, o.z - c.z);
          if (cd > 1.1 && cd < 3.8 && Math.random() < 0.008) {
            c.mode = "play"; c.playT = 3.2; c.t = 3.2; c.playTarget = o;
            break;
          }
        }
      }

      c.t -= dt;
      let want = 0;
      if (c.mode === "flee") {
        want = 5.8;
        if (c.t <= 0) { c.mode = "sit"; c.t = 4 + Math.random() * 6; }
      } else if (c.mode === "pet") {
        want = 0;
        // gently turn side-on / toward the player so it leans into your hand
        const toP = Math.atan2(dx, dz);
        c.a += ang(toP - c.a) * Math.min(1, dt * 4);
        if (c.t <= 0 || dp > 2.8) { c.mode = "sit"; c.t = 6 + Math.random() * 6; c.friendT = 22; }
      } else if (c.mode === "weave") {
        // affectionate ankle-weaving arc around the player
        const toP = Math.atan2(dx, dz);
        const tangent = toP + (c.weaveDir || 1) * (dp < 1.0 ? 1.85 : 1.15);
        c.a += ang(tangent - c.a) * Math.min(1, dt * 5.2);
        want = 0.92;
        if (c.t <= 0 || dp > 3.2 || pSpd > 2.8) { c.mode = "sit"; c.t = 5 + Math.random() * 6; }
      } else if (c.mode === "play") {
        const pt = c.playTarget;
        if (!pt || pt.mode === "none" || pt.mode === "dead" || c.t <= 0) {
          c.mode = "sit"; c.t = 4 + Math.random() * 5; c.playTarget = null;
        } else {
          const px = pt.x - c.x, pz = pt.z - c.z, pd2 = Math.hypot(px, pz);
          c.a += ang(Math.atan2(px, pz) - c.a) * Math.min(1, dt * 6);
          want = pd2 > 0.9 ? 2.6 : 0.4;
        }
      } else if (c.mode === "approach") {
        const toP = Math.atan2(dx, dz);
        c.a += ang(toP - c.a) * Math.min(1, dt * 4.5);
        if (dp > 1.05 && dp < 7.5 && onFoot) {
          want = dp > 2.4 ? 1.35 : 0.72;
        } else {
          c.mode = "sit"; c.t = 6 + Math.random() * 6;
        }
        if (c.t <= 0) { c.mode = "sit"; c.t = 5 + Math.random() * 6; }
      } else if (c.mode === "walk") {
        want = 0.78;
        if (c.tgt) {
          const tx = c.tgt.x - c.x, tz = c.tgt.z - c.z;
          c.a += ang(Math.atan2(tx, tz) - c.a) * Math.min(1, dt * 3.2);
          if (Math.hypot(tx, tz) < 0.35) c.t = 0;
        }
        if (c.t <= 0) {
          const r = Math.random();
          c.mode = r < 0.42 ? "sit" : r < 0.72 ? "groom" : r < 0.88 ? "nap" : "stretch";
          c.t = c.mode === "stretch" ? 1.8 : 4 + Math.random() * 9;
        }
      } else if (c.mode === "stretch") {
        if (c.t <= 0) { c.mode = "walk"; c.t = 4 + Math.random() * 6; c.tgt = pickWalkTarget(c); }
      } else if (c.mode === "sit" || c.mode === "groom" || c.mode === "nap") {
        if (dp < 3.2 && c.mode === "sit") c.a += ang(Math.atan2(dx, dz) - c.a) * Math.min(1, dt * 1.8);
        if (c.t <= 0) {
          if (c.mode === "nap") { c.mode = "stretch"; c.t = 1.8; }
          else { c.mode = "walk"; c.t = 4 + Math.random() * 6; c.tgt = pickWalkTarget(c); }
        }
      }

      c.v += (want - c.v) * Math.min(1, dt * (want > c.v ? 6 : 5));
      if (c.v > 0.01) {
        const nx = c.x + Math.sin(c.a) * c.v * dt, nz = c.z + Math.cos(c.a) * c.v * dt;
        if (inWater(nx, nz)) {
          // Turn away from shoreline instead of wading into water
          c.a += (c.turnDir || 1) * 2.4 * dt * 2;
          c.tgt = null;
        } else {
          const q = { x: nx, z: nz };
          W.grid.resolve(q, 0.18, W.heightAt(c.x, c.z) + 0.1, 0.4);
          if (Math.hypot(q.x - c.x, q.z - c.z) < c.v * dt * 0.4) {
            c.stuckT = (c.stuckT || 0) + dt;
            if (c.stuckT > 1.2) { c.turnDir = -(c.turnDir || 1); c.stuckT = 0; }
            c.a += (c.turnDir || 1) * 3.8 * dt;
          } else {
            c.stuckT = 0;
          }
          c.x = q.x; c.z = q.z;
        }
      }
      c.y = W.heightAt(c.x, c.z);
      this.drawCat(c, dt, P, dp);

      if (canPet && c.mode !== "flee" && c.mode !== "pet" && dp < nearD) { nearD = dp; nearCat = c; }
    }

    // handle active petting sequence & floating [E] Pet cat prompt
    if (this.petting) {
      this.petting.t += dt;
      const pc = this.petting.cat;
      if (!canPet || !pc || pc.mode !== "pet" || this.petting.t > 2.2) {
        this.petting = null;
        if (!this.lock) this.player.aimYaw = null;
      } else {
        this.player.aimYaw = Math.atan2(pc.x - P.x, pc.z - P.z);
        this.catPrompt(null);
        return true;
      }
    }

    if (canPet && nearCat && !this.lock) {
      this.catPrompt(nearCat);
      if (input && input.hit && input.hit("KeyE")) {
        nearCat.mode = "pet"; nearCat.t = 2.3; nearCat.v = 0; nearCat.friendT = 25;
        this.petting = { cat: nearCat, t: 0 };
        this.gest = { kind: "pet", cat: nearCat, t: 0 };
        this.player.aimYaw = Math.atan2(nearCat.x - P.x, nearCat.z - P.z);
        catSound("meow", this.sfx.ctx);
        this.after(0.24, () => catSound("purr", this.sfx.ctx));
        if (!this.petTipped && this.hud && this.hud.tip) {
          this.petTipped = true;
          this.hud.tip("You pet the cat. It purrs happily.", 2600);
        }
        this.catPrompt(null);
        return true;
      }
    } else {
      this.catPrompt(null);
    }
    return false;
  }

  // articulated feline animation with distance LOD: skips micro facial/ear updates >22m and bone poses >50m
  drawCat(c, dt, P, dpHint) {
    const R = c.rig, m = c.mesh;
    const dead = c.mode === "dead";
    const dp = dpHint != null ? dpHint : (P ? Math.hypot(P.x - c.x, P.z - c.z) : 99);
    m.position.set(c.x, c.y + (c.flyV ? 0.05 : 0), c.z);
    m.rotation.set(0, c.a, dead ? Math.PI / 2 : c.spin || 0, "YXZ");
    if (dp > 50) return;

    c.ph += dt * (c.v > 2.2 ? 15 : 5.5 + c.v * 7.2);
    const run = Math.min(1, Math.max(0, (c.v - 1.8) / 3.2));
    const walk = Math.min(1, c.v / 0.45);
    const wantSit = (c.mode === "sit" || c.mode === "groom") ? 1 : 0;
    const wantNap = c.mode === "nap" ? 1 : 0;
    const wantStretch = c.mode === "stretch" ? 1 : 0;
    const wantPet = c.mode === "pet" ? 1 : 0;
    const ease = Math.min(1, dt * 6);
    c.sitK += (wantSit - c.sitK) * ease;
    c.napK += (wantNap - c.napK) * Math.min(1, dt * 4);
    c.stretchK += (wantStretch - c.stretchK) * ease;
    c.petK += (wantPet - c.petK) * Math.min(1, dt * 7);

    const sk = c.sitK, nk = c.napK, stk = c.stretchK, pk = c.petK;
    const t = this.t;

    // body posture (base standing height 0.24)
    const breathe = Math.sin(t * (nk > 0.5 ? 1.8 : 2.8) + c.ph * 0.1) * 0.004;
    const gallopY = run > 0.2 ? Math.abs(Math.sin(c.ph)) * 0.055 * run : 0;
    const petArch = pk * (0.032 + Math.sin(t * 7.5) * 0.01);
    R.body.position.y = 0.24 - sk * 0.035 - nk * 0.12 - stk * 0.025 + petArch + gallopY + breathe;
    R.body.rotation.x = -0.52 * sk + 0.34 * stk - 0.1 * pk + Math.sin(c.ph) * 0.14 * run;
    R.body.rotation.z = Math.sin(c.ph) * 0.05 * walk * (1 - sk - nk) + pk * Math.sin(t * 5) * 0.08;

    // 4 articulated two-segment legs
    const setLeg = (leg, hipX, lowX) => { leg.hip.rotation.x = hipX; leg.low.rotation.x = lowX; };
    const flPh = c.ph, frPh = c.ph + (run > 0.4 ? 0.55 : Math.PI);
    const blPh = c.ph + (run > 0.4 ? Math.PI : Math.PI * 0.5), brPh = c.ph + (run > 0.4 ? Math.PI + 0.55 : Math.PI * 1.5);
    const gaitScale = (1 - sk) * (1 - nk) * (1 - stk);
    const sAmp = (0.48 * walk + 0.35 * run) * gaitScale;
    const lAmp = (0.42 * walk + 0.38 * run) * gaitScale;
    let flH = Math.sin(flPh) * sAmp, flL = -Math.max(0, Math.cos(flPh)) * lAmp;
    let frH = Math.sin(frPh) * sAmp, frL = -Math.max(0, Math.cos(frPh)) * lAmp;
    let blH = Math.sin(blPh) * sAmp, blL = Math.max(0, Math.cos(blPh)) * lAmp * 0.9;
    let brH = Math.sin(brPh) * sAmp, brL = Math.max(0, Math.cos(brPh)) * lAmp * 0.9;

    // sitting: front legs straight under chest, back legs tucked
    flH += 0.5 * sk; frH += 0.5 * sk;
    blH += -0.95 * sk; blL += 1.65 * sk; brH += -0.95 * sk; brL += 1.65 * sk;
    // loaf/nap: all four legs tucked underneath
    flH += 1.2 * nk; flL += -1.9 * nk; frH += 1.2 * nk; frL += -1.9 * nk;
    blH += -1.1 * nk; blL += 1.9 * nk; brH += -1.1 * nk; brL += 1.9 * nk;
    // stretch: front paws reached far forward, haunches high
    flH += -0.85 * stk; flL += 0.25 * stk; frH += -0.85 * stk; frL += 0.25 * stk;
    blH += 0.2 * stk; brH += 0.2 * stk;
    // grooming: lift right front paw to face
    if (c.mode === "groom") {
      frH = -0.9 + Math.sin(t * 7) * 0.14; frL = -0.85 + Math.sin(t * 7) * 0.18;
    }
    setLeg(R.legFL, flH, flL); setLeg(R.legFR, frH, frL);
    setLeg(R.legBL, blH, blL); setLeg(R.legBR, brH, brL);

    if (dp <= 22) {
      // head look-at player when nearby, or nuzzling when petted, or bobbing when grooming
      let wantHY = 0, wantHP = 0;
      if (c.mode === "groom") {
        wantHP = 0.42 + Math.sin(t * 7) * 0.14; wantHY = -0.25;
      } else if (c.mode === "pet") {
        wantHP = -0.35 + Math.sin(t * 8) * 0.12; wantHY = Math.sin(t * 4.5) * 0.22;
      } else if (c.mode === "nap") {
        wantHP = 0.25; wantHY = 0.48;
      } else if (dp < 6.5 && c.mode !== "flee" && !dead) {
        const rel = ang(Math.atan2(P.x - c.x, P.z - c.z) - c.a);
        wantHY = THREE.MathUtils.clamp(rel, -0.85, 0.85);
        wantHP = -THREE.MathUtils.clamp(Math.atan2(1.15, Math.max(0.6, dp)), 0.08, 0.55);
      }
      c.headYaw += (wantHY - c.headYaw) * Math.min(1, dt * 6);
      c.headPitch += (wantHP - c.headPitch) * Math.min(1, dt * 6);
      R.neck.rotation.x = 0.48 * sk - 0.3 * stk + Math.sin(c.ph * 2) * 0.04 * walk;
      R.head.rotation.y = c.headYaw;
      R.head.rotation.x = c.headPitch;
      R.head.rotation.z = pk * Math.sin(t * 5) * 0.2;

      // blinking & blissful squinting while petted or napping
      c.blinkT -= dt;
      let eyeY = 1;
      if (nk > 0.6 || pk > 0.5) eyeY = 0.16;
      else if (c.blinkT <= 0) { eyeY = 0.12; if (c.blinkT < -0.14) c.blinkT = 2.4 + Math.random() * 4.2; }
      R.eyes.scale.y = eyeY;

      // independent ear twitches
      c.earT -= dt;
      const tw = c.earT < 0 && c.earT > -0.15 ? Math.sin((c.earT / -0.15) * Math.PI) * 0.35 : 0;
      if (c.earT < -0.16) c.earT = 1.8 + Math.random() * 4.5;
      R.earL.rotation.x = tw + pk * -0.18;
      R.earR.rotation.x = pk * -0.18;
    }

    // 3-segment tail: happy upright ? hook when approaching/petted/friendly, smooth S-wave when walking, wrapped when napping
    const happy = (c.mode === "approach" || c.mode === "pet" || c.mode === "weave" || c.friendT > 0) ? 1 : 0;
    const tSw = Math.sin(t * (happy ? 5.5 : 2.4) + c.ph * 0.25);
    if (nk > 0.5) {
      R.tail0.rotation.set(-0.35, 0.75, 0); R.tail1.rotation.set(0, 0.85, 0); R.tail2.rotation.set(0, 0.7, 0);
    } else if (c.mode === "flee") {
      R.tail0.rotation.set(0.35, tSw * 0.25, 0); R.tail1.rotation.set(0.15, tSw * 0.3, 0); R.tail2.rotation.set(0.1, tSw * 0.3, 0);
    } else {
      const lift = happy ? 1.18 : (0.55 + 0.35 * walk + 0.45 * stk - 0.55 * sk);
      R.tail0.rotation.set(lift, tSw * (0.28 + 0.15 * walk), 0);
      R.tail1.rotation.set(happy ? 0.22 : 0.15, Math.sin(t * (happy ? 5.5 : 2.4) - 0.9) * 0.32, 0);
      R.tail2.rotation.set(happy ? -0.45 : 0.1, Math.sin(t * (happy ? 5.5 : 2.4) - 1.8) * (happy ? 0.38 : 0.28), 0);
    }
  }
  // gunfire or a bang: cats bolt, campers get up, and overhead birds flush sharply
  scare(x, z, r = 30) {
    for (const c of this.cats) if (c.mode !== "none" && c.mode !== "dead" && Math.hypot(c.x - x, c.z - z) < r) { c.mode = "flee"; c.t = 3 + Math.random() * 2; c.friendT = 0; c.a = Math.atan2(c.x - x, c.z - z) + (Math.random() - 0.5); }
    for (const h of this.homeless) {
      const pd = h.pd; if (!h.spot || pd.dead || pd.out || pd.down > 0 || pd.fear || pd.free) continue;
      const d = Math.hypot(h.spot.x - x, h.spot.z - z); if (d > r) continue;
      if (pd.brave > 0.78 && d < 7) this.peds.squareUp(pd); else pd.fear = { x, z, t: 12 };
    }
    if (this.birds) {
      const br = Math.max(r * 2.2, 65);
      for (const b of this.birds) {
        const bx = b.cx + Math.cos(b.ang) * b.rad, bz = b.cz + Math.sin(b.ang) * b.rad;
        if (Math.hypot(bx - x, bz - z) < br) b.flushT = 3.5 + Math.random() * 1.5;
      }
    }
  }

  /* ---- talking to people: hold Q while unarmed to lock on, E is positive (greet/defuse/interact), R is negative (taunt/heckle) ---- */
  // returns true while locked (E and R are taken)
  talk(dt, input, free) {
    this.cool = Math.max(0, this.cool - dt);
    const unarmed = this.unarmed ? this.unarmed() : !(this.armed && this.armed());
    const held = free && unarmed && input.down("KeyQ");
    if (!held) { if (this.lock) this.unlock(); return false; }
    const P = this.player.pos;
    if (this.lock && (!this.valid(this.lock) || Math.hypot(this.lock.h.group.position.x - P.x, this.lock.h.group.position.z - P.z) > 13)) this.unlock();
    if (!this.lock) { this.lock = this.target(); if (!this.lock) { this.prompt(null); return false; } }
    if (this.on) this.on("talk");
    const pd = this.lock, g = pd.h.group.position, yaw = Math.atan2(g.x - P.x, g.z - P.z);
    // the camera swings round behind you onto them; you turn to face them
    this.rig.yaw += ang(yaw + Math.PI - this.rig.yaw) * Math.min(1, dt * 6); this.rig.pitch += (0.12 - this.rig.pitch) * Math.min(1, dt * 4);
    this.player.talking = true;
    this.player.aimYaw = yaw;
    this.prompt(pd);
    if (this.cool <= 0) { if (input.hit("KeyE")) this.speak(pd, "greet"); else if (input.hit("KeyR")) this.speak(pd, "taunt"); }
    return true;
  }
  valid(pd) { return pd && !pd.dead && !pd.ko && !pd.incap && !(pd.down > 0) && !pd.inCar && !pd.stowedIn && pd.h.group.visible && !pd.cop && (!pd.npc || pd.indoors || !!pd.vendor); }
  canDefuse(pd) {
    if (!pd || pd.npc) return false;
    // Block gunpoint -> defuse honor-farming exploit while actively holding up or right after a mugging
    if (pd.gp && (pd.gp.mode === "hands" || pd.gp.mode === "grab" || pd.gp.mode === "shooter" || pd.gp.fromGunpoint)) return false;
    return !!(pd.calling || (pd.free && pd.free.mode === "fight") || (pd.anger || 0) > 0.6 || pd.fear || (!pd.gp && pd.hands > 0) || (pd.helpCallT || 0) > 0);
  }
  // whoever's nearest the middle of the view, within talking distance (zero-alloc)
  target() {
    const P = this.player.pos, cam = this.rig.cam;
    cam.getWorldDirection(_v); _v.y = 0;
    const fl = Math.hypot(_v.x, _v.z) || 1; const fx = _v.x / fl, fz = _v.z / fl;
    let best = null, bs = -Infinity;
    const man = this.encounters?.fountain?.man;
    if (man?.h.group.visible) {
      const pos = man.h.group.position, dx = pos.x-P.x, dz = pos.z-P.z, d = Math.hypot(dx,dz);
      if (d < 9 && (dx*fx+dz*fz)/d > .55) return man;
    }
    for (const pd of this.peds.peds) {
      if (!this.valid(pd)) continue; const g = pd.h.group.position, dx = g.x - P.x, dz = g.z - P.z, d = Math.hypot(dx, dz); if (d > 9 || d < 0.3) continue;
      const dot = (dx * fx + dz * fz) / d; if (dot < 0.55) continue; const sc = dot * 2 - d * 0.15; if (sc > bs) { bs = sc; best = pd; }
    }
    return best;
  }
  unlock() { this.lock = null; this.player.talking = false; this.player.aimYaw = null; this.prompt(null); }
  prompt(pd) {
    const el = this.el; if (!el) return;
    if (!pd) { if (this.pOn) { el.classList.remove("on"); this.pOn = false; } return; }
    const encLabel = pd.encounter && this.encounters && this.encounters.promptLabel ? this.encounters.promptLabel(pd) : null;
    const label = pd.vendor?.label || encLabel || (this.canDefuse(pd) ? "Defuse" : "Greet");
    if (this._pLabel !== label) {
      this._pLabel = label;
      const [primary, secondary] = el.querySelectorAll("span");
      primary.textContent = label;
      secondary.textContent = pd.vendor ? "Chat" : this.encounters?.alternateLabel(pd) || "Taunt";
    }
    _p.copy(pd.h.group.position); _p.y += 2.05; _p.project(this.rig.cam);
    el.style.transform = `translate(${((_p.x + 1) / 2 * innerWidth).toFixed(0)}px, ${((1 - _p.y) / 2 * innerHeight).toFixed(0)}px)`;
    if (!this.pOn) { el.classList.add("on"); this.pOn = true; }
  }
  // defuse an agitated, hostile, panicked, or witness pedestrian with mental-aura & scenario scaling
  defuse(pd) {
    this.cool = 2.2; this.gest = { kind: "defuse", t: 0 };
    const scenario = pd.calling ? "witness" : ((pd.free && pd.free.mode === "fight") || (pd.anger || 0) > 0.6) ? "fight" : "scared";
    const linePool = scenario === "witness" ? L.defuseWitness : scenario === "fight" ? L.defuseFight : L.defuseScared;
    this.say(pick(linePool), null, "calm");
    const armed = !!(this.armed && this.armed());
    const aura = this.mental && this.mental.getSocialAura ? this.mental.getSocialAura() : 0;
    const tries = (pd.defuseTries || 0) + 1; pd.defuseTries = tries;
    let chance = scenario === "witness" ? (armed ? 0.24 : 0.48)
      : scenario === "fight" ? (armed ? 0.26 : 0.52) - Math.min(0.22, Math.max(0, (pd.anger || 0) - 1) * 0.1)
      : (armed ? 0.3 : 0.62);
    chance += aura * 0.14;
    if (tries >= 2) chance += 0.22;
    chance = Math.max(0.12, Math.min(0.88, chance));
    this.after(0.7, () => {
      if (!this.valid(pd)) return;
      const roll = Math.random();
      if (roll < chance) {
        if (this.peds.defuseLeave) this.peds.defuseLeave(pd, this.player.pos.x, this.player.pos.z);
        this.peds.react(pd, "agree", 1.2);
        const okPool = scenario === "witness" ? L.defuseOkWitness : scenario === "fight" ? L.defuseOkFight : L.defuseOkScared;
        this.say(pick(okPool), pd, "calm");
        if (this.on) this.on("defuse", pd);
      } else if (tries === 1 && roll < chance + 0.28) {
        pd.anger = Math.max(0.7, (pd.anger || 0) - 1.1);
        this.peds.react(pd, "headShake", 1.5);
        this.say(pick(L.defusePartial), pd, scenario === "scared" ? "scared" : "angry");
      } else {
        this.peds.react(pd, "headShake", 1.4);
        this.say(pick(L.defuseFail), pd, scenario === "scared" ? "scared" : "angry");
      }
    });
  }
  // you say it; they answer (sim-time delayed, aware of encounters, mental aura, memory, and indoor safety)
  speak(pd, kind) {
    if (pd.vendor) {
      this.cool = 2.5;
      this.market.reply(pd,kind);
      return;
    }
    const scene = this.encounters?.cur;
    if (scene?.pd === pd && (scene.E.choices || scene.guess || scene.kind === "clock") && !scene.reacted) {
      this.cool = .35;
      this.encounters.interact(pd, kind);
      return;
    }
    if (kind === "greet" && pd.encounter && this.encounters && this.encounters.promptLabel && this.encounters.promptLabel(pd)) {
      this.cool = 2.2; this.gest = { kind: "greet", t: 0 };
      this.after(0.35, () => { if (this.valid(pd)) this.encounters.interact(pd, "greet"); });
      return;
    }
    if (kind === "greet" && this.canDefuse(pd)) return this.defuse(pd);
    this.cool = 2.2; this.gest = { kind, t: 0 };
    this.say(pick(L[kind]), null, kind === "taunt" ? "angry" : "calm");
    const homeless = !!pd.homeless;
    const aura = this.mental && this.mental.getSocialAura ? this.mental.getSocialAura() : 0;
    pd.talked = (pd.talked || 0) + 1;
    this.after(0.7, () => {
      if (!this.valid(pd)) return;
      if (pd.encounter && this.encounters && this.encounters.interact && this.encounters.interact(pd, kind)) return;
      if (homeless) {
        if (kind === "taunt") {
          pd.anger = (pd.anger || 0) + 1.8;
          if (!pd.indoors && (pd.brave > 0.5 || pd.anger > 3)) this.peds.squareUp(pd);
          else { this.say(pick(L.homelessTaunt), pd, "angry"); if (!pd.indoors) pd.fear = { x: this.player.pos.x, z: this.player.pos.z, t: 10 }; }
        } else {
          this.say(pick(L.homelessGreet), pd, "calm");
        }
        return;
      }
      if (kind === "greet") {
        const hostileMem = !!(this.peds.hasHostileMemory && this.peds.hasHostileMemory(pd));
        const friendlyMem = !!(this.peds.hasFriendlyMemory && this.peds.hasFriendlyMemory(pd));
        if (hostileMem) {
          this.peds.react(pd, "headShake", 1.8);
          this.say(pick(["Stay back—I remember you.", "Keep moving. I don't want trouble.", "Not talking to you."]), pd, "scared");
          return;
        }
        if (friendlyMem || pd.talked >= 2) {
          this.peds.react(pd, "agree", 1.8);
          this.say(pick(["Hey again.", "Still out enjoying the keys?", "Good seeing you again."]), pd, "calm");
          return;
        }
        const warmP = Math.max(0.2, Math.min(0.92, 0.68 + aura * 0.24));
        const warm = Math.random() < warmP;
        this.peds.react(pd, warm ? "agree" : "headShake", 2.5);
        if (warm && this.peds.rememberFriendly) this.peds.rememberFriendly(pd, 45);
        this.say(pick(warm ? L.greetBack : L.greetCold), pd, "calm");
      } else {
        pd.anger = (pd.anger || 0) + 1.6 + (pd.talked > 2 ? 0.8 : 0);
        this.peds.react(pd, "headShake", 2);
        if (this.peds.rememberHostile) this.peds.rememberHostile(pd, 60);
        // Never trigger outdoor lane-fighting squareUp on indoor NPCs
        if (pd.indoors) {
          this.say(pick(["Take that attitude outside!", "Hey, keep it moving before I call security!", "What is your problem?!"]), pd, "angry");
          return;
        }
        if (pd.brave > 0.62 || pd.anger > 3.5) { this.peds.squareUp(pd); }
        else if (pd.brave < 0.28 || aura < -0.55) { this.say(pick(L.tauntScared), pd, "scared"); pd.fear = { x: this.player.pos.x, z: this.player.pos.z, t: 8 }; }
        else this.say(pick(L.tauntBack), pd, "angry");
      }
    });
  }
  // after the clips: your wave, calming defuse palms, taunt, or leaning down to pet a cat (zero-alloc)
  afterPlayer(dt) {
    const G = this.gest; if (!G) return; G.t += dt;
    const m = this.player.model, B = m && Body.of(m); if (!B || !B.ok) { this.gest = null; return; }
    const T = G.kind === "pet" ? 2.2 : 1.5, k = Math.sin(Math.PI * Math.min(1, G.t / T));
    const { f, r } = B.dirs(), sh = B.pos("upperarm01_R"), shL = B.pos("upperarm01_L");
    if (G.kind === "pet" && G.cat) {
      const c = G.cat, stroke = Math.sin(G.t * 9) * 0.08;
      _v2.set(c.x, c.y + 0.34, c.z).addScaledVector(f, stroke);
      _v3.copy(r); _v3.y -= 0.4;
      B.lean(0.46 * k, 0.75);
      B.arm("R", _v2, _v3, k);
    } else if (G.kind === "greet") {   // a hand up, waving
      _v2.copy(sh).addScaledVector(f, 0.18).addScaledVector(r, 0.22 + Math.sin(G.t * 12) * 0.08); _v2.y += 0.42;
      _v3.copy(r); _v3.y -= 1;
      B.arm("R", _v2, _v3, k);
    } else if (G.kind === "defuse") {  // both hands raised gently palms-forward: easy, calm down
      const sway = Math.sin(G.t * 5.5) * 0.04;
      _v2.copy(sh).addScaledVector(f, 0.34).addScaledVector(r, 0.12); _v2.y += 0.08 + sway;
      _v3.copy(r); _v3.y -= 1;
      B.arm("R", _v2, _v3, k);
      _v2.copy(shL).addScaledVector(f, 0.34).addScaledVector(r, -0.12); _v2.y += 0.08 - sway;
      _v3.copy(r).multiplyScalar(-1); _v3.y -= 1;
      B.arm("L", _v2, _v3, k);
    } else {   // arms out, chest up: come on, then
      const s2 = Math.sin(G.t * 5) * 0.05;
      _v2.copy(sh).addScaledVector(r, 0.45).addScaledVector(f, 0.25); _v2.y += -0.05 + s2;
      _v3.set(0, -1, 0);
      B.arm("R", _v2, _v3, k);
      _v2.copy(shL).addScaledVector(r, -0.45).addScaledVector(f, 0.25); _v2.y += -0.05 - s2;
      B.arm("L", _v2, _v3, k);
      B.lean(-0.12 * k, 0.5);
    }
    if (G.t > T) this.gest = null;
  }

  /* ---- circling coastal gulls & crows above pier, beach & marina (1 draw call) ---- */
  buildBirds() {
    const N = this.low ? 8 : 16;
    // simple crisp V-wing low-poly bird silhouette
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([
      0, 0, 0.34,  -0.62, 0.14, -0.06,  0, 0, -0.22,
      0, 0, 0.34,   0, 0, -0.22,        0.62, 0.14, -0.06
    ], 3));
    g.computeVertexNormals();
    const im = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide, flatShading: true }), N);
    im.frustumCulled = false;
    const anchors = [[42, 390, 26], [-80, 325, 38], [260, 255, 32], [-200, -240, 24]];
    this.birds = [];
    for (let i = 0; i < N; i++) {
      const a = anchors[i % anchors.length], R = this.R;
      const gull = i % 4 !== 0;
      im.setColorAt(i, new THREE.Color(gull ? 0xd8dce0 : 0x26282e));
      this.birds.push({
        cx: a[0] + (R() - 0.5) * 28, cz: a[1] + (R() - 0.5) * 24,
        rad: a[2] * (0.65 + R() * 0.65), y: 15 + R() * 16,
        ang: R() * Math.PI * 2, spd: (0.28 + R() * 0.24) * (R() < 0.5 ? 1 : -1),
        flap: 5.5 + R() * 3.5, ph: R() * 6, sc: gull ? 0.9 + R() * 0.35 : 0.72 + R() * 0.25,
        flushT: 0
      });
    }
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    this.scene.add(im); this.meshes.push(im); this.birdMesh = im;
  }
  stepBirds(dt) {
    if (!this.birdMesh) return;
    const t = this.t;
    for (let i = 0; i < this.birds.length; i++) {
      const b = this.birds[i];
      if (b.flushT > 0) b.flushT = Math.max(0, b.flushT - dt);
      const flush = Math.min(1, b.flushT / 2.5);
      const sp = b.spd * (1 + flush * 1.9);
      b.ang += sp * dt;
      const rad = b.rad * (1 + flush * 0.35);
      const x = b.cx + Math.cos(b.ang) * rad, z = b.cz + Math.sin(b.ang) * rad;
      const y = b.y + flush * 8.5 + Math.sin(t * 0.8 + b.ph) * 1.4;
      const yaw = Math.atan2(-Math.sin(b.ang) * sp, Math.cos(b.ang) * sp);
      const bank = (b.spd > 0 ? -0.28 : 0.28) * (1 + flush * 1.3);
      const flapY = 0.65 + Math.sin(t * b.flap * (1 + flush * 1.4) + b.ph) * (0.45 + flush * 0.3);
      _q.setFromEuler(_e.set(-flush * 0.25, yaw, bank, "YXZ"));
      _m.compose(_p.set(x, y, z), _q, _s.set(b.sc, b.sc * flapY, b.sc));
      this.birdMesh.setMatrixAt(i, _m);
    }
    this.birdMesh.instanceMatrix.needsUpdate = true;
  }

  after(sec, fn) {
    this._timers.push({ t: sec, fn });
  }
  stepTimers(dt) {
    for (let i = this._timers.length - 1; i >= 0; i--) {
      const tm = this._timers[i];
      tm.t -= dt;
      if (tm.t <= 0) {
        this._timers.splice(i, 1);
        tm.fn();
      }
    }
  }
  update(dt, input, o = {}) {
    this.t += dt;
    this._f = (this._f || 0) + 1;
    this.stepTimers(dt);
    // somebody close enough to talk to: the tip, once
    if (this.on && o.onFoot && !this.tipped && (this.tipT = (this.tipT || 0) - dt) <= 0) { this.tipT = 1; if (this.target()) { this.tipped = true; this.on("near-person"); } }
    const locked = this.talk(dt, input, !!o.onFoot);
    let petBusy = false, giveBusy = false;
    if (!o.indoors) {
      this.stepBins(dt);
      if (this.windMesh) this.windMesh.visible = !this.veryLow;
      if (this.birdMesh) this.birdMesh.visible = !this.veryLow;
      if (!this.veryLow) {
        this.stepLitter(dt);
        const stepEnv = !this.low || (this._f % 2 === 0);
        this._envDt = (this._envDt || 0) + dt;
        if (stepEnv) { this.stepWind(this._envDt); this.stepBirds(this._envDt); this._envDt = 0; }
      }
      this.stepHomeless(dt);
      petBusy = this.stepCats(dt, input, !!o.onFoot && !locked);
      giveBusy = this.stepCharity(input, !!o.onFoot && !locked && !petBusy);
    } else {
      this.catPrompt(null);
      this.givePrompt(null);
    }
    return locked || petBusy || giveBusy;
  }
}

// merge plain non-indexed geometries (position, normal, uv), whatever they came with
function mergeSimple(gs) {
  let n = 0; for (const g of gs) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3); let o = 0;
  for (const g of gs) { pos.set(g.attributes.position.array, o * 3); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry(); out.setAttribute("position", new THREE.BufferAttribute(pos, 3)); out.computeVertexNormals(); return out;
}
