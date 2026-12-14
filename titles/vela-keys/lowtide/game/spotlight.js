/* Volumetric searchlights for police helicopters and PA drones.
   Fixes three rendering glitches from plain ConeGeometry + MeshBasicMaterial:
   1. frustumCulled = false so beams never pop out when the aircraft is just above the viewport.
   2. Custom ShaderMaterial with logarithmic depth support and NO PS1 vertex snapping so tall
      cones never wobble or tear against buildings/ground.
   3. DoubleSide + soft Fresnel edge falloff + near-camera distance fade so standing inside
      or looking up through the beam never clips harshly at the near plane. */
import * as THREE from "three";
import { NIGHT } from "./nightlights.js?v=dev";

const LOGV = `
#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
varying float vFragDepth;
#endif
`;
const LOGF = `
#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
uniform float logDepthBufFC;varying float vFragDepth;
#endif
`;
const LOGW = `
#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
vFragDepth = 1.0 + gl_Position.w;
#endif
`;
const LOGD = `
#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
gl_FragDepth = log2(vFragDepth) * logDepthBufFC * 0.5;
#endif
`;

const _down = new THREE.Vector3(0, -1, 0);
const _axisX = new THREE.Vector3(1, 0, 0);
const _dir = new THREE.Vector3();
const _hit = new THREE.Vector3();
const _hitRes = { t: 1, nx: 0, ny: 0, nz: 0 };

export function createSpotlight(opt = {}) {
  const color = new THREE.Color(opt.color ?? 0xfff4d0);
  const opacity = opt.opacity ?? 0.18;
  const spotOpacity = opt.spotOpacity ?? 0.36;
  const radius = opt.radius ?? 3.2;

  // Open-ended cone: apex at y=0, base at y=-1 (radius 1 at base, 0.08 at apex)
  const coneGeo = new THREE.CylinderGeometry(0.08, 1.0, 1.0, 18, 1, true).translate(0, -0.5, 0);
  const coneMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: color.clone() },
      uOpacity: { value: opacity }
    },
    vertexShader: LOGV + `
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;
      varying float vT;
      void main() {
        vT = clamp(-position.y, 0.0, 1.0);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNorm = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
        ${LOGW}
      }
    `,
    fragmentShader: LOGF + `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;
      varying float vT;
      void main() {
        ${LOGD}
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = abs(dot(normalize(vWorldNorm), V));
        float edge = pow(ndv, 1.5);
        float lenFade = smoothstep(0.0, 0.08, vT) * (1.0 - smoothstep(0.55, 1.0, vT) * 0.72);
        float camFade = smoothstep(0.8, 3.8, distance(cameraPosition, vWorldPos));
        float a = uOpacity * edge * lenFade * camFade;
        if (a < 0.002) discard;
        gl_FragColor = vec4(uColor, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide
  });

  const beam = new THREE.Mesh(coneGeo, coneMat);
  beam.frustumCulled = false;
  beam.renderOrder = 5;

  // Soft radial light pool on the ground / roof surface
  const spotGeo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const spotMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: color.clone() },
      uOpacity: { value: spotOpacity }
    },
    vertexShader: LOGV + `
      varying vec2 vUv;
      void main() {
        vUv = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        ${LOGW}
      }
    `,
    fragmentShader: LOGF + `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        ${LOGD}
        float r2 = dot(vUv, vUv);
        if (r2 > 1.0) discard;
        float falloff = pow(1.0 - r2, 1.8);
        gl_FragColor = vec4(uColor, uOpacity * falloff);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  });

  const spot = new THREE.Mesh(spotGeo, spotMat);
  spot.frustumCulled = false;
  spot.renderOrder = 4;
  spot.scale.set(radius, 1, radius);

  beam.userData.spot = spot;
  // no cone in the air and no decal on the ground: the searchlight is a real light (nightlights.js) that lands on
  // whatever it points at. The meshes stay (their .visible still says whether the light's on) but never draw.
  coneMat.visible = false; spotMat.visible = false;
  const rig = { beam, spot, radius, hitPos: new THREE.Vector3(), blocked: false };
  NIGHT.searchlights.add(rig);
  return rig;
}

export function updateSpotlight(rig, origin, target, world, maxRadius) {
  const { beam, spot } = rig;
  beam.position.copy(origin);
  _hit.copy(target);
  let blocked = false;
  if (world && world.grid && (world.grid.hitInto || world.grid.hit)) {
    const t = world.grid.hitInto ? world.grid.hitInto(origin, _hit, false, _hitRes).t : world.grid.hit(origin, _hit).t;
    if (t < 1) {
      blocked = true;
      _hit.lerpVectors(origin, _hit, Math.max(0.02, t));
    }
  }
  const len = Math.max(0.5, origin.distanceTo(_hit));
  const r = (maxRadius ?? rig.radius) * Math.max(0.25, Math.min(1.5, len / 38));
  beam.scale.set(r, len, r);
  _dir.copy(_hit).sub(origin).divideScalar(len);
  if (_dir.y > 0.999) beam.quaternion.setFromAxisAngle(_axisX, Math.PI);
  else beam.quaternion.setFromUnitVectors(_down, _dir);

  rig.hitPos.copy(_hit);
  rig.blocked = blocked;
  spot.position.set(_hit.x, _hit.y + 0.08, _hit.z);
  spot.scale.set(r * 1.15, 1, r * 1.15);
  spot.visible = beam.visible;
  return rig;
}

export function setSpotlightVisible(rig, visible) {
  if (!rig) return;
  rig.beam.visible = !!visible;
  rig.spot.visible = !!visible;
}

export function disposeSpotlight(rig, scene) {
  if (!rig) return;
  NIGHT.searchlights.delete(rig);
  for (const m of [rig.beam, rig.spot]) {
    if (!m) continue;
    if (scene) scene.remove(m);
    if (m.geometry) m.geometry.dispose();
    if (m.material) m.material.dispose();
  }
}
