import test from "node:test";
import assert from "node:assert/strict";
import {Vector3} from "three";
import {Police} from "../lowtide/game/police.js";
import {CaseFile,person,FACE,CLOTHES,CAR} from "../lowtide/game/evidence.js";

const officer=(x=0,y=0,z=-14)=>({
  active:"foot",h:{group:{position:new Vector3(x,y,z),rotation:{y:0}}}
});

function city(){
  const p=Object.assign(Object.create(Police.prototype),{
    player:{pos:new Vector3(),vel:new Vector3(),speed:0,yaw:Math.PI},vehicles:{car:null},
    last:new Vector3(30,0,0),lastVel:new Vector3(),file:new CaseFile(),match:0,watchT:0,
    level:1,seen:false,carKnown:false,caseId:1,lookT:0,spotFill:0,evade:0,searchTime:0,
    lostGraceT:0,t:1,_frame:0,busted:0,kills:0,copKills:0,perfTier:0,
    units:[],cops:[],patrols:[],pending:[],perim:[],peds:{peds:[]},sfx:{},
    life:{bust(){this.busted=true;}},hud:{policeStatus(text,progress){this.text=text;this.progress=progress;}},
    world:{heightAt:()=>0,grid:{hit:()=>({t:p.blocked?.5:1})}},
    bb:{set(){}},susIcon:{visible:false,userData:{tick(){}}},
    look:"coat",outfit:()=>p.look,face:()=>"hollis",wearing:()=>"a "+p.look,streetAt:()=>"Bay Ave",tickPatrols(){},tickInvestigate(){},
    mobilizePatrols(){},clearPerimeter(){},tickCops(){},tickHeli(){},tickWreck(){},
    tickPerimeter(){},tickCells(){},tickRoadblocks(){},dispatch(){},showSus(){},
    startSearch(){this.searches=(this.searches||0)+1;this.searchTime=0;},
  });
  return p;
}
// what they already have on you
function onFile(p,bits,car=null){ p.file.learn(bits,p.me(car)); p.checkDescription(p.vehicles.car); }

test("a call that finishes behind cover carries only the last observed motion and vehicle",()=>{
  const p=city(),pd=officer(),car={i:4,vx:8,vz:-3};
  p.cops.push(pd);
  p.vehicles.car=car;
  p.noteRadio({pd},car);
  p.player.pos.x=2;
  car.vx=12;
  p.noteRadio({pd},car);
  p.player.pos.set(22,0,18);
  const clean=p.vehicles.car={i:6,vx:-7,vz:4};
  p.noteRadio({pd:officer()},clean);
  p.blocked=true;
  p.spotFill=.8;
  p.tickRadio(3,clean);
  assert.equal(p.seen,false);
  assert.equal(p.carKnown,false);
  assert.equal(p.spotFill,0);
  assert.deepEqual(p.last.toArray(),[2,0,0]);
  assert.deepEqual(p.lastVel.toArray(),[12,0,-3]);
  assert.equal(p.file.outfits.size,0,"nobody makes out a coat through a windscreen from 14 m");
  assert.equal(p.searches,1);
  p.look="shirt";
  p.checkDescription(car);
  assert.equal(p.carKnown,true,"a different shirt cannot hide the same car");
  car.i++;
  p.checkDescription(car);
  assert.equal(p.carKnown,false,"a recycled traffic slot is a different car");
});

test("an uninterrupted call confirms a live sighting and clears the search",()=>{
  const p=city(),pd=officer();
  p.cops.push(pd);
  p.noteRadio({pd},null);
  p.player.pos.z=2;
  p.player.vel.z=3;
  p.tickRadio(3,null);
  assert.ok(p.seen);
  assert.equal(p.last.z,2);
  assert.equal(p.lastVel.z,3);
  assert.equal(p.radio,null);
  assert.equal(p.searches,undefined);
});

test("an incapacitated officer or a recycled patrol cannot relay an old sighting",()=>{
  for(const who of [{pd:officer()},{car:{active:true,i:7}}]){
    const p=city();
    p.noteRadio(who,null);
    if(who.pd) who.pd.incap=true;
    else who.car.i++;
    p.tickRadio(3,null);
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
    p.seen=true;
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
    p.identify({i:45},CLOTHES);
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
    onFile(p,CLOTHES);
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
    p.noteRadio({pd:reporter},null);
    p.player.pos.z=4;
    if(loseSight) reporter.h.group.rotation.y=Math.PI;
    p.tickRadio(3,null);
    assert.equal(p.seen,!loseSight);
    assert.equal(p.last.z,loseSight ? 0 : 4);
  }
});

test("a fallen officer cannot see, hear or finish a call",()=>{
  const p=city(),pd=officer();
  p.cops.push(pd);
  p.noteRadio({pd},null);
  pd.rag={};
  p.tickRadio(3,null);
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
  p.checkDescription(stolen);
  assert.equal(p.hotCar,stolen);
  assert.ok(p.seen && p.carKnown);
});

