#!/usr/bin/env python3
"""ascii_plate.py - modern editorial ASCII plate generator for The McLaughlin Times.

Replaces the old luminance-ramp converter. Every monospace cell is matched to the
IBM Plex Mono glyph whose *shape* best fits the image inside that cell, using
Alex Harri's six-sampling-circle shape vectors plus directional contrast
enhancement (internal vs external circles). Cells on a strong edge take an edge
glyph (/ \\ | - _) chosen from the Sobel edge direction (the Acerola edge pass).
A 2x4 Braille mode is included for fine stipple plates.

Modes
  shape    6-circle shape matching + edge-aware glyphs (default)
  braille  2x4 dot Braille per cell (U+2800..U+28FF). Needs a font with Braille
           glyphs (Cascadia Code). Ship Braille plates as PNG/SVG, because
           IBM Plex Mono has no Braille glyphs.
  ramp     legacy luminance ramp   (banned for published plates)
  dither   legacy Floyd-Steinberg (banned for published plates)

Looks for PNG/SVG output: light (ink on #F5F2EB), poster (chalk on #1E3A4C),
night (chalk, optional maritime two-tone, on #0F1215).

Subcommands kept from the old tool: emblem, divider, check.

Examples
  python3 scripts/ascii_plate.py image media/ascii-src/PIA05389.jpg --cols 170 \
      --isolate dark --crop 0,0.28,1,0.72 --edge 0.3 \
      --out plate.txt --png plate.png --svg plate.svg --look light
  python3 scripts/ascii_plate.py emblem compass --out emblem-compass-rose.txt
  python3 scripts/ascii_plate.py check 'design/ascii/*.txt'
"""
import argparse
import glob
import sys
from pathlib import Path
from xml.sax.saxutils import escape

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

Image.MAX_IMAGE_PIXELS = None

FONT_DIR = "/usr/share/fonts/truetype/sand-box/google/IBM Plex Mono/"
PLEX = {"light": FONT_DIR + "IBMPlexMono-Light.ttf", "regular": FONT_DIR + "IBMPlexMono-Regular.ttf",
        "medium": FONT_DIR + "IBMPlexMono-Medium.ttf"}
CASCADIA = "/usr/share/fonts/truetype/sand-box/google/Cascadia Code/CascadiaCode-VariableFont_wght.ttf"

LOOKS = {
    "light": ("#F5F2EB", ["#121210"]),
    "poster": ("#1E3A4C", ["#EAE6DD"]),
    "night": ("#0F1215", ["#EAE6DD", "#8FB3C7"]),
}

CELL_ASPECT = 0.6
SW, SH = 12, 20  # sampling pixels per cell

DEFAULT_CHARS = " .,:;'`-=+~^\"!iIl|/\\()[]<>*tfjruvcnxyzoahkbdqpwmMW#%@&08B"

RAMPS = {"standard": " .:-=+*#%@", "editorial": " .:=+*#", "sparse": " .:*#"}
DITHER_GLYPHS = " .:#"
GLYPHS = set(chr(c) for c in range(0x20, 0x7F)) | {"\n"}
BRAILLE = set(chr(c) for c in range(0x2800, 0x2900))

INTERNAL = [(0.25, 1 / 6), (0.75, 1 / 6), (0.25, 0.5), (0.75, 0.5), (0.25, 5 / 6), (0.75, 5 / 6)]
EXTERNAL = [(-0.25, 1 / 6), (1.25, 1 / 6), (-0.25, 0.5), (1.25, 0.5), (-0.25, 5 / 6), (1.25, 5 / 6),
            (0.25, -1 / 6), (0.75, -1 / 6), (0.25, 7 / 6), (0.75, 7 / 6)]
EXT_OF = {0: [0, 6], 1: [1, 7], 2: [2], 3: [3], 4: [4, 8], 5: [5, 9]}
RADIUS = 0.2


def _circle_pixels(w, h, cx, cy, radius):
    yy, xx = np.mgrid[0:h, 0:w]
    m = ((xx + 0.5 - cx * w) ** 2 + (yy + 0.5 - cy * h) ** 2) <= (radius * h) ** 2
    return np.nonzero(m)


