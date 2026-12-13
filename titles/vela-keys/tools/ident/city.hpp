// A purpose-built stretch of Tideline for the cinematics camera. All
// dimensions are in metres. A single static BVH serves all shots.
#include <embree4/rtcore.h>
#include <glm/glm.hpp>
#include <glm/gtc/matrix_transform.hpp>
#include <algorithm>
#include <vector>
#include <fstream>
#include <iostream>
#include <random>
#include <chrono>
#include <cstring>
#include <omp.h>
using namespace glm;
using V=vec3;
using U=vec2;
using std::vector;
constexpr float PI_=3.14159265f;
const V X(1,0,0),Y(0,1,0),Z(0,0,1), warm(1,.43,.135), aqua(.085,.62,.88);
mat3 rx(float a){return mat3(rotate(mat4(1),a,X));}
mat3 ry(float a){return mat3(rotate(mat4(1),a,Y));}
mat3 rz(float a){return mat3(rotate(mat4(1),a,Z));}
float sat(float x){return clamp(x,0.f,1.f);}
float sq(float a){return a*a;}
float ramp(float a,float b,float t){float f=sat((t-a)/(b-a));return f*f*(3.f-2.f*f);}
float lum(V a){return dot(a,V(.23,.67,.10));}
std::mt19937 rng(12763);
float randf(){return float(rng()>>8)/16777216.f;}