/* ---------- the case file on the street ---------- */

test("an officer with nothing to go on leaves a stranger alone",()=>{
  const p=city();
  p.cops.push(officer());
  p.searchTime=18;
  p.player.speed=2;
  for(let i=0;i<30*6;i++) p.update(1/30);
  assert.equal(p.seen,false);
  assert.equal(p.radio,undefined);
  assert.equal(p.hud.text,"No description");
});

test("the same officer picks you out when your clothes are on file, and not once you've changed",()=>{
  for(const changed of [false,true]){
    const p=city();
    p.cops.push(officer());
    p.searchTime=10;
    onFile(p,CLOTHES);
    if(changed) p.look="shirt";
    for(let i=0;i<30*6;i++) p.update(1/30);
    assert.equal(p.seen,!changed);
    if(changed) assert.equal(p.hud.text,"Description doesn't fit");
  }
});

test("someone odd by the scene gets a word: standing still clears them, running settles it",()=>{
  for(const run of [false,true]){
    const p=city(),pd=officer(),said=[];
    p.cops.push(pd);
    p.last.set(4,0,0);
    p.say=text=>said.push(text);
    p.player.speed=4;
    for(let i=0;i<30*4 && !p.check;i++) p.update(1/30);
    assert.equal(p.check?.pd,pd);
    assert.equal(p.seen,false);
    assert.equal(p.hud.text,"Officer checking you out");
    p.player.speed=run ? 7 : 0;
    if(!run) pd.h.group.position.z=-3;
    for(let i=0;i<30*4;i++) p.update(1/30);
    assert.equal(p.check,null);
    assert.equal(p.seen,run);
    assert.ok(said.length>=2,run+": "+said.join(" / "));
  }
});

test("a longer look gives them more: the clothes, then the face",()=>{
  const p=city(),pd=officer(0,0,-12);
  p.cops.push(pd);
  p.seen=true;
  p.watchT=0;
  assert.equal(p.observe({pd},null,.1)&FACE,0);
  assert.ok(p.observe({pd},null,2)&FACE);
  for(let i=0;i<30*3;i++) p.update(1/30);
  assert.equal(p.file.known&(FACE|CLOTHES),FACE|CLOTHES);
});

test("two callers who saw different things both go on file, even mid-search",t=>{
  t.mock.method(Math,"random",()=>.01);
  const p=city(),calls=[];
  p.level=0;
  p.file.learn=((learn)=>function(...a){calls.push(a[0]);return learn.apply(this,a);})(p.file.learn);
  const near={...officer(0,0,-6),brave:1},far={...officer(0,0,-38),brave:1};
  p.peds.witnesses=()=>[far,near];
  p.peds.call=(person,script,secs,go)=>{person.calling={go};return true;};
  p.crime("murder",{x:0,z:0});
  for(const job of p.pending.splice(0)) job.go();
  far.calling.go();
  const first=p.file.known;
  assert.equal(first&FACE,0);
  near.calling.go();
  assert.ok(p.file.known&FACE);
  assert.ok(p.file.known&CLOTHES);
  assert.equal(p.level,2);
});

test("a reported crime with no description shows hollow stars and no symbols",()=>{
  const p=city(),hud=p.hud;
  hud.wantedState=s=>hud.state=s;
  hud.leads=b=>hud.bits=b;
  p.standDown=()=>{};
  p.level=0;
  p.pending=[];
  p.setLevel(1,{seen:false,leads:true});
  assert.equal(hud.state,"hollow");
  assert.equal(hud.bits || 0,0);
  const car={i:3};
  p.vehicles.car=car;
  p.learn(CAR,p.me(car));
  p.syncHud();
  assert.equal(hud.bits,CAR);
  assert.notEqual(hud.state,"hollow");
  p.vehicles.car=null;
  car.x=60; car.z=0;
  p.syncHud();
  assert.equal(hud.bits,0);
  assert.equal(hud.state,"clear");
});

test("standing by the car they're after keeps it on you until you walk away",()=>{
  const p=city(),car={i:9,x:3,z:0};
  p.file.learn(CAR,person({},{car}));
  assert.equal(p.checkDescription(null),CAR);
  p.player.pos.x=-6;
  assert.equal(p.checkDescription(null),CAR);
  p.player.pos.x=-9;
  assert.equal(p.checkDescription(null),0);
});

test("the area stays hot after they give up, and only someone who still fits reopens the case",()=>{
  for(const changed of [false,true]){
    const p=city();
    p.level=2;
    onFile(p,CLOTHES);
    p.standDown=function(){this.file.clear();this.heat=null;this.pending.length=0;};
    p.escape();
    assert.equal(p.level,0);
    assert.ok(p.heat && p.inHeat());
    if(changed) p.look="shirt";
    p.cops.push(officer());
    for(let i=0;i<30*6;i++) p.update(1/30);
    assert.equal(p.level,changed ? 0 : 2);
  }
});

