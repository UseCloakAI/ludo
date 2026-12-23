/* What the police can pin on you.

   A case is a file of leads, each one a thing somebody actually saw: your face, what you had on, the car, what was in
   your hand, the bank's tape. A lead only ties you to the crime while it's still true of you. Put on other clothes,
   get out of the car, put the gun away, and that lead stops fitting. Go back to it and it fits again.

   police.js keeps one CaseFile per case and asks it two things: what's in it (`known`) and which of it still fits
   (`match`). wantedhud.js draws the second as the symbols under the stars. Nothing here knows about the scene, so
   tools/evidence.test.mjs can run all of it. */

export const FACE = 1, CLOTHES = 2, CAR = 4, WEAPON = 8, CAMERA = 16;
export const LEADS = [[FACE, "face"], [CLOTHES, "clothes"], [CAR, "car"], [WEAPON, "weapon"], [CAMERA, "camera"]];
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/* A person as the police would write them down. `car` is what they're in (or stood beside), `i` and `paint` say which
   car that is: traffic reuses its objects, and a respray makes it a different car to anyone looking for it. */
export function person(out, { car = null, outfit = "", face = "", weapon = "", masked = false, wearing = "" } = {}) {
  out.car = car; out.i = car?.i; out.paint = car?.paint;
  out.outfit = outfit || ""; out.face = face || ""; out.weapon = weapon || ""; out.masked = !!masked; out.wearing = wearing || "";
  return out;
}

export class CaseFile {
  constructor() { this.clear(); }
  clear() {
    this.known = 0; this.lastCar = null; this.wearing = ""; this.outfitId = "";
    this.cars = new WeakMap(); this.outfits = new Set(); this.faces = new Set(); this.weapons = new Set();
  }
  // write down what was seen of `who`; returns the leads that are new (a second outfit is new even if one is on file)
  learn(bits, who) {
    let fresh = 0;
    if (bits & CAR && who.car && !this.hasCar(who)) { this.cars.set(who.car, { i: who.i, paint: who.paint }); fresh |= CAR; }
    if (bits & CAR && who.car) this.lastCar = who.car;
    if (bits & CLOTHES && who.outfit) {
      if (!this.outfits.has(who.outfit)) { this.outfits.add(who.outfit); fresh |= CLOTHES; }
      this.wearing = who.wearing; this.outfitId = who.outfit.split("|")[0];
    }
    if (bits & FACE && who.face && !who.masked && !this.faces.has(who.face)) { this.faces.add(who.face); fresh |= FACE; }
    if (bits & WEAPON && who.weapon && !this.weapons.has(who.weapon)) { this.weapons.add(who.weapon); fresh |= WEAPON; }
    this.known |= fresh;
    return fresh;
  }
  hasCar(who) { const k = who.car && this.cars.get(who.car); return !!k && k.i === who.i && k.paint === who.paint; }
  // which leads still fit
  match(who) {
    return (!who.masked && this.faces.has(who.face) ? FACE : 0) | (this.outfits.has(who.outfit) ? CLOTHES : 0) |
      (this.hasCar(who) ? CAR : 0) | (who.weapon && this.weapons.has(who.weapon) ? WEAPON : 0);
  }
}

/* What someone looking at you can make out: near enough, for long enough, in this light. A glance gets half the reach,
   a second and a half gets all of it. Faces need you turned their way, and don't carry through a car window or up to
   a helicopter. The car is the easy one, which is why it's usually the first lead they get. */
export function glimpse({ dist, secs = 1.5, light = 1, inCar = false, masked = false, facing = true, armed = false, air = false }) {
  const k = Math.min(1, 0.5 + secs * 0.34) * light * (air ? 1.3 : 1);
  let bits = 0;
  if (inCar && dist <= 95 * k) bits |= CAR;
  if (dist <= (inCar ? 12 : 40) * k) bits |= CLOTHES;
  if (facing && !masked && !air && dist <= (inCar ? 9 : 18) * k) bits |= FACE;
  if (armed && !inCar && dist <= 34 * k) bits |= WEAPON;
  return bits;
}

/* How sure an officer is that you're the one, 0..1, from the leads that still fit and how well they show from there. */
export function recognise(bits, { dist = 20, inCar = false, light = 1 } = {}) {
  if (inCar) return bits & CAR ? 1 : bits & (FACE | CLOTHES) && dist < 14 * light ? 0.55 : 0;
  let miss = 1;
  if (bits & CAR) miss *= 0.35;   // stood beside the car they're after
  if (bits & CLOTHES) miss *= 0.4;
  if (bits & FACE) miss *= 1 - 0.9 * clamp01((27 * light - dist) / 14);
  if (bits & WEAPON) miss *= 0.45;
  if (bits & CAMERA) miss *= 0.8;
  return 1 - miss;
}
export const SURE = 0.5;

/* Nothing they have fits you: how odd do you look anyway? Under .3 an officer carries on, from .3 one on foot comes over
   for a word, from SURE they treat you as the suspect. */
