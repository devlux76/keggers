#!/usr/bin/env python3
"""List MakeHuman's own body and face sliders for the app: python tools/build-sliders.py MAKEHUMAN_DATA assets/sliders.json

Each entry is [label, minus targets, plus targets]; left/right pairs become one slider. The targets
themselves are fetched from MakeHuman's GitHub when a slider is first moved, then kept on the device."""
import json, os, sys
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
