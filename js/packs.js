// MakeHuman asset packs. Their server doesn't let web pages fetch files, so the person downloads the
// zip with a normal link and opens it here; we read only the entries we need out of it.
const U = 'https://files.makehumancommunity.org/asset_packs/'
const P = (id, title, slot, mb, lic = 'CC0', f) => ({ id, title, slot, mb, lic, url: `${U}${id}/${f || `${id}_${lic === 'CC0' ? 'cc0' : 'ccby'}`}.zip`, page: `https://static.makehumancommunity.org/assets/assetpacks/${id}.html` })
export const PACKS = [
  P('shirts01', 'T-shirts, sweaters & tops', 'top', 24), P('pants01', 'Pants', 'bottom', 21), P('shoes01', 'Shoes', 'feet', 82), P('hats01', 'Hats', 'hat', 6), P('hats02', 'More hats', 'hat', 24), P('glasses01', 'Glasses', 'face', 5), P('gloves01', 'Gloves', 'hands', 3), P('masks01', 'Masks', 'face', 4), P('hair01', 'Hair', 'hair', 227),
  P('shirts03', 'Shirts III', 'top', 71, 'CC-BY'), P('pants03', 'Pants III', 'bottom', 48, 'CC-BY'), P('shoes03', 'Shoes III', 'feet', 50, 'CC-BY'), P('hats04', 'Hats IV', 'hat', 17, 'CC-BY', 'hats04_cc-by'), P('glasses02', 'Glasses II', 'face', 3, 'CC-BY'), P('hair03', 'Hair III', 'hair', 40, 'CC-BY'),
]
export async function openZip(file) {
  const tail = new DataView(await file.slice(Math.max(0, file.size - 66000)).arrayBuffer())
  let e = tail.byteLength - 22
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--
  if (e < 0) throw new Error('That file isn’t a zip')
  const dv = new DataView(await file.slice(tail.getUint32(e + 16, true), tail.getUint32(e + 16, true) + tail.getUint32(e + 12, true)).arrayBuffer())
  if (tail.getUint32(e + 16, true) === 0xffffffff || tail.getUint16(e + 10, true) === 0xffff) throw new Error('That zip is too big to open here (over 4 GB, or 65,000 files). Split it into smaller ones.')
  const files = new Map(), td = new TextDecoder()
  for (let o = 0; o + 46 <= dv.byteLength && dv.getUint32(o, true) === 0x02014b50;) {
    const n = dv.getUint16(o + 28, true), x = dv.getUint16(o + 30, true), c = dv.getUint16(o + 32, true)
    files.set(td.decode(new Uint8Array(dv.buffer, dv.byteOffset + o + 46, n)), { m: dv.getUint16(o + 10, true), size: dv.getUint32(o + 20, true), at: dv.getUint32(o + 42, true) }); o += 46 + n + x + c
  }
  // Zips made on other systems can differ in capitals, slashes or how accents are stored, so fall back to a looser match.
  const plain = n => n.replace(/\\/g, '/').normalize('NFC').toLowerCase(); let loose
  const find = name => { if (files.has(name)) return name; loose ||= new Map([...files.keys()].map(n => [plain(n), n])); return loose.get(plain(name)) }
  const read = async name => { const f = files.get(find(name)); if (!f) throw new Error('Missing ' + name); const h = new DataView(await file.slice(f.at, f.at + 30).arrayBuffer()), s = f.at + 30 + h.getUint16(26, true) + h.getUint16(28, true); const b = file.slice(s, s + f.size); return f.m === 0 ? b : new Response(b.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob() }
  return { names: [...files.keys()].filter(n => !/(^|\/)(__MACOSX\/|\._)/.test(n)), read, find }
}
/** Join a folder and a relative path: a/b/ + ../c.png -> a/c.png */
export function join(dir, rel) { const out = []; for (const p of (dir + rel.replace(/\\/g, '/')).split('/')) p === '..' ? out.pop() : p !== '.' && p && out.push(p); return out.join('/') }
/** A zip and every zip inside it, however deep: [{ zip, path }]. One that can't be opened goes in `bad` and the rest carry on. */
export async function openAll(file, bad = [], path = '', depth = 0) {
  const zip = await openZip(file), out = [{ zip, path }]
  for (const n of zip.names) if (/\.zip$/i.test(n)) try { if (depth > 7) throw new Error('too many zips inside zips'); out.push(...(await openAll(await zip.read(n), bad, path + n + '/', depth + 1))) } catch (e) { bad.push(`${n.split('/').pop()}: ${e.message}`) }
  return out
}
/** Everything wearable in a pack: [{id, name, dir, thumb}] */
export function listItems(zip) {
  const ids = new Set()
  return zip.names.filter(n => /\.mhclo$/i.test(n) && !/(^|\/)(eyes|teeth|tongue|eyelashes|eyebrows|proxymeshes)\//i.test(n)).map(n => { const dir = n.slice(0, n.lastIndexOf('/') + 1), base = n.slice(dir.length, -6); let id = base; for (let i = 2; ids.has(id); i++) id = `${base}-${i}`; ids.add(id); return { id, file: n, dir, kind: /(^|\/)hair\//i.test(n) ? 'hair' : 'clothes', name: base.replace(/^[a-z0-9]+_(?=.*_)/i, '').replace(/[_-]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase()), thumb: zip.names.find(t => t.startsWith(dir) && /\.thumb$/i.test(t)) } })
}
const SLOTS = [[/\bhair|bob|ponytail|afro/i, 'hair'], [/shoe|boot|sneaker|sandal|heel|sock|slipper|footwear/i, 'feet'], [/hat|cap|helmet|beanie|fedora|headband|crown/i, 'hat'], [/glass|goggle|mask|eyepatch|monocle/i, 'face'], [/glove|mitten/i, 'hands'], [/pant|jean|short|trouser|skirt|legging|kilt|slack|chino/i, 'bottom'], [/suit|dress|overall|robe|gown|jumpsuit|costume/i, 'full']]
export async function importItem(zip, item, slot, baseCount) {
  const text = await (await zip.read(item.file)).text()
  const refs = [], w = [], off = [], scale = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], hide = [], tags = []
  let mode, obj, mat
  for (const line of text.split('\n')) {
    const p = line.trim().split(/\s+/); if (!p[0] || p[0][0] === '#') continue
    if (p[0] === 'obj_file') obj = p.slice(1).join(' '); else if (p[0] === 'material') mat = p.slice(1).join(' '); else if (p[0] === 'tag') tags.push(p.slice(1).join(' '))
    else if (/^[xyz]_scale$/.test(p[0])) scale['xyz'.indexOf(p[0][0])] = [+p[1], +p[2], +p[3]]
    else if (p[0] === 'verts') mode = 'v'; else if (p[0] === 'delete_verts') mode = 'd'
    else if (mode === 'v' && /^\d+$/.test(p[0])) { if (p.length < 9) { refs.push(+p[0], +p[0], +p[0]); w.push(1, 0, 0); off.push(0, 0, 0) } else { refs.push(+p[0], +p[1], +p[2]); w.push(+p[3], +p[4], +p[5]); off.push(+p[6], +p[7], +p[8]) } }
    else if (mode === 'd' && /^\d/.test(p[0])) for (const m of line.matchAll(/(\d+)(?:\s*-\s*(\d+))?/g)) for (let i = +m[1]; i <= +(m[2] || m[1]); i++) if (i < 13380) hide.push(i)
  }
  if (!refs.length || refs.some(r => r >= baseCount)) throw new Error('This item was made for a different body')
  const vt = [], map = new Map(), vert = [], uv = [], idx = []
  for (const line of (await (await zip.read(join(item.dir, obj))).text()).split('\n')) {
    if (line.startsWith('vt ')) { const p = line.split(/\s+/); vt.push([+p[1], +p[2]]) }
    else if (line.startsWith('f ')) { const c = line.trim().split(/\s+/).slice(1).map(k => { if (!map.has(k)) { const [a, b] = k.split('/'); map.set(k, vert.length); vert.push(a - 1); uv.push(...(vt[b - 1] || [0, 0])) } return map.get(k) }); for (let i = 1; i < c.length - 1; i++) idx.push(c[0], c[i], c[i + 1]) }
  }
  if (vert.length > 65000) throw new Error('Too detailed for a phone (over 65,000 points)')
  const png = async key => {
    let n; if (mat) { try { const m = await (await zip.read(join(item.dir, mat))).text(), l = m.split('\n').find(x => x.trim().startsWith(key)); n = l?.trim().split(/\s+/).slice(1).join(' ') } catch { /* no material file */ } }
    if (!n) return null
    // Where the material says, or beside it, or anywhere in the item's folder.
    const file = n.replace(/\\/g, '/').split('/').pop(), md = join(item.dir, mat).split('/').slice(0, -1).join('/') + '/', f = zip.find(join(md, n)) || zip.find(join(item.dir, n)) || zip.find(join(item.dir, file)) || zip.names.find(x => x.startsWith(item.dir) && x.split('/').pop().toLowerCase() === file.toLowerCase()); if (!f) return null
    const bmp = await createImageBitmap(await zip.read(f)), k = Math.min(1, 1024 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
    return new Promise(r => c.toBlob(r, 'image/webp', 0.86))
  }
  const [diffuse, normal] = [await png('diffuseTexture'), await png('normalmapTexture')]
  const guess = item.kind === 'hair' ? 'hair' : slot || SLOTS.find(([r]) => r.test(item.name + ' ' + tags.join(' ')))?.[1] || 'top'
  return { id: 'my-' + item.id, name: item.name, slot: guess, scale, refs: new Uint16Array(refs), w: new Float32Array(w), off: new Float32Array(off), uv: new Float32Array(uv), vert: new Uint16Array(vert), idx: new Uint16Array(idx), hide: new Uint16Array(hide), diffuse, normal, thumb: item.thumb ? await zip.read(item.thumb).then(b => b.arrayBuffer()).then(b => new Blob([b], { type: 'image/png' })) : null }
}
