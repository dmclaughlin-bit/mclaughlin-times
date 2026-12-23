// The McLaughlin Times · desk shaders (WebGL2 GLSL ES 3.00 sources), used by desk.js.
// Owned by the rendering workstream: materials, lighting, floor, background. desk.js compiles these
// and sets the uniforms; keep uniform names in step with desk.js (see docs/reader-desk-contract.md).
//
// Every uniform added here is SAFE AT ZERO (WebGL zero-initialises uniforms a program never sets):
//   uLampPos  vec3   world position of the Edison filament centre            (model + floor)
//   uLampColor vec3  linear RGB intensity at 1 scene unit, e.g. [2.4, 1.3, 0.5] (model + floor)
//   uLampOn   float  0 … 1, the rotary switch eased (0 = no lamp light at all)  (model + floor)
//   uCrt      vec3   screen glass (mode 5): x beam line extent 0…1, y raster opening 0…1,
//                    z = 1 when desk.js drives x/y; z = 0 → derived from uPower (old behaviour:
//                    power-on expands a line then opens; power-off collapses to a line, then a point)
//
// Material modes (setSurface's `mode`):
//   0 lit colour (any opaque)       1 CRT picture (legacy)       2 printed texture (uRect, uPad, uLit)
//   3 page-block edges (warm paper) 4 acrylic (uAlpha = body)    5 screen glass, off/powering (uCrt)
//   6 clear glass (Edison bulb: uColor tint, uAlpha base, uEmit = filament light caught in the glass)
//   7 emissive filament (uEmit linear HDR, e.g. [6, 2.6, 0.6] × on; dark tungsten when 0)
//   8 brushed steel (uColor, uRough ≈ 0.32; brushing runs along the mesh U direction)
//   9 dark bronze (uColor base bronze, uRough ≈ 0.4; rubbed edges + patina are procedural)
//  10 textured cloth (uColor, uRough ignored; weave in world space, soft sheen)
//  11 fine-grained ABS plastic (uColor, uRough ≈ 0.5, uSpec ≈ 0.04; micro stipple, soft highlights)
//  12 wood (uColor mid tone; grain along mesh U, uPad = grain lines per UV unit, default 24)
(function () {
  "use strict";
  const LIGHT = `
    uniform vec3 uLampPos, uLampColor; uniform float uLampOn;
    vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
    // Tone mapping that keeps the hue of bright ivory (half per-channel ACES, half luminance-scaled)
    // so the moulding's detail and warmth survive instead of clipping to white.
    vec3 tone(vec3 c) {
      c *= 0.92;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float lt = aces(vec3(l)).x;
      vec3 b = min(c * (lt / max(l, 1e-5)), vec3(1.0));
      return mix(aces(c), b, 0.5);
    }
    // The room: a warm-neutral key from upper left, a neutral reading fill from the right, a rim
    // from behind, and the Edison lamp as a local point light (only when uLampOn > 0).
    void sceneLights(vec3 P, out vec3 Ls[4], out vec3 Cs[4]) {
      Ls[0] = normalize(vec3(-0.55, 0.85, 0.75)); Cs[0] = vec3(1.0, 0.96, 0.9) * 2.25;
      Ls[1] = normalize(vec3(0.95, 0.3, 0.45));   Cs[1] = vec3(0.8, 0.83, 0.9) * 0.62;
      Ls[2] = normalize(vec3(0.3, 0.55, -1.0));   Cs[2] = vec3(1.0, 0.98, 0.95) * 1.45;
      vec3 d = uLampPos - P; float r2 = dot(d, d);
      Ls[3] = d * inversesqrt(max(r2, 1e-6));
      // Soft-radius inverse square, a local reach, and the socket's shadow straight below the bulb.
      float att = min(1.0 / (r2 + 0.09), 3.0) * (1.0 - smoothstep(9.0, 36.0, r2)) * (1.0 - 0.85 * smoothstep(0.8, 0.97, Ls[3].y));
      Cs[3] = uLampColor * (clamp(uLampOn, 0.0, 1.0) * att);
    }
    float shininess(float rough) { return clamp(2.0 / max(rough * rough * rough * rough, 1e-4) - 2.0, 4.0, 2048.0); }
    // cheap: the mirror pass (key + lamp diffuse and ambient only).
    vec3 lightUpP(vec3 base, vec3 N, vec3 V, vec3 P, float rough, float specK, float metal, bool cheap) {
      vec3 Ls[4]; vec3 Cs[4]; sceneLights(P, Ls, Cs);
      vec3 c = base * mix(vec3(0.05, 0.05, 0.055), vec3(0.2, 0.205, 0.22), N.y * 0.5 + 0.5) * (1.0 - 0.6 * metal);
      if (cheap) {
        c += (Cs[0] * max(dot(N, Ls[0]), 0.0) + Cs[3] * max(dot(N, Ls[3]), 0.0)) * base * (1.0 - 0.5 * metal);
        return c;
      }
      float shin = shininess(rough);
      float F = specK + (1.0 - specK) * pow(1.0 - max(dot(N, V), 0.0), 5.0);
      vec3 specCol = mix(vec3(1.0), base, metal);
      for (int i = 0; i < 4; i++) {
        float nl = max(dot(N, Ls[i]), 0.0);
        vec3 H = normalize(Ls[i] + V);
        float sp = pow(max(dot(N, H), 0.0), shin) * (shin + 8.0) / 25.0;
        c += Cs[i] * nl * (base * (1.0 - F) * (1.0 - metal) + specCol * sp * F);
      }
      // A soft studio reflection for metal: the room's light from above.
      c += metal * base * mix(0.08, 0.55, smoothstep(-0.2, 0.9, reflect(-V, N).y));
      return c;
    }
    // The old signature (no lamp, no position) still compiles for anything that used it.
    vec3 lightUp(vec3 base, vec3 N, vec3 V, float rough, float specK, float metal) {
      return lightUpP(base, N, V, uLampPos + vec3(0.0, 1e4, 0.0), rough, specK, metal, false);
    }`;
  const VS_MODEL = `#version 300 es
    in vec3 aPos; in vec3 aNor; in vec2 aUV;
    uniform mat4 uVP, uM;
    out vec3 vW, vN; out vec2 vUV;
    void main() { vec4 w = uM * vec4(aPos, 1.0); vW = w.xyz; vN = mat3(uM) * aNor; vUV = aUV; gl_Position = uVP * w; }`;
  // One surface shader for everything on the desk; see the mode table at the top of this file.
  const FS_MODEL = `#version 300 es
    precision highp float;
    in vec3 vW, vN; in vec2 vUV; out vec4 o;
    uniform vec3 uColor, uCam, uEmit; uniform float uRough, uSpec, uMetal, uMode, uFade, uGlow, uPower, uLit, uAlpha, uPad;
    uniform vec4 uRect; uniform sampler2D uTex;
    uniform vec3 uCrt;
    ${LIGHT}
    float hash(float n) { return fract(sin(n) * 43758.5453); }
    float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
    float noise3(vec3 p) {
      vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
                 mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
    }
    float noise2(vec2 q) { return noise3(vec3(q, 0.5)); }
    // Fades a procedural detail out where it would alias (feature smaller than ~a pixel).
    float detailFade(vec3 p) { return 1.0 - smoothstep(0.35, 1.0, length(fwidth(p))); }
    // Tangent along the mesh U direction, from screen derivatives (no tangent attribute needed).
    vec3 tangentU(vec3 N) {
      vec3 dp1 = dFdx(vW), dp2 = dFdy(vW); vec2 duv1 = dFdx(vUV), duv2 = dFdy(vUV);
      vec3 T = cross(dp2, N) * duv1.x + cross(N, dp1) * duv2.x;
      T -= N * dot(N, T);
      float l = length(T);
      return l > 1e-8 ? T / l : normalize(cross(N, abs(N.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0)));
    }
    void main() {
      vec3 N = normalize(vN);
      bool cheap = uFade > 0.0;                          // the mirror pass: keep it light
      bool facing = gl_FrontFacing != cheap;             // the reflection flips the winding
      if (!facing) N = -N;
      vec3 V = normalize(uCam - vW);
      int m = int(uMode + 0.5);
      vec3 c; float a = 1.0; vec3 post = vec3(0.0); bool toned = true;
      if (m == 1) {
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
      } else if (m == 2) {
        // Printed: the cover (3:4 artwork centred on its dark page) or a label from an atlas.
        vec2 uv = vUV;
        vec3 base = vec3(0.0060, 0.0060, 0.0050);
        if (uPad > 0.0) uv.x = (uv.x - uPad) / (1.0 - 2.0 * uPad);
        if (uv.x >= 0.0 && uv.x <= 1.0) base = pow(texture(uTex, mix(uRect.xy, uRect.zw, uv)).rgb, vec3(2.2));
        vec3 lit = lightUpP(base, N, V, vW, uRough, uSpec, 0.0, cheap);
        c = mix(base, lit, uLit);
        if (uLit < 1.0) { c = mix(c, tone(c), uLit); toned = false; }
      } else if (m == 3) {
        // Page block: warm sheets stacked edge-on, slightly uneven, cover stock at top and bottom.
        float y = vUV.y, s = y * 110.0;
        float sheet = 0.9 + 0.07 * step(0.55, fract(s)) + 0.03 * hash(floor(s) + floor(vUV.x * 6.0));
        float stock = step(y, 0.06) + step(0.94, y);
        vec3 paper = vec3(0.74, 0.69, 0.58) * sheet * (0.84 + 0.16 * sin(3.14159 * y));
        vec3 base = mix(paper, vec3(0.006, 0.006, 0.005), stock);
        c = lightUpP(base, N, V, vW, 0.8, 0.02, 0.0, cheap);
      } else if (m == 4) {
        // Acrylic: barely tinted, bright at a glancing angle, crisp glints along polished edges.
        float F = 0.04 + 0.96 * pow(1.0 - abs(dot(N, V)), 4.0);
        vec3 H = normalize(normalize(vec3(-0.55, 0.85, 0.75)) + V);
        float sp = pow(max(dot(N, H), 0.0), 180.0), glint = pow(max(dot(N, H), 0.0), 900.0);
        vec3 Ld = uLampPos - vW; float lampSp = pow(max(dot(N, normalize(normalize(Ld) + V)), 0.0), 240.0) * uLampOn / (dot(Ld, Ld) + 0.05);
        c = uColor * 0.08 + vec3(0.75, 0.79, 0.81) * F * 0.6 + vec3(1.0) * (sp * 1.4 + glint * 2.5) + uLampColor * lampSp * 0.4;
        a = clamp(uAlpha + F * 0.45 + sp + glint, 0.0, 0.92);
      } else if (m == 5) {
        // The widescreen's glass. Off: near-black with a soft sheen of the room. Powering on: a
        // thin phosphor line expands from the centre across the dark glass, the raster opens
        // vertically, and the glow settles to a faint lit-blank screen (the picture itself is the
        // live layer laid over the glass). Powering off runs it backwards: line, then a point.
        vec2 q = (vUV - 0.5) * 2.0;
        float line = uCrt.z > 0.5 ? clamp(uCrt.x, 0.0, 1.0) : smoothstep(0.0, 0.32, uPower);
        float open = uCrt.z > 0.5 ? clamp(uCrt.y, 0.0, 1.0) : smoothstep(0.32, 1.0, uPower);
        float on = smoothstep(0.0, 0.015, line);
        float hw = max(line, 0.012);                                  // the beam's half width
        float hh = mix(0.01, 1.25, open * open);                     // and half height
        float bx = 1.0 - smoothstep(hw * 0.55, hw, abs(q.x));
        float by = exp(-(q.y * q.y) / (hh * hh) * 2.2);
        float energy = mix(2.6, 0.055, smoothstep(0.0, 0.55, open)); // a hot line, a quiet raster
        energy *= 1.0 + 2.5 * (1.0 - smoothstep(0.0, 0.18, line)) * (1.0 - open);   // the dot burns brighter
        float corner = 1.0 - smoothstep(0.9, 1.0, length(max(abs(q) - vec2(0.82, 0.74), 0.0)) / 0.2);
        float fr = fwidth(vUV.y * 540.0);
        float rows = mix(1.0, 0.82 + 0.18 * sin(vUV.y * 540.0 * 3.14159), (1.0 - smoothstep(0.4, 1.0, fr)) * open);
        vec3 phos = mix(vec3(0.86, 0.93, 1.0), vec3(0.62, 0.66, 0.64), smoothstep(0.1, 0.7, open));
        vec3 beam = phos * energy * bx * by * rows * corner * on;
        float F = 0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 H = normalize(normalize(vec3(-0.55, 0.85, 0.75)) + V);
        float sheen = pow(max(dot(N, H), 0.0), 160.0);
        vec3 Ld = uLampPos - vW; float lampSh = pow(max(dot(N, normalize(normalize(Ld) + V)), 0.0), 900.0) * uLampOn / (dot(Ld, Ld) + 0.05);
        c = vec3(0.010, 0.011, 0.011) + beam + vec3(0.06, 0.065, 0.07) * F * 3.0 + vec3(1.0) * sheen * 0.35 + uLampColor * lampSh * 0.5;
      } else if (m == 6) {
        // Clear glass (the Edison bulb): transparent, Fresnel-bright at the silhouette, sharp
        // highlights, and a little of the filament's light caught in the envelope.
        float NV = abs(dot(N, V));
        float F = 0.04 + 0.96 * pow(1.0 - NV, 5.0);
        vec3 H = normalize(normalize(vec3(-0.55, 0.85, 0.75)) + V);
        float sp = pow(max(dot(N, H), 0.0), 600.0) * 2.2;
        float env = smoothstep(0.55, 0.8, reflect(-V, N).y) * 0.35;
        vec3 tint = length(uColor) > 0.0 ? uColor : vec3(1.0, 0.9, 0.72);
        c = tint * (uEmit * 0.1 * (0.35 + NV) + uLampColor * uLampOn * 0.03) + vec3(0.8, 0.82, 0.85) * F * (0.5 + env * 2.0) + vec3(1.0) * sp;
        a = clamp(uAlpha + F * 0.5 + sp + length(uEmit) * 0.012, 0.0, 0.9);
      } else if (m == 7) {
        // The filament: emissive linear HDR; the hottest core runs toward white. Dark tungsten off.
        c = lightUpP(vec3(0.03, 0.028, 0.025), N, V, vW, 0.4, 0.3, 1.0, cheap);
        float hot = max(uEmit.r, max(uEmit.g, uEmit.b));
        post = uEmit * 0.32 + vec3(1.0, 0.86, 0.62) * smoothstep(1.0, 6.0, hot) * 0.55;
      } else if (m == 8) {
        // Brushed steel (the disk shutters): fine streaks along U and a highlight stretched across them.
        vec3 T = tangentU(N), B = cross(N, T);
        float streak = noise2(vec2(vUV.x * 5.0, vUV.y * 900.0)) * 0.6 + noise2(vec2(vUV.x * 13.0, vUV.y * 2300.0)) * 0.4;
        float fadeS = 1.0 - smoothstep(0.5, 1.5, fwidth(vUV.y * 900.0));
        vec3 base = (length(uColor) > 0.0 ? uColor : vec3(0.62, 0.63, 0.65)) * (1.0 + (streak - 0.5) * 0.22 * fadeS);
        if (cheap) c = lightUpP(base, N, V, vW, uRough, 0.5, 1.0, true);
        else {
          vec3 Ls[4]; vec3 Cs[4]; sceneLights(vW, Ls, Cs);
          float shin = shininess(max(uRough, 0.18));
          c = base * vec3(0.05, 0.05, 0.055) + base * mix(0.08, 0.5, smoothstep(-0.2, 0.9, reflect(-V, N).y));
          for (int i = 0; i < 4; i++) {
            vec3 H = normalize(Ls[i] + V);
            float th = dot(T, H), sinTH = sqrt(max(1.0 - th * th, 0.0));
            float aniso = pow(sinTH, shin * 0.25) * max(dot(N, H), 0.0);
            float iso = pow(max(dot(N, H), 0.0), shin) * (shin + 8.0) / 25.0;
            c += Cs[i] * max(dot(N, Ls[i]), 0.0) * base * (aniso * 0.9 + iso * 0.35);
          }
        }
      } else if (m == 9) {
        // Dark bronze: deep brown-black patina, warmer metal rubbed bright on edges and high points.
        float curv = length(fwidth(N)) / max(length(fwidth(vW)), 1e-5);
        float rub = smoothstep(18.0, 60.0, curv);
        float pat = noise3(vW * 60.0) * 0.6 + noise3(vW * 190.0) * 0.4;
        rub = clamp(rub * (0.6 + 0.8 * pat) + smoothstep(0.75, 1.0, N.y) * 0.15, 0.0, 1.0);
        vec3 bronze = length(uColor) > 0.0 ? uColor : vec3(0.085, 0.05, 0.028);
        vec3 patina = mix(bronze, vec3(0.035, 0.04, 0.028), smoothstep(0.55, 0.85, pat) * (1.0 - N.y * 0.5) * 0.6);
        vec3 base = mix(patina, vec3(0.5, 0.33, 0.16), rub * 0.75);
        float rough = mix(max(uRough, 0.36), 0.24, rub);
        c = lightUpP(base, N, V, vW, rough, 0.5, mix(0.75, 1.0, rub), cheap);
      } else if (m == 10) {
        // Cloth: a fine weave (world space, faded before it can shimmer) and a soft fuzz sheen.
        vec3 an = abs(N);
        vec2 w = an.x > an.y && an.x > an.z ? vW.yz : an.y > an.z ? vW.xz : vW.xy;
        vec2 t = w * 650.0;
        float weave = 0.5 + 0.5 * sin(t.x * 3.14159) * sin(t.y * 3.14159);
        float fadeW = 1.0 - smoothstep(0.4, 1.0, length(fwidth(t)));
        vec3 base = uColor * (1.0 - 0.18 * fadeW * weave) * (0.94 + 0.12 * noise3(vW * 80.0));
        vec3 Ls[4]; vec3 Cs[4]; sceneLights(vW, Ls, Cs);
        c = base * mix(vec3(0.05), vec3(0.2, 0.205, 0.22), N.y * 0.5 + 0.5);
        float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);
        for (int i = 0; i < 4; i++) {
          float wrap = clamp((dot(N, Ls[i]) + 0.3) / 1.3, 0.0, 1.0);
          c += Cs[i] * base * (wrap + rim * 0.6 * wrap);
          if (cheap) break;
        }
      } else if (m == 11) {
        // Fine-grained ABS: a micro stipple in the surface and soft, broad, unblown highlights.
        vec3 Pg = vW * 900.0;
        float fd = cheap ? 0.0 : detailFade(Pg);
        vec3 n3 = vec3(noise3(Pg), noise3(Pg + 17.3), noise3(Pg + 31.7)) - 0.5;
        vec3 Ng = normalize(N + n3 * 0.16 * fd);
        vec3 base = uColor * (1.0 + (noise3(vW * 300.0) - 0.5) * 0.04);
        c = lightUpP(base, Ng, V, vW, max(uRough, 0.42), min(uSpec > 0.0 ? uSpec : 0.04, 0.05), 0.0, cheap);
      } else if (m == 12) {
        // Wood: growth lines and pores along U, figured by slow noise; a satin finish.
        float freq = uPad > 0.0 ? uPad : 24.0;
        float warp = noise2(vec2(vUV.x * 3.0, vUV.y * 8.0)) * 1.6 + noise2(vec2(vUV.x * 1.1, vUV.y * 2.0));
        float r = fract(vUV.y * freq + warp);
        float late = smoothstep(0.55, 0.9, r) * (1.0 - smoothstep(0.9, 1.0, r));
        float pores = noise2(vec2(vUV.x * 30.0, vUV.y * freq * 18.0));
        vec3 woodC = length(uColor) > 0.0 ? uColor : vec3(0.16, 0.085, 0.045);
        vec3 base = woodC * (1.0 - 0.38 * late) * (0.9 + 0.2 * pores);
        c = lightUpP(base, N, V, vW, max(uRough, 0.4), 0.04 * (1.0 - 0.6 * late), 0.0, cheap);
      } else {
        c = lightUpP(uColor, N, V, vW, uRough, uSpec, uMetal, cheap);
      }
      if (toned) c = tone(c);
      c += post;
      c += uEmit * (1.0 - step(0.5, uFade)) * (m == 7 || m == 6 ? 0.0 : 1.0);   // lamps glow (not in the reflection's fade test)
      if (m != 4 && m != 6) a *= uAlpha;                     // a card fading out (acrylic and glass have their own)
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
  // The desk: dark satin walnut in world space, soft contact shadows (the Mac and keyboard, then
  // up to six turned boxes, each with its own softness and strength), the lamp's warm pool and a
  // satin sheen. Reflections show through by a Fresnel amount: little from above, more at a glance.
  const FS_FLOOR = `#version 300 es
    precision highp float;
    in vec2 vQ; in vec3 vW; out vec4 o;
    uniform vec4 uBody; uniform vec4 uBox[6]; uniform vec3 uBoxK[6];
    uniform vec3 uEye; uniform vec3 uMac; uniform vec4 uOut; uniform float uOutA, uArr;
    uniform vec3 uLampPos, uLampColor; uniform float uLampOn;
    float box(vec2 p, vec2 c, vec2 h) { return length(max(abs(p - c) - h, 0.0)); }
    float hash2(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 q) { vec2 i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y); }
    // All the contact shadows at a point: a tight contact core and a broad, faint occlusion.
    float shade(vec2 p) {
      float cm = cos(uMac.z), sm = sin(uMac.z);
      vec2 pm = mat2(cm, sm, -sm, cm) * (p - uMac.xy);                // into the Mac's own frame
      float body = box(pm, uBody.xy, uBody.zw);
      float kb = box(pm, vec2(-0.3, 0.6), vec2(0.42, 0.14));
      vec2 r = pm - vec2(uBody.x, 0.15);
      float s = 0.5 * exp(-body * body * 120.0) + 0.16 * exp(-body * body * 14.0)
              + 0.28 * exp(-kb * kb * 320.0) + 0.08 * exp(-kb * kb * 30.0) + 0.18 * exp(-dot(r, r) * 1.0);
      for (int i = 0; i < 6; i++) {
        float ca = cos(uBoxK[i].x), sa = sin(uBoxK[i].x);
        vec2 q = mat2(ca, sa, -sa, ca) * (p - uBox[i].xy);
        float d = box(q, vec2(0.0), uBox[i].zw);
        s += uBoxK[i].z * (0.85 * exp(-d * d * uBoxK[i].y * 0.8) + 0.3 * exp(-d * d * uBoxK[i].y * 0.09));
      }
      return 1.0 - exp(-1.25 * s);
    }
    void main() {
      vec2 p = vW.xz;
      vec3 V = normalize(uEye - vW);
      float NV = max(V.y, 0.0);
      // Walnut: long growth lines along x, warped by slow figure, fine pores, satin finish.
      float fadeFine = 1.0 - smoothstep(0.3, 1.0, length(fwidth(p * vec2(18.0, 420.0))));
      float fig = noise(p * vec2(0.45, 1.6)) * 2.6 + noise(p * vec2(1.7, 5.0)) * 0.9;
      float r = fract(p.y * (17.0 + 6.0 * noise(p * vec2(0.3, 0.9))) + fig);
      float figure = smoothstep(0.25, 0.75, noise(p * vec2(0.6, 1.9) + 7.0));      // calm and figured areas
      float late = smoothstep(0.55, 0.85, r) * (1.0 - smoothstep(0.85, 1.0, r)) * (0.35 + 0.65 * figure);
      float pores = mix(0.5, noise(p * vec2(18.0, 420.0)), fadeFine);
      float fibre = noise(p * vec2(4.0, 90.0));
      vec3 walnut = vec3(0.112, 0.067, 0.042) * (1.0 - 0.24 * late) * (0.86 + 0.2 * fibre) * (0.9 + 0.16 * pores);
      // A broad neutral pool of light over the work area (the reading fill), as before.
      float pool = exp(-dot(p - vec2(-0.9, 0.35), p - vec2(-0.9, 0.35)) * 0.16);
      vec3 lit = walnut * (0.62 + 0.85 * pool);
      // The key light's satin sheen.
      vec3 Lk = normalize(vec3(-0.55, 0.85, 0.75));
      float gloss = 0.75 - 0.45 * late - 0.25 * (1.0 - pores);
      float spk = pow(max(normalize(Lk + V).y, 0.0), 46.0) * 0.06 * gloss;
      // The lamp: warm light that pools near its base and grazes outward, with its own sheen.
      vec3 Ld = uLampPos - vW; float r2 = dot(Ld, Ld); vec3 Ll = Ld * inversesqrt(max(r2, 1e-6));
      float att = min(1.0 / (r2 + 0.09), 3.0) * (1.0 - smoothstep(9.0, 36.0, r2)) * clamp(uLampOn, 0.0, 1.0)
                * (1.0 - 0.85 * smoothstep(0.8, 0.97, Ll.y));                 // the socket shades the base
      // The lamp's own soft shadow: the boxes again, sampled a little toward the lamp.
      float sL = shade(p + normalize(Ll.xz + 1e-5) * 0.07);
      vec3 lampD = uLampColor * att * max(Ll.y, 0.0) * walnut * 0.9 * (1.0 - 0.8 * sL);
      float spl = pow(max(normalize(Ll + V).y, 0.0), 38.0) * 0.16 * gloss;
      float s = shade(p);
      vec3 desk = lit * (1.0 - 0.88 * s) * mix(vec3(1.0), vec3(0.92, 0.88, 0.84), s)
                + lampD + uLampColor * att * spl * (1.0 - 0.7 * sL)
                + vec3(1.0, 0.96, 0.9) * spk * (1.0 - s);
      desk = 1.0 - exp(-desk * 1.05);                                     // a soft shoulder for the lamp's hot spot
      float far = smoothstep(4.0, 11.0, length(vW - uEye));            // into the dark beyond
      desk = mix(desk, vec3(0.03, 0.027, 0.024), far);
      if (uArr > 0.0) {                                                   // ?arrange: the open spread's footprint
        float co = cos(uOutA), so = sin(uOutA);
        vec2 q = mat2(co, so, -so, co) * (p - uOut.xy), e = abs(q) - uOut.zw;
        float sd = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0);
        float line = (1.0 - smoothstep(0.004, 0.009, abs(sd))) * step(0.45, fract((q.x + q.y) * 12.0));
        desk += vec3(0.55, 0.45, 0.3) * line;
      }
      // Controlled reflections: the mirrored scene beneath shows through by a satin Fresnel amount.
      float refl = mix(0.1, 0.42, pow(1.0 - NV, 4.0)) * (1.0 - 0.6 * s) * (1.0 - far);
      float a = 1.0 - refl;
      o = vec4(desk * a, a);
    }`;
  window.DeskShaders = { LIGHT, VS_MODEL, FS_MODEL, VS_QUAD, FS_BG, FS_FLOOR };
})();
