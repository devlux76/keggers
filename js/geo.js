// Loads assets/geo.bin: a gzip of [uint32 header length][JSON header][arrays]. See tools/build-assets.py.
const TYPES = { int16: Int16Array, uint16: Uint16Array, float32: Float32Array, uint8: Uint8Array }

export async function loadGeo(url, onProgress) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Could not load the body data (${res.status})`)
  const total = +res.headers.get('content-length') || 5.3e6
  const chunks = []
  let got = 0
  const reader = res.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    got += value.length
    onProgress?.(Math.min(1, got / total))
  }
  let blob = new Blob(chunks)
  const magic = new Uint8Array(await blob.slice(0, 2).arrayBuffer())
  // Some hosts unpack gzip on the way; only unpack here when the bytes are still packed.
  if (magic[0] === 0x1f && magic[1] === 0x8b) blob = await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).blob()
  const buf = await blob.arrayBuffer()
  const n = new Uint32Array(buf, 0, 1)[0]
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)))
  const at = 4 + n
  const own = {} // arrays added later, by imported clothes
  const alias = {}
  return {
    ...head, own,
    alias(to, from) { alias[to] = from },
    has(name) { const [a, k] = split(name); name = alias[a] ? alias[a] + k : name; return name in own || name in head.arrays },
    get(name) {
      const [a, k] = split(name)
      if (alias[a]) name = alias[a] + k
      if (own[name]) return own[name]
      const [off, len, type] = head.arrays[name]
      return new TYPES[type](buf, at + off, len)
    },
  }
}
const split = n => { const i = n.lastIndexOf('.'); return [n.slice(0, i), n.slice(i)] }
