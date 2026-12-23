// node test-library.js <repo>  — pure-JS checks of desk-library.js loaded through vm (as the contract asks)
const vm = require('vm'), fs = require('fs'), path = require('path');
const repo = process.argv[2] || require("path").join(__dirname, "..");
const ctx = { console }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(repo, 'desk-library.js'), 'utf8'), ctx);
const L = ctx.DeskLibrary;
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log('FAIL', msg); } };
const near = (a, b, e) => Math.abs(a - b) <= (e || 1e-6);

// 1. books: dims in units, binding, silhouettes
ok(L.IDS.length === 6, 'six books');
for (const b of L.BOOKS) {
  ok(near(b.units.w, b.w * L.MM) && near(b.units.t, b.t * L.MM), b.id + ' unit conversion');
  for (const k of ['w', 'h', 't']) ok(b.dims[k].source && b.dims[k].confidence, b.id + ' source+confidence ' + k);
  const m = L.bookMesh(b.id);
  const ext = [0, 1, 2].map((k) => m.bounds.max[k] - m.bounds.min[k]);
  ok(near(ext[0], b.units.h, 1e-5) && near(ext[2], b.units.w, 1e-5) && near(ext[1], b.units.t, 1e-5), b.id + ' mesh extents = h × t × w ' + ext.map((v) => v.toFixed(4)));
  ok(near(m.bounds.min[1], 0, 1e-6), b.id + ' rests on y = 0');
  ok(m.idx.length % 3 === 0 && Math.max(...m.idx) < m.pos.length / 3, b.id + ' indices');
  ok(['front', 'spine', 'back', 'pages'].every((n) => m.parts.find((p) => p.name === n).count > 0), b.id + ' printed parts + pages');
  // outward winding: spine normals face +z, front face +y, back face −y
  const avgN = (name) => { const p = m.parts.find((q) => q.name === name); const s = [0, 0, 0]; for (let i = p.first; i < p.first + p.count; i++) for (let k = 0; k < 3; k++) s[k] += m.nor[3 * m.idx[i] + k]; return s.map((v) => v / p.count); };
  ok(avgN('front')[1] > 0.9 && avgN('back')[1] < -0.9 && avgN('spine')[2] > 0.5, b.id + ' normals front/back/spine');
  // UV orientation: front u grows toward the fore-edge (−z), v = 0 at the head (−x)
  const fr = m.parts.find((q) => q.name === 'front');
  let good = true;
  for (let i = fr.first; i < fr.first + fr.count; i++) { const v = m.idx[i]; const x = m.pos[3 * v], z = m.pos[3 * v + 2], u = m.uv[2 * v], vv = m.uv[2 * v + 1];
    if (!near(vv, (x / b.units.h) + 0.5, 1e-4)) good = false;
    if (u < m.layout.front[0] - 1e-6) good = false; }
  ok(good, b.id + ' front uv: v runs head→tail, u inside the front range');
  // triangle winding agrees with normals
  let bad = 0;
  for (let i = 0; i < m.idx.length; i += 3) { const [a, c, d] = [m.idx[i], m.idx[i + 1], m.idx[i + 2]]; const P = (j) => [m.pos[3 * j], m.pos[3 * j + 1], m.pos[3 * j + 2]];
    const A = P(a), B = P(c), C = P(d); const e1 = B.map((v, k) => v - A[k]), e2 = C.map((v, k) => v - A[k]);
    const g = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const n = [0, 1, 2].map((k) => m.nor[3 * a + k] + m.nor[3 * c + k] + m.nor[3 * d + k]);
    if (g[0] * n[0] + g[1] * n[1] + g[2] * n[2] < 0) bad++; }
  ok(bad === 0, b.id + ' CCW winding (' + bad + ' bad)');
}
const tesla = L.BOOK['my-inventions'].units, musk = L.BOOK['elon-musk'].units;
ok(musk.t / tesla.t > 4.5 && L.BOOK['elon-musk'].binding === 'hardcover' && L.BOOK['my-inventions'].binding === 'paperback', 'slim Tesla paperback vs thick Isaacson hardcover');
ok(L.BOOK.iliad.translator === 'Robert Fagles', 'Iliad credits Fagles');

