const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROME});
 try {
 const page=await b.newPage();
 await page.goto((process.env.BASE||'http://localhost:8711')+'/tools/sfx/');
 const result=await page.evaluate(async()=>{
   const {createFoley}=await import('../../titles/vela-keys/lowtide/js/foley.js');
   async function run(low,stress){
     const rate=48000,off=new OfflineAudioContext(2,rate*2,rate),sources=[];
     let t=0;
     const ctx=new Proxy(off,{get(o,k){
       if(k==='currentTime')return t;
       if(stress&&k==='createBufferSource')return ()=>{
         const src=o.createBufferSource(),stop=src.stop.bind(src),entry={};
         sources.push(entry);src.stop=time=>{entry.end=time;stop(time)};return src;
       };
       return typeof o[k]==='function'?o[k].bind(o):o[k];
     }});
     const play=await createFoley(ctx,off.destination,()=>1);
     const look=(rx=1,rz=0)=>play('listener',[{x:0,y:0,z:0,rx,rz,low}]);
     if(stress){
       let max=0;const frames=[];
       for(let i=0;i<360;i++){
         t=i/60;
         const pos={x:5,y:0,z:-2},start=performance.now();
         look(Math.cos(t),Math.sin(t));
         if(i%3===0)play('shot',[5,0,pos]);
         play('impact',['hard',5,0,pos]);play('gore',['drop',1,pos]);play('npcStep',[1,'road',0,false,pos]);
         if(i>59)frames.push(performance.now()-start);
         max=Math.max(max,sources.filter(s=>s.end>t).length);
       }
       frames.sort((a,b)=>a-b);
       return {max,mean:frames.reduce((a,b)=>a+b)/frames.length,p95:frames[285],worst:frames.at(-1)};
     }
     look();play('shot',[0,0,{x:-4,y:0,z:0}]);t=.12;look(-1);
     t=1.4;play('shot',[0,0,{x:34.3,y:0,z:0}]);
     const buf=await off.startRendering();
     return [0,1].map(ch=>{
       const x=buf.getChannelData(ch);
       const rms=(a,b)=>Math.sqrt(x.slice(a*rate,b*rate).reduce((s,v)=>s+v*v,0)/((b-a)*rate));
       return [rms(0,.1),rms(.21,.35),x.findIndex((v,i)=>i>=1.4*rate&&Math.abs(v)>.001)/rate-1.4];
     });
   }
   return {stereo:await run(false,false),low:await run(true,true),high:await run(false,true)};
 });
 console.log(result);
 const [left,right]=result.stereo;
 assert(left[0]>10*right[0]&&right[1]>10*left[1]);
 assert(Math.abs(left[2]-.1)<1/60);
 assert(result.low.max<=14&&result.high.max<=32);
 }finally{await b.close()}
})();
