// Dresses models that aren't the built-in guy. The wardrobe fits MakeHuman's body, so we stand an
// invisible MakeHuman body where the model stands, pull its skin onto the model's surface, and let the
// clothes follow. Works with a skeleton (clothes then move with it) or with nothing but a mesh.
import * as THREE from 'three'
import { Human, smoothNormals } from './human.js'
import { applyPose, expand } from './poses.js'
import { GARMENTS, clothMaterial, styleCloth } from './wear.js'
import { Cloud, soft, worldPoints, indexOf } from './cloud.js'

const V = (...a) => new THREE.Vector3(...a), SKIN = 13380, SIDES = [['L', 1], ['R', -1]]
const PLAIN = { age: 30, weight: 0.5, muscle: 0.5, african: 0, asian: 0, european: 1, height: 175, shape: {}, extra: {}, expression: {} }
const GAP = { under: 0.002, bottom: 0.004, feet: 0.004, top: 0.008, full: 0.007, hat: 0.009, face: 0.001, hands: 0.003 }
const ARMS = { out: [1, 0, 0], angled: [0.72, -0.7, 0], down: [0.2, -1, 0.04] }
let shared // the invisible body and what we know about it, made once

function dummy(geo) {
  if (shared) return shared
  const h = new Human(geo), vert = geo.get('body.vert'), idx = Uint32Array.from(geo.get('body.idx'), i => vert[i]), same = Uint32Array.from({ length: h.N }, (_, i) => i), nb = Array.from({ length: SKIN }, () => new Set())
  for (let i = 0; i < idx.length; i += 3) for (let e = 0; e < 3; e++) { const a = idx[i + e], b = idx[i + (e + 1) % 3]; if (a < SKIN && b < SKIN) { nb[a].add(b); nb[b].add(a) } }
  // Clothes are also pinned to helper points around the body; those follow the nearest skin.
  const T = h.template, near = new Uint16Array(h.N); for (let i = 0; i < h.N; i++) { if (i < SKIN) { near[i] = i; continue } let best = 1e9; for (let j = 0; j < SKIN; j++) { const x = T[i * 3] - T[j * 3], y = T[i * 3 + 1] - T[j * 3 + 1], z = T[i * 3 + 2] - T[j * 3 + 2], d = x * x + y * y + z * z; if (d < best && nb[j].size) { best = d; near[i] = j } } }
  const seg = geo.bones.map(([n], i) => { for (let k = i; k >= 0; k = geo.bones[k][1]) { const [b, s] = geo.bones[k][0].split('.'); if (/^(neck0|head)/.test(b)) return 'head'; if (/^upperarm/.test(b)) return 'ua' + s; if (/^lowerarm/.test(b)) return 'fa' + s; if (/^wrist/.test(b)) return 'ha' + s; if (/^upperleg/.test(b)) return 'ul' + s; if (/^lowerleg/.test(b)) return 'll' + s; if (/^foot/.test(b)) return 'ft' + s; if (/^(spine|clavicle|root|pelvis)/.test(b)) return 'trunk' } return 'trunk' })
  return (shared = { h, idx, same, nb: nb.map(s => [...s]), near, seg })
}

export class Tailor {
  constructor(C, guest) { this.C = C; this.g = guest; this.on = new Map(); this.key = null; this.run = 0 }

