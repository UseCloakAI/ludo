// Source checkout only. The director directory is excluded from builds.
import * as T from "three";

export function locomotionDebug(player, scene) {
  const timings = player.timings = {control:0,graph:0,pose:0,feet:0};
  Object.defineProperty(timings,"now",{value:window.DIRECTOR_CLOCK?.real.now || performance.now.bind(performance)});
  const readout = document.createElement("pre");
  readout.id = "locomotion-stats";
  readout.style.cssText = "position:fixed;inset:14px auto auto 14px;background:#071321eb;color:white;padding:12px;font:12px/1.5 monospace;pointer-events:none;z-index:99999";
  document.body.appendChild(readout);
  const geometry = new T.BufferGeometry(), points = new T.BufferAttribute(new Float32Array(384),3);
  const colors = new T.BufferAttribute(new Float32Array(384),3);
  geometry.setAttribute("position",points);
  geometry.setAttribute("color",colors);
  const lines = new T.LineSegments(geometry,new T.LineBasicMaterial({vertexColors:true,depthTest:false,depthWrite:false,transparent:true}));
  lines.frustumCulled = false;
  lines.renderOrder = 10000;
  scene.add(lines);
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), d = new T.Vector3();
  const color = new T.Color();
  let count = 0, age = 1;
  function line(from,to,tint) {
    color.setHex(tint);
    points.setXYZ(count,from.x,from.y,from.z);
    colors.setXYZ(count++,color.r,color.g,color.b);
    points.setXYZ(count,to.x,to.y,to.z);
    colors.setXYZ(count++,color.r,color.g,color.b);
  }
  function mark(at,tint,r=.04) {
    for (let j=0;j<3;j++) {
      a.copy(at).setComponent(j,at.getComponent(j)-r);
      b.copy(at).setComponent(j,at.getComponent(j)+r);
      line(a,b,tint);
    }
  }
  const f = n => n.toFixed(2);
  return dt => {
    const p = player, l = p.locomotion, feet = p.footing, g = p.graph;
    lines.visible = !!feet && p.model.visible && !p.blend;
    if (!lines.visible) return;
    count = 0;
    c.copy(p.pos); c.y += .04;
    line(c,d.copy(c).addScaledVector(l.desired,.32),0x36ecff);
    line(c,d.copy(c).addScaledVector(p.vel,.24),0x52ff77);
    line(c,d.set(c.x+Math.sin(p.yaw),c.y,c.z+Math.cos(p.yaw)),0xffdb41);
    line(c,d.copy(c).addScaledVector(l.normal,.5),0x779bff);
    for (const point of l.trajectory) {
      d.set(point.x,c.y,point.z);
      line(c,d,0xde68ff);
      mark(d,0xde68ff);
      c.copy(d);
    }
    feet.root.getWorldPosition(c);
    p.motion.b.spine02.getWorldPosition(d);
    c.lerp(d,.23);
    mark(c,0xffffff,.08);
    line(c,d.set(c.x,p.pos.y,c.z),0xffffff);
    for (const foot of [feet.left,feet.right]) {
      foot.chain[1].getWorldPosition(c);
      line(c,d.copy(c).addScaledVector(foot.pole,.27),0xff8c28);
      mark(foot.target,0xff61b5);
      if (foot.planted) {
        mark(foot.anchor,0x52ff77,.075);
        line(foot.anchor,d.copy(foot.anchor).addScaledVector(foot.normal,.25),0x779bff);
        line(foot.anchor,foot.target,0x52ff77);
      }
    }
    geometry.setDrawRange(0,count);
    points.needsUpdate = colors.needsUpdate = true;
    age += dt;
    if (age < .09) return;
    age = 0;
    const clip = g ? g.one?.name || (g.from.name+" "+f(1-g.blend)+" / "+g.to.name+" "+f(g.blend)) : "legacy";
    readout.textContent = [
      l.gait+"   "+clip,
      "speed "+f(p.speed)+" m/s   desired "+f(l.desired.length()),
      "accel "+f(l.acceleration.length())+" m/s²   yaw "+f(l.angular)+" rad/s",
      "phase "+f(g?.phase ?? p.lastPh)+"   stride "+f(g?.stride ?? 0)+" m",
      "support L "+f(feet.left.lock)+"   R "+f(feet.right.lock)+"   "+(p.ground ? "ground" : "air"),
      "settle "+f(g ? 1-(1+g.age*g.decay)*Math.exp(-g.age*g.decay) : 1),
      "ms   "+Object.entries(timings).map(([k,v])=>k+" "+v.toFixed(3)).join("  "),
      "green motion / locks   cyan intent   yellow facing",
      "purple path   blue normal   pink IK   orange knees   white COM"
    ].join("\n");
  };
}
