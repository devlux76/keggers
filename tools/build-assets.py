#!/usr/bin/env python3
"""Turn MakeHuman's CC0 data into the files Keggers loads.

    python tools/build-assets.py MAKEHUMAN_DATA SYSTEM_ASSETS OUT_DIR

MAKEHUMAN_DATA  makehuman/data from github.com/makehumancommunity/makehuman
SYSTEM_ASSETS   the unpacked makehuman_system_assets_cc0.zip asset pack
OUT_DIR         this repo's assets/ folder

Only adult shapes are used: MakeHuman's "young" (about 25) and "old" targets. The baby and
child targets are never read, so the app cannot make a minor.

Writes geo.bin.gz (one container: JSON header + arrays) and tex/*.webp.
"""
import gzip, json, os, re, sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

DATA, PACK, OUT = sys.argv[1:4]
TEX = os.path.join(OUT, 'tex'); os.makedirs(TEX, exist_ok=True)
j = os.path.join
Q = 1000.0  # int16 steps per decimetre

arrays, header = [], {'arrays': {}}
def put(name, arr):
    arr = np.ascontiguousarray(arr)
    off = sum(len(b) for b in arrays); raw = arr.tobytes()
    header['arrays'][name] = [off, arr.size, arr.dtype.name]
    arrays.append(raw + b'\0' * (-len(raw) % 4))

def read_obj(path, groups=None):
    v, vt, faces, g = [], [], [], None
    for l in open(path):
        if l.startswith('v '): v.append([float(x) for x in l.split()[1:4]])
        elif l.startswith('vt '): vt.append([float(x) for x in l.split()[1:3]])
        elif l.startswith('g '): g = l.split()[1]
        elif l.startswith('f ') and (groups is None or g in groups):
            c = [tuple(int(i) - 1 for i in p.split('/')[:2]) for p in l.split()[1:]]
            faces += [(c[0], c[k], c[k + 1]) for k in range(1, len(c) - 1)]
    return np.array(v), np.array(vt), np.array(faces)  # faces: n,3,(v,vt)

def weld(faces):
    """One render vertex per (position, uv) pair -> (pairs, index)."""
    u, inv = np.unique(faces.reshape(-1, 2), axis=0, return_inverse=True)
    return u, inv.reshape(-1, 3)

# ---------------------------------------------------------------- base body
BASE, UVS, BODY = read_obj(j(DATA, '3dobjs/base.obj'), {'body'})
_, _, TIGHTS = read_obj(j(DATA, '3dobjs/base.obj'), {'helper-tights'})
N = len(BASE)
skel = json.load(open(j(DATA, 'rigs/default.mhskel')))
order = []
def visit(b):
    if b in order: return
    p = skel['bones'][b]['parent']
    if p: visit(p)
    order.append(b)
for b in skel['bones']: visit(b)
header['bones'] = [[b, order.index(skel['bones'][b]['parent']) if skel['bones'][b]['parent'] else -1] for b in order]
print({b: BASE[skel['joints'][skel['bones'][b]['head']]].mean(0).round(2).tolist() for b in ('head', 'neck01', 'upperarm01.L', 'lowerarm01.L', 'wrist.L', 'spine04', 'spine05', 'upperleg01.L', 'lowerleg01.L', 'foot.L', 'breast.L')})
put('jointHead', np.array([(skel['joints'][skel['bones'][b]['head']] * 48)[:48] for b in order], np.uint16))
put('jointTail', np.array([(skel['joints'][skel['bones'][b]['tail']] * 48)[:48] for b in order], np.uint16))

dense = np.zeros((N, len(order)), np.float32)
for b, pairs in json.load(open(j(DATA, 'rigs/default_weights.mhw')))['weights'].items():
    for i, w in pairs: dense[i, order.index(b)] = w
dense /= dense.sum(1, keepdims=True) + 1e-9

def skin4(d):
    top = np.argsort(-d, 1)[:, :4]; w = np.take_along_axis(d, top, 1)
    w = np.round(w / w.sum(1, keepdims=True) * 255); w[:, 0] += 255 - w.sum(1)
    return top.astype(np.uint8), w.astype(np.uint8)

put('base', np.round(BASE * Q).astype(np.int16))

