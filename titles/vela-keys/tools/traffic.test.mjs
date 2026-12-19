import { test } from "node:test";
import assert from "node:assert/strict";
import { Traffic } from "../lowtide/game/traffic.js";
import { kin } from "../lowtide/game/carphys.js";
import { crossingGap, maneuverGap } from "../lowtide/game/traffic-safety.js";

const person=(x,z,vx=0,vz=0)=>({x,z,y:0,vx,vz,hw:.45,hl:.45,foot:true,key:{}});
const parked=(x,z)=>({x,z,y:0,a:0,v:0,hw:.95,hl:2.2,key:{}});
function street(speed=12) {
  const w = {pts:[{x:0,z:0},{x:0,z:400}],cum:[0,400],L:400,cruise:14,kerb:1.5,off:3};
  const t = Object.assign(Object.create(Traffic.prototype),{
    R:()=>.5, sfx:{}, P:{x:110,z:10}, obs:[], world:{grid:{},heightAt:()=>0},
    chooseNext:()=>null, move(c,dt,steer){c.steer=steer;kin(c,dt);}
  });
  const c = {x:0,z:0,y:0,w,s:0,speed,a:0,steer:0,honk:0,still:0,axF:0,ayF:0,
    wheelRot:0,S:{hw:.95,hl:2.2,L:2.65,R:.33},ai:true,active:true};
  t.cars=[c]; t.driver(c);
  return {c,t};
}

test("crossing prediction follows the local road tangent and rejects conflicts outside the arrival window",()=>{
  const gap=(o,dir=0)=>crossingGap(o,18,4,Math.sin(dir),Math.cos(dir),12,.95,2.2);
  assert.ok(gap(person(-4,18,2))<16);
  assert.ok(gap(person(18,4,0,-2),Math.PI/2)<16);
  for(const o of [person(-4,18,-2),person(-4,18,0,2),person(-4,18,.1),person(-4,18,7)])
    assert.equal(gap(o),Infinity);
});

test("sidewalk crossings cause early braking, a safe gap and a restart in rain and sunshine",()=>{
  for(const fps of [30,60,120]) for(const wet of [0,1]) {
    const {t,c}=street(), o=person(-4,18,2);
    t.wetness=wet; t.obs=[o];
    let min=Infinity;
    for(let i=0;i<fps*7;i++) {
      o.x=-4+i*2/fps;
      t.drive(c,1/fps,false);
      if(!i) assert.equal(c.why,"crossing");
      if(Math.abs(o.x)<1.5) min=Math.min(min,o.z-c.z-2.65);
      assert.ok(!c.passing && !c.rev);
      assert.ok(c.ac>=-9*(1-wet*.22)-.0001);
    }
    assert.ok(min>.65,"smallest clearance "+min);
    assert.ok(c.z>21 && c.speed>3,"blocked after crossing "+c.z);
  }
});

test("drivers wait for someone who stops in the road without passing or reversing",()=>{
  for (const em of [false,true]) {
    const {c,t}=street(9);
    t.obs=[person(0,16)];
    for(let i=0;i<390;i++) {
      t.drive(c,1/30,em);
      assert.ok(!c.rev && !c.passing);
    }
    assert.ok(c.z<13.3 && c.speed<.1 && c.brake);
  }
});

test("a walker behind a wall or on another level does not stop passing traffic",()=>{
  for(const wall of [false,true]){
    const {c,t}=street();
    t.obs=[{...person(-4,18,2),y:wall ? 0 : 4}];
    t.world.grid.hitInto=()=>({t:wall ? .4 : 1});
    t.drive(c,1/30,false);
    assert.equal(c.leadK,null);
    assert.ok(c.speed>=12);
  }
});

test("traffic cannot hit people through a bridge deck",()=>{
  const {c,t}=street();
  const damage=()=>assert.fail("wrong elevation");
  t.life={player:{pos:{x:0,y:5,z:0}},iframes:0,damage};
  t.runOver(c,{peds:[{h:{group:{visible:true,position:{x:0,y:-4,z:1}}}}],damage});
});

test("pooled obstacles preserve movement on sidewalks and discard stale movement when callers stop",()=>{
  const {t}=street();
  const player={pos:{x:0,y:.3,z:10},vel:{x:1,z:0}};
  const pd={vx:1.7,vz:-.2,h:{group:{visible:true,position:{x:-4,z:14,y:.12}}}};
  const peds={peds:[pd]};
  const obs=t.obstacles(player,null,peds),walker=obs.at(-1);
  assert.equal(walker.vx,1.7);
  assert.equal(walker.y,.12);
  assert.equal(obs[1].vx,1);
  pd.calling={};
  assert.equal(t.obstacles(player,null,peds).at(-1),walker);
  assert.equal(walker.vx,0);
  pd.inCar=true;
  assert.equal(t.obstacles(player,null,peds).length,2);
});

