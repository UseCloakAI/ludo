import * as THREE from "three";

// Sun-facing depth pass. The street view culls the city behind the player,
// so shadow casters need independent index runs, including off-camera blocks.
// Reuse the world positions already in GPU memory. Leave draw ranges alone.
export class CasterBatch {
  constructor(source, material) {
    this.cells = source.cells;
    this.selected = new Uint8Array(this.cells.length);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", source.mesh.geometry.attributes.position);
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = this.mesh.matrixAutoUpdate = this.mesh.visible = false;
    this.Index = source.index.array.constructor;
    this.max = source.index.count;
  }
  update(frustum) {
    let n = 0, changed = false;
    for (let i=0; i<this.cells.length; i++) {
      const cell = this.cells[i];
      const visible = frustum.intersectsBox(cell.box) ? 1 : 0;
      if (visible !== this.selected[i]) changed = true;
      this.selected[i] = visible;
      if (visible) n += cell.indices.length;
    }
    if (!changed) return;
    const geo = this.mesh.geometry;
    this.mesh.visible = n > 0;
    geo.setDrawRange(0,n);
    if (!n) return;
    if (!geo.index || n > geo.index.count) {
      // Grow rarely. Temporarily detach the shared position buffer so Three
      // releases only this pass's old index and binding state.
      const position = geo.attributes.position;
      geo.deleteAttribute("position");
      geo.dispose();
      geo.setAttribute("position",position);
      const size = Math.min(this.max,THREE.MathUtils.ceilPowerOfTwo(n));
      geo.setIndex(new THREE.BufferAttribute(new this.Index(size),1).setUsage(THREE.DynamicDrawUsage));
    }
    let offset = 0;
    for (let i=0; i<this.cells.length; i++) if (this.selected[i]) {
      const indices = this.cells[i].indices;
      geo.index.array.set(indices,offset);
      offset += indices.length;
    }
    geo.index.clearUpdateRanges();
    geo.index.addUpdateRange(0,n);
    geo.index.needsUpdate = true;
  }
}

const scratch = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3();
const carMatrix = new THREE.Matrix4();

export class LocalSun {
  constructor() {
    this.scene = new THREE.Scene();
    this.scene.matrixWorldAutoUpdate = false;
    this.material = new THREE.MeshBasicMaterial({
      colorWrite:false, side:THREE.DoubleSide, polygonOffset:true,
      polygonOffsetFactor:2.2, polygonOffsetUnits:4
    });
    this.scene.overrideMaterial = this.material;
    this.camera = new THREE.OrthographicCamera(-24,24,24,-24,1,193);
    this.matrix = new THREE.Matrix4();
    this.frustum = new THREE.Frustum();
    this.cars = new Map();
    this.calls = this.triangles = 0;
    this.broken = false;
    this.collect = m => {
      if (m.isSkinnedMesh && m.material.visible) this.scene.children.push(m);
    };
  }

