/* The one WebGL view behind every screen: starfield for the sky, a slowly turning preview in the planet maker,
   and the full planet with day and night once you load in. One context for the whole game (cheap on Chromebooks). */
import * as THREE from '../vendor/three/three.module.min.js';
import { PLANET } from './data.js';
import { buildChunks, surfaceFrameAt } from './planet.js';

const R = PLANET.radius;
const AXIAL_TILT = 0.38;

function glowTexture(stops) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [o, col] of stops) gr.addColorStop(o, col);
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

const reduceMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export function createView(canvas, { lite }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !lite, powerPreference: 'high-performance', alpha: false, logarithmicDepthBuffer: true });
  renderer.setClearColor(0x04050a);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const basePR = Math.min(window.devicePixelRatio || 1, lite ? 1 : 1.5);
  let scale = lite ? 0.85 : 1;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.05, 200000);
  camera.position.set(0, 0, R * 4);

  // Stars
  {
    const n = lite ? 1600 : 4000, p = new Float32Array(n * 3), c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u), d = 90000;
      p[i * 3] = s * Math.cos(th) * d; p[i * 3 + 1] = u * d; p[i * 3 + 2] = s * Math.sin(th) * d;
      const w = 0.55 + Math.random() * 0.45, warm = Math.random();
      c[i * 3] = w * (warm > 0.8 ? 1 : 0.85); c[i * 3 + 1] = w * 0.9; c[i * 3 + 2] = w * (warm < 0.2 ? 1 : 0.85);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size: lite ? 1.6 : 1.8, sizeAttenuation: false, vertexColors: true, depthWrite: false })));
  }

  // Sun
  const sunDir = new THREE.Vector3(1, 0.2, 0.4).normalize();
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
  const ambient = new THREE.AmbientLight(0x5c6f9a, 0.22);
  scene.add(sun, ambient);
  const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture([[0, 'rgba(255,248,230,1)'], [0.15, 'rgba(255,220,160,.9)'], [0.4, 'rgba(255,150,60,.25)'], [1, 'rgba(255,120,40,0)']]), depthWrite: false, blending: THREE.AdditiveBlending }));
  sunSprite.scale.setScalar(16000);
  scene.add(sunSprite);

  const world = new THREE.Group();
  scene.add(world);
  let planet = null;   // { group, chunks:[mesh], ocean, atmo, beacon, terrain }
  // Coarse planet terrain. Near the camera a finer patch takes over (see detail below); the coarse mesh cuts a
  // round hole there so the two don't fight.
  const clip = { dir: { value: new THREE.Vector3(0, 1, 0) }, cos: { value: 2 } };
  // seasons on the ground: winter snow creeps toward the equator and down the slopes in whichever half of the
  // planet is in winter; leaves turn in autumn. x/y: winter in the north/south (0..1), z/w: autumn north/south.
  const seasonU = { sea: { value: new THREE.Vector4() }, kind: { value: new THREE.Vector2() }, R: { value: R } };
  const SEASON_GLSL = `
    float sl = vLocal.y / length(vLocal), alt = length(vLocal) - uR;
    float win = sl > 0. ? uSea.x : uSea.y, aut = sl > 0. ? uSea.z : uSea.w;
    if (alt > 1.5 && uKind.x > 0.) {
      float cold = abs(sl) - (0.82 - 0.38 * win) + (alt - (190. - 120. * win)) / 260.;
      float snow = smoothstep(0., 0.08, cold) * uKind.x * step(0.02, win + step(0.7, abs(sl)));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.92, 0.95), snow * 0.85);
    }
    float leaf = step(diffuseColor.b * 1.15, diffuseColor.g) * step(diffuseColor.r, diffuseColor.g) * smoothstep(0.15, 0.35, abs(sl)) * (1. - smoothstep(0.6, 0.75, abs(sl)));
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.55, 0.95, 0.55), leaf * aut * uKind.y * 0.6);`;
  const withSeasons = (sh) => {
    sh.uniforms.uSea = seasonU.sea; sh.uniforms.uKind = seasonU.kind; sh.uniforms.uR = seasonU.R;
    if (!sh.vertexShader.includes('vLocal = position')) sh.vertexShader = 'varying vec3 vLocal;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocal = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + SEASON_GLSL);
    sh.fragmentShader = (sh.fragmentShader.includes('varying vec3 vLocal;') ? '' : 'varying vec3 vLocal;\n') + 'uniform vec4 uSea; uniform vec2 uKind; uniform float uR;\n' + sh.fragmentShader;
  };
  const terrainMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  terrainMat.onBeforeCompile = (sh) => {
    sh.uniforms.uClipDir = clip.dir; sh.uniforms.uClipCos = clip.cos;
    sh.vertexShader = 'varying vec3 vLocal;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocal = position;');
    sh.fragmentShader = 'uniform vec3 uClipDir; uniform float uClipCos; varying vec3 vLocal;\n' + sh.fragmentShader.replace('void main() {', 'void main() {\nif (dot(normalize(vLocal), uClipDir) > uClipCos) discard;');
    withSeasons(sh);
  };
  const patchMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  patchMat.onBeforeCompile = withSeasons;
  const SEASON_KIND = { temperate: [1, 1], ocean: [0.7, 0.5], ice: [0, 0], desert: [0, 0], volcanic: [0, 0], moon: [0, 0] };
  // months since landing, on the sim's calendar: in the north, summer peaks at month 4.5, autumn ~7.5, winter ~10.5
  function setSeason(months, typeId) {
    const k = SEASON_KIND[typeId] || [0, 0], a = ((months % 12) / 12) * Math.PI * 2, W = (10.5 / 12) * Math.PI * 2, A = (7.5 / 12) * Math.PI * 2;
    const wn = Math.max(0, Math.cos(a - W)), ws = Math.max(0, Math.cos(a - W + Math.PI)), an = Math.max(0, Math.cos(a - A)), as = Math.max(0, Math.cos(a - A + Math.PI));
    seasonU.sea.value.set(wn * wn, ws * ws, an * an, as * as); seasonU.kind.value.set(k[0], k[1]);
  }

  function disposePlanet() {
    if (!planet) return;
    planet.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material !== terrainMat && o.material !== patchMat) { o.material.map?.dispose?.(); o.material.dispose(); } });
    world.remove(planet.group); planet = null; clip.cos.value = 2;
  }

  function atmosphere(color, radius) {
    return new THREE.Mesh(new THREE.SphereGeometry(radius, lite ? 48 : 72, lite ? 32 : 48), new THREE.ShaderMaterial({
      side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uSun: { value: sunDir }, uColor: { value: new THREE.Color(...color) } },
      vertexShader: '#include <common>\n#include <logdepthbuf_pars_vertex>\nvarying vec3 vN; varying vec3 vW; void main(){ vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;\n#include <logdepthbuf_vertex>\n}',
      fragmentShader: '#include <logdepthbuf_pars_fragment>\nuniform vec3 uSun; uniform vec3 uColor; varying vec3 vN; varying vec3 vW; void main(){\n#include <logdepthbuf_fragment>\nvec3 v = normalize(cameraPosition - vW); float rim = pow(1. - abs(dot(v, -vN)), 3.0); float day = smoothstep(-0.35, 0.5, dot(-vN, uSun)); gl_FragColor = vec4(uColor * rim * (0.15 + 1.3 * day), rim * (0.2 + day)); }',
    }));
  }

  // Build a planet. perFace: chunks per cube face edge (1 = preview, 2 = lite, 3 = full).
  async function setPlanet(terrain, { perFace, onProgress, beacon }) {
    const chunks = await buildChunks(terrain, perFace, onProgress);
    disposePlanet();
    const group = new THREE.Group();
    group.rotation.z = AXIAL_TILT * 0.25;
    const meshes = [];
    for (const c of chunks) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(c.position, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(c.normal, 3));
      g.setAttribute('color', new THREE.BufferAttribute(c.color, 3));
      g.setIndex(new THREE.BufferAttribute(c.index, 1));
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(...c.center), c.radius);
      const m = new THREE.Mesh(g, terrainMat);
      m.userData.dir = new THREE.Vector3(...c.center).normalize();
      m.userData.ang = Math.asin(Math.min(1, c.radius / R));
      meshes.push(m); group.add(m);
    }
    const T = terrain.type;
    let ocean = null, atmo = null, mark = null;
    if (terrain.hasSea) {
      const mat = T.glow
        ? new THREE.MeshBasicMaterial({ color: new THREE.Color(...T.ocean) })
        : new THREE.MeshPhongMaterial({ color: new THREE.Color(...T.ocean), specular: 0x6688aa, shininess: 60, transparent: true, opacity: 0.86 });
      ocean = new THREE.Mesh(new THREE.SphereGeometry(R, perFace === 1 ? 48 : lite ? 80 : 128, perFace === 1 ? 32 : lite ? 56 : 88), mat);
      group.add(ocean);
    }
    if (T.atmo) { atmo = atmosphere(T.atmo, R * 1.1); group.add(atmo); }
    if (beacon) {
      const d = new THREE.Vector3(...beacon);
      const ground = terrain.groundAt(d.x, d.y, d.z);
      mark = new THREE.Group();
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 4, 260, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      beam.position.y = 130;
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture([[0, 'rgba(255,210,140,1)'], [0.3, 'rgba(255,140,40,.6)'], [1, 'rgba(255,100,20,0)']]), blending: THREE.AdditiveBlending, depthWrite: false }));
      halo.scale.setScalar(70); halo.position.y = 6;
      mark.add(beam, halo);
      mark.position.copy(d).multiplyScalar(ground);
      mark.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
      group.add(mark);
    }
    world.add(group);
    const detail = perFace > 1 ? makeDetail(terrain, group) : null;
    planet = { group, meshes, ocean, atmo, mark, terrain, detail };
  }

  /* ---- close-up ground: a fine patch (DETAIL_N quads at DETAIL_STEP metres) built around the point under the
     camera when it comes low, a few rows per frame so it never stalls. The coarse terrain cuts a hole for it. ---- */
  const DETAIL_N = 160, DETAIL_STEP = 3, DETAIL_ALT = 700;
  function makeDetail(terrain, group) {
    const N = DETAIL_N, W = N + 1, G = N + 3, half = (N / 2) * DETAIL_STEP;
    const geo = new THREE.BufferGeometry();
    const index = new Uint16Array(N * N * 6);
    { let k = 0; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * W + i, b = a + 1, c = a + W + 1, e = a + W; index[k++] = a; index[k++] = b; index[k++] = c; index[k++] = a; index[k++] = c; index[k++] = e; } }
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    const mesh = new THREE.Mesh(geo, patchMat);
    mesh.visible = false; mesh.frustumCulled = false;
    group.add(mesh);
    const P = new Float32Array(G * G * 3), H = new Float32Array(G * G), d = [0, 0, 0], f = { up: [0, 0, 0], east: [0, 0, 0], north: [0, 0, 0] };
    let job = null, center = null;
    function start(c) {
      surfaceFrameAt(c, f);
      job = { c: [c.x, c.y, c.z], row: 0, up: f.up.slice(), east: f.east.slice(), north: f.north.slice() };
    }
    function step(budgetMs) {
      const t0 = performance.now();
      while (job.row < G && performance.now() - t0 < budgetMs) {
        const j = job.row++;
        for (let i = 0; i < G; i++) {
          const u = ((i - 1) - N / 2) * DETAIL_STEP / R, v = ((j - 1) - N / 2) * DETAIL_STEP / R;
          d[0] = job.up[0] + job.east[0] * u + job.north[0] * v; d[1] = job.up[1] + job.east[1] * u + job.north[1] * v; d[2] = job.up[2] + job.east[2] * u + job.north[2] * v;
          const l = Math.hypot(d[0], d[1], d[2]); d[0] /= l; d[1] /= l; d[2] /= l;
          const h = terrain.height(d[0], d[1], d[2]), r = R + terrain.metres(h), o = (j * G + i) * 3;
          P[o] = d[0] * r; P[o + 1] = d[1] * r; P[o + 2] = d[2] * r; H[j * G + i] = h;
        }
      }
      if (job.row < G) return;
      // all rows in: normals, colours, swap in
      const pos = new Float32Array(W * W * 3), nor = new Float32Array(W * W * 3), col = new Float32Array(W * W * 3);
      for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
        const g = (j + 1) * G + i + 1, o = (j * W + i) * 3;
        pos[o] = P[g * 3]; pos[o + 1] = P[g * 3 + 1]; pos[o + 2] = P[g * 3 + 2];
        const L = (g - 1) * 3, Rr = (g + 1) * 3, D = (g - G) * 3, U = (g + G) * 3;
        const ax = P[Rr] - P[L], ay = P[Rr + 1] - P[L + 1], az = P[Rr + 2] - P[L + 2], bx = P[U] - P[D], by = P[U + 1] - P[D + 1], bz = P[U + 2] - P[D + 2];
        let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
        nor[o] = nx; nor[o + 1] = ny; nor[o + 2] = nz;
        const pl = Math.hypot(pos[o], pos[o + 1], pos[o + 2]), ux = pos[o] / pl, uy = pos[o + 1] / pl, uz = pos[o + 2] / pl;
        // slope scaled to match the coarse mesh's colouring (its quads are wider)
        terrain.color(H[g], ux, uy, uz, (1 - (nx * ux + ny * uy + nz * uz)) * 6, col, o);
      }
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      center = job.c; job = null;
      clip.dir.value.set(...center);
      mesh.visible = true;
    }
    const v = new THREE.Vector3();
    return {
      mesh,
      update(up, alt) {
        const near = alt < DETAIL_ALT;
        if (job) step(lite ? 4 : 6);
        if (!near) { mesh.visible = false; clip.cos.value = 2; return; }
        // rebuild when the camera has drifted a quarter of the patch away from its centre
        if (!job && (!center || Math.acos(Math.min(1, up.x * center[0] + up.y * center[1] + up.z * center[2])) * R > half * 0.25)) start(v.copy(up));
        if (center && mesh.visible) clip.cos.value = Math.cos((half * 0.85) / R);
      },
      dispose() { geo.dispose(); },
    };
  }

  // ---- camera: orbit from space, settle toward the horizon near the ground ----
  const cam = { lat: 0.2, lon: 0, heading: 0, alt: R * 2.6, mode: 'sky', spin: 0 };
  const tmp = new THREE.Vector3(), up = new THREE.Vector3(), east = new THREE.Vector3(), north = new THREE.Vector3(), fwd = new THREE.Vector3(), look = new THREE.Vector3();
  const minAlt = 1.4, maxAlt = R * 5;   // down to a creature's eye height, out to the whole planet

  function focus(dir, alt) {
    // dir is in planet-local space; turn into lat/lon
    cam.lat = Math.asin(Math.max(-1, Math.min(1, dir[1])));
    cam.lon = Math.atan2(dir[0], dir[2]);
    if (alt) { cam.alt = alt; goal = alt; lastAlt = alt; }
  }

  function placeCamera() {
    if (cam.mode === 'sky') {
      camera.position.set(Math.sin(cam.spin) * 9000, 1800, Math.cos(cam.spin) * 9000);
      camera.up.set(0, 1, 0); camera.lookAt(0, 0, 0); return;
    }
    if (cam.mode === 'preview') {
      camera.position.set(R * 2.9, R * 0.5, 0); camera.up.set(0, 1, 0); camera.lookAt(0, -R * 0.08, R * 0.95); return;
    }
    const cl = Math.cos(cam.lat);
    up.set(Math.sin(cam.lon) * cl, Math.sin(cam.lat), Math.cos(cam.lon) * cl);
    east.set(Math.cos(cam.lon), 0, -Math.sin(cam.lon));
    north.crossVectors(up, east).normalize();
    fwd.copy(north).multiplyScalar(Math.cos(cam.heading)).addScaledVector(east, Math.sin(cam.heading));
    const g = planet ? planet.terrain.groundAt(up.x, up.y, up.z) : R;
    cam.alt = Math.max(minAlt, Math.min(maxAlt, cam.alt));
    tmp.copy(up).multiplyScalar(g + cam.alt);
    planet.group.localToWorld(tmp);
    camera.position.copy(tmp);
    // tilt: straight down from orbit, toward the horizon near the ground
    const t = Math.max(0, Math.min(1, Math.log(cam.alt / 4) / Math.log(2200 / 4)));
    const tilt = (12 + 72 * t) * Math.PI / 180;
    look.copy(up).multiplyScalar(-Math.sin(tilt)).addScaledVector(fwd, Math.cos(tilt));
    const wq = planet.group.getWorldQuaternion(new THREE.Quaternion());
    look.applyQuaternion(wq);
    camera.up.copy(up).applyQuaternion(wq);
    camera.lookAt(tmp.add(look));
    camera.near = Math.max(0.05, cam.alt * 0.02);
    camera.far = cam.alt + R * 4 + 100000;
    camera.updateProjectionMatrix();
  }

  // move: dx/dy are screen-ish units (1 = a fair push), scaled by altitude so it feels the same near and far
  function move(dx, dy) {
    const k = Math.min(1.2, (cam.alt + 3) / R) * 0.9;
    const s = Math.sin(cam.heading), c = Math.cos(cam.heading);
    const dn = (dy * c - dx * s) * k, de = (dy * s + dx * c) * k;
    cam.lat = Math.max(-1.5, Math.min(1.5, cam.lat + dn));
    cam.lon += de / Math.max(0.05, Math.cos(cam.lat));
  }
  // zoom eases toward a goal altitude in log space, so a scroll from orbit to the ground feels like a glide
  let goal = cam.alt, lastAlt = cam.alt, fly = null;
  const zoom = (f) => { if (fly) { goal = fly.b.alt; fly = null; } goal = Math.max(minAlt, Math.min(maxAlt, goal * f)); };
  // a flight to a new spot: rises over long distances, then settles in, eased at both ends
  function flyTo(to, sec = 1) {
    if (reduceMotion()) sec = Math.min(sec, 0.15);   // a quick cut, not a long swoop
    const a = { lat: cam.lat, lon: cam.lon, alt: cam.alt };
    let dl = to.lon - a.lon; while (dl > Math.PI) dl -= 2 * Math.PI; while (dl < -Math.PI) dl += 2 * Math.PI;
    const b = { lat: to.lat, lon: a.lon + dl, alt: Math.max(minAlt, Math.min(maxAlt, to.alt)) };
    const arc = Math.acos(Math.max(-1, Math.min(1, Math.sin(a.lat) * Math.sin(b.lat) + Math.cos(a.lat) * Math.cos(b.lat) * Math.cos(dl)))) * R;
    const peak = Math.max(a.alt, b.alt, arc * 0.7);
    fly = { a, b, t: 0, d: Math.max(0.35, Math.min(1.6, sec * (0.6 + Math.log10(2 + arc / 50) * 0.35))), peak };
  }
  function stepCam(dt) {
    if (cam.alt !== lastAlt) { goal = cam.alt; fly = null; }   // moved from outside (a restore, a follow)
    if (fly) {
      fly.t += dt; const u = Math.min(1, fly.t / fly.d), e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      cam.lat = fly.a.lat + (fly.b.lat - fly.a.lat) * e; cam.lon = fly.a.lon + (fly.b.lon - fly.a.lon) * e;
      // altitude: log-space blend, lifted toward the peak in the middle of the flight
      const la = Math.log(fly.a.alt), lb = Math.log(fly.b.alt), lp = Math.log(fly.peak), lift = Math.sin(Math.PI * e);
      const base = la + (lb - la) * e; cam.alt = Math.exp(base + Math.max(0, lp - Math.max(la, lb)) * lift);
      if (u >= 1) { cam.alt = fly.b.alt; fly = null; }
      goal = cam.alt;
    } else if (Math.abs(Math.log(goal / cam.alt)) > 0.002) cam.alt *= Math.pow(goal / cam.alt, 1 - Math.exp(-dt * 11));
    else cam.alt = goal;
    lastAlt = cam.alt;
  }
  const turn = (a) => { cam.heading += a; };

  // ---- time of day ----
  let sunPhase = 0.15;
  function setSun(phase) {
    sunPhase = phase;
    const a = phase * Math.PI * 2;
    sunDir.set(Math.cos(a), Math.sin(AXIAL_TILT) * 0.6, Math.sin(a)).normalize();
    sun.position.copy(sunDir).multiplyScalar(10);
    sunSprite.position.copy(sunDir).multiplyScalar(60000);
  }
  setSun(sunPhase);

  // ---- frame ----
  const frustumDir = new THREE.Vector3();
  let w = 0, h = 0, ema = 1 / 60, slowFor = 0, fastFor = 0;
  function resize() {
    const cw = canvas.clientWidth || innerWidth, ch = canvas.clientHeight || innerHeight;
    if (cw === w && ch === h) return;
    w = cw; h = ch;
    renderer.setPixelRatio(basePR * scale);
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  function governor(dt) {
    ema += (dt - ema) * 0.05;
    if (ema > 1 / 28) { slowFor += dt; fastFor = 0; } else if (ema < 1 / 55) { fastFor += dt; slowFor = 0; } else { slowFor = fastFor = 0; }
    if (slowFor > 1.5 && scale > 0.5) { scale = Math.max(0.5, scale - 0.1); slowFor = 0; renderer.setPixelRatio(basePR * scale); renderer.setSize(w, h, false); }
    if (fastFor > 5 && scale < (lite ? 0.9 : 1)) { scale = Math.min(lite ? 0.9 : 1, scale + 0.05); fastFor = 0; renderer.setPixelRatio(basePR * scale); renderer.setSize(w, h, false); }
  }

  function frame(dt) {
    resize();
    governor(dt);
    if (cam.mode === 'sky') cam.spin += dt * 0.02;
    if (planet && cam.mode === 'preview') planet.group.rotation.y += dt * 0.12;
    world.visible = !!planet && cam.mode !== 'sky';
    if (planet && cam.mode !== 'sky') {
      stepCam(Math.min(dt, 0.1));
      placeCamera();
      // horizon culling: skip chunks on the far side of the planet
      const d = camera.position.length();
      const horizon = Math.acos(Math.min(1, (R - 150) / d));
      frustumDir.copy(camera.position).normalize();
      const wq = planet.group.getWorldQuaternion(new THREE.Quaternion());
      for (const m of planet.meshes) {
        tmp.copy(m.userData.dir).applyQuaternion(wq);
        m.visible = Math.acos(Math.max(-1, Math.min(1, tmp.dot(frustumDir)))) < horizon + m.userData.ang + 0.05;
      }
      if (planet.detail) planet.detail.update(up, cam.alt);
      if (planet.mark) planet.mark.visible = cam.alt > 140;
      if (planet.mark) { const s = 0.75 + 0.25 * Math.sin(performance.now() / 500); planet.mark.children[0].material.opacity = 0.4 * s + 0.15; }
    } else placeCamera();
    renderer.render(scene, camera);
  }

  // Founders (and later, creatures): small glowing bodies placed in planet space each frame
  const actorGeo = new THREE.SphereGeometry(0.55, 14, 10);
  function setActors(n, color = 0xffb066) {
    if (!planet) return [];
    for (const a of planet.actors || []) { planet.group.remove(a); a.children[0]?.material.dispose(); a.material.dispose(); }
    planet.actors = [];
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(actorGeo, new THREE.MeshBasicMaterial({ color }));
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, blending: THREE.AdditiveBlending, depthWrite: false, color }));
      halo.scale.setScalar(4); m.add(halo);
      planet.group.add(m); planet.actors.push(m);
    }
    return planet.actors;
  }
  const haloTex = glowTexture([[0, 'rgba(255,230,190,1)'], [0.25, 'rgba(255,170,90,.55)'], [1, 'rgba(255,120,40,0)']]);

  // how lit the ground under the camera is: > 0 day, < 0 night
  function daylight() {
    if (!planet) return 1;
    const cl = Math.cos(cam.lat);
    tmp.set(Math.sin(cam.lon) * cl, Math.sin(cam.lat), Math.cos(cam.lon) * cl).applyQuaternion(planet.group.getWorldQuaternion(new THREE.Quaternion()));
    return tmp.dot(sunDir);
  }

  // how lit a planet-local direction is right now (> 0 day): the creatures' sense of day and night
  const wq0 = new THREE.Quaternion(), ld = new THREE.Vector3();
  function lightAt(d) {
    if (!planet) return 1;
    planet.group.getWorldQuaternion(wq0);
    return ld.set(d[0], d[1], d[2]).applyQuaternion(wq0).dot(sunDir);
  }
  // the camera in planet-local space
  const eye = () => (planet ? planet.group.worldToLocal(camera.position.clone()) : camera.position.clone());

  const stats = () => ({ fps: Math.round(1 / ema), scale: Math.round(scale * 100), calls: renderer.info.render.calls, tris: renderer.info.render.triangles });

  return {
    setPlanet, disposePlanet, setActors, frame, focus, move, zoom, turn, flyTo, get flying() { return !!fly; }, setSun, stats, daylight, lightAt, eye, camera,
    get mode() { return cam.mode; }, set mode(m) { cam.mode = m; if (m === 'play' && planet) planet.group.rotation.y = 0; },
    get cam() { return cam; }, setSeason, get planet() { return planet; }, get sunPhase() { return sunPhase; },
  };
}
