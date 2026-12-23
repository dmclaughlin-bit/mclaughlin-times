// Geometry + atlas checks for desk-objects.js. Run: node test-desk-objects.js <path>
'use strict';
const fs = require('fs');
const vm = require('vm');
const file = process.argv[2] || require('path').join(__dirname, '..', 'desk-objects.js');
const ctxObj = { window: {} };
vm.runInNewContext(fs.readFileSync(file, 'utf8'), ctxObj);
const D = ctxObj.window.DeskObjects;

let failures = 0;
const partOf = (m, i) => m.parts.find(p => i >= p.first && i < p.first + p.count).name;
const ok = (cond, msg) => { if (!cond) { failures++; console.log('  FAIL', msg); } else console.log('  ok  ', msg); };

function check(name, m, opts) {
  const volParts = opts.volParts || m.parts.map(p => p.name);
  console.log(`\n== ${name}: ${m.idx.length / 3} triangles, ${m.pos.length / 3} vertices`);
  const nv = m.pos.length / 3;
  ok(m.uv.length === nv * 2 && m.nor.length === nv * 3, 'attribute lengths consistent');
  let maxIdx = 0; for (const i of m.idx) maxIdx = Math.max(maxIdx, i);
  ok(maxIdx < nv, `indices in range (max ${maxIdx} < ${nv})`);
  let badN = 0; for (let i = 0; i < nv; i++) { const l = Math.hypot(m.nor[3*i], m.nor[3*i+1], m.nor[3*i+2]); if (Math.abs(l - 1) > 1e-5) badN++; }
  ok(badN === 0, `normals unit length (${badN} bad)`);
  // part coverage
  let cursor = 0, covered = 0;
  for (const p of m.parts) { ok(p.first === cursor && p.count % 3 === 0 && p.count > 0, `part ${p.name}: first ${p.first} count ${p.count} (${p.count/3} tris)`); cursor += p.count; covered += p.count; }
  ok(covered === m.idx.length, 'parts cover all indices exactly once');
  ok(m.parts.map(p => p.name).join() === opts.parts.join(), 'part order ' + opts.parts.join(','));
  // winding vs normals, signed volume, area-weighted outward test
  let badWind = 0, vol = 0, outward = 0, area = 0;
  const P = m.pos, N = m.nor;
  let cx = 0, cy = 0, cz = 0; for (let i = 0; i < nv; i++) { cx += P[3*i]; cy += P[3*i+1]; cz += P[3*i+2]; } cx /= nv; cy /= nv; cz /= nv;
  const cen = opts.centre || [cx, cy, cz];
  for (let t = 0; t < m.idx.length; t += 3) {
    const [a, b, c] = [m.idx[t], m.idx[t+1], m.idx[t+2]];
    const A = [P[3*a], P[3*a+1], P[3*a+2]], B = [P[3*b], P[3*b+1], P[3*b+2]], C = [P[3*c], P[3*c+1], P[3*c+2]];
    const e1 = B.map((v, k) => v - A[k]), e2 = C.map((v, k) => v - A[k]);
    const g = [e1[1]*e2[2]-e1[2]*e2[1], e1[2]*e2[0]-e1[0]*e2[2], e1[0]*e2[1]-e1[1]*e2[0]];
    const ar = Math.hypot(...g) / 2;
    const s = [0,1,2].map(k => N[3*a+k] + N[3*b+k] + N[3*c+k]);
    if (g[0]*s[0] + g[1]*s[1] + g[2]*s[2] <= 0) badWind++;
    if (volParts.includes(partOf(m, t))) vol += (A[0]*(B[1]*C[2]-B[2]*C[1]) - A[1]*(B[0]*C[2]-B[2]*C[0]) + A[2]*(B[0]*C[1]-B[1]*C[0])) / 6;
    const fc = [0,1,2].map(k => (A[k]+B[k]+C[k])/3 - cen[k]);
    const gn = g.map(v => v / (2*ar));
    outward += ar * (gn[0]*fc[0] + gn[1]*fc[1] + gn[2]*fc[2]) / (Math.hypot(...fc) || 1);
    area += ar;
  }
  ok(badWind === 0, `CCW winding agrees with normals (${badWind} bad)`);
  ok(outward / area > 0, `area-weighted outward score ${(outward/area).toFixed(3)} > 0`);
  if (opts.volume) ok(Math.abs(vol - opts.volume) / opts.volume < opts.volTol, `signed volume ${vol.toExponential(4)} vs expected ${opts.volume.toExponential(4)}`);
  const { min, max } = m.bounds;
  for (let k = 0; k < 3; k++) ok(Math.abs(min[k] - opts.min[k]) <= opts.tol && Math.abs(max[k] - opts.max[k]) <= opts.tol,
    `bounds axis ${'xyz'[k]}: [${min[k].toFixed(5)}, ${max[k].toFixed(5)}] ~ [${opts.min[k]}, ${opts.max[k]}]`);
  return m;
}

