"""Génère shopify-theme/snippets/faction-emblem.liquid depuis les grilles 16 x 16 ci-dessous : python3 theme-tools/emblems.py"""
import pathlib
PAL={'K':'#242027','W':'#fff','R':'#c0392b','B':'#27408b','Y':'#f8c849','O':'#e8862e','G':'#4a7a3a','D':'#2f4f2a','S':'#b9bcc4','N':'#1b2440'}
ART={}
ART['joe']='''
..KKKKKKKKKKKK..
.KBBBBBBBBBBBBK.
.KBBBBBWWBBBBBK.
.KBBBBBWWBBBBBK.
.KBWWWWWWWWWWBK.
.KBBWWWWWWWWBBK.
.KBBBWWWWWWBBBK.
.KBBBWWWWWWBBBK.
.KBBWWWBBWWWBBK.
.KBBWWBBBBWWBBK.
.KRRRRRRRRRRRRK.
.KWWWWWWWWWWWWK.
..KRRRRRRRRRRK..
...KWWWWWWWWK...
....KRRRRRRK....
.....KKKKKK.....'''
ART['cobra']='''
....KKKKKKKK....
..KKRRRRRRRRKK..
.KRRRRRRRRRRRRK.
KRRRKKRRRRKKRRRK
KRRRYKRRRRKYRRRK
KRRRRRRRRRRRRRRK
KRRRRRRKKRRRRRRK
KRRRRKKKKKKRRRRK
.KRRRKWKKWKRRRK.
.KRRRRKKKKRRRRK.
..KRRRRRRRRRRK..
...KKRRRRRRKK...
.....KRRRRK.....
.....KRRRRK.....
....KRRRRRRK....
....KKKKKKKK....'''
ART['tiger']='''
.KK..........KK.
KOOK........KOOK
KOWOKKKKKKKKOWOK
KOOOOOOKKOOOOOOK
.KOOKOOKKOOKOOK.
.KOOOOOOOOOOOOK.
KKOWWKOOOOKWWOKK
KOOWKKOOOOKKWOOK
KKOOOOOOOOOOOOKK
KOOOOOWKKWOOOOOK
.KKOOWWKKWWOOKK.
.KOOWWWWWWWWOOK.
..KOWKWWWWKWOK..
...KWWKKKKWWK...
....KWWWWWWK....
.....KKKKKK.....'''
rows=ART['cobra'].strip().split('\n')
ART['python']='\n'.join(''.join(('Y' if (x+y)%4==0 and (x-y)%4==0 else 'D') if c=='R' else ('R' if c=='Y' else c) for x,c in enumerate(r)) for y,r in enumerate(rows))
ART['night']='''
....KKKKKKKK....
..KKNNNNNNNNKK..
.KNNNNNNNNNNNNK.
.KNNNYYYNNNNNNK.
KNNNYYYNNNNNWNNK
KNNYYYNNNNNNNNNK
KNNYYYNNNNWNNNNK
KNNYYYNNNNNNNNNK
KNNYYYNNNNNNNWNK
KNNYYYYNNNNNNNNK
KNNNYYYYNNYYNNNK
KNNNNYYYYYYYNNNK
.KNNNNYYYYYNNNK.
.KNNNNNNNNNNNNK.
..KKNNNNNNNNKK..
....KKKKKKKK....'''
ART['dreadnok']='''
.......RR.......
......RRRR......
....KKRRRRKK....
...KWWRRRRWWK...
..KWWWWWWWWWWK..
.KWWWWWWWWWWWWK.
.KWKKKWWWWKKKWK.
.KWKRKWWWWKRKWK.
.KWKKKWWWWKKKWK.
.KWWWWWKKWWWWWK.
..KWWWWKKWWWWK..
...KKWWWWWWKK...
....KWKWWKWK....
....KWKWWKWK....
....KKKKKKKK....
................'''
ART['iron']='''
.....KKKKKK.....
....KSSSSSSK....
...KSSSSSSSSK...
..KSSWSSSSSSSK..
..KSWSSSSSSSSK..
..KSSSSSSSSSSK..
..KKKKSSSSKKKK..
..KSRRKSSKRRSK..
..KSKKSSSSKKSK..
..KSSSSKKSSSSK..
..KSSSSKKSSSSK..
...KSSSSSSSSK...
...KSKKKKKKSK...
....KSSSSSSK....
.....KSSSSK.....
......KKKK......'''
ART['action']='''
.KKKKKKKKKKKKKK.
.KRRRRRRRRRRRRK.
.KRRRRRRRYYYRRK.
.KRRRRRRYYYRRRK.
.KRRRRRYYYRRRRK.
.KRRRRYYYRRRRRK.
.KRRRYYYYYYYRRK.
.KRRRRRRYYYRRRK.
.KRRRRRYYYRRRRK.
.KRRRRYYYRRRRRK.
..KRRYYYRRRRRK..
..KRRYYRRRRRRK..
...KRYRRRRRRK...
....KRRRRRRK....
.....KRRRRK.....
......KKKK......'''
def paths(art):
    rows=art.strip().split('\n'); assert len(rows)==16 and all(len(r)==16 for r in rows),[len(r) for r in rows]
    by={}
    for y,r in enumerate(rows):
        x=0
        while x<16:
            c=r[x]; x2=x
            while x2<16 and r[x2]==c: x2+=1
            if c!='.': by.setdefault(c,[]).append(f"M{x} {y}h{x2-x}v1H{x}z")
            x=x2
    return ''.join(f'<path fill="{PAL[c]}" d="{"".join(d)}"/>' for c,d in by.items())
out=['{%- comment -%}Emblèmes de faction en pixel art, grille 16 x 16. Dessins originaux, générés depuis theme-tools/emblems.py.{%- endcomment -%}',
'<svg class="emblem emblem-{{ name }}" width="64" height="64" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true" focusable="false">','  {% case name %}']
for k,a in ART.items():
    out.append(f"    {{% when '{k}' %}}{paths(a)}")
out+=['  {% endcase %}','</svg>']
open(pathlib.Path(__file__).parent.parent / 'shopify-theme/snippets/faction-emblem.liquid','w').write('\n'.join(out)+'\n')
