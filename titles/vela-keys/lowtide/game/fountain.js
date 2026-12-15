import * as THREE from "three";
import { Human, loadHumanData, randomPerson } from "./human.js?v=dev";
import { lang } from "./lang.js?v=dev";

const TAU = Math.PI * 2;
const lines = [
  "{Who the hell put a quarter in my bath?|Who put a quarter in my bath?} I just sat on Delaware.",
  "The sign says no swimming. You see me doing laps?",
  "{That bastard at the hotel wanted forty bucks for a spa pass.|The hotel wanted forty bucks for a spa pass.} This one's got better pressure.",
  "I asked the mayor to fix my shower. Technically, he did.",
  "{Damn it, that's the third time I've washed this shirt today.|That's the third time I've washed this shirt today.} Still wearing it.",
  "Somebody tell that pigeon the two o'clock appointment's been moved."
];

export class Fountain {
  constructor(scene, sfx, say, hud, random = Math.random) {
    Object.assign(this, { sfx, say, hud, random });
    this.root = new THREE.Group();
    this.root.position.set(10, 0, 14);
    this.root.visible = false;
    scene.add(this.root);
    this.time = this.soundT = 0;
    this.streams = [];
    // Initial radius, launch height, landing radius, pool level, flight time.
    for (const [count, start, y, end, pool, flight] of [
      [8, .09, 3.11, 1.48, 1.72, 1.42], [12, 1.89, 1.76, 3.25, .65, .75],
      [12, 4.27, .66, 3.68, .65, .62]
    ]) {
      for (let i = 0; i < count; i++) {
        const a = TAU * (i + .5) / count;
        this.streams.push({ x: Math.cos(a), z: Math.sin(a), start, y, end, pool, flight });
      }
    }
    const drops = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1),
      new THREE.MeshBasicMaterial({ color: 0xcbf4ff, transparent: true, opacity: .78, depthWrite: false }), 32 * 32);
    const rings = new THREE.InstancedMesh(new THREE.RingGeometry(.9, 1, 20).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xe0ffff, transparent: true, opacity: .66, depthWrite: false }), 64);
    for (const mesh of [drops, rings]) {
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false; // distance culled as a group
      this.root.add(mesh);
    }
    this.drops = drops;
    this.rings = rings;
    this.obj = new THREE.Object3D();
    this.dir = new THREE.Vector3();
    this.up = new THREE.Vector3(0, 1, 0);
  }

  water(t, close) {
    const obj = this.obj, n = close ? 28 : 14;
    let k = 0, j = 0;
    for (const s of this.streams) {
      const phase = t / s.flight + j * .37, dr = s.end - s.start;
      const arc = 4.905 * s.flight ** 2;
      for (let i = 0; i < n; i++) {
        const u = (phase + i / n) % 1, r = s.start + dr * u;
        const dy = s.pool - s.y + arc * (1 - 2 * u);
        obj.position.set(s.x*r, s.y + (s.pool-s.y)*u + arc*u*(1-u), s.z*r);
        obj.quaternion.setFromUnitVectors(this.up, this.dir.set(s.x*dr, dy, s.z*dr).normalize());
        const w = .036 + .012 * Math.sin(i*19 + t*7);
        obj.scale.set(w, 1.04 * Math.hypot(dr,dy) / n, w);
        obj.updateMatrix();
        this.drops.setMatrixAt(k++, obj.matrix);
      }
      obj.quaternion.identity();
      if (close) for (let i = 0; i < 4; i++) {
        const u = (phase*3 + i*.25) % 1, a = 23*i+j+Math.floor(phase*3+i*.25);
        obj.position.set(s.x*s.end+.22*u*Math.cos(a), s.pool+.52*u*(1-u), s.z*s.end+.22*u*Math.sin(a));
        obj.scale.set(.023,.038,.023);
        obj.updateMatrix();
        this.drops.setMatrixAt(k++, obj.matrix);
      }
      for (let i = 0; i < 2; i++) {
        const r = .045 + .31*((phase + i*.5)%1);
        obj.position.set(s.x*s.end, s.pool+.012, s.z*s.end);
        obj.scale.setScalar(r);
        obj.updateMatrix();
        this.rings.setMatrixAt(j++, obj.matrix);
      }
    }
    this.drops.count = k;
    this.drops.instanceMatrix.needsUpdate = this.rings.instanceMatrix.needsUpdate = true;
  }

  async makeBather() {
    const data = await loadHumanData();
    const p = Object.assign(randomPerson(), { sex: 1, age: 52, hair: "bald", hat: null,
      outfit: "male_casualsuit02", topColor: "#d95f34", pantsColor: "#243d50" });
    const h = new Human(data, p, { lod: "male1591" });
    h.group.position.set(10, 0, 17.25);
    h.group.visible = false;
    this.root.parent.add(h.group); // speech and targeting use world positions
    this.man = { h, voice: { female: false, age: 52, pitch: .89 }, encounter: "bath" };
    this.bones = Object.fromEntries(h.bones.map(b => [b.name,b]));
    const suds = new THREE.Mesh(new THREE.IcosahedronGeometry(.135, 1), new THREE.MeshBasicMaterial({ color: 0xecffff }));
    suds.scale.y = .57;
    this.bones.head.add(suds);
    suds.position.y = .19;
  }

  reply(mode) {
    if (!this.man?.h.group.visible) return false;
    const heckle = mode === "taunt";
    const text = heckle ? "{Oh, piss off!|Oh, beat it!} You want a show, put in another quarter."
      : this.replied ? "Fresh towels? Try the flagpole." : "Shampoo? Orange bottle. Don't mix it up with the hot sauce again.";
    this.say(lang(text), this.man, heckle ? "angry" : "calm");
    this.replied = true;
    this.lineT = 8;
    return true;
  }

  quiet() { this.loop?.stop(); this.loop = null; }

  update(dt, P, indoors, calm, low) {
    const d = Math.hypot(P.x-10, P.z-14);
    if (d > 75) this.visiting = false;
    this.root.visible = !indoors && d < 105;
    if (!this.root.visible || d > 28) this.quiet();
    if (this.man) this.man.h.group.visible = false;
    if (!this.root.visible) return;
    this.time += dt;
    this.water(this.time, !low && d < 35);
    if (d < 27 && (this.soundT -= dt) <= 0) {
      this.soundT = .2;
      this.loop ||= this.sfx.hiss?.();
      this.loop?.set(.63*(1-d/27), d);
    }
    if (!this.visiting && d < 48) {
      this.visiting = true;
      this.bathing = this.random() < .05;
      this.lineT = 1;
      this.index = Math.floor(this.random()*lines.length);
      this.replied = this.hinted = false;
      if (this.bathing && !this.man && !this.loading) {
        this.loading = this.makeBather().catch(e => console.warn("Fountain guest", e)).finally(() => { this.loading = null; });
      }
    }
    if (!this.bathing || !this.man || !this.visiting) return;
    const g = this.man.h.group, b = this.bones, t = this.time;
    g.visible = true;
    const near = Math.hypot(P.x-g.position.x, P.z-g.position.z);
    const scrub = Math.sin(t*8);
    g.position.y = -.12 + .045*Math.sin(t*4);
    g.rotation.y = near < 9 ? Math.atan2(P.x-10,P.z-17.25) : .4;
    b.spine03.rotation.x = .12+.08*Math.sin(t*4);
    b.head.rotation.set(.14, .16*scrub, .07*Math.cos(t*4));
    for (const side of ["L","R"]) {
      const sign = side === "L" ? 1 : -1;
      b["upperarm01_"+side].rotation.set(0, -.32*sign, sign*.68 + .12*scrub);
      b["lowerarm01_"+side].rotation.set(0, .36*sign, sign*2.05);
    }
    if (!calm || near > 15) return;
    if (near < 8 && !this.hinted) {
      this.hud.tip("Hold {Q} (unarmed) to talk to the man in the fountain. {E} Ask for shampoo   {R} Heckle", 4500);
      this.hinted = true;
    }
    if ((this.lineT -= dt) <= 0) {
      this.say(lang(lines[this.index++ % lines.length]), this.man, "calm");
      this.sfx.splash?.(near, 0);
      this.lineT = 9 + this.random()*5;
    }
  }
}
