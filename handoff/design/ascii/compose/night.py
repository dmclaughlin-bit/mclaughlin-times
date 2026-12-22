from compose import *

def night_plate(grid_path, out, width=1700, braille=True):
    grid = read_grid(grid_path)
    cols, rows = len(grid[0]), len(grid)
    SS = 2
    W = width
    H = int(W * 1.2)
    ground = hexrgb('#0F1215')
    chalk = hexrgb('#EAE6DD')
    mar = hexrgb('#8FB3C7')
    dim = hexrgb('#6E7C86')
    hair = hexrgb('#3A4650')
    im = Image.new('RGB', (W * SS, H * SS), ground)
    d = ImageDraw.Draw(im)
    margin = int(W * 0.06)
    art_w = int(W * 0.66)
    size = int(art_w / (cols * 0.6))
    fp = A.CASCADIA if braille else A.PLEX['regular']
    fnt = ImageFont.truetype(fp, size * SS)
    adv, top = metrics(fnt, size * SS)
    # two-tone: dense cells (many dots) chalk, sparse cells maritime
    tones = np.zeros((rows, cols), dtype=np.int8)
    for r in range(rows):
        for c in range(cols):
            ch = grid[r][c]
            if ch != ' ' and braille:
                n = bin(ord(ch) - 0x2800).count('1')
                tones[r, c] = 0 if n >= 4 else 1
    x0 = (W * SS - cols * adv) / 2
    y0 = int(H * 0.11) * SS
    draw_grid(d, grid, x0, y0, adv, size * SS, fnt, chalk, tones, {0: chalk, 1: mar}, top)
    art_h = rows * size
    # header
    fk = font(MONO, int(W * 0.011) * SS)
    d.text((margin * SS, int(H * 0.045) * SS), "PLATE 03  ·  NIGHT WATCH  ·  LAB SPECIMEN", font=fk, fill=mar)
    d.text(((W - margin) * SS, int(H * 0.045) * SS), "THE McLAUGHLIN TIMES · ED. 01", font=fk, fill=dim, anchor='ra')
    yh = int(H * 0.07) * SS
    d.line([(margin * SS, yh), ((W - margin) * SS, yh)], fill=hair, width=SS)

    def cell_xy(c, r):
        return x0 + (c + 0.5) * adv, y0 + (r + 0.5) * size * SS

    fl = font(MONO, int(W * 0.0105) * SS)
    # find subject bounds in grid
    occ = [(r, c) for r in range(rows) for c in range(cols) if grid[r][c] != ' ']
    rmin = min(r for r, c in occ); rmax = max(r for r, c in occ)
    # Callout 1: top of disc -> left label
    top_cells = [c for r, c in occ if r == rmin + 1]
    c_top = int(np.mean(top_cells))
    px, py = cell_xy(c_top, rmin + 1)
    lx = margin * SS
    ly = py - int(H * 0.0)
    d.line([(lx + int(W * 0.13) * SS, py), (px - adv, py)], fill=mar, width=SS)
    d.ellipse([px - 3 * SS, py - 3 * SS, px + 3 * SS, py + 3 * SS], outline=mar, width=SS)
    d.text((lx, py - int(W * 0.014) * SS), "NORTH POLAR", font=fl, fill=chalk)
    d.text((lx, py + int(W * 0.002) * SS), "PROJECTION", font=fl, fill=mar)
    # Callout 2: right edge of disc at mid -> right label
    rmid = rmin + int((rmax - rmin) * 0.72)
    right_cells = [c for r, c in occ if r == rmid]
    c_right = max(right_cells)
    px, py = cell_xy(c_right, rmid)
    rx = (W - margin) * SS
    d.line([(px + adv, py), (rx - int(W * 0.10) * SS, py)], fill=mar, width=SS)
    d.ellipse([px - 3 * SS, py - 3 * SS, px + 3 * SS, py + 3 * SS], outline=mar, width=SS)
    d.text((rx, py - int(W * 0.014) * SS), "LIMB", font=fl, fill=chalk, anchor='ra')
    d.text((rx, py + int(W * 0.002) * SS), "OUTER BANDS", font=fl, fill=mar, anchor='ra')
    # Callout 3: lower left of disc
    rl = rmax - 8
    left_cells = [c for r, c in occ if r == rl]
    c_left = min(left_cells)
    px, py = cell_xy(c_left, rl)
    d.line([(lx + int(W * 0.13) * SS, py), (px - adv, py)], fill=mar, width=SS)
    d.ellipse([px - 3 * SS, py - 3 * SS, px + 3 * SS, py + 3 * SS], outline=mar, width=SS)
    d.text((lx, py - int(W * 0.014) * SS), "BANDED", font=fl, fill=chalk)
    d.text((lx, py + int(W * 0.002) * SS), "CLOUD BELTS", font=fl, fill=mar)

    # caption
    cy = (y0 / SS + art_h + int(H * 0.035))
    ft = font(NEWS, int(W * 0.034) * SS)
    d.text((margin * SS, cy * SS), "Jupiter, seen from above the pole", font=ft, fill=chalk)
    # telemetry block bottom right
    lines = ["SPECIMEN 03", "JUPITER N. POLAR MAP", "CASSINI FLYBY MAP", "NASA/JPL/SSI", "BRAILLE 2×4 · 130 COLS"]
    fm = font(MONO, int(W * 0.0095) * SS)
    ty = int((cy + H * 0.035 + H * 0.15) - H * 0.04) * SS
    step = int(W * 0.015) * SS
    bx = (W - margin) * SS
    for i, t in enumerate(reversed(lines)):
        d.text((bx, ty - i * step), t, font=fm, fill=mar if i else chalk, anchor='ra')
    d.text((margin * SS, ty), "SOURCE: NASA IMAGE PIA07783", font=fm, fill=dim)
    im = im.crop((0, 0, W * SS, int((cy + H * 0.035 + H * 0.15) * SS)))
    H2 = im.size[1] // SS
    im = im.resize((W, H2), Image.LANCZOS)
    im.save(out)
    print(out, im.size, H)

if __name__ == '__main__':
    night_plate('spec/jupiter-braille.txt', 'spec/night-specimen.png')
