// Shared between the Node skeleton fixture and the browser's loaded player.
// Run on a disposable character. Flat, ramp and stair fixtures make failures
// independent of spawning, traffic and time of day.
export function exercise(p) {
  const result = {}, l = p.locomotion, graph = p.graph;
  const input = {keys:[],pad:{on:false,lx:0,ly:0},down(...codes){return codes.some(c=>this.keys.includes(c));}};
  const run = ["KeyS"], walk = ["KeyS","AltLeft"], sprint = ["KeyS","ShiftLeft"];
  const flat = ()=>0, free = ()=>{};
  const prev = p.pos.clone(), sample = p.pos.clone();
  const contacts = [p.footing.left,p.footing.right];
  const world = p.w = {heightAt:flat, grid:{resolve:free}};
  const landings = [];
  p.afterPose = p.onStep = null;
  p.onLand = v=>landings.push(v);
  const check = (ok,name)=>{ if (!ok) throw Error("locomotion: "+name); };
  let fps = 60, ticks = 0, worst = 0, stable = 0, checked = 0, peakYaw = 0;
  function step(keys=[],camera=0,dt=1/fps) {
    input.keys = keys;
    p.update(dt,input,camera);
    ticks++;
    peakYaw = Math.max(peakYaw,Math.abs(l.angular));
    check(Number.isFinite(p.pos.x+p.pos.z+p.pos.y+p.yaw+p.speed+graph.phase),"finite root");
    for (const foot of contacts) {
      const [thigh,knee,ankle] = foot.chain;
      check(Number.isFinite(thigh.quaternion.w+knee.quaternion.w+ankle.quaternion.w),"finite pose");
      if (foot.planted && foot.lock>.95) {
        const error = ankle.getWorldPosition(sample).distanceTo(foot.target);
        worst = Math.max(worst,error);
        if (error<.005) stable++;
        checked++;
      }
    }
  }
  function hold(seconds,keys=[],camera=0) {
    for (let i=0;i<Math.round(seconds*fps);i++) step(keys,camera);
  }
  function reset() {
    world.heightAt=flat; world.grid.resolve=free;
    input.pad.on=false;
    p.aimYaw=null; p.pos.set(0,0,0); p.yaw=p.speed=0; p.vel.set(0,0,0);
    p.ground=true; p.swim=false; p.graph.stop(); p.resetLanding(); p.rest();
    hold(.6);
  }
  // An ankle can track its target exactly even while the knee flips.
  // Check actual joints relative to the moving capsule through toe-off,
  // vertical shoe recovery, and repeated turns in both directions.
  let kneeSpeed=0, shoeRate=0;
  for (fps of [30,60,120]) {
    reset();
    hold(1,run);
    const knees=contacts.map(f=>f.chain[1].getWorldPosition(sample).sub(p.pos).clone());
    const shoes=contacts.map(f=>f.rotation.clone());
    for(let i=0;i<fps*5;i++) {
      const time=i/fps;
      step(time<1 ? run : sprint,time<2 ? 0 : 1.3*Math.sin((time-2)*1.5));
      contacts.forEach((f,j)=>{
        f.chain[1].getWorldPosition(sample).sub(p.pos);
        kneeSpeed=Math.max(kneeSpeed,knees[j].distanceTo(sample)*fps);
        shoeRate=Math.max(shoeRate,shoes[j].angleTo(f.rotation)*fps);
        knees[j].copy(sample);
        shoes[j].copy(f.rotation);
      });
    }
  }
  check(kneeSpeed<10,"knee flick "+kneeSpeed);
  check(shoeRate<40,"shoe twist "+shoeRate);
  fps=60;
  reset();
  const rest = graph.phase;
  hold(60);
  check(!p.speed && graph.phase===rest && p.pos.length()<.001,"idle drift");
  for(let i=0;i<8;i++){hold(.1,run);hold(.12);}
  check(p.pos.z>.3 && graph.phase!==rest,"tap travel and phase");
  reset();
  hold(1,walk); check(Math.abs(p.speed-2)<.01 && !graph.running,"walk");
  const start=p.pos.z;
  hold(.6);check(!p.speed && p.pos.z-start<.3,"walk release");
  hold(.8,walk);hold(.16,run); check(graph.running && p.speed<4,"walk to jog");
  hold(1.8,sprint); check(p.sprinting && p.speed>7.3,"sprint");
  const release=p.pos.z;
  hold(.6);check(p.speed<.001 && p.pos.z-release>1 && p.pos.z-release<1.3,"sprint stop");
  for(let i=0;i<20;i++) hold(.1,[i%2?"KeyA":"KeyD"]);
  check(Math.abs(p.pos.x)<1,"rapid left/right");
  reset();
  hold(2,sprint);
  const z=p.pos.z;
  hold(.1,["KeyW","ShiftLeft"]);
  check(p.vel.z>7 && p.vel.z<7.4 && l.skid.active,"reversal plant");
  hold(1,["KeyW","ShiftLeft"]);
  check(p.speed<.01 && p.pos.z-z>3.9 && p.pos.z-z<4 && l.skid.load>.35,"skid and gather");
  hold(.9,["KeyW","ShiftLeft"]);
  check(p.vel.z < -4 && p.pos.z-z<1.7,"pivot exit");
  hold(.6,["KeyW","ShiftLeft"]);
  check(p.pos.z<z && !l.skid.active,"reverse travel");
  for(const arc of [4,1,-1]) {
    reset();
    for(let i=0;i<fps*4;i++) {
      const t=i/fps;
      step(run,arc<0 ? 2.1*Math.sin(t*2) : arc*t);
    }
    check(p.speed>2.5 && p.pos.length()>1,"circle/figure eight");
  }
  reset();
  for(let i=0;i<120;i++)step(walk,i/60);
  check(p.yaw>1.7 && p.pos.x>2,"walking camera");
  hold(.7);
  const yaw=p.yaw;
  for(let i=0;i<180;i++)step([],i/18);
  check(p.yaw===yaw && !p.speed,"free orbit");
  let lifted=0;
  for(const degrees of [45,90,135,180]) {
    p.aimYaw=p.yaw+degrees*Math.PI/180;
    for(let i=0;i<60;i++) {
      step();
      if(p.footing.stepping)lifted++;
    }
    check(Math.abs(Math.sin((p.yaw-p.aimYaw)/2))<.01,"facing "+degrees);
  }
  check(lifted>15,"reposition");
  reset();
  for(const sign of [1,-1]) {
    world.heightAt=(x,z)=>sign*z*.17;
    p.pos.set(0,0,0);
    hold(1.2,walk); check(p.ground && p.pos.y*sign>.25 && l.normal.z*sign<-.1,"slope");
  }
  reset();
  world.heightAt=(x,z)=>.12*Math.max(0,Math.min(6,Math.floor(z/.45)));
  hold(2,walk);check(p.ground && p.pos.y>.7,"curbs and stairs");
  reset();
  world.grid.resolve=pos=>{pos.z=Math.min(pos.z,3);};
  hold(2,sprint);
  const ph=graph.phase;
  hold(.5,sprint); check(p.speed<.001 && ph===graph.phase && !graph.moving,"wall");
  reset();
  for(const keys of [[],sprint]) {
    hold(2,keys);step([...keys,"Space"]);
    check(!p.ground && p.vel.y>0,"jump launch");
    hold(.8,keys);
    check(p.ground && !p.jumpPose.flying,"land");
  }
  for(const height of [.65,2,4]) {
    reset(); p.ground=false; p.pos.y=height;
    hold(1.2);
    check(p.ground && Math.abs(landings.at(-1)-Math.sqrt(36*height))<.02,"fall "+height);
  }
  reset();
  for(let i=0;i<16;i++){ hold(.16,i%2?walk:sprint);hold(.1); }
  for(let i=0;i<36;i++) hold(.08,[walk,run,sprint][i%3]);
  hold(1,run);check(graph.running && !graph.one,"interrupts");
  input.pad.on=true;
  for (const fraction of [.04,.16,.32,.55,.75,1]) {
    input.pad.ly=fraction;
    hold(.9,["ShiftLeft"]);
    check(p.speed>(result.analog || 0),"continuous analog");
    result.analog=p.speed;
  }
  reset();
  p.aimYaw=0;
  for(const key of ["KeyD","KeyW","KeyA"]) {
    hold(.8,[key]);check(Math.abs(p.yaw)<.01 && p.speed>2,"aimed steps");
  }
  const routes=[], cuts=[], curves=[];
  for(fps of [20,30,60,90,120,144]) {
    reset(); hold(2,sprint); hold(1,["KeyD","ShiftLeft"]); hold(.5);
    routes.push([fps,p.pos.x,p.pos.z,graph.phase]);
    check(!p.speed && p.pos.x>3,"rate "+fps);
    reset(); hold(2,sprint);
    const entry = p.pos.z;
    let peak = 0, turned = 0;
    for(let i=1;i<=2*fps;i++) {
      step(["KeyW","ShiftLeft"]);
      peak = Math.max(peak,p.pos.z-entry);
      check(Math.abs(l.acceleration.z)<10.6 && Math.abs(l.angular)<5.7,"reversal force "+fps);
      if (!turned && p.vel.z<-.000001) turned = i/fps;
    }
    cuts.push([fps,peak,turned,p.pos.z-entry]);
    check(Math.abs(peak-3.9114)<.003 && turned>=1.122 && turned<=1.123+1/fps,"skid duration "+fps);
    check(Math.abs(p.pos.z-entry-1.616)<.01 && Math.abs(p.pos.x)<.001,"skid exit "+fps);
    reset(); hold(2,sprint);
    for(let i=0;i<fps;i++) {
      step(sprint,2*i/fps);
      check(!l.skid.active && p.speed>5.8,"sweeping turn "+fps);
    }
    curves.push([fps,p.lean,p.speed,l.curve]);
    check(Math.abs(p.lean+.183)<.01 && Math.abs(p.speed-5.98)<.04,"corner bank "+fps);
  }
  for(const [,x,z] of routes)check(Math.hypot(x-routes[0][1],z-routes[0][2])<.14,"rate divergence");
  reset();hold(1,sprint);
  prev.copy(p.pos);step(sprint,1,.35);
  check(p.pos.distanceTo(prev)<.75,"bounded spike");hold(1,sprint,1);
  check(p.speed>7,"spike recovery");
  check(stable/checked>.97,"stance reach");
  return {ticks,kneeSpeed,shoeRate,routes,cuts,curves,landings,peakYaw,checked,stable,worst};
}
