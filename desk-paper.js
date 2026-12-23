/* desk-paper.js
 * --------------------------------------------------------------------------
 * The editorial paper as a physical sheet: a thin deformable grid mesh, the lift from the desk into
 * a suspended reading pose (and back down), the card swaps of version B, and the soft shadow the
 * sheet casts on the desk. See docs/discovery-contract.md, "desk-paper.js".
 *
 *   DeskPaper.create({w, l, cols, rows, thickness}) → mesh (update(params) rewrites pos/nor in place)
 *   DeskPaper.lift(restM, airM, t, vel, opts?, out?) → {M, params, shadow, alpha}
 *   DeskPaper.swap(airM, t, dir, role, opts?, out?)  → {M, params, shadow, alpha}
 *   DeskPaper.Spring                                 critically-damped-ish exact spring
 *   DeskPaper.TUNE                                   every tuning number (mutable, for the editor)
 *
 * Plain browser script, no dependencies; also loads in node (vm) for tests.
 *
 * Frames and units
 *   - Metres. Matrices are column-major Float32Array(16) (as desk.js's m4), rigid (no scale).
 *   - Paper local frame: printed face +y, width w along x, length l along z, the TOP of the printed
 *     page toward −z, centred in x/z. Flat, the back face lies at y = 0 and the face at y = thickness
 *     (like DeskObjects.slip), so a rest matrix with its origin on the desk never sinks into it.
 *
 * Deformation params (all 0 → flat; dimensionless / radians, independent of the sheet size)
 *   bend  cylindrical bow across the width: the side edges sit bend·w above (+y, toward the reader)
 *         the centre line. 0.012 = a 1.2 % bow.
 *   lead  the leading edge's extra rotation (radians) toward +y relative to the page centre; the
 *         curvature grows toward that edge (θ = lead·s² over the leading half), the other half
 *         stays straight. The lead edge is the one that rises most between rest and air (`auto`),
 *         or opts.leadEdge 'top' | 'bottom' | 'left' | 'right'.
 *   curl  a lift of the four corners (+y) of curl·min(w,l)·su²·sv² (card stock that won't lie flat).
 *   sag   gravity droop: the lower half of the page (toward +z, the page bottom) bends back (−y)
 *         to an edge angle of `sag` radians.
 *   The bend, lead and sag profiles are integrated as inextensible curves (arc length preserved);
 *   only `curl` is a small additive lift.
 * -------------------------------------------------------------------------- */
