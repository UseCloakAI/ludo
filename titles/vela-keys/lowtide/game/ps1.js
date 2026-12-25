/* Single display pass for tone mapping, weather tint, travel and action effects.
   Keep the legacy exports for title tools and the optional retro filter. */
import * as THREE from "three";
import { GFX } from "./gfx/mode.js?v=dev";

export const PS1 = { h: 270, w: 480, grit: "off" };
export const PS1_UNIFORMS = {
  uPs1Grid: { value: new THREE.Vector2(220, 124) },
  uPs1Snap: { value: 0.0 },
  uPs1Affine: { value: 0.0 }
};

let aspectNow = 16 / 9;

export function setPs1Grit(mode = "off", aspect = aspectNow) {
  aspectNow = aspect || aspectNow;
  PS1.grit = "off";
  PS1_UNIFORMS.uPs1Snap.value = 0.0;
  PS1_UNIFORMS.uPs1Affine.value = 0.0;
}

// call once at boot (and on resize) with viewport aspect
export function configure(aspect) {
  aspectNow = aspect || 16 / 9;
  PS1.w = Math.round(PS1.h * aspectNow / 2) * 2;
  setPs1Grit("off", aspectNow);
}

// hand-written vertex shader helper (identity — zero vertex wobble)
export const snapGLSL = () => "vec4 snap(vec4 c){return c;}";

// flat ground/road/decal helper with optional polygonOffset
export const flat = (offset = 0) => ({
  userData: { ps1NoSnap: true },
  ...(offset ? { polygonOffset: true, polygonOffsetFactor: offset, polygonOffsetUnits: offset } : {})
});

// no-op: vertex wobble and affine UV distortion removed so roads & 3D window interiors stay rock-solid
export function applyPS1(mat) {
  return mat;
}

// 4x4 ordered dither table used EXCLUSIVELY inside texture canvases (never on the display!)
const BAYER4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5
];

