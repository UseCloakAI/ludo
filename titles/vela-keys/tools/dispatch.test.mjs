import test from "node:test";
import assert from "node:assert/strict";
import {Vector3} from "three";
import {Police} from "../lowtide/game/police.js";

const officer=(x=0,y=0,z=-14)=>({
  active:"foot",h:{group:{position:new Vector3(x,y,z),rotation:{y:0}}}
});

function city(){
  const p=Object.assign(Object.create(Police.prototype),{
    player:{pos:new Vector3(),vel:new Vector3(),speed:0},vehicles:{car:null},
    last:new Vector3(30,0,0),lastVel:new Vector3(),knownCars:new WeakMap(),
    level:1,seen:false,carKnown:true,caseId:1,lookT:0,spotFill:0,evade:0,searchTime:0,
    lostGraceT:0,t:1,_frame:0,busted:0,kills:0,copKills:0,perfTier:0,
    units:[],cops:[],patrols:[],pending:[],perim:[],peds:{peds:[]},sfx:{},
    life:{bust(){this.busted=true;}},hud:{policeStatus(text,progress){this.text=text;this.progress=progress;}},
    world:{heightAt:()=>0,grid:{hit:()=>({t:p.blocked?.5:1})}},
    bb:{set(){}},susIcon:{visible:false,userData:{tick(){}}},
    outfit:()=>"coat",streetAt:()=>"Bay Ave",tickPatrols(){},tickInvestigate(){},
    mobilizePatrols(){},clearPerimeter(){},tickCops(){},tickHeli(){},tickWreck(){},
    tickPerimeter(){},tickCells(){},tickRoadblocks(){},dispatch(){},showSus(){},
    startSearch(){this.searches=(this.searches||0)+1;this.searchTime=0;},
  });
  return p;
}

test("a call that finishes behind cover carries only the last observed motion and vehicle",()=>{
  const p=city(),pd=officer(),car={i:4,vx:8,vz:-3};
  p.cops.push(pd);
  p.vehicles.car=car;
  p.noteRadio({pd},car,"coat");
  p.player.pos.x=2;
  car.vx=12;
  p.noteRadio({pd},car,"coat");
  p.player.pos.set(22,0,18);
  const clean=p.vehicles.car={i:6,vx:-7,vz:4};
  p.noteRadio({pd:officer()},clean,"shirt");
  p.blocked=true;
  p.spotFill=.8;
  p.tickRadio(3,clean,"shirt");
  assert.equal(p.seen,false);
  assert.equal(p.carKnown,false);
  assert.equal(p.spotFill,0);
  assert.deepEqual(p.last.toArray(),[2,0,0]);
  assert.deepEqual(p.lastVel.toArray(),[12,0,-3]);
  assert.equal(p.hotOutfit,"coat");
  assert.equal(p.searches,1);
  p.checkDescription(car,"shirt");
  assert.equal(p.carKnown,true,"a different shirt cannot hide the same car");
  car.i++;
  p.checkDescription(car,"shirt");
  assert.equal(p.carKnown,false,"a recycled traffic slot is a different car");
});

test("an uninterrupted call confirms a live sighting and clears the search",()=>{
  const p=city(),pd=officer();
  p.cops.push(pd);
  p.noteRadio({pd},null,"coat");
  p.player.pos.z=2;
  p.player.vel.z=3;
  p.tickRadio(3,null,"coat");
  assert.ok(p.seen);
  assert.equal(p.last.z,2);
  assert.equal(p.lastVel.z,3);
  assert.equal(p.radio,null);
  assert.equal(p.searches,undefined);
});

test("an incapacitated officer or a recycled patrol cannot relay an old sighting",()=>{
  for(const who of [{pd:officer()},{car:{active:true,i:7}}]){
    const p=city();
    p.noteRadio(who,null,"coat");
    if(who.pd) who.pd.incap=true;
    else who.car.i++;
    p.tickRadio(3,null,"coat");
    assert.equal(p.radio,null);
    assert.equal(p.last.x,30);
    assert.ok(!p.seen);
  }
});

test("quiet unseen offences leave a search alone and only audible shots move it",()=>{
  const p=city();
  p.blocked=true;
  p.cops.push(officer(0,0,-80));
  p.crime("murder",{x:3,z:0});
  p.crime("shots",{x:3,z:0});
  assert.equal(p.last.x,30);
  assert.equal(p.level,1);
  assert.equal(p.searches,undefined);
  p.cops[0].h.group.position.z=-20;
  p.crime("shots",{x:3,z:0});
  assert.equal(p.last.x,3);
  assert.equal(p.searches,1);
  assert.ok(!p.seen);
});

test("seeing the scene of a remote explosion does not identify a hidden player",()=>{
  const p=city();
  p.level=0;
  p.cops.push(officer());
  p.player.pos.x=140;
  p.crime("explosion",{x:2,z:0});
  assert.equal(p.level,2);
  assert.equal(p.seen,false);
  assert.equal(p.last.x,2);
});

