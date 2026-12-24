// The model library: 3D models the person has added, kept on this device. Details and files are stored
// apart, so listing the library never has to read the big files.
import * as store from './store.js'
import { openAll, listItems, join } from './packs.js'

const MODEL = /\.(glb|gltf|obj|stl|ply)$/i, BARE = /\.(obj|stl|ply)$/i

const nice = f => f.split('/').pop().replace(MODEL, '').replace(/[_-]+/g, ' ').trim() || 'Model'
const type = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', ktx2: 'image/ktx2' }
const dataURL = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(b) })

/** What is in a file the person picked? Folders and zips inside a zip are searched however deep they go.
 *  { models: [{ name, from, get }], packs: how many zips hold MakeHuman clothes, bad: [problems] }
 *  `from` is the file's place in the zip, so a newer copy can be recognised. */
export async function look(file) {
  const magic = new Uint8Array(await file.slice(0, 4).arrayBuffer()), tag = String.fromCharCode(...magic)
  if (tag === 'glTF') return { models: [{ name: nice(file.name), from: file.name, get: async () => file }], wear: false, bad: [] }
  if (BARE.test(file.name)) return { models: [{ name: nice(file.name), from: file.name, get: () => bare(file, file.name) }], wear: false, bad: [] }
  if (!tag.startsWith('PK')) throw new Error(/\.gltf$/i.test(file.name) ? 'A .gltf needs its other files too. Zip the whole folder and add the zip.' : 'Keggers opens .glb, .obj, .stl and .ply files, or a .zip of them. In Blender: File → Export → glTF 2.0.')
  const bad = [], names = new Set(), models = [], other = []; let wear = false
  for (const { zip, path } of await openAll(file, bad)) {
    const clothes = listItems(zip).length > 0; wear ||= clothes; other.push(...zip.names.filter(n => /\.(fbx|blend|dae|usdz|vrm)$/i.test(n)))
    for (const n of zip.names) {
      if (!(clothes ? /\.(glb|gltf)$/i : MODEL).test(n)) continue // clothes packs are full of .obj files that aren't people
      const full = path + n; let name = nice(n); if (/^(scene|model|untitled)$/i.test(name)) name = full.includes('/') ? nice(full.split('/').at(-2).replace(/\.zip$/i, '')) : nice(file.name.replace(/\.zip$/i, ''))
      const base = name; for (let i = 2; names.has(name); i++) name = `${base} ${i}`; names.add(name)
      models.push({ name, from: full, get: async () => (/\.glb$/i.test(n) ? zip.read(n) : BARE.test(n) ? bare(await zip.read(n), n) : pack(zip, n)) })
    }
  }
  if (!models.length && !wear && !bad.length) throw new Error(other.length ? 'That zip has no model Keggers can read. Open it in Blender and export glTF 2.0.' : 'There are no models or clothes in that zip.')
  for (const n of other) bad.push(`${n.split('/').pop()}: Keggers can’t read .${n.split('.').pop().toLowerCase()} files. Export it as .glb.`)
  return { models, wear, bad }
}
/** A fingerprint of a file's contents, to spot copies. */
export const print = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))].map(x => x.toString(16).padStart(2, '0')).join('')
/** Just a shape, with no skeleton or materials: turn it into a GLB so everything else treats it the same. */
async function bare(file, name) {
  const ext = name.split('.').pop().toLowerCase(), [THREE, { mergeVertices }, { GLTFExporter }] = await Promise.all([import('three'), import('three/addons/utils/BufferGeometryUtils.js'), import('three/addons/exporters/GLTFExporter.js')]), found = []
  if (ext === 'obj') { const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js'); new OBJLoader().parse(await file.text()).traverse(o => o.isMesh && found.push([o.geometry, o.name])) }
  else { const L = ext === 'stl' ? (await import('three/addons/loaders/STLLoader.js')).STLLoader : (await import('three/addons/loaders/PLYLoader.js')).PLYLoader; found.push([new L().parse(await file.arrayBuffer()), 'shape']) }
  const g = new THREE.Group(), box = new THREE.Box3()
  for (let [ge, n] of found) {
    if (!ge.attributes.position?.count) continue
    if (ge.groups.length) ge.clearGroups()
    const color = ge.attributes.color; for (const k of ['normal', 'uv']) ge.deleteAttribute(k)
    ge = mergeVertices(ge); ge.computeVertexNormals(); ge.computeBoundingBox(); box.union(ge.boundingBox)
    const m = new THREE.Mesh(ge, new THREE.MeshStandardMaterial({ color: color ? 0xffffff : 0xc9b8a8, vertexColors: !!color, roughness: 0.75, side: THREE.DoubleSide })); m.name = n || 'shape'; g.add(m)
  }
  if (!g.children.length) throw new Error('There is no 3D shape in it')
  const z = box.getSize(new THREE.Vector3()); if (z.z > z.y * 1.6 && z.z > z.x * 0.8) { g.rotation.x = -Math.PI / 2; g.updateMatrixWorld(true) } // saved lying down, as Blender and 3D printers do
  return new Blob([await new GLTFExporter().parseAsync(g, { binary: true })], { type: 'model/gltf-binary' })
}
/** Fold a .gltf's side files (buffers, pictures) into the one file. */
async function pack(zip, name) {
  const dir = name.slice(0, name.lastIndexOf('/') + 1), j = JSON.parse(await (await zip.read(name)).text())
  for (const x of [...(j.buffers || []), ...(j.images || [])]) {
    if (!x.uri || x.uri.startsWith('data:')) continue
    const path = join(dir, decodeURIComponent(x.uri)), b = await zip.read(path); x.uri = await dataURL(new Blob([b], { type: type[path.split('.').pop().toLowerCase()] || 'application/octet-stream' }))
  }
  return new Blob([JSON.stringify(j)], { type: 'model/gltf+json' })
}
export const list = async () => (await store.all('models')).map(([id, m]) => ({ id, ...m })).sort((a, b) => a.at - b.at || a.name.localeCompare(b.name))
export const file = id => store.get('files', id)
export async function add(name, blob, thumb, look, holes, from, print) {
  const id = crypto.randomUUID(); await store.put('files', id, blob); await store.put('models', id, { name, at: Date.now(), size: blob.size, thumb, look, holes, from, print }); return id
}
/** Swap in a newer file for a model, keeping its name and slider settings. */
export async function renew(id, blob, part) { await store.put('files', id, blob); await update(id, { ...part, size: blob.size, at: Date.now() }) }
export async function update(id, part) { const m = await store.get('models', id); if (m) await store.put('models', id, { ...m, ...part }) }
export async function remove(id) { await store.del('models', id); await store.del('files', id) }
