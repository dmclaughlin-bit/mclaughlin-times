# Usage: python3 -I tools/blend_export.py ~/Downloads/Mac.blend media/models
"""Export the Mac mesh from Mac.blend to a compact web format: mac.bin (positions, normals, uvs,
indices grouped by material) + mac.json (layout, materials, bounds)."""
import sys, struct, json, math
sys.path.insert(0, __import__('os').path.dirname(__file__))
from blendread import Blend
src, outdir = sys.argv[1], sys.argv[2]
B = Blend(src)
def lb(ptr):
    out = []
    while ptr:
        bl = B.deref(ptr)
        if not bl: break
        out.append(bl); ptr = B.get(bl['off'], B.sname(bl), 'next')
    return out
me = [b for b in B.blocks if b['code'] == 'ME'][0]; mo = me['off']
ob = [b for b in B.blocks if b['code'] == 'OB'][0]
M = B.get(ob['off'], 'Object', 'obmat')  # column-major 4x4
def xf(p): return (M[0]*p[0]+M[4]*p[1]+M[8]*p[2]+M[12], M[1]*p[0]+M[5]*p[1]+M[9]*p[2]+M[13], M[2]*p[0]+M[6]*p[1]+M[10]*p[2]+M[14])
# vertices
vb = B.deref(B.get(mo, 'Mesh', 'mvert')); vsz = B.tlen[B.types.index('MVert')]
co_off = B.field('MVert', 'co')[2]
V = [xf(struct.unpack_from('<3f', B.d, vb['off'] + i*vsz + co_off)) for i in range(vb['count'])]
lbk = B.deref(B.get(mo, 'Mesh', 'mloop')); lsz = B.tlen[B.types.index('MLoop')]; lv = B.field('MLoop', 'v')[2]
L = [struct.unpack_from('<I', B.d, lbk['off'] + i*lsz + lv)[0] for i in range(lbk['count'])]
pbk = B.deref(B.get(mo, 'Mesh', 'mpoly')); psz = B.tlen[B.types.index('MPoly')]
f_ls, f_tl, f_mat, f_flag = (B.field('MPoly', n)[2] for n in ('loopstart', 'totloop', 'mat_nr', 'flag'))
P = []
for i in range(pbk['count']):
    o = pbk['off'] + i*psz
    P.append((struct.unpack_from('<i', B.d, o+f_ls)[0], struct.unpack_from('<i', B.d, o+f_tl)[0],
              struct.unpack_from('<h', B.d, o+f_mat)[0], struct.unpack_from('<b', B.d, o+f_flag)[0]))
# UVs (CD_MLOOPUV = 16)
c = B.get(mo, 'Mesh', 'ldata'); layers = B.deref(B.get(c, 'CustomData', 'layers')); csz = B.tlen[B.types.index('CustomDataLayer')]
UV = None
for i in range(layers['count']):
    lo = layers['off'] + i*csz
    if B.get(lo, 'CustomDataLayer', 'type') == 16:
        ub = B.deref(B.get(lo, 'CustomDataLayer', 'data')); usz = B.tlen[B.types.index('MLoopUV')]
        UV = [struct.unpack_from('<2f', B.d, ub['off'] + k*usz) for k in range(ub['count'])]; break
# materials
ptrs = struct.unpack_from('<%dQ' % B.get(mo, 'Mesh', 'totcol'), B.d, B.deref(B.get(mo, 'Mesh', 'mat'))['off'])
mats = []
for p in ptrs:
    ma = B.deref(p); o = ma['off']; name = B.get(B.get(o, 'Material', 'id'), 'ID', 'name')[2:]
    info = {'name': name, 'color': [B.get(o, 'Material', k) for k in ('r', 'g', 'b')], 'rough': 0.5, 'tex': None, 'glossy': False}
    nt = B.deref(B.get(o, 'Material', 'nodetree'))
    for nb in lb(B.get(B.get(nt['off'], 'bNodeTree', 'nodes'), 'ListBase', 'first')) if nt else []:
        no = nb['off']; idn = B.get(no, 'bNode', 'idname')
        if idn in ('ShaderNodeBsdfPrincipled', 'ShaderNodeBsdfGlossy'):
            info['glossy'] = idn == 'ShaderNodeBsdfGlossy'
            for s in lb(B.get(B.get(no, 'bNode', 'inputs'), 'ListBase', 'first')):
                sn = B.get(s['off'], 'bNodeSocket', 'name'); dv = B.deref(B.get(s['off'], 'bNodeSocket', 'default_value'))
                if not dv: continue
                val = B.get(dv['off'], B.sname(dv), 'value')
                if sn in ('Base Color', 'Color'): info['color'] = list(val[:3])
                if sn == 'Roughness': info['rough'] = val
        if idn == 'ShaderNodeTexImage':
            im = B.deref(B.get(no, 'bNode', 'id'))
            if im: info['tex'] = B.get(B.get(im['off'], 'Image', 'id'), 'ID', 'name')[2:]
    mats.append(info)
