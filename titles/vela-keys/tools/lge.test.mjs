import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { seeded } from "../lowtide/lge/index.js?v=dev";
import { Reflex, Active, buoy } from "../lowtide/lge/pulse/reflex.js?v=dev";
import { Instinct, Model, loadModel } from "../lowtide/lge/pulse/instinct.js?v=dev";
import { Pulse } from "../lowtide/game/pulse.js?v=dev";
import { Ragdoll } from "../lowtide/game/rig.js?v=dev";
import { makeRag } from "./pulse-instinct/fixture.mjs";

const doc = JSON.parse(readFileSync(new URL("../lowtide/lge/pulse/instinct-light.json", import.meta.url)));
const model = new Model(doc);
function rag(x = 0) {
  const points = [[0,1,0],[0,1.2,0],[0,1.42,0],[0,1.56,0],[0,1.8,0]];
  for (const s of [-1,1]) points.push([s*.18,1.5,0],[s*.24,1.2,0],[s*.26,.94,0]);
  for (const s of [-1,1]) points.push([s*.1,.94,0],[s*.1,.51,.02],[s*.1,.08,0],[s*.1,.06,.17]);
  return makeRag(points.map(([a,b,c]) => [a+x,b,c]));
}
beforeEach(() => {
  for (const c of Reflex.live) c.demote();
  Reflex.random = seeded(42);
  Pulse.setTier(0);
  Pulse.frame(0,{x:0,z:0},[]);
});

test("dead pedestrian drains tone and releases grounded controller", () => {
  const pd = { dead:true, rag:rag() };
  const c = Pulse.drive(pd,{ dying:1, state:"ground" });
  for (let n=0;n<65;n++) { Pulse.frame(1/60,null,[pd]); if (c.on) c.sub(); }
  assert.equal(c.tone,0);
  assert.equal(c.awake(),false);
  assert.equal(Reflex.live.size,0);
});

test("water exit, elevation and Classic mode clear wet contacts", () => {
  const r = rag();
  let level = 2;
  r.w = { ...r.w, waterAt: () => level };
  buoy(r); assert.equal(r.wet,19);
  level = null;
  for(let n=0;n<12;n++) buoy(r);
  assert.equal(r.wet,0);
  r._wq=0; level=2; buoy(r); r.p[0].y=4; buoy(r);
  assert.equal(r.wet,0);
  globalThis.window = { LT_SET: { get: () => "off" } };
  try {
    Pulse.frame(0,null,[]);
    r.p[0].y=1;
    Ragdoll.water(r);
    assert.equal(r.wet,0);
  } finally { delete globalThis.window; }
});

test("shared admission, priority, eviction and restored radii", () => {
  Pulse.setTier(2);
  const r = rag(12), original = [...r.rad];
  const brain = new Instinct(model,r,{budget:Reflex});
  for (let n=0;n<18;n++) brain.pre();
  assert.equal(r.rad[13],brain.radTo[0]);
  assert.equal(Pulse.stats().brains,1);
  const far = rag(20), before = structuredClone(far.rad);
  assert.equal(Reflex.canClaim(far.p[0]),false);
  assert.equal(new Active(far).on,false);
  assert.deepEqual(far.rad,before);
  assert.equal(far.ctl,null);
  assert.equal(new Active(rag()).on,true);
  assert.equal(r.brain,null);
  assert.deepEqual(r.rad,original);
  assert.equal(Reflex.live.size,1);
  assert.equal(new Instinct(model,far,{budget:Reflex}).on,false);
});

test("tier changes affect a live rig and metrics include the solver", () => {
  const r = rag();
  let count=0;
  const collide=r.collide.bind(r);
  r.collide=(...args)=>{count++;collide(...args);};
  r.step(1/90);
  assert.equal(count,19*8);
  Pulse.setTier(2); count=0;
  r.step(1/90);
  assert.equal(count,19*5);
  Pulse.frame(1/60,null,[]);
  assert.ok(Pulse.stats().physics>0);
  assert.equal(Pulse.stats().steps,2);
});

test("failed fetch is evicted and retry succeeds", async t => {
  let calls=0;
  t.mock.method(globalThis,"fetch",async()=>({ok:++calls>1,status:503,json:async()=>doc}));
  t.mock.method(console,"warn",()=>{});
  assert.equal(await loadModel("light"),null);
  assert.ok(await loadModel("light") instanceof Model);
  assert.equal(calls,2);
});

test("a released ragdoll settles to sleep on flat ground", () => {
  const pd = { dead:true, rag:rag() };
  const c = Pulse.drive(pd,{ dying:.2, state:"ground" });
  for (let i=0;i<900;i++) {
    Pulse.frame(1/90,null,[pd]);
    if (!pd.rag.step(1/90)) break;
  }
  assert.equal(c.on,false);
  assert.ok(pd.rag.sleep>1.5, String(pd.rag.sleep));
  assert.equal(pd.rag.step(1/90),false);
});
