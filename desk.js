/*
 * The McLaughlin Times · the desk. After the last page, the magazine and the Macintosh share one
 * desk: one WebGL2 scene, one camera, one set of lights, one depth buffer, shadows and reflections.
 *
 *   magazine   a bound object (cover, page block with layered edges, spine, a slight bow), its
 *              cover sampled from the one live Ridgeline canvas (window.MagCover)
 *   disks      3.5" floppies (desk-objects.js), one per item on the screen, handwritten tape labels
 *              from a canvas atlas; they sift in an acrylic holder, lift out over its lip, go into
 *              the drive label up and shutter first, and eject back to the same item
 *   Mac        media/models/mac (converted from Mac.blend); its CRT shows the chosen item, and the
 *              live player / article card (screen.js) sits on the glass behind scanlines
 *
 * Arrival: app.js sends "magazine:handoff" with the closed cover's rectangle on screen. The camera
 * starts square over the desk magazine with its cover projected onto exactly that rectangle (lens
 * shift for any offset), then pulls back to the desk and turns to the screen. Leaving runs the
 * same move in reverse and hands the reader back to the paper at its cover.
 *
 * Coordinates: model units (the Mac is 1.0 tall), y up, the desk at y = 0, the Mac facing +z.
 */
(function () {
  "use strict";

  const MODEL = "media/models/peripherals";   // the keyboard, mouse and cable (tools/split-peripherals.mjs)
  const FOV = (30 * Math.PI) / 180;
  // Chassis anchors (chassis-local; replaced by mac-chassis.js's own at build). See docs/desk-contract.md.
  let SCREEN = { x0: -0.75, x1: 0.21, y0: 0.30, y1: 0.84, z: 0.300 };          // the usable 16:9 glass
  let SLOT = { x: 0.02, y: 0.16, z: 0.318, w: 0.345, h: 0.022 };               // the drive opening
  let CHASSIS_BOUNDS = [[-0.88, 0, -0.46], [0.34, 0.99, 0.33]];
  const SLIP = { x: 0.40, z: 0.14, a: -0.28, w: 0.27, l: 0.36 };                 // the paper slip, in the holder's frame
  /* Spatial plan (model units; the Mac body spans x −0.76…0.22, its keyboard to z 0.8, mouse to x 0.84):
     closed magazine  x −2.46…−1.84   (spine at −2.46; it opens to the LEFT, away from everything)
     open spread      x −3.08…−1.84   page-turn envelope rises over the spine only, ≤ 0.62 high
     clearance        0.64 from the cover's fore-edge to the holder, so the reading camera (straight
                      down from 1.93 above the page) keeps the holder and disks out of frame
     acrylic holder   x −1.20…−0.84, z 0.08…0.36, presenting disks to z ≈ 0.5
     disk path        from the holder front, over the keyboard at y > 0.3, into the slot at x −0.10
     Nothing moves to suit a view: the camera does the framing. */
  const MAG = { x: -2.75, z: 0.6, a: 0.06, w: 0.62, l: 0.805, t: 0.016 };  // the closed magazine (centre)
  const HOLDER = { x: -1.6, z: 0.36, a: 0.2 };                            // bottom-front-centre, turned to the viewer
  const MAC = { x: 0, z: 0, a: 0 };                                          // the Mac with its keyboard and mouse (one model)
  const LIB = { x: -3.0, z: -0.64, a: 0.05 };                                // the books and their bookends, rear left (centre)
  const macM = () => m4.pose([MAC.x, 0, MAC.z], MAC.a, 0);
  // ?arrange: drag the objects about the desk. An arrangement saved in this browser applies on
  // every visit (with or without ?arrange) until it is reset, so it can be tried for real.
  const ARRANGE = new URLSearchParams(location.search).has("arrange");
  const LAYOUT_KEY = "mag-desk-layout-v2";   // v2: the widescreen Mac
  // Disk modes A–F (MASTER.md §5): the front disk carries the whole preview on its label; the modes
  // change how the label is set and how the disks move. D (Editorial) is the default. None is final:
  // ?disk=a…f, or the last one chosen in the owner panel (?compare, or ?arrange). The old paper
  // versions (A/B/C slips) live only in git history (5ce00a9); no paper is drawn any more.
  const COMPARE = ARRANGE || new URLSearchParams(location.search).has("compare");
  const DISC_KEY = "mag-desk-disk-mode", DISC_CAMS_KEY = "mag-desk-disk-cams-v1";
  const DISC_NAMES = { a: "Face-on", b: "Archive", c: "Film", d: "Editorial", e: "Type only", f: "Browse by touch" };
  const PAPER_LIVE = false;
  let discovery = (() => {
    const q = new URLSearchParams(location.search).get("disk");
    if (/^[a-f]$/.test(q || "")) return q;
    try { const v = localStorage.getItem(DISC_KEY); if (/^[a-f]$/.test(v || "")) return v; } catch (_) { /* private mode */ }
    return "d";
  })();
  const discCams = (() => { try { const o = JSON.parse(localStorage.getItem(DISC_CAMS_KEY) || "{}"); return o && typeof o === "object" ? o : {}; } catch (_) { return {}; } })();
  const CAM_ZERO = { yaw: 0, pitch: 0, dist: 0, x: 0, y: 0 };
  const LAYOUT_OBJ = { magazine: MAG, holder: HOLDER, mac: MAC, library: LIB };
  const DEFAULT_LAYOUT = JSON.parse(JSON.stringify({ magazine: { x: MAG.x, z: MAG.z, a: MAG.a }, holder: HOLDER, mac: MAC, library: LIB }));
  // The owner's independent comparison choices (MASTER §8): each one is kept when another changes.
  const SEL_KEY = "mag-desk-selectors-v1", LIB_KEY = "mag-library-v1";
  const sel = (() => {
    const d = { library: "a", bookends: "mixed", bookendsSwap: false };
    try { const o = JSON.parse(localStorage.getItem(SEL_KEY) || "{}"); if (o && typeof o === "object") Object.assign(d, o); } catch (_) { /* defaults */ }
    const q = new URLSearchParams(location.search);
    if (/^[ab]$/.test(q.get("library") || "")) d.library = q.get("library");
    if (/^(mixed|thinkers|sisyphus)$/.test(q.get("bookends") || "")) d.bookends = q.get("bookends");
    if (!/^[ab]$/.test(d.library)) d.library = "a";
    if (!/^(mixed|thinkers|sisyphus)$/.test(d.bookends)) d.bookends = "mixed";
    d.bookendsSwap = !!d.bookendsSwap;
    return d;
  })();
  const saveSel = () => { try { localStorage.setItem(SEL_KEY, JSON.stringify(sel)); } catch (_) { /* private mode */ } };
  try {
    const saved = JSON.parse(localStorage.getItem(LAYOUT_KEY) || "null");
    if (saved) for (const k in LAYOUT_OBJ) for (const f of ["x", "z", "a"]) if (saved[k] && Number.isFinite(saved[k][f])) LAYOUT_OBJ[k][f] = saved[k][f];
  } catch (_) { /* a bad entry: keep the defaults */ }
  const DISK = { w: 0.32, l: 0.334, t: 0.0085 };
  const SHOWN = 12;                                                          // disks in the holder at once
  const INSET = 0.025;                                                       // live content inset from the glass
  const COVER_PAD = (1 - 0.75 / 0.77) / 2;                                   // 3:4 artwork on a 0.77 page
  const GROUPS = { all: "All", watch: "Watch", read: "Read", posts: "Posts" };
  const TYPE = { film: "FILM", video: "VIDEO", short: "SHORT", x: "POST", instagram: "POST", article: "READ" };
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- Small maths (column-major 4×4) ---------- */
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const scl = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const lerp = (a, b, t) => a + (b - a) * t;
  const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const m4 = {
    persp(f, a, n, fa) { const t = 1 / Math.tan(f / 2), r = 1 / (n - fa); return new Float32Array([t / a, 0, 0, 0, 0, t, 0, 0, 0, 0, (n + fa) * r, -1, 0, 0, 2 * n * fa * r, 0]); },
    look(e, c, u) {
      const z = norm(sub(e, c)), x = norm(cross(u, z)), y = cross(z, x);
      return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]);
    },
    mul(a, b) {
      const o = new Float32Array(16);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; }
      return o;
    },
    id() { return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); },
    // translate · rotateY(yaw) · rotateX(pitch)
    pose(t, yaw, pitch) {
      const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
      return new Float32Array([cy, 0, -sy, 0, sy * sp, cp, cy * sp, 0, sy * cp, -sp, cy * cp, 0, t[0], t[1], t[2], 1]);
    },
    point(M, p) { return [M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]]; },
    dir(M, p) { return [M[0] * p[0] + M[4] * p[1] + M[8] * p[2], M[1] * p[0] + M[5] * p[1] + M[9] * p[2], M[2] * p[0] + M[6] * p[1] + M[10] * p[2]]; },
  };
  const MIRROR = new Float32Array([1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

  /* ---------- DOM ---------- */
  const root = document.createElement("section");
  root.className = "desk";
  root.hidden = true;
  root.tabIndex = -1;
  root.setAttribute("aria-label", "The desk: the magazine, the disks and the Mac");
  root.innerHTML = `
    <canvas class="desk-gl" aria-hidden="true"></canvas>
    <div class="desk-screen" hidden><div class="desk-screen__content mac-screen-host"></div><div class="desk-glass"></div></div>
    <header class="desk-top">
      <span class="desk-mast">The McLaughlin Times</span><span class="desk-onscreen">On screen</span>
      <nav class="desk-filter" aria-label="Show">${Object.entries(GROUPS).map(([k, v]) => `<button type="button" data-g="${k}" aria-pressed="${k === "all"}">${v}</button>`).join("")}</nav>
      <nav class="desk-nav" aria-label="Go to">
        <button type="button" data-go="overview" title="The whole desk (Esc)">Desk</button><button type="button" data-go="paper" title="Read the paper">Paper</button><button type="button" data-go="library" title="The books">Books</button><button type="button" data-go="disks" title="The disks">Disks</button><button type="button" data-go="screen" title="The Mac">Mac</button>
      </nav>
    </header>
    <div class="desk-cap" aria-live="polite">
      <div class="desk-cap__fb"></div>
      <div class="desk-cap__status" hidden></div>
    </div>
    <div class="desk-count"><button type="button" class="desk-count__prev" aria-label="Previous disk">‹</button><span class="desk-count__n"></span><button type="button" class="desk-count__next" aria-label="Next disk">›</button></div>
    <div class="desk-actions">
      <button type="button" class="desk-load">Load disk <kbd>↵</kbd></button>
      <button type="button" class="desk-eject" hidden>Eject <kbd>↑</kbd></button>
      <button type="button" class="desk-expand" hidden>Expand</button>
    </div>
    <div class="desk-lib" hidden role="group" aria-label="The books">
      <span class="desk-lib__title" aria-live="polite"></span>
      <button type="button" class="desk-lib__read" hidden>Read <kbd>↵</kbd></button>
      <button type="button" class="desk-lib__undo">Undo</button>
      <button type="button" class="desk-lib__reset">Reset</button>
      <button type="button" class="desk-lib__back">Back <kbd>Esc</kbd></button>
    </div>
    <p class="desk-hint">Click the paper, the disks or the Mac · ← → sift · ↵ load · Esc back to the desk</p>
    <p class="desk-macnote" hidden>No disk in the drive. Choose one from the <button type="button" data-go2="disks">disks</button>.</p>
    <p class="desk-empty" hidden>Nothing to show here in this edition.</p>`;
  document.body.appendChild(root);
  const $ = (s) => root.querySelector(s);
  const canvas = $(".desk-gl"), screenEl = $(".desk-screen"), hostEl = $(".desk-screen__content");
  const cap = { fb: $(".desk-cap__fb"), status: $(".desk-cap__status") };
  const countEl = $(".desk-count"), countN = $(".desk-count__n");
  const btnLoad = $(".desk-load"), btnEject = $(".desk-eject"), btnExpand = $(".desk-expand");

  /* ---------- State ---------- */
  let gl = null, ready = false, open = false, raf = 0, lastT = 0, clock = 0;
  let all = [], items = [], group = "all", cur = 0;
  let model = null, prog = {}, quad = null, floppy = null, holder = null, magMesh = null;
  let coverTex = null, coverFrame = -1, coverFallback = null;
  let atlas = null, atlasTex = null, atlasVersion = -1;
  // The library: one Library (stack A or shelf B), a mesh and a printed cover per book, the shelf,
  // and the two sculptures (built once, lazily: each takes about a second).
  let lib = null, shelfVAO = null;
  // The hardware (desk-hardware.js): the keyboard (per-key travel), the wired mouse and its cable,
  // the Edison lamp with its rotary switch; the chassis's own power and eject buttons.
  const hw = { kb: null, mouse: null, cable: null, lamp: null, press: null, pressT: null, runs: null,
    mousePose: null, btn: { left: 0, right: 0 }, btnT: { left: 0, right: 0 }, chassisBtn: { power: 0, eject: 0 }, chassisBtnT: { power: 0, eject: 0 },
    lampOn: 1, lampT: 1, switchA: 0, wakeOn: false, wakeU: 0, sleepU: 0, A: null };
  let pw = { indicator: 0, dot: 0, line: 0, settle: 0, glow: 0, scalar: 0 };
  const bookGL = {};                 // id → { vao, tex, mats }
  const sculptGL = {};               // 'thinker' | 'sisyphus' → vao
  let inspectId = null, libKbd = 0, libDrag = null, libPreview = null;
  // On-disk labels (disk-label.js): a few high-resolution canvases for the front disk and its
  // neighbours, one atlas of small labels for the rest. Each GL texture is re-uploaded only when its
  // canvas's version changes.
  let labels = null;
  const labelTex = new Map();        // pool texture name ('hi0'…, 'lo') → { t, v }
  const disks = new Map();          // item id → disk (pooled: only the shown window has one)
  const cells = [];                 // atlas cell → item id (least recently used are recycled)
  const load = { s: 0, dir: 0, id: null };          // drive: 0 presented … 1 fully inserted
  // Where the camera is (or is going): the overview of the whole desk, the disks, or the Mac's
  // screen. Every move starts from wherever the camera actually is (a snapshot), so any place can
  // be reached from any other.
  const view = { to: "overview", from: null, t: 1 };
  let editing = false, previewPose = null;
  let pendingLoad = null, mounted = false, chassis = null, slipMesh = null, slipTex = null, slipVersionShown = 0;
  const cam = { mode: "reading", t: 1, rect: null, from: null };   // reading · arrive · desk · return
  let power = 0, controller = null, liveShown = false, expanded = false, readerView = null, dirty = true;
  let dpr = Math.min(2, window.devicePixelRatio || 1), slowFrames = 0;
  let vp = null, eye = [0, 2, 4], lastPose = null, lastAspect = 1;

  const curItem = () => (items.length ? items[((cur % items.length) + items.length) % items.length] : null);
  const groupOf = (it) => it.group || (it.kind === "article" ? "read" : it.kind === "x" || it.kind === "instagram" ? "posts" : "watch");

  /* ---------- GL helpers ---------- */
  function shader(type, src) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function program(vs, fs) {
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl.VERTEX_SHADER, vs)); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs));
    ["aPos", "aNor", "aUV"].forEach((n, i) => gl.bindAttribLocation(p, i, n));
    gl.bindAttribLocation(p, 0, "aQ");
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name.replace(/\[0\]$/, "")] = gl.getUniformLocation(p, a.name); }
    return { p, u };
  }
  function texture(mip) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const ext = gl.getExtension("EXT_texture_filter_anisotropic");
    if (ext && mip) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([18, 18, 16, 255]));
    return t;
  }
  function upload(t, src, mip) {
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    if (mip) gl.generateMipmap(gl.TEXTURE_2D);
  }
  // A mesh from plain arrays: positions, normals, uvs, indices, and named index ranges.
  function meshVAO(m, dynamic) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const put = (data, loc, size) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      return b;
    };
    const bufs = { pos: put(m.pos, 0, 3), nor: put(m.nor, 1, 3), uv: put(m.uv, 2, 2) };
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    const parts = {};
    for (const p of m.parts) parts[p.name] = p;
    return { vao, parts, slots: m.slots, bufs };
  }

  /* ---------- Shaders ---------- */
  // Shader sources live in desk-shaders.js (window.DeskShaders).
  const { VS_MODEL, FS_MODEL, VS_QUAD, FS_BG, FS_FLOOR } = window.DeskShaders;

  /* ---------- The Mac ---------- */
  async function loadModel() {
    const [meta, bin] = await Promise.all([
      fetch(MODEL + ".json").then((r) => r.json()),
      fetch(MODEL + ".bin").then((r) => r.arrayBuffer()),
    ]);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const attr = (name, loc, size, type, normalized, Ctor) => {
      const [off, n] = meta.layout[name];
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Ctor(bin, off, n), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, type, normalized, 0, 0);
    };
    attr("position", 0, 3, gl.FLOAT, false, Float32Array);
    attr("normal", 1, 3, gl.BYTE, true, Int8Array);
    attr("uv", 2, 2, gl.UNSIGNED_SHORT, true, Uint16Array);
    const [io, ni] = meta.layout.index;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(bin, io, ni), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    const draws = meta.draws.map((d) => {
      const m = meta.materials[d.material];
      return { first: d.first, count: d.count, color: m.color, rough: m.glossy ? 0.32 : 0.55, spec: m.glossy ? 0.06 : 0.04, screen: /screen/.test(m.tex || "") };
    });
    return { vao, draws };
  }

  function buildChassis() {
    const c = window.MacChassis.build();
    const parts = (Array.isArray(c.parts) ? c.parts : Object.entries(c.parts).map(([name, p]) => ({ name, ...p }))).map((p) => ({ name: p.name, first: p.first, count: p.count }));
    const mesh = meshVAO({ pos: c.pos, nor: c.nor, uv: c.uv, idx: c.idx, parts });
    if (c.anchors) { SCREEN = c.anchors.screen || SCREEN; SLOT = c.anchors.slot || SLOT; }
    if (c.bounds) CHASSIS_BOUNDS = c.bounds;
    mesh.materials = c.materials || {};
    return mesh;
  }

  /* ---------- The magazine: a bound object, not a sheet ----------
     Local space: centred on its footprint, y up, spine along x = −w/2, the cover's top edge at
     z = −l/2. The cover bows a hair (fuller toward the spine, as a perfect-bound issue lies). */
  function magazineMesh(W, L, T) {
    const pos = [], nor = [], uv = [], idx = [], parts = [];
    const bow = (u, v) => 0.0022 * Math.sin(Math.PI * v) * (0.35 + 0.65 * (1 - u)) + 0.0012 * (1 - u);
    const top = (u, v) => T + bow(u, v);
    let part = null;
    const begin = (name) => { part = { name, first: idx.length, count: 0 }; parts.push(part); };
    const end = () => { part.count = idx.length - part.first; };
    const vert = (p, n, t) => { pos.push(...p); nor.push(...n); uv.push(...t); };
    // A grid patch: f(i, j) → { p, n, t }; wound so it faces n.
    const grid = (cols, rows, f, flip) => {
      const base = pos.length / 3;
      for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) { const q = f(i / cols, j / rows); vert(q.p, q.n, q.t); }
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        const a = base + j * (cols + 1) + i, b = a + 1, c = a + cols + 1, d = c + 1;
        if (flip) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
      }
    };
    const X = (u) => -W / 2 + u * W, Z = (v) => -L / 2 + v * L;
    begin("cover");
    grid(24, 30, (u, v) => {
      const e = 1e-3, hu = (top(u + e, v) - top(u - e, v)) / (2 * e * W), hv = (top(u, v + e) - top(u, v - e)) / (2 * e * L);
      return { p: [X(u), top(u, v), Z(v)], n: norm([-hu, 1, -hv]), t: [u, v] };
    });
    end();
    begin("back");
    grid(1, 1, (u, v) => ({ p: [X(u), 0.0006, Z(v)], n: [0, -1, 0], t: [0, 0] }), true);
    end();
    // Page block, three open sides: uv.y runs up the thickness (stripes), uv.x along the side.
    begin("edges");
    grid(30, 6, (s, h) => ({ p: [X(1), h * top(1, s), Z(s)], n: [1, 0, 0], t: [s, h] }), true);           // fore-edge
    grid(30, 6, (s, h) => ({ p: [X(s), h * top(s, 1), Z(1)], n: [0, 0, 1], t: [s, h] }));                 // tail
    grid(30, 6, (s, h) => ({ p: [X(s), h * top(s, 0), Z(0)], n: [0, 0, -1], t: [s, h] }), true);          // head
    end();
    // Spine: the cover wraps round a slightly rounded back.
    begin("spine");
    grid(30, 8, (s, h) => {
      const a = Math.PI * (h - 0.5), r = top(0, s) / 2;
      return { p: [X(0) - Math.cos(a) * 0.0035, r + Math.sin(a) * r, Z(s)], n: norm([-Math.cos(a), Math.sin(a), 0]), t: [s, h] };
    });
    end();
    return { pos: new Float32Array(pos), nor: new Float32Array(nor), uv: new Float32Array(uv), idx: new Uint32Array(idx), parts };
  }
  const magM = () => m4.pose([MAG.x, 0, MAG.z], MAG.a, 0);
  // The cover's centre and directions in the world (for the camera that matches the reader).
  function coverFrameWorld() {
    const M = magM();
    return { c: m4.point(M, [0, MAG.t + 0.002, 0]), up: norm(m4.dir(M, [0, 0, -1])) };
  }

  /* ---------- Disks: the stack in the holder (every pose comes from desk-motion.js) ---------- */
  const holderM = () => m4.pose([HOLDER.x, 0, HOLDER.z], HOLDER.a, 0);
  const slipM = () => m4.mul(holderM(), m4.pose([SLIP.x, 0, SLIP.z], SLIP.a, 0));
  function anchors(aspect) {
    return {
      m4, holderM, macM, slots: (holder && holder.slots) || [], slot: SLOT, screen: SCREEN, DISK, MAG,
      magPrint: () => footprint(MAG, [-1.5 * MAG.w, -MAG.l / 2], [MAG.w / 2, MAG.l / 2]),
      slipPrint: () => footprint({ x: m4.point(slipM(), [0, 0, 0])[0], z: m4.point(slipM(), [0, 0, 0])[2], a: HOLDER.a + SLIP.a }, [-SLIP.w / 2, -SLIP.l / 2], [SLIP.w / 2, SLIP.l / 2]),
      aspect: aspect || canvas.width / Math.max(1, canvas.height),
      holderDims: holder && holder.dims, viewH: root.clientHeight, chassisBounds: CHASSIS_BOUNDS,
      version: discovery, camAdjust: { ...CAM_ZERO, ...(discCams[discovery] || {}) },
      paperDims: (window.DeskSlip && window.DeskSlip.dims && window.DeskSlip.dims[discovery]) || { w: SLIP.w, l: SLIP.l },
      ...hardwareAnchors(),
    };
  }
  const Motion = () => window.DeskMotion;
  const SIFT = () => (reduceMotion ? 0.01 : (Motion() && Motion().SIFT_SECONDS) || 0.2);
  const busy = () => load.s > 0 || load.dir !== 0;
  const loadSlot = () => 0;                                  // the loaded disk is always the front one
  const slotsShown = () => Math.max(1, Math.min(SHOWN, (holder && holder.slots && holder.slots.length) || SHOWN));
  // The ring: slot k holds item (cur + k) mod N, so the FRONT disk (slot 0) is always the selection.
  // Going forward the front disk lifts out, travels over the stack and drops in at the back while
  // the others advance one slot; going back the back disk comes over to the front. With more items
  // than slots, the travelling disk takes its next label while it is hidden at the back.
  const ringN = () => Math.min(slotsShown(), items.length);
  const itemAt = (k) => items[(((cur + k) % items.length) + items.length) % items.length];
  const sift = { queue: [], active: null };                 // active: { d, dir, t, dur }
  const CYCLE = () => (reduceMotion ? 0.01 : (Motion() && Motion().CYCLE_SECONDS) || 0.42);
  function relabel(d, it) {
    if (!it || d.id === it.id) return;
    disks.delete(d.id); d.id = it.id; d.item = it; d.cell = cellFor(it); disks.set(d.id, d);
  }
  function diskAtSlot(k) { for (const d of disks.values()) if (!d.leaving && Math.round(d.pos) === k) return d; return null; }
  function layoutDisks(animate) {
    sift.queue.length = 0; sift.active = null;
    const want = new Map();
    for (let k = 0; k < ringN(); k++) want.set(itemAt(k).id, k);
    for (const [id, d] of disks) if (!want.has(id) && !d.leaving) {
      if (id === load.id && busy()) continue;                 // the disk in the drive stays put
      d.leaving = true; d.dropTarget = 1;
      if (!animate || reduceMotion) disks.delete(id);
    }
    for (const [id, k] of want) {
      let d = disks.get(id);
      if (!d) {
        const it = items.find((x) => x.id === id);
        d = { id, item: it, pos: k, front: 0, drop: animate && !reduceMotion ? 1 : 0, dropTarget: 0, leaving: false, cell: cellFor(it) };
        disks.set(id, d);
      }
      d.pos = k; d.from = k; d.to = k; d.leaving = false; d.dropTarget = 0;
      if (!animate || reduceMotion) d.front = k === 0 ? 1 : 0;
    }
  }
  function startCycle(dir) {
    const N = ringN();
    if (N < 2) return;
    const d = diskAtSlot(dir > 0 ? 0 : N - 1);
    if (!d) { layoutDisks(true); return; }
    if (dir < 0 && items.length > N) relabel(d, itemAt(-1));  // hidden at the back: it becomes the previous item
    cur = (((cur + dir) % items.length) + items.length) % items.length;
    if (PAPER_LIVE && discovery === "b" && paper.spring && paper.spring.x > 0.9) { paper.cur ^= 1; paper.swap = { t: 0, dir }; }
    for (const o of disks.values()) { if (o.leaving) continue; o.from = Math.round(o.pos); o.to = o === d ? (dir > 0 ? N - 1 : 0) : o.from - dir; }
    sift.active = { d, dir, t: 0, dur: CYCLE() / (1 + 0.7 * sift.queue.length) };
    showSelection(); syncButtons();
  }
  function stepDiskAnims(dt) {
    let moving = false;
    const dr = dt / (reduceMotion ? 0.01 : 0.38), df = dt / (reduceMotion ? 0.01 : 0.22);
    if (!sift.active && sift.queue.length) startCycle(sift.queue.shift());
    const a = sift.active;
    if (a) {
      a.t = Math.min(1, a.t + dt / a.dur);
      const e = Motion().cycleShift ? Motion().cycleShift(a.t) : a.t * a.t * (3 - 2 * a.t);   // the others move only while the traveller is clear above them
      for (const o of disks.values()) if (!o.leaving && o !== a.d) o.pos = o.from + (o.to - o.from) * e;
      if (a.t >= 1) {
        a.d.pos = a.d.to; a.d.front = a.d.to === 0 ? 1 : 0;
        for (const o of disks.values()) if (!o.leaving) o.pos = o.to;
        if (a.dir > 0 && items.length > ringN()) relabel(a.d, itemAt(ringN() - 1));   // seated at the back, out of sight
        sift.active = null;
      }
      moving = true;
    }
    for (const [id, d] of disks) {
      const fT = !d.leaving && (!a || a.d !== d) && Math.abs(d.pos) < 0.02 ? 1 : 0;
      if (d.front !== fT) { d.front = d.front < fT ? Math.min(fT, d.front + df) : Math.max(fT, d.front - df); moving = true; }
      if (d.drop !== d.dropTarget) { d.drop = d.drop < d.dropTarget ? Math.min(d.dropTarget, d.drop + dr) : Math.max(d.dropTarget, d.drop - dr); moving = true; }
      if (d.leaving && d.drop >= 1) disks.delete(id);
    }
    return moving;
  }
  function diskMatrix(d) {
    const A = anchors(), M = Motion();
    if (d.id === load.id && busy()) return M.loadMatrix(A, 0, load.s);   // the selection is always slot 0; s linear
    const a = sift.active;
    if (a && a.d === d) {
      if (M.cycleMatrix) return M.cycleMatrix(A, a.t, a.dir);
      const S = M.slotMatrix(A, a.dir > 0 ? 0 : ringN() - 1, 0); S[13] += 0.45 * Math.sin(Math.PI * a.t); return S;   // until the motion module has the arc
    }
    const S = M.stackMatrix ? M.stackMatrix(A, d.pos, 1) : M.slotMatrix(A, Math.round(d.pos), ease(d.front));   // the module fades the front lift in over the first slot
    if (d.drop > 0) S[13] += 0.5 * ease(d.drop);              // up out of the holder's open top
    return S;
  }

  /* ---------- On-disk labels ---------- */
  // The front disk (the selection) and the next ones in the queue get full-resolution labels; the
  // rest get small ones. The label printed on a disk always belongs to that disk's own item.
  function labelFor(d) {
    if (!labels || !d.item) return null;
    const N = items.length, idx = items.indexOf(d.item);
    const sel = curItem(), front = sel && d.id === sel.id;
    const near = front || (d.id === load.id && busy()) || Math.abs(d.pos) < 2.5;
    const r = labels.request(d.item, discovery, near ? "hi" : "lo", { index: idx + 1, total: N, variant: front ? undefined : discovery === "f" && Math.abs(d.pos) >= 1.5 ? "tab" : "back" });
    if (!r) return null;
    d.labelId = r.id;
    if (front) d.labelMore = r.more || r.overflow;
    let e = labelTex.get(r.tex);
    if (!e) { e = { t: texture(true), v: -1 }; labelTex.set(r.tex, e); }
    if (e.v !== r.version) { upload(e.t, r.canvas, true); e.v = r.version; }
    return { t: e.t, rect: r.rect };
  }

  /* ---------- Tape labels (fallback until disk-label.js loads) ---------- */
  function cellFor(it) {
    if (!atlas || !it) return -1;
    let c = cells.indexOf(it.id);
    if (c >= 0) return c;
    c = cells.length < atlas.cells ? cells.length : cells.findIndex((id) => !disks.has(id));
    if (c < 0) c = 0;
    cells[c] = it.id;
    const LA = window.DeskObjects.LabelAtlas;
    // The tape and the paper read the same corrected label (slip.js's brief), when there is one.
    let lab = it.label || it.title || "Untitled";
    try { const b = window.DeskSlip && window.DeskSlip.brief && window.DeskSlip.brief(it); if (b && b.label) lab = b.label; else if (b && b.title && !it.label) lab = b.title; } catch (_) { /* the item's own */ }
    atlas.draw(c, { type: it.type || TYPE[it.kind] || "MEDIA", title: it.label && lab === it.label ? lab : (LA.shortTitle ? LA.shortTitle(lab) : lab) });
    return c;
  }

  /* ---------- Images ---------- */
  const imgCache = new Map();
  function loadImage(src) {
    if (!src) return Promise.resolve(null);
    if (!imgCache.has(src)) imgCache.set(src, new Promise((res) => {
      const im = new Image(); im.crossOrigin = "anonymous"; im.decoding = "async";
      im.onload = () => res(im); im.onerror = () => res(null); im.src = src;
    }));
    return imgCache.get(src);
  }

  /* ---------- The slip, the fallback caption, the count, the buttons ---------- */
  // One selected id drives the raised disk, its tape, the slip and the fallback caption.
  function showSelection() {
    const it = curItem(), N = items.length, i = N ? ((cur % N) + N) % N : 0;
    countN.textContent = N ? `${String(i + 1).padStart(2, "0")} / ${String(N).padStart(2, "0")}` : "";
    cap.status.hidden = true; cap.status.textContent = "";
    const S = window.DeskSlip;
    if (S && it) { if (PAPER_LIVE) paperShow(it, { index: i + 1, total: N }); S.fillFallback(cap.fb, it, { index: i + 1, total: N }); }   // cap.fb: screen-reader text only
    else cap.fb.replaceChildren();
    dirty = true; kick();
  }
  function syncButtons() {
    const loaded = load.dir > 0 || load.s >= 1;
    btnLoad.hidden = loaded || !items.length; btnEject.hidden = !loaded;
    btnExpand.hidden = !loaded || !liveShown;
    btnExpand.textContent = expanded ? "Shrink" : "Expand";
    root.classList.toggle("is-loaded", loaded);
    root.classList.toggle("is-browsing", view.to === "disks" && !busy());
    root.dataset.focus = view.to;
    root.querySelectorAll(".desk-nav button").forEach((b) => b.setAttribute("aria-current", String(b.dataset.go === view.to)));
    $(".desk-macnote").hidden = !(view.to === "screen" && view.t >= 1 && load.s <= 0 && load.dir === 0);
    syncLibUI();
  }
  // Go to a place on the desk. The disk stays in the drive when you leave the Mac (its playback
  // pauses) and the picture comes back when you return.
  function goFocus(place) {
    if (cam.mode !== "desk" || load.dir !== 0 || arranging()) return;
    if (place === view.to && view.t >= 1) return;
    if (view.to === "screen" && place !== "screen" && controller && controller.pause) { try { controller.pause(); } catch (_) { /* fine */ } }
    if (expanded) setExpanded(false);
    view.from = cameraPose(canvas.width / Math.max(1, canvas.height));
    view.to = place; view.t = 0;
    if (place !== "disks") pendingLoad = null;
    syncButtons(); kick();
  }
  const browse = (on) => goFocus(on ? "disks" : "overview");

  /* ---------- Choosing, loading, ejecting ---------- */
  // Jump straight to an item (a new filter, a fresh feed): the ring is rebuilt around it.
  function select(i, animate = true) {
    if (items.length) cur = ((i % items.length) + items.length) % items.length;
    layoutDisks(animate); showSelection(); syncButtons(); kick();
  }
  // One sift: the front disk goes to the back (or the back one comes to the front). Presses queue
  // (up to six) and each queued cycle runs quicker; a disk in the drive goes back first.
  function step(d, n = 1) {
    if (!items.length || cam.mode !== "desk" || load.dir !== 0) return;
    if (view.to !== "disks") { goFocus("disks"); return; }    // the first gesture brings the holder close
    if (load.s >= 1) swapOut();
    for (let i = 0; i < n && sift.queue.length < 6; i++) sift.queue.push(d > 0 ? 1 : -1);
    kick();
  }
  function activate() {
    const it = curItem();
    if (it && Motion().loadPlan && load.dir === 0 && load.s <= 0) {
      const plan = Motion().loadPlan(anchors());
      if (plan && plan.ok === false) { status("The way to the drive is blocked: move the books or the disks first."); return; }
    }
    if (!it || cam.mode !== "desk" || load.dir !== 0) return;
    if (load.s >= 1) {                                         // another disk is in the drive
      if (it.id === load.id) { goFocus("screen"); return; }
      swapOut();
    }
    if (view.to !== "disks" || view.t < 0.999) { goFocus("disks"); pendingLoad = it.id; return; }   // to the holder first
    pendingLoad = null;
    load.id = it.id; load.dir = 1; mounted = false;         // the id is locked from here to the eject
    syncButtons(); kick();
  }
  // Choosing a different disk while one is in the drive: that one goes back to its own slot (it
  // drops in from above, as a disk put back by hand), then the new one loads.
  function swapOut() {
    unmountLive(); mounted = false;
    const d = disks.get(load.id);
    if (d) { d.drop = 1; d.dropTarget = 0; }
    load.s = 0; load.dir = 0; load.id = null;
  }
  function eject() {
    if (load.s <= 0 && load.dir <= 0) return false;
    if (view.to !== "screen") { swapOut(); syncButtons(); kick(); return true; }   // not at the Mac: just put it back
    if (expanded) setExpanded(false);
    unmountLive(); mounted = false;
    load.dir = -1;
    syncButtons(); kick();
    return true;
  }
  function setGroup(g) {
    if (!GROUPS[g] || g === group || load.dir !== 0) return;
    if (load.s >= 1) { swapOut(); }                            // the loaded disk goes back before the stack changes
    group = g;
    root.querySelectorAll(".desk-filter button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.g === g)));
    items = g === "all" ? all.slice() : all.filter((it) => groupOf(it) === g);
    $(".desk-empty").hidden = items.length > 0;
    select(0, true);
  }

  /* ---------- The live layer on the glass (screen.js) ---------- */
  let mountToken = 0;
  function mountLive(it) {
    unmountLive();
    const token = ++mountToken;
    screenEl.hidden = false; screenEl.classList.remove("is-on"); screenEl.dataset.kind = it.kind;
    if (!window.MacScreen) { hostEl.textContent = "The player (screen.js) didn't load."; return; }
    try {
      controller = window.MacScreen.mount(hostEl, it, {
        onEnded: () => { if (token === mountToken && (it.kind === "video" || it.kind === "short" || it.kind === "film")) step(1); },
        onExpandRequest: () => { if (token === mountToken) setExpanded(!expanded); },
        onStatus: (st) => {
          if (token !== mountToken || !st) return;
          // Only what the viewer needs to know (a missing source, an embed that fell back), not routine progress.
          const routine = /^(ready|playing|paused|loading|ended|idle)$/i.test(st.state || "") || /\b(ready|loading)\b/i.test(st.reason || "");
          const msg = routine ? "" : st.reason || (st.state === "missing" ? "The source link is missing from this edition's feed." : "");
          cap.status.hidden = !msg; cap.status.textContent = msg;
        },
      });
    } catch (err) {
      console.warn("The screen couldn't open this item.", err);
      hostEl.textContent = "This item couldn't be opened here.";
    }
  }
  function unmountLive() {
    mountToken++;
    if (controller) { try { controller.dispose(); } catch (_) { /* gone */ } controller = null; }
    hostEl.replaceChildren();
    liveShown = false;
    screenEl.classList.remove("is-on"); screenEl.hidden = true;
  }
  function setExpanded(on) {
    expanded = !!on;
    screenEl.classList.toggle("is-expanded", expanded);
    root.classList.toggle("is-expanded", expanded);
    if (controller && controller.setExpanded) controller.setExpanded(expanded);
    dirty = true; syncButtons(); kick();
  }
  // Pin the live layer to the glass (or, expanded, to a large panel over the desk).
  function placeLive(w, h) {
    if (screenEl.hidden) return;
    const show = load.s >= 1 && load.dir === 0 && cam.mode === "desk" && view.to === "screen" && view.t >= 1;
    if (show !== liveShown) { liveShown = show; screenEl.classList.toggle("is-on", show); syncButtons(); }
    const X0 = lerp(SCREEN.x0, SCREEN.x1, INSET), X1 = lerp(SCREEN.x1, SCREEN.x0, INSET);
    const k = (INSET * (SCREEN.x1 - SCREEN.x0)) / (SCREEN.y1 - SCREEN.y0);
    const Y0 = lerp(SCREEN.y0, SCREEN.y1, k), Y1 = lerp(SCREEN.y1, SCREEN.y0, k);
    const bw = 1000, bh = Math.round((bw * (Y1 - Y0)) / (X1 - X0));
    screenEl.style.width = bw + "px"; screenEl.style.height = bh + "px";
    if (expanded) {
      const s = Math.min((innerWidth * 0.9) / bw, (innerHeight * 0.8) / bh);
      screenEl.style.transform = `translate(${(innerWidth - bw * s) / 2}px, ${(innerHeight - bh * s) / 2 + 10}px) scale(${s})`;
      return;
    }
    const dpr = w / root.clientWidth;
    const q = [[X0, Y1], [X1, Y1], [X1, Y0], [X0, Y0]].map(([x, y]) => project(m4.point(macM(), [x, y, SCREEN.z]), w, h)).map(([x, y]) => [x / dpr, y / dpr]);
    screenEl.style.transform = homography(bw, bh, q);
  }
  function homography(w, h, p) {
    const [x0, y0] = p[0], [x1, y1] = p[1], [x2, y2] = p[2], [x3, y3] = p[3];
    const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
    let g = 0, hh = 0;
    if (Math.abs(sx) > 1e-9 || Math.abs(sy) > 1e-9) { const den = dx1 * dy2 - dx2 * dy1; g = (sx * dy2 - dx2 * sy) / den; hh = (dx1 * sy - sx * dy1) / den; }
    const a = x1 - x0 + g * x1, b = x3 - x0 + hh * x3, d = y1 - y0 + g * y1, e = y3 - y0 + hh * y3;
    return `matrix3d(${a / w},${d / w},0,${g / w},${b / h},${e / h},0,${hh / h},0,0,1,0,${x0},${y0},0,1)`;
  }

  /* ---------- Camera ---------- */
  // Adaptive resolution: the canvas drops toward 1× device pixels if frames run long, and only
  // creeps back up after a sustained run of quick ones.
  function resize() {
    canvas.width = Math.max(1, Math.round(root.clientWidth * dpr)); canvas.height = Math.max(1, Math.round(root.clientHeight * dpr));
    dirty = true; kick();
  }
  window.addEventListener("resize", () => { if (live()) resize(); });
  // The reader's own camera, expressed on the desk: straight down over the magazine, at the
  // distance and field of view that make the desk magazine coincide with the reader's pages
  // pixel for pixel. The reader pans its book (bookOffset); here the camera pans instead, so the
  // magazine never moves on the desk.
  function readingPose(v, W, H) {
    if (!v) v = { bookOffset: -200, pageW: 400, pageH: 520, camD: 1248, x: 0, y: 0, w: W, h: H - 72 };
    const s = v.pageH / MAG.l;                                   // CSS px per model unit
    const M = magM();
    const c = m4.point(M, [-MAG.w / 2 - v.bookOffset / s, MAG.t, 0]);
    const d = v.camD / s;
    return {
      eye: add(c, [0, d, 0]), target: c, up: norm(m4.dir(M, [0, 0, -1])),
      fov: 2 * Math.atan(H / (2 * v.camD)),
      shift: [((v.x + v.w / 2) / W) * 2 - 1, 1 - ((v.y + v.h / 2) / H) * 2],
    };
  }
  function mixPose(A, B, t, arc) {
    const e = lerp3(A.eye, B.eye, t);
    if (arc) e[1] += arc * Math.sin(Math.PI * t);
    // Field of view eases in tangent space, so the zoom reads as steady rather than lurching.
    const fov = 2 * Math.atan(lerp(Math.tan(A.fov / 2), Math.tan(B.fov / 2), t));
    return { eye: e, target: lerp3(A.target, B.target, t), up: norm(lerp3(A.up, B.up, t)), fov, shift: [lerp(A.shift[0], B.shift[0], t), lerp(A.shift[1], B.shift[1], t)] };
  }
  function cameraPose(aspect) {
    const W = root.clientWidth, H = root.clientHeight;
    if (previewPose && cam.mode !== "reading") return { eye: previewPose.eye, target: previewPose.target, up: previewPose.up || [0, 1, 0], fov: previewPose.fov || FOV, shift: [0, 0] };
    if (cam.mode === "reading") return readingPose(readerView, W, H);
    if (arranging()) return arrangePose(aspect);
    const A = anchors(aspect);
    // During a load or an eject the motion module owns the whole path; otherwise the camera glides
    // from wherever it was to the chosen place.
    const settled = load.dir !== 0 ? Motion().loadCamera(A, load.s, loadSlot())
      : view.from && view.t < 1 ? mixPose(view.from, placePose(view.to, A), ease(view.t), 0.12) : placePose(view.to, A);
    // Arrival: a brief beat on the settled cover, then a pull-back that starts gently but without
    // lingering (quadratic in, cubic out) and lands softly on the desk.
    if (cam.mode === "arrive") {
      const u = clamp((cam.t - 0.06) / 0.94, 0, 1), k = u < 0.4 ? 3.125 * u * u : 1 - 2.3148 * Math.pow(1 - u, 3);   // C1 at u = 0.4
      return mixPose(readingPose(cam.rect, W, H), settled, clamp(k, 0, 1), 0.25);
    }
    if (cam.mode === "return") return mixPose(cam.from, readingPose(cam.rect, W, H), ease(cam.t), 0.2);
    return settled;
  }
  // The owner's saved camera for this place and this size of screen (desk-cameras.js), if any.
  function viewName(place) {
    return ({ overview: "desk", disks: "disk" + discovery.toUpperCase(), screen: "playback", library: sel.library === "b" ? "libraryB" : "libraryA", book: "bookInspect" })[place] || null;
  }
  function placePose(place, A) {
    const C = window.DeskCameras, name = viewName(place);
    if (C && name && !editing) {
      const o = C.get(name, undefined, { fallback: true });
      if (o && o.eye && o.target) return { eye: o.eye, target: o.target, up: o.up || [0, 1, 0], fov: o.fov || FOV, shift: o.shift || [0, 0] };
    }
    return placeDefault(place, A);
  }
  function placeDefault(place, A) {
    if (place === "library" || place === "book") return libraryPose(place);
    if (place === "disks") return Motion().browsePose(A);
    if (place === "screen") return Motion().watchPose(A);
    return overviewPose(A);
  }
  // The overview: every object on the desk in one calm three-quarter view from the front, fitted
  // to the frame below the top bar (so it follows the arrangement wherever things are placed).
  function overviewPose(A) {
    const pts = [];
    const add4 = (q, y) => q.forEach(([x, z]) => pts.push([x, y, z]));
    add4(footprint(MAG, [-MAG.w / 2, -MAG.l / 2], [MAG.w / 2, MAG.l / 2]), 0.02);
    add4(boxPrint("holder"), 0); add4(boxPrint("holder"), 0.4);
    if (lib) { add4(boxPrint("library"), 0); add4(boxPrint("library"), 0.42); }
    add4(A.slipPrint(), 0);
    const CB = CHASSIS_BOUNDS;
    add4(footprint(MAC, [CB[0][0], CB[0][2]], [0.86, 0.86]), 0); add4(footprint(MAC, [CB[0][0], CB[0][2]], [CB[1][0], CB[1][2]]), CB[1][1]);
    if (hw.lamp) { const L = hw.lamp.pick.lamp, LM = lampM(); for (let i = 0; i < 8; i++) pts.push(m4.point(LM, [i & 1 ? L.hi[0] : L.lo[0], i & 2 ? L.hi[1] : L.lo[1], i & 4 ? L.hi[2] : L.lo[2]])); }
    if (hw.mouse) { const B = hw.mouse.pick.body, MM3 = mouseM(); for (let i = 0; i < 8; i++) pts.push(m4.point(MM3, [i & 1 ? B.hi[0] : B.lo[0], i & 2 ? B.hi[1] : B.lo[1], i & 4 ? B.hi[2] : B.lo[2]])); }
    let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const p of pts) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); }
    const target = [(lo[0] + hi[0]) / 2, 0.12, (lo[2] + hi[2]) / 2];
    const az = 0.0, el = 0.62, dir = [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
    const topBand = Math.min(0.3, 120 / Math.max(300, root.clientHeight));   // keep clear of the top bar
    const fits = (d) => {
      const eye = add(target, scl(dir, d)), V = m4.look(eye, target, [0, 1, 0]), P = m4.persp(FOV, A.aspect, 0.03, 60), M2 = m4.mul(P, V);
      return pts.every((q) => {
        const x = M2[0] * q[0] + M2[4] * q[1] + M2[8] * q[2] + M2[12], y = M2[1] * q[0] + M2[5] * q[1] + M2[9] * q[2] + M2[13], w = M2[3] * q[0] + M2[7] * q[1] + M2[11] * q[2] + M2[15];
        return w > 0 && Math.abs(x / w) < 0.9 && y / w < 0.86 - topBand && y / w > -0.86;
      });
    };
    let a = 1, b = 40;
    for (let i = 0; i < 28; i++) { const m = (a + b) / 2; if (fits(m)) b = m; else a = m; }
    return { eye: add(target, scl(dir, b)), target, up: [0, 1, 0], fov: FOV, shift: [0, -topBand / 2] };
  }
  function setCamera(w, h) {
    const P = cameraPose(w / h);
    eye = P.eye; lastPose = P; lastAspect = w / h;
    const proj = m4.persp(P.fov || FOV, w / h, 0.03, 40);
    // Lens shift: move the picture without turning the camera (keeps the cover square to the view).
    for (let c = 0; c < 4; c++) { proj[c * 4] += P.shift[0] * proj[c * 4 + 3]; proj[c * 4 + 1] += P.shift[1] * proj[c * 4 + 3]; }
    vp = m4.mul(proj, m4.look(P.eye, P.target, P.up));
  }
  function project(p, w, h) {
    const x = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12];
    const y = vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13];
    const ww = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
    return [(x / ww * 0.5 + 0.5) * w, (1 - (y / ww * 0.5 + 0.5)) * h, ww];
  }

  // Is a bounding sphere at least partly inside the view? (Skips whole objects off camera.)
  function inView(c, r, vp = vpCur()) {
    const x = vp[0] * c[0] + vp[4] * c[1] + vp[8] * c[2] + vp[12];
    const y = vp[1] * c[0] + vp[5] * c[1] + vp[9] * c[2] + vp[13];
    const z = vp[2] * c[0] + vp[6] * c[1] + vp[10] * c[2] + vp[14];
    const w = vp[3] * c[0] + vp[7] * c[1] + vp[11] * c[2] + vp[15];
    // Expand the clip box by the sphere's size at that depth (conservative).
    const k = r * Math.max(Math.abs(vp[0]) + Math.abs(vp[4]) + Math.abs(vp[8]), Math.abs(vp[1]) + Math.abs(vp[5]) + Math.abs(vp[9]), Math.abs(vp[3]) + Math.abs(vp[7]) + Math.abs(vp[11]));
    return w > -k && x > -w - k && x < w + k && y > -w - k && y < w + k && z < w + k;
  }
  const vpCur = () => vp;
  const BOUNDS = {
    get mac() { return [m4.point(macM(), [-0.05, 0.45, 0.15]), 1.2]; },
    get holder() { return [m4.point(holderM(), [0, 0.2, -0.16]), 0.4]; },
    get mag() { return [[MAG.x, 0.01, MAG.z], 0.55]; },
    get lib() { return [[LIB.x, 0.25, LIB.z], 1.15]; },
  };

  /* ---------- Drawing ---------- */
  function setSurface(u, o) {
    gl.uniform3fv(u.uColor, o.color || [0.5, 0.5, 0.5]);
    gl.uniform1f(u.uRough, o.rough ?? 0.5); gl.uniform1f(u.uSpec, o.spec ?? 0.04); gl.uniform1f(u.uMetal, o.metal || 0);
    gl.uniform1f(u.uMode, o.mode || 0); gl.uniform1f(u.uAlpha, o.alpha ?? 1); gl.uniform1f(u.uPad, o.pad || 0);
    gl.uniform1f(u.uLit, o.lit ?? 1); gl.uniform4fv(u.uRect, o.rect || [0, 0, 1, 1]);
    gl.uniform3fv(u.uEmit, o.emit || [0, 0, 0]);
  }
  const drawPart = (m, name) => { const p = m.parts[name]; if (p && p.count) gl.drawElements(gl.TRIANGLES, p.count, gl.UNSIGNED_INT, p.first * 4); };
  const PLASTIC = { mode: 11, color: [0.022, 0.022, 0.025], rough: 0.46, spec: 0.045 };   // black, fine-grained ABS shell
  const METAL = { mode: 8, color: [0.62, 0.63, 0.65], rough: 0.32, spec: 0.5, metal: 1 };      // brushed steel shutter and hub
  let curW = (M) => M;
  function drawScene(mirror, coverLit) {
    const u = prog.model.u, fade = mirror ? 0.16 : 0;
    const W = (M) => (mirror ? m4.mul(MIRROR, M) : M);
    curW = W;
    gl.useProgram(prog.model.p);
    gl.uniformMatrix4fv(u.uVP, false, vp);
    gl.uniform3fv(u.uCam, eye);
    gl.uniform1f(u.uFade, fade);
    gl.uniform1f(u.uGlow, 0);
    gl.uniform1f(u.uPower, power);
    if (u.uCrt) gl.uniform3f(u.uCrt, pw.line, pw.settle, 1);
    setLampUniforms(u);
    gl.uniform1i(u.uTex, 0);
    gl.activeTexture(gl.TEXTURE0);
    const vis = (b) => inView(mirror ? [b[0][0], -b[0][1], b[0][2]] : b[0], b[1]);
    // The Mac.
    if (vis(BOUNDS.mac)) {
      gl.uniformMatrix4fv(u.uM, false, W(macM()));
      if (hw.kb) drawHardware(u, W);
      else if (model) {
        gl.bindVertexArray(model.vao);
        for (const d of model.draws) {
          setSurface(u, { color: d.color, rough: d.rough, spec: d.spec });
          gl.drawElements(gl.TRIANGLES, d.count, gl.UNSIGNED_INT, d.first * 4);
        }
      }
      gl.uniformMatrix4fv(u.uM, false, W(macM()));          // the hardware above set its own matrices
      drawChassis(u);
    }
    if (PAPER_LIVE) { if (paper.draws.length) drawPaper(u, W); else drawSlip(u, W); }
    // The magazine (while reading, the page engine draws it, exactly here).
    if (cam.mode !== "reading" && vis(BOUNDS.mag)) drawMagazine(u, W, coverLit);
    drawLibrary(u, W, vis);
    drawDisks(u, W, vis, mirror);
    if (hw.lamp) drawLampGlass(u, W, mirror);
  }
  // The books (printed covers, page blocks, boards), the shelf in layout B, the two bronze bookends.
  function drawLibrary(u, W, vis) {
    if (!lib || !vis(BOUNDS.lib)) return;
    const DL = window.DeskLibrary, M = lib.matrices(), held = lib.held && lib.held.id;
    for (const id in M) {
      const g = bookGL[id]; if (!g) continue;
      gl.uniformMatrix4fv(u.uM, false, W(M[id]));
      gl.bindVertexArray(g.vao.vao);
      gl.bindTexture(gl.TEXTURE_2D, g.tex);
      const ghost = held === id && libPreview && !libPreview.valid;   // a drop here would be refused
      for (const name in g.vao.parts) {
        const m = g.mats[name] || { color: [0.5, 0.5, 0.5] };
        setSurface(u, ghost ? Object.assign({}, m, { lit: 0.55 }) : m); drawPart(g.vao, name);
      }
    }
    const SM = lib.shelfMatrix && lib.shelfMatrix();
    if (SM && shelfVAO) {
      gl.uniformMatrix4fv(u.uM, false, W(SM));
      gl.bindVertexArray(shelfVAO.vao);
      for (const name in shelfVAO.parts) {
        const m = DL.materials.shelf[name] || DL.materials.shelf.wood;
        setSurface(u, name === "wood" ? Object.assign({}, m, { color: [0.05, 0.026, 0.014] }) : m); drawPart(shelfVAO, name);   // satin walnut, darker than the preview bench
      }
    }
    for (const b of lib.bookends()) {
      const v = sculptGL[b.kind]; if (!v) continue;
      gl.uniformMatrix4fv(u.uM, false, W(b.matrix));
      gl.bindVertexArray(v.vao);
      for (const name in v.parts) { setSurface(u, name === "felt" ? DL.materials.felt : DL.materials.bronze); drawPart(v, name); }
    }
  }
  // The widescreen: warm ivory moulding, the glass (dark until a disk goes in), the amber lamp.
  function drawChassis(u) {
    if (!chassis) return;
    gl.bindVertexArray(chassis.vao);
    for (const name in chassis.parts) {
      let o = Object.assign({ color: [0.78, 0.72, 0.6], rough: 0.5, spec: 0.04 }, chassis.materials[name] || {}, { mode: 0 });
      if (name === "glass") o = { mode: 5 };
      else if (name === "lamp") { const k = pw.indicator; o = Object.assign({}, o, { color: o.color.map((c) => c * (0.15 + 0.85 * k)), emit: [2.6 * k, 1.15 * k, 0.22 * k] }); }
      const C = window.MacChassis;
      if ((name === "power" || name === "eject") && C && C.pressMatrix && hw.chassisBtn[name] > 0) {
        gl.uniformMatrix4fv(u.uM, false, curW(m4.mul(macM(), C.pressMatrix(name, hw.chassisBtn[name]))));
        setSurface(u, o); drawPart(chassis, name);
        gl.uniformMatrix4fv(u.uM, false, curW(macM()));
        continue;
      }
      setSurface(u, o); drawPart(chassis, name);
    }
  }
  // The paper slip on the desk, printed from slip.js's canvas.
  function drawSlip(u, W) {
    if (!slipMesh || !slipVersionShown) return;
    gl.uniformMatrix4fv(u.uM, false, W(slipM()));
    gl.bindVertexArray(slipMesh.vao);
    gl.bindTexture(gl.TEXTURE_2D, slipTex);
    setSurface(u, { mode: 2, rough: 0.85, spec: 0.03 });
    drawPart(slipMesh, "face");
    setSurface(u, { color: [0.62, 0.58, 0.5], rough: 0.9, spec: 0.02 });
    drawPart(slipMesh, "edge");
  }
  function drawMagazine(u, W, coverLit) {
    gl.uniformMatrix4fv(u.uM, false, W(magM()));
    gl.bindVertexArray(magMesh.vao);
    gl.bindTexture(gl.TEXTURE_2D, coverTex);
    setSurface(u, { mode: 2, pad: COVER_PAD, rough: 0.5, spec: 0.05, lit: coverLit });
    drawPart(magMesh, "cover");
    setSurface(u, { color: [0.075, 0.075, 0.07], rough: 0.5, spec: 0.05 });
    drawPart(magMesh, "back"); drawPart(magMesh, "spine");
    setSurface(u, { mode: 3 });
    drawPart(magMesh, "edges");
  }
  function drawDisks(u, W, vis, mirror) {
    if (!vis(BOUNDS.holder) && !busy()) return;
    gl.bindVertexArray(floppy.vao);
    for (const d of disks.values()) {
      gl.uniformMatrix4fv(u.uM, false, W(diskMatrix(d)));
      setSurface(u, PLASTIC); drawPart(floppy, "shell");
      setSurface(u, METAL); drawPart(floppy, "shutter"); drawPart(floppy, "hub");
      setSurface(u, { color: [0.03, 0.03, 0.035], rough: 0.6 }); drawPart(floppy, "detail");
      const L = labelFor(d);
      if (L) {
        gl.bindTexture(gl.TEXTURE_2D, L.t);
        setSurface(u, { mode: 2, rect: L.rect, rough: 0.72, spec: 0.03 });
        drawPart(floppy, "label");
      } else if (atlas && d.cell >= 0) {
        gl.bindTexture(gl.TEXTURE_2D, atlasTex);
        setSurface(u, { mode: 2, rect: atlas.rect(d.cell), rough: 0.7, spec: 0.03 });
        drawPart(floppy, "label");
      }
    }
    // The acrylic holder, last: back faces, then front faces, no depth writes, so the disks show
    // through it and anything in front still hides it.
    gl.bindVertexArray(holder.vao);
    gl.uniformMatrix4fv(u.uM, false, W(holderM()));
    gl.depthMask(false); gl.enable(gl.CULL_FACE);
    for (const face of mirror ? [gl.BACK, gl.FRONT] : [gl.FRONT, gl.BACK]) {
      gl.cullFace(face);
      setSurface(u, { mode: 4, color: [0.85, 0.9, 0.92], alpha: 0.06 }); drawPart(holder, "acrylic");
      setSurface(u, { mode: 4, color: [1, 1, 1], alpha: 0.34 }); drawPart(holder, "edges");
    }
    gl.disable(gl.CULL_FACE); gl.depthMask(true);
  }
  function drawFloor() {
    const u = prog.floor.u;
    gl.useProgram(prog.floor.p);
    gl.uniformMatrix4fv(u.uVP, false, vp);
    gl.uniformMatrix4fv(u.uM, false, new Float32Array([24, 0, 0, 0, 0, 0, -24, 0, 0, 1, 0, 0, -0.8, 0, 0, 1]));
    gl.uniform3fv(u.uEye, eye);
    setLampUniforms(u);
    gl.uniform3f(u.uMac, MAC.x, MAC.z, MAC.a);
    const sp = m4.point(magM(), [-MAG.w / 2, 0, 0]);
    gl.uniform4f(u.uOut, sp[0], sp[2], MAG.w, MAG.l / 2); gl.uniform1f(u.uOutA, MAG.a); gl.uniform1f(u.uArr, arranging() ? 1 : 0);
    const CB = CHASSIS_BOUNDS;
    gl.uniform4f(u.uBody, (CB[0][0] + CB[1][0]) / 2, (CB[0][2] + CB[1][2]) / 2, (CB[1][0] - CB[0][0]) / 2 - 0.02, (CB[1][2] - CB[0][2]) / 2 - 0.02);
    const boxes = [], ks = [];
    const putBox = (c, h, a, soft, k) => { boxes.push(c[0], c[1], h[0], h[1]); ks.push(a, soft, k); };
    if (cam.mode !== "reading") putBox([MAG.x, MAG.z], [MAG.w / 2, MAG.l / 2], MAG.a, 900, 0.55); else putBox([0, 0], [0, 0], 0, 1, 0);
    const hc = m4.point(holderM(), [0, 0, -0.13]);
    putBox([hc[0], hc[2]], [0.18, 0.14], HOLDER.a, 260, 0.42);
    if (paper.draws.length) for (const c of paper.draws) { const sh = c.res.shadow; putBox([sh.x, sh.z], [sh.w, sh.l], sh.a, sh.soft, sh.alpha); }
    else if (PAPER_LIVE) { const sc = m4.point(slipM(), [0, 0, 0]); putBox([sc[0], sc[2]], [SLIP.w / 2, SLIP.l / 2], HOLDER.a + SLIP.a, 1600, 0.35); }
    if (lib) { const B = libraryBox(); putBox([B.x, B.z], [B.hw, B.hd], LIB.a, 520, 0.5); }
    const ld = busy() && disks.get(load.id);                  // the travelling disk's shadow
    if (ld) { const D = diskMatrix(ld); putBox([D[12], D[14]], [DISK.w / 2, DISK.l / 2], Math.atan2(D[8], D[10]), 300, 0.3 * smooth(0.6, 0.05, D[13])); }
    while (boxes.length < 24) { boxes.push(0, 0, 0, 0); ks.push(0, 1, 0); }
    gl.uniform4fv(u.uBox, boxes); gl.uniform3fv(u.uBoxK, ks);
    gl.bindVertexArray(quad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  function updateTextures() {
    // The cover: one live canvas (the reader's), re-sampled only when it painted a new frame.
    const C = window.MagCover;
    const live = C && C.canvas;
    const src = live ? C.canvas : coverFallback;
    const frameNo = live ? C.frame : -2;
    if (src && frameNo !== coverFrame) { upload(coverTex, src, true); coverFrame = frameNo; }
    if (atlas && atlas.version !== atlasVersion) { upload(atlasTex, atlas.canvas, true); atlasVersion = atlas.version; }
    const S = window.DeskSlip;
    if (S && S.canvas && S.version !== slipVersionShown) { upload(slipTex, S.canvas, true); slipVersionShown = S.version; }
  }
  // Is the desk magazine's cover actually in view? (Drives the cover's animation.)
  function coverVisible(w, h) {
    if (!live() || cam.mode === "reading" || expanded || (cam.mode === "return" && cam.t > 0.98)) return false;
    const M = magM(), pts = [[-MAG.w / 2, MAG.t, -MAG.l / 2], [MAG.w / 2, MAG.t, -MAG.l / 2], [MAG.w / 2, MAG.t, MAG.l / 2], [-MAG.w / 2, MAG.t, MAG.l / 2], [0, MAG.t, 0]];
    return pts.some((p) => { const s = project(m4.point(M, p), w, h); return s[2] > 0 && s[0] > 0 && s[0] < w && s[1] > 0 && s[1] < h; });
  }

  // Demand-driven: a frame is drawn only when something changed — the reader's view, a camera
  // move, a disk in motion, the drive, the CRT warming up, a new cover frame while the cover is
  // in view. An idle desk (a video playing on the glass is DOM, not GL) draws nothing.
  const live = () => ready && (open || reading);
  let reading = false, coverSeen = false;
  function frame(now) {
    raf = 0;
    if (!live()) return;
    const t0 = performance.now();
    const dt = Math.min(0.1, (now - (lastT || now)) / 1000) / (window.MAG_SLOWMO || 1); lastT = now; clock += dt;
    let moving = false;
    if (cam.mode === "arrive") {
      cam.t = Math.min(1, cam.t + dt / (reduceMotion ? 0.01 : 2.5));
      if (cam.t > 0.6) root.classList.add("is-ready");
      if (cam.t >= 1) cam.mode = "desk";
      moving = true;
    } else if (cam.mode === "return") {
      cam.t = Math.min(1, cam.t + dt / (reduceMotion ? 0.01 : 1.6));
      moving = true;
    }
    // The Mac stays off while browsing; it wakes when a disk is chosen and dims on the eject.
    if (hw.kb) { if (stepHardware(dt)) moving = true; }
    else {
      const pT = load.dir > 0 || (load.s > 0 && load.dir === 0) ? 1 : 0;
      if (power !== pT) { power = pT ? Math.min(1, power + dt / (reduceMotion ? 0.01 : 1.2)) : Math.max(0, power - dt / (reduceMotion ? 0.01 : 0.7)); moving = true; }
      pw = { indicator: power, dot: 0, line: power, settle: power, glow: 0, scalar: power };
    }
    // The load: one continuous path (desk-motion.js) for the disk and the camera together.
    if (load.dir) {
      const M = Motion(), dur = reduceMotion ? 0.01 : load.dir > 0 ? (M.LOAD_SECONDS || 2.4) : (M.EJECT_SECONDS || 1.6);
      load.s = clamp(load.s + (load.dir * dt) / dur, 0, 1);
      if (load.dir > 0 && load.s >= (Motion().SEATED_S || 0.86) && !mounted) { mounted = true; const it = items.find((x) => x.id === load.id); if (it) mountLive(it); }
      if (load.dir > 0 && load.s >= 1) { load.dir = 0; view.to = "screen"; view.from = null; view.t = 1; syncButtons(); }
      if (load.dir < 0 && load.s <= 0) { load.dir = 0; load.id = null; view.to = "disks"; view.from = null; view.t = 1; layoutDisks(true); syncButtons(); }
      moving = true;
    }
    if (view.t < 1) { view.t = Math.min(1, view.t + dt / (reduceMotion ? 0.01 : 1.25)); moving = true; if (view.t >= 1) { view.from = null; syncButtons(); } }
    if (pendingLoad && view.to === "disks" && view.t >= 1) { const it = curItem(); if (it && it.id === pendingLoad) activate(); else pendingLoad = null; }
    if (stepDiskAnims(dt)) moving = true;
    if (stepPaper(dt)) moving = true;
    const coverChanged = coverSeen && window.MagCover && window.MagCover.canvas && window.MagCover.frame !== coverFrame;
    const slipChanged = window.DeskSlip && window.DeskSlip.version !== slipVersionShown;
    if (!moving && !dirty && !coverChanged && !slipChanged) return;     // nothing to draw: stay idle
    dirty = false;
    updateTextures();

    const w = canvas.width, h = canvas.height;
    setCamera(w, h);
    const coverLit = cam.mode === "arrive" ? smooth(0.04, 0.45, cam.t) : cam.mode === "return" ? 1 - smooth(0.55, 0.96, cam.t) : 1;
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.03, 0.029, 0.027, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.DEPTH_TEST);
    // Reflections only where something can reflect: not from straight above the reading magazine.
    if (cam.mode !== "reading") { drawScene(true, coverLit); gl.clear(gl.DEPTH_BUFFER_BIT); }
    gl.disable(gl.DEPTH_TEST);
    drawFloor();                                      // the desk, its shadows over the reflection
    gl.enable(gl.DEPTH_TEST);
    drawScene(false, coverLit);
    if (open) { placeLive(w, h); placeCount(w, h); placeSlipFallback(w, h); }
    coverSeen = coverVisible(w, h);
    if (window.MagCover) window.MagCover.setDeskVisible(coverSeen);
    if (cam.mode === "return" && cam.t >= 1) { finishReturn(); return; }
    // Frame budget: step resolution down on sustained slow frames.
    const ms = performance.now() - t0;
    slowFrames = ms > 20 ? slowFrames + 1 : Math.max(0, slowFrames - 0.25);
    if (slowFrames > 20 && dpr > 1) { dpr = Math.max(1, dpr - 0.25); slowFrames = 0; resize(); }
    kick();
  }
  // The "03 / 12" counter sits just under the holder's front edge.
  function placeCount(w, h) {
    // At the disks the counter docks at the bottom centre beside Load Disk (art/03-disk.png).
    root.classList.toggle("is-disk-dock", view.to === "disks");
    if (view.to === "disks") { countEl.style.transform = ""; }
    else {
      const p = project(m4.point(holderM(), [0, 0, 0.06]), w, h), dpr = w / root.clientWidth;
      countEl.style.transform = `translate(${(p[0] / dpr).toFixed(1)}px, ${(p[1] / dpr + 14).toFixed(1)}px) translateX(-50%)`;
    }
    countEl.classList.toggle("is-away", view.to !== "disks" || view.t < 0.9 || busy() || cam.mode !== "desk");
  }
  // On a small view the slip is too small to read: the lower-left panel carries its text instead.
  function placeSlipFallback(w, h) {
    const dpr2 = w / root.clientWidth, P = paperFront(), M = P.M;
    const a = project(m4.point(M, [0, 0, -P.l / 2]), w, h), b = project(m4.point(M, [0, 0, P.l / 2]), w, h);
    const tall = Math.hypot(a[0] - b[0], a[1] - b[1]) / dpr2;
    root.classList.toggle("slip-small", tall < 190);
    root.classList.toggle("is-settled-disks", view.to === "disks" && view.t >= 1 && !busy());
  }
  function kick() { if (!raf && live() && !document.hidden) raf = requestAnimationFrame(frame); }

  /* ---------- Build (ahead of time, so the hand-off never waits) ---------- */
  let building = null;
  function ensureBuilt() { if (!building) building = build().catch((e) => { console.warn("The desk couldn't start:", e); }); return building; }
  async function build() {
    gl = canvas.getContext("webgl2", { antialias: true, alpha: false, premultipliedAlpha: true });
    if (!gl) throw new Error("WebGL 2 is unavailable");
    if (!window.DeskObjects) throw new Error("desk-objects.js didn't load");
    prog.model = program(VS_MODEL, FS_MODEL);
    prog.bg = program(VS_QUAD, FS_BG);
    prog.floor = program(VS_QUAD, FS_FLOOR);
    quad = gl.createVertexArray(); gl.bindVertexArray(quad);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    coverTex = texture(true); atlasTex = texture(true); slipTex = texture(true);
    if (!window.MacChassis || !window.DeskMotion) throw new Error("mac-chassis.js or desk-motion.js didn't load");
    chassis = buildChassis();
    initHardware();
    if (window.DeskObjects.slip) slipMesh = meshVAO(window.DeskObjects.slip({ w: SLIP.w, l: SLIP.l }));
    if (window.DeskSlip) window.DeskSlip.onupdate = () => kick();   // a late picture: draw once more
    magMesh = meshVAO(magazineMesh(MAG.w, MAG.l, MAG.t));
    floppy = meshVAO(window.DeskObjects.floppy({ width: DISK.w, length: DISK.l, thickness: DISK.t }));
    holder = meshVAO(window.DeskObjects.holder({ frontHeight: 0.05 }));
    initLibrary();   // a low lip (MASTER §5): the front label stays clear
    atlas = new window.DeskObjects.LabelAtlas({ cells: 16, cellW: 512, cellH: 384 });
    if (window.DiskLabel && window.DiskLabel.Pool) {
      labels = new window.DiskLabel.Pool({ hi: 4, lo: 16 });
      labels.onupdate = () => { dirty = true; kick(); };
    }
    coverFallback = await loadImage("media/cover/great-basin.png");
    if (!hw.kb) model = await loadModel().catch((e) => { console.warn("The keyboard and mouse didn't load:", e); return null; });
    // Original sources only (edition.js resolves them, after its own fetches: wait for them).
    for (let i = 0; i < 100 && !Array.isArray(window.MAG_SCREEN); i++) await new Promise((r) => setTimeout(r, 150));
    try { await document.fonts.ready; } catch (_) { /* draw anyway */ }
    ready = true;
    root.dataset.discovery = discovery;
    loadItems();
    startReading();
    if (ARRANGE) setTimeout(() => arrive().then(syncArrange), 300);   // straight to the desk
    // Home is the whole desk: put the paper down as soon as the scene is ready (unless the reader
    // asked for the paper with ?paper, or reopened mid-issue).
    else if (!new URLSearchParams(location.search).has("paper")) {
      // app.js loads after the edition, sometimes long after on a busy machine: wait for it.
      while (!window.MagBook) await new Promise((r) => setTimeout(r, 150));
      const Wl = window.MagWelcome, go = () => { if (!open && window.MagBook.spread === 0) arrive(); };
      if (Wl && Wl.shouldShow()) { Wl.onenter = () => { Wl.markSeen && Wl.markSeen(); setTimeout(() => root.focus({ preventScroll: true }), 0); }; Wl.show({ backdrop: 0.86 }); setTimeout(go, 150); }
      else if (window.MagBook.spread === 0 && !open) setTimeout(go, 200);
    }
  }
  // The feed: every item edition.js resolved, each with a stable id (its source id).
  let itemsSource = null;
  function loadItems() {
    const src = Array.isArray(window.MAG_SCREEN) ? window.MAG_SCREEN : [];
    if (src === itemsSource && all.length) return;
    itemsSource = src;
    all = src.filter(Boolean).map((it, i) => Object.assign({ id: `item-${i}` }, it));
    root.querySelectorAll(".desk-filter button").forEach((b) => { b.hidden = b.dataset.g !== "all" && !all.some((it) => groupOf(it) === b.dataset.g); });
    group = "all";
    root.querySelectorAll(".desk-filter button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.g === "all")));
    items = all.slice();
    $(".desk-empty").hidden = items.length > 0;
    select(0, false);
  }
  // Start building once the page has settled.
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 1200));
  if (document.readyState === "complete") idle(() => ensureBuilt(), { timeout: 4000 });
  else window.addEventListener("load", () => idle(() => ensureBuilt(), { timeout: 4000 }));

  /* ---------- Reading, arriving at the desk, going back ----------
     While the paper is read, the desk is drawn beneath the page engine's transparent canvas from the
     reader's own camera (only what that view can see; no Mac, no reflections). On the hand-off the
     page engine stops drawing the magazine and the desk's own bound magazine takes its place in
     the same pixels; then the camera moves. Going back is the same in reverse. */
  function startReading() {
    if (!ready || reading) return;
    reading = true;
    root.hidden = false; root.classList.add("is-reading");
    document.body.classList.add("has-desk");
    readerView = window.MagBook ? window.MagBook.view() : null;
    resize();
  }
  // Called by app.js after each of its renders: follow the reader's camera (and its zoom).
  function syncReader() {
    if (!reading || cam.mode !== "reading" || !window.MagBook) return;
    const v = window.MagBook.view();
    const key = (o) => o && [o.bookOffset.toFixed(2), o.pageW.toFixed(1), o.pageH.toFixed(1), o.x, o.y, o.w, o.h].join();
    const stage = document.getElementById("stage");
    canvas.style.transformOrigin = stage.style.transformOrigin; canvas.style.transform = stage.style.transform;
    if (key(v) === key(readerView)) return;
    readerView = v; dirty = true; kick();
  }
  async function arrive(rect) {
    if (open) return;
    await ensureBuilt();
    if (!ready) { console.warn("The desk isn't available; staying on the paper."); return; }
    if (!reading) startReading();
    loadItems();                      // in case the feed arrived after the desk was built
    open = true;
    readerView = window.MagBook ? window.MagBook.view() : readerView;
    cam.rect = readerView; cam.mode = "arrive"; cam.t = 0; power = 0;
    canvas.style.transform = "";
    view.to = "overview"; view.from = null; view.t = 1; pendingLoad = null; load.s = 0; load.dir = 0; load.id = null; mounted = false;
    root.classList.remove("is-ready", "is-leaving", "is-reading"); root.classList.add("is-arriving", "is-open");
    // The page engine steps aside in the same frame the desk magazine appears in its place.
    document.body.classList.add("desk-mode");
    dirty = true; lastT = 0; frame(performance.now());
    if (!(window.MagWelcome && window.MagWelcome.isOpen)) root.focus({ preventScroll: true });
    else { const b = document.querySelector(".mag-welcome button, .welcome button"); if (b) b.focus({ preventScroll: true }); }
    syncButtons();
  }
  function leave() {
    if (!open || cam.mode !== "desk" || load.dir !== 0) return;
    unmountLive(); setExpanded(false);
    load.s = 0; load.dir = 0; load.id = null; pendingLoad = null;
    layoutDisks(true);
    cam.from = cameraPose(canvas.width / canvas.height);
    // The reader waits underneath, closed at its front cover, exactly where the camera will land.
    if (window.MagBook) window.MagBook.reopenAtCover();
    cam.rect = window.MagBook ? window.MagBook.view() : readerView;
    cam.mode = "return"; cam.t = 0;
    root.classList.remove("is-ready"); root.classList.add("is-leaving");
    syncButtons(); kick();
  }
  function finishReturn() {
    open = false;
    cam.mode = "reading"; readerView = cam.rect;
    root.classList.remove("is-arriving", "is-leaving", "is-open"); root.classList.add("is-reading");
    document.body.classList.remove("desk-mode");
    if (window.MagCover) window.MagCover.setDeskVisible(false);
    coverSeen = false; dirty = true; kick();
    const book = document.getElementById("book"); if (book) book.focus({ preventScroll: true });
  }
  // Dev selector: drop everything at once, back to reading.
  function resetNow() {
    if (!open) return;
    unmountLive(); setExpanded(false);
    load.s = 0; load.dir = 0; load.id = null; view.to = "overview"; view.from = null; view.t = 1; pendingLoad = null; power = 0;
    open = false; cam.mode = "reading";
    root.classList.remove("is-arriving", "is-leaving", "is-ready", "is-open"); root.classList.add("is-reading");
    document.body.classList.remove("desk-mode");
    if (window.MagCover) window.MagCover.setDeskVisible(false);
    coverSeen = false; dirty = true; kick();
  }
  window.addEventListener("magazine:handoff", (e) => arrive(e.detail && e.detail.rect));
  window.addEventListener("magazine:reset", resetNow);

  /* ---------- The hardware ---------- */
  const IDENT = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const dirOf = (M, d) => [M[0] * d[0] + M[4] * d[1] + M[8] * d[2], M[1] * d[0] + M[5] * d[1] + M[9] * d[2], M[2] * d[0] + M[6] * d[1] + M[10] * d[2]];
  // A ray in an object's own frame (rigid matrices only).
  function rayLocal(ray, M) {
    const t = [ray.o[0] - M[12], ray.o[1] - M[13], ray.o[2] - M[14]];
    const R = (v) => [M[0] * v[0] + M[1] * v[1] + M[2] * v[2], M[4] * v[0] + M[5] * v[1] + M[6] * v[2], M[8] * v[0] + M[9] * v[1] + M[10] * v[2]];
    return { o: R(t), d: R(ray.d) };
  }
  function initHardware() {
    const H = window.DeskHardware;
    if (!H) return;
    const P = H.DEFAULT_PLACE;
    const kb = H.keyboard();
    hw.kb = kb; hw.kbVAO = meshVAO(kb); hw.kbTex = texture(true);
    upload(hw.kbTex, H.keyboardAtlas(kb).canvas, true);
    hw.press = new Float32Array(kb.keys.length); hw.pressT = new Float32Array(kb.keys.length);
    hw.runs = new Int32Array(kb.keys.length * 6 + 6);
    hw.kbLocal = m4.pose([P.keyboard.x, 0, P.keyboard.z], P.keyboard.a || 0, 0);
    hw.mouse = H.mouse(); hw.mouseVAO = meshVAO(hw.mouse);
    hw.mousePose = { x: P.mouse.x, z: P.mouse.z, a: P.mouse.a || 0 };
    hw.cable = H.cable(); hw.cableVAO = meshVAO(hw.cable, true);
    hw.lamp = H.lamp(); hw.lampVAO = meshVAO(hw.lamp);
    hw.lampLocal = m4.pose([P.lamp.x, 0, P.lamp.z], P.lamp.a || 0, 0);
    try { const v = localStorage.getItem("mag-desk-lamp"); if (v === "0") { hw.lampOn = 0; hw.lampT = 0; hw.switchA = (hw.lamp.SWITCH_STEP || Math.PI / 2); } } catch (_) { /* on */ }
    updateCable();
  }
  const kbM = () => m4.mul(macM(), hw.kbLocal);
  const mouseM = () => m4.mul(macM(), m4.pose([hw.mousePose.x, 0, hw.mousePose.z], hw.mousePose.a, 0));
  const lampM = () => m4.mul(macM(), hw.lampLocal);
  function updateCable() {
    if (!hw.cable || !gl) return;
    const P = window.DeskHardware.DEFAULT_PLACE, MM2 = mouseM(), C = macM(), ex = hw.mouse.cableExit;
    hw.cable.update({ start: m4.point(MM2, ex.p), startDir: dirOf(MM2, ex.dir), end: m4.point(C, P.cableEntry.p), endDir: dirOf(C, P.cableEntry.dir), side: 1 });
    gl.bindBuffer(gl.ARRAY_BUFFER, hw.cableVAO.bufs.pos); gl.bufferSubData(gl.ARRAY_BUFFER, 0, hw.cable.pos);
    gl.bindBuffer(gl.ARRAY_BUFFER, hw.cableVAO.bufs.nor); gl.bufferSubData(gl.ARRAY_BUFFER, 0, hw.cable.nor);
  }
  function setLampUniforms(u) {
    if (!u.uLampPos) return;
    if (!hw.lamp) { gl.uniform1f(u.uLampOn, 0); return; }
    const L = hw.lamp.light, p = m4.point(lampM(), L.position);
    gl.uniform3fv(u.uLampPos, p);
    gl.uniform3f(u.uLampColor, 2.4, 1.3, 0.5);
    gl.uniform1f(u.uLampOn, hw.lampOn);
  }
  function drawHardware(u, W) {
    const H = window.DeskHardware, KM = H.materials;
    // The keyboard: the case, then every cap (pressed caps sink along their own axis).
    const M = kbM(), kb = hw.kb;
    gl.bindVertexArray(hw.kbVAO.vao);
    gl.uniformMatrix4fv(u.uM, false, W(M));
    for (const name of ["case", "plate", "feet"]) { setSurface(u, KM.keyboard[name]); drawPart(hw.kbVAO, name); }
    gl.bindTexture(gl.TEXTURE_2D, hw.kbTex);
    setSurface(u, KM.keyboard.keys);
    const n = H.keyRuns(kb, hw.press, hw.runs);
    for (let r = 0; r < n; r++) {
      const first = hw.runs[3 * r], count = hw.runs[3 * r + 1], k = hw.runs[3 * r + 2];
      gl.uniformMatrix4fv(u.uM, false, W(k >= 0 ? m4.mul(M, kb.keyPressMatrix(k, hw.press[k])) : M));
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, first * 4);
    }
    // The mouse (its buttons click), the cable (world space).
    const MS = mouseM();
    gl.bindVertexArray(hw.mouseVAO.vao);
    gl.uniformMatrix4fv(u.uM, false, W(MS));
    for (const name of ["body", "seam", "base", "boot"]) { setSurface(u, KM.mouse[name]); drawPart(hw.mouseVAO, name); }
    for (const [name, side] of [["buttonL", "left"], ["buttonR", "right"]]) {
      gl.uniformMatrix4fv(u.uM, false, W(hw.btn[side] > 0 ? m4.mul(MS, hw.mouse.buttonMatrix(side, hw.btn[side])) : MS));
      setSurface(u, KM.mouse[name]); drawPart(hw.mouseVAO, name);
    }
    gl.bindVertexArray(hw.cableVAO.vao);
    gl.uniformMatrix4fv(u.uM, false, W(IDENT));
    setSurface(u, KM.cable.cable); drawPart(hw.cableVAO, "cable");
    // The lamp's opaque parts (its glass comes last, see drawLampGlass).
    const LM = lampM(), on = hw.lampOn;
    gl.bindVertexArray(hw.lampVAO.vao);
    gl.uniformMatrix4fv(u.uM, false, W(LM));
    for (const name of ["base", "flange", "pipe", "socket", "leads", "filament", "cable"]) {
      let m = KM.lamp[name]; if (!m) continue;
      if (name === "base") m = { mode: 12, color: [0.075, 0.038, 0.02], rough: 0.5, spec: 0.04, pad: 18 };   // a dark walnut block (the lamp's own light is close)
      setSurface(u, m.emitOn ? Object.assign({}, m, { emit: m.emitOn.map((c) => c * on) }) : m); drawPart(hw.lampVAO, name);
    }
    gl.uniformMatrix4fv(u.uM, false, W(m4.mul(LM, hw.lamp.switchMatrix(hw.switchA))));
    setSurface(u, KM.lamp.switch); drawPart(hw.lampVAO, "switch");
  }
  function drawLampGlass(u, W, mirror) {
    const KM = window.DeskHardware.materials.lamp, on = hw.lampOn;
    gl.bindVertexArray(hw.lampVAO.vao);
    gl.uniformMatrix4fv(u.uM, false, W(lampM()));
    gl.depthMask(false); gl.enable(gl.CULL_FACE);
    for (const face of mirror ? [gl.BACK, gl.FRONT] : [gl.FRONT, gl.BACK]) {
      gl.cullFace(face);
      for (const name of ["stem", "bulbGlass"]) { const m = KM[name]; setSurface(u, m.emitOn ? Object.assign({}, m, { emit: m.emitOn.map((c) => c * on) }) : m); drawPart(hw.lampVAO, name); }
    }
    gl.disable(gl.CULL_FACE); gl.depthMask(true);
  }
  // Per-frame hardware motion: key travel, mouse buttons, chassis buttons, the lamp, the screen's
  // power (one curve for the load, the eject and the idle wake). Returns true while anything moves.
  function stepHardware(dt) {
    let moving = false;
    const toward = (cur, t, rate) => (cur < t ? Math.min(t, cur + rate) : Math.max(t, cur - rate));
    if (hw.press) for (let i = 0; i < hw.press.length; i++) if (hw.press[i] !== hw.pressT[i]) { hw.press[i] = toward(hw.press[i], hw.pressT[i], dt / 0.05); moving = true; }
    for (const s2 of ["left", "right"]) if (hw.btn[s2] !== hw.btnT[s2]) { hw.btn[s2] = toward(hw.btn[s2], hw.btnT[s2], dt / 0.05); moving = true; }
    for (const s2 of ["power", "eject"]) if (hw.chassisBtn[s2] !== hw.chassisBtnT[s2]) { hw.chassisBtn[s2] = toward(hw.chassisBtn[s2], hw.chassisBtnT[s2], dt / 0.07); moving = true; }
    if (hw.lampOn !== hw.lampT) { hw.lampOn = toward(hw.lampOn, hw.lampT, dt / (reduceMotion ? 0.01 : 0.25)); moving = true; }
    // The screen.
    const M = Motion();
    let P = null;
    if (M && M.powerLine && (load.dir !== 0 || load.s > 0)) { hw.wakeOn = false; hw.wakeU = 0; hw.sleepU = 0; P = M.powerLine(load.s, load.dir < 0 ? -1 : 1); }
    else if (M && M.powerWake && hw.wakeOn) { if (hw.wakeU < 1) { hw.wakeU = Math.min(1, hw.wakeU + dt / (reduceMotion ? 0.01 : 1.3)); moving = true; } P = M.powerWake(hw.wakeU); }
    else if (M && M.powerSleep && hw.wakeU > 0) {
      hw.sleepU = Math.min(1, hw.sleepU + dt / (reduceMotion ? 0.01 : 0.8)); moving = true;
      P = M.powerSleep(hw.sleepU);
      if (hw.sleepU >= 1) { hw.wakeU = 0; hw.sleepU = 0; P = null; }
    }
    const next = P || { indicator: 0, dot: 0, line: 0, settle: 0, glow: 0, scalar: 0 };
    if (next.scalar !== pw.scalar || next.line !== pw.line || next.indicator !== pw.indicator) moving = true;
    pw = next; power = pw.scalar;
    return moving;
  }
  // The chassis's power button: loaded, it is the eject transaction; idle, it wakes or sleeps the
  // empty display (it never invents a disk).
  function pressPower() {
    hw.chassisBtnT.power = 1; setTimeout(() => { hw.chassisBtnT.power = 0; kick(); }, 140);
    if (load.dir !== 0) return;
    if (load.s > 0) eject();
    else { hw.wakeOn = !hw.wakeOn; if (hw.wakeOn) { hw.wakeU = 0; hw.sleepU = 0; } else hw.sleepU = 0; }
    kick();
  }
  function pressEject() {
    hw.chassisBtnT.eject = 1; setTimeout(() => { hw.chassisBtnT.eject = 0; kick(); }, 140);
    if (load.s > 0 && load.dir === 0) eject();
    kick();
  }
  function toggleLamp() {
    hw.lampT = hw.lampT > 0.5 ? 0 : 1;
    hw.switchA += (hw.lamp && hw.lamp.SWITCH_STEP) || Math.PI / 2;
    try { localStorage.setItem("mag-desk-lamp", hw.lampT ? "1" : "0"); } catch (_) { /* fine */ }
    kick();
  }
  // What the hardware picks under the pointer: a key, a chassis button, the lamp's switch or bulb,
  // the mouse. → { kind, ... } | null, with the ray distance for sorting.
  function pickHardware(ray) {
    if (!hw.kb || !ray) return null;
    const H = window.DeskHardware, C = window.MacChassis, out = [];
    const lc = rayLocal(ray, macM());
    if (C && C.buttons) for (const name of ["power", "eject"]) { const b = C.buttons[name]; const r = b && H.rayBoxes([b.pick], lc.o, lc.d); if (r) out.push({ kind: name, t: r.t }); }
    const lk = rayLocal(ray, kbM()), rk = H.rayBoxes(hw.kb.keys, lk.o, lk.d);
    if (rk) out.push({ kind: "key", index: rk.index, t: rk.t });
    const ll = rayLocal(ray, lampM()), lp = hw.lamp.pick;
    // The switch sits inside the lamp's own box: when the ray finds it, it wins over the lamp.
    const rs = H.rayBoxes([lp.switch], ll.o, ll.d), rl = H.rayBoxes([lp.lamp], ll.o, ll.d);
    if (rs) out.push({ kind: "lampswitch", t: Math.min(rs.t, rl ? rl.t : rs.t) - 1e-3 });
    else if (rl) out.push({ kind: "lamp", t: rl.t });
    const lm = rayLocal(ray, mouseM()), mp = hw.mouse.pick;
    const rb = H.rayBoxes([mp.left, mp.right], lm.o, lm.d), rm = H.rayBoxes([mp.body], lm.o, lm.d);
    if (rb) out.push({ kind: "mousebtn", side: rb.index ? "right" : "left", t: Math.min(rb.t, rm ? rm.t : rb.t) - 1e-3 });
    else if (rm) out.push({ kind: "mouse", t: rm.t });
    out.sort((a, b) => a.t - b.t);
    return out[0] || null;
  }
  // A physical key on the desk keyboard: it travels, and does what the real key does here.
  function pressKeyCap(i) {
    const k = hw.kb.keys[i]; if (!k) return;
    hw.pressT[i] = 1; setTimeout(() => { hw.pressT[i] = 0; kick(); }, 120);
    onKey({ key: k.key, code: k.code, shiftKey: false, metaKey: false, ctrlKey: false, repeat: false, target: canvas, synthetic: true, preventDefault() {}, stopImmediatePropagation() {} });
    kick();
  }
  // The hardware the disk's load path must clear (desk-motion.js sweeps it): keycaps and case,
  // the books and bookends, the lamp, the mouse. Rebuilt when something moves.
  function hardwareAnchors() {
    if (hw.A) return hw.A;
    const out = { obstacles: [] };
    if (hw.kb) {
      const b = hw.kb.bounds;
      out.keyboard = { M: kbM(), bounds: b, boxes: [{ lo: b[0], hi: [b[1][0], hw.kb.dims.hBack || b[1][1], b[1][2]], name: "keyboard case" }].concat(hw.kb.keys.map((k) => ({ lo: k.pick.lo, hi: k.pick.hi, name: "key " + k.code }))) };
      const P = window.DeskHardware.DEFAULT_PLACE.keyboard;
      out.keyboardBounds = [[P.x + b[0][0], 0, P.z + b[0][2]], [P.x + b[1][0], b[1][1], P.z + b[1][2]]];
      out.obstacles.push({ M: lampM(), lo: hw.lamp.pick.lamp.lo, hi: hw.lamp.pick.lamp.hi, name: "lamp" });
      out.obstacles.push({ M: mouseM(), lo: hw.mouse.pick.body.lo, hi: hw.mouse.pick.body.hi, name: "mouse" });
    }
    if (lib) for (const q of lib.proxies()) out.obstacles.push({ M: q.m, lo: [-q.h[0], -q.h[1], -q.h[2]], hi: q.h, name: q.kind + " " + q.id });
    hw.A = out;
    return out;
  }

  /* ---------- The library ---------- */
  function initLibrary() {
    const DL = window.DeskLibrary;
    if (!DL) return;
    lib = DL.createLibrary({ origin: { x: LIB.x, z: LIB.z, a: LIB.a } });
    try { const s = JSON.parse(localStorage.getItem(LIB_KEY) || "null"); if (s) lib.deserialize(s); } catch (_) { /* a damaged save: the default arrangement */ }
    lib.setOrigin({ x: LIB.x, z: LIB.z, a: LIB.a });
    lib.setLayout(sel.library); lib.setBookends(sel.bookends, sel.bookendsSwap);
    libEnv();
    const save = () => { try { localStorage.setItem(LIB_KEY, JSON.stringify(lib.serialize())); } catch (_) { /* private mode */ } };
    lib.on("change", () => { hw.A = null; if (!lib.held) save(); dirty = true; kick(); syncLibUI(); });
    for (const id of DL.IDS) {
      const vao = meshVAO(DL.bookMesh(id)), tex = texture(true);
      upload(tex, DL.coverCanvas(id), true);
      bookGL[id] = { vao, tex, mats: DL.materials.book(id) };
    }
    DL.on("art", (id) => { for (const k of id && bookGL[id] ? [id] : DL.IDS) upload(bookGL[k].tex, DL.coverCanvas(k), true); dirty = true; kick(); });
    shelfVAO = meshVAO(DL.shelfMesh());
    // The sculptures take about a second each to build: one at a time, after the desk is up.
    const kinds = ["thinker", "sisyphus"];
    const next = () => {
      const k = kinds.shift(); if (!k) return;
      try { sculptGL[k] = meshVAO(DL.sculptureMesh(k)); } catch (err) { console.warn("The " + k + " bookend didn't build:", err); }
      dirty = true; kick();
      setTimeout(next, 400);
    };
    setTimeout(next, 1200);
  }
  // Where the books may go: the desk top, minus the other objects' footprints.
  function libEnv() {
    if (!lib) return;
    const ob = [];
    const put = (name, k, h) => {
      const [lo, hi] = ARR[k].box(), o = LAYOUT_OBJ[k], c = m4.point(m4.pose([o.x, 0, o.z], o.a, 0), [(lo[0] + hi[0]) / 2, 0, (lo[2] + hi[2]) / 2]);
      ob.push({ name, x: c[0], z: c[2], a: o.a, w: hi[0] - lo[0], d: hi[2] - lo[2], h });
    };
    put("magazine", "magazine", 0.02); put("holder", "holder", 0.4); put("mac", "mac", 1.2);
    lib.setEnvironment({ desk: { x0: -4.4, x1: 2.6, z0: -1.45, z1: 1.55 }, obstacles: ob });
  }
  // The library's footprint (local half sizes) for the shadow, the arrange box and the overview.
  function libraryBox(local) {
    const b = sel.library === "b" ? { hw: 1.0, hd: 0.36 } : { hw: 0.9, hd: 0.36 };
    return local ? b : Object.assign({ x: LIB.x, z: LIB.z }, b);
  }
  const bookTitle = (id) => { const b = window.DeskLibrary && window.DeskLibrary.BOOK[id]; return b ? `${b.title} — ${b.author}` : ""; };
  function libraryPose(place) {
    const DL = window.DeskLibrary;
    const C = DL && lib ? DL.cameras(lib, place === "book" ? inspectId : null) : null;
    let P = C && (sel.library === "b" ? C.libraryB : C.libraryA);
    if (P && sel.library === "b" && place === "library") {
      // The shelf: near-frontal on all six spines, the tallest hardcover and both bookends in frame.
      const o = lib.originB || LIB, c = Math.cos(o.a || 0), sn = Math.sin(o.a || 0), loc = (x, z) => [o.x + c * x + sn * z, o.z - sn * x + c * z];
      const E = loc(0.12, 2.55), T = loc(0, 0);
      P = { eye: [E[0], 1.05, E[1]], target: [T[0], 0.4, T[1]], fov: 0.6 };
    }
    // A book in close inspection: square on to its own spine (in a pile the covers hide each
    // other; the spine always shows), a touch above, at a small three-quarter turn.
    const BM = place === "book" && inspectId && lib && lib.matrices()[inspectId];
    if (BM) {
      const u = DL.BOOK[inspectId].units, c = m4.point(BM, [0, u.t / 2, u.w / 2]);
      let n = [BM[8], BM[9], BM[10]]; const nl = Math.hypot(n[0], n[1], n[2]) || 1; n = n.map((v) => v / nl);   // the spine's outward normal (local +z)
      if (Math.abs(n[1]) > 0.7) n = [BM[0], 0, BM[2]];                       // an upright book on the shelf: its spine faces local +x? keep a horizontal view
      const h = Math.hypot(n[0], n[2]) || 1, f = [n[0] / h, 0, n[2] / h], side = [f[2], 0, -f[0]];
      const d = 0.5 + u.h * 1.25;                                              // the whole spine in frame at fov 0.5
      P = { eye: [c[0] + f[0] * d + side[0] * d * 0.18, c[1] + d * 0.3, c[2] + f[2] * d + side[2] * d * 0.18], target: c, fov: 0.5 };
    }
    if (!P) P = { eye: [LIB.x + 0.3, 1.1, LIB.z + 2], target: [LIB.x, 0.2, LIB.z], fov: 0.6 };
    // The library views are composed for a wide screen; a narrower one backs off until the same
    // width fits (a phone held upright about three times farther).
    const asp = canvas.width / Math.max(1, canvas.height);
    if (place === "library" && asp < 1.6) {
      const k = Math.min(3.6, 1.6 / asp), t = P.target;
      P = Object.assign({}, P, { eye: P.eye.map((v, i) => t[i] + (v - t[i]) * k) });
    }
    return { eye: P.eye, target: P.target, up: [0, 1, 0], fov: P.fov || FOV, shift: [0, -0.04] };
  }
  // Close inspection of one book: the camera comes to it; ↵ opens it where text is available.
  function inspect(id) {
    if (!lib || !window.DeskLibrary.BOOK[id]) return;
    inspectId = id;
    libKbd = Math.max(0, window.DeskLibrary.IDS.indexOf(id));
    if (view.to === "book") { view.from = cameraPose(canvas.width / Math.max(1, canvas.height)); view.t = 0; syncButtons(); kick(); }
    else goFocus("book");
    syncLibUI();
  }
  function readBook(id) {
    const R = window.BookReader;
    if (!R || !id) return;
    R.open(id, { view: R.hasText(id) ? "read" : "inspect", onClose: () => { dirty = true; kick(); syncLibUI(); setTimeout(() => $(".desk-lib__read").focus(), 0); } });
  }
  function libStartDrag(e) {
    const d = libDrag;
    const r = lib.pick(d.id, { carry: d.shift ? "above" : "single" });
    if (!r || !r.ok) { libDrag = null; return; }
    status("");
    d.on = true;
    try { canvas.setPointerCapture(d.pid); } catch (_) { /* fine */ }
    canvas.style.cursor = "grabbing";
    libMoveTo(e.clientX, e.clientY);
  }
  function libMoveTo(cx, cy) {
    const ray = rayAt(cx, cy), g = ray && groundAt(ray);
    if (!g) return;
    libPreview = lib.moveTo({ x: g[0], z: g[2] });
    dirty = true; kick();
  }
  function libDrop() {
    if (!lib.held) return;
    const r = lib.drop(); libPreview = null;
    canvas.style.cursor = "";
    status(r && r.rejected ? "That spot won't hold the book: it went back." : "");
    dirty = true; kick();
  }
  function status(msg) { cap.status.textContent = msg; cap.status.hidden = !msg; }
  // The library's keys. Returns true when it used the key.
  function libraryKey(e) {
    const DL = window.DeskLibrary, ids = DL ? DL.IDS : [];
    if (lib && lib.held) {
      const step = e.shiftKey ? 0.12 : 0.04, k = e.key;
      if (k === "Escape") { lib.cancel(); libPreview = null; }
      else if (k === "Enter" || k === " ") libDrop();
      else if (k === "ArrowLeft") libPreview = lib.nudgeHeld(-step, 0);
      else if (k === "ArrowRight") libPreview = lib.nudgeHeld(step, 0);
      else if (k === "ArrowUp") libPreview = lib.nudgeHeld(0, -step);
      else if (k === "ArrowDown") libPreview = lib.nudgeHeld(0, step);
      else if (k === "q" || k === "Q") libPreview = lib.rotateHeld(-Math.PI / 24);
      else if (k === "e" || k === "E") libPreview = lib.rotateHeld(Math.PI / 24);
      else return false;
      dirty = true; kick(); return true;
    }
    if (e.key === "Escape") { if (view.to === "book") { inspectId = null; goFocus("library"); } else goFocus("overview"); syncLibUI(); return true; }
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      libKbd = (libKbd + (e.key === "ArrowRight" ? 1 : -1) + ids.length) % ids.length;
      inspect(ids[libKbd]); return true;
    }
    if (e.key === "Enter") { if (view.to === "book" && inspectId) readBook(inspectId); else inspect(ids[libKbd]); return true; }
    if ((e.key === "m" || e.key === "M") && inspectId) { const r = lib.pick(inspectId, { carry: e.shiftKey ? "above" : "single" }); if (r && r.ok) { goFocus("library"); status("Arrows move the book, Q and E turn it, ↵ puts it down, Esc puts it back."); } return true; }
    if ((e.key === "z" || e.key === "Z") && (e.metaKey || e.ctrlKey)) { lib.undo(); return true; }
    return false;
  }
  function syncLibUI() {
    const el = $(".desk-lib"); if (!el) return;
    const on = !!lib && (view.to === "library" || view.to === "book") && cam.mode === "desk";
    el.hidden = !on;
    root.classList.toggle("is-library", on);
    if (!on) return;
    const R = window.BookReader, b = inspectId && window.DeskLibrary.BOOK[inspectId];
    $(".desk-lib__title").textContent = b ? `${b.title} — ${b.author}${b.translator ? `, tr. ${b.translator}` : ""}` : "Click a book to look closer · drag to move it · Shift-drag carries the books above";
    const rb = $(".desk-lib__read");
    rb.hidden = !(view.to === "book" && b && R);
    if (b && R) rb.firstChild.textContent = R.hasText(inspectId) ? "Read " : "Edition ";
  }
  $(".desk-lib__read").addEventListener("click", () => readBook(inspectId));
  $(".desk-lib__undo").addEventListener("click", () => { if (lib) lib.undo(); });
  $(".desk-lib__reset").addEventListener("click", () => { if (lib) lib.reset(); });
  $(".desk-lib__back").addEventListener("click", () => { if (view.to === "book") { inspectId = null; goFocus("library"); } else goFocus("overview"); syncLibUI(); });

  /* ---------- Keys ---------- */
  window.addEventListener("keydown", (e) => {
    if (hw.kb && !e.repeat) { const i = hw.kb.keyIndex(e); if (i >= 0) { hw.pressT[i] = 1; kick(); } }
    onKey(e);
  }, true);
  window.addEventListener("keyup", (e) => { if (hw.kb) { const i = hw.kb.keyIndex(e); if (i >= 0) { hw.pressT[i] = 0; kick(); } } }, true);
  function onKey(e) {
    if (!open) return;
    if ((window.BookReader && window.BookReader.isOpen && window.BookReader.isOpen()) || (window.MagWelcome && window.MagWelcome.isOpen)) return;
    const t = e.target;
    if (t && t.closest && t.closest("input, textarea, select, [contenteditable='true']")) return;
    if (cam.mode !== "desk") { e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (arranging()) { if (arrangeKey(e)) { e.preventDefault(); e.stopImmediatePropagation(); } return; }
    let used = true;
    const atScreen = view.to === "screen", loaded = load.s >= 1 && load.dir === 0;
    if ((view.to === "library" || view.to === "book") && load.dir === 0 && libraryKey(e)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (e.key === "Escape") {                                              // Esc ladder: shrink, eject, then the whole desk
      if (expanded) setExpanded(false);
      else if (load.dir === 0 && loaded && atScreen) eject();
      else if (load.dir === 0) goFocus("overview");
    }
    else if (load.dir !== 0) used = true;                                   // mid-load: hold still
    else if (atScreen && loaded) { if (e.key === "ArrowUp") eject(); else used = !!(controller && controller.handleKey && controller.handleKey(e)); }
    else if (view.to === "overview" && (e.key === "ArrowRight" || e.key === "ArrowLeft" || e.key === "ArrowDown")) goFocus("disks");
    else if (e.key === "ArrowRight") step(1);
    else if (e.key === "ArrowLeft") step(-1);
    else if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") { if (!e.repeat) activate(); }
    else if (e.key === "ArrowUp" && view.to === "disks") goFocus("overview");
    else if (view.to === "disks" && /^[1-4]$/.test(e.key)) setGroup(Object.keys(GROUPS)[+e.key - 1]);
    else used = false;
    if (used) { e.preventDefault(); e.stopImmediatePropagation(); }
  }

  /* ---------- Pointer: pick a disk, the magazine, the screen; swipe to sift ---------- */
  function inQuad(px, py, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if (((yi > py) !== (yj > py)) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function screenQuad(M, corners) {
    const w = canvas.width, h = canvas.height, dpr = w / root.clientWidth;
    return corners.map((p) => project(m4.point(M, p), w, h)).map(([x, y, z]) => [x / dpr, y / dpr, z]);
  }
  function pick(cx, cy) {
    if (!vp) return null;
    const r = canvas.getBoundingClientRect(), x = cx - r.left, y = cy - r.top;
    const hits = [];
    const face = [[-DISK.w / 2, DISK.t / 2, -DISK.l / 2], [DISK.w / 2, DISK.t / 2, -DISK.l / 2], [DISK.w / 2, DISK.t / 2, DISK.l / 2], [-DISK.w / 2, DISK.t / 2, DISK.l / 2]];
    for (const d of disks.values()) {
      if (d.leaving || (d.id === load.id && load.s > 0)) continue;
      const q = screenQuad(diskMatrix(d), face);
      if (inQuad(x, y, q)) hits.push({ kind: "disk", d, z: Math.min(...q.map((p) => p[2])) });
    }
    const mq = screenQuad(magM(), [[-MAG.w / 2, MAG.t, -MAG.l / 2], [MAG.w / 2, MAG.t, -MAG.l / 2], [MAG.w / 2, MAG.t, MAG.l / 2], [-MAG.w / 2, MAG.t, MAG.l / 2]]);
    if (inQuad(x, y, mq)) hits.push({ kind: "magazine", z: Math.min(...mq.map((p) => p[2])) });
    const P = paperFront(), lq = screenQuad(P.M, [[-P.w / 2, P.y, -P.l / 2], [P.w / 2, P.y, -P.l / 2], [P.w / 2, P.y, P.l / 2], [-P.w / 2, P.y, P.l / 2]]);
    if (PAPER_LIVE && inQuad(x, y, lq)) hits.push({ kind: "slip", z: Math.min(...lq.map((p) => p[2])) });
    if (hw.kb) { const hh = pickHardware(rayAt(cx, cy)); if (hh) hits.push(Object.assign({ z: hh.t, hw: true }, hh)); }
    if (lib && !lib.held) {
      const ray = rayAt(cx, cy), h = ray && lib.rayPick(ray.o, ray.d);
      if (h) hits.push({ kind: h.kind === "book" ? "book" : "library", id: h.id, z: h.t });
    }
    const sq = screenQuad(macM(), [[SCREEN.x0, SCREEN.y1, SCREEN.z], [SCREEN.x1, SCREEN.y1, SCREEN.z], [SCREEN.x1, SCREEN.y0, SCREEN.z], [SCREEN.x0, SCREEN.y0, SCREEN.z]]);
    if (inQuad(x, y, sq)) hits.push({ kind: "screen", z: Math.min(...sq.map((p) => p[2])) });
    hits.sort((a, b) => a.z - b.z);
    if (hits[0] && !(hits[0].kind === "screen" && view.to !== "screen")) return hits[0];
    // Otherwise the objects' boxes: the holder, the Mac (with its keyboard and mouse).
    const ray = rayAt(cx, cy);
    if (ray) { const h = pickArr(ray); if (h && h.key !== "magazine") return { kind: h.key === "mac" ? "mac" : "holder" }; }
    return hits[0] || null;
  }
  let press = null, mouseDrag = null;
  // Slide the mouse across the desk (chassis-local), kept clear of the keyboard, the chassis and
  // the lamp; its cable follows.
  function dragMouseTo(cx, cy) {
    const ray = rayAt(cx, cy), g = ray && groundAt(ray);
    if (!g) return;
    const c = Math.cos(MAC.a), sn = Math.sin(MAC.a), X = g[0] - MAC.x, Z = g[2] - MAC.z;
    const want = { x: c * X - sn * Z, z: sn * X + c * Z };
    const P = window.DeskHardware.DEFAULT_PLACE, b = hw.kb.bounds, CB = CHASSIS_BOUNDS;
    const obs = [
      { x: P.keyboard.x + (b[0][0] + b[1][0]) / 2, z: P.keyboard.z + (b[0][2] + b[1][2]) / 2, hx: (b[1][0] - b[0][0]) / 2, hz: (b[1][2] - b[0][2]) / 2, a: 0 },
      { x: (CB[0][0] + CB[1][0]) / 2, z: (CB[0][2] + CB[1][2]) / 2, hx: (CB[1][0] - CB[0][0]) / 2, hz: (CB[1][2] - CB[0][2]) / 2, a: 0 },
      { x: P.lamp.x, z: P.lamp.z, hx: hw.lamp.footprint.hx, hz: hw.lamp.footprint.hz, a: P.lamp.a || 0 },
    ];
    const r = window.DeskHardware.constrainMouse(hw.mousePose, want, obs, { x0: 0.2, x1: 1.6, z0: -0.2, z1: 1.2 }, hw.mouse.footprint);
    hw.mousePose = { x: r.x, z: r.z, a: r.a };
    hw.A = null; updateCable(); dirty = true; kick();
  }
  canvas.addEventListener("pointerdown", (e) => {
    if (cam.mode !== "desk" || arranging()) return;
    press = { x: e.clientX, y: e.clientY, id: e.pointerId };
    if (hw.kb && view.t >= 1) {
      const hh = pickHardware(rayAt(e.clientX, e.clientY));
      if (hh && (hh.kind === "mouse" || hh.kind === "mousebtn")) { mouseDrag = { pid: e.pointerId, x: e.clientX, y: e.clientY, on: false }; }
    }
    if (lib && (view.to === "library" || view.to === "book") && view.t >= 1 && load.dir === 0) {
      const h = pick(e.clientX, e.clientY);
      if (h && h.kind === "book") libDrag = { id: h.id, x: e.clientX, y: e.clientY, pid: e.pointerId, shift: e.shiftKey, on: false };
    }
  });
  canvas.addEventListener("pointerup", (e) => {
    if (mouseDrag && mouseDrag.pid === e.pointerId) { const d = mouseDrag; mouseDrag = null; if (d.on) { press = null; canvas.style.cursor = ""; return; } }
    if (libDrag && libDrag.pid === e.pointerId) {
      const d = libDrag; libDrag = null;
      if (d.on) { press = null; libDrop(); return; }
    }
    if (!press || press.id !== e.pointerId) return;
    const dx = e.clientX - press.x, dy = e.clientY - press.y;
    press = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { step(dx < 0 ? 1 : -1); return; }   // swipe
    if (Math.hypot(dx, dy) > 8) return;
    const hit = pick(e.clientX, e.clientY);
    if (!hit) return;
    if (load.dir !== 0) return;
    if (hit.kind === "power") { pressPower(); return; }
    if (hit.kind === "eject") { pressEject(); return; }
    if (hit.kind === "key") { if (view.to === "overview") goFocus("screen"); else pressKeyCap(hit.index); return; }
    if (hit.kind === "lampswitch" || hit.kind === "lamp") { toggleLamp(); return; }
    if (hit.kind === "mousebtn") { hw.btnT[hit.side] = 1; setTimeout(() => { hw.btnT[hit.side] = 0; kick(); }, 110); kick(); return; }
    if (hit.kind === "mouse") { goFocus("screen"); return; }
    if (hit.kind === "book") { if (view.to === "library" || view.to === "book") inspect(hit.id); else goFocus("library"); return; }
    if (hit.kind === "library") { goFocus("library"); return; }
    if (hit.kind === "magazine") leave();                      // the paper: read it
    else if (hit.kind === "mac" || hit.kind === "screen") goFocus("screen");
    else if (hit.kind === "holder") goFocus("disks");
    else if (hit.kind === "slip") { if (view.to === "disks") activate(); else goFocus("disks"); }
    else if (hit.kind === "disk") {
      if (view.to !== "disks") { goFocus("disks"); return; }   // from anywhere else: go to the holder first
      const k = Math.round(hit.d.pos), N = ringN();
      if (k === 0 && !sift.active) activate();                  // the front disk: load it
      else if (k > 0) { if (k <= N / 2) step(1, k); else step(-1, N - k); }   // sift round to it
    }
  });
  canvas.addEventListener("pointermove", (e) => {
    if (mouseDrag && mouseDrag.pid === e.pointerId) {
      if (!mouseDrag.on && Math.hypot(e.clientX - mouseDrag.x, e.clientY - mouseDrag.y) > 6) { mouseDrag.on = true; try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* fine */ } canvas.style.cursor = "grabbing"; }
      if (mouseDrag.on) { dragMouseTo(e.clientX, e.clientY); return; }
    }
    if (libDrag && libDrag.pid === e.pointerId) {
      if (!libDrag.on && Math.hypot(e.clientX - libDrag.x, e.clientY - libDrag.y) > 7) libStartDrag(e);
      if (libDrag && libDrag.on) { libMoveTo(e.clientX, e.clientY); return; }
    }
    if (press || cam.mode !== "desk" || arranging()) return;
    const hit = pick(e.clientX, e.clientY);
    canvas.style.cursor = hit ? "pointer" : "";
    canvas.title = !hit ? "" : hit.kind === "book" ? bookTitle(hit.id) : hit.kind === "key" ? "Key " + (hw.kb.keys[hit.index].label || hw.kb.keys[hit.index].key) : ({ power: "Power", eject: "Eject", lampswitch: "The lamp's switch", lamp: "The lamp", mouse: "The mouse (drag it)", mousebtn: "The mouse button", library: "The books", magazine: "Read the paper", slip: view.to === "disks" ? "Load this disk" : "The disks", disk: view.to === "disks" ? "" : "The disks", holder: "The disks", mac: "The Mac", screen: "The Mac" })[hit.kind] || "";
  });
  let wheelAt = 0;
  canvas.addEventListener("wheel", (e) => {
    if (cam.mode !== "desk" || expanded) return;
    e.preventDefault();
    if (arranging()) { arrangeWheel(e); return; }
    if (lib && lib.held) { libPreview = lib.rotateHeld(((e.deltaY || e.deltaX) > 0 ? 1 : -1) * Math.PI / 24) || libPreview; dirty = true; kick(); return; }
    if (view.to === "library" || view.to === "book") return;          // the wheel sifts disks only
    const now = performance.now();
    if (now - wheelAt < 260 || Math.abs(e.deltaY) + Math.abs(e.deltaX) < 6) return;
    wheelAt = now; step((e.deltaY || e.deltaX) > 0 ? 1 : -1);
  }, { passive: false });
  root.querySelector(".desk-filter").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setGroup(b.dataset.g); });
  root.querySelector(".desk-nav").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-go]"); if (!b) return;
    if (b.dataset.go === "paper") leave(); else { if (b.dataset.go === "library") inspectId = null; goFocus(b.dataset.go); }
    b.blur();
  });
  $(".desk-count__prev").addEventListener("click", () => step(-1));
  $(".desk-count__next").addEventListener("click", () => step(1));
  btnLoad.addEventListener("click", activate);
  $(".desk-macnote button").addEventListener("click", () => goFocus("disks"));
  btnEject.addEventListener("click", eject);
  btnExpand.addEventListener("click", () => setExpanded(!expanded));
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { dirty = true; kick(); } });

  /* ---------- ?arrange: place the objects by hand ----------
     Drag an object across the desk; Shift-drag (or Q / E) turns it; the arrows nudge the selected
     one. Drag the bare desk to look around, scroll to zoom. The arrangement is saved in this
     browser at once, and "Copy layout" gives the numbers to fix in the code. */
  const arr = { on: ARRANGE, az: 0.12, el: 0.85, dist: 6.5, target: null, drag: null, sel: null };
  function arranging() { return arr.on && open && cam.mode === "desk"; }
  function arrangePose(aspect) {
    if (!arr.target) arr.target = [(MAG.x + HOLDER.x + MAC.x) / 3, 0.15, (MAG.z + HOLDER.z + MAC.z) / 3];
    const t = arr.target, d = arr.dist * Math.max(1, 1.5 / aspect);
    return { eye: [t[0] + Math.sin(arr.az) * Math.cos(arr.el) * d, t[1] + Math.sin(arr.el) * d, t[2] + Math.cos(arr.az) * Math.cos(arr.el) * d], target: t, up: [0, 1, 0], fov: FOV, shift: [340 / Math.max(1, root.clientWidth), 0] };   // clear of the panel
  }
  // Each object's box in its own frame: [lo, hi] (x, y, z), for picking and the footprint checks.
  const ARR = {
    magazine: { label: "Magazine", box: () => [[-MAG.w / 2, 0, -MAG.l / 2], [MAG.w / 2, MAG.t + 0.012, MAG.l / 2]] },
    holder: { label: "Disk holder", box: () => { const d = (holder && holder.dims) || {}, hw = (d.outerWidth || 0.36) / 2; return [[-hw, 0, -(d.outerDepth || 0.28)], [hw, 0.38, 0.03]]; } },
    mac: { label: "Mac, keyboard and mouse", box: () => [[CHASSIS_BOUNDS[0][0], 0, CHASSIS_BOUNDS[0][2]], [0.86, CHASSIS_BOUNDS[1][1], 0.86]] },
    library: { label: "Books and bookends", box: () => { const B = libraryBox(true); return [[-B.hw, 0, -B.hd], [B.hw, 0.42, B.hd]]; } },
  };
  function rayAt(cx, cy) {
    if (!lastPose) return null;
    const r = canvas.getBoundingClientRect(), P = lastPose;
    const nx = ((cx - r.left) / r.width) * 2 - 1 - P.shift[0], ny = 1 - ((cy - r.top) / r.height) * 2 - P.shift[1];
    const z = norm(sub(P.eye, P.target)), x = norm(cross(P.up, z)), y = cross(z, x), k = Math.tan((P.fov || FOV) / 2);
    return { o: P.eye, d: norm(add(scl(z, -1), add(scl(x, nx * k * lastAspect), scl(y, ny * k)))) };
  }
  const groundAt = (ray) => (ray.d[1] < -1e-4 ? add(ray.o, scl(ray.d, -ray.o[1] / ray.d[1])) : null);
  function toLocal(v, o, isDir) {
    const X = isDir ? v[0] : v[0] - o.x, Z = isDir ? v[2] : v[2] - o.z, c = Math.cos(o.a), s = Math.sin(o.a);
    return [c * X - s * Z, v[1], s * X + c * Z];
  }
  function hitBox(ray, o, [lo, hi]) {
    const O = toLocal(ray.o, o, false), D = toLocal(ray.d, o, true);
    let t0 = 0, t1 = Infinity;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(D[i]) < 1e-9) { if (O[i] < lo[i] || O[i] > hi[i]) return null; continue; }
      let a = (lo[i] - O[i]) / D[i], b = (hi[i] - O[i]) / D[i];
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
      if (t0 > t1) return null;
    }
    return t0;
  }
  function pickArr(ray) {
    let best = null;
    for (const k in ARR) { const t = hitBox(ray, LAYOUT_OBJ[k], ARR[k].box()); if (t != null && (!best || t < best.t)) best = { key: k, t }; }
    return best;
  }
  // Footprints on the desk (world x, z corners), and whether two of them overlap (by more than 1 cm).
  function footprint(o, lo, hi) {
    const c = Math.cos(o.a), s = Math.sin(o.a);
    return [[lo[0], lo[1]], [hi[0], lo[1]], [hi[0], hi[1]], [lo[0], hi[1]]].map(([x, z]) => [o.x + c * x + s * z, o.z - s * x + c * z]);
  }
  const boxPrint = (k) => { const [lo, hi] = ARR[k].box(); return footprint(LAYOUT_OBJ[k], [lo[0], lo[2]], [hi[0], hi[2]]); };
  function overlaps(A, B) {
    for (const P of [A, B]) for (let i = 0; i < 4; i++) {
      const p = P[i], q = P[(i + 1) % 4], ax = [q[1] - p[1], p[0] - q[0]], l = Math.hypot(ax[0], ax[1]) || 1;
      const pa = A.map((v) => (v[0] * ax[0] + v[1] * ax[1]) / l), pb = B.map((v) => (v[0] * ax[0] + v[1] * ax[1]) / l);
      if (Math.max(...pa) <= Math.min(...pb) + 0.01 || Math.max(...pb) <= Math.min(...pa) + 0.01) return false;
    }
    return true;
  }
  // What the reading camera would see, from the closed front cover through the open spreads to the
  // back cover: the holder and the Mac should stay out of it.
  function readingSees() {
    const v = readerView || cam.rect; if (!v) return [];
    const W = root.clientWidth, H = root.clientHeight, seen = new Set();
    for (const off of [-v.pageW / 2, 0, v.pageW / 2]) {
      const P = readingPose(Object.assign({}, v, { bookOffset: off }), W, H);
      const proj = m4.persp(P.fov, W / H, 0.03, 40);
      for (let c = 0; c < 4; c++) { proj[c * 4] += P.shift[0] * proj[c * 4 + 3]; proj[c * 4 + 1] += P.shift[1] * proj[c * 4 + 3]; }
      const M = m4.mul(proj, m4.look(P.eye, P.target, P.up));
      for (const k of ["holder", "mac"]) {
        const [lo, hi] = ARR[k].box(), o = LAYOUT_OBJ[k], T = m4.pose([o.x, 0, o.z], o.a, 0);
        for (let i = 0; i < 8; i++) {
          const q = m4.point(T, [i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]]);
          const cx = M[0] * q[0] + M[4] * q[1] + M[8] * q[2] + M[12], cy = M[1] * q[0] + M[5] * q[1] + M[9] * q[2] + M[13], cw = M[3] * q[0] + M[7] * q[1] + M[11] * q[2] + M[15];
          if (cw > 0 && Math.abs(cx / cw) < 1 && Math.abs(cy / cw) < 1) { seen.add(k); break; }
        }
      }
    }
    return [...seen];
  }
  const layoutJSON = () => JSON.stringify(Object.fromEntries(Object.entries(LAYOUT_OBJ).map(([k, o]) => [k, { x: +o.x.toFixed(3), z: +o.z.toFixed(3), a: +o.a.toFixed(3) }])));
  function layoutChanged(save) {
    hw.A = null;
    if (lib) { lib.setOrigin({ x: LIB.x, z: LIB.z, a: LIB.a }); libEnv(); }
    if (hw.cable) updateCable();
    if (save) try { localStorage.setItem(LAYOUT_KEY, layoutJSON()); } catch (_) { /* private mode */ }
    syncArrange(); dirty = true; kick();
  }
  // The paper's entrance and the version change (filled in by the paper section below).
  let replayEntrance = () => {}, discoveryChanged = () => {};
  /* ---------- The paper: lifts off the desk and floats beside the front disk (desk-paper.js) ---------- */
  // Each version has its own sheet size and printed layout; B uses two cards (the old one leaves as
  // the new one arrives). The pose and the shape come from desk-paper.js, the places from
  // desk-motion.js; this only steps the spring, uploads the deformed vertices and draws.
  const paper = { byVersion: {}, spring: null, swap: null, cur: 0, draws: [] };
  function paperSurface(v, i) {
    const S = window.DeskSlip;
    if (!S) return null;
    if (!S.surface) return S;                                  // the older single slip
    const key = v + i;
    return (paper.surfaces || (paper.surfaces = {}))[key] || (paper.surfaces[key] = S.surface(v));
  }
  function paperCard(v, i) {
    const DP = window.DeskPaper;
    const dims = (window.DeskSlip && window.DeskSlip.dims && window.DeskSlip.dims[v]) || { w: SLIP.w, l: SLIP.l };
    const mesh = DP.create({ w: dims.w, l: dims.l, cols: 24, rows: 32, thickness: 0.0006 });
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buf = (data, loc, size, usage) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, usage);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      return b;
    };
    const posBuf = buf(mesh.pos, 0, 3, gl.DYNAMIC_DRAW), norBuf = buf(mesh.nor, 1, 3, gl.DYNAMIC_DRAW);
    buf(mesh.uv, 2, 2, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    const parts = {};
    for (const p of mesh.parts) parts[p.name] = p;
    return { v, i, mesh, vao, parts, posBuf, norBuf, tex: texture(true), texVersion: -1, res: DP.newResult() };
  }
  function paperCards(v) { return paper.byVersion[v] || (paper.byVersion[v] = [paperCard(v, 0), paperCard(v, 1)]); }
  // Print the selection on the current card (B: the arriving card; the leaving one keeps its story).
  function paperShow(it, ctx) {
    const s = paperSurface(discovery, discovery === "b" ? paper.cur : 0);
    if (s && it) s.show(it, ctx);
  }
  function paperUp() {
    return cam.mode === "desk" && view.to === "disks" && view.t > 0.35 && load.dir === 0 && load.s <= 0 && !arranging();
  }
  function stepPaper(dt) {
    const DP = window.DeskPaper, M = Motion();
    if (!PAPER_LIVE || !DP || !gl || !M || !M.paperAirMatrix) { paper.draws.length = 0; return false; }
    if (!paper.spring) paper.spring = new DP.Spring({ x: 0, v: 0 });
    const sp = paper.spring, target = paperUp() ? 1 : 0, x0 = sp.x;
    if (reduceMotion) sp.set(target, 0); else sp.step(target, dt);
    let moving = sp.x !== x0 || !sp.settled(target, 1e-4);
    if (paper.swap) {
      paper.swap.t = Math.min(1, paper.swap.t + dt / (reduceMotion ? 0.01 : 0.5));
      if (paper.swap.t >= 1) paper.swap = null;
      moving = true;
    }
    // Poses and shapes for this frame.
    const A = anchors(), cards = paperCards(discovery), rest = M.paperRestMatrix(A), air = M.paperAirMatrix(A);
    paper.draws.length = 0;
    if (paper.swap && discovery === "b") {
      const o = cards[paper.cur ^ 1], n = cards[paper.cur], s = paper.swap;
      DP.swap(air, s.t, s.dir, "out", o.mesh, o.res); DP.swap(air, s.t, s.dir, "in", n.mesh, n.res);
      if (o.res.alpha > 0.01) paper.draws.push(o);
      if (n.res.alpha > 0.01) paper.draws.push(n);
    } else {
      const c = cards[discovery === "b" ? paper.cur : 0];
      DP.lift(rest, air, sp.x, sp.v || 0, c.mesh, c.res);
      paper.draws.push(c);
    }
    for (const c of paper.draws) {
      if (c.mesh.update(c.res.params)) {
        gl.bindBuffer(gl.ARRAY_BUFFER, c.posBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, c.mesh.pos);
        gl.bindBuffer(gl.ARRAY_BUFFER, c.norBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, c.mesh.nor);
      }
      const s = paperSurface(c.v, c.v === "b" ? c.i : 0);
      if (s && s.canvas && s.version !== c.texVersion) { upload(c.tex, s.canvas, true); c.texVersion = s.version; moving = true; }
    }
    return moving;
  }
  function drawPaper(u, W) {
    for (const c of paper.draws) {
      if (c.texVersion < 0) continue;                          // nothing printed yet
      const al = c.res.alpha ?? 1;
      gl.uniformMatrix4fv(u.uM, false, W(c.res.M));
      gl.bindVertexArray(c.vao);
      gl.bindTexture(gl.TEXTURE_2D, c.tex);
      setSurface(u, { mode: 2, rough: 0.85, spec: 0.03, alpha: al });
      drawPart(c, "face");
      setSurface(u, { color: [0.78, 0.75, 0.68], rough: 0.9, spec: 0.02, alpha: al });
      drawPart(c, "back");
      setSurface(u, { color: [0.62, 0.58, 0.5], rough: 0.9, spec: 0.02, alpha: al });
      drawPart(c, "edge");
    }
  }
  // The card in front (for picking and the small-view fallback): its matrix and size.
  function paperFront() {
    const c = paper.draws[paper.draws.length - 1];
    return c ? { M: c.res.M, w: c.mesh.w, l: c.mesh.l, y: c.mesh.thickness } : { M: slipM(), w: SLIP.w, l: SLIP.l, y: 0.002 };
  }
  replayEntrance = () => {
    if (cam.mode !== "desk") return;
    if (view.to !== "disks") goFocus("disks");
    if (paper.spring) paper.spring.set(0, 0);
    paper.swap = null; dirty = true; kick();
  };
  discoveryChanged = () => {
    paper.swap = null; paper.cur = 0;
    if (paper.spring) paper.spring.set(0, 0);                 // the new version's paper makes its entrance
    showSelection();
  };
  let arrEl = null;
  // The owner's camera editor (desk-editor.js) and the independent comparison selectors.
  function selGet(name) {
    if (name === "disk") return discovery;
    if (name === "magazineFlip") { try { return localStorage.getItem("mag-transition") || "a"; } catch (_) { return "a"; } }
    return sel[name];
  }
  function selSet(name, v) {
    if (name === "disk") { setDiscovery(v); return; }
    if (name === "magazineFlip") { if (/^[ab]$/.test(v)) try { localStorage.setItem("mag-transition", v); } catch (_) { /* private mode */ } return; }
    if (name === "library" && /^[ab]$/.test(v)) { sel.library = v; if (lib) lib.setLayout(v); }
    else if (name === "bookends" && /^(mixed|thinkers|sisyphus)$/.test(v)) { sel.bookends = v; if (lib) lib.setBookends(v, sel.bookendsSwap); }
    else if (name === "bookendsSwap") { sel.bookendsSwap = !!v; if (lib) lib.setBookends(sel.bookends, sel.bookendsSwap); }
    else return;
    saveSel(); hw.A = null;
    if ((view.to === "library" || view.to === "book") && cam.mode === "desk" && !arranging()) { view.from = cameraPose(canvas.width / Math.max(1, canvas.height)); view.to = "library"; view.t = 0; inspectId = null; }
    dirty = true; kick();
  }
  function editorApi() {
    const C = window.DeskCameras;
    const PLACE = { desk: "overview", playback: "screen", libraryA: "library", libraryB: "library", bookInspect: "book" };
    const placeOf = (v) => PLACE[v] || (/^disk[A-F]$/.test(v) ? "disks" : null);
    const clean = (P) => P && { eye: P.eye.slice(), target: P.target.slice(), up: (P.up || [0, 1, 0]).slice(), fov: P.fov || FOV };
    const defaultFor = (v) => {
      const pl = placeOf(v), M = Motion();
      if (pl) {
        const d0 = discovery, l0 = sel.library, b0 = inspectId;
        if (/^disk/.test(v)) discovery = v[4].toLowerCase();
        if (v === "libraryA") sel.library = "a"; if (v === "libraryB") sel.library = "b";
        if (v === "bookInspect" && !inspectId && window.DeskLibrary) inspectId = window.DeskLibrary.IDS[0];
        try { return clean(placeDefault(pl, anchors())); } finally { discovery = d0; sel.library = l0; inspectId = b0; }
      }
      if (v === "insertion" && M.insertionPose) return clean(M.insertionPose(anchors()));
      if (v === "ejection" && M.ejectionPose) return clean(M.ejectionPose(anchors()));
      const lp = hw.lamp ? m4.point(lampM(), hw.lamp.light.position) : null;
      return clean(C.defaults(v, { aspect: canvas.width / Math.max(1, canvas.height), mac: MAC, screen: SCREEN, slot: SLOT, bounds: CHASSIS_BOUNDS, holder: HOLDER, mag: MAG, library: LIB, shelf: LIB, lamp: lp && { x: lp[0], y: lp[1], z: lp[2] } }));
    };
    const go = (v) => {
      const pl = placeOf(v);
      if (/^disk[A-F]$/.test(v)) { if (discovery !== v[4].toLowerCase()) { setDiscovery(v[4].toLowerCase()); return; } }
      if (v === "libraryA" || v === "libraryB") selSet("library", v === "libraryA" ? "a" : "b");
      if (v === "bookInspect" && !inspectId && window.DeskLibrary) inspectId = window.DeskLibrary.IDS[0];
      if (pl && cam.mode === "desk" && !arranging()) goFocus(pl);
    };
    return {
      views: C.VIEWS,
      current: () => viewName(view.to) || "desk",
      go,
      pose: (v) => clean(C.get(v, undefined, { fallback: true })) || defaultFor(v),
      preview(v, pose) { editing = true; previewPose = pose; dirty = true; kick(); },
      commit() { editing = false; previewPose = null; dirty = true; kick(); },
      cancel() { editing = false; previewPose = null; dirty = true; kick(); },
      reset(v) { try { C.clear(v, C.currentClass()); } catch (_) { /* nothing saved */ } editing = false; previewPose = null; dirty = true; kick(); },
      replay(v) {
        const pl = placeOf(v); editing = false; previewPose = null;
        if (pl && cam.mode === "desk" && !arranging()) { view.from = overviewPose(anchors()); view.to = pl; view.t = 0; syncButtons(); }
        dirty = true; kick();
      },
      selectors: { get: selGet, set: selSet },
    };
  }
  function saveDiscCams() { try { localStorage.setItem(DISC_CAMS_KEY, JSON.stringify(discCams)); } catch (_) { /* private mode */ } }
  function syncDisc(note) {
    if (!arrEl) return;
    arrEl.querySelector(".desk-disc__name").textContent = discovery.toUpperCase() + " · " + DISC_NAMES[discovery];
    arrEl.querySelectorAll("button[data-v]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === discovery)));
    const c = { ...CAM_ZERO, ...(discCams[discovery] || {}) };
    arrEl.querySelectorAll(".desk-disc input[data-c]").forEach((r) => { r.value = c[r.dataset.c]; });
    if (note != null) arrEl.querySelector(".desk-disc__note").textContent = note;
  }
  // Switch version: the same selected item stays in front; the camera and the paper re-enter.
  function setDiscovery(v) {
    if (!/^[a-f]$/.test(v) || v === discovery) return;
    discovery = v;
    try { localStorage.setItem(DISC_KEY, v); } catch (_) { /* private mode */ }
    root.dataset.discovery = v;
    if (cam.mode === "desk" && !arranging()) {
      if (view.to === "disks") { view.from = cameraPose(canvas.width / Math.max(1, canvas.height)); view.t = 0; }
      else goFocus("disks");
    }
    discoveryChanged();
    syncDisc(""); dirty = true; kick();
  }
  function syncArrange() {
    if (!arrEl) return;
    syncDisc();
    root.classList.toggle("is-arranging", arr.on);
    root.classList.toggle("is-comparing", true);
    arrEl.querySelector('[data-a="toggle"]').textContent = arr.on ? "Try it out" : "Back to arranging";
    arrEl.querySelector(".desk-arrange__body").hidden = !arr.on;
    arrEl.querySelector(".desk-arrange__list").innerHTML = Object.entries(LAYOUT_OBJ).map(([k, o]) =>
      `<li${arr.sel === k ? ' class="is-sel"' : ""} data-k="${k}"><span>${ARR[k].label}</span><span>x ${o.x.toFixed(2)} · z ${o.z.toFixed(2)} · ${Math.round((o.a * 180) / Math.PI)}°</span></li>`).join("");
    const notes = [];
    const spread = footprint(MAG, [-1.5 * MAG.w, -MAG.l / 2], [MAG.w / 2, MAG.l / 2]);
    if (overlaps(spread, boxPrint("holder"))) notes.push("The open magazine would cover the holder.");
    if (overlaps(spread, boxPrint("mac"))) notes.push("The open magazine would run into the Mac.");
    if (overlaps(boxPrint("holder"), boxPrint("mac"))) notes.push("The holder overlaps the Mac or its keyboard.");
    const seen = readingSees().map((k) => (k === "mac" ? "the Mac" : "the disk holder"));
    if (seen.length) notes.push(`While reading you'd see ${seen.join(" and ")} at the edge of the page.`);
    const chk = arrEl.querySelector(".desk-arrange__check");
    chk.textContent = notes.length ? notes.join(" ") : "Clear: nothing overlaps, and the reading view sees only the magazine.";
    chk.classList.toggle("is-warn", notes.length > 0);
    arrEl.querySelector(".desk-arrange__json").textContent = layoutJSON();
  }
  if (COMPARE) {
    arrEl = document.createElement("div");
    arrEl.className = "desk-arrange";
    arrEl.innerHTML = `
      <section class="desk-disc" aria-label="Compare the disk discovery versions">
        <div class="desk-arrange__head"><strong>Disk mode</strong><span class="desk-disc__name"></span></div>
        <div class="desk-disc__versions" role="group" aria-label="Version">
          <button type="button" data-v="a" title="Face-on">A</button><button type="button" data-v="b" title="Archive">B</button><button type="button" data-v="c" title="Film">C</button><button type="button" data-v="d" title="Editorial">D</button><button type="button" data-v="e" title="Type only">E</button><button type="button" data-v="f" title="Browse by touch">F</button>
        </div>
        <p class="desk-disc__note"></p>
      </section>
      <section class="desk-camedit" aria-label="Cameras and comparisons"></section>
      <div class="desk-arrange__head"><strong>Arrange the desk</strong><button type="button" data-a="toggle">Try it out</button></div>
      <div class="desk-arrange__body">
        <p class="desk-arrange__help">Drag an object to move it. Shift-drag, or Q and E, to turn it. Arrow keys nudge the selected one (Shift for bigger steps). Drag the bare desk to look around; scroll to zoom. The dashed line is where the magazine lies open.</p>
        <ul class="desk-arrange__list"></ul>
        <p class="desk-arrange__check"></p>
        <pre class="desk-arrange__json"></pre>
        <div class="desk-arrange__btns"><button type="button" data-a="copy">Copy layout</button><button type="button" data-a="reset">Reset to default</button></div>
      </div>`;
    root.appendChild(arrEl);
    if (window.DeskEditor && window.DeskCameras) { try { window.DeskEditor.mount(arrEl.querySelector(".desk-camedit"), editorApi()); } catch (err) { console.warn("The camera editor didn't mount:", err); } }
    arrEl.addEventListener("input", (e) => {
      const r = e.target.closest(".desk-disc input[data-c]"); if (!r) return;
      discCams[discovery] = { ...CAM_ZERO, ...(discCams[discovery] || {}), [r.dataset.c]: +r.value };
      if (view.to !== "disks" && !arranging()) goFocus("disks");
      syncDisc("Not saved yet."); dirty = true; kick();
    });
    arrEl.addEventListener("click", (e) => {
      const v = e.target.closest("button[data-v]");
      if (v) { setDiscovery(v.dataset.v); v.blur(); return; }
      const dbtn = e.target.closest("button[data-d]");
      if (dbtn) {
        if (dbtn.dataset.d === "replay") replayEntrance();
        else if (dbtn.dataset.d === "save") { saveDiscCams(); syncDisc("Saved for version " + discovery.toUpperCase() + "."); }
        else if (dbtn.dataset.d === "camreset") { delete discCams[discovery]; saveDiscCams(); syncDisc("Back to the default camera."); dirty = true; kick(); }
        dbtn.blur(); return;
      }
      const li = e.target.closest("li[data-k]");
      if (li) { arr.sel = li.dataset.k; syncArrange(); return; }
      const b = e.target.closest("button[data-a]"); if (!b) return;
      if (b.dataset.a === "toggle") {
        arr.on = !arr.on; arr.drag = null;
        if (arr.on && (load.s > 0 || load.dir > 0)) eject();
        canvas.style.cursor = "";
        syncArrange(); dirty = true; kick();
      } else if (b.dataset.a === "copy") {
        const txt = layoutJSON();
        (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(
          () => { b.textContent = "Copied"; setTimeout(() => (b.textContent = "Copy layout"), 1400); },
          () => { const r = document.createRange(); r.selectNodeContents(arrEl.querySelector(".desk-arrange__json")); getSelection().removeAllRanges(); getSelection().addRange(r); });
      } else if (b.dataset.a === "reset") {
        for (const k in LAYOUT_OBJ) Object.assign(LAYOUT_OBJ[k], DEFAULT_LAYOUT[k]);
        try { localStorage.removeItem(LAYOUT_KEY); } catch (_) { /* fine */ }
        arr.target = null; layoutChanged(false);
      }
      b.blur();
    });
    syncArrange();
  }
  canvas.addEventListener("pointerdown", (e) => {
    if (!arranging() || e.button !== 0) return;
    const ray = rayAt(e.clientX, e.clientY); if (!ray) return;
    const hit = pickArr(ray), g = groundAt(ray);
    try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* synthetic pointer */ }
    if (hit && g) {
      const o = LAYOUT_OBJ[hit.key];
      arr.sel = hit.key;
      arr.drag = { kind: e.shiftKey || e.altKey ? "turn" : "move", key: hit.key, id: e.pointerId, g0: g, x: o.x, z: o.z, a: o.a, cx: e.clientX };
      canvas.style.cursor = "grabbing";
    } else arr.drag = { kind: "orbit", id: e.pointerId, cx: e.clientX, cy: e.clientY, az: arr.az, el: arr.el };
    syncArrange(); e.preventDefault();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!arranging()) return;
    const ray = rayAt(e.clientX, e.clientY); if (!ray) return;
    const D = arr.drag;
    if (!D || D.id !== e.pointerId) { const h = pickArr(ray); canvas.style.cursor = h ? "grab" : "move"; return; }
    if (D.kind === "orbit") {
      arr.az = D.az - (e.clientX - D.cx) * 0.006;
      arr.el = clamp(D.el + (e.clientY - D.cy) * 0.004, 0.12, 1.5);
      dirty = true; kick(); return;
    }
    const o = LAYOUT_OBJ[D.key];
    if (D.kind === "turn") o.a = D.a - (e.clientX - D.cx) * 0.01;
    else { const g = groundAt(ray); if (!g) return; o.x = D.x + g[0] - D.g0[0]; o.z = D.z + g[2] - D.g0[2]; }
    layoutChanged(false);
  });
  const endDrag = (e) => {
    const D = arr.drag; if (!D || D.id !== e.pointerId) return;
    arr.drag = null; canvas.style.cursor = "";
    if (D.kind !== "orbit") layoutChanged(true);
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  function arrangeWheel(e) {
    const dv = e.deltaY || e.deltaX;
    if (e.shiftKey && arr.sel) { LAYOUT_OBJ[arr.sel].a -= Math.sign(dv) * 0.04; layoutChanged(true); return; }
    arr.dist = clamp(arr.dist * Math.exp(dv * 0.0015), 1.2, 16);
    dirty = true; kick();
  }
  function arrangeKey(e) {
    const o = arr.sel && LAYOUT_OBJ[arr.sel], k = e.key, step = e.shiftKey ? 0.1 : 0.02, turn = e.shiftKey ? 0.2 : 0.05;
    if (k === "Escape") { if (arr.sel) { arr.sel = null; syncArrange(); } else leave(); return true; }
    if (!o) return false;
    if (k === "ArrowLeft") o.x -= step;
    else if (k === "ArrowRight") o.x += step;
    else if (k === "ArrowUp") o.z -= step;
    else if (k === "ArrowDown") o.z += step;
    else if (k === "q" || k === "Q") o.a += turn;
    else if (k === "e" || k === "E") o.a -= turn;
    else return false;
    layoutChanged(true);
    return true;
  }

  window.MagDesk = {
    arrive, leave, select, activate, eject, setGroup, syncReader,
    get open() { return open; }, get ready() { return ready; }, get items() { return items.slice(); },
    pickAt(x, y, all) { const h = pick(x, y); if (all) { const hh = pickHardware(rayAt(x, y)); return { scene: h && h.kind, hw: hh && hh.kind, t: hh && hh.t }; } return h ? h.kind : null; },   // QA: what a click at (x, y) would hit
    debug() {
      const sel = curItem(), f = [...disks.values()].find((d) => !d.leaving && Math.round(d.pos) === 0 && !(sift.active && sift.active.d === d));
      return { selectedId: sel ? sel.id : null, frontId: f ? f.id : null, frontLabelId: f ? f.labelId || null : null,
        sifting: !!sift.active || sift.queue.length > 0, counter: countN.textContent, loadTargetId: sel ? sel.id : null,
        loadId: load.id, mountedId: (hostEl.querySelector(".mac-screen") || {}).dataset ? hostEl.querySelector(".mac-screen")?.dataset.itemId || null : null, mode: discovery };
    },
    get state() { return { cam: cam.mode, camT: cam.t, load: { ...load }, focus: view.to, focusT: view.t, power, cur, selectedId: curItem() && curItem().id, liveShown, expanded, disks: disks.size, reading, open, dpr }; },
  };
})();
