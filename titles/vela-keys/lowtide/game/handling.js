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
  }
  surface(){return this.grip;}
  apply(c,kind,wetness,h) {
    this.kind=kind;
    this.wetness=wetness || 0;
    const [mu,drag]=surfaces[kind] || surfaces.road;
    const a=1-Math.exp(-h*14);
    this.grip+=(mu-(kind==="wood" ? .12*this.wetness : 0)-this.grip)*a;
    this.rolling+=(drag-this.rolling)*a;
    if(c.airT>0)return;
    const decay=Math.exp(-h*this.rolling);
    c.vx*=decay;
    c.vz*=decay;
  }
}

export function steerToward(current,target,speed,dt) {
  const unwind=Math.abs(target)<Math.abs(current) || current*target<0;
  const k=unwind ? 18 : 14/(1+Math.min(36,speed)*.027);
  const delta=(target-current)*(1-Math.exp(-dt*k)), cap=dt*(unwind ? 5.6 : 4);
  return current+Math.max(-cap,Math.min(cap,delta));
}
