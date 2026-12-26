export default async function(Director) {
  const film=await Director.create({fps:24,resolution:[480,270],duration:3.5,quality:"low",seed:8,peds:6,cars:4});
  const host=await film.spawnCharacter("Shooter");
  host.place([22,300],Math.PI/2);
  await film.setTime("16:20");
  const {arsenal,peds,world,player}=film.api;
  const pd=peds.peds[0], g=pd.h.group;
  film.at(0,()=>{arsenal.equip(1);arsenal.latch=true; arsenal.rig.yaw=-Math.PI/2;});
  const place=()=>{
    if(!pd.dead) {
      g.position.set(26,world.heightAt(26,300),300);
      pd.benched=false; g.visible=true; g.rotation.y=-Math.PI/2;
      g.updateMatrixWorld(true);
    }
  }; film.rt.after.push(place);
  for(const t of [.56,1.02,1.46]) film.at(t,()=>{
    place(); arsenal.camera.position.set(22,player.pos.y+1.45,300); const goal=g.position.clone(); goal.y+=1.25;
    arsenal.camera.lookAt(goal); arsenal.fire();
  });
  const y=player.pos.y;
  film.shot(0,film.camera("still",{at:[23.2,y+1.32,304.8],look:[24,y+1,300],focal:31}));
  await film.render("foley-fight");
}
