import test from "node:test";
import assert from "node:assert/strict";
import {CaseFile,person,glimpse,recognise,oddness,starState,describe,hairOf,SURE,FACE,CLOTHES,CAR,WEAPON,CAMERA} from "../lowtide/game/evidence.js";
import {call} from "../lowtide/game/witness.js";

const you=o=>person({},{outfit:"coat|#111|#222",face:"f|bob",wearing:"a coat",...o});

test("a lead fits only while it's still true of you, and fits again if you go back to it",()=>{
  const file=new CaseFile(),car={i:7,paint:1};
  assert.equal(file.learn(CLOTHES|CAR|FACE|WEAPON,you({car,weapon:"pistol"})),CLOTHES|CAR|FACE|WEAPON);
  assert.equal(file.learn(CLOTHES|CAR,you({car})),0,"the same facts twice aren't news");
  assert.equal(file.match(you({car,weapon:"pistol"})),CLOTHES|CAR|FACE|WEAPON);
  assert.equal(file.match(you({car:{i:8}})),CLOTHES|FACE);
  assert.equal(file.match(you({outfit:"shirt|#111|#222"})),FACE);
  assert.equal(file.match(you({outfit:"shirt|#111|#222",masked:true})),0);
  assert.equal(file.match(you()),CLOTHES|FACE);
  assert.equal(file.known,CLOTHES|CAR|FACE|WEAPON,"none of that takes it off the file");
});

test("a respray or a recycled traffic slot is a different car",()=>{
  const file=new CaseFile(),car={i:7,paint:1};
  file.learn(CAR,you({car}));
  car.paint=2;
  assert.equal(file.match(you({car})),0);
  car.paint=1;
  car.i=8;
  assert.equal(file.match(you({car})),0);
});

test("nobody learns a masked face, a car you're not in or a weapon you haven't got",()=>{
  const file=new CaseFile();
  assert.equal(file.learn(FACE|CAR|WEAPON,you({masked:true})),0);
  assert.equal(file.known,0);
});

test("distance, light, time and glass decide what a look gives them",()=>{
  assert.equal(glimpse({dist:60}),0);
  assert.equal(glimpse({dist:30}),CLOTHES);
  assert.equal(glimpse({dist:10}),CLOTHES|FACE);
  assert.equal(glimpse({dist:10,facing:false}),CLOTHES);
  assert.equal(glimpse({dist:10,masked:true}),CLOTHES);
  assert.equal(glimpse({dist:16,secs:.1}),CLOTHES);
  assert.equal(glimpse({dist:16,light:.6}),CLOTHES);
  assert.equal(glimpse({dist:30,armed:true}),CLOTHES|WEAPON);
  assert.equal(glimpse({dist:60,inCar:true}),CAR);
  assert.equal(glimpse({dist:14,inCar:true}),CAR);
  assert.equal(glimpse({dist:6,inCar:true}),CAR|CLOTHES|FACE);
  assert.equal(glimpse({dist:20,air:true})&FACE,0);
});

test("a clean car hides what they know about you until they're right on top of you",()=>{
  assert.ok(recognise(CAR,{dist:70,inCar:true})>=SURE);
  assert.equal(recognise(CLOTHES|FACE,{dist:30,inCar:true}),0);
  assert.ok(recognise(CLOTHES,{dist:8,inCar:true})>=SURE);
  assert.ok(recognise(CLOTHES,{dist:30})>=SURE);
  assert.ok(recognise(FACE,{dist:30})<SURE);
  assert.ok(recognise(FACE,{dist:10})>=SURE);
  assert.ok(recognise(CAMERA,{dist:5})<SURE,"a tape on its own is only a reason to look twice");
  assert.equal(recognise(0),0);
});

test("with nothing on you, only acting like a suspect makes you one",()=>{
  assert.ok(oddness({speed:2})<.3);
  assert.ok(oddness({speed:5,near:true})>=.3);
  assert.ok(oddness({speed:5,near:true,fresh:true})<SURE);
  assert.ok(oddness({speed:7.4,near:true,fresh:true})>=SURE);
  assert.ok(oddness({speed:7.4,near:true,fresh:true,cleared:true})<.3);
  assert.ok(oddness({masked:true})>=SURE);
  for(const k of ["gun","copCar","bolted"]) assert.equal(oddness({[k]:true,cleared:true}),1,k);
});

test("the stars follow what they have on you",()=>{
  const base={level:2,seen:false,grace:0,since:99,known:0,match:0};
  assert.equal(starState({...base,level:0}),"");
  assert.equal(starState(base),"hollow");
  assert.equal(starState({...base,seen:true}),"chase");
  assert.equal(starState({...base,seen:true,grace:.3}),"lost");
  assert.equal(starState({...base,known:CLOTHES,match:CLOTHES,since:1}),"lost");
  assert.equal(starState({...base,known:CLOTHES,match:CLOTHES}),"hunt");
  assert.equal(starState({...base,known:CLOTHES}),"clear");
});

test("a description says no more than the leads behind it",()=>{
  const p={sex:0,age:24,hair:"bob01",hairColor:"#1a1818",outfit:"female_dress01"};
  assert.equal(describe(p,0),"an unidentified suspect");
  assert.equal(describe(p,CLOTHES),"a woman wearing a retro dress");
  assert.match(describe(p,FACE),/^a woman in her twenties, with a black bob$/);
  assert.equal(hairOf({hair:"bald"}),"a shaved head");
});

test("a caller only says what they saw, in words that read right",()=>{
  const base={kind:"murder",dead:true,victim:"man",perp:"woman",dist:10,said:true,carDesc:"",wearing:"",hair:""};
  for(let i=0;i<300;i++){
    const blind=call({...base,bits:0,sawSuspect:false,perp:null},"Bay Ave",.5).join(" ");
    assert.doesNotMatch(blind,/wearing|undefined|\$/);
    const full=call({...base,bits:FACE|CLOTHES|CAR,wearing:"a retro dress",hair:"a black bob",carDesc:"a red Marlin",fleeDir:"north"},"Bay Ave",.5).join(" ");
    assert.match(full,/retro dress.*black bob/);
    assert.match(full,/red Marlin, heading north/);
    const hair=call({...base,bits:FACE,hair:"a black bob"},"Bay Ave",.5).join(" ");
    assert.match(hair,/She's got a black bob[.!]/);
    assert.doesNotMatch(full+hair,/undefined|\$|\[|\]/);
  }
});
