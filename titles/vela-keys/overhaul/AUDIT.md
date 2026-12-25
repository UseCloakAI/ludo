# Vela Keys: audit

Build audited: 0.21.0 (`6b5f305`), played in Chromium with real keys and mouse (`lowtide/tools/shots/play.mjs`), plus matched stills (`lowtide/tools/shots/run.mjs`). `/refs` was not in the repository or on this machine, so the bar used here is "a 2013-2015 open-world console/PC game", not your reference frames.

## Frame times (before)

No GPU on this machine: Chromium draws with SwiftShader on 4 CPU cores. The numbers compare builds with each other. They say nothing about a Mac or a Chromebook.

| View, 1280x720, Ultra | Frame, software GPU | Draws + sun pass | Triangles + sun pass |
|---|---|---|---|
| Tideline Avenue, day | 154 ms | 166 + 25 | 174k + 29k |
| Tideline Avenue, rain at night | 194 ms | 183 | 173k |
| Downtown, day | 215 ms | 170 + 31 | 171k + 30k |

The game's own work on the main thread was 13 to 26 ms a frame while two software-rendered copies shared the 4 cores.

## The 20 worst things, by how much a player notices

| # | What | Where | Shot |
|---|---|---|---|
| 1 | **Everything is matte.** The whole city is Lambert: no roughness, no normal maps, no reflections on glass, paint or metal | every street | [day](audit/before-avenue-day.jpg) |
| 2 | **Blurry ground.** 256 px canvas textures stretched over 8 m of road; mush within 5 m of the player | every road | [day](audit/before-avenue-day.jpg) |
| 3 | **Windows are paintings.** 16 px per metre, no reveal, no real frame; they smear into grey up close | every building | [downtown](audit/before-downtown-day.jpg) |
| 4 | **Sun shadows stop 22 m away.** Past that a flat painted map; buildings do not shade each other | every sunny street | [aerial](audit/before-aerial-day.jpg) |
| 5 | **No ambient occlusion worth the name.** Kerbs, porches, sills and car undersides float | everywhere | [square](audit/before-square-day.jpg) |
| 6 | **Toy trees.** Palm crowns are 9 flat cards in neon green, street trees are blobs | streets, parks | [square](audit/before-square-day.jpg) |
| 7 | **Dusk is a purple filter.** Road, sand, walls and skin all go the same magenta | the hour every game starts in | [dusk](audit/before-avenue-dusk.jpg) |
| 8 | **Night is flat navy.** Lamps barely light the street, no glow, no contrast | night | [night](audit/before-downtown-night.jpg) |
| 9 | **Bare streets.** No manholes, patches, stains, poles, bins, meters or parked clutter for whole blocks | Tideline, Midtown | [day](audit/before-avenue-day.jpg) |
| 10 | **Cars are flat-shaded.** Visible facets, no clear coat, no sky in the paint | traffic | [square](audit/before-square-day.jpg) |
| 11 | **Water in pools and fountains is a flat cyan sheet** | Palm Square, motels | [square](audit/before-square-day.jpg) |
| 12 | **Jagged edges.** One resolve blur, no real antialiasing | wires, railings, palms | [aerial](audit/before-aerial-day.jpg) |
| 13 | **Lite players look plastic.** Jeans have white hot spots, arms hang stiff at idle | on foot | [day](audit/before-avenue-day.jpg) |
| 14 | **Rain is white sticks** falling one by one, all the same length | rain | [rain](audit/before-avenue-rain.jpg) |
| 15 | **Signs are blurry**: 128x32 px per shop sign | shop rows | [downtown](audit/before-downtown-day.jpg) |
| 16 | **The camera goes through porch roofs and hair** in tight spots | the front door you spawn at | [porch](audit/before-porch.jpg) |
| 17 | **Empty horizon.** Haze is one flat colour, towers are grey cut-outs | from the beach, the air | [aerial](audit/before-aerial-day.jpg) |
| 18 | **Simulation runs on frame time.** Below 20 fps the whole game goes into slow motion; physics differs by frame rate | weak machines | |
| 19 | **Random numbers are unseeded and shared**, so no crash, chase or bug can be replayed | testing, online | |
| 20 | **No fixed-tick, headless simulation**: rules, renderer and page are one object, which blocks shared traffic and police online | online | |