def put_mesh(name, refs, ws, offs, uv, vert_of, tris, inflate=None, smooth=0, drape=False):
    """refs/ws/offs bind each source vertex to three base vertices (MakeHuman's .mhclo scheme)."""
    d = sum(dense[refs[:, k]] * np.clip(ws[:, k:k + 1], 0, None) for k in range(3)) + 1e-9
    d /= d.sum(1, keepdims=True)
    if smooth:  # let neighbouring cloth move together, so nothing tears where the legs part
        t = vert_of[tris]; e = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]); e = np.concatenate([e, e[:, ::-1]])
        A = coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(len(d),) * 2).tocsr(); A.data[:] = 1
        n = np.maximum(np.asarray(A.sum(1)), 1)
        for _ in range(smooth): d = .5 * d + .5 * (A @ d) / n
    if drape:  # a skirt is one tube: the front panel is shared between both thighs, not split down the middle
        p = (BASE[refs] * ws[..., None]).sum(1); at = lambda b: BASE[skel['joints'][skel['bones'][b]['head']]].mean(0)
        hip = at('upperleg01.L'); st = lambda v: np.clip(v, 0, 1) ** 2 * (3 - 2 * np.clip(v, 0, 1))
        leg = st((hip[1] + .75 - p[:, 1]) / 1.1); left = st(.5 + p[:, 0] / (2.2 * hip[0])); d = d * (1 - leg)[:, None]
        d[:, order.index('upperleg01.L')] += leg * left; d[:, order.index('upperleg01.R')] += leg * (1 - left)
    ji, jw = skin4(d)
    put(name + '.refs', refs.astype(np.uint16)); put(name + '.w', ws.astype(np.float32))
    put(name + '.off', offs.astype(np.float32)); put(name + '.uv', uv.astype(np.float32))
    put(name + '.vert', vert_of.astype(np.uint16)); put(name + '.idx', tris.astype(np.uint16))
    put(name + '.ji', ji); put(name + '.jw', jw)
    if inflate is not None: put(name + '.inf', inflate.astype(np.float32))

pairs, idx = weld(BODY)
used = np.unique(pairs[:, 0])
put_mesh('body', np.repeat(np.arange(N)[:, None], 3, 1), np.tile([1., 0, 0], (N, 1)), np.zeros((N, 3)),
         UVS[pairs[:, 1]], pairs[:, 0], idx)

# ---------------------------------------------------------------- targets
def load_target(rel):
    i, d = [], []
    for l in open(j(DATA, 'targets', rel + '.target')):
        if l[0] in '#\n': continue
        p = l.split(); i.append(int(p[0])); d.append([float(x) for x in p[1:4]])
    out = np.zeros((N, 3))
    if i: out[i] = d
    return out
names = []
def target(name, *files):
    d = np.round(sum(load_target(f) for f in files) * Q).astype(np.int16)
    i = np.nonzero(d.any(1))[0].astype(np.uint16)
    put('t.' + name + '.i', np.diff(i, prepend=np.uint16(0))); put('t.' + name + '.d', d[i].T)
    names.append(name)
AGES = ('young', 'old'); SEX = ('male', 'female')  # the two ends of the Curves slider
for s in SEX:
    for a in AGES:
        for r in ('african', 'asian', 'caucasian'): target(f'{r}-{s}-{a}', f'macrodetails/{r}-{s}-{a}')
        for m in ('min', 'average', 'max'):
            for w in ('min', 'average', 'max'):
                target(f'u-{s}-{a}-{m}-{w}', f'macrodetails/universal-{s}-{a}-{m}muscle-{w}weight')
