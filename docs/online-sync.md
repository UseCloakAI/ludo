# How Vela Keys Online stays in sync

One server runs one world. Every browser shows that world. There is no second copy of any rule: the server runs the *same game modules* single-player runs (`titles/vela-keys/lowtide/game/`), without drawing.

Before this, every browser ran its own traffic, people, police, damage, weather and clock, and the server passed player positions between them. Two players on one corner saw two different streets.

New to this? Adding a feature? Start with [adding-content.md](adding-content.md).

## Who controls what

"Before" is the old relay version. "How it syncs" names the mechanism, explained below.

| System | Before | Now | How it syncs |
|---|---|---|---|
| Joining, leaving, reconnecting | relay rooms | server session | `lge/live/session.js`; a full snapshot before you first move |
| Your own movement | your browser, relayed | server | your buttons go up; your browser runs the same step at once and is corrected smoothly |
| Other players | their browsers | server | `hero` component fields, shown a moment in the past |
| Aim, weapon in hand, health, armor, wanted level, passive | not shared | server | `hero` fields (`Aim`, `Vitals`) |
| Shots, melee, reloads | not shared | server | trace on the server with lag compensation; `gun.shot`, `melee.swing`, `gun.reload` cues |
| Who died, who did it | not shared | server | `sim/rules.js` + the kill note |
| Death, knockdowns, respawn | your browser | server | `hero.body`, `hero.*` cues |
| Cars: place, speed, steering, lights, horn, siren, doors, health, fire | driver's browser, relayed | server; the driver predicts theirs | `car` fields |
| Dents, glass, bullet holes, tyres | your browser | server | cues kept on the car, so someone who joins later sees them |
| Getting in and out, carjacking, passengers | your browser | server | `hero.car` + `hero.seat`; the `car.moves` cue plays the animation |
| Parked and abandoned cars, wrecks | your browser | server | the same `car` entity, whoever drove it |
| Traffic, drivers | each browser made its own | server | `car` fields. `face` says who's at the wheel, from one cast every screen builds alike (`sim/cast.js`). Traffic lights come from one shared clock |
| Pedestrians: who, where, mood, reactions | each browser made its own | server | `ped` fields; bodies are built from a shared seed. Nobody turns up or goes away where any player can see: the server checks every player's view (`game/sight.js`) |
| Blood, wounds, severed limbs | your browser | server | cues kept on the person |
| Police: officers, cars, chases | each browser made its own | server; one force shared by all chases | officers are `ped`s, cruisers are `car`s, wanted level is per player |
| Time, weather | each browser made its own | server | the `world` entity |
| Street lamps, hydrants | your browser | server | `lamp`, `hydrant` |
| Sounds and sparks caused by any of this | your browser | server | `sound` and `fx` cues to whoever is near |
| Particles, debris, exact ragdoll poses, tyre smoke, footsteps | your browser | your browser | not sent; started by the shared state or cue |
| Money, stats | `localStorage` | server | saved to the Ludo account; the browser's copy is never read online |

## The three mechanisms

**1. Buttons go up.** A client sends which keys are down, where it's looking and how long that lasted (`lge/live/input.js`). The server replays them through the same `Player`, `Vehicles` and `Arsenal` code. Things picked from a menu are named actions (`actions` in `sim/world.js`). There is no message for "I hit them" or "I'm over here".

**2. Declared state comes down.** `sim/components.js` lists every shared field once: how it's packed, how often it's sent, how it's smoothed. `lge/live/host.js` compares each entity with what each client last got and sends the difference, nearer things more often. `lge/live/mirror.js` holds a short buffer and shows the world slightly in the past, so movement is even. State in neither a component nor a `local` list fails the build.

**3. Moments are cues.** A function marked `cues.cue(...)` runs on the server and then, in the same order, on every client near enough. Each has a number, so none is played twice, even across a reconnect. `keep` stores it on the entity for late joiners. A function marked `cues.rule(...)` decides something and only ever runs on the server (or alone, in single-player).

## One step of the server (30 a second)

1. Run each player's waiting buttons through their character or car. Nobody can run more time than has passed. Buttons that arrive in clumps (a lost packet holds up what's behind it) are played back at an even pace, up to a quarter of a second late, so nobody else sees them stall and leap (`pacing` in `lge/live/session.js`).
2. Step the shared world: loose cars, police, weather, clock every step; traffic and people on foot 15 times a second, on alternating steps, because that's how often they're sent.
3. Remember where everyone is, for lag compensation (up to 0.6 s back).
4. Every second step, send each player what changed near them.

The server has no screen, so it doesn't do a screen's work. People's limbs are only posed when a bullet comes near them (`tracePed` calls `settle`), drivers keep their seated pose, nobody works out where a reticle points, and bent metal is left to each browser (`fleet.detail` is a stand-in). If you add something that's only for looks to a module the server runs, skip it there the same way.