test("reversing drivers and cruisers stop for a newly occupied rear quarter",()=>{
  for(const urgent of [true,false]) for(const fps of [30,60,120]) {
    const {t,c}=street(0);
    c.rev=1.4;c.revSteer=.2;
    for(let i=0;i<fps*.4;i++) t.reverse(c,1/fps,urgent);
    assert.ok(c.speed<0);
    const z=c.z;
    t.obs=[person(0,z-3)];
    t.reverse(c,1/fps,urgent);
    assert.equal(c.z,z);
    assert.ok(!c.rev && c.speed===0 && c.brake);
  }
});

test("parking and reversing respect angled cars, crossing runners and clear space in the opposite direction",()=>{
  const {c}=street();
  const van={...parked(2.5,-4),a:Math.PI/2};
  assert.ok(maneuverGap(c,[van],true,.2)<1);
  assert.equal(maneuverGap(c,[van],false,.2),Infinity);
  c.speed=-3;
  assert.ok(maneuverGap(c,[person(-3,-4,2)],true,.2)<2);
  assert.equal(maneuverGap(c,[{...van,y:5}],true,.2),Infinity);
});

test("an oncoming vehicle prompts a swerve only when the shoulder is clear",()=>{
  for(const [speed,blocked,expect] of [[0,false,false],[10,false,true],[10,true,false]]){
    const {c,t}=street();
    t.obs=[{...parked(0,21),a:Math.PI,v:speed,player:true}];
    if(blocked)t.obs.push(person(-2.1,6));
    t.drive(c,1/30,false);
    assert.equal(c.offT>0,expect);
  }
});

test("drivers check the passing lane for parked cars and people moving into it",()=>{
  const {t,c}=street();
  const H=t.horizon(c,60);
  assert.ok(t.clear(c,-6,H,60));
  for(const o of [parked(6,20),person(10,19,-3)]){
    t.obs=[o];
    assert.ok(!t.clear(c,-6,H,60));
  }
});

test("wet roads increase following distance and limit braking on a flat tyre",()=>{
  function approach(wet,flats,gap) {
    const {c,t}=street(10);
    t.wetness=wet;c.flats=flats;
    t.obs=[{...parked(0,gap),v:7}];
    for(let i=0;i<10;i++)t.drive(c,1/30,false);
    return c.ac;
  }
  assert.ok(approach(1,false,21)<approach(0,false,21));
  assert.ok(approach(1,true,9)>=-9*.78*.55);
});

test("a nearby emergency stop flashes both indicators and sounds once on the camera side",()=>{
  const {c,t}=street(14), cues=[];
  t.sfx.brakeSkid=(...args)=>cues.push(args);
  t.P={x:6,z:0};
  t.V={camera:{matrixWorld:{elements:[1,0,0]}}};
  t.obs=[person(0,14)];
  t.wetness=.75;
  let flashed=false;
  for(let i=0;i<120;i++){
    t.t=i/60;
    t.drive(c,1/60,false);
    if(c.ind===2) flashed=true;
  }
  assert.ok(flashed);
  assert.equal(c.ind,0);
  assert.equal(cues.length,1);
  assert.ok(cues[0][2]<0);
  assert.equal(cues[0][3],.75);
});

test("a cruiser in direct pursuit brakes for a civilian approaching from the curb",()=>{
  const {t,c}=street(18);
  Object.assign(c,{mode:"direct",los:true,losT:1});
  t.world.grid.hit=()=>({t:1});
  t.obs=[person(-4,16,3)];
  t.pursue(c,1/30,{}, {car:{...parked(0,40),speed:19}});
  assert.ok(c.brake && c.speed<18);
});

test("parking cars wait for someone at their bumper and roll forward again once clear",()=>{
  const {t,c}=street(3);
  t.obs=[person(.2,4)];
  for(let i=0;i<90;i++){
    t.parkingSpeed(c,1/30,4,1.2);
    t.move(c,1/30,0);
  }
  assert.ok(c.brake && c.speed<.01 && c.z<1);
  t.obs=[];
  t.parkingSpeed(c,1/30,4,1.2);
  assert.ok(c.speed>.01);
});
