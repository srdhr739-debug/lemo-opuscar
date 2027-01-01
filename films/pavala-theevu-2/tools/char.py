"""Shape the hero from the MakeHuman data package (npm: makehuman-data) and write src/assets/boy.{json,bin} + textures.
usage: python tools/char.py <unpacked makehuman-data folder>"""
import sys, json, re, os, numpy as np, scipy.sparse as sp
from PIL import Image, ImageFilter
B = sys.argv[1]; D = B + '/public/data/'; OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../src/assets/')
H = json.load(open(D + 'models/human_full_size.json')); base = np.array(H['vertices'], float).reshape(-1, 3); NV = len(base)
names = sorted(json.load(open(B + '/src/json/targets/target-list.json'))['targets']); TB = np.memmap(D + 'targets/targets.bin', np.int16, 'r').reshape(len(names), NV, 3) 
idx = {n.replace('data/targets/', '').replace('.target', ''): i for i, n in enumerate(names)}
def T(n): return TB[idx[n]].astype(float) * 1e-3
def quads(faces):
    f = np.array(faces).reshape(-1, 10); return f[:, 1:5], f[:, 6:10], f[:, 5]           # verts, uvs, material
# ------------------------------------------------ body: a slim Tamil youth, then pushed towards a feature-film cartoon
v = base.copy(); mix = {}
def add(n, w):
    global v
    if n in idx: v = v + T(n) * w
    else: print('no target', n)
AGE, CH = .38, .62
for race, rw in (('asian', .30), ('caucasian', .45), ('african', .25)):
    add(f'macrodetails/{race}-male-young', rw * AGE); add(f'macrodetails/{race}-male-child', rw * CH)
for a, w in (('young', AGE), ('child', CH)): add(f'macrodetails/universal-male-{a}-averagemuscle-averageweight', w); add(f'macrodetails/proportions/male-{a}-averagemuscle-averageweight-idealproportions', w * .6)
for s in 'lr':
    for n, w in (('eye-size-big', .7), ('eye-height2-max', .35), ('eye-height1-max', .2), ('eye-height3-max', .25), ('eye-corner1-up', .2), ('eye-bag-min', .7), ('eye-eyefold-convex', .15)): add(f'eyes/{s}-{n}' if 1 else n, w)
    add(f'cheek/{s}-cheek-volume-inflate', .6); add(f'ears/{s}-ear-size-small', .5)
for n, w in (('head/head-age-less', .55), ('head/head-round', .35), ('nose/nose-scale-horiz-incr', .15), ('nose/nose-scale-vert-decr', .30), ('nose/nose-point-up', .30), ('nose/nose-hump-lesshump', .8), ('nose/nose-point-width-more', .4), ('nose/nose-scale-depth-decr', .35), ('nose/nose-curve-concave', .3), ('nose/nose-volume-potato', .55), ('chin/chin-width-min', .35), ('chin/chin-prominent-more', .15),
             ('mouth/mouth-upperlip-volume-inflate', .35), ('mouth/mouth-lowerlip-volume-inflate', .35), ('mouth/mouth-angles-up', .25), ('mouth/mouth-scale-horiz-decr', .1), ('neck/neck-scale-horiz-less', .5), ('neck/neck-scale-depth-less', .4)): add(n, w)
J = H['metadata']['joint_pos_idxs']; jp = lambda vv, n: vv[J[n]].mean(0)
def warp(p, V=v):   # feature-film proportions: a larger head, larger eyes, everything stays smooth
    p = p.copy()
    for s in 'LR':
        c = jp(V, f'eye.{s}____head'); c = c + np.array([.0, .0, .05]); d = np.linalg.norm((p - c) * [1, 1, .8], axis=1); k = 1 + .34 * (1 - np.clip((d - .19) / .42, 0, 1) ** 2 * (3 - 2 * np.clip((d - .19) / .42, 0, 1)))
        p = c + (p - c) * k[:, None]; p[:, 0] += np.sign(c[0]) * .0 * np.exp(-(d / .35) ** 2)
    n0 = jp(V, 'neck02____head')[1]; c = jp(V, 'head____head'); k = np.clip((p[:, 1] - n0) / (c[1] + .25 - n0), 0, 1); k = k * k * (3 - 2 * k); on = np.abs(p[:, 0]) < 1.3
    p = np.where(on[:, None], p + (p - c) * (k * .42)[:, None], p); return p
