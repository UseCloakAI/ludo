/* Dynamic 24-hour Time-of-Day + 5-State Coastal Weather Engine for Vela Keys:
   sky dome, animated ocean with carved marina water, beach swash, 3D GPU rain
   streaks, lightning flashes, orbiting sun/moon, and fog — all sharing one live
   interpolated palette so sunny Florida days, blood-dusk sunsets, foggy horror
   nights, and coastal storms all feel cohesive and grid-free. */
import * as THREE from "three";
import { EDGE, SEA, BEACH_GLSL, islandOutline, promenade, waterline } from "./world.js?v=dev";
import { daylight } from "./city/surfaces.js?v=dev";
import { GFX } from "./gfx/mode.js?v=dev";
import { SKY_HD, SEA_HD, SWASH_HD, ENV_FRAG } from "./gfx/sky.js?v=dev";
import { snapGLSL } from "./ps1.js?v=dev";

const lin = (hex) => new THREE.Color(hex);
export const PALETTE = {
  top: lin(0x0C0E22), high: lin(0x2A1650), mid: lin(0x7A2A6A), low: lin(0xE0505E), hor: lin(0xFF8A55),
  sun: lin(0xFFB36B), haze: lin(0xC2607A), deep: lin(0x0A1726)
};
export const SUN_DIR = new THREE.Vector3(-0.55, 0.075, 0.83).normalize();

// 24-hour keyframes (minute of day 0..1440) — smoothly interpolated around the clock
const TOD_KEYS = [
  { // 00:00 — Deep Foggy Coastal Night
    m: 0,
    top: lin(0x03060C), high: lin(0x07101A), mid: lin(0x0E1E2B), low: lin(0x162A36), hor: lin(0x1E333E),
    sun: lin(0x98B8DC), haze: lin(0x14242E), deep: lin(0x030910),
    hemiTop: lin(0x4A6A86), hemiBot: lin(0x2E3A46), hemiI: 1.05, sunI: 0.95, fogD: 0.0056, night: 1.0,
    vig: 0.34, tint: lin(0x8CA6BA)
  },
  { // 05:30 — Pre-dawn Salt Mist
    m: 330,
    top: lin(0x091020), high: lin(0x1B2542), mid: lin(0x3B3E5E), low: lin(0x7A576A), hor: lin(0xB87E78),
    sun: lin(0xE8B498), haze: lin(0x524B60), deep: lin(0x071320),
    hemiTop: lin(0x7C8AB0), hemiBot: lin(0x4E464C), hemiI: 1.15, sunI: 1.25, fogD: 0.0046, night: 0.65,
    vig: 0.28, tint: lin(0xB6B0C2)
  },
  { // 07:30 — Coastal Dawn
    m: 450,
    top: lin(0x1F4C7A), high: lin(0x4679A2), mid: lin(0x8AA6B8), low: lin(0xDFB498), hor: lin(0xF5CFA8),
    sun: lin(0xFFE0B0), haze: lin(0xC9B9AA), deep: lin(0x0E2B3D),
    hemiTop: lin(0xB8D4EC), hemiBot: lin(0x827264), hemiI: 1.32, sunI: 1.95, fogD: 0.0026, night: 0.12,
    vig: 0.14, tint: lin(0xFAF2E6)
  },
  { // 10:30 — Bleached Sunny Coastal Morning
    m: 630,
    top: lin(0x1D5D96), high: lin(0x478AC2), mid: lin(0x85BBD9), low: lin(0xC2DCE8), hor: lin(0xDFECEE),
    sun: lin(0xFFF3D4), haze: lin(0xB9D2DE), deep: lin(0x0C3A4E),
    hemiTop: lin(0xCCE6F8), hemiBot: lin(0x9A8E7C), hemiI: 1.48, sunI: 2.35, fogD: 0.0017, night: 0.0,
    vig: 0.10, tint: lin(0xFFFDF7)
  },
  { // 14:30 — Bright Sunny Afternoon (Florida humidity on horizon)
    m: 870,
    top: lin(0x21639E), high: lin(0x4D90C4), mid: lin(0x8EC0DB), low: lin(0xCBE0E6), hor: lin(0xE8EAE2),
    sun: lin(0xFFF0C8), haze: lin(0xC4D5DB), deep: lin(0x0D3D50),
    hemiTop: lin(0xD2EAFA), hemiBot: lin(0xA0907C), hemiI: 1.52, sunI: 2.45, fogD: 0.0018, night: 0.0,
    vig: 0.10, tint: lin(0xFFF9EE)
  },
  { // 17:30 — Late Afternoon Golden Haze
    m: 1050,
    top: lin(0x1E4270), high: lin(0x4B6A94), mid: lin(0x988894), low: lin(0xE09C76), hor: lin(0xF6BE84),
    sun: lin(0xFFD08C), haze: lin(0xC79884), deep: lin(0x0D2838),
    hemiTop: lin(0xC4B8D4), hemiBot: lin(0x8E7060), hemiI: 1.38, sunI: 2.15, fogD: 0.0025, night: 0.08,
    vig: 0.16, tint: lin(0xFCE8D4)
  },
  { // 19:12 — Blood-Dusk (Vela Keys signature opening mood)
    m: 1152,
    top: lin(0x0C0E22), high: lin(0x2A1648), mid: lin(0x74285A), low: lin(0xD44B56), hor: lin(0xF27E4E),
    sun: lin(0xFFB470), haze: lin(0x9E5066), deep: lin(0x0A1726),
    hemiTop: lin(0xA282C6), hemiBot: lin(0x74544C), hemiI: 1.28, sunI: 1.85, fogD: 0.0036, night: 0.42,
    vig: 0.24, tint: lin(0xEAD0D8)
  },
  { // 20:30 — Dusk fading into Horror Night
    m: 1230,
    top: lin(0x050812), high: lin(0x0E1526), mid: lin(0x1E263A), low: lin(0x363244), hor: lin(0x4A3A46),
    sun: lin(0xA6BCD6), haze: lin(0x222C38), deep: lin(0x050C16),
    hemiTop: lin(0x586E8C), hemiBot: lin(0x363C46), hemiI: 1.08, sunI: 1.05, fogD: 0.0052, night: 0.88,
    vig: 0.32, tint: lin(0x9AB0C4)
  },
  { // 24:00 — wraps cleanly to 00:00
    m: 1440,
    top: lin(0x03060C), high: lin(0x07101A), mid: lin(0x0E1E2B), low: lin(0x162A36), hor: lin(0x1E333E),
    sun: lin(0x98B8DC), haze: lin(0x14242E), deep: lin(0x030910),
    hemiTop: lin(0x4A6A86), hemiBot: lin(0x2E3A46), hemiI: 1.05, sunI: 0.95, fogD: 0.0056, night: 1.0,
    vig: 0.34, tint: lin(0x8CA6BA)
  }
];

