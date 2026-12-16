/* The one WebGL view behind every screen: starfield for the sky, a slowly turning preview in the planet maker,
   and the full planet with day and night once you load in. One context for the whole game (cheap on Chromebooks). */
import * as THREE from '../vendor/three/three.module.min.js';
import { PLANET } from './data.js';
import { buildChunks } from './planet.js';

const R = PLANET.radius;
const AXIAL_TILT = 0.38;

function glowTexture(stops) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [o, col] of stops) gr.addColorStop(o, col);
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function createView(canvas, { lite }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !lite, powerPreference: 'high-performance', alpha: false });
  renderer.setClearColor(0x04050a);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const basePR = Math.min(window.devicePixelRatio || 1, lite ? 1 : 1.5);
  let scale = lite ? 0.85 : 1;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 1, 200000);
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
  const terrainMat = new THREE.MeshLambertMaterial({ vertexColors: true });

  function disposePlanet() {
    if (!planet) return;
    planet.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material !== terrainMat) { o.material.map?.dispose?.(); o.material.dispose(); } });
    world.remove(planet.group); planet = null;
  }

  function atmosphere(color, radius) {
    return new THREE.Mesh(new THREE.SphereGeometry(radius, lite ? 48 : 72, lite ? 32 : 48), new THREE.ShaderMaterial({
      side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uSun: { value: sunDir }, uColor: { value: new THREE.Color(...color) } },
      vertexShader: 'varying vec3 vN; varying vec3 vW; void main(){ vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'uniform vec3 uSun; uniform vec3 uColor; varying vec3 vN; varying vec3 vW; void main(){ vec3 v = normalize(cameraPosition - vW); float rim = pow(1. - abs(dot(v, -vN)), 3.0); float day = smoothstep(-0.35, 0.5, dot(-vN, uSun)); gl_FragColor = vec4(uColor * rim * (0.15 + 1.3 * day), rim * (0.2 + day)); }',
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
    if (T.atmo) { atmo = atmosphere(T.atmo, R * 1.07); group.add(atmo); }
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
    planet = { group, meshes, ocean, atmo, mark, terrain };
  }

  // ---- camera: orbit from space, settle toward the horizon near the ground ----
  const cam = { lat: 0.2, lon: 0, heading: 0, alt: R * 2.6, mode: 'sky', spin: 0 };
  const tmp = new THREE.Vector3(), up = new THREE.Vector3(), east = new THREE.Vector3(), north = new THREE.Vector3(), fwd = new THREE.Vector3(), look = new THREE.Vector3();
  const minAlt = 18, maxAlt = R * 5;

  function focus(dir, alt) {
    // dir is in planet-local space; turn into lat/lon
    cam.lat = Math.asin(Math.max(-1, Math.min(1, dir[1])));
    cam.lon = Math.atan2(dir[0], dir[2]);
    if (alt) cam.alt = alt;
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
    const t = Math.max(0, Math.min(1, Math.log(cam.alt / minAlt) / Math.log(1400 / minAlt)));
    const tilt = (12 + 72 * t) * Math.PI / 180;
    look.copy(up).multiplyScalar(-Math.sin(tilt)).addScaledVector(fwd, Math.cos(tilt));
    const wq = planet.group.getWorldQuaternion(new THREE.Quaternion());
    look.applyQuaternion(wq);
    camera.up.copy(up).applyQuaternion(wq);
    camera.lookAt(tmp.add(look));
    camera.near = Math.max(0.5, cam.alt * 0.04);
    camera.far = cam.alt + R * 4 + 100000;
    camera.updateProjectionMatrix();
  }

  // move: dx/dy are screen-ish units (1 = a fair push), scaled by altitude so it feels the same near and far
  function move(dx, dy) {
    const k = Math.min(1.2, (cam.alt + 40) / R) * 0.9;
    const s = Math.sin(cam.heading), c = Math.cos(cam.heading);
    const dn = (dy * c - dx * s) * k, de = (dy * s + dx * c) * k;
    cam.lat = Math.max(-1.5, Math.min(1.5, cam.lat + dn));
    cam.lon += de / Math.max(0.05, Math.cos(cam.lat));
  }
  const zoom = (f) => { cam.alt = Math.max(minAlt, Math.min(maxAlt, cam.alt * f)); };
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
      if (planet.mark) { const s = 0.75 + 0.25 * Math.sin(performance.now() / 500); planet.mark.children[0].material.opacity = 0.4 * s + 0.15; }
    } else placeCamera();
    renderer.render(scene, camera);
  }

  // Founders (and later, creatures): small glowing bodies placed in planet space each frame
  const actorGeo = new THREE.SphereGeometry(1.6, 12, 8);
  function setActors(n, color = 0xffb066) {
    if (!planet) return [];
    for (const a of planet.actors || []) { planet.group.remove(a); a.children[0]?.material.dispose(); a.material.dispose(); }
    planet.actors = [];
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(actorGeo, new THREE.MeshBasicMaterial({ color }));
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, blending: THREE.AdditiveBlending, depthWrite: false, color }));
      halo.scale.setScalar(14); m.add(halo);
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

  const stats = () => ({ fps: Math.round(1 / ema), scale: Math.round(scale * 100), calls: renderer.info.render.calls, tris: renderer.info.render.triangles });

  return {
    setPlanet, disposePlanet, setActors, frame, focus, move, zoom, turn, setSun, stats, daylight,
    get mode() { return cam.mode; }, set mode(m) { cam.mode = m; if (m === 'play' && planet) planet.group.rotation.y = 0; },
    get cam() { return cam; }, get planet() { return planet; }, get sunPhase() { return sunPhase; },
  };
}
