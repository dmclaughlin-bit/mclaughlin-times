import sys
sys.path.insert(0, '/workspace/mclaughlin-times/scripts')
import numpy as np
from PIL import Image, ImageDraw, ImageFont
import ascii_plate as A

NEWS = '/usr/share/fonts/truetype/sand-box/google/Newsreader/Newsreader-VariableFont_opsz,wght.ttf'
NEWS_I = '/usr/share/fonts/truetype/sand-box/google/Newsreader/Newsreader-Italic-VariableFont_opsz,wght.ttf'
INTER = '/usr/share/fonts/truetype/sand-box/google/Inter/Inter-VariableFont_opsz,wght.ttf'
MONO = A.PLEX['regular']
MONO_L = A.PLEX['light']


def font(path, size, weight=None):
    f = ImageFont.truetype(path, size)
    if weight:
        try:
            f.set_variation_by_axes([weight])
        except Exception:
            pass
    return f


def read_grid(path):
    lines = open(path, encoding='utf-8').read().rstrip('\n').split('\n')
    w = max(len(l) for l in lines)
    return [list(l.ljust(w)) for l in lines]


def draw_grid(d, grid, x0, y0, adv, size, fnt, color, tones=None, tone_colors=None, top_off=0):
    for r, line in enumerate(grid):
        for c, ch in enumerate(line):
            if ch == ' ':
                continue
            col = color
            if tones is not None and tone_colors is not None:
                col = tone_colors.get(int(tones[r, c]), color)
            d.text((x0 + c * adv, y0 + r * size + top_off), ch, font=fnt, fill=col)


def metrics(fnt, size):
    adv = fnt.getlength('M')
    asc, desc = fnt.getmetrics()
    return adv, (size - (asc + desc)) / 2.0


def hexrgb(s):
    s = s.lstrip('#')
    return tuple(int(s[i:i + 2], 16) for i in (0, 2, 4))
