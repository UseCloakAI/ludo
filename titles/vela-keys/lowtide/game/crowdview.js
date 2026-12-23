import * as T from "three";
import { B, MeshBuilder, computeMetrics, buildBodyGeometry, buildHeadGeometry,
  buildShoesGeometry, buildOutfitGeometry, buildHairGeometry } from "./ps1char_geo.js?v=dev";
import { OUTFIT_DEFS, SHOE_DEFS, resolveSkinRgb, paintFaceTexture } from "./ps1char_tex.js?v=dev";

// A single opaque, skinned mesh for small figures. Reuse the character's
// bone inverses, proportions and wardrobe. No second mixer or pose transfer.
export function walkingMesh(p, tint, shoeTint) {
  const m = computeMetrics(p), mb = new MeshBuilder(), colors = [];
  const { s, hipX, shX, armU, armF, armR, thighR, calfR } = m;
  const def = OUTFIT_DEFS[p.outfit] || OUTFIT_DEFS.male_casualsuit01;
  const top = new T.Color(p.topColor || def.top), pants = new T.Color(p.pantsColor || def.bottom);
  const shoes = new T.Color((SHOE_DEFS[p.shoes] || SHOE_DEFS.shoes01).body);
  if (tint) { top.multiply(tint); pants.multiply(tint); }
  if (shoeTint) shoes.multiply(shoeTint);
  const skin = new T.Color().fromArray(resolveSkinRgb(p)).multiplyScalar(1/255).convertSRGBToLinear();
  const hair = new T.Color(p.hairColor || "#b89a64").multiplyScalar(.76);
  const hat = new T.Color(p.hat==="cap01" ? "#222e40" : p.hat==="beanie01" ? "#302d2a" : "#302722");
  function loft(color, sides, rings, start = false, end = start) {
    mb.addLoft(rings, sides, start, end);
    while (colors.length < mb.pos.length) colors.push(color.r,color.g,color.b);
  }
  const oval = (bone,y,w,d,x=0,z=0,other=0,mix=0) => ({
    b0:bone,b1:other,w0:1-mix,w1:mix,v:0,pt:(sn,cs)=>[x+w*sn,y,z+d*cs]
  });
  const pad = def.jacket ? 1.07 : 1.02;
  loft(top,6,[
    oval(B.root,m.yHip,m.hipW,m.hipD),
    oval(B.spine04,m.yWaist,m.waistW*pad,m.waistD*pad),
    oval(B.spine02,m.yChest,m.chestW*pad,m.chestD*pad,0,.008*s),
    oval(B.spine02,m.yShould,shX*1.07,.081*s),
    oval(B.neck01,m.yNeckB,m.neckR*1.12,m.neckR,0,-.01*s,B.spine02,.55)
  ],true);
  loft(skin,4,[
    oval(B.neck01,m.yNeckB-.02*s,m.neckR,m.neckR,0,-.01*s),
    oval(B.head,m.yHeadP+.035*s,m.neckR,m.neckR)
  ]);
  const w=m.headW,d=m.headD,h=m.headH;
  loft(skin,6,[
    oval(B.head,m.H-.98*h,w*.55,d*.6,0,.023*s),
    oval(B.head,m.H-.65*h,w,d),
    oval(B.head,m.H-.26*h,w,d*.96),
    oval(B.head,m.H,w*.52,d*.48,0,-.008*s)
  ],true);
  if (p.hair && p.hair!=="bald") {
    const back=/^(long|braid|ponytail)/.test(p.hair) ? 1.55 : /^bob/.test(p.hair) ? 1.04 : .77;
    loft(hair,6,[
      { b0:B.head, v:0, pt:(sn,cs)=>[sn*w*1.09,m.H-h*(.29+(.5-.5*cs)*(back-.29)),cs*d*1.05-.006*s] },
      oval(B.head,m.H-.19*h,w*1.1,d,0,-.011*s),
      oval(B.head,m.H+.01*s,w*.61,d*.58,0,-.009*s)
    ],false,true);
  }
  if (p.hat) loft(hat,6,[
    oval(B.head,m.H-.27*h,w*1.22,d*(p.hat==="cap01" ? 1.52 : 1.14),0,p.hat==="cap01" ? .04*s : 0),
    oval(B.head,m.H+.026*s,w*.96,d*.82)
  ],true);
  if (def.skirt) loft(pants,6,[
    { ...oval(B.root,m.yKnee+.04*s,m.hipW*1.46,m.hipD*1.34),skirt:true,w0:.32 },
    oval(B.root,m.yHip+.01*s,m.hipW*1.04,m.hipD*1.05)
  ]);
  for (const side of ["L","R"]) {
    const sign = side==="L" ? 1 : -1, x=hipX*sign;
    const thigh=B["upperleg01_"+side], shin=B["lowerleg01_"+side], foot=B["foot_"+side];
    const upper=B["upperarm01_"+side], fore=B["lowerarm01_"+side], hand=B["wrist_"+side];
    const arm=(bone,offset,r,other=0,mix=0)=>({
      b0:bone,b1:other,w0:1-mix,w1:mix,v:0,
      pt:(sn,cs)=>[sign*(shX+offset),m.yShould+cs*r,-.014*s+sn*r]
    });
    const elbow = arm(fore,armU,armR*.98,upper,.48);
    const cuff = arm(upper,armU*.48,armR*1.25);
    const wrist = arm(hand,armU+armF,armR*.8,fore,.5);
    const sleeve = [arm(upper,-.046*s,armR*1.22,B.spine02,.4),arm(upper,.02*s,armR*1.44),cuff];
    const fingers = arm(hand,armU+armF+m.handL*.91,armR*.55);
    if (def.sleeves==="long") {
      loft(top,4,[...sleeve,elbow,wrist],true,false);
      loft(skin,4,[wrist,fingers],false,true);
    } else {
      if (def.sleeves!=="none") loft(top,4,sleeve,true,false);
      loft(skin,4,[...(def.sleeves==="none"?sleeve:[cuff]),elbow,wrist,fingers],def.sleeves==="none",true);
    }
    const hem = oval(thigh,m.yHip-.18*s,thighR,thighR,x);
    if (!def.skirt) loft(pants,4,[
      oval(B.root,m.yHip+.02*s,thighR*1.17,thighR*1.27,x*.83,0,thigh,.34),hem
    ]);
    loft(def.shorts || def.skirt ? skin : pants,4,[
      hem, oval(thigh,m.yKnee,calfR*1.2,calfR*1.27,x,.006*s,shin,.5),
      oval(shin,m.yKnee-.14*s,calfR*1.15,calfR*1.24,x,-.012*s),
      oval(shin,m.yAnkle,calfR*.82,calfR*.94,x,-.01*s,foot,.2)
    ]);
    loft(shoes,4,[
      oval(foot,.008*s,.058*s,.135*s,x,.046*s),
      oval(foot,.055*s,.062*s,.134*s,x,.046*s),
      oval(foot,m.yAnkle+.035*s,.046*s,.062*s,x,-.012*s)
    ],true);
  }
  const geo=mb.toGeometry();
  geo.deleteAttribute("uv");
  geo.setAttribute("color",new T.Float32BufferAttribute(colors,3));
  return geo;
}

