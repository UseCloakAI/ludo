/* Every recorded effect in the game: which recording, how loud, how far it carries.
   The bank is cut by tools/sfx (repo root). Each take is measured there, so a level here is how loud the sound is
   up close, in dB, whatever the recording. The ladder everything hangs on (speech is about -19):
     blast -5 · shotgun -7 · pistol -9 · crash -10 · thunder -14 · horn -15 · glass -16 · punch -18 · car door -23
     running steps -28 · walking, keys, clicks -33 · beds -38 to -46 · cloth -40
   Repeats never play the same take twice running, and each play moves a little in pitch and level.
   play(name, args) returns false when it has no recording for the call, so the synth can stand in. */
const clamp = (v, lo=0, hi=1) => Math.min(hi, Math.max(lo,v));
const dB = v => 10**(v/20);

// surface -> [take, dB, toe or grit layer, dB]
const surfaces = {
  road:["road",0], stone:["stone",0], concrete:["concrete",0], tile:["tile",1], wood:["wood",1], plank:["plank",1],
  carpet:["carpet",-5], metal:["metal",0,"metalHit",-17], sand:["sand",-3], grass:["grass",-3],
  water:["puddle",3,"splashS",-8], wet:["wetStep",0]
};
const soft = new Set(["grass","sand","carpet","water"]);

/* One event, one line: [take, dB, pitch, delay, seconds].  reach: metres to lose half the level.  vary: pitch spread */
const events = {
  dry:        { reach:6,  layers:[["clickDry",-27]] },
  pump:       { reach:7,  layers:[["pumpAct",-22],["cloth",-41]] },
  shellIn:    { reach:6,  layers:[["shellLoad",-26],["cloth",-43,1.1,.05]] },
  reload:     { reach:7,  layers:[["cloth",-39],["magOut",-28,1,.05],["magIn",-25,.95,.6],["slide",-23,1,1.02]] },
  draw:       { reach:6,  layers:[["cloth",-35],["slide",-32,1.12,.17]] },
  miss:       { reach:9,  layers:[["knifeAir",-22,1.5,0,.2],["swish",-24,1.9,0,.16]] },
  rocket:     { reach:26, layers:[["boom",-12,.62],["airOut",-15,.7],["blastFar",-18,.8]] },
  blastPop:   { reach:30, layers:[["blast",-11,1.15,0,1.4],["carKnock",-17,.7,.03]] },
  explosion:  { reach:42, vary:.05, layers:[["blast",-5,.86],["thud",-9,.7],["debris",-19,.9,.32],["glassBits",-25,.9,.6],["debris",-25,1.1,.95]] },
  trunk:      { reach:9,  layers:[["trunkShut",-22]] },
  pop:        { reach:14, layers:[["tyrePop",-13,.82],["airOut",-22,1.15,.04]] },
  party:      { reach:12, layers:[["balloon",-19],["toy",-29,1.3,.05],["paper",-32,1.2,.04]] },
  squirt:     { reach:12, layers:[["spray",-22]] },
  soak:       { reach:15, layers:[["gush",-18,.8],["splashS",-26,.8,.05]] },
  plasticPump:{ reach:7,  layers:[["pumpAir",-28],["clickDry",-34,.8]] },
  refill:     { reach:7,  layers:[["glug",-26]] },
  splash:     { reach:10, layers:[["splashS",-23]] },
  tung:       { reach:10, layers:[["woodHit",-19,.75,0,.3],["woodHit",-21,.7,.16,.3]] },
  key:        { reach:6,  vary:.07, layers:[["keyTap",-33]] },
  cash:       { reach:6,  layers:[["bills",-29],["bills",-32,1.08,.11],["bills",-34,1.14,.21]] },
  till:       { reach:8,  vary:.015, layers:[["till",-23],["coin",-34,1,.45]] },
  paChime:    { reach:20, vary:0, layers:[["ding",-27,.8],["ding",-28,.635,.42]] },
  wantedUp:   { bus:"ui", vary:.02, layers:[["whoop",-31],["thud",-24,.9]] },
  wasted:     { bus:"ui", vary:.02, layers:[["thud",-13,.62],["bowl",-21,.5,.08],["swell",-28,.6]] },
  cashTick:   { vary:.02, layers:[["coin",-37]] },
  // the menus and the weapon wheel
  "ui.move":  { bus:"ui", fixed:true, layers:[["click",-34]] },
  "ui.tab":   { bus:"ui", fixed:true, layers:[["click",-34,.8],["click",-37,1.1,.045]] },
  "ui.select":{ bus:"ui", fixed:true, layers:[["lockTick",-29,.9],["click",-32,.75,.03]] },
  "ui.back":  { bus:"ui", fixed:true, layers:[["click",-33,.65],["swish",-42,.8,.01]] },
  "ui.error": { bus:"ui", fixed:true, vary:0, layers:[["denied",-28,.85]] },
  // the bullet cam, below the slowed world
  cineShot:   { bus:"cine", fixed:true, layers:[["boom",-9,.42],["blast",-15,.45],["thud",-10,.5]] },
  cineImpact: { bus:"cine", fixed:true, layers:[["squelch",-14,.45],["bone",-16,.5,.03],["thud",-11,.6]] }
};
const doors = {
  open:[["doorOpen",-27]], close:[["doorShut",-23]], both:[["doorOpen",-27],["doorShut",-23,1,.45]],
  house:[["door_open",-27],["door_close",-26,1,.7]], kick:[["woodHit",-15,.7],["woodCrack",-22,.8,.01],["thud",-18,1]],
  slam:[["door_close",-15,.85],["woodCrack",-20,.75],["thud",-16,.95]], vault:[["lockOpen",-24,.6],["carKnock",-24,.5,.35],["creak",-31,.6,.5]], garage:[["garage",-28]]
};
// recordings played in the flat (homelife, phone): dB at the level the scenes ask for by default (vol .5)
const home = { door_open:-27, door_close:-24, wardrobe_open:-32, wardrobe_close:-30, clothes:-36, fabric:-38, zipper:-35,
  hanger:-34, keys:-30, sofa:-30, remote:-34, switch:-32, tvon:-33, towel:-37, spit:-33, tap:-35, brush:-33 };

