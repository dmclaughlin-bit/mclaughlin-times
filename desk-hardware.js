/* desk-hardware.js — window.DeskHardware
 * --------------------------------------------------------------------------
 * The desk's interactive hardware, built procedurally (no dependencies, no build step; runs under
 * node via vm for tests — only the legend atlas needs a canvas):
 *
 *   keyboard(opts?)  thin ivory wedge as wide as the computer, sculpted individual caps (ivory
 *                    alphanumerics, warm-grey modifiers, optional burnt-orange Esc), a real 65% US
 *                    layout with an inverted-T arrow cluster; ONE mesh whose caps are contiguous
 *                    per key (per-key draw ranges, pick boxes, press offset), legends printed from
 *                    a canvas atlas generated from the layout (keyboardAtlas).
 *   mouse(opts?)     wired two-button mouse: body, two hinged buttons (click matrices), seam,
 *                    base, cable boot.
 *   cable(opts?)     a tube whose centre line is solved each update from the mouse to the
 *                    computer: fixed length with slack, lying on the desk, pushed round obstacle
 *                    footprints, smoothed; vertices rewritten in place (no allocation).
 *   lamp(opts?)      Edison lamp: clear pear-shaped (ST64) glass bulb, glowing squirrel-cage
 *                    filament (emissive), glass stem and leads, dark brass socket with a usable
 *                    rotary switch (separate part, rotation matrix), black iron flange, low square
 *                    wood base, fabric cable.
 *   constrainMouse(), rayBoxes(), keyRuns() helpers; DEFAULT_PLACE (chassis-local placements).
 *
 * Units: scene units (1 = 281.25 mm; MM = 0.32 / 90 per millimetre). Every object is built in its
 * own local frame: centred on its footprint, desk at y = 0, y up, the user at +z.
 * Meshes: { pos, nor, uv (Float32Array), idx (Uint32Array), parts: [{name, first, count}] (also
 * keyed by name) } — first/count are index offsets/counts (drawElements(..., first * 4)).
 * Triangles are counter-clockwise seen from the side their normal points to.
 * Matrices are column-major Float32Array(16).
 * -------------------------------------------------------------------------- */