// Animation time still accumulates every tick. Stagger only pose evaluation,
// never the physics, AI or lookouts. Distant walkers used to freeze in place.
export function poseDue(tier,d,frame,index,dt=1/60) {
  const stride = tier===2 ? (d<12 ? 1 : d<24 ? 2 : 3)
    : tier===1 ? (d<16 ? 1 : 2) : (d<70 ? 1 : 3);
  const maxStride = dt > .042 ? 1 : dt > .023 ? 2 : 3;
  return (frame+index)%Math.min(maxStride,stride)===0;
}

// Prepare one nearby pedestrian at a time while the browser is idle. Keep
// the original materials and bone rig, including any custom outfit tint.
export function closeDetail(h, facePainter=paintFaceTexture) {
  const p=h.p, metrics=computeMetrics(p);
  const pieces=[];
  function part(mesh,geo) {
    if (mesh && geo) pieces.push({mesh,geo,original:null});
  }
  part(h.body,buildBodyGeometry(metrics,p.outfit));
  part(h.parts.head.mesh,buildHeadGeometry(metrics));
  part(h.parts.outfit.mesh,buildOutfitGeometry(metrics,p.outfit));
  part(h.parts.shoes.mesh,buildShoesGeometry(metrics));
  if (h.parts.hair) part(h.parts.hair.mesh,buildHairGeometry(metrics,p.hair));
  return {pieces,face:facePainter(p,false),head:h.parts.head.mesh,originalFace:null};
}

