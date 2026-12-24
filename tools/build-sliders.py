#!/usr/bin/env python3
"""List MakeHuman's own body and face sliders for the app: python tools/build-sliders.py MAKEHUMAN_DATA assets/sliders.json

Each entry is [label, minus targets, plus targets]; left/right pairs become one slider. The shapes
themselves go beside it in sliders.bin, in the same format as geo.bin: <target>.i is point numbers
(each stored as the step from the last) and <target>.d is all x, then all y, then all z, in 0.1 mm."""
import gzip, json, os, sys
import numpy as np
data, out = sys.argv[1:3]
GROUPS = [('torso', 'Torso'), ('stomach', 'Stomach'), ('hip', 'Hips'), ('buttocks', 'Buttocks'), ('armslegs', 'Arms & legs'), ('measure', 'Measurements'), ('neck', 'Neck'),
          ('head', 'Head'), ('forehead', 'Forehead'), ('eyebrows', 'Brows'), ('eyes', 'Eyes'), ('nose', 'Nose'), ('mouth', 'Mouth'), ('ears', 'Ears'), ('chin', 'Chin & jaw'), ('cheek', 'Cheeks')]
mods = {g['group']: g['modifiers'] for f in ('modeling', 'measurement') for g in json.load(open(f'{data}/modifiers/{f}_modifiers.json'))}
res = []
for g, title in GROUPS:
    rows = {}
    for m in mods[g]:
        t = m.get('target')
        if not t or 'asym' in t or 'in|out' in str(m) and False: continue
        side = t[:2] if t[:2] in ('l-', 'r-') else ''
        base = t[len(side):]
        path = lambda e: f'{g}/{t}' + (f'-{e}' if e else '')
        lo, hi = (path(m['min']), path(m['max'])) if m.get('min') else (None, path(''))
        if not all(p is None or os.path.exists(f'{data}/targets/{p}.target') for p in (lo, hi)): continue
        r = rows.setdefault(base, [[], []])
        if lo: r[0].append(lo)
        r[1].append(hi)
    def label(b):
        w = b.replace('measure-', '').split('-')
        if w[0] in (g, g.rstrip('s')) and len(w) > 1: w = w[1:]
        n = ' '.join(w).replace('circ', 'girth').replace('distance', 'spacing').replace('dist', 'width').replace('horiz', 'width').replace('vert', 'height').replace('trans', 'position').replace('scale ', '').replace('decr', '').strip()
        return n[:1].upper() + n[1:]
    res.append([title, [[label(b), *r] for b, r in rows.items()]])
json.dump(res, open(out, 'w'), separators=(',', ':'))
print(sum(len(r) for _, r in res), 'sliders', {t: len(r) for t, r in res}, os.path.getsize(out), 'bytes'); print(res[0][1][:3], res[4][1][:4])

heads, arrays, off = {}, [], 0
for p in sorted({p for _, rows in res for _, lo, hi in rows for p in lo + hi}):
    q = [l.split() for l in open(f'{data}/targets/{p}.target') if l.strip() and l[0] != '#']; q = [r for r in q if len(r) >= 4]
    i = np.array([int(r[0]) for r in q], np.int64); d = np.rint(np.array([[float(x) for x in r[1:4]] for r in q]).reshape(-1, 3) * 1000)
    assert not len(q) or (i.max() < 65536 and abs(d).max() < 32768), p
    for k, a, t in (('i', np.diff(i, prepend=0).astype(np.uint16), 'uint16'), ('d', d.T.astype(np.int16).ravel(), 'int16')):
        heads[f'{p}.{k}'] = [off, a.size, t]; arrays.append(a.tobytes()); off += a.nbytes
h = json.dumps({'arrays': heads}, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4)
b = os.path.splitext(out)[0] + '.bin'
with open(b, 'wb') as f: f.write(gzip.compress(np.uint32(len(h)).tobytes() + h + b''.join(arrays), 9, mtime=0))
print(len(heads) // 2, 'shapes', os.path.getsize(b), 'bytes')
