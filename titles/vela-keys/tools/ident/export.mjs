// Convert the live vehicle and human meshes into film-space triangle lists.
// Metres, Y up, +Z forward. The actual chase is rendered offline.
import * as T from 'three';
import {writeFileSync} from 'node:fs';
import {MODEL, STYLE, buildModel, wheelGeometry, driverGeometry} from '../../lowtide/game/carmodels.js';
import {computeMetrics,buildHeadGeometry,buildOutfitGeometry,buildHairGeometry,B}
  from '../../lowtide/game/ps1char_geo.js';

const dir=process.argv[2];
const v=(...p)=>new T.Vector3(...p);
const tri=[];
function emit(geo,mat,color,group=0,paint,skip=null) {
  const {position:pos,color:col,aPaint,aGlow}=geo.attributes;
  const idx=i=>geo.index ? geo.index.array[i] : i;
  const points=Array.from({length:pos.count},(_,i)=>v().fromBufferAttribute(pos,i));
  // Blend across the factory tessellation, preserving creases at panel breaks.
  const at=new Map(), adj=points.map(p=>{
    const k=p.toArray().map(f=>Math.round(f*2000)).join('/');
    if(!at.has(k))at.set(k,[]);
    return at.get(k);
  });
  const faces=[];
  for(let i=0;i<(geo.index?.count||pos.count);i+=3){
    const ids=[idx(i),idx(i+1),idx(i+2)], [a,b,c]=ids.map(j=>points[j]);
    const normal=b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    if(!normal.lengthSq())continue;
    const ctr=a.clone().add(b).add(c).divideScalar(3);
    if(skip?.(ctr)) continue;
    for(const j of ids)adj[j].push(normal);
    const id=ids[0], coat=aPaint?.array[id]>.3;
    const rgb=col?v().fromBufferAttribute(col,id).toArray():color;
    let tint=coat?rgb.map((x,j)=>x*paint[j]):rgb;
    let kind=coat?1:mat;
    if(aGlow?.array[id]>.4) kind=tint[0]>2*tint[1]?6:5;
    if(kind===0 && ctr.z<-2 && tint[0]>.29 && tint[1]<.07)kind=6;
    if(kind===0 && Math.min(...tint)>.33)kind=3;
    faces.push({ids,normal,tint,kind});
  }
  for(const {ids,normal,tint,kind} of faces) {
    for(const i of ids) tri.push(...points[i].toArray());
    for(const i of ids) {
      const smooth=v();
      for(const f of adj[i])if(normal.dot(f)>.72)smooth.add(f);
      tri.push(...smooth.normalize().toArray());
    }
    tri.push(...tint,kind,group);
  }
}
function save(name) {
  console.log(name, tri.length/23,'faces');
  writeFileSync(dir+'/'+name+'.bin',new Float32Array(tri));
  tri.length=0;
}
for(const id of ['manta','cruiser']) {
  const m=MODEL[id], G=buildModel(m,0), hero=id==='manta';
  const paint=hero?[.7,.052,.014]:[.05,.07,.1];
  for (const part of [G.body,G.door,G.door2,...G.panels.map(p=>p.body)])emit(part,0,null,0,paint);
  for (const pane of [G.glass,G.doorGlass,hero?null:G.doorGlass2,...G.panels.map(p=>p.glass)]) {
    if(pane)emit(pane,2,null,0,paint);
  }
  for(let i=0;i<4;i++){
    const [x,z]=G.wheels[i];
    const wheel=wheelGeometry(STYLE[id].wheel).clone().scale(m.wheelR,m.wheelR,m.wheelR);
    if(x<0)wheel.rotateY(Math.PI);
    emit(wheel.translate(x,m.wheelR,z),4,null,i+1,paint);
  }
  emit(driverGeometry(m),0,null,0,[.04,.055,.063]);
  save(id);
}
// An unnamed passenger in a heavy jacket, bracing against the window.
// Pose the same skinned geometry as a pedestrian, using joint targets.
const M=computeMetrics({height:.61,sex:1,muscle:.72,weight:.47});
const rig={};
const turn=new T.Quaternion().setFromEuler(new T.Euler(0,-2.69,.73,'ZXY'));
const core=M.heads[B.root],base=v(-.76,.739,.09);
const world=p=>p.clone().sub(core).applyQuaternion(turn).add(base);
for(const i of M.heads.keys())rig[i]={q:turn,at:world(M.heads[i])};
const headTurn=new T.Quaternion().setFromEuler(new T.Euler(.14,-2.85,.16,'ZXY'));
rig[B.head].q=headTurn;
for (const [side,flip] of [['L',1],['R',-1]]){
  const upper=B['upperarm01_'+side], fore=upper+1,wrist=upper+2;
  const a=rig[upper].at;
  const q1=new T.Quaternion().setFromUnitVectors(v(flip,0,0),
    (flip>0?v(-.47,-.3,-.98):v(.09,-.98,-.47)).normalize());
  const q2=new T.Quaternion().setFromUnitVectors(v(flip,0,0),
    (flip>0?v(-.12,.14,-1):v(-.74,-.23,.49)).normalize());
  const e=a.clone().add(v(flip*M.armU,0,0).applyQuaternion(q1));
  rig[upper]={q:q1,at:a};
  for(let i=fore;i<=wrist+2;i++)rig[i]={q:q2,at:e.clone().add(M.heads[i].clone().sub(M.heads[fore]).applyQuaternion(q2))};
}
function act(geo,col) {
  const {position:P,skinIndex:I,skinWeight:W}=geo.attributes;
  for(let j=0;j<P.count;j++){
    const u=v().fromBufferAttribute(P,j),out=v();
    for(let k=0;k<4;k++){
      const i=I.array[j*4+k],wt=W.array[j*4+k];
      if(wt>0)out.addScaledVector(u.clone().sub(M.heads[i]).applyQuaternion(rig[i].q).add(rig[i].at),wt);
    }
    P.setXYZ(j,...out.toArray());
  }
  emit(geo,7,col,5,null,p=>p.y<.77);
}
act(buildOutfitGeometry(M,'male_casualsuit01'),[.053,.057,.073]);
act(buildHeadGeometry(M),[.34,.14,.08]);
act(buildHairGeometry(M,'short03'),[.022,.014,.019]);
for(const side of ['L','R']){
  const joint=rig[B['wrist_'+side]];
  const hand=joint.at.clone().add(v(side==='L'?.061:-.061,0,0).applyQuaternion(joint.q));
  emit(new T.SphereGeometry(.065,10,7).scale(.72,1,1.19).translate(...hand.toArray()),7,[.032,.022,.024],5);
  console.log(side,hand.toArray(),rig[B.head].at.toArray());
  if(side==='L'){
    // Small silhouette at the end of the gesture, read through the flash.
    emit(new T.BoxGeometry(.049,.068,.235).rotateX(.063).translate(hand.x,hand.y+.052,hand.z-.068),7,[.027,.027,.029],5);
  }
}
save('passenger');
