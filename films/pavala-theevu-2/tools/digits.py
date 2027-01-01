"""Numerals of the title face as a three.js font (needs brotli)."""
import json
from fontTools.ttLib import TTFont
from fontTools.pens.basePen import BasePen
f = TTFont('src/assets/tamil-latin.woff2')
if 'fvar' in f:
    from fontTools.varLib.instancer import instantiateVariableFont as iv
    f = iv(f, {a.axisTag: a.maxValue for a in f['fvar'].axes if a.axisTag == 'wght'})
gs = f.getGlyphSet(); cm = f.getBestCmap(); G = {}
class P(BasePen):
    def __init__(s, g): super().__init__(g); s.o = []
    def _moveTo(s, p): s.o += ['m', *map(round, p)]
    def _lineTo(s, p): s.o += ['l', *map(round, p)]
    def _curveToOne(s, a, b, c): s.o += ['b', *map(round, (*c, *a, *b))]
    def _qCurveToOne(s, a, b): s.o += ['q', *map(round, (*b, *a))]
for c in '0123456789':
    p = P(gs); gs[cm[ord(c)]].draw(p); G[c] = {'ha': gs[cm[ord(c)]].width, 'o': ' '.join(map(str, p.o))}
json.dump({'glyphs': G, 'familyName': 'Baloo Thambi 2', 'resolution': f['head'].unitsPerEm, 'boundingBox': {'yMin': -200, 'yMax': 1000, 'xMin': 0, 'xMax': 1000}, 'underlineThickness': 50}, open('src/assets/digits.json', 'w'))