(function (root) {
  "use strict";

  const MM = 0.32 / 90;
  const U = 19.05 * MM;                      // one key unit (19.05 mm pitch)

  /* ---------- Mesh builder: per-part triangle lists, winding taken from the vertex normals ---------- */
  function Builder(names) {
    const pos = [], nor = [], uv = [], lists = {}, order = names.slice();
    for (const n of order) lists[n] = [];
    const B = {
      count: () => pos.length / 3,
      vert(p, n, t) {
        const l = Math.hypot(n[0], n[1], n[2]) || 1;
        pos.push(p[0], p[1], p[2]); nor.push(n[0] / l, n[1] / l, n[2] / l); uv.push(t ? t[0] : 0, t ? t[1] : 0);
        return pos.length / 3 - 1;
      },
      tri(part, a, b, c) {
        if (a === b || b === c || a === c) return;
        if (!lists[part]) { lists[part] = []; order.push(part); }
        const ex = pos[3 * b] - pos[3 * a], ey = pos[3 * b + 1] - pos[3 * a + 1], ez = pos[3 * b + 2] - pos[3 * a + 2];
        const fx = pos[3 * c] - pos[3 * a], fy = pos[3 * c + 1] - pos[3 * a + 1], fz = pos[3 * c + 2] - pos[3 * a + 2];
        const gx = ey * fz - ez * fy, gy = ez * fx - ex * fz, gz = ex * fy - ey * fx;
        if (Math.hypot(gx, gy, gz) < 1e-16) return;
        const sx = nor[3 * a] + nor[3 * b] + nor[3 * c], sy = nor[3 * a + 1] + nor[3 * b + 1] + nor[3 * c + 1], sz = nor[3 * a + 2] + nor[3 * b + 2] + nor[3 * c + 2];
        if (gx * sx + gy * sy + gz * sz < 0) lists[part].push(a, c, b); else lists[part].push(a, b, c);
      },
      quad(part, a, b, c, d) { B.tri(part, a, b, c); B.tri(part, a, c, d); },
      /** Strip between two loops of equal length (closed). */
      loops(part, L0, L1, closed = true) {
        const n = L0.length;
        for (let i = 0; i < (closed ? n : n - 1); i++) { const j = (i + 1) % n; B.quad(part, L0[i], L0[j], L1[j], L1[i]); }
      },
      fan(part, c, L, closed = true) { for (let i = 0; i < (closed ? L.length : L.length - 1); i++) B.tri(part, c, L[i], L[(i + 1) % L.length]); },
      p: (i) => [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]],
      build() {
        const idx = [], parts = [];
        for (const name of order) {
          const L = lists[name], p = { name, first: idx.length, count: L.length };
          parts.push(p); parts[name] = p;
          for (let i = 0; i < L.length; i++) idx.push(L[i]);
        }
        const out = { pos: new Float32Array(pos), nor: new Float32Array(nor), uv: new Float32Array(uv), idx: new Uint32Array(idx), parts };
        const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], pos[i + k]); hi[k] = Math.max(hi[k], pos[i + k]); }
        out.bounds = [lo, hi]; out.triangles = idx.length / 3;
        return out;
      },
      _lists: lists, _order: order, _pos: pos,
    };
    return B;
  }

  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const norm3 = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

  /** Rounded-rectangle outline, CCW seen from +y in (x, z): [{x, z, nx, nz}] with N+1 points per corner. */
  function rrect(hx, hz, r, N, cx = 0, cz = 0) {
    r = Math.min(r, hx, hz);
    const out = [], C = [[hx - r, hz - r, 0], [-(hx - r), hz - r, 0.5 * Math.PI], [-(hx - r), -(hz - r), Math.PI], [hx - r, -(hz - r), 1.5 * Math.PI]];
    // CCW seen from +y means x → −z → −x …; in (x, z) with +z toward the viewer, going round
    // corners at angles a: (cos a, sin a) is (x, z).
    for (const [x0, z0, a0] of C) for (let i = 0; i <= N; i++) {
      const a = a0 + (Math.PI / 2) * (i / N), nx = Math.cos(a), nz = Math.sin(a);
      out.push({ x: cx + x0 + r * nx, z: cz + z0 + r * nz, nx, nz });
    }
    return out;
  }

  /** Surface of revolution about +y: profile [{r, y, nr, ny}] (nr outward); segs around. */
  function revolve(B, part, profile, segs, opts = {}) {
    const rings = profile.map((p) => {
      const L = [];
      for (let i = 0; i < segs; i++) {
        const a = (2 * Math.PI * i) / segs, c = Math.cos(a), s = Math.sin(a);
        L.push(B.vert([(opts.cx || 0) + p.r * c, (opts.cy || 0) + p.y, (opts.cz || 0) + p.r * s], [p.nr * c, p.ny, p.nr * s], [i / segs, p.v != null ? p.v : p.y]));
      }
      return L;
    });
    for (let j = 0; j < rings.length - 1; j++) B.loops(part, rings[j], rings[j + 1]);
    if (opts.capTop) { const p = profile[profile.length - 1]; const c = B.vert([opts.cx || 0, (opts.cy || 0) + p.y, opts.cz || 0], [0, 1, 0], [0.5, 1]); const L = rings[rings.length - 1].map((id) => B.vert(B.p(id), [0, 1, 0], [0, 1])); B.fan(part, c, L); }
    if (opts.capBottom) { const p = profile[0]; const c = B.vert([opts.cx || 0, (opts.cy || 0) + p.y, opts.cz || 0], [0, -1, 0], [0.5, 0]); const L = rings[0].map((id) => B.vert(B.p(id), [0, -1, 0], [0, 0])); B.fan(part, c, L); }
    return rings;
  }

  /** Tube along a polyline (array of [x,y,z]) with radius r and `sides`, parallel-transport frames. */
  function tube(B, part, pts, r, sides, capEnds) {
    const n = pts.length, rings = [];
    let t0 = norm3([pts[1][0] - pts[0][0], pts[1][1] - pts[0][1], pts[1][2] - pts[0][2]]);
    let ref = Math.abs(t0[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let nA = norm3(cross3(t0, ref)), bA = cross3(t0, nA);
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      const t = norm3([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
      // transport the frame
      const d = nA[0] * t[0] + nA[1] * t[1] + nA[2] * t[2];
      nA = norm3([nA[0] - d * t[0], nA[1] - d * t[1], nA[2] - d * t[2]]); bA = cross3(t, nA);
      const L = [];
      for (let k = 0; k < sides; k++) {
        const ang = (2 * Math.PI * k) / sides, c = Math.cos(ang), s = Math.sin(ang);
        const nn = [nA[0] * c + bA[0] * s, nA[1] * c + bA[1] * s, nA[2] * c + bA[2] * s];
        L.push(B.vert([pts[i][0] + r * nn[0], pts[i][1] + r * nn[1], pts[i][2] + r * nn[2]], nn, [k / sides, i / (n - 1)]));
      }
      rings.push(L);
    }
    for (let i = 0; i < n - 1; i++) B.loops(part, rings[i], rings[i + 1]);
    if (capEnds) {
      for (const [i, sg] of [[0, -1], [n - 1, 1]]) {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], t = norm3([(b[0] - a[0]) * sg, (b[1] - a[1]) * sg, (b[2] - a[2]) * sg]);
        const c = B.vert(pts[i], t), L = rings[i].map((id) => B.vert(B.p(id), t)); B.fan(part, c, L);
      }
    }
    return rings;
  }

  /* =====================================================================
   * 1. Keyboard
   * ===================================================================== */
  // A real US ANSI 65% layout (KeyboardEvent.code, unshifted KeyboardEvent.key, shifted key, width
  // in units, legend override). Rows from the back (number row) to the front.
  const KEYS_US = [
    [["Escape", "Escape", null, 1, "Esc"], ["Digit1", "1", "!"], ["Digit2", "2", "@"], ["Digit3", "3", "#"], ["Digit4", "4", "$"], ["Digit5", "5", "%"],
      ["Digit6", "6", "^"], ["Digit7", "7", "&"], ["Digit8", "8", "*"], ["Digit9", "9", "("], ["Digit0", "0", ")"], ["Minus", "-", "_"], ["Equal", "=", "+"],
      ["Backspace", "Backspace", null, 2, "\u2190 Backspace"], ["Delete", "Delete", null, 1, "Del"]],
    [["Tab", "Tab", null, 1.5, "Tab \u21E5"], ["KeyQ", "q", "Q"], ["KeyW", "w", "W"], ["KeyE", "e", "E"], ["KeyR", "r", "R"], ["KeyT", "t", "T"], ["KeyY", "y", "Y"],
      ["KeyU", "u", "U"], ["KeyI", "i", "I"], ["KeyO", "o", "O"], ["KeyP", "p", "P"], ["BracketLeft", "[", "{"], ["BracketRight", "]", "}"],
      ["Backslash", "\\", "|", 1.5], ["PageUp", "PageUp", null, 1, "PgUp"]],
    [["CapsLock", "CapsLock", null, 1.75, "Caps Lock"], ["KeyA", "a", "A"], ["KeyS", "s", "S"], ["KeyD", "d", "D"], ["KeyF", "f", "F"], ["KeyG", "g", "G"],
      ["KeyH", "h", "H"], ["KeyJ", "j", "J"], ["KeyK", "k", "K"], ["KeyL", "l", "L"], ["Semicolon", ";", ":"], ["Quote", "'", "\""],
      ["Enter", "Enter", null, 2.25, "\u21B5 Enter"], ["PageDown", "PageDown", null, 1, "PgDn"]],
    [["ShiftLeft", "Shift", null, 2.25, "Shift \u21E7"], ["KeyZ", "z", "Z"], ["KeyX", "x", "X"], ["KeyC", "c", "C"], ["KeyV", "v", "V"], ["KeyB", "b", "B"],
      ["KeyN", "n", "N"], ["KeyM", "m", "M"], ["Comma", ",", "<"], ["Period", ".", ">"], ["Slash", "/", "?"],
      ["ShiftRight", "Shift", null, 1.75, "Shift \u21E7"], ["ArrowUp", "ArrowUp", null, 1, "\u2191"], ["End", "End", null, 1, "End"]],
    [["ControlLeft", "Control", null, 1.25, "Ctrl"], ["MetaLeft", "Meta", null, 1.25, "\u25C6"], ["AltLeft", "Alt", null, 1.25, "Alt"], ["Space", " ", null, 6.25, ""],
      ["AltRight", "Alt", null, 1, "Alt"], ["Fn", "Fn", null, 1, "Fn"], ["ControlRight", "Control", null, 1, "Ctrl"],
      ["ArrowLeft", "ArrowLeft", null, 1, "\u2190"], ["ArrowDown", "ArrowDown", null, 1, "\u2193"], ["ArrowRight", "ArrowRight", null, 1, "\u2192"]],
  ];
  const ARROWS = new Set(["ArrowUp", "ArrowLeft", "ArrowDown", "ArrowRight"]);
  const IVORY_CODES = /^(Key[A-Z]|Digit\d|Minus|Equal|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Comma|Period|Slash|Space)$/;
  // Cap colours (sRGB hex for the atlas; linear for flat parts) and the case.
  const KB_COLORS = { ivory: "#ddd3bb", grey: "#958d81", orange: "#cf5f1d", legend: "#2a2622", legendOrange: "#1e1712" };

  /**
   * keyboard(opts) → mesh + {
   *   keys: [{ i, code, key, shiftKey, label, row, col, w (units), group 'alpha'|'mod'|'esc',
   *            first, count (index range of this cap), center:[x,y,z] (top centre, local),
   *            pick:{lo,hi} (local AABB of the cap), cell:[u0,v0,u1,v1] (atlas uv) }],
   *   byCode: {code → i}, byKey: {key → [i…]}, keyIndex(eventOrCode) → i | -1,
   *   pressDir:[x,y,z] (unit, local), travel (units), keyPressMatrix(i, amount, out?),
   *   atlas: {width, height, pxPerMM}, dims:{width, depth, hFront, hBack, plateAngle},
   *   bounds, keyArea:{lo,hi}, materials, place (chassis-local {x,z,a}) }
   * Parts: case, plate, feet, keys (every cap, textured from the atlas: mode 2, rect [0,0,1,1]).
   * opts: { orangeEsc = true, width = 1.20 (case width, ≈ the computer), travel = 2.6 mm, segments }
   */
  function keyboard(opts) {
    const o = Object.assign({ orangeEsc: true, width: 1.2, travel: 2.6 * MM, marginFront: 0.045, marginBack: 0.05, hFront: 0.026, hBack: 0.05, pxPerMM: 8, atlasW: 2048 }, opts || {});
    const B = Builder(["case", "plate", "feet", "keys"]);
    const cols = 16, keyW = cols * U, sideM = (o.width - keyW) / 2;
    const ARROW_DROP = 0.25 * U;                         // the arrow cluster sits a quarter row lower
    const rowsZ0 = -2.5 * U, keyD = 5 * U + ARROW_DROP;  // key area (local z, before centring)
    const D = o.marginBack + keyD + o.marginFront, W = o.width;
    const zOff = -D / 2 + o.marginBack - rowsZ0;          // key-area z → case-centred z
    const hAt = (z) => o.hFront + (o.hBack - o.hFront) * ((D / 2 - z) / D);   // case top height
    const alpha = Math.atan((o.hBack - o.hFront) / D);    // plate slope (rises toward the back)
    const wellDepth = 0.0055, rimR = 0.02, bev = 0.0045;
    const ca = Math.cos(alpha), sa = Math.sin(alpha);
    // plate frame: up = (0, cos α, sin α); along z = (0, −sin α, cos α)
    const plateY = (z) => hAt(z) - wellDepth;

    /* ---- case: rounded wedge with a beveled rim, a key well and a dark plate ---- */
    const N = 5;
    const outer = rrect(W / 2, D / 2, rimR, N);
    const ring = (L, inset, yOf, nOf, part) => L.map((q) => {
      const x = q.x - inset * q.nx, z = q.z - inset * q.nz;
      return B.vert([x, yOf(x, z), z], nOf(q), [x, z]);
    });
    const r0 = ring(outer, 0, () => 0.003, (q) => [q.nx, 0, q.nz]);
    const r1 = ring(outer, 0, (x, z) => hAt(z) - bev, (q) => [q.nx, 0, q.nz]);
    const r2 = ring(outer, bev * 0.29, (x, z) => hAt(z) - bev * 0.29, (q) => [q.nx * 0.7, 0.7, q.nz * 0.7]);
    const r3 = ring(outer, bev, (x, z) => hAt(z), () => [0, ca, sa]);
    B.loops("case", r0, r1); B.loops("case", r1, r2); B.loops("case", r2, r3);
    // the rim between the beveled edge and the well (a rounded rect with the same corner count)
    const wl = { x0: -keyW / 2 - 0.004, x1: keyW / 2 + 0.004, z0: rowsZ0 + zOff - 0.004, z1: rowsZ0 + zOff + keyD + 0.004 };
    const well = rrect((wl.x1 - wl.x0) / 2, (wl.z1 - wl.z0) / 2, 0.006, N, (wl.x0 + wl.x1) / 2, (wl.z0 + wl.z1) / 2);
    const w0 = well.map((q) => B.vert([q.x, hAt(q.z), q.z], [0, ca, sa], [q.x, q.z]));
    const r3b = r3.map((id) => B.vert(B.p(id), [0, ca, sa], [B.p(id)[0], B.p(id)[2]]));
    B.loops("case", r3b, w0);
    const w1 = well.map((q) => B.vert([q.x, hAt(q.z), q.z], [-q.nx, 0, -q.nz], [q.x, q.z]));
    const w2 = well.map((q) => B.vert([q.x, plateY(q.z), q.z], [-q.nx, 0, -q.nz], [q.x, q.z]));
    B.loops("case", w1, w2);
    const pc = B.vert([(wl.x0 + wl.x1) / 2, plateY((wl.z0 + wl.z1) / 2), (wl.z0 + wl.z1) / 2], [0, ca, sa]);
    B.fan("plate", pc, well.map((q) => B.vert([q.x, plateY(q.z), q.z], [0, ca, sa])));
    const bc = B.vert([0, 0.003, 0], [0, -1, 0]);
    B.fan("case", bc, outer.map((q) => B.vert([q.x, 0.003, q.z], [0, -1, 0])));
    // two rubber feet strips along the front and back underside
    for (const z of [-D / 2 + 0.04, D / 2 - 0.04]) {
      const L = rrect(W / 2 - 0.06, 0.012, 0.006, 2, 0, z);
      const a = L.map((q) => B.vert([q.x, 0, q.z], [q.nx, 0, q.nz])), b2 = L.map((q) => B.vert([q.x, 0.003, q.z], [q.nx, 0, q.nz]));
      B.loops("feet", a, b2);
      B.fan("feet", B.vert([0, 0, z], [0, -1, 0]), L.map((q) => B.vert([q.x, 0, q.z], [0, -1, 0])));
    }

    /* ---- atlas layout (shelf packing, one cell per key) ---- */
    const px = o.pxPerMM / MM;                            // atlas px per unit
    const pad = 6;
    let ax = pad, ay = pad, shelfH = 0;
    const cellFor = (wt, dt) => {
      const cw = Math.ceil(wt * px), ch = Math.ceil(dt * px);
      if (ax + cw + pad > o.atlasW) { ax = pad; ay += shelfH + pad; shelfH = 0; }
      const c = [ax, ay, ax + cw, ay + ch]; ax += cw + pad; shelfH = Math.max(shelfH, ch);
      return c;
    };

    /* ---- caps ---- */
    const keys = [], byCode = {}, byKey = {};
    const ROW_H = [9.4, 8.4, 8.0, 8.4, 8.6].map((v) => v * MM);     // sculpted heights
    const ROW_TILT = [0.17, 0.09, 0.0, -0.06, -0.12];                // top tilt (+ faces the user)
    const CAP_GAP = 0.85 * MM, TOP_IN = 2.8 * MM, DISH = 0.55 * MM, CR_B = 1.0 * MM, CR_T = 2.4 * MM, NC = 3;
    const capList = B._lists.keys;
    for (let r = 0; r < KEYS_US.length; r++) {
      let x = 0;
      for (let c = 0; c < KEYS_US[r].length; c++) {
        const [code, key, shiftKey, w0, label0] = KEYS_US[r][c], w = w0 || 1;
        const drop = ARROWS.has(code) ? ARROW_DROP : 0;
        const xc = -keyW / 2 + (x + w / 2) * U, zc = rowsZ0 + zOff + (r + 0.5) * U + drop;
        x += w;
        const group = code === "Escape" && o.orangeEsc ? "esc" : IVORY_CODES.test(code) ? "alpha" : "mod";
        const hb = (w * U - 2 * CAP_GAP) / 2, db = (U - 2 * CAP_GAP) / 2;       // bottom half sizes
        const ht = hb - TOP_IN, dt = db - TOP_IN * 0.85;                         // top half sizes
        const hk = ROW_H[r], tilt = ROW_TILT[r], tb = Math.tan(tilt);
        const cell = cellFor(2 * ht, 2 * dt);
        const first = capList.length;
        // local cap coordinates (x', y' up the plate normal, z' along the plate) → keyboard local
        const C0 = [xc, plateY(zc), zc];
        const L = (xp, yp, zp) => [C0[0] + xp, C0[1] + yp * ca - zp * sa, C0[2] + yp * sa + zp * ca];
        const Ld = (n) => [n[0], n[1] * ca - n[2] * sa, n[1] * sa + n[2] * ca];
        const topY = (xp, zp) => hk - tb * zp - DISH * (1 - (xp * xp) / (ht * ht));
        const topN = (xp, zp) => norm3([-(2 * DISH * xp) / (ht * ht), 1, tb]);
        const u = (xp) => (cell[0] + ((xp + ht) / (2 * ht)) * (cell[2] - cell[0])) / o.atlasW;
        const vRaw = (zp) => cell[1] + ((zp + dt) / (2 * dt)) * (cell[3] - cell[1]);   // atlas px; divided once the height is known
        const swatch = [cell[0] + 2, cell[1] + 2];
        const bot = rrect(hb, db, CR_B, NC), top = rrect(ht, dt, CR_T, NC);
        const sideIds = [[], [], []];
        for (let k = 0; k < bot.length; k++) {
          const qb = bot[k], qt = top[k];
          const pb = [qb.x, -0.0015, qb.z], pt = [qt.x, topY(qt.x, qt.z) - 0.6 * MM, qt.z];
          // side normal: outward, tilted by the wall's lean
          const lean = Math.atan2(Math.hypot(qb.x - qt.x, qb.z - qt.z), pt[1] - pb[1]);
          const ns = [qb.nx * Math.cos(lean), Math.sin(lean), qb.nz * Math.cos(lean)];
          const pm = [qt.x + 0.25 * MM * qt.nx, topY(qt.x, qt.z) - 0.1 * MM, qt.z + 0.25 * MM * qt.nz];   // the rounded top edge
          sideIds[0].push(B.vert(L(...pb), Ld(ns), swatch));
          sideIds[1].push(B.vert(L(...pt), Ld(ns), swatch));
          sideIds[2].push(B.vert(L(...pm), Ld(norm3([qb.nx * 0.6, 0.8, qb.nz * 0.6])), swatch));
        }
        B.loops("keys", sideIds[0], sideIds[1]); B.loops("keys", sideIds[1], sideIds[2]);
        // top: edge loop + two inner loops + centre, dished, printed (uv into the atlas cell)
        const loopsT = [];
        for (const s of [1, 0.68, 0.34]) {
          const Lp = [];
          for (const qt of top) { const xp = qt.x * s, zp = qt.z * s; Lp.push(B.vert(L(xp, topY(xp, zp), zp), Ld(topN(xp, zp)), [u(xp), vRaw(zp)])); }
          loopsT.push(Lp);
        }
        B.loops("keys", sideIds[2], loopsT[0].map((id) => id));
        B.loops("keys", loopsT[0], loopsT[1]); B.loops("keys", loopsT[1], loopsT[2]);
        B.fan("keys", B.vert(L(0, topY(0, 0), 0), Ld(topN(0, 0)), [u(0), vRaw(0)]), loopsT[2]);
        // pick box (local AABB over this cap's vertices)
        const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        for (let t = first; t < capList.length; t++) { const p = B.p(capList[t]); for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p[a]); hi[a] = Math.max(hi[a], p[a]); } }
        const kk = { i: keys.length, code, key, shiftKey: shiftKey || null, label: label0 != null ? label0 : (shiftKey && /^[a-z]$/.test(key) ? shiftKey : key), row: r, col: c, w, group,
          firstLocal: first, countLocal: capList.length - first, center: L(0, topY(0, 0), 0), pick: { lo, hi }, cellPx: cell, hb, db };
        keys.push(kk); byCode[code] = kk.i; (byKey[key] = byKey[key] || []).push(kk.i);
      }
    }
    const atlasH = Math.pow(2, Math.ceil(Math.log2(ay + shelfH + pad)));
    // fix the cap uv v (atlas px → 0..1) now that the atlas height is known
    const mesh = B.build();
    const kp = mesh.parts.keys;
    const capVerts = new Set();
    for (let t = kp.first; t < kp.first + kp.count; t++) capVerts.add(mesh.idx[t]);
    for (const v of capVerts) {
      if (mesh.uv[2 * v] > 0 || mesh.uv[2 * v + 1] > 0) {
        // swatch uvs were stored in px for both coordinates; printed uvs had u normalised already
        if (mesh.uv[2 * v] > 1.0001) mesh.uv[2 * v] /= o.atlasW;
        mesh.uv[2 * v + 1] /= atlasH;
      }
    }
    for (const k of keys) {
      k.first = kp.first + k.firstLocal; k.count = k.countLocal; delete k.firstLocal; delete k.countLocal;
      k.cell = [k.cellPx[0] / o.atlasW, k.cellPx[1] / atlasH, k.cellPx[2] / o.atlasW, k.cellPx[3] / atlasH];
    }
    const pressDir = [0, -ca, -sa];
    mesh.keys = keys; mesh.byCode = byCode; mesh.byKey = byKey;
    mesh.pressDir = pressDir; mesh.travel = o.travel;
    mesh.keyPressMatrix = (i, amount, out) => {
      const M = out || new Float32Array(16), d = o.travel * clamp(amount || 0, 0, 1);
      M.fill(0); M[0] = M[5] = M[10] = M[15] = 1; M[12] = pressDir[0] * d; M[13] = pressDir[1] * d; M[14] = pressDir[2] * d;
      return M;
    };
    mesh.keyIndex = (e) => {
      if (e == null) return -1;
      if (typeof e === "string") return byCode[e] != null ? byCode[e] : byKey[e] ? byKey[e][0] : -1;
      if (e.code && byCode[e.code] != null) return byCode[e.code];
      const L = byKey[e.key] || byKey[(e.key || "").toLowerCase()];
      return L ? L[0] : -1;
    };
    mesh.atlas = { width: o.atlasW, height: atlasH, pxPerMM: o.pxPerMM };
    mesh.dims = { width: W, depth: D, hFront: o.hFront, hBack: o.hBack, plateAngle: alpha };
    mesh.keyArea = { lo: [-keyW / 2, 0, rowsZ0 + zOff], hi: [keyW / 2, mesh.bounds[1][1], rowsZ0 + zOff + keyD] };
    mesh.place = Object.assign({}, DEFAULT_PLACE.keyboard);
    mesh.materials = KB_MATERIALS;
    mesh.colors = KB_COLORS;
    mesh.orangeEsc = o.orangeEsc;
    return mesh;
  }
  const KB_MATERIALS = {
    case: { color: [0.624, 0.552, 0.392], rough: 0.42, spec: 0.05, metal: 0, mode: 0, note: "the computer's ivory ABS (MacChassis shell)" },
    plate: { color: [0.06, 0.056, 0.05], rough: 0.7, spec: 0.03, metal: 0, mode: 0, note: "dark plate between the caps" },
    feet: { color: [0.02, 0.02, 0.02], rough: 0.9, spec: 0.02, metal: 0, mode: 0, note: "rubber, under the case" },
    keys: { mode: 2, rect: [0, 0, 1, 1], rough: 0.46, spec: 0.05, texture: "keyboardAtlas(kb).canvas", note: "every cap; sides sample a plain swatch of their own cell, tops print the legend; ivory / grey / burnt-orange come from the atlas" },
  };

  /** Draw the legend atlas for a keyboard mesh. → { canvas, version }. Needs a DOM (or OffscreenCanvas). */
  function keyboardAtlas(kb, opts) {
    const o = Object.assign({ font: '"Helvetica Neue", Helvetica, Arial, sans-serif' }, opts || {});
    const W = kb.atlas.width, H = kb.atlas.height;
    const cv = typeof document !== "undefined" ? Object.assign(document.createElement("canvas"), { width: W, height: H })
      : typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(W, H) : null;
    if (!cv) return { canvas: null, version: 0 };
    const g = cv.getContext("2d"), C = kb.colors;
    g.fillStyle = C.ivory; g.fillRect(0, 0, W, H);
    const s = kb.atlas.pxPerMM;                                       // px per mm
    for (const k of kb.keys) {
      const [x0, y0, x1, y1] = k.cellPx, w = x1 - x0, h = y1 - y0;
      const bg = k.group === "esc" ? C.orange : k.group === "alpha" ? C.ivory : C.grey;
      g.fillStyle = bg; g.fillRect(x0 - 4, y0 - 4, w + 8, h + 8);
      // a faint concave shading so the dish reads even under flat light
      const gr = g.createLinearGradient(x0, 0, x1, 0);
      gr.addColorStop(0, "rgba(255,255,255,0.05)"); gr.addColorStop(0.5, "rgba(0,0,0,0.035)"); gr.addColorStop(1, "rgba(255,255,255,0.05)");
      g.fillStyle = gr; g.fillRect(x0, y0, w, h);
      g.fillStyle = k.group === "esc" ? C.legendOrange : C.legend;
      g.textBaseline = "middle";
      const lab = k.label;
      if (!lab) continue;
      if (k.shiftKey && !/^[A-Z]$/.test(k.label)) {                  // two-legend key: shifted above, base below
        g.font = `500 ${Math.round(3.5 * s)}px ${o.font}`; g.textAlign = "center";
        g.fillText(k.shiftKey, x0 + w / 2, y0 + h * 0.3);
        g.fillText(k.key, x0 + w / 2, y0 + h * 0.7);
      } else if (/^[A-Z0-9]$/.test(lab)) {                           // letters: one bold capital
        g.font = `500 ${Math.round(5.0 * s)}px ${o.font}`; g.textAlign = "center";
        g.fillText(lab, x0 + w / 2, y0 + h * 0.5);
      } else if (/^[\u2190-\u2193\u25C6]$/.test(lab)) {               // arrows / meta glyph
        g.font = `600 ${Math.round(4.6 * s)}px ${o.font}`; g.textAlign = "center";
        g.fillText(lab, x0 + w / 2, y0 + h * 0.52);
      } else {                                                         // modifiers: small, left
        const size = lab.length > 6 ? 2.6 : 3.0;
        g.font = `500 ${Math.round(size * s)}px ${o.font}`;
        g.textAlign = k.w > 1.2 ? "left" : "center";
        g.fillText(lab, k.w > 1.2 ? x0 + 1.4 * s : x0 + w / 2, y0 + h * 0.5);
      }
    }
    return { canvas: cv, version: 1 };
  }

  /**
   * Draw runs for the keyboard caps: one run per stretch of unpressed keys, one per pressed key.
   * press: Float32Array/array (one amount per key, 0 = up); out: Int32Array(3 · (2·pressedCount + 1))
   * or larger. Fills [first, count, keyIndex (−1 = a run of unpressed keys)] triples; returns the
   * number of runs. Allocation-free.
   */
  function keyRuns(kb, press, out) {
    const K = kb.keys, kp = kb.parts.keys;
    let n = 0, runStart = kp.first;
    for (let i = 0; i < K.length; i++) {
      if (press[i] > 0) {
        if (K[i].first > runStart) { out[3 * n] = runStart; out[3 * n + 1] = K[i].first - runStart; out[3 * n + 2] = -1; n++; }
        out[3 * n] = K[i].first; out[3 * n + 1] = K[i].count; out[3 * n + 2] = i; n++;
        runStart = K[i].first + K[i].count;
      }
    }
    const end = kp.first + kp.count;
    if (end > runStart) { out[3 * n] = runStart; out[3 * n + 1] = end - runStart; out[3 * n + 2] = -1; n++; }
    return n;
  }

  /* =====================================================================
   * 2. Mouse
   * ===================================================================== */
  /**
   * mouse(opts) → mesh + { dims:{hx, hz, height}, footprint:{hx, hz} (incl. the cable boot),
   *   cableExit:{p:[x,y,z], dir:[0,0,−1]} (local), hinge:{y, z}, buttonMatrix(which 'left'|'right',
   *   amount 0..1, out?) (local rotation about the hinge; the front edge dips ≈ 1 mm),
   *   pick:{ body, left, right } (local AABBs), materials }
   * Parts: body, buttonL, buttonR, seam, base, boot.  The cable leaves the front (−z).
   */
  function mouse(opts) {
    const o = Object.assign({ hx: 31 * MM, hz: 52 * MM, height: 34 * MM, skirt: 9 * MM, k: 3.4, split: -0.2, gap: 0.035, grid: 22 }, opts || {});
    const B = Builder(["body", "buttonL", "buttonR", "seam", "base", "boot"]);
    const A = o.hx, Bz = o.hz, Hd = o.height - o.skirt;
    // square grid (s, t) ∈ [−1, 1]² → superellipse disc (radial squircle mapping); t = −1 is the front.
    const lines = (extra) => { const L = []; for (let i = 0; i <= o.grid; i++) L.push(-1 + (2 * i) / o.grid); for (const e of extra) L.push(e); return [...new Set(L.map((v) => +v.toFixed(6)))].sort((a, b) => a - b); };
    const S = lines([-o.gap, o.gap, 0]), T = lines([o.split - o.gap, o.split + o.gap]);
    // elliptical grid mapping (square → disc, smooth everywhere), then the disc → the superellipse
    const map = (s, t) => {
      const dx = s * Math.sqrt(Math.max(0, 1 - (t * t) / 2)), dz = t * Math.sqrt(Math.max(0, 1 - (s * s) / 2));
      const r = Math.min(1, Math.hypot(dx, dz));
      let px = 0, pz = 0;
      if (r > 1e-9) {
        const c = dx / r, sn = dz / r, rho = Math.pow(Math.pow(Math.abs(c), o.k) + Math.pow(Math.abs(sn), o.k), 1 / o.k);
        px = (A * r * c) / rho; pz = (Bz * r * sn) / rho;
      }
      const prof = Math.pow(Math.max(0, 1 - Math.pow(r, 7)), 0.3);
      const slope = 0.9 + 0.1 * (pz / Bz);                         // a touch higher under the palm (+z)
      return [px, o.skirt + Hd * prof * slope, pz];
    };
    const grid = T.map((t) => S.map((s) => {
      const p = map(s, t), e = 1e-4;
      const ps = map(Math.min(1, s + e), t), ms = map(Math.max(-1, s - e), t), pt = map(s, Math.min(1, t + e)), mt = map(s, Math.max(-1, t - e));
      let n = cross3([pt[0] - mt[0], pt[1] - mt[1], pt[2] - mt[2]], [ps[0] - ms[0], ps[1] - ms[1], ps[2] - ms[2]]);
      if (n[1] < 0) n = n.map((v) => -v);
      if (Math.hypot(...n) < 1e-12) n = [0, 1, 0];
      return B.vert(p, n, [(s + 1) / 2, (t + 1) / 2]);
    }));
    for (let j = 0; j < T.length - 1; j++) for (let i = 0; i < S.length - 1; i++) {
      const sc = (S[i] + S[i + 1]) / 2, tc = (T[j] + T[j + 1]) / 2;
      let part = "body";
      const inSplitRow = tc > o.split - o.gap && tc < o.split + o.gap;
      if (tc < o.split - o.gap) part = Math.abs(sc) < o.gap ? "seam" : sc < 0 ? "buttonL" : "buttonR";
      else if (inSplitRow && Math.abs(sc) < 0.97) part = "seam";
      B.quad(part, grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]);
    }
    // the rim of the grid (r = 1, at the skirt height) → skirt down to the base
    const rim = [];
    for (let i = 0; i < S.length - 1; i++) rim.push(grid[0][i]);
    for (let j = 0; j < T.length - 1; j++) rim.push(grid[j][S.length - 1]);
    for (let i = S.length - 1; i > 0; i--) rim.push(grid[T.length - 1][i]);
    for (let j = T.length - 1; j > 0; j--) rim.push(grid[j][0]);
    const rimP = rim.map((id) => B.p(id));
    const out = (p) => norm3([p[0] / (A * A), 0, p[2] / (Bz * Bz)]);
    const k0 = rimP.map((p) => B.vert(p, out(p))), k1 = rimP.map((p) => B.vert([p[0] * 0.985, 0.006, p[2] * 0.985], out(p)));
    B.loops("body", k0, k1);
    const k2 = rimP.map((p) => B.vert([p[0] * 0.985, 0.006, p[2] * 0.985], out(p))), k3 = rimP.map((p) => B.vert([p[0] * 0.95, 0.0005, p[2] * 0.95], out(p)));
    B.loops("base", k2, k3);
    B.fan("base", B.vert([0, 0.0005, 0], [0, -1, 0]), rimP.map((p) => B.vert([p[0] * 0.95, 0.0005, p[2] * 0.95], [0, -1, 0])));
    // cable boot (strain relief) at the front
    const exitY = o.skirt * 0.55;
    tube(B, "boot", [[0, exitY, -Bz + 0.004], [0, exitY, -Bz - 0.012], [0, exitY - 0.0015, -Bz - 0.026]], 0.0085, 10, true);
    const mesh = B.build();
    const hingeZ = Bz * (o.split + o.gap) * 0.98, hingeY = map(0, o.split + o.gap)[1];
    const Rm = (amount, sign, out) => {
      const M = out || new Float32Array(16), a = -0.032 * clamp(amount || 0, 0, 1), c = Math.cos(a), s = Math.sin(a);
      M.fill(0); M[15] = 1; M[0] = 1; M[5] = c; M[6] = s; M[9] = -s; M[10] = c;
      M[13] = hingeY - (c * hingeY - s * hingeZ); M[14] = hingeZ - (s * hingeY + c * hingeZ);
      return M;
    };
    mesh.buttonMatrix = (which, amount, out) => Rm(amount, which === "right" ? 1 : -1, out);
    mesh.hinge = { y: hingeY, z: hingeZ };
    mesh.dims = { hx: A, hz: Bz, height: o.height };
    mesh.footprint = { hx: A + 0.004, hz: Bz + 0.02 };
    mesh.cableExit = { p: [0, exitY - 0.0015, -Bz - 0.026], dir: [0, 0, -1] };
    const bb = mesh.bounds;
    mesh.pick = {
      body: { lo: bb[0].slice(), hi: bb[1].slice() },
      left: { lo: [-A, o.skirt, -Bz], hi: [-o.gap * A, o.height + 0.004, hingeZ] },
      right: { lo: [o.gap * A, o.skirt, -Bz], hi: [A, o.height + 0.004, hingeZ] },
    };
    mesh.place = Object.assign({}, DEFAULT_PLACE.mouse);
    mesh.materials = MOUSE_MATERIALS;
    return mesh;
  }
  const MOUSE_MATERIALS = {
    body: { color: [0.624, 0.552, 0.392], rough: 0.42, spec: 0.05, metal: 0, mode: 0, note: "ivory ABS" },
    buttonL: { color: [0.62, 0.55, 0.39], rough: 0.38, spec: 0.055, metal: 0, mode: 0, note: "draw with mouseM · buttonMatrix('left', p)" },
    buttonR: { color: [0.62, 0.55, 0.39], rough: 0.38, spec: 0.055, metal: 0, mode: 0, note: "draw with mouseM · buttonMatrix('right', p)" },
    seam: { color: [0.16, 0.14, 0.1], rough: 0.7, spec: 0.02, metal: 0, mode: 0, note: "the parting grooves round the buttons" },
    base: { color: [0.05, 0.048, 0.045], rough: 0.8, spec: 0.03, metal: 0, mode: 0, note: "dark underside / glide" },
    boot: { color: [0.55, 0.49, 0.35], rough: 0.6, spec: 0.03, metal: 0, mode: 0, note: "strain relief, matches the cable" },
  };

  /**
   * constrainMouse(cur {x,z,a}, want {x,z}, obstacles [{x,z,hx,hz,a}] (world footprints: centre,
   * half sizes, yaw as m4.pose), bounds {x0,x1,z0,z1} (the usable desk), foot {hx,hz}, out?) →
   * out {x, z, a, blocked}. Slides toward `want` in short steps, pushing out of every obstacle
   * (2-D OBB separating axes, minimum translation) and staying on the desk. Allocation-free when
   * `out` is given.
   */
  const _ax = new Float64Array(8);
  function constrainMouse(cur, want, obstacles, bounds, foot, out) {
    out = out || { x: 0, z: 0, a: 0, blocked: false };
    let x = cur.x, z = cur.z; const a = cur.a || 0;
    out.blocked = false;
    const dx = want.x - x, dz = want.z - z, dist = Math.hypot(dx, dz), steps = Math.max(1, Math.ceil(dist / 0.015));
    const ca = Math.cos(a), sa = Math.sin(a);
    for (let s = 0; s < steps; s++) {
      x += dx / steps; z += dz / steps;
      for (let it = 0; it < 3; it++) {
        let moved = false;
        for (let k = 0; k < (obstacles ? obstacles.length : 0); k++) {
          const ob = obstacles[k], cb = Math.cos(ob.a || 0), sb = Math.sin(ob.a || 0);
          // axes (pose yaw: local x → (cos, −sin), local z → (sin, cos) in world (x, z))
          _ax[0] = ca; _ax[1] = -sa; _ax[2] = sa; _ax[3] = ca; _ax[4] = cb; _ax[5] = -sb; _ax[6] = sb; _ax[7] = cb;
          let best = Infinity, bx = 0, bz = 0;
          const cx = ob.x - x, cz = ob.z - z;
          for (let q = 0; q < 4; q++) {
            const ux = _ax[2 * q], uz = _ax[2 * q + 1];
            const ra = foot.hx * Math.abs(ux * ca - uz * sa) + foot.hz * Math.abs(ux * sa + uz * ca);
            const rb = ob.hx * Math.abs(ux * cb - uz * sb) + ob.hz * Math.abs(ux * sb + uz * cb);
            const d = cx * ux + cz * uz, pen = ra + rb - Math.abs(d);
            if (pen <= 0) { best = -1; break; }
            if (pen < best) { best = pen; const sg = d > 0 ? -1 : 1; bx = ux * pen * sg; bz = uz * pen * sg; }
          }
          if (best > 0 && best < Infinity) { x += bx * 1.001; z += bz * 1.001; moved = true; out.blocked = true; }
        }
        if (!moved) break;
      }
      if (bounds) {
        const ex = foot.hx * Math.abs(ca) + foot.hz * Math.abs(sa), ez = foot.hx * Math.abs(sa) + foot.hz * Math.abs(ca);
        const nx = clamp(x, bounds.x0 + ex, bounds.x1 - ex), nz = clamp(z, bounds.z0 + ez, bounds.z1 - ez);
        if (nx !== x || nz !== z) out.blocked = true;
        x = nx; z = nz;
      }
    }
    out.x = x; out.z = z; out.a = a;
    return out;
  }

  /* =====================================================================
   * 3. Cable (mouse → computer), re-solved and re-meshed in place
   * ===================================================================== */
  /**
   * cable(opts) → mesh (world coordinates; draw with an identity model matrix) + {
   *   update(spec) → mesh.version (bumps; re-upload pos + nor with bufferSubData),
   *   centre: Float32Array(3·samples) (the solved centre line), length (solved), materials }
   * spec: { start:[x,y,z], startDir:[x,y,z] (leaving the mouse), end:[x,y,z], endDir:[x,y,z] (into
   *   the computer), length? (cable length, default 1.25 × the end-to-end distance + 0.3),
   *   obstacles?: [{x,z,hx,hz,a}] world footprints, margin?, side? (+1 / −1: which way spare
   *   cable bows) }
   * opts: { samples = 72, sides = 7, radius = 2.2 mm, nodes = 22 }
   */
  function cable(opts) {
    const o = Object.assign({ samples: 72, sides: 7, radius: 2.2 * MM, nodes: 22 }, opts || {});
    const NS = o.samples, SD = o.sides, K = o.nodes, R = o.radius;
    const pos = new Float32Array(NS * SD * 3), nor = new Float32Array(NS * SD * 3), uv = new Float32Array(NS * SD * 2);
    const idx = new Uint32Array((NS - 1) * SD * 6);
    let q = 0;
    for (let i = 0; i < NS - 1; i++) for (let k = 0; k < SD; k++) {
      const a = i * SD + k, b = i * SD + ((k + 1) % SD), c = a + SD, d = b + SD;
      idx[q++] = a; idx[q++] = b; idx[q++] = c; idx[q++] = b; idx[q++] = d; idx[q++] = c;
    }
    for (let i = 0; i < NS; i++) for (let k = 0; k < SD; k++) { uv[2 * (i * SD + k)] = k / SD; uv[2 * (i * SD + k) + 1] = i / (NS - 1); }
    const parts = [{ name: "cable", first: 0, count: idx.length }]; parts.cable = parts[0];
    const nx = new Float64Array(K), nz = new Float64Array(K), ny = new Float64Array(K), bx = new Float64Array(K), bz = new Float64Array(K);
    const cx = new Float32Array(NS * 3);
    const mesh = { pos, nor, uv, idx, parts, version: 0, centre: cx, length: 0, materials: CABLE_MATERIALS };
    const polyLen = (amp, sx, sz, sg) => {
      let L = 0, px = 0, pz = 0;
      for (let i = 0; i < K; i++) {
        const u = i / (K - 1), w = Math.sin(Math.PI * u);
        const x = bx[i] + sx * amp * w * sg, z = bz[i] + sz * amp * w * sg;
        if (i) L += Math.hypot(x - px, z - pz);
        px = x; pz = z;
      }
      return L;
    };
    mesh.update = (spec) => {
      const s0 = spec.start, d0 = spec.startDir, e0 = spec.end, d1 = spec.endDir, margin = spec.margin != null ? spec.margin : 0.025;
      const lead = 0.05;
      const ax = s0[0] + d0[0] * lead, az = s0[2] + d0[2] * lead, ex = e0[0] - d1[0] * lead, ez = e0[2] - d1[2] * lead;
      const span = Math.hypot(ex - ax, ez - az);
      // base curve: Hermite from the mouse lead point to the computer lead point
      const ta = span * 1.1, tx0 = d0[0] * ta, tz0 = d0[2] * ta, tx1 = d1[0] * ta, tz1 = d1[2] * ta;
      for (let i = 0; i < K; i++) {
        const u = i / (K - 1), u2 = u * u, u3 = u2 * u;
        const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
        bx[i] = h00 * ax + h10 * tx0 + h01 * ex + h11 * tx1; bz[i] = h00 * az + h10 * tz0 + h01 * ez + h11 * tz1;
      }
      // slack: bow the middle sideways until the cable (lead + body + lead) has its length
      const Lwant = Math.max(0, (spec.length || 1.25 * Math.hypot(e0[0] - s0[0], e0[2] - s0[2]) + 0.3) - 2 * lead);
      const sxp = -(ez - az) / (span || 1), szp = (ex - ax) / (span || 1), sg = spec.side || 1;
      let amp = 0;
      if (polyLen(0, sxp, szp, sg) < Lwant) { let lo = 0, hi = 2; for (let it = 0; it < 24; it++) { const m = (lo + hi) / 2; if (polyLen(m, sxp, szp, sg) < Lwant) lo = m; else hi = m; } amp = lo; }
      for (let i = 0; i < K; i++) { const w = Math.sin(Math.PI * i / (K - 1)); nx[i] = bx[i] + sxp * amp * w * sg; nz[i] = bz[i] + szp * amp * w * sg; }
      // keep clear of obstacles: push interior nodes out of every (expanded) footprint, smooth, repeat
      const obs = spec.obstacles || [];
      for (let pass = 0; pass < 4; pass++) {
        for (let i = 1; i < K - 1; i++) for (let k = 0; k < obs.length; k++) {
          const ob = obs[k], c = Math.cos(ob.a || 0), s = Math.sin(ob.a || 0);
          const dx = nx[i] - ob.x, dz = nz[i] - ob.z;
          const lx = c * dx - s * dz, lz = s * dx + c * dz;           // into the box frame (pose yaw)
          const hx = ob.hx + margin, hz = ob.hz + margin;
          if (Math.abs(lx) < hx && Math.abs(lz) < hz) {
            let px = lx, pz = lz;
            if (hx - Math.abs(lx) < hz - Math.abs(lz)) px = Math.sign(lx || 1) * hx; else pz = Math.sign(lz || 1) * hz;
            nx[i] = ob.x + c * px + s * pz; nz[i] = ob.z - s * px + c * pz;
          }
        }
        if (pass < 3) for (let i = 1; i < K - 1; i++) { nx[i] = 0.5 * nx[i] + 0.25 * (nx[i - 1] + nx[i + 1]); nz[i] = 0.5 * nz[i] + 0.25 * (nz[i - 1] + nz[i + 1]); }
      }
      // heights: on the desk, rising to the two ends
      for (let i = 0; i < K; i++) ny[i] = R;
      // resample: start → lead → nodes → lead → end with Catmull-Rom over the node chain
      const total = K + 2;
      const P = (j, out3) => {
        if (j <= 0) { out3[0] = s0[0]; out3[1] = s0[1]; out3[2] = s0[2]; }
        else if (j >= total - 1) { out3[0] = e0[0]; out3[1] = e0[1]; out3[2] = e0[2]; }
        else { out3[0] = nx[j - 1]; out3[1] = ny[j - 1]; out3[2] = nz[j - 1]; }
        return out3;
      };
      const p0 = [0, 0, 0], p1 = [0, 0, 0], p2 = [0, 0, 0], p3 = [0, 0, 0];
      let L = 0;
      for (let i = 0; i < NS; i++) {
        const f = (i / (NS - 1)) * (total - 1), j = Math.min(total - 2, Math.floor(f)), t = f - j;
        P(j - 1, p0); P(j, p1); P(j + 1, p2); P(j + 2, p3);
        const t2 = t * t, t3 = t2 * t;
        for (let c = 0; c < 3; c++) cx[3 * i + c] = 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3);
        // ends: blend the height from the plug / boot down to the desk over the first and last 12%
        const u = i / (NS - 1), wS = 1 - smooth(u / 0.12), wE = smooth((u - 0.88) / 0.12);
        cx[3 * i + 1] = R + (s0[1] - R) * wS + (e0[1] - R) * wE;
        if (i) L += Math.hypot(cx[3 * i] - cx[3 * i - 3], cx[3 * i + 1] - cx[3 * i - 2], cx[3 * i + 2] - cx[3 * i - 1]);
      }
      mesh.length = L;
      // rings with parallel-transported frames (no allocation)
      let fnx = 0, fny = 1, fnz = 0;
      for (let i = 0; i < NS; i++) {
        const a = Math.max(0, i - 1), b = Math.min(NS - 1, i + 1);
        let tx = cx[3 * b] - cx[3 * a], ty = cx[3 * b + 1] - cx[3 * a + 1], tz = cx[3 * b + 2] - cx[3 * a + 2];
        const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
        if (i === 0) { fnx = 0; fny = 1; fnz = 0; if (Math.abs(ty) > 0.9) { fnx = 1; fny = 0; } }
        const d = fnx * tx + fny * ty + fnz * tz; fnx -= d * tx; fny -= d * ty; fnz -= d * tz;
        const nl = Math.hypot(fnx, fny, fnz) || 1; fnx /= nl; fny /= nl; fnz /= nl;
        const gx = ty * fnz - tz * fny, gy = tz * fnx - tx * fnz, gz = tx * fny - ty * fnx;
        for (let k = 0; k < SD; k++) {
          const ang = (2 * Math.PI * k) / SD, c = Math.cos(ang), s = Math.sin(ang);
          const mx = fnx * c + gx * s, my = fny * c + gy * s, mz = fnz * c + gz * s, v = 3 * (i * SD + k);
          nor[v] = mx; nor[v + 1] = my; nor[v + 2] = mz;
          pos[v] = cx[3 * i] + R * mx; pos[v + 1] = cx[3 * i + 1] + R * my; pos[v + 2] = cx[3 * i + 2] + R * mz;
        }
      }
      mesh.version++;
      return mesh.version;
    };
    // Winding: ring index k turns from n toward g = t × n, so (a, b, c) = (ring i k, ring i k+1,
    // ring i+1 k) has normal g × t = n: outward.
    return mesh;
  }
  const CABLE_MATERIALS = { cable: { color: [0.55, 0.49, 0.35], rough: 0.6, spec: 0.03, metal: 0, mode: 0, note: "ivory-grey PVC, a shade darker than the mouse" } };

  /* =====================================================================
   * 4. Edison lamp
   * ===================================================================== */
  /**
   * lamp(opts) → mesh + {
   *   anchors: { light:[x,y,z] (filament centre, the warm point light), bulb:{c:[x,y,z], r, h},
   *              switch:{p:[x,y,z], axis:[1,0,0]}, cableExit:[x,y,z], top },
   *   light: { position:[x,y,z] (local), color:[r,g,b] (linear, ≈2200 K), intensity, range },
   *   switchMatrix(angle, out?) (local rotation of the knob about its own axis; draw part `switch`
   *   with lampM · switchMatrix(a)), SWITCH_STEP (rad per click),
   *   pick: { switch, bulb, lamp } (local AABBs), footprint:{hx, hz}, emit:{filament, glass, glow},
   *   materials }
   * Parts: base, flange, pipe, socket, switch, bulbGlass (transparent: acrylic/glass mode, draw last,
   *   back faces then front faces, no depth writes), stem (glass), leads, filament (emissive), cable.
   */
  function lamp(opts) {
    const o = Object.assign({ segs: 36, base: { w: 110 * MM, d: 110 * MM, h: 28 * MM } }, opts || {});
    const B = Builder(["base", "flange", "pipe", "socket", "switch", "leads", "filament", "stem", "bulbGlass", "cable"]);
    const bw = o.base.w / 2, bd = o.base.d / 2, bh = o.base.h;
    /* base: low square wood block, softly rounded vertical edges, a small top chamfer */
    {
      const L = rrect(bw, bd, 6 * MM, 4), ch = 2.2 * MM;
      const a = L.map((q) => B.vert([q.x, 0, q.z], [q.nx, 0, q.nz], [q.x + q.z, 0])), b2 = L.map((q) => B.vert([q.x, bh - ch, q.z], [q.nx, 0, q.nz], [q.x + q.z, bh - ch]));
      const c = L.map((q) => B.vert([q.x - ch * q.nx, bh, q.z - ch * q.nz], [q.nx * 0.6, 0.8, q.nz * 0.6], [q.x + q.z, bh]));
      B.loops("base", a, b2); B.loops("base", b2, c);
      const top = L.map((q) => B.vert([q.x - ch * q.nx, bh, q.z - ch * q.nz], [0, 1, 0], [q.x - ch * q.nx, q.z - ch * q.nz]));
      B.fan("base", B.vert([0, bh, 0], [0, 1, 0], [0, 0]), top);
      B.fan("base", B.vert([0, 0, 0], [0, -1, 0]), L.map((q) => B.vert([q.x, 0, q.z], [0, -1, 0])));
    }
    let y = bh;
    /* flange: black iron floor flange with four screw heads */
    const fr = 34 * MM, fh = 7 * MM;
    revolve(B, "flange", [{ r: fr, y: y, nr: 1, ny: 0 }, { r: fr, y: y + fh * 0.45, nr: 1, ny: 0 }, { r: fr * 0.9, y: y + fh * 0.6, nr: 0.4, ny: 0.9 }, { r: 15 * MM, y: y + fh * 0.75, nr: 0.15, ny: 1 }, { r: 13.5 * MM, y: y + fh, nr: 0.1, ny: 1 }], o.segs, { capTop: true });
    for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + (i * Math.PI) / 2; revolve(B, "flange", [{ r: 3.2 * MM, y: y + fh * 0.55, nr: 1, ny: 0 }, { r: 2.6 * MM, y: y + fh * 0.55 + 1.6 * MM, nr: 0.5, ny: 0.8 }], 10, { cx: 26 * MM * Math.cos(a), cz: 26 * MM * Math.sin(a), capTop: true }); }
    y += fh;
    /* pipe nipple with a hex collar */
    const pr = 10.5 * MM;
    revolve(B, "pipe", [{ r: pr, y: y - 1 * MM, nr: 1, ny: 0 }, { r: pr, y: y + 14 * MM, nr: 1, ny: 0 }], 24);
    revolve(B, "pipe", [{ r: 14 * MM, y: y + 4 * MM, nr: 1, ny: 0 }, { r: 14 * MM, y: y + 10 * MM, nr: 1, ny: 0 }], 6, { capTop: true, capBottom: true });
    y += 14 * MM;
    /* socket: dark brass, a cup with two rolled rings and a shoulder */
    const sr = 20 * MM, sh = 58 * MM, y0 = y;
    const sp = [];
    const ringAt = (yy, rr) => { sp.push({ r: sr, y: yy - 2.2 * MM, nr: 1, ny: 0 }, { r: rr, y: yy - 1 * MM, nr: 0.7, ny: -0.7 }, { r: rr, y: yy + 1 * MM, nr: 0.7, ny: 0.7 }, { r: sr, y: yy + 2.2 * MM, nr: 1, ny: 0 }); };
    sp.push({ r: 9 * MM, y: y0, nr: 0, ny: -1 }, { r: sr - 3 * MM, y: y0 + 0.5 * MM, nr: 0.3, ny: -0.95 }, { r: sr, y: y0 + 4 * MM, nr: 1, ny: 0 });
    ringAt(y0 + 14 * MM, sr + 1.6 * MM);
    ringAt(y0 + 34 * MM, sr + 1.6 * MM);
    sp.push({ r: sr, y: y0 + sh - 6 * MM, nr: 1, ny: 0 }, { r: sr + 1.2 * MM, y: y0 + sh - 4 * MM, nr: 0.8, ny: 0.5 }, { r: sr - 1 * MM, y: y0 + sh, nr: 0.2, ny: 1 }, { r: 14.5 * MM, y: y0 + sh, nr: 0, ny: 1 });
    revolve(B, "socket", sp, o.segs, { capBottom: true });
    y = y0 + sh;
    /* rotary switch: a short brass shaft and a knurled knob on the +x side of the socket */
    const swY = y0 + 24 * MM, swX0 = sr, swLen = 12 * MM, kr = 7.5 * MM, kl = 7 * MM;
    {
      const ring = (x, r, n, ridges) => { const L = []; for (let i = 0; i < n; i++) { const a = (2 * Math.PI * i) / n, rr = r * (ridges ? 1 + 0.06 * (i % 2 ? -1 : 1) : 1); L.push([x, swY + rr * Math.cos(a), rr * Math.sin(a), Math.cos(a), Math.sin(a)]); } return L; };
      const mk = (L, nxv) => L.map(([x, yy, z, cy, cz]) => B.vert([x, yy, z], [nxv, cy, cz]));
      const shaft0 = mk(ring(swX0 - 1 * MM, 3 * MM, 12), 0), shaft1 = mk(ring(swX0 + swLen - kl, 3 * MM, 12), 0);
      B.loops("switch", shaft0, shaft1);
      const k0 = mk(ring(swX0 + swLen - kl, kr, 24, true), 0), k1 = mk(ring(swX0 + swLen - 1 * MM, kr, 24, true), 0);
      B.loops("switch", k0, k1);
      const k2 = ring(swX0 + swLen, kr - 1.2 * MM, 24, true).map(([x, yy, z]) => B.vert([x, yy, z], [1, 0, 0]));
      B.loops("switch", k1, k2.map((id) => id));
      B.fan("switch", B.vert([swX0 + swLen, swY, 0], [1, 0, 0]), k2);
      const kb = ring(swX0 + swLen - kl, kr, 24, true).map(([x, yy, z]) => B.vert([x, yy, z], [-1, 0, 0]));
      B.fan("switch", B.vert([swX0 + swLen - kl, swY, 0], [-1, 0, 0]), kb);
      // an index line on the knob face so its rotation reads
      B.quad("switch", B.vert([swX0 + swLen + 0.1 * MM, swY - 0.6 * MM, 0], [1, 0, 0]), B.vert([swX0 + swLen + 0.1 * MM, swY + 0.6 * MM, 0], [1, 0, 0]),
        B.vert([swX0 + swLen + 0.1 * MM, swY + 0.6 * MM, kr - 2 * MM], [1, 0, 0]), B.vert([swX0 + swLen + 0.1 * MM, swY - 0.6 * MM, kr - 2 * MM], [1, 0, 0]));
    }
    /* bulb: ST64 pear, clear glass (profile in mm from the neck) */
    const yb = y - 2 * MM;                                       // the glass neck sits in the socket
    const prof = [[0, 13.5], [6, 13.8], [16, 16.2], [30, 21.5], [46, 27], [62, 31], [76, 32], [88, 31.2], [100, 28], [110, 22.5], [118, 15], [123, 8], [125.6, 3.2], [126.4, 1.6], [129.5, 1.4], [131, 0]];
    const cr = (P, t) => {   // Catmull-Rom through the profile (t over segments)
      const n = P.length, i = Math.min(n - 2, Math.floor(t)), f = t - i;
      const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(n - 1, i + 2)], f2 = f * f, f3 = f2 * f;
      return [0, 1].map((k) => 0.5 * (2 * b[k] + (-a[k] + c[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f2 + (-a[k] + 3 * b[k] - 3 * c[k] + d[k]) * f3));
    };
    const bp = [];
    const steps = 4 * (prof.length - 1);
    for (let i = 0; i <= steps; i++) { const t = (i / steps) * (prof.length - 1); bp.push(cr(prof, t)); }
    const gp = bp.map((p, i) => {
      const a = bp[Math.max(0, i - 1)], b2 = bp[Math.min(bp.length - 1, i + 1)], dy = b2[0] - a[0], dr = b2[1] - a[1];
      const l = Math.hypot(dy, dr) || 1;
      return { r: Math.max(0, p[1]) * MM, y: yb + p[0] * MM, nr: dy / l, ny: -dr / l, v: i / (bp.length - 1) };
    });
    gp[gp.length - 1].nr = 0; gp[gp.length - 1].ny = 1;
    revolve(B, "bulbGlass", gp, o.segs + 4);
    const bulbTop = yb + 131 * MM, bulbC = [0, yb + 76 * MM, 0];
    /* stem: a glass press rising from the neck, two leads, and the squirrel-cage filament */
    revolve(B, "stem", [{ r: 7 * MM, y: yb + 2 * MM, nr: 1, ny: 0 }, { r: 3.4 * MM, y: yb + 18 * MM, nr: 1, ny: 0.2 }, { r: 2.4 * MM, y: yb + 44 * MM, nr: 1, ny: 0 }, { r: 2.6 * MM, y: yb + 46 * MM, nr: 0.3, ny: 1 }], 14, { capTop: true });
    const fy0 = yb + 52 * MM, fy1 = yb + 98 * MM, fR0 = 6.5 * MM, fR1 = 11.5 * MM, strands = 8;
    const lead = (a, yTop) => [[2.0 * MM * Math.cos(a), yb + 40 * MM, 2.0 * MM * Math.sin(a)], [fR0 * Math.cos(a), fy0 - 4 * MM, fR0 * Math.sin(a)], [fR0 * Math.cos(a), yTop, fR0 * Math.sin(a)]];
    tube(B, "leads", lead(0.3, fy0), 0.42 * MM, 5);
    tube(B, "leads", lead(0.3 + Math.PI, fy0), 0.42 * MM, 5);
    tube(B, "leads", [[0, yb + 44 * MM, 0], [0, fy1 + 3 * MM, 0]], 0.42 * MM, 5);                 // centre support
    for (let i = 0; i < strands; i++) {                          // support spokes at the top
      const a = (2 * Math.PI * (i + 0.5)) / strands;
      tube(B, "leads", [[0, fy1 + 3 * MM, 0], [fR1 * Math.cos(a), fy1, fR1 * Math.sin(a)]], 0.3 * MM, 4);
    }
    for (let i = 0; i < strands; i++) {                          // the glowing strands: V hairpins between the rings
      const a0 = (2 * Math.PI * i) / strands, a1 = (2 * Math.PI * (i + 0.5)) / strands, a2 = (2 * Math.PI * (i + 1)) / strands;
      const pts = [];
      const seg = (aA, rA, yA, aB, rB, yB) => { for (let k = 0; k <= 10; k++) { const t = k / 10, a = aA + (aB - aA) * t, r = rA + (rB - rA) * t, yy = yA + (yB - yA) * t + 0.8 * MM * Math.sin(Math.PI * t); pts.push([r * Math.cos(a), yy, r * Math.sin(a)]); } };
      seg(a0, fR0, fy0, a1, fR1, fy1); pts.pop(); seg(a1, fR1, fy1, a2, fR0, fy0);
      tube(B, "filament", pts, 0.55 * MM, 5);
    }
    /* cable: black fabric flex leaving the back of the base, running off to the rear */
    const cy = 8 * MM;
    const cpts = [];
    for (let i = 0; i <= 24; i++) { const t = i / 24; cpts.push([-0.06 * Math.sin(Math.PI * t * 0.9) - 0.02 * t, cy * (1 - smooth(t * 4)) + 2.6 * MM * smooth(t * 4), -bd - 0.002 - 0.55 * t]); }
    tube(B, "cable", cpts, 2.6 * MM, 7, true);
    const mesh = B.build();
    const lightP = [0, (fy0 + fy1) / 2, 0];
    const swAxisP = [swX0 + swLen - kl / 2, swY, 0];
    mesh.anchors = {
      light: lightP, bulb: { c: bulbC, r: 32 * MM, h: 131 * MM, neck: [0, yb, 0] },
      switch: { p: swAxisP, axis: [1, 0, 0] }, cableExit: [0, cy, -bd], top: bulbTop,
    };
    mesh.light = { position: lightP, color: [1.0, 0.56, 0.22], intensity: 1.6, range: 1.8, note: "≈2200 K Edison: warm point light at the filament centre; falloff 1/(1 + (d/0.45)²), zero by range" };
    mesh.emit = { filament: [3.2, 1.45, 0.42], glass: [0.16, 0.075, 0.022], glow: [1.0, 0.56, 0.22] };
    mesh.SWITCH_STEP = Math.PI / 2;
    mesh.switchMatrix = (angle, out) => {
      const M = out || new Float32Array(16), c = Math.cos(angle || 0), s = Math.sin(angle || 0), py = swAxisP[1], pz = swAxisP[2];
      M.fill(0); M[15] = 1; M[0] = 1; M[5] = c; M[6] = s; M[9] = -s; M[10] = c;
      M[13] = py - (c * py - s * pz); M[14] = pz - (s * py + c * pz);
      return M;
    };
    mesh.pick = {
      switch: { lo: [swX0 - 2 * MM, swY - kr - 9 * MM, -kr - 9 * MM], hi: [swX0 + swLen + 12 * MM, swY + kr + 9 * MM, kr + 9 * MM] },   // padded: easy to hit
      bulb: { lo: [-33 * MM, yb, -33 * MM], hi: [33 * MM, bulbTop, 33 * MM] },
      lamp: { lo: mesh.bounds[0].slice(), hi: [mesh.bounds[1][0], bulbTop, mesh.bounds[1][2]] },
    };
    mesh.footprint = { hx: bw, hz: bd };
    mesh.place = Object.assign({}, DEFAULT_PLACE.lamp);
    mesh.materials = LAMP_MATERIALS;
    return mesh;
  }
  const LAMP_MATERIALS = {
    base: { color: [0.17, 0.075, 0.028], rough: 0.55, spec: 0.04, metal: 0, mode: 0, note: "warm stained pine/walnut block (uv: planar mm-ish for a grain map)" },
    flange: { color: [0.03, 0.03, 0.032], rough: 0.45, spec: 0.08, metal: 0.6, mode: 0, note: "black iron floor flange + screw heads" },
    pipe: { color: [0.035, 0.034, 0.033], rough: 0.4, spec: 0.08, metal: 0.6, mode: 0, note: "black iron nipple and hex collar" },
    socket: { color: [0.21, 0.135, 0.055], rough: 0.34, spec: 0.5, metal: 1, mode: 0, note: "dark antique brass" },
    switch: { color: [0.25, 0.165, 0.07], rough: 0.3, spec: 0.5, metal: 1, mode: 0, note: "brass knurled knob; draw with lampM · switchMatrix(angle)" },
    leads: { color: [0.25, 0.25, 0.26], rough: 0.4, spec: 0.3, metal: 1, mode: 0, emitOn: [0.25, 0.11, 0.03], note: "support wires; warm a little when lit" },
    filament: { color: [0.08, 0.05, 0.03], rough: 0.6, spec: 0.02, metal: 0, mode: 0, emitOn: [3.2, 1.45, 0.42], note: "emissive: emit = emitOn × lampOn (0 → dark tungsten); unlit core colour otherwise" },
    stem: { mode: 4, color: [0.9, 0.85, 0.75], alpha: 0.12, note: "glass press: acrylic/glass mode, drawn with the bulb glass" },
    bulbGlass: { mode: 4, color: [1.0, 0.86, 0.62], alpha: 0.05, emitOn: [0.16, 0.075, 0.022], note: "clear amber-tinted glass: acrylic mode 4 (or a glass mode), back faces then front faces, depthMask(false), drawn after opaque; add emitOn × lampOn so the glass catches the glow" },
    cable: { color: [0.018, 0.017, 0.016], rough: 0.92, spec: 0.02, metal: 0, mode: 0, note: "black braided fabric flex" },
  };

  /* =====================================================================
   * Helpers
   * ===================================================================== */
  /** Nearest ray hit against a list of local AABBs ({lo,hi} or {pick:{lo,hi}}). → { index, t } or null. */
  function rayBoxes(list, ro, rd) {
    let best = null;
    for (let i = 0; i < list.length; i++) {
      const b = list[i] && (list[i].pick || list[i]); if (!b || !b.lo) continue;
      let t0 = -Infinity, t1 = Infinity;
      for (let a = 0; a < 3; a++) {
        if (Math.abs(rd[a]) < 1e-12) { if (ro[a] < b.lo[a] || ro[a] > b.hi[a]) { t0 = Infinity; t1 = -Infinity; break; } continue; }
        let ta = (b.lo[a] - ro[a]) / rd[a], tb = (b.hi[a] - ro[a]) / rd[a];
        if (ta > tb) { const t = ta; ta = tb; tb = t; }
        t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
      }
      if (t0 <= t1 && t1 > 0 && isFinite(t0) && (!best || Math.max(t0, 0) < best.t)) best = { index: i, t: Math.max(t0, 0) };
    }
    return best;
  }

  // Default placements in the computer's frame (the chassis at the world origin): the keyboard
  // centred under the screen in front of the chassis, the mouse to its right, the lamp right of the
  // computer and a little back. Yaw as m4.pose. The integrator owns the saved layout.
  const DEFAULT_PLACE = {
    keyboard: { x: -0.27, z: 0.625, a: 0 },
    mouse: { x: 0.62, z: 0.64, a: 0.06 },
    lamp: { x: 1.02, z: -0.08, a: -1.8 },   // the rotary switch (local +x) turned toward the viewer
    cableEntry: { p: [0.3, 0.07, -0.32], dir: [-1, 0, 0] },   // where the mouse cable enters the chassis (right side, rear)
  };

  root.DeskHardware = {
    MM, U, KEYS_US, DEFAULT_PLACE,
    keyboard, keyboardAtlas, keyRuns,
    mouse, constrainMouse,
    cable,
    lamp,
    rayBoxes,
    materials: { keyboard: KB_MATERIALS, mouse: MOUSE_MATERIALS, cable: CABLE_MATERIALS, lamp: LAMP_MATERIALS },
  };
})(typeof window !== "undefined" ? window : globalThis);
