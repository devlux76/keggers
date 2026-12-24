// Furniture and mobility aids, built from simple rounded shapes. Metres; +z faces the camera.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

const std = (color, roughness = 0.7, metalness = 0, more) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...more })
const add = (g, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = m.receiveShadow = true; g.add(m); return m }
const box = (w, h, d, r = 0.03) => new RoundedBoxGeometry(w, h, d, 5, Math.min(r, w / 2.01, h / 2.01, d / 2.01))
const cyl = (r, h, r2 = r, n = 24) => new THREE.CylinderGeometry(r2, r, h, n)
/** A bent metal tube through points. */
const tube = (g, pts, r, mat, tension = 0.1) => add(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), false, 'catmullrom', tension), pts.length * 12, r, 10), mat)
/** Puff a cushion's top so it looks sat on. */
function cushion(w, h, d, r = 0.06, puff = 0.03) {
  const g = new RoundedBoxGeometry(w, h, d, 8, r), p = g.attributes.position
  for (let i = 0; i < p.count; i++) { const x = p.getX(i) / w * 2, y = p.getY(i), z = p.getZ(i) / d * 2; if (y > 0) p.setY(i, y + puff * (1 - x * x) * (1 - z * z)) }
  g.computeVertexNormals(); return g
}

export const SEATS = { couch: { h: 0.43, z: 0.02 }, armchair: { h: 0.43, z: 0.02 }, chair: { h: 0.46, z: 0 }, stool: { h: 0.62, z: 0 }, wheelchair: { h: 0.52, z: 0 } }

