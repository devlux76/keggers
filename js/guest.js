// "Open your own model": loads any GLB, works out which bones are which, and gives it body sliders and poses.
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { solve } from './poses.js'

// Canonical joint -> patterns for MakeHuman/AGI, Mixamo, Blender/Rigify, Unreal, VRM and friends.
const side = s => (s === 'L' ? '(?:l|left)' : '(?:r|right)')
const RULES = {
  root: [/^(root|hips?|pelvis|mixamorig:?hips|j_bip_c_hips|spine)$/], spine05: [/^(spine05|spine|spine_?0?1|spine\.001|j_bip_c_spine)$/], spine03: [/^(spine03|spine1|spine_?0?2|spine\.002|chest|j_bip_c_chest)$/], spine01: [/^(spine01|spine2|spine_?0?3|spine\.003|upper_?chest|j_bip_c_upperchest)$/],
  neck01: [/^(neck01|neck|neck_?01|spine\.004|spine\.005|j_bip_c_neck)$/], head: [/^(head|spine\.006|j_bip_c_head)$/],
}
const LIMB = { clavicle: 'clavicle|shoulder|collar', upperarm01: 'upperarm01|upper_?arm|arm', lowerarm01: 'lowerarm01|lower_?arm|fore_?arm', wrist: 'wrist|hand', upperleg01: 'upperleg01|up_?leg|upper_?leg|thigh', lowerleg01: 'lowerleg01|lower_?leg|leg|shin|calf', foot: 'foot|ankle' }
const clean = n => n.replace(/^(mixamorig|bip0?1?|def|org|j_bip|armature)[:_\-. ]*/i, '').replace(/^[lr]_(?=left|right)/i, '')
function sideOf(n) {
  const z = n.match(/^(.*[a-z\d])([LR])$/); if (z) return [z[2], z[1]] // "upperarm01.L" after the loader drops the dot
  const m = n.match(/^(l|r|left|right)[_\-. ]?(?=[a-z])/i) && !/^(leg|lower|lip|root|ring|rib)/i.test(n) ? n.match(/^(left|right|l(?=[_\-. A-Z])|r(?=[_\-. A-Z]))[_\-. ]?/i) : null
  if (m) return [m[1][0].toUpperCase(), n.slice(m[0].length)]
  const e = n.match(/[_\-. ]?(left|right|(?<=[_\-. ])l|(?<=[_\-. ])r)(?:_end)?$/i)
  return e ? [e[1][0].toUpperCase(), n.slice(0, e.index)] : ['', n]
}
export function mapBones(bones) {
  const map = {}
  for (const b of bones) {
    const raw = (b.userData.name || b.name), [s, base] = sideOf(clean(raw)), l = base.toLowerCase()
    if (!s) { for (const k in RULES) if (!map[k] && RULES[k].some(r => r.test(l))) { map[k] = b; break } }
    else for (const k in LIMB) if (!map[`${k}.${s}`] && new RegExp(`^(?:${LIMB[k]})$`).test(l)) { map[`${k}.${s}`] = b; break }
  }
  return map
}
const NEED = ['L', 'R'].flatMap(s => ['upperarm01', 'lowerarm01', 'wrist', 'upperleg01', 'lowerleg01', 'foot'].map(k => `${k}.${s}`))

/** Face and body shapes. three.js unpacks every shape to full size, several times over: hundreds of MB for a
 *  detailed face, which makes iPhones kill the page. So take them out of the file before it is built, then read
 *  them one at a time and keep only the points each one moves. shape() adds them in. */