def build_atlas(font_path, chars):
    size = 100
    font = ImageFont.truetype(font_path, size)
    asc, desc = font.getmetrics()
    w, h = int(round(font.getlength("M"))), size
    top = (h - (asc + desc)) / 2.0
    glyphs, vecs = [], []
    masks = [_circle_pixels(w, h, cx, cy, RADIUS) for cx, cy in INTERNAL]
    for ch in chars:
        im = Image.new("L", (w, h), 0)
        ImageDraw.Draw(im).text((0, top), ch, font=font, fill=255)
        a = np.asarray(im, dtype=np.float32) / 255.0
        v = [float(a[m].mean()) for m in masks]
        if ch == " ":
            v = [0.0] * 6
        glyphs.append(ch)
        vecs.append(v)
    return glyphs, np.array(vecs, dtype=np.float32)


def load_prep(path, crop=None, isolate="none", iso_threshold=0.06, contrast=1.0, gamma=1.0,
              invert=False, blur=0.0, black=0.0, white=1.0, floor=0.0, clean=5):
    im = Image.open(path).convert("RGB")
    if crop:
        W, H = im.size
        l, t, r, b = crop
        im = im.crop((int(l * W), int(t * H), int(r * W), int(b * H)))
    if blur > 0:
        im = im.filter(ImageFilter.GaussianBlur(blur))
    g = np.asarray(im.convert("L"), dtype=np.float32) / 255.0
    mask = np.ones_like(g)
    if isolate in ("dark", "light"):
        raw = g if isolate == "dark" else 1 - g
        m = (raw > iso_threshold).astype(np.uint8) * 255
        if clean:
            m = np.asarray(Image.fromarray(m).filter(ImageFilter.MedianFilter(clean)))
        mask = (m > 127).astype(np.float32)
        vals = g[mask > 0]
        if vals.size:
            lo, hi = np.percentile(vals, 1), np.percentile(vals, 99.5)
            g = np.clip((g - lo) / max(hi - lo, 1e-3), 0, 1)
        ink = g if isolate == "dark" else 1 - g
    else:
        lo, hi = np.percentile(g, 1), np.percentile(g, 99)
        g = np.clip((g - lo) / max(hi - lo, 1e-3), 0, 1)
        ink = 1 - g
    ink = np.clip((ink - black) / max(white - black, 1e-3), 0, 1)
    ink = np.clip((ink - 0.5) * contrast + 0.5, 0, 1) ** gamma
    if invert:
        ink = 1 - ink
    if isolate != "none":
        ink = np.where(mask > 0, np.maximum(ink, floor), 0.0)
    return ink.astype(np.float32), mask.astype(np.float32)


def _resize(arr, w, h):
    return np.asarray(Image.fromarray((arr * 255).clip(0, 255).astype(np.uint8)).resize((w, h), Image.LANCZOS),
                      dtype=np.float32) / 255.0


def sample_circles(arr, cols, rows, centers):
    a = _resize(arr, cols * SW, rows * SH)
    a = np.pad(a, ((SH, SH), (SW, SW)), mode="constant")
    out = np.zeros((rows, cols, len(centers)), dtype=np.float32)
    for k, (cx, cy) in enumerate(centers):
        ys, xs = _circle_pixels(SW, SH, cx, cy, RADIUS)
        acc = np.zeros((rows, cols), dtype=np.float32)
        for dy, dx in zip(ys + SH, xs + SW):
            acc += a[dy: dy + rows * SH: SH, dx: dx + cols * SW: SW]
        out[:, :, k] = acc / max(len(ys), 1)
    return out


