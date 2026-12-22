/* The phone around the screen: its thickness, rounded metal edge, curved glass, glare and fingerprints.
   How much of that is worked out live follows Graphics quality:

     0 Very Low   the body is painted once: edge, keys, one soft glare. A frame copies two pictures.
     1 Low        the same, plus fingerprints and a brighter lip on the glass. Also what a Chromebook gets.
     2 High       a small shaded slab: it turns a little as you look around, the glare slides over the glass and
                  the prints show where the light catches them.
     3 Ultra      twice the pixels, ridges you can see in the prints, smears that soften the picture under them,
                  a skyline in the reflection, the screen's light in the curved edge.

   Sizes are in the screen's units (phoneui.js): the body is 135 x 284 x 15. */
import { W, H, R } from "./phoneui.js?v=dev";
export const BW = 135, BH = 284, PAD = 24, CW = BW + PAD * 2, CH = BH + PAD * 2;   // the picture has room round the body for its turn and shadow
const make = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };

/* ---------- fingerprints ----------
   red: grease. green: the ridges in it. blue: dust. Same hand every time. */
const hash = (x, y) => { let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
const noise = (x, y) => { const a = Math.floor(x), b = Math.floor(y), u = x - a, v = y - b, s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v); return (hash(a, b) * (1 - s) + hash(a + 1, b) * s) * (1 - t) + (hash(a, b + 1) * (1 - s) + hash(a + 1, b + 1) * s) * t; };
// x, y from the middle of the glass, turn, half width, strength, how far the loop leans
const PRINTS = [[31, 63, -0.42, 15, 1, 0.5], [18, 96, -0.3, 14, 0.62, 0.2], [39, 18, -0.55, 14, 0.7, 0.7], [-35, -66, 0.35, 12.5, 0.5, -0.4], [30, -104, -0.2, 12, 0.42, 0.3], [-44, 70, 0.7, 12, 0.34, -0.6]];
export function marks(k, fine) {
  const w = Math.round(BW * k), h = Math.round(BH * k), d = new Uint8ClampedArray(w * h * 4), pitch = 2.15;
  for (let i = 3; i < d.length; i += 4) d[i] = 255;
  PRINTS.forEach(([cx, cy, a, rx, s, lean], n) => {
    const ry = rx * 1.34, c = Math.cos(a), sn = Math.sin(a), X = (cx + BW / 2) * k, Y = (cy + BH / 2) * k, m = ry * 1.15 * k;
    for (let y = Math.max(0, Y - m | 0); y < Math.min(h, Y + m); y++) for (let x = Math.max(0, X - m | 0); x < Math.min(w, X + m); x++) {
      const px = (x - X) / k, py = (y - Y) / k, u = px * c + py * sn, v = -px * sn + py * c, q = (u / rx) ** 2 + (v / ry) ** 2; if (q >= 1.15) continue;
      const body = Math.max(0, Math.min(1, (1.15 - q) * 2.4)), patch = 0.45 + 0.75 * noise(u * 0.16 + n * 9, v * 0.16), i = (y * w + x) * 4;
      // a loop: arches over a core that sits a little low, bent by the lean
      const f = Math.hypot(u * 1.12 + lean * v * 0.35, (v - 3) * 0.86 + u * u * 0.018) / pitch + noise(u * 0.22 + n * 5, v * 0.22) * 0.9;
      const ridge = 0.5 + 0.5 * Math.sin(f * Math.PI * 2), pores = fine ? 0.7 + 0.5 * noise(u * 1.9, v * 1.9 + n) : 1;
      d[i] = Math.max(d[i], 255 * s * body * patch * 0.62); d[i + 1] = Math.max(d[i + 1], 255 * s * body * Math.min(1, patch * pores) * ridge);
    }
  });
  // a thumb dragged up the middle, and across: long streaks that thin out
  for (const [x0, y0, x1, y1, wd, s] of [[20, 88, 6, -52, 11, 0.5], [-40, 22, 34, 8, 8, 0.32]]) {
    const L = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / L, uy = (y1 - y0) / L, m = wd + 12;
    const xa = (Math.min(x0, x1) - m + BW / 2) * k, xb = (Math.max(x0, x1) + m + BW / 2) * k, ya = (Math.min(y0, y1) - m + BH / 2) * k, yb = (Math.max(y0, y1) + m + BH / 2) * k;
    for (let y = Math.max(0, ya | 0); y < Math.min(h, yb); y++) for (let x = Math.max(0, xa | 0); x < Math.min(w, xb); x++) {
      const px = x / k - BW / 2 - x0, py = y / k - BH / 2 - y0, t = (px * ux + py * uy) / L; if (t < 0 || t > 1) continue;
      const o = px * uy - py * ux + Math.sin(t * 2.6) * 6, e = Math.max(0, 1 - (o / wd) ** 2); if (!e) continue;
      const v = 255 * s * e * Math.min(1, t * 6) * (1 - t) * (0.25 + 0.95 * noise(o * 1.1 + 40, t * 5)), i = (y * w + x) * 4;
      d[i] = Math.max(d[i], v);
    }
  }
  if (fine) for (let n = 0; n < 90; n++) { const x = hash(n, 3) * w | 0, y = hash(n, 7) * h | 0, v = 90 + 150 * hash(n, 11); for (const o of hash(n, 5) > 0.7 ? [0, 4] : [0]) d[(y * w + x) * 4 + 2 + o] = v; }
  return { w, h, data: d };
}

