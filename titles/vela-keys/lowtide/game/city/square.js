import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { seeded } from "../../lge/runtime.js?v=dev";
import { stalls } from "../market.js?v=dev";

export function plazaStone(){
  const c=document.createElement("canvas"),g=c.getContext("2d"),rand=seeded(82);
  c.width=c.height=512;
  g.fillStyle="#736759";g.fillRect(0,0,512,512);
  for(let j=0;j<8;j++)for(let i=-1;i<4;i++){
    const x=i*128+(j%2)*64,y=j*64;
    g.fillStyle="#ead9bc";g.fillRect(x+1,y+1,126,62);
    g.fillStyle="hsl(36,23%,"+(62+rand()*11)+"%)";g.fillRect(x+2,y+3,125,60);
    g.fillStyle="#402e261d";g.fillRect(x+3,y+59,123,4);
  }
  for(let i=0;i<45000;i++){
    g.fillStyle=i%2?"#59412418":"#ffefd61e";
    g.fillRect(rand()*512,rand()*512,rand()*5,1+rand()*2);
  }
  return c;
}

// One atlas and one draw for all five counters. Reserve the last row for solid colors.
export function marketMesh(world) {
  const c=document.createElement("canvas"),g=c.getContext("2d"),rand=seeded(379);
  c.width=c.height=1024;
  g.fillStyle="white";g.fillRect(0,0,1024,1024);
  const panels=["SUNRISE MANGO","FIRE ISLAND","THE LIME HOUSE","PORT ROAST","GUAVA CLUB"];
  const fabrics=[0xde7830,0xab332f,0x3f8860,0x285467,0xc04965];
  const parts=[];
  stalls.forEach(({x,z,a},i)=>{
    const y=world.heightAt(x,z),col=fabrics[i];
    g.save();g.translate(0,i*176);
    g.fillStyle="#"+col.toString(16);g.fillRect(0,0,1024,176);
    g.strokeStyle="#fff3cd";g.lineWidth=4;g.strokeRect(13,11,998,154);
    g.font="bold 85px Georgia, serif";g.textAlign="center";g.fillStyle="#fff4d9";
    g.fillText(panels[i],512,119,930);
    g.restore();
    const add=(geo,color,u,h,v,sign=false)=>{
      const p=geo.attributes.position,uv=geo.attributes.uv;
      const rgb=new T.Color(color),colors=new Float32Array(p.count*3);
      for(let k=0;k<p.count;k++){
        rgb.toArray(colors,k*3);
        if(sign)uv.setXY(k,uv.getX(k),1-(i*176+175-uv.getY(k)*174)/1024);
        else uv.setXY(k,.5,.05);
      }
      geo.setAttribute("color",new T.BufferAttribute(colors,3));
      parts.push(geo.translate(u,h,v).rotateY(a).translate(x,y,z));
    };
    for(let j=0;j<8;j++)add(new T.BoxGeometry(1.95,.099,.84),j%2?0x995c36:0xb4774e,0,.064+j*.105,0);
    add(new T.BoxGeometry(2.09,.078,.94),0xe8c990,0,.88,0);
    add(new T.PlaneGeometry(1.77,.31).rotateY(Math.PI),0xffffff,0,.53,-.431,true);
    for(const side of [-1,1]){
      add(new T.CylinderGeometry(.032,.044,2.5,8),0x5c4633,side*.93,1.25,.21);
      add(new T.BoxGeometry(.075,.87,.89),0x754229,side*.91,.44,0);
    }
    for(let j=-4;j<=4;j++){
      const fabric=j%2?col:0xffebc5;
      const cloth=new T.PlaneGeometry(.27,1.94,2,8).rotateX(-Math.PI/2);
      const p=cloth.attributes.position;
      for(let k=0;k<p.count;k++){
        const v=p.getZ(k);
        p.setY(k, .26-.28*v*v+.085*v-.035*Math.abs(p.getX(k)*7.4));
      }
      cloth.computeVertexNormals();
      add(cloth,fabric,j*.27,2.25,.18);
      add(new T.CircleGeometry(.135,10,Math.PI,Math.PI),fabric,j*.27,2.15,-.79);
    }
    for(let j=-1;j<=1;j++){
      const u=j*.57;
      add(new T.BoxGeometry(.54,.095,.47),0x785137,u,.97,-.08);
      for(let b=0;b<12;b++){
        const bx=u+(b%4-1.5)*.122+.015*rand(),bz=Math.floor(b/4)*.126-.2+.016*rand();
        if(i===1||i===3){
          add(new T.CylinderGeometry(.04,.052,.19,7),i===1?0xb43f24:0x53332a,bx,1.11,bz);
          add(new T.CylinderGeometry(.022,.026,.063,7),0xffdc92,bx,1.23,bz);
        }else{
          const fruit=new T.SphereGeometry(.065,6,4).scale(.94,.85+rand()*.6,1);
          add(fruit,[0xf6ab38,0xffad41,0x93b13c,0xd65333,0xbaca51][i],bx,1.07+rand()*.022,bz);
        }
      }
    }
  });
  const map=new T.CanvasTexture(c);
  map.colorSpace=T.SRGBColorSpace;
  const mesh=new T.Mesh(mergeGeometries(parts),new T.MeshLambertMaterial({map,vertexColors:true,side:T.DoubleSide}));
  mesh.name="Palm Square market";
  return mesh;
}

