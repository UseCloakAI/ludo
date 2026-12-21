// One row per building in the same order as aBld. Each azimuth stores
// the nearest facade and the roof with the greatest angle above the street.
// Both pairs are (distance, altitude) in metres. Zero distance means open sky.
const bins=256, tau=2*Math.PI, scale=bins/tau;
const cos=new Float64Array(bins), sin=new Float64Array(bins);
for(let i=0;i<bins;i++){
  cos[i]=Math.cos((i+.5)/scale);
  sin[i]=Math.sin((i+.5)/scale);
}

export class RoofProfiles {
  constructor(buildings){
    this.blocks=buildings.map(({pts,h,base=0})=>{
      const x=(pts[0].x+pts[2].x)*.5, z=(pts[0].z+pts[2].z)*.5;
      const radius=Math.hypot(pts[0].x-x,pts[0].z-z);
      return {pts,x,z,radius,roof:Math.min(255,Math.max(1,Math.round(h+base)))};
    });
    this.data=new Uint8Array(bins*4*buildings.length);
    this.next=0;
  }

  row(){
    const {blocks,data,next}=this;
    if(next>=blocks.length) return;
    const origin=blocks[next], start=this.next++*bins*4;
    for(const b of blocks){
      if(b===origin) continue;
      const dx=b.x-origin.x, dz=b.z-origin.z;
      if(dx*dx+dz*dz>(225+b.radius)**2) continue;
      // Rasterise each edge over its shorter angular span. Intersect the
      // sample ray with the actual wall, including rotated street grids.
      const p=b.pts;
      for(let k=0;k<4;k++){
        const a=p[k], e=p[(k+1)&3];
        const x=a.x-origin.x, z=a.z-origin.z;
        const u=e.x-a.x, v=e.z-a.z, cross=x*v-z*u;
        if(Math.abs(cross)<.0001) continue;
        let lo=Math.atan2(z,x)*scale, hi=Math.atan2(z+v,x+u)*scale;
        if(hi-lo>bins/2) hi-=bins;
        if(lo-hi>bins/2) lo-=bins;
        if(lo>hi){ const t=hi; hi=lo; lo=t; }
        for(let j=Math.ceil(lo-.5);j<hi-.5;j++){
          const i=j & (bins-1);
          const depth=cross/(cos[i]*v-sin[i]*u);
          if(!(depth>=1 && depth<=225)) continue;
          const d=Math.round(depth), offset=start+4*i;
          if(!data[offset] || data[offset]>d){
            data[offset]=d;
            data[offset+1]=b.roof;
          }
          if(!data[offset+2] || b.roof*data[offset+2]>d*data[offset+3]){
            data[offset+2]=d;
            data[offset+3]=b.roof;
          }
        }
      }
    }
  }
}

// The worker transfers the pixel buffer once. The same solver runs in
// small slices in browsers where module workers are unavailable.
if(typeof WorkerGlobalScope!=="undefined" && globalThis instanceof WorkerGlobalScope){
  globalThis.onmessage=({data:buildings})=>{
    const job=new RoofProfiles(buildings);
    while(job.next<job.blocks.length) job.row();
    globalThis.postMessage(job.data,[job.data.buffer]);
  };
}
