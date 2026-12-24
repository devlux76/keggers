// Clothes: MakeHuman's fitted garments, with a fabric shader for colour, weave and pattern.
import * as THREE from 'three'

export const GARMENTS = {
  tee: { label: 'T-Shirt', slot: 'top', color: '#6d6d70', fabric: 'cotton' },
  tank: { label: 'Tank Top', slot: 'top', color: '#17171a', fabric: 'cotton' },
  longsleeve: { label: 'Long Sleeve', slot: 'top', color: '#1c2340', fabric: 'knit' },
  oxford: { label: 'Oxford Shirt', slot: 'top', color: '#8fa9cf', fabric: 'cotton' },
  puffer: { label: 'Jacket', slot: 'top', color: '#5a4a34', fabric: 'cotton' },
  suitjacket: { label: 'Suit & Tie', slot: 'top', color: '#1d2436', fabric: 'wool', keep: true },
  hoodie: { label: 'Hoodie', slot: 'top', color: '#26262a', fabric: 'knit' },
  sweater: { label: 'Sweater', slot: 'top', color: '#1b2340', fabric: 'knit' },
  fittedtee: { label: 'Fitted Tee', slot: 'top', color: '#7a2a2a', fabric: 'cotton' },
  croptop: { label: 'Crop Top', slot: 'top', color: '#26262a', fabric: 'cotton' },
  blouse: { label: 'Blouse', slot: 'top', color: '#532a5e', fabric: 'cotton', keep: true },
  jeans: { label: 'Jeans', slot: 'bottom', color: '#2d4468', fabric: 'denim', keep: true },
  slacks: { label: 'Slacks', slot: 'bottom', color: '#26262a', fabric: 'wool' },
  joggers: { label: 'Lounge Pants', slot: 'bottom', color: '#232a40', fabric: 'cotton' },
  gymshorts: { label: 'Gym Shorts', slot: 'bottom', color: '#2b2c30', fabric: 'cotton' },
  slimjeans: { label: 'Slim Jeans', slot: 'bottom', color: '#2d4468', fabric: 'denim', keep: true },
  leggings: { label: 'Leggings', slot: 'bottom', color: '#1b1b20', fabric: 'cotton' },
  shortshorts: { label: 'Denim Shorts', slot: 'bottom', color: '#4a6a98', fabric: 'denim', keep: true },
  skirt: { label: 'Skirt', slot: 'bottom', color: '#2a2c30', fabric: 'wool' },
  denim: { label: 'Denim Set', slot: 'full', color: '#3d5170', fabric: 'denim', keep: true },
  overalls: { label: 'Overalls', slot: 'full', color: '#3a5a92', fabric: 'denim', keep: true },
  shoes1: { label: 'Brown Leather', slot: 'feet', keep: true }, shoes3: { label: 'Black Boots', slot: 'feet', keep: true }, shoes4: { label: 'Black Oxfords', slot: 'feet', keep: true },
  shoes5: { label: 'White Sneakers', slot: 'feet', keep: true }, shoes6: { label: 'Blue Sneakers', slot: 'feet', keep: true }, shoes2: { label: 'Camo', slot: 'feet', keep: true },
  fedora: { label: 'Fedora', slot: 'hat', keep: true }, fedoracocked: { label: 'Cocked Fedora', slot: 'hat', keep: true },
  boxers: { label: 'Boxers', slot: 'under', color: '#1d1e24', fabric: 'cotton' },
}
export const FABRICS = ['cotton', 'denim', 'wool', 'knit', 'silk', 'leather']
export const PATTERNS = ['none', 'plaid', 'stripes', 'pinstripe', 'dots', 'camo', 'candycane']
const FAB = { cotton: [0.85, 0.3], denim: [0.9, 0.55], wool: [0.95, 0.4], knit: [1, 1], silk: [0.34, 0.05], leather: [0.42, 0.5] }

