// node test-motion.js — verifies desk-motion.js against the contract.
const fs = require("fs"), vm = require("vm"), path = require("path");
const APP = require("path").join(__dirname, "..");
const win = {};
const sb = { window: win, globalThis: win, Math, Float32Array, console };
vm.createContext(sb);
vm.runInContext(fs.readFileSync(path.join(APP, "desk-objects.js"), "utf8"), sb);
vm.runInContext(fs.readFileSync(path.join(APP, "desk-motion.js"), "utf8"), sb);
const DM = win.DeskMotion, DO = win.DeskObjects;
const holderMesh = DO.holder();

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scl = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const pose = (t, yaw, pitch) => { const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch); return new Float32Array([cy, 0, -sy, 0, sy * sp, cp, cy * sp, 0, sy * cp, -sp, cy * cp, 0, t[0], t[1], t[2], 1]); };
const P = (M, p) => [M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]];
const Dr = (M, p) => [M[0] * p[0] + M[4] * p[1] + M[8] * p[2], M[1] * p[0] + M[5] * p[1] + M[9] * p[2], M[2] * p[0] + M[6] * p[1] + M[10] * p[2]];
const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };

function footprint(o, lo, hi) { const c = Math.cos(o.a), s = Math.sin(o.a); return [[lo[0], lo[1]], [hi[0], lo[1]], [hi[0], hi[1]], [lo[0], hi[1]]].map(([x, z]) => [o.x + c * x + s * z, o.z - s * x + c * z]); }
function makeA(aspect, layout = {}) {
  const HOLDER = Object.assign({ x: -1.6, z: 0.36, a: 0.2 }, layout.holder), MAC = Object.assign({ x: 0, z: 0, a: 0 }, layout.mac);
  const MAG = Object.assign({ x: -2.75, z: 0.6, a: 0.06, w: 0.62, l: 0.805, t: 0.016 }, layout.mag);
  const SLIP = { x: 0.40, z: 0.14, a: -0.28, w: 0.27, l: 0.36 };
  const holderM = () => pose([HOLDER.x, 0, HOLDER.z], HOLDER.a, 0), macM = () => pose([MAC.x, 0, MAC.z], MAC.a, 0);
  const slipM = () => mul(holderM(), pose([SLIP.x, 0, SLIP.z], SLIP.a, 0));
  return {
    holderM, macM, slots: holderMesh.slots, slot: { x: 0.02, y: 0.16, z: 0.318 }, screen: { x0: -0.75, x1: 0.21, y0: 0.30, y1: 0.84, z: 0.300 },
    DISK: { w: 0.32, l: 0.334, t: 0.0085 }, MAG,
    magPrint: () => footprint(MAG, [-1.5 * MAG.w, -MAG.l / 2], [MAG.w / 2, MAG.l / 2]),
    slipPrint: () => { const c = P(slipM(), [0, 0, 0]); return footprint({ x: c[0], z: c[2], a: HOLDER.a + SLIP.a }, [-SLIP.w / 2, -SLIP.l / 2], [SLIP.w / 2, SLIP.l / 2]); },
    aspect, viewH: 900, holderDims: holderMesh.dims, _H: holderM, _C: macM, _MAC: MAC,
  };
}

