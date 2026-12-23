// node test-modes.js [lip]  — desk-motion modes A–F, load sweep, cameras, power (hardware workstream)
const fs = require("fs"), vm = require("vm"), APP = require("path").join(__dirname, "..");
const win = {}; const sb = { window: win, globalThis: win, Math, Float32Array, console }; vm.createContext(sb);
for (const f of ["desk-objects.js", "desk-motion.js", "desk-hardware.js", "mac-chassis.js"]) vm.runInContext(fs.readFileSync(APP + "/" + f, "utf8"), sb);
const DM = win.DeskMotion, DO = win.DeskObjects, HW = win.DeskHardware, MC = win.MacChassis;
const LIP = Number(process.env.LIP || 0.11);
const holderMesh = DO.holder({ frontHeight: LIP }), floppy = DO.floppy({}), chassis = MC.build(), kb = HW.keyboard(), lampM = HW.lamp(), mouseM = HW.mouse();
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], scl = (a, k) => a.map((v) => v * k);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const pose = (t, yaw, pitch = 0) => { const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch); return new Float32Array([cy, 0, -sy, 0, sy * sp, cp, cy * sp, 0, sy * cp, -sp, cy * cp, 0, t[0], t[1], t[2], 1]); };
const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
const P = (M, p) => [M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]];
function footprint(o, lo, hi) { const c = Math.cos(o.a), s = Math.sin(o.a); return [[lo[0], lo[1]], [hi[0], lo[1]], [hi[0], hi[1]], [lo[0], hi[1]]].map(([x, z]) => [o.x + c * x + s * z, o.z - s * x + c * z]); }
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log("FAIL", m); } };
// A layout: holder, mac, magazine, lamp, mouse, keyboard, library (book boxes)
function makeA(o = {}) {
  const HOLDER = Object.assign({ x: -1.6, z: 0.36, a: 0.2 }, o.holder), MAC = Object.assign({ x: 0, z: 0, a: 0 }, o.mac);
  const MAG = Object.assign({ x: -2.75, z: 0.6, a: 0.06, w: 0.62, l: 0.805, t: 0.016 }, o.mag);
  const holderM = () => pose([HOLDER.x, 0, HOLDER.z], HOLDER.a), macM = () => pose([MAC.x, 0, MAC.z], MAC.a);
  const pl = HW.DEFAULT_PLACE, kp = Object.assign({}, pl.keyboard, o.kb || {});
  const kbM = mul(macM(), pose([kp.x, 0, kp.z], kp.a));
  const boxes = [{ lo: kb.bounds[0], hi: [kb.bounds[1][0], kb.dims.hBack + 0.002, kb.bounds[1][2]], name: "keyboard case" }].concat(kb.keys.map((k) => ({ lo: k.pick.lo, hi: k.pick.hi, name: "key " + k.code })));
  const lp = Object.assign({}, pl.lamp, o.lamp || {}), mp = Object.assign({}, pl.mouse, o.mouse || {});
  const obstacles = [
    { M: mul(macM(), pose([lp.x, 0, lp.z], lp.a)), lo: [lampM.bounds[0][0], 0, -lampM.footprint.hz], hi: [lampM.bounds[1][0], lampM.anchors.top, lampM.footprint.hz], name: "lamp" },
    { M: mul(macM(), pose([mp.x, 0, mp.z], mp.a)), lo: mouseM.bounds[0], hi: mouseM.bounds[1], name: "mouse" },
  ];
  const lib = Object.assign({ x: -2.55, z: -0.35, a: 0.1 }, o.lib || {});
  // a stack of six books (≈ 0.55 × 0.8 footprints, total height ≈ 0.75)
  let y = 0; [0.17, 0.16, 0.07, 0.15, 0.1, 0.07].forEach((t, i) => { obstacles.push({ M: pose([lib.x + 0.02 * (i % 2), 0, lib.z], lib.a + 0.05 * (i % 3 - 1)), lo: [-0.29, y, -0.42], hi: [0.29, y + t, 0.42], name: "book " + i }); y += t; });
  obstacles.push({ M: pose([lib.x - 0.45, 0, lib.z], 0.4), lo: [-0.1, 0, -0.1], hi: [0.1, 0.45, 0.1], name: "sculpture L" }, { M: pose([lib.x + 0.45, 0, lib.z], -0.4), lo: [-0.1, 0, -0.1], hi: [0.1, 0.45, 0.1], name: "sculpture R" });
  const kbChassis = [[kp.x + kb.bounds[0][0], 0, kp.z + kb.bounds[0][2]], [kp.x + kb.bounds[1][0], kb.bounds[1][1], kp.z + kb.bounds[1][2]]];
  return { m4: null, holderM, macM, slots: holderMesh.slots, slot: chassis.anchors.slot, screen: chassis.anchors.screen, DISK: { w: 0.32, l: 0.334, t: 0.0085 }, MAG,
    magPrint: () => footprint(MAG, [-1.5 * MAG.w, -MAG.l / 2], [MAG.w / 2, MAG.l / 2]), aspect: o.aspect || 1.6, viewH: o.viewH || 900, holderDims: holderMesh.dims, chassisBounds: chassis.bounds,
    mode: o.mode || "d", keyboard: { M: kbM, boxes, bounds: kb.bounds }, keyboardBounds: kbChassis, obstacles, labelRect: floppy.label, _H: holderM, _C: macM };
}
function proj(cam, aspect, p) { const z = norm(sub(cam.eye, cam.target)), x = norm(cross([0, 1, 0], z)), y = cross(z, x), v = sub(p, cam.eye), zc = -dot(v, z), k = Math.tan(cam.fov / 2); return [dot(v, x) / zc / (k * aspect) + cam.shift[0], dot(v, y) / zc / k + cam.shift[1], zc]; }
const LR = floppy.label, W = 0.32, L = 0.334;

