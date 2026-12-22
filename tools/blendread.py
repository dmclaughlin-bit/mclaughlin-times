"""Minimal reader for uncompressed Blender 2.8x/2.9x .blend files (64-bit, little-endian)."""
import struct, sys
class Blend:
    def __init__(self, path):
        d = self.d = open(path, 'rb').read()
        assert d[:7] == b'BLENDER' and d[7:8] == b'-' and d[8:9] == b'v', d[:12]
        self.blocks = []; self.byaddr = {}
        o = 12
        while o < len(d):
            code = d[o:o+4]; size, = struct.unpack_from('<i', d, o+4); old, = struct.unpack_from('<Q', d, o+8)
            sdna, count = struct.unpack_from('<ii', d, o+16)
            b = dict(code=code.rstrip(b'\0').decode('latin1'), size=size, old=old, sdna=sdna, count=count, off=o+24)
            self.blocks.append(b); self.byaddr[old] = b
            o += 24 + size
            if code == b'ENDB': break
            if code == b'DNA1': self.parse_dna(o-size)
    def parse_dna(self, o):
        d = self.d
        def align(x): return (x + 3) & ~3
        assert d[o:o+4] == b'SDNA'; o += 4
        def names(tag):
            nonlocal o
            assert d[o:o+4] == tag, (tag, d[o:o+4]); o += 4
            n, = struct.unpack_from('<i', d, o); o += 4
            out = []
            for _ in range(n):
                e = d.index(b'\0', o); out.append(d[o:e].decode('latin1')); o = e + 1
            o = align(o); return out
        self.names = names(b'NAME'); self.types = names(b'TYPE')
        assert d[o:o+4] == b'TLEN'; o += 4
        self.tlen = list(struct.unpack_from('<%dh' % len(self.types), d, o)); o = align(o + 2*len(self.types))
        assert d[o:o+4] == b'STRC'; o += 4
        n, = struct.unpack_from('<i', d, o); o += 4
        self.structs = []; self.sidx = {}
        for i in range(n):
            t, nf = struct.unpack_from('<hh', d, o); o += 4
            fields = []; off = 0
            for _ in range(nf):
                ft, fn = struct.unpack_from('<hh', d, o); o += 4
                name = self.names[fn]; size = self.fsize(ft, name)
                fields.append((self.types[ft], name, off, size)); off += size
            self.structs.append((self.types[t], fields)); self.sidx[self.types[t]] = i
    def fsize(self, ft, name):
        import re
        base = 8 if (name.startswith('*') or name.startswith('(*')) else self.tlen[ft]
        mult = 1
        for m in re.findall(r'\[(\d+)\]', name): mult *= int(m)
        return base * mult
    def sname(self, b): return self.structs[b['sdna']][0]
    def field(self, sname, fname):
        for t, n, off, size in self.structs[self.sidx[sname]][1]:
            bare = n.lstrip('*').split('[')[0]
            if bare == fname: return t, n, off, size
        raise KeyError((sname, fname))
    def get(self, off, sname, fname):
        t, n, o, size = self.field(sname, fname)
        p = off + o
        if n.startswith('*'): return struct.unpack_from('<Q', self.d, p)[0]
        fmt = {'float': 'f', 'int': 'i', 'short': 'h', 'char': 'b', 'double': 'd', 'uchar': 'B', 'ushort': 'H'}.get(t)
        cnt = size // struct.calcsize(fmt) if fmt else 0
        if t == 'char' and '[' in n: return self.d[p:p+size].split(b'\0')[0].decode('latin1')
        if fmt is None: return p  # nested struct: return its offset
        v = struct.unpack_from('<%d%s' % (cnt, fmt), self.d, p)
        return v if cnt > 1 else v[0]
    def deref(self, ptr): return self.byaddr.get(ptr) if ptr else None
