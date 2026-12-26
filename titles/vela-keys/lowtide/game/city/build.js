/* The building kit emits world-space surfaces by material. Paint facade masks
   at the base bay pitch before adding high-resolution trim and glazing. */
import { WindowSkyline, skylineGLSL } from "./skyline.js?v=dev";
import { BRANDS, brandForSign, paintSign } from "./brands.js?v=dev";
import * as THREE from "three";
import { GFX } from "../gfx/mode.js?v=dev";
import { breeze } from "./garden.js?v=dev";
import { cityMaterial, setRooms, waterMaterial, glassPane } from "../gfx/city.js?v=dev";
import { glaze, timber, daylight, probe } from "./surfaces.js?v=dev";

/* ---------- textures ---------- */
export function canvas(w, h, draw) { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h); return c; }
export function ptex(c, rep = true) {
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
/* Front doors, eight to a sheet (DOORS in order, 4 across). Drawn once at this size for High and Low alike. */
export const DOORS = ["shop", "bronze", "panel", "club", "hotel", "steel", "house", "cafe"];
function doorAtlas() {
  const W = 256, H = 512, draw = (lit) => canvas(W * 4, H * 2, (g) => {
    g.fillStyle = "#000"; g.fillRect(0, 0, W * 4, H * 2);
    DOORS.forEach((k, i) => {
      g.save(); g.translate(i % 4 * W, (i >> 2) * H); g.beginPath(); g.rect(0, 0, W, H); g.clip(); const R = (c, x, y, w, h) => { g.fillStyle = c; g.fillRect(x, y, w, h); }, fade = (x, y, w, h, a, b, side) => { const q = side ? g.createLinearGradient(x, y, x + w, y) : g.createLinearGradient(x, y, x, y + h); q.addColorStop(0, a); q.addColorStop(1, b); g.fillStyle = q; g.fillRect(x, y, w, h); };
      // glass: what's behind it, dim, with the sky's streak across; at night only this glows
      const glass = (x, y, w, h, warm = "#6a5232") => { if (lit) { fade(x, y, w, h, warm, "#2a2016"); return; } fade(x, y, w, h, "#33434a", "#141a1d"); g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.fillStyle = "rgba(190,215,225,.16)"; g.beginPath(); g.moveTo(x, y + h * .55); g.lineTo(x + w * .75, y); g.lineTo(x + w, y); g.lineTo(x + w, y + h * .08); g.lineTo(x, y + h * .8); g.fill(); R("rgba(0,0,0,.35)", x, y, w, 7); R("rgba(0,0,0,.3)", x, y, 5, h); g.restore(); };
      const panel = (x, y, w, h, c) => { R(c, x, y, w, h); R("rgba(0,0,0,.4)", x, y, w, 5); R("rgba(0,0,0,.28)", x, y, 5, h); R("rgba(255,255,255,.2)", x, y + h - 4, w, 4); R("rgba(255,255,255,.12)", x + w - 4, y, 4, h); }, plate = (t, x, y, w, h, bg, ink) => { R(bg, x, y, w, h); g.fillStyle = ink; g.textAlign = "center"; g.textBaseline = "middle"; g.font = `bold ${h * .55 | 0}px Arial, sans-serif`; g.fillText(t, x + w / 2, y + h / 2 + 1, w - 8); };
      const wear = () => { fade(0, H - 90, W, 90, "rgba(30,24,16,0)", "rgba(30,24,16,.5)"); for (let n = 0; n < 34; n++) { const a = n * 97 % W, b = H - 12 - n * 53 % 120; R("rgba(20,16,12,.18)", a, b, 8 + n % 5 * 7, 2); } }, rod = (x, y, w, h) => { fade(x, y, w, h, "#e4e6e6", "#6a6f72", w < h); };
      if (k === "shop" || k === "bronze") { const al = k === "shop"; if (!lit) R(al ? "#a9adae" : "#3a2f26", 0, 0, W, H); glass(24, 26, W - 48, H - 116); if (!lit) { R(al ? "#8d9293" : "#2b221b", 24, 268, W - 48, 20); rod(30, 262, W - 60, 13); R(al ? "#7f8485" : "#54422f", 0, H - 74, W, 74); plate("PUSH", W - 92, 290, 56, 22, "#d8d5cc", "#2a2a2a"); if (al) { plate("OPEN", 52, 88, 112, 48, "#b3261e", "#fff6e6"); plate("NO SHIRT NO SHOES NO SERVICE", 40, 208, 110, 20, "#ece8db", "#333"); for (const [x, c] of [[44, "#2a5ea8"], [78, "#d8a020"], [112, "#c23a2a"]]) R(c, x, 300, 28, 18); } } }
      else if (k === "cafe") { if (!lit) R("#2e6b62", 0, 0, W, H); glass(34, 34, W - 68, 288, "#8a6232"); if (!lit) { R("#2e6b62", 34, 170, W - 68, 12); R("#2e6b62", W / 2 - 6, 34, 12, 288); panel(34, 350, W - 68, 120, "#28605a"); rod(W - 30, 250, 11, 90); plate("COME IN", 74, 104, 108, 40, "#f1e6c8", "#7a2c20"); } }
      else if (k === "panel") { if (!lit) R("#7c2f28", 0, 0, W, H); glass(44, 40, W - 88, 120); if (!lit) { for (const y of [186, 336]) { panel(36, y, 84, 128, "#6d2822"); panel(136, y, 84, 128, "#6d2822"); } R("#c79a45", 206, 262, 20, 52); g.fillStyle = "#e6c068"; g.beginPath(); g.arc(216, 290, 13, 0, 7); g.fill(); R("#b98f40", 96, 322, 64, 11); } }
      else if (k === "club") { if (!lit) { R("#17131b", 0, 0, W, H); for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) { const X = 12 + x * 58, Y = 14 + y * 60; const q = g.createRadialGradient(X + 24, Y + 20, 4, X + 29, Y + 30, 42); q.addColorStop(0, "#4a2540"); q.addColorStop(1, "#1c1019"); g.fillStyle = q; g.fillRect(X, Y, 56, 58); g.fillStyle = "#c39a4a"; g.beginPath(); g.arc(X, Y, 4, 0, 7); g.fill(); } rod(W - 40, 180, 14, 170); } R(lit ? "#8a1f58" : "#241a20", 92, 92, 72, 22); }
      else if (k === "hotel") { if (!lit) R("#8d7140", 0, 0, W, H); for (const x of [14, 134]) glass(x, 22, 108, 396, "#a07a40"); if (!lit) { R("#6b5530", 122, 0, 12, H); for (const x of [14, 134]) { R("#b8985c", x, 236, 108, 7); fade(x, 430, 108, 66, "#c4a25e", "#7a6236"); } rod(104, 200, 11, 120); rod(141, 200, 11, 120); g.strokeStyle = "rgba(226,196,130,.75)"; g.lineWidth = 3; for (const x of [68, 188]) for (let r = 0; r < 4; r++) { g.beginPath(); g.arc(x, 140, 14 + r * 11, Math.PI, 0); g.stroke(); } } }
      else if (k === "steel") { if (!lit) { fade(0, 0, W, H, "#6f7a80", "#59636a"); R("rgba(0,0,0,.3)", 10, 10, W - 20, 4); for (const y of [70, 250, 430]) R("#454c51", 0, y, 12, 40); R("#3c4246", 176, 236, 56, 76); rod(182, 266, 44, 12); plate("DELIVERIES", 58, 112, 140, 34, "#d6cfb8", "#40392c"); } else R("#241c10", 96, 40, 64, 40); }
      else { if (!lit) R("#dcd6c6", 0, 0, W, H); g.save(); glass(52, 36, W - 104, 88, "#9a7440"); g.restore(); if (!lit) { for (const x of [100, 146]) R("#dcd6c6", x, 36, 8, 88); for (const y of [152, 330]) { panel(34, y, 86, 148, "#cfc8b6"); panel(136, y, 86, 148, "#cfc8b6"); } g.fillStyle = "#b08a42"; g.beginPath(); g.arc(222, 286, 14, 0, 7); g.fill(); R("#8f6f34", 214, 244, 16, 16); } }
      if (!lit) { wear(); g.strokeStyle = "rgba(0,0,0,.55)"; g.lineWidth = 5; g.strokeRect(2, 2, W - 4, H - 4); } g.restore();
    });
  });
  return { map: ptex(draw(false), false), emissiveMap: ptex(draw(true), false) };
}
export function speckle(g, w, h, n, a, R) { for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${R() < .5 ? "0,0,0" : "255,255,255"},${a * R()})`; g.fillRect((R() * w) | 0, (R() * h) | 0, 1, 1); } }

// grime & water-stain streaks under windows/sills (Florida coastal humidity & salt rot)
function streaks(g, W, H, R, n = 14) {
  for (let i = 0; i < n; i++) {
    const x = (R() * W) | 0, y = (R() * (H - 8)) | 0, len = 6 + ((R() * 18) | 0);
    g.fillStyle = `rgba(22,26,20,${0.08 + R() * 0.14})`;
    g.fillRect(x, y, 1 + (R() < 0.35 ? 1 : 0), len);
  }
}

// 8 distinct weathered facade tiles: 4 bays x 4 floors on 64 x 96 px
function facadeTile(R, kind) {
  const W = 64, H = 96, lit = [], wins = [];
  const col = canvas(W, H, (g) => {
    const bg = {
      office: "#6b7888", office_dark: "#3b4552", brick: "#9e948c",
      tenement: "#b6aba0", concrete_wall: "#9c9890", club_neon: "#221e28",
      deco: "#dcd4c6", stucco: "#d8d1c4"
    }[kind] || "#d8d1c4";
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    // Masonry is drawn after enlarging the wall in glaze().
    if (kind === "concrete_wall") {
      for (let y = 0; y < H; y += 12) { g.fillStyle = "rgba(0,0,0,.18)"; g.fillRect(0, y, W, 1); }
      for (let x = 0; x < W; x += 16) { g.fillStyle = "rgba(0,0,0,.12)"; g.fillRect(x, 0, 1, H); }
    } else if (kind === "club_neon") {
      // dark ribbed stucco + horizontal neon accent strips
      for (let x = 0; x < W; x += 4) { g.fillStyle = "rgba(255,255,255,.04)"; g.fillRect(x, 0, 1, H); }
      for (let y = 22; y < H; y += 24) {
        g.fillStyle = (y % 48 === 22) ? "#e8388a" : "#38d8e8";
        g.fillRect(0, y, W, 2);
        lit.push([0, y, W, 2]);
      }
    }
    speckle(g, W, H, 320, 0.14, R);
    streaks(g, W, H, R, kind === "office" || kind === "office_dark" ? 8 : 18);

    for (let f = 0; f < 4; f++) for (let b = 0; b < 4; b++) {
      const x = b * 16, y = f * 24;
      if (kind === "office" || kind === "office_dark") {
        const pal = kind === "office_dark" ? ["#1c2734", "#222e3c", "#18222d"] : ["#2a3f56", "#314864", "#24364c"];
        g.fillStyle = pal[(R() * 3) | 0]; g.fillRect(x + 1, y + 2, 14, 19);
        g.fillStyle = "rgba(255,255,255,.12)"; g.fillRect(x + 1, y + 2, 14, 2);
        g.fillStyle = kind === "office_dark" ? "#262c34" : "#444d5a"; g.fillRect(x, y + 21, 16, 3);
        if (R() < 0.34) lit.push([x + 1, y + 2, 14, 19]);
        wins.push([x + 1, y + 4, 14, 17]);
      } else if (kind === "deco") {
        g.fillStyle = "#202a34"; g.fillRect(x + 4, y + 7, 8, 13);
        g.fillStyle = "rgba(0,0,0,.32)"; g.fillRect(x + 1, y + 4, 14, 2);
        g.fillStyle = "rgba(255,255,255,.10)"; g.fillRect(x + 4, y + 7, 8, 1);
        g.fillStyle = "rgba(30,28,20,.22)"; g.fillRect(x + 4, y + 20, 8, 3); // damp under sill
        if (R() < 0.32) lit.push([x + 4, y + 7, 8, 13]);
        wins.push([x + 4, y + 8, 8, 12]);
      } else if (kind === "concrete_wall") {
        // brutalist recessed horizontal strip windows (hospital / precinct / parking)
        g.fillStyle = "#5c5a54"; g.fillRect(x + 1, y + 6, 14, 11);
        g.fillStyle = "#1d2630"; g.fillRect(x + 2, y + 7, 12, 9);
        g.fillStyle = "#7a766e"; g.fillRect(x + 1, y + 17, 14, 2);
        if (R() < 0.42) lit.push([x + 2, y + 7, 12, 9]);
        wins.push([x + 2, y + 7, 12, 9]);
      } else if (kind === "club_neon") {
        // blacked-out club upper windows with occasional pink/cyan glow
        g.fillStyle = "#121018"; g.fillRect(x + 3, y + 5, 10, 13);
        if (R() < 0.3) lit.push([x + 3, y + 5, 10, 13]);
        wins.push([x + 3, y + 5, 10, 13]);
      } else {
        // stucco / brick / tenement: weathered frames, occasional AC unit or boarded window
        const boarded = kind === "tenement" && R() < 0.14;
        g.fillStyle = "#e4dfd4"; g.fillRect(x + 3, y + 6, 10, 14);
        g.fillStyle = boarded ? "#5a4632" : "#222933"; g.fillRect(x + 4, y + 7, 8, 12);
        if (boarded) {
          g.fillStyle = "#3e2e1e"; g.fillRect(x + 4, y + 10, 8, 2); g.fillRect(x + 4, y + 15, 8, 2);
        } else {
          g.fillStyle = "rgba(255,255,255,.12)"; g.fillRect(x + 4, y + 7, 8, 1);
          const blind = R() < 0.16;
          if (blind) { g.fillStyle = ["#7a3528", "#2d5244", "#b08a3e"][(R() * 3) | 0]; g.fillRect(x + 4, y + 7, 8, 4); }
          wins.push([x + 4, y + (blind ? 11 : 8), 8, blind ? 8 : 11]);
          if (R() < 0.28) lit.push([x + 4, y + 7, 8, 12]);
        }
        g.fillStyle = "#7a7368"; g.fillRect(x + 3, y + 20, 10, 2);
        if (kind === "tenement" && R() < 0.22) { g.fillStyle = "#8a8d90"; g.fillRect(x + 4, y + 15, 6, 5); g.fillStyle = "#2b2e32"; g.fillRect(x + 5, y + 16, 4, 3); }
      }
    }
  });
  const glow = canvas(W, H, (g) => {
    g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
    for (const [x, y, w, h] of lit) {
      if (kind === "club_neon") g.fillStyle = R() < 0.5 ? "#ff3b9a" : "#3be8ff";
      else if (kind === "concrete_wall") g.fillStyle = R() < 0.7 ? "#d6e8f0" : "#f2d8a8";
      else g.fillStyle = R() < 0.76 ? `hsl(${28 + R() * 16},82%,${44 + R() * 14}%)` : `hsl(198,52%,${56 + R() * 12}%)`;
      g.fillRect(x, y, w, h);
      if (h > 4) { g.fillStyle = "rgba(0,0,0,.45)"; g.fillRect(x, y + ((h * (0.3 + R() * 0.45)) | 0), w, 1); }
    }
  });
  return { map: ptex(col), emissiveMap: ptex(glow, true, false), win: winMask(W, H, wins), cells: [4, 4], room: [4, 3.5, 4.5] };
}

function winMask(W, H, rects) { return ptex(canvas(W, H, (g) => { g.fillStyle = "#000"; g.fillRect(0, 0, W, H); g.fillStyle = "#fff"; for (const [x, y, w, h] of rects) g.fillRect(x, y, w, h); }), true, false); }

const ROOM_GLSL = `
  float ih(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5453);}
  vec3 interiorRoom(vec2 uv, vec3 wp, vec3 wn, float litIn, float id){
    vec2 f=fract(uv*uCells);
    vec3 N=normalize(wn), U=vec3(0.,1.,0.), T=normalize(cross(U,N));
    vec3 V=normalize(wp-cameraPosition);
    vec3 r=vec3(dot(V,T)/uRoom.x, dot(V,U)/uRoom.y, max(dot(V,-N),1e-3)/uRoom.z);
    vec3 p=vec3(f,0.);
    float tx=(step(0.,r.x)-p.x)/(abs(r.x)<1e-4?1e-4:r.x), ty=(step(0.,r.y)-p.y)/(abs(r.y)<1e-4?1e-4:r.y), tz=1./r.z;
    float t=min(min(tx,ty),tz); vec3 h=p+r*t;
    vec3 wallC=mix(vec3(.32,.26,.20),vec3(.58,.52,.42),ih(vec2(id,1.)));
    wallC*=mix(vec3(1.),vec3(.60,.74,.88),step(.62,ih(vec2(id,2.))));
    vec3 col;
    if(t==tz&&uCells.y<1.5){
      col=vec3(.42,.40,.37);
      float row=fract(h.y*4.);
      vec3 stock=vec3(ih(vec2(floor(h.x*9.),floor(h.y*4.)+id)),ih(vec2(floor(h.x*9.)+3.,floor(h.y*4.))),ih(vec2(floor(h.x*9.)+7.,id)));
      col=mix(col,stock*.85+.1,step(.25,row)*step(h.y,.85)*step(.08,h.y));
    } else if(t==tz){
      col=wallC;
      float fx=.25+.5*ih(vec2(id,3.)), kind=ih(vec2(id,6.));
      float base=step(abs(h.x-fx),kind<.5?.24:.12)*step(h.y,kind<.5?.3:.62);
      col=mix(col,vec3(.16,.12,.1)+.12*ih(vec2(id,9.)),base*.9);
      float pic=step(abs(h.x-(1.-fx)),.1)*step(abs(h.y-.62),.08);
      col=mix(col,vec3(.68,.58,.38)*ih(vec2(id,5.)),pic);
    } else if(t==tx) col=wallC*.8;
    else col=h.y<.5?mix(vec3(.22,.15,.1),vec3(.18,.20,.24),step(.5,ih(vec2(id,4.)))):vec3(.55,.53,.50);
    float lit=litIn;
    vec3 L=mix(vec3(.04,.05,.09),vec3(1.02,.80,.56),lit);
    col*=L*(1.15-.6*clamp(h.z,0.,1.));
    if(lit>.5&&t!=tx&&h.y>.99) col+=vec3(.52,.42,.28)*(1.-smoothstep(0.,.3,length(h.xz-vec2(.5,.5))));
    return mix(col,vec3(.22,.28,.34),.16);
  }`;

export const ROOMS = { value: null };
export const ROOMS_ON = { value: 1e6 };
// "full" raymarches the shop interiors. "simple" keeps the cheap room box only:
// the shop march is large enough that compiling it on a Chromebook wedges the GPU.
let ROOM_DETAIL = "full";
export function setRoomDetail(mode) { ROOM_DETAIL = mode === "simple" || mode === "off" ? mode : "full"; }

const SHOP_GLSL = `
  uniform highp sampler2D uRooms;
  vec4 rd4(int x,int r){return texelFetch(uRooms,ivec2(x,r),0);}
  float boxT(vec3 ro,vec3 rd,vec3 a,vec3 b){vec3 i=1./rd;vec3 t0=(a-ro)*i,t1=(b-ro)*i;vec3 lo=min(t0,t1),hi=max(t0,t1);float tn=max(max(lo.x,lo.y),lo.z),tf=min(min(hi.x,hi.y),hi.z);return tf>max(tn,0.)?tn:1e9;}
  float furn(float k,float w,float d,vec3 ro,vec3 rd,out vec3 col){
    float best=1e9,t; col=vec3(0.);
    #define BX(a,b,c) t=boxT(ro,rd,a,b); if(t<best){best=t;col=c;}
    float dx=w*.5;
    if(k==1.||k==14.||k==13.||k==17.||k==18.||k==22.){
      float span=min(4.4, max(2., min(w-1., w*.55)));
      float x0=max(.4, min(dx-span*.5, w-.4-span));
      float zc0=d-2.27;
      BX(vec3(x0,0.,zc0), vec3(x0+span,1.05,d-1.55), k==18.?vec3(.22,.24,.28):vec3(.32,.22,.16))
      float zLim=zc0-1.55, a0=dx-1.15, a1=dx+1.15;
      if(k==13.||k==17.||k==18.){
        if(k==17.||k==18.) BX(vec3(x0,1.05,zc0-.04), vec3(x0+span,2.,zc0), vec3(.45,.58,.66))
        for(int i=0;i<5;i++){ float z=3.6+2.15*float(i); if(z>=zLim) break; float hw=min(1.45,w*.2); BX(vec3(max(1.15,dx-hw),0.,z), vec3(min(w-1.15,dx+hw),1.15,z+.7), k==18.?vec3(.3,.32,.34):vec3(.42,.55,.62)); }
      } else {
        float fz=min(zLim-.2,d-4.4);
        float right1=(k==1. && w-1.02>a1+.25 && fz>3.8)?w-2.05:w-.5;
        for(int i=0;i<6;i++){
          float z=3.2+2.4*float(i); if(z>=zLim) break;
          if(a0-.12-.5>1.25){ t=boxT(ro,rd,vec3(.5,0.,z-.44),vec3(a0-.12,1.65,z+.44)); if(t<best){best=t; vec3 h=ro+rd*t; col=fract(h.y*2.5)<.55?vec3(ih(floor(h.xz*3.)),ih(floor(h.xz*3.)+5.),ih(floor(h.zx*3.)+2.))*.85+.1:vec3(.45);} }
          if(right1-(a1+.12)>1.25){ t=boxT(ro,rd,vec3(a1+.12,0.,z-.44),vec3(right1,1.65,z+.44)); if(t<best){best=t; vec3 h=ro+rd*t; col=fract(h.y*2.5)<.55?vec3(ih(floor(h.xz*3.)+1.),ih(floor(h.xz*3.)+7.),ih(floor(h.zx*3.)+4.))*.85+.1:vec3(.45);} }
        }
        if(right1<w-1.) BX(vec3(w-1.02,0.,2.5), vec3(w,2.15,fz), vec3(.7,.86,.95))
        if(k==14.) BX(vec3(.05,.3,2.5), vec3(.2,2.3,max(3.2,zLim)), vec3(.25,.5,.72))
      }
    } else if(k==2.||k==15.){
      BX(vec3(.55,0.,d-2.45), vec3(w-.55,1.05,d-1.7), vec3(.72,.18,.16))
      BX(vec3(.3,0.,1.85), vec3(max(dx-1.3,1.5),.95,min(d-4.2,4.5)), vec3(.7,.16,.16))
      BX(vec3(min(dx+1.3,w-1.7),0.,1.85), vec3(w-.3,.95,min(d-4.2,4.5)), vec3(.7,.16,.16))
    } else if(k==3.||k==19.){
      BX(vec3(.7,0.,d-2.35), vec3(w-.7,1.1,d-1.6), k==19.?vec3(.45,.12,.38):vec3(.28,.16,.1))
      if(dx-1.35>2.3) BX(vec3(.65,0.,3.9), vec3(min(dx-1.35,3.15),.86,5.35), k==19.?vec3(.18,.16,.24):vec3(.18,.4,.22))
      BX(vec3(.35,0.,1.25), vec3(1.1,1.55,1.85), vec3(.75,.28,.5))
    } else if(k==4.){
      BX(vec3(.2,0.,2.55), vec3(1.,.95,d-2.5), vec3(.9,.9,.88))
      BX(vec3(w-1.,0.,2.55), vec3(w-.2,.95,d-2.5), vec3(.9,.9,.88))
      BX(vec3(.35,0.,d-2.27), vec3(min(2.45,max(1.7,w*.38)),1.05,d-1.55), vec3(.4,.28,.18))
    } else if(k==5.){
      BX(vec3(w-1.4,0.,2.8), vec3(w-.7,1.15,max(4.2,d-1.2)), vec3(.7,.18,.16))
      BX(vec3(.3,0.,2.5), vec3(max(1.5,min(2.5,dx-.3)),.95,3.35), vec3(.32,.32,.36))
    } else if(k==6.||k==20.||k==21.){
      float cw=min(5.2, max(2.2,w-2.)); float x0=max(.5,(w-cw)*.5);
      BX(vec3(x0,0.,d-2.27), vec3(min(w-.5,x0+cw),1.05,d-1.55), k==21.?vec3(.82,.86,.88):k==20.?vec3(.22,.28,.38):vec3(.36,.24,.14))
      BX(vec3(.55,0.,3.7), vec3(min(3.55,max(1.8,dx-1.2)),.95,4.55), vec3(.18,.29,.43))
    } else if(k==7.){
      float z0=max(4.1,d*.4), z1=min(d-3.6, z0+min(4., max(1.8,d*.2)));
      BX(vec3(w-2.05,0.,z0), vec3(w-1.15,1.05,z1), vec3(.16,.16,.18))
      BX(vec3(.6,0.,3.85), vec3(min(3.7,max(1.9,dx-1.3)),.95,4.7), vec3(.18,.18,.2))
    } else if(k==8.){
      float kx=min(w*.46, max(1.5,w-2.3));
      BX(vec3(.28,0.,d-.64), vec3(kx,.95,d-.12), vec3(.9,.88,.82))
      float tx0=max(kx+.3,w*.5), sz=max(3.6,d-3.6), sl=min(2.5,max(1.35,w-1.5)), sx=max(.4,min((w-sl)*.35,w-sl-.4));
      BX(vec3(tx0,0.,d-.72), vec3(min(w-.35,tx0+min(1.7,w*.34)),.55,d-.28), vec3(.22,.18,.16))
      BX(vec3(sx,0.,sz), vec3(sx+sl,.95,sz+.85), vec3(.3,.36,.48))
    } else if(k==10.){
      BX(vec3(w*.5-1.5,0.,d-2.4), vec3(w*.5+1.5,.45,d-.45), vec3(.36,.24,.16))
      BX(vec3(.4,.7,1.85), vec3(1.85,.85,2.55), vec3(.4,.28,.18))
    } else if(k==11.){
      BX(vec3(1.4,0.,1.95), vec3(2.2,1.05,3.2), vec3(.22,.12,.1))
      for(int i=0;i<8;i++){ float z=4.6+1.2*float(i); if(z>d-3.6) break; BX(vec3(1.5,0.,z), vec3(max(2.7,dx-.9),1.,z+.5), vec3(.55,.16,.16)) BX(vec3(dx+.9,0.,z), vec3(w-1.5,1.,z+.5), vec3(.55,.16,.16)) }
    } else if(k==12.){
      BX(vec3(.4,0.,d-2.45), vec3(.4+min(2.2,max(1.4,w*.4)),.6,d-.35), vec3(.9,.88,.84))
      BX(vec3(w-1.1,0.,3.75), vec3(w-.3,.8,4.85), vec3(.42,.3,.2))
    }
    return best;
  }
  vec3 kindFloor(float k,vec2 p){
    if(k==2.||k==5.||k==15.) return mod(floor(p.x)+floor(p.y),2.)<1.?vec3(.92,.9,.86):vec3(.13);
    if(k==3.||k==8.||k==10.||k==22.) return vec3(.54,.35,.21)*(fract(p.x*2.)<.08?.6:1.);
    if(k==6.||k==11.) return vec3(.48,.16,.19);
    if(k==12.||k==20.) return vec3(.18,.27,.4);
    if(k==19.) return vec3(.12,.09,.16);
    if(k==9.||k==16.||k==18.) return vec3(.44,.44,.42);
    if(k==21.) return vec3(.84,.88,.88);
    return vec3(.83,.81,.77)*(fract(p.x)<.05||fract(p.y)<.05?.85:1.);
  }
  vec3 kindWall(float k){
    if(k==2.||k==4.||k==5.||k==21.) return vec3(.86,.91,.91);
    if(k==3.||k==14.||k==22.) return vec3(.37,.24,.14);
    if(k==6.||k==8.||k==15.) return vec3(.84,.78,.66);
    if(k==9.||k==18.) return vec3(.46,.47,.48);
    if(k==19.) return vec3(.22,.10,.26);
    if(k==20.) return vec3(.64,.68,.72);
    if(k==16.) return vec3(.50,.49,.47);
    if(k==10.||k==13.) return vec3(.58,.34,.26);
    if(k==11.) return vec3(.35,.12,.14);
    return vec3(.88,.86,.81);
  }
  vec3 kindLamp(float k){ if(k==3.) return vec3(1.,.69,.44)*.62; if(k==19.) return vec3(.95,.35,.88)*.75; if(k==11.) return vec3(1.,.63,.44)*.5; if(k==9.||k==16.||k==18.) return vec3(.75); if(k==21.) return vec3(.86,.98,1.); if(k==12.||k==8.) return vec3(1.,.88,.72)*.8; if(k==6.) return vec3(1.,.9,.76); return vec3(1.,.97,.92); }
  bool shopRoom(vec3 wp,out vec3 col){
    int row=int(vBld-.5); vec4 f0=rd4(0,row),f1=rd4(1,row);
    vec2 T=f0.zw,N=vec2(T.y,-T.x),rel=wp.xz-f0.xy; float u=dot(rel,T),v=dot(rel,N);
    if(abs(v-f1.x)>.35||wp.y-f1.w>3.9||wp.y-f1.w<-0.2) return false;
    for(int i=0;i<4;i++){
      if(float(i)>=f1.z) break;
      vec4 un=rd4(2+i,row);
      if(u<un.x||u>un.y) continue;
      float w=un.y-un.x,d=f1.y,k=un.z;
      vec3 V=normalize(wp-cameraPosition);
      vec3 rd=vec3(-dot(V.xz,T),V.y,max(dot(V.xz,N),.02)); rd=normalize(rd);
      vec3 ro=vec3(un.y-u,wp.y-f1.w,.02);
      float tx=rd.x>0.?(w-ro.x)/rd.x:-ro.x/min(rd.x,-1e-4), ty=rd.y>0.?(3.3-ro.y)/rd.y:-ro.y/min(rd.y,-1e-4), tz=(d-ro.z)/rd.z;
      float t=min(min(tx,ty),tz); vec3 h=ro+rd*t;
      vec3 fc; float tf=furn(k,w,d,ro,rd,fc);
      if(tf<t){ col=fc; h=ro+rd*tf; }
      else if(t==ty&&rd.y<0.) col=kindFloor(k,h.xz);
      else if(t==ty) col=vec3(.82,.81,.78);
      else { col=kindWall(k)*(t==tx?.82:1.); if(t==tz&&(k==3.)) col=mix(col,vec3(ih(floor(h.xy*6.)),.4,.2),step(1.2,h.y)*step(h.y,2.6)*.6); if(t==tz&&k==11.) col=mix(col,vec3(1.,.97,.9),step(.8,h.y)*step(h.y,3.1)); }
      col*=kindLamp(k)*(1.05-.3*clamp(h.z/max(d,1.),0.,1.));
      col=floor(col*20.)/20.;
      col=mix(col,vec3(.24,.30,.38),.14);
      return true;
    }
    return false;
  }`;

/* High's shops: the same rooms with stock on the shelves, fitted counters, lit ceilings and people in them. */
const HD_SHOP = `
  // h: where in the room, a: size of a pixel there, m: 0 wall 1 back wall 2 floor 3 ceiling 4 furniture
  float hdBand(float x,float w,float a){ return 1.-smoothstep(w,w+a,abs(x)); }
  vec3 hdStock(vec2 p,float seed,float a){
    float row=floor(p.y/.38), fy=fract(p.y/.38)*.38; vec2 id=vec2(floor(p.x/.13),row+seed); float r=ih(id), r2=ih(id+7.3), tall=.16+.17*ih(vec2(floor(p.x/.52),row+seed*3.));
    vec3 brand=mix(vec3(.62,.12,.09),vec3(.1,.3,.42),step(.34,ih(vec2(floor(p.x/.52),row+seed)))); brand=mix(brand,vec3(.78,.62,.24),step(.62,ih(vec2(floor(p.x/.52),row+seed)))); brand=mix(brand,vec3(.72,.7,.64),step(.82,r2));
    float fx=abs(fract(p.x/.13)-.5)*.13; vec3 item=brand*(.7+.45*r)*(1.-.45*smoothstep(.03,.064,fx)); item=mix(item,vec3(.85,.83,.76),step(abs(fy-tall*.5),.035)*step(.45,r)*.7);
    vec3 c=mix(vec3(.035,.035,.04),item,step(fy,tall)*step(.07,r2)); c=mix(c,vec3(.5,.49,.46),step(.355,fy)); 
    return mix(c,vec3(.24,.19,.16),smoothstep(.02,.09,a));
  }
  vec3 hdRoom(float k,vec3 h,float w,float d,float m,vec3 c,float a,float seed){
    bool stock=k==1.||k==14.||k==13.||k==17.||k==18.||k==22., eat=k==2.||k==15.||k==5.;
    if(m<1.5){
      vec2 p=m<.5?vec2(h.z,h.y):vec2(h.x,h.y);
      if(stock && p.y>.25 && p.y<2.53) c=hdStock(p-vec2(0.,.25),seed+m*5.,a);
      else if(eat && m>.5 && p.y>1.75 && p.y<2.75){ vec2 q=vec2(fract(p.x/1.3)*1.3,p.y); float ln=step(.3,fract(q.y*9.))*step(q.x,.25+.75*ih(vec2(floor(q.y*9.),floor(p.x/1.3)+seed))); c=q.x<.05?vec3(.3,.2,.12):mix(vec3(.05,.06,.055),vec3(.8,.74,.58),ln*step(.12,q.x)*(1.-smoothstep(.03,.12,a))); }
      else {
        if(eat && p.y<1.3){ vec2 g=abs(fract(p/.15)-.5); c=mix(vec3(.72,.76,.74),vec3(.5,.52,.5),step(.46,max(g.x,g.y))*(1.-smoothstep(.01,.04,a))); }
        else if(p.y<1.) c*=.62*(1.-.3*hdBand(fract(p.x/.6)-.5,.02,a*2.));
        c*=1.-.4*hdBand(p.y-(eat?1.3:1.),.03,a);
        vec2 f=vec2(abs(fract(p.x/1.7)-.5)*1.7,abs(p.y-1.78)); float s=ih(vec2(floor(p.x/1.7),seed)); if(!eat && s>.74 && max(f.x-.42,f.y-.3)<0.) c=max(f.x-.37,f.y-.25)>0.?vec3(.08,.06,.05):mix(vec3(.2,.34,.4),vec3(.7,.42,.2),smoothstep(-.2,.2,p.y-1.78+.12*sin(p.x*5.+s*20.)));
      }
      c*=.55+.45*smoothstep(0.,.5,h.y)*smoothstep(3.35,2.7,h.y);
    } else if(m<2.5){
      if(k==2.||k==5.||k==15.) { vec2 q=abs(fract(h.xz*.5)-.5)-.25; vec2 e=clamp(q/max(a,.004)*2.,-1.,1.); c=mix(vec3(.12,.11,.11),vec3(.68,.65,.6),.5-.5*e.x*e.y*(1.-smoothstep(.15,.5,a))); }
      float edge=min(min(h.x,w-h.x),d-h.z); c*=.5+.5*smoothstep(0.,.7,edge);
    } else if(m<3.5){
      vec2 q=abs(fract(vec2(h.x/2.1,h.z/2.4))-.5); c=mix(vec3(.42,.41,.39),vec3(2.4),step(max(q.x-.3,q.y-.07),0.)*(1.-.4*coastNight)); 
    } else {
      float s=h.x+h.z; c*=.72+.5*smoothstep(.9,1.05,h.y)-.45*(1.-smoothstep(.0,.14,h.y)); if(h.y<1.) c*=1.-.35*hdBand(fract(s/.62)-.5,.018,a*2.);
    }
    return c;
  }
  // someone standing in the shop: a flat figure facing the street, shaded round. x,z feet, returns coverage
  float hdPerson(vec3 ro,vec3 rd,float x,float z,float t,float seed,out vec3 c,out float tp){
    tp=(z-ro.z)/rd.z; c=vec3(0.); if(tp>t||tp<0.) return 0.; vec3 h=ro+rd*tp; vec2 p=vec2(h.x-x,h.y/(.93+.12*ih(vec2(seed,3.)))); float ax=abs(p.x); if(ax>.36||p.y>1.8) return 0.;
    vec3 skin=mix(vec3(.62,.42,.3),vec3(.2,.115,.075),ih(vec2(seed,1.))), top=mix(vec3(.5,.13,.1),vec3(.12,.24,.38),step(.4,ih(vec2(seed,2.)))); top=mix(top,vec3(.62,.6,.54),step(.72,ih(vec2(seed,2.))));
    float head=length(vec2(p.x*1.25,p.y-1.63))-.125, body=max(ax-mix(.17,.235,smoothstep(.95,1.4,p.y))+.06*smoothstep(1.38,1.5,p.y)*step(1.38,p.y)*3.,abs(p.y-1.19)-.3), arm=max(abs(ax-.245-.02*(1.4-p.y))-.05,abs(p.y-1.14)-.3), leg=max(abs(ax-.095)-.075,abs(p.y-.46)-.46), neck=max(ax-.055,abs(p.y-1.5)-.06);
    if(min(min(min(head,body),min(arm,leg)),neck)>0.) return 0.;
    c=leg<0.?vec3(.07,.08,.12):top; if(arm<0.&&p.y<1.05) c=skin; if(head<0.||neck<0.) c=skin; if(head<0.&&(p.y>1.67||abs(p.x)>.085)) c=vec3(.05,.035,.03);
    c*=.62+.5*sqrt(max(0.,1.-pow(ax/.3,2.))); return 1.;
  }
