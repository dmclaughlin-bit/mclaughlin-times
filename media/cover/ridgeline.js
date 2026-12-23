// The McLaughlin Times · Ridgeline · Issue 003
// Mount on a button containing the original image. Return synchronous teardown.
//
// Integration additions (The McLaughlin Times app; the artwork, motion and 20 s loop are untouched):
//   options.onFrame(canvas)  called after every painted frame, so a WebGL scene can re-sample the
//                            one live canvas as a texture instead of running a second animation.
//   dispose.setActive(bool)  the host's visibility signal. Inactive suspends the frame loop and
//                            keeps the current still; active resumes only if the reader's own
//                            play/pause choice (click, tap, Space, Enter, reduced motion) says play.
//   dispose.canvas           the live canvas, once mounted (null before the image has decoded).
//   dispose.setMaxFps(n)     paint at most n frames a second (0 = every display frame). The loop's
//                            clock is unchanged, so the motion keeps its timing; only fewer frames
//                            are painted (used when the cover is small on the desk).
export function mountRidgeline(button, options = {}) {
  const im = button.querySelector("img"),
    canvas = document.createElement("canvas");
  let disposed = false,
    active = true,
    stop = () => {},
    setActive = (on) => { active = !!on; };
  let minDt = 0, lastPaint = -1e9;
  im.decode()
    .then(() => {
      if (disposed) return;
      const paint = renderer(canvas, im);
      const motion = matchMedia("(prefers-reduced-motion: reduce)");
      let playing = !motion.matches,
        elapsed = playing ? 0 : 6200,
        started = performance.now(),
        id;
      const onFrame = typeof options.onFrame === "function" ? options.onFrame : () => {};
      function frame(now) {
        if (now - lastPaint >= minDt) {
          lastPaint = now;
          paint(elapsed + Math.max(0, now - started));
          onFrame(canvas);
        }
        id = requestAnimationFrame(frame);
      }
      // The loop runs only while the reader wants it playing AND the host says the cover is seen.
      let running = false;
      function run(on) {
        if (on === running) return;
        running = on;
        if (on) {
          started = performance.now();
          id = requestAnimationFrame(frame);
        } else {
          cancelAnimationFrame(id);
          elapsed += performance.now() - started;
        }
      }
      function label() {
        button.setAttribute("aria-label", (playing ? "Pause" : "Play") + " Ridgeline cover animation");
      }
      function toggle() {
        playing = !playing;
        run(playing && active);
        label();
      }
      function reduce() {
        if (motion.matches && playing) toggle();
      }
      paint(elapsed);
      onFrame(canvas);
      canvas.style.cssText = "display:block;width:100%;height:auto";
      canvas.setAttribute("aria-hidden", "true");
      im.hidden = true;
      button.append(canvas);
      button.disabled = false;
      button.addEventListener("click", toggle);
      motion.addEventListener("change", reduce);
      label();
      handle.canvas = canvas;
      setActive = (on) => {
        active = !!on;
        run(playing && active);
      };
      run(playing && active);
      stop = () => {
        run(false);
        handle.canvas = null;
        button.removeEventListener("click", toggle);
        motion.removeEventListener("change", reduce);
        canvas.remove();
        im.hidden = false;
        button.disabled = true;
        button.removeAttribute("aria-label");
      };
    })
    .catch((error) => console.error("Ridgeline: check the cover image and same-origin access.", error));
  const handle = () => {
    disposed = true;
    stop();
  };
  handle.canvas = null;
  handle.setActive = (on) => setActive(on);
  handle.setMaxFps = (n) => { minDt = n > 0 ? 1000 / n - 4 : 0; };
  return handle;
}
function renderer(canvas, im) {
  const W = 1086,
    H = 1448;
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext("2d");
  g.drawImage(im, 0, 0);
  const out = g.getImageData(0, 0, W, H),
    d = g.getImageData(0, 0, W, H).data,
    o = out.data;
  const S = Math.sin,
    C = Math.cos,
    cl = (x) => Math.min(1, Math.max(0, x)),
    smooth = (x) => cl(x) ** 2 * (3 - 2 * cl(x)),
    rand = (n) => {
      let b = S(n * 127.1 + 46) * 43758.545;
      return b - Math.floor(b);
    };
  const L = (x, y) => d[4 * (Math.round(y) * W + Math.round(x))] / 255;
  function mask(x, y) {
    let t = y - 408 - (x - 174) * 0.53;
    return x > 171 && x < 345 && t > -32 && t < 21 ? smooth((0.65 - L(x, y)) / 0.34) : 0;
  }
  function fade(x, y) {
    let ridge = 782 + 0.11 * x + 12 * C(x * 0.009) + 7 * S(x * 0.052);
    return smooth((ridge + 18 - y) / 241) * smooth((y - 165) / 19);
  }

  // Fill the original aircraft silhouette before animating the sky.
  const clean = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) clean[i] = d[i * 4] / 255;
  const repair = [];
  for (let y = 397; y < 522; y++)
    for (let x = 166; x < 351; x++) {
      let z = y - 408 - (x - 174) * 0.53;
      if (z < -38 || z > 28) continue;
      let hit = false;
      for (let j = -4; j <= 4 && !hit; j++)
        for (let i = -4; i <= 4; i++)
          if (mask(x + i, y + j) > 0.08) {
            hit = true;
            break;
          }
      if (hit) {
        repair.push(y * W + x);
        clean[y * W + x] = 0.83;
      }
    }
  for (let l = 0; l < 220; l++)
    for (const k of repair)
      clean[k] = 0.25 * (clean[k - 1] + clean[k + 1] + clean[k - W] + clean[k + W]);

  const old = clean.slice();
  for (let y = 166; y < 930; y++)
    for (let x = 0; x < W; x++) {
      const amt = 106 * smooth((y - 165) / 130) * smooth((840 - y) / 200) * smooth((W - x) / 340);
      const pos = Math.abs(x - amt),
        i = Math.floor(pos),
        k = y * W + i;
      clean[y * W + x] = (old[k] + (old[k + 1] - old[k]) * (pos - i)) * (0.28 + 0.72 * smooth(x / 166));
    }
  for (let y = 166; y < 930; y++)
    for (let x = 0; x < W; x++) {
      let k = 4 * (y * W + x),
        v = clean[k / 4],
        f = fade(x, y);
      let grain = rand(k) * 0.026;
      const val = 0.053 + grain + 0.48 * Math.pow(v, 1.55);
      for (let i = 0; i < 3; i++)
        o[k + i] = d[k + i] * (1 - f) + f * ([245, 241, 232][i] * val + [0, 1, 3][i]);
    }
  g.putImageData(out, 0, 0);

  const surface = (w, h) => {
    let el = document.createElement("canvas");
    el.width = w;
    el.height = h;
    return el;
  };
  const bg = surface(W, H);
  bg.getContext("2d").drawImage(canvas, 0, 0);

  const glyphs = " .·-─=≡:+/>",
    atlas = surface(20 * glyphs.length, 20),
    ink = atlas.getContext("2d");
  ink.textAlign = "center";
  ink.textBaseline = "middle";
  ink.fillStyle = "#f4efe5";
  ink.font = "bold 11px Menlo,monospace";
  for (let i = 0; i < glyphs.length; i++) ink.fillText(glyphs[i], 20 * i + 10, 10);
  function line(x, j) {
    return (
      j + 19 * S(x * 0.012 + j * 0.009) + 8 * S(x * 0.023 - j * 0.014) + 28 * S(x * 0.005 + j * 0.01)
    );
  }
  // Build the wing once from the original plate.
  const parts = [];
  for (let y = 401; y < 517; y += 2)
    for (let x = 170; x < 347; x += 3) {
      let a = mask(x, y);
      if (a < 0.27) continue;
      let j = y;
      for (let iter = 0; iter < 12; iter++) j += y - line(x, j);
      let k = rand(y * W + x),
        n = rand(x + W * Math.floor(j / 7));
      parts.push({
        x,
        y,
        k,
        n,
        shade: Math.round(L(x, y) * 44 + 9),
        rim: mask(x, y - 2) < 0.3 || mask(x + 3, y) < 0.25,
      });
    }
  let phase = 0;
  function stream(x, j) {
    return line(x, j) + 3.5 * S(0.021 * x + 0.03 * j - phase * 2);
  }
  function tangent(x, j) {
    return (
      0.228 * C(x * 0.012 + j * 0.009) +
      0.184 * C(x * 0.023 - j * 0.014) +
      0.14 * C(x * 0.005 + j * 0.01) +
      0.0735 * C(0.021 * x + 0.03 * j - phase * 2)
    );
  }

  const stamps = surface(12 * glyphs.length, 12 * 41),
    sc = stamps.getContext("2d");
  for (let r = 0; r <= 40; r++)
    for (let id = 1; id < glyphs.length; id++) {
      sc.setTransform(1, 0, 0, 1, id * 12 + 6, r * 12 + 6);
      sc.rotate(Math.atan((r - 20) / 32));
      sc.drawImage(atlas, id * 20 + 5, 5, 10, 10, -5, -5, 10, 10);
    }
  const haze = new Float32Array(clean.length);
  for (let y = 160; y < 925; y++)
    for (let x = 3; x < W - 3; x++) {
      let i = y * W + x;
      haze[i] = (4 * clean[i] + clean[i - 2] + clean[i + 2] + clean[i - 2 * W] + clean[i + 2 * W]) / 8;
    }

  // Smooth the current over one wingspan to define the banked flight path.
  function track(x) {
    let total = 0,
      weights = 0;
    for (let k = -150; k <= 150; k += 5) {
      let w = Math.exp((-k * k) / (2 * 68 * 68)),
        u = x + k;
      total += w * line(u, 380 + 0.236 * (u - 80));
      weights += w;
    }
    return total / weights;
  }
  const path = [],
    origin = track(0),
    gradient = track(1) - origin;
  for (let x = 0; x <= W; x++) {
    let y = track(x),
      bend = smooth((x - 590) / 175),
      returning = smooth((x - 820) / 266);
    y = y * (1 - bend) + 538 * bend;
    y = y * (1 - returning) + (origin + (x - W) * gradient) * returning;
    path.push(y);
  }
  function sample(x) {
    let a = Math.max(0, Math.min(W - 1, Math.floor(x)));
    return path[a] + (path[a + 1] - path[a]) * (x - a);
  }

  // Preserve the order of the threads across each chord of the wing.
  const columns = new Map();
  for (let part of parts) {
    if (!columns.has(part.x)) columns.set(part.x, []);
    columns.get(part.x).push(part);
  }
  for (const column of columns.values())
    column.forEach((part, i) => {
      const z = (i + 0.5) / column.length - 0.5;
      part.z = z;
      part.wave = Math.sin(part.x * 0.058 + z * 3);
    });
  const period = 20000,
    spacing = W / 155;
  function paint(ms) {
    const center = ((ms % period) * W) / period,
      t = (center / W) * 48;
    phase = (2 * Math.PI * t) / 16;
    g.drawImage(bg, 0, 0);
    g.save();
    g.beginPath();
    g.rect(0, 166, W, 765);
    g.clip();
    // Horizontal currents share the aircraft clock.
    for (let j = 140; j < 934; j += 8) {
      let distance = center + spacing * rand(j * 71),
        offset = distance % spacing,
        base = Math.floor(distance / spacing);
      const count = 155;
      for (let i = -1; i < 157; i++) {
        let x = i * spacing + offset,
          y = stream(x, j);
        if (y < 162 || y > 920) continue;
        let f = fade(x, y);
        if (f < 0.01) continue;
        let key = j * W + ((i - base + count * 5) % count),
          u = rand(key),
          r = rand(key + 1),
          b = rand(key + 2);
        const ix = Math.max(3, Math.min(W - 5, x)),
          iy = y | 0,
          l = iy * W + (ix | 0),
          rx = ix % 1,
          ry = y - iy;
        let v =
          (haze[l] * (1 - rx) + haze[l + 1] * rx) * (1 - ry) +
          (haze[l + W] * (1 - rx) + haze[l + W + 1] * rx) * ry;
        let power = cl((v - 0.08) * 1.17 + (u - 0.5) * 0.19);
        let idx = r < 0.21 ? 2 : Math.round(power * 6);
        if (!idx) continue;
        let pulse = 0.92 + 0.15 * C(0.024 * x + 0.011 * j - phase * 2) + 0.12 * S(b * 6.283 + phase * 2);
        g.globalAlpha = cl(f * (0.15 + power * 0.79) * (0.68 + 0.4 * b) * pulse);
        const row = Math.round(32 * tangent(x, j)) + 20;
        g.drawImage(stamps, idx * 12, row * 12, 12, 12, x - 6, y - 6, 12, 12);
      }
    }

    const home = 379 + 127 * smooth((center - 300) / 190) - 127 * smooth((center - 760) / 318);
    const height = sample(center);
    const heading = Math.atan2(sample(center + 66) - sample(center - 66), 132);
    const roll = smooth((center - 147) / 255) - smooth((center - 430) / 260);
    const pitch = -0.137 + 0.405 * heading;
    const bank = 0.79 + 0.3 * roll;
    const cosine = C(pitch),
      sine = S(pitch);
    // The same strokes stretch back into the flow after the pass.
    for (const { x, y, k, n, z, wave, shade, rim } of parts) {
      const dx = x - 258,
        dy = (y - 454) * bank,
        u = (x - 170) / 177;

      const rank = cl(0.64 * (1 - u) + 0.19 + 0.21 * z + 0.135 * wave);
      const join = smooth((center - 37 - 64 * rank) / 132);
      const breakUp = smooth((center - 419 - 123 * rank) / 161);
      const loose = 1 - join + breakUp;
      const X0 = dx * cosine - dy * sine + 0.085 * (roll - 0.5) * dy;
      // A released stroke retains its horizontal place in the passing current.
      const drift = dx + 3.5 * wave + 4 * z;
      const px = center + X0 + (drift - X0) * loose;
      const wrap = (px + W) % W;
      const baseY = height + dx * sine + dy * cosine;

      const q = home + z * 103 + dx * 0.16 + wave * 4;
      const row = q - 1.15 * S(((q - 140) * Math.PI) / 4);
      const edge = smooth(wrap / 95) * smooth((W - wrap) / 95);
      const fY = row + (stream(wrap, row) - row) * edge;
      const py = baseY + (fY - baseY) * loose;
      const slope = pitch * (1 - loose) + tangent(wrap, row) * edge * loose;
      const co = 1 / Math.sqrt(1 + slope * slope),
        si = slope * co;
      const length = 3.56 + loose * (3.4 + 1.6 * wave);
      const thick = 9.11 / length;
      const lum = Math.round(shade * (1 - loose) + loose * (4 + 5 * n));
      for (let X of wrap < 9 ? [wrap, wrap + W] : wrap > W - 9 ? [wrap, wrap - W] : [wrap]) {
        g.setTransform(co, si, -si, co, X, py);
        g.globalAlpha = 1;
        g.fillStyle = "rgb(" + lum + "," + (lum + 1) + "," + (lum + 3) + ")";
        g.fillRect(-length / 2, -thick / 2, length, thick);
        g.fillStyle = "#eae6dd";
        g.globalAlpha = (rim ? 0.18 : k > 0.57 ? 0.13 : 0) * (1 - loose) + loose * (0.055 + 0.18 * n);
        g.fillRect(-length * 0.45, -thick * 0.5 - 0.46 * loose, length * 0.9, 0.56);
        if (k > 0.73) {
          g.globalAlpha = loose * (0.085 + 0.18 * k);
          g.fillRect(-length * 0.36, thick * 0.5 + 0.54, length * 0.72, 0.65);
        }
      }
    }
    g.restore();
    g.save();
    g.textAlign = "center";
    g.textBaseline = "middle";

    // Falling columns end above the ridge. Each tuple is x, width, cutoff, cycles.
    const code = "017:<>+=*02948{}X";
    const streams = [
      [59, 1, 797, 1],
      [145, 2, 751, 2],
      [267, 1, 769, 2],
      [377, 3, 793, 1],
      [495, 1, 746, 2],
      [590, 2, 819, 1],
      [711, 1, 782, 2],
      [824, 3, 844, 2],
      [957, 1, 806, 1],
      [1030, 1, 870, 2],
    ];
    for (let i = 0; i < streams.length; i++) {
      const [cx, width, limit, speed] = streams[i];
      const cycle = ((center / W) * speed + (0.34 + i * 0.381966)) % 1;
      const head = 168 + cycle * 957,
        size = 12 + 2 * (i % 3),
        len = 6 + Math.floor(rand(i + 8) * 7);
      g.font = "bold " + size + "px Menlo,monospace";
      for (let col = 0; col < width; col++) {
        const x = cx + (col - (width - 1) / 2) * (size * 0.78),
          bottom = limit - 10 * col;
        for (let k = 0; k < len; k++) {
          const y = head - (k + col * 0.32) * (size + 2);
          if (y < 170 || y >= bottom) continue;
          const strength = smooth((y - 170) / 68) * smooth((bottom - y) / (79 + 13 * (i % 4)));
          const pick = Math.floor(
            rand(i * 133 + col * 857 + k * 19 + Math.floor(cycle * 54 + k * 0.29)) * code.length,
          );
          g.globalAlpha =
            strength * (k === 0 ? 0.73 : (0.43 + 0.09 * rand(i + k)) * Math.pow(1 - k / len, 1.28));
          g.fillStyle = "#eae6dd";
          g.fillText(code[pick], x, y);
        }
      }
    }
    g.restore();
  }

  return paint;
}