v0 = warp(v)
EX = {}
def ex(name, *parts):
    d = sum(w * np.mean([T(f'expression/units/{r}/{n}') for r in ('caucasian', 'asian', 'african') if f'expression/units/{r}/{n}' in idx], 0) for n, w in parts); EX[name] = warp(v + d, v) - v0
for s, l in (('L', 'left'), ('R', 'right')): ex('blink' + s, (f'eye-{l}-closure', 1)); ex('wide' + s, (f'eye-{l}-opened-up', 1)); ex('slit' + s, (f'eye-{l}-slit', 1))
for n in ('up', 'down', 'inner-up', 'extern-up'): ex('brow-' + n, (f'eyebrows-left-{n}', 1), (f'eyebrows-right-{n}', 1))
ex('browL-up', ('eyebrows-left-up', 1)); ex('smile', ('mouth-corner-puller', 1)); ex('open', ('mouth-open', 1)); ex('sad', ('mouth-depression', 1)); ex('press', ('mouth-compression', 1)); ex('part', ('mouth-parling', 1)); ex('pucker', ('mouth-pursing', 1)); ex('grim', ('mouth-retraction', 1)); ex('lift', ('mouth-elevation', 1)); ex('sneer', ('nose-left-elevation', 1), ('nose-right-elevation', 1)); ex('flare', ('nose-left-dilatation', 1), ('nose-right-dilatation', 1))
# ------------------------------------------------ helpers
BN = [b['name'] for b in H['bones']]; rig = json.load(open(B + '/src/json/rigs/default.json'))['bones']
def order():
    o = []; 
    def go(n):
        if n in o: return
        if rig[n]['parent']: go(rig[n]['parent'])
        o.append(n)
    for n in rig: go(n)
    return o
ORD = order(); BI = {n: i for i, n in enumerate(ORD)}; remap = np.array([BI[n.replace('____head', '').replace('____tail', '')] for n in BN])
def weights(j, n):
    k = j['influencesPerVertex']; si = np.array(j['skinIndices']).reshape(-1, k); sw = np.array(j['skinWeights']).reshape(-1, k); W = np.zeros((n, len(ORD))); 
    for a in range(k): np.add.at(W, (np.arange(n), remap[si[:n, a]]), sw[:n, a])
    return sp.csr_matrix(W / np.maximum(W.sum(1, keepdims=True), 1e-9))
def subdiv(F, n):   # Catmull-Clark as a sparse matrix
    E = np.sort(np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 3]], F[:, [3, 0]]]), 1); U, inv, cnt = np.unique(E, axis=0, return_inverse=True, return_counts=True); inv = inv.reshape(-1); m, ne = len(F), len(U)
    I = lambda r, c, d, s: sp.csr_matrix((d, (r, c)), shape=s)
    FP = I(np.repeat(np.arange(m), 4), F.ravel(), np.full(4 * m, .25), (m, n)); EM = I(np.repeat(np.arange(ne), 2), U.ravel(), np.full(2 * ne, .5), (ne, n))
    EF = I(inv, np.tile(np.arange(m), 4), np.ones(4 * m), (ne, m)); bnd = cnt != 2
    EP = sp.diags(np.where(bnd, 1., .5)) @ EM + sp.diags(np.where(bnd, 0, .25)) @ EF @ FP
    vf = I(F.ravel(), np.repeat(np.arange(m), 4), np.ones(4 * m), (n, m)); val = np.maximum(np.asarray(vf.sum(1)).ravel(), 1); ve = I(U.ravel(), np.repeat(np.arange(ne), 2), np.ones(2 * ne), (n, ne)); en = np.maximum(np.asarray(ve.sum(1)).ravel(), 1)
    isb = np.zeros(n, bool); isb[U[bnd].ravel()] = True; veb = ve @ sp.diags(bnd.astype(float)); nb = np.maximum(np.asarray(veb.sum(1)).ravel(), 1)
    VP = sp.diags(np.where(isb, 0, (val - 3) / val)) + sp.diags(np.where(isb, 0, 1 / val / val)) @ vf @ FP + sp.diags(np.where(isb, 0, 2 / val / en)) @ ve @ EM
    VP = VP + sp.diags(np.where(isb, .5, 0)) + sp.diags(np.where(isb, .5 / nb, 0)) @ veb @ EM
    e = inv.reshape(4, m) + n; f = np.arange(m) + n + ne; F2 = np.concatenate([np.stack([F[:, 0], e[0], f, e[3]], 1), np.stack([e[0], F[:, 1], e[1], f], 1), np.stack([f, e[1], F[:, 2], e[2]], 1), np.stack([e[3], f, e[2], F[:, 3]], 1)])
    return sp.vstack([VP, EP, FP]).tocsr(), F2
