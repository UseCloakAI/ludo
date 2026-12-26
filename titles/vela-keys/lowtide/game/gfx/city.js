/* Physically based city surfaces for High. Everything static is mapped in world
   metres from the scanned library, so brick is brick-sized on every building.
   Windows are drawn analytically: crisp frames at any distance, glass set back
   in a real reveal, rooms behind it, the street and sky in front of it. */
import * as THREE from "three";
import { GFX } from "./mode.js?v=dev";
import { daylight, probe, puddleGLSL } from "../city/surfaces.js?v=dev";
import { skylineGLSL } from "../city/skyline.js?v=dev";

const C = (hex) => new THREE.Color(hex);
/* layer, base colour, normal strength, roughness scale. cells = a facade:
   win = window rectangle in the bay (u0,v0,u1,v1), style picks the joinery. */
const KIT = {
  stucco: { layer: "stucco", base: C("#d4cec3"), bump: .9, style: 0, win: [.25, .2, .75, .72] },
  deco: { layer: "stucco", base: C("#dad4c9"), bump: .7, style: 1, win: [.23, .18, .77, .7] },
  brick: { layer: "brick", base: C("#a2958a"), bump: 1, style: 2, win: [.26, .2, .74, .72] },
  tenement: { layer: "brick", base: C("#b0a498"), bump: 1, style: 2, win: [.26, .2, .74, .72] },
  office: { layer: "concrete", base: C("#7c8694"), bump: .5, style: 3, win: [.035, .13, .965, .92] },
  office_dark: { layer: "concrete", base: C("#474f5a"), bump: .5, style: 3, win: [.035, .13, .965, .92] },
  concrete_wall: { layer: "concrete", base: C("#a29d94"), bump: 1, style: 4, win: [.09, .32, .91, .72] },
  club_neon: { layer: "stucco", base: C("#2b2733"), bump: 1, style: 5, win: [.19, .25, .81, .79] },
  shop: { layer: "stucco", base: C("#cfc8bb"), bump: .8, style: 6, win: [.03, .02, .97, .69] },
  motel: { layer: "stucco", base: C("#d4cdbf"), bump: .8, style: 7, win: [.56, .34, .94, .68] },
  siding: { layer: "siding", base: C("#ddd8cd"), bump: .9, style: 8, win: [.27, .24, .67, .76] },
  metal: { layer: "corrugated", base: C("#b9b9b3"), bump: 1, metal: .35 },
  door: { layer: "corrugated", base: C("#8a9096"), bump: .8, metal: .3, turn: 1 },
  roof: { layer: "gravel", base: C("#6b6661"), bump: .8 },
  tile: { layer: "rooftile", base: C("#b05f42"), bump: 1.2 },
  shingle: { layer: "shingle", base: C("#5a5d63"), bump: 1 },
  plain: { layer: "stucco", base: C("#d2cec5"), bump: .6 },
  concrete: { layer: "concrete", base: C("#a5a096"), bump: 1 },
  wood: { layer: "planks", base: C("#8a6d52"), bump: 1 }
};
const DOUBLE = ["roof", "tile", "shingle", "plain", "concrete", "wood"];

const VERT_PARS = "#include <common>\nvarying vec3 vWP; varying vec3 vWN; varying float vBld;\n#ifdef HD_BLD\nattribute float aBld;\n#endif\n";
const VERT = `#include <project_vertex>
#ifdef USE_INSTANCING
vWP=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz; vWN=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*objectNormal);
#else
vWP=(modelMatrix*vec4(transformed,1.)).xyz; vWN=normalize(mat3(modelMatrix)*objectNormal);
#endif
#ifdef HD_BLD
vBld=aBld;
#else
vBld=0.;
#endif
`;

const LIB = `
precision highp sampler2DArray;
uniform sampler2DArray hdA, hdNR;
varying vec3 vWP; varying vec3 vWN; varying float vBld;
struct Surf { vec3 c; vec2 n; float r; float ao; float h; };
float hdHash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float hdNoise(vec2 p){vec2 i=floor(p),f=fract(p),u=f*f*(3.-2.*f);
  return mix(mix(hdHash(i),hdHash(i+vec2(1,0)),u.x),mix(hdHash(i+vec2(0,1)),hdHash(i+vec2(1,1)),u.x),u.y);}
// Two scales of the same scan, blended by a slow noise, hide the repeat.
Surf surf(vec2 m, float layer, float metres, vec3 mean){
  vec2 uv=m/metres, uv2=mat2(.788,-.616,.616,.788)*uv*.71+.31;
  float k=smoothstep(.35,.65,hdNoise(m*.23));
  vec4 a=texture(hdA,vec3(uv,layer)), b=texture(hdA,vec3(uv2,layer));
  vec4 n=texture(hdNR,vec3(uv,layer)), n2=texture(hdNR,vec3(uv2,layer));
  vec2 nb=(n2.rg*2.-1.)*mat2(.788,-.616,.616,.788);
  Surf s;
  s.c=mix(a.rgb,b.rgb,k)/mean; s.n=mix(n.rg*2.-1.,nb,k);
  s.r=mix(n.b,n2.b,k); s.ao=mix(n.a,n2.a,k); s.h=mix(a.a,b.a,k);
  return s;
}
// Brick, tile and planks have to keep their courses straight.
Surf surf1(vec2 m, float layer, float metres, vec3 mean){
  vec4 a=texture(hdA,vec3(m/metres,layer)), n=texture(hdNR,vec3(m/metres,layer));
  Surf s; s.c=a.rgb/mean; s.n=n.rg*2.-1.; s.r=n.b; s.ao=n.a; s.h=a.a; return s;
}
void hdBasis(vec3 N, out vec3 T, out vec3 B, out vec2 m){
  if(abs(N.y)>.93){ T=vec3(1.,0.,0.); B=vec3(0.,0.,-1.); }
  else { T=normalize(vec3(N.z,0.,-N.x)); B=normalize(cross(N,T)); }
  m=vec2(dot(vWP,T),-dot(vWP,B));
}
`;

