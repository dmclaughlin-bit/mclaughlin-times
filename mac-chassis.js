/* mac-chassis.js
 * --------------------------------------------------------------------------
 * The widescreen retro-futuristic Macintosh enclosure, built procedurally.
 *
 *   MacChassis.build(opts?) → { pos, nor, uv, idx, parts, anchors, bounds, materials, triangles }
 *
 * Chassis-local units (docs/desk-contract.md): desk y = 0, y up, the front faces +z, the old compact
 * Mac was 1.0 tall. Enclosure x −0.88…0.34, y 0…0.99, z −0.46…0.33.
 *
 * Design: two moulded ivory housings — a deep front bezel housing (softly rounded box) carrying the
 * screen, and a slightly smaller, rounder rear case stepping back from it (the parting line of the
 * vintage industrial language). The glass sits INSET in a deep, softly S-curved ivory bezel funnel,
 * framed by a black mask; the usable glass is an exact 16:9 rectangle (0.96 × 0.54) with a gentle
 * bulge. Ventilation slots run along the top front edge and on both sides; a raised drive trim
 * carries the floppy mouth with a dark interior deep enough to swallow a whole disk; a round
 * POWER button (lower left) and a pill-shaped EJECT button (right of the drive), each a separate
 * part standing in its own dark collar so desk.js can press it (pressMatrix) and pick it (pick
 * boxes); an amber power-indicator dome (part `lamp`, anchor `indicator` = `lamp`); four low feet.
 * No badge, no rainbow, no branding of any kind.
 *
 * Parts (contiguous index ranges, in this order):
 *   shell, bezel, mask, glass, vents, drive, slotInterior, powerRing, power, ejectRing, eject, lamp, feet
 * Buttons: MacChassis.buttons.{power,eject} = { part, ring, center:[x,y,z], axis:[0,0,-1], travel,
 *   pick:{lo,hi} } (chassis-local); MacChassis.pressMatrix(name, amount 0..1, out?) → Float32Array(16)
 *   translation along the button axis (draw that part with macM · pressMatrix).
 * `parts` is an array of { name, first, count } (what desk.js meshVAO() iterates) that ALSO carries
 * each part by name (parts.shell.first …), so both the contract's object form and meshVAO work.
 * first/count are index offsets/counts: gl.drawElements(TRIANGLES, count, UNSIGNED_INT, first * 4).
 *
 * Triangles are counter-clockwise seen from the side their normal points to (outward), so
 * back-face culling is safe. Plain browser script, no dependencies; also runs under node.
 * -------------------------------------------------------------------------- */
