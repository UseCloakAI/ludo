/* Runs in the page beside the real game (see render.js): puts a slide's cast in the city, poses them by hand, and shoots
   three layers through one ink-and-paint pass. fg: the people. mid: what's near them. bg: the far city and a painted sky. */
import * as T from "three";
import { Human, HOLLIS, loadHumanData } from "/game/human.js?v=dev";
import { PRESETS } from "/game/creator.js?v=dev";
import { findBones, ik, wpos } from "/game/rig.js?v=dev";
import { pictures } from "/game/people/look.js?v=dev";
import { at as along } from "/game/city/roads.js?v=dev";

const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z), UP = V(0, 1, 0);
const turn = (b, axis, a) => { const p = new T.Quaternion(), w = new T.Quaternion(), q = new T.Quaternion().setFromAxisAngle(axis, a); b.parent.getWorldQuaternion(p); b.getWorldQuaternion(w); b.quaternion.copy(p.invert().multiply(w.premultiply(q))); b.updateMatrixWorld(true); };

/* pictures come in one by one after somebody is made: until then they're flat colours, blank eyes and all */
export async function dressed() { const real = window.DIRECTOR_CLOCK?.real; await pictures(); await new Promise((r) => (real?.setTimeout || setTimeout)(r, 300)); await pictures(); }

/* ---- poses ----
   lean: weight on one leg (1 their left, -1 their right). arms: [left, right], each "hang", "hip", "phone", "brim", "open", "lapel" */
