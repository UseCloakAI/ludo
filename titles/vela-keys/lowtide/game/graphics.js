import * as THREE from "three";

// Frame budget for visual effects only. Work in windows so a compile, GC or
// an alt-tab cannot ratchet quality down. Recovery needs sustained headroom.
export class FrameBudget {
  constructor() { this.reset(); }
  reset() { this.peak = this.elapsed = this.pressure = this.samples = this.slow = this.fast = this.headroom = 0; }
  sample(ms, capped, limit = 0) {
    if (!(ms > 0) || ms > 1000) return false;
    // A 45 Hz limit on a 60 Hz display alternates short and long frames.
    // Judge manual limits by delivered cadence over the entire window.
    this.elapsed += ms;
    this.peak = Math.max(this.peak, ms);
    if (ms > 36) this.slow++;
    if (ms < (capped ? 34.5 : 26)) this.fast++;
    if (++this.samples < 60) return false;
    if (limit) {
      // Trim a single shader compilation stall from the cadence estimate.
      const target = 1000 / Math.min(limit, 30);
      const ratio = (this.elapsed - this.peak) / ((this.samples - 1) * target);
      this.slow = ratio > 1.09 ? this.samples : 0;
      this.fast = ratio < 1.025 ? this.samples : 0;
    }
    this.peak = this.elapsed = 0;
    const before = this.pressure;
    this.headroom = this.fast >= 56 ? this.headroom+1 : 0;
    if (this.slow >= 15) this.pressure = Math.min(3, before+1);
    else if (this.headroom >= 4) {
      this.pressure = Math.max(0,before-1);
      this.headroom = 0;
    }
    this.samples = this.slow = this.fast = 0;
    return before !== this.pressure;
  }
}

// High's render scale: holds 60 a second by drawing fewer pixels, never by dropping what's in the picture.
// Goes down after three quarters of a second of late frames. Comes back when the GPU has room for the next
// size (its own timer says so, or a run of clean frames does), and waits longer after a try that failed.
export class HighScale {
  static STEPS = [1, .88, .78, .69, .61];
  constructor() { this.step = 0; this.reset(); this.wait = 8; }
  reset() { this.n = this.late = this.clean = 0; }
  get scale() { return HighScale.STEPS[this.step]; }
  sample(ms, gpu = null) {
    if (!(ms > 0) || ms > 250) return false;   // a load, a tab switch
    if (ms > 19.5) this.late++;
    if (++this.n < 45) return false;
    const late = this.late, S = HighScale.STEPS; this.n = this.late = 0;
    if (late >= 14) { this.clean = 0; if (this.raised) { this.wait = Math.min(64, this.wait * 2); this.raised = false; } if (this.step === S.length - 1) return false; this.step++; return true; }
    if (late > 2) { this.clean = 0; return false; }
    if (++this.clean > 4) this.raised = false;
    if (!this.step || this.clean < this.wait || (gpu !== null && gpu * (S[this.step - 1] / S[this.step]) ** 2 > 13)) return false;
    this.step--; this.clean = 0; this.raised = true; return true;
  }
}

export function renderSize(width,height,tier,pressure,software=false) {
  width=Math.max(1,width); height=Math.max(1,height);
  const fallback=software && tier===2;
  const scale=(fallback ? .5 : [1,.78,.63][tier])-Math.max(0,pressure-1)*.05;
  const h = Math.min(height, Math.max(Math.min(fallback ? 360 : 432,height),
    Math.round(Math.min(height*scale,[1440,800,600][tier] * (1 - .08*Math.max(0,pressure-1))))));
  return { w: Math.round(h*width/height), h };
}

// Signals, hydrants and lamps have stable world indices. Compact into a
// separate draw buffer so the owners can keep writing the original slots.
export class PropView {
  constructor(scene, meshes) {
    this.groups = [];
    for (const source of meshes) {
      if (!source?.isInstancedMesh || !source.count) continue;
      const draw = new THREE.InstancedMesh(source.geometry,source.material,source.count);
      draw.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (source.instanceColor) draw.instanceColor = source.instanceColor.clone().setUsage(THREE.DynamicDrawUsage);
      draw.frustumCulled = false;
      draw.matrixAutoUpdate = false;
      draw.renderOrder = source.renderOrder;
      scene.remove(source);
      scene.add(draw);
      source.geometry.computeBoundingSphere();
      this.groups.push({source,draw,slots:new Int32Array(source.count),version:-1});
    }
    this.sphere = new THREE.Sphere();
    this.matrix = new THREE.Matrix4();
  }
  update(frustum, eye, range, aerial) {
    const m = this.matrix, s = this.sphere;
    for (const group of this.groups) {
      const {source,draw,slots} = group;
      if (!source.visible) { draw.visible = false; continue; }
      const im = source.instanceMatrix, src = im.array;
      // reach: small things are gone long before the general range, from the air too
      const r = Math.min(source.userData.reach || Infinity, aerial ? Infinity : range*(source.userData.landscape ? 1.45 : 1));
      let n = 0, changed = im.version !== group.version || source.instanceColor?.version !== group.colorVersion;
      for (let i=0; i<source.count; i++) {
        const o=i*16, x=src[o+12]-eye.x, z=src[o+14]-eye.z;
        if (x*x+z*z>r*r || (src[o]===0 && src[o+1]===0 && src[o+2]===0)) continue;
        m.fromArray(src,o);
        s.copy(source.geometry.boundingSphere).applyMatrix4(m);
        if (!frustum.intersectsSphere(s)) continue;
        if (slots[n]!==i) { slots[n]=i; changed=true; }
        n++;
      }
      // A hidden suffix can contain old transforms when an owner changed
      // several slots but only the visible prefix was uploaded.
      if (n>draw.count) changed=true;
      draw.visible = n>0;
      draw.count = n;
      if (!changed || !n) continue;
      group.version = im.version;
      group.colorVersion = source.instanceColor?.version;
      for (let i=0; i<n; i++) {
        const k=slots[i];
        for (let j=0;j<16;j++) draw.instanceMatrix.array[i*16+j]=src[k*16+j];
        if (draw.instanceColor) draw.instanceColor.copyAt(i,source.instanceColor,k);
      }
      upload(draw.instanceMatrix,n);
      if (draw.instanceColor) upload(draw.instanceColor,n);
    }
  }
}

export function upload(attr,count) {
  attr.clearUpdateRanges();
  attr.addUpdateRange(0,count*attr.itemSize);
  attr.needsUpdate = true;
}

// Opt-in diagnostics. Poll completed WebGL queries only, never wait for the GPU.
export class DrawTimer {
  constructor(gl) {
    this.gl=gl;
    this.ext=gl.getExtension("EXT_disjoint_timer_query_webgl2");
    this.pending=[];
    this.ms=null;
    this.serial=0;
  }
  begin() {
    const {gl,ext,pending}=this;
    if(!ext || gl.isContextLost()) return;
    if(gl.getParameter(ext.GPU_DISJOINT_EXT)) {
      for(const q of pending)gl.deleteQuery(q);
      pending.length=0;
      this.ms=null;
    }
    while(pending.length && gl.getQueryParameter(pending[0],gl.QUERY_RESULT_AVAILABLE)) {
      const q=pending.shift();
      this.ms=gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6;
      this.serial++;
      gl.deleteQuery(q);
    }
    if(pending.length>=6)return;
    this.current=gl.createQuery();
    if(this.current)gl.beginQuery(ext.TIME_ELAPSED_EXT,this.current);
  }
  end() {
    if(!this.current)return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.pending.push(this.current);
    this.current=null;
  }
}