def sobel_cells(arr, cols, rows):
    a = _resize(arr, cols * SW, rows * SH)
    gy, gx = np.gradient(a)
    blk = lambda m: m.reshape(rows, SH, cols, SW).sum(axis=(1, 3))
    mag = np.hypot(gx, gy).reshape(rows, SH, cols, SW).mean(axis=(1, 3))
    Gxx, Gyy, Gxy = blk(gx * gx), blk(gy * gy), blk(gx * gy)
    theta = 0.5 * np.arctan2(2 * Gxy, Gxx - Gyy)
    coh = np.sqrt((Gxx - Gyy) ** 2 + 4 * Gxy ** 2) / np.maximum(Gxx + Gyy, 1e-9)
    return mag, theta, coh


def rows_for(arr, cols):
    return max(1, int(round(cols * arr.shape[0] / arr.shape[1] * CELL_ASPECT)))


def enhance(v, ext, strength):
    if strength <= 0:
        return v
    out = v.copy()
    for i in range(6):
        others = ext[..., EXT_OF[i]].mean(axis=-1)
        out[..., i] = v[..., i] + strength * (v[..., i] - others)
    return np.clip(out, 0, 1.5)


def edge_glyph(theta):
    ang = (np.degrees(theta) + 90.0) % 180.0
    if ang < 22.5 or ang >= 157.5:
        return "-"
    if ang < 67.5:
        return "\\"
    if ang < 112.5:
        return "|"
    return "/"


def shape_plate(ink, mask, cols, font_path, chars, edge=0.0, boost=0.5, min_ink=0.03,
                bg_chars=None, bg_density=0.0, seed=7, outline=False, gain=1.0, match="shape"):
    rows = rows_for(ink, cols)
    glyphs, gvecs = build_atlas(font_path, chars)
    ink = np.clip(ink * gain, 0, 1)
    v = sample_circles(ink, cols, rows, INTERNAL)
    ext = sample_circles(ink, cols, rows, EXTERNAL)
    mk = sample_circles(mask, cols, rows, INTERNAL).mean(axis=-1)
    ve = enhance(v, ext, boost)
    flat = ve.reshape(-1, 6)
    best = np.empty(flat.shape[0], dtype=np.int32)
    for s in range(0, flat.shape[0], 2048):
        chunk = flat[s:s + 2048]
        d = ((chunk[:, None, :] - gvecs[None, :, :]) ** 2).sum(axis=-1)
        best[s:s + 2048] = d.argmin(axis=1)
    if match == "coverage":
        # Coverage matching: pick the glyph whose ink coverage is closest to the
        # cell's mean ink, from a curated set of even micro-glyphs (Sid/Skirook look).
        cov = gvecs.mean(axis=1)
        order = np.argsort(cov)
        cs = cov[order]
        tgt = ve.mean(axis=-1).reshape(-1)
        k = np.clip(np.searchsorted(cs, tgt), 1, len(cs) - 1)
        k = np.where(np.abs(tgt - cs[k - 1]) <= np.abs(cs[k] - tgt), k - 1, k)
        best = order[k].astype(np.int32)
    idx = best.reshape(rows, cols)
    dens = v.mean(axis=-1)
    inside = (mk > 0.3) & (dens >= min_ink)
    grid = [[glyphs[idx[r, c]] if inside[r, c] else " " for c in range(cols)] for r in range(rows)]
    if edge > 0:
        mag, theta, coh = sobel_cells(ink, cols, rows)
        cand = mag[inside]
        if cand.size:
            thr = np.quantile(cand, 1 - edge)
            for r in range(rows):
                for c in range(cols):
                    if not inside[r, c] or mag[r, c] < thr or coh[r, c] < 0.3:
                        continue
                    nb = inside[max(r - 1, 0): r + 2, max(c - 1, 0): c + 2]
                    if outline or nb.mean() < 0.95 or dens[r, c] < 0.5:
                        grid[r][c] = edge_glyph(theta[r, c])
    tones = np.zeros((rows, cols), dtype=np.int8)
    if bg_chars and bg_density > 0:
        rng = np.random.default_rng(seed)
        for r in range(rows):
            for c in range(cols):
                if grid[r][c] == " " and rng.random() < bg_density:
                    grid[r][c] = bg_chars[rng.integers(len(bg_chars))]
                    tones[r, c] = 1
    return grid, tones, inside