export function sofa(width, color, leather) {
  const g = new THREE.Group(), m = std(color, leather ? 0.42 : 0.92), arm = 0.24, inner = width - arm * 2, n = Math.max(1, Math.round(inner / 0.75)), w = inner / n
  add(g, box(width, 0.2, 0.92, 0.05), m, 0, 0.2, -0.12)
  for (let i = 0; i < n; i++) {
    const x = -inner / 2 + w * (i + 0.5)
    add(g, cushion(w - 0.008, 0.17, 0.74, 0.055, 0.028), m, x, 0.345, -0.04)
    add(g, cushion(w - 0.012, 0.2, 0.52, 0.075, 0.045), m, x, 0.68, -0.4, Math.PI / 2 - 0.2)
  }
  add(g, box(width, 0.62, 0.2, 0.08), m, 0, 0.56, -0.55, -0.12)
  for (const s of [-1, 1]) { add(g, box(arm, 0.48, 0.92, 0.09), m, s * (width / 2 - arm / 2), 0.36, -0.1); add(g, cyl(0.03, 0.12, 0.022), std(0x1d130c, 0.4), s * (width / 2 - 0.1), 0.05, 0.26); add(g, cyl(0.03, 0.12, 0.022), std(0x1d130c, 0.4), s * (width / 2 - 0.1), 0.05, -0.5) }
  return g
}
function chair() {
  const g = new THREE.Group(), w = std(0x4a2f1c, 0.5)
  add(g, box(0.46, 0.045, 0.44, 0.02), w, 0, 0.44, -0.02)
  for (const s of [-1, 1]) { add(g, cyl(0.018, 0.43, 0.024), w, s * 0.19, 0.215, 0.16); add(g, cyl(0.018, 0.96, 0.02), w, s * 0.19, 0.48, -0.22, -0.06); add(g, cyl(0.011, 0.38), w, s * 0.19, 0.18, -0.03, Math.PI / 2) }
  for (const y of [0.64, 0.76, 0.88]) add(g, box(0.38, 0.06, 0.02, 0.01), w, 0, y, -0.235 - (y - 0.48) * 0.06, -0.06)
  return g
}
function stool() {
  const g = new THREE.Group(), w = std(0x3b2a1e, 0.45), k = std(0x9a9da3, 0.25, 0.9)
  add(g, cushion(0.38, 0.07, 0.38, 0.034, 0.01), std(0x5a1f1d, 0.4), 0, 0.585, 0); add(g, cyl(0.17, 0.02), w, 0, 0.54)
  for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + i * Math.PI / 2, x = Math.cos(a), z = Math.sin(a); tube(g, [[x * 0.13, 0.54, z * 0.13], [x * 0.21, 0, z * 0.21]], 0.013, k) }
  add(g, new THREE.TorusGeometry(0.183, 0.009, 8, 40), k, 0, 0.2, 0, Math.PI / 2); return g
}
export function wheelchair() {
  const g = new THREE.Group(), f = std(0x17181b, 0.3, 0.75), rub = std(0x111113, 0.85), cloth = std(0x1b1c21, 0.9), steel = std(0xa9adb5, 0.22, 0.95)
  add(g, cushion(0.46, 0.065, 0.44, 0.03, 0.008), cloth, 0, 0.482, -0.02); add(g, box(0.44, 0.42, 0.03, 0.014), cloth, 0, 0.73, -0.27, -0.1)
  for (const s of [-1, 1]) {
    const x = s * 0.245
    tube(g, [[x, 0.45, 0.2], [x, 0.45, -0.24], [x, 0.7, -0.27], [x, 0.93, -0.3], [x, 0.96, -0.4]], 0.0125, f, 0.05); add(g, cyl(0.017, 0.1), rub, x, 0.965, -0.4, Math.PI / 2)
    tube(g, [[x, 0.45, 0.18], [x * 0.95, 0.4, 0.26], [x * 0.75, 0.14, 0.42]], 0.0115, f, 0.1); add(g, box(0.15, 0.014, 0.2, 0.006), f, s * 0.115, 0.115, 0.48, -0.12)
    tube(g, [[x, 0.45, 0.14], [x, 0.24, 0.16]], 0.011, f); tube(g, [[x, 0.45, -0.24], [x, 0.18, -0.2], [x, 0.2, 0.14]], 0.011, f, 0.02)
    tube(g, [[x, 0.46, 0.1], [x, 0.7, 0.08], [x, 0.7, -0.24]], 0.01, f, 0.05); add(g, box(0.055, 0.03, 0.3, 0.013), cloth, x, 0.715, -0.07)
    const wh = new THREE.Group(); wh.position.set(s * 0.3, 0.305, -0.18); wh.rotation.z = s * 0.03; g.add(wh)
    add(wh, new THREE.TorusGeometry(0.288, 0.0165, 12, 64), rub, 0, 0, 0, 0, Math.PI / 2); add(wh, new THREE.TorusGeometry(0.268, 0.007, 8, 64), steel, 0, 0, 0, 0, Math.PI / 2); add(wh, new THREE.TorusGeometry(0.255, 0.0075, 8, 64), steel, s * 0.032, 0, 0, 0, Math.PI / 2); add(wh, cyl(0.026, 0.055), f, 0, 0, 0, 0, 0, Math.PI / 2)
    for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2; const sp = add(wh, cyl(0.0011, 0.268, 0.0011, 5), steel, 0, Math.sin(a) * 0.134, Math.cos(a) * 0.134); sp.rotation.x = Math.PI / 2 - a }
    add(g, new THREE.TorusGeometry(0.07, 0.017, 10, 32), rub, x, 0.088, 0.2, 0, Math.PI / 2); add(g, cyl(0.06, 0.012), f, x, 0.088, 0.2, 0, 0, Math.PI / 2); tube(g, [[x, 0.24, 0.17], [x + s * 0.024, 0.18, 0.18], [x + s * 0.024, 0.088, 0.2]], 0.008, f)
  }
  tube(g, [[-0.245, 0.43, -0.05], [0.245, 0.17, -0.05]], 0.011, f); tube(g, [[0.245, 0.43, -0.03], [-0.245, 0.17, -0.03]], 0.011, f)
  return g
}
export function furniture(id, color) {
  if (id === 'couch') return sofa(2.05, color || 0x32231b, true)
  if (id === 'armchair') return sofa(1.08, color || 0x4a3f34, false)
  if (id === 'chair') return chair()
  if (id === 'stool') return stool()
  if (id === 'wheelchair') return wheelchair()
  return null
}
/** Walking aids: built upright with the grip at the origin, `drop` metres above the floor. */
export function aid(kind, drop) {
  const g = new THREE.Group(), al = std(0xaeb2b9, 0.28, 0.9), blk = std(0x151518, 0.8), wood = std(0x4d2d18, 0.4)
  if (kind === 'crutch') { tube(g, [[0, -drop, 0], [0, 0, 0], [0, 0.23, -0.05]], 0.011, al, 0.2); add(g, cyl(0.016, 0.11), blk, 0, 0.0, 0.045, Math.PI / 2); add(g, new THREE.TorusGeometry(0.052, 0.011, 8, 24, Math.PI * 1.45), blk, 0, 0.23, -0.0, Math.PI / 2, 0, Math.PI * 0.77); add(g, cyl(0.02, 0.04, 0.015), blk, 0, -drop + 0.02, 0) }
  else if (kind === 'white') { add(g, cyl(0.007, drop + 0.15), std(0xf2f2f2, 0.35), 0, -drop / 2 + 0.05, 0); add(g, cyl(0.0074, 0.18), std(0xc22020, 0.4), 0, -drop + 0.13, 0); add(g, cyl(0.012, 0.18), blk, 0, 0.04, 0) }
  else { add(g, cyl(0.009, drop, 0.012), wood, 0, -drop / 2, 0); tube(g, [[0, 0, -0.05], [0, 0.008, 0], [0, 0, 0.07]], 0.014, wood, 0.5); add(g, cyl(0.015, 0.03, 0.012), blk, 0, -drop + 0.015, 0) }
  return g
}
/** A prosthesis hanging down -y from its socket at the origin; `len` is the missing length, `r` the limb radius there. */
export function prosthesis(kind, len, r) {
  const g = new THREE.Group(), sh = std(0x24262b, 0.3, 0.3), al = std(0xb5b9c0, 0.22, 0.95), blk = std(0x131316, 0.75)
  add(g, new THREE.LatheGeometry([[r * 1.13, 0.05], [r * 1.16, 0.0], [r * 1.08, -len * 0.16], [r * 0.72, -len * 0.3], [0.022, -len * 0.36], [0, -len * 0.36]].map(p => new THREE.Vector2(...p)), 32), Object.assign(sh, { side: THREE.DoubleSide }))
  if (kind === 'leg') { add(g, cyl(0.0145, len * 0.56), al, 0, -len * 0.62, 0); add(g, cyl(0.024, 0.04), blk, 0, -len * 0.37, 0); tube(g, [[0, -len * 0.88, 0], [0, -len * 0.95, -0.035], [0, -len - 0.055, 0.03], [0, -len - 0.052, 0.13]], 0.017, blk, 0.5); add(g, box(0.075, 0.018, 0.22, 0.008), blk, 0, -len - 0.066, 0.05) }
  else { add(g, cyl(0.02, len * 0.55, 0.027), sh, 0, -len * 0.6, 0); add(g, cyl(0.026, 0.03), al, 0, -len * 0.9, 0); for (const s of [-1, 1]) tube(g, [[0, -len * 0.92, 0], [s * 0.032, -len * 0.92 - 0.045, 0.01], [s * 0.012, -len * 0.92 - 0.115, 0.02]], 0.0085, al, 0.5) }
  return g
}
/** The upper piece for a limb that ends above the elbow or knee: a cup, a rod and the hinge. */
export function socket(len, r) {
  const g = new THREE.Group(), sh = std(0x24262b, 0.3, 0.3), al = std(0xb5b9c0, 0.22, 0.95); sh.side = THREE.DoubleSide
  add(g, new THREE.LatheGeometry([[r * 1.12, 0.05], [r * 1.15, 0], [r * 1.05, -len * 0.3], [r * 0.6, -len * 0.62], [0.024, -len * 0.7], [0, -len * 0.7]].map(p => new THREE.Vector2(...p)), 32), sh)
  add(g, cyl(0.017, len * 0.34), al, 0, -len * 0.83, 0); add(g, cyl(0.03, 0.062), al, 0, -len, 0, 0, 0, Math.PI / 2); return g
}
export function mug() {
  const g = new THREE.Group(), glass = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, transmission: 0, transparent: true, opacity: 0.28 })
  add(g, cyl(0.037, 0.13, 0.041), glass, 0, 0, 0); add(g, cyl(0.033, 0.095, 0.036), std(0xd98a1c, 0.2, 0, { emissive: 0x5a2c00, emissiveIntensity: 0.5 }), 0, -0.012, 0); add(g, cyl(0.036, 0.024, 0.038), std(0xfff6e2, 0.95), 0, 0.048, 0); add(g, new THREE.TorusGeometry(0.036, 0.007, 8, 24, Math.PI), glass, 0.04, 0, 0, 0, 0, -Math.PI / 2); return g
}
/** The living room: panelled wall, floorboards, lamp and a picture. */
export function livingRoom() {
  const g = new THREE.Group()
  const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d')
  for (let i = 0; i < 8; i++) { const v = 40 + ((i * 37) % 17); x.fillStyle = `rgb(${v + 14},${v * 0.72},${v * 0.48})`; x.fillRect(0, i * 64, 512, 64); x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(0, i * 64, 512, 2); x.fillRect((i * 173) % 512, i * 64, 2, 64); for (let k = 0; k < 40; k++) { x.fillStyle = `rgba(0,0,0,${0.04 + (k % 5) * 0.02})`; x.fillRect((k * 97 + i * 31) % 512, i * 64 + (k * 29) % 62, 60 + (k * 13) % 120, 1) } }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8
  const fl = add(g, new THREE.PlaneGeometry(9, 7), new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 }), 0, 0.001, 0.8, -Math.PI / 2); fl.castShadow = false
  const wall = add(g, new THREE.PlaneGeometry(9, 4), std(0x2b2b33, 0.95), 0, 2, -1.25); wall.castShadow = false; add(g, box(9, 0.12, 0.03, 0.01), std(0x1d1d22, 0.6), 0, 0.06, -1.235)
  add(g, new THREE.CylinderGeometry(1, 1, 0.012, 64), std(0x3a2f35, 1), 0, 0.008, 0.35).scale.set(1.5, 1, 0.95)
  const lx = -1.5; add(g, cyl(0.14, 0.03), std(0x1a1512, 0.4), lx, 0.015, -0.75); add(g, cyl(0.012, 1.4), std(0x6b5030, 0.35, 0.6), lx, 0.72, -0.75); add(g, new THREE.CylinderGeometry(0.15, 0.24, 0.3, 40, 1, true), new THREE.MeshStandardMaterial({ color: 0xffdca8, emissive: 0xffb566, emissiveIntensity: 1.1, side: THREE.DoubleSide }), lx, 1.5, -0.75).castShadow = false
  const lamp = new THREE.PointLight(0xffb060, 3.2, 5, 1.8); lamp.position.set(lx, 1.5, -0.7); g.add(lamp)
  add(g, box(0.84, 0.62, 0.03, 0.01), std(0x1a120c, 0.4), 0.95, 1.72, -1.225); add(g, new THREE.PlaneGeometry(0.74, 0.52), std(0x4d5560, 0.9), 0.95, 1.72, -1.207)
  return g
}
