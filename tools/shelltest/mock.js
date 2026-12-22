// Test harness: serves the repo with stand-in games, answers for the account server with made-up people, and gives pages a pretend controller.
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.join(__dirname,'../..');
const T={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.jpg':'image/jpeg','.png':'image/png','.json':'application/json','.woff2':'font/woff2','.mp4':'video/mp4','.webm':'video/webm'};
const crypto=require('crypto');
const FAKE={'index.html':`<!doctype html><title>Vela Keys</title><body style="margin:0;background:#234;color:#fff;font:20px sans-serif"><p id=o>game</p><script>window.log=[];addEventListener('keydown',e=>{log.push('k:'+e.code);if(e.code==='Backquote'||e.code==='Home')parent.postMessage({ludo:'quick'},'*')});let was=0;const t=()=>{const g=navigator.getGamepads&&navigator.getGamepads()[0];const b=g&&g.buttons[0].pressed;if(b&&!was)log.push('pad:0');was=b;requestAnimationFrame(t)};t();parent.postMessage({ludo:'pads'},'*')</script>`,'big.bin':Buffer.alloc(3e6,7)};
const walk=(d,b=d)=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(d,e.name),b):[path.relative(b,path.join(d,e.name))]);
const man=(id,ver,files,history)=>{const F={};let size=0;for(const [k,v] of Object.entries(files)){const b=Buffer.from(v);F[k]=[b.length,crypto.createHash('sha256').update(b).digest('hex')];size+=b.length}
 return JSON.stringify({id,version:ver,build:'test',release:history[0],history,built:new Date().toISOString(),files:F,size})};
const VKH=[{version:'0.4.0-alpha',date:'2026-12-14',title:'The Marina',notes:['Boats: find one at the pier and take it out','The marina district is open','Smoother traffic on Chromebooks','New save slots']},{version:'0.3.2-alpha',date:'2026-11-22',title:'Night Drive',notes:['Street lights and neon at night']},{version:'0.3.0-alpha',date:'2026-10-30',title:'First keys',notes:['Vela Keys comes to Ludo']}];
exports.serve=(port,o={})=>new Promise(r=>{const s=http.createServer((q,a)=>{let p=decodeURIComponent(q.url.split('?')[0]);
 const send=(t,b)=>{b=Buffer.from(b);const m=/bytes=(\d+)-(\d+)/.exec(q.headers.range||'');const h={'content-type':t,'cache-control':'no-store','access-control-allow-origin':'*'};if(m){const x=b.subarray(+m[1],+m[2]+1);a.writeHead(206,{...h,'content-range':`bytes ${m[1]}-${+m[1]+x.length-1}/${b.length}`});return slow(x)}a.writeHead(200,h);slow(b)};
 const slow=(b)=>{if(!s.slow||b.length<1e5||!p.startsWith('/vk/'))return a.end(b);let i=0;const t=setInterval(()=>{a.write(b.subarray(i,i+=s.slow));if(i>=b.length){clearInterval(t);a.end()}},50)};
 if(p==='/api/live/worlds')return send('application/json',JSON.stringify({up:true,servers:[],friends:[{user:'rae_k',code:'K7QXW',players:3,max:16,version:'t'},{user:'milo',private:true}]}));
 if(p==='/vk/ludo.json')return s.noman?(a.writeHead(503),a.end()):send('application/json',man('vela-keys',s.vk||'0.4.0-alpha',FAKE,s.vk?[{version:s.vk,date:'2026-12-20',title:'Hotfix',notes:['Fixes']},...VKH]:VKH));
 if(p==='/vk/'||p==='/vk/index.html')return send('text/html',FAKE['index.html']); if(p==='/vk/big.bin')return send('application/octet-stream',FAKE['big.bin']);
 if(p==='/apps/encore/ludo.json'){const d=path.join(ROOT,'apps/encore');const F={};walk(d).filter(f=>!/releases/.test(f)).forEach(f=>F[f]=fs.readFileSync(path.join(d,f)));const R=JSON.parse(fs.readFileSync(path.join(d,'releases.json')));const H=(R.releases||R);return send('application/json',man('encore',H[0].version,F,H))}
 if(p==='/ludo.json'&&o.shell){const F={};['index.html','sw.js'].forEach(f=>F[f]=fs.readFileSync(path.join(ROOT,f)));for(const d of ['src','brand','games'])walk(path.join(ROOT,d)).forEach(f=>F[d+'/'+f]=fs.readFileSync(path.join(ROOT,d,f)));const R=JSON.parse(fs.readFileSync(path.join(ROOT,'releases.json')));return send('application/json',man('ludo',R.releases[0].version,F,R.releases))}
 if(p.endsWith('/'))p+='index.html';const f=path.join(ROOT,p);if(!f.startsWith(ROOT)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){a.writeHead(404);return a.end()}
 let b=fs.readFileSync(f);if(p==='/src/games.js')b=Buffer.from(b.toString().replaceAll('https://usecloakai.github.io/Red-Light-Riviera/',`http://localhost:${s.address().port}/vk/`));
 send(T[path.extname(f)]||'application/octet-stream',b)}).listen(port,()=>r(s))});