`;
function hdShops(glsl) {
  const swap = (a, b) => { if (!glsl.includes(a)) throw new Error("shop shader changed: " + a.slice(0, 40)); glsl = glsl.replace(a, b); };
  swap("  bool shopRoom(", HD_SHOP + "  bool shopRoom(");
  swap("col*=kindLamp(k)*(1.05-.3*clamp(h.z/max(d,1.),0.,1.));", `float px=(length(wp-cameraPosition)+min(t,tf))*.0013, sd=float(row)*3.+float(i), m=tf<t?4.:t==ty?(rd.y<0.?2.:3.):t==tz?1.:0.;
      col=hdRoom(k,h,w,d,m,col,px,sd);
      { vec3 pc; float tp, near=min(t,tf);
        if(ih(vec2(sd,11.))>.25 && hdPerson(ro,rd,w*(.3+.4*ih(vec2(sd,4.))),d-1.35,near,sd,pc,tp)>0.){ col=pc; near=tp; h=ro+rd*tp; }
        if(ih(vec2(sd,12.))>.4 && hdPerson(ro,rd,w*(.16+.2*ih(vec2(sd,5.))),2.35,near,sd+40.,pc,tp)>0.){ col=pc; near=tp; h=ro+rd*tp; }
        if(ih(vec2(sd,13.))>.5 && hdPerson(ro,rd,w*(.66+.2*ih(vec2(sd,6.))),2.9,near,sd+80.,pc,tp)>0.){ col=pc; h=ro+rd*tp; } }
      col*=kindLamp(k)*(1.05-.3*clamp(h.z/max(d,1.),0.,1.));`);
  swap("col=floor(col*20.)/20.;", ""); swap("col=mix(col,vec3(.24,.30,.38),.14);", "");
  return glsl;
}

export function interiorRooms(mat, t, skyline) {
  if (ROOM_DETAIL === "off") return;
  const simple = ROOM_DETAIL === "simple";
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms,daylight,skyline.uniforms);
    sh.uniforms.uWin = { value: t.win }; sh.uniforms.uCells = { value: new THREE.Vector2(...t.cells) }; sh.uniforms.uRoom = { value: new THREE.Vector3(...t.room) }; sh.uniforms.uRoomsOn = ROOMS_ON;
    if (!simple) sh.uniforms.uRooms = ROOMS;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vIWP; varying vec3 vIWN; attribute float aBld; varying float vBld;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvIWP=(modelMatrix*vec4(transformed,1.)).xyz; vIWN=normalize(mat3(modelMatrix)*objectNormal); vBld=aBld;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform sampler2D uWin; uniform vec2 uCells; uniform vec3 uRoom; uniform float uRoomsOn; varying vec3 vIWP; varying vec3 vIWN; varying float vBld;" + probe + skylineGLSL + ROOM_GLSL + (simple ? "" : SHOP_GLSL))
      .replace("#include <opaque_fragment>", `#include <opaque_fragment>
        #ifdef USE_MAP
        float nearPane=1.-smoothstep(.65*uRoomsOn,uRoomsOn,distance(vIWP,cameraPosition));
        float mask=texture2D(uWin,vMapUv).r;
        if(mask>.02){
          vec3 wn=normalize(vIWN);
          vec3 ray=reflect(normalize(vIWP-cameraPosition),wn);
          // Use stable room and building coordinates. Nearly identical
          // interpolated normals must not produce speckle as the eye moves.
          float building=floor(vBld+.5);
          vec2 key=floor(vMapUv*uCells)+floor(wn.xz*32.+.5);
          float id=ih(key+building*vec2(1.,7.));
          float warmth=fract(id*17.3);
          float light=step(.72,id);
          vec3 pane=gl_FragColor.rgb;
          if(uCells.y>1.5) {
            vec3 lamp=mix(vec3(.48,.68,.92),vec3(1.,.62,.26),smoothstep(.1,.42,warmth));
            vec3 unlit=pane-totalEmissiveRadiance;
            pane=unlit*(.61+.45*warmth)+lamp*light*coastNight*(.24+.39*warmth);
          } else light=step(.15,texture2D(emissiveMap,vEmissiveMapUv).r);
          if(nearPane>.0) {
            vec3 room;
            ${simple ? "" : "if(vBld>.5 && shopRoom(vIWP,room)) {} else"}
            room=interiorRoom(vMapUv,vIWP,wn,light,id);
            pane=mix(pane,room*(.52+.55*coastNight),nearPane);
          }
          vec3 sheen=windowLight(ray,vIWP,wn,building,warmth);
          gl_FragColor.rgb=mix(gl_FragColor.rgb,pane*.76+sheen,mask);
        }
        #endif`);
  };
  mat.customProgramCacheKey = () => (simple ? "rooms-simple" : "rooms2");
}

