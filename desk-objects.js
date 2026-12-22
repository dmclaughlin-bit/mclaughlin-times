/* desk-objects.js
 * --------------------------------------------------------------------------
 * Procedural desk props for the hand-written WebGL2 desk scene (stream.js):
 *
 *   DeskObjects.floppy(opts)   3.5" floppy disk mesh (shell, shutter, hub, label, details)
 *   DeskObjects.holder(opts)   acrylic desk file for ~12 upright disks, plus slot transforms
 *   DeskObjects.slotMatrix(..) helper: flat-floppy -> holder-slot 4x4 matrix
 *   DeskObjects.LabelAtlas     canvas atlas of handwritten tape labels (one GL texture)
 *   DeskObjects.materials      suggested material parameters for the integrator
 *
 * Plain browser script: no modules, no libraries, no build step, no network.
 *
 * Shared conventions
 *   - Right-handed, Y up, desk plane y = 0, the Mac faces +Z, units = model
 *     units (the Mac is 1.0 tall).
 *   - Every builder returns the same indexed-mesh record:
 *       { pos: Float32Array(xyz), nor: Float32Array(xyz), uv: Float32Array(uv),
 *         idx: Uint32Array, parts: [{ name, first, count }], bounds, ... }
 *     `parts` slice `idx` (first/count are index offsets/counts, ready for
 *     gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, first * 4)).
 *   - Triangles are counter-clockwise when seen from the side their normal
 *     points to (outward-facing), so gl.cullFace(gl.BACK) is safe.
 *   - Hard edges get split vertices with flat normals; bevels and round
 *     surfaces share vertices with analytic (smooth) normals.
 * -------------------------------------------------------------------------- */
