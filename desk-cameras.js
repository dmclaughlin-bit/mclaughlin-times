// The McLaughlin Times · desk camera presets (window.DeskCameras). Rendering workstream.
//
// The owner's camera overrides, per view and per viewport class, kept in localStorage. desk.js
// owns its computed default poses and never has them mutated here: it asks `get(view, cls)` and
// falls back to its own default when that returns null. `defaults(view, anchors)` offers composed
// defaults relative to the desk's anchors that desk.js may adopt.
//
// A pose is {eye:[x,y,z], target:[x,y,z], up:[0,1,0], fov (radians, vertical)}.
// Plain script, no dependencies; loadable in node via vm (pass a localStorage stand-in or none).
(function (root) {
  "use strict";
  const VIEWS = ["welcome", "desk", "magazine", "flipA", "flipB", "libraryA", "libraryB", "bookInspect", "bookRead",
    "diskA", "diskB", "diskC", "diskD", "diskE", "diskF", "insertion", "playback", "ejection"];
  const CLASSES = ["desktop", "laptop", "tablet", "phone-portrait", "phone-landscape"];
  const KEY = "mag-desk-cameras-v1";
  const FORMAT = "mag-desk-cameras";
  const HISTORY_MAX = 12;
  const FOV_MIN = (5 * Math.PI) / 180, FOV_MAX = (120 * Math.PI) / 180, LIMIT = 200;

  /* ---------- vector helpers ---------- */
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const scl = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = (a) => Math.hypot(a[0], a[1], a[2]);
  const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const r4 = (x) => Math.round(x * 1e4) / 1e4;
  const isVec3 = (v) => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === "number" && Number.isFinite(x) && Math.abs(x) <= LIMIT);

  /* ---------- viewport classes ---------- */
  // By CSS size and aspect. Phones: the short side under ~600 px. Tablets: medium sizes or squarer
  // aspects (an iPad either way round). Laptops: up to ~1680 px wide. Desktops: larger.
  function viewportClass(w, h) {
    w = Math.max(1, +w || 0); h = Math.max(1, +h || 0);
    const short = Math.min(w, h), long = Math.max(w, h), aspect = w / h;
    if (short < 600 && long < 1000) return h >= w ? "phone-portrait" : "phone-landscape";
    if (h > w) return "tablet";
    if (w < 1100 || (long <= 1400 && aspect < 1.5)) return "tablet";
    if (w <= 1680) return "laptop";
    return "desktop";
  }
  // Which other classes may lend an override when a class has none (similar framing only).
  const FALLBACK = {
    desktop: ["laptop"], laptop: ["desktop"], tablet: [], "phone-portrait": [], "phone-landscape": [],
  };

  /* ---------- pose validation ---------- */
  function validatePose(p) {
    if (!p || typeof p !== "object") return { ok: false, error: "not an object" };
    if (!isVec3(p.eye)) return { ok: false, error: "eye must be three finite numbers within ±" + LIMIT };
    if (!isVec3(p.target)) return { ok: false, error: "target must be three finite numbers within ±" + LIMIT };
    const up = p.up === undefined ? [0, 1, 0] : p.up;
    if (!isVec3(up) || len(up) < 1e-6) return { ok: false, error: "up must be a non-zero vector" };
    const fov = p.fov;
    if (typeof fov !== "number" || !Number.isFinite(fov) || fov < FOV_MIN || fov > FOV_MAX) return { ok: false, error: "fov must be in radians, 5°–120°" };
    const d = sub(p.target, p.eye);
    if (len(d) < 1e-3) return { ok: false, error: "eye and target coincide" };
    if (len(cross(norm(d), norm(up))) < 1e-4) return { ok: false, error: "up is parallel to the view direction" };
    return { ok: true, pose: { eye: p.eye.map(r4), target: p.target.map(r4), up: norm(up).map(r4), fov: r4(fov) } };
  }
  const samePose = (a, b) => !!a && !!b && ["eye", "target", "up"].every((k) => a[k].every((x, i) => Math.abs(x - b[k][i]) < 1e-4)) && Math.abs(a.fov - b.fov) < 1e-4;
  const clone = (p) => (p ? { eye: p.eye.slice(), target: p.target.slice(), up: p.up.slice(), fov: p.fov } : null);

  /* ---------- the store ---------- */
  function createStore(storage) {
    let data = { version: 1, overrides: {}, history: {} };
    const listeners = new Set();
    const st = storage === undefined ? (typeof root.localStorage !== "undefined" ? safeStorage(root) : null) : storage;
    load();
    function safeStorage(r) { try { return r.localStorage; } catch (_) { return null; } }
    function load() {
      if (!st) return;
      try {
        const raw = st.getItem(KEY);
        if (!raw) return;
        const j = JSON.parse(raw);
        const res = sanitize(j && j.overrides);
        data.overrides = res.overrides;
        data.history = sanitizeHistory(j && j.history);
      } catch (_) { /* a damaged entry is ignored, never thrown into the page */ }
    }
    function persist() {
      if (!st) return false;
      try { st.setItem(KEY, JSON.stringify(data)); return true; } catch (_) { return false; }
    }
    function emit(ev) { listeners.forEach((fn) => { try { fn(ev); } catch (_) { /* a listener's problem */ } }); }
    function pushHistory(view, cls, pose, why) {
      if (!pose) return;
      const k = view + "|" + cls;
      const h = data.history[k] || (data.history[k] = []);
      if (h.length && samePose(h[0].pose, pose)) return;
      h.unshift({ pose: clone(pose), at: new Date().toISOString(), why });
      if (h.length > HISTORY_MAX) h.length = HISTORY_MAX;
    }
    const checkView = (v) => { if (!VIEWS.includes(v)) throw new Error("DeskCameras: unknown view " + v); };
    const checkCls = (c) => { if (!CLASSES.includes(c)) throw new Error("DeskCameras: unknown viewport class " + c); };

    const api = {
      VIEWS: VIEWS.slice(), CLASSES: CLASSES.slice(), KEY,
      viewportClass,
      validatePose,
      // The owner's override for a view in a viewport class, or null. With fallback (default true)
      // a laptop may borrow the desktop override and vice versa; phones and tablets never borrow.
      get(view, cls, opts) {
        cls = cls || currentClass();
        const ov = data.overrides[view];
        if (!ov) return null;
        if (ov[cls]) return clone(ov[cls]);
        if (opts && opts.fallback === false) return null;
        for (const c of FALLBACK[cls] || []) if (ov[c]) return clone(ov[c]);
        return null;
      },
      // Where a pose came from: {pose, cls (the class whose override applies) } or null.
      resolve(view, cls) {
        cls = cls || currentClass();
        const ov = data.overrides[view];
        if (!ov) return null;
        if (ov[cls]) return { pose: clone(ov[cls]), cls };
        for (const c of FALLBACK[cls] || []) if (ov[c]) return { pose: clone(ov[c]), cls: c };
        return null;
      },
      has(view, cls) { const ov = data.overrides[view]; return !!(ov && ov[cls || currentClass()]); },
      // Save an override. The previous override (if any) goes into that view's history first, so
      // an earlier preset is never lost. Returns {ok, pose} or {ok:false, error}.
      set(view, cls, pose) {
        checkView(view); cls = cls || currentClass(); checkCls(cls);
        const v = validatePose(pose);
        if (!v.ok) return v;
        const ov = data.overrides[view] || (data.overrides[view] = {});
        if (samePose(ov[cls], v.pose)) return { ok: true, pose: clone(v.pose), unchanged: true };
        pushHistory(view, cls, ov[cls], "replaced");
        ov[cls] = v.pose;
        const saved = persist();
        emit({ type: "set", view, cls, pose: clone(v.pose) });
        return { ok: true, pose: clone(v.pose), persisted: saved };
      },
      // Remove an override (back to desk.js's default). It is kept in history and can be restored.
      clear(view, cls) {
        checkView(view); cls = cls || currentClass(); checkCls(cls);
        const ov = data.overrides[view];
        if (!ov || !ov[cls]) return false;
        pushHistory(view, cls, ov[cls], "reset");
        delete ov[cls];
        if (!Object.keys(ov).length) delete data.overrides[view];
        persist(); emit({ type: "clear", view, cls });
        return true;
      },
      // Earlier presets for a view and class, newest first: [{pose, at, why}].
      history(view, cls) { return (data.history[view + "|" + (cls || currentClass())] || []).map((h) => ({ pose: clone(h.pose), at: h.at, why: h.why })); },
      restore(view, cls, index) {
        const h = api.history(view, cls)[index | 0];
        return h ? api.set(view, cls, h.pose) : { ok: false, error: "no such history entry" };
      },
      list() {
        const out = [];
        for (const v of VIEWS) for (const c of CLASSES) if (data.overrides[v] && data.overrides[v][c]) out.push({ view: v, cls: c, pose: clone(data.overrides[v][c]) });
        return out;
      },
      // JSON text of every override (and, with {history:true}, the history too).
      export(opts) {
        const o = { format: FORMAT, version: 1, exported: new Date().toISOString(), overrides: JSON.parse(JSON.stringify(data.overrides)) };
        if (opts && opts.history) o.history = JSON.parse(JSON.stringify(data.history));
        return JSON.stringify(o, null, 2);
      },
      // Import JSON text or an object. mode 'merge' (default) keeps overrides not in the file;
      // 'replace' clears the others first (still into history). Nothing changes unless at least
      // one pose is valid; invalid entries are reported, never half-applied.
      import(input, opts) {
        const mode = (opts && opts.mode) || "merge";
        let j = input;
        if (typeof input === "string") { try { j = JSON.parse(input); } catch (e) { return { ok: false, error: "not valid JSON", imported: 0, rejected: [] }; } }
        if (!j || typeof j !== "object") return { ok: false, error: "empty file", imported: 0, rejected: [] };
        if (j.format !== undefined && j.format !== FORMAT) return { ok: false, error: "not a camera preset file (format " + j.format + ")", imported: 0, rejected: [] };
        const res = sanitize(j.overrides !== undefined ? j.overrides : j);
        if (!res.count) return { ok: false, error: res.rejected.length ? "no valid poses" : "no poses in the file", imported: 0, rejected: res.rejected };
        if (mode === "replace") for (const v in data.overrides) for (const c in data.overrides[v]) pushHistory(v, c, data.overrides[v][c], "import-replace");
        if (mode === "replace") data.overrides = {};
        for (const v in res.overrides) for (const c in res.overrides[v]) {
          const ov = data.overrides[v] || (data.overrides[v] = {});
          if (!samePose(ov[c], res.overrides[v][c])) pushHistory(v, c, ov[c], "import");
          ov[c] = res.overrides[v][c];
        }
        if (j.history) { const hh = sanitizeHistory(j.history); for (const k in hh) if (!data.history[k]) data.history[k] = hh[k]; }
        persist(); emit({ type: "import", mode, count: res.count });
        return { ok: true, imported: res.count, rejected: res.rejected };
      },
      // Drop every override (each goes to history first).
      clearAll() {
        for (const v in data.overrides) for (const c in data.overrides[v]) pushHistory(v, c, data.overrides[v][c], "reset-all");
        data.overrides = {}; persist(); emit({ type: "clearAll" });
      },
      reload() { data = { version: 1, overrides: {}, history: {} }; load(); emit({ type: "reload" }); },
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },

      /* An edit session with Save / Cancel / Reset semantics, independent of any UI:
         const s = DeskCameras.session(view, cls, startPose); s.update(p) (draft only); s.save() writes;
         s.cancel() returns the pose to restore; s.reset() clears the override and returns null
         (desk.js then uses its default). */
      session(view, cls, startPose) {
        checkView(view); cls = cls || currentClass(); checkCls(cls);
        const v0 = validatePose(startPose);
        const original = v0.ok ? v0.pose : null;
        let draft = clone(original), dirty = false;
        return {
          view, cls,
          get draft() { return clone(draft); }, get dirty() { return dirty; }, get original() { return clone(original); },
          update(p) { const v = validatePose(p); if (!v.ok) return v; draft = v.pose; dirty = !samePose(draft, original); return { ok: true, pose: clone(draft) }; },
          save() { if (!draft) return { ok: false, error: "nothing to save" }; const r = api.set(view, cls, draft); if (r.ok) dirty = false; return r; },
          cancel() { draft = clone(original); dirty = false; return clone(original); },
          reset() { api.clear(view, cls); draft = null; dirty = false; return null; },
        };
      },
      math: null,     // filled below
      defaults: null, // filled below
    };
    function currentClass() {
      const w = root.innerWidth || 1440, h = root.innerHeight || 900;
      return viewportClass(w, h);
    }
    api.currentClass = currentClass;
    return api;
  }
  function sanitize(ov) {
    const out = {}, rejected = [];
    let count = 0;
    if (!ov || typeof ov !== "object") return { overrides: out, rejected, count };
    for (const v of Object.keys(ov)) {
      if (!VIEWS.includes(v)) { rejected.push({ view: v, error: "unknown view" }); continue; }
      const byCls = ov[v];
      if (!byCls || typeof byCls !== "object") { rejected.push({ view: v, error: "not an object" }); continue; }
      for (const c of Object.keys(byCls)) {
        if (!CLASSES.includes(c)) { rejected.push({ view: v, cls: c, error: "unknown viewport class" }); continue; }
        const r = validatePose(byCls[c]);
        if (!r.ok) { rejected.push({ view: v, cls: c, error: r.error }); continue; }
        (out[v] || (out[v] = {}))[c] = r.pose; count++;
      }
    }
    return { overrides: out, rejected, count };
  }
  function sanitizeHistory(h) {
    const out = {};
    if (!h || typeof h !== "object") return out;
    for (const k of Object.keys(h)) {
      const [v, c] = k.split("|");
      if (!VIEWS.includes(v) || !CLASSES.includes(c) || !Array.isArray(h[k])) continue;
      const list = h[k].map((e) => e && validatePose(e.pose)).map((r, i) => (r && r.ok ? { pose: r.pose, at: String(h[k][i].at || ""), why: String(h[k][i].why || "") } : null)).filter(Boolean).slice(0, HISTORY_MAX);
      if (list.length) out[k] = list;
    }
    return out;
  }

  /* ---------- pose math for editors (pure) ---------- */
  const math = {
    // Spherical description around the target: az (0 = camera on +z, positive toward +x),
    // el (0 = level, π/2 = straight down), dist.
    toOrbit(p) {
      const d = sub(p.eye, p.target), r = len(d) || 1e-6;
      return { az: Math.atan2(d[0], d[2]), el: Math.asin(clamp(d[1] / r, -1, 1)), dist: r };
    },
    fromOrbit(target, o, fov, up) {
      const ce = Math.cos(o.el);
      const eye = add(target, scl([Math.sin(o.az) * ce, Math.sin(o.el), Math.cos(o.az) * ce], o.dist));
      return { eye, target: target.slice(), up: (up || [0, 1, 0]).slice(), fov };
    },
    orbit(p, dAz, dEl) {
      const o = math.toOrbit(p);
      o.az += dAz || 0; o.el = clamp(o.el + (dEl || 0), -1.2, 1.5607);
      return math.fromOrbit(p.target, o, p.fov, p.up);
    },
    // Move eye and target together in the picture plane (dx right, dy up), in scene units.
    pan(p, dx, dy) {
      const f = norm(sub(p.target, p.eye)), r = norm(cross(f, p.up || [0, 1, 0])), u = cross(r, f);
      const m = add(scl(r, dx || 0), scl(u, dy || 0));
      return { eye: add(p.eye, m), target: add(p.target, m), up: (p.up || [0, 1, 0]).slice(), fov: p.fov };
    },
    // Dolly toward (factor < 1) or away from (factor > 1) the target.
    dolly(p, factor) {
      const o = math.toOrbit(p); o.dist = clamp(o.dist * factor, 0.05, 60);
      return math.fromOrbit(p.target, o, p.fov, p.up);
    },
    withFov(p, fov) { return { eye: p.eye.slice(), target: p.target.slice(), up: (p.up || [0, 1, 0]).slice(), fov: clamp(fov, FOV_MIN, FOV_MAX) }; },
    // The distance at which a camera looking along `dir` at `target` fits every point in the
    // frame (|ndc| < margin), for a vertical fov and aspect.
    fitDistance(points, target, dir, fov, aspect, margin) {
      margin = margin || 0.86;
      const f = norm(scl(dir, -1)), r = norm(cross(f, [0, 1, 0])), u = cross(r, f);
      const t = Math.tan(fov / 2);
      let best = 0.1;
      for (const q of points) {
        const v = sub(q, target);
        const x = dot(v, r), y = dot(v, u), z = dot(v, f);          // z: toward the eye is negative
        // eye at target - f*d: depth = d + z; need |x|/(depth*t*aspect) < m and |y|/(depth*t) < m
        const need = Math.max(Math.abs(x) / (t * aspect * margin), Math.abs(y) / (t * margin)) - z;
        best = Math.max(best, need);
      }
      return best;
    },
    project(p, q, aspect) {
      const f = norm(sub(p.target, p.eye)), r = norm(cross(f, p.up || [0, 1, 0])), u = cross(r, f);
      const v = sub(q, p.eye), z = dot(v, f), t = Math.tan(p.fov / 2);
      return [dot(v, r) / (z * t * aspect), dot(v, u) / (z * t), z];
    },
  };

  /* ---------- composed defaults ----------
     defaults(view, anchors) → pose. Anchors (all optional; contract defaults fill the gaps):
       aspect                    viewport aspect (w/h), default 16/10
       mac {x,z,a}               chassis frame (default origin); chassis-local anchors below
       screen {x0,x1,y0,y1,z}    usable glass (chassis-local), slot {x,y,z} drive mouth
       bounds [[lo],[hi]]        chassis bounds (chassis-local)
       holder {x,z,a}            disk case origin (bottom-front-centre; disks stand along −z)
       mag {x,z,a,w,l,t}         closed magazine centre; it opens toward −x
       library {x,z,a,w,d,h}     stack A centre + footprint (w along x, d along z, h tall)
       shelf {x,z,a,w,d,h}       shelf B centre + size
       lamp {x,z,h}              lamp base and height
       book {pos:[x,y,z], w, l}  the inspected/reading book's centre and size (its lifted pose)
       disk {pos:[x,y,z]}        the front disk's label centre (the browsing close-up)
     Poses are composed through the lens: the desk reveal explains the whole scene from a calm,
     elevated front view; reading is nearly perpendicular; the binding and sculptures get a small
     three-quarter; disk type is front-facing and close; video is seated and near-frontal. */
  const D = {
    mac: { x: 0, z: 0, a: 0 },
    screen: { x0: -0.75, x1: 0.21, y0: 0.3, y1: 0.84, z: 0.3 },
    slot: { x: 0.02, y: 0.16, z: 0.318 },
    bounds: [[-0.88, 0, -0.46], [0.34, 0.99, 0.33]],
    holder: { x: -1.6, z: 0.36, a: 0.2 },
    mag: { x: -2.75, z: 0.6, a: 0.06, w: 0.62, l: 0.805, t: 0.016 },
    library: { x: -2.75, z: -0.55, a: 0.12, w: 0.85, d: 0.6, h: 0.55 },
    shelf: { x: -2.75, z: -0.6, a: 0.0, w: 1.4, d: 0.42, h: 0.8 },
    lamp: { x: 1.05, z: -0.15, h: 0.75 },
  };
  // Local (x, y, z) in a frame {x, z, a} → world; positive a turns +x toward −z.
  function frame(F, p) {
    const c = Math.cos(F.a || 0), s = Math.sin(F.a || 0);
    return [F.x + p[0] * c + p[2] * s, p[1], F.z - p[0] * s + p[2] * c];
  }
  const fdir = (F, d) => { const c = Math.cos(F.a || 0), s = Math.sin(F.a || 0); return [d[0] * c + d[2] * s, d[1], -d[0] * s + d[2] * c]; };
  function orbitDir(az, el) { const ce = Math.cos(el); return [Math.sin(az) * ce, Math.sin(el), Math.cos(az) * ce]; }
  function fitted(points, target, az, el, fov, aspect, margin) {
    const dir = orbitDir(az, el);
    const d = math.fitDistance(points, target, dir, fov, aspect, margin);
    return { eye: add(target, scl(dir, d)), target: target.slice(), up: [0, 1, 0], fov };
  }
  const deg = (x) => (x * Math.PI) / 180;
  function boxPts(F, lo, hi) {
    const out = [];
    for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) out.push(frame(F, [x, y, z]));
    return out;
  }
  function defaults(view, anchors) {
    const A = Object.assign({}, D, anchors || {});
    const aspect = A.aspect || 1.6;
    const narrow = aspect < 1;                          // portrait: widen the lens a little
    const mac = A.mac, B = A.bounds, M = A.mag, H = A.holder;
    const macPts = boxPts(mac, [B[0][0], 0, B[0][2]], [B[1][0], B[1][1], 0.86]);   // incl. keyboard
    const magPts = boxPts(M, [-1.5 * M.w, 0, -M.l / 2], [M.w / 2, 0.03, M.l / 2]);
    const holderPts = boxPts(H, [-0.2, 0, -0.32], [0.2, 0.4, 0.04]);
    const L = A.library, libPts = boxPts(L, [-L.w / 2, 0, -L.d / 2], [L.w / 2, L.h, L.d / 2]);
    const lampPts = [[A.lamp.x - 0.15, 0, A.lamp.z - 0.15], [A.lamp.x + 0.15, A.lamp.h, A.lamp.z + 0.15]];
    const all = macPts.concat(magPts, holderPts, libPts, lampPts);
    const centre = (pts) => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; pts.forEach((p) => p.forEach((v, i) => { lo[i] = Math.min(lo[i], v); hi[i] = Math.max(hi[i], v); })); return [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2]; };
    const S = A.screen;
    const screenC = frame(mac, [(S.x0 + S.x1) / 2, (S.y0 + S.y1) / 2, S.z]);
    const slotW = frame(mac, [A.slot.x, A.slot.y, A.slot.z]);
    const fovN = narrow ? deg(48) : deg(30);
    switch (view) {
      case "desk": {
        // The reveal: elevated front view, a touch from the right so the lamp side opens up,
        // every object in frame with a calm margin; the horizon stays level.
        const t = centre(all); t[1] = 0.12;
        return fitted(all, t, deg(4), deg(34), fovN, aspect, 0.88);
      }
      case "welcome": {
        // Further back and lower, the desk in the bottom third under the masthead: aim above it.
        const p = fitted(all, (() => { const t = centre(all); t[1] = 0.12; return t; })(), deg(2), deg(22), narrow ? deg(44) : deg(28), aspect, 0.86);
        const o = math.toOrbit(p); o.dist *= 1.35;
        const q = math.fromOrbit(p.target, o, p.fov);
        return math.pan(q, 0, o.dist * Math.tan(p.fov / 2) * 0.42);
      }
      case "magazine": {
        // Nearly perpendicular over the open spread (it opens toward −x), the top of the page
        // away from the viewer; a slight forward tilt keeps it reading as a desk, not a scan.
        const c = frame(M, [-M.w / 2, M.t, 0]);
        const pts = boxPts(M, [-1.5 * M.w, 0, -M.l / 2], [M.w / 2, 0.02, M.l / 2]);
        return fitted(pts, c, -(M.a || 0), deg(78), narrow ? deg(40) : deg(26), aspect, 0.92);
      }
      case "flipA": case "flipB": {
        // The whole-magazine turn (A) and the leaf turns (B): a three-quarter over the closed
        // magazine with room above it for the lifting cover.
        const c = frame(M, [view === "flipA" ? 0 : -M.w / 2, 0.06, 0]);
        const pts = boxPts(M, [view === "flipA" ? -M.w * 1.1 : -1.5 * M.w, 0, -M.l / 2], [M.w / 2, view === "flipA" ? M.w * 0.6 : 0.25, M.l / 2]);
        return fitted(pts, c, deg(view === "flipA" ? 18 : 10), deg(52), fovN, aspect, 0.86);
      }
      case "libraryA": {
        // The loose stack: a small three-quarter from the front right, low enough to read spines.
        const c = frame(L, [0, L.h * 0.42, 0]);
        return fitted(libPts, c, (L.a || 0) + deg(16), deg(24), narrow ? deg(40) : deg(28), aspect, 0.8);
      }
      case "libraryB": {
        // The shelf: front-on with a slight lift, spines and both bookends square to the lens.
        const Sh = A.shelf, pts = boxPts(Sh, [-Sh.w / 2, 0, -Sh.d / 2], [Sh.w / 2, Sh.h, Sh.d / 2]);
        const c = frame(Sh, [0, Sh.h * 0.45, 0]);
        return fitted(pts, c, (Sh.a || 0) + deg(6), deg(14), narrow ? deg(40) : deg(28), aspect, 0.84);
      }
      case "bookInspect": {
        // A small three-quarter on the lifted book: cover, spine and binding all visible.
        const b = A.book || {}, pos = b.pos || frame(L, [0, 0.35, 0.55]), w = b.w || 0.5, l = b.l || 0.76;
        const r = Math.hypot(w, l) / 2, pts = [add(pos, [-r, -r * 0.5, -r]), add(pos, [r, r * 0.5, r])];
        return fitted(pts, pos, deg(26), deg(28), narrow ? deg(36) : deg(24), aspect, 0.8);
      }
      case "bookRead": {
        // Nearly perpendicular over the open book, with the tilt of a reader leaning in.
        const b = A.book || {}, pos = b.pos || frame(L, [0, 0.02, 0.9]), w = (b.w || 0.5) * 2, l = b.l || 0.76;
        const pts = [add(pos, [-w / 2, 0, -l / 2]), add(pos, [w / 2, 0, l / 2])];
        return fitted(pts, pos, 0, deg(70), narrow ? deg(40) : deg(26), aspect, 0.94);
      }
      case "insertion": {
        // The disk's flight from the case to the drive: a calm, wider three-quarter that holds
        // the case, keyboard and slot together, a little from the left of the flight.
        const pts = holderPts.concat([slotW, add(slotW, [0, 0.25, 0]), frame(mac, [-0.27, 0, 0.86]), frame(mac, [0.3, 0.3, 0.4])]);
        const c = centre(pts); c[1] = 0.18;
        return fitted(pts, c, -deg(12), deg(30), fovN, aspect, 0.86);
      }
      case "playback": {
        // Seated, near-frontal, eye a little above the screen's centre: the 16:9 glass fills
        // most of the width with the bezel visible; level horizon.
        const sw = Math.abs(S.x1 - S.x0), sh = Math.abs(S.y1 - S.y0);
        const fov = narrow ? deg(40) : deg(28);
        const fill = narrow ? 0.96 : 0.8;
        const d = Math.max(sw / (2 * Math.tan(fov / 2) * aspect * fill), sh / (2 * Math.tan(fov / 2) * 0.86));
        const n = fdir(mac, [0, 0, 1]);
        const eye = add(add(screenC, scl(n, d)), [0, d * 0.06, 0]);
        return { eye, target: add(screenC, [0, -0.005, 0]), up: [0, 1, 0], fov };
      }
      case "ejection": {
        // Pulled back and lower: the drive mouth and the dimming glass both in view.
        const pts = [frame(mac, [S.x0, S.y1, S.z]), frame(mac, [S.x1, S.y1, S.z]), frame(mac, [A.slot.x - 0.25, 0.1, 0.5]), frame(mac, [A.slot.x + 0.25, 0.1, 0.5])];
        const c = frame(mac, [(S.x0 + S.x1) / 2 + 0.05, 0.36, 0.3]);
        return fitted(pts, c, (mac.a ? -mac.a : 0) + deg(8), deg(12), fovN, aspect, 0.86);
      }
      default: {
        if (/^disk[A-F]$/.test(view)) return diskDefault(view.slice(4), A, aspect, narrow, H);
        return defaults("desk", anchors);
      }
    }
  }
  // Front-facing close-ups on the front disk's label, one per disk style, all nearly normal to
  // the label and slightly above so the next shutters stay visible.
  function diskDefault(mode, A, aspect, narrow, H) {
    const label = (A.disk && A.disk.pos) || frame(H, [0, 0.2, -0.02]);
    const style = {
      A: { az: 0, el: 9, fill: 0.36, fov: 24 },       // face-on, compact: square to the lens
      B: { az: -6, el: 18, fill: 0.34, fov: 24 },     // archive: a lifted record, a touch above
      C: { az: 4, el: 10, fill: 0.4, fov: 22 },       // film: the still leads, a little closer
      D: { az: 0, el: 12, fill: 0.4, fov: 24 },       // editorial: like a small front page
      E: { az: 0, el: 8, fill: 0.44, fov: 22 },       // type only: closest, flattest
      F: { az: 14, el: 22, fill: 0.3, fov: 26 },      // browse by touch: room for the neighbours' tabs
    }[mode] || { az: 0, el: 12, fill: 0.4, fov: 24 };
    const fov = deg(narrow ? style.fov + 14 : style.fov);
    const diskH = 0.334;                                // label face height incl. shutter
    const d = diskH / (2 * Math.tan(fov / 2) * (narrow ? Math.min(0.7, style.fill * 1.6) : style.fill * 1.15));
    const dir = fdir(H, orbitDir(deg(style.az), deg(style.el)));
    return { eye: add(label, scl(dir, d)), target: label.slice(), up: [0, 1, 0], fov };
  }

  const store = createStore();
  store.math = math;
  store.defaults = defaults;
  store.createStore = (storage) => { const s = createStore(storage); s.math = math; s.defaults = defaults; return s; };
  root.DeskCameras = store;
})(typeof window !== "undefined" ? window : globalThis);