/* ---------- Very Low and Low: painted once ---------- */
const DX = 3.9, DY = 1.7;   // how far the back of the phone shows past the front
class Painted {
  constructor(level) { this.level = level; this.el = make(1, 1); this.g = this.el.getContext("2d"); this.live = false; }
  size(k) {
    const { g, el, level } = this; el.width = Math.round(CW * k); el.height = Math.round(CH * k); this.k = k;
    const rr = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };
    const begin = () => { const c = make(el.width, el.height), q = c.getContext("2d"); q.scale(k, k); q.translate(PAD, PAD); return [c, q]; };
    const [body, b] = begin(); this.body = body;
    b.shadowColor = "rgba(8,6,16,.5)"; b.shadowBlur = 13 * k; b.shadowOffsetX = 2 * k; b.shadowOffsetY = 7 * k; rr(b, 0, 0, BW, BH, 21); b.fillStyle = "#000"; b.fill(); b.shadowColor = "transparent";
    const metal = (x0, x1, st) => { const f = b.createLinearGradient(x0, 0, x1, 0); st.forEach(([o, c]) => f.addColorStop(o, c)); return f; };
    for (const [y, h] of [[60, 14], [84, 25], [114, 25]]) { rr(b, -DX - 1.5, y, 5, h, 1.3); b.fillStyle = "#8d929b"; b.fill(); rr(b, -DX - 0.8, y + 0.7, 4, h - 0.7, 1); b.fillStyle = "#4c5058"; b.fill(); }
    // the thickness, back to front: dark at the back, a bright line where the side turns to the light
    const N = Math.max(6, Math.round(DX * k)), tone = [[0, 58], [0.18, 96], [0.42, 150], [0.6, 122], [0.82, 92], [1, 186]];
    for (let n = 0; n <= N; n++) {
      const t = n / N; let j = 1; while (tone[j][0] < t) j++; const [a, p] = tone[j - 1], [c, q] = tone[j], v = p + (q - p) * (t - a) / (c - a || 1);
      rr(b, -DX * (1 - t), DY * (1 - t), BW, BH, 21); b.fillStyle = `rgb(${v * 0.96 | 0},${v * 0.98 | 0},${v * 1.03 | 0})`; b.fill();
    }
    // the front rim, then the glass sunk a hair inside it
    rr(b, 0, 0, BW, BH, 21); b.fillStyle = metal(0, BW, [[0, "#c9ced6"], [0.12, "#7a7f88"], [0.8, "#565a62"], [1, "#9aa0a9"]]); b.fill();
    rr(b, 1, 1, BW - 2, BH - 2, 20); b.fillStyle = "#060608"; b.fill();
    const [over, v] = begin(); this.over = over; v.save(); rr(v, 1, 1, BW - 2, BH - 2, 20); v.clip();
    if (level) {
      const m = marks(k, false), c = make(m.w, m.h), q = c.getContext("2d"), im = q.createImageData(m.w, m.h);
      for (let i = 0; i < im.data.length; i += 4) { im.data[i] = 214; im.data[i + 1] = 224; im.data[i + 2] = 236; im.data[i + 3] = m.data[i] * 0.06 + m.data[i + 1] * 0.08; }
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
    vec3 mk=texture(uMark,vec2(p.x/${BW}.+.5,.5-p.y/${BH}.)).rgb; if(!flat_)mk*=.4;
#if ULTRA
    vec3 pic=textureLod(uUI,g,mk.r*2.1).rgb;
#else
    vec3 pic=texture(uUI,g).rgb;
#endif
    c=mix(vec3(.0035,.0035,.0045),lin(pic)*uLit,in_);
    // glare: the reflection itself, and a broad window of light that slides as you look around
    vec3 e=grey(env(r,0.),.45); float F=.05+.95*f;
    float a=uYaw+vn.x*2.2+dot(p.xy,vec2(.62,.78))/142.*.62, w=fract(a/1.55+.36), win=smoothstep(0.,.012,w)*drop(.1,.46,w)+.5*smoothstep(.53,.542,w)*drop(.598,.61,w);
    float lum=dot(lin(textureLod(uUI,g,4.).rgb),vec3(.3,.6,.1))*in_, room=1./(1.+lum*9.); vec3 light=grey(mix(uHor,uTop,.3),.3);
    vec3 gl=e*F*.8+light*win*uGlare*(flat_?${ultra ? "1.2" : ".85"}:.6);
    // grease: scatters the light that lands on it, and takes the edge off what's lit behind it
    float grease=mk.r*${ultra ? ".45+mk.g*1.25" : ".62+mk.g*.4"}; float catch_=${ultra ? ".17" : ".10"}+win*uGlare*${ultra ? "1.5" : "1.05"}+pow(max(dot(r,uSunDir),0.),6.)*.10;
    c=c*(1.-grease*.13)+gl*(1.-grease*.45)*room+(light*.9+uSun*.05+.03)*grease*catch_/(1.+lum*3.5);
#if ULTRA
    c+=light*mk.b*(.10+win*uGlare*1.4)/(1.+lum*3.5);
    c+=light*uGlare*.55*exp(-pow((w-.80)*70.,2.))*room;   // a second, thin line of light if(!flat_){vec2 s2=clamp(p.xy,vec2(-${W / 2 - 3},-${H / 2 - 3}.),vec2(${W / 2 - 3},${H / 2 - 3}.))/vec2(${W}.,${H}.)+.5; c+=lin(textureLod(uUI,vec2(s2.x,1.-s2.y),4.5).rgb)*uLit*.16;}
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
  constructor(level) {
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
    tex(1, true); const m = marks(level > 2 ? 4 : 2.6, level > 2); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, m.w, m.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(m.data.buffer)); gl.generateMipmap(gl.TEXTURE_2D);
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

export function makeBody(level) {
  if (level > 1) try { return new Shaded(level); } catch (e) { console.warn("Offshore: the phone falls back to its painted body", e); }
  return new Painted(Math.min(1, level));
}
