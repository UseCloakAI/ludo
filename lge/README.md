# LGE (Ludo Games Engine)

LGE is a set of browser ES modules. The standalone core runs without npm, a build step, Three.js or Vela Keys. Pulse is an optional character system with its own integration requirements.

## Shared source and offline copies

The canonical source is `lge/` in the Ludo repository. Edit and test shared modules here. Ludo's site build serves the runtime and [Harbor Circuit](examples/racing/) under `/lge/`. The console installer skips this directory. Include a local copy in each downloadable game's manifest so updates stay in sync with the game and work offline.

From the Ludo repository root, run the following commands with your game directory. The first copies the runtime and license. The second checks for differences without writing.

```sh
python3 tools/sync_lge.py ../my-game
python3 tools/sync_lge.py ../my-game --check
```

The copy command replaces matching runtime files and preserves unrelated files. Review local changes before updating. Add `--demo` to include the racing example. For [The Vela Keys](../titles/vela-keys/README.md), the source links directly to LGE and the private build copies the runtime automatically.

## Start a game

1. Use the sync command with `--demo` or copy the `lge/` directory into the new project. Keep the MIT license with copies. You can omit `pulse/` for games without characters.
2. From the parent directory run `python3 -m http.server 8000`. Open [Harbor Circuit](http://localhost:8000/lge/examples/racing/). Use the arrows to drive clockwise through a lap. Space applies the handbrake. D toggles stats.
3. Copy `examples/racing/` as a starting point or create your own HTML with a canvas and a module script. Adjust the import below to match the location of your script.

```js
import { World, createLoop, drive, keyboard } from "./lge/index.js";

const world = new World();
const car = world.add({ x: 5, z: 5, radius: 1, drag: 1 });
world.grid.box(12, 0, 13, 20);
const keys = keyboard(["ArrowUp", "ArrowLeft", "ArrowRight"]);
const ctx = document.querySelector("canvas").getContext("2d");
const loop = createLoop({
  update(dt) {
    const turn = keys.down("ArrowRight") - keys.down("ArrowLeft");
    drive(car, Number(keys.down("ArrowUp")), turn, dt);
    world.step(dt);
  },
  render() {
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.fillRect(120, 0, 10, 200);
    ctx.beginPath();
    ctx.arc(car.x * 10, car.z * 10, 10, 0, Math.PI * 2);
    ctx.fill();
  }
});
loop.start();
// On scene teardown call loop.stop() and keys.dispose().
```

## Guide for developers and agents

Import from `index.js`. Keep scene rules, rendering, assets, audio and UI in your game. The core never imports files from `game/`. Vela Keys extends the shared grid in `game/world.js` and wires Pulse into its own rig using `game/pulse.js`.

| Module | Use |
| --- | --- |
| runtime.js | `createLoop({update,render,hz,maxSteps})` runs fixed updates in seconds and one render per frame. Defaults are 90 Hz and eight catch-up steps. Excess time is dropped. Use `advance(seconds)` for tests and `render(alpha)` for interpolation. |
| runtime.js | `keyboard(codes)` tracks KeyboardEvent codes. `seeded(42)` returns a repeatable random function. `debugOverlay(read)` displays a flat stats object and returns a cleanup function. |
| grid.js | `CollisionGrid(cell)` indexes static shapes. Add `box(x0,z0,x1,z1,height,base)`, `circle(x,z,radius,height,base)` or `obb(x,z,halfWidth,halfDepth,angle,height,base)`. Supply a height for oriented boxes. Remove and reinsert moved shapes. `resolve(point,radius,y,tall,skip)` moves a point out of nearby shapes. `forEachNear(x0,z0,x1,z1,fn)` visits spanning shapes once with zero per-call allocations. |
| physics.js | `new World({cell,gravityX,gravityZ})` owns a grid and moving discs. `add({x,z,vx,vz,radius,mass,drag,bounce})` returns a mutable body. Call `remove(body)` to despawn. Bounce ranges from 0 to 1. |
| physics.js | `drive(body,throttle,steer,dt,{power,grip,turn})` takes inputs from −1 to 1. Heading is radians from +x toward +z. Apply input before `world.step(dt)`. |
| ai.js | Zero-dependency, zero-allocation game AI primitives: `BT` (shallow behavior trees), `HFSM` (hierarchical state machines), `UtilityScorer` & `Curves`, `Blackboard`, `AttackTokens`, `scoreCoverPoint` & `CoverRegistry`, `PerceptionMemory`, `ThreatBus`, `PathBudget`, `GridAStar` (binary-heap corner-safe grid A*), `SpatialHash2D`, and `Steering` (`seekArrive`, `flee`, `pursue`, `separate`). |

Use x/z as screen coordinates for a 2D game or as the ground plane under a 3D renderer. For a side view, set positive gravityZ and draw z downward. For an overhead game leave gravity at zero. Other solvers can use the loop and input without World.

World uses discrete collisions and pairwise moving-body checks. Keep movement per step smaller than the thinnest obstacle, and profile large crowds. It targets small arcade simulations. Full 3D rigid bodies, suspension, stacked objects and continuous collision detection need a separate solver.

## Advanced vehicles

Harbor Circuit uses the optional four-wheel solver shared with Vela Keys. Import it directly to keep the basic engine small. Use the original `drive()` for lightweight arcade bodies.

```js
import { createVehicle, updateVehicle } from "./lge/vehicle.js";
import { createLoop } from "./lge/index.js";
const car = createVehicle({ x: 0, z: 0, heading: 0 });
const road = { heightAt: (x,z) => 0, surface: (x,z) => 1, wetness: 0 };
const loop = createLoop({
  hz: 120,
  update(dt) { updateVehicle(car, 0.8, 0, dt, road); }
});
loop.start();
```

Throttle and steering range from −1 to 1. Opposite throttle brakes before reversing. Pass a sixth boolean argument for the handbrake. Heading zero faces +x, positive turns toward +z. The vehicle integrates its own position. For static wall contacts set `car.radius` and `car.bounce`, then call `world.resolveStatic(car)` after the update. Keep it outside the world's moving disc set.

For mixed terrain, pass a reusable four-element `road.wheelGrip` array of nonnegative grip multipliers in front left, front right, rear left, rear right order. Update it before each physics step. It overrides `surface(x,z)` for that step. Wetness still affects all four wheels.

Render each wheel at angle `car.wheelRot + car.wheelPhase[i]` in radians. The offset stays constant when a traffic controller advances only the shared angle. `wheelOmega[i]` is signed radians per second and `patchSlip[i]` is a visual slip signal that includes brake cycling and lockup. Check `car.airT > 0` for a jump or `car.lifted & (1 << i)` for a single hanging wheel. A hanging wheel loses its contact load and extends by 14 cm. The other three support the chassis. Call `ride` after each `step` for the most consistent response on narrow bumps. The standalone `updateVehicle` does this automatically.

Use metres, seconds and radians. Pass a custom `model` to createVehicle using the standard model in vehicle.js as a template. Power is in kW, top speed in m/s and mass in kg. The optional `phys.handling` fields select drivetrain, differential lock, driver aids, ride frequency and damping. Inspect `gear`, `rpm`, `pitch`, `roll`, `heave`, and `travel` (front left, front right, rear left, rear right). Suspension estimates wheel compression from road and body motion. It does not simulate separate unsprung rigid bodies.

## Chromebook performance

Target 60 FPS (16.7 ms per frame) and keep the complete game at or above 30 FPS (33.3 ms). Reserve time for rendering and game logic. Use the inexpensive traffic model for distant cars. Vela Keys runs dynamics at 120 Hz and samples suspension once per rendered frame. The standalone helper runs both each fixed tick.

Run `node lge/vehicle-bench.mjs` for 12 active cars and `node lge/ai-bench.mjs` for a simulated AI frame (24 crowd utility + spatial hash separation, 12 tactical police cover + attack tokens + perception, budgeted pathfinding, and indoor binary-heap `GridAStar`). Both report median batch ms/frame in simulation only. For a device check, record frame times on a Chromebook during heavy traffic, cornering, pursuits, and rough terrain, including rendering and collisions.

## Verify changes

With Node 24, run `node --test lge/*.test.mjs` from the folder containing LGE. From the Ludo repository root run this for both suites.

```sh
node --import ./titles/vela-keys/tools/pulse-instinct/three-loader.mjs --test lge/*.test.mjs titles/vela-keys/tools/lge.test.mjs
```

For a Vela Keys session add `?lgeStats` to the game URL. The overlay shows previous-frame step and pose milliseconds, processed and sleeping rig counts, live controllers, brains, slots and the smoothed total in ms. These timings cover Ragdoll.step and pose, excluding rendering and unrelated game logic.

## Optional Pulse integration

Reflex uses Three.js through the bare `three` import. Both controllers expect a compatible 19-point ragdoll. The Vela Keys rig and game assets are outside the portable core. Call `Reflex.frame()` once per frame and tick injuries through the end of a timed death. Pass `budget: Reflex` to Instinct to share slots. Check `.on` before using either controller and release or detach on despawn. Set `Reflex.random = seeded(42)` for repeatable controller randomness. Timing-based quality changes and game-level randomness remain independent.

## LGE: Pulse Reflex (`pulse/reflex.js`)
Procedural active ragdolls. Muscles drive a verlet ragdoll (Vela Keys: `game/rig.js`) so a body fights
to stay up instead of going limp:

- **Balance:** capture point over the support polygon, ankle and hip strategies, steps to catch a push,
  feet that grip with friction (they slide only when they would).
- **Falling:** brace with the hands where the body is going, tuck the head, roll; grab a car edge or rail in reach.
- **Getting up:** from front or back through a crouch; hands back to the game's clips (`risen` / `stood`).
- **Injuries:** per body part damage, fractures and bleeding; pain, blood loss, adrenaline and shock.
  Strength per limb comes from these, so a broken knee buckles, a hurt leg limps, a shot arm hangs,
  hands go to the worst wound, and the body weakens as it bleeds. Nothing is keyed to a canned reaction.
- **Water:** buoyancy plus a treading posture (`swim`).
- **Tiers:** `high` (6 bodies, 8 solver passes), `low` (3, 6), `verylow` (1, 5, no grabs/flailing/spasms),
  with a per-frame time budget; bodies past the budget or slots go passive.

API: `Reflex.setTier(t)`, `Reflex.frame()`, `new Active(ragdoll, { inj, state, dying, hard, alive, priority })`,
`Injuries.of(owner).add(zone, damage, kind, point, pts, energy)`, `buoy`, `snapshot` / `blendIn` (handback blend).
Higher priority bodies retain their slots first. Equal priorities (default 0) compete by distance. All priorities share the same tier limit.

Vela Keys glue: `game/pulse.js` (peds.js calls it). Setting: Settings > Ragdolls (LGE: Pulse Reflex / Classic).

## LGE: Pulse Instinct (`pulse/instinct.js`)
Trained neural balance brains for the same 19-point ragdoll. A small network (30 decisions a second) drives
10 muscles (waist, neck, shoulders, hips: 2 axes; elbows, knees: 1) so a hit person steps, braces and catches
themselves. Reads the same injuries (per limb strength, pain shakes, blood loss). If they settle, the game hands
straight back to the clips; if they can't stay up, the brain lets go mid-fall and Pulse Reflex takes the fall,
the ground and the get-up.

- **Model:** `instinct-light.json` (148-64-64-16, ~15 k MACs, built for Chromebooks). Plain synchronous JS,
  no ONNX Runtime download.
- **API:** `pickModel(setting)` → Promise of a `Model` (or null), `new Instinct(model, ragdoll, { injuries, onFall })`,
  `.settled`, `.standing()`, `.hurt(zone)`, `.detach()`, `injuryOf(reflexInjuries, zone)`. The ragdoll calls
  `brain.pre()` once per substep and `brain.solve(ragdoll, passes)` after its joints each solver pass.
- Training, export and checks live under `titles/vela-keys/tools/pulse-instinct/`. Setting: Settings > Ragdolls
  (LGE: Pulse Instinct Light; Pulse Reflex is the default).