def weave_hidden(grid, tones, inside, word, row=None):
    rows, cols = len(grid), len(grid[0])
    r = rows - 3 if row is None else row
    start = cols - len(word) - 4
    for i, ch in enumerate(word):
        c = start + i
        if 0 <= c < cols and 0 <= r < rows and not inside[r, c]:
            grid[r][c] = ch
            tones[r, c] = 1


BRAILLE_BITS = {(0, 0): 0x01, (0, 1): 0x02, (0, 2): 0x04, (1, 0): 0x08,
                (1, 1): 0x10, (1, 2): 0x20, (0, 3): 0x40, (1, 3): 0x80}


def braille_plate(ink, mask, cols, threshold=0.5, dither=True, gamma=1.0):
    rows = rows_for(ink, cols)
    W, H = cols * 2, rows * 4
    a = _resize(ink, W, H).copy() ** gamma
    m = _resize(mask, W, H)
    if dither:
        for y in range(H):
            for x in range(W):
                old = a[y, x]
                new = 1.0 if old >= threshold else 0.0
                a[y, x] = new
                err = old - new
                if x + 1 < W: a[y, x + 1] += err * 7 / 16
                if y + 1 < H:
                    if x > 0: a[y + 1, x - 1] += err * 3 / 16
                    a[y + 1, x] += err * 5 / 16
                    if x + 1 < W: a[y + 1, x + 1] += err * 1 / 16
        dots = (a >= 0.5) & (m > 0.35)
    else:
        dots = (a >= threshold) & (m > 0.35)
    grid = []
    for r in range(rows):
        line = []
        for c in range(cols):
            bits = 0
            for (dx, dy), b in BRAILLE_BITS.items():
                if dots[r * 4 + dy, c * 2 + dx]:
                    bits |= b
            line.append(chr(0x2800 + bits) if bits else " ")
        grid.append(line)
    return grid


def legacy(ink, cols, mode, ramp):
    rows = rows_for(ink, cols)
    a = _resize(ink, cols, rows)
    if mode == "ramp":
        rp = RAMPS[ramp]
        return [[rp[min(int(a[r, c] * len(rp)), len(rp) - 1)] for c in range(cols)] for r in range(rows)]
    a = a.copy()
    n = len(DITHER_GLYPHS) - 1
    for y in range(rows):
        for x in range(cols):
            old = a[y, x]
            q = round(old * n) / n
            a[y, x] = q
            err = old - q
            if x + 1 < cols: a[y, x + 1] += err * 7 / 16
            if y + 1 < rows:
                if x > 0: a[y + 1, x - 1] += err * 3 / 16
                a[y + 1, x] += err * 5 / 16
                if x + 1 < cols: a[y + 1, x + 1] += err * 1 / 16
    return [[DITHER_GLYPHS[int(round(a[r, c] * n))] for c in range(cols)] for r in range(rows)]


def grid_text(grid):
    return "\n".join("".join(r).rstrip() for r in grid) + "\n"


def hexrgb(s):
    s = s.lstrip("#")
    return tuple(int(s[i:i + 2], 16) for i in (0, 2, 4))


def render_png(grid, out, look="light", px_width=1800, weight="light", braille=False,
               margin=4, tones=None, two_tone=False):
    ground, inks = LOOKS[look]
    cols = max(len(r) for r in grid)
    rows = len(grid)
    size = max(6, int(round(px_width / ((cols + 2 * margin) * CELL_ASPECT))))
    font_path = CASCADIA if braille else PLEX[weight]
    SS = 2
    font = ImageFont.truetype(font_path, size)
    adv = font.getlength("M")
    W = int(round((cols + 2 * margin) * adv))
    H = int(round((rows + 2 * margin) * size))
    f2 = ImageFont.truetype(font_path, size * SS)
    asc2, desc2 = f2.getmetrics()
    top2 = (size * SS - (asc2 + desc2)) / 2.0
    im = Image.new("RGB", (W * SS, H * SS), hexrgb(ground))
    d = ImageDraw.Draw(im)
    for r, line in enumerate(grid):
        for c, ch in enumerate(line):
            if ch == " ":
                continue
            col = inks[0]
            if two_tone and tones is not None and tones[r, c] == 1:
                col = inks[-1]
            x = (margin + c) * adv * SS
            y = (margin + r) * size * SS + top2
            d.text((x, y), ch, font=f2, fill=hexrgb(col))
    im = im.resize((W, H), Image.LANCZOS)
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    im.save(out)
    return im.size


