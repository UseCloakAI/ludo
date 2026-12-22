/* What Vela Keys shares online, declared once. The server reads these to know what to send, a client to know what to
   show; nothing else needs to change when something new is built out of parts that are already here.

   Adding a property to something that exists (fuel on cars, say)? Put it in a component below and it syncs. If nobody
   else needs to see it, add it to that kind's `local` list and say why. In neither, the build fails (tools/online-check.mjs).
   Field types, `every` (send every Nth snapshot) and `by` (who controls it) are explained in lge/live/schema.js. */
import { component, defineSchema, schemaText, fixed, int, flag, angle, text, oneOf, data, ref } from "../lge/live/schema.js?v=dev";
import { WEATHERS } from "./weather.js?v=dev";

/* ---------- people: players, pedestrians, officers. On a client their shown state is e.net ---------- */
const net = (key, make, get, opt = {}) => make({ get, set: (e, v) => { e.net[key] = v; }, ...opt });
const metres = (step) => (o) => fixed(step, o);

const hp = (h) => h.player.pos;
export const HERO_BODY = ["up", "down", "dead", "busted"];
const Who = component("who", {
  pid: net("pid", int, (h) => h.pid), name: net("name", text, (h) => h.name), user: net("user", text, (h) => h.user),
  look: net("look", data, (h) => h.look)
});
const Stand = component("stand", {
  x: net("x", metres(0.02), (h) => hp(h).x), y: net("y", metres(0.02), (h) => hp(h).y), z: net("z", metres(0.02), (h) => hp(h).z), yaw: net("yaw", angle, (h) => h.player.yaw),
  speed: net("speed", metres(0.1), (h) => h.player.speed), ground: net("ground", flag, (h) => h.player.ground), swim: net("swim", flag, (h) => h.player.swim),
  body: net("body", (o) => oneOf(HERO_BODY, o), (h) => (h.life.busted ? "busted" : h.life.dead ? "dead" : h.life.rag ? "down" : "up"))
});
const Aim = component("aim", {
  aiming: net("aiming", flag, (h) => h.player.aimYaw !== null && !h.arsenal.atk), look1: net("look1", angle, (h) => h.rig.yaw), look2: net("look2", angle, (h) => h.rig.pitch), weapon: net("weapon", text, (h) => { const w = h.arsenal.weapon; return w ? w.id : ""; })
});
const Vitals = component("vitals", { health: net("health", int, (h) => Math.max(0, Math.ceil(h.life.health)), { every: 2 }), armor: net("armor", int, (h) => Math.ceil(h.life.armor || 0), { every: 2 }), wanted: net("wanted", int, (h) => h.police.level), safe: net("safe", flag, (h) => h.life.iframes > 0.05), passive: net("passive", flag, (h) => h.passive) });
const Seat = component("seat", { car: net("car", ref, (h) => h.seat().car), seat: net("seat", int, (h) => h.seat().seat), away: net("away", flag, (h) => h.away) });

export const PED_BODY = ["up", "down", "ko", "incap", "dead"], COP_PROP = ["", "gun", "shotgun", "carbine", "taser", "baton"], PED_TYPE = ["crowd", "cop", "driver"];
const at = (pd) => (pd.rag ? pd.rag.p[0] : pd.h.group.position);
const Person = component("person", { type: net("type", (o) => oneOf(PED_TYPE, o), (pd) => (pd.cop ? "cop" : pd.driver ? "driver" : "crowd")), seed: net("seed", int, (pd) => pd.seed || 0) });
const Walk = component("walk", {
  on: net("on", flag, (pd) => pd.h.group.visible && !pd.inCar), x: net("x", metres(0.03), (pd) => at(pd).x), y: net("y", metres(0.03), (pd) => (pd.rag ? pd.rag.p[0].y - 0.95 : pd.h.group.position.y)), z: net("z", metres(0.03), (pd) => at(pd).z), yaw: net("yaw", angle, (pd) => pd.h.group.rotation.y)
});
const Feelings = component("feelings", {
  body: net("body", (o) => oneOf(PED_BODY, o), (pd) => (pd.dead ? "dead" : pd.ko ? "ko" : pd.incap ? "incap" : pd.rag || pd.down > 0 ? "down" : "up")),
  cower: net("cower", metres(0.1), (pd) => pd.cower || 0, { every: 2 }), fear: net("fear", flag, (pd) => pd.fear, { every: 2 }), hands: net("hands", metres(0.1), (pd) => pd.hands || 0, { every: 2 }),
  waiting: net("waiting", flag, (pd) => pd.waiting, { every: 2 }), limp: net("limp", text, (pd) => pd.limp || ""), gest: net("gest", text, (pd) => (typeof pd.gest === "string" ? pd.gest : (pd.gest && pd.gest.k) || ""), { every: 2 }),
  phone: net("phone", int, (pd) => (pd.calling ? (pd.calling.dial > 0 ? 1 : 2) : 0), { every: 2 }), fists: net("fists", flag, (pd) => pd.free && pd.free.mode === "fight"), punch: net("punch", int, (pd) => (pd.free && pd.free.punch ? (pd.free.hand === "L" ? 2 : 1) : 0)),
  pedCar: net("pedCar", ref, (pd) => pd.inCar || null)
});
const Officer = component("officer", { swat: net("swat", flag, (pd) => pd.swat), prop: net("prop", (o) => oneOf(COP_PROP, o), (pd) => (pd.cop && pd.active === "foot" ? pd.prop || "gun" : "")), pointing: net("pointing", flag, (pd) => pd.pointing), duck: net("duck", flag, (pd) => pd.duck) });