export const WEATHERS = ["sunny", "overcast", "fog", "rain", "storm"];
export const WEATHER_DEF = {
  sunny:    { clouds: 0.22, darken: 0.0,  fogMul: 0.82, rain: 0.0,  wet: 0.0,  swell: 0.85, storm: 0.0, vigAdd: -0.02, overcastCol: lin(0x6C7E8C) },
  overcast: { clouds: 0.78, darken: 0.32, fogMul: 1.35, rain: 0.0,  wet: 0.0,  swell: 1.1,  storm: 0.0, vigAdd: 0.06,  overcastCol: lin(0x525E68) },
  fog:      { clouds: 0.65, darken: 0.26, fogMul: 2.55, rain: 0.0,  wet: 0.0,  swell: 0.75, storm: 0.0, vigAdd: 0.14,  overcastCol: lin(0x5A6B6E) },
  rain:     { clouds: 0.92, darken: 0.48, fogMul: 1.85, rain: 0.72, wet: 0.85, swell: 1.45, storm: 0.15, vigAdd: 0.10, overcastCol: lin(0x36424C) },
  storm:    { clouds: 1.0,  darken: 0.64, fogMul: 2.25, rain: 1.0,  wet: 1.0,  swell: 2.15, storm: 1.0, vigAdd: 0.16,  overcastCol: lin(0x222B34) }
};

// Periodic multi-scale wind field. R/G are wave slopes, blue is cloud density.
// Both passes share the same mip chain, including above the island in travel.
function windField() {
  const n=128, data=new Uint8Array(n*n*4);
  let state=23;
  const h=new Float32Array(n*n);
  for(let pitch=32;pitch>=1;pitch/=2){
    const k=n/pitch;
    const v=Float32Array.from({length:k*k},()=>((state=Math.imul(1664525,state)+1013904223>>>0)/4294967296-.5)*Math.pow(pitch/32,.56));
    const at=(x,y)=>v[x%k+y%k*k], ease=t=>t*t*(3-2*t);
    for(let i=0;i<n*n;i++){
      const x=i%n/pitch,y=(i/n|0)/pitch,u=x|0,w=y|0,a=ease(x-u),b=ease(y-w);
      h[i]+=((1-a)*at(u,w)+a*at(u+1,w))*(1-b)+((1-a)*at(u,w+1)+a*at(u+1,w+1))*b;
    }
  }
  const byte=x=>Math.min(255,Math.max(0,128+x));
  for(let i=0;i<n*n;i++){
    data[i*4]=byte((h[(i&~127)+((i+1)&127)]-h[i])*770);
    data[i*4+1]=byte((h[(i+n)%h.length]-h[i])*770);
    data[i*4+2]=byte(h[i]*178);
    data[i*4+3]=255;
  }
  const t=new THREE.DataTexture(data,n,n);
  t.wrapS=t.wrapT=THREE.RepeatWrapping;t.generateMipmaps=true;
  t.minFilter=THREE.LinearMipMapLinearFilter;t.magFilter=THREE.LinearFilter;
  t.needsUpdate=true;
  return t;
}