/* ---------- 1. modes: framing, legibility, lip, shutters, poses, cycles ---------- */
const views = { "1440x900": [1440, 900], "1280x800": [1280, 800], "1920x1080": [1920, 1080], "390x844 phone": [390, 844], "844x390 phone": [844, 390] };
for (const mode of DM.MODES) {
  const rows = [];
  for (const [vn, [vw, vh]] of Object.entries(views)) {
    const A = makeA({ mode, aspect: vw / vh, viewH: vh }), cam = DM.diskCamera(A, mode), asp = vw / vh;
    const F0 = DM.diskPose(A, mode, 0, 1);
    const lab = [[LR.x0, LR.y, LR.z0], [LR.x1, LR.y, LR.z0], [LR.x1, LR.y, LR.z1], [LR.x0, LR.y, LR.z1]].map((p) => proj(cam, asp, P(F0, p)));
    const inF = lab.every((q) => q[2] > 0 && Math.abs(q[0]) <= 1 && Math.abs(q[1]) <= 1);
    const tb = 1 - 2 * 60 / vh, cb = -1 + 2 * 104 / vh;
    const clearBars = lab.every((q) => q[1] <= tb && q[1] >= cb);
    // label vs lip (perspective): the label's lower edge corners above the lip top edge
    const H = A._H(), lipF = proj(cam, asp, P(H, [0, holderMesh.dims.frontHeight, 0])), lipB = proj(cam, asp, P(H, [0, holderMesh.dims.frontHeight, -holderMesh.dims.wall]));
    const lipY = Math.max(lipF[1], lipB[1]), labLow = Math.min(...lab.map((q) => q[1]));
    const lipGapPx = (labLow - lipY) / 2 * vh;
    // shutters of the next disks visible above the front disk's top
    const topF = Math.max(proj(cam, asp, P(F0, [0, 0, -L / 2]))[1], proj(cam, asp, P(F0, [-W / 2, 0, -L / 2]))[1]);
    let shown = 0; for (let k = 1; k <= 5; k++) { const Mk = DM.diskPose(A, mode, k, 0); if (proj(cam, asp, P(Mk, [0, 0, -L / 2]))[1] > topF + 0.004) shown++; }
    // F: rear labels hidden below the front disk's top (identity rule)
    let rearLabel = 0; for (let k = 1; k < 6; k++) { const Mk = DM.diskPose(A, mode, k, 0); const lt = proj(cam, asp, P(Mk, [0, LR.y, LR.z0])); const ftop = proj(cam, asp, P(F0, [0, 0, -L / 2])); if (lt[1] > ftop[1] + 1e-3) rearLabel++; }
    rows.push(`${vn.padEnd(14)} headline ${cam.info.headlinePx.toFixed(1)}px label ${cam.info.labelPx.map((v) => v.toFixed(0)).join("×")} in:${inF} bars:${clearBars} lipGap ${lipGapPx.toFixed(1)}px nextShown ${shown} rearLabelsAbove ${rearLabel} el ${(Math.asin(norm(sub(cam.eye, cam.target))[1]) * 57.3).toFixed(1)}° d ${Math.hypot(...sub(cam.eye, cam.target)).toFixed(2)}`);
    if (vw >= 1280) { ok(cam.info.headlinePx >= 24, `${mode} ${vn} headline ${cam.info.headlinePx.toFixed(1)}`); ok(inF, `${mode} ${vn} label out of frame`); }
    ok(lipGapPx > 0 || DM.MODE[mode].kind === "face" ? lipGapPx > -999 : false, `${mode} ${vn} label covered by the lip (${lipGapPx.toFixed(1)} px)`);
    ok(rearLabel === 0, `${mode} ${vn} a rear label shows above the front disk`);
  }
  // presented pose and neighbours clear of the case
  const A = makeA({ mode }), O = DM.loadObstacles(A), D0 = DM.obb({ M: DM.diskPose(A, mode, 0, 1), lo: [-W / 2, -0.005, -L / 2], hi: [W / 2, 0.005, L / 2], name: "front" });
  let minGap = Infinity, minName = "";
  for (const b of [...O.holder, ...O.disks]) { const g = DM.obbGap(D0, b); if (g < minGap) { minGap = g; minName = b.name; } }
  // the whole presentation ramp (front 0 → 1)
  let rampHit = null;
  for (let i = 0; i <= 60; i++) { const D = DM.obb({ M: DM.diskPose(A, mode, 0, i / 60), lo: [-W / 2, -0.005, -L / 2], hi: [W / 2, 0.005, L / 2] }); for (const b of [...O.holder, ...O.disks]) if (DM.obbGap(D, b) < -1e-4 && !rampHit) rampHit = `${b.name} @front ${(i / 60).toFixed(2)}`; }
  // cycle: traveller vs case + the others (shifted)
  let cycHit = null, faceUp = 0, nSl = holderMesh.slots.length;
  for (const dir of [1, -1]) for (let i = 0; i <= 200; i++) {
    const t = i / 200, M = DM.diskCycle(A, mode, t, dir), D = DM.obb({ M, lo: [-W / 2, -0.005, -L / 2], hi: [W / 2, 0.005, L / 2] });
    for (const b of O.holder) if (DM.obbGap(D, b) < -1e-4 && !cycHit) cycHit = `${b.name} t${t.toFixed(3)} dir${dir}`;
    const e = DM.cycleShift(t);
    for (let j = 0; j < nSl - 1; j++) {
      const pos = dir > 0 ? j + 1 - e : j + e;   // forward: disk ending in slot j comes from j+1; backward: from j to j+1
      const Mo = DM.diskPose(A, mode, pos, 0), Do = DM.obb({ M: Mo, lo: [-W / 2, -0.005, -L / 2], hi: [W / 2, 0.005, L / 2] });
      if (DM.obbGap(D, Do) < -1e-4 && !cycHit) cycHit = `disk at pos ${pos.toFixed(2)} t${t.toFixed(3)} dir${dir}`;
    }
    // label facing the camera while overhead (above the queue): dot(label normal, to camera)
    const cam = DM.diskCamera(A, mode), n = norm([M[4], M[5], M[6]]), c = [M[12], M[13], M[14]];
    const qt = DM._internal.queueTop(A, mode); if (c[1] > qt + 0.02 && Math.min(P(M,[-W/2,0,-L/2])[1],P(M,[W/2,0,-L/2])[1],P(M,[-W/2,0,L/2])[1],P(M,[W/2,0,L/2])[1]) > qt) faceUp = Math.max(faceUp, dot(n, norm(sub(cam.eye, c))));
  }
  console.log(`[${mode}] ${DM.MODE[mode].kind} lift ${DM.diskLift(A, mode).toFixed(3)} · front pose min gap ${minGap.toFixed(4)} (${minName}) · ramp ${rampHit || "clear"} · cycle ${cycHit || "clear"} · overhead label facing ≤ ${faceUp.toFixed(2)}${mode === "f" ? " · stagger " + DM._internal.staggerLifts(A).map((v) => v.toFixed(3)).join(",") + " tabs " + DM.diskTabs(A, mode).length : ""}`);
  for (const r of rows) console.log("    " + r);
  ok(minGap >= -1e-4, `${mode} front pose intersects ${minName}`); ok(!rampHit, `${mode} ramp ${rampHit}`); ok(!cycHit, `${mode} cycle ${cycHit}`);
}

