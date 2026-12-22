from compose import *

def light_plate(grid_path, out, braille=True, width=2000, title_lines=("Saturn, the last full view", "before Cassini arrived"),
                kicker="PLATE 01  ·  ARCHIVAL LIGHT",
                credit="CASSINI NARROW-ANGLE CAMERA · 27 MAR 2004 · NASA/JPL/SPACE SCIENCE INSTITUTE",
                technique="BRAILLE 2×4 · 190 COLUMNS · SUBJECT ISOLATED"):
    grid = read_grid(grid_path)
    cols, rows = len(grid[0]), len(grid)
    SS = 2
    W = width
    margin = int(W * 0.06)
    size = int((W - 2 * margin) / (cols * 0.6))
    fp = A.CASCADIA if braille else A.PLEX['light']
    fnt = ImageFont.truetype(fp, size * SS)
    adv, top = metrics(fnt, size * SS)
    art_h = rows * size
    head_h = int(W * 0.07)
    foot_h = int(W * 0.17)
    H = head_h + art_h + foot_h
    im = Image.new('RGB', (W * SS, H * SS), hexrgb('#F5F2EB'))
    d = ImageDraw.Draw(im)
    ink, graphite, hair, mar = hexrgb('#121210'), hexrgb('#4A4B47'), hexrgb('#CFCBC2'), hexrgb('#1E3A4C')
    # header
    fk = font(MONO, int(W * 0.0105) * SS)
    d.text((margin * SS, int(W * 0.035) * SS), kicker, font=fk, fill=mar)
    d.text((W * SS - margin * SS, int(W * 0.035) * SS), "THE McLAUGHLIN TIMES · ED. 01", font=fk, fill=graphite, anchor='ra')
    y = int(W * 0.055) * SS
    d.line([(margin * SS, y), ((W - margin) * SS, y)], fill=ink, width=2 * SS)
    d.line([(margin * SS, y + 4 * SS), ((W - margin) * SS, y + 4 * SS)], fill=ink, width=1)
    # art
    x0 = (W * SS - cols * adv) / 2
    draw_grid(d, grid, x0, head_h * SS, adv, size * SS, fnt, ink, top_off=top)
    # footer caption
    fy = (head_h + art_h + int(W * 0.02)) * SS
    ft = font(NEWS, int(W * 0.036) * SS)
    for i, t in enumerate(title_lines):
        d.text((margin * SS, fy + i * int(W * 0.041) * SS), t, font=ft, fill=ink)
    fm = font(MONO, int(W * 0.0095) * SS)
    yb = (H - int(W * 0.035)) * SS
    d.line([(margin * SS, yb - int(W * 0.014) * SS), ((W - margin) * SS, yb - int(W * 0.014) * SS)], fill=hair, width=SS)
    d.text((margin * SS, yb), credit, font=fm, fill=graphite)
    d.text(((W - margin) * SS, yb), technique, font=fm, fill=graphite, anchor='ra')
    # registration marks
    m = int(W * 0.025) * SS
    L = int(W * 0.012) * SS
    for (cx, cy) in [(m, m), (W * SS - m, m), (m, H * SS - m), (W * SS - m, H * SS - m)]:
        d.line([(cx - L, cy), (cx + L, cy)], fill=graphite, width=SS)
        d.line([(cx, cy - L), (cx, cy + L)], fill=graphite, width=SS)
    im = im.resize((W, H), Image.LANCZOS)
    im.save(out)
    print(out, im.size)

if __name__ == '__main__':
    light_plate('spec/light-braille.txt', 'spec/light-braille-plate.png', True)
    light_plate('spec/light-shape.txt', 'spec/light-shape-plate.png', False, technique="6-CIRCLE SHAPE MATCH + SOBEL EDGES · 170 COLUMNS")
