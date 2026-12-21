# Adding things to Vela Keys, with online in mind

One codebase runs both games. Alone, your browser runs the world; online, a server runs the *same modules* and every browser shows the result. So the question for a new feature is never "how do I send this?", it's "which of these three is it?"

Paths below are inside `titles/vela-keys/lowtide/` unless they say otherwise.

## 1. Works automatically

New content made of parts that already exist, tuning, and most bug fixes. Write it once; do nothing for online.

| Change | Where |
|---|---|
| A new car | an entry in `data/vehicles.js` `MODELS`, and in `STREET` to see it in traffic. The server drives it, clients draw it from its id |
| A new gun or melee weapon | an entry in `data/weapons.js` `WEAPONS`, its id in `CARRIED`, and a place in `WHEEL` |
| A new kind of pedestrian | an entry in `data/peds.js` `PED_TYPES`. Who someone is comes from their seed, so every screen builds the same person |
| Damage, speeds, prices, spawn numbers, weather odds | edit the number |
| A new sound or spark on an existing action | call `sfx.x()` / `fx.x()` as usual. On a server those are passed to whoever is near |
| Better AI, driving, police tactics | change the module. Only the server thinks; clients see what comes of it |

## 2. Needs a sync declaration

A new property on something that already exists: fuel on cars, a hat on a pedestrian, a hood that's been removed.

1. Use it in the game code as normal (`c.fuel`).
2. Say what it is in [`sim/components.js`](../titles/vela-keys/lowtide/sim/components.js). Either it's **synced**: one line in a component,

   ```js
   const Wear = component("wear", { …, fuel: fixed(0.5, { every: 3 }) });
   ```

   or it's **local**: its name in that kind's `local` list, under the reason nobody else needs it.

Do neither and `online-check.mjs` fails the build with the name, the file and the line. Field types and options (`every`, `blend`, `get`/`set`, `by`) are explained at the top of `lge/live/schema.js`.

**Something that happens at one moment and that people should see** (a dent, a shot, a splash) is a *cue*: mark the function that shows it with `cues.cue(...)`. **Something that decides an outcome** (who's hurt, who's wanted) is a *rule*: `cues.rule(...)`, or put it in `sim/rules.js`. If one function does both, split it: decide in the rule, show in the cue. Examples: the bottoms of `game/vehicles.js`, `game/gore.js` and `game/life.js`.

**A new control** is a key name in `KEYS`. **A new thing chosen from a menu** is an entry in `actions` in `sim/world.js`; it gets the player and unchecked arguments, and must check them.

## 3. Needs real online work

A new *kind* of shared behaviour: trains, grappling hooks, heists, two players carrying one thing, a new sort of entity. You'll add a kind to the schema (with its spawn, update and despawn), run it in `sim/world.js`, show it in `game/online.js`, and cover it in `titles/vela-keys/tools/online.test.mjs`.

Not ready to do that yet? Ship it single-player only: skip it when `online()` (from `sim/shared.js`) is true, and add it to "Not online yet" in [online-sync.md](online-sync.md).

## Checklist, for every feature

1. Which group is it in?
2. Who controls it? (Nearly always the server.)
3. What do other players see?
4. What does someone who joins late see? (Cues are gone by then unless `keep` says they stay on the thing.)
5. What happens if the player disconnects halfway through?
6. Can a client cheat with it? A client may say which buttons are down and ask for things by name. It may never say what came of them.
7. Does the multi-client test cover it?

Then state the impact in the commit or PR: `Online impact: automatic`, `declaration added` or `online updated`.

## Saved online progress

What the server keeps for a player lives in `sim/progress.js` with a version number. Changing its shape means adding a step to `STEPS` that turns the previous version into the new one. Never edit an old step.
