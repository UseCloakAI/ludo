import { World, createLoop, keyboard, debugOverlay } from "../../index.js?v=dev";

import { createVehicle, updateVehicle } from "../../vehicle.js?v=dev";

const ctx = document.querySelector("canvas").getContext("2d");
const score = document.querySelector("output");
const keys = keyboard(["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Space"]);
const world = new World({ cell: 6 });
let car;
const rails = [];
// Two semicircles joined by straights, sampled into overlapping barrier posts.
for (const radius of [11, 24]) {
  for (const side of [-1, 1]) {
    for (let x = -27; x <= 27; x++) rails.push(world.grid.circle(x, side*radius, 0.62));
    for (let i = 1; i < 76; i++) {
      const t = Math.PI * (i/76 - 0.5);
      rails.push(world.grid.circle(side*(27 + Math.cos(t)*radius), Math.sin(t)*radius, 0.62));
    }
  }
}
let elapsed, gate, running, best = Infinity, hideStats;
function reset() {
  car = createVehicle({ z: -17.5 });
  car.radius = 1.25; car.bounce = 0.18;
  elapsed = gate = 0;
  running = false;
}
reset();
document.querySelector("button").onclick = reset;
window.addEventListener("keydown", e => {
  if (e.code !== "KeyD" || e.repeat) return;
  if (hideStats) { hideStats(); hideStats = null; }
  else hideStats = debugOverlay(() => ({ speed: Math.hypot(car.vx,car.vz), gate, rpm: car.rpm, gear: car.gear, roll: car.roll, pitch: car.pitch }));
});
function update(dt) {
  const gas = keys.down("ArrowUp") - keys.down("ArrowDown");
  if (gas) running = true;
  if (!running) return;
  elapsed += dt;
  const prev = car.x;
  updateVehicle(car, gas, keys.down("ArrowRight") - keys.down("ArrowLeft"), dt, undefined, keys.down("Space"));
  world.resolveStatic(car);
  if (gate === 0 && car.x > 38) gate++;
  if (gate === 1 && car.z > 11 && car.x < 0) gate++;
  if (gate === 2 && car.x < -38) gate++;
  if (gate === 3 && car.z < -11 && prev < 0 && car.x >= 0) {
    best = Math.min(elapsed, best);
    elapsed = gate = 0;
  }
}
const track = document.createElement("canvas");
track.width = 1440; track.height = 840;
const g = track.getContext("2d");
g.setTransform(12,0,0,12,720,420);
g.fillStyle = "#13635f"; g.fillRect(-60,-35,120,70);
for (let i=-60;i<60;i+=6) {
  g.fillStyle = "#185e5b"; g.fillRect(i,-35,3,70);
}
function oval(radius, color) {
  g.beginPath(); g.roundRect(-27-radius,-radius,54+2*radius,2*radius,radius);
  g.fillStyle = color; g.fill();
}
oval(24,"#28343f"); oval(11,"#124e4f");
g.setLineDash([2,2]); g.lineWidth = 0.16; g.strokeStyle = "#91a3a6";
g.beginPath(); g.roundRect(-44.5,-17.5,89,35,17.5); g.stroke();
rails.forEach(({x,z},i) => {
  g.fillStyle = i%6 < 3 ? "#f47759" : "#ffefcd";
  g.beginPath(); g.arc(x,z,0.62,0,Math.PI*2); g.fill();
});
for (let i=0;i<12;i++) for(let j=0;j<2;j++) {
  g.fillStyle = (i+j)%2 ? "#fff6dc" : "#111c27"; g.fillRect(j-1,i-23.5,1,1);
}
g.textAlign = "center"; g.fillStyle = "#8ecabb"; g.font = "bold 1.4px monospace";

ctx.setTransform(12,0,0,12,720,420);
function render() {
  ctx.drawImage(track,-60,-35,120,70);
  score.value = "LAP " + elapsed.toFixed(2) + "   BEST " + (isFinite(best) ? best.toFixed(2) : "—");
  ctx.textAlign = "center"; ctx.fillStyle = "#fff3cf"; ctx.font = "bold 5px monospace";
  ctx.fillText(Math.round(Math.hypot(car.vx,car.vz)*3.6) + " km/h",0,0);
  ctx.font = "bold 1.5px monospace";
  ctx.fillStyle = "#8ecabb";
  ctx.fillText((car.gear < 0 ? "R" : "D" + car.gear) + "   " + Math.round(car.rpm) + " RPM   •   CLOCKWISE →",0,4);
  ctx.save(); ctx.translate(car.x,car.z); ctx.rotate(car.heading);
  ctx.fillStyle = "#091b24"; ctx.fillRect(-1.7,-1.18,3.4,2.36);
  ctx.fillStyle = "#ffbd46"; ctx.fillRect(-2,-1,4,2);
  ctx.fillStyle = "#162c3a"; ctx.fillRect(-1.2,-0.8,1.85,1.6);
  ctx.fillStyle = "#fff"; ctx.fillRect(1.65,-0.93,0.35,0.5); ctx.fillRect(1.65,0.43,0.35,0.5);
  ctx.restore();
}
createLoop({update,render,hz:120,maxSteps:12}).start();