def lr(p): return [p.replace('*', 'l'), p.replace('*', 'r')]
PAIRS = {  # slider -> (minus files, plus files)
    'cup': (['breast/female-young-averagemuscle-averageweight-mincup-averagefirmness'], ['breast/female-young-averagemuscle-averageweight-maxcup-averagefirmness']),
    'belly': (['stomach/stomach-pregnant-decr'], ['stomach/stomach-pregnant-incr']),
    'tone': (['stomach/stomach-tone-decr'], ['stomach/stomach-tone-incr']),
    'waist': (['measure/measure-waist-circ-decr'], ['measure/measure-waist-circ-incr']),
    'hips': (['hip/hip-scale-horiz-decr'], ['hip/hip-scale-horiz-incr']),
    'shoulders': (['torso/torso-vshape-decr'], ['torso/torso-vshape-incr']),
    'butt': (['buttocks/buttocks-volume-decr'], ['buttocks/buttocks-volume-incr']),
    'chin2': (['neck/neck-double-decr'], ['neck/neck-double-incr']),
    'faceFat': (['head/head-fat-decr'], ['head/head-fat-incr']),
    'faceAge': (['head/head-age-decr'], ['head/head-age-incr']),
    'jaw': (['chin/chin-width-decr'], ['chin/chin-width-incr']),
    'chin': (['chin/chin-prominent-decr'], ['chin/chin-prominent-incr']),
    'cheekbones': (lr('cheek/*-cheek-bones-decr'), lr('cheek/*-cheek-bones-incr')),
    'cheeks': (lr('cheek/*-cheek-volume-decr'), lr('cheek/*-cheek-volume-incr')),
    'noseWidth': (['nose/nose-scale-horiz-decr'], ['nose/nose-scale-horiz-incr']),
    'noseLength': (['nose/nose-scale-vert-decr'], ['nose/nose-scale-vert-incr']),
    'noseSize': (['nose/nose-scale-depth-decr'], ['nose/nose-scale-depth-incr']),
    'noseHump': (['nose/nose-hump-decr'], ['nose/nose-hump-incr']),
    'eyeSize': (lr('eyes/*-eye-scale-decr'), lr('eyes/*-eye-scale-incr')),
    'eyeSpace': (lr('eyes/*-eye-trans-in'), lr('eyes/*-eye-trans-out')),
    'eyeBags': (lr('eyes/*-eye-bag-decr'), lr('eyes/*-eye-bag-incr')),
    'mouthWidth': (['mouth/mouth-scale-horiz-decr'], ['mouth/mouth-scale-horiz-incr']),
    'lips': (['mouth/mouth-upperlip-volume-decr', 'mouth/mouth-lowerlip-volume-decr'],
             ['mouth/mouth-upperlip-volume-incr', 'mouth/mouth-lowerlip-volume-incr']),
    'ears': (lr('ears/*-ear-scale-decr'), lr('ears/*-ear-scale-incr')),
    'earWing': (lr('ears/*-ear-wing-decr'), lr('ears/*-ear-wing-incr')),
}
for k, (a, b) in PAIRS.items(): target(k + '-', *a); target(k + '+', *b)
E_ = 'expression/units/caucasian/'
for k, f in {'x-smile': ['mouth-corner-puller'], 'x-frown': ['mouth-depression'], 'x-pout': ['mouth-protusion'],
             'x-squint': ['eye-left-slit', 'eye-right-slit'], 'x-closed': ['eye-left-closure', 'eye-right-closure'],
             'x-browdown': ['eyebrows-left-down', 'eyebrows-right-down'], 'x-browup': ['eyebrows-left-up', 'eyebrows-right-up'],
             'x-browworry': ['eyebrows-left-inner-up', 'eyebrows-right-inner-up']}.items(): target(k, *[E_ + x for x in f])
for k in ('square', 'round', 'oval', 'triangular', 'rectangular', 'diamond'): target('head-' + k, 'head/head-' + k)
header['targets'] = names

# ---------------------------------------------------------------- fitted assets (.mhclo)
def read_mhclo(folder):
    f = next(x for x in sorted(os.listdir(folder)) if x.endswith('.mhclo'))
    refs, ws, off, scale, dele, mode, obj = [], [], [], {}, set(), None, None
    for l in open(j(folder, f)):
        p = l.split()
        if not p or p[0] == '#': continue
        if p[0] == 'obj_file': obj = p[1]
        elif re.match(r'[xyz]_scale', p[0]): scale['xyz'.index(p[0][0])] = [int(p[1]), int(p[2]), float(p[3])]
        elif p[0] == 'verts': mode = 'v'
        elif p[0] == 'delete_verts': mode = 'd'
        elif mode == 'v' and re.match(r'^\d+$', p[0]):
            if len(p) == 1: refs.append([int(p[0])] * 3); ws.append([1, 0, 0]); off.append([0, 0, 0])
            else: refs.append([int(x) for x in p[:3]]); ws.append([float(x) for x in p[3:6]]); off.append([float(x) for x in p[6:9]])
        elif mode == 'd' and re.match(r'^\d', p[0]):
            for a, b in re.findall(r'(\d+)(?:\s*-\s*(\d+))?', l): dele.update(range(int(a), int(b or a) + 1))
        # other header lines may follow "verts"; they don't end the vertex list
    s = np.ones(3)
    for a, (p, q, d) in scale.items(): s[a] = abs(BASE[p, a] - BASE[q, a]) / d
    return j(folder, obj), np.array(refs), np.array(ws, float), np.array(off, float), scale, dele, s

