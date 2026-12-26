/* High's sky, sea and the environment that everything shiny reflects. Same
   palette keys as Low (sky.js), so the city's hours look the same in both. */
export const SKY_HD = `
uniform sampler2D uWindField;
uniform vec3 uTop,uHigh,uMid,uLow,uHor,uSun;uniform vec3 uSunDir;uniform float uTime,uCloudCov,uFlash,uFastSky;
float cloudAt(vec2 q){
  float n=.56*texture2D(uWindField,q*.071).b+.27*texture2D(uWindField,q*.193+.37).b+.12*texture2D(uWindField,q*.53+.11).b+.05*texture2D(uWindField,q*1.37).b;
  return n;
}
vec3 skyAir(vec3 d){
  float h=max(d.y,0.);
  vec3 c=mix(uHor,uLow,smoothstep(0.,.07,h));
  c=mix(c,uMid,smoothstep(.03,.24,h)); c=mix(c,uHigh,smoothstep(.16,.55,h)); c=mix(c,uTop,smoothstep(.42,1.,h));
  float s=max(dot(d,uSunDir),0.), sunVis=1.-uCloudCov*.8;
  c+=uSun*(pow(s,5.)*.14+pow(s,28.)*.32+pow(s,220.)*.9)*sunVis;
  return c;
}
vec3 skyCol(vec3 d,bool clouds){
  float e=d.y; vec3 c=skyAir(d);
  float s=max(dot(d,uSunDir),0.), sunVis=1.-uCloudCov*.8;
  if(clouds&&e>.004){
    vec2 q=d.xz/(e+.1)*1.35+vec2(uTime*.0035,uTime*.0016);
    float n=cloudAt(q), thr=mix(.565,.3,uCloudCov), m=smoothstep(thr,thr+mix(.13,.24,uCloudCov),n);
    vec2 to=normalize(uSunDir.xz+1e-4)*.34; float thick=max(0.,cloudAt(q+to)-thr)*5.+max(0.,cloudAt(q+to*2.3)-thr)*3.;
    float lit=exp(-thick*1.25), core=smoothstep(thr,thr+.3,n);
    vec3 shade=mix(uMid,uHigh,.35)*.62+uHor*.12, sunC=uSun*1.35*mix(.2,1.,smoothstep(.03,.2,dot(uHor,vec3(.33))))+uHor*.18;
    vec3 cc=mix(shade,sunC,lit*(.3+.7*sunVis)); cc+=uSun*pow(s,9.)*(1.-core)*1.5*sunVis;
    cc=mix(cc,mix(uHor,uMid,.5)*.6,uCloudCov*.55*core);
    m*=smoothstep(.004,.12,e); cc=mix(cc,skyAir(d),(1.-smoothstep(.0,.26,e))*.72);
    // thin high cirrus over the top
    float ci=texture2D(uWindField,vec2(q.x*.055+q.y*.022,q.y*.21)).b; c=mix(c,c+uSun*.2+.03,smoothstep(.5,.85,ci)*.4*sunVis*smoothstep(.1,.4,e));
    c=mix(c,cc,m*mix(.93,.98,uCloudCov));
    sunVis*=1.-m;
  }
  // a rain sky has no holes in it: one low grey sheet, a little torn, lighter at the horizon
  float sheet=smoothstep(.7,.92,uCloudCov); if(sheet>0.){ float w=clouds&&e>.004?cloudAt(d.xz/(max(e,0.)+.16)*.9+vec2(uTime*.006,uTime*.003)):.5; float g=dot(mix(uMid,uHor,.55),vec3(.3,.55,.15));
    c=mix(c,g*vec3(.84,.94,1.05)*mix(.5,1.12,smoothstep(.3,.68,w))*mix(1.12,.74,smoothstep(0.,.7,e)),sheet*.94); sunVis*=1.-sheet; }
  c=mix(c,uSun*18.,smoothstep(.99990,.999965,s)*sunVis);
  c+=vec3(.75,.85,1.)*uFlash*.85;
  return c;
}`;

