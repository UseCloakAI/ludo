import { stroke, sample } from "./structure.js?v=dev";
// Game-scale crash calibration. Distances in metres, normal velocities in m/s.
// Convert closing speed to an equivalent barrier hit before any damage work.
// Off-centre contacts divert energy into yaw, and two moving cars share the load.
export const yieldSpeed = 3.2;
const sat = x => Math.min(1, Math.max(0,x));
const ramp = (x,lo,hi) => {
  const t=sat((x-lo)/(hi-lo));
  return t*t*(3-2*t);
};

export function impactLoad(m, point, normal, closing, share=1, width=0) {
  if (closing*share <= yieldSpeed) return null;
  const hw=m.W*.5, hl=m.L*.5;
  const lever=point.z*normal.x-point.x*normal.z;
  const yaw=1/(1+share*lever*lever*3/(hw*hw+hl*hl));
  const speed=closing*share*Math.sqrt(yaw);
  if (speed<=yieldSpeed) return null;
  const vertical=Math.abs(normal.y)>.72;
  const side=!vertical && Math.abs(normal.x)>Math.abs(normal.z);
  const sign=side ? -Math.sign(normal.x) : vertical ? -Math.sign(normal.y) : -Math.sign(normal.z);
  const face=vertical ? (sign>0?"roof":"floor") : side ? (sign>0?"left":"right") : (sign>0?"front":"rear");
  const along=side?point.z:point.x;
  const half=Math.min(width*.5,side?hl:hw);
  const reach=Math.max(0,Math.abs(along)-half);
  const center=1-ramp(reach,.15,hw*.91);
  const strength=m.livery==="swat"?1.23:m.bed||m.kind==="SUV"?1.11:m.cargo?1.06:1;
  // Plastic bending absorbs energy first. Progressive rails stiffen as the
  // available crush distance runs out. Narrow objects load less panel area.
  const energy=(speed*speed-yieldSpeed*yieldSpeed)/(strength*(1+.18*half));
  const depth=stroke(energy,side,vertical,half)*(.33+.67*ramp(speed,5,11));
  const duration=Math.min(.12,Math.max(.025,2*depth/speed));
  const spread=(side ? .34 : .38)+Math.min(.78,speed*.035);
  return {speed,depth,duration,face,side,vertical,sign,along,half,center,spread,x:point.x,y:point.y,z:point.z};
}

// Bound repeated contacts in a solver burst. Allow a harder secondary blow
// or another part of the car to take damage straight away.
export function acceptImpact(c, hit, time) {
  const prev=c.lastImpact, depth=hit.depth;
  if (prev && time-prev.time<.18 && hit.face===prev.face && Math.abs(hit.along-prev.along)<.72) {
    if (hit.speed<=prev.speed*1.15) return false;
    hit.depth=Math.max(0,hit.depth-prev.depth);
  }
  c.lastImpact={time,face:hit.face,along:hit.along,speed:hit.speed,depth};
  if (!hit.depth) return false;
  return true;
}

export function mechanicalLoad(m,hit) {
  const {face,depth,center,side,z,y}=hit;
  const nose=face==="front" && y<m.cab.belt+.12;
  const radiator=nose ? center*Math.max(0,depth-.155)*198 : 0;
  const engine=nose ? center*Math.max(0,depth-.426)*168 : 0;
  const tank=face==="rear" ? Math.max(0,depth-.42)*center :
    side && Math.abs(z-m.axle[1]-.25)<.5 ? Math.max(0,depth-.26) : 0;
  return {radiator,engine,tank,body:Math.min(65,depth*84)};
}

// A wheel is misaligned only by a direct strike at its own corner.
// Toe and camber follow the direction of the blow, with fixed travel stops.
export function suspensionHit(c,h) {
  if (h.vertical || h.speed<11 || h.depth<.075 || h.y>c.m.wheelR*2+.13) return;
  const m=c.m;
  for (let i=0;i<4;i++) {
    const s=i%2 ? -1 : 1, z=m.axle[i>>1];
    if (h.side ? h.sign!==s : (i<2)!==(h.face==="front")) continue;
    const offset=h.side ? Math.abs(h.z-z) : Math.abs(h.x-s*m.track*.5);
    const gap=Math.max(0,offset-h.half);
    const force=(h.side ? h.depth-.075 : h.depth-.31)*(1-ramp(gap,.12,m.wheelR+.16));
    if (force<=0) continue;
    c.camber ||= [0,0,0,0]; c.bent ||= [0,0,0,0];
    c.camber[i]=s*Math.min(.22,Math.abs(c.camber[i])+force*.68);
    c.bent[i]=s*(i<2?-1:1)*Math.min(.115,Math.abs(c.bent[i])+force*.38);
  }
}