export function oddness({ dist = 20, speed = 0, inCar = false, masked = false, gun = false, club = false, copCar = false, near = false, fresh = false, bolted = false, cleared = false, level = 1 }) {
  if (gun || copCar || bolted) return 1;
  let s = masked ? 0.7 : 0;
  if (club) s += 0.35;
  if (near) s += fresh ? 0.25 : 0.12;
  if (inCar) s += speed > 21 ? 0.35 : 0;
  else {
    s += speed > 5.8 ? 0.4 : speed > 3.4 ? 0.2 : 0;
    if (dist < 7) s += 0.1;
  }
  s += Math.max(0, level - 2) * 0.06;
  return clamp01(cleared ? s * 0.4 : s);
}

/* What the stars say. hollow: it's been reported and nobody can describe you. chase: they have eyes on you. lost: they
   had, a moment ago. hunt: out of sight, and what's on file still fits. clear: out of sight, and none of it does. */
export function starState({ level, seen, grace, since = 99, known, match }) {
  if (!level) return "";
  if (seen) return grace > 0 ? "lost" : "chase";
  if (!known) return "hollow";
  return !match ? "clear" : since < 3.5 ? "lost" : "hunt";
}

/* ---------------- you, in words ---------------- */
const OUTFIT = {
  male_casualsuit01: "a leather bomber jacket and jeans", male_casualsuit05: "a field jacket and jeans",
  male_casualsuit03: "a striped shirt and chinos", male_casualsuit06: "a white t-shirt and jeans",
  female_casualsuit01: "a fitted t-shirt and jeans", female_casualsuit02: "a tank top and denim shorts",
  male_casualsuit02: "a knit sweater and jeans", female_sportsuit01: "a sport top and leggings",
  female_elegantsuit01: "a blouse, tie and skirt", female_dress01: "a retro dress",
  male_worksuit01: "a work shirt and cargo pants", male_elegantsuit01: "a dark suit and tie",
  male_casualsuit04: "a hooded top and jeans"
};
const HAIR = {
  afro01: "an afro", bob01: "a bob", bob02: "a layered bob", braid01: "a braid",
  long01: "long hair", long02: "long wavy hair", medium01: "medium wavy hair",
  ponytail01: "a ponytail", short01: "short parted hair", short02: "a crew cut",
  short03: "slicked back hair", short04: "curtained hair", short05: "tousled hair",
  buzz01: "a buzz cut", bald: "a shaved head"
};
const HAT = { fedora01: "a fedora", cap01: "a baseball cap", beanie01: "a knit beanie" };
export const WEAPONS = { pistol: "a handgun", shotgun: "a shotgun", melee: "a bat", machete: "a machete" };

function hairColour(hex) {
  const n = parseInt(String(hex || "#2a1c14").replace("#", ""), 16) || 0;
  // measured in linear light, as the renderer sees it
  const [r, g, b] = [n >> 16 & 255, n >> 8 & 255, n & 255].map((v) => { v /= 255; return v < 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  const hi = Math.max(r, g, b), lo = Math.min(r, g, b), l = (hi + lo) / 2, d = hi - lo;
  const s = d ? d / (l <= 0.5 ? hi + lo : 2 - hi - lo) : 0;
  const h = !d ? 0 : (hi === r ? (g - b) / d + (g < b ? 6 : 0) : hi === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6;
  if (s < 0.12 && l > 0.6) return "white"; if (s < 0.12 && l > 0.35) return "grey";
  if (l < 0.1) return "black"; if (h < 0.05 && s > 0.4 && l > 0.2) return "red"; if (l < 0.22) return "dark brown"; if (l < 0.36) return "brown"; if (l < 0.5) return "light brown"; return "blond";
}
export const wearing = (p) => (p && OUTFIT[p.outfit]) || "dark clothes";
export function hairOf(p) {
  if (!p) return "";
  const col = hairColour(p.hairColor), hs = HAIR[p.hair] || "hair";
  return (p.hair === "bald" ? "a shaved head" : /^an? /.test(hs) ? "a " + col + " " + hs.replace(/^an? /, "") : col + " " + hs) + (p.hat ? ", and " + (HAT[p.hat] || "a hat") : "");
}
// a description anyone would give, no fuller than the leads it's based on
export function describe(p, bits = FACE | CLOTHES) {
  if (!p || !(bits & (FACE | CLOTHES))) return "an unidentified suspect";
  const woman = p.sex < 0.5, age = Math.round((p.age || 30) / 5) * 5, her = woman ? "her" : "his";
  let s = woman ? "a woman" : "a man";
  if (bits & FACE) s += " " + (age < 22 ? "about twenty" : age < 30 ? `in ${her} twenties` : age < 40 ? `in ${her} thirties` : age < 50 ? `in ${her} forties` : "about " + age) + ", with " + hairOf(p);
  if (bits & CLOTHES) s += (bits & FACE ? ", " : " ") + "wearing " + wearing(p);
  return s;
}