enum Material {STANDARD,PAINT,GLASS,METAL,WHEEL,HEAD,TAIL,CLOTH,ROAD,BRICK,WINDOW,SHINE,SIGN,STRIPE,LEAF};
struct Face { V p[3],n[3],albedo; float kind,part; };
static_assert(sizeof(Face)==23*4);
using Mesh=vector<Face>;
Mesh load(const std::string &path){
  std::ifstream f(path,std::ios::binary|std::ios::ate);
  if(!f)throw std::runtime_error(path);
  Mesh out(f.tellg()/sizeof(Face));f.seekg(0);
  f.read((char*)out.data(),out.size()*sizeof(Face));return out;
}
void quad(Mesh& m,V a,V b,V c,V d,V col,int kind=STANDARD,float part=0){
  V n=normalize(cross(b-a,c-a));
  m.push_back({{a,b,c},{n,n,n},col,float(kind),part});
  m.push_back({{a,c,d},{n,n,n},col,float(kind),part+1});
}
void panel(Mesh& m,V p,V x,V y,V col,int kind=STANDARD,int tex=0){
  x*=.5f;y*=.5f;quad(m,p-x+y,p+x+y,p+x-y,p-x-y,col,kind,tex*2);
}
void box(Mesh& m,V p,V dim,V col,int kind=STANDARD){
  for(int i=0;i<3;i++)for(float d:{-1.f,1.f}){
    V a(0),b(0),c(0);a[i]=dim[i]*d*.5f;
    b[(i+1)%3]=dim[(i+1)%3];c[(i+2)%3]=dim[(i+2)%3];
    panel(m,p+a,b,c,col,kind);
  }
}
void rod(Mesh& m,V a,V b,float r,V col,int kind=STANDARD){
  V n=normalize(b-a),u=normalize(cross(n,abs(n.y)>.9f?X:Y))*r,w=cross(u,n);
  panel(m,(a+b)*.5f,b-a,u,col,kind);panel(m,(a+b)*.5f,b-a,w,col,kind);
}
void palm(Mesh& m,V base,float h){
  V top=base+Y*h+X*(randf()-.5f)*1.7f;
  V bark(.112,.061,.042);
  for(int i=0;i<7;i++){
    V a=base+Y*(h*i/7.f)+X*(top.x-base.x)*sq(i/7.f);
    V b=base+Y*(h*(i+1)/7.f)+X*(top.x-base.x)*sq((i+1)/7.f);
    rod(m,a,b,.34f-i*.019f,bark);
  }
  for(int j=0;j<21;j++){
    float a=j*2.398f,s=randf(),reach=2.6f+randf()*1.7f;
    V u=V(cos(a),0,sin(a)),w=cross(Y,u);
    auto apex=[&](float t){return top+reach*(u*t+Y*(t*(1.54f-s*1.29f)-t*t*1.12f));};
    for(int i=0;i<14;i++){
      float t=i/14.f;
      V a=apex(t),b=apex(t+.069f);
      for(float side:{-1.f,1.f}){
        V r=w*side*sqrtf(1-t)*(.35f+randf()*.23f)+u*.41f-Y*(.16f+.49f*s+.21f*randf());
        quad(m,a,b,b+r*.98f,a+r,V(.027,.094,.054)*(.6f+randf()),LEAF);
      }
    }
  }
}
Mesh avenue(){
  Mesh m;const V dark(.048,.049,.073), ivory(.73,.59,.47),red(1,.035,.025);
  panel(m,V(0,0,60),X*70.f,Z*600.f,V(.045),ROAD);
  for(float d:{-1.f,1.f}){
    float x=8.3f*d;
    box(m,V(x+2*d,.065,60),V(4,.13,420),V(.17,.14,.157));
    box(m,V(x,.09,60),V(.125,.18,420),V(.39,.345,.305));
    for(int j=-10;j<=14;j++){
      float z=19*j+(d>0?8.f:0.f);
      if((j+8)%4==0)continue;
      float h=9+floor(randf()*4)*3;
      V wall=mix(V(.39,.23,.165),V(.2,.37,.4),randf());
      box(m,V(d*16,h*.5,z),V(10,h,18.93),wall,BRICK);
      box(m,V(d*16,h,z),V(11,.6,19),ivory);
      box(m,V(d*11,3.75,z),V(3,.33,19),dark);
      box(m,V(d*9.48,3.78,z),V(.034,.065,18.87),((j+10)%3==0?aqua:warm)*3.1f,SHINE);
      for(int k=0;k<6;k++){
        float zz=z-7.88f+3.15f*k;
        V light=(randf()>.37f?V(1,.523,.197):V(.176,.412,.517));
        panel(m,V(d*10.97,1.95,zz),Z*2.94f,Y*3.1f,light*(randf()*.99f+.15f),WINDOW);
        for(float y=5.45;y<h-.1;y+=3.1f){
          panel(m,V(d*10.96,y,zz),Z*1.83f,Y*1.88f,light*(randf()>.72f?randf()*2:.015f),WINDOW);
          box(m,V(d*10.72,y-1,zz),V(.58,.12,2.2),dark);
        }
      }
      for(int t=0;t<3;t++)
        box(m,V(d*10.95,4.1+t*.12,z),V(.15,.055,18.8),ivory);
      int logo=(j+16+(d==1?3:0))%4;
      box(m,V(d*10.03,5.08,z+5),V(1.74,1.72,.24),dark);
      for(float q:{-1.f,1.f}){
        panel(m,V(d*10.03,5.08,z+5+.13f*q),X*q*1.73f,Y*.84f,V(1),SIGN,logo);
        panel(m,V(d*10.94,2.96,z+4*q),Z*d*4.63f,Y*1.48f,V(1),SIGN,(logo+(q>0))%4);
      }
      if(j%2==0){
        box(m,V(d*10.44,h*.61,z-7),V(1.42,6,.67),dark);
        for(float q:{-1.f,1.f})
          panel(m,V(d*10.44,h*.61,z-7+.347f*q),X*q*1.39f,Y*5.9f,V(1),SIGN,(j%4==0?4:5));
      }
    }
    for(int j=-6;j<=10;j++){
      float z=22*j+(d>0?11:0);
      palm(m,V(d*8.88,.11,z-5),6+5*randf());
      const V metal(.042,.048,.057);
      box(m,V(d*8.66,3.47,z),V(.134,6.94,.134),metal);
      rod(m,V(d*8.66,6.83,z),V(d*5.21,7.44,z),.12f,metal);
      box(m,V(d*5.24,7.41,z),V(.85,.2,.48),metal);
      panel(m,V(d*5.24,7.29,z),X*.77f,Z*.44f,V(24,14,6),SHINE);
      for(int k=0;k<2;k++){
        for(int i=0;i<5;i++){
          auto cable=[&](float t){return V(d*(8.66-.26*k),6.69f-.19f*k-.75f*sin(t*PI_),z+22*t);};
          rod(m,cable(i*.2f),cable(i*.2f+.2f),.028f,metal);
        }
      }
    }
    for(int j=-14;j<=21;j++){
      float h=24+randf()*55;
      V wall(.061+.08*randf(),.12,.167);
      box(m,V(d*(33+randf()*33),h*.5,17*j),V(16,h,16),wall,BRICK);
    }
    for(int j=-2;j<=3;j++){
      float z=j*76.f+1;
      rod(m,V(8.66*d,0,z),V(8.66*d,6.12,z),.18,dark);
      rod(m,V(8.66*d,6.12,z),V(.08*d,6.12,z),.157,dark);
      for(float x:{2.f,5.8f}){
        box(m,V(x*d,5.55,z),V(.44,1.31,.34),dark);
        for(float side:{-1.f,1.f})for(int k=0;k<3;k++){
          bool on=(k==(j%2==0?2:0));
          panel(m,V(x*d,5.95-k*.39,z+side*.19),X*.209f,Y*.205f,on?(k==0?red*9.f:aqua*6.f):V(.01),on?SHINE:STANDARD);
        }
      }
    }
  }
  return m;
}
