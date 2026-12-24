// The character: one MakeHuman body, reshaped on the CPU the way MakeHuman does it (weighted
// shape targets, then joints re-placed on the new shape), so the skeleton always fits the body.
import * as THREE from 'three'

const Q = 1 / 1000 // int16 steps back to decimetres
const clamp = THREE.MathUtils.clamp

/** Weights of "min / average / max" for a 0..1 slider. */
function three3(v) {
  if (v <= 0.5) return [1 - v * 2, v * 2, 0]
  return [0, 2 - v * 2, v * 2 - 1]
}

export class Human {
  constructor(geo) {
    this.geo = geo
    const b = geo.get('base')
    this.N = b.length / 3
    this.template = Float32Array.from(b, v => v * Q)
    this.shape = new Float32Array(this.template) // shaped rest pose, metres
    this.targets = new Map()
    this.meshes = new Map() // name -> SkinnedMesh
    this.group = new THREE.Group()
    this.bones = geo.bones.map(([name]) => Object.assign(new THREE.Bone(), { name }))
    this.bone = Object.fromEntries(this.bones.map(x => [x.name, x]))
    geo.bones.forEach(([, p], i) => (p < 0 ? this.group : this.bones[p]).add(this.bones[i]))
    this.skeleton = new THREE.Skeleton(this.bones, this.bones.map(() => new THREE.Matrix4()))
    this.jointHead = geo.get('jointHead')
    this.jointTail = geo.get('jointTail')
    this.head = this.bones.map(() => new THREE.Vector3())
    this.tail = this.bones.map(() => new THREE.Vector3())
    this.at = Object.fromEntries(geo.bones.map(([n], i) => [n, i]))
    this.height = 1.75
  }

  target(name) {
    let t = this.targets.get(name)
    if (!t) {
      if (name.startsWith('mh:')) return null
      const di = this.geo.get(`t.${name}.i`)
      const i = new Uint16Array(di.length)
      for (let k = 0, s = 0; k < di.length; k++) i[k] = s += di[k]
      this.targets.set(name, (t = { i, d: this.geo.get(`t.${name}.d`) }))
    }
    return t
  }

  /** Reshape from the character's numbers. */
  morph(s) {
    const w = new Map()
    const add = (name, v) => { if (Math.abs(v) > 1e-4) w.set(name, (w.get(name) || 0) + v) }
    const old = clamp((s.age - 25) / 60, 0, 1)
    // MakeHuman keeps its real fat and thin shapes in the low-muscle set, so weight is added on top of muscle.
    const fat = Math.max(0, s.weight - 0.5) * 1.5, thin = Math.max(0, 0.5 - s.weight) * 1.7
    const strong = three3(s.muscle)
    const race = [s.african, s.asian, s.european]
    const rs = race[0] + race[1] + race[2] || 1
    for (const [sex, sw] of [['male', 1 - (s.curves || 0)], ['female', s.curves || 0]]) {
      if (sw) for (const [age, aw] of [['young', 1 - old], ['old', old]]) {
        ;['african', 'asian', 'caucasian'].forEach((r, k) => add(`${r}-${sex}-${age}`, (sw * aw * race[k]) / rs))
        ;['min', 'average', 'max'].forEach((m, a) => add(`u-${sex}-${age}-${m}-average`, sw * aw * strong[a]))
        add(`u-${sex}-${age}-min-max`, sw * aw * fat); add(`u-${sex}-${age}-min-min`, sw * aw * thin)
      }
    }
    for (const k in s.shape) if (s.shape[k]) add(k + (s.shape[k] < 0 ? '-' : '+'), Math.abs(s.shape[k]))
    if (s.headShape && s.headShape !== 'natural') add('head-' + s.headShape, 0.7)
    for (const k in s.extra) add(k, s.extra[k])
    for (const k in s.expression) add('x-' + k, s.expression[k])

    const v = this.shape, t0 = this.template
    v.set(t0)
    for (const [name, k] of w) {
      const t = this.target(name); if (!t) continue // a MakeHuman slider whose shape couldn't be downloaded
      const { i, d } = t, n = i.length, q = k * Q
      for (let a = 0; a < n; a++) {
        const o = i[a] * 3
        v[o] += d[a] * q; v[o + 1] += d[n + a] * q; v[o + 2] += d[2 * n + a] * q
      }
    }
    let lo = 1e9, hi = -1e9
    for (let i = 1; i < 13380 * 3; i += 3) { if (v[i] < lo) lo = v[i]; if (v[i] > hi) hi = v[i] }
    const k = s.height / 100 / (hi - lo)
    this.unit = k // metres per decimetre of template
    for (let i = 0; i < v.length; i += 3) { v[i] *= k; v[i + 1] = (v[i + 1] - lo) * k; v[i + 2] *= k }
    this.height = s.height / 100

    // Joints sit at the middle of small marker cubes that move with the shape.
    const mid = (src, i, out) => {
      out.set(0, 0, 0)
      for (let c = 0; c < 48; c++) { const o = src[i * 48 + c] * 3; out.x += v[o]; out.y += v[o + 1]; out.z += v[o + 2] }
      return out.multiplyScalar(1 / 48)
    }
    this.geo.bones.forEach(([, p], i) => {
      mid(this.jointHead, i, this.head[i]); mid(this.jointTail, i, this.tail[i])
      this.bones[i].position.copy(this.head[i])
      if (p >= 0) this.bones[i].position.sub(this.head[p])
      this.skeleton.boneInverses[i].makeTranslation(-this.head[i].x, -this.head[i].y, -this.head[i].z)
    })
    for (const m of this.meshes.values()) this.fit(m)
    this.volume = this.measureVolume()
  }