const layerUniforms = (sh, spec) => {
  const l = GFX.layers[spec.layer];
  sh.uniforms.hdA = GFX.albedo; sh.uniforms.hdNR = GFX.normal;
  sh.uniforms.hdBase = { value: spec.base }; sh.uniforms.hdL = { value: new THREE.Vector4(l.i, l.metres * (spec.scale || 1), spec.bump ?? 1, 0) };
  sh.uniforms.hdMean = { value: new THREE.Vector3(...l.mean) };
};

const patch = (sh, { pars = "", albedo, close = "" }) => {
  sh.vertexShader = sh.vertexShader.replace("#include <common>", VERT_PARS).replace("#include <project_vertex>", VERT);
  sh.fragmentShader = sh.fragmentShader
    .replace("#include <common>", "#include <common>\n" + LIB + "uniform vec3 hdBase, hdMean; uniform vec4 hdL;\n" + pars)
    .replace("#include <map_fragment>", "")
    .replace("#include <color_fragment>", `
      vec3 hN=normalize(vWN)*(gl_FrontFacing||${/* one-sided meshes never show a back */ "!HD_TWO"}?1.:-1.), hT, hB; vec2 hM; hdBasis(hN,hT,hB,hM);
      vec3 hTint=vec3(1.); float hRough=.8, hMetal=0., hAO=1.; vec3 hNorm=hN; float hAlpha=1.;
      #ifdef USE_COLOR
      hTint=vColor.rgb;
      #endif
      ${albedo}
      diffuseColor.rgb=clamp(diffuseColor.rgb,0.,.95);`)
    .replace("#include <roughnessmap_fragment>", "float roughnessFactor=clamp(hRough,.03,1.);")
    .replace("#include <metalnessmap_fragment>", "float metalnessFactor=hMetal;")
    .replace("#include <normal_fragment_maps>", "normal=normalize((viewMatrix*vec4(hNorm,0.)).xyz);")
    .replace("#include <aomap_fragment>", "#include <aomap_fragment>\nreflectedLight.indirectDiffuse*=hAO; reflectedLight.indirectSpecular*=hAO*hAO;")
    .replace("#include <opaque_fragment>", close + "\n#include <opaque_fragment>\ngl_FragColor.a=hAlpha;");
};

const WET = `
  float hWet=smoothstep(.04,.75,coastRain)*smoothstep(-.2,.6,hN.y);
  diffuseColor.rgb*=1.-.42*hWet; hRough=mix(hRough,.32,hWet*.75);`;

function plain(key) {
  const spec = KIT[key], straight = ["corrugated", "rooftile", "shingle", "planks", "siding", "brick"].includes(spec.layer);
  return {
    pars: probe,
    albedo: `
      ${spec.turn ? "hM=vec2(hM.y,hM.x);" : ""}
      Surf s=${straight ? "surf1" : "surf"}(hM,hdL.x,hdL.y,hdMean);
      ${spec.turn ? "s.n=s.n.yx;" : ""}
      float hMac=hdNoise(hM*.16+7.)*.6+hdNoise(hM*.61)*.4;
      diffuseColor.rgb=hdBase*hTint*s.c*mix(.82,1.12,hMac);
      ${key === "roof" ? "float stain=smoothstep(.52,.8,hdNoise(vWP.xz*.21+31.)); diffuseColor.rgb*=1.-.38*stain;" : ""}
      ${key === "metal" || key === "door" ? "float rust=smoothstep(.62,.86,hdNoise(vec2(hM.x*1.7,hM.y*.35)))*smoothstep(.3,.8,hdNoise(hM*2.3)); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.17,.065,.028)*s.c,rust*.8);" : ""}
      hNorm=normalize(hN+(hT*s.n.x+hB*s.n.y)*hdL.z);
      hRough=s.r; hAO=mix(1.,s.ao,.8); hMetal=${(spec.metal || 0).toFixed(2)};
      ${WET}`
  };
}