(function (root) {
  'use strict';

  /* ======================================================================
   * Tuning
   * ====================================================================== */
  const TUNE = {
    // Spring (lift and descent): ω rad/s, ζ damping ratio. 1 % settle ≈ 0.42 s, overshoot ≈ 2.1 %.
    omega: 15.5,
    zeta: 0.775,
    // Settled (suspended) shape: a gentle bow, a whisper of corner curl, almost no sag.
    bendAir: 0.011,
    curlAir: 0.0015,
    sagAir: 0.006,
    // Resting on the desk: flat with the corners just off the wood.
    curlRest: 0.0035,
    // The lift: peak leading-edge lead (rad, at t ≈ 1/3), velocity drag on the bow (per 1/s of t),
    // rotation-ahead / translation-behind amounts, and the arc the trailing edge rides on.
    lead: 0.42,
    bendVel: 0.0032,
    bendVelMax: 0.03,
    rotAhead: 0.6,       // r(e) = e + rotAhead·e(1−e)²: the page turns early …
    posBehind: 0.6,      // p(e) = e − posBehind·e(1−e)²: … while its trailing edge follows late
    arc: 0.025,          // metres the trailing edge rides above the straight line
    descentLead: 0.65,   // the lead is milder on the way down (blend by sign of vel)
    // Shadow: blur radius (m) = soft0 + softK·height; alpha = alpha0 / (1 + alphaK·height).
    soft0: 0.025,
    softK: 0.4,
    alpha0: 0.35,
    alphaK: 5,
    // B card swap (forward paths; backward plays them in reverse). Metres / radians.
    swapOutSpan: 0.72,   // the old card uses t ∈ [0, 0.72] …
    swapInStart: 0.28,   // … the new card t ∈ [0.28, 1]
    outBack: 0.17, outDown: 0.09, outTip: 0.5,      // falls back, down, top tipping away
    inDown: 0.13, inBack: 0.025, inTip: -0.16,      // rises from below, top leaning toward the reader
    swapBend: 0.012, swapLeadOut: -0.22, swapLeadIn: 0.16,
  };

  /* ======================================================================
   * Small math (no allocation in the hot paths: scratch arrays are module-level)
   * ====================================================================== */
  const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  const smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
  const smoothstep = (a, b, x) => smooth((x - a) / (b - a));

  // Rotation part of a rigid column-major matrix → quaternion [x, y, z, w].
  function quatFromMat(m, q) {
    // Normalise the basis columns (tolerates float noise / tiny scale).
    const sx = Math.hypot(m[0], m[1], m[2]) || 1, sy = Math.hypot(m[4], m[5], m[6]) || 1, sz = Math.hypot(m[8], m[9], m[10]) || 1;
    const m00 = m[0] / sx, m10 = m[1] / sx, m20 = m[2] / sx;
    const m01 = m[4] / sy, m11 = m[5] / sy, m21 = m[6] / sy;
    const m02 = m[8] / sz, m12 = m[9] / sz, m22 = m[10] / sz;
    const tr = m00 + m11 + m22;
    if (tr > 0) {
      const s = Math.sqrt(tr + 1) * 2;
      q[3] = 0.25 * s; q[0] = (m21 - m12) / s; q[1] = (m02 - m20) / s; q[2] = (m10 - m01) / s;
    } else if (m00 > m11 && m00 > m22) {
      const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
      q[3] = (m21 - m12) / s; q[0] = 0.25 * s; q[1] = (m01 + m10) / s; q[2] = (m02 + m20) / s;
    } else if (m11 > m22) {
      const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
      q[3] = (m02 - m20) / s; q[0] = (m01 + m10) / s; q[1] = 0.25 * s; q[2] = (m12 + m21) / s;
    } else {
      const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
      q[3] = (m10 - m01) / s; q[0] = (m02 + m20) / s; q[1] = (m12 + m21) / s; q[2] = 0.25 * s;
    }
    return q;
  }
  // Slerp (shortest arc); f may leave [0, 1] slightly (extrapolates along the same great circle).
  function slerp(a, b, f, o) {
    let bx = b[0], by = b[1], bz = b[2], bw = b[3];
    let d = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
    if (d < 0) { d = -d; bx = -bx; by = -by; bz = -bz; bw = -bw; }
    let ka, kb;
    if (d > 0.9995) { ka = 1 - f; kb = f; }
    else { const th = Math.acos(d), s = Math.sin(th); ka = Math.sin((1 - f) * th) / s; kb = Math.sin(f * th) / s; }
    o[0] = ka * a[0] + kb * bx; o[1] = ka * a[1] + kb * by; o[2] = ka * a[2] + kb * bz; o[3] = ka * a[3] + kb * bw;
    const n = Math.hypot(o[0], o[1], o[2], o[3]) || 1;
    o[0] /= n; o[1] /= n; o[2] /= n; o[3] /= n;
    return o;
  }
  // Quaternion → rotation columns written into a column-major matrix (translation untouched).
  function matFromQuat(q, M) {
    const x = q[0], y = q[1], z = q[2], w = q[3];
    M[0] = 1 - 2 * (y * y + z * z); M[1] = 2 * (x * y + z * w); M[2] = 2 * (x * z - y * w); M[3] = 0;
    M[4] = 2 * (x * y - z * w); M[5] = 1 - 2 * (x * x + z * z); M[6] = 2 * (y * z + x * w); M[7] = 0;
    M[8] = 2 * (x * z + y * w); M[9] = 2 * (y * z - x * w); M[10] = 1 - 2 * (x * x + y * y); M[11] = 0;
    M[15] = 1;
    return M;
  }
  // Rotate a local vector by a matrix's 3×3 → o.
  const rot = (M, x, y, z, o) => { o[0] = M[0] * x + M[4] * y + M[8] * z; o[1] = M[1] * x + M[5] * y + M[9] * z; o[2] = M[2] * x + M[6] * y + M[10] * z; return o; };

  /* ======================================================================
   * The shape: two 1-D inextensible profiles (across = u, along = v) plus corner curl
   * ====================================================================== */
  // Lead edge codes: 0 top (−z, v = 0), 1 bottom (+z), 2 left (−x, u = 0), 3 right (+x).
  const EDGE_NAMES = ['top', 'bottom', 'left', 'right'];
  const edgeCode = (e) => { const i = EDGE_NAMES.indexOf(e); return i < 0 ? -1 : i; };

  // Tangent angle of the across (u) profile at s ∈ [−1, 1] (s = 2u − 1).
  function thetaU(p, lead, s) {
    let th = 4 * p.bend * s;
    if (lead === 2) { if (s < 0) th -= p.lead * s * s; }
    else if (lead === 3) { if (s > 0) th += p.lead * s * s; }
    return th;
  }
  // Tangent angle of the along (v) profile at s ∈ [−1, 1] (s = 2v − 1, −1 = top of the page).
  function thetaV(p, lead, s) {
    let th = 0;
    if (s > 0) th -= p.sag * s * s;
    if (lead === 0) { if (s < 0) th -= p.lead * s * s; }
    else if (lead === 1) { if (s > 0) th += p.lead * s * s; }
    return th;
  }
  // Integrate a profile on n+1 nodes (s = −1…1) from the centre outward with the midpoint rule:
  // fills A (along-axis coordinate, metres), H (height), TH (angle). half = half-length (m).
  function integrate(n, half, isU, p, lead, A, H, TH) {
    const f = isU ? thetaU : thetaV, ds = 2 / n, step = half * ds;
    // Start from node 0 at (0, 0), then shift so the (possibly fractional) centre is the origin.
    A[0] = 0; H[0] = 0; TH[0] = f(p, lead, -1);
    for (let k = 1; k <= n; k++) {
      const sm = -1 + (k - 0.5) * ds, th = f(p, lead, sm);
      A[k] = A[k - 1] + step * Math.cos(th);
      H[k] = H[k - 1] + step * Math.sin(th);
      TH[k] = f(p, lead, -1 + k * ds);
    }
    const c = n / 2, c0 = Math.floor(c), fr = c - c0, c1 = Math.min(n, c0 + 1);
    const a0 = A[c0] + (A[c1] - A[c0]) * fr, h0 = H[c0] + (H[c1] - H[c0]) * fr;
    for (let k = 0; k <= n; k++) { A[k] -= a0; H[k] -= h0; }
  }
  // One point of the deformed mid-surface at (su, sv) ∈ [−1, 1]² (for poses / shadows), by
  // integrating the two profiles from the centre with `steps` midpoint steps. o = [x, y, z].
  function midPoint(p, lead, w, l, T, su, sv, o) {
    const steps = 10;
    let x = 0, yu = 0, z = 0, yv = 0;
    let ds = su / steps;
    for (let k = 0; k < steps; k++) { const th = thetaU(p, lead, (k + 0.5) * ds); x += (w / 2) * ds * Math.cos(th); yu += (w / 2) * ds * Math.sin(th); }
    ds = sv / steps;
    for (let k = 0; k < steps; k++) { const th = thetaV(p, lead, (k + 0.5) * ds); z += (l / 2) * ds * Math.cos(th); yv += (l / 2) * ds * Math.sin(th); }
    o[0] = x; o[1] = T / 2 + yu + yv + p.curl * Math.min(w, l) * su * su * sv * sv; o[2] = z;
    return o;
  }

  /* ======================================================================
   * The mesh
   * ====================================================================== */
  /**
   * @param {object} [o] {w=0.27, l=0.36, cols=24, rows=32, thickness=0.0006, leadEdge='top'}
   * @returns mesh {pos, nor, uv: Float32Array; idx: Uint32Array; parts (array of {name, first,
   *   count}, also keyed .face/.back/.edge); count (index count); vertexCount; w, l, thickness, dims;
   *   params (current); leadEdge; update(params) → bool}
   * Face uv: (0,0) at the page's top-left (−w/2, −l/2), u along +x, v along +z (v = 0 at the top),
   * so a 2D canvas uploaded with UNPACK_FLIP_Y false reads correctly (same as DeskObjects.slip).
   * Back uv: (1 − u, v), mirrored so a print on the back would read when the sheet is turned over.
   * Edge uv: (along, 0 back side … 1 face side).
   * Triangles are CCW seen from the side their normal points to.
   */
  function create(o) {
    o = Object.assign({ w: 0.27, l: 0.36, cols: 24, rows: 32, thickness: 0.0006, leadEdge: 'top' }, o || {});
    const W = o.w, L = o.l, T = o.thickness, nu = Math.max(2, o.cols | 0), nv = Math.max(2, o.rows | 0);
    const NG = (nu + 1) * (nv + 1);
    const nEdge = 2 * (nu + 1) * 2 + 2 * (nv + 1) * 2;
    const NVt = 2 * NG + nEdge;
    const pos = new Float32Array(NVt * 3), nor = new Float32Array(NVt * 3), uv = new Float32Array(NVt * 2);
    const gi = (i, j) => j * (nu + 1) + i;                 // grid vertex (face); back = + NG
    const E0 = 2 * NG;                                     // edge strips: top, bottom, left, right
    const eTop = E0, eBot = eTop + 2 * (nu + 1), eLeft = eBot + 2 * (nu + 1), eRight = eLeft + 2 * (nv + 1);
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const k = gi(i, j), u = i / nu, v = j / nv;
      uv[k * 2] = u; uv[k * 2 + 1] = v;
      uv[(k + NG) * 2] = 1 - u; uv[(k + NG) * 2 + 1] = v;
    }
    const edgeUV = (base, n) => { for (let k = 0; k <= n; k++) { uv[(base + 2 * k) * 2] = k / n; uv[(base + 2 * k) * 2 + 1] = 1; uv[(base + 2 * k + 1) * 2] = k / n; uv[(base + 2 * k + 1) * 2 + 1] = 0; } };
    edgeUV(eTop, nu); edgeUV(eBot, nu); edgeUV(eLeft, nv); edgeUV(eRight, nv);

    // Scratch profiles (reused every update).
    const AU = new Float64Array(nu + 1), HU = new Float64Array(nu + 1), TU = new Float64Array(nu + 1);
    const AV = new Float64Array(nv + 1), HV = new Float64Array(nv + 1), TV = new Float64Array(nv + 1);
    const CU = new Float64Array(nu + 1), SU = new Float64Array(nu + 1), CV = new Float64Array(nv + 1), SV = new Float64Array(nv + 1);
    const SG_U = new Float64Array(nu + 1), SG_V = new Float64Array(nv + 1);
    for (let i = 0; i <= nu; i++) SG_U[i] = (2 * i) / nu - 1;
    for (let j = 0; j <= nv; j++) SG_V[j] = (2 * j) / nv - 1;
    const NG3 = NG * 3;
    // Rim grid indices per edge strip (top, bottom, left, right) and each strip's first vertex.
    const RIMS = [new Uint32Array(nu + 1), new Uint32Array(nu + 1), new Uint32Array(nv + 1), new Uint32Array(nv + 1)];
    for (let i = 0; i <= nu; i++) { RIMS[0][i] = gi(i, 0); RIMS[1][i] = gi(i, nv); }
    for (let j = 0; j <= nv; j++) { RIMS[2][j] = gi(0, j); RIMS[3][j] = gi(nu, j); }
    const RIM_BASE = [eTop, eBot, eLeft, eRight];

    const mesh = {
      pos, nor, uv, idx: null, parts: null, count: 0, vertexCount: NVt,
      w: W, l: L, thickness: T, dims: { w: W, l: L, thickness: T, cols: nu, rows: nv },
      leadEdge: o.leadEdge, params: { bend: NaN, lead: NaN, curl: NaN, sag: NaN },
      update,
    };

    function update(p) {
      p = p || ZERO;
      const P = mesh.params, eps = 1e-6;
      const lead = typeof p.leadEdge === 'number' ? p.leadEdge : edgeCode(p.leadEdge || mesh.leadEdge);
      const bend = p.bend || 0, ld = p.lead || 0, curl = p.curl || 0, sag = p.sag || 0;
      if (Math.abs(bend - P.bend) < eps && Math.abs(ld - P.lead) < eps && Math.abs(curl - P.curl) < eps &&
          Math.abs(sag - P.sag) < eps && lead === P.leadCode) return false;
      P.bend = bend; P.lead = ld; P.curl = curl; P.sag = sag; P.leadCode = lead;
      integrate(nu, W / 2, true, P, lead, AU, HU, TU);
      integrate(nv, L / 2, false, P, lead, AV, HV, TV);
      for (let i = 0; i <= nu; i++) { CU[i] = Math.cos(TU[i]); SU[i] = Math.sin(TU[i]); }
      for (let j = 0; j <= nv; j++) { CV[j] = Math.cos(TV[j]); SV[j] = Math.sin(TV[j]); }
      const cm = curl * Math.min(W, L), h = T / 2, kx = cm * 4 / W, kz = cm * 4 / L;
      let k = 0;
      for (let j = 0; j <= nv; j++) {
        const sv = SG_V[j], sv2 = sv * sv, cv = CV[j], svn = SV[j], hv = h + HV[j], mz = AV[j];
        for (let i = 0; i <= nu; i++, k++) {
          const su = SG_U[i], su2 = su * su, cu = CU[i];
          // Tangents: tu = (cu, sin θu + ∂c/∂x·cu, 0), tv = (0, sin θv + ∂c/∂z·cv, cv); n = tv × tu.
          const tuy = SU[i] + kx * su * sv2 * cu, tvy = svn + kz * sv * su2 * cv;
          let nx = -cv * tuy, ny = cv * cu, nz = -tvy * cu;
          const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
          nx *= inv; ny *= inv; nz *= inv;
          const mx = AU[i], my = hv + HU[i] + cm * su2 * sv2;
          const f3 = k * 3, b3 = f3 + NG3;
          pos[f3] = mx + nx * h; pos[f3 + 1] = my + ny * h; pos[f3 + 2] = mz + nz * h;
          nor[f3] = nx; nor[f3 + 1] = ny; nor[f3 + 2] = nz;
          pos[b3] = mx - nx * h; pos[b3 + 1] = my - ny * h; pos[b3 + 2] = mz - nz * h;
          nor[b3] = -nx; nor[b3 + 1] = -ny; nor[b3 + 2] = -nz;
        }
      }
      // Edge strips: copy the rim's face/back positions; outward normal = the in-surface tangent
      // (±tu on the left/right rims, ±tv on the top/bottom rims).
      for (let e = 0; e < 4; e++) {
        const rim = RIMS[e], base = RIM_BASE[e], sgn = (e === 0 || e === 2) ? -1 : 1, alongU = e >= 2;
        for (let q = 0; q < rim.length; q++) {
          const g = rim[q], f3 = g * 3, b3 = f3 + NG3, e3 = (base + 2 * q) * 3, e3b = e3 + 3;
          pos[e3] = pos[f3]; pos[e3 + 1] = pos[f3 + 1]; pos[e3 + 2] = pos[f3 + 2];
          pos[e3b] = pos[b3]; pos[e3b + 1] = pos[b3 + 1]; pos[e3b + 2] = pos[b3 + 2];
          const ii = g % (nu + 1), jj = (g - ii) / (nu + 1), su = SG_U[ii], sv = SG_V[jj];
          let ex = 0, ey, ez = 0;
          if (alongU) { const c = CU[ii]; ex = sgn * c; ey = sgn * (SU[ii] + kx * su * sv * sv * c); }
          else { const c = CV[jj]; ez = sgn * c; ey = sgn * (SV[jj] + kz * sv * su * su * c); }
          const inv = 1 / Math.sqrt(ex * ex + ey * ey + ez * ez);
          nor[e3] = nor[e3b] = ex * inv; nor[e3 + 1] = nor[e3b + 1] = ey * inv; nor[e3 + 2] = nor[e3b + 2] = ez * inv;
        }
      }
      return true;
    }

    // Build flat once, then derive winding from the geometry (CCW toward each vertex normal).
    update(ZERO);
    const idx = [];
    const tri = (a, b, c) => {
      const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
      const ux = pos[b * 3] - ax, uy = pos[b * 3 + 1] - ay, uz = pos[b * 3 + 2] - az;
      const vx = pos[c * 3] - ax, vy = pos[c * 3 + 1] - ay, vz = pos[c * 3 + 2] - az;
      const gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx;
      const nx = nor[a * 3] + nor[b * 3] + nor[c * 3], ny = nor[a * 3 + 1] + nor[b * 3 + 1] + nor[c * 3 + 1], nz = nor[a * 3 + 2] + nor[b * 3 + 2] + nor[c * 3 + 2];
      if (gx * nx + gy * ny + gz * nz >= 0) idx.push(a, b, c); else idx.push(a, c, b);
    };
    const quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); };
    const parts = [];
    const begin = (name) => { const p = { name, first: idx.length, count: 0 }; parts.push(p); parts[name] = p; return p; };
    let part = begin('face');
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) quad(gi(i, j), gi(i + 1, j), gi(i + 1, j + 1), gi(i, j + 1));
    part.count = idx.length - part.first;
    part = begin('back');
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) quad(gi(i, j) + NG, gi(i + 1, j) + NG, gi(i + 1, j + 1) + NG, gi(i, j + 1) + NG);
    part.count = idx.length - part.first;
    part = begin('edge');
    const edgeQuads = (base, n) => { for (let k = 0; k < n; k++) { const a = base + 2 * k; quad(a, a + 1, a + 3, a + 2); } };
    edgeQuads(eTop, nu); edgeQuads(eBot, nu); edgeQuads(eLeft, nv); edgeQuads(eRight, nv);
    part.count = idx.length - part.first;
    mesh.idx = new Uint32Array(idx);
    mesh.parts = parts;
    mesh.count = idx.length;
    return mesh;
  }
  const ZERO = Object.freeze({ bend: 0, lead: 0, curl: 0, sag: 0 });

  /* ======================================================================
   * Spring: exact solution of x'' = ω²(target − x) − 2ζω x' (any dt, no drift)
   * ====================================================================== */
  class Spring {
    /** @param {object} [o] {x=0, v=0, omega=TUNE.omega, zeta=TUNE.zeta} */
    constructor(o) {
      o = o || {};
      this.x = o.x || 0; this.v = o.v || 0;
      this.omega = o.omega || TUNE.omega; this.zeta = o.zeta ?? TUNE.zeta;
    }
    /** Advance by dt seconds toward target; returns x. */
    step(target, dt) {
      if (!(dt > 0)) return this.x;
      const w = this.omega, z = Math.min(this.zeta, 1);
      const y0 = this.x - target, v0 = this.v;
      let y, v;
      if (z >= 0.9999) {
        const e = Math.exp(-w * dt), c = v0 + w * y0;
        y = (y0 + c * dt) * e; v = (v0 - w * c * dt) * e;
      } else {
        const wd = w * Math.sqrt(1 - z * z), e = Math.exp(-z * w * dt), cs = Math.cos(wd * dt), sn = Math.sin(wd * dt);
        y = e * (y0 * cs + ((v0 + z * w * y0) / wd) * sn);
        v = e * (v0 * cs - ((w * w * y0 + z * w * v0) / wd) * sn);
      }
      this.x = target + y; this.v = v;
      if (Math.abs(y) < 1e-5 && Math.abs(v) < 1e-4) { this.x = target; this.v = 0; }
      return this.x;
    }
    /** Jump to x (velocity v, default 0). */
    set(x, v) { this.x = x; this.v = v || 0; return this; }
    /** True once at rest on target (within eps). */
    settled(target, eps) { eps = eps || 1e-3; return Math.abs(this.x - target) < eps && Math.abs(this.v) < eps * 10; }
  }

  /* ======================================================================
   * Pose helpers
   * ====================================================================== */
  const qA = [0, 0, 0, 1], qB = [0, 0, 0, 1], qC = [0, 0, 0, 1];
  const v0 = [0, 0, 0], v1 = [0, 0, 0], v2 = [0, 0, 0], pv = [0, 0, 0];
  const CORN = [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [1, 0], [0, 1], [-1, 0]];
  const cw = new Float64Array(16 * 3);    // world points scratch (8 used)

  // Which edge rises most from rest to air (rotation only, centre-relative)? → code 0..3.
  function autoLead(restM, airM, w, l) {
    const mids = [[0, -l / 2], [0, l / 2], [-w / 2, 0], [w / 2, 0]];   // top, bottom, left, right (x, z)
    let best = 0, bv = -Infinity;
    for (let k = 0; k < 4; k++) {
      const x = mids[k][0], z = mids[k][1];
      const dy = (airM[1] * x + airM[9] * z) - (restM[1] * x + restM[9] * z);
      if (dy > bv + 1e-9) { bv = dy; best = k; }
    }
    return best;
  }
  const leadOf = (o, restM, airM, w, l) => {
    const e = o && o.leadEdge;
    if (typeof e === 'number') return e;
    const c = e ? edgeCode(e) : -1;
    return c >= 0 ? c : autoLead(restM, airM, w, l);
  };
  // Local (su, sv) of the edge midpoint opposite the lead edge (the trailing edge, the pivot).
  const PIV = [[0, 1], [0, -1], [1, 0], [-1, 0]];

  function newResult() {
    return { M: new Float32Array(16), params: { bend: 0, lead: 0, curl: 0, sag: 0, leadEdge: 'top' },
      shadow: { x: 0, z: 0, a: 0, w: 0, l: 0, soft: 1600, alpha: 0, radius: 0, height: 0 }, alpha: 1 };
  }

  // Deformed corners + edge mids → world (cw), the floor clamp, and the shadow descriptor.
  function finish(out, w, l, T, lead, floorY) {
    const M = out.M, P = out.params;
    let minY = Infinity;
    for (let k = 0; k < 8; k++) {
      midPoint(P, lead, w, l, T, CORN[k][0], CORN[k][1], pv);
      const x = M[0] * pv[0] + M[4] * pv[1] + M[8] * pv[2] + M[12];
      const y = M[1] * pv[0] + M[5] * pv[1] + M[9] * pv[2] + M[13];
      const z = M[2] * pv[0] + M[6] * pv[1] + M[10] * pv[2] + M[14];
      cw[k * 3] = x; cw[k * 3 + 1] = y; cw[k * 3 + 2] = z;
      if (y < minY) minY = y;
    }
    // Never below the desk: the back face (mid − T/2) stays at or above floorY.
    const deficit = floorY - (minY - T / 2);
    if (deficit > 0) { M[13] += deficit; for (let k = 0; k < 8; k++) cw[k * 3 + 1] += deficit; }
    // Shadow: the 4 corners projected straight down; oriented by the sheet's width axis.
    const S = out.shadow;
    let cx = 0, cz = 0, cy = 0;
    for (let k = 0; k < 4; k++) { cx += cw[k * 3]; cy += cw[k * 3 + 1]; cz += cw[k * 3 + 2]; }
    cx /= 4; cz /= 4; cy /= 4;
    let a;
    if (Math.hypot(M[0], M[2]) > 1e-3) a = Math.atan2(-M[2], M[0]);
    else a = Math.atan2(M[8], M[10]);
    const ca = Math.cos(a), sa = Math.sin(a);
    let hx = 0, hz = 0;
    for (let k = 0; k < 4; k++) {
      const dx = cw[k * 3] - cx, dz = cw[k * 3 + 2] - cz;
      const qx = Math.abs(ca * dx - sa * dz), qz = Math.abs(sa * dx + ca * dz);
      if (qx > hx) hx = qx; if (qz > hz) hz = qz;
    }
    const h = Math.max(0, cy - floorY - T / 2);
    const r = TUNE.soft0 + TUNE.softK * h;
    S.x = cx; S.z = cz; S.a = a; S.w = hx; S.l = hz;
    S.radius = r; S.soft = 1 / (r * r); S.height = h;
    S.alpha = (TUNE.alpha0 / (1 + TUNE.alphaK * h)) * out.alpha;
    P.leadEdge = EDGE_NAMES[lead];
    return out;
  }

  /* ======================================================================
   * Lift: rest (t = 0) → suspended (t = 1)
   * ====================================================================== */
  // Shape for lift progress t and spring velocity vel (1/s). Pure and continuous in (t, vel).
  function liftParams(t, vel, P) {
    const e = clamp01(t);
    const env = 6.75 * e * (1 - e) * (1 - e);                       // 0 → peak 1 at e = 1/3 → 0, flat at 1
    const down = 0.5 - 0.5 * Math.tanh(vel * 0.8);                   // ≈1 when descending, ≈0 rising
    P.lead = TUNE.lead * env * (1 - (1 - TUNE.descentLead) * down);
    let dyn = -TUNE.bendVel * vel;                                   // edges lag the travel (air drag)
    if (dyn > TUNE.bendVelMax) dyn = TUNE.bendVelMax; else if (dyn < -TUNE.bendVelMax) dyn = -TUNE.bendVelMax;
    const s = smooth(e);
    P.bend = TUNE.bendAir * s + dyn * smooth(e * 5);               // no drag bow while on the desk
    P.sag = TUNE.sagAir * e * e;
    P.curl = TUNE.curlRest + (TUNE.curlAir - TUNE.curlRest) * s;
    return P;
  }

  /**
   * @param {Float32Array} restM  the sheet lying on the desk (paper local frame, face up)
   * @param {Float32Array} airM   the suspended reading pose
   * @param {number} t   lift progress (spring x): 0 on the desk, 1 suspended; may overshoot a little
   * @param {number} vel dt/dt (spring v, 1/s)
   * @param {object} [opts] {w, l, thickness (defaults 0.27 / 0.36 / 0.0006 — pass the mesh itself),
   *   leadEdge 'auto' | 'top' | 'bottom' | 'left' | 'right', floorY (default restM's y)}
   * @param {object} [out] a previous result to reuse (no allocation)
   * @returns {{M, params, shadow, alpha}}
   */
  function lift(restM, airM, t, vel, opts, out) {
    out = out || newResult();
    opts = opts || {};
    const w = opts.w || 0.27, l = opts.l || 0.36, T = opts.thickness ?? 0.0006;
    const floorY = opts.floorY ?? restM[13];
    vel = vel || 0;
    if (!(t === t)) t = 0;
    const lead = leadOf(opts, restM, airM, w, l);
    const P = liftParams(t, vel, out.params);
    out.alpha = 1;
    // Rotation leads (the page turns toward the reader early), the trailing edge follows late.
    // Beyond 1 both extrapolate with unit slope (the spring's small overshoot carries through);
    // below 0 they hold at the rest pose (the sheet lands, it doesn't sink).
    const e = clamp01(t), over = t > 1 ? t - 1 : 0, g = e * (1 - e) * (1 - e);
    const r = e + TUNE.rotAhead * g + over, p = e - TUNE.posBehind * g + over;
    quatFromMat(restM, qA); quatFromMat(airM, qB); slerp(qA, qB, r, qC);
    const M = out.M;
    matFromQuat(qC, M);
    // The pivot: the trailing edge's midpoint on the current (deformed) sheet.
    const pu = PIV[lead][0], pvv = PIV[lead][1];
    midPoint(P, lead, w, l, T, pu, pvv, v2);
    rot(restM, v2[0], v2[1], v2[2], v0); rot(airM, v2[0], v2[1], v2[2], v1);
    const pr = clamp01(p);
    const arc = TUNE.arc * Math.sin(Math.PI * pr);
    const wx = restM[12] + v0[0] + (airM[12] + v1[0] - restM[12] - v0[0]) * p;
    const wy = restM[13] + v0[1] + (airM[13] + v1[1] - restM[13] - v0[1]) * p + arc;
    const wz = restM[14] + v0[2] + (airM[14] + v1[2] - restM[14] - v0[2]) * p;
    rot(M, v2[0], v2[1], v2[2], v0);
    M[12] = wx - v0[0]; M[13] = wy - v0[1]; M[14] = wz - v0[2];
    return finish(out, w, l, T, lead, floorY);
  }

  /* ======================================================================
   * Swap (version B): the old card leaves, the new card arrives
   * ====================================================================== */
  // Pose at distance d ∈ [0, 1] from the air pose along path A (fall back: back, down, top tipping
  // away) or B (rise from below, top leaning toward the reader). Writes out.M / out.params.
  function swapPose(airM, d, pathA, out) {
    const M = out.M, P = out.params;
    // Rotate about the card's bottom edge (local +z edge): Rx(φ) in local space; φ < 0 tips the
    // top (−z) back toward −y, away from the reader.
    const phi = pathA ? -TUNE.outTip * d : -TUNE.inTip * d;
    const c = Math.cos(phi), s = Math.sin(phi);
    // R = airR · Rx(φ): columns x' = x, y' = c·y + s·z, z' = −s·y + c·z (in air's basis).
    M[0] = airM[0]; M[1] = airM[1]; M[2] = airM[2]; M[3] = 0;
    M[4] = c * airM[4] + s * airM[8]; M[5] = c * airM[5] + s * airM[9]; M[6] = c * airM[6] + s * airM[10]; M[7] = 0;
    M[8] = -s * airM[4] + c * airM[8]; M[9] = -s * airM[5] + c * airM[9]; M[10] = -s * airM[6] + c * airM[10]; M[11] = 0;
    // Keep the bottom-edge midpoint (local (0, 0, l/2)) where it was, then travel.
    const l2 = out._l / 2;
    const bx = airM[8] * l2, by = airM[9] * l2, bz = airM[10] * l2;     // air: centre → bottom
    const nx = M[8] * l2, ny = M[9] * l2, nz = M[10] * l2;              // now: centre → bottom
    // Travel: "back" = away from the reader, horizontal (−face normal projected on the desk).
    let fx = -airM[4], fz = -airM[6];
    const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
    const back = (pathA ? TUNE.outBack : TUNE.inBack) * d, down = (pathA ? TUNE.outDown : TUNE.inDown) * d;
    M[12] = airM[12] + bx - nx + fx * back;
    M[13] = airM[13] + by - ny - down;
    M[14] = airM[14] + bz - nz + fz * back;
    M[15] = 1;
    const bump = Math.sin(Math.PI * Math.min(1, d));
    P.bend = TUNE.bendAir + TUNE.swapBend * bump;
    P.lead = (pathA ? TUNE.swapLeadOut : TUNE.swapLeadIn) * bump;
    P.sag = TUNE.sagAir; P.curl = TUNE.curlAir;
    out.alpha = 1 - smoothstep(0.5, 1, d);
  }

  /**
   * @param {Float32Array} airM  the card's suspended pose (its settled reading pose)
   * @param {number} t    swap progress 0…1 (the same t for both cards; each uses its own window)
   * @param {number} dir  +1 forward (→), −1 backward (←)
   * @param {'out'|'in'} role  the old card leaving / the new card arriving
   * @param {object} [opts] {w, l, thickness, floorY (default 0)}
   * @param {object} [out]
   * @returns {{M, params, shadow, alpha}} alpha 1 → 0 as the card leaves (desk.js may fade with it;
   *   the motion alone also carries it out of the reading area)
   *
   * Forward: old card falls back and down, top tipping away (path A, ease-in); new card rises from
   * below into place (path B, ease-out). Backward is the exact reverse: old card sinks down along
   * B, new card rises back up along A, tipping forward into place.
   */
  function swap(airM, t, dir, role, opts, out) {
    out = out || newResult();
    opts = opts || {};
    const w = opts.w || 0.27, l = opts.l || 0.36, T = opts.thickness ?? 0.0006;
    const floorY = opts.floorY ?? 0;
    out._l = l;
    const isOut = role === 'out', fwd = !(dir < 0);
    const tau = isOut ? clamp01(t / TUNE.swapOutSpan) : clamp01((t - TUNE.swapInStart) / (1 - TUNE.swapInStart));
    let d, pathA;
    if (fwd) { if (isOut) { d = tau * tau; pathA = true; } else { d = Math.pow(1 - tau, 3); pathA = false; } }
    else { if (isOut) { d = tau * tau * tau; pathA = false; } else { d = (1 - tau) * (1 - tau); pathA = true; } }
    swapPose(airM, d, pathA, out);
    return finish(out, w, l, T, 0, floorY);
  }

  /** The settled suspended shape (t = 1, vel = 0) and the resting shape (t = 0). */
  function settledParams() { return liftParams(1, 0, { bend: 0, lead: 0, curl: 0, sag: 0 }); }
  function restParams() { return liftParams(0, 0, { bend: 0, lead: 0, curl: 0, sag: 0 }); }

  const api = {
    create, lift, swap, Spring, TUNE,
    liftParams, settledParams, restParams, newResult,
    autoLead: (restM, airM, w, l) => EDGE_NAMES[autoLead(restM, airM, w || 0.27, l || 0.36)],
    _internal: { midPoint, quatFromMat, slerp, matFromQuat, edgeCode },
  };
  root.DeskPaper = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