  /** Put the clothes in `wear` on the model. `turned` stands it on the floor facing us, in its fitting pose. */
  async dress(G, turned) {
    const run = ++this.run, want = new Map(), w = G.wear || {}, g = this.g
    for (const slot of ['full', 'bottom', 'top', 'feet', 'hat', 'face', 'hands']) { if (w.full && (slot === 'bottom' || slot === 'top')) continue; if (w[slot]) want.set(w[slot].id, { ...w[slot], slot }) }
    const key = JSON.stringify([G.overall, G.belly, G.chest, G.arms, G.legs, G.morphs, G.off, G.loose, g.rigged ? 0 : [G.turn, G.stance]])
    if (key !== this.key || !want.size) { this.strip(); this.key = null }
    for (const [id, m] of this.on) if (!want.has(id)) this.off(id, m)
    if (want.size && !this.key) { turned(); this.wrap(G); this.key = key }
    for (const [id, o] of want) {
      let m = this.on.get(id)
      if (!m) {
        const it = await this.C.garment(id); if (run !== this.run) return; if (!it) continue
        const map = it.tex ? await this.C.texture(it.tex) : null, nrm = it.nrm ? await this.C.texture(it.nrm) : null; if (run !== this.run) return
        m = this.sew(id, it, o.slot, map, nrm, G); this.on.set(id, m); g.group.add(m); g.worn = [...this.on.values()]
      }
      styleCloth(m.material, GARMENTS[id] ? id : 'shoes1', o, m.userData.avg)
      if (!GARMENTS[id]) { m.material.userData.u.keep.value = o.color ? 0 : 1; if (o.color) m.material.userData.u.tint.value.set(o.color) }
    }
    this.cover()
  }
  off(id, m) { this.g.group.remove(m); m.geometry.dispose(); m.material.dispose(); m.skeleton?.dispose(); this.on.delete(id); this.g.worn = [...this.on.values()] }
  strip() { for (const [id, m] of [...this.on]) this.off(id, m) }
  show(v) { if (this.shown === v) return; this.shown = v; for (const m of this.on.values()) m.visible = v; this.cover() }