def to_svg(text, title, look="light", braille=False, font_px=10):
    ground, inks = LOOKS[look]
    lines = text.rstrip("\n").split("\n")
    cols = max((len(l) for l in lines), default=0)
    cw, lh = font_px * CELL_ASPECT, font_px
    pad = font_px * 3
    w = cols * cw + 2 * pad
    h = len(lines) * lh + 2 * pad
    fam = "Cascadia Code, monospace" if braille else "IBM Plex Mono, ui-monospace, monospace"
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w:.1f}" height="{h:.1f}" viewBox="0 0 {w:.1f} {h:.1f}" role="img" aria-label="{escape(title)}">',
        f'<rect width="100%" height="100%" fill="{ground}"/>',
        f'<g font-family="{fam}" font-size="{font_px}" font-weight="300" fill="{inks[0]}" xml:space="preserve">',
    ]
    for i, l in enumerate(lines):
        if l.strip():
            y = pad + (i + 0.78) * lh
            parts.append(f'<text x="{pad:.1f}" y="{y:.1f}" textLength="{len(l) * cw:.1f}" lengthAdjust="spacing">{escape(l)}</text>')
    parts.append("</g></svg>")
    return "\n".join(parts) + "\n"


EMBLEMS = {
    "compass": r"""
                N
                |
            .   |   .
             \  |  /
              \ | /
         .     \|/     .
    W ----------+---------- E
         '     /|\     '
              / | \
             /  |  \
            '   |   '
                |
                S
""",
    "anchor": r"""
        .---.
       (  o  )
        '---'
          |
      \   |   /
       \  |  /
        \ | /
     .   \|/   .
      \   |   /
       '. | .'
         '---'
""",
}


def emblem(name):
    art = EMBLEMS[name].strip("\n")
    lines = [l.rstrip() for l in art.split("\n")]
    width = max(len(l) for l in lines)
    return "\n".join(l.ljust(width) for l in lines) + "\n"


def divider(width=48, motif="+"):
    width = max(9, width)
    side = (width - 5) // 2
    left = "." * side
    return f"{left}  {motif}  {left}"[:width].ljust(width) + "\n"


def check(paths, allow_braille=False):
    problems = 0
    allowed = GLYPHS | (BRAILLE if allow_braille else set())
    for p in paths:
        text = Path(p).read_text(encoding="utf-8")
        bad = sorted({c for c in text if c not in allowed})
        lines = text.rstrip("\n").split("\n")
        widths = [len(l) for l in lines]
        tabs = "\t" in text
        status = "OK"
        if bad or tabs:
            status = "FAIL"
            problems += 1
        print(f"{status}: {p}: {len(lines)} lines, width {max(widths) if widths else 0}"
              + (f", disallowed chars {bad}" if bad else "") + (", contains tabs" if tabs else ""))
    return problems


