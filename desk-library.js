/* desk-library.js — The McLaughlin Times · the library on the desk (window.DeskLibrary)
 * --------------------------------------------------------------------------------------------
 * Six real books, a low walnut shelf, two bronze bookends (The Thinker after the Cleveland Museum
 * of Art cast 1917.42, and an original Sisyphus), and the pure-JS state machines for library A
 * (a loose horizontal pile) and library B (upright on the shelf). No GL, no DOM requirements
 * except an optional 2D canvas for the typographic covers. Loadable in node via vm.
 *
 * Units: 1 scene unit = 281.25 mm (MM = 0.32 / 90). y up, desk top y = 0, viewer at +z.
 * Matrices: column-major Float32Array(16); pose(t, yaw) = translate · rotY(yaw); positive yaw turns
 * +x toward −z (as m4.pose in desk.js).
 *
 * BOOK LOCAL FRAME (every book mesh): lying flat on its back cover, front cover facing +y, bottom
 * at y = 0, centred in x and z. Height (head→tail) runs along +x (head at −x), width along z with
 * the SPINE at +z (toward the viewer) and the fore-edge at −z, thickness along y. A spine seen from
 * +z then reads left→right with letters upright (US top-to-bottom spine convention).
 *
 * Mesh record (desk-objects.js convention): {pos, nor, uv, idx: Uint32Array,
 *   parts: [{name, first, count}], bounds, ...}. Triangles CCW seen from their normal side.
 * See docs/library-editions.md for the bibliographic sources of every dimension.
 * -------------------------------------------------------------------------------------------- */
