/* High's screen passes, each one measured on its own (overhaul/EFFECTS.md):
   half-size ambient occlusion from depth, a mip bloom, and the uniforms the
   display pass (screen.js) needs to grade the result. */
import * as THREE from "three";

const quadGeo = new THREE.BufferGeometry();
quadGeo.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
quadGeo.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
const VERT = "varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }";
const pass = (uniforms, frag, extra = {}) => new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: "varying vec2 vUv;\n" + frag, depthTest: false, depthWrite: false, ...extra });
const target = (type, format = THREE.RGBAFormat) => new THREE.WebGLRenderTarget(2, 2, { type, format, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });

export class PostHD {
  constructor() {
    this.scene = new THREE.Scene(); this.cam = new THREE.Camera();
    this.quad = new THREE.Mesh(quadGeo, null); this.quad.frustumCulled = false; this.scene.add(this.quad);
    this.ao = target(THREE.UnsignedByteType, THREE.RedFormat); this.aoSoft = target(THREE.UnsignedByteType, THREE.RedFormat);
    this.levels = Array.from({ length: 6 }, () => target(THREE.HalfFloatType));
    this.on = { ao: true, bloom: true };

    this.aoMat = pass({ tDepth: { value: null }, uProj: { value: new THREE.Vector4() }, uClip: { value: new THREE.Vector2() }, uRes: { value: new THREE.Vector2() } }, `
      uniform highp sampler2D tDepth; uniform vec4 uProj; uniform vec2 uClip, uRes;
      float zAt(vec2 uv){ float d=texture2D(tDepth,uv).r; return uClip.x*uClip.y/(uClip.y-d*(uClip.y-uClip.x)); }
      vec3 at(vec2 uv){ return vec3((uv*2.-1.)*uProj.xy,-1.)*zAt(uv); }
      void main(){
        vec3 p=at(vUv); float z=-p.z; if(z>140.){ gl_FragColor=vec4(1.); return; }
        vec2 px=1./uRes;
        vec3 r=at(vUv+vec2(px.x,0.))-p, l=p-at(vUv-vec2(px.x,0.)), u=at(vUv+vec2(0.,px.y))-p, d=p-at(vUv-vec2(0.,px.y));
        vec3 n=normalize(cross(abs(r.z)<abs(l.z)?r:l, abs(u.z)<abs(d.z)?u:d));
        // two reaches: contact under cars and kerbs, then the volume of alleys and awnings
        float spin=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))*6.2831;
        float occ=0., wsum=0.;
        for(int ring=0;ring<2;ring++){
          float R=ring==0?.42:2.1; vec2 rad=R/(z*uProj.xy)*.5; rad*=min(1.,.16/max(rad.y,1e-5));
          for(int i=0;i<6;i++){
            float f=(float(i)+.5)/6., a=spin+float(i)*2.39996+float(ring)*1.7; vec2 o=vec2(cos(a),sin(a))*sqrt(f)*rad;
            if(length(o*uRes)<1.2) continue;
            vec3 v=at(vUv+o)-p; float dd=dot(v,v), c=max(0.,dot(v,n)-.012*z*.12-.015)*inversesqrt(dd+1e-4);
            float w=1.; occ+=w*c*clamp(1.-dd/(R*R*2.2),0.,1.); wsum+=w;
          }
        }
        float ao=1.-1.65*occ/max(wsum,1.);
        gl_FragColor=vec4(mix(clamp(ao,0.,1.),1.,smoothstep(90.,140.,z)));
      }`);
    this.blurMat = pass({ tAO: { value: null }, tDepth: { value: null }, uClip: { value: new THREE.Vector2() }, uRes: { value: new THREE.Vector2() } }, `
      uniform sampler2D tAO; uniform highp sampler2D tDepth; uniform vec2 uClip,uRes;
      float zAt(vec2 uv){ float d=texture2D(tDepth,uv).r; return uClip.x*uClip.y/(uClip.y-d*(uClip.y-uClip.x)); }
      void main(){ float z=zAt(vUv), s=0., w=0.;
        for(int y=-2;y<=1;y++) for(int x=-2;x<=1;x++){ vec2 uv=vUv+(vec2(x,y)+.5)/uRes; float k=1./(1.+abs(zAt(uv)-z)*14./(1.+z*.12)); s+=texture2D(tAO,uv).r*k; w+=k; }
        gl_FragColor=vec4(s/w); }`);
    this.downMat = pass({ tSrc: { value: null }, uPx: { value: new THREE.Vector2() }, uFirst: { value: 0 } }, `
      uniform sampler2D tSrc; uniform vec2 uPx; uniform float uFirst;
      vec3 s(vec2 o){ vec3 c=max(vec3(0.),texture2D(tSrc,vUv+o*uPx).rgb); return uFirst>.5 ? min(c,vec3(24.))/(1.+max(c.r,max(c.g,c.b))*.35) : c; }
      void main(){
        vec3 a=s(vec2(-1,-1))+s(vec2(1,-1))+s(vec2(-1,1))+s(vec2(1,1));
        vec3 b=s(vec2(-2,-2))+s(vec2(2,-2))+s(vec2(-2,2))+s(vec2(2,2));
        vec3 c=s(vec2(0,-2))+s(vec2(-2,0))+s(vec2(2,0))+s(vec2(0,2));
        vec3 o=a*.125+b*.03125+c*.0625+s(vec2(0))*.125;
        if(uFirst>.5){ float l=max(o.r,max(o.g,o.b)); o*=smoothstep(.62,1.9,l); }
        gl_FragColor=vec4(o,1.); }`);
    this.upMat = pass({ tSrc: { value: null }, uPx: { value: new THREE.Vector2() }, uGain: { value: 1 } }, `
      uniform sampler2D tSrc; uniform vec2 uPx; uniform float uGain;
      void main(){ vec3 c=texture2D(tSrc,vUv).rgb*4.;
        for(int i=0;i<4;i++){ vec2 o=i==0?vec2(1,0):i==1?vec2(-1,0):i==2?vec2(0,1):vec2(0,-1); c+=2.*texture2D(tSrc,vUv+o*uPx).rgb; o=i==0?vec2(1,1):i==1?vec2(-1,1):i==2?vec2(1,-1):vec2(-1,-1); c+=texture2D(tSrc,vUv+o*uPx).rgb; }
        gl_FragColor=vec4(c*.0625*uGain,1.); }`, { blending: THREE.AdditiveBlending, transparent: true });
  }
  resize(w, h) {
    if (this.w === w && this.h === h) return; this.w = w; this.h = h;
    const hw = Math.max(2, w >> 1), hh = Math.max(2, h >> 1);
    this.ao.setSize(hw, hh); this.aoSoft.setSize(hw, hh);
    this.levels.forEach((t, i) => t.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
  }
  blit(renderer, mat, to) { this.quad.material = mat; renderer.setRenderTarget(to); renderer.render(this.scene, this.cam); }
  run(renderer, rt, cam, out) {
    this.resize(rt.width, rt.height);
    const auto = renderer.autoClear; renderer.autoClear = false;
    const p = cam.projectionMatrix.elements;
    if (this.on.ao && rt.depthTexture) {
      const u = this.aoMat.uniforms, b = this.blurMat.uniforms;
      u.tDepth.value = b.tDepth.value = rt.depthTexture; u.uProj.value.set(1 / p[0], 1 / p[5], 0, 0);
      u.uClip.value.set(cam.near, cam.far); b.uClip.value.copy(u.uClip.value); u.uRes.value.set(this.ao.width, this.ao.height); b.uRes.value.copy(u.uRes.value);
      this.blit(renderer, this.aoMat, this.ao); b.tAO.value = this.ao.texture; this.blit(renderer, this.blurMat, this.aoSoft);
    }
    if (this.on.bloom) {
      let src = rt.texture, w = rt.width, h = rt.height; const L = this.levels, d = this.downMat.uniforms;
      L.forEach((t, i) => { d.tSrc.value = src; d.uPx.value.set(1 / w, 1 / h); d.uFirst.value = i ? 0 : 1; this.blit(renderer, this.downMat, t); src = t.texture; w = t.width; h = t.height; });
      const u = this.upMat.uniforms;
      for (let i = L.length - 1; i > 0; i--) { u.tSrc.value = L[i].texture; u.uPx.value.set(1 / L[i].width, 1 / L[i].height); u.uGain.value = .92; this.blit(renderer, this.upMat, L[i - 1]); }
    }
    renderer.autoClear = auto;
    out.tAO.value = this.aoSoft.texture; out.tBloom.value = this.levels[0].texture;
    out.uHD.value.set(this.on.ao && rt.depthTexture ? 1 : 0, this.on.bloom ? .16 : 0);
  }
}
