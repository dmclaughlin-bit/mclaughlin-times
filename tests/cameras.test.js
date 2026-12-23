const vm = require("vm"), fs = require("fs"), assert = require("assert");
const src = fs.readFileSync(require("path").join(__dirname, "..", "desk-cameras.js"), "utf8");
function mkLS() { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m }; }
const ls = mkLS();
const ctx = { localStorage: ls, innerWidth: 1440, innerHeight: 900, console }; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(src, ctx);
const C = ctx.DeskCameras; let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
// classes
const cls = (w, h) => C.viewportClass(w, h);
ok(cls(1920, 1080) === "desktop", "desktop"); ok(cls(1440, 900) === "laptop", "laptop 1440"); ok(cls(1280, 800) === "laptop", "laptop 1280");
ok(cls(1180, 820) === "tablet", "ipad land"); ok(cls(820, 1180) === "tablet", "ipad port"); ok(cls(390, 844) === "phone-portrait", "phone p");
ok(cls(844, 390) === "phone-landscape", "phone l"); ok(cls(932, 430) === "phone-landscape", "phone l max"); ok(cls(2560, 1440) === "desktop", "big");
ok(C.currentClass() === "laptop", "current");
// validation
const P = { eye: [0, 2, 4], target: [0, 0.1, 0], up: [0, 1, 0], fov: 0.52 };
ok(C.validatePose(P).ok, "valid");
ok(!C.validatePose({ ...P, fov: 30 }).ok, "fov degrees rejected");
ok(!C.validatePose({ ...P, eye: [0, 0.1, 0] }).ok, "coincide");
ok(!C.validatePose({ ...P, eye: [0, NaN, 1] }).ok, "nan");
ok(!C.validatePose({ ...P, eye: [0, 5, 0], target: [0, 0, 0] }).ok, "up parallel");
ok(C.validatePose({ eye: [0, 2, 4], target: [0, 0, 0], fov: 0.5 }).ok, "up optional");
// set/get/fallback
ok(C.get("desk", "laptop") === null, "empty");
ok(C.set("desk", "desktop", P).ok, "set");
ok(C.get("desk", "desktop").eye[1] === 2, "get");
ok(C.get("desk", "laptop").eye[1] === 2, "laptop borrows desktop");
ok(C.get("desk", "laptop", { fallback: false }) === null, "exact");
ok(C.get("desk", "phone-portrait") === null, "phone no borrow");
ok(C.resolve("desk", "laptop").cls === "desktop", "resolve");
ok(!C.set("desk", "desktop", { ...P, fov: 9 }).ok, "invalid set");
ok(C.get("desk", "desktop").fov === 0.52, "invalid set doesn't change");
assert.throws(() => C.set("nope", "desktop", P)); n++;
// history kept on replace
C.set("desk", "desktop", { ...P, eye: [1, 2, 4] });
ok(C.history("desk", "desktop").length === 1 && C.history("desk", "desktop")[0].pose.eye[0] === 0, "history");
ok(C.set("desk", "desktop", { ...P, eye: [1, 2, 4] }).unchanged, "dedupe");
ok(C.restore("desk", "desktop", 0).ok && C.get("desk", "desktop").eye[0] === 0, "restore");
// persistence
ok(JSON.parse(ls.getItem(C.KEY)).overrides.desk.desktop.eye[0] === 0, "persisted");
const C2 = C.createStore(ls); ok(C2.get("desk", "desktop").eye[0] === 0, "reload from storage");
// clear (reset) keeps history
ok(C.clear("desk", "desktop"), "clear"); ok(C.get("desk", "desktop") === null && C.get("desk", "laptop") === null, "cleared");
ok(C.history("desk", "desktop")[0].why === "reset", "reset in history");
// export / import
C.set("magazine", "laptop", P); C.set("diskD", "phone-portrait", { ...P, fov: 0.8 });
const ex = C.export(); const j = JSON.parse(ex); ok(j.format === "mag-desk-cameras" && j.overrides.diskD["phone-portrait"].fov === 0.8, "export");
const C3 = C.createStore(mkLS());
let r = C3.import(ex); ok(r.ok && r.imported === 2, "import ok");
r = C3.import("{bad"); ok(!r.ok, "bad json");
r = C3.import({ format: "other" }); ok(!r.ok, "wrong format");
r = C3.import({ overrides: { desk: { laptop: { ...P, fov: 99 } }, bogus: {} } }); ok(!r.ok && r.rejected.length === 2, "all invalid -> nothing");
ok(C3.list().length === 2, "unchanged after invalid import");
r = C3.import({ overrides: { desk: { laptop: P, tv: P } } }); ok(r.ok && r.imported === 1 && r.rejected[0].cls === "tv", "partial import reports");
ok(C3.list().length === 3, "merge keeps others");
r = C3.import({ overrides: { flipA: { tablet: P } } }, { mode: "replace" }); ok(r.ok && C3.list().length === 1, "replace");
ok(C3.history("desk", "laptop").length === 1, "replace keeps history");
// session
const s = C3.session("libraryA", "tablet", P);
ok(!s.dirty, "clean"); s.update(C.math.orbit(P, 0.2, 0)); ok(s.dirty, "dirty");
ok(C3.get("libraryA", "tablet") === null, "draft not saved"); s.cancel(); ok(!s.dirty, "cancel");
s.update(C.math.dolly(P, 0.5)); ok(s.save().ok && C3.get("libraryA", "tablet"), "save");
s.reset(); ok(C3.get("libraryA", "tablet") === null, "reset");
// corrupt storage tolerated
const bad = mkLS(); bad.setItem(C.KEY, "{oops"); const C4 = C.createStore(bad); ok(C4.list().length === 0, "corrupt ignored");
// math
const o = C.math.toOrbit(P); const back = C.math.fromOrbit(P.target, o, P.fov);
ok(back.eye.every((v, i) => Math.abs(v - P.eye[i]) < 1e-9), "orbit roundtrip");
const pd = C.math.dolly(P, 2); ok(Math.abs(C.math.toOrbit(pd).dist - 2 * o.dist) < 1e-9, "dolly");
const pp = C.math.pan(P, 1, 0); ok(Math.abs(pp.eye[0] - 1) < 1e-9 && Math.abs(pp.target[0] - 1) < 1e-9, "pan right is +x");
// defaults: all views valid, framed
for (const v of C.VIEWS) for (const asp of [16 / 9, 1.6, 0.46, 2.1]) {
  const d = C.defaults(v, { aspect: asp }); const val = C.validatePose(d);
  ok(val.ok, v + " default valid " + (val.error || ""));
}
const dk = C.defaults("desk", { aspect: 1.6 });
for (const q of [[-3.68, 0, 1], [0.34, 0.99, -0.46], [-0.27, 0, 0.86]]) { const pr = C.math.project(dk, q, 1.6); ok(Math.abs(pr[0]) <= 0.9 && Math.abs(pr[1]) <= 0.9, "desk frames " + q); }
const pb = C.defaults("playback", { aspect: 16 / 9 }); const lft = C.math.project(pb, [-0.75, 0.57, 0.3], 16 / 9), rgt = C.math.project(pb, [0.21, 0.57, 0.3], 16 / 9);
ok(Math.abs(rgt[0] - lft[0]) / 2 > 0.7 && Math.abs(rgt[0] - lft[0]) / 2 < 0.9, "playback fills ~80% width: " + ((rgt[0] - lft[0]) / 2).toFixed(2));
const dd = C.defaults("diskD", { aspect: 1.6 }); console.log("diskD dist", Math.hypot(...dd.eye.map((v, i) => v - dd.target[i])).toFixed(3));
const table = {}; for (const v of C.VIEWS) { const d = C.defaults(v, { aspect: 1.6 }); const or = C.math.toOrbit(d); table[v] = { eye: d.eye.map((x) => +x.toFixed(2)), target: d.target.map((x) => +x.toFixed(2)), fovDeg: +(d.fov * 180 / Math.PI).toFixed(1), azDeg: +(or.az * 180 / Math.PI).toFixed(0), elDeg: +(or.el * 180 / Math.PI).toFixed(0), dist: +or.dist.toFixed(2) }; }
fs.writeFileSync(__dirname + "/defaults-table.json", JSON.stringify(table, null, 1));
console.log("PASS", n, "assertions");
