/* City lights from the air. Up in the fast-travel sky the island at night is
   a dark slab: the street lamps' pools are too small to read from 300 m and the
   lit windows are too fine. This is one Points cloud, only drawn during the
   trip, that reads the city back as light: sodium dots strung along every
   lane, a hot point on every lamp head, windows scattered up each building's
   walls (tungsten, cool white, a TV's blue, the odd pink or teal neon) and a red
   blinker on the tall roofs. It fades in with height and with the dark, and
   ignores the haze so the grid punches through. */
import * as THREE from "three";
import { lanePoint } from "./world.js?v=dev";

const SODIUM = [1.0, 0.62, 0.26], LAMP = [1.0, 0.78, 0.48];
const WINDOWS = [[1.0, 0.78, 0.5], [1.0, 0.86, 0.62], [0.82, 0.9, 1.0], [0.55, 0.7, 1.0], [1.0, 0.42, 0.72], [0.38, 1.0, 0.92]];

export class CityLights {
  constructor(scene, world) {
    this.scene = scene; this.world = world; this.points = null; this.on = 0;
  }
  build() {
    const W = this.world, pos = [], col = [], size = [], seed = [];
    let s = 1987; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const put = (x, y, z, c, sz, sd = rnd() * 0.97) => { pos.push(x, y, z); col.push(c[0], c[1], c[2]); size.push(sz); seed.push(sd); };
    // streets: sodium every few metres down each lane
    for (const l of W.lanes || []) for (let d = 0; d <= l.L; d += 7) {
      const p = lanePoint(l, d); put(p.x, W.heightAt(p.x, p.z) + 0.6, p.z, SODIUM, 26 + rnd() * 10);
    }
    // the lamps themselves: brighter, bigger
    for (const L of (W.props && W.props.lamps) || []) {
      const a = Math.atan2(L.dx, L.dz), x = L.x + Math.sin(a) * 1.5, z = L.z + Math.cos(a) * 1.5;
      put(x, W.heightAt(L.x, L.z) + 6.8, z, LAMP, 42 + rnd() * 14);
    }
    // windows: up every wall, floor by floor, a share of them lit
    for (const b of (W.map && W.map.buildings) || []) {
      const P = b.pts; if (!P || P.length < 3) continue;
      let cx = 0, cz = 0; for (const p of P) { cx += p.x; cz += p.z; } cx /= P.length; cz /= P.length;
      const y0 = W.heightAt(cx, cz), h = b.h || 8, floors = Math.max(1, Math.floor(h / 3.3));
      const lit = 0.22 + rnd() * 0.3, warm = rnd() < 0.7;
      for (let i = 0; i < P.length; i++) {
        const A = P[i], B = P[(i + 1) % P.length], ex = B.x - A.x, ez = B.z - A.z, len = Math.hypot(ex, ez); if (len < 1) continue;
        let nx = ez / len, nz = -ex / len; if ((A.x + ex / 2 - cx) * nx + (A.z + ez / 2 - cz) * nz < 0) { nx = -nx; nz = -nz; }
        for (let f = 0; f < floors; f++) for (let u = 1.6; u < len - 1; u += 3.2) {
          if (rnd() > lit) continue;
          const r = rnd(), c = r < 0.08 ? WINDOWS[4 + (rnd() < 0.5 ? 1 : 0)] : r < 0.2 ? WINDOWS[3] : warm ? WINDOWS[r < 0.6 ? 0 : 1] : WINDOWS[2];
          put(A.x + ex * (u / len) + nx * 0.35, y0 + 1.7 + f * 3.3, A.z + ez * (u / len) + nz * 0.35, c, 16 + rnd() * 8);
        }
      }
      if (h > 22) put(cx, y0 + h + 1.2, cz, [1.0, 0.12, 0.08], 70, 0.985 + rnd() * 0.014);   // aviation blinker
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute("size", new THREE.Float32BufferAttribute(size, 1));
    g.setAttribute("seed", new THREE.Float32BufferAttribute(seed, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uOn: { value: 0 }, uTime: { value: 0 }, uScale: { value: 60 } },
      vertexShader: `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        attribute vec3 color; attribute float size, seed;
        uniform float uOn, uTime, uScale; varying vec3 vC; varying float vA;
        void main(){
          vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
          float d = -mv.z;
          gl_PointSize = clamp(size * uScale / max(d, 1.0), 1.6, 12.0);
          float tw = seed > 0.98 ? step(0.62, fract(uTime * 0.9 + seed * 37.0)) : 0.82 + 0.18 * sin(uTime * (0.7 + seed * 2.6) + seed * 61.0);
          vA = uOn * tw * smoothstep(30.0, 110.0, d); vC = color;
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `
        #include <common>
        #include <logdepthbuf_pars_fragment>
        varying vec3 vC; varying float vA;
        void main(){
          #include <logdepthbuf_fragment>
          vec2 q = gl_PointCoord - 0.5; float r = dot(q, q) * 4.0; if (r > 1.0) discard;
          float a = exp(-r * 4.0) * (1.0 - r) + 0.5 * exp(-r * 22.0);
          gl_FragColor = vec4(vC * vC * a * vA * 1.25, 1.0);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false
    });
    const pts = new THREE.Points(g, mat); pts.frustumCulled = false; pts.renderOrder = 3; pts.visible = false;
    this.scene.add(pts); this.points = pts;
  }
  // k: how much (night x altitude), t: time, h: viewport height in px
  set(k, t, h) {
    if (k > 0.01 && !this.points) this.build();
    if (!this.points) return;
    this.on += (k - this.on) * 0.2;
    const u = this.points.material.uniforms; u.uOn.value = this.on; u.uTime.value = t; u.uScale.value = (h || 720) / 12;
    this.points.visible = this.on > 0.01;
  }
}