# face normals, then per-corner normals (smooth faces share vertex normals)
def sub(a, b): return (a[0]-b[0], a[1]-b[1], a[2]-b[2])
def cross(a, b): return (a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0])
def norm(a):
    l = math.sqrt(a[0]*a[0]+a[1]*a[1]+a[2]*a[2]) or 1
    return (a[0]/l, a[1]/l, a[2]/l)
FN = []
VN = [[0.0, 0.0, 0.0] for _ in V]
for ls, tl, mat, flag in P:
    n = [0.0, 0.0, 0.0]  # Newell's method
    for k in range(tl):
        a = V[L[ls+k]]; b = V[L[ls+(k+1) % tl]]
        n[0] += (a[1]-b[1])*(a[2]+b[2]); n[1] += (a[2]-b[2])*(a[0]+b[0]); n[2] += (a[0]-b[0])*(a[1]+b[1])
    FN.append(norm(n))
    if flag & 1:
        for k in range(tl):
            vn = VN[L[ls+k]]; vn[0] += n[0]; vn[1] += n[1]; vn[2] += n[2]
VN = [norm(v) for v in VN]
# build indexed buffers, converting Blender Z-up to Y-up (x, z, -y)
# Rainbow logo materials (saturated, untextured), and where the logo is (Blender units, after Y-up).
RAINBOW = {i for i, m in enumerate(mats) if m['tex'] is None and max(m['color']) - min(m['color']) > 0.3}
mats.append({'name': 'Slot (charcoal)', 'color': [0.035, 0.035, 0.038], 'rough': 0.6, 'tex': None, 'glossy': False})
SLOT = len(mats) - 1
key2idx = {}; pos = []; nrm = []; uvs = []; groups = {i: [] for i in range(len(mats))}; polys_out = []
for fi, (ls, tl, mat, flag) in enumerate(P):
    textured = mats[mat]['tex'] is not None
    ids = []
    for k in range(tl):
        li = ls + k; v = L[li]
        n = VN[v] if flag & 1 else FN[fi]
        uv = UV[li] if (UV and textured) else (0.0, 0.0)
        key = (v, -1 if flag & 1 else fi, round(uv[0], 5), round(uv[1], 5))
        idx = key2idx.get(key)
        if idx is None:
            idx = key2idx[key] = len(pos)
            p = V[v]; pos.append((p[0], p[2], -p[1])); nrm.append((n[0], n[2], -n[1])); uvs.append(uv)
        ids.append(idx)
    polys_out.append((mat, ids))
# centre on the floor, scale so the height is 1
xs = [p[0] for p in pos]; ys = [p[1] for p in pos]; zs = [p[2] for p in pos]
cx, cz, y0 = (min(xs)+max(xs))/2, (min(zs)+max(zs))/2, min(ys); s = 1/(max(ys)-min(ys))
pos = [((p[0]-cx)*s, (p[1]-y0)*s, (p[2]-cz)*s) for p in pos]
# A fictional, more practical Mac: the case (and so the screen) is widened by WIDEN, turning the
# near-square CRT into a 4:3 landscape one. Only the computer's own parts are stretched; the
# keyboard and mouse keep their shape, and the cable bends to stay plugged into the back.
WIDEN = float(__import__('os').environ.get('MAC_WIDEN', '1.4'))
def islands():
    weld = {}; rep = [weld.setdefault((round(p[0], 4), round(p[1], 4), round(p[2], 4)), i) for i, p in enumerate(pos)]
    par = list(range(len(pos)))
    def f(x):
        while par[x] != x: par[x] = par[par[x]]; x = par[x]
        return x
    for _, ids in polys_out:
        r0 = f(rep[ids[0]])
        for i in ids[1:]: par[f(rep[i])] = r0
    out = {}
    for i in range(len(pos)): out.setdefault(f(rep[i]), []).append(i)
    return list(out.values())
