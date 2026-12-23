/*
 * Magazine page-turn engine: a deformable paper sheet rendered with WebGL (no libraries).
 *
 * THE SHEET
 * Paper bends without stretching. A bent sheet is a "developable" surface: it is swept out by
 * straight lines (rulings) along which it stays flat, and it only bends across them. Each sheet
 * is built that way: it is folded by a small angle about each of 160 rulings in turn, chaining
 * the rotations from the spine outward, so a bend anywhere carries the whole rest of the sheet
 * with it. No part of the paper is ever stretched or treated separately.
 *   - At rest the rulings are vertical and the whole page curves: steepest where it leaves the
 *     spine, easing out toward the outer edge.
 *   - As the sheet leaves its stack, the rulings beyond the spine region fan out and slant
 *     toward the corner being turned, which gives the angled fold.
 *   - Turn model: the spine edge lifts, a curl travels across the sheet with the held edge
 *     leading, and the outer part trails as it lands. The open-page curve relaxes only as the
 *     spine edge actually lifts, which keeps the sheet above the stack it is leaving.
 *
 * CONTENT
 * Each page's HTML is captured into a texture (an SVG <foreignObject> image) and mapped onto the
 * sheet, so all text and pictures follow the real surface at rest and through every turn. The
 * one exception is the live video: while its page is at rest, the real <video> element (with
 * native controls and a speed badge) is placed over the canvas and fitted, by a perspective
 * transform, onto the four corners of the video frame on the curved page.
 *
 * LIGHT
 * Per-pixel shading from the sheet's actual surface normal: diffuse light from a lamp at the
 * upper left, a soft specular glare that depends on lamp, surface and viewer, and ambient
 * darkening deep in the spine. A turning sheet casts a soft shadow projected from its real shape.
 *
 * STACKING
 * One 3D scene with a depth buffer; resting sheets sit a fraction of a pixel apart.
 *
 * Coordinates: world units are CSS pixels, origin at the centre of the stage, x right, y down,
 * z toward the viewer. Sheet coordinates (u, v): u from the spine across the page, v down.
 */
