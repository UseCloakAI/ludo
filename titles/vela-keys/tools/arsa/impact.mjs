import { Scene, Vector3 } from "three";
import { hollisLife } from "../hollis-fixture.mjs";
import { spawnPeds } from "../../lowtide/game/peds.js?v=dev";
import { Pulse } from "../../lowtide/game/pulse.js?v=dev";
import { arsaStats } from "../../lowtide/game/arsa.js?v=dev";
import { seeded } from "../../lowtide/lge/index.js?v=dev";

function check(value, label) {
  if (!value) throw Error(label);
}

export async function run() {
  const random = Math.random;
  try {
    Math.random = seeded(32);
    Pulse.setTier(0);
    const life = hollisLife();
    const lane = { pts:[{x:10,z:0},{x:20,z:0}], cum:[0,10], L:10, side:1 };
    lane.ends = [0,1].map(end => ({lane,end}));
    const world = Object.assign(life.world, { lanes:[lane], spawn:new Vector3() });
    const crowd = await spawnPeds(new Scene(), world, {count:1});
    const ped = crowd.peds[0];
    const hit = { point:new Vector3(0,1,0), dir:new Vector3(1,.1,0), force:7 };
    crowd.knock(ped, {...hit, car:true, speed:10, zone:"legL"});
    life.fling({...hit, cause:"taser"}, 1.85);
    const v = new Vector3();
    let samples = 0;
    const step = () => {
      life.update(1/90);
      if (Pulse.step(ped.rag,1/90)) ped.rag.pose();
      ped.h.group.updateMatrixWorld(true);
      ped.h.group.traverse(mesh => {
        if (!mesh.visible || !mesh.isSkinnedMesh) return;
        mesh.skeleton.update();
        for (let j=0; j<mesh.geometry.attributes.position.count; j++) {
          mesh.getVertexPosition(j,v).applyMatrix4(mesh.matrixWorld);
          check(v.y >= -.001, "pedestrian below ground by " + (-v.y));
          samples++;
        }
      });
    };
    step();
    check(arsaStats.hits === 2 && arsaStats.ticks === 2, "both impacts");
    check(ped.rag.ctl.arsa.api !== life.rag.ctl.arsa.api, "independent controllers");
    check(ped.rag.arsaBone === 11 && life.rag.arsaShock === false, "leg and taser");
    Pulse.shove(ped, hit, "armR");
    step();
    check(arsaStats.ticks === 3 && ped.rag.arsaBone === 8, "arm hit interrupts hold");
    for (let i=0; i<60; i++) step();
    for (const r of [ped.rag, life.rag]) {
      check(r.p.every(p => Number.isFinite(p.length())), "finite positions");
      check(r.ctl.arsa.io.subarray(114).some(v => Math.abs(v)>1e-7), "nonzero motors");
    }
    check(samples > 0, "street mesh sampled");
    Pulse.reset(ped);
    Pulse.reset(life);
    return arsaStats;
  } finally { Math.random = random; }
}
