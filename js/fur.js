// Beards and close-cropped scalps: short fur drawn as stacked shells over the skin.
import * as THREE from 'three'

export const lib = /* glsl */`
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);float r=0.;for(int x=0;x<2;x++)for(int y=0;y<2;y++)for(int z=0;z<2;z++){vec3 o=vec3(x,y,z);vec3 w=mix(1.-f,f,o);vec3 q=i+o;r+=w.x*w.y*w.z*fract(sin(dot(q,vec3(127.1,311.7,74.7)))*43758.5453);}return r;}
float ell(vec3 p,vec3 c,vec3 r){return 1.-length((p-c)/r);}
`
// p is the point on the unshaped body in decimetres, mirrored so x >= 0. Result: 0 none .. 1 full growth.
export const MASKS = {
  beard: /* glsl */`
float jawLine=smoothstep(7.02,6.86,p.y+.22*max(0.,.55-p.x)-.32*max(0.,p.x-.5));
float area=jawLine*smoothstep(-.14,.05,p.y-6.1-.34*max(0.,1.35-p.z))*smoothstep(.32,.62,p.z+.4*max(0.,6.7-p.y));
float side=smoothstep(.6,.72,p.x)*smoothstep(7.4,7.15,p.y)*smoothstep(6.6,6.9,p.y)*smoothstep(.72,.9,p.z);
float lips=smoothstep(.0,.35,ell(p,vec3(0.,6.6,1.55),vec3(.36,.135,.5)));
float nose=smoothstep(6.79,6.85,p.y)*(1.-smoothstep(.16,.3,p.x));
float cheek=smoothstep(.0,.3,ell(p,vec3(.5,7.0,1.4),vec3(.3,.34,.6)));
float stache=smoothstep(.0,.3,ell(p,vec3(.13,6.73,1.55),vec3(.27,.1,.4)))*(1.-lips);
float goat=smoothstep(.0,.25,ell(p,vec3(0.,6.27,1.35),vec3(.26,.26,.6)));
float circle=smoothstep(.0,.2,ell(p,vec3(0.,6.5,1.5),vec3(.4,.42,.7)));
float full=max(area,side)*(1.-cheek*.9);
float m;
if(style<.5)m=full;else if(style<1.5)m=full*.99;else if(style<2.5)m=max(goat*.95,stache);else if(style<3.5)m=stache;
else if(style<4.5)m=circle*area;else if(style<5.5)m=max(side,full*smoothstep(.36,.5,p.x));else if(style<6.5)m=max(side*.7,full*smoothstep(6.42,6.3,p.y+.38*max(0.,p.x-.2)*-1.));else m=goat*smoothstep(.17,.1,p.x);
m*=(1.-lips)*(1.-nose);`,
  scalp: /* glsl */`
float front=7.93+.26*(1.-smoothstep(0.,.75,p.x))*0.+recede*.62*(1.-.55*(1.-smoothstep(.0,.3,p.x))*(1.-smoothstep(.55,1.,recede)));
float hl=smoothstep(front,front+.07,p.y+.05*n3(p*9.)-smoothstep(.55,.0,p.z-.35)*0.);
float sides=smoothstep(.98,.84,p.z+.1*n3(p*7.))*smoothstep(6.55,6.95,p.y+.55*smoothstep(.45,-.3,p.z));
float ear=smoothstep(0.,.25,ell(p,vec3(.86,7.08,.55),vec3(.3,.46,.36)));
float m=max(hl*step(0.,p.y-7.),sides)*(1.-ear);
float crown=length(vec3(p.x,p.y-8.38,p.z-.42)/vec3(.62,.75,.78));
m*=mix(1.,smoothstep(recede*1.35-.2,recede*1.35+.1,crown),smoothstep(.45,.7,recede));`,
}
export const BEARDS = [['full', 'Full'], ['stubble', 'Stubble'], ['goatee', 'Goatee'], ['moustache', 'Moustache'], ['circle', 'Circle'], ['chops', 'Chops'], ['strap', 'Chin strap'], ['soul', 'Chin tuft']]

