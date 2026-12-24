// One character: its numbers (state) and everything needed to show them.
import * as THREE from 'three'
import { Human } from './human.js'
import { Skin } from './skin.js'
import { Fur, BEARDS } from './fur.js'
import { GARMENTS, clothMaterial, styleCloth } from './wear.js'
import { POSES, expand, applyPose, mirror } from './poses.js'
import { SEATS, furniture, aid, prosthesis, socket, mug, livingRoom } from './props.js'
import * as store from './store.js'

const TARGETS = 'https://raw.githubusercontent.com/makehumancommunity/makehuman/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/makehuman/data/targets/'
export const DEFAULT = {
  v: 2, name: 'New guy', age: 45, height: 178, weight: 0.62, muscle: 0.45, curves: 0, african: 1, asian: 1, european: 1, headShape: 'natural',
  shape: { belly: 0.35 }, more: {}, expression: {},
  tone: 0.34, warmth: 0.5, eyes: 'brown', brows: 'eyebrow009', conditions: { port: 0, portAt: 'Forehead (left)', vitiligo: 0, freckles: 0, ageSpots: 0, rosy: 0.35 },
  hair: { style: 'short04', color: '#2a201a', gray: 0.15, line: 0.25, beard: 'full', beardLen: 0.3, beardDens: 0.75, body: 0.45, pattern: 0.4 },
  tattoos: [], paint: null, limbs: { armL: 'full', armR: 'full', legL: 'full', legR: 'full' }, cut: { armL: 'mid', armR: 'mid', legL: 'mid', legR: 'mid' }, // cut: where a limb ends
  wear: { top: { id: 'tee' }, bottom: { id: 'jeans' }, feet: { id: 'shoes5' } },
  pose: { id: 'casual', edit: null, flip: false }, scene: { room: 'studio', furn: 'none', light: 'studio', mobility: 'none' },
}
export const clone = o => JSON.parse(JSON.stringify(o))
/** Fill gaps in an older or hand-made character, and keep numbers in range. Adults only. */
export function normalise(s) {
  const d = clone(DEFAULT), o = { ...d, ...clone(s || {}) }
  for (const k of ['conditions', 'hair', 'limbs', 'cut', 'pose', 'scene']) o[k] = { ...d[k], ...(s?.[k] || {}) }
  const lim = (k, a, b) => (o[k] = Math.min(b, Math.max(a, Number.isFinite(+o[k]) ? +o[k] : d[k])))
  lim('age', 18, 90); lim('height', 140, 215); lim('weight', 0, 1.5); lim('muscle', 0, 1); lim('curves', 0, 1); lim('tone', 0, 1); lim('warmth', 0, 1); o.name = String(o.name).slice(0, 40)
  if (!Array.isArray(o.tattoos)) o.tattoos = []
  return o
}