// 40 horizontal sign slots (4 cols x 10 rows)
const SIGN_TEXT = [
  ["SEAGRAPE", "MOTOR INN"], ["HOTEL", "MARISOL"], ["THE", "SANDPIPER"], ["CASA", "LUNA"],
  ["HOTEL", "CORALINE"], ["THE GULF", "ARMS"], ["NITE OWL", "DINER"], ["KEYS", "LIQUOR"],
  ["LAVANDERIA", ""], ["PHARMACY", ""], ["TACOS", "EL FARO"], ["SALT & PEPPER", "DELI"],
  ["PAWN", "& LOAN"], ["CHECKS", "CASHED"], BRANDS.brinebird.lines, ["SEABREEZE", "CAFE"],
  ["LONGSHORE", "HALL"], ["ASHBY", "TIDEWATER"], ["KEYS", "FEDERAL"], ["PALM SQUARE", "THEATRE"],
  ["RUELAS BAIT", "& ICE"], ["BODEGA", ""], ["HARDWARE", ""], ["BARBER", ""],
  ["PORT SALT COMMONS", "LIVE WHERE THE CITY BEGAN"], BRANDS.sunspoke.lines, BRANDS.sawgrass.lines, ["MOTEL", "VACANCY"],
  ["BAR", "OPEN"], ["CHURCH", "OF ST. JUDE"], ["PIER 9", ""], BRANDS.moonwake.lines,
  ["MARLOWE GENERAL", "EMERGENCY"], ["VELA KEYS", "POLICE DEPT"], ["KEYS GUN", "& TACKLE"], ["CLUB", "VELVET"],
  ["SALT LINE", "CUSTOMS"], ["MARLOWE", "MARINA"], ["BRIDGE CLOSED", "DETOUR"], ["MAINLAND", "VIADUCT"]
];

