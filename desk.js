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

  const MODEL = "media/models/mac";
  const FOV = (30 * Math.PI) / 180;
  let SCREEN = { x0: -0.662, x1: 0.129, y0: 0.301, y1: 0.908, z: 0.273 };   // from mac.json
  const SLOT = { x: (-0.267 + 0.068) / 2, y: 0.314, z: 0.286 };            // the floppy drive opening
  /* Spatial plan (model units; the Mac body spans x −0.76…0.22, its keyboard to z 0.8, mouse to x 0.84):
     closed magazine  x −2.46…−1.84   (spine at −2.46; it opens to the LEFT, away from everything)
     open spread      x −3.08…−1.84   page-turn envelope rises over the spine only, ≤ 0.62 high
     clearance        0.64 from the cover's fore-edge to the holder, so the reading camera (straight
                      down from 1.93 above the page) keeps the holder and disks out of frame
     acrylic holder   x −1.20…−0.84, z 0.08…0.36, presenting disks to z ≈ 0.5
     disk path        from the holder front, over the keyboard at y > 0.3, into the slot at x −0.10
     Nothing moves to suit a view: the camera does the framing. */
  const MAG = { x: -2.15, z: 0.6, a: 0.06, w: 0.62, l: 0.805, t: 0.016 };  // the closed magazine (centre)
  const HOLDER = { x: -1.02, z: 0.36, a: 0.2 };                            // bottom-front-centre, turned to the viewer
  const MAC = { x: 0, z: 0, a: 0 };                                          // the Mac with its keyboard and mouse (one model)
  const macM = () => m4.pose([MAC.x, 0, MAC.z], MAC.a, 0);
  // ?arrange: drag the objects about the desk. An arrangement saved in this browser applies on
  // every visit (with or without ?arrange) until it is reset, so it can be tried for real.
  const ARRANGE = new URLSearchParams(location.search).has("arrange");
  const LAYOUT_KEY = "mag-desk-layout-v1";
  const LAYOUT_OBJ = { magazine: MAG, holder: HOLDER, mac: MAC };
  const DEFAULT_LAYOUT = JSON.parse(JSON.stringify({ magazine: { x: MAG.x, z: MAG.z, a: MAG.a }, holder: HOLDER, mac: MAC }));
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
      <button class="desk-back" type="button" title="Back to the paper (Esc)">The paper <kbd>Esc</kbd></button>
    </header>
    <div class="desk-cap" aria-live="polite">
      <div class="desk-cap__kicker"></div>
      <h2 class="desk-cap__title"></h2>
      <div class="desk-cap__meta"></div>
      <div class="desk-cap__status" hidden></div>
    </div>
    <div class="desk-count"><button type="button" class="desk-count__prev" aria-label="Previous disk">‹</button><span class="desk-count__n"></span><button type="button" class="desk-count__next" aria-label="Next disk">›</button></div>
    <div class="desk-actions">
      <button type="button" class="desk-load">Load disk <kbd>↵</kbd></button>
      <button type="button" class="desk-eject" hidden>Eject <kbd>Esc</kbd></button>
      <button type="button" class="desk-expand" hidden>Expand</button>
    </div>
    <p class="desk-hint">← → sift the disks · ↵ load · Esc eject, then back to the paper · click the magazine to read it again</p>
    <p class="desk-empty" hidden>Nothing to show here in this edition.</p>`;
  document.body.appendChild(root);
  const $ = (s) => root.querySelector(s);
  const canvas = $(".desk-gl"), screenEl = $(".desk-screen"), hostEl = $(".desk-screen__content");
  const cap = { kicker: $(".desk-cap__kicker"), title: $(".desk-cap__title"), meta: $(".desk-cap__meta"), status: $(".desk-cap__status") };
  const countEl = $(".desk-count"), countN = $(".desk-count__n");
  const btnLoad = $(".desk-load"), btnEject = $(".desk-eject"), btnExpand = $(".desk-expand");

  /* ---------- State ---------- */
  let gl = null, ready = false, open = false, raf = 0, lastT = 0, clock = 0;
  let all = [], items = [], group = "all", cur = 0;
  let model = null, prog = {}, quad = null, floppy = null, holder = null, magMesh = null;
  let screenTex = null, screenCanvas = null, screenCtx = null, coverTex = null, coverFrame = -1, coverFallback = null;
  let atlas = null, atlasTex = null, atlasVersion = -1;
  const disks = new Map();          // item id → disk (pooled: only the shown window has one)
  const cells = [];                 // atlas cell → item id (least recently used are recycled)
  const load = { s: 0, dir: 0, id: null };          // drive: 0 presented … 1 fully inserted
  const lean = { t: 0, target: 0 };                 // camera: 0 at the desk, 1 square on to the screen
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
  function meshVAO(m) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const put = (data, loc, size) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    };
    put(m.pos, 0, 3); put(m.nor, 1, 3); put(m.uv, 2, 2);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    const parts = {};
    for (const p of m.parts) parts[p.name] = p;
    return { vao, parts, slots: m.slots };
  }

  /* ---------- Shaders ---------- */
  const LIGHT = `
    vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
    vec3 lightUp(vec3 base, vec3 N, vec3 V, float rough, float specK, float metal) {
      vec3 Ls[3]; vec3 Cs[3];
      Ls[0] = normalize(vec3(-0.55, 0.85, 0.75)); Cs[0] = vec3(1.0, 0.95, 0.88) * 2.6;   // key, warm
      Ls[1] = normalize(vec3(0.95, 0.3, 0.45));   Cs[1] = vec3(0.62, 0.72, 0.95) * 0.7;  // fill, cool
      Ls[2] = normalize(vec3(0.3, 0.55, -1.0));   Cs[2] = vec3(1.0) * 1.6;                // rim
      float shin = clamp(2.0 / max(rough * rough * rough * rough, 1e-4) - 2.0, 4.0, 2048.0);
      float F = specK + (1.0 - specK) * pow(1.0 - max(dot(N, V), 0.0), 5.0);
      vec3 specCol = mix(vec3(1.0), base, metal);
      vec3 c = base * mix(vec3(0.05, 0.05, 0.055), vec3(0.2, 0.21, 0.24), N.y * 0.5 + 0.5) * (1.0 - 0.6 * metal);
      for (int i = 0; i < 3; i++) {
        float nl = max(dot(N, Ls[i]), 0.0);
        vec3 H = normalize(Ls[i] + V);
        float sp = pow(max(dot(N, H), 0.0), shin) * (shin + 8.0) / 25.0;
        c += Cs[i] * nl * (base * (1.0 - F) * (1.0 - metal) + specCol * sp * F);
      }
      // A soft studio reflection for metal: the room's light from above.
      c += metal * base * mix(0.08, 0.55, smoothstep(-0.2, 0.9, reflect(-V, N).y));
      return c;
    }`;
  const VS_MODEL = `#version 300 es
    in vec3 aPos; in vec3 aNor; in vec2 aUV;
    uniform mat4 uVP, uM;
    out vec3 vW, vN; out vec2 vUV;
    void main() { vec4 w = uM * vec4(aPos, 1.0); vW = w.xyz; vN = mat3(uM) * aNor; vUV = aUV; gl_Position = uVP * w; }`;
  // One surface shader for everything on the desk. uMode: 0 lit colour · 1 the CRT · 2 a printed
  // texture (cover or tape label) · 3 the page block's layered edges · 4 acrylic.
  const FS_MODEL = `#version 300 es
    precision highp float;
    in vec3 vW, vN; in vec2 vUV; out vec4 o;
    uniform vec3 uColor, uCam; uniform float uRough, uSpec, uMetal, uMode, uFade, uGlow, uPower, uLit, uAlpha, uPad;
    uniform vec4 uRect; uniform sampler2D uTex;
    ${LIGHT}
    float hash(float n) { return fract(sin(n) * 43758.5453); }
    void main() {
      vec3 N = normalize(vN);
      bool facing = gl_FrontFacing != (uFade > 0.0);   // the reflection flips the winding
      if (!facing) N = -N;
      vec3 V = normalize(uCam - vW);
      vec3 c; float a = 1.0;
      if (uMode > 0.5 && uMode < 1.5) {
        // The CRT: the picture glows from behind curved glass; uPower runs the warm-up.
        vec2 uv = vec2(vUV.x, 1.0 - vUV.y);
        vec2 q = (uv - 0.5) * 2.0;
        float corner = 1.0 - smoothstep(0.86, 1.0, length(max(abs(q) - 0.66, 0.0)) / 0.34);
        vec3 pic = pow(texture(uTex, uv).rgb, vec3(2.2));
        float rows = 0.94 + 0.06 * sin(uv.y * 1900.0);
        float vig = 1.0 - 0.34 * pow(length(q) / 1.414, 2.4);
        float open = smoothstep(0.0, 0.25, uPower), tall = smoothstep(0.25, 1.0, uPower);
        float band = step(abs(q.y), max(0.012, tall)) * step(abs(q.x), open);
        float flash = (1.0 - tall) * open * 2.5;
        c = (pic * rows * vig * corner * (1.0 + 0.2 * uGlow) + vec3(0.8, 0.9, 1.0) * flash) * band;
        float F = 0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 H = normalize(normalize(vec3(-0.55, 0.85, 0.75)) + V);
        c += vec3(0.9) * pow(max(dot(N, H), 0.0), 220.0) * 0.55 + vec3(0.05, 0.055, 0.06) * F * 4.0 + vec3(0.012, 0.014, 0.013);
      } else if (uMode > 1.5 && uMode < 2.5) {
        // Printed: the cover (3:4 artwork centred on its dark page) or a tape label from the atlas.
        vec2 uv = vUV;
        vec3 base = vec3(0.0060, 0.0060, 0.0050);
        if (uPad > 0.0) uv.x = (uv.x - uPad) / (1.0 - 2.0 * uPad);
        if (uv.x >= 0.0 && uv.x <= 1.0) base = pow(texture(uTex, mix(uRect.xy, uRect.zw, uv)).rgb, vec3(2.2));
        vec3 lit = lightUp(base, N, V, uRough, uSpec, 0.0);
        c = mix(base, lit, uLit);
      } else if (uMode > 2.5 && uMode < 3.5) {
        // Page block: sheets stacked edge-on, slightly uneven, cover stock at top and bottom.
        float y = vUV.y, s = y * 110.0;
        float sheet = 0.9 + 0.07 * step(0.55, fract(s)) + 0.03 * hash(floor(s) + floor(vUV.x * 6.0));
        float stock = step(y, 0.06) + step(0.94, y);
        vec3 paper = vec3(0.7, 0.68, 0.62) * sheet * (0.82 + 0.18 * sin(3.14159 * y));
        vec3 base = mix(paper, vec3(0.006, 0.006, 0.005), stock);
        c = lightUp(base, N, V, 0.8, 0.02, 0.0);
      } else if (uMode > 3.5) {
        // Acrylic: barely tinted, bright where seen at a glancing angle and along polished edges.
        float F = 0.04 + 0.96 * pow(1.0 - abs(dot(N, V)), 4.0);
        vec3 H = normalize(normalize(vec3(-0.55, 0.85, 0.75)) + V);
        float sp = pow(max(dot(N, H), 0.0), 180.0);
        c = uColor * 0.08 + vec3(0.75, 0.78, 0.8) * F * 0.55 + vec3(1.0) * sp * 1.4;
        a = clamp(uAlpha + F * 0.45 + sp, 0.0, 0.92);
      } else {
        c = lightUp(uColor, N, V, uRough, uSpec, uMetal);
      }
      if (!(uMode > 1.5 && uMode < 2.5 && uLit < 1.0)) c = aces(c * 0.95);
      else c = mix(c, aces(c * 0.95), uLit);
      if (uFade > 0.0) a *= uFade * clamp(1.0 + vW.y * 2.6, 0.0, 1.0);   // the reflection fades out
      o = vec4(pow(c, vec3(1.0 / 2.2)) * a, a);
    }`;
  const VS_QUAD = `#version 300 es
    in vec2 aQ; uniform mat4 uVP, uM; out vec2 vQ; out vec3 vW;
    void main() { vQ = aQ; vec4 w = uM * vec4(aQ.x - 0.5, aQ.y - 0.5, 0.0, 1.0); vW = w.xyz; gl_Position = uVP * w; }`;
  const FS_BG = `#version 300 es
    precision highp float;
    in vec2 vQ; out vec4 o; uniform float uAspect;
    void main() {
      vec2 p = (vQ - vec2(0.5, 0.42)) * vec2(uAspect, 1.0);
      float g = exp(-dot(p, p) * 1.6);
      vec3 c = mix(vec3(0.028, 0.028, 0.026), vec3(0.16, 0.155, 0.145), g);
      float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
      o = vec4(c + (n - 0.5) / 255.0, 1.0);
    }`;
  // Soft contact shadows on the desk: the Mac and keyboard, then up to six turned boxes (the
  // magazine, the holder, a presented disk…), each with its own softness and strength.
  const FS_FLOOR = `#version 300 es
    precision highp float;
    in vec2 vQ; in vec3 vW; out vec4 o;
    uniform vec4 uBody; uniform vec4 uBox[6]; uniform vec3 uBoxK[6];
    uniform vec3 uEye; uniform vec3 uMac; uniform vec4 uOut; uniform float uOutA, uArr;
    float box(vec2 p, vec2 c, vec2 h) { return length(max(abs(p - c) - h, 0.0)); }
    float hash2(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 q) { vec2 i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y); }
    void main() {
      vec2 p = vW.xz;
      float cm = cos(uMac.z), sm = sin(uMac.z);
      vec2 pm = mat2(cm, sm, -sm, cm) * (p - uMac.xy);                // into the Mac's own frame
      float body = box(pm, uBody.xy, uBody.zw);
      float kb = box(pm, vec2(-0.3, 0.6), vec2(0.42, 0.14));
      vec2 r = pm - vec2(uBody.x, 0.15);
      float s = 0.55 * exp(-body * body * 160.0) + 0.3 * exp(-kb * kb * 400.0) + 0.22 * exp(-dot(r, r) * 1.0);
      for (int i = 0; i < 6; i++) {
        float ca = cos(uBoxK[i].x), sa = sin(uBoxK[i].x);
        vec2 q = mat2(ca, sa, -sa, ca) * (p - uBox[i].xy);
        float d = box(q, vec2(0.0), uBox[i].zw);
        s += uBoxK[i].z * exp(-d * d * uBoxK[i].y);
      }
      // The desk itself: one dark, finely grained surface in world space, lit by a broad pool of
      // light over the work area. The same surface lies under the open magazine and the Mac.
      float grain = 0.6 * noise(p * vec2(9.0, 140.0)) + 0.4 * noise(p * vec2(31.0, 420.0));
      float pool = exp(-dot(p - vec2(-0.9, 0.35), p - vec2(-0.9, 0.35)) * 0.16);
      vec3 desk = vec3(0.105, 0.098, 0.09) * (0.55 + 0.75 * pool) * (0.93 + 0.1 * grain);
      float far = smoothstep(4.0, 11.0, length(vW - uEye));            // into the dark beyond
      desk = mix(desk, vec3(0.03, 0.029, 0.027), far);
      desk *= 1.0 - clamp(s, 0.0, 0.85);
      if (uArr > 0.0) {                                                   // ?arrange: the open spread's footprint
        float co = cos(uOutA), so = sin(uOutA);
        vec2 q = mat2(co, so, -so, co) * (p - uOut.xy), e = abs(q) - uOut.zw;
        float sd = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0);
        float line = (1.0 - smoothstep(0.004, 0.009, abs(sd))) * step(0.45, fract((q.x + q.y) * 12.0));
        desk += vec3(0.55, 0.45, 0.3) * line;
      }
      o = vec4(desk * 0.86, 0.86);                                         // reflections show through a little
    }`;

  /* ---------- The Mac ---------- */
  async function loadModel() {
    const [meta, bin] = await Promise.all([
      fetch(MODEL + ".json").then((r) => r.json()),
      fetch(MODEL + ".bin").then((r) => r.arrayBuffer()),
    ]);
    if (meta.screen) SCREEN = meta.screen;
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

  /* ---------- Disks: poses ---------- */
  const holderM = () => m4.pose([HOLDER.x, 0, HOLDER.z], HOLDER.a, 0);
  // Standing in slot k of the holder: shutter up, label to the viewer, leaning back a little.
  function slotPose(k) {
    const s = (holder && holder.slots && holder.slots[k]) || { y: 0.009, z: -0.016 - k * 0.019, tilt: -0.12 };
    return standingPose([0, s.y, s.z], -s.tilt);   // holder slots: negative tilt leans back
  }
  // In front of the holder, lifted toward the reader: the disk being offered.
  const presentedPose = () => standingPose([0.0, 0.05, 0.13], 0.2, 0.08);
  function standingPose(bottomLocal, lean, yawExtra = 0) {
    const pitch = Math.PI / 2 - lean;
    const H = holderM(), yaw = HOLDER.a + yawExtra;
    // Centre = bottom-edge point − R·(0, 0, l/2)  (the disk's rear edge is its bottom when standing).
    const R = m4.pose([0, 0, 0], yaw, pitch), back = m4.dir(R, [0, 0, DISK.l / 2]);
    return { p: sub(m4.point(H, bottomLocal), back), yaw, pitch };
  }
  const alignedPose = () => ({ p: m4.point(macM(), [SLOT.x, SLOT.y, SLOT.z + DISK.l / 2 + 0.07]), yaw: MAC.a, pitch: 0 });
  const insertedPose = () => ({ p: m4.point(macM(), [SLOT.x, SLOT.y, SLOT.z - DISK.l / 2 - 0.012]), yaw: MAC.a, pitch: 0 });
  const bez = (a, b, c, d, t) => { const u = 1 - t; return add(add(scl(a, u * u * u), scl(b, 3 * u * u * t)), add(scl(c, 3 * u * t * t), scl(d, t * t * t))); };
  function lerpPose(A, B, t, lift) {
    const p = lift ? bez(A.p, add(A.p, [0, lift, 0]), add(B.p, [0, lift * 0.5, 0]), B.p, t) : lerp3(A.p, B.p, t);
    const dyaw = Math.atan2(Math.sin(B.yaw - A.yaw), Math.cos(B.yaw - A.yaw));   // the short way round
    return { p, yaw: A.yaw + dyaw * t, pitch: lerp(A.pitch, B.pitch, t) };
  }
  // The drive's path: presented → aligned with the slot (flat, label up, shutter first) → inside.
  function drivePose(s) {
    const P = presentedPose(), A = alignedPose(), I = insertedPose();
    if (s <= 0.62) return lerpPose(P, A, ease(s / 0.62), 0.14);
    return lerpPose(A, I, ease((s - 0.62) / 0.38), 0);
  }

  // Where each disk should be: the chosen one presented (or in the drive), the next ones standing
  // in the holder in order, wrapping round like a file you flip through.
  const targetOf = (k) => (k < 0 ? presentedPose() : slotPose(k));
  function layoutDisks(animate) {
    const N = items.length, want = new Map();
    if (N) {
      want.set(curItem().id, -1);
      for (let k = 0; k < Math.min(SHOWN, N - 1); k++) want.set(items[(cur + 1 + k) % N].id, k);
    }
    // Disks leaving the window rise out of the back of the holder and are recycled.
    for (const [id, d] of disks) if (!want.has(id) && !d.leaving) { d.leaving = true; moveDisk(d, d.slot, null, animate); }
    for (const [id, k] of want) {
      let d = disks.get(id);
      if (!d) {
        const it = items.find((x) => x.id === id);
        d = { id, item: it, slot: null, pose: null, anim: null, leaving: false, cell: cellFor(it) };
        disks.set(id, d);
        const T = targetOf(k);   // new disks drop in at their slot from above
        d.pose = animate ? { p: add(T.p, [0, 0.45, 0]), yaw: T.yaw, pitch: T.pitch } : T;
        d.slot = animate ? null : k;
      }
      d.leaving = false;
      moveDisk(d, d.slot, k, animate);
    }
  }
  function moveDisk(d, from, to, animate) {
    if (from === to && !d.anim) return;
    const target = to == null ? (() => { const T = slotPose(SHOWN - 1); return { p: add(T.p, [0, 0.5, -0.05]), yaw: T.yaw, pitch: T.pitch }; })() : targetOf(to);
    // Leaving or entering the holder means lifting clear of its lip (and of the disks behind).
    const crosses = (from == null) !== (to == null) || (from === -1) !== (to === -1) || Math.abs((from ?? 0) - (to ?? 0)) > 1;
    const lift = crosses ? (from === -1 || to === -1 ? 0.2 : 0.42) : 0.02;
    d.slot = to;
    if (!animate || reduceMotion || !d.pose) { d.pose = target; d.anim = null; if (to == null) disks.delete(d.id); return; }
    d.anim = { from: d.pose, to: target, t: 0, dur: crosses ? 0.5 : 0.32, lift };
  }
  function stepDiskAnims(dt) {
    for (const d of disks.values()) {
      if (!d.anim) continue;
      d.anim.t = Math.min(1, d.anim.t + dt / d.anim.dur);
      d.pose = lerpPose(d.anim.from, d.anim.to, ease(d.anim.t), d.anim.lift);
      if (d.anim.t >= 1) { d.anim = null; if (d.leaving) disks.delete(d.id); }
    }
  }
  function diskMatrix(d) {
    const P = d.id === load.id && load.s > 0 ? drivePose(load.s) : d.pose;
    return m4.pose(P.p, P.yaw, P.pitch);
  }

  /* ---------- Tape labels ---------- */
  function cellFor(it) {
    if (!atlas || !it) return -1;
    let c = cells.indexOf(it.id);
    if (c >= 0) return c;
    c = cells.length < atlas.cells ? cells.length : cells.findIndex((id) => !disks.has(id));
    if (c < 0) c = 0;
    cells[c] = it.id;
    const LA = window.DeskObjects.LabelAtlas;
    atlas.draw(c, { type: it.type || TYPE[it.kind] || "MEDIA", title: it.label || (LA.shortTitle ? LA.shortTitle(it.title || "Untitled") : it.title) });
    return c;
  }

  /* ---------- The CRT picture for the chosen item (before it's loaded) ---------- */
  const F = { ui: "Inter, system-ui, sans-serif", serif: "Newsreader, Georgia, serif", mono: "'IBM Plex Mono', ui-monospace, monospace", mast: "UnifrakturMaguntia, serif" };
  const imgCache = new Map();
  function loadImage(src) {
    if (!src) return Promise.resolve(null);
    if (!imgCache.has(src)) imgCache.set(src, new Promise((res) => {
      const im = new Image(); im.crossOrigin = "anonymous"; im.decoding = "async";
      im.onload = () => res(im); im.onerror = () => res(null); im.src = src;
    }));
    return imgCache.get(src);
  }
  const thumbOf = (it) => (it ? it.poster || (it.youtube ? `https://i.ytimg.com/vi/${encodeURIComponent(it.youtube)}/hqdefault.jpg` : "") : "");
  function wrapText(ctx, text, x, y, maxW, lh, maxLines) {
    const words = String(text || "").split(/\s+/).filter(Boolean); let line = "", n = 0;
    for (const word of words) {
      const test = line ? line + " " + word : word;
      if (ctx.measureText(test).width > maxW && line) {
        if (++n === maxLines) { ctx.fillText(line.replace(/[,;:.]?$/, "…"), x, y); return y + lh; }
        ctx.fillText(line, x, y); y += lh; line = word;
      } else line = test;
    }
    if (line) { ctx.fillText(line, x, y); y += lh; }
    return y;
  }
  const domainOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (_) { return ""; } };
  let screenToken = 0;
  async function drawScreen(it, state) {
    const token = ++screenToken;
    const im = it ? await loadImage(thumbOf(it)) : null;
    if (token !== screenToken || !screenCtx) return;
    const W = screenCanvas.width, H = screenCanvas.height, x = screenCtx;
    x.fillStyle = "#ECE7DB"; x.fillRect(0, 0, W, H);
    const m = 70;
    x.fillStyle = "#121210"; x.font = `52px ${F.mast}`; x.textBaseline = "alphabetic"; x.textAlign = "left";
    x.fillText("The McLaughlin Times", m, 110);
    x.font = `600 20px ${F.ui}`; x.textAlign = "right";
    x.fillText(state === "loading" ? "READING DISK…" : "ON SCREEN", W - m, 104); x.textAlign = "left";
    x.fillRect(m, 132, W - 2 * m, 3);
    if (!it) { x.font = `italic 40px ${F.serif}`; x.fillText("Choose a disk.", m, 300); pushScreen(); return; }
    const N = items.length, i = ((cur % N) + N) % N;
    x.fillStyle = "#D2462B"; x.font = `600 22px ${F.mono}`;
    x.fillText(`${String(i + 1).padStart(2, "0")} / ${String(N).padStart(2, "0")}`, m, 196);
    x.fillStyle = "#1E3A4C"; x.font = `700 22px ${F.ui}`;
    x.fillText([it.type || TYPE[it.kind], it.publisher || it.creator].filter(Boolean).join("  ·  ").toUpperCase(), m + 130, 196);
    const hasPic = !!im, colW = hasPic ? W * 0.5 - m : W - 2 * m;
    x.fillStyle = "#121210"; x.font = `600 ${hasPic ? 58 : 72}px ${F.serif}`;
    let y = wrapText(x, it.title, m, 290, colW, hasPic ? 66 : 80, hasPic ? 6 : 5);
    x.font = `italic 30px ${F.serif}`; x.fillStyle = "#333";
    const meta = [it.minutes ? `${it.minutes} min` : "", it.duration || "", domainOf(it.url)].filter(Boolean).join("  ·  ");
    if (meta) wrapText(x, meta, m, y + 30, colW, 40, 2);
    if (hasPic) {
      const px = W * 0.5 + 10, pw = W - m - px, ph = Math.min(H - 330, pw * 0.75);
      const iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height, s = Math.max(pw / iw, ph / ih);
      x.save(); x.beginPath(); x.rect(px, 230, pw, ph); x.clip();
      x.filter = "grayscale(1) contrast(1.08)";
      try { x.drawImage(im, px + (pw - iw * s) / 2, 230 + (ph - ih * s) / 2, iw * s, ih * s); } catch (_) { /* tainted or broken */ }
      x.restore(); x.filter = "none";
    }
    x.fillStyle = "#121210"; x.fillRect(m, H - 120, W - 2 * m, 2);
    x.font = `600 24px ${F.ui}`;
    x.fillText(state === "loading" ? "Loading…" : "Insert the disk to open  ↵", m, H - 74);
    pushScreen();
  }
  const pushScreen = () => { if (gl && screenTex) { try { upload(screenTex, screenCanvas, true); } catch (_) { /* a cross-origin picture */ } } kick(); };

  /* ---------- Caption, count, buttons ---------- */
  function caption() {
    const it = curItem();
    cap.status.hidden = true; cap.status.textContent = "";
    if (!it) { cap.kicker.textContent = cap.title.textContent = cap.meta.textContent = countN.textContent = ""; return; }
    const N = items.length, i = ((cur % N) + N) % N;
    cap.kicker.textContent = [it.type || TYPE[it.kind], it.publisher || it.creator].filter(Boolean).join(" · ");
    cap.title.textContent = it.title || "";
    cap.meta.textContent = [it.description, it.minutes ? `${it.minutes} min` : it.duration, domainOf(it.url)].filter(Boolean).join(" · ");
    countN.textContent = `${String(i + 1).padStart(2, "0")} / ${String(N).padStart(2, "0")}`;
  }
  function syncButtons() {
    const loaded = load.dir > 0 || load.s >= 1;
    btnLoad.hidden = loaded || !items.length; btnEject.hidden = !loaded;
    btnExpand.hidden = !loaded || !liveShown;
    btnExpand.textContent = expanded ? "Shrink" : "Expand";
    root.classList.toggle("is-loaded", loaded);
  }

  /* ---------- Choosing, loading, ejecting ---------- */
  function select(i, animate = true) {
    if (!items.length) { layoutDisks(animate); caption(); drawScreen(null); syncButtons(); return; }
    const N = items.length;
    cur = ((i % N) + N) % N;
    layoutDisks(animate);
    caption(); syncButtons();
    drawScreen(curItem(), null);
    kick();
  }
  function step(d) {
    if (!items.length || cam.mode !== "desk") return;
    if (load.s > 0 || load.dir > 0) {
      // On the screen already: go straight to the next item. The old disk drops back into the
      // holder, the new one is the one in the drive; no loading ritual between items.
      unmountLive();
      const N = items.length;
      cur = (((cur + d) % N) + N) % N;
      load.id = curItem().id; load.s = 1; load.dir = 1;
      layoutDisks(true);
      caption();
      drawScreen(curItem(), "loading");
      mountLive(curItem());
      return;
    }
    select(cur + d);
  }
  function activate() {
    const it = curItem();
    if (!it || cam.mode !== "desk" || load.dir > 0) return;   // guard double activation
    load.id = it.id; load.dir = 1;
    drawScreen(it, "loading");
    mountLive(it);                          // in the gesture, so a video may start with sound
    syncButtons(); kick();
  }
  function eject() {
    if (load.s <= 0 && load.dir <= 0) return false;
    if (expanded) setExpanded(false);
    unmountLive();
    load.dir = -1; lean.target = 0;
    drawScreen(curItem(), null);
    syncButtons(); kick();
    return true;
  }
  function setGroup(g) {
    if (!GROUPS[g] || g === group) return;
    if (load.s > 0 || load.dir > 0) { unmountLive(); load.s = 0; load.dir = 0; load.id = null; lean.target = 0; }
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
          const msg = st.reason || (st.state === "missing" ? "The source link is missing from this edition's feed." : "");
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
    syncButtons(); kick();
  }
  // Pin the live layer to the glass (or, expanded, to a large panel over the desk).
  function placeLive(w, h) {
    if (screenEl.hidden) return;
    const show = lean.t >= 0.999 && load.s >= 1 && cam.mode === "desk";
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
  // The desk view: the Mac dominant, the holder beside it, the magazine at the edge of the frame.
  function deskPose(aspect) {
    // Framed on the holder, drawn halfway toward the Mac if the Mac has been moved (?arrange).
    const target = [HOLDER.x + 0.04 + MAC.x * 0.5, 0.3, HOLDER.z + MAC.z * 0.5], az = 0.12, el = 0.24, dist = 5.0 * Math.max(1, 1.5 / aspect);
    return { eye: [target[0] + Math.sin(az) * Math.cos(el) * dist, target[1] + Math.sin(el) * dist, target[2] + Math.cos(az) * Math.cos(el) * dist], target, up: [0, 1, 0], fov: FOV, shift: [0, 0] };
  }
  // Square on to the glass, the picture filling a comfortable part of the view.
  function screenPose(aspect) {
    const sc = [(SCREEN.x0 + SCREEN.x1) / 2, (SCREEN.y0 + SCREEN.y1) / 2, SCREEN.z], M = macM();
    // The glass fills about 58% of the view height, lifted a little so the caption and the controls
    // below it stay clear of the bezel.
    const fit = Math.max((SCREEN.y1 - SCREEN.y0) / 0.58, (SCREEN.x1 - SCREEN.x0) / 0.62 / aspect);
    const d = fit / 2 / Math.tan(FOV / 2);
    return { eye: m4.point(M, [sc[0], sc[1] + d * 0.03, sc[2] + d]), target: m4.point(M, sc), up: [0, 1, 0], fov: FOV, shift: [0, 0.1] };
  }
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
    if (cam.mode === "reading") return readingPose(readerView, W, H);
    if (arranging()) return arrangePose(aspect);
    const settled = mixPose(deskPose(aspect), screenPose(aspect), ease(lean.t));
    // Arrival: a brief beat on the settled cover, then a pull-back that starts gently but without
    // lingering (quadratic in, cubic out) and lands softly on the desk.
    if (cam.mode === "arrive") {
      const u = clamp((cam.t - 0.06) / 0.94, 0, 1), k = u < 0.4 ? 3.125 * u * u : 1 - 2.3148 * Math.pow(1 - u, 3);   // C1 at u = 0.4
      return mixPose(readingPose(cam.rect, W, H), settled, clamp(k, 0, 1), 0.25);
    }
    if (cam.mode === "return") return mixPose(cam.from, readingPose(cam.rect, W, H), ease(cam.t), 0.2);
    return settled;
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
    get mac() { return [m4.point(macM(), [0, 0.45, 0]), 1.25]; },
    get holder() { return [m4.point(holderM(), [0, 0.2, -0.16]), 0.4]; },
    get mag() { return [[MAG.x, 0.01, MAG.z], 0.55]; },
  };

  /* ---------- Drawing ---------- */
  function setSurface(u, o) {
    gl.uniform3fv(u.uColor, o.color || [0.5, 0.5, 0.5]);
    gl.uniform1f(u.uRough, o.rough ?? 0.5); gl.uniform1f(u.uSpec, o.spec ?? 0.04); gl.uniform1f(u.uMetal, o.metal || 0);
    gl.uniform1f(u.uMode, o.mode || 0); gl.uniform1f(u.uAlpha, o.alpha ?? 1); gl.uniform1f(u.uPad, o.pad || 0);
    gl.uniform1f(u.uLit, o.lit ?? 1); gl.uniform4fv(u.uRect, o.rect || [0, 0, 1, 1]);
  }
  const drawPart = (m, name) => { const p = m.parts[name]; if (p && p.count) gl.drawElements(gl.TRIANGLES, p.count, gl.UNSIGNED_INT, p.first * 4); };
  const PLASTIC = { color: [0.105, 0.108, 0.118], rough: 0.42, spec: 0.05 };
  const METAL = { color: [0.73, 0.74, 0.76], rough: 0.3, spec: 0.5, metal: 1 };
  function drawScene(mirror, coverLit) {
    const u = prog.model.u, fade = mirror ? 0.16 : 0;
    const W = (M) => (mirror ? m4.mul(MIRROR, M) : M);
    gl.useProgram(prog.model.p);
    gl.uniformMatrix4fv(u.uVP, false, vp);
    gl.uniform3fv(u.uCam, eye);
    gl.uniform1f(u.uFade, fade);
    gl.uniform1f(u.uGlow, ease(lean.t));
    gl.uniform1f(u.uPower, power);
    gl.uniform1i(u.uTex, 0);
    gl.activeTexture(gl.TEXTURE0);
    const vis = (b) => inView(mirror ? [b[0][0], -b[0][1], b[0][2]] : b[0], b[1]);
    // The Mac.
    if (vis(BOUNDS.mac)) {
      gl.uniformMatrix4fv(u.uM, false, W(macM()));
      gl.bindTexture(gl.TEXTURE_2D, screenTex);
      gl.bindVertexArray(model.vao);
      for (const d of model.draws) {
        setSurface(u, { color: d.color, rough: d.rough, spec: d.spec, mode: d.screen ? 1 : 0 });
        gl.drawElements(gl.TRIANGLES, d.count, gl.UNSIGNED_INT, d.first * 4);
      }
    }
    // The magazine (while reading, the page engine draws it, exactly here).
    if (cam.mode !== "reading" && vis(BOUNDS.mag)) drawMagazine(u, W, coverLit);
    drawDisks(u, W, vis, mirror);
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
    if (!vis(BOUNDS.holder) && !(load.s > 0 && vis([m4.point(macM(), [SLOT.x, SLOT.y, SLOT.z + 0.3]), 0.5]))) return;
    gl.bindVertexArray(floppy.vao);
    for (const d of disks.values()) {
      gl.uniformMatrix4fv(u.uM, false, W(diskMatrix(d)));
      setSurface(u, PLASTIC); drawPart(floppy, "shell");
      setSurface(u, METAL); drawPart(floppy, "shutter"); drawPart(floppy, "hub");
      setSurface(u, { color: [0.03, 0.03, 0.035], rough: 0.6 }); drawPart(floppy, "detail");
      if (atlas && d.cell >= 0) {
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
    gl.uniform3f(u.uMac, MAC.x, MAC.z, MAC.a);
    const sp = m4.point(magM(), [-MAG.w / 2, 0, 0]);
    gl.uniform4f(u.uOut, sp[0], sp[2], MAG.w, MAG.l / 2); gl.uniform1f(u.uOutA, MAG.a); gl.uniform1f(u.uArr, arranging() ? 1 : 0);
    gl.uniform4f(u.uBody, (SCREEN.x0 + SCREEN.x1) / 2, -0.1, (SCREEN.x1 - SCREEN.x0) / 2 + 0.02, 0.36);
    const boxes = [], ks = [];
    const putBox = (c, h, a, soft, k) => { boxes.push(c[0], c[1], h[0], h[1]); ks.push(a, soft, k); };
    if (cam.mode !== "reading") putBox([MAG.x, MAG.z], [MAG.w / 2, MAG.l / 2], MAG.a, 900, 0.55); else putBox([0, 0], [0, 0], 0, 1, 0);
    const hc = m4.point(holderM(), [0, 0, -0.13]);
    putBox([hc[0], hc[2]], [0.18, 0.14], HOLDER.a, 260, 0.42);
    const pd = [...disks.values()].find((d) => d.slot === -1 && !(d.id === load.id && load.s > 0));
    if (pd) { const p = pd.pose.p; putBox([p[0], p[2]], [DISK.w / 2, 0.012], pd.pose.yaw, 500, 0.18 * smooth(0.25, 0.05, p[1] - DISK.l / 2)); }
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
    if (open && cam.mode !== "reading" && power < 1 && (cam.mode !== "arrive" || cam.t > 0.55)) { power = Math.min(1, power + dt / 1.1); moving = true; }
    // The drive: in, then the camera comes to the screen; out, and it goes back.
    if (load.dir) {
      load.s = clamp(load.s + (load.dir * dt) / (reduceMotion ? 0.01 : load.dir > 0 ? 1.0 : 0.6), 0, 1);
      if (load.dir > 0 && load.s >= 1) lean.target = 1;
      if (load.dir < 0 && load.s <= 0) { load.dir = 0; load.id = null; syncButtons(); }
      if (load.dir < 0 || load.s < 1) moving = true;
    }
    const lt = clamp(lean.t + (lean.target ? dt : -dt) / (reduceMotion ? 0.01 : 0.85), 0, 1);
    if (lt !== lean.t) { lean.t = lt; moving = true; }
    for (const d of disks.values()) if (d.anim) moving = true;
    stepDiskAnims(dt);
    const coverChanged = coverSeen && window.MagCover && window.MagCover.canvas && window.MagCover.frame !== coverFrame;
    if (!moving && !dirty && !coverChanged) return;     // nothing to draw: stay idle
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
    if (open) { placeLive(w, h); placeCount(w, h); }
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
    const p = project(m4.point(holderM(), [0, 0, 0.06]), w, h), dpr = w / root.clientWidth;
    countEl.style.transform = `translate(${(p[0] / dpr).toFixed(1)}px, ${(p[1] / dpr + 14).toFixed(1)}px) translateX(-50%)`;
    countEl.classList.toggle("is-away", lean.t > 0.3 || cam.mode !== "desk");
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
    screenCanvas = document.createElement("canvas"); screenCanvas.width = 1280; screenCanvas.height = 984;
    screenCtx = screenCanvas.getContext("2d");
    screenTex = texture(true); coverTex = texture(true); atlasTex = texture(true);
    magMesh = meshVAO(magazineMesh(MAG.w, MAG.l, MAG.t));
    floppy = meshVAO(window.DeskObjects.floppy({ width: DISK.w, length: DISK.l, thickness: DISK.t }));
    holder = meshVAO(window.DeskObjects.holder({}));
    atlas = new window.DeskObjects.LabelAtlas({ cells: 16, cellW: 512, cellH: 384 });
    coverFallback = await loadImage("media/cover/great-basin.png");
    model = await loadModel();
    // Original sources only (edition.js resolves them, after its own fetches: wait for them).
    for (let i = 0; i < 100 && !Array.isArray(window.MAG_SCREEN); i++) await new Promise((r) => setTimeout(r, 150));
    try { await document.fonts.ready; } catch (_) { /* draw anyway */ }
    ready = true;
    loadItems();
    startReading();
    if (ARRANGE) setTimeout(() => arrive().then(syncArrange), 300);   // straight to the desk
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
    lean.t = lean.target = 0; load.s = 0; load.dir = 0; load.id = null;
    root.classList.remove("is-ready", "is-leaving", "is-reading"); root.classList.add("is-arriving", "is-open");
    // The page engine steps aside in the same frame the desk magazine appears in its place.
    document.body.classList.add("desk-mode");
    dirty = true; lastT = 0; frame(performance.now());
    root.focus({ preventScroll: true });
    syncButtons();
  }
  function leave() {
    if (!open || cam.mode !== "desk") return;
    unmountLive(); setExpanded(false);
    load.s = 0; load.dir = 0; load.id = null; lean.target = 0;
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
    load.s = 0; load.dir = 0; load.id = null; lean.t = lean.target = 0;
    open = false; cam.mode = "reading";
    root.classList.remove("is-arriving", "is-leaving", "is-ready", "is-open"); root.classList.add("is-reading");
    document.body.classList.remove("desk-mode");
    if (window.MagCover) window.MagCover.setDeskVisible(false);
    coverSeen = false; dirty = true; kick();
  }
  window.addEventListener("magazine:handoff", (e) => arrive(e.detail && e.detail.rect));
  window.addEventListener("magazine:reset", resetNow);

  /* ---------- Keys ---------- */
  window.addEventListener("keydown", (e) => {
    if (!open) return;
    const t = e.target;
    if (t && t.closest && t.closest("input, textarea, select, [contenteditable='true']")) return;
    if (cam.mode !== "desk") { e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (arranging()) { if (arrangeKey(e)) { e.preventDefault(); e.stopImmediatePropagation(); } return; }
    const loaded = load.s > 0 || load.dir > 0;
    let used = true;
    if (e.key === "Escape") { if (expanded) setExpanded(false); else if (!eject()) leave(); }
    else if (e.key === "ArrowRight") step(1);
    else if (e.key === "ArrowLeft") step(-1);
    else if (!loaded && (e.key === "Enter" || e.key === "ArrowDown" || e.key === " ")) { if (!e.repeat) activate(); }
    else if (loaded && e.key === "ArrowUp") eject();
    else if (/^[1-4]$/.test(e.key)) setGroup(Object.keys(GROUPS)[+e.key - 1]);
    else if (loaded && controller && controller.handleKey) used = !!controller.handleKey(e);
    else used = false;
    if (used) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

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
    const sq = screenQuad(macM(), [[SCREEN.x0, SCREEN.y1, SCREEN.z], [SCREEN.x1, SCREEN.y1, SCREEN.z], [SCREEN.x1, SCREEN.y0, SCREEN.z], [SCREEN.x0, SCREEN.y0, SCREEN.z]]);
    if (inQuad(x, y, sq)) hits.push({ kind: "screen", z: Math.min(...sq.map((p) => p[2])) });
    hits.sort((a, b) => a.z - b.z);
    return hits[0] || null;
  }
  let press = null;
  canvas.addEventListener("pointerdown", (e) => { if (cam.mode === "desk" && !arranging()) press = { x: e.clientX, y: e.clientY, id: e.pointerId }; });
  canvas.addEventListener("pointerup", (e) => {
    if (!press || press.id !== e.pointerId) return;
    const dx = e.clientX - press.x, dy = e.clientY - press.y;
    press = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { step(dx < 0 ? 1 : -1); return; }   // swipe
    if (Math.hypot(dx, dy) > 8) return;
    const hit = pick(e.clientX, e.clientY);
    if (!hit) return;
    if (hit.kind === "magazine") leave();
    else if (hit.kind === "screen") { if (!(load.s > 0 || load.dir > 0)) activate(); }
    else if (hit.kind === "disk") {
      if (hit.d.slot === -1) { if (!(load.s > 0 || load.dir > 0)) activate(); }
      else { const i = items.findIndex((it) => it.id === hit.d.id); if (i >= 0) { if (load.s > 0 || load.dir > 0) eject(); select(i); } }
    }
  });
  canvas.addEventListener("pointermove", (e) => {
    if (press || cam.mode !== "desk" || arranging()) return;
    const hit = pick(e.clientX, e.clientY);
    canvas.style.cursor = hit ? "pointer" : "";
    canvas.title = hit && hit.kind === "magazine" ? "Read the magazine again" : "";
  });
  let wheelAt = 0;
  canvas.addEventListener("wheel", (e) => {
    if (cam.mode !== "desk" || expanded) return;
    e.preventDefault();
    if (arranging()) { arrangeWheel(e); return; }
    const now = performance.now();
    if (now - wheelAt < 260 || Math.abs(e.deltaY) + Math.abs(e.deltaX) < 6) return;
    wheelAt = now; step((e.deltaY || e.deltaX) > 0 ? 1 : -1);
  }, { passive: false });
  root.querySelector(".desk-filter").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setGroup(b.dataset.g); });
  $(".desk-back").addEventListener("click", () => { if (eject()) setTimeout(leave, 650); else leave(); });
  $(".desk-count__prev").addEventListener("click", () => step(-1));
  $(".desk-count__next").addEventListener("click", () => step(1));
  btnLoad.addEventListener("click", activate);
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
    mac: { label: "Mac, keyboard and mouse", box: () => [[-0.84, 0, -0.86], [0.84, 1, 0.86]] },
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
    for (const d of disks.values()) if (!d.anim && d.slot != null) d.pose = targetOf(d.slot);
    if (save) try { localStorage.setItem(LAYOUT_KEY, layoutJSON()); } catch (_) { /* private mode */ }
    syncArrange(); dirty = true; kick();
  }
  let arrEl = null;
  function syncArrange() {
    if (!arrEl) return;
    root.classList.toggle("is-arranging", arr.on);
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
  if (ARRANGE) {
    arrEl = document.createElement("div");
    arrEl.className = "desk-arrange";
    arrEl.innerHTML = `
      <div class="desk-arrange__head"><strong>Arrange the desk</strong><button type="button" data-a="toggle">Try it out</button></div>
      <div class="desk-arrange__body">
        <p class="desk-arrange__help">Drag an object to move it. Shift-drag, or Q and E, to turn it. Arrow keys nudge the selected one (Shift for bigger steps). Drag the bare desk to look around; scroll to zoom. The dashed line is where the magazine lies open.</p>
        <ul class="desk-arrange__list"></ul>
        <p class="desk-arrange__check"></p>
        <pre class="desk-arrange__json"></pre>
        <div class="desk-arrange__btns"><button type="button" data-a="copy">Copy layout</button><button type="button" data-a="reset">Reset to default</button></div>
      </div>`;
    root.appendChild(arrEl);
    arrEl.addEventListener("click", (e) => {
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
    get state() { return { cam: cam.mode, camT: cam.t, load: { ...load }, lean: lean.t, cur, liveShown, expanded, disks: disks.size, reading, open, dpr }; },
  };
})();
