export default async function(Director) {
  const film=await Director.create({fps:24,resolution:[480,270],duration:3.5,quality:"low",seed:21,peds:4,cars:4});
  const host=await film.spawnCharacter("Walker");
  host.place([22,300],Math.PI/2);
  await film.setTime("16:20");
  film.at(.18,()=>{host.walkTo([35,300]);});
  const p=film.api.player.pos;
  film.shot(0,film.camera("free",{at:()=>[p.x+.8,p.y+.69,p.z+3.2],look:()=>[p.x,p.y+.84,p.z],focal:32}));
  await film.render("foley-walk");
}