const SKY_LD = `
uniform sampler2D uWindField;
uniform vec3 uTop,uHigh,uMid,uLow,uHor,uSun;uniform vec3 uSunDir;uniform float uTime,uCloudCov,uFlash,uFastSky;
vec3 skyCol(vec3 d,bool clouds){
  float e=d.y,h=max(e,0.);
  vec3 c=mix(uHor,uLow,smoothstep(0.,.06,h));
  c=mix(c,uMid,smoothstep(.04,.22,h));
  c=mix(c,uHigh,smoothstep(.18,.5,h));
  c=mix(c,uTop,smoothstep(.45,1.,h));
  float s=max(dot(d,uSunDir),0.);
  float sunVis=1.-uCloudCov*.78;
  c+=uSun*(pow(s,6.)*.32+pow(s,40.)*.5+pow(s,380.)*1.1)*sunVis;
  if(clouds&&e>0.){
    vec2 q=d.xz/(e+.14)*vec2(1.2,2.8)+vec2(uTime*(.004+uCloudCov*.012),uTime*.002);
    float n=.72*texture2D(uWindField,q*.139).b+.28*texture2D(uWindField,q*.45+uTime*.002).b;
    float thr=mix(.62,.24,uCloudCov);
    float m=smoothstep(thr,thr+.26,n)*smoothstep(.01,.09,e)*(1.-smoothstep(.35,.78,e)*(1.-uCloudCov*.65));
    vec3 cc=mix(uMid*.52,uSun*1.12,clamp(.6*sunVis+pow(s,3.)*.5+.5*(n-.5),.06,.98));
    cc=mix(cc,uHor*.55,uCloudCov*.5);
    c=mix(c,cc,m*mix(.55,.92,uCloudCov));
  }
  c=mix(c,uSun*5.5,smoothstep(.9995,.99982,s)*sunVis);
  c+=vec3(.75,.85,1.)*uFlash*.85;
  return c;
}`;