export function pose(h, c, lens) {
  const g = h.group, B = findBones(g), by = Object.fromEntries(h.bones.map((b) => [b.name, b])), C = h.clear; g.updateMatrixWorld(true);
  const f = V(Math.sin(g.rotation.y), 0, Math.cos(g.rotation.y)), l = V().crossVectors(UP, f), s = c.lean || 0;   // l: their left
  if (s) {   // hips over the standing leg and tipped, ribs tipped back, the other foot forward and turned out
    const feet = [B.legL, B.legR].map((L) => wpos(L[2])), root = B.hips; root.position.add(root.parent.worldToLocal(root.getWorldPosition(V()).addScaledVector(l, s * .05).addScaledVector(UP, -.018)).sub(root.position)); root.updateMatrixWorld(true);
    turn(root, f, -s * .085); turn(by.spine04, f, s * .06); turn(B.chest, f, s * .085);
    [B.legL, B.legR].forEach((L, i) => { const side = i ? -1 : 1, free = side !== s, foot = L[2], q = foot.getWorldQuaternion(new T.Quaternion()); if (free) feet[i].addScaledVector(f, .13).addScaledVector(l, side * .07); ik(L, feet[i], f.clone().addScaledVector(l, side * (free ? .5 : .15))); const p = foot.parent.getWorldQuaternion(new T.Quaternion()); foot.quaternion.copy(p.invert().multiply(q)); foot.updateMatrixWorld(true); if (free) turn(foot, UP, side * .35); });
  }
  turn(B.chest, UP, c.twist || 0);
  // the head finds the lens, a little less than all the way, with a tilt
  const look = c.look ?? 1, head = wpos(B.head), to = lens.clone().sub(head), yaw = Math.atan2(to.x, to.z) - g.rotation.y, wrap = Math.atan2(Math.sin(yaw), Math.cos(yaw)) + (c.glance || 0), a = Math.max(-1, Math.min(1, wrap)) * look; turn(B.neck, UP, a * .4); turn(B.head, UP, a * .55); turn(B.head, f, c.tilt || 0); if (c.nod) turn(B.head, l, c.nod);
  for (const T0 of C.tubes) T0.carry(); const K = C.trunk;
  // on the surface of their clothes: angle round from the front (their left positive), height, how far off
  const skin = (ang, y, off, fr = 0) => { let z0 = K.mid[Math.max(0, Math.min(K.n - 1, Math.round((y - K.y0) / .04)))], x = Math.sin(ang), z = Math.cos(ang), r = K.at(x * .5, y, z0 + z * .5) + off; return K.out(fr, V(x * r, y, z0 + z * r)); };
  const hipY = h.heads[h.bones.indexOf(B.legL[0])].y, props = [];
  const curl = (S, amount, thumb = .2) => { for (let i = 1; i <= 5; i++) for (let j = 1; j <= 3; j++) { const b = by[`finger${i}-${j}_${S}`]; if (b) b.rotateX((i === 1 ? thumb : amount) * (j === 1 ? .7 : 1)); } };
  (c.arms || ["hang", "hang"]).forEach((how, i) => {
    const A = C.arms[i], arm = i ? B.armR : B.armL, side = i ? -1 : 1, wrist = arm[2], sh = wpos(arm[0]), S = i ? "R" : "L"; C.where(A);
    const pole = (x, y, z) => l.clone().multiplyScalar(x * side).addScaledVector(UP, y).addScaledVector(f, z), from = (o, x, y, z) => o.clone().add(pole(x, y, z));
    // turn the hand about its own length until the palm faces that way
    const palm = (want) => { C.where(A); const ax = A.at[4].clone().sub(A.at[2]).normalize(), k = wpos(by["finger2-1_" + S]).sub(wpos(by["finger5-1_" + S])), n = V().crossVectors(ax, k).normalize().multiplyScalar(side), w = want.clone().addScaledVector(ax, -want.dot(ax)).normalize(), ang = Math.atan2(V().crossVectors(n, w).dot(ax), n.dot(w)); turn(arm[1], ax, ang * .45); turn(wrist, ax, ang * .55); C.where(A); };
    if (how === "hip") {   // heel of the hand on the hip bone, fingers forward round it, elbow out and a little back
      const y = hipY + .1, w = skin(side * 1.75, y + .015, .032); ik(arm, w, pole(1, -.15, -.6)); C.where(A); C.turn(A, skin(side * .72, y - .055, .022)); const n = w.clone().sub(skin(side * 1.3, y, -.1)); palm(n.negate()); C.where(A); C.turn(A, skin(side * .72, y - .055, .022));
    } else if (how === "phone") {   // held up at chest height, well clear of them
      ik(arm, from(sh, -.02, -.2, .3), pole(.55, -1, -.1)); C.where(A); C.turn(A, from(A.at[2], -.3, .75, .35)); palm(pole(-.15, .45, -1)); curl(S, .35, .3); const m = new T.Mesh(new T.BoxGeometry(.072, .148, .009), [0, 1, 2, 3].map(() => new T.MeshStandardMaterial({ color: 0x111116, roughness: .4 })).concat([new T.MeshStandardMaterial({ color: 0x9fd8ff, emissive: 0x7fc4ff, emissiveIntensity: .8 }), new T.MeshStandardMaterial({ color: 0x15151b, roughness: .4 })]));
      C.where(A); const up = A.at[4].clone().sub(A.at[2]).normalize(), n = head.clone().sub(A.at[3]); n.addScaledVector(up, -n.dot(up)).normalize(); m.position.copy(A.at[3]).addScaledVector(up, .035).addScaledVector(n, .024); m.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(V().crossVectors(up, n), up, n)); props.push(m);
    } else if (how === "brim") {   // fingers to the peak of the cap
      const hd = wpos(B.head), hf = V(0, 0, 1).applyQuaternion(g.quaternion).applyAxisAngle(UP, a * .95), hl = V().crossVectors(UP, hf); const t = hd.clone().addScaledVector(hf, .15).addScaledVector(UP, .118).addScaledVector(hl, side * .05), w = t.clone().addScaledVector(hl, side * .13).addScaledVector(UP, -.085).addScaledVector(hf, .01); ik(arm, w, pole(1, -.45, .15)); C.where(A); C.turn(A, t); palm(hf.clone().negate().addScaledVector(hl, -side * .4)); curl(S, .1, .05);
    } else if (how === "open") {   // making a point: forearm out, palm up
      ik(arm, from(sh, .17, -.3, .3), pole(.35, -1, -.5)); C.where(A); C.turn(A, from(A.at[2], .45, .16, 1)); palm(pole(-.35, 1, .1));
    } else {   // hanging, a touch away from the side and bent
      ik(arm, from(sh, .1 + (c.wide || 0), -.5, .05), pole(.5, 0, -1)); C.where(A); C.turn(A, from(A.at[2], -.05, -1, .14)); palm(pole(-1, 0, -.15)); curl(S, .12);
    }
    arm[1].placed = false;
  });
  g.updateMatrixWorld(true); C.apply(); return props;
}

