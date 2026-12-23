/* desk-motion.js — window.DeskMotion
 * --------------------------------------------------------------------------
 * The desk's camera choreography and the physical disk paths. Pure functions:
 * no state, no DOM. Everything is read through the anchors object A that
 * desk.js passes in (see docs/desk-contract.md), so ?arrange layouts work.
 *
 *   A = { holderM(), macM(), slots[k] → {y,z,tilt}, slot {x,y,z}, screen {x0,x1,y0,y1,z},
 *         DISK {w,l,t}, magPrint() → 4 world [x,z], slipPrint()? → 4 world [x,z], aspect,
 *         optional: holderDims (DeskObjects.holder().dims), viewH (CSS px, for the top bar) }
 *
 * Cameras → { eye, target, up, fov, shift:[sx,sy] } (fov vertical, radians; shift in NDC, as desk.js).
 * Disks   → model matrix (column-major Float32Array 16, a fresh array each call) taking the flat
 *           disk frame (label +y, shutter edge −z, centred) to the world.
 *
 * s is LINEAR time for loadMatrix / loadCamera (s = elapsed / LOAD_SECONDS, eject plays 1 → 0):
 * all easing is applied inside. slotMatrix's raise is used as-is (pass an eased value).
 * -------------------------------------------------------------------------- */
