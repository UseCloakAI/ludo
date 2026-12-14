import { test } from "node:test";
import assert from "node:assert/strict";
import { createLoop, drive, World, CollisionGrid } from "./index.js";

test("static grid uses single-cell path and deduplicates spanning contacts", () => {
  const grid=new CollisionGrid(10);
  grid.box(1,1,2,2,3);
  grid.circle(10,1,1);
  const a={x:2.1,z:1.5}, b={x:9.9,z:1};
  let queries=0;
  const near=grid.near.bind(grid);
  grid.near=(...args)=>{queries++;return near(...args);};
  grid.resolve(a,.5); assert.equal(a.x,2.5); assert.equal(queries,0);
  grid.resolve(b,.5); assert.equal(b.x,8.5); assert.equal(queries,1);
});

test("clock and driving are stable across display rates", () => {
  function simulate(fps) {
    const w=new World(), b=w.add({drag:1});
    const loop=createLoop({update(dt){drive(b,1,.2,dt);w.step(dt);}});
    for(let n=0;n<fps;n++) loop.advance(1/fps);
    assert.equal(loop.advance(10),8);
    return b;
  }
  assert.deepEqual(simulate(30),simulate(144));
});

test("moving circles exchange momentum and bounce off static walls", () => {
  const w=new World();
  const a=w.add({vx:1,bounce:1}), b=w.add({x:2,vx:-1,bounce:1});
  w.step(.1);
  assert.equal(a.vx,-1); assert.equal(b.vx,1);
  w.remove(b); w.grid.box(-2,-2,-1,2);
  w.step(.1); assert.equal(a.vx,1);
});