/** The bone where a shortened limb stops: at the wrist or ankle, below the elbow or knee, or above it. */
const cutAt = (k, level) => ({ end: k[0] === 'a' ? 'wrist' : 'foot', mid: `lower${k.slice(0, 3)}02`, high: `upper${k.slice(0, 3)}02` })[level || 'mid'] + '.' + k.slice(-1)
export class Character {
  constructor(geo, stage) {
    this.geo = geo; this.stage = stage; this.tex = new Map(); this.imported = new Map(); this.tattooImages = new Map()
    this.root = new THREE.Group(); stage.scene.add(this.root)
    this.h = new Human(geo); this.root.add(this.h.group)
    this.skinMat = new THREE.MeshPhysicalMaterial({ roughness: 0.52, sheen: 0.35, sheenRoughness: 0.45, sheenColor: new THREE.Color(0.5, 0.16, 0.1), specularIntensity: 0.55 })
    this.skinMat.onBeforeCompile = s => {
      s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', 'vec4 sk=texture2D(map,vMapUv);diffuseColor.rgb=pow(sk.rgb,vec3(2.2));')
        // Skin lets a little red light through where it turns away from the lamp.
        .replace('#include <opaque_fragment>', 'float wrap=1.-saturate(dot(normal,normalize(vViewPosition)));outgoingLight+=diffuseColor.rgb*vec3(.16,.035,.02)*wrap;\n#include <opaque_fragment>')
    }
    this.body = this.h.mesh('body', this.skinMat); this.body.geometry.userData.full = this.body.geometry.index.array.slice()
    this.skin = new Skin(stage.renderer, this.body, n => this.texture(n)); this.skinMat.map = this.skin.out.texture; this.skinMat.bumpMap = this.skin.out.texture; this.skinMat.bumpScale = 0.9
    const card = (c, o) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, transparent: false, alphaTest: 0.35, alphaToCoverage: true, side: THREE.DoubleSide, ...o })
    this.eyeMat = new THREE.MeshPhysicalMaterial({ roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.03, alphaTest: 0.3, color: new THREE.Color(0.82, 0.95, 0.9) }); this.eyes = this.h.mesh('eyes', this.eyeMat, { scale: geo.eyes.scale }); this.eyes.castShadow = false
    this.browMat = card('#1c1512', { alphaTest: 0.12, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }); this.browMat.alphaToCoverage = false
    this.lashMat = card('#0c0908', { alphaTest: 0.1, transparent: true, depthWrite: false }); this.lashMat.alphaToCoverage = false; this.h.mesh('lashes', this.lashMat, { scale: geo.lashes.scale }).castShadow = false
    this.hairMat = card('#222222', { alphaTest: 0.42 })
    this.hairU = { lum: { value: 0.3 }, gray: { value: 0 }, line: { value: 0 } }
    this.hairMat.onBeforeCompile = s => {
      Object.assign(s.uniforms, this.hairU)
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 tpos;varying vec3 vT;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvT=tpos;')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float lum,gray,line;varying vec3 vT;float hh(vec2 p){return fract(sin(dot(p,vec2(12.9,78.2)))*43758.5);}')
        .replace('#include <map_fragment>', `vec4 hx=texture2D(map,vMapUv);float g=dot(hx.rgb,vec3(.333))/lum;diffuseColor.a*=hx.a;
          float st=hh(vec2(floor(vMapUv.x*512.),floor(vMapUv.y*9.)));vec3 hc=mix(diffuseColor.rgb,vec3(.4,.39,.38),clamp(gray*(.5+st)+max(0.,gray-.6),0.,1.)*.9);diffuseColor.rgb=hc*clamp(mix(.35,1.,g),.2,1.9);
          float fr=smoothstep(.2,.9,vT.z)*smoothstep(8.75,7.6,vT.y+vT.z*.0)*step(7.3,vT.y);diffuseColor.a*=1.-smoothstep(.45,1.,line)*fr*(.6+.8*hh(floor(vMapUv*vec2(300.,20.))));`)
    }
    // These four boxes are template decimetres; the masks in fur.js do the fine shaping.
    this.beard = new Fur(this.h, 'beard', (x, y, z) => y > 5.95 && y < 7.5 && z > 0.3 && x < 0.95, 16, 620)
    this.scalp = new Fur(this.h, 'scalp', (x, y, z) => y > 6.4 && (y > 7.7 || z < 1.05), 7, 620)
    this.aids = new THREE.Group(); this.root.add(this.aids); this.set = new THREE.Group(); stage.scene.add(this.set)
    this.loadBrows = ''; this.prep = { tpose: true, bare: false }
  }
  texture(name) {
    if (!this.tex.has(name)) this.tex.set(name, new THREE.TextureLoader().loadAsync(`assets/tex/${name}.webp`).then(t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t }))
    return this.tex.get(name)
  }
  /** Fetch one of MakeHuman's own sliders' shapes the first time it moves. */
  async fetchTargets(paths) {
    const name = 'mh:' + paths.join('+'); if (this.h.targets.has(name)) return name
    const parts = await Promise.all(paths.map(async p => {
      let b = await store.get('targets', p).catch(() => null)
      if (!b) { const r = await fetch(TARGETS + p + '.target'); if (!r.ok) throw new Error('Slider data not found'); const i = [], d = []; for (const l of (await r.text()).split('\n')) { if (!l || l[0] === '#') continue; const q = l.trim().split(/\s+/); if (q.length < 4) continue; i.push(+q[0]); d.push(+q[1] * 1000, +q[2] * 1000, +q[3] * 1000) } b = { i: new Uint16Array(i), d: new Int16Array(d) }; store.put('targets', p, b).catch(() => {}) }
      return b
    }))
    const n = parts.reduce((a, p) => a + p.i.length, 0), i = new Uint16Array(n), d = new Int16Array(n * 3); let o = 0
    for (const p of parts) for (let k = 0; k < p.i.length; k++, o++) { i[o] = p.i[k]; for (let a = 0; a < 3; a++) d[a * n + o] = p.d[k * 3 + a] }
    this.h.targets.set(name, { i, d }); return name
  }
  async needMore(s) { let bad; for (const [, [v, lo, hi]] of Object.entries(s.more)) if (v) await this.fetchTargets(v < 0 ? lo : hi).catch(e => { bad = e }); if (bad) throw bad }

  // ---- what changed decides what is redone
  async apply(s, what = 'all') {
    this.s = s; const on = k => what === 'all' || what.split(' ').includes(k)
    if (on('shape')) { try { await this.needMore(s) } catch (e) { this.warn?.('Couldn’t reach MakeHuman’s slider data. Check your connection.') } this.h.morph(this.shapeState(s)); for (const f of [this.beard, this.scalp]) f.fit() }
    if (on('shape') || on('wear') || on('limbs') || on('prep')) await this.dress(s)
    if (on('skin') || on('hair')) { this.skinMat.sheenColor.setRGB(0.5, 0.16, 0.1).multiplyScalar(1.1 - s.tone); await this.skin.set(s) }
    if (on('hair')) await this.groom(s)
    if (on('face')) { this.lashMat.map ||= await this.texture('lashes'); this.eyeMat.map = await this.texture('eye_' + s.eyes); this.eyeMat.needsUpdate = true; if (this.loadBrows !== s.brows) { if (this.loadBrows) this.h.drop('b.' + this.loadBrows); this.loadBrows = s.brows; const t = await this.texture(s.brows); this.browMat.map = t; this.browMat.needsUpdate = true; this.h.mesh('b.' + s.brows, this.browMat, { scale: this.geo.brows[s.brows].scale }).castShadow = false } }
    if (on('scene')) this.dressSet(s)
    this.stand(s); this.stage.touch()
  }
  shapeState(s) { const add = {}; for (const [, [v, lo, hi]] of Object.entries(s.more)) if (v) add['mh:' + (v < 0 ? lo : hi).join('+')] = Math.abs(v); const m = Object.create(s); m.extra = add; return m }

  // ---- clothes
  async garment(id) {
    if (!id.startsWith('my-')) return { ...this.geo.wear[id], ...GARMENTS[id] }
    if (!this.imported.has(id)) { const a = await store.get('wear', id); if (!a) return null; this.addImported(a) }
    return this.imported.get(id)
  }
  addImported(a) {
    for (const k of ['refs', 'w', 'off', 'uv', 'vert', 'idx', 'hide']) this.geo.own[`w.${a.id}.${k}`] = a[k]
    // Borrow skeleton weights from the skin each point is pinned to.
    const n = a.refs.length / 3, ji = this.geo.get('body.ji'), jw = this.geo.get('body.jw'), J = new Uint8Array(n * 4), W = new Uint8Array(n * 4)
    for (let i = 0; i < n; i++) { const m = new Map(); for (let c = 0; c < 3; c++) { const r = a.refs[i * 3 + c] * 4, q = Math.max(0, a.w[i * 3 + c]); for (let k = 0; k < 4; k++) if (jw[r + k]) m.set(ji[r + k], (m.get(ji[r + k]) || 0) + jw[r + k] * q) } const t = [...m].sort((x, y) => y[1] - x[1]).slice(0, 4), s = t.reduce((x, y) => x + y[1], 0) || 1; t.forEach(([b, v], k) => { J[i * 4 + k] = b; W[i * 4 + k] = Math.round(v / s * 255) }) }
    this.geo.own[`w.${a.id}.ji`] = J; this.geo.own[`w.${a.id}.jw`] = W
    for (const k of ['diffuse', 'normal']) if (a[k]) this.tex.set(`${a.id}.${k}`, new THREE.TextureLoader().loadAsync(URL.createObjectURL(a[k])).then(t => { if (k === 'diffuse') t.colorSpace = THREE.SRGBColorSpace; return t }))
    this.imported.set(a.id, { label: a.name, slot: a.slot, scale: a.scale, tex: a.diffuse ? `${a.id}.diffuse` : null, nrm: a.normal ? `${a.id}.normal` : null, keep: true, mine: true })
  }
  async dress(s) {
    const want = new Map(), w = this.prep.bare ? {} : s.wear
    if (!w.full && !w.bottom) want.set('boxers', { id: 'boxers' })
    if (this.h.meshes.has('w.boxers')) this.h.meshes.get('w.boxers').visible = true
    if (!w.full && w.bottom?.id === 'skirt') want.set('boxers', { id: 'boxers' })
    if (!w.full && !w.top && (s.curves > 0.2 || s.shape.cup > 0.1)) want.set('croptop', { id: 'croptop' })
    for (const slot of ['full', 'bottom', 'top', 'feet', 'hat', 'face', 'hands']) { if (w.full && (slot === 'bottom' || slot === 'top')) continue; if (w[slot]) want.set(w[slot].id, w[slot]) }
    const run = (this.run = (this.run || 0) + 1), worn = []
    for (const name of [...this.h.meshes.keys()]) if (name.startsWith('w.') && !want.has(name.slice(2))) this.h.drop(name)
    for (const [id, o] of want) {
      const g = await this.garment(id); if (!g || run !== this.run) { if (run !== this.run) return; continue }
      let m = this.h.meshes.get('w.' + id)
      if (!m) {
        const map = g.tex ? await this.texture(g.tex) : null, nrm = g.nrm ? await this.texture(g.nrm) : null; if (run !== this.run) return
        const mat = clothMaterial(); mat.map = map; if (nrm) { nrm.colorSpace = THREE.NoColorSpace; nrm.needsUpdate = true; mat.normalMap = nrm }
        if (g.mine) mat.alphaTest = 0.4
        m = this.h.mesh('w.' + id, mat, { scale: g.scale, layer: { top: 0.06, hat: 0.02, feet: 0.03 }[g.slot] || 0 }); m.userData.avg = map ? this.average(map, m) : 1
        mat.polygonOffset = true; mat.polygonOffsetFactor = g.slot === 'bottom' || g.slot === 'under' ? 0 : -1; mat.polygonOffsetUnits = { bottom: -450, under: -200 }[g.slot] || -750 // cloth wins over skin that is within a few millimetres
      }
      GARMENTS[id] ? styleCloth(m.material, id, o, m.userData.avg) : styleCloth(m.material, 'shoes1', o, m.userData.avg)
      if (!GARMENTS[id]) { m.material.userData.u.keep.value = o.color ? 0 : 1; if (o.color) m.material.userData.u.tint.value.set(o.color) }
      worn.push([m, g.slot, this.geo.get(`w.${id}.hide`)])
    }
    this.h.hideSkin(this.trim(worn, s))
  }
  /** Socks stop inside the trouser leg, and there is no shoe or glove where there is no foot or hand. Returns the skin to hide. */
  trim(worn, s) {
    const low = Math.min(...worn.filter(w => w[1] === 'bottom' || w[1] === 'full').map(([m]) => { const T = m.geometry.attributes.tpos.array; let y = 1e9; for (let i = 1; i < T.length; i += 3) y = Math.min(y, T[i]); return y })), T0 = this.h.template
    return worn.map(([m, slot, skin]) => {
      if (m.name === 'w.skirt') return []
      if (slot !== 'feet' && slot !== 'hands') return skin
      const k = slot === 'feet' ? 'leg' : 'arm', gone = x => s.limbs[k + (x > 0 ? 'L' : 'R')] !== 'full', T = m.geometry.attributes.tpos.array
      const full = (m.geometry.userData.full ||= m.geometry.index.array.slice()), out = [], under = i => slot === 'feet' && T[i * 3 + 1] > low + 0.08
      for (let i = 0; i < full.length; i += 3) { const a = full[i], b = full[i + 1], c = full[i + 2]; if (!gone(T[a * 3]) && !(under(a) && under(b) && under(c))) out.push(a, b, c) }
      m.geometry.setIndex(out); return skin.filter(i => !gone(T0[i * 3]))
    })
  }
  average(t, m) { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(t.image, 0, 0, 64, 64); const d = x.getImageData(0, 0, 64, 64).data, uv = m.geometry.attributes.uv.array; let s = 0, n = 0; for (let i = 0; i < uv.length; i += 6) { const o = ((63 - Math.floor((((uv[i + 1] % 1) + 1) % 1) * 63)) * 64 + Math.floor((((uv[i] % 1) + 1) % 1) * 63)) * 4; s += (d[o] * .3 + d[o + 1] * .59 + d[o + 2] * .11) / 255; n++ } return Math.max(0.05, (s / n) ** 2.2) }

  // ---- hair
  async groom(s) {
    const h = s.hair, card = h.style !== 'bald' && h.style !== 'buzz', col = new THREE.Color(h.color)
    if (this.hairName && this.hairName !== h.style) { this.h.drop('h.' + this.hairName); this.h.drop('w.' + this.hairName); this.hairName = null }
    if (card) {
      const mine = h.style.startsWith('my-'), g = mine ? await this.garment(h.style) : this.geo.hair[h.style]
      if (g) { this.hairMat.map = await this.texture(mine ? g.tex : h.style); if (this.hairName !== h.style) { this.hairName = h.style; if (mine) this.geo.alias(`h.${h.style}`, `w.${h.style}`); this.h.mesh('h.' + h.style, this.hairMat, { scale: g.scale }) } this.hairU.lum.value = (g.lum || 0.35) }
    }
    this.hairMat.color.copy(col); this.hairU.gray.value = h.gray; this.hairU.line.value = h.line; this.hairMat.needsUpdate = true
    const b = this.beard.u; this.beard.mesh.visible = h.beard !== 'none'; this.beard.mesh.material.color.copy(col).multiplyScalar(1.15); b.style.value = Math.max(0, BEARDS.findIndex(x => x[0] === h.beard)); b.gray.value = Math.min(1, h.gray * 1.5); b.len.value = h.beard === 'stubble' ? 0.0022 : 0.003 + h.beardLen * 0.055; b.dens.value = h.beardDens * (h.beard === 'stubble' ? 0.6 : 1); b.curl.value = 0.25 + h.beardLen * 0.5
    const c = this.scalp.u; this.scalp.mesh.visible = h.style !== 'bald'; this.scalp.mesh.material.color.copy(col); c.recede.value = h.line; c.gray.value = h.gray; c.dens.value = 0.95; c.len.value = card ? 0.002 : 0.0045
    this.browMat.color.copy(col).lerp(new THREE.Color('#77736d'), h.gray * 0.45).multiplyScalar(0.8)
  }

  // ---- standing, sitting, props
  poseNow(s) {
    if (this.prep.tpose) return expand('tpose')
    if (s.scene.mobility === 'wheelchair') return s.pose.edit || expand('wheel')
    const p = s.pose.edit || this.roomy(expand(s.pose.id), s); return s.pose.flip ? mirror(p) : p
  }
  /** Arms that cross the front reach further forward on a bigger belly. */
  roomy(p, s) {
    const k = Math.max(0, Math.min(1.4, (s.weight - 0.5) * 1.3 + (s.shape.belly || 0) * 0.55))
    p.arm = [...p.arm]; p.fore = [...p.fore]
    ;[1, -1].forEach((out, i) => { const f = p.fore[i], a = p.arm[i]; if (-f[0] * out > 0.4 && f[2] > 0 && a[1] < 0) { p.arm[i] = [a[0] + out * 0.12 * k, a[1], a[2] + 0.55 * k]; p.fore[i] = [f[0], f[1], f[2] + 0.12 * k] } })
    return p
  }
  /** Sitting in a skirt, the knees go together. */
  knees(p) { const y = p.thigh.reduce((n, v) => n + v[1], 0) / p.thigh.length; p.thigh = [1, -1].map(o => [o * -0.07, y, 1]); p.shin = [1, -1].map(o => [o * 0.02, -1, 0.15]) }
  stand(s) {
    const p = this.poseNow(s), h = this.h; if (p.seat && s.wear.bottom?.id === 'skirt' && !s.pose.edit && !this.prep.bare) this.knees(p); this.pose = p
    h.group.position.set(0, 0, 0); this.turns = applyPose(h, p); this.limb(s)
    if (s.wear.bottom?.id === 'skirt' && !this.prep.bare) { const u = h.meshes.get('w.boxers'); if (u) u.visible = !!p.seat }
    const P = h.posed(this.body), T = this.body.geometry.attributes.tpos.array
    const chair = s.scene.mobility === 'wheelchair' ? 'wheelchair' : s.scene.furn, seat = p.seat && !this.prep.tpose
    let y = 0, z = 0
    if (seat) {
      let low = 1e9, back = 1e9 // underside of the seat of his pants, and the back of his hips
      for (let i = 0; i < P.length; i += 3) { const ty = T[i + 1], ax = Math.abs(T[i]); if (ty < 1 && ty > -1.6 && ax < 2) { if (P[i + 1] < low && T[i + 2] < 0.6) low = P[i + 1]; if (P[i + 2] < back) back = P[i + 2] } }
      const S = SEATS[chair] || { h: 0.46, z: 0 }; y = S.h - low
      const backAt = { couch: -0.27, armchair: -0.27, chair: -0.19, stool: -0.14, wheelchair: -0.23 }[chair] ?? -0.2
      z = backAt - back + ({ slouch: 0.2, front: 0.2, up: 0.06 }[p.seat] || 0.02) * (chair === 'couch' || chair === 'armchair' ? 1 : 0.4)
      if (chair === 'couch' || chair === 'armchair') { // short legs: scoot forward until the shins clear the front of the seat
        let shin = 1e9; for (let i = 0; i < P.length; i += 3) if (T[i + 1] < -4.4 && T[i + 1] > -6.8 && P[i + 1] + y < 0.36 && P[i + 2] < shin) shin = P[i + 2]
        if (shin < 1e8) z += Math.min(0.3, Math.max(0, 0.37 - shin - z))
      }
      let feet = 1e9; for (let i = 1; i < P.length; i += 3) if (T[i] < -6.8 && P[i] < feet) feet = P[i]
      for (const f of this.metalFeet(s)) feet = Math.min(feet, f)
      if (feet + y < 0) y = -feet // tall legs push up off a low seat
    } else { let low = 1e9; for (let i = 1; i < P.length; i += 3) if (P[i] < low) low = P[i]; for (const f of this.metalFeet(s)) low = Math.min(low, f); y = -low; if (this.prep.tpose) z = 0; else if (s.scene.furn === 'couch' || s.scene.furn === 'armchair') z = 0.62; else if (s.scene.furn !== 'none') z = 0.35 }
    if (this.h.meshes.has('w.' + s.wear.feet?.id) && !this.prep.bare) y += seat ? 0 : 0.012
    h.group.position.set(0, y, z); h.group.updateMatrixWorld(true)
    this.holdings(s, p); this.set.visible = !this.prep.tpose; this.stage.floor.visible = true
  }
  limb(s) {
    for (const k in s.limbs) { const c = s.limbs[k] !== 'full' && cutAt(k, s.cut[k]); for (const l of ['end', 'mid', 'high']) this.h.bone[cutAt(k, l)].scale.setScalar(c === cutAt(k, l) ? 0.001 : 1) }
  }
  /** How low each prosthetic foot reaches in this pose. */
  metalFeet(s) {
    const h = this.h, at = n => h.head[h.at[n]]; h.group.updateMatrixWorld(true)
    return ['L', 'R'].filter(d => s.limbs['leg' + d] === 'prosthetic').map(d => at('foot.' + d).clone().sub(at('lowerleg01.' + d)).applyQuaternion(this.turns['lowerleg01.' + d]).add(at('lowerleg01.' + d).clone().sub(at('upperleg01.' + d)).applyMatrix4(h.bone['upperleg01.' + d].matrixWorld)).y - 0.075)
  }
  holdings(s, p) {
    this.aids.clear(); const h = this.h, V = () => new THREE.Vector3()
    const rest = n => h.head[h.at[n]], spin = n => h.group.getWorldQuaternion(new THREE.Quaternion()).multiply(this.turns[n])
    // How thick the limb is where the socket sits.
    const thick = (from, ax, bone, wide) => { const T = this.body.geometry.attributes.position.array, J = this.body.geometry.attributes.skinIndex.array, q = V(); let r = 0, n = 0, most = 0; for (let i = 0; i < T.length; i += 3) if (bone.includes(J[i / 3 * 4])) { q.fromArray(T, i).sub(from); const t = q.dot(ax); if (Math.abs(t) < 0.02) { const d = q.addScaledVector(ax, -t).length(); r += d; n++; most = Math.max(most, d) } } return !n ? 0.045 : wide ? most * 0.92 : r / n }
    const hang = (g, ax, at, turn) => { const o = new THREE.Group(); g.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), ax); o.add(g); o.position.copy(at); o.quaternion.copy(turn); this.aids.add(o) }
    for (const k of ['armL', 'armR', 'legL', 'legR']) {
      if (s.limbs[k] !== 'prosthetic') continue
      const kind = k.slice(0, 3), sd = '.' + k.slice(-1), up = `upper${kind}01` + sd, up2 = `upper${kind}02` + sd, lo = `lower${kind}01` + sd, lo2 = `lower${kind}02` + sd, end = (kind === 'arm' ? 'wrist' : 'foot') + sd, extra = kind === 'arm' ? 0.06 : 0
      h.bone[up].updateWorldMatrix(true, true); const joint = rest(lo).clone().sub(rest(up)).applyMatrix4(h.bone[up].matrixWorld), high = s.cut[k] === 'high', ax = rest(end).clone().sub(rest(lo)).normalize()
      if (high) {
        const a2 = rest(lo).clone().sub(rest(up2)).normalize(), len = rest(lo).distanceTo(rest(up2)), r = thick(rest(up2), a2, [h.at[up], h.at[up2]])
        hang(socket(len, r), a2, rest(up2).clone().sub(rest(up)).applyMatrix4(h.bone[up].matrixWorld), spin(up)); hang(prosthesis(kind, rest(lo).distanceTo(rest(end)) + extra, 0.036), ax, joint, spin(lo))
      } else {
        const from = s.cut[k] === 'end' ? rest(lo2).clone().lerp(rest(end), 0.45) : rest(lo2).clone(), at = from.clone().sub(rest(lo)).applyQuaternion(spin(lo)).add(joint)
        hang(prosthesis(kind, from.distanceTo(rest(end)) + extra, thick(from.clone().addScaledVector(ax, -0.045), ax, [h.at[lo], h.at[lo2]], s.cut[k] === 'end')), ax, at, spin(lo))
      }
    }
    if (this.prep.tpose) return
    const palm = sd => { const m = h.bone[`finger3-1.${sd}`].getWorldPosition(V()), w = h.bone[`wrist.${sd}`].getWorldPosition(V()); return w.lerp(m, 0.8) }
    const mob = s.scene.mobility
    if (['crutches', 'cane', 'white'].includes(mob) && !p.seat) for (const [sd, sg] of mob === 'crutches' ? [['L', 1], ['R', -1]] : [['R', -1]]) { if (s.limbs['arm' + sd] === 'none') continue; const at = palm(sd), g = aid(mob === 'crutches' ? 'crutch' : mob, at.y); g.position.copy(at); if (mob === 'white') { g.rotation.x = 0.5; g.scale.y = 1 / Math.cos(0.5) } this.aids.add(g) }
    if (p.cup && s.limbs[s.pose.flip ? 'armL' : 'armR'] === 'full') { const at = palm(s.pose.flip ? 'L' : 'R'), g = mug(); g.position.copy(at).add(new THREE.Vector3(0, 0.02, 0.045)); this.aids.add(g) }
  }
  dressSet(s) {
    this.set.clear(); const c = s.scene
    if (c.room === 'living') this.set.add(livingRoom())
    const f = furniture(c.mobility === 'wheelchair' ? 'wheelchair' : c.furn, c.color); if (f) this.set.add(f)
    this.stage.light(c.light)
  }
  // ---- facts
  stats() { const kg = this.h.volume * 1000 * 0.985, m = this.h.height; return { cm: Math.round(m * 100), kg, bmi: kg / m / m, fat: Math.max(4, Math.min(60, 1.2 * (kg / m / m) + 0.23 * this.s.age - 16.2 - (this.s.muscle - 0.45) * 22)) } }
  bounds() { const b = new THREE.Box3(), P = this.h.posed(this.body), v = new THREE.Vector3(); for (let i = 0; i < P.length; i += 9) b.expandByPoint(v.fromArray(P, i)); return b }

  /** What part of the skin is under the finger? Returns template position, normal and bone. */
  pick(ray) {
    if (this.pickPose !== this.pose || this.pickN !== this.h.volume) { this.pickP = this.h.posed(this.body); this.pickPose = this.pose; this.pickN = this.h.volume }
    const P = this.pickP, ix = this.body.geometry.index.array, o = ray.origin, d = ray.direction
    let best = 1e9, hit = null
    for (let i = 0; i < ix.length; i += 3) {
      const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3
      const e1x = P[b] - P[a], e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2], e2x = P[c] - P[a], e2y = P[c + 1] - P[a + 1], e2z = P[c + 2] - P[a + 2]
      const px = d.y * e2z - d.z * e2y, py = d.z * e2x - d.x * e2z, pz = d.x * e2y - d.y * e2x, det = e1x * px + e1y * py + e1z * pz; if (det < 1e-12) continue
      const tx = o.x - P[a], ty = o.y - P[a + 1], tz = o.z - P[a + 2], u = (tx * px + ty * py + tz * pz) / det; if (u < 0 || u > 1) continue
      const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x, v = (d.x * qx + d.y * qy + d.z * qz) / det; if (v < 0 || u + v > 1) continue
      const t = (e2x * qx + e2y * qy + e2z * qz) / det; if (t > 0 && t < best) { best = t; hit = [a, b, c, u, v] }
    }
    if (!hit) return null
    const [a, b, c, u, v] = hit, mix = A => new THREE.Vector3(...[0, 1, 2].map(k => A[a + k] * (1 - u - v) + A[b + k] * u + A[c + k] * v)), T = this.body.geometry.attributes.tpos.array
    return { at: mix(T), n: mix(this.skin.tnor).normalize(), world: mix(P), bone: this.geo.bones[this.body.geometry.attributes.skinIndex.array[a / 3 * 4]][0], dist: best }
  }
  /** Describe how a tattoo should wrap where it was placed: around the limb or trunk beneath it. */
  wrapAt(hit) {
    const J = this.geo.joints, sd = hit.at.x >= 0 ? '.L' : '.R', far = { upperarm: ['upperarm01', 'lowerarm01'], lowerarm: ['lowerarm01', 'wrist'], upperleg: ['upperleg01', 'lowerleg01'], lowerleg: ['lowerleg01', 'foot'] }, k = Object.keys(far).find(x => hit.bone.startsWith(x))
    const a = new THREE.Vector3(...(k ? J[far[k][0] + sd] : [0, 0, 0.35])), b = new THREE.Vector3(...(k ? J[far[k][1] + sd] : [0, 5, 0.35])); if (/head|neck|jaw|oris|eye|levator|temporalis/.test(hit.bone)) { a.set(0, 6, 0.55); b.set(0, 8, 0.55) }
    const ax = a.clone().sub(b).normalize(); if (ax.y < 0) ax.negate()
    const c = a.clone().addScaledVector(ax, hit.at.clone().sub(a).dot(ax)), n = hit.at.clone().sub(c); const r = n.length(); n.normalize()
    return { at: hit.at.toArray(), n: n.toArray(), axis: ax.toArray(), centre: c.toArray(), radius: r }
  }
}
export { POSES }
