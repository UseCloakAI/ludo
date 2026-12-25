import * as T from "three";
import { SceneCells, sceneBudget, surfaceMoisture } from "../../lge/scene.js?v=dev";
import { GFX } from "../gfx/mode.js?v=dev";
import { daylight, puddleGLSL } from "./surfaces.js?v=dev";

import { marketMesh } from "./square.js?v=dev";

const accents = {
  tideline: [0xff617d,0x48ecff,0xf1ac53], downtown: [0xffc790,0x95cfff,0xec8d52],
  park: [0xffbc54,0x69ffd2], marina: [0x56dbfc,0xfeeaba], port: [0xff9431,0xb1d8ed],
  bellwether: [0xffc79d,0xefe1bf], beach:[0xffda68,0x44d9c4], pier:[0xff7389,0x39e7ff]
};
const neutral=[0xffb16a,0xfbdbb2,0x8cd9eb];
const steel=0x26343d, wood=0x986442;
const obj=new T.Object3D(), tint=new T.Color();

function batch(parent,geo,mat,capacity) {
  const mesh=new T.InstancedMesh(geo,mat,capacity);
  mesh.count=0;
  mesh.frustumCulled=false;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.setColorAt(0,tint);
  mesh.instanceColor.setUsage(T.DynamicDrawUsage);
  parent.add(mesh);
  return mesh;
}
function stamp(mesh,x,y,z,a,w,h,d,color,rx=0) {
  if(mesh.count>=mesh.instanceMatrix.count)return;
  obj.position.set(x,y,z);
  obj.rotation.set(rx,a,0,"YXZ");
  obj.scale.set(w,h,d);
  obj.updateMatrix();
  mesh.setMatrixAt(mesh.count,obj.matrix);
  mesh.setColorAt(mesh.count++,typeof color==="number"?tint.setHex(color):color);
}
function finish(m) {
  m.instanceMatrix.needsUpdate=m.instanceColor.needsUpdate=true;
}
function spillMaterial() {
  return new T.ShaderMaterial({
    uniforms:{coastRain:daylight.coastRain},
    transparent:true,depthWrite:false,
    blending:T.CustomBlending,
    blendSrc:T.OneFactor,blendDst:T.OneFactor,
    blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneFactor,
    vertexShader:`varying vec2 v; varying vec3 col, vW;
    void main(){v=uv*2.-1.;col=instanceColor;
      vec4 w=modelMatrix*instanceMatrix*vec4(position,1.);
      vW=w.xyz;
      gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader:`uniform float coastRain;
    ${puddleGLSL}
    varying vec2 v; varying vec3 col, vW;
    void main(){
      float d2=dot(v,v);
      if(d2>=1.)discard;
      float puddle=streetPuddle(vW.xz,coastRain);
      float surface=puddle+smoothstep(.3,.95,coastRain)*.1;
      if(surface<=.005)discard;
      float falloff=exp(-dot(v*vec2(1.45,1.),v*vec2(1.45,1.))*2.8)*smoothstep(1.,.12,sqrt(d2));
      gl_FragColor=vec4(col*falloff*surface,0.);
    }`
  });
}

export class Boulevard {
  constructor(scene,world) {
    this.world=world;
    this.root=new T.Group();
    scene.add(this.root);
    this.cells=new SceneCells(28);
    this.solid=batch(this.root,new T.BoxGeometry(),GFX.hd ? new T.MeshStandardMaterial({roughness:.6}) : new T.MeshLambertMaterial(),3000);
    this.trim=batch(this.root,new T.BoxGeometry(),new T.MeshBasicMaterial(),540);
    this.spill=batch(this.root,new T.PlaneGeometry().rotateX(-Math.PI/2),spillMaterial(),280);
    this.clock=0;
    this.next=0;
    this.x=Infinity;
    this.z=Infinity;
    const put=(x,z,a,kind,seed,source=null)=>{
      const district=world.districtAt(x,z), colors=accents[district]||neutral;
      this.cells.add(x,z,{x,z,a,kind,source,district,y:world.heightAt(x,z),color:colors[seed%colors.length],seed});
    };
    for(const e of world.entrances) {
      if(!e.frame || e.homeLot || e.face==="none" || e.roller)continue;
      put(e.x,e.z,e.yaw,"shop",e.seed);
    }
    for(const l of world.props.lamps)put(l.x,l.z,Math.atan2(l.dx,l.dz),"lamp",l.i,l);
    this.market=marketMesh(world);
    this.root.add(this.market);
    this.lights=[];
  }

  rebuild(eye,b) {
    this.x=eye.x; this.z=eye.z;
    this.solid.count=this.trim.count=0;
    this.lights.length=0;
    for(const cell of this.cells.query(eye.x,eye.z,b.detailRadius))for(const item of cell.items) {
      const {x,y,z,a,color,kind,seed,district}=item;
      const dist=Math.hypot(eye.x-x,eye.z-z);
      if(dist>b.detailRadius)continue;
      const sn=Math.sin(a),cs=Math.cos(a);
      const part=(u,v,h,w,d,size,c,mesh=this.solid)=>stamp(mesh,x+u*cs+v*sn,y+h,z-u*sn+v*cs,a,w,size,d,c);
      if(kind==="lamp"){
        if(item.source.broken)continue;
        this.lights.push(item);
        if(dist>48)continue;
        part(0,0,.36,.29,.29,.72,steel);
        part(0,0,.76,.31,.31,.08,0xd8b06c);
        if(seed%3===1){
          part(.41,0,5.85,.84,.09,.075,steel);
          part(.46,0,4.85,.63,.045,1.95,color);
          part(.46,0,5.2,.5,.055,.13,0xffebca);
          part(.46,0,4.98,.39,.055,.045,0xffebca);
        }
      } else {
        // Doors face away from the building normal. Keep the full entry path clear.
        const w=district==="tideline"?4.6:3.5;
        const neon=district==="tideline" || district==="downtown" || district==="marina";
        this.lights.push(item);
        // a thin lit canopy over the sign, never across it; the blade hangs clear of the lettering
        part(0,1.2,4.08,w,.52,.1,steel);
        part(0,.93,4.08,w,.05,.09,color,this.trim);
        if(neon){
          const bu=w/2+.12;
          part(0,1.02,4.01,w-.2,.05,.03,0xffdca2,this.trim);
          part(bu,.95,4.1,.1,.86,1.4,steel);
          part(bu,.51,4.1,.12,.07,1.43,color,this.trim);
          for(let i=0;i<4;i++)part(bu,.9,3.68+i*.28,.12,.45,.08,color,this.trim);
        }
        if(dist<58 && !GFX.hd){
          for(const s of [-1,1]){
            part(s*1.16,1.32,1.53,.085,.13,3.03,steel);
            part(s*1.16,1.24,1.6,.04,.03,1.85,color,this.trim);
          }
          const side=seed%2?1:-1;
          if(district==="port"){
            for(let j=0;j<3;j++)part(1.8*side,1,.2+j*.41,.81,.62,.4,wood);
          }else{
            part(1.67*side,1,.26,.52,.54,.52,0x705849);
            for(let j=-1;j<=1;j++)part(1.67*side+j*.14,1,.68,.2,.34,.48+(j===0?.32:0),j?0x47704b:0x759254);
          }
        }
      }
    }
    finish(this.solid); finish(this.trim);
  }

  update(dt,eye,sky,tier,pressure,ultra,hidden,cars) {
    this.root.visible=!hidden;
    this.market.visible=(eye.x-10)**2+(eye.z-14)**2<90**2;
    this.clock+=dt;
    daylight.coastRain.value=this.wet=surfaceMoisture(this.wet??sky.wetness,sky.wetness,dt);
    if(hidden)return;
    const key=tier+10*pressure+(ultra?100:0);
    if(this.key!==key){this.b=sceneBudget(tier,pressure,ultra);this.key=key;this.x=Infinity;}
    const b=this.b;
    if(Math.abs(eye.x-this.x)>7 || Math.abs(eye.z-this.z)>7)this.rebuild(eye,b);
    const district=this.world.districtAt(eye.x,eye.z);
    const skyline=district==="downtown"?1:district==="tideline"||district==="midtown"?.66:.22;
    daylight.coastCity.value+=(skyline-daylight.coastCity.value)*(1-Math.exp(-dt*2));
    const night=sky.nightFactor;
    this.trim.material.color.setScalar(.52+night*2.2);
    if(this.wet<=.06 && this.spill.visible){this.spill.count=0;this.spill.visible=false;}
    if(this.clock<this.next)return;
    this.next=this.clock+b.interval;
    const m=this.spill;
    m.count=0;
    const wetVis=Math.max(0,Math.min(1,(this.wet-.06)/.74));
    const darkVis=Math.max(0,Math.min(1,(night-.08)/.55));
    const strength=wetVis*darkVis;
    if(strength<=.01){
      m.visible=false;
      finish(m);
      return;
    }
    const pool=(x,y,z,c,w,length,power)=>{
      const a=Math.atan2(eye.x-x,eye.z-z);
      const shift=length*.22*wetVis;
      tint.setHex(c).multiplyScalar(strength*power);
      stamp(m,x+Math.sin(a)*shift,y+.048,z+Math.cos(a)*shift,a,w,1,length,tint);
    };
    for(const s of this.lights) {
      if(s.source?.broken || (s.x-eye.x)**2+(s.z-eye.z)**2>b.lightRadius**2)continue;
      const lamp=s.kind==="lamp", shift=lamp?2:-1.6;
      const x=s.x+Math.sin(s.a)*shift,z=s.z+Math.cos(s.a)*shift;
      const d=lamp?6.2:4.4;
      pool(x,this.world.heightAt(x,z),z,lamp?0xffbb74:s.color,d*.62,d*(1+wetVis*1.15),lamp?.18:.24);
    }
    for(const c of cars.all()){
      if(!c.S || !c.lightsOn || c.hidden || c.wreck || Math.abs(c.flip||0)>1 || (c.x-eye.x)**2+(c.z-eye.z)**2>1600)continue;
      const sn=Math.sin(c.a),cs=Math.cos(c.a);
      const vx=eye.x-c.x, vz=eye.z-c.z, vd=Math.hypot(vx,vz)||1;
      const toward=(sn*vx+cs*vz)/vd;
      const lamps=c.detail?.lamps;
      const frontAmt=Math.max(0,toward);
      if(frontAmt>.05){
        for(let i=0;i<2;i++) {
          if(lamps && !lamps["head"+i])continue;
          const side=i?-1:1;
          const x=c.x+sn*(c.S.hl+1.35)+cs*side*.62,z=c.z+cs*(c.S.hl+1.35)-sn*side*.62;
          pool(x,this.world.heightAt(x,z),z,0xe5efff,1.25,2.4+wetVis*2.6,.24*frontAmt);
        }
      }
      if(c.brake){
        const rearAmt=Math.max(.18,-toward);
        const rx=c.x-sn*(c.S.hl+.45), rz=c.z-cs*(c.S.hl+.45);
        pool(rx,this.world.heightAt(rx,rz),rz,0xff2820,1.9,2.2+wetVis*2.0,.28*rearAmt);
      }
    }
    m.visible=m.count>0;
    finish(m);
  }
}
