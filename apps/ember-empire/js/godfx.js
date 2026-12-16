/* What the player's hand looks like in the world: lightning, falling stars, the ground shaking.
   Everything here is short-lived. Effects live in the planet's own frame so they turn with it. */
import * as THREE from '../vendor/three/three.module.min.js';

const reduceMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export function createGodFx({ view, terrain, canvas }) {
  const live = [];
  const flashEl = document.createElement('div');
  flashEl.className = 'skyflash';
  canvas.after(flashEl);
  let flashA = 0, flashColor = '220,230,255', shakeT = 0, shakeAmp = 0;

  const at = (d, up = 0) => { const g = terrain.groundAt(d[0], d[1], d[2]) + up; return new THREE.Vector3(d[0] * g, d[1] * g, d[2] * g); };
  const eyeDist = (p) => { const e = view.eye(); const w = p.clone().applyMatrix4(view.planet.group.matrixWorld); return w.distanceTo(e); };
  const add = (obj, life, update) => { view.planet.group.add(obj); live.push({ obj, t: 0, life, update }); };
  // two unit vectors at right angles to `up`, for zig-zags and rings
  const sideOf = (up) => { const a = Math.abs(up.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0); const s = new THREE.Vector3().crossVectors(up, a).normalize(); return [s, new THREE.Vector3().crossVectors(up, s).normalize()]; };

  function bolt(d) {
    if (!view.planet) return;
    const base = at(d), up = base.clone().normalize(), [s1, s2] = sideOf(up);
    // a jagged main channel from the cloud base down, with two short forks
    const jag = (from, to, n, spread) => {
      const pts = [from.clone()], dirv = to.clone().sub(from);
      for (let i = 1; i < n; i++) pts.push(from.clone().addScaledVector(dirv, i / n).addScaledVector(s1, (Math.random() - 0.5) * spread).addScaledVector(s2, (Math.random() - 0.5) * spread));
      pts.push(to.clone()); return pts;
    };
    const tube = (pts, r) => { const path = new THREE.CurvePath(); for (let i = 1; i < pts.length; i++) path.add(new THREE.LineCurve3(pts[i - 1], pts[i])); return new THREE.TubeGeometry(path, pts.length * 3, r, 4, false); };
    const top = base.clone().addScaledVector(up, 460).addScaledVector(s1, (Math.random() - 0.5) * 80);
    const main = jag(top, base, 18, 70);
    const geos = [tube(main, 1.2)];
    for (const k of [6, 12]) { const a = main[k], b = a.clone().addScaledVector(up, -90 - Math.random() * 60).addScaledVector(s1, (Math.random() - 0.5) * 120).addScaledVector(s2, (Math.random() - 0.5) * 120); geos.push(tube(jag(a, b, 6, 30), 0.5)); }
    const geo = new THREE.BufferGeometry();
    { const pos = [], idx = []; let o = 0; for (const gg of geos) { const P = gg.attributes.position.array; for (let i = 0; i < P.length; i++) pos.push(P[i]); for (const x of gg.index.array) idx.push(x + o); o += P.length / 3; gg.dispose(); } geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); }
    const mat = new THREE.MeshBasicMaterial({ color: 0xe8eeff, transparent: true, opacity: 1, depthWrite: false });
    const m = new THREE.Mesh(geo, mat); m.renderOrder = 5;
    add(m, 0.45, (t) => { mat.opacity = t < 0.08 ? 1 : t < 0.14 ? 0.2 : t < 0.22 ? 0.9 : Math.max(0, 1 - (t - 0.22) / 0.23); });
    const dist = eyeDist(base);
    if (dist < 6000) { flashColor = '220,230,255'; flashA = Math.max(flashA, 0.35 * (1 - dist / 6000)); }
  }

  function meteor(d) {
    if (!view.planet) return;
    const base = at(d), up = base.clone().normalize(), [s1] = sideOf(up);
    const start = base.clone().addScaledVector(up, 2200).addScaledVector(s1, 1400);
    const fall = 1.6;
    const head = new THREE.Mesh(new THREE.SphereGeometry(9, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffd9a0 }));
    const trailMat = new THREE.MeshBasicMaterial({ color: 0xff9a4a, transparent: true, opacity: 0.55, depthWrite: false });
    const trail = new THREE.Mesh(new THREE.CylinderGeometry(2, 7, 1, 8, 1, true), trailMat);
    const g = new THREE.Group(); g.add(head); g.add(trail);
    const dirv = base.clone().sub(start).normalize();
    let boomed = false;
    add(g, fall + 4, (t) => {
      if (t < fall) {
        const k = t / fall, pos = start.clone().lerp(base, k * k);
        head.position.copy(pos);
        const len = 260 * Math.min(1, k * 3);
        trail.position.copy(pos.clone().addScaledVector(dirv, -len / 2));
        trail.scale.set(1, len, 1);
        trail.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dirv);
        return;
      }
      if (!boomed) {
        boomed = true; head.visible = false; trail.visible = false;
        const dist = eyeDist(base);
        flashColor = '255,214,170'; flashA = Math.max(flashA, 0.75 * Math.max(0.15, 1 - dist / 12000));
        shake(1.6, dist < 3000 ? 7 : 3);
        // a ring of dust rolling out, and a glow where it hit
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 48), new THREE.MeshBasicMaterial({ color: 0xb59a7a, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }));
        ring.position.copy(base.clone().addScaledVector(up, 2)); ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), up);
        const glow = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), new THREE.MeshBasicMaterial({ color: 0xffb070, transparent: true, opacity: 0.9, depthWrite: false }));
        glow.position.copy(base);
        add(ring, 3.5, (u) => { const r = 10 + u * 70; ring.scale.set(r, r, r); ring.material.opacity = 0.8 * (1 - u / 3.5); });
        add(glow, 2.5, (u) => { const r = 30 + u * 20; glow.scale.set(r, r * 0.6, r); glow.material.opacity = 0.9 * (1 - u / 2.5); });
      }
    });
  }

  function shake(sec, amp) { if (reduceMotion()) return; shakeT = Math.max(shakeT, sec); shakeAmp = Math.max(shakeAmp, amp); }

  function update(dt) {
    for (let i = live.length - 1; i >= 0; i--) {
      const e = live[i]; e.t += dt;
      if (e.t >= e.life || !view.planet) {
        view.planet?.group.remove(e.obj);
        e.obj.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
        live.splice(i, 1); continue;
      }
      e.update(e.t);
    }
    if (flashA > 0.004) { flashEl.style.background = `rgba(${flashColor},${flashA.toFixed(3)})`; flashA *= Math.pow(0.02, dt); } else if (flashEl.style.background) { flashEl.style.background = ''; flashA = 0; }
    if (shakeT > 0) {
      shakeT -= dt; const a = shakeAmp * Math.min(1, shakeT);
      canvas.style.transform = shakeT > 0 ? `translate(${((Math.random() - 0.5) * a).toFixed(1)}px,${((Math.random() - 0.5) * a).toFixed(1)}px)` : '';
      if (shakeT <= 0) shakeAmp = 0;
    }
  }

  function clear() { for (const e of live) { view.planet?.group.remove(e.obj); } live.length = 0; flashA = 0; flashEl.style.background = ''; canvas.style.transform = ''; }

  return { bolt, meteor, shake, update, clear };
}

// a point on the planet under the cursor: march the camera ray to the sphere, then settle onto the ground
export function groundUnder(view, terrain, ndcX, ndcY, R) {
  if (!view.planet) return null;
  const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(ndcX, ndcY), view.camera);
  const inv = new THREE.Matrix4().copy(view.planet.group.matrixWorld).invert();
  const o = ray.ray.origin.clone().applyMatrix4(inv), dir = ray.ray.direction.clone().transformDirection(inv);
  let r = R, hit = null;
  for (let i = 0; i < 5; i++) {
    const b = o.dot(dir), c = o.lengthSq() - r * r, disc = b * b - c;
    if (disc < 0) return hit ? [hit.x / hit.length(), hit.y / hit.length(), hit.z / hit.length()] : null;
    const t = -b - Math.sqrt(disc); if (t < 0) return null;
    hit = o.clone().addScaledVector(dir, t);
    const n = hit.clone().normalize();
    r = terrain.groundAt(n.x, n.y, n.z);
  }
  const n = hit.normalize();
  return [n.x, n.y, n.z];
}
