"""Writes sw.js with the list of files to keep offline. Run after changing any file: python tools/build-sw.py"""
import hashlib, json, pathlib
root = pathlib.Path(__file__).parent.parent
files = [root / f for f in ('index.html', 'manifest.json', 'keg.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png')]
for d in ('css', 'js', 'vendor', 'assets'): files += sorted(f for f in (root / d).rglob('*') if f.is_file() and not f.name.startswith('.'))
h = hashlib.sha256()
for f in files: h.update(f.read_bytes())
names = [str(f.relative_to(root)) for f in files]
(root / 'sw.js').write_text(f"""// Written by tools/build-sw.py. Keeps the whole app on the device so it works with no signal.
const CACHE = 'keggers-{h.hexdigest()[:12]}'
const FILES = {json.dumps(['./'] + names)}
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, {{ cache: 'reload' }})))).then(() => self.skipWaiting())))
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('keggers-') && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())))
self.addEventListener('fetch', e => {{
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || u.origin !== location.origin) return
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, {{ ignoreSearch: true }})).then(r => r || fetch(e.request)))
}})
""")
print(len(names), 'files,', round(sum(f.stat().st_size for f in files) / 1e6, 1), 'MB')
