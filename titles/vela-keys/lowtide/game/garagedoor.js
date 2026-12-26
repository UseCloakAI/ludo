/* An up-and-over garage door that tilts out: hinged along its top edge, the bottom swings out toward the street and
   up until the door lies flat over the opening like a canopy. Used by Salt Line Customs (customs.js) and the garage at
   home (homegarage.js). One small merged mesh per door; open() / shut() set where it's heading, update() eases it there.
   Placed by its hinge: the middle of the top edge, the outward direction (toward the street), the width and the drop. */
import * as THREE from "three";

const OPEN = Math.PI / 2 - 0.04;   // not quite flat, so the lip reads from the street

export class TiltDoor {
  // at: hinge middle [x, y, z]; out: [ox, oz] unit, toward the street; w, h: the door; col / rib: panel and slat colours
  constructor(scene, { at, out, w, h, col = "#c4cab0", rib = "#9aa08e", sfx = null }) {
    this.sfx = sfx; this.k = 0; this.want = 0; this.w = w; this.h = h;
    const parts = [], C = (c) => new THREE.Color(c);
    const box = (x0, x1, y0, y1, z0, z1, c) => {
      const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2).toNonIndexed();
      const n = g.attributes.position.count, a = new Float32Array(n * 3), cc = C(c);
      for (let i = 0; i < n; i++) cc.toArray(a, i * 3);
      g.setAttribute("color", new THREE.BufferAttribute(a, 3)); g.deleteAttribute("uv"); parts.push(g);
    };
    // the panel hangs from the hinge (y 0 down to -h), its outer face toward +z (the street)
    box(-w / 2, w / 2, -h, 0, 0, 0.05, col);
    for (let y = -h + 0.28; y < -0.1; y += 0.42) box(-w / 2 + 0.06, w / 2 - 0.06, y, y + 0.05, 0.05, 0.075, rib);   // the sections
    box(-w / 2, w / 2, -h, -h + 0.07, 0.05, 0.08, rib);   // the bottom rail
    box(-0.32, 0.32, -h + 0.32, -h + 0.38, 0.08, 0.11, "#3a3c40");   // the handle
    // the inside is what you see from in the garage: the same sections, a stile down each edge and the middle, a brace
    for (let y = -h + 0.28; y < -0.1; y += 0.42) box(-w / 2 + 0.07, w / 2 - 0.07, y, y + 0.05, -0.025, 0, rib);
    for (const x of [-w / 2, -0.035, w / 2 - 0.07]) box(x, x + 0.07, -h, 0, -0.035, 0, rib);
    box(-w / 2, w / 2, -h, -h + 0.09, -0.04, 0, "#8a8e94"); box(-0.22, 0.22, -h + 0.45, -h + 0.5, -0.07, -0.035, "#3a3c40");
    let n = 0; for (const g of parts) n += g.attributes.position.count;
    const P = new Float32Array(n * 3), N = new Float32Array(n * 3), Cc = new Float32Array(n * 3); let o = 0;
    for (const g of parts) { P.set(g.attributes.position.array, o * 3); N.set(g.attributes.normal.array, o * 3); Cc.set(g.attributes.color.array, o * 3); o += g.attributes.position.count; g.dispose(); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(P, 3)); geo.setAttribute("normal", new THREE.BufferAttribute(N, 3)); geo.setAttribute("color", new THREE.BufferAttribute(Cc, 3));
    this.panel = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.panel.matrixAutoUpdate = false;
    this.g = new THREE.Group(); this.g.position.set(at[0], at[1], at[2]); this.g.rotation.y = Math.atan2(out[0], out[1]);
    this.g.add(this.panel); this.g.updateMatrixWorld(true); scene.add(this.g);
  }
  get isOpen() { return this.k > 0.9; }
  open() { if (this.want !== 1 && this.k < 0.5 && this.sfx && this.sfx.door) this.sfx.door("garage"); this.want = 1; }
  shut() { this.want = 0; }
  // cheap: does nothing once it has arrived
  update(dt) {
    if (this.k === this.want) return;
    const sp = this.want ? 0.85 : 0.6;   // a second or so up, a little slower down
    this.k = this.want > this.k ? Math.min(1, this.k + dt * sp) : Math.max(0, this.k - dt * sp);
    const e = this.k * this.k * (3 - 2 * this.k);
    this.panel.rotation.x = -e * OPEN; this.panel.updateMatrix(); this.panel.updateMatrixWorld(true);
  }
  set visible(v) { this.g.visible = v; }
}
