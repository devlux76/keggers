// The skin is one picture, composed on the GPU in the body's own UV layout: real skin photos blended
// by age and tone, then skin conditions, tattoos and airbrush paint. Every layer is placed by where a
// point sits on the unshaped body (tpos, decimetres), so nothing slides, mirrors or shows seams.
import * as THREE from 'three'
import { lib, MASKS, BEARDS } from './fur.js'

export const SIZE = 2048
export const SPOTS = { // port-wine stain places: centre and reach on the unshaped body
  'Forehead (left)': [0.36, 7.85, 1.3, 0.5], 'Forehead (right)': [-0.36, 7.85, 1.3, 0.5], 'Cheek (left)': [0.52, 6.85, 1.2, 0.5], 'Cheek (right)': [-0.52, 6.85, 1.2, 0.5],
  'Neck': [0.4, 6.0, 0.6, 0.65], 'Chest': [0.8, 4.4, 1.3, 1.1], 'Back': [-0.7, 4.2, -0.9, 1.5], 'Left arm': [2.4, 4.4, 0.2, 1.3], 'Right leg': [-1.4, -1.6, 0.6, 1.8],
}
// What each photo set averages to is evened out to these tones, light to deep (sRGB).
const RAMP = [[238, 201, 180], [222, 177, 148], [198, 148, 113], [160, 110, 78], [122, 84, 60], [80, 56, 44]]

const noise = /* glsl */`
float h31(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float vn(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
 return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}
${lib}
float beardAt(vec3 p,float style){${MASKS.beard}return m;}
float scalpAt(vec3 p,float recede){${MASKS.scalp}return m;}
float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*vn(p);p=p*2.03+7.1;a*=.5;}return s;}
float dots(vec3 p,float r,float keep){vec3 c=floor(p);float m=0.;for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)for(int z=-1;z<=1;z++){
 vec3 g=c+vec3(x,y,z);float k=h31(g+.5);if(k>keep)continue;vec3 o=vec3(h31(g+3.1),h31(g+5.7),h31(g+9.2));float s=r*(.45+.9*h31(g+1.3));
 m=max(m,1.-smoothstep(s*.45,s,length(p-g-o)));}return m;}`
const vert = /* glsl */`attribute vec3 tpos;attribute vec3 tnor;uniform vec2 jit;varying vec3 vP;varying vec3 vN;varying vec2 vU;
void main(){vP=tpos;vN=tnor;vU=uv;gl_Position=vec4(uv*2.-1.+jit*2.,0.,1.);}`
const J8 = [[2, 0], [-2, 0], [0, 2], [0, -2], [1.5, 1.5], [-1.5, 1.5], [1.5, -1.5], [-1.5, -1.5], [0, 0]].map(a => new THREE.Vector2(a[0] / SIZE, a[1] / SIZE))

