// The McLaughlin Times · desk shaders (WebGL2 GLSL ES 3.00 sources), used by desk.js.
// Owned by the rendering workstream: materials, lighting, floor, background. desk.js compiles these
// and sets the uniforms; keep uniform names in step with desk.js (see docs/reader-desk-contract.md).
(function () {
  "use strict";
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
    uniform vec3 uColor, uCam, uEmit; uniform float uRough, uSpec, uMetal, uMode, uFade, uGlow, uPower, uLit, uAlpha, uPad;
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
      } else if (uMode > 4.5) {
        // The widescreen's glass, switched off: near-black, a soft sheen of the room, and as the
        // machine wakes a restrained warm glow that rises from the centre (the picture itself is
        // the live layer laid over the glass).
        vec2 q = (vUV - 0.5) * 2.0;
        float F = 0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 H = normalize(normalize(vec3(-0.55, 0.85, 0.75)) + V);
        float sheen = pow(max(dot(N, H), 0.0), 160.0);
        float glow = uPower * (1.0 - 0.55 * dot(q * vec2(0.8, 1.0), q * vec2(0.8, 1.0)));
        c = vec3(0.010, 0.011, 0.011) + vec3(0.07, 0.06, 0.045) * max(glow, 0.0) * 0.5
          + vec3(0.06, 0.065, 0.07) * F * 3.0 + vec3(1.0) * sheen * 0.35;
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
      c += uEmit * (1.0 - step(0.5, uFade));                 // lamps glow (not in the reflection's fade test)
      if (uMode < 3.5 || uMode > 4.5) a *= uAlpha;           // a card fading out (acrylic has its own)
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
  window.DeskShaders = { LIGHT, VS_MODEL, FS_MODEL, VS_QUAD, FS_BG, FS_FLOOR };
})();