// 2. shelf + sculptures
const sh = L.shelfMesh(); ok(near(sh.bounds.min[1], 0, 1e-6) && sh.dims.top > 0.09 && sh.dims.top < 0.12, 'shelf on desk, standing surface ' + sh.dims.top.toFixed(3));
for (const k of ['thinker', 'sisyphus']) {
  const t0 = Date.now(), m = L.sculptureMesh(k, { cell: 2.5 });
  const br = m.parts.find((p) => p.name === 'bronze');
  ok(br.count > 3000, k + ' polygonised (' + br.count / 3 + ' tris, ' + (Date.now() - t0) + ' ms in vm)');
  ok(m.bounds.max[0] <= L.BOOKEND.w / 2 * L.MM + 1e-6 && m.bounds.min[1] >= -1e-6, k + ' inside the base, on the desk');
  ok(m.proxies.length === 3, k + ' proxies');
  let fin = true; for (const v of m.pos) if (!isFinite(v)) fin = false; for (const v of m.nor) if (!isFinite(v)) fin = false; ok(fin, k + ' finite');
}
ok(L.bookendKinds('mixed', false).join() === 'thinker,sisyphus' && L.bookendKinds('mixed', true).join() === 'sisyphus,thinker' && L.bookendKinds('thinkers').join() === 'thinker,thinker' && L.bookendKinds('sisyphus').join() === 'sisyphus,sisyphus', 'bookend pairs');

