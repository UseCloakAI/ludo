import * as THREE from "three";
import { seeded } from "../../lge/runtime.js?v=dev";

// Offline-friendly material painters. Texture randomness must never change the
// street layout, building roster, saved door IDs or parking assignments.
function sheet(w,h) {
  const c=document.createElement("canvas");
  c.width=w; c.height=h;
  return c.getContext("2d");
}

function tooth(g, amount, seed) {
  const {width:w,height:h}=g.canvas, pixels=g.getImageData(0,0,w,h), d=pixels.data;
  const rand=seeded(seed);
  for (let i=0; i<d.length; i+=4) {
    const n=(rand()+rand()-1)*amount;
    d[i]+=n; d[i+1]+=n; d[i+2]+=n;
  }
  g.putImageData(pixels,0,0);
  return g.canvas;
}

// One shared worn paint tile. The gaps expose the asphalt underneath
// instead of baking in a road color that would be wrong under rain.
export function crossingPaint() {
  const g=sheet(128,512), r=seeded(463), pixels=g.createImageData(128,512);
  const data=pixels.data;
  let left=1, right=1;
  for (let y=0; y<512; y++) {
    left=.87*left+1.1*r()-.32;
    right=.87*right+1.1*r()-.32;
    const wear=12*Math.sin(y*.028)+6*Math.cos(y*.013);
    for (let x=0; x<128; x++) {
      const i=(y*128+x)*4;
      const edge=Math.min(x-left,127-x-right,y,511-y);
      const grain=r()+r()-1;
      const shade=195+grain*40-wear-Math.max(0,4-edge)*6;
      data[i]=shade; data[i+1]=shade-6; data[i+2]=shade-19;
      data[i+3]=edge<r()*1.4 || grain<-.88+Math.max(0,5-edge)*.08 ? 0 : 255;
    }
  }
  g.putImageData(pixels,0,0);
  g.globalCompositeOperation="destination-out";
  for(let i=0;i<135;i++) {
    const x=128*r(), y=512*r();
    for(let j=0;j<9;j++) g.fillRect(x+r()*3,y+r()*8,1+r()*2,r()*3);
  }
  const map=new THREE.CanvasTexture(g.canvas);
  map.colorSpace=THREE.SRGBColorSpace;
  map.userData.paving=true;
  return map;
}

function asphalt(g,w,h,rand) {
  // Aggregate, old tar repairs and edges darkened by wheel traffic.
  for(let k=0;k<180;k++) {
    const x=w*rand(), y=h*rand(), radius=6+rand()*48;
    const spot=g.createRadialGradient(x,y,0,x,y,radius);
    spot.addColorStop(0,k%2 ? "#96877818" : "#16161a1c");
    spot.addColorStop(1,"#413c3800");
    g.fillStyle=spot; g.fillRect(x-radius,y-radius,radius*2,radius*2);
  }
  for(let k=0;k<w*8;k++) {
    g.fillStyle=k%3 ? "#231f1b27" : "#d5cfba20";
    g.fillRect(w*rand(),h*rand(),.7+1.1*rand(),.5+rand());
  }
  for(let i=0;i<w/128;i++) {
    let x=rand()*w, y=rand()*h;
    g.beginPath(); g.moveTo(x,y);
    for(let k=0;k<18;k++) g.lineTo(x+=rand()*7-2.6,y+=rand()*6-1.6);
    g.lineWidth=1.8; g.strokeStyle="#99988822"; g.stroke();
    g.lineWidth=.85; g.strokeStyle="#100f146e"; g.stroke();
  }
}

