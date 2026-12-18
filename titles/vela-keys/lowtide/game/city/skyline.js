import * as THREE from "three";

import {RoofProfiles} from "./roof-profile.js?v=dev";

// Keep the lower tiers free of preprocessing and texture uploads. Build off the
// main thread when available. Fade in a complete map so no rows appear unfinished.
export class WindowSkyline {
  constructor(){
    this.uniforms={uRoofProfile:{value:null},uRoofScale:{value:0},uRoofMix:{value:0}};
    this.job=null;
    this.worker=null;
    this.queued=false;
    this.active=false;
    // A busy tab can go many seconds without an idle callback. Bound the
    // wait as well as the amount of work we do when the callback fires.
    this.schedule=globalThis.requestIdleCallback ?
      fn=>globalThis.requestIdleCallback(fn,{timeout:175}) : fn=>setTimeout(fn,16);
    this.slice=()=>{
      this.queued=false;
      if(!this.active) return;
      const job=this.job, end=performance.now()+2;
      do { job.row(); } while(job.next<job.blocks.length && performance.now()<end);
      if(job.next<job.blocks.length) return this.queue();
      this.install(job.data,job.blocks.length);
      this.job=null;
    };
  }
  install(data,count){
    const map=new THREE.DataTexture(data,data.length/(4*count),count,THREE.RGBAFormat);
    map.wrapS=THREE.RepeatWrapping;
    map.minFilter=map.magFilter=THREE.LinearFilter;
    map.needsUpdate=true;
    this.uniforms.uRoofProfile.value=map;
    this.uniforms.uRoofScale.value=1/count;
  }
  startWorker(buildings){
    const worker=this.worker=new Worker(new URL("./roof-profile.js?v=dev",import.meta.url),{type:"module"});
    worker.onmessage=({data})=>{
      if(worker!==this.worker) return;
      this.stopWorker();
      this.install(data,buildings.length);
    };
    worker.onerror=()=>{
      if(worker!==this.worker) return;
      this.stopWorker();
      this.job=new RoofProfiles(buildings);
      this.queue();
    };
    worker.postMessage(buildings);
  }
  stopWorker(){
    this.worker?.terminate();
    this.worker=null;
  }
  queue(){
    if(this.queued) return;
    this.queued=true;
    this.schedule(this.slice);
  }
  enable(buildings,active){
    this.active=active && buildings.length>0;
    if(!this.active) {
      this.stopWorker();
      this.uniforms.uRoofMix.value=0;
      return;
    }
    if(this.uniforms.uRoofProfile.value || this.worker) return;
    if(!this.job && typeof Worker==="function"){
      try { this.startWorker(buildings); return; }
      catch { this.stopWorker(); } // e.g. a sandboxed offline player
    }
    if(!this.job) this.job=new RoofProfiles(buildings);
    this.queue();
  }
  update(dt){
    if(this.active && this.uniforms.uRoofProfile.value){
      const mix=this.uniforms.uRoofMix;
      mix.value=Math.min(1,mix.value+dt*2);
    }
  }
}

export const skylineGLSL = `
uniform sampler2D uRoofProfile;
uniform float uRoofScale, uRoofMix;
float roofCover(vec2 roof,float y,float slope){
  float height=roof.y-y-roof.x*slope;
  return smoothstep(.5,2.,roof.x)*smoothstep(-1.2,1.2,height);
}
vec3 windowLight(vec3 ray,vec3 wp,vec3 normal,float building,float tint){
  vec3 env=skyProbe(ray);
  float facing=clamp(abs(dot(ray,normal)),0.,1.);
  float graze=1.-facing;
  float reflectance=.115+.44*graze*graze;
  float horizon=length(ray.xz);
  if(uRoofMix>0. && building>.5 && horizon>.05){
    float u=atan(ray.z,ray.x)*.15915494309;
    vec4 roof=texture2D(uRoofProfile,vec2(u,(building-.5)*uRoofScale))*255.;
    float slope=ray.y/horizon;
    float nearWall=roofCover(roof.xy,wp.y,slope);
    float tower=roofCover(roof.zw,wp.y,slope);
    float shade=uRoofMix*max(nearWall,tower*.85);
    vec3 haze=coastHorizon*mix(.26,.13,nearWall);
    env=mix(env,haze,shade);
    float glint=max(0.,dot(ray,coastSun));
    env+=coastLight*pow(glint,240.)*(1.-shade)*uRoofMix*(1.-coastRain);
  }
  return env*reflectance*mix(vec3(.63,.8,.94),vec3(1.04,1.02,.97),tint);
}
`;
