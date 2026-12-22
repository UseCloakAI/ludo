/* Director Mode finishing pass. Takes the game's own frame (its lighting, fog, reflections and post,
   drawn at the supersampled size) and finishes it for film: depth of field from the game's depth buffer,
   a filtered downsample, the game's tone mapping, then a grade, grain and the titles on top. */
import * as THREE from "three";

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const FRAG = `
precision highp float;
varying vec2 vUv;
uniform sampler2D tSrc, tDepth, tOver;
uniform vec2 srcRes, outRes;
uniform float uSS, uNear, uFar, uFocus, uAperture, uDof, uHasDepth;
uniform float uSat, uContrast, uWarm, uGrain, uVig, uTime, uOver, uFade, uBars, uAb, uGamma;
uniform vec3 uLift, uGain, uFlash; uniform vec2 uFlashAt;
float lin(float d){ float z = d * 2.0 - 1.0; return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear)); }
float hash(vec2 p){ p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
float coc(vec2 uv){
  if (uHasDepth < 0.5 || uDof < 0.001) return 0.0;
  float z = lin(texture2D(tDepth, uv).r);
  // thin-lens circle of confusion in output pixels
  return clamp(uAperture * abs(z - uFocus) / max(z, 0.01) * uDof, 0.0, 18.0);
}
vec3 box(vec2 uv){
  // area filter across the supersampled pixels under this output pixel
  vec2 px = 1.0 / srcRes; vec3 s = vec3(0.0); float n = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(float(x), float(y)) * px * uSS * 0.42;
    float w = (x == 0 && y == 0) ? 2.0 : 1.0;
    s += texture2D(tSrc, uv + o).rgb * w; n += w;
  }
  return s / n;
}
void main(){
  vec2 uv = vUv;
  vec3 c;
  float r = coc(uv);
  if (r > 0.6) {
    // a golden-angle disc gather, weighted so sharp foreground does not bleed into the blur
    vec2 px = 1.0 / outRes; vec3 acc = vec3(0.0); float wsum = 0.0;
    for (int i = 0; i < 40; i++) {
      float fi = float(i) + 0.5;
      float rr = sqrt(fi / 40.0) * r;
      float a = fi * 2.39996;
      vec2 o = vec2(cos(a), sin(a)) * rr * px;
      float rs = coc(uv + o);
      float w = smoothstep(rr - 1.0, rr + 0.5, rs + 1.0);
      acc += texture2D(tSrc, uv + o).rgb * w; wsum += w;
    }
    c = acc / max(wsum, 0.001);
  } else c = box(uv);
  if (uAb > 0.0) { vec2 d = (uv - 0.5) * uAb / outRes.x; c.r = mix(c.r, texture2D(tSrc, uv + d).r, 0.7); c.b = mix(c.b, texture2D(tSrc, uv - d).b, 0.7); }
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  vec3 g = gl_FragColor.rgb;
  // the grade: lift/gain, a little warmth, contrast around mid grey, saturation
  g = pow(g * uGain, vec3(1.0 / uGamma)) + uLift * (1.0 - g);
  g.r *= 1.0 + uWarm * 0.06; g.b *= 1.0 - uWarm * 0.06;
  g = (g - 0.5) * uContrast + 0.5;
  float l = dot(g, vec3(0.2126, 0.7152, 0.0722));
  g = mix(vec3(l), g, uSat);
  vec2 dc = uv - 0.5; dc.x *= outRes.x / outRes.y;
  g *= 1.0 - uVig * smoothstep(0.35, 1.05, length(dc) * 1.25);
  g += (hash(uv * outRes + fract(uTime) * 91.7) - 0.5) * uGrain;
  if (uBars > 0.0 && abs(uv.y - 0.5) > 0.5 - uBars) g = vec3(0.0);
  if (uFlash.r + uFlash.g + uFlash.b > 0.0) {   // a light in the lens: hot where it is, a wide streak, a haze over the rest
    vec2 f = (uv - vec2(uFlashAt.x, 1.0 - uFlashAt.y)) * vec2(outRes.x / outRes.y, 1.0); vec3 e = uFlash * (1.3 * exp(-dot(f, f) * 5.0) + 0.7 * exp(-abs(f.y) * 26.0) + 0.35);
    g = 1.0 - (1.0 - g) * exp(-e);
  }
  g *= 1.0 - uFade;
  if (uOver > 0.5) { vec4 o = texture2D(tOver, uv); g = mix(g, o.rgb, o.a); }
  gl_FragColor = vec4(clamp(g, 0.0, 1.0), 1.0);
}`;