const FACADE_PARS = `
uniform sampler2D uWin; uniform vec2 uCells; uniform vec3 uRoom; uniform vec4 uRect; uniform float uRoomsOn;
#define vIWP vWP
`;
// distances in metres on the wall plane; everything is filtered by the pixel's own footprint
const facade = (style) => `
  vec2 cuv=vMapUv*uCells, cell=floor(cuv), cf=cuv-cell, M=uRoom.xy;
  float key=hdHash(cell+floor(vBld+.5)*vec2(1.,7.)+floor(hN.xz*32.+.5)), own=hdHash(vec2(floor(vBld+.5),3.7));
  float px=clamp(.75*max(length(dFdx(cuv*M)),length(dFdy(cuv*M))),.002,.6);
  vec2 wc=(uRect.xy+uRect.zw)*.5*M, wh=(uRect.zw-uRect.xy)*.5*M, wp=cf*M-wc;
  float high=vMapUv.y*uCells.y*M.y;             // metres above the building's own base
  Surf s=${style === 2 || style === 8 ? "surf1" : "surf"}(hM,hdL.x,hdL.y,hdMean);
  float mac=hdNoise(hM*.13+own*40.)*.6+hdNoise(hM*.7)*.4;
  diffuseColor.rgb=hdBase*hTint*s.c*mix(.86,1.09,mac);
  hNorm=normalize(hN+(hT*s.n.x+hB*s.n.y)*hdL.z); hRough=mix(s.r,.9,.35); hAO=mix(1.,s.ao,.7);
  // rain carries soot down the wall; the street throws dirt up it
  float run=hdNoise(vec2(hM.x*2.6,high*.16+own*9.))*hdNoise(vec2(hM.x*9.,high*.5));
  diffuseColor.rgb*=1.-.24*smoothstep(.34,.8,run);
  float splash=1.-smoothstep(.1,1.1+.6*hdNoise(vec2(hM.x*1.4,2.)),high);
  diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.52,.48,.42),splash*.75);
  vec3 trim=${["vec3(.72,.7,.66)", "vec3(.78,.76,.72)", "vec3(.5,.46,.41)", "vec3(.1,.115,.13)", "vec3(.42,.41,.39)", "vec3(.05,.045,.06)", "vec3(.075,.08,.085)", "vec3(.62,.6,.56)", "vec3(.8,.79,.76)"][style]};
  ${[0, 1, 7, 8].includes(style) ? "trim=mix(trim,mix(vec3(.09,.1,.11),vec3(.2,.13,.08),step(.8,own)),step(.55,own));" : ""}
  float zone=0., glass=0., deep=0., line=0.; vec3 sheen=vec3(0.), room=vec3(0.);
  ${style === 3 || style === 4 ? `
  // panel joints
  vec2 jd=min(cf,1.-cf)*M; float joint=1.-smoothstep(.012,.012+px,min(jd.x,jd.y));
  diffuseColor.rgb*=1.-.55*joint*min(1.,.03/px); hAO*=1.-.4*joint;` : ""}
  ${style === 1 ? `
  // deco eyebrow over each opening
  float brow=(1.-smoothstep(.0,px,abs(wp.x)-wh.x-.28))*(1.-smoothstep(0.,px,abs(wp.y-wh.y-.3)-.07));
  diffuseColor.rgb=mix(diffuseColor.rgb,hdBase*hTint*1.12,brow);
  float under=(1.-smoothstep(0.,px,abs(wp.x)-wh.x-.24))*smoothstep(-.05,.23,wp.y-wh.y)*step(wp.y-wh.y,.23); diffuseColor.rgb*=1.-.45*under;` : ""}
  ${style === 5 ? `
  float tube=1.-smoothstep(.03,.03+px,abs(cf.y-.045)*M.y); vec3 neon=mod(cell.y,2.)<1.?vec3(1.,.1,.42):vec3(.1,.85,1.);
  float halo=exp(-abs(cf.y-.045)*M.y*3.4);
  totalEmissiveRadiance+=neon*(tube*3.2+halo*.55)*(.12+.88*coastNight);` : ""}
  ${style === 7 ? `
  // the unit's own front door
  vec2 dp=cf*M-vec2(.28*M.x,.375*M.y), dh=vec2(.155*M.x,.375*M.y); float dd=max(abs(dp.x)-dh.x,abs(dp.y)-dh.y);
  float door=1.-smoothstep(0.,px,dd); vec3 paint=mix(vec3(.05,.17,.24),vec3(.3,.09,.06),step(.5,own));
  float pan=max(abs(dp.x)-dh.x*.68,abs(abs(dp.y)-dh.y*.47)-dh.y*.34); float groove=1.-smoothstep(.0,.02+px,abs(pan));
  diffuseColor.rgb=mix(diffuseColor.rgb,trim,1.-smoothstep(0.,px,dd-.08)); diffuseColor.rgb=mix(diffuseColor.rgb,paint*(1.-.35*groove),door); hRough=mix(hRough,.42,door);` : ""}
  float open=max(abs(wp.x)-wh.x,abs(wp.y)-wh.y);
  ${style === 6 ? "bool pane=true;" : style === 2 ? "bool pane=key>.045;" : "bool pane=true;"}
  {
    // sill, surround and the run of dirt below them
    float sill=(1.-smoothstep(0.,px,abs(wp.x)-wh.x-.09))*(1.-smoothstep(0.,px,abs(wp.y+wh.y+.055)-.055));
    ${style === 3 || style === 6 || style === 5 ? "sill=0.;" : ""}
    float sur=${style === 0 || style === 8 || style === 7 ? "(1.-smoothstep(0.,px,open-.1))*step(.3,own)" : style === 2 ? "(1.-smoothstep(0.,px,max(abs(wp.x)-wh.x-.12,abs(wp.y-wh.y-.11)-.11)))" : "0."};
    float drip=${style === 3 || style === 6 ? "0." : "(1.-smoothstep(wh.x,wh.x+.16,abs(wp.x)))*step(wp.y,-wh.y-.1)*exp((wp.y+wh.y)*1.5)"};
    diffuseColor.rgb*=1.-drip*(.2+.5*hdNoise(vec2(hM.x*11.,high*.8)));
    float lip=(1.-smoothstep(0.,px,abs(wp.x)-wh.x-.1))*step(wp.y,-wh.y-.11)*exp((wp.y+wh.y+.11)*14.); diffuseColor.rgb*=1.-.5*lip;
    float moulding=max(sill,sur); diffuseColor.rgb=mix(diffuseColor.rgb,${style === 2 ? "vec3(.47,.44,.4)" : style === 4 ? "vec3(.4,.39,.37)" : "mix(vec3(.7,.68,.64),hdBase*hTint,.4)"}*mix(vec3(1.),s.c,.5),moulding);
    if(sill>.0) hNorm=normalize(mix(hNorm,hN+hB*.55*smoothstep(-.06,.0,wp.y+wh.y+.05),sill));
  }
  zone=1.-smoothstep(-px*.5,px*.5,open);
  if(zone>.001){
    vec3 V=normalize(vWP-cameraPosition), vt=vec3(dot(V,hT),dot(V,hB),max(dot(V,-hN),.12));
    ${/* metres the glass sits behind the wall */ ""}float D=${["-.0+.16", ".2", ".22", ".05", ".34", ".12", ".14", ".14", ".09"][style]};
    // parallax fades once the reveal is smaller than a pixel
    D*=1.-smoothstep(.12,.45,px);
    vec2 q=wp+vt.xy/vt.z*D; float in2=max(abs(q.x)-wh.x,abs(q.y)-wh.y);
    vec3 Lw=inverseTransformDirection(directionalLights[0].direction,viewMatrix), lt=vec3(dot(Lw,hT),dot(Lw,hB),dot(Lw,hN));
    vec2 sq=q+lt.xy/max(lt.z,.05)*D; float shaded=smoothstep(-.02,.03+px,max(abs(sq.x)-wh.x,abs(sq.y)-wh.y));
    float reveal=smoothstep(-px*.3,px*.3,in2);
    // joinery
    float fw=${["1.*.065", ".06", ".07", ".035", ".05", ".05", ".055", ".06", ".075"][style]};
    float fr=smoothstep(-fw-px,-fw,in2);
    ${style === 6 ? `
      float bays=abs(q.x)-.03; fr=max(fr,1.-smoothstep(0.,px,abs(abs(q.x)-wh.x*.33)-.028)); fr=max(fr,1.-smoothstep(0.,px,abs(q.y-wh.y*.52)-.03));
      float kick=1.-smoothstep(0.,px,q.y+wh.y-.32);` : style === 3 ? `
      fr=max(fr,1.-smoothstep(0.,px,abs(abs(q.x)-wh.x*.34)-.02)); fr=max(fr,1.-smoothstep(0.,px,abs(q.y+wh.y*.42)-.022)); float kick=0.;
      float spand=1.-smoothstep(0.,px,q.y+wh.y*.42);` : style === 4 ? `
      fr=max(fr,1.-smoothstep(0.,px,abs(abs(q.x)-wh.x*.5)-.022)); fr=max(fr,1.-smoothstep(0.,px,abs(q.x)-.022)); float kick=0.;` : style === 1 ? `
      fr=max(fr,1.-smoothstep(0.,px,abs(abs(q.x)-wh.x*.33)-.02)); fr=max(fr,(1.-smoothstep(0.,px,abs(abs(q.y)-wh.y*.34)-.016))); float kick=0.;` : `
      fr=max(fr,1.-smoothstep(0.,px,abs(q.y-.02)-.032)); ${style === 0 || style === 7 ? "fr=max(fr,(1.-smoothstep(0.,px,abs(q.x)-.022))*step(own,.62));" : "fr=max(fr,(1.-smoothstep(0.,px,abs(q.x)-.014))*step(-.02,q.y));"} float kick=0.;`}
    fr*=min(1.,.06/px+.25);
    vec3 side=hdBase*hTint*.8; vec3 solidC=mix(trim,side,reveal);
    ${style === 6 ? "solidC=mix(solidC,mix(vec3(.1,.11,.12),hdBase*hTint*.5,step(.4,own)),kick); fr=max(fr,kick);" : ""}
    float solid=max(fr,reveal);
    if(!pane){ solid=1.; float board=fract(q.y*4.5); solidC=vec3(.26,.18,.1)*(.75+.4*hdHash(vec2(floor(q.y*4.5),key)))*(1.-.6*smoothstep(.92,.98,board)); }
    diffuseColor.rgb=mix(diffuseColor.rgb,solidC*(1.-.62*shaded*clamp(lt.z*4.,0.,1.)),zone);
    hAO=mix(hAO,mix(.55,.9,smoothstep(0.,.35,min(wh.x-abs(q.x),wh.y-q.y))),zone);
    hRough=mix(hRough,mix(.45,.85,reveal),zone); hNorm=normalize(mix(hNorm,hN,zone*.85));
    glass=zone*(1.-solid);
    if(glass>.002){
      float dist=distance(vWP,cameraPosition), nearPane=1.-smoothstep(.65*uRoomsOn,uRoomsOn,dist);
      float warmth=fract(key*17.3), light=step(${style === 6 ? ".25" : style === 3 ? ".55" : ".66"},key);
      vec3 lamp=mix(vec3(.55,.74,.95),vec3(1.,.63,.3),smoothstep(.1,.42,warmth));
      room=vec3(.028,.032,.036)*(.6+.8*warmth)+lamp*light*(coastNight*(.3+.45*warmth)+.02);
      if(nearPane>0.){
        vec3 rm;
        ${style === 6 || style === 7 ? "if(vBld>.5 && shopRoom(vWP,rm)) { rm*=rm*(.42+.75*coastNight); } else" : ""}
        rm=interiorRoom(vMapUv,vWP,hN,light,key)*(.2+.8*coastNight);
        room=mix(room,rm,nearPane);
      }
      ${style === 6 ? "" : `
      float drop=step(.42,fract(key*7.1))*fract(key*31.7)*1.5*wh.y; float bl=smoothstep(0.,px,q.y-wh.y+drop);
      vec3 cloth=mix(vec3(.62,.58,.5),mix(vec3(.4,.45,.48),vec3(.55,.36,.27),step(.8,fract(key*13.))),step(.6,fract(key*3.3)));
      cloth*=.82+.18*mix(smoothstep(.2,.5,abs(fract(q.y*18.)-.5)*2.),.6,smoothstep(.01,.04,px));
      vec3 clothLit=cloth*(coastLight*.24*max(lt.z,0.)*(1.-shaded)+coastHorizon*.2)+cloth*lamp*light*coastNight*.55;
      room=mix(room,clothLit,bl*.92);
      float cur=step(.6,fract(key*5.7))*smoothstep(.0,px,abs(q.x)-wh.x*(.45+.4*fract(key*23.)));
      float fold=.7+.3*sin(q.x*38.+key*9.); room=mix(room,clothLit*fold,cur*.9*(1.-bl));`}
      ${style === 3 ? "room=mix(room,vec3(.02,.026,.032),spand); " : ""}
      // past a few pixels a window, every pane tends to the same quiet average, or it sparkles
      float far=smoothstep(.16,.6,px);
      room=mix(room,vec3(.05,.052,.055)+vec3(.62,.47,.31)*coastNight*${style === 6 ? ".5" : style === 3 ? ".22" : ".17"}*(.35+1.3*step(.6,key)*(1.-far*.6)),far*.85);
      // old panes never sit quite flat
      vec3 wob=hN+(hT*(hdHash(cell+3.1)-.5)+hB*(hdHash(cell+9.4)-.5))*${style === 3 ? ".007" : ".035"}*(1.-far);
      vec3 ray=reflect(V,normalize(wob));
      float bld=floor(vBld+.5);
      // by day the pane is mostly sky; edge on it already was
      float gz=1.-abs(dot(ray,hN)); sheen=windowLight(ray,vWP,hN,bld,warmth)*mix(${style === 3 ? "3.4" : style === 6 ? "1.5" : "2.9"},1.25,gz*gz)*(1.-.25*shaded);
      room*=1.-.3*(1.-coastNight);
      ${style === 3 ? "room*=.75;" : ""}
      diffuseColor.rgb*=1.-glass; hRough=mix(hRough,.12,glass);
    }
  }
  ${WET}`;