if WIDEN != 1.0:
    isl = islands()
    def box(v): return [min(pos[i][k] for i in v) for k in range(3)] + [max(pos[i][k] for i in v) for k in range(3)]
    body = [v for v in isl if (lambda b: b[5] <= 0.315 and b[0] >= -0.64 and b[3] <= 0.10)(box(v))]
    bx = box([i for v in body for i in v]); cxb = (bx[0] + bx[3]) / 2
    stretch = lambda x: cxb + (x - cxb) * WIDEN
    inbody = set(i for v in body for i in v)
    cable = max((v for v in isl if (lambda b: b[2] < -0.6 and b[3] > 0.3)(box(v))), key=len, default=[])
    incable = set(cable)
    # where the cable meets the case: its points nearest the back of the computer
    plug = min(cable, key=lambda i: abs(pos[i][2] - bx[2]) + max(0.0, pos[i][0] - bx[3])) if cable else None
    shift = stretch(pos[plug][0]) - pos[plug][0] if plug is not None else 0.0
    for i, p in enumerate(pos):
        if i in inbody: pos[i] = (stretch(p[0]), p[1], p[2])
        elif i in incable:
            d = ((p[0] - pos[plug][0]) ** 2 + (p[2] - pos[plug][2]) ** 2) ** 0.5
            w = max(0.0, 1.0 - d / 0.7); w = w * w * (3 - 2 * w)
            pos[i] = (p[0] + shift * w, p[1], p[2])
    print('widened', len(body), 'case parts by', WIDEN, 'around x =', round(cxb, 3), '; cable bent by', round(shift, 3))
bounds = [[min(p[i] for p in pos) for i in range(3)], [max(p[i] for p in pos) for i in range(3)]]
# The screen glass and the case's footprint, for the renderer.
scr = [i for m, ids in polys_out if mats[m]['tex'] and 'screen' in mats[m]['tex'] for i in ids]
screen = {'x0': min(pos[i][0] for i in scr), 'x1': max(pos[i][0] for i in scr), 'y0': min(pos[i][1] for i in scr),
          'y1': max(pos[i][1] for i in scr), 'z': max(pos[i][2] for i in scr) - 0.012}
# The rainbow materials also paint the floppy slot and the back ports: keep the colour only on the
# Apple logo (front, lower left of the case) and give the rest charcoal. Normalised units.
LOGO = (-0.56, -0.40, 0.20, 0.40, 0.20)   # x0, x1, y0, y1, minimum z
if WIDEN != 1.0: LOGO = (stretch(LOGO[0]), stretch(LOGO[1])) + LOGO[2:]   # the logo moved with the case
for mat, ids in polys_out:
    m2 = mat
    if mat in RAINBOW:
        c = [sum(pos[i][k] for i in ids) / len(ids) for k in range(3)]
        if not (LOGO[0] <= c[0] <= LOGO[1] and LOGO[2] <= c[1] <= LOGO[3] and c[2] >= LOGO[4]): m2 = SLOT
    for k in range(1, len(ids) - 1): groups[m2] += [ids[0], ids[k], ids[k + 1]]
out = bytearray(); layout = {}
def put(name, fmt, data):
    while len(out) % 4: out.append(0)
    layout[name] = [len(out), len(data)]
    out.extend(struct.pack('<%d%s' % (len(data), fmt), *data))
put('position', 'f', [c for p in pos for c in p])
put('normal', 'b', [max(-127, min(127, round(c*127))) for n in nrm for c in n])
put('uv', 'H', [max(0, min(65535, round(c*65535))) for u in uvs for c in u])
draws = []
allidx = []
for m, ids in groups.items():
    if ids: draws.append({'material': m, 'first': len(allidx), 'count': len(ids)}); allidx += ids
put('index', 'I', allidx)
open(f'{outdir}/mac.bin', 'wb').write(out)
json.dump({'source': 'Mac.blend (Blender 2.90), object MAC / mesh vm_v2_004', 'vertices': len(pos), 'triangles': len(allidx)//3,
           'layout': layout, 'draws': draws, 'materials': mats, 'bounds': bounds, 'screen': screen, 'widen': WIDEN}, open(f'{outdir}/mac.json', 'w'), indent=1)
print('verts', len(pos), 'tris', len(allidx)//3, 'bytes', len(out), 'bounds', [[round(x,3) for x in b] for b in bounds])
