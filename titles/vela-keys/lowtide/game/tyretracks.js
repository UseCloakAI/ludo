import * as THREE from "three";

// One bounded ribbon buffer. Each quad owns its two ends, so overwriting
// an old segment never connects unrelated strips. X across the tyre, Y age
// and Z opacity are packed into one attribute alongside the position.
export class TyreTracks {
  constructor(scene, capacity=512) {
    this.capacity=capacity;
    this.previous=Array.from({length:4},()=>({active:false}));
    this.time=0;
    this.count=0;
    this.lastMark=-Infinity;
    const geometry=new THREE.BufferGeometry();
    this.data=new THREE.InterleavedBuffer(new Float32Array(capacity*24),6);
    this.data.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute("position",new THREE.InterleavedBufferAttribute(this.data,3,0));
    geometry.setAttribute("track",new THREE.InterleavedBufferAttribute(this.data,3,3));
    const index=new Uint16Array(capacity*6);
    for(let i=0;i<capacity;i++){
      const v=4*i;
      index.set([v,v+1,v+2,v+2,v+1,v+3],i*6);
    }
    geometry.setIndex(new THREE.BufferAttribute(index,1));
    geometry.setDrawRange(0,0);
    const material=new THREE.ShaderMaterial({
      transparent:true,depthWrite:false,side:THREE.DoubleSide,forceSinglePass:true,
      polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,
      uniforms:{clock:{value:0}},
      vertexShader:`
        attribute vec3 track;
        uniform float clock;
        varying vec2 tyre;
        void main(){
          vec4 p=modelViewMatrix*vec4(position,1.);
          float fade=(1.-smoothstep(9.,16.,clock-track.y))*(1.-smoothstep(38.,65.,-p.z));
          tyre=vec2(track.x,track.z*fade);
          gl_Position=projectionMatrix*p;
        }`,
      fragmentShader:`
        varying vec2 tyre;
        void main(){
          float x=abs(tyre.x);
          float tread=1.-.27*(1.-smoothstep(.025,.1,abs(x-.42)));
          float edge=1.-smoothstep(.73,1.,x);
          gl_FragColor=vec4(.013,.011,.01,tyre.y*edge*tread);
        }`
    });
    this.mesh=new THREE.Mesh(geometry,material);
    this.mesh.visible=false;
    this.mesh.frustumCulled=false;
    this.mesh.renderOrder=1;
    scene.add(this.mesh);
  }

  edge(offset,x,y,z,dx,dz,opacity) {
    const a=this.data.array;
    for(let side=-1;side<=1;side+=2){
      a[offset++]=x+dx*side;
      a[offset++]=y+.022;
      a[offset++]=z+dz*side;
      a[offset++]=side;
      a[offset++]=this.time;
      a[offset++]=opacity;
    }
  }

  update(c,env,dt,low) {
    this.time+=dt;
    this.mesh.material.uniforms.clock.value=this.time;
    this.mesh.visible=this.time-this.lastMark<16;
    const start=this.count;
    const grounded=c && !c.airT && !c.inWater && !c.flip && c.wy;
    const sn=grounded ? Math.sin(c.a) : 0, cs=grounded ? Math.cos(c.a) : 1;
    const speed=grounded ? Math.hypot(c.vx,c.vz) : 0;
    for(let i=0;i<4;i++){
      const p=this.previous[i];
      if(!grounded || speed<.6 || env.kinds[i]==="water"){ p.active=false; continue; }
      const loose=env.kinds[i]==="sand" || env.kinds[i]==="grass";
      const slip=(i<2 ? c.slipF : c.slipR) || 0;
      const scrub=Math.max((slip-.13)*2.3,c.spin?.[i] || 0);
      const alpha=loose ? .24 : Math.min(1,scrub)*.61*(1-.68*env.wetness);
      if(alpha<.04){ p.active=false; continue; }
      const lx=c.S.wx[i], lz=c.m.axle[i>>1];
      const x=c.x+lx*cs+lz*sn, z=c.z-lx*sn+lz*cs, y=c.wy[i];
      const dx=x-p.x,dz=z-p.z,ds=dx*dx+dz*dz;
      const continuing=p.active && p.car===c && ds<9 && Math.abs(y-p.y)<.38;
      if(continuing && ds<(low?.25:.09)) continue;
      const width=Math.min(.16,c.S.R*.39);
      let nx=continuing ? dz*width/Math.sqrt(ds) : cs*width;
      let nz=continuing ? -dx*width/Math.sqrt(ds) : -sn*width;
      if(continuing && nx*p.nx+nz*p.nz<0){ nx=-nx; nz=-nz; }
      if(continuing){
        const offset=(this.count++ % this.capacity)*24;
        this.edge(offset,p.x,p.y,p.z,p.nx,p.nz,p.alpha);
        this.edge(offset+12,x,y,z,nx,nz,alpha);
      }
      p.x=x; p.y=y; p.z=z; p.car=c; p.active=true;
      p.nx=nx; p.nz=nz; p.alpha=continuing ? alpha : 0;
    }
    if(start===this.count) return;
    this.mesh.visible=true;
    this.lastMark=this.time;
    this.mesh.geometry.setDrawRange(0,Math.min(this.capacity,this.count)*6);
    const from=start%this.capacity, end=from+this.count-start;
    this.data.clearUpdateRanges();
    this.data.addUpdateRange(from*24,(Math.min(end,this.capacity)-from)*24);
    if(end>this.capacity) this.data.addUpdateRange(0,(end-this.capacity)*24);
    this.data.needsUpdate=true;
  }
}
