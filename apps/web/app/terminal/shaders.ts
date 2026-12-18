// React Bits FaultyTerminal, David Haz © 2026. Adapted for dawnproof.
// Application use only; see public/react-bits-license.txt.
export const MAX_CLICKS = 4;
const FONT = [
  ['.###.', '#..##', '#.#.#', '##..#', '.###.'],
  ['..#..', '.##..', '..#..', '..#..', '.###.'],
  ['####.', '....#', '.###.', '#....', '#####'],
  ['####.', '....#', '.###.', '....#', '####.'],
  ['#..#.', '#..#.', '#####', '...#.', '...#.'],
  ['#####', '#....', '####.', '....#', '####.'],
  ['.###.', '#....', '####.', '#...#', '.###.'],
  ['#####', '....#', '...#.', '..#..', '..#..'],
  ['.###.', '#...#', '.###.', '#...#', '.###.'],
  ['.###.', '#...#', '.####', '....#', '.###.'],
  ['.###.', '#...#', '#####', '#...#', '#...#'],
  ['####.', '#...#', '####.', '#...#', '####.'],
  ['.####', '#....', '#....', '#....', '.####'],
  ['####.', '#...#', '#...#', '#...#', '####.'],
  ['#####', '#....', '####.', '#....', '#####'],
  ['#####', '#....', '####.', '#....', '#....'],
  ['.....', '..#..', '.###.', '..#..', '.....'],
  ['.....', '.....', '.###.', '.....', '.....'],
  ['.#...', '..#..', '...#.', '..#..', '.#...'],
  ['....#', '...#.', '..#..', '.#...', '#....'],
  ['.....', '#.#.#', '.###.', '#.#.#', '.....'],
  ['.....', '#####', '.....', '#####', '.....'],
  ['.....', '.....', '.....', '.....', '#####'],
];
const fontBits = FONT.map(
  (rows) => [...rows.join('')].reduce((n, c, i) => (c === '#' ? n + 2 ** i : n), 0) + 'u',
);
export const vertex = `#version 300 es
void main(){
 vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));
 gl_Position=vec4(p*2.0-1.0,0.0,1.0);
}`;
export const cells = `#version 300 es
precision highp float;
precision highp int;
uniform float iTime,uNoiseAmp,uScale,uMouseStrength,uUseMouse,uPageLoadProgress,uUsePageLoadAnimation,uDecay,uFresh,uHover;
uniform vec2 uGridMul,uMouse;
uniform ivec2 uOrigin;
uniform sampler2D uPrev0,uPrev1;
layout(location=0) out vec4 outRings;
layout(location=1) out vec4 outExtra;
float time;
float noise(vec2 p){return sin(p.x*10.0)*sin(p.y*(3.0+sin(time*0.090909)))+0.2;}
mat2 rotate(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float fbm(vec2 p){
 p*=1.1;
 float amp=0.5*uNoiseAmp;
 mat2 modify=rotate(time*0.02);
 float f=amp*noise(p);
 p=modify*p*2.0;
 amp*=0.454545;
 f+=amp*noise(p);
 p=modify*p*2.0;
 amp*=0.454545;
 return f+amp*noise(p);
}
float pattern(vec2 p){
 vec2 q=vec2(fbm(p+vec2(1.0)),fbm(rotate(0.1*time)*p+vec2(1.0)));
 vec2 r=vec2(fbm(rotate(0.1)*q),fbm(q));
 return fbm(p+r);
}
void main(){
 time=iTime*0.333333;
 ivec2 texel=ivec2(gl_FragCoord.xy);
 vec2 s=vec2(texel+uOrigin)/(uGridMul*15.0);
 float intensity=pattern(s*0.1)*1.3-0.03;
 float lift=0.0,strike=0.0;
 if(uUseMouse>0.5){
   float distToMouse=distance(s,uMouse*uScale);
   lift=exp(-distToMouse*8.0)*uMouseStrength*10.0;
   intensity+=lift;
   intensity+=sin(distToMouse*20.0-iTime*5.0)*0.1*lift;
 }
 if(uUsePageLoadAnimation>0.5){
   float cellRandom=fract(sin(dot(s,vec2(12.9898,78.233)))*43758.5453);
   float cellProgress=clamp((uPageLoadProgress-cellRandom*0.8)/0.2,0.0,1.0);
   intensity*=smoothstep(0.0,1.0,cellProgress);
   strike=sin(3.14159265*cellProgress)*step(0.1,intensity);
 }
 vec4 on0=step(vec4(0.1),intensity-vec4(0.0,1.0,2.0,4.0)*0.0625);
 vec2 on1=step(vec2(0.1),intensity-vec2(5.0,8.0)*0.0625);
 float level=clamp((intensity-0.1)/0.6,0.0,1.0);
 float heat=max(clamp(lift/3.0,0.0,1.0)*uHover,strike);
 vec4 prev0=texelFetch(uPrev0,texel,0)*(1.0-uFresh);
 vec4 prev1=texelFetch(uPrev1,texel,0)*(1.0-uFresh);
 vec4 fade0=max(prev0*uDecay-1.0/255.0,0.0);
 vec4 fade1=max(prev1*uDecay-1.0/255.0,0.0);
 outRings=max(on0,fade0);
 outExtra=vec4(max(on1,fade1.xy),max(level,fade1.z),max(heat,fade1.w));
}`;
export const display = `#version 300 es
precision highp float;
precision highp int;
uniform float iTime,uScale,uDigitSize,uScanlineIntensity,uGlitchAmount,uFlickerAmount,uChromaticAberration,uDither,uCurvature,uBrightness,uLightMode,uGlow,uScramble,uMouseGlow,uVignette,uClickSeconds,uClock;
uniform vec3 iResolution,uTint;
uniform vec2 uGridMul;
uniform sampler2D uRings0,uRings1;
uniform ivec2 uOrigin,uCellCount;
uniform int uGlyphs,uClickMode;
uniform vec4 uClicks[${MAX_CLICKS}];
out vec4 outColor;
const uint FONT[${fontBits.length}]=uint[${fontBits.length}](${fontBits.join(',')});
float time,clickTear,clickSplit,pixelHeat;
float hash21(vec2 p){p=fract(p*234.56);p+=dot(p,p+34.56);return fract(p.x*p.y);}
float hashCell(vec2 p){vec3 q=fract(vec3(p.xyx)*0.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
ivec2 cellTexel(vec2 cell){return clamp(ivec2(cell)-uOrigin,ivec2(0),uCellCount-1);}
float ringValue(float n,vec4 r0,vec4 r1){
 if(n<0.5)return r0.x;
 if(n<1.5)return r0.y;
 if(n<2.5)return r0.z;
 if(n<4.5)return r0.w;
 if(n<5.5)return r1.x;
 return r1.y;
}
float digit(vec2 p){
 vec2 grid=uGridMul*15.0,cell=floor(p*grid);
 ivec2 texel=cellTexel(cell);
 vec4 r0=texelFetch(uRings0,texel,0),r1=texelFetch(uRings1,texel,0);
 float boost=1.0+r1.w*uMouseGlow*1.3;
 pixelHeat=max(pixelHeat,r1.w);
 p=fract(p*grid)*uDigitSize;
 float px5=p.x*5.0,py5=(1.0-p.y)*5.0;
 float x=fract(px5),y=fract(py5),i=floor(py5)-2.0,j=floor(px5)-2.0;
 float inside=step(0.0,p.x)*step(p.x,1.0)*step(0.0,p.y)*step(p.y,1.0);
 if(uGlyphs==2){
   float epoch=floor(iTime*(1.2+r1.w*uScramble*18.0)+hashCell(cell*1.37+4.1)*7.0);
   float pick=hashCell(cell+vec2(epoch*0.731,epoch*1.913));
   uint glyph=FONT[int(min(pick*float(FONT.length()),float(FONT.length())-1.0))];
   int bit=int(i+2.0)*5+int(j+2.0);
   float lit=float((glyph>>uint(clamp(bit,0,24)))&1u);
   return inside*lit*max(r0.x,r1.z)*(0.35+0.65*r1.z)*boost*(0.2+y*0.8)*(0.75+x*0.25);
 }
 float on=ringValue(i*i+j*j,r0,r1);
 if(uGlyphs==1){
   vec2 d=vec2(x,y)-0.5;
   float radius=0.36+0.06*on,edge=fwidth(px5)*0.75;
   float led=1.0-smoothstep(radius-edge,radius+edge,length(d));
   return inside*on*led*boost*(0.55+0.45*(1.0-length(d)/0.5));
 }
 return inside*on*(0.2+y*0.8)*(0.75+x*0.25)*boost;
}
float displace(vec2 look){
 float y=look.y-mod(iTime*0.25,1.0);
 float window=1.0/(1.0+50.0*y*y);
 float enabled=step(0.8,sin(iTime+4.0*cos(iTime*2.0)))*uFlickerAmount;
 return sin(look.y*20.0+iTime)*0.0125*enabled*(1.0+cos(iTime*60.0))*window;
}
vec2 getLight(vec2 p){
 float bar=(step(mod(p.y+time*20.0,1.0),0.2)*0.4+1.0)*uScanlineIntensity;
 p.x+=displace(p)*uGlitchAmount+clickTear;
 float middle=digit(p),sum=0.0;
 for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++)sum+=digit(p+vec2(x,y)*0.002);
 return vec2(0.9*middle,sum*0.1*bar);
}
float glowAt(vec2 p){
 vec2 grid=uGridMul*15.0,cell=floor(p*grid),cellPx=iResolution.xy/(uScale*grid);
 float sigma=0.5*min(cellPx.x,cellPx.y);
 float center=0.5*min(1.0,1.0/max(uDigitSize,0.001));
 float total=0.0;
 for(int oy=-1;oy<=1;oy++)for(int ox=-1;ox<=1;ox++){
   vec2 c=cell+vec2(ox,oy);
   ivec2 texel=cellTexel(c);
   vec4 r0=texelFetch(uRings0,texel,0),r1=texelFetch(uRings1,texel,0);
   float emission=uGlyphs==2?max(r0.x,r1.z)*(0.35+0.65*r1.z)*0.45:
     (r0.x+4.0*(r0.y+r0.z+r0.w+r1.y)+8.0*r1.x)/25.0;
   emission*=1.0+r1.w*uMouseGlow*1.6;
   vec2 d=(p-(c+center)/grid)*iResolution.xy/uScale;
   total+=emission*exp(-dot(d,d)/(2.0*sigma*sigma));
 }
 return total;
}
void main(){
 time=iTime*0.333333;
 vec2 uv=gl_FragCoord.xy/iResolution.xy;
 if(uCurvature!=0.0){vec2 c=uv*2.0-1.0;c*=1.0+uCurvature*dot(c,c);uv=c*0.5+0.5;}
 clickTear=0.0;clickSplit=0.0;
 if(uClickMode>0)for(int k=0;k<${MAX_CLICKS};k++){
   vec4 click=uClicks[k];
   float age=uClock-click.z;
   if(click.w<=0.0||age<0.0||age>uClickSeconds)continue;
   float life=age/uClickSeconds,envelope=(1.0-life)*(1.0-life);
   if(uClickMode==1){
     float tick=floor(age*30.0);
     float bands=14.0+26.0*hashCell(vec2(click.z,tick*0.37));
     float row=floor(uv.y*bands);
     float torn=step(0.42,hashCell(vec2(row+tick*7.0,click.z*17.0)));
     float reach=exp(-abs(uv.y-click.y)*2.5);
     float shift=(hashCell(vec2(row*1.7+tick,click.z))-0.5)*0.22;
     clickTear+=shift*torn*envelope*reach;
     clickSplit=max(clickSplit,envelope*reach*(0.4+0.6*torn));
   }else{
     vec2 aspect=vec2(iResolution.x/iResolution.y,1.0);
     vec2 delta=(uv-click.xy)*aspect;
     float dist=length(delta),front=age*1.6;
     float band=exp(-pow((dist-front)/0.18,2.0));
     float wave=sin((dist-front)*40.0)*band;
     uv+=delta/aspect*wave*0.05*envelope;
     clickSplit=max(clickSplit,envelope*band);
   }
 }
 vec2 p=uv*uScale;
 pixelHeat=0.0;
 vec2 lightG=getLight(p);
 float heat=pixelHeat;
 vec2 lightR=lightG,lightB=lightG;
 float split=uChromaticAberration+clickSplit*6.0;
 if(split!=0.0){
   vec2 ca=vec2(split)/iResolution.xy;
   lightR=getLight(p+ca);lightB=getLight(p-ca);
 }
 if(uGlow>0.0){
   float bloom=uGlow*0.2*glowAt(p);
   lightR.y+=bloom;lightG.y+=bloom;lightB.y+=bloom;
 }
 vec3 core=vec3(lightR.x,lightG.x,lightB.x),halo=vec3(lightR.y,lightG.y,lightB.y);
 vec3 raw=core+halo,luma=vec3(0.2126,0.7152,0.0722);
 float peak=max(uTint.r,max(uTint.g,uTint.b)),phosphor=clamp(uGlow,0.0,1.0);
 vec3 vividTint=clamp(mix(vec3(dot(uTint,luma)),uTint,1.0+0.8*phosphor),0.0,1.0);
 vec3 coreTint=mix(uTint,vec3(peak),phosphor*0.45*smoothstep(0.45,0.9,core));
 vec3 col=core*coreTint+halo*vividTint;
 col+=(vec3(1.0)-uTint)*min(raw,vec3(1.0))*heat*uMouseGlow*0.6;
 col*=uBrightness;
 if(uVignette>0.0){
   float edge=0.04+0.22*uVignette;
   vec2 fade=smoothstep(vec2(0.0),vec2(edge),uv)*smoothstep(vec2(0.0),vec2(edge),1.0-uv);
   float mask=fade.x*fade.y;
   mask=mask*mask*(3.0-2.0*mask);
   float keep=mix(1.0,mask,clamp(uVignette*1.5,0.0,1.0));
   col*=keep;core*=keep;halo*=keep;
 }
 if(uLightMode>0.5){
   float lum=dot(uTint,luma);
   vec3 hue=uTint/max(peak,0.0001);
   vec3 vivid=clamp(mix(vec3(dot(hue,luma)),hue,1.6),0.0,1.0);
   vivid=clamp(vivid*(0.3/max(dot(vivid,luma),0.0001)),0.0,1.0);
   vec3 ink=mix(uTint,vivid,smoothstep(0.3,0.6,lum));
   vec3 cover=(core*1.15+halo*0.4)*uBrightness*(1.0+heat*uMouseGlow*0.4);
   if(uDither>0.0)cover+=(hash21(gl_FragCoord.xy)-0.5)*(uDither*0.003922);
   cover=clamp(cover,0.0,0.94);
   float alpha=max(cover.r,max(cover.g,cover.b));
   outColor=vec4(alpha-cover*(1.0-ink),alpha);return;
 }
 if(uDither>0.0)col+=(hash21(gl_FragCoord.xy)-0.5)*(uDither*0.003922);
 col=clamp(col,0.0,1.0);
 outColor=vec4(col,max(col.r,max(col.g,col.b)));
}`;