def fitted(name, folder, keep=None, smooth=0, drape=False):
    obj, refs, ws, off, scale, dele, s = read_mhclo(folder)
    _, vt, faces = read_obj(obj)
    pos = (BASE[refs] * ws[..., None]).sum(1) + off * s
    if keep is not None: faces = faces[keep(faces, pos)]
    u, tri = weld(faces)
    live, inv = np.unique(u[:, 0], return_inverse=True)
    put_mesh(name, refs[live], ws[live], off[live], vt[u[:, 1]], inv, tri, smooth=smooth, drape=drape)
    return {'scale': [scale.get(a, [0, 0, 0]) for a in range(3)]}, pos[live], sorted(dele), pos

def pieces(folder):
    """Which connected piece each vertex of a suit belongs to, biggest first."""
    _, refs, *_ = read_mhclo(folder); _, _, f = read_obj(read_mhclo(folder)[0])
    f = f[..., 0]; e = np.concatenate([f[:, :2], f[:, 1:]])
    return connected_components(coo_matrix((np.ones(len(e)), e.T), shape=(len(refs),) * 2), directed=False)[1]

jobs = []
def tex(src, dst, size, mode='RGB', q=82, fn=None):
    def go():
        im = Image.open(src).convert(mode)
        if fn: im = fn(im)
        im.resize((size, size), Image.LANCZOS).save(j(TEX, dst + '.webp'), quality=q, method=6)
    jobs.append(go)

def bonemask(*keys): return dense[:13380][:, [i for i, b in enumerate(order) if any(k in b for k in keys)]].sum(1) > .5
HANDSFEETHEAD = bonemask('finger', 'metacarpal', 'wrist', 'foot', 'toe', 'head', 'neck', 'jaw', 'oris', 'eye', 'orbic', 'temporalis', 'levator', 'special', 'risorius', 'oculi', 'tongue')
def under(pos, tris):
    """Body vertices covered by a garment: cloth close by and outside the skin, away from its open edges."""
    body = BASE[:13380]; n = np.zeros_like(BASE); f = BODY[..., 0]
    fn = np.cross(BASE[f[:, 1]] - BASE[f[:, 0]], BASE[f[:, 2]] - BASE[f[:, 0]])
    for k in range(3): np.add.at(n, f[:, k], fn)
    n = n[:13380] / (np.linalg.norm(n[:13380], axis=1, keepdims=True) + 1e-9)
    e = np.sort(np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]]), 1)
    u, c = np.unique(e, axis=0, return_counts=True); rim = pos[np.unique(u[c == 1])]
    mid = np.concatenate([pos[np.unique(tris)], pos[tris].mean(1)])
    d, i = cKDTree(mid).query(body); out = ((mid[i] - body) * n).sum(1)
    far = cKDTree(rim).query(body)[0] if len(rim) else np.full(len(body), 9.)
    return np.nonzero((d < .75) & (out > -.15) & (far > .62) & ~HANDSFEETHEAD)[0]
header['wear'], header['hair'], header['brows'] = {}, {}, {}
def with_ao(folder, stem, plain):
    ao = j(folder, stem + '_ao.png')
    def fn(im):
        a = np.asarray(im, np.float32)
        if plain: a = np.full_like(a, 235.)
        if os.path.exists(ao): a = a * np.clip((np.asarray(Image.open(ao).convert('L').resize(im.size), np.float32)[..., None] / 255) ** .8, .72 if plain else .4, 1)
        return Image.fromarray(a.clip(0, 255).astype(np.uint8))
    return fn
