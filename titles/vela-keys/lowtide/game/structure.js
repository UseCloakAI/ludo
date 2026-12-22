// Plastic zones in body coordinates. The contact solver always uses the same
// 17 stations per face. Detail meshes can sample the ribs more or less finely.
const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
const N=16;
function footprint(h,u) {
  const t=clamp((Math.abs(u-h.along)-h.half)/h.spread,0,1);
  return 1-t*t*(3-2*t);
}

// The inverse of the work integral of a progressively stiffening rail.
// Work and stiffness are per unit vehicle mass, distances in metres.
export function stroke(energy,side,vertical,half) {
  if (vertical) return Math.min(.19,energy/(760+24*Math.sqrt(energy)));
  const yieldForce=side ? 108 : 179;
  const stiffness=side ? 490 : 225;
  const work=.5*energy*(side ? 1.36 : 1)/(1+.13*half);
  return Math.min(side ? .44 : .72,2*work/(yieldForce+Math.sqrt(yieldForce**2+2*stiffness*work)));
}

// A transverse beam on elastic supports. Relax bending between neighbouring
// sections. Rails and pillars resist intrusion. Cache only the solved samples.
export function sections(m,h,tier) {
  const count=[65,25,13][tier], span=h.side?m.L:m.W;
  const force=new Float32Array(count), def=new Float32Array(count);
  const support=new Float32Array(count);
  for(let i=0;i<count;i++) {
    const u=span*(i/(count-1)-.5);
    const dist=h.side ? Math.min(Math.abs(u-m.cab.zf),Math.abs(u-m.cab.zr),Math.abs(u-(m.cab.zB??0))) :
      Math.abs(Math.abs(u)-m.track*.37);
    support[i]=1+(h.side ? .42 : .23)*Math.exp(-dist*dist/.026);
    force[i]=footprint(h,u);
    def[i]=force[i]/support[i];
  }
  const bend=(.085*(count-1)/span)**2;
  for(let pass=0;pass<[10,4,2][tier];pass++) {
    for(let j=0;j<count;j++) {
      const i=pass%2?count-1-j:j;
      def[i]=(force[i]+bend*(def[Math.max(0,i-1)]+def[Math.min(count-1,i+1)]))/(support[i]+2*bend);
    }
  }
  if (!tier) return def;
  return Uint8Array.from(def,x=>Math.round(255*x));
}

export function sample(values,t) {
  const f=clamp(t,0,1)*(values.length-1), i=Math.min(values.length-2,Math.floor(f));
  const x=values[i]+(values[i+1]-values[i])*(f-i);
  return values.BYTES_PER_ELEMENT===1 ? x/255 : x;
}

// Store permanent loss of stroke. Advance through the collapsed part of
// the hull over the compression interval without adding rebound energy.
export function compress(c,h) {
  if(h.vertical || h.depth<.025 || c.flip || c.airT>.001) return;
  const state=c.structure ||= {};
  const row=state[h.face] ||= new Float32Array(N+1);
  const span=h.side?c.m.L:c.m.W;
  const t=h.along/span+.5, before=sample(row,t);
  const cap=h.side ? .40 : .64;
  for(let i=0;i<=N;i++){
    const weight=footprint(h,span*(i/N-.5));
    row[i]+=Math.min(cap-row[i],h.depth*weight*(1-row[i]/cap));
  }
  const travel=sample(row,t)-before;
  if(travel<.01) return;
  h.animate=true;
  h.travel=travel;
}

// Split the resolved impulse over the available crush distance. Both
// bodies receive equal and opposite increments, including friction. If a
// second contact or braking stops the closing motion, discard unused work.
function transfer(p,fraction) {
  const {a,b,jx,jz,ta,tb}=p;
  a.vx+=fraction*jx/a.S.mass; a.vz+=fraction*jz/a.S.mass;
  a.om+=fraction*ta/a.S.Iz;
  if (b) {
    b.vx-=fraction*jx/b.S.mass; b.vz-=fraction*jz/b.S.mass;
    b.om-=fraction*tb/b.S.Iz;
  }
}

export function spreadImpact(list,a,b,ct,v,travel,dt) {
  if (!list || !(dt>0) || (!ct.jx && !ct.jz) || !(travel>.075) || a.airT || b?.airT) return;
  const duration=Math.min(.11,2*travel/v+dt);
  if (duration<=dt*2) return;
  const {jx,jz,ta,tb}=ct;
  const norm=(jx*jx+jz*jz)*(1/a.S.mass+(b?1/b.S.mass:0))
    +ta*ta/a.S.Iz+(b?tb*tb/b.S.Iz:0);
  const p={a,b,ai:a.i,bi:b?.i,jx,jz,ta,tb,norm,duration,left:1-dt/duration};
  transfer(p,-p.left);
  list.push(p);
}

export function advanceCrush(list,dt,only) {
  for(let i=list.length-1;i>=0;i--){
    if(only && !only(list[i])) continue;
    const p=list[i],{a,b,jx,jz,ta,tb}=p;
    if(a.i!==p.ai || b?.i!==p.bi || a.hidden || b?.hidden) { list.splice(i,1); continue; }
    const work=jx*a.vx+jz*a.vz+ta*a.om-(b?jx*b.vx+jz*b.vz+tb*b.om:0);
    // Delta KE = step*work + step²*norm/2. Limit the final increment
    // to avoid injecting energy even when interrupted by another crash.
    const step=Math.min(p.left,dt/p.duration,Math.max(0,-2*work/p.norm));
    transfer(p,step);
    p.left-=step;
    if(p.left<1e-7 || step<dt/p.duration) list.splice(i,1);
  }
}

// A broad contact bridges a local dent. A narrow post can reach into it.
export function recess(c,ct,sign=1) {
  if(!c.structure || c.flip) return 0;
  const sn=Math.sin(c.a),cs=Math.cos(c.a);
  const nx=-sign*(ct.n[0]*cs-ct.n[1]*sn), nz=-sign*(ct.n[0]*sn+ct.n[1]*cs);
  const side=Math.abs(nx)>Math.abs(nz);
  const row=c.structure[side?(nx>0?"left":"right"):(nz>0?"front":"rear")];
  if(!row) return 0;
  const x=ct.p[0]-c.x,z=ct.p[1]-c.z, span=side?c.m.L:c.m.W;
  const t=.5+(side?x*sn+z*cs:x*cs-z*sn)/span;
  const r=ct.width*.5/span;
  return Math.min(sample(row,t),sample(row,t-r),sample(row,t+r))*Math.abs(side?nx:nz);
}
