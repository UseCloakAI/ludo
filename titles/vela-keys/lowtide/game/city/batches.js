import * as THREE from "three";

// Static, world-space triangles. Keep the vertices in GPU memory and upload only
// the visible index runs when a cell enters/leaves view. No per-cell draw calls.
const vertex = new THREE.Vector3();
export class SurfaceBatch {
  constructor(mesh, { cellSize = 32, ground = false, detail = false } = {}) {
    this.mesh = mesh;
    this.ground = ground;
    const geo = mesh.geometry, p = geo.attributes.position;
    const source = geo.index?.array, count = source ? source.length : p.count;
    const Index = p.count > 65535 ? Uint32Array : Uint16Array;
    const groups = new Map();
    for (let i = 0; i < count; i += 3) {
      const a = source ? source[i] : i, b = source ? source[i+1] : i+1, c = source ? source[i+2] : i+2;
      const x = (p.getX(a)+p.getX(b)+p.getX(c))/3;
      const z = (p.getZ(a)+p.getZ(b)+p.getZ(c))/3;
      // Small fittings retire first. Keep tall silhouettes beyond street range.
      const y = Math.max(p.getY(a), p.getY(b), p.getY(c));
      const small = detail && Math.max(Math.abs(p.getX(a)-x),Math.abs(p.getX(b)-x),Math.abs(p.getX(c)-x),
        Math.abs(p.getZ(a)-z),Math.abs(p.getZ(b)-z),Math.abs(p.getZ(c)-z),
        y-Math.min(p.getY(a),p.getY(b),p.getY(c))) < 1.25;
      const band = small ? 0 : detail && y > 22 ? 2 : 1;
      const key = (Math.floor(x/cellSize)*4096 + Math.floor(z/cellSize))*3 + band;
      let cell = groups.get(key);
      if (!cell) {
        cell = { box:new THREE.Box3(), indices:[], band, visible:false };
        groups.set(key,cell);
      }
      cell.indices.push(a,b,c);
      cell.box.expandByPoint(vertex.fromBufferAttribute(p,a));
      cell.box.expandByPoint(vertex.fromBufferAttribute(p,b));
      cell.box.expandByPoint(vertex.fromBufferAttribute(p,c));
    }
    this.cells = [...groups.values()];
    for (const cell of this.cells) {
      cell.indices = new Index(cell.indices);
      cell.box.expandByScalar(1.5);
    }
    this.index = new THREE.BufferAttribute(new Index(count),1).setUsage(THREE.DynamicDrawUsage);
    geo.setIndex(this.index);
    this.close = [];
    this.at = null;
    geo.setDrawRange(0,0);
    mesh.frustumCulled = false;
    mesh.visible = false;
  }

  update(frustum, eye, ranges, aerial) {
    let dirty = false;
    // The blocks that could be in range: only these need a look each frame,
    // and the list holds until you've moved a few metres.
    const a = this.at;
    if (!a || a.aerial!==aerial || a.far!==ranges.ground || a.ranges.some((v,i)=>v!==ranges[i]) ||
        Math.abs(a.x-eye.x)+Math.abs(a.y-eye.y)+Math.abs(a.z-eye.z)>8) {
      this.at = {x:eye.x,y:eye.y,z:eye.z,aerial,far:ranges.ground,ranges:Array.from(ranges)};
      this.close.length = 0;
      for (const c of this.cells) {
        const r = (this.ground ? ranges.ground : ranges[c.band])+9;
        if (aerial || vertex.copy(eye).clamp(c.box.min,c.box.max).distanceToSquared(eye)<r*r) this.close.push(c);
        else if (c.visible) { c.visible = false; dirty = true; }
      }
    }
    for (const c of this.close) {
      const range = this.ground ? ranges.ground : ranges[c.band];
      const visible = frustum.intersectsBox(c.box) &&
        (aerial || vertex.copy(eye).clamp(c.box.min,c.box.max).distanceToSquared(eye) < range*range);
      if (visible !== c.visible) { dirty = true; c.visible = visible; }
    }
    if (!dirty) return;
    let n = 0;
    for (const c of this.cells) if (c.visible) {
      this.index.array.set(c.indices,n);
      n += c.indices.length;
    }
    this.mesh.visible = n > 0;
    this.mesh.geometry.setDrawRange(0,n);
    if (n) {
      this.index.clearUpdateRanges();
      this.index.addUpdateRange(0,n);
      this.index.needsUpdate = true;
    }
  }
}

export class SurfaceView {
  constructor(meshes) {
    this.batches = meshes.map(m => new SurfaceBatch(m,m.userData.batch));
    this.frustum = new THREE.Frustum();
    this.matrix = new THREE.Matrix4();
    this.ranges = [0,0,0];
  }
  update(camera, tier, aerial, scale = 1) {
    camera.updateMatrixWorld();
    this.matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.matrix);
    const r = this.ranges;
    r[0] = (tier === 2 ? 66 : tier ? 94 : 158)*scale;
    r[1] = tier === 2 ? 162 : tier ? 272 : 560;
    r[2] = tier === 2 ? 330 : tier ? 480 : 860;
    r.ground = r[2];
    for (const batch of this.batches) batch.update(this.frustum,camera.position,r,aerial);
  }
}