/* ---- convex polyhedra + SAT ---- */
function obbFromMatrix(M, half) {
  const c = P(M, [0, 0, 0]), ax = [Dr(M, [1, 0, 0]), Dr(M, [0, 1, 0]), Dr(M, [0, 0, 1])].map(norm);
  const verts = []; for (let i = 0; i < 8; i++) verts.push(add(c, add(scl(ax[0], (i & 1 ? 1 : -1) * half[0]), add(scl(ax[1], (i & 2 ? 1 : -1) * half[1]), scl(ax[2], (i & 4 ? 1 : -1) * half[2])))));
  return { verts, normals: ax, edges: ax };
}
function boxIn(M, lo, hi) { // axis-aligned box in frame M
  const c = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2], h = [(hi[0] - lo[0]) / 2, (hi[1] - lo[1]) / 2, (hi[2] - lo[2]) / 2];
  return obbFromMatrix(mul(M, new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, c[0], c[1], c[2], 1])), h);
}
function prism(M, poly2 /* [y,z] in a side plane */, x0, x1) { // trapezoid side wall, extruded along x
  const verts = []; for (const [y, z] of poly2) { verts.push(P(M, [x0, y, z])); verts.push(P(M, [x1, y, z])); }
  const ex = Dr(M, [1, 0, 0]), normals = [ex], edges = [ex];
  for (let i = 0; i < poly2.length; i++) { const a = poly2[i], b = poly2[(i + 1) % poly2.length]; const e = norm(Dr(M, [0, b[0] - a[0], b[1] - a[1]])); edges.push(e); normals.push(norm(cross(e, ex))); }
  return { verts, normals, edges };
}
function overlap(A, B, eps = 1e-5) {
  const axes = [...A.normals, ...B.normals];
  for (const a of A.edges) for (const b of B.edges) { const c = cross(a, b); if (Math.hypot(...c) > 1e-6) axes.push(norm(c)); }
  for (const ax of axes) {
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const v of A.verts) { const d = dot(v, ax); a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
    for (const v of B.verts) { const d = dot(v, ax); b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
    if (a1 < b0 + eps || b1 < a0 + eps) return false;
  }
  return true;
}
function poly2Overlap(A, B) {
  for (const poly of [A, B]) for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], n = [-(b[1] - a[1]), b[0] - a[0]];
    const pr = (pp) => pp.map((p) => p[0] * n[0] + p[1] * n[1]);
    const pa = pr(A), pb = pr(B);
    if (Math.max(...pa) < Math.min(...pb) || Math.max(...pb) < Math.min(...pa)) return false;
  }
  return true;
}
function hull2(pts) { pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); const lo = [], up = []; for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); } for (const p of pts.reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); } return lo.slice(0, -1).concat(up.slice(0, -1)); }

function obstacles(A) {
  const H = A._H(), C = A._C(), d = holderMesh.dims, t = d.wall, xi = d.width / 2, xo = xi + t, Do = d.outerDepth, Hb = d.backHeight, Hf = d.frontHeight;
  const o = {};
  o.wallL = prism(H, [[0, 0], [Hf, 0], [Hb, -Do], [0, -Do]], -xo, -xi);
  o.wallR = prism(H, [[0, 0], [Hf, 0], [Hb, -Do], [0, -Do]], xi, xo);
  o.lip = boxIn(H, [-xi, 0, -t], [xi, Hf, 0]);
  o.back = boxIn(H, [-xi, 0, -Do], [xi, Hb, -Do + t]);
  o.floor = boxIn(H, [-xi, 0, -Do], [xi, t, 0]);
  o.chassis = boxIn(C, [-0.88, 0, -0.46], [0.34, 0.99, 0.33]);
  o.keyboard = boxIn(C, [-0.72, 0, 0.46], [0.12, 0.06, 0.8]);
  return o;
}
const HALF = [0.16, 0.00425, 0.167];
let fails = 0; const ok = (c, msg) => { if (!c) { fails++; console.log("FAIL", msg); } };

/* ---- camera projection ---- */
function project(cam, aspect, p) {
  const z = norm(sub(cam.eye, cam.target)), x = norm(cross(cam.up, z)), y = cross(z, x), v = sub(p, cam.eye), zc = -dot(v, z), k = Math.tan(cam.fov / 2);
  return [dot(v, x) / zc / (k * aspect) + cam.shift[0], dot(v, y) / zc / k + cam.shift[1], zc];
}
const inFrame = (q, m = 0) => q[2] > 0 && Math.abs(q[0]) <= 1 - m && Math.abs(q[1]) <= 1 - m;
function eyeOK(A, e) {
  const C = A._C(), H = A._H();
  const toL = (M, p) => { const d = sub(p, [M[12], M[13], M[14]]); return [dot(d, [M[0], M[1], M[2]]), dot(d, [M[4], M[5], M[6]]), dot(d, [M[8], M[9], M[10]])]; };
  const inB = (p, lo, hi, m) => p.every((v, i) => v > lo[i] - m && v < hi[i] + m);
  const lc = toL(C, e), lh = toL(H, e);
  if (e[1] < 0.04) return "below desk";
  if (inB(lc, [-0.88, 0, -0.46], [0.34, 0.99, 0.33], 0.05)) return "in chassis";
  if (inB(lc, [-0.72, 0, 0.46], [0.12, 0.06, 0.8], 0.05)) return "in keyboard";
  if (inB(lh, [-0.2, 0, -0.3], [0.2, 0.5, 0.05], 0.03)) return "in holder";
  if (e[1] < 0.7 && poly2Overlap(A.magPrint(), [[e[0] - 0.03, e[2] - 0.03], [e[0] + 0.03, e[2] - 0.03], [e[0] + 0.03, e[2] + 0.03], [e[0] - 0.03, e[2] + 0.03]])) return "in magazine envelope";
  return null;
}