export function streetTile(kind) {
  const road=kind==="road", walk=kind==="walk", sand=kind==="sand";
  const w=road ? 768 : 256, h=256, g=sheet(w,h), rand=seeded(302);
  g.fillStyle=walk ? "#b5afa2" : sand ? "#deca9f" : "#49494a";
  g.fillRect(0,0,w,h);
  for (let i=0;i<w*1.6;i++) {
    const x=rand()*w,y=rand()*h;
    g.fillStyle=rand()<.5 ? "#211d160a" : "#f6f5df0b";
    g.fillRect(x,y,rand()*22,rand()*7);
  }
  if (road) for (let i=0;i<3;i++) {
    g.save(); g.translate(256*i,0);
    const stain=g.createLinearGradient(0,0,256,0);
    for (const u of [0,.12,.17,.26,.34,.4,.48,.52,.6,.66,.74,.83,.88,1]) {
      stain.addColorStop(u,[0,1].includes(u) ? "#201a1660" :
        [.17,.34,.66,.83].includes(u) ? "#15141738" : "#413f4200");
    }
    g.fillStyle=stain; g.fillRect(0,0,256,256);
    g.fillStyle="#e3dac3";
    if (i!==2) { g.fillRect(9,0,3,256); g.fillRect(244,0,3,256); }
    if (i===1) g.fillRect(126,0,4,97);
    if (i===0) {
      g.fillStyle="#df9f35"; g.fillRect(122,0,3,256); g.fillRect(131,0,3,256);
      g.fillStyle="#fff2b0"; g.fillRect(127,8,2,4);
    }
    for (let j=0;j<340;j++) {
      g.fillStyle="#3b383645";
      g.fillRect(rand()*256,rand()*256,rand()*3,1+rand()*4);
    }
    g.strokeStyle="#18191a66"; g.lineWidth=1.1; g.beginPath();
    let x=42+rand()*120, y=rand()*150;
    g.moveTo(x,y);
    for(let j=0;j<16;j++) g.lineTo(x+=rand()*8-2,y+=rand()*10-2);
    g.stroke(); g.restore();
  }
  if (walk) {
    for (let i=0;i<4;i++) {
      g.strokeStyle="#655f5555"; g.lineWidth=2;
      g.strokeRect((i%2)*128+1,(i>>1)*128+1,126,126);
      g.strokeStyle="#fff3dd77"; g.lineWidth=1;
      g.strokeRect((i%2)*128+3,(i>>1)*128+3,122,122);
    }
  }
  if (sand) {
    for (let i=0;i<210;i++) {
      const x=rand()*256, y=rand()*256;
      g.fillStyle="#7758374d"; g.fillRect(x,y,2,1);
      g.fillStyle="#fff5d490"; g.fillRect(x,y-1,2,1);
    }
  }
  if (road || kind==="junction") asphalt(g,w,h,seeded(715));
  const t=new THREE.CanvasTexture(tooth(g,sand?20:walk?17:23,19));
  t.wrapS=t.wrapT=THREE.RepeatWrapping;
  t.userData.paving=true;
  t.colorSpace=THREE.SRGBColorSpace;
  return t;
}

function masonry(g,kind) {
  const r=seeded(187), {width,height}=g.canvas;
  // Running bond. Each course wraps at the tile boundary. Layers stay
  // translucent so the original salt stains and painted trim show through.
  for(let y=0;y<height;y+=3) {
    g.fillStyle="#2c221c50"; g.fillRect(0,y,width,.8);
    g.fillStyle="#f3e2c334"; g.fillRect(0,y+.8,width,.5);
    const start=y%6===0 ? 0 : -4;
    for(let x=start;x<width;x+=8) {
      const tone=r();
      g.fillStyle=tone<.25 ? "#3b2e281f" : tone<.6 ? "#debc9522" :
        kind==="brick" ? "#8e422b28" : "#82715d19";
      g.fillRect(x,y+.8,8,2.2);
      g.fillStyle="#372c2759"; g.fillRect(x,y,.6,3);
    }
  }
}

