# What the overhaul means online

Nothing in the messages changed: `online.js` still sends position, heading, speed, car, paint, lean and wheels about 20 times a second, plus the character once. The map's solid parts match main (`tools/shots/layout.mjs`), so old and new versions can share a room. High and Low in one room were tried with a stand-in server (`tools/shots/online.mjs`), not the real one.

## Works as is
- High and Low together: the mode only changes how things are drawn
- Other players' cars get the new paint, glass, lamps and shadows

## New, and other players don't see it yet
| Feature | What others see now | What it needs |
|---|---|---|
| Vaulting and climbing | You slide up and over in a walking pose | A short `climb` event: kind, where, which way, height |
| Street people: walking, conversations, crossings | Everyone has their own people | Shared people from the server (phase 2 of online). `lge/sim.js` is ready to run there: fixed tick, seeded, no browser |
| Falls, ragdolls, wounds, blood | Only you see yours | Send who was hit, where and how hard. Each side works out its own fall |
| Traffic, police, roadblocks | Your own only | Same as street people |
| Weather and time of day | Each player's own | The room sends a start time and a weather seed |