done = set()
def garment(id, slot, suit, part, plain=False):
    """part: 'top' | 'bottom' | 'all' of one MakeHuman suit."""
    folder = j(PACK, 'clothes', suit); lab = pieces(folder)
    _, refs, ws, off, _, _, s = read_mhclo(folder); pos = (BASE[refs] * ws[..., None]).sum(1) + off * s
    waist = 1.6
    isb = np.array([pos[lab == k][:, 1].max() < 3.2 for k in range(lab.max() + 1)])[lab]
    want = np.ones(len(pos), bool) if part == 'all' else (isb if part == 'bottom' else ~isb)
    info, p, dele, allpos = fitted('w.' + id, folder, lambda f, _: want[f[:, 0, 0]], smooth=2 if part == 'top' else 8, drape=id == 'skirt')
    if dele and part != 'all':  # share the suit's hidden skin between its top and its trousers
        d = np.array(dele); near = cKDTree(allpos).query(BASE[d])[1]; dele = d[want[near]].tolist()
    f = read_obj(read_mhclo(folder)[0])[2][..., 0]; f = f[want[f[:, 0]]]
    put('w.' + id + '.hide', np.union1d([i for i in dele if i < 13380], under(allpos, f)).astype(np.uint16))
    stem = suit
    t = suit + ('_plain' if plain else '')
    if t not in done:
        done.add(t); tex(j(folder, stem + '_diffuse.png'), t, 1024, fn=with_ao(folder, stem, plain))
        n = j(folder, stem + '_normal.png')
    n = j(folder, stem + '_normal.png')
    if os.path.exists(n) and suit + '_n' not in done: done.add(suit + '_n'); tex(n, suit + '_n', 1024, q=88)
    header['wear'][id] = {**info, 'slot': slot, 'tex': t, 'nrm': suit + '_n' if os.path.exists(n) else None}
garment('tee', 'top', 'male_casualsuit04', 'top', True)
garment('longsleeve', 'top', 'male_casualsuit02', 'top', True)
garment('oxford', 'top', 'male_casualsuit03', 'top')
garment('puffer', 'top', 'male_casualsuit05', 'top')
garment('suitjacket', 'top', 'male_elegantsuit01', 'top')
garment('jeans', 'bottom', 'male_casualsuit06', 'bottom')
garment('slacks', 'bottom', 'male_elegantsuit01', 'bottom')
garment('fittedtee', 'top', 'female_casualsuit01', 'top', True)
garment('slimjeans', 'bottom', 'female_casualsuit01', 'bottom')
garment('shortshorts', 'bottom', 'female_casualsuit02', 'bottom')
garment('blouse', 'top', 'female_elegantsuit01', 'top')
garment('skirt', 'bottom', 'female_elegantsuit01', 'bottom')
garment('croptop', 'top', 'female_sportsuit01', 'top', True)
garment('leggings', 'bottom', 'female_sportsuit01', 'bottom')
garment('denim', 'full', 'male_casualsuit01', 'all')
garment('overalls', 'full', 'male_worksuit01', 'all')
for n in range(1, 7):
    folder = j(PACK, 'clothes', f'shoes0{n}'); info, _, dele, _ = fitted(f'w.shoes{n}', folder)
    put(f'w.shoes{n}.hide', np.array([i for i in dele if i < 13380], np.uint16))
    tex(j(folder, f'shoes0{n}_diffuse.png'), f'shoes{n}', 1024)
    header['wear'][f'shoes{n}'] = {**info, 'slot': 'feet', 'tex': f'shoes{n}', 'nrm': None}
for id, f in (('fedora', 'fedora01'), ('fedoracocked', 'fedora_cocked')):
    info, *_ = fitted('w.' + id, j(PACK, 'clothes', f)); put(f'w.{id}.hide', np.zeros(0, np.uint16))
    header['wear'][id] = {**info, 'slot': 'hat', 'tex': 'fedora', 'nrm': 'fedora_n'}
tex(j(PACK, 'clothes/fedora01/fedora_diffuse.png'), 'fedora', 512); tex(j(PACK, 'clothes/fedora01/fedora_normal.png'), 'fedora_n', 512)