// Paint each reveal, glazing bar and blind at the same coordinates in the
// albedo, emission and interior mask. This keeps the trim opaque at night.
export function glaze(tile,kind) {
  const base=tile.map.image, mask=tile.win.image, glow=tile.emissiveMap.image;
  const w=base.width, h=base.height, scale=4;
  const enlarge=src=>{
    const g=sheet(w*scale,h*scale);
    g.drawImage(src,0,0,g.canvas.width,g.canvas.height);
    return g;
  };
  const g=enlarge(base), light=enlarge(glow), cut=enlarge(mask);
  const maskData=mask.getContext("2d").getImageData(0,0,w,h).data;
  const panes=tile.cells, rand=seeded(kind.length*17);
  const office=kind.startsWith("office") || kind==="shop";
  const brick=kind==="brick" || kind==="tenement";
  if(brick) masonry(g,kind);
  for(let row=0;row<panes[1];row++) for(let bay=0;bay<panes[0];bay++) {
    let x0=w,y0=h,x1=-1,y1=-1;
    for(let y=row*h/panes[1];y<(row+1)*h/panes[1];y++)
      for(let x=bay*w/panes[0];x<(bay+1)*w/panes[0];x++) if(maskData[4*(y*w+x)]>128) {
        x0=Math.min(x0,x); x1=Math.max(x1,x); y0=Math.min(y0,y); y1=Math.max(y1,y);
      }
    if(x1<x0) continue;
    const x=x0*scale,y=y0*scale,a=(x1+1-x0)*scale,b=(y1+1-y0)*scale;
    const shade=g.createLinearGradient(0,y+b,0,y+b+10);
    shade.addColorStop(0,"#26222190"); shade.addColorStop(1,"#26222100");
    g.fillStyle=shade; g.fillRect(x-3,y+b,a+6,10);
    if (brick || kind==="stucco" || kind==="deco") {
      // Cast stone head and a projecting sill with a dark drip edge.
      g.fillStyle="#3e352f"; g.fillRect(x-5,y-7,a+10,b+13);
      g.fillStyle=brick ? "#b8ada0" : "#d9d5cb";
      g.fillRect(x-5,y-7,a+10,4); g.fillRect(x-6,y+b+1,a+12,4);
      g.fillStyle="#f8ecda"; g.fillRect(x-6,y+b+1,a+12,1);
      g.fillStyle="#3c342fc9"; g.fillRect(x-5,y+b+5,a+10,2);
      g.fillStyle="#6a6359"; g.fillRect(x-5,y-3,3,b+4);
    }
    g.fillStyle="#27292e"; g.fillRect(x-2,y-3,a+4,b+4);
    const glass=g.createLinearGradient(x,y,x+a*.22,y+b);
    glass.addColorStop(0,"#283644"); glass.addColorStop(.42,"#668696");
    glass.addColorStop(1,"#263543");
    g.fillStyle=glass; g.fillRect(x,y,a,b);
    const blind=office ? 0 : Math.floor(rand()*b*.38);
    for(let k=0;k<blind;k+=3) {
      g.fillStyle="#dbc9b6bb"; g.fillRect(x,y+k,a,2);
      cut.fillStyle="#000"; cut.fillRect(x,y+k,a,2);
      light.fillStyle="#251d17"; light.fillRect(x,y+k,a,2);
    }
    for(const layer of [g,light,cut]) {
      layer.fillStyle=layer===g ? (office ? "#233342" : "#c3bdab") : "#000";
      layer.fillRect(x+a/2-1,y,2,b);
      layer.fillRect(x,y+Math.round(b*(office ? .25 : .48)),a,2);
      layer.strokeStyle=layer.fillStyle; layer.lineWidth=2;
      layer.strokeRect(x,y,a,b);
    }
  }
  tile.map.image=tooth(g,11,91);
  tile.win.image=cut.canvas;
  tile.emissiveMap.image=light.canvas;
}

export function timber(kind) {
  const g=sheet(256,256), rand=seeded(89);
  const roof=kind==="tile", concrete=kind==="concrete";
  g.fillStyle=roof ? "#b56745" : concrete ? "#bab5a9" : "#96775c";
  g.fillRect(0,0,256,256);
  const pitch=concrete ? 128 : 16;
  for(let y=0;y<256;y+=pitch) {
    g.fillStyle=rand()<.5 ? "#482c201a" : "#ffdeb418"; g.fillRect(0,y,256,pitch);
    g.fillStyle="#30282178"; g.fillRect(0,y,256,1);
    g.fillStyle="#fff0ce50"; g.fillRect(0,y+1,256,1);
    if(roof) for(let x=0;x<256;x+=16) {
      const flute=g.createLinearGradient(x,y,x+16,y);
      flute.addColorStop(0,"#39191095"); flute.addColorStop(.35,"#ffd8b35c"); flute.addColorStop(1,"#63312032");
      g.fillStyle=flute;g.fillRect(x,y+1,16,pitch-2);
    } else if(concrete) {
      g.fillStyle="#4c4a4359";g.fillRect(0,y,1,pitch);g.fillRect(128,y,1,pitch);
    } else {
      const seam=Math.floor(rand()*256);
      g.fillStyle="#271f1a80";g.fillRect(seam,y,1,pitch);
      for (let i=0;i<38;i++) {
        g.fillStyle=i%3 ? "#43271416" : "#fae1c322";
        g.fillRect(rand()*256,y+rand()*pitch,rand()*76,.9);
      }
    }
  }
  return tooth(g,concrete ? 15 : 11,66);
}

