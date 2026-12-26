/* Car paint, glass and wheels on High. Bodies keep the game's own models: the
   panels are smoothed across shallow creases, the paint gets a clear coat and
   flakes, and dents show because a face that has moved away from its smoothed
   normal falls back to its real one. */
import * as THREE from "three";
import { daylight } from "../city/surfaces.js?v=dev";

/* Smooth where neighbouring faces meet at less than `crease` degrees. */
export function creaseNormals(geo, crease = 32) {
  const p = geo.attributes.position.array, n = p.length / 3, fn = new Float32Array(n), F = new Float32Array(n), out = new Float32Array(p.length), at = new Map(), lim = Math.cos(crease * Math.PI / 180);
  for (let i = 0; i < n; i += 3) {
    const a = i * 3, ux = p[a + 3] - p[a], uy = p[a + 4] - p[a + 1], uz = p[a + 5] - p[a + 2], vx = p[a + 6] - p[a], vy = p[a + 7] - p[a + 1], vz = p[a + 8] - p[a + 2];
    fn[i] = uy * vz - uz * vy; fn[i + 1] = uz * vx - ux * vz; fn[i + 2] = ux * vy - uy * vx; F[i] = Math.hypot(fn[i], fn[i + 1], fn[i + 2]) || 1e-9;
    for (let k = 0; k < 3; k++) { const o = a + k * 3, key = Math.round(p[o] * 400) + "," + Math.round(p[o + 1] * 400) + "," + Math.round(p[o + 2] * 400); let l = at.get(key); if (!l) at.set(key, l = []); if (!l.includes(i)) l.push(i); }
  }
  for (let v = 0; v < n; v++) {
    const i = v - v % 3, o = v * 3, key = Math.round(p[o] * 400) + "," + Math.round(p[o + 1] * 400) + "," + Math.round(p[o + 2] * 400);
    let x = 0, y = 0, z = 0;
    for (const j of at.get(key)) if ((fn[i] * fn[j] + fn[i + 1] * fn[j + 1] + fn[i + 2] * fn[j + 2]) >= lim * F[i] * F[j]) { x += fn[j]; y += fn[j + 1]; z += fn[j + 2]; }
    const L = Math.hypot(x, y, z) || 1; out[o] = x / L; out[o + 1] = y / L; out[o + 2] = z / L;
  }
  geo.setAttribute("normal", new THREE.BufferAttribute(out, 3)); return geo;
}

const FACE = `
  { vec3 fc=cross(dFdx(vViewPosition),dFdy(vViewPosition)); float fl=length(fc);
    if(fl>1e-12){ fc/=fl; if(dot(fc,normal)<0.)fc=-fc; normal=normalize(mix(fc,normal,smoothstep(.72,.9,dot(fc,normal)))); } }`;

