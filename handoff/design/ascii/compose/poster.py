from compose import *
import ascii_plate as A

def poster(src, out, cols=150, braille=True, width=1600, ratio=1.25, bg_density=0.05, hidden='SATURN',
           caption=("A planet, drawn", "in eight dots"), iso_thr=0.06, crop=None, gain=0.6, chars=None):
    ink, mask = A.load_prep(src, crop, 'dark', iso_thr, floor=0.18)
    if braille:
        grid = A.braille_plate(ink, mask, cols)
        rows = len(grid)
        # subject mask at cell resolution
        mk = A._resize(mask, cols, rows)
        inside = mk > 0.3
        tones = np.zeros((rows, cols), dtype=np.int8)
        rng = np.random.default_rng(11)
        bgdots = [chr(0x2800 + b) for b in (0x01, 0x08, 0x80, 0x20, 0x02, 0x10)]
        for rr in range(rows):
            for cc in range(cols):
                if grid[rr][cc] == ' ' and rng.random() < bg_density:
                    grid[rr][cc] = bgdots[rng.integers(len(bgdots))]
                    tones[rr, cc] = 1
    else:
        grid, tones, inside = A.shape_plate(ink, mask, cols, A.PLEX['light'], chars or " .:;-=+~*#%xoO0@&8",
                                            edge=0.2, gain=gain, bg_chars='.', bg_density=bg_density)
    rows = len(grid)
    if hidden:
        r0 = rows - 4
        start = cols - len(hidden) - 5
        for i, ch in enumerate(hidden):
            c = start + i
            if not inside[r0, c]:
                grid[r0][c] = ch
                tones[r0, c] = 2
    SS = 2
    W = width
    RATIO = ratio
    H = int(W * RATIO)
    ground = hexrgb('#1E3A4C')
    chalk = hexrgb('#EAE6DD')
    dim = hexrgb('#6E8B9C')
    hidden_col = hexrgb('#A9C0CC')
    im = Image.new('RGB', (W * SS, H * SS), ground)
    d = ImageDraw.Draw(im)
    margin = int(W * 0.07)
    size = int((W - 2 * margin) / (cols * 0.6))
    fp = A.CASCADIA if braille else A.PLEX['light']
    fnt = ImageFont.truetype(fp, size * SS)
    adv, top = metrics(fnt, size * SS)
    art_h = rows * size
    x0 = (W * SS - cols * adv) / 2
    y0 = int(H * 0.075) * SS
    draw_grid(d, grid, x0, y0, adv, size * SS, fnt, chalk, tones, {0: chalk, 1: dim, 2: hidden_col}, top)
    # corner labels
    fk = font(MONO, int(W * 0.011) * SS)
    d.text((margin * SS, int(H * 0.045) * SS), "PLATE 02", font=fk, fill=dim)
    d.text(((W - margin) * SS, int(H * 0.045) * SS), "THE LENS · ED. 01", font=fk, fill=dim, anchor='ra')
    # caption bottom-left, Sid style: large light serif, two lines
    fc = font(NEWS, int(W * 0.062) * SS)
    base = y0 + art_h * SS + int(H * 0.07) * SS
    lh = int(W * 0.068) * SS
    for i, t in enumerate(caption):
        d.text((margin * SS, base - (len(caption) - i) * lh), t, font=fc, fill=chalk)
    fm = font(MONO, int(W * 0.0095) * SS)
    d.text(((W - margin) * SS, base - int(W * 0.012) * SS), "SATURN · CASSINI · 2004", font=fm, fill=dim, anchor='ra')
    im = im.resize((W, H), Image.LANCZOS)
    im.save(out)
    # save text too
    open(out.replace('.png', '.txt'), 'w', encoding='utf-8').write(A.grid_text(grid))
    print(out, im.size)

if __name__ == '__main__':
    S = '/workspace/mclaughlin-times/media/ascii-src/'
    poster(S + 'PIA05389.jpg', 'spec/poster-braille.png', cols=170, braille=True, ratio=1.0, bg_density=0.07, crop=(0, 0.27, 1, 0.73))
    poster(S + 'PIA05389.jpg', 'spec/poster-shape.png', cols=150, braille=False, crop=(0, 0.27, 1, 0.73), caption=("A planet, drawn", "in forty glyphs"))
    poster(S + 'PIA02225.jpg', 'spec/poster-braille-22.png', cols=110, braille=True, caption=("Rings seen", "edge to edge"), hidden='SATURN')
