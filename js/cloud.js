// A model's surface as evenly spread points in a grid, for quick "what is near this line?" questions.
import * as THREE from 'three'

const SOFT = /hair|lash|brow|beard|eye|teeth|tooth|tongue|cornea|iris/i
/** Hair cards, eyes and teeth: not something clothes should rest on. */
export const soft = m => { const x = [].concat(m.material)[0] || {}; return !!(x.transparent || x.alphaTest > 0) || SOFT.test(m.name) || SOFT.test(x.name || '') }

/** Eyes and teeth fill the openings in a face, so they count as covering a hole; hair doesn't. */
export const fills = m => { const n = m.name + ' ' + ([].concat(m.material)[0]?.name || ''); return !soft(m) || (/eye(?!lash|brow)|teeth|tooth|tongue|cornea|iris|sclera/i.test(n) && !/hair/i.test(n)) }
/** Where every point of a mesh is right now, in the world. */
export function worldPoints(m) {
  const n = m.geometry.attributes.position.count, out = new Float32Array(n * 3), v = new THREE.Vector3(); m.skeleton?.update()
  for (let i = 0; i < n; i++) m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld).toArray(out, i * 3)
  return out
}
export const indexOf = m => m.userData.full || m.geometry.index?.array || Uint32Array.from({ length: m.geometry.attributes.position.count }, (_, i) => i)

export class Cloud {
  /** pts: flat [x,y,z,nx,ny,nz, ...]; r: how close to a line still counts. */
  constructor(pts, r) {
    this.p = pts; this.r = r; const n = (this.n = pts.length / 6), lo = (this.lo = [1e9, 1e9, 1e9]), hi = [-1e9, -1e9, -1e9]
    for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) { const v = pts[i * 6 + a]; if (v < lo[a]) lo[a] = v; if (v > hi[a]) hi[a] = v }
    const d = (this.d = n ? lo.map((l, a) => Math.floor((hi[a] - l) / r) + 1) : [0, 0, 0]), start = (this.start = new Uint32Array(d[0] * d[1] * d[2] + 1)), cell = new Uint32Array(n)
    for (let i = 0; i < n; i++) { const c = (cell[i] = this.cell(pts[i * 6], pts[i * 6 + 1], pts[i * 6 + 2])); start[c + 1]++ }
    for (let c = 1; c < start.length; c++) start[c] += start[c - 1]
    const at = start.slice(); this.ids = new Uint32Array(n); for (let i = 0; i < n; i++) this.ids[at[cell[i]]++] = i
  }
  static of(meshes, spacing, r) {
    const out = []; let owed = 0, seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (const { P, ix } of meshes) for (let i = 0; i < ix.length; i += 3) {
      const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2]
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z); if (!l) continue
      for (owed += l / 2 / spacing / spacing; owed > 0; owed--) { let s = rnd(), t = rnd(); if (s + t > 1) { s = 1 - s; t = 1 - t } out.push(P[a] + ux * s + vx * t, P[a + 1] + uy * s + vy * t, P[a + 2] + uz * s + vz * t, x / l, y / l, z / l) }
    }
    return new Cloud(Float32Array.from(out), r)
  }
  cell(x, y, z) { const { lo, d, r } = this; return (Math.floor((z - lo[2]) / r) * d[1] + Math.floor((y - lo[1]) / r)) * d[0] + Math.floor((x - lo[0]) / r) }
  around(x, y, z, f, k = 1) {
    const { lo, d, r, start, ids } = this, X = Math.floor((x - lo[0]) / r), Y = Math.floor((y - lo[1]) / r), Z = Math.floor((z - lo[2]) / r)
    for (let c = Math.max(0, Z - k); c <= Math.min(d[2] - 1, Z + k); c++) for (let b = Math.max(0, Y - k); b <= Math.min(d[1] - 1, Y + k); b++) { const row = (c * d[1] + b) * d[0]; for (let a = Math.max(0, X - k); a <= Math.min(d[0] - 1, X + k); a++) for (let q = start[row + a]; q < start[row + a + 1]; q++) f(ids[q]) }
  }
  /** Distances along a line (from lo to hi) at which it meets the surface, facing roughly the same way. */
  along(x, y, z, nx, ny, nz, lo, hi, same = 0.3) {
    const out = [], { p, r } = this, rr = r * r
    for (let t = lo; t <= hi + r; t += r * 1.5) this.around(x + nx * t, y + ny * t, z + nz * t, i => {
      const o = i * 6, dx = p[o] - x, dy = p[o + 1] - y, dz = p[o + 2] - z, s = dx * nx + dy * ny + dz * nz
      if (s >= lo && s <= hi && dx * dx + dy * dy + dz * dz - s * s < rr && p[o + 3] * nx + p[o + 4] * ny + p[o + 5] * nz > same) out.push(s)
    })
    return out
  }
}