function lightShapes(parser) {
  const defs = parser.json.meshes || [], held = new Map()
  defs.forEach((d, i) => d.primitives.forEach((p, k) => { if (p.targets?.length) { held.set(i + '/' + k, { targets: p.targets, names: d.extras?.targetNames }); delete p.targets } }))
  for (const d of defs) delete d.weights
  for (const n of parser.json.nodes || []) delete n.weights
  const moved = async i => {
    const a = await parser.loadAccessor(i), at = []; for (let v = 0; v < a.count; v++) if (a.getX(v) || a.getY(v) || a.getZ(v)) at.push(v)
    const d = new Float32Array(at.length * 3); at.forEach((v, k) => { d[k * 3] = a.getX(v); d[k * 3 + 1] = a.getY(v); d[k * 3 + 2] = a.getZ(v) }); return { at: new Uint32Array(at), d }
  }
  return { name: 'keggers_light_shapes', async afterRoot(gltf) {
    const done = new Map(), meshes = []; gltf.scene?.traverse(o => { if (o.isMesh) meshes.push(o) })
    for (const m of meshes) {
      const a = parser.associations.get(m), key = a && `${a.meshes}/${a.primitives ?? 0}`, h = held.get(key); if (!h) continue
      if (!done.has(key)) { const list = []; for (const [i, t] of h.targets.entries()) list.push({ name: h.names?.length === h.targets.length ? String(h.names[i]) : String(i), pos: t.POSITION != null ? await moved(t.POSITION) : null, nor: t.NORMAL != null ? await moved(t.NORMAL) : null }); done.set(key, list) }
      m.userData.shapes = done.get(key)
    }
  } }
}
/** Shrink pictures bigger than `max` across. A 4096 picture takes 90 MB of graphics memory. */
async function shrink(scene, max) {
  const seen = new Set(); scene.traverse(o => { for (const m of [].concat(o.material || [])) for (const k in m) if (m[k]?.isTexture) seen.add(m[k].source) })
  for (const s of seen) {
    const i = s.data, big = Math.max(i?.width || 0, i?.height || 0); if (big <= max) continue
    try { s.data = await createImageBitmap(i, { resizeWidth: Math.max(1, Math.round(i.width * max / big)), resizeHeight: Math.max(1, Math.round(i.height * max / big)), resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); i.close?.() } catch (e) { console.warn('kept a big picture', e) }
  }
}
const phone = () => matchMedia('(pointer:coarse)').matches

export class Guest {
  /** max: the biggest picture size worth keeping, such as less for a tile. */
  static async load(blob, name, max = phone() ? 2048 : 8192) {
    const buf = await blob.arrayBuffer()
    const gltf = await new Promise((ok, no) => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).register(lightShapes).parse(buf, '', ok, no)).catch(e => { throw /DRACO|KTX2/i.test(e.message) ? new Error('It uses Draco or KTX2 compression, which Keggers can’t read. Export it again without compression.') : e instanceof SyntaxError || e instanceof RangeError ? new Error('The file is damaged, or it isn’t really a 3D model') : e })
    let any = false; gltf.scene?.traverse(o => { any ||= o.isMesh }); if (!any) throw new Error('There is no 3D shape in it')
    await shrink(gltf.scene, max)
    return new Guest(gltf, name)
  }
  constructor(gltf, name) {
    this.name = name; this.group = new THREE.Group(); this.scene = gltf.scene; this.group.add(gltf.scene)
    this.worn = []; this.meshes = []; this.bones = []; this.morphs = []
    gltf.scene.traverse(o => {
      if (o.isBone) this.bones.push(o)
      if (o.isMesh) {
        o.castShadow = o.receiveShadow = true; o.frustumCulled = false; this.meshes.push(o)
        o.geometry = o.geometry.clone(); if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals()
        o.userData.rest = new Float32Array(o.geometry.attributes.position.count * 3); o.userData.nor = new Float32Array(o.userData.rest.length)
        const p = o.geometry.attributes.position, n = o.geometry.attributes.normal, v = new THREE.Vector3()
        for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).toArray(o.userData.rest, i * 3); v.fromBufferAttribute(n, i).toArray(o.userData.nor, i * 3) }
        o.geometry.setAttribute('position', new THREE.BufferAttribute(o.userData.rest.slice(), 3))
        for (const { name: k } of o.userData.shapes || []) if (!this.morphs.includes(k)) this.morphs.push(k)
      }
    })
    this.scene.updateMatrixWorld(true)
    this.map = mapBones(this.bones); this.missing = NEED.filter(k => !this.map[k]); this.rigged = this.missing.length === 0
    this.rest = new Map(this.bones.map(b => [b, { q: b.quaternion.clone(), w: b.getWorldQuaternion(new THREE.Quaternion()), p: b.position.clone(), at: b.getWorldPosition(new THREE.Vector3()) }]))
    const box = this.bounds(); this.size0 = box.getSize(new THREE.Vector3()).y || 1; this.tall = this.size0
    this.regions()
    let tris = 0, verts = 0
    for (const m of this.meshes) { verts += m.geometry.attributes.position.count; tris += (m.geometry.index?.count || m.geometry.attributes.position.count) / 3 }
    this.info = { meshes: this.meshes.length, verts, tris: Math.round(tris), bones: this.bones.length, matched: Object.keys(this.map).length, missing: this.missing, morphs: this.morphs.length, height: this.size0, clips: gltf.animations.length }
  }
  /** Give the graphics memory back when switching to another model. */
  dispose() { this.group.traverse(o => { if (!o.isMesh) return; o.geometry.dispose(); o.skeleton?.dispose(); for (const m of [].concat(o.material)) { for (const k in m) if (m[k]?.isTexture) { m[k].source?.data?.close?.(); m[k].dispose() } m.dispose() } }) }
  bounds() { const b = new THREE.Box3(), v = new THREE.Vector3(); this.group.updateMatrixWorld(true); for (const m of [...this.meshes, ...this.worn]) { if (!m.visible) continue; m.skeleton?.update(); const n = m.geometry.attributes.position.count, step = Math.max(1, Math.floor(n / 4000)); for (let i = 0; i < n; i += step) { m.getVertexPosition(i, v); b.expandByPoint(v.applyMatrix4(m.matrixWorld)) } } return b }
  /** How much each vertex belongs to arms, legs, belly, chest: from its bones when rigged. */
  regions() {
    if (!this.rigged) return
    const kind = new Map(), M = this.map
    const mark = (b, k) => b?.traverse(o => { if (o.isBone) kind.set(o, k) })
    mark(M.root || M.spine05, 'belly'); mark(M.spine03, 'belly'); mark(M.spine01, 'chest'); mark(M.neck01, 'head')
    for (const s of ['L', 'R']) { mark(M['upperarm01.' + s], 'arms'); mark(M['upperleg01.' + s], 'legs'); mark(M['wrist.' + s], 'none'); mark(M['foot.' + s], 'none') }
    this.kinds = ['belly', 'chest', 'arms', 'legs']
    const a = M['upperleg01.L'], hipY = this.rest.get(a).at.y, chestY = this.rest.get(M['upperarm01.L']).at.y
    for (const m of this.meshes) {
      if (!m.isSkinnedMesh) continue
      const J = m.geometry.attributes.skinIndex, W = m.geometry.attributes.skinWeight, n = J.count, R = (m.userData.reg = new Float32Array(n * 4)), v = new THREE.Vector3()
      for (let i = 0; i < n; i++) {
        for (let c = 0; c < 4; c++) { const w = W.getComponent(i, c); if (!w) continue; const k = this.kinds.indexOf(kind.get(m.skeleton.bones[J.getComponent(i, c)])); if (k >= 0) R[i * 4 + k] += w }
        // A belly grows forward, fullest halfway between hips and chest.
        m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld); const t = (v.y - hipY) / (chestY - hipY); const b = R[i * 4] + R[i * 4 + 1]
        R[i * 4] = b * Math.exp(-(((t - 0.3) / 0.34) ** 2)); R[i * 4 + 1] = b * Math.exp(-(((t - 0.8) / 0.22) ** 2))
      }
    }
  }
  shape(s) {
    const k = this.size0
    for (const m of this.meshes) {
      const P = m.geometry.attributes.position, rest = m.userData.rest, N = m.userData.nor, R = m.userData.reg
      const sc = m.isSkinnedMesh ? 1 / (m.skeleton.boneInverses.length ? m.getWorldScale(new THREE.Vector3()).x || 1 : 1) : 1
      const on = (m.userData.shapes || []).filter(t => s.morphs[t.name]), sum = (from, part) => { const a = from.slice(); for (const t of on) { const h = t[part], w = s.morphs[t.name]; if (h) for (let k = 0; k < h.at.length; k++) for (let c = 0; c < 3; c++) a[h.at[k] * 3 + c] += h.d[k * 3 + c] * w } return a }
      const from = on.length ? sum(rest, 'pos') : rest
      for (let i = 0; i < rest.length / 3; i++) {
        let d = s.overall * 0.02
        if (R) d += s.belly * 0.075 * R[i * 4] * (0.45 + 0.75 * Math.max(0, N[i * 3 + 2])) + s.chest * 0.035 * R[i * 4 + 1] + s.arms * 0.022 * R[i * 4 + 2] + s.legs * 0.03 * R[i * 4 + 3]
        d *= k / 1.75 * sc
        P.array[i * 3] = from[i * 3] + N[i * 3] * d; P.array[i * 3 + 1] = from[i * 3 + 1] + N[i * 3 + 1] * d; P.array[i * 3 + 2] = from[i * 3 + 2] + N[i * 3 + 2] * d
      }
      P.needsUpdate = true
      if (s.overall || s.belly || s.chest || s.arms || s.legs) m.geometry.computeVertexNormals(); else { m.geometry.attributes.normal.array.length === N.length && m.geometry.setAttribute('normal', new THREE.BufferAttribute(on.some(t => t.nor) ? sum(N, 'nor') : N.slice(), 3)) }
    }
    this.group.scale.setScalar(s.height / 100 / k)
  }
  pose(p) {
    if (!this.rigged || !p) { for (const [b, r] of this.rest) b.quaternion.copy(r.q); return }
    const M = this.map, at = n => this.rest.get(M[n])?.at
    const world = solve(n => at(n), p)
    const canon = new Map(Object.entries(M).map(([k, b]) => [b, k])), inv = new THREE.Quaternion()
    const base = this.scene.getWorldQuaternion(new THREE.Quaternion())
    const now = new Map()
    for (const b of this.bones) {
      const r = this.rest.get(b), par = b.parent, pr = this.rest.get(par), pn = now.get(par)
      let w
      const c = canon.get(b)
      if (c && world[c]) w = world[c].clone().multiply(r.w)
      else w = pn ? pn.clone().multiply(pr.w.clone().invert()).multiply(r.w) : r.w.clone()
      const pw = pn || (pr ? pr.w : par.getWorldQuaternion(new THREE.Quaternion()))
      b.quaternion.copy(inv.copy(pw).invert().multiply(w)); now.set(b, w)
    }
  }
}