  // Snap the light's origin to whole shadow texels so the shadow edges stay
  // put when walking or panning. Aim slightly ahead of the view camera.
  align(view, dir, size) {
    const cam = this.camera, texel = 48/size;
    view.getWorldDirection(scratch);
    scratch.multiplyScalar(7).add(view.position);
    cam.position.copy(scratch).addScaledVector(dir,96);
    cam.lookAt(scratch);
    right.set(1,0,0).applyQuaternion(cam.quaternion);
    up.set(0,1,0).applyQuaternion(cam.quaternion);
    const x = right.dot(cam.position), y = up.dot(cam.position);
    cam.position.addScaledVector(right, Math.round(x/texel)*texel-x);
    cam.position.addScaledVector(up, Math.round(y/texel)*texel-y);
    cam.updateMatrixWorld();
    this.matrix.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.matrix);
  }

  prepare(renderer, size) {
    if (this.broken) return false;
    if (this.target?.width === size) return true;
    this.release();
    const prev = renderer.getRenderTarget();
    const gl = renderer.getContext();
    try {
      this.target = new THREE.WebGLRenderTarget(size,size,{
        format:THREE.RedFormat, minFilter:THREE.NearestFilter, magFilter:THREE.NearestFilter,
        depthTexture:new THREE.DepthTexture(size,size,THREE.UnsignedIntType)
      });
      renderer.setRenderTarget(this.target);
      this.broken = gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE;
    } catch {
      this.broken = true;
    } finally {
      renderer.setRenderTarget(prev);
    }
    if (this.broken) this.release();
    return !this.broken;
  }

  release() {
    this.target?.dispose();
    this.target = null;
  }

  // Called after the color pass. Borrow posed meshes for one render without
  // reparenting them or stepping their animation a second time.
  draw(renderer, view, dir, uniforms, world, player, peds, vehicles) {
    this.align(view, dir, this.target.width);
    const list = this.scene.children;
    if (!this.city) this.city = world.surfaces.batches.filter(b=>b.mesh.userData.batch.detail)
      .map(b=>new CasterBatch(b,this.material));
    for (const b of this.city) {
      b.update(this.frustum);
      if (b.mesh.visible) list.push(b.mesh);
    }
    // Read the owners' original instance slots so fallen lamps and broken
    // hydrants disappear from the shadow map too, including behind the eye.
    if (!this.props) this.props = [
      world.props.lampMeshes?.pI,world.props.lampMeshes?.hI,world.props.hydrantMesh
    ].filter(Boolean).map(source=>{
      const draw = new THREE.InstancedMesh(source.geometry,this.material,64);
      draw.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      draw.frustumCulled = false;
      return {source,draw};
    });
    for (const {source,draw} of this.props) {
      if (!source.visible) continue;
      draw.count = 0;
      const data = source.instanceMatrix.array;
      for (let i=0; i<source.count && draw.count<draw.instanceMatrix.count; i++) {
        const o = i*16;
        if (Math.abs(data[o+12]-view.position.x)>34 || Math.abs(data[o+14]-view.position.z)>34 ||
            data[o+13]<-40 || (data[o]===0 && data[o+1]===0 && data[o+2]===0)) continue;
        draw.setMatrixAt(draw.count++,carMatrix.fromArray(data,o));
      }
      if (draw.count) {
        draw.instanceMatrix.needsUpdate = true;
        list.push(draw);
      }
    }
    player.model?.traverseVisible(this.collect);
    if (peds) for (const pd of peds.peds) {
      const g = pd.h.group;
      if (!g.visible || g.position.distanceToSquared(view.position) > 26*26) continue;
      g.traverseVisible(this.collect);
    }
    // Shadow-only instances use each model's lightweight closed silhouette,
    // even for parked cars behind the camera. Match suspension and roll.
    const fleet = vehicles.fleet;
    for (const batch of this.cars.values()) batch.count = 0;
    for (const c of vehicles.all()) {
      if (c.hidden || !c.m || Math.abs(c.x-view.position.x)>30 || Math.abs(c.z-view.position.z)>30) continue;
      let batch = this.cars.get(c.m.id);
      if (!batch) {
        batch = new THREE.InstancedMesh(fleet.byId[c.m.id].distant.geometry,this.material,48);
        batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        batch.frustumCulled = false;
        batch.count = 0;
        this.cars.set(c.m.id,batch);
      }
      if (batch.count < batch.instanceMatrix.count) batch.setMatrixAt(batch.count++,fleet.matrix(c,carMatrix));
    }
    for (const batch of this.cars.values()) if (batch.count) {
      batch.instanceMatrix.needsUpdate = true;
      list.push(batch);
    }
    const prev = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(this.target);
      renderer.render(this.scene,this.camera);
      this.calls = renderer.info.render.calls;
      this.triangles = renderer.info.render.triangles;
    } finally {
      renderer.setRenderTarget(prev);
      list.length = 0;
    }
    uniforms.tSunDepth.value = this.target.depthTexture;
    uniforms.uSunMatrix.value.multiplyMatrices(this.matrix,view.matrixWorld);
    const proj = view.projectionMatrix.elements;
    uniforms.uSunParams.value.set(1/proj[0],1/proj[5],1/this.target.width,world.shade.local.value);
  }
}
