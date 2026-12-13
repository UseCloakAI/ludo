// Offline director's camera, linear-light materials and one-bounce reflections.
#include "city.hpp"
using std::string;
RTCDevice device;
RTCScene scene;
Mesh town,gt,police,actor,moving;
int W,H;
float seconds,flame;
unsigned char maps[7][256*256*3];
struct Vehicle {
  V p; mat3 r; bool left;
  V at(V a)const{return p+r*a;}
};
struct Setup {
  Vehicle car[3];
  V eye,target;
  float focal,bank;
  int shot;
  V right,up,fwd;
  U project(V p)const{
    V v=p-eye;
    return U(dot(right,v),-dot(up,v))*focal/std::max(.1f,dot(fwd,v))+U(.5f,H*.5f/W);
  }
};
Setup place(float t,int shot){
  Setup b{};b.shot=shot;
  float turn=ramp(3.61,4.55,t),land=ramp(4.28,5.12,t);
  for(int i=0;i<3;i++){
    Vehicle& c=b.car[i];
    float u=t-.23f*i;
    float x=i==1?-3.3f+.72f*sin(u*3):i==2?2.24f+.8f*cos(u*3.6f):.76f*sin(t*2.13f)-2.8f*turn+.9f*land;
    float z=11+22*t+1.08f*t*t-(i==1?10.6f+2.6f*sin(u*2.14f):i==2?17.f+1.9f*sin(u*1.5f):0.f);
    c.p=V(x,.007f*sin(u*19)+.004f*sin(53*u),z);
    float yaw=i?.065f*cos(u*3):.064f*cos(t*2.13f)-.45f*turn+.57f*land;
    c.r=ry(yaw)*rz(.012f*cos(7*u)+.052f*(turn-land))*rx(.006f*sin(17*u)+.012f*(land-turn));
    c.left=sin(t*28+i*1.6f)>0;
  }
  auto hero=b.car[0];
  if(shot==0){ // Rear quarter. Pull away from the lamp into the street.
    float u=t/1.17f;
    b.eye=hero.at(mix(V(1.21,.75,-3.13),V(2.8,.28,-6.62),u));
    b.target=hero.at(mix(V(.57,.661,-2.24),V(-.61,.74,-.54),u));
    b.focal=.98f-.23f*u;b.bank=.035f-.06f*u;
  }else if(shot==1){ // Long lens, two pursuing cruisers crossing behind.
    float u=(t-1.167f)/1.20f;
    b.eye=hero.p+V(-5.05f+3.86f*u,.57f+.51f*u,18.6f-10.1f*u);
    b.target=hero.p+V(.52f*u-.73f,.8f,-3.f);
    b.focal=2.2f-.75f*u;b.bank=-.043f+.036f*u;
  }else if(shot==2){ // Rigid camera mounted on the passenger fender.
    float u=(t-2.367f)/1.5f;
    b.eye=hero.at(V(-1.92f-.32f*u,1.4f+.19f*u,1.49f+.17f*u));
    b.target=hero.at(V(-1.53f-.14f*u,1.09f,-1.22f));
    b.focal=.96f-.09f*u;b.bank=.033f-.071f*u;
  }else if(shot==3){ // Curbside pan. The car occludes the camera on exit.
    float u=t-3.8667f;
    b.eye=V(-1.17,.43,11+22*5.21f+1.08f*5.21f*5.21f);
    b.target=hero.p+V(-.23f,.85f,-1.3f);
    b.focal=2.65f-1.91f*ramp(-.58f,1.22f,u);
    b.bank=.031f-.093f*ramp(.11f,1.1f,u);
  }
  b.target+=V(sin(57*t),cos(51*t),.4f*sin(38*t))*length(b.eye-b.target)*.00048f;
  b.fwd=normalize(b.target-b.eye);b.right=normalize(cross(b.fwd,Y));
  b.up=cross(b.right,b.fwd);
  b.right=b.right*cos(b.bank)+b.up*sin(b.bank);b.up=cross(b.right,b.fwd);
  return b;
}
Setup cam,prevCam;
V burstPos;
void geo(Mesh& m){
  auto g=rtcNewGeometry(device,RTC_GEOMETRY_TYPE_TRIANGLE);
  // Convert to a tightly packed vertex buffer, three vertices per triangle.
  auto* v=(V*)rtcSetNewGeometryBuffer(g,RTC_BUFFER_TYPE_VERTEX,0,RTC_FORMAT_FLOAT3,sizeof(V),3*m.size());
  auto* idx=(unsigned*)rtcSetNewGeometryBuffer(g,RTC_BUFFER_TYPE_INDEX,0,RTC_FORMAT_UINT3,12,m.size());
  for(unsigned i=0;i<m.size();i++)for(unsigned j=0;j<3;j++){
    v[3*i+j]=m[i].p[j];idx[3*i+j]=3*i+j;
  }
  rtcCommitGeometry(g);rtcAttachGeometry(scene,g);rtcReleaseGeometry(g);
}
void action(float t) {
  seconds=t;
  int f=int(t*30+.5f), shot=f<35?0:f<71?1:f<116?2:3;
  cam=place(t,shot); prevCam=place(t-.015f,shot);
  flame=(f==87||f==99)?1:(f==88||f==100)?.15f:0;
  float hit=(t-2.9f)*9.f;
  float kick=std::max(0.f,1.f-abs(hit-.34f)*1.5f)+std::max(0.f,1.f-abs(hit-3.94f)*1.5f);
  moving.clear();
  for(int i=0;i<3;i++){
    auto& c=cam.car[i];
    auto append=[&](const Mesh& src){
      for(auto face:src){
        int part=int(face.part);mat3 r(1); V local(0),delta(0);
        if(part>0 && part<5){
          float z=i?(part<=2?1.42f:-1.36f):(part<=2?1.58f:-1.44f);
          float radius=i?.34f:.354f;
          local=V(0,radius,z);r=rx(c.p.z/radius);
        }else if(part==5){
          local=V(-.79,.78,.05);
          r=rz(-.12f-.045f*sin(t*5.5f)+.08f*kick)*rx(.13f*kick);
          delta=V(-.032f,.066f+.017f*sin(11*t),-.047f);
          burstPos=c.at(r*(V(-1.338,1,-.549)-local)+local+delta);
        }
        for(int j=0;j<3;j++){
          face.p[j]=c.at(r*(face.p[j]-local)+local+delta);
          face.n[j]=c.r*(r*face.n[j]);
        }
        face.part+=10*i;moving.push_back(face);
      }
    };
    append(i?police:gt);
    if(i==0)append(actor);
    else for(float s:{-1.f,1.f}){
      V color=s>0?V(1,.013,.005):V(.02,.18,1);
      for(int k=0;k<5;k++){
        V ctr=c.at(V(s*(.123f*k+.08f),1.573,-.245f));
        panel(moving,ctr,c.r*X*.108f,Y*.082f,color*((s>0)==c.left?32.f:.3f),SHINE);
      }
    }
  }
  static bool added=false; if(added)rtcDetachGeometry(scene,1); added=true;
  geo(moving);rtcCommitScene(scene);
}
float grain[512*512];
float noise(float x,float z){
  int i=int(floor(x)),j=int(floor(z));
  float u=x-i,v=z-j;
  int a=(j&511)*512,b=((j+1)&511)*512;
  int d=i&511,e=(i+1)&511;
  return mix(mix(grain[a+d],grain[a+e],u),mix(grain[b+d],grain[b+e],u),v);
}
V sky(V d){
  float y=sat(d.y);
  V haze=mix(V(.135,.28,.47),V(.72,.27,.154),sat(.5f-.52f*d.z));
  return mix(haze,V(.035,.094,.21),1.f-exp(-y*5.9f))+V(1.7,.57,.18)*pow(sat(dot(d,V(-.06,.09,-.994))),118.f);
}
struct Hit{
  V p,n,col;
  int mat,car,part;
  float dist;
};
bool shoot(V org,V d,Hit& h){
  RTCRayHit ray{};
  ray.ray.org_x=org.x;ray.ray.org_y=org.y;ray.ray.org_z=org.z;
  ray.ray.dir_x=d.x;ray.ray.dir_y=d.y;ray.ray.dir_z=d.z;
  ray.ray.tnear=.001f;ray.ray.tfar=175;ray.ray.mask=~0;
  ray.hit.geomID=RTC_INVALID_GEOMETRY_ID;
  rtcIntersect1(scene,&ray);
  if(ray.hit.geomID==RTC_INVALID_GEOMETRY_ID)return false;
  const auto& face=(ray.hit.geomID?moving:town)[ray.hit.primID];
  float u=ray.hit.u,v=ray.hit.v;
  h.dist=ray.ray.tfar;h.p=org+d*h.dist;
  h.n=normalize(face.n[0]*(1-u-v)+face.n[1]*u+face.n[2]*v);
  if(dot(h.n,d)>0)h.n=-h.n;
  h.mat=int(face.kind);h.col=face.albedo;
  h.part=int(face.part)%10;
  h.car=ray.hit.geomID?int(face.part)/10:-1;
  if(h.mat==SIGN){
    U uv=int(face.part)%2?U(u,u+v):U(u+v,v);
    auto rgb=&maps[int(face.part)/2][3*(int(uv.y*255)*256+int(uv.x*255))];
    h.col=V(rgb[0],rgb[1],rgb[2])/255.f;
    h.col=h.col*h.col*2.9f;
  }
  return true;
}
V mist(V a,float t,V d){
  return mix(a,sky(d)*.61f,1-exp(-t*.0062f));
}
V surface(const Hit& h,V d,bool full){
  const V p=h.p,n=h.n;
  V a=h.col;
  if(h.mat==SHINE || h.mat==SIGN)return a;
  if(h.mat==HEAD)return a*9.f;
  if(h.mat==TAIL)return V(6,.037,.004);
  if(h.mat==WINDOW){
    float x=fract(p.z*1.53f),y=fract(p.y*3.84f);
    return a*((x<.067||y<.066)?.024f:.48f+noise(floor(p.z*5),floor(p.y))*.49f);
  }
  if(h.mat==BRICK){
    float x=abs(n.x)>.5?p.z:p.x;
    if(abs(p.x)>20){
      if(fract(x*.51f)>.29f && fract(p.y*.3f)>.44f)
        return noise(floor(x*.51f),floor(p.y*.3f))>.66f?warm*.85f:V(.025,.042,.07);
    }
    float k=noise(p.y*9.f,x*9.f)*.19f+noise(p.y*.62f,x*.62f)*.34f;
    a*=k+.53f;
    if(fract(p.y*5.7f)<.073f || fract(x*2.22f+.5f*floor(p.y*5.7f))<.04f)a*=.67f;
  }
  const V rim=normalize(V(-.31,.46,-.91));
  V color=a*(V(.151,.208,.316)*(.79f+n.y*.42f)+warm*(.64f*sat(dot(n,rim))));
  if(h.mat==GLASS)return V(.004,.009,.016);
  if(h.car==0 && h.mat==METAL){
    auto& c=cam.car[0];
    V q=transpose(c.r)*(p-c.p);
    if(q.z<-2.4f && abs(q.x)<.161f && abs(q.y-.53f)<.051f){
      int x=int(255*sat(.5f+q.x/.32f)),y=int(255*sat(.5f-(q.y-.53f)/.1f));
      auto rgb=&maps[6][3*(y*256+x)];
      V ink=V(rgb[0],rgb[1],rgb[2])/255.f;
      return ink*ink*2.3f;
    }
  }
  if(h.mat==ROAD)return V(.043,.038,.056);
  if(!full)return color;
  for(float s:{-1.f,1.f}){
    V L=V(5.2f*s,7.2f,round((p.z-(s>0?11:0))/22)*22+(s>0?11:0))-p;
    V halfVec=normalize(normalize(L)-d);
    color+=V(1,.59,.33)*(sat(dot(normalize(L),n))*a*32.f+V(pow(sat(dot(n,halfVec)),90.f))*63.f)/(dot(L,L)+1);
  }
  if(h.mat==CLOTH)color=min(color,a*1.1f)+a*(.28f+.58f*pow(1.f-sat(-dot(n,d)),2.f));
  if(flame>0)color+=flame*V(2.7,.89,.2)*a*sat(dot(normalize(burstPos-p),n))/(.053f+dot(p-burstPos,p-burstPos));
  if(h.car>=0 || abs(p.x)<12){
    for(int i:{1,2}){
      auto& car=cam.car[i];
      V L=car.p+1.57f*Y-p;
      V light=car.left?V(1,.01,.002):V(.012,.096,1);
      color+=light*(a*4.f+V(.64f))*sat(dot(normalize(L),n))/(dot(L,L)+.78f);
    }
  }
  return color;
}
V trace(V d,U& velocity,float& z){
  Hit h;
  velocity=U(0);z=175;
  if(!shoot(cam.eye,d,h))return sky(d);
  V p=h.p,n=h.n;
  z=h.dist;
  V prev=p;
  if(h.car>=0){
    auto& car=cam.car[h.car];
    V local=transpose(car.r)*(p-car.p);
    auto& before=prevCam.car[h.car];
    if(h.mat==WHEEL){
      float r=h.car?.34f:.354f;
      V fromHub=local-V(0,r,h.car?(h.part<=2?1.42f:-1.36f):(h.part<=2?1.58f:-1.44f));
      local-=cross(X,fromHub)*((car.p.z-before.p.z)/r);
    }
    prev=before.at(local);
  }
  velocity=(cam.project(p)-prevCam.project(prev))*float(W);
  float wet=0;
  V base=surface(h,d,true);
  if(h.mat==ROAD){
    float rough=noise(p.x*85,p.z*78),patch=noise(p.x*.83,p.z*.74),crack=noise(p.x*5,p.z*4);
    wet=.17f+patch*.39f;
    n=normalize(n+V((rough-.5f)*.108f,0,(crack+rough-1.f)*.045f));
    float x=abs(p.x),zz=mod(p.z,76.f);
    V road=V(.063,.074,.081);
    if(abs(x-.12f)<.052f)road=V(.79,.41,.08);
    if((abs(x-3.95f)<.079f&&mod(p.z,9.f)<3.15f)||abs(x-7.8f)<.088f||
       (zz<3.7f&&x<7.9f&&fract(x*.91f)<.54f))road=V(.6,.65,.61);
    if(abs(x-8.01f)<.018f||abs(noise(p.x*.37f,p.z*.32f)+.14f*crack-.55f)<.006f)road*=.12f;
    road*=.35f+rough*.78f+crack*.37f;
    V light(.153,.197,.301);
    for(float s:{-1.f,1.f})light+=V(1,.54,.22)*.72f/(1+sq((p.x-s*5.21f)*.25f)+sq((mod(p.z+(s>0?0:11),22.f)-11)*.235f));
    float shade=1;
    for(int i=0;i<3;i++){
      auto& car=cam.car[i];
      V r=transpose(car.r)*(p-car.p);
      float dist=length(max(abs(U(r.x,r.z))-U(.79,2.03),U(0)));
      shade=std::min(shade,.05f+.95f*ramp(.06,.77,dist));
      if(r.z>1.98f)light+=V(1,.76,.46)*4.2f/(1+sq((r.z-3.5f)*.28f)+sq((abs(r.x)-.65f)*.86f));
      else if(r.z<-2.f)light+=V(1,.04,.013)*2.5f/(1+sq((r.z+2.7f)*1.5f)+sq((abs(r.x)-.65f)*1.8f));
      if(i)light+=(car.left?V(1,.01,0):V(0,.06,1))*9.f/(1+dot(r,r)*.18f);
    }
    base=light*road*shade;
    wet*=shade;
  }
  if(h.mat==GLASS || h.mat==PAINT || h.mat==METAL || h.mat==ROAD || h.mat==WHEEL){
    V ref=reflect(d,n),r;
    Hit other;
    if(shoot(p+h.n*.003f,ref,other)){
      r=mist(surface(other,ref,false),other.dist,ref);
      if(h.mat==ROAD && other.car>=0)velocity*=.33f;
    }else r=sky(ref);
    float f=pow(1.f-sat(-dot(n,d)),4.f);
    if(h.mat==ROAD)base+=r*wet*(.24f+f*.74f);
    if(h.mat==GLASS){
      base+=r*V(.058,.105,.151)*(.77f+3.5f*f);
      if(shoot(p+d*.008f,d,other))base+=surface(other,d,false)*.465f;
    }
    if(h.mat==METAL)base=base*.26f+r*.72f;
    if(h.mat==PAINT)base+=r*(.105f+.67f*f);
    if(h.mat==WHEEL)base+=r*(lum(h.col)>.19?.39f:.025f);
  }
  return mist(base,h.dist,d);
}
vector<V> hdr,frame,soft;
vector<float> depth;
vector<U> flow;
void flare(V p,V rgb,float power,float extent,bool streak=false){
  U uv=cam.project(p)*float(W);
  if(dot(p-cam.eye,cam.fwd)<0||uv.x<-W*.35||uv.x>W*1.35||uv.y<0||uv.y>=H)return;
  int x=int(uv.x),y=int(uv.y);
  if(x>=0&&x<W && depth[x+W*y]+.31f<length(p-cam.eye))return;
  float r=extent*W;
  int w=(streak?4:1)*r;
  for(int j=std::max(0,int(y-r));j<std::min(H,int(y+r+1));j++)
    for(int i=std::max(0,x-w);i<std::min(W,x+w);i++){
      float a=(i-uv.x)/r,b=(j-uv.y)/r;
      float k=std::max(0.f,1.f/(1.f+65*(a*a+b*b))-.0154f);
      if(streak)k+=.25f/(1+4*a*a+17500*b*b);
      frame[i+W*j]+=rgb*(k*power);
    }
}
void film(int f,int samples){
  action(f/30.f);
  #pragma omp parallel for schedule(dynamic,4)
  for(int y=0;y<H;y++)for(int x=0;x<W;x++){
    int i=x+y*W;
    V a(0);U vel(0);float z=0;
    for(int j=0;j<samples;j++){
      float u=(x+.5f+(samples==1?0:fract(.125f+j*.75f)-.5f))/W-.5f;
      float v=(y+.5f+(samples==1?0:fract(.375f+j*.5f)-.5f)-H*.5f)/W;
      U q;float dist;
      a+=trace(normalize(cam.fwd*cam.focal+cam.right*u-cam.up*v),q,dist);
      vel+=q;z+=dist;
    }
    hdr[i]=a/float(samples);depth[i]=z/samples;flow[i]=vel/float(samples);
  }
  // Velocity from the last half-shutter, with occlusion rejection.
  #pragma omp parallel for
  for(int y=0;y<H;y++)for(int x=0;x<W;x++){
    int i=x+W*y;
    U v=flow[i];float speed=length(v);
    v*=std::min(1.f,.115f*W/std::max(.001f,speed));
    int n=std::min(39,int(speed*.82f));
    V a=hdr[i];float wt=1;
    for(int j=0;j<n;j++){
      float f=(j+.5f)/n-.5f;
      int u=clamp(int(x+.5f+v.x*f),0,W-1),w=clamp(int(y+.5f+v.y*f),0,H-1);
      int k=u+W*w;
      if(depth[k]+.19f<depth[i]&&length(flow[k])<.57f*speed)continue;
      a+=hdr[k];wt++;
    }
    frame[i]=a/wt;
  }
  for(int i=0;i<3;i++){
    const auto& car=cam.car[i];
    for(float d:{1.f,-1.f}){
      flare(car.at(V(.67*d,i?.56:.675,i?2.47:2.54)),V(1,.78,.52),.88,.08,true);
      flare(car.at(V(.67*d,i?.71:.73,i?-2.43:-2.5)),V(1,.02,.003),1.15,.081,true);
    }
    if(i)flare(car.at(V(car.left?.32:-.32,1.59,0)),car.left?V(1,.018,.003):V(.017,.11,1),5,.14,true);
  }
  if(flame>0)flare(burstPos,V(1,.38,.114),flame*10,.142,true);
  // Separable diffusion halation.
  int rad=std::max(W/64,2);
  for(int step=0;step<2;step++){
    auto& src=step?soft:frame;
    auto& dst=step?hdr:soft;
    int dx=step?W:1, len=step?H:W;
    #pragma omp parallel for
    for(int n=0;n<(step?W:H);n++){
      int start=step?n:n*W;
      V sum(0);
      auto light=[&](int j){ V p=src[start+clamp(j,0,len-1)*dx];return step?p:max(p-V(.64),V(0));};
      for(int j=-rad;j<=rad;j++)sum+=light(j);
      for(int j=0;j<len;j++){
        dst[start+j*dx]=sum/float(2*rad+1);
        sum+=light(j+rad+1)-light(j-rad);
      }
    }
  }
  vector<unsigned char> rgb(W*H*3);
  #pragma omp parallel for
  for(int y=0;y<H;y++)for(int x=0;x<W;x++){
    int i=x+y*W;
    float a=float(x)/W-.5f,b=float(y)/H-.5f;
    float vign=1.f-.82f*(a*a+b*b);
    V v=(frame[i]+hdr[i]*.22f)*vign;
    v*=V(.85f, .93f, 1.12f);
    v=v*(2.51f*v+.03f)/(v*(2.43f*v+.59f)+.14f);
    v=sqrt(max(v,V(0)));
    float noise=.019f*(grain[(i+f*7193)&262143]-.5f);
    v+=V(.012f,.021f,.033f)*(V(1)-v)+noise;
    v=clamp(v,0.f,1.f);
    v*=ramp(-.5,4,f);
    if(f>=149)v*=1.f-ramp(149,163,f);
    for(int c=0;c<3;c++)rgb[i*3+c]=int(v[c]*255+.49f);
  }
  char file[100];sprintf(file,"%04d.ppm",f);std::ofstream out(file,std::ios::binary);
  out<<"P6\n"<<W<<" "<<H<<"\n255\n";
  out.write((char*)rgb.data(),rgb.size());
}
int main(int argc,char**argv){
  W=atoi(argv[1]); H=int(W/2.37f)/2*2;int samples=atoi(argv[2]);
  omp_set_num_threads(2);
  for(auto& n:grain)n=randf();
  for(int k=0;k<7;k++){
    std::ifstream tex("sign"+std::to_string(k)+".rgb",std::ios::binary);
    if(!tex.read((char*)maps[k],sizeof maps[k]))throw std::runtime_error("Missing sign");
  }
  town=avenue();gt=load("manta.bin");police=load("cruiser.bin");actor=load("passenger.bin");
  device=rtcNewDevice("threads=2");scene=rtcNewScene(device);
  rtcSetSceneFlags(scene,RTC_SCENE_FLAG_DYNAMIC);
  rtcSetSceneBuildQuality(scene,RTC_BUILD_QUALITY_LOW);geo(town);
  hdr.resize(W*H);frame=hdr;soft=hdr;flow.resize(W*H);depth.resize(W*H);
  for(int i=3;i<argc;i++){
    auto begin=std::chrono::steady_clock::now();
    film(atoi(argv[i]),samples);
    std::cerr<<argv[i]<<" "<<std::chrono::duration<double>(std::chrono::steady_clock::now()-begin).count()<<"s\n";
  }
  rtcReleaseScene(scene);rtcReleaseDevice(device);
}
