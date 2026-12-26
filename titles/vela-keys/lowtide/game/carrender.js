import { sections } from "./structure.js?v=dev";
import { wheelSteer } from "./handling.js?v=dev";
import { impactLoad, deformPanel } from "./carimpact.js?v=dev";
/* Drawing the cars. Every car on the island (parked, in traffic, the police, yours) is drawn from here, once a
   frame, from its state: where it is, how its body sits on its springs, where its wheels are on the road.

   - Clean cars are instances: one batch per model for the body (paint per instance), one for its glass, one for all
     the wheels, one each for the brake lamps, the indicators and the police bars, one for the people at the wheel
     of the cars too far away for a real person. Each batch is packed every frame with only the cars in view and in
     range, so a car out of sight costs nothing.
   - A car that's been hit, or has a door open, gets its own body: the same model, subdivided so it can dent, with its
     own paint and glass and lamps. Dents are pushed in where the blow landed and in the direction it came from,
     crumpling, the paint scraped back to metal; glass near a hard hit shatters; lamps break. It never swaps to a
     cheaper car, and there's no limit on how many are hurt.
   - Wheels sit on the road under each corner and turn with the steering and the speed; the body rides above them. */
import * as THREE from "three";
import { upload } from "./graphics.js?v=dev";
import { distantBody, distantWheel, MODELS, STYLE, buildModel, wheelGeometry, bodyMaterial, glassMaterial, wheelMaterial, kitGeometry, partGeometry, PART_KINDS } from "./carmodels.js?v=dev";
const _seat = new THREE.Matrix4(), _seatM = new THREE.Matrix4();
import { flat } from "./ps1.js?v=dev";
import { NIGHT } from "./nightlights.js?v=dev";
import { GFX } from "./gfx/mode.js?v=dev";
import { tailLens, hdTail } from "./gfx/cars.js?v=dev";

const wheelEuler = new THREE.Euler(0,0,0,"YZX");
const faceLeft = new THREE.Quaternion(0,1,0,0);
const FINE = [.18,.32,.48], NEAR = 32;   // NEAR: past this a car is drawn with its light model
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, "YXZ"), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _v = new THREE.Vector3(), _c = new THREE.Color();
const _o = new THREE.Vector3(), _s2 = new THREE.Vector3(), _fr = new THREE.Frustum(), _pm = new THREE.Matrix4(), _sp = new THREE.Sphere(), _w = new THREE.Matrix4(), _l = new THREE.Matrix4();

