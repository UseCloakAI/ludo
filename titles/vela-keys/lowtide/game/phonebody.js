/* The phone around the screen: its thickness, rounded metal edge, curved glass, glare and fingerprints.
   How much of that is worked out live follows Graphics quality:

     0 Very Low   the body is painted once: edge, keys, one soft glare. A frame copies two pictures.
     1 Low        the same, plus fingerprints that never move and a brighter lip on the glass. Also what a Chromebook gets.
     2 High       a small shaded slab: it turns a little as you look around, the glare slides over the glass and
                  the prints, next to nothing straight on, come up where the light catches them.
     3 Ultra      twice the pixels, ridges that glint one after another as the angle changes,
                  a skyline in the reflection.

   Sizes are in the screen's units (phoneui.js): the body is 135 x 284 x 15. */
import { W, H, R } from "./phoneui.js?v=dev";
export const BW = 135, BH = 284, PAD = 24, CW = BW + PAD * 2, CH = BH + PAD * 2;   // the picture has room round the body for its turn and shadow
const make = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };

/* ---------- fingerprints ----------
   A real texture (media/phone/CREDITS.md), white on black, the shape of the glass. Fetched the first time a body
   that shows prints is made; until it lands, or if it never does, the glass is clean. */
let prints = null;
function withPrints(f) {
  if (!prints) { prints = new Image(); prints.addEventListener("load", () => { prints.ok = true; }); prints.src = new URL("../media/phone/prints.jpg?v=dev", import.meta.url).href; }
  if (prints.ok) f(prints); else prints.addEventListener("load", () => f(prints), { once: true });
}