const N = 500;
const A0 = makeA(16 / 10);
const OB = obstacles(A0), nS = holderMesh.slots.length;
// Sanity: slotMatrix(0) equals desk.js's old standingPose for the same slot.
{
  const s = holderMesh.slots[3], lean = -s.tilt, pitch = Math.PI / 2 - lean, R = pose([0, 0, 0], 0.2, pitch);
  const back = Dr(R, [0, 0, 0.334 / 2]), c = sub(P(A0._H(), [0, s.y, s.z]), back), Mold = pose(c, 0.2, pitch);
  const Mnew = DM.slotMatrix(A0, 3, 0); let e = 0; for (let i = 0; i < 16; i++) e = Math.max(e, Math.abs(Mold[i] - Mnew[i]));
  console.log("slotMatrix vs desk.js standingPose max |Δ| =", e.toExponential(2)); ok(e < 1e-5, "slot pose mismatch");
}
// Sift: raised disk stays between neighbours, clear of walls; tape (lower 45%) above neighbour tops?
{
  let worst = 0;
  for (let k = 0; k < nS; k++) for (let r = 0; r <= 1.0001; r += 0.05) {
    const D = obbFromMatrix(DM.slotMatrix(A0, k, r), HALF);
    for (const [n, o] of Object.entries(OB)) if (overlap(D, o)) { ok(false, `sift k${k} r${r.toFixed(2)} hits ${n}`); break; }
    for (let j = 0; j < nS; j++) if (j !== k && overlap(D, obbFromMatrix(DM.slotMatrix(A0, j, 0), HALF))) { ok(false, `sift k${k} hits disk ${j}`); break; }
  }
  const M1 = DM.slotMatrix(A0, 4, 1), M0 = DM.slotMatrix(A0, 4, 0);
  console.log("sift raise height (world y) =", (M1[13] - M0[13]).toFixed(4), "=", ((M1[13] - M0[13]) / 0.334 / Math.cos(0.12) * 100).toFixed(1) + "% of disk height");
}
// Load path for every slot.
let maxJump = 0, maxRot = 0, minY = 9, minYslip = 9, insertOK = true, seatOK = true;
for (let k = 0; k < nS; k++) {
  let prev = null;
  const slip2 = A0.slipPrint();
  for (let i = 0; i <= N; i++) {
    const s = i / N, M = DM.loadMatrix(A0, k, s), D = obbFromMatrix(M, HALF);
    if (i === 0) { const S = DM.slotMatrix(A0, k, 1); let e = 0; for (let j = 0; j < 16; j++) e = Math.max(e, Math.abs(S[j] - M[j])); ok(e < 1e-5, `k${k} loadMatrix(0) != slotMatrix(1) ${e}`); }
    if (prev) {
      const c0 = [prev[12], prev[13], prev[14]], c1 = [M[12], M[13], M[14]];
      // corner displacement covers translation + rotation
      let j = 0; const D0 = obbFromMatrix(prev, HALF); for (let v = 0; v < 8; v++) j = Math.max(j, Math.hypot(...sub(D.verts[v], D0.verts[v])));
      maxJump = Math.max(maxJump, j);
    }
    prev = M;
    const ymin = Math.min(...D.verts.map((v) => v[1])); minY = Math.min(minY, ymin);
    if (poly2Overlap(hull2(D.verts.map((v) => [v[0], v[2]])), slip2)) minYslip = Math.min(minYslip, ymin);
    for (const [n, o] of Object.entries(OB)) {
      if (!overlap(D, o)) continue;
      if (n === "chassis") {
        // allowed only through the opening: flat, aligned, inside the opening's clearance
        const C = A0._C(), sl = A0.slot, c = [M[12], M[13], M[14]], lc = sub(c, [C[12], C[13], C[14]]);
        const aligned = Math.abs(M[5] - 1) < 1e-4 && Math.abs(M[10] - 1) < 1e-4;
        const inOpen = Math.abs(lc[0] - sl.x) <= (0.345 - 0.32) / 2 && Math.abs(lc[1] - sl.y) <= (0.022 - 0.0085) / 2;
        if (aligned && inOpen) continue;
        insertOK = false;
      }
      ok(false, `load k${k} s${s.toFixed(3)} hits ${n}`); break;
    }
    for (let j = 0; j < nS; j++) if (j !== k && overlap(D, obbFromMatrix(DM.slotMatrix(A0, j, 0), HALF))) { ok(false, `load k${k} s${s.toFixed(3)} hits disk ${j}`); break; }
  }
  // final state
  const M = DM.loadMatrix(A0, k, 1);
  const label = [M[4], M[5], M[6]], shutter = [-M[8], -M[9], -M[10]];
  ok(label[1] > 0.9999, `k${k} label not up`); ok(shutter[2] < -0.9999, `k${k} shutter not leading −z`);
  const c = [M[12], M[13], M[14]], sl = A0.slot; const rear = c[2] + 0.167;
  const seated = Math.abs(c[0] - sl.x) < 1e-6 && Math.abs(c[1] - sl.y) < 1e-6 && Math.abs(rear - (sl.z - 0.012)) < 1e-6;
  if (!seated) { seatOK = false; ok(false, `k${k} seat ${c}`); }
  // eject symmetric: path is a pure function of s
  ok(DM.loadMatrix(A0, k, 0.37).every((v, i) => v === DM.loadMatrix(A0, k, 0.37)[i]), "nondeterministic");
}
console.log(`load: max corner jump per 1/${N} step = ${maxJump.toFixed(4)} (≈ ${(maxJump * N / DM.LOAD_SECONDS).toFixed(2)} u/s peak corner speed), min y = ${minY.toFixed(4)}, min y over slip = ${minYslip.toFixed(3)}, insertion through opening only: ${insertOK}, seated: ${seatOK}`);
ok(minY >= -1e-4, "below desk"); ok(minYslip >= 0.25, "below 0.25 over slip");
// Smoothness (second difference of the centre) — spikes would mean a velocity kink.
{
  let maxAcc = 0, at = 0; const c = (s) => { const M = DM.loadMatrix(A0, 5, s); return [M[12], M[13], M[14]]; };
  for (let i = 1; i < N; i++) { const a = Math.hypot(...sub(add(c((i + 1) / N), c((i - 1) / N)), scl(c(i / N), 2))) * N * N; if (a > maxAcc) { maxAcc = a; at = i / N; } }
  let maxV = 0; for (let i = 0; i < N; i++) maxV = Math.max(maxV, Math.hypot(...sub(c((i + 1) / N), c(i / N))) * N);
  console.log(`load centre: peak speed ${(maxV / DM.LOAD_SECONDS).toFixed(2)} u/s, peak accel ${(maxAcc / DM.LOAD_SECONDS ** 2).toFixed(1)} u/s² at s=${at.toFixed(3)}`);
}