(function (root) {
  'use strict';

  /* ======================================================================
   * Mesh builder
   * ====================================================================== */

  /**
   * Accumulates vertices and per-part triangle lists, then packs them into
   * typed arrays with parts laid out contiguously in declaration order.
   *
   * Winding is derived, not hand-maintained: every triangle is oriented so
   * its geometric normal agrees with the (averaged) normals of its vertices.
   * That makes "CCW = front" correct by construction as long as the vertex
   * normals are correct, which is far easier to reason about (and to test)
   * than the winding of hundreds of hand-written quads.
   */
  class MeshBuilder {
    constructor(partNames) {
      this.partNames = partNames.slice();
      this.pos = [];
      this.nor = [];
      this.uv = [];
      this.lists = Object.create(null);
      for (const n of partNames) this.lists[n] = [];
    }

    /** Adds one vertex. `n` is normalised here. Returns its index. */
    vert(p, n, uv) {
      const i = this.pos.length / 3;
      const len = Math.hypot(n[0], n[1], n[2]) || 1;
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(n[0] / len, n[1] / len, n[2] / len);
      this.uv.push(uv ? uv[0] : 0, uv ? uv[1] : 0);
      return i;
    }

    /** Adds a triangle to `part`, flipping it if needed (see class doc). */
    tri(part, a, b, c) {
      const P = this.pos, N = this.nor;
      const e1x = P[3 * b] - P[3 * a], e1y = P[3 * b + 1] - P[3 * a + 1], e1z = P[3 * b + 2] - P[3 * a + 2];
      const e2x = P[3 * c] - P[3 * a], e2y = P[3 * c + 1] - P[3 * a + 1], e2z = P[3 * c + 2] - P[3 * a + 2];
      const gx = e1y * e2z - e1z * e2y;
      const gy = e1z * e2x - e1x * e2z;
      const gz = e1x * e2y - e1y * e2x;
      if (Math.hypot(gx, gy, gz) < 1e-16) return; // degenerate: drop
      const sx = N[3 * a] + N[3 * b] + N[3 * c];
      const sy = N[3 * a + 1] + N[3 * b + 1] + N[3 * c + 1];
      const sz = N[3 * a + 2] + N[3 * b + 2] + N[3 * c + 2];
      if (gx * sx + gy * sy + gz * sz < 0) this.lists[part].push(a, c, b);
      else this.lists[part].push(a, b, c);
    }

    /** Quad given as a loop a-b-c-d (either direction). */
    quad(part, a, b, c, d) {
      this.tri(part, a, b, c);
      this.tri(part, a, c, d);
    }

    /** Flat convex polygon (loop of 3D points) with a single normal. */
    poly(part, pts, n, uvFn) {
      const ids = pts.map((p) => this.vert(p, n, uvFn ? uvFn(p) : null));
      for (let k = 1; k < ids.length - 1; k++) this.tri(part, ids[0], ids[k], ids[k + 1]);
    }

    build() {
      const idx = [];
      const parts = [];
      for (const name of this.partNames) {
        const list = this.lists[name];
        parts.push({ name, first: idx.length, count: list.length });
        for (let i = 0; i < list.length; i++) idx.push(list[i]);
      }
      const pos = new Float32Array(this.pos);
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < pos.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          if (pos[i + k] < min[k]) min[k] = pos[i + k];
          if (pos[i + k] > max[k]) max[k] = pos[i + k];
        }
      }
      return {
        pos,
        nor: new Float32Array(this.nor),
        uv: new Float32Array(this.uv),
        idx: new Uint32Array(idx),
        parts,
        bounds: { min, max },
        triangles: idx.length / 3,
      };
    }
  }

  /* ======================================================================
   * 2D plan-view helpers. Points are [x, z].
   * ====================================================================== */

  const EPS2 = 1e-12;

  function polyArea(poly) {
    let a = 0;
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      a += p[0] * q[1] - q[0] * p[1];
    }
    return a * 0.5;
  }

  function dedupe(poly) {
    const out = [];
    for (const p of poly) {
      const last = out[out.length - 1];
      if (!last || (p[0] - last[0]) ** 2 + (p[1] - last[1]) ** 2 > EPS2) out.push(p);
    }
    while (out.length > 1) {
      const f = out[0], l = out[out.length - 1];
      if ((f[0] - l[0]) ** 2 + (f[1] - l[1]) ** 2 > EPS2) break;
      out.pop();
    }
    return out;
  }

  /** Sutherland–Hodgman clip of a convex polygon against an axis-aligned line. */
  function clipAxis(poly, axis, value, keepLess) {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const A = poly[i], B = poly[(i + 1) % poly.length];
      const da = keepLess ? value - A[axis] : A[axis] - value;
      const db = keepLess ? value - B[axis] : B[axis] - value;
      if (da >= 0) out.push(A);
      if ((da >= 0) !== (db >= 0)) {
        const t = da / (da - db);
        out.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]);
      }
    }
    return dedupe(out);
  }

  function usable(p) {
    return p.length >= 3 && Math.abs(polyArea(p)) > 1e-12;
  }

  /** Convex polygon minus an axis-aligned rect -> up to 4 convex pieces. */
  function subtractRect(poly, r) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of poly) {
      minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
      minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]);
    }
    if (maxX <= r.x0 || minX >= r.x1 || maxZ <= r.z0 || minZ >= r.z1) return [poly];
    const pieces = [];
    pieces.push(clipAxis(poly, 1, r.z0, true));                 // in front (z < z0)
    pieces.push(clipAxis(poly, 1, r.z1, false));                // behind   (z > z1)
    const band = clipAxis(clipAxis(poly, 1, r.z0, false), 1, r.z1, true);
    if (band.length >= 3) {
      pieces.push(clipAxis(band, 0, r.x0, true));               // left
      pieces.push(clipAxis(band, 0, r.x1, false));              // right
    }
    return pieces.filter(usable);
  }

  /** Convex polygon minus several disjoint rects -> list of convex pieces. */
  function subtractRects(poly, rects) {
    let pieces = [poly];
    for (const r of rects) pieces = pieces.flatMap((p) => subtractRect(p, r));
    return pieces;
  }

  /**
   * Rounds every corner of a convex polygon with radius `r`.
   * Returns [{ p:[x,z], n:[nx,nz] }] around the loop, where n is the exact
   * outward normal of the rounded outline (constant along straight runs).
   * Offsetting by d along -n (d <= r) gives the exact inset outline.
   */
  function roundedOutline(corners, r, segs) {
    const cx = corners.reduce((s, p) => s + p[0], 0) / corners.length;
    const cz = corners.reduce((s, p) => s + p[1], 0) / corners.length;
    const edgeNormal = (P, Q) => {
      let nx = Q[1] - P[1], nz = -(Q[0] - P[0]);
      const l = Math.hypot(nx, nz);
      nx /= l; nz /= l;
      // Point away from the centroid (the polygon is convex).
      if (nx * ((P[0] + Q[0]) / 2 - cx) + nz * ((P[1] + Q[1]) / 2 - cz) < 0) { nx = -nx; nz = -nz; }
      return [nx, nz];
    };
    const out = [];
    const n = corners.length;
    for (let i = 0; i < n; i++) {
      const prev = corners[(i + n - 1) % n], P = corners[i], next = corners[(i + 1) % n];
      const na = edgeNormal(prev, P), nb = edgeNormal(P, next);
      // Fillet centre C: distance r inside both edges -> dot(C-P, na) = dot(C-P, nb) = -r.
      const det = na[0] * nb[1] - na[1] * nb[0];
      const vx = (r * (na[1] - nb[1])) / det;
      const vz = (r * (nb[0] - na[0])) / det;
      const C = [P[0] + vx, P[1] + vz];
      const a0 = Math.atan2(na[1], na[0]);
      let da = Math.atan2(nb[1], nb[0]) - a0;
      while (da > Math.PI) da -= 2 * Math.PI;
      while (da <= -Math.PI) da += 2 * Math.PI;
      for (let s = 0; s <= segs; s++) {
        const a = a0 + (da * s) / segs;
        const nx = Math.cos(a), nz = Math.sin(a);
        out.push({ p: [C[0] + r * nx, C[1] + r * nz], n: [nx, nz] });
      }
    }
    return out;
  }

  /* ======================================================================
   * 3D emit helpers shared by the builders
   * ====================================================================== */

  /** Horizontal cap (convex pieces in plan) at height y facing +Y (up) or -Y. */
  function emitCap(b, part, pieces, y, up, uvFn) {
    const n = [0, up ? 1 : -1, 0];
    for (const piece of pieces) {
      b.poly(part, piece.map((q) => [q[0], y, q[1]]), n, uvFn);
    }
  }

  /**
   * Four vertical walls around an axis-aligned plan rect between heights yA
   * and yB, normals facing INTO the rect (i.e. the inside of a hole/recess).
   */
  function emitRectWalls(b, part, r, yA, yB) {
    const walls = [
      { n: [1, 0, 0], a: [r.x0, r.z0], c: [r.x0, r.z1] },
      { n: [-1, 0, 0], a: [r.x1, r.z0], c: [r.x1, r.z1] },
      { n: [0, 0, 1], a: [r.x0, r.z0], c: [r.x1, r.z0] },
      { n: [0, 0, -1], a: [r.x0, r.z1], c: [r.x1, r.z1] },
    ];
    for (const w of walls) {
      b.poly(part, [
        [w.a[0], yA, w.a[1]], [w.c[0], yA, w.c[1]],
        [w.c[0], yB, w.c[1]], [w.a[0], yB, w.a[1]],
      ], w.n);
    }
  }

  function rectPoly(r) {
    return [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]];
  }

  /* ======================================================================
   * 1. Floppy disk
   * ====================================================================== */

  /**
   * 3.5" floppy disk, lying flat, centred at the origin.
   *
   *   +Y  label face (top)          -Y  hub / underside
   *   -Z  shutter edge (enters the drive first)
   *   +X  right when looking down with the shutter pointing away; the
   *       orientation-key chamfer is on the (+X, -Z) corner, as on a real disk.
   *
   * Parts (index order): shell, shutter, hub, label, detail.
   *
   * Label UVs: u runs 0..1 along +X across the label rectangle; v = 0 at the
   * label edge nearest the shutter, v = 1 at the rear (+Z) edge. With the
   * LabelAtlas convention (canvas top -> v = 0) the label text reads upright
   * when the disk is seen label-up with the shutter pointing away, exactly as
   * on a real disk. All non-label vertices have UV (0, 0).
   *
   * @param {object} [opts]
   * @param {number} [opts.width=0.32]       x extent
   * @param {number} [opts.length=0.334]     z extent
   * @param {number} [opts.thickness=0.0085] y extent of the shell
   * @param {number} [opts.bevel=0.0025]     radius of the rounded shell edge
   * @param {number} [opts.bevelSegments=3]  segments per bevel quarter (>= 2)
   * @param {number} [opts.cornerRadius]     plan-view corner radius (default 0.0125*width)
   * @param {number} [opts.chamfer]          orientation corner cut (default 0.056*width)
   * @param {number} [opts.shutterProud=0.0006]
   * @param {number} [opts.labelInset=0.0006]
   */
  function floppy(opts) {
    const o = Object.assign({
      width: 0.32,
      length: 0.334,
      thickness: 0.0085,
      bevel: 0.0025,
      bevelSegments: 3,
      cornerRadius: null,
      chamfer: null,
      shutterProud: 0.0006,
      labelInset: 0.0006,
    }, opts || {});

    const W = o.width, L = o.length, T = o.thickness;
    const H = T / 2;                                      // half thickness
    const S = Math.max(2, Math.round(o.bevelSegments));
    const c = Math.min(o.bevel, H * 0.9);                 // edge radius
    const s = o.shutterProud;
    const rPlan = Math.max(o.cornerRadius != null ? o.cornerRadius : 0.0125 * W, c + s + 1e-4);
    const k = o.chamfer != null ? o.chamfer : 0.056 * W;
    const zF = -L / 2;                                    // shutter (front) edge

    // ---- Feature layout (proportions of a real 90 x 94 mm disk) -----------
    const shutter = { x0: -0.24 * W, x1: 0.24 * W, z1: zF + 0.32 * L };
    const win = { x0: -0.053 * W, x1: 0.053 * W, z0: zF + 0.06 * L, z1: zF + 0.27 * L };
    const label = { x0: -0.42 * W, x1: 0.42 * W, z0: zF + 0.38 * L, z1: L / 2 - 0.036 * L };
    const hub = { x: 0, z: 0, r: 0.1375 * W, t: 0.0005, segs: 48 };
    const spindle = { x0: -0.025 * W, x1: 0.025 * W, z0: -0.025 * W, z1: 0.025 * W };
    const pin = { x0: 0.052 * W, x1: 0.074 * W, z0: 0.02 * W, z1: 0.05 * W };
    const wp = { x0: -0.445 * W, x1: -0.385 * W, z0: L / 2 - 0.12 * L, z1: L / 2 - 0.065 * L };
    const hd = { x0: 0.385 * W, x1: 0.445 * W, z0: wp.z0, z1: wp.z1 };
    const winDepth = 0.0015, wpDepth = Math.min(0.002, H * 0.5), hubRecess = 0.0003;

    const b = new MeshBuilder(['shell', 'shutter', 'hub', 'label', 'detail']);

    // ---- Shell side: rounded outline x rounded edge profile ---------------
    const outline = roundedOutline([
      [-W / 2, zF], [W / 2 - k, zF], [W / 2, zF + k], [W / 2, L / 2], [-W / 2, L / 2],
    ], rPlan, 4);

    // Edge profile: two quarter arcs (bottom then top) joined by a flat wall.
    // d = inset from the outline, y = height, (h, v) = (outward, up) normal.
    const profile = [];
    for (let i = 0; i <= S; i++) {
      const t = -Math.PI / 2 + (Math.PI / 2) * (i / S);
      profile.push({ d: c - c * Math.cos(t), y: -H + c + c * Math.sin(t), h: Math.cos(t), v: Math.sin(t) });
    }
    for (let i = 0; i <= S; i++) {
      const t = (Math.PI / 2) * (i / S);
      profile.push({ d: c - c * Math.cos(t), y: H - c + c * Math.sin(t), h: Math.cos(t), v: Math.sin(t) });
    }

    const ring = profile.map((pr) => outline.map((ol) => b.vert(
      [ol.p[0] - pr.d * ol.n[0], pr.y, ol.p[1] - pr.d * ol.n[1]],
      [pr.h * ol.n[0], pr.v, pr.h * ol.n[1]],
    )));
    for (let j = 0; j < profile.length - 1; j++) {
      for (let i = 0; i < outline.length; i++) {
        const i2 = (i + 1) % outline.length;
        b.quad('shell', ring[j][i], ring[j + 1][i], ring[j + 1][i2], ring[j][i2]);
      }
    }

    // ---- Caps (flat faces) with holes for recesses -----------------------
    const capPoly = outline.map((ol) => [ol.p[0] - c * ol.n[0], ol.p[1] - c * ol.n[1]]);
    emitCap(b, 'shell', subtractRects(capPoly, [label, win]), H, true);
    emitCap(b, 'shell', subtractRects(capPoly, [win, wp, hd]), -H, false);

    // Label recess: shell walls + label floor carrying the label UVs.
    const yLabel = H - o.labelInset;
    emitRectWalls(b, 'shell', label, yLabel, H);
    emitCap(b, 'label', [rectPoly(label)], yLabel, true, (p) => [
      (p[0] - label.x0) / (label.x1 - label.x0),
      (p[2] - label.z0) / (label.z1 - label.z0),
    ]);

    // Shutter windows (both faces): dark recess beneath the metal opening.
    emitRectWalls(b, 'detail', win, H - winDepth, H);
    emitCap(b, 'detail', [rectPoly(win)], H - winDepth, true);
    emitRectWalls(b, 'detail', win, -H, -H + winDepth);
    emitCap(b, 'detail', [rectPoly(win)], -H + winDepth, false);

    // Write-protect and density holes on the underside (shallow dark recesses).
    for (const r of [wp, hd]) {
      emitRectWalls(b, 'detail', r, -H, -H + wpDepth);
      emitCap(b, 'detail', [rectPoly(r)], -H + wpDepth, false);
    }

    // ---- Metal shutter: U-channel around the -Z edge ---------------------
    // The channel follows the shell's edge profile offset outward by s, so it
    // hugs the bevel exactly. Faces against the shell are omitted (hidden).
    const sx = [shutter.x0, shutter.x1];
    const band = profile.slice().reverse();               // top -> bottom
    const outer = band.map((pr) => ({
      z: zF + pr.d - s * pr.h, y: pr.y + s * pr.v, nz: -pr.h, ny: pr.v,
    }));
    const inner = band.map((pr) => ({ z: zF + pr.d, y: pr.y }));
    const bandIds = outer.map((q) => sx.map((x) => b.vert([x, q.y, q.z], [0, q.ny, q.nz])));
    for (let j = 0; j < outer.length - 1; j++) {
      b.quad('shutter', bandIds[j][0], bandIds[j][1], bandIds[j + 1][1], bandIds[j + 1][0]);
    }
    const plateZ0 = zF + c;                               // where the bevel meets the flat face
    const plate = { x0: shutter.x0, x1: shutter.x1, z0: plateZ0, z1: shutter.z1 };
    const platePieces = subtractRects(rectPoly(plate), [win]);
    emitCap(b, 'shutter', platePieces, H + s, true);
    emitCap(b, 'shutter', platePieces, -H - s, false);
    emitRectWalls(b, 'shutter', win, H, H + s);           // window reveal, top
    emitRectWalls(b, 'shutter', win, -H - s, -H);         // window reveal, bottom

    // Shutter thickness faces: both x ends (around the U) and the inner z end.
    for (let e = 0; e < 2; e++) {
      const x = sx[e], n = [e === 0 ? -1 : 1, 0, 0];
      for (let j = 0; j < outer.length - 1; j++) {
        b.poly('shutter', [
          [x, inner[j].y, inner[j].z], [x, outer[j].y, outer[j].z],
          [x, outer[j + 1].y, outer[j + 1].z], [x, inner[j + 1].y, inner[j + 1].z],
        ], n);
      }
      b.poly('shutter', [[x, H, plateZ0], [x, H + s, plateZ0], [x, H + s, plate.z1], [x, H, plate.z1]], n);
      b.poly('shutter', [[x, -H, plateZ0], [x, -H - s, plateZ0], [x, -H - s, plate.z1], [x, -H, plate.z1]], n);
    }
    b.poly('shutter', [[sx[0], H, plate.z1], [sx[1], H, plate.z1], [sx[1], H + s, plate.z1], [sx[0], H + s, plate.z1]], [0, 0, 1]);
    b.poly('shutter', [[sx[0], -H, plate.z1], [sx[1], -H, plate.z1], [sx[1], -H - s, plate.z1], [sx[0], -H - s, plate.z1]], [0, 0, 1]);

    // ---- Metal hub on the underside --------------------------------------
    const yHub = -H - hub.t;
    const circle = [];
    for (let i = 0; i < hub.segs; i++) {
      const a = (2 * Math.PI * i) / hub.segs;
      circle.push([hub.x + hub.r * Math.cos(a), hub.z + hub.r * Math.sin(a)]);
    }
    emitCap(b, 'hub', subtractRects(circle, [spindle, pin]), yHub, false);
    const hubRing = circle.map((q, i) => {
      const a = (2 * Math.PI * i) / hub.segs, n = [Math.cos(a), 0, Math.sin(a)];
      return [b.vert([q[0], -H, q[1]], n), b.vert([q[0], yHub, q[1]], n)];
    });
    for (let i = 0; i < hub.segs; i++) {
      const i2 = (i + 1) % hub.segs;
      b.quad('hub', hubRing[i][0], hubRing[i][1], hubRing[i2][1], hubRing[i2][0]);
    }
    for (const r of [spindle, pin]) {
      emitRectWalls(b, 'detail', r, yHub, yHub + hubRecess);
      emitCap(b, 'detail', [rectPoly(r)], yHub + hubRecess, false);
    }

    const mesh = b.build();
    mesh.dims = { width: W, length: L, thickness: T };
    mesh.label = { x0: label.x0, x1: label.x1, z0: label.z0, z1: label.z1, y: yLabel };
    return mesh;
  }

  /* ======================================================================
   * 2. Acrylic disk holder
   * ====================================================================== */

  /**
   * Classic diagonal-cut acrylic floppy file.
   *
   * Origin: bottom-front-centre of the OUTER box. The user-facing front is
   * the plane z = 0 and the box extends toward -Z; the opening faces +Y.
   *
   * Construction (butt-jointed panels, merged into one watertight surface):
   *   side walls  full outer depth, sloping from backHeight (rear) to frontHeight
   *   front wall  low retaining lip between the side walls
   *   back wall   full height between the side walls
   *   floor       between all four walls, `wall` thick
   * Glued contact faces are omitted, so nothing z-fights through the
   * transparent acrylic. Parts: "acrylic" (broad faces, inner faces point into
   * the cavity) and "edges" (top rims, vertical end edges, panel bottoms).
   *
   * Slot transform (also baked into slot.matrix; see slotMatrix()):
   *
   *   The flat floppy mesh has label +Y and shutter -Z. Standing in a slot it
   *   must have label +Z (toward the viewer) and shutter -Y (down). The proper
   *   rotation that does this is
   *
   *       M = | -1  0  0 |      local X -> -X
   *           |  0  0  1 |      local Y (label)       -> +Z
   *           |  0  1  0 |      local Z (rear edge)   -> +Y, so shutter -> -Y
   *
   *   (a 180-degree turn about the axis (0, 1, 1)/sqrt2; det = +1). It is
   *   followed by the lean R_x(tilt), a right-handed rotation about +X.
   *   tilt is NEGATIVE: that moves the top of the disk toward -Z (leaning back).
   *
   *       R = R_x(tilt) * M = | -1      0          0       |
   *                           |  0  -sin(tilt)  cos(tilt)  |
   *                           |  0   cos(tilt)  sin(tilt)  |
   *
   *   The slot's (y, z) is the centre of the disk's bottom (shutter) edge, so
   *       holderPoint = R * floppyPoint + [0, y + (L/2)cos(tilt), z + (L/2)sin(tilt)]
   *   where L is the floppy length (the shutter-edge centre is local (0,0,-L/2)).
   *
   * @param {object} [opts]
   * @param {number} [opts.width=0.34]        interior width (x)
   * @param {number} [opts.depth=0.26]        interior depth (z)
   * @param {number} [opts.backHeight=0.30]
   * @param {number} [opts.frontHeight=0.11]
   * @param {number} [opts.wall=0.008]        panel thickness (floor too)
   * @param {number} [opts.slots=12]
   * @param {number} [opts.spacing=0.019]     preferred slot pitch (shrinks to fit)
   * @param {number} [opts.tilt=-0.12]        radians about +X (negative = lean back)
   * @param {object} [opts.disk]              { length, thickness, shutterProud } of the floppy
   */
  function holder(opts) {
    const o = Object.assign({
      width: 0.34,
      depth: 0.26,
      backHeight: 0.30,
      frontHeight: 0.11,
      wall: 0.008,
      slots: 12,
      spacing: 0.019,
      tilt: -0.12,
      disk: null,
    }, opts || {});
    const disk = Object.assign({ length: 0.334, thickness: 0.0085, shutterProud: 0.0006 }, o.disk || {});

    const t = o.wall, Hb = o.backHeight, Hf = o.frontHeight;
    const xi = o.width / 2, xo = xi + t;                  // inner / outer half width
    const Do = o.depth + 2 * t;                           // outer depth
    const zBackIn = -Do + t, zFrontIn = -t;               // interior z range
    const rimY = (z) => Hf + (Hb - Hf) * (-z / Do);       // side-wall top height at z

    const b = new MeshBuilder(['acrylic', 'edges']);

    // ---- Side walls -------------------------------------------------------
    const slopeN = [0, Do, Hb - Hf];                      // up and toward the front
    for (const sg of [-1, 1]) {
      const X = sg * xo, x = sg * xi;
      b.poly('acrylic', [[X, 0, 0], [X, Hf, 0], [X, Hb, -Do], [X, 0, -Do]], [sg, 0, 0]);
      // Inner face: only the part not covered by the glued panels.
      b.poly('acrylic', [
        [x, t, zFrontIn], [x, rimY(zFrontIn), zFrontIn],
        [x, rimY(zBackIn), zBackIn], [x, t, zBackIn],
      ], [-sg, 0, 0]);
      // Sliver above the front lip's glued end (the rim rises from Hf at z = 0).
      b.poly('acrylic', [[x, Hf, 0], [x, Hf, zFrontIn], [x, rimY(zFrontIn), zFrontIn]], [-sg, 0, 0]);
      b.poly('edges', [[x, Hf, 0], [X, Hf, 0], [X, Hb, -Do], [x, Hb, -Do]], [0, slopeN[1], slopeN[2]]);
      b.poly('edges', [[x, 0, 0], [X, 0, 0], [X, Hf, 0], [x, Hf, 0]], [0, 0, 1]);
      b.poly('edges', [[x, 0, -Do], [X, 0, -Do], [X, Hb, -Do], [x, Hb, -Do]], [0, 0, -1]);
      // Back wall's end edge where it stands proud of the sloping side rim.
      b.poly('edges', [[x, Hb, -Do], [x, Hb, zBackIn], [x, rimY(zBackIn), zBackIn]], [sg, 0, 0]);
      b.poly('edges', [[x, 0, 0], [X, 0, 0], [X, 0, -Do], [x, 0, -Do]], [0, -1, 0]);
    }

    // ---- Front lip ----------------------------------------------------------
    b.poly('acrylic', [[-xi, 0, 0], [xi, 0, 0], [xi, Hf, 0], [-xi, Hf, 0]], [0, 0, 1]);
    b.poly('acrylic', [[-xi, t, zFrontIn], [xi, t, zFrontIn], [xi, Hf, zFrontIn], [-xi, Hf, zFrontIn]], [0, 0, -1]);
    b.poly('edges', [[-xi, Hf, 0], [xi, Hf, 0], [xi, Hf, zFrontIn], [-xi, Hf, zFrontIn]], [0, 1, 0]);
    b.poly('edges', [[-xi, 0, 0], [xi, 0, 0], [xi, 0, zFrontIn], [-xi, 0, zFrontIn]], [0, -1, 0]);

    // ---- Back wall ----------------------------------------------------------
    b.poly('acrylic', [[-xi, 0, -Do], [xi, 0, -Do], [xi, Hb, -Do], [-xi, Hb, -Do]], [0, 0, -1]);
    b.poly('acrylic', [[-xi, t, zBackIn], [xi, t, zBackIn], [xi, Hb, zBackIn], [-xi, Hb, zBackIn]], [0, 0, 1]);
    b.poly('edges', [[-xi, Hb, -Do], [xi, Hb, -Do], [xi, Hb, zBackIn], [-xi, Hb, zBackIn]], [0, 1, 0]);
    b.poly('edges', [[-xi, 0, -Do], [xi, 0, -Do], [xi, 0, zBackIn], [-xi, 0, zBackIn]], [0, -1, 0]);

    // ---- Floor --------------------------------------------------------------
    b.poly('acrylic', [[-xi, t, zFrontIn], [xi, t, zFrontIn], [xi, t, zBackIn], [-xi, t, zBackIn]], [0, 1, 0]);
    b.poly('acrylic', [[-xi, 0, zFrontIn], [xi, 0, zFrontIn], [xi, 0, zBackIn], [-xi, 0, zBackIn]], [0, -1, 0]);

    const mesh = b.build();

    // ---- Slots ----------------------------------------------------------------
    // Disks are parallel, all leaning by `tilt`. The run is fitted between the
    // front lip (bottom-front corner of slot 0) and the back wall (rear face of
    // the last disk at back-wall-top height), then centred in the free space.
    const n = Math.max(1, Math.round(o.slots));
    const tilt = o.tilt, cs = Math.cos(tilt), sn = Math.sin(tilt);
    // halfT includes the proud shutter, which wraps the bottom edge.
    const sp = disk.shutterProud, halfT = disk.thickness / 2 + sp, gap = 0.002;
    // Lift the edge centre so the lowest shutter corner just clears the floor.
    const y = t + halfT * Math.abs(sn) + sp * cs + 1e-4;
    const zFrontMax = zFrontIn - gap - halfT * cs;
    const zRearMin = zBackIn + gap + halfT * cs - (Hb - y) * Math.tan(tilt);
    const span = Math.max(0, zFrontMax - zRearMin);
    const pitch = n > 1 ? Math.min(o.spacing, span / (n - 1)) : 0;
    const z0 = zFrontMax - (span - pitch * (n - 1)) / 2;
    mesh.slots = [];
    for (let i = 0; i < n; i++) {
      const slot = { y, z: z0 - i * pitch, tilt };
      slot.matrix = slotMatrix(slot, disk.length);
      mesh.slots.push(slot);
    }
    mesh.dims = { width: o.width, depth: o.depth, backHeight: Hb, frontHeight: Hf, wall: t, outerWidth: 2 * xo, outerDepth: Do };
    return mesh;
  }

  /**
   * Column-major 4x4 (WebGL order) taking the FLAT floppy mesh (label +Y,
   * shutter -Z, centred at its origin) into holder space for a slot.
   * Pre-multiply by the holder's own model matrix to get world space.
   * @param {{y:number,z:number,tilt:number}} slot
   * @param {number} [diskLength=0.334]
   * @returns {Float32Array}
   */
  function slotMatrix(slot, diskLength) {
    const L = diskLength || 0.334;
    const cs = Math.cos(slot.tilt), sn = Math.sin(slot.tilt);
    const ty = slot.y + (L / 2) * cs, tz = slot.z + (L / 2) * sn;
    return new Float32Array([
      -1, 0, 0, 0,          // column 0: image of local +X
      0, -sn, cs, 0,        // column 1: image of local +Y (label normal)
      0, cs, sn, 0,         // column 2: image of local +Z (toward the top when standing)
      0, ty, tz, 1,         // translation
    ]);
  }

  /* ======================================================================
   * 3. Handwritten label atlas
   * ====================================================================== */

  const LABEL_PAPER = '#ece6d8';
  const INK = '#1d2433';
  const HAND_FONT = '"Bradley Hand", "Noteworthy", "Marker Felt", "Segoe Print", "Comic Neue", cursive';
  const TYPE_FONT = 'ui-monospace, "SF Mono", Menlo, Consolas, "Courier New", monospace';
  const TAPE_TONES = ['rgba(245,240,226,0.94)', 'rgba(243,236,218,0.94)', 'rgba(246,242,231,0.93)', 'rgba(241,235,215,0.94)'];

  const ARTICLES = new Set(['the', 'a', 'an']);
  const STOP_WORDS = new Set([
    'a', 'an', 'the', 'and', 'or', 'but', 'nor', 'of', 'to', 'in', 'on', 'at', 'by', 'for',
    'from', 'with', 'into', 'onto', 'over', 'as', 'is', 'are', 'was', 'be', 'vs', 'via', 'per',
  ]);
  const MINOR_WORDS = new Set(['a', 'an', 'the', 'and', 'or', 'but', 'nor', 'of', 'to', 'in', 'on', 'at', 'by', 'for', 'as', 'vs', 'via']);

  /** FNV-1a 32-bit hash of a string. */
  function hashString(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  /** mulberry32: small deterministic PRNG returning [0, 1). */
  function prng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let r = Math.imul(a ^ (a >>> 15), 1 | a);
      r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }

  function createCanvas(w, h) {
    if (typeof document !== 'undefined' && document.createElement) {
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      return cv;
    }
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
    throw new Error('DeskObjects.LabelAtlas: no canvas implementation available');
  }

  function titleCaseWord(w, i, count) {
    const lower = w.toLowerCase();
    if (i > 0 && i < count - 1 && MINOR_WORDS.has(lower)) return lower;
    if (w === lower) {
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    }
    return w.charAt(0).toUpperCase() + w.slice(1);       // keep acronyms / mixed case (FPV, iPhone)
  }

  /**
   * Atlas of handwritten masking-tape labels on one canvas.
   *
   *   const atlas = new DeskObjects.LabelAtlas({ cells: 16, cellW: 512, cellH: 384 });
   *   atlas.draw(3, { type: 'VIDEO', title: 'Wingsuit Over Lauterbrunnen' });
   *   if (atlas.version !== uploadedVersion) { texImage2D(..., atlas.canvas); ... }
   *   const [u0, v0, u1, v1] = atlas.rect(3);  // map label UV 0..1 into this
   *
   * Pure canvas drawing; nothing is fetched or loaded from anywhere.
   */
  class LabelAtlas {
    /**
     * @param {object} [opts]
     * @param {number} [opts.cells=16]
     * @param {number} [opts.cellW=512]
     * @param {number} [opts.cellH=384]
     * @param {number} [opts.cols]       default ceil(sqrt(cells))
     * @param {HTMLCanvasElement|OffscreenCanvas} [opts.canvas]  reuse/inject a canvas
     */
    constructor(opts) {
      const o = Object.assign({ cells: 16, cellW: 512, cellH: 384 }, opts || {});
      this.cells = Math.max(1, Math.floor(o.cells));
      this.cellW = Math.floor(o.cellW);
      this.cellH = Math.floor(o.cellH);
      this.cols = Math.max(1, Math.floor(o.cols || Math.ceil(Math.sqrt(this.cells))));
      this.rows = Math.ceil(this.cells / this.cols);
      this.width = this.cols * this.cellW;
      this.height = this.rows * this.cellH;
      this.canvas = o.canvas || createCanvas(this.width, this.height);
      this.canvas.width = this.width;
      this.canvas.height = this.height;
      this.ctx = this.canvas.getContext('2d');
      this.ctx.fillStyle = LABEL_PAPER;
      this.ctx.fillRect(0, 0, this.width, this.height);
      this.version = 1;
    }

    _origin(cell) {
      if (!(cell >= 0 && cell < this.cells) || cell !== Math.floor(cell)) {
        throw new RangeError('LabelAtlas: cell ' + cell + ' out of range 0..' + (this.cells - 1));
      }
      return [(cell % this.cols) * this.cellW, Math.floor(cell / this.cols) * this.cellH];
    }

    /**
     * Texture-space rect of a cell: [u0, v0, u1, v1].
     *
     * Convention: upload with UNPACK_FLIP_Y_WEBGL = false (the default). The
     * canvas's first (top) row is then texture row t = 0, so v0 is the TOP of
     * the cell and v1 the bottom; u grows left to right. A shader maps the
     * floppy's label UV as  uvAtlas = mix(rect.xy, rect.zw, labelUV), which puts
     * the top of the handwriting at the shutter side (label v = 0).
     */
    rect(cell) {
      const [ox, oy] = this._origin(cell);
      return [ox / this.width, oy / this.height, (ox + this.cellW) / this.width, (oy + this.cellH) / this.height];
    }

    /** Resets a cell to bare label paper. */
    clear(cell) {
      const [ox, oy] = this._origin(cell);
      this.ctx.fillStyle = LABEL_PAPER;
      this.ctx.fillRect(ox, oy, this.cellW, this.cellH);
      this.version++;
    }

    /**
     * Draws one label. Deterministic: the same (type, title) always produces
     * identical pixels, so redraws match.
     *
     * @param {number} cell
     * @param {object} spec
     * @param {string} [spec.type]        media type, e.g. "VIDEO" (drawn in caps)
     * @param {string} [spec.title]       handwritten title (pass shortTitle(...) for long ones)
     * @param {boolean} [spec.upsideDown] rotate the artwork 180 degrees (see report:
     *                                    disks standing shutter-down show it inverted)
     */
    draw(cell, spec) {
      const sp = spec || {};
      const type = String(sp.type || '').toUpperCase().trim();
      const title = String(sp.title || '').replace(/\s+/g, ' ').trim();
      const ctx = this.ctx;
      const [ox, oy] = this._origin(cell);
      const cw = this.cellW, ch = this.cellH;
      const rnd = prng(hashString(title + '\u0000' + type));
      const jit = (amp) => (rnd() - 0.5) * 2 * amp;

      ctx.save();
      ctx.beginPath();
      ctx.rect(ox, oy, cw, ch);
      ctx.clip();

      // Aged label paper with a faint speckle (no gradients).
      ctx.globalAlpha = 1;
      ctx.fillStyle = LABEL_PAPER;
      ctx.fillRect(ox, oy, cw, ch);
      ctx.fillStyle = 'rgba(96,84,62,0.06)';
      for (let i = 0; i < 70; i++) {
        const r = 0.5 + rnd() * 0.9;
        ctx.fillRect(ox + rnd() * cw, oy + rnd() * ch, r, r);
      }

      // Tape frame: centred, slightly rotated.
      ctx.translate(ox + cw / 2, oy + ch / 2);
      ctx.rotate(jit(0.035) + (sp.upsideDown ? Math.PI : 0));
      const a = cw * (0.43 + jit(0.012));                 // half length
      const bH = ch * (0.32 + jit(0.01));                 // half height

      // Torn tape outline: factory-straight long edges, ragged short ends.
      const path = [];
      const tear = (xBase, yFrom, yTo, dir) => {
        const steps = 7 + Math.floor(rnd() * 5);
        for (let i = 1; i < steps; i++) {
          const f = i / steps;
          const deep = rnd() < 0.25 ? 1.8 : 1;
          path.push([xBase + dir * (rnd() * 11 - 3) * deep, yFrom + (yTo - yFrom) * (f + jit(0.25 / steps))]);
        }
      };
      const xL = -a + jit(4), xR = a + jit(4);
      path.push([xL + jit(3), -bH]);
      for (let i = 1; i < 4; i++) path.push([xL + ((xR - xL) * i) / 4, -bH + jit(0.6)]);
      path.push([xR + jit(3), -bH]);
      tear(xR, -bH, bH, 1);
      path.push([xR + jit(3), bH]);
      for (let i = 3; i > 0; i--) path.push([xL + ((xR - xL) * i) / 4, bH + jit(0.6)]);
      path.push([xL + jit(3), bH]);
      tear(xL, bH, -bH, -1);
      const tracePath = () => {
        ctx.beginPath();
        ctx.moveTo(path[0][0], path[0][1]);
        for (let i = 1; i < path.length; i++) ctx.lineTo(path[i][0], path[i][1]);
        ctx.closePath();
      };

      tracePath();
      ctx.fillStyle = TAPE_TONES[Math.floor(rnd() * TAPE_TONES.length)];
      ctx.fill();

      // Very subtle fibre texture, clipped to the tape.
      ctx.save();
      tracePath();
      ctx.clip();
      ctx.lineCap = 'round';
      for (let i = 0; i < 150; i++) {
        const x = -a + rnd() * 2 * a, y = -bH + rnd() * 2 * bH;
        const len = 6 + rnd() * 34, ang = jit(0.18);
        ctx.strokeStyle = rnd() < 0.7
          ? 'rgba(112,96,70,' + (0.025 + rnd() * 0.04).toFixed(3) + ')'
          : 'rgba(255,255,255,' + (0.10 + rnd() * 0.12).toFixed(3) + ')';
        ctx.lineWidth = 0.5 + rnd() * 0.8;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
        ctx.stroke();
      }
      ctx.restore();

      // Hairline edge so the tape separates from the label paper.
      tracePath();
      ctx.strokeStyle = 'rgba(118,102,76,0.22)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Media type: small, tight, caps.
      const padX = cw * 0.06;
      const left = -a + padX, right = a - padX;
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      if (type) {
        const typeSize = Math.round(ch * 0.058);
        ctx.font = '600 ' + typeSize + 'px ' + TYPE_FONT;
        ctx.fillStyle = INK;
        ctx.globalAlpha = 0.72;
        let x = left;
        const tracking = typeSize * 0.18;
        for (const chr of type) {
          ctx.fillText(chr, x, -bH + ch * 0.105);
          x += ctx.measureText(chr).width + tracking;
        }
        ctx.globalAlpha = 1;
      }

      // Handwritten title in ballpoint ink, fitted to one or two lines.
      if (title) {
        const top = -bH + ch * 0.15, bottom = bH - ch * 0.05;
        const maxW = right - left, maxH = bottom - top;
        const words = title.split(' ');
        const fit = this._fitTitle(ctx, words, maxW, maxH);
        ctx.font = fit.size + 'px ' + HAND_FONT;
        ctx.fillStyle = INK;
        const lineH = fit.size * 1.06;
        let baseline = top + (maxH - lineH * fit.lines.length) / 2 + fit.size * 0.86;
        const space = ctx.measureText(' ').width;
        for (const line of fit.lines) {
          ctx.save();
          ctx.translate(left + jit(fit.size * 0.05), baseline);
          if (fit.squeeze < 1) ctx.scale(fit.squeeze, 1);
          let x = 0;
          for (const w of line) {
            ctx.save();
            ctx.translate(x, jit(fit.size * 0.045));
            ctx.rotate(jit(0.025));
            ctx.globalAlpha = 0.86 + rnd() * 0.12;
            ctx.fillText(w, 0, 0);
            ctx.restore();
            x += ctx.measureText(w).width + space * (0.85 + rnd() * 0.3);
          }
          ctx.restore();
          baseline += lineH;
        }
        ctx.globalAlpha = 1;
      }

      ctx.restore();
      this.version++;
    }

    /** Largest font size that fits the words on one or two lines. */
    _fitTitle(ctx, words, maxW, maxH) {
      const maxSize = Math.round(this.cellH * 0.25), minSize = Math.round(this.cellH * 0.075);
      const widthOf = (ws) => ctx.measureText(ws.join(' ')).width;
      let best = null;
      for (let size = maxSize; size >= minSize; size -= 2) {
        ctx.font = size + 'px ' + HAND_FONT;
        const lineH = size * 1.06;
        if (widthOf(words) <= maxW && lineH <= maxH) return { size, lines: [words], squeeze: 1 };
        if (words.length > 1 && 2 * lineH <= maxH) {
          let split = 1, bestW = Infinity;
          for (let i = 1; i < words.length; i++) {
            const w = Math.max(widthOf(words.slice(0, i)), widthOf(words.slice(i)));
            if (w < bestW) { bestW = w; split = i; }
          }
          if (bestW <= maxW) return { size, lines: [words.slice(0, split), words.slice(split)], squeeze: 1 };
          best = { size, lines: [words.slice(0, split), words.slice(split)], width: bestW };
        }
      }
      // Nothing fits at the minimum size: squeeze horizontally.
      ctx.font = minSize + 'px ' + HAND_FONT;
      if (!best || best.size !== minSize) {
        best = { size: minSize, lines: [words], width: widthOf(words) };
        if (words.length > 1) {
          let split = 1, bestW = Infinity;
          for (let i = 1; i < words.length; i++) {
            const w = Math.max(widthOf(words.slice(0, i)), widthOf(words.slice(i)));
            if (w < bestW) { bestW = w; split = i; }
          }
          best = { size: minSize, lines: [words.slice(0, split), words.slice(split)], width: bestW };
        }
      }
      return { size: best.size, lines: best.lines, squeeze: Math.min(1, maxW / Math.max(1, best.width)) };
    }

    /**
     * Shortens a title to its 1..maxWords most meaningful words, title-cased.
     * Drops everything after ":", " — ", " – ", " - ", " | " or "(", strips
     * leading articles, and, when still too long, drops filler words.
     *   shortTitle('The Art of the Swoop: Canopy Piloting Explained (2024)') -> 'Art of the Swoop'
     */
    static shortTitle(title, maxWords) {
      const limit = Math.max(1, Math.floor(maxWords == null ? 5 : maxWords));
      const s = String(title || '').replace(/\s+/g, ' ').trim();
      if (!s) return '';
      let cut = s.length;
      for (const sep of [':', ' — ', ' – ', ' - ', ' | ', '|', '(']) {
        const i = s.indexOf(sep);
        if (i > 0 && i < cut) cut = i;
      }
      const head = s.slice(0, cut).trim() || s;
      let words = head.split(' ')
        .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
        .filter(Boolean);
      if (!words.length) return '';
      // An all-caps title is shouting, not a run of acronyms: normalise it.
      if (words.length > 1 && head === head.toUpperCase() && /\p{Lu}/u.test(head)) {
        words = words.map((w) => w.toLowerCase());
      }
      while (words.length > 1 && ARTICLES.has(words[0].toLowerCase())) words.shift();
      if (words.length > limit) {
        const kept = words.filter((w, i) => i === 0 || !STOP_WORDS.has(w.toLowerCase()));
        if (kept.length) words = kept;
      }
      words = words.slice(0, limit);
      while (words.length > 1 && STOP_WORDS.has(words[words.length - 1].toLowerCase())) words.pop();
      return words.map((w, i) => titleCaseWord(w, i, words.length)).join(' ');
    }
  }

  /* ======================================================================
   * 4. Materials hint
   * ====================================================================== */

  /** Suggested shading values; colours are sRGB hex plus linear RGB 0..1. */
  const hexToLinear = (hex) => {
    const v = parseInt(hex.slice(1), 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((c8) => {
      const c = c8 / 255;
      return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
  };

  const materials = {
    plastic: { hex: '#1b1c1f', linear: hexToLinear('#1b1c1f'), roughness: 0.45, metallic: 0, specular: 0.5,
      note: 'floppy "shell"; a faint fine-grain noise in roughness reads as moulded ABS' },
    shutter: { hex: '#b9bcc0', linear: hexToLinear('#b9bcc0'), roughness: 0.32, metallic: 1, anisotropy: 0.6,
      anisotropyAxis: 'x', note: 'brushed aluminium "shutter" and "hub"; brush direction along local X' },
    hub: { hex: '#a9adb2', linear: hexToLinear('#a9adb2'), roughness: 0.38, metallic: 1 },
    label: { hex: '#ece6d8', linear: hexToLinear('#ece6d8'), roughness: 0.85, metallic: 0,
      note: 'sample LabelAtlas via rect(cell); keep it matte, no clearcoat' },
    detail: { hex: '#0c0d0f', linear: hexToLinear('#0c0d0f'), roughness: 0.7, metallic: 0,
      note: 'recess floors/walls; near-black so the windows read as depth' },
    acrylic: { hex: '#e8f1f4', linear: hexToLinear('#e8f1f4'), alpha: 0.18, roughness: 0.06, ior: 1.49,
      fresnelPower: 5, fresnelEdgeBoost: 0.55,
      note: 'draw after opaque objects, depthWrite off, both faces (back faces first, then front)' },
    acrylicEdges: { hex: '#f4fbff', linear: hexToLinear('#f4fbff'), alpha: 0.65, roughness: 0.04,
      emissiveBoost: 0.25, note: 'holder "edges": polished cut edges catch light; brighter and more opaque' },
  };

  /* ====================================================================== */

  root.DeskObjects = {
    floppy,
    holder,
    slotMatrix,
    LabelAtlas,
    materials,
    _internal: { MeshBuilder, roundedOutline, subtractRects, hashString, prng },
  };
})(typeof window !== 'undefined' ? window : globalThis);
