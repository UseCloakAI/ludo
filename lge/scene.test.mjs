import {test} from "node:test";
import assert from "node:assert/strict";
import {SceneCells,sceneBudget,surfaceMoisture,activityPeriod} from "./scene.js";

test("nearby cells include corners across the origin and reuse the query buffer",()=>{
  const index=new SceneCells(20);
  for (const x of [-.01,0,22,100]) index.add(x,x,x);
  const cells=index.query(0,0,1);
  assert.deepEqual(cells.flatMap(c=>c.items),[-.01,0]);
  assert.equal(index.query(99,99,3),cells);
  assert.deepEqual(cells.flatMap(c=>c.items),[100]);
});
test("pressure reduces the view budget",()=>{
  const ultra=sceneBudget(0,0,true),high=sceneBudget(0,0),low=sceneBudget(1,0),fallback=sceneBudget(2,3);
  assert.ok(ultra.detailRadius>high.detailRadius && high.detailRadius>low.detailRadius && low.detailRadius>fallback.detailRadius && fallback.detailRadius>0);
  assert.deepEqual(sceneBudget(0,2),low);
  assert.ok(fallback.interval>high.interval && fallback.lightRadius<high.lightRadius);
});
test("street shifts and pavement drying are independent of display refresh",()=>{
  assert.deepEqual([0,5,10,15,18,23].map(activityPeriod),["late","morning","lunch","afternoon","evening","late"]);
  let wet=0;
  for(let i=0;i<120;i++)wet=surfaceMoisture(wet,1,1/60);
  assert.ok(Math.abs(wet-surfaceMoisture(0,1,2))<1e-8);
  assert.ok(surfaceMoisture(wet,0,2)>.9*wet);
  assert.equal(surfaceMoisture(wet,NaN,2),wet);
});
