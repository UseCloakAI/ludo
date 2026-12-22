// Online: only so many people are animated a frame, everyone gets a turn, and between turns they move in one piece
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { Pace } from "../lowtide/game/pace.js?v=dev";

function street(n) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1.6, 0.1, 500), all = { intersectsSphere: () => true }, pace = new Pace(scene, camera, all);
  const people = Array.from({ length: n }, (_, i) => {
    const group = new THREE.Group(), hips = new THREE.Bone(), hand = new THREE.Bone(); hips.position.y = 1; hand.position.set(0.3, 0.3, 0); hips.add(hand); group.add(hips);
    const skeleton = new THREE.Skeleton([hips, hand]), skin = new THREE.SkinnedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial()); group.add(skin); skin.bind(skeleton, new THREE.Matrix4());
    const gun = new THREE.Group(); scene.add(group, gun); const f = pace.figure(group, skeleton); pace.carry(f, gun); return { group, hips, hand, skin, skeleton, gun, f, x: 3 + i * 2, turns: 0, gap: 0, worst: 0 };
  });
  const frame = (tier, dt = 1 / 30) => {
    pace.begin(); for (const p of people) { p.x += dt * 2; pace.ask(p.f, p.x, 0, 0, dt, tier); } pace.share(tier); let posed = 0;
    for (const p of people) {
      p.group.position.set(p.x, 0, 0); const step = pace.take(p.f); p.gap++;
      if (step) { posed++; p.turns++; p.worst = Math.max(p.worst, p.gap); p.gap = 0; p.hand.rotation.x += step; p.group.updateMatrixWorld(true); p.gun.position.setFromMatrixPosition(p.hand.matrixWorld); }
    }
    pace.walk(tier); const at = people.map((p) => ({ skin: p.skin.matrixWorld.clone().multiply(p.skin.bindMatrixInverse), gun: new THREE.Vector3().setFromMatrixPosition(p.gun.matrixWorld), held: p.f.hold })); pace.drawn(); return { posed, at };
  };
  return { people, frame };
}

test("a crowd costs no more to animate than the budget, and nobody is left waiting", () => {
  for (const [tier, most] of [[1, 9], [2, 5]]) {
    const { people, frame } = street(30); frame(tier); for (const p of people) p.worst = 0;
    for (let i = 0; i < 90; i++) assert.ok(frame(tier).posed <= most);
    for (const p of people) assert.ok(p.worst <= 12, `someone waited ${p.worst} frames`);
  }
});

test("between turns a person and their gun move together, as they were posed", () => {
  const { people, frame } = street(12); let held = 0;
  for (let i = 0; i < 40; i++) {
    const { at } = frame(2);
    people.forEach((p, k) => {
      if (at[k].held) held++;
      assert.ok(Math.abs(at[k].gun.x - (p.x + 0.3)) < 1e-4 && Math.abs(at[k].gun.y - 1.3) < 1e-4);
      const bone = new THREE.Matrix4().fromArray(p.skeleton.boneMatrices.length ? new THREE.Matrix4().multiplyMatrices(p.hips.matrixWorld, p.skeleton.boneInverses[0]).elements : []), v = new THREE.Vector3(0, 1, 0).applyMatrix4(bone).applyMatrix4(at[k].skin);
      assert.ok(Math.abs(v.x - p.x) < 1e-4, "the body is drawn where they are");
    });
  }
  assert.ok(held > 100);
});
