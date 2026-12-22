/* What the last picture showed. People, and anything else that comes and goes, check here first, so nobody
   appears or vanishes while they can be seen: a spot is in sight when it was inside a camera's view, close
   enough to draw, with nothing solid in between. */
import * as THREE from "three";

const _m = new THREE.Matrix4(), _s = new THREE.Sphere(), _p = new THREE.Vector3(), _hit = { t: 1 };
const MARGIN = 2.2;       // metres round a person: a turning camera hasn't quite found them yet

export class Sight {
  constructor(world) { this.world = world; this.views = []; this.n = 0; this.stale = true; this.checks = 0; this.all = false; }
  // a new step of the game: the views of the last picture still count until the next one is drawn
  step() { this.stale = true; this.checks = 0; }
  // each camera a picture is drawn with (Director Mode draws several from one step)
  note(cam) {
    if (this.stale) { this.n = 0; this.stale = false; }
    const v = this.views[this.n] ||= { f: new THREE.Frustum(), eye: new THREE.Vector3() }; this.n++;
    v.f.setFromProjectionMatrix(_m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    v.eye.setFromMatrixPosition(cam.matrixWorld);
  }
  // could anyone see a person standing at (x, z), drawn out to `reach` metres?
  // all: treat everywhere as watched (Director Mode: the same crowd however many cameras film it, and none of it pops)
  sees(x, z, reach) {
    if (this.all) return true;
    const y = this.world.heightAt(x, z);
    for (let i = 0; i < this.n; i++) {
      const v = this.views[i];
      if (Math.hypot(v.eye.x - x, v.eye.y - y, v.eye.z - z) > reach) continue;
      _s.center.set(x, y + .9, z); _s.radius = MARGIN;
      if (!v.f.intersectsSphere(_s)) continue;
      if (++this.checks > 14) return true;        // enough looking for one step: assume so, and try again next time
      // the head, a shoulder, or a step either side showing is enough
      const dx = v.eye.x - x, dz = v.eye.z - z, l = Math.hypot(dx, dz) || 1, rx = -dz / l * .8, rz = dx / l * .8;
      for (const [k, h] of SPOTS) if (this.world.grid.hitInto(v.eye, _p.set(x + rx * k, y + h, z + rz * k), true, _hit).t >= .97) return true;
    }
    return false;
  }
}
// the wide pair keeps a lamp post or a palm trunk close to the camera from counting as cover
const SPOTS = [[0, 1.7], [-1, 1.1], [1, 1.1], [-3.4, 1.1], [3.4, 1.1]];
