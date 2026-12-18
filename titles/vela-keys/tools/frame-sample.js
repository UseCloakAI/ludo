// Paste this file into the game frame's DevTools console after opening Story
// Mode with ?timing. Run await sampleVelaFrames(600) while playing.
// Count submitted frames only, including when the app caps below display Hz.
window.sampleVelaFrames=async function sampleVelaFrames(count=600) {
  const game=window.__lowtide;
  if(!game || !Number.isInteger(count) || count<1)throw new Error("Open Story Mode and specify a positive frame count");
  const next=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  const frameTimes=[],gpuTimes=[],calls=[],triangles=[],extras=[],walkerLimits=[],pressure=[];
  const compact=[],detailed=[],culled=[],shadowCalls=[],shadowTris=[];
  const mean=a=>a.reduce((sum,t)=>sum+t,0)/a.length;
  const round=n=>Math.round(n*100)/100;
  const summary=a=>{
    a.sort((x,y)=>x-y);
    const p=q=>round(a[Math.ceil(q*a.length)-1]);
    return {n:a.length,mean:round(mean(a)),median:p(.5),p95:p(.95),p99:p(.99)};
  };
  const renderer=game.__gfx.renderer, gl=renderer.getContext();
  const debug=gl.getExtension("WEBGL_debug_renderer_info");
  const gpu=debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);
  const start=await next();
  let last=start,info=game.info(),frame=info.frame,serial=info.gpuSerial;
  game.work();
  while(frameTimes.length<count) {
    const now=await next();
    if(document.hidden || gl.isContextLost())throw new Error("Game hidden or graphics context lost");
    info=game.info();
    if(now-last>10000)throw new Error("No frame for 10 seconds");
    if(info.frame===frame)continue;
    frameTimes.push(now-last); last=now;frame=info.frame;
    // Keep world-only counters for comparison with previous samples.
    calls.push(info.calls);triangles.push(info.tris);
    shadowCalls.push(info.sunCalls??0);shadowTris.push(info.sunTris??0);
    compact.push(info.compactWalkers??0);
    detailed.push(info.detailedWalkers??0);
    culled.push(info.culledWalkers??0);
    extras.push(info.extras??0);walkerLimits.push(info.walkers??0);pressure.push(info.pressure);
    if(info.gpuMs!=null && info.gpuSerial!==serial) {
      gpuTimes.push(info.gpuMs);serial=info.gpuSerial;
    }
  }
  const work=game.work(), frames=summary(frameTimes);
  return {gpu,viewport:[innerWidth,innerHeight],buffer:[gl.drawingBufferWidth,gl.drawingBufferHeight],
    fps:round(1000/mean(frameTimes)),onePercentLow:round(1000/mean(frameTimes.slice(-Math.ceil(count/100)))),
    frameMs:frames,workMs:round(work),gpuMs:gpuTimes.length?summary(gpuTimes):null,
    distantExtras:summary(extras),walkerLimit:summary(walkerLimits),pressureSamples:summary(pressure),
    compactWalkers:summary(compact),detailedWalkers:summary(detailed),culledWalkers:summary(culled),
    sunCalls:round(mean(shadowCalls)),sunTriangles:round(mean(shadowTris)),
    slowFramePercent:round(100*frameTimes.filter(ms=>ms>34.5).length/count),
    calls:round(mean(calls)),triangles:round(mean(triangles)),stage:info.stage,pressure:info.pressure,
    ...renderer.info.memory,heapMiB:performance.memory ? round(performance.memory.usedJSHeapSize/1048576) : null};
};