// Turned limestone coping and oxidised bronze bands. Match the water heights
// used by Fountain.water so the streams land just inside each lip.
export function fountainStone(){
  const parts=[];
  function turn(profile,col){
    const geo=new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(r,y)),64);
    const p=geo.attributes.position,uv=geo.attributes.uv;
    const colors=new Float32Array(p.count*3),rgb=new T.Color(col);
    for(let k=0;k<p.count;k++){
      rgb.toArray(colors,k*3);
      uv.setXY(k,uv.getX(k)*12,p.getY(k)*1.2);
    }
    geo.setAttribute("color",new T.BufferAttribute(colors,3));
    parts.push(geo);
  }
  for(const [r,y,h] of [[4.8,0,.72],[2.3,.61,1.75],[.85,1.68,3.1]]){
    turn([[r+.045,y],[r+.045,y+.09],[r-.06,y+.17],[r-.09,h-.2],[r,h-.12],
      [r+.035,h-.04],[r,h],[r-.29,h],[r-.33,h-.045],[r-.33,h-.18]],0xe2d3b6);
    turn([[r-.068,h-.24],[r-.052,h-.2],[r-.064,h-.17]],0x427c72);
  }
  turn([[.65,3.04],[.53,3.17],[.32,3.26],[.12,3.26],[.06,3.1]],0x457468);
  const c=plazaStone(),map=new T.CanvasTexture(c);
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.colorSpace=T.SRGBColorSpace;
  const mesh=new T.Mesh(mergeGeometries(parts),new T.MeshLambertMaterial({vertexColors:true,map,side:T.DoubleSide}));
  mesh.position.set(10,0,14);
  return mesh;
}

export function parkBench(){
  const parts=[];
  const slat=(x,y,z,w,h,d,color,tilt=0)=>{
    const geo=new T.BoxGeometry(w,h,d).rotateX(tilt).translate(x,y,z);
    const rgb=new T.Color(color),colors=new Float32Array(geo.attributes.position.count*3);
    for(let i=0;i<colors.length;i+=3)rgb.toArray(colors,i);
    geo.setAttribute("color",new T.BufferAttribute(colors,3));
    parts.push(geo);
  };
  for(let i=0;i<4;i++)slat(0,.45,-.18+.118*i,1.8,.055,.106,0x955c35);
  for(let i=0;i<3;i++)slat(0,.59+i*.129,.205+i*.023,1.8,.106,.052,i===1?0x965732:0xa1663c,.18);
  for(const x of [-.73,.73]){
    slat(x,.45,.235,.068,.91,.056,0x253334,.15);
    slat(x,.32,-.17,.061,.64,.064,0x253334);
    slat(x,.64,.02,.077,.045,.5,0x3a4844);
    slat(x,.396,0,.075,.063,.48,0x27333a);
  }
  return mergeGeometries(parts);
}