/* ---- ink and paint ---- */
const FRAG = `
uniform sampler2D tColor, tDepth, tMask; uniform vec2 res, clip, tanF; uniform mat3 view; uniform float mode, cut, seed, px, sunA; varying vec2 vUv;
float lin(vec2 uv){ float z = texture2D(tDepth, uv).x * 2. - 1.; return 2. * clip.x * clip.y / (clip.y + clip.x - z * (clip.y - clip.x)); }
vec3 pos(vec2 uv, float d){ return vec3((uv * 2. - 1.) * tanF * d, -d); }
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + seed) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ return vn(p) * .55 + vn(p * 2.1 + 7.) * .28 + vn(p * 4.3 + 3.) * .12 + vn(p * 8.7) * .05; }
float lum(vec3 c){ return dot(c, vec3(.299, .587, .114)); }
vec3 ramp(float h){
  vec3 a = vec3(1., .66, .26), b = vec3(1., .36, .33), c = vec3(.93, .15, .43), d = vec3(.55, .05, .47), e = vec3(.20, .03, .42), f = vec3(.07, .02, .24);
  return h < .05 ? mix(a, b, h / .05) : h < .15 ? mix(b, c, (h - .05) / .1) : h < .32 ? mix(c, d, (h - .15) / .17) : h < .56 ? mix(d, e, (h - .32) / .24) : mix(e, f, clamp((h - .56) / .4, 0., 1.)); }
// a painted dusk: bands of colour, flat-edged clouds stretched along the horizon
vec3 sky(vec2 uv){
  vec3 r = normalize(view * vec3((uv * 2. - 1.) * tanF, -1.)); float h = max(r.y, 0.), az = atan(r.x * cos(sunA) - r.z * sin(sunA), r.x * sin(sunA) + r.z * cos(sunA)), k = floor(h * 26. + fbm(vec2(az * 3., h * 9.)) * 2.4) / 26.; vec3 c = mix(ramp(h), ramp(max(k, 0.)), .6);
  vec2 q = vec2(az * 2.2, r.y * 7.5) + vec2(fbm(vec2(az * 5., h * 14.)) * .9, 0.); float n = fbm(q + seed), m = fbm(q * vec2(1.7, 2.1) + 31. + seed);
  float cl = smoothstep(.545, .553, n) * smoothstep(.02, .07, h), c2 = smoothstep(.60, .608, n), c3 = smoothstep(.60, .606, m) * smoothstep(.05, .1, h);
  vec3 lit = mix(vec3(1., .52, .36), vec3(.62, .22, .48), smoothstep(.06, .5, h)), dk = mix(vec3(.80, .16, .40), vec3(.16, .03, .33), smoothstep(.05, .45, h));
  c = mix(c, dk, c3 * .7); c = mix(c, lit, cl * .75); c = mix(c, mix(lit, dk, .55), c2 * .7);
  float s = acos(clamp(dot(r, normalize(vec3(sin(sunA), .045, cos(sunA)))), -1., 1.)); c += vec3(.5, .24, .05) * exp(-s * 5.); c = mix(c, vec3(1., .74, .42), smoothstep(.066, .063, s) * step(r.y, .4) * step(-.02, r.y)); return c; }
void main(){
  float d0 = lin(vUv), M = texture2D(tMask, vUv).r; bool far = d0 > clip.y * .9 && mode < 1.5; vec3 c = texture2D(tColor, vUv).rgb; float A = 1.;
  // ink where the depth breaks, or a surface turns sharply
  float e = 0., thick = px * (mode > 1.5 ? 1.15 : mode > .5 ? 1. : .7); vec2 o1 = thick / res; float slope = max(length(vec2(lin(vUv + vec2(o1.x, 0.)) - lin(vUv - vec2(o1.x, 0.)), lin(vUv + vec2(0., o1.y)) - lin(vUv - vec2(0., o1.y)))), 0.) / d0;
  float near = min(d0, clip.y), brk = 0., crease = 0.; vec3 p0 = pos(vUv, d0);
  for (int i = 0; i < 4; i++) { float a = float(i) * .785398; vec2 o = vec2(cos(a), sin(a)) * o1; float da = lin(vUv + o), db = lin(vUv - o);
    // against a flat surface seen at a slant the two sides cancel out: what's left is a real break
    float bend = abs(da + db - 2. * d0) / min(d0, min(da, db)); brk = max(brk, bend); near = min(near, min(da, db)); }
  float lim = mode > 1.5 ? .016 : .045; e = smoothstep(lim, lim * 2.2, brk) * smoothstep(mode > .5 ? 260. : 900., 60., near);
  // inner lines from the paint itself: folds, lapels, features, signs
  vec2 t = 1.3 * px / 2.4 / res; float gx = 0., gy = 0.; for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { float v = sqrt(lum(texture2D(tColor, vUv + vec2(i, j) * t).rgb)); gx += v * float(i) * (j == 0 ? 2. : 1.); gy += v * float(j) * (i == 0 ? 2. : 1.); }
  float sob = length(vec2(gx, gy)); e = max(e, (mode > 1.5 ? .7 : .35) * smoothstep(.42, .95, sob) * step(near, 120.));
  if (mode > 1.5) { float grow = M; for (int i = 0; i < 12; i++) { float a = float(i) * .5236; grow = max(grow, texture2D(tMask, vUv + vec2(cos(a), sin(a)) * px * 1.35 / res).r); } float inn = 1.; for (int i = 0; i < 8; i++) { float a = float(i) * .785398; inn = min(inn, texture2D(tMask, vUv + vec2(cos(a), sin(a)) * px * .5 / res).r); } A = smoothstep(.25, .75, grow); e = max(e, 1. - smoothstep(.3, .8, inn)); }
  if (far) { c = sky(vUv); A = 1.; if (mode > .5 && mode < 1.5) A = 0.; }
  else {
    if (mode < 1.5) {   // the far city sinks into the colour of the air
      vec3 air = mix(vec3(.95, .27, .38), vec3(.45, .07, .42), smoothstep(0., .5, vUv.y - .45)); float hz = 1. - exp(-max(d0 - 40., 0.) / 420.); c = mix(c, air, hz * .8); }
    float l = lum(c); float band = floor(l * 6. + .5) / 6., soft = mode > 1.5 ? .42 : .55; c *= mix(l, band, soft) / max(l, 1e-3);
    // dusk on everything: shadows go violet, lights go rose and gold, colours up
    vec3 dusk = mix(vec3(.30, .10, .36), vec3(1.12, .90, .80), smoothstep(.0, .62, l)); c = mix(c, lum(c) * dusk * 1.5 + c * dusk * .35, mode > 1.5 ? .26 : .5);
    c = mix(vec3(lum(c)), c, mode > 1.5 ? 1.22 : 1.3); c += vec3(.045, .01, .06) * smoothstep(.35, 0., l);
    vec2 q = mat2(.7071, -.7071, .7071, .7071) * gl_FragCoord.xy / (7. * px / 2.4); float r = sqrt(clamp(1. - l * 2.4, 0., 1.)) * .42, dd = length(fract(q) - .5); c *= 1. - .2 * smoothstep(r + .06, r - .06, dd) * step(.02, r);
  }
  c += (hash(gl_FragCoord.xy) - .5) * .035; c = mix(c, vec3(.07, .035, .07), e * .96); if (mode > 1.5 && A < .004) c = vec3(.07, .035, .07);
  if (mode > .5 && mode < 1.5) { A = 1. - smoothstep(cut * .97, cut * 1.06, near); if (d0 > cut * 1.06 && near < cut) A = max(A, e); }
  if (mode < .5) { vec2 v = vUv - .5; c *= 1. - dot(v, v) * .45; }
  gl_FragColor = vec4(clamp(c, 0., 1.), A);
}`;