# ---------------------------------------------------------------- clothes cut from MakeHuman's helper mesh
J = {b: BASE[skel['joints'][skel['bones'][b]['head']]].mean(0) for b in order}
def clip(faces, field):
    """Cut triangles where field(template position) < 0. New vertices sit on edges, bound to both ends."""
    verts, refs, ws, uv, tris = {}, [], [], [], []
    val = field(BASE)
    def vid(a, b=None, t=0.):
        k = (tuple(a), tuple(b) if b is not None else None)
        if b is not None and k[0] > k[1]: k, t = (k[1], k[0]), 1 - t; a, b = b, a
        if k not in verts:
            verts[k] = len(refs); b_ = a if b is None else b
            refs.append([a[0], b_[0], a[0]]); ws.append([1 - t, t, 0]); uv.append(UVS[a[1]] * (1 - t) + UVS[b_[1]] * t)
        return verts[k]
    for f in faces:
        poly = []
        for k in range(3):
            a, b = f[k], f[(k + 1) % 3]; va, vb = val[a[0]], val[b[0]]
            if va >= 0: poly.append(vid(a))
            if (va >= 0) != (vb >= 0): poly.append(vid(a, b, va / (va - vb)))
        tris += [(poly[0], poly[k], poly[k + 1]) for k in range(1, len(poly) - 1)]
    return np.array(refs), np.array(ws, float), np.array(uv), np.array(tris)
def cut(id, slot, parts, inflate, hide=None):
    R, W, U, T, I, n = [], [], [], [], [], 0
    for faces, field in parts:
        r, w, u, t = clip(faces, field); p = (BASE[r] * w[..., None]).sum(1)
        R.append(r); W.append(w); U.append(u); T.append(t + n); I.append(inflate(p)); n += len(r)
    R, W, U, T, I = map(np.concatenate, (R, W, U, T, I))
    put_mesh('w.' + id, R, W, np.zeros((len(R), 3)), U, np.arange(len(R)), T, I)
    b = np.arange(13380); m = np.zeros(len(b), bool)
    for _, field in parts: m |= field(BASE[:13380]) > .22
    m &= ~HANDSFEETHEAD
    if hide is False: m[:] = False
    put('w.' + id + '.hide', b[m].astype(np.uint16))
    header['wear'][id] = {'scale': [[0, 0, 0]] * 3, 'slot': slot, 'tex': None, 'nrm': None}
x = lambda p: np.abs(p[:, 0]); y = lambda p: p[:, 1]; z = lambda p: p[:, 2]
sh, el, wr = J['upperarm01.L'], J['lowerarm01.L'], J['wrist.L']; hip, kn, an = J['upperleg01.L'], J['lowerleg01.L'], J['foot.L']
NECK = J['neck01']; WAIST = J['spine04'][1] - .1
def arm_t(p):
    """0 at the shoulder joint, 1 at the wrist, measured along the arm. -1 anywhere off the arm."""
    d = wr - sh; q = np.c_[x(p), p[:, 1:]] - sh; t = q @ d / (d @ d)
    off = np.linalg.norm(q - np.clip(t, 0, 1.3)[:, None] * d, axis=1)
    return np.where((off < 1.15) & (x(p) > 1.2), t, -1.)
mn = lambda *a: np.minimum.reduce(a); mx = lambda *a: np.maximum.reduce(a)
def torso(p, sleeve): return (sleeve - arm_t(p)) * 5
def scoop(p, r, dz=0): return np.hypot(x(p), np.where(z(p) > NECK[2], (y(p) - NECK[1] - .25) * 1., (y(p) - NECK[1] - .45) * 1.4)) - r
def straps(p): return mn(1.75 - x(p) + np.clip(2.6 - y(p) + 1.2, 0, 1) * 0, 9 * np.ones(len(p)))
c = lambda v: (lambda p: np.full(len(p), v))
def leg(p, end): return y(p) - end
cut('boxers', 'under', [(TIGHTS, lambda p: mn(WAIST - .55 - y(p), leg(p, hip[1] - 1.35), .35 - arm_t(p)))], c(.035))
cut('tank', 'top', [(TIGHTS, lambda p: mn(y(p) - (WAIST - 1.0), 1.62 - x(p) + np.clip(sh[1] - 1.1 - y(p), 0, 9), scoop(p, .98)))], c(.06))
cut('gymshorts', 'bottom', [(TIGHTS, lambda p: mn(WAIST - .35 - y(p), leg(p, kn[1] + .75), .35 - arm_t(p)))], lambda p: .06 + .22 * np.clip((WAIST - .8 - y(p)) / 3.2, 0, 1))
cut('joggers', 'bottom', [(TIGHTS, lambda p: mn(WAIST - .3 - y(p), leg(p, an[1] + .35), .35 - arm_t(p)))], lambda p: .07 + .17 * np.clip((WAIST - .8 - y(p)) / 2.5, 0, 1) * np.clip((y(p) - an[1] - .35) / .8, 0, 1))
cut('hoodie', 'top', [(TIGHTS, lambda p: mn(y(p) - (WAIST - 1.15), torso(p, .97), scoop(p, .62)))],
    lambda p: .1 + .16 * np.clip((y(p) - WAIST + 1.1) / .8, 0, 1) * np.clip((.95 - arm_t(p)) * 6, 0, 1) + .32 * np.exp(-((np.hypot(x(p), (y(p) - NECK[1] - .3)) - .95) / .22) ** 2) * (z(p) < NECK[2] + 1.6))