// bake authentic PS1 15-bit posterization, micro-dither, and subtle weathering directly into a texture canvas
export function bakePS1Canvas(c, levels = 22, dither = 0.72, grime = 0.14) {
  if (!c || !c.getContext) return c;
  const ctx = c.getContext("2d");
  if (!ctx || !ctx.getImageData) return c;
  const w = c.width, h = c.height;
  let img;
  try { img = ctx.getImageData(0, 0, w, h); } catch (e) { return c; }
  const d = img.data, invL = 1 / Math.max(4, levels);
  for (let y = 0; y < h; y++) {
    const row = (y & 3) * 4;
    // subtle top/bottom damp grime falloff baked into tile
    const yNorm = y / Math.max(1, h - 1);
    const damp = grime > 0 ? 1 - grime * (Math.pow(yNorm, 2.2) * 0.75 + Math.pow(1 - yNorm, 3.0) * 0.35) : 1;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (d[i + 3] < 8) continue;
      const b = (BAYER4[row + (x & 3)] / 16 - 0.47) * dither * invL * 255;
      for (let ch = 0; ch < 3; ch++) {
        const v = d[i + ch] * damp + b;
        const q = Math.round(Math.max(0, Math.min(255, v)) / 255 * levels) / levels * 255;
        d[i + ch] = q;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// clean full-res display blit: ZERO screen gridlines, ZERO Bayer screen lattice.
// Applies tone-mapping, horror/weather vignette, fast-travel chromatic aberration, and ultra-fine native grain.
export function makeBlit() {
  const mat = new THREE.ShaderMaterial({
    defines: GFX.hd ? { HD: 1 } : {},
    uniforms: {
      tAO: { value: null }, tBloom: { value: null }, uHD: { value: new THREE.Vector2() },
      uSunView: { value: new THREE.Vector4(0, 1, 0, 0) }, uSunCol: { value: new THREE.Color() }, uHaze: { value: 0 },
      tSrc: { value: null },
      tDepth: { value: null },
      tSunDepth: { value: null },
      uSunParams: { value: new THREE.Vector4(0,0,0,0) },
      uSunMatrix: { value: new THREE.Matrix4() },
      uClip: { value: new THREE.Vector3() },
      uUp: { value: new THREE.Vector3() },
      uStreet: { value: new THREE.Vector4() },
      res: { value: new THREE.Vector2(1280, 720) },
      uTime: { value: 0 },
      uGrey: { value: 0 },
      uRetro: { value: 1 },
      uFlash: { value: 0 },
      uAb: { value: 0 },
      uDesat: { value: 0 },
      uVig: { value: 0 },
      uMoodVig: { value: 0.24 },
      uLowHp: { value: 0 },
      uBeat: { value: 0 },
      uBlurVec: { value: new THREE.Vector2(0, 0) },
      uBlurRad: { value: 0 },
      uPlayerBot: { value: new THREE.Vector2(0.45, 0.25) },
      uPlayerTop: { value: new THREE.Vector2(0.45, 0.62) },
      uPlayerRad: { value: 0 },
      // fast-travel "switch" lens: optical barrel/pincushion, zoom + vertical streak blur,
      // tilt-shift at altitude, coastal-steel switch grade, brand-tinted flash, scan tear
      uTravel: { value: 0 }, uLens: { value: 0 }, uZoom: { value: 0 }, uStreak: { value: 0 },
      uTilt: { value: 0 }, uGrade: { value: 0 }, uExpo: { value: 0 }, uTear: { value: 0 }, uLift: { value: 0 },
      uStatic: { value: 0 },
      uSwitchTint: { value: new THREE.Color(0.22, 0.88, 0.84) },
      uCinema: { value: new THREE.Vector3() },
      uFastBlit: { value: 0 },
      uMoodTint: { value: new THREE.Color(0.96, 0.98, 1.02) }
    },
    vertexShader: "varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}",
    fragmentShader: `
      uniform sampler2D tDepth, tSunDepth;
      uniform vec4 uSunParams;
      uniform mat4 uSunMatrix;
      uniform vec3 uClip, uUp;
      uniform vec4 uStreet;
      uniform sampler2D tSrc; uniform vec2 res; uniform vec3 uCinema;
      uniform float uTime, uGrey, uRetro, uFlash, uAb, uDesat, uVig, uMoodVig, uLowHp, uBeat, uBlurRad, uPlayerRad, uFastBlit;
      uniform vec2 uBlurVec, uPlayerBot, uPlayerTop;
      uniform float uTravel, uLens, uZoom, uStreak, uTilt, uGrade, uExpo, uTear, uLift, uStatic;
      uniform vec3 uMoodTint, uSwitchTint;
      varying vec2 vUv;
      #ifdef HD
      uniform sampler2D tAO, tBloom; uniform vec2 uHD; uniform vec4 uSunView; uniform vec3 uSunCol; uniform float uHaze;
      // Uchimura's curve: straight mid-tones, a soft toe and a long shoulder
      vec3 filmic(vec3 x){
        const float P=1.,a=1.,m=.22,l=.4,c=1.28; float l0=(P-m)*l/a, S0=m+l0, S1=m+a*l0, C2=a*P/(P-S1), CP=-C2/P;
        vec3 w0=1.-smoothstep(vec3(0.),vec3(m),x), w2=step(vec3(m+l0),x), w1=1.-w0-w2;
        return m*pow(max(x,1e-5)/m,vec3(c))*w0+(m+a*(x-m))*w1+(P-(P-S1)*exp(CP*(x-S0)))*w2;
      }
      #endif
      float cameraZ(vec2 uv) {
        float d=texture2D(tDepth,uv).r;
        return uClip.x*uClip.y/(uClip.y-d*(uClip.y-uClip.x));
      }
      // Compare before filtering. A depth discontinuity should give a
      // fractional penumbra, never a fictitious intermediate blocker.
      float sunOcclusion(vec3 pos) {
        float weight = 1.-smoothstep(14.,22.,length(pos));
        vec3 q = (uSunMatrix*vec4(pos,1.)).xyz*.5+.5;
        weight *= 1.-smoothstep(.45,.498,max(abs(q.x-.5),abs(q.y-.5)));
        if(weight<.001 || q.z<=0. || q.z>=1.)return 0.;
        float pitch = uSunParams.z;
        vec2 cell = q.xy/pitch-.5, f = fract(cell);
        vec2 uv = (floor(cell)+.5)*pitch;
        float ref = q.z-.000092;
        vec4 blocked = step(vec4(
          texture2D(tSunDepth,uv).r,
          texture2D(tSunDepth,uv+vec2(pitch,0.)).r,
          texture2D(tSunDepth,uv+vec2(0.,pitch)).r,
          texture2D(tSunDepth,uv+pitch).r),vec4(ref));
        return weight * mix(mix(blocked.x,blocked.y,f.x),mix(blocked.z,blocked.w,f.x),f.y);
      }
      // Opposed taps cancel depth gradients on flat surfaces. Reject distant
      // silhouettes to keep the sky and edges of moving people clean.
      float crease(vec2 offset,float center) {
        vec2 z=vec2(cameraZ(vUv+offset),cameraZ(vUv-offset));
        vec2 diff=center-z;
        float curvature=max(0.,diff.x+diff.y-.012);
        return smoothstep(0.,.21,curvature)*(1.-smoothstep(.32,1.05,max(abs(diff.x),abs(diff.y))));
      }
      // Trace a short reflection through the existing depth buffer inside actual
      // road puddles (encoded in tSrc alpha by surfaceSheen). Binary refinement
      // and thickness rejection prevent scanline bands and foreground bleed.
      vec3 wetStreet(vec3 color,float z,float puddle) {
        if(puddle<.03 || z>48. || vUv.x>.996 || vUv.y>.996)return color;
        vec3 viewRay=vec3((vUv*2.-1.)/uStreet.xy,-1.);
        vec3 viewPos=viewRay*z;
        vec2 px=1./res;
        vec2 uvR=vUv+vec2(px.x,0.);
        vec2 uvU=vUv+vec2(0.,px.y);
        vec3 pR=vec3((uvR*2.-1.)/uStreet.xy,-1.)*cameraZ(uvR);
        vec3 pU=vec3((uvU*2.-1.)/uStreet.xy,-1.)*cameraZ(uvU);
        vec3 rawN=cross(pR-viewPos,pU-viewPos);
        float nLen=length(rawN);
        if(nLen<1e-6)return color;
        vec3 surfN=rawN/nLen;
        if(dot(surfN,uUp)<.88)return color;
        vec3 N=normalize(mix(uUp,surfN,.25));
        vec3 V=normalize(viewRay);
        float cosTheta=-dot(V,N);
        if(cosTheta<=.02)return color;
        vec3 R=reflect(V,N);
        if(R.z>=-.05)return color;
        float prevT=0.;
        for(int i=0;i<12;i++) {
          float fi=float(i);
          float t=.35+.24*fi*(fi+1.);
          vec3 p=viewPos+R*t;
          if(p.z>-.15)break;
          vec2 uv=.5-.5*uStreet.xy*p.xy/p.z;
          if(any(lessThan(uv,vec2(.002))) || any(greaterThan(uv,vec2(.998))))break;
          float sceneZ=cameraZ(uv);
          float rayZ=-p.z;
          float diff=rayZ-sceneZ;
          if(diff>0. && diff<max(.85,(t-prevT)*1.15) && sceneZ<uClip.y*.95) {
            float lo=prevT, hi=t;
            for(int j=0;j<4;j++) {
              float mid=.5*(lo+hi);
              vec3 mp=viewPos+R*mid;
              vec2 muv=.5-.5*uStreet.xy*mp.xy/mp.z;
              if(-mp.z>cameraZ(muv))hi=mid; else lo=mid;
            }
            vec3 hp=viewPos+R*hi;
            vec2 hitUv=.5-.5*uStreet.xy*hp.xy/hp.z;
            if(any(lessThan(hitUv,vec2(.001))) || any(greaterThan(hitUv,vec2(.999))))break;
            float hitZ=cameraZ(hitUv);
            float hitErr=(-hp.z)-hitZ;
            if(hitErr>-.15 && hitErr<1.1 && hitZ>z-1.2 && hitZ<uClip.y*.95) {
              vec2 edge=smoothstep(vec2(0.),vec2(.08),hitUv)*smoothstep(vec2(0.),vec2(.08),1.-hitUv);
              float edgeFade=edge.x*edge.y;
              float distFade=(1.-smoothstep(14.,32.,hi))*(1.-smoothstep(26.,46.,z));
              float fres=.06+.62*pow(clamp(1.-cosTheta,0.,1.),3.);
              vec3 refl=.5*(texture2D(tSrc,hitUv).rgb+texture2D(tSrc,clamp(hitUv+vec2(0.,1.2*px.y),vec2(.001),vec2(.999))).rgb);
              float amount=clamp(edgeFade*distFade*puddle*uStreet.w*fres,0.,.58);
              return mix(color,refl,amount);
            }
          }
          prevT=t;
        }
        return color;
      }
      float grain(vec2 p, float t){
        vec3 q = fract(vec3(p.xyx) * 0.1031 + fract(t * 7.13));
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z) - 0.5;
      }
      float ign(vec2 p, float t){
        return fract(52.9829189 * fract(dot(p + fract(t * 17.3) * 113.0, vec2(0.06711056, 0.00583715))));
      }
      float h1(float n){ return fract(sin(n * 127.1) * 43758.5453); }
      // switch optics, single-pass and adaptive: Brown-Conrady radial lens distortion
      // (pincushion <-> barrel spring) with edge-safe scaling, IGN-dithered zoom/streak/motion/tilt blur,
      // and radial chromatic prism split — 3 taps when still, 6-9 in glide/hold, 21 on cut impact, 3 maximum on Very Low.
      vec3 switchLens(vec2 dc){
        vec2 a = vec2(res.x / max(res.y, 1.0), 1.0);
        if (uTear > 0.001) {
          float row = floor(vUv.y * 48.0), fr = floor(uTime * 30.0);
          float on = step(0.74, h1(row * 1.7 + fr * 3.1));
          dc.x += (h1(row + fr * 7.3) - 0.5) * uTear * 0.038 * on;
        }
        // Normalize at the frame corners. Negative pulses use a reciprocal
        // curve so even a strong dive never folds the edge back on itself.
        float r2 = 4.0 * dot(dc * a, dc * a) / dot(a, a);
        float bend = r2 * (0.8 + 0.2 * r2);
        float pull = max(uLens, 0.0);
        float push = max(-uLens, 0.0);
        vec2 q0 = dc * (1.0 + pull * bend) / ((1.0 + pull) * (1.0 + push * bend));
        float ca = uAb * 0.015 + abs(uLens) * 0.016 + uZoom * 0.012 + 0.0022 * uGrade;
        float tb = uTilt * 0.0068 * smoothstep(0.08, 0.46, abs(dc.y) + 0.22 * abs(dc.x));
        float mbMag = length(uBlurVec);
        tb *= 1.0 - clamp(mbMag * 26.0, 0.0, 0.85);
        float blurMag = uZoom * 0.16 + abs(uStreak) * 0.06 + mbMag + tb;

        // Fast path: crisp settled frame (only 3 taps instead of 36)
        if (blurMag < 0.0018) {
          vec2 uG = clamp(0.5 + q0, 0.001, 0.999);
          if (ca < 0.0005) return texture2D(tSrc, uG).rgb;
          vec2 uR = clamp(0.5 + q0 * (1.0 + ca), 0.001, 0.999);
          vec2 uB = clamp(0.5 + q0 * (1.0 - ca), 0.001, 0.999);
          return vec3(texture2D(tSrc, uR).r, texture2D(tSrc, uG).g, texture2D(tSrc, uB).b);
        }

        // One RGB fetch per sample on budget devices. Keep the center sharp
        // and bias the outer samples toward red and blue at opposite ends.
        if (uFastBlit > 0.5) {
          vec2 span = q0 * (uZoom * .16 + ca) - vec2(0., uStreak * .06) - uBlurVec;
          vec2 mid = .5 + q0 * (1. - uZoom * .08);
          vec3 left = texture2D(tSrc, clamp(mid - span * .5, .001, .999)).rgb;
          vec3 right = texture2D(tSrc, clamp(mid + span * .5, .001, .999)).rgb;
          return texture2D(tSrc, clamp(mid, .001, .999)).rgb * .5
               + left * vec3(.12,.25,.38) + right * vec3(.38,.25,.12);
        }
        float j = ign(gl_FragCoord.xy, uTime);
        // Active cut punch: radial zoom + vertical streak + true per-channel chromatic dispersion
        if (uZoom + abs(uStreak) > 0.035 || uAb > 0.18) {
          const int N = 7;
          float invN = 1.0 / float(N);
          vec3 acc = vec3(0.0); float wsum = 0.0;
          for (int i = 0; i < 7; i++) {
            if (i >= N) break;
            float f = (float(i) + 0.2 + 0.6 * j) * invN;
            float t = f - 0.5;
            float w = 1.0 - 0.9 * abs(t);
            float ang = float(i) * 2.39996 + j * 3.14159;
            vec2 q = q0 * (1.0 - uZoom * 0.16 * f) + vec2(0.0, uStreak * 0.065 * f) + uBlurVec * t;
            q += vec2(cos(ang) / a.x, sin(ang)) * sqrt(f + 0.05) * tb;
            acc.r += texture2D(tSrc, clamp(0.5 + q * (1.0 + ca), 0.001, 0.999)).r * w;
            acc.g += texture2D(tSrc, clamp(0.5 + q, 0.001, 0.999)).g * w;
            acc.b += texture2D(tSrc, clamp(0.5 + q * (1.0 - ca), 0.001, 0.999)).b * w;
            wsum += w;
          }
          return acc / wsum;
        }

        // Steady aerial glide / tilt-shift hold: 4-7 smooth RGB taps + 2 edge CA taps (4x-6x faster)
        const int M = 7;
        float invM = 1.0 / float(M);
        vec3 acc = vec3(0.0); float wsum = 0.0;
        for (int i = 0; i < 7; i++) {
          if (i >= M) break;
          float f = (float(i) + 0.275 + 0.45 * j) * invM;
          float t = f - 0.5;
          float w = 1.0 - 0.85 * abs(t);
          float ang = float(i) * 2.39996 + j * 1.5708;
          vec2 q = q0 + uBlurVec * t + vec2(cos(ang) / a.x, sin(ang)) * sqrt(f + 0.05) * tb;
          acc += texture2D(tSrc, clamp(0.5 + q, 0.001, 0.999)).rgb * w;
          wsum += w;
        }
        vec3 col = acc / wsum;
        if (ca > 0.0006) {
          float cr = texture2D(tSrc, clamp(0.5 + q0 * (1.0 + ca), 0.001, 0.999)).r;
          float cb = texture2D(tSrc, clamp(0.5 + q0 * (1.0 - ca), 0.001, 0.999)).b;
          float caMix = clamp(ca * 55.0, 0.0, 0.62) * (1.0 - clamp(mbMag * 22.0, 0.0, 0.65));
          col.r = mix(col.r, cr, caMix);
          col.b = mix(col.b, cb, caMix);
        }
        return col;
      }
      void main(){
        vec2 dc = vUv - 0.5;
        vec4 c = vec4(0.0, 0.0, 0.0, 1.0);
        if (uTravel > 0.5) {
          c.rgb = switchLens(dc);
        } else {
          // low-health heartbeat lens warp (subtle radial breathing pulse)
          vec2 uv = vUv;
          if (uLowHp > 0.001) {
            float warp = uBeat * uLowHp * 0.024;
            uv = clamp(0.5 + dc * (1.0 - warp * (0.45 + dot(dc, dc) * 2.4)), 0.001, 0.999);
          }
          c = texture2D(tSrc, uv);
          if (dot(uBlurVec, uBlurVec) + uBlurRad * uBlurRad > 2.5e-7) {
            vec2 mb = uBlurVec + dc * uBlurRad;
            if (dot(mb, mb) > 2.5e-7) {
              // Exact live projected player capsule: 0.0 blur on the player model!
              float pMask = 1.0;
              if (uPlayerRad > 0.001) {
                vec2 asp = vec2(res.x / max(res.y, 1.0), 1.0);
                vec2 pa = (vUv - uPlayerBot) * asp, ba = (uPlayerTop - uPlayerBot) * asp;
                float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
                float d = length(pa - ba * h);
                pMask = smoothstep(uPlayerRad, uPlayerRad * 2.15, d);
              }
              mb *= pMask;
              if (dot(mb, mb) > 2.5e-7) {
                vec3 acc = c.rgb * 0.34;
                acc += texture2D(tSrc, clamp(uv + mb * 0.5, 0.001, 0.999)).rgb * 0.21;
                acc += texture2D(tSrc, clamp(uv - mb * 0.5, 0.001, 0.999)).rgb * 0.21;
                acc += texture2D(tSrc, clamp(uv + mb, 0.001, 0.999)).rgb * 0.12;
                acc += texture2D(tSrc, clamp(uv - mb, 0.001, 0.999)).rgb * 0.12;
                c.rgb = acc;
              }
            }
          }
          if (uAb > 0.001) {
            vec2 o = dc * uAb * 0.018;
            c.r = texture2D(tSrc, clamp(uv + o, 0.001, 0.999)).r;
            c.b = texture2D(tSrc, clamp(uv - o, 0.001, 0.999)).b;
          }
        }
        #ifdef HD
        {
          float z=cameraZ(vUv);
          vec3 vr=vec3((vUv*2.-1.)*uSunParams.xy,-1.); vec3 vd=normalize(vr);
          if(uTravel<.5){
            if(uStreet.w>.01 && c.a<.97)c.rgb=wetStreet(c.rgb,z,clamp(1.-c.a,0.,1.));
            // occlusion belongs to the sky's light: strong in shade, faint in full sun
            float lit=smoothstep(.25,1.15,dot(c.rgb,vec3(.2126,.7152,.0722)));
            float ao=mix(1.,texture2D(tAO,vUv).r,uHD.x); c.rgb*=mix(ao,1.,lit*.62);
          }
          // air between you and it, brighter toward the sun
          float air=1.-exp(-z*uHaze); float mu=max(dot(vd,uSunView.xyz),0.);
          if(z<uClip.y*.98) c.rgb+=uSunCol*air*(.05+.34*pow(mu,7.)+.3*pow(mu,48.))*uSunView.w;
          c.rgb+=(texture2D(tBloom,vUv).rgb)*uHD.y;
        }
        #else
        if (uCinema.x>.5 && uTravel<.5) {
          if (uCinema.z>.5) {
            vec2 px=1./res;
            vec3 ns=texture2D(tSrc,vUv+vec2(0.,px.y)).rgb+texture2D(tSrc,vUv-vec2(0.,px.y)).rgb;
            vec3 ew=texture2D(tSrc,vUv+vec2(px.x,0.)).rgb+texture2D(tSrc,vUv-vec2(px.x,0.)).rgb;
            vec3 mean=.25*(ns+ew);
            float edge=smoothstep(.12,.65,length(c.rgb-mean));
            c.rgb=mix(c.rgb,mean,.34*edge);
            if(uClip.z>.5){
              float z=cameraZ(vUv);
              if(uStreet.w>.01 && c.a<.97)c.rgb=wetStreet(c.rgb,z,clamp(1.-c.a,0.,1.));
              if(uSunParams.w>0. && z<22.) {
                vec3 viewPos=vec3((vUv*2.-1.)*uSunParams.xy,-1.)*z;
                float occlusion=sunOcclusion(viewPos);
                c.rgb *= mix(vec3(1.),vec3(.46,.55,.68),occlusion*uSunParams.w);
              }
              if(z<50.){
                vec2 r=px*clamp(64./z,1.5,9.);
                float occ=crease(vec2(r.x,0.),z)+crease(vec2(0.,r.y),z);
                if(uCinema.z>1.5)occ=.5*(occ+crease(r*.65,z)+crease(vec2(r.x,-r.y)*.65,z));
                c.rgb*=1.-.19*occ*(1.-smoothstep(26.,50.,z));
              }
            }
            vec2 spread=px*(uCinema.z>1.5?6.:3.);
            vec3 halo=texture2D(tSrc,vUv+spread).rgb+texture2D(tSrc,vUv-spread).rgb
                     +texture2D(tSrc,vUv+vec2(spread.x,-spread.y)).rgb+texture2D(tSrc,vUv+vec2(-spread.x,spread.y)).rgb;
            c.rgb+=max(vec3(0.),halo*.25-.54)*(.085+.14*uCinema.y);
          }
          float lum=dot(c.rgb,vec3(.2126,.7152,.0722));
          c.rgb*=mix(vec3(.87,.97,1.09),vec3(1.09,1.015,.94),smoothstep(.025,.48,lum));
          c.rgb=max(vec3(0.),mix(vec3(lum),c.rgb,1.065));
        }
        #endif
        float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
        // subtle atmospheric tint & desaturation (no screen gridlines)
        c.rgb = mix(c.rgb, c.rgb * uMoodTint, 0.35);
        c.rgb = mix(c.rgb, vec3(l) * vec3(1.0, 0.97, 0.93) * 0.8, uGrey);
        c.rgb = mix(c.rgb, vec3(l) * vec3(0.92, 0.97, 1.04), uDesat);
        float vig = max(uVig, uMoodVig);
        c.rgb *= 1.0 - vig * smoothstep(0.22, 0.92, dot(dc, dc) * 2.15);
        // low-health pulsing crimson edge vignette
        if (uLowHp > 0.001) {
          float rv = smoothstep(0.18, 0.92, dot(dc, dc) * 2.25) * uLowHp * (0.44 + 0.36 * uBeat);
          c.rgb = mix(c.rgb, vec3(0.42, 0.015, 0.015), clamp(rv, 0.0, 0.82));
        }
        if (uTravel > 0.5) {
          // satellite grade, Offshore coastal-steel edition: deep navy-teal shadows, crisp highlights
          float gl = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
          vec3 shTint = mix(vec3(0.87, 0.96, 1.05), uSwitchTint * 0.45 + vec3(0.65), 0.25);
          vec3 hiTint = vec3(1.03, 1.01, 0.97);
          vec3 gr = mix(shTint, hiTint, smoothstep(0.14, 0.72, gl));
          vec3 cg = clamp(mix(vec3(gl), c.rgb, 0.72) * 1.15 - 0.022, 0.0, 8.0) * gr;
          c.rgb = mix(c.rgb, cg, uGrade);
          // night from altitude: open the exposure up and lift the floor so the island grid reads
          float lm = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
          c.rgb = c.rgb * (1.0 + uLift * mix(1.25, 0.05, smoothstep(0.04, 0.4, lm))) + vec3(0.007, 0.012, 0.019) * uLift;
          // cut exposure bloom + unmistakable Offshore-tinted flash wash
          float rFall = 1.0 - smoothstep(0.0, 0.95, dot(dc, dc) * 2.1);
          c.rgb *= 1.0 + uExpo * 1.85;
          c.rgb += mix(vec3(0.92, 0.97, 1.0), uSwitchTint, 0.62) * uExpo * (0.15 + 0.24 * rFall);
          // crisp 120ms satellite switch scan-shimmer & static pulse on cut frames only
          if (uStatic > 0.001) {
            float scan = 0.5 + 0.5 * sin(gl_FragCoord.y * 1.45 + uTime * 95.0);
            float n = grain(gl_FragCoord.xy * 0.45, uTime * 3.0);
            c.rgb *= 1.0 - uStatic * 0.20 * scan;
            c.rgb += mix(vec3(0.85, 0.96, 1.0), uSwitchTint, 0.55) * (n * uStatic * 0.34);
          }
        }
        vec3 flashCol = uTravel > 0.5 ? mix(vec3(0.94, 0.99, 1.0), uSwitchTint, 0.46) * 1.25 : vec3(1.0, 0.97, 0.93) * 1.15;
        c.rgb = mix(c.rgb, flashCol, clamp(uFlash * 0.72, 0.0, 0.68));
        gl_FragColor = vec4(c.rgb, 1.0);
        #ifdef HD
        vec3 g=filmic(max(gl_FragColor.rgb,0.)*toneMappingExposure);
        float gy=dot(g,vec3(.2126,.7152,.0722));
        g=mix(vec3(gy),g,1.1); g*=mix(vec3(.955,.99,1.045),vec3(1.025,1.,.965),smoothstep(.04,.6,gy));   // cool toe, warm shoulder
        gl_FragColor.rgb=clamp(g,0.,1.);
        #else
        #include <tonemapping_fragment>
        #endif
        #include <colorspace_fragment>
        #ifdef HD
        gl_FragColor.rgb+=grain(gl_FragCoord.xy,uTime)*.012;
        #endif
        // ultra-fine native-pixel analog film grain (completely grid-free)
        if (uRetro > 0.5 && uFastBlit < 0.5) gl_FragColor.rgb += grain(gl_FragCoord.xy, uTime) * 0.02;
      }`,
    depthTest: false, depthWrite: false
  });
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
  return { mat, scene, cam };
}

// crunch every texture in the scene to crisp nearest-neighbour (including human skin mapA/mapB/mapC and aoMap)
// and wire live PS1 vertex jitter + affine UV swim onto scene materials
export function crunch(root, nearest = true, pavingSamples = 4) {
  const seen = new Set();
  const touchTex = (t) => {
    if (!t || seen.has(t) || t.isVideoTexture || t.userData?.smoothTerrain) return;
    seen.add(t);
    t.magFilter = nearest ? THREE.NearestFilter : THREE.LinearFilter;
    t.minFilter = !t.generateMipmaps ? t.magFilter : nearest ? THREE.NearestMipmapLinearFilter : THREE.LinearMipmapLinearFilter;
    t.anisotropy = nearest ? 1 : (t.userData.paving ? pavingSamples : 1);
    t.needsUpdate = true;
  };
  root.traverse((o) => {
    const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of ms) {
      if (!m) continue;
      for (const k of ["map", "emissiveMap", "normalMap", "roughnessMap", "alphaMap", "aoMap"]) touchTex(m[k]);
      // human.js skin textures live on userData.u.mapA/mapB/mapC
      const u = m.userData && m.userData.u;
      if (u) {
        if (u.mapA) touchTex(u.mapA.value);
        if (u.mapB) touchTex(u.mapB.value);
        if (u.mapC) touchTex(u.mapC.value);
      }
      if (nearest && !m.userData.ps1Applied) {
        applyPS1(m, { snap: !(m.userData && m.userData.ps1NoSnap), affine: !!m.map && !o.isSkinnedMesh });
      }
    }
  });
}