function signAtlas(R) {
  const PAL = [
    ["#dfd4be", "#a62e22"], ["#182430", "#e2b242"], ["#d6ab3a", "#1e1e1e"],
    ["#265848", "#e8dec8"], ["#9e2e24", "#e8dec8"], ["#161920", "#48ced8"], ["#1b1622", "#ff4da0"]
  ];
  const W = 512, H = 320, cw = 128, ch = 32, rows = 10, glows = [];
  const col = canvas(W, H, (g) => {
    SIGN_TEXT.forEach(([a, b], k) => {
      const x = (k % 4) * cw, y = ((k / 4) | 0) * ch;
      const forceNeon = k < 7 || k === 27 || k === 28 || k === 32 || k === 33 || k === 34 || k === 35 || k === 36;
      const neon = forceNeon || R() < 0.25;
      const brand=brandForSign.get(a+" "+b);
      if (brand) {
        paintSign(g,brand,x,y);
        if (neon || brand===BRANDS.moonwake) glows.push([k,brand.ink,a,b,brand]);
        return;
      }
      let [bg, fg] = neon ? PAL[5 + (k % 2)] : PAL[k % 5];
      if (k === 32) { bg = "#e8ecee"; fg = "#c62828"; }
      else if (k === 33) { bg = "#14243e"; fg = "#72b4ff"; }
      else if (k === 34) { bg = "#201e1a"; fg = "#f09a30"; }
      else if (k === 35) { bg = "#180d22"; fg = "#ff3ea5"; }
      else if (k === 36) { bg = "#1e2022"; fg = "#e8c438"; }
      else if (k === 38) { bg = "#c87814"; fg = "#141414"; }
      g.fillStyle = bg; g.fillRect(x, y, cw, ch);
      g.fillStyle = fg; g.textAlign = "center"; g.textBaseline = "middle";
      g.font = `bold ${b ? 13 : 17}px Arial Narrow, Arial, sans-serif`;
      g.fillText(a, x + cw / 2, y + (b ? 11 : 16), cw - 8);
      if (b) { g.font = "bold 9px Arial, sans-serif"; g.fillText(b, x + cw / 2, y + 24, cw - 8); }
      g.strokeStyle = "rgba(0,0,0,.45)"; g.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
      if (neon) glows.push([k, fg, a, b]);
    });
  });
  const glow = canvas(W, H, (g) => {
    g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
    for (const [k, fg, a, b, brand] of glows) {
      const x = (k % 4) * cw, y = ((k / 4) | 0) * ch; g.fillStyle = fg; g.textAlign = "center"; g.textBaseline = "middle";
      if (brand) { paintSign(g,brand,x,y,true); continue; }
      g.font = `bold ${b ? 13 : 17}px Arial Narrow, Arial, sans-serif`; g.fillText(a, x + cw / 2, y + (b ? 11 : 16), cw - 8);
      if (b) { g.font = "bold 9px Arial, sans-serif"; g.fillText(b, x + cw / 2, y + 24, cw - 8); }
    }
  });
  const t = ptex(col, false), e = ptex(glow, false, false);
  return {
    map: t, emissiveMap: e,
    uv: (k) => { const x = (k % 4) / 4, y = 1 - (((k / 4) | 0) + 1) / rows; return [x, y, x + 0.25, y + 1 / rows]; },
    index: (name) => SIGN_TEXT.findIndex(([a, b]) => (a + " " + b).trim() === name)
  };
}