// View-dependent response shared by road paint, asphalt, wet sand and vehicles.
// The live sky supplies a smooth reflection probe without fake geometry bands.
export const daylight = {
  coastHorizon:{value:new THREE.Color(.55,.66,.76)},
  coastZenith:{value:new THREE.Color(.18,.37,.58)},
  coastSun:{value:new THREE.Vector3(0,1,0)},
  coastLight:{value:new THREE.Color()},
  coastCity:{value:0}, coastRain:{value:0}, coastNight:{value:0}
};
export const probe = `
uniform vec3 coastHorizon, coastZenith, coastSun, coastLight;
uniform float coastRain, coastNight, coastCity;
vec3 skyProbe(vec3 ray) {
  float y = clamp(ray.y, -1., 1.);
  float up = smoothstep(-.12, .14, y);
  vec3 ground = coastHorizon * (.12 + .06 * (1. - coastNight));
  vec3 sky = mix(coastHorizon, coastZenith, smoothstep(0., .65, max(y, 0.)));
  vec3 env = mix(ground, sky, up);
  float band = (y - .04) * 5.5;
  float hazeBand = exp(-band*band);
  env += vec3(.22, .14, .08) * hazeBand * coastCity * coastNight * .32;
  return env;
}
`;

// Shared multi-scale organic puddle field (no repeating stripes or sine grids).
// Returns 0 when dry, isolated drying pools after rain, and ~35-44% puddles in heavy rain.
export const puddleGLSL = `
float _pHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * .1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float _pNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3. - 2. * f);
  return mix(
    mix(_pHash(i), _pHash(i + vec2(1., 0.)), u.x),
    mix(_pHash(i + vec2(0., 1.)), _pHash(i + vec2(1., 1.)), u.x),
    u.y
  );
}
float streetPuddle(vec2 p, float rain) {
  float r = smoothstep(.05, .95, rain);
  if (r <= .001) return 0.;
  float n = _pNoise(p * .105) * .68 + _pNoise(p * .28 + vec2(17.3, 9.1)) * .32;
  float thresh = mix(.76, .52, r);
  return smoothstep(thresh, thresh + .11, n) * smoothstep(.05, .32, rain);
}
`;

export function surfaceSheen(material,sand=false) {
  material.onBeforeCompile=sh=>{
    Object.assign(sh.uniforms,daylight);
    sh.fragmentShader=probe+(sand?"":puddleGLSL)+sh.fragmentShader.replace("#include <opaque_fragment>",sand ? `
      float wet=1.-smoothstep(-.57,-.34,(vec4(-vViewPosition,0.)*viewMatrix).y+cameraPosition.y);
      if(wet>.01) {
        vec3 eye=normalize(vViewPosition);
        vec3 ray=inverseTransformDirection(reflect(-eye,normal),viewMatrix);
        float f=pow(1.-max(dot(eye,normal),0.),3.5);
        float fres=.03+.62*f;
        outgoingLight *= 1.-.34*wet;
        outgoingLight += skyProbe(ray)*fres*wet*.55;
        float hot=max(dot(ray,coastSun),0.);
        outgoingLight += coastLight*wet*.3*pow(hot,72.);
      }
      #include <opaque_fragment>` : `
      float ssrPuddle=0.;
      float wet=coastRain;
      if(wet>.02) {
        vec2 pavement=(vec4(-vViewPosition,0.)*viewMatrix).xz+cameraPosition.xz;
        float damp=smoothstep(.04,.75,wet);
        float puddle=streetPuddle(pavement,wet);
        ssrPuddle=puddle;
        outgoingLight *= 1.-.18*damp-.18*puddle;
        if(puddle>.005) {
          vec3 eye=normalize(vViewPosition);
          vec3 ray=inverseTransformDirection(reflect(-eye,normal),viewMatrix);
          float f=pow(1.-max(dot(eye,normal),0.),3.5);
          float fres=.04+.7*f;
          outgoingLight += skyProbe(ray)*fres*puddle*.58;
          float hot=max(dot(ray,coastSun),0.);
          outgoingLight += coastLight*puddle*.32*pow(hot,80.);
        }
      }
      #include <opaque_fragment>
      gl_FragColor.a = 1. - ssrPuddle;`);
  };
  material.customProgramCacheKey=()=>sand ? "tidal-sand2" : "street-sheen2";
  return material;
}