def suv(uv):   # uv corners (m,4,2) for the same split
    m01, m12, m23, m30, c = (uv[:, 0] + uv[:, 1]) / 2, (uv[:, 1] + uv[:, 2]) / 2, (uv[:, 2] + uv[:, 3]) / 2, (uv[:, 3] + uv[:, 0]) / 2, uv.mean(1)
    S = lambda *a: np.stack(a, 1); return np.concatenate([S(uv[:, 0], m01, c, m30), S(m01, uv[:, 1], m12, c), S(c, m12, uv[:, 2], m23), S(m30, c, m23, uv[:, 3])])
meta = {'bones': [], 'meshes': {}, 'joints': {}}; blob = bytearray()
def put(a, t):
    a = np.ascontiguousarray(a, t); o = len(blob); blob.extend(a.tobytes()); blob.extend(b'\0' * (-len(blob) % 4)); return [o, a.size, {'f4': 'f', 'u4': 'I', 'u2': 'H', 'u1': 'B', 'i2': 'h'}[t]]
def emit(name, P, F, uv, W, morphs=None, color=None):
    corner = np.concatenate([F.reshape(-1, 1), np.round(uv.reshape(-1, 2) * 8192)], 1); U, inv = np.unique(corner, axis=0, return_inverse=True); inv = inv.reshape(-1); vi = U[:, 0].astype(int); q = inv.reshape(-1, 4)
    tri = q[:, [0, 1, 2, 0, 2, 3]].reshape(-1, 3); tv = vi[tri]; tri = tri[(tv[:, 0] != tv[:, 1]) & (tv[:, 1] != tv[:, 2]) & (tv[:, 0] != tv[:, 2])]
    Wd = W.toarray(); top = np.argsort(-Wd, 1)[:, :4]; w = np.take_along_axis(Wd, top, 1); w /= w.sum(1, keepdims=True)
    m = {'n': len(vi), 'src': put(vi, 'u4'), 'nsrc': len(P), 'pos': put(P, 'f4'), 'uv': put(U[:, 1:] / 8192, 'f4'), 'index': put(tri, 'u4'), 'si': put(top, 'u1'), 'sw': put(np.round(w * 65535), 'u2'), 'morphs': {}}
    if color is not None: m['color'] = put(np.round(np.clip(color, 0, 1) * 255), 'u1')
    for k, d in (morphs or {}).items():
        nz = np.flatnonzero(np.abs(d).max(1) > 2e-4)
        if len(nz): m['morphs'][k] = [put(nz, 'u4'), put(d[nz], 'f4')]
    meta['meshes'][name] = m; print(name, len(vi), 'verts', len(tri), 'tris', {k: a[0][1] for k, a in m['morphs'].items()} if morphs else '')
