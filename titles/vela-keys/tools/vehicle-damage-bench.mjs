// From titles/vela-keys:
// node --import ./tools/pulse-instinct/three-loader.mjs tools/vehicle-damage-bench.mjs
// Time a first impact on a fresh car with the model cache warm. Includes
// instance promotion, damage, glass and debris. Excludes drawing and audio.
import { Scene } from "three";
import { MODEL } from "../lowtide/game/carmodels.js?v=dev";
import { Fleet } from "../lowtide/game/carrender.js?v=dev";
import { Damage } from "../lowtide/game/cardamage.js?v=dev";
import { initPhys } from "../lowtide/game/carphys.js?v=dev";
import { Vehicles } from "../lowtide/game/vehicles.js?v=dev";

const scene=new Scene(), fleet=new Fleet(scene);
const vehicles=Object.assign(Object.create(Vehicles.prototype),{fleet,sfx:{}});
const damage=vehicles.damage=new Damage({scene,vehicles,world:{}});
fleet.warm(MODEL.marlin);
function sample(speed) {
  const car={x:0,z:0,a:0};
  initPhys(car,MODEL.marlin);
  const point=[0,car.S.hl], normal=[0,-1];
  const start=performance.now();
  vehicles.hit(car,point,normal,speed,null,.55);
  const ms=performance.now()-start;
  if (speed===2 && car.detail) throw Error("Tap allocated a private body");
  if (speed>=9 && !car.detail?.dirty) throw Error("Impact did not damage body");
  damage.active.delete(car);
  fleet.drop(car);
  return ms;
}
const speeds=[2,9,21,30];
for(let i=0;i<24;i++) for(const speed of speeds) sample(speed);
console.log("First impact CPU time in ms, warm cache, no rendering");
for(const speed of speeds) {
  const times=Array.from({length:100},()=>sample(speed)).sort((a,b)=>a-b);
  console.log(speed,"m/s  median",times[49].toFixed(3)," p95",times[94].toFixed(3));
}
