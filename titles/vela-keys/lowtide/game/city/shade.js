import { stalls } from "../market.js?v=dev";
import * as THREE from "three";
import { GFX } from "../gfx/mode.js?v=dev";

// Local ground projection. Paint the union of roof and wall shadows once per
// block / change of light. Occluders behind the eye still shade the street.
export class StreetShade {
  constructor(floors,buildings,trees,palms) {
    this.buildings=buildings;
    this.trees=trees;
    this.palms=palms;
    const c=document.createElement("canvas");
    c.width=c.height=512;
    this.g=c.getContext("2d",{alpha:false});
    this.map=new THREE.CanvasTexture(c);
    this.map.flipY=false;
    this.map.generateMipmaps=false;
    this.map.minFilter=THREE.LinearFilter;
    this.center=new THREE.Vector2(Infinity,Infinity);
    this.light=new THREE.Vector3();
    this.amount={value:0};
    this.local={value:0};
    if (GFX.hd) return;   // High casts real shadows (gfx/sun.js)
    for(const m of new Set(floors.map(o=>o.material))) {
      const compile=m.onBeforeCompile, key=m.customProgramCacheKey();
      m.customProgramCacheKey=()=>key+"-streetshade";
      m.onBeforeCompile=(s,r)=>{
        compile.call(m,s,r);
        s.uniforms.uGroundShadow={value:this.map};
        s.uniforms.uShadeCenter={value:this.center};
        s.uniforms.uShadeAmount=this.amount;
        s.uniforms.uLocalShade=this.local;
        s.fragmentShader="uniform sampler2D uGroundShadow; uniform vec2 uShadeCenter; uniform float uShadeAmount, uLocalShade;\n"+
          s.fragmentShader.replace("#include <opaque_fragment>",`
          vec2 blockUV=((vec4(-vViewPosition,0.)*viewMatrix).xz+cameraPosition.xz-uShadeCenter)/128.;
          float border=1.-smoothstep(.36,.49,max(abs(blockUV.x),abs(blockUV.y)));
          vec2 shade=texture2D(uGroundShadow,blockUV+.5).rg;
          // Red roofs give way to the depth pass nearby. Keep green contact
          // shadows and the softer red signatures of trees on all tiers.
          float replaceRoof=uLocalShade*(1.-smoothstep(14.,22.,length(vViewPosition)))*smoothstep(.85,.98,shade.r);
          shade.r*=1.-replaceRoof;
          outgoingLight *= mix(vec3(1.),vec3(.43,.5,.6),border*max(shade.r*uShadeAmount,shade.g*.62));
          #include <opaque_fragment>`);
      };
    }
  }
  update(eye,dir,rain,night) {
    if (GFX.hd) return;
    this.amount.value=(1-.72*rain)*(1-.58*night);
    if (Math.abs(this.center.x-eye.x)<12 && Math.abs(this.center.y-eye.z)<12 && this.light.distanceToSquared(dir)<.00045) return;
    const x=Math.round(eye.x/16)*16,z=Math.round(eye.z/16)*16,g=this.g;
    this.center.set(x,z);this.light.copy(dir);
    g.setTransform(4,0,0,4,256-4*x,256-4*z);
    g.fillStyle="#000";g.fillRect(x-64,z-64,128,128);
    const dx=-dir.x/Math.max(.26,dir.y),dz=-dir.z/Math.max(.26,dir.y);
    g.fillStyle="#f00";g.strokeStyle="#0f0";g.lineWidth=.54;
    const path=(p,s,t)=>{g.beginPath();for(const v of p)g.lineTo(v[0]+s,v[2]+t);g.closePath();};
    for(const {p,h} of this.buildings) {
      const a=dx*h,b=dz*h;
      if(Math.abs(x-p[0][0])>128+Math.abs(a)||Math.abs(z-p[0][2])>128+Math.abs(b))continue;
      path(p,a,b);g.fill();
      for(let i=0;i<4;i++) {
        const u=p[i],v=p[(i+1)%4];
        g.beginPath();g.moveTo(u[0],u[2]);g.lineTo(v[0],v[2]);g.lineTo(v[0]+a,v[2]+b);g.lineTo(u[0]+a,u[2]+b);g.fill();
      }
      path(p,0,0);g.stroke();
    }
    const tree=(u,v,s,palm)=>{
      if (Math.abs(x-u)>108||Math.abs(z-v)>108)return;
      const a=u+dx*s*(palm?9:4), b=v+dz*s*(palm?9:4);
      g.beginPath();g.moveTo(u,v);g.lineTo(a,b);g.stroke();
      g.beginPath();
      for(let i=0;i<36;i++){
        const r=s*(palm ? (i%4===0 ? 3.8 : .9) : 1.9+.42*Math.sin(i*14));
        g.lineTo(a+Math.cos(i*Math.PI/18)*r,b+Math.sin(i*Math.PI/18)*r);
      }
      g.fill();
    };
    g.fillStyle="#ba0000";g.strokeStyle="#d00000";g.lineWidth=.32;
    for(const t of this.trees) tree(t.x,t.z,t.s,false);
    for(const [u,v,s] of this.palms)tree(u,v,Math.min(1,s??1),true);
    if (Math.hypot(x-10,z-14)<95) {
      g.fillStyle="#00ed00";
      g.beginPath();g.arc(10,14,5.08,0,Math.PI*2);g.fill();
      for(const {x:u,z:v,a} of stalls) {
        g.save();g.translate(u,v);g.rotate(-a);
        g.fillStyle="#00bf00";g.fillRect(-1.2,-.69,2.4,1.46);g.restore();
        g.save();g.translate(u+dx*2.35,v+dz*2.35);g.rotate(-a);
        g.fillStyle="#f00000";g.fillRect(-1.22,-.8,2.44,1.94);g.restore();
      }
    }
    this.map.needsUpdate=true;
  }
}