/* What a car door or a shop window sees: sky without the sun's disc (the sun
   light already makes that highlight), a town along the horizon inland, the
   open Gulf to the south, and lit ground below. */
export const ENV_FRAG = `
varying vec3 vD;
float eh(float n){return fract(sin(n*127.1)*43758.5453);}
void main(){
  vec3 d=normalize(vD); float s=max(dot(d,uSunDir),0.);
  vec3 c=min(skyCol(normalize(vec3(d.x,max(d.y,.004),d.z)),true),vec3(3.2));
  float az=atan(d.z,d.x), day=clamp(dot(uSun,vec3(.33)),0.,1.);
  float inland=1.-smoothstep(.15,.75,d.z/max(length(d.xz),.001));
  float block=az*9., id=floor(block), h=(.05+.3*pow(eh(id),2.2))*inland, f=fract(block);
  float wall=smoothstep(.012,-.012,d.y-h)*step(-.02,d.y);
  vec3 face=mix(uHor,uMid,.4)*(.22+.35*eh(id+7.))+uSun*.16*max(0.,dot(normalize(vec3(-d.x,0.,-d.z)),uSunDir));
  float rows=step(.45,fract(d.y*46.))*step(.35,fract(f*7.)); face*=.72+.28*rows;
  c=mix(c,face,wall*.9);
  vec3 ground=mix(vec3(.11,.105,.1),vec3(.2,.19,.165),1.-inland)*(uSun*max(uSunDir.y,.1)*1.3+uMid*.5);
  c=mix(c,ground,smoothstep(.0,-.05,d.y));
  gl_FragColor=vec4(c,1.);
}`;

export const SEA_HD = `
uniform vec3 uDeep,uFogC;uniform float uFogD,uSwellMul;varying vec3 vW;
vec2 wave(vec2 p,float dist){
  float t=uTime; vec2 a=texture2D(uWindField,p*vec2(.021,.043)+vec2(.004,.019)*t).rg-.5, b=texture2D(uWindField,p.yx*.097-vec2(.021,.013)*t).gr-.5,
    c=texture2D(uWindField,p*.29+vec2(-.03,.06)*t).rg-.5, d=texture2D(uWindField,p.yx*.83+vec2(.09,.04)*t).gr-.5;
  return a*1.1+b*.8*(1.-smoothstep(160.,600.,dist))+c*.55*(1.-smoothstep(50.,180.,dist))+d*.32*(1.-smoothstep(14.,60.,dist));
}
void main(){
  if(land(vW.xz))discard;
  vec3 V=normalize(cameraPosition-vW);float dist=length(cameraPosition-vW);
  float depth=vW.z>promenade(vW.x)?vW.y-beachY(vW.xz):9.;
  float wind=(.34+.3*uCloudCov)*mix(.7,1.2,clamp(uSwellMul-.5,0.,1.));
  vec2 sl=wave(vW.xz,dist)*wind;
  vec3 N=normalize(vec3(sl.x,1.,sl.y));
  float nv=max(dot(N,V),.02), F=.02+.98*pow(1.-nv,5.);
  vec3 R=reflect(-V,N); R.y=abs(R.y)+.015; R=normalize(R);
  vec3 sky=skyAir(R)*.92;
  float light=clamp(dot(uSun,vec3(.33))*max(uSunDir.y,.05)*1.15+uMid.g*.6,.012,1.3);
  // turquoise over the sand shelf, falling away to deep Gulf blue
  vec3 clear=mix(vec3(.46,.4,.27),vec3(.05,.36,.36),smoothstep(.02,1.,depth)); clear=mix(clear,vec3(.012,.15,.2),smoothstep(.8,3.4,depth)); clear=mix(clear,uDeep*.65,smoothstep(3.,9.,depth));
  float crest=clamp(sl.x*.6+sl.y*1.2,-1.,1.); clear+=vec3(.0,.07,.06)*max(0.,crest)*smoothstep(.4,2.,depth);
  vec3 col=mix(clear*light,sky,F);
  // glitter: the sun broken up over the whole chop
  vec3 H=normalize(V+uSunDir); float nh=max(dot(N,H),0.); float gl=pow(nh,900.)*42.+pow(nh,160.)*2.6;
  col+=uSun*gl*F*7.*(1.-uCloudCov*.9)*smoothstep(-.02,.1,uSunDir.y+.05);
  float lace=texture2D(uWindField,vW.xz*.23+uTime*.02).b, fine=texture2D(uWindField,vW.xz*.9-uTime*.03).b;
  float set=.5+.5*sin(vW.z*.42-uTime*.75+sin(vW.x*.05)*1.6+lace*2.4);
  float surf=(1.-smoothstep(.05,1.15,depth))*smoothstep(.62,.98,set)+.5*(1.-smoothstep(.02,.1,depth));
  float foam=clamp(surf*1.2-(1.-lace)*.75,0.,1.)*smoothstep(.3,.62,fine+.18*surf);
  foam+=smoothstep(.69,.78,lace*.6+fine*.4)*.5*smoothstep(1.3,2.1,uSwellMul);
  col=mix(col,vec3(.86,.9,.9)*light*.95,clamp(foam,0.,.92));
  float a=max(smoothstep(.0,.42,depth),foam*.9)*smoothstep(0.,.05,depth);
  float f=1.-exp(-uFogD*uFogD*dist*dist);col=mix(col,mix(uFogC,uHor,.4),f*.94);
  gl_FragColor=vec4(col,a);
}`;