export function furMaterial(kind, freq) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0, color: 0x222222, alphaToCoverage: true, side: THREE.DoubleSide })
  const u = m.userData.u = { len: { value: 0.01 }, dens: { value: 0.7 }, style: { value: 0 }, recede: { value: 0 }, pattern: { value: 0.5 }, gray: { value: 0 }, freq: { value: freq }, curl: { value: 0.3 } }
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u)
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute float shell;attribute vec3 tpos;uniform float len,curl;varying float vS;varying vec3 vT;varying vec2 vFu;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vS=shell;vT=tpos;vFu=uv;transformed+=normal*(len*shell*mix(1.,.72,shell)+.0006)+vec3(0.,-1.,.12)*len*shell*shell*curl;`)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform float dens,style,recede,pattern,gray,freq,len;varying float vS;varying vec3 vT;varying vec2 vFu;${lib}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 p=vec3(abs(vT.x),vT.yz);${MASKS[kind]}
        vec2 g=vFu*freq;g+=vec2(sin(vS*2.6+n3(vT*6.)*9.),cos(vS*2.2+n3(vT*5.)*9.))*.38*vS;vec2 id=floor(g);float k=h21(id);
        vec2 c=fract(g)-.5+(vec2(h21(id+7.),h21(id+13.))-.5)*.5;
        float grow=clamp(m,0.,1.);
        if(k>dens*grow*1.25||grow<.03)discard;
        float reach=(.45+.55*h21(id+3.))*mix(.35,1.,grow);
        if(vS>reach||length(c)>mix(.5,.2,vS/reach)*mix(.42,1.,smoothstep(.05,.75,grow)))discard;
        float gr=.85*step(h21(id+21.),gray*(.4+.9*smoothstep(6.75,6.2,vT.y)*step(6.,vT.y)+.3*step(vT.y,6.)));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.2,.195,.19),gr)*(.6+.55*vS)*(.75+.5*h21(id+31.));`)
  }
  m.customProgramCacheKey = () => 'fur-' + kind
  return m
}

/** Copy the part of the body inside `box` (template decimetres) into stacked layers sharing the body's skeleton. */
export class Fur {
  constructor(human, kind, inside, shells, freq) {
    const b = human.meshes.get('body'), g = b.geometry, ix = g.userData.full || g.index.array, T = g.attributes.tpos.array
    const keep = [], map = new Map(), src = []
    for (let i = 0; i < ix.length; i += 3) {
      const t = [ix[i], ix[i + 1], ix[i + 2]]
      if (!t.every(v => inside(Math.abs(T[v * 3]), T[v * 3 + 1], T[v * 3 + 2]))) continue
      for (const v of t) { if (!map.has(v)) { map.set(v, src.length); src.push(v) } keep.push(map.get(v)) }
    }
    const n = src.length, G = new THREE.BufferGeometry(); this.src = src; this.shells = shells; this.body = b
    const at = (name, size, A) => { const a = g.attributes[name].array, o = new A(n * shells * size); for (let s = 0; s < shells; s++) for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) o[(s * n + i) * size + k] = a[src[i] * size + k]; G.setAttribute(name, new THREE.BufferAttribute(o, size)) }
    at('position', 3, Float32Array); at('normal', 3, Float32Array); at('uv', 2, Float32Array); at('tpos', 3, Float32Array); at('skinIndex', 4, Uint16Array); at('skinWeight', 4, Float32Array)
    const sh = new Float32Array(n * shells), I = new Uint32Array(keep.length * shells)
    for (let s = 0; s < shells; s++) { sh.fill((s + 1) / shells, s * n, (s + 1) * n); for (let i = 0; i < keep.length; i++) I[s * keep.length + i] = keep[i] + s * n }
    G.setAttribute('shell', new THREE.BufferAttribute(sh, 1)); G.setIndex(new THREE.BufferAttribute(I, 1))
    this.mesh = new THREE.SkinnedMesh(G, furMaterial(kind, freq)); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.name = 'fur.' + kind
    this.mesh.bind(human.skeleton, new THREE.Matrix4()); human.group.add(this.mesh); this.u = this.mesh.material.userData.u; this.fit()
  }
  fit() {
    const g = this.body.geometry.attributes, G = this.mesh.geometry.attributes, n = this.src.length
    for (const name of ['position', 'normal']) { const a = g[name].array, o = G[name].array; for (let s = 0; s < this.shells; s++) for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) o[(s * n + i) * 3 + k] = a[this.src[i] * 3 + k]; G[name].needsUpdate = true }
  }
}
