import { source, walker } from "./acoustics.js?v=dev";
import { BRANDS } from "./city/brands.js?v=dev";
/* Interiors (Overhauled): 20+ distinct venues + 6 new authored landmarks
   (Keys Gun & Tackle, Club Velvet, Vela Keys PD, Marlowe General ER, Salt Line
   Chop Shop, Ruelas Bait & Ice), subdivided per-vertex multi-color baked light
   pools + corner AO, variable ceiling heights, grounded multi-part furniture,
   fixed shared-material Map disposal & indoor gore cleanup, plus a complete
   indoor gameplay loop (spendable cash shop/service menus, Barber styling,
   Motel stays, gunpoint register robberies, armed clerks, indoor crime routing,
   and 2-officer MKPD breach squads). */
import * as THREE from "three";
import { flat } from "./ps1.js?v=dev";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { points, faces } from "./city/tea.js?v=dev";
import { startle } from "./reactions.js?v=dev";
import { Nav, Routines } from "./routines.js?v=dev";
import { Body, ss, SIT_DOWN, STAND_UP } from "./body.js?v=dev";
import { shotgunModel, carriedPistol } from "./weapons.js?v=dev";
import { difficulty } from "./dispatch.js?v=dev";
import { AttackTokens } from "../lge/ai.js?v=dev";

const _iv0 = new THREE.Vector3(), _iv1 = new THREE.Vector3(), _iv2 = new THREE.Vector3(), _iv3 = new THREE.Vector3();
const _ivLook = new THREE.Vector3(), _ivEye = new THREE.Vector3();
const _iUp = new THREE.Vector3(0, 1, 0), _iZ = new THREE.Vector3(0, 0, 1);
const _iHit = { t: 1, hit: null };
let _phoneAssets = null;

const CHANNELS = [
  { n: 2, name: "WMK 6", list: ["news", "cola"] },
  { n: 4, name: "SPIN CITY", list: ["spin", "lawyer"] },
  { n: 6, name: "PIER PATROL", list: ["gull", "cola"] },
  { n: 11, name: "SEAGRAPE CLASSICS", list: ["movie"] },
  { n: 13, name: "AFTER HOURS", list: ["lawyer", "cola"] }
];
const TV0 = Math.random() * 100000, TVCLOCK = () => TV0 + performance.now() / 1000;

const ORIGIN = { x: 4200, z: 4200 };
const rng = (seed) => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const C = (h) => new THREE.Color(h);
const STORES = ["store", "liquor", "pharmacy", "hardware", "pawn", "surf", "checks"];
// Convenience stores (bodegas, gas-station marts, liquor marts) get the dedicated realistic build
const CONV = ["store", "liquor"];
// Building alarm profiles: hospital = Code Silver red flashing lights + distorted PA; bell = hold-up bell; klaxon = commercial security siren
const ALARM_TYPE = {
  hospital: "hospital",
  store: "bell", liquor: "bell", pharmacy: "bell", hardware: "bell", pawn: "bell", surf: "bell", checks: "bell", gunshop: "bell", baitshop: "bell",
  precinct: "klaxon", bank: "siren", hotel: "klaxon", office: "klaxon", club: "klaxon", bar: "klaxon", diner: "klaxon", cafe: "klaxon", theatre: "klaxon", hall: "klaxon", warehouse: "klaxon", garage: "klaxon"
};
const CRIME_LEVEL = { shots: 1, assault: 1, alarm: 2, murder: 2, copassault: 2, copkill: 3 };
const HOSPITAL_PA_TEXT = "CODE SILVER, LOCKDOWN, LOCKDOWN, LOCKDOWN";
const _RED_LIGHT = new THREE.Color("#ff1c14");
const _AMBER_LIGHT = new THREE.Color("#ff4a18");

export const LABEL = {
  home: "Home", store: "Bodega", liquor: "Keys Liquor", pharmacy: "Pharmacy", hardware: "Hardware",
  pawn: "Pawn & Loan", surf: "Surf Shop", checks: "Checks Cashed", cafe: "Seabreeze Café",
  diner: "Nite Owl Diner", bar: "Dive Bar", laundry: "Laundromat", barber: "Barber Shop",
  hotel: "Hotel", motel: "Seagrape Motor Inn", apartment: "Apartments", office: "Lobby",
  warehouse: "Warehouse", garage: "Salt Line Customs", house: "House", hall: "Longshore Hall",
  theatre: "Palm Square Theatre", gunshop: "Keys Gun & Tackle", club: "Club Velvet",
  precinct: "Vela Keys PD", hospital: "Marlowe General ER", baitshop: "Ruelas Bait & Ice", bank: "Keys Federal"
};

const GREET = {
  store: ["Evening. Let me know if you need anything.", "Grab a cold drink, register's in the back."],
  liquor: ["Top shelf's locked after nine.", "Keep your hands where I can see 'em."],
  pharmacy: ["Prescriptions are at the back.", "Bandages and medkits right at the counter."],
  hardware: ["Whatever you're fixing, we've got it.", "Paint's on aisle two."],
  pawn: ["Buying or selling?", "Everything's got a story. Most of them sad."],
  surf: ["Waves are flat till Thursday.", "Wax is on the counter."],
  checks: ["Two forms of ID.", "No personal checks over five hundred."],
  bank: ["Welcome to Keys Federal. Next window, please.", "Good day. Deposit or withdrawal?"],
  cafe: ["Espresso's fresh. Have a seat.", "Pastries came out ten minutes ago."],
  diner: ["Sit anywhere, hon. Pie's on the board.", "Kitchen's still open."],
  bar: ["What'll it be?", "Last call's in an hour. Don't start trouble."],
  laundry: ["Machine four eats quarters.", "Change machine's busted."],
  barber: ["Take a seat. Looking for a fresh cut?", "Just a trim or a whole new color?"],
  hotel: ["Good evening. Checking in?", "Rooms are quiet tonight."],
  motel: ["Vacancy's on, eighty bucks a night.", "Ice machine's down the walkway."],
  apartment: ["Who let you in?", "Hey, this is my place."],
  office: ["Building's closed. Sign in at the desk.", "Can I help you?"],
  house: ["Uh, can I help you?", "You got the wrong house."],
  hall: ["Meeting's Tuesday.", "Members only, friend."],
  theatre: ["Show's already started.", "Find a seat, quietly."],
  gunshop: ["Looking for iron, shells, or Kevlar?", "Everything's legal till you walk out the door."],
  club: ["VIP's in the back. Keep it moving.", "Drink specials at the bar, sweetheart."],
  precinct: ["Vela Keys PD. State your business.", "Don't touch the holding cells."],
  hospital: ["Triage desk. Need stitching up?", "Patch-up's a hundred twenty, cash upfront."],
  garage: ["Shop's busy. Don't lean on the lift.", "Parts and work are cash only.", "Want the car done? Drive it up to the door."],
  baitshop: ["Fresh shrimp and cold ice.", "Storm's rolling in off the shelf, careful out there."]
};

const HEIGHT_BY_KIND = {
  warehouse: 5.0, garage: 4.6, theatre: 4.8, club: 4.3, hall: 4.2,
  hotel: 3.9, hospital: 3.6, precinct: 3.6, gunshop: 3.4, bank: 4.4
};

// Shop & service catalog per venue kind (spendable cash loop!)
const SHOP_MENUS = {
  hardware: {
    title: "HARDWARE",
    items: [
      { id: "mask", label: "Knit Ski Mask (goes on by itself when you're up to no good)", price: 40 },
      { id: "heal_18", label: "Cold Water & Jerky (+18 HP)", price: 7 }
    ]
  },
  surf: {
    title: BRANDS.brinebird.sign,
    items: [
      { id: "mask", label: "Neoprene Face Mask (goes on by itself when you're up to no good)", price: 55 },
      { id: "heal_18", label: "Coconut Water (+18 HP)", price: 6 }
    ]
  },
  gunshop: {
    title: "KEYS GUN & TACKLE",
    items: [
      { id: "ammo_pistol", label: "9mm Pistol Box (+36 rounds)", price: 45 },
      { id: "ammo_shotgun", label: "12-Gauge Buckshot (+16 shells)", price: 65 },
      { id: "armor_full", label: "Tactical Kevlar Vest (100% Armor)", price: 250 },
      { id: "armor_half", label: "Light Kevlar Insert (+50% Armor)", price: 140 },
      { id: "buy_shotgun", label: "Pump-Action Shotgun", price: 450 },
      { id: "buy_bat", label: "Aluminum Bat", price: 85 }
    ]
  },
  store: {
    title: "BODEGA COUNTER",
    items: [
      { id: "heal_18", label: "Cold Tide Cola (+18 HP)", price: 8 },
      { id: "heal_35", label: "Cuban Sandwich (+35 HP)", price: 16 },
      { id: "heal_65", label: "Emergency First-Aid Pack (+65 HP)", price: 45 }
    ]
  },
  liquor: {
    title: "KEYS LIQUOR",
    items: [
      { id: "heal_20", label: "Cold Lager (+20 HP)", price: 12 },
      { id: "heal_35", label: "Spiced Rum Flask (+35 HP)", price: 24 },
      { id: "heal_55", label: "Counter Snack & Tonic (+55 HP)", price: 36 }
    ]
  },
  baitshop: {
    title: "RUELAS BAIT & ICE",
    items: [
      { id: "heal_18", label: BRANDS.sunspoke.label+" (+18 HP)", price: 8 },
      { id: "heal_40", label: "Smoked Fish Melt (+40 HP)", price: 18 },
      { id: "ammo_shotgun", label: "Marine Flare / 12G Shells (+12)", price: 55 }
    ]
  },
  diner: {
    title: "NITE OWL DINER",
    items: [
      { id: "heal_18", label: "Black Coffee (+18 HP)", price: 6 },
      { id: "heal_35", label: "Key Lime Pie (+35 HP)", price: 12 },
      { id: "heal_65", label: "Midnight Burger Plate (+65 HP)", price: 22 }
    ]
  },
  cafe: {
    title: "SEABREEZE CAFÉ",
    items: [
      { id: "heal_18", label: "Cortadito Espresso (+18 HP)", price: 6 },
      { id: "heal_35", label: "Guava Pastelito (+35 HP)", price: 11 },
      { id: "heal_55", label: "Pressed Deli Sub (+55 HP)", price: 18 }
    ]
  },
  bar: {
    title: "BAR TAB",
    items: [
      { id: "heal_20", label: "Draft Beer (+20 HP)", price: 9 },
      { id: "heal_40", label: "House Whiskey & Peanuts (+40 HP)", price: 16 },
      { id: "cool_1", label: "Bribe Regulars (Cool 1★ Heat)", price: 120 }
    ]
  },
  club: {
    title: "CLUB VELVET BAR",
    items: [
      { id: "heal_30", label: "Neon Cocktail (+30 HP)", price: 18 },
      { id: "heal_65", label: "VIP Bottle Service (+65 HP)", price: 45 },
      { id: "cool_1", label: "Lay Low in VIP (Cool 1★ Heat)", price: 150 }
    ]
  },
  pharmacy: {
    title: "MARLOWE PHARMACY",
    items: [
      { id: "heal_45", label: "Sterile Bandages (+45 HP)", price: 25 },
      { id: "heal_100", label: "Trauma Medkit (Full 100 HP)", price: 75 }
    ]
  },
  hospital: {
    title: "MARLOWE GENERAL ER",
    items: [
      { id: "heal_100", label: "ER Stitch-Up & IV (Full 100 HP)", price: 95 },
      { id: "armor_half", label: "Medical Rib Brace (+35% Armor)", price: 110 }
    ]
  },
  barber: {
    title: "BARBER CHAIR",
    items: [
      { id: "hair_next", label: "Next Hairstyle ($35)", price: 35 },
      { id: "hair_dark", label: "Dye Jet Black ($30)", price: 30 },
      { id: "hair_auburn", label: "Dye Coastal Auburn ($30)", price: 30 },
      { id: "hair_blonde", label: "Bleach Sun Blonde ($30)", price: 30 },
      { id: "hair_silver", label: "Dye Ghost Silver ($30)", price: 30 }
    ]
  },
  motel: {
    title: "SEAGRAPE MOTOR INN",
    items: [
      { id: "stay_motel", label: "Rent Room (Full Heal, +6h, Cool Heat)", price: 80 }
    ]
  },
  hotel: {
    title: "HOTEL FRONT DESK",
    items: [
      { id: "stay_hotel", label: "Book Suite (Full Heal, +6h, Cool Heat)", price: 140 }
    ]
  },
  pawn: {
    title: "PAWN & LOAN",
    items: [
      { id: "pawn_sell", label: "Fence Loose Valuables (+$140)", price: 0 },
      { id: "ammo_pistol", label: "Surplus 9mm Box (+24 rounds)", price: 40 },
      { id: "buy_bat", label: "Pawned Bat", price: 70 }
    ]
  },
  garage: {
    title: "SALT LINE CUSTOMS",
    items: [
      { id: "armor_half", label: "Welded Scrap Plate (+40% Armor)", price: 120 },
      { id: "cool_1", label: "Swap Plates / Lay Low (Cool Heat)", price: 140 }
    ]
  }
};

/* ---- textures ---- */
const TEX = {};
const IMG = new Set(["checker", "tile", "walltile", "plank", "carpet", "bluecarpet", "concrete", "paint", "wood", "brick", "metal", "wooddark", "woodlight", "steel", "crate", "parquet", "door",
  "cs_floor", "cs_block", "cs_ceiling", "cs_checker", "cs_mat", "cs_diamond", "cs_laminate", "cs_concrete"]);
// Procedural PS1 packaging art: drawn near-white so vertex colour tints each product its brand colour
const TEXSZ = { cigs: 64, lotto: 64, mags: 64, liquorwall: 64 };
const TL = new THREE.TextureLoader();
function tex(name) {
  if (TEX[name]) return TEX[name];
  if (IMG.has(name)) {
    const t = TL.load(new URL("../assets/tex/" + name + ".png", import.meta.url).href);
    t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return (TEX[name] = t);
  }
  const S = TEXSZ[name] || 32, c = document.createElement("canvas"); c.width = c.height = S; const g = c.getContext("2d"); let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const fill = (col) => { g.fillStyle = col; g.fillRect(0, 0, S, S); };
  const rect = (col, x, y, w, h) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
  const noise = (a) => { for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(${r() < 0.5 ? "0,0,0" : "255,255,255"},${a * r()})`; g.fillRect((r() * 32) | 0, (r() * 32) | 0, 1, 1); } };
  switch (name) {
    case "stripe": fill("#d8ccb0"); for (let x = 0; x < 32; x += 8) { g.fillStyle = "#b5a484"; g.fillRect(x, 0, 3, 32); } noise(0.06); break;
    case "damask": fill("#4c181e"); for (let y = 0; y < 32; y += 16) for (let x = 0; x < 32; x += 16) { g.fillStyle = "#622228"; g.beginPath(); g.arc(x + 8, y + 8, 5, 0, 6.3); g.fill(); g.fillStyle = "#3c1216"; g.fillRect(x + 7, y + 2, 2, 12); } break;
    case "clubfloor": fill("#14101c"); for (let y = 0; y < 32; y += 8) for (let x = 0; x < 32; x += 8) { g.fillStyle = (x + y) % 16 ? "#221630" : "#1a2838"; g.fillRect(x + 1, y + 1, 6, 6); } noise(0.08); break;
    case "clubwall": fill("#1c1424"); for (let x = 0; x < 32; x += 4) { g.fillStyle = "rgba(255,255,255,.06)"; g.fillRect(x, 0, 1, 32); } noise(0.09); break;
    case "hospitaltile": fill("#cfe0e2"); g.fillStyle = "rgba(30,70,80,.14)"; for (let k = 0; k < 32; k += 8) { g.fillRect(0, k, 32, 1); g.fillRect(k, 0, 1, 32); } noise(0.05); break;
    case "cream": fill("#e4dac6"); for (let i = 0; i < 110; i++) { g.fillStyle = `rgba(${r() < 0.5 ? "110,90,65" : "255,255,255"},${0.07 * r()})`; g.fillRect((r() * 32) | 0, (r() * 32) | 0, 2, 2); } break;
    case "pack": fill("#bebebe"); g.fillStyle = "#525252"; g.fillRect(0, 0, 32, 5); g.fillStyle = "#f4f4f4"; g.fillRect(0, 11, 32, 12); g.fillStyle = "#262626"; for (let x = 4; x < 28; x += 3 + ((r() * 3) | 0)) g.fillRect(x, 15 + ((r() * 2) | 0), 2, 1); g.fillRect(6, 19, 20, 1); g.fillStyle = "#e0e0e0"; g.fillRect(3, 26, 6, 3); break;
    case "bottle": fill("#b0b0b0"); g.fillStyle = "#f4f4f4"; g.fillRect(0, 12, 32, 10); g.fillStyle = "#343434"; g.fillRect(12, 0, 8, 6); g.fillRect(8, 16, 16, 2); g.fillStyle = "rgba(255,255,255,.45)"; g.fillRect(5, 6, 2, 24); break;
    case "fabric": fill("#cccac4"); for (let y = 0; y < 32; y += 2) for (let x = (y / 2) % 2; x < 32; x += 2) { g.fillStyle = "rgba(0,0,0,.09)"; g.fillRect(x, y, 1, 1); } noise(0.13); g.fillStyle = "rgba(0,0,0,.2)"; g.fillRect(0, 31, 32, 1); break;
    case "peg": fill("#9c9890"); g.fillStyle = "#3a3834"; for (let y = 2; y < 32; y += 4) for (let x = 2; x < 32; x += 4) g.fillRect(x, y, 1, 1); break;
    case "ceil": fill("#d6d2c8"); g.fillStyle = "rgba(0,0,0,.16)"; g.fillRect(0, 0, 32, 1); g.fillRect(0, 0, 1, 32); for (let i = 0; i < 55; i++) { g.fillStyle = "rgba(0,0,0,.14)"; g.fillRect((r() * 32) | 0, (r() * 32) | 0, 1, 1); } break;
    case "chips": // foil snack bag: crimped seals, crinkle glints, logo burst and product window
      fill("#e6e6e6"); rect("#9a9a9a", 0, 0, 32, 3); rect("#9a9a9a", 0, 29, 32, 3);
      for (let x = 0; x < 32; x += 2) { rect("#7a7a7a", x, 1, 1, 1); rect("#7a7a7a", x, 30, 1, 1); }
      g.fillStyle = "#ffffff"; g.beginPath(); g.ellipse(16, 11, 12, 6, -0.2, 0, 6.3); g.fill();
      rect("#3a3a3a", 7, 9, 18, 2); rect("#3a3a3a", 10, 13, 12, 1);
      g.fillStyle = "#c8b070"; g.beginPath(); g.ellipse(16, 22, 8, 4, 0, 0, 6.3); g.fill();
      for (let i = 0; i < 14; i++) rect(`rgba(255,255,255,${0.3 + r() * 0.5})`, (r() * 30) | 0, 3 + ((r() * 25) | 0), 2, 1);
      break;
    case "cereal": // printed carton front
      fill("#dcdcdc"); rect("#ffffff", 0, 0, 32, 9); rect("#2a2a2a", 3, 2, 26, 4); rect("#ffffff", 5, 3, 22, 2);
      g.fillStyle = "#f4f0e0"; g.beginPath(); g.arc(16, 21, 8, 0, 6.3); g.fill(); g.fillStyle = "#c8a050"; for (let i = 0; i < 9; i++) { g.beginPath(); g.arc(11 + r() * 10, 18 + r() * 6, 1.6, 0, 6.3); g.fill(); }
      rect("#5a5a5a", 0, 30, 32, 2); rect("#ffffff", 22, 11, 8, 5); break;
    case "can": // soda / beer can row: rims, logo band, specular stripe
      fill("#d4d4d4"); rect("#9c9c9c", 0, 0, 32, 3); rect("#8a8a8a", 0, 29, 32, 3);
      rect("#ffffff", 0, 11, 32, 8); rect("#2a2a2a", 0, 13, 32, 1); rect("#2a2a2a", 0, 17, 32, 1);
      for (let x = 0; x < 32; x += 8) { rect("rgba(255,255,255,.55)", x + 2, 3, 1, 26); rect("rgba(0,0,0,.25)", x + 6, 3, 2, 26); }
      break;
    case "jug": // milk / juice jug
      fill("#f2f2f2"); rect("#bcbcbc", 12, 0, 8, 5); rect("#ffffff", 3, 12, 26, 12); rect("#4a4a4a", 6, 15, 20, 2); rect("#7a7a7a", 9, 19, 14, 1); rect("rgba(0,0,0,.12)", 26, 5, 6, 27); break;
    case "candy": // candy bar row in a counter tray
      fill("#5a5a5a"); for (let x = 0; x < 32; x += 4) { const k = [208, 236, 172, 250, 190][(r() * 5) | 0]; rect(`rgb(${k},${k},${k})`, x, 2, 3, 28); rect("#ffffff", x, 12, 3, 3); rect("#1a1a1a", x, 0, 4, 2); } break;
    case "cigs": { // tobacco power wall: rows of real-looking pack faces in tracks
      fill("#1a1a1c"); const P = [["#e8e4dc", "#c41e24"], ["#e8e4dc", "#c8a040"], ["#2c5a34", "#e8e4dc"], ["#e8e4dc", "#2f5d9c"], ["#1c1c1c", "#c8a040"], ["#e8e4dc", "#4a8a54"], ["#8a1a1a", "#e8e4dc"], ["#3a7ab0", "#e8e4dc"]];
      for (let y = 0; y < 64; y += 16) { rect("#8a8a8e", 0, y + 14, 64, 2); for (let x = 1; x < 64; x += 8) { const [a, b] = P[(r() * P.length) | 0]; rect(a, x, y + 2, 6, 12); rect(b, x, y + 2, 6, 5); rect("rgba(255,255,255,.7)", x + 1, y + 9, 4, 1); rect("#f8f8f8", x + 1, y + 14, 5, 2); } }
      break; }
    case "liquorwall": { // back-bar fifths and handles on mirrored shelves
      fill("#0c0a0a"); const B = ["#6a2a10", "#a85a1c", "#c8a040", "#2a4a2a", "#d8d8d0", "#3a1a1a", "#7aa2b8"];
      for (let y = 0; y < 64; y += 16) { rect("#5a4a3a", 0, y + 14, 64, 2); for (let x = 1; x < 64; x += 5) { const c2 = B[(r() * B.length) | 0], h = 8 + ((r() * 4) | 0); rect(c2, x, y + 14 - h, 4, h); rect(c2, x + 1, y + 14 - h - 3, 2, 3); rect("#f0e8d8", x, y + 14 - h + 3, 4, 3); rect("rgba(255,255,255,.45)", x, y + 14 - h, 1, h); } }
      break; }
    case "lotto": { // scratch-off ticket dispenser fronts
      fill("#101014"); const L = ["#ffcc22", "#22c8ff", "#ff3a7a", "#5aff6a", "#ff8a22", "#b06aff"];
      for (let y = 0; y < 64; y += 21) for (let x = 0; x < 64; x += 16) { const c2 = L[(r() * L.length) | 0]; rect(c2, x + 1, y + 1, 14, 19); rect("#ffffff", x + 3, y + 3, 10, 4); rect("#1a1a1a", x + 4, y + 4, 8, 2); rect("#c8c8c8", x + 3, y + 10, 10, 7); rect("#7a7a7a", x + 1, y + 19, 14, 1); }
      break; }
    case "mags": { // magazine / newspaper rack covers
      fill("#2a2a2a"); for (let x = 0; x < 64; x += 16) for (let y = 0; y < 64; y += 32) { const c2 = ["#c41e24", "#e8e4dc", "#2f5d9c", "#d8a020", "#1a1a1a"][(r() * 5) | 0]; rect(c2, x + 1, y + 1, 14, 30); rect("#ffffff", x + 2, y + 2, 12, 5); rect("#c8a890", x + 4, y + 10, 8, 14); rect("#1a1a1a", x + 2, y + 26, 10, 1); rect("#1a1a1a", x + 2, y + 28, 7, 1); }
      break; }
    case "price": // shelf-edge price channel with tags
      fill("#f4f2ea"); rect("#c8c4b8", 0, 0, 32, 2); for (let x = 2; x < 32; x += 10) { rect(r() < 0.25 ? "#ffd040" : "#ffffff", x, 4, 7, 9); rect("#1a1a1a", x + 1, 6, 5, 2); rect("#c41e24", x + 1, 10, 3, 1); } rect("#9a968a", 0, 14, 32, 2); break;
    case "case": // 12-pack / 24-pack cardboard case art
      fill("#e0e0e0"); rect("#ffffff", 0, 6, 32, 12); rect("#2a2a2a", 3, 8, 26, 3); rect("#5a5a5a", 6, 13, 20, 2); for (let x = 2; x < 32; x += 6) { g.fillStyle = "#bcbcbc"; g.beginPath(); g.arc(x + 2, 25, 2.4, 0, 6.3); g.fill(); } rect("rgba(0,0,0,.25)", 0, 30, 32, 2); break;
    case "troffer": // 2x4 fluorescent panel with prismatic lens + tube shadows
      fill("#ffffff"); for (let y = 0; y < 32; y += 2) for (let x = (y / 2) % 2; x < 32; x += 2) rect("rgba(200,210,220,.35)", x, y, 1, 1); rect("rgba(160,170,185,.55)", 0, 10, 32, 2); rect("rgba(160,170,185,.55)", 0, 21, 32, 2); rect("#9a9ea8", 0, 0, 32, 1); rect("#9a9ea8", 0, 31, 32, 1); rect("#9a9ea8", 0, 0, 1, 32); rect("#9a9ea8", 31, 0, 1, 32); break;
    default: fill("#ffffff");
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return (TEX[name] = t);
}

// A sign's text. o.h sets the type scale (big / small are pixels of it); the width is picked when the sign's shape
// is known (plaque() and the loose quads below call userData.fit), so letters are never stretched.
function board(lines, o = {}) {
  const c = document.createElement("canvas"), g = c.getContext("2d"), h = o.h || 32;
  const draw = (w, k) => {
    c.width = Math.round(w * k); c.height = Math.round(h * k); g.setTransform(k, 0, 0, k, 0, 0);
    g.fillStyle = o.bg || "#1a1a1e"; g.fillRect(0, 0, w, h); if (o.border) { g.strokeStyle = o.border; g.lineWidth = 2; g.strokeRect(1, 1, w - 2, h - 2); }
    g.fillStyle = o.fg || "#f4e9d2"; g.textAlign = "center"; g.textBaseline = "middle";
    lines.forEach((l, i) => {
      let px = i === 0 ? o.big || 11 : o.small || 7; const font = () => { g.font = `bold ${px}px Arial Narrow, Arial, sans-serif`; };
      font(); const over = g.measureText(l).width / ((w - 6) * 1.15); if (over > 1) { px /= over; font(); }   // a long line gets smaller, not squashed flat
      g.fillText(l, w / 2, (i + 0.5) * h / lines.length + (i === 0 ? 0 : 1), w - 6);
    });
  };
  draw(o.w || 64, 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4;
  t.userData.fit = (aspect) => { delete t.userData.fit; const w = h * Math.max(0.125, Math.min(10, aspect)); draw(w, Math.min(2, 384 / w)); };   // at most 384 px wide
  return t;
}

/* A room's small printed textures go on shared sheets, so its signs take two draws (lit and glowing) instead of one each,
   and its stock two instead of one per kind of packet. A layer whose UVs tile past 0..1 keeps its own texture. */
const PRINTED = ["pack", "chips", "cereal", "can", "jug", "candy", "bottle", "case", "lotto", "troffer"];
let PRODUCTS = null;
// canvases in rows on one, each with a gutter of its own edge pixels so filtering never pulls in a neighbour
function sheet(images, W, g) {
  const at = []; let x = 0, y = 0, row = 0;
  for (const k of [...images.keys()].sort((a, b) => images[b].height - images[a].height)) {
    const { width: w, height: h } = images[k];
    if (x + w + g * 2 > W) { x = 0; y += row; row = 0; }
    at[k] = [x + g, y + g]; x += w + g * 2; row = Math.max(row, h + g * 2);
  }
  const c = document.createElement("canvas"); c.width = W; c.height = THREE.MathUtils.ceilPowerOfTwo(y + row); const q = c.getContext("2d");
  images.forEach((im, k) => {
    const [px, py] = at[k], w = im.width, h = im.height;
    for (const [sx, sw, dx, dw] of [[0, 1, px - g, g], [0, w, px, w], [w - 1, 1, px + w, g]])
      for (const [sy, sh, dy, dh] of [[0, 1, py - g, g], [0, h, py, h], [h - 1, 1, py + h, g]]) q.drawImage(im, sx, sy, sw, sh, dx, dy, dw, dh);
  });
  return { c, at };
}
// move one layer's triangles into a sheet's layer, its UVs squeezed into its own patch
function patch(into, L2, im, [px, py], S) {
  for (let k = 0; k < L2.p.length; k++) { into.p.push(L2.p[k]); into.c.push(L2.c[k]); }
  for (let k = 0; k < L2.u.length; k += 2) into.u.push((px + L2.u[k] * im.width) / S.width, (S.height - py - im.height + L2.u[k + 1] * im.height) / S.height);
}
function toSheets(layers) {
  const fits = (L2) => L2.u.every((t) => t > -0.001 && t < 1.001);
  const onto = (key, map, glow) => { const k = key + (glow ? "g" : ""); if (!layers.has(k)) layers.set(k, { p: [], c: [], u: [], map, glow, key }); return layers.get(k); };
  if (!PRODUCTS) {   // drawn once, shared by every room
    const S = sheet(PRINTED.map((n) => tex(n).image), 256, 16), t = new THREE.CanvasTexture(S.c);
    t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; PRODUCTS = { t, at: S.at };
  }
  for (const [k, L2] of [...layers]) {
    const i = PRINTED.indexOf(L2.key); if (i < 0 || L2.map !== TEX[L2.key] || !fits(L2)) continue;
    layers.delete(k); patch(onto("products", PRODUCTS.t, L2.glow), L2, L2.map.image, PRODUCTS.at[i], PRODUCTS.t.image);
  }
  const signs = [...layers].filter(([, L2]) => L2.key.startsWith("board") && L2.map?.image?.getContext && fits(L2));
  if (signs.length < 2) return;
  const imgs = signs.map(([, L2]) => L2.map.image);
  let W = THREE.MathUtils.ceilPowerOfTwo(Math.max(256, ...imgs.map((i) => i.width + 8)));
  if (imgs.reduce((a, i) => a + (i.width + 8) * (i.height + 8), 0) > W * W) W *= 2;
  const S = sheet(imgs, W, 4), t = new THREE.CanvasTexture(S.c), like = signs[0][1].map;
  t.colorSpace = like.colorSpace; t.magFilter = like.magFilter; t.minFilter = like.minFilter;
  signs.forEach(([k, L2], i) => { layers.delete(k); patch(onto("boardSheet", t, L2.glow), L2, imgs[i], S.at[i], S.c); });
}

export class Interiors {
  constructor(o) {
    Object.assign(this, o);   // scene, world, player, rig, hud, sfx, say, npcs, peds, police, vehicles, arsenal, playerLife, advanceTime, gore, fx, root
    this.list = this.world.entrances || []; this.inside = null; this.fadeT = 0; this.solid = []; this.group = null; this.heightAt0 = this.world.heightAt;
    this.fadeEl = document.createElement("div"); this.fadeEl.className = "fade"; this.root.appendChild(this.fadeEl);
    this.prompt = document.createElement("div"); this.prompt.className = "prompt doorp"; this.prompt.innerHTML = "<kbd>E</kbd><span></span>"; this.root.appendChild(this.prompt);
    // These small textures are shared across rooms. Start fetching before
    // the first fade so doors and floors do not flash black on entry.
    for (const name of IMG) tex(name);
    this.mats = new Map(); this.people = []; this.fans = []; this.tvs = []; this.watch = null;
    this.shopMenu = null; this.breachCops = [];
    this.breachTokens = new AttackTokens(2); this._copGuns = [];
    this.home = this.list.find((e) => e.home) || null;
  }
  mat(key, map, glow) {
    const k = key + (glow ? ":g" : ""); if (this.mats.has(k)) return this.mats.get(k);
    const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, map: map || null, toneMapped: !glow, ...flat() });
    this.mats.set(k, m); return m;
  }
  exitNear() {
    const ex = this.inside?.exit, p = this.player.pos;
    return !!ex && Math.hypot(p.x-ex.x, p.z-ex.z) < 1.5;
  }
  preferInteraction(at) {
    const p = this.player.pos;
    const nearer = q => q && Math.hypot(p.x-q.x, p.z-q.z) <= Math.hypot(p.x-at.x, p.z-at.z) + .25;
    if (!this.inside) return nearer(this.near());
    if (this.exitNear() || nearer(this.counterNear()) || nearer(this.grabNear())) return true;
    const local = this.life?.near() || this.seatNear();
    return !!local && nearer({ x:this.inside.ox+local.x, z:this.inside.oz+local.z });
  }
  near() {
    const P = this.player.pos;
    if (this.inside) { const ex = this.inside.exit; return this.exitNear() ? { exit: true, x: ex.x, z: ex.z } : null; }
    let best = null, bd = 1.9;
    for (const e of this.list) { const d = Math.hypot(P.x - e.x, P.z - e.z); if (d < bd) { bd = d; best = e; } }
    return best;
  }
  saved(e) {
    const k = e.x.toFixed(1) + "," + e.z.toFixed(1);
    this.memory = this.memory || new Map();
    let st = this.memory.get(k);
    if (!st) this.memory.set(k, st = { bodies: [], dead: new Set(), gore: null, holes: null, robbedAt: -1e9, pawnAt: -1e9 });
    return st;
  }
  save(e) {
    const st = this.saved(e);
    for (const pd of this.people) if (pd.dead && !pd.breachCop) {
      if (pd.rag) { for (let i = 0; i < 150 && pd.rag.step(1 / 30); i++); pd.rag.pose(); }
      st.bodies.push(bakeBody(pd.h.group)); st.dead.add(pd.spotKey);
    }
    for (const b of st.bodies) this.scene.remove(b);
    if (this.gore && this.gore.snapshotNear) st.gore = this.gore.snapshotNear(ORIGIN.x, ORIGIN.z, 60);
    if (this.fx && this.fx.snapshotNear) st.holes = this.fx.snapshotNear(ORIGIN.x, ORIGIN.z, 60);
  }
  restore(st) {
    for (const b of st.bodies) this.scene.add(b);
    if (st.gore && this.gore && this.gore.restore) this.gore.restore(st.gore);
    if (st.holes && this.fx && this.fx.restore) this.fx.restore(st.holes);
  }

  /* ---- Shop / Service Menu UI ---- */
  counterNear() {
    const I = this.inside; if (!I || !SHOP_MENUS[I.kind] || this.shopMenu || I.rob || I.alarmed) return null;
    const wk = this.people.find((q) => q.worker && !q.dead && !q.incap && !q.armed && !q.surrender);
    if (!wk) return null;
    const P = this.player.pos, wp = wk.h.group.position;
    if (Math.hypot(P.x - wp.x, P.z - wp.z) < 2.4) return { x: wp.x, z: wp.z, wk, menu: SHOP_MENUS[I.kind] };
    return null;
  }
  openShop(menu) {
    this.closeShop();
    const el = document.createElement("div");
    el.className = "shop-menu";
    el.style.cssText = "position:absolute;right:5%;top:50%;transform:translateY(-50%);min-width:300px;background:rgba(10,12,16,.88);border-left:4px solid #e0b040;padding:16px 18px;font:600 14px/1.35 Archivo,Arial,sans-serif;color:#f5efe4;z-index:32;box-shadow:0 12px 32px rgba(0,0,0,.6)";
    this.root.appendChild(el);
    this.shopMenu = { el, menu, sel: 0 };
    this.renderShop();
  }
  closeShop() {
    if (this.shopMenu) { this.shopMenu.el.remove(); this.shopMenu = null; }
  }
  renderShop() {
    const S = this.shopMenu; if (!S) return;
    const cash = this.hud ? this.hud.cash : 0;
    S.el.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:10px">
      <b style="font:800 13px/1 Chivo,Arial;letter-spacing:.14em;color:#e0b040">${S.menu.title}</b>
      <span style="font:700 13px/1 monospace;color:#7ce08a">$${cash.toLocaleString("en-US")}</span></div>` +
      S.menu.items.map((it, i) => {
        const can = cash >= it.price;
        const pTxt = it.price > 0 ? "$" + it.price : "SELL";
        return `<div style="display:flex;justify-content:space-between;gap:16px;padding:7px 10px;margin:2px 0;${i === S.sel ? "background:rgba(224,176,64,.24);color:#fff" : "opacity:" + (can ? ".82" : ".42")}"><span>${i === S.sel ? "\u25b8 " : ""}${it.label}</span><b>${pTxt}</b></div>`;
      }).join("") +
      `<div style="margin-top:10px;font:600 11px/1.5 Archivo,Arial;opacity:.75"><kbd>W</kbd> <kbd>S</kbd> Browse &nbsp; <kbd>E</kbd> Buy &nbsp; <kbd>Space</kbd> / <kbd>Esc</kbd> Close</div>`;
  }
  // A completed purchase is charged exactly once. The prop only illustrates
  // the transaction and cannot award or deduct cash if the room is unloaded.
  exchange(receiving = false) {
    const I = this.inside, wk = this.people.find(p => p.worker && !p.dead && !p.incap);
    if (!I || !wk || !this.group || this.grab) return;
    this.closeShop();
    const wp = wk.h.group.position, P = this.player.pos;
    const target = P.clone().lerp(wp, .5);
    // Pass beside the register rather than through its display.
    if (I.till && Math.abs(target.x-I.till.x)<.36) target.x = I.till.x + .38;
    target.y = Math.max(1.2,(I.till?.y || 0)+.17);
    if (!I.notes) {
      I.notes = new THREE.Mesh(new THREE.BoxGeometry(.155,.019,.074), new THREE.MeshLambertMaterial({color:0x98ae81}));
      const band = new THREE.Mesh(new THREE.BoxGeometry(.038,.021,.076), new THREE.MeshLambertMaterial({color:0xe8deb4}));
      I.notes.add(band); this.group.add(I.notes);
    }
    I.notes.visible = false;
    this.grab = { t:0, at:.56, dur:1.16, face:wp.clone(), tgt:()=>target.clone(),
      exchange:wk, faceTarget:target, receiving, notes:I.notes, fire:()=>this.sfx.cash?.() };
  }
  buyShopItem(it) {
    if (!it || !this.hud) return;
    if (it.price > 0 && this.hud.cash < it.price) {
      this.hud.subtitle("Not enough cash.");
      if (this.sfx.dry) this.sfx.dry();
      return;
    }
    const I = this.inside, st = I ? this.saved(I.e) : null;
    const pl = this.playerLife, A = this.arsenal;
    if (it.id === "pawn_sell") {
      const now = performance.now() / 1000;
      if (st && now - (st.pawnAt || -1e9) < 90) { this.hud.subtitle("Already fenced your stash here. Come back later."); return; }
      if (st) st.pawnAt = now;
      this.hud.addCash(140);
      this.hud.subtitle("Pawned loose goods for $140.");
      if (this.sfx.click) this.sfx.click();
      this.exchange(true); return;
    }
    if (it.id === "mask" && this.heist && this.heist.hasMask) { this.hud.subtitle("You've already got a mask."); return; }
    // don't take money for something that would do nothing
    if (it.id.startsWith("heal_") && pl && pl.health >= 100) { this.hud.subtitle("You're already at full health."); return; }
    if ((it.id === "armor_full" || it.id === "armor_half") && pl && pl.armor >= 100) { this.hud.subtitle("Your vest's already full."); return; }
    if (it.price > 0) this.hud.addCash(-it.price);
    if (it.id === "mask") {
      if (this.heist) this.heist.buyMask();
      this.hud.subtitle("Mask in your pocket. It goes on when you're up to something.");
    } else if (it.id.startsWith("heal_")) {
      const amt = +it.id.split("_")[1] || 25;
      if (pl) { pl.health = Math.min(100, pl.health + amt); pl.sync(); }
      this.hud.subtitle(`Restored health (${Math.round(pl ? pl.health : 100)}%).`);
    } else if (it.id === "armor_full" || it.id === "armor_half") {
      if (pl && pl.addArmor) pl.addArmor(it.id === "armor_full" ? 100 : 50);
      this.hud.subtitle(`Kevlar vest equipped (${Math.round(pl ? pl.armor : 50)}% armor).`);
    } else if (it.id === "ammo_pistol" && A && A.slots) {
      const w = A.slots.find((x) => x && x.id === "pistol");
      if (w) { w.left = (w.left || 0) + 36; A.hudSync(); }
      this.hud.subtitle("Picked up 9mm ammunition.");
    } else if (it.id === "ammo_shotgun" && A && A.slots) {
      const w = A.slots.find((x) => x && x.id === "shotgun");
      if (w) { w.left = (w.left || 0) + 16; A.hudSync(); }
      this.hud.subtitle("Picked up 12-gauge shells.");
    } else if (it.id === "buy_shotgun" && A && A.slots) {
      const w = A.slots.find((x) => x && x.id === "shotgun");
      if (w) { w.ammo = w.mag; w.left = Math.max(w.left || 0, 24); A.equipId("shotgun"); A.hudSync(); }
      this.hud.subtitle("Pump-action shotgun loaded and ready.");
    } else if (it.id === "buy_bat" && A && A.slots) {
      A.equipId("melee");
      this.hud.subtitle("Aluminum bat equipped.");
    } else if (it.id === "cool_1") {
      if (this.police && this.police.level > 0) this.police.setLevel(Math.max(0, this.police.level - 1));
      this.hud.subtitle("Word's out to look the other way.");
    } else if (it.id === "stay_motel" || it.id === "stay_hotel") {
      if (pl) { pl.health = 100; pl.sync(); }
      if (this.advanceTime) this.advanceTime(360);
      if (this.police && this.police.level <= 2) this.police.setLevel(0);
      this.closeShop();
      this.cut(() => { this.hud.subtitle("Six hours later. Rested up and off the scanner."); });
      return;
    } else if (it.id.startsWith("hair_")) {
      this.styleHair(it.id);
    }
    if (this.sfx.click) this.sfx.click();
    if (it.price > 0) this.exchange(); else this.renderShop();
  }
  styleHair(cmd) {
    const h = this.player && this.player.human;
    if (!h || !h.update || !h.p) { this.hud.subtitle("Fresh cut, looking sharp."); return; }
    try {
      const p = JSON.parse(JSON.stringify(h.p));
      const STYLES = ["bob01", "long01", "ponytail01", "short01", "short02", "short04"];
      if (cmd === "hair_next") {
        const cur = STYLES.indexOf(p.hair);
        p.hair = STYLES[(cur + 1) % STYLES.length];
      } else if (cmd === "hair_dark") p.hairColor = "#1a1818";
      else if (cmd === "hair_auburn") p.hairColor = "#6e2e1e";
      else if (cmd === "hair_blonde") p.hairColor = "#d2b46c";
      else if (cmd === "hair_silver") p.hairColor = "#b8bcc4";
      h.update(p, true);
      h.group.traverse((m) => { if (m.isMesh) { m.frustumCulled = false; m.castShadow = true; } });
      this.hud.subtitle("New look locked in.");
    } catch (e) { this.hud.subtitle("Fresh trim."); }
  }
  shopKeys(input) {
    const S = this.shopMenu; if (!S) return false;
    let d = 0;
    if (input.hit("KeyW") || input.hit("ArrowUp")) d = -1;
    if (input.hit("KeyS") || input.hit("ArrowDown")) d = 1;
    if (d) { S.sel = (S.sel + d + S.menu.items.length) % S.menu.items.length; this.renderShop(); return true; }
    if (input.hit("KeyE") || input.hit("Enter")) { this.buyShopItem(S.menu.items[S.sel]); return true; }
    if (input.hit("Space") || input.hit("Backspace") || input.hit("Escape")) { this.closeShop(); return true; }
    return true;
  }

  /* ---- Indoor Crime Routing, Witness 911 / Alarm Triggering, Hospital Code Silver & Breach Squad ---- */
  reportCrime(kind, minLevel = 0) {
    const I = this.inside; if (!I || !this.police) return;
    if (kind === "shots" && I.rob && I.rob.phase !== "fight" && I.rob.phase !== "done") {
      I.rob.intim = Math.min(2.0, (I.rob.intim || 1) + 0.45);
    }
    if (I.alarmed && kind === "shots" && I.t - (I.lastCrimeT || 0) < 2.5 && !minLevel) return;
    I.alarmed = true; I.lastCrimeT = I.t;
    const lvl = Math.max(CRIME_LEVEL[kind] || 1, minLevel || 0);
    I.crimeKind = kind;
    I.pendingLevel = Math.max(I.pendingLevel || 0, lvl);

    // Explicit direct report (from an NPC finishing a 911 call or pressing the alarm)
    if (minLevel > 0) {
      this.callPoliceIn(minLevel, kind);
      return;
    }
    // If already wanted inside and a breach cop or conscious witness is alive, escalate immediately
    if (this.police.level > 0) {
      const hasWitness = this.people.some((pd) => !pd.dead && !pd.incap && !(pd.down > 0));
      if (hasWitness) this.callPoliceIn(Math.max(this.police.level, I.pendingLevel), kind);
    }
    // Otherwise: player is NOT magically wanted yet — living indoor NPCs must call it in or trigger the alarm!
  }

  callPoliceIn(targetLevel, kind, callerPd) {
    const I = this.inside; if (!I || !this.police) return;
    const n = Math.max(this.police.level || 0, targetLevel || 1);
    const wasWanted = this.police.level > 0;
    I.calledIn = true;
    if (n > this.police.level) this.police.setLevel(n);
    this.police.seen = true;
    this.police.spotFill = 1;
    this.police.evade = 0;
    this.police.searchTime = 0;
    this.police.last.set(I.e.x, 0, I.e.z);
    if (this.police.lastVel) this.police.lastVel.set(0, 0, 0);
    if (this.police.describedBy) this.police.describedBy();   // whoever called was looking right at you
    if (!I.breachStarted) {
      I.breachStarted = true;
      I.breachT = this.responseTime(I, n);
      I.breachWave = 0; I.breachT0 = I.breachT;
      const place = I.e.name || LABEL[I.kind] || "building";
      if (I.kind === "bank") {   // the bank: a real response, with the ETA on the radio and the sirens closing in
        I.approach = this.sfx.siren ? this.sfx.siren() : null;
        const eta = I.breachT > 75 ? "a minute and a half" : I.breachT > 50 ? "about a minute" : "under a minute";
        if (this.hud) this.hud.subtitle(`MKPD Radio: ${wasWanted ? "Suspect inside" : "Robbery call at"} ${place}. Units responding, ETA ${eta}.`, { priority: true });
      } else if (this.hud) {
        this.hud.subtitle(
          wasWanted
            ? `MKPD Radio: Suspect still inside ${place}. Breach squad en route!`
            : `MKPD Radio: 911 call from ${place}. Units dispatched!`,
          { priority: true }
        );
      }
    }
  }

  triggerBuildingAlarm(kind, callerPd, minLevel = 2) {
    const I = this.inside; if (!I) return;
    const aType = ALARM_TYPE[I.kind];
    if (!aType) {
      this.callPoliceIn(Math.max(1, minLevel || 1), kind || "assault", callerPd);
      return;
    }
    if (!I.alarmActive) {
      I.alarmActive = true;
      I.alarmT = 0;
      I.alarmFlash = 0;
      I.alarmTint = aType === "hospital" ? _RED_LIGHT : _AMBER_LIGHT;
      if (aType === "hospital") {
        I.alarmSfx = this.sfx.hospitalAlarm ? this.sfx.hospitalAlarm() : null;
        I.paT = 0.2;
        if (this.hud) this.hud.subtitle("Hospital Code Silver alarm triggered! Lockdown in effect!", { priority: true });
      } else if (aType === "siren") {
        I.alarmSfx = this.sfx.bankAlarm ? this.sfx.bankAlarm() : this.sfx.securityAlarm ? this.sfx.securityAlarm() : null;
        I.bellT = 1e9;   // the bank's alarm runs until you're gone (heist.js carries it outside)
        if (this.hud) this.hud.subtitle("Keys Federal's alarm is going! Police are on the way!", { priority: true });
      } else if (aType === "bell") {
        I.bell = this.sfx.alarmBell ? this.sfx.alarmBell() : null;
        I.bellT = 45;
        if (this.hud) this.hud.subtitle("Hold-up alarm triggered! Police are on the way!", { priority: true });
      } else {
        I.alarmSfx = this.sfx.securityAlarm ? this.sfx.securityAlarm() : null;
        I.bellT = 45;
        if (this.hud) this.hud.subtitle("Building security alarm triggered! Police are on the way!", { priority: true });
      }
    }
    this.callPoliceIn(Math.max(minLevel || 2, I.pendingLevel || 2), kind || "alarm", callerPd);
  }

  addAlarmBeacons(I, g, ox, oz) {
    const aType = ALARM_TYPE[I.kind];
    if (!aType) return;
    const { w, d, H, doorX } = I;
    const beacons = [];
    const isHosp = aType === "hospital";
    const positions = isHosp
      ? [
          [doorX, H - 0.14, 1.35],
          [w * 0.5, H - 0.14, d * 0.34],
          [w * 0.25, H - 0.14, d * 0.68],
          [w * 0.76, H - 0.14, d * 0.68]
        ]
      : [
          [doorX, H - 0.14, 0.85],
          ...(d > 7 ? [[w * 0.5, H - 0.14, d * 0.62]] : [])
        ];
    // every base and dome in one mesh and every halo in another: each beacon strobes by its own run of vertex colours
    const shells = [], glows = [];
    const paint = (geo, hex) => { const n = geo.attributes.position.count, a = new Float32Array(n * 3), c = new THREE.Color(hex); for (let k = 0; k < n; k++) c.toArray(a, k * 3); geo.setAttribute("color", new THREE.BufferAttribute(a, 3)); return geo; };
    let at = 0, ht = 0;
    for (let i = 0; i < positions.length; i++) {
      const [bx, by, bz] = positions[i], x = ox + bx, z = oz + bz;
      const base = paint(new THREE.CylinderGeometry(0.14, 0.16, 0.08, 8).translate(x, by, z), 0x222428);
      const dome = paint(new THREE.CylinderGeometry(0.11, 0.12, 0.14, 8).translate(x, by - 0.1, z), isHosp ? 0x440808 : 0x441808);
      const halo = paint(new THREE.SphereGeometry(isHosp ? 0.72 : 0.42, 8, 6).translate(x, by - 0.12, z), 0x000000);
      at += base.attributes.position.count;
      beacons.push({ at, n: dome.attributes.position.count, ht, hn: halo.attributes.position.count, phase: i * 1.1 });
      at += dome.attributes.position.count; ht += halo.attributes.position.count;
      shells.push(base, dome); glows.push(halo);
    }
    const merged = (list, mat) => { const geo = mergeGeometries(list); for (const q of list) q.dispose(); const m = new THREE.Mesh(geo, mat); g.add(m); return m; };
    const shell = merged(shells, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, ...flat() }));
    const halos = merged(glows, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    halos.visible = false;   // dark until the alarm goes
    // Note: no dynamic THREE.PointLights here — adding/removing PointLights forces a full WebGL shader recompile on exit!
    // Visual emergency strobe is driven by beacon domes/halos + I.light.col + blit uMoodTint with zero recompile cost.
    I.beacons = { list: beacons, shell: shell.geometry.attributes.color, halos, halo: new THREE.Color(isHosp ? 0xff1a12 : 0xff5a18) };
  }

  tickAlarmVisualsAndPa(dt) {
    const I = this.inside;
    if (!I || !I.alarmActive) {
      if (I) I.alarmFlash = 0;
      return;
    }
    I.alarmT = (I.alarmT || 0) + dt;
    const isHosp = ALARM_TYPE[I.kind] === "hospital";
    // Sharp emergency strobe pulse: hospital gets deep rhythmic Code Silver crimson flashes
    const wave = 0.5 + 0.5 * Math.sin(I.alarmT * (isHosp ? 5.8 : 8.2));
    const pulse = Math.pow(wave, isHosp ? 2.1 : 3.0);
    I.alarmFlash = isHosp ? (0.24 + pulse * 0.76) : (pulse * 0.48);
    const B = I.beacons;
    if (B) {
      const lamp = B.shell, glow = B.halos.geometry.attributes.color, h = B.halo;
      for (const b of B.list) {
        const bp = Math.pow(0.5 + 0.5 * Math.sin(I.alarmT * (isHosp ? 5.8 : 8.2) + (isHosp ? 0 : b.phase)), 2.0), o = bp * (isHosp ? 0.68 : 0.42);
        for (let k = b.at; k < b.at + b.n; k++) isHosp ? lamp.setXYZ(k, 0.26 + bp * 0.74, 0.03 + bp * 0.06, 0.02 + bp * 0.04) : lamp.setXYZ(k, 0.28 + bp * 0.72, 0.08 + bp * 0.26, 0.02);
        for (let k = b.ht; k < b.ht + b.hn; k++) glow.setXYZ(k, h.r * o, h.g * o, h.b * o);
      }
      lamp.needsUpdate = glow.needsUpdate = true; B.halos.visible = true;
    }
    if (I.light && I.baseLightCol) {
      I.light.col.copy(I.baseLightCol).lerp(isHosp ? _RED_LIGHT : _AMBER_LIGHT, isHosp ? (0.32 + pulse * 0.56) : (pulse * 0.28));
    }
    // Hospital overhead PA repeating "CODE SILVER, LOCKDOWN, LOCKDOWN, LOCKDOWN"
    if (isHosp) {
      I.paT = (I.paT ?? 0.2) - dt;
      if (I.paT <= 0) {
        I.paT = 6.0;
        if (this.sfx.paChime) this.sfx.paChime();
        const showSub = () => {
          if (this.inside === I && this.hud) this.hud.subtitle('PA SYSTEM: "CODE SILVER — LOCKDOWN, LOCKDOWN, LOCKDOWN"', { priority: true });
        };
        if (this.voice && this.voice.speakHospitalPa) {
          this.voice.speakHospitalPa(HOSPITAL_PA_TEXT, {
            stillActive: () => this.inside === I && I.alarmActive,
            onPlay: showSub
          });
        } else {
          showSub();
        }
      }
    }
  }

  isNpcThreatened(pd, P, aimingGun, look, eyeP) {
    const wp = pd.h.group.position;
    const dx = wp.x - P.x, dz = wp.z - P.z, dist = Math.hypot(dx, dz);
    if (dist > 9.5) return false;
    const hasWeapon = !!(this.arsenal && this.arsenal.weapon);
    if (!aimingGun && (!hasWeapon || dist > 3.6)) return false;
    const inv = 1 / (dist || 1);
    const dot = look.x * dx * inv + look.z * dz * inv;
    if (dot < (aimingGun ? 0.65 : 0.45)) return false;
    _iv0.set(wp.x, 1.4, wp.z);
    if (this.world.grid.hitInto(eyeP, _iv0, false, _iHit).t < 0.92) return false;
    return true;
  }

  npcPhone(pd) {
    if (pd.phoneMesh) return pd.phoneMesh;
    if (!_phoneAssets) {
      _phoneAssets = {
        bodyGeo: new THREE.BoxGeometry(0.042, 0.125, 0.016),
        bodyMat: new THREE.MeshBasicMaterial({ color: 0x14161a, ...flat() }),
        scrGeo: new THREE.BoxGeometry(0.034, 0.095, 0.004),
        scrMat: new THREE.MeshBasicMaterial({ color: 0x66b8ff, toneMapped: false })
      };
    }
    const g = new THREE.Group();
    const body = new THREE.Mesh(_phoneAssets.bodyGeo, _phoneAssets.bodyMat);
    const scr = new THREE.Mesh(_phoneAssets.scrGeo, _phoneAssets.scrMat);
    body.userData.shared = true; scr.userData.shared = true;
    scr.position.z = 0.008;
    g.add(body, scr);
    g.visible = false;
    if (this.group) this.group.add(g);
    pd.phoneMesh = g;
    return g;
  }

  tickWitnesses(dt, P, aimingGun, look, eyeP) {
    const I = this.inside;
    if (!I || !I.alarmed) return;
    const aType = ALARM_TYPE[I.kind];
    const needCall = !I.calledIn;
    const needAlarm = !!aType && !I.alarmActive;
    let activeReporters = 0;
    for (const pd of this.people) {
      if (!pd.dead && !pd.incap && !pd.ko && !(pd.down > 0) && (pd.calling911 || pd.triggeringAlarm)) activeReporters++;
    }
    const up = _iUp;

    for (const pd of this.people) {
      // Killed / incapacitated mid-call: cancel call immediately, drop phone, and cut off TTS!
      if (pd.dead || pd.incap || pd.down > 0) {
        if (pd.calling911 || pd.triggeringAlarm) {
          pd.calling911 = false; pd.triggeringAlarm = false; pd.braveRisk = false; pd.pose = null;
          if (pd.phoneMesh) pd.phoneMesh.visible = false;
          if (this.voice && this.voice.cancelSpeaker) this.voice.cancelSpeaker(pd);
        } else if (pd.phoneMesh && pd.phoneMesh.visible) {
          pd.phoneMesh.visible = false;
        }
        continue;
      }
      if (pd.breachCop || pd.armed) continue;
      if (I.rob && pd.worker) continue; // convenience-store clerk is handled by robTick
      const threatened = this.isNpcThreatened(pd, P, aimingGun, look, eyeP);
      if (threatened) {
        // Pointing a gun at an NPC makes them hesitate for 4-8 seconds before daring to call or hit the alarm
        if (!(pd.hesitateT > 4.0)) pd.hesitateT = 4.0 + I.R() * 4.0;
      } else {
        pd.threatRolled = false;
        if (pd.hesitateT > 0) pd.hesitateT = Math.max(0, pd.hesitateT - dt);
      }

      // Active reporter: either pulling the alarm or on a 911 call
      if (pd.calling911 || pd.triggeringAlarm) {
        if (threatened && !pd.braveRisk) {
          const wasAlarm = pd.triggeringAlarm;
          pd.calling911 = false; pd.triggeringAlarm = false; pd.pose = null;
          if (pd.phoneMesh) pd.phoneMesh.visible = false;
          pd.surrender = true;
          pd.hesitateT = 4.0 + I.R() * 4.0;
          if (this.voice && this.voice.cancelSpeaker) this.voice.cancelSpeaker(pd);
          if (this.say) this.say(wasAlarm ? "Okay! Hands up—I'm not touching the alarm!" : "Okay, okay! I'm hanging up! Don't shoot!", pd);
          continue;
        }
        pd.actionT -= dt;
        if (pd.calling911) {
          const ph = this.npcPhone(pd);
          pd.pose = (B, f, r) => {
            B.lean(0.06, 0.5);
            const ear = B.pos("head").addScaledVector(r, 0.11).addScaledVector(f, 0.05).addScaledVector(up, 0.04);
            const pole = r.clone().multiplyScalar(0.85).addScaledVector(up, -0.75).addScaledVector(f, 0.3);
            B.arm("R", ear, pole, 1);
            B.grip("R", 0.9);
            const hPos = B.hand("R");
            if (ph && hPos) {
              ph.position.copy(hPos).addScaledVector(up, 0.03).addScaledVector(f, 0.015);
              ph.rotation.set(0.18, pd.h.group.rotation.y + Math.PI * 0.5, 0.12);
              ph.visible = true;
            }
          };
        } else {
          if (pd.phoneMesh) pd.phoneMesh.visible = false;
          pd.pose = (B, f, r) => {
            B.lean(0.16, 0.65);
            const shR = B.pos("upperarm01_R");
            B.arm("R", shR.clone().addScaledVector(f, 0.45).addScaledVector(r, 0.14).addScaledVector(up, 0.12), B.armPole("R", 0.8), 0.95);
          };
        }
        if (pd.actionT <= 0) {
          const wasAlarm = pd.triggeringAlarm;
          pd.calling911 = false; pd.triggeringAlarm = false; pd.braveRisk = false; pd.pose = null;
          if (pd.phoneMesh) pd.phoneMesh.visible = false;
          if (wasAlarm) {
            this.triggerBuildingAlarm(I.crimeKind || "alarm", pd, Math.max(2, I.pendingLevel || 2));
          } else if (I.kind === "hospital" && (pd.worker || pd.hospitalStaff) && !I.alarmActive) {
            this.triggerBuildingAlarm(I.crimeKind || "alarm", pd, Math.max(2, I.pendingLevel || 2));
          } else {
            this.callPoliceIn(Math.max(1, I.pendingLevel || 1), I.crimeKind || "assault", pd);
          }
        }
        continue;
      }

      if (pd.phoneMesh && pd.phoneMesh.visible) pd.phoneMesh.visible = false;
      if (!needCall && !needAlarm) continue;
      if (pd.callCooldown == null) pd.callCooldown = 0.8 + I.R() * 1.4;
      pd.callCooldown -= dt;
      if (pd.callCooldown > 0 || activeReporters >= 2) continue;

      const isStaff = !!(pd.worker || pd.hospitalStaff);
      const canAlarm = needAlarm && (isStaff || I.kind === "hospital");

      if (threatened) {
        // Under gunpoint/threat: hesitate 4-8s and much less likely to risk their lives triggering the alarm or calling 911
        pd.surrender = true;
        if (pd.threatRolled) { pd.callCooldown = 1.6; continue; }
        pd.threatRolled = true;
        const riskChance = canAlarm ? 0.10 : 0.08;
        if (I.R() >= riskChance) {
          pd.hesitateT = 4.0 + I.R() * 4.0;
          pd.callCooldown = 1.5;
          continue;
        }
        pd.braveRisk = true;
      } else {
        // Still hesitating after being threatened at gunpoint (4-8s)
        if (pd.hesitateT > 0) { pd.surrender = true; continue; }
        pd.braveRisk = false;
      }

      if (canAlarm) {
        pd.triggeringAlarm = true;
        pd.surrender = false;
        pd.actionT = 2.4 + I.R() * 1.6;
        activeReporters++;
        if (this.say) {
          const line = I.kind === "hospital"
            ? "Code Silver! Triggering hospital lockdown!"
            : "I'm hitting the alarm! Cops are gonna be right here!";
          this.say(line, pd);
        }
      } else if (needCall) {
        pd.calling911 = true;
        pd.surrender = false;
        pd.actionT = 3.6 + I.R() * 1.8;
        activeReporters++;
        if (this.say) {
          const place = I.e.name || LABEL[I.kind] || "here";
          const line = I.kind === "hospital"
            ? "911! Armed suspect inside Marlowe General! Code Silver!"
            : `911! Someone's armed inside ${place}—send police!`;
          this.say(line, pd);
        }
      }
    }
  }

  // how long until the breach team is at the door. Most places: 14-22 s. The bank: a real response that varies
  // every time (difficulty, how hot the call is, and luck), from about 35 s to a minute and a half
  responseTime(I, n) {
    if (I.kind !== "bank") return n >= 2 ? (14 + I.R() * 4) : (18 + I.R() * 4);
    const easy = difficulty().name === "Easy";
    let t = easy ? 50 + Math.random() * 40 : 35 + Math.random() * 30;
    if (n >= 3) t *= 0.8;
    if (n >= 4) t *= 0.85;
    if (Math.random() < 0.15) t *= 1.3;   // a unit tied up across town
    return t;
  }
  // the front door goes in: a flashbang's bang and flash, the door thrown open, the doorway left gaping
  breachDoor() {
    const I = this.inside; if (!I || I.doorBreached) return;
    I.doorBreached = true;
    const DX = I.doorX, ox = I.ox, oz = I.oz, g = new THREE.Group();
    const hole = new THREE.Mesh(new THREE.PlaneGeometry(1.24, 2.22), new THREE.MeshBasicMaterial({ color: 0x46546a, toneMapped: false, ...flat() }));
    hole.position.set(ox + DX, 1.11, oz + 0.13);   // in front of the baked door, its window and push bar
    g.add(hole);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.18, 0.05).translate(0.6, 1.09, 0), new THREE.MeshLambertMaterial({ color: 0x6a5a48 }));
    slab.position.set(ox + DX - 0.62, 0, oz + 0.08); slab.rotation.y = -1.75; g.add(slab);
    this.group.add(g);
    const P = this.player.pos, d = Math.hypot(P.x - (ox + DX), P.z - (oz + 0.5));
    if (this.sfx.explosion) this.sfx.explosion(d * 1.5 + 6);
    if (this.sfx.crash) this.sfx.crash(1);
    _iv0.set(ox + DX, 1.4, oz + 0.6); _iv1.set(P.x, 1.5, P.z);
    const LOS = this.world.grid.hitInto(_iv0, _iv1, false, _iHit).t >= 0.95;
    if (d < 16 && LOS) this.flashbang(1 - d / 16);
    if (window.LT_PAD && window.LT_PAD.tap) try { window.LT_PAD.tap({ f: 40, f1: 25, a: Math.max(0.3, 1 - d / 20), dur: 0.4, type: "noise" }); } catch (e) { /* */ }
  }
  flashbang(k) {
    const el = this.fbEl || (this.fbEl = Object.assign(document.createElement("div"), { style: "position:fixed;inset:0;background:#fff;pointer-events:none;z-index:25;opacity:0" }));
    if (!el.parentNode) (this.hud.root || document.body).appendChild(el);
    el.getAnimations().forEach((a) => a.cancel());
    el.animate([{ opacity: 0.35 + 0.65 * k }, { opacity: 0.35 + 0.65 * k, offset: 0.15 }, { opacity: 0 }], { duration: 1200 + 2600 * k, easing: "ease-out" });
  }
  acquireCopGun(pd) {
    if (pd.copGun || !this.group) return pd.copGun;
    let gun = this._copGuns.find((g) => !g.visible);
    if (!gun) {
      gun = carriedPistol();
      gun.scale.setScalar(1.05);
      gun.traverse((m) => { m.userData.shared = true; });
      this._copGuns.push(gun);
    }
    gun.visible = true;
    if (gun.parent !== this.group) this.group.add(gun);
    pd.copGun = gun;
    return gun;
  }
  placeCopGun(pd, dx, dz, d) {
    const g = pd.copGun; if (!g) return;
    if (pd.dead || pd.incap || pd.ko || pd.down > 0) { g.visible = false; return; }
    const sp = pd.h.group.position, yaw = pd.h.group.rotation.y;
    const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = -fz, rz = fx;
    g.position.set(sp.x + fx * 0.44 + rx * 0.14, sp.y + 1.32, sp.z + fz * 0.44 + rz * 0.14);
    _iv2.set(dx / d, -0.06, dz / d).normalize();
    g.quaternion.setFromUnitVectors(_iZ, _iv2);
    g.visible = true;
    g.updateMatrixWorld(true);
  }
  spawnBreachSquad() {
    const I = this.inside; if (!I || !this.police || !this.police.cops) return;
    const want = this.police.level >= 3 ? 3 : 2;
    const avail = this.police.cops.filter((c) => !c.dead && !c.breachCop && !c.active && !c.incap).slice(0, want);   // only officers not already out on the street
    if (!avail.length) return;
    I.breachWave = (I.breachWave || 0) + 1;
    if (I.approach) { I.approach.stop(); I.approach = null; }
    // the bank: the door gets breached and they come through it one after another
    if (I.kind === "bank") {
      const first = !I.doorBreached;
      if (first) this.breachDoor(); else if (this.sfx.door) this.sfx.door("slam");
      if (this.hud) this.hud.subtitle(first ? "MKPD: Breach, breach, breach! Police! Hands up!" : "MKPD: Second team coming in!", { priority: true });
      I.breachQueue = avail.map((cop, idx) => ({ cop, idx, t: (first ? 0.7 : 0.2) + idx * (0.45 + Math.random() * 0.3) }));
      for (const c of avail) c.breachCop = true;   // spoken for while they wait at the door
      return;
    }
    if (this.sfx.door) this.sfx.door("slam");
    if (this.hud) this.hud.subtitle("MKPD: Police! Hands up! Drop the weapon!", { priority: true });
    avail.forEach((cop, idx) => this.enterBreachCop(cop, idx, false));
  }
  enterBreachCop(cop, idx, inDoor) {
    const I = this.inside; if (!I) return;
    cop.breachCop = true; cop.inUse = true; cop.indoors = true;
    cop.breachRole = idx === 0 ? "pointman" : (idx === 1 ? "flankerL" : "flankerR");
    cop.hp = this.police.level >= 4 ? 150 : 110;
    cop.dead = false; cop.incap = false; cop.ko = null; cop.down = 0;
    cop.fireT = 0.75 + idx * 0.4;
    cop.breachPath = null; cop.breachPi = 0; cop.breachRepathT = 0;
    const off = inDoor ? (idx % 2 ? 0.3 : -0.3) : idx === 0 ? -0.55 : idx === 1 ? 0.55 : 0;
    cop.h.group.position.set(I.exit.x + off, 0, inDoor ? I.oz + 0.4 : I.exit.z + 0.85 + (idx === 2 ? 0.5 : 0));
    cop.h.group.rotation.y = 0;
    cop.h.group.visible = true;
    this.acquireCopGun(cop);
    if (idx === 0 && this.say) this.say("MKPD! Police! Drop the weapon!", cop);
    this.breachCops.push(cop);
    this.people.push(cop);
  }

  /* ---------------- convenience-store hold-ups (phase 2) ----------------
     Point a gun at the clerk and one of three things happens:
       comply  — hands up, turns to the register, pops the drawer, scoops the bills onto the counter
                 in handfuls, then pushes the wad across to you ([E] take it, your hand reaches for it)
       alarm   — hands up... then a hand drops under the counter: the hold-up bell rings, you get two
                 stars and the breach team is on its way; then they comply anyway (rare while threatened!)
       shotgun — ducks behind the counter and comes up with a pump gun from under the register
     Kill the clerk and you can open the till yourself. Progress only runs while you hold them at
     gunpoint; let them be for 4-8 seconds and they hit the alarm / call it in. */
  robTick(dt, wk, aimingGun, look, st) {
    const I = this.inside, P = this.player.pos, T = I.till, now = performance.now() / 1000;
    const wp = wk.h.group.position, dx = wp.x - P.x, dz = wp.z - P.z, dist = Math.hypot(dx, dz);
    let aimed = false;
    if (aimingGun && dist < 7 && dist > 0.01 && (look.x * dx + look.z * dz) / dist > 0.72) {
      _iv0.set(P.x, 1.45, P.z); _iv1.set(wp.x, 1.4, wp.z);
      aimed = this.world.grid.hitInto(_iv0, _iv1, false, _iHit).t >= 0.94;
    }
    let R = I.rob;
    if (!R) {
      if (!aimed) return false;
      const empty = T.empty || now - (st.robbedAt || -1e9) < 120;
      const aura = this.mental && this.mental.getSocialAura ? this.mental.getSocialAura() : 0;
      const r = I.R(), gunP = (I.kind === "liquor" ? 0.25 : 0.18) * (aura < -0.35 ? 0.85 : 1.0);
      const outcome = empty ? "empty" : I.forceRob || (r < gunP ? "shotgun" : r < gunP + 0.11 ? "alarm" : "comply");   // rare alarm while threatened
      R = I.rob = { phase: { shotgun: "draw", alarm: "alarm", empty: "done", comply: "hands" }[outcome], t: 0, outcome, intim: aura < -0.35 ? 1.15 : 1.0, haul: (I.kind === "liquor" ? 240 : 170) + ((I.R() * 380) | 0), scoops: 0, callT: 4 + I.R() * 4, called: false };
      wk.surrender = outcome !== "shotgun";
      I.alarmed = true;
      const L = {
        comply: ["Okay! Okay! Don't shoot! It's yours, take it!", "Easy, easy... I'm opening the register.", "Please, I got kids. Take the money."],
        alarm: ["Alright, alright... just stay calm.", "Okay man, okay... whatever you want."],
        shotgun: ["Not in my store!", "Oh, you picked the wrong bodega!", "Third time this month. Not today!"],
        empty: ["I already got cleaned out! There's nothing left!", "Register's empty, I swear! Look!"]
      }[outcome];
      if (this.say) this.say(L[(I.R() * L.length) | 0], wk);
      this.robMeshes();
    }
    if (wk.armed) { wk.pose = this.clerkGunPose(wk); return true; }
    // Once unthreatened (gun lowered / turned away), clerk hesitates 4-8s before hitting the alarm / calling 911
    if (!R.called) {
      if (aimed) R.callT = 4 + I.R() * 4;
      else if ((R.callT -= dt) <= 0) {
        R.called = true;
        if (this.say) this.say(R.phase === "done" ? "911? I've just been robbed!" : "Police! Someone's robbing the store!", wk);
        this.triggerBuildingAlarm("alarm", wk, 2);
      }
    }
    const adv = aimed || R.phase === "draw" || R.phase === "alarm" || R.phase === "offer";
    if (adv) R.t += dt * (R.phase === "scoop" ? (R.intim || 1) : 1);
    const t = R.t, M = this.rm, pile = _iv2.set(T.x + 0.45, T.y + 0.004, T.z - 0.02);
    // step up to the counter for the register work, back off a pace afterwards
    if (["open", "scoop", "offer"].includes(R.phase)) { const g = wk.h.group.position; g.z += (T.z + 0.56 - g.z) * Math.min(1, dt * 4); g.x += (T.x + 0.12 - g.x) * Math.min(1, dt * 4); }
    const drawer = () => new THREE.Vector3(T.x, T.y + 0.09, T.z + 0.1 + T.open * 0.3);
    const up = _iUp;
    const handsUp = (B, f, r, k = 1) => {
      const shR = B.pos("upperarm01_R"), shL = B.pos("upperarm01_L");
      B.arm("R", _iv0.copy(shR).addScaledVector(r, 0.18).addScaledVector(f, 0.12).addScaledVector(up, 0.42), B.armPole("R", 0.9), k);
      B.arm("L", _iv1.copy(shL).addScaledVector(r, -0.18).addScaledVector(f, 0.12).addScaledVector(up, 0.42), B.armPole("L", 0.9), k);
    };
    const reachTo = (B, side, tgt, k) => { const sh = B.pos("upperarm01_" + side), d = _iv3.copy(tgt).sub(sh), L = d.length(); const out = L > 0.7 ? _iv0.copy(sh).addScaledVector(d, 0.7 / L) : tgt; B.arm(side, out, B.armPole(side, 0.8), k); };
    const lerpV = (a, b, k) => a.clone().lerp(b, k);
    wk.faceYaw = null; T.want = 0;
    M.wad.visible = false;
    switch (R.phase) {
      case "draw": {   // duck under the counter, come up with the pump gun
        wk.surrender = false;
        const dn = ss(0, 0.35, t) * (1 - ss(0.75, 1.15, t));
        wk.pose = (B, f, r) => { wk.h.group.position.y = -0.62 * dn; wk.h.group.updateMatrixWorld(true); B.lean(0.5 * dn, 0.6); if (t <= 0.6) { _iv0.copy(B.pos("upperarm01_R")).addScaledVector(f, 0.35); _iv0.y -= 0.45; B.arm("R", _iv0, B.armPole("R", 0.6), dn); } if (t > 0.6) this.clerkGunPose(wk)(B, f, r); };
        if (t > 0.6 && !this.clerkGun) { this.clerkGun = shotgunModel(); this.clerkGun.scale.setScalar(1.05); this.group.add(this.clerkGun); if (this.sfx.click) this.sfx.click(); }
        if (t >= 1.15) { wk.h.group.position.y = 0; wk.armed = true; wk.shotgun = true; wk.fireT = 0.45; wk.pose = this.clerkGunPose(wk); R.phase = "fight"; this.reportCrime("assault"); }
        break;
      }
      case "alarm": {   // a hand slides under the counter to the hold-up button
        const k = ss(0.35, 0.8, t) * (1 - ss(1.25, 1.6, t));
        const btn = new THREE.Vector3(wp.x + 0.25, 0.86, T.z + 0.42);
        wk.pose = (B, f, r) => { handsUp(B, f, r, 1); if (k > 0) reachTo(B, "R", btn, k); B.lean(0.12 * k, 0.8); };
        if (t >= 0.8 && !R.rang) {
          R.rang = true; R.called = true;
          this.triggerBuildingAlarm("alarm", wk, 2);
        }
        if (t >= 1.6) { R.phase = "hands"; R.t = 0; }
        break;
      }
      case "hands": wk.pose = (B, f, r) => handsUp(B, f, r, 1); if (t >= 0.9) { R.phase = "open"; R.t = 0; } break;
      case "open": {   // turn to the register, hit the key, drawer rolls out
        wk.faceYaw = Math.PI; T.want = ss(0.35, 0.5, t);
        const k = ss(0, 0.45, t);
        wk.pose = (B, f, r) => { handsUp(B, f, r, 1 - k); reachTo(B, "R", lerpV(B.pos("upperarm01_R").addScaledVector(up, 0.4), drawer().add(new THREE.Vector3(0.08, 0.06, 0)), k), k); reachTo(B, "L", drawer().add(new THREE.Vector3(-0.1, 0.04, 0)), k * 0.8); B.lean(0.2 * k, 0.75); };
        if (t >= 0.35 && !R.dinged) { R.dinged = true; if (this.sfx.till) this.sfx.till(); }
        if (t >= 1.0) { R.phase = "scoop"; R.t = 0; }
        break;
      }
      case "scoop": {   // handfuls from the drawer onto the counter in front of you
        wk.faceYaw = Math.PI; T.want = 1;
        const cyc = 0.62, n = Math.floor(t / cyc), u = (t % cyc) / cyc, side = n % 2 ? "L" : "R";
        const from = drawer().add(new THREE.Vector3(side === "R" ? 0.06 : -0.08, 0.02, 0)), to = pile.clone().add(new THREE.Vector3(side === "R" ? 0.05 : -0.05, 0.05, 0));
        const go = ss(0.25, 0.85, u), hand = lerpV(from, to, go).addScaledVector(up, Math.sin(Math.PI * go) * 0.14);
        wk.pose = (B, f, r) => { reachTo(B, side, hand, 1); reachTo(B, side === "R" ? "L" : "R", drawer().add(new THREE.Vector3(side === "R" ? -0.12 : 0.12, 0.1, -0.05)), 0.55); B.lean(0.24, 0.75); M.wadAt = u > 0.25 && u < 0.88 ? B.hand(side) : null; };
        if (n > R.scoops && R.scoops < 5) { R.scoops = n; this.tillBill(R.scoops - 1, false); M.pile.visible = true; M.pile.scale.y = Math.min(1, R.scoops / 4); if (this.sfx.cash) this.sfx.cash(); }
        if (t >= cyc * 5) { R.phase = "offer"; R.t = 0; this.tillBills(false); }
        break;
      }
      case "offer": {   // gathers the pile and holds it out over the counter
        T.want = 1;
        const k = ss(0, 0.5, t), toP = new THREE.Vector3(P.x - pile.x, 0, P.z - pile.z).normalize();
        const out = pile.clone().addScaledVector(toP, 0.32).addScaledVector(up, 0.16);
        wk.pose = (B, f, r) => { B.lean(0.28 * k, 0.75); reachTo(B, "R", lerpV(pile.clone().addScaledVector(up, 0.04), out, k), 1); B.arm("L", _iv0.copy(B.pos("upperarm01_L")).addScaledVector(r, -0.18).addScaledVector(up, 0.4).addScaledVector(f, 0.1), B.armPole("L", 0.9), 0.9); M.wadAt = t > 0.12 ? B.hand("R") : null; if (t > 0.12) M.pile.visible = false; };
        if (t > 0.12) M.pile.visible = false;
        if (!R.urged && t > 4) { R.urged = true; if (this.say) this.say("Take it! Just take it and go!", wk); }
        break;
      }
      default: wk.pose = (B, f, r) => handsUp(B, f, r, 1); T.want = R.outcome === "empty" ? 1 : T.want;
    }
    return true;
  }
  clerkGunPose(wk) {
    return (B, f, r) => {
      const G = this.clerkGun; if (!G) return;
      // Slight tactical cover duck behind counter while pumping between blasts
      const duck = wk.fireT > 0.72 ? 0.22 : 0;
      wk.h.group.position.y += (-duck - wk.h.group.position.y) * 0.2;
      wk.h.group.updateMatrixWorld(true);
      const P = this.player.pos, sh = B.pos("upperarm01_R");
      _iv0.copy(sh).addScaledVector(f, 0.04); _iv0.y -= 0.03;
      _iv1.set(P.x, 1.25, P.z).sub(_iv0).normalize();
      G.quaternion.setFromUnitVectors(_iZ, _iv1); G.position.copy(_iv0).addScaledVector(_iv1, 0.41 * G.scale.x); G.updateMatrixWorld(true);
      _iv2.copy(G.userData.grip); G.localToWorld(_iv2);
      B.arm("R", _iv2, B.armPole("R", 0.5), 1);
      _iv3.copy(G.userData.pump); G.localToWorld(_iv3);
      B.arm("L", _iv3, B.armPole("L", 0.7), 1);
      B.turn("head", _iUp, 0.12);
    };
  }
  // the cash meshes: a pile on the counter and the wad that travels in a hand
  robMeshes() {
    if (this.rm) return this.rm;
    const mk = (n, w, h, d, col, band) => {
      const g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color: col, ...flat() }), mb = new THREE.MeshBasicMaterial({ color: band, ...flat() });
      for (let k = 0; k < n; k++) { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set((k % 2 ? 0.012 : -0.01) * (k % 3), h * (k + 0.5), (k % 2 ? -0.01 : 0.008)); b.rotation.y = (k * 0.37) % 0.4 - 0.2; g.add(b); }
      const s = new THREE.Mesh(new THREE.BoxGeometry(w * 0.22, h * n + 0.004, d + 0.004), mb); s.position.y = h * n / 2; g.add(s);
      return g;
    };
    const I = this.inside, T = I.till;
    const pile = mk(4, 0.16, 0.018, 0.07, 0x7aa870, 0xe8e0c8); pile.position.set(T.x + 0.45, T.y + 0.004, T.z - 0.02); pile.visible = false;
    const wad = mk(3, 0.15, 0.016, 0.065, 0x86b47a, 0xe8e0c8); wad.visible = false;
    this.group.add(pile, wad);
    return (this.rm = { pile, wad, wadAt: null });
  }
  tillBill(k, vis) { const T = this.inside && this.inside.till; if (T && T.g.children[3 + k]) T.g.children[3 + k].visible = vis; }
  tillBills(vis) { for (let k = 0; k < 5; k++) this.tillBill(k, vis); }
  robAfterPose() {   // runs after the clerk is posed: the wad follows the hand
    const M = this.rm; if (!M) return;
    if (M.wadAt && !(this.grab && this.grab.got)) { M.wad.visible = true; M.wad.position.copy(M.wadAt).add(new THREE.Vector3(0, -0.03, 0)); }
  }
  /* ---------------- the player's own hands: taking the wad / emptying the till ---------------- */
  grabNear() {
    const I = this.inside, T = I && I.till; if (!T || this.grab) return null;
    const P = this.player.pos, R = I.rob, wk = this.people.find((q) => q.worker && !q.dead && !q.incap);
    if (wk && R && R.phase === "offer" && R.t > 0.5 && this.rm && this.rm.wadAt) {
      const w = this.rm.wad.position; if (Math.hypot(P.x - w.x, P.z - w.z) < 1.7) return { x: w.x, z: w.z, name: "Take the cash", go: () => this.takeWad(wk) };
    }
    if (!wk && !T.empty && Math.hypot(P.x - T.x, P.z - (T.z - 0.45)) < 1.1) return { x: T.x, z: T.z, name: T.open > 0.5 ? "Grab the cash" : "Open the till", go: () => this.lootTill() };
    return null;
  }
  takeWad(wk) {
    const I = this.inside, R = I.rob, M = this.rm, st = this.saved(I.e);
    this.grab = { wad: true, t: 0, dur: 1.0, at: 0.45, tgt: () => M.wad.position.clone(), face: M.wad.position.clone(),
      fire: () => {
        R.phase = "done"; R.t = 0; R.callT = 5; st.robbedAt = performance.now() / 1000; this.inside.till.empty = true;
        if (this.hud) { this.hud.addCash(R.haul); this.hud.subtitle(`Took the register: +$${R.haul}`); }
        if (this.sfx.cash) this.sfx.cash();
        if (this.say) this.say(["Just go! Please!", "You got it, now get out!", "Go, go... I didn't see nothing."][(I.R() * 3) | 0], wk);
      } };
  }
  lootTill() {
    const I = this.inside, T = I.till, st = this.saved(I.e), haul = I.rob ? I.rob.haul : (I.kind === "liquor" ? 200 : 140) + ((I.R() * 320) | 0);
    const pileOn = this.rm && this.rm.pile.visible, opened = T.open > 0.5;
    const drawer = () => new THREE.Vector3(T.x, T.y + 0.1, T.z + 0.05 + T.open * 0.3);
    const P = this.player.pos;
    this.grab = { t: 0, dur: opened ? 2.0 : 2.6, at: opened ? 1.6 : 2.2, face: new THREE.Vector3(T.x, 0, T.z), scoopFrom: opened ? 0.2 : 0.8, n: 0,
      tgt: (g) => {
        if (g.t < g.scoopFrom) return drawer().add(new THREE.Vector3(0.12, 0.02, -0.25));   // reach over and hit the key
        const u = ((g.t - g.scoopFrom) / 0.45) % 1, pocket = new THREE.Vector3(P.x, 1.0, P.z);
        return drawer().lerp(pocket, Math.sin(Math.PI * u) * 0.55);
      },
      step: (g) => {
        if (!opened && g.t > 0.45 && !g.dinged) { g.dinged = true; if (this.sfx.till) this.sfx.till(); }
        T.want = g.t > 0.45 || opened ? 1 : 0;
        const n = Math.floor(Math.max(0, g.t - g.scoopFrom) / 0.45);
        if (n > g.n) { g.n = n; this.tillBill(n - 1, false); if (this.rm) this.rm.pile.visible = false; if (this.sfx.cash) this.sfx.cash(); }
      },
      fire: () => {
        this.tillBills(false); if (this.rm) this.rm.pile.visible = false;
        st.robbedAt = performance.now() / 1000; T.empty = true; if (I.rob) I.rob.phase = "looted";
        if (this.hud) { this.hud.addCash(haul); this.hud.subtitle(`Emptied the till: +$${haul}${pileOn ? "" : ""}`); }
      } };
  }
  get grabbing() { return !!this.grab || !!(this.heist && this.heist.mini); }
  grabStep(dt) {
    const g = this.grab; if (!g) return;
    const P = this.player; P.vel.set(0, 0, 0); P.speed = 0;
    const want = Math.atan2(g.face.x - P.pos.x, g.face.z - P.pos.z);
    let dy = Math.atan2(Math.sin(want - P.yaw), Math.cos(want - P.yaw)); P.yaw += dy * Math.min(1, dt * 10);
    g.t += dt; if (g.step) g.step(g);
    if (!g.got && g.t >= g.at) { g.got = true; g.fire(); }
    if (g.t >= g.dur || (g.exchange && (g.exchange.dead || g.exchange.incap || this.inside?.alarmed))) {
      if (g.notes) g.notes.visible = false;
      this.grab = null;
    }
  }
  poseGrab() {
    const g = this.grab; if (!g) return;
    const P = this.player, model = P.model; if (!model) return;
    const B = Body.of(model); if (!B || !B.ok) return;
    model.position.copy(P.pos); model.rotation.set(0, P.yaw, 0); model.updateMatrixWorld(true);
    B.reset();
    const k = ss(0, g.exchange ? .44 : .22, g.t) * (1 - ss(g.dur - 0.3, g.dur, g.t));
    let tgt = g.tgt(g); const sh = B.pos("upperarm01_R"), d = tgt.clone().sub(sh), L = d.length(); if (L > 0.68) tgt = sh.clone().addScaledVector(d, 0.68 / L);
    B.lean(0.22 * k, 0.7);
    B.arm("R", tgt, B.armPole("R", 0.7), k);
    B.grip("R", ss(g.at - 0.1, g.at, g.t) * k);
    if (g.exchange) {
      const clerk = Body.of(g.exchange.h.group);
      if (!clerk?.ok) return;
      const reach = ss(.04,.46,g.t) * (1-ss(.68,1.13,g.t));
      clerk.lean(.21*reach);
      clerk.arm("L", g.faceTarget, clerk.armPole("L",.7), reach);
      clerk.grip("L", reach);
      const u = ss(.36,.74,g.t);
      g.notes.position.copy(B.hand("R")).lerp(clerk.hand("L"), g.receiving ? 1-u : u);
      // Guide the bundle around the screen even when the two hands cannot meet.
      const arc = 4 * u * (1 - u);
      g.notes.position.lerp(g.faceTarget, arc);
      g.notes.position.y += .08 * arc;
      g.notes.rotation.y = P.yaw;
      g.notes.visible = g.t > .10 && g.t < 1.02;
      return;
    }
    const M = this.rm;
    if (M && g.got && g.t < g.dur - 0.15 && g.wad) { M.wad.visible = true; M.wad.position.copy(B.hand("R")).add(new THREE.Vector3(0, -0.02, 0)); }
    else if (M && g.got) M.wad.visible = false;
  }

  update(dt, input, camera, sim, pickup = null) {
    this.camera = camera;
    if(this.doorAction) {
      const remaining=this.fadeT-dt;
      this.player.reachDoor=Math.sin(Math.PI*THREE.MathUtils.clamp(1-remaining/.43,0,1));
      if(remaining<.28)this.fadeEl.classList.add("on");
      if(remaining<=0){this.doorAction=false;this.player.reachDoor=0;}
    }
    if (this.fadeT > 0) { this.fadeT -= dt; if (this.fadeT <= 0 && this.then) { const f = this.then; this.then = null; f(); } }
    if (this.inside) this.tickInside(sim ?? dt);   // the room runs on world time (slowed with the weapon wheel / hit-stop)
    if (this.shopMenu) { this.showPrompt(null, camera); return this.shopKeys(input); }
    if (this.watch) { this.showPrompt(null, camera); return this.watchKeys(input); }
    if (this.life && this.life.active) { this.showPrompt(null, camera); return this.life.update(dt, input); }
    if (this.grab) { this.showPrompt(null, camera); return true; }
    const busy = this.fadeT > 0 || (this.vehicles && this.vehicles.driving);
    const n = busy ? null : this.near();
    // Always prioritize leaving when standing right at the exit door
    if (n && n.exit) {
      this.showPrompt(n, camera);
      if (input.hit("KeyE")) { this.cut(() => { if (this.inside) this.leave(); }, n); return true; }
      return false;
    }
    if (pickup) { this.showPrompt(null, camera); return false; }
    if (this.life && !(this.fadeT > 0)) {
      const u = this.life.near();
      if (u) {
        const I = this.inside;
        this.showPrompt({ x: I.ox + u.x, z: I.oz + u.z, seat: true, name: u.label }, camera);
        if (input.hit("KeyE")) { this.life.start(u.does); return true; }
        return false;
      }
    }
    // the bank job's own prompts (vault, drawers, keycard, cameras, back door, alarm panel)
    if (this.heist && !busy) { const h = this.heist.prompt(input, camera); if (h === true || h === false) return h; }
    // Hold-up: take the wad / open a dead clerk's till
    const grab = busy || this.grab ? null : this.grabNear();
    if (grab) {
      this.showPrompt({ x: grab.x, z: grab.z, seat: true, name: grab.name }, camera);
      if (input.hit("KeyE")) { grab.go(); return true; }
      return false;
    }
    // Shop / service counter prompt
    const shop = busy ? null : this.counterNear();
    if (shop) {
      this.showPrompt({ x: shop.x, z: shop.z, seat: true, name: shop.menu.title }, camera);
      if (input.hit("KeyE")) { this.openShop(shop.menu); return true; }
      return false;
    }
    const seat = busy ? null : this.seatNear();
    if (seat) {
      const I = this.inside;
      this.showPrompt({ x: I.ox + seat.x, z: I.oz + seat.z, seat: true, name: seat.does === "watch" && this.tvs.some((t) => t.cinema) ? "Watch the picture" : "Watch TV" }, camera);
      if (input.hit("KeyE")) { this.startWatch(seat); return true; }
      return false;
    }
    if (n && n.kind === "bank" && this.heist && !this.heist.isOpen()) {   // after hours the front is locked
      this.showPrompt({ x: n.x, z: n.z, name: this.heist.closedText(), disabled:true }, camera);
      return false;
    }
    // Salt Line Customs is a drive-in: you can't walk in, you bring a car (customs.js takes it from the door)
    if (n && n.kind === "garage" && !/Pier 9/.test(n.name || "")) {
      this.showPrompt({ x: n.x, z: n.z, name: "Salt Line Customs: drive in" }, camera);
      if (input.hit("KeyE") && this.hud.subtitle) this.hud.subtitle("It's a drive-in. Bring a car and pull up to the open bay.");
      return false;
    }
    this.showPrompt(n, camera);
    if (!n || !input.hit("KeyE")) return false;
    if (this.police && this.police.wanted) { if (this.hud.subtitle) this.hud.subtitle("Not with the cops on you."); }
    else this.cut(() => { if ((this.vehicles && this.vehicles.driving) || (this.police && this.police.wanted) || (this.player && this.player.down)) return; this.enter(n); }, n);
    return true;
  }

  showPrompt(n, camera) {
    const el = this.prompt, off = () => { if (this.pOn) { el.classList.remove("on"); this.pOn = false; } };
    if (!n) return off();
    const v = (this.promptPoint ||= new THREE.Vector3()).set(n.x, (n.exit || n.seat ? (n.seat ? -0.9 : 0) : this.heightAt0(n.x, n.z)) + 2.1, n.z).project(camera);
    if (!isFinite(v.x) || !isFinite(v.y) || v.z > 1 || v.z < -1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) return off();
    el.style.transform = `translate(${((v.x + 1) / 2 * innerWidth).toFixed(0)}px, ${((1 - v.y) / 2 * innerHeight).toFixed(0)}px)`;
    el.classList.toggle("unavailable",!!n.disabled);
    const name=n.name || LABEL[n.kind];
    const label=n.exit ? "Leave" : n.seed!=null && name ? "Enter "+name : name || "Enter";
    if(this.promptText!==label){el.querySelector("span").textContent=label;this.promptText=label;}
    if (!this.pOn) { el.classList.add("on"); this.pOn = true; if (this.on) this.on("near-door"); }
  }
  cut(fn,door=null) {
    this.doorAction=!!door;
    if(door) {
      const p=this.player;
      p.vel.set(0,0,0);p.speed=0;
      p.doorFacing=door.exit ? Math.PI : door.yaw;
      this.showPrompt(null);
    } else this.fadeEl.classList.add("on");
    this.fadeT=door ? .43 : .3;
    this.then=()=>{
      try { fn(); }
      finally { setTimeout(()=>this.fadeEl.classList.remove("on"),60); }
    };
    if(this.sfx.door)this.sfx.door("house");
  }

  enter(e) {
    const R = rng(e.seed), kind = e.home ? "home" : e.kind;
    let w = THREE.MathUtils.clamp(e.u1 - e.u0, 4.0, 30), d = THREE.MathUtils.clamp(e.depth, 5.0, 30), uR = e.u1;
    if (e.home) { w = Math.min(w, 12); d = Math.min(d, 10); uR = e.door + w / 2; }
    else if (e.u1 - e.u0 > w) uR = THREE.MathUtils.clamp(e.door + w / 2, e.u0 + w, e.u1);   // wider than a room gets: keep the part with the door in it
    if (kind === "bank") d = Math.max(d, 26);   // Keys Federal runs deep: lobby, staff wall, hallway, vault and office
    const H = HEIGHT_BY_KIND[kind] || 3.3;
    this.inside = {
      e, w, d, H, kind, R, t: 0, greeted: false, alarmed: false, holdT: 0, breachStarted: false, breachT: 0,
      doorX: THREE.MathUtils.clamp(uR - e.door, 0.9, w - 0.9), ox: ORIGIN.x - w / 2, oz: ORIGIN.z, uL: uR - w, uR
    };
    const st = this.saved(e);
    this.build(this.inside, st);
    this.restore(st);
    this.world.heightAt = (x, z) => (Math.abs(x - ORIGIN.x) < 200 && Math.abs(z - ORIGIN.z) < 200 ? 0 : this.heightAt0(x, z));
    const P = this.player, ex = this.inside.exit;
    P.pos.set(ex.x, 0, ex.z + 1.8); P.vel.set(0, 0, 0); P.yaw = 0;
    this.rig.yaw = Math.PI; this.rig.pitch = 0.12; this.rig.cur = null;
    const ox = ORIGIN.x - w / 2, m = 0.32;
    this.rig.bounds = { x0: ox + m, x1: ox + w - m, z0: ORIGIN.z + m, z1: ORIGIN.z + d - m, y1: H - 0.22 };
    this.dist0 = this.rig.dist; this.rig.dist = Math.min(2.7, this.rig.dist);
    if (this.camera) { this.near0 = this.camera.near; this.camera.near = 0.08; this.camera.updateProjectionMatrix(); }
    if (this.hud.root) this.hud.root.classList.add("inside");
    const toneKind = STORES.includes(kind) ? "store" : kind;
    this.tone = this.sfx.roomTone ? this.sfx.roomTone(toneKind) : null;
    if (this.onEnter) this.onEnter(e);
    if (this.heist) { this.heist.onEnter(this.inside); if (kind === "bank") this.heist.entered(this.inside); }
    if (this.life) this.life.entered(e);
  }
  leave() {
    if (!this.inside) return;
    this.closeShop();
    if (this.watch) this.endWatch(true);
    if (this.life && this.life.end) this.life.end();
    const I = this.inside, e = I.e;
    const hadWanted = !!(this.police && this.police.level > 0);
    const liveBreach = this.breachCops.filter((c) => !c.dead && !c.incap && !(c.down > 0)).length;
    const breachEnRoute = !!I.breachStarted;
    const wasAlarmed = !!I.alarmActive;
    this.save(e);
    this.clear();
    this.rig.bounds = null; if (this.dist0) this.rig.dist = this.dist0;
    if (this.camera && this.near0) { this.camera.near = this.near0; this.camera.updateProjectionMatrix(); }
    this.world.heightAt = this.heightAt0;
    // out the front, or (the bank's staff door) wherever leaveVia says
    const via = this.leaveVia; this.leaveVia = null;
    const out = via ? { ...e, x: via.x, z: via.z, yaw: via.yaw ?? e.yaw } : e;
    const P = this.player; P.pos.set(out.x, this.heightAt0(out.x, out.z), out.z); P.vel.set(0, 0, 0); P.yaw = out.yaw + Math.PI;
    this.rig.yaw = out.yaw; this.rig.pitch = 0.14; this.rig.cur = null;
    if (this.hud.root) this.hud.root.classList.remove("inside");
    this.inside = null;
    if (this.heist && e.kind === "bank") this.heist.left(out);
    if (this.police && this.police.level > 0 && this.police.onExitBuilding) {
      this.police.onExitBuilding(out, { breachCount: liveBreach, breachEnRoute, alarmed: wasAlarmed });
    }
    if (this.onLeave) this.onLeave(e);
  }
  forceLeave() {
    this.doorAction=false; this.player.reachDoor=0;
    this.fadeT = 0; this.then = null; if (this.fadeEl) this.fadeEl.classList.remove("on");
    this.closeShop();
    if (!this.inside) return;
    if (this.watch) this.endWatch(true);
    if (this.life && this.life.end) this.life.end();
    const e = this.inside.e;
    this.save(e);
    this.clear();
    this.leaveVia = null;
    // dying or getting busted mid-job ends the job: nothing carries into the next visit
    if (this.heist && e.kind === "bank") { this.heist.job = null; this.heist.keycard = false; this.heist.cold = null; }
    this.rig.bounds = null; if (this.dist0) this.rig.dist = this.dist0;
    if (this.camera && this.near0) { this.camera.near = this.near0; this.camera.updateProjectionMatrix(); }
    this.world.heightAt = this.heightAt0;
    // back on the street at the door, not left at the interior origin off the island
    this.player.pos.set(e.x, this.heightAt0(e.x, e.z), e.z);
    if (this.hud.root) this.hud.root.classList.remove("inside");
    this.inside = null;
    if (this.onLeave) this.onLeave(e);
  }

  // FIXED shared-material Map disposal bug + full gore/wound/incap/limb state cleanup
  clear() {
    if (this.group) {
      this.scene.remove(this.group);
      const shared = new Set(this.mats ? this.mats.values() : []);
      this.group.traverse((m) => {
        if (m.userData && m.userData.shared) return;
        if (m.geometry) m.geometry.dispose();
        const ms = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
        for (const mt of ms) if (mt && !shared.has(mt)) { if (mt.map && !mt.map.isVideoTexture) mt.map.dispose(); mt.dispose(); }
      });
      this.group = null;
    }
    if (this.breachTokens) this.breachTokens.clear();
    if (this._copGuns) { for (const g of this._copGuns) { if (g.parent) g.parent.remove(g); g.visible = false; } }
    for (const o of this.solid) this.world.grid.remove(o); this.solid = []; this.fans = []; this.clearTV();
    if (this.gore && this.gore.clearNear) this.gore.clearNear(ORIGIN.x, ORIGIN.z, 60);
    if (this.fx && this.fx.clearNear) this.fx.clearNear(ORIGIN.x, ORIGIN.z, 60);
    for (const pd of this.people) {
      if (pd.breachCop && this.police && this.police.despawnCop) this.police.despawnCop(pd);   // hand the officer back to the department
      if (this.peds && this.peds.clearBody) this.peds.clearBody(pd);
      pd.h.group.visible = false; pd.inUse = false; pd.indoors = false; pd.breachCop = false; pd.breachRole = null; pd.copGun = null;
      pd.dead = false; pd.rag = null; pd.hp = 100; pd.stagger = 0; pd.down = 0; pd.ko = null;
      pd.incap = false; pd.limp = null; pd.legDmg = { L: 0, R: 0 }; pd.armDmg = { L: 0, R: 0 }; pd.armHurt = 0; pd.headless = false;
      pd.flinch = pd.shock = pd.fearTime = 0; pd.free = null; pd.paying = false; pd.paid = false; pd.surrender = false; pd.armed = false;
      pd.pose = null; pd.faceYaw = null; pd.shotgun = false; pd.alarmKind = null;
      pd.hospitalStaff = false; pd.staffRole = null; pd.pleaT = 0;
      pd.calling911 = false; pd.triggeringAlarm = false; pd.braveRisk = false; pd.threatRolled = false;
      pd.actionT = 0; pd.callCooldown = null; pd.hesitateT = 0; pd.phoneMesh = null;
      pd.breachPath = null; pd.breachPi = 0; pd.breachRepathT = 0;
      pd.bankRole = null; pd.bankGun = null; pd.bankControl = false; pd.bankMoving = false;
      pd.alarmT = null; pd.bankAlert = null; pd.bankDial = null; pd.dialWait = 0; pd.coveredT = 0; pd.handT = 0; pd.radioT = null;
    }
    this.people = []; this.breachCops = [];
    if (this.tone) { this.tone.stop(); this.tone = null; }
    if (this.inside && this.inside.bell) { this.inside.bell.stop(); this.inside.bell = null; }
    if (this.inside && this.inside.alarmSfx) { this.inside.alarmSfx.stop(); this.inside.alarmSfx = null; }
    if (this.inside && this.inside.approach) { this.inside.approach.stop(); this.inside.approach = null; }
    if (this.inside && this.inside.breachQueue) { for (const q of this.inside.breachQueue) q.cop.breachCop = false; this.inside.breachQueue = null; }
    if (this.sfx && this.sfx.stopHospitalPa) this.sfx.stopHospitalPa();
    this.rm = null; this.clerkGun = null; this.grab = null;
    if (this.heist) this.heist.clearRoom();
  }

  startle(source) {
    if (!this.inside || !source) return;
    for (const pd of this.people) {
      const p = pd.h.group.position;
      startle(pd, Math.hypot(source.x - p.x, source.z - p.z));
    }
  }
  tickInside(dt) {
    const I = this.inside; I.t += dt;
    if (this.camera) this.tickTV(dt, this.camera.position);
    for (const f of this.fans) f.rotation.y += dt * 4.8;
    const P = this.player.pos;
    let alarm = !!I.alarmed;
    for (const pd of this.people) {
      if (pd.ko && !pd.dead) {
        pd.ko.t = (pd.ko.t || 0) - dt;
        if (pd.ko.t <= 0) {
          pd.ko = null; pd.rag = null; pd.down = 0;
          pd.h.group.position.y = 0;
          pd.h.group.rotation.set(0, pd.h.group.rotation.y, 0);
        }
      }
      if (pd.incap && !pd.dead && pd.incap.t != null) {
        pd.incap.t -= dt;
        if (pd.incap.t <= 0) pd.incap.t = 0;
      }
      if (pd.dead || pd.incap || pd.ko || pd.down > 0) {
        alarm = true;
        if (pd.breachCop && this.breachTokens) this.breachTokens.release(pd);
        if (pd.copGun) pd.copGun.visible = false;
        if (pd.rag && pd.rag.step(dt)) pd.rag.pose(!!pd.headless);
      } else if (pd.hp < 100) alarm = true;
    }

    // Gunpoint hold-up & authentic indoor reactions (hospital, precinct, shops, residential, offices)
    const wk = this.people.find((q) => q.worker && !q.dead && !q.incap && !q.ko);
    const st = this.saved(I.e);
    const now0 = performance.now() / 1000;
    const aimingGun = !!(this.arsenal && this.arsenal.aim > 0.65 && this.arsenal.weapon && !this.arsenal.weapon.melee);
    const look = this.camera ? this.camera.getWorldDirection(_ivLook) : _ivLook.set(Math.sin(this.player.yaw), 0, Math.cos(this.player.yaw));
    const eyeP = _ivEye.set(P.x, 1.45, P.z);

    if (I.kind === "bank" && this.heist) {
      if (this.heist.tick(dt, { aimingGun, look, eyeP })) alarm = true;
    } else if (I.kind === "hospital" && aimingGun && !this.shopMenu && !this.watch) {
      const HOSP_FIRST = {
        triage: [
          "Whoa—put the gun down! This is an ER, there's no cash here—we have patients!",
          "Code Silver! Don't shoot, I'm just triage—please lower the weapon!"
        ],
        nurse: [
          "Hands up, okay?! Please—there are critical patients right behind this wall!",
          "Don't shoot! I'm an ER nurse—Code Silver! Security to the main corridor!"
        ],
        doctor: [
          "Step back! I'm a doctor—don't bring a gun into the exam wing!",
          "Please, we're trying to save lives in here! Keep the barrel down!"
        ],
        tech: [
          "Easy, easy! I'm just pharmacy—take the trauma supplies, just don't shoot!",
          "Hands are up! The narcotics locker is time-locked—please don't pull that trigger!"
        ]
      };
      const HOSP_PLEA = [
        "Please, don't shoot—we have patients in the ICU!",
        "My hands are up! Just take the med-kit and walk out!",
        "Code Silver's already on the wire—please keep everyone safe!",
        "I'm not touching the alarm, I swear—just lower the gun!"
      ];
      for (const staff of this.people) {
        if (staff.dead || staff.incap || staff.ko || (!staff.worker && !staff.hospitalStaff)) continue;
        const wp = staff.h.group.position;
        const dx = wp.x - P.x, dz = wp.z - P.z, dist = Math.hypot(dx, dz);
        if (dist > 7.5 || dist < 0.01) continue;
        if ((look.x * dx + look.z * dz) / dist <= 0.72) continue;
        // Require clear line-of-sight across hospital partition walls
        _iv0.set(wp.x, 1.4, wp.z);
        if (this.world.grid.hitInto(eyeP, _iv0, false, _iHit).t < 0.94) continue;
        alarm = true;
        const now = now0;
        if (!staff.surrender) {
          staff.surrender = true; staff.pleaT = 4.2;
          const pool = HOSP_FIRST[staff.staffRole || "triage"] || HOSP_FIRST.triage;
          if (this.say) this.say(pool[(I.R() * pool.length) | 0], staff);
          if (!I.alarmed) this.reportCrime("assault");
        } else {
          staff.pleaT = (staff.pleaT || 0) - dt;
          if (staff.pleaT <= 0) {
            staff.pleaT = 4.8 + I.R() * 2.4;
            if (this.say) this.say(HOSP_PLEA[(I.R() * HOSP_PLEA.length) | 0], staff);
          }
        }
        // Holding triage or pharmacy staff at gunpoint yields trauma supplies + petty cash
        if ((staff.worker || staff.staffRole === "tech") && now - (st.robbedAt || -1e9) > 120) {
          if (I.holdTick !== I.t) { I.holdTick = I.t; I.holdT += dt; }   // once a frame, however many staff are in view
          if (I.holdT >= 2.6) {
            st.robbedAt = now; I.holdT = 0;
            const haul = 90 + ((I.R() * 85) | 0);
            if (this.playerLife) { this.playerLife.health = Math.min(100, (this.playerLife.health || 100) + 50); this.playerLife.sync(); }
            if (this.hud) { this.hud.addCash(haul); this.hud.subtitle(`Grabbed trauma supplies & petty cash (+50 HP, +$${haul})`); }
            if (this.sfx.click) this.sfx.click();
            this.reportCrime("shots");
          }
        }
      }
    } else if (I.till && wk) {
      if (!this.shopMenu && !this.watch && this.robTick(dt, wk, aimingGun, look, st)) alarm = true;
    } else if (aimingGun && !this.shopMenu && !this.watch && I.kind !== "home") {
      // Decoupled indoor gunpoint: works in precinct, residential apartments/houses, shops, offices, and theatres (LOS-verified)
      const target = wk || this.people.find((q) => !q.dead && !q.incap && !q.ko && !q.breachCop);
      if (target) {
        const wp = target.h.group.position;
        const dx = wp.x - P.x, dz = wp.z - P.z, dist = Math.hypot(dx, dz);
        if (dist < 7.0 && dist > 0.01 && (look.x * dx + look.z * dz) / dist > 0.72) {
          _iv0.set(wp.x, 1.4, wp.z);
          if (this.world.grid.hitInto(eyeP, _iv0, false, _iHit).t >= 0.94) {
            alarm = true;
            if (I.kind === "precinct") {
              if (!target.armed) {
                target.armed = true; target.fireT = 0.55; target.surrender = false;
                this.acquireCopGun(target);
                if (this.say) this.say("MKPD! Drop the weapon—officer under fire in the precinct!", target);
                this.triggerBuildingAlarm("copassault", target, 2);
              }
            } else if (I.kind === "apartment" || I.kind === "house") {
              if (!target.surrender) {
                target.surrender = true;
                if (this.say) this.say(["Get out of my place! Who the hell are you?!", "Please—don't shoot! Take whatever, just leave!"][(I.R() * 2) | 0], target);
                this.reportCrime("assault");
              }
            } else if (wk && SHOP_MENUS[I.kind]) {
              const aura = this.mental && this.mental.getSocialAura ? this.mental.getSocialAura() : 0;
              const bold = ["gunshop", "pawn", "bar"].includes(I.kind);
              const boldChance = bold ? (aura < -0.4 ? 0.42 : 0.55) : 0;
              if (!wk.surrender && !wk.armed) {
                if (bold && I.R() < boldChance) {
                  wk.armed = true; wk.fireT = 0.85;
                  this.acquireCopGun(wk);
                  if (this.say) this.say("Wrong place to pull iron!", wk);
                  this.reportCrime("assault");
                } else {
                  wk.surrender = true; I.holdT = 0;
                  if (this.say) this.say("Okay, okay! Don't shoot! I'm opening the till!", wk);
                  this.reportCrime("assault");
                }
              }
              if (wk.surrender && now0 - (st.robbedAt || -1e9) > 120) {
                I.holdT += dt * (aura < -0.4 ? 1.15 : 1.0);
                if (I.holdT >= 2.6) {
                  st.robbedAt = now0; I.holdT = 0;
                  const haul = 180 + ((I.R() * 370) | 0);
                  if (this.hud) { this.hud.addCash(haul); this.hud.subtitle(`Cleared the register: +$${haul}!`); }
                  if (this.sfx.click) this.sfx.click();
                  this.reportCrime("shots");
                }
              }
            } else if (!target.surrender) {
              target.surrender = true;
              if (this.say) this.say("Hands up—don't shoot! Somebody call the police!", target);
              this.reportCrime("assault");
            }
          }
        }
      }
    }

    if (I.till) {
      const T = I.till, recent = now0 - (st.robbedAt || -1e9) < 120;
      T.target = Math.max(T.want || 0, recent ? 1 : 0);
      T.open += (T.target - T.open) * Math.min(1, dt * (T.target ? 7 : 4));
      T.g.position.z = T.z + T.open * 0.3;
      if (!T.empty && recent) { T.empty = true; this.tillBills(false); }
    }
    if (I.bell && (I.bellT -= dt) <= 0) { I.bell.stop(); I.bell = null; }
    if (I.alarmSfx && ALARM_TYPE[I.kind] !== "hospital" && (I.bellT -= dt) <= 0) { I.alarmSfx.stop(); I.alarmSfx = null; }

    // Indoor witnesses: NPCs must trigger building alarms or finish 911 calls (less likely while threatened)
    if (I.kind !== "bank") this.tickWitnesses(dt, P, aimingGun, look, eyeP);   // the bank runs its own (heist.js)
    // Flashing alarm beacons, hospital red lockdown light pulse & repeating distorted Code Silver PA
    this.tickAlarmVisualsAndPa(dt);

    // Tactical indoor firefight: MKPD Breach Squad (flanking + separation + AttackTokens) & armed clerks
    const diff = difficulty();
    if (this.breachTokens) {
      this.breachTokens.setLimit(diff.attackTokens ?? 2);
      this.breachTokens.tick(I.t);
    }
    const pSpd = this.player.speed || 0;
    for (const shooter of this.people) {
      if (shooter.dead || shooter.incap || shooter.ko || shooter.down > 0 || (!shooter.armed && !shooter.breachCop)) continue;
      const sp = shooter.h.group.position;
      const dx = P.x - sp.x, dz = P.z - sp.z, d = Math.hypot(dx, dz) || 1;
      _iv0.set(sp.x, 1.45, sp.z); _iv1.set(P.x, 1.2, P.z);
      const hasLos = this.world.grid.hitInto(_iv0, _iv1, false, _iHit).t >= 0.96;
      const limbMult = shooter.limp ? 0.65 : 1.0;

      // Armed shotgun clerk peeks slightly left/right along the counter if LOS is blocked by shelving/pillars
      if (shooter.shotgun && I.till && !hasLos) {
        const wantX = I.till.x + 0.12 + Math.sin(I.t * 1.4) * 0.65;
        sp.x += (wantX - sp.x) * Math.min(1, dt * 2.5);
      }

      // Breach officers advance with role-based flanking (pointman pushes, flankers offset ±2.1m) + cop-cop separation
      let moving = false;
      if (shooter.breachCop && (d > 4.2 || !hasLos)) {
        shooter.breachRepathT = (shooter.breachRepathT || 0) - dt;
        if (I.nav && (shooter.breachRepathT <= 0 || !shooter.breachPath)) {
          shooter.breachRepathT = 0.65;
          let gx = P.x - I.ox, gz = P.z - I.oz;
          if (shooter.breachRole === "flankerL" || shooter.breachRole === "flankerR") {
            const side = shooter.breachRole === "flankerL" ? 1 : -1;
            const perpX = -dz / d, perpZ = dx / d;
            const candX = Math.max(0.6, Math.min(I.w - 0.6, gx + perpX * side * 2.1));
            const candZ = Math.max(0.6, Math.min(I.d - 0.6, gz + perpZ * side * 2.1));
            const nc = I.nav.near(candX, candZ);
            if (nc) { gx = (nc[0] + 0.5) * 0.25; gz = (nc[1] + 0.5) * 0.25; }
          }
          shooter.breachPath = I.nav.path(sp.x - I.ox, sp.z - I.oz, gx, gz);
          shooter.breachPi = 1;
        }
        let tx = P.x, tz = P.z;
        if (shooter.breachPath && shooter.breachPi < shooter.breachPath.length) {
          const wp = shooter.breachPath[shooter.breachPi];
          tx = I.ox + wp[0]; tz = I.oz + wp[1];
          if (Math.hypot(tx - sp.x, tz - sp.z) < 0.45 && shooter.breachPi + 1 < shooter.breachPath.length) {
            shooter.breachPi++;
            const wp2 = shooter.breachPath[shooter.breachPi];
            tx = I.ox + wp2[0]; tz = I.oz + wp2[1];
          }
        }
        let mx = tx - sp.x, mz = tz - sp.z;
        // Cop-cop separation so breach squads fan out cleanly instead of stacking
        for (const other of this.breachCops) {
          if (other === shooter || other.dead || other.incap || other.ko || other.down > 0) continue;
          const op = other.h.group.position;
          const sx = sp.x - op.x, sz = sp.z - op.z, sd = Math.hypot(sx, sz);
          if (sd > 0.001 && sd < 0.9) {
            const push = (0.9 - sd) * 2.2;
            mx += (sx / sd) * push; mz += (sz / sd) * push;
          }
        }
        const md = Math.hypot(mx, mz) || 1;
        const speed = (hasLos ? 2.7 : 3.5) * limbMult;
        const step = Math.min(md, speed * dt);
        const q = { x: sp.x + (mx / md) * step, z: sp.z + (mz / md) * step };
        this.world.grid.resolve(q, 0.35, 0, 1.8);
        sp.x = q.x; sp.z = q.z;
        moving = step > 0.005;
        shooter.h.group.rotation.y = hasLos ? Math.atan2(dx, dz) : Math.atan2(mx, mz);
      } else if (!shooter.bankMoving) {
        shooter.h.group.rotation.y = Math.atan2(dx, dz);
      }
      if (shooter.breachCop && shooter.act && shooter.mixer) {
        const wTgt = moving ? 1 : 0;
        shooter.wW = (shooter.wW ?? 0) + (wTgt - (shooter.wW ?? 0)) * Math.min(1, dt * 8);
        if (shooter.act.walk) { shooter.act.walk.setEffectiveWeight(shooter.wW); shooter.act.walk.timeScale = 1.25 * limbMult; }
        if (shooter.act.idle) shooter.act.idle.setEffectiveWeight(1 - shooter.wW);
        if (shooter.act.run) shooter.act.run.setEffectiveWeight(0);
        shooter.mixer.update(dt);
        walker(this.world,this.sfx,shooter);
      }
      // Position visible sidearm on armed breach cops / desk officers
      if (shooter.copGun) this.placeCopGun(shooter, dx, dz, d);

      const armPen = shooter.armHurt ? 0.22 : 0;
      shooter.fireT = (shooter.fireT || 1.0) - dt;
      if (shooter.fireT <= 0 && d < 18) {
        if (shooter.shotgun && this.clerkGun) {   // pump gun from behind the counter: slow, brutal up close
          shooter.fireT = (1.35 + Math.random() * 0.6) * (shooter.armHurt ? 1.25 : 1);
          const G = this.clerkGun, muzzle = _iv2.copy(G.userData.muzzle); G.localToWorld(muzzle);
          if (this.sfx.boom) this.sfx.boom(d, 0, source(this.world,muzzle,true)); else if (this.sfx.shot) this.sfx.shot(d, 0);
          _iv3.copy(_iv1).sub(muzzle).normalize();
          if (this.fx && this.fx.puff) {
            this.fx.puff(muzzle, _iv0.copy(_iv3).multiplyScalar(1.2), 0.7, 0.8, 0xb8b2a8, 0.35);
            this.fx.puff(muzzle, _iv0.copy(_iv3).multiplyScalar(0.3), 0.35, 0.12, 0xffc060, 0.9);
          }
          G.userData.kick = 1;
          if (this.world.grid.hitInto(muzzle, _iv1, false, _iHit).t >= 0.96 && this.playerLife) {
            const dmg = d < 3 ? 46 : d < 6 ? 30 : d < 10 ? 16 : 7;
            const hitP = Math.max(0.2, (d < 6 ? 0.88 : 0.56) - armPen - pSpd * 0.04);
            if (Math.random() < hitP) this.playerLife.damage(dmg, { point: _iv1.clone(), dir: new THREE.Vector3(dx / d, 0, dz / d), force: d < 4 ? 5 : 3, cause: "bullet" });
          }
          if (this.say && Math.random() < 0.3) this.say(["Get out of my store!", "Come on then!", "I got more shells, man!"][(Math.random() * 3) | 0], shooter);
          continue;
        }
        if (!hasLos) {
          if (shooter.breachCop && this.breachTokens) this.breachTokens.release(shooter);
          shooter.fireT = 0.25;
          continue;
        }
        // Fair combat pacing: breach officers share AttackTokens so squads alternate bursts instead of instant-deleting the player
        if (shooter.breachCop && this.breachTokens) {
          const pri = (shooter.breachRole === "pointman" ? 1.2 : 1.0) + Math.max(0, 1 - d / 18);
          if (!this.breachTokens.request(shooter, pri, 1.4, I.t)) {
            shooter.fireT = 0.28 + Math.random() * 0.2;
            continue;
          }
        }
        shooter.fireT = (shooter.breachCop ? (0.85 + Math.random() * 0.55) : (1.1 + Math.random() * 0.65)) * (shooter.armHurt ? 1.25 : 1);
        if (this.sfx.shot) this.sfx.shot(d, 0, source(this.world,shooter.h.group.position,true));
        if (this.fx && this.fx.puff) {
          const mz = shooter.copGun ? _iv2.copy(shooter.copGun.userData.muzzle).applyMatrix4(shooter.copGun.matrixWorld) : _iv2.set(sp.x + (dx / d) * 0.45, 1.38, sp.z + (dz / d) * 0.45);
          this.fx.puff(mz, _iv3.set((dx / d) * 0.5, 0.05, (dz / d) * 0.5), 0.28, 0.1, 0xffd070, 0.85);
        }
        const distAcc = Math.max(0.28, 0.72 - d * 0.022 - pSpd * 0.045 - armPen);
        if (Math.random() < distAcc && this.playerLife) {
          this.playerLife.damage(shooter.breachCop ? 14 : 18, { point: _iv1.clone(), dir: new THREE.Vector3(dx / d, 0, dz / d), force: 2.2, cause: "bullet" });
        }
      }
    }

    // Countdown for MKPD Breach Squad (plus backup wave if all breach cops are downed while still wanted)
    if (I.breachQueue && I.breachQueue.length) {   // the bank's team, through the breached door one at a time
      for (let i = I.breachQueue.length - 1; i >= 0; i--) { const q = I.breachQueue[i]; if ((q.t -= dt) <= 0) { I.breachQueue.splice(i, 1); this.enterBreachCop(q.cop, q.idx, true); } }
    }
    if (I.approach && I.breachT0) {   // the sirens close in over the last 40 s
      const k = Math.max(0, Math.min(1, 1 - I.breachT / Math.min(40, I.breachT0)));
      I.approach.set(30 + (1 - k) * 600, I.breachT < 40 || k > 0);
      if (!I.stackSaid && I.breachT < 6 && I.breachT > 0) { I.stackSaid = true; if (this.hud) this.hud.subtitle("MKPD Radio: On scene. Stacking up on the front door.", { priority: true }); }
    }
    if (I.breachStarted && this.police && this.police.level > 0) {
      const liveBreach = this.breachCops.some((c) => !c.dead && !c.incap && !c.ko && !(c.down > 0)) || !!(I.breachQueue && I.breachQueue.length);
      if (!liveBreach) {
        if (I.breachT <= 0 && this.breachCops.length > 0 && (I.breachWave || 0) < 3) {
          I.breachT = I.kind === "bank" ? 20 + Math.random() * 20 : 18;
          if (this.hud) this.hud.subtitle("MKPD Radio: Officers down inside! Backup breach team en route!", { priority: true });
        }
        I.breachT -= dt;
        if (I.breachT <= 0) this.spawnBreachSquad();
      }
    }

    if (I.rob || (wk && wk.armed) || I.alarmed) alarm = true;
    if (I.rout) { I.rout.playerPos = P; I.rout.tick(dt, P, alarm); I.rout.react(dt); }
    this.robAfterPose();
    if (!alarm && wk && !I.greeted && I.t > 0.9) {
      I.greeted = true;
      const L = GREET[I.kind];
      if (L && this.say) this.say(L[(I.R() * L.length) | 0], wk);
    }
  }

  /* ---------------- television ---------------- */
  tvData() { return Interiors.tvD || (Interiors.tvD = fetch(new URL("../media/tv/shows.json", import.meta.url)).then((r) => r.json()).catch(() => ({ shows: {} }))); }
  tvNow(ch, D) {
    const C2 = CHANNELS[ch], ds = C2.list.map((id) => (D.shows[id] || { dur: 30 }).dur), tot = ds.reduce((x, y) => x + y, 0);
    let t = (TVCLOCK() + ch * 311.7) % tot;
    for (let i = 0; i < ds.length; i++) { if (t < ds[i]) return [C2.list[i], t, ds[i]]; t -= ds[i]; }
    return [C2.list[0], 0, ds[0]];
  }
  addTV(a, ox, oz, g, R) {
    const [x0, x1, y0, y1, z0, z1, face, kind] = a, ax = face[1] === "x", sg = face[0] === "+" ? 1 : -1;
    const wv = ax ? z1 - z0 : x1 - x0, hv = y1 - y0;
    const cx = ox + (ax ? (sg > 0 ? x1 : x0) + sg * 0.008 : (x0 + x1) / 2), cz = oz + (ax ? (z0 + z1) / 2 : (sg > 0 ? z1 : z0) + sg * 0.008);
    const v = document.createElement("video"); v.playsInline = true; v.preload = "auto"; v.setAttribute("playsinline", "");
    this.tvMount(v);
    const tvTex = new THREE.VideoTexture(v); tvTex.colorSpace = THREE.SRGBColorSpace; tvTex.minFilter = tvTex.magFilter = THREE.LinearFilter; tvTex.generateMipmaps = false;
    const sc = document.createElement("canvas"); sc.width = 64; sc.height = 48; const st = new THREE.CanvasTexture(sc); st.magFilter = st.minFilter = THREE.NearestFilter; st.generateMipmaps = false;
    const mat = new THREE.MeshBasicMaterial({ map: st, toneMapped: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(wv, hv), mat); mesh.position.set(cx, (y0 + y1) / 2, cz);
    mesh.rotation.y = ax ? sg * Math.PI / 2 : sg > 0 ? 0 : Math.PI; g.add(mesh);
    const cinema = kind === "cinema";
    const T = {
      v, tex: tvTex, st, sc, mat, mesh, pos: new THREE.Vector3(cx, (y0 + y1) / 2, cz), n: new THREE.Vector3(ax ? sg : 0, 0, ax ? 0 : sg), wv, hv,
      ch: cinema ? 3 : [0, 0, 1, 2, 4][(R() * 5) | 0], snow: 0.5, line: -1, cinema, seek: null, at: 0, still: 0, blocked: false, awaitSeek: false
    };
    v.addEventListener("ended", () => this.tvTune(T, true));
    v.addEventListener("loadedmetadata", () => this.tvSeek(T));
    v.addEventListener("seeked", () => { T.tex.needsUpdate = true; if (T.awaitSeek) { T.awaitSeek = false; if (!this.tvPaused) this.tvPlay(T); } });
    this.tvs.push(T); this.tvListen(); this.tvTune(T);
  }
  tvMount(v) {
    if (!this.tvHost) {
      const h = document.createElement("div"); h.setAttribute("aria-hidden", "true");
      h.style.cssText = "position:absolute;left:0;bottom:0;width:4px;height:4px;overflow:hidden;opacity:0;pointer-events:none";
      this.root.appendChild(h); this.tvHost = h;
    }
    v.style.width = "4px"; v.style.height = "4px"; this.tvHost.appendChild(v);
  }
  tvListen() {
    if (this.tvEars) return;
    this.tvEars = () => { for (const T of this.tvs) if (T.blocked) this.tvWake(T); };
    window.addEventListener("keydown", this.tvEars); window.addEventListener("pointerdown", this.tvEars);
  }
  tvSeek(T) {
    const v = T.v;
    if (T.seek == null) { T.awaitSeek = false; if (!this.tvPaused) this.tvPlay(T); return; }
    const at = Math.min(T.seek, Math.max(0, (v.duration || 1) - 0.5)); T.seek = null;
    if (Math.abs(v.currentTime - at) < 0.05) { T.awaitSeek = false; if (!this.tvPaused) this.tvPlay(T); return; }
    T.awaitSeek = true;
    try { v.currentTime = at; } catch (e) { T.awaitSeek = false; if (!this.tvPaused) this.tvPlay(T); }
  }
  tvTune(T, ended) {
    this.tvData().then((D) => {
      if (!this.tvs.includes(T)) return;
      let [show, at] = this.tvNow(T.ch, D);
      if (ended && show === T.show) at = 0;
      if (show === T.show && T.v.src && Math.abs(T.v.currentTime - at) < 2.5 && !ended) { if (!this.tvPaused && T.v.paused) this.tvPlay(T); return; }
      if (show === T.show && T.v.src && T.v.readyState >= 1) {
        T.awaitSeek = Math.abs(T.v.currentTime - at) >= 0.35;
        try { if (T.awaitSeek) T.v.currentTime = at; } catch (e) { T.awaitSeek = false; }
        if (!this.tvPaused && !T.awaitSeek) this.tvPlay(T);
      } else {
        T.show = show; T.line = -1; T.seek = at; T.awaitSeek = true; T.still = 0;
        T.v.src = new URL("../media/tv/" + show + ".mp4", import.meta.url).href; T.v.load();
      }
    });
  }
  tvPlay(T) {
    if (this.tvPaused || !T || !T.v.src || T.awaitSeek) return;
    const p = T.v.play(); if (!p || !p.catch) return;
    p.catch((err) => {
      if (!this.tvs.includes(T) || this.tvPaused) return;
      if (!err || err.name === "AbortError") return;
      T.blocked = true; T.v.muted = true; T.v.play().catch(() => {});
    });
  }
  tvWake(T) {
    if (!T || !T.v) return;
    T.blocked = false; T.v.muted = false; T.still = 0;
    if (!this.tvPaused) this.tvPlay(T);
    if (T.v.readyState >= 2 && T.v.videoWidth > 0 && !T.v.seeking) T.tex.needsUpdate = true;
  }
  tvChannel(T, to) {
    if (T.cinema) return;
    const n = CHANNELS.length; T.ch = ((to != null ? to : T.ch) % n + n) % n; T.snow = 0.35; T.v.pause(); this.tvTune(T); this.osd(T);
    if (this.sfx.sample) this.sfx.sample("remote", { vol: 0.6 }); else if (this.sfx.click) this.sfx.click();
  }
  osd(T) {
    const C2 = CHANNELS[T.ch];
    if (!this.osdEl) {
      this.osdEl = document.createElement("div"); this.osdEl.className = "tv-osd";
      this.osdEl.style.cssText = "position:absolute;right:6%;top:9%;font:italic 900 36px/1 Chivo,monospace;color:#7CFF8A;text-shadow:0 0 8px #2f8,3px 3px 0 #000;opacity:0;transition:opacity .25s;pointer-events:none;z-index:30";
      this.root.appendChild(this.osdEl);
    }
    this.osdEl.innerHTML = `${C2.n}<div style="font:italic 800 15px Chivo,sans-serif;letter-spacing:.08em;margin-top:4px">${C2.name}</div>`; this.osdEl.style.opacity = 1;
    clearTimeout(this.osdT); this.osdT = setTimeout(() => { this.osdEl.style.opacity = 0; }, 2200);
  }
  tickTV(dt, cam) {
    if (!this.tvs.length) return;
    const S = window.LT_SET, vol = S ? (S.get("master") ?? 100) / 100 * (S.get("sfx") ?? 100) / 100 : 1, subs = !S || S.get("subtitles") !== false;
    let near = this.watch ? this.watch.T : null, nd = 7;
    for (const T of this.tvs) {
      const d = this.watch && this.watch.T === T ? 1.2 : cam.distanceTo(T.pos);
      T.v.volume = Math.max(0, Math.min(1, vol * (T.cinema ? 1 : 0.85) / (1 + (d / (T.cinema ? 7 : 3.2)) ** 2)));
      if (!T.blocked) T.v.muted = false;
      if (T.tex.minFilter !== THREE.LinearFilter || T.tex.magFilter !== THREE.LinearFilter || T.tex.generateMipmaps) { T.tex.minFilter = T.tex.magFilter = THREE.LinearFilter; T.tex.generateMipmaps = false; }
      if (T.snow > 0) T.snow = Math.max(0, T.snow - dt);
      const frame = T.v.readyState >= 2 && T.v.videoWidth > 0 && !T.v.seeking && T.snow <= 0;
      if (!frame) {
        if ((T.snow > 0 || T.mat.map !== T.tex) && ((T.hiss = (T.hiss || 0) - dt) <= 0 || T.mat.map !== T.st)) {
          // new snow about 14 times a second, into the same pixels: every frame was more work and more garbage for no more snow
          T.hiss = 1 / 14;
          const x = T.sc.getContext("2d"), im = T.im || (T.im = x.createImageData(64, 48)), px = T.px || (T.px = new Uint32Array(im.data.buffer));
          for (let k = 0; k < px.length; k++) px[k] = 0xff000000 | ((Math.random() * 256) | 0) * 0x010101;
          x.putImageData(im, 0, 0); T.st.needsUpdate = true; if (T.mat.map !== T.st) { T.mat.map = T.st; T.mat.needsUpdate = true; }
        }
      } else { T.tex.needsUpdate = true; if (T.mat.map !== T.tex) { T.mat.map = T.tex; T.mat.needsUpdate = true; } }
      if (T.awaitSeek) { T.still += dt; if (T.still > 1.2) { T.awaitSeek = false; T.still = 0; this.tvPlay(T); } }
      else if (!this.tvPaused && T.v.src) {
        if (T.v.paused) { T.still += dt; if (T.still > 0.3) { T.still = 0; this.tvPlay(T); } }
        else if (frame) { if (Math.abs(T.v.currentTime - T.at) > 0.02) { T.at = T.v.currentTime; T.still = 0; } else { T.still += dt; if (T.still > 0.9) { T.still = 0; this.tvPlay(T); } } }
      }
      if (!near && d < nd && T.snow <= 0) { nd = d; near = T; }
    }
    if (near && subs && !(this.life && this.life.active) && this.hud && this.hud.subtitle && near.snow <= 0) this.tvData().then((D) => {
      const sh = D.shows && D.shows[near.show]; if (!sh) return;
      const t = near.v.currentTime, k = sh.lines.findIndex((l) => t >= l[0] && t <= l[1]);
      if (k >= 0 && k !== near.line) { near.line = k; this.hud.subtitle(sh.lines[k][2] + ": " + sh.lines[k][3]); }
    });
  }
  pauseTV(on) { this.tvPaused = on; for (const T of this.tvs) { if (on) T.v.pause(); else this.tvWake(T); } }
  clearTV() {
    this.endWatch(true);
    for (const T of this.tvs) { T.v.pause(); T.v.removeAttribute("src"); T.v.load(); if (T.v.parentNode) T.v.parentNode.removeChild(T.v); T.tex.dispose(); T.st.dispose(); T.mat.dispose(); T.mesh.geometry.dispose(); }
    this.tvs = []; if (this.tvHost && this.tvHost.parentNode) { this.tvHost.parentNode.removeChild(this.tvHost); this.tvHost = null; }
  }

  /* ---------------- sitting down to watch ---------------- */
  seatNear() {
    const I = this.inside; if (!I || !I.acts || this.watch || !this.tvs.length) return null;
    const P = this.player.pos; let best = null, bd = 1.25;
    for (const a of I.acts) {
      if (a.type !== "sit" || a.does !== "watch" || (I.rout && I.rout.busy.has(a))) continue;
      const d = Math.hypot(P.x - (I.ox + a.x), P.z - (I.oz + a.z)); if (d < bd) { bd = d; best = a; }
    }
    return best;
  }
  startWatch(a) {
    const I = this.inside, sx = I.ox + a.x, sz = I.oz + a.z, fx = Math.sin(a.face || 0), fz = Math.cos(a.face || 0);
    let T = null, bs = -1; for (const t of this.tvs) { const dx = t.pos.x - sx, dz = t.pos.z - sz, d = Math.hypot(dx, dz) || 1, sc = (dx * fx + dz * fz) / d / (1 + d * 0.05); if (sc > bs) { bs = sc; T = t; } }
    if (!T) return;
    if (I.rout) I.rout.busy.add(a);
    const off = I.rout ? I.rout.stand(a)[2] : 0.47, stand = new THREE.Vector3(sx + fx * off, 0, sz + fz * off);   // the same footing as everyone else (raked rows, tables)
    const P = this.player; P.vel.set(0, 0, 0);
    this.watch = { a, T, k: 0, out: false, look: new THREE.Vector3(), phase: P.pos.distanceTo(stand) > 0.12 ? "walk" : "turn", st: 0, stand, off, face: a.face || 0, tSeat: 0 };
    this.tvWake(T);
    if (!this.bar) { this.bar = document.createElement("div"); this.bar.style.cssText = "position:absolute;left:50%;bottom:7%;transform:translateX(-50%);font:italic 700 14px Chivo,sans-serif;color:#F7F2EA;background:rgba(10,10,10,.6);padding:8px 14px;border-radius:6px;white-space:nowrap;pointer-events:none;z-index:30;opacity:0;transition:opacity .3s"; this.root.appendChild(this.bar); }
    this.bar.innerHTML = T.cinema ? "<kbd>E</kbd> Get up" : "<kbd>A</kbd> <kbd>D</kbd> Channel &nbsp;\u00b7&nbsp; <kbd>1</kbd>-<kbd>5</kbd> Pick one &nbsp;\u00b7&nbsp; <kbd>E</kbd> Get up";
  }
  endWatch(now) {
    const W = this.watch; if (!W) return;
    if (now) { if (this.inside && this.inside.rout) this.inside.rout.busy.delete(W.a); this.watch = null; if (this.bar) this.bar.style.opacity = 0; this.player.speed = 0; return; }
    if (W.phase === "walk" || W.phase === "turn") { this.endWatch(true); return; }
    W.out = true; if (this.bar) this.bar.style.opacity = 0;
  }
  get watching() { return !!this.watch; }
  watchKeys(input) {
    const W = this.watch; if (!W) return true;
    if (W.out || W.phase !== "seated") { if (input.hit("KeyE") && (W.phase === "walk" || W.phase === "turn")) this.endWatch(); return true; }
    if (input.hit("KeyE") || input.hit("Space") || input.hit("KeyW") || input.hit("KeyS")) { this.endWatch(); return true; }
    let dir = 0; if (input.hit("KeyA") || input.hit("ArrowLeft")) dir = -1; if (input.hit("KeyD") || input.hit("ArrowRight")) dir = 1;
    if (input.wheel) { dir = Math.sign(input.wheel); input.wheel = 0; }
    if (dir) this.tvChannel(W.T, W.T.ch + dir);
    for (let k = 1; k <= CHANNELS.length; k++) if (input.hit("Digit" + k)) this.tvChannel(W.T, k - 1);
    return true;
  }
  watchStep(dt) {
    const W = this.watch; if (!W) return;
    const P = this.player; P.vel.set(0, 0, 0);
    if (W.phase === "walk") {
      const d = new THREE.Vector3(W.stand.x - P.pos.x, 0, W.stand.z - P.pos.z), L = d.length(), sp = Math.min(1.25, 0.6 + L * 2);
      if (L < 0.03) { P.pos.x = W.stand.x; P.pos.z = W.stand.z; W.phase = "turn"; P.speed = 0; }
      else { const k = Math.min(L, sp * dt) / L; P.pos.x += d.x * k; P.pos.z += d.z * k; P.speed = sp; let dy = Math.atan2(d.x, d.z) - P.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); P.yaw += dy * Math.min(1, dt * 9); }
    } else P.speed = 0;
    if (W.phase === "turn") {
      let dy = W.face - P.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      P.yaw += Math.sign(dy) * Math.min(Math.abs(dy), dt * (1.4 + Math.abs(dy) * 3.2));
      if (Math.abs(dy) < 0.015) { P.yaw = W.face; W.phase = "down"; W.st = 0; }
    }
    P.pos.y = 0;
  }
  poseWatcher(dt) {
    const W = this.watch; if (!W) return;
    const P = this.player, model = P.model; if (!model) return;
    const B = Body.of(model); if (!B || !B.ok) { if (W.phase === "down") { W.phase = "seated"; this.tvWake(W.T); } if (W.phase === "up") this.endWatch(true); return; }
    model.position.copy(P.pos); model.rotation.set(0, P.yaw, 0); model.updateMatrixWorld(true);
    B.reset();
    if (W.phase === "walk" || W.phase === "turn") return;
    W.st += dt; W.tSeat += dt;
    if (W.phase === "down" && W.st > SIT_DOWN * 0.82 && !W.thud) { W.thud = true; if (this.sfx.sample) this.sfx.sample("sofa", { vol: 0.5 }); }
    B.sit({ phase: W.phase === "down" ? "down" : W.phase === "up" ? "up" : "seated", t: W.st, seat: W.a.seat ?? 0.45, back: W.off, hands: 1, tSeated: W.tSeat, recline: -0.12 });
    if (W.phase === "down" && W.st >= SIT_DOWN) {
      W.phase = "seated"; W.st = 0; this.bar.style.opacity = 1;
      this.tvWake(W.T);
      if (!W.T.cinema) { this.osd(W.T); if (this.sfx.sample) setTimeout(() => { if (this.watch === W && !W.out) { this.sfx.sample("remote", { vol: 0.6 }); this.sfx.sample("tvon", { vol: 0.35, dist: 2 }); } }, 450); }
    }
    if (W.phase === "up" && W.st >= STAND_UP) this.endWatch(true);
  }
  watchCam(camera, dt) {
    const W = this.watch; if (!W) return;
    W.k = Math.max(0, Math.min(1, W.k + (W.out || W.phase !== "seated" ? -dt * 1.4 : dt * 0.7)));
    if (W.out && W.phase === "seated" && W.k <= 0) { W.phase = "up"; W.st = 0; if (this.sfx.sample) this.sfx.sample("sofa", { vol: 0.35, rate: 1.1 }); }
    if (W.k <= 0) return;
    const T = W.T, fov = THREE.MathUtils.degToRad(camera.fov), dist = Math.max(T.hv / 0.5, T.wv / 0.5 / camera.aspect) / (2 * Math.tan(fov / 2));
    const s = W.a, I = this.inside, sx = I.ox + s.x, sz = I.oz + s.z;
    const away = new THREE.Vector3(sx - T.pos.x, 0, sz - T.pos.z); if (away.lengthSq() < 0.01) away.copy(T.n); away.normalize();
    const eye = T.pos.clone().addScaledVector(away, Math.min(dist, Math.hypot(sx - T.pos.x, sz - T.pos.z) + 0.3)); eye.y = T.pos.y + 0.08;
    if (this.rig && this.rig.bounds) { const b = this.rig.bounds; eye.x = Math.max(b.x0, Math.min(b.x1, eye.x)); eye.z = Math.max(b.z0, Math.min(b.z1, eye.z)); eye.y = Math.min(eye.y, b.y1); }
    const e = W.k * W.k * (3 - 2 * W.k);
    camera.position.lerp(eye, e); W.look.copy(camera.position).add(camera.getWorldDirection(new THREE.Vector3())).lerp(T.pos, e); camera.lookAt(W.look);
  }

  /* ---------------- rooms with per-vertex multi-color baked lighting & corner AO ---------------- */
  build(I, st) {
    const { w, d, H, kind, R } = I, g = new THREE.Group(), layers = new Map();
    const ox = ORIGIN.x - w / 2, oz = ORIGIN.z;
    const DX = I.doorX; I.exit = { x: ox + DX, z: oz + 0.9 };

    // Multi-color point lights per venue (PS1 per-vertex baked light pools + corner AO!)
    const lamps = [];
    for (let x = 2; x < w - 1; x += 4.2) for (let z = 2; z < d - 1; z += 4.2) lamps.push([x, z]);
    if (!lamps.length) lamps.push([w / 2, d / 2]);

    const night = kind === "bank" && !!this.heist && !this.heist.isOpen();   // Keys Federal after hours: troffers off, emergency light
    const dim = night ? 0.3 : {
      home: 0.85, bar: 0.56, club: 0.52, theatre: 0.44, warehouse: 0.72, garage: 0.76,
      hall: 0.84, motel: 0.76, apartment: 0.82, house: 0.82, gunshop: 0.86, precinct: 0.92, hospital: 1.02, baitshop: 0.82, store: 1.04, liquor: 0.98
    }[kind] || 0.94;
    const conv = CONV.includes(kind), brand = conv ? ["#c4262c", "#1f6a3a", "#e07a1a", "#1f4f9c"][(R() * 4) | 0] : null;
    I.brand = brand;
    const warm = night ? C("#88a8cc") : {
      home: C("#ffd9a8"), bar: C("#ff9e58"), club: C("#e046ff"), theatre: C("#ff9660"),
      motel: C("#ffca96"), apartment: C("#ffddb4"), house: C("#ffddb4"), hotel: C("#ffe0b6"),
      hospital: C("#dcf4f6"), precinct: C("#dce8f6"), gunshop: C("#ffe4b8"), baitshop: C("#d8ece8"),
      store: C("#eef4ff"), liquor: C("#f6f2ea")
    }[kind] || C("#fff4e4");
    I.baseLightCol = warm.clone();
    I.light = { dim, col: warm.clone(), kind };

    const lights = lamps.map(([lx, lz], idx) => ({
      x: lx, y: H - 0.35, z: lz,
      col: kind === "club" ? (idx % 2 ? C("#ff2ea8") : C("#2ce8ff")) : warm,
      pow: kind === "club" ? 0.82 : 0.58
    }));
    // Venue accent pools (e.g., fridge cyan glow, bar neon, hospital monitors, gunshop counter spots)
    if (kind === "store" || kind === "liquor" || kind === "pharmacy") lights.push({ x: w - 0.8, y: 1.4, z: Math.min(d - 3, 4.5), col: C("#74d0f0"), pow: 0.42 });
    if (kind === "bar") lights.push({ x: 1.0, y: 1.3, z: 1.6, col: C("#ff58a4"), pow: 0.48 }, { x: w / 2, y: 2.2, z: d - 1.9, col: C("#54d8e8"), pow: 0.44 });
    if (kind === "club") lights.push({ x: w / 2, y: 1.6, z: d - 2.0, col: C("#30f0ff"), pow: 0.85 }, { x: w / 2, y: 0.5, z: d * 0.5, col: C("#ff2090"), pow: 0.75 });
    if (kind === "gunshop") lights.push({ x: w / 2, y: 2.2, z: d - 2.0, col: C("#ffaa50"), pow: 0.55 });
    if (kind === "baitshop") lights.push({ x: 1.2, y: 1.3, z: d * 0.5, col: C("#40c8e8"), pow: 0.5 });
    if (kind === "hospital") {
      lights.push(
        { x: w - 4.2, y: H - 0.5, z: d - 3.0, col: C("#f2fcff"), pow: 0.95 }, // bright surgical lamp over Trauma Bay
        { x: w - 3.2, y: 1.6, z: d * 0.6, col: C("#52d8f4"), pow: 0.52 },     // Pharmacy blood-bank cooler glow
        { x: w / 2, y: 1.8, z: d - 2.8, col: C("#4af09a"), pow: 0.44 }        // ICU vital monitors glow
      );
    }

    if (night) {   // dim red pools: the way in, the alarm panel end of the back hall
      for (const [x, z] of [[DX, 1.6], [w * 0.55, d - 1.4], [w * 0.75, 13.6]]) lights.push({ x, y: 2.8, z: Math.min(d - 1, z), col: C("#ff2a14"), pow: 0.75 });
    }

    const _lc = new THREE.Color();
    const sampleLight = (x, y, z, out) => {
      const amb = kind === "club" ? 0.14 : kind === "bar" || kind === "theatre" ? 0.16 : 0.24;
      out.setRGB(warm.r * amb * dim, warm.g * amb * dim, warm.b * amb * dim);
      for (const L2 of lights) {
        const dx = x - L2.x, dy = (y - L2.y) * 0.78, dz = z - L2.z;
        const att = L2.pow * dim / (1 + (dx * dx + dy * dy + dz * dz) * 0.14);
        out.r += L2.col.r * att; out.g += L2.col.g * att; out.b += L2.col.b * att;
      }
      // Authentic PS1 corner / baseboard / ceiling-cove baked Ambient Occlusion
      const wallD = Math.min(x, w - x, z, d - z);
      const edgeAO = 0.74 + 0.26 * Math.min(1, wallD / 1.15);
      const vertAO = (0.76 + 0.24 * Math.min(1, y / 0.85)) * (0.84 + 0.16 * Math.min(1, (H - y) / 0.65));
      const ao = edgeAO * vertAO;
      out.r = Math.min(1.08, out.r * ao);
      out.g = Math.min(1.08, out.g * ao);
      out.b = Math.min(1.08, out.b * ao);
      return out;
    };

    const layer = (key, map, glow) => {
      let L2 = layers.get(key + (glow ? "g" : ""));
      if (!L2) layers.set(key + (glow ? "g" : ""), L2 = { p: [], c: [], u: [], map, glow, key });
      return L2;
    };

    /* Z-fight guard (see CLAUDE.md "Z-fighting"). No two visible faces may share a plane: every
       axis-aligned face is registered here with the side it is seen from (+1/-1, 0 = either). A new face
       that would overlap an earlier one in the same plane, seen from the same side, is stood off by ZF_IN:
       boxes grow by it, loose quads (decals, rugs, plaques, labels) move off the surface they sit on.
       Faces seen from opposite sides (a box back against a wall, a crate on a crate) are hidden contacts. */
    const ZF_IN = 0.003, zfPlanes = [new Map(), new Map(), new Map()]; let zfN = 0;
    const zfAxis = (P) => { for (let ax = 0; ax < 3; ax++) if (Math.abs(P[0][ax] - P[1][ax]) < 1e-6 && Math.abs(P[0][ax] - P[2][ax]) < 1e-6 && Math.abs(P[0][ax] - P[3][ax]) < 1e-6) return ax; return -1; };
    const zfRect = (P, ax) => { const i = ax === 0 ? 1 : 0, j = ax === 2 ? 1 : 2; return [Math.min(...P.map((q) => q[i])), Math.max(...P.map((q) => q[i])), Math.min(...P.map((q) => q[j])), Math.max(...P.map((q) => q[j]))]; };
    // faces are filed by their plane (to the nearest ZF_IN) and the half metres they span along it, so a new face is only
    // tried against its neighbours (a stocked store has thousands). The earliest one laid is still the one returned
    const zfHit = (ax, c, r, side) => {
      const M = zfPlanes[ax], u = ax ? 0 : 2, k = Math.round(c / ZF_IN), i0 = Math.floor(r[u] * 2), i1 = Math.floor(r[u + 1] * 2);
      let best = null;
      for (let p = k - 1; p <= k + 1; p++) for (let i = i0; i <= i1; i++) {
        const L2 = M.get(p * 4096 + i); if (!L2) continue;
        for (const f of L2) {
          if (best && f.n >= best.n) break;
          if (Math.abs(f.c - c) < ZF_IN * 0.66 && f.side * side >= 0 && f.r[0] < r[1] - 1e-4 && f.r[1] > r[0] + 1e-4 && f.r[2] < r[3] - 1e-4 && f.r[3] > r[2] + 1e-4) { best = f; break; }
        }
      }
      return best;
    };
    const zfAdd = (ax, c, r, side) => {
      const f = { c, r, side, n: zfN++ }, M = zfPlanes[ax], u = ax ? 0 : 2, k = Math.round(c / ZF_IN) * 4096;
      for (let i = Math.floor(r[u] * 2), i1 = Math.floor(r[u + 1] * 2); i <= i1; i++) { const L2 = M.get(k + i); if (L2) L2.push(f); else M.set(k + i, [f]); }
    };
    const zfQuad = (P, o) => {   // returns the (possibly moved) corners of a loose quad
      const ax = zfAxis(P); if (ax < 0 || o.zf === false) return P;
      const r = zfRect(P, ax), lim = ax === 0 ? w : ax === 1 ? H : d;
      let c = P[0][ax], hit = zfHit(ax, c, r, 0), n = 0;
      const dir = hit && hit.side ? hit.side : ax === 1 ? (c > H - 0.35 ? -1 : 1) : (c < lim / 2 ? 1 : -1);
      while (hit && n++ < 12) { c += dir * ZF_IN; hit = zfHit(ax, c, r, 0); }
      zfAdd(ax, c, r, o.zfSide || 0);
      return c === P[0][ax] ? P : P.map((q) => { const v = q.slice(); v[ax] = c; return v; });
    };

    // Per-vertex lit quad (supports optional grid subdivision for smooth multi-color pools on floors/walls/ceilings!)
    const quad = (a, b, c, e, col, o = {}) => {
      [a, b, c, e] = zfQuad([a, b, c, e], o);
      const L2 = layer(o.tex || "flat", o.tex ? (o.map || tex(o.tex)) : null, o.glow);
      const uv = o.uv || [[0, 0], [1, 0], [1, 1], [0, 1]], sh = o.shade || 1;
      // each corner is lit once, however many triangles meet on it
      const vert = (v, t) => {
        if (o.glow) return [v, t, col.r, col.g, col.b];
        sampleLight(v[0], v[1], v[2], _lc);
        return [v, t, col.r * _lc.r * sh, col.g * _lc.g * sh, col.b * _lc.b * sh];
      };
      const emit = (q) => { const v = q[0]; L2.p.push(ox + v[0], v[1], oz + v[2]); L2.u.push(q[1][0], q[1][1]); L2.c.push(q[2], q[3], q[4]); };
      const sub = o.sub || 0;
      if (sub > 0) {
        const lenU = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        const lenV = Math.hypot(e[0] - a[0], e[1] - a[1], e[2] - a[2]);
        const nu = Math.max(1, Math.min(20, Math.ceil(lenU / sub)));
        const nv = Math.max(1, Math.min(20, Math.ceil(lenV / sub)));
        const lerp3 = (p0, p1, p2, p3, u, v) => [
          (p0[0] * (1 - u) + p1[0] * u) * (1 - v) + (p3[0] * (1 - u) + p2[0] * u) * v,
          (p0[1] * (1 - u) + p1[1] * u) * (1 - v) + (p3[1] * (1 - u) + p2[1] * u) * v,
          (p0[2] * (1 - u) + p1[2] * u) * (1 - v) + (p3[2] * (1 - u) + p2[2] * u) * v
        ];
        const lerp2 = (u0, u1, u2, u3, u, v) => [
          (u0[0] * (1 - u) + u1[0] * u) * (1 - v) + (u3[0] * (1 - u) + u2[0] * u) * v,
          (u0[1] * (1 - u) + u1[1] * u) * (1 - v) + (u3[1] * (1 - u) + u2[1] * u) * v
        ];
        const grid = [];
        for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) grid.push(vert(lerp3(a, b, c, e, i / nu, j / nv), lerp2(uv[0], uv[1], uv[2], uv[3], i / nu, j / nv)));
        for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
          const k = j * (nu + 1) + i, k2 = k + nu + 1;
          emit(grid[k]); emit(grid[k + 1]); emit(grid[k2 + 1]);
          emit(grid[k]); emit(grid[k2 + 1]); emit(grid[k2]);
        }
        return;
      }
      const A = vert(a, uv[0]), B = vert(b, uv[1]), Cv = vert(c, uv[2]);
      emit(A); emit(B); emit(Cv);
      if (c !== e) { emit(A); emit(Cv); emit(vert(e, uv[3])); }
    };

    const solid = (x0, x1, z0, z1, h = 2) => { this.solid.push(this.world.grid.box(ox + x0, oz + z0, ox + x1, oz + z1, h)); };
    const contacts=[];
    const box = (x0, x1, y0, y1, z0, z1, col, o = {}) => {
      if(y0<.05 && y1>.18 && y1<H-.25 && o.solid!==false && x1-x0>.13 && z1-z0>.13) {
        contacts.push([x0,x1,z0,z1]);
      }
      if (o.skip) { if (o.solid !== false && y0 < 1.6) solid(x0, x1, z0, z1, y1); return; }
      // grow the box off any same-facing face it would share a plane with (Z-fight guard above)
      const under = y0 > 0.02;   // raised boxes get an underside: an open bottom shows contacts inside the box from below
      const faces = () => [[1, y1, [x0, x1, z0, z1], 1], ...(under ? [[1, y0, [x0, x1, z0, z1], -1]] : []), [2, z0, [x0, x1, y0, y1], -1], [2, z1, [x0, x1, y0, y1], 1], [0, x0, [y0, y1, z0, z1], -1], [0, x1, [y0, y1, z0, z1], 1]];
      if (o.zf !== false) {
        for (let n = 0; n < 12 && faces().some(([ax, c, r, sd]) => zfHit(ax, c, r, sd)); n++) { x0 -= ZF_IN; x1 += ZF_IN; z0 -= ZF_IN; z1 += ZF_IN; y1 += ZF_IN; if (under) y0 -= ZF_IN; }
        for (const [ax, c, r, sd] of faces()) zfAdd(ax, c, r, sd);
      }
      const c = typeof col === "string" ? C(col) : col, s = o.shade || 1, t = o.tex ? { tex: o.tex, zf: false } : { zf: false }, gl = o.glow;
      const k = o.uvs || 1, sx = (x1 - x0) * k, sy = (y1 - y0) * k, sz = (z1 - z0) * k;
      // a fitted print's top shows the top strip of it, as deep as the box, instead of a smeared sliver
      const k1 = 1 - Math.min(1, (z1 - z0) / (y1 - y0));
      quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], c, { ...t, shade: 1.05 * s, glow: gl, uv: o.fit ? [[1, k1], [0, k1], [0, 1], [1, 1]] : [[0, 0], [sx, 0], [sx, sz], [0, sz]] });
      // each side's u runs left to right as seen from outside that side, so print reads the right way round
      const R2 = (u) => (o.fit ? [[1, 0], [0, 0], [0, 1], [1, 1]] : [[u, 0], [0, 0], [0, sy], [u, sy]]);
      quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], c, { ...t, shade: 0.82 * s, glow: gl, uv: R2(sx) });
      quad([x1, y0, z1], [x0, y0, z1], [x0, y1, z1], [x1, y1, z1], c, { ...t, shade: 0.72 * s, glow: gl, uv: R2(sx) });
      quad([x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1], c, { ...t, shade: 0.66 * s, glow: gl, uv: R2(sz) });
      quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], c, { ...t, shade: 0.76 * s, glow: gl, uv: R2(sz) });
      if (under) quad([x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0], c, { ...t, shade: 0.55 * s, glow: gl, uv: [[0, 0], [sx, 0], [sx, sz], [0, sz]] });
      if (o.solid !== false && y0 < 1.6) solid(x0, x1, z0, z1, y1);
    };
    const plaque = (wall, at, bw, bh, y, map, glow = false) => {
      map.userData.fit?.(bw / bh);
      const e = 0.03, o = { tex: "board" + Math.random(), map, glow, uv: [[0, 0], [1, 0], [1, 1], [0, 1]] }, y0 = y, y1 = y + bh, a0 = at - bw / 2, a1 = at + bw / 2;
      if (wall === "b") quad([a1, y0, d - e], [a0, y0, d - e], [a0, y1, d - e], [a1, y1, d - e], C("#fff"), o);
      else if (wall === "f") quad([a0, y0, e], [a1, y0, e], [a1, y1, e], [a0, y1, e], C("#fff"), o);
      else if (wall === "l") quad([e, y0, a1], [e, y0, a0], [e, y1, a0], [e, y1, a1], C("#fff"), o);
      else quad([w - e, y0, a0], [w - e, y0, a1], [w - e, y1, a1], [w - e, y1, a0], C("#fff"), o);
    };

    // Room shell with seed-varied tints and 1.4 m per-vertex light subdivision
    const isStore = STORES.includes(kind);
    let FLOOR = {
      diner: "checker", cafe: "parquet", barber: "checker", bar: "plank", liquor: "tile",
      laundry: "tile", hotel: "carpet", pawn: "tile", surf: "plank", motel: "bluecarpet",
      apartment: "plank", house: "parquet", home: "plank", office: "tile", warehouse: "concrete",
      garage: "concrete", theatre: "carpet", hall: "plank", checks: "tile",
      gunshop: "concrete", club: "clubfloor", precinct: "tile", hospital: "hospitaltile", baitshop: "plank", bank: "checker"
    }[kind] || "tile";
    let WALL = {
      diner: "walltile", cafe: "brick", bar: "wood", liquor: "brick", laundry: "walltile",
      barber: "walltile", hotel: "stripe", motel: "paint", apartment: "stripe", house: "cream",
      office: "paint", home: "cream", warehouse: "metal", garage: "concrete", theatre: "damask",
      hall: "brick", pawn: "brick", surf: "wood",
      gunshop: "concrete", club: "clubwall", precinct: "paint", hospital: "hospitaltile", baitshop: "wood", bank: "stripe"
    }[kind] || "paint";
    if (conv) FLOOR = kind === "store" && R() < 0.3 ? "cs_checker" : "cs_floor";
    if (conv) WALL = "cs_block";
    I.soundFloor = /carpet/.test(FLOOR) ? "carpet" : /plank|parquet/.test(FLOOR) ? "plank" : FLOOR === "concrete" ? "concrete" : "tile";
    const fs = { cs_floor: 0.6, cs_checker: 1.8 }[FLOOR] || (FLOOR === "tile" || FLOOR === "hospitaltile" ? 1 : 2), wsc = WALL === "cs_block" ? 0.8 : 2;
    const seedTint = conv ? C(["#f4eedc", "#eef0ea", "#f6ead2", "#e8eef2"][(R() * 4) | 0]) : R() < 0.5 ? C("#ffffff") : C(["#f6eee2", "#eaeef2", "#f2e8dc", "#e8eee8"][(R() * 4) | 0]);
    quad([0, 0, 0], [w, 0, 0], [w, 0, d], [0, 0, d], C("#ffffff"), { tex: FLOOR, shade: 0.96, sub: 1.4, zfSide: 1, uv: [[0, 0], [w / fs, 0], [w / fs, d / fs], [0, d / fs]] });

    const wall = (x0, z0, x1, z1, inset) => {
      const L2 = Math.hypot(x1 - x0, z1 - z0), ix = inset[0], iz = inset[1], zfSide = Math.sign(ix + iz);
      quad([x0, 0, z0], [x1, 0, z1], [x1, H, z1], [x0, H, z0], seedTint, { tex: WALL, shade: 0.90, sub: 1.5, zfSide, uv: [[0, 0], [L2 / wsc, 0], [L2 / wsc, H / wsc], [0, H / wsc]] });
      if (conv) { // painted brand stripe + vinyl cove base, the classic corner-store wall
        quad([x0 + ix, 2.3, z0 + iz], [x1 + ix, 2.3, z1 + iz], [x1 + ix, 2.46, z1 + iz], [x0 + ix, 2.46, z0 + iz], C(brand), { zfSide });
        quad([x0 + ix, 2.5, z0 + iz], [x1 + ix, 2.5, z1 + iz], [x1 + ix, 2.54, z1 + iz], [x0 + ix, 2.54, z0 + iz], C("#f4f0e4"), { zfSide });
      }
      quad([x0 + ix, 0, z0 + iz], [x1 + ix, 0, z1 + iz], [x1 + ix, 0.14, z1 + iz], [x0 + ix, 0.14, z0 + iz], C("#302a26"), { zfSide });
      if (["diner", "cafe", "hotel", "apartment", "house", "bar", "hall", "home", "precinct", "bank"].includes(kind)) {
        quad([x0 + ix, 0.95, z0 + iz], [x1 + ix, 0.95, z1 + iz], [x1 + ix, 1.03, z1 + iz], [x0 + ix, 1.03, z0 + iz], C(kind === "diner" ? "#a62e22" : kind === "precinct" ? "#263c5a" : "#5a3e28"), { zfSide });
      }
    };
    wall(0, 0, w, 0, [0, 0.02]); wall(w, 0, w, d, [-0.02, 0]); wall(w, d, 0, d, [0, -0.02]); wall(0, d, 0, 0, [0.02, 0]);
    for (const [x0, z0, x1, z1] of [[-0.5, -0.5, w + 0.5, 0], [w, -0.5, w + 0.5, d + 0.5], [-0.5, d, w + 0.5, d + 0.5], [-0.5, -0.5, 0, d + 0.5]]) solid(x0, x1, z0, z1, H + 2);
    const ceilTex = conv ? "cs_ceiling" : ["warehouse", "garage", "gunshop", "club"].includes(kind) ? "concrete" : "ceil", cs = conv ? 2.4 : 1.2;
    quad([0, H, 0], [w, H, 0], [w, H, d], [0, H, d], kind === "club" ? C("#2c2438") : C("#ffffff"), { tex: ceilTex, shade: conv ? 0.9 : 0.78, sub: 1.6, zfSide: -1, uv: [[0, 0], [w / cs, 0], [w / cs, d / cs], [0, d / cs]] });

    const PENDANT = ["bar", "apartment", "house", "motel", "hotel", "theatre", "home", "cafe", "baitshop"];
    for (let i = 0; i < lamps.length; i++) {
      const [lx, lz] = lamps[i];
      if (PENDANT.includes(kind)) {
        box(lx - 0.18, lx + 0.18, H - 0.55, H - 0.3, lz - 0.18, lz + 0.18, warm.clone(), { glow: true, solid: false });
        box(lx - 0.02, lx + 0.02, H - 0.3, H, lz - 0.02, lz + 0.02, "#222", { solid: false });
      } else if (kind === "club") {
        box(lx - 0.25, lx + 0.25, H - 0.25, H - 0.08, lz - 0.25, lz + 0.25, i % 2 ? C("#ff2ea8") : C("#2ce8ff"), { glow: true, solid: false });
      } else if (conv) { // recessed 2x4 fluorescent troffer: steel frame + glowing prismatic lens
        box(lx - 0.66, lx + 0.66, H - 0.05, H - 0.005, lz - 0.34, lz + 0.34, "#c8c8cc", { tex: "steel", solid: false });
        quad([lx - 0.6, H - 0.055, lz - 0.29], [lx + 0.6, H - 0.055, lz - 0.29], [lx + 0.6, H - 0.055, lz + 0.29], [lx - 0.6, H - 0.055, lz + 0.29], C(R() < 0.06 ? "#b8c0c8" : "#f4f8ff"), { tex: "troffer", glow: true });
      } else {
        quad([lx - 0.6, H - 0.02, lz - 0.25], [lx + 0.6, H - 0.02, lz - 0.25], [lx + 0.6, H - 0.02, lz + 0.25], [lx - 0.6, H - 0.02, lz + 0.25], night ? C("#39424e") : warm.clone(), { glow: true });
      }
    }

    // Venue-appropriate interior exit door
    const steelDoor = ["warehouse", "garage", "gunshop", "club"].includes(kind);
    const woodDoor = ["home", "house", "apartment", "motel", "bar", "baitshop"].includes(kind);
    const doorCol = steelDoor ? C("#666a70") : woodDoor ? C("#886244") : C("#c8bcb0");
    quad([DX - 0.62, 0, 0.03], [DX + 0.62, 0, 0.03], [DX + 0.62, 2.22, 0.03], [DX - 0.62, 2.22, 0.03], doorCol, { tex: steelDoor ? "steel" : "door", shade: 0.95, uv: [[0, 0], [1.2, 0], [1.2, 2.2], [0, 2.2]] });
    box(DX - 0.75, DX - 0.62, 0, 2.34, 0.012, 0.09, "#d4cec2", { solid: false });
    box(DX + 0.62, DX + 0.75, 0, 2.34, 0.012, 0.09, "#d4cec2", { solid: false });
    box(DX - 0.75, DX + 0.75, 2.22, 2.34, 0.012, 0.09, "#d4cec2", { solid: false });
    if (!steelDoor) {
      quad([DX - 0.42, 1.25, 0.04], [DX + 0.42, 1.25, 0.04], [DX + 0.42, 2.05, 0.04], [DX - 0.42, 2.05, 0.04], C("#1c2a44"), { glow: true });
      box(DX - 0.46, DX + 0.46, 1.21, 1.25, 0.03, 0.06, "#5a4a3a", { solid: false });
      box(DX - 0.46, DX + 0.46, 2.05, 2.09, 0.03, 0.06, "#5a4a3a", { solid: false });
    }
    box(DX - 0.5, DX + 0.5, 0, 0.22, 0.03, 0.05, "#8a8a90", { tex: "steel", solid: false });
    if (!woodDoor) box(DX - 0.4, DX + 0.4, 1.0, 1.06, 0.06, 0.12, "#b8b8bc", { tex: "steel", solid: false });
    else box(DX + 0.42, DX + 0.5, 0.96, 1.04, 0.04, 0.1, "#c9a14a", { solid: false });
    // Glowing green EXIT sign above commercial doors
    // Recessed threshold and woven mat, merged into the existing room layers.
    if (!conv) {
      const trim = woodDoor ? "#795035" : "#434b50";
      const matColor = woodDoor ? "#b38a62" : kind === "hospital" ? "#44837b" : "#586372";
      const detail = {solid:false,zf:false};
      box(DX-.78,DX+.78,.004,.012,.14,.24,"#ada799",detail);
      box(DX-.74,DX+.74,.004,.013,.31,1.14,trim,detail);
      box(DX-.69,DX+.69,.013,.02,.36,1.09,matColor,detail);
      for (let i=0;i<8;i++) box(DX-.62,DX+.62,.02,.027,.42+i*.085,.435+i*.085,trim,detail);
    }
    if (!woodDoor) plaque("f", DX, 0.52, 0.22, 2.42, board(["EXIT"], { bg: "#142218", fg: "#4eff88", big: 12 }), true);

    // Front windows
    const lived = kind === "apartment" || kind === "house" || kind === "home";
    const FACE = { shop: lived ? [0.9, 3.1, 0.9, 2.3] : [0.25, 3.75, 0.05, 2.7], stucco: [1, 3, 0.73, 2.48], siding: [1.125, 2.625, 0.75, 2.25], motel: [2.25, 3.75, 1.3, 2.33] }[I.e.face];
    if (FACE && kind !== "club") {
      const ws = I.e.ws || 0, u0 = I.uL ?? I.e.u0, u1 = I.uR ?? I.e.u1;
      for (let b = ws; b < u1; b += 4) {
        let a = Math.max(b + FACE[0], u0), c = Math.min(b + FACE[1], u1);
        const du = I.e.door; if (a < du + 0.8 && c > du - 0.8) { if (du - 0.8 - a > 0.4) c = du - 0.8; else if (c - (du + 0.8) > 0.4) a = du + 0.8; else continue; }
        if (c - a < 0.3) continue;
        const x0 = u1 - c, x1 = u1 - a, y0 = FACE[2], y1 = FACE[3];
        quad([x0, y0, 0.03], [x1, y0, 0.03], [x1, y1, 0.03], [x0, y1, 0.03], C("#121a2c"), { glow: true });
        for (let y = y0 + 0.12; y < y1; y += 0.14) quad([x0, y, 0.04], [x1, y, 0.04], [x1, y + 0.03, 0.04], [x0, y + 0.03, 0.04], C("#3a4458"), { glow: true });
        for (let k = 0; k < 3; k++) { const lx = x0 + 0.1 + R() * (x1 - x0 - 0.2), ly = y0 + 0.2 + R() * (y1 - y0 - 0.4); quad([lx, ly, 0.05], [lx + 0.05, ly, 0.05], [lx + 0.05, ly + 0.05, 0.05], [lx, ly + 0.05, 0.05], C("#ffd890"), { glow: true }); }
        box(x0 - 0.04, x1 + 0.04, y0 - 0.08, y0, 0.02, 0.16, "#c8c2b8", { solid: false });
      }
    }

    // Grounded ceiling fan with canopy, downrod & motor housing (fixed floating blades!)
    const fan = (x, z) => {
      // blades reach .71 m and hang level with the pendant shades: shift to the nearest spot clear of every lamp
      if (PENDANT.includes(kind)) {
        const clear = (px, pz) => px > 0.74 && px < w - 0.74 && pz > 0.74 && pz < d - 0.74 && lamps.every(([lx, lz]) => Math.hypot(px - lx, pz - lz) > 0.94);
        if (!clear(x, z)) spot: for (let r = 0.2; r < 2.6; r += 0.2) for (const [dx, dz] of [[0, r], [0, -r], [r, 0], [-r, 0], [r, r], [-r, r], [r, -r], [-r, -r]]) if (clear(x + dx, z + dz)) { x += dx; z += dz; break spot; }
      }
      const f = new THREE.Group(), m = this.mat("flat", null, false);
      const mkPart = (geo, shade) => {
        geo.setAttribute("color", new THREE.Float32BufferAttribute(new Array(geo.attributes.position.count * 3).fill(shade), 3));
        return new THREE.Mesh(geo, m);
      };
      f.add(mkPart(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 6).translate(0, 0.31, 0), 0.24));
      f.add(mkPart(new THREE.CylinderGeometry(0.025, 0.025, 0.34, 5).translate(0, 0.17, 0), 0.22));
      f.add(mkPart(new THREE.CylinderGeometry(0.16, 0.16, 0.1, 8), 0.32));
      const bladeGeo = new THREE.BoxGeometry(1.42, 0.03, 0.16);
      bladeGeo.setAttribute("color", new THREE.Float32BufferAttribute(new Array(bladeGeo.attributes.position.count * 3).fill(0.28), 3));
      for (const r of [0, Math.PI / 2]) { const b = new THREE.Mesh(bladeGeo, m); b.rotation.y = r; f.add(b); }
      f.position.set(ox + x, H - 0.36, oz + z); g.add(f); this.fans.push(f);
    };

    const spots = { worker: null, extra: [], till: null };
    const F = FURNISH[kind] || (isStore ? FURNISH.store : FURNISH.store), rec = [];
    const act = (type, x, z, opt = {}) => { const y = opt.y ?? 0.4; rec.push(["s", [x - 0.02, x + 0.02, y, y + 0.04, z - 0.02, z + 0.02, { type, ...opt }]]); };
    F({ w, d, R, door: DX, box: (...a) => rec.push(["b", a]), quad: (...a) => rec.push(["q", a]), tv: (...a) => rec.push(["t", a]), act, plaque, board, C, H, kind, fan, spots, brand, name: I.e.name, night });
    keepDoorClear(rec, spots, w, d, DX);
    // Build folded leaves on the final pot location, in the existing flat batch.
    for (const [type, a] of rec) if (type === "b" && a[7]?.planter) {
      const x = (a[0]+a[1])/2, z = (a[4]+a[5])/2;
      box(x-.23,x+.23,.36,.44,z-.23,z+.23,"#b76f4e",{solid:false});
      box(x-.19,x+.19,.44,.45,z-.19,z+.19,"#362822",{solid:false});
      for (let j=0; j<13; j++) {
        const angle = j*2.4 + x, r = .39 - j*.023, h = .56 + j*.049;
        const u = Math.cos(angle), v = Math.sin(angle);
        const point = (d,y,w) => [x+u*d-v*w, .45+y, z+v*d+u*w];
        const root = point(.035,0,0), tip = point(r,h,0), fold = point(.62*r,.67*h,0);
        const leaf = C(["#3c7849","#5a9156","#29604e"][j%3]);
        for (const side of [-1,1]) {
          const edge = point(.68*r,.58*h,side*.067);
          quad(edge,tip,fold,root,leaf,{zf:false,shade:side < 0 ? .76 : 1.1});   // diagonal edge-fold: root-tip would be drawn by both halves
        }
      }
    }
    // Dress the actual post-clearance table, so the service moves with it.
    const teaTable = rec.find(([type,a]) => type === "b" && a[7]?.tea);
    if (teaTable) {
      const [x0,x1,,h,z0,z1] = teaTable[1];
      const x = (x0+x1)/2, z = (z0+z1)/2;
      const glaze = C(kind === "cafe" ? "#347d76" : "#e6c590");
      const vertex = i => [x+points[i*3]/1000,h+.1+points[i*3+1]/1000,z+points[i*3+2]/1000];
      for (let i=0;i<faces.length;i+=3) {
        const a = vertex(faces[i]), b = vertex(faces[i+1]), c = vertex(faces[i+2]);
        const n = new THREE.Vector3().fromArray(b).sub(new THREE.Vector3().fromArray(a))
          .cross(new THREE.Vector3().fromArray(c).sub(new THREE.Vector3().fromArray(a))).normalize();
        quad(a,b,c,c,glaze,{zf:false,shade:.82+.27*n.y-.14*n.x});
      }
      for (const side of [-1,1]) {
        const cx = x + side*.235;
        box(cx-.05,cx+.05,h,h+.09,z-.05,z+.05,"#f8ecd8",{solid:false});
        box(cx-.038,cx+.038,h+.09,h+.096,z-.038,z+.038,"#613726",{solid:false});
      }
    }
    const screens = [], acts = [], walls = [];
    // boxes before loose quads: a quad laid on a box face is detail and must be the one stood off it
    for (const [t, a] of [...rec.filter((r) => r[0] !== "q"), ...rec.filter((r) => r[0] === "q")]) {
      if (t === "b") { box(...a); if ((!a[7] || a[7].solid !== false) && a[2] < 1.6 && !(a[7] && a[7].skip && a[7].solid === false)) walls.push([Math.min(a[0], a[1]), Math.max(a[0], a[1]), Math.min(a[4], a[5]), Math.max(a[4], a[5])]); }
      else if (t === "t") screens.push(a);
      else if (t === "s") acts.push({ x: (a[0] + a[1]) / 2, z: (a[4] + a[5]) / 2, ...a[6] });
      else {
        const fit = a[5]?.map?.userData.fit; if (fit) fit(Math.hypot(a[1][0] - a[0][0], a[1][1] - a[0][1], a[1][2] - a[0][2]) / Math.hypot(a[3][0] - a[0][0], a[3][1] - a[0][1], a[3][2] - a[0][2]));
        quad(...a);
      }
    }
    I.acts = acts; I.nav = new Nav(w, d, walls, [DX, 1.4]);
    for (const a of screens) this.addTV(a, ox, oz, g, R);
    if (this.life && I.kind === "home" && I.w >= 11 && I.d >= 9) this.life.dress(I, g);

    toSheets(layers);
    for (const L2 of layers.values()) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(L2.p, 3));
      geo.setAttribute("color", new THREE.Float32BufferAttribute(L2.c, 3));
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(L2.u, 2));
      const mesh = new THREE.Mesh(geo, L2.key.startsWith("board") ? new THREE.MeshBasicMaterial({ map: L2.map, vertexColors: true, side: THREE.DoubleSide, toneMapped: !L2.glow, ...flat() }) : this.mat(L2.key, L2.map, L2.glow));
      geo.computeBoundingSphere(); g.add(mesh);
    }
    // Feather all floor contacts into one translucent layer. The doorway
    // threshold, loose items and rugs are kept clear of the contact pass.
    if(contacts.length) {
      const positions=[],rgba=[],indices=[];
      // one skirt per footprint: drop the ones inside another, and give each side half the gap to whatever is next to it
      const feet = contacts.filter((a, i) => !contacts.some((b, j) => j !== i && b[0] <= a[0] + 0.02 && b[1] >= a[1] - 0.02 && b[2] <= a[2] + 0.02 && b[3] >= a[3] - 0.02 && (j < i || b[1] - b[0] > a[1] - a[0] + 0.04 || b[3] - b[2] > a[3] - a[2] + 0.04)));
      const inX = (x) => Math.max(0.004, Math.min(w - 0.004, x)), inZ = (z) => Math.max(0.004, Math.min(d - 0.004, z));
      for (const A of feet) {
        const [x0,x1,z0,z1] = A, pads = [0.19, 0.19, 0.19, 0.19];   // -x +x -z +z
        for (const B of feet) {
          if (B === A) continue;
          const gx = Math.max(B[0] - x1, x0 - B[1]), gz = Math.max(B[2] - z1, z0 - B[3]);
          if (gx >= 0.38 || gz >= 0.38 || (gx < 0 && gz < 0)) continue;
          const side = gx >= gz ? (B[0] + B[1] > x0 + x1 ? 1 : 0) : (B[2] + B[3] > z0 + z1 ? 3 : 2);
          pads[side] = Math.min(pads[side], Math.max(0, Math.max(gx, gz) / 2 - 0.001));
        }
        const base=positions.length/3;
        for (const [l, r, n, f, a] of [[-0.035, -0.035, -0.035, -0.035, 0.38], [...pads, 0]]) {
          for (const [x,z] of [[x0-l,z0-n],[x1+r,z0-n],[x1+r,z1+f],[x0-l,z1+f]]) {
            positions.push(ox+inX(x),.006,oz+inZ(z));
            rgba.push(.015,.009,.018,a);
          }
        }
        for(let i=0;i<4;i++){
          const a=base+i,b=base+(i+1)%4;
          indices.push(a,b,a+4,b,b+4,a+4);
        }
      }
      const geo=new THREE.BufferGeometry();
      geo.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
      geo.setAttribute("color",new THREE.Float32BufferAttribute(rgba,4));
      geo.setIndex(indices);
      const mat=new THREE.MeshBasicMaterial({transparent:true,vertexColors:true,side:THREE.DoubleSide,depthWrite:false});
      mat.forceSinglePass=true;
      g.add(new THREE.Mesh(geo,mat));
    }
    this.addAlarmBeacons(I, g, ox, oz);
    this.scene.add(g); this.group = g;

    // Live cash drawer (its own mesh so the hold-up / till robbery can slide it open toward the clerk)
    I.till = null;
    if (spots.till) {
      const [tx, tz, ty] = spots.till, dg = new THREE.Group(), m = this.mat("flat", null, false);
      sampleLight(tx, ty + 0.1, tz, _lc);
      const part = (sx, sy, sz, px, py, pz, hex) => {
        const geo = new THREE.BoxGeometry(sx, sy, sz).translate(px, py, pz), c = C(hex), n = geo.attributes.position.count, a = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) { const k = 0.8 + 0.2 * (geo.attributes.normal.getY(i) > 0.5 ? 1 : 0); a[i * 3] = c.r * _lc.r * k; a[i * 3 + 1] = c.g * _lc.g * k; a[i * 3 + 2] = c.b * _lc.b * k; }
        geo.setAttribute("color", new THREE.BufferAttribute(a, 3)); parts.push(geo);
      };
      const parts = [];
      part(0.38, 0.07, 0.38, 0, 0.042, -0.01, "#2a2a2e");                 // tray
      part(0.42, 0.09, 0.02, 0, 0.046, 0.2, "#3a3a42");                   // front plate
      part(0.08, 0.012, 0.03, 0, 0.06, 0.212, "#9a9aa0");                // pull
      for (let k = 0; k < 5; k++) part(0.062, 0.014, 0.15, -0.14 + k * 0.07, 0.083, -0.07, ["#7aa86a", "#6a9a5a", "#86b476", "#6a9a5a", "#5a8a4a"][k]);   // bill stacks
      for (let k = 0; k < 4; k++) part(0.07, 0.01, 0.07, -0.12 + k * 0.08, 0.08, 0.1, "#b8b4a0");   // coin cups
      dg.add(new THREE.Mesh(mergeGeometries(parts), m)); for (const q of parts) q.dispose();   // the drawer slides as one piece
      dg.position.set(ox + tx, ty, oz + tz); g.add(dg);
      I.till = { g: dg, x: ox + tx, y: ty, z: oz + tz, open: 0, target: 0, empty: false };
    }

    const place = (spot, worker, key) => {
      if (st && st.dead.has(key)) return null;
      if (spot && (spot[0] < 0.4 || spot[0] > w - 0.4 || spot[1] < 0.4 || spot[1] > d - 0.4)) return null;
      const pd = this.npcs && this.npcs.find((q) => !q.inUse && !q.dead); if (!pd) return null;
      pd.inUse = true; pd.indoors = true; pd.worker = worker; pd.spotKey = key; pd.face = spot ? spot[2] ?? Math.PI : 0; this.people.push(pd);
      pd.flinch = pd.shock = pd.fearTime = 0;
      const g2 = pd.h.group; g2.matrixWorldAutoUpdate = true; g2.position.y = 0; if (spot) g2.position.set(ox + spot[0], 0, oz + spot[1]); g2.rotation.y = pd.face; g2.visible = true; pd.hp = 100; pd.mode = null; pd.sitK = 0; pd.surrender = false; pd.armed = false;
      return pd;
    };

    const home = kind === "apartment" || kind === "house" || kind === "motel" || kind === "home";
    const CROWD = {
      diner: [["sitter", 4]], cafe: [["sitter", 3]], bar: [["sitter", 2], ["pool", 1]],
      club: [["sitter", 3], ["shopper", 2]], gunshop: [["shopper", 1]], precinct: [["sitter", 3]],
      hospital: [["sitter", 2]], baitshop: [["shopper", 1]],
      laundry: [["sitter", 1], ["shopper", 1]], barber: [["sitter", 2]], hotel: [["sitter", 2]],
      office: [["sitter", 1]], theatre: [["sitter", 4]], hall: [["sitter", 3]],
      warehouse: [], garage: [], apartment: [], house: [], motel: [], home: []
    }[kind] || [["shopper", 2]];

    const cast = [], bankClosed = kind === "bank" && this.heist && !this.heist.isOpen();
    if (kind === "bank") CROWD.length = 0, bankClosed || CROWD.push(["shopper", this.npcs && this.npcs.length > 4 ? 3 : 1]);
    if (spots.worker && !(home && R() < 0.3) && !bankClosed) {
      const pd = place(home ? null : spots.worker, true, "w");
      if (pd) {
        if (kind === "hospital") { pd.hospitalStaff = true; pd.staffRole = "triage"; }
        cast.push({ pd, role: home ? "sitter" : ["diner", "cafe"].includes(kind) ? "waiter" : "clerk", act: home ? acts.find((a) => a.type === "sit" && a.does === "watch") : null, face: spots.worker[2] ?? 0 });
      }
    }
    if (spots.staff && spots.staff.length) {
      spots.staff.forEach((sp, idx) => {
        const pd = place(sp, false, "s" + idx);
        if (pd) {
          pd.hospitalStaff = true; pd.staffRole = sp[3] || "nurse";
          cast.push({ pd, role: "clerk", act: null, face: sp[2] ?? 0 });
        }
      });
    }
    if (spots.bank) {   // Keys Federal: the guard first (day and night), then the manager and the other tellers
      const SB = spots.bank; I.bank = SB;
      const first = cast.find((c) => c.pd.worker); if (first) first.pd.bankRole = "teller";
      const want = [["guard", SB.guard], ["hallguard", SB.hallGuard], ...(bankClosed ? [] : [["manager", SB.manager], ...SB.tellers.slice(1).map((t) => ["teller", t])])];
      want.forEach(([role, sp], idx) => {
        const pd = place(sp, false, "b" + idx);
        if (pd) { pd.bankRole = role; cast.push({ pd, role: "clerk", act: null, face: sp[2] ?? 0 }); }
      });
    }
    let n = 0;
    for (const [role, k] of CROWD) for (let i = 0; i < k; i++) { const pd = place(null, false, "e" + n++); if (pd) cast.push({ pd, role }); }
    const wk = cast.find((c) => c.pd.worker);
    I.rout = new Routines({
      room: { w, d, door: [DX, 0.9], leaves: !home && kind !== "theatre" && kind !== "precinct" && kind !== "hospital" },
      nav: I.nav, acts, kind, R, ox, oz, people: cast, worker: wk && wk.pd,
      home: spots.worker ? [spots.worker[0], spots.worker[1]] : null,
      homeFace: spots.worker ? spots.worker[2] : 0,
      say: (t, pd) => this.say && this.say(t, pd)
    });
    for (const c of cast) if (c.role === "clerk" || c.role === "waiter") { c.pd.mode = "stand"; c.pd.wait = 10 + R() * 10; c.pd.h.group.rotation.y = c.face ?? (spots.worker ? spots.worker[2] ?? 0 : 0); }
  }
}

function bakeBody(group) {
  const out = new THREE.Group(), v = new THREE.Vector3();
  group.updateMatrixWorld(true);
  group.traverse((o) => {
    if (!o.isMesh || !o.visible || !o.geometry.attributes.position) return;
    const g = o.geometry, n = g.attributes.position.count, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { if (o.isSkinnedMesh) o.getVertexPosition(i, v); else v.fromBufferAttribute(g.attributes.position, i); v.applyMatrix4(o.matrixWorld); pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z; }
    const ng = new THREE.BufferGeometry(); ng.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    if (g.attributes.uv) ng.setAttribute("uv", g.attributes.uv);
    if (g.index) ng.setIndex(g.index);
    for (const gr of g.groups) ng.addGroup(gr.start, gr.count, gr.materialIndex);
    ng.computeVertexNormals();
    const m = new THREE.Mesh(ng, o.material); m.frustumCulled = false; out.add(m);
  });
  return out;
}

function keepDoorClear(rec, spots, w, d, DX) {
  const CX0 = DX - 1.0, CX1 = DX + 1.0, CZ = 3.4;
  const bb = rec.map(([t, a]) => {
    if (t !== "q") return { x0: Math.min(a[0], a[1]), x1: Math.max(a[0], a[1]), y0: a[2], y1: a[3], z0: Math.min(a[4], a[5]), z1: Math.max(a[4], a[5]) };
    const P = a.slice(0, 4); return { x0: Math.min(...P.map((q) => q[0])), x1: Math.max(...P.map((q) => q[0])), y0: Math.min(...P.map((q) => q[1])), y1: Math.max(...P.map((q) => q[1])), z0: Math.min(...P.map((q) => q[2])), z1: Math.max(...P.map((q) => q[2])) };
  });
  const n = bb.length, par = bb.map((_, i) => i), find = (i) => (par[i] === i ? i : (par[i] = find(par[i])));
  const flatThing = (b) => b.y1 < 0.06;
  // neighbours only: in order along x, each box is tried against those that start before it ends
  const across = [...bb.keys()].filter((i) => !flatThing(bb[i])).sort((i, j) => bb[i].x0 - bb[j].x0);
  for (let s = 0; s < across.length; s++) {
    const i = across[s], A = bb[i], end = A.x1 + 0.03;
    for (let t = s + 1; t < across.length; t++) { const j = across[t], B = bb[j]; if (B.x0 > end) break; if (A.x0 <= B.x1 + 0.03 && A.z0 <= B.z1 + 0.03 && B.z0 <= A.z1 + 0.03 && A.y0 <= B.y1 + 0.03 && B.y0 <= A.y1 + 0.03) par[find(i)] = find(j); }
  }
  const G = new Map(); for (let i = 0; i < n; i++) { const r = find(i); if (!G.has(r)) G.set(r, { ids: [], b: { ...bb[i] } }); const g = G.get(r); g.ids.push(i); const b = bb[i]; g.b.x0 = Math.min(g.b.x0, b.x0); g.b.x1 = Math.max(g.b.x1, b.x1); g.b.y0 = Math.min(g.b.y0, b.y0); g.b.y1 = Math.max(g.b.y1, b.y1); g.b.z0 = Math.min(g.b.z0, b.z0); g.b.z1 = Math.max(g.b.z1, b.z1); }
  const groups = [...G.values()];
  const blocks = (b) => b.y1 > 0.06 && b.y0 < 1.9 && b.x1 > CX0 && b.x0 < CX1 && b.z0 < CZ;
  const fits = (b) => b.x0 >= 0.05 && b.x1 <= w - 0.05 && b.z0 >= 0.05 && b.z1 <= d - 0.05;
  const hits = (b, self) => groups.some((g) => g !== self && !g.drop && g.b.y1 > 0.06 && g.b.y0 < 1.9 && b.x1 > g.b.x0 + 0.02 && b.x0 < g.b.x1 - 0.02 && b.z1 > g.b.z0 + 0.02 && b.z0 < g.b.z1 - 0.02);
  const moved = [];
  for (const g of groups) {
    if (!blocks(g.b)) continue;
    const opts = [{ dx: CX0 - g.b.x1, dz: 0 }, { dx: CX1 - g.b.x0, dz: 0 }, { dx: 0, dz: CZ - g.b.z0 }].sort((a, b) => Math.abs(a.dx) + Math.abs(a.dz) - Math.abs(b.dx) - Math.abs(b.dz));
    const ok = opts.find((m) => { const b = { ...g.b, x0: g.b.x0 + m.dx, x1: g.b.x1 + m.dx, z0: g.b.z0 + m.dz, z1: g.b.z1 + m.dz }; return fits(b) && !blocks(b) && !hits(b, g); });
    if (!ok) { g.drop = true; continue; }
    const old = { ...g.b }; g.b.x0 += ok.dx; g.b.x1 += ok.dx; g.b.z0 += ok.dz; g.b.z1 += ok.dz; g.m = ok; moved.push({ old, m: ok });
  }
  const drop = new Set(), shift = new Map();
  for (const g of groups) for (const i of g.ids) { if (g.drop) drop.add(i); else if (g.m) shift.set(i, g.m); }
  for (let i = n - 1; i >= 0; i--) {
    if (drop.has(i)) { rec.splice(i, 1); continue; }
    const m = shift.get(i); if (!m) continue;
    const [t, a] = rec[i];
    if (t !== "q") { a[0] += m.dx; a[1] += m.dx; a[4] += m.dz; a[5] += m.dz; }
    else for (let k = 0; k < 4; k++) a[k] = [a[k][0] + m.dx, a[k][1], a[k][2] + m.dz];
  }
  const fix = (sp) => {
    if (!sp) return;
    for (const { old, m } of moved) if (sp[0] > old.x0 - 1.3 && sp[0] < old.x1 + 1.3 && sp[1] > old.z0 - 1.3 && sp[1] < old.z1 + 1.3) { sp[0] += m.dx; sp[1] += m.dz; break; }
    if (sp[0] > CX0 - 0.3 && sp[0] < CX1 + 0.3 && sp[1] < CZ) sp[0] = sp[0] < DX ? CX0 - 0.4 : CX1 + 0.4;
  };
  fix(spots.worker); fix(spots.till); spots.extra.forEach(fix);
}

/* ---------------- grounded furniture helpers ---------------- */
const lift = (hex, k) => "#" + C(hex).lerp(C("#ffffff"), k).getHexString();
const STOCK = ["#c23b2a", "#2f5d8c", "#e0b040", "#3f7a4a", "#e8e2d6", "#8a3b6a", "#d9772a", "#56a0c0"];

// Grounded 4-legged table (zero floating tops!)
function table4(o, x0, x1, z0, z1, h = 0.76, topCol = "#dfd8cc", legCol = "#3a383c", texTop = "woodlight") {
  const t = 0.05;
  for (const [lx, lz] of [[x0 + 0.04, z0 + 0.04], [x1 - 0.04 - t, z0 + 0.04], [x0 + 0.04, z1 - 0.04 - t], [x1 - 0.04 - t, z1 - 0.04 - t]]) {
    o.box(lx, lx + t, 0, h - 0.05, lz, lz + t, legCol, { solid: false });
  }
  o.box(x0, x1, h - 0.05, h, z0, z1, topCol, { tex: texTop, solid: true, tea: ["cafe","diner","house","apartment","home"].includes(o.kind) && x1-x0>.72 && z1-z0>.45 });
}
// Grounded 4-legged chair
function chair4(o, x, z, face = 0, col = "#6a4a32", does = "wait") {
  o.act("sit", x, z, { y: 0.42, seat: 0.46, face, does });   // y touches the seat, so the two get moved off the door together
  const hw = 0.22;
  for (const [lx, lz] of [[x - hw, z - hw], [x + hw - 0.04, z - hw], [x - hw, z + hw - 0.04], [x + hw - 0.04, z + hw - 0.04]]) {
    o.box(lx, lx + 0.04, 0, 0.44, lz, lz + 0.04, "#2a2420", { solid: false });
  }
  o.box(x - hw, x + hw, 0.44, 0.49, z - hw, z + hw, col, { solid: false });
  const bx = -Math.sin(face) * (hw - 0.02), bz = -Math.cos(face) * (hw - 0.02);
  if (Math.abs(bx) > Math.abs(bz)) o.box(x + bx - 0.03, x + bx + 0.03, 0.49, 0.92, z - hw, z + hw, col, { solid: false });
  else o.box(x - hw, x + hw, 0.49, 0.92, z + bz - 0.03, z + bz + 0.03, col, { solid: false });
}

function gondola(o, x0, x1, z, palette) {
  for (let x = x0 + 0.5; x < x1 - 0.3; x += 1.3) { o.act("shelf", x, z, { oz: past(z - 0.44, -1) - z, face: 0, hi: o.R() < 0.4 }); o.act("shelf", x, z, { oz: past(z + 0.44, 1) - z, face: Math.PI, hi: o.R() < 0.4 }); }
  o.box(x0, x1, 0, 0.12, z - 0.44, z + 0.44, "#3a3a40", { tex: "steel" });
  o.box(x0 + 0.05, x1 - 0.05, 0.12, 1.7, z - 0.03, z + 0.03, "#ffffff", { tex: "peg", uvs: 2, solid: false });
  o.box(x0, x1, 0.12, 1.7, z - 0.02, z + 0.02, "#8a8a90", { solid: true });
  for (const x of [x0, x1 - 0.06]) o.box(x, x + 0.06, 0, 1.78, z - 0.44, z + 0.44, "#b8b8be", { tex: "steel", solid: false });
  o.box(x0, x1, 1.7, 1.78, z - 0.1, z + 0.1, "#b8b8be", { tex: "steel", solid: false });
  for (let y = 0.42; y < 1.65; y += 0.4) {
    o.box(x0 + 0.06, x1 - 0.06, y - 0.03, y, z - 0.42, z + 0.42, "#d0d0d4", { tex: "steel", solid: false });
    for (const sd of [-1, 1]) {
      const zl = z + sd * 0.42, zf = z + sd * 0.405;
      o.box(x0 + 0.06, x1 - 0.06, y - 0.07, y, Math.min(zl, zf + sd * 0.025), Math.max(zl, zf + sd * 0.025), "#f2efe6", { solid: false });
      for (let x = x0 + 0.1; x < x1 - 0.2;) {
        const c = palette[(o.R() * palette.length) | 0], wv = 0.09 + o.R() * 0.1, h = 0.12 + o.R() * 0.2, n = 1 + ((o.R() * 4) | 0), dz = 0.18 + o.R() * 0.12;
        for (let k = 0; k < n && x + wv < x1 - 0.1; k++, x += wv + 0.015) o.box(x, x + wv, y, y + h, sd < 0 ? z - 0.4 : z + 0.4 - dz, sd < 0 ? z - 0.4 + dz : z + 0.4, lift(c, 0.15), { tex: o.R() < 0.3 ? "bottle" : "pack", fit: true, solid: false, zf: false });
        x += 0.03 + o.R() * 0.05;
      }
    }
  }
  o.box(x1 - 0.02, x1 + 0.005, 1.0, 1.55, z - 0.3, z + 0.3, "#c23b2a", { solid: false });
}
function stools(o, x0, x1, z, seat = "#b8302a", does = "drink") {
  for (let x = x0; x < x1; x += 0.9) {
    o.act("sit", x, z, { y: 0.72, seat: 0.82, face: 0, does });
    o.box(x - 0.14, x + 0.14, 0, 0.04, z - 0.14, z + 0.14, "#6a6a70", { solid: false });
    o.box(x - 0.04, x + 0.04, 0.04, 0.7, z - 0.04, z + 0.04, "#9a9aa0", { solid: false });
    o.box(x - 0.2, x + 0.2, 0.7, 0.8, z - 0.2, z + 0.2, seat, { solid: false });
  }
}
function sofa(o, x, z, len, col, back, does = "wait") {
  const c = lift(col, 0.1), bz0 = back ? z + 0.65 : z, bz1 = back ? z + 0.85 : z + 0.2;
  for (let k = 0; k < Math.max(1, Math.floor(len / 0.8)); k++) o.act("sit", x + (k + 0.5) * len / Math.max(1, Math.floor(len / 0.8)), back ? z + 0.38 : z + 0.5, { y: 0.32, seat: 0.45, face: back ? Math.PI : 0, does });
  o.box(x, x + len, 0.06, 0.3, z, z + 0.85, c, { tex: "fabric", uvs: 3 }); for (const fx of [x + 0.05, x + len - 0.1]) o.box(fx, fx + 0.05, 0, 0.06, z + 0.1, z + 0.75, "#2a2420", { solid: false });
  for (let k = 0; k < Math.max(1, Math.round(len / 0.9)); k++) { const a = x + 0.1 + k * (len - 0.2) / Math.max(1, Math.round(len / 0.9)), b = a + (len - 0.2) / Math.max(1, Math.round(len / 0.9)) - 0.03; o.box(a, b, 0.3, 0.45, back ? z + 0.02 : z + 0.22, back ? z + 0.64 : z + 0.83, c, { tex: "fabric", uvs: 3, shade: 1.05, solid: false }); }
  o.box(x, x + len, 0.3, 0.95, bz0, bz1, c, { tex: "fabric", uvs: 3, shade: 0.9, solid: false });
  for (const ax of [x, x + len - 0.12]) o.box(ax, ax + 0.12, 0.3, 0.62, z, z + 0.85, c, { tex: "fabric", uvs: 3, shade: 0.95, solid: false });
}
function plant(o, x, z) {
  o.box(x-.22, x+.22, 0, .42, z-.22, z+.22, "#915339", { planter:true });
}
function rug(o, x0, x1, z0, z1, col) { o.quad([x0, 0.025, z0], [x1, 0.025, z0], [x1, 0.025, z1], [x0, 0.025, z1], o.C(col)); }
function counter(o, x0, x1, z0, z1, top = "#2a2a2e", body = "#6a4a32") {
  o.box(x0 + 0.04, x1 - 0.04, 0, 0.1, z0 + 0.04, z1 - 0.04, "#1e1c1a", { solid: false });
  o.box(x0, x1, 0.1, 0.98, z0, z1, lift(body, 0.45), { tex: "wooddark" });
  for (let x = x0 + 0.6; x < x1 - 0.3; x += 0.6) { o.box(x - 0.012, x + 0.012, 0.16, 0.92, z0 - 0.012, z0, "#2a2018", { solid: false }); o.box(x - 0.012, x + 0.012, 0.16, 0.92, z1, z1 + 0.012, "#2a2018", { solid: false }); }
  o.box(x0 - 0.05, x1 + 0.05, 0.98, 1.05, z0 - 0.05, z1 + 0.05, lift(top, 0.25), { tex: "steel", solid: false });
}
function register(o, x, z) {
  o.box(x - 0.25, x + 0.25, 1.05, 1.17, z - 0.2, z + 0.2, "#2a2a2e", { solid: false }); o.box(x - 0.2, x + 0.2, 1.17, 1.21, z - 0.16, z + 0.1, "#4a4a52", { solid: false });
  o.box(x - 0.04, x + 0.04, 1.17, 1.4, z + 0.08, z + 0.14, "#2a2a2e", { solid: false }); o.box(x - 0.2, x + 0.2, 1.36, 1.6, z + 0.12, z + 0.16, "#1a1a1e", { solid: false }); o.box(x - 0.17, x + 0.17, 1.39, 1.57, z + 0.115, z + 0.12, "#3fa0c0", { glow: true, solid: false });
  o.box(x + 0.35, x + 0.47, 1.05, 1.11, z - 0.12, z + 0.06, "#2a2a2e", { solid: false }); o.box(x + 0.37, x + 0.45, 1.11, 1.12, z - 0.08, z, "#7ad07a", { glow: true, solid: false });
}
function tvSet(o, x0, x1, y0, y1, z0, z1, face, wall = false) {
  o.box(x0, x1, y0, y1, z0, z1, "#18181c", { solid: !wall });
  const m = 0.05, ax = face[1] === "x";
  const s = ax ? [x0, x1, y0 + m, y1 - m, z0 + m, z1 - m] : [x0 + m, x1 - m, y0 + m, y1 - m, z0, z1];
  o.tv(...s, face);
  if (!wall) o.box((x0 + x1) / 2 - 0.12, (x0 + x1) / 2 + 0.12, y0 - 0.04, y0, (z0 + z1) / 2 - 0.1, (z0 + z1) / 2 + 0.1, "#18181c", { solid: false });
}
function fridges(o, x0, x1, z0, z1, wallX, texs = ["bottle"]) {
  o.box(x0, x1, 0, 0.12, z0, z1, "#2a2a2e", { solid: true }); o.box(x0, x1, 2.12, 2.45, z0, z1, "#d8d8dc", { tex: "steel" });
  o.box(x0 + 0.02, x0 + 0.06, 2.18, 2.38, z0 + 0.3, z1 - 0.3, "#3fa0c0", { glow: true, solid: false });
  o.box(wallX - 0.06, wallX, 0.12, 2.12, z0, z1, "#b8dce8", { glow: true, solid: false });
  for (let z = z0; z < z1 - 0.3; z += 0.85) {
    if (((z - z0) / 0.85 | 0) % 2 === 0) o.act("shelf", x0 + 0.3, z + 0.42, { ox: past(x0 - 0.06, -1) - x0 - 0.3, face: Math.PI / 2, hi: true });
    const za = z + 0.04, zb = Math.min(z1, z + 0.85) - 0.04;
    for (let y = 0.4; y < 2.0; y += 0.42) {
      o.box(x0 + 0.1, wallX - 0.06, y - 0.02, y, za, zb, "#e8f2f6", { glow: true, solid: false });
      // one front row is all the glass door shows: the lit back plane carries the depth (rows behind it tripled the room's entry time)
      for (let q = za + 0.03; q < zb - 0.08; q += 0.085) { const c = ["#c23b2a", "#2f5d8c", "#e0b040", "#3f7a4a", "#e8e2d6", "#d9772a", "#56a0c0"][(o.R() * 7) | 0]; o.box(x0 + 0.14, x0 + 0.3, y, y + 0.22 + (q * 7 % 1) * 0.08, q, q + 0.065, lift(c, 0.2), { tex: texs[((q * 13 + y * 7) | 0) % texs.length], fit: true, glow: true, solid: false, zf: false }); }
    }
    o.box(x0 - 0.02, x0 + 0.04, 0.12, 2.12, z, z + 0.05, "#b8b8be", { tex: "steel", solid: false });
    o.box(x0 - 0.06, x0 - 0.02, 0.8, 1.5, zb - 0.12, zb - 0.08, "#d8d8dc", { solid: false });
  }
  o.box(x0 - 0.02, x0 + 0.04, 0.12, 2.12, z1 - 0.05, z1, "#b8b8be", { tex: "steel", solid: false });
  o.box(x0, wallX, 0.12, 2.12, z0, z1, "#000", { solid: true, glow: true, skip: true });
}
/* ---- shop fittings ---- */
// Nav is a .25 m grid with .30 m of body clearance: the middle of the first open cell past a solid face (dir +1 / -1),
// so a stand point beside furniture never lands in its margin
const past = (edge, dir) => (Math.floor((edge + dir * 0.32) / 0.25) + (dir > 0 ? 1.5 : -0.5)) * 0.25;
// a counter centred on the door where it can be, always with one end 1.2 m off the wall: the way round for the clerk
// (and for anyone after them). Returns [x0, x1, the open end]
function counterAt(w, dx, span, end) {
  const s = Math.min(span, w - 1.2 - end);
  let x0 = Math.max(end, Math.min(dx - s / 2, w - end - s));
  if (x0 < 1.199 && w - x0 - s < 1.199) x0 = Math.abs(1.2 - x0) <= Math.abs(w - 1.2 - s - x0) ? 1.2 : w - 1.2 - s;
  return [x0, x0 + s, x0 >= 1.199 ? x0 : x0 + s];
}
// the half door at the open end of a counter, swung back: the staff way through
function gate(o, x, z1) { o.box(x - 0.025, x + 0.025, 0.14, 0.94, z1 + 0.06, z1 + 0.68, "#c8a878", { tex: "woodlight", solid: false }); }
// an open frame where glass would be: corner posts and a rim, no pane, so what's behind stays in view
function frame(o, x0, x1, y0, y1, z0, z1, col = "#c8ccd4") {
  const t = 0.025, nb = { solid: false };
  for (const x of [x0, x1 - t]) { for (const z of [z0, z1 - t]) o.box(x, x + t, y0, y1 - t, z, z + t, col, nb); o.box(x, x + t, y1 - t, y1, z0, z1, col, nb); }
  for (const z of [z0, z1 - t]) o.box(x0 + t, x1 - t, y1 - t, y1, z, z + t, col, nb);
}
// a flat round face on a side wall (clock, dartboard, washer door), seen from the +x (dir 1) or -x side; angle 0 is
// up and runs clockwise as you look at it. r0 > 0 makes a ring, from/to a slice
function disc(o, x, y, z, r, col, dir, n = 12, r0 = 0, from = 0, to = Math.PI * 2) {
  const at = (a, q) => [x, y + Math.cos(a) * q, z - dir * Math.sin(a) * q], c = o.C(col);
  for (let k = 0; k < n; k++) {
    const a = from + (to - from) * k / n, b = from + (to - from) * (k + 1) / n;
    if (r0) o.quad(at(a, r0), at(a, r), at(b, r), at(b, r0), c, { zf: false });
    else { const p = at(b, r); o.quad([x, y, z], at(a, r), p, p, c, { zf: false }); }
  }
}
// one canvas per distinct sign per room, shaped like the face it goes on (so the lettering isn't stretched); every face
// showing it shares the one texture and draw
function sign(o, lines, opt, aspect) {
  const h = opt.h || 32, w = Math.round(h * aspect), key = "board" + JSON.stringify([lines, opt, w]), signs = o.signs || (o.signs = new Map());
  let map = signs.get(key); if (!map) signs.set(key, map = o.board(lines, { ...opt, w, h, aspect }));
  return { tex: key, map, glow: true, uv: [[0, 0], [1, 0], [1, 1], [0, 1]] };
}
// the pendants hang in rows 4.2 m apart from z = 2: a ceiling fan goes midway between two, or its blades cut a lamp
const betweenLamps = (z) => 4.1 + 4.2 * Math.max(0, Math.round((z - 4.1) / 4.2));
// shallow open shelving against a side wall (left: side -1, right: 1); hardware stocks lumber, paint and tools
function wallRack(o, side, z0, z1, pal, kind) {
  const { R, w } = o, X = (a, b) => (side < 0 ? [a, b] : [w - b, w - a]), goods = { solid: false, zf: false };
  if ((side < 0 ? o.door : w - o.door) < 1.5) z0 = Math.max(z0, 3.45);   // a door at this end: start behind its clear zone, or the rack gets shoved into the room
  if (z1 - z0 < 0.8) return;
  o.box(...X(0.02, 0.47), 0, 0.14, z0, z1, "#3a3a40", { tex: "steel", solid: false });
  o.box(...X(0.02, 0.06), 0.14, 1.8, z0, z1, "#e8e6e0", { tex: "peg", uvs: 2, solid: false });
  o.box(...X(0.02, 0.47), 0, 1.8, z0, z1, "#000", { skip: true });
  const n = Math.max(1, Math.round((z1 - z0) / 1.3)), len = (z1 - z0) / n, edge = side < 0 ? 0.47 : w - 0.47;
  for (let i = 0; i <= n; i++) { const z = Math.min(z1 - 0.04, z0 + i * len); o.box(...X(0.06, 0.47), 0.14, 1.8, z, z + 0.04, "#b8b8be", { tex: "steel", solid: false }); }
  for (let i = 0; i < n; i++) {
    const a = z0 + i * len + 0.08, b = z0 + (i + 1) * len - 0.04, bay = kind === "hardware" ? i % 3 : -1;
    o.act("shelf", edge, (a + b) / 2, { ox: past(edge, -side) - edge, face: side * Math.PI / 2 });
    if (bay === 0) {   // tools on the pegboard over a bin of lengths
      for (let z = a + 0.06; z < b - 0.1; z += 0.24) { o.box(...X(0.07, 0.1), 0.95 + R() * 0.1, 1.55, z, z + 0.04, "#8a5a2a", goods); o.box(...X(0.07, 0.12), 1.55, 1.66, z - 0.05, z + 0.09, R() < 0.5 ? "#8a8e94" : "#c23b2a", goods); }
      o.box(...X(0.06, 0.45), 0.14, 0.55, a, b - 0.02, "#c9a14a", { tex: "crate", solid: false });
      continue;
    }
    if (bay === 1) {   // lumber, stacked flat
      for (let y = 0.14, k = 0; y < 1.25; y += 0.11, k++) o.box(...X(0.08 + (k % 3) * 0.02, 0.44 - (k % 2) * 0.03), y, y + 0.085, a + (k % 2) * 0.03, b - 0.02 - (k % 3) * 0.02, k % 2 ? "#d8b47c" : "#c09460", { tex: "woodlight", solid: false, zf: false });
      continue;
    }
    for (const y of [0.55, 1.0, 1.45]) o.box(...X(0.06, 0.47), y - 0.03, y, a - 0.04, b, "#d8d6d0", { tex: "steel", solid: false });
    for (const y of [0.14, 0.55, 1.0, 1.45]) {
      for (let z = a; z < b - 0.14;) {
        const c = lift(pal[(R() * pal.length) | 0], 0.12), q = bay === 2 ? 0.17 : 0.09 + R() * 0.12, h = bay === 2 ? 0.2 : 0.14 + R() * 0.18;
        o.box(...X(0.14, 0.42), y, y + h, z, z + q, c, { tex: bay === 2 ? "can" : R() < 0.3 ? "bottle" : "pack", fit: true, solid: false, zf: false });
        if (bay === 2) o.box(...X(0.15, 0.41), y + h, y + h + 0.02, z + 0.01, z + q - 0.01, "#c8c8cc", goods);
        z += q + 0.03 + (R() < 0.12 ? 0.16 : 0);
      }
    }
  }
}
function serviceCounter(o, x0, x1, top, body, pay = true) {
  const { d } = o, z1 = d - 1.55, z0 = z1 - 0.72;
  if (!(z0 >= 3.45 && x1 - x0 >= 1.15 && x0 >= 0.25 && x1 <= o.w - 0.25)) return null;
  counter(o, x0, x1, z0, z1, top, body);
  const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
  register(o, mx, mz);
  if (pay) o.act("pay", mx, z0, { oz: -0.85, face: 0 });
  o.spots.worker = [mx, Math.min(d - 0.48, z1 + 0.58), Math.PI];
  // open shelving on the back wall, the stock standing proud of its back board
  o.box(x0 + 0.08, x1 - 0.08, 0.4, 1.72, d - 0.08, d - 0.04, "#c8a878", { tex: "woodlight", solid: false });
  for (const x of [x0 + 0.08, x1 - 0.11]) o.box(x, x + 0.03, 0.4, 1.72, d - 0.3, d - 0.08, "#8a6440", { solid: false });
  for (const y of [0.68, 1.08, 1.48]) {
    o.box(x0 + 0.11, x1 - 0.11, y - 0.035, y, d - 0.3, d - 0.08, "#8a6440", { solid: false });
    for (let x = x0 + 0.18; x < x1 - 0.34; x += 0.3) o.box(x, x + 0.16 + (x * 7 % 1) * 0.08, y, y + 0.2 + o.R() * 0.12, d - 0.27, d - 0.12, STOCK[(o.R() * STOCK.length) | 0], { tex: "pack", fit: true, solid: false, zf: false });
  }
  return { x0, x1, z0, z1, mx };
}

/* ---------------- convenience store (bodega / gas-station mart / liquor mart) ----------------
   A realistic corner store in PS1 dress: VCT or checker floor, painted cinderblock with a brand
   stripe, drop ceiling with 2x4 troffers, reach-in coolers, stocked gondolas with end caps and
   price channels, a coffee + roller-grill bar, a chip wall, and a checkout with a real POS, a
   cash drawer (its own mesh, so it can slide open), a tobacco power wall, lotto and impulse racks. */
const PACKAGE_COLORS = ["#c4262c", "#e0b040", "#2f5d8c", "#3f7a4a", "#d9772a", "#8a3b6a", "#56a0c0", "#e8e2d6", "#1a1a1a", "#ff6fa8"];
function signQuad(o, x0, x1, y0, y1, z, lines, opt = {}, both = false, front = false) {   // sign facing -z (customers); front: facing +z (on a fixture by the door wall); both: a second face reads right from behind
  const s = sign(o, lines, opt, (x1 - x0) / (y1 - y0)), a = front ? x0 : x1, b = front ? x1 : x0;
  o.quad([a, y0, z], [b, y0, z], [b, y1, z], [a, y1, z], o.C("#ffffff"), s);
  if (both) o.quad([b, y0, z + 0.012], [a, y0, z + 0.012], [a, y1, z + 0.012], [b, y1, z + 0.012], o.C("#ffffff"), s);
}
function priceStrip(o, x0, x1, y, z, side) {   // side: which way it faces along z (the tags read left to right from there)
  const L = (x1 - x0) / 0.45, a = side < 0 ? x1 : x0, b = side < 0 ? x0 : x1;
  o.quad([a, y - 0.07, z], [b, y - 0.07, z], [b, y, z], [a, y, z], o.C("#ffffff"), { tex: "price", uv: [[0, 0], [L, 0], [L, 1], [0, 1]] });
}
function product(o, cat, x, wv, y, z0, z1, tint) {
  const H = { chips: 0.26 + o.R() * 0.06, cereal: 0.3 + o.R() * 0.06, can: 0.12, jug: 0.24, candy: 0.16, bottle: 0.2 + o.R() * 0.08 }[cat] || 0.2;
  o.box(x, x + wv, y, y + H, z0, z1, lift(tint, 0.12), { tex: cat === "candy" ? "pack" : cat, fit: true, solid: false, zf: false });
  return H;
}
function gondolaC(o, x0, x1, z, cats, title) {
  const { R } = o;
  for (let x = x0 + 0.5; x < x1 - 0.3; x += 1.3) { o.act("shelf", x, z, { oz: past(z - 0.45, -1) - z, face: 0, hi: R() < 0.4 }); o.act("shelf", x, z, { oz: past(z + 0.45, 1) - z, face: Math.PI, hi: R() < 0.4 }); }
  o.box(x0, x1, 0, 0.14, z - 0.45, z + 0.45, "#3a3a40", { tex: "steel" });                       // kick base
  o.box(x0 + 0.05, x1 - 0.05, 0.14, 1.62, z - 0.03, z + 0.03, "#e8e6e0", { tex: "peg", uvs: 2, solid: false });
  o.box(x0, x1, 0.14, 1.62, z - 0.02, z + 0.02, "#8a8a90", { solid: true });
  for (const x of [x0, x1 - 0.05]) o.box(x, x + 0.05, 0, 1.68, z - 0.45, z + 0.45, "#e4e2dc", { tex: "steel", solid: false });   // uprights
  o.box(x0, x1, 1.62, 1.68, z - 0.12, z + 0.12, "#e4e2dc", { tex: "steel", solid: false });
  if (title) {   // aisle header sign riding on the top rail, both faces
    const mx = (x0 + x1) / 2, hw = Math.min(0.9, (x1 - x0) / 2 - 0.1), s = sign(o, [title], { bg: o.brand || "#c4262c", fg: "#ffffff", big: 12, h: 16 }, hw * 2 / 0.22);
    for (const sd of [-1, 1]) o.quad([mx - hw * sd, 1.7, z + sd * 0.025], [mx + hw * sd, 1.7, z + sd * 0.025], [mx + hw * sd, 1.92, z + sd * 0.025], [mx - hw * sd, 1.92, z + sd * 0.025], o.C("#ffffff"), s);
    o.box(mx - hw, mx + hw, 1.68, 1.7, z - 0.03, z + 0.03, "#2a2a2e", { solid: false });
  }
  const levels = [0.14, 0.5, 0.86, 1.22];
  for (let li = 0; li < levels.length; li++) {
    const y = levels[li], deep = li === 0 ? 0.44 : 0.4;
    for (const sd of [-1, 1]) {
      const cat = cats[(R() * cats.length) | 0];
      if (li > 0) o.box(x0 + 0.05, x1 - 0.05, y - 0.025, y, sd < 0 ? z - deep : z + 0.03, sd < 0 ? z - 0.03 : z + deep, "#d8d6d0", { tex: "steel", solid: false });
      priceStrip(o, x0 + 0.05, x1 - 0.05, y, z + sd * (deep + 0.003), sd);
      const facing = cat === "can" ? 0.075 : cat === "chips" ? 0.2 : cat === "cereal" ? 0.19 : cat === "jug" ? 0.13 : 0.1;
      let x = x0 + 0.08;
      while (x < x1 - 0.12) {
        const tint = PACKAGE_COLORS[(R() * PACKAGE_COLORS.length) | 0], n = 2 + ((R() * 4) | 0), dz = deep - 0.06 - R() * 0.08;
        for (let k = 0; k < n && x + facing < x1 - 0.08; k++, x += facing + 0.012) {
          if (R() < 0.05) continue;   // an empty facing here and there: real shelves are never perfect
          product(o, cat, x, facing, y, sd < 0 ? z - 0.04 - dz : z + 0.04, sd < 0 ? z - 0.04 : z + 0.04 + dz, tint);
        }
        x += 0.02;
      }
    }
  }
}
function endCap(o, x0, x1, z0, z1) {   // stacked soda / beer cases on a pallet skirt
  o.box(x0, x1, 0, 0.1, z0, z1, "#6a5a48", { tex: "cs_laminate" });
  const tint = PACKAGE_COLORS[(o.R() * 6) | 0];
  for (let y = 0.1, k = 0; y < 1.0; y += 0.26, k++) {
    const sh = k % 2 ? 0.03 : 0;
    o.box(x0 + 0.03 + sh, x1 - 0.03 - sh, y, y + 0.25, z0 + 0.03, z1 - 0.03, lift(tint, 0.1), { tex: "case", fit: true, solid: k === 0 });
  }
  o.box((x0 + x1) / 2 - 0.2, (x0 + x1) / 2 + 0.2, 1.05, 1.35, (z0 + z1) / 2 - 0.01, (z0 + z1) / 2 + 0.01, "#ffd040", { solid: false });
}
function wallShelf(o, z0, z1, cats) {   // single-sided chip / snack wall on the left wall, facing +x
  const { R } = o;
  o.box(0.02, 0.62, 0, 0.14, z0, z1, "#3a3a40", { tex: "steel" });
  o.box(0.02, 0.08, 0.14, 1.95, z0, z1, "#e8e6e0", { tex: "peg", uvs: 2, solid: false });
  for (const z of [z0, z1 - 0.05]) o.box(0.02, 0.62, 0, 2.0, z, z + 0.05, "#e4e2dc", { tex: "steel", solid: false });
  for (let z = z0 + 0.5; z < z1 - 0.3; z += 1.3) o.act("shelf", 0.62, z, { ox: past(0.62, 1) - 0.62, face: -Math.PI / 2, hi: R() < 0.5 });
  for (const y of [0.14, 0.52, 0.9, 1.28, 1.66]) {
    if (y > 0.2) o.box(0.08, 0.6, y - 0.025, y, z0 + 0.05, z1 - 0.05, "#d8d6d0", { tex: "steel", solid: false });
    const L = z1 - z0 - 0.1; o.quad([0.603, y - 0.07, z1 - 0.05], [0.603, y - 0.07, z0 + 0.05], [0.603, y, z0 + 0.05], [0.603, y, z1 - 0.05], o.C("#ffffff"), { tex: "price", uv: [[0, 0], [L / 0.45, 0], [L / 0.45, 1], [0, 1]] });
    const cat = cats[(R() * cats.length) | 0], f = cat === "chips" ? 0.2 : cat === "can" ? 0.075 : 0.16;
    for (let z = z0 + 0.1; z < z1 - 0.1 - f;) {
      const tint = PACKAGE_COLORS[(R() * PACKAGE_COLORS.length) | 0], n = 2 + ((R() * 3) | 0);
      for (let k = 0; k < n && z + f < z1 - 0.1; k++, z += f + 0.012) {
        const h = cat === "chips" ? 0.28 : cat === "can" ? 0.12 : 0.22;
        o.box(0.12, 0.5, y, y + h, z, z + f, lift(tint, 0.12), { tex: cat === "candy" ? "pack" : cat, fit: true, solid: false, zf: false });
      }
      z += 0.02;
    }
  }
}
function coffeeBar(o, z0, z1) {   // coffee brewers, cup stacks, roller grill under a heat lamp, menu board
  o.box(0.02, 0.72, 0, 0.1, z0 + 0.03, z1 - 0.03, "#1e1c1a", { solid: false });
  o.box(0.02, 0.72, 0.1, 0.9, z0, z1, "#d8ccb4", { tex: "cs_laminate", uvs: 0.8 });
  o.box(0.0, 0.76, 0.9, 0.95, z0 - 0.03, z1 + 0.03, "#e8e4dc", { tex: "cs_concrete", uvs: 1.5, solid: false });
  o.act("shelf", 0.76, (z0 + z1) / 2, { ox: past(0.72, 1) - 0.76, face: -Math.PI / 2, hi: true });
  let z = z0 + 0.12;
  for (let k = 0; k < 3 && z + 0.4 < z1 - 1.0; k++, z += 0.46) {   // brewers with warmers + glass pots
    o.box(0.05, 0.5, 0.95, 1.55, z, z + 0.38, "#2a2a2e", { tex: "steel" , solid: false });
    o.box(0.3, 0.5, 1.4, 1.5, z + 0.05, z + 0.33, "#1a1a1e", { solid: false });
    o.box(0.12, 0.42, 0.95, 0.97, z + 0.06, z + 0.32, "#c8301e", { glow: true, solid: false });
    o.box(0.18, 0.38, 0.97, 1.14, z + 0.1, z + 0.28, "#3a2414", { solid: false });
    o.box(0.17, 0.39, 1.14, 1.18, z + 0.09, z + 0.29, "#1a1a1a", { solid: false });
  }
  if (z + 0.25 < z1 - 0.9) for (let k = 0; k < 3; k++) o.box(0.5, 0.62, 0.95, 1.2 + k * 0.05, z + k * 0.1, z + k * 0.1 + 0.09, "#f4f0e8", { solid: false });   // cup stacks
  const gz = z1 - 0.85;   // roller grill
  o.box(0.08, 0.66, 0.95, 1.08, gz, gz + 0.72, "#b8b8be", { tex: "steel", solid: false });
  for (let q = gz + 0.08; q < gz + 0.66; q += 0.075) {
    o.box(0.12, 0.62, 1.08, 1.105, q, q + 0.035, "#9a9aa0", { solid: false });
    if (o.R() < 0.65) o.box(0.2 + o.R() * 0.06, 0.5 + o.R() * 0.06, 1.09, 1.125, q - 0.004, q + 0.04, "#b4552c", { solid: false });
  }
  o.box(0.08, 0.66, 1.42, 1.46, gz, gz + 0.72, "#2a2a2e", { solid: false });
  o.box(0.12, 0.62, 1.415, 1.42, gz + 0.04, gz + 0.68, "#ffb060", { glow: true, solid: false });
  for (const q of [gz + 0.02, gz + 0.66]) o.box(0.08, 0.12, 1.08, 1.42, q, q + 0.04, "#b8b8be", { tex: "steel", solid: false });
  o.plaque("l", (z0 + z1) / 2, Math.min(2.2, z1 - z0 - 0.2), 0.5, 1.75, o.board(["HOT COFFEE 99¢", "ROLLER GRILL 2 / $3 · FRESH ALL DAY"], { bg: "#2a1a10", fg: "#ffd890", w: 96, h: 24 }), true);
}
function posRegister(o, x, z, y) {   // POS terminal over a cash drawer housing (the drawer itself is a live mesh)
  o.box(x - 0.23, x + 0.23, y, y + 0.012, z - 0.23, z + 0.21, "#1a1a1e", { solid: false });
  o.box(x - 0.22, x + 0.22, y + 0.09, y + 0.12, z - 0.22, z + 0.19, "#2a2a2e", { solid: false });           // lid
  for (const sx of [-0.22, 0.2]) o.box(x + sx, x + sx + 0.02, y, y + 0.09, z - 0.22, z + 0.19, "#2a2a2e", { solid: false });
  o.box(x - 0.22, x + 0.22, y, y + 0.09, z - 0.22, z - 0.2, "#2a2a2e", { solid: false });
  o.box(x - 0.17, x + 0.17, y + 0.12, y + 0.14, z + 0.0, z + 0.14, "#3a3a42", { solid: false });           // keyboard
  for (let k = 0; k < 4; k++) o.box(x - 0.15 + k * 0.08, x - 0.09 + k * 0.08, y + 0.14, y + 0.15, z + 0.03, z + 0.11, "#5a5a64", { solid: false });
  o.box(x - 0.02, x + 0.02, y + 0.12, y + 0.36, z - 0.12, z - 0.08, "#2a2a2e", { solid: false });           // pole
  o.box(x - 0.19, x + 0.19, y + 0.32, y + 0.58, z - 0.1, z - 0.05, "#1a1a1e", { solid: false });           // clerk screen
  o.box(x - 0.16, x + 0.16, y + 0.35, y + 0.55, z - 0.05, z - 0.045, "#5ab4d8", { glow: true, solid: false });
  o.box(x - 0.1, x + 0.1, y + 0.42, y + 0.52, z - 0.105, z - 0.1, "#7cff9a", { glow: true, solid: false });   // customer display
  o.box(x - 0.44, x - 0.28, y, y + 0.12, z - 0.06, z + 0.14, "#d8d8d4", { solid: false });                 // receipt printer
  o.box(x - 0.4, x - 0.32, y + 0.12, y + 0.122, z - 0.04, z + 0.06, "#ffffff", { solid: false });
  o.box(x + 0.3, x + 0.42, y, y + 0.03, z - 0.3, z - 0.18, "#2a2a2e", { solid: false });                   // card reader
  o.box(x + 0.32, x + 0.4, y + 0.03, y + 0.17, z - 0.27, z - 0.22, "#1a1a1e", { solid: false });
  o.box(x + 0.33, x + 0.39, y + 0.1, y + 0.15, z - 0.275, z - 0.27, "#7ad07a", { glow: true, solid: false });
  o.spots.till = [x, z, y];
}
// the same fixture turned a quarter: swaps x and z for whatever it places (and mirrors lettering back)
function turned(o) {
  const sw = (p) => [p[2], p[1], p[0]];
  return { ...o,
    box: (x0, x1, y0, y1, z0, z1, col, opt) => o.box(z0, z1, y0, y1, x0, x1, col, opt),
    quad: (a, b, c, e, col, opt = {}) => { const uv = opt.uv, m = uv && Math.max(...uv.map((t) => t[0])); o.quad(sw(a), sw(b), sw(c), sw(e), col, uv ? { ...opt, uv: uv.map(([u, v]) => [m - u, v]) } : opt); },
    act: (type, x, z, opt = {}) => o.act(type, z, x, { ...opt, ox: opt.oz, oz: opt.ox, face: Math.PI / 2 - (opt.face || 0) }) };
}
function convenience(o) {
  const { w, d, R, kind } = o, dx = o.door ?? w / 2, liquor = kind === "liquor", brand = o.brand || "#c4262c";
  const aisle0 = dx - 1.15, aisle1 = dx + 1.15;
  // ---- checkout at the back ----
  // the aisle behind the counter is a true 1.15 m (counter face to back cabinet), so the clerk can be got at
  const back = d >= 6 ? 1.6 : 1.25, z1 = d - back, z0 = z1 - 0.72;
  const wide = w > 12 && w > 2 * d;   // a gas-station mart: the aisles run front to back in two wings
  let till = null;
  if (z0 >= 3.45 && w >= 3.2) {
    const [x0, x1, open] = counterAt(w, dx, Math.min(5.0, Math.max(2.2, w * 0.5)), 0.45), span = x1 - x0, mx = x0 + Math.min(1.1, span * 0.4), top = 0.99;
    gate(o, open, z1);
    o.box(x0 + 0.03, x1 - 0.03, 0, 0.12, z0 + 0.02, z1, "#9a9aa0", { tex: "cs_diamond", uvs: 2 });
    o.box(x0, x1, 0.12, 0.94, z0, z1, "#e2d6c2", { tex: "cs_laminate", uvs: 0.8 });
    o.box(x0 - 0.006, x1 + 0.006, 0.6, 0.7, z0 - 0.012, z0 + 0.03, brand, { solid: false });
    o.box(x0 - 0.05, x1 + 0.05, 0.94, top, z0 - 0.07, z1 + 0.03, "#ece8e0", { tex: "cs_concrete", uvs: 1.5, solid: false });
    posRegister(o, mx, (z0 + z1) / 2 + 0.06, top);
    o.act("pay", mx, z0, { oz: -0.85, face: 0 });
    o.spots.worker = [mx, Math.min(d - 0.48, z1 + 0.58), Math.PI];
    // impulse: tiered candy tray + scratch-off case + gum by the register
    const cx0 = Math.min(x1 - 0.4, mx + 0.6), cx1 = Math.min(x1 - 0.08, cx0 + 0.8);
    if (cx1 - cx0 > 0.3) {
      o.box(cx0, cx1, top, top + 0.07, z0 - 0.04, z0 + 0.34, "#ffffff", { tex: "candy", uvs: 2.4, solid: false });
      o.box(cx0, cx1, top + 0.07, top + 0.15, z0 + 0.14, z0 + 0.34, "#ffffff", { tex: "candy", uvs: 2.4, solid: false });
    }
    if (mx - 0.5 - x0 > 0.45) o.box(x0 + 0.08, mx - 0.5, top, top + 0.36, z0 + 0.02, z0 + 0.3, "#ffffff", { tex: "lotto", uvs: 1.6, glow: true, solid: false });
    // rubber anti-fatigue mat behind the counter
    o.quad([x0, 0.014, z1 + 0.05], [x1, 0.014, z1 + 0.05], [x1, 0.014, d - 0.5], [x0, 0.014, d - 0.5], o.C("#ffffff"), { tex: "cs_mat", uv: [[0, 0], [span, 0], [span, 0.6], [0, 0.6]] });
    // back bar: base cabinets + tobacco power wall (or spirits wall at a liquor mart) + header
    o.box(x0, x1, 0, 0.95, d - 0.45, d - 0.02, "#d8ccb4", { tex: "cs_laminate", uvs: 0.8, solid: back > 1.3 });
    o.box(x0 - 0.02, x1 + 0.02, 0.95, 0.99, d - 0.47, d - 0.02, "#ece8e0", { tex: "cs_concrete", uvs: 1.5, solid: false });
    o.box(x0 + 0.05, x1 - 0.05, 1.02, 2.22, d - 0.32, d - 0.04, "#e0e0e0", { tex: liquor ? "liquorwall" : "cigs", uvs: 0.85, glow: true, solid: false });
    o.box(x0 + 0.02, x1 - 0.02, 2.22, 2.27, d - 0.34, d - 0.02, "#2a2a2e", { solid: false });
    // header on the front of the power wall's trim (flat on the back wall the trim cut it off), the shop's own name over it
    const hw = Math.min(1.3, (span - 0.3) / 2), hx = (x0 + x1) / 2;
    signQuad(o, hx - hw, hx + hw, 2.24, 2.55, d - 0.36, [liquor ? "SPIRITS · WINE" : "TOBACCO · VAPE", "MUST BE 21 · WE CARD"], { bg: brand, fg: "#ffffff", h: 24 });
    if (o.name) signQuad(o, hx - hw, hx + hw, 2.66, 3.02, d - 0.035, [o.name.toUpperCase()], { bg: "#f4f0e4", fg: brand, big: 17 });
    // "WE CARD" + "NO CASH OVER $50 IN REGISTER" stickers on the counter front
    signQuad(o, x0 + 0.15, x0 + 0.55, 0.3, 0.5, z0 - 0.015, ["WE CARD", "UNDER 21 NO SALE"], { bg: "#f4f0e4", fg: "#c4262c", border: "#c4262c" });
    if (x1 - x0 > 2.6) signQuad(o, x1 - 0.62, x1 - 0.15, 0.3, 0.5, z0 - 0.015, ["CLERK CAN'T OPEN SAFE", "< $50 IN REGISTER"], { bg: "#1a1a1e", fg: "#ffd040", small: 6 });
    // CCTV monitor hung over the end of the counter (customers see themselves), clear of the headers
    const tv = x0 + 0.24;
    o.box(tv - 0.02, tv + 0.02, 2.62, o.H, z0 + 0.15, z0 + 0.19, "#2a2a2e", { solid: false });
    o.box(tv - 0.26, tv + 0.26, 2.3, 2.66, z0 + 0.1, z0 + 0.3, "#1a1a1e", { solid: false });
    signQuad(o, tv - 0.23, tv + 0.23, 2.33, 2.63, z0 + 0.095, ["CAM1   CAM2", "CAM3   CAM4", "REC ●"], { bg: "#0e1612", fg: "#8cffaa", big: 8, small: 7 });
    // employee-only door to the back room
    if (w - x1 > 1.4) {
      const ex0 = x1 + 0.3, ex1 = Math.min(w - 0.2, ex0 + 0.95);
      o.quad([ex1, 0, d - 0.03], [ex0, 0, d - 0.03], [ex0, 2.1, d - 0.03], [ex1, 2.1, d - 0.03], o.C("#b8b4ac"), { tex: "steel", uv: [[0, 0], [1, 0], [1, 2.1], [0, 2.1]] });
      o.box(ex0 - 0.06, ex1 + 0.06, 2.1, 2.18, d - 0.06, d - 0.01, "#6a6a70", { solid: false });
      o.plaque("b", (ex0 + ex1) / 2, 0.6, 0.16, 1.55, o.board(["EMPLOYEES ONLY"], { bg: "#f4f0e4", fg: "#c4262c", big: 9, h: 16 }));
      o.box(ex0 + 0.08, ex0 + 0.2, 0.98, 1.02, d - 0.08, d - 0.03, "#c8c8cc", { solid: false });
    }
    till = { x0, x1, z0, z1, mx };
  }
  const zLim = (till ? till.z0 : d - 1.0) - 1.4, zEnd = wide ? d - 0.9 : zLim;   // in the wings, wall stock runs right to the back
  // ---- left wall: chip wall up front, coffee + roller grill toward the back ----
  let gl0 = 0.5, leftWall = false;
  if (aisle0 >= 1.5 && zEnd - 2.3 > 1.5) {
    leftWall = true;
    const zA = 2.3, zB = zEnd, coffeeLen = zB - zA >= 4.6 ? 2.4 : 0;
    if (coffeeLen) coffeeBar(o, zB - coffeeLen, zB);
    if (zB - coffeeLen - 0.15 - zA > 1.2) wallShelf(o, zA, zB - coffeeLen - 0.15, liquor ? ["chips", "can", "bottle"] : ["chips", "chips", "candy", "cereal"]);
    gl0 = 1.85;
  }
  // ---- aisles ----
  const coolEnd = wide ? d - 1.2 : Math.min(zLim - 0.2, d - 4.0), useFridge = w - 1.02 > aisle1 + 0.25 && coolEnd - 2.5 > 1.3;
  const left1 = aisle0 - 0.12, right0 = aisle1 + 0.12, right1 = useFridge ? w - 2.2 : w - 0.5;
  const cats = liquor ? [["bottle", "bottle", "can"], ["bottle", "chips"], ["can", "bottle"]] : [["chips", "candy"], ["cereal", "can", "jug"], ["can", "candy", "cereal"]];
  const titles = liquor ? ["WINE", "SPIRITS", "MIXERS · SNACKS"] : ["SNACKS · CHIPS", "GROCERY", "CANDY · GUM", "HOUSEHOLD", "AUTO · HEALTH"];
  let ai = 0, runs = 0;
  const run = (gx0, gx1, capAtEnd) => {
    if (gx1 - gx0 < 1.3) return;
    runs++;
    for (let z = 3.25; z + 0.45 < zLim; z += 2.4, ai++) {
      let a = gx0, b = gx1;
      if (gx1 - gx0 > 2.4) { if (capAtEnd > 0) { endCap(o, b - 0.5, b, z - 0.42, z + 0.42); b -= 0.55; } else { endCap(o, a, a + 0.5, z - 0.42, z + 0.42); a += 0.55; } }
      gondolaC(o, a, b, z, cats[ai % cats.length], b - a > 1.6 ? titles[ai % titles.length] : null);
    }
  };
  if (wide) {   // gas-station mart: front-to-back aisles fill both wings, the floor in front of the counter stays open
    const q = turned(o), wing = (a, b) => {
      for (let x = a + 0.45; x + 0.45 <= b; x += 3.6, ai++) { runs++; gondolaC(q, 2.4, d - 1.2, x, cats[ai % cats.length], titles[ai % 3]); }   // wide aisles, few signs: cheap to enter
    };
    wing(gl0, (till ? till.x0 : aisle0) - 1.2);
    wing((till ? till.x1 : aisle1) + 1.2, right1);
    for (const x of [dx - 2.6, dx + 1.8]) if (zLim - 2.6 > 1.0) endCap(o, x, x + 0.8, 2.8, 3.7);
  } else {
    if (left1 - gl0 > 1.3) run(gl0, left1, 1);
    if (right1 - right0 > 1.3) run(right0, right1, -1);
  }
  // ---- narrow shotgun bodega: no room for islands, so both walls carry the stock ----
  let narrowFridge = false;
  if (!runs && w >= 2.9 && zLim - 3.45 > 1.5) {
    const zs = (x0, x1) => (x1 > dx - 1.05 && x0 < dx + 1.05 ? 3.45 : 2.3);
    if (!leftWall) wallShelf(o, zs(0, 0.62), zLim, liquor ? ["bottle", "bottle", "can", "chips"] : ["chips", "candy", "cereal", "can"]);
    if (w >= 3.6) narrowFridge = true;
  }
  // ---- reach-in coolers along the right wall ----
  if (useFridge || narrowFridge) {
    const fz0 = narrowFridge && w - 1.02 < dx + 1.05 ? 3.45 : 2.5, fz1 = narrowFridge ? zLim - 0.1 : coolEnd;
    fridges(o, w - 1.02, w - 0.02, fz0, fz1, w - 0.02, liquor ? ["bottle", "can", "bottle"] : ["can", "bottle", "jug", "can"]);
    const s = sign(o, [liquor ? "ICE COLD BEER" : "COLD DRINKS · BEER · DAIRY"], { bg: "#0e2a44", fg: "#9ee4ff", big: 11, h: 16 }, (fz1 - fz0 - 0.2) / 0.26);
    o.quad([w - 1.025, 2.16, fz0 + 0.1], [w - 1.025, 2.16, fz1 - 0.1], [w - 1.025, 2.42, fz1 - 0.1], [w - 1.025, 2.42, fz0 + 0.1], o.C("#ffffff"), s);
  }
  // ---- front of store: entrance mat, ATM, ice chest, news rack, wet-floor sign ----
  o.quad([dx - 0.85, 0.012, 0.1], [dx + 0.85, 0.012, 0.1], [dx + 0.85, 0.012, 1.45], [dx - 0.85, 0.012, 1.45], o.C("#ffffff"), { tex: "cs_mat", uv: [[0, 0], [1.7, 0], [1.7, 1.35], [0, 1.35]] });
  if (dx - 1.1 > 1.0) {   // ATM in the front-left corner
    o.box(0.25, 0.95, 0, 1.5, 0.12, 0.78, "#3a3e48", { tex: "steel" });
    o.box(0.3, 0.9, 1.5, 1.72, 0.12, 0.78, brand, { glow: true, solid: false });
    o.box(0.33, 0.87, 1.05, 1.42, 0.78, 0.8, "#1a1a1e", { solid: false });
    o.box(0.38, 0.82, 1.1, 1.37, 0.8, 0.805, "#4a9ad8", { glow: true, solid: false });
    o.box(0.4, 0.8, 0.88, 0.98, 0.78, 0.98, "#5a5e68", { tex: "steel", solid: false });
    o.box(0.48, 0.72, 0.98, 0.985, 0.82, 0.94, "#2a2a2e", { solid: false });
    signQuad(o, 0.38, 0.82, 1.52, 1.68, 0.785, ["ATM", "CASH 24/7"], { bg: brand, fg: "#ffffff", big: 12 }, false, true);
    if (dx - 1.1 > 2.3) {   // newspaper & magazine rack
      o.box(1.15, 2.05, 0, 0.35, 0.12, 0.6, "#5a5a60", { tex: "steel" });
      o.box(1.15, 2.05, 0.35, 1.3, 0.12, 0.3, "#ffffff", { tex: "mags", uvs: 1.3, solid: false });
      o.box(1.15, 2.05, 0.35, 0.85, 0.3, 0.6, "#ffffff", { tex: "mags", uvs: 1.6, solid: false });
    }
  }
  if (w - (dx + 1.1) > 1.6) {   // ice merchandiser in the front-right corner
    const ix1 = w - 0.15, ix0 = ix1 - 1.3;
    o.box(ix0, ix1, 0, 1.3, 0.12, 0.92, "#f2f4f6", { tex: "steel" });
    o.box(ix0 + 0.05, ix1 - 0.05, 0.12, 0.16, 0.12, 0.94, "#3a3a40", { solid: false });
    signQuad(o, ix0 + 0.1, ix1 - 0.1, 0.55, 1.15, 0.925, ["ICE", "KEEP DOOR CLOSED"], { bg: "#2a74c8", fg: "#ffffff", big: 14, border: "#e8f4ff" }, false, true);
    o.box(ix0 + 0.08, ix1 - 0.08, 1.22, 1.24, 0.9, 0.93, "#c8c8cc", { solid: false });
  }
  if (till && R() < 0.35) {   // yellow wet-floor sign in the main aisle
    const sx = Math.min(dx + (R() - 0.5) * 1.0, w - 1.3), sz = 2.6 + R() * Math.max(0.5, zLim - 3.2);   // not against the coolers, or they get shoved along with it
    o.box(sx - 0.14, sx + 0.14, 0, 0.62, sz - 0.12, sz - 0.1, "#f0c020", { solid: false });
    o.box(sx - 0.14, sx + 0.14, 0, 0.62, sz + 0.1, sz + 0.12, "#f0c020", { solid: false });
    o.box(sx - 0.14, sx + 0.14, 0.58, 0.64, sz - 0.12, sz + 0.12, "#f0c020", { solid: false });
  }
  // ---- ceiling: convex security mirror, hanging promo signs ----
  o.box(w - 0.35, w - 0.05, 2.25, 2.6, d - 0.4, d - 0.1, "#c8d4e0", { glow: true, solid: false });
  o.box(w - 0.38, w - 0.02, 2.22, 2.25, d - 0.43, d - 0.07, "#2a2a2e", { solid: false });
  const promos = liquor ? [["2 FOR $20", "SELECT WINES"], ["COLD 30-PACKS", "$21.99"]] : [["2 FOR $3", "CHIPS & DIPS"], ["44 OZ FOUNTAIN", "$1.29"], ["LOTTO", "POWERBALL TONIGHT"]];
  for (let k = 0, z = 2.6; k < promos.length && z < zLim; k++, z += 2.6) {
    const sx = dx + (k % 2 ? 1.6 : -1.6); if (sx < 0.8 || sx > w - 0.8) continue;
    o.box(sx - 0.31, sx - 0.3, 2.62, o.H, z, z + 0.01, "#2a2a2e", { solid: false }); o.box(sx + 0.3, sx + 0.31, 2.62, o.H, z, z + 0.01, "#2a2a2e", { solid: false });
    signQuad(o, sx - 0.36, sx + 0.36, 2.3, 2.62, z, promos[k], { bg: k % 2 ? "#ffd040" : brand, fg: k % 2 ? "#c4262c" : "#ffffff", big: 12 }, true);
  }
  if (w > 4) o.plaque("f", Math.min(w - 1.1, Math.max(dx + 1.6, w - 2)), 1, 0.5, 2.6, o.board(["OPEN", "24 HRS"], { bg: "#1c2026", fg: "#ff5fa0", big: 13 }), true);
}

/* ---------------- 26 distinct venue furnishers ---------------- */
const FURNISH = {
  // Keys Federal: marble lobby, teller line behind a glass screen with a staff gate, the manager's desk; behind the
  // tellers a wall with one locked staff door into the back hallway: the vault straight across (its door is a live
  // mesh in heist.js), the security office at the far end, the staff exit and alarm panel between them.
  // heist.js reads the layout from o.spots.bank.
  bank(o) {
    const { w, d, H } = o, dx = o.door ?? w / 2, B = (...a) => o.box(...a), nb = { solid: false };
    const cz0 = Math.min(9.0, d * 0.45), cz1 = cz0 + 0.8, gate0 = Math.min(w - 4.6, 17.0), gate1 = gate0 + 1.4;
    // the teller counter in two runs either side of the staff gate, with the glass screen's posts and rail over it
    counter(o, 1.2, gate0, cz0, cz1, "#3a3430", "#5a4632");
    counter(o, gate1, w - 0.05, cz0, cz1, "#3a3430", "#5a4632");
    for (let x = 1.4; x < w - 0.2; x += 2.25) { if (x > gate0 - 0.2 && x < gate1 + 0.2) continue; B(x, x + 0.06, 1.05, 2.15, cz0 + 0.37, cz0 + 0.43, "#b8a46a", nb); }
    B(1.2, gate0, 2.15, 2.22, cz0 + 0.34, cz0 + 0.46, "#b8a46a", nb); B(gate1, w - 0.05, 2.15, 2.22, cz0 + 0.34, cz0 + 0.46, "#b8a46a", nb);
    // the staff gate: a low swing gate, standing open
    B(gate0 + 0.05, gate0 + 0.1, 0.05, 1.0, cz1, cz1 + 1.2, "#5a4632", nb);
    const tellers = [];
    for (const x of [3.4, 7.6, 11.8, 15.4].filter((x) => x < gate0 - 0.8)) {
      tellers.push(x);
      B(x - 0.22, x + 0.22, 1.05, 1.13, cz1 - 0.36, cz1 - 0.06, "#2a2a2e", nb);   // the cash drawer's till plate
      B(x - 0.18, x + 0.18, 1.13, 1.38, cz1 - 0.3, cz1 - 0.24, "#1a1a1e", nb); B(x - 0.15, x + 0.15, 1.16, 1.35, cz1 - 0.31, cz1 - 0.305, o.night ? "#16323c" : "#4ab0c8", { glow: true, solid: false });
      o.plaque("f", x, 0.56, 0.14, 2.3, o.board(["TELLER " + tellers.length], { bg: "#14243e", fg: "#e8dec8", big: 22 }), !o.night);
    }
    // the staff wall behind the tellers: solid but for one locked door (a live mesh in heist.js, snap-gunned open)
    const hz0 = cz1 + 2.6, hz1 = hz0 + 0.3, hb = Math.min(d - 7.5, hz1 + 2.8), hb1 = hb + 0.3;
    const vx1 = Math.min(8.0, w * 0.38), hdx = vx1 / 2, hd0 = hdx - 0.6, hd1 = hdx + 0.6;
    B(0.02, hd0, 0, H, hz0, hz1, "#d8d0c0", { tex: "concrete" }); B(hd1, w - 0.02, 0, H, hz0, hz1, "#d8d0c0", { tex: "concrete" });
    B(hd0, hd1, 2.25, H, hz0, hz1, "#d8d0c0", { tex: "concrete", solid: false });
    B(hd0 - 0.1, hd0, 0, 2.33, hz0 - 0.05, hz1 + 0.05, "#4a4e56", { tex: "steel", solid: false }); B(hd1, hd1 + 0.1, 0, 2.33, hz0 - 0.05, hz1 + 0.05, "#4a4e56", { tex: "steel", solid: false });
    B(hd0 - 0.1, hd1 + 0.1, 2.25, 2.33, hz0 - 0.05, hz1 + 0.05, "#4a4e56", { tex: "steel", solid: false });
    signQuad(o, hd0 + 0.1, hd1 - 0.1, 2.42, 2.72, hz0 - 0.01, ["STAFF ONLY"], { bg: "#3a1414", fg: "#ff8a70", big: 10 });
    // the hallway's back wall: the vault door straight across from the staff door, the security office down the far end,
    // and the staff exit through the gap between them
    const vg0 = hdx - 0.85, vg1 = hdx + 0.85, sx0 = Math.max(vx1 + 4.0, w - 7.0), og0 = sx0 + 1.0, og1 = og0 + 1.2;
    B(0.02, vg0, 0, H, hb, hb1, "#8c8c90", { tex: "concrete" }); B(vg1, vx1, 0, H, hb, hb1, "#8c8c90", { tex: "concrete" });
    B(vg0, vg1, 2.4, H, hb, hb1, "#8c8c90", { tex: "concrete", solid: false });
    B(vx1 - 0.3, vx1, 0, H, hb1, d - 0.02, "#8c8c90", { tex: "concrete" });
    B(vg0 - 0.18, vg0, 0, 2.5, hb - 0.12, hb1 + 0.12, "#5c6068", { tex: "steel", solid: false }); B(vg1, vg1 + 0.18, 0, 2.5, hb - 0.12, hb1 + 0.12, "#5c6068", { tex: "steel", solid: false });
    B(vg0 - 0.18, vg1 + 0.18, 2.4, 2.58, hb - 0.12, hb1 + 0.12, "#5c6068", { tex: "steel", solid: false });
    B(vg1 + 0.3, vg1 + 0.52, 1.2, 1.5, hb - 0.06, hb, "#1c1e22", nb); B(vg1 + 0.33, vg1 + 0.49, 1.36, 1.46, hb - 0.065, hb - 0.06, "#ff5040", { glow: true, solid: false });   // keypad
    for (let x = 0.4; x < vx1 - 0.7; x += 0.62) for (let y = 0.3; y < 2.3; y += 0.42) B(x, x + 0.56, y, y + 0.36, d - 0.36, d - 0.04, "#9a9488", { tex: "steel", solid: false });   // deposit boxes
    B(0.02, vx1 - 0.3, 0, 2.3, d - 0.4, d - 0.36, "#000", { skip: true });
    const carts = [[1.4, hb1 + 2.0], [vx1 - 1.6, hb1 + 2.0], [vx1 / 2, d - 1.6]].filter(([x, z]) => z < d - 0.9 && z > hb1 + 0.9);
    for (const [x, z] of carts) {   // the bundles on top are live meshes (heist.js), so a grab empties them
      B(x - 0.45, x + 0.45, 0.12, 0.2, z - 0.32, z + 0.32, "#6a6e74", { tex: "steel" });
      for (const [lx, lz] of [[-0.4, -0.27], [0.36, -0.27], [-0.4, 0.23], [0.36, 0.23]]) B(x + lx, x + lx + 0.04, 0, 0.12, z + lz, z + lz + 0.04, "#2a2a2e", nb);
    }
    // the security office: its own doorway off the hallway, the monitor desk and the footage PC on the back wall
    B(sx0, og0, 0, H, hb, hb1, "#b8b0a2", { tex: "concrete" });   // the gap from the vault to the office stays open: the way to the staff exit
    B(og1, w - 0.02, 0, H, hb, hb1, "#b8b0a2", { tex: "concrete" });
    B(og0, og1, 2.3, H, hb, hb1, "#b8b0a2", { tex: "concrete", solid: false });
    B(sx0, sx0 + 0.25, 0, H, hb1, d - 0.02, "#b8b0a2", { tex: "concrete" });
    // behind the staff wall it's bare block: face over the lobby's wallpaper and chair rail (hallway, vault, office)
    const face = (x0, z0, x1, z1, col) => { const L = Math.hypot(x1 - x0, z1 - z0); o.quad([x0, 0, z0], [x1, 0, z1], [x1, H, z1], [x0, H, z0], o.C(col), { tex: "concrete", sub: 1.5, shade: 0.9, uv: [[0, 0], [L, 0], [L, H], [0, H]] }); };
    face(0.026, hz1, 0.026, d, "#8c8c90"); face(w - 0.026, hz1, w - 0.026, d, "#b8b0a2");
    face(0, d - 0.026, vx1, d - 0.026, "#8c8c90"); face(vx1, d - 0.026, w, d - 0.026, "#b8b0a2");
    signQuad(o, og0 + 0.05, og1 - 0.05, 2.36, 2.62, hb - 0.01, ["SECURITY"], { bg: "#14243e", fg: "#e8dec8", big: 9 });
    B(sx0 + 0.8, w - 0.4, 0, 0.76, d - 1.0, d - 0.3, "#3a3a40", { tex: "steel" });
    for (let k = 0; k < 4; k++) { const mx = sx0 + 1.0 + k * ((w - 1.0 - sx0 - 1.0) / 4); B(mx, mx + 0.62, 0.95, 1.4, d - 0.5, d - 0.36, "#18181c", nb); B(mx + 0.04, mx + 0.58, 0.99, 1.36, d - 0.505, d - 0.5, "#5ad0a0", { glow: true, solid: false }); }
    const pcx = (sx0 + w) / 2;
    B(pcx - 0.25, pcx + 0.25, 0.77, 0.79, d - 0.9, d - 0.72, "#202024", nb);   // the keyboard
    chair4(o, pcx, d - 1.5, Math.PI, "#2a2a30", "wait");
    // the staff exit between the vault and the office, the alarm panel beside it
    const bx = (vx1 + sx0) / 2;
    o.quad([bx + 0.6, 0, d - 0.036], [bx - 0.6, 0, d - 0.036], [bx - 0.6, 2.2, d - 0.036], [bx + 0.6, 2.2, d - 0.036], o.C("#6a6e74"), { tex: "steel" });
    B(bx - 0.4, bx + 0.4, 1.0, 1.06, d - 0.12, d - 0.05, "#b8b8bc", { tex: "steel", solid: false });
    B(bx + 0.9, bx + 1.2, 1.25, 1.6, d - 0.08, d - 0.02, "#e8e4da", nb); B(bx + 0.94, bx + 1.16, 1.42, 1.54, d - 0.085, d - 0.08, "#40e070", { glow: true, solid: false });
    o.plaque("b", bx, 1.15, 0.3, 2.32, o.board(["STAFF EXIT"], { bg: "#3a1414", fg: "#ff8a70", big: 21 }), true);
    B(bx - 2.4, bx - 1.9, 0, 1.1, d - 0.6, d - 0.1, "#dfe8f0", nb); B(bx - 2.35, bx - 1.95, 1.1, 1.45, d - 0.55, d - 0.15, "#8ac0e0", { solid: false });   // water cooler
    // the manager's desk (front left) and the lobby: benches, a deposit-slip stand, the brand on the back wall
    const mx = 2.6, mz = Math.min(4.6, cz0 - 3.4);
    table4(o, mx - 1.0, mx + 1.0, mz - 0.4, mz + 0.4, 0.78, "#5a4632", "#2a2018", "wooddark");
    B(mx - 0.3, mx + 0.3, 0.78, 0.82, mz - 0.1, mz + 0.2, "#e8e4da", nb);
    o.plaque("l", mz, 1.8, 0.4, 1.55, o.board(["BRANCH MANAGER"], { bg: "#e8e4da", fg: "#1a1a1e", border: "#8a742e", big: 19 }));
    for (const z of [3.2, 5.6].filter((z) => z < cz0 - 1.4)) { B(w - 3.4, w - 1.0, 0, 0.44, z - 0.25, z + 0.25, "#4a3a2a", { tex: "wooddark" }); }
    B(dx + 2.8, dx + 3.6, 0, 1.0, cz0 - 2.4, cz0 - 1.9, "#5a4632", { tex: "wooddark" });
    for (const x of [dx - 3.2, dx + 3.2]) if (x > 4.2 && x < w - 4.2) { B(x - 0.32, x + 0.32, 0, H, cz0 - 4.6, cz0 - 3.96, "#d8d0c0", { tex: "concrete" }); }
    plant(o, 0.7, 1.2); plant(o, w - 0.7, 1.2);
    o.plaque("f", dx, 1.8, 0.24, 2.55, o.board(["KEYS FEDERAL"], { bg: "#265848", fg: "#e8dec8", big: 22 }), !o.night);
    // the brand on the staff wall, facing the lobby over the teller line (clear of the staff door), and a clock by it
    const bw = Math.min(5, w - hd1 - 1.4), bc = Math.max(w / 2, hd1 + 0.7 + bw / 2), sz = hz0 - 0.012;
    o.quad([bc + bw / 2, 2.7, sz], [bc - bw / 2, 2.7, sz], [bc - bw / 2, 3.55, sz], [bc + bw / 2, 3.55, sz], o.C("#ffffff"), { tex: "board" + Math.random(), glow: !o.night, uv: [[0, 0], [1, 0], [1, 1], [0, 1]],
      map: o.board(["KEYS FEDERAL", "SAVINGS · LOANS · SINCE 1931"], { bg: "#265848", fg: "#e8dec8", border: "#b8a46a", big: 15, small: 9 }) });
    B(bc - 0.28, bc + 0.28, 3.68, 4.24, hz0 - 0.04, hz0, "#e8e4da", nb); B(bc - 0.015, bc + 0.015, 3.96, 4.18, hz0 - 0.05, hz0 - 0.04, "#1a1a1e", nb); B(bc - 0.18, bc - 0.015, 3.945, 3.975, hz0 - 0.05, hz0 - 0.04, "#1a1a1e", nb);
    rug(o, dx - 0.9, dx + 0.9, 1.5, cz0 - 0.7, "#6a2a26");
    o.spots.worker = [tellers[0], cz1 + 0.55, Math.PI];
    o.spots.bank = {
      counterZ: cz1, gate: [gate0, gate1], tellers: tellers.map((x) => [x, cz1 + 0.55, Math.PI]),
      drawers: tellers.map((x) => [x, cz1 - 0.2]),
      manager: [mx, mz + 0.95, Math.PI], guard: [Math.min(w - 1.2, dx + 2.4), 1.8, 0],
      vault: { x0: 0, x1: vx1, z: hb, g0: vg0, g1: vg1, pad: [vg1 + 0.41, hb - 0.5] }, carts,
      hall: { z0: hz0, z1: hz1, back: hb, back1: hb1, door: [hd0, hd1] }, hallGuard: [vx1 + 1.4, (hz1 + hb) / 2, -Math.PI / 2],
      sec: { x0: sx0, z: hb, desk: [pcx, d - 1.35], door: [og0, og1] }, back: [bx, d - 0.9], panel: [bx + 1.05, d - 0.7],
      cams: [[0.25, 2.9, 0.25, 0.6], [w - 0.25, 2.9, 0.25, -0.6], [0.25, 2.9, cz1 + 0.3, 2.4], [w - 0.3, 2.9, hz1 + 0.3, -1.95], [vx1 - 0.6, 2.9, hb1 + 0.45, 2.4], [w - 0.3, 2.9, hb1 + 0.4, -2.4]]
    };
  },

  store(o) {
    if (CONV.includes(o.kind)) return convenience(o);
    const { w, d, R, kind } = o, dx = o.door ?? w / 2;
    const [x0, x1, open] = counterAt(w, dx, Math.min(4.4, Math.max(2, Math.min(w - 1, w * 0.55))), 0.4);
    const till = serviceCounter(o, x0, x1);
    if (till) gate(o, open, till.z1);
    if (o.name) { const c = till ? till.mx : w / 2, hw = Math.min(1.2, w / 2 - 0.3); signQuad(o, c - hw, c + hw, 1.95, 2.33, d - 0.035, [o.name.toUpperCase()], { bg: "#f4e9d2", fg: "#8a2418", big: 17 }); }
    const zLim = (till ? till.z0 : d - 2.2) - 1.55;
    const pal = {
      liquor: ["#4a6e3a", "#9e5c24", "#7a2224", "#c8a038"],
      pharmacy: ["#e8e2d6", "#56a0c0", "#c23b2a", "#ffffff"],
      hardware: ["#d9772a", "#7a7a80", "#3f7a4a", "#c9a14a"],
      surf: ["#56a0c0", "#e0b040", "#ff6fa8"],
      pawn: ["#c9a14a", "#7a7a80", "#2a2a2e"]
    }[kind] || STOCK;
    const aisle0 = dx - 1.15, aisle1 = dx + 1.15;
    if (kind === "pawn" || kind === "checks") {
      for (let z = 3.6; z + 0.6 < zLim; z += 2.15) {
        const hw = Math.min(1.45, w * 0.2), sx0 = Math.max(1.15, dx - hw), sx1 = Math.min(w - 1.15, dx + hw);
        if (sx1 - sx0 < 0.7) continue;
        o.act("shelf", (sx0 + sx1) / 2, z + 0.35, { oz: past(z, -1) - z - 0.35, face: 0 });
        o.box(sx0, sx1, 0, 0.9, z, z + 0.7, "#5a3c28");
        if (kind === "pawn") {   // open display case: velvet, the pledged goods, a chrome frame
          o.box(sx0 + 0.04, sx1 - 0.04, 0.9, 0.92, z + 0.04, z + 0.66, "#5a1c28", { tex: "fabric", solid: false });
          for (let x = sx0 + 0.12; x < sx1 - 0.2; x += 0.27) o.box(x, x + 0.1 + R() * 0.08, 0.92, 0.95 + R() * 0.08, z + 0.2 + R() * 0.2, z + 0.42 + R() * 0.14, ["#e0c060", "#d8d8dc", "#e0c060", "#2a2a2e"][(R() * 4) | 0], { solid: false, zf: false });
          frame(o, sx0, sx1, 0.9, 1.16, z, z + 0.7);
        } else {   // writing counter: forms, a pen on its chain
          for (let x = sx0 + 0.14; x < sx1 - 0.3; x += 0.42) { o.box(x, x + 0.22, 0.9, 0.915 + R() * 0.02, z + 0.18, z + 0.5, "#f4f0e4", { solid: false }); o.box(x + 0.26, x + 0.28, 0.9, 0.92, z + 0.22, z + 0.42, "#1a2a5a", { solid: false }); }
        }
      }
      if (kind === "pawn") for (let z = 2.5; z < zLim; z += 0.7) {
        o.box(0.06, 0.2, 1.05, 2.25, z, z + 0.16, ["#8a5a2a", "#c9a14a", "#2a2a2e"][(R() * 3) | 0], { solid: false });
        if (w > 5) o.box(w - 0.2, w - 0.06, 1.05, 2.25, z, z + 0.16, ["#8a5a2a", "#c9a14a", "#2a2a2e"][(R() * 3) | 0], { solid: false });
      }
      if (kind === "checks" && till) {   // teller window: mullions and a head rail, open glass, a clear slot at the till
        const z = till.z0 - 0.02, posts = Math.max(2, Math.round((till.x1 - till.x0) / 0.75));
        for (let i = 0; i <= posts; i++) { const x = till.x0 + (till.x1 - till.x0 - 0.04) * i / posts; if (Math.abs(x + 0.02 - till.mx) > 0.42) o.box(x, x + 0.04, 1.05, 2.05, z, z + 0.04, "#b8a46a", { solid: false }); }
        o.box(till.x0, till.x1, 2.05, 2.12, z - 0.01, z + 0.05, "#b8a46a", { solid: false });
        for (const x of [till.mx - 0.42, till.mx + 0.38]) o.box(x, x + 0.04, 1.05, 2.05, z, z + 0.04, "#b8a46a", { solid: false });
      }
      if (kind === "checks" && aisle0 > 1.3) for (let z = 2.7; z < zLim - 0.4; z += 1.35) chair4(o, 0.65, z, Math.PI / 2, "#6a5a4a", "wait");
    } else if (kind === "surf") {
      for (let z = 2.5; z < zLim; z += 0.48) {   // boards racked nose up, a stringer down each
        const c = pal[(R() * pal.length) | 0], nb = { solid: false, zf: false };
        o.box(0.05, 0.11, 0.55, 1.95, z, z + 0.26, c, nb); o.box(0.05, 0.11, 0.35, 0.55, z + 0.05, z + 0.21, c, nb);
        o.box(0.05, 0.11, 1.95, 2.18, z + 0.04, z + 0.22, c, nb); o.box(0.05, 0.11, 2.18, 2.34, z + 0.09, z + 0.17, c, nb);
        o.box(0.11, 0.116, 0.45, 2.24, z + 0.12, z + 0.14, "#f4f0e4", nb);
      }
      const sx0 = aisle1 + 0.15, sx1 = w - 0.5;
      if (sx1 - sx0 > 1.25) for (let z = 3.2; z < zLim; z += 2.4) gondola(o, sx0, sx1, z, ["#2f5d8c", "#e8e2d6", "#2a2a2e"]);
      else wallRack(o, 1, 3.45, zLim, ["#2f5d8c", "#e8e2d6", "#2a2a2e"], kind);
    } else {
      const fridgeX = w - 1.02, fz1 = Math.min(zLim - 0.2, d - 4.4);
      const useFridge = kind === "pharmacy" && fridgeX > aisle1 + 0.25 && fz1 - 2.5 > 1.3;
      const left1 = aisle0 - 0.12, right0 = aisle1 + 0.12, right1 = useFridge ? w - 2.2 : w - 0.5;
      const twoL = left1 - 0.5 > 1.25, twoR = right1 - right0 > 1.25;
      if (twoL) for (let z = 3.2; z < zLim; z += 2.4) gondola(o, 0.5, left1, z, pal);
      if (twoR) for (let z = 3.2; z < zLim; z += 2.4) gondola(o, right0, right1, z, pal);
      if (useFridge) fridges(o, fridgeX, w - 0.02, 2.5, fz1, w - 0.02);
      // no room for an island on a side: its wall takes the stock instead
      if (!twoL) wallRack(o, -1, 2.5, zLim, pal, kind);
      if (!twoR && !useFridge) wallRack(o, 1, 2.5, zLim, pal, kind);
    }
    const promo = { liquor: ["TOP SHELF", "ID REQUIRED"], pharmacy: ["PHARMACY", "ASK YOUR PHARMACIST"], hardware: ["TOOLS", "KEYS CUT HERE"], checks: ["NO CHECKS OVER $500", "TWO FORMS OF ID"], surf: ["SALE", "WAX · LEASHES · FINS"], pawn: ["CASH LOANS", "WE BUY GOLD"] }[kind] || ["SALE", "ASK AT THE COUNTER"];
    o.plaque("l", Math.min(d - 1, Math.max(2.2, d * 0.45)), 1.4, 0.6, 2.36, o.board(promo, { bg: "#9e2c22", fg: "#fff" }));
    if (w > 4) o.plaque("f", Math.min(w - 1.1, Math.max(dx + 1.6, w - 2)), 1, 0.5, 2.6, o.board(["OPEN", "24 HRS"], { bg: "#1c2026", fg: "#ff5fa0", big: 13 }), true);
  },

  // Distinct Cafe (espresso bar, glass pastry case, grounded bistro tables & chairs!)
  cafe(o) {
    const { w, d, R } = o, dx = o.door ?? w / 2;
    const zc0 = d - 2.35, zc1 = d - 1.6, cx0 = 0.6, cx1 = w - 1.2, mid = (cx0 + cx1) / 2;   // the counter stops short of the right wall: the way behind it
    counter(o, cx0, cx1, zc0, zc1, "#d8cfc0", "#5a3c28");
    gate(o, cx1, zc1);
    // Espresso machine on the counter, then the pastry case: a tray and an open frame, so the clerk shows through
    o.box(0.85, 1.65, 1.05, 1.55, zc0 + 0.12, zc1 - 0.08, "#a6aab0", { tex: "steel", solid: false });
    o.box(0.83, 1.67, 1.55, 1.6, zc0 + 0.1, zc1 - 0.06, "#8a2418", { solid: false });
    for (const x of [1.0, 1.38]) { o.box(x, x + 0.12, 1.3, 1.36, zc0 + 0.04, zc0 + 0.12, "#2a2a2e", { solid: false }); o.box(x + 0.02, x + 0.1, 1.05, 1.13, zc0 + 0.02, zc0 + 0.1, "#f4f0e8", { solid: false }); }
    const caseOn = cx1 - cx0 > 3.4;
    if (caseOn) {
      o.box(cx1 - 1.65, cx1 - 0.15, 1.05, 1.09, zc0 + 0.06, zc1 - 0.06, "#f4f0e8", { solid: false });
      for (let x = cx1 - 1.58; x < cx1 - 0.3; x += 0.2) o.box(x, x + 0.13, 1.09, 1.14 + R() * 0.05, zc0 + 0.18, zc0 + 0.46, ["#d9a04a", "#c97a3a", "#e8c088", "#8a4a2a"][(R() * 4) | 0], { solid: false, zf: false });
      frame(o, cx1 - 1.65, cx1 - 0.15, 1.09, 1.45, zc0 + 0.06, zc1 - 0.06);
    }
    register(o, Math.max(2.0, Math.min(caseOn ? cx1 - 2.2 : cx1 - 0.55, w * 0.48)), (zc0 + zc1) / 2);
    // Bistro tables, a chair each side and far enough off to get into; a narrow room gets a row of two-tops along each wall
    const seat = 0.87, sides = [Math.max(1.15, dx - 2.3), Math.min(w - 1.15, dx + 2.3)].filter((x) => Math.abs(x - dx) >= 1.35);
    for (const x of sides) {
      for (let z = Math.abs(x - dx) >= seat + 1.23 ? 2.4 : 3.9; z + 1.2 < zc0 - 0.7; z += 2.35) {
        table4(o, x - 0.38, x + 0.38, z - 0.38, z + 0.38, 0.75, "#e0d8cc", "#2a2624");
        chair4(o, x - seat, z, Math.PI / 2, "#6a4428", "eat");
        chair4(o, x + seat, z, -Math.PI / 2, "#6a4428", "eat");
      }
    }
    if (!sides.length) for (const side of [-1, 1]) for (let z = 3.9; z + 0.4 < zc0 - 0.9; z += 1.7) {
      const x = side < 0 ? 0.41 : w - 0.41;
      table4(o, x - 0.35, x + 0.35, z - 0.35, z + 0.35, 0.75, "#e0d8cc", "#2a2624");
      chair4(o, x - side * 0.85, z, side * Math.PI / 2, "#6a4428", "eat");
    }
    // the house name over the menu
    const hw = Math.min(1.5, w / 2 - 0.5);
    if (o.name) signQuad(o, w / 2 - hw, w / 2 + hw, 2.68, 3.08, d - 0.035, [o.name.toUpperCase()], { bg: "#f2d68a", fg: "#3a1c10", big: 18 });
    signQuad(o, w / 2 - hw, w / 2 + hw, 1.95, 2.6, d - 0.035, ["ESPRESSO $2 · CORTADITO $2.50", "PASTELITO $3 · CUBAN SUB $6"], { bg: "#1a2420", fg: "#f2d68a", big: 9, small: 9, h: 28 });
    plant(o, 0.55, 1.1); if (w > 5) plant(o, w - 0.55, 1.1);
    o.fan(w / 2, betweenLamps(Math.max(2.5, d * 0.45)));
    o.spots.worker = [mid, zc1 + 0.62, Math.PI];
  },

  diner(o) {
    const { w, d, R } = o, dx = o.door ?? w / 2;
    const zc0 = d - 2.45, zc1 = d - 1.7, cx1 = w - 1.2;
    counter(o, 0.55, cx1, zc0, zc1, "#a62e22", "#dcd6cc");
    gate(o, cx1, zc1);
    stools(o, 1.2, cx1 - 0.15, zc0 - 0.75, "#a62e22", "eat");
    register(o, cx1 - 0.75, (zc0 + zc1) / 2);
    o.box(0.85, Math.min(2.3, w - 0.8), 1.05, 1.42, zc0 + 0.08, Math.min(zc1 - 0.05, zc0 + 0.4), "#8a8e94", { tex: "steel", solid: false });
    // the back bar: cabinets and coffee urns under a kitchen pass with the order rail, plates on a shelf beside it
    const nb = { solid: false }, px0 = Math.max(0.6, w / 2 - 2.2), px1 = Math.min(w - 1.3, w / 2 + 2.2);
    o.box(0.35, w - 1.3, 0, 0.92, d - 0.45, d - 0.02, "#dcd6cc", { tex: "cs_laminate", solid: false });
    o.box(0.33, w - 1.28, 0.92, 0.96, d - 0.48, d - 0.02, "#c8c8cc", { tex: "steel", solid: false });
    o.box(px0, px1, 1.2, 1.9, d - 0.06, d - 0.02, "#2a1c14", nb);
    o.box(px0 + 0.1, px1 - 0.1, 1.82, 1.86, d - 0.1, d - 0.06, "#ffc878", { glow: true, solid: false });
    for (const y of [1.14, 1.9]) o.box(px0 - 0.08, px1 + 0.08, y, y + 0.06, d - 0.2, d - 0.02, "#c8c8cc", { tex: "steel", solid: false });
    for (let x = px0 + 0.3; x < px1 - 0.3; x += 0.34 + R() * 0.3) o.box(x, x + 0.14, 1.68, 1.82, d - 0.09, d - 0.07, "#f4f0e4", nb);
    for (let x = px0 + 0.2; x < px1 - 0.45; x += 0.62) { o.box(x, x + 0.3, 1.2, 1.24, d - 0.19, d - 0.07, "#f4f0e8", nb); o.box(x + 0.05, x + 0.25, 1.24, 1.32, d - 0.17, d - 0.09, ["#c97a3a", "#e8c088", "#8a2a3a"][(R() * 3) | 0], nb); }
    for (const x of [0.6, 1.15]) if (x + 0.3 < px0 - 0.05) { o.box(x, x + 0.3, 0.96, 1.42, d - 0.4, d - 0.12, "#a6aab0", { tex: "steel", solid: false }); o.box(x + 0.1, x + 0.2, 1.42, 1.48, d - 0.31, d - 0.21, "#1a1a1e", nb); }
    if (w - 1.4 - px1 > 0.6) for (const y of [1.3, 1.7]) { o.box(px1 + 0.2, w - 1.35, y, y + 0.04, d - 0.3, d - 0.02, "#8a8e94", nb); for (let x = px1 + 0.3; x < w - 1.65; x += 0.3) o.box(x, x + 0.2, y + 0.04, y + 0.12 + R() * 0.1, d - 0.24, d - 0.06, "#f4f0e8", nb); }
    const lane0 = dx - 1.15, lane1 = dx + 1.15;
    const booths = (xStart, xEnd) => {
      const span = xEnd - xStart; if (span < 1.3) return;
      const gap = 1.1, n = Math.max(1, Math.floor((span + gap) / 3.1)), len = Math.min(3.1, (span - (n - 1) * gap) / n);   // a way in between booths, or nobody can get to the inner seats
      if (len < 1.2) return;
      for (let i = 0; i < n; i++) {
        const x = xStart + i * (len + gap);
        for (let z = 1.85; z + 2.6 < zc0 - 0.7; z += 2.75) {
          sofa(o, x, z, len, "#a62e22", false, "eat");
          // table clear of both benches' stand points (0.47 in front of each seat)
          table4(o, x + 0.12, x + len - 0.12, z + 1.0, z + 1.48, 0.78, "#dcd6cc", "#888c92", "steel");
          sofa(o, x, z + 1.6, len, "#a62e22", true, "eat");
        }
      }
    };
    booths(0.3, lane0 - 0.15);
    booths(lane1 + 0.15, w - 0.3);
    const mw = Math.min(1.5, w / 2 - 0.5);
    signQuad(o, w / 2 - mw, w / 2 + mw, 2.14, 2.74, d - 0.035, ["NITE OWL MENU", "PIE $1.25  COFFEE 50c  BURGER $2"], { bg: "#1a1a1e", fg: "#f2c14e", big: 13, small: 9 });
    { // wall clock on the left wall, stopped at 19:12
      const z = Math.min(d - 1, Math.max(3.85, d * 0.45)), y = 2.45;
      disc(o, 0.022, y, z, 0.3, "#8a2418", 1, 16); disc(o, 0.029, y, z, 0.25, "#f0e8d4", 1, 16);
      for (let k = 0; k < 12; k++) disc(o, 0.036, y, z, 0.23, "#1a1a1e", 1, 1, 0.18, k * Math.PI / 6 - 0.03, k * Math.PI / 6 + 0.03);
      disc(o, 0.042, y, z, 0.14, "#1a1a1e", 1, 1, 0, 7.2 * Math.PI / 6 - 0.11, 7.2 * Math.PI / 6 + 0.11);
      disc(o, 0.048, y, z, 0.21, "#1a1a1e", 1, 1, 0, 2 * Math.PI / 5 - 0.055, 2 * Math.PI / 5 + 0.055);
      disc(o, 0.054, y, z, 0.022, "#a62e22", 1, 8);
    }
    tvSet(o, 0.02, 0.14, 2.05, 2.6, 2.4, 3.3, "+x", true);
    o.fan(w / 2, Math.max(2.5, d / 2 - 1));
    o.spots.worker = [Math.min(cx1 - 0.3, w / 2), zc1 + 0.62, Math.PI];
  },

  bar(o) {
    const { w, d, R } = o, dx = o.door ?? w / 2;
    const zc0 = d - 2.35, zc1 = d - 1.6, cx1 = w - 1.2, nb = { solid: false };   // the counter stops short of the right wall
    counter(o, 0.7, cx1, zc0, zc1, "#2a1a10", "#4a2a1a");
    gate(o, cx1, zc1);
    stools(o, 1.35, cx1 - 0.2, zc0 - 0.7, "#2a2a2e");
    for (let y = 1.15; y < 2.5; y += 0.48) {
      o.box(0.45, w - 0.45, y, y + 0.04, d - 0.4, d - 0.1, "#3a2416", nb);
      for (let x = 0.65; x < w - 0.65; x += 0.22) o.box(x, x + 0.08, y + 0.04, y + 0.28 + R() * 0.1, d - 0.32, d - 0.22, ["#3f7a4a", "#8a5a2a", "#c9a14a", "#6a2a2a"][(R() * 4) | 0], { solid: false, glow: R() < 0.15, zf: false });
    }
    // register and beer taps on the bar
    register(o, cx1 - 0.6, (zc0 + zc1) / 2);
    const tx = Math.min(1.1, cx1 - 2.0);
    o.box(tx, tx + 0.62, 1.05, 1.1, zc0 + 0.16, zc0 + 0.42, "#b8b8bc", { tex: "steel", solid: false });
    for (let k = 0; k < 3; k++) { o.box(tx + 0.1 + k * 0.2, tx + 0.14 + k * 0.2, 1.1, 1.36, zc0 + 0.26, zc0 + 0.3, "#c8c8cc", nb); o.box(tx + 0.09 + k * 0.2, tx + 0.15 + k * 0.2, 1.36, 1.46, zc0 + 0.25, zc0 + 0.31, ["#c23b2a", "#e0b040", "#2f5d8c"][k], nb); }
    // pool table: against whichever side of the door lane has room (and room to stand round it), else mid-floor
    const pz = 3.9, pl = dx - 1.2 - 1.15, pr = w - 1.15 - (dx + 1.2);
    let px0 = null, px1 = 0;
    if (pl >= 1.6) { px0 = 1.15; px1 = px0 + Math.min(2.4, pl); }
    else if (pr >= 1.6) { px1 = w - 1.15; px0 = px1 - Math.min(2.4, pr); }
    else if (w - 2.4 >= 1.4) { const pw = Math.min(2.2, w - 2.4); px0 = (w - pw) / 2; px1 = px0 + pw; }
    if (px0 !== null && pz + 1.55 < zc0 - 1.0) {
      for (const [lx, lz] of [[px0 + 0.08, pz + 0.08], [px1 - 0.2, pz + 0.08], [px0 + 0.08, pz + 1.25], [px1 - 0.2, pz + 1.25]]) o.box(lx, lx + 0.12, 0, 0.66, lz, lz + 0.12, "#3a2012", nb);
      o.box(px0, px1, 0.66, 0.82, pz, pz + 1.45, "#4a2a1a");
      o.box(px0 + 0.12, px1 - 0.12, 0.82, 0.87, pz + 0.12, pz + 1.33, "#255e32", nb);
      const mx = (px0 + px1) / 2;
      o.box(mx - 0.04, mx + 0.04, 0.87, 0.93, pz + 0.7, pz + 0.78, "#f4f0e4", nb);
      // a racked triangle of balls and the lamp over the cloth
      for (let r = 0; r < 4; r++) for (let k = 0; k <= r; k++) { const bx = px0 + (px1 - px0) * 0.74 + r * 0.066, bz = pz + 0.725 + (k - r / 2) * 0.07; o.box(bx, bx + 0.058, 0.87, 0.925, bz - 0.029, bz + 0.029, ["#e0b040", "#2f5d8c", "#c23b2a", "#8a3b6a", "#1a1a1e"][(r + k * 2) % 5], nb); }
      o.box(mx - 0.55, mx + 0.55, 1.95, 2.14, pz + 0.55, pz + 0.9, "#1e4a2a", nb);
      o.quad([mx - 0.5, 1.94, pz + 0.6], [mx + 0.5, 1.94, pz + 0.6], [mx + 0.5, 1.94, pz + 0.85], [mx - 0.5, 1.94, pz + 0.85], o.C("#ffe8b0"), { glow: true });
      for (const x of [mx - 0.4, mx + 0.38]) o.box(x, x + 0.02, 2.14, o.H, pz + 0.71, pz + 0.73, "#222", nb);
      const zm = pz + 0.72;
      o.act("pool", mx, pz + 0.3, { oz: past(pz, -1) - pz - 0.3, face: 0 });
      o.act("pool", px0 + 0.25, zm, { ox: past(px0, -1) - px0 - 0.25, face: Math.PI / 2 });
      o.act("pool", px1 - 0.25, zm, { ox: past(px1, 1) - px1 + 0.25, face: -Math.PI / 2 });
    }
    // jukebox flat against the left wall (its pink light is there whichever side the door is)
    o.box(0.04, 0.62, 0, 1.55, 1.25, 2.1, "#b83a78", { glow: true });
    o.box(0.62, 0.66, 0.95, 1.35, 1.33, 2.02, "#ffe090", { glow: true, solid: false });
    for (let z = 1.4; z < 1.98; z += 0.1) o.box(0.62, 0.65, 0.2, 0.75, z, z + 0.05, "#c9a14a", nb);
    const bw = Math.min(1.1, w / 2 - 0.5);
    signQuad(o, w / 2 - bw, w / 2 + bw, 2.66, 3.04, d - 0.035, ["COLD BEER"], { bg: "#1c2026", fg: "#56d6e0", big: 22 });
    { // dartboard, on the wall the pool table isn't against
      const right = px0 === 1.15, x = right ? w - 0.022 : 0.022, dir = right ? -1 : 1, y = 1.73, off = (k) => x + dir * k * 0.006;
      const z = Math.min(d - 1.2, Math.max(2.4, d * 0.4), d > 8 && dx > 1.5 ? Math.min(d - 4.2, 5.2) - 0.6 : 99);
      o.box(right ? w - 0.02 : 0, right ? w : 0.02, y - 0.36, y + 0.36, z - 0.36, z + 0.36, "#6a4a32", { tex: "wooddark", solid: false });
      disc(o, off(1), y, z, 0.26, "#141414", dir, 20);
      for (let k = 0; k < 20; k++) {
        const a = (k - 0.5) * Math.PI / 10, b = a + Math.PI / 10, odd = k % 2;
        disc(o, off(2), y, z, 0.19, odd ? "#e8d8b0" : "#242424", dir, 1, 0, a, b);
        disc(o, off(3), y, z, 0.215, odd ? "#2f7a44" : "#c23b2a", dir, 1, 0.19, a, b);
        disc(o, off(3), y, z, 0.125, odd ? "#2f7a44" : "#c23b2a", dir, 1, 0.105, a, b);
      }
      disc(o, off(4), y, z, 0.036, "#2f7a44", dir, 10); disc(o, off(5), y, z, 0.016, "#c23b2a", dir, 8);
    }
    if (d > 8 && dx > 1.5) tvSet(o, 0.02, 0.14, 2.0, 2.65, Math.min(d - 4.2, 5.2), Math.min(d - 3.1, 6.3), "+x", true);
    o.fan(w / 2, betweenLamps(Math.max(2.5, d / 2 - 1)));
    o.spots.worker = [Math.min(cx1 - 0.3, Math.max(1.0, w / 2)), zc1 + 0.62, Math.PI];
  },

  // NEW: Keys Gun & Tackle — steel racks, pistols/shotguns on pegboard, Kevlar vests, ammo cases
  gunshop(o) {
    const { w, d, R } = o, dx = o.door ?? w / 2;
    const zc0 = d - 2.4, zc1 = d - 1.65, cx1 = w - 1.25, nb = { solid: false };
    counter(o, 0.8, cx1, zc0, zc1, "#2a2e34", "#3c3630");
    gate(o, cx1, zc1);
    // open gun cases along the counter (frame, red felt, handguns), broken for the register
    const rx = Math.max(1.35, Math.min(cx1 - 0.6, dx + 0.6));
    for (const [a, b] of [[0.85, rx - 0.4], [rx + 0.65, cx1 - 0.05]]) {
      if (b - a < 0.5) continue;
      o.box(a, b, 1.05, 1.07, zc0 + 0.04, zc1 - 0.04, "#6a1c20", { tex: "fabric", solid: false });
      for (let x = a + 0.15; x < b - 0.35; x += 0.46) { o.box(x, x + 0.24, 1.07, 1.105, zc0 + 0.2, zc0 + 0.27, "#1c1e22", nb); o.box(x + 0.01, x + 0.09, 1.07, 1.1, zc0 + 0.27, zc0 + 0.42, "#3a2a1c", nb); }
      frame(o, a, b, 1.07, 1.3, zc0 + 0.04, zc1 - 0.04, "#8a8e94");
    }
    register(o, rx, (zc0 + zc1) / 2);
    // Back pegboard gun wall lined with rifles & shotguns
    o.box(0.6, w - 0.6, 0.9, 2.7, d - 0.14, d - 0.05, "#8a867e", { tex: "peg", uvs: 2, solid: false });
    for (let x = 1.0; x < w - 1.2; x += 0.95) {
      for (const y of [1.35, 1.85, 2.32]) {
        o.box(x, x + 0.72, y, y + 0.06, d - 0.22, d - 0.14, "#24262a", { solid: false, zf: false });
        o.box(x + 0.04, x + 0.26, y - 0.06, y + 0.04, d - 0.23, d - 0.14, "#5a3a22", { solid: false, zf: false });
      }
    }
    // Kevlar vests hung on open racks along the left wall, ammo crates on the right wall
    for (let z = 3.2; z < zc0 - 2.2; z += 1.6) {
      o.box(0.05, 0.6, 0, 1.85, z, z + 1.1, "#000", { skip: true });
      for (const zz of [z, z + 1.06]) o.box(0.3, 0.34, 0, 1.82, zz, zz + 0.04, "#4a4e56", { tex: "steel", solid: false });
      o.box(0.3, 0.34, 1.82, 1.86, z, z + 1.1, "#4a4e56", { tex: "steel", solid: false });
      o.box(0.08, 0.58, 0.28, 0.34, z + 0.04, z + 1.06, "#343a40", { tex: "steel", solid: false });
      for (const q of [0.14, 0.62]) o.box(0.14, 0.52, 0.34, 0.56, z + q, z + q + 0.34, "#4c5438", { tex: "crate", solid: false });
      o.box(0.26, 0.4, 0.95, 1.55, z + 0.2, z + 0.9, "#24303c", { tex: "fabric", solid: false });
      o.box(0.4, 0.42, 1.0, 1.32, z + 0.28, z + 0.82, "#34485c", { tex: "fabric", solid: false });
      for (const q of [0.22, 0.72]) o.box(0.28, 0.38, 1.55, 1.82, z + q, z + q + 0.16, "#24303c", nb);
      o.act("shelf", 0.75, z + 0.55, { ox: 0.65, face: -Math.PI / 2 });
    }
    for (let z = 3.2; z < zc0 - 2.2; z += 1.5) {
      o.box(w - 0.95, w - 0.12, 0, 0.95, z, z + 1.1, "#4c5438", { tex: "crate" });
      o.box(w - 0.85, w - 0.2, 0.95, 1.45, z + 0.15, z + 0.95, "#b88a34", { tex: "pack", fit: true, solid: false });
    }
    const sw = Math.min(1.7, w / 2 - 0.6);
    signQuad(o, w / 2 - sw, w / 2 + sw, 2.74, 3.29, d - 0.035, ["KEYS GUN & TACKLE", "AMMO · KEVLAR · SHOTGUNS · CASH ONLY"], { bg: "#1c1a16", fg: "#f29a34", big: 14, small: 8 });
    o.spots.worker = [Math.min(cx1 - 0.3, w / 2), zc1 + 0.62, Math.PI];
  },

  // NEW: Club Velvet — glowing dancefloor, DJ booth, neon columns, VIP booths, bottle bar
  club(o) {
    const { w, d, H } = o, dx = o.door ?? w / 2;
    const zc0 = d - 2.4, zc1 = d - 1.6;
    // Glowing neon dance floor center pad
    const fx0 = Math.max(1.8, w * 0.25), fx1 = Math.min(w - 1.8, w * 0.75), fz0 = 3.4, fz1 = Math.min(zc0 - 1.4, d * 0.62);
    if (fx1 - fx0 > 2.5 && fz1 - fz0 > 2.5) {
      for (let gx = fx0; gx < fx1 - 0.5; gx += 1.2) for (let gz = fz0; gz < fz1 - 0.5; gz += 1.2) {
        const alt = ((Math.floor(gx) + Math.floor(gz)) % 2) === 0;
        o.quad([gx, 0.015, gz], [Math.min(fx1, gx + 1.12), 0.015, gz], [Math.min(fx1, gx + 1.12), 0.015, Math.min(fz1, gz + 1.12)], [gx, 0.015, Math.min(fz1, gz + 1.12)], o.C(alt ? "#4e1458" : "#103a4e"), { glow: true });
      }
      // Twin subwoofers
      o.box(0.4, 1.1, 0, 1.9, zc1 + 0.5, d - 0.2, "#16161c");
      o.box(w - 1.1, w - 0.4, 0, 1.9, zc1 + 0.5, d - 0.2, "#16161c");
    }
    // Long glowing club bar along back-right
    const bx0 = Math.min(w * 0.36, Math.max(3.8, w * 0.28));
    // Elevated DJ booth at back-left, clear of the bar's end: two decks and a mixer on the console
    const jx = Math.min(3.4, bx0 - 1.2);
    if (jx >= 2.2) {
      const nb = { solid: false }, c = (0.7 + jx - 0.2) / 2;
      o.box(0.5, jx, 0, 0.55, zc0 - 0.8, zc1 + 0.5, "#1c1626");
      o.box(0.7, jx - 0.2, 0.55, 1.48, zc0 - 0.5, zc0 + 0.2, "#241c32");
      o.box(0.8, jx - 0.3, 1.32, 1.44, zc0 - 0.52, zc0 - 0.48, "#ff34a4", { glow: true, solid: false });
      for (const x of [c - 0.72, c + 0.2]) if (x > 0.72 && x + 0.52 < jx - 0.22) {
        o.box(x, x + 0.52, 1.48, 1.54, zc0 - 0.42, zc0 + 0.12, "#8a8e94", { tex: "steel", solid: false });
        o.box(x + 0.07, x + 0.45, 1.54, 1.56, zc0 - 0.34, zc0 + 0.04, "#101014", nb); o.box(x + 0.21, x + 0.31, 1.56, 1.567, zc0 - 0.2, zc0 - 0.1, "#ff34a4", { glow: true, solid: false });
      }
      o.box(c - 0.16, c + 0.16, 1.48, 1.58, zc0 - 0.38, zc0 + 0.08, "#18181c", nb);
      for (let k = 0; k < 4; k++) o.box(c - 0.12 + k * 0.07, c - 0.08 + k * 0.07, 1.58, 1.6, zc0 - 0.28, zc0 - 0.24, k % 2 ? "#38e8ff" : "#4eff88", { glow: true, solid: false });
    }
    counter(o, bx0, w - 0.8, zc0, zc1, "#1e162a", "#321840");
    register(o, (bx0 + w - 0.8) / 2 + 0.9, (zc0 + zc1) / 2);
    // back bar: lit shelves of bottles
    for (const y of [1.2, 1.66, 2.12]) {
      o.box(bx0, w - 1.2, y, y + 0.04, d - 0.34, d - 0.02, "#38e8ff", { glow: true, solid: false });
      for (let x = bx0 + 0.12; x < w - 1.35; x += 0.24) o.box(x, x + 0.09, y + 0.04, y + 0.26 + o.R() * 0.12, d - 0.24, d - 0.12, ["#3f7a4a", "#8a5a2a", "#c9a14a", "#6a2a6a", "#d8d8d0"][(o.R() * 5) | 0], { solid: false, glow: o.R() < 0.4, zf: false });
    }
    o.box(bx0, w - 0.8, 0.94, 1.0, zc0 - 0.04, zc0, "#38e8ff", { glow: true, solid: false });
    stools(o, bx0 + 0.6, w - 1.2, zc0 - 0.72, "#a82468", "drink");
    // VIP velvet booths on right wall
    for (let z = 3.6; w >= 7 && z < zc0 - 2.0; z += 2.6) {
      sofa(o, w - 2.4, z, 2.0, "#6e1a4a", true, "drink");
      table4(o, w - 2.1, w - 0.7, z - 0.95, z - 0.4, 0.68, "#262030", "#c8a040", "steel");
    }
    // Glowing neon wall pillars
    for (const px of [0.15, w - 0.35]) for (let z = 3.5; z < d - 2.5; z += 4.2) {
      o.box(px, px + 0.2, 0, H, z, z + 0.2, px < 1 ? "#ff2ea8" : "#2ce8ff", { glow: true, solid: false });
    }
    const sw = Math.min(1.6, w / 2 - 0.6);
    signQuad(o, w / 2 - sw, w / 2 + sw, H - 1.1, H - 0.45, d - 0.035, ["CLUB VELVET", "VELA KEYS"], { bg: "#140a1e", fg: "#ff38a4", big: 17, small: 10 });
    o.spots.worker = [(bx0 + w - 0.8) / 2, Math.min(d - 0.5, zc1 + 0.52), Math.PI];
  },

  // NEW: Vela Keys PD Precinct — booking desk, evidence boards, officer desks, holding cells
  precinct(o) {
    const { w, d, H } = o, dx = o.door ?? w / 2, B = (...a) => o.box(...a), nb = { solid: false };
    // Front-center booking & dispatch desk
    const cw = Math.min(5.0, w * 0.45), cx0 = Math.max(1.2, dx - cw / 2), mid = cx0 + cw / 2;
    counter(o, cx0, cx0 + cw, 4.2, 5.0, "#243044", "#364458");
    B(cx0 + 0.4, cx0 + 1.1, 1.05, 1.45, 4.4, 4.75, "#1a1e24", nb);
    B(cx0 + 0.45, cx0 + 1.05, 1.12, 1.4, 4.38, 4.4, "#58c896", { glow: true, solid: false });
    // the station's name hangs over the desk on two rods, readable from both sides
    const sw = Math.min(3.8, cw);
    signQuad(o, mid - sw / 2, mid + sw / 2, 2.55, 3.15, 4.6, ["VELA KEYS POLICE DEPT", "SERVING THE KEYS SINCE 1962"], { bg: "#14243e", fg: "#72b4ff", border: "#72b4ff", big: 13, small: 8 }, true);
    for (const x of [mid - sw / 2 + 0.1, mid + sw / 2 - 0.14]) B(x, x + 0.04, 3.15, H, 4.586, 4.626, "#383e46", nb);
    // Officer desks down both walls, each with a screen and a case file
    for (let z = 6.6; z < d - 5.3; z += 2.6) {
      for (const x of w > 8 ? [0.8, w - 2.6] : [0.8]) {
        table4(o, x, x + 1.8, z, z + 1.1, 0.76, "#787c82", "#343840", "steel");
        chair4(o, x + 0.9, z + 1.45, Math.PI, "#263246", "wait");
        B(x + 0.65, x + 1.15, 0.76, 1.12, z + 0.25, z + 0.3, "#1a1e24", nb); B(x + 0.69, x + 1.11, 0.8, 1.08, z + 0.3, z + 0.305, "#4a86c8", { glow: true, solid: false });
        B(x + 0.2, x + 0.55, 0.76, 0.79, z + 0.5, z + 0.95, "#d8c89a", nb);
      }
    }
    // Twin holding cells at the back: a block wall between them, a barred front each with its door standing open
    if (d > 8) {
      const cz = d - 2.8, off = Math.min(1.3, (w - 4) / 4), gap = Math.min(0.6, off - 0.1), doors = [w / 2 - off, w / 2 + off];
      for (const [x0, x1] of [[0.2, 2.0], [w - 2.0, w - 0.2]]) B(x0, x1, 0, H, cz, cz + 0.16, "#787c82", { tex: "concrete" });
      B(2.0, w - 2.0, H - 0.4, H, cz, cz + 0.16, "#787c82", { tex: "concrete", solid: false });
      B(w / 2 - 0.09, w / 2 + 0.09, 0, H, cz + 0.16, d - 0.02, "#787c82", { tex: "concrete" });
      for (let bx = 2.0; bx < w - 2.0; bx += 0.24) {
        if (doors.some((c) => bx + 0.05 > c - gap && bx < c + gap) || Math.abs(bx - w / 2) < 0.12) continue;
        B(bx, bx + 0.05, 0, H - 0.4, cz + 0.04, cz + 0.12, "#383e46", { tex: "steel", solid: false });
      }
      for (const [x0, x1] of [[2.0, doors[0] - gap], [doors[0] + gap, doors[1] - gap], [doors[1] + gap, w - 2.0]]) B(x0, x1, 0, H - 0.4, cz + 0.04, cz + 0.12, "#000", { skip: true });
      for (const c of doors) B(c - gap - 0.05, c - gap + 0.02, 0, H - 0.4, cz + 0.12, cz + 1.25, "#383e46", { tex: "steel", solid: false });
      B(2.0, w - 2.0, H - 0.46, H - 0.4, cz + 0.04, cz + 0.12, "#383e46", { tex: "steel", solid: false });
      // bare block inside, and the benches
      const face = (x0, z0, x1, z1) => { const L = Math.hypot(x1 - x0, z1 - z0); o.quad([x0, 0, z0], [x1, 0, z1], [x1, H, z1], [x0, H, z0], o.C("#9a9c9e"), { tex: "concrete", sub: 1.5, shade: 0.9, uv: [[0, 0], [L, 0], [L, H], [0, H]] }); };
      face(0, d - 0.026, w, d - 0.026); face(0.026, cz + 0.16, 0.026, d); face(w - 0.026, cz + 0.16, w - 0.026, d);
      B(1.0, 3.2, 0, 0.45, d - 0.8, d - 0.2, "#787c82", { tex: "steel" });
      B(w - 3.2, w - 1.0, 0, 0.45, d - 0.8, d - 0.2, "#787c82", { tex: "steel" });
      // filing cabinets and evidence lockers against the cell-block front
      for (let x = 0.25; x < 1.8; x += 0.58) for (const [x0, col, tall] of [[x, "#8a9098", 1.35], [w - x - 0.55, "#4a5a6a", 1.9]]) {
        B(x0, x0 + 0.55, 0, tall, cz - 0.55, cz - 0.02, col, { tex: "steel" });
        for (let y = 0.35; y < tall - 0.1; y += 0.42) B(x0 + 0.18, x0 + 0.37, y, y + 0.04, cz - 0.575, cz - 0.55, "#1a1e24", nb);
      }
    }
    // the lobby: waiting benches either side of the aisle, the department seal on the floor, water cooler and flag
    const seal = (r, y, col) => o.quad([w / 2 - r, y, 7.4], [w / 2, y, 7.4 - r], [w / 2 + r, y, 7.4], [w / 2, y, 7.4 + r], o.C(col));
    if (w > 10 && d > 12) { seal(1.5, 0.015, "#243a5c"); seal(1.0, 0.022, "#b89a4a"); seal(0.72, 0.029, "#243a5c"); }
    if (w > 16) for (let z = 9.4; z < Math.min(d - 6, 13); z += 2.6) for (const x of [w / 2 - 4.4, w / 2 + 1.4]) sofa(o, x, z, 3, "#364458", true, "wait");
    B(0.25, 0.75, 0, 1.0, 1.9, 2.4, "#dfe8f0"); B(0.3, 0.7, 1.0, 1.42, 1.95, 2.35, "#8ac0e0", nb);
    B(cx0 - 0.55, cx0 - 0.2, 0, 0.06, 4.45, 4.8, "#c9a14a", nb); B(cx0 - 0.39, cx0 - 0.36, 0.06, 2.3, 4.6, 4.63, "#c9a14a", nb);
    B(cx0 - 0.86, cx0 - 0.39, 1.65, 2.25, 4.6, 4.63, "#2a4a8a", nb); B(cx0 - 0.86, cx0 - 0.39, 1.83, 1.95, 4.59, 4.6, "#e8e4da", nb);
    // Waiting sofa, facing the screen hung in front of it
    sofa(o, w - 3.2, 4.6, 2.4, "#24364e", true, "watch");
    tvSet(o, w - 2.55, w - 1.45, 1.96, 2.6, 1.3, 1.42, "+z", true);
    B(w - 2.02, w - 1.98, 2.6, H, 1.34, 1.38, "#383e46", nb);
    // the wanted board on the left wall: cork, mug shots, the case it's all about
    B(0.002, 0.024, 1.12, 2.55, 3.2, 5.8, "#8a6a44", nb);
    o.plaque("l", 4.5, 2.3, 0.42, 2.08, o.board(["MOST WANTED", "OTTOLINE INQUIRY · PORT SALT"], { bg: "#b48a58", fg: "#1a1410", border: "#4a321e", big: 15, small: 9 }));
    for (let k = 0; k < 4; k++) {
      const z = 3.38 + k * 0.6, y = 1.28 + (k % 2) * 0.08;
      B(0.024, 0.034, y, y + 0.66, z, z + 0.46, "#e8e2d0", nb);
      B(0.034, 0.038, y + 0.34, y + 0.56, z + 0.15, z + 0.31, "#5a4a40", nb); B(0.034, 0.038, y + 0.18, y + 0.33, z + 0.07, z + 0.39, "#3a3a44", nb);
    }
    o.spots.worker = [mid, 5.55, Math.PI];
  },

  // Multi-Room Marlowe General Hospital: ER Lobby + Triage + Double-Door ER Hallways + Nurses Station + Exam Rooms + Pharmacy + Trauma Bay + ICU Ward
  hospital(o) {
    const { w, d, H } = o, dx = o.door ?? w / 2;
    const B = (x0, x1, y0, y1, z0, z1, c, opt) => o.box(x0, x1, y0, y1, z0, z1, c, opt);
    const nb = { solid: false };

    // Fallback for any small clinic footprint (< 16m x 14m)
    if (w < 16 || d < 18) {
      const zc0 = d - 2.4, zc1 = d - 1.65;
      counter(o, Math.max(1.2, dx - 2.4), Math.min(w - 1.2, dx + 2.4), zc0, zc1, "#dce6e8", "#5a8890");
      register(o, dx, (zc0 + zc1) / 2);
      for (let z = 2.6; z < Math.min(zc0 - 1.8, 7.2); z += 1.4) chair4(o, 0.9, z, Math.PI / 2, "#3a7a84", "watch");
      o.spots.worker = [dx, Math.min(d - 0.5, zc1 + 0.55), Math.PI];
      return;
    }

    const wallCol = "#d4e2e4", trimCol = "#3a7882", frameCol = "#4c5a62", doorCol = "#b8ced2";
    const tW = 0.22; // partition wall thickness

    // Helper: horizontal partition wall along z from x0..x1 with framed doorway gaps [[gx0, gx1], ...]
    const wallX = (x0, x1, z, gaps = [], doubleDoors = false) => {
      let cur = x0;
      const sorted = gaps.slice().sort((a, b) => a[0] - b[0]);
      for (const [gx0, gx1] of sorted) {
        if (gx0 > cur + 0.05) {
          B(cur, gx0, 0, H, z - tW / 2, z + tW / 2, wallCol, { tex: "hospitaltile" });
          B(cur, gx0, 0.92, 1.04, z - tW / 2 - 0.02, z + tW / 2 + 0.02, trimCol, nb);
        }
        // doorway header + brushed steel jambs
        B(gx0, gx1, 2.38, H, z - tW / 2, z + tW / 2, wallCol, { tex: "hospitaltile" });
        B(gx0 - 0.06, gx0 + 0.06, 0, 2.42, z - tW / 2 - 0.04, z + tW / 2 + 0.04, frameCol);
        B(gx1 - 0.06, gx1 + 0.06, 0, 2.42, z - tW / 2 - 0.04, z + tW / 2 + 0.04, frameCol);
        B(gx0 - 0.06, gx1 + 0.06, 2.34, 2.46, z - tW / 2 - 0.04, z + tW / 2 + 0.04, frameCol, nb);
        // propped-open swinging double ER doors (visual only, walkway completely clear!)
        if (doubleDoors) {
          B(gx0 + 0.06, gx0 + 0.14, 0.04, 2.32, z + 0.05, z + 1.05, doorCol, nb);
          B(gx0 + 0.05, gx0 + 0.15, 1.25, 1.85, z + 0.35, z + 0.85, "#8ec4d4", nb);
          B(gx1 - 0.14, gx1 - 0.06, 0.04, 2.32, z + 0.05, z + 1.05, doorCol, nb);
          B(gx1 - 0.15, gx1 - 0.05, 1.25, 1.85, z + 0.35, z + 0.85, "#8ec4d4", nb);
        }
        cur = gx1;
      }
      if (x1 > cur + 0.05) {
        B(cur, x1, 0, H, z - tW / 2, z + tW / 2, wallCol, { tex: "hospitaltile" });
        B(cur, x1, 0.92, 1.04, z - tW / 2 - 0.02, z + tW / 2 + 0.02, trimCol, nb);
      }
    };

    // Helper: vertical partition wall along x from z0..z1 with framed doorway gaps [[gz0, gz1], ...]
    const wallZ = (x, z0, z1, gaps = []) => {
      let cur = z0;
      const sorted = gaps.slice().sort((a, b) => a[0] - b[0]);
      for (const [gz0, gz1] of sorted) {
        if (gz0 > cur + 0.05) {
          B(x - tW / 2, x + tW / 2, 0, H, cur, gz0, wallCol, { tex: "hospitaltile" });
          B(x - tW / 2 - 0.02, x + tW / 2 + 0.02, 0.92, 1.04, cur, gz0, trimCol, nb);
        }
        B(x - tW / 2, x + tW / 2, 2.38, H, gz0, gz1, wallCol, { tex: "hospitaltile" });
        B(x - tW / 2 - 0.04, x + tW / 2 + 0.04, 0, 2.42, gz0 - 0.06, gz0 + 0.06, frameCol);
        B(x - tW / 2 - 0.04, x + tW / 2 + 0.04, 0, 2.42, gz1 - 0.06, gz1 + 0.06, frameCol);
        B(x - tW / 2 - 0.04, x + tW / 2 + 0.04, 2.34, 2.46, gz0 - 0.06, gz1 + 0.06, frameCol, nb);
        cur = gz1;
      }
      if (z1 > cur + 0.05) {
        B(x - tW / 2, x + tW / 2, 0, H, cur, z1, wallCol, { tex: "hospitaltile" });
        B(x - tW / 2 - 0.02, x + tW / 2 + 0.02, 0.92, 1.04, cur, z1, trimCol, nb);
      }
    };

    // Helper: hospital bed/gurney + IV pole + glowing EKG monitor
    const medBed = (bx, bz, horizontal = true) => {
      if (horizontal) {
        table4(o, bx - 1.05, bx + 1.05, bz - 0.52, bz + 0.52, 0.72, "#e8ecee", "#889298", "fabric");
        B(bx - 0.98, bx - 0.52, 0.72, 0.86, bz - 0.42, bz + 0.42, "#ffffff", nb); // pillow
        B(bx - 0.45, bx + 0.98, 0.72, 0.78, bz - 0.48, bz + 0.48, "#8ab8c2", { tex: "fabric", solid: false }); // blanket
        // IV stand & glowing green EKG monitor
        B(bx - 1.15, bx - 1.08, 0, 1.95, bz - 0.72, bz - 0.65, "#9ea6ac", nb);
        B(bx - 1.24, bx - 0.98, 1.25, 1.62, bz - 0.82, bz - 0.54, "#242c30", nb);
        B(bx - 1.25, bx - 0.99, 1.32, 1.56, bz - 0.53, bz - 0.51, "#46f092", { glow: true, solid: false });
      } else {
        table4(o, bx - 0.52, bx + 0.52, bz - 1.05, bz + 1.05, 0.72, "#e8ecee", "#889298", "fabric");
        B(bx - 0.42, bx + 0.42, 0.72, 0.86, bz + 0.55, bz + 0.98, "#ffffff", nb);
        B(bx - 0.48, bx + 0.48, 0.72, 0.78, bz - 0.98, bz + 0.48, "#8ab8c2", { tex: "fabric", solid: false });
        B(bx + 0.65, bx + 0.72, 0, 1.95, bz + 0.75, bz + 0.82, "#9ea6ac", nb);
        B(bx + 0.52, bx + 0.85, 1.25, 1.62, bz + 0.62, bz + 0.92, "#242c30", nb);
        B(bx + 0.50, bx + 0.52, 1.32, 1.56, bz + 0.68, bz + 0.86, "#46f092", { glow: true, solid: false });
      }
    };

    // Room coordinates scaled cleanly to the hospital footprint (28m x 22m)
    const zLobby = Math.min(7.8, d * 0.36);
    const xLeft = Math.min(8.6, w * 0.31);
    const xRight = w - xLeft;
    const zHallS = zLobby + 3.0;
    const zMid = zHallS + (d - zHallS) * 0.5;
    const zICU = zMid;   // one wall line across the back: the ward doors and the ICU front meet

    /* ==================== 1. ER LOBBY & WAITING ROOM (z = 0..zLobby) ==================== */
    // Central Triage & Admissions Desk facing the entrance
    const tc0 = Math.max(xLeft + 1.8, dx - 3.2), tc1 = Math.min(xRight - 1.8, dx + 3.2);
    const tz0 = zLobby - 2.6, tz1 = zLobby - 1.8;
    counter(o, tc0, tc1, tz0, tz1, "#dce6e8", "#3a7882");
    register(o, dx, (tz0 + tz1) / 2);
    // Triage reception monitor + red cross emblem on desk front
    B(dx - 1.4, dx - 0.95, 1.0, 1.38, tz0 + 0.15, tz0 + 0.25, "#222830", nb);
    B(dx - 1.36, dx - 0.99, 1.05, 1.34, tz0 + 0.13, tz0 + 0.15, "#5ce0f0", { glow: true, solid: false });
    B(dx - 0.22, dx + 0.22, 0.42, 0.72, tz0 - 0.02, tz0, "#c82626", nb);
    B(dx - 0.08, dx + 0.08, 0.30, 0.84, tz0 - 0.02, tz0, "#c82626", nb);

    // West Waiting Lounge (chairs + TV + coffee table + water cooler)
    for (let z = 1.9; z < zLobby - 1.4; z += 1.35) chair4(o, 1.1, z, Math.PI / 2, "#3a7a84", "watch");
    for (let x = 3.2; x < xLeft - 1.4; x += 1.35) chair4(o, x, 1.2, 0, "#3a7a84", "wait");
    table4(o, 3.6, 5.2, 3.4, 4.4, 0.48, "#d4dce0", "#4a5a62");
    tvSet(o, 0.02, 0.14, 1.95, 2.55, 3.2, 4.4, "+x", true);
    // Water cooler & hospital vending machine on west-front corner
    B(0.2, 0.75, 0, 1.0, zLobby - 1.0, zLobby - 0.45, "#e6ecee");
    B(0.28, 0.67, 1.0, 1.45, zLobby - 0.92, zLobby - 0.53, "#78d2f0", { glow: true, solid: false });

    // East Waiting & Ambulance Check-In (chairs + vending machine + wheelchair alcove)
    for (let z = 1.9; z < zLobby - 1.4; z += 1.35) chair4(o, w - 1.1, z, -Math.PI / 2, "#3a7a84", "wait");
    B(w - 1.1, w - 0.2, 0, 2.05, zLobby - 1.2, zLobby - 0.3, "#2c4654");
    B(w - 1.12, w - 1.08, 0.55, 1.75, zLobby - 1.1, zLobby - 0.4, "#88e6f4", { glow: true, solid: false });

    /* ==================== 2. LOBBY → ER CORRIDOR PARTITION WALL (z = zLobby) ==================== */
    const dL0 = Math.max(2.6, xLeft - 2.6), dL1 = dL0 + 2.2;
    const dR1 = Math.min(w - 2.6, xRight + 2.6), dR0 = dR1 - 2.2;
    wallX(0, w, zLobby, [[dL0, dL1], [dR0, dR1]], true);
    // the hospital's name over the triage desk, on the lobby side of this wall
    const hw = Math.min(5.0, dR0 - dL1 - 0.6) / 2;
    signQuad(o, w / 2 - hw, w / 2 + hw, 2.52, 3.3, zLobby - tW / 2 - 0.012, ["MARLOWE GENERAL HOSPITAL", "EMERGENCY · TRIAGE & TRAUMA"], { bg: "#e8ecee", fg: "#b82424", border: "#b82424", big: 15, small: 9 });
    // Glowing red ER transom signs above BOTH swinging double-door entries
    B(dL0 + 0.15, dL1 - 0.15, 2.54, 2.86, zLobby - 0.18, zLobby - 0.12, "#b82222", { glow: true, solid: false });
    B(dR0 + 0.15, dR1 - 0.15, 2.54, 2.86, zLobby - 0.18, zLobby - 0.12, "#b82222", { glow: true, solid: false });

    /* ==================== 3. CENTRAL ER HALLWAY & NURSES STATION ==================== */
    // Turquoise wayfinding floor stripe running down the central ER hallway
    o.quad([xLeft + 0.8, 0.015, zLobby + 0.4], [xRight - 0.8, 0.015, zLobby + 0.4], [xRight - 0.8, 0.015, zLobby + 1.1], [xLeft + 0.8, 0.015, zLobby + 1.1], o.C("#5ca8b4"));
    o.quad([w / 2 - 0.45, 0.015, zLobby + 1.1], [w / 2 + 0.45, 0.015, zLobby + 1.1], [w / 2 + 0.45, 0.015, zICU - 0.3], [w / 2 - 0.45, 0.015, zICU - 0.3], o.C("#5ca8b4"));
    // Central Nurses' Station Island
    const nsX0 = w / 2 - 2.2, nsX1 = w / 2 + 2.2, nsZ0 = zLobby + 3.2, nsZ1 = zLobby + 4.1;
    counter(o, nsX0, nsX1, nsZ0, nsZ1, "#dce6e8", "#2d6470");
    B(w / 2 - 1.3, w / 2 - 0.85, 1.0, 1.36, nsZ0 + 0.25, nsZ0 + 0.35, "#222830", nb);
    B(w / 2 - 1.26, w / 2 - 0.89, 1.05, 1.32, nsZ0 + 0.23, nsZ0 + 0.25, "#46f092", { glow: true, solid: false });
    // Rolling red crash cart in the corridor, on casters
    const casters = (x0, x1, z0, z1) => { for (const x of [x0 + 0.03, x1 - 0.11]) for (const z of [z0 + 0.03, z1 - 0.11]) B(x, x + 0.08, 0, 0.1, z, z + 0.08, "#1c1c20", nb); };
    casters(xLeft + 0.3, xLeft + 1.1, zHallS + 0.2, zHallS + 0.9);
    B(xLeft + 0.3, xLeft + 1.1, 0.1, 0.95, zHallS + 0.2, zHallS + 0.9, "#c4302a");
    B(xLeft + 0.35, xLeft + 1.05, 0.95, 1.18, zHallS + 0.28, zHallS + 0.82, "#e8ecee", nb);

    /* ==================== 4. WEST WING: EXAM ROOM 1 & PATIENT WARD ==================== */
    wallX(0, xLeft, zHallS, []);
    wallX(0, xLeft, zMid, []);
    wallZ(xLeft, zHallS, d, [[zHallS + 1.8, zHallS + 3.4], [zMid + 1.8, zMid + 3.4]]);

    // Exam Room 1 (x = 0..xLeft, z = zHallS..zMid)
    medBed(2.6, zHallS + 2.6, true);
    // Illuminated X-Ray lightbox on north wall of Exam Room 1
    B(4.6, 6.2, 1.35, 2.05, zHallS + 0.14, zHallS + 0.22, "#d8f6ff", { glow: true, solid: false });
    B(4.55, 6.25, 1.3, 1.35, zHallS + 0.12, zHallS + 0.24, "#3a444a", nb);
    // Stainless exam counter & sink
    counter(o, 0.2, 3.6, zMid - 1.0, zMid - 0.25, "#cfd8dc", "#5a727a");

    // Patient Ward / Exam Room 2 (x = 0..xLeft, z = zMid..d)
    medBed(2.6, zMid + 2.8, true);
    chair4(o, 5.4, zMid + 2.8, -Math.PI / 2, "#3a7a84", "wait");
    // Privacy curtain inside Patient Ward, on a track hung from the ceiling
    B(0.2, 4.4, 0.45, 2.35, zMid + 1.2, zMid + 1.26, "#a8ccd0", { tex: "fabric", solid: false });
    B(0.02, 4.45, 2.35, 2.4, zMid + 1.21, zMid + 1.25, "#9ea6ac", nb);
    for (const x of [0.5, 2.3, 4.38]) B(x, x + 0.03, 2.4, H, zMid + 1.215, zMid + 1.245, "#9ea6ac", nb);
    counter(o, 0.2, 2.8, d - 0.95, d - 0.2, "#dce6e8", "#5a8890");

    /* ==================== 5. EAST WING: PHARMACY & TRAUMA BAY ==================== */
    wallX(xRight, w, zHallS, []);
    wallX(xRight, w, zMid, []);
    wallZ(xRight, zHallS, d, [[zHallS + 1.8, zHallS + 3.4], [zMid + 1.6, zMid + 3.6]]);

    // Hospital Pharmacy & Med Supply (x = xRight..w, z = zHallS..zMid)
    counter(o, xRight + 1.2, w - 1.2, zHallS + 1.2, zHallS + 1.95, "#d8e4e6", "#3a7882");
    // Stainless medication shelving & narcotics locker
    B(w - 0.95, w - 0.2, 0, 2.25, zHallS + 2.4, zMid - 0.4, "#9aa6ae", { tex: "steel" });
    // Glowing cyan Blood Bank Refrigerator
    B(xRight + 1.4, xRight + 2.6, 0, 2.1, zMid - 1.05, zMid - 0.25, "#dce4e8");
    B(xRight + 1.48, xRight + 2.52, 0.55, 1.95, zMid - 1.08, zMid - 1.04, "#54d8f2", { glow: true, solid: false });

    // Trauma Bay / Operating Prep (x = xRight..w, z = zMid..d)
    const tbX = (xRight + w) / 2, tbZ = (zMid + d) / 2;
    medBed(tbX, tbZ, true);
    // Overhead surgical lamp ring above Trauma Bay gurney
    B(tbX - 0.08, tbX + 0.08, 2.45, H, tbZ - 0.08, tbZ + 0.08, "#8c969c", nb);
    B(tbX - 0.72, tbX + 0.72, 2.38, 2.48, tbZ - 0.72, tbZ + 0.72, "#f0fcff", { glow: true, solid: false });
    // Red trauma crash cart & scrub sink
    casters(w - 1.15, w - 0.3, zMid + 0.5, zMid + 1.3);
    B(w - 1.15, w - 0.3, 0.1, 0.95, zMid + 0.5, zMid + 1.3, "#c4302a");
    counter(o, xRight + 1.2, w - 1.2, d - 0.95, d - 0.2, "#cfd8dc", "#4e6870");

    /* ==================== 6. REAR ICU / RECOVERY WARD (x = xLeft..xRight, z = zICU..d) ==================== */
    wallX(xLeft, xRight, zICU, [[w / 2 - 1.4, w / 2 + 1.4]], true);
    B(w / 2 - 1.2, w / 2 + 1.2, 2.54, 2.86, zICU - 0.18, zICU - 0.12, "#2e9a72", { glow: true, solid: false });
    // Two curtained ICU beds flanking the rear ward
    const icuZ = Math.min(zICU + 3.2, d - 1.2);
    medBed(xLeft + 2.2, icuZ, false);
    medBed(xRight - 2.2, icuZ, false);
    // Privacy curtain divider between ICU beds, and its ceiling track
    B(w / 2 - 0.04, w / 2 + 0.04, 0.45, 2.35, zICU + 1.6, d - 0.4, "#a8ccd0", { tex: "fabric", solid: false });
    B(w / 2 - 0.02, w / 2 + 0.02, 2.35, 2.4, zICU + 1.5, d - 0.02, "#9ea6ac", nb);
    for (const z of [zICU + 1.65, (zICU + d) / 2 + 0.6, d - 0.45]) B(w / 2 - 0.015, w / 2 + 0.015, 2.4, H, z, z + 0.03, "#9ea6ac", nb);

    /* ==================== 7. STAFF ASSIGNMENTS ACROSS ROOMS ==================== */
    // Primary Triage Receptionist behind Lobby desk (triggers ER Treatment shop menu + gunpoint hold-up)
    o.spots.worker = [dx, tz1 + 0.55, Math.PI];
    // Additional Clinical Staff stationed across ER Hallway, Exam Room 1, and Pharmacy
    o.spots.staff = [
      [w / 2, nsZ1 + 0.55, Math.PI, "nurse"],               // Central ER Nurses' Station Nurse
      [4.2, zHallS + 2.5, Math.PI / 2, "doctor"],           // ER Doctor inside Exam Room 1
      [(xRight + w) / 2, zHallS + 2.5, Math.PI, "tech"]     // Pharmacy & Trauma Med Tech
    ];
  },

  // NEW: Ruelas Bait & Ice — pier wooden cabin, glowing live-bait tanks, fishing rods, ice chest
  baitshop(o) {
    const { w, d, R } = o, dx = o.door ?? w / 2, nb = { solid: false };
    const zc0 = d - 2.1, zc1 = d - 1.4, cx1 = w - 1.2;
    counter(o, 0.6, cx1, zc0, zc1, "#9c7c58", "#5a422c");
    gate(o, cx1, zc1);
    register(o, Math.min(dx, cx1 - 0.6), (zc0 + zc1) / 2);
    // Glowing blue live-bait aeration tanks along left wall
    for (let z = dx < 2.1 ? 3.45 : 2.4; z + 0.8 < zc0 - 0.35; z += 1.65) {
      const len = Math.min(1.35, zc0 - 0.35 - z);   // the last tank is cut to stop short of the counter
      o.box(0.2, 1.05, 0, 0.85, z, z + len, "#5a6870", { tex: "steel" });
      o.box(0.24, 1.0, 0.85, 1.3, z + 0.06, z + len - 0.07, "#4ecce8", { glow: true, solid: false });
      frame(o, 0.2, 1.05, 0.85, 1.36, z, z + len, "#5a6870");
      for (let k = 0; k < 5; k++) { const x = 0.34 + R() * 0.55, q = z + 0.18 + R() * (len - 0.4); o.box(x, x + 0.07, 1.3, 1.31, q, q + 0.025, "#e8785a", nb); }
      o.act("shelf", 1.1, z + len / 2, { ox: 0.45, face: -Math.PI / 2 });
    }
    // Galvanized ice chest (lid, label) and, past it, the rods leaning in their rack
    const cs = w - dx < 2.2 ? 3.45 : 2.4, ce = Math.min(zc0 - 1.5, cs + 1.6), chest = ce - cs >= 0.7;
    if (chest) {
      o.box(w - 1.15, w - 0.2, 0, 0.86, cs, ce, "#b8bec4", { tex: "steel" });
      o.box(w - 1.19, w - 0.18, 0.86, 0.94, cs - 0.04, ce + 0.04, "#e8ecee", { tex: "steel", solid: false });
      const zm = (cs + ce) / 2, hw = Math.min(0.6, (ce - cs) / 2 - 0.08), x = w - 1.156;
      o.quad([x, 0.28, zm - hw], [x, 0.28, zm + hw], [x, 0.7, zm + hw], [x, 0.7, zm - hw], o.C("#ffffff"), sign(o, ["ICE $3", "BAIT ON ICE"], { bg: "#2a74c8", fg: "#ffffff", big: 16, border: "#e8f4ff" }, hw * 2 / 0.42));
    }
    const r0 = chest ? ce + 0.3 : cs, r1 = zc0 - 0.4;
    if (r1 - r0 > 0.3) {
      o.box(w - 0.42, w - 0.04, 0, 0.12, r0, r1, "#4a3a2a", { tex: "wooddark", solid: false });
      o.box(w - 0.14, w - 0.02, 1.35, 1.43, r0, r1, "#4a3a2a", { tex: "wooddark", solid: false });
      for (let z = r0 + 0.08; z < r1 - 0.05; z += 0.2) {   // butt out on the floor board, tip back against the wall
        const top = 2.1 + R() * 0.35, c = o.C(["#8a5a2a", "#2a2a2e", "#2f5d8c"][(R() * 3) | 0]);
        o.quad([w - 0.34, 0.12, z], [w - 0.34, 0.12, z + 0.03], [w - 0.06, top, z + 0.03], [w - 0.06, top, z], c, { zf: false });
        o.box(w - 0.34, w - 0.27, 0.5, 0.58, z - 0.02, z + 0.05, "#b8bec4", nb);
      }
    }
    const sw = Math.min(1.4, w / 2 - 0.5);
    signQuad(o, w / 2 - sw, w / 2 + sw, 2.3, 2.86, d - 0.035, ["RUELAS BAIT & ICE", "LIVE SHRIMP · ICE $3 · TACKLE"], { bg: "#1c3644", fg: "#7ee8d8", big: 13, small: 8 });
    o.fan(w / 2, betweenLamps(Math.max(2.2, d * 0.45)));
    o.spots.worker = [Math.min(dx, cx1 - 0.3), zc1 + 0.6, Math.PI];
  },

  laundry(o) {
    const { w, d } = o, dx = o.door ?? w / 2, zStop = d - 2.5, nb = { solid: false };
    // washers flush to the wall on a shared plinth (one floor shadow for the row), round doors facing the aisle
    for (const side of [-1, 1]) {
      if ((side < 0 ? dx : w - dx) < 1.76) continue;
      const X = (a, b) => (side < 0 ? [a, b] : [w - b, w - a]), face = side < 0 ? 0.75 : w - 0.75;
      let end = 0;
      for (let z = 2.55; z + 0.5 < zStop; z += 0.95) {
        const z1 = Math.min(z + 0.8, zStop); end = z1;
        o.box(...X(0.05, 0.75), 0.2, 0.95, z, z1, "#dcdcd8");
        const zm = (z + z1) / 2;
        disc(o, face - side * 0.007, 0.56, zm, Math.min(0.24, (z1 - z) / 2 - 0.05), "#8a8e94", -side);
        disc(o, face - side * 0.014, 0.56, zm, Math.min(0.17, (z1 - z) / 2 - 0.1), "#2a3440", -side);
        o.box(...X(0.73, 0.758), 0.84, 0.91, z + 0.08, z1 - 0.08, "#3a3e48", nb);
        o.act("stand", side < 0 ? 0.4 : w - 0.4, zm, { ox: past(face, -side) - (side < 0 ? 0.4 : w - 0.4), face: side * Math.PI / 2 });
      }
      if (end) o.box(...X(0.07, 0.72), 0, 0.2, 2.55, end, "#8a8e94", { tex: "steel" });
    }
    const tz = Math.max(4.1, Math.min(d * 0.48, zStop - 0.8));
    if (tz + 1.7 < zStop && w > 5.6) {   // narrower, and the bench would close the aisle; shallower, and it sits on the till
      o.box(dx - 0.85, dx + 0.85, 0, 0.45, tz, tz + 0.65, "#6a6a70");
      o.act("sit", dx - 0.35, tz + 0.32, { y: 0.3, seat: 0.45, face: 0, does: "wait" });
      o.act("sit", dx + 0.35, tz + 0.32, { y: 0.3, seat: 0.45, face: 0, does: "wait" });
    }
    const till = serviceCounter(o, 0.5, 0.5 + Math.max(1.6, Math.min(2.1, w - 2.4)));   // its middle clear of the washers, the way behind it at the right, even at 4 m
    if (till) gate(o, till.x1, till.z1);
    else o.spots.worker = [Math.min(w - 0.7, Math.max(0.7, w / 2)), d - 1.1, Math.PI];
    if (w - (till ? till.x1 : 2) > 1.6) {   // folding table against the back wall, a basket on it
      const a = w - 1.55, b = w - 0.35;
      o.box(a, b, 0.82, 0.88, d - 0.6, d - 0.1, "#c9a14a", { tex: "woodlight", solid: false });
      for (const x of [a + 0.04, b - 0.09]) for (const z of [d - 0.56, d - 0.19]) o.box(x, x + 0.05, 0, 0.82, z, z + 0.05, "#4a4a52", nb);
      o.box(a + 0.15, a + 0.65, 0.88, 1.1, d - 0.52, d - 0.18, "#56a0c0", { tex: "fabric", solid: false });
      o.box(a + 0.2, a + 0.6, 1.1, 1.16, d - 0.48, d - 0.22, "#e8e2d6", { tex: "fabric", solid: false });
    }
    o.plaque("l", Math.min(d - 1, Math.max(2.0, d * 0.5)), Math.min(1.6, d * 0.3), 0.55, 2.25, o.board(["WASH 75c", "DRY 25c / 10 MIN"], { bg: "#e8dec8", fg: "#2f5d8c" }));
    if (w > 5) tvSet(o, w / 2 - 0.55, w / 2 + 0.55, 2.05, 2.65, d - 0.14, d - 0.02, "-z", true);
  },

  barber(o) {
    const { w, d } = o, dx = o.door ?? w / 2, nb = { solid: false };
    let n = 0, first = null;
    for (let z = 3.2; z < d - 1.2 && n < 4; z += 2.05) {
      const x = w - 1.05;
      if (z < 3.5 && Math.abs(x - dx) < 1.2) continue;
      n++; if (first === null) first = z;
      o.act("sit", x, z + 0.28, { y: 0.3, seat: 0.52, face: Math.PI / 2, does: "wait" });
      // open chair: pedestal (the only solid part), seat, back and headrest behind the sitter, arms, footrest
      o.box(x - 0.14, x + 0.14, 0, 0.36, z + 0.15, z + 0.43, "#b8b8be", { tex: "steel" });
      o.box(x - 0.24, x + 0.24, 0, 0.05, z + 0.05, z + 0.53, "#2a2a2e", nb);
      o.box(x - 0.28, x + 0.28, 0.36, 0.5, z + 0.04, z + 0.54, "#a62e22", { tex: "fabric", solid: false });
      o.box(x - 0.34, x - 0.22, 0.5, 1.14, z + 0.07, z + 0.51, "#a62e22", { tex: "fabric", solid: false });
      o.box(x - 0.33, x - 0.25, 1.18, 1.34, z + 0.18, z + 0.4, "#2a2a2e", nb); o.box(x - 0.3, x - 0.28, 1.14, 1.18, z + 0.27, z + 0.31, "#b8b8be", nb);
      for (const q of [z, z + 0.53]) { o.box(x - 0.24, x + 0.22, 0.66, 0.72, q, q + 0.05, "#2a2a2e", nb); o.box(x + 0.12, x + 0.17, 0.44, 0.66, q + 0.01, q + 0.04, "#b8b8be", nb); }
      o.box(x + 0.28, x + 0.44, 0.14, 0.2, z + 0.12, z + 0.46, "#b8b8be", { tex: "steel", solid: false });
      // framed mirror and the station shelf with its bottles
      o.box(w - 0.06, w - 0.02, 0.98, 2.14, z - 0.2, z + 0.8, "#4a2e1c", { tex: "wooddark", solid: false });
      o.box(w - 0.07, w - 0.06, 1.05, 2.07, z - 0.13, z + 0.73, "#6c8494", nb);
      o.box(w - 0.075, w - 0.07, 1.12, 2.0, z + 0.42, z + 0.52, "#a8bcc8", nb);
      o.box(w - 0.3, w - 0.02, 0.86, 0.9, z - 0.24, z + 0.84, "#d8d0c0", nb);
      for (let k = 0; k < 4; k++) o.box(w - 0.22, w - 0.15, 0.9, 1.0 + (k % 3) * 0.05, z - 0.1 + k * 0.13, z - 0.04 + k * 0.13, ["#56a0c0", "#3f7a4a", "#e0b040", "#e8e2d6"][k], nb);
    }
    const len = Math.min(2.2, dx - 1.6);
    if (len > 1.15) sofa(o, 0.3, 2.5, len, "#4a4a52", false);
    { // barber pole on the left wall
      const z = Math.min(d - 1, 3.55);
      for (let y = 1.1, k = 0; y < 2.14; y += 0.08, k++) o.box(0.02, 0.14, y, y + 0.08, z - 0.07, z + 0.07, ["#c23b2a", "#f4f0e8", "#2f5d8c", "#f4f0e8"][k % 4], { solid: false, glow: true });
      for (const y of [1.02, 2.14]) o.box(0.0, 0.16, y, y + 0.08, z - 0.09, z + 0.09, "#c8c8cc", { tex: "steel", solid: false });
    }
    o.plaque("l", Math.min(d - 0.9, Math.max(4.4, d * 0.6)), Math.min(1.4, d * 0.25), 0.55, 2.3, o.board(["CUTS $35", "DYE $30"], { bg: "#1a2b3c", fg: "#f2c14e" }));
    if (d > 5) tvSet(o, Math.max(0.4, dx - 2.4), Math.max(1.2, dx - 1.3), 2.05, 2.65, d - 0.14, d - 0.02, "-z", true);
    // the barber stands behind the first chair, out of the door lane
    o.spots.worker = [Math.max(0.55, w - 1.8), Math.max(3.45, (first ?? 3.2) + 0.29), Math.PI / 2];
  },

  hotel(o) {
    const { w, d } = o, dx = o.door ?? w / 2, cx = w / 2;
    const cw = Math.min(6, Math.max(2.4, w * 0.3));
    const till = serviceCounter(o, cx - cw / 2, cx + cw / 2, "#2a2a2e", "#5a3a24", false);
    if (!till) o.spots.worker = [cx, d - 1.2, Math.PI];
    const deskL = till ? till.x0 : cx - cw / 2, deskZ = till ? till.z0 : d - 2.3;
    // a lift either side of the desk, on the back wall
    if (deskL > 2.3) { liftDoors(o, "b", deskL / 2); liftDoors(o, "b", w - deskL / 2); }
    o.plaque("b", cx, Math.min(3, w - 1), 0.5, 2.7, o.board(["RECEPTION"], { bg: "#1a2b3c", fg: "#f2c14e", big: 12 }));
    // a red runner from the door to the desk
    floorMat(o, cx - 1.1, cx + 1.1, 1.3, deskZ - 0.5, "#7a2424");
    // seating either side of it: two sofas facing over a table, as many groups as the floor takes
    const len = Math.min(2.8, Math.max(1.6, cx - 3.6)), xl = Math.max(len / 2 + 0.55, (cx - 1.5) / 2), rows = [3.7];
    if (deskZ >= 16) rows.push(Math.max(9.9, deskZ - 6.4));
    for (const z of rows) for (const x of [xl, w - xl]) lounge(o, x, z, len, "#2a4466", "#8a6a4a");
    // the big ones: marble-clad columns beside the runner, palms between the groups
    if (w >= 16) for (let z = 4.6; z < deskZ - 2; z += 5.4) for (const x of [cx - 2.4, cx + 2.4]) column(o, x, z);
    if (w >= 20 && d >= 17) for (const z of rows) for (const x of [1, w - 1]) plant(o, x, z + 2.2);
    // a bell boy's brass luggage trolley and a potted palm each side of the desk
    if (deskL > 1.9) {
      const tx = deskL - 0.6, tz = deskZ + 0.1, brass = "#c9a14a", nb = { solid: false };
      o.box(tx - 0.3, tx + 0.3, 0.16, 0.24, tz - 0.5, tz + 0.5, "#7a2424");
      for (const z of [tz - 0.47, tz + 0.47]) { for (const x of [tx - 0.27, tx + 0.27]) o.box(x - 0.015, x + 0.015, 0, 1.45, z - 0.015, z + 0.015, brass, nb); o.box(tx - 0.28, tx + 0.28, 1.45, 1.48, z - 0.02, z + 0.02, brass, nb); }
      o.box(tx - 0.24, tx + 0.24, 0.24, 0.55, tz - 0.34, tz + 0.1, "#6a4a32", nb); o.box(tx - 0.2, tx + 0.2, 0.55, 0.76, tz - 0.26, tz + 0.04, "#2a4466", nb);
      plant(o, w - deskL + 0.55, deskZ + 0.2);
    }
    if (dx > 1.75) plant(o, 0.6, 1.15); if (w - dx > 1.75) plant(o, w - 0.6, 1.15); if (d > 4) { plant(o, 0.6, d - 0.7); plant(o, w - 0.6, d - 0.7); }
    if (dx > 1.8 && d > 6) tvSet(o, 0.02, 0.14, 1.45, 2.2, 4.4, 5.6, "+x", true);
    coastPrint(o, "-x", w, Math.min(5.4, d - 2), 1.45, 1.4, 1);
    if (d > 14) coastPrint(o, "+x", 0, d * 0.62, 1.45, 1.4, 2);
  },

  motel(o) {
    const { w, d, H } = o, dx = o.door ?? w / 2, nb = { solid: false };
    const flip = dx < w / 2, X = (x0, x1) => (flip ? [w - x1, w - x0] : [x0, x1]);   // laid out with the door on the right
    const B = (x0, x1, ...a) => o.box(...X(x0, x1), ...a), px = (x) => (flip ? w - x : x);
    // the bed, head to the side wall, a lamp table either side, and the TV across the room from its foot
    const bz = Math.max(4.6, d - 4.6), L = Math.min(2.1, w * 0.36);
    B(0.08, 0.16, 0, 1.15, bz - 0.85, bz + 0.85, "#ffffff", { tex: "wooddark" });
    B(0.16, 0.16 + L, 0.04, 0.3, bz - 0.75, bz + 0.75, "#ffffff", { tex: "wooddark" });
    B(0.18, 0.13 + L, 0.3, 0.48, bz - 0.72, bz + 0.72, "#f2ede2", nb);
    B(0.7, 0.16 + L, 0.46, 0.53, bz - 0.76, bz + 0.76, "#7c3426", { tex: "fabric", uvs: 3, solid: false });
    for (const s of [-1, 1]) B(0.2, 0.58, 0.48, 0.6, bz + s * 0.35 - 0.27, bz + s * 0.35 + 0.27, "#fbf8f0", { tex: "fabric", uvs: 4, solid: false });
    for (const s of [-1, 1]) {
      const z = bz + s * 1.1;
      B(0.08, 0.52, 0, 0.52, z - 0.22, z + 0.22, "#ffffff", { tex: "woodlight" });
      B(0.27, 0.33, 0.52, 0.72, z - 0.03, z + 0.03, "#c9a14a", nb); B(0.18, 0.42, 0.72, 0.92, z - 0.12, z + 0.12, "#e0c890", { glow: true, solid: false });
    }
    B(0.2, 0.32, 0.52, 0.58, bz - 1.06, bz - 0.94, "#a62e22", nb);   // the phone
    o.act("sit", px(0.16 + L - 0.2), bz, { y: 0.32, seat: 0.55, face: flip ? -Math.PI / 2 : Math.PI / 2, does: "watch" });
    o.box(...X(w - 0.66, w - 0.06), 0, 0.74, bz - 0.6, bz + 0.6, "#6a4a32", { tex: "wooddark" });
    tvSet(o, ...X(w - 0.56, w - 0.16), 0.78, 1.28, bz - 0.35, bz + 0.35, flip ? "+x" : "-x");
    coastPrint(o, flip ? "-x" : "+x", px(0), bz, 1.35, 1.1, 0);
    coastPrint(o, flip ? "+x" : "-x", px(w), bz - 2, 1.4, 0.9, 2);
    // a round-the-window table and two chairs, a suitcase on its stand, the air conditioner under the window
    table4(o, ...X(1.1, 1.9), 1.4, 2.2, 0.72, "#d8cebc", "#4a3220", "woodlight");
    const mute = { ...o, act() {} };
    chair4(mute, px(0.65), 1.8, flip ? -Math.PI / 2 : Math.PI / 2); chair4(mute, px(2.35), 1.8, flip ? Math.PI / 2 : -Math.PI / 2);
    B(0.1, 0.55, 0.42, 0.47, bz - 2.4, bz - 1.75, "#3a2414"); for (const z of [bz - 2.36, bz - 1.83]) B(0.14, 0.18, 0, 0.42, z, z + 0.04, "#3a2414", nb);
    B(0.12, 0.53, 0.47, 0.72, bz - 2.36, bz - 1.79, "#2a4466", nb);
    B(1.2, 2.2, 0.35, 0.85, 0.02, 0.24, "#c8c8cc", { tex: "steel", solid: false }); for (let y = 0.42; y < 0.8; y += 0.1) B(1.28, 2.12, y, y + 0.03, 0.24, 0.25, "#5a5e66", nb);
    // the bathroom, back corner: a wall with a doorway, tiles, a pedestal toilet, a vanity on the floor, a shower
    if (w > 5.5) {
      const part = w - 2.9, zw = d - 2.35;
      B(part + 0.15, w - 0.05, 0, H, zw, zw + 0.15, "#c8b898");
      B(part, part + 0.15, 0, H, zw, zw + 0.7, "#c8b898"); B(part, part + 0.15, 2.2, H, zw + 0.7, d - 0.05, "#c8b898", nb);
      const t = X(part + 0.15, w - 0.04);
      o.quad([t[0], 0.012, zw + 0.15], [t[1], 0.012, zw + 0.15], [t[1], 0.012, d - 0.04], [t[0], 0.012, d - 0.04], o.C("#ffffff"), { tex: "walltile", uv: [[0, 0], [3, 0], [3, 2.4], [0, 2.4]] });
      // toilet: foot, bowl, seat and lid, tank against the back wall
      const tc = w - 0.45;
      B(tc - 0.11, tc + 0.11, 0, 0.3, d - 0.48, d - 0.2, "#eceae4");
      B(tc - 0.19, tc + 0.19, 0.3, 0.42, d - 0.68, d - 0.2, "#f4f2ee", nb);
      B(tc - 0.2, tc + 0.2, 0.42, 0.45, d - 0.69, d - 0.24, "#ffffff", nb);
      B(tc - 0.23, tc + 0.23, 0.42, 0.85, d - 0.22, d - 0.04, "#eceae4", nb); B(tc + 0.08, tc + 0.16, 0.76, 0.8, d - 0.24, d - 0.22, "#c8c8cc", nb);
      // vanity: cabinet on a toe kick, counter, basin and tap, a framed mirror over a light bar
      const v0 = w - 1.75, v1 = w - 0.9, vc = (v0 + v1) / 2;
      B(v0 + 0.03, v1 - 0.03, 0, 0.08, d - 0.48, d - 0.06, "#2a2018", nb);
      B(v0, v1, 0.08, 0.8, d - 0.55, d - 0.04, "#ffffff", { tex: "woodlight" });
      B(v0 - 0.03, v1 + 0.03, 0.8, 0.85, d - 0.58, d - 0.04, "#f4f2ee", nb);
      B(vc - 0.22, vc + 0.22, 0.85, 0.86, d - 0.45, d - 0.18, "#8fb4c4", nb); B(vc - 0.02, vc + 0.02, 0.85, 1.02, d - 0.14, d - 0.1, "#c8c8cc", nb);
      B(vc - 0.4, vc + 0.4, 1.1, 1.9, d - 0.06, d - 0.04, "#6a4a32", nb); B(vc - 0.35, vc + 0.35, 1.15, 1.85, d - 0.07, d - 0.06, "#a8c4d4", { glow: true, solid: false });
      B(vc - 0.35, vc + 0.35, 1.94, 2.0, d - 0.12, d - 0.04, "#fff4d8", { glow: true, solid: false });
      // shower: a tray, a rail and a curtain half drawn
      B(part + 0.19, part + 1.0, 0, 0.1, d - 0.85, d - 0.05, "#eceae4");
      B(part + 0.19, part + 1.0, 2.0, 2.03, d - 0.88, d - 0.86, "#c8c8cc", nb); B(part + 0.19, part + 0.62, 0.15, 2.0, d - 0.885, d - 0.855, "#3a8a8a", { tex: "fabric", uvs: 2, solid: false });
    }
    o.spots.worker = [px(0.16 + L + 0.9), bz, flip ? -Math.PI / 2 : Math.PI / 2];
  },

  // a narrow walk-up, front to back: the hall, the kitchen, the living room with the TV on the bedroom wall, the bed
  apartment(o) {
    const { w, d, H, R } = o, dx = o.door ?? w / 2, nb = { solid: false };
    const flip = R() < 0.5, wd = flip ? "r" : "l", kw = flip ? "l" : "r";   // laid out kitchen right, sofa left; half of them mirrored
    const X = (x0, x1) => (flip ? [w - x1, w - x0] : [x0, x1]), px = (x) => (flip ? w - x : x), B = (x0, x1, ...a) => o.box(...X(x0, x1), ...a);
    const Lb = Math.min(4.4, Math.max(2.75, d * 0.25));
    let zp = d - Lb - 0.15;
    if (Math.abs(zp + 0.07 - (2 + 4.2 * Math.round((zp - 1.93) / 4.2))) < 0.35) zp -= 0.45;   // not through a lamp
    const sz = zp - 3.3, sl = Math.min(2.3, w - 1.6), tc = 0.08 + sl / 2;
    const col = ["#4a5a7a", "#7a4a3a", "#3a5a4a", "#6a5a3a"][(R() * 4) | 0], v = (R() * 4) | 0;
    // living: the sofa facing the TV on its unit, a table between with room to get up
    floorMat(o, ...X(0.04, sl + 0.3), sz - 0.15, sz + 2.75, "#8a6a4a");
    sofa(o, flip ? w - 0.08 - sl : 0.08, sz, sl, col, false, "watch");
    table4(o, ...X(tc - 0.55, tc + 0.55), sz + 2.0, sz + 2.5, 0.42, "#6a4a32", "#3a2414", "wooddark");
    B(tc - 0.75, tc + 0.75, 0, 0.45, zp - 0.42, zp - 0.02, "#3a3036", { tex: "wooddark" });
    tvSet(o, ...X(tc - 0.65, tc + 0.65), 0.53, 1.3, zp - 0.3, zp - 0.14, "-z");
    coastPrint(o, "-z", zp, px(tc), 1.65, 0.95, v);
    o.spots.worker = [px(0.08 + sl * 0.75), (Math.floor((sz + 1.15) * 4) + 1.5) / 4, 0];
    o.fan(px(tc), Math.min(sz + 1.5, zp - 0.85));
    // the bedroom wall and its doorway
    B(0.01, w - 1.15, 0, H, zp, zp + 0.14, "#e4dac6", { tex: "cream" });
    B(w - 1.15, w - 0.01, 2.25, H, zp, zp + 0.14, "#e4dac6", { tex: "cream", solid: false });
    B(w - 1.21, w - 1.13, 0, 2.3, zp - 0.02, zp + 0.16, "#8a6a4a", nb); B(w - 1.13, w - 0.01, 2.22, 2.3, zp - 0.02, zp + 0.16, "#8a6a4a", nb);
    // kitchen along the other wall
    const k1 = Math.min(zp - 0.6, sz + 1.5), k0 = Math.max(2.6, k1 - 2.9);
    kitchen(o, kw, k0, k1, -1);
    // bedroom: the bed against the back wall, a wardrobe beside it
    const bw = w > 4.5 ? 1.55 : 1.4, bx = 0.55 + bw / 2;
    bed(o, px(bx), d, bw, ["#3a5a7a", "#6a3a4a", "#3a6a5a", "#8a6a3a"][(R() * 4) | 0]);
    coastPrint(o, "-z", d, px(bx), 1.35, 0.85, v + 1);
    wardrobe(o, kw, d - 1.55, d - 0.08);
    floorMat(o, ...X(0.3, bx + bw / 2 + 0.6), d - 2.45, d - 1.3, "#6a7a8a");
    if (Lb > 3.4) { wardrobe(o, wd, zp + 0.3, zp + 1.5, 1.0); coastPrint(o, flip ? "+x" : "-x", px(w), d - 2.4, 1.4, 0.8, v + 2); }
    // the hall: a console with the keys bowl on the sofa side, a shoe bench and coat hooks across from it, a runner
    const E = offWall(o, wd), F = offWall(o, kw);
    for (const u of [1.55, 2.35]) E(u, u + 0.05, 0, 0.78, 0.06, 0.32, "#3a2414", nb);
    E(1.5, 2.45, 0.78, 0.83, 0.02, 0.36, "#ffffff", { tex: "wooddark", solid: false }); E(1.85, 2.1, 0.83, 0.9, 0.1, 0.28, "#b8643a", nb);
    E(1.5, 2.45, 0, 0.8, 0.02, 0.36, "#000", { skip: true });
    coastPrint(o, flip ? "-x" : "+x", px(0), 1.97, 1.4, 0.75, v + 2);
    F(1.6, 2.6, 0.3, 0.44, 0.04, 0.36, "#ffffff", { tex: "woodlight" }); for (const u of [1.65, 2.5]) F(u, u + 0.05, 0, 0.3, 0.08, 0.32, "#3a2414", nb);
    F(1.7, 2.02, 0, 0.1, 0.06, 0.3, "#2a2a2e", nb); F(2.12, 2.44, 0, 0.1, 0.06, 0.3, "#a62e22", nb);
    F(1.6, 2.6, 1.66, 1.74, 0.01, 0.04, "#4a3424", nb); F(1.75, 1.99, 1.05, 1.68, 0.04, 0.14, "#3f4a36", { tex: "fabric", uvs: 3, solid: false }); F(2.3, 2.5, 1.2, 1.68, 0.04, 0.12, "#c8b898", { tex: "fabric", uvs: 3, solid: false });
    const run = Math.min(k0 - 0.2, sz - 0.4);
    if (run > 2.4) floorMat(o, w / 2 - 0.45, w / 2 + 0.45, 1.3, run, ["#7a3a30", "#3a5a6a", "#6a5a3a"][v % 3]);
    plant(o, px(dx > 1.75 !== flip ? 0.5 : w - 0.5), 0.8);
    // long flats: a dining corner, then books, then a desk, filling the hall from the living end forward
    if (sz > 5.6) {
      const tz = sz - 1.45, mute = { ...o, act() {} };
      table4(o, ...X(0.06, 0.82), tz - 0.42, tz + 0.42, 0.75, "#d8cebc", "#4a3220", "woodlight");
      chair4(mute, px(0.45), tz - 0.7, 0); chair4(mute, px(0.45), tz + 0.7, Math.PI);
      coastPrint(o, flip ? "-x" : "+x", px(0), tz, 1.35, 0.9, v + 3);
    }
    if (sz > 8) { bookshelf(o, wd, sz - 4.4, sz - 3.0); coastPrint(o, flip ? "+x" : "-x", px(w), sz - 4.2, 1.45, 1.1, v + 1); }
    if (sz > 10.5) {
      const F2 = offWall(o, kw), u0 = sz - 6.6, u1 = sz - 5.4;
      F2(u0, u1, 0.72, 0.76, 0.02, 0.56, "#ffffff", { tex: "woodlight" }); for (const u of [u0 + 0.04, u1 - 0.09]) F2(u, u + 0.05, 0, 0.72, 0.06, 0.5, "#3a2414", nb);
      F2(u0 + 0.35, u0 + 0.8, 0.82, 1.15, 0.08, 0.11, "#18181c", nb); F2(u0 + 0.52, u0 + 0.62, 0.76, 0.84, 0.06, 0.14, "#18181c", nb);
      chair4({ ...o, act() {} }, px(w - 0.85), (u0 + u1) / 2, flip ? -Math.PI / 2 : Math.PI / 2);
    }
    if (sz > 7) plant(o, px(w - 0.5), 3.5);
  },

  // Distinct multi-room coastal house: living room, kitchen and dining, and a bedroom behind its own walls
  house(o) {
    const { w, d, H, R } = o, dx = o.door ?? w / 2, nb = { solid: false };
    const flip = dx > w / 2, X = (x0, x1) => (flip ? [w - x1, w - x0] : [x0, x1]), px = (x) => (flip ? w - x : x);   // door in the left half, bedroom back right
    const B = (x0, x1, ...a) => o.box(...X(x0, x1), ...a), face = (f) => (flip ? (f === "+x" ? "-x" : "+x") : f);
    const bd = Math.min(4.9, Math.max(3.75, d * 0.42)), zf = d - bd, v = (R() * 4) | 0;
    let bw = Math.min(4.6, Math.max(3.45, w * 0.38));
    if ([2, 6.2, 10.4].some((lx) => Math.abs(px(w - bw) - lx) < 0.28)) bw += 0.35;   // not through a lamp
    const wx = w - bw;
    // the bedroom's walls: a doorway in the side one, the TV's on the front one
    const wall = (x0, x1, y0, z0, z1, solid = true) => B(x0, x1, y0, H, z0, z1, "#e4dac6", { tex: "cream", solid });
    wall(wx - 0.07, w - 0.01, 0, zf, zf + 0.15);
    wall(wx - 0.07, wx + 0.08, 0, zf + 0.15, zf + 0.3); wall(wx - 0.07, wx + 0.08, 0, zf + 1.45, d - 0.01); wall(wx - 0.07, wx + 0.08, 2.25, zf + 0.3, zf + 1.45, false);
    for (const z of [zf + 0.24, zf + 1.45]) B(wx - 0.09, wx + 0.1, 0, 2.25, z, z + 0.06, "#8a6a4a", nb);
    B(wx - 0.09, wx + 0.1, 2.25, 2.33, zf + 0.24, zf + 1.51, "#8a6a4a", nb);
    // living room: sofa facing the TV, a table between with room to get up
    const sz = zf - 3.3;
    let sl = Math.min(2.5, bw - 0.5), sx = w - bw / 2 - sl / 2;
    if (sz < 3.45) sx = Math.max(sx, px(dx) + 1.05);
    sl = Math.min(sl, w - 0.08 - sx);
    const tc = sx + sl / 2, col = ["#4a5a7a", "#7a4a3a", "#3a5a4a", "#6a5a3a"][(R() * 4) | 0];
    floorMat(o, ...X(sx - 0.15, Math.min(w - 0.04, sx + sl + 0.15)), sz - 0.15, sz + 2.75, "#8a6a4a");
    sofa(o, flip ? w - sx - sl : sx, sz, sl, col, false, "watch");
    table4(o, ...X(tc - 0.6, tc + 0.6), sz + 2.0, sz + 2.52, 0.42, "#6a4a32", "#3a2414", "wooddark");
    B(tc - 0.9, tc + 0.9, 0, 0.45, zf - 0.44, zf - 0.02, "#3a3036", { tex: "wooddark" });
    tvSet(o, ...X(tc - 0.7, tc + 0.7), 0.53, 1.35, zf - 0.3, zf - 0.14, "-z");
    coastPrint(o, "-z", zf, px(tc), 1.7, 1.0, v);
    o.spots.worker = [px(sx + sl * 0.5), (Math.floor((sz + 1.15) * 4) + 1.5) / 4, 0];
    { const lx = px(tc), lz = 2 + 4.2 * Math.round((sz + 1.6 - 2) / 4.2), near = [2, 6.2, 10.4].some((x) => Math.abs(lx - x) < 1);
      let fz = sz + 1.6; if (near && Math.abs(fz - lz) < 0.95) fz = lz + (fz < lz ? -0.95 : 0.95);
      o.fan(lx, Math.min(fz, zf - 0.8)); }
    coastPrint(o, face("-x"), px(w), sz + 0.7, 1.4, 1.1, v + 1);
    // kitchen across the back of the other side, fridge in the corner
    const kx1 = Math.min(wx - 0.55, 4.4);
    { const [a, b] = X(0.06, kx1); kitchen(o, "b", a, b, flip ? 1 : -1); }
    // dining: a table for four between kitchen and front (the chairs are only furniture: nobody at home sits at them)
    const tx = Math.min(2.1, wx / 2), tz = Math.max(4.4, d * 0.5), mute = { ...o, act() {} };
    table4(o, ...X(tx - 0.65, tx + 0.65), tz - 0.5, tz + 0.5, 0.75, "#d8cebc", "#4a3220", "woodlight");
    for (const s of [-1, 1]) chair4(mute, px(tx + s * 0.92), tz, s < 0 === flip ? -Math.PI / 2 : Math.PI / 2);
    for (const s of [-1, 1]) chair4(mute, px(tx), tz + s * 0.77, s < 0 ? 0 : Math.PI);
    floorMat(o, ...X(tx - 1.35, tx + 1.35), tz - 1.15, tz + 1.15, "#7a8a8a");
    if (wx > 6.6 && d > 10) bookshelf(o, "b", ...X(kx1 + 0.4, Math.min(wx - 0.5, kx1 + 1.8)));
    // the bigger ones have the floor for an island with stools, a second bookcase and a reading chair
    if (d >= 10.5 && kx1 > 3.6) {
      B(1.4, kx1 - 0.6, 0.1, 0.88, d - 2.3, d - 1.75, "#ffffff", { tex: "woodlight" }); B(1.45, kx1 - 0.65, 0, 0.1, d - 2.25, d - 1.8, "#2a2018", nb);
      B(1.35, kx1 - 0.55, 0.88, 0.93, d - 2.52, d - 1.72, "#e8e2d6", { tex: "steel", solid: false });
      for (let x = 1.75; x < kx1 - 0.8; x += 0.75) { B(x - 0.03, x + 0.03, 0, 0.6, d - 2.73, d - 2.67, "#3a383c", nb); B(x - 0.17, x + 0.17, 0.6, 0.67, d - 2.87, d - 2.53, "#6a4a32", nb); }
    }
    if (d - tz > 4.3) bookshelf(o, flip ? "r" : "l", tz + 1.6, tz + 3.0);
    if (wx > 6.4) {
      const ax = wx - 2.4, az = d - 3.2;
      sofa(mute, flip ? w - ax - 0.95 : ax, az, 0.95, col, false);
      B(ax - 0.4, ax - 0.36, 0, 1.45, az + 0.1, az + 0.14, "#2a2622", nb); B(ax - 0.55, ax - 0.21, 1.45, 1.72, az - 0.05, az + 0.29, "#ffe2a8", { glow: true, solid: false });
      floorMat(o, ...X(ax - 0.5, ax + 1.1), az - 0.2, az + 1.6, "#8a6a4a");
    }
    // the front corner by the other window: console, lamp and a picture; plants
    const side = offWall(o, flip ? "r" : "l");
    side(1.4, 2.6, 0.75, 0.8, 0.02, 0.4, "#ffffff", { tex: "wooddark", solid: false }); for (const u of [1.45, 2.5]) side(u, u + 0.05, 0, 0.75, 0.06, 0.36, "#3a2414", nb);
    side(1.4, 2.6, 0, 0.78, 0.02, 0.4, "#000", { skip: true });
    side(2.2, 2.32, 0.8, 1.05, 0.14, 0.26, "#c9a14a", nb); side(2.08, 2.44, 1.05, 1.3, 0.04, 0.36, "#ffe2a8", { glow: true, solid: false }); side(1.6, 1.85, 0.8, 0.87, 0.1, 0.3, "#b8643a", nb);
    coastPrint(o, face("+x"), px(0), 1.95, 1.4, 0.95, v + 2);
    coastPrint(o, face("+x"), px(0), tz, 1.35, 1.2, v + 3);
    plant(o, px(0.55), 0.6); plant(o, px(w - 0.55), 0.6);
    // bedroom: a made bed with pillows and nightstands, wardrobe, rug, a picture over the headboard
    const bx = wx + bw * 0.5 + 0.1;
    bed(o, px(bx), d, 1.55, ["#3a5a7a", "#6a3a4a", "#3a6a5a", "#8a6a3a"][(R() * 4) | 0]);
    floorMat(o, ...X(bx - 1.2, bx + 1.2), d - 2.75, d - 1.4, "#6a7a8a");
    wardrobe(o, flip ? "l" : "r", zf + 0.25, zf + 1.55);
    coastPrint(o, "-z", d, px(bx), 1.35, 0.95, v + 1);
    coastPrint(o, face("+x"), px(wx + 0.08), d - 1.9, 1.4, 0.7, v + 2);
  },

  // Hollis's Safehouse — keeps all Homelife scenes + adds Bed, Fridge, Weapon Stash & Case Board!
  home(o) {
    const { w, d, H, R } = o;
    if (w < 11 || d < 9) { FURNISH.apartment(o); o.spots.worker = null; return; }
    const B = (x0, x1, y0, y1, z0, z1, c, opt) => o.box(x0, x1, y0, y1, z0, z1, c, opt), nb = { solid: false };
    const legs = (x0, x1, z0, z1, h, c = "#4a3424", t = 0.05) => { for (const [x, z] of [[x0, z0], [x1 - t, z0], [x0, z1 - t], [x1 - t, z1 - t]]) B(x, x + t, 0, h, z, z + t, c, nb); };
    const lampTable = (x, z, y) => { B(x - 0.06, x + 0.06, y, y + 0.3, z - 0.06, z + 0.06, "#c9a14a", nb); B(x - 0.17, x + 0.17, y + 0.3, y + 0.55, z - 0.17, z + 0.17, "#ffe2a8", { glow: true, solid: false }); };
    legs(7.2, 8.4, 0.2, 0.6, 0.8); B(7.18, 8.42, 0.8, 0.85, 0.18, 0.62, "#6a4a32", { tex: "wooddark" }); B(7.4, 7.7, 0.85, 0.92, 0.29, 0.49, "#b8643a", nb);   // clear of the window sill
    B(8.7, 9.1, 0, 0.04, 0.2, 0.6, "#2a2018", nb); B(8.88, 8.92, 0.04, 1.78, 0.38, 0.42, "#4a3424", nb); for (const [dx2, dz2] of [[0.12, 0], [-0.12, 0], [0, 0.12]]) B(8.9 + dx2 - 0.015, 8.9 + dx2 + 0.015, 1.62, 1.66, 0.4 + dz2 - 0.015, 0.4 + dz2 + 0.015, "#c9a14a", nb);
    B(8.76, 9.04, 1.66, 1.82, 0.27, 0.53, "#c8b898", nb);
    o.act("use", 8.15, 1.05, { y: 0.02, face: Math.PI, does: "ready", label: "Get ready" });
    rug(o, 1.0, 4.4, 1.5, 5.1, "#7a4a3a"); o.quad([1.2, 0.017, 1.7], [4.2, 0.017, 1.7], [4.2, 0.017, 4.9], [1.2, 0.017, 4.9], o.C("#a8704a"));
    B(0.06, 0.52, 0, 0.55, 2.2, 4.4, "#ffffff", { tex: "wooddark" }); B(0.08, 0.5, 0.12, 0.42, 2.4, 3.25, "#1a1410", nb); B(0.08, 0.5, 0.12, 0.42, 3.35, 4.2, "#1a1410", nb);
    B(0.2, 0.45, 0.42, 0.5, 2.55, 2.75, "#2a2a2e", nb); B(0.25, 0.4, 0.55, 0.57, 3.9, 4.1, "#c23b2a", nb);
    tvSet(o, 0.14, 0.34, 0.62, 1.38, 2.65, 3.95, "+x");
    o.plaque("l", 3.3, 1.1, 0.62, 1.7, o.board(["IDA MAY", "Pier 9  \u00b7  2019"], { bg: "#3a5a7a", fg: "#f4e9d2", border: "#c9a14a", big: 11 }));
    {
      const x0 = 2.85, z0 = 1.95, len = 2.5, c = "#556a7a";
      B(x0, x0 + 0.9, 0.08, 0.3, z0, z0 + len, c, { tex: "fabric", uvs: 3 });
      for (let k = 0; k < 3; k++) { const za = z0 + 0.14 + k * (len - 0.28) / 3, zb = za + (len - 0.28) / 3 - 0.03; B(x0 + 0.04, x0 + 0.68, 0.3, 0.45, za, zb, c, { tex: "fabric", uvs: 3, shade: 1.05, solid: false }); B(x0 + 0.64, x0 + 0.86, 0.45, 0.88, za, zb, c, { tex: "fabric", uvs: 3, shade: 0.92, solid: false }); o.act("sit", x0 + 0.36, (za + zb) / 2, { y: 0.32, seat: 0.45, face: -Math.PI / 2, does: "watch" }); }
      B(x0 + 0.7, x0 + 0.9, 0.3, 0.95, z0, z0 + len, c, { tex: "fabric", uvs: 3, shade: 0.85, solid: false });
      for (const z of [z0, z0 + len - 0.14]) B(x0, x0 + 0.9, 0.3, 0.62, z, z + 0.14, c, { tex: "fabric", uvs: 3, shade: 0.95, solid: false });
      B(x0 + 0.42, x0 + 0.68, 0.62, 0.86, z0 + 0.015, z0 + 0.13, "#c9a14a", { tex: "fabric", uvs: 4, solid: false });
      B(x0 + 0.06, x0 + 0.12, 0, 0.08, z0 + 0.06, z0 + 0.12, "#2a2018", nb); B(x0 + 0.78, x0 + 0.84, 0, 0.08, z0 + len - 0.12, z0 + len - 0.06, "#2a2018", nb);
    }
    legs(1.6, 2.4, 2.8, 3.8, 0.38); B(1.56, 2.44, 0.38, 0.44, 2.76, 3.84, "#ffffff", { tex: "woodlight", solid: true });
    B(1.75, 1.97, 0.44, 0.46, 2.95, 3.25, "#c23b2a", nb); B(1.78, 1.98, 0.46, 0.475, 3.0, 3.28, "#2f5d8c", nb);
    B(2.12, 2.22, 0.44, 0.55, 3.45, 3.55, "#f4f0e6", nb); B(2.0, 2.06, 0.44, 0.47, 3.1, 3.26, "#1a1a1e", nb);
    legs(3.0, 3.55, 1.38, 1.88, 0.55); B(2.98, 3.57, 0.55, 0.6, 1.36, 1.9, "#ffffff", { tex: "wooddark" }); lampTable(3.28, 1.63, 0.6);
    { const c = "#8a5a3a"; B(2.55, 3.35, 0.1, 0.42, 4.95, 5.75, c, { tex: "fabric", uvs: 3 }); B(3.15, 3.35, 0.42, 1.0, 4.95, 5.75, c, { tex: "fabric", uvs: 3, shade: 0.9, solid: false }); for (const z of [4.95, 5.6]) B(2.55, 3.35, 0.42, 0.66, z, z + 0.15, c, { tex: "fabric", uvs: 3, shade: 0.95, solid: false }); B(2.6, 3.1, 0.42, 0.54, 5.1, 5.6, c, { tex: "fabric", uvs: 3, shade: 1.05, solid: false }); o.act("sit", 2.85, 5.35, { y: 0.3, seat: 0.5, face: -Math.PI / 2, does: "watch" }); }
    B(4.22, 4.38, 0, 0.04, 5.52, 5.68, "#2a2622", nb); B(4.28, 4.32, 0.04, 1.55, 5.58, 5.62, "#2a2622", nb); B(4.15, 4.45, 1.55, 1.82, 5.45, 5.75, "#e8c890", { glow: true, solid: false }); B(4.13, 4.47, 1.82, 1.85, 5.43, 5.77, "#6a4a32", nb);
    B(0.06, 0.4, 0, 2.0, 4.75, 6.15, "#ffffff", { tex: "wooddark" });
    for (let y = 0.1; y < 1.9; y += 0.45) { B(0.4, 0.42, y, y + 0.03, 4.75, 6.15, "#3a2414", nb); for (let z = 4.8; z < 6.08;) { const bw = 0.04 + R() * 0.05, bh = 0.24 + R() * 0.14; if (R() < 0.12) { z += 0.12; continue; } B(0.1, 0.38, y + 0.03, y + 0.03 + bh, z, z + bw, ["#6a1a1a", "#1a3a6a", "#2a4a2a", "#8a6a2a", "#4a3a5a", "#d8d0c0"][(R() * 6) | 0], nb); z += bw + 0.008; } }
    plant(o, 0.45, 0.55); plant(o, 4.6, 0.5);
    o.fan(2.6, 3.3);
    legs(5.6, 6.6, 5.6, 6.6, 0.74); B(5.55, 6.65, 0.74, 0.79, 5.55, 6.65, "#ffffff", { tex: "woodlight", solid: true });
    for (const [za, zb, back] of [[4.95, 5.35, 4.95], [6.85, 7.25, 7.2]]) { legs(5.85, 6.35, za, zb, 0.45, "#4a3424", 0.04); B(5.83, 6.37, 0.45, 0.5, za, zb, "#6a4a32", nb); B(5.83, 6.37, 0.5, 0.95, back, back + 0.05, "#6a4a32", nb); }
    B(5.95, 6.25, 0.79, 0.86, 5.95, 6.25, "#e8e2d6", nb); for (const [x, z, c] of [[6.0, 6.0, "#d9772a"], [6.12, 6.08, "#c23b2a"], [6.05, 6.15, "#e0b040"]]) B(x, x + 0.08, 0.86, 0.94, z, z + 0.08, c, nb);
    o.quad([0.01, 0.008, 7.15], [4.7, 0.008, 7.15], [4.7, 0.008, d - 0.01], [0.01, 0.008, d - 0.01], o.C("#ffffff"), { tex: "checker", uv: [[0, 0], [4.7, 0], [4.7, d - 7.16], [0, d - 7.16]] });
    B(0.06, 0.88, 0, 1.9, d - 0.95, d - 0.05, "#e8e8e4"); B(0.06, 0.88, 1.2, 1.22, d - 0.96, d - 0.94, "#9a9aa0", nb);
    o.act("use", 1.25, d - 1.35, { y: 0.02, face: 0, does: "fridge", label: "Grab a drink & bite (+35 HP)" });
    B(0.9, 4.6, 0.1, 0.88, d - 0.62, d - 0.04, "#ffffff", { tex: "woodlight" }); B(0.92, 4.58, 0, 0.1, d - 0.56, d - 0.06, "#2a2018", nb);
    for (let x = 0.9; x < 4.6; x += 0.6) B(x + 0.28, x + 0.32, 0.5, 0.56, d - 0.64, d - 0.62, "#c9a14a", nb);
    B(0.88, 4.62, 0.88, 0.93, d - 0.66, d - 0.03, "#e8e2d6", { tex: "steel" });
    B(1.25, 1.85, 0.9, 0.935, d - 0.55, d - 0.15, "#5a5e66", { tex: "steel", solid: false }); B(1.5, 1.56, 0.93, 1.2, d - 0.14, d - 0.1, "#c8c8cc", nb);
    B(2.4, 3.05, 0.93, 0.95, d - 0.58, d - 0.08, "#1a1a1e", nb);
    B(2.35, 3.1, 1.65, 2.05, d - 0.55, d - 0.04, "#c8c8cc", { tex: "steel", solid: false }); B(2.55, 2.9, 2.05, H, d - 0.3, d - 0.08, "#c8c8cc", { tex: "steel", solid: false });
    for (const [x0, x1] of [[0.9, 2.3], [3.15, 4.6]]) B(x0, x1, 1.5, 2.25, d - 0.36, d - 0.04, "#ffffff", { tex: "woodlight", solid: false });
    B(3.4, 3.6, 0.93, 1.13, d - 0.45, d - 0.25, "#c23b2a", nb); B(3.9, 4.25, 0.93, 1.12, d - 0.45, d - 0.22, "#c8c8cc", nb);
    o.plaque("b", 0.5, 0.45, 0.6, 2.05, o.board(["TIDE", "COLA"], { bg: "#c8202e", fg: "#fff", big: 9, w: 32, h: 48 }));
    B(7.92, 8.08, 0, H, 6.4, d - 0.02, "#ffffff", { tex: "cream" }); B(7.92, 8.08, 0, H, 4.3, 5.2, "#ffffff", { tex: "cream" }); B(7.92, 8.08, 2.25, H, 5.2, 6.4, "#ffffff", { tex: "cream", solid: false });
    B(8.08, w - 0.02, 0, H, 4.3, 4.45, "#ffffff", { tex: "cream" });
    rug(o, 9.2, 11.4, 4.95, 7.75, "#5a6a8a");
    B(w - 0.2, w - 0.05, 0, 1.15, 5.3, 7.3, "#ffffff", { tex: "wooddark" });
    B(9.8, w - 0.2, 0, 0.35, 5.35, 7.25, "#ffffff", { tex: "wooddark" }); B(9.82, w - 0.22, 0.35, 0.55, 5.4, 7.2, "#f2ede2", nb);
    B(9.78, w - 0.75, 0.55, 0.64, 5.36, 7.24, "#2f5d8c", { tex: "fabric", uvs: 3, solid: false });
    for (const z of [5.5, 6.35]) B(w - 0.72, w - 0.25, 0.55, 0.72, z, z + 0.72, "#f4f0e6", { tex: "fabric", uvs: 4, solid: false });
    for (const z of [4.72, 7.45]) { B(w - 0.55, w - 0.06, 0, 0.55, z, z + 0.48, "#ffffff", { tex: "wooddark" }); lampTable(w - 0.3, z + 0.24, 0.55); }
    o.act("use", 9.0, 6.1, { y: 0.02, face: Math.PI / 2, does: "sleep", label: "Sleep (+6h · Full Heal & Save)" });
    o.plaque("r", 6.3, 0.9, 0.6, 1.4, o.board(["PORT SALT", "1998"], { bg: "#d8c8a8", fg: "#3a2a1e", border: "#6a4a32", big: 9 }));
    {
      const x0 = 8.08, x1 = 8.72, z0 = 6.55, z1 = 8.2;
      B(x0, x0 + 0.04, 0, 2.15, z0, z1, "#ffffff", { tex: "wooddark", solid: false }); B(x0, x1, 2.1, 2.15, z0, z1, "#ffffff", { tex: "wooddark", solid: false }); B(x0, x1, 0, 0.1, z0, z1, "#ffffff", { tex: "wooddark" });
      B(x0, x1, 0, 2.15, z0, z0 + 0.03, "#ffffff", { tex: "wooddark", solid: false }); B(x0, x1, 0, 2.15, z1 - 0.03, z1, "#ffffff", { tex: "wooddark", solid: false }); B(x0, x1, 0.1, 2.1, z0, z1, "#000", { skip: true });
      B(x0 + 0.3, x0 + 0.33, 1.85, 1.88, z0 + 0.03, z1 - 0.03, "#c8c8cc", nb);
      let z = z0 + 0.1; for (const c of ["#2a3a5a", "#8a2a2a", "#e8e2d6", "#3f5a3a", "#c8b898", "#1a1a1e", "#5a3a5a", "#2f5d8c"]) { const t = 0.08 + R() * 0.07; B(x0 + 0.12, x0 + 0.52, 0.95 + R() * 0.25, 1.85, z, z + t, c, { tex: "fabric", uvs: 3, solid: false }); z += t + 0.04; if (z > z1 - 0.15) break; }
      o.act("use", 9.3, 7.8, { y: 0.02, face: -Math.PI / 2, does: "wardrobe", label: "Change clothes" });
    }
    B(8.08, 10.1, 0, H, 8.3, 8.45, "#ffffff", { tex: "cream" }); B(11.2, w - 0.02, 0, H, 8.3, 8.45, "#ffffff", { tex: "cream" }); B(10.1, 11.2, 2.25, H, 8.3, 8.45, "#ffffff", { tex: "cream", solid: false });
    o.quad([8.09, 0.008, 8.46], [w - 0.01, 0.008, 8.46], [w - 0.01, 0.008, d - 0.01], [8.09, 0.008, d - 0.01], o.C("#ffffff"), { tex: "walltile", uv: [[0, 0], [3.9 * 2, 0], [3.9 * 2, 1.54 * 2], [0, 1.54 * 2]] });
    rug(o, 10.2, 11.1, 8.6, 9.25, "#8aa4b8");
    B(8.12, 9.15, 0, 0.56, 8.5, d - 0.04, "#f4f2ee"); B(8.2, 9.07, 0.4, 0.565, 8.58, d - 0.12, "#bcd2dc", nb);
    B(11.33, 11.88, 0.35, 0.82, d - 0.22, d - 0.04, "#f4f2ee"); B(11.38, 11.83, 0, 0.42, d - 0.66, d - 0.18, "#f4f2ee");
    B(10.15, 11.15, 0.08, 0.84, d - 0.52, d - 0.04, "#ffffff", { tex: "woodlight" }); B(10.12, 11.18, 0.84, 0.88, d - 0.55, d - 0.03, "#f4f2ee", nb); B(10.38, 10.92, 0.86, 0.885, d - 0.45, d - 0.15, "#bcd2dc", nb);
    B(10.2, 11.1, 1.15, 1.95, d - 0.04, d - 0.02, "#6a4a32", nb); B(10.25, 11.05, 1.2, 1.9, d - 0.05, d - 0.04, "#a8c4d4", { glow: true, solid: false }); B(10.25, 11.05, 1.98, 2.06, d - 0.12, d - 0.04, "#fff4d8", { glow: true, solid: false });
    B(10.25, 10.33, 0.88, 0.99, d - 0.28, d - 0.2, "#56a0c0", nb);
    o.act("use", 10.65, d - 1.05, { y: 0.02, face: 0, does: "brush", label: "Brush teeth" });
    // Desk, Ottoline Case Board & Weapon Stash Box
    legs(w - 0.75, w - 0.06, 1.1, 2.9, 0.75); B(w - 0.78, w - 0.04, 0.75, 0.8, 1.08, 2.92, "#ffffff", { tex: "woodlight", solid: true });
    lampTable(w - 0.25, 2.7, 0.8);
    chair4(o, w - 1.3, 1.95, Math.PI / 2, "#4a3a2a", "wait");
    o.plaque("r", 2.0, 1.4, 0.95, 1.25, o.board(["OTTOLINE", "11 BOXES?  WHO PAID PURCELL", "BRASK - LEFT THE COUNTRY"], { bg: "#b88a5a", fg: "#1a1410", border: "#5a3a22", big: 10, small: 5 }));
    o.act("use", w - 1.45, 2.0, { y: 0.02, face: Math.PI / 2, does: "caseboard", label: "Inspect Ottoline Case Board" });
    B(8.95, 9.55, 0, 0.36, 3.6, 4.2, "#4a5240", { tex: "crate" });
    o.act("use", 9.25, 3.1, { y: 0.02, face: 0, does: "stash", label: "Weapon Stash (Restock Ammo)" });
    o.spots.worker = null;
  },

  // an office lobby: the security desk in the middle of the floor, the lift bank behind it, places to wait either side
  office(o) {
    const { w, d } = o, dx = o.door ?? w / 2, cx = w / 2, nb = { solid: false };
    const iw = Math.min(5.5, Math.max(2.6, w * 0.2)), zi = Math.min(d - 4.4, Math.max(6, d * 0.5));
    // the island: a desk open at the back, screens on the front of it, the guard inside
    counter(o, cx - iw / 2, cx + iw / 2, zi, zi + 0.5, "#1a1a1e", "#3a3a40");
    for (const s of [-1, 1]) counter(o, Math.min(cx + s * iw / 2, cx + s * (iw / 2 - 0.45)), Math.max(cx + s * iw / 2, cx + s * (iw / 2 - 0.45)), zi + 0.55, zi + 1.7, "#1a1a1e", "#3a3a40");
    for (const s of iw > 3.4 ? [-1, 0, 1] : [-0.6, 0.6]) {
      const x = cx + s * iw * 0.26;
      o.box(x - 0.28, x + 0.28, 1.12, 1.45, zi + 0.3, zi + 0.34, "#18181c", nb); o.box(x - 0.05, x + 0.05, 1.05, 1.12, zi + 0.28, zi + 0.36, "#18181c", nb);
      o.box(x - 0.25, x + 0.25, 1.15, 1.42, zi + 0.34, zi + 0.345, "#3fa0c0", { glow: true, solid: false });
    }
    o.box(cx - iw * 0.3, cx + iw * 0.3, 0.5, 0.62, zi - 0.02, zi, "#c9a14a", nb);   // a brass band on the front
    o.spots.worker = [cx, zi + 1.05, Math.PI];
    // the lift bank on the back wall, its floor inlaid in darker stone
    const n = Math.max(2, Math.min(4, Math.floor((w - 6) / 3.6) + 1)), half = (n - 1) * 1.4;
    for (let k = 0; k < n; k++) liftDoors(o, "b", cx - half + k * 2.8);
    floorMat(o, cx - half - 1.4, cx + half + 1.4, d - 2.1, d - 0.1, "#8a847a");
    floorMat(o, cx - 1.3, cx + 1.3, 1.3, zi - 0.3, "#8a847a");
    // turnstiles across the way to the lifts
    if (d >= 15) {
      const zt = d - 3.3, span = Math.min(w / 2 - 1.2, half + 1.5);
      for (let x = cx - span; x <= cx + span + 0.01; x += span * 2 / Math.ceil(span * 2 / 1.3)) {
        o.box(x - 0.09, x + 0.09, 0, 0.98, zt, zt + 0.9, "#8a8e96", { tex: "steel" });
        o.quad([x - 0.08, 0.985, zt + 0.06], [x + 0.08, 0.985, zt + 0.06], [x + 0.08, 0.985, zt + 0.84], [x - 0.08, 0.985, zt + 0.84], o.C("#1a1a1e"));
      }
    }
    // the DIRECTORY, a tall board beside the lifts
    const bx = cx - half - 2.1;
    if (bx > 0.8) o.plaque("b", bx, 1.1, 1.5, 0.85, o.board(["DIRECTORY", "HARBOR LAW  2", "TIDE MUTUAL  4", "PORT AUTH.  7", "KEYS CPA  9"], { bg: "#1a1a1e", fg: "#e8e2d6", w: 80, h: 110, big: 12, small: 8 }));
    else o.plaque("l", zi, 1.1, 1.5, 0.85, o.board(["DIRECTORY", "HARBOR LAW  2", "TIDE MUTUAL  4", "PORT AUTH.  7", "KEYS CPA  9"], { bg: "#1a1a1e", fg: "#e8e2d6", w: 80, h: 110, big: 12, small: 8 }));
    // waiting areas: paired sofas on rugs either side, more of them down the big floors
    const edge = cx - iw / 2, len = Math.min(2.6, Math.max(1.6, edge - 2.1)), xl = Math.max(len / 2 + 0.55, edge * 0.45), rows = [3.7];
    if (d >= 18) rows.push(Math.max(10.2, Math.min(d - 8.6, d * 0.55)));
    for (const z of rows) for (const x of [xl, w - xl]) lounge(o, x, z, len, "#2a2a2e", "#5a6a7a");
    // columns down the wide floors, between the middle and the sofas; benches on the side walls
    if (w >= 16) for (let z = 5.5; z < d - 4.6; z += 5.6) for (const x of [cx - iw / 2 - 1.5, cx + iw / 2 + 1.5]) column(o, x, z);
    if (w >= 18) for (const wl of ["l", "r"]) {
      const S = offWall(o, wl);
      for (let z = 9; z + 2.2 < d - 3.5; z += 7.5) {
        S(z, z + 2.0, 0.38, 0.46, 0.2, 0.7, "#ffffff", { tex: "woodlight" });
        for (const u of [z + 0.12, z + 1.8]) S(u, u + 0.08, 0, 0.38, 0.25, 0.65, "#3a383c", nb);
        if (z === 9) plant(o, wl === "l" ? 0.45 : w - 0.45, z + 2.75);
      }
    }
    if (dx > 1.75) plant(o, 0.65, 1.2); if (w - dx > 1.75) plant(o, w - 0.65, 1.2); plant(o, 0.65, d - 0.8); plant(o, w - 0.65, d - 0.8);
  },

  // The garages. Salt Line Customs (the chop shop): painted bays, a 2-post lift with a car up on it, a car under a
  // cover. Pier 9 (honest work): the same lift, a skiff on its trailer and an outboard on a stand. Both: a tyre rack,
  // a pegboard over the bench, tool chests, drums, shop lights and the sign. Things go on whichever wall has room.
  garage(o) {
    const { w, d, H } = o, dx = o.door ?? w / 2, salt = /salt line/i.test(o.name || "Salt Line");
    let lane0 = dx - 1.3, lane1 = dx + 1.3;
    if (lane0 < 0.55) { lane1 += 0.55 - lane0; lane0 = 0.55; }
    if (lane1 > w - 0.55) { lane0 -= lane1 - (w - 0.55); lane1 = w - 0.55; }
    const RED = salt ? "#a62e22" : "#2a5a8a", STEEL = "#6e7278", TYRE = "#17171a", YEL = salt ? "#e0b838" : "#e8e4d8";
    // a low-poly car: body, cabin, glass band, lamps, four wheels (x0..x1 wide, z0..z1 long, sitting at y)
    const car = (cx, cz, y, paint, opt = {}) => {
      const L = 4.3, W = 1.8, z0 = cz - L / 2, z1 = cz + L / 2;
      o.box(cx - W / 2, cx + W / 2, y + 0.3, y + 0.86, z0, z1, paint, { solid: !!opt.solid });
      o.box(cx - W / 2 + 0.14, cx + W / 2 - 0.14, y + 0.86, y + 1.32, cz - 0.95, cz + 0.65, paint, { solid: false });
      o.box(cx - W / 2 + 0.12, cx + W / 2 - 0.12, y + 0.92, y + 1.22, cz - 0.9, cz + 0.6, "#1a2630", { solid: false });   // the glass band
      for (const s of [-1, 1]) {
        o.box(cx + s * 0.62 - 0.17, cx + s * 0.62 + 0.17, y + 0.56, y + 0.68, z1, z1 + 0.03, "#fff4d8", { solid: false, glow: !!opt.lit });
        o.box(cx + s * 0.62 - 0.17, cx + s * 0.62 + 0.17, y + 0.6, y + 0.7, z0 - 0.03, z0, "#7a1410", { solid: false });
        for (const wz of [z0 + 0.85, z1 - 0.85]) o.box(cx + s * (W / 2 - 0.02) - 0.13, cx + s * (W / 2 - 0.02) + 0.13, y, y + 0.62, wz - 0.31, wz + 0.31, TYRE, { solid: false });
      }
      o.box(cx - 0.4, cx + 0.4, y + 0.42, y + 0.6, z1, z1 + 0.025, "#0c0c0e", { solid: false });   // the grille
    };
    // the painted bays: lines on the floor either side of each bay
    const bay = (x0, x1) => { for (const x of [x0, x1 - 0.1]) o.box(x, x + 0.1, 0, 0.012, 2.4, d - 1.6, YEL, { solid: false }); };
    // the lift bay goes on whichever side of the walk-in lane has room for it (3.5 m plus a gap)
    const right = w - 0.4 - lane1, left = lane0 - 0.4;
    const lx = right >= left ? Math.min(w - 2.1, lane1 + 0.2 + right / 2) : Math.max(2.1, lane0 - 0.2 - left / 2);
    const lz = Math.min(d - 3.6, Math.max(5.2, d * 0.52));
    const liftOk = Math.max(right, left) > 3.9 && d > 7.5;
    if (liftOk) {
      bay(lx - 1.75, lx + 1.75);
      for (const s of [-1, 1]) {
        const px = lx + s * 1.33;
        o.box(px - 0.13, px + 0.13, 0, 3.6, lz - 0.16, lz + 0.16, RED, { tex: "steel" });   // the posts
        o.box(px - 0.2, px + 0.2, 0, 0.06, lz - 0.28, lz + 0.28, "#3a3c40", { tex: "steel", solid: false });   // base plates
        for (const k of [-1, 1]) o.box(Math.min(px, lx + s * 0.6), Math.max(px, lx + s * 0.6), 2.02, 2.1, lz + k * 0.95 - 0.06, lz + k * 0.95 + 0.06, "#44484e", { tex: "steel", solid: false });   // the arms
      }
      o.box(lx - 1.2, lx + 1.2, 3.6, 3.7, lz - 0.1, lz + 0.1, RED, { tex: "steel", solid: false });   // the cross beam
      car(lx, lz, 2.1, salt ? "#2f5d8c" : "#c8b898", { lit: false });
      // the control box, bolted to the face of the post, with its lever and lamp
      o.box(lx + 1.45, lx + 1.55, 1.05, 1.5, lz - 0.1, lz + 0.14, "#d8a028", { solid: false }); o.box(lx + 1.55, lx + 1.6, 1.22, 1.27, lz - 0.02, lz + 0.03, "#1a1a1e", { solid: false }); o.box(lx + 1.55, lx + 1.56, 1.38, 1.43, lz + 0.05, lz + 0.1, "#60e080", { glow: true, solid: false });
    }
    // the wall things: each to the side whose wall the lift leaves free, mirrored there
    const clearL = Math.min(lane0, liftOk && lx < w / 2 ? lx - 1.75 : lane0), clearR = w - Math.max(lane1, liftOk && lx > w / 2 ? lx + 1.75 : lane1);
    const on = (right) => ({ x: (a) => (right ? w - a : a), box: (x0, x1, ...rest) => o.box(right ? w - x1 : x0, right ? w - x0 : x1, ...rest) });
    const A = on(clearL < 1.3 && clearR > clearL), C2 = on(clearL < 1.3 && clearR > clearL ? false : true), aw = clearL < 1.3 && clearR > clearL ? clearR : clearL;
    // the tyre rack near the door: a steel frame, tyres stacked on its shelves
    if (aw > 1.3 && d > 7) {
      A.box(0.3, 1.05, 0, 0.05, 2.8, 6.2, STEEL, { tex: "steel", solid: false });
      for (const y of [0.9, 1.8]) A.box(0.3, 1.05, y, y + 0.05, 2.8, 6.2, STEEL, { tex: "steel", solid: false });
      for (const z of [2.8, 4.45, 6.15]) A.box(0.3, 1.05, 0, 2.3, z, z + 0.05, STEEL, { tex: "steel" });
      for (const y of [0.056, 0.956, 1.856]) for (let z = 2.95; z < 6.05; z += 0.68) A.box(0.38, 0.97, y, y + 0.62, z, z + 0.24, TYRE, { solid: false });
    }
    // the pegboard of tools on the back wall, a bench under it with a vise and a parts tray
    if (aw > 2.2) {
      const x1 = Math.min(aw - 0.35, 4.2), t = [A.x(0.5), A.x(x1)].sort((a, b) => a - b);
      table4(o, t[0], t[1], d - 1.0, d - 0.3, 0.92, "#787c82", "#343840", "steel");
      A.box(0.5, x1, 1.15, 2.35, d - 0.12, d - 0.06, "#b89a6a", { solid: false });   // the pegboard
      for (let x = 0.7; x < x1 - 0.2; x += 0.34) { const tall = ((x * 7) | 0) % 2; A.box(x - 0.03, x + 0.03, 1.4 + tall * 0.3, 1.9 + tall * 0.3, d - 0.16, d - 0.12, tall ? "#c03a2e" : "#2a2c30", { solid: false }); }
      A.box(0.8, 1.0, 0.92, 1.08, d - 0.85, d - 0.6, "#3a5a8a", { solid: false });   // the vise
      A.box(x1 - 0.7, x1 - 0.2, 0.92, 0.98, d - 0.8, d - 0.45, "#8a8d92", { tex: "steel", solid: false });
    }
    // drums: oil and coolant, in the back corner by the bench
    if (aw > 1.8 && d > 8) for (const [x, z, c] of [[0.7, d - 1.9, "#2a4a8a"], [1.35, d - 1.9, "#8a2a2a"], [0.7, d - 2.55, "#2a5a3a"]]) A.box(x - 0.28, x + 0.28, 0, 0.88, z - 0.28, z + 0.28, c, { tex: "steel" });
    // red tool chests and a compressor on the other wall
    if (d > 6) {
      C2.box(0.35, 1.0, 0, 1.15, 2.6, 3.6, RED, { tex: "steel" });
      C2.box(0.37, 0.98, 1.15, 1.6, 2.62, 3.58, salt ? "#8c2620" : "#1f4a70", { tex: "steel", solid: false });
      C2.box(0.4, 0.95, 0, 0.75, 4.0, 5.1, "#d8a028", { tex: "steel" });   // compressor tank
    }
    // the second bay, in the widest floor left: Salt Line's under a fitted grey cover, Pier 9's a skiff on a trailer
    const gaps = liftOk ? [[1.2, Math.min(lane0, lx - 1.75)], [Math.max(1.2, lx + 1.75), lane0], [lane1, Math.min(w - 1.2, lx - 1.75)], [Math.max(lane1, lx + 1.75), w - 1.2]] : [[1.2, lane0], [lane1, w - 1.2]];
    const gap = gaps.sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0];
    if (gap[1] - gap[0] > 2.8 && d > 9) {
      const cx = (gap[0] + gap[1]) / 2, cz = Math.min(d - 3.6, lz + 0.4);
      bay(cx - 1.35, cx + 1.35);
      if (salt) {
        o.box(cx - 0.96, cx + 0.96, 0, 0.9, cz - 2.2, cz + 2.2, "#8c9096", { tex: "concrete" });
        o.box(cx - 0.8, cx + 0.8, 0.9, 1.36, cz - 1.0, cz + 0.7, "#7c8086", { tex: "concrete", solid: false });
      } else {
        o.box(cx - 0.75, cx + 0.75, 0.55, 1.05, cz - 1.7, cz + 1.1, "#e8e4d8");   // hull, gunwale stripe, bow
        o.box(cx - 0.77, cx + 0.77, 0.92, 0.98, cz - 1.72, cz + 1.12, "#2a5a8a", { solid: false });
        o.box(cx - 0.5, cx + 0.5, 0.6, 1.02, cz + 1.1, cz + 1.7, "#e8e4d8"); o.box(cx - 0.22, cx + 0.22, 0.66, 1.0, cz + 1.7, cz + 2.1, "#e8e4d8");
        o.box(cx - 0.62, cx + 0.62, 1.05, 1.1, cz - 0.7, cz - 0.4, "#8a6a44", { tex: "woodlight", solid: false });
        for (const s of [-1, 1]) { o.box(cx + s * 0.68 - 0.09, cx + s * 0.68 + 0.09, 0, 0.5, cz - 0.85, cz - 0.35, TYRE, { solid: false }); o.box(cx + s * 0.45 - 0.04, cx + s * 0.45 + 0.04, 0.42, 0.55, cz - 1.7, cz + 1.3, STEEL, { tex: "steel", solid: false }); }
        o.box(cx - 0.04, cx + 0.04, 0.4, 0.48, cz + 1.3, cz + 2.5, STEEL, { tex: "steel", solid: false }); o.box(cx - 0.03, cx + 0.03, 0, 0.4, cz + 2.4, cz + 2.46, STEEL, { solid: false });
        // the outboard off her, clamped to a stand by the stern
        const ez = cz - 2.45;
        o.box(cx - 0.22, cx + 0.22, 0, 0.8, ez - 0.2, ez + 0.2, "#6e7278", { tex: "steel" });
        o.box(cx - 0.17, cx + 0.17, 1.0, 1.36, ez - 0.24, ez + 0.14, "#1a1a1e", { solid: false }); o.box(cx - 0.05, cx + 0.05, 0.3, 1.0, ez - 0.32, ez - 0.22, "#3a3c40", { solid: false }); o.box(cx - 0.16, cx + 0.16, 0.34, 0.38, ez - 0.36, ez - 0.2, "#c8c8cc", { solid: false });
      }
    }
    // hanging shop lights over the walk-in lane and the lift: long bright tubes on chains
    for (const [x, z0, z1] of [[(lane0 + lane1) / 2, 3, d - 2.5], ...(liftOk ? [[lx, lz - 1.8, lz + 1.8]] : [])]) {
      if (z1 - z0 < 1.5) continue;
      o.box(x - 0.09, x + 0.09, H - 0.82, H - 0.74, z0, z1, "#f4f8ff", { glow: true, solid: false });
      o.box(x - 0.14, x + 0.14, H - 0.74, H - 0.68, z0, z1, "#3a3c40", { solid: false });
      for (const z of [z0 + 0.2, z1 - 0.2]) o.box(x - 0.01, x + 0.01, H - 0.68, H, z - 0.01, z + 0.01, "#2a2a2e", { solid: false });
    }
    // the sign on the back wall, with a glowing rule under it
    o.plaque("b", w / 2, Math.min(4.2, w - 1.2), 0.8, 2.9, o.board(salt ? ["SALT LINE CUSTOMS", "PAINT · WHEELS · NO QUESTIONS"] : ["PIER 9 GARAGE", "MARINE · AUTO · HONEST RATES"], { bg: salt ? "#1c2022" : "#e8e4d8", fg: salt ? "#e8c438" : "#1a3a5a", big: 12 }), true);
    o.box(w / 2 - Math.min(2.1, w / 2 - 0.6), w / 2 + Math.min(2.1, w / 2 - 0.6), 2.72, 2.78, d - 0.1, d - 0.04, salt ? YEL : "#4ac0e0", { glow: true, solid: false });
    o.spots.worker = [(lane0 + lane1) / 2, Math.max(3.6, d - 2.0), Math.PI];
  },

  // a storage shed: rows of pallet racking in bays you can see into, aisles to walk (the door's, the middle one with
  // the sign at the end of it, a gap across any long run), steel trusses on wall columns, a forklift by the door
  warehouse(o) {
    const { w, d, H, R } = o, dx = o.door ?? w / 2, nb = { solid: false };
    let lane0 = dx - 1.2, lane1 = dx + 1.2;
    if (lane0 < 0.55) { lane1 += 0.55 - lane0; lane0 = 0.55; }
    if (lane1 > w - 0.55) { lane0 -= lane1 - (w - 0.55); lane1 = w - 0.55; }
    const lanes = [[lane0, lane1], [w / 2 - 1.25, w / 2 + 1.25]].sort((a, b) => a[0] - b[0]);
    if (lanes[1][0] - lanes[0][1] < 1.6) lanes.splice(0, 2, [lanes[0][0], Math.max(lanes[0][1], lanes[1][1])]);   // too close for a rack between: one wide aisle
    const runs = [];
    let at = 0.55;
    for (const [a, b] of [...lanes, [w - 0.55, w]]) {
      const end = a, len = end - at;
      if (len > 9) { const m = at + len / 2; runs.push([at, m - 0.75], [m + 0.75, end]); }
      else if (len > 1.3) runs.push([at, end]);
      at = Math.max(at, b);
    }
    const pitch = d > 24 ? 3.7 : 3.2, bayW = w > 22 ? 1.6 : 1.4;
    const KINDS = [["#d8c8a8", "crate"], ["#c8b088", "crate"], ["#a8b4bc", "crate"], ["#b89060", null], ["#7a8a9a", null]];
    const load = (x0, x1, y, h, z) => {
      const [c, t] = KINDS[(R() * KINDS.length) | 0]; o.box(x0, x1, y, y + h, z + 0.08, z + 1.07, c, t ? { tex: t, uvs: 0.9, solid: false } : nb);
      if (!t) o.quad([x0, y + h * 0.55, z + 0.07], [x1, y + h * 0.55, z + 0.07], [x1, y + h * 0.66, z + 0.07], [x0, y + h * 0.66, z + 0.07], o.C("#5a4a34"), { zf: false });   // a strap round a wrapped one
    };
    for (let z = 3.6; z + 1.2 < d - 1.3; z += pitch) for (const [x0, x1] of runs) {
      o.box(x0, x1, 0, 0.12, z, z + 1.15, "#907050", { tex: "crate", uvs: 0.9 });   // the pallets
      for (const f of [z + 0.015, z + 1.135]) o.quad([x0, 1.55, f], [x1, 1.55, f], [x1, 1.65, f], [x0, 1.65, f], o.C("#d07028"), { sub: 2, zf: false });   // the upper beams, front and back
      const n = Math.max(1, Math.round((x1 - x0) / bayW)), bw = (x1 - x0) / n;
      for (let k = 0; k <= n; k += k + 2 > n && k < n ? n - k : 2) {   // uprights every other bay and at the ends
        const x = Math.min(x1 - 0.07, x0 + k * bw);
        for (const f of [z + 0.02, z + 1.13]) o.quad([x, 0.12, f], [x + 0.07, 0.12, f], [x + 0.07, 2.9, f], [x, 2.9, f], o.C("#2f5d8c"), { zf: false });
      }
      for (let k = 0; k < n; k++) {
        const a = x0 + k * bw + 0.11, b = x0 + (k + 1) * bw - 0.07;
        if (R() < 0.86) load(a, b, 0.02, 0.75 + R() * 0.7, z);
        if (R() < 0.42) load(a, b, 1.65, 0.55 + R() * 0.55, z);
      }
    }
    // trusses across the roof, each on a column at both walls
    for (let z = 4.9; z < d - 1; z += pitch * 2) {
      o.box(0.02, w - 0.02, H - 0.75, H - 0.65, z - 0.06, z + 0.06, "#5a5e66", { tex: "steel", solid: false });
      o.box(0.02, w - 0.02, H - 0.16, H - 0.08, z - 0.05, z + 0.05, "#5a5e66", { tex: "steel", solid: false });
      const n = Math.round((w - 0.1) / 1.6), s = (w - 0.1) / n;
      for (let k = 0; k < n; k++) {
        const a = 0.05 + k * s, up = k % 2, y0 = H - (up ? 0.16 : 0.65), y1 = H - (up ? 0.65 : 0.16);
        o.quad([a, y0 - 0.04, z], [a + s, y1 - 0.04, z], [a + s, y1 + 0.04, z], [a, y0 + 0.04, z], o.C("#5a5e66"), { zf: false });
      }
      for (const x of [0.02, w - 0.27]) o.box(x, x + 0.25, 0, H - 0.75, z - 0.12, z + 0.12, "#6e7278", { tex: "steel" });
    }
    // lines painted down the aisles
    for (const [a, b] of lanes) for (const x of [a + 0.02, b - 0.1]) floorMat(o, x, x + 0.08, 2.9, d - 1.2, "#e0b838", 0.016);
    // by the door, on the side away from it: a forklift and a drum or two
    const fx = dx > w / 2 ? 2.4 : w - 2.4, TY = "#17171a", YE = "#e0a020";
    o.box(fx - 0.6, fx + 0.6, 0.18, 0.85, 1.1, 2.5, YE);
    o.box(fx - 0.6, fx + 0.6, 0.85, 1.2, 1.1, 1.55, YE, nb); o.box(fx - 0.25, fx + 0.25, 0.85, 1.05, 1.65, 2.0, TY, nb);
    for (const x of [fx - 0.55, fx + 0.49]) { for (const z of [1.6, 2.4]) o.box(x, x + 0.06, 0.85, 2.05, z, z + 0.06, TY, nb); o.box(x, x + 0.06, 0, 2.3, 2.55, 2.63, "#3a3c40", nb); o.box(x - 0.1, x + 0.16, 0, 0.45, 1.2, 1.65, TY, nb); o.box(x - 0.1, x + 0.16, 0, 0.38, 2.0, 2.35, TY, nb); }
    o.box(fx - 0.6, fx + 0.6, 2.05, 2.1, 1.6, 2.46, TY, nb);
    for (const x of [fx - 0.38, fx + 0.26]) o.box(x, x + 0.12, 0.04, 0.09, 2.63, 3.25, "#8a8d92", nb);
    for (const [k, c] of [[0, "#2a4a8a"], [1, "#8a2a2a"]]) { const x = fx + (dx > w / 2 ? -1.45 + k * 0.1 : 1.45 - k * 0.1); o.box(x - 0.28, x + 0.28, 0, 0.88, 0.7 + k * 0.65, 1.26 + k * 0.65, c, { tex: "steel" }); }
    o.plaque("b", w / 2, Math.min(3.8, w - 1.2), 0.8, 2.6, o.board(["PORT SALT STORAGE", "KEEP AISLES CLEAR"], { bg: "#1c2022", fg: "#e0b040" }));
  },

  hall(o) {
    const { w, d, H } = o, dx = o.door ?? w / 2, B = (...a) => o.box(...a), nb = { solid: false };
    B(w / 2 - 2.4, w / 2 + 2.4, 0, 0.45, d - 2.4, d - 0.4, "#5a3c28", { tex: "wooddark" });
    B(w / 2 - 2.45, w / 2 + 2.45, 0.39, 0.46, d - 2.45, d - 2.4, "#c9a14a", nb);
    B(w / 2 - 0.38, w / 2 + 0.38, 0.45, 1.48, d - 2.1, d - 1.5, "#6a4a32", { tex: "wooddark", solid: false });
    // FIXED: grounded benches with real legs on both sides of center aisle
    for (let z = 3.2; z < d - 3.6; z += 1.9) {
      for (const [bx0, bx1] of [[0.6, Math.max(1.8, dx - 1.3)], [Math.min(w - 1.8, dx + 1.3), w - 0.6]]) {
        if (bx1 - bx0 < 1.2) continue;
        table4(o, bx0, bx1, z, z + 0.48, 0.48, "#6a4a32", "#3a2414", "wooddark");
        B(bx0, bx1, 0.66, 0.96, z - 0.05, z, "#6a4a32", { tex: "wooddark", solid: false });   // the backrest, on two uprights
        for (const x of [bx0 + 0.06, bx1 - 0.11]) B(x, x + 0.05, 0.48, 0.66, z - 0.045, z - 0.005, "#3a2414", nb);
        const n = Math.max(1, Math.min(3, Math.floor((bx1 - bx0) / 1.2)));
        for (let k = 0; k < n; k++) o.act("sit", bx0 + (k + 0.5) * (bx1 - bx0) / n, z + 0.24, { y: 0.42, seat: 0.48, face: 0, does: "wait" });
      }
    }
    // the local's colours: banners down the side walls and either side of the stage, a flag, a mic for the floor
    for (let z = 3.5, k = 0; z < d - 3; z += 3.8, k++) for (const x of [0.026, w - 0.046]) { B(x, x + 0.02, 1.55, 3.05, z, z + 0.9, k % 2 ? "#1e3a5a" : "#8a2a22", nb); B(x - 0.006, x + 0.026, 3.05, 3.12, z - 0.05, z + 0.95, "#c9a14a", nb); }
    for (const x of [w / 2 - 3.6, w / 2 + 2.6]) { B(x, x + 1.0, 1.2, 3.0, d - 0.05, d - 0.03, "#8a2a22", nb); B(x + 0.3, x + 0.7, 1.9, 2.3, d - 0.056, d - 0.05, "#e8c458", nb); }
    B(w / 2 + 1.9, w / 2 + 1.94, 0.45, 2.5, d - 1.0, d - 0.96, "#c9a14a", nb); B(w / 2 + 1.35, w / 2 + 1.9, 1.85, 2.45, d - 0.99, d - 0.97, "#2a4a8a", nb);
    const zs = d - 2.95;   // whoever has the floor stands in front of the stage
    B(w / 2 + 0.42, w / 2 + 0.45, 0, 1.45, zs - 0.015, zs + 0.015, "#2a2a2e", nb); B(w / 2 + 0.34, w / 2 + 0.45, 1.45, 1.53, zs - 0.03, zs + 0.03, "#1a1a1e", nb);
    o.plaque("b", w / 2, Math.min(3.4, w - 1.2), 0.65, 2.6, o.board(["LONGSHORE HALL", "LOCAL 412 · VELA KEYS"], { bg: "#202834", fg: "#e8c458", border: "#c9a14a", big: 15, small: 9 }));
    o.spots.worker = [w / 2, zs, Math.PI];
  },

  theatre(o) {
    const { w, d, H } = o, dx = o.door ?? w / 2, B = (...a) => o.box(...a), nb = { solid: false };
    // Cinema screen on back wall: 16:9, as tall as the house allows
    const sy0 = 0.95, sy1 = Math.min(H - 0.4, 4.4), sw = Math.min(w - 2.6, (sy1 - sy0) * 16 / 9), s0 = w / 2 - sw / 2, s1 = w / 2 + sw / 2;
    B(s0 - 0.18, s1 + 0.18, sy0 - 0.15, sy1 + 0.1, d - 0.16, d - 0.04, "#141418");
    o.tv(s0, s1, sy0, sy1, d - 0.18, d - 0.16, "-z", "cinema");
    // pleated drapes from the screen to the side walls, a pelmet across the top
    for (const [x0, x1] of [[0.03, s0 - 0.2], [s1 + 0.2, w - 0.03]]) {
      const n = Math.ceil((x1 - x0) / 0.5), p = (x1 - x0) / n;
      for (let i = 0; i < n; i++) B(x0 + i * p, x0 + (i + 1) * p, 0.02, H - 0.34, d - (i % 2 ? 0.2 : 0.11), d - 0.05, "#8a1e24", { solid: false, shade: i % 2 ? 1.1 : 0.7, tex: "fabric" });
    }
    B(0.02, w - 0.02, H - 0.34, H - 0.02, d - 0.26, d - 0.04, "#5a1218", { tex: "fabric", solid: false });
    // Concession stand at front-left, with the popper on it
    if (dx > 2.8) {
      const x1 = Math.min(2.3, dx - 1.1);
      counter(o, 0.5, x1, 1.8, 2.55, "#8a2224", "#4a1c1e");
      B(0.65, 1.15, 1.05, 1.2, 1.95, 2.4, "#b82a24", nb); B(0.68, 1.12, 1.2, 1.55, 1.98, 2.37, "#ffd060", { glow: true, solid: false }); B(0.63, 1.17, 1.55, 1.66, 1.93, 2.42, "#b82a24", nb);
      for (let x = 1.3; x < x1 - 0.2; x += 0.24) B(x, x + 0.14, 1.05, 1.27, 2.0, 2.14, "#e8e2d6", nb);
    }
    // one-sheets down the side walls
    for (let z = 4.8, k = 0; z < d - 4; z += 4.2, k++) for (const x of [0.026, w - 0.046]) {
      B(x, x + 0.02, 1.5, 2.9, z, z + 1.0, "#c9a14a", nb);
      B(x - 0.012, x + 0.032, 1.58, 2.82, z + 0.08, z + 0.92, ["#2f5d8c", "#c25a2a", "#3f7a5a", "#7a2a5a"][(k + (x > 1 ? 2 : 0)) % 4], nb);
      B(x - 0.024, x + 0.044, 1.68, 1.9, z + 0.14, z + 0.86, "#f4e9d2", nb);
    }
    // Raked cinema seating rows on tiered dark risers! Rows far enough apart to walk along between
    let rowIdx = 0;
    for (let z = 4.4; z < d - 3.4; z += 1.6, rowIdx++) {
      const rise = Math.max(0, (5 - rowIdx) * 0.08);
      for (const [rx0, rx1] of [[1.2, Math.max(2.6, dx - 0.9)], [Math.min(w - 2.6, dx + 0.9), w - 1.2]]) {
        if (rx1 - rx0 < 1.1) continue;
        if (rise > 0.01) B(rx0 - 0.1, rx1 + 0.1, 0, rise, z - 0.08, z + 0.5, "#26181c", nb);
        B(rx0, rx1, rise, rise + 0.46, z, z + 0.48, "#781c22", { tex: "fabric" });
        const n = Math.max(1, Math.round((rx1 - rx0) / 0.9)), p = (rx1 - rx0) / n;
        for (let i = 0; i < n; i++) B(rx0 + i * p + 0.04, rx0 + (i + 1) * p - 0.04, rise + 0.46, rise + 0.98, z - 0.04, z + 0.12, "#8a2228", { tex: "fabric", solid: false });   // a back per seat
        B(rx0 < dx ? rx1 + 0.004 : rx0 - 0.03, rx0 < dx ? rx1 + 0.03 : rx0 - 0.004, rise + 0.06, rise + 0.12, z + 0.18, z + 0.3, "#ffc870", { glow: true, solid: false });   // aisle light
        const m = Math.max(1, Math.min(4, Math.floor((rx1 - rx0) / 1.8)));
        for (let i = 0; i < m; i++) o.act("sit", rx0 + (i + 0.5) * (rx1 - rx0) / m, z + 0.25, { y: rise + 0.42, seat: rise + 0.48, rise, face: 0, does: "watch" });
      }
    }
    o.spots.worker = [dx > 2.8 ? 1.4 : w - 1.2, 3.1, Math.PI];
  }
};

/* ---------------- homes, lobbies and sheds (their builders are in FURNISH above) ---------------- */
// boxes laid out off a wall: u runs along it (x on the front and back, z on the sides), v comes out into the room
function offWall(o, wall) {
  return (u0, u1, y0, y1, v0, v1, col, opt) => {
    if (wall === "b") o.box(u0, u1, y0, y1, o.d - v1, o.d - v0, col, opt);
    else if (wall === "f") o.box(u0, u1, y0, y1, v0, v1, col, opt);
    else if (wall === "l") o.box(v0, v1, y0, y1, u0, u1, col, opt);
    else o.box(o.w - v1, o.w - v0, y0, y1, u0, u1, col, opt);
  };
}
// a rug or painted floor: lit on a grid, so a big one takes the lamps like the floor under it
function floorMat(o, x0, x1, z0, z1, col, y = 0.012) {
  if (x1 - x0 > 0.05 && z1 - z0 > 0.05) o.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], o.C(col), { sub: 1.4 });
}
// four coastal prints on one small canvas, so any number of them in a room is a single draw call
let ART = null;
function coastArt() {
  if (ART) return ART;
  const c = document.createElement("canvas"); c.width = 128; c.height = 96; const g = c.getContext("2d");
  const rect = (col, x, y, w, h) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
  const disc = (col, x, y, r) => { g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, 6.3); g.fill(); };
  const tri = (col, ...p) => { g.fillStyle = col; g.beginPath(); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.fill(); };
  const scene = (k, draw) => { g.save(); g.translate((k % 2) * 64, (k >> 1) * 48); g.beginPath(); g.rect(0, 0, 64, 48); g.clip(); draw(); g.strokeStyle = "#f4f0e6"; g.lineWidth = 6; g.strokeRect(0, 0, 64, 48); g.restore(); };
  scene(0, () => { rect("#f0a060", 0, 0, 64, 28); rect("#e8785a", 0, 14, 64, 14); disc("#ffe2a0", 40, 25, 10); rect("#2a5a7a", 0, 28, 64, 20); for (let y = 31; y < 44; y += 4) rect("#f0c080", 34 - (y - 31), y, 12 + (y - 31) * 2, 1); });
  scene(1, () => { rect("#a8d4e0", 0, 0, 64, 30); rect("#2f7f9a", 0, 30, 64, 18); tri("#f4f0e6", 30, 8, 30, 30, 48, 30); tri("#c8402e", 28, 12, 28, 30, 16, 30); rect("#4a3424", 29, 8, 2, 24); tri("#4a3424", 14, 32, 50, 32, 42, 38); for (const x of [6, 22, 46]) rect("#a8d4e0", x, 40, 9, 1); });
  scene(2, () => { rect("#7ac0d0", 0, 0, 64, 34); rect("#e8d0a0", 0, 34, 64, 14); rect("#8a5a36", 22, 16, 4, 24); for (const [x, y] of [[8, 16], [12, 6], [28, 4], [42, 12], [38, 22]]) tri("#2f6a3a", 24, 17, x, y, (x + 24) / 2, y - 3); disc("#fff0c0", 52, 10, 5); });
  scene(3, () => { rect("#1d2a4a", 0, 0, 64, 32); rect("#16324a", 0, 32, 64, 16); tri("#ffe8a0", 24, 12, 64, 2, 64, 24); tri("#5a6a5a", 4, 40, 40, 40, 24, 30); for (let k = 0; k < 4; k++) rect(k % 2 ? "#c8402e" : "#f4f0e6", 19 + k * 0.5, 14 + k * 5, 10 - k, 5); rect("#ffd870", 21, 9, 6, 5); for (const [x, y] of [[8, 8], [46, 28], [56, 36], [12, 22]]) rect("#f4f0e6", x, y, 1, 1); });
  ART = new THREE.CanvasTexture(c); ART.colorSpace = THREE.SRGBColorSpace; ART.magFilter = THREE.LinearFilter; ART.minFilter = THREE.LinearMipmapLinearFilter;
  return ART;
}
// one of them framed on a wall: face is the way it looks, p the wall's surface, at its middle along the wall, y its foot
function coastPrint(o, face, p, at, y, bw, v) {
  const bh = bw * 0.75, s = face[0] === "+" ? 1 : -1, t = p + s * 0.035, a0 = at - bw / 2, a1 = at + bw / 2, k = ((v % 4) + 4) % 4;
  const f0 = Math.min(p + s * 0.005, p + s * 0.03), f1 = Math.max(p + s * 0.005, p + s * 0.03);
  if (face[1] === "x") o.box(f0, f1, y - 0.03, y + bh + 0.03, a0 - 0.03, a1 + 0.03, "#4a3424", { solid: false });
  else o.box(a0 - 0.03, a1 + 0.03, y - 0.03, y + bh + 0.03, f0, f1, "#4a3424", { solid: false });
  const u0 = (k % 2) / 2, u1 = u0 + 0.5, v0 = k < 2 ? 0.5 : 0, v1 = v0 + 0.5;
  const [l, r] = face === "+x" || face === "-z" ? [a1, a0] : [a0, a1];   // the viewer's left and right
  const P = (a, h) => (face[1] === "x" ? [t, h, a] : [a, h, t]);
  o.quad(P(l, y), P(r, y), P(r, y + bh), P(l, y + bh), o.C("#ffffff"), { tex: "coastart", map: coastArt(), uv: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] });
}
// a made bed, its head against the back wall at zh: frame, mattress, cover, pillows, headboard, a lamp table each side
function bed(o, x, zh, bw, cover) {
  const x0 = x - bw / 2, x1 = x + bw / 2, z1 = zh - 0.1, z0 = z1 - 2.0, nb = { solid: false };
  o.box(x0 - 0.03, x1 + 0.03, 0, 1.08, z1, zh - 0.02, "#ffffff", { tex: "wooddark" });
  o.box(x0, x1, 0.04, 0.3, z0, z1, "#ffffff", { tex: "wooddark" });
  o.box(x0 + 0.03, x1 - 0.03, 0.3, 0.48, z0 + 0.03, z1, "#f2ede2", nb);
  o.box(x0, x1, 0.44, 0.53, z0, z1 - 0.58, cover, { tex: "fabric", uvs: 3, solid: false });
  o.box(x0 + 0.01, x1 - 0.01, 0.53, 0.545, z1 - 0.74, z1 - 0.58, "#f4f0e6", nb);
  for (const s of [-1, 1]) o.box(x + s * bw / 4 - bw / 5, x + s * bw / 4 + bw / 5, 0.48, 0.62, z1 - 0.46, z1 - 0.06, "#fbf8f0", { tex: "fabric", uvs: 4, solid: false });
  for (const s of [-1, 1]) {
    const n = x + s * (bw / 2 + 0.3);
    if (n < 0.24 || n > o.w - 0.24) continue;
    o.box(n - 0.21, n + 0.21, 0, 0.5, zh - 0.46, zh - 0.02, "#ffffff", { tex: "woodlight" });
    o.box(n - 0.03, n + 0.03, 0.5, 0.7, zh - 0.27, zh - 0.21, "#c9a14a", nb); o.box(n - 0.11, n + 0.11, 0.7, 0.9, zh - 0.35, zh - 0.13, "#ffe2a8", { glow: true, solid: false });
  }
}
// a kitchen run off a wall from a0 to a1: toe kick, cabinets, worktop, sink, hob, cupboards above, a fridge at one end
function kitchen(o, wall, a0, a1, fridge) {   // fridge: -1 at the a0 end, 1 at the a1 end
  const B = offWall(o, wall), nb = { solid: false };
  const f0 = fridge < 0 ? a0 : a1 - 0.72, c0 = fridge < 0 ? a0 + 0.75 : a0, c1 = fridge > 0 ? a1 - 0.75 : a1;
  B(f0, f0 + 0.72, 0, 1.82, 0.02, 0.66, "#e8e8e4"); B(f0 + 0.01, f0 + 0.71, 1.17, 1.19, 0.66, 0.667, "#8a8e96", nb);
  const hx = fridge < 0 ? f0 + 0.6 : f0 + 0.08; B(hx, hx + 0.04, 0.7, 1.1, 0.66, 0.69, "#9a9aa0", nb); B(hx, hx + 0.04, 1.3, 1.6, 0.66, 0.69, "#9a9aa0", nb);
  B(c0 + 0.02, c1 - 0.02, 0, 0.1, 0.04, 0.52, "#2a2018", nb);
  B(c0, c1, 0.1, 0.88, 0.02, 0.6, "#ffffff", { tex: "woodlight" });
  for (let x = c0 + 0.6; x < c1 - 0.2; x += 0.6) B(x - 0.008, x + 0.008, 0.13, 0.85, 0.6, 0.606, "#5a3a22", nb);
  for (let x = c0 + 0.45; x < c1 - 0.1; x += 0.6) B(x, x + 0.05, 0.66, 0.78, 0.6, 0.625, "#c9a14a", nb);
  B(c0, c1 + 0.01, 0.88, 0.93, 0.01, 0.64, "#e8e2d6", { tex: "steel", solid: false });
  B(c0 + 0.2, c0 + 0.72, 0.93, 0.938, 0.14, 0.5, "#5a5e66", { tex: "steel", solid: false }); B(c0 + 0.44, c0 + 0.48, 0.93, 1.16, 0.06, 0.1, "#c8c8cc", nb);
  if (c1 - c0 > 1.5) { B(c1 - 0.72, c1 - 0.14, 0.93, 0.945, 0.1, 0.54, "#1a1a1e", nb); B(c1 - 0.6, c1 - 0.36, 0.945, 1.07, 0.18, 0.42, "#a62e22", nb); }
  B(c0, c1, 1.45, 2.15, 0.02, 0.34, "#ffffff", { tex: "woodlight", solid: false });
  for (let x = c0 + 0.6; x < c1 - 0.2; x += 0.6) B(x - 0.008, x + 0.008, 1.48, 2.12, 0.34, 0.346, "#5a3a22", nb);
}
function wardrobe(o, wall, u0, u1, h = 2.05) {
  const B = offWall(o, wall), nb = { solid: false }, m = (u0 + u1) / 2;
  B(u0, u1, 0, h, 0.02, 0.56, "#ffffff", { tex: "wooddark" });
  B(m - 0.008, m + 0.008, 0.08, h - 0.06, 0.56, 0.567, "#2a1a0e", nb);
  for (const s of [-1, 1]) B(m + s * 0.08 - 0.012, m + s * 0.08 + 0.012, h * 0.46, h * 0.56, 0.56, 0.59, "#c9a14a", nb);
}
function bookshelf(o, wall, u0, u1) {
  const B = offWall(o, wall), nb = { solid: false };
  B(u0, u0 + 0.04, 0, 1.7, 0.02, 0.32, "#ffffff", { tex: "wooddark" }); B(u1 - 0.04, u1, 0, 1.7, 0.02, 0.32, "#ffffff", { tex: "wooddark" });
  B(u0, u1, 0, 1.7, 0.02, 0.32, "#000", { skip: true });
  for (let y = 0.1; y <= 1.66; y += 0.39) {
    B(u0 + 0.04, u1 - 0.04, y, y + 0.03, 0.02, 0.32, "#ffffff", { tex: "wooddark", solid: false });
    if (y > 1.5) continue;
    for (let u = u0 + 0.07; u < u1 - 0.2;) { const t = 0.08 + o.R() * 0.16; B(u, Math.min(u1 - 0.07, u + t), y + 0.03, y + 0.21 + o.R() * 0.12, 0.05, 0.26, ["#6a1a1a", "#1a3a6a", "#2a4a2a", "#8a6a2a", "#4a3a5a", "#d8d0c0"][(o.R() * 6) | 0], nb); u += t + (o.R() < 0.25 ? 0.14 : 0.015); }
  }
}
// a lift on a wall: steel surround, two brushed doors, the floor light over them and a call panel beside
function liftDoors(o, wall, at) {
  const B = offWall(o, wall), nb = { solid: false };
  B(at - 0.86, at + 0.86, 0, 2.52, 0.005, 0.05, "#6a6e76", { tex: "steel", solid: false });
  for (const s of [-1, 1]) B(at + s * 0.36 - 0.35, at + s * 0.36 + 0.35, 0, 2.2, 0.05, 0.075, "#d0d4da", { tex: "steel", solid: false });
  B(at - 0.012, at + 0.012, 0, 2.2, 0.075, 0.08, "#2a2c30", nb);
  B(at - 0.26, at + 0.26, 2.29, 2.45, 0.05, 0.065, "#141418", nb); B(at - 0.14, at - 0.04, 2.33, 2.41, 0.065, 0.07, "#ffb040", { glow: true, solid: false }); B(at + 0.04, at + 0.14, 2.33, 2.41, 0.065, 0.07, "#5a3a14", nb);
  B(at + 0.97, at + 1.12, 0.95, 1.38, 0.005, 0.035, "#d8d8dc", { tex: "steel", solid: false }); B(at + 1.02, at + 1.07, 1.2, 1.25, 0.035, 0.045, "#ff9030", { glow: true, solid: false }); B(at + 1.02, at + 1.07, 1.08, 1.13, 0.035, 0.045, "#3a3c40", nb);
}
// a lobby's waiting group: two sofas facing over a low table on a rug, z to z + 4.35, centred on x
function lounge(o, x, z, len, col, mat) {
  floorMat(o, x - len / 2 - 0.3, x + len / 2 + 0.3, z - 0.2, z + 4.55, mat);
  sofa(o, x - len / 2, z, len, col, false);
  table4(o, x - 0.6, x + 0.6, z + 1.9, z + 2.5, 0.42, "#6a4a32", "#3a2414", "wooddark");
  sofa(o, x - len / 2, z + 3.5, len, col, true);
}
// a floor-to-ceiling column: plinth, stone shaft, capital
function column(o, x, z) {
  o.box(x - 0.26, x + 0.26, 0, o.H, z - 0.26, z + 0.26, "#e8e0d0", { tex: "paint" });
  o.box(x - 0.31, x + 0.31, 0, 0.2, z - 0.31, z + 0.31, "#5a544c", { solid: false });
  o.box(x - 0.31, x + 0.31, o.H - 0.22, o.H - 0.02, z - 0.31, z + 0.31, "#c8c0b0", { solid: false });
}
