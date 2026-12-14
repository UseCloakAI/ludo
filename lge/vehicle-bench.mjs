// Run with Node. Pass a second module URL to compare against an earlier solver.
import * as current from "./vehicle.js";
const model = {W:1.8,L:4.3,track:1.54,axle:[1.3,-1.3],wheelR:.32,
  phys:{mass:1250,power:150,top:52,grip:1,cg:.49,brake:1}};
const road=(x,z)=>.04*Math.sin(x*.22)*Math.cos(z*.3);
const env={wetness:.2}, ctl={thr:.7,steer:.09,brk:0};
function measure(solver) {
  const cars=Array.from({length:12},(_,x)=>{
    const c={x,z:0,a:0}; solver.initPhys(c,model); return c;
  });
  const times=[];
  for(let batch=0; batch<36; batch++){
    const start=performance.now();
    for(let f=0;f<120;f++) {
      ctl.steer=f<60?.09:-.09;
      for(const c of cars) {
        solver.step(c,ctl,1/120,env);
        solver.step(c,ctl,1/120,env);
        solver.ride(c,1/60,road);
      }
    }
    if(batch>=6) times.push((performance.now()-start)/120);
  }
  if(cars.some(c=>!Number.isFinite(c.x+c.z+c.roll+c.rpm))) throw Error("Unstable simulation");
  times.sort((a,b)=>a-b);
  return times[15].toFixed(4);
}
console.log("12 cars, 120 Hz dynamics + 60 Hz ride, median batch ms/frame, simulation only");
console.log("LGE",measure(current));
if(process.argv[2]) console.log("reference",measure(await import(process.argv[2])));
