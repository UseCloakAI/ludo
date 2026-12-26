// Snapshot the simulation at contact. Director can serialize these plain numbers.
const scenes = new WeakMap(), phases = new WeakMap();
export function listen(world, sfx, player, camera, inside, low, gore, wet) {
  const {x,y,z}=player.pos, q=camera.quaternion;
  const rx=1-2*(q.y*q.y+q.z*q.z), rz=2*(q.x*q.z-q.w*q.y);
  const ear={x,y:y+1.45,z,rx,rz,low,gore:gore.mode};
  scenes.set(world,{ear,inside,wet,gore});
  sfx?.listener?.(ear);
}
export function floor(world,p,surface) {
  const i=scenes.get(world)?.inside;
  if(i && Math.abs(p.x-i.ox)<i.w+2 && Math.abs(p.z-i.oz)<i.d+2)
    return i.soundFloor || "tile";
  return surface || world.surfaceAt?.(p.x,p.z) || "stone";
}
export function source(world,p,gun=false) {
  const state=scenes.get(world), {x,z}=p, y=p.y??0;
  const pos={x,y,z,floor:floor(world,p)};
  if(gun && state) {
    const {ear,inside:i}=state;
    pos.room=i && Math.abs(x-i.ox)<i.w+2 && Math.abs(z-i.oz)<i.d+2 ? (i.w*i.d>155?"large":"small") :
      ["water","sand"].includes(pos.floor)?"beach":"street";
    if(Math.hypot(ear.x-x,ear.z-z)>3) pos.blocked=world.grid.hit(pos,ear,true).t<.98;
  }
  return pos;
}
export function poolStep(world,sfx,p) {
  const g=scenes.get(world)?.gore;
  if(!g || g.M.off || g.M.conf) return;
  for(const {mesh} of g.pools) {
    const q=mesh.position;
    if(mesh.visible && Math.abs(p.y-q.y)<.4 && Math.hypot(p.x-q.x,p.z-q.z)<mesh.scale.x) {
      sfx?.gore?.("pool",1,source(world,p)); return;
    }
  }
}
export function walker(world,sfx,pd) {
  const state=scenes.get(world), p=pd.h.group.position;
  if(!state || !pd.h.group.visible || pd.dead || pd.rag || Math.hypot(p.x-state.ear.x,p.z-state.ear.z)>13) return;
  const a=pd.rW>pd.wW ? pd.act?.run : pd.act?.walk;
  if(!a || a.getEffectiveWeight()<.32) { phases.delete(pd); return; }
  const side=(a.time/a.getClip().duration+.98)%1<.5;
  const prev=phases.get(pd);
  phases.set(pd,side);
  if(prev===undefined || prev===side) return;
  const pos=source(world,p);
  sfx?.npcStep?.(.63+.32*(pd.rW||0),pos.floor,0,state.wet,pos);
  poolStep(world,sfx,p);
}
export function material(world,hit) {
  const p=hit.point;
  if(hit.kind==="metal") return "metal";
  if(hit.normal.y>.6) return floor(world,p);
  return hit.kind;
}