const ago=(m)=>new Date(Date.now()-m*60e3).toISOString();
const U=(u,d)=>({username:u,display_name:d});
const P={rae:U('rae_k','Rae'),milo:U('milo','Milo'),jun:U('junebug','June B'),ty:U('tyler_09','Tyler'),zed:U('zedd','Zed'),ana:U('ana_v','Ana')};
exports.profile={id:'00000000-0000-0000-0000-000000000001',username:'weston',display_name:'Weston',has_email:true,email:'w***@example.com',questions:['a','b'],admin:false,created_at:ago(60*24*20)};
exports.db=()=>({prefs:{find:true,dm:'everyone',online:true},sent:[],
 friends:{friends:[{...P.rae,at:ago(9000),online:true,last_seen:ago(1)},{...P.milo,at:ago(9000),online:true,last_seen:ago(2)},{...P.jun,at:ago(9000),online:false,last_seen:ago(140)},{...P.zed,at:ago(9000),online:false,last_seen:ago(2600)}],incoming:[{...P.ty,at:ago(35)}],outgoing:[{...P.ana,at:ago(300)}]},
 conv:[{user:P.rae,last:{body:'ok hop on, i found a boat jump by the pier',snap:false,mine:false,at:ago(4)},unread:2},{user:P.milo,last:{body:'that mix is insane',snap:false,mine:true,at:ago(75)},unread:0},{user:P.jun,last:{body:null,snap:true,mine:false,at:ago(1500)},unread:1}],
 thread:{rae_k:[['m','you on tonight?',62],['t','yeah after dinner',58],['t','did you beat the pier mission yet',57],['m','not yet, keep getting 5 stars lol',50],['t','take the back road by the marina, cops never go there',44],['m','bet',43],['t','also the new update is so smooth now',8],['t','ok hop on, i found a boat jump by the pier',4]],
  milo:[['t','send me that song',90],['m','encore, search it, its the first one',80],['m','that mix is insane',75]],junebug:[['t',null,1500]]}});
exports.handle=(db,b)=>{const A=b.action;switch(A){
 case 'me':case 'login':return {profile:exports.profile,session:A==='login'?{access_token:'x',refresh_token:'y',expires_at:9999999999}:undefined};
 case 'available':return {available:true};
 case 'social':return {requests:db.friends.incoming.length,conversations:db.conv,blocked:[],prefs:db.prefs,snaps:{active:1,max:3,max_bytes:1e7},muted:null,admin:false};
 case 'social-unread':return {unread:db.conv.reduce((n,c)=>n+c.unread,0),from:'Rae',requests:db.friends.incoming.length,request_from:'Tyler'};
 case 'social-search':return {results:Object.values(P).filter(p=>p.username.startsWith(b.q)).map(p=>({...p,blocked:false,friend:db.friends.friends.some(f=>f.username===p.username)?'friends':null}))};
 case 'social-thread':{const L=db.thread[b.with]||[];const u=Object.values(P).find(p=>p.username===b.with);const c=db.conv.find(x=>x.user.username===b.with);if(c)c.unread=0;return {user:u,blocked:false,can_send:true,why:null,friend:'friends',messages:L.map(([w,t,m],i)=>({id:i+1,mine:w==='m',body:t,at:ago(m),read:true,snap:t==null?{id:'s'+i,state:'sent',expires_at:ago(-9000)}:null}))}}
 case 'social-send':{const L=db.thread[b.to]=db.thread[b.to]||[];L.push(['m',b.body,0]);db.sent.push(b);return {message:{id:L.length,mine:true,body:b.body,at:ago(0),read:false,snap:null}}}
 case 'social-prefs':['find','dm','online'].forEach(k=>{if(k in b)db.prefs[k]=b[k]});return {prefs:db.prefs};
 case 'friends':return db.friends;
 case 'friend-respond':{const i=db.friends.incoming.findIndex(f=>f.username===b.user);const f=db.friends.incoming.splice(i,1)[0];if(b.accept)db.friends.friends.push({...f,online:true,last_seen:ago(1)});return {state:b.accept?'friends':null}}
 case 'friend-request':return {state:'requested'};case 'friend-remove':return {state:null};
 case 'social-block':return {ok:true,blocked:b.on!==false};case 'social-report':return {ok:true};
 case 'profile':return {since:ago(60*24*20),prefs:{online:db.prefs.online},stats:{messages:214,snaps:12,saves:3,friends:4,chats:3},games:[{game:'vela-keys',seconds:41250,plays:38,last_played:ago(190)},{game:'encore',seconds:9400,plays:12,last_played:ago(1300)}],friends:db.friends.friends};
 case 'catalog':return {games:[],owned:[]};case 'saves':return {saves:[]};case 'save':return {rev:1};case 'played':return {ok:true};
 default:return {ok:true}}};