// 8 true vertical neon blade signs (1:3 aspect ratio so stacked letters NEVER stretch!)
const BLADE_TEXT = [
  ["MARISOL", "#ff5fa8", "#171422"],
  ["VELVET", "#ff30a0", "#140a1e"],
  ["THEATRE", "#ffd050", "#221414"],
  ["MOTEL", "#48dce8", "#121e24"],
  ["GUNS", "#ff8e30", "#1c1814"],
  ["BAR", "#ff5244", "#1c1212"],
  ["HOTEL", "#62e2d4", "#141d22"],
  ["LOAN", "#f0d24a", "#1a1a16"]
];
function bladeAtlas() {
  const W = 256, H = 192, cw = 32, ch = 192;
  const drawStacked = (g, glow) => {
    g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
    BLADE_TEXT.forEach(([txt, fg, bg], k) => {
      const x = k * cw;
      if (!glow) { g.fillStyle = bg; g.fillRect(x, 0, cw, ch); }
      g.strokeStyle = glow ? fg : "rgba(255,255,255,0.22)";
      g.lineWidth = 2; g.strokeRect(x + 2, 2, cw - 4, ch - 4);
      g.fillStyle = fg; g.textAlign = "center"; g.textBaseline = "middle";
      const step = Math.min(24, (ch - 18) / Math.max(1, txt.length));
      g.font = `bold ${Math.round(step * 0.88)}px Arial Narrow, Arial, sans-serif`;
      const y0 = (ch - step * (txt.length - 1)) / 2;
      for (let i = 0; i < txt.length; i++) g.fillText(txt[i], x + cw / 2, y0 + i * step);
    });
  };
  const col = canvas(W, H, (g) => drawStacked(g, false));
  const glow = canvas(W, H, (g) => drawStacked(g, true));
  return {
    map: ptex(col, false), emissiveMap: ptex(glow, false, false),
    uv: (k) => { const i = Math.max(0, Math.min(BLADE_TEXT.length - 1, k)); return [i / 8, 0, (i + 1) / 8, 1]; },
    index: (name) => Math.max(0, BLADE_TEXT.findIndex(([t]) => name.toUpperCase().includes(t)))
  };
}