cut('sweater', 'top', [(TIGHTS, lambda p: mn(y(p) - (WAIST - .95), torso(p, .97), scoop(p, .72)))],
    lambda p: .09 + .1 * np.clip((y(p) - WAIST + .9) / .6, 0, 1) * np.clip((.95 - arm_t(p)) * 6, 0, 1))

# ---------------------------------------------------------------- hair, brows, lashes, eyes
def alpha_bleed(im):
    a = np.asarray(im, np.float32); m = a[..., 3:] / 255; col = (a[..., :3] * m).sum((0, 1)) / m.sum()
    a = a.copy(); a[..., :3] = a[..., :3] * m + col * (1 - m); return Image.fromarray(a.astype(np.uint8), 'RGBA')
def image_of(folder): return j(folder, next(f for f in sorted(os.listdir(folder)) if f.endswith('.png') and 'diffuse' in f or f.endswith('.png') and 'normal' not in f and 'bump' not in f and 'ao' not in f))
for h in sorted(os.listdir(j(PACK, 'hair'))):
    if not os.path.isdir(j(PACK, 'hair', h)): continue
    info, *_ = fitted('h.' + h, j(PACK, 'hair', h)); src = image_of(j(PACK, 'hair', h)); tex(src, h, 1024, 'RGBA', 84, alpha_bleed)
    a = np.asarray(Image.open(src).convert('RGBA'), np.float32); w = a[..., 3] / 255
    header['hair'][h] = {**info, 'lum': float((a[..., :3].mean(2) * w).sum() / w.sum() / 255)}
for h in sorted(os.listdir(j(PACK, 'eyebrows'))):
    if not os.path.isdir(j(PACK, 'eyebrows', h)): continue
    info, *_ = fitted('b.' + h, j(PACK, 'eyebrows', h)); header['brows'][h] = info; tex(image_of(j(PACK, 'eyebrows', h)), h, 512, 'RGBA', 84, alpha_bleed)
header['lashes'] = fitted('lashes', j(PACK, 'eyelashes/eyelashes01'))[0]; tex(j(PACK, 'eyelashes/eyelashes01/eyelashes01.png'), 'lashes', 512, 'RGBA', 84, alpha_bleed)
header['eyes'] = fitted('eyes', j(PACK, 'eyes/high-poly'))[0]
for c_ in ('brown', 'brownlight', 'blue', 'green', 'grey', 'ice'): tex(j(PACK, f'eyes/materials/{c_}_eye.png'), 'eye_' + c_, 512, 'RGBA', 88)

# ---------------------------------------------------------------- skins
for a in ('young', 'middleage', 'old'):
    for r in ('african', 'asian', 'caucasian'):
        for s in SEX:
            f = j(PACK, 'skins', f'{a}_{r}_{s}'); tex(image_of(f), f'skin_{a}_{r}_{s}', 2048, q=80)
with ThreadPoolExecutor(8) as ex: list(ex.map(lambda f: f(), jobs))

header['joints'] = {k: v.round(3).tolist() for k, v in J.items()}
h = json.dumps(header, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4)
raw = np.uint32(len(h)).tobytes() + h + b''.join(arrays)
with open(j(OUT, 'geo.bin'), 'wb') as f: f.write(gzip.compress(raw, 9, mtime=0))
print('geometry', len(raw) // 1024, 'KB raw,', os.path.getsize(j(OUT, 'geo.bin')) // 1024, 'KB packed;', len(names), 'targets;', len(jobs), 'textures')
print({k: [round(float(c), 2) for c in J[k]] for k in ('head', 'neck01', 'upperarm01.L', 'lowerarm01.L', 'wrist.L', 'spine04', 'spine05', 'upperleg01.L', 'lowerleg01.L', 'foot.L', 'breast.L', 'eye.L', 'jaw')}, BASE[used].min(0), BASE[used].max(0))