exports.wire=async(ctx,o={})=>{const db=o.db||exports.db();
 await ctx.routeWebSocket(/supabase\.co\/realtime/, () => {});
 await ctx.route("https://fonts.googleapis.com/**", r=>r.fulfill({status:200,contentType:"text/css",body:""}));
 await ctx.route(/supabase\.co\/functions/,async r=>{if(o.fail&&o.fail())return r.abort();const b=JSON.parse(r.request().postData()||'{}');if(o.delay)await new Promise(z=>setTimeout(z,o.delay));return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(exports.handle(db,b))})});
 await ctx.route(/supabase\.co\/rest/,r=>r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'[]'}));
 await ctx.route(/Red-Light-Riviera|workers\.dev/,r=>r.abort());
 if(o.signedIn!==false)await ctx.addInitScript((p)=>{if(!sessionStorage.__i){sessionStorage.__i=1;if(!localStorage['ludo.session']){localStorage['ludo.session']=JSON.stringify({access_token:'x',refresh_token:'y',expires_at:9999999999});localStorage['ludo.profile']=JSON.stringify(p)}localStorage['ludo.seen']='1';localStorage['ludo.inputTip']=Date.now()}},exports.profile);
 return db};

// a page on Home: o = {w,h,mod:'mouse'|'key'|'touch'|'pad', installed:[ids]}
const {chromium}=require('playwright');exports.launch=()=>chromium.launch({args:['--autoplay-policy=no-user-gesture-required','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
exports.PAD=()=>{const B=()=>({pressed:false,value:0,touched:false});let pad=null;window.__pad={on(id='Xbox 360 Controller (XInput STANDARD GAMEPAD)'){pad={id,index:0,connected:true,mapping:'standard',timestamp:1,axes:[0,0,0,0],buttons:Array.from({length:17},B)};const e=new Event('gamepadconnected');e.gamepad=pad;dispatchEvent(e)},off(){const p=pad;pad=null;p.connected=false;const e=new Event('gamepaddisconnected');e.gamepad=p;dispatchEvent(e)},set(i,v){pad.buttons[i]={pressed:!!v,value:v?1:0,touched:!!v};pad.timestamp++},axis(i,v){pad.axes[i]=v;pad.timestamp++}};window.__pad.now=()=>pad;Navigator.prototype.getGamepads=()=>[window.top.__pad.now(),null,null,null]};
exports.page=async(br,base,o={})=>{const touch=o.mod==='touch'||o.touch;const ctx=await br.newContext({viewport:{width:o.w||1440,height:o.h||900},deviceScaleFactor:o.dpr||1,hasTouch:!!touch,isMobile:!!touch,reducedMotion:o.calm?'reduce':'no-preference',permissions:['camera'],...(o.ctx||{})});
 const db=await exports.wire(ctx,o);await ctx.addInitScript(exports.PAD);if(o.prefs)await ctx.addInitScript(p=>{localStorage['ludo.settings']||=JSON.stringify(p)},o.prefs);const p=await ctx.newPage();p.errs=[];p.db=db;p.on('pageerror',e=>p.errs.push('ERR '+(e.stack||e.message).slice(0,400)));p.on('console',m=>{if(m.type()==='error')!/ludo.json/.test(m.location().url||'')&&p.errs.push('CON '+m.text().slice(0,300)+' '+(m.location().url||'').slice(-60))});
 await p.goto(base+(o.q??'/?home'));
 p.press=async(i,ms=30)=>{await p.evaluate(async([i,ms])=>{const f=()=>new Promise(requestAnimationFrame);__pad.set(i,1);await f();await f();await f();await new Promise(r=>setTimeout(r,ms));__pad.set(i,0);await f();await f();await f()},[i,ms]);await p.waitForTimeout(20)};
 return p};
exports.B={a:0,b:1,x:2,y:3,lb:4,rb:5,lt:6,rt:7,view:8,start:9,up:12,down:13,left:14,right:15};

exports.install=async(p,ids=['vela-keys','encore'])=>{await p.evaluate(async ids=>{const d=await import('/src/disk.js');await Promise.all(ids.map(async i=>{await d.check(i);await d.install(i)}))},ids);await p.waitForTimeout(200)};
