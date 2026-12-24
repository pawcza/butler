/*
 * Three passes make the liquid: particles write how near the surface is, that is smoothed into one
 * skin, and the skin is lit on a sheet of paper. A fourth, tiny copy of the outline throws the shadows.
 * Depth is stored from the shape's middle (the camera stands 5 away) so half precision is enough.
 */
export const DROP_VERT = `
attribute vec4 ball; attribute vec3 axis; varying vec2 v; varying float depth, radius;
void main(){
  v=position.xy; radius=ball.w;
  if(radius<=0.){ gl_Position=vec4(2,2,2,1); return; }
  vec4 p=modelViewMatrix*vec4(ball.xyz,1.);
  float s=max(length(axis),1.);
  vec3 turned=mat3(modelViewMatrix)*axis;
  float seen=length(turned.xy)/s;
  vec2 dir=seen>1e-3?normalize(turned.xy):vec2(1,0);
  float reach=position.x*(1.+(s-1.)*seen)*radius;
  p.xy+=dir*reach+vec2(-dir.y,dir.x)*position.y*radius;
  /* a stretched drop leans in depth with its axis, so an edge running away is a slope, not stairs */
  p.z+=reach*clamp(turned.z/max(length(turned.xy),1e-3),-2.5,2.5)*step(.05,seen);
  depth=-p.z; gl_Position=projectionMatrix*p;
}`

export const DROP_FRAG = `
varying vec2 v; varying float depth, radius;
void main(){
  float d=dot(v,v); if(d>1.) discard;
  float z=depth-sqrt(1.-d)*radius;
  gl_FragColor=vec4(z-5.,1,1,1); gl_FragDepth=z/10.;
}`

export const PASS_VERT = 'varying vec2 uvv; void main(){uvv=uv; gl_Position=vec4(position.xy,0.,1.);}'

/** Softens depth and outline together, along `step_`. Green is coverage, blue says depth is there. */
export const MELT = `
uniform sampler2D map; uniform vec2 step_; varying vec2 uvv;
void main(){
  vec4 t0=texture2D(map,uvv);
  float c=t0.b>.01?t0.r/t0.b:99.;
  float sum=0., total=0., mask=0., all=0.;
  for(int i=-6;i<=6;i++){
    vec4 t=texture2D(map,uvv+step_*float(i));
    float g=exp(-float(i*i)/18.);
    mask+=t.g*g; all+=g;
    if(t.b<=.01) continue;
    float s=t.r/t.b, r=c<50.?(s-c)/.25:0., w=g*exp(-r*r);
    sum+=s*w; total+=w;
  }
  gl_FragColor=vec4(total>0.?sum/total:0., mask/all, total>0.?1.:0., 1);
}`

export const SHRINK = `
uniform sampler2D map; uniform vec2 texel; varying vec2 uvv;
void main(){
  float m=0.;
  for(int x=0;x<2;x++) for(int y=0;y<2;y++) m+=texture2D(map,uvv+(vec2(x,y)-.5)*texel).g;
  gl_FragColor=vec4(m*.25);
}`

export const SOFTEN = `
uniform sampler2D map; uniform vec2 step_; varying vec2 uvv;
void main(){
  float m=0., all=0.;
  for(int i=-4;i<=4;i++){ float g=exp(-float(i*i)/8.); m+=texture2D(map,uvv+step_*float(i)).r*g; all+=g; }
  gl_FragColor=vec4(m/all);
}`

