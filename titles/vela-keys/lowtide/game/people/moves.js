/* The new motion, behind the controls the game already has. Everything written for the old clips goes on saying
   act.walk.setEffectiveWeight(0.4) and mixer.update(dt); on one of these people the mixer hands over to this, which reads
   what was asked for (how fast, crouched or not, nodding) and has the animation graph do it. */
import * as THREE from "three";
import { Graph, Body } from "../../lge/pulse/graph.js?v=dev";

// the clips the game knows by name. They hold no motion: the graph has that
const STUBS = { idle: 2.5, walk: 0.967, run: 0.7, agree: 1.833, headShake: 2.567, sneak_pose: 2.2 };
export const stubs = () => Object.entries(STUBS).map(([n, d]) => new THREE.AnimationClip(n, d, []));
const LAYERS = [[0, "agree", "nod"], [1, "headShake", "shake"]];
const OF = new WeakMap(), theirs = THREE.AnimationMixer.prototype.update;
THREE.AnimationMixer.prototype.update = function (dt) { const m = OF.get(this._root); return m ? m.update(this, dt) : theirs.call(this, dt); };

export class Moves {
  constructor(person, clips) { this.clips = clips; this.group = person.group; OF.set(person.group, this); this.byName = Object.fromEntries(person.bones.map((b) => [b.name, b])); this.graph = new Graph(clips, { seed: person.seed }); this.graph.phase = (person.seed * 0.37) % 1; this.w = { idle: 0, walk: 0, run: 0, agree: 0, headShake: 0, sneak_pose: 0 }; this.at = {}; this.hands = !person.crowd; this.person = person; }
  // a new body: longer legs, and how somebody like that carries themselves
  fit(p) {
    this.body = new Body(this.clips, (n) => this.byName[n]); const u = (this.person.seed * 0.7548) % 1, old = Math.max(0, Math.min(1, (p.age - 52) / 26)), heavy = Math.max(0, (p.weight - 0.55) * 1.6), tough = Math.max(0, (p.muscle - 0.6) * 1.4) * (p.sex > 0.5 ? 1 : 0.3);
    this.graph.carry({ old: old * 0.9, heavy: Math.min(0.8, heavy), tough: Math.min(0.6, tough), poised: !old && u > 0.6 ? (u - 0.6) * 1.4 : 0 }, this.hands ? 1 : 0.72 + u * 0.28);
  }
  // the top half does this whatever the legs are at (talking on the move, reading a phone): a clip, or null
  top(name) { this.over = name && this.clips.has(name) ? name : null; }
  /* what they are doing while they stand there: the name of a clip, or null. It starts and ends as part of one motion,
     and walking off ends it. */
  act(name, rate = 1) { if (name && !this.clips.has(name)) name = null; this.doing = name; this.doingRate = rate; }
  pass(G, speed, dt) {
    const want = this.doing, still = speed < 0.06, now = this.did;
    if (now && (G.one !== now.clip || G.one === null)) this.did = null;   // something else took the body over
    if (want && still && !G.one) { if (G.play(want, { rate: this.doingRate, at: want === "talk" || want === "explain" ? 0 : (this.person.seed * 0.29) % 1 })) this.did = { name: want, clip: G.one }; }
    else if (this.did && (!still || want !== this.did.name)) { G.stop(); this.did = null; }
  }
  release() { OF.delete(this.group); }
  update(mixer, dt) {
    const W = this.w, A = mixer._actions, at = this.at; for (const n in W) W[n] = 0;
    for (let i = 0; i < A.length; i++) { const a = A[i], n = a._clip.name; at[n] = a; W[n] = a.enabled ? a.weight : 0; }
    const walk = at.walk, run = at.run, going = W.walk + W.run, G = this.graph; let speed = 0;
    if (G.travel || going > 0.12) { speed = walk?.going ?? (W.walk * 1.45 * (walk?.timeScale ?? 1) + W.run * 4.8 * (run?.timeScale ?? 1)); }
    const sneak = W.sneak_pose > 0.5; for (const [i, n, clip] of LAYERS) { if (!i && this.over) G.layer(this.over, { slot: 0, mask: "upper", weight: 0.9, fade: 3 }); else if (W[n] > 0.05 && this.clips.has(clip)) G.layer(clip, { slot: i, mask: "upper", weight: W[n] }); else if (G.layers[i].clip) G.unlayer(i); }
    this.pass(G, speed, dt);
    const pose = G.update(dt, speed, sneak);
    const standing = this.idles ? this.idles.apply(pose) : pose;
    this.body.write(this.jumpPose?.weight ? this.jumpPose.apply(standing) : standing, this.hands);
    // the clocks other code reads: the step sounds and the feet go by these. A left heel lands at phase 0
    for (const n in at) { const a = at[n]; if (n !== "walk" && n !== "run") a.time = (a.time + dt * a.timeScale) % a._clip.duration; }
    if (walk && run) { const r = G.running ? 1 : 0, ph = (G.phase + 0.23 + 0.08 * (W.run / Math.max(0.01, going)) * r) % 1; walk.time = ph * walk._clip.duration; run.time = ph * run._clip.duration; }
    mixer.time += dt; return mixer;
  }
}