  // ---- where the model's joints are
  joints(base, parts, G) {
    const g = this.g, J = {}, box = new THREE.Box3(), v = V(); for (const p of parts) for (let i = 0; i < p.P.length; i += 3) box.expandByPoint(v.fromArray(p.P, i))
    const top = box.max.y, H = top - box.min.y, size = box.getSize(V()), all = this.cloud.p, n = this.cloud.n
    if (g.rigged) {
      for (const k in g.map) J[k] = g.map[k].getWorldPosition(V())
      this.kind = 'body'; return { J, H, dirs: null, top }
    }
    // A head or bust: scale by how deep the head is, and hang the rest of the invisible body below it.
    const deep = (lo, hi, w = 9) => { let a = 1e9, b = -1e9; for (let i = 0; i < n; i++) { const y = all[i * 6 + 1]; if (y > lo && y < hi && Math.abs(all[i * 6]) < w) { a = Math.min(a, all[i * 6 + 2]); b = Math.max(b, all[i * 6 + 2]) } } return [a, b] }
    this.kind = size.z / H > 0.5 && size.x / H < 1.6 ? 'head' : 'body'; let tall = H, y0 = box.min.y
    if (this.kind === 'head') { const [a, b] = deep(top - H * 0.45, top); tall = (b - a) / base.headDeep; y0 = top - tall }
    const at = k => base.J[k].clone().multiplyScalar(tall).add(V(0, y0, 0))
    const [za, zb] = this.kind === 'head' ? deep(top - H * 0.45, top) : deep(y0 + tall * 0.55, y0 + tall * 0.72, tall * 0.1), dz = (za + zb) / 2 - (this.kind === 'head' ? base.headZ : base.trunkZ) * tall
    for (const k in base.J) J[k] = at(k).add(V(0, 0, dz))
    if (this.kind === 'head') return { J, H: tall, dirs: null, top }
    { const [a, b] = deep(top - tall * 0.07, top, tall * 0.1); J.head.z = base.J.head.z * tall + (a + b) / 2 - base.headZ * tall }
    const dirs = { arm: [], fore: [], thigh: [], shin: [] }
    const centre = (from, dir, d, near) => { const c = from.clone().addScaledVector(dir, d), s = V(); let k = 0; for (let i = 0; i < n; i++) { v.fromArray(all, i * 6).sub(c); const t = v.dot(dir); if (Math.abs(t) < tall * 0.014 && v.lengthSq() < near * near) { s.add(v.addScaledVector(dir, -t)); k++ } } return k > 5 ? c.add(s.divideScalar(k)) : c }
    for (const [s, sg] of SIDES) {
      const sh = J['upperarm01.' + s], L = base.arm * tall; let tip = null, far = 0
      if (G.stance && ARMS[G.stance]) tip = sh.clone().addScaledVector(V(ARMS[G.stance][0] * sg, ARMS[G.stance][1], ARMS[G.stance][2]).normalize(), L)
      else { for (let i = 0; i < n; i++) { v.fromArray(all, i * 6); if (v.x * sg < tall * 0.12 || v.y < y0 + tall * 0.33) continue; const d = v.distanceTo(sh); if (d > far && d < L * 1.25) { far = d; tip = v.clone() } } tip ||= sh.clone().add(V(sg * 0.2, -1, 0).setLength(L)) }
      const line = tip.clone().sub(sh), len = line.length(); line.normalize()
      const el = centre(sh, line, len * base.elbow, tall * 0.075), fd = tip.clone().sub(el), wr = centre(el, fd.clone().normalize(), fd.length() * base.wrist, tall * 0.05)
      J['lowerarm01.' + s] = el; J['wrist.' + s] = wr; dirs.arm.push(el.clone().sub(sh).normalize().toArray()); dirs.fore.push(wr.clone().sub(el).normalize().toArray())
      const hip = J['upperleg01.' + s], low = (y, w) => { const c = V(); let k = 0; for (let i = 0; i < n; i++) { v.fromArray(all, i * 6); if (v.x * sg > 0 && Math.abs(v.x) < tall * w && Math.abs(v.y - y0 - tall * y) < tall * 0.012) { c.add(v); k++ } } return k > 5 ? c.divideScalar(k) : null }
      const kn = low(base.J['lowerleg01.' + s].y, 0.2), ft = low(base.J['foot.' + s].y, 0.28); if (kn) { kn.y = J['lowerleg01.' + s].y; J['lowerleg01.' + s] = kn } if (ft) { ft.y = J['foot.' + s].y; ft.z = kn ? Math.min(ft.z, kn.z) : ft.z; J['foot.' + s] = ft }
      dirs.thigh.push(J['lowerleg01.' + s].clone().sub(hip).normalize().toArray()); dirs.shin.push(J['foot.' + s].clone().sub(J['lowerleg01.' + s]).normalize().toArray())
    }
    return { J, H: tall, dirs, top }
  }
  /** Joints and sizes of the plain body, as fractions of its height. */
  measure(h) {
    if (shared.base) return shared.base
    applyPose(h, expand('tpose')); const P = this.pose(h), J = {}, H = 1.75; let lo = 1e9; for (let i = 0; i < SKIN; i++) lo = Math.min(lo, P[i * 3 + 1])
    for (const b of h.bones) J[b.name] = b.getWorldPosition(V()).sub(V(0, lo, 0)).divideScalar(H)
    const span = (a, b, w) => { let p = 1e9, q = -1e9; for (let i = 0; i < SKIN; i++) { const y = (P[i * 3 + 1] - lo) / H; if (y > a && y < b && Math.abs(P[i * 3]) < w * H) { p = Math.min(p, P[i * 3 + 2]); q = Math.max(q, P[i * 3 + 2]) } } return [p / H, q / H] }
    const [a, b] = span(0.55, 0.72, 0.1), [c, d] = span(0.93, 1, 0.1); let tip = 0; for (let i = 0; i < SKIN; i++) tip = Math.max(tip, P[i * 3])
    const s = J['upperarm01.L'], e = J['lowerarm01.L'], w = J['wrist.L'], arm = tip / H - s.x, el = s.distanceTo(e)
    return (shared.base = { J, trunkZ: (a + b) / 2, headDeep: d - c, headZ: (c + d) / 2, arm, elbow: el / arm, wrist: e.distanceTo(w) / (arm - el) })
  }
  /** Every point of the invisible body in its current pose. */
  pose(h) {
    const ji = this.C.geo.get('body.ji'), jw = this.C.geo.get('body.jw'); h.group.updateMatrixWorld(true); h.skeleton.update()
    return this.bend(h.shape, h.N, i => i, ji, jw, h.skeleton.boneMatrices)
  }
  bend(P, n, ref, ji, jw, M) {
    const out = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) { const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], r = ref(i) * 4; let X = 0, Y = 0, Z = 0, W = 0; for (let k = 0; k < 4; k++) { const w = jw[r + k]; if (!w) continue; const o = ji[r + k] * 16; W += w; X += w * (M[o] * x + M[o + 4] * y + M[o + 8] * z + M[o + 12]); Y += w * (M[o + 1] * x + M[o + 5] * y + M[o + 9] * z + M[o + 13]); Z += w * (M[o + 2] * x + M[o + 6] * y + M[o + 10] * z + M[o + 14]) } W ||= 1; out[i * 3] = X / W; out[i * 3 + 1] = Y / W; out[i * 3 + 2] = Z / W }
    return out
  }

  // ---- stand the invisible body in the model's place and pull its skin onto the model
  wrap(G) {
    const { h, idx, same, nb, near, seg } = dummy(this.C.geo), g = this.g; g.group.updateMatrixWorld(true); h.morph(PLAIN); const base = this.measure(h)
    const parts = (this.parts = g.meshes.filter(m => m.visible).map(m => ({ m, soft: soft(m), P: worldPoints(m), ix: indexOf(m) }))), firm = parts.filter(p => !p.soft), use = firm.length ? firm : parts
    let lo = 1e9, hi = -1e9; for (const p of use) for (let i = 1; i < p.P.length; i += 3) { lo = Math.min(lo, p.P[i]); hi = Math.max(hi, p.P[i]) }
    this.cloud = Cloud.of(use, (hi - lo) * 0.0042, (hi - lo) * 0.0075)
    const { J, H, dirs } = this.joints(base, use, G), k = H / 1.75; this.k = k
    h.morph({ ...PLAIN, height: H * 100 }); applyPose(h, { ...expand('tpose'), ...(dirs || {}) }); h.group.updateMatrixWorld(true)
    const B = n => h.bone[n].getWorldPosition(V()), mid = (f, n) => f(n + '.L').add(f(n + '.R')).multiplyScalar(0.5), A = n => J[n].clone(), Mx = {}
    const place = (a, b, a2, b2, sx = 1) => { // move a->b onto a2->b2: stretch along it, keep the thickness
      const d = b.clone().sub(a), e = b2.clone().sub(a2), l = e.length() / (d.length() || 1), u = d.clone().normalize(), q = new THREE.Quaternion().setFromUnitVectors(u, e.normalize()), s = new THREE.Matrix4().set(1 + (l - 1) * u.x * u.x, (l - 1) * u.x * u.y, (l - 1) * u.x * u.z, 0, (l - 1) * u.x * u.y, 1 + (l - 1) * u.y * u.y, (l - 1) * u.y * u.z, 0, (l - 1) * u.x * u.z, (l - 1) * u.y * u.z, 1 + (l - 1) * u.z * u.z, 0, 0, 0, 0, 1)
      return new THREE.Matrix4().makeTranslation(a2.x, a2.y, a2.z).multiply(new THREE.Matrix4().makeRotationFromQuaternion(q)).multiply(new THREE.Matrix4().makeScale(sx, 1, 1)).multiply(s).multiply(new THREE.Matrix4().makeTranslation(-a.x, -a.y, -a.z))
    }
    const wide = THREE.MathUtils.clamp(A('upperarm01.L').distanceTo(A('upperarm01.R')) / B('upperarm01.L').distanceTo(B('upperarm01.R')), 0.75, 1.35)
    Mx.trunk = place(mid(B, 'upperleg01'), mid(B, 'upperarm01'), mid(A, 'upperleg01'), mid(A, 'upperarm01'), wide)
    const hd = J.head ? A('head') : B('head').applyMatrix4(Mx.trunk); Mx.head = new THREE.Matrix4().makeTranslation(...hd.sub(B('head')).toArray())
    for (const [s] of SIDES) for (const [a, b, c, up, lw, end] of [['upperarm01', 'lowerarm01', 'wrist', 'ua', 'fa', 'ha'], ['upperleg01', 'lowerleg01', 'foot', 'ul', 'll', 'ft']]) { const [x, y, z] = [a, b, c].map(n => `${n}.${s}`); Mx[up + s] = place(B(x), B(y), A(x), A(y)); Mx[lw + s] = place(B(y), B(z), A(y), A(z)); Mx[end + s] = new THREE.Matrix4().makeTranslation(...A(z).sub(B(z)).toArray()) }
    this.M = new Float32Array(h.bones.length * 16); h.skeleton.update(); const bm = new THREE.Matrix4(); h.bones.forEach((_, i) => bm.fromArray(h.skeleton.boneMatrices, i * 16).premultiply(Mx[seg[i]]).toArray(this.M, i * 16))
    const start = this.bend(h.shape, h.N, i => i, this.C.geo.get('body.ji'), this.C.geo.get('body.jw'), this.M), S = start.slice(), goal = new Float32Array(SKIN * 3), sure = new Uint8Array(SKIN), D = new Float32Array(SKIN * 3)
    for (const [reach, smooth] of [[0.1, 30], [0.07, 18], [0.04, 10], [0.025, 5]]) {
      const N = smoothNormals(S, idx, same), R = reach * H
      for (let i = 0; i < SKIN; i++) {
        const o = i * 3; sure[i] = 0; if (!nb[i].length) continue
        const t = this.cloud.along(S[o], S[o + 1], S[o + 2], N[o], N[o + 1], N[o + 2], -R, R); if (!t.length) continue
        let first = 1e9; for (const x of t) if (Math.abs(x) < Math.abs(first)) first = x; let far = first; for (const x of t) if (x > far && x < first + H * 0.02) far = x // the outer layer, if there are several
        sure[i] = 1; for (let a = 0; a < 3; a++) goal[o + a] = S[o + a] + N[o + a] * far - start[o + a]
      }
      for (let r = 0; r < smooth; r++) for (let i = 0; i < SKIN; i++) { const l = nb[i]; if (!l.length) continue; const w = sure[i] ? 0.8 : 0; for (let a = 0; a < 3; a++) { let s = 0; for (const j of l) s += D[j * 3 + a]; D[i * 3 + a] = w * goal[i * 3 + a] + (1 - w) * (s / l.length) } }
      for (let i = 0; i < SKIN * 3; i++) S[i] = start[i] + D[i]
    }
    this.D = D; this.near = near
    // Which bit of the invisible body lies under each point of the model: tells us what clothes hide.
    const N = smoothNormals(S, idx, same), pts = new Float32Array(SKIN * 6); for (let i = 0; i < SKIN; i++) for (let a = 0; a < 3; a++) { pts[i * 6 + a] = nb[i].length ? S[i * 3 + a] : 99; pts[i * 6 + 3 + a] = N[i * 3 + a] } for (let i = 0; i < SKIN; i++) if (!nb[i].length) for (let a = 0; a < 3; a++) pts[i * 6 + a] = S[a]
    const skin = new Cloud(pts, H * 0.02)
    for (const p of parts) { if (p.soft) continue; const q = (p.under = new Int32Array(p.P.length / 3).fill(-1)); for (let i = 0; i < q.length; i++) { const x = p.P[i * 3], y = p.P[i * 3 + 1], z = p.P[i * 3 + 2]; let best = (H * 0.022) ** 2; skin.around(x, y, z, j => { const o = j * 6, dx = x - pts[o], dy = y - pts[o + 1], dz = z - pts[o + 2], d = dx * dx + dy * dy + dz * dz; if (d < best && dx * pts[o + 3] + dy * pts[o + 4] + dz * pts[o + 5] < H * 0.006) { best = d; q[i] = j } }) } }
    if (g.rigged) { this.bones = [...new Set(Object.values(g.map))]; this.inv = this.bones.map(b => b.matrixWorld.clone().invert()); const any = g.map.root || g.map.spine05 || g.map.spine03 || g.map.spine01 || g.map['upperleg01.L']; this.to = this.C.geo.bones.map((_, i) => { for (let j = i; j >= 0; j = this.C.geo.bones[j][1]) { const b = g.map[this.C.geo.bones[j][0]]; if (b) return this.bones.indexOf(b) } return this.bones.indexOf(any) }) }
    this.crown = J.head ? A('head').add(V(0, H * 0.035, H * 0.012)) : null; this.home = g.group.matrixWorld.clone().invert()
  }

  // ---- one piece of clothing
  sew(id, it, slot, map, nrm, G) {
    const { h } = shared, geo = this.C.geo, name = 'w.' + id, k = this.k, mat = clothMaterial(); mat.map = map; if (nrm) { nrm.colorSpace = THREE.NoColorSpace; mat.normalMap = nrm } if (it.mine) mat.alphaTest = 0.4
    const src = h.mesh(name, mat, { scale: it.scale, layer: { top: 0.06, hat: 0.02, feet: 0.03 }[slot] || 0 }), ge = src.geometry.clone(), { vert } = src.userData, refs = geo.get(name + '.refs'), rw = geo.get(name + '.w'), ji = geo.get(name + '.ji'), jw = geo.get(name + '.jw'), n = vert.length
    const P = this.bend(src.geometry.attributes.position.array, n, i => vert[i], ji, jw, this.M); h.drop(name)
    const stiff = (slot === 'hat' || slot === 'face') && this.crown, shift = [0, 0, 0] // hats and glasses keep their shape
    for (let i = 0; i < n; i++) { const r = vert[i] * 3; let s = 0; const d = [0, 0, 0]; for (let c = 0; c < 3; c++) { const w = Math.abs(rw[r + c]), j = this.near[refs[r + c]] * 3; s += w; for (let a = 0; a < 3; a++) d[a] += w * this.D[j + a] } for (let a = 0; a < 3; a++) d[a] /= s || 1; if (stiff) for (let a = 0; a < 3; a++) shift[a] += d[a] / n; else for (let a = 0; a < 3; a++) P[i * 3 + a] += d[a] }
    if (stiff) this.seat(P, n, shift, slot)
    // Last pass: anything still touching the model is eased out to a cloth's thickness.
    const ix = ge.index.array, gap = ((GAP[slot] || 0.005) + (slot === 'feet' || slot === 'hat' || slot === 'face' ? 0 : (G.loose || 0) * 0.03)) * k, max = Math.max(...vert) + 1, push = new Float32Array(max), nb = Array.from({ length: max }, () => new Set()); for (let i = 0; i < ix.length; i += 3) for (let e = 0; e < 3; e++) { const a = vert[ix[i + e]], b = vert[ix[i + (e + 1) % 3]]; nb[a].add(b); nb[b].add(a) }
    let N = smoothNormals(P, ix, vert); const done = new Uint8Array(max)
    if (!stiff) for (let i = 0; i < n; i++) { const v = vert[i]; if (done[v]) continue; done[v] = 1; const o = i * 3, t = this.cloud.along(P[o], P[o + 1], P[o + 2], N[o], N[o + 1], N[o + 2], -0.025 * k - gap, 0.035 * k, 0.2); let m = -1e9; for (const x of t) if (x > m) m = x; if (m + gap > 0) push[v] = m + gap }
    for (let r = 0; r < 4; r++) { const was = push.slice(); for (let v = 0; v < max; v++) { let s = 0; for (const j of nb[v]) s += was[j]; if (nb[v].size) push[v] = Math.max(was[v], s / nb[v].size) } }
    for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) P[i * 3 + a] += N[i * 3 + a] * push[vert[i]]
    N = smoothNormals(P, ix, vert); ge.attributes.position.array.set(P); ge.attributes.normal.array.set(N)
    mat.polygonOffset = true; mat.polygonOffsetFactor = slot === 'bottom' ? 0 : -1; mat.polygonOffsetUnits = slot === 'bottom' ? -200 : -400
    // A hat flattens the hair under it.
    const flat = new Map()
    if (slot === 'hat' && this.crown) {
      let low = 1e9; for (let i = 0; i < n; i++) low = Math.min(low, P[i * 3 + 1])
      const c = this.crown, hat = Cloud.of([{ P, ix }], 0.006 * k, 0.012 * k), d = V()
      for (const p of this.parts) if (p.soft) { const q = new Uint8Array(p.P.length / 3); for (let i = 0; i < q.length; i++) { d.fromArray(p.P, i * 3); if (d.y < low) continue; d.sub(c); const r = d.length(); if (r > 0.35 * k) continue; d.divideScalar(r || 1); if (hat.along(c.x, c.y, c.z, d.x, d.y, d.z, 0.03 * k, r + 0.03 * k, -2).length) q[i] = 1 } flat.set(p.m, q) }
    }
    let m
    if (this.g.rigged) { const J = ge.attributes.skinIndex.array; for (let i = 0; i < J.length; i++) J[i] = this.to[J[i]]; m = new THREE.SkinnedMesh(ge, mat); m.bind(new THREE.Skeleton(this.bones, this.inv), new THREE.Matrix4()) }
    else { ge.deleteAttribute('skinIndex'); ge.deleteAttribute('skinWeight'); ge.applyMatrix4(this.home); m = new THREE.Mesh(ge, mat) }
    m.name = name; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.visible = this.shown !== false; m.userData = { avg: map ? this.C.average(map, m) : 1, hide: geo.get(name + '.hide'), flat }
    return m
  }
  /** Move a hat or glasses onto the head in one piece, growing a hat just until the head fits inside. */
  seat(P, n, shift, slot) {
    const c = this.crown, k = this.k, d = V(); for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) P[i * 3 + a] += shift[a]
    if (slot !== 'hat') return
    const need = []; for (let i = 0; i < n; i++) { d.fromArray(P, i * 3).sub(c); const r = d.length(); if (r < 0.03 * k) continue; d.divideScalar(r); let far = 0; for (const t of this.cloud.along(c.x, c.y, c.z, d.x, d.y, d.z, 0.03 * k, 0.17 * k, 0)) far = Math.max(far, t); if (far) need.push((far + 0.004 * k) / r) }
    need.sort((a, b) => a - b); const s = THREE.MathUtils.clamp(need[Math.floor(need.length * 0.985)] || 1, 0.85, 1.4)
    for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) P[i * 3 + a] = c.getComponent(a) + (P[i * 3 + a] - c.getComponent(a)) * s
  }
  /** Leave out the parts of the model that are under clothes, so nothing pokes through. */
  cover() {
    const gone = new Uint8Array(20000); if (this.shown !== false) for (const m of this.on.values()) for (const i of m.userData.hide) gone[i] = 1
    if (this.on.size) { const { nb } = shared, deep = gone.slice(); for (let i = 0; i < SKIN; i++) if (gone[i] && !nb[i].every(j => gone[j])) deep[i] = 0; for (let i = 0; i < SKIN; i++) if (gone[i] && !deep[i] && !nb[i].some(j => deep[j])) gone[i] = 0 } // ignore stray points: they'd leave gaps with nothing over them
    const any = this.on.size && this.shown !== false
    for (const m of this.g.meshes) {
      const hair = any && [...this.on.values()].map(x => x.userData.flat.get(m)).find(Boolean), u = any && (hair || this.parts?.find(p => p.m === m)?.under)
      if (!u) { if (m.userData.full) { m.geometry.setIndex(new THREE.BufferAttribute(m.userData.full, 1)); m.userData.full = null } continue }
      const full = (m.userData.full ||= Uint32Array.from(indexOf(m))), out = []; for (let i = 0; i < full.length; i += 3) { const [a, b, c] = [u[full[i]], u[full[i + 1]], u[full[i + 2]]]; if (hair ? !(a && b && c) : !(a >= 0 && b >= 0 && c >= 0 && gone[a] && gone[b] && gone[c])) out.push(full[i], full[i + 1], full[i + 2]) }
      m.geometry.setIndex(out.length ? out : [0, 0, 0])
    }
  }
}