export const LOOKS = {
  // a restrained film grade that keeps the game's own colours
  film: { sat: 1.06, contrast: 1.06, warm: 0.35, lift: [0.012, 0.010, 0.018], gain: [1, 1, 1], grain: 0.022, vig: 0.28, ab: 0.6 },
  clean: { sat: 1, contrast: 1, warm: 0, lift: [0, 0, 0], gain: [1, 1, 1], grain: 0, vig: 0, ab: 0 },
  dusk: { sat: 1.1, contrast: 1.08, warm: 0.7, lift: [0.02, 0.008, 0.03], gain: [1.02, 0.99, 0.97], grain: 0.025, vig: 0.34, ab: 0.8 },
  night: { sat: 0.96, contrast: 1.1, warm: -0.3, lift: [0.004, 0.012, 0.03], gain: [0.98, 1, 1.04], grain: 0.03, vig: 0.4, ab: 0.9 }
};

export class Post {
  constructor(renderer, { width, height, ss = 1, depth = null }) {
    this.r = renderer; this.W = width; this.H = height; this.ss = ss;
    this.over = document.createElement("canvas"); this.over.width = width; this.over.height = height;
    this.overTex = new THREE.CanvasTexture(this.over); this.overTex.colorSpace = THREE.NoColorSpace; this.overTex.flipY = true;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false,
      uniforms: {
        tSrc: { value: null }, tDepth: { value: depth }, tOver: { value: this.overTex },
        srcRes: { value: new THREE.Vector2(width * ss, height * ss) }, outRes: { value: new THREE.Vector2(width, height) }, uSS: { value: ss },
        uNear: { value: 0.2 }, uFar: { value: 2200 }, uFocus: { value: 10 }, uAperture: { value: 0 }, uDof: { value: 0 }, uHasDepth: { value: depth ? 1 : 0 },
        uSat: { value: 1 }, uGamma: { value: 1 }, uContrast: { value: 1 }, uWarm: { value: 0 }, uGrain: { value: 0 }, uVig: { value: 0 }, uTime: { value: 0 },
        uOver: { value: 0 }, uFade: { value: 0 }, uBars: { value: 0 }, uAb: { value: 0 },
        uFlash: { value: new THREE.Vector3() }, uFlashAt: { value: new THREE.Vector2(0.5, 0.5) }, uLift: { value: new THREE.Vector3() }, uGain: { value: new THREE.Vector3(1, 1, 1) }
      }
    });
    this.scene = new THREE.Scene(); this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); q.frustumCulled = false; this.scene.add(q);
    this.buf = new Uint8Array(width * height * 4);
  }
  // overlay: a 2D canvas the director draws titles on; set dirty when it changes
  overlay() { return this.over.getContext("2d"); }
  finish(tex, cam, look = {}) {
    const u = this.mat.uniforms, L = Object.assign({}, LOOKS.film, LOOKS[look.grade] || {}, look);
    u.tSrc.value = tex; u.uNear.value = cam.near; u.uFar.value = cam.far;
    // depth of field: aperture as an f-number, focus in metres, scaled to this lens and frame
    if (L.focus && L.fstop) {
      const fmm = 0.5 * 24 / Math.tan(THREE.MathUtils.degToRad(cam.fov) * 0.5);   // vertical 24 mm gate
      u.uFocus.value = L.focus; u.uAperture.value = 1;
      u.uDof.value = (fmm * fmm) / (L.fstop * Math.max(1, L.focus * 1000 - fmm)) / 24 * this.H * 1.4;
    } else u.uDof.value = 0;
    u.uSat.value = L.sat; u.uGamma.value = L.gamma || 1; u.uContrast.value = L.contrast; u.uWarm.value = L.warm; u.uGrain.value = L.grain; u.uVig.value = L.vig; u.uAb.value = L.ab || 0;
    u.uLift.value.fromArray(L.lift); u.uGain.value.fromArray(L.gain);
    u.uTime.value = ((this.step || 0) * 0.618) % 1000;   // grain belongs to the step, so a resumed render has the same grain
    u.uFlash.value.fromArray(L.flash || [0, 0, 0]); u.uFlashAt.value.set(L.flashX ?? 0.5, L.flashY ?? 0.5);
    u.uFade.value = L.fade || 0; u.uBars.value = L.bars || 0;
    u.uOver.value = L.overlay ? 1 : 0;
    if (L.overlay && L.overlayDirty !== false) this.overTex.needsUpdate = true;
    this.r.setRenderTarget(null);
    this.r.setViewport(0, 0, this.W, this.H);
    this.r.render(this.scene, this.cam);
  }
  // the finished frame, straight off the canvas (rows bottom-up), read in the same task as the draw
  read() {
    const gl = this.r.getContext();
    gl.readPixels(0, 0, this.W, this.H, gl.RGBA, gl.UNSIGNED_BYTE, this.buf);
    return this.buf;
  }
}