/* ---- cameras ---- */
const aspects = { "16:10": 1.6, "16:9": 16 / 9, "4:3": 4 / 3, "21:9": 21 / 9, "9:16": 9 / 16 };
for (const [name, asp] of Object.entries(aspects)) {
  const A = makeA(asp), H = A._H(), C = A._C();
  const B = DM.browsePose(A), W = DM.watchPose(A), Dk = DM.deskPose(A);
  for (const [n, cam] of [["desk", Dk], ["browse", B], ["watch", W]]) { const e = eyeOK(A, cam.eye); ok(!e, `${name} ${n} eye ${e}`); }
  // browse: stack (incl. raised disk) + slip in frame
  const stack = [];
  for (const k of [0, 11]) { const D = obbFromMatrix(DM.slotMatrix(A, k, 1), HALF); stack.push(...D.verts); }
  const hw = 0.178; for (const p of [[-hw, 0, 0], [hw, 0, 0], [-hw, 0, -0.276], [hw, 0.3, -0.276]]) stack.push(P(H, p));
  const sq = stack.map((p) => project(B, asp, p)), stackIn = sq.every((q) => inFrame(q));
  const slip = A.slipPrint().map(([x, z]) => project(B, asp, [x, 0, z])), slipIn = slip.every((q) => inFrame(q));
  const sx = [Math.min(...sq.map((q) => q[0])), Math.max(...sq.map((q) => q[0]))], lx = [Math.min(...slip.map((q) => q[0])), Math.max(...slip.map((q) => q[0]))];
  const macCorner = project(B, asp, P(C, [-0.88, 0.45, 0.33]));
  ok(stackIn, `${name} browse stack out of frame`); if (asp >= 1) ok(slipIn, `${name} browse slip out of frame`);
  // watch: glass in frame, below the top bar
  const g = [[-0.75, 0.3], [0.21, 0.3], [0.21, 0.84], [-0.75, 0.84]].map(([x, y]) => project(W, asp, P(C, [x, y, 0.3])));
  const gIn = g.every((q) => inFrame(q)), gTop = Math.max(...g.map((q) => q[1])), gW = (Math.max(...g.map((q) => q[0])) - Math.min(...g.map((q) => q[0]))) / 2, gH = (gTop - Math.min(...g.map((q) => q[1]))) / 2;
  ok(gIn && gTop < 1 - 2 * 60 / 900, `${name} watch glass out of safe frame`);
  const holderW = project(W, asp, P(H, [0.178, 0.25, 0]));
  const deskMac = boxCorner = [[-0.88, 0, -0.46], [0.34, 0.99, 0.33]];
  const dIn = [[-0.88, 0, 0.33], [0.34, 0.99, 0.33], [-0.88, 0.99, -0.46], [0.34, 0, 0.33]].every((p) => inFrame(project(Dk, asp, P(C, p))));
  const holdD = inFrame(project(Dk, asp, P(H, [0, 0.3, -0.14])));
  ok(dIn && holdD, `${name} desk view misses mac/holder`);
  // load camera path
  let jump = 0, prev = null, bad = null, diskOut = 0;
  for (let i = 0; i <= N; i++) {
    const s = i / N, cam = DM.loadCamera(A, s, 5);
    const e = eyeOK(A, cam.eye); if (e && !bad) bad = `s${s} ${e}`;
    if (prev) jump = Math.max(jump, Math.hypot(...sub(cam.eye, prev.eye)), Math.hypot(...sub(cam.target, prev.target)) * 0.5);
    prev = cam;
    const M = DM.loadMatrix(A, 5, s), D = obbFromMatrix(M, HALF);
    if (!D.verts.every((v) => inFrame(project(cam, asp, v), -0.02))) diskOut++;
  }
  ok(!bad, `${name} load camera ${bad}`);
  const c0 = DM.loadCamera(A, 1e-9, 5), c1 = DM.loadCamera(A, 1 - 1e-9, 5);
  ok(Math.hypot(...sub(c0.eye, B.eye)) < 1e-4 && Math.hypot(...sub(c1.eye, W.eye)) < 1e-4, `${name} load camera endpoints`);
  // desk→browse dolly (desk.js mixPose, linear eye)
  let dbad = null; for (let i = 0; i <= 100; i++) { const cam = DM.mixPose(Dk, B, i / 100); const e = eyeOK(A, cam.eye); if (e && !dbad) dbad = e; }
  ok(!dbad, `${name} desk→browse dolly ${dbad}`);
  console.log(`${name.padEnd(5)} browse d=${Math.hypot(...sub(B.eye, B.target)).toFixed(2)} eyeY=${B.eye[1].toFixed(2)} stack x[${sx.map((v) => v.toFixed(2))}] slip x[${lx.map((v) => v.toFixed(2))}] in:${stackIn}/${slipIn} mac(−0.88,.45,.33)→(${macCorner[0].toFixed(2)},${macCorner[1].toFixed(2)}) shift[${B.shift.map((v) => v.toFixed(2))}]`);
  console.log(`      watch d=${Math.hypot(...sub(W.eye, W.target)).toFixed(2)} glass half-w ${gW.toFixed(2)} half-h ${gH.toFixed(2)} top ${gTop.toFixed(2)} holder-right-edge x ${holderW[0].toFixed(2)} shift[${W.shift.map((v) => v.toFixed(2))}] | desk d=${Math.hypot(...sub(Dk.eye, Dk.target)).toFixed(2)} | loadCam max step ${jump.toFixed(4)}, disk partly out of frame ${diskOut}/${N + 1} steps`);
}
// a moved layout (?arrange): holder further left and turned, Mac turned
{
  const A = makeA(16 / 9, { holder: { x: -1.7, z: 0.5, a: 0.5 }, mac: { x: 0.2, z: -0.1, a: -0.15 } });
  const O = obstacles(A); let hits = 0;
  for (let i = 0; i <= N; i++) { const D = obbFromMatrix(DM.loadMatrix(A, 6, i / N), HALF); for (const [n, o] of Object.entries(O)) if (n !== "chassis" && overlap(D, o)) hits++; }
  const M = DM.loadMatrix(A, 6, 1);
  console.log("moved layout: non-chassis hits", hits, "final label y", M[5].toFixed(4), "eyes ok:", [DM.browsePose(A), DM.watchPose(A), DM.deskPose(A)].map((c) => eyeOK(A, c.eye) || "ok").join(","));
}
console.log(fails ? `${fails} FAILURES` : "ALL PASS");