export function clothMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.85, sheen: 0.25, sheenRoughness: 0.6, side: THREE.DoubleSide })
  const u = m.userData.u = { tint: { value: new THREE.Color() }, keep: { value: 0 }, avg: { value: 0.6 }, fab: { value: 0 }, pat: { value: 0 }, pscale: { value: 1 }, pcol: { value: new THREE.Color('#d9d2c4') }, rel: { value: 0.3 } }
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u)
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 tpos;varying vec3 vT;varying vec3 vTn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvT=tpos;vTn=normal;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */`#include <common>
      varying vec3 vT,vTn;uniform vec3 tint,pcol;uniform float keep,avg,fab,pat,pscale,rel;
      float ch(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*45758.5);}
      float cn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(ch(i),ch(i+vec2(1,0)),f.x),mix(ch(i+vec2(0,1)),ch(i+vec2(1,1)),f.x),f.y);}
      vec2 along(){vec3 n=abs(vTn);float r=atan(vT.x,vT.z+.3);return vec2(n.z>n.x?vT.x:vT.z*sign(vT.x)+vT.x,vT.y);}
      float weave(vec2 q){if(fab<.5)return sin(q.x*150.)*sin(q.y*150.);if(fab<1.5)return sin((q.x+q.y)*110.)*.8+ch(floor(q*90.))*.5;if(fab<2.5)return cn(q*60.)*2.-1.;
        if(fab<3.5){vec2 k=q*vec2(26.,20.);k.y+=abs(fract(k.x)-.5)*.9;return sin(k.y*6.28)*.7+cos(k.x*6.28)*.5;}if(fab<4.5)return 0.;return (cn(q*22.)+cn(q*47.)*.5)*1.6-1.2;}`)
      .replace('#include <map_fragment>', /* glsl */`
      vec3 tx=vec3(1.);
      #ifdef USE_MAP
        tx=texture2D(map,vMapUv).rgb;
      #endif
      float lum=dot(tx,vec3(.3,.59,.11))/avg;vec3 col=tint*mix(1.,lum,.9);vec2 q=along();vec2 w=q*pscale*2.2;
      float fadeW=1.-smoothstep(.12,.5,length(fwidth(q))*40.);
      if(pat>.5){float a=0.;
        if(pat<1.5){vec2 f=fract(w*.9);float bx=step(.62,f.x),by=step(.62,f.y);col=mix(col,col*.35,bx*.5);col=mix(col,col*.35,by*.5);a=max(step(abs(f.x-.3),.022),step(abs(f.y-.3),.022))*.65;}
        else if(pat<2.5)a=step(.5,fract(w.y*1.2));else if(pat<3.5)a=step(.94,fract(w.x*3.))*.7;
        else if(pat<4.5){vec2 f=fract(w*2.)-.5;a=1.-smoothstep(.2,.24,length(f));}
        else if(pat<5.5){float n=cn(w*1.7)+.5*cn(w*3.9);col=mix(col,col*.38,smoothstep(.72,.76,n));float n2=cn(w*2.1+9.);a=smoothstep(.66,.7,n2)*.45;}
        else a=step(.5,fract((w.x+w.y)*1.1));
        col=mix(col,pcol*mix(1.,lum,.8),a);}
      col*=1.+weave(q)*.06*fadeW*step(.01,rel);
      diffuseColor.rgb=mix(col,tx,keep);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {float hh=weave(along())*rel*fadeW*.00022;vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);vec3 r1=cross(dy,normal),r2=cross(normal,dx);float dt=dot(dx,r1);
       if(abs(dt)>1e-12&&keep<.5){vec3 gr=sign(dt)*(dFdx(hh)*r1+dFdy(hh)*r2);normal=normalize(abs(dt)*normal-gr);}}`)
  }
  return m
}
export function styleCloth(m, id, o, avg) {
  const g = GARMENTS[id], u = m.userData.u, f = o.fabric || g.fabric || 'cotton'
  u.tint.value.set(o.color || g.color || '#888888'); u.keep.value = g.keep && !o.color && (!o.pattern || o.pattern === 'none') ? 1 : 0
  u.fab.value = FABRICS.indexOf(f); u.pat.value = PATTERNS.indexOf(o.pattern || 'none'); u.pscale.value = 0.35 + (o.scale ?? 0.4) * 2.2; u.rel.value = FAB[f][1]; u.avg.value = avg
  if (o.pattern === 'candycane') u.pcol.value.set('#f4f1ec'); else u.pcol.value.set(o.pcolor || '#d9d2c4')
  m.roughness = o.roughness ?? FAB[f][0]; m.sheen = f === 'silk' ? 0.8 : f === 'leather' ? 0 : 0.25; m.sheenColor.copy(u.tint.value).lerp(new THREE.Color(1, 1, 1), 0.3)
  m.clearcoat = f === 'leather' ? 0.25 : 0; m.clearcoatRoughness = 0.5
}