// 3. state: A
const lib = L.createLibrary({ origin: { x: -2.4, z: -0.45, a: 0.1 } });
const det = (M) => M[0] * (M[5] * M[10] - M[6] * M[9]) - M[4] * (M[1] * M[10] - M[2] * M[9]) + M[8] * (M[1] * M[6] - M[2] * M[5]);
// default stack: every book supported, no overlaps in 3D
function valid3D(lib) {
  const M = lib.matrices(); let okAll = true;
  const ids = Object.keys(M);
  for (const id of ids) if (!near(det(M[id]), 1, 1e-4)) okAll = false;
  // re-evaluate each loose book at its pose: y must equal its support and it must be stable
  const P = lib.placed();
  for (const q of P) { const above = new Set(P.filter((o) => o.id !== q.id && o.pose.y >= q.pose.y - 1e-7).map((o) => o.id)); const r = lib.evaluate(q.id, q.pose.x, q.pose.z, q.pose.a, above); if (!r.valid || !near(r.pose.y, q.pose.y, 1e-5)) { okAll = false; console.log('  invalid', q.id, r.reason, r.pose.y, q.pose.y); } }
  return okAll;
}
ok(valid3D(lib), 'default stack: every book rests on its support, stable, rigid matrices');
ok(lib.check().a && lib.check().b, 'invariant at start');
const y0 = Object.fromEntries(Object.entries(lib.A.books).map(([k, v]) => [k, v.y]));
ok(near(y0['elon-musk'], 0) && y0['iliad'] > 0, 'largest volume at the bottom');
// pick from the middle → the rest settle
const p = lib.pick('fahrenheit-451'); ok(p.ok, 'pick middle');
ok(lib.A.books['my-inventions'].y < y0['my-inventions'] - 0.05, 'books above settle down when a middle book is lifted');
ok(valid3D(lib), 'settled pile valid');
// invalid drop: off the desk → returns to last valid pose
const W = (lx, lz) => { const o = lib.origin, c = Math.cos(o.a), s = Math.sin(o.a); return { x: o.x + lx * c + lz * s, z: o.z - lx * s + lz * c }; };
let pv = lib.moveTo(W(0, 0.75)); ok(pv.valid, 'moveTo valid spot (' + pv.reason + ')');
pv = lib.moveTo({ x: 99, z: 0 }); ok(!pv.valid && pv.reason === 'off-desk', 'off-desk invalid');
const f451Before = JSON.stringify(lib.A.books['fahrenheit-451'] || null);
let d = lib.drop(); ok(d.rejected && d.ok, 'invalid drop is rejected');
ok(JSON.stringify(lib.A.books['fahrenheit-451'] || null) === f451Before, 'rejected drop returns the book to where it was picked up');
d = lib.move('fahrenheit-451', W(0, 0.75)); ok(d.ok && !d.rejected, 'valid drop accepted');
const wp = lib.A.books['fahrenheit-451']; ok(wp && near(wp.y, 0), 'dropped on the desk (new pile)');
ok(valid3D(lib) && lib.check().a, 'after drop: valid, no dup/loss');
// stack on another book
const tw = (() => { const o = lib.origin, q = lib.A.books['fahrenheit-451']; const c = Math.cos(o.a), s = Math.sin(o.a); return { x: o.x + q.x * c + q.z * s, z: o.z - q.x * s + q.z * c }; })();
d = lib.move('nineteen-eighty-four', { x: tw.x + 0.01, z: tw.z }); ok(d.ok && !d.rejected && lib.A.books['nineteen-eighty-four'].y > 0.05, 'stack 1984 onto F451');
// unstable: centre of mass hanging off
pv = (lib.pick('into-the-wild'), lib.moveTo({ x: tw.x + 0.47, z: tw.z })); ok(!pv.valid && (pv.reason === 'unstable' || pv.reason.startsWith('blocked')), 'overhang rejected: ' + pv.reason); lib.cancel();
// split: lift the bottom of the new pile with what rests on it
d = lib.split('fahrenheit-451', W(-0.9, 0.6)); ok(d.ok && !d.rejected, 'split pile moves with carried books: ' + (d.reason || ''));
ok(Math.abs(lib.A.books['nineteen-eighty-four'].y - lib.A.books['fahrenheit-451'].y - L.BOOK['fahrenheit-451'].units.t) < 1e-5, 'carried book still on top after split');
ok(valid3D(lib) && lib.check().a, 'after split valid');
// rotate the held book
lib.pick('my-inventions'); const r1 = lib.rotateHeld(0.3); ok(r1 && near(lib.held.cand.a - lib.A.books['my-inventions'] ? 0 : 0, 0), 'rotateHeld returns preview'); lib.drop();
// undo / reset
const before = JSON.stringify(lib.A); lib.move('iliad', W(1.0, 0.8)); ok(lib.undo() && JSON.stringify(lib.A) === before, 'undo restores');
lib.reset(); ok(JSON.stringify(lib.A.books) === JSON.stringify(L._internal.defaultStack().books), 'reset to default');
// 4. B
lib.setLayout('b'); ok(lib.layout === 'b' && lib.B.shelf.length === 6, 'shelf has six');
let lay = lib.shelfLayout(lib.B.shelf);
for (let i = 1; i < lay.items.length; i++) { const a = lay.items[i - 1], b = lay.items[i]; ok(b.x0 >= a.x0 + a.t - 1e-9, 'no penetration on shelf ' + a.id + '/' + b.id); }
ok(lay.plateR - lay.items[5].x0 >= lay.items[5].t - 1e-9, 'last book inside right plate');
ok(lay.items[5].lean > 0 && lay.items[5].lean < 0.1, 'believable lean on the last book: ' + lay.items[5].lean.toFixed(3));
ok(lay.bookends.left.x < lay.items[0].x0 && lay.bookends.right.x > lay.plateR, 'bookends flank the books');
// remove from the middle and re-insert at index 0
lib.pick('fahrenheit-451'); ok(lib.B.shelf.length === 5, 'picked from shelf'); pv = lib.moveTo({ shelfIndex: 0 }); ok(pv.valid && pv.kind === 'shelf', 'shelf insert preview'); lib.drop();
ok(lib.B.shelf[0] === 'fahrenheit-451' && lib.check().b, 'inserted at index 0');
// shelf → desk → shelf
const o = lib.originB; d = lib.move('iliad', { x: o.x + 0.2, z: o.z + 0.7 }); ok(d.ok && !d.rejected && lib.B.loose.iliad && !lib.B.shelf.includes('iliad'), 'shelf → desk ' + (d.reason || ''));
ok(lib.check().b, 'B invariant with a loose book');
d = lib.insert('iliad', 2); ok(lib.B.shelf[2] === 'iliad' && !lib.B.loose.iliad, 'desk → shelf at index 2');
// empty shelf
for (const id of lib.B.shelf.slice()) lib.move(id, { x: o.x - 0.9 + Math.random() * 0.01, z: o.z + 0.75 });
ok(lib.check().b, 'B invariant while piling on desk');
const left = lib.B.shelf.length; lay = lib.shelfLayout([]); ok(lay.empty && Math.abs(lay.bookends.left.x + lay.bookends.right.x) < 1e-9, 'empty shelf: bookends centred as a pair');
ok(lib.B.shelf.length + Object.keys(lib.B.loose).length === 6, 'no book lost while emptying (' + left + ' left on shelf)');
// switching layouts keeps both arrangements
const sA = JSON.stringify(lib.A), sB = JSON.stringify(lib.B); lib.setLayout('a'); lib.setLayout('b'); ok(JSON.stringify(lib.A) === sA && JSON.stringify(lib.B) === sB, 'switching layouts keeps arrangements');
// switching while holding cancels cleanly
lib.setLayout('a'); lib.pick('iliad'); lib.setLayout('b'); ok(!lib.held && lib.check().a && lib.check().b, 'switch while holding: no dup, no loss');
// serialize / deserialize, plus a corrupted save that would duplicate a book
const ser = lib.serialize(); const lib2 = L.createLibrary(); const res = lib2.deserialize(JSON.stringify(ser));
ok(res.a && res.b && JSON.stringify(lib2.serialize().b) === JSON.stringify(ser.b), 'round-trip');
const badS = JSON.parse(JSON.stringify(ser)); badS.b.shelf.push(badS.b.shelf[0] || 'iliad'); const r3 = lib2.deserialize(badS); ok(r3.a && !r3.b && lib2.check().b, 'duplicated volume in a save is refused (B reset to default)');
// bookends
lib.setBookends('thinkers'); ok(lib.bookends().every((b) => b.kind === 'thinker'), 'two thinkers');
lib.setBookends('mixed', false); let be = lib.bookends(); ok(be[0].kind === 'thinker' && be[1].kind === 'sisyphus', 'mixed: thinker left');
lib.swapBookends(); be = lib.bookends(); ok(be[0].kind === 'sisyphus' && be[1].kind === 'thinker', 'swap');
ok(be.every((b) => near(det(b.matrix), 1, 1e-5)), 'bookends rotate, never mirror (det +1)');
ok(near(be[1].pose.a - be[0].pose.a, Math.PI, 1e-9), 'right bookend yawed by π');
// ray picking
lib.setLayout('b'); lib.reset('b'); const pr = lib.proxies().find((q) => q.id === 'iliad'); const c = [pr.m[12], pr.m[13], pr.m[14]];
const hit = lib.rayPick([c[0] + 0.0, c[1] + 0.0, c[2] + 3], [0, 0, -1]); ok(hit && hit.id === 'iliad', 'rayPick finds the Iliad spine: ' + JSON.stringify(hit));
// cameras
const cam = L.cameras(lib, 'iliad'); ok(cam.libraryA && cam.libraryB && cam.bookInspect, 'camera poses');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