/* ---------- Very Low and Low: painted once ---------- */
const DX = 2.6, DY = 1.1;   // how far the back of the phone shows past the front, on the right and below
class Painted {
  constructor(level, ready) {
    this.level = level; this.el = make(1, 1); this.g = this.el.getContext("2d"); this.live = false;
    if (level) withPrints((im) => { this.prints = im; if (this.k) this.size(this.k); ready(); });
  }
  size(k) {
    const { g, el, level } = this; el.width = Math.round(CW * k); el.height = Math.round(CH * k); this.k = k;
    const rr = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };
    const begin = () => { const c = make(el.width, el.height), q = c.getContext("2d"); q.scale(k, k); q.translate(PAD, PAD); return [c, q]; };
    const [body, b] = begin(); this.body = body;
    b.shadowColor = "rgba(8,6,16,.5)"; b.shadowBlur = 13 * k; b.shadowOffsetX = 2 * k; b.shadowOffsetY = 7 * k; rr(b, 0, 0, BW, BH, 21); b.fillStyle = "#000"; b.fill(); b.shadowColor = "transparent";
    const metal = (x0, x1, st) => { const f = b.createLinearGradient(x0, 0, x1, 0); st.forEach(([o, c]) => f.addColorStop(o, c)); return f; };
    { const y = 85, h = 35; rr(b, BW + DX - 3.5, y, 5, h, 1.3); b.fillStyle = "#8d929b"; b.fill(); rr(b, BW + DX - 3.2, y + 0.7, 4, h - 0.7, 1); b.fillStyle = "#4c5058"; b.fill(); }
    // the thickness, back to front: dark at the back, a bright line where the side turns to the light
    const N = Math.max(6, Math.round(DX * k)), tone = [[0, 58], [0.18, 96], [0.42, 150], [0.6, 122], [0.82, 92], [1, 186]];
    for (let n = 0; n <= N; n++) {
      const t = n / N; let j = 1; while (tone[j][0] < t) j++; const [a, p] = tone[j - 1], [c, q] = tone[j], v = p + (q - p) * (t - a) / (c - a || 1);
      rr(b, DX * (1 - t), DY * (1 - t), BW, BH, 21); b.fillStyle = `rgb(${v * 0.96 | 0},${v * 0.98 | 0},${v * 1.03 | 0})`; b.fill();
    }
    // the front rim, then the glass sunk a hair inside it
    rr(b, 0, 0, BW, BH, 21); b.fillStyle = metal(0, BW, [[0, "#9aa0a9"], [0.2, "#565a62"], [0.88, "#7a7f88"], [1, "#c9ced6"]]); b.fill();
    rr(b, 1, 1, BW - 2, BH - 2, 20); b.fillStyle = "#060608"; b.fill();
    const [over, v] = begin(); this.over = over; v.save(); rr(v, 1, 1, BW - 2, BH - 2, 20); v.clip();
    if (this.prints) {
      const c = make(BW * k, BH * k), q = c.getContext("2d"); q.drawImage(this.prints, 0, 0, c.width, c.height);
      const im = q.getImageData(0, 0, c.width, c.height), d = im.data; for (let i = 0; i < d.length; i += 4) { d[i + 3] = d[i] * 0.15; d[i] = 214; d[i + 1] = 224; d[i + 2] = 236; }
      q.putImageData(im, 0, 0); v.drawImage(c, 0, 0, BW, BH);
    }
    const f = v.createLinearGradient(0, 0, 150, 178), s = level ? 1 : 0.6;
    for (const [o, a] of [[0, 0.17], [0.3, 0.11], [0.44, 0.075], [0.4405, 0], [0.62, 0], [0.6205, 0.03], [0.7, 0.022], [0.7005, 0]]) f.addColorStop(o, `rgba(236,243,255,${a * s})`);
    v.fillStyle = f; v.fillRect(0, 0, BW, BH);
    // the curved lip of the glass catches the light at the top left and lets it go at the bottom right
    const e = v.createLinearGradient(0, 0, BW, BH); for (const [o, a] of [[0, 0.75], [0.3, 0.28], [0.62, 0.06], [1, 0.34]]) e.addColorStop(o, `rgba(240,246,255,${a * (level ? 1 : 0.6)})`);
    v.strokeStyle = e; v.lineWidth = level ? 1.5 : 1.1; rr(v, 1.6, 1.6, BW - 3.2, BH - 3.2, 19.4); v.stroke();
    if (level) { v.strokeStyle = "rgba(240,246,255,.08)"; v.lineWidth = 1.6; rr(v, 3.1, 3.1, BW - 6.2, BH - 6.2, 18); v.stroke(); }
    v.restore();
  }
  draw(ui) {
    const { g, el, k } = this; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, el.width, el.height); g.drawImage(this.body, 0, 0);
    g.save(); g.setTransform(k, 0, 0, k, (PAD + 4) * k, (PAD + 4) * k); g.beginPath(); g.roundRect(0, 0, W, H, R); g.clip(); g.drawImage(ui, 0, 0, W, H); g.restore();
    g.drawImage(this.over, 0, 0);
  }
  free() {}
}

