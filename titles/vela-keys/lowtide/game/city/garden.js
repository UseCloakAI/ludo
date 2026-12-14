import * as THREE from "three";
import { seeded } from "../../lge/runtime.js?v=dev";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// Cut-out leaves use depth writes, so trees don't have to be sorted by distance.
export function leaves(palm=false) {
  const c=document.createElement("canvas"), g=c.getContext("2d"), rand=seeded(825);
  c.width=256; c.height=512;
  if (palm) {
    for(let i=0;i<38;i++) for(const side of [-1,1]) {
      const y=495-i*12, w=side*(80+40*Math.sin(i*.1))*(.78+rand()*.23);
      g.fillStyle=`hsl(${70+rand()*28},46%,${25+rand()*26}%)`;
      g.beginPath(); g.moveTo(128,y);
      g.quadraticCurveTo(128+w*.65,y-9,128+w,y-34-rand()*24);
      g.quadraticCurveTo(128+w*.53,y+9,128,y+13); g.fill();
    }
    g.fillStyle="#a5a15c";g.beginPath();g.moveTo(119,512);g.lineTo(128,8);g.lineTo(137,512);g.fill();
  } else {
    g.scale(1,2);
    for (let j=0;j<68;j++) {
      const a=j*2.4, r=Math.sqrt(rand())*90, x=128+Math.sin(a)*r,y=126+Math.cos(a)*r;
      for(let i=0;i<86;i++) {
        const u=x+rand()*50-25,v=y+rand()*50-25;
        g.fillStyle=`hsl(${76+rand()*29},${27+rand()*16}%,${15+(230-v)*.068+rand()*12}%)`;
        g.beginPath();g.ellipse(u,v,2+rand()*3,6+rand()*4,rand()*3.14,0,Math.PI*2);g.fill();
      }
    }
  }
  const map=new THREE.CanvasTexture(c);
  map.colorSpace=THREE.SRGBColorSpace;
  const mat = new THREE.MeshLambertMaterial({map,alphaTest:.36,side:THREE.DoubleSide,emissive:0x101405});
  // The two sides of each card describe one canopy, so use the same normal.
  mat.onBeforeCompile=s=>{
    s.fragmentShader=s.fragmentShader.replace("#include <normal_fragment_begin>",
      THREE.ShaderChunk.normal_fragment_begin.replace("normal *= faceDirection;",""));
  };
  return mat;
}

export function crown(width,height,y) {
  const planes=[];
  for(let i=0;i<4;i++) {
    const plane=new THREE.PlaneGeometry(width,height);
    if(i===3 && width<2)plane.scale(.8,.8,.8);
    plane.rotateX(i===3 ? -1.25 : .16).rotateY(i*1.047).translate(0,y,0);
    // Keep crossed cards lit as a continuous rounded canopy.
    const p=plane.attributes.position,n=plane.attributes.normal;
    for(let k=0;k<p.count;k++) {
      const v=new THREE.Vector3(p.getX(k)*.36,height*1.2+p.getY(k)-y,p.getZ(k)*.36).normalize();
      n.setXYZ(k,v.x,v.y,v.z);
    }
    planes.push(plane);
  }
  return mergeGeometries(planes);
}
