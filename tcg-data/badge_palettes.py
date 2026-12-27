# Five smoke colors for each set's badge (badges.js / badges-art.js): the logo's own main colors, made vivid.
# The site can't read the logo images itself (the image servers don't allow it), so this runs here and saves
# app/public/tcg/badge-palettes.json = { setId: ['#rrggbb' × 5] }.
import colorsys, io, json, os, sys, urllib.request
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SETS = json.load(open(os.path.join(ROOT, 'app/public/tcg/sets.json')))
OUT = os.path.join(ROOT, 'app/public/tcg/badge-palettes.json')
DEFAULT = ['#14d6c8', '#2ee86c', '#a24cf0', '#ffb22e', '#ff3ea5']

def hexof(h, s, v):
    r, g, b = colorsys.hsv_to_rgb(h % 1, s, v)
    return '#%02x%02x%02x' % (round(r * 255), round(g * 255), round(b * 255))

def palette(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'atwf-badges'})
    im = Image.open(io.BytesIO(urllib.request.urlopen(req, timeout=30).read())).convert('RGBA')
    im.thumbnail((128, 128))
    bins = {}
    for r, g, b, a in im.getdata():
        if a < 160: continue
        h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
        if s < 0.3 or v < 0.25: continue
        k = int(h * 24) % 24
        x = bins.setdefault(k, [0, 0, 0])
        x[0] += s; x[1] += h * s; x[2] += 1
    picked = []
    for k, (w, hs, n) in sorted(bins.items(), key=lambda kv: -kv[1][0]):
        h = hs / w
        if w < 4: break
        if all(min(abs(h - p), 1 - abs(h - p)) >= 40 / 360 for p in picked): picked.append(h)
        if len(picked) == 5: break
    if not picked: return None
    # fewer than five: neighbours of the logo's colors (so the smoke stays in its family), then contrasts
    extra = [p + d for d in (50 / 360, -50 / 360, 0.5) for p in picked]
    for h in extra:
        if len(picked) >= 5: break
        if all(min(abs(h % 1 - p % 1), 1 - abs(h % 1 - p % 1)) >= 28 / 360 for p in picked): picked.append(h % 1)
    while len(picked) < 5: picked.append(picked[len(picked) % max(1, len(picked))] + 0.08)
    return [hexof(h, 0.82, 1.0) for h in picked[:5]]

out = {}
for s in SETS:
    url = s.get('logo')
    if not url: continue
    try:
        p = palette(url)
        if p: out[s['id']] = p
        print(s['id'], p, flush=True)
    except Exception as e:
        print('skip', s['id'], e, file=sys.stderr)
json.dump(out, open(OUT, 'w'), indent=0)
print(len(out), 'palettes')