test("a civilian reports the stolen vehicle even before entry completes and ignores later switches",t=>{
  t.mock.method(Math,"random",()=>.01);
  const p=city(),pd={...officer(1,0,0),brave:1};
  const stolen={x:0,z:0,i:12,m:{id:"marlin"},paint:0x331515};
  p.level=0;
  p.peds.witnesses=()=>[pd];
  p.peds.call=(person,script,secs,go)=>{person.calling={go};return true;};
  p.crime("carjack",stolen);
  assert.ok(pd.wit.pending);
  for(const job of p.pending.splice(0)) job.go();
  p.player.pos.x=80;
  p.vehicles.car={i:44};
  pd.calling.go();
  assert.equal(p.last.x,0);
  assert.equal(p.hotCar,stolen);
  assert.equal(p.carKnown,false);
  assert.equal(p.level,1);
  assert.equal(p.seen,false);
});

test("closing a case cancels civilian reports without interfering with unrelated phone use",t=>{
  t.mock.method(Math,"random",()=>.01);
  const p=city(),pd={...officer(),brave:1},other={calling:{}};
  p.peds.peds=[pd,other];
  p.peds.witnesses=()=>[pd];
  p.peds.call=(person,script,secs,go)=>{person.calling={go};return true;};
  p.crime("murder",{x:0,z:-14});
  for(const job of p.pending.splice(0)) job.go();
  const old=pd.calling.go;
  p.closeCase();
  old();
  assert.equal(p.level,1);
  assert.equal(pd.calling,null);
  assert.equal(pd.wit,null);
  assert.ok(other.calling);
});

test("no arrest through floors, walls or from a fallen officer",()=>{
  for (const mode of ["wall","floor","fallen","open"]){
    const p=city(),pd=officer(0,mode==="floor"?4:0,-1);
    p.blocked=mode==="wall";
    if(mode==="fallen") pd.rag={};
    p.cops.push(pd);
    for(let i=0;i<48;i++) p.arrestStatus(1/30);
    assert.equal(!!p.life.busted,mode==="open",mode);
    assert.equal(p.xNear,mode==="open");
  }
});

test("a clean switch during a gap in sight starts a search on all tiers",()=>{
  for(const tier of [0,1,2]){
    const p=city();
    p.perfTier=tier;
    p.seen=true;
    p.lostGraceT=.4;
    p.identify({i:45},"coat");
    p.vehicles.car={i:12};
    p.update(1/30);
    assert.equal(p.seen,false);
    assert.equal(p.last.x,30);
    assert.equal(p.searches,1);
    assert.equal(p.hud.text,"Vehicle unrecognized");
    assert.equal(p.visibilityFactor(p.vehicles.car),.55);
  }
});

test("suspicion and radio progress are visible at one star and disappear when sight is confirmed",()=>{
  for(const fps of [30,60,120]){
    const p=city();
    p.cops.push(officer());
    p.update(1/fps);
    assert.equal(p.hud.text,"Under suspicion");
    assert.ok(p.hud.progress>0 && p.hud.progress<1);
    for(let i=0;i<fps*2 && !p.radio;i++) p.update(1/fps);
    assert.equal(p.hud.text,"Officer reporting");
    for(let i=0;i<fps*3 && !p.seen;i++) p.update(1/fps);
    assert.ok(p.seen);
    assert.equal(p.hud.text,"");
  }
});

test("overlapping patrols do not steal each other's radio calls",()=>{
  for(const loseSight of [false,true]){
    const p=city(),reporter=officer();
    p.cops.push(officer(),reporter);
    p.noteRadio({pd:reporter},null,"coat");
    p.player.pos.z=4;
    if(loseSight) reporter.h.group.rotation.y=Math.PI;
    p.tickRadio(3,null,"coat");
    assert.equal(p.seen,!loseSight);
    assert.equal(p.last.z,loseSight ? 0 : 4);
  }
});

test("a fallen officer cannot see, hear or finish a call",()=>{
  const p=city(),pd=officer();
  p.cops.push(pd);
  p.noteRadio({pd},null,"coat");
  pd.rag={};
  p.tickRadio(3,null,"coat");
  assert.equal(p.copSees(0,0),null);
  assert.equal(p.heardByPolice(0,0,68),false);
  assert.equal(p.last.x,30);
  assert.equal(p.radio,null);
});

test("witnesses who see only the victim report the incident without describing the getaway car",t=>{
  t.mock.method(Math,"random",()=>.01);
  for(const blocked of [false,true]){
    const p=city(),pd={...officer(0,0,-4),brave:1};
    p.level=0;
    p.player.pos.z=6;
    p.blocked=blocked;
    p.vehicles.car={i:41,m:{id:"marlin"},paint:0x331515,vz:10};
    p.peds.witnesses=()=>[pd];
    p.peds.call=(person,script,secs,go)=>{person.calling={go};return true;};
    p.crime("murder",{x:0,z:1});
    assert.equal(!!pd.wit.ev.carDesc,!blocked);
    assert.equal(!!pd.wit.ev.fleeDir,!blocked);
    for(const job of p.pending.splice(0)) job.go();
    pd.calling.go();
    assert.equal(p.last.z,1);
    assert.equal(p.carKnown,!blocked);
    assert.equal(p.level,2);
  }
});

test("a patrol that sees the theft identifies the stolen car at entry",()=>{
  const p=city(),stolen={x:0,z:0,i:20,m:{id:"marlin"}};
  p.cops.push(officer());
  p.crime("carjack",stolen);
  p.checkDescription(stolen,"shirt");
  assert.equal(p.hotCar,stolen);
  assert.ok(p.seen && p.carKnown);
});
