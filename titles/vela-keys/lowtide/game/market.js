// Counter positions are shared by the renderer, navigation obstacles and shopkeepers.
const goods = [
  ["Try a mango", "Go on, lean over the counter. That one's a shirt ruiner.", "The gulls know what time I peel these. Watch your fingers."],
  ["Taste hot sauce", "Just a drop. The last guy tried to drink the fountain.", "See the red bottles? We use those to get the price tags off."],
  ["Try a lime tart", "Grandma's recipe. I just took out the part about getting up at four.", "Our secret ingredient is whatever was on sale at the pier."],
  ["Sample coffee", "Double shot. You can probably hear colors now.", "The ferry captain takes six of these. Nobody stands near the horn."],
  ["Try a guava", "Fresh this morning. Technically my neighbor's, but the branch was on my side.", "Don't eat the sticker. My nephew draws them individually."]
];
export const stalls = goods.map(([label,sample,chat],i)=>{
  const a=i*2*Math.PI/goods.length;
  return {x:10+Math.sin(a)*12.8,z:14+Math.cos(a)*12.8,a,label,sample,chat};
});

export class Market {
  constructor(world,say) {
    this.world=world;
    this.say=say;
    this.people=[];
  }

  async load(peds) {
    for(const stall of stalls){
      const pd=await peds.makeNpc(true);
      pd.vendor=stall;
      pd.inUse=true;
      pd.encounter="market";
      const x=stall.x+Math.sin(stall.a)*.83,z=stall.z+Math.cos(stall.a)*.83;
      pd.h.group.position.set(x,this.world.heightAt(x,z),z);
      pd.h.group.rotation.y=stall.a+Math.PI;
      pd.mixer.update(this.people.length*.47);
      this.people.push(pd);
      await new Promise(resolve=>setTimeout(resolve,0));
    }
  }

  update(dt,pos,hour,indoors) {
    const open=!indoors && hour>=6 && hour<22;
    for(const pd of this.people) {
      if(pd.dead || pd.incap || pd.ko || pd.carried || pd.inCar || pd.stowedIn || pd.down>0)continue;
      const g=pd.h.group, dx=pos.x-g.position.x, dz=pos.z-g.position.z;
      const d2=dx*dx+dz*dz;
      g.visible=open && d2<42*42;
      if(!g.visible)continue;
      const target=d2<16?Math.atan2(dx,dz):pd.vendor.a+Math.PI;
      const delta=target-g.rotation.y;
      g.rotation.y+=Math.atan2(Math.sin(delta),Math.cos(delta))*Math.min(1,dt*5);
      pd.shiftTime=(pd.shiftTime||0)+dt;
      if(d2<144 || pd.shiftTime>.14){
        pd.mixer.update(pd.shiftTime);
        pd.shiftTime=0;
      }
    }
  }

  reply(pd,mode) {
    const sample=mode==="greet";
    const text=sample?(pd.sampled?"One free sample each. Nice try, though.":pd.vendor.sample):pd.vendor.chat;
    if(sample)pd.sampled=true;
    this.say(text,pd,"calm");
  }
}
