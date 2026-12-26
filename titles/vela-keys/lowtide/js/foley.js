// One mono sprite. A source is scheduled on the audio clock, including in Director.
const clamp = (v, lo=0, hi=1) => Math.min(hi, Math.max(lo,v));
const surfaces = {
  road:["wood_hit",1.35,"rock_hit",.22], stone:["wood",1.3,"stone",.39],
  wood:["wood",.83,"wood_hit",.38], sand:["gravel",.81,"shoe",.7],
  grass:["leaves",.91,"mud",.31], water:["splash",.9,"spray",.55],
  wet:["mud",.96,"drop",.65], tile:["stone",1.23,"rock_hit",.26],
  carpet:["hit",.74,"cloth",.33], plank:["wood_hit",1.05,"wood",.62],
  concrete:["hit",1.13,"rock_hit",.26], metal:["metal_hit",.91,"wood",.68]
};
export async function createFoley(ctx, bus, slow) {
  const get = async ext => {
    const res = await fetch(new URL("../media/sfx/foley."+ext+"?v=dev",import.meta.url));
    if (!res.ok) throw new Error(res.status);
    return ext==="json" ? res.json() : ctx.decodeAudioData(await res.arrayBuffer());
  };
  const [{rate,sounds},buffer] = await Promise.all([get("json"),get("flac")]);
  const voices=[], last={}, cooldown={};
  let ear={x:0,y:0,z:0,rx:1,rz:0}, seed=712, limit=32;
  // Do not consume the simulation's random stream.
  function rand() { seed=(Math.imul(seed,1664525)+1013904223)>>>0; return seed/4294967296; }
  function locate(group,t) {
    const {pos,filter,pan}=group;
    const x=pos.x-ear.x, z=pos.z-ear.z, d=Math.hypot(x,z);
    const side=(x*ear.rx+z*ear.rz)/Math.max(d,1);
    const behind=(z*ear.rx-x*ear.rz)/Math.max(d,1);
    pan.pan.setTargetAtTime(clamp(side,-1,1),t,.009);
    filter.frequency.setTargetAtTime(pos.blocked ? 820 : (13500-8300*clamp(behind))/(1+d*.018),t,.012);
  }
  function prune(t) {
    for(let i=voices.length-1;i>=0;i--) if(voices[i].end<=t) voices.splice(i,1);
  }
  return function play(name,args) {
    // The shop uses the original dry click to signal insufficient funds.
    if(name==="dry" && !args.length) return false;
    const t=ctx.currentTime;
    prune(t);
    if(name==="listener") {
      ear=args[0]; limit=ear.low?14:32;
      if(voices.length>limit){
        voices.sort((a,b)=>b.amp-a.amp);
        while(voices.length>limit) voices.pop().src.stop(t);
      }
      for(const {group} of voices) if(group.pos && group.updated!==t) {
        locate(group,t); group.updated=t;
      }
      return true;
    }
    const [a,b,c,w]=args, p=args.at(-1);
    const pos=p && typeof p==="object" && Number.isFinite(p.x) ? p : null;
    const gun=name==="shot"||name==="boom";
    const step=name==="step"||name==="npcStep";
    const dist=pos ? Math.hypot(pos.x-ear.x,(pos.y??0)-ear.y,pos.z-ear.z) :
      (gun||["explosion","rocket","blastPop"].includes(name)?a:name==="bodyFall"?c:["impact","punch","chop","swing"].includes(name)?b:0)||0;
    const mode=ear.gore || window.LT_SET?.get("gore");
    if(mode==="confetti" && (gun||["impact","chop","punch","swing","pump","dry","reload","shellIn","shell"].includes(name))) return false;
    if(name==="gore" && (mode==="none"||mode==="confetti")) return true;
    const loud=gun||["explosion","rocket","blastPop"].includes(name);
    const gain=1/(1+dist/(loud?23:10))*(pos?.blocked ? .44 : 1);
    const when=t+(dist>8?dist/343:0);
    let group;
    function layer(key,level,pitch=1,delay=0,duration=Infinity) {
      const amp=gain*level;
      if(!(amp>.001)) return;
      if(voices.length>=limit) {
        let j=0;
        for(let i=1;i<voices.length;i++) if(voices[i].amp<voices[j].amp) j=i;
        if(voices[j].amp>=amp) return;
        voices[j].src.stop(t); voices.splice(j,1);
      }
      if(!group) {
        const pan=ctx.createStereoPanner(), filter=ctx.createBiquadFilter();
        filter.type="lowpass"; filter.Q.value=-3;
        filter.frequency.value=Math.min(ctx.sampleRate*.48,18000);
        filter.connect(pan).connect(bus);
        group={pos,filter,pan};
        if(pos) {
          const dx=pos.x-ear.x, dz=pos.z-ear.z;
          pan.pan.value=clamp((dx*ear.rx+dz*ear.rz)/Math.max(1,Math.hypot(dx,dz)),-1,1);
          if(pos.blocked) filter.frequency.value=820;
          locate(group,t);
        }
        else pan.pan.value=clamp((step||name==="impact"?c:gun||name==="shell"?b:0)||0,-1,1);
      }
      const bank=sounds[key], n=bank.length;
      const i=last[key]=((last[key]??-1)+1+Math.floor(rand()*Math.max(1,n-1)))%n;
      const [offset,length]=bank[i], src=ctx.createBufferSource(), g=ctx.createGain();
      const speed=pitch*(.94+rand()*.12)*slow(), start=when+delay, len=Math.min(duration,length/rate/speed);
      src.buffer=buffer; src.playbackRate.value=speed;
      g.gain.setValueAtTime(amp,start);
      g.gain.setValueAtTime(amp,start+len*.82);
      g.gain.linearRampToValueAtTime(0,start+len);
      src.connect(g).connect(group.filter);
      src.start(start,offset/rate); src.stop(start+len);
      voices.push({src,amp,end:start+len,group});
    }
    if(gun) {
      const pump=name==="boom", d=clamp(dist/20)+clamp((dist-20)/52);
      const pitch=pump ? .79 : 1.06;
      layer("rock_hit",pump ? .24 : .42,1.38,0,.035);
      for(let i=0;i<3;i++) layer(name+i,(pump?1.12:.91)*Math.sqrt(clamp(1-Math.abs(d-i))),pitch);
      layer(name+"Low",pump ? .74:.46,pitch,.003);
      layer("click",.24/(1+dist*.2),pump ? .68:1,.035);
      if(pump && dist>2) layer("metal_hit",.29,.91,.28,.12);
      const [vol,delay,len]={small:[.38,.013,.26],large:[.42,.031,1.25],beach:[.09,.09,.52],street:[.28,.065,1.1]}[pos?.room||"street"];
      layer(name+"Tail",vol,pitch,delay,len);
      if(pos?.room==="large") layer(name+"Tail",.19,.68,.14);
    } else if(step) {
      const v=a? ? .7, k=v*(name==="npcStep" ? .23:.42), speed=.84+.22*v;
      const [heel,pitch,toe,weight]=surfaces[b]||surfaces.stone;
      const soft=["carpet","grass","sand"].includes(b);
      layer(heel,k*(soft ? .45:.78),pitch*speed);
      layer(toe,k*weight,speed,.115-.046*v);
      layer("shoe",k*.21,speed,.018);
      layer("cloth",k*.13,speed,.048);
      if(b==="tile") layer("stone",k*.22,1.04,.032);
      if(w===true) {
        layer("mud",k*.28,1.18);
        layer("splash",k*.55,1.22,.025);
      }
    } else if(name==="gore") {
      const vol=clamp(b??1,.06,1.6);
      if(t<(cooldown[a]||0)) return true;
      cooldown[a]=t+({drop:.037,gib:.05,pulse:.09}[a]||.025);
      const add=(key,v,p,d,len)=>layer(key,v*vol,p,d,len);
      switch(a) {
        case "skull": add("Deep",.62,.77); add("Wet",.5,1.14,.019); add("wet",.32,.8,.047); break;
        case "neck": add("wood_breaking",.49,.67); add("Wet",.52,.74,.023,.25); break;
        case "ribs": for(let i=0;i<3;i++) add("wood_breaking",.45-i*.06,.83+i*.13,.066*i,.105); break;
        case "limb": add("wood_breaking",.55,.78); add("Deep",.61,1.12,.009,.25); break;
        case "sever": add("Wet",.59,.76); add("wet",.51,.73,.09); break;
        case "crush": add("Deep",.73,.6); add("Wet",.54,.84,.044); break;
        case "pulse": add("spray",.25,.84); add("splash",.23,1.19); break;
        case "drop": add("drop",.12,1.1); add("splash",.21,1.16,0,.103); break;
        case "gib": add("mud",.37,1.45-.58*vol); add("wet",.27,1.34-.54*vol); break;
        case "pool": add("mud",.35,.91); add("splash",.19,1.08,.085); break;
        case "exit": add("splash",.41,1.12); add("wet",.28,1.08); break;
        default: add("wet",.31,.95); add("splash",.24,.85,.014);
      }
    } else switch(name) {
      case "impact":
        if(a==="flesh") { layer("hit",.46,.84); break; }
        if(a==="sand"||a==="grass") { layer("gravel",.38,1.4); break; }
        if(a==="water") { layer("splash",.5); break; }
        if(a==="wood"||a==="plank") { layer("wood_hit",.5); layer("wood_breaking",.4,1.2,.012); break; }
        if(a==="glass") { layer("glass_breaking",.62); break; }
        layer(a==="metal"?"metal_hit":"rock_hit",.59,1.1);
        layer("gravel",.22,1.5,.014);
        if(rand()<.37) layer("brass",.26,1.45,.022);
        break;
      case "miss": layer("shot0",.47,1.43,0,.045); layer("shotTail",.27,1.7,.007,.14); break;
      case "shell": {
        const soft=["grass","sand","carpet","water"].includes(pos?.floor);
        layer(soft?"shoe":c==="brass"?"brass":"click",.21*(a||1),1.35);
        layer(surfaces[pos?.floor]?.[0]||"stone",.12*(a||1),1.46,.065); break;
      }
      case "dry": layer("click",.29,1.19); break;
      case "pump": case "reload": case "shellIn":
        layer("click",.36,.78,0,.08); layer("shoe",.14,.8,.037);
        layer("metal_hit",.38,1.17,name==="pump" ? .17:name==="reload" ? .32:.08,.12);
        if(name==="reload") layer("metal_hit",.29,1.26,.46,.13);
        break;
      case "punch": layer(a==="car"?"metal_hit":"hit",.64,a==="bat" ? .68:.86); layer(a==="bat"?"wood_hit":"cloth",.45,.73,.01); break;
      case "swing": layer("cloth",.23,.86); layer("shoe",.21,a==="bat" ? .71:1,.038); break;
      case "chop": layer("hit",.64,a ? .76:1); layer("metal_hit",.19,1.35,.014); break;
      case "bodyFall": layer("hit",clamp(a/12,.18,.83),.61); layer("cloth",.36,.71,.052); layer(surfaces[b]?.[0]||"wood",.26,.71,.09); break;
      case "glass": layer("glass_breaking",a??1); layer("glass_breaking",.53*(a??1),.7,.06); break;
      case "crash": layer("metal_falling",a??1,.64); layer("metal_hit",a??1,.54,.013); layer("boomLow",.53*(a??1),.62); break;
      case "rocket": layer("boom0",.7,.57,0,.28); layer("boomLow",.72,.76); layer("shotTail",.43,.67,.06); break;
      case "blastPop": layer("boom1",.6,.65); layer("metal_hit",.36,.55); break;
      case "explosion": layer("boom1",1.2,.54); layer("boomLow",1.1,.47); layer("boomTail",.8,.45,.06); layer("metal_falling",.46,.57,.19); break;
      default: return false;
    }
    return true;
  };
}
