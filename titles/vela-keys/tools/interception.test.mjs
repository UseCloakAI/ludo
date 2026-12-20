import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { createVehicle, ride } from "../../../lge/vehicle.js";
import { MODEL } from "../lowtide/game/carmodels.js";
import { impulse, tumble } from "../lowtide/game/carphys.js";
import { Traffic } from "../lowtide/game/traffic.js";
import { Vehicles } from "../lowtide/game/vehicles.js";
import { Police } from "../lowtide/game/police.js";

const flat=()=>0;
const car=(model=MODEL.marlin,z=0)=>Object.assign(createVehicle({model,z,heading:Math.PI/2}),
  {speed:0,health:100,flip:0,flipV:0,active:true});

function pursuit(rate,tier,speed,wetness) {
  const driver=Object.assign(car(MODEL.marlin,100),{speed,vz:speed});
  const player={pos:new Vector3(0,0,100)};
  const world={heightAt:flat,grid:{resolve(){},hit:()=>({t:1})}};
  const w={pts:[{x:0,z:0},{x:0,z:700}],mid:{x:0,z:350},cum:[0,700],L:700,cruise:14};
  const v=Object.assign(Object.create(Vehicles.prototype),{
    car:driver,ctl:{thr:.2,brk:0,steer:0},cars:[driver],env:{wetness},dyn:new Set(),
    world,player,geysers:[],sfx:{},collideWorld(){},hit(){return null;},
    fleet:{drop(){}},nextI:24
  });
  const t=v.traffic=Object.assign(Object.create(Traffic.prototype),{
    V:v,world,t:0,perfTier:tier,R:()=>.5,lanes:[w],total:w.L,cars:[{i:1}],obs:[]
  });
  const foot={active:"foot"};
  const pol=Object.assign(Object.create(Police.prototype),{
    vehicles:v,traffic:t,player,t:1,lastIntel:1,seen:true,level:1,perfTier:tier,
    hotCar:driver,last:player.pos.clone(),lastVel:new Vector3(0,0,speed),_nextUnitId:0,
    units:[{car:{active:true,cop:true},cops:[foot]}],cops:[foot,{},{}],sfx:{},peds:{}
  });
  pol.dispatch();
  const cop=t.cars[0];
  assert.ok(cop.pursue && cop.siren && cop.z<driver.z-26 && cop.a===0);
  const hits=[];
  let resumed=false;
  v.contact=function(a,b,ct,closing) {
    if (a===driver && b===cop && closing>2) hits.push({closing,yaw:a.om,dv:a.vz-player.speed,time:t.t,action:b.maneuver});
    Vehicles.prototype.contact.call(this,a,b,ct,closing);
  };
  const dt=1/rate;
  for(let i=0;i<rate*10;i++){
    t.t+=dt;
    player.speed=driver.vz;
    player.pos.set(driver.x,driver.y,driver.z);
    t.obs=t.obstacles(player,v,null);
    if(!v.dyn.has(cop)){
      if(hits.length) resumed=true;
      t.pursue(cop,dt,player.pos,v);
    }
    v.physics(dt);
    if(hits.length>=2) break;
  }
  return {hits,resumed};
}

test("a single responding cruiser closes, hits the moving car, recovers and tries again",()=>{
  for (const [rate,tier] of [[30,2],[60,1],[120,0]]) for (const speed of [16,30]) {
    const {hits,resumed}=pursuit(rate,tier,speed,tier===1?.8:0);
    const msg=JSON.stringify({rate,speed,hits,resumed});
    assert.ok(hits[0]?.time<6,msg);
    assert.ok(resumed && hits.length>=2 && hits[1].time-hits[0].time>1,msg);
    for(const impact of hits){
      assert.equal(impact.action,"pit",msg);
      assert.ok(impact.dv>1 && Math.abs(impact.yaw)>.01,msg);
    }
  }
});

test("a hidden turn cannot drag an intercept behind cover",()=>{
  const pol=Object.assign(Object.create(Police.prototype),{
    t:3.5,lastIntel:3,seen:true,hotCar:{vx:24,vz:0},last:new Vector3(0,0,6),lastVel:new Vector3(0,0,16)
  });
  const m=pol.movingLead();
  assert.deepEqual([m.x,m.z],[0,14]);
  assert.equal(pol.last.z,6);
  const c=Object.assign(car(),{z:8,los:true,losT:5,chaseTarget:m,stopT:2,mode:"direct"});
  const traffic={world:{heightAt:flat,grid:{hit:()=>({t:1})}},obs:[],move(){}};
  Traffic.prototype.pursue.call(traffic,c,1/30,{}, {car:pol.hotCar});
  assert.ok(c.speed>0 && !c.deployed && !c.maneuver);
});

