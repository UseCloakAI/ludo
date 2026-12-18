// Renderer-independent budgets, spatial residency and time-of-day sampling.
export class SceneCells {
  constructor(size=32) {
    this.size=size;
    this.cells=new Map();
    this.visible=[];
  }
  add(x,z,item) {
    const i=Math.floor(x/this.size), j=Math.floor(z/this.size);
    const key=i+","+j;
    let cell=this.cells.get(key);
    if (!cell) {
      cell={x:(i+.5)*this.size,z:(j+.5)*this.size,items:[],distance:0};
      this.cells.set(key,cell);
    }
    cell.items.push(item);
  }
  // Borrowed list; query on camera movement, not once per object.
  query(x,z,radius) {
    const list=this.visible;
    list.length=0;
    const limit=(radius+this.size*Math.SQRT1_2)**2;
    for (const cell of this.cells.values()) {
      cell.distance=(cell.x-x)**2+(cell.z-z)**2;
      if (cell.distance<=limit) list.push(cell);
    }
    return list.sort(closest);
  }
}
function closest(a,b) { return a.distance-b.distance; }

export function sceneBudget(tier,pressure,ultra=false) {
  const level=Math.min(3,Math.max(0,(ultra?0:tier+1)+(pressure>=2?1:0)));
  return {level, detailRadius:[136,100,70,45][level], actors:[40,34,26,20][level],
    lightRadius:[85,68,54,40][level], interval:[.05,.08,.13,.2][level]};
}

export function activityPeriod(hour) {
  return hour<5 ? "late" : hour<10 ? "morning" : hour<15 ? "lunch" : hour<18 ? "afternoon" : hour<23 ? "evening" : "late";
}

export function surfaceMoisture(previous,target,seconds) {
  if (!Number.isFinite(target)) return previous;
  target=Math.min(1,Math.max(0,target));
  return previous+(target-previous)*(1-Math.exp(-Math.max(0,seconds)/(target>previous?2:42)));
}