# ------------------------------------------------ skin
F, FU, FM = quads(H['faces']); UV = np.array(H['uvs'][0]).reshape(-1, 2); W0 = weights(H, NV)
suit = json.load(open(D + 'proxies/clothes/male_casualsuit06/male_casualsuit06.json')); dele = np.array(suit['metadata']['deleteVerts'], bool)
body = FM == 0; wd = W0.toarray(); leg = sum(wd[:, BI[n + s]] for n in ('lowerleg02', 'foot') for s in ('.L', '.R'))
ank = [jp(v0, 'foot.L____head')[1]]; low = v0[:, 1] < ank[0] + 1.7; dele = dele & ~low                        # the jeans are rolled up: keep the shins
keep = body & ~dele[F].all(1); Fb = F[keep]; uvb = UV[FU[keep]]
used = np.unique(Fb); mp = -np.ones(NV, int); mp[used] = np.arange(len(used)); Fb = mp[Fb]; S, F2 = subdiv(Fb, len(used)); uv2 = suv(uvb)
P2 = S @ v0[used]; mor = {k: S @ d[used] for k, d in EX.items()}; W2 = S @ W0[used]
L = {n: jp(v0, n + '____head') for n in ('eye.L', 'eye.R', 'head', 'jaw', 'neck03')}; mouth = v0[J['oris05____tail']].mean(0) if 'oris05____tail' in J else L['jaw']
g = lambda c, r: np.exp(-(np.linalg.norm((P2 - c) / np.array(r), axis=1)) ** 2); eL, eR = L['eye.L'], L['eye.R']; nose = P2[(np.abs(P2[:, 0]) < .1) & (P2[:, 1] > mouth[1]) & (P2[:, 1] < eL[1])]; nose = nose[nose[:, 2].argmax()]
print('eyes', eL, eR, 'nose', nose, 'mouth', mouth); col = np.ones((len(P2), 3)); warmth = .8 * (g(eL + [.16, -.48, .2], [.30, .22, .5]) + g(eR + [-.16, -.48, .2], [.30, .22, .5])) + .55 * g(nose, [.16, .15, .25]) + .6 * (P2[:, 0] ** 2 > .62) * (np.abs(P2[:, 1] - nose[1]) < .5)
col[:, 1] -= .10 * np.clip(warmth, 0, 1); col[:, 2] -= .14 * np.clip(warmth, 0, 1); tip = sum(W2.toarray()[:, BI[f'finger{i}-3{s}']] for i in range(1, 6) for s in ('.L', '.R')); col[:, 1:] -= .06 * tip[:, None]
emit('skin', P2, F2, uv2, W2, mor, col)
# tongue from the helper mesh
k = FM == [m['DbgName'] for m in H['materials']].index('helper-tongue'); u = np.unique(F[k]); mp[:] = -1; mp[u] = np.arange(len(u)); St, Ft = subdiv(mp[F[k]], len(u)); emit('tongue', St @ v0[u], Ft, suv(UV[FU[k]]), St @ W0[u], {n: St @ d[u] for n, d in EX.items() if n in ('open', 'part')})
# ------------------------------------------------ things that sit on the body
def proxy(path, name, sub=1, morph=True, tune=None):
    j = json.load(open(D + 'proxies/' + path)); md = j['metadata']; ref = np.array(j['ref_vIdxs']); w = np.array(j['weights']); off = np.array(j['offsets'])
    fit = lambda V: (V[ref] * w[:, :, None]).sum(1); P = fit(v0) + off * 1.0
    if tune is not None: P = tune(P, j)
    Fq, Fuv, _ = quads(j['faces']) if j['faces'][0] == 11 else (None, None, None)
    if Fq is None:
        f = np.array(j['faces']); n = len(f); i = 0; Fq, Fuv = [], []
        while i < n:
            t = f[i]; i += 1; q = 4 if t & 1 else 3; a = list(f[i:i + q]); i += q; i += 1 if t & 2 else 0; b = [0] * q
            if t & 8: b = list(f[i:i + q]); i += q
            if t & 32: i += q
            Fq.append(a if q == 4 else a + [a[2]]); Fuv.append(b if q == 4 else b + [b[2]])
        Fq, Fuv = np.array(Fq), np.array(Fuv)
    uv = np.array(j['uvs'][0]).reshape(-1, 2)[Fuv]; W = weights(j, len(P)); M = {k: fit(v0 + d) - fit(v0) for k, d in EX.items()} if morph else {}
    if name == 'suit':
        W = W.tolil()
        for s in ('.L', '.R'): W[:, BI['lowerleg02' + s]] += W[:, BI['foot' + s]]; W[:, BI['foot' + s]] = 0
        W = W.tocsr()
    if name == 'lash': k = np.array([P[q][:, 1].mean() > jp(v0, 'eye.L____head')[1] - .02 for q in Fq]); Fq, uv = Fq[k], uv[k]
    for _ in range(sub): S, Fn = subdiv(Fq, len(P)); uv = suv(uv); P, W, M, Fq = S @ P, S @ W, {k: S @ d for k, d in M.items()}, Fn
    emit(name, P, Fq, uv, W, M); return P, Fq
