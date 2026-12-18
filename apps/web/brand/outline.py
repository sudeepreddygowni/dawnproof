"""Optional re-export of the fixed, two-line Hanken Grotesk artwork (FontTools 4.62.1)."""
import json
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

HERE = Path(__file__).resolve().parent
font = TTFont(HERE.parent / 'node_modules/@fontsource/hanken-grotesk/files/hanken-grotesk-latin-600-normal.woff')
assert font['head'].unitsPerEm == 1000
glyphs = font.getGlyphSet()
cmap = font.getBestCmap()


def outline(line):
    pen = SVGPathPen(glyphs)
    x = 0
    for char in line:
        glyph = glyphs[cmap[ord(char)]]
        # Tight display spacing with optical adjustments to the two open capitals.
        glyph.draw(TransformPen(pen, (1, 0, 0, -1, x, 0)))
        x += glyph.width - 37 - {'V': 62, 'A': 14}.get(char, 0)
    return pen.getCommands()


lines = ['Autonomous engineering.', 'Verified by morning.']
(HERE / 'headline.json').write_text(json.dumps({line: outline(line) for line in lines}, indent=2) + '\n')