export async function createFoley(ctx, bus, slow, to={}) {
  const url = file => new URL("../media/sfx/"+file+"?v=dev",import.meta.url);
  const grab = async (file,kind) => {
    const res = await fetch(url(file));
    if (!res.ok) throw new Error(file+" "+res.status);
    return res[kind]();
  };
  // Held at 32 kHz (24 on Low): the bank takes a third less memory and nothing up there is missed.
  const quality = globalThis.window?.LT_SET?.get?.("quality"), low = quality==="low" || quality==="verylow";
  const decoder = () => { try { return new OfflineAudioContext(1,1,low?24000:32000); } catch(e) { return ctx; } };
  const decode = async file => decoder().decodeAudioData(await grab(file,"arrayBuffer"));
  const offline = typeof ctx.startRendering==="function";

  const [{rate,sounds,loops},core] = await Promise.all([grab("foley.json","json"),decode("core.flac")]);
  const packs = {core}, tapes = {};
  const pack = name => decode(name+".mp3").then(b => { packs[name]=b; },() => {});
  const tape = name => tapes[name] ||= decode("loops/"+name+".mp3").then(b => (tapes[name].buffer=b),() => null);
  const rest = (async () => {
    for (const name of ["city","voice","home"]) await pack(name);
    for (const name of offline ? Object.keys(loops) : ["engIdle","engMid","engHigh","tyreRoad","squeal","wail","yelp","wind"]) await tape(name);
  })();
  if (offline) await rest;

  const voices=[], last={}, cooldown={};
  let ear={x:0,y:0,z:0,rx:1,rz:0}, seed=712, limit=low?14:32;
  // Do not consume the simulation's random stream.
  function rand() { seed=(Math.imul(seed,1664525)+1013904223)>>>0; return seed/4294967296; }
  const out = name => to[name] || bus;
  const side = pos => { const x=pos.x-ear.x, z=pos.z-ear.z; return clamp((x*ear.rx+z*ear.rz)/Math.max(1,Math.hypot(x,z)),-1,1); };
  const distance = pos => Math.hypot(pos.x-ear.x,(pos.y??0)-ear.y,pos.z-ear.z);
  // Air takes the top off with distance, a wall takes most of it, and what's behind you is duller.
  function tone(pos,d) {
    if(pos?.blocked) return 820;
    const back=pos ? clamp((pos.z-ear.z)*ear.rx-(pos.x-ear.x)*ear.rz,0,Math.max(1,d))/Math.max(1,d) : 0;
    return (15000-7000*back)/(1+d*.02);
  }
  function locate(group,t) {
    group.pan.pan.setTargetAtTime(side(group.pos),t,.009);
    group.filter.frequency.setTargetAtTime(tone(group.pos,distance(group.pos)),t,.012);
  }
  function take(key) {
    const bank=sounds[key][1], n=bank.length;
    return bank[last[key]=((last[key]??-1)+1+Math.floor(rand()*Math.max(1,n-1)))%n];
  }

  /* Where one event sits: its distance, side and walls. add() lays a recording there. */
  function place({pos=null,dist,pan=0,reach=10,room=0,route,vary=.05,fixed=false,where="street",cutoff}) {
    const t=ctx.currentTime, d=dist ?? (pos ? distance(pos) : 0);
    const near=1/(1+Math.max(0,d)/reach)*(pos?.blocked ? .4 : 1), when=t+(d>8 ? d/343 : 0);
    const bend=1+(rand()*2-1)*vary, lift=(rand()*2-1)*1.2;      // the whole event moves together, then each layer a little
    let group;
    return function add(key,level,pitch=1,delay=0,duration=Infinity) {
      const spec=sounds[key], buffer=spec && packs[spec[0]];
      if(!buffer) return false;
      const amp=near*dB(level+lift+(rand()*2-1)*.7);
      if(amp<.0009) return true;                                 // -61 dB: nobody hears it
      if(voices.length>=limit) {
        let j=0;
        for(let i=1;i<voices.length;i++) if(voices[i].amp<voices[j].amp) j=i;
        if(voices[j].amp>=amp) return true;
        voices[j].src.stop(t); voices.splice(j,1);
      }
      if(!group) {
        const p=ctx.createStereoPanner(), filter=ctx.createBiquadFilter();
        filter.type="lowpass"; filter.Q.value=-3;
        filter.frequency.value=Math.min(ctx.sampleRate*.48,cutoff || tone(pos,d));
        p.pan.value=pos ? side(pos) : clamp(pan||0,-1,1);
        filter.connect(p).connect(out(route));
        if(room && to.space) to.space(p,pos?.room||where,room);
        group={pos,filter,pan:p};
      }
      const [offset,length,gain]=take(key), src=ctx.createBufferSource(), g=ctx.createGain();
      const speed=pitch*bend*(1+(rand()*2-1)*vary*.4)*(fixed ? 1 : slow()), start=when+delay, len=Math.min(duration,length/rate/speed);
      src.buffer=buffer; src.playbackRate.value=speed;
      g.gain.setValueAtTime(amp*gain,start);
      if(duration<Infinity) {
        g.gain.setValueAtTime(amp*gain,start+len*.7);
        g.gain.linearRampToValueAtTime(0,start+len);
      }
      src.connect(g).connect(group.filter);
      src.start(start,offset/rate,len*speed+.01); src.stop(start+len);
      voices.push({src,amp,end:start+len,group});
      return true;
    };
  }

  /* A bed or a machine: starts silent, follows set(level 0.., pitch, low-pass Hz, pan), stops with a fade. */
  function loop(name,{route,dest,gain=0,pitch=1,cutoff=16000,pan=0,offset,life}={}) {
    const g=ctx.createGain(), f=ctx.createBiquadFilter(), p=ctx.createStereoPanner(), [start,length,unit]=loops[name];
    g.gain.value=0; f.type="lowpass"; f.Q.value=-3; f.frequency.value=cutoff; p.pan.value=pan;
    f.connect(g).connect(p).connect(dest || out(route));
    let src, dead=false, speed=pitch, want=gain;
    const begin = buffer => {
      if(dead||!buffer) return;
      const t=ctx.currentTime;
      src=ctx.createBufferSource(); src.buffer=buffer; src.loop=true;
      src.loopStart=start/rate; src.loopEnd=(start+length)/rate; src.playbackRate.value=speed;
      src.connect(f); src.start(t,(start+(offset??rand())*length)/rate);
      if(life) src.stop(t+life);
      if(want>0) g.gain.setTargetAtTime(want*unit,t,.06);
      if(life && want>0) g.gain.setTargetAtTime(0,t+life-.6,.12);
    };
    if(tapes[name]?.buffer) begin(tapes[name].buffer); else tape(name).then(begin);
    return {
      out:p, gain:g.gain, tone:f.frequency,
      set(level,rate2,hz,side2,glide=.08) {
        const t=ctx.currentTime;
        want=level; g.gain.setTargetAtTime(src ? level*unit : 0,t,glide);
        if(rate2!=null) { speed=rate2; src?.playbackRate.setTargetAtTime(rate2,t,glide); }
        if(hz!=null) f.frequency.setTargetAtTime(Math.min(hz,ctx.sampleRate*.45),t,glide);
        if(side2!=null) p.pan.setTargetAtTime(clamp(side2,-1,1),t,glide);
      },
      stop(fade=.1) {
        if(dead) return; dead=true;
        const t=ctx.currentTime; g.gain.setTargetAtTime(0,t,fade/3+.005);
        src?.stop(t+fade*2+.1);
      }
    };
  }
  const num=(v,hi=1) => Number.isFinite(v) ? clamp(v,0,hi) : 0;

  // the sounds that go on until they're stopped
  const machines = {
    // three recordings of one engine, idle to flat out, each bent to the revs and faded into the next; tyres under it
    engine() {
      const at=[28,67,85], parts=["engIdle","engMid","engHigh"].map(n => loop(n,{route:"loop"}));
      const tyre=loop("tyreRoad",{route:"loop"}), spray=loop("tyreWet",{route:"loop"});
      let rev=.1, before=ctx.currentTime;
      return {
        set(speed,thr,velocity,surface,wet) {
          const t=ctx.currentTime, load=thr>0 ? 1 : 0, v=num(velocity/31), w=num(wet), loose=surface==="sand"||surface==="grass";
          rev+=((.02+num(speed)*.83+load*.13)-rev)*(1-Math.exp(-7*(t-before))); before=t;
          const f=29+rev*88, x=f<67 ? clamp((f-34)/26) : 1+clamp((f-67)/20);
          const level=dB(-34+rev*8+load*2.5);
          parts.forEach((p,i) => p.set(level*Math.sqrt(clamp(1-Math.abs(x-i))),f/at[i]*slow(),1400+rev*7000+load*2500,null,.05));
          tyre.set(dB(-33)*v*(loose ? 1.5 : 1)*(1-.4*w),.75+v*.45,loose ? 900 : 2200+v*5000,null,.1);
          spray.set(dB(-32)*v*w*(loose ? .3 : 1),.8+v*.35,null,null,.1);
        },
        stop() { [...parts,tyre,spray].forEach(p => p.stop(.25)); }
      };
    },
    skid() {
      const a=loop("squeal",{route:"loop"}), b=loop("squeal",{route:"loop",pan:.2});
      return { set(s) { s=num(s); const v=dB(-26)*s*s; a.set(v,.86+.22*s); b.set(v*.5,.72+.2*s); }, stop() { a.stop(.2); b.stop(.2); } };
    },
    siren() {
      const wail=loop("wail",{route:"under"}), yelp=loop("yelp",{route:"under"});
      let t0=ctx.currentTime, next=t0+8+rand()*5, until=0, before=null, bend=1;
      if(to.space) { to.space(wail.out,"street",.3); to.space(yelp.out,"street",.3); }
      return {
        set(d,on,pan) {
          const t=ctx.currentTime, dt=t-t0;
          if(dt>=.03) {                                          // Doppler, from how fast it's closing
            const closing=before===null||dt>.25 ? 0 : clamp((before-d)/dt,-45,45);
            bend+=(343/(343-closing)-bend)*.4; before=d; t0=t;
          }
          if(on && t>=next) { until=t+2.5; next=t+10+rand()*6; }
          const v=on ? dB(-19)/(1+d/18) : 0, y=t<until, hz=9000/(1+d/45), p=clamp(pan||0,-.9,.9);
          wail.set(y ? 0 : v,bend*slow(),hz,p); yelp.set(y ? v : 0,bend*slow(),hz,p);
        },
        stop() { wail.stop(.5); yelp.stop(.5); }
      };
    },
    heli() {
      const a=loop("heli",{route:"under"});
      return { set(d) { a.set(dB(-17)/(1+d/28),slow(),9000/(1+d/50),null,.2); }, stop() { a.stop(1.2); } };
    },
    whine() {
      const a=loop("drone",{route:"loop"});
      return { set(sp,d) { a.set(dB(-27)/(1+d/16),(.85+sp*.022)*slow(),11000/(1+d/50)); }, stop() { a.stop(.2); } };
    },
    hiss() {
      const a=loop("jet",{route:"loop"});
      return { set(s,d) { a.set(dB(-28)*s/(1+d/9),.8+.15*num(s),12000/(1+d/25),null,.1); }, stop() { a.stop(.8); } };
    },
    drill() {
      const m=loop("drill"), b=loop("drillBite");
      return { set(k,jam) { k=num(k); m.set(dB(jam ? -34 : -30+3*k),jam ? .55 : 1.12-.2*k); b.set(jam ? 0 : dB(-28)*k,1.05-.15*k); }, stop() { m.stop(.2); b.stop(.2); } };
    },
    alarmBell() { const a=loop("bell",{gain:dB(-25)}); to.space?.(a.out,"small",.3); return { stop() { a.stop(.15); } }; },
    hospitalAlarm() { const a=loop("code",{gain:dB(-27),cutoff:3200}); to.space?.(a.out,"large",.35); return { stop() { a.stop(.2); } }; },
    securityAlarm() { const a=loop("klaxon",{gain:dB(-23),cutoff:5200}); to.space?.(a.out,"large",.3); return { stop() { a.stop(.15); } }; },
    bankAlarm() {
      const a=loop("bell",{gain:dB(-24)}), b=loop("klaxon",{gain:dB(-32),pitch:1.12,cutoff:4200}); let was=1;
      to.space?.(a.out,"large",.3);
      return { set(v) { v=num(v); if(Math.abs(v-was)<.01) return; was=v; a.set(dB(-24)*v,null,1600+9000*v,null,.15); b.set(dB(-32)*v,null,1000+3200*v,null,.15); },
        stop() { a.stop(.25); b.stop(.25); } };
    },
    skyBed() { const a=loop("wind",{gain:dB(-24),pitch:.7,cutoff:1400}); return { stop() { a.stop(.6); } }; }
  };
  // air moving past for exactly this long: up to its peak, then gone
  function sweep(length,peak,level,from,till) {
    const t=ctx.currentTime, end=t+length, top=t+length*peak, a=loop("wind",{pan:from,pitch:1.4,cutoff:500,life:length+.05});
    a.gain.setValueAtTime(0,t); a.gain.linearRampToValueAtTime(dB(level)*loops.wind[2],top); a.gain.linearRampToValueAtTime(0,end);
    a.tone.setValueAtTime(400,t); a.tone.exponentialRampToValueAtTime(5200,top); a.tone.exponentialRampToValueAtTime(350,end);
    a.out.pan.linearRampToValueAtTime(till,end);
  }

  function prune(t) {
    for(let i=voices.length-1;i>=0;i--) if(voices[i].end<=t) voices.splice(i,1);
  }

  return function play(name,args) {
    // The shop uses the original dry click to signal insufficient funds.
    if(name==="dry" && !args.length) { args=["shop"]; }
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
    if(name==="loop") return loops[args[0]] ? loop(args[0],args[1]) : false;
    if(name==="ready") return offline ? Promise.resolve() : rest;
    if(machines[name]) return machines[name]();

    const [a,b,c,w]=args, p=args.at(-1);
    const pos=p && typeof p==="object" && Number.isFinite(p.x) ? p : null;
    const mode=ear.gore || globalThis.window?.LT_SET?.get("gore");
    if(mode==="confetti" && args[0]!=="shop" && ["shot","boom","impact","chop","punch","swing","pump","dry","reload","shellIn","shell"].includes(name)) return false;
    if(name==="gore" && (mode==="none"||mode==="confetti")) return true;

    // the plain ones
    const event=events[name];
    if(event) {
      const d=["explosion","rocket","blastPop","pop","party","squirt","soak","splash","tung"].includes(name) ? a : 0;
      const pan=["party","squirt","soak","splash","tung"].includes(name) ? b : 0;
      const loud=["explosion","blastPop","rocket"].includes(name), far=loud && (pos ? distance(pos) : d||0);
      const add=place({pos,dist:pos ? undefined : d||0,pan:typeof pan==="number" ? pan : 0,reach:event.reach,vary:event.vary,route:event.bus,fixed:event.fixed,
        room:loud ? .3 : name==="paChime" ? .5 : name==="pop" ? .15 : 0});
      if(!event.layers.every(([key]) => packs[sounds[key][0]])) return false;
      if(far>70) { add("blastFar",event.layers[0][1]+3,.95); if(name==="explosion") return true; }
      if(name==="cashTick") add("coin",-37,(a>=0 ? 1.1 : .8)*(1+.25*num(c>0 ? b/c : 0)*(a>=0 ? 1 : -1)),0,.1);
      else for(const [key,level,pitch,delay,length] of event.layers) add(key,level,pitch,delay,length);
      return true;
    }

    switch(name) {
      case "shot": case "boom": {
        const pump=name==="boom", d=pos ? distance(pos) : a||0, room=pos?.room||"street";
        const add=place({pos,dist:d,pan:b||0,reach:pump ? 27 : 23,vary:.025,room:{small:.34,large:.42,beach:.06,street:.2}[room]});
        // close: the gun itself. Past 60 m the crack is gone and the city's answer is what's left
        const far=clamp((d-25)/60), near=Math.sqrt(1-far*.85);
        const top=pump ? -7 : -9;
        add(pump ? "boom" : d<2.5 ? "shot" : "shotNpc",top+20*Math.log10(near),pump ? .97 : 1);
        if(far>.05) add("shotFar",top-5+20*Math.log10(Math.sqrt(far)),pump ? .74 : .98);
        if(d<2.5) add("slide",pump ? -33 : -29,1.15,.04);
        return true;
      }
      case "step": case "npcStep": {
        const v=clamp(a ?? .7,.05,1.6), npc=name==="npcStep";
        const add=place({pos,pan:npc ? 0 : c||(rand()-.5)*.16,reach:npc ? 7 : 10,vary:.065});
        const [key,trim,extra,under]=surfaces[b]||surfaces.stone;
        const level=-35+13*clamp((v-.4)/.9)+(v<.4 ? 20*Math.log10(v/.4) : 0)+trim-(npc ? 2 : 0);
        // a harder foot is also a little brighter and quicker
        add(key,level,.93+.1*v);
        if(extra) add(extra,level+under,1.1);
        if(v>1.15) add("bodyDrop",level-7,1.25,.01,.22);        // landing: the weight behind the foot
        if((v>.75||rand()<.4) && !npc) add("cloth",level-13,1.05,.05);
        if((w===true||w>.25) && !soft.has(b) && b!=="wet" && b!=="wood" && b!=="tile") add("wetStep",level-3,1.06,.012);
        return true;
      }
      case "gore": {
        const vol=20*Math.log10(clamp(b??1,.1,1.5));
        if(t<(cooldown[a]||0)) return true;
        cooldown[a]=t+({drop:.037,gib:.05,pulse:.09}[a]||.025);
        const play1=place({pos,reach:8,vary:.09}), add=(key,v,...rest2) => play1(key,v+vol,...rest2);
        switch(a) {
          case "skull": add("bone",-20,.72); add("squelch",-24,.9,.02); add("woodCrack",-27,.7); break;
          case "neck": add("bone",-23,1.05); add("woodCrack",-28,.8,.015); break;
          case "ribs": for(let i=0;i<3;i++) add("bone",-25-i*2,.9+i*.1,.06*i,.14); add("fleshHit",-24,.7); break;
          case "limb": add("bone",-22,.85); add("squelch",-28,1,.02); break;
          case "sever": add("blade",-21,.8); add("squelch",-24,.8,.05); break;
          case "crush": add("squelch",-20,.7); add("bone",-23,.65,.03); break;
          case "pulse": add("splashS",-36,1.4,0,.2); break;
          case "drop": add("drop",-40,1.05); break;
          case "gib": add("squelch",-32,1.3,0,.25); break;
          case "pool": add("wetStep",-34,.9); add("squelch",-41,1.2,.05,.2); break;
          case "exit": add("squelch",-29,1.25,0,.25); break;
          default: add("squelch",-30,1.1,0,.28); add("fleshHit",-27,.8);
        }
        return true;
      }
      case "impact": {
        const add=place({pos,dist:pos ? undefined : b||0,pan:c||0,reach:10,vary:.08,room:.08});
        switch(a) {
          case "flesh": add("fleshHit",-20,.8); add("squelch",-30,1.2,.01,.2); break;
          case "sand": case "grass": add("dirtHit",-24,1.1); break;
          case "water": add("splashS",-22,1.15); break;
          case "carpet": add("bodyDrop",-27,1.5,0,.2); break;
          case "wood": case "plank": add("woodHit",-20,1.15); add("woodCrack",-24,1.1,.01); break;
          case "glass": add("pane",-18); break;
          case "metal": add("metalHit",-19,1.12); if(rand()<.4) add("ricochet",-27,1.3,.02); break;
          default: add("stoneHit",-21,1.15); add("dirtHit",-29,1.3,.02); if(rand()<.3) add("ricochet",-30,1.45,.02);
        }
        return true;
      }
      case "shell": {
        const add=place({pos,pan:b||0,reach:6,vary:.07}), quiet=soft.has(pos?.floor), v=20*Math.log10(clamp(a||1,.1,1.5));
        add(c==="hull" ? "hull" : "brass",(quiet ? -44 : -33)+v,c==="hull" ? 1.05 : 1,0,quiet ? .1 : Infinity);
        return true;
      }
      case "swing": {
        const add=place({pos,dist:pos ? undefined : b||0,reach:8,vary:.08});
        if(a==="bat") { add("swoop",-24,.92); add("cloth",-37); }
        else { add("swish",-30,1.1); add("cloth",-36,1,.02); }
        return true;
      }
      case "punch": {
        const add=place({pos,dist:pos ? undefined : b||0,reach:10,vary:.07,room:.05});
        if(a==="car") { add("carKnock",-19,1.1,0,.4); add("fleshHit",-23,.8); }
        else if(a==="bat") { add("fleshHit",-17,.66); add("woodHit",-22,1.05); add("cloth",-34); }
        else { add("fleshHit",-18,.82); add("slap",-25,.8); add("cloth",-34,1,.01); }
        return true;
      }
      case "chop": {
        const add=place({pos,dist:pos ? undefined : b||0,reach:9,vary:.08});
        add("blade",a ? -18 : -21,a ? .85 : 1.05); add("fleshHit",a ? -20 : -24,.75);
        if(a) add("bone",-23,.9,.015);
        return true;
      }
      case "bodyFall": {
        const v=clamp(a/10,.15,1), d=pos ? distance(pos) : c||0;
        const add=place({pos,dist:d,reach:9,vary:.07});
        if(b==="water") { add("splashL",-20+8*Math.log10(v),1.1); return true; }
        add("bodyDrop",-29+12*v,.9); add("cloth",-33,.85,.04);
        const [key,trim]=surfaces[b]||surfaces.stone;
        add(key,-31+4*v+trim,.75,.07); if(v>.6) add("fleshHit",-24,.6);
        return true;
      }
      case "glass": {
        const v=20*Math.log10(clamp(a||.6,.1,1)), add=place({pos,reach:14,vary:.06,room:.08});
        add((a||.6)>.55 ? "glassBreak" : "pane",-15+v); add("glassBits",-24+v,1.05,.28);
        return true;
      }
      case "crash": {
        const v=clamp(a||.5,.03,1), add=place({pos,reach:22,vary:.06,room:.14}), k=20*Math.log10(v);
        // a scrape, a knock and a wreck are different sounds, not one sound at three levels
        add("carKnock",-14+k*.8,1.05-.25*v);
        if(v>.32) add("carCrash",-10+k,1.06-.12*v,.004,v<.6 ? .7 : Infinity);
        if(v>.6) { add("debris",-20+k,1,.18); add("glassBits",-25+k,1,.25); add("thud",-14+k,1,.002); }
        return true;
      }
      case "door": {
        const add=place({pos,reach:9,room:a==="kick"||a==="slam" ? .15 : 0});
        for(const layer of doors[a]||doors.both) add(...layer);
        return true;
      }
      case "taser": { const add=place({dist:a||0,reach:8}); add("arc",-20); add("clickDry",-28); return true; }
      case "brakeSkid": {
        const k=num(a/19), wet=num(w), add=place({dist:b||0,pan:c||0,reach:11,vary:.07});
        add("tyreStop",-21+6*k-9*wet,.95+.12*k,0,.2+.42*k);
        if(wet>.2) add("splashS",-30+4*k,.8,0,.5);
        return true;
      }
      case "horn": {
        const mass=typeof b==="number" ? b : 1500, add=place({pos,dist:pos ? undefined : a||0,reach:17,vary:.02,room:.12});
        add(mass>1900 ? "hornBig" : mass<1200 ? "hornSmall" : "hornMid",-15); return true;
      }
      case "plunge": {
        const s=clamp(a||.5,.2,1), add=place({vary:.05});
        add("splashL",-24+11*s,1.25-.45*s); if(s>.6) add("thud",-20,.8); add("bubble",-34,.9,.5); add("bubble",-36,1.1,.8); return true;
      }
      case "stroke": place({pan:(rand()-.5)*.3})("swim",-32+8*num(a||.6)); return !!packs.home;
      case "bubbles": { const add=place({vary:.12}); for(let i=0;i<(a||3);i++) add("bubble",-33,.8+rand()*.4,rand()*.6); return !!packs.home; }
      case "paper": { const add=place({dist:b||0,reach:8}); add("paper",a ? -23 : -28,a ? 1.25 : 1,0,a ? .12 : Infinity); if(a) add("slap",-28,1.2); return !!packs.home; }
      case "snap": {
        const add=place({reach:6});
        if(a==="set") add("lockTick",-26,1.15); else if(a==="open") add("lockOpen",-23); else if(a==="miss") add("lockTick",-31,.7); else add("lockTick",-28);
        return true;
      }
      case "ring": case "dial": return false;                     // tones a phone line makes: two sines are the real thing
      case "beep": { const add=place({dist:a||0,reach:30,vary:0}); add("beep",b ? -21 : -24,b ? 1.5 : 1.12,0,b ? .1 : .13); return true; }
      case "cashDone": {
        const add=place({vary:.02});
        if(a>=0) { add("coinSoft",-29); add("coin",-32,1.12,.06); add("bills",-36,1,.02); } else { add("bills",-33,.9); add("lockTick",-35,.8,.05); }
        return true;
      }
      case "thunder": {
        const v=clamp(a||.7,.25,1), near=v>.65, add=place({vary:.06,pan:(rand()-.5)*.7});
        return add(near ? "thunderNear" : "thunderFar",(near ? -14 : -21)+12*Math.log10(v),near ? 1 : .92,near ? .05 : .4);
      }
      case "clink": place({route:"under",pan:rand()*1.4-.7,vary:.08})(a||"cutlery",b ?? -42); return true;
      case "ambient": {                                            // a far-off dog, bird, gull, horn, clank or ship
        const [key,level,cut]={ bird:["bird",-41,9000], gull:["gull",-39,6500], dog:["dog",-41,2600], horn:[rand()<.5 ? "hornMid" : "hornSmall",-41,1500], clank:["clank",-42,3200], ship:["ship",-35,900] }[a];
        if(!packs.city) return false;
        const far=ctx.createBiquadFilter(), g=ctx.createStereoPanner(), side2=rand()*1.8-.9;
        far.type="lowpass"; far.frequency.value=cut; far.connect(g).connect(out("under")); g.pan.value=side2;
        to.space?.(g,"street",.35);
        const src=ctx.createBufferSource(), v=ctx.createGain(), [offset,length,gain]=take(key), speed=.94+rand()*.12;
        src.buffer=packs[sounds[key][0]]; src.playbackRate.value=speed; v.gain.value=gain*dB(level-rand()*7);
        src.connect(v).connect(far); src.start(t+.02,offset/rate,length/rate);
        return true;
      }
      case "grunt": case "rattle": {
        if(!packs.voice) return false;
        const f=!!a?.female, bad=name==="rattle", tune=clamp(a?.pitch||1,.8,1.25);
        if(1/(1+(b||0)/12)<.05) return true;
        to.duck?.(bad ? 1.6 : .5);
        const add=place({pos,dist:pos ? undefined : b||0,pan:typeof c==="number" ? c : 0,reach:11,route:"vox",vary:.045,room:.08});
        if(bad) { add(f ? "chokeF" : "chokeM",-24,tune*.94,.12); add(f ? "gaspF" : "painM",-28,tune*.86); }
        else add(f ? (rand()<.7 ? "painF" : "gaspF") : "painM",-20,tune);
        return true;
      }
      case "meow": return place({dist:a||0,reach:7,vary:.06})("meow",-27);
      case "purr": return place({dist:a||0,reach:3})("purr",-34);
      // the mind going: bowed strings, breath, steps that aren't yours
      case "violinScreech": {
        if(!packs.voice) return false;
        const k=clamp(b ?? .85,.2,1.25), add=place({pan:c||0,vary:.07,route:"horror"}), lift=20*Math.log10(k);
        const high=a!=="stalk";
        add("bow",-20+lift,high ? 1.5 : .7); add("bow",-23+lift,high ? 1.59 : .74,.03); add("creak",-28+lift,high ? 1.3 : .8,.1); add("thud",-24+lift,.7);
        return true;
      }
      case "violinChasePulse": {
        if(!packs.voice) return false;
        const k=num(a||.5), add=place({pan:b||0,vary:.03,route:"horror"});
        add("bow",-29+7*k,1.3+.6*k,0,.42-.16*k); add("bow",-31+7*k,(1.3+.6*k)*1.06,.01,.4-.16*k);
        add("bodyDrop",-30+7*k,.7,0,.2); add("bodyDrop",-33+7*k,.62,.17-.04*k,.2);
        return true;
      }
      case "heartbeat": {                                          // felt more than heard
        const add=place({route:b,fixed:true,vary:.015,cutoff:170}), v=-25+8*num(a);
        add("bodyDrop",v,.62,0,.2); add("bodyDrop",v-3,.56,.2,.2); return true;
      }
      case "horrorBreath": return place({pan:a||0,vary:.05,route:"horror"})("breath",-27+20*Math.log10(clamp(b||.75,.25,1.1)),.85);
      case "wetDrip": { const add=place({pan:a||0,vary:.1,route:"horror"}), v=20*Math.log10(clamp(b||.55,.15,1)); add("drop",-27+v,.9); return true; }
      case "psst": {
        const add=place({pan:a||0,vary:.05,route:"horror"}), v=20*Math.log10(clamp(b||.6,.1,1));
        if(!add("hush",-26+v,1.25,0,.5)) return false;
        if(c) add("hush",-28+v,1.2,1.1,.5); return true;
      }
      case "ghostStep": {
        const add=place({pos:null,dist:4,pan:b||0,vary:.05,route:"horror"}), v=20*Math.log10(clamp(a||.4,.1,1));
        add("stone",-22+v,.86); add("cloth",-36+v,.9,.05); return true;
      }
      case "dreadSwell": return place({vary:.04,route:"horror"})("swell",-28+8*num(a||.5),.7);
      case "hallucinationSting": {
        if(!packs.voice) return false;
        const add=place({pan:b||0,vary:.06,route:"horror"}), v=20*Math.log10(clamp(a||.6,.25,1));
        add("knifeAir",-28+v,.7); add("bow",-24+v,1.8,.12,.5); add("bow",-26+v,1.9,.13,.5); return true;
      }
      case "mental": {
        if(!packs.voice) return false;
        const sev=clamp(b||0,0,4), add=place({route:"ui",vary:.015});
        if(a>0) { add("bowl",-29,1.5); add("bowl",-33,2.25,.09); return true; }
        add("thud",-25+1.5*sev,.8); add("bow",-30+2*sev,.5+.12*sev); add("bow",-32+2*sev,(.5+.12*sev)*1.06,.02);
        if(sev>=3) { add("breath",-32,.8,.2); add("creak",-32,.7); if(sev>=4) to.duck?.(1.6); }
        return true;
      }
      // moving between people, and the menus' air
      case "switchHop": { const add=place({vary:.02}), v=a&&b===2 ? -3 : 0; add("shutter",-18+v,.85); add("thud",-15+v,.85); return true; }
      case "switchLand": { const add=place({vary:.02}); add("shutter",-17,.8); add("thud",-13,.75); sweep(1,.2,-27,.2,-.2); return true; }
      case "switchRise": sweep(Math.max(.1,a||.6),.92,-22,0,0); return true;
      case "glideWhoosh": sweep(a||1,.5,-20,-.7,.7); return true;
      case "wheel": place({route:"ui",fixed:true,vary:.02})("cloth",a ? -35 : -38,a ? 1.2 : .95); place({route:"ui",fixed:true})("click",a ? -36 : -34,a ? 1 : .8,.03); return true;
      case "tick": return play("ui.move",[]);
      case "whoosh": place({route:"ui",fixed:true,vary:.03,pan:c||0})("swoop",-31,.62); return true;
      case "sample": {
        const o=b||{}, base=home[a], vol=o.vol==null ? .8 : o.vol;
        if(base===undefined) return false;
        const level=base+20*Math.log10(Math.max(.02,vol)/.5);
        if(a==="tap"||a==="brush") {
          const h=loop(a,{gain:dB(level)/(1+(o.dist||0)/4),pitch:o.rate||1,cutoff:9000,life:o.loop ? 0 : 3.6});
          to.space?.(h.out,"small",.25); return h;
        }
        if(!packs.home) return false;
        const seen=voices.at(-1);
        place({dist:o.dist||0,reach:4,pan:o.pan||0,vary:.03,room:o.room==null ? .22 : o.room,where:"small"})(a,level,o.rate||1);
        const mine=voices.at(-1);
        return { stop(f=.08) { if(mine!==seen) mine?.src.stop(ctx.currentTime+f); } };
      }
    }
    return false;
  };
}