let rooms = "";
/* roomGLSL: the interior ray boxes build.js already owns, passed in to avoid a cycle. */
export function setRooms(glsl) { rooms = glsl; }

export function cityMaterial(key, tile, { skyline, roomsOn, roomData }) {
  const spec = KIT[key];
  if (!spec) return null;
  const facadeKind = spec.style !== undefined, two = DOUBLE.includes(key);
  const m = new THREE.MeshStandardMaterial({ map: tile.map, vertexColors: true, side: two ? THREE.DoubleSide : THREE.FrontSide });
  m.defines = { ...m.defines, HD_TWO: String(two), ...(facadeKind ? { HD_BLD: 1 } : {}) };
  m.onBeforeCompile = (sh) => {
    layerUniforms(sh, spec); Object.assign(sh.uniforms, daylight);
    if (facadeKind) {
      Object.assign(sh.uniforms, skyline.uniforms);
      sh.uniforms.uWin = { value: tile.win }; sh.uniforms.uCells = { value: new THREE.Vector2(...tile.cells) };
      sh.uniforms.uRoom = { value: new THREE.Vector3(...tile.room) }; sh.uniforms.uRect = { value: new THREE.Vector4(...spec.win) };
      sh.uniforms.uRoomsOn = roomsOn; sh.uniforms.uRooms = roomData;
      patch(sh, {
        pars: FACADE_PARS + probe + skylineGLSL + rooms, albedo: facade(spec.style),
        close: "outgoingLight=mix(outgoingLight,room+sheen,glass);"
      });
      // the facade reads the sun, so its colour block has to follow the light declarations
      sh.fragmentShader = sh.fragmentShader.replace("#include <lights_pars_begin>", "").replace("uniform vec3 hdBase, hdMean;", "#include <lights_pars_begin>\nuniform vec3 hdBase, hdMean;");
    } else patch(sh, plain(key));
  };
  m.customProgramCacheKey = () => "hd-" + (facadeKind ? "f" + spec.style : key);
  return m;
}