export const COMPOSE = `
uniform sampler2D map, shade_; uniform vec2 texel, res, centre; uniform float perTexel, unit, slope;
uniform vec3 ink, tint; uniform vec4 text;
varying vec2 uvv;
/* what the black liquid mirrors: a white softbox and strip, a warm lamp, a cool lamp, the paper below */
vec3 studio(vec3 r){
  vec3 c=mix(vec3(.012,.012,.016),vec3(.11,.11,.125),smoothstep(-.2,.9,r.y))*tint;
  vec2 w=vec2(dot(r,normalize(vec3(.75,.1,.66))),dot(r,normalize(vec3(-.25,.92,-.3))));
  c+=(1.-smoothstep(.2,.36,abs(w.x+.56)))*(1.-smoothstep(.22,.4,abs(w.y-.52)))*vec3(.9,.92,.95);
  c+=(1.-smoothstep(.015,.07,abs(r.x-.78)))*smoothstep(-.6,.1,r.y)*(1.-smoothstep(.5,.85,r.y))*vec3(.66,.69,.74);
  c+=smoothstep(.15,-.85,r.y)*vec3(.36,.34,.3);
  vec3 warm=normalize(vec3(-.8,.25,.5)), cool=normalize(vec3(.62,-.5,.45));
  c+=vec3(1.,.5,.18)*(smoothstep(.86,.98,dot(r,warm))*.95+pow(max(dot(r,warm),0.),4.)*.2);
  c+=vec3(.2,.5,1.)*(smoothstep(.87,.98,dot(r,cool))*.95+pow(max(dot(r,cool),0.),4.)*.2);
  return c;
}
vec3 lit(vec3 n){
  float rough=length(fwidth(n))*30.;
  vec3 refl=studio(reflect(vec3(0,0,-1),n));
  float fres=.16+.84*pow(1.-max(n.z,0.),4.), rim=smoothstep(.04,.42,n.z);
  return ink+refl*(.34+.66*fres)*rim
    +pow(max(dot(reflect(vec3(0,0,-1),n),normalize(vec3(-.45,.6,.66))),0.),90./(1.+rough))*.9/(1.+rough*.6);
}
/* the sheet: lit from the upper left, with the lamps spilling on to it */
vec3 paper(){
  vec2 p=(uvv-.5)*res/res.y;
  float side=.5*res.x/res.y;
  vec3 c=vec3(.925,.91,.874);
  c*=1.+.07*exp(-3.*length(p-vec2(-side,.35)))-.10*pow(length(uvv-.5)*1.3,2.2);
  c=mix(c,c*vec3(1.06,.96,.86),.9*exp(-3.2*length(p-vec2(-side,.12))));
  c=mix(c,c*vec3(.90,.95,1.07),.9*exp(-3.2*length(p-vec2(side,-.2))));
  return c;
}
float thrown(vec2 at){ return texture2D(shade_,clamp(at,0.,1.)).r; }
vec3 shadowed(vec3 c){
  vec2 u=vec2(unit)/res;
  /* on the sheet behind, down and right of the key light */
  float wall=thrown(uvv+vec2(-.16,.22)*u);
  /* on the floor below: the outline laid flat */
  float lay=(uvv.y-(centre.y-1.34*u.y))/.2;
  float ground=thrown(vec2(centre.x+(uvv.x-centre.x)*.94,centre.y+lay))*(1.-smoothstep(.7,1.5,abs(lay)/u.y*.5));
  c*=mix(vec3(1),vec3(.66,.64,.68),min(wall*.75,1.));
  c*=mix(vec3(1),vec3(.50,.47,.47),min(ground*1.1,1.));
  return c;
}
float at(vec2 o){vec4 t=texture2D(map,uvv+o*texel); return t.b>.01?t.r/t.b:99.;}
/* the slope from whichever neighbours belong to this surface: a tube behind must not tilt the one in front */
float slant(vec2 o,float c){
  float f=at(o), k=at(-o);
  bool ahead=f<50.&&abs(f-c)<.22, behind=k<50.&&abs(k-c)<.22;
  if(ahead&&behind) return abs(f-c)>3.*abs(c-k)+.02?c-k:abs(c-k)>3.*abs(f-c)+.02?f-c:(f-k)*.5;
  return ahead?f-c:behind?c-k:0.;
}
void main(){
  vec3 sheet=paper();
  vec3 col=shadowed(sheet);
  vec4 t=texture2D(map,uvv);
  float d=t.b>.01?t.r/t.b:99., cover=smoothstep(.38,.62,t.g);
  if(cover>0.&&d<50.){
    vec3 n=normalize(vec3(slant(vec2(slope,0),d)/(slope*perTexel),slant(vec2(0,slope),d)/(slope*perTexel),1.));
    col=mix(col,lit(n),cover);
  }
  /* behind the words the liquid and its shadows fade into the paper */
  vec2 f=uvv*res;
  vec2 out_=max(max(text.xy-f,f-text.zw),0.);
  col=mix(col,sheet,.82*(1.-smoothstep(0.,40.,length(out_))));
  gl_FragColor=vec4(col,1.);
}`
