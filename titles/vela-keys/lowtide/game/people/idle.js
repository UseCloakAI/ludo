// Player-only gestures. Share the same upper body tracks across builds.
// The locomotion graph keeps ownership of the pelvis, legs and step clock.
import * as T from "three";
import { Pose, mix, MASKS } from "../../lge/pulse/graph.js?v=dev";

const ease = T.MathUtils.smoothstep;
const gestures = [
  { name:"phone", duration:5.8 },
  { name:"glance", clip:"idle_wait", start:.55, duration:3.55 },
  { name:"loosen", clip:"loosen", start:0, duration:3.6 },
  { name:"wrist", clip:"idle_wait", start:5.35, duration:3.95 }
];

// A silent prop, independent of the interactive phone and its input bindings.
function handset(wrist) {
  const body = new T.Mesh(new T.BoxGeometry(.076,.151,.01),
    new T.MeshStandardMaterial({color:0x1b2430, roughness:.32, metalness:.38}));
  body.name = "Idle handset";
  body.position.set(-.089,-.033,.036);
  body.quaternion.set(.4555,-.1221,.455,.7554).normalize();
  const lens = new T.Mesh(new T.CylinderGeometry(.008,.008,.002,12),
    new T.MeshStandardMaterial({color:0x263a50,metalness:.65}));
  lens.rotation.x = Math.PI/2;
  lens.position.set(.023,.06,-.006);
  body.add(lens);
  const pixels = new Uint8Array(32*128*4);
  const colors = [0x1c3046,0xfab477,0x75dbca,0xe4e9ed,0x66819b];
  for(let y=0;y<128;y++) for(let x=0;x<32;x++) {
    const row = y%16, i = (y*32+x)*4;
    const icon = x>=2 && x<8 && row>=6 && row<12;
    const ink = x>=10 && ((x<28 && row===10) || (x<23 && row===7));
    const c = colors[icon ? 1+((y>>4)%2) : ink ? (row===10 ? 3 : 4) : 0];
    pixels[i]=c>>16; pixels[i+1]=c>>8; pixels[i+2]=c; pixels[i+3]=255;
  }
  const map = new T.DataTexture(pixels,32,128);
  map.wrapT = T.RepeatWrapping;
  map.repeat.y = .5;
  map.colorSpace = T.SRGBColorSpace;
  map.needsUpdate = true;
  const screen = new T.Mesh(new T.PlaneGeometry(.068,.138),new T.MeshBasicMaterial({map}));
  screen.position.z = .0052;
  body.add(screen);
  wrist.add(body);
  return {body,screen};
}

// the one people on the street hold: a slab and a lit screen, shared by everybody
let slab = null, lit = null, slabMat = null, litMat = null;
export function streetPhone(wrist) {
  slab ||= new T.BoxGeometry(.076,.151,.01); lit ||= new T.PlaneGeometry(.068,.138).translate(0,0,.0056);
  slabMat ||= new T.MeshLambertMaterial({color:0x1b2430}); litMat ||= new T.MeshBasicMaterial({color:0x9fb9c9});
  const body = new T.Mesh(slab,slabMat); body.add(new T.Mesh(lit,litMat)); body.name = "phone";
  body.position.set(-.089,-.033,.036); body.quaternion.set(.4555,-.1221,.455,.7554).normalize(); wrist.add(body); return body;
}

export class PlayerIdle {
  constructor(moves) {
    this.moves = moves;
    this.clips = moves.clips;
    this.pose = new Pose();
    this.out = new Pose();
    this.from = new Pose();
    this.index = 0;
    this.wait = 6;
    this.active = null;
    this.prop = null;
  }
  cancel() {
    if (this.prop) this.prop.body.visible = false;
    this.active = null;
    this.wait = 6 + Math.random()*5;
  }
  sample(name,t) {
    const clip = this.clips.list[name];
    this.clips.sample(clip,t/clip.dur,this.pose);
  }
  tick(dt, moving, speed) {
    if (!this.active) {
      if (moving || speed > .08 || this.moves.graph.one) {
        this.wait = Math.max(6,this.wait);
        return;
      }
      this.wait -= dt;
      if (this.wait > 0) return;
      this.active = gestures[this.index];
      this.index = (this.index+1)%gestures.length;
      this.time = this.exit = 0;
      this.weight = 0;
    }
    const g = this.active, phone = g.name === "phone";
    if (!this.exit && (moving || this.time >= g.duration)) {
      this.from.copy(this.pose);
      this.exitWeight = this.weight;
      this.exitRate = phone ? (moving ? 2.35 : 1.1) : 4;
      this.exit = .00001;
    }
    if (this.exit) {
      this.exit += dt*this.exitRate;
      if (this.exit >= 1) { this.cancel(); return; }
      if (phone) {
        const draw = Math.min(1,this.time)*(1-this.exit);
        this.sample("phone_draw",draw);
        mix(this.from,this.pose,ease(this.exit,0,.28),null,this.pose);
        this.weight = this.exitWeight*(1-ease(this.exit,.6,1));
        if (this.prop) this.prop.body.visible = draw>.34;
      } else this.weight = this.exitWeight*(1-ease(this.exit,0,1));
      return;
    }
    this.time += dt;
    this.weight = ease(this.time,0,.35);
    if (!phone) { this.sample(g.clip,g.start+this.time); return; }
    const read = this.time-1;
    if (read<0) this.sample("phone_draw",this.time);
    else this.sample("phone_read",read);
    if (this.time<.34) return;
    this.prop ||= handset(this.moves.byName.wrist_R);
    const {body,screen} = this.prop;
    body.visible = true;
    screen.visible = read>-.22;
    screen.material.map.offset.y = -.17*ease(read,.76,1.22) - .25*ease(read,2.11,2.65) - .19*ease(read,3.66,4.22);
  }
  apply(base) {
    return this.active ? mix(base,this.pose,this.weight,MASKS.upper,this.out) : base;
  }
}