function sideImpact(speed,model=MODEL.marlin,width=1.8,offset=0) {
  const victim=car(),striker=car(model);
  striker.x=-victim.S.hw-striker.S.hl;
  striker.z=offset; striker.a=Math.PI/2; striker.vx=speed;
  impulse(victim,striker,[1,0],[-victim.S.hw,offset],.2,.35,width);
  return victim;
}

test("a side strike transfers momentum by mass, lever arm and overlap",()=>{
  const light=sideImpact(25,MODEL.skiff),heavy=sideImpact(25,MODEL.swat);
  assert.ok(heavy.vy>light.vy && Math.abs(heavy.flipV)>Math.abs(light.flipV));
  const scrape=sideImpact(25,MODEL.skiff,.12,2);
  assert.ok(Math.abs(scrape.om)>1 && !scrape.airT);
  assert.equal(sideImpact(8).airT,0);
  const a=car(),b=car(MODEL.marlin,4.6);
  a.vz=30;b.vz=-15;
  impulse(a,b,[0,-1],[0,2.3],.2,.35,1.8);
  assert.ok(!a.airT && !b.airT);
  assert.ok(Math.abs(a.vz+b.vz-15)<1e-6);
});

test("a tumbling car dissipates rotation on landing and comes to rest",()=>{
  const c=sideImpact(26);
  assert.ok(c.flipV<0 && c.airT);
  let apex=0,landings=0;
  for(let i=0;i<1200;i++){
    const land=ride(c,1/120,flat);
    if(land>0)landings++;
    tumble(c,1/120,land);
    apex=Math.max(apex,c.y);
  }
  assert.equal(landings,1);
  assert.ok(apex>.25 && apex<1);
  assert.equal(c.flipV,0);
  assert.equal(Math.abs(c.flip),Math.PI);
});

test("a kerb catches the leading wheels without braking forward motion",()=>{
  function trip(height){
    const c=car();
    ride(c,1/120,flat);
    c.vx=15; c.vz=18;
    ride(c,1/120,x=>x>0 ? height : 0);
    return c;
  }
  const small=trip(.04),large=trip(.18);
  assert.ok(!small.airT && !small.flipV);
  assert.ok(large.airT && large.flipV<0);
  assert.ok(large.vx<small.vx && large.vx>0);
  assert.equal(large.vz,18);
});

test("a higher vehicle rides over a low nose with bounded vertical energy",()=>{
  const a=car(MODEL.pelican),b=car(MODEL.barracuda,4.8);
  a.vz=23; b.vz=-18;
  const initial=a.S.mass*a.vz**2+b.S.mass*b.vz**2;
  impulse(a,b,[0,-1],[0,2.46],.2,.35,1.8);
  assert.ok(a.vy>0 && a.airPitchV<0 && !b.airT && !a.flipV);
  assert.ok(a.S.mass*(a.vz**2+a.vy**2)+b.S.mass*b.vz**2<initial);
});

test("a rollover clears traffic beneath it and lands consistently across frame rates",()=>{
  const run=rate=>{
    const c=sideImpact(26);
    const v=Object.assign(Object.create(Vehicles.prototype),{
      car:c,ctl:{thr:0,brk:0,steer:0},env:{},dyn:new Set(),geysers:[],sfx:{},
      world:{heightAt:flat},nearCars(){return [];},collideWorld(){}
    });
    for(let j=0;j<rate*5;j++)v.physics(1/rate);
    return c;
  };
  const ref=run(120);
  for(const rate of [30,60]){
    const c=run(rate);
    for(const key of ["x","z","y","vy","flip","flipV"]) assert.ok(Math.abs(ref[key]-c[key])<1e-6,key);
  }
  const high=Object.assign(car(),{flip:1.4,y:3,vx:10}),low=car();
  Vehicles.prototype.collideCars.call({car:high},high,[low]);
  assert.equal(low.vx,0);
});
