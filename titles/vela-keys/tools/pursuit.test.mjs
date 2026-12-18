import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { Traffic, yieldToSirens, shoulderOffset } from "../lowtide/game/traffic.js";
import { Police } from "../lowtide/game/police.js";
import { Vehicles } from "../lowtide/game/vehicles.js";
import { pursuitControl } from "../lowtide/game/handling.js";
import { NIGHT } from "../lowtide/game/nightlights.js?v=dev";

const sedan = () => ({x:0,y:0,z:0,a:0,speed:10,steer:0,off:0,w:{kerb:1.5},S:{L:2.7,hw:.95,hl:2.2}});

test("siren corridor rejects adjacent roads, grade separation, receding and crossing cars",()=>{
  const siren = {...sedan(),z:-28,speed:18};
  for (const change of [{x:7},{y:-6},{a:Math.PI/2},{speed:8},{z:3}]) {
    const c=sedan();
    yieldToSirens(c,[{...siren,...change}]);
    assert.ok(!c.yieldT);
  }
  for (const c of [sedan(),{...sedan(),a:Math.PI}]) {
    yieldToSirens(c,[siren]);
    assert.ok(c.yieldT>0);
  }
  const turning={...sedan(),w:{turn:true}};
  yieldToSirens(turning,[siren]);
  assert.ok(!turning.yieldT);
});

test("drivers leave space for people and parked cars while pulling over",()=>{
  const c=sedan(), parked={x:-3,z:6,a:0,hw:1,hl:2.2};
  assert.equal(shoulderOffset(c,[]),1.5);
  assert.equal(shoulderOffset(c,[parked]),.75);
  assert.equal(shoulderOffset(c,[{...parked,x:-2,foot:true,hw:.45}]),0);
  assert.equal(shoulderOffset(c,[{...parked,x:2}]),1.5);
});

test("cruiser braking converges without crossing target at different refresh rates",()=>{
  for (const hz of [30,60,120]) {
    const c=sedan();
    for(let i=0;i<hz;i++){
      pursuitControl(c,7.93,0,1/hz);
      assert.ok(c.speed>=7.93);
    }
    assert.equal(c.speed,7.93);
    assert.equal(c.brake,false);
  }
});

test("full-steer interception respects combined tyre grip on dry, wet and damaged wheels",()=>{
  for(const wet of [0,1]) for(const flats of [false,true]) {
    const c={...sedan(),speed:26,flats};
    for(let i=0;i<180;i++){
      const last=c.speed;
      pursuitControl(c,30,.55,1/60,wet);
      const lateral=c.speed**2*Math.tan(c.steer)/c.S.L;
      const acceleration=(c.speed-last)*60;
      assert.ok(Math.hypot(lateral,acceleration)<=10.2*(1-.22*wet)*(flats?.55:1)+1e-6);
    }
    assert.ok(c.speed<17);
  }
});

test("direct pursuit brakes for a stopped car beyond 11 metres but ignores the chase target",()=>{
  function tick(player){
    const c={...sedan(),speed:21,mode:"direct",los:true,losT:1};
    const traffic={
      world:{grid:{hit:()=>({t:1})}},obs:[{x:0,z:24,v:0,a:0,hw:1,hl:2,player}],move(){}
    };
    Traffic.prototype.pursue.call(traffic,c,1/30,{}, {car:{...sedan(),z:42,speed:21}});
    return c.speed;
  }
  assert.ok(tick(false)<21);
  assert.ok(tick(true)>21);
});

test("taking a cruiser releases dispatch and leaves its officers on foot",()=>{
  let stopped=0, released;
  const car={cop:true,active:true,siren:true,sirenSfx:{stop(){stopped++;}}};
  const u={id:5,car,cops:[]}, officer={unit:u,state:"board",active:"foot",holdCar:car};
  u.cops.push(officer);
  const police={units:[u],perim:[u],patrols:[car],strips:[{units:[u]}],
    grid:{releaseOwner(id){released=id;}},traffic:Traffic.prototype};
  Police.prototype.loseCruiser.call(police,car);
  assert.equal(stopped,1);
  assert.equal(released,5);
  assert.ok(car.active && car.taken && !car.cop && !car.siren && !car.ai);
  assert.ok(!officer.unit && !officer.holdCar && officer.state==="chase");
  for(const list of [police.units,police.perim,police.patrols,police.strips[0].units])
    assert.equal(list.length,0);
});

test("horn respects cooldown, police siren toggles, flooding shuts down sound",()=>{
  let stopped=0, horns=0, reactions=0;
  const v=Object.assign(Object.create(Vehicles.prototype),{
    sfx:{horn(){horns++;},siren:()=>({set(){},stop(){stopped++;}})},
    peds:{horn(){reactions++;}}
  });
  const car={m:{livery:"taxi"}};
  const press=k=>v.signals(car,{hit:key=>key===k},1/30);
  press("KeyH"); press("KeyH"); press("KeyJ");
  assert.equal(horns,1);
  assert.equal(reactions,1);
  assert.ok(!car.siren);
  car.m.livery="police";
  press("KeyJ"); assert.ok(car.siren);
  press("KeyJ"); assert.ok(!car.siren);
  press("KeyJ"); car.flood=true; press("");
  assert.ok(!car.siren);
  assert.equal(stopped,2);
});

test("light bars use the nearest source, share the low tier budget and clear between frames",()=>{
  const cam=new THREE.PerspectiveCamera();
  NIGHT.night=1; NIGHT.maxLights=3;
  NIGHT.beacon(10,2,0,100,.2);
  NIGHT.beacon(3,2,0,9,.7);
  NIGHT.update(cam);
  const u=THREE.ShaderLib.lambert.uniforms;
  assert.equal(u.nlP.value[0].x,3);
  assert.ok(u.nlC.value[0].z>u.nlC.value[0].x);
  assert.equal(u.nlP.value[1].w,0);
  NIGHT.update(cam);
  assert.equal(u.nlP.value[0].w,0);
});