/* ---- streets, ground and beach ---- */
const PUDDLE = `
  float puddle=streetPuddle(vWP.xz,coastRain)*step(.9,hN.y), damp=smoothstep(.04,.75,coastRain);
  diffuseColor.rgb*=1.-.45*damp-.2*puddle; hRough=mix(mix(hRough,.38,damp),.035,puddle);
  hNorm=normalize(mix(hNorm,hN,max(puddle,damp*.45))); hAlpha=1.-puddle;`;

const STREET = {
  road: { layer: "asphalt", base: C("#5a5a5b"), bump: .9, albedo: `
    float lane=vMapUv.x*3., kind=clamp(floor(lane),0.,2.), x=(lane-kind)*256., along=vMapUv.y*8.;
    float ax=clamp(fwidth(vMapUv.x)*768.,.05,12.);
    Surf s=surf(hM,hdL.x,hdL.y,hdMean); vec4 old=texture(hdA,vec3(hM/6.5,LWORN)); vec4 oldN=texture(hdNR,vec3(hM/6.5,LWORN));
    float age=smoothstep(.35,.7,hdNoise(hM*.045+3.)); vec3 worn=old.rgb/MWORN;
    // the stones in the tar, one scale down, fading out before they'd shimmer
    float near=1.-smoothstep(3.,16.,length(vViewPosition)); vec4 chip=texture(hdA,vec3(hM/(hdL.y*.37)+.17,hdL.x)); vec2 chipN=texture(hdNR,vec3(hM/(hdL.y*.37)+.17,hdL.x)).rg*2.-1.;
    vec3 grain=pow(max(s.c,vec3(.02)),vec3(1.35))*mix(vec3(1.),pow(max(chip.rgb/hdMean,vec3(.02)),vec3(1.1)),.7*near);
    diffuseColor.rgb=hdBase*mix(grain,mix(grain,worn*mix(vec3(1.),chip.rgb/hdMean,.5*near),.7),age);
    vec2 bump=mix(s.n,oldN.rg*2.-1.,age*.5)*1.25+chipN*.7*near; hRough=mix(s.r+.12,oldN.b,age*.6); hAO=mix(1.,s.ao,.6);
    // tyres polish two tracks a lane and drip between them
    float track=0.; for(int i=0;i<4;i++){ float c=i==0?.17:i==1?.34:i==2?.66:.83; float d=(x/256.-c)/.045; track+=exp(-d*d); }
    float drip=exp(-pow((x/256.-.255)/.03,2.))+exp(-pow((x/256.-.745)/.03,2.));
    diffuseColor.rgb*=1.-.16*track*(.6+.6*hdNoise(vec2(x*.02,along*.12)))-.24*drip*hdNoise(vec2(x*.1,along*.45));
    hRough-=.1*track;
    float gutter=smoothstep(.1,.0,min(x,256.-x)/256.); diffuseColor.rgb*=1.-.35*gutter*(.5+hdNoise(hM*1.7));
    // repairs: squared-off patches of newer tar with a sealed edge
    vec2 pc=vec2(floor(along/9.),kind), po=vec2(hdHash(pc+1.3),hdHash(pc+7.7)); vec2 pd=abs(vec2(x/256.,fract(along/9.))-vec2(.2+.6*po.x,.5))-vec2(.07+.08*po.y,.09+.16*po.x);
    float pe=max(pd.x*10.,pd.y*9.)+.22*(hdNoise(hM*1.4)-.5)+.1*(hdNoise(hM*6.)-.5), patchy=step(.62,hdHash(pc+4.1))*smoothstep(ax*.05+.02,0.,pe);
    diffuseColor.rgb=mix(diffuseColor.rgb,hdBase*grain*(.72+.16*hdNoise(hM*.8)),patchy*.85); diffuseColor.rgb*=1.-.22*step(.62,hdHash(pc+4.1))*smoothstep(.09+ax*.05,0.,abs(pe+.1*(hdNoise(hM*2.3)-.5)));
    // paint sits on the aggregate and wears off the high stones first
    #define LINE(c,w) (1.-smoothstep(w-ax*.5,w+ax*.5,abs(x-(c))))
    float white=0., yellow=0.;
    if(kind<1.5) white=max(LINE(10.5,1.7),LINE(245.5,1.7));
    if(kind>.5&&kind<1.5) white=max(white,LINE(128.,2.)*step(fract(along/8.),.38));
    if(kind<.5) yellow=max(LINE(123.5,1.7),LINE(132.5,1.7));
    float wear=smoothstep(.18,.62,s.h*.55+hdNoise(hM*1.9)*.38+hdNoise(hM*.21)*.3-.12*track);
    float paint=max(white,yellow)*mix(.25,1.,wear)*min(1.,3.6/ax);
    diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(.62,.61,.57),vec3(.62,.36,.055),step(white,yellow-.001))*mix(.75,1.05,s.c.g*.6),paint);
    hRough=mix(hRough,.55,paint); bump*=1.-.55*paint;
    hNorm=normalize(hN+(hT*bump.x+hB*bump.y)*hdL.z);` + PUDDLE },
  junction: { layer: "asphalt", base: C("#5a5a5b"), bump: .9, albedo: `
    Surf s=surf(hM,hdL.x,hdL.y,hdMean); vec4 old=texture(hdA,vec3(hM/6.5,LWORN)); vec4 oldN=texture(hdNR,vec3(hM/6.5,LWORN));
    float age=smoothstep(.35,.7,hdNoise(hM*.045+3.)); diffuseColor.rgb=hdBase*mix(s.c,mix(s.c,old.rgb/MWORN,.75),age);
    float oil=hdNoise(hM*.5)*hdNoise(hM*1.9+5.); diffuseColor.rgb*=1.-.45*smoothstep(.25,.6,oil);
    vec2 bump=mix(s.n,oldN.rg*2.-1.,age*.6); hRough=mix(s.r+.1,oldN.b,age*.6); hNorm=normalize(hN+(hT*bump.x+hB*bump.y)*hdL.z);` + PUDDLE },
  lot: { layer: "asphalt", base: C("#ffffff"), bump: .8, albedo: `
    Surf s=surf(hM,hdL.x,hdL.y,hdMean); diffuseColor.rgb=hTint*s.c*mix(.8,1.1,hdNoise(hM*.2));
    float paint=step(.4,max(hTint.r,hTint.g)); float oil=hdNoise(hM*.6)*hdNoise(hM*2.1+5.);
    diffuseColor.rgb*=1.-(1.-paint)*.5*smoothstep(.25,.6,oil); diffuseColor.rgb=mix(diffuseColor.rgb,hdBase*vec3(.09),paint*(1.-smoothstep(.2,.55,s.h*.5+hdNoise(hM*2.3)*.5)));
    hRough=s.r+.1; hNorm=normalize(hN+(hT*s.n.x+hB*s.n.y)*hdL.z);` + PUDDLE },
  walk: { layer: "walk", base: C("#a8a399"), bump: 1, albedo: `
    Surf s=surf(hM,hdL.x,hdL.y,hdMean);
    diffuseColor.rgb=hdBase*hTint*mix(vec3(1.),s.c,.9);
    if(hN.y>.5){
      vec2 g=vMapUv*2., gf=fract(g), gd=min(gf,1.-gf)*1.5; float ap=max(length(dFdx(g)),length(dFdy(g)))*1.1;
      float jt=1.-smoothstep(.009,.009+ap,min(gd.x,gd.y)); float slabT=hdHash(floor(g)+.5);
      diffuseColor.rgb*=.86+.22*slabT; diffuseColor.rgb*=1.-.62*jt*min(1.,.02/ap);
      float edge=1.-smoothstep(.0,.05,min(gd.x,gd.y)); hAO=1.-.25*edge;
      float gum=smoothstep(.8,.83,hdNoise(hM*7.3))*step(.55,hdNoise(hM*.9)); diffuseColor.rgb*=1.-.35*gum;
      float stain=smoothstep(.55,.85,hdNoise(hM*.42+8.)); diffuseColor.rgb*=1.-.3*stain*vec3(.8,.95,1.1);
    } else { diffuseColor.rgb*=.8; }
    hRough=s.r; hNorm=normalize(hN+(hT*s.n.x+hB*s.n.y)*hdL.z);` + PUDDLE.replace("streetPuddle(vWP.xz,coastRain)", ".55*streetPuddle(vWP.xz+40.,coastRain)") },
  soil: { layer: "grass", base: C("#ffffff"), bump: 1, albedo: `
    vec3 tone=texture2D(map,vMapUv).rgb; float green=smoothstep(-.01,.05,tone.g-tone.r);
    float edge=hdNoise(hM*1.3)*.7+hdNoise(hM*4.)*.3; green=smoothstep(.3,.7,green*.75+edge*.45-.1);
    Surf g=surf(hM,hdL.x,hdL.y,hdMean), d=surf(hM,LGRAVEL,1.6,MGRAVEL);
    vec3 turf=mix(tone,vec3(.085,.14,.04),.62)*mix(.7,1.25,hdNoise(hM*.3)); turf=mix(turf,vec3(.21,.18,.085),.55*smoothstep(.5,.85,hdNoise(hM*.17+20.)));
    vec2 yuv=(vWP.xz+(vec2(hdNoise(hM*.9),hdNoise(hM*.9+7.))-.5)*.5-yardAt.xy)*yardAt.zw; vec3 yard=texture2D(yardMap,yuv).rgb; float ragged=hdNoise(hM*2.1)*.6+hdNoise(hM*7.)*.4;
    // rough grass: thin where it's dry, gone where it's trodden
    float rough=smoothstep(.36,.62,yard.b*(.3+.9*hdNoise(hM*.21+4.))+(ragged-.5)*.55)*(1.-green); vec3 scrub=mix(vec3(.17,.15,.075),vec3(.1,.135,.045),smoothstep(.3,.75,hdNoise(hM*.13+9.)))*mix(.75,1.2,hdNoise(hM*.8));
    diffuseColor.rgb=mix(mix(tone*vec3(.66,.6,.52)*d.c,scrub*g.c,rough),turf*g.c,green); green=max(green,rough);
    hNorm=normalize(hN+hT*mix(d.n.x,g.n.x,green)+hB*mix(d.n.y,g.n.y,green)); hRough=mix(d.r,.92,green); hAO=mix(d.ao,g.ao,green);
    // poured concrete in three metre bays, stained along the joints; weeds at its edge
    float slab=smoothstep(.42,.5,yard.r+(ragged-.5)*.16), tar=smoothstep(.42,.5,yard.g+(ragged-.5)*.1);
    if(slab>.001){ Surf c=surf(hM,LSLAB,3.2,MSLAB); vec2 q=hM/3.,qf=min(fract(q),1.-fract(q))*3.; float aa=max(length(fwidth(hM)),.004), jt=(1.-smoothstep(.012,.012+aa,min(qf.x,qf.y)))*min(1.,.03/aa);
      vec3 cc=vec3(.4,.385,.355)*c.c*(.84+.2*hdHash(floor(q)+.5))*(1.-.28*smoothstep(.45,.85,hdNoise(hM*.45+2.)))*(1.-.65*jt); cc*=1.-.35*smoothstep(.55,.8,hdNoise(hM*1.1+31.))*hdNoise(hM*.2);
      float crack=smoothstep(.035,.0,abs(hdNoise(hM*.33+40.)-.5))*step(.55,hdNoise(hM*.07+3.)); cc*=1.-.45*crack;
      diffuseColor.rgb=mix(diffuseColor.rgb,cc,slab); hNorm=normalize(mix(hNorm,hN+(hT*c.n.x+hB*c.n.y)*.7,slab)); hRough=mix(hRough,c.r,slab); hAO=mix(hAO,1.-.3*jt,slab); }
    if(tar>.001){ vec4 o=texture(hdA,vec3(hM/6.5,LWORN)), on=texture(hdNR,vec3(hM/6.5,LWORN)); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.095,.096,.1)*o.rgb/MWORN*mix(.8,1.15,hdNoise(hM*.4)),tar); vec2 b=on.rg*2.-1.; hNorm=normalize(mix(hNorm,hN+hT*b.x+hB*b.y,tar)); hRough=mix(hRough,on.b,tar); hAO=mix(hAO,1.,tar); }` + PUDDLE.replace("streetPuddle(vWP.xz,coastRain)", ".35*streetPuddle(vWP.xz+90.,coastRain)") },
  // trunks turn with their instance, so they map by their own height and angle
  bark: { layer: "bark", base: C("#7d6a56"), bump: 1.1, albedo: `
    Surf s=surf1(hM,hdL.x,hdL.y,hdMean); diffuseColor.rgb=hdBase*s.c*mix(.75,1.1,hdNoise(hM*1.7)); hNorm=normalize(hN+(hT*s.n.x+hB*s.n.y)*hdL.z); hRough=.95; hAO=s.ao;` },
  sand: { layer: "sand", base: C("#cbc2b0"), bump: 1, albedo: `
    Surf s=surf(hM,hdL.x,hdL.y,hdMean); float wet=1.-smoothstep(-.6,-.47,vWP.y+.04*(hdNoise(hM*.3)-.5));
    float dune=hdNoise(hM*.35)*.7+hdNoise(hM*1.4)*.3; diffuseColor.rgb=hdBase*mix(vec3(dot(s.c,vec3(.333))),s.c,.55)*mix(.9,1.06,dune); diffuseColor.rgb*=1.+.35*(hdNoise(hM*95.)-.5)*(1.-smoothstep(3.,14.,length(vViewPosition)));
    // wind ripples up the beach, trodden hollows everywhere people walk
    float e=.06; vec2 q=hM*vec2(.55,1.); float f0=sin((q.y*5.+hdNoise(q*.8)*7.)); float h1=hdNoise(hM*2.7), hx=hdNoise((hM+vec2(e,0.))*2.7), hy=hdNoise((hM+vec2(0.,e))*2.7);
    vec2 slope=vec2(h1-hx,h1-hy)/e*.16+vec2(.1,.35)*.22*cos(q.y*5.+hdNoise(q*.8)*7.)*smoothstep(.45,.7,hdNoise(hM*.11));
    float flatten=1.-wet; // footprints: heel and sole, wandering the way the crowd does, thickest near the boardwalk's stairs
    float fn=1.-smoothstep(10.,26.,length(vViewPosition)), crowd=smoothstep(.32,.62,hdNoise(hM*.09+11.))*(1.-smoothstep(.0,.25,wet)*.6);
    if(fn*crowd>.01) for(int k=0;k<2;k++){ vec2 way=floor(hM/11.+float(k)*.5); float ang=hdHash(way+float(k)*17.)*6.283, ca=cos(ang), sa=sin(ang); mat2 M=mat2(ca,sa,-sa,ca); vec2 u=M*(hM-way*11.)/vec2(.62,.74)+float(k)*3.7, id=floor(u), f=(fract(u)-.5)*vec2(.62,.74);
      float rnd=hdHash(id+float(k)*31.); if(rnd<crowd*.55){ f+=vec2(hdHash(id+5.)-.5,hdHash(id+9.)-.5)*vec2(.2,.24); vec2 a=(f-vec2(0.,.05))/vec2(.052,.092), b=(f+vec2(0.,.085))/vec2(.04,.048); float da=dot(a,a), db=dot(b,b), dd=min(da,db); vec2 gr=da<db?a:b;
        float rim=smoothstep(.35,1.,dd)*(1.-smoothstep(1.,2.1,dd)); slope+=(gr*M)*rim*.9*fn; diffuseColor.rgb*=1.-.3*(1.-smoothstep(.5,1.2,dd))*fn; } }
    hNorm=normalize(hN+hT*(s.n.x+slope.x)*flatten+hB*(s.n.y-slope.y)*flatten);
    // the wrack line: weed and shell the last high tide left
    float line=exp(-pow((vWP.y+.33+.05*(hdNoise(hM*.12)-.5))/.011,2.)), weed=line*smoothstep(.58,.68,hdNoise(hM*vec2(4.,11.))*.45+hdNoise(hM*vec2(23.,41.))*.4+hdNoise(hM*.7)*.15); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.055,.045,.025),weed*.7); hRough=.9;
    diffuseColor.rgb*=1.-.5*wet; hRough=mix(.95,.16,smoothstep(.2,.95,wet)); hAO=mix(1.,s.ao,.6);
    float damp=smoothstep(.04,.75,coastRain); diffuseColor.rgb*=1.-.4*damp;` }
};