// ---- floppy
const f = D.floppy();
const W = 0.32, L = 0.334, T = 0.0085;
check('floppy', f, {
  parts: ['shell', 'shutter', 'hub', 'label', 'detail'],
  min: [-W/2, -T/2, -L/2], max: [W/2, T/2, L/2], tol: 0.0007,
  centre: [0, 0, 0],
  volume: W * L * T, volTol: 0.06, // box minus bevels, key chamfer, label and window recesses (~5%)
  volParts: ['shell', 'label', 'detail'],
});
ok(f.idx.length / 3 < 4000, 'floppy under 4000 triangles');
// label UVs
const lp = f.parts.find(p => p.name === 'label');
let uvOk = true, vNearShutter = null;
for (let i = lp.first; i < lp.first + lp.count; i++) {
  const v = f.idx[i]; const u = f.uv[2*v], vv = f.uv[2*v+1], z = f.pos[3*v+2], x = f.pos[3*v];
  if (u < -1e-6 || u > 1 + 1e-6 || vv < -1e-6 || vv > 1 + 1e-6) uvOk = false;
  if (Math.abs(vv) < 1e-6) vNearShutter = z;
  if (Math.abs(u) < 1e-6 && x > 0) uvOk = false;
}
ok(uvOk, 'label UVs in 0..1, u along +X');
ok(vNearShutter !== null && vNearShutter < 0, `v=0 edge at z=${vNearShutter && vNearShutter.toFixed(3)} (shutter side, -Z)`);
let nonLabelUV = 0; const labelVerts = new Set(); for (let i = lp.first; i < lp.first + lp.count; i++) labelVerts.add(f.idx[i]);
for (let v = 0; v < f.pos.length/3; v++) if (!labelVerts.has(v) && (f.uv[2*v] || f.uv[2*v+1])) nonLabelUV++;
ok(nonLabelUV === 0, 'non-label UVs are 0');
// variants
const f2 = D.floppy({ width: 0.2, length: 0.21, thickness: 0.006, bevelSegments: 2 });
check('floppy (custom dims)', f2, { parts: ['shell','shutter','hub','label','detail'], min: [-0.1,-0.003,-0.105], max: [0.1,0.003,0.105], tol: 0.0007, centre: [0,0,0], volume: 0.2*0.21*0.006, volTol: 0.08, volParts: ['shell','label','detail'] });

// ---- holder
const h = D.holder();
const t = 0.008, Wi = 0.34, Di = 0.26, Hb = 0.30, Hf = 0.11, Do = Di + 2*t;
const expVol = 2*t*Do*(Hb+Hf)/2 + Wi*t*Hf + Wi*t*Hb + Wi*(Do-2*t)*t;
check('holder', h, {
  parts: ['acrylic', 'edges'],
  min: [-(Wi/2+t), 0, -Do], max: [Wi/2+t, Hb, 0], tol: 1e-6,
  volume: expVol, volTol: 1e-4,
});
// inner faces point into cavity: sample acrylic faces whose centre lies strictly inside interior box bounds plane
console.log('\n== holder slots');
ok(h.slots.length === 12, '12 slots');
const pitch = h.slots[0].z - h.slots[1].z;
ok(Math.abs(pitch - 0.019) < 1e-9, `pitch ${pitch.toFixed(4)}`);
for (let i = 1; i < 12; i++) ok(h.slots[i].z < h.slots[i-1].z || false, `slot ${i} behind slot ${i-1}`) || null;
// Transform every floppy vertex into each slot; must stay inside the interior (x, z) and above the floor; label normal faces +Z.
const tf = (M, p) => [M[0]*p[0]+M[4]*p[1]+M[8]*p[2]+M[12], M[1]*p[0]+M[5]*p[1]+M[9]*p[2]+M[13], M[2]*p[0]+M[6]*p[1]+M[10]*p[2]+M[14]];
let inside = true, details = '';
for (const [si, s] of h.slots.entries()) {
  let minY = Infinity, maxZ = -Infinity, minX = Infinity, maxX = -Infinity, minZbelowWall = Infinity;
  for (let v = 0; v < f.pos.length/3; v++) {
    const q = tf(s.matrix, [f.pos[3*v], f.pos[3*v+1], f.pos[3*v+2]]);
    minY = Math.min(minY, q[1]); maxZ = Math.max(maxZ, q[2]); minX = Math.min(minX, q[0]); maxX = Math.max(maxX, q[0]);
    if (q[1] <= Hb) minZbelowWall = Math.min(minZbelowWall, q[2]);
  }
  if (minY < t - 1e-4 || maxZ > -t || minX < -Wi/2 || maxX > Wi/2 || minZbelowWall < -(Di + t)) { inside = false; details += ` slot${si}: y${minY.toFixed(4)} zmax${maxZ.toFixed(4)} zmin${minZbelowWall.toFixed(4)}`; }
  if (si === 0 || si === 11) console.log(`  slot ${si}: y=${s.y.toFixed(4)} z=${s.z.toFixed(4)} tilt=${s.tilt}  disk minY ${minY.toFixed(4)} maxZ ${maxZ.toFixed(4)} minZ(below wall top) ${minZbelowWall.toFixed(4)}`);
}
ok(inside, 'all 12 standing disks inside the holder cavity' + details);
const M0 = h.slots[0].matrix;
const labelN = [M0[4], M0[5], M0[6]], shutterDir = tf(M0, [0,0,-L/2]).map((v,k)=>v - [M0[12],M0[13],M0[14]][k]);
ok(labelN[2] > 0.9, `label normal -> ${labelN.map(v=>v.toFixed(3))} (+Z)`);
ok(shutterDir[1] < -0.16, `shutter edge points down (${shutterDir.map(v=>v.toFixed(3))})`);
const top = tf(M0, [0,0,L/2]); ok(top[2] < h.slots[0].z, 'top leans back toward -Z');
const bottomCentre = tf(M0, [0,0,-L/2]); ok(Math.abs(bottomCentre[1]-h.slots[0].y) < 1e-6 && Math.abs(bottomCentre[2]-h.slots[0].z) < 1e-6, 'shutter-edge centre lands on slot (y,z)');
// det of rotation = +1
const det = M0[0]*(M0[5]*M0[10]-M0[9]*M0[6]) - M0[4]*(M0[1]*M0[10]-M0[9]*M0[2]) + M0[8]*(M0[1]*M0[6]-M0[5]*M0[2]);
ok(Math.abs(det - 1) < 1e-6, `slot rotation is proper (det ${det.toFixed(6)})`);
// adjacent disks do not intersect: perpendicular gap between parallel planes
const nrm = labelN; const dz = h.slots[0].z - h.slots[1].z;
const planeGap = Math.abs(dz * nrm[2]);
ok(planeGap > T, `adjacent disk plane gap ${planeGap.toFixed(4)} > thickness ${T}`);