// Panel-specific displacement in rest coordinates. Every copy of a seam vertex
// follows the same curve. No random offsets, per-frame springs or mesh rebuilds.
export function deformPanel(g, kind, m, h) {
  const {position,color,aPaint}=g.attributes;
  const {orig:rest,ranges}=g.userData;
  const A=position.array, C=color.array, paint=aPaint.array;
  const cab=m.cab, hw=m.W*.5, hl=m.L*.5;
  const lid=kind==="hood" || kind==="trunk";
  const door=kind==="door" || kind==="door2" || kind==="rear" || kind==="rear2";
  const hinge=h.sign>0 ? cab.zf : Math.max(cab.zr,-hl+.46);
  const longitudinal=!h.side && !h.vertical;
  if (longitudinal && (door || (lid && (kind==="hood")!==(h.sign>0)))) return;
  if (door && h.side && (kind.endsWith("2")?-1:1)!==h.sign) return;
  const span=Math.max(.4,hl-Math.abs(hinge));
  const limit=Math.min(.68,span*.65);
  const axle=m.axle[h.sign>0 ? 0 : 1];
  const gate=kind==="trunk" && (m.cargo || m.bed || cab.hatch);
  const buckle=ramp(h.depth,.06,.52);
  const flare=Math.max(0,h.depth-.075);
  const low=h.along-h.half-h.spread, high=h.along+h.half+h.spread;
  const a=kind.startsWith("rear") ? cab.zB2 ?? Math.max(cab.zr+.14,m.axle[1]+.12) : cab.zB;
  const b=kind.startsWith("rear") ? cab.zB : cab.zf;
  const delta=h.changes ? [] : null;
  let moved=false, scraped=false;
  for (const range of ranges) {
    if (range.removed) continue;
    if (h.side) {
      if (range.z1<low || range.z0>high || (h.sign>0 ? range.x1<hw*.52 : range.x0>-hw*.52)) continue;
    } else {
      if (range.x1<low || range.x0>high) continue;
      if (longitudinal && (h.sign>0 ? range.z1<=hinge : range.z0>=hinge)) continue;
    }
    const tag=range.tag || "";
    const bumper=tag==="bumperF" || tag==="bumperR";
    const rigid=/^(head|tail|sigF|plate|mirror)/.test(tag);
    const {start,count}=range;
    for (let i=start;i<start+count;i++) {
      const j=i*3;
      const x=rigid?range.c[0]:rest[j], y=rigid?range.c[1]:rest[j+1], z=rigid?range.c[2]:rest[j+2];
      const across=(h.side?z:x)-h.along;
      const edge=Math.max(0,Math.abs(across)-h.half);
      if (edge>=h.spread) continue;
      const w=h.sections ? sample(h.sections,.5+(h.side?z/m.L:x/m.W)) : 1-ramp(edge,0,h.spread);
      let dx=0, dy=0, dz=0, wear=0;
      if (longitudinal) {
        // Compression between the nose and firewall (or rear crossmember).
        // Keep the hard cabin and the hinges fixed.
        const t=sat(h.sign*(z-hinge)/span);
        if (!t) continue;
        const crush=w*ramp(t,0,.93);
        const zone=bumper?1:1-ramp(y,cab.belt+.05,cab.roof);
        const travel=Math.min(limit,h.depth)*zone*crush;
        if (!travel) continue;
        // The wheel well resists compression. Keep the arch clear of the
        // tyre while allowing the upper fender to fold out over it.
        const well=ramp(Math.abs(x),hw*.52,hw*.76)*(1-ramp(y,m.wheelR*1.7,m.wheelR*2.34));
        const clearance=Math.max(.035,h.sign*(z-axle)-m.wheelR);
        dz=-h.sign*Math.min(travel,Math.max(0,clearance+limit*(1-well)-Math.abs(A[j+2]-rest[j+2])));
        if (bumper) {
          // A flexible cover curls down when its outer clip pulls free.
          dy=-Math.min(.18,flare*.4)*crush*ramp(Math.abs(x),hw*.35,hw);
        } else if (!rigid) {
          // A stiff rib across the lid produces a ridge with a shallower
          // second fold. The outer wings flare over the wheel wells.
          const crest=.55-.13*Math.abs(x)/hw;
          const rib=Math.max(0,1-Math.abs(t-crest)*3.25);
          const lip=Math.max(0,1-Math.abs(t-.81)*7);
          const upper=ramp(y,m.clear+.2,cab.belt-.08);
          const fold=gate ? .14 : lid ? 1-.35*ramp(Math.abs(x),hw*.45,hw*.82) : .45;
          dy=w*buckle*upper*fold*(.399*rib+.107*lip-.058*ramp(t,.85,1));
          dx=Math.sign(x)*ramp(Math.abs(x),hw*.64,hw)*flare*crush*.18;
        }
        wear=crush*(1-ramp(Math.abs(y-h.y+.046*Math.abs(across)),.027,.145));
      } else if (h.side) {
        // The intrusion bar spreads load along the door. Window frames,
        // latch posts and sills have much less travel than the outer skin.
        if (h.sign*x<hw*.52) continue;
        // Intrusion pulls the beltline and loaded pillar inward. The
        // roof rail carries only a fraction of the load at the sill.
        const frame=w*ramp(h.depth,.035,.27)*ramp(y,m.clear,cab.belt)
          * (1-.52*ramp(y,cab.belt,cab.roof))*ramp(h.sign*x,hw*.52,hw*.8);
        const crease=Math.abs(y-h.y+.095*across);
        const band=1-ramp(crease,.035,.34);
        const sill=ramp(y,m.clear,m.clear+.24);
        const belt=1-ramp(y,cab.belt-.15,cab.belt+.06);
        let support=1;
        if (door) support=.08+.92*ramp(Math.min(z-a,b-z),0,.19);
        const pressure=w*support*sill*belt;
        dx=-h.sign*h.depth*(pressure*(.24+.76*band)+frame*(.55+.45*(1-ramp(h.half,.14,.8))));
        dy=-.12*flare*pressure*band-.085*frame*ramp(y,cab.belt,cab.roof);
        wear=pressure*(1-ramp(crease,.025,.16));
      } else {
        const surface=h.sign>0?ramp(y,cab.belt,cab.roof):1-ramp(y,m.clear,m.clear+.22);
        dy=-h.sign*h.depth*surface*w*(1-ramp(Math.abs(z-h.z),.12,1.04));
      }
      if ((!dx && !dy && !dz) || (longitudinal && !dz)) continue;
      // Repeated hits have diminishing travel. Bound the displacement from
      // the factory shape even when vehicles remain wedged together.
      const axis=longitudinal?j+2:h.side?j:j+1;
      const cap=longitudinal?limit:h.side ? .4 : .2;
      const scale=sat(1-Math.abs(A[axis]-rest[axis])/cap);
      const ox=A[j],oy=A[j+1],oz=A[j+2];
      A[j]=Math.max(rest[j]-.4,Math.min(rest[j]+.4,A[j]+dx*scale));
      A[j+1]=Math.max(.04,rest[j+1]-.22,Math.min(rest[j+1]+.41,A[j+1]+dy*scale));
      A[j+2]+=dz*scale;
      if (delta) delta.push(j,A[j],A[j+1],A[j+2],A[j]-ox,A[j+1]-oy,A[j+2]-oz);
      moved=true;
      if (wear>.27 && h.depth>.055 && paint[i]>.1) {
        const fraction=wear*ramp(h.depth,.055,.32);
        paint[i]*=1-fraction*.82;
        for (let k=0;k<3;k++) C[j+k]+=(.17-C[j+k])*fraction;
        scraped=true;
      }
    }
  }
  // Car paint uses flat shading, so the GPU derives normals from the new faces.
  if (moved && delta) h.changes.push({attr:position,delta});
  if (moved) position.needsUpdate=true;
  if (scraped) aPaint.needsUpdate=color.needsUpdate=true;
}