  measureVolume() {
    const m = this.meshes.get('body')
    if (!m) return 0.075
    const ix = this.geo.get('body.idx'), vert = this.geo.get('body.vert'), v = this.shape
    let vol = 0
    for (let i = 0; i < ix.length; i += 3) {
      const a = vert[ix[i]] * 3, b = vert[ix[i + 1]] * 3, c = vert[ix[i + 2]] * 3
      vol += v[a] * (v[b + 1] * v[c + 2] - v[b + 2] * v[c + 1]) + v[a + 1] * (v[b + 2] * v[c] - v[b] * v[c + 2]) + v[a + 2] * (v[b] * v[c + 1] - v[b + 1] * v[c])
    }
    return Math.abs(vol) / 6
  }

  /** Build a skinned mesh from a named part of the asset file. */
  mesh(name, material, { scale, layer = 0 } = {}) {
    const g = this.geo, geom = new THREE.BufferGeometry()
    const vert = g.get(name + '.vert'), n = vert.length
    const ji = g.get(name + '.ji'), jw = g.get(name + '.jw')
    const J = new Uint16Array(n * 4), W = new Float32Array(n * 4)
    for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { J[i * 4 + k] = ji[vert[i] * 4 + k]; W[i * 4 + k] = jw[vert[i] * 4 + k] / 255 }
    geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
    geom.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
    geom.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.get(name + '.uv')), 2))
    geom.setAttribute('skinIndex', new THREE.BufferAttribute(J, 4))
    geom.setAttribute('skinWeight', new THREE.BufferAttribute(W, 4))
    geom.setIndex(new THREE.BufferAttribute(new Uint16Array(g.get(name + '.idx')), 1))
    const m = new THREE.SkinnedMesh(geom, material)
    m.name = name
    m.frustumCulled = false
    m.castShadow = m.receiveShadow = true
    m.userData = { vert, refs: g.get(name + '.refs'), w: g.get(name + '.w'), off: g.get(name + '.off'), inf: g.has(name + '.inf') ? g.get(name + '.inf') : null, scale, layer }
    // Where each point sits on the unshaped template, in decimetres: a stable address for paint, beards and patterns.
    geom.setAttribute('tpos', new THREE.BufferAttribute(this.bindTo(m, this.template), 3))
    m.bind(this.skeleton, new THREE.Matrix4())
    this.meshes.set(name, m)
    this.group.add(m)
    this.fit(m)
    return m
  }

  drop(name) {
    const m = this.meshes.get(name)
    if (!m) return
    this.group.remove(m); m.geometry.dispose(); this.meshes.delete(name)
  }

  bindTo(m, v) {
    const { vert, refs, w, off, scale } = m.userData
    const sc = [1, 1, 1]
    if (scale) for (let a = 0; a < 3; a++) if (scale[a][2]) sc[a] = Math.abs(v[scale[a][0] * 3 + a] - v[scale[a][1] * 3 + a]) / scale[a][2]
    const src = new Float32Array(refs.length), out = new Float32Array(vert.length * 3)
    for (let i = 0; i < refs.length; i += 3)
      for (let a = 0; a < 3; a++) src[i + a] = v[refs[i] * 3 + a] * w[i] + v[refs[i + 1] * 3 + a] * w[i + 1] + v[refs[i + 2] * 3 + a] * w[i + 2] + off[i + a] * sc[a]
    for (let i = 0; i < vert.length; i++) for (let a = 0; a < 3; a++) out[i * 3 + a] = src[vert[i] * 3 + a]
    return out
  }

  /** Lay a mesh onto the current shape. */
  fit(m) {
    const { vert, inf, layer } = m.userData, geom = m.geometry
    const P = this.bindTo(m, this.shape)
    let N = smoothNormals(P, geom.userData.full || geom.index.array, vert)
    if (inf || layer) {
      const u = this.unit
      for (let i = 0; i < vert.length; i++) { const k = ((inf ? inf[vert[i]] : 0) + layer) * u; for (let a = 0; a < 3; a++) P[i * 3 + a] += N[i * 3 + a] * k }
      N = smoothNormals(P, geom.userData.full || geom.index.array, vert)
    }
    geom.attributes.position.array.set(P); geom.attributes.position.needsUpdate = true
    geom.attributes.normal.array.set(N); geom.attributes.normal.needsUpdate = true
  }

  /** Leave out skin that is under clothes, so nothing pokes through. */
  hideSkin(sets) {
    const m = this.meshes.get('body'), geom = m.geometry
    const full = (geom.userData.full ||= geom.index.array.slice())
    const gone = new Uint8Array(this.N)
    for (const s of sets) for (const i of s) gone[i] = 1
    const vert = m.userData.vert, out = []
    for (let i = 0; i < full.length; i += 3) {
      const a = full[i], b = full[i + 1], c = full[i + 2]
      if (!(gone[vert[a]] && gone[vert[b]] && gone[vert[c]])) out.push(a, b, c)
    }
    geom.setIndex(out)
  }

  /** Posed positions of a mesh in world space, worked out once per pose. */
  posed(m) {
    this.group.updateMatrixWorld(true)
    this.skeleton.update()
    const P = m.geometry.attributes.position.array, J = m.geometry.attributes.skinIndex.array, W = m.geometry.attributes.skinWeight.array
    const M = this.skeleton.boneMatrices, out = new Float32Array(P.length)
    for (let i = 0, k = 0; i < P.length; i += 3, k += 4) {
      const x = P[i], y = P[i + 1], z = P[i + 2]
      let X = 0, Y = 0, Z = 0
      for (let c = 0; c < 4; c++) {
        const w = W[k + c]; if (!w) continue
        const o = J[k + c] * 16
        X += w * (M[o] * x + M[o + 4] * y + M[o + 8] * z + M[o + 12])
        Y += w * (M[o + 1] * x + M[o + 5] * y + M[o + 9] * z + M[o + 13])
        Z += w * (M[o + 2] * x + M[o + 6] * y + M[o + 10] * z + M[o + 14])
      }
      out[i] = X; out[i + 1] = Y; out[i + 2] = Z
    }
    return out
  }
}

export function smoothNormals(P, ix, vert) {
  let top = 0
  for (let i = 0; i < vert.length; i++) if (vert[i] > top) top = vert[i]
  const acc = new Float32Array((top + 1) * 3), N = new Float32Array(P.length)
  for (let i = 0; i < ix.length; i += 3) {
    const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2]
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx
    for (const q of [ix[i], ix[i + 1], ix[i + 2]]) { const o = vert[q] * 3; acc[o] += x; acc[o + 1] += y; acc[o + 2] += z }
  }
  for (let i = 0; i < vert.length; i++) {
    const o = vert[i] * 3, l = Math.hypot(acc[o], acc[o + 1], acc[o + 2]) || 1
    N[i * 3] = acc[o] / l; N[i * 3 + 1] = acc[o + 1] / l; N[i * 3 + 2] = acc[o + 2] / l
  }
  return N
}
