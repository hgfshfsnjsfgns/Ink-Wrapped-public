// Ink's own picture, as on inkonchain.com: a slow black liquid on white, a lavender edge, a thin ring where it folds.
// The live scenes and the share cards (scripts/posters.mjs) draw it with the same code.
export const LIQUID = `
vec2 grad(vec2 i){vec3 p=fract(vec3(i.xyx)*vec3(.1031,.1030,.0973));p+=dot(p,p.yzx+33.33);return fract((p.xx+p.yz)*p.zy)*2.-1.;}
float noise(vec2 p){vec2 i=floor(p),f=p-i,u=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(dot(grad(i),f),dot(grad(i+vec2(1.,0.)),f-vec2(1.,0.)),u.x),mix(dot(grad(i+vec2(0.,1.)),f-vec2(0.,1.)),dot(grad(i+1.),f-1.),u.x),u.y);}
// x: large shapes bent by themselves. y: the ripple that shows on their edge.
vec2 liquid(vec2 q,float t){
  q+=.7*vec2(noise(q*.7+vec2(t,-t*.6)),noise(q*.7+vec2(7.3-t*.7,2.1+t)));
  return vec2(1.7*noise(q*.62+vec2(t*.3,-t*.2)),.19*noise(q*1.9-t*.5)+.07*noise(q*4.6+t)+.02*noise(q*10.-t));}
// White in the open, lavender against the ink.
vec3 paperOf(float away){float near=exp(-max(0.,away)*8.5);return mix(vec3(.996,.991,1.),vec3(.78,.7,1.),near);}
// A ribbon of light around a fold of the large shapes. level: how deep in the ink; width: half of it, in units of p; px: one pixel in them.
// Returns how much of it is here, then how close to its middle.
vec2 ribbon(vec2 body,float level,float width,float px){float slope=max(length(vec2(dFdx(body.x),dFdy(body.x)))/px,2.),far=abs(body.x+body.y*.5-level)/slope;
  return vec2(1.-smoothstep(width-px,width+px*1.5,far),1.-far/width);}
// Never a flat black: a trace of light moves inside.
vec3 blackOf(vec2 q,float t){return vec3(.05,.05,.053)*(1.+.7*noise(q*.8-t*.4));}
`;
