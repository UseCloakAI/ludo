// Vela's attached skins use an identity bind matrix. Their skeleton
// palette maps bind vertices directly to world space. Evaluate just Y
// to include clothing, shoes and fingers without a CPU mesh copy.
import { Vector3 } from "three";
const hip = new Vector3();

export function groundPose(B, world) {
  const root = B.hips.parent;
  if (!root || !world) return;
  let palette, lift = 0;
  hip.setFromMatrixPosition(B.hips.matrixWorld);
  const floor = world.heightAt(hip.x, hip.z);
  for (const mesh of root.children) {
    if (!mesh.visible || !mesh.isSkinnedMesh || mesh.bindMode !== "attached") continue;
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
    if (!skinWeight?.normalized || !(skinWeight.array instanceof Uint8Array)) continue;
    if (palette !== mesh.skeleton) {
      palette = mesh.skeleton;
      palette.update();
    }
    const m = palette.boneMatrices, p = position.array, weights = skinWeight.array, bones = skinIndex.array;
    let min = Infinity, lowest = -1;
    for (let i = 0, k = 0; i < p.length; i += 3, k += 4) {
      let y = 0;
      for (let j = k; j < k + 4; j++) {
        if (!weights[j]) continue;
        const b = bones[j] * 16;
        y += weights[j] * (m[b+1]*p[i] + m[b+5]*p[i+1] + m[b+9]*p[i+2] + m[b+13]);
      }
      if (y < min) { min = y; lowest = k; }
    }
    if (lowest < 0) continue;
    const anchor = palette.bones[bones[lowest]].matrixWorld.elements;
    const ground = world.heightAt(anchor[12], anchor[14]);
    // A nearby ledge must not teleport the entire body onto its top.
    lift = Math.max(lift, Math.min(floor + .12, ground) - min / 255);
  }
  if (lift > 0) {
    hip.y += lift + .001;
    B.hips.position.copy(root.worldToLocal(hip));
    B.hips.updateMatrixWorld(true);
  }
}
