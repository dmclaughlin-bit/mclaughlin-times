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
  function loadPath(X, k) {
    // Discovery versions: the selected disk is always the front one, presented by frontLift.
    if (X.A.version) k = 0;
    const F = slotFrame(X, k), L = X.D.l, sl = X.slot;
    const r0 = X.A.version ? frontLift(X.A) : RAISE_FRAC * L;
    const W0 = add(F.c, scl(F.up, r0));
    // Lift straight up the slot until the bottom edge clears every disk's top (and the back wall).
    let top = X.dims.backHeight;
    for (let j = 0; j < X.nSlots; j++) { const s = X.getSlot(j); top = Math.max(top, s.y + L * Math.cos(-s.tilt) + 0.002); }
    const lift = Math.max(r0 + 0.05, (top + 0.035 - F.s.y) / Math.cos(F.lean));
    const W1 = add(F.c, scl(F.up, lift));
    const Hl = (p) => pt(X.H, p), Cl = (p) => pt(X.C, p);
    // Out in front of the holder, still high, then over the keyboard's left end, then square to the slot.
    const yHi = W1[1] + 0.02;
    const W2 = [...Hl([0.1, 0, 0.2])]; W2[1] = yHi;
    const W3 = Cl([sl.x - 0.36, sl.y + 0.16, sl.z + L / 2 + 0.16]);
    const W4 = Cl([sl.x, sl.y, sl.z + L / 2 + 0.05]);
    const W5 = Cl([sl.x, sl.y, sl.z - L / 2 - 0.012]);
    const P = [W0, W1, W2, W3, W4, W5], T = KNOTS;
    const V = P.map(() => [0, 0, 0]);
    V[1] = scl(F.up, (1.5 * (lift - r0)) / (T[1] - T[0]));       // ease-in lift, straight up the slot
    V[2] = crVel(P, T, 2);
    V[3] = crVel(P, T, 3);
    V[4] = scl(sub(W5, W4), (0.35 * 1) / (T[5] - T[4]));                       // already sliding in, shutter first
    return { P, V, T, qStand: F.q, qFlat: X.qC };
  }
  function loadMatrix(A, k, s) {
    const X = ctx(A), Pth = loadPath(X, k);
    if (A.version && s <= 0) return stackMatrix(A, 0, 1);
    s = clamp(s, 0, 1);
    const p = s >= SEATED_S ? Pth.P[5] : hermite(Pth.P, Pth.V, Pth.T, s);
    const q = qSlerp(Pth.qStand, Pth.qFlat, smoother((s - TIP[0]) / (TIP[1] - TIP[0])));
    return qMat(q, p);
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
    const X = ctx(A), Pth = loadPath(X, k || 0), L = X.D.l, sl = X.slot;
    const pts = [Pth.P[1], Pth.P[2], Pth.P[3], Pth.P[4]];
    pts.push(add(Pth.P[1], [0, L / 2 + 0.08, 0]));
    for (const p of [[sl.x - 0.2, sl.y - 0.05, sl.z], [sl.x + 0.2, sl.y - 0.05, sl.z], [sl.x, sl.y + 0.25, sl.z]]) pts.push(pt(X.C, p));
    const az = yawOf(X.qC) - 0.42, d = fromAz(az, 0.26), tb = topBar(A);
    return fit(pts, d, X.aspect, FOV, { l: -0.82, r: 0.82, b: -0.7, t: 0.84 - tb });
  }

  // Camera → vector for interpolation: eye, target, tan(fov/2), shift.
  const camVec = (P) => [...P.eye, ...P.target, Math.tan(P.fov / 2), P.shift[0], P.shift[1]];
  const vecCam = (v) => ({ eye: v.slice(0, 3), target: v.slice(3, 6), up: [0, 1, 0], fov: 2 * Math.atan(v[6]), shift: [v[7], v[8]] });
  function loadCamera(A, s, k) {
    s = clamp(s, 0, 1);
    if (s <= 0) return browsePose(A);
    if (s >= 1) return watchPose(A);
    const P = [camVec(browsePose(A)), camVec(drivePose(A, k)), camVec(watchPose(A))];
    const T = [0, CAM_KNOT, 1];
    const V = [P[0].map(() => 0), crVel(P, T, 1).map((v) => v * 0.8), P[0].map(() => 0)];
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
    _internal: { loadPath: (A, k) => loadPath(ctx(A), k), drivePose, slipCorners: (A) => slipCorners(ctx(A)), fit },
  };
})(typeof window !== "undefined" ? window : globalThis);
