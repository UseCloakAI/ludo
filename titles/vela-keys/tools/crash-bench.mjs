// node --import ./titles/vela-keys/tools/pulse-instinct/three-loader.mjs titles/vela-keys/tools/crash-bench.mjs
// Warm geometry, then time a fresh car's impact through the final panel
// position. Includes private mesh creation, excludes rendering and disposal.
import {Scene,Vector3} from "three";
import {Fleet} from "../lowtide/game/carrender.js";
import {MODEL} from "../lowtide/game/carmodels.js";
import {impactLoad} from "../lowtide/game/carimpact.js";
import {compress} from "../lowtide/game/structure.js";

for(const tier of [0,1,2]){
  const fleet=new Fleet(new Scene(),{range:[260,165,105][tier]});
  fleet.veryLow=tier===2;
  const times=[];
  for(let i=0;i<60;i++){
    const c={x:0,z:0,y:0,a:0,m:MODEL.marlin};
    const side=i%3===2;
    const p=side?new Vector3(.92,.54,.55):new Vector3(i%3 ? .56 : 0,.53,2.33);
    const n=side?new Vector3(-1,0,0):new Vector3(0,0,-1);
    const t=performance.now();
    const load=impactLoad(c.m,p,n,15.65,1,[1.84,.64,.25][i%3]);
    compress(c,load);
    const d=fleet.detail(c);
    d.hit(p,n,load.speed,1,load);
    while(d.pulse)d.advanceDent(1/60);
    if(i>=12)times.push(performance.now()-t);
    fleet.drop(c);
  }
  times.sort((a,b)=>a-b);
  console.log(["High","Low","Very Low"][tier], "impact CPU ms median",times[24].toFixed(2),"p95",times[45].toFixed(2));
}