// Simulation, weapon traces and the shadow camera all use the original
// hierarchy. Only the world color pass borrows the simplified geometry.
export class CrowdView {
  constructor(peds) {
    this.material = new T.MeshLambertMaterial({vertexColors:true});
    this.bounds = new T.Sphere();
    this.models = new WeakMap();
    this.hidden = [];
    this.high = [];
    this.pending = null;
    this.schedule = globalThis.requestIdleCallback?.bind(globalThis) ||
      (typeof window!=="undefined" ? fn=>setTimeout(fn,30) : null);
    this.build = () => {
      const model=this.pending;
      this.pending=null;
      if (model && this.allowHigh && model.h.body===model.body) model.detail=closeDetail(model.h);
    };
    this.swaps = [];
    this.compact = this.culled = 0;
    for (const pd of peds) if (!pd.h.pick) this.prepare(pd);   // new people carry their own levels of detail
  }

  prepare(pd) {
    const h = pd.h;
    if (!h.lite || pd.cop || pd.npc || !h.body?.isSkinnedMesh) return;
    const geo = walkingMesh(h.p, h.parts.outfit?.mesh.material.color, h.parts.shoes?.mesh.material.color);
    this.models.set(h,{h,geo,small:false,close:false,body:h.body,geometry:null,material:null,detail:null});
  }

  begin(peds, camera, frustum, height, tier, allowHigh=true) {
    const e = camera.matrixWorldInverse.elements;
    const focal = height * camera.projectionMatrix.elements[5] * .5;
    const threshold = tier===2 ? 62 : tier===1 ? 50 : 34;
    this.culled = this.compact = this.detailed = 0;
    this.allowHigh = tier===0 && allowHigh;
    let candidate=null, nearest=Infinity;
    for (let i=0; i<peds.length; i++) {
      const pd=peds[i], h=pd.h, g=h.group;
      // Ragdolls can move away from the animation root. Passengers and
      // carried bodies may use transforms relative to another actor.
      if (!g.visible || pd.rag || pd.inCar || pd.stowedIn || pd.carried ||
          pd.held || pd.getup || pd.blend || !g.parent?.isScene) continue;
      const c=this.bounds.center.copy(g.position);
      c.y += h.height*.5;
      this.bounds.radius=h.height*.89;
      if (!frustum.intersectsSphere(this.bounds)) {
        this.hidden.push(g);
        g.visible=false;
        this.culled++;
        continue;
      }
      if (h.pick) { h.pick(focal*h.height/Math.max(.1,-(e[2]*c.x+e[6]*c.y+e[10]*c.z+e[14]))/height, tier===0 ? 1 : tier===1 ? .7 : .45); continue; }
      const m=this.models.get(h);
      if (!m || m.body!==h.body || !m.body.visible || pd.headless || pd.dead ||
          pd.wounds?.length || pd.ko || pd.incap) continue;
      const depth=-(e[2]*c.x+e[6]*c.y+e[10]*c.z+e[14]);
      m.close = this.allowHigh && depth>0 && focal*h.height>(m.close ? 103 : 125)*depth;
      if (m.close) {
        m.small=false;
        const detail=m.detail;
        if (!detail) {
          if (depth<nearest && h.parts.head && h.parts.outfit && h.parts.shoes) {
            candidate=m;
            nearest=depth;
          }
          continue;
        }
        this.high.push(detail);
        for (const part of detail.pieces) {
          part.original=part.mesh.geometry;
          part.mesh.geometry=part.geo;
        }
        detail.originalFace=detail.head.material.map;
        detail.head.material.map=detail.face;
        this.detailed++;
        continue;
      }
      if (pd.gp || pd.armed || pd.free) continue;
      // The projected height accounts for a scope, FOV and dynamic scaling.
      // Use separate enter/exit thresholds to avoid rapid changes at the edge.
      m.small = depth>8 && focal*h.height < threshold*(m.small ? 1.13 : .94)*depth;
      if (!m.small) continue;
      this.swaps.push(m);
      m.geometry=h.body.geometry;
      m.material=h.body.material;
      h.body.geometry=m.geo;
      h.body.material=this.material;
      for (const child of g.children) if (child.isSkinnedMesh && child!==h.body && child.visible) {
        this.hidden.push(child);
        child.visible=false;
      }
      this.compact++;
    }
    if (candidate && !this.pending && this.schedule) {
      this.pending=candidate;
      this.schedule(this.build);
    }
  }

  restore() {
    for (const m of this.swaps) {
      m.body.geometry=m.geometry;
      m.body.material=m.material;
    }
    for (const detail of this.high) {
      for (const part of detail.pieces) part.mesh.geometry=part.original;
      detail.head.material.map=detail.originalFace;
    }
    this.high.length=0;
    for (const o of this.hidden) o.visible=true;
    this.hidden.length=this.swaps.length=0;
  }
}