/* ---------- 2. load path sweeps ---------- */
function sweepReport(A, label) {
  const plan = DM.loadPlan(A), r = DM.sweep(A, { samples: 360 });
  const tight = Object.entries(r.clear).sort((a, b) => a[1] - b[1]).slice(0, 4).map(([n, g]) => `${n} ${(g * 281.25).toFixed(0)}mm`).join(", ");
  console.log(`  ${label.padEnd(26)} plan ${plan.ok ? "OK " : "UNSAFE"} ${plan.name.padEnd(16)} sweep ${r.ok ? "clear" : "HITS " + r.hits.map((h) => h.name + "@" + h.s + (h.dir < 0 ? "r" : "f")).join(" ")} · tightest: ${tight}`);
  return { plan, r };
}
console.log("\nload sweeps (forward + reverse, disk OBB with every corner, vs keycaps/keyboard, case + queue, books, sculptures, magazine, lamp, mouse, chassis):");
for (const mode of DM.MODES) { const { r } = sweepReport(makeA({ mode }), "default · " + mode); ok(r.ok, `default layout ${mode}: ${JSON.stringify(r.hits)}`); }
// final pose + seat check
{ const A = makeA({ mode: "d" }), M = DM.loadMatrix(A, 0, 1), C = A._C(); ok(M[5] > 0.9999 && -M[10] < -0.9999, "seated label-up shutter-first"); const c = [M[12], M[13], M[14]]; ok(Math.abs(c[0] - 0.02) < 1e-6 && Math.abs(c[1] - 0.16) < 1e-6, "seated at slot"); }
// randomised layouts
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
let nOK = 0, nUnsafe = 0; const used = {}, unsafe = [];
for (let i = 0; i < (process.env.NRAND ? +process.env.NRAND : 80); i++) {
  const o = { mode: DM.MODES[i % 6],
    holder: { x: -1.25 - rnd() * 0.9, z: 0.1 + rnd() * 0.6, a: -0.4 + rnd() * 0.9 },
    mac: { x: -0.1 + rnd() * 0.2, z: -0.1 + rnd() * 0.15, a: -0.25 + rnd() * 0.5 },
    lib: { x: -2.2 - rnd() * 0.8, z: -0.5 + rnd() * 0.5, a: rnd() * 0.6 - 0.3 },
    lamp: { x: 0.95 + rnd() * 0.4, z: -0.3 + rnd() * 0.4, a: rnd() - 0.5 },
    mag: { x: -2.9 + rnd() * 0.4, z: 0.55 + rnd() * 0.3, a: rnd() * 0.2 - 0.1 } };
  if (i % 10 === 9) Object.assign(o.holder, { x: 1.2 + rnd() * 0.5, z: 0.5 + rnd() * 0.3, a: -0.3 });   // case on the RIGHT of the computer
  const A = makeA(o), plan = DM.loadPlan(A);
  used[plan.name] = (used[plan.name] || 0) + (plan.ok ? 1 : 0);
  if (plan.ok) { const r = DM.sweep(A, { samples: 300 }); if (r.ok) nOK++; else { nUnsafe++; unsafe.push({ i, o, hits: r.hits }); } }
  else { nUnsafe++; unsafe.push({ i, o, hits: plan.report.hits.slice(0, 4) }); }
}
console.log(`\nrandomised layouts: ${nOK}/80 safe, ${nUnsafe} unsafe (desk.js must refuse those drops); variants used ${JSON.stringify(used)}`);
for (const u of unsafe.slice(0, 8)) console.log(`   unsafe #${u.i} holder ${JSON.stringify(u.o.holder)} mac ${JSON.stringify(u.o.mac)} → ${u.hits.map((h) => h.name + "@" + h.s).join(", ")}`);