// join baked geometries (same attributes) into one
function join(list) {
  const names = ["position", "color", "uv", "aPaint", "aGlow", "normal"], out = new THREE.BufferGeometry();
  for (const n of names) {
    if (!list[0].attributes[n]) continue;
    const size = list[0].attributes[n].itemSize, tot = list.reduce((a, g) => a + g.attributes[n].array.length, 0), arr = new Float32Array(tot); let o = 0;
    for (const g of list) { arr.set(g.attributes[n].array, o); o += g.attributes[n].array.length; }
    out.setAttribute(n, new THREE.BufferAttribute(arr, size));
  }
  if (!out.attributes.normal) out.computeVertexNormals();
  out.computeBoundingSphere(); return out;
}
// a copy with its own position, colour, paint and glow (the things a dent, a scrape or a broken lamp change)
function own(g) {
  const out = new THREE.BufferGeometry();
  for (const n of ["position", "color", "uv", "aPaint", "aGlow", "normal"]) if (g.attributes[n]) out.setAttribute(n, g.attributes[n].clone());
  out.userData = { shell: g.userData.shell, ranges: g.userData.ranges.map(r=>({...r})), orig: g.attributes.position.array };
  out.boundingSphere = g.boundingSphere.clone(); return out;
}
// the garage's lamp tints (multiplied into the headlamp lenses) and underglow colours
export const LAMP_TINT = { 1: [1, 0.84, 0.38], 2: [0.42, 0.44, 0.5] }, GLOW_COL = { 1: 0x30d8ff, 2: 0xff3060, 3: 0x60ff70, 4: 0xb050ff, 5: 0xffffff };
// does this car's garage work need a body of its own (anything the shared batch can't draw)?
export const ownBody = (c) => { const d = c.mods; if (!d) return false; if (d.kit || d.tint || d.lamps || d.glow) return true; for (const k in PART_KINDS) if (d[k]) return true; return false; };
/* ---------------- a car of its own ---------------- */
const _triangle = new THREE.Triangle(), _closest = new THREE.Vector3();
const _panePoint = new THREE.Vector3(), _inverse = new THREE.Quaternion();
class Detail {
  constructor(fleet, c) {
    this.tier=fleet.crashTier;
    const m = c.m, G = buildModel(m, FINE[this.tier]);
    this.c = c; this.G = G; this.fleet = fleet;
    this.mat = bodyMaterial(false); this.mat.userData.u.uPaint.value.set(c.paint ?? 0xffffff);
    this.glassMat = fleet.glassMat;
    this.body = own(G.body); this.glass = own(G.glass); this.door = own(G.door); this.doorGlass = own(G.doorGlass); this.door2 = own(G.door2); this.doorGlass2 = own(G.doorGlass2);
    this.group = new THREE.Group(); this.group.matrixAutoUpdate = false;
    const bm = new THREE.Mesh(this.body, this.mat), gm = new THREE.Mesh(this.glass, this.glassMat);
    gm.renderOrder = 3;
    this.pivot = new THREE.Group(); this.pivot.position.copy(G.hinge);
    const dm = new THREE.Mesh(this.door, this.mat), dg = new THREE.Mesh(this.doorGlass, this.glassMat); dg.renderOrder = 3;
    dm.position.copy(G.hinge).negate(); dg.position.copy(G.hinge).negate();
    this.pivot.add(dm, dg);
    // the passenger's door, on its own hinge
    this.pivot2 = new THREE.Group(); this.pivot2.position.copy(G.hinge2);
    const dm2 = new THREE.Mesh(this.door2, this.mat), dg2 = new THREE.Mesh(this.doorGlass2, this.glassMat); dg2.renderOrder = 3;
    dm2.position.copy(G.hinge2).negate(); dg2.position.copy(G.hinge2).negate(); this.pivot2.add(dm2, dg2);
    this.group.add(bm, gm, this.pivot, this.pivot2);
    for (const o of [bm, gm, dm, dg, dm2, dg2]) o.frustumCulled = false;
    fleet.scene.add(this.group);
    this.lamps = { head0: true, head1: true, tail0: true, tail1: true, sigF0: true, sigF1: true };
    this.panes = G.glass.userData.ranges.map((r) => ({ ...r, ok: true }));
    this.doorPanes = G.doorGlass.userData.ranges.map((r) => ({ ...r, ok: true }));
    this.doorPanes2 = G.doorGlass2.userData.ranges.map((r) => ({ ...r, ok: true }));
    this.windows = [[this.panes,this.glass], [this.doorPanes,this.doorGlass,this.pivot],
      [this.doorPanes2,this.doorGlass2,this.pivot2]];
    this.shells = [this.body,this.door,this.door2];
    this.panels = {};
    for (const spec of G.panels) {
      const pivot = new THREE.Group();
      pivot.position.copy(spec.pivot);
      this.group.add(pivot);
      const mount = (geo, mat) => {
        const mesh = new THREE.Mesh(geo,mat);
        mesh.position.copy(spec.pivot).negate();
        mesh.frustumCulled = false;
        pivot.add(mesh);
        return mesh;
      };
      const shell = own(spec.body);
      mount(shell,this.mat);
      this.shells.push(shell);
      if (spec.glass) {
        const g = own(spec.glass);
        mount(g,c.mods?.tint ? fleet.tint(c.mods.tint) : this.glassMat).renderOrder=3;
        this.windows.push([g.userData.ranges.map(r=>({...r,ok:true})),g,pivot]);
      }
      let insert = null;
      if (spec.insert) {
        insert = new THREE.Mesh(spec.insert,this.mat);
        insert.visible = false;
        this.group.add(insert);
      }
      this.panels[spec.key] = {spec,pivot,insert,mount,shell};
    }
    this.dirty = false; this.charred = false; this.gone = new Set(); this.knock = {};
    // the garage's work: a spoiler in the car's paint, tinted glass
    const mods = c.mods || {}, kit = kitGeometry(m, mods.kit);
    this.extras=[];
    const accessory=(source,key)=>{
      if (!source) return;
      const g=own(source);
      this.shells.push(g);
      this.extras.push({g,key});
      if (this.panels[key]) this.panels[key].mount(g,this.mat);
      else {
        const mesh=new THREE.Mesh(g,this.mat);
        mesh.frustumCulled=false;
        this.group.add(mesh);
      }
    };
    accessory(kit,"trunk");
    for (const k in PART_KINDS) if (mods[k])
      accessory(partGeometry(m,k,mods[k]),k==="hood"?"hood":"body");
    if (mods.tint) { const tm = fleet.tint(mods.tint); for (const g of [gm, dg, dg2]) g.material = tm; this.glassMat = tm; }
    // headlamp lenses: yellow or smoked
    if (mods.lamps) {
      const tc = LAMP_TINT[mods.lamps], col = this.body.attributes.color.array;
      if (tc) for (const r of this.body.userData.ranges) if (r.tag && /^head/.test(r.tag) && r.glow > 0.5) for (let i = r.start; i < r.start + r.count; i++) { col[i * 3] *= tc[0]; col[i * 3 + 1] *= tc[1]; col[i * 3 + 2] *= tc[2]; }
      this.body.attributes.color.needsUpdate = true;
    }
    // underglow: a soft coloured light on the road under the car (one quad, added, no depth write)
    if (mods.glow) {
      const hl = G.half[1], uc = new THREE.Color(GLOW_COL[mods.glow] || 0x40e0ff);
      const um = new THREE.MeshBasicMaterial({ color: uc, map: fleet.glowTex(), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      const q = new THREE.Mesh(new THREE.PlaneGeometry(m.W + 1.1, 2 * hl + 1.2).rotateX(-Math.PI / 2).translate(0, 0.03, 0), um);
      q.frustumCulled = false; q.renderOrder = 2; this.glow = q; this.group.add(q);
    }
  }
  set paint(v) { this.mat.userData.u.uPaint.value.set(v); }
  place(M, open, open2 = 0) {
    this.group.matrix.copy(M); this.group.matrixWorldNeedsUpdate = true; this.group.visible = true;
    for (const key in this.panels) {
      const {spec,pivot,insert} = this.panels[key];
      const t = this.c.panels?.[key]?.value || 0;
      pivot.rotation[spec.axis] = t*spec.angle;
      if (insert) insert.visible = t > .001;
    }
    this.pivot.rotation.y = -open * 1.15; this.pivot2.rotation.y = open2 * 1.15;
  }
  hide() { this.group.visible = false; }
  dispose(scene) { scene.remove(this.group); for (const g of this.shells) g.dispose(); for (const [,g] of this.windows) g.dispose(); this.mat.dispose(); if (this.glow) { this.glow.geometry.dispose(); this.glow.material.dispose(); } }
  // Blend only changed vertices. Resolve the previous stroke before
  // computing a second hit so no permanent deformation is lost.
  advanceDent(dt) {
    const pulse=this.pulse;
    if (!pulse) return;
    pulse.age=Math.min(1,pulse.age+dt/pulse.duration);
    const remaining=(1-pulse.age)**2;
    for (const {attr,delta} of pulse.changes) {
      const pos=attr.array;
      for (let i=0;i<delta.length;i+=7) {
        const j=delta[i];
        pos[j]=delta[i+1]-remaining*delta[i+4];
        pos[j+1]=delta[i+2]-remaining*delta[i+5];
        pos[j+2]=delta[i+3]-remaining*delta[i+6];
      }
      attr.needsUpdate=true;
    }
    if (pulse.age===1) this.pulse=null;
  }
  // Break components by load at their mounts, independently of the shell.
  hit(p, dir, v, share=1, load=impactLoad(this.c.m,p,dir,v,share)) {
    const out = { glass:0, lamps:[], pops:[], parts:[] };
    if (!load) return out;
    this.advanceDent(1);
    this.dirty=true;
    const m=this.c.m, h=load;
    if (h.animate && h.duration>.032 && this.tier<2) {
      this.pulse={duration:h.duration,age:0,changes:[]};
      h.changes=this.pulse.changes;
    }
    const {side,vertical,depth,face,sign,half,spread}=h;
    this.crush=(this.crush||0)+depth;
    if (!vertical) h.sections=sections(m,h,this.tier);
    deformPanel(this.body,"body",m,h);
    if (side || vertical) {
      if (!this.c.door && (vertical || sign>0)) deformPanel(this.door,"door",m,h);
      if (!this.c.door2 && (vertical || sign<0)) deformPanel(this.door2,"door2",m,h);
    }
    for (const key in this.panels) {
      const panel=this.panels[key];
      if (!this.c.panels?.[key]?.value) deformPanel(panel.shell,key,m,h);
    }
    for (const {g,key} of this.extras)
      if (!this.c.panels?.[key]?.value) deformPanel(g,key,m,h);
    // Sample the rigid lamp mounts once per collision. The brake and
    // indicator overlays must travel with the lens even on a small dent.
    this.mounts ||= {};
    const pos=this.body.attributes.position.array, rest=this.body.userData.orig;
    for (const r of this.body.userData.ranges) {
      if (!this.lamps[r.tag] || r.removed) continue;
      const j=r.start*3;
      const offset=this.mounts[r.tag] ||= new THREE.Vector3();
      offset.set(pos[j]-rest[j],pos[j+1]-rest[j+1],pos[j+2]-rest[j+2]);
    }
    // A blow to a corner should not knock out lights across the car.
    const release=(tag,burst=false,near=null)=>{
      const piece=this.detach(tag,near);
      if (!piece) return;
      if (burst) { piece.burst=true; out.pops.push(piece.c); }
      out.parts.push(piece);
    };
    if (!vertical && depth>.067) {
      const seen=new Set();
      for (const r of this.body.userData.ranges) {
        const tag=r.tag;
        if (!tag || seen.has(tag) || (!(tag in this.lamps) && tag!=="grille")) continue;
        const [x,y,z]=r.c;
        const edge=Math.max(0,Math.abs((side?z:x)-h.along)-half);
        const distance=side ? Math.abs(p.x-x) : Math.abs(p.z-z);
        if (distance>.56 || edge>spread || Math.abs(y-p.y)>.58) continue;
        const stress=depth*(1-edge/spread)*(1-distance*.66);
        if (stress<.074) continue;
        seen.add(tag);
        this.knock[tag]=(this.knock[tag]||0)+stress;
        if (tag==="grille") {
          if (this.knock[tag]>.28) release(tag,true);
          continue;
        }
        if (this.lamps[tag]) {
          this.lamps[tag]=false;
          for (const part of this.body.userData.ranges) if (part.tag===tag) this.dark(part);
          out.lamps.push(tag);
        }
        if (this.knock[tag]>.29 && !r.removed) release(tag,true);
        if (this.knock[tag]>.39 && !tag.startsWith("sig")) release(tag.replace(/^(head|tail)/,"$1B"));
      }
      if (!side) {
        const tag=face==="front"?"bumperF":"bumperR";
        this.knock[tag]=(this.knock[tag]||0)+depth;
        if (this.knock[tag]>.47) release(tag);
      }
      if (side && Math.abs(h.z-m.cab.zf+.09)<.48 && h.y>m.cab.belt-.42) release("mirror",false,p);
    }
    if (depth>.065) {
      for (const [panes,g,pivot] of this.windows) for (const pn of panes) {
        if (!pn.ok) continue;
        const distance=this.paneDistance(p,g,pn,pivot);
        const front=g===this.glass && pn===this.panes[0];
        const rear=!pivot && pn.c[2]<m.cab.zr+.65 && Math.abs(pn.c[0])<.2 ||
          pivot===this.panels.trunk.pivot;
        const flex=front && face==="front" || rear && face==="rear";
        const near=distance<.16+depth*2.45 && (side || vertical || distance<.72);
        // A displaced pillar can break the adjoining window even
        // when the striking object is below the window itself.
        const rack=side && depth>.14 && sign*pn.c[0]>m.W*.23 &&
          Math.abs(pn.c[2]-h.z)<half+.68 && distance<1;
        if (rack || near || (flex && depth*(.63+.37*h.center)>.355)) {
          this.smash(g,pn); out.glass++;
        }
      }
    }
    if (this.pulse) {
      // Removed parts have collapsed triangles now. Never restore them.
      for (const {attr,delta} of this.pulse.changes) {
        let n=0;
        for (let i=0;i<delta.length;i+=7) {
          const j=delta[i];
          if (attr.array[j]!==delta[i+1] || attr.array[j+1]!==delta[i+2] || attr.array[j+2]!==delta[i+3]) continue;
          for (let k=0;k<7;k++) delta[n++]=delta[i+k];
        }
        delta.length=n;
      }
      delete h.changes;
    }
    return out;
  }
  /* a part knocked clean off: its triangles fold away to nothing on the car. Returns where it was (car space), its
     size and its colour, for the piece that falls to the road (or null if there's nothing left to come off) */
  detach(tag, near) {
    const ok = [];
    for (const [k, g] of [["b", this.body], ["d", this.door], ["e", this.door2]]) for (const r of g.userData.ranges) {
      if (r.tag !== tag || this.gone.has(k + r.start)) continue;
      if (near && Math.hypot(r.c[0] - near.x, r.c[1] - near.y, r.c[2] - near.z) > 1.3) continue;
      ok.push([k, g, r]);
    }
    if (!ok.length) return null;
    if (!near) this.gone.add(tag);
    // The debris uses the actual curved part at the moment of separation.
    const positions=new Float32Array(ok.reduce((n,[,,r])=>n+r.count*3,0));
    let cursor=0;
    const lo = [9, 9, 9], hi = [-9, -9, -9]; let col = null;
    for (const [k, g, r] of ok) {
      this.gone.add(k + r.start);
      r.removed=true;
      positions.set(g.attributes.position.array.subarray(r.start*3,(r.start+r.count)*3),cursor);
      cursor+=r.count*3;
      const A = g.attributes.position.array;
      for (let i = r.start; i < r.start + r.count; i++) for (let j = 0; j < 3; j++) { const x = A[i * 3 + j]; if (x < lo[j]) lo[j] = x; if (x > hi[j]) hi[j] = x; }
      if (!col) { const C = g.attributes.color.array, pa = g.attributes.aPaint.array[r.start]; col = new THREE.Color(C[r.start * 3], C[r.start * 3 + 1], C[r.start * 3 + 2]); if (pa > 0.5) col.multiply(this.mat.userData.u.uPaint.value); }
      for (let i = r.start; i < r.start + r.count; i++) { A[i * 3] = r.c[0]; A[i * 3 + 1] = r.c[1]; A[i * 3 + 2] = r.c[2]; }
      g.attributes.position.needsUpdate = true;
    }
    if (tag==="mirror") {
      const side=near.x>0?1:-1;
      for (const [panes,g] of this.windows) for (const pane of panes)
        if (pane.ok && pane.tag==="lens" && side*pane.c[0]>0) this.smash(g,pane);
    }
    return { tag, positions, c: new THREE.Vector3((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2), size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], col };
  }
  // Test the actual pane in hinge space, including the corners of open windows.
  paneDistance(point, g, pn, pivot) {
    const p = _panePoint.copy(point);
    if (pivot) p.sub(pivot.position).applyQuaternion(_inverse.copy(pivot.quaternion).invert()).add(pivot.position);
    const a = g.attributes.position;
    let best = Infinity;
    for (let i=pn.start;i<pn.start+pn.count;i+=3) {
      _triangle.setFromAttributeAndIndices(a,i,i+1,i+2);
      best = Math.min(best,_triangle.closestPointToPoint(p,_closest).distanceToSquared(p));
    }
    return Math.sqrt(best);
  }
  smash(g, pn) {
    this.dirty = true;
    if (!pn.ok) return;
    if (!this.charred && !this.c.hidden) {
      const shards = this.fleet.shards ||= new SafetyGlass(this.fleet.scene);
      const pivot = this.windows.find(set=>set[1]===g)?.[2];
      shards.scatter(this.c,g,pn,pivot,this.fleet.matrix(this.c,_shardMatrix));
    }
    this.brokenGlass=true;
    pn.ok = false; const A = g.attributes.position.array;
    for (let i = pn.start; i < pn.start + pn.count; i++) { A[i * 3] = pn.c[0]; A[i * 3 + 1] = pn.c[1]; A[i * 3 + 2] = pn.c[2]; }
    g.attributes.position.needsUpdate = true;
  }
  dark(r) {
    const gl = this.body.attributes.aGlow.array, col = this.body.attributes.color.array;
    for (let i = r.start; i < r.start + r.count; i++) { gl[i] = 0; col[i * 3] *= 0.25; col[i * 3 + 1] *= 0.25; col[i * 3 + 2] *= 0.25; }
    this.body.attributes.aGlow.needsUpdate = true; this.body.attributes.color.needsUpdate = true;
  }
  // burnt out: black, no glass, no lamps
  char() {
    if (this.charred) return; this.charred = true;
    this.mat.color.setRGB(0.13, 0.12, 0.11); this.mat.userData.u.uGlow.value = 0;
    for (const [list,g] of this.windows) for (const pn of list) if (pn.ok) this.smash(g,pn);
    for (const k in this.lamps) this.lamps[k] = false;
  }
  // a hurt car's paint dulls a little (soot, dirt), not a different car
  tint(k) { this.mat.color.setScalar(0.55 + 0.45 * k); }
}

const _shardMatrix = new THREE.Matrix4();
// A single reusable shard buffer for the entire fleet. Allocate it only on
// the first break, and stop updating it as soon as the last shard settles.
class SafetyGlass {
  constructor(scene) {
    this.pool = Array.from({length:96},()=>({p:new THREE.Vector3(),v:new THREE.Vector3(),life:0}));
    this.cursor = 0;
    const geo = new THREE.BufferGeometry();
    this.positions = new THREE.BufferAttribute(new Float32Array(this.pool.length*9),3);
    geo.setAttribute("position",this.positions.setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.Mesh(geo,new THREE.MeshBasicMaterial({
      color:0xbce3ed,side:THREE.DoubleSide,transparent:true,opacity:.72,depthWrite:false,forceSinglePass:true
    }));
    this.mesh.frustumCulled=false;
    this.mesh.visible=false;
    this.mesh.renderOrder=4;
    scene.add(this.mesh);
  }
  scatter(c,g,pn,pivot,matrix) {
    const count=pn.tag==="lens"?4:14;
    for (let i=0;i<count;i++) {
      const s=this.pool[this.cursor++ % this.pool.length];
      s.p.fromBufferAttribute(g.attributes.position,pn.start+i%pn.count);
      s.p.lerp(_panePoint.fromArray(pn.c),Math.random());
      if (pivot) s.p.sub(pivot.position).applyQuaternion(pivot.quaternion).add(pivot.position);
      s.p.applyMatrix4(matrix);
      s.v.set((c.vx||0)*.45+Math.random()*5-2.5,Math.random()*3,(c.vz||0)*.45+Math.random()*5-2.5);
      s.floor=c.y||0;
      s.life=.48+Math.random()*.48;
      s.size=.02+Math.random()*.04;
    }
    this.mesh.visible=true;
  }
  tick(dt) {
    if (!this.mesh.visible) return;
    let n=0;
    for (const s of this.pool) {
      if (s.life<=0 || (s.life-=dt)<=0) continue;
      s.v.y-=dt*9.81;
      s.p.addScaledVector(s.v,dt);
      const {x,y,z}=s.p;
      if (y<s.floor) { s.life=0; continue; }
      const a=s.life*23, r=s.size*Math.min(1,s.life*6);
      this.positions.setXYZ(n++,x,y,z);
      this.positions.setXYZ(n++,x+r*Math.sin(a),y+r*.45,z+r*Math.cos(a));
      this.positions.setXYZ(n++,x-r*.5,y-r*Math.cos(a),z+r*.35);
    }
    this.mesh.visible=n>0;
    this.mesh.geometry.setDrawRange(0,n);
    this.positions.needsUpdate=true;
  }
}

// A compact point-spread texture for lamps. Depth testing keeps the glow
// behind walls. The whole street shares one batch, including light bars.
function lampTexture() {
  const size=48, data=new Uint8Array(size*size*4);
  for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
    const u=(x+.5)/size*2-1, v=(y+.5)/size*2-1, r2=u*u+v*v;
    const i=(y*size+x)*4;
    data[i]=data[i+1]=data[i+2]=255;
    data[i+3]=Math.round(255*Math.max(0,1-r2)**2/(1+16*r2));
  }
  const tex=new THREE.DataTexture(data,size,size);
  tex.magFilter=tex.minFilter=THREE.LinearFilter;
  tex.needsUpdate=true;
  return tex;
}

/* ---------------- the fleet ---------------- */
export class Fleet {
  constructor(scene, opts = {}) {
    this.scene = scene; this.range = opts.range || 260; this.t = 0; this.details = new Set();
    this.glassMat = glassMaterial();
    const inst = (geo, mat, n, order = 0) => { const im = new THREE.InstancedMesh(geo, mat, n); im.frustumCulled = false; im.count = 0; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.renderOrder = order; scene.add(im); return im; };
    this.inst = inst;
    this.batches = MODELS.map((m) => {
      // Full cabin, reduced shell and distant silhouette share model measurements.
      const G = buildModel(m, 0), body = join([G.body, G.door, G.door2, ...G.panels.map(p=>p.body)]), glass = join([G.glass, G.doorGlass, G.doorGlass2, ...G.panels.map(p=>p.glass).filter(Boolean)]);
      const F = buildModel(m, 0, 1), bodyF = join([F.body, F.door, F.door2, ...F.panels.map(p=>p.body)]), glassF = join([F.glass, F.doorGlass, F.doorGlass2, ...F.panels.map(p=>p.glass).filter(Boolean)]);
      const bm = bodyMaterial(true);
      const b = { m, G, distant: inst(distantBody(m),bm,64), nD:0, cap: 32, capF: 32, body: inst(body, bm, 32), glass: inst(glass, this.glassMat, 32, 3), bodyF: inst(bodyF, bm, 32), glassF: inst(glassF, this.glassMat, 32, 3), n: 0, nF: 0 };
      for (const k of ["body", "bodyF", "distant"]) { b[k].setColorAt(0, _c.set(0xffffff)); b[k].instanceColor.setUsage(THREE.DynamicDrawUsage); }
      return b;
    });
    this.byId = Object.fromEntries(this.batches.map((b) => [b.m.id, b]));
    // wheels: four a car, one batch per kind of wheel
    const wm = wheelMaterial();
    this.wheelSets = { distant:{im:inst(distantWheel(),wm,4*256),n:0} }; for (const m of MODELS) { const st = (STYLE[m.id] || {}).wheel || "alloy"; if (!this.wheelSets[st]) this.wheelSets[st] = { im: inst(wheelGeometry(st), wm, 4 * 128), n: 0 }; }
    if (!this.wheelSets.alloy) this.wheelSets.alloy = { im: inst(wheelGeometry("alloy"), wm, 4 * 128), n: 0 };
    this.wheels = this.wheelSets.alloy.im;
    this.wheelOf = Object.fromEntries(MODELS.map((m) => [m.id, this.wheelSets[(STYLE[m.id] || {}).wheel || "alloy"]]));
    // headlights at night: the light they throw lands on things through nightlights.js (no cones, no decals)
    this.nf = 0; this.player = null;
    // lamps that change: the brake lamps (dim, bright when braking), the indicators, the police lights
    const B = (o) => new THREE.MeshBasicMaterial(o), box = new THREE.BoxGeometry(1, 1, 1);
    this.brakes = GFX.hd ? inst(tailLens(), hdTail(), 2 * 256) : inst(box, B({ color: 0xffffff }), 2 * 256); this.brakes.setColorAt(0, _c.set(0xffffff)); this.brakes.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.inds = inst(box, B({ color: 0xffa020 }), 4 * 96);
    this.halos = inst(new THREE.PlaneGeometry(), B({
      map:lampTexture(), transparent:true, blending:THREE.AdditiveBlending,
      depthWrite:false, toneMapped:false
    }),256,5);
    this.halos.setColorAt(0,_c.set(0xffffff));
    this.halos.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.barR = inst(box, B({ color: 0xff2030 }), 24); this.barB = inst(box, B({ color: 0x2060ff }), 24);
    // the people in cars nobody is animating (riders.js): added once the characters have loaded
    this.riders = []; this.riderMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    // instanced soft-edged dark contact shadow beneath every car (1 draw call, flat no-snap)
    let shTex = null;
    if (typeof document !== "undefined") {
      const sc = document.createElement("canvas"); sc.width = sc.height = 64;
      const sg = sc.getContext && sc.getContext("2d");
      if (sg) {
        const gr = sg.createRadialGradient(32, 32, 8, 32, 32, 31);
        gr.addColorStop(0, "rgba(0,0,0,0.72)"); gr.addColorStop(0.68, "rgba(0,0,0,0.52)"); gr.addColorStop(1, "rgba(0,0,0,0)");
        sg.fillStyle = gr; sg.fillRect(0, 0, 64, 64);
        shTex = new THREE.CanvasTexture(sc); shTex.magFilter = THREE.NearestFilter;
      }
    }
    const shMat = new THREE.MeshBasicMaterial({ color: 0x05070a, map: shTex, transparent: true, opacity: 0.72, depthWrite: false, ...flat(-2) });
    this.shadows = inst(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), shMat, 256, 1);
    this.meshes = this.meshList();
  }
  meshList() { return [...this.batches.flatMap((b) => [b.body, b.glass, b.bodyF, b.glassF, b.distant]), ...Object.values(this.wheelSets).map((w) => w.im), this.shadows, this.brakes, this.inds, this.halos, this.barR, this.barB, ...this.riders.flatMap((r) => [r.far, ...r.near].map((d) => d.im))]; }
  // someone to put in cars: kind "driver", "police" or "swat" (see seated() in riders.js)
  addRider(kind, model) {
    const lot = (geometry, material, name) => { const im = this.inst(geometry, material, 8); im.name = name; im.userData.rider = true; return { im, n: 0, cap: 8 }; };
    this.riders.push({ kind, far: lot(model.far, this.riderMat, "outfit"), near: model.near.map((p) => lot(p.geometry, p.material, p.name)) });
    this.meshes = this.meshList(); return this.riders.length - 1;
  }
  ride(r, M, close) { for (const d of close ? r.near : [r.far]) { if (d.n >= d.cap) { const nm = d.im.name; d.cap *= 2; this.grow(d, "im", d.cap); d.im.name = nm; d.im.userData.rider = true; } d.im.setMatrixAt(d.n++, M); } }
  setNight(nf) {
    this.nf = nf || 0;
    const g = 0.55 + 1.15 * Math.max(0, Math.min(1, nf || 0));
    for (const b of this.batches) if (b.body.material.userData.u) b.body.material.userData.u.uGlow.value = g;
    for (const d of this.details) if (!d.charred && d.mat.userData.u) d.mat.userData.u.uGlow.value = g;
  }
  // grow a batch that's run out of room (rare: lots of one model in view)
  grow(b, key, cap2) {
    const old = b[key], im = this.inst(old.geometry, old.material, cap2, old.renderOrder);
    const prev = key==="distant" ? b.nD : (key === "bodyF" || key === "glassF" ? b.nF : b.n) || 0;
    if (prev > 0) im.instanceMatrix.array.set(old.instanceMatrix.array.subarray(0, prev * 16));
    if (old.instanceColor) {
      im.setColorAt(0, _c.set(0xffffff)); im.instanceColor.setUsage(THREE.DynamicDrawUsage);
      if (prev > 0) im.instanceColor.array.set(old.instanceColor.array.subarray(0, prev * 3));
    }
    this.scene.remove(old); old.dispose(); b[key] = im; this.meshes = this.meshList();
    return im;
  }
  // the body's world matrix: position on its springs, heading, the ground's slope and the body's pitch and roll
  matrix(c, out = new THREE.Matrix4()) {
    const flat = (c.flats ? -0.06 : 0) - (c.mods && c.mods.lower ? 0.035 * c.mods.lower : 0);   // the garage's lowered springs
    const tip = (c.tip || 0) * (c.tipS || 0);   // up on two wheels (carphys.js ride): about the outside wheels, so the middle rises
    _e.set((c.pitch || 0) - (c.gp || 0), c.a + (c.bend || 0) * 0.5, (c.roll || 0) + (c.gr || 0) + (c.bend || 0) + (c.flip || 0) + tip);
    _q.setFromEuler(_e);
    let drop = (c.heave || 0) + flat;
    // a pickup's bed sits over the rear tyres: however far the body squats, rolls or is lowered, it stops short of them
    if (c.m && c.m.bed && !c.flip && !(c.airT > 0.05)) {
      const m = c.m, low = drop + Math.min(0, -m.axle[1] * Math.sin(c.pitch || 0)) - Math.abs(Math.sin(c.roll || 0)) * m.track / 2, room = m.bed.floor - 2 * m.wheelR - 0.03;
      if (low < -room) drop += -room - low;
    }
    _p.set(c.x, (c.y || 0) + drop + (c.lift || 0) + (tip ? Math.abs(Math.sin(tip)) * (c.S ? c.S.track / 2 : 0.8) : 0), c.z);
    // a car rolling over turns about the middle of its body, not the road under it: upside down it lies on its roof,
    // on its side it lies on its side (it used to swing about its base and end up with the roof under the road)
    const f = c.flip || 0;
    if (f && c.m) {
      const hc = c.m.cab.roof * 0.5, hw = c.S ? c.S.hw : 0.9, sf = Math.abs(Math.sin(f)), cf = Math.abs(Math.cos(f));
      // Free flight follows the ballistic centre. The support radius
      // lifts it only when a corner would penetrate the pavement.
      _p.y = Math.max(_p.y+hc,(c.gy ?? c.y)+hw*sf+hc*cf);
      _o.set(0, -hc, 0).applyQuaternion(_q); _p.add(_o);
    }
    return out.compose(_p, _q, _s);
  }
  // a car gets its own body (dentable) from now on
  detail(c) {
    if (!c.detail) { c.detail = new Detail(this, c); this.details.add(c.detail); if (c.charred) c.detail.char(); }
    return c.detail;
  }
  get crashTier() { return this.veryLow ? 2 : this.range<200 ? 1 : 0; }
  warm(m) { buildModel(m, FINE[this.crashTier]); }
  // tinted glass for the garage: 1 light, 2 limo
  tint(k) { this.tints = this.tints || {}; if (!this.tints[k]) { const g = glassMaterial(); g.color.set(k > 1 ? 0x05080b : 0x0c1218); g.opacity = k > 1 ? 0.95 : 0.86; this.tints[k] = g; } return this.tints[k]; }
  // the underglow's soft round falloff (made once)
  glowTex() {
    if (this._gt !== undefined) return this._gt;
    this._gt = null;
    if (typeof document !== "undefined") { const cv = document.createElement("canvas"); cv.width = cv.height = 32; const g = cv.getContext && cv.getContext("2d");
      if (g) { const gr = g.createRadialGradient(16, 16, 2, 16, 16, 16); gr.addColorStop(0, "rgba(255,255,255,0.9)"); gr.addColorStop(0.6, "rgba(255,255,255,0.35)"); gr.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = gr; g.fillRect(0, 0, 32, 32); this._gt = new THREE.CanvasTexture(cv); } }
    return this._gt;
  }
  // a kind of wheel, made the first time a car wants it (the garage's wheels)
  wheelSet(st) { if (!this.wheelSets[st]) { this.wheelSets[st] = { im: this.inst(wheelGeometry(st), this.wheels.material, 4 * 32), n: 0 }; this.meshes = this.meshList(); } return this.wheelSets[st]; }
  // the garage changed the car: build its own body again (and with it the kit and the glass)
  refit(c) { this.drop(c); if (ownBody(c)) this.detail(c); }
  drop(c) { if (c.detail) { this.details.delete(c.detail); c.detail.dispose(this.scene); c.detail = null; } }
  halo(cam, point, diameter, rgb, power) {
    const n=this.haloCount;
    if(n>=this.halos.instanceMatrix.count || power<.01) return;
    _o.copy(point).lerp(cam.position, .12/Math.max(1,point.distanceTo(cam.position)));
    _l.compose(_o,cam.quaternion,_s2.set(diameter,diameter,1));
    this.halos.setMatrixAt(n,_l);
    this.halos.setColorAt(n,_c.set(rgb).multiplyScalar(power));
    this.haloCount++;
  }
  /* draw. cars: every car; cam: the camera */
  render(cars, cam, dt) {
    this.t += dt;
    this.shards?.tick(dt);
    cam.updateMatrixWorld(); _pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); _fr.setFromProjectionMatrix(_pm);
    const cx = cam.position.x, cz = cam.position.z, R2 = this.range * this.range;
    for (const b of this.batches) b.n = b.nF = b.nD = 0; for (const r of this.riders) { r.far.n = 0; for (const d of r.near) d.n = 0; }
    this.haloCount=0;
    let ns = 0, nb = 0, ni = 0, nbar = 0;
    for (const k in this.wheelSets) this.wheelSets[k].n = 0;
    const lit = Math.max(0, Math.min(1, (this.nf - 0.3) / 0.45));
    const blink = (k) => ((this.t * 1.6 + k * 0.13) % 1) < 0.5, flash = (k) => ((this.t * 1.45 + k * 0.3) % 1);
    const lens = cam.projectionMatrix.elements[5] / 1.428;
    const far = (this.veryLow ? 31 : this.range<200 ? 46 : 65)*lens;
    const wheelRange = (this.veryLow ? 16 : 28)*lens;
    for (const c of cars) {
      if (c.detail?.pulse) c.detail.advanceDent(dt);
      if (c.hidden || !c.m) { if (c.detail) c.detail.hide(); continue; }
      const dx = c.x - cx, dz = c.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 > R2) { if (c.detail) c.detail.hide(); continue; }
      if (c.siren && !c.wreck && lit>0 && d2<45*45 && !c.flip) {
        NIGHT.beacon(c.x,(c.y || 0)+c.m.cab.roof+.24,c.z,d2,flash(c.i || 0));
      }
      _sp.center.set(c.x, (c.y || 0) + 0.8, c.z); _sp.radius = c.S ? c.S.hl + 0.6 : 3;
      if (!_fr.intersectsSphere(_sp)) { if (c.detail) c.detail.hide(); continue; }
      const M = this.matrix(c, _w), m = c.m, G = this.byId[m.id].G;
      const separate = c.panels || c.door > .001 || c.door2 > .001 || ownBody(c);
      if (separate && !c.detail) this.detail(c);
      if (!separate && c.detail && !c.detail.dirty && !c.charred && !c.detail.charred) this.drop(c);
      // A few centimetres of paint damage are subpixel at distance. Keep
      // the dent in memory, but put these cars back in the far batch.
      const minor=c.detail && !separate && !c.flip && !c.charred && !c.detail.charred &&
        c.detail.crush<.067 && !c.detail.brokenGlass && !c.detail.gone.size && d2>(this.veryLow?36*36:56*56);
      const distant = d2>far*far && !c.flip && (!c.detail || minor);
      if (c.detail && !minor) c.detail.place(M, c.door || 0, c.door2 || 0);
      else {
        if (minor) c.detail.hide();
        const b = this.byId[m.id];
        if (distant) {
          if (b.nD>=b.distant.instanceMatrix.count) this.grow(b,"distant",2*b.nD);
          b.distant.setMatrixAt(b.nD,M);
          b.distant.setColorAt(b.nD++,_c.set(c.paint ?? 0xffffff));
        } else if (d2 < (this.veryLow ? 21*21 : NEAR*NEAR)*lens*lens || c.flip) { if (b.n >= b.cap) { b.cap *= 2; this.grow(b, "body", b.cap); this.grow(b, "glass", b.cap); }
          b.body.setMatrixAt(b.n, M); b.glass.setMatrixAt(b.n, M); b.body.setColorAt(b.n, _c.set(c.paint ?? 0xffffff)); b.n++; }
        else { if (b.nF >= b.capF) { b.capF *= 2; this.grow(b, "bodyF", b.capF); this.grow(b, "glassF", b.capF); }
          b.bodyF.setMatrixAt(b.nF, M); b.glassF.setMatrixAt(b.nF, M); b.bodyF.setColorAt(b.nF, _c.set(c.paint ?? 0xffffff)); b.nF++; }
      }
      const vlow = !!this.veryLow;
      // grounded contact shadow underneath the car
      if ((!vlow || d2 < 45 * 45) && ns < this.shadows.instanceMatrix.count && (c.airT || 0) < 0.35) {
        const gy = c.gy !== undefined ? c.gy : (c.y || 0);
        _e.set(-(c.gp || 0), c.a, c.gr || 0); _q.setFromEuler(_e);
        _l.compose(_p.set(c.x, gy + 0.04, c.z), _q, _v.set(m.W * 1.18, 1, m.L * 1.08));
        this.shadows.setMatrixAt(ns++, _l);
      }
      // whoever's inside
      if (!distant && c.riders && (!vlow || d2 < 60 * 60)) {
        const near = (vlow ? 14 : 24) * lens, close = d2 < near * near;
        // a police crew: the partner in the passenger seat (and a third in the back), so the count matches who gets out
        for (let k = 0; k < c.riders.length; k++) {
          const r = this.riders[c.riders[k]]; if (!r) continue;
          _seat.makeTranslation(m.seat[0] * (k === 0 ? 1 : k === 1 ? -1 : 0), m.seat[1], m.seat[2] - (k === 2 ? 0.9 : 0));
          this.ride(r, _seatM.multiplyMatrices(M, _seat), close);
        }
      }
      // the wheels, on the road under each corner
      const WS = d2>wheelRange*wheelRange ? this.wheelSets.distant : c.mods && c.mods.wheel ? this.wheelSet(c.mods.wheel) : this.wheelOf[m.id] || this.wheelSets.alloy;
      if (WS.n + 4 <= WS.im.instanceMatrix.count) {
        const sn = Math.sin(c.a), cs = Math.cos(c.a), Rw = m.wheelR * (c.flats ? 0.86 : 1);
        for (let i = 0; i < 4; i++) {
          const [lx, lz] = G.wheels[i], front = i < 2, yaw = c.a + (front ? wheelSteer(c.steer,lx,c.S?.L) : 0) + (c.bent && c.bent[i] ? c.bent[i] : 0);
          const gy = c.wy ? c.wy[i] : (c.y || 0);
          _p.set(c.x + lx * cs + lz * sn, gy + Rw + (c.lift || 0), c.z - lx * sn + lz * cs);
          if (c.airT > 0) _p.y = (c.y || 0) + Rw - 0.06;   // in the air: hanging on the springs
          if (c.flip || c.tip || c.airPitchV) { _v.set(lx, Rw, lz).applyMatrix4(M); _p.copy(_v); }
          const angle = (c.wheelRot || 0) + (c.wheelPhase?.[i] || 0);
          const camber = (c.flip || 0) + (c.tip || 0) * (c.tipS || 0) + (c.camber?.[i] || 0);
          // Camber inclines the axle. Spin around that axle last.
          _q.setFromEuler(wheelEuler.set(angle,yaw,camber));
          if (lx<0) _q.multiply(faceLeft);
          _l.compose(_p, _q, _v.set(Rw, Rw, Rw)); WS.im.setMatrixAt(WS.n++, _l);
        }
      }
      // brake lamps (dim tail lamps when not braking; dark if broken)
      const lamps = c.detail ? c.detail.lamps : null;
      const mounts=minor ? null : c.detail?.mounts;
      const glowRange = vlow ? 18 : this.range<200 ? 35 : 65;
      const glow = lit>0 && d2<glowRange*glowRange ? lit*(1-d2/(glowRange*glowRange)) : 0;
      const facing = glow ? -(dx*Math.sin(c.a)+dz*Math.cos(c.a))/Math.max(1,Math.sqrt(d2)) : 0;
      // headlights: at night on a car with someone driving it (a dead engine leaves them weak and flickering); each
      // working lamp is handed to nightlights.js, which lights whatever's in front of it
      if (lit > 0 && c.lightsOn && !c.charred && d2 < (vlow ? 60 * 60 : 120 * 120)) {
        const k = c.stalled ? 0.3 * (0.6 + 0.4 * Math.sin(this.t * 31 + (c.i || 0))) : 1, [, hy, hx] = m.lamps.head, hzF = G.ind[0][2];
        _e.set(0.07, 0, 0, "XYZ"); _q.setFromEuler(_e); _e.order = "YXZ";
        for (let s = 0; s < 2; s++) {
          if (lamps && !lamps["head" + s]) continue;
          _v.set((s ? -1 : 1) * hx, hy, hzF + 0.08);
          const offset=mounts?.["head"+s];
          if (offset) _v.add(offset);
          _v.applyMatrix4(M);
          _p.set(0, 0, 1).applyQuaternion(_q).transformDirection(M);
          if (facing>.15) this.halo(cam,_v,1.65,0xffedc6,glow*k*facing*facing*.82);
          NIGHT.cars.push({ x: _v.x, y: _v.y, z: _v.z, dx: _p.x, dy: _p.y, dz: _p.z, k, d2: d2 + (c === this.player ? -1e6 : 0) });
        }
      }
      if (!c.charred && (!vlow || d2 < 50 * 50) && nb + 2 <= this.brakes.instanceMatrix.count) for (let k = 0; k < 2; k++) {
        if (lamps && !lamps["tail" + k]) continue;
        const [tx, ty, tz] = G.tails[k];
        const tb = G.tailBox || [0.36, 0.11];
        _v.set(tx,ty,tz+.015);
        const offset=mounts?.["tail"+k];
        if (offset) _v.add(offset);
        _l.compose(_v, _q.setFromEuler(_e.set(0, (k ? -1 : 1) * (tb[5] || 0), 0, "YXZ")), _p.set(tb[0], tb[1], 0.03)); _m.multiplyMatrices(M, _l);
        if (facing<-.15 && (c.lightsOn || c.brake))
          this.halo(cam,_v.applyMatrix4(M),c.brake?1.35:.92,0xff2010,-facing*glow*(c.brake?.85:.36));
        this.brakes.setMatrixAt(nb, _m); this.brakes.setColorAt(nb, c.brake ? _c.setRGB(1, 0.12, 0.06) : _c.setRGB(0.42, 0.04, 0.03)); nb++;
      }
      // indicators: front and back on the side it's turning (+1 right is -x), both for hazards
      if (c.ind && (!vlow || d2 < 45 * 45) && blink(c.i || 0) && !c.charred && ni + 4 <= this.inds.instanceMatrix.count) {
        const [fx, fy, fz] = G.ind[0], [rx, ry, rz] = G.ind[1], sides = c.ind === 2 ? [1, -1] : [c.ind < 0 ? 1 : -1];
        for (const s of sides) for (let i=0;i<2;i++) {
          const tag=(i?"tail":"sigF")+(s>0?0:1);
          if (lamps && !lamps[tag]) continue;
          _v.set((i?rx:fx)*s,i?ry:fy,i?rz-.01:fz+.01);
          if (mounts?.[tag]) _v.add(mounts[tag]);
          _l.compose(_v,_q.identity(),_p.set(.13,.09,.05));
          _m.multiplyMatrices(M,_l);
          this.inds.setMatrixAt(ni++,_m);
        }
      }
      // the police: red and blue taking turns (off while on calm ambient patrol; steady while parked with siren off)
      if ((c.siren || (c.cop && !c.patrol)) && !c.wreck && nbar < 24) {
        const f = flash(c.i || 0), y = m.cab.roof + 0.13, z = (m.cab.zrf + m.cab.zrr) / 2;
        _l.compose(_v.set(0.3, y, z), _q.identity(), _p.set(0.5, 0.12, 0.22)); _m.multiplyMatrices(M, _l);
        if (!c.siren || f < 0.5) this.barR.setMatrixAt(nbar, _m); else this.barR.setMatrixAt(nbar, _l.makeScale(0, 0, 0));
        _l.compose(_v.set(-0.3, y, z), _q.identity(), _p.set(0.5, 0.12, 0.22)); _m.multiplyMatrices(M, _l);
        if (!c.siren || f >= 0.5) this.barB.setMatrixAt(nbar, _m); else this.barB.setMatrixAt(nbar, _l.makeScale(0, 0, 0));
        if (glow && c.siren) {
          const red=f<.5;
          _v.set(red?.3:-.3,y,z).applyMatrix4(M);
          this.halo(cam,_v,2.1,red?0xff182a:0x286dff,glow*(.4+.6*Math.abs(Math.sin(f*2*Math.PI))));
        }
        nbar++;
      }
    }
    for (const b of this.batches) {
      finish(b.body,b.n); finish(b.glass,b.n);
      finish(b.bodyF,b.nF); finish(b.glassF,b.nF);
      finish(b.distant,b.nD);
    }
    for (const r of this.riders) { finish(r.far.im,r.far.n); for (const d of r.near) finish(d.im,d.n); }
    for (const k in this.wheelSets) finish(this.wheelSets[k].im, this.wheelSets[k].n); finish(this.shadows, ns); finish(this.brakes, nb); finish(this.inds, ni); finish(this.barR, nbar); finish(this.barB, nbar);
    finish(this.halos,this.haloCount);
  }
}

function finish(mesh,count) {
  mesh.count = count;
  mesh.visible = count>0;
  if (!count) return;
  upload(mesh.instanceMatrix,count);
  if (mesh.instanceColor) upload(mesh.instanceColor,count);
}
