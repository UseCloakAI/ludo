/* The people seen inside cars that aren't being animated: drivers further off, and police crews.
   Each is one of the game's own characters, put at the wheel by the same code that seats anyone (occupants.js), then
   baked still: the full character with its textures for up close, and its light version (crowdview.js) for further off.
   One set of instances per person, whatever they're driving, so a street of traffic is a handful of draw calls. */
import * as THREE from "three";
import { walkingMesh } from "./crowdview.js?v=dev";
import { MODELS } from "./carmodels.js?v=dev";

const _v = new THREE.Vector3(), _m = new THREE.Matrix4(), _inv = new THREE.Matrix4();
const shown = (o, top) => { for (let q = o; q && q !== top; q = q.parent) if (!q.visible) return false; return true; };

// a mesh as it stands right now, in the frame `to` turns the world into
function still(mesh, to, geometry = mesh.geometry) {
  const src = geometry.attributes.position, out = new THREE.BufferGeometry(), pos = new Float32Array(src.count * 3);
  let skin = null;
  if (mesh.isSkinnedMesh) { skin = new THREE.SkinnedMesh(geometry, mesh.material); skin.bind(mesh.skeleton, mesh.bindMatrix); skin.bindMatrixInverse.copy(mesh.bindMatrixInverse); }
  _m.multiplyMatrices(to, mesh.matrixWorld);
  for (let i = 0; i < src.count; i++) {
    _v.fromBufferAttribute(src, i); if (skin) skin.applyBoneTransform(i, _v);
    _v.applyMatrix4(_m).toArray(pos, i * 3);
  }
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  for (const k of ["uv", "color"]) if (geometry.attributes[k]) out.setAttribute(k, geometry.attributes[k].clone());
  if (geometry.index) out.setIndex(geometry.index.clone());
  out.computeVertexNormals();
  return out;
}

/* w: the person (occupants.js), h: their character. Returns { near: [{ name, geometry, material }], far: geometry },
   with the driver's seat at the origin. Every model's wheel is the same reach from its seat to within a few centimetres,
   so one pose fits them all. */
export function seated(seats, w, h) {
  if (!w.body?.ok || !h.body?.isSkinnedMesh) return null;
  const g = h.group, m = MODELS[0], at = g.position.clone(), turn = g.quaternion.clone();
  seats.drive(w, { m, x: 0, z: 0, a: 0, y: 0, steer: 0 }, { steer: 0, dt: 0 });
  g.updateMatrixWorld(true); h.body.skeleton.update();
  _inv.makeTranslation(-m.seat[0], -m.seat[1], -m.seat[2]);
  const near = [];
  g.traverse((o) => { if (o.isMesh && !Array.isArray(o.material) && shown(o, g)) { if (o.isSkinnedMesh) o.skeleton.update(); near.push({ name: o.name, geometry: still(o, _inv), material: o.material.clone() }); } });
  const far = still(h.body, _inv, h.far ? h.far() : walkingMesh(h.p, h.parts.outfit?.mesh.material.color, h.parts.shoes?.mesh.material.color));
  w.body.reset(); g.position.copy(at); g.quaternion.copy(turn); g.updateMatrixWorld(true);
  return { near, far };
}