export function makeKit(R) {
  const T = {};
  const tile = (key, kind) => { T[key] = facadeTile(R, kind); };
  tile("stucco", "stucco");
  tile("deco", "deco");
  tile("office", "office");
  tile("office_dark", "office_dark");
  tile("brick", "brick");
  tile("tenement", "tenement");
  tile("concrete_wall", "concrete_wall");
  tile("club_neon", "club_neon");

  // storefronts: one floor, four weathered shopfronts per 64 x 24 tile
  T.shop = {
    map: ptex(canvas(64, 24, (g) => {
      g.fillStyle = "#dad3c6"; g.fillRect(0, 0, 64, 24);
      for (let b = 0; b < 4; b++) {
        const x = b * 16;
        g.fillStyle = "#2d3846"; g.fillRect(x + 1, 6, 14, 18);
        g.fillStyle = "rgba(255,255,255,.16)"; g.fillRect(x + 1, 6, 14, 2);
        g.fillStyle = "#4d3e30"; if (b % 2) g.fillRect(x + 10, 9, 5, 15);
        g.fillStyle = "#bdb6aa"; g.fillRect(x, 4, 16, 2);
      }
      speckle(g, 64, 24, 55, 0.12, R);
    })),
    win: winMask(64, 24, [0, 1, 2, 3].map((b) => [b * 16 + 1, 8, 14, 16])),
    cells: [4, 1], room: [4, 3.6, 5.5],
    emissiveMap: ptex(canvas(64, 24, (g) => {
      g.fillStyle = "#000"; g.fillRect(0, 0, 64, 24);
      for (let b = 0; b < 4; b++) if (R() < 0.62) { g.fillStyle = `hsl(${34 + R() * 20},70%,${44 + R() * 14}%)`; g.fillRect(b * 16 + 1, 8, 14, 16); }
    }), true, false)
  };
  T.motel = {
    map: ptex(canvas(64, 24, (g) => {
      g.fillStyle = "#dcd5c6"; g.fillRect(0, 0, 64, 24);
      for (let b = 0; b < 4; b++) {
        const x = b * 16;
        g.fillStyle = "#355d76"; g.fillRect(x + 2, 6, 5, 18);
        g.fillStyle = "#222a34"; g.fillRect(x + 9, 8, 6, 7);
        g.fillStyle = "#eae4d8"; g.fillRect(x + 9, 15, 6, 1);
      }
      speckle(g, 64, 24, 55, 0.12, R);
    })),
    win: winMask(64, 24, [0, 1, 2, 3].map((b) => [b * 16 + 9, 8, 6, 7])),
    cells: [4, 1], room: [4, 3.5, 4.5],
    emissiveMap: ptex(canvas(64, 24, (g) => {
      g.fillStyle = "#000"; g.fillRect(0, 0, 64, 24);
      for (let b = 0; b < 4; b++) if (R() < 0.44) { g.fillStyle = "hsl(36,78%,52%)"; g.fillRect(b * 16 + 9, 8, 6, 7); }
    }), true, false)
  };
  T.metal = {
    map: ptex(canvas(64, 64, (g) => {
      g.fillStyle = "#c8c8c2"; g.fillRect(0, 0, 64, 64);
      for (let x = 0; x < 64; x += 4) { g.fillStyle = "rgba(0,0,0,.22)"; g.fillRect(x, 0, 1, 64); g.fillStyle = "rgba(255,255,255,.14)"; g.fillRect(x + 2, 0, 1, 64); }
      speckle(g, 64, 64, 240, 0.14, R);
      for (let k = 0; k < 10; k++) { g.fillStyle = "rgba(116,52,24,.24)"; g.fillRect((R() * 64) | 0, (R() * 44) | 0, 3, 10 + R() * 18); }
    }))
  };
  T.door = {
    map: ptex(canvas(32, 32, (g) => {
      g.fillStyle = "#8a9096"; g.fillRect(0, 0, 32, 32);
      for (let y = 0; y < 32; y += 3) { g.fillStyle = "rgba(0,0,0,.28)"; g.fillRect(0, y, 32, 1); }
      g.fillStyle = "#c8962c"; g.fillRect(0, 29, 32, 3);
    }))
  };
  T.siding = {
    map: ptex(canvas(64, 48, (g) => {
      g.fillStyle = "#ded8cc"; g.fillRect(0, 0, 64, 48);
      for (let y = 0; y < 48; y += 3) { g.fillStyle = "rgba(0,0,0,.14)"; g.fillRect(0, y, 64, 1); }
      speckle(g, 64, 48, 120, 0.1, R);
      for (let f = 0; f < 2; f++) for (let b = 0; b < 2; b++) {
        const x = b * 32 + 9, y = f * 24 + 6;
        g.fillStyle = "#f2eee6"; g.fillRect(x - 1, y - 1, 14, 14);
        g.fillStyle = "#222a34"; g.fillRect(x, y, 12, 12);
        g.fillStyle = "#f2eee6"; g.fillRect(x + 5, y, 1, 12); g.fillRect(x, y + 6, 12, 1);
        g.fillStyle = "#485a64"; g.fillRect(x - 4, y, 3, 12); g.fillRect(x + 13, y, 3, 12);
      }
    })),
    win: winMask(64, 48, [[9, 6, 12, 12], [41, 6, 12, 12], [9, 30, 12, 12], [41, 30, 12, 12]]),
    cells: [2, 2], room: [4, 3, 4],
    emissiveMap: ptex(canvas(64, 48, (g) => {
      g.fillStyle = "#000"; g.fillRect(0, 0, 64, 48);
      for (let f = 0; f < 2; f++) for (let b = 0; b < 2; b++) if (R() < 0.36) { g.fillStyle = "hsl(35,82%,50%)"; g.fillRect(b * 32 + 9, f * 24 + 6, 12, 12); }
    }), true, false)
  };
  T.roof = { map: ptex(canvas(64, 64, (g) => { g.fillStyle = "#625e5a"; g.fillRect(0, 0, 64, 64); speckle(g, 64, 64, 900, 0.25, R); g.strokeStyle = "rgba(0,0,0,.22)"; g.strokeRect(0.5, 0.5, 63, 63); })) };
  T.tile = { map: ptex(canvas(32, 32, (g) => { g.fillStyle = "#a24c32"; g.fillRect(0, 0, 32, 32); for (let y = 0; y < 32; y += 4) { g.fillStyle = "rgba(0,0,0,.28)"; g.fillRect(0, y + 3, 32, 1); for (let x = ((y / 4) % 2) * 4; x < 32; x += 8) { g.fillStyle = "rgba(255,255,255,.11)"; g.fillRect(x, y, 4, 3); } } speckle(g, 32, 32, 70, 0.16, R); })) };
  T.shingle = { map: ptex(canvas(32, 32, (g) => { g.fillStyle = "#4f5258"; g.fillRect(0, 0, 32, 32); for (let y = 0; y < 32; y += 4) { g.fillStyle = "rgba(0,0,0,.32)"; g.fillRect(0, y + 3, 32, 1); for (let x = ((y / 4) % 2) * 3; x < 32; x += 6) g.fillRect(x, y, 1, 3); } speckle(g, 32, 32, 90, 0.18, R); })) };
  T.awning = { map: ptex(canvas(16, 16, (g) => { for (let x = 0; x < 16; x += 4) { g.fillStyle = x % 8 ? "#e8e2d6" : "#b0b0b0"; g.fillRect(x, 0, 4, 16); } g.fillStyle = "rgba(0,0,0,.24)"; g.fillRect(0, 14, 16, 2); })) };
  T.plain = { map: ptex(canvas(16, 16, (g) => { g.fillStyle = "#dcd8ce"; g.fillRect(0, 0, 16, 16); speckle(g, 16, 16, 55, 0.16, R); })) };
  T.concrete = { map: ptex(canvas(32, 32, (g) => { g.fillStyle = "#aba69c"; g.fillRect(0, 0, 32, 32); speckle(g, 32, 32, 180, 0.18, R); g.fillStyle = "rgba(0,0,0,.16)"; g.fillRect(0, 31, 32, 1); g.fillRect(31, 0, 1, 32); })) };
  T.wood = { map: ptex(canvas(32, 32, (g) => { g.fillStyle = "#7a5e44"; g.fillRect(0, 0, 32, 32); for (let y = 0; y < 32; y += 4) { g.fillStyle = "rgba(0,0,0,.22)"; g.fillRect(0, y, 32, 1); } speckle(g, 32, 32, 120, 0.16, R); })) };
  T.entry = doorAtlas();
  const signs = signAtlas(R); T.signs = signs;
  const blades = bladeAtlas(); T.blades = blades;

  const M = {}, skyline=new WindowSkyline();
  if (GFX.hd) setRooms(ROOM_GLSL + hdShops(SHOP_GLSL));
  for (const [k, t] of Object.entries(T)) {
    if (k === "signs" || k === "blades") continue;
    if (t.win) glaze(t,k);
    if (["wood","concrete","tile"].includes(k)) t.map.image=timber(k);
    if (GFX.hd && (M[k] = cityMaterial(k, t, { skyline, roomsOn: ROOMS_ON, roomData: ROOMS }))) continue;
    M[k] = new THREE.MeshLambertMaterial({
      map: t.map, vertexColors: true,
      side: ["roof", "tile", "shingle", "awning", "plain", "concrete", "wood"].includes(k) ? THREE.DoubleSide : THREE.FrontSide,
      ...(t.emissiveMap ? { emissiveMap: t.emissiveMap, emissive: 0xffffff, emissiveIntensity: 0.95 } : {})
    });
  }
  for (const k of ["stucco", "deco", "office", "office_dark", "brick", "tenement", "concrete_wall", "club_neon", "shop", "motel", "siding"]) {
    if (T[k].win && !GFX.hd) interiorRooms(M[k], T[k], skyline);
  }
  M.signs = new THREE.MeshLambertMaterial({ map: signs.map, emissiveMap: signs.emissiveMap, emissive: 0xffffff, emissiveIntensity: 1.25, vertexColors: true });
  M.blades = new THREE.MeshLambertMaterial({ map: blades.map, emissiveMap: blades.emissiveMap, emissive: 0xffffff, emissiveIntensity: 1.35, vertexColors: true });
  if (GFX.hd) M.entry = new THREE.MeshStandardMaterial({ map: T.entry.map, emissiveMap: T.entry.emissiveMap, emissive: 0xffffff, emissiveIntensity: .9, vertexColors: true, roughness: .28, metalness: .1 });
  M.glass = GFX.hd ? glassPane() : new THREE.MeshLambertMaterial({ color: 0x6f7f86, emissive: 0x161e22, vertexColors: true });
  M.lamp = new THREE.MeshBasicMaterial({ color: 0xffd9a0, vertexColors: true });
  M.water = GFX.hd ? waterMaterial(breeze) : new THREE.MeshLambertMaterial({ color: 0x3b8ea2, emissive: 0x0b2d38 });
  // wall-mounted decals: pulled toward the camera in depth so they win against the wall at any distance
  for (const k of ["signs", "blades", "lamp", "door", "entry", "glass", "water"]) Object.assign(M[k], { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  for (const k in M) M[k].name = k;   // kit key on every material: makes tools/zfight reports readable
  const B = Object.fromEntries(Object.keys(M).map((k) => [k, { p: [], n: [], u: [], c: [], r: [], ds: M[k].side === THREE.DoubleSide }]));
  for(const [key,t] of Object.entries(T)) if(t.cells) B[key].cells=t.cells;
  resetZf(); ROOFS.length = 0;
  return { M, B, T, signs, blades, skyline };
}

/* ---------- the builder ---------- */
const WHITE = new THREE.Color(1, 1, 1);
/* Z-fight rule (see CLAUDE.md): two faces never share a plane. Exterior detail that sits ON another
   surface stands off it by at least ZF_OUT (depth precision at 300 m with near 0.2 is ~2.7 cm),
   or uses a polygonOffset material (DECAL below). */
export const ZF_OUT = 0.04;
let BLD = 0;
export function setBuilding(i) { BLD = i; }
/* Exterior z-fight guard. Every quad emit() lays down is registered by plane (normal + offset) with its
   in-plane rectangle. When a new quad overlaps an earlier one in the same plane (same facing, or either
   on a DoubleSide material, whose back shows), the SMALLER of the two (the trim, fin, panel or band, never
   the facade) is pushed out along its own normal by ZF_OUT, repeated until it is clear. Buffers are still
   plain arrays at this point, so an earlier quad can be moved too. See CLAUDE.md "Z-fighting". */
let ZF_REG = new Map();
export const ROOFS = [];
export function resetZf() { ZF_REG = new Map(); }
const zfKey = (n, c) => Math.round(n[0] * 40) + "," + Math.round(n[1] * 40) + "," + Math.round(n[2] * 40) + "," + Math.floor(c / 0.05);
function zfFrame(n) {
  const t1 = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : norm([-n[2], 0, n[0]]);
  return [t1, cross(n, t1)];
}
function zfRect(P, t1, t2) {
  const a = P.map((v) => v[0] * t1[0] + v[1] * t1[1] + v[2] * t1[2]), b = P.map((v) => v[0] * t2[0] + v[1] * t2[1] + v[2] * t2[2]);
  return [Math.min(...a), Math.max(...a), Math.min(...b), Math.max(...b)];
}
function zfFind(q) {
  const [nx, ny, nz] = q.n;
  for (const flip of [1, -1]) {
    const n = [nx * flip, ny * flip, nz * flip], c = q.c * flip;
    for (let k = -1; k <= 1; k++) {
      const L = ZF_REG.get(zfKey(n, c + k * 0.05)); if (!L) continue;
      for (const o of L) {
        if (o === q) continue;
        const dot = o.n[0] * q.n[0] + o.n[1] * q.n[1] + o.n[2] * q.n[2];
        if (Math.abs(dot) < 0.999 || (dot < 0 && !o.B.ds && !q.B.ds)) continue;
        if (Math.abs(o.c - q.c * Math.sign(dot)) > ZF_OUT * 0.95) continue;
        // compare rectangles in o's frame
        const r = dot > 0 ? q.r : zfRect(q.P, o.t1, o.t2);
        const ox = Math.min(r[1], o.r[1]) - Math.max(r[0], o.r[0]), oy = Math.min(r[3], o.r[3]) - Math.max(r[2], o.r[2]);
        if (ox > 0.01 && oy > 0.01) return o;
      }
    }
  }
  return null;
}
function zfAdd(q) { const k = zfKey(q.n, q.c); let L = ZF_REG.get(k); if (!L) ZF_REG.set(k, L = []); L.push(q); }
function zfDel(q) { const L = ZF_REG.get(zfKey(q.n, q.c)); if (L) { const i = L.indexOf(q); if (i >= 0) L.splice(i, 1); } }
function zfMove(q) {   // push quad q out along its normal by ZF_OUT (vertices already in its buffer)
  zfDel(q);
  const [nx, ny, nz] = q.n, o = ZF_OUT, p = q.B.p;
  for (let i = q.i0; i < q.i0 + 18; i += 3) { p[i] += nx * o; p[i + 1] += ny * o; p[i + 2] += nz * o; }
  q.P = q.P.map((v) => [v[0] + nx * o, v[1] + ny * o, v[2] + nz * o]); q.c += o;
  zfAdd(q);
}
function zfPlace(q) {
  for (let it = 0; it < 6; it++) {
    const o = zfFind(q); if (!o) break;
    zfMove(o.area < q.area ? o : q);
  }
}

export function emit(B, a, b, c, d, n, uv, col, aoBot = 1, aoTop = 1) {
  col = col || WHITE;
  const i0 = B.p.length;
  const verts = [[a, uv[0], aoBot], [b, uv[1], aoBot], [c, uv[2], aoTop], [a, uv[0], aoBot], [c, uv[2], aoTop], [d, uv[3], aoTop]];
  for (const [v, t, k] of verts) {
    B.p.push(v[0], v[1], v[2]); B.n.push(n[0], n[1], n[2]); B.u.push(t[0], t[1]);
    B.c.push(col.r * k, col.g * k, col.b * k);
    if (B.r) B.r.push(BLD);
  }
  const nl = Math.hypot(n[0], n[1], n[2]); if (nl < 0.5) return;
  const nn = [n[0] / nl, n[1] / nl, n[2] / nl], [t1, t2] = zfFrame(nn), P = [a, b, c, d], r = zfRect(P, t1, t2);
  const area = (r[1] - r[0]) * (r[3] - r[2]); if (area < 1e-4) return;
  const q = { B, i0, n: nn, c: nn[0] * a[0] + nn[1] * a[1] + nn[2] * a[2], P, r, t1, t2, area };
  zfAdd(q); zfPlace(q);
}
export function tri(B, a, b, c, n, uv, col) {
  col = col || WHITE;
  for (const [v, t] of [[a, uv[0]], [b, uv[1]], [c, uv[2]]]) {
    B.p.push(v[0], v[1], v[2]); B.n.push(n[0], n[1], n[2]); B.u.push(t[0], t[1]); B.c.push(col.r, col.g, col.b);
    if (B.r) B.r.push(BLD);
  }
}
export function geometry(B) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(B.p, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(B.n, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(B.u, 2)); g.setAttribute("color", new THREE.Float32BufferAttribute(B.c, 3));
  if (B.r && B.r.length * 3 === B.p.length) g.setAttribute("aBld", new THREE.Float32BufferAttribute(B.r, 1));
  g.computeBoundingSphere(); return g;
}

export class Frame {
  constructor(ox, oz, nx, nz, y = 0) { this.o = [ox, y, oz]; this.n = [nx, 0, nz]; this.t = [-nz, 0, nx]; }
  p(u, v, y) { return [this.o[0] + this.t[0] * u + this.n[0] * v, this.o[1] + y, this.o[2] + this.t[2] * u + this.n[2] * v]; }
  d(u, v) { return [this.t[0] * u + this.n[0] * v, 0, this.t[2] * u + this.n[2] * v]; }
  // wall with automatic PS1 ground-contact vertical AO (y0 near 0 darkens base cleanly)
  wall(B, u0, v0, u1, v1, y0, y1, col, tw = 16, th = 14, uo = 0) {
    const a = this.p(u0, v0, y0), b = this.p(u1, v1, y0), c = this.p(u1, v1, y1), d = this.p(u0, v0, y1);
    const dx = b[0] - a[0], dz = b[2] - a[2], L = Math.hypot(dx, dz) || 1, n = [-dz / L, 0, dx / L];
    // End complete bays at corners, including narrow end walls.
    if (B.cells && L > 1.8) {
      const bays = B.cells[0];
      uo=Math.round(uo*bays)/bays;
      tw=L*bays/Math.max(1,Math.round(L*bays/tw));
    }
    const aoBot = y0 <= 0.15 ? 0.68 : (y0 < 2.2 ? 0.85 : 0.96);
    const aoTop = y1 <= 0.6 ? 0.80 : 1.0;
    emit(B, a, b, c, d, n, [[uo, y0 / th], [uo + L / tw, y0 / th], [uo + L / tw, y1 / th], [uo, y1 / th]], col, aoBot, aoTop);
  }
  box(Bw, Br, u0, u1, v0, v1, y0, y1, col, roofCol, tw, th, faces = "fblr") {
    const uo = Math.abs(Math.sin(this.o[0] * 12.9898 + this.o[2] * 78.233 + u0 * 37.719 + v0 * 17.13 + y0 * 5.7) * 43758.5453) % 1;
    if (faces.includes("f")) this.wall(Bw, u0, v0, u1, v0, y0, y1, col, tw, th, uo);
    if (faces.includes("r")) this.wall(Bw, u1, v0, u1, v1, y0, y1, col, tw, th, uo);
    if (faces.includes("b")) this.wall(Bw, u1, v1, u0, v1, y0, y1, col, tw, th, uo);
    if (faces.includes("l")) this.wall(Bw, u0, v1, u0, v0, y0, y1, col, tw, th, uo);
    if (Br) this.top(Br, u0, u1, v0, v1, y1, roofCol);
  }
  // concrete foundation skirt extending down into sloped terrain (prevents floating buildings on hills)
  skirt(B, u0, u1, v0, v1, depth = 4.5, col) {
    if (depth <= 0.05) return;
    const c = col || new THREE.Color(0x7d7970), o = ZF_OUT;   // a plinth just proud of the facade: never coplanar with the walls above
    this.box(B, null, u0 - o, u1 + o, v0 - o, v1 + o, -depth, 0.05, c, null, 4, 4);
  }
  top(B, u0, u1, v0, v1, y, col, s = 8) {
    const a = this.p(u0, v1, y), b = this.p(u1, v1, y), c = this.p(u1, v0, y), d = this.p(u0, v0, y);
    const w = (u1 - u0) / s, h = (v1 - v0) / s;
    emit(B, d, c, b, a, [0, 1, 0], [[0, 0], [w, 0], [w, h], [0, h]], col);
  }
  under(B, u0, u1, v0, v1, y, col, s) { const w = s ? (u1 - u0) / s : 1, h = s ? (v1 - v0) / s : 1; emit(B, this.p(u0, v1, y), this.p(u1, v1, y), this.p(u1, v0, y), this.p(u0, v0, y), [0, -1, 0], [[0, 0], [w, 0], [w, h], [0, h]], col, 0.72, 0.72); }
  arc(B, cu, cv, r, a0, a1, y0, y1, col, roofB, roofCol, segs = 6, tw = 16, th = 14) {
    let s = 0;
    for (let i = 0; i < segs; i++) {
      const t0 = a0 + (a1 - a0) * i / segs, t1 = a0 + (a1 - a0) * (i + 1) / segs;
      const u0 = cu + Math.cos(t0) * r, v0 = cv + Math.sin(t0) * r, u1 = cu + Math.cos(t1) * r, v1 = cv + Math.sin(t1) * r;
      this.wall(B, u0, v0, u1, v1, y0, y1, col, tw, th, s); s += Math.hypot(u1 - u0, v1 - v0) / tw;
      if (roofB) { const c = this.p(cu, cv, y1), a = this.p(u0, v0, y1), b = this.p(u1, v1, y1); tri(roofB, c, b, a, [0, 1, 0], [[0.5, 0.5], [0, 0], [1, 0]], roofCol); }
    }
  }
  gable(B, u0, u1, v0, v1, y, rise, col, alongU = true, Bwall, wallCol) {
    if (alongU) {
      const vm = (v0 + v1) / 2, r = rise;
      const s1 = [this.p(u0, v0, y), this.p(u1, v0, y), this.p(u1, vm, y + r), this.p(u0, vm, y + r)];
      const s2 = [this.p(u1, v1, y), this.p(u0, v1, y), this.p(u0, vm, y + r), this.p(u1, vm, y + r)];
      const span = Math.hypot(vm - v0, r);
      for (const s of [s1, s2]) { const n = norm(cross(sub(s[1], s[0]), sub(s[3], s[0]))); emit(B, s[0], s[1], s[2], s[3], n, [[0, 0], [(u1 - u0) / 4, 0], [(u1 - u0) / 4, span / 4], [0, span / 4]], col); }
      if (Bwall) for (const uu of [u0, u1]) {
        const a = this.p(uu, v0, y), b = this.p(uu, v1, y), c = this.p(uu, vm, y + r), n = norm(cross(sub(b, a), sub(c, a))), uv = [[0, y / 14], [0.25, y / 14], [0.12, (y + r) / 14]];
        tri(Bwall, a, b, c, n, uv, wallCol); tri(Bwall, a, c, b, n.map((x) => -x), [uv[0], uv[2], uv[1]], wallCol);
      }
    } else this.hip(B, u0, u1, v0, v1, y, rise, col);
  }
  hip(B, u0, u1, v0, v1, y, rise, col) {
    const inset = Math.min(u1 - u0, v1 - v0) / 2, um0 = u0 + inset, um1 = u1 - inset, vm = (v0 + v1) / 2;
    const r0 = this.p(um0, vm, y + rise), r1 = this.p(Math.max(um0, um1), vm, y + rise);
    const A = this.p(u0, v0, y), Bp = this.p(u1, v0, y), Cp = this.p(u1, v1, y), Dp = this.p(u0, v1, y);
    const face = (a, b, c, d) => { const n = norm(cross(sub(b, a), sub(d, a))); emit(B, a, b, c, d, n, [[0, 0], [1.5, 0], [1.5, 1], [0, 1]], col); };
    face(A, Bp, r1, r0); face(Cp, Dp, r0, r1);
    const t1 = (a, b, c) => { const n = norm(cross(sub(b, a), sub(c, a))); tri(B, a, b, c, n, [[0, 0], [1, 0], [0.5, 1]], col); };
    t1(Bp, Cp, r1); t1(Dp, A, r0);
  }
  slab(Bw, Bt, u0, u1, v0, v1, y0, y1, col) { if (y0 >= 2.2) this.over(u0, u1, v0, v1, y0, y1); this.box(Bw, Bt, u0, u1, v0, v1, y0, y1, col, col, 4, 4); this.under(Bt || Bw, u0, u1, v0, v1, y0, col); }
  // a roof over people's heads: nothing walks into it, but the camera mustn't end up on the other side of it
  over(u0, u1, v0, v1, y0, y1) { const c = this.p((u0 + u1) / 2, (v0 + v1) / 2, 0); ROOFS.push([c[0], c[2], Math.abs(u1 - u0) / 2, Math.abs(v1 - v0) / 2, Math.atan2(this.t[2], this.t[0]), this.o[1] + y1, this.o[1] + y0]); }
  awning(B, u0, u1, v, y, out, drop, col) {
    for (let k = 0; k < 3; k++) this.over(u0, u1, v - out * (k + 1) / 3, v - out * k / 3, y - drop * (k + 1) / 3, y - drop * k / 3 + 0.04);
    const a = this.p(u0, v, y), b = this.p(u1, v, y), c = this.p(u1, v - out, y - drop), d = this.p(u0, v - out, y - drop);
    const n = norm(cross(sub(b, a), sub(d, a))), k = -ZF_OUT, lo = (p) => [p[0] + n[0] * k, p[1] + n[1] * k, p[2] + n[2] * k];
    // the underside is its own sheet a few cm below the top one: two sheets in one plane on a DoubleSide material z-fight
    emit(B, lo(d), lo(c), lo(b), lo(a), n.map((x) => -x), [[0, 0], [(u1 - u0) / 2, 0], [(u1 - u0) / 2, 1], [0, 1]], col);
    emit(B, a, b, c, d, n, [[0, 0], [(u1 - u0) / 2, 0], [(u1 - u0) / 2, 1], [0, 1]], col);
    const fr = [this.p(u0, v - out, y - drop), this.p(u1, v - out, y - drop), this.p(u1, v - out, y - drop - 0.35), this.p(u0, v - out, y - drop - 0.35)];
    emit(B, fr[3], fr[2], fr[1], fr[0], this.d(0, -1), [[0, 0.85], [(u1 - u0) / 2, 0.85], [(u1 - u0) / 2, 1], [0, 1]], col);
  }
  sign(B, kit, k, u0, u1, v, y0, y1, col) {
    const [x0, ty0, x1, ty1] = kit.signs.uv(k), a = this.p(u0, v, y0), b = this.p(u1, v, y0), c = this.p(u1, v, y1), d = this.p(u0, v, y1);
    emit(B, a, b, c, d, this.d(0, -1), [[x0, ty0], [x1, ty0], [x1, ty1], [x0, ty1]], col);
  }
  // a front door off the sheet: 1.2 m wide, centred on u
  entry(B, kind, u, v, y0, y1) {
    const k = Math.max(0, DOORS.indexOf(kind)), x = k % 4 / 4, y = 1 - ((k >> 2) + 1) / 2, a = this.p(u - .6, v, y0), b = this.p(u + .6, v, y0), c = this.p(u + .6, v, y1), d = this.p(u - .6, v, y1);
    emit(B, a, b, c, d, this.d(0, -1), [[x + .001, y + .001], [x + .249, y + .001], [x + .249, y + .499], [x + .001, y + .499]], null);
  }
  // 3D neon sign lightbox with dark metal housing
  sign3D(B, Bframe, kit, k, u0, u1, v, y0, y1, col) {
    this.box(Bframe, Bframe, u0 - 0.08, u1 + 0.08, v + 0.02, v + 0.28, y0 - 0.08, y1 + 0.08, new THREE.Color(0x22252a), new THREE.Color(0x22252a), 4, 4);
    this.sign(B, kit, k, u0, u1, v, y0, y1, col);
  }
  blade(B, kit, k, u, v, y0, y1, out, col) {
    const [x0, ty0, x1, ty1] = kit.signs.uv(k), a = this.p(u, v, y0), b = this.p(u, v - out, y0), c = this.p(u, v - out, y1), d = this.p(u, v, y1);
    emit(B, a, b, c, d, this.d(1, 0), [[x0, ty0], [x1, ty0], [x1, ty1], [x0, ty1]], col);
    emit(B, b, a, d, c, this.d(-1, 0), [[x0, ty0], [x1, ty0], [x1, ty1], [x0, ty1]], col);
  }
  // vertical blade sign: lettered on both sides AND on the street-facing edge (head-on it used to be a black slat).
  // The atlas cells are 1:6, so the front face is sized to match and the box widened to carry it.
  vblade(B, Bframe, kit, name, u, v, y0, y1, out, col) {
    const k = kit.blades.index(name);
    const [x0, ty0, x1, ty1] = kit.blades.uv(k);
    const hw = Math.max(0.15, Math.min(0.42, (y1 - y0) / 12)), dark = new THREE.Color(0x1f2228);
    if (Bframe) {
      this.box(Bframe, null, u - 0.06, u + 0.06, v - out * 0.4, v, y0 + 0.4, y0 + 0.56, new THREE.Color(0x2a2e34), null, 4, 4);
      this.box(Bframe, null, u - 0.06, u + 0.06, v - out * 0.4, v, y1 - 0.56, y1 - 0.4, new THREE.Color(0x2a2e34), null, 4, 4);
      this.box(Bframe, Bframe, u - hw + 0.01, u + hw - 0.01, v - out - 0.05, v - 0.05, y0, y1, dark, dark, 4, 4);
    }
    const uv = [[x0, ty0], [x1, ty0], [x1, ty1], [x0, ty1]], e = hw + 0.005, f = v - out - 0.065;
    emit(B, this.p(u + e, v - 0.06, y0), this.p(u + e, f, y0), this.p(u + e, f, y1), this.p(u + e, v - 0.06, y1), this.d(1, 0), uv, col);
    emit(B, this.p(u - e, f, y0), this.p(u - e, v - 0.06, y0), this.p(u - e, v - 0.06, y1), this.p(u - e, f, y1), this.d(-1, 0), uv, col);
    // the front edge, facing the street
    emit(B, this.p(u - hw, f, y0), this.p(u + hw, f, y0), this.p(u + hw, f, y1), this.p(u - hw, f, y1), this.d(0, -1), uv, col);
  }
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