/* ---------- cars: the same object the renderer and the physics read, set directly ---------- */
const Model = component("model", { model: text({ get: (c) => c.m.id, set: () => {} }), paint: int() });
const Move = component("move", {
  x: fixed(0.02), y: fixed(0.02, { get: (c) => c.y || 0 }), z: fixed(0.02), a: angle(), flip: angle({ get: (c) => c.flip || 0, set: (c, v) => { c.flip = Math.atan2(Math.sin(v), Math.cos(v)); } }),
  vx: fixed(0.1), vz: fixed(0.1), om: fixed(0.05), speed: fixed(0.1), airT: fixed(0.1), roll: fixed(0.01, { every: 2 }), pitch: fixed(0.01, { every: 2 }), airPitchV: fixed(0.02, { every: 2 }),
  steer: fixed(0.02)
});
const Lights = component("lights", { brake: flag(), ind: int(), siren: flag(), lightsOn: flag({ get: (c) => c.lightsOn !== false && !!c.lightsOn }), horn: int({ get: (c) => c.hornNo || 0, set: (c, v) => { c.hornNo = v; } }) });
const Wear = component("wear", {
  health: int({ every: 3 }), wreck: flag(), charred: flag(), flats: flag(), camber: fixed(0.02, { every: 3 }), stalled: flag(), flood: flag({ every: 3 }), burning: int({ get: (c) => (c.dmg ? (c.dmg.tfire > 0 ? 3 : c.dmg.efire > 0.5 ? 2 : c.dmg.efire > 0 ? 1 : 0) : 0), set: (c, v) => { c.burning = v; } }),
  smoking: int({ get: (c) => (c.dmg ? Math.round(Math.min(100, Math.max(c.dmg.engine, c.dmg.radiator)) / 10) : 0), set: (c, v) => { c.smoking = v; }, every: 3 }), leaking: flag({ get: (c) => c.dmg && c.dmg.hole > 0 && c.dmg.fuel > 0.5, set: (c, v) => { c.leaking = v; }, every: 3 })
});
const Doors = component("doors", { door: fixed(0.05), door2: fixed(0.05), panels: data({ get: (c) => { if (!c.panels) return null; const o = {}; for (const k in c.panels) o[k] = c.panels[k].open ? 1 : 0; return o; }, set: (c, v) => { c.panelsWant = v; } }) });
const Taken = component("taken", {
  hidden: flag({ get: (c) => c.hidden || (c.i !== undefined && c.active === false && !c.parked) }), stands: flag({ get: (c) => !!c.obb, set: (c, v) => { c.stands = v; } }),
  occ: int({ get: (c) => (!c.occ ? 0 : c.occ.player ? 2 : c.occ.dead ? 3 : 1), set: (c, v) => { c.occ = v ? { player: v === 2, dead: v === 3 } : null; } }), face: int({ get: (c) => (c.look !== undefined && !c.cop ? c.look : c.face || 0), set: (c, v) => { c.face = v; c._crew = null; } }), police: int({ get: (c) => (c.swat ? 2 : c.cop ? 1 : 0), set: (c, v) => { c.cop = v > 0; c.swat = v === 2; } }), crewN: int({ get: (c) => (typeof c.crew === "number" ? c.crew : 0), set: (c, v) => { if (c.cop) c.crew = v; } })
});

/* ---------- the world itself ---------- */
const Day = component("day", {
  clock: fixed(0.02, { blend: null, get: (w) => w.clock, set: (w, v) => { w.clock = v; } }), sky: oneOf(WEATHERS, { get: (w) => w.weather.cur, set: (w, v) => { w.weather.cur = v; } }), skyNext: oneOf(WEATHERS, { get: (w) => w.weather.target, set: (w, v) => { w.weather.target = v; } }),
  skyMix: fixed(0.01, { get: (w) => w.weather.blend, set: (w, v) => { w.weather.blend = v; } }), lights: fixed(0.05, { get: (w) => w.traffic.t, set: (w, v) => { w.lightsT = v; } })
});
const Broken = component("broken", { broken: flag({ set: () => {} }) });

const drawn = "drawn from the shared state on each screen", sum = "worked out again from the shared state", ai = "how the server's driver or pedestrian thinks; what they do is shared", phys = "the server's physics working memory", cued = "arrives as a cue that everyone nearby plays";
const each = (why, names) => Object.fromEntries(names.split(/[\s,]+/).filter(Boolean).map((k) => [k, why]));

