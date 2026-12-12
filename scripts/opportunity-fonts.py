"""Build static PDF glyph packs from the Google Fonts Noto variable TTFs.

Run with fonttools installed. Input directory contains oi-{ar,ru,sc}.ttf
and their OFL licenses as oi-{ar,ru,sc}.txt. No runtime font service.
"""
import json
import shutil
import sys
import unicodedata
import zlib
from pathlib import Path
from fontTools.pens.basePen import BasePen
from fontTools.ttLib import TTFont


class PdfPen(BasePen):
    def __init__(self, glyphs):
        super().__init__(glyphs)
        self.ops = []

    def emit(self, op, *points):
        self.ops.extend(str(round(v)) for point in points for v in point)
        self.ops.append(op)

    def _moveTo(self, p):
        self.emit('m', p)

    def _lineTo(self, p):
        self.emit('l', p)

    def _curveToOne(self, a, b, c):
        self.emit('c', a, b, c)

    def _closePath(self):
        self.emit('h')


source = Path(sys.argv[1])
dest = Path(__file__).resolve().parents[1] / 'public' / 'report-fonts'
dest.mkdir(exist_ok=True)
packs = {}
for key, ranges in [
    ('ru', [(0x100, 0x24f), (0x400, 0x52f), (0x1e00, 0x1eff), (0x2080, 0x2089)]),
    ('ar', [(0x600, 0x6ff), (0xfe70, 0xfefc)]),
    ('sc', [(0x3000, 0x303f), (0x4e00, 0x9fff), (0xff01, 0xff60)]),
]:
    shutil.copyfile(source / f'oi-{key}.txt', dest / f'OFL-{key}.txt')
    font = TTFont(source / f'oi-{key}.ttf')
    assert font['head'].unitsPerEm == 1000
    glyphs = font.getGlyphSet(location={'wght': 400})
    for code, name in font.getBestCmap().items():
        if not any(start <= code <= end for start, end in ranges):
            continue
        glyph = glyphs[name]
        pen = PdfPen(glyphs)
        glyph.draw(pen)
        pack = str(code >> 10) if 0x4e00 <= code <= 0x9fff else 'common'
        packs.setdefault(pack, {})[chr(code)] = [round(glyph.width), ' '.join(pen.ops)]

forms = {}
for code in range(0xfe70, 0xfefd):
    parts = unicodedata.decomposition(chr(code)).split()
    if len(parts) == 2 and chr(code) in packs['common']:
        base = chr(int(parts[1], 16))
        forms.setdefault(base, {})[parts[0][1:-1]] = chr(code)
packs['common']['forms'] = forms
for pack, data in packs.items():
    raw = json.dumps(data, ensure_ascii=False, separators=(',', ':')).encode()
    (dest / f'{pack}.bin').write_bytes(zlib.compress(raw, 9))
