/* The McLaughlin Times · the screen
 *
 * The second half of reading an edition. The paper comes first; when its back cover closes, the
 * paper is laid down on a desk beside a Macintosh, the camera rises to the Mac, its CRT warms up,
 * and the rest of the edition (films, videos, posts, Shorts, and the stories again) comes round
 * on a carousel. The card at the front is previewed on the Mac's screen; leaning in plays or opens
 * it there, behind the glass.
 *
 *   ← / →  turn the carousel     ↓ / Enter  lean in (watch / read)    ↑  lean back
 *   Space  play / pause          Esc        lean back, then back to the paper
 *   Click the paper on the desk to reopen it. Drag sideways to spin the carousel.
 *
 * Built like the page-turn engine: plain WebGL2, no libraries. The Mac (media/models/mac.*, from
 * Mac.blend via tools/blend_export.py, widened to a 4:3 screen) is lit like a product shot over a
 * dark cyclorama with a soft floor reflection. Previews are drawn onto the curved glass as a
 * texture. Live content that can't be a texture (a YouTube player, the article reader) is laid
 * over the screen's projected corners once the camera settles, and fades in over its own preview
 * beneath a layer of scanlines, vignette and glass sheen, so the switch can't be seen.
 */
(() => {
  "use strict";

  const MODEL = "media/models/mac";
  const YT_HOST = "https://www.youtube-nocookie.com";
  const FOV = (30 * Math.PI) / 180;
  // Model units: the Mac is 1 tall, stands on y = 0 and faces +z. SCREEN comes from mac.json.
  let SCREEN = { x0: -0.66, x1: 0.13, y0: 0.301, y1: 0.908, z: 0.273 };
  const FOCUS = [-0.24, 0.3, 0.25];          // what the camera looks at while leaning back
  const RING = { cx: -0.24, cz: 0.05, r: 1.85, y: 0.235, w: 0.36, h: 0.45 };
  const AZ = 0.32, EL = 0.29;                // the camera's bearing and height while leaning back
  const PAPER = { x: -1.22, z: 0.52, a: 0.22, w: 0.46, h: 0.6 };   // the closed paper on the desk
  const INSET = 0.025;                       // live content sits this far inside the glass
  const LABEL = { film: "Film", video: "Video", short: "Short", x: "X", instagram: "Instagram", article: "Read" };
  const GROUPS = { all: "All", watch: "Watch", read: "Read", posts: "Posts" };
  const groupOf = (it) => (it.kind === "article" ? "read" : it.kind === "x" || it.kind === "instagram" ? "posts" : "watch");

  /* ---------- Small maths (column-major 4×4) ---------- */
  const m4 = {
    persp(f, a, n, fa) { const t = 1 / Math.tan(f / 2), r = 1 / (n - fa); return new Float32Array([t / a, 0, 0, 0, 0, t, 0, 0, 0, 0, (n + fa) * r, -1, 0, 0, 2 * n * fa * r, 0]); },
    look(e, c, u) {
      const z = norm(sub(e, c)), x = norm(cross(u, z)), y = cross(z, x);
      return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]);
    },
    mul(a, b) {
      const o = new Float32Array(16);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
        let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s;
      }
      return o;
    },
    // translate · rotateY(a) · scale
    trs(t, a, sx, sy, sz) {
      const c = Math.cos(a), s = Math.sin(a);
      return new Float32Array([c * sx, 0, -s * sx, 0, 0, sy, 0, 0, s * sz, 0, c * sz, 0, t[0], t[1], t[2], 1]);
    },
    // A quad lying flat on the desk, its top edge pointing away from the viewer.
    flat(t, a, w, h) {
      const c = Math.cos(a), s = Math.sin(a);
      return new Float32Array([c * w, 0, -s * w, 0, -s * h, 0, -c * h, 0, 0, 1, 0, 0, t[0], t[1], t[2], 1]);
    },
    id() { return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); },
  };
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function norm(a) { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  const lerp = (a, b, t) => a + (b - a) * t;
  const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  /* ---------- DOM ---------- */
  const root = document.createElement("section");
  root.className = "stream";
  root.hidden = true;
  root.tabIndex = -1;
  root.setAttribute("aria-label", "The rest of the edition, on the screen");
  root.innerHTML = `
    <canvas class="stream-gl"></canvas>
    <div class="stream-screen"><div class="stream-screen__content"></div><div class="stream-glass"></div></div>
    <header class="stream-top">
      <span class="stream-mast">The McLaughlin Times</span><span class="stream-mode">On screen</span>
      <nav class="stream-filter" aria-label="Show">${Object.entries(GROUPS).map(([k, v]) => `<button type="button" data-g="${k}" aria-pressed="${k === "all"}">${v}</button>`).join("")}</nav>
      <button class="stream-back" type="button" title="Back to the paper (Esc)">The paper <kbd>Esc</kbd></button>
    </header>
    <div class="stream-cap" aria-live="polite">
      <div class="stream-cap__kicker"></div>
      <h2 class="stream-cap__title"></h2>
      <div class="stream-cap__meta"></div>
    </div>
    <div class="stream-count" aria-hidden="true"></div>
    <p class="stream-hint">← → choose · ↓ watch or read on the Mac · ↑ lean back · Esc the paper</p>
    <p class="stream-empty" hidden>Nothing to show here in this edition.</p>`;
  document.body.appendChild(root);
  const $ = (s) => root.querySelector(s);
  const canvas = $(".stream-gl"), screenEl = $(".stream-screen"), contentEl = $(".stream-screen__content");
  const cap = { kicker: $(".stream-cap__kicker"), title: $(".stream-cap__title"), meta: $(".stream-cap__meta"), count: $(".stream-count") };
  const hintEl = $(".stream-hint");

  /* ---------- State ---------- */
  let gl = null, ready = false, all = [], items = [], group = "all", open = false, raf = 0;
  let model = null, progModel = null, progCard = null, progBg = null, progFloor = null, quad = null;
  let screenTex = null, screenCanvas = null, screenCtx = null, paperTex = null;
  const ring = { pos: 0, vel: 0, target: 0 };     // carousel angle, in item steps (continuous)
  const lean = { t: 0, target: 0 };                 // 0 leaning back, 1 in front of the screen
  const intro = { t: 1, on: false };                // the arrival from the paper
  let drag = null, lastT = 0, clock = 0;
  let film = null;                                  // <video> for the current film
  let live = null;                                  // { kind: "yt" | "reader", el, id, paused, on }
  let shown = -1, shownItem = null;
  let vp = null, eye = [0, 0, 0];

  const current = () => (items.length ? ((Math.round(ring.target) % items.length) + items.length) % items.length : -1);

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
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
    return { p, u };
  }
  function texture(src) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const ext = gl.getExtension("EXT_texture_filter_anisotropic");
    if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    if (src) upload(t, src);
    return t;
  }
  function upload(t, src) {
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.generateMipmap(gl.TEXTURE_2D);
  }
  const pushScreen = () => { if (gl && screenTex) upload(screenTex, screenCanvas); };

  /* ---------- Shaders ---------- */
  const LIGHT = `
    vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
    vec3 lightUp(vec3 base, vec3 N, vec3 V, float rough, float specK) {
      vec3 Ls[3]; vec3 Cs[3];
      Ls[0] = normalize(vec3(-0.55, 0.85, 0.75)); Cs[0] = vec3(1.0, 0.95, 0.88) * 2.6;   // key, warm
      Ls[1] = normalize(vec3(0.95, 0.3, 0.45));   Cs[1] = vec3(0.62, 0.72, 0.95) * 0.7;  // fill, cool
      Ls[2] = normalize(vec3(0.3, 0.55, -1.0));   Cs[2] = vec3(1.0) * 1.6;                // rim
      float shin = clamp(2.0 / max(rough * rough * rough * rough, 1e-4) - 2.0, 4.0, 2048.0);
      float F = specK + (1.0 - specK) * pow(1.0 - max(dot(N, V), 0.0), 5.0);
      vec3 c = base * mix(vec3(0.05, 0.05, 0.055), vec3(0.2, 0.21, 0.24), N.y * 0.5 + 0.5); // ground / sky
      for (int i = 0; i < 3; i++) {
        float nl = max(dot(N, Ls[i]), 0.0);
        vec3 H = normalize(Ls[i] + V);
        float sp = pow(max(dot(N, H), 0.0), shin) * (shin + 8.0) / 25.0;
        c += Cs[i] * nl * (base * (1.0 - F) + vec3(sp) * F);
      }
      return c;
    }`;
  const VS_MODEL = `#version 300 es
    in vec3 aPos; in vec3 aNor; in vec2 aUV;
    uniform mat4 uVP, uM;
    out vec3 vW, vN; out vec2 vUV;
    void main() { vec4 w = uM * vec4(aPos, 1.0); vW = w.xyz; vN = mat3(uM) * aNor; vUV = aUV; gl_Position = uVP * w; }`;
  const FS_MODEL = `#version 300 es
    precision highp float;
    in vec3 vW, vN; in vec2 vUV; out vec4 o;
    uniform vec3 uColor, uCam; uniform float uRough, uSpec, uScreen, uFade, uGlow, uPower;
    uniform sampler2D uTex;
    ${LIGHT}
    void main() {
      vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N;
      vec3 V = normalize(uCam - vW);
      vec3 c;
      if (uScreen > 0.5) {
        // The CRT: the picture glows from behind curved glass. Phosphor rows, a soft vignette,
        // rounded corners and the room's sheen on the glass. uPower runs the warm-up: a bright
        // line opens out to the full picture.
        vec2 uv = vec2(vUV.x, 1.0 - vUV.y);
        vec2 q = (uv - 0.5) * 2.0;
        float corner = 1.0 - smoothstep(0.86, 1.0, length(max(abs(q) - 0.66, 0.0)) / 0.34);
        vec3 pic = pow(texture(uTex, uv).rgb, vec3(2.2));
        float rows = 0.94 + 0.06 * sin(uv.y * 1900.0);
        float vig = 1.0 - 0.34 * pow(length(q) / 1.414, 2.4);
        float open = smoothstep(0.0, 0.25, uPower), tall = smoothstep(0.25, 1.0, uPower);
        float band = step(abs(q.y), max(0.012, tall)) * step(abs(q.x), open);
        float flash = (1.0 - tall) * open * 2.5;
        c = (pic * rows * vig * corner * (1.12 + 0.2 * uGlow) + vec3(0.8, 0.9, 1.0) * flash) * band;
        float F = 0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 H = normalize(normalize(vec3(-0.55, 0.85, 0.75)) + V);
        c += vec3(0.9) * pow(max(dot(N, H), 0.0), 220.0) * 0.55 + vec3(0.05, 0.055, 0.06) * F * 4.0 + vec3(0.012, 0.014, 0.013);
      } else {
        c = lightUp(uColor, N, V, uRough, uSpec);
      }
      c = aces(c * 0.95);
      float a = 1.0;
      if (uFade > 0.0) a = uFade * clamp(1.0 + vW.y * 2.6, 0.0, 1.0);   // reflection in the floor
      o = vec4(pow(c, vec3(1.0 / 2.2)) * a, a);
    }`;
  const VS_QUAD = `#version 300 es
    in vec2 aQ; uniform mat4 uVP, uM; out vec2 vQ; out vec3 vW;
    void main() { vQ = aQ; vec4 w = uM * vec4(aQ.x - 0.5, aQ.y - 0.5, 0.0, 1.0); vW = w.xyz; gl_Position = uVP * w; }`;
  const FS_CARD = `#version 300 es
    precision highp float;
    in vec2 vQ; in vec3 vW; out vec4 o;
    uniform sampler2D uTex; uniform float uFade, uSel, uDim, uAspect, uAlpha, uRadius;
    void main() {
      vec2 p = (vQ - 0.5) * vec2(uAspect, 1.0);
      vec2 b = vec2(uAspect, 1.0) * 0.5 - uRadius;
      float d = length(max(abs(p) - b, 0.0)) - uRadius;     // rounded rectangle
      float edge = 1.0 - smoothstep(-0.003, 0.002, d);
      bool front = gl_FrontFacing != (uFade > 0.0);          // the reflection flips the winding
      vec4 t = front ? texture(uTex, vec2(vQ.x, 1.0 - vQ.y)) : vec4(0.86, 0.84, 0.8, 1.0); // paper back
      vec3 c = t.rgb * (1.0 - 0.5 * uDim);
      float line = (1.0 - smoothstep(0.0, 0.004, abs(d + 0.008))) * uSel;  // a fine rule round the chosen card
      c = mix(c, vec3(0.07), line);
      float a = edge * t.a * uAlpha;
      if (uFade > 0.0) a *= uFade * clamp(1.0 + vW.y * 2.2, 0.0, 1.0);
      o = vec4(c * a, a);
    }`;
  const FS_BG = `#version 300 es
    precision highp float;
    in vec2 vQ; out vec4 o; uniform float uAspect;
    void main() {
      vec2 p = (vQ - vec2(0.5, 0.42)) * vec2(uAspect, 1.0);
      float g = exp(-dot(p, p) * 1.6);
      vec3 c = mix(vec3(0.028, 0.028, 0.026), vec3(0.16, 0.155, 0.145), g);
      float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
      o = vec4(c + (n - 0.5) / 255.0, 1.0);                     // dithered: no banding
    }`;
  const FS_FLOOR = `#version 300 es
    precision highp float;
    in vec2 vQ; in vec3 vW; out vec4 o;
    uniform vec4 uBody, uPaper; uniform float uPaperA;
    float box(vec2 p, vec2 c, vec2 h) { return length(max(abs(p - c) - h, 0.0)); }
    void main() {
      // Soft contact shadows under the Mac, its keyboard and the paper lying on the desk.
      vec2 p = vW.xz;
      float body = box(p, uBody.xy, uBody.zw);
      float kb = box(p, vec2(-0.3, 0.6), vec2(0.42, 0.14));
      vec2 r = p - vec2(uBody.x, 0.15);
      float ca = cos(uPaperA), sa = sin(uPaperA);
      vec2 pp = mat2(ca, sa, -sa, ca) * (p - uPaper.xy);
      float pap = box(pp, vec2(0.0), uPaper.zw);
      float s = 0.55 * exp(-body * body * 160.0) + 0.3 * exp(-kb * kb * 400.0) + 0.22 * exp(-dot(r, r) * 1.0)
              + 0.5 * exp(-pap * pap * 700.0);
      o = vec4(0.0, 0.0, 0.0, clamp(s, 0.0, 0.85));
    }`;

  /* ---------- Model ---------- */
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
    // Surfaces: the platinum case is glossy plastic; the screen is drawn by the CRT shader.
    const draws = meta.draws.map((d) => {
      const m = meta.materials[d.material];
      return { first: d.first, count: d.count, color: m.color, rough: m.glossy ? 0.32 : 0.55,
        spec: m.glossy ? 0.06 : 0.04, screen: /screen/.test(m.tex || "") };
    });
    return { vao, draws };
  }

  /* ---------- Drawing helpers (cards, the screen, the paper) ---------- */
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
  function cover(ctx, im, x, y, w, h) {
    const iw0 = im.videoWidth || im.width, ih0 = im.videoHeight || im.height;
    if (!iw0 || !ih0) return;
    const s = Math.max(w / iw0, h / ih0), iw = iw0 * s, ih = ih0 * s;
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.drawImage(im, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih); ctx.restore();
  }
  function wrap(ctx, text, x, y, maxW, lh, maxLines) {
    const words = String(text).split(/\s+/).filter(Boolean); let line = "", n = 0;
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
  const plain = (html) => { const d = document.createElement("div"); d.innerHTML = html; return d.textContent || ""; };
  const F = { ui: "Inter, system-ui, sans-serif", serif: "Newsreader, Georgia, serif", mono: "'IBM Plex Mono', ui-monospace, monospace", mast: "UnifrakturMaguntia, serif" };

  // A card: paper stock, the picture, a type badge, the headline and who made it.
  async function cardTexture(it) {
    const W = 640, H = 800, c = document.createElement("canvas"); c.width = W; c.height = H;
    const x = c.getContext("2d");
    x.fillStyle = "#F5F2EB"; x.fillRect(0, 0, W, H);
    const im = await loadImage(thumbOf(it));
    const ph = 430;
    if (im) cover(x, im, 0, 0, W, ph);
    else {
      x.fillStyle = "#1E3A4C"; x.fillRect(0, 0, W, ph);
      x.fillStyle = "#F5F2EB"; x.font = `italic 400 64px ${F.serif}`; wrap(x, it.section || "", 36, 250, W - 72, 66, 2);
    }
    x.fillStyle = "#121210"; x.fillRect(0, ph, W, 3);
    x.font = `600 22px ${F.ui}`;
    const tag = (LABEL[it.kind] || "Media").toUpperCase();
    const tw = x.measureText(tag).width + 28;
    x.fillStyle = it.kind === "x" || it.kind === "article" ? "#121210" : "#1E3A4C"; x.fillRect(28, 28, tw, 40);
    x.fillStyle = "#F5F2EB"; x.textBaseline = "middle"; x.fillText(tag, 42, 49);
    x.textBaseline = "alphabetic";
    x.fillStyle = "#1E3A4C"; x.font = `600 20px ${F.ui}`;
    const kick = [it.category, it.duration].filter(Boolean).join("  ·  ").toUpperCase();
    if (kick) x.fillText(kick, 36, ph + 50);
    x.fillStyle = "#121210"; x.font = `500 42px ${F.serif}`;
    wrap(x, it.title || "Untitled", 36, ph + (kick ? 102 : 72), W - 72, 48, 4);
    x.fillStyle = "#4a4a45"; x.font = `400 20px ${F.mono}`;
    x.fillText([it.creator, it.handle].filter(Boolean).join("  ").slice(0, 46), 36, H - 40);
    return texture(c);
  }

  // The closed paper, lying on the desk: its own cover, masthead and lead line.
  async function paperTexture() {
    const C = window.MAG_COVER || {};
    const W = 768, H = 1000, c = document.createElement("canvas"); c.width = W; c.height = H;
    const x = c.getContext("2d");
    x.fillStyle = "#F5F2EB"; x.fillRect(0, 0, W, H);
    const im = await loadImage(C.image);
    if (im) cover(x, im, 0, 0, W, H);
    x.fillStyle = "#121210"; x.textAlign = "center";
    x.font = `400 74px ${F.mast}`; x.fillText(C.title || "The McLaughlin Times", W / 2, 104);
    x.fillRect(48, 128, W - 96, 3); x.fillRect(48, 136, W - 96, 1.5);
    x.font = `500 18px ${F.mono}`; x.fillText(String(C.dateline || "").toUpperCase(), W / 2, 166);
    x.textAlign = "left"; x.font = `500 58px ${F.serif}`;
    if (C.lead) wrap(x, C.lead, 52, 250, W * 0.6, 62, 4);
    return texture(c);
  }

  /* What the Mac's screen shows. Redrawn when the chosen item changes, every frame while a film
     plays, and to match the live layer once that is up. The reader's layout here mirrors the live
     reader's CSS (stream.css) at the same scale, so the hand-over is invisible. */
  function drawScreen(it, im) {
    const W = screenCanvas.width, H = screenCanvas.height, x = screenCtx;
    x.fillStyle = "#0d0d0c"; x.fillRect(0, 0, W, H);
    if (!it) return;
    if (it.kind === "article") {
      const k = (W * (1 - 2 * INSET)) / 1000, ox = W * INSET, oy = W * INSET; // the live reader is 1000 css px wide; same px per unit both ways
      x.fillStyle = "#F3F0E8"; x.fillRect(0, 0, W, H);
      x.save(); x.translate(ox, oy); x.scale(k, k);
      let y = 64;
      x.fillStyle = "#121210"; x.fillRect(80, y, 120, 3);
      x.fillStyle = "#1E3A4C"; x.font = `600 15px ${F.ui}`;
      x.fillText(String(it.section || "").toUpperCase().split("").join(String.fromCharCode(8202)), 80, y + 28);
      x.fillStyle = "#121210"; x.font = `500 48px ${F.serif}`;
      y = wrap(x, it.title, 80, y + 92, 840, 52, 3);
      if (it.dek) { x.fillStyle = "#4a4a45"; x.font = `italic 400 25px ${F.serif}`; y = wrap(x, it.dek, 80, y + 18, 800, 35, 3); }
      x.fillStyle = "#121210"; x.font = `400 22px ${F.serif}`;
      y += 30;
      for (const p of it.body || []) { if (y > 760) break; y = wrap(x, plain(p), 80, y, 820, 35, Math.max(1, Math.floor((800 - y) / 35))) + 18; }
      x.restore();
      return;
    }
    if (it.kind === "x" || it.kind === "instagram") {
      // A post, set like a page: white ground, the source in a ruled title bar.
      x.fillStyle = "#F7F5EF"; x.fillRect(0, 0, W, H);
      x.fillStyle = "#121210";
      for (let i = 0; i < 6; i++) x.fillRect(110, 72 + i * 9, W - 220, 3);
      x.font = `600 30px ${F.ui}`;
      const t = it.kind === "x" ? "   X  ·  post   " : "   Instagram  ·  post   ";
      const tw = x.measureText(t).width;
      x.fillStyle = "#F7F5EF"; x.fillRect(W / 2 - tw / 2, 64, tw, 60);
      x.fillStyle = "#121210"; x.textAlign = "center"; x.fillText(t, W / 2, 105); x.textAlign = "left";
      x.fillRect(110, 140, W - 220, 3);
      const colW = W - 220;
      if (im) {
        const ih = Math.min(H - 200, 560), iw = Math.min(colW * 0.56, ih * im.width / im.height);
        cover(x, im, 110, 190, iw, ih);
        x.font = `500 50px ${F.serif}`; x.fillStyle = "#121210";
        const y = wrap(x, it.title, 110 + iw + 44, 240, colW - iw - 44, 58, 7);
        x.font = `400 24px ${F.mono}`; x.fillStyle = "#555";
        x.fillText([it.creator, it.handle].filter(Boolean).join("  "), 110 + iw + 44, Math.min(H - 80, y + 26));
      } else {
        x.font = `500 60px ${F.serif}`; x.fillStyle = "#121210";
        const y = wrap(x, it.title, 110, 260, colW, 68, 6);
        x.font = `400 26px ${F.mono}`; x.fillStyle = "#555";
        x.fillText([it.creator, it.handle].filter(Boolean).join("  "), 110, y + 30);
      }
      return;
    }
    // Films, videos, Shorts: the picture fills the glass (a Short stands in the middle).
    const liveOn = live && live.on;
    if (film && it.kind === "film" && film.readyState >= 2) cover(x, film, 0, 0, W, H);
    else if (im) {
      if (it.kind === "short") {
        x.filter = "blur(36px) brightness(0.4)"; cover(x, im, -60, -60, W + 120, H + 120); x.filter = "none";
        const w = H * 9 / 16; cover(x, im, (W - w) / 2, 0, w, H);
      } else if (!liveOn) cover(x, im, 0, 0, W, H);
    }
    if (liveOn) return;
    if (!(film && !film.paused && lean.target)) {
      // A play mark and the title on a quiet scrim at the foot.
      const g = x.createLinearGradient(0, H * 0.55, 0, H); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,0.72)");
      x.fillStyle = g; x.fillRect(0, H * 0.55, W, H * 0.45);
      x.fillStyle = "rgba(245,242,235,0.95)";
      x.beginPath(); x.arc(W / 2, H / 2, 64, 0, Math.PI * 2); x.fill();
      x.fillStyle = "#121210"; x.beginPath(); x.moveTo(W / 2 - 20, H / 2 - 31); x.lineTo(W / 2 + 35, H / 2); x.lineTo(W / 2 - 20, H / 2 + 31); x.fill();
      x.fillStyle = "#F5F2EB"; x.font = `500 44px ${F.serif}`;
      wrap(x, it.title, 90, H - 120, W - 180, 52, 2);
    }
  }
  function redraw() { if (shownItem) { drawScreen(shownItem, shownItem._im); pushScreen(); } }
  function refreshScreen(force) {
    const i = current(), it = items[i] || null;
    if (it === shownItem && !force) return;
    shown = i; shownItem = it;
    stopFilm(); closeLive();
    if (it && it.kind === "film") startFilm(it);
    redraw();
    if (it) loadImage(thumbOf(it)).then((im) => { it._im = im; if (shownItem === it) { redraw(); kick(); } });
    caption(it, i);
  }
  function caption(it, i) {
    if (!it) { cap.kicker.textContent = cap.title.textContent = cap.count.textContent = ""; cap.meta.replaceChildren(); return; }
    cap.kicker.textContent = [LABEL[it.kind] === "Read" ? "Story" : LABEL[it.kind], it.category, it.duration].filter(Boolean).join("  ·  ");
    cap.title.textContent = it.title;
    cap.meta.replaceChildren(document.createTextNode([it.creator, it.handle].filter(Boolean).join("  ")));
    if (it.url) {
      const a = document.createElement("a");
      a.href = it.url; a.target = "_blank"; a.rel = "noopener";
      a.textContent = `Open on ${it.kind === "x" ? "X" : it.kind === "instagram" ? "Instagram" : "YouTube"} ↗`;
      cap.meta.append(a);
    }
    cap.count.textContent = `${String(i + 1).padStart(2, "0")} / ${String(items.length).padStart(2, "0")}`;
    hintEl.textContent = `← → choose · ↓ ${it.kind === "article" ? "read" : it.kind === "x" || it.kind === "instagram" ? "look closer" : "watch"} on the Mac · ↑ lean back · Esc the paper`;
  }

  /* Films: muted and looping on the screen while you browse; sound on when you lean in. */
  function startFilm(it) {
    film = document.createElement("video");
    film.crossOrigin = "anonymous";
    film.muted = true; film.loop = true; film.playsInline = true; film.preload = "auto";
    film.src = it.src;
    film.addEventListener("ended", () => { if (lean.target === 1) step(1); });
    film.play().catch(() => {});
  }
  function stopFilm() { if (film) { film.pause(); film.removeAttribute("src"); film.load(); film = null; } }

  /* ---------- The live layer behind the glass ---------- */
  function openLive(it) {
    if (!it) return;
    if (live && live.item === it) return;
    closeLive();
    if (it.kind === "article") {
      const el = document.createElement("article");
      el.className = "stream-reader";
      el.innerHTML = `
        <div class="stream-reader__kicker">${esc(it.section)}</div>
        <h1>${esc(it.title)}</h1>
        ${it.dek ? `<p class="stream-reader__dek">${esc(it.dek)}</p>` : ""}
        ${(it.body || []).map((p) => `<p>${p}</p>`).join("")}
        ${it.status ? `<p class="stream-reader__note">${esc(it.status)}</p>` : ""}
        ${it.source ? `<p class="stream-reader__src"><a href="${esc(it.source.url)}" target="_blank" rel="noopener">${esc(it.source.label)} ↗</a></p>` : ""}
        <p class="stream-reader__end">■ ${esc((window.MAG_COVER && window.MAG_COVER.title) || "")}</p>`;
      el.querySelectorAll("a[href]").forEach((a) => { a.target = "_blank"; a.rel = "noopener"; });
      contentEl.replaceChildren(el);
      live = { kind: "reader", el, item: it, on: false };
      screenEl.dataset.kind = "reader";
    } else if (it.youtube) {
      const f = document.createElement("iframe");
      const id = encodeURIComponent(it.youtube);
      f.src = `${YT_HOST}/embed/${id}?autoplay=1&enablejsapi=1&playsinline=1&rel=0&origin=${encodeURIComponent(location.origin)}${it.kind === "short" ? `&loop=1&playlist=${id}` : ""}`;
      f.allow = "autoplay; encrypted-media; picture-in-picture";
      f.title = it.title || "YouTube video";
      contentEl.replaceChildren(f);
      live = { kind: "yt", el: f, item: it, on: false, paused: false, loaded: false };
      screenEl.dataset.kind = it.kind === "short" ? "short" : "video";
      f.addEventListener("load", () => {
        if (!live || live.el !== f) return;
        f.contentWindow && f.contentWindow.postMessage(JSON.stringify({ event: "listening", id: 1 }), YT_HOST);
        live.loaded = true;
      });
    }
  }
  function closeLive() {
    if (!live) return;
    contentEl.replaceChildren(); screenEl.classList.remove("is-on"); screenEl.style.visibility = "hidden";
    live = null; redraw();
  }
  function ytCommand(func) { if (live && live.kind === "yt" && live.el.contentWindow) live.el.contentWindow.postMessage(JSON.stringify({ event: "command", func, args: [] }), YT_HOST); }
  window.addEventListener("message", (e) => {
    if (!live || live.kind !== "yt" || e.source !== live.el.contentWindow) return;
    let d; try { d = JSON.parse(e.data); } catch (_) { return; }
    if (!d || !d.info) return;
    if (d.info.playerState === 1 && !live.on) showLive();          // playing: bring the player up
    if (d.info.playerState === 0 && lean.target === 1) step(1);      // finished: the next one comes round
  });
  // The live layer appears only once the camera has settled in front of the screen, and fades in
  // over its preview. A YouTube player waits until it is actually playing (or a moment passes).
  let liveTimer = 0;
  function showLive() {
    if (!live || live.on || lean.t < 1) return;
    live.on = true;
    screenEl.style.visibility = "visible";
    requestAnimationFrame(() => screenEl.classList.add("is-on"));
    if (live.kind === "reader") live.el.focus({ preventScroll: true });
    setTimeout(redraw, 420); // then the glass behind settles to the live layer's ground
  }
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* ---------- Moving about ---------- */
  function step(d) {
    if (!items.length) return;
    const watching = lean.target === 1;
    ring.target = Math.round(ring.target) + d;
    if (watching) { refreshScreen(false); watch(true); }   // the stream carries on, on the Mac
    kick();
  }
  function goTo(i) {
    const n = items.length, cur = current();
    let d = i - cur; if (d > n / 2) d -= n; if (d < -n / 2) d += n;
    step(d);
  }
  function watch(on) {
    lean.target = on ? 1 : 0;
    const it = items[current()];
    if (film) { film.muted = !on; film.loop = !on; film.play().catch(() => {}); }
    if (!on) closeLive();
    else if (it && (it.kind === "article" || it.youtube)) openLive(it);
    redraw();
    root.classList.toggle("is-watching", on);
    kick();
  }
  function setGroup(g) {
    if (!GROUPS[g]) return;
    group = g;
    root.querySelectorAll(".stream-filter button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.g === g)));
    if (lean.target) watch(false);
    items = all.filter((it) => g === "all" || groupOf(it) === g);
    $(".stream-empty").hidden = items.length > 0;
    ring.target = 0; ring.pos = -1.2; ring.vel = 0;   // the new set sweeps in
    shownItem = undefined;
    refreshScreen(true);
    kick();
  }

  /* ---------- Frame ---------- */
  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(root.clientWidth * dpr)); canvas.height = Math.max(1, Math.round(root.clientHeight * dpr));
    kick();
  }
  function camera(w, h) {
    const aspect = w / h;
    // Leaning back: a three-quarter view with a slow drift. In front: square on to the glass.
    const t = ease(lean.t), drift = Math.sin(clock * 0.25) * 0.03;
    const sc = [(SCREEN.x0 + SCREEN.x1) / 2, (SCREEN.y0 + SCREEN.y1) / 2, SCREEN.z];
    const fit = Math.max((SCREEN.y1 - SCREEN.y0) / 0.66, (SCREEN.x1 - SCREEN.x0) / 0.66 / aspect);
    const near = fit / 2 / Math.tan(FOV / 2);
    let az = lerp(AZ + drift, 0, t), el = lerp(EL, 0.03, t), dist = lerp(4.7 * Math.max(1, 1.3 / aspect), near, t);
    let target = lerp3(FOCUS, sc, t);
    // Arriving from the paper: start looking down at it on the desk, then rise to the Mac.
    if (intro.t < 1) {
      const k = ease(smooth(0.08, 0.78, intro.t));
      az = lerp(0.04, az, k); el = lerp(1.18, el, k); dist = lerp(1.25, dist, k);
      target = lerp3([PAPER.x, 0.0, PAPER.z], target, k);
    }
    eye = [target[0] + Math.sin(az) * Math.cos(el) * dist, target[1] + Math.sin(el) * dist, target[2] + Math.cos(az) * Math.cos(el) * dist];
    vp = m4.mul(m4.persp(FOV, aspect, 0.05, 40), m4.look(eye, target, [0, 1, 0]));
  }
  function project(p, w, h) {
    const x = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12];
    const y = vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13];
    const ww = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
    return [(x / ww * 0.5 + 0.5) * w, (1 - (y / ww * 0.5 + 0.5)) * h, ww];
  }
  // Card i on the ring: the chosen one (at the front) lifts a little and comes up to full light.
  function cardMatrix(i, mirror) {
    const n = items.length, a = ((i - ring.pos) / n) * Math.PI * 2 + AZ; // the chosen card faces the camera
    let off = ((i - ring.pos) % n + n) % n; if (off > n / 2) off -= n;
    const sel = clamp(1 - Math.abs(off), 0, 1);
    const s = 1 + sel * 0.08, y = RING.y + sel * 0.06;
    const p = [RING.cx + Math.sin(a) * RING.r, mirror ? -y : y, RING.cz + Math.cos(a) * RING.r];
    // Each card turns mostly toward the viewer as it goes round, so what's coming can be read.
    const face = AZ + (a - AZ) * 0.22 + Math.sin(a - AZ) * 0.15;
    return { M: m4.trs(p, face, RING.w * s, (mirror ? -1 : 1) * RING.h * s, 1), sel };
  }
  const dist2 = (M) => (M[12] - eye[0]) ** 2 + (M[13] - eye[1]) ** 2 + (M[14] - eye[2]) ** 2;
  // During the arrival the cards rise in one after another.
  const cardIn = (i) => (intro.t >= 1 ? 1 : smooth(0.55 + (i / Math.max(1, items.length)) * 0.25, 0.75 + (i / Math.max(1, items.length)) * 0.25, intro.t));
  function drawScene(mirror) {
    const fade = mirror ? 0.16 : 0;
    gl.useProgram(progModel.p);
    const u = progModel.u;
    gl.uniformMatrix4fv(u.uVP, false, vp);
    gl.uniformMatrix4fv(u.uM, false, mirror ? m4.trs([0, 0, 0], 0, 1, -1, 1) : m4.id());
    gl.uniform3fv(u.uCam, eye);
    gl.uniform1f(u.uFade, fade);
    gl.uniform1f(u.uGlow, ease(lean.t));
    gl.uniform1f(u.uPower, intro.t >= 1 ? 1 : smooth(0.42, 0.72, intro.t));
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, screenTex); gl.uniform1i(u.uTex, 0);
    gl.bindVertexArray(model.vao);
    for (const d of model.draws) {
      gl.uniform3fv(u.uColor, d.color);
      gl.uniform1f(u.uRough, d.rough); gl.uniform1f(u.uSpec, d.spec);
      gl.uniform1f(u.uScreen, d.screen ? 1 : 0);
      gl.drawElements(gl.TRIANGLES, d.count, gl.UNSIGNED_INT, d.first * 4);
    }
    gl.useProgram(progCard.p);
    gl.uniformMatrix4fv(progCard.u.uVP, false, vp);
    gl.uniform1f(progCard.u.uFade, fade);
    gl.uniform1i(progCard.u.uTex, 0);
    gl.bindVertexArray(quad);
    // The paper on the desk (no reflection: it lies on the floor).
    if (!mirror && paperTex) {
      gl.uniformMatrix4fv(progCard.u.uM, false, m4.flat([PAPER.x, 0.004, PAPER.z], PAPER.a, PAPER.w, PAPER.h));
      gl.uniform1f(progCard.u.uAspect, PAPER.w / PAPER.h); gl.uniform1f(progCard.u.uRadius, 0.004);
      gl.uniform1f(progCard.u.uSel, 0); gl.uniform1f(progCard.u.uDim, 0.18); gl.uniform1f(progCard.u.uAlpha, 1);
      gl.bindTexture(gl.TEXTURE_2D, paperTex);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    // Cards, far to near so their soft edges blend.
    gl.uniform1f(progCard.u.uAspect, RING.w / RING.h); gl.uniform1f(progCard.u.uRadius, 0.035);
    const order = items.map((it, i) => ({ it, i, c: cardMatrix(i, mirror) })).sort((A, B) => dist2(B.c.M) - dist2(A.c.M));
    for (const { it, i, c } of order) {
      if (!it._tex) continue;
      const a = cardIn(i);
      if (a <= 0) continue;
      gl.uniformMatrix4fv(progCard.u.uM, false, c.M);
      gl.uniform1f(progCard.u.uSel, c.sel * (1 - ease(lean.t)));
      gl.uniform1f(progCard.u.uDim, 1 - c.sel);
      gl.uniform1f(progCard.u.uAlpha, a);
      gl.bindTexture(gl.TEXTURE_2D, it._tex);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  function frame(now) {
    raf = 0;
    if (!open || !ready) return;
    const dt = Math.min(0.1, (now - (lastT || now)) / 1000); lastT = now; clock += dt;
    if (intro.t < 1) { intro.t = Math.min(1, intro.t + dt / 4.2); if (intro.t >= 1) root.classList.remove("is-arriving"); }
    // The carousel glides on a critically damped spring (held still until the cards rise in).
    if (!drag && intro.t > 0.55) {
      const k = 38, c = 2 * Math.sqrt(k);
      ring.vel += (k * (ring.target - ring.pos) - c * ring.vel) * dt;
      ring.pos += ring.vel * dt;
      if (Math.abs(ring.target - ring.pos) < 1e-4 && Math.abs(ring.vel) < 1e-4) { ring.pos = ring.target; ring.vel = 0; }
    }
    lean.t = clamp(lean.t + (lean.target ? dt : -dt) / 0.9, 0, 1);
    refreshScreen(false);
    if (film && film.readyState >= 2 && !film.paused) redraw();
    if (live && !live.on && lean.t >= 1) {
      if (live.kind === "reader") showLive();
      else if (!liveTimer) liveTimer = setTimeout(() => { liveTimer = 0; showLive(); }, 1800);
    }

    const w = canvas.width, h = canvas.height;
    camera(w, h);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    gl.bindVertexArray(quad);
    gl.useProgram(progBg.p); gl.uniform1f(progBg.u.uAspect, w / h);
    gl.uniformMatrix4fv(progBg.u.uVP, false, m4.id()); gl.uniformMatrix4fv(progBg.u.uM, false, m4.trs([0, 0, 0], 0, 2, 2, 1));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // The reflection, then the floor's shadows over it, then the scene.
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.DEPTH_TEST); gl.clear(gl.DEPTH_BUFFER_BIT);
    drawScene(true);
    gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.DEPTH_TEST);
    gl.useProgram(progFloor.p);
    gl.uniformMatrix4fv(progFloor.u.uVP, false, vp);
    gl.uniformMatrix4fv(progFloor.u.uM, false, new Float32Array([8, 0, 0, 0, 0, 0, -8, 0, 0, 1, 0, 0, 0, 0, 0, 1]));
    gl.uniform4f(progFloor.u.uBody, (SCREEN.x0 + SCREEN.x1) / 2, -0.1, (SCREEN.x1 - SCREEN.x0) / 2 + 0.02, 0.36);
    gl.uniform4f(progFloor.u.uPaper, PAPER.x, PAPER.z, PAPER.w / 2, PAPER.h / 2);
    gl.uniform1f(progFloor.u.uPaperA, PAPER.a);
    gl.bindVertexArray(quad);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.DEPTH_TEST);
    drawScene(false);
    placeLive(w, h);
    kick();
  }

  // Keep the live layer pinned to the screen's projected corners.
  function placeLive(w, h) {
    if (!live) return;
    if (lean.t < 1 && live.on) { live.on = false; screenEl.classList.remove("is-on"); screenEl.style.visibility = "hidden"; }
    if (!live.on) return;
    const dpr = w / root.clientWidth;
    const X0 = lerp(SCREEN.x0, SCREEN.x1, INSET), X1 = lerp(SCREEN.x1, SCREEN.x0, INSET);
    const Y0 = lerp(SCREEN.y0, SCREEN.y1, INSET * (SCREEN.x1 - SCREEN.x0) / (SCREEN.y1 - SCREEN.y0)), Y1 = lerp(SCREEN.y1, SCREEN.y0, INSET * (SCREEN.x1 - SCREEN.x0) / (SCREEN.y1 - SCREEN.y0));
    const q = [[X0, Y1], [X1, Y1], [X1, Y0], [X0, Y0]].map(([x, y]) => project([x, y, SCREEN.z], w, h)).map(([x, y]) => [x / dpr, y / dpr]);
    const bw = 1000, bh = Math.round(bw * (Y1 - Y0) / (X1 - X0));
    screenEl.style.width = bw + "px"; screenEl.style.height = bh + "px";
    screenEl.style.transform = homography(bw, bh, q);
  }
  // CSS matrix3d sending the w×h box's corners to quad p (top-left, top-right, bottom-right, bottom-left).
  function homography(w, h, p) {
    const [x0, y0] = p[0], [x1, y1] = p[1], [x2, y2] = p[2], [x3, y3] = p[3];
    const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
    let g = 0, hh = 0;
    if (Math.abs(sx) > 1e-9 || Math.abs(sy) > 1e-9) { const den = dx1 * dy2 - dx2 * dy1; g = (sx * dy2 - dx2 * sy) / den; hh = (dx1 * sy - sx * dy1) / den; }
    const a = x1 - x0 + g * x1, b = x3 - x0 + hh * x3, d = y1 - y0 + g * y1, e = y3 - y0 + hh * y3;
    return `matrix3d(${a / w},${d / w},0,${g / w},${b / h},${e / h},0,${hh / h},0,0,1,0,${x0},${y0},0,1)`;
  }
  function kick() { if (!raf && open) raf = requestAnimationFrame(frame); }

  /* ---------- Build ---------- */
  async function build() {
    gl = canvas.getContext("webgl2", { antialias: true, alpha: false, premultipliedAlpha: true });
    if (!gl) { const e = $(".stream-empty"); e.textContent = "This browser can't show the screen (WebGL 2 is off)."; e.hidden = false; return; }
    progModel = program(VS_MODEL, FS_MODEL);
    progCard = program(VS_QUAD, FS_CARD);
    progBg = program(VS_QUAD, FS_BG);
    progFloor = program(VS_QUAD, FS_FLOOR);
    quad = gl.createVertexArray(); gl.bindVertexArray(quad);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    screenCanvas = document.createElement("canvas"); screenCanvas.width = 1280; screenCanvas.height = 984;
    screenCtx = screenCanvas.getContext("2d");
    screenTex = texture(null);
    drawScreen(null); pushScreen();
    model = await loadModel();
    // Watch first, then posts, then the stories again.
    const media = Array.isArray(window.MAG_MEDIA) ? window.MAG_MEDIA : [];
    const arts = Array.isArray(window.MAG_ARTICLES) ? window.MAG_ARTICLES : [];
    all = [...media.filter((m) => groupOf(m) === "watch"), ...media.filter((m) => groupOf(m) === "posts"), ...arts];
    root.querySelectorAll(".stream-filter button").forEach((b) => { b.hidden = b.dataset.g !== "all" && !all.some((it) => groupOf(it) === b.dataset.g); });
    try { await document.fonts.ready; } catch (_) { /* draw anyway */ }
    [paperTex] = await Promise.all([paperTexture(), ...all.map(async (it) => { it._tex = await cardTexture(it); })]);
    items = all.slice();
    $(".stream-empty").hidden = items.length > 0;
    ready = true;
    refreshScreen(true);
  }

  /* ---------- Arriving and leaving ---------- */
  let building = null;
  async function show() {
    if (open) return;
    open = true;
    document.body.classList.add("stream-mode");    // the paper lowers onto the desk (styles.css)
    root.hidden = false; root.classList.remove("is-leaving"); root.classList.add("is-arriving");
    document.querySelectorAll(".media-layer video").forEach((v) => v.pause());
    document.querySelectorAll("iframe.yt-frame").forEach((f) => f.contentWindow && f.contentWindow.postMessage(JSON.stringify({ event: "command", func: "pauseVideo", args: [] }), "*"));
    resize();
    if (!building) building = build().catch((e) => { console.warn("The screen couldn't start:", e); });
    await building;
    intro.t = 0; ring.pos = ring.target - 2.4; ring.vel = 0;   // the carousel sweeps round as it arrives
    if (film) film.play().catch(() => {});
    lastT = 0; kick();
    root.focus({ preventScroll: true });
  }
  // Back to the paper: the screen fades, the paper rises from the desk and opens at its cover.
  function hide() {
    if (!open) return;
    watch(false);
    if (film) film.pause();
    root.classList.add("is-leaving");
    document.body.classList.remove("stream-mode");
    setTimeout(() => {
      open = false; root.hidden = true; root.classList.remove("is-leaving");
      cancelAnimationFrame(raf); raf = 0;
      window.dispatchEvent(new Event("resize"));
      if (window.MagBook) window.MagBook.goTo(0);
    }, 650);
  }
  window.addEventListener("magazine:finished", show);
  $(".stream-back").addEventListener("click", hide);
  root.querySelectorAll(".stream-filter button").forEach((b) => b.addEventListener("click", () => setGroup(b.dataset.g)));

  /* ---------- Input ---------- */
  window.addEventListener("keydown", (e) => {
    if (!open) return;
    const t = e.target;
    if (t && t.closest && t.closest("input, textarea, select, [contenteditable='true']")) return;
    e.stopImmediatePropagation(); // the paper's keys sleep while the screen is up
    const reader = live && live.kind === "reader" && live.on ? live.el : null;
    switch (e.key) {
      case "ArrowRight": e.preventDefault(); step(1); break;
      case "ArrowLeft": e.preventDefault(); step(-1); break;
      case "ArrowDown":
        e.preventDefault();
        if (reader) reader.scrollBy({ top: 140, behavior: "smooth" }); else watch(true);
        break;
      case "Enter": e.preventDefault(); watch(true); break;
      case "ArrowUp":
        e.preventDefault();
        if (reader && reader.scrollTop > 4) reader.scrollBy({ top: -140, behavior: "smooth" }); else watch(false);
        break;
      case "PageDown": e.preventDefault(); if (reader) reader.scrollBy({ top: reader.clientHeight * 0.85, behavior: "smooth" }); break;
      case "PageUp": e.preventDefault(); if (reader) reader.scrollBy({ top: -reader.clientHeight * 0.85, behavior: "smooth" }); break;
      case "Escape": e.preventDefault(); if (lean.target) watch(false); else hide(); break;
      case " ":
        e.preventDefault();
        if (reader) reader.scrollBy({ top: reader.clientHeight * 0.85, behavior: "smooth" });
        else if (film && lean.target) { if (film.paused) film.play().catch(() => {}); else film.pause(); redraw(); }
        else if (live && live.kind === "yt") { live.paused = !live.paused; ytCommand(live.paused ? "pauseVideo" : "playVideo"); }
        else watch(true);
        break;
      case "1": case "2": case "3": case "4": setGroup(Object.keys(GROUPS)[Number(e.key) - 1]); break;
      default: break;
    }
  }, true);

  // Drag to spin; a click picks a card, leans in on the chosen one or the screen, or picks up the paper.
  canvas.addEventListener("pointerdown", (e) => {
    if (!ready || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, start: ring.pos, moved: false, t: performance.now(), v: 0, lx: e.clientX };
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (Math.abs(dx) > 6) drag.moved = true;
    if (!drag.moved || lean.target) return;
    const now = performance.now(), per = root.clientWidth / 3.2;
    ring.pos = drag.start - dx / per;
    drag.v = (-(e.clientX - drag.lx) / per / Math.max(1, now - drag.t)) * 1000; drag.lx = e.clientX; drag.t = now;
    kick();
  });
  canvas.addEventListener("pointerup", (e) => {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.moved && !lean.target) { ring.target = Math.round(ring.pos + d.v * 0.25); ring.vel = d.v; kick(); return; }
    pick(e.clientX, e.clientY);
  });
  canvas.addEventListener("pointercancel", () => { drag = null; ring.target = Math.round(ring.pos); kick(); });
  let wheelAt = 0;
  canvas.addEventListener("wheel", (e) => {
    if (!ready || lean.target) return;
    e.preventDefault();
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY, now = performance.now();
    if (Math.abs(d) > 8 && now - wheelAt > 220) { wheelAt = now; step(d > 0 ? 1 : -1); }
  }, { passive: false });
  function inQuad(px, py, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function pick(cx, cy) {
    const r = canvas.getBoundingClientRect(), w = canvas.width, h = canvas.height, dpr = w / r.width;
    const px = (cx - r.left) * dpr, py = (cy - r.top) * dpr;
    if (lean.target) { watch(false); return; }
    const corners = (M) => [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([a, b]) =>
      project([M[0] * a + M[4] * b + M[12], M[1] * a + M[5] * b + M[13], M[2] * a + M[6] * b + M[14]], w, h));
    // the screen?
    const s = [[SCREEN.x0, SCREEN.y1], [SCREEN.x1, SCREEN.y1], [SCREEN.x1, SCREEN.y0], [SCREEN.x0, SCREEN.y0]].map(([x, y]) => project([x, y, SCREEN.z], w, h));
    if (inQuad(px, py, s)) { watch(true); return; }
    // a card?
    let best = -1, bestD = Infinity;
    items.forEach((it, i) => {
      const { M } = cardMatrix(i, false);
      if (inQuad(px, py, corners(M))) { const d = dist2(M); if (d < bestD) { bestD = d; best = i; } }
    });
    if (best >= 0) { if (best === current()) watch(true); else goTo(best); return; }
    // the paper on the desk?
    if (inQuad(px, py, corners(m4.flat([PAPER.x, 0.004, PAPER.z], PAPER.a, PAPER.w, PAPER.h)))) hide();
  }
  canvas.addEventListener("pointermove", (e) => {
    if (drag || !ready || lean.target) return;
    // The paper is clickable: show it.
    const r = canvas.getBoundingClientRect(), w = canvas.width, dpr = w / r.width;
    const M = m4.flat([PAPER.x, 0.004, PAPER.z], PAPER.a, PAPER.w, PAPER.h);
    const pts = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([a, b]) => project([M[0] * a + M[4] * b + M[12], M[1] * a + M[5] * b + M[13], M[2] * a + M[6] * b + M[14]], w, canvas.height));
    const over = inQuad((e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr, pts);
    canvas.style.cursor = over ? "pointer" : "";
    canvas.title = over ? "Back to the paper" : "";
  });
  window.addEventListener("resize", () => { if (open) resize(); });
})();
