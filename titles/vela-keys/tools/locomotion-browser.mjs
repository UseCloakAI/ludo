// Run against a local checkout served from the Ludo root. Requires Playwright.
// node tools/locomotion-browser.mjs http://127.0.0.1:4310 [output-directory]
import {createRequire} from "node:module";
import {mkdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {exercise} from "./locomotion-scenarios.mjs";

const {chromium}=createRequire(import.meta.url)("playwright");
const [, ,origin,out]=process.argv;
const browser=await chromium.launch({executablePath:process.env.CHROME,
  args:["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const errors=[];
try {
  const page=await browser.newPage({viewport:{width:720,height:540}});
  page.on("pageerror",e=>errors.push(e.message));
  // Load the game's runtime with its normal import map, without the editor UI.
  await page.route("**/director/app.js*",r=>r.fulfill({contentType:"text/javascript",body:""}));
  await page.goto(new URL("/titles/vela-keys/lowtide/director/"+(out ? "" : "?locomotion"),origin).href);
  const save=(name,data)=>writeFileSync(join(out,name),Buffer.from(data.split(",")[1],"base64"));
  if (out) {
    mkdirSync(out,{recursive:true});
    await page.exposeFunction("saveFrame",save);
  }
  const smoke=await page.evaluate(async capture=>{
    const {Runtime}=await import("./runtime.js?v=dev");
    const rt=window.runtime=await new Runtime({resolution:[720,540],quality:"low",cars:2,peds:2,settle:40}).boot();
    const {player,rig,__gfx,world}=rt.api, now=window.DIRECTOR_CLOCK.real.now;
    const {renderer}=__gfx, gl=renderer.getContext(), pixel=new Uint8Array(4);
    const ext=gl.getExtension("WEBGL_debug_renderer_info");
    const gpu=ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    rt.step(1/60);
    rt.api.setTime(780);
    rt.D.output=null;
    rig.yaw=Math.PI;
    rt.input.keys.add("KeyW");
    const draws=[];
    for(let i=0;i<22;i++) {
      const start=now();
      rt.g.tick(1/60);
      const tick=now();
      if (!capture || i===18) {
        rt.g.draw(rt.simCam);
        gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
        if(capture) await window.saveFrame("street.jpg",renderer.domElement.toDataURL("image/jpeg",.96));
        else if(i>=6) draws.push([tick-start,now()-start]);
      }
    }
    const debug=document.querySelector("#locomotion-stats")?.textContent;
    if (!player.graph || player.speed<1 || !world || !!debug===capture) throw Error("game smoke check failed");
    return {gpu,debug,draws};
  },!!out);
  console.log(JSON.stringify(smoke));
  if (out) {
    const measurements=await page.evaluate(capturePoses);
    writeFileSync(join(out,"samples.json"),JSON.stringify(measurements));
  } else {
    const exercisePlayer=await page.evaluateHandle(()=>window.runtime.api.player);
    const stats=await page.evaluate(exercise,exercisePlayer);
    console.log(JSON.stringify(stats));
    const times=await page.evaluate(p=>{
      const input={down:key=>key==="KeyS"}, samples=[], now=window.DIRECTOR_CLOCK.real.now;
      p.timings=null;
      for(let n=0;n<45;n++) {
        const start=now();
        for(let i=0;i<300;i++)p.update(1/60,input,Math.sin(i/48));
        if(n>=5)samples.push((now()-start)/.3);
      }
      samples.sort((a,b)=>a-b);
      return {medianUs:(samples[19]+samples[20])/2,p95Us:samples[37]};
    },exercisePlayer);
    console.log(JSON.stringify(times));
  }
  if (errors.length) throw Error(errors.join("\n"));
} finally { await browser.close(); }

// Re-light the loaded skin on a level measuring grid after the city smoke
// test. No camera effects, ground offsets or alternate animation path.
async function capturePoses() {
  const rt=window.runtime, {player:p,__gfx}=rt.api;
  const {renderer,THREE:T}=__gfx, cam=rt.cam;
  const input={keys:[],down(...codes){return codes.some(c=>this.keys.includes(c));}};
  const point=new T.Vector3(),studio=new T.Scene();
  studio.background=new T.Color(0xbbc6cb);
  studio.add(new T.HemisphereLight(0xfff6ef,0xb0c6db,2.1));
  const key=new T.DirectionalLight(0xfff5e8,2);
  key.position.set(2,4,3);studio.add(key);
  studio.add(new T.GridHelper(100,400,0x657785,0x8999a5));
  const floor=new T.Mesh(new T.PlaneGeometry(100,100),new T.MeshStandardMaterial({color:0xaebbbf}));
  floor.rotation.x=-Math.PI/2;floor.position.y=-.004;
  studio.add(floor,p.model);
  p.w={heightAt:()=>0,grid:{resolve(){}}};
  p.onStep=p.afterPose=p.onLand=null;
  p.pos.set(0,0,0);p.vel.set(0,0,0);p.yaw=p.speed=0;p.ground=true;p.resetLanding();
  async function frame(name,angle=Math.PI/2,dist=2.88,el=.19,h=.89) {
    cam.position.copy(p.pos).add(new T.Vector3(Math.sin(angle)*dist,h+el,Math.cos(angle)*dist));
    cam.lookAt(p.pos.x,p.pos.y+h,p.pos.z);
    cam.updateMatrixWorld(true);
    renderer.setRenderTarget(null);
    renderer.render(studio,cam);
    await window.saveFrame(name+".jpg",renderer.domElement.toDataURL("image/jpeg",.96));
  }
  const samples=[],shoe=p.model.getObjectByName("shoes");
  for(let i=-60;i<480;i++){
    input.keys=i<0?[]:i<82?["KeyS","AltLeft"]:i<202?["KeyS","ShiftLeft"]:
      i<259?["KeyW","ShiftLeft"]:i<324?[]:i<360?["KeyD"]:i===360?["KeyD","Space"]:i<408?["KeyD"]:[];
    p.update(1/60,input,0);
    p.model.updateMatrixWorld(true);
    if(i<0) continue;
    if(i%2===0) {
      const angle=i<324 ? Math.PI/2 : -.6;
      await frame(String(i/2).padStart(4,"0"),angle,i>=324 ? 3.6 : 2.88,.19,i>=324 ? 1.05 : .89);
    }
    if(i>=196 && i<=219) await frame("foot"+i,1.18,1.46,.03,.39);
    if(i===60||i===194||i===209) {
      for(const [j,angle] of [0,Math.PI,-1.57,-.74,2.48].entries())
        await frame("view"+i+"-"+j,angle,2.95,j===4?1.8:.22);
    }
    shoe.skeleton.update();
    let min=Infinity;
    for(let j=0;j<shoe.geometry.attributes.position.count;j++)
      min=Math.min(min,shoe.getVertexPosition(j,point).applyMatrix4(shoe.matrixWorld).y);
    samples.push({frame:i,lowest:min,speed:p.speed,phase:p.graph.phase,yaw:p.yaw,ground:p.ground});
  }
  return samples;
}