/* ---------- High and Ultra: one quad, the slab found by ray ---------- */
const VS = "#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}";
const FS = (ultra) => `#version 300 es
precision highp float; precision highp sampler2D;
#define ULTRA ${ultra ? 1 : 0}
uniform vec2 uRes; uniform float uPx; uniform mat3 uR,uCam; uniform sampler2D uUI,uMark;
uniform vec3 uTop,uHor,uGround,uSun,uSunDir; uniform float uGlare,uYaw,uLit;
out vec4 o;
const float D=640.;
float rbox(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
float slab(vec3 p,vec2 b,float r,float h,float e){vec2 d=vec2(rbox(p.xy,b,r)+e,abs(p.z)-h+e);return length(max(d,0.))+min(max(d.x,d.y),0.)-e;}
float key(vec3 p,float x,float y,float h){vec3 q=abs(p-vec3(x,y,-1.4))-vec3(1.9,h,2.3)+.9;return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-.9;}
// the metal frame, the glass on the front with its rounded edge (that's the 2.5D glass), the keys
vec3 parts(vec3 p){
  float m=slab(p-vec3(0.,0.,-1.3),vec2(67.5,142.),21.,6.2,2.5), g=slab(p-vec3(0.,0.,4.4),vec2(66.7,141.2),20.2,3.1,3.);
  float k=min(min(key(p,-67.7,75.,7.),key(p,-67.7,46.,12.)),min(key(p,-67.7,16.,12.),key(p,67.7,40.,18.)));
  return vec3(m,g,k);}
float map(vec3 p){vec3 d=parts(p);return min(d.x,min(d.y,d.z));}
float drop(float a,float b,float x);
float h1(float n){return fract(sin(n*91.7)*4731.3);}
vec3 env(vec3 d,float soft){
  float y=d.y; vec3 sky=mix(uHor,uTop,smoothstep(0.,.75,y)), c=mix(uGround,sky,smoothstep(-.05-soft,.05+soft,y));
#if ULTRA
  float a=atan(d.x,d.z)*5.5, i=floor(a), top=.07+.2*h1(i)*h1(i+7.); float in_=drop(top-.01-soft*.6,top+.01+soft*.6,y)*smoothstep(-.06-soft,.02,y);
  c=mix(c,uHor*.22+uGround*.3,in_*(1.-soft)*.8);
#endif
  float s=max(dot(d,uSunDir),0.); return c+uSun*(pow(s,mix(420.,14.,min(1.,soft*2.)))*mix(7.,.9,min(1.,soft*2.))+pow(s,22.)*.28);}
float drop(float a,float b,float x){return 1.-smoothstep(a,b,x);}   // 1 below a, 0 past b
vec3 grey(vec3 c,float k){return mix(vec3(dot(c,vec3(.3,.59,.11))),c,k);}
vec3 lin(vec3 c){return c*c*(c*.305+.682)+c*.0125;}
void main(){
  vec2 uv=(gl_FragCoord.xy-uRes*.5)/uPx; vec3 ro=vec3(0.,0.,D)*uR, rd=normalize(vec3(uv,-D))*uR;   // into the phone's own space
  float t=D-120., d=0., near=1e3, tn=t; bool hit=false;
  // most of the picture is flat glass: meet the plane first
  float tf=(7.5-ro.z)/rd.z; vec3 p=ro+rd*tf;
  if(rbox(p.xy,vec2(66.7,141.2),20.2)<-3.05){t=tf;hit=true;}
  else for(int i=0;i<80;i++){p=ro+rd*t;d=map(p);if(d<near){near=d;tn=t;}if(d<.03){hit=true;break;}t+=d;if(t>D+130.)break;}
  float cover=hit?1.:clamp(1.-near*uPx,0.,1.);
  float sh=rbox(uv-vec2(2.5,-7.),vec2(66.,140.),24.); vec4 under=vec4(0.,0.,0.,.4*exp(-max(sh,0.)/8.5)*drop(12.,23.,max(abs(uv.x)-67.5,abs(uv.y)-142.)));
  if(cover<=0.){o=under;return;}
  if(!hit)p=ro+rd*tn;
  vec3 q=parts(p),n; bool flat_=hit&&p.z>7.45&&rbox(p.xy,vec2(66.7,141.2),20.2)<-3.;
  if(flat_)n=vec3(0.,0.,1.);else{vec2 e=vec2(.22,-.22);n=normalize(e.xyy*map(p+e.xyy)+e.yyx*map(p+e.yyx)+e.yxy*map(p+e.yxy)+e.xxx*map(p+e.xxx));}
  vec3 vn=uR*n, vd=normalize(vec3(uv,-D)), r=uCam*reflect(vd,vn); float f=pow(1.-max(dot(-vd,vn),0.),5.); vec3 c;
  if(q.y<=min(q.x,q.z)+.01){
    // glass. The picture sits just under it, so it shifts a touch as the phone turns
    vec2 s=p.xy+rd.xy/abs(rd.z)*1.3, g=s/vec2(${W}.,${H}.)+.5; g.y=1.-g.y; float in_=clamp(.5-rbox(s,vec2(${W / 2},${H / 2}.),${R}.)*uPx,0.,1.);
    vec2 mp=vec2(p.x/${BW}.+.5,.5-p.y/${BH}.); vec3 pic=texture(uUI,g).rgb;
    c=mix(vec3(.0035,.0035,.0045),lin(pic)*uLit,in_);
    // glare: the reflection itself, and a broad window of light that slides as you look around
    vec3 e=grey(env(r,0.),.45); float F=.05+.95*f;
    float a=uYaw+vn.x*2.2+dot(p.xy,vec2(.62,.78))/142.*.62, w=fract(a/1.55+.36), win=smoothstep(0.,.012,w)*drop(.1,.46,w)+.5*smoothstep(.53,.542,w)*drop(.598,.61,w);
    float lum=dot(lin(textureLod(uUI,g,4.).rgb),vec3(.3,.6,.1))*in_, room=1./(1.+lum*9.); vec3 light=grey(mix(uHor,uTop,.3),.3);
    vec3 gl=e*F*.8+light*win*uGlare*(flat_?${ultra ? "1.2" : ".85"}:.6);
    // grease: next to nothing straight on. It shows where the light catches it, and that place slides as the phone or the camera turns
    float grease=texture(uMark,mp${ultra ? "" : ",.7"}).r, sheen=pow(.5+.5*cos((a-.35)*4.2),4.);
#if ULTRA
    vec2 way=vec2(cos(a*3.),sin(a*3.))*vec2(.006,.0029); grease*=clamp(1.+(texture(uMark,mp+way).r-texture(uMark,mp-way).r)*3.,.3,2.);   // ridges facing the light glint, the rest go quiet
#endif
    if(!flat_)grease*=.4; float catch_=.03+sheen*(${ultra ? ".34" : ".24"}+uGlare*.6)+win*uGlare*.8+pow(max(dot(r,uSunDir),0.),6.)*.10;
    c=c*(1.-grease*(.035+sheen*.22))+gl*(1.-grease*.3)*room+(light*.9+uSun*.05+.03)*grease*catch_/(1.+lum*3.5);
#if ULTRA
    c+=light*uGlare*.55*exp(-pow((w-.80)*70.,2.))*room;   // a second, thin line of light
#endif
    if(!flat_)c+=env(r,.12)*(.10+.5*f);   // the rounded edge gathers the sky into a line
    c*=1.-.7*drop(0.,.6,abs(q.x-q.y)*step(p.z,5.4)+step(5.4,p.z));
    // the camera: a dark lens with one point of light in it
    float l=length(p.xy-vec2(0.,126.8)); if(l<6.){c=mix(c,vec3(.004,.005,.009)+e*.05,drop(4.6,5.1,l)); c+=vec3(.03,.05,.11)*drop(0.,1.,abs(l-2.5));c+=light*.5*drop(.2,1.1,length(p.xy-vec2(-1.3,128.4)));}
  }else{
    // brushed metal
    bool k=q.z<q.x; vec3 base=k?vec3(.50,.51,.54):vec3(.46,.47,.50); float br=h1(floor((p.z+20.)*5.)+floor(p.y*.12)*3.)*.10;
    c=base*(grey(env(r,.34),.4)*(.95+br)+grey(env(uCam*vn,.5),.4)*.4)+grey(env(r,.1),.5)*f*.3;
    c+=grey(uHor,.3)*${ultra ? ".5" : ".34"}*(1.-abs(n.z*2.-1.))*step(.05,n.z)*step(3.,p.z+2.);   // the turned edge toward the glass
    if(!k&&abs(abs(p.y)-103.)<1.2&&abs(p.x)>50.)c*=.55;                     // the antenna lines
    c*=k?1.:1.-.6*drop(.1,1.3,q.z); c*=1.-.75*drop(.05,.8,q.y);  // where a key or the glass meets it
  }
  c=pow(max(c,0.)/(1.+max(c-.8,0.)*.35),vec3(1./2.2)); c=min(c,1.);
  o=vec4(c*cover,cover)+under*(1.-cover);
}`;
class Shaded {
  constructor(level, ready) {
    this.level = level; this.live = true; this.el = make(1, 1); this.lost = false;
    this.el.addEventListener("webglcontextlost", (e) => { e.preventDefault(); this.lost = true; });
    const gl = this.gl = this.el.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("no WebGL2 for the phone");
    const P = this.P = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS(level > 2)]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(P, h); this.log = (this.log || "") + (gl.getShaderInfoLog(h) || ""); }
    gl.linkProgram(P); if (!gl.getProgramParameter(P, gl.LINK_STATUS)) throw new Error("phone shader: " + (this.log || gl.getProgramInfoLog(P)));
    gl.useProgram(P); this.u = {}; for (const n of ["uRes", "uPx", "uR", "uCam", "uUI", "uMark", "uTop", "uHor", "uGround", "uSun", "uSunDir", "uGlare", "uYaw", "uLit"]) this.u[n] = gl.getUniformLocation(P, n);
    gl.bindVertexArray(gl.createVertexArray());
    const tex = (unit, mip) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); for (const [a, b] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, a, b); return t; };
    tex(1, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    withPrints((im) => { if (this.lost) return; gl.activeTexture(gl.TEXTURE1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im); gl.generateMipmap(gl.TEXTURE_2D); gl.activeTexture(gl.TEXTURE0); ready(); });
    tex(0, true); gl.uniform1i(this.u.uUI, 0); gl.uniform1i(this.u.uMark, 1);
  }
  size(k) { const s = this.level > 2 ? 2 : 1.4; this.el.width = Math.round(CW * k * s); this.el.height = Math.round(CH * k * s); this.k = this.el.width / CW; }
  // look: { rx, ry, rz: the phone's turn; yaw, pitch: where the camera looks; top, hor, ground, sun: colours; sunDir; glare; lit }
  draw(ui, fresh, look) {
    const { gl, u } = this; if (this.lost) return;
    if (fresh) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, ui); gl.generateMipmap(gl.TEXTURE_2D); }
    gl.viewport(0, 0, this.el.width, this.el.height); gl.uniform2f(u.uRes, this.el.width, this.el.height); gl.uniform1f(u.uPx, this.k);
    const cx = Math.cos(look.rx), sx = Math.sin(look.rx), cy = Math.cos(look.ry), sy = Math.sin(look.ry), cz = Math.cos(look.rz), sz = Math.sin(look.rz);
    // columns of Rx * Ry * Rz
    gl.uniformMatrix3fv(u.uR, false, [cy * cz, cx * sz + sx * sy * cz, sx * sz - cx * sy * cz, -cy * sz, cx * cz - sx * sy * sz, sx * cz + cx * sy * sz, sy, -sx * cy, cx * cy]);
    const c = Math.cos(look.yaw), s = Math.sin(look.yaw), a = Math.cos(look.pitch), b = Math.sin(look.pitch);   // the camera looks along -z, turned by yaw, tipped down by pitch
    gl.uniformMatrix3fv(u.uCam, false, [c, 0, -s, -s * b, a, -c * b, s * a, b, c * a]);
    for (const n of ["Top", "Hor", "Ground", "Sun", "SunDir"]) { const v = look[n[0].toLowerCase() + n.slice(1)]; gl.uniform3f(u["u" + n], v[0], v[1], v[2]); }
    gl.uniform1f(u.uGlare, look.glare); gl.uniform1f(u.uYaw, look.yaw + look.pitch * 0.5); gl.uniform1f(u.uLit, look.lit);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  free() { const x = this.gl && this.gl.getExtension("WEBGL_lose_context"); if (x) x.loseContext(); }
}

// ready: called when the prints land on a body that was already drawn
export function makeBody(level, ready = () => {}) {
  if (level > 1) try { return new Shaded(level, ready); } catch (e) { console.warn("Offshore: the phone falls back to its painted body", e); }
  return new Painted(Math.min(1, level), ready);
}
