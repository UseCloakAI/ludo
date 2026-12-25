# Credits

Assets the overhaul added are all CC0. Code is MIT, with one exception, marked below.

## Textures (CC0, ambientCG.com)
Asphalt031, Road015C, Concrete042A, PaintedPlaster017, Bricks097, Concrete031, Planks023A, Gravel043, RoofingTiles014B, CorrugatedSteel005, Ground093C, Grass004, WoodSiding009, RoofingTiles015A, PavingStones070, Bark014, LeafSet024. Built by `tools/surfaces/build.mjs` and `tools/surfaces/leaves.py`.

## Models (CC0, polyhaven.com)
fire_hydrant, metal_trash_can, trashbag, concrete_road_barrier, utility_box_01, utility_box_02, water_manhole_cover, exterior_aircon_unit, planter_box_01, outdoor_table_chair_set_01, cardboard_box_01, plastic_crate_02, old_tyre, standing_chalkboard_01, shrub_03, power_box_01. Cut down by `tools/surfaces/props.mjs`.

## Code (MIT)
three.js r180 and its KTX2Loader, WorkerPool, ColorSpaces and BufferGeometryUtils addons; ktx-parse; zstddec; meshoptimizer's decoder. **Exception:** the Basis Universal texture transcoder is Apache 2.0 (it comes with three.js, see `lowtide/vendor/three/addons/libs/basis/README.md`). It only decodes textures on High; swapping it out means shipping larger uncompressed textures.