def _crop(s):
    vals = [float(v) for v in s.split(",")]
    if len(vals) != 4:
        raise argparse.ArgumentTypeError("crop must be left,top,right,bottom as fractions")
    return vals


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("image")
    a.add_argument("path")
    a.add_argument("--cols", type=int, default=160)
    a.add_argument("--mode", choices=["shape", "braille", "ramp", "dither"], default="shape")
    a.add_argument("--chars", default=DEFAULT_CHARS)
    a.add_argument("--weight", choices=sorted(PLEX), default="light")
    a.add_argument("--isolate", choices=["none", "dark", "light"], default="none")
    a.add_argument("--iso-threshold", type=float, default=0.06)
    a.add_argument("--floor", type=float, default=0.18)
    a.add_argument("--invert", action="store_true")
    a.add_argument("--crop", type=_crop)
    a.add_argument("--gamma", type=float, default=1.0)
    a.add_argument("--contrast", type=float, default=1.0)
    a.add_argument("--blur", type=float, default=0.0)
    a.add_argument("--black", type=float, default=0.0)
    a.add_argument("--white", type=float, default=1.0)
    a.add_argument("--boost", type=float, default=0.5)
    a.add_argument("--match", choices=["shape", "coverage"], default="shape")
    a.add_argument("--gain", type=float, default=0.45, help="scales image ink to the glyph coverage range")
    a.add_argument("--edge", type=float, default=0.0)
    a.add_argument("--outline", action="store_true")
    a.add_argument("--bg-chars", default="")
    a.add_argument("--bg-density", type=float, default=0.0)
    a.add_argument("--hidden-word", default="")
    a.add_argument("--hidden-row", type=int)
    a.add_argument("--braille-threshold", type=float, default=0.5)
    a.add_argument("--braille-gamma", type=float, default=1.0, help="<1 brightens mid-tones (more dots)")
    a.add_argument("--ramp", choices=sorted(RAMPS), default="editorial")
    a.add_argument("--look", choices=sorted(LOOKS), default="light")
    a.add_argument("--two-tone", action="store_true")
    a.add_argument("--png-width", type=int, default=1800)
    a.add_argument("--margin", type=int, default=4)
    a.add_argument("--out")
    a.add_argument("--svg")
    a.add_argument("--png")
    a.add_argument("--title", default="ASCII plate")
    e = sub.add_parser("emblem")
    e.add_argument("name", choices=sorted(EMBLEMS))
    e.add_argument("--out")
    e.add_argument("--svg")
    d = sub.add_parser("divider")
    d.add_argument("--width", type=int, default=48)
    d.add_argument("--motif", default="+")
    c = sub.add_parser("check")
    c.add_argument("paths", nargs="+")
    c.add_argument("--allow-braille", action="store_true")
    args = ap.parse_args(argv)

    if args.cmd == "check":
        paths = []
        for p in args.paths:
            paths.extend(sorted(glob.glob(p)) or [p])
        return 1 if check(paths, args.allow_braille) else 0

    if args.cmd == "image":
        ink, mask = load_prep(args.path, args.crop, args.isolate, args.iso_threshold, args.contrast,
                              args.gamma, args.invert, args.blur, args.black, args.white, args.floor)
        tones = None
        braille = args.mode == "braille"
        if args.mode == "shape":
            grid, tones, inside = shape_plate(ink, mask, args.cols, PLEX[args.weight], args.chars,
                                              edge=args.edge, boost=args.boost,
                                              bg_chars=args.bg_chars or None, bg_density=args.bg_density,
                                              outline=args.outline, gain=args.gain, match=args.match)
            if args.hidden_word:
                weave_hidden(grid, tones, inside, args.hidden_word, args.hidden_row)
        elif braille:
            grid = braille_plate(ink, mask, args.cols, args.braille_threshold, gamma=args.braille_gamma)
        else:
            grid = legacy(ink, args.cols, args.mode, args.ramp)
        text = grid_text(grid)
        if args.png:
            print("png", render_png(grid, args.png, args.look, args.png_width, args.weight, braille,
                                    args.margin, tones, args.two_tone), file=sys.stderr)
        look = args.look
    elif args.cmd == "emblem":
        text, braille, look = emblem(args.name), False, "light"
    else:
        text, braille, look = divider(args.width, args.motif), False, "light"

    if args.out:
        Path(args.out).parent.mkdir(parents=True, exist_ok=True)
        Path(args.out).write_text(text, encoding="utf-8")
    elif not getattr(args, "png", None) or args.cmd != "image":
        sys.stdout.write(text)
    if getattr(args, "svg", None):
        Path(args.svg).parent.mkdir(parents=True, exist_ok=True)
        Path(args.svg).write_text(to_svg(text, args.title, look, braille), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