// ---- shortTitle
console.log('\n== shortTitle');
const st = D.LabelAtlas.shortTitle;
const cases = [
  ['The Art of the Swoop: Canopy Piloting Explained (2024)', 'Art of the Swoop'],
  ['an introduction to wingsuit flying — part 2', 'Introduction to Wingsuit Flying'],
  ['FPV chase cam | Skydive Arizona', 'FPV Chase Cam'],
  ['How we packed 400 reserves in one season and what it taught us', 'How We Packed 400 Reserves'],
  ['(untitled)', 'Untitled'],
  ['', ''],
  ['AMAZING FREEFLY JUMP', 'Amazing Freefly Jump'],
];
for (const [inp, exp] of cases) { const got = st(inp); ok(got === exp, `"${inp}" -> "${got}"${got === exp ? '' : ' (expected "' + exp + '")'}`); }
ok(st('one two three four five six seven', 3) === 'One Two Three', 'maxWords honoured');

// ---- LabelAtlas with a stub canvas
console.log('\n== LabelAtlas (stub canvas)');
const calls = [];
function stubCtx() {
  const state = { font: '10px x' };
  return new Proxy(state, {
    get(target, k) {
      if (k === 'measureText') return (s) => { const m = /(\d+)px/.exec(target.font); return { width: String(s).length * (m ? +m[1] : 10) * 0.5 }; };
      if (k in target) return target[k];
      return (...args) => { calls.push(k); if (k === 'createLinearGradient' || k === 'createRadialGradient') throw new Error('gradient used'); };
    },
    set(target, k, v) { target[k] = v; if (k === 'shadowBlur' || k === 'shadowColor') throw new Error('shadow used'); return true; },
  });
}
const fakeCanvas = { width: 0, height: 0, _ctx: stubCtx(), getContext() { return this._ctx; } };
const atlas = new D.LabelAtlas({ cells: 16, cellW: 512, cellH: 384, canvas: fakeCanvas });
ok(fakeCanvas.width === 2048 && fakeCanvas.height === 1536, `canvas ${fakeCanvas.width}x${fakeCanvas.height}`);
const v0 = atlas.version; calls.length = 0;
atlas.draw(5, { type: 'video', title: 'Wingsuit Over Lauterbrunnen Valley At Dawn' });
ok(atlas.version === v0 + 1, 'version increments on draw');
const n1 = calls.length; calls.length = 0;
atlas.draw(5, { type: 'video', title: 'Wingsuit Over Lauterbrunnen Valley At Dawn' });
ok(calls.length === n1, 'deterministic redraw (same call sequence length)');
atlas.draw(0, { type: 'READ', title: 'Supercalifragilisticexpialidociousandthensome' });
atlas.draw(15, { type: 'FILM', title: '' });
const r = atlas.rect(5);
ok(JSON.stringify(r) === JSON.stringify([0.25, 0.25, 0.5, 0.5]), `rect(5) = ${JSON.stringify(r)}`);
let threw = false; try { atlas.rect(16); } catch (e) { threw = true; } ok(threw, 'rect(16) throws RangeError');
ok(typeof D.materials.acrylic.alpha === 'number' && D.materials.plastic.hex === '#1b1c1f', 'materials exported');

console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL CHECKS PASSED');
process.exit(failures ? 1 : 0);
