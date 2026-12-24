// On-device storage (IndexedDB): the current character, saved characters, imported clothes and cached shape data.
let dbp
const open = () => (dbp ||= new Promise((ok, no) => { const r = indexedDB.open('keggers-studio', 1); r.onupgradeneeded = () => { for (const s of ['kv', 'characters', 'wear', 'targets']) r.result.createObjectStore(s) }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) }))
const run = async (store, mode, fn) => { const db = await open(); return new Promise((ok, no) => { const t = db.transaction(store, mode), q = fn(t.objectStore(store)); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error) }) }
export const get = (s, k) => run(s, 'readonly', o => o.get(k))
export const put = (s, k, v) => run(s, 'readwrite', o => o.put(v, k))
export const del = (s, k) => run(s, 'readwrite', o => o.delete(k))
export const all = async s => { const [k, v] = await Promise.all([run(s, 'readonly', o => o.getAllKeys()), run(s, 'readonly', o => o.getAll())]); return k.map((x, i) => [x, v[i]]) }
