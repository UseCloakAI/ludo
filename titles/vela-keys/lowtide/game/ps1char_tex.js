/* Pure-Code Procedural Low-Res Photo-Realistic PS1 Character Texture Painter (Zero AI textures).
   Modeled after authentic 1998-2001 PS1 indie horror & Silent Hill / Resident Evil
   face & clothing textures:
   - True low pixel count: 64x64 face/head, 48x48 hair, 64x64 outfit, 32x32 skin/shoes
   - Photographic anatomical tonal zones (cool jaw/orbital hollows, warm cheeks/nose,
     subtle organic skin mottling, realistic muted sclera & partially lidded irises,
     feathered natural brows, neutral sculpted lips, subtle grime & fabric creases)
   - Authentic 15-bit PS1 posterization & micro-dither baked into texture pixels. */
import * as THREE from "three";

export const SKIN_SWATCHES = [
  { id: "porcelain", label: "Fair Ivory",   hex: "#e3c8b2" },
  { id: "fair",      label: "Fair Natural", hex: "#dab79a" },
  { id: "light",     label: "Light Warm",   hex: "#cfa888" },
  { id: "sunlit",    label: "Sunlit Tan",   hex: "#c29470" },
  { id: "olive",     label: "Olive",        hex: "#b58b67" },
  { id: "golden",    label: "Golden Tan",   hex: "#a67852" },
  { id: "caramel",   label: "Caramel",      hex: "#8e603e" },
  { id: "chestnut",  label: "Chestnut",     hex: "#764b30" },
  { id: "espresso",  label: "Deep Brown",   hex: "#5e3a25" },
  { id: "ebony",     label: "Rich Ebony",   hex: "#45291b" }
];

// Realistic muted human iris palettes (photographic PS1, never cartoon neon!)
export const EYE_COLORS = {
  ice:        { label: "Ice Blue",    ring: "#26384a", mid: "#5c7e9e", hi: "#8fb2cf" },
  blue:       { label: "Steel Blue",  ring: "#1f354d", mid: "#3f6a96", hi: "#749ec7" },
  bluegreen:  { label: "Blue-Green",  ring: "#1f3c40", mid: "#427073", hi: "#6e9e9b" },
  green:      { label: "Hazel Green", ring: "#243b28", mid: "#4c704c", hi: "#7aa174" },
  hazel:      { label: "Hazel",       ring: "#38321d", mid: "#736538", hi: "#9e8c54" },
  amber:      { label: "Amber",       ring: "#452b15", mid: "#8c5b28", hi: "#b58246" },
  brownlight: { label: "Light Brown", ring: "#332013", mid: "#664228", hi: "#8c613e" },
  brown:      { label: "Dark Brown",  ring: "#1e120a", mid: "#3d2516", hi: "#593822" },
  grey:       { label: "Steel Grey",  ring: "#2c333b", mid: "#636e7a", hi: "#919ca8" }
};

// Realistic desaturated hair tones (natural dirty/ash/golden blonde, dark browns, charcoal)
export const HAIR_SWATCHES = [
  "#171412", // Jet Black
  "#261d17", // Espresso
  "#3b2b20", // Dark Brown
  "#543c2a", // Chestnut
  "#73553a", // Light Brown
  "#96784c", // Dirty Blonde
  "#b89a64", // Natural Blonde
  "#cbb17c", // Sunlit Blonde
  "#d6ccb0", // Ash Platinum
  "#783824", // Muted Auburn
  "#7d7c78", // Salt & Pepper
  "#c4c1ba"  // Silver Grey
];

export const BROW_SWATCHES = [
  "#171412", "#292018", "#3d2f22", "#594531", "#755d42", "#8f7755", "#7a7772"
];

export const CLOTH_SWATCHES = [
  "#1f2329", "#343e2f", "#202c3c", "#422527", "#332923",
  "#5c5246", "#b8b2a6", "#2b423f", "#4d3645", "#735c3b"
];

export const PANTS_SWATCHES = [
  "#1b2028", "#253342", "#344354", "#262320", "#453e36",
  "#5e5445", "#18181b", "#332c27"
];

const BAYER4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5
];