export function buildSky(scene, renderer, opt) {
  const SKY_FN = GFX.hd ? SKY_HD : SKY_LD;
  const low = !!(opt && opt.low);
  scene.fog = new THREE.FogExp2(PALETTE.haze.clone(), 0.0036);
  scene.background = PALETTE.hor.clone();

  const LOGV = `
#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
varying float vFragDepth;
#endif
`, LOGF = `
#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
uniform float logDepthBufFC;varying float vFragDepth;
#endif
`, LOGW = `
#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
vFragDepth=1.+gl_Position.w;
#endif
`, LOGD = `
#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
gl_FragDepth=log2(vFragDepth)*logDepthBufFC*.5;
#endif
`;

  const cur = {
    top: PALETTE.top.clone(), high: PALETTE.high.clone(), mid: PALETTE.mid.clone(),
    low: PALETTE.low.clone(), hor: PALETTE.haze.clone(), sun: PALETTE.sun.clone(),
    haze: PALETTE.haze.clone(), deep: PALETTE.deep.clone(),
    hemiTop: lin(0x8864AE), hemiBot: lin(0x4E332C), tint: lin(0xEAD0D8)
  };
  const sunDir = SUN_DIR.clone();
  const lightDir = new THREE.Vector3(-0.55, 0.4, 0.83).normalize();

  const uniforms = {
    uWindField: {value:windField()}, uTop: { value: cur.top }, uHigh: { value: cur.high }, uMid: { value: cur.mid }, uLow: { value: cur.low },
    uHor: { value: cur.hor }, uSun: { value: cur.sun }, uSunDir: { value: sunDir }, uTime: { value: 0 },
    uCloudCov: { value: 0.3 }, uFlash: { value: 0.0 }, uSwellMul: { value: 1.0 }, uFastSky: { value: 0.0 }
  };

  const sky = new THREE.Mesh(new THREE.SphereGeometry(2200, 32, 16), new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: "varying vec3 vD;void main(){vD=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: SKY_FN + "varying vec3 vD;void main(){gl_FragColor=vec4(skyCol(normalize(vD),true),1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}"
  }));
  sky.renderOrder = 10; sky.frustumCulled = false;
  scene.add(sky);

  // Clean PS1 sea helper — NO screen-space bayer/cut15 gridlines
  const PS1_SEA = `
    ${snapGLSL()}
    uniform sampler2D uMask;uniform vec4 uMaskBox;
    bool land(vec2 p){vec2 q=(p-uMaskBox.xy)/uMaskBox.zw;return q.x>0.&&q.y>0.&&q.x<1.&&q.y<1.&&texture2D(uMask,vec2(q.x,1.-q.y)).r>.5;}
    float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}`;
  const SWELL = `uniform float uSwellMul;
    float swell(vec2 p,float t){
      return uSwellMul*(.15*sin(dot(p,vec2(.018,-.105))+t*1.05)+.07*sin(dot(p,vec2(-.06,-.15))+t*1.6)+.045*sin(dot(p,vec2(.21,-.17))+t*2.5)+.025*sin(dot(p,vec2(-.33,-.26))+t*3.2));}`;

  // Dynamic island coastline mask — automatically follows expanded EDGE & carved Marina Basin
  const MB = new THREE.Vector4(EDGE.w - 60, EDGE.n - 60, EDGE.e - EDGE.w + 120, EDGE.s - EDGE.n + 140);
  const mc = document.createElement("canvas"); mc.width = mc.height = 512;
  {
    const g = mc.getContext("2d"), P = islandOutline();
    g.fillStyle = "#000"; g.fillRect(0, 0, 512, 512);
    g.fillStyle = "#fff"; g.beginPath();
    P.forEach((p, k) => {
      const x = (p.x - MB.x) / MB.z * 512, y = (p.z - MB.y) / MB.w * 512;
      k ? g.lineTo(x, y) : g.moveTo(x, y);
    });
    g.closePath(); g.fill();
  }
  const maskT = new THREE.CanvasTexture(mc); maskT.flipY = true;
  const wu = Object.assign({}, uniforms, {
    uDeep: { value: cur.deep }, uFogC: { value: scene.fog.color }, uFogD: { value: scene.fog.density },
    uMask: { value: maskT }, uMaskBox: { value: MB }
  });

  const spread = (u) => Math.sign(u) * Math.pow(Math.abs(u), 2.3) * 2800;
  const seaGeo = (n) => {
    const g = new THREE.PlaneGeometry(2, 2, n, n).rotateX(-Math.PI / 2), q = g.attributes.position;
    for (let k = 0; k < q.count; k++) q.setXYZ(k, spread(q.getX(k)), 0, spread(q.getZ(k)));
    g.computeBoundingSphere(); return g;
  };
  const water = new THREE.Mesh(seaGeo(150), new THREE.ShaderMaterial({
    uniforms: wu, fog: false, transparent: true,
    vertexShader: LOGV + BEACH_GLSL + PS1_SEA + SWELL + `uniform float uTime;varying vec3 vW;
    void main(){
      vec4 w=modelMatrix*vec4(position,1.);
      float depth=w.z>promenade(w.x)?(${SEA.toFixed(2)})-beachY(w.xz):8.;
      float altK=1.-smoothstep(22.,95.,cameraPosition.y);
      float amp=clamp(depth/1.4,.12,1.)*(1.-smoothstep(550.,1750.,distance(w.xz,cameraPosition.xz)))*altK;
      w.y=(${SEA.toFixed(2)})+swell(w.xz,uTime)*amp;

      vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;${LOGW}}`,
    fragmentShader: GFX.hd ? SKY_FN + BEACH_GLSL + PS1_SEA + SEA_HD : LOGF + SKY_FN + BEACH_GLSL + PS1_SEA + `uniform vec3 uDeep,uFogC;uniform float uFogD;varying vec3 vW;
    void main(){${LOGD}
      if(land(vW.xz))discard;
      vec3 V=normalize(cameraPosition-vW);float dist=length(cameraPosition-vW);
      float depth=vW.z>promenade(vW.x)?vW.y-beachY(vW.xz):9.;
      vec3 body=mix(mix(vec3(.38,.3,.22),vec3(.06,.28,.3),smoothstep(0.,.7,depth)),uDeep,smoothstep(.9,4.5,depth));
      vec2 drift=vW.xz*vec2(.042,.106);
      vec2 swell=texture2D(uWindField,drift+vec2(.013,.056)*uTime).rg-.5;
      vec2 ripple=texture2D(uWindField,drift.yx*2.7-vec2(.068,.036)*uTime).gr-.5;
      float wind=(.22+.21*uCloudCov)*(1.-smoothstep(78.,185.,dist));
      vec3 N=normalize(vec3((swell.x+ripple.x*.53)*wind,1.,(swell.y+ripple.y*.53)*wind));
      vec3 R=reflect(-V,N);
      float F=.055+.72*pow(1.-clamp(dot(N,V),0.,1.),4.);
      vec3 skyLight=mix(uHor*.62,uMid,smoothstep(-.06,.29,R.y));
      if(uFastSky<.5)skyLight=mix(skyLight,skyCol(R,false),.32);
      vec3 col=mix(body*clamp(.15+uMid.g*1.7,.2,1.24),skyLight,F);
      float s=max(dot(R,uSunDir),0.);
      col+=uSun*(pow(s,48.)*.45+pow(s,620.)*3.)*(1.-uCloudCov*.86);
      float breaker=1.-smoothstep(.0,.13,abs(depth-.105-swell.x*.12-.055*sin(vW.z*1.65+uTime*1.5)));
      col=mix(col,mix(uHor,uSun,.24),breaker*.75*smoothstep(-.38,.28,ripple.y+swell.x));
      float a=smoothstep(.03,.25,depth);
      float f=1.-exp(-uFogD*uFogD*dist*dist);col=mix(col,uFogC,f*.88);
      gl_FragColor=vec4(col,a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
  }));
  water.receiveShadow = false; water.frustumCulled = false; water.renderOrder = 1;
  scene.add(water);

  // Beach swash aligned dynamically to promenade(0)
  // The visible wash occupies a thin strip along the actual tide line.
  const swG = new THREE.PlaneGeometry(1,1,360,6).rotateX(-Math.PI/2);
  const swPos = swG.attributes.position;
  for (let i=0; i<=360; i++) {
    const x = EDGE.w + (EDGE.e-EDGE.w)*i/360, tide = waterline(x);
    for (let row=0; row<=6; row++) swPos.setXYZ(row*361+i,x,0,tide-13+row*3);
  }
  const swash = new THREE.Mesh(swG, new THREE.ShaderMaterial({
    uniforms: Object.assign({}, wu), fog: false, transparent: true, depthWrite: false,
    vertexShader: LOGV + BEACH_GLSL + PS1_SEA + `varying vec3 vW;void main(){vec4 w=modelMatrix*vec4(position,1.);w.y=beachY(w.xz)+.03;vW=w.xyz;gl_Position=snap(projectionMatrix*viewMatrix*w);${LOGW}}`,
    fragmentShader: GFX.hd ? LOGF + BEACH_GLSL + SWASH_HD.replaceAll("SEA_Y", SEA.toFixed(2)).replace("void main(){", "void main(){" + LOGD) : LOGF + BEACH_GLSL + PS1_SEA + `uniform sampler2D uWindField;uniform float uTime;uniform vec3 uFogC,uLow;uniform float uFogD;varying vec3 vW;
    void main(){${LOGD}
      if(vW.z<promenade(vW.x)+4.)discard;
      vec2 q=vW.xz;float lace=texture2D(uWindField,q*.29+uTime*.044).b;float h=beachY(q)+.04*(lace-.5);
      float ph=uTime/7.+.35*sin(q.x*.013+.5)+.2*sin(q.x*.041+2.);float set=floor(ph),p=fract(ph);
      float run=p<.3?1.-pow(1.-p/.3,2.):1.-smoothstep(0.,1.,(p-.3)/.7);
      float amp=.11+.05*sin(q.x*.027+set*2.1)+.03*sin(set*5.3);
      float L=(${SEA.toFixed(2)})-.01+run*amp,d=L-h,peak=(${SEA.toFixed(2)})-.01+amp;
      vec3 col;float a;
      if(d>0.){
        float edge=1.-smoothstep(0.,p<.3?.03:.012,d);
        float bub=smoothstep(.48,.78,lace)*(1.-smoothstep(.02,.095,d));
        float foam=max(edge,bub);
        col=mix(mix(vec3(.16,.4,.42),uLow,.35),vec3(.95,.92,.86),foam);
        a=mix(.45,.95,foam)*(p<.3?1.:1.-.6*smoothstep(.6,1.,p));
      }else if(h<peak&&p>.3){col=vec3(.28,.2,.14);a=.38*(1.-(p-.3)/.7);}
      else discard;
      a*=1.-smoothstep(18.,46.,cameraPosition.y);
      float dist=length(cameraPosition-vW),f=1.-exp(-uFogD*uFogD*dist*dist);col=mix(col,uFogC,f*.85);
      if(a<.02)discard;
      gl_FragColor=vec4(col,a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
  }));
  swash.renderOrder = 2; swash.frustumCulled = false;
  scene.add(swash);

  // 3D GPU Rain-Streak Volume (camera-centered, 1 draw call, zero CPU per-drop cost)
  const RAIN_N = GFX.hd ? 9000 : 900;
  const rPos = new Float32Array(RAIN_N * 2 * 3);
  const rSeed = new Float32Array(RAIN_N * 2 * 3); // (rx, ry, rz) base offsets
  const rEnd = new Float32Array(RAIN_N * 2);      // 0 = top, 1 = bottom of streak
  for (let i = 0; i < RAIN_N; i++) {
    const rx = (Math.random() - 0.5) * 44;
    const ry = Math.random() * 22;
    const rz = (Math.random() - 0.5) * 44;
    for (let k = 0; k < 2; k++) {
      const idx = (i * 2 + k) * 3;
      rPos[idx] = rx; rPos[idx + 1] = ry; rPos[idx + 2] = rz;
      rSeed[idx] = rx; rSeed[idx + 1] = ry; rSeed[idx + 2] = rz;
      rEnd[i * 2 + k] = k;
    }
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute("position", new THREE.BufferAttribute(rPos, 3));
  rainGeo.setAttribute("aSeed", new THREE.BufferAttribute(rSeed, 3));
  rainGeo.setAttribute("aEnd", new THREE.BufferAttribute(rEnd, 1));
  const rainUniforms = {
    uTime: { value: 0 },
    uCenter: { value: new THREE.Vector3() },
    uRain: { value: 0 },
    uWind: { value: 0.45 },
    uCol: { value: new THREE.Color(0x98AAB8) }
  };
  const rainLines = new THREE.LineSegments(rainGeo, new THREE.ShaderMaterial({
    uniforms: rainUniforms, transparent: true, depthWrite: false, fog: false,
    vertexShader: `
      attribute vec3 aSeed; attribute float aEnd;
      uniform float uTime, uRain, uWind; uniform vec3 uCenter;
      varying float vAlpha;
      void main(){
        vec3 p = aSeed;
        float fall = uTime * (17.0 + uRain * 7.0);
        p.y = mod(p.y - fall, 22.0) - 2.0;
        p.x = mod(p.x + uTime * uWind * 3.5 + 22.0, 44.0) - 22.0;
        // streak vector (bottom vertex lags up & slightly back in wind)
        vec3 off = vec3(-uWind * 0.22, 0.82 + uRain * 0.48, 0.06) * aEnd${GFX.hd ? " * (.28+.45*fract(aSeed.x*7.7))" : ""};
        vec3 w = uCenter + p + off;
        float dist = length(p.xz);
        vAlpha = uRain * (1.0 - smoothstep(12.0, 22.0, dist)) * (0.28 + 0.35 * (1.0 - aEnd))${GFX.hd ? " * smoothstep(.4,3.,dist) * (.45+.6*fract(aSeed.z*5.3))" : ""};
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 uCol; varying float vAlpha;
      void main(){
        if (vAlpha < 0.01) discard;
        gl_FragColor = vec4(uCol, vAlpha);
      }`
  }));
  rainLines.frustumCulled = false; rainLines.renderOrder = 4; rainLines.visible = false;
  scene.add(rainLines);

  // Environment IBL baked once for PBR characters
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), sky.material));
  const pmrem = new THREE.PMREMGenerator(renderer);
  // the blur pyramid is dozens of draws of the sky shader. A Chromebook's GPU watchdog
  // kills the process (the whole tab goes black) if that runs at the desktop size.
  if (low) uniforms.uFastSky.value = 1;
  if (GFX.hd) envScene.children[0].material = new THREE.ShaderMaterial({ uniforms, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: "varying vec3 vD;void main(){vD=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}", fragmentShader: SKY_HD + ENV_FRAG });
  let envRT = pmrem.fromScene(envScene, GFX.hd ? 0.01 : 0.04, 0.1, 50, { size: low ? 64 : 256 }), envTex = envRT.texture;
  if (low) uniforms.uFastSky.value = 0;
  scene.environment = envTex;
  scene.environmentIntensity = 0.85;
  if (!GFX.hd) pmrem.dispose();
  // High re-reads the sky as the day turns, so paint and glass always reflect the hour outside.
  const envAt = { m: -1e9, w: -1, t: 0 };
  const freshEnv = (m, w, dt) => {
    envAt.t += dt;
    const d = Math.abs(m - envAt.m), late = envAt.t > 2.5 && (d > 7 || Math.abs(w - envAt.w) > .08);
    if (!late && d < 45 && Math.abs(w - envAt.w) < .4) return;
    const old = envRT; envRT = pmrem.fromScene(envScene, 0.01, 0.1, 50, { size: 256 }); envTex = envRT.texture; scene.environment = envTex; old.dispose();
    envAt.m = m; envAt.w = w; envAt.t = 0;
  };

  const amb = new THREE.AmbientLight(0xC8D4E0, 0.38);
  scene.add(amb);
  const hemi = new THREE.HemisphereLight(0xA282C6, 0x74544C, 1.28);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xFFB470, 1.85);
  sun.castShadow = !low;
  sun.shadow.mapSize.set(1024, 1024);
  const sc = sun.shadow.camera; sc.left = -48; sc.right = 48; sc.top = 48; sc.bottom = -48; sc.near = 1; sc.far = 260;
  sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.06;
  scene.add(sun, sun.target);
  // Soft opposite-side sky/ground bounce fill light so shadow sides of characters & buildings never crush to pitch black
  const fill = new THREE.DirectionalLight(0x9AB4CE, 0.65);
  fill.castShadow = false;
  scene.add(fill, fill.target);

  // Weather state machine
  let curW = "sunny", targetW = "sunny", blendW = 1.0, nextShift = 125;
  let wClouds = WEATHER_DEF.sunny.clouds, wDark = 0, wFogMul = WEATHER_DEF.sunny.fogMul;
  let wRain = 0, wWet = 0, wSwell = WEATHER_DEF.sunny.swell, wStorm = 0, wVigAdd = 0;
  const wOver = WEATHER_DEF.sunny.overcastCol.clone();
  let lightning = 0, nextBolt = 7.5;
  const _c1 = new THREE.Color(), _c2 = new THREE.Color();

  function pickNextWeather(clockMin) {
    const day = clockMin >= 450 && clockMin <= 1050;
    const bag = day
      ? [["sunny", 50], ["overcast", 24], ["fog", 10], ["rain", 11], ["storm", 5]]
      : [["sunny", 36], ["overcast", 28], ["fog", 18], ["rain", 12], ["storm", 6]];
    const tot = bag.reduce((s, b) => s + b[1], 0);
    let r = Math.random() * tot;
    for (const [name, w] of bag) { r -= w; if (r <= 0) return name; }
    return "sunny";
  }

  function sampleTOD(clockMin) {
    const m = ((clockMin % 1440) + 1440) % 1440;
    let a = TOD_KEYS[0], b = TOD_KEYS[1];
    for (let i = 0; i < TOD_KEYS.length - 1; i++) {
      if (m >= TOD_KEYS[i].m && m <= TOD_KEYS[i + 1].m) { a = TOD_KEYS[i]; b = TOD_KEYS[i + 1]; break; }
    }
    const span = Math.max(1, b.m - a.m);
    const t = (m - a.m) / span;
    const s = t * t * (3 - 2 * t);
    return { a, b, s, m };
  }

  const lerp = (x, y, t) => x + (y - x) * t;

  const api = {
    sun, hemi, water, sky, rainLines,
    nightFactor: 0.4,
    wetness: 0,
    rainLevel: 0,
    cloudCov: 0.3,
    fogDensity: 0.0036,
    lightning: 0,
    weatherName: "sunny",
    moodVig: 0.22,
    moodTint: cur.tint,
    onThunder: null,
    low: false,
    setWeather(name, instant = false) {
      if (!WEATHER_DEF[name]) return;
      curW = targetW; targetW = name; blendW = instant ? 1.0 : 0.0;
      nextShift = 130 + Math.random() * 90;
      api.weatherName = name;
      if (instant) {
        const d = WEATHER_DEF[name];
        wClouds = d.clouds; wDark = d.darken; wFogMul = d.fogMul; wRain = d.rain;
        wWet = d.wet; wSwell = d.swell; wStorm = d.storm; wVigAdd = d.vigAdd;
        wOver.copy(d.overcastCol);
      }
    },
    cycleWeather() {
      const idx = (WEATHERS.indexOf(targetW) + 1) % WEATHERS.length;
      api.setWeather(WEATHERS[idx], false);
      return WEATHERS[idx];
    },
    seaDetail(tier) {
      const lv = typeof tier === "number" ? tier : (tier ? 1 : 0);
      api.low = lv >= 1; api.veryLow = lv >= 2;
      uniforms.uFastSky.value = lv >= 2 ? 1.0 : 0.0;
      scene.environment = envTex;   // keep IBL on every tier: dropping it turned all PBR surfaces dark on Very Low
      const n = lv >= 2 ? 44 : lv >= 1 ? 74 : 120;
      if (water.userData.n === n) return;
      water.userData.n = n;
      const old = water.geometry; water.geometry = seaGeo(n); old.dispose();
    },
    update(t, focus, camPos, clockMin = 1152, dt = 0.016, indoor = null) {
      uniforms.uTime.value = t;
      const step = Math.min(0.25, Math.max(0.001, dt));

      // Natural weather progression
      nextShift -= step;
      if (nextShift <= 0) api.setWeather(pickNextWeather(clockMin), false);
      if (blendW < 1) {
        blendW = Math.min(1, blendW + step / 16);
        const A = WEATHER_DEF[curW], B = WEATHER_DEF[targetW], k = blendW * blendW * (3 - 2 * blendW);
        wClouds = lerp(A.clouds, B.clouds, k);
        wDark = lerp(A.darken, B.darken, k);
        wFogMul = lerp(A.fogMul, B.fogMul, k);
        wRain = lerp(A.rain, B.rain, k);
        wWet = lerp(A.wet, B.wet, k);
        wSwell = lerp(A.swell, B.swell, k);
        wStorm = lerp(A.storm, B.storm, k);
        wVigAdd = lerp(A.vigAdd, B.vigAdd, k);
        wOver.copy(A.overcastCol).lerp(B.overcastCol, k);
      }

      // Storm lightning & thunder
      if (wStorm > 0.35) {
        nextBolt -= step;
        if (nextBolt <= 0) {
          lightning = 0.75 + Math.random() * 0.45;
          nextBolt = 6 + Math.random() * 14;
          if (api.onThunder) api.onThunder(0.55 + Math.random() * 0.45);
        }
      }
      if (lightning > 0) lightning = Math.max(0, lightning - step * 3.8);
      api.lightning = lightning;

      // Sample 24h Time-of-Day
      const { a, b, s, m } = sampleTOD(clockMin);
      const night = lerp(a.night, b.night, s);
      api.nightFactor = night;
      api.wetness = wWet;
      api.rainLevel = wRain;

      // Orbit sun during day (06:00 → 19:30), moon arc during night
      if (m >= 360 && m <= 1185) {
        const u = (m - 360) / (1185 - 360); // 0 east sunrise -> 0.5 high noon -> 1 west-southwest sunset
        const az = lerp(1.35, -0.58, u);
        const el = Math.sin(u * Math.PI) * 0.88 + 0.075;
        sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize();
      } else {
        const mu = m > 1185 ? (m - 1185) / 615 : (m + 255) / 615;
        const az = lerp(1.1, -0.9, mu);
        const el = Math.sin(mu * Math.PI) * 0.55 + 0.22;
        sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize();
      }
      lightDir.copy(sunDir);
      lightDir.y = Math.max(GFX.hd ? 0.27 : 0.36, lightDir.y);
      lightDir.normalize();

      // Blend time-of-day colors with weather overcast & storm darkening
      const mixC = (dst, cA, cB, overAmt) => {
        dst.copy(cA).lerp(cB, s);
        if (overAmt > 0.001) {
          _c1.copy(wOver).multiplyScalar(1 - night * 0.72);
          dst.lerp(_c1, overAmt);
        }
      };
      mixC(cur.top, a.top, b.top, wDark * 0.72);
      mixC(cur.high, a.high, b.high, wDark * 0.76);
      mixC(cur.mid, a.mid, b.mid, wDark * 0.8);
      mixC(cur.low, a.low, b.low, wDark * 0.82);
      mixC(cur.hor, a.hor, b.hor, wDark * 0.84);
      mixC(cur.haze, a.haze, b.haze, wDark * 0.82);
      // High: the violet between sunset and night is thinned to what a real sky does, deep blue overhead and amber low down
      if (GFX.hd) for (const [c, r, g, bl] of [[cur.top, .62, .95, 1.6], [cur.high, .72, .95, 1.5], [cur.mid, .95, .95, 1.25], [cur.low, 1.4, .92, .72], [cur.hor, 1.45, .92, .55], [cur.haze, 1.15, .96, .95]]) {
        const y = c.r * .2126 + c.g * .7152 + c.b * .0722, hot = Math.max(c.r, c.b), v = hot > 1e-4 ? Math.max(0, Math.min(c.r, c.b) - c.g) / hot : 0;
        const k = Math.min(.88, v * 3); if (k > .01) c.lerp(_c2.setRGB(y * r, y * g, y * bl), k);
      }
      cur.sun.copy(a.sun).lerp(b.sun, s).lerp(wOver, wDark * 0.55);
      cur.deep.copy(a.deep).lerp(b.deep, s).multiplyScalar(1 - wDark * 0.35);

      const fogD = Math.min(0.0155, lerp(a.fogD, b.fogD, s) * wFogMul);
      api.fogDensity = fogD;
      scene.fog.color.copy(cur.haze);
      scene.fog.density = fogD;
      scene.background.copy(cur.hor);
      wu.uFogD.value = fogD;
      uniforms.uCloudCov.value = wClouds;
      api.cloudCov = wClouds;
      uniforms.uFlash.value = lightning;
      uniforms.uSwellMul.value = wSwell;

      // Update lights (balanced 3-point outdoor lighting OR room-matched indoor lighting)
      if (indoor) {
        const d = Math.max(0.55, indoor.dim || 0.9);
        const col = indoor.col || _c2.setHex(0xFFF4E4);
        sun.castShadow = false;
        amb.color.copy(col);
        amb.intensity = 0.65 * d;
        hemi.color.copy(col);
        hemi.groundColor.copy(col).multiplyScalar(0.62);
        hemi.intensity = 1.15 * d;
        sun.color.copy(col);
        sun.intensity = 1.05 * d;
        fill.color.copy(col);
        fill.intensity = 0.65 * d;
        scene.environmentIntensity = 0.75 * d;
      } else {
        sun.castShadow = !api.low;
        cur.hemiTop.copy(a.hemiTop).lerp(b.hemiTop, s).lerp(wOver, wDark * 0.6);
        cur.hemiBot.copy(a.hemiBot).lerp(b.hemiBot, s).multiplyScalar(1 - wDark * 0.25);
        amb.color.copy(cur.hemiTop).lerp(cur.hemiBot, 0.35);
        amb.intensity = lerp(0.52, 0.63, night) * (1 - wDark * 0.18) + lightning * 0.5;
        hemi.color.copy(cur.hemiTop);
        hemi.groundColor.copy(cur.hemiBot);
        hemi.intensity = lerp(a.hemiI, b.hemiI, s) * (1 - wDark * 0.2) + lightning * 1.4;

        sun.color.copy(cur.sun);
        if (lightning > 0.05) sun.color.lerp(_c2.setHex(0xCFE4FF), lightning * 0.85);
        sun.intensity = lerp(a.sunI, b.sunI, s) * (1 - wDark * 0.58) + lightning * 2.2;

        // Opposite-side coastal sky/ground bounce fill prevents pitch-black shadow sides
        fill.color.copy(cur.hemiTop).lerp(cur.hemiBot, 0.3);
        fill.intensity = lerp(0.82, 0.89, night) * (1 - wDark * 0.22) + lightning * 0.6;
        scene.environmentIntensity = lerp(0.95, 0.55, night) * (1 - wDark * 0.3);
        if (GFX.hd) {
          // one sun and one sky: no fill light from nowhere
          const over = Math.min(1, wDark * 1.7);
          sun.intensity = lerp(sun.intensity * 2.3, sun.intensity * .85, night) * (1 - over * .72);
          hemi.intensity *= lerp(1.5, 1.35, night) * (1 + over * .2);
          // skylight in shade is cool, not violet: keep the hour's hue at half strength
          for (const c of [hemi.color, hemi.groundColor]) { const y = c.r * .2126 + c.g * .7152 + c.b * .0722; c.lerp(_c2.setRGB(y * .96, y, y * 1.08), .5); }
          // sunlit road and walls throw light back up into the shade
          hemi.groundColor.multiplyScalar(lerp(1 + .75 * Math.max(0, Math.min(1, sunDir.y * 1.6)) * (1 - over), 1, night));
          amb.intensity *= lerp(.8, .75, night); fill.intensity = 0;
          scene.environmentIntensity = 1;
        }
      }

      if (GFX.hd && !indoor) freshEnv(m, wDark, step);
      daylight.coastHorizon.value.copy(cur.hor);
      daylight.coastZenith.value.copy(cur.high);
      daylight.coastSun.value.copy(sunDir);
      daylight.coastLight.value.copy(sun.color).multiplyScalar(sun.intensity*.55);
      daylight.coastRain.value=wWet;
      daylight.coastNight.value=night;
      // Post mood (vignette + atmospheric tint for makeBlit)
      api.moodVig = Math.max(0.06, Math.min(0.46, lerp(a.vig, b.vig, s) + wVigAdd));
      cur.tint.copy(a.tint).lerp(b.tint, s);
      if (wDark > 0.01) cur.tint.lerp(_c2.setHex(0x8EA2AC), wDark * 0.42);

      // Cull sky/water/swash when indoors or far from the beach
      const out = !indoor;
      sky.visible = out;
      water.visible = out;
      swash.visible = out && camPos.y < 46 && focus.z > promenade(focus.x) - 90;

      // Rain volume (clears above the cloud deck during high-altitude fast travel)
      rainLines.visible = out && wRain > 0.03 && camPos.y < 125;
      if (rainLines.visible) {
        rainUniforms.uTime.value = t;
        rainUniforms.uCenter.value.copy(camPos);
        rainUniforms.uRain.value = wRain;
        rainUniforms.uWind.value = 0.35 + wStorm * 0.95;
        rainUniforms.uCol.value.copy(cur.haze).lerp(_c2.setHex(0xC8D8E4), 0.45 + lightning * 0.5);
      }

      sky.position.copy(camPos);

      if (camPos.y < 28) {
        water.position.x = camPos.x;
        water.position.z = camPos.z;
      }
      sun.target.position.copy(focus);
      fill.target.position.copy(focus);
      if (indoor) {
        sun.position.set(focus.x + 6, focus.y + 14, focus.z + 7);
        fill.position.set(focus.x - 8, focus.y + 9, focus.z - 8);
      } else {
        sun.position.copy(focus).addScaledVector(lightDir, 120);
        fill.position.set(focus.x - lightDir.x * 80, focus.y + 52, focus.z - lightDir.z * 80);
      }
    }
  };

  return api;
}
