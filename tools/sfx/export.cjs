// Run with the repo root served over HTTP. The resulting HTML works offline.
const {chromium}=require("playwright"), fs=require("node:fs");
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME});
 try{
 const p=await browser.newPage();
 await p.goto((process.env.BASE||"http://localhost:8711")+"/tools/sfx/");
 const rows=await p.evaluate(()=>program()),out=[];
 for(const row of rows){
 const pair=await p.evaluate(async r=>[r[0],await render(r,true),await render(r,false)],row);
 out.push(pair);
 }
 fs.writeFileSync(process.argv[2],fs.readFileSync(__dirname+"/index.html","utf8").replace("const baked=null;",()=> "const baked="+JSON.stringify(out)+";"));
 }finally{await browser.close()}
})();
