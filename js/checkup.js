// Quality check for added models: finds holes you could see through, like a missing crown.
import * as THREE from 'three'
import { Cloud, soft, fills, worldPoints, indexOf } from './cloud.js'

const where = (c, n, H, lo, bust) => {
  const y = (c.y - lo) / H, x = c.x / H, sd = x > 0 ? 'left ' : 'right ', f = n.z < -0.4 ? 'back of the ' : n.z > 0.4 ? 'front of the ' : ''
  if (bust) return (n.y > 0.6 ? 'top of the ' : f || sd + 'side of the ') + 'head'
  if (Math.abs(x) > 0.16 && y > 0.35) return sd + 'arm'
  if (y > 0.86) return n.y > 0.6 ? 'top of the head' : (f || (Math.abs(n.x) > 0.6 ? sd + 'side of the ' : '')) + 'head'
  return y > 0.8 ? f + 'neck' : y > 0.62 ? f + 'chest' : y > 0.48 ? f + 'waist' : sd + (y > 0.06 ? 'leg' : 'foot')
}
/** Returns [{name, size (metres), at: [mesh number, point number], n: [x,y,z], ring}], biggest first. */
export function checkup(g) {
  g.group.updateMatrixWorld(true)
  const seen = g.meshes.map((m, k) => ({ m, k, P: worldPoints(m), ix: indexOf(m) })).filter(p => p.m.visible && fills(p.m)), parts = seen.filter(p => !soft(p.m)), b = new THREE.Box3(), v = new THREE.Vector3()
  for (const { P } of parts) for (let i = 0; i < P.length; i += 3) b.expandByPoint(v.fromArray(P, i))
  if (b.isEmpty()) return []
  const H = b.max.y - b.min.y, big = Math.max(H, b.max.x - b.min.x), tol = big * 2e-5, ids = new Map(), at = [], first = [], tri = []
  for (const { P, ix, k } of parts) { // join points that sit in the same place, so seams don't look like holes
    const mine = new Uint32Array(P.length / 3)
    for (let i = 0; i < mine.length; i++) { const key = `${Math.round(P[i * 3] / tol)},${Math.round(P[i * 3 + 1] / tol)},${Math.round(P[i * 3 + 2] / tol)}`; let id = ids.get(key); if (id == null) { ids.set(key, (id = at.length / 3)); at.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); first.push(k, i) } mine[i] = id }
    for (let i = 0; i < ix.length; i += 3) { const [x, y, z] = [mine[ix[i]], mine[ix[i + 1]], mine[ix[i + 2]]]; if (x !== y && y !== z && x !== z) tri.push(x, y, z) }
  }
  const N = first.length / 2, keys = new Float64Array(tri.length), key = (a, c) => (a < c ? a * N + c : c * N + a)
  for (let i = 0; i < tri.length; i += 3) for (let e = 0; e < 3; e++) keys[i + e] = key(tri[i + e], tri[i + (e + 1) % 3])
  const sorted = keys.slice().sort(), open = new Set(); for (let i = 0; i < sorted.length; i++) if (sorted[i] !== sorted[i - 1] && sorted[i] !== sorted[i + 1]) open.add(sorted[i])
  if (!open.size) return []
  const up = new Map(), root = x => { while (up.get(x) !== x) { up.set(x, up.get(up.get(x))); x = up.get(x) } return x }, edges = []
  for (let i = 0; i < tri.length; i += 3) for (let e = 0; e < 3; e++) if (open.has(keys[i + e])) { const a = tri[i + e], c = tri[i + (e + 1) % 3], o = tri[i + (e + 2) % 3]; for (const x of [a, c]) if (!up.has(x)) up.set(x, x); up.set(root(a), root(c)); edges.push([a, c, o]) }
  const rims = new Map(); for (const e of edges) { const r = root(e[0]); rims.has(r) ? rims.get(r).push(e) : rims.set(r, [e]) }
  const cloud = Cloud.of(seen, big * 0.004, big * 0.007), V = i => new THREE.Vector3(at[i * 3], at[i * 3 + 1], at[i * 3 + 2]), found = []
  for (const rim of rims.values()) {
    if (rim.length < 3) continue
    const c = new THREE.Vector3(), n = new THREE.Vector3(); let len = 0, out = 0
    for (const [a, d] of rim) { const l = V(a).distanceTo(V(d)); len += l; c.addScaledVector(V(a).add(V(d)), l / 2) } c.divideScalar(len || 1)
    for (const [a, d, o] of rim) { const A = V(a), D = V(d), O = V(o), l = A.distanceTo(D); n.addScaledVector(D.clone().sub(A).cross(O.clone().sub(A)).normalize(), l); if (O.distanceTo(c) > A.add(D).multiplyScalar(0.5).distanceTo(c)) out += l }
    const facing = n.length() / (len || 1); n.normalize()
    // A sleeve or neck end faces every way at once; a loose patch has its surface inside its rim. Neither is a hole.
    if (facing < 0.5 || out / len < 0.6) continue
    const u = new THREE.Vector3(0, 1, 0); if (Math.abs(n.y) > 0.9) u.set(1, 0, 0); u.cross(n).normalize(); const w = n.clone().cross(u); let xx = 0, yy = 0, xy = 0
    for (const [a, d] of rim) { const p = V(a), l = p.distanceTo(V(d)); p.sub(c); const s = p.dot(u), t = p.dot(w); xx += s * s * l; yy += t * t * l; xy += s * t * l }
    const mid = (xx + yy) / 2 / len, dif = Math.hypot((xx - yy) / 2, xy) / len, wide = Math.sqrt(Math.max(0, mid + dif) * 2) * 2, thin = Math.sqrt(Math.max(0, mid - dif) * 2) * 2
    if (thin < big * 0.0035) continue // a closed slit, such as shut lips
    if (cloud.along(c.x, c.y, c.z, n.x, n.y, n.z, -big * 0.004, big * 0.12, -2).length) continue // something covers it
    const i = rim[0][0]; found.push({ name: where(c, n, H, b.min.y, (b.max.z - b.min.z) / H > 0.5 && (b.max.x - b.min.x) / H < 1.6), size: wide, n: n.toArray(), ring: rim.filter((_, k) => k % Math.ceil(rim.length / 60) === 0).map(([a]) => [first[a * 2], first[a * 2 + 1]]), at: [first[i * 2], first[i * 2 + 1]] })
  }
  return found.sort((a, c) => c.size - a.size)
}