(function (root) {
  'use strict';

  // ---- Contract anchors (chassis-local) ---------------------------------
  const SCREEN = { x0: -0.75, x1: 0.21, y0: 0.30, y1: 0.84, z: 0.300 };
  const SLOT = { x: 0.02, y: 0.16, z: 0.318, w: 0.345, h: 0.022 };
  const LAMP = { x: 0.235, y: 0.16, z: 0.318 };      // the power indicator (alias: indicator)
  const ZF = 0.318;                                   // the front face plane
  // Hardware controls on the front face (chassis-local centres on the face plane).
  const POWER = { x: -0.70, y: 0.155, z: ZF, r: 0.021, hl: 0, h: 0.0075, travel: 0.0042 };
  const EJECT = { x: 0.272, y: 0.16, z: ZF, r: 0.0085, hl: 0.011, h: 0.0062, travel: 0.0032 };
  const RING = { gap: 0.0016, w: 0.0045, h: 0.0028 };   // the dark collar round each button
  const button = (B, part, ring) => {
    const R = B.r + RING.gap + RING.w + 0.006;
    return { part, ring, center: [B.x, B.y, B.z + B.h], axis: [0, 0, -1], travel: B.travel,
      pick: { lo: [B.x - B.hl - R, B.y - R, B.z - 0.004], hi: [B.x + B.hl + R, B.y + R, B.z + B.h + 0.012] } };
  };
  const BUTTONS = { power: button(POWER, 'power', 'powerRing'), eject: button(EJECT, 'eject', 'ejectRing') };
  function pressMatrix(name, amount, out) {
    const B = BUTTONS[name], o = out || new Float32Array(16), d = (B ? B.travel : 0) * Math.max(0, Math.min(1, amount || 0));
    o.fill(0); o[0] = o[5] = o[10] = o[15] = 1;
    if (B) { o[12] = B.axis[0] * d; o[13] = B.axis[1] * d; o[14] = B.axis[2] * d; }
    return o;
  }

  const PART_NAMES = ['shell', 'bezel', 'mask', 'glass', 'vents', 'drive', 'slotInterior',
    'powerRing', 'power', 'ejectRing', 'eject', 'lamp', 'feet'];

  /* ---------------------------------------------------------------------
   * Mesh builder. Winding is derived from the vertex normals: every triangle is turned so its
   * geometric normal agrees with its vertices' normals, so "CCW = front" holds by construction.
   * --------------------------------------------------------------------- */
  function Builder() {
    const pos = [], nor = [], uv = [], lists = {};
    for (const n of PART_NAMES) lists[n] = [];
    return {
      vert(p, n, t) {
        const l = Math.hypot(n[0], n[1], n[2]) || 1;
        pos.push(p[0], p[1], p[2]); nor.push(n[0] / l, n[1] / l, n[2] / l);
        uv.push(t ? t[0] : 0, t ? t[1] : 0);
        return pos.length / 3 - 1;
      },
      tri(part, a, b, c) {
        if (a === b || b === c || a === c) return;
        const ex = pos[3 * b] - pos[3 * a], ey = pos[3 * b + 1] - pos[3 * a + 1], ez = pos[3 * b + 2] - pos[3 * a + 2];
        const fx = pos[3 * c] - pos[3 * a], fy = pos[3 * c + 1] - pos[3 * a + 1], fz = pos[3 * c + 2] - pos[3 * a + 2];
        const gx = ey * fz - ez * fy, gy = ez * fx - ex * fz, gz = ex * fy - ey * fx;
        if (Math.hypot(gx, gy, gz) < 1e-14) return;
        const sx = nor[3 * a] + nor[3 * b] + nor[3 * c], sy = nor[3 * a + 1] + nor[3 * b + 1] + nor[3 * c + 1], sz = nor[3 * a + 2] + nor[3 * b + 2] + nor[3 * c + 2];
        if (gx * sx + gy * sy + gz * sz < 0) lists[part].push(a, c, b); else lists[part].push(a, b, c);
      },
      quad(part, a, b, c, d) { this.tri(part, a, b, c); this.tri(part, a, c, d); },
      p(id) { return [pos[3 * id], pos[3 * id + 1], pos[3 * id + 2]]; },
      /** Flat polygon (convex, ordered loop) with one normal; uvFn(p) optional. */
      poly(part, pts, n, uvFn) {
        const ids = pts.map((p) => this.vert(p, n, uvFn ? uvFn(p) : planarUV(p, n)));
        for (let k = 1; k < ids.length - 1; k++) this.tri(part, ids[0], ids[k], ids[k + 1]);
      },
      build() {
        const idx = [], parts = [];
        for (const name of PART_NAMES) {
          const L = lists[name];
          const p = { name, first: idx.length, count: L.length };
          parts.push(p); parts[name] = p;
          for (let i = 0; i < L.length; i++) idx.push(L[i]);
        }
        return { pos: new Float32Array(pos), nor: new Float32Array(nor), uv: new Float32Array(uv), idx: new Uint32Array(idx), parts };
      },
    };
  }

  /** A box-projected uv (metres → uv at 1 unit = 1 uv), good enough for grain/noise lookups. */
  function planarUV(p, n) {
    const ax = Math.abs(n[0]), ay = Math.abs(n[1]), az = Math.abs(n[2]);
    if (az >= ax && az >= ay) return [p[0], p[1]];
    if (ay >= ax) return [p[0], p[2]];
    return [p[2], p[1]];
  }

  // Face frames: axis a (0 x, 1 y, 2 z) and its two in-plane axes (b, c).
  const IN_PLANE = [[1, 2], [0, 2], [0, 1]];
  function xyz(a, aval, b, c) {
    const out = [0, 0, 0], [ib, ic] = IN_PLANE[a];
    out[a] = aval; out[ib] = b; out[ic] = c;
    return out;
  }

  const uniq = (arr) => {
    const s = arr.slice().sort((p, q) => p - q), out = [];
    for (const v of s) if (!out.length || v - out[out.length - 1] > 1e-7) out.push(v);
    return out;
  };

  /* ---------------------------------------------------------------------
   * Rounded box skin. Each face is a grid whose lines include the edge-band breakpoints (spaced so
   * the arc steps are equal in angle), plus any interior breakpoints a face handler asks for. Grid
   * point q on the sharp box maps to  p = c + r·normalize(q − c),  c = clamp(q, inner box), so
   * bands become exact quarter cylinders and the corners exact sphere octants, with analytic
   * normals and no seams between faces.
   *   B: {lo:[x,y,z], hi:[x,y,z]}, r radius, S steps per 45°.
   *   faces['+z'] = { breaks:[[b...],[c...]], cell(b0,b1,c0,c1) → 'hole' | function | undefined }
   *   skip: Set of face keys to omit entirely.
   * --------------------------------------------------------------------- */
  function roundedBox(B, part, r, S, faces, skip) {
    const lo = B.lo, hi = B.hi;
    const inLo = lo.map((v) => v + r), inHi = hi.map((v) => v - r);
    const bandBreaks = (k, extra) => {
      const L = [];
      for (let j = S; j >= 0; j--) L.push(lo[k] + r - r * Math.tan((Math.PI / 4) * (j / S)));
      for (const e of extra || []) if (e > inLo[k] + 1e-6 && e < inHi[k] - 1e-6) L.push(e);
      for (let j = 0; j <= S; j++) L.push(hi[k] - r + r * Math.tan((Math.PI / 4) * (j / S)));
      return uniq(L);
    };
    // Interior breakpoints are pooled per axis across all faces, so faces that meet along a rounded
    // edge carry identical vertex rows there (no T-junction cracks on the curved seams).
    const extra = [[], [], []];
    for (const key in faces || {}) {
      const fb = faces[key].breaks; if (!fb) continue;
      const [ib, ic] = IN_PLANE['xyz'.indexOf(key[1])];
      extra[ib].push(...fb[0]); extra[ic].push(...fb[1]);
    }
    for (let a = 0; a < 3; a++) {
      for (const s of [-1, 1]) {
        const key = (s > 0 ? '+' : '-') + 'xyz'[a];
        if (skip && skip.has(key)) continue;
        const fh = (faces && faces[key]) || {};
        const [ib, ic] = IN_PLANE[a];
        const Bs = bandBreaks(ib, extra[ib]);
        const Cs = bandBreaks(ic, extra[ic]);
        const aval = s > 0 ? hi[a] : lo[a];
        const ids = [];
        for (let j = 0; j < Cs.length; j++) {
          const row = [];
          for (let i = 0; i < Bs.length; i++) {
            const q = xyz(a, aval, Bs[i], Cs[j]);
            const c = q.map((v, k) => Math.min(Math.max(v, inLo[k]), inHi[k]));
            const d = [q[0] - c[0], q[1] - c[1], q[2] - c[2]];
            const l = Math.hypot(d[0], d[1], d[2]);
            const n = d.map((v) => v / l);
            row.push(b.vert([c[0] + r * n[0], c[1] + r * n[1], c[2] + r * n[2]], n, [Bs[i], Cs[j]]));
          }
          ids.push(row);
        }
        const eps = 1e-7;
        for (let j = 0; j < Cs.length - 1; j++) {
          for (let i = 0; i < Bs.length - 1; i++) {
            const flat = Bs[i] >= inLo[ib] - eps && Bs[i + 1] <= inHi[ib] + eps && Cs[j] >= inLo[ic] - eps && Cs[j + 1] <= inHi[ic] + eps;
            const what = flat && fh.cell ? fh.cell(Bs[i], Bs[i + 1], Cs[j], Cs[j + 1]) : undefined;
            if (what === 'hole') continue;
            if (typeof what === 'function') { what(ids[j][i], ids[j][i + 1], ids[j + 1][i + 1], ids[j + 1][i]); continue; }
            b.quad(part, ids[j][i], ids[j][i + 1], ids[j + 1][i + 1], ids[j + 1][i]);
          }
        }
      }
    }
  }

  /** A rectangular recess cut into a flat face: walls facing in + a floor. rect in (b, c). */
  function recess(a, s, aval, rect, depth, part) {
    const floor = aval - s * depth;
    const n = xyz(a, s, 0, 0);
    const [b0, b1, c0, c1] = rect;
    // walls: normals point into the recess (toward its centre)
    const [ib, ic] = IN_PLANE[a];
    const wall = (pA, pB, nIn) => b.poly(part, [xyz(a, aval, ...pA), xyz(a, aval, ...pB), xyz(a, floor, ...pB), xyz(a, floor, ...pA)], nIn);
    const nb = (v) => { const o = [0, 0, 0]; o[ib] = v; return o; };
    const nc = (v) => { const o = [0, 0, 0]; o[ic] = v; return o; };
    wall([b0, c0], [b0, c1], nb(1));
    wall([b1, c0], [b1, c1], nb(-1));
    wall([b0, c0], [b1, c0], nc(1));
    wall([b0, c1], [b1, c1], nc(-1));
    b.poly(part, [xyz(a, floor, b0, c0), xyz(a, floor, b1, c0), xyz(a, floor, b1, c1), xyz(a, floor, b0, c1)], n);
  }

  /** Four flat side quads joining rect A (at zA) to rect B (at zB); faceIn: normals toward the axis. */
  function frustum(A, zA, Bq, zB, part, faceIn) {
    const cx = (A[0] + A[1]) / 2, cy = (A[2] + A[3]) / 2;
    const ca = [[A[0], A[2]], [A[1], A[2]], [A[1], A[3]], [A[0], A[3]]];
    const cb = [[Bq[0], Bq[2]], [Bq[1], Bq[2]], [Bq[1], Bq[3]], [Bq[0], Bq[3]]];
    for (let i = 0; i < 4; i++) {
      const i2 = (i + 1) % 4;
      const P = [[ca[i][0], ca[i][1], zA], [ca[i2][0], ca[i2][1], zA], [cb[i2][0], cb[i2][1], zB], [cb[i][0], cb[i][1], zB]];
      // normal from geometry, then oriented by the side's outward direction
      const u = [P[1][0] - P[0][0], P[1][1] - P[0][1], P[1][2] - P[0][2]];
      const v = [P[3][0] - P[0][0], P[3][1] - P[0][1], P[3][2] - P[0][2]];
      let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const mx = (P[0][0] + P[1][0]) / 2 - cx, my = (P[0][1] + P[1][1]) / 2 - cy;
      const out = n[0] * mx + n[1] * my;
      if ((out < 0) !== !!faceIn) n = n.map((x) => -x);
      b.poly(part, P, n);
    }
  }

  /** Flat ring between two concentric rects at one z (normal +z). */
  function rectRing(O, I, z, part) {
    const co = [[O[0], O[2]], [O[1], O[2]], [O[1], O[3]], [O[0], O[3]]];
    const ci = [[I[0], I[2]], [I[1], I[2]], [I[1], I[3]], [I[0], I[3]]];
    for (let i = 0; i < 4; i++) {
      const i2 = (i + 1) % 4;
      b.poly(part, [[co[i][0], co[i][1], z], [co[i2][0], co[i2][1], z], [ci[i2][0], ci[i2][1], z], [ci[i][0], ci[i][1], z]], [0, 0, 1]);
    }
  }

  const inset = (R, d) => [R[0] + d, R[1] - d, R[2] + d, R[3] - d];

  /** A stadium outline (half straight length hl along x; hl 0 = circle) swept through a profile of
   *  { d (radius), z, h, v } (h outward, v along +z normal parts); closeTop fans the last ring flat. */
  function stadiumSweep(part, cx, cy, hl, profile, closeTop) {
    const N = 14, ol = [];
    for (const [sx, a0] of [[1, -Math.PI / 2], [-1, Math.PI / 2]]) {
      for (let i = 0; i <= N; i++) {
        const a = a0 + (Math.PI * i) / N;
        if (hl === 0 && i === N) continue;          // a circle: no duplicate seam point
        ol.push({ c: [cx + sx * hl, cy], n: [Math.cos(a), Math.sin(a)] });
      }
    }
    const rings = profile.map((p) => ol.map((o) => b.vert([o.c[0] + p.d * o.n[0], o.c[1] + p.d * o.n[1], p.z], [p.h * o.n[0], p.h * o.n[1], p.v], [p.d * o.n[0], p.d * o.n[1]])));
    for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < ol.length; i++) {
      const i2 = (i + 1) % ol.length;
      b.quad(part, rings[j][i], rings[j][i2], rings[j + 1][i2], rings[j + 1][i]);
    }
    if (closeTop) {
      const last = profile[profile.length - 1];
      const top = ol.map((o) => b.vert([o.c[0] + last.d * o.n[0], o.c[1] + last.d * o.n[1], last.z], [0, 0, 1], [0.5 + 0.5 * o.n[0], 0.5 + 0.5 * o.n[1]]));
      const c = b.vert([cx, cy, last.z + (last.v > 0.99 ? 0.0004 : 0)], [0, 0, 1], [0.5, 0.5]);
      for (let i = 0; i < ol.length; i++) b.tri(part, c, top[i], top[(i + 1) % ol.length]);
    }
  }

  let b = null;   // the builder in use during build()

  /* ---------------------------------------------------------------------
   * build()
   * --------------------------------------------------------------------- */
  function build(opts) {
    const o = Object.assign({ segments: 5, glassBulge: 0.004, slotDepth: 0.40, glassCols: 32, glassRows: 18 }, opts || {});
    const S = Math.max(2, Math.round(o.segments));
    b = Builder();

    // ---- Layout -----------------------------------------------------------
    const FRONT = { lo: [-0.88, 0.02, 0.10], hi: [0.34, 0.99, ZF] };     // front bezel housing
    const REAR = { lo: [-0.85, 0.02, -0.46], hi: [0.31, 0.955, 0.13] };  // rear case, stepped in
    const rF = 0.04, rR = 0.075;

    const G = SCREEN;
    const mO = 0.05, rho = 0.06;                                        // shell opening: margin, corner radius
    const RO = { x0: G.x0 - mO, x1: G.x1 + mO, y0: G.y0 - mO, y1: G.y1 + mO };
    const dEnd = 0.028, zEnd = G.z - 0.0015;                            // bezel funnel: inset and depth reached
    const zGlassEdge = G.z - 0.0002;

    // Drive: raised trim around the mouth; the opening is exactly SLOT at z = ZF.
    const SO = [SLOT.x - SLOT.w / 2, SLOT.x + SLOT.w / 2, SLOT.y - SLOT.h / 2, SLOT.y + SLOT.h / 2];
    const TRIM = [SO[0] - 0.03, SO[1] + 0.025, SLOT.y - 0.032, SLOT.y + 0.032];
    const trimH = 0.006, zTrim = ZF + trimH;
    const FUN = [SO[0] - 0.006, SO[1] + 0.006, SO[2] - 0.006, SO[3] + 0.006];

    // ---- Shell: front housing with the screen opening and drive trim hole ------------
    const xBreaks = [RO.x0, RO.x0 + rho, RO.x1 - rho, RO.x1, SO[0], SO[1]];
    const yBreaks = [RO.y0, RO.y0 + rho, RO.y1 - rho, RO.y1, SO[2], SO[3]];
    // Top face vents (+y of the front housing): a row of slots near the front edge.
    const ventN = 40, vx0 = -0.725, vx1 = 0.185, vw = 0.0095, vz0 = 0.19, vz1 = 0.262, vDepth = 0.014;
    const topSlots = [];
    for (let i = 0; i < ventN; i++) {
      const cx = vx0 + (vx1 - vx0) * (i / (ventN - 1));
      topSlots.push([cx - vw / 2, cx + vw / 2, vz0, vz1]);
    }
    // Side vents (±x): horizontal slots high and forward.
    const sideN = 7, sy0 = 0.58, sy1 = 0.80, sh = 0.0095, sz0 = 0.19, sz1 = 0.262, sDepth = 0.012;
    const sideSlots = [];
    for (let i = 0; i < sideN; i++) {
      const cy = sy0 + (sy1 - sy0) * (i / (sideN - 1));
      sideSlots.push([cy - sh / 2, cy + sh / 2, sz0, sz1]);
    }
    // Every grid line the front face will carry (its own plus those pooled from the top and sides).
    const xAll = xBreaks.concat(topSlots.flatMap((q) => [q[0], q[1]]));
    const yAll = yBreaks.concat(sideSlots.flatMap((q) => [q[0], q[1]]));
    const inR = (v, l, h) => v > l + 1e-7 && v < h - 1e-7;

    // The opening outline (CCW seen from +z), with straight runs split at the face's breakpoints so
    // the face, the funnel rings and the mask all share vertices (no T-junctions on the seams).
    const A = 10;   // steps per corner arc
    const corners = [
      { cx: RO.x0 + rho, cy: RO.y0 + rho, a0: Math.PI, K: [RO.x0, RO.y0], G: [G.x0, G.y0] },
      { cx: RO.x1 - rho, cy: RO.y0 + rho, a0: 1.5 * Math.PI, K: [RO.x1, RO.y0], G: [G.x1, G.y0] },
      { cx: RO.x1 - rho, cy: RO.y1 - rho, a0: 0, K: [RO.x1, RO.y1], G: [G.x1, G.y1] },
      { cx: RO.x0 + rho, cy: RO.y1 - rho, a0: 0.5 * Math.PI, K: [RO.x0, RO.y1], G: [G.x0, G.y1] },
    ];
    // outline entries: { cx, cy, dir:[dx,dy] (outward), rad (distance at d = 0), corner idx | -1, edge }
    const outline = [];
    const edgeRuns = [];   // per edge: list of outline indices along it (incl. arc ends)
    for (let k = 0; k < 4; k++) {
      const C = corners[k];
      const run0 = outline.length;
      for (let s = 0; s <= A; s++) {
        const ang = C.a0 + (Math.PI / 2) * (s / A);
        outline.push({ cx: C.cx, cy: C.cy, dir: [Math.cos(ang), Math.sin(ang)], corner: k });
      }
      C.arc = [run0, outline.length - 1];
      // straight run to the next corner, with inserted breakpoints
      const N2 = corners[(k + 1) % 4];
      const ex = outline[outline.length - 1];
      const dir = ex.dir;                        // outward normal of the straight edge
      const p0 = [C.cx + rho * dir[0], C.cy + rho * dir[1]];
      const p1 = [N2.cx + rho * dir[0], N2.cy + rho * dir[1]];
      const along = Math.abs(p1[0] - p0[0]) > Math.abs(p1[1] - p0[1]) ? 0 : 1;
      const brk = uniq(along === 0 ? xAll : yAll).filter((v) => inR(v, Math.min(p0[along], p1[along]), Math.max(p0[along], p1[along])));
      brk.sort((p, q) => (p1[along] > p0[along] ? p - q : q - p));
      const run = [outline.length - 1];
      for (const v of brk) {
        // a point on the straight edge, expressed as "centre + rho·dir" so insets work the same way
        const cx = along === 0 ? v : p0[0] - rho * dir[0];
        const cy = along === 1 ? v : p0[1] - rho * dir[1];
        outline.push({ cx, cy, dir, corner: -1 });
        run.push(outline.length - 1);
      }
      edgeRuns.push({ run, along, next: k });
    }
    // close the edge runs with the next corner's first arc point
    for (let k = 0; k < 4; k++) edgeRuns[k].run.push(corners[(k + 1) % 4].arc[0]);
    const atInset = (e, d) => [e.cx + (rho - d) * e.dir[0], e.cy + (rho - d) * e.dir[1]];

    // Front face handler: hole inside the opening except four fillet fans; hole for the drive trim.
    const frontFace = {
      breaks: [xBreaks, yBreaks],
      cell(x0, x1, y0, y1) {
        if (x0 >= SO[0] - 1e-7 && x1 <= SO[1] + 1e-7 && y0 >= SO[2] - 1e-7 && y1 <= SO[3] + 1e-7) return 'hole';
        if (x0 >= RO.x0 - 1e-7 && x1 <= RO.x1 + 1e-7 && y0 >= RO.y0 - 1e-7 && y1 <= RO.y1 + 1e-7) {
          for (let k = 0; k < 4; k++) {
            const C = corners[k];
            const cx0 = Math.min(C.K[0], C.cx), cx1 = Math.max(C.K[0], C.cx), cy0 = Math.min(C.K[1], C.cy), cy1 = Math.max(C.K[1], C.cy);
            if (Math.abs(x0 - cx0) < 1e-7 && Math.abs(x1 - cx1) < 1e-7 && Math.abs(y0 - cy0) < 1e-7 && Math.abs(y1 - cy1) < 1e-7) {
              return (i00, i10, i11, i01) => {
                // the grid corner nearest K is the fan apex
                const cand = [i00, i10, i11, i01];
                const posOf = (id) => b.p(id);
                let apex = cand[0], best = Infinity;
                for (const id of cand) { const p = posOf(id); const dd = Math.hypot(p[0] - C.K[0], p[1] - C.K[1]); if (dd < best) { best = dd; apex = id; } }
                const arcIds = frontArc[k];
                for (let s = 0; s < arcIds.length - 1; s++) b.tri('shell', apex, arcIds[s], arcIds[s + 1]);
              };
            }
          }
          for (const C of corners) {   // a grid line split a fillet cell: the layout must avoid that
            const cx0 = Math.min(C.K[0], C.cx), cx1 = Math.max(C.K[0], C.cx), cy0 = Math.min(C.K[1], C.cy), cy1 = Math.max(C.K[1], C.cy);
            if (x0 >= cx0 - 1e-7 && x1 <= cx1 + 1e-7 && y0 >= cy0 - 1e-7 && y1 <= cy1 + 1e-7) throw new Error('MacChassis: a breakpoint splits a screen-opening fillet cell');
          }
          return 'hole';
        }
        return undefined;
      },
    };
    // Funnel ring 0 (d = 0) vertices are created first so the front-face fans can use them.
    const PROF = 9;
    const profile = [];
    for (let i = 0; i <= PROF; i++) {
      const t = i / PROF;
      const sm = t * t * (3 - 2 * t), dsm = 6 * t * (1 - t);
      profile.push({ d: dEnd * t, z: ZF - (ZF - zEnd) * sm, dd: dEnd, dz: -(ZF - zEnd) * dsm });
    }
    const rings = profile.map((pr) => outline.map((e) => {
      const p = atInset(e, pr.d);
      // normal: inward component −dz, z component dd (see notes) → (dir·dz, dd)
      const n = [e.dir[0] * pr.dz, e.dir[1] * pr.dz, pr.dd];
      return b.vert([p[0], p[1], pr.z], n, [pr.d / dEnd, 0]);
    }));
    // separate flat-normal copies of ring 0 for the front-face fans (same positions)
    const frontArc = corners.map((C) => {
      const ids = [];
      for (let i = C.arc[0]; i <= C.arc[1]; i++) { const p = atInset(outline[i], 0); ids.push(b.vert([p[0], p[1], ZF], [0, 0, 1], [p[0], p[1]])); }
      return ids;
    });
    const slotFace = (slots) => ({
      breaks: [slots.flatMap((s) => [s[0], s[1]]), uniq(slots.flatMap((s) => [s[2], s[3]]))],
      cell(b0, b1, c0, c1) {
        for (const s of slots) if (b0 >= s[0] - 1e-7 && b1 <= s[1] + 1e-7 && c0 >= s[2] - 1e-7 && c1 <= s[3] + 1e-7) return 'hole';
        return undefined;
      },
    });

    roundedBox(FRONT, 'shell', rF, S, { '+z': frontFace, '+y': slotFace(topSlots), '-x': slotFace(sideSlots), '+x': slotFace(sideSlots) });
    for (const s of topSlots) recess(1, 1, FRONT.hi[1], s, vDepth, 'vents');
    for (const s of sideSlots) { recess(0, -1, FRONT.lo[0], s, sDepth, 'vents'); recess(0, 1, FRONT.hi[0], s, sDepth, 'vents'); }

    // Rear case: rounder, inset, its front hidden inside the front housing.
    roundedBox(REAR, 'shell', rR, S, {}, new Set(['+z']));

    // ---- Bezel funnel (ivory) -----------------------------------------------------
    for (let j = 0; j < rings.length - 1; j++) {
      for (let i = 0; i < outline.length; i++) {
        const i2 = (i + 1) % outline.length;
        b.quad('bezel', rings[j][i], rings[j][i2], rings[j + 1][i2], rings[j + 1][i]);
      }
    }

    // ---- Glass: exact 16:9 usable area, gently bulged; uv 0..1 (u right, v up) -------------
    const colsX = uniq([...Array(o.glassCols + 1)].map((_, i) => G.x0 + (G.x1 - G.x0) * (i / o.glassCols))
      .filter((v) => v >= G.x0 - 1e-7 && v <= G.x1 + 1e-7));
    const rowsY = uniq([...Array(o.glassRows + 1)].map((_, j) => G.y0 + (G.y1 - G.y0) * (j / o.glassRows))
      .filter((v) => v >= G.y0 - 1e-7 && v <= G.y1 + 1e-7));
    const bulge = o.glassBulge;
    const gz = (u, v) => { const su = 2 * u - 1, sv = 2 * v - 1; return G.z + bulge * (1 - su * su) * (1 - sv * sv); };
    const gIds = rowsY.map((y) => colsX.map((x) => {
      const u = (x - G.x0) / (G.x1 - G.x0), v = (y - G.y0) / (G.y1 - G.y0);
      const su = 2 * u - 1, sv = 2 * v - 1;
      const dzdx = bulge * (-2 * su) * (2 / (G.x1 - G.x0)) * (1 - sv * sv);
      const dzdy = bulge * (-2 * sv) * (2 / (G.y1 - G.y0)) * (1 - su * su);
      const z = gz(u, v) - (Math.abs(su) > 0.9999 || Math.abs(sv) > 0.9999 ? 0.0002 : 0);   // rim tucks to zGlassEdge
      return b.vert([x, y, z], [-dzdx, -dzdy, 1], [u, v]);
    }));
    for (let j = 0; j < rowsY.length - 1; j++) for (let i = 0; i < colsX.length - 1; i++) {
      b.quad('glass', gIds[j][i], gIds[j][i + 1], gIds[j + 1][i + 1], gIds[j + 1][i]);
    }

    // ---- Mask: black ring from the funnel's inner edge to the glass rim ----------------
    // Its own vertices (flat-ish normals) at the funnel's last ring and at the glass boundary.
    const maskOuter = outline.map((e) => { const p = atInset(e, dEnd); return b.vert([p[0], p[1], zEnd], [0, 0, 1], [p[0], p[1]]); });
    const glassEdgeVert = new Map();
    const gEdge = (x, y) => {
      const k = x.toFixed(6) + ',' + y.toFixed(6);
      if (!glassEdgeVert.has(k)) glassEdgeVert.set(k, b.vert([x, y, zGlassEdge], [0, 0, 1], [x, y]));
      return glassEdgeVert.get(k);
    };
    for (let k = 0; k < 4; k++) {
      const C = corners[k];
      const apex = gEdge(C.G[0], C.G[1]);
      for (let i = C.arc[0]; i < C.arc[1]; i++) b.tri('mask', apex, maskOuter[i], maskOuter[i + 1]);
      // straight run k: from this corner's arc end to the next corner's arc start
      const R = edgeRuns[k];
      const Nc = corners[(k + 1) % 4];
      const aIds = R.run.map((id) => maskOuter[id]);
      const aKey = R.run.map((id) => (R.along === 0 ? outline[id].cx : outline[id].cy));
      const fixed = R.along === 0 ? (k === 0 ? G.y0 : G.y1) : (k === 1 ? G.x1 : G.x0);
      const from = R.along === 0 ? C.G[0] : C.G[1], to = R.along === 0 ? Nc.G[0] : Nc.G[1];
      const list = (R.along === 0 ? colsX : rowsY).filter((v) => v >= Math.min(from, to) - 1e-7 && v <= Math.max(from, to) + 1e-7);
      if (to < from) list.reverse();
      const bIds = list.map((v) => (R.along === 0 ? gEdge(v, fixed) : gEdge(fixed, v)));
      const sgn = to > from ? 1 : -1;
      let i = 0, j = 0;
      while (i < aIds.length - 1 || j < bIds.length - 1) {
        if (i === aIds.length - 1) { b.tri('mask', aIds[i], bIds[j], bIds[j + 1]); j++; }
        else if (j === bIds.length - 1) { b.tri('mask', aIds[i], aIds[i + 1], bIds[j]); i++; }
        else if (sgn * aKey[i + 1] <= sgn * list[j + 1]) { b.tri('mask', aIds[i], aIds[i + 1], bIds[j]); i++; }
        else { b.tri('mask', aIds[i], bIds[j], bIds[j + 1]); j++; }
      }
    }

    // ---- Drive: raised trim, funnel mouth, deep dark interior ----------------------------
    const TRIM_TOP = inset(TRIM, 0.004);
    // The trim sits on the front face (which is cut only for the mouth); under the top ring, the
    // face hides behind it. Short collar from the mouth up to the face plane is the funnel below.
    frustum(TRIM, ZF, TRIM, ZF + 0.002, 'drive', false);
    frustum(TRIM, ZF + 0.002, TRIM_TOP, zTrim, 'drive', false);
    rectRing(TRIM_TOP, FUN, zTrim, 'drive');
    frustum(FUN, zTrim, SO, ZF, 'drive', true);
    const zBack = ZF - o.slotDepth;
    frustum(SO, ZF, SO, zBack, 'slotInterior', true);
    b.poly('slotInterior', [[SO[0], SO[2], zBack], [SO[1], SO[2], zBack], [SO[1], SO[3], zBack], [SO[0], SO[3], zBack]], [0, 0, 1]);

    // ---- Buttons: dark collars on the face, ivory caps inside (separate parts, pressable) ----
    for (const [B, cap, ring] of [[POWER, 'power', 'powerRing'], [EJECT, 'eject', 'ejectRing']]) {
      const r0 = B.r + RING.gap, r1 = r0 + RING.w, e = 0.0012;
      // collar: outer wall, rounded top, inner wall down to the face
      stadiumSweep(ring, B.x, B.y, B.hl, [
        { d: r1, z: ZF, h: 1, v: 0 }, { d: r1, z: ZF + RING.h - e, h: 1, v: 0 },
        { d: r1 - e, z: ZF + RING.h, h: 0.2, v: 1 }, { d: r0 + e, z: ZF + RING.h, h: -0.2, v: 1 },
        { d: r0, z: ZF + RING.h - e, h: -1, v: 0 }, { d: r0, z: ZF - 0.002, h: -1, v: 0 },
      ], false);
      // well floor behind the cap (dark), so a pressed cap never shows a gap
      stadiumSweep(ring, B.x, B.y, B.hl, [{ d: r0, z: ZF - 0.002, h: 0, v: 1 }], true);
      // cap: straight side, a soft rounded crown, very slightly domed top
      const bev = Math.min(0.0028, B.r * 0.3), prof = [];
      prof.push({ d: B.r, z: ZF - 0.0035, h: 1, v: 0 });
      for (let i = 0; i <= 4; i++) {
        const a = (Math.PI / 2) * (i / 4);
        prof.push({ d: B.r - bev + bev * Math.cos(a), z: ZF + B.h - bev + bev * Math.sin(a), h: Math.cos(a), v: Math.sin(a) });
      }
      stadiumSweep(cap, B.x, B.y, B.hl, prof, true);
    }

    // ---- Lamp: a small amber dome (spherical cap) -------------------------------------
    {
      const a = 0.0048, h = 0.003, R = (a * a + h * h) / (2 * h), cz = LAMP.z + h - R;
      const th0 = Math.asin(a / R), rings2 = 6, segs = 20;
      const L = [];
      for (let i = 0; i <= rings2; i++) {
        const th = th0 * (1 - i / rings2), row = [];
        for (let s = 0; s < (i === rings2 ? 1 : segs); s++) {
          const ph = (2 * Math.PI * s) / segs;
          const n = [Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph), Math.cos(th)];
          row.push(b.vert([LAMP.x + R * n[0], LAMP.y + R * n[1], cz + R * n[2]], n, [0.5 + 0.5 * n[0] / Math.sin(th0), 0.5 + 0.5 * n[1] / Math.sin(th0)]));
        }
        L.push(row);
      }
      for (let i = 0; i < rings2; i++) for (let s = 0; s < segs; s++) {
        const s2 = (s + 1) % segs;
        if (i === rings2 - 1) b.tri('lamp', L[i][s], L[i][s2], L[i + 1][0]);
        else b.quad('lamp', L[i][s], L[i][s2], L[i + 1][s2], L[i + 1][s]);
      }
    }

    // ---- Feet: four low rounded pads under the housings -------------------------------
    for (const [fx, fz] of [[-0.78, 0.235], [0.24, 0.235], [-0.76, -0.36], [0.22, -0.36]]) {
      roundedBox({ lo: [fx - 0.05, 0, fz - 0.035], hi: [fx + 0.05, 0.026, fz + 0.035] }, 'feet', 0.008, 2, {}, new Set(['+y']));
    }

    // ---- Pack ---------------------------------------------------------------------
    const mesh = b.build();
    b = null;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < mesh.pos.length; i += 3) for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], mesh.pos[i + k]); hi[k] = Math.max(hi[k], mesh.pos[i + k]);
    }
    mesh.bounds = [lo, hi];
    mesh.triangles = mesh.idx.length / 3;
    mesh.anchors = {
      screen: Object.assign({}, SCREEN),
      slot: Object.assign({}, SLOT, { depth: o.slotDepth }),
      lamp: Object.assign({}, LAMP),
      indicator: Object.assign({}, LAMP),
      power: { x: POWER.x, y: POWER.y, z: POWER.z + POWER.h, r: POWER.r },
      eject: { x: EJECT.x, y: EJECT.y, z: EJECT.z + EJECT.h, r: EJECT.r, hl: EJECT.hl },
    };
    mesh.buttons = BUTTONS;
    mesh.pick = { power: BUTTONS.power.pick, eject: BUTTONS.eject.pick, body: { lo: lo.slice(), hi: hi.slice() } };
    mesh.materials = MATERIALS;
    return mesh;
  }

  /* ---------------------------------------------------------------------
   * Material suggestions per part. color = linear RGB for desk.js uColor; rough/spec/metal map to
   * uRough/uSpec/uMetal; mode = suggested FS_MODEL mode (0 lit, 1 screen).
   * --------------------------------------------------------------------- */
  const MATERIALS = {
    shell: { color: [0.624, 0.552, 0.392], rough: 0.42, spec: 0.05, metal: 0, mode: 0, note: 'warm ivory ABS; same colour as the keyboard (peripherals material 0)' },
    bezel: { color: [0.60, 0.53, 0.375], rough: 0.36, spec: 0.05, metal: 0, mode: 0, note: 'same moulding as the shell, a touch glossier' },
    mask: { color: [0.012, 0.012, 0.013], rough: 0.25, spec: 0.04, metal: 0, mode: 0, note: 'black screen surround behind the glass' },
    glass: { color: [0.02, 0.022, 0.024], rough: 0.08, spec: 0.04, metal: 0, mode: 1, note: 'mode 1 (screen) with uPower 0 = dark glass while off; uv 0..1 over the usable 16:9 area' },
    vents: { color: [0.035, 0.031, 0.025], rough: 0.8, spec: 0.02, metal: 0, mode: 0, note: 'slot walls and floors, in shadow' },
    drive: { color: [0.58, 0.515, 0.365], rough: 0.4, spec: 0.05, metal: 0, mode: 0, note: 'raised drive trim, ivory' },
    slotInterior: { color: [0.012, 0.012, 0.012], rough: 0.7, spec: 0.02, metal: 0, mode: 0, note: 'near-black: the mouth reads as depth' },
    powerRing: { color: [0.05, 0.047, 0.042], rough: 0.55, spec: 0.04, metal: 0, mode: 0, note: 'dark collar and well round the power button' },
    power: { color: [0.60, 0.53, 0.375], rough: 0.38, spec: 0.06, metal: 0, mode: 0, note: 'ivory power button cap; draw with macM · pressMatrix("power", p)' },
    ejectRing: { color: [0.05, 0.047, 0.042], rough: 0.55, spec: 0.04, metal: 0, mode: 0, note: 'dark collar round the eject button' },
    eject: { color: [0.36, 0.35, 0.33], rough: 0.4, spec: 0.06, metal: 0, mode: 0, note: 'warm grey eject button (matches the keyboard modifiers); draw with macM · pressMatrix("eject", p)' },
    lamp: { color: [1.0, 0.45, 0.05], rough: 0.15, spec: 0.08, metal: 0, mode: 0, emitOn: [2.6, 1.15, 0.22], note: 'amber power indicator; off: color × 0.15, emit 0; on: emit = emitOn × indicator(s) (DeskMotion.powerLine(s).indicator)' },
    feet: { color: [0.32, 0.28, 0.2], rough: 0.8, spec: 0.02, metal: 0, mode: 0, note: 'darker ivory pads, mostly hidden' },
  };

  root.MacChassis = { build, pressMatrix, buttons: BUTTONS,
    anchors: { screen: SCREEN, slot: SLOT, lamp: LAMP, indicator: LAMP, power: { x: POWER.x, y: POWER.y, z: POWER.z + POWER.h, r: POWER.r }, eject: { x: EJECT.x, y: EJECT.y, z: EJECT.z + EJECT.h, r: EJECT.r, hl: EJECT.hl } },
    materials: MATERIALS };
})(typeof window !== 'undefined' ? window : globalThis);