(function (root) {
  "use strict";

  /* ---------- Constants ---------- */
  const SIFT_SECONDS = 0.2;
  const LOAD_SECONDS = 2.6;
  const EJECT_SECONDS = 2.2;
  const FOV = (30 * Math.PI) / 180;          // desk + watch
  const BROWSE_FOV = (24 * Math.PI) / 180;   // a slightly longer lens for the low three-quarter view
  // raise 1 lifts the disk by 80% of its height: the handwritten tape (centred on the label recess,
  // which sits low on a shutter-up disk) then clears the top of the disk in front from the browse
  // camera; the bottom 20% (0.067) stays between its neighbours.
  const RAISE_FRAC = 0.7;   // 30% stays in the slot; the tape is drawn toward the shutter so it still clears the front disk
  const BROWSE_AZ = -0.45, BROWSE_EL = 0.16;  // browse camera: yaw from the holder front (− = from the left), elevation
  const SEATED_S = 0.86;                     // the disk is fully seated from here to s = 1
  // Load timeline knots (linear s): raised · clear of the stack · out in front · over the keyboard ·
  // aligned with the slot · seated.
  const KNOTS = [0, 0.17, 0.34, 0.54, 0.7, SEATED_S];
  const TIP = [0.17, 0.54];                  // the roll from standing to flat, label up
  const CAM_KNOT = 0.32;                     // the wide "see the drive" pose along the camera path
  const DEF = {
    DISK: { w: 0.32, l: 0.334, t: 0.0085 },
    slot: { x: 0.02, y: 0.16, z: 0.318 },
    screen: { x0: -0.75, x1: 0.21, y0: 0.3, y1: 0.84, z: 0.3 },
    chassis: [[-0.88, 0, -0.46], [0.34, 0.99, 0.33]],
    keyboard: [[-0.72, 0, 0.46], [0.12, 0.06, 0.8]],
    holder: { width: 0.34, depth: 0.26, backHeight: 0.3, frontHeight: 0.11, wall: 0.008, outerWidth: 0.356, outerDepth: 0.276 },
    slip: { x: 0.4, z: 0.14, a: -0.28, w: 0.27, l: 0.36 },   // holder frame (fallback if A.slipPrint is absent)
  };

  /* ---------- Vectors, matrices, quaternions ---------- */
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const scl = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = (a) => Math.hypot(a[0], a[1], a[2]);
  const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const lerp = (a, b, t) => a + (b - a) * t;
  const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const smoother = (t) => { t = clamp(t, 0, 1); return t * t * t * (t * (6 * t - 15) + 10); };
  const pt = (M, p) => [M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]];
  const dir = (M, p) => [M[0] * p[0] + M[4] * p[1] + M[8] * p[2], M[1] * p[0] + M[5] * p[1] + M[9] * p[2], M[2] * p[0] + M[6] * p[1] + M[10] * p[2]];

  // Quaternions [x, y, z, w].
  function qAxis(ax, ang) { const s = Math.sin(ang / 2); return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(ang / 2)]; }
  function qMul(a, b) {
    return [
      a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
      a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
      a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
      a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ];
  }
  function qFromMat(M) {   // rotation part of a rigid 4×4 (column-major)
    const m00 = M[0], m01 = M[4], m02 = M[8], m10 = M[1], m11 = M[5], m12 = M[9], m20 = M[2], m21 = M[6], m22 = M[10];
    const tr = m00 + m11 + m22;
    let q;
    if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s]; }
    else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
    else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s]; }
    else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s]; }
    const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
    return q.map((v) => v / l);
  }
  function qSlerp(a, b, t) {
    let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    if (d < 0) { b = b.map((v) => -v); d = -d; }          // the short way round
    if (d > 0.9995) { const q = a.map((v, i) => v + (b[i] - v) * t); const l = Math.hypot(...q); return q.map((v) => v / l); }
    const th = Math.acos(d), s = Math.sin(th), wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
    return a.map((v, i) => v * wa + b[i] * wb);
  }
  function qMat(q, p) {
    const [x, y, z, w] = q;
    return new Float32Array([
      1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
      2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
      2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0,
      p[0], p[1], p[2], 1,
    ]);
  }

  /* ---------- Piecewise cubic Hermite through keyed points (C1) ---------- */
  function hermite(P, V, T, s) {
    let i = 0;
    while (i < T.length - 2 && s > T[i + 1]) i++;
    const dt = T[i + 1] - T[i], u = clamp((s - T[i]) / dt, 0, 1), u2 = u * u, u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
    const out = [];
    for (let c = 0; c < P[i].length; c++) out.push(h00 * P[i][c] + h10 * dt * V[i][c] + h01 * P[i + 1][c] + h11 * dt * V[i + 1][c]);
    return out;
  }
  // Catmull-Rom style velocity at an interior key (non-uniform knots).
  const crVel = (P, T, i) => P[i].map((_, c) => (P[i + 1][c] - P[i - 1][c]) / (T[i + 1] - T[i - 1]));

  /* ---------- Anchors ---------- */
  function ctx(A) {
    const H = A.holderM(), C = A.macM();
    const D = A.DISK || DEF.DISK, slot = A.slot || DEF.slot, screen = A.screen || DEF.screen;
    const slots = A.slots || [];
    const getSlot = (k) => (typeof slots === "function" ? slots(k) : slots[k]) || { y: 0.0093, z: -0.016 - k * 0.019, tilt: -0.12 };
    const nSlots = typeof slots === "function" ? 12 : Math.max(1, slots.length || 12);
    const dims = Object.assign({}, DEF.holder, A.holderDims || {});
    return { A, H, C, qH: qFromMat(H), qC: qFromMat(C), D, slot, screen, getSlot, nSlots, dims, aspect: A.aspect || 16 / 9 };
  }
  // Slip corners in the world (flat on the desk).
  function slipCorners(X) {
    if (typeof X.A.slipPrint === "function") { const p = X.A.slipPrint(); if (p && p.length === 4) return p.map(([x, z]) => [x, 0.003, z]); }
    const S = DEF.slip, c = Math.cos(S.a), s = Math.sin(S.a);
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => {
      const x = (i * S.w) / 2, z = (j * S.l) / 2;
      return pt(X.H, [S.x + c * x + s * z, 0.003, S.z - s * x + c * z]);
    });
  }
  const chassisBox = (A) => (A.chassisBounds || DEF.chassis);

  /* ---------- Disks ---------- */
  // Standing in slot k (desk.js convention): label toward the viewer (+z of the holder), shutter up,
  // leaning back by −tilt. The slot's (y, z) is the centre of the disk's bottom (rear) edge.
  function slotFrame(X, k) {
    const s = X.getSlot(k), lean = -s.tilt, L = X.D.l;
    const local = [0, s.y + (L / 2) * Math.cos(lean), s.z - (L / 2) * Math.sin(lean)];
    const upL = [0, Math.cos(lean), -Math.sin(lean)];
    return { c: pt(X.H, local), up: norm(dir(X.H, upL)), q: qMul(X.qH, qAxis([1, 0, 0], Math.PI / 2 - lean)), s, lean };
  }
  function slotMatrix(A, k, raise) {
    const X = ctx(A), F = slotFrame(X, k);
    const r = clamp(raise || 0, 0, 1) * RAISE_FRAC * X.D.l;
    return qMat(F.q, add(F.c, scl(F.up, r)));
  }
  // The keyed path for slot k (world): positions, velocities, knots, and the two orientations.
  // With A.mode (a–f) the disk starts from that mode's presented front pose; `variant` (VARIANTS,
  // chosen by loadPlan) sets the waypoints between the case and the drive.
  function loadPath(X, k, variant) {
    const A = X.A, mode = modeKey(A);
    if (A.version || mode) k = 0;
    variant = variant || VARIANTS[0];
    const L = X.D.l, sl = X.slot;
    let W0, qStart, upW, top;
    if (mode) {
      const Fr = diskFrame(X, mode, 0, 1);
      W0 = Fr.c; qStart = Fr.q;
      upW = MODE[mode].kind === "face" ? [0, 1, 0] : norm(dir(X.H, upL(-X.getSlot(0).tilt)));
      top = queueTop(X, mode);
    } else {
      const F = slotFrame(X, k), r0 = A.version ? frontLift(A) : RAISE_FRAC * L;
      W0 = add(F.c, scl(F.up, r0)); qStart = F.q; upW = F.up;
      top = X.dims.backHeight;
      for (let j = 0; j < X.nSlots; j++) { const s = X.getSlot(j); top = Math.max(top, s.y + L * Math.cos(-s.tilt) + 0.002); }
      if (!A.planLoad) {   // the original path (kept bit-for-bit for the legacy anchors)
        const lift0 = Math.max(r0 + 0.05, (top + 0.035 - F.s.y) / Math.cos(F.lean));
        const W1o = add(F.c, scl(F.up, lift0));
        const Hl = (p) => pt(X.H, p), Cl = (p) => pt(X.C, p), yHi = W1o[1] + 0.02;
        const W2o = [...Hl([0.1, 0, 0.2])]; W2o[1] = yHi;
        const P = [W0, W1o, W2o, Cl([sl.x - 0.36, sl.y + 0.16, sl.z + L / 2 + 0.16]), Cl([sl.x, sl.y, sl.z + L / 2 + 0.05]), Cl([sl.x, sl.y, sl.z - L / 2 - 0.012])], T = KNOTS;
        const V = P.map(() => [0, 0, 0]);
        V[1] = scl(F.up, (1.5 * (lift0 - r0)) / (T[1] - T[0])); V[2] = crVel(P, T, 2); V[3] = crVel(P, T, 3);
        V[4] = scl(sub(P[5], P[4]), 0.35 / (T[5] - T[4]));
        return { P, V, T, qStand: qStart, qFlat: X.qC, variant: "legacy" };
      }
    }
    // Lift straight up (the slot, or vertically from a face pose) until the lowest corner clears the
    // highest resting disk / the back wall by 35 mm.
    const M0 = qMat(qStart, W0);
    let minY = Infinity;
    for (const zz of [-L / 2, L / 2]) for (const xx of [-X.D.w / 2, X.D.w / 2]) minY = Math.min(minY, pt(M0, [xx, 0, zz])[1]);
    const lift = Math.max(0.05, (top + 0.035 - minY) / Math.max(0.3, upW[1]));
    const W1 = add(W0, scl(upW, lift));
    // Which side of the computer is the case on (chassis-local x of the case vs the slot)?
    const C = X.C, toC = (p) => { const o = sub(p, [C[12], C[13], C[14]]); return [dot(o, norm(dir(C, [1, 0, 0]))), dot(o, norm(dir(C, [0, 1, 0]))), dot(o, norm(dir(C, [0, 0, 1])))]; };
    const hc = toC([X.H[12], X.H[13], X.H[14]]), side = hc[0] < sl.x ? -1 : 1;
    const macDirH = (() => { const v = sub([C[12], 0, C[14]], [X.H[12], 0, X.H[14]]); return dot(v, norm(dir(X.H, [1, 0, 0]))) >= 0 ? 1 : -1; })();
    const Cl = (p) => pt(C, p), yHi = W1[1] + variant.yHi;
    let W2 = pt(X.H, [macDirH * 0.1, 0, variant.w2f]); W2[1] = yHi;
    // keep W2 in front of the chassis face (never cut its corner on the way to the keyboard)
    { const l2 = toC(W2), zMin = sl.z + L / 2 + 0.08; if (l2[2] < zMin && Math.abs(l2[0] - (chassisBox(A)[0][0] + chassisBox(A)[1][0]) / 2) < (chassisBox(A)[1][0] - chassisBox(A)[0][0]) / 2 + 0.25) { l2[2] = zMin; W2 = Cl(l2); W2[1] = yHi; } }
    const kbB = A.keyboardBounds || DEF.keyboard;
    const W3 = variant.around
      ? Cl([side < 0 ? kbB[0][0] - 0.28 : kbB[1][0] + 0.28, sl.y + variant.w3y, sl.z + L / 2 + 0.06])
      : Cl([sl.x + side * variant.w3x, sl.y + variant.w3y, sl.z + L / 2 + 0.16]);
    const W4 = Cl([sl.x, sl.y, sl.z + L / 2 + 0.05]);
    const W5 = Cl([sl.x, sl.y, sl.z - L / 2 - 0.012]);
    const P = [W0, W1, W2, W3, W4, W5], T = KNOTS;
    const V = P.map(() => [0, 0, 0]);
    V[1] = scl(upW, (1.5 * lift) / (T[1] - T[0]));
    V[2] = crVel(P, T, 2);
    V[3] = crVel(P, T, 3);
    V[4] = scl(sub(W5, W4), 0.35 / (T[5] - T[4]));
    return { P, V, T, qStand: qStart, qFlat: X.qC, variant: variant.name };
  }
  function pathMatrix(X, Pth, s) {
    s = clamp(s, 0, 1);
    const p = s >= SEATED_S ? Pth.P[5] : hermite(Pth.P, Pth.V, Pth.T, s);
    const q = qSlerp(Pth.qStand, Pth.qFlat, smoother((s - TIP[0]) / (TIP[1] - TIP[0])));
    return qMat(q, p);
  }
  const planned = (A) => !!(modeKey(A) || A.planLoad);
  function loadMatrix(A, k, s) {
    const X = ctx(A);
    if (A.version && !modeKey(A) && s <= 0) return stackMatrix(A, 0, 1);
    return pathMatrix(X, loadPath(X, k, planned(A) ? loadPlan(A).variant : null), s);
  }

  /* ---------- Camera framing ---------- */
  // Camera basis for an eye→target view with world up.
  function basis(eye, target) {
    const z = norm(sub(eye, target)), x = norm(cross([0, 1, 0], z)), y = cross(z, x);
    return { x, y, z };
  }
  // Fit: from direction d (unit, target → eye), place the camera so that every point lands inside the
  // NDC box F = {l, r, b, t}; aim at the points' centre and take up the rest with a lens shift.
  function fit(points, d, aspect, fov, F) {
    let target = points.reduce((a, p) => add(a, p), [0, 0, 0]).map((v) => v / points.length);
    const k = Math.tan(fov / 2);
    const extents = (dist, tg) => {
      const eye = add(tg, scl(d, dist)), B = basis(eye, tg);
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const p of points) {
        const v = sub(p, eye), zc = -dot(v, B.z);
        if (zc <= 1e-3) return null;
        const nx = dot(v, B.x) / zc / (k * aspect), ny = dot(v, B.y) / zc / k;
        x0 = Math.min(x0, nx); x1 = Math.max(x1, nx); y0 = Math.min(y0, ny); y1 = Math.max(y1, ny);
      }
      return { eye, B, x0, x1, y0, y1 };
    };
    let dist = 1;
    for (let pass = 0; pass < 3; pass++) {
      let lo = 0.05, hi = 40;
      for (let i = 0; i < 40; i++) {
        const m = (lo + hi) / 2, e = extents(m, target);
        if (e && e.x1 - e.x0 <= F.r - F.l && e.y1 - e.y0 <= F.t - F.b) hi = m; else lo = m;
      }
      dist = hi;
      // Re-aim at the middle of the projected extents so the residual lens shift stays small.
      const e = extents(dist, target), zc = dist;
      const mx = (e.x0 + e.x1) / 2, my = (e.y0 + e.y1) / 2;
      target = add(target, add(scl(e.B.x, mx * k * aspect * zc), scl(e.B.y, my * k * zc)));
    }
    const e = extents(dist, target);
    const shift = [(F.l + F.r) / 2 - (e.x0 + e.x1) / 2, (F.b + F.t) / 2 - (e.y0 + e.y1) / 2];
    return { eye: e.eye, target, up: [0, 1, 0], fov, shift };
  }
  const fromAz = (az, el) => [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
  const yawOf = (q) => { const f = dir(qMat(q, [0, 0, 0]), [0, 0, 1]); return Math.atan2(f[0], f[2]); };
  const topBar = (A) => (A.viewH ? clamp((2 * 60) / A.viewH, 0.06, 0.3) : 0.13);
  const boxCorners = (lo, hi) => { const o = []; for (let i = 0; i < 8; i++) o.push([i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]]); return o; };

  // The wide desk view: the Mac dominant, the holder beside it, the magazine's fore-edge at the edge.
  function deskPose(A) {
    const X = ctx(A), aspect = X.aspect, cb = chassisBox(A), kb = A.keyboardBounds || DEF.keyboard;
    const pts = boxCorners(cb[0], cb[1]).map((p) => pt(X.C, p)).concat(boxCorners(kb[0], kb[1]).map((p) => pt(X.C, p)));
    const hw = X.dims.outerWidth / 2;
    for (const p of [[-hw, 0, 0], [hw, 0, 0], [-hw, X.dims.backHeight + 0.15, -X.dims.outerDepth], [hw, 0.35, 0.02]]) pts.push(pt(X.H, p));
    if (aspect >= 1 && typeof A.magPrint === "function") {
      // The magazine's right-most edge just inside the left of the frame.
      const m = A.magPrint().slice().sort((a, b) => b[0] - a[0]);
      pts.push([(m[0][0] + m[1][0]) / 2, 0.02, (m[0][1] + m[1][1]) / 2]);
    }
    const az = yawOf(X.qC) + 0.1, d = fromAz(az, 0.25);
    const tb = topBar(A);
    return fit(pts, d, aspect, FOV, { l: -0.94, r: 0.94, b: -0.8, t: 0.92 - tb });
  }

  // Browse: low three-quarter from the holder's front-left, looking diagonally back-right along the
  // stack; the stack (with a raised disk) on the left, the slip to its right, the Mac at the edge.
  function browsePose(A) {
    if (modeKey(A)) return diskCamera(A, modeKey(A));
    if (A.version && VERSIONS[A.version]) return versionPose(A);
    const X = ctx(A), aspect = X.aspect, hw = X.dims.outerWidth / 2, L = X.D.l;
    const rTop = (X.getSlot(0).y || 0.01) + L * Math.cos(0.12) + RAISE_FRAC * L + 0.01;
    const pts = [[-hw, 0, 0.005], [hw, 0, 0.005], [-hw, rTop, -0.02], [hw, rTop, -0.02],
      [-hw, 0, -X.dims.outerDepth], [hw, 0, -X.dims.outerDepth], [-hw, X.dims.backHeight + 0.05, -X.dims.outerDepth], [hw, X.dims.backHeight + 0.05, -X.dims.outerDepth]].map((p) => pt(X.H, p));
    // Portrait: the stack alone (desk.js shows the fallback caption); landscape: stack + slip.
    if (aspect >= 1) pts.push(...slipCorners(X));
    const az = yawOf(X.qH) + BROWSE_AZ, d = fromAz(az, BROWSE_EL);
    const tb = topBar(A);
    const F = aspect >= 1 ? { l: -0.9, r: 0.86, b: -0.72, t: 0.9 - tb } : { l: -0.9, r: 0.9, b: -0.5, t: 0.82 - tb };
    return fit(pts, d, aspect, BROWSE_FOV, F);
  }

  // Watch: seated eye level, almost square to the glass, a little of the left side and top showing.
  function watchPose(A) {
    const X = ctx(A), aspect = X.aspect, S = X.screen;
    const g = [[S.x0, S.y0, S.z], [S.x1, S.y0, S.z], [S.x1, S.y1, S.z], [S.x0, S.y1, S.z]].map((p) => pt(X.C, p));
    const az = yawOf(X.qC) - 0.13, d = fromAz(az, 0.075);
    const tb = topBar(A);
    // The glass fills ~60% of the height under the top bar (less on narrow screens), centred a touch
    // high so the keyboard reads soft along the bottom.
    const top = 1 - tb - 0.1;
    const F = { l: -0.7, r: 0.7, b: top - 1.08, t: top };
    // Whichever limit bites first wins: the height on wide screens, the width on narrow ones.
    return fit(g, d, aspect, FOV, F);
  }

  // The wide middle of the load: the disk's path and the drive in one frame.
  function drivePose(A, k) {
    const X = ctx(A), Pth = loadPath(X, k || 0, planned(A) ? loadPlan(A).variant : null), L = X.D.l, sl = X.slot;
    const pts = [Pth.P[1], Pth.P[2], Pth.P[3], Pth.P[4]];
    pts.push(add(Pth.P[1], [0, L / 2 + 0.08, 0]));
    for (const p of [[sl.x - 0.2, sl.y - 0.05, sl.z], [sl.x + 0.2, sl.y - 0.05, sl.z], [sl.x, sl.y + 0.25, sl.z]]) pts.push(pt(X.C, p));
    const az = yawOf(X.qC) - 0.42, d = fromAz(az, 0.26), tb = topBar(A);
    return fit(pts, d, X.aspect, FOV, { l: -0.82, r: 0.82, b: -0.7, t: 0.84 - tb });
  }

  // Camera → vector for interpolation: eye, target, tan(fov/2), shift.
  const camVec = (P) => [...P.eye, ...P.target, Math.tan(P.fov / 2), P.shift[0], P.shift[1]];
  const vecCam = (v) => ({ eye: v.slice(0, 3), target: v.slice(3, 6), up: [0, 1, 0], fov: 2 * Math.atan(v[6]), shift: [v[7], v[8]] });
  // Load camera: the disk close-up → the wide insertion view (the path and the drive in one frame)
  // → a held, slightly closer view of the mouth while the disk flies in → the glass, approached only
  // as the disk seats (s ≥ CAM_HOLD). Eject plays the same curve backwards.
  const CAM_HOLD = 0.68;
  function loadCamera(A, s, k) {
    s = clamp(s, 0, 1);
    if (s <= 0) return browsePose(A);
    if (s >= 1) return watchPose(A);
    const P = [camVec(browsePose(A)), camVec(drivePose(A, k)), camVec(nearPose(A)), camVec(watchPose(A))];
    const T = [0, CAM_KNOT, CAM_HOLD, 1];
    const V = [P[0].map(() => 0), crVel(P, T, 1).map((v) => v * 0.6), crVel(P, T, 2).map((v) => v * 0.5), P[0].map(() => 0)];
    return vecCam(hermite(P, V, T, s));
  }

  /* ---------- Disk discovery A/B/C (docs/discovery-contract.md) ---------- */
  const CYCLE_SECONDS = 0.42;
  const CYCLE_KNOTS = [0, 0.26, 0.74, 1];     // rise out of the slot · arc over the stack · drop in
  const SHIFT = [0.22, 0.78];                 // the other disks advance one slot inside this window
  // The handwritten tape on the label recess (LabelAtlas.draw: centred at v 0.32 of the cell, half
  // height ≤ 0.29 for two lines with jitter; half length ≤ 0.43 of the cell width).
  const LABEL = { x0: -0.1344, x1: 0.1344, y: 0.00365, z0: -0.0401, z1: 0.155 };
  const TAPE = { u0: 0.07, u1: 0.93, v0: 0.03, v1: 0.61 };
  // Per-version browse camera (yaw from the holder's front, − = from the left; elevation), frame
  // (NDC, before the top bar) and the suspended paper (holder frame: bottom-edge centre x/y/z, lean
  // back, turn off square toward the holder).
  const VERSIONS = {
    a: { az: 0.1, el: 0.17, fov: (24 * Math.PI) / 180, frame: { l: -0.88, r: 0.86, b: -0.66, t: 0.9 },
      liftBudget: 0.07, paper: { x: 0.5, y: 0.1, z: 0.18, lean: 0.1, turn: 0.02 } },
    b: { az: -0.42, el: 0.36, fov: (24 * Math.PI) / 180, frame: { l: -0.86, r: 0.86, b: -0.7, t: 0.9 },
      liftFrac: 0.45, paper: { x: 0.4, y: 0.11, z: 0.1, lean: 0.12, turn: -0.15 } },
    c: { az: -0.32, el: 0.14, fov: (22 * Math.PI) / 180, frame: { l: -0.92, r: 0.9, b: -0.7, t: 0.92 },
      liftBudget: 0.07, paper: { x: 0.55, y: 0.15, z: 0.36, lean: 0.08, turn: 0.02 } },   // high and forward: clear of the keyboard
  };
  const ver = (A) => VERSIONS[A.version] || VERSIONS.a;
  const paperDims = (A) => {
    const d = A.paperDims || {}, def = { a: { w: 0.27, l: 0.36 }, b: { w: 0.24, l: 0.3 }, c: { w: 0.4, l: 0.52 } }[A.version] || { w: 0.27, l: 0.36 };
    return { w: d.w || def.w, l: d.l || def.l };
  };
  const adj = (A) => Object.assign({ yaw: 0, pitch: 0, dist: 0, x: 0, y: 0 }, A.camAdjust || {});
  // Camera direction (target → eye) for the version, with the owner's yaw/pitch.
  function camDir(A, X) { const V = ver(A), j = adj(A); return { az: yawOf(X.qH) + V.az + j.yaw, el: clamp(V.el + j.pitch, -0.2, 1.4) }; }

  // The stack at a continuous slot position (0 front … n−1 back), slot values interpolated.
  function slotAt(X, pos) {
    const n = X.nSlots, p = clamp(pos, 0, n - 1), i = Math.min(n - 2, Math.floor(p)), f = n > 1 ? p - i : 0;
    const a = X.getSlot(Math.max(0, i)), b = X.getSlot(Math.min(n - 1, i + 1));
    return { y: lerp(a.y, b.y, f), z: lerp(a.z, b.z, f), tilt: lerp(a.tilt, b.tilt, f) };
  }
  function frameAt(X, pos, extraPitch) {
    const s = slotAt(X, pos), lean = -s.tilt, L = X.D.l;
    const local = [0, s.y + (L / 2) * Math.cos(lean), s.z - (L / 2) * Math.sin(lean)];
    return { c: pt(X.H, local), up: norm(dir(X.H, [0, Math.cos(lean), -Math.sin(lean)])), q: qMul(X.qH, qAxis([1, 0, 0], Math.PI / 2 - lean + (extraPitch || 0))), s, lean };
  }
  // How far the front disk is presented (m, up its slot). A/C: just enough that the whole tape clears
  // the acrylic front wall from this version's camera (+6 mm); B: a partial extraction (45%).
  function frontLift(A) {
    if (typeof A.frontLift === "number") return A.frontLift;
    if (modeKey(A)) return diskLift(A, modeKey(A));
    const X = ctx(A), V = ver(A), L = X.D.l;
    if (V.liftFrac) return V.liftFrac * L;
    const cam = versionPose(A), F0 = frameAt(X, 0), d = X.dims, t = d.wall, xi = d.width / 2;
    const toNdc = (p) => { const B = basis(cam.eye, cam.target), v = sub(p, cam.eye), zc = -dot(v, B.z); return [dot(v, B.x) / zc, dot(v, B.y) / zc]; };
    const e0 = toNdc(pt(X.H, [-xi, d.frontHeight, -t])), e1 = toNdc(pt(X.H, [xi, d.frontHeight, -t]));
    const zT = LABEL.z0 + (LABEL.z1 - LABEL.z0) * TAPE.v1;
    const corners = [TAPE.u0, 0.5, TAPE.u1].map((u) => [LABEL.x0 + (LABEL.x1 - LABEL.x0) * u, LABEL.y, zT]);
    const clear = (lift) => {
      const M = qMat(F0.q, add(F0.c, scl(F0.up, lift)));
      let m = Infinity;
      for (const c of corners) { const q = toNdc(pt(M, c)), f = (q[0] - e0[0]) / (e1[0] - e0[0]); m = Math.min(m, q[1] - lerp(e0[1], e1[1], f)); }
      return m;
    };
    let lo = 0, hi = 0.6 * L;
    if (clear(0) >= 0) return 0.006;
    for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (clear(m) >= 0) hi = m; else lo = m; }
    return Math.min(0.6 * L, hi + 0.006);
  }
  // A disk standing at slot position pos; the front presentation fades out over the first slot.
  function stackMatrix(A, pos, front) {
    if (modeKey(A)) return diskPose(A, modeKey(A), pos, front);
    const X = ctx(A), F = frameAt(X, pos);
    const w = clamp(front == null ? 1 : front, 0, 1) * (1 - smooth(pos));
    const r = w > 0 ? w * frontLift(A) : 0;
    return qMat(F.q, add(F.c, scl(F.up, r)));
  }
  // The other disks' progress through one cycle (0 → 1): forward, the disk ending in slot j sits at
  // pos = j + 1 − cycleShift(t); backward, pos = j − 1 + cycleShift(t).
  const cycleShift = (t) => smoother((clamp(t, 0, 1) - SHIFT[0]) / (SHIFT[1] - SHIFT[0]));
  // The travelling disk, front → back (dir +1) or back → front (dir −1, the same path reversed).
  function cycleMatrix(A, t, dir) {
    if (modeKey(A)) return diskCycle(A, modeKey(A), t, dir);
    t = clamp(t, 0, 1);
    if (dir < 0) t = 1 - t;
    const X = ctx(A), L = X.D.l, n = X.nSlots, lift0 = frontLift(A);
    if (t <= 0) return stackMatrix(A, 0, 1);
    if (t >= 1) return stackMatrix(A, n - 1, 0);
    // Clear height for the bottom edge: every other disk's top (the new front one fully presented),
    // the back wall and the side rims, plus 25 mm.
    let top = X.dims.backHeight;
    for (let j = 0; j < n; j++) { const s = X.getSlot(j); top = Math.max(top, s.y + L * Math.cos(-s.tilt) + (j === 0 ? lift0 : 0)); }
    const need = top + 0.025;
    const F0 = frameAt(X, 0), F1 = frameAt(X, n - 1);
    const d0 = Math.max(lift0 + 0.02, (need - F0.s.y) / Math.cos(F0.lean)), d1 = (need - F1.s.y) / Math.cos(F1.lean);
    const P = [add(F0.c, scl(F0.up, lift0)), add(F0.c, scl(F0.up, d0)), add(F1.c, scl(F1.up, d1)), F1.c], T = CYCLE_KNOTS;
    const V = [[0, 0, 0], scl(F0.up, (0.4 * (d0 - lift0)) / (T[1] - T[0])), scl(F1.up, (-0.4 * d1) / (T[3] - T[2])), [0, 0, 0]];
    // A slight lean into the travel (top trailing), none at either end.
    const tilt = -0.1 * Math.pow(Math.sin(Math.PI * t), 2);
    const q = qMul(F0.q, qAxis([1, 0, 0], tilt));
    return qMat(q, hermite(P, V, T, t));
  }
  // The suspended paper (local: face +y, top of the page −z), facing the camera ~10° off square.
  function paperAirMatrix(A) {
    const X = ctx(A), V = ver(A), pd = paperDims(A), P = V.paper, cd = camDir(A, X);
    const n = fromAz(cd.az + P.turn, P.lean);
    const up0 = [0, 1, 0], pu = norm(sub(up0, scl(n, dot(up0, n)))), right = norm(cross(pu, n));
    const bottom = pt(X.H, [P.x + Math.max(0, pd.w - 0.27) * 0.3, P.y, P.z]);
    const c = add(bottom, scl(pu, pd.l / 2));
    return new Float32Array([right[0], right[1], right[2], 0, n[0], n[1], n[2], 0, -pu[0], -pu[1], -pu[2], 0, c[0], c[1], c[2], 1]);
  }
  // The paper lying on the desk (the SLIP place in the holder's frame), face up.
  function paperRestMatrix(A) {
    const X = ctx(A), S = Object.assign({}, DEF.slip, A.slipPose || {});
    const c = Math.cos(S.a), s = Math.sin(S.a), M = X.H;
    const R = new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, S.x, 0.0005, S.z, 1]);
    const o = new Float32Array(16);
    for (let col = 0; col < 4; col++) for (let r = 0; r < 4; r++) { let v = 0; for (let k = 0; k < 4; k++) v += M[k * 4 + r] * R[col * 4 + k]; o[col * 4 + r] = v; }
    return o;
  }
  const paperCorners = (M, pd) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => pt(M, [(i * pd.w) / 2, 0, (j * pd.l) / 2]));
  // Browse per version: the holder (with the presented front disk) and the suspended paper framed
  // together; then the owner's dist / x / y tweaks.
  function versionPose(A) {
    const X = ctx(A), V = ver(A), aspect = X.aspect, hw = X.dims.outerWidth / 2, L = X.D.l, D = X.dims;
    const budget = V.liftFrac ? V.liftFrac * L : V.liftBudget;
    const top0 = X.getSlot(0).y + L * Math.cos(-X.getSlot(0).tilt) + budget + 0.01;
    const pts = [[-hw, 0, 0.005], [hw, 0, 0.005], [-hw, top0, -0.03], [hw, top0, -0.03],
      [-hw, 0, -D.outerDepth], [hw, 0, -D.outerDepth], [-hw, D.backHeight + 0.06, -D.outerDepth], [hw, D.backHeight + 0.06, -D.outerDepth]].map((p) => pt(X.H, p));
    pts.push(...paperCorners(paperAirMatrix(A), paperDims(A)));
    // Optional (A.showArc): keep the cycling disk's whole arc in view (makes everything ~40% smaller).
    if (A.showArc) { const M = cycleMatrix(Object.assign({}, A, { frontLift: budget }), 0.5, 1); pts.push(pt(M, [-0.16, 0, -L / 2]), pt(M, [0.16, 0, -L / 2])); }
    const cd = camDir(A, X), d = fromAz(cd.az, cd.el), tb = topBar(A), F = V.frame;
    const cam = fit(pts, d, aspect, V.fov, { l: F.l, r: F.r, b: F.b, t: F.t - tb });
    const j = adj(A);
    if (j.dist || j.x || j.y) {
      const B = basis(cam.eye, cam.target), off = add(scl(B.x, j.x), scl(B.y, j.y));
      cam.target = add(cam.target, off);
      cam.eye = add(add(cam.eye, off), scl(B.z, j.dist));
    }
    return cam;
  }


  /* ======================================================================
   * Disk modes A–F (docs/reader-desk-contract.md). The FRONT disk (slot 0) is the selection; the
   * ring cycles as before. Every function is pure: (A, mode, …) → matrix / camera.
   *   a Face-on   the front disk glides up over the lip and forward into a fixed, upright,
   *               square-on reading pose just in front of the case.
   *   b Archive   lifted from the front like a filed record, brought forward and tilted back
   *               (face up) toward a higher camera.
   *   c Film, d Editorial (default, art/03-disk.png), e Type only
   *               the front disk rises up its slot just enough that the whole label clears the
   *               acrylic lip from a camera nearly normal to the disk and slightly above, so the
   *               next disks' shutters show over its top.
   *   f Browse by touch  the front disk as d, and the next NEIGHBOURS rise in a stagger so a tab of
   *               each shows above the one in front (pick a tab to advance it to the front).
   * Units: scene units; angles radians; pos = continuous slot position (0 front … n−1 back).
   * ====================================================================== */
  const MODES = ["a", "b", "c", "d", "e", "f"];
  const MODE = {
    a: { kind: "face", fov: (26 * Math.PI) / 180, el: 0.07, forward: 0.1, lean: 0.0, lipClear: 0.014, flip: 1.5 },
    b: { kind: "face", fov: (26 * Math.PI) / 180, el: 0.5, forward: 0.15, lean: 0.46, lipClear: 0.02, flip: 1.2 },
    c: { kind: "close", fov: (24 * Math.PI) / 180, elExtra: 0.07, flip: 1.5, neighbours: 3, tab: 0.018 },
    d: { kind: "close", fov: (28 * Math.PI) / 180, elExtra: 0.11, flip: 1.5, neighbours: 3, tab: 0.024 },
    e: { kind: "close", fov: (28 * Math.PI) / 180, elExtra: 0.11, flip: 1.5, neighbours: 3, tab: 0.024 },
    f: { kind: "stagger", fov: (28 * Math.PI) / 180, elExtra: 0.2, flip: 1.5, neighbours: 4, tab: 0.03 },
  };
  const modeOf = (m) => MODE[m] ? m : "d";
  // The discovery mode of an anchors object: A.mode, or A.version when it is a mode letter a–f
  // (desk.js passes the discovery letter as A.version; the old paper "versions" are superseded).
  // A.legacyVersions = true keeps the old VERSIONS a/b/c behaviour.
  const modeKey = (A) => (A.mode && MODE[A.mode] ? A.mode : !A.legacyVersions && A.version && MODE[A.version] ? A.version : null);
  const HEADLINE_FRAC = 72 / 1440;          // DiskLabel: the smallest headline is 5% of the label width
  const CONTROLS_PX = 104, TOPBAR_PX = 60;  // CSS px kept clear below (counter, Load) and above (top bar)
  let labelCache = null;
  // The floppy's label rect (disk-local: x0, x1, z0, z1, y), read live from DeskObjects.floppy.
  function labelRect(A, X) {
    if (A.labelRect) return A.labelRect;
    if (!labelCache && root.DeskObjects && root.DeskObjects.floppy) {
      try { const m = root.DeskObjects.floppy({ width: X.D.w, length: X.D.l, thickness: X.D.t }); labelCache = m.label; } catch (_) { labelCache = null; }
    }
    if (labelCache) return labelCache;
    const mm = X.D.w / 90, zF = -X.D.l / 2;
    return { x0: -35 * mm, x1: 35 * mm, z0: zF + 36.5 * mm, z1: zF + 90.5 * mm, y: X.D.t / 2 - 0.0006 };
  }
  // Holder-local helpers: a disk standing with its bottom (shutter-side… here: the edge on the
  // floor) centre at b = [x, y, z] and lean λ (top toward −z for λ > 0).
  const upL = (lam) => [0, Math.cos(lam), -Math.sin(lam)];
  function standing(X, b, lam, extra) {
    const L = X.D.l, c = add(b, scl(upL(lam), L / 2));
    let q = qMul(X.qH, qAxis([1, 0, 0], Math.PI / 2 - lam));
    if (extra) q = qMul(q, qAxis([1, 0, 0], extra));
    return { c: pt(X.H, c), q, b, lam };
  }
  const frameM = (F) => qMat(F.q, F.c);
  // Camera direction (target → eye) for a mode: square to the holder; elevation from the disk.
  function modeDir(X, mode) {
    const M = MODE[mode], s0 = X.getSlot(0), lam0 = -s0.tilt;
    const el = M.kind === "face" ? M.el : lam0 + M.elExtra;
    const az = yawOf(X.qH) + ((X.A.camAdjust && X.A.camAdjust.yaw) || 0);
    return fromAz(az, el + ((X.A.camAdjust && X.A.camAdjust.pitch) || 0));
  }
  // Camera up (screen y) for a direction d (target → eye).
  const camUp = (d) => { const x = norm(cross([0, 1, 0], d)); return cross(d, x); };
  // The lip's top edge (holder local) that hides the most from direction d.
  function lipTop(X, d) {
    const D = X.dims, u = camUp(d);
    const a = pt(X.H, [0, D.frontHeight, 0]), b = pt(X.H, [0, D.frontHeight, -D.wall]);
    return dot(a, u) >= dot(b, u) ? a : b;
  }
  // Close modes: lift (m up the slot) so the label's lower edge clears the lip by `margin` as seen
  // along d (the camera is ~1 unit away; a direction is enough, the margin covers perspective).
  function closeLift(X, mode, pos) {
    const d = modeDir(X, mode), u = camUp(d), LR = labelRect(X.A, X);
    const s = slotAt(X, pos || 0), lam = -s.tilt, F = standing(X, [0, s.y, s.z], lam);
    const lb = pt(frameM(F), [0, LR.y, LR.z1]);                 // the label's edge nearest the floor
    const upW = norm(dir(X.H, upL(lam)));
    const need = (X.A.lipMargin != null ? X.A.lipMargin : 0.007) - dot(sub(lb, lipTop(X, d)), u);
    // and in plain geometry: the label's lower edge at least 12 mm-ish (A.lipClear) above the lip top,
    // so no other view (overview, browse) sees the lip over it either
    const needGeo = X.dims.frontHeight + (X.A.lipClear != null ? X.A.lipClear : 0.012) - lb[1];
    return clamp(Math.max(need / Math.max(0.2, dot(upW, u)), needGeo / Math.max(0.2, upW[1])), 0, 0.6 * X.D.l);
  }
  // Stagger lifts for F: [front, n1, n2, …] so each neighbour's top shows `tab` above the one in front.
  // (cached per holder pose / mode / lip / camera trim: diskPose is called for every disk, every frame)
  const liftCache = new Map();
  function liftKey(X, mode) {
    const H = X.H, j = X.A.camAdjust || {};
    return mode + "|" + H[0].toFixed(5) + "," + H[2].toFixed(5) + "," + H[12].toFixed(4) + "," + H[13].toFixed(4) + "," + H[14].toFixed(4) + "|" + X.dims.frontHeight + "|" + X.nSlots + "|" + (j.yaw || 0) + "," + (j.pitch || 0) + "|" + (X.A.lipMargin ?? "") + (X.A.lipClear ?? "");
  }
  function staggerLifts(X, mode) {
    mode = mode || "f";
    const key = liftKey(X, mode), hit = liftCache.get(key);
    if (hit) return hit;
    const out = staggerLiftsRaw(X, mode);
    if (liftCache.size > 64) liftCache.clear();
    liftCache.set(key, out);
    return out;
  }
  function staggerLiftsRaw(X, mode) {
    const M = MODE[mode], d = modeDir(X, mode), u = camUp(d), L = X.D.l, out = [closeLift(X, mode, 0)];
    const top = (k, lift) => { const s = X.getSlot(k), lam = -s.tilt; return dot(add(pt(X.H, add([0, s.y, s.z], scl(upL(lam), L))), scl(norm(dir(X.H, upL(lam))), lift)), u); };
    const n = Math.min(M.neighbours, X.nSlots - 1);
    for (let k = 1; k <= n; k++) {
      const want = top(k - 1, out[k - 1]) + M.tab, s = X.getSlot(k), lam = -s.tilt, upU = dot(norm(dir(X.H, upL(lam))), u);
      out.push(clamp((want - top(k, 0)) / Math.max(0.2, upU), 0, 0.45 * L));
    }
    return out;
  }
  function staggerAt(X, mode, pos) {
    const S = staggerLifts(X, mode), n = S.length;               // S[n] (and beyond) = 0
    if (pos >= n) return 0;
    const i = Math.floor(pos), f = pos - i, a = S[i] || 0, b = i + 1 < n ? S[i + 1] : 0;
    return lerp(a, b, f);
  }
  // The presented pose of the front disk (holder-local b, lean) for face modes.
  function facePresent(X, mode) {
    const M = MODE[mode], D = X.dims;
    return { b: [0, D.frontHeight + M.lipClear, M.forward], lam: M.lean };
  }
  /**
   * diskPose(A, mode, pos, front) → model matrix of a disk at continuous slot position pos, with the
   * front presentation weight `front` (0…1; desk.js fades it in once a disk settles at the front).
   * F ignores `front` (its stagger is geometry, not a highlight) so a neighbour never rises above a
   * different front label.
   */
  function diskPose(A, mode, pos, front) {
    const X = ctx(A); mode = modeOf(mode);
    return frameM(diskFrame(X, mode, pos, front));
  }
  function diskFrame(X, mode, pos, front) {
    const M = MODE[mode], s = slotAt(X, pos), lam0 = -s.tilt, b0 = [0, s.y, s.z];
    const w = clamp(front == null ? 1 : front, 0, 1) * (1 - smooth(pos));
    if (M.kind !== "face") return standing(X, add(b0, scl(upL(lam0), staggerAt(X, mode, pos))), lam0);
    // face: up the slot until the bottom clears the lip, then forward into the reading pose
    const P = facePresent(X, mode), up1 = (P.b[1] - b0[1]) / Math.cos(lam0);
    const w1 = smooth(w / 0.5), w2 = smoother((w - 0.45) / 0.55);
    const b1 = add(b0, scl(upL(lam0), up1 * w1));
    return standing(X, lerp3(b1, P.b, w2), lerp(lam0, P.lam, w2));
  }
  // The highest point any resting disk reaches in this mode (for clearing the queue).
  function queueTop(X, mode) {
    let top = X.dims.backHeight;
    const L = X.D.l;
    for (let j = 0; j < X.nSlots; j++) {
      const F = diskFrame(X, mode, j, j === 0 ? 1 : 0);
      for (const zz of [-L / 2, L / 2]) for (const xx of [-X.D.w / 2, X.D.w / 2]) top = Math.max(top, pt(frameM(F), [xx, 0, zz])[1]);
    }
    return top;
  }
  /**
   * diskCycle(A, mode, t, dir) → the travelling disk's matrix for one deliberate gesture: forward
   * (dir +1) the front disk clears the lip, rises over the queue (turning its face up and away so
   * only one label ever faces the viewer), and drops into the back slot; dir −1 is the same path
   * reversed (back → front). Use cycleShift(t) for the others (they move while it is overhead).
   */
  function diskCycle(A, mode, t, dirn) {
    const X = ctx(A); mode = modeOf(mode);
    t = clamp(t, 0, 1);
    if (dirn < 0) t = 1 - t;
    const n = X.nSlots, M = MODE[mode];
    if (t <= 0) return frameM(diskFrame(X, mode, 0, 1));
    if (t >= 1) return frameM(diskFrame(X, mode, n - 1, 0));
    const F0 = diskFrame(X, mode, 0, 1), FE = diskFrame(X, mode, n - 1, 0), L = X.D.l, T = CYCLE_KNOTS;
    const need = queueTop(X, mode) + 0.03;
    const s0 = X.getSlot(0), sE = X.getSlot(n - 1);
    // above slot 0 and above the back slot, bottom edge at `need`
    const A1 = standing(X, [0, need, s0.z - (need - s0.y) * Math.tan(-s0.tilt)], -s0.tilt);
    const lamE = -sE.tilt, lamF = Math.min(lamE + M.flip, 1.42), D = X.dims;
    const lineE = (y) => [0, y, sE.z - (y - sE.y) * Math.tan(lamE)];      // the back slot's line (holder local)
    const A2 = standing(X, lineE(need), lamF);                              // flipped, bottom on that line
    // drop into the back slot still face-up (label away from the viewer), standing up on the way
    // down and fully upright just above the back wall: the back slot's line runs against the wall, so
    // there is no room to stand up any lower. (The label shows above the queue only for that last
    // ~16 cm of the drop, foreshortened and behind; see the report.)
    const yUp = D.backHeight + 0.012;
    const dropLean = (yb) => lamE + (lamF - lamE) * smooth((yb - yUp) / 0.16);
    if (t > T[2]) {
      const u = (t - T[2]) / (1 - T[2]), yb = need - (need - sE.y) * u * (2 - u);
      const lam = lerp(dropLean(yb), lamE, smooth((u - 0.86) / 0.14));
      return frameM(standing(X, lineE(yb), lam));
    }
    const P = [F0.c, A1.c, A2.c];
    const up0 = M.kind === "face" ? [0, 1, 0] : norm(dir(X.H, upL(-s0.tilt)));
    const d01 = len(sub(A1.c, F0.c));
    const vDrop = scl(norm(dir(X.H, [0, -1, Math.tan(lamE)])), (2 * (need - sE.y) / Math.cos(lamE)) / (1 - T[2]));
    const V = [[0, 0, 0], scl(up0, (0.5 * d01) / (T[1] - T[0])), vDrop];
    const p = hermite(P, V, T.slice(0, 3), t);
    // orientation: present → standing (by the first knot) while the face turns up and away from the
    // viewer as soon as the disk has cleared its neighbours; face-up across the arc
    const FL0 = A.cycleFlip ? A.cycleFlip[0] : 0.1;
    const fw = t < T[1] ? smooth((t - FL0) / (T[1] - FL0)) : 1;
    const A2s = standing(X, lineE(need), lamE);
    let q = t < T[1] ? qSlerp(F0.q, A1.q, smoother(t / T[1])) : qSlerp(A1.q, A2s.q, smoother((t - T[1]) / (T[2] - T[1])));
    if (fw > 0) q = qMul(q, qAxis([1, 0, 0], -(lamF - lamE) * fw));
    return qMat(q, p);
  }
  // Cached per-mode helpers for desk.js.
  function diskLift(A, mode) { const X = ctx(A); mode = modeOf(mode); const M = MODE[mode]; return M.kind !== "face" ? closeLift(X, mode, 0) : (facePresent(X, mode).b[1] - X.getSlot(0).y); }
  /**
   * diskTabs(A, mode) → for F: [{ k (slot = how many forward cycles bring it to the front),
   *   corners: 4 world points of its exposed tab strip }] (pick by projecting them); [] otherwise.
   */
  function diskTabs(A, mode) {
    const X = ctx(A); mode = modeOf(mode);
    if (MODE[mode].kind !== "stagger") return [];
    const L = X.D.l, w = X.D.w, out = [], n = staggerLifts(X, mode).length;
    for (let k = 1; k < n; k++) {
      const Mk = frameM(diskFrame(X, mode, k, 0));
      // the strip from the top edge down by 1.6 tabs (the visible band plus a forgiving margin)
      const zTop = -L / 2, zLow = -L / 2 + 1.6 * MODE.f.tab, y = X.D.t / 2;
      out.push({ k, corners: [[-w / 2, y, zTop], [w / 2, y, zTop], [w / 2, y, zLow], [-w / 2, y, zLow]].map((p) => pt(Mk, p)) });
    }
    return out;
  }
  /**
   * diskCamera(A, mode) → { eye, target, up, fov, shift, info:{ labelPx:[w,h], headlinePx, ok, viewport:[w,h] } }
   * Frames the presented front disk (plus the next shutters / tabs and the lip line) between the top
   * bar and the controls band; then, if the smallest headline would project under 24 CSS px, moves
   * in on the label itself. A.viewH = CSS px height (default 900); A.aspect = width / height.
   */
  function diskCamera(A, mode) {
    const X = ctx(A); mode = modeOf(mode);
    const M = MODE[mode], d = modeDir(X, mode), aspect = X.aspect, L = X.D.l, w = X.D.w, LR = labelRect(A, X);
    const viewH = A.viewH || 900, viewW = viewH * aspect;
    const F0 = frameM(diskFrame(X, mode, 0, 1));
    const pts = [[-w / 2, 0, -L / 2], [w / 2, 0, -L / 2], [-w / 2, 0, LR.z1], [w / 2, 0, LR.z1]].map((p) => pt(F0, p));
    // the next disks' top edges (their shutters show above the front one)
    // what shows above it: D/C/E the first neighbour's shutter edge (the rest may crop at the top bar);
    // F every staggered tab (they are the picking targets)
    const nShow = M.kind === "face" ? 0 : M.kind === "stagger" ? staggerLifts(X, mode).length - 1 : 1;
    for (let k = 1; k <= Math.min(nShow, X.nSlots - 1); k++) { const Mk = frameM(diskFrame(X, mode, k, 0)); pts.push(pt(Mk, [-w / 2, 0, -L / 2]), pt(Mk, [w / 2, 0, -L / 2])); }
    const tb = clamp((2 * (A.topBarPx != null ? A.topBarPx : TOPBAR_PX)) / viewH, 0.04, 0.3), cb = clamp((2 * (A.controlsPx != null ? A.controlsPx : CONTROLS_PX)) / viewH, 0.06, 0.4);
    const portrait = aspect < 1;
    const Fr = { l: portrait ? -0.97 : -0.9, r: portrait ? 0.97 : 0.9, b: -1 + cb + 0.012, t: 1 - tb - 0.012 };
    let cam = fit(pts, d, aspect, M.fov, Fr);
    const project = (c, p) => { const B = basis(c.eye, c.target), k = Math.tan(c.fov / 2), v = sub(p, c.eye), zc = -dot(v, B.z); return [dot(v, B.x) / zc / (k * aspect), dot(v, B.y) / zc / k]; };
    const measure = (c) => {
      const a = project(c, pt(F0, [LR.x0, LR.y, LR.z0])), b = project(c, pt(F0, [LR.x1, LR.y, LR.z0])), cc = project(c, pt(F0, [LR.x0, LR.y, LR.z1]));
      const px = (p) => [(p[0] / 2) * viewW, (p[1] / 2) * viewH];
      const pa = px(a), pb = px(b), pc = px(cc);
      const wPx = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]), hPx = Math.hypot(pc[0] - pa[0], pc[1] - pa[1]);
      return { labelPx: [wPx, hPx], headlinePx: wPx * (A.headlineFrac || HEADLINE_FRAC) };
    };
    let info = measure(cam);
    const floor = A.headlineMin || 24;
    if (info.headlinePx < floor && A.zoomToLabel !== false) {
      // dolly in until the headline reaches the floor, keeping the label's lower edge just above the
      // controls band and the label centred (the shutters above may crop at the top bar)
      const need = floor / info.headlinePx, t0 = cam.target, e0 = cam.eye;
      let f = 1 / (need * 1.01), c2 = null;
      for (let it = 0; it < 4; it++) {
        c2 = { eye: add(t0, scl(sub(e0, t0), f)), target: t0, up: [0, 1, 0], fov: cam.fov, shift: [0, 0] };
        const m = measure(c2); if (m.headlinePx >= floor) break; f *= m.headlinePx / (floor * 1.01);
      }
      // never wider than the viewport (phones): the label then stays whole and the headline is what fits
      const wMax = ((Fr.r - Fr.l) / 2) * viewW * 0.98, m2 = measure(c2);
      const hMax = ((Fr.t - Fr.b) / 2) * viewH * 0.96, over = Math.max(m2.labelPx[0] / wMax, m2.labelPx[1] / hMax);
      if (over > 1) { f *= over; c2.eye = add(t0, scl(sub(e0, t0), f)); }
      const lb = [project(c2, pt(F0, [LR.x0, LR.y, LR.z1])), project(c2, pt(F0, [LR.x1, LR.y, LR.z1]))], lt = project(c2, pt(F0, [0, LR.y, LR.z0]));
      const yb = Math.min(lb[0][1], lb[1][1]), xc = (lb[0][0] + lb[1][0]) / 2;
      // centre the label in the free band when it fits; otherwise pin its lower edge above the controls
      const band = Fr.t - Fr.b, h = lt[1] - yb;
      c2.shift = [-xc, h < band ? Fr.b + (band - h) * 0.25 - yb : Fr.b - yb];
      cam = c2; info = measure(cam); info.zoomed = +need.toFixed(3);
    }
    info.ok = info.headlinePx >= floor; info.viewport = [Math.round(viewW), viewH];
    cam.info = info;
    const j = adj(A);
    if (j.dist || j.x || j.y) { const B = basis(cam.eye, cam.target), off = add(scl(B.x, j.x), scl(B.y, j.y)); cam.target = add(cam.target, off); cam.eye = add(add(cam.eye, off), scl(B.z, j.dist)); }
    return cam;
  }

  /* ======================================================================
   * Obstacles and swept-volume checks for the load path.
   * An obstacle is an oriented box { c:[x,y,z], ax:[[x],[y],[z]] (unit), h:[hx,hy,hz], name }.
   * A may carry: keyboard: { M (world matrix of the keyboard's local frame), boxes:[{lo,hi,name?}] }
   * (DeskHardware.keyboard(): case bounds + every key's pick box) — else A.keyboardBounds
   * (chassis-local [[lo],[hi]]); obstacles: [{ M, lo, hi, name } | { c, h, a (yaw), name }] (books
   * of the library — a footprint list —, sculptures, lamp, mouse …); magPrint() (the magazine).
   * ====================================================================== */
  function obbM(M, lo, hi, name) {
    const c = pt(M, [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2]);
    const ax = [norm(dir(M, [1, 0, 0])), norm(dir(M, [0, 1, 0])), norm(dir(M, [0, 0, 1]))];
    const sx = len(dir(M, [1, 0, 0])), sy = len(dir(M, [0, 1, 0])), sz = len(dir(M, [0, 0, 1]));
    return { c, ax, h: [((hi[0] - lo[0]) / 2) * sx, ((hi[1] - lo[1]) / 2) * sy, ((hi[2] - lo[2]) / 2) * sz], name };
  }
  function obbYaw(c, h, a, name) { const ca = Math.cos(a || 0), sa = Math.sin(a || 0); return { c, h, ax: [[ca, 0, -sa], [0, 1, 0], [sa, 0, ca]], name }; }
  function obbOf(o) {
    if (o.ax) return o;
    if (o.M) return obbM(o.M, o.lo, o.hi, o.name);
    return obbYaw(o.c, o.h, o.a, o.name);
  }
  // Separation along the best axis (≥ 0: apart by at least that much; < 0: overlapping).
  function obbGap(A1, B1) {
    const axes = [A1.ax[0], A1.ax[1], A1.ax[2], B1.ax[0], B1.ax[1], B1.ax[2]];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { const c = cross(A1.ax[i], B1.ax[j]), l = len(c); if (l > 1e-6) axes.push(scl(c, 1 / l)); }
    const T = sub(B1.c, A1.c);
    let best = -Infinity;
    for (const u of axes) {
      const ra = A1.h[0] * Math.abs(dot(A1.ax[0], u)) + A1.h[1] * Math.abs(dot(A1.ax[1], u)) + A1.h[2] * Math.abs(dot(A1.ax[2], u));
      const rb = B1.h[0] * Math.abs(dot(B1.ax[0], u)) + B1.h[1] * Math.abs(dot(B1.ax[1], u)) + B1.h[2] * Math.abs(dot(B1.ax[2], u));
      best = Math.max(best, Math.abs(dot(T, u)) - ra - rb);
    }
    return best;
  }
  const diskOBB = (X, M, pad) => obbM(M, [-X.D.w / 2 - pad, -X.D.t / 2 - 0.0006 - pad, -X.D.l / 2 - pad], [X.D.w / 2 + pad, X.D.t / 2 + 0.0006 + pad, X.D.l / 2 + pad], "disk");
  /** Every obstacle for the load of the front disk (world OBBs), grouped; see sweep(). */
  function loadObstacles(A) {
    const X = ctx(A), D = X.dims, H = X.H, C = X.C, t = D.wall, xi = D.width / 2, xo = xi + t, Do = D.outerDepth;
    const mode = modeKey(A);
    const holder = [
      obbM(H, [-xi, 0, -t], [xi, D.frontHeight, 0], "holder lip"),
      obbM(H, [-xi, 0, -Do], [xi, D.backHeight, -Do + t], "holder back"),
      obbM(H, [-xi, 0, -Do], [xi, t, 0], "holder floor"),
      obbM(H, [-xo, 0, -Do], [-xi, D.backHeight, 0], "holder side L"),
      obbM(H, [xi, 0, -Do], [xo, D.backHeight, 0], "holder side R"),
    ];
    const disks = [];
    for (let j = 1; j < X.nSlots; j++) disks.push(Object.assign(diskOBB(X, mode ? diskPose(A, mode, j, 0) : slotMatrix(A, j, 0), 0), { name: "disk " + j }));
    const kb = [];
    if (A.keyboard && A.keyboard.M) for (const b of A.keyboard.boxes || []) kb.push(obbM(A.keyboard.M, b.lo, b.hi, b.name || "keyboard"));
    else { const k = A.keyboardBounds || DEF.keyboard; kb.push(obbM(C, k[0], k[1], "keyboard")); }
    const cbx = chassisBox(A), chassis = obbM(C, cbx[0], cbx[1], "chassis");
    const other = (A.obstacles || []).map(obbOf);
    if (typeof A.magPrint === "function" && A.magObstacle !== false) {
      const m = A.magPrint(), cx = m.reduce((s, p) => s + p[0], 0) / 4, cz = m.reduce((s, p) => s + p[1], 0) / 4;
      const ex = sub([m[1][0], 0, m[1][1]], [m[0][0], 0, m[0][1]]), ez = sub([m[3][0], 0, m[3][1]], [m[0][0], 0, m[0][1]]);
      other.push({ c: [cx, 0.02, cz], ax: [norm(ex), [0, 1, 0], norm(ez)], h: [len(ex) / 2, 0.02, len(ez) / 2], name: "magazine" });
    }
    return { holder, disks, kb, chassis, other };
  }
  // Is the disk (matrix M) inside the drive opening, flat and aligned (allowed to enter the chassis)?
  function inMouth(X, M) {
    const C = X.C, sl = X.slot, ly = norm(dir(M, [0, 1, 0])), lz = norm(dir(M, [0, 0, 1]));
    if (dot(ly, norm(dir(C, [0, 1, 0]))) < 0.9999 || dot(lz, norm(dir(C, [0, 0, 1]))) < 0.9999) return false;
    const c = [M[12], M[13], M[14]], o = sub(c, [C[12], C[13], C[14]]);
    const lc = [dot(o, norm(dir(C, [1, 0, 0]))), dot(o, norm(dir(C, [0, 1, 0]))), dot(o, norm(dir(C, [0, 0, 1])))];
    return Math.abs(lc[0] - sl.x) <= ((sl.w || 0.345) - X.D.w) / 2 + 1e-6 && Math.abs(lc[1] - sl.y) <= ((sl.h || 0.022) - X.D.t) / 2 + 1e-6;
  }
  /**
   * sweep(A, opts?) → { ok, hits:[{name, s, dir}], clear:{name → min gap}, samples, variant }
   * Samples the load path forward (s 0 → 1) and in reverse (the eject, s 1 → 0, offset samples),
   * tests the disk's oriented box (all 8 corners, any rotation) against every obstacle.
   * opts: { samples = 360, variant (a plan variant; default the plan's choice) }
   */
  function sweep(A, opts) {
    const o = Object.assign({ samples: 360 }, opts || {});
    const X = ctx(A), O = loadObstacles(A);
    const variant = o.variant || (o.noPlan ? VARIANTS[0] : loadPlan(A).variant);
    const Pth = loadPath(X, 0, variant);
    const hits = [], clear = {};
    const note = (name, g, s, d) => { clear[name] = Math.min(clear[name] == null ? Infinity : clear[name], g); if (g < 0 && hits.length < 40 && !hits.some((h) => h.name === name && h.dir === d)) hits.push({ name, s: +s.toFixed(4), dir: d }); };
    const kbAll = O.kb.length > 1 ? (() => { const kb = A.keyboard; return kb.bounds ? obbM(kb.M, kb.bounds[0], kb.bounds[1], "keyboard") : null; })() : null;
    for (const d of [1, -1]) {
      for (let i = 0; i <= o.samples; i++) {
        const s = d > 0 ? i / o.samples : 1 - (i + 0.5) / o.samples;
        if (s < 0) continue;
        const M = pathMatrix(X, Pth, s), still = s < KNOTS[1];
        const Dk = diskOBB(X, M, 0.0005), Dp = diskOBB(X, M, 0.003);
        for (const b of O.holder) note(b.name, obbGap(Dk, b), s, d);
        for (const b of O.disks) note("disks in the case", obbGap(Dk, b), s, d);
        if (!kbAll || obbGap(Dp, kbAll) < 0.01) for (const b of O.kb) note(b.name.startsWith("key") ? "keycaps" : b.name, obbGap(Dp, b), s, d);
        else note("keycaps", obbGap(Dp, kbAll), s, d);
        for (const b of O.other) note(b.name || "object", obbGap(Dp, b), s, d);
        const gc = obbGap(Dp, O.chassis);
        if (gc < 0 && inMouth(X, M)) note("chassis (outside the mouth)", 0.0, s, d); else note("chassis (outside the mouth)", gc, s, d);
        if (still) { /* inside the case at the start: the holder walls are tested with no padding */ }
      }
    }
    return { ok: hits.length === 0, hits, clear, samples: o.samples, variant: variant.name };
  }
  // Load path variants, tried in order until one sweeps clean (loadPlan).
  const VARIANTS = [
    { name: "over-keyboard", yHi: 0.02, w3y: 0.16, w3x: 0.36, w2f: 0.2 },
    { name: "high", yHi: 0.12, w3y: 0.3, w3x: 0.36, w2f: 0.3 },
    { name: "around-keyboard", yHi: 0.05, w3y: 0.12, around: true, w2f: 0.35 },
    { name: "very-high", yHi: 0.3, w3y: 0.5, w3x: 0.2, w2f: 0.4 },
  ];
  let planCache = { key: null, plan: null };
  function planKey(A) {
    const X = ctx(A), H = X.H, C = X.C;
    let k = (A.mode || A.version || "") + "|" + [H[0], H[2], H[12], H[14], C[0], C[2], C[12], C[14], X.dims.frontHeight, X.nSlots].map((v) => v.toFixed(4)).join(",");
    for (const ob of A.obstacles || []) { const c = ob.c || (ob.M ? [ob.M[12], ob.M[13], ob.M[14]] : [0, 0, 0]); k += ";" + c.map((v) => v.toFixed(3)).join(",") + (ob.a != null ? "," + ob.a.toFixed(3) : ""); }
    if (A.keyboard && A.keyboard.M) k += "|kb" + [A.keyboard.M[12], A.keyboard.M[14], A.keyboard.M[0]].map((v) => v.toFixed(4)).join(",");
    return k;
  }
  /**
   * loadPlan(A) → { ok, variant, name, report } — the first path variant whose swept volume is clear
   * (cached per layout). ok false = no variant is safe for this arrangement: desk.js should refuse
   * the drop that produced it (or keep the previous arrangement) — report lists what is hit.
   */
  function loadPlan(A) {
    const key = planKey(A);
    if (planCache.key === key) return planCache.plan;
    let plan = null, first = null;
    for (const v of VARIANTS) {
      const r = sweep(A, { variant: v, samples: 200 });
      if (!first) first = r;
      if (r.ok) { plan = { ok: true, variant: v, name: v.name, report: r }; break; }
    }
    if (!plan) plan = { ok: false, variant: VARIANTS[0], name: VARIANTS[0].name, report: first };
    planCache = { key, plan };
    return plan;
  }

  /* ======================================================================
   * Power: the phosphor line. powerLine(s, dirn) → { indicator, dot, line, settle, glow, scalar }
   *   load (dirn ≥ 0, s = load s, linear 0 → 1): the indicator warms (s 0 … 0.1), a dot lights the
   *   centre of the dark glass (0.12 …), it draws out into a soft horizontal line (0.15 … 0.45) that
   *   idles while the disk travels, and the picture opens from the line (settle 0 → 1) as the disk
   *   seats and the camera arrives (s 0.84 … 1).
   *   eject (dirn < 0, s = load s running 1 → 0; u = 1 − s): the picture collapses to the line
   *   (u 0 … 0.1), the line shrinks to a point (0.08 … 0.2), the point fades (0.18 … 0.34), the
   *   indicator goes out (0.3 … 0.45).
   * line: horizontal half-extent 0…1 of the glass; settle: vertical opening 0 (a ~1.5 px line) … 1;
   * dot / glow: brightness of the phosphor point / line (0…1); scalar: a one-number fallback for the
   * current uPower shader (0.25·line, then 0.25 + 0.75·settle).
   * powerWake(u) / powerSleep(u): the same shapes for an idle power toggle (u = t / WAKE_SECONDS).
   * ====================================================================== */
  const WAKE_SECONDS = 1.3, SLEEP_SECONDS = 0.8;
  function pl(indicator, dotv, line, settle) {
    const glow = clamp(Math.max(dotv, line) * (1 - 0.6 * settle), 0, 1);
    return { indicator, dot: dotv, line, settle, glow, scalar: settle > 0 ? 0.25 + 0.75 * settle : 0.25 * line };
  }
  function powerLine(s, dirn) {
    s = clamp(s, 0, 1);
    if (dirn < 0) {
      const u = 1 - s;
      const settle = 1 - smooth(u / 0.1), line = 1 - smooth((u - 0.08) / 0.12), dotv = 1 - smooth((u - 0.18) / 0.16);
      return pl(1 - smooth((u - 0.3) / 0.15), Math.max(dotv, line), line, settle);
    }
    return pl(smooth(s / 0.1), smooth((s - 0.1) / 0.05), smoother((s - 0.15) / 0.3), smoother((s - 0.84) / 0.16));
  }
  const powerWake = (u) => pl(smooth(u / 0.15), smooth((u - 0.15) / 0.08), smoother((u - 0.2) / 0.35), smoother((u - 0.6) / 0.4));
  const powerSleep = (u) => powerLine(1 - 0.45 * clamp(u, 0, 1), -1);

  /* ======================================================================
   * Default camera poses (functions of A): overview, playback, insertion, ejection.
   * ====================================================================== */
  // Desk overview: every object in one calm three-quarter view from the front.
  function deskOverview(A) {
    const X = ctx(A), aspect = X.aspect, cb = chassisBox(A), pts = boxCorners(cb[0], cb[1]).map((p) => pt(X.C, p));
    const O = loadObstacles(A);
    for (const b of [...O.kb.slice(0, 1), ...O.other, ...O.holder.slice(0, 2)]) for (let i = 0; i < 8; i++) pts.push(add(b.c, add(scl(b.ax[0], (i & 1 ? 1 : -1) * b.h[0]), add(scl(b.ax[1], (i & 2 ? 1 : -1) * b.h[1]), scl(b.ax[2], (i & 4 ? 1 : -1) * b.h[2])))));
    const az = yawOf(X.qC) + 0.04, d = fromAz(az, 0.52), tb = topBar(A);
    return fit(pts, d, aspect, FOV, { l: -0.92, r: 0.92, b: -0.84, t: 0.9 - tb });
  }
  const playbackPose = (A) => watchPose(A);
  const insertionPose = (A) => drivePose(A, 0);
  // Close on the drive: the slot mouth, the keyboard's back edge and the lower glass (the hold before
  // the camera approaches as the disk seats; the eject's first pull-back).
  function nearPose(A) {
    const X = ctx(A), sl = X.slot, S = X.screen, L = X.D.l;
    const pts = [[sl.x - 0.24, sl.y - 0.06, sl.z], [sl.x + 0.24, sl.y - 0.06, sl.z], [sl.x, sl.y, sl.z + L / 2 + 0.06], [S.x0, S.y0 + 0.12, S.z], [S.x1, S.y0 + 0.12, S.z]].map((p) => pt(X.C, p));
    const az = yawOf(X.qC) - 0.3, d = fromAz(az, 0.2), tb = topBar(A);
    return fit(pts, d, X.aspect, FOV, { l: -0.8, r: 0.8, b: -0.72, t: 0.82 - tb });
  }
  const ejectionPose = (A) => nearPose(A);

  // The same blend desk.js uses (FOV in tangent space), exported for convenience.
  function mixPose(Pa, Pb, t, arc) {
    const e = lerp3(Pa.eye, Pb.eye, t);
    if (arc) e[1] += arc * Math.sin(Math.PI * t);
    const fov = 2 * Math.atan(lerp(Math.tan(Pa.fov / 2), Math.tan(Pb.fov / 2), t));
    return { eye: e, target: lerp3(Pa.target, Pb.target, t), up: norm(lerp3(Pa.up, Pb.up, t)), fov, shift: [lerp(Pa.shift[0], Pb.shift[0], t), lerp(Pa.shift[1], Pb.shift[1], t)] };
  }

  root.DeskMotion = {
    SIFT_SECONDS, LOAD_SECONDS, EJECT_SECONDS, SEATED_S, RAISE_FRAC, FOV, BROWSE_FOV,
    deskPose, browsePose, watchPose, loadCamera, mixPose,
    slotMatrix, loadMatrix,
    siftEase: smooth,
    CYCLE_SECONDS, stackMatrix, cycleMatrix, cycleShift, frontLift, paperAirMatrix, paperRestMatrix, VERSIONS,
    // modes A–F
    MODES, MODE, diskPose, diskCycle, diskCamera, diskTabs, diskLift, labelRect: (A) => labelRect(A, ctx(A)),
    // load path safety
    loadPlan, sweep, loadObstacles, VARIANTS, obb: obbOf, obbGap,
    // power
    powerLine, powerWake, powerSleep, WAKE_SECONDS, SLEEP_SECONDS,
    // default cameras
    deskOverview, playbackPose, insertionPose, ejectionPose, nearPose, drivePose, CAM_HOLD,
    _internal: { loadPath: (A, k, v) => loadPath(ctx(A), k, v), pathMatrix: (A, P, s) => pathMatrix(ctx(A), P, s), drivePose, slipCorners: (A) => slipCorners(ctx(A)), fit, queueTop: (A, m) => queueTop(ctx(A), modeOf(m)), staggerLifts: (A, m) => staggerLifts(ctx(A), modeOf(m || "f")), closeLift: (A, m) => closeLift(ctx(A), modeOf(m), 0) },
  };
})(typeof window !== "undefined" ? window : globalThis);
