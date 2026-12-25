/*
 * Three passes make the liquid: particles write how near the surface is, that is smoothed into one
 * skin, and the skin is drawn on flat paper, comic style. A fourth, tiny copy of the outline throws the shadows.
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
uniform vec3 flat_;
varying vec2 uvv;
const vec3 LINE=vec3(.085,.07,.11);
float thrown(vec2 at){ return texture2D(shade_,clamp(at,0.,1.)).r; }
float at(vec2 o){vec4 t=texture2D(map,uvv+o*texel); return t.b>.01?t.r/t.b:99.;}
/* the slope from whichever neighbours belong to this surface: a tube behind must not tilt the one in front */
float slantAt(vec2 m,vec2 o,float c){
  float f=at(m+o), k=at(m-o);
  bool ahead=f<50.&&abs(f-c)<.22, behind=k<50.&&abs(k-c)<.22;
  if(ahead&&behind) return abs(f-c)>3.*abs(c-k)+.02?c-k:abs(c-k)>3.*abs(f-c)+.02?f-c:(f-k)*.5;
  return ahead?f-c:behind?c-k:0.;
}
/* a band's edge, one pixel soft */
float band(float edge,float v){ float w=fwidth(v)*.8+.004; return smoothstep(edge-w,edge+w,v); }
/* flat bands of one colour, printed dots thickening into the shade, one hard glint */
vec3 comic(vec3 n){
  float l=dot(n,normalize(vec3(-.5,.62,.6))), back=dot(n,normalize(vec3(.62,-.6,.3)));
  vec3 c=mix(flat_*vec3(.66,.58,.72),flat_,band(.28,l));
  c=mix(c,mix(flat_,vec3(1.,.97,.9),.42),band(.78,l));
  c=mix(c,mix(flat_,vec3(1),.3),band(.72,back));
  c=mix(c,vec3(1.,.985,.95),band(.955,l));
  vec2 cell=fract(mat2(.707,-.707,.707,.707)*gl_FragCoord.xy/9.)-.5;
  float shade=clamp((.55-l)*1.1,0.,1.);
  return mix(c,LINE,(1.-band(shade*.56,length(cell)))*step(.02,shade)*.7);
}
void main(){
  /* flat paper in the state's colour, with hard shadows */
  vec3 ground=mix(vec3(.955,.915,.83),flat_,.14);
  vec2 u=vec2(unit)/res;
  /* a room: a wall behind, a floor in front of it, and a hard break where they meet */
  float line_=centre.y*res.y-unit*.62, above=uvv.y*res.y-line_;
  float low=1.-smoothstep(-.6,.6,above);
  ground*=mix(vec3(1.),vec3(.885,.855,.85),low);
  /* one light from the upper left, so one shadow: straight down the wall, then bent along the floor.
     Below the break it reads the shape upwards from the same place, sheared and squashed, so the two
     halves meet at the line. */
  vec2 from=uvv+vec2(-.3,.4)*u;
  if(above<0.){
    float down=-above/res.y;
    from=vec2(uvv.x-.3*u.x-down*res.y/res.x*.85, (line_/res.y)+.4*u.y-down*1.15);
  }
  float cast_=band(.42,thrown(from))*step(0.,from.y);
  vec3 col=mix(ground,ground*vec3(.83,.76,.8),cast_);
  /* an inked outline round the liquid and where tubes cross */
  vec4 t=texture2D(map,uvv);
  float d=t.b>.01?t.r/t.b:99., cover=smoothstep(.38,.62,t.g);
  float wide=.021/perTexel+2.2, around=t.g, step_=0.;
  for(int i=0;i<12;i++){
    float a=float(i)*.5236;
    vec4 s=texture2D(map,uvv+vec2(cos(a),sin(a))*texel*wide);
    around=max(around,s.g);
    if(s.b>.01&&d<50.) step_=max(step_,d-s.r/s.b);
  }
  col=mix(col,LINE,smoothstep(.38,.62,around));
  if(cover>0.&&d<50.){
    /* flat bands show every ripple, so the slope is averaged over five places */
    float k=slope*2.;
    vec2 sum=vec2(slantAt(vec2(0),vec2(k,0),d),slantAt(vec2(0),vec2(0,k),d));
    float held=1.;
    for(int i=0;i<4;i++){
      vec2 o=vec2(i<2?1.:-1.,mod(float(i),2.)<.5?1.:-1.)*slope*.9;
      float near_=at(o);
      if(near_<50.&&abs(near_-d)<.12){ sum+=vec2(slantAt(o,vec2(k,0),near_),slantAt(o,vec2(0,k),near_)); held+=1.; }
    }
    col=mix(col,comic(normalize(vec3(sum/(held*k*perTexel),1.))),cover);
    col=mix(col,LINE,smoothstep(.16,.24,step_)*cover);
  }
  gl_FragColor=vec4(col,1.);
}`
