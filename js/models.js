// The model library: 3D models the person has added, kept on this device. Details and files are stored
// apart, so listing the library never has to read the big files.
import * as store from './store.js'
import { openZip, listItems } from './packs.js'

const nice = f => f.split('/').pop().replace(/\.(glb|gltf)$/i, '').replace(/[_-]+/g, ' ').trim() || 'Model'
const type = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', ktx2: 'image/ktx2' }
const dataURL = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(b) })

/** What is in a file the person picked? { models: [{name, get}], wear: true if it holds MakeHuman clothes } */
export async function look(file) {
  const magic = new Uint8Array(await file.slice(0, 4).arrayBuffer()), tag = String.fromCharCode(...magic)
  if (tag === 'glTF') return { models: [{ name: nice(file.name), get: async () => file }], wear: false }
  if (!tag.startsWith('PK')) throw new Error(/\.gltf$/i.test(file.name) ? 'A .gltf needs its other files too. Zip the whole folder and add the zip.' : 'Keggers opens .glb files, or a .zip with models in it. In Blender: File → Export → glTF 2.0.')
  const zip = await openZip(file), real = zip.names.filter(n => !/(^|\/)(__MACOSX\/|\._)/.test(n) && /\.(glb|gltf)$/i.test(n)), names = new Set()
  const models = real.map(n => {
    let name = nice(n); if (/^(scene|model|untitled)$/i.test(name)) name = n.includes('/') ? nice(n.split('/').at(-2)) : nice(file.name.replace(/\.zip$/i, ''))
    const base = name; for (let i = 2; names.has(name); i++) name = `${base} ${i}`; names.add(name)
    return { name, get: () => (/\.glb$/i.test(n) ? zip.read(n) : pack(zip, n)) }
  })
  const wear = listItems(zip).length > 0
  if (!models.length && !wear) throw new Error(zip.names.some(n => /\.(fbx|blend|obj)$/i.test(n)) ? 'That zip has no GLB or glTF model. Open it in Blender and export glTF 2.0.' : 'There are no models or clothes in that zip.')
  return { models, wear }
}
/** Fold a .gltf's side files (buffers, pictures) into the one file. */
async function pack(zip, name) {
  const dir = name.slice(0, name.lastIndexOf('/') + 1), j = JSON.parse(await (await zip.read(name)).text())
  for (const x of [...(j.buffers || []), ...(j.images || [])]) {
    if (!x.uri || x.uri.startsWith('data:')) continue
    const parts = []; for (const p of (dir + decodeURIComponent(x.uri)).split('/')) p === '..' ? parts.pop() : p !== '.' && p && parts.push(p)
    const path = parts.join('/'), b = await zip.read(path); x.uri = await dataURL(new Blob([b], { type: type[path.split('.').pop().toLowerCase()] || 'application/octet-stream' }))
  }
  return new Blob([JSON.stringify(j)], { type: 'model/gltf+json' })
}
export const list = async () => (await store.all('models')).map(([id, m]) => ({ id, ...m })).sort((a, b) => a.at - b.at || a.name.localeCompare(b.name))
export const file = id => store.get('files', id)
export async function add(name, blob, thumb, look) {
  const id = crypto.randomUUID(); await store.put('files', id, blob); await store.put('models', id, { name, at: Date.now(), size: blob.size, thumb, look }); return id
}
export async function update(id, part) { const m = await store.get('models', id); if (m) await store.put('models', id, { ...m, ...part }) }
export async function remove(id) { await store.del('models', id); await store.del('files', id) }
