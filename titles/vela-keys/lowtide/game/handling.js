// Title tuning for the player's controls. The shared drivetrain still owns the
// contact patch, gearing, brakes, slip and load transfer.
const surfaces = {
  road:[1,0],stone:[.98,.004],wood:[.89,.018],
  sand:[.64,.22],grass:[.77,.088],water:[.44,.48]
};
export class DriverSurface {
  constructor(){
    this.grip=1;
    this.rolling=0;
    this.wetness=0;
    this.kind="road";
    this.wheelGrip=new Float64Array(4).fill(1);
    this.drag=new Float64Array(4);
    this.kinds=["road","road","road","road"];
    this.lastX=Infinity;
    this.lastZ=Infinity;
    this.lastAngle=0;
  }
  surface(){return this.grip;}
  apply(c,ground,wetness,h) {
    this.wetness=wetness || 0;
    const a=1-Math.exp(-h*14);
    const S=c.S;
    const sample=typeof ground==="function";
    const sn=sample ? Math.sin(c.a) : 0, cs=sample ? Math.cos(c.a) : 1;
    // Sample the same axle positions as suspension. Cache while stationary
    // and at crawling speeds, and keep smoothing on every physics substep.
    if (sample && (Math.abs(c.x-this.lastX)+Math.abs(c.z-this.lastZ)>.1 ||
        Math.abs(c.a-this.lastAngle)>.035)) {
      for(let i=0;i<4;i++){
        const x=S.wx[i], z=c.m.axle[i>>1];
        this.kinds[i]=ground(c.x+x*cs+z*sn,c.z-x*sn+z*cs);
      }
      this.lastX=c.x; this.lastZ=c.z; this.lastAngle=c.a;
    }
    let grip=0, rolling=0, loudest=-1, diff=0, contacts=0;
    for(let i=0;i<4;i++){
      const kind=sample ? this.kinds[i] : ground;
      if (c.lifted & (1 << i)) continue;
      contacts++;
      const params=surfaces[kind] || surfaces.road;
      const target=params[0]-(kind==="wood" ? .12*this.wetness : 0);
      this.wheelGrip[i]+=(target-this.wheelGrip[i])*a;
      this.drag[i]+=(params[1]-this.drag[i])*a;
      grip+=this.wheelGrip[i];
      rolling+=this.drag[i];
      const onlyOnSide=c.lifted & (1 << (i^2));
      diff+=(i&1 ? -1 : 1)*this.drag[i]*(onlyOnSide ? 2 : 1);
      if(this.drag[i]>loudest){ loudest=this.drag[i]; this.kind=kind; }
    }
    if (!contacts) return;
    this.grip=grip/contacts;
    this.rolling=rolling/contacts;
    if(c.airT>0)return;
    if(sample){
      // Resistance on one shoulder pulls the nose towards that side.
      const speed=c.vx*sn+c.vz*cs;
      c.om+=speed*diff*S.mass*S.track*h/(8*S.Iz);
    }
    const decay=Math.exp(-h*this.rolling);
    c.vx*=decay;
    c.vz*=decay;
  }
}

export function steerToward(current,target,speed,dt) {
  const unwind=Math.abs(target)<Math.abs(current) || current*target<0;
  const k=unwind ? 16 : 12.5/(1+Math.min(36,speed)*.036);
  const delta=(target-current)*(1-Math.exp(-dt*k)), cap=dt*(unwind ? 5.2 : 3.6);
  return current+Math.max(-cap,Math.min(cap,delta));
}

// Control a pursuing cruiser within a shared longitudinal / lateral grip
// budget. Brake for the requested radius before applying full steering lock.
export function pursuitControl(c, target, steering, dt, wetness = 0) {
  const wheelbase = c.S?.L ?? 2.7;
  const grip = (c.swat ? 8.3 : 10.2) * (1 - .22 * wetness) * (c.flats ? .55 : 1);
  const curvature = Math.abs(Math.tan(steering)) / wheelbase;
  const cornerSpeed = Math.sqrt(grip / Math.max(.001, curvature));
  const desired = Math.min(target, cornerSpeed);
  const v = Math.max(0, c.speed);
  const demand = (desired - v) / Math.max(dt, .001);
  // Leave lateral authority under heavy braking. A flat tyre also limits drive.
  const accel = Math.max(-grip*.91, Math.min(demand, grip*.8, c.swat ? 5.5 : 7.6));
  const lateral = Math.sqrt(Math.max(0, grip*grip - accel*accel));
  c.speed = Math.max(0, v + accel*dt);
  const lock = Math.atan(lateral * wheelbase / Math.max(1, c.speed*c.speed));
  const eased = c.steer + (steering-c.steer) * (1-Math.exp(-dt*8.5));
  c.steer = Math.max(-lock, Math.min(lock, eased));
  c.brake = accel < -.7 || desired < .5;
  c.ind = 0;
}

// Front wheels follow concentric paths. Match the steering geometry in LGE.
export function wheelSteer(steer, x, wheelbase) {
  if (!steer || !wheelbase) return steer || 0;
  const tangent = Math.tan(steer);
  return Math.atan2(tangent, 1-x*tangent/wheelbase);
}

// A wheel hanging over a ditch or rolling through water cannot smoke.
// Return the local scrub amount for sound, skid marks and smoke.
export function tyreScrub(c,i) {
  if (c.airT || c.inWater || c.flip || (c.lifted & (1 << i))) return 0;
  const slip=c.patchSlip?.[i] ?? (i<2 ? c.slipF : c.slipR) ?? 0;
  return Math.max(0,(slip-.13)*2.3,c.spin?.[i] || 0);
}
