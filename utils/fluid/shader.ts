/* One ray-marched field for all of the liquid: the pieces of the shape and every droplet, on paper. */

export const VERT = `#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}`

/* The paper never changes: it is drawn once for a screen size and looked up from then on. */
export const PAPER = `#version 300 es
precision highp float;
uniform vec2 u_res; out vec4 o;
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
void main(){
  vec2 f=gl_FragCoord.xy;
  vec3 c=vec3(.925,.910,.874);
  float fibre=noise(f*vec2(.09,.5))*.5+noise(f*vec2(.45,.07))*.5;
  c+=(fibre-.5)*.028+(noise(f*.9)-.5)*.03+(noise(f*.008)-.5)*.035;
  c*=1.-.09*pow(length(f/u_res-.5)*1.3,2.2);
  o=vec4(c+(hash(f)-.5)/255.,1);
}`

export const FLUID = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 u_res,u_center; uniform float u_unit,u_time,u_energy,u_goo; uniform vec3 u_ink;
uniform vec4 u_a[24]; uniform vec3 u_b[24], u_c[24]; /* ends of each piece, thickness in u_a.w, and its bend */
uniform vec4 u_drop[91]; uniform float u_stick; /* 90 droplets and the core */ uniform vec4 u_text; uniform vec3 u_tint;
uniform highp usampler2D u_tiles; uniform float u_tile; /* what each patch of the screen can see */
uniform sampler2D u_paper;
out vec4 o;
uint pieces=0u; int near[16]; int count=0;            /* which of them this pixel's ray can touch */

float smin(float a,float b,float k){float h=clamp(.5+.5*(b-a)/k,0.,1.);return mix(b,a,h)-k*h*(1.-h);}
/* slow broad waves, so the liquid stays alive when it is smooth */
float swell(vec3 q){return .012*sin(q.x*5.+u_time*1.3)*sin(q.y*5.-u_time*1.1)*sin(q.z*5.+u_time*.9+1.6);}

float map(vec3 p){
  float d=1e9;
  for(int i=0;i<24;i++){
    if((pieces&(1u<<i))==0u) continue;
    vec3 a=u_a[i].xyz, ba=u_b[i]-a, pa=p-a;
    float h=clamp(dot(pa,ba)/max(dot(ba,ba),1e-5),0.,1.);
    vec3 v=pa-ba*h-u_c[i]*(4.*h*(1.-h));
    float di=length(v)-u_a[i].w;
    d=smin(d,di,u_goo);                                /* gooey in flight, crisp at rest */
  }
  d-=swell(p);
  if(count==0) return d;
  float b=1e9, br=1e3, stick=u_stick/u_unit;
  for(int j=0;j<count;j++){
    vec4 q=u_drop[near[j]];
    float di=length(p-q.xyz)-q.w, k=min(stick,1.5*min(q.w,br));
    br=mix(br,q.w,clamp(.5+.5*(b-di)/k,0.,1.));
    b=smin(b,di,k);
  }
  return smin(d,b,clamp(2.2*br,.001,.2));              /* a small droplet makes a small neck */
}
bool touches(vec3 ro,vec3 rd,vec3 c,float r){vec3 q=c-ro;float t=dot(q,rd);return dot(q,q)-t*t<r*r;}
vec3 normalAt(vec3 p){
  vec2 e=vec2(1,-1)*max(.6/u_unit,.002);
  return normalize(e.xyy*map(p+e.xyy)+e.yyx*map(p+e.yyx)+e.yxy*map(p+e.yxy)+e.xxx*map(p+e.xxx));
}
/* what a black mirror sees: a soft window upper left, a strip light, the paper below */
vec3 studio(vec3 r){
  vec3 c=mix(vec3(.012,.012,.016),vec3(.11,.11,.125),smoothstep(-.2,.9,r.y));
  vec2 w=vec2(dot(r,normalize(vec3(.75,.1,.66))), dot(r,normalize(vec3(-.25,.92,-.3))));
  float window=(1.-smoothstep(.20,.36,abs(w.x+.56)))*(1.-smoothstep(.22,.40,abs(w.y-.52)));
  c+=window*mix(vec3(1),u_tint,.18)*.92;
  float strip=(1.-smoothstep(.015,.07,abs(r.x-.78)))*smoothstep(-.6,.1,r.y)*(1.-smoothstep(.5,.85,r.y));
  c+=strip*u_tint*.75;
  c+=smoothstep(.15,-.85,r.y)*vec3(.36,.34,.30);
  return c;
}
void main(){
  vec2 f=gl_FragCoord.xy;
  vec3 col=texelFetch(u_paper,ivec2(f),0).rgb;
  uvec4 seen=texelFetch(u_tiles,ivec2(f/u_tile),0);
  /* most of the page is bare paper: done at once */
  if(seen==uvec4(0u)){o=vec4(col,1);return;}
  vec2 s=(f-u_center)/u_unit;
  vec2 e=max(u_text.xy-f,f-u_text.zw);
  float away=smoothstep(-10.,80.,length(max(e,0.)))*smoothstep(u_res.y*.1,u_res.y*.18,f.y);
  /* perspective around the shape, easing to straight-on further out so far droplets are not stretched */
  float persp=1.-smoothstep(1.7,3.2,length(s));
  vec3 ro=vec3(s*(1.-persp),5.), rd=normalize(vec3(s,0.)-ro);
  /* anything close enough to bend the surface has to be included, or the liquid comes out sliced */
  float blend=u_stick/u_unit;
  for(int w=0;w<3;w++){
    uint bits=seen[w];
    for(int i=w*32;bits!=0u&&count<16;i++,bits>>=1){
      if((bits&1u)==0u) continue;
      vec4 q=u_drop[i];
      if(touches(ro,rd,q.xyz,q.w+blend+.06)) near[count++]=i;
    }
  }
  float reach=u_goo+(count>0?.21:.02);
  for(int i=0;i<24;i++){
    if((seen.a&(1u<<i))==0u) continue;
    vec3 a=u_a[i].xyz, b=u_b[i];
    if(touches(ro,rd,(a+b)*.5,length(b-a)*.5+length(u_c[i])+u_a[i].w+reach)) pieces|=1u<<i;
  }
  if(count>0||pieces!=0u){
    float depth=pieces!=0u?2.2:.6;
    float t=(5.-depth)/-rd.z, end=(5.+depth)/-rd.z, px=1./u_unit, close=1e9, tc=t;
    bool hit=false;
    for(int i=0;i<90;i++){
      float d=map(ro+rd*t);
      if(d<close){close=d;tc=t;}
      if(d<px*.1){hit=true;break;}
      t+=max(d*.8,px*.2);
      if(t>end) break;
    }
    float cover=hit?1.:1.-smoothstep(0.,px*.9,close);
    if(cover>0.){
      vec3 p=ro+rd*(hit?t:tc), n=normalAt(p);
      float fres=.16+.84*pow(1.-max(dot(n,-rd),0.),4.);
      vec3 refl=studio(reflect(rd,n));
      float rim=smoothstep(.04,.42,dot(n,-rd));
      vec3 ink=u_ink+refl*(.34+.66*fres)*rim;
      ink+=pow(max(dot(reflect(rd,n),normalize(vec3(-.45,.6,.66))),0.),90.)*.9;
      col=mix(col,ink,cover*mix(.12,1.,away));
    }
  }
  o=vec4(col,1);
}`