export function hdBody(instanced) {
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .5, metalness: 0, clearcoat: 1, clearcoatRoughness: .035 });
  const u = { uPaint: { value: new THREE.Color(1, 1, 1) }, uGlow: { value: 1 } }; m.userData.u = u;  m.userData.hd = true;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, { coastRain: daylight.coastRain, coastNight: daylight.coastNight });
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aPaint; attribute float aGlow; varying float vGlow,vCoat; varying vec3 vLocal; varying float vChrome; uniform vec3 uPaint;")
      .replace("#include <color_vertex>", `#include <color_vertex>
        vGlow = aGlow; vCoat = max(aPaint,(1.-step(.01,aGlow))*max(step(.5,color.r)*step(color.b,.25*color.r),step(.7,color.b))); vLocal = position;
        vChrome = (1.-aPaint)*(1.-step(.01,aGlow))*step(.36,color.g)*step(abs(color.r-color.b),.09)*step(color.g,.7);
        #ifdef USE_INSTANCING_COLOR
          vColor.xyz = color.xyz * mix(vec3(1.0), instanceColor.xyz, aPaint);
        #else
          vColor.xyz = color.xyz * mix(vec3(1.0), uPaint, aPaint);
        #endif`);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
      varying float vGlow,vCoat,vChrome; varying vec3 vLocal; uniform float uGlow,coastRain,coastNight;
      float cHash(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
      float cNoise(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(mix(cHash(i),cHash(i+vec3(1,0,0)),f.x),mix(cHash(i+vec3(0,1,0)),cHash(i+vec3(1,1,0)),f.x),f.y),mix(mix(cHash(i+vec3(0,0,1)),cHash(i+vec3(1,0,1)),f.x),mix(cHash(i+vec3(0,1,1)),cHash(i+vec3(1,1,1)),f.x),f.y),f.z);}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        // road film: heavier low down and behind the wheels, washed off by rain
        float film=smoothstep(.62,.16,vLocal.y+.22*cNoise(vLocal*3.1))*(.2+.6*cNoise(vLocal*vec3(6.,11.,6.)))*(1.-.6*coastRain)*(1.-step(.01,vGlow));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.13,.115,.095),film*.34);
        // lamps are lenses over a reflector, not lit cards
        float lens=step(.5,vGlow)*step(vLocal.y,1.32), white=lens*step(.5,vColor.b), flute=.5+.5*sin(vLocal.x*230.);
        vec2 bulb=vec2(fract(abs(vLocal.x)*5.2+.1)-.5,(fract(vLocal.y*6.4+.1)-.5)*.9); float hot=smoothstep(.42,.05,length(bulb));
        diffuseColor.rgb=mix(diffuseColor.rgb,mix(diffuseColor.rgb*(.5+.35*flute),vec3(.34,.36,.38)*(.55+.45*flute)+.35*hot,white),lens);`)
      .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>" + FACE)
      .replace("#include <clearcoat_normal_fragment_begin>", "vec3 clearcoatNormal = normal;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(mix(mix(.62,.42,vCoat),.12,vChrome),.16,lens); roughnessFactor=mix(roughnessFactor,.8,film*.6);")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = mix(vCoat*.28,1.,max(vChrome,white*.75)); metalnessFactor*=1.-film*.7;")
      .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\n material.clearcoat*=max(vCoat,lens)*(1.-film*.75); material.clearcoatRoughness=clamp(material.clearcoatRoughness+film*.35+.04*coastRain,.03,1.);")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n totalEmissiveRadiance += vColor.rgb * vGlow * uGlow * mix(1.,.3+1.1*hot+.2*flute,lens) * mix(.22,2.1,coastNight);");
  };
  m.customProgramCacheKey = () => "hdcar" + (instanced ? "i" : "");
  return m;
}
export function hdGlass() {
  const m = new THREE.MeshStandardMaterial({ color: 0x0c1215, transparent: true, opacity: .72, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, vertexColors: true, roughness: .03, metalness: 0, envMapIntensity: 1.15 });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", `
      float grazing=1.-abs(dot(normal,normalize(vViewPosition)));
      diffuseColor.a=mix(opacity*1.08,.98,pow(grazing,2.5));
      outgoingLight/=max(.35,diffuseColor.a);   // reflections stay full strength on thin glass
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => "hdglass";
  return m;
}
export function hdWheel() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying float vMetal;").replace("#include <color_vertex>", "#include <color_vertex>\n vMetal=smoothstep(.1,.2,color.g);");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vMetal;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor=mix(.86,.27,vMetal);").replace("#include <metalnessmap_fragment>", "float metalnessFactor=vMetal*.92;");
  };
  m.customProgramCacheKey = () => "hdwheel";
  return m;
}

// the red lens of a tail lamp: domed with round corners, ribbed over a reflector. A unit cube's worth, facing back (-z)
export function tailLens() {
  const N = 28, R = [[1, .5], [.99, -.1], [.95, -.38], [.6, -.5], [0, -.5]], pos = [], e = (v) => Math.sign(v) * Math.abs(v) ** .42;
  const pt = (i, [k, z]) => { const a = i / N * Math.PI * 2; return [e(Math.cos(a)) * .5 * k, e(Math.sin(a)) * .5 * k, z]; };
  for (let i = 0; i < N; i++) for (let j = 0; j < R.length - 1; j++) { const a = pt(i, R[j]), b = pt(i + 1, R[j]), c = pt(i + 1, R[j + 1]), d = pt(i, R[j + 1]); for (const p of [a, c, b, a, d, c]) pos.push(...p); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g;
}
export function hdTail() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .13, metalness: 0 }); m.userData.hd = true;
  m.onBeforeCompile = (s) => {
    s.uniforms.coastNight = daylight.coastNight;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vLens;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvLens = position;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vLens; uniform float coastNight;")
      .replace("#include <color_fragment>", `#include <color_fragment>
        float rib = .5 + .5 * sin(vLens.y * 75.), cell = smoothstep(.5, .1, abs(fract(vLens.x * 3. + .5) - .5)), lit = smoothstep(.6, .95, vColor.r);
        diffuseColor.rgb = mix(vec3(.24, .008, .008), vec3(.5, .03, .02), rib * .55 + cell * .3);`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(1., .05, .03) * (lit * (1.3 + 1.6 * cell) * (.8 + .4 * rib) + coastNight * .28 * (.5 + cell));`);
  };
  m.customProgramCacheKey = () => "hdtail"; return m;
}
