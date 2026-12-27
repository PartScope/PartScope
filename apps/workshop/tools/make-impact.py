"""Regenerate the two limited coil marks used in the Waterforce photos.
These are estimated marking-tool dot shapes. Only observed characters are
present. The compound logo paths are kept out of the typeface."""
from pathlib import Path
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

ROWS = {
    'R': ('11110','10001','10001','11110','10100','10010','10001'),
    '1': ('00100','01100','00100','00100','00100','00100','01110'),
    '0': ('01110','10001','10001','10001','10001','10001','01110'),
    '2': ('01110','10001','00001','00110','01000','10000','11111'),
}
def glyph(rows,width,height):
    pen=TTGlyphPen(None)
    for y,row in enumerate(rows):
        for x,bit in enumerate(row):
            if bit=='0': continue
            cx=x*100+50
            cy=(6-y)*100+50
            # Four quadratic arcs at each pole, with control vertices at 45 degrees.
            dx,dy=round(width*.4142),round(height*.4142)
            a,b=round(width*.7071),round(height*.7071)
            pen.moveTo((cx+width,cy))
            for (px,py),(tx,ty) in [
                ((width,-dy),(a,-b)), ((dx,-height),(0,-height)),
                ((-dx,-height),(-a,-b)), ((-width,-dy),(-width,0)),
                ((-width,dy),(-a,b)), ((-dx,height),(0,height)),
                ((dx,height),(a,b)), ((width,dy),(width,0))]:
                pen.qCurveTo((cx+px,cy+py),(cx+tx,cy+ty))
            pen.closePath()
    return pen.glyph()
folder=Path(__file__).resolve().parents[1]/'lib'/'type'
for token,x,y in [('10',45,47),('22',41,32)]:
    tag='PartScopeImpact'+token
    title='PartScope Impact '+token
    fb=FontBuilder(1000,isTTF=True)
    order=['.notdef',*ROWS.keys()]
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap({ord(k):k for k in ROWS})
    glyphs={k:glyph(ROWS.get(k,()),x,y) for k in order}
    fb.setupGlyf(glyphs)
    fb.setupHorizontalMetrics({k:(600,0 if k=='.notdef' else glyphs[k].xMin) for k in order})
    fb.setupHorizontalHeader(ascent=800,descent=-100)
    fb.setupNameTable(dict(familyName=title,styleName='Regular',uniqueFontIdentifier=tag,
                           fullName=title,psName=tag,version='Version 1.0'))
    fb.setupOS2(sTypoAscender=800,sTypoDescender=-100,usWinAscent=800,usWinDescent=100)
    fb.setupPost()
    fb.setupMaxp()
    fb.font.recalcTimestamp=False
    fb.font['head'].created=fb.font['head'].modified=3859920000
    path=folder/(tag+'.ttf')
    fb.save(str(path))
    assert set(TTFont(path).getBestCmap())==set(map(ord,ROWS))
    print(path.name,path.stat().st_size)
