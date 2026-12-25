import { Bone, Vector3 } from "three";
import { HOLLIS } from "../lowtide/game/human.js?v=dev";
import { BONE_DEFS, computeMetrics } from "../lowtide/game/ps1char_geo.js?v=dev";
import { Life } from "../lowtide/game/life.js?v=dev";

// Full hierarchy and production proportions, without meshes or a renderer.
export function hollisLife(y = 0, params = HOLLIS) {
  const { heads } = computeMetrics(params);
  const model = new Bone(), bones = [];
  for (const [i, {name, parent}] of BONE_DEFS.entries()) {
    const b = new Bone();
    b.name = name;
    b.position.copy(heads[i]);
    if (parent >= 0) b.position.sub(heads[parent]);
    (bones[parent] || model).add(b);
    bones.push(b);
  }
  model.position.y = y;
  const player = { model, pos:model.position.clone(), vel:new Vector3(2,0,1) };
  const world = { heightAt:()=>0, grid:{resolve(){}} };
  return new Life({ player, world, root:{querySelector:()=>null} });
}