/* ---------- 3. cameras ---------- */
function eyeIn(A, e) {
  const C = A._C(), H = A._H(), loc = (M, p) => { const d = sub(p, [M[12], M[13], M[14]]); return [dot(d, [M[0], M[1], M[2]]), dot(d, [M[4], M[5], M[6]]), dot(d, [M[8], M[9], M[10]])]; };
  const inB = (p, lo, hi, m) => p.every((v, i) => v > lo[i] - m && v < hi[i] + m);
  if (e[1] < 0.04) return "below desk";
  if (inB(loc(C, e), chassis.bounds[0], chassis.bounds[1], 0.04)) return "chassis";
  if (inB(loc(C, e), A.keyboardBounds[0], A.keyboardBounds[1], 0.04)) return "keyboard";
  if (inB(loc(H, e), [-0.2, 0, -0.3], [0.2, 0.45, 0.05], 0.03)) return "holder";
  return null;
}
console.log("\ncameras:");
for (const [vn, [vw, vh]] of Object.entries(views)) {
  const A = makeA({ mode: "d", aspect: vw / vh, viewH: vh });
  let bad = null, jump = 0, prev = null, approachEarly = 0;
  const wp = DM.watchPose(A);
  for (let i = 0; i <= 400; i++) {
    const s = i / 400, c = DM.loadCamera(A, s, 0), e = eyeIn(A, c.eye); if (e && !bad) bad = `s${s} ${e}`;
    if (prev) jump = Math.max(jump, Math.hypot(...sub(c.eye, prev.eye))); prev = c;
    if (s < DM.CAM_HOLD) approachEarly = Math.max(approachEarly, 0);
  }
  const dHold = Math.hypot(...sub(DM.loadCamera(A, DM.CAM_HOLD, 0).eye, wp.eye)), dSeat = Math.hypot(...sub(DM.loadCamera(A, DM.SEATED_S, 0).eye, wp.eye));
  const poses = { overview: DM.deskOverview(A), playback: DM.playbackPose(A), insertion: DM.insertionPose(A), ejection: DM.ejectionPose(A), disk: DM.diskCamera(A, "d") };
  const pe = Object.entries(poses).map(([n, c]) => n + ":" + (eyeIn(A, c.eye) || "ok")).join(" ");
  console.log(`  ${vn.padEnd(14)} load cam ${bad || "eyes clear"} · max eye step ${jump.toFixed(4)} · eye→glass distance at hold ${dHold.toFixed(2)}, at seat ${dSeat.toFixed(2)} · ${pe}`);
  ok(!bad, `${vn} load camera ${bad}`);
}

/* ---------- 4. power line ---------- */
console.log("\npowerLine (load s → indicator/dot/line/settle/scalar):");
for (const s of [0, 0.05, 0.1, 0.15, 0.3, 0.45, 0.7, 0.86, 0.93, 1]) { const p = DM.powerLine(s, 1); console.log(`   s ${s.toFixed(2)}  ${["indicator", "dot", "line", "settle", "glow", "scalar"].map((k) => k + " " + p[k].toFixed(2)).join("  ")}`); }
console.log("eject (s 1 → 0):");
for (const s of [1, 0.95, 0.9, 0.85, 0.8, 0.7, 0.6, 0.5, 0]) { const p = DM.powerLine(s, -1); console.log(`   s ${s.toFixed(2)}  ${["indicator", "dot", "line", "settle", "glow", "scalar"].map((k) => k + " " + p[k].toFixed(2)).join("  ")}`); }
console.log(fails ? `\n${fails} FAILURES` : "\nALL PASS");