function hexToRgb(hex) {
  const s = (hex || "#d2ad8e").replace("#", "");
  const n = parseInt(s.length === 3 ? s.split("").map((c) => c + c).join("") : s, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function lerp(a, b, t) { return a + (b - a) * t; }
function mixRgb(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
function mulRgb(c, r, g = r, b = r) { return [clamp(c[0] * r, 0, 255), clamp(c[1] * g, 0, 255), clamp(c[2] * b, 0, 255)]; }
function rgba(c, a = 1) { return `rgba(${Math.round(clamp(c[0], 0, 255))},${Math.round(clamp(c[1], 0, 255))},${Math.round(clamp(c[2], 0, 255))},${a})`; }

export function resolveSkinRgb(p) {
  let rgb;
  if (p.skinColor && /^#[0-9a-f]{6}$/i.test(p.skinColor)) {
    rgb = hexToRgb(p.skinColor);
  } else {
    const af = Math.max(0, p.african ?? 0), as = Math.max(0, p.asian ?? 0), ca = Math.max(0, p.caucasian ?? 1);
    const sum = af + as + ca || 1;
    const cAf = [110, 72, 50], cAs = [212, 178, 145], cCa = [218, 183, 154];
    rgb = [
      (cAf[0] * af + cAs[0] * as + cCa[0] * ca) / sum,
      (cAf[1] * af + cAs[1] * as + cCa[1] * ca) / sum,
      (cAf[2] * af + cAs[2] * as + cCa[2] * ca) / sum
    ];
  }
  const tone = clamp(p.tone || 0, -1, 1);
  if (tone > 0) rgb = mixRgb(rgb, [238, 214, 194], tone * 0.30);
  else if (tone < 0) rgb = mixRgb(rgb, [68, 42, 28], -tone * 0.38);
  return rgb;
}

function hash2(x, y, seed = 17) {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Smooth 2D value noise for organic photographic skin & fabric texture mottling
function vnoise(x, y, seed = 23) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

// Authentic PS1 15-bit posterization + photographic micro-dither & organic grain
export function quantizePS1(ctx, w, h, levels = 24, dither = 0.56, grain = 0.032, seed = 11) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data, inv = 1 / Math.max(6, levels);
  for (let y = 0; y < h; y++) {
    const row = (y & 3) * 4;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (d[i + 3] < 8) continue;
      // Subtle low-frequency photographic skin/fabric mottle + high-frequency film grain
      const mottle = (vnoise(x * 0.16, y * 0.16, seed + 7) - 0.5) * grain * 180;
      const fine = (hash2(x, y, seed) - 0.5) * grain * 190;
      const b = (BAYER4[row + (x & 3)] / 16 - 0.48) * dither * inv * 255;
      for (let ch = 0; ch < 3; ch++) {
        const v = clamp(d[i + ch] + b + mottle + fine, 0, 255);
        d[i + ch] = Math.round((v / 255) * levels) / levels * 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

function makeCanvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
}

function toPS1Tex(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

function softOval(ctx, cx, cy, rx, ry, col, alpha) {
  if (alpha <= 0.002) return;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, ry / Math.max(0.1, rx));
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, rgba(col, alpha));
  g.addColorStop(0.55, rgba(col, alpha * 0.42));
  g.addColorStop(1, rgba(col, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/* ============================================================================
   1. PHOTO-REALISTIC LOW-RES PS1 FACE TEXTURE (64x64 — true PS1 pixel density!)
   Painted on a 128x128 working canvas for natural anatomical gradients, then
   downsampled to crisp 64x64 + 15-bit PS1 quantized & dithered — exactly how
   real PS1 / Silent Hill / indie horror photo-referenced faces were authored!
   ============================================================================ */
export function paintFaceTexture(p, lite = false) {
  const SW = 128, SH = 128; // painter working resolution
  const W = lite ? 64 : SW, H = W;
  const sc = makeCanvas(SW, SH), ctx = sc.getContext("2d");

  const skin = resolveSkinRgb(p);
  const det = p.detail || {};
  const male = clamp(p.sex ?? 0.5, 0, 1);
  const age = clamp(p.age ?? 28, 18, 80);

  const luma = (skin[0] * 0.299 + skin[1] * 0.587 + skin[2] * 0.114) / 255;
  // Photographic human skin color zones (yellowish forehead, rosy mid-face, cooler olive-grey lower jaw)
  const skinHi   = mixRgb(skin, [252, 238, 224], luma < 0.45 ? 0.30 : 0.20);
  const skinWarm = mixRgb(skin, [196, 108, 92],  0.22);
  const skinCool = mixRgb(skin, [112, 120, 114], male > 0.5 ? 0.22 : 0.10);
  const skinShad = mulRgb(skin, luma < 0.45 ? 0.76 : 0.71, luma < 0.45 ? 0.67 : 0.61, luma < 0.45 ? 0.63 : 0.57);
  const skinDeep = mulRgb(skin, luma < 0.45 ? 0.54 : 0.47, luma < 0.45 ? 0.44 : 0.37, luma < 0.45 ? 0.41 : 0.35);
  const hairRgb  = hexToRgb(p.hairColor || "#b89a64");
  const browRgb  = hexToRgb(p.browColor || p.hairColor || "#6e5539");

  const cx = 64;

  // 1) Base skin + photographic 3-zone facial color temperature
  ctx.fillStyle = rgba(skin, 1);
  ctx.fillRect(0, 0, SW, SH);

  // Forehead slight warm-golden tint, mid-face subtle vascular warmth, jaw subtle cooler undertone
  softOval(ctx, cx, 36, 40, 18, mixRgb(skin, [225, 198, 152], 0.18), 0.35);
  softOval(ctx, cx, 74, 38, 18, skinWarm, 0.22);
  softOval(ctx, cx, 100, 34, 18, skinCool, 0.26);

  // Strong realistic side-of-head & temple ambient occlusion (creates sculpted angular planes)
  const sideGrad = ctx.createLinearGradient(0, 0, SW, 0);
  sideGrad.addColorStop(0.00, rgba(skinDeep, 0.65));
  sideGrad.addColorStop(0.16, rgba(skinShad, 0.40));
  sideGrad.addColorStop(0.28, rgba(skin, 0));
  sideGrad.addColorStop(0.72, rgba(skin, 0));
  sideGrad.addColorStop(0.84, rgba(skinShad, 0.40));
  sideGrad.addColorStop(1.00, rgba(skinDeep, 0.65));
  ctx.fillStyle = sideGrad;
  ctx.fillRect(0, 0, SW, SH);

  // Deep under-jaw & sternocleidomastoid neck shadow (y = 104..128)
  const neckGrad = ctx.createLinearGradient(0, 100, 0, SH);
  neckGrad.addColorStop(0.00, rgba(skinDeep, 0));
  neckGrad.addColorStop(0.38, rgba(skinShad, 0.46));
  neckGrad.addColorStop(0.68, rgba(skinDeep, 0.48));
  neckGrad.addColorStop(1.00, rgba(skinShad, 0.24));
  ctx.fillStyle = neckGrad;
  ctx.fillRect(0, 100, SW, SH - 100);

  // Natural feathered hairline & temple roots
  if (p.hair !== "bald") {
    const scalpBase = mixRgb(hairRgb, skinShad, p.hair === "buzz01" ? 0.34 : 0.12);
    ctx.save();
    ctx.fillStyle = rgba(scalpBase, 0.96);
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(SW, 0); ctx.lineTo(SW, 90);
    ctx.lineTo(112, 84);
    ctx.quadraticCurveTo(106, 36, 92, 28);
    ctx.quadraticCurveTo(64, 22, 36, 28);
    ctx.quadraticCurveTo(22, 36, 16, 84);
    ctx.lineTo(0, 90);
    ctx.closePath();
    ctx.fill();
    softOval(ctx, cx, 27, 36, 6.5, mixRgb(scalpBase, skinShad, 0.55), 0.44);
    if (male > 0.45) {
      ctx.fillStyle = rgba(scalpBase, 0.45);
      ctx.fillRect(23, 38, 4, 24);
      ctx.fillRect(SW - 27, 38, 4, 24);
    }
    ctx.restore();
  }

  // 2) Chiseled Anatomical Planes (Forehead Bosses, Zygomatic Cheekbones, Masseter Hollow, Chin)
  softOval(ctx, cx, 42, 22, 9, skinHi, 0.36);
  // Subtle glabella & brow bone planes
  softOval(ctx, cx, 53, 18, 4.5, skinHi, 0.26);

  const cheekProm = 0.34 + clamp(det.cheekbones || 0, -1, 1) * 0.24;
  for (const s of [-1, 1]) {
    // High angular cheekbone plane highlight
    softOval(ctx, cx + s * 21, 74, 9.5, 5.5, skinHi, 0.32 + cheekProm * 0.36);
    // Realistic hollow under cheekbone (gives lean, attractive, non-round PS1 face!)
    softOval(ctx, cx + s * 23, 88, 9.5, 9.0, skinShad, 0.34 + Math.max(0, det.cheekbones || 0) * 0.24);
    // Subtle temple hollow above cheekbone
    softOval(ctx, cx + s * 28, 52, 7.0, 9.0, skinShad, 0.30);
    // Subtle natural cheek color (very restrained on men)
    const blushAmt = (1 - male) * 0.22 + 0.05 + clamp(p.blush || 0, 0, 1) * 0.20;
    softOval(ctx, cx + s * 19, 78, 9.0, 6.0, skinWarm, blushAmt);
  }
  // Sculpted angular chin plane + subtle shadow beneath
  softOval(ctx, cx, 104, 8.5, 5.0, skinHi, 0.34);
  softOval(ctx, cx, 111, 18, 4.0, skinDeep, 0.40);

  // 3) Deep Realistic Orbital Eye Sockets (Key to Silent Hill / PS1 realism!)
  const eyeY = 63.0;
  const eyeSp = 15.6 + clamp(det.eye_spacing || 0, -1, 1) * 2.0;
  const eyeSz = 1.0 + clamp(det.eye_size || 0, -1, 1) * 0.18;
  const eyeTilt = clamp(det.eye_tilt || 0, -1, 1);
  const underEye = clamp(p.underEye ?? 0.18, 0, 1);

  for (const s of [-1, 1]) {
    const ex = cx + s * eyeSp;
    // Upper orbital shadow pocket (under brow bone)
    softOval(ctx, ex - s * 2.0, eyeY - 2.4, 11.5 * eyeSz, 6.8 * eyeSz, skinShad, 0.56);
    // Deep inner nasal-orbital corner shadow
    softOval(ctx, ex - s * 6.8, eyeY - 1.2, 5.2, 5.8, skinDeep, 0.42);
    // Realistic tear-trough / lower-lid shadow
    softOval(ctx, ex, eyeY + 4.8, 8.2 * eyeSz, 3.4 * eyeSz, mixRgb(skinShad, [104, 78, 84], 0.38), 0.28 + underEye * 0.45);
  }

  // 4) Realistic Photographic Human Eyes (Correct anatomical proportions, top-lidded iris, muted sclera!)
  const eyePal = EYE_COLORS[p.eyes] || EYE_COLORS.blue;
  const irisRing = hexToRgb(eyePal.ring);
  const irisMid  = hexToRgb(eyePal.mid);
  const irisHi   = hexToRgb(eyePal.hi);
  const eyeShape = p.eyeShape || (male > 0.5 ? "sharp" : "almond");

  // Realistic human eye aspect ratio (~2.7:1 width:height, NOT big round cartoon ovals!)
  const ewBase = eyeShape === "wide" ? 7.6 : eyeShape === "narrow" ? 7.2 : 7.4;
  const ehBase = eyeShape === "wide" ? 3.2 : eyeShape === "sharp" ? 2.55 : eyeShape === "hooded" ? 2.35 : eyeShape === "narrow" ? 2.15 : 2.85;
  const ew = ewBase * eyeSz, eh = ehBase * eyeSz;

  for (const s of [-1, 1]) {
    const ex = cx + s * eyeSp;
    const tiltPx = eyeTilt * 1.4;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(ex - s * ew, eyeY + 0.55 - tiltPx * 0.3);
    ctx.quadraticCurveTo(ex - s * ew * 0.15, eyeY - eh * 1.25, ex + s * ew, eyeY - 0.35 - tiltPx * 0.75);
    ctx.quadraticCurveTo(ex + s * ew * 0.05, eyeY + eh * 1.05, ex - s * ew, eyeY + 0.55 - tiltPx * 0.3);
    ctx.closePath();

    // Realistic muted shaded sclera (matches ambient face luminance — never glowing cartoon white!)
    const scGrad = ctx.createLinearGradient(ex, eyeY - eh, ex, eyeY + eh);
    scGrad.addColorStop(0.00, "#8f8a86");
    scGrad.addColorStop(0.38, "#cfccc6");
    scGrad.addColorStop(0.82, "#c2bbb4");
    scGrad.addColorStop(1.00, "#9e8b84");
    ctx.fillStyle = scGrad;
    ctx.fill();

    ctx.clip();
    // Realistic iris (slightly tucked under upper eyelid for mature, realistic gaze)
    const ir = Math.max(2.9, eh * 1.12);
    const ix = ex - s * 0.2, iy = eyeY - 0.15;
    ctx.fillStyle = rgba(irisRing, 0.96);
    ctx.beginPath(); ctx.arc(ix, iy, ir, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = rgba(irisMid, 0.94);
    ctx.beginPath(); ctx.arc(ix, iy + 0.15, ir * 0.76, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = rgba(irisHi, 0.75);
    ctx.beginPath(); ctx.arc(ix, iy + ir * 0.36, ir * 0.44, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = "#0e0e12";
    ctx.beginPath(); ctx.arc(ix, iy - 0.05, ir * 0.40, 0, Math.PI * 2); ctx.fill();

    // Upper eyelid cast shadow across top 35% of eyeball (instant realism!)
    ctx.fillStyle = "rgba(18,14,16,0.38)";
    ctx.fillRect(ex - ew - 1, eyeY - eh - 1, ew * 2 + 2, eh * 0.65);

    // Subtle realistic damp catchlight
    ctx.fillStyle = "rgba(240,238,234,0.82)";
    ctx.fillRect(Math.round(ix - 1.3), Math.round(iy - 0.9), 1.4, 1.3);
    ctx.restore();

    // Subtle inner tear duct
    ctx.fillStyle = rgba(mixRgb(skinWarm, [175, 102, 98], 0.45), 0.65);
    ctx.fillRect(Math.round(ex - s * (ew - 0.8)) - 0.5, Math.round(eyeY + 0.2), 1.5, 1.3);

    // Realistic upper lash shadow line
    const lashCol = mixRgb(browRgb, [18, 13, 12], 0.70);
    ctx.strokeStyle = rgba(lashCol, 0.88);
    ctx.lineWidth = male > 0.5 ? 1.45 : 1.75;
    ctx.beginPath();
    ctx.moveTo(ex - s * ew, eyeY + 0.45 - tiltPx * 0.3);
    ctx.quadraticCurveTo(ex - s * ew * 0.12, eyeY - eh * 1.28, ex + s * (ew + 0.4), eyeY - 0.4 - tiltPx * 0.75);
    ctx.stroke();

    // Natural upper eyelid crease
    ctx.strokeStyle = rgba(skinDeep, 0.52);
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.moveTo(ex - s * (ew * 0.88), eyeY - eh * 1.32);
    ctx.quadraticCurveTo(ex, eyeY - eh * 2.18, ex + s * (ew * 0.95), eyeY - eh * 1.22 - tiltPx * 0.45);
    ctx.stroke();

    // Subtle lower lid rim
    ctx.strokeStyle = rgba(skinShad, 0.58);
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(ex - s * (ew * 0.80), eyeY + eh * 0.95);
    ctx.quadraticCurveTo(ex, eyeY + eh * 1.32, ex + s * (ew * 0.88), eyeY + eh * 0.68);
    ctx.stroke();
  }

  // 5) Realistic Textured Eyebrows (Soft feathered strokes — never cartoon blocks!)
  const browY = eyeY - 6.6 - clamp(det.brow_height || 0, -1, 1) * 2.0 + (male > 0.5 ? 0.8 : -0.6);
  const bStyle = p.brows || (male > 0.5 ? "straight" : "arched");
  const browThick = (bStyle === "thick" ? 3.2 : bStyle === "thin" ? 1.6 : (male > 0.5 ? 2.5 : 1.85)) + clamp(det.brow_thickness || 0, -0.5, 0.5);
  const archAmt = bStyle === "arched" ? 2.5 : bStyle === "angled" ? 1.9 : bStyle === "straight" ? 0.7 : 1.3;

  const drawBrow = mixRgb(browRgb, skinDeep, 0.24);
  for (const s of [-1, 1]) {
    const ex = cx + s * eyeSp;
    // Brow bone highlight just under outer arch
    softOval(ctx, ex + s * 2.2, browY + 2.8, 6.5, 1.8, skinHi, 0.26);
    // Soft feathered under-shadow
    ctx.lineCap = "round";
    ctx.strokeStyle = rgba(drawBrow, 0.34);
    ctx.lineWidth = browThick + 1.6;
    ctx.beginPath();
    ctx.moveTo(ex - s * 7.4, browY + 0.8);
    ctx.quadraticCurveTo(ex + s * 1.6, browY - archAmt, ex + s * 8.8, browY + 0.6);
    ctx.stroke();

    // Individual natural hair density strokes along brow arc
    ctx.strokeStyle = rgba(drawBrow, 0.72);
    ctx.lineWidth = 1.05;
    for (let k = 0; k < 10; k++) {
      const t = k / 9;
      const bx = lerp(ex - s * 7.0, ex + s * 8.4, t);
      const by = browY + 0.6 - Math.sin(t * Math.PI) * archAmt;
      const len = browThick * (0.65 + 0.45 * Math.sin(t * Math.PI));
      ctx.beginPath();
      ctx.moveTo(bx, by + len * 0.45);
      ctx.lineTo(bx + s * 1.1, by - len * 0.45);
      ctx.stroke();
    }
  }

  // 6) Realistic Sculpted Nose Planes (Bridge, Side Planes, Septum Shadow, Soft Nostrils)
  const noseW = 6.2 + clamp(det.nose_width || 0, -1, 1) * 1.8;
  const noseLen = 17.5 + clamp(det.nose_length || 0, -1, 1) * 2.2;
  const noseTopY = eyeY - 2.0;
  const noseBotY = noseTopY + noseLen;

  for (const s of [-1, 1]) {
    // Nose bridge side planes
    ctx.strokeStyle = rgba(skinShad, 0.48);
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    ctx.moveTo(cx + s * 3.6, noseTopY + 1);
    ctx.lineTo(cx + s * (noseW * 0.68), noseBotY - 2.0);
    ctx.stroke();
    // Subtle nostril alae shadow
    softOval(ctx, cx + s * (noseW * 0.95), noseBotY - 0.5, 2.5, 2.2, skinShad, 0.38);
  }
  // Crisp narrow nasal bridge & tip light
  ctx.strokeStyle = rgba(skinHi, 0.56);
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(cx, noseTopY + 1.0);
  ctx.lineTo(cx, noseBotY - 1.5);
  ctx.stroke();
  softOval(ctx, cx, noseBotY - 1.8, 3.4, 2.5, skinHi, 0.50);

  // Under-nose cast shadow & dark realistic nostrils
  softOval(ctx, cx, noseBotY + 1.8, noseW * 1.02, 2.8, skinShad, 0.62);
  for (const s of [-1, 1]) {
    softOval(ctx, cx + s * (noseW * 0.56), noseBotY + 0.9, 2.0, 1.3, skinDeep, 0.78);
  }
  // Philtrum columns
  softOval(ctx, cx, noseBotY + 5.2, 2.2, 3.2, skinShad, 0.28);

  // 7) Realistic Natural Lips (Mature resting expression — NO cartoonish curved grin!)
  const mouthY = noseBotY + 10.0;
  const mouthW = 10.6 + clamp(det.mouth_width || 0, -1, 1) * 2.2;
  const lipFull = 1.0 + clamp((det.lower_lip || 0) * 0.45 + (det.upper_lip || 0) * 0.45, -0.4, 0.55);
  const expr = p.expression || "neutral";
  const cornerDy = expr === "slight_smile" ? -0.65 : expr === "smirk" ? -0.45 : expr === "serious" ? 0.75 : 0.1;

  // Muted natural lip color (close to skin warmth on males, subtle rose on females)
  const lipBase = mixRgb(skinWarm, male > 0.5 ? [156, 98, 92] : [178, 92, 92], male > 0.5 ? 0.30 : 0.46);
  const lipUpper = mulRgb(lipBase, 0.80, 0.75, 0.76);
  const lipLower = mixRgb(lipBase, skinHi, 0.20);
  const lipLine  = mulRgb(skinDeep, 0.62, 0.54, 0.54);

  // Upper lip (in shadow under nose)
  ctx.fillStyle = rgba(lipUpper, 0.78);
  ctx.beginPath();
  ctx.moveTo(cx - mouthW, mouthY + cornerDy);
  ctx.quadraticCurveTo(cx - mouthW * 0.35, mouthY - 2.5 * lipFull, cx, mouthY - 1.3 * lipFull);
  ctx.quadraticCurveTo(cx + mouthW * 0.35, mouthY - 2.5 * lipFull, cx + mouthW, mouthY + (expr === "smirk" ? -1.1 : cornerDy));
  ctx.quadraticCurveTo(cx, mouthY + 0.7, cx - mouthW, mouthY + cornerDy);
  ctx.closePath();
  ctx.fill();

  // Lower lip cushion (catches subtle top light)
  ctx.fillStyle = rgba(lipLower, 0.80);
  ctx.beginPath();
  ctx.moveTo(cx - mouthW * 0.86, mouthY + cornerDy * 0.6);
  ctx.quadraticCurveTo(cx, mouthY + 3.8 * lipFull, cx + mouthW * 0.86, mouthY + (expr === "smirk" ? -0.8 : cornerDy * 0.6));
  ctx.quadraticCurveTo(cx, mouthY + 0.3, cx - mouthW * 0.86, mouthY + cornerDy * 0.6);
  ctx.closePath();
  ctx.fill();
  softOval(ctx, cx, mouthY + 1.8 * lipFull, mouthW * 0.42, 1.3, skinHi, 0.24);

  // Realistic mouth parting crease & corner dimple shadows
  ctx.strokeStyle = rgba(lipLine, 0.86);
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(cx - mouthW, mouthY + cornerDy);
  ctx.quadraticCurveTo(cx, mouthY + 0.55, cx + mouthW, mouthY + (expr === "smirk" ? -1.0 : cornerDy));
  ctx.stroke();
  for (const s of [-1, 1]) softOval(ctx, cx + s * (mouthW + 0.8), mouthY + 0.4, 2.2, 1.8, skinShad, 0.42);

  // Strong realistic mentolabial shadow under lower lip (defines chin!)
  softOval(ctx, cx, mouthY + 5.2 * lipFull, mouthW * 0.58, 2.2, skinShad, 0.46);

  // 8) Realistic Facial Hair / 5-O'Clock Shadow
  const fh = p.facialHair || "none";
  if (fh !== "none") {
    const fhCol = mixRgb(browRgb, skinDeep, 0.30);
    if (fh === "stubble_light" || fh === "stubble") {
      const a = fh === "stubble_light" ? 0.16 : 0.34;
      softOval(ctx, cx, 102, 22, 13, fhCol, a);
      softOval(ctx, cx - 20, 91, 9, 13, fhCol, a * 0.82);
      softOval(ctx, cx + 20, 91, 9, 13, fhCol, a * 0.82);
      softOval(ctx, cx, mouthY - 3.2, mouthW * 0.96, 2.2, fhCol, a * 0.95);
    } else if (fh === "beard") {
      softOval(ctx, cx, 104, 23, 14, fhCol, 0.82);
      softOval(ctx, cx - 21, 90, 9, 14, fhCol, 0.76);
      softOval(ctx, cx + 21, 90, 9, 14, fhCol, 0.76);
      ctx.fillStyle = rgba(fhCol, 0.80);
      ctx.fillRect(cx - mouthW - 1, mouthY - 4.8, mouthW * 2 + 2, 3.0);
      ctx.fillStyle = rgba(lipLower, 0.72);
      ctx.fillRect(cx - mouthW * 0.65, mouthY + 0.5, mouthW * 1.3, 2.2);
    } else if (fh === "goatee") {
      softOval(ctx, cx, mouthY + 7.5, 8.5, 6.2, fhCol, 0.76);
      ctx.fillStyle = rgba(fhCol, 0.76);
      ctx.fillRect(cx - mouthW, mouthY - 4.6, mouthW * 2, 2.8);
    } else if (fh === "mustache") {
      ctx.fillStyle = rgba(fhCol, 0.80);
      ctx.fillRect(cx - mouthW - 1, mouthY - 4.6, mouthW * 2 + 2, 3.0);
    }
  }

  // 9) Freckles & Age Lines (subtle realistic nasolabial folds even in late 20s)
  if (p.freckles) {
    ctx.fillStyle = rgba(mulRgb(skinDeep, 0.95), 0.34);
    for (let i = 0; i < 24; i++) {
      const fx = cx + (hash2(i, 3, 91) - 0.5) * 44;
      const fy = 68 + hash2(i, 7, 91) * 12;
      ctx.fillRect(Math.round(fx), Math.round(fy), 1.5, 1.5);
    }
  }
  const ageFold = clamp((age - 24) / 48, 0.08, 1);
  ctx.strokeStyle = rgba(skinShad, 0.24 * ageFold);
  ctx.lineWidth = 1.4;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + s * 8.5, noseBotY + 0.5);
    ctx.quadraticCurveTo(cx + s * 15, mouthY - 1, cx + s * 13, mouthY + 5.5);
    ctx.stroke();
  }
  if (age > 40) {
    const aK = clamp((age - 40) / 38, 0, 1);
    ctx.strokeStyle = rgba(skinShad, 0.32 * aK);
    ctx.lineWidth = 1.1;
    for (let k = 0; k < 2; k++) {
      ctx.beginPath(); ctx.moveTo(cx - 16, 38 + k * 5); ctx.quadraticCurveTo(cx, 37 + k * 5, cx + 16, 38 + k * 5); ctx.stroke();
    }
  }

  // 10) Ears painted cleanly on side bands
  for (const ex of [21, SW - 21]) {
    softOval(ctx, ex, 68, 4.8, 8.2, skinWarm, 0.65);
    softOval(ctx, ex, 68, 2.4, 5.0, skinDeep, 0.50);
  }

  // Keep the painter's eye and lip detail for close-ups. Crowd textures stay compact.
  if (!lite) {
    quantizePS1(ctx, SW, SH, 32, .25, .012, 31);
    const tex = toPS1Tex(sc);
    tex.minFilter = THREE.NearestMipmapNearestFilter;
    tex.generateMipmaps = true;
    return tex;
  }
  const out = makeCanvas(W, H), octx = out.getContext("2d");
  octx.imageSmoothingEnabled = true;
  octx.drawImage(sc, 0, 0, W, H);
  quantizePS1(octx, W, H, 22, 0.56, 0.030, 31);
  return toPS1Tex(out);
}

/* ============================================================================
   2. PURE-CODE PS1 SKIN SHEET FOR NECK / ARMS / HANDS / LEGS (32x32)
   ============================================================================ */
export function paintSkinTexture(p) {
  const W = 32, H = 32;
  const c = makeCanvas(W, H), ctx = c.getContext("2d");
  const skin = resolveSkinRgb(p);
  const hi = mixRgb(skin, [250, 238, 226], 0.12);
  const sh = mulRgb(skin, 0.76, 0.70, 0.68);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, rgba(hi, 1));
  g.addColorStop(0.5, rgba(skin, 1));
  g.addColorStop(1, rgba(sh, 1));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const gx = ctx.createLinearGradient(0, 0, W, 0);
  gx.addColorStop(0, rgba(sh, 0.34));
  gx.addColorStop(0.45, rgba(hi, 0.14));
  gx.addColorStop(1, rgba(sh, 0.36));
  ctx.fillStyle = gx;
  ctx.fillRect(0, 0, W, H);
  quantizePS1(ctx, W, H, 20, 0.50, 0.030, 53);
  return toPS1Tex(c);
}

/* ============================================================================
   3. PURE-CODE PS1 HAIR STRAND TEXTURE (48x48 — gritty photo-like locks)
   ============================================================================ */
export function paintHairTexture(hairColor) {
  const W = 48, H = 48;
  const c = makeCanvas(W, H), ctx = c.getContext("2d");
  const base = hexToRgb(hairColor || "#b89a64");
  const dark = mulRgb(base, 0.50, 0.46, 0.43);
  const mid = mulRgb(base, 0.92, 0.90, 0.88);
  const light = mixRgb(base, [242, 234, 212], 0.28);

  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0.00, rgba(dark, 1));
  grad.addColorStop(0.22, rgba(mid, 1));
  grad.addColorStop(0.38, rgba(light, 1));
  grad.addColorStop(0.58, rgba(mid, 1));
  grad.addColorStop(0.86, rgba(mulRgb(base, 0.72), 1));
  grad.addColorStop(1.00, rgba(dark, 1));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  for (let x = 0; x < W; x++) {
    const r = hash2(x, 1, 77);
    const col = r > 0.68 ? light : r < 0.34 ? dark : mid;
    ctx.fillStyle = rgba(col, 0.26 + hash2(x, 2, 77) * 0.34);
    ctx.fillRect(x, 0, 1, H);
  }
  for (let x = 0; x < W; x += 2) {
    const sy = 14 + Math.round(Math.sin(x * 0.4) * 3 + hash2(x, 9, 77) * 3);
    ctx.fillStyle = rgba(light, 0.26);
    ctx.fillRect(x, sy, 2, 4);
  }
  quantizePS1(ctx, W, H, 18, 0.58, 0.032, 79);
  return toPS1Tex(c);
}

/* ============================================================================
   4. PURE-CODE PS1 OUTFIT TEXTURE (64x64 — realistic weathered PS1 fabrics)
   ============================================================================ */
export const OUTFIT_DEFS = {
  male_casualsuit01:   { label: "Leather Bomber & Jeans",  top: "#22252b", inner: "#cac4b8", bottom: "#243245", jacket: true,  skirt: false, shorts: false, tie: false, sleeves: "long" },
  male_casualsuit05:   { label: "Field Jacket & Jeans",    top: "#36402f", inner: "#c2bbb0", bottom: "#273547", jacket: true,  skirt: false, shorts: false, tie: false, sleeves: "long" },
  male_casualsuit06:   { label: "White Tee & Jeans",       top: "#ccc7bc", inner: "#ccc7bc", bottom: "#27374c", jacket: false, skirt: false, shorts: false, tie: false, sleeves: "short" },
  male_casualsuit03:   { label: "Button Shirt & Chinos",   top: "#465869", inner: "#c8c4ba", bottom: "#5e5243", jacket: false, skirt: false, shorts: false, tie: false, sleeves: "short", striped: true },
  male_casualsuit02:   { label: "Knit Sweater & Jeans",    top: "#27384a", inner: "#27384a", bottom: "#222830", jacket: false, skirt: false, shorts: false, tie: false, sleeves: "long", knit: true },
  male_elegantsuit01:  { label: "Tailored Suit & Tie",     top: "#1c1f26", inner: "#d4d2cc", bottom: "#1a1d24", jacket: true,  skirt: false, shorts: false, tie: true,  sleeves: "long" },
  male_worksuit01:     { label: "Work Shirt & Cargo",      top: "#444d57", inner: "#353b42", bottom: "#2b2f34", jacket: false, skirt: false, shorts: false, tie: false, sleeves: "short", pockets: true },
  female_casualsuit01: { label: "Fitted Tee & Jeans",      top: "#355269", inner: "#355269", bottom: "#263547", jacket: false, skirt: false, shorts: false, tie: false, sleeves: "short" },
  female_casualsuit02: { label: "Tank & Denim Shorts",     top: "#b8a898", inner: "#b8a898", bottom: "#304763", jacket: false, skirt: false, shorts: true,  tie: false, sleeves: "none" },
  female_sportsuit01:  { label: "Sport Top & Leggings",    top: "#422630", inner: "#422630", bottom: "#1b1c21", jacket: false, skirt: false, shorts: false, tie: false, sleeves: "short" },
  female_elegantsuit01:{ label: "Blouse, Tie & Skirt",     top: "#baa480", inner: "#baa480", bottom: "#1a1817", jacket: false, skirt: true,  shorts: false, tie: true,  sleeves: "short" },
  female_dress01:      { label: "Retro Fitted Dress",      top: "#426144", inner: "#426144", bottom: "#365038", jacket: false, skirt: true,  shorts: false, tie: false, sleeves: "short" }
};

export function paintOutfitTexture(p) {
  const def = OUTFIT_DEFS[p.outfit] || OUTFIT_DEFS.male_casualsuit01;
  const W = 64, H = 64;
  const c = makeCanvas(W, H), ctx = c.getContext("2d");

  const topRgb = hexToRgb(p.topColor || def.top);
  const innerRgb = hexToRgb(def.inner);
  const botRgb = hexToRgb(p.pantsColor || def.bottom);

  const topHi = mixRgb(topRgb, [242, 238, 230], 0.16);
  const topSh = mulRgb(topRgb, 0.56);
  const botHi = mixRgb(botRgb, [235, 235, 242], 0.13);
  const botSh = mulRgb(botRgb, 0.54);

  // --- TOP HALF (y = 0..33) ---
  const tg = ctx.createLinearGradient(0, 0, 0, 34);
  tg.addColorStop(0, rgba(topHi, 1));
  tg.addColorStop(0.55, rgba(topRgb, 1));
  tg.addColorStop(1, rgba(topSh, 1));
  ctx.fillStyle = tg;
  ctx.fillRect(0, 0, W, 34);

  if (def.striped) {
    ctx.fillStyle = rgba(topHi, 0.22);
    for (let y = 2; y < 33; y += 4) ctx.fillRect(0, y, W, 1);
  } else if (def.knit) {
    ctx.fillStyle = rgba(topSh, 0.24);
    for (let x = 0; x < W; x += 3) ctx.fillRect(x, 0, 1, 34);
  }

  // Realistic fabric tension folds under chest & waist
  ctx.fillStyle = rgba(topSh, 0.26);
  ctx.fillRect(0, 22, W, 2);
  ctx.fillRect(0, 28, W, 2);

  const cx = 32;
  ctx.fillStyle = rgba(mulRgb(topRgb, 0.42), 0.70);
  ctx.fillRect(cx - 6, 0, 12, 3);

  if (def.jacket) {
    const openW = def.tie ? 2.4 : 3.0;
    ctx.fillStyle = rgba(innerRgb, 1);
    ctx.beginPath();
    ctx.moveTo(cx - openW - 1.5, 2);
    ctx.lineTo(cx + openW + 1.5, 2);
    ctx.lineTo(cx + openW, 32);
    ctx.lineTo(cx - openW, 32);
    ctx.closePath();
    ctx.fill();

    // Realistic jacket cast shadow onto inner tee
    ctx.fillStyle = "rgba(25,22,22,0.28)";
    ctx.fillRect(cx - openW, 2, 1.2, 30);
    ctx.fillRect(cx + openW - 1.2, 2, 1.2, 30);

    ctx.fillStyle = rgba(topSh, 0.95);
    ctx.fillRect(cx - openW - 2, 2, 2, 30);
    ctx.fillRect(cx + openW, 2, 2, 30);
    ctx.fillStyle = rgba(topHi, 0.45);
    ctx.fillRect(cx - openW - 3, 3, 1, 28);
    ctx.fillRect(cx + openW + 2, 3, 1, 28);

    for (const s of [-1, 1]) {
      ctx.fillStyle = rgba(topSh, 0.68);
      ctx.fillRect(cx + s * 8 - 2, 11, 5, 4);
      ctx.fillStyle = rgba(topHi, 0.30);
      ctx.fillRect(cx + s * 8 - 2, 11, 5, 1);
    }
  } else {
    ctx.fillStyle = rgba(topSh, 0.42);
    ctx.fillRect(cx - 5, 1, 10, 2);
    for (const s of [-1, 1]) {
      ctx.fillStyle = rgba(topSh, 0.28);
      ctx.fillRect(cx + s * 7, 12, 2, 16);
    }
    if (def.pockets) {
      for (const s of [-1, 1]) {
        ctx.fillStyle = rgba(topSh, 0.68);
        ctx.fillRect(cx + s * 6 - 2, 10, 5, 5);
      }
    }
  }

  if (def.tie) {
    ctx.fillStyle = "#16161a";
    ctx.fillRect(cx - 1, 3, 2, 23);
  }

  // Back yoke and matching side seams. The centre back is the wrap at x=0.
  if (def.jacket) {
    for (const side of [-1,1]) {
      ctx.save();
      ctx.translate(side < 0 ? W : 0,0);
      ctx.scale(side,1);
      ctx.fillStyle = rgba(topSh,.68);
      ctx.fillRect(0,9,13,2);
      ctx.fillRect(12,10,1,22);
      ctx.fillStyle = rgba(topHi,.54);
      ctx.fillRect(0,9,13,1);
      ctx.fillRect(11,11,1,20);
      ctx.fillRect(0,29,12,1);
      // Folded lapels and pocket fasteners.
      ctx.beginPath(); ctx.moveTo(23,3); ctx.lineTo(27,2); ctx.lineTo(29,15);
      ctx.lineTo(24,7); ctx.lineTo(26,6); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#bb9d6b";
      ctx.fillRect(24,12,1,1);
      ctx.restore();
    }
  }

  // Waist belt & weathered buckle
  ctx.fillStyle = "#181513";
  ctx.fillRect(0, 32, W, 3);
  ctx.fillStyle = "#8a7852";
  ctx.fillRect(cx - 1.5, 32, 3, 3);

  // --- BOTTOM HALF (y = 35..63) ---
  const bg = ctx.createLinearGradient(0, 35, 0, H);
  bg.addColorStop(0, rgba(botHi, 1));
  bg.addColorStop(0.55, rgba(botRgb, 1));
  bg.addColorStop(1, rgba(botSh, 1));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 35, W, H - 35);

  if (def.skirt) {
    for (let x = 0; x < W; x += 4) {
      ctx.fillStyle = rgba(botSh, 0.58);
      ctx.fillRect(x, 35, 1, H - 35);
      ctx.fillStyle = rgba(botHi, 0.22);
      ctx.fillRect(x + 2, 35, 1, H - 35);
    }
  } else {
    ctx.fillStyle = rgba(botSh, 0.50);
    ctx.fillRect(cx - 1, 35, 2, 7);
    ctx.fillRect(0, 49, W, 2);
    ctx.fillStyle = rgba(botHi, 0.16);
    ctx.fillRect(cx - 11, 39, 6, 10);
    ctx.fillRect(cx + 5, 39, 6, 10);
  }

  quantizePS1(ctx, W, H, 20, 0.56, 0.032, 101);
  return toPS1Tex(c);
}

/* ============================================================================
   5. PURE-CODE PS1 SHOES & HAT TEXTURES (32x32)
   ============================================================================ */
export const SHOE_DEFS = {
  shoes01: { label: "Classic Sneakers", body: "#2c333d", sole: "#cfccc6", accent: "#1e232b", laces: true },
  shoes02: { label: "Leather Loafers",  body: "#362318", sole: "#1a1310", accent: "#261811", laces: false },
  shoes03: { label: "Dark Flats",       body: "#1c1a1e", sole: "#100e12", accent: "#2d2a30", laces: false },
  shoes04: { label: "Ankle Boots",      body: "#422d1f", sole: "#191513", accent: "#291b13", laces: true },
  shoes05: { label: "Work Boots",       body: "#6b4a2b", sole: "#221e1b", accent: "#45301b", laces: true },
  shoes06: { label: "White Sneakers",   body: "#c4c0b8", sole: "#dcdad4", accent: "#283345", laces: true }
};

export function paintShoesTexture(id) {
  const def = SHOE_DEFS[id] || SHOE_DEFS.shoes01;
  const W = 32, H = 32;
  const c = makeCanvas(W, H), ctx = c.getContext("2d");
  const body = hexToRgb(def.body), sole = hexToRgb(def.sole), acc = hexToRgb(def.accent);
  ctx.fillStyle = rgba(body, 1);
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = rgba(sole, 1);
  ctx.fillRect(0, 0, 5, H);
  ctx.fillRect(W - 5, 0, 5, H);
  ctx.fillStyle = rgba(acc, 0.78);
  ctx.fillRect(6, 0, 3, H);
  ctx.fillRect(W - 9, 0, 3, H);
  if (def.laces) {
    ctx.fillStyle = "#d8d4cc";
    for (let y = 8; y < 22; y += 3) ctx.fillRect(13, y, 6, 1);
  }
  quantizePS1(ctx, W, H, 18, 0.52, 0.028, 131);
  return toPS1Tex(c);
}

export function paintHatTexture(id) {
  const W = 32, H = 32;
  const c = makeCanvas(W, H), ctx = c.getContext("2d");
  const base = id === "cap01" ? [34, 46, 64] : id === "beanie01" ? [48, 45, 42] : [48, 39, 34];
  ctx.fillStyle = rgba(base, 1);
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = rgba(mulRgb(base, 0.55), 1);
  ctx.fillRect(0, 20, W, 5);
  quantizePS1(ctx, W, H, 18, 0.52, 0.030, 149);
  return toPS1Tex(c);
}