export class Skin {
  constructor(renderer, body, loadTexture) {
    this.r = renderer; this.load = loadTexture
    const g = new THREE.BufferGeometry()
    const src = body.geometry
    g.setAttribute('position', src.attributes.tpos); g.setAttribute('uv', src.attributes.uv); g.setAttribute('tpos', src.attributes.tpos)
    g.setAttribute('tnor', new THREE.BufferAttribute(templateNormals(body), 3))
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(src.userData.full || src.index.array), 1))
    this.tnor = g.attributes.tnor.array
    this.scene = new THREE.Scene(); this.cam = new THREE.Camera()
    this.quad = new THREE.Mesh(g); this.quad.frustumCulled = false; this.scene.add(this.quad)
    const rt = mip => new THREE.WebGLRenderTarget(SIZE, SIZE, { depthBuffer: false, generateMipmaps: mip, minFilter: mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, anisotropy: 4 })
    this.out = rt(true); this.paint = rt(false); this.stroke = rt(false); this.tattoo = rt(false); this.spare = rt(false)
    for (const t of [this.paint, this.stroke, this.tattoo, this.spare]) this.clear(t)
    const base = { vertexShader: vert, depthTest: false, depthWrite: false, side: THREE.DoubleSide }
    this.mat = new THREE.ShaderMaterial({ ...base, uniforms: {
      jit: { value: J8[8] }, a0: { value: null }, a1: { value: null }, b0: { value: null }, b1: { value: null }, gA0: { value: new THREE.Vector3(1, 1, 1) }, gA1: { value: new THREE.Vector3(1, 1, 1) }, gB0: { value: new THREE.Vector3(1, 1, 1) }, gB1: { value: new THREE.Vector3(1, 1, 1) },
      mAge: { value: 0 }, mTone: { value: 0 }, port: { value: 0 }, portAt: { value: new THREE.Vector4() }, vit: { value: 0 }, freckle: { value: 0 }, spots: { value: 0 }, red: { value: 0 }, bodyHair: { value: 0 }, hairWide: { value: .4 }, beardU: { value: new THREE.Vector2() }, scalpU: { value: new THREE.Vector2() }, hairCol: { value: new THREE.Vector3(.1,.08,.06) }, light: { value: new THREE.Vector3(1, .9, .8) }, deep: { value: 0 },
      tPaint: { value: this.paint.texture }, tStroke: { value: this.stroke.texture }, tTat: { value: this.tattoo.texture }, sCol: { value: new THREE.Vector3() }, sOp: { value: 0 }, sErase: { value: 0 },
    }, fragmentShader: /* glsl */`varying vec3 vP,vN;varying vec2 vU;uniform sampler2D a0,a1,b0,b1,tPaint,tStroke,tTat;uniform vec3 gA0,gA1,gB0,gB1,light,sCol,hairCol;uniform vec4 portAt;uniform vec2 beardU,scalpU;
      uniform float mAge,mTone,port,vit,freckle,spots,red,deep,bodyHair,hairWide,sOp,sErase;${noise}
      void main(){
        vec3 c=mix(mix(texture2D(a0,vU).rgb*gA0,texture2D(a1,vU).rgb*gA1,mAge),mix(texture2D(b0,vU).rgb*gB0,texture2D(b1,vU).rgb*gB1,mAge),mTone);
        float face=smoothstep(6.,6.4,vP.y);
        float rosy=exp(-pow(length((vec3(abs(vP.x),vP.y,vP.z)-vec3(.48,6.85,1.3))/vec3(.34,.3,.5)),2.))+exp(-pow(length((vP-vec3(0.,6.95,1.62))/vec3(.16,.2,.2)),2.));
        c=mix(c,c*vec3(1.12,.74,.72),clamp(red*rosy*.8*face,0.,1.));
        float sun=clamp(face+smoothstep(1.4,2.,abs(vP.x))*smoothstep(0.,1.,vP.y),0.,1.)*.75+smoothstep(4.,5.4,vP.y)*.35;
        c=mix(c,c*mix(vec3(.66,.47,.36),vec3(.6,.52,.5),deep),dots(vP*11.,.3,freckle*.75)*clamp(sun,0.,1.)*min(1.,freckle*4.)*.75);
        c=mix(c,c*vec3(.58,.43,.34),dots(vP*3.4+2.,.32,spots*.42)*min(1.,spots*4.)*.7*(.55+.45*vn(vP*20.)));
        vec3 q=vec3(abs(vP.x)+.05*vP.x,vP.y,vP.z);float v=fbm(q*1.15+3.);float edge=mix(.86,.36,vit);
        c=mix(c,light*(.93+.14*vn(vP*9.)),smoothstep(edge,edge+.02,v+.03*vn(vP*14.))*step(.001,vit)*.92);
        float d=length(vP-portAt.xyz)/portAt.w+(fbm(vP*2.6)-.5)*1.1+(vn(vP*13.)-.5)*.16;
        c=mix(c,c*mix(vec3(.82,.42,.50),vec3(.6,.4,.52),deep)*(.86+.28*vn(vP*8.)),(1.-smoothstep(.7,.86,d))*port);
        // Body hair: fine strokes lying down the body, thick on the chest and belly line, light on arms and legs.
        vec3 h=vec3(abs(vP.x),vP.yz);float front=smoothstep(.1,.7,vP.z);
        float chest=smoothstep(0.,.6,1.-length((h-vec3(.45+.35*hairWide,4.2,1.4))/vec3(.8+.55*hairWide,1.+.3*hairWide,1.2)))*front;
        float line=smoothstep(.3+.8*hairWide,0.,h.x)*smoothstep(-.4,.8,h.y)*smoothstep(4.8,3.6,h.y)*front*.75;
        float arm=smoothstep(2.7,3.4,h.x)*smoothstep(4.35,3.9,h.x)*step(0.,h.y)*.5,leg=smoothstep(-.6,-2.2,h.y)*smoothstep(-7.3,-6.5,h.y)*.55;
        float hm=max(max(chest,line),max(arm,leg))*bodyHair*(1.-smoothstep(.24,.12,length(h-vec3(.91,3.8,1.57))));
        vec3 hq=vec3(vP.x+.05*sin(vP.y*7.)+.12*vn(vP*4.),vP.y,vP.z+.1*vn(vP*4.+9.));
        float st=.5*vn(hq*vec3(44.,8.,44.))+.5*vn(hq.zyx*vec3(61.,10.,61.)+4.);
        c=mix(c,hairCol,smoothstep(.74-.34*hm,.98-.3*hm,st)*min(1.,hm*2.5)*.62+hm*.16);
        // Shade the skin under the beard and scalp hair, so the strands have something to sit in.
        float bd=beardAt(h,beardU.x),sd=scalpAt(h,scalpU.x);
        c=mix(c,hairCol*1.15,clamp(max(smoothstep(.05,.8,bd)*step(6.02,h.y)*beardU.y,sd*scalpU.y)*(.78+.3*vn(vP*vec3(60.,26.,60.))),0.,1.));
        vec4 t=texture2D(tTat,vU);c=c*(1.-t.a)+t.rgb*c*1.05+t.rgb*(1.-0.)*.0+t.rgb*.55*(1.-c);
        vec4 p=texture2D(tPaint,vU);float s=texture2D(tStroke,vU).r*sOp;
        if(sErase>.5)p*=1.-s;else p=vec4(sCol*s,s)+p*(1.-s);
        c=c*(1.-p.a)+p.rgb*(.82+.18*dot(c,vec3(.333))/.6);
        gl_FragColor=vec4(clamp(c,0.,1.),1.);}` })
    this.brush = new THREE.ShaderMaterial({ ...base, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: { jit: { value: J8[8] }, at: { value: new THREE.Vector3() }, to: { value: new THREE.Vector3() }, n: { value: new THREE.Vector3() }, rad: { value: 0.2 }, soft: { value: 0.6 } },
      fragmentShader: `varying vec3 vP,vN;uniform vec3 at,to,n;uniform float rad,soft;void main(){vec3 e=to-at;float t=clamp(dot(vP-at,e)/max(dot(e,e),1e-6),0.,1.);
      float d=length(vP-at-e*t)/rad;float a=(1.-smoothstep(1.-soft,1.,d))*smoothstep(-.1,.25,dot(normalize(vN),n));if(a<.004)discard;gl_FragColor=vec4(a);}` })
    this.merge = new THREE.ShaderMaterial({ ...base, uniforms: { jit: { value: J8[8] }, tP: { value: null }, tS: this.mat.uniforms.tStroke, sCol: this.mat.uniforms.sCol, sOp: this.mat.uniforms.sOp, sErase: this.mat.uniforms.sErase, img: { value: null }, useImg: { value: 0 } },
      fragmentShader: `varying vec2 vU;uniform sampler2D tP,tS,img;uniform vec3 sCol;uniform float sOp,sErase,useImg;void main(){if(useImg>.5){vec4 i=texture2D(img,vU);gl_FragColor=vec4(i.rgb*i.a,i.a);return;}
      vec4 p=texture2D(tP,vU);float s=texture2D(tS,vU).r*sOp;gl_FragColor=sErase>.5?p*(1.-s):vec4(sCol*s,s)+p*(1.-s);}` })
    this.ink = new THREE.ShaderMaterial({ ...base, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { jit: { value: J8[8] }, img: { value: null }, at: { value: new THREE.Vector3() }, n: { value: new THREE.Vector3() }, ax: { value: new THREE.Vector3() }, c0: { value: new THREE.Vector3() }, R: { value: 1 }, size: { value: 1 }, rot: { value: 0 }, op: { value: 1 }, wrap: { value: 1 } },
      fragmentShader: /* glsl */`varying vec3 vP,vN;uniform sampler2D img;uniform vec3 at,n,ax,c0;uniform float R,size,rot,op,wrap;void main(){
      vec3 side=normalize(cross(ax,n));vec3 d=vP-at;vec2 q;float ok;
      if(wrap>.5){vec3 r=vP-c0;r-=ax*dot(r,ax);float th=atan(dot(r,side),dot(r,n));q=vec2(th*R,dot(d,ax));ok=step(length(r),R*2.2)*step(-.55,dot(normalize(vN),normalize(r)));}
      else{q=vec2(dot(d,side),dot(d,ax-n*dot(ax,n)));ok=step(.05,dot(normalize(vN),n))*step(abs(dot(d,n)),size*.8);}
      float s=sin(rot),c=cos(rot);q=mat2(c,-s,s,c)*q/size+.5;if(ok<.5||q.x<0.||q.y<0.||q.x>1.||q.y>1.)discard;vec4 t=texture2D(img,q);float a=t.a*op;gl_FragColor=vec4(t.rgb*a,a);}` })
    this.tex = new Map(); this.gain = new Map(); this.key = ''
    this.uv = src.attributes.uv.array; this.tp = src.attributes.tpos.array
  }
  clear(t) { const c = new THREE.Color(); this.r.getClearColor(c); const a = this.r.getClearAlpha(); this.r.setRenderTarget(t); this.r.setClearColor(0, 0); this.r.clear(); this.r.setRenderTarget(null); this.r.setClearColor(c, a) }
  pass(material, target, jits = J8) {
    this.quad.material = material
    const auto = this.r.autoClear; this.r.autoClear = false; this.r.setRenderTarget(target)
    for (const v of jits) { material.uniforms.jit.value = v; this.r.render(this.scene, this.cam) }
    this.r.setRenderTarget(null); this.r.autoClear = auto
  }
  async photo(name) {
    if (!this.tex.has(name)) this.tex.set(name, this.load(name).then(t => {
      t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true
      // Average colour over the trunk, to even the photo sets out.
      const c = document.createElement('canvas'); c.width = c.height = 128
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(t.image, 0, 0, 128, 128)
      const d = x.getImageData(0, 0, 128, 128).data, s = [0, 0, 0]; let n = 0
      for (let i = 0; i < this.uv.length / 2; i += 3) { const y = this.tp[i * 3 + 1]; if (y < 2 || y > 5) continue; const o = ((127 - Math.floor(this.uv[i * 2 + 1] * 127)) * 128 + Math.floor(this.uv[i * 2] * 127)) * 4; s[0] += d[o]; s[1] += d[o + 1]; s[2] += d[o + 2]; n++ }
      this.gain.set(name, s.map(v => v / n)); return t
    }))
    return this.tex.get(name)
  }
  toneColor(t) { const x = t * (RAMP.length - 1), i = Math.min(RAMP.length - 2, Math.floor(x)), f = x - i; return RAMP[i].map((v, k) => v + (RAMP[i + 1][k] - v) * f) }

  /** Bring the blend up to date with the character, loading photos when the mix changes. */
  async set(s) {
    const ages = s.age < 45 ? ['young', 'middleage', Math.max(0, (s.age - 25) / 20)] : ['middleage', 'old', Math.min(1, (s.age - 45) / 27)]
    const t = s.tone, tones = t < 0.45 ? ['caucasian', 'asian', t / 0.45] : ['asian', 'african', Math.min(1, (t - 0.45) / 0.3)]
    const names = [tones[0], tones[1]].flatMap(r => [ages[0], ages[1]].map(a => `skin_${a}_${r}_${s.curves > 0.5 ? 'female' : 'male'}`))
    const key = names.join(); this.key = key
    const ph = await Promise.all(names.map(n => this.photo(n)))
    if (this.key !== key) return false
    const u = this.mat.uniforms, want = this.toneColor(t), warm = (s.warmth - 0.5) * 0.16
    want[0] *= 1 + warm * .5; want[2] *= 1 - warm
    ;['a0', 'a1', 'b0', 'b1'].forEach((k, i) => { u[k].value = ph[i]; const g = this.gain.get(names[i]); u[['gA0', 'gA1', 'gB0', 'gB1'][i]].value.set(want[0] / g[0], want[1] / g[1], want[2] / g[2]) })
    u.mAge.value = ages[2]; u.mTone.value = tones[2]; u.deep.value = Math.max(0, t - 0.4) / 0.6
    const c = s.conditions; u.port.value = c.port; u.vit.value = c.vitiligo; u.freckle.value = c.freckles; u.spots.value = c.ageSpots; u.red.value = c.rosy; u.bodyHair.value = s.hair.body; const bi = BEARDS.findIndex(x => x[0] === s.hair.beard); u.beardU.value.set(Math.max(0, bi), bi < 0 ? 0 : s.hair.beardDens * (s.hair.beard === 'stubble' ? 0.55 : 0.95)); u.scalpU.value.set(s.hair.line, s.hair.style === 'bald' ? 0.1 : 0.85); u.hairWide.value = s.hair.pattern; u.hairCol.value.set(...hex(s.hair.color)).lerp(new THREE.Vector3(.52, .5, .48), s.hair.gray * .7)
    u.portAt.value.set(...(SPOTS[c.portAt] || SPOTS['Forehead (left)']))
    const l = this.toneColor(Math.max(0, t * 0.12)); u.light.value.set(l[0] / 255 * 1.03, l[1] / 255 * 1.03, l[2] / 255 * 1.05)
    this.compose(); return true
  }
  compose(quick) { if (this.mat.uniforms.a0.value) this.pass(this.mat, this.out, quick ? J8.slice(6) : J8) }

  // ---- airbrush
  begin(color, opacity, erase) { this.clear(this.stroke); this.mat.uniforms.sCol.value.set(...hex(color)); this.mat.uniforms.sOp.value = opacity; this.mat.uniforms.sErase.value = erase ? 1 : 0 }
  dab(from, to, normal, radius, soft) { const u = this.brush.uniforms; u.at.value.copy(from); u.to.value.copy(to); u.n.value.copy(normal); u.rad.value = radius; u.soft.value = soft; this.pass(this.brush, this.stroke); this.compose(true) }
  end() { this.merge.uniforms.tP.value = this.paint.texture; this.merge.uniforms.useImg.value = 0; this.pass(this.merge, this.spare); [this.paint, this.spare] = [this.spare, this.paint]; this.mat.uniforms.tPaint.value = this.paint.texture; this.mat.uniforms.sOp.value = 0; this.compose() }
  wipe() { this.clear(this.paint); this.compose() }
  async restore(url) {
    this.clear(this.paint)
    if (url) { const t = await new THREE.TextureLoader().loadAsync(url); t.colorSpace = THREE.NoColorSpace; t.premultiplyAlpha = false; this.merge.uniforms.img.value = t; this.merge.uniforms.useImg.value = 1; this.pass(this.merge, this.paint); this.merge.uniforms.useImg.value = 0; t.dispose() }
    this.compose()
  }
  canvas(target = this.out) {
    const px = new Uint8Array(SIZE * SIZE * 4); this.r.readRenderTargetPixels(target, 0, 0, SIZE, SIZE, px)
    const c = document.createElement('canvas'); c.width = c.height = SIZE; const im = new ImageData(SIZE, SIZE); let any = target === this.out
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) { const a = ((SIZE - 1 - y) * SIZE + x) * 4, b = (y * SIZE + x) * 4, al = px[a + 3]; if (al) any = true; const k = al ? 255 / al : 0; im.data[b] = px[a] * k; im.data[b + 1] = px[a + 1] * k; im.data[b + 2] = px[a + 2] * k; im.data[b + 3] = al }
    c.getContext('2d').putImageData(im, 0, 0); return any ? c : null
  }
  paintURL() { return this.canvas(this.paint)?.toDataURL('image/png') || null }

  // ---- tattoos: [{image, at, n, axis, centre, size, rot, opacity, wrap}]
  tattoos(list, images) {
    this.clear(this.tattoo)
    for (const t of list) {
      const img = images.get(t.image); if (!img) continue
      const u = this.ink.uniforms; u.img.value = img; u.at.value.set(...t.at); u.n.value.set(...t.n); u.ax.value.set(...t.axis); u.c0.value.set(...t.centre)
      u.R.value = Math.max(0.2, t.radius); u.size.value = t.size; u.rot.value = t.rot * Math.PI / 180; u.op.value = t.opacity; u.wrap.value = t.wrap ? 1 : 0
      this.pass(this.ink, this.tattoo, [J8[8]])
    }
    this.compose()
  }
}
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255)
function templateNormals(m) {
  const P = m.geometry.attributes.tpos.array, ix = m.geometry.userData.full || m.geometry.index.array, vert = m.userData.vert
  const acc = new Map(), N = new Float32Array(P.length), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  for (let i = 0; i < ix.length; i += 3) {
    a.fromArray(P, ix[i] * 3); b.fromArray(P, ix[i + 1] * 3).sub(a); c.fromArray(P, ix[i + 2] * 3).sub(a); b.cross(c)
    for (let k = 0; k < 3; k++) { const v = vert[ix[i + k]]; const s = acc.get(v) || acc.set(v, new THREE.Vector3()).get(v); s.add(b) }
  }
  for (let i = 0; i < vert.length; i++) { const s = acc.get(vert[i]); if (s) a.copy(s).normalize().toArray(N, i * 3) }
  return N
}