/* The thin sheet of each wave running up the sand and draining back: a ragged lip of foam, clear water behind it, torn lace
   left on the way out. It fades into the sea instead of ending where its strip of mesh does. */
export const SWASH_HD = `uniform sampler2D uWindField;uniform float uTime;uniform vec3 uFogC,uLow,uHor;uniform float uFogD;varying vec3 vW;
void main(){
  if(vW.z<promenade(vW.x)+4.)discard;
  vec2 q=vW.xz; float big=texture2D(uWindField,q*.045+.3).b,lace=texture2D(uWindField,q*.29+uTime*.02).b,fine=texture2D(uWindField,q*1.13-uTime*.015).b,grain=texture2D(uWindField,q*3.7).b;
  float h=beachY(q)+.05*(big-.5)+.028*(lace-.5)+.012*(fine-.5);
  float ph=uTime/7.+.35*sin(q.x*.013+.5)+.2*sin(q.x*.041+2.)+.12*(big-.5),set=floor(ph),p=fract(ph);
  float run=p<.3?1.-pow(1.-p/.3,2.):1.-smoothstep(0.,1.,(p-.3)/.7),amp=.11+.05*sin(q.x*.027+set*2.1)+.03*sin(set*5.3);
  float L=SEA_Y-.01+run*amp,d=L-h,deep=SEA_Y-beachY(q);
  if(d<0.)discard;
  float lip=(1.-smoothstep(.004,p<.3?.03:.014,d))*(p<.3?1.:.55*(1.-smoothstep(.75,1.,p)));
  float web=smoothstep(.5,.62,lace*.55+fine*.45)*smoothstep(.35,.6,grain+.25)*(1.-smoothstep(.015,.12,d))*(p<.3?.9:.75*(1.-smoothstep(.45,.95,p)));
  float foam=clamp(max(lip*smoothstep(.2,.5,fine+.2),web),0.,1.);
  vec3 V=normalize(cameraPosition-vW); float F=.03+.97*pow(1.-max(V.y,0.),5.);
  vec3 lit=mix(uLow,uHor,.5); vec3 col=mix(mix(vec3(.2,.24,.2)*lit*1.3,uHor,F*.8),vec3(.92,.93,.9)*mix(uHor,vec3(1.),.35),foam);
  float a=mix(.16+.5*F,.9,foam)*smoothstep(0.,.006,d)*(1.-smoothstep(.02,.16,deep));
  float dist=length(cameraPosition-vW),f=1.-exp(-uFogD*uFogD*dist*dist);col=mix(col,uFogC,f*.85);
  a*=1.-smoothstep(18.,46.,cameraPosition.y); if(a<.012)discard;
  gl_FragColor=vec4(col,a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