export function streetMaterial(kind, opts = {}) {
  const spec = STREET[kind], m = new THREE.MeshStandardMaterial(opts), w = GFX.layers.worn, gr = GFX.layers.gravel, sl = GFX.layers.concrete;
  m.defines = { ...m.defines, HD_TWO: String(opts.side === THREE.DoubleSide), LWORN: w.i.toFixed(1), MWORN: `vec3(${w.mean})`, LGRAVEL: gr.i.toFixed(1), MGRAVEL: `vec3(${gr.mean})`, LSLAB: sl.i.toFixed(1), MSLAB: `vec3(${sl.mean})` };
  m.onBeforeCompile = (sh) => {
    layerUniforms(sh, spec); Object.assign(sh.uniforms, daylight, opts.userData?.yard);
    patch(sh, { pars: probe + puddleGLSL + (kind === "soil" ? "uniform sampler2D yardMap; uniform vec4 yardAt;\n" : ""), albedo: spec.albedo });
  };
  m.customProgramCacheKey = () => "hd-street-" + kind;
  m.name = "street-" + kind;
  return m;
}

/* Still water in pools and fountains: ripples crossing, depth tint, the sky on top. */
export function waterMaterial(time) {
  const m = new THREE.MeshStandardMaterial({ color: 0x2f7f86, roughness: .05, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.wT = time;
    sh.vertexShader = "varying vec3 wP;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nwP=(modelMatrix*vec4(transformed,1.)).xyz;");
    sh.fragmentShader = `varying vec3 wP; uniform vec2 wT;
      float wv(vec2 p,float t){return sin(p.x*2.1+t*1.7+sin(p.y*1.6-t))*.5+sin(p.y*3.7-t*2.1+sin(p.x*2.9+t*.8))*.3+sin((p.x+p.y)*7.3+t*3.3)*.12;}
      ` + sh.fragmentShader.replace("#include <normal_fragment_maps>", `
      { vec2 e=vec2(.03,0.); float t=wT.x,h=wv(wP.xz*1.6,t); vec3 g=vec3(h-wv((wP.xz+e.xy)*1.6,t),1.,h-wv((wP.xz+e.yx)*1.6,t)); g.xz*=.75; normal=normalize((viewMatrix*vec4(normalize(g),0.)).xyz); }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
      { float t=wT.x; vec2 q=wP.xz*1.9; float ca=pow(1.-abs(sin(q.x+sin(q.y*1.3+t)+t*.6)*sin(q.y*1.1+sin(q.x*1.5-t*.8))),5.);
        vec2 tile=abs(fract(wP.xz/.3)-.5); float grout=smoothstep(.44,.48,max(tile.x,tile.y));
        diffuseColor.rgb*=mix(1.,.72,grout*.7)*(.8+.75*ca); }`);
  };
  m.customProgramCacheKey = () => "hd-water"; return m;
}
export function glassPane() { return new THREE.MeshStandardMaterial({ color: 0x1b2a30, roughness: .04, vertexColors: true, envMapIntensity: 1.1 }); }