export const schema = defineSchema({
  world: { parts: [Day], always: true, steady: true },
  hero: { parts: [Who, Stand, Aim, Vitals, Seat], always: true, reach: 260,
    covers: {}, local: { ...each("the server's own handle on this player", "player rig arsenal life police input hud camera ride sfx note target ped net link p owner lag stats inside indoors armed vehicle riding isDown struck mental traffic told lastHurt npc tell passiveAt progress keeps kept saveAt") } },
  car: { parts: [Model, Move, Lights, Wear, Doors, Taken], reach: 240,
    covers: { m: "model", active: "hidden", ai: "occ", _crew: "face, crewN", look: "face", cop: "police", swat: "police", crew: "crewN", obb: "stands", by: "hero.car", ctl: "hero.car", dmg: "burning, smoking, leaking", burning: "burning", fire: "burning", exploded: "wreck", wrecked: "wreck", held: "hero.car", hornNo: "horn", hornT: "horn", bent: "crumple cue", char: "char cue", inWater: "y", wet: "y", stands: "stands", panelsWant: "panels" },
    local: {
      ...each(phys, "abs bp bump gear lifted patchSlip psi riseT slipF slipR support tipS wheelOmega wheelPhase wyP _u _v axF ayF ayS ax ay flipV rv pv vy wy righting tipV tip rpm drift spin landing dynT restT floatT lastImpact structure pwr miss rockT crashT S i bend lift mu heave gy gp gr load wz hv brk thr cg px pz pa lx lz clutch crushT _k resMv rest spinR travel wheelRot revSteer burnT burn bt width height length H"),
      ...each(ai, "launchT limiter quarry escCut w next s go wait still honk stun panic rev off offT blocked passing nudge ac at flashUntil gap queued hard style v0 T acc brk s0 alat patience turnK dest route croute park unpark pursue regroup wasAi runaway coast rage taken yieldT slot slots parked own post perim roadblock unit patrol lane heat planT lost stopT hold holdT want lead tail seenT cu near lookT foot nav pull kerb u lat aimed arrT block chaseTarget deployed honk2 investigateSpot investigate lastSight leadK losT los lv maneuver mode ramSide roadCap role shift shiftTime sirenSfx slow swerve target why bumpT stuckT fireT type yaw fov range hitBy"),
      ...each(sum, "wasCar byPlayerT byWho lastBy taken2 list"), ...each(drawn, "charT dripX dripZ looked mods factory detail heave riders sprayT fx seen dist lod mesh row smokeT smoke")
    } },
  ped: { parts: [Person, Walk, Feelings, Officer], reach: 135,
    covers: { h: "seed", rag: "body", dead: "body", ko: "body", incap: "body", down: "body", inCar: "pedCar", calling: "phone", free: "fists, punch", cop: "type", driver: "type", active: "on", state: "on", legDmg: "limp", armDmg: "limp", headless: "gore cues", cuts: "gore cues", wounds: "gore cues", mangled: "gore cues", exploded: "gore cues", hp: "body", held: "body", carried: "body", st: "x, z", w: "x, z", getup: "body" },
    local: {
      ...each("this person's figure, built from their seed on every screen", "B mixer act model group helmet neckStump gun shotgun carbine taser baton muzzle voice blob head outfit parts hatPd stumps squashed cutBones _origMats bones clips motion phoneMesh hi speed run age tall"),
      ...each(ai, "k t s dir anger mem grudge wit noPoliceCall helpCallT helpCd leaving out lane mate brawl downT armHurt burst mag reloadT fireT batonT taseT tactic coverPt coverT inCover holdCar investigateSpot footCell steerSide steerHold steerOff shotsOnSight exiting boarding intent hasLos arm unit deadNoted deadT stagger swingT stowedIn _idx npc extra homeless rise surrender busy lookT path goal react chat chatT mood sees cd aiIntent anim baseSpeed blend brave bumpT contagionT dodgeUntil first resting unseen benched rider flinch gT gp gpLos gpLosT gunK gunSeed hornUntil hurryUntil inj limpDrip localWalker look mixed settle sat neck pause phoneOn shock side stare vx vz wokeFromKo defuseTries mentalCounted mentalDefused talked spoke nudge nudgeT _coverSlot hitBy hitT bound"),
      ...each(drawn, "wW rW cW aimW net shownBefore lod acc _acc fall splats bisected torsoCrushed hackCount gW punched")
    } },
  lamp: { parts: [Broken], local: each(drawn, "obj x y z h i dx dz"), covers: {} },
  hydrant: { parts: [Broken], local: each(drawn, "obj x z"), covers: {} }
});
export const schemaKey = schemaText(schema);

// the controls a player's screen may send, in this order
export const KEYS = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowLeft", "ArrowDown", "ArrowRight", "ShiftLeft", "ShiftRight", "Space", "AltLeft", "ControlLeft",
  "KeyE", "KeyF", "KeyR", "KeyQ", "KeyX", "KeyZ", "KeyC", "KeyV", "KeyH", "KeyJ", "Mouse0", "Mouse2"];
