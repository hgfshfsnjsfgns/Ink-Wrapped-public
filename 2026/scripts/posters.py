"""Puts each emblem in front of its ink and saves the card pictures.
Usage: python posters.py INK_DIR EMBLEM_DIR   (from posters.mjs and emblems.py)"""
import glob, os, sys
from PIL import Image, ImageFilter

INK, EMBLEMS = sys.argv[1:3]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'ink')
SHAPES = {'landscape': ((1200, 630), (926, 316), 510, '-wide'), 'square': ((1080, 1080), (560, 292), 540, ''), 'portrait': ((1080, 1920), (540, 528), 880, '-tall')}

for path in sorted(glob.glob(EMBLEMS + '/*.png')):
    name = os.path.basename(path)[:-4]
    emblem = Image.open(path).convert('RGBA')
    box = emblem.getchannel('A').point(lambda a: 255 if a > 6 else 0).getbbox()
    emblem = emblem.crop(box); side = max(emblem.size)
    for shape, (size, (x, y), wide, tail) in SHAPES.items():
        source = f'{INK}/{name}-{shape}.png'
        if not os.path.exists(source): continue
        card = Image.open(source).convert('RGB').resize(size, Image.LANCZOS)
        k = wide / side; art = emblem.resize((round(emblem.width * k), round(emblem.height * k)), Image.LANCZOS)
        at = (round(x - art.width / 2), round(y - art.height / 2))
        for reach, drop, tone, strength in ((wide * .09, wide * .075, (60, 24, 140), .5), (wide * .025, wide * .02, (20, 6, 60), .42)):
            shade = Image.new('L', size); shade.paste(art.getchannel('A'), (at[0], round(at[1] + drop)))
            shade = shade.filter(ImageFilter.GaussianBlur(reach)).point(lambda a: round(a * strength))
            card.paste(Image.new('RGB', size, tone), (0, 0), shade)
        card.paste(art, at, art)
        card.save(f'{OUT}/{name}{tail}.jpg', quality=88, optimize=True, subsampling=0)


def partner(name, shape, ground, source, crop, scale, at, fade=None, grid=False):
    path = f'{INK}/{source}.png'
    if not os.path.exists(path): return
    size, tail = SHAPES[shape][0], SHAPES[shape][3]
    card = Image.new('RGB', size, ground)
    if grid:
        for x in range(30, size[0], 60):
            for y in range(30, size[1], 60): card.paste((206, 206, 210), (x, y, x + 3, y + 3))
    art = Image.open(path).convert('RGBA').crop(crop); art = art.resize((round(art.width * scale), round(art.height * scale)), Image.LANCZOS)
    mask = art.getchannel('A')
    if fade:
        ramp = Image.new('L', (size[0], 1)); ramp.putdata([round(255 * min(1, max(0, (x - fade[0]) / (fade[1] - fade[0]))) ** 1.6) for x in range(size[0])])
        full = Image.new('L', size); full.paste(mask, at); mask = Image.composite(full, Image.new('L', size), ramp.resize(size))
        layer = Image.new('RGB', size, ground); layer.paste(art.convert('RGB'), at); card.paste(layer, (0, 0), mask)
    else: card.paste(art, at, mask)
    card.save(f'{OUT}/{name}{tail}.jpg', quality=90, optimize=True, subsampling=0)


STORM = (700, 1180, 2200, 2520)
partner('nado', 'landscape', '#ededed', 'nado', STORM, .58, (470, -96), grid=True)
partner('nado', 'square', '#ededed', 'nado', STORM, .5, (190, -40), grid=True)
partner('nado', 'portrait', '#ededed', 'nado', STORM, .78, (-20, 60), grid=True)
partner('tydro', 'landscape', '#2b2f27', 'tydro-portrait', (0, 1300, 2160, 3400), .46, (300, -160), fade=(430, 900))
partner('tydro', 'square', '#2b2f27', 'tydro-square', (0, 0, 2160, 2160), .5, (0, -345))
partner('tydro', 'portrait', '#2b2f27', 'tydro-portrait', (0, 0, 2160, 3840), .5, (0, -650))