def cloth(P, j):    # roomier shirt, jeans rolled to mid-shin
    y = ank[0] + 1.55; r = P[:, 1] < y; P = P.copy(); P[r, 1] = y + (P[r, 1] - y) * .12; wa = jp(v0, 'spine05____head')[1]; c = np.array([0, 0, jp(v0, 'spine03____head')[2]])
    t = (P[:, 1] > wa - .2) & (np.abs(P[:, 0]) < 1.6); k = np.clip((jp(v0, 'spine01____head')[1] - P[:, 1]) / 1.6, 0, 1) * .10; P[t] = c * [0, 0, 1] + (P[t] - c * [0, 0, 1]) * np.stack([1 + k[t], np.ones(t.sum()), 1 + k[t] * 1.2], 1); return P
proxy('clothes/male_casualsuit06/male_casualsuit06.json', 'suit', 1, False, cloth)
proxy('eyelashes/Eyelashes01/Eyelashes01.json', 'lash', 0); proxy('eyebrows/eyebrow012/eyebrow012.json', 'brow', 1); proxy('teeth/Teeth_Base/Teeth_Base.json', 'teeth', 0)
proxy('hair/short02/short02.json', 'hair', 0, False)
# ------------------------------------------------ skeleton
for n in ORD: meta['bones'].append([n, BI.get(rig[n]['parent'], -1), *map(float, np.round(jp(v0, rig[n]['head']), 5))])
Le = [v0[F[FM == [m['DbgName'] for m in H['materials']].index(f'helper-{s}-eye')]].reshape(-1, 3) for s in 'lr']; meta['eyes'] = [[*map(float, (e.max(0) + e.min(0)) / 2), float((e.max(0) - e.min(0))[0] / 2)] for e in Le]; print('eyeballs', meta['eyes'])
meta['floor'] = float(v0[body_idx := np.unique(F[body])][:, 1].min()); meta['top'] = float(v0[body_idx][:, 1].max()); print('height', meta['top'] - meta['floor'])
json.dump(meta, open(OUT + 'boy.json', 'w')); open(OUT + 'boy.bin', 'wb').write(blob); print(len(blob) // 1024, 'KB')
# ------------------------------------------------ textures
P = D + 'proxies/'
def im(p, o, size=None, mode='RGB', **k): m = Image.open(p).convert(mode); m = m.resize((size, size), Image.LANCZOS) if size else m; m.save(OUT + o, **k); print(o, m.size)
im(D + 'skins/young_african_male/textures/young_darkskinned_male_diffuse.png', 'skin_dark.jpg', quality=92); im(D + 'skins/young_asian_male/textures/young_lightskinned_male_diffuse3.png', 'skin_light.jpg', quality=92)
im(P + 'clothes/male_casualsuit06/textures/male_casualsuit06_diffuse.png', 'suit.jpg', quality=92); im(P + 'clothes/male_casualsuit06/textures/male_casualsuit06_normal.png', 'suit_n.jpg', quality=94); im(P + 'clothes/male_casualsuit06/textures/male_casualsuit06_ao.png', 'suit_ao.jpg', quality=90)
for a, b in (('eyelashes/Eyelashes01/textures/eyelashes01.png', 'lash.png'), ('eyebrows/eyebrow012/textures/eyebrow012.png', 'brow.png'), ('hair/short02/textures/short02_diffuse.png', 'hair.png')): im(P + a, b, mode='RGBA')
im(P + 'teeth/Teeth_Base/textures/teeth.png', 'teeth.jpg', quality=90); im(P + 'eyes/HighPolyEyes/textures/brown_eye.png', 'eye.png', mode='RGBA')