test("heat runs out, and a crime somewhere else starts a new file",()=>{
  const p=city();
  onFile(p,CLOTHES);
  p.standDown=function(){this.file.clear();this.heat=null;};
  p.escape();
  p.t=p.heat.until+1;
  p.update(1/30);
  assert.equal(p.heat,null);
  assert.equal(p.file.known,0);
  onFile(p,CLOTHES);
  p.level=1;
  p.escape();
  p.player.pos.set(900,0,900);
  p.setLevel(1,{seen:false,leads:true});
  assert.equal(p.file.known,0);
});

test("a haircut or a mask takes your face off you",()=>{
  const p=city();
  let face="long|black";
  p.face=()=>face;
  p.knowFace(60000);
  assert.ok(p.checkDescription()&FACE);
  p.masked=()=>true;
  assert.equal(p.checkDescription()&FACE,0);
  p.masked=null;
  face="crop|black";
  assert.equal(p.checkDescription()&FACE,0);
  assert.ok(p.known&FACE,"it stays on file");
});

test("walking out of a shop nobody saw you enter doesn't point you out",()=>{
  const p=city();
  onFile(p,CLOTHES);
  p.onExitBuilding({x:0,z:0,yaw:0},{});
  assert.equal(p.seen,false);
  p.seen=true;
  p.look="shirt";
  p.onExitBuilding({x:0,z:0,yaw:0},{alarmed:true});
  assert.equal(p.seen,false,"in as one person, out as another");
  p.look="coat";
  p.seen=true;
  p.onExitBuilding({x:0,z:0,yaw:0},{alarmed:true});
  assert.equal(p.seen,true);
});

test("an abandoned car moves the search to where it was left",()=>{
  const p=city(),car={i:5,x:70,z:0,y:0},pd=officer(70,0,-15);
  p.cops.push(pd);
  p.file.learn(CAR,person({},{car}));
  p.hotCar=car;
  p.findCar(null);
  assert.equal(p.hotCar,null);
  assert.equal(p.last.x,70);
  assert.equal(p.searches,1);
});

test("the nearest unit goes to where it happened first, and the others don't",()=>{
  const p=city();
  delete p.startSearch;
  p.last.set(0,0,0);
  p.setLevel=()=>{};
  const unit=(id,x)=>({id,cops:[],car:{active:true,pursue:true,x,z:0,a:0,speed:0}});
  p.units.push(unit(1,120),unit(2,60));
  Police.prototype.startSearch.call(p,false);
  assert.equal(p.firstId,2);
  assert.deepEqual(p.pickSearchPoint(2,p.units[1]),{x:0,z:0});
  assert.notDeepEqual(p.pickSearchPoint(1,p.units[0]),{x:0,z:0});
  p.units[1].car.active=false;
  assert.deepEqual(p.pickSearchPoint(1,p.units[0]),{x:0,z:0},"somebody takes over when that car is out of it");
  p.onScene=true;
  assert.notDeepEqual(p.pickSearchPoint(1,p.units[0]),{x:0,z:0},"once it's been checked they all spread out");
});

test("with nothing to go on, officers on foot ask whoever is about",()=>{
  const p=city(),pd=Object.assign(officer(),{state:"chase"}),said=[];
  const by={h:{group:{position:new Vector3(4,0,-14)},p:{outfit:"shirt"}}};
  p.cops.push(pd); p.secondT=0;
  p.peds.nearest=()=>by;
  p.line=(t)=>said.push(t);
  p.secondLook(.1);
  assert.equal(p.second?.who,by.h.group);
  p.secondLook(.1);
  assert.deepEqual(pd.investigateSpot,{x:4,z:-14},"walks over to them");
  p.secondLook(5);
  assert.equal(p.second,null);
  assert.equal(pd.investigateSpot,null);
  assert.equal(said.length,2,"asks, then thanks them");
  // once they have clothes on file, only somebody dressed like that gets a look
  onFile(p,CLOTHES); p.secondT=0;
  p.secondLook(.1);
  assert.equal(p.second,null);
});

test("cruisers locked together out of sight are swapped for fresh ones, not left holding a place",()=>{
  for(const [z,kept] of [[120,false],[30,true]]){
    const p=city(), car={active:true,pursue:true,cop:true,x:0,z,a:0,vx:0,vz:0,speed:0};
    p.vehicles.dyn=new Set([car]); p.recycleT=0;
    p.traffic={hide(c){c.hidden=true;},uncop(){}};
    p.units.push({id:1,car,cops:[]});
    for(let i=0;i<30*8;i++) p.update(1/30);
    assert.equal(p.units.length,kept ? 1 : 0);
    assert.equal(p.vehicles.dyn.has(car),kept);
  }
});