(function () {
  "use strict";

  const PAGES = window.PAGES || [];
  if (PAGES.length % 2) PAGES.push({ html: "" }); // keep an even count
  const n = PAGES.length / 2;

  const $ = (id) => document.getElementById(id);
  const stage = $("stage"), book = $("book"), canvas = $("gl"), tableShadow = $("tableShadow");
  const indicator = $("indicator"), hint = $("hint"), hud = $("hud");
  const btn = { first: $("btnFirst"), prev: $("btnPrev"), next: $("btnNext"), last: $("btnLast") };
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- Tunables ---------- */
  const ASPECT = 0.77;          // page width / height (roughly US magazine trim)
  const STIFFNESS = reduceMotion ? 600 : 55;
  const DAMPING = 2 * Math.sqrt(STIFFNESS); // critically damped: no overshoot
  const REST_ANGLE = 0.5;       // slope (radians) at which a fully open page leaves the spine
  const REST_POWER = 2.8;       // how the open page's curve is spread: higher = more of it near the spine
  const SPINE_ZONE = 0.13;      // share of the width near the spine where fold lines always stay vertical
  const CURL_MAX = 2.4;         // peak extra bend across the sheet mid-turn (radians)
  const CURL_HALF = 0.2;        // half-width of the bending zone, in ruling units (0–1)
  const COVER_STIFF = 0.35;     // covers are stiffer: they bend this much as much as pages
  const FAN_SLANT = 0.9;        // horizontal run of the fold near the held corner, × page width
  const SLANT_IN = 0.08;        // turn progress over which the fold reaches its full slant
  const LEAD = 0.25;            // how far the held edge leads the spine through the turn
  const LEAD_RATE = 6;          // how quickly the curl's direction follows a reversal (1/s)
  const PERSPECTIVE = 2.4;      // camera distance in page heights
  const STACK_GAP = 0.6;        // px between stacked sheets
  const EDGE = 1.5;             // px of stacked page edges visible beyond the top sheet…
  const EDGE_PER = 0.45;        // …plus this much per sheet in the stack (the stacks visibly thicken)
  const PEEL_T = 0.04;          // corner lift when hovering near a page edge
  const PEEL_ZONE = 0.22;       // outer share of a page that triggers the peel
  const STAGGER_MS = 110;       // delay between sheets when jumping to the covers
  // ?slowmo=4 runs every motion (page turns, the transitions, the desk's camera) four times slower,
  // for judging the motion frame by frame. Development only; 1 otherwise.
  const SLOWMO = Math.max(1, Math.min(20, Number(new URLSearchParams(location.search).get("slowmo")) || 1));
  window.MAG_SLOWMO = SLOWMO;
  const REST = 0.0005;          // t within this of 0 or 1 counts as lying flat
  const SG = 0.15;              // share of the ruling range used by the spine zone
  const M = 160;                // ruling steps across a sheet (smoothness of bends)
  const COLS = 64, ROWS = 44;   // mesh resolution
  const LIGHT = normalize3([-0.35, -0.55, 0.76]); // toward the lamp (y is down, so -y = from above)
  const PAPER = [0.984, 0.976, 0.957]; // paper colour, refreshed from the theme's --paper
  let paperCss = "#fbf9f4";
  let coverLive = null, coverInReader = false;   // the Ridgeline cover's live item (set while building the media layer)
  function readPaper() {
    const raw = getComputedStyle(document.documentElement).getPropertyValue("--paper").trim();
    if (!raw) return;
    const c2 = document.createElement("canvas").getContext("2d");
    c2.fillStyle = "#fbf9f4"; c2.fillStyle = raw;
    const m = /^#([0-9a-f]{6})$/i.exec(c2.fillStyle);
    if (!m) return;
    paperCss = c2.fillStyle;
    const n = parseInt(m[1], 16);
    PAPER[0] = ((n >> 16) & 255) / 255; PAPER[1] = ((n >> 8) & 255) / 255; PAPER[2] = (n & 255) / 255;
  }
  readPaper();

  const PI = Math.PI;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const smooth = (e0, e1, x) => { const k = clamp((x - e0) / (e1 - e0), 0, 1); return k * k * (3 - 2 * k); };
  function normalize3(v) { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; }

  /* ---------- Hidden page copies (for measuring) and the live video ---------- */
  const mediaLayer = document.createElement("div");
  mediaLayer.className = "media-layer";
  stage.appendChild(mediaLayer);

  /* YouTube: a page element <div data-youtube="VIDEO_ID"></div> becomes a YouTube player. The
     player can't be painted onto the curved page (the browser keeps YouTube's picture private), so
     it is placed over the page while the page is still, like the live video, and the page shows
     the video's thumbnail while it turns. It is driven through YouTube's embed messaging, behind
     the same play / pause / playbackRate / events interface as a <video>, so the keys, the speed
     pill and read-aloud treat both alike. */
  const YT_HOST = "https://www.youtube-nocookie.com";
  const ytThumbs = new Map(); // video id -> thumbnail as a data URL (once fetched)
  // short: a vertical clip that starts muted and loops (it plays by itself while its page is open).
  function makeYouTube(id, short) {
    const iframe = document.createElement("iframe");
    const eid = encodeURIComponent(id);
    iframe.src = `${YT_HOST}/embed/${eid}?enablejsapi=1&playsinline=1&rel=0${short ? `&mute=1&loop=1&playlist=${eid}` : ""}&origin=${encodeURIComponent(location.origin)}`;
    iframe.title = "YouTube video";
    iframe.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    iframe.allowFullscreen = true;
    iframe.referrerPolicy = "strict-origin-when-cross-origin";
    iframe.className = "yt-frame";
    const player = new EventTarget();
    let paused = true, ended = false, rate = 1, ready = false, pollTimer = 0;
    const queue = [];
    const post = (msg) => { try { iframe.contentWindow.postMessage(JSON.stringify(msg), YT_HOST); } catch (_) { /* not loaded yet */ } };
    const send = (func, args) => { const m = { event: "command", func, args: args || [] }; if (ready) post(m); else queue.push(m); };
    const fire = (type) => player.dispatchEvent(new Event(type));
    iframe.addEventListener("load", () => {
      // Ask the player to report its state; repeat until it answers.
      clearInterval(pollTimer);
      let tries = 0;
      pollTimer = setInterval(() => { if (ready || ++tries > 40) { clearInterval(pollTimer); return; } post({ event: "listening", id }); }, 250);
    });
    const onState = (st) => {
      if (st === 1 || st === 3) { if (paused || ended) { paused = false; ended = false; fire("play"); } }
      else if (st === 2) { if (!paused) { paused = true; fire("pause"); } }
      else if (st === 0) { paused = true; ended = true; fire("pause"); fire("ended"); }
    };
    window.addEventListener("message", (e) => {
      if (e.source !== iframe.contentWindow) return;
      let data;
      try { data = typeof e.data === "string" ? JSON.parse(e.data) : e.data; } catch (_) { return; }
      if (!data || typeof data !== "object") return;
      if (!ready) { ready = true; clearInterval(pollTimer); queue.splice(0).forEach(post); }
      const info = data.info;
      if (data.event === "onStateChange") onState(info);
      else if (data.event === "onPlaybackRateChange" && typeof info === "number") { if (info !== rate) { rate = info; fire("ratechange"); } }
      else if (data.event === "infoDelivery" && info && typeof info === "object") {
        if (typeof info.playerState === "number") onState(info.playerState);
        if (typeof info.playbackRate === "number" && info.playbackRate !== rate) { rate = info.playbackRate; fire("ratechange"); }
      }
    });
    Object.defineProperties(player, {
      paused: { get: () => paused },
      ended: { get: () => ended },
      readyState: { get: () => 0 },       // never painted into the page texture
      isYouTube: { value: true },
      iframe: { value: iframe },
      playbackRate: {
        get: () => rate,
        set: (r) => { if (r !== rate) { rate = r; send("setPlaybackRate", [r]); fire("ratechange"); } },
      },
      currentTime: { get: () => 0, set: (t) => send("seekTo", [t, true]) },
    });
    player.play = () => { send("playVideo"); return Promise.resolve(); };
    player.pause = () => send("pauseVideo");
    return player;
  }
  // Fetch a video's thumbnail so the page can show it while it turns (only if YouTube allows it).
  function loadYouTubeThumb(id, p) {
    if (ytThumbs.has(id)) return;
    ytThumbs.set(id, "");
    fetch(`https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg`, { mode: "cors" })
      .then((r) => (r.ok ? r.blob() : Promise.reject()))
      .then((b) => new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.readAsDataURL(b); }))
      .then((url) => { ytThumbs.set(id, url); scheduleRaster(); })
      .catch(() => { /* keep the plain YouTube panel */ });
  }

  /* X / Instagram official embeds: the platform's own widget, mounted while its page is on the
     open spread and removed when the page turns away (which also stops any playback). */
  const EMBED_SCRIPTS = { x: "https://platform.twitter.com/widgets.js", instagram: "https://www.instagram.com/embed.js" };
  const loadedScripts = new Map();
  function loadScript(src) {
    if (!loadedScripts.has(src)) {
      loadedScripts.set(src, new Promise((res, rej) => {
        const sc = document.createElement("script");
        sc.src = src; sc.async = true; sc.onload = res; sc.onerror = rej;
        document.head.appendChild(sc);
      }));
    }
    return loadedScripts.get(src);
  }
  function makeEmbed(kind, url) {
    const host = document.createElement("div");
    host.className = "embed-host";
    const label = kind === "x" ? "X" : "Instagram";
    const fallback = () => {
      const a = document.createElement("a");
      a.href = url; a.target = "_blank"; a.rel = "noopener"; a.className = "embed-fallback";
      a.textContent = `Open on ${label}`;
      host.replaceChildren(a);
    };
    return {
      host, mounted: false,
      mount() {
        if (this.mounted || !url) return;
        this.mounted = true;
        const bq = document.createElement("blockquote");
        const a = document.createElement("a");
        if (kind === "x") {
          bq.className = "twitter-tweet"; bq.setAttribute("data-dnt", "true");
          a.href = url.replace("//x.com/", "//twitter.com/");
        } else {
          bq.className = "instagram-media";
          bq.setAttribute("data-instgrm-permalink", url); bq.setAttribute("data-instgrm-version", "14");
          a.href = url; a.textContent = "View on Instagram";
        }
        bq.appendChild(a);
        host.replaceChildren(bq);
        loadScript(EMBED_SCRIPTS[kind]).then(() => {
          if (!this.mounted) return;
          if (kind === "x" && window.twttr && window.twttr.widgets) window.twttr.widgets.load(host);
          if (kind === "instagram" && window.instgrm) window.instgrm.Embeds.process();
        }).catch(fallback);
      },
      unmount() { if (this.mounted) { this.mounted = false; host.replaceChildren(); } },
    };
  }

  /* Live items: things on a page that can't be painted onto the curved page (a playing video,
     YouTube, X / Instagram embeds). Each sits in its own page-sized box in the media layer, mapped
     onto its spot on the curved page while the page is still, with a light-and-shade wash matching
     the page's curve. A video inside a .sideways block is turned 90° (the centrefold). */
  const faces = PAGES.map((pg, p) => {
    const el = document.createElement("div");
    el.className = `face page-box ${p % 2 ? "back" : "front"}${pg.cover ? " is-cover" : ""}`;
    el.innerHTML = pg.html;
    book.appendChild(el);
    const face = { el, video: null, lives: [], tex: null, ready: false, raster: null, comp: null, shown: null };
    el.querySelectorAll("video, [data-youtube], [data-embed], [data-post], [data-ridgeline]").forEach((node) => {
      const L = { kind: "", ph: null, el: null, player: null, embed: null, rot: node.closest(".sideways") ? 90 : 0,
        rect: null, box: null, wrap: null, wash: null, shown: null, quad: null };
      if (node.tagName === "VIDEO") {
        // Leave a same-sized placeholder (showing the poster) in the page; the real video moves out.
        const vph = document.createElement("div");
        vph.className = "vph";
        node.replaceWith(vph);
        Object.assign(L, { kind: "video", ph: vph, el: node, player: node });
      } else if (node.hasAttribute("data-youtube")) {
        const id = node.getAttribute("data-youtube");
        const short = node.hasAttribute("data-short");
        const yt = makeYouTube(id, short);
        loadYouTubeThumb(id, p);
        Object.assign(L, { kind: "youtube", ph: node, el: yt.iframe, player: yt, short });
      } else if (node.hasAttribute("data-ridgeline")) {
        // The animated cover: its native button (with the original image inside) moves into the
        // media layer and is mapped onto the cover while the cover lies still; the page texture
        // underneath gets a still of the same canvas for turns and for the desk.
        const button = node.querySelector("button");
        Object.assign(L, { kind: "cover", ph: node, el: button });
        coverLive = L;
        // Clicks on most of the cover play/pause it (the module's own handler); the outer edge is
        // left to the page so the cover can still be peeled and dragged open.
        const hit = document.createElement("div");
        hit.className = "cover-hit";
        hit.setAttribute("data-no-flip", "");
        hit.addEventListener("click", () => button.click());
        L.hit = hit;
      } else if (node.hasAttribute("data-post")) {
        // A post card: a crisp live copy sits over the painted one, so it can be brought up close
        // and opened (its "Open the post" link shows only then).
        const copy = document.createElement("div");
        copy.className = "ed live-post";
        copy.appendChild(node.cloneNode(true));
        copy.addEventListener("click", (e) => { if (!e.target.closest("a")) { e.stopPropagation(); if (centre !== L) enterCentrefold(L); } });
        Object.assign(L, { kind: "post", ph: node, el: copy, post: true });
      } else {
        const url = node.getAttribute("data-url") || "";
        const em = makeEmbed(node.getAttribute("data-embed") === "x" ? "x" : "instagram", /^https:\/\//.test(url) ? url : "");
        Object.assign(L, { kind: "embed", ph: node, el: em.host, embed: em });
      }
      const box = document.createElement("div");
      box.className = `media-box ${p % 2 ? "back" : "front"}`;
      const wrap = document.createElement("div");
      wrap.className = `media-wrap media-${L.kind}`;
      const block = L.ph.closest(".video-block");
      const badge = block && block.querySelector(".video-badge");
      if (badge) wrap.appendChild(badge.cloneNode(true));
      wrap.appendChild(L.el);
      if (L.hit) wrap.appendChild(L.hit);
      const wash = document.createElement("div");
      wash.className = "media-wash";
      box.appendChild(wrap);
      box.appendChild(wash);
      mediaLayer.appendChild(box);
      Object.assign(L, { box, wrap, wash });
      if (L.player) {
        for (const ev of ["play", "pause", "ended", "ratechange"]) L.player.addEventListener(ev, () => updateHud());
        // Playing a video brings it up close (a sideways one turns the magazine); Shorts play muted
        // in place unless the video tour brings them up.
        if (!L.short) L.player.addEventListener("play", () => enterCentrefold(L));
        L.player.addEventListener("ended", () => { if (centre === L) exitCentrefold(); });
        if (!face.video) face.video = L.player;
      }
      face.lives.push(L);
    });
    return face;
  });
  const isCoverLeaf = (i) => !!(PAGES[2 * i].cover || PAGES[2 * i + 1].cover);

  /* ---------- Sheet state ---------- */
  const leaves = [];
  for (let i = 0; i < n; i++) {
    leaves.push({
      i,
      t: 0, vel: 0,     // turn progress: 0 = lying on the right, 1 = lying on the left
      target: 0,        // 0 or 1: the side the sheet is heading to
      peel: 0,          // hover lift, in t
      corner: "b",      // corner being turned: "b"ottom or "t"op
      lead: 1,          // +1 turning toward the left, -1 toward the right (eased on reversal)
      bias: 0,          // extra curl from lifting the corner while dragging (eases away on release)
      dragging: false,
    });
  }

  /* ---------- WebGL setup ---------- */
  let gl = null;
  try { gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: true, depth: true }); } catch (_) { gl = null; }
  let useGL = !!gl;

  const SHEET_VS = `
    attribute vec3 aPos; attribute vec3 aNrm; attribute vec2 aUV; attribute float aAO;
    uniform mat4 uProj;
    varying vec3 vPos; varying vec3 vNrm; varying vec2 vUV; varying float vAO;
    void main() { vPos = aPos; vNrm = aNrm; vUV = aUV; vAO = aAO; gl_Position = uProj * vec4(aPos, 1.0); }`;
  const SHEET_FS = `
    precision highp float;
    varying vec3 vPos; varying vec3 vNrm; varying vec2 vUV; varying float vAO;
    uniform sampler2D uTexF; uniform sampler2D uTexB;
    uniform float uHasF, uHasB, uMode, uPageW;
    uniform vec3 uLight, uCam, uPaper;
    void main() {
      vec3 N = normalize(vNrm);
      vec3 V = normalize(uCam - vPos);
      // Which side of the sheet faces the viewer, from the triangle's real orientation on screen.
      // (The smoothed normal can disagree where the curl turns edge-on, which mixed front and back.)
      bool front = gl_FrontFacing;
      if (!front) N = -N;
      vec3 base;
      if (uMode > 0.5) {
        // stack under the top sheet: paper, with page edges showing beyond the page width
        float edge = step(1.0, vUV.x);
        float stripe = step(0.5, fract((vUV.x - 1.0) * uPageW));
        base = uPaper * mix(1.0, 0.84 + 0.08 * stripe, edge);
      } else {
        vec2 uv = front ? vUV : vec2(1.0 - vUV.x, vUV.y);
        vec4 tex = front ? texture2D(uTexF, uv) : texture2D(uTexB, uv);
        float has = front ? uHasF : uHasB;
        base = mix(uPaper, tex.rgb, has);
      }
      // Diffuse light, normalised so a page facing straight up reads at its true colour.
      float amb = 0.5, kd = 0.5;
      float lum = (amb + kd * max(dot(N, uLight), 0.0)) / (amb + kd * uLight.z);
      // Soft paper glare (Blinn-Phong): a tight sheen plus a broad one.
      vec3 H = normalize(uLight + V);
      float nh = clamp(dot(N, H), 0.0, 1.0);
      float spec = 0.30 * pow(nh, 70.0) + 0.05 * pow(nh, 10.0);
      gl_FragColor = vec4(base * lum * vAO + spec, 1.0);
    }`;
  const SHADOW_VS = `
    attribute vec3 aPos; attribute float aA;
    uniform mat4 uProj;
    varying float vA; varying vec2 vXY;
    void main() { vA = aA; vXY = aPos.xy; gl_Position = uProj * vec4(aPos, 1.0); }`;
  const SHADOW_FS = `
    precision mediump float;
    varying float vA; varying vec2 vXY;
    uniform vec4 uClip; uniform float uScale;
    void main() {
      if (vXY.x < uClip.x || vXY.x > uClip.z || vXY.y < uClip.y || vXY.y > uClip.w) discard;
      gl_FragColor = vec4(0.0, 0.0, 0.0, vA * uScale);
    }`;

  let sheetProg, shadowProg, buf = {}, whiteTex, idxCount = 0;
  function compile(vs, fs) {
    const mk = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      return sh;
    };
    const pr = gl.createProgram();
    gl.attachShader(pr, mk(gl.VERTEX_SHADER, vs));
    gl.attachShader(pr, mk(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
    const loc = { prog: pr };
    const na = gl.getProgramParameter(pr, gl.ACTIVE_ATTRIBUTES);
    for (let k = 0; k < na; k++) { const a = gl.getActiveAttrib(pr, k); loc[a.name] = gl.getAttribLocation(pr, a.name); }
    const nu = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS);
    for (let k = 0; k < nu; k++) { const u = gl.getActiveUniform(pr, k); loc[u.name] = gl.getUniformLocation(pr, u.name); }
    return loc;
  }
  function initGL() {
    sheetProg = compile(SHEET_VS, SHEET_FS);
    shadowProg = compile(SHADOW_VS, SHADOW_FS);
    for (const k of ["pos", "nrm", "uv", "ao", "spos", "sa"]) buf[k] = gl.createBuffer();
    // One index buffer serves every sheet: the mesh grid is the same for all of them.
    const idx = new Uint16Array(COLS * ROWS * 6);
    let q = 0;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const a = r * (COLS + 1) + c, b = a + 1, d = a + COLS + 1, e = d + 1;
        idx[q++] = a; idx[q++] = d; idx[q++] = b;
        idx[q++] = b; idx[q++] = d; idx[q++] = e;
      }
    }
    idxCount = q;
    buf.idx = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buf.idx);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    whiteTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, whiteTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);
    gl.clearColor(0, 0, 0, 0);
  }
  if (useGL) {
    try { initGL(); } catch (err) { console.warn("WebGL setup failed; showing flat pages.", err); useGL = false; }
  }

  // Fallback: no 3D. Show the current spread as flat live pages, with the video back in its page.
  function enterFlatMode(reason) {
    if (reason) console.warn(reason);
    useGL = false;
    canvas.style.display = "none";
    mediaLayer.style.display = "none";
    faces.forEach((f) => {
      f.shown = null;
      for (const L of f.lives) {
        if (L.kind === "video") L.ph.replaceWith(L.el); else L.ph.appendChild(L.el);
        if (L.embed) L.embed.mount();
      }
    });
    render();
  }
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); enterFlatMode("WebGL context lost; showing flat pages."); });

  /* ---------- Layout ---------- */
  let pageW = 400, pageH = 520, stageW = 0, stageH = 0, stageLeft = 0, camD = 1000;
  let bookOffset = 0, alpha = 0, restDepth = 0;
  let iTopR = n, iTopL = -1;
  const meshCache = new Map();

  function layout() {
    const r = stage.getBoundingClientRect();
    stageW = r.width; stageH = r.height; stageLeft = r.left;
    pageH = Math.min(r.height * 0.9, (r.width * 0.94) / 2 / ASPECT);
    pageW = pageH * ASPECT;
    camD = PERSPECTIVE * pageH;
    document.documentElement.style.setProperty("--page-w", pageW + "px");
    document.documentElement.style.setProperty("--page-h", pageH + "px");
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(stageW * dpr));
    canvas.height = Math.max(1, Math.round(stageH * dpr));
    if (gl && useGL) gl.viewport(0, 0, canvas.width, canvas.height);
    meshCache.clear();
    // Where each live item sits on its page (measured from the hidden page copy).
    faces.forEach((f) => {
      if (!f.lives.length) return;
      const fr = f.el.getBoundingClientRect();
      for (const L of f.lives) {
        if (!L.ph.isConnected) continue;
        const vr = L.ph.getBoundingClientRect();
        const rect = { x: vr.left - fr.left, y: vr.top - fr.top, w: vr.width, h: vr.height };
        L.rect = rect;
        L.box.style.width = pageW + "px";
        L.box.style.height = pageH + "px";
        // The live element keeps its own upright size; a sideways one is turned to fill its spot.
        const w = L.rot ? rect.h : rect.w, h = L.rot ? rect.w : rect.h;
        Object.assign(L.wrap.style, {
          left: rect.x + (rect.w - w) / 2 + "px", top: rect.y + (rect.h - h) / 2 + "px",
          width: w + "px", height: h + "px", transform: L.rot ? `rotate(${L.rot}deg)` : "",
        });
        if (L.kind === "cover") {
          // Uncropped 3:4 artwork, as large as the page allows, centred.
          const cw = Math.min(rect.w, rect.h * 0.75), ch = cw / 0.75;
          L.wrapRect = { x: rect.x + (rect.w - cw) / 2, y: rect.y + (rect.h - ch) / 2, w: cw, h: ch };
          Object.assign(L.wrap.style, { left: L.wrapRect.x + "px", top: L.wrapRect.y + "px", width: cw + "px", height: ch + "px" });
        }
        Object.assign(L.wash.style, { left: rect.x + "px", top: rect.y + "px", width: rect.w + "px", height: rect.h + "px" });
        if (L.post) L.el.style.fontSize = getComputedStyle(L.ph).fontSize; // same text size as the page
      }
    });
    scheduleRaster();
    render();
  }
  window.addEventListener("resize", () => { exitCentrefold(); layout(); });

  /* ---------- Sheet geometry ---------- */
  // The ruling at parameter s, as [u where it meets the top edge, u where it meets the bottom edge].
  // Vertical across the spine zone; beyond it they fan out so the ruling through the held corner
  // is the most slanted (slant = 0 makes every ruling vertical). They never cross inside the page.
  function rulingAt(s, Ws, g, slant, top) {
    if (s <= SG) { const u = (g * s) / SG; return [u, u]; }
    const q = (s - SG) / (1 - SG);
    const lin = g + (Ws - g) * q, sl = lin + slant * q * q;
    return top ? [lin, sl] : [sl, lin];
  }
  // Which ruling passes through sheet point (u, v)?
  function rulingOf(u, v, Ws, g, slant, top) {
    if (u <= g) return (SG * u) / g;
    const w = top ? v / pageH : 1 - v / pageH;  // weight toward the slanted end of the ruling
    const A = slant * w, B = Ws - g, C = g - u;
    const q = A < 1e-6 ? (u - g) / B : (-B + Math.sqrt(Math.max(0, B * B - 4 * A * C))) / (2 * A);
    return SG + (1 - SG) * clamp(q, 0, 1);
  }
  // The open page's curve: its angle above the table at distance u from the spine.
  const restAngle = (u) => alpha * Math.pow(Math.max(0, 1 - u / pageW), REST_POWER);

  // Frames: for each ruling step j, the rigid placement (3×3 rotation + translation) of the strip
  // of paper between ruling j and ruling j+1.
  const FR = new Float64Array((M + 1) * 12);
  // The sheet's shape as one angle per strip: how far each strip is tilted up from the right-hand
  // table, from the spine outward. It is the spine lift, plus the open-page curve, plus the curl.
  // Strips are compared by index between sheets, which is how stacking is kept coherent.
  function profileFor(pose, Ws, out) {
    const g = SPINE_ZONE * pageW, ds = 1 / M;
    // Each fold line takes the open-page slope found where it meets the held edge (its end nearest
    // the spine). Along that edge the sheet then matches the page beneath exactly, and everywhere
    // else it lies on or above it, so a slanted fold can never dip through the page below.
    let curl = 0, rest = 0;
    for (let j = 0; j <= M; j++) {
      if (j < M) {
        const ab = rulingAt((j + 0.5) * ds, Ws, g, pose.slant, pose.top);
        rest = pose.sig * restAngle(Math.min(ab[0], ab[1]));
      }
      out[j] = pose.gamma + rest + curl;
      const x = ((j + 1) * ds - pose.c) / pose.hw;
      if (x > -1 && x < 1) curl += ((pose.k * (1 + Math.cos(PI * x))) / (2 * pose.hw)) * ds;
    }
    return out;
  }
  const PROF_TMP = new Float64Array(M + 1);

  // Frames: for each ruling step j, the rigid placement (3×3 rotation + translation) of the strip
  // of paper between ruling j and ruling j+1. Uses pose.prof if given (an adjusted shape).
  function buildFrames(pose, Ws) {
    const g = SPINE_ZONE * pageW, H = pageH, ds = 1 / M;
    const prof = pose.prof || profileFor(pose, Ws, PROF_TMP);
    // Strip 0: hinged on the spine.
    const A0 = prof[0];
    const cA = Math.cos(A0), sA = Math.sin(A0);
    FR[0] = cA; FR[1] = 0; FR[2] = -sA;
    FR[3] = 0; FR[4] = 1; FR[5] = 0;
    FR[6] = sA; FR[7] = 0; FR[8] = cA;
    FR[9] = pose.ox; FR[10] = pose.oy; FR[11] = pose.oz;
    for (let j = 0; j < M; j++) {
      const s = (j + 1) * ds, o = j * 12, o2 = o + 12;
      const delta = prof[j + 1] - prof[j];
      if (Math.abs(delta) < 1e-9) { for (let m = 0; m < 12; m++) FR[o2 + m] = FR[o + m]; continue; }
      // Rotate by delta about this ruling (a line in the flat sheet through (a,0) and (b,H)).
      const ab = rulingAt(s, Ws, g, pose.slant, pose.top), a = ab[0];
      let dx = ab[1] - a, dy = H;
      const L = Math.hypot(dx, dy); dx /= L; dy /= L;
      const kx = -dx, ky = -dy;                 // axis chosen so a positive bend lifts the paper
      const c = Math.cos(delta), sn = Math.sin(delta), C1 = 1 - c;
      const h0 = c + kx * kx * C1, h1 = kx * ky * C1, h2 = ky * sn;
      const h3 = ky * kx * C1, h4 = c + ky * ky * C1, h5 = -kx * sn;
      const h6 = -ky * sn, h7 = kx * sn, h8 = c;
      const t0 = a - h0 * a, t1 = -h3 * a, t2 = -h6 * a;  // keep the ruling's point (a,0,0) fixed
      const r0 = FR[o], r1 = FR[o + 1], r2 = FR[o + 2], r3 = FR[o + 3], r4 = FR[o + 4], r5 = FR[o + 5];
      const r6 = FR[o + 6], r7 = FR[o + 7], r8 = FR[o + 8];
      FR[o2] = r0 * h0 + r1 * h3 + r2 * h6; FR[o2 + 1] = r0 * h1 + r1 * h4 + r2 * h7; FR[o2 + 2] = r0 * h2 + r1 * h5 + r2 * h8;
      FR[o2 + 3] = r3 * h0 + r4 * h3 + r5 * h6; FR[o2 + 4] = r3 * h1 + r4 * h4 + r5 * h7; FR[o2 + 5] = r3 * h2 + r4 * h5 + r5 * h8;
      FR[o2 + 6] = r6 * h0 + r7 * h3 + r8 * h6; FR[o2 + 7] = r6 * h1 + r7 * h4 + r8 * h7; FR[o2 + 8] = r6 * h2 + r7 * h5 + r8 * h8;
      FR[o2 + 9] = r0 * t0 + r1 * t1 + r2 * t2 + FR[o + 9];
      FR[o2 + 10] = r3 * t0 + r4 * t1 + r5 * t2 + FR[o + 10];
      FR[o2 + 11] = r6 * t0 + r7 * t1 + r8 * t2 + FR[o + 11];
    }
  }
  // World position of sheet point (u, v) for the frames last built.
  function sheetPoint(u, v, Ws, pose) {
    const sm = rulingOf(u, v, Ws, SPINE_ZONE * pageW, pose.slant, pose.top) * M;
    const o = Math.min(M - 1, Math.floor(sm)) * 12;
    return [FR[o] * u + FR[o + 1] * v + FR[o + 9], FR[o + 3] * u + FR[o + 4] * v + FR[o + 10], FR[o + 6] * u + FR[o + 7] * v + FR[o + 11]];
  }
  // Screen position (relative to the stage) of a world point.
  function project(p) {
    const k = camD / (camD - p[2]);
    return [stageW / 2 + p[0] * k, stageH / 2 + p[1] * k];
  }

  // The mesh grid for a sheet of width Ws (texture coordinates are relative to the page width).
  function meshFor(Ws) {
    const key = Ws.toFixed(2);
    let m = meshCache.get(key);
    if (m) return m;
    const N = (COLS + 1) * (ROWS + 1);
    m = { Ws, N, u: new Float32Array(N), v: new Float32Array(N), uv: new Float32Array(N * 2) };
    let k = 0;
    for (let r = 0; r <= ROWS; r++) {
      for (let c = 0; c <= COLS; c++, k++) {
        const u = Ws * Math.pow(c / COLS, 1.15), v = (pageH * r) / ROWS;  // denser near the spine
        m.u[k] = u; m.v[k] = v;
        m.uv[2 * k] = u / pageW; m.uv[2 * k + 1] = v / pageH;
      }
    }
    meshCache.set(key, m);
    return m;
  }

  const MAXN = (COLS + 1) * (ROWS + 1);
  const POS = new Float32Array(MAXN * 3), NRM = new Float32Array(MAXN * 3), AO = new Float32Array(MAXN);
  const SPOS = new Float32Array(MAXN * 3), SA = new Float32Array(MAXN);

  // Place every mesh point of a sheet in the world for the given pose.
  function fillSheet(mesh, pose) {
    buildFrames(pose, mesh.Ws);
    const g = SPINE_ZONE * pageW;
    const aoAmt = 0.3 * (alpha / REST_ANGLE) * Math.abs(pose.sig);
    for (let k = 0; k < mesh.N; k++) {
      const u = mesh.u[k], v = mesh.v[k];
      const sm = rulingOf(u, v, mesh.Ws, g, pose.slant, pose.top) * M;
      const j = Math.min(M - 1, Math.floor(sm)), f = clamp(sm - j, 0, 1), f1 = 1 - f, o = j * 12;
      POS[3 * k] = FR[o] * u + FR[o + 1] * v + FR[o + 9];
      POS[3 * k + 1] = FR[o + 3] * u + FR[o + 4] * v + FR[o + 10];
      POS[3 * k + 2] = FR[o + 6] * u + FR[o + 7] * v + FR[o + 11];
      // Surface normal: blended between this strip and the next, for smooth shading.
      const nx = FR[o + 2] * f1 + FR[o + 14] * f, ny = FR[o + 5] * f1 + FR[o + 17] * f, nz = FR[o + 8] * f1 + FR[o + 20] * f;
      const l = Math.hypot(nx, ny, nz) || 1;
      NRM[3 * k] = nx / l; NRM[3 * k + 1] = ny / l; NRM[3 * k + 2] = nz / l;
      // Less ambient light reaches deep into the spine.
      const d = Math.max(0, 1 - u / pageW);
      AO[k] = 1 - aoAmt * Math.pow(d, 8);
    }
  }

  /* ---------- Turn model ---------- */
  // Where each sheet sits in the stacks. Resting sheets are STACK_GAP apart; the top sheet of each
  // stack touches z = 0 at its outer edge.
  function zOf(i, t) {
    const zr = (iTopR - i) * STACK_GAP, zl = (i - iTopL) * STACK_GAP;
    return zr + (zl - zr) * smooth(0, 1, t) + 1.5 * Math.sin(PI * t);
  }
  function poseFor(i, t, lead, bias, corner) {
    const st = Math.sin(PI * t);
    // While the whole magazine turns as one (variant A) the covers hold the pages: they bend almost
    // as stiffly as the cover, only a little more freely, so they part from it by a hair.
    const stiff = isCoverLeaf(i) ? COVER_STIFF : blockStiff || 1;
    // Curl: the free part of the sheet bends ahead in the first half of the turn and trails
    // behind as it lands; `lead` mirrors this when turning back, and blends during reversals.
    const k = CURL_MAX * stiff * st * (0.25 * lead - 1.5 * (t - 0.5)) * (1 + 0.6 * bias);
    // The held edge leads; the spine edge lifts only as far as the paper allows (never into a stack).
    const aOut = PI * (t + LEAD * lead * st);
    const gamma = clamp(aOut - k, 0, PI);
    return {
      gamma,
      // The open-page curve relaxes only as far as the spine edge has actually lifted. While the
      // sheet still lies at the spine it keeps exactly the curve of the page beneath it.
      sig: Math.cos(gamma),
      k,
      c: clamp(1 - 0.45 * st - 0.25 * bias, SG + CURL_HALF, 1), hw: CURL_HALF,
      top: corner === "t",
      slant: FAN_SLANT * pageW * smooth(0, SLANT_IN, Math.min(t, 1 - t)),
      ox: bookOffset, oy: -pageH / 2, oz: zOf(i, t) - restDepth,
    };
  }
  function restPose(side, z) {
    const right = side === "right";
    return { gamma: right ? 0 : PI, sig: right ? 1 : -1, k: 0, c: 1, hw: CURL_HALF, top: false, slant: 0, ox: bookOffset, oy: -pageH / 2, oz: z - restDepth };
  }
  // How far the spine sits below the outer edge of an open page.
  function restMetrics() {
    const N = 48;
    let dz = 0;
    for (let k = 0; k < N; k++) dz += Math.sin(restAngle(((k + 0.5) / N) * pageW)) * (pageW / N);
    restDepth = dz;
  }

  /* ---------- State helpers ---------- */
  const isResting = (l) => !l.dragging && (l.t <= REST || l.t >= 1 - REST);
  const turnedCount = () => leaves.filter((l) => l.target === 1).length;
  const firstUnturned = () => leaves.findIndex((l) => l.target === 0);
  const lastTurned = () => { for (let i = n - 1; i >= 0; i--) if (leaves[i].target === 1) return i; return -1; };
  const goalOf = (l) => (l.target === 1 ? 1 - l.peel : l.peel);

  function turn(l, target, corner) {
    if (isResting(l)) l.corner = corner || "b";
    l.target = target;
  }
  function next() {
    if (transition) return;
    const i = firstUnturned();
    if (i >= 0) { turn(leaves[i], 1); changed(); } else startTransition();
  }
  function prev() { if (transition) return; const i = lastTurned(); if (i >= 0) { turn(leaves[i], 0); changed(); } }

  let staggerTimers = [];
  function goTo(spread, stagger = STAGGER_MS) {
    // spread = number of sheets that should be turned (0 = front cover, n = back cover)
    staggerTimers.forEach(clearTimeout);
    staggerTimers = [];
    const forward = spread > turnedCount();
    const order = forward ? leaves.map((_, i) => i) : leaves.map((_, i) => n - 1 - i);
    let delay = 0;
    for (const i of order) {
      const want = i < spread ? 1 : 0;
      if (leaves[i].target !== want) {
        staggerTimers.push(setTimeout(() => { turn(leaves[i], want); changed(); }, delay * SLOWMO));
        delay += stagger;
      }
    }
  }

  function changed() {
    const c = turnedCount();
    let label;
    if (c === 0) label = "Front cover";
    else if (c === n) label = "Back cover";
    else label = `Pages ${2 * c - 1}–${2 * c} of ${PAGES.length - 2}`;
    indicator.textContent = label;
    btn.first.disabled = btn.prev.disabled = c === 0;
    btn.last.disabled = c === n;
    btn.next.disabled = false; // at the back cover, "next" goes on to the desk
    history.replaceState(null, "", "#" + c);
    pauseHiddenMedia(c);
    updateHud();
    kick();
    finishWatch(c);
  }

  /* ---------- From the last page to the desk ----------
     At the back cover, one more press of the forward arrow carries the reader to the desk. Two
     variants, for comparison (dev selector, ?dev): A turns the whole closed magazine over to its
     front cover; B flips every leaf back, fast, to the front cover. Both end in the same pose —
     the closed magazine, front cover up, centred — and then hand over to the desk scene
     (stream.js), whose camera starts exactly on that cover. */
  let bookRot = 0, turnBoost = 1, transition = null, blockStiff = 0;
  const VARIANTS = { a: "A · Turn the magazine over", b: "B · Flip back through the pages" };
  function variant() {
    const q = new URLSearchParams(location.search).get("transition");
    const v = (q || localStorage.getItem("mag-transition") || "a").toLowerCase();
    return VARIANTS[v] ? v : "a";
  }
  function finishWatch() { /* the hand-off now waits for the reader's forward press */ }
  function startTransition() {
    if (transition || document.body.classList.contains("desk-mode") || turnedCount() !== n || !leaves.every(isResting)) return false;
    exitCentrefold(); setPeel(null); hideHint();
    pauseHiddenMedia(-1);
    const v = variant();
    transition = { v, t0: performance.now() };
    document.body.classList.add("is-transitioning");
    if (v === "a") {
      // The whole magazine turns over on its spine, as one bound block. Every leaf follows the same
      // slow, heavy spring, 2 ms apart, so the block stays together and only its free edges trail
      // by a hair. stackShapes keeps the sheets in order a hair apart, so the block has its real
      // thickness. The covers are stiffer than the inner pages (COVER_STIFF), so the pages lag and
      // separate slightly at the free edge while the cover leads. The cast shadow and the table
      // shadow follow the geometry. The spine never moves, so the magazine lands exactly where B
      // leaves it.
      turnBoost = reduceMotion ? 1 : 0.5;
      blockStiff = Math.min(1, COVER_STIFF * 1.12);
      goTo(0, reduceMotion ? 0 : 2);
      const wait = () => {
        if (!transition) return;
        // Contact: once the block is all but down, it settles firmly (a heavy spring's long tail
        // would otherwise creep for seconds below what the eye can see).
        if (turnBoost < 1.5 && leaves.every((l) => l.t < 0.05)) turnBoost = 1.6;
        if (turnedCount() === 0 && leaves.every((l) => isResting(l) && l.t <= REST)) { turnBoost = 1; blockStiff = 0; handOff(); return; }
        setTimeout(wait, 60);
      };
      setTimeout(wait, 300);
    } else {
      turnBoost = reduceMotion ? 1 : 1.9;
      goTo(0, reduceMotion ? 0 : 55);
      const wait = () => {
        if (!transition) return;
        if (turnedCount() === 0 && leaves.every((l) => isResting(l) && l.t <= REST)) { turnBoost = 1; blockStiff = 0; handOff(); return; }
        setTimeout(wait, 60);
      };
      setTimeout(wait, 200);
    }
    return true;
  }
  // Put the paper down from anywhere: at the back cover this is the chosen A/B transition; from
  // any other page the leaves flip back fast (as B does) to the front cover, then the desk takes
  // over from that same closed cover.
  function toDesk() {
    if (transition || document.body.classList.contains("desk-mode")) return false;
    if (turnedCount() === n && leaves.every(isResting)) return startTransition();
    exitCentrefold(); setPeel(null); hideHint();
    pauseHiddenMedia(-1);
    transition = { v: "b", t0: performance.now() };
    document.body.classList.add("is-transitioning");
    if (turnedCount() === 0 && leaves.every(isResting)) { handOff(); return true; }
    turnBoost = reduceMotion ? 1 : 1.9;
    goTo(0, reduceMotion ? 0 : 55);
    const wait = () => {
      if (!transition) return;
      if (turnedCount() === 0 && leaves.every((l) => isResting(l) && l.t <= REST)) { turnBoost = 1; blockStiff = 0; handOff(); return; }
      setTimeout(wait, 60);
    };
    setTimeout(wait, 200);
    return true;
  }
  // The cover has settled (its animation resumes now); give the desk its starting frame.
  function handOff() {
    const settleMs = reduceMotion ? 0 : 180;
    setTimeout(() => {
      if (!transition) return;
      window.dispatchEvent(new CustomEvent("magazine:handoff", { detail: { rect: coverRect(), variant: transition.v } }));
      transition = null;
      document.body.classList.remove("is-transitioning");
    }, settleMs);
  }
  // Where the closed front cover sits in the viewport (CSS px), for the desk camera to match.
  function coverRect() {
    const r = stage.getBoundingClientRect();
    return { x: r.left + r.width / 2 - pageW / 2, y: r.top + r.height / 2 - pageH / 2, w: pageW, h: pageH };
  }
  // Instantly lay the magazine closed at its back cover (the dev selector's replay).
  function resetToLast() {
    transition = null; bookRot = 0; turnBoost = 1; blockStiff = 0;
    staggerTimers.forEach(clearTimeout); staggerTimers = [];
    document.body.classList.remove("is-transitioning");
    leaves.forEach((l) => { l.t = l.target = 1; l.vel = 0; l.lead = -1; l.bias = 0; });
    changed(); render();
  }

  // The spread being shown (or turned to) is the back of sheet c-1 and the front of sheet c.
  const spreadFaces = (c) => [2 * c - 1, 2 * c].filter((p) => p >= 0 && p < PAGES.length);
  function pauseHiddenMedia(c) {
    const visible = spreadFaces(c);
    let refocus = false;
    faces.forEach((f, p) => {
      if (visible.includes(p)) return;
      for (const L of f.lives) {
        if (L.player) {
          if (!L.player.paused) L.player.pause();
          if (L.player.playbackRate !== 1) L.player.playbackRate = 1;
          if (L.el === document.activeElement) refocus = true;
        }
        if (L.embed) L.embed.unmount(); // stops anything playing in it
      }
    });
    exitCentrefold();
    // If a turned-away video had keyboard focus, hand focus back to the book.
    if (refocus) book.focus({ preventScroll: true });
  }

  /* ---------- Rendering ---------- */
  function projMatrix() {
    const f = (2 * camD) / stageH, a = stageW / stageH;
    const near = camD * 0.2, far = camD * 5;
    const A = (far + near) / (near - far), B = (2 * far * near) / (near - far);
    // Camera at (0,0,camD) looking down -z; world y is down. z = 0 maps 1:1 onto CSS pixels.
    return new Float32Array([f / a, 0, 0, 0, 0, -f, 0, 0, 0, 0, A, -1, 0, 0, -A * camD + B, camD]);
  }

  function computeTops() {
    iTopR = n; iTopL = -1;
    for (const l of leaves) {
      if (!isResting(l)) continue;
      if (l.t <= REST && l.i < iTopR) iTopR = l.i;
      if (l.t >= 1 - REST && l.i > iTopL) iTopL = l.i;
    }
  }

  // Horizontal extent (world x) of paper lying on the table, gathered while drawing.
  let exMin = Infinity, exMax = -Infinity;
  function trackExtent(N, maxZ) {
    for (let k = 0; k < N; k++) {
      if (POS[3 * k + 2] > maxZ) continue;
      const x = POS[3 * k];
      if (x < exMin) exMin = x;
      if (x > exMax) exMax = x;
    }
  }

  let render = function render() {
    computeTops();
    const tFirst = leaves[0].t, tLast = leaves[n - 1].t;
    // Closed: shift left so the cover is centred. End: shift right so the back cover is centred.
    bookOffset = (-pageW / 2) * (1 - tFirst) + (pageW / 2) * tLast;
    book.style.transform = `translateX(${bookOffset.toFixed(2)}px)`;
    // The spread only curves into the spine once the magazine is open.
    alpha = REST_ANGLE * smooth(0, 0.5, Math.min(tFirst, 1 - tLast));
    restMetrics();

    if (!useGL) { renderFlat(); return false; }

    const turning = leaves.filter((l) => !isResting(l));
    const settled = turning.length === 0;

    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const P = projMatrix();
    let needFrames = false;
    exMin = Infinity; exMax = -Infinity;

    gl.useProgram(sheetProg.prog);
    gl.uniformMatrix4fv(sheetProg.uProj, false, P);
    gl.uniform3fv(sheetProg.uLight, LIGHT);
    gl.uniform3f(sheetProg.uCam, 0, 0, camD);
    gl.uniform3fv(sheetProg.uPaper, PAPER);
    gl.uniform1f(sheetProg.uPageW, pageW);
    gl.uniform1i(sheetProg.uTexF, 0);
    gl.uniform1i(sheetProg.uTexB, 1);

    // Resting top sheets, then the stacks beneath them (only their page edges show).
    const liveFace = (p) => settled && !bookRot && faces[p].lives.length > 0 &&
      ((p % 2 === 0 && (p >> 1) === iTopR) || (p % 2 === 1 && (p >> 1) === iTopL));
    coverInReader = settled && !bookRot && iTopR === 0;
    if (iTopR < n) needFrames = drawLeaf(leaves[iTopR], restPose("right", 0), liveFace, true) || needFrames;
    if (iTopL >= 0) needFrames = drawLeaf(leaves[iTopL], restPose("left", 0), liveFace, true) || needFrames;
    // The stacks under the top sheets: their visible page edges grow with the sheets they hold.
    const edgeR = EDGE + EDGE_PER * Math.max(0, n - 1 - iTopR), edgeL = EDGE + EDGE_PER * Math.max(0, iTopL);
    if (iTopR < n - 1) drawSheet(meshFor(pageW + edgeR), restPose("right", (iTopR - n) * STACK_GAP - STACK_GAP), null, true, true);
    if (iTopL > 0) drawSheet(meshFor(pageW + edgeL), restPose("left", (-1 - iTopL) * STACK_GAP - STACK_GAP), null, true, true);

    // Turning sheets, each followed by the soft shadow it casts onto the paper below. Their
    // shapes are first kept in stacking order so no sheet can pass through another.
    const poses = stackShapes(turning);
    for (let k = 0; k < turning.length; k++) {
      const l = turning[k], pose = poses[k];
      needFrames = drawLeaf(l, pose, liveFace, false) || needFrames;
      if (exMax > exMin) drawCastShadow(meshFor(pageW), exMin, exMax);
      gl.useProgram(sheetProg.prog);
    }

    // Table shadow under the paper actually lying there (book coordinates).
    if (exMax > exMin) {
      tableShadow.style.display = "";
      tableShadow.style.left = (exMin - bookOffset + pageW).toFixed(1) + "px";
      tableShadow.style.width = (exMax - exMin).toFixed(1) + "px";
    } else {
      tableShadow.style.display = "none";
    }

    updateMedia(liveFace);
    return needFrames;
  }

  // Sheets are bound at the spine, so they keep their order: on the right the lower-numbered
  // sheet lies on top, on the left the higher-numbered one does. In angle terms each turning
  // sheet must, strip by strip, be tilted at least as far as the sheet after it and no further
  // than the sheet before it, with the resting pages as the outer limits. Shapes are adjusted to
  // that (a sheet pushed by its neighbour simply follows its shape, a hair apart).
  const SHEET_SEP = 0.004; // radians between neighbouring moving sheets (about 1–2 px at the edge)
  function stackShapes(turning) {
    const sorted = turning.slice().sort((a, b) => a.i - b.i);
    const poses = new Map();
    for (const l of sorted) {
      const pose = poseFor(l.i, l.t, l.lead, l.bias, l.corner);
      pose.prof = profileFor(pose, pageW, new Float64Array(M + 1));
      poses.set(l, pose);
    }
    if (sorted.length) {
      const rightRest = profileFor(restPose("right", 0), pageW, new Float64Array(M + 1));
      const leftRest = profileFor(restPose("left", 0), pageW, new Float64Array(M + 1));
      // From the right stack upward: each sheet at least as tilted as the one beneath it.
      let below = rightRest, sep = 0;
      for (let k = sorted.length - 1; k >= 0; k--) {
        const p = poses.get(sorted[k]).prof;
        for (let j = 0; j <= M; j++) if (p[j] < below[j] + sep) p[j] = below[j] + sep;
        below = p; sep = SHEET_SEP;
      }
      // From the left stack: each sheet no more tilted than the one before it.
      let above = leftRest; sep = 0;
      for (let k = 0; k < sorted.length; k++) {
        const p = poses.get(sorted[k]).prof;
        for (let j = 0; j <= M; j++) if (p[j] > above[j] - sep) p[j] = above[j] - sep;
        above = p; sep = SHEET_SEP;
      }
    }
    return turning.map((l) => poses.get(l));
  }

  // Keep sheets in turn order: sheet i is always at least as far turned as sheet i+1. A sheet
  // can't overtake the one ahead of it; it is held back, or pushes the other along.
  function enforceOrder() {
    for (let i = 0; i < n - 1; i++) {
      const a = leaves[i], b = leaves[i + 1];
      if (b.t > a.t && !b.dragging && (a.dragging || a.target === 1)) { b.t = a.t; b.vel = Math.min(b.vel, a.vel); }
    }
    for (let i = n - 2; i >= 0; i--) {
      const a = leaves[i], b = leaves[i + 1];
      if (b.t > a.t && !a.dragging) { a.t = b.t; a.vel = Math.max(a.vel, b.vel); }
    }
  }

  // Draw one sheet. Returns true if it shows a playing video that needs fresh frames.
  function drawLeaf(l, pose, liveFace, resting) {
    const pf = 2 * l.i, pb = pf + 1;
    let need = false;
    for (const p of [pf, pb]) {
      const f = faces[p];
      // While live videos are shown over the page, the texture doesn't need their frames.
      const vids = f.lives.filter((L) => L.kind === "video" && L.el.readyState >= 2);
      const coverStale = coverLive && coverLive.face === p && MagCover.canvas && f.comped !== MagCover.frame;
      if ((vids.length || coverStale) && f.raster && !liveFace(p)) {
        compositeVideo(p);
        if (vids.some((L) => !L.el.paused)) need = true;
      }
    }
    drawSheet(meshFor(pageW), pose, { pf, pb }, false, resting);
    return need;
  }

  function bindAttrib(loc, buffer, data, size) {
    if (loc === undefined || loc < 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
  }

  function drawSheet(mesh, pose, pagesInfo, isStack, resting) {
    fillSheet(mesh, pose);
    const N = mesh.N;
    // Paper lying on the table counts toward the table shadow; a lifted sheet only where it is low.
    trackExtent(N, resting ? Infinity : 12);
    bindAttrib(sheetProg.aPos, buf.pos, POS.subarray(0, N * 3), 3);
    bindAttrib(sheetProg.aNrm, buf.nrm, NRM.subarray(0, N * 3), 3);
    bindAttrib(sheetProg.aUV, buf.uv, mesh.uv, 2);
    bindAttrib(sheetProg.aAO, buf.ao, AO.subarray(0, N), 1);
    gl.uniform1f(sheetProg.uMode, isStack ? 1 : 0);
    const texOf = (p) => (faces[p] && faces[p].ready ? faces[p].tex : null);
    const tf = pagesInfo ? texOf(pagesInfo.pf) : null, tb = pagesInfo ? texOf(pagesInfo.pb) : null;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tf || whiteTex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tb || whiteTex);
    gl.uniform1f(sheetProg.uHasF, tf ? 1 : 0);
    gl.uniform1f(sheetProg.uHasB, tb ? 1 : 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buf.idx);
    gl.drawElements(gl.TRIANGLES, idxCount, gl.UNSIGNED_SHORT, 0);
    for (const k of ["aPos", "aNrm", "aUV", "aAO"]) if (sheetProg[k] >= 0) gl.disableVertexAttribArray(sheetProg[k]);
  }

  // Soft shadow of the sheet just drawn (still in POS), projected along the light onto the stacks
  // and kept to the paper actually lying there. Several slightly offset copies, spread more the
  // higher the paper is, make the edge soft.
  function drawCastShadow(mesh, xMin, xMax) {
    const N = mesh.N, planeZ = 0.4, PASSES = 5;
    gl.useProgram(shadowProg.prog);
    gl.uniformMatrix4fv(shadowProg.uProj, false, projMatrix());
    gl.uniform4f(shadowProg.uClip, xMin, -pageH / 2, xMax, pageH / 2);
    gl.uniform1f(shadowProg.uScale, 1 / PASSES);
    gl.depthMask(false);
    for (let pass = 0; pass < PASSES; pass++) {
      const ang = (pass / PASSES) * 2 * PI, jx = Math.cos(ang), jy = Math.sin(ang);
      for (let k = 0; k < N; k++) {
        const px = POS[3 * k], py = POS[3 * k + 1], h = Math.max(0, POS[3 * k + 2] - planeZ);
        const s = h / LIGHT[2], spread = 0.06 * h;
        SPOS[3 * k] = px - LIGHT[0] * s + jx * spread;
        SPOS[3 * k + 1] = py - LIGHT[1] * s + jy * spread;
        SPOS[3 * k + 2] = planeZ;
        // No shadow where the paper still lies on the stack; fainter as it rises far off it.
        SA[k] = 0.34 * smooth(1, 24, h) * (1 - smooth(pageW * 0.5, pageW * 1.6, h));
      }
      bindAttrib(shadowProg.aPos, buf.spos, SPOS.subarray(0, N * 3), 3);
      bindAttrib(shadowProg.aA, buf.sa, SA.subarray(0, N), 1);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buf.idx);
      gl.drawElements(gl.TRIANGLES, idxCount, gl.UNSIGNED_SHORT, 0);
    }
    for (const k of ["aPos", "aA"]) if (shadowProg[k] >= 0) gl.disableVertexAttribArray(shadowProg[k]);
    gl.depthMask(true);
  }

  // Place each live video over its page while that page rests on top of a stack. The page-sized
  // media box is given the perspective transform that sends the video's four corners exactly to
  // where they sit on the curved page.
  function updateMedia(liveFace) {
    faces.forEach((f, p) => {
      if (!f.lives.length) return;
      const live = liveFace(p), front = p % 2 === 0;
      let pose = null;
      if (live) { pose = restPose(front ? "right" : "left", 0); buildFrames(pose, pageW); }
      for (const L of f.lives) {
        if (!L.rect) continue;
        if (live) {
          const r = L.rect;
          L.quad = [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]].map(([x, y]) =>
            project(sheetPoint(front ? x : pageW - x, y, pageW, pose)));
          L.box.style.transform = rectToQuad(r, L.quad);
          L.wash.style.background = washFor(r, front, pose);
          if (L.embed) L.embed.mount();
        }
        if (L.shown !== live) {
          L.shown = live; L.box.style.visibility = live ? "visible" : "hidden";
          // Shorts play by themselves (muted) while their page lies open, and stop when it turns.
          if (L.short) { if (live) L.player.play(); else L.player.pause(); }
        }
      }
    });
  }
  // Light and shade across a live item, from the real surface of the page under it (same lighting
  // as the shader): it darkens into the spine and catches the glare, so the flat item reads as part
  // of the curved page. Black adds shade, white adds light.
  function washFor(r, front, pose) {
    const N = 9, shade = [], glow = [];
    const aoAmt = 0.3 * (alpha / REST_ANGLE), g = SPINE_ZONE * pageW;
    const lz = 0.5 + 0.5 * LIGHT[2];
    for (let k = 0; k < N; k++) {
      const x = r.x + (r.w * k) / (N - 1), y = r.y + r.h / 2;
      const u = clamp(front ? x : pageW - x, 0, pageW);
      const o = Math.min(M - 1, Math.floor(rulingOf(u, y, pageW, g, 0, false) * M)) * 12;
      let nx = FR[o + 2], ny = FR[o + 5], nz = FR[o + 8];
      const P = sheetPoint(u, y, pageW, pose);
      let vx = -P[0], vy = -P[1], vz = camD - P[2];
      const vl = Math.hypot(vx, vy, vz); vx /= vl; vy /= vl; vz /= vl;
      if (nx * vx + ny * vy + nz * vz < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const lum = (0.5 + 0.5 * Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2])) / lz;
      const hx = LIGHT[0] + vx, hy = LIGHT[1] + vy, hz = LIGHT[2] + vz, hl = Math.hypot(hx, hy, hz);
      const nh = Math.max(0, (nx * hx + ny * hy + nz * hz) / hl);
      const spec = 0.3 * Math.pow(nh, 70) + 0.05 * Math.pow(nh, 10);
      const v = lum * (1 - aoAmt * Math.pow(Math.max(0, 1 - u / pageW), 8));
      const at = ((100 * k) / (N - 1)).toFixed(1) + "%";
      shade.push(`rgba(0,0,0,${clamp(1 - v, 0, 0.7).toFixed(3)}) ${at}`);
      glow.push(`rgba(255,255,255,${clamp(v - 1 + spec, 0, 0.6).toFixed(3)}) ${at}`);
    }
    return `linear-gradient(to right, ${glow.join(", ")}), linear-gradient(to right, ${shade.join(", ")})`;
  }

  /* Centrefold: when a sideways video starts playing, the whole magazine turns 90° so the video
     is upright and large. Esc, ← / →, a click outside the video, the video ending or a page turn
     turns it back. */
  let centre = null;
  function enterCentrefold(L) {
    if (centre || !L.quad || !L.shown) return;
    const xs = L.quad.map((c) => c[0]), ys = L.quad.map((c) => c[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    // Upright videos are zoomed into; sideways ones also turn the magazine so they stand upright.
    const k = Math.min(6, L.rot ? Math.min((stageW * 0.95) / h, (stageH * 0.92) / w)
                                : Math.min((stageW * 0.9) / w, (stageH * 0.84) / h));
    centre = L;
    if (L.post) L.wrap.classList.add("is-open");
    stage.style.transformOrigin = `${cx}px ${cy}px`;
    stage.style.transform = `translate(${stageW / 2 - cx}px, ${stageH / 2 - cy}px) rotate(${-L.rot}deg) scale(${k})`;
    document.body.classList.add("centrefold");
    setPeel(null);
    updateHud();
  }
  function exitCentrefold() {
    if (!centre) return;
    const L = centre;
    centre = null;
    if (L.post) L.wrap.classList.remove("is-open");
    if (L.player && !L.short && !L.player.paused) L.player.pause();
    if (L.short) L.player.play(); // a Short goes back to playing muted in place
    updateHud();
    stage.style.transform = "";
    document.body.classList.remove("centrefold");
  }

  // CSS matrix3d mapping rectangle r (in the box's own px) onto quad q (stage px), corners in
  // order top-left, top-right, bottom-right, bottom-left.
  function rectToQuad(r, q) {
    const [x0, y0] = q[0], [x1, y1] = q[1], [x2, y2] = q[2], [x3, y3] = q[3];
    const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
    const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
    let a, b, c, d, e, f, g, h;
    if (Math.abs(dx3) < 1e-9 && Math.abs(dy3) < 1e-9) {
      a = x1 - x0; b = x2 - x1; c = x0; d = y1 - y0; e = y2 - y1; f = y0; g = 0; h = 0;
    } else {
      const det = dx1 * dy2 - dx2 * dy1;
      g = (dx3 * dy2 - dx2 * dy3) / det;
      h = (dx1 * dy3 - dx3 * dy1) / det;
      a = x1 - x0 + g * x1; b = x3 - x0 + h * x3; c = x0;
      d = y1 - y0 + g * y1; e = y3 - y0 + h * y3; f = y0;
    }
    // Unit square → quad, preceded by box px → unit square.
    const sx = 1 / r.w, sy = 1 / r.h, tx = -r.x / r.w, ty = -r.y / r.h;
    const H00 = a * sx, H01 = b * sy, H02 = a * tx + b * ty + c;
    const H10 = d * sx, H11 = e * sy, H12 = d * tx + e * ty + f;
    const H20 = g * sx, H21 = h * sy, H22 = g * tx + h * ty + 1;
    return `matrix3d(${H00},${H10},0,${H20},${H01},${H11},0,${H21},0,0,1,0,${H02},${H12},0,${H22})`;
  }

  // Without WebGL: show the current spread as flat live pages, switching instantly.
  function renderFlat() {
    const c = turnedCount();
    faces.forEach((f, p) => {
      const show = p === 2 * c - 1 || p === 2 * c;
      if (f.shown !== show) { f.shown = show; f.el.style.visibility = show ? "visible" : "hidden"; }
    });
    leaves.forEach((l) => { l.t = l.target; l.vel = 0; });
    tableShadow.style.display = "none";
  }

  /* ---------- Page textures ---------- */
  let cssText = null;
  function getCss() {
    if (cssText !== null) return cssText;
    // Fonts: a captured page can't load font files, so use the copy with the files inlined
    // (prepared by edition.js) in place of the stylesheet's own @font-face rules.
    const fontCss = window.MAG_FONT_CSS || "";
    let out = fontCss ? fontCss + "\n" : "";
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        for (const rule of Array.from(sheet.cssRules)) {
          if (fontCss && typeof CSSFontFaceRule !== "undefined" && rule instanceof CSSFontFaceRule) continue;
          out += rule.cssText + "\n";
        }
      } catch (_) { /* unreadable (e.g. opened from file://): pages are captured without styles */ }
    }
    // Page-level variables (and the Night Watch theme) apply to the captured page's root.
    cssText = out.replace(/:root/g, ".tex-root");
    return cssText;
  }
  function pageSvg(p, w, h, scale) {
    const wrap = document.createElement("div");
    wrap.className = `page-box tex-root ${p % 2 ? "back" : "front"}${PAGES[p].cover ? " is-cover" : ""}`;
    wrap.setAttribute("style", `width:${w}px;height:${h}px;--page-w:${w}px;--page-h:${h}px;`);
    wrap.setAttribute("lang", "en"); // same hyphenation as the page itself
    const theme = document.documentElement.getAttribute("data-theme");
    if (theme) wrap.setAttribute("data-theme", theme);
    const st = document.createElement("style");
    st.textContent = getCss();
    wrap.appendChild(st);
    const tmp = document.createElement("div");
    tmp.innerHTML = PAGES[p].html;
    // The animated cover is painted in from its live canvas (compositeVideo), not captured here.
    tmp.querySelectorAll("[data-ridgeline]").forEach((r) => r.replaceChildren());
    // A captured image can't hold a live video; leave a dark frame that video frames are painted into.
    tmp.querySelectorAll("[data-youtube]").forEach((y) => {
      const url = ytThumbs.get(y.getAttribute("data-youtube"));
      if (url) { y.style.backgroundImage = `url("${url}")`; y.classList.add("has-thumb"); }
    });
    tmp.querySelectorAll("video").forEach((v) => {
      const ph = document.createElement("div");
      ph.className = "vph";
      const poster = v.getAttribute("data-poster");
      if (poster && poster.startsWith("data:image/")) ph.style.backgroundImage = `url("${poster}")`;
      v.replaceWith(ph);
    });
    while (tmp.firstChild) wrap.appendChild(tmp.firstChild);
    const xml = new XMLSerializer().serializeToString(wrap);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(w * scale)}" height="${Math.round(h * scale)}" viewBox="0 0 ${w} ${h}">` +
      `<foreignObject x="0" y="0" width="${w}" height="${h}">${xml}</foreignObject></svg>`;
  }
  function upload(p, source) {
    const f = faces[p];
    if (!f.tex) f.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, f.tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  function rasterFace(p, w, h, scale) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        try {
          const cv = document.createElement("canvas");
          cv.width = Math.round(w * scale); cv.height = Math.round(h * scale);
          const ctx = cv.getContext("2d");
          ctx.fillStyle = paperCss;
          ctx.fillRect(0, 0, cv.width, cv.height);
          ctx.drawImage(img, 0, 0, cv.width, cv.height);
          if (!useGL) { resolve(); return; }
          upload(p, cv);
          faces[p].raster = faces[p].lives.some((L) => L.kind === "video" || L.kind === "cover") ? cv : null; // kept only where live frames get painted in
          faces[p].comped = -1;
          faces[p].ready = true;
          resolve();
        } catch (err) { reject(err); }
      };
      img.onerror = () => reject(new Error("page image failed to load"));
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(pageSvg(p, w, h, scale));
    });
  }
  let rasterGen = 0, rasterTimer = 0;
  function scheduleRaster() {
    if (!useGL) return;
    clearTimeout(rasterTimer);
    rasterTimer = setTimeout(rasterAll, faces.some((f) => f.ready) ? 250 : 0);
  }
  async function rasterAll() {
    const gen = ++rasterGen;
    const w = pageW, h = pageH, scale = Math.min(2, window.devicePixelRatio || 1);
    // Current spread and its neighbours first.
    const c = turnedCount();
    const order = faces.map((_, p) => p).sort((a, b) => Math.abs(a - 2 * c + 0.5) - Math.abs(b - 2 * c + 0.5));
    for (const p of order) {
      if (gen !== rasterGen || !useGL) return;
      try { await rasterFace(p, w, h, scale); }
      catch (err) {
        // The browser refused captured HTML as a texture: fall back to flat live pages.
        enterFlatMode("Could not capture page content as a texture; showing flat pages instead. " + (err && err.message ? err.message : ""));
        return;
      }
      kick();
    }
  }
  // Paint the current video frame into the page texture (used while the live video isn't shown).
  function compositeVideo(p) {
    const f = faces[p];
    if (!f.comp) f.comp = document.createElement("canvas");
    if (f.comp.width !== f.raster.width || f.comp.height !== f.raster.height) {
      f.comp.width = f.raster.width; f.comp.height = f.raster.height;
    }
    const ctx = f.comp.getContext("2d");
    ctx.drawImage(f.raster, 0, 0);
    const k = f.comp.width / pageW;
    for (const L of f.lives) {
      if (L.kind === "cover") {
        // The cover's still: the live canvas exactly where its button sits on the page.
        if (L.rect && MagCover.canvas) { ctx.drawImage(MagCover.canvas, L.wrapRect.x * k, L.wrapRect.y * k, L.wrapRect.w * k, L.wrapRect.h * k); f.comped = MagCover.frame; }
        continue;
      }
      if (L.kind !== "video" || !L.rect || L.el.readyState < 2) continue;
      const r = L.rect;
      try {
        if (L.rot) {
          ctx.save();
          ctx.translate((r.x + r.w / 2) * k, (r.y + r.h / 2) * k);
          ctx.rotate((L.rot * PI) / 180);
          ctx.drawImage(L.el, (-r.h * k) / 2, (-r.w * k) / 2, r.h * k, r.w * k);
          ctx.restore();
        } else {
          ctx.drawImage(L.el, r.x * k, r.y * k, r.w * k, r.h * k);
        }
      } catch (_) { /* no frame yet */ }
    }
    upload(p, f.comp);
  }

  /* ---------- Animation loop ---------- */
  let rafId = 0, lastT = 0;
  function kick() {
    if (!rafId) { lastT = performance.now(); rafId = requestAnimationFrame(tick); }
  }
  function tick(now) {
    const dt = Math.min(0.032, Math.max(0, (now - lastT) / 1000)) / SLOWMO;
    lastT = now;
    let active = false;
    for (const l of leaves) {
      if (l.dragging) { active = true; continue; }
      const goal = goalOf(l);
      const acc = STIFFNESS * turnBoost * turnBoost * (goal - l.t) - DAMPING * turnBoost * l.vel;
      l.vel += acc * dt;
      l.t += l.vel * dt;
      if (l.t < 0) { l.t = 0; l.vel = 0; }
      if (l.t > 1) { l.t = 1; l.vel = 0; }
      // The curl's lead direction follows the direction of travel, easing through reversals.
      const want = Math.abs(goal - l.t) > 1e-3 ? Math.sign(goal - l.t) : l.lead;
      l.lead += (want - l.lead) * (1 - Math.exp(-LEAD_RATE * dt));
      l.bias *= Math.exp(-4 * dt);
      if (Math.abs(goal - l.t) > 0.0004 || Math.abs(l.vel) > 0.0004) active = true;
      else { l.t = goal; l.vel = 0; if (goal === 0 || goal === 1) l.bias = 0; }
    }
    enforceOrder();
    const needFrames = render();
    rafId = active || needFrames ? requestAnimationFrame(tick) : 0;
  }

  /* ---------- Pointer: drag, click, hover peel ---------- */
  let drag = null;
  let peelLeaf = null;

  // Screen x of the held corner if the sheet were at progress t (makes the corner follow the pointer).
  function cornerScreenX(l, t) {
    const pose = poseFor(l.i, t, l.lead, l.bias, l.corner);
    buildFrames(pose, pageW);
    const o = (M - 1) * 12, u = pageW, v = l.corner === "t" ? 0 : pageH;
    const x = FR[o] * u + FR[o + 1] * v + FR[o + 9];
    const z = FR[o + 6] * u + FR[o + 7] * v + FR[o + 11];
    return stageLeft + stageW / 2 + (x * camD) / (camD - z);
  }
  function solveT(l, targetX) {
    if (targetX >= cornerScreenX(l, 0)) return 0;
    if (targetX <= cornerScreenX(l, 1)) return 1;
    let lo = 0, hi = 1;
    for (let k = 0; k < 24; k++) {
      const mid = (lo + hi) / 2;
      if (cornerScreenX(l, mid) > targetX) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }

  // Which sheet would a pointer at (x, y) pick up, by which corner, and from which side?
  function grabCandidate(x, y) {
    const r = book.getBoundingClientRect();
    const sx = r.left + r.width / 2;
    if (y < r.top || y > r.bottom) return null;
    const corner = y < r.top + r.height / 2 ? "t" : "b";
    if (x >= sx && x <= sx + pageW) {
      const i = firstUnturned();
      if (i >= 0) return { i, dir: 1, frac: (x - sx) / pageW, corner };
    } else if (x < sx && x >= sx - pageW) {
      const i = lastTurned();
      if (i >= 0) return { i, dir: -1, frac: (sx - x) / pageW, corner };
    }
    return null;
  }

  function setPeel(leaf, corner) {
    if (peelLeaf === leaf) return;
    if (peelLeaf) peelLeaf.peel = 0;
    peelLeaf = leaf;
    if (leaf) {
      if (isResting(leaf)) { leaf.corner = corner || "b"; leaf.lead = leaf.target === 0 ? 1 : -1; }
      leaf.peel = PEEL_T;
    }
    kick();
  }

  // Elements that own their pointer input (video controls, links, form fields) never start a turn.
  // Mark any other region with data-no-flip to opt it out as well.
  const INTERACTIVE = "[data-no-flip], .live-post, video, audio, a[href], input, select, textarea";
  const isInteractive = (el) => !!(el && el.closest && el.closest(INTERACTIVE));

  stage.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    if (isInteractive(e.target)) return;
    if (centre) { exitCentrefold(); return; } // a click outside the video turns the magazine back
    const c = grabCandidate(e.clientX, e.clientY);
    if (!c) return;
    if (!useGL) { c.dir === 1 ? next() : prev(); return; }
    const l = leaves[c.i];
    setPeel(null);
    if (isResting(l)) l.corner = c.corner;
    l.lead = c.dir;
    try { stage.setPointerCapture(e.pointerId); } catch (_) { /* pointer already gone */ }
    document.body.classList.add("dragging");
    drag = {
      id: e.pointerId, leaf: l, dir: c.dir,
      startX: e.clientX, startY: e.clientY, startT: performance.now(),
      startCX: cornerScreenX(l, l.t), bias0: l.bias, moved: false,
      samples: [{ t: performance.now(), v: l.t }],
    };
    l.dragging = true;
    l.vel = 0;
    hideHint();
    kick();
  });

  stage.addEventListener("pointermove", (e) => {
    if (!drag) {
      if (centre) return;
      // Hover: lift the corner of the page under the pointer if near its outer edge.
      if (e.pointerType !== "mouse" || !useGL) return;
      if (isInteractive(e.target)) { setPeel(null); return; }
      const c = grabCandidate(e.clientX, e.clientY);
      const settled = leaves.every((l) => l === peelLeaf || isResting(l));
      setPeel(c && c.frac > 1 - PEEL_ZONE && settled ? leaves[c.i] : null, c && c.corner);
      return;
    }
    if (e.pointerId !== drag.id) return;
    const l = drag.leaf;
    const dx = e.clientX - drag.startX, dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) drag.moved = true;
    // Lifting the held corner toward the middle of the page bends the sheet more.
    const up = (l.corner === "t" ? dy : -dy) / (0.5 * pageH);
    l.bias = clamp(drag.bias0 + up, -0.6, 1);
    // The held corner follows the pointer across the page.
    l.t = clamp(solveT(l, drag.startCX + dx), 2 * REST, 1 - 2 * REST);
    const now = performance.now();
    drag.samples.push({ t: now, v: l.t });
    while (drag.samples.length > 2 && now - drag.samples[0].t > 100) drag.samples.shift();
    kick();
  });

  function endDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const l = drag.leaf;
    l.dragging = false;
    document.body.classList.remove("dragging");
    const quickTap = !drag.moved && performance.now() - drag.startT < 400;
    if (quickTap) {
      l.target = drag.dir === 1 ? 1 : 0; // a click turns the page in the natural direction
    } else {
      const s = drag.samples, first = s[0], last = s[s.length - 1];
      const v = last.t > first.t ? ((last.v - first.v) / (last.t - first.t)) * 1000 : 0; // t per second
      l.vel = v;
      l.target = l.t + v * 0.18 > 0.5 ? 1 : 0; // a flick carries the sheet over
    }
    drag = null;
    changed();
  }
  stage.addEventListener("pointerup", endDrag);
  stage.addEventListener("pointercancel", endDrag);
  stage.addEventListener("pointerleave", () => { if (!drag) setPeel(null); });

  /* ---------- Buttons & keys ---------- */
  btn.next.addEventListener("click", () => { hideHint(); next(); });
  btn.prev.addEventListener("click", () => { hideHint(); prev(); });
  btn.first.addEventListener("click", () => goTo(0));
  btn.last.addEventListener("click", () => goTo(n));
  $("btnDesk").addEventListener("click", (e) => { e.currentTarget.blur(); toDesk(); });

  /* ---------- Video tour ----------
     ↓ goes to the next video in the magazine, ↑ to the previous one: the magazine turns to its page,
     brings the video up close (turning sideways for a sideways one) and plays it. Esc, ← / → or a
     click outside closes it. Clicking a video to play it also brings it up close. */
  const playSafely = (v) => { const pr = v.play(); if (pr && pr.catch) pr.catch(() => {}); };
  const spreadOf = (p) => Math.floor((p + 1) / 2);
  // Everything the tour visits, in page order: videos and post cards.
  const allVideos = () => faces.flatMap((f, p) => f.lives.filter((L) => L.player || L.post).map((L) => ({ L, p })));
  let tourIdx = -1, tourWait = 0;
  function tourStep(dir) {
    const vids = allVideos();
    if (!vids.length) { hudMessage("No videos or posts in this edition"); return; }
    let i;
    const cur = centre ? vids.findIndex((v) => v.L === centre) : -1;
    if (cur >= 0) i = cur + dir;
    else {
      // From where the reader is: the first video on or after this spread (or before, going back).
      const c = turnedCount();
      i = dir > 0 ? vids.findIndex((v) => spreadOf(v.p) >= c) : vids.map((v) => spreadOf(v.p) <= c).lastIndexOf(true);
      if (i < 0) i = dir > 0 ? 0 : vids.length - 1;
    }
    i = (i + vids.length) % vids.length;
    tourIdx = i;
    const { L, p } = vids[i];
    exitCentrefold();
    const c = spreadOf(p);
    if (c !== turnedCount()) goTo(c);
    // Wait for the page to settle (its live videos are placed once it lies still), then zoom in.
    cancelAnimationFrame(tourWait);
    const t0 = performance.now();
    const wait = () => {
      if (tourIdx !== i) return;
      if (L.shown && L.quad && turnedCount() === c) { enterCentrefold(L); if (L.player) playSafely(L.player); return; }
      if (performance.now() - t0 < 20000) tourWait = requestAnimationFrame(wait);
    };
    tourWait = requestAnimationFrame(wait);
  }

  // The status display in the bottom bar.
  let hudNote = "", hudNoteTimer = 0;
  function hudMessage(text) {
    hudNote = text;
    clearTimeout(hudNoteTimer);
    hudNoteTimer = setTimeout(() => { hudNote = ""; updateHud(); }, 3000);
    updateHud();
  }
  function updateHud() {
    if (!hud) return;
    let text = hudNote;
    if (centre) {
      const vids = allVideos(), k = vids.findIndex((v) => v.L === centre);
      text = `${centre.post ? "Post" : "Video"} ${k + 1} of ${vids.length} · ↓ next · ↑ back · Esc close`;
    }
    hud.textContent = text;
    hud.hidden = !text;
    hud.classList.remove("fast");
  }
  // The read-aloud voice was removed: forget any ElevenLabs key an earlier version saved here.
  try { localStorage.removeItem("elevenlabs-key"); localStorage.removeItem("elevenlabs-voice"); } catch (_) { /* ignore */ }

  /* Night Watch: the edition's dark theme. Pages are redrawn in the new colours. */
  const themeBtn = $("btnTheme");
  function applyTheme(night) {
    if (night) document.documentElement.setAttribute("data-theme", "night");
    else document.documentElement.removeAttribute("data-theme");
    localStorage.setItem("magazine-theme", night ? "night" : "day");
    if (themeBtn) { themeBtn.textContent = night ? "Day" : "Night"; themeBtn.setAttribute("aria-pressed", String(night)); }
    readPaper();
    scheduleRaster();
    kick();
  }
  if (themeBtn) {
    themeBtn.addEventListener("click", () => applyTheme(document.documentElement.getAttribute("data-theme") !== "night"));
    if (localStorage.getItem("magazine-theme") === "night" || document.documentElement.getAttribute("data-theme") === "night") applyTheme(true);
  }

  window.addEventListener("keydown", (e) => {
    const t = e.target;
    if (t && t.closest && t.closest("input, textarea, select, [contenteditable='true']")) return;
    const onVideo = !!(t && t.closest && t.closest("video"));
    const onButton = !!(t && t.closest && t.closest("button"));
    if (transition || document.body.classList.contains("desk-mode")) return; // the desk has the keyboard
    if (centre && (e.key === "Escape" || e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "PageUp" || e.key === "PageDown")) {
      e.preventDefault(); exitCentrefold(); return; // close the video first
    }
    switch (e.key) {
      case "ArrowRight": case "PageDown": e.preventDefault(); hideHint(); next(); break;
      case "ArrowLeft": case "PageUp": e.preventDefault(); hideHint(); prev(); break;
      case "ArrowDown": e.preventDefault(); if (!e.repeat) { hideHint(); tourStep(1); } break;
      case "ArrowUp": e.preventDefault(); if (!e.repeat) { hideHint(); tourStep(-1); } break;
      case " ":
        if (onVideo || onButton) return; // a focused video or button handles Space itself
        e.preventDefault();
        if (centre && centre.player) { if (centre.player.paused) playSafely(centre.player); else centre.player.pause(); }
        else if (centre) exitCentrefold();
        else { hideHint(); next(); }
        break;
      case "Home": e.preventDefault(); goTo(0); break;
      case "Escape": e.preventDefault(); toDesk(); break;
      case "End": e.preventDefault(); goTo(n); break;
      default: break;
    }
  });

  // Clicking the YouTube player gives it the keyboard, which would stop the arrow keys working
  // here. Hand the keyboard back to the magazine (YouTube's on-screen controls still work by mouse).
  window.addEventListener("blur", () => {
    setTimeout(() => {
      const el = document.activeElement;
      if (el && el.classList && el.classList.contains("yt-frame")) book.focus({ preventScroll: true });
    }, 0);
  });

  function hideHint() { hint.classList.add("hidden"); }

  // For stream.js: reopen the paper when the reader comes back from the screen.
  window.MagBook = {
    goTo, coverRect, resetToLast, startTransition, toDesk, variants: VARIANTS,
    get variant() { return variant(); },
    get spread() { return turnedCount(); }, get last() { return n; },
    get busy() { return !!transition; },
    // What the reader's camera sees, so the desk scene beneath can match it exactly: the book's
    // offset (the reader pans the book, the desk pans its camera instead), page size in CSS px,
    // the camera distance and where the stage sits in the viewport.
    view() {
      const r = stage.getBoundingClientRect();
      return { bookOffset, pageW, pageH, camD, x: r.left, y: r.top, w: r.width, h: r.height };
    },
    // Back from the desk: closed at the front cover, ready to open.
    reopenAtCover() {
      transition = null; bookRot = 0; turnBoost = 1; blockStiff = 0;
      leaves.forEach((l) => { l.t = l.target = 0; l.vel = 0; l.lead = 1; l.bias = 0; });
      changed(); layout();
    },
  };

  /* ---------- The cover's animation: one source, driven by what is actually seen ----------
     The Ridgeline module paints one canvas. It plays while the settled cover is visible — in the
     reader or on the desk — and holds a still otherwise (turning, facing away, hidden tab). The
     reader's own pause and reduced-motion choice always win; this only gates on visibility. */
  const MagCover = window.MagCover = {
    canvas: null, frame: 0, desk: false, dispose: null,
    setDeskVisible(on) { this.desk = !!on; syncCover(); },
  };
  function syncCover() {
    if (!MagCover.dispose) return;
    const inDesk = document.body.classList.contains("desk-mode");
    const seen = !document.hidden && ((!inDesk && coverInReader && !transition) || (inDesk && MagCover.desk));
    MagCover.dispose.setActive(seen);
    if (MagCover.dispose.setMaxFps) MagCover.dispose.setMaxFps(inDesk ? 12 : 0);   // small on the desk: fewer paints
  }
  if (coverLive) {
    const L = coverLive;
    L.face = faces.findIndex((f) => f.lives.includes(L));
    import("./media/cover/ridgeline.js?v=2").then((mod) => {
      MagCover.dispose = mod.mountRidgeline(L.el, {
        onFrame: (cv) => { MagCover.canvas = cv; MagCover.frame++; },
      });
      syncCover();
    }).catch((err) => console.error("Ridgeline cover failed to load.", err));
    document.addEventListener("visibilitychange", syncCover);
    new MutationObserver(syncCover).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  }
  // After every render: the cover's activity, and the desk under the paper follows the reader's view.
  {
    const renderInner = render;
    render = function () {
      const r = renderInner();
      syncCover();
      if (window.MagDesk && window.MagDesk.syncReader) window.MagDesk.syncReader();
      return r;
    };
  }
  // Without the cover's own button stealing keys: Space/Enter on the focused cover toggle it (the
  // module's click handler), and must not also turn the page.
  if (coverLive) coverLive.el.addEventListener("keydown", (e) => { if (e.key === " " || e.key === "Enter") e.stopPropagation(); });

  /* ---------- Dev only: compare the two transitions (?dev) ---------- */
  if (new URLSearchParams(location.search).has("dev")) {
    const bar = document.createElement("div");
    bar.className = "dev-ab";
    bar.innerHTML = `<span>Dev · transition</span>` +
      Object.entries(VARIANTS).map(([k, v]) => `<button type="button" data-v="${k}">${v}</button>`).join("") +
      `<button type="button" data-act="last">Last page</button><button type="button" data-act="replay">Replay ▶</button>`;
    document.body.appendChild(bar);
    const mark = () => bar.querySelectorAll("[data-v]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === variant())));
    mark();
    bar.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.v) {
        localStorage.setItem("mag-transition", b.dataset.v);
        const u = new URL(location.href); u.searchParams.delete("transition"); history.replaceState(null, "", u);
        mark();
      } else if (b.dataset.act === "last" || b.dataset.act === "replay") {
        window.dispatchEvent(new CustomEvent("magazine:reset")); // the desk lets go first
        resetToLast();
        if (b.dataset.act === "replay") setTimeout(startTransition, 700);
      }
      b.blur();
    });
  }

  /* ---------- Start ---------- */
  // Restore position from the URL hash (e.g. index.html#3) so reloads keep your place.
  const start = Math.max(0, Math.min(n, parseInt(location.hash.slice(1), 10) || 0));
  leaves.forEach((l, i) => { if (i < start) { l.t = l.target = 1; l.lead = -1; } });
  layout();
  if (!useGL) enterFlatMode("WebGL is unavailable; showing flat pages.");
  changed();
})();