let D;
window.shoot = async (s) => {
  D ||= await loadHumanData();
  const { api, g } = SHOT, R = g.renderer, scene = g.scene || api.scene || api.player.model.parent, cam = g.camera, W = api.world;
  if (s.home) { const q = W.spawn; s.at = [q.x - Math.sin(q.yaw) * 1.2, q.z - Math.cos(q.yaw) * 1.2]; s.yaw = q.yaw + (s.turn || 0); }   // on your own front walk
  if (s.curb) {   // the n-th longest street of a district: its pavement, partway along, looking down it
    const E = W.roads.edges.filter((e) => { const q = along(e.pl, e.L / 2); return e.w >= 7 && W.districtAt(q.x, q.z) === s.curb[0]; }).sort((a, b) => b.L - a.L), e = E[s.curb[1] % E.length], q = along(e.pl, e.L * (s.curb[3] || .5)), k = (e.w / 2 + 1.6) * s.curb[2];
    s.at = [q.x + q.nx * k, q.z + q.nz * k]; s.yaw = Math.atan2(q.tx, q.tz) + (s.turn || 0);
  }
  const at = s.at, dir = [Math.sin(s.yaw), Math.cos(s.yaw)], right = [-dir[1], dir[0]], c = s.cam; SHOT.place({ x: at[0], z: at[1], yaw: s.yaw, time: s.time, weather: "sunny" }); SHOT.step(20);
  const shown = api.player.model.visible; api.player.model.visible = false; const y = W.heightAt(at[0], at[1]), eye = V(at[0] - dir[0] * c.dist + right[0] * (c.side || 0), y + c.h, at[1] - dir[1] * c.dist + right[1] * (c.side || 0)), aim = V(at[0] + right[0] * (c.pan || 0), y + c.at, at[1] + right[1] * (c.pan || 0));
  const cast = []; for (const p of s.cast) {   // across (right), out (away from the camera), turned from facing the camera
    const h = new Human(D, { ...(p.who === "Hollis" ? HOLLIS : PRESETS.find((q) => q.name === p.who).p), ...s.looks[p.who], ...(p.wear || {}) }), G = new T.Group(), x = at[0] + right[0] * p.x + dir[0] * p.z, z = at[1] + right[1] * p.x + dir[1] * p.z;
    h.group.position.set(x, W.heightAt(x, z), z); h.group.rotation.y = s.yaw + Math.PI + p.turn; scene.add(G); G.add(h.group); const m = new T.AnimationMixer(h.group); m.clipAction(h.clips.find((q) => q.name === "idle")).play(); for (let i = 0; i < (p.t || 2) * 30; i++) m.update(1 / 30);
    for (const o of pose(h, p, eye)) G.add(o); G.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; } });
    const e = h.group.getObjectByName("eyes"); if (e) { e.material.roughness = .35; e.material.envMapIntensity = .3; } const suit = h.group.getObjectByName("outfit"); if (suit) Object.assign(suit.material, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1300 }); cast.push({ G, h });
  }
  await dressed();
  for (const q of api.peds.peds) { const o = q.h.group; if (Math.hypot(o.position.x - eye.x, o.position.z - eye.z) < c.dist + 3.5) o.position.y -= 50; }   // nobody walking through the shot
  const keep = [cam.position.clone(), cam.quaternion.clone(), cam.fov, cam.near], size = R.getDrawingBufferSize(V()), w = size.x, h = size.y;
  const frame = (near) => { cam.position.copy(eye); cam.lookAt(aim); cam.fov = c.fov; cam.near = near; cam.updateProjectionMatrix(); cam.updateMatrixWorld(true); let u; g.draw(cam); g.draw(cam, (q) => { u = q; }); const color = new T.FramebufferTexture(w, h); R.setRenderTarget(null); R.copyFramebufferToTexture(color); return { color, depth: u.tDepth.value }; };
  const warm = new T.PointLight(0xffd2b0, s.raw ? 0 : s.fill ?? 9, 9, 1.6); warm.position.copy(eye).add(V(right[0] * 1.1, 1.1, right[1] * 1.1)); const rim = new T.PointLight(0xff4fa0, s.raw ? 0 : s.rim ?? 14, 7, 1.6); rim.position.set(at[0] + dir[0] * 1.6 - right[0] * 1.5, y + 2.4, at[1] + dir[1] * 1.6 - right[1] * 1.5); scene.add(warm, rim);
  const q3 = new T.Scene(), qc = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), blank = new T.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); blank.needsUpdate = true; const px = 2.4 * h / 1440, sun = s.sun != null ? s.yaw + s.sun : s.yaw - .3;
  const mat = new T.ShaderMaterial({ uniforms: { tColor: { value: null }, tDepth: { value: null }, tMask: { value: blank }, res: { value: new T.Vector2(w, h) }, clip: { value: new T.Vector2() }, tanF: { value: new T.Vector2() }, view: { value: new T.Matrix3() }, mode: { value: 0 }, cut: { value: s.cut || 30 }, seed: { value: s.seed || 1 }, px: { value: px }, sunA: { value: sun } }, vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }", fragmentShader: FRAG, depthTest: false, depthWrite: false, blending: T.NoBlending, toneMapped: false }); q3.add(new T.Mesh(new T.PlaneGeometry(2, 2), mat));
  const out = new T.WebGLRenderTarget(w, h), paint = (F, mode, mask) => {
    const u = mat.uniforms, k = Math.tan(T.MathUtils.degToRad(cam.fov) / 2); u.tColor.value = F.color; u.tDepth.value = F.depth; u.tMask.value = mask || blank; u.mode.value = mode; u.clip.value.set(cam.near, cam.far); u.tanF.value.set(k * w / h, k); u.view.value.setFromMatrix4(cam.matrixWorld);
    R.setRenderTarget(out); R.render(q3, qc); const a = new Uint8Array(w * h * 4); R.readRenderTargetPixels(out, 0, 0, w, h, a); R.setRenderTarget(null); const cv = document.createElement("canvas"); cv.width = w; cv.height = h; const d = new ImageData(w, h); for (let j = 0; j < h; j++) d.data.set(a.subarray((h - 1 - j) * w * 4, (h - j) * w * 4), j * w * 4); cv.getContext("2d").putImageData(d, 0, 0); return cv.toDataURL("image/png");
  }, res = {};
  // the people, then their outline on its own, with no lens effects: hair keeps its own cut-out
  const A = frame(keep[3]); if (s.raw) { const u = R.domElement.toDataURL("image/png"); for (const { G } of cast) G.removeFromParent(); scene.remove(warm, rim); cam.position.copy(keep[0]); cam.quaternion.copy(keep[1]); cam.fov = keep[2]; cam.near = keep[3]; cam.updateProjectionMatrix(); api.player.model.visible = shown; return { raw: u }; }   // the game as it is, for Ludo's store page
  const M = new T.Scene(), mask = new T.WebGLRenderTarget(w, h, { samples: 4, depthTexture: new T.DepthTexture(w, h) }), swap = [], back = [];
  for (const { G } of cast) { M.add(G); G.traverse((o) => { if (!o.isMesh || !o.visible) return; swap.push([o, o.material]); const q = [o.material].flat()[0], cutout = q.map && (q.alphaTest || q.transparent || q.alphaToCoverage), k = new T.MeshBasicMaterial({ color: 0xffffff, side: T.DoubleSide, alphaTest: cutout ? Math.max(.35, q.alphaTest || 0) : 0, map: cutout ? q.map : null, polygonOffset: q.polygonOffset, polygonOffsetFactor: q.polygonOffsetFactor, polygonOffsetUnits: q.polygonOffsetUnits }); k.onBeforeCompile = (n) => { n.fragmentShader = n.fragmentShader.replace("#include <dithering_fragment>", "gl_FragColor = vec4(1.);"); }; o.material = k; }); }
  const cc = new T.Color(); R.getClearColor(cc); const ca = R.getClearAlpha(); R.setRenderTarget(mask); R.setClearColor(0, 1); R.clear(); R.render(M, cam); R.setRenderTarget(null); R.setClearColor(cc, ca); res.fg = paint({ color: A.color, depth: mask.depthTexture }, 2, mask.texture);
  for (const [o, m] of swap) o.material = m; for (const { G } of cast) scene.add(G); warm.intensity *= .25; rim.intensity = 0; void back;
  const mats = new Set(); for (const { G } of cast) G.traverse((o) => { if (o.isMesh) for (const q of [o.material].flat()) mats.add(q); }); for (const m of mats) m.colorWrite = m.depthWrite = false;   // unseen, still casting their shadows
  res.mid = paint(frame(keep[3]), 1); for (const { G } of cast) G.removeFromParent();
  res.bg = paint(frame((s.cut || 30) * .8), 0);   // the near street clipped away, so the city is whole behind it
  scene.remove(warm, rim); cam.position.copy(keep[0]); cam.quaternion.copy(keep[1]); cam.fov = keep[2]; cam.near = keep[3]; cam.updateProjectionMatrix(); api.player.model.visible = shown; out.dispose(); mask.dispose(); A.color.dispose(); return res;
};
window.STAGE = 1;
