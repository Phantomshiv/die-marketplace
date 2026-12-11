"""Génère shopify-theme/snippets/faction-emblem.liquid : python3 theme-tools/emblems.py
Écussons de faction façon insigne brodé, dessins originaux (pas les logos Hasbro)."""
import math, pathlib

K, W, R, B, Y, O, G, S, N = '#242027', '#fff', '#c0392b', '#27408b', '#f8c849', '#e8862e', '#4a7a3a', '#c9ccd3', '#1b2440'
SHIELD = 'M8 6h48v30c0 12-10 20-24 24C18 56 8 48 8 36z'
SHIELD_IN = 'M12.5 10.5h39v25.500c0 9.500-8 16-19.500 19.500C20.500 52 12.500 45.500 12.500 36z'
HEX = '32,4 56,18 56,46 32,60 8,46 8,18'
HEX_IN = '32,9.500 51.500,20.700 51.500,43.300 32,54.500 12.500,43.300 12.500,20.700'
STITCH = 'fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1" stroke-dasharray="3 2"'

def patch(shape, fill):
    if shape == 'shield':
        return f'<path d="{SHIELD}" fill="{fill}" stroke="{K}" stroke-width="3" stroke-linejoin="round"/><path d="{SHIELD_IN}" {STITCH}/>'
    if shape == 'hex':
        return f'<polygon points="{HEX}" fill="{fill}" stroke="{K}" stroke-width="3" stroke-linejoin="round"/><polygon points="{HEX_IN}" {STITCH}/>'
    return f'<circle cx="32" cy="32" r="27" fill="{fill}" stroke="{K}" stroke-width="3"/><circle cx="32" cy="32" r="22.500" {STITCH}/>'

def star(cx, cy, outer, inner, points=5, turn=-90):
    pts = []
    for i in range(points * 2):
        r = outer if i % 2 == 0 else inner
        a = math.radians(turn + i * 180 / points)
        pts.append(f'{cx + r * math.cos(a):.1f},{cy + r * math.sin(a):.1f}')
    return ' '.join(pts)

def poly(points, fill, stroke=K, width=2):
    return f'<polygon points="{points}" fill="{fill}" stroke="{stroke}" stroke-width="{width}" stroke-linejoin="round"/>'

ART = {
    'joe': patch('shield', B) + poly(star(32, 26, 15, 6.200), W)
        + f'<path d="M18 46l14 6 14-6" fill="none" stroke="{R}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>',
    'cobra': patch('hex', R)
        + f'<path d="M32 13c-11 0-17 8-17 17 0 8 5 12 9 14l-3 8h22l-3-8c4-2 9-6 9-14 0-9-6-17-17-17z" fill="{K}"/>'
        + f'<path d="M21 27l8 3-1 4zM43 27l-8 3 1 4z" fill="{Y}"/><path d="M32 38v7m0 0l-3 4m3-4l3 4" fill="none" stroke="{Y}" stroke-width="2" stroke-linecap="round"/>',
    'tiger': patch('shield', O)
        + ''.join(f'<path d="M{x} 14h7l-9 32h-7z" fill="{K}"/>' for x in (21, 33, 45))
        + f'<path d="M14 14h8l-4 12h-4z" fill="{Y}"/>',
    'python': patch('hex', '#59664b')
        + poly('32,16 46,32 32,48 18,32', Y) + poly('32,25 38,32 32,39 26,32', R, K, 1.500)
        + poly('14,26 19,32 14,38', Y, K, 1.500) + poly('50,26 45,32 50,38', Y, K, 1.500),
    'night': patch('circle', N)
        + f'<path d="M37 13a19 19 0 1 0 13 31a15 15 0 1 1-13-31z" fill="{Y}" stroke="{K}" stroke-width="2" stroke-linejoin="round"/>'
        + poly(star(44, 24, 5, 2), W, K, 1),
    'dreadnok': patch('circle', '#3a3238')
        + poly(star(32, 32, 22, 16, 12), S) + f'<circle cx="32" cy="32" r="6" fill="{R}" stroke="{K}" stroke-width="2"/>',
    'iron': patch('shield', '#6f737c')
        + f'<path d="M20 15h24l4 10v11l-8 13H24l-8-13V25z" fill="{S}" stroke="{K}" stroke-width="2" stroke-linejoin="round"/>'
        + f'<rect x="21" y="27" width="22" height="5" fill="{R}" stroke="{K}" stroke-width="1.500"/><path d="M32 36v8" stroke="{K}" stroke-width="2" stroke-linecap="round"/>',
    'action': patch('shield', R) + poly('37,9 18,36 30,36 26,56 46,27 34,27', Y),
    'slaughter': patch('shield', G)
        + ''.join(f'<path d="M17 {y}l15-11 15 11" fill="none" stroke="{Y}" stroke-width="5" stroke-linejoin="miter"/>' for y in (26, 36, 46)),
    'battleforce': patch('hex', '#2b6f8a')
        + poly('32,13 50,45 14,45', W) + poly('32,25 41,41 23,41', '#3aa6c9', K, 1.500),
    'sky': patch('circle', B)
        + f'<path d="M14 30a18 15 0 0 1 36 0z" fill="{W}" stroke="{K}" stroke-width="2" stroke-linejoin="round"/>'
        + f'<path d="M14 30l18 17 18-17M26 30l6 17 6-17" fill="none" stroke="{W}" stroke-width="1.500"/>'
        + poly(star(32, 49, 6, 2.500), Y, K, 1),
    'eco': patch('circle', '#3f7a2a')
        + f'<path d="M18 47C17 27 29 16 48 16c1 19-10 31-30 31z" fill="#b7e36b" stroke="{K}" stroke-width="2" stroke-linejoin="round"/>'
        + f'<path d="M18 47l25-26M28 37v-9m0 9h9" fill="none" stroke="{K}" stroke-width="1.500" stroke-linecap="round"/>',
    'ninja': patch('circle', N)
        + poly(star(32, 32, 23, 7, 4, -45), S) + f'<circle cx="32" cy="32" r="4" fill="{R}" stroke="{K}" stroke-width="1.500"/>',
    'brigade': patch('circle', '#5a3590')
        + f'<circle cx="32" cy="32" r="11" fill="{Y}" stroke="{K}" stroke-width="2"/>'
        + f'<ellipse cx="32" cy="32" rx="22" ry="6" transform="rotate(-20 32 32)" fill="none" stroke="{W}" stroke-width="2.500"/>'
        + poly(star(46, 17, 4, 1.600), W, K, 0.800),
    'oktober': patch('circle', '#8f1d1d') + poly(star(32, 33, 19, 7.800), Y),
}

out = ['{%- comment -%}Écussons de faction façon insigne brodé. Dessins originaux, générés depuis theme-tools/emblems.py.{%- endcomment -%}',
       '<svg class="emblem emblem-{{ name }}" width="64" height="64" viewBox="0 0 64 64" aria-hidden="true" focusable="false">', '  {% case name %}']
for k, a in ART.items():
    out.append(f"    {{% when '{k}' %}}{a}")
out += ['  {% endcase %}', '</svg>']
(pathlib.Path(__file__).parent.parent / 'shopify-theme/snippets/faction-emblem.liquid').write_text('\n'.join(out) + '\n')
