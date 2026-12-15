// The generated heads share a UV layout. Move only the front chin/jaw rings,
// restoring from rest coordinates so interrupted and overlapping lines never drift.
const active=new Map();
export function stopMouth(pd) {
  const job=active.get(pd);
  if(!job)return;
  for(const [i,y] of job.vertices)job.pos.setY(i,y);
  job.pos.needsUpdate=true;
  active.delete(pd);
}
export function speakMouth(pd,pcm,rate,now) {
  stopMouth(pd);
  const attr=pd?.h?.parts?.head?.mesh?.geometry?.attributes;
  if(!attr?.uv || !attr.position || !(rate>0) || !pcm?.length)return;
  const {uv,position:pos}=attr,vertices=[];
  for(let i=0;i<uv.count;i++){
    const v=uv.getY(i),u=uv.getX(i);
    if(v<.14 || v>.31 || Math.abs(u-.5)>.29)continue;
    const weight=Math.cos((u-.5)*5.2)*(v>.27?.48:1);
    vertices.push([i,pos.getY(i),weight]);
  }
  active.set(pd,{pos,vertices,pcm,rate,start:now+20,next:now});
}
export function updateMouths(now) {
  if(!active.size)return;
  for(const [pd,j] of active){
    const k=Math.floor((now-j.start)*j.rate*.001);
    if(k>=j.pcm.length || !pd.h.group.visible || pd.dead || pd.incap || pd.down>0){
      stopMouth(pd);
      continue;
    }
    if(k<0 || now<j.next)continue;
    j.next=now+38;
    let energy=0,n=0;
    for(let i=k;i<Math.min(k+j.rate*.04,j.pcm.length);i+=6){energy+=j.pcm[i]**2;n++;}
    const open=Math.min(.014,.09*Math.sqrt(energy/n));
    for(const [i,y,w] of j.vertices)j.pos.setY(i,y-open*w);
    j.pos.needsUpdate=true;
  }
}