(function (root) {
  'use strict';

  const MM = 0.32 / 90;              // scene units per millimetre
  const IN = 25.4;                   // mm per inch

  /* ==========================================================================================
   * 1. Books — editions, dimensions (mm, outer: width × height × thickness), sources, confidence
   * ========================================================================================== */
  // confidence vocabulary: 'publisher' (publisher trim/spec page, fetched), 'retail' (retailer
  // listing, fetched), 'catalog, unverified' (value from the brief's register or a search snippet;
  // the page itself could not be fetched), 'estimate' (derived, see note).
  const BOOKS = [
    {
      id: 'into-the-wild', title: 'Into the Wild', author: 'Jon Krakauer', translator: null,
      edition: { publisher: 'Anchor Books / Vintage (Penguin Random House)', format: 'Trade paperback', isbn13: '9780385486804', year: 1997, pages: 240 },
      binding: 'paperback', w: 5.1875 * IN, h: 8 * IN, t: 0.6 * IN,
      dims: {
        w: { mm: 131.8, source: 'penguinrandomhouse.com/books/95440 — trim 5-3/16 × 8 in', confidence: 'publisher', alt: '5.6 in (142 mm) at Target and Bookshop.org (rounded retail figure)' },
        h: { mm: 203.2, source: 'penguinrandomhouse.com/books/95440 — trim 8 in', confidence: 'publisher' },
        t: { mm: 15.2, source: 'target.com listing A-52591233 (0.6 in); Bookshop.org snippet 0.6 in', confidence: 'retail', note: 'rounded to 0.1 in' },
      },
      look: { bg: '#EDE6D6', ink: '#1E3A4C', accent: '#6E7F86', spineBg: '#EDE6D6', edge: '#d9d0bd' },
      text: null,
      link: 'https://www.penguinrandomhouse.com/books/95440/into-the-wild-by-jon-krakauer/',
    },
    {
      id: 'fahrenheit-451', title: 'Fahrenheit 451', author: 'Ray Bradbury', translator: null,
      edition: { publisher: 'Simon & Schuster', format: 'Trade paperback (60th anniversary)', isbn13: '9781451673319', year: 2012, pages: 256 },
      binding: 'paperback', w: 139.7, h: 214.3, t: 20.3,
      dims: {
        w: { mm: 139.7, source: 'brief register / Bookshop.org (page blocked, value from snippet)', confidence: 'catalog, unverified', alt: '5.5 in christianbook.com (fetched); 5.4 in target.com (fetched)' },
        h: { mm: 214.3, source: 'brief register / Bookshop.org (snippet)', confidence: 'catalog, unverified', alt: '8.4 in christianbook.com; 8.2 in target.com' },
        t: { mm: 20.3, source: 'brief register / Bookshop.org (snippet); target.com 0.8 in (fetched)', confidence: 'retail', alt: '0.5 in christianbook.com (outlier); 0.75 in bookstores.com snippet' },
      },
      look: { bg: '#B9432A', ink: '#F5F2EB', accent: '#F0C08A', spineBg: '#B9432A', edge: '#a33a24' },
      text: null,
      link: 'https://www.simonandschuster.com/books/Fahrenheit-451/Ray-Bradbury/9781451673319',
    },
    {
      id: 'nineteen-eighty-four', title: '1984', author: 'George Orwell', translator: null,
      edition: { publisher: 'Signet Classics (Penguin Random House)', format: 'Mass-market paperback', isbn13: '9780451524935', year: 1950, pages: 352 },
      binding: 'paperback', w: (4 + 3 / 16) * IN, h: 7.5 * IN, t: 0.9 * IN,
      dims: {
        w: { mm: 106.4, source: 'penguinrandomhouse.com/books/isbn/9780451524935 — trim 4-3/16 × 7-1/2 in', confidence: 'publisher' },
        h: { mm: 190.5, source: 'penguinrandomhouse.com — trim 7-1/2 in', confidence: 'publisher' },
        t: { mm: 22.9, source: 'brief register 0.9 in; retailer snippets 0.8–0.9 in', confidence: 'catalog, unverified', alt: 'target.com 1 in (fetched, rounded)' },
      },
      look: { bg: '#161614', ink: '#F5F2EB', accent: '#D2462B', spineBg: '#161614', edge: '#2a2a27' },
      text: null,
      link: 'https://www.penguinrandomhouse.com/books/327943/1984-by-george-orwell/9780451524935/',
    },
    {
      id: 'elon-musk', title: 'Elon Musk', author: 'Walter Isaacson', translator: null,
      edition: { publisher: 'Simon & Schuster', format: 'Hardcover with dust jacket', isbn13: '9781982181284', year: 2023, pages: 688 },
      binding: 'hardcover', w: 6.13 * IN, h: 9.25 * IN, t: 1.55 * IN,
      dims: {
        w: { mm: 155.7, source: 'target.com A-88683072 6.13 in (fetched); Bookshop.org 155.6 mm (snippet)', confidence: 'retail' },
        h: { mm: 235.0, source: 'target.com 9.25 in (fetched); Bookshop.org 234.9 mm (snippet)', confidence: 'retail' },
        t: { mm: 39.4, source: 'target.com 1.55 in (fetched); biblio.com 1.55 in (snippet)', confidence: 'retail', alt: 'Bookshop.org 48.3 mm (snippet) — disagrees; not used' },
      },
      look: { bg: '#121210', ink: '#F5F2EB', accent: '#9A9A94', spineBg: '#121210', edge: '#121210', boards: '#1c1d22' },
      text: null,
      link: 'https://www.simonandschuster.com/books/Elon-Musk/Walter-Isaacson/9781982181284',
    },
    {
      id: 'iliad', title: 'The Iliad', author: 'Homer', translator: 'Robert Fagles',
      credits: 'Translated by Robert Fagles · Introduction and notes by Bernard Knox',
      edition: { publisher: 'Penguin Classics Deluxe Edition', format: 'Paperback with French flaps, deckle-edged paper', isbn13: '9780140275360', year: 1998, pages: 704 },
      binding: 'paperback', flaps: true, deckle: true, w: 145, h: 214, t: 44,
      dims: {
        w: { mm: 145, source: 'penguin.co.uk/books/24486 (fetched) and theportobellobookshop.com (fetched): 214 × 145 × 44 mm', confidence: 'publisher', alt: 'PRH US trim 5-5/8 in = 142.9 mm (the French-flap cover overhangs the trim)' },
        h: { mm: 214, source: 'penguin.co.uk (fetched); PRH trim 8-7/16 in = 214.3 mm', confidence: 'publisher' },
        t: { mm: 44, source: 'penguin.co.uk (fetched); theportobellobookshop.com (fetched)', confidence: 'publisher', alt: 'QBD 46 mm (snippet); Target 1.9 in (snippet)' },
      },
      look: { bg: '#2A2118', ink: '#D4AE63', accent: '#8C6A3A', spineBg: '#2A2118', edge: '#efe6cf' },
      text: { file: 'media/books/iliad-butler.json', provenance: 'media/books/iliad-butler.provenance.json',
        label: 'Samuel Butler’s prose translation (1898)', notice: 'A separate public-domain reading edition. This is not the Robert Fagles translation shown on the desk.' },
      link: 'https://www.penguinrandomhouse.com/books/326622/the-iliad-by-homer-translated-by-robert-fagles-introduction-and-notes-by-bernard-knox/9780140275360/',
    },
    {
      id: 'my-inventions', title: 'My Inventions', subtitle: 'The Autobiography of Nikola Tesla', author: 'Nikola Tesla', translator: null,
      edition: { publisher: 'Waking Lion Press', format: 'Paperback (listed as large print in the brief; not confirmed)', isbn13: '9781600964688', year: 2008, pages: 124 },
      binding: 'paperback', w: 5.5 * IN, h: 8.5 * IN, t: 0.29 * IN,
      dims: {
        w: { mm: 139.7, source: 'barnesandnoble.com/w/…/1014414153 “5.5-by-8.5-inch format” (fetched); booklender.com 5.5 × 8.5 in (fetched)', confidence: 'retail' },
        h: { mm: 215.9, source: 'as width', confidence: 'retail' },
        t: { mm: 7.4, source: 'brief register 0.29 in (B&N product details were empty when fetched)', confidence: 'catalog, unverified', note: 'consistent with 124 pp at ~0.11 mm per leaf + cover (estimate 7 mm)' },
      },
      look: { bg: '#2F4B4E', ink: '#F1EBDD', accent: '#C9A35A', spineBg: '#2F4B4E', edge: '#294244' },
      text: { file: 'media/books/my-inventions.json', provenance: 'media/books/my-inventions.provenance.json',
        label: 'The six 1919 Electrical Experimenter installments', notice: 'Public-domain magazine text (Wikisource transcription). Not the Waking Lion Press edition; figures omitted.' },
      link: 'https://www.barnesandnoble.com/w/my-inventions-large-print-edition-nikola-tesla/1014414153',
    },
  ];
  const BOOK = Object.create(null);
  for (const b of BOOKS) {
    b.w = b.dims.w.mm; b.h = b.dims.h.mm; b.t = b.dims.t.mm;           // the dims table is authoritative
    b.units = { w: b.w * MM, h: b.h * MM, t: b.t * MM };
    BOOK[b.id] = b;
  }
  const IDS = BOOKS.map((b) => b.id);

  /* ==========================================================================================
   * 2. Small math
   * ========================================================================================== */
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function mat(tx, ty, tz, yaw, roll) {          // translate · rotY(yaw) · rotZ(roll)
    const cy = Math.cos(yaw || 0), sy = Math.sin(yaw || 0), cr = Math.cos(roll || 0), sr = Math.sin(roll || 0);
    // rotY · rotZ columns
    return new Float32Array([
      cy * cr, sr, -sy * cr, 0,
      -cy * sr, cr, sy * sr, 0,
      sy, 0, cy, 0,
      tx, ty, tz, 1]);
  }
  function mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s;
    }
    return o;
  }
  const xform = (M, p) => [M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]];
  const originM = (o) => mat(o.x || 0, o.y || 0, o.z || 0, o.a || 0, 0);
  // Plan-view helpers (points [x, z]); local→world for yaw a: x' = x cos + z sin, z' = −x sin + z cos.
  function toWorld2(o, p) { const c = Math.cos(o.a || 0), s = Math.sin(o.a || 0); return [o.x + p[0] * c + p[1] * s, o.z - p[0] * s + p[1] * c]; }
  function toLocal2(o, p) { const c = Math.cos(o.a || 0), s = Math.sin(o.a || 0), dx = p[0] - o.x, dz = p[1] - o.z; return [dx * c - dz * s, dx * s + dz * c]; }
  function rectPoly(cx, cz, a, hx, hz) {
    const c = Math.cos(a), s = Math.sin(a);
    return [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([x, z]) => [cx + x * c + z * s, cz - x * s + z * c]);
  }
  function area(P) { let s = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; }
  function ccw(P) { return area(P) < 0 ? P.slice().reverse() : P; }
  // Convex ∩ convex (Sutherland–Hodgman).
  function clip(subject, clipper) {
    let out = ccw(subject); const C = ccw(clipper);
    for (let i = 0; i < C.length && out.length; i++) {
      const a = C[i], b = C[(i + 1) % C.length], inp = out; out = [];
      const side = (p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
      for (let j = 0; j < inp.length; j++) {
        const p = inp[j], q = inp[(j + 1) % inp.length], sp = side(p), sq = side(q);
        if (sp >= 0) out.push(p);
        if ((sp >= 0) !== (sq >= 0)) { const t = sp / (sp - sq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
      }
    }
    return out;
  }
  function hull(pts) {
    const P = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    if (P.length < 3) return P;
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }
  function inside(P, p, margin) {           // point inside convex polygon, at least `margin` from its edges
    const C = ccw(P); if (C.length < 3) return false;
    for (let i = 0; i < C.length; i++) {
      const a = C[i], b = C[(i + 1) % C.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      if (((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / L < (margin || 0)) return false;
    }
    return true;
  }
  function centroid(P) { let x = 0, z = 0; for (const p of P) { x += p[0]; z += p[1]; } return [x / P.length, z / P.length]; }

  /* ==========================================================================================
   * 3. Mesh builder (same contract as desk-objects.js: winding follows the vertex normals)
   * ========================================================================================== */
  class MeshBuilder {
    constructor(partNames) { this.partNames = partNames.slice(); this.pos = []; this.nor = []; this.uv = []; this.lists = Object.create(null); for (const n of partNames) this.lists[n] = []; }
    vert(p, n, uv) {
      const i = this.pos.length / 3, l = Math.hypot(n[0], n[1], n[2]) || 1;
      this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0] / l, n[1] / l, n[2] / l); this.uv.push(uv ? uv[0] : 0, uv ? uv[1] : 0);
      return i;
    }
    tri(part, a, b, c) {
      const P = this.pos, N = this.nor;
      const e1 = [P[3 * b] - P[3 * a], P[3 * b + 1] - P[3 * a + 1], P[3 * b + 2] - P[3 * a + 2]];
      const e2 = [P[3 * c] - P[3 * a], P[3 * c + 1] - P[3 * a + 1], P[3 * c + 2] - P[3 * a + 2]];
      const g = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      if (Math.hypot(g[0], g[1], g[2]) < 1e-18) return;
      const s = [N[3 * a] + N[3 * b] + N[3 * c], N[3 * a + 1] + N[3 * b + 1] + N[3 * c + 1], N[3 * a + 2] + N[3 * b + 2] + N[3 * c + 2]];
      if (g[0] * s[0] + g[1] * s[1] + g[2] * s[2] < 0) this.lists[part].push(a, c, b); else this.lists[part].push(a, b, c);
    }
    quad(part, a, b, c, d) { this.tri(part, a, b, c); this.tri(part, a, c, d); }
    poly(part, pts, n, uvFn) { const ids = pts.map((p) => this.vert(p, n, uvFn ? uvFn(p) : null)); for (let k = 1; k < ids.length - 1; k++) this.tri(part, ids[0], ids[k], ids[k + 1]); }
    box(part, x0, x1, y0, y1, z0, z1, faces, uvScale) {        // axis-aligned box, faces: string of 'xXyYzZ' to emit
      const F = faces || 'xXyYzZ', s = uvScale || 1;
      const q = (pts, n, uvf) => this.poly(part, pts, n, uvf);
      if (F.includes('x')) q([[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]], [-1, 0, 0], (p) => [p[2] * s, p[1] * s]);
      if (F.includes('X')) q([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], [1, 0, 0], (p) => [p[2] * s, p[1] * s]);
      if (F.includes('y')) q([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], (p) => [p[0] * s, p[2] * s]);
      if (F.includes('Y')) q([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [0, 1, 0], (p) => [p[0] * s, p[2] * s]);
      if (F.includes('z')) q([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], [0, 0, -1], (p) => [p[0] * s, p[1] * s]);
      if (F.includes('Z')) q([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], (p) => [p[0] * s, p[1] * s]);
    }
    build(extra) {
      const idx = [], parts = [];
      for (const name of this.partNames) { const l = this.lists[name]; parts.push({ name, first: idx.length, count: l.length }); for (let i = 0; i < l.length; i++) idx.push(l[i]); }
      const pos = new Float32Array(this.pos), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { if (pos[i + k] < min[k]) min[k] = pos[i + k]; if (pos[i + k] > max[k]) max[k] = pos[i + k]; }
      return Object.assign({ pos, nor: new Float32Array(this.nor), uv: new Float32Array(this.uv), idx: new Uint32Array(idx), parts, bounds: { min, max }, triangles: idx.length / 3 }, extra || {});
    }
  }
  function ih(a, b, c) {                          // integer hash → 0…1
    let h = Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  function vnoise3(x, y, z) {                     // value noise, smooth, −1…1 (deterministic)
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
    const a0 = ih(xi, yi, zi), a1 = ih(xi + 1, yi, zi), a2 = ih(xi, yi + 1, zi), a3 = ih(xi + 1, yi + 1, zi);
    const b0 = ih(xi, yi, zi + 1), b1 = ih(xi + 1, yi, zi + 1), b2 = ih(xi, yi + 1, zi + 1), b3 = ih(xi + 1, yi + 1, zi + 1);
    const p = a0 + (a1 - a0) * u, q = a2 + (a3 - a2) * u, r = b0 + (b1 - b0) * u, t = b2 + (b3 - b2) * u;
    const m = p + (q - p) * v, n = r + (t - r) * v;
    return 2 * (m + (n - m) * w) - 1;
  }

  /* ==========================================================================================
   * 4. Book geometry
   * ========================================================================================== */
  // The cover cross-section in the (z, y) plane, shared by the mesh and the cover canvas so the
  // printed spread lines up with the geometry: back (fore-edge → spine), spine, front (spine → fore).
  function bookProfile(id) {
    const b = BOOK[id]; if (!b) throw new Error('DeskLibrary: unknown book ' + id);
    const hard = b.binding === 'hardcover';
    const W = b.w, T = b.t;                                   // mm
    const ct = hard ? 2.6 : 0.35;                             // board / cover-stock thickness
    const bulge = hard ? Math.max(2.5, 0.2 * T) : Math.min(1.6, 0.16 * T);
    const p = hard ? 2 : 7;                                   // superellipse exponent: round case spine vs squared paperback spine
    const zj = W / 2 - bulge;                                 // the spine joint
    const groove = hard ? { c: zj - 8.5, w: 5.5, d: 0.9 } : null;   // hinge (French joint) groove in the boards
    const dip = (z) => { if (!groove) return 0; const t = (z - groove.c) / (groove.w / 2); return Math.abs(t) < 1 ? groove.d * 0.5 * (1 + Math.cos(Math.PI * t)) : 0; };
    const pts = [];                                            // {z, y, part}
    const nPanel = hard ? 26 : 6;
    const panel = (y0, sgn, part, dir) => {
      for (let i = 0; i <= nPanel; i++) {
        const t = i / nPanel;
        let z = dir > 0 ? -W / 2 + t * (zj + W / 2) : zj - t * (zj + W / 2);
        pts.push({ z, y: y0 + sgn * dip(z), part: groove && Math.abs(z - groove.c) < groove.w / 2 ? 'hinge' : part });
      }
    };
    if (groove) {
      // explicit sampling: fore-edge … groove (fine) … joint
      const zs = [];
      const add = (a, c, n) => { for (let i = 0; i < n; i++) zs.push(a + (c - a) * i / n); };
      add(-W / 2, groove.c - groove.w / 2, 4); add(groove.c - groove.w / 2, groove.c + groove.w / 2, 8); add(groove.c + groove.w / 2, zj, 2); zs.push(zj);
      for (const z of zs) pts.push({ z, y: dip(z), part: Math.abs(z - groove.c) < groove.w / 2 - 1e-9 ? 'hinge' : 'back' });
    } else panel(0, 1, 'back', 1);
    const nS = hard ? 20 : 14;
    for (let i = 1; i < nS; i++) {
      const th = -Math.PI / 2 + Math.PI * i / nS, c = Math.cos(th), s = Math.sin(th);
      const ce = Math.pow(Math.abs(c), 2 / p), se = Math.sign(s) * Math.pow(Math.abs(s), 2 / p);
      pts.push({ z: zj + bulge * ce, y: T / 2 + (T / 2) * se, part: 'spine' });
    }
    if (groove) {
      const zs = [];
      const add = (a, c, n) => { for (let i = 0; i < n; i++) zs.push(a + (c - a) * i / n); };
      add(zj, groove.c + groove.w / 2, 2); add(groove.c + groove.w / 2, groove.c - groove.w / 2, 8); add(groove.c - groove.w / 2, -W / 2, 4); zs.push(-W / 2);
      for (const z of zs) pts.push({ z, y: T - dip(z), part: Math.abs(z - groove.c) < groove.w / 2 - 1e-9 ? 'hinge' : 'front' });
    } else panel(T, -1, 'front', -1);
    // arc length → u; segment part = part of its end point (spine segments touching the joint count as spine)
    let L = 0; pts[0].s = 0;
    for (let i = 1; i < pts.length; i++) { L += Math.hypot(pts[i].z - pts[i - 1].z, pts[i].y - pts[i - 1].y); pts[i].s = L; }
    for (const q of pts) q.u = q.s / L;
    // outward normals (path is CCW in (z, y)): n = (t_y, −t_z)
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], c = pts[Math.min(pts.length - 1, i + 1)];
      const tz = c.z - a.z, ty = c.y - a.y, l = Math.hypot(tz, ty) || 1;
      pts[i].nz = ty / l; pts[i].ny = -tz / l;
    }
    const iJ0 = pts.findIndex((q) => q.part === 'spine') - 1, iJ1 = pts.length - 1 - pts.slice().reverse().findIndex((q) => q.part === 'spine') + 1;
    const layout = { back: [0, pts[iJ0].u], spine: [pts[iJ0].u, pts[iJ1].u], front: [pts[iJ1].u, 1], lengthMM: L, heightMM: b.h };
    return { b, hard, W, T, H: b.h, ct, bulge, p, zj, groove, pts, layout };
  }

  /**
   * bookMesh(id) → mesh in scene units, book local frame (see header). Parts (always present, some
   * may be empty): front, spine, back, hinge (printed: mode 2 with the book's cover canvas, uv over
   * the whole spread), flaps (jacket / French flaps, inside), inner (inside of the covers,
   * endpapers), edges (cover-stock / jacket fold edges), boards (hardcover board edges: cloth),
   * headband, pages (mode 3: uv.y runs 0.07…0.93 across the thickness, uv.x along the edge).
   * mesh.layout gives the u ranges of back/spine/front in the printed spread.
   */
  function bookMesh(id) {
    const P = bookProfile(id), b = P.b, S = MM;
    const { W, T, H, ct, hard, zj, bulge, pts } = P;
    const B = new MeshBuilder(['front', 'spine', 'back', 'hinge', 'flaps', 'inner', 'edges', 'boards', 'headband', 'pages']);
    const v3 = (x, y, z) => [x * S, y * S, z * S];
    const x0 = -H / 2, x1 = H / 2;
    // --- outer printed surface: one strip per profile segment, two rows along x
    const outer0 = [], outer1 = [];
    for (const q of pts) {
      const n = [0, q.ny, q.nz];
      outer0.push(B.vert(v3(x0, q.y, q.z), n, [q.u, 0]));
      outer1.push(B.vert(v3(x1, q.y, q.z), n, [q.u, 1]));
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const pa = pts[i].part, pb = pts[i + 1].part;
      const part = pa === 'hinge' || pb === 'hinge' ? 'hinge' : (pa === 'spine' || pb === 'spine') ? 'spine' : pb;
      B.quad(part, outer0[i], outer0[i + 1], outer1[i + 1], outer1[i]);
    }
    // --- inner surface (offset by the board / cover thickness)
    const inn = pts.map((q) => ({ z: q.z - q.nz * ct, y: q.y - q.ny * ct }));
    inn[0].z = pts[0].z; inn[inn.length - 1].z = pts[pts.length - 1].z;          // fore-edges cut square
    const i0 = [], i1 = [];
    for (let i = 0; i < pts.length; i++) {
      const n = [0, -pts[i].ny, -pts[i].nz];
      i0.push(B.vert(v3(x0, inn[i].y, inn[i].z), n, [0, 0])); i1.push(B.vert(v3(x1, inn[i].y, inn[i].z), n, [0, 0]));
    }
    for (let i = 0; i < pts.length - 1; i++) B.quad('inner', i0[i], i0[i + 1], i1[i + 1], i1[i]);
    // --- cut edges: fore-edges (front and back) and the head/tail caps of the cover shell
    const last = pts.length - 1;
    for (const k of [0, last]) {
      const n = [0, 0, -1];
      B.poly('edges', [v3(x0, pts[k].y, pts[k].z), v3(x1, pts[k].y, pts[k].z), v3(x1, inn[k].y, inn[k].z), v3(x0, inn[k].y, inn[k].z)], n);
    }
    for (const [x, sx] of [[x0, -1], [x1, 1]]) {
      const n = [sx, 0, 0];
      const capPart = hard ? 'boards' : 'edges';
      for (let i = 0; i < last; i++) {
        const a = B.vert(v3(x, pts[i].y, pts[i].z), n), c = B.vert(v3(x, pts[i + 1].y, pts[i + 1].z), n);
        const d = B.vert(v3(x, inn[i + 1].y, inn[i + 1].z), n), e = B.vert(v3(x, inn[i].y, inn[i].z), n);
        B.quad(capPart, a, c, d, e);
      }
    }
    // --- page block
    const sq = hard ? 3.0 : b.flaps ? 1.3 : 0.3;             // squares (board overhang) / cover overhang
    const px0 = x0 + sq, px1 = x1 - sq;
    const py0 = ct + 0.25, py1 = T - ct - 0.25;
    const pyc = (py0 + py1) / 2, phy = (py1 - py0) / 2;
    const conc = hard ? Math.min(3.2, 0.42 * bulge) : 0;     // rounded-and-backed: concave fore-edge
    const zFore = (y) => -W / 2 + sq + conc * (1 - Math.pow((y - pyc) / phy, 2));
    const zSpine = (y) => {
      const r = (y - pyc) / phy, k = Math.max(0, bulge - ct - 0.3);
      return zj + (hard ? k * Math.sqrt(Math.max(0, 1 - r * r)) : k);
    };
    const deck = b.deckle ? (x, y) => 0.55 * (0.5 + 0.5 * vnoise3(x * 0.9, y * 2.2, 3.1)) + 0.35 * (0.5 + 0.5 * vnoise3(x * 3.7, y * 0.6, 7.7)) : () => 0;
    const NY = 12, NX = b.deckle ? 90 : 10;
    const vOf = (y) => 0.07 + 0.86 * (y - py0) / (py1 - py0);
    for (const [x, sx] of [[px0, -1], [px1, 1]]) {           // head and tail faces
      const n = [sx, 0, 0], L = [], R = [];
      for (let j = 0; j <= NY; j++) {
        const y = py0 + (py1 - py0) * j / NY, zf = zFore(y) + deck(x, y), zs = zSpine(y);
        L.push(B.vert(v3(x, y, zf), n, [0, vOf(y)])); R.push(B.vert(v3(x, y, zs), n, [1, vOf(y)]));
      }
      for (let j = 0; j < NY; j++) B.quad('pages', L[j], L[j + 1], R[j + 1], R[j]);
    }
    {                                                          // fore-edge face
      const G = [];
      for (let i = 0; i <= NX; i++) {
        const x = px0 + (px1 - px0) * i / NX, row = [];
        for (let j = 0; j <= NY; j++) {
          const y = py0 + (py1 - py0) * j / NY, h = 0.01;
          const dz = (zFore(y + h) - zFore(y - h)) / (2 * h);
          row.push(B.vert(v3(x, y, zFore(y) + deck(x, y)), [0, dz, -1], [(x - px0) / (px1 - px0), vOf(y)]));
        }
        G.push(row);
      }
      for (let i = 0; i < NX; i++) for (let j = 0; j < NY; j++) B.quad('pages', G[i][j], G[i][j + 1], G[i + 1][j + 1], G[i + 1][j]);
    }
    // --- headbands (hardcover): small coloured beads at head and tail inside the spine
    if (hard) {
      const zs = zSpine(pyc), bw = 1.6;
      B.box('headband', px0 - 0.9, px0, py0 + 1, py1 - 1, zs - bw, zs, 'xyYz');
      B.box('headband', px1, px1 + 0.9, py0 + 1, py1 - 1, zs - bw, zs, 'XyYz');
      // (box() works in mm here; those vertices are rescaled to units after build)
    }
    // --- flaps: dust-jacket flaps (hardcover) or French flaps (Iliad), lying on the inner covers
    if (hard || b.flaps) {
      const fw = hard ? 82 : 92, inset = hard ? 0 : 0.6;
      const yb = ct + 0.12, yf = T - ct - 0.12;
      B.poly('flaps', [v3(x0 + inset, yb, -W / 2 + 0.2), v3(x1 - inset, yb, -W / 2 + 0.2), v3(x1 - inset, yb, -W / 2 + fw), v3(x0 + inset, yb, -W / 2 + fw)], [0, 1, 0]);
      B.poly('flaps', [v3(x0 + inset, yf, -W / 2 + 0.2), v3(x1 - inset, yf, -W / 2 + 0.2), v3(x1 - inset, yf, -W / 2 + fw), v3(x0 + inset, yf, -W / 2 + fw)], [0, -1, 0]);
    }
    const mesh = B.build({
      id, layout: P.layout, binding: b.binding,
      dims: { w: W * S, h: H * S, t: T * S, mm: { w: W, h: H, t: T } },
    });
    if (hard) {
      const hb = mesh.parts.find((p) => p.name === 'headband');
      const seen = new Set();
      for (let i = hb.first; i < hb.first + hb.count; i++) { const v = mesh.idx[i]; if (seen.has(v)) continue; seen.add(v); for (let k = 0; k < 3; k++) mesh.pos[3 * v + k] *= S; }
      mesh.bounds = boundsOf(mesh.pos);
    }
    return mesh;
  }
  function boundsOf(pos) {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { if (pos[i + k] < min[k]) min[k] = pos[i + k]; if (pos[i + k] > max[k]) max[k] = pos[i + k]; }
    return { min, max };
  }

  /* ==========================================================================================
   * 5. Typographic substitute covers (runtime canvas) + art hook
   * ========================================================================================== */
  const FONTS = { serif: '"Newsreader", "Iowan Old Style", Georgia, serif', sans: '"Inter", "Helvetica Neue", Arial, sans-serif', mono: '"IBM Plex Mono", Menlo, monospace' };
  const art = Object.create(null);         // id → {image|canvas|draw}
  let artVersion = 0;
  const listeners = Object.create(null);
  function emit(type, detail) { (listeners[type] || []).slice().forEach((f) => { try { f(detail); } catch (e) { /* keep going */ } }); }
  function on(type, fn) { (listeners[type] = listeners[type] || []).push(fn); return () => { listeners[type] = (listeners[type] || []).filter((f) => f !== fn); }; }

  function createCanvas(w, h) {
    if (typeof OffscreenCanvas !== 'undefined' && typeof document === 'undefined') return new OffscreenCanvas(w, h);
    if (typeof document !== 'undefined') { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
    return null;
  }
  /** Pixel layout of a book's cover spread: {width, height, pxPerMM, back:{x,w}, spine:{x,w}, front:{x,w}}. */
  function coverLayout(id, opts) {
    const P = bookProfile(id), L = P.layout, maxPx = (opts && opts.maxPx) || 2048;
    const k = Math.min((opts && opts.pxPerMM) || 6, maxPx / Math.max(L.lengthMM, L.heightMM));
    const width = Math.round(L.lengthMM * k), height = Math.round(L.heightMM * k);
    const seg = (r) => ({ x: r[0] * width, w: (r[1] - r[0]) * width });
    return { width, height, pxPerMM: k, back: seg(L.back), spine: seg(L.spine), front: seg(L.front), uv: L };
  }
  function fitFont(ctx, text, family, weight, maxW, startPx, minPx, style) {
    let px = startPx;
    for (; px > minPx; px -= Math.max(1, px * 0.04)) { ctx.font = `${style || ''} ${weight} ${px}px ${family}`; if (ctx.measureText(text).width <= maxW) break; }
    ctx.font = `${style || ''} ${weight} ${px}px ${family}`;
    return px;
  }
  function wrapLines(ctx, text, maxW) {
    const words = String(text).split(/\s+/), lines = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
    if (cur) lines.push(cur); return lines;
  }
  const isbnHyph = (s) => s.replace(/^(\d{3})(\d)(\d{2,7})(\d{1,6})(\d)$/, (m, a, b, c, d, e) => `${a}-${b}-${c}-${d}-${e}`);
  /**
   * coverCanvas(id, opts?) → a canvas with the full printed spread (back | spine | front, head at
   * the top, uv (0,0) = top-left; upload with UNPACK_FLIP_Y false). A registered art hook replaces
   * the typographic substitute. Returns null where no canvas is available (node).
   */
  function coverCanvas(id, opts) {
    const L = coverLayout(id, opts), c = (opts && opts.canvas) || createCanvas(L.width, L.height);
    if (!c) return null;
    c.width = L.width; c.height = L.height;
    const ctx = c.getContext('2d'), b = BOOK[id], hook = art[id];
    if (hook && (hook.image || hook.canvas)) { ctx.drawImage(hook.image || hook.canvas, 0, 0, L.width, L.height); return c; }
    drawTypographic(ctx, b, L);
    if (hook && hook.draw) hook.draw(ctx, L, b);
    return c;
  }
  function drawTypographic(ctx, b, L) {
    const k = L.pxPerMM, H = L.height, lk = b.look;
    ctx.fillStyle = lk.bg; ctx.fillRect(0, 0, L.width, H);
    ctx.fillStyle = lk.spineBg; ctx.fillRect(L.spine.x, 0, L.spine.w, H);
    ctx.textBaseline = 'alphabetic';
    // ---- front
    const fx = L.front.x, fw = L.front.w, m = 13 * k;
    ctx.fillStyle = lk.ink; ctx.textAlign = 'left';
    // a hairline frame keeps it bookish; square corners, no gradient
    ctx.strokeStyle = lk.accent; ctx.lineWidth = Math.max(1, 0.35 * k);
    ctx.strokeRect(fx + 7 * k, 7 * k, fw - 14 * k, H - 14 * k);
    const titleLines = b.title === '1984' ? ['1984'] : b.title.split(' ').length > 2 && fw < 140 * k ? wrapTitle(b.title) : [b.title];
    let tp = Math.min(b.title === '1984' ? 34 * k : 17 * k, fw * 0.22);
    ctx.font = `600 ${tp}px ${FONTS.serif}`;
    const widest = Math.max(...titleLines.map((t) => ctx.measureText(t).width));
    if (widest > fw - 2 * m) { tp *= (fw - 2 * m) / widest; ctx.font = `600 ${tp}px ${FONTS.serif}`; }
    let y = H * 0.30;
    for (const t of titleLines) { ctx.fillText(t, fx + m, y); y += tp * 1.05; }
    if (b.subtitle) {
      ctx.font = `italic 400 ${5.2 * k}px ${FONTS.serif}`; ctx.fillStyle = lk.accent;
      for (const t of wrapLines(ctx, b.subtitle, fw - 2 * m)) { ctx.fillText(t, fx + m, y + 2 * k); y += 7 * k; }
      ctx.fillStyle = lk.ink;
    }
    ctx.fillStyle = lk.accent; ctx.fillRect(fx + m, y + 4 * k, 24 * k, Math.max(1, 0.6 * k));
    ctx.fillStyle = lk.ink;
    fitFont(ctx, b.author.toUpperCase(), FONTS.sans, 500, fw - 2 * m, 6 * k, 3 * k);
    ctx.fillText(spaced(b.author.toUpperCase()), fx + m, y + 15 * k);
    if (b.translator) {
      ctx.font = `italic 400 ${4.6 * k}px ${FONTS.serif}`; ctx.fillStyle = lk.ink;
      ctx.fillText('Translated by ' + b.translator, fx + m, y + 23 * k);
    }
    ctx.font = `400 ${2.6 * k}px ${FONTS.mono}`; ctx.fillStyle = lk.accent;
    ctx.fillText('SUBSTITUTE TYPOGRAPHIC BINDING', fx + m, H - 12 * k);
    // ---- spine: top-to-bottom (rotate 90° clockwise), title then author
    const sx = L.spine.x, sw = L.spine.w;
    ctx.save(); ctx.translate(sx + sw / 2, 0); ctx.rotate(Math.PI / 2);
    const avail = H - 24 * k, cap = Math.min(sw * 0.62, 11 * k);
    const sep = '   ';
    let tpx = cap, apx = cap * 0.62;
    const measure = () => { ctx.font = `600 ${tpx}px ${FONTS.serif}`; const a = ctx.measureText(b.title).width; ctx.font = `500 ${apx}px ${FONTS.sans}`; return a + ctx.measureText(sep + spaced(b.author.toUpperCase())).width; };
    let wTot = measure();
    if (wTot > avail) { const f = avail / wTot; tpx *= f; apx *= f; wTot = measure(); }
    let sxp = 14 * k;
    ctx.textBaseline = 'middle'; ctx.fillStyle = lk.ink;
    ctx.font = `600 ${tpx}px ${FONTS.serif}`; ctx.fillText(b.title, sxp, 0);
    sxp += ctx.measureText(b.title).width;
    ctx.font = `500 ${apx}px ${FONTS.sans}`; ctx.fillStyle = lk.accent === '#D2462B' ? lk.ink : lk.accent;
    ctx.fillText(sep + spaced(b.author.toUpperCase()), sxp, 0);
    ctx.restore();
    // ---- back: edition facts only (no blurbs, no logos, no barcode)
    const bx = L.back.x, bw = L.back.w;
    ctx.textBaseline = 'alphabetic'; ctx.fillStyle = lk.ink; ctx.textAlign = 'left';
    ctx.font = `600 ${7 * k}px ${FONTS.serif}`;
    ctx.fillText(b.title, bx + m, 30 * k);
    ctx.font = `400 ${4.2 * k}px ${FONTS.serif}`;
    let by = 40 * k;
    const facts = [b.author + (b.credits ? '. ' + b.credits : ''), b.edition.publisher + ', ' + b.edition.year + '. ' + b.edition.format + ', ' + b.edition.pages + ' pages.'];
    for (const f of facts) for (const t of wrapLines(ctx, f, bw - 2 * m)) { ctx.fillText(t, bx + m, by); by += 6 * k; }
    ctx.font = `400 ${3 * k}px ${FONTS.mono}`; ctx.fillStyle = lk.accent;
    const note = ['Substitute typographic binding made for this desk.', 'Not the publisher’s cover art.', 'ISBN ' + isbnHyph(b.edition.isbn13)];
    by = H - 26 * k;
    for (const t of note) { ctx.fillText(t, bx + m, by); by += 5 * k; }
  }
  function wrapTitle(t) { const w = t.split(' '), h = Math.ceil(w.length / 2); return [w.slice(0, h).join(' '), w.slice(h).join(' ')]; }
  function spaced(s) { return s.split('').join('\u200A'); }
  /** setArt(id, {image|canvas} | {draw(ctx, layout, book)} | null): swap in permitted edition art. */
  function setArt(id, hook) { if (!BOOK[id]) throw new Error('DeskLibrary.setArt: unknown book ' + id); if (hook) art[id] = hook; else delete art[id]; artVersion++; emit('art', { id, version: artVersion }); }

  /* ==========================================================================================
   * 6. Shelf, bookends and sculptures (all in mm internally, built in scene units)
   * ========================================================================================== */
  const SHELF = { L: 440, D: 185, board: 18, plinth: 12, inset: 14, rail: 22, railT: 9 };   // mm
  SHELF.top = SHELF.plinth + SHELF.board;                     // standing surface height (30 mm)
  const BOOKEND = { w: 110, d: 110, base: 12, plateT: 2.5, plateH: 150, plateD: 104 };       // mm
  const MAX_LEAN = 0.32;                                        // rad (~18°)

  /** shelfMesh() → low open-ended walnut shelf: board on a recessed plinth, a slim back rail.
   *  Local frame: centred, desk at y = 0, books stand on y = SHELF.top along x, spines toward +z.
   *  Parts: wood (mode 12, grain along U), endgrain (board ends, darker), felt (underside pads). */
  function shelfMesh() {
    const B = new MeshBuilder(['wood', 'endgrain', 'felt']), S = MM;
    const { L, D, board, plinth, inset, rail, railT } = SHELF;
    const u = (a) => a * S;
    const woodBox = (x0, x1, y0, y1, z0, z1, faces, endFaces) => {
      // grain along x: U = x, V = z (top/bottom) or y (front/back)
      const q = (part, pts, n, uvf) => B.poly(part, pts.map((p) => [u(p[0]), u(p[1]), u(p[2])]), n, uvf);
      const uvXZ = (p) => [p[0] / 281.25, p[2] / 281.25], uvXY = (p) => [p[0] / 281.25, p[1] / 281.25 + 0.37], uvZY = (p) => [p[2] / 281.25, p[1] / 281.25];
      if (faces.includes('Y')) q('wood', [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [0, 1, 0], uvXZ);
      if (faces.includes('y')) q('wood', [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], uvXZ);
      if (faces.includes('Z')) q('wood', [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], uvXY);
      if (faces.includes('z')) q('wood', [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], [0, 0, -1], uvXY);
      if (endFaces.includes('x')) q('endgrain', [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]], [-1, 0, 0], uvZY);
      if (endFaces.includes('X')) q('endgrain', [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], [1, 0, 0], uvZY);
    };
    // board with a small chamfer on the top front edge (two strips)
    const c = 2;
    woodBox(-L / 2, L / 2, plinth, plinth + board - c, -D / 2, D / 2, 'yz', 'xX');
    woodBox(-L / 2, L / 2, plinth + board - c, plinth + board, -D / 2, D / 2 - c, 'Y', 'xX');
    {
      const n = [0, 1, 1];
      B.poly('wood', [[-L / 2, plinth + board - c, D / 2], [L / 2, plinth + board - c, D / 2], [L / 2, plinth + board, D / 2 - c], [-L / 2, plinth + board, D / 2 - c]].map((p) => p.map(u)), n, (p) => [p[0] / S / 281.25, 0.2]);
      B.poly('wood', [[-L / 2, plinth, D / 2], [L / 2, plinth, D / 2], [L / 2, plinth + board - c, D / 2], [-L / 2, plinth + board - c, D / 2]].map((p) => p.map(u)), [0, 0, 1], (p) => [p[0] / S / 281.25, p[1] / S / 281.25 + 0.37]);
      B.poly('endgrain', [[-L / 2, plinth + board - c, D / 2], [-L / 2, plinth + board, D / 2 - c], [-L / 2, plinth + board - c, D / 2 - c]].map((p) => p.map(u)), [-1, 0, 0]);
      B.poly('endgrain', [[L / 2, plinth + board - c, D / 2], [L / 2, plinth + board, D / 2 - c], [L / 2, plinth + board - c, D / 2 - c]].map((p) => p.map(u)), [1, 0, 0]);
      B.poly('endgrain', [[-L / 2, plinth, D / 2], [-L / 2, plinth + board - c, D / 2], [-L / 2, plinth + board - c, D / 2 - c], [-L / 2, plinth, D / 2 - c]].map((p) => p.map(u)), [-1, 0, 0]);
      B.poly('endgrain', [[L / 2, plinth, D / 2], [L / 2, plinth + board - c, D / 2], [L / 2, plinth + board - c, D / 2 - c], [L / 2, plinth, D / 2 - c]].map((p) => p.map(u)), [1, 0, 0]);
    }
    // recessed plinth (shadow gap), open at the ends like the board
    woodBox(-L / 2 + inset * 2.2, L / 2 - inset * 2.2, 0.8, plinth, -D / 2 + inset, D / 2 - inset, 'zZ', 'xX');
    // slim back rail along the rear edge
    woodBox(-L / 2, L / 2, plinth + board, plinth + board + rail, -D / 2, -D / 2 + railT, 'YzZ', 'xX');
    // felt pads
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const cx = sx * (L / 2 - inset * 2.2 - 12), cz = sz * (D / 2 - inset - 12);
      B.box('felt', u(cx - 10), u(cx + 10), 0, u(0.8), u(cz - 10), u(cz + 10), 'xXyzZ');
    }
    return B.build({ dims: { L: L * S, D: D * S, top: SHELF.top * S, mm: Object.assign({}, SHELF) } });
  }

  // ---- signed-distance sculpting kit (mm) ------------------------------------------------------
  const V = {
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len: (a) => Math.hypot(a[0], a[1], a[2]),
    mix: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
  };
  // tapered capsule: radius ra at a → rb at b
  function sdCone(p, a, b, ra, rb) {
    const ba = V.sub(b, a), pa = V.sub(p, a), L2 = V.dot(ba, ba) || 1e-9;
    const h = clamp(V.dot(pa, ba) / L2, 0, 1);
    const d = Math.hypot(pa[0] - ba[0] * h, pa[1] - ba[1] * h, pa[2] - ba[2] * h);
    return d - (ra + (rb - ra) * h);
  }
  function sdEll(p, c, r) {                         // ellipsoid (iq's bound-corrected approximation)
    const q = [(p[0] - c[0]) / r[0], (p[1] - c[1]) / r[1], (p[2] - c[2]) / r[2]];
    const k0 = Math.hypot(q[0], q[1], q[2]);
    const k1 = Math.hypot(q[0] / r[0], q[1] / r[1], q[2] / r[2]) || 1e-9;
    return k0 * (k0 - 1) / k1;
  }
  function sdBox(p, c, h, r) {
    const q = [Math.abs(p[0] - c[0]) - h[0] + r, Math.abs(p[1] - c[1]) - h[1] + r, Math.abs(p[2] - c[2]) - h[2] + r];
    return Math.hypot(Math.max(q[0], 0), Math.max(q[1], 0), Math.max(q[2], 0)) + Math.min(Math.max(q[0], q[1], q[2]), 0) - r;
  }
  function smin(a, b, k) { const h = clamp(0.5 + 0.5 * (b - a) / k, 0, 1); return b + (a - b) * h - k * h * (1 - h); }
  function smax(a, b, k) { return -smin(-a, -b, k); }
  // rotate point p about the y axis around c by ang (to build an oriented ellipsoid cheaply)
  function rotY(p, c, ang) { const s = Math.sin(ang), co = Math.cos(ang), x = p[0] - c[0], z = p[2] - c[2]; return [c[0] + x * co - z * s, p[1], c[2] + x * s + z * co]; }
  function rotZ(p, c, ang) { const s = Math.sin(ang), co = Math.cos(ang), x = p[0] - c[0], y = p[1] - c[1]; return [c[0] + x * co - y * s, c[1] + x * s + y * co, p[2]]; }

  /* The Thinker — after Rodin, the Cleveland Museum of Art's south-entrance bronze, 1917.42 (CC0
   * record; enlarged cast, 182.9 × 98.4 × 142.2 cm). Faces +x, right side toward +z, his seat on an
   * irregular rock; the base flares into torn, curled lips recalling the cast's 1970 bomb damage.
   * Pose: compact forward hunch, RIGHT elbow on the LEFT knee, back of the right hand / knuckles at
   * the mouth, left forearm across the left knee with the wrist hanging, big Rodin hands and feet.
   * Millimetres; y = 0 is the top of the bookend base. Total height ≈ 112 mm. */
  const THINKER_K = 1.2, THINKER_HIP = [-18, 46, 0], THINKER_HIP_AT = [-21, 35, 0];
  function thinkerSDF(p) {
    const x = p[0], y = p[1], z = p[2];
    // rock seat: lumpy rounded block, lower toward the back
    let rock = sdBox(p, [-22, 13, 0], [25, 13, 23], 8);
    rock += 2.0 * vnoise3(x * 0.1, y * 0.1, z * 0.1) + 0.35 * vnoise3(x * 0.3, y * 0.3, z * 0.3);
    rock = smax(rock, y - 26 - 0.08 * (x + 22) - 1.2 * vnoise3(x * 0.15, 1, z * 0.15), 4);
    // the torn flange in front (the plinth and feet were blown open in 1970 and left so)
    let flange = sdBox(rotZ(p, [16, 5, 0], -0.18), [16, 5, 0], [22, 2.0, 25], 1.4);
    flange += 1.0 * vnoise3(x * 0.15, y * 0.4, z * 0.15);
    flange = smax(flange, Math.hypot(x - 8, z * 1.05) - (29 + 6 * vnoise3(x * 0.06, 0, z * 0.06)), 3);
    const curls = Math.min(sdCone(p, [34, 6, -19], [42, 15, -25], 2.2, 1.0), sdCone(p, [-38, 6, 21], [-47, 12, 28], 2.3, 1.0));
    const base = smin(smin(rock, flange, 5), curls, 2.5);
    // the figure is modelled at its own scale and set on the rock, enlarged by THINKER_K
    const K = THINKER_K, q = [(x - THINKER_HIP_AT[0]) / K + THINKER_HIP[0], (y - THINKER_HIP_AT[1]) / K + THINKER_HIP[1], z / K];
    return smin(K * thinkerFigure(q), base, 2.5);
  }
  function thinkerFigure(p) {
    // torso: a long hunched curve, chest tipped down toward the knees
    const pelvis = sdEll(p, [-18, 46, 0], [14, 9, 17]);
    const abdomen = sdEll(rotZ(p, [-10, 57, 0], 0.5), [-10, 57, 0], [8.5, 11, 13]);
    const chest = sdEll(rotZ(p, [0, 66, 0], 0.95), [0, 66, 0], [10, 11, 15]);
    const back = sdEll(rotZ(p, [-6, 72, 0], 1.0), [-6, 72, 0], [8, 7, 15.5]);
    let torso = smin(smin(pelvis, abdomen, 7), smin(chest, back, 6), 6);
    const shR = [5, 74, 14], shL = [-2, 77, -16];               // right shoulder forward and lower
    torso = smin(torso, sdCone(p, shL, shR, 5.4, 5.2), 6);      // one broad shoulder line
    // neck and bowed head
    const neck = sdCone(p, [1, 76, -1], [10, 81, -1], 5.8, 4.6);
    // bowed: the occiput is the high point, the face looks down at the fist
    const skull = sdEll(rotZ(p, [13, 83, -1], 0.75), [13, 83, -1], [6.3, 7.8, 6.1]);
    const face = sdEll(rotZ(p, [17.5, 79.5, -1], 0.9), [17.5, 79.5, -1], [3.4, 5, 4.6]);
    const head = smin(skull, face, 2.5);
    // legs: massive thighs, knees apart, shins down into the torn base
    const hipL = [-16, 45, -10], hipR = [-16, 45, 10];
    const kneeL = [20, 52, -11], kneeR = [18, 49, 13];
    const ankleL = [15, 11, -13], ankleR = [6, 12, 15];
    const thighs = Math.min(sdCone(p, hipL, kneeL, 10, 7), sdCone(p, hipR, kneeR, 10, 7));
    const shins = Math.min(sdCone(p, kneeL, ankleL, 6.6, 4), sdCone(p, kneeR, ankleR, 6.6, 4));
    const calves = Math.min(sdEll(p, [14, 36, -13.5], [5.4, 9.5, 5.6]), sdEll(p, [9, 35, 16], [5.4, 9.5, 5.6]));
    const feet = Math.min(sdEll(p, [21, 8, -14], [10.5, 3.6, 5.6]), sdEll(p, [12, 9, 17], [10.5, 3.6, 5.6]));
    const legs = smin(smin(smin(thighs, shins, 3), calves, 2.5), feet, 3);
    // right arm: shoulder → elbow on the LEFT knee → forearm up → knuckles at the mouth
    const elbowR = [16, 61, -5], wristR = [20.5, 72, -2];
    const armR = smin(sdCone(p, shR, elbowR, 6.4, 4.6), sdCone(p, elbowR, wristR, 4.8, 3.9), 2.2);
    const fistR = sdEll(rotZ(p, [21.5, 75.5, -1], 0.35), [21.5, 75.5, -1], [4.4, 5.4, 5.2]);
    // left arm: shoulder → elbow on the outer left thigh → forearm over the knee → hanging hand
    const elbowL = [2, 60, -20], wristL = [25, 56, -14];
    const armL = smin(sdCone(p, shL, elbowL, 6.2, 4.4), sdCone(p, elbowL, wristL, 4.6, 3.4), 2.2);
    const handL = smin(sdEll(rotZ(p, [28, 49, -13], 0.2), [28, 49, -13], [3.6, 7.2, 5]), sdCone(p, [29, 44, -13], [29.5, 40, -13], 1.8, 1.3), 1.5);
    const arms = Math.min(smin(armR, fistR, 1.8), smin(armL, handL, 1.6));
    let fig = smin(torso, smin(head, neck, 3), 3);
    fig = smin(fig, legs, 4);
    fig = smin(fig, arms, 2);
    return Math.min(fig, smin(fistR, head, 1.2));              // the fist meets the mouth
  }
  // A discreet support foot under the rock's overhang (the cast sits a little forward on its torn base).
  function thinkerFoot() { return { x0: 2, x1: 12, z0: -8, z1: 8, y0: 0, y1: 6 }; }

  /* Sisyphus — an original figure, straining uphill against one boulder. Faces +x; the slope rises
   * toward the retaining plate at x = +w/2, where the boulder meets it. Both feet planted on the
   * slope, knees bent, torso inclined ~50°, arms braced, head down between the arms.
   * Gesture after the Munich black-figure amphora (theoi.com K14.8); geometry original. */
  const SLOPE = { x0: -55, x1: 52.5, y0: 4, y1: 38 };
  const slopeY = (x) => SLOPE.y0 + (SLOPE.y1 - SLOPE.y0) * (x - SLOPE.x0) / (SLOPE.x1 - SLOPE.x0);
  const BOULDER = (() => { const r = 23, a = Math.atan2(SLOPE.y1 - SLOPE.y0, SLOPE.x1 - SLOPE.x0), cx = SLOPE.x1 - r - 0.15; const xc = cx + r * Math.sin(a); return { r, c: [cx, slopeY(xc) + r * Math.cos(a) - 0.6, 0] }; })();
  function sisyphusSDF(p) {
    const x = p[0], y = p[1], z = p[2];
    // the hill: a rough wedge rising to the plate
    const n = (SLOPE.y1 - SLOPE.y0) / (SLOPE.x1 - SLOPE.x0), nl = Math.hypot(n, 1);
    let hill = (y - slopeY(x)) / nl;
    hill = smax(hill, sdBox(p, [-1, 20, 0], [54, 22, 40], 6), 3);
    hill += 1.4 * vnoise3(x * 0.11, y * 0.11, z * 0.11) + 0.25 * vnoise3(x * 0.35, y * 0.35, z * 0.35);
    const boulder = V.len(V.sub(p, BOULDER.c)) - BOULDER.r + 1.2 * vnoise3(x * 0.09, y * 0.09, z * 0.09) + 0.2 * vnoise3(x * 0.3, y * 0.3, z * 0.3);
    // body line: rear heel → hip → shoulder → hands, driving up the slope (~42° torso)
    const hip = [-34, 45, 0], sh = [-13, 63, 0];
    const ang = Math.atan2(sh[1] - hip[1], sh[0] - hip[0]);
    const mid = V.mix(hip, sh, 0.5);
    const ribs = sdEll(rotZ(p, mid, -ang), mid, [14, 8.6, 11.5]);
    const pelvis = sdEll(rotZ(p, hip, -ang), hip, [8.5, 7.8, 10]);
    const lats = sdEll(rotZ(p, V.mix(hip, sh, 0.72), -ang), V.mix(hip, sh, 0.72), [8, 7, 13]);
    let torso = smin(smin(ribs, pelvis, 4), lats, 3);
    const shR = [-13, 64, 10], shL = [-13, 64, -10];
    torso = smin(torso, Math.min(sdEll(p, shR, [5.6, 5.4, 5.6]), sdEll(p, shL, [5.6, 5.4, 5.6])), 3);
    // head pushed forward and low between the arms
    const head = sdEll(rotZ(p, [-4, 63.5, 0], 0.85), [-4, 63.5, 0], [6, 7.2, 5.8]);
    const neck = sdCone(p, [-13, 63, 0], [-7, 63.5, 0], 4.6, 4);
    // arms nearly straight, braced; hands flat on the stone
    const onB = (q, off) => { const d = V.sub(q, BOULDER.c), l = V.len(d), k = (BOULDER.r + off) / l; return [BOULDER.c[0] + d[0] * k, BOULDER.c[1] + d[1] * k, BOULDER.c[2] + d[2] * k]; };
    const handR = onB([2, 70, 9], 2.6), handL = onB([2, 67, -9], 2.6);
    const elR = [-4, 65.5, 11.5], elL = [-4, 63.5, -11.5];
    const arms = Math.min(
      smin(sdCone(p, shR, elR, 4.4, 3.4), sdCone(p, elR, handR, 3.4, 2.7), 1.5),
      smin(sdCone(p, shL, elL, 4.4, 3.4), sdCone(p, elL, handL, 3.4, 2.7), 1.5));
    const hands = Math.min(sdEll(p, handR, [3, 4.6, 4]), sdEll(p, handL, [3, 4.6, 4]));
    // legs: front (left) knee bent forward under the body; rear (right) leg long and driving
    const hipL = [-33, 43, -6], hipR = [-35, 43, 6];
    const kneeL = [-17, 31, -7], ankleL = [-23, slopeY(-23) + 3.4, -7];
    const kneeR = [-44, 26, 7], ankleR = [-51.5, slopeY(-51.5) + 3.2, 7];
    const legs = Math.min(
      smin(sdCone(p, hipL, kneeL, 6.8, 4.6), sdCone(p, kneeL, ankleL, 4.4, 2.8), 1.8),
      smin(sdCone(p, hipR, kneeR, 6.8, 4.6), sdCone(p, kneeR, ankleR, 4.4, 2.8), 1.8));
    const calves = Math.min(sdEll(p, V.mix(kneeL, ankleL, 0.32), [4.2, 6.5, 4.3]), sdEll(p, V.mix(kneeR, ankleR, 0.3), [4.4, 6.2, 4.3]));
    const sl = Math.atan(n);
    const footL = sdEll(rotZ(p, [ankleL[0] + 4.5, ankleL[1] - 2.2, -7], sl), [ankleL[0] + 4.5, ankleL[1] - 2.2, -7], [7.5, 2.4, 3.8]);
    const footR = sdEll(rotZ(p, [ankleR[0] + 3.5, ankleR[1] - 2.2, 7], sl + 0.35), [ankleR[0] + 3.5, ankleR[1] - 2.2, 7], [7.5, 2.4, 3.8]);
    let fig = smin(torso, smin(head, neck, 2), 2.2);
    fig = smin(fig, arms, 2.4); fig = smin(fig, hands, 1.2);
    fig = smin(fig, smin(legs, calves, 2), 3.2);
    fig = smin(fig, Math.min(footL, footR), 1.6);
    let d = smin(fig, hill, 1.2);                              // feet planted (a small fillet at the soles)
    d = Math.min(d, smin(boulder, hill, 2.5));
    return Math.min(d, smin(hands, boulder, 1));
  }

  // Naive surface nets: smooth, watertight-ish, no lookup tables. Returns vertices in mm.
  function polygonize(sdf, bmin, bmax, cell) {
    const nx = Math.ceil((bmax[0] - bmin[0]) / cell) + 1, ny = Math.ceil((bmax[1] - bmin[1]) / cell) + 1, nz = Math.ceil((bmax[2] - bmin[2]) / cell) + 1;
    const F = new Float32Array(nx * ny * nz), I = (i, j, k) => i + nx * (j + ny * k);
    // sparse fill: evaluate a block's centre first and skip blocks far from the surface (their
    // points only need the right sign); the margin covers the SDFs' imperfect Lipschitz bound
    const done = new Uint8Array(nx * ny * nz), BS = 5, half = BS * cell * 0.5 * Math.sqrt(3);
    for (let bk = 0; bk < nz; bk += BS) for (let bj = 0; bj < ny; bj += BS) for (let bi = 0; bi < nx; bi += BS) {
      const dc = sdf([bmin[0] + (bi + BS / 2) * cell, bmin[1] + (bj + BS / 2) * cell, bmin[2] + (bk + BS / 2) * cell]);
      const far = Math.abs(dc) > half * 1.7 + 2;
      for (let k = bk; k <= Math.min(bk + BS, nz - 1); k++) for (let j = bj; j <= Math.min(bj + BS, ny - 1); j++) for (let i = bi; i <= Math.min(bi + BS, nx - 1); i++) {
        const q = I(i, j, k); if (done[q] === 2 || (far && done[q])) continue;
        if (far) { F[q] = dc; done[q] = 1; } else { F[q] = sdf([bmin[0] + i * cell, bmin[1] + j * cell, bmin[2] + k * cell]); done[q] = 2; }
      }
    }
    const cv = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1), C = (i, j, k) => i + (nx - 1) * (j + (ny - 1) * k);
    const verts = [];
    const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
    for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const v = [], cp = [];
      let neg = 0;
      for (let c = 0; c < 8; c++) { const di = c & 1, dj = (c >> 1) & 1, dk = (c >> 2) & 1; const f = F[I(i + di, j + dj, k + dk)]; v.push(f); cp.push([di, dj, dk]); if (f < 0) neg++; }
      if (neg === 0 || neg === 8) continue;
      let sx = 0, sy = 0, sz = 0, n = 0;
      for (const [a, b] of E) {
        if ((v[a] < 0) === (v[b] < 0)) continue;
        const t = v[a] / (v[a] - v[b]);
        sx += cp[a][0] + (cp[b][0] - cp[a][0]) * t; sy += cp[a][1] + (cp[b][1] - cp[a][1]) * t; sz += cp[a][2] + (cp[b][2] - cp[a][2]) * t; n++;
      }
      cv[C(i, j, k)] = verts.length;
      verts.push([bmin[0] + (i + sx / n) * cell, bmin[1] + (j + sy / n) * cell, bmin[2] + (k + sz / n) * cell]);
    }
    const quads = [];
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {   // x edges
      if ((F[I(i, j, k)] < 0) !== (F[I(i + 1, j, k)] < 0)) quads.push([cv[C(i, j - 1, k - 1)], cv[C(i, j, k - 1)], cv[C(i, j, k)], cv[C(i, j - 1, k)]]);
    }
    for (let k = 1; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {   // y edges
      if ((F[I(i, j, k)] < 0) !== (F[I(i, j + 1, k)] < 0)) quads.push([cv[C(i - 1, j, k - 1)], cv[C(i, j, k - 1)], cv[C(i, j, k)], cv[C(i - 1, j, k)]]);
    }
    for (let k = 0; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {   // z edges
      if ((F[I(i, j, k)] < 0) !== (F[I(i, j, k + 1)] < 0)) quads.push([cv[C(i - 1, j - 1, k)], cv[C(i, j - 1, k)], cv[C(i, j, k)], cv[C(i - 1, j, k)]]);
    }
    return { verts, quads };
  }

  const sculptCache = Object.create(null);
  /**
   * sculptureMesh(kind, opts?) — kind 'thinker' | 'sisyphus'. A complete bookend in scene units:
   * parts bronze (the polygonised sculpture: mode 9; uv = [convexity 0…1, occlusion 0…1] baked
   * per vertex), base (low weighted bronze base, mode 9), plate (thin inner support plate, mode 9),
   * foot (Thinker's discreet support foot, mode 9; empty for Sisyphus), felt (underside pad).
   * Local frame: base centred at the origin on y = 0, the plate on the +x side (toward the books),
   * the figure facing +x. Use yaw π for the right-hand bookend — never a negative scale.
   * opts.cell (mm, default 1.5) trades detail for build time. Cached per kind+cell.
   */
  function sculptureMesh(kind, opts) {
    const cell = (opts && opts.cell) || 1.5, key = kind + ':' + cell;
    if (sculptCache[key]) return sculptCache[key];
    const S = MM, bw = BOOKEND.w, bd = BOOKEND.d, bh = BOOKEND.base, pt = BOOKEND.plateT;
    const sdf0 = kind === 'thinker' ? thinkerSDF : kind === 'sisyphus' ? sisyphusSDF : null;
    if (!sdf0) throw new Error('DeskLibrary.sculptureMesh: unknown kind ' + kind);
    // keep the sculpture inside the base footprint and clear of the plate; cut flat at the base top
    const xMax = bw / 2 - pt;
    const sdf = (p) => smax(smax(sdf0(p), -p[1] + 0.2, 0.6), sdBox(p, [-pt / 2, 60, 0], [bw / 2 - pt / 2 - 0.4, 80, bd / 2 - 1.5], 2), 1);
    const bmin = [-bw / 2 - 2, -1.5, -bd / 2 - 2], bmax = [xMax + 1, kind === 'thinker' ? 116 : 104, bd / 2 + 2];
    const { verts, quads } = polygonize(sdf, bmin, bmax, cell);
    const B = new MeshBuilder(['bronze', 'base', 'plate', 'foot', 'felt']);
    const ids = verts.map((v) => {
      // normal: tetrahedral gradient (4 evaluations); uv = [convexity, occlusion] baked per vertex
      const h = cell * 0.5, k0 = sdf([v[0] + h, v[1] - h, v[2] - h]), k1 = sdf([v[0] - h, v[1] - h, v[2] + h]), k2 = sdf([v[0] - h, v[1] + h, v[2] - h]), k3 = sdf([v[0] + h, v[1] + h, v[2] + h]);
      const g = [k0 - k1 - k2 + k3, -k0 - k1 + k2 + k3, -k0 + k1 - k2 + k3];
      const gl = Math.hypot(g[0], g[1], g[2]) || 1, n = [g[0] / gl, g[1] / gl, g[2] / gl];
      // the four samples' mean vs the centre (≈ 0 on the surface) is a cheap Laplacian: convex > 0.5
      const convex = clamp(0.5 + (k0 + k1 + k2 + k3) / (4 * h) * 0.9, 0, 1);
      let ao = 0, w = 1;
      for (const d of [2, 5, 10]) { const q = [v[0] + n[0] * d, v[1] + n[1] * d, v[2] + n[2] * d]; ao += w * (d - Math.max(0, sdf(q))) / d; w *= 0.55; }
      const occ = clamp(1 - ao * 0.6, 0, 1);
      return B.vert([v[0] * S, (v[1] + bh) * S, v[2] * S], n, [convex, occ]);
    });
    for (const q of quads) { if (q.some((i) => i < 0)) continue; B.quad('bronze', ids[q[0]], ids[q[1]], ids[q[2]], ids[q[3]]); }
    // base: low block with a chamfered top edge
    const u = (a) => a * S, ch = 1.6;
    B.box('base', u(-bw / 2), u(bw / 2), u(0.8), u(bh - ch), u(-bd / 2), u(bd / 2), 'xXzZ');
    B.box('base', u(-bw / 2 + ch), u(bw / 2 - ch), u(bh), u(bh), u(-bd / 2 + ch), u(bd / 2 - ch), 'Y');
    const tY = u(bh), mY = u(bh - ch), x0 = u(-bw / 2), x1 = u(bw / 2), z0 = u(-bd / 2), z1 = u(bd / 2), c = u(ch);
    B.poly('base', [[x0, mY, z1], [x1, mY, z1], [x1 - c, tY, z1 - c], [x0 + c, tY, z1 - c]], [0, 1, 1]);
    B.poly('base', [[x0, mY, z0], [x1, mY, z0], [x1 - c, tY, z0 + c], [x0 + c, tY, z0 + c]], [0, 1, -1]);
    B.poly('base', [[x0, mY, z0], [x0, mY, z1], [x0 + c, tY, z1 - c], [x0 + c, tY, z0 + c]], [-1, 1, 0]);
    B.poly('base', [[x1, mY, z0], [x1, mY, z1], [x1 - c, tY, z1 - c], [x1 - c, tY, z0 + c]], [1, 1, 0]);
    B.box('base', u(-bw / 2), u(bw / 2), 0, u(0.8), u(-bd / 2), u(bd / 2), 'xXzZ');
    B.box('felt', u(-bw / 2 + 2), u(bw / 2 - 2), 0, 0, u(-bd / 2 + 2), u(bd / 2 - 2), 'y');
    // thin inner plate on the +x side (it, not the figure, holds the books)
    const pd = BOOKEND.plateD;
    B.box('plate', u(bw / 2 - pt), u(bw / 2), u(bh), u(bh + BOOKEND.plateH), u(-pd / 2), u(pd / 2), 'xXYzZ');
    if (kind === 'thinker') { const f = thinkerFoot(); B.box('foot', u(f.x0), u(f.x1), u(bh), u(bh + f.y1 + 2), u(f.z0), u(f.z1), 'xXzZ'); }
    const mesh = B.build({ kind, dims: { w: bw * S, d: bd * S, base: bh * S, plateH: BOOKEND.plateH * S, plateT: pt * S, mm: Object.assign({}, BOOKEND) } });
    mesh.proxies = bookendProxies(kind);
    mesh.cell = cell;
    sculptCache[key] = mesh;
    return mesh;
  }
  /** Collision / picking proxies for a bookend in its local frame (scene units): oriented boxes
   *  {name, c:[x,y,z], h:[hx,hy,hz]} — base, plate, figure. */
  function bookendProxies(kind) {
    const S = MM, bw = BOOKEND.w, bd = BOOKEND.d, bh = BOOKEND.base, pt = BOOKEND.plateT, H = BOOKEND.plateH;
    const fig = kind === 'thinker' ? { c: [-6, bh + 56, 0], h: [44, 56, 32] } : { c: [-2, bh + 46, 0], h: [52, 46, 30] };
    return [
      { name: 'base', c: [0, bh / 2 * S, 0], h: [bw / 2 * S, bh / 2 * S, bd / 2 * S] },
      { name: 'plate', c: [(bw / 2 - pt / 2) * S, (bh + H / 2) * S, 0], h: [pt / 2 * S, H / 2 * S, BOOKEND.plateD / 2 * S] },
      { name: 'figure', c: fig.c.map((v) => v * S), h: fig.h.map((v) => v * S) },
    ];
  }

  /* ==========================================================================================
   * 7. Materials (setSurface specs; colours linear RGB). Per book use materials.book(id).
   * ========================================================================================== */
  const lin = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.pow(c / 255, 2.2)); };
  const materials = {
    book(id) {
      const b = BOOK[id], hard = b.binding === 'hardcover';
      const print = { mode: 2, rough: hard ? 0.42 : 0.55, spec: hard ? 0.06 : 0.045 };    // matte laminate / jacket paper
      return {
        front: print, spine: print, back: print, hinge: print,
        flaps: { mode: 0, color: lin('#e8e1d0'), rough: 0.85, spec: 0.02 },
        inner: { mode: 0, color: lin(hard ? '#efe9dc' : '#e4ddcb'), rough: 0.85, spec: 0.02 },
        edges: { mode: 0, color: lin(b.look.edge), rough: 0.7, spec: 0.03 },
        boards: { mode: 10, color: lin(b.look.boards || '#222'), rough: 0.8, spec: 0.02 },
        headband: { mode: 10, color: lin('#7a1f1a'), rough: 0.8, spec: 0.02 },
        pages: { mode: 3 },
      };
    },
    bronze: { mode: 9, color: [0.085, 0.05, 0.028], rough: 0.4, metal: 1 },      // sculpture, base, plate, foot
    felt: { mode: 10, color: [0.02, 0.025, 0.02], rough: 0.95, spec: 0.01 },
    shelf: { wood: { mode: 12, color: [0.085, 0.045, 0.024], rough: 0.45, pad: 24 }, endgrain: { mode: 0, color: [0.045, 0.024, 0.013], rough: 0.7, spec: 0.03 }, felt: { mode: 10, color: [0.02, 0.025, 0.02] } },
  };

  /* ==========================================================================================
   * 8. Library state — A (loose pile) and B (shelf), pure JS
   * ========================================================================================== */
  const LIFT = 0.16;                       // units a picked book rises above its rest
  const GAP = 0.6 * MM;                    // spacing between upright books on the shelf
  const EPS = 1e-6;
  const carried = (k, X, Z, A) => ({ x: X + k.bx * Math.cos(A) + k.bz * Math.sin(A), z: Z - k.bx * Math.sin(A) + k.bz * Math.cos(A), a: A + k.da });
  const fp = (id, pose) => rectPoly(pose.x, pose.z, pose.a, BOOK[id].units.h / 2, BOOK[id].units.w / 2);

  // ---- A default: larger, stabler volumes low; small offsets; spines toward the viewer (+z)
  function defaultStack() {
    const order = ['elon-musk', 'iliad', 'fahrenheit-451', 'my-inventions', 'into-the-wild', 'nineteen-eighty-four'];
    const offs = [[0, 0, 0], [0.012, -0.004, 0.035], [-0.018, 0.010, -0.05], [0.010, 0.004, 0.02], [0.022, 0.012, -0.07], [-0.03, 0.020, 0.12]];
    const books = {}; let y = 0;
    order.forEach((id, i) => {
      const u = BOOK[id].units, [dx, dz, a] = offs[i];
      // align spines roughly with the bottom book's spine line (+z), smaller books sit back a bit
      const z = BOOK['elon-musk'].units.w / 2 - u.w / 2 + dz;
      books[id] = { x: dx, z: z - 0.06, a, y };
      y += u.t;
    });
    return { books, bookends: { left: { x: -0.66, z: -0.02, a: 0 }, right: { x: 0.66, z: -0.02, a: Math.PI } } };
  }
  function defaultShelf() { return { shelf: ['into-the-wild', 'nineteen-eighty-four', 'fahrenheit-451', 'my-inventions', 'iliad', 'elon-musk'], loose: {}, slack: 3.2 * MM }; }

  /** Pairs: 'mixed' (Thinker left, Sisyphus right) | 'thinkers' | 'sisyphus'; swap reverses sides. */
  function bookendKinds(pair, swap) {
    const k = pair === 'thinkers' ? ['thinker', 'thinker'] : pair === 'sisyphus' ? ['sisyphus', 'sisyphus'] : ['thinker', 'sisyphus'];
    return swap ? [k[1], k[0]] : k;
  }

  class Library {
    constructor(opts) {
      opts = opts || {};
      this.origin = Object.assign({ x: 0, z: 0, a: 0 }, opts.origin || {});
      this.originB = Object.assign({}, opts.originB || this.origin);
      this.env = { desk: { x0: -4, x1: 4, z0: -1.7, z1: 1.7 }, obstacles: [] };
      if (opts.env) this.setEnvironment(opts.env);
      this.layout = opts.layout === 'b' ? 'b' : 'a';
      this.pair = 'mixed'; this.swap = false;
      this.A = defaultStack(); this.B = defaultShelf();
      this.hist = { a: [], b: [] };
      this.held = null;                    // {id, from:{...}, cand, lastValid}
      this.listeners = Object.create(null);
    }
    on(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); return () => { this.listeners[type] = this.listeners[type].filter((f) => f !== fn); }; }
    emit(type, d) { (this.listeners[type] || []).slice().forEach((f) => f(d)); (this.listeners['*'] || []).slice().forEach((f) => f(type, d)); }
    /** env: {desk:{x0,x1,z0,z1} world rectangle, obstacles:[{x,z,a,w,d,h}] world boxes (w along local x)}. */
    setEnvironment(env) { if (env.desk) this.env.desk = Object.assign({}, env.desk); if (env.obstacles) this.env.obstacles = env.obstacles.map((o) => Object.assign({ a: 0, h: 10 }, o)); }
    setOrigin(o, layout) { const t = layout === 'b' ? 'originB' : 'origin'; this[t] = Object.assign({ x: 0, z: 0, a: 0 }, o); if (!layout) this.originB = Object.assign({}, this.origin); this.emit('change', { what: 'origin' }); }
    org() { return this.layout === 'b' ? this.originB : this.origin; }
    setLayout(l) {
      l = l === 'b' ? 'b' : 'a'; if (l === this.layout) return;
      if (this.held) this.cancel();
      this.layout = l; this.emit('layout', { layout: l }); this.emit('change', { what: 'layout' });
    }
    setBookends(pair, swap) {
      if (pair) this.pair = ['mixed', 'thinkers', 'sisyphus'].includes(pair) ? pair : 'mixed';
      if (swap !== undefined) this.swap = !!swap;
      this.emit('bookends', { pair: this.pair, swap: this.swap, kinds: bookendKinds(this.pair, this.swap) });
      this.emit('change', { what: 'bookends' });
    }
    swapBookends() { this.setBookends(null, !this.swap); }

    /* ---------- where every book is ---------- */
    // Arr = this.A or this.B; returns {id: {where:'pile'|'shelf'|'held', pose}}
    loosePoses() { return this.layout === 'a' ? this.A.books : this.B.loose; }
    placed(exclude) {            // loose books on the desk in local frame: [{id, pose}]
      const L = this.loosePoses(), out = [];
      for (const id in L) if (id !== exclude && !(this.held && this.held.id === id)) out.push({ id, pose: L[id] });
      return out;
    }
    top(id, pose) { return pose.y + BOOK[id].units.t; }

    /* ---------- shelf packing (B) ---------- */
    shelfX0() { return -SHELF.L / 2 * MM + 10 * MM + BOOKEND.w * MM; }      // left plate's inner face
    shelfMax() { return SHELF.L / 2 * MM - 10 * MM - BOOKEND.w * MM; }      // furthest right plate face
    /** Shelf layout for an order (ids): positions and lean, plus bookend placement. */
    shelfLayout(order, slack) {
      const s = slack === undefined ? this.B.slack : slack;
      const top = SHELF.top * MM, zFront = (SHELF.D / 2 - 9) * MM;
      const items = [];
      if (!order.length) {
        const gap = 26 * MM, half = gap / 2 + BOOKEND.w * MM / 2;
        return { items, empty: true, bookends: { left: { x: -half, z: 0, a: 0, y: top }, right: { x: half, z: 0, a: Math.PI, y: top } }, plateL: -gap / 2, plateR: gap / 2 };
      }
      let x = this.shelfX0() + GAP;
      for (const id of order) { const u = BOOK[id].units; items.push({ id, x0: x, t: u.t, h: u.h, w: u.w, lean: 0 }); x += u.t + GAP; }
      let plateR = Math.min(x - GAP + s, this.shelfMax());
      const lastI = items[items.length - 1];
      const g = plateR - lastI.x0;                       // room for the last book from its neighbour
      if (g > lastI.t + 1e-9) {
        const R = Math.hypot(lastI.t, lastI.h), phi = Math.atan2(lastI.t, lastI.h);
        let th = Math.asin(clamp(g / R, -1, 1)) - phi;
        if (th > MAX_LEAN) { th = MAX_LEAN; plateR = lastI.x0 + lastI.t * Math.cos(th) + lastI.h * Math.sin(th); }
        lastI.lean = Math.max(0, th);
      }
      for (const it of items) {
        const zc = zFront - it.w / 2;
        // upright: rotZ(−90°) puts the tail down, front cover toward +x, spine stays +z
        const U = new Float32Array([0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, it.x0, top + it.h / 2, zc, 1]);
        let M = U;
        if (it.lean > 0) {
          const pr = it.x0 + it.t, c = Math.cos(-it.lean), s2 = Math.sin(-it.lean);
          const R = new Float32Array([c, s2, 0, 0, -s2, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
          M = mul(mat(pr, top, 0, 0, 0), mul(R, mul(mat(-pr, -top, 0, 0, 0), U)));
          // keep the leaning book's bottom-left corner on the shelf: it pivots on its bottom-right corner, already at pr
          it.x0 = pr - it.t * Math.cos(it.lean);
        }
        it.local = M; it.zc = zc;
      }
      const bw = BOOKEND.w * MM;
      return { items, empty: false, plateL: this.shelfX0(), plateR,
        bookends: { left: { x: this.shelfX0() - bw / 2, z: 0, a: 0, y: top }, right: { x: plateR + bw / 2, z: 0, a: Math.PI, y: top } } };
    }

    /* ---------- desk drop physics (both layouts) ---------- */
    obstaclesLocal() {           // world obstacles + bookends + shelf, as local convex polygons with heights
      const o = this.org(), out = [];
      for (const ob of this.env.obstacles) {
        const c = toLocal2(o, [ob.x, ob.z]);
        out.push({ poly: rectPoly(c[0], c[1], (ob.a || 0) - (o.a || 0), ob.w / 2, ob.d / 2), h: ob.h, name: ob.name || 'obstacle' });
      }
      const be = this.bookendPoses();
      for (const k of ['left', 'right']) { const p = be[k]; out.push({ poly: rectPoly(p.x, p.z, p.a, BOOKEND.w / 2 * MM, BOOKEND.d / 2 * MM), h: 10, name: 'bookend-' + k }); }
      if (this.layout === 'b') out.push({ poly: rectPoly(0, 0, 0, SHELF.L / 2 * MM, SHELF.D / 2 * MM), h: (SHELF.top + 260) * MM, name: 'shelf' });
      return out;
    }
    /** Evaluate a resting pose for book `id` at local (x, z, a): {valid, y, supports, reason, pose}. */
    evaluate(id, x, z, a, exclude) {
      const pose = { x, z, a, y: 0 }, F = fp(id, pose), u = BOOK[id].units;
      // desk bounds (world)
      const o = this.org(), d = this.env.desk;
      for (const p of F) { const w = toWorld2(o, p); if (w[0] < d.x0 || w[0] > d.x1 || w[1] < d.z0 || w[1] > d.z1) return { valid: false, reason: 'off-desk', pose }; }
      const others = this.placed(id).filter((q) => !(exclude && exclude.has(q.id)));
      let y = 0; const over = [];
      for (const q of others) {
        const I = clip(F, fp(q.id, q.pose));
        if (I.length >= 3 && Math.abs(area(I)) > 1e-7) { over.push({ q, I }); y = Math.max(y, this.top(q.id, q.pose)); }
      }
      pose.y = y;
      for (const ob of this.obstaclesLocal()) {
        const I = clip(F, ob.poly);
        if (I.length >= 3 && Math.abs(area(I)) > 1e-7 && y < ob.h) return { valid: false, reason: 'blocked:' + ob.name, pose };
      }
      if (y + u.t > 1.6) return { valid: false, reason: 'too-high', pose };
      if (y <= EPS) return { valid: true, y: 0, supports: ['desk'], pose };
      const sup = over.filter((s) => Math.abs(this.top(s.q.id, s.q.pose) - y) < 1e-5);
      const H = hull([].concat(...sup.map((s) => s.I)));
      const com = [x, z];
      // the centre of mass must sit inside the support hull, with a small margin (≈ 6 mm)
      if (!inside(H, com, 6 * MM)) return { valid: false, reason: 'unstable', pose, supports: sup.map((s) => s.q.id), hull: H };
      return { valid: true, y, supports: sup.map((s) => s.q.id), pose, hull: H };
    }
    // books resting (directly or indirectly) on `id`
    above(id) {
      const L = this.loosePoses(), out = new Set([id]); let grew = true;
      while (grew) {
        grew = false;
        for (const k in L) {
          if (out.has(k)) continue;
          for (const s of out) {
            const I = clip(fp(k, L[k]), fp(s, L[s]));
            if (I.length >= 3 && Math.abs(area(I)) > 1e-7 && L[k].y >= L[s].y + BOOK[s].units.t - 1e-5) { out.add(k); grew = true; break; }
          }
        }
      }
      out.delete(id); return out;
    }
    /** Re-seat every loose book from the bottom up (after removal/undo); slides an unsupported
     *  book toward its support until it is stable; returns the ids that moved. */
    settle() {
      const L = this.loosePoses(), moved = [];
      const ids = Object.keys(L).filter((id) => !(this.held && this.held.id === id)).sort((p, q) => L[p].y - L[q].y);
      const done = new Set();
      for (const id of ids) {
        const p = L[id];
        // evaluate against books already settled only
        const tmp = this.placed(id).filter((q) => !done.has(q.id)).map((q) => q.id);
        let r = this.evaluate(id, p.x, p.z, p.a, new Set(tmp));
        let k = 0;
        while (!r.valid && r.reason === 'unstable' && k++ < 40) {
          const c = r.hull && r.hull.length ? centroid(r.hull) : [p.x, p.z];
          const nx = p.x + (c[0] - p.x) * 0.15, nz = p.z + (c[1] - p.z) * 0.15;
          p.x = nx; p.z = nz;
          r = this.evaluate(id, p.x, p.z, p.a, new Set(tmp));
        }
        if (Math.abs(r.pose.y - p.y) > 1e-7 || k) moved.push(id);
        p.y = r.pose.y; done.add(id);
      }
      if (moved.length) this.emit('settle', { ids: moved });
      return moved;
    }

    /* ---------- interaction: pick → moveTo → drop ---------- */
    snapshot() { return JSON.stringify(this.layout === 'a' ? this.A : this.B); }
    pushHistory() { const h = this.hist[this.layout]; h.push(this.snapshot()); if (h.length > 60) h.shift(); }
    where(id) {
      if (this.layout === 'b') { const i = this.B.shelf.indexOf(id); if (i >= 0) return { where: 'shelf', index: i }; }
      return { where: 'desk', pose: Object.assign({}, this.loosePoses()[id]) };
    }
    /** pick(id, {carry:'single'|'above'}) → {ok, id, matrix} — lifts the book (and with carry
     *  'above', the books resting on it, as a rigid group: splitting a pile). */
    pick(id, opts) {
      if (!BOOK[id]) return { ok: false, reason: 'unknown' };
      if (this.held) this.cancel();
      this.pushHistory();
      const from = this.where(id), carry = opts && opts.carry === 'above' && from.where === 'desk' ? [...this.above(id)] : [];
      const L = this.loosePoses();
      let pose;
      if (from.where === 'shelf') {
        const lay = this.shelfLayout(this.B.shelf), it = lay.items[from.index];
        pose = { shelf: true, local: it.local };
        this.B.shelf.splice(from.index, 1);
      } else pose = Object.assign({}, L[id]);
      // carried books, in the base book's own frame (so the group turns with it)
      const rel = carry.map((k) => { const dx = L[k].x - L[id].x, dz = L[k].z - L[id].z, a0 = L[id].a, c = Math.cos(a0), s = Math.sin(a0);
        return { id: k, bx: dx * c - dz * s, bz: dx * s + dz * c, dy: L[k].y - L[id].y, da: L[k].a - a0 }; });
      this.held = { id, from, carry: rel, cand: null, preview: null, lastValid: null, pose };
      if (from.where === 'desk') { this.held.cand = { x: pose.x, z: pose.z, a: pose.a }; this.held.lastValid = { kind: 'desk', x: pose.x, z: pose.z, a: pose.a, y: pose.y }; }
      else this.held.lastValid = { kind: 'shelf', index: from.index };
      // remove the picked book from the support graph and let the rest settle
      if (from.where === 'desk' && !carry.length) this.settle();
      this.emit('pick', { id, from, carry: carry });
      this.emit('change', { what: 'pick', id });
      return { ok: true, id, from, carry, matrix: this.heldMatrix() };
    }
    /** moveTo(candidate) — candidate in WORLD desk coordinates {x, z, a?} (a = world yaw; default
     *  keeps the current), or {shelfIndex} in layout B. Returns the preview:
     *  {valid, kind:'desk'|'shelf', pose:{x,z,a,y} local, index?, reason?, supports?, matrix}. */
    moveTo(c) {
      const h = this.held; if (!h) return { valid: false, reason: 'nothing-held' };
      const o = this.org();
      let res;
      if (this.layout === 'b' && (c.shelfIndex !== undefined || this.overShelf(c))) {
        const idx = c.shelfIndex !== undefined ? clamp(Math.round(c.shelfIndex), 0, this.B.shelf.length) : this.shelfIndexAt(c);
        const order = this.B.shelf.slice(); order.splice(idx, 0, h.id);
        const lay = this.shelfLayout(order);
        const fits = lay.plateR <= this.shelfMax() + 1e-9 && !(h.carry && h.carry.length);
        res = { valid: fits, kind: 'shelf', index: idx, reason: fits ? undefined : 'shelf-full', layout: lay };
      } else {
        const l = toLocal2(o, [c.x, c.z]);
        const a = c.a !== undefined ? c.a - (o.a || 0) : (h.cand ? h.cand.a : 0);
        h.cand = { x: l[0], z: l[1], a };
        const ex = new Set(h.carry.map((k) => k.id));
        const r = this.evaluate(h.id, l[0], l[1], a, ex);
        if (r.valid && h.carry.length) {                    // the carried group must fit too (it rides on top)
          for (const k of h.carry) {
            const q = carried(k, l[0], l[1], a);
            const rr = this.evaluate(k.id, q.x, q.z, q.a, new Set([h.id, ...ex]));
            if (!rr.valid && rr.reason !== 'unstable') { r.valid = false; r.reason = 'group-' + rr.reason; break; }
          }
        }
        res = { valid: r.valid, kind: 'desk', pose: r.pose, reason: r.reason, supports: r.supports };
      }
      h.preview = res;
      if (res.valid) h.lastValid = res.kind === 'desk' ? { kind: 'desk', x: res.pose.x, z: res.pose.z, a: res.pose.a, y: res.pose.y } : { kind: 'shelf', index: res.index };
      res.matrix = this.heldMatrix();
      this.emit('move', { id: h.id, preview: res });
      return res;
    }
    overShelf(c) { const l = toLocal2(this.originB, [c.x, c.z]); return Math.abs(l[0]) < SHELF.L / 2 * MM + 0.05 && Math.abs(l[1]) < SHELF.D / 2 * MM + 0.12; }
    shelfIndexAt(c) {
      const l = toLocal2(this.originB, [c.x, c.z]), lay = this.shelfLayout(this.B.shelf);
      let i = 0; for (const it of lay.items) { if (l[0] > it.x0 + it.t / 2) i++; }
      return i;
    }
    /** drop() → {ok, kind, pose|index, rejected?:bool, reason?} commits the preview if valid,
     *  otherwise returns the book to the last valid pose of this drag (or where it came from). */
    drop() {
      const h = this.held; if (!h) return { ok: false, reason: 'nothing-held' };
      const p = h.preview && h.preview.valid ? h.preview : null;
      if (!p) {                                        // a spot that won't hold it: straight back where it came from
        const reason = h.preview ? h.preview.reason : undefined;
        this.held = null; this.restoreFrom(h); this.hist[this.layout].pop(); this.settle();
        const res = { ok: true, rejected: true, reason };
        this.emit('reject', Object.assign({ id: h.id }, res)); this.emit('change', { what: 'drop', id: h.id });
        return res;
      }
      const target = p ? (p.kind === 'desk' ? { kind: 'desk', x: p.pose.x, z: p.pose.z, a: p.pose.a } : { kind: 'shelf', index: p.index }) : h.lastValid;
      const rejected = !p;
      const out = this.commit(target, h);
      this.held = null;
      if (!out.ok) {                                   // the last valid pose went stale: back to origin
        this.restoreFrom(h);
      }
      this.settle();
      const res = Object.assign({ rejected, reason: rejected && h.preview ? h.preview.reason : undefined }, out);
      this.emit(rejected ? 'reject' : 'drop', Object.assign({ id: h.id }, res));
      this.emit('change', { what: 'drop', id: h.id });
      return res;
    }
    commit(t, h) {
      const L = this.loosePoses();
      if (t.kind === 'shelf') {
        if (this.layout !== 'b') return { ok: false };
        delete L[h.id];
        this.B.shelf.splice(clamp(t.index, 0, this.B.shelf.length), 0, h.id);
        return { ok: true, kind: 'shelf', index: t.index };
      }
      const ex = new Set(h.carry.map((k) => k.id));
      const r = this.evaluate(h.id, t.x, t.z, t.a, ex);
      if (!r.valid) return { ok: false };
      L[h.id] = { x: t.x, z: t.z, a: t.a, y: r.pose.y };
      const shelfI = this.layout === 'b' ? this.B.shelf.indexOf(h.id) : -1; if (shelfI >= 0) this.B.shelf.splice(shelfI, 1);
      // carried group: re-seat each relative to the base book, bottom first
      for (const k of h.carry.slice().sort((p, q) => p.dy - q.dy)) L[k.id] = Object.assign(carried(k, t.x, t.z, t.a), { y: r.pose.y + k.dy });
      return { ok: true, kind: 'desk', pose: Object.assign({}, L[h.id]) };
    }
    restoreFrom(h) {
      const L = this.loosePoses();
      if (h.from.where === 'shelf') this.B.shelf.splice(Math.min(h.from.index, this.B.shelf.length), 0, h.id);
      else L[h.id] = Object.assign({}, h.from.pose);
    }
    /** cancel() puts the held book back exactly where it was picked from. */
    cancel() {
      const h = this.held; if (!h) return false;
      this.held = null; this.restoreFrom(h); this.hist[this.layout].pop();
      this.settle(); this.emit('reject', { id: h.id, cancelled: true }); this.emit('change', { what: 'cancel', id: h.id });
      return true;
    }
    /** Rotate the held book's candidate by da radians (keyboard / two-finger twist). */
    rotateHeld(da) { const h = this.held; if (!h || !h.cand) return null; const o = this.org(); const w = toWorld2(o, [h.cand.x, h.cand.z]); return this.moveTo({ x: w[0], z: w[1], a: h.cand.a + da + (o.a || 0) }); }
    /** Keyboard / touch equivalents: nudge the held book by (dx, dz) world units. */
    nudgeHeld(dx, dz) { const h = this.held; if (!h || !h.cand) return null; const o = this.org(); const w = toWorld2(o, [h.cand.x, h.cand.z]); return this.moveTo({ x: w[0] + dx, z: w[1] + dz, a: h.cand.a + (o.a || 0) }); }

    /* ---------- direct operations (all undoable) ---------- */
    /** move(id, worldPose) = pick + moveTo + drop in one step. */
    move(id, c, opts) { const p = this.pick(id, opts); if (!p.ok) return p; this.moveTo(c); return this.drop(); }
    split(id, c) { return this.move(id, c, { carry: 'above' }); }
    /** Shelf: put a book at index (from anywhere). */
    insert(id, index) {
      if (this.layout !== 'b') return { ok: false, reason: 'not-shelf' };
      const p = this.pick(id); if (!p.ok) return p; this.moveTo({ shelfIndex: index }); return this.drop();
    }
    /** Reorder: A — rebuild the pile at the bottom book's spot in the given order (bottom first);
     *  B — the shelf order (ids not listed stay where they are). */
    reorder(order) {
      this.pushHistory();
      if (this.layout === 'b') {
        const keep = order.filter((id) => this.B.shelf.includes(id));
        const rest = this.B.shelf.filter((id) => !keep.includes(id));
        this.B.shelf = keep.concat(rest);
      } else {
        const L = this.A.books, base = L[order[0]] ? Object.assign({}, L[order[0]]) : { x: 0, z: 0, a: 0 };
        let y = 0; const def = defaultStack().books;
        for (const id of order) { if (!L[id]) continue; const d = def[id]; L[id] = { x: base.x + d.x, z: base.z + (d.z - def['elon-musk'].z), a: base.a + d.a, y }; y += BOOK[id].units.t; }
        this.settle();
      }
      this.emit('change', { what: 'reorder' });
      return { ok: true };
    }
    /** returnBook(id): back to its home in this layout (the default arrangement's place). */
    returnBook(id) {
      if (this.layout === 'b') {
        const home = defaultShelf().shelf.filter((k) => k === id || this.B.shelf.includes(k)).indexOf(id);
        return this.insert(id, home);
      }
      const d = defaultStack().books[id], o = this.origin, w = toWorld2(o, [d.x, d.z]);
      return this.move(id, { x: w[0], z: w[1], a: d.a + o.a });
    }
    undo() {
      if (this.held) { this.cancel(); return true; }
      const h = this.hist[this.layout]; if (!h.length) return false;
      const s = JSON.parse(h.pop());
      if (this.layout === 'a') this.A = s; else this.B = s;
      this.emit('undo', { layout: this.layout }); this.emit('change', { what: 'undo' });
      return true;
    }
    reset(which) {
      if (this.held) this.cancel();
      const l = which || this.layout;
      const prev = this.layout; this.layout = l; this.pushHistory(); this.layout = prev;
      if (l === 'a') this.A = defaultStack(); else this.B = defaultShelf();
      this.emit('reset', { layout: l }); this.emit('change', { what: 'reset' });
    }
    /** moveBookend(side, worldPose) — A: anywhere valid on the desk (yaw snaps to 15°);
     *  B: slides along the shelf (right side only), clamped between snug and the max lean. */
    moveBookend(side, c) {
      if (this.layout === 'b') {
        if (side !== 'right') return { ok: false, reason: 'left-fixed' };
        const l = toLocal2(this.originB, [c.x, c.z]), lay0 = this.shelfLayout(this.B.shelf, 0);
        const snug = lay0.plateR; this.pushHistory();
        this.B.slack = clamp(l[0] - BOOKEND.w * MM / 2 - snug, 0, 0.08);
        this.emit('change', { what: 'bookend' });
        return { ok: true, slack: this.B.slack };
      }
      const l = toLocal2(this.origin, [c.x, c.z]), step = Math.PI / 12;
      const a = Math.round(((c.a !== undefined ? c.a : this.A.bookends[side].a + this.origin.a) - this.origin.a) / step) * step;
      const F = rectPoly(l[0], l[1], a, BOOKEND.w / 2 * MM, BOOKEND.d / 2 * MM);
      for (const q of this.placed()) { const I = clip(F, fp(q.id, q.pose)); if (I.length >= 3 && Math.abs(area(I)) > 1e-7) return { ok: false, reason: 'blocked:' + q.id }; }
      const other = this.A.bookends[side === 'left' ? 'right' : 'left'];
      const I = clip(F, rectPoly(other.x, other.z, other.a, BOOKEND.w / 2 * MM, BOOKEND.d / 2 * MM));
      if (I.length >= 3 && Math.abs(area(I)) > 1e-7) return { ok: false, reason: 'blocked:bookend' };
      this.pushHistory();
      this.A.bookends[side] = { x: l[0], z: l[1], a };
      this.emit('change', { what: 'bookend' });
      return { ok: true, pose: this.A.bookends[side] };
    }

    /* ---------- output: local poses and world matrices ---------- */
    bookendPoses() {
      if (this.layout === 'b') return this.shelfLayout(this.B.shelf).bookends;
      const b = this.A.bookends; return { left: Object.assign({ y: 0 }, b.left), right: Object.assign({ y: 0 }, b.right) };
    }
    heldMatrix() {
      const h = this.held; if (!h) return null;
      const o = this.org(), O = originM(o);
      const pv = h.preview, lift = LIFT;
      if (pv && pv.kind === 'shelf') {
        const it = pv.layout.items.find((q) => q.id === h.id);
        return mul(O, mul(mat(0, lift * 0.6, 0.18, 0, 0), it.local));
      }
      if (h.cand) { const y = (pv && pv.pose ? pv.pose.y : h.pose.y || 0) + lift; return mul(O, mat(h.cand.x, y, h.cand.z, h.cand.a, 0)); }
      return mul(O, mul(mat(0, lift, 0.12, 0, 0), h.pose.local));
    }
    /** matrices() → {bookId: Float32Array world matrix} for the current layout (held book lifted). */
    matrices() {
      const o = this.org(), O = originM(o), out = {};
      if (this.layout === 'b') {
        // while a book hovers over the shelf the others make room for it (preview layout)
        const pv = this.held && this.held.preview;
        const lay = pv && pv.kind === 'shelf' && pv.valid ? pv.layout : this.shelfLayout(this.B.shelf);
        for (const it of lay.items) if (!(this.held && it.id === this.held.id)) out[it.id] = mul(O, it.local);
      }
      const L = this.loosePoses();
      for (const id in L) if (!(this.held && this.held.id === id)) { const p = L[id]; out[id] = mul(O, mat(p.x, p.y, p.z, p.a, 0)); }
      if (this.held) {
        out[this.held.id] = this.heldMatrix();
        const hm = out[this.held.id];
        for (const k of this.held.carry) out[k.id] = mul(hm, mat(k.bx, k.dy, k.bz, k.da, 0));
      }
      return out;
    }
    /** bookends() → [{side, kind, matrix}] world matrices (right side yawed by π, never mirrored). */
    bookends() {
      const O = originM(this.org()), be = this.bookendPoses(), kinds = bookendKinds(this.pair, this.swap);
      return [['left', 0], ['right', 1]].map(([side, i]) => { const p = be[side]; return { side, kind: kinds[i], pose: p, matrix: mul(O, mat(p.x, p.y || 0, p.z, p.a, 0)) }; });
    }
    /** shelfMatrix() → world matrix of the shelf (layout B), or null in A. */
    shelfMatrix() { return this.layout === 'b' ? originM(this.originB) : null; }
    empty() { return this.layout === 'b' && this.B.shelf.length === 0; }
    /** Picking proxies (world OBBs): [{id, kind:'book'|'bookend'|'shelf', part?, m, h}] where m is the
     *  box's world matrix (centre + orientation) and h its half extents in that frame. */
    proxies() {
      const out = [], M = this.matrices();
      for (const id in M) { const u = BOOK[id].units; out.push({ id, kind: 'book', m: mul(M[id], mat(0, u.t / 2, 0, 0, 0)), h: [u.h / 2, u.t / 2, u.w / 2] }); }
      for (const b of this.bookends()) for (const p of bookendProxies(b.kind)) out.push({ id: 'bookend-' + b.side, kind: 'bookend', part: p.name, m: mul(b.matrix, mat(p.c[0], p.c[1], p.c[2], 0, 0)), h: p.h });
      if (this.layout === 'b') out.push({ id: 'shelf', kind: 'shelf', m: mul(originM(this.originB), mat(0, SHELF.top / 2 * MM, 0, 0, 0)), h: [SHELF.L / 2 * MM, SHELF.top / 2 * MM, SHELF.D / 2 * MM] });
      return out;
    }
    /** rayPick(origin[3], dir[3]) → nearest {id, kind, part, t} or null (slab test on proxies). */
    rayPick(ro, rd) {
      let best = null;
      for (const p of this.proxies()) {
        const m = p.m, c = [m[12], m[13], m[14]], ax = [[m[0], m[1], m[2]], [m[4], m[5], m[6]], [m[8], m[9], m[10]]];
        const d = [c[0] - ro[0], c[1] - ro[1], c[2] - ro[2]];
        let t0 = -Infinity, t1 = Infinity, ok = true;
        for (let k = 0; k < 3 && ok; k++) {
          const e = ax[k][0] * d[0] + ax[k][1] * d[1] + ax[k][2] * d[2], f = ax[k][0] * rd[0] + ax[k][1] * rd[1] + ax[k][2] * rd[2];
          if (Math.abs(f) > 1e-12) { let a = (e + p.h[k]) / f, b = (e - p.h[k]) / f; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); if (t0 > t1 || t1 < 0) ok = false; }
          else if (-e - p.h[k] > 0 || -e + p.h[k] < 0) ok = false;
        }
        if (ok) { const t = t0 > 0 ? t0 : t1; const rank = p.kind === 'shelf' ? t + 1e-3 : t; if (!best || rank < best.rank) best = { id: p.id, kind: p.kind, part: p.part, t, rank }; }
      }
      if (best) delete best.rank;
      return best;
    }

    /* ---------- persistence ---------- */
    serialize() {
      return { v: 1, layout: this.layout, bookends: { pair: this.pair, swap: this.swap }, a: JSON.parse(JSON.stringify(this.A)), b: JSON.parse(JSON.stringify(this.B)) };
    }
    deserialize(s) {
      if (typeof s === 'string') { try { s = JSON.parse(s); } catch (e) { return false; } }
      if (!s || s.v !== 1) return false;
      if (this.held) this.cancel();
      const okA = s.a && s.a.books && IDS.every((id) => s.a.books[id] && isFinite(s.a.books[id].x)) && Object.keys(s.a.books).length === IDS.length;
      const okB = s.b && Array.isArray(s.b.shelf) && s.b.loose && (() => {
        const all = s.b.shelf.concat(Object.keys(s.b.loose));
        return all.length === IDS.length && IDS.every((id) => all.filter((k) => k === id).length === 1);
      })();
      this.A = okA ? Object.assign(defaultStack(), s.a, { bookends: Object.assign(defaultStack().bookends, s.a.bookends || {}) }) : defaultStack();
      this.B = okB ? Object.assign(defaultShelf(), s.b) : defaultShelf();
      this.layout = s.layout === 'b' ? 'b' : 'a';
      if (s.bookends) { this.pair = ['mixed', 'thinkers', 'sisyphus'].includes(s.bookends.pair) ? s.bookends.pair : 'mixed'; this.swap = !!s.bookends.swap; }
      const prev = this.layout; for (const l of ['a', 'b']) { this.layout = l; this.settle(); } this.layout = prev;
      this.hist = { a: [], b: [] };
      this.emit('change', { what: 'load' });
      return { a: !!okA, b: !!okB };
    }
    /** Invariant: every book exactly once in each arrangement (and the held one counted). */
    check() {
      const heldId = this.held && this.held.id;
      const a = Object.keys(this.A.books), b = this.B.shelf.concat(Object.keys(this.B.loose));
      const okA = IDS.every((id) => a.includes(id) || (this.layout === 'a' && heldId === id)) && a.length + (this.layout === 'a' && heldId && !a.includes(heldId) ? 1 : 0) === IDS.length;
      const okB = IDS.every((id) => b.filter((k) => k === id).length + (this.layout === 'b' && heldId === id && !b.includes(id) ? 1 : 0) === 1);
      return { a: okA, b: okB };
    }
  }

  /* ==========================================================================================
   * 9. Recommended camera poses (world), given the library origin(s)
   * ========================================================================================== */
  // pose = {eye, target, up, fov (rad)}; desk.js / DeskCameras may override.
  function cameras(lib, bookId) {
    const oA = lib ? lib.origin : { x: 0, z: 0, a: 0 }, oB = lib ? lib.originB : oA;
    const P = (o, e, t, fov) => { const E = toWorld2(o, [e[0], e[2]]), T = toWorld2(o, [t[0], t[2]]); return { eye: [E[0], e[1], E[1]], target: [T[0], t[1], T[1]], up: [0, 1, 0], fov }; };
    const out = {
      libraryA: P(oA, [0.25, 1.05, 1.95], [0, 0.18, 0], 0.62),          // three-quarter from the front-right, slightly above
      libraryB: P(oB, [0.15, 0.62, 1.75], [0, 0.32, 0], 0.6),           // near-frontal on the spines and both bookends
      bookRead: { note: 'Reading is a DOM overlay (BookReader); dim the scene and hold the camera on bookInspect.' },
    };
    if (lib && bookId) {
      const M = lib.matrices()[bookId];
      if (M) { const c = xform(M, [0, BOOK[bookId].units.t / 2, 0]); out.bookInspect = { eye: [c[0] + 0.32, c[1] + 0.55, c[2] + 0.75], target: c, up: [0, 1, 0], fov: 0.5 }; }
    }
    return out;
  }

  /* ==========================================================================================
   * Export
   * ========================================================================================== */
  const DeskLibrary = {
    MM, BOOKS, BOOK, IDS, SHELF, BOOKEND, LIFT,
    bookProfile, bookMesh, coverLayout, coverCanvas, setArt, get artVersion() { return artVersion; }, on,
    shelfMesh, sculptureMesh, bookendProxies, bookendKinds, materials,
    Library, createLibrary: (opts) => new Library(opts),
    cameras,
    _internal: { thinkerSDF, sisyphusSDF, polygonize, clip, hull, inside, rectPoly, mat, mul, defaultStack, defaultShelf, BOULDER },
  };
  root.DeskLibrary = DeskLibrary;
})(typeof window !== 'undefined' ? window : globalThis);