## On the player's screen

`game/online.js` is the client half. Your own character, or the car you're driving, runs each step at once and remembers it; when the server's answer for that step comes back and differs, the difference is eased in. A command covers at least 13 ms, so a 144 Hz screen doesn't cost the server more than a 60 Hz one. Everybody else is shown from buffered snapshots. Loose cars near you run the real physics locally between snapshots, so bumping into one feels right.

A weak computer shows fewer people, not different ones: the nearest 36, 22 or 15 by Graphics level, fewer on the lower two when players are standing around you. People a few metres off are drawn as one piece, and so are guns in others' hands (`crowdview.js`, `oneGun`).

Only so many people are animated each frame (9 on Low, 5 on Very Low), the nearest and longest-waiting first (`game/pace.js`). The rest move in one piece, gun and all, until their turn: where they are is right every frame, only their limbs wait. The same file draws every shadow at once and every name at once, and skips whatever's hidden. If you give people something new to carry in the scene, tell `pace.carry` about it, or it will trail behind them between turns.

Cars far from you aren't touched each frame (`vehicles.js` `look`), entities at rest aren't either (`mirror.js` `busy`), and someone new is built a few milliseconds a frame (`human.js` `slowly`). To check speed, slow the CPU in Chrome's performance panel, use Very Low, and stand in a crowd: the floor is 30 fps.

`game/onlineui.js` is everything you read and press: the lobby, chat, the feed, the player list, and the screens for a full, closed or updated server. Pausing opens a menu and sends "no buttons"; the world carries on.

## Getting in

```
game ── /api/live/world ── ludo Worker (checks the account) ── Cloak Brain /v1/live/world ── one worker thread per server
```

- `src/live.js` `world()` holds the connection: it redials with the server's code, so a drop comes back to the same place for 45 seconds. Six silent seconds count as a drop.
- Cloak Brain (`brain/worlds.js` in the cloak repo) fetches the game's published build, runs `sim/serve.mjs` from it, and starts, fills, drains and closes servers. Quick join picks the busiest public server with room.
- `/api/live/worlds` lists public servers and which friends are on one. Ludo's Social page uses it for "Join Game", which opens the game at `#join=CODE`.
- Chat and vote-kick are part of every session (`SOCIAL` in `lge/live/session.js`). Blocking and reporting go to the Ludo account like anywhere else.

## Money and stats

`sim/progress.js` is what's kept, with a version and a migration step for each change of shape. Only the server changes it. It goes out at most every five seconds and always when someone leaves; the Brain stores it through the `account` function (`supabase/functions/account/live.ts`, table `live_progress`). Beta and release keep separate progress.

## How many players

Measured with `titles/vela-keys/tools/online/load.mjs` (a 2.8 GHz cloud core, players spread over the island, half trying to drive, a quarter shooting without pause; a step has 33 ms):

| Players | Average step | 95% | Sent to each player |
|---|---|---|---|
| 8 | 14.7 ms | 22.5 ms | 6.4 KB/s |
| 16 | 20 ms | 34 ms | 6.4 KB/s |

With all 16 in the same neighbourhood, over real sockets through the Brain's own code, it was 21 to 29 ms and 14 to 17 KB/s each.

The cap is 16. A server that averages over 24 ms gets no more quick joins while the Brain can start another. If you make the server's work heavier, run `load.mjs` again and update this table.

## Entities

Every shared thing has a number for as long as it exists. Cars, lamps and hydrants that are part of the map get theirs from building the same map; everything else is announced when it comes near and withdrawn when it goes. A person or car from a pool that comes back as somebody new gets a new number, so nothing slides across town.

## Versions

The packager stamps `sim/version.js` with the commit and channel. A client only joins a server with the same stamp, so beta and release never meet. The package contains the server too (`sim/serve.mjs`), so both always come from one commit. An outdated client is told to refresh. A server about to be replaced stops letting people in, tells everyone on it, and closes when it's empty or its time is up.

## Tests

- `node titles/vela-keys/tools/online-check.mjs`: nothing shared is undeclared.
- `titles/vela-keys/tools/online.test.mjs`: several headless players on one server, 150 ms away with jitter and 2% loss, compared field by field.
- `titles/vela-keys/tools/online/packaged.mjs`: the packaged build runs as a server.

- `node titles/vela-keys/tools/online/dev.mjs`: a server on your own machine with as bad a network as you like, to play with two browser windows side by side.

The first three run on every push (`.github/workflows/online.yml`) and before every release.

## Not online yet

These are switched off online. They work as before in single-player.

- Heists and robberies, shop and building interiors, the home and its garage, the customs garage
- Street encounters, buskers, the market, people sleeping rough, the fountain's visitors
- Holding someone up for a struggle over the gun, chokeholds and grabs, carrying and stowing bodies
- Fast travel, bullet cam, mental state, drones
