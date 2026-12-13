#!/usr/bin/env python3
"""Pet sprites: animated PMD SpriteCollab sheets (the same art as the background meadow, and the art TamaPoke uses)
for the pet screen and the home screen's partner. Everything else on the site keeps the game sprites.

  python3 pet-sprites/build.py              # every Pokémon in LIST below
  python3 pet-sprites/build.py zeraora      # just these (Showdown ids)

Writes app/public/pet/<id>/<Anim>.png (and <id>-shiny/...) plus app/public/pet/index.json:
  { "<id>": { "dex": "0807", "shiny": true, "anims": { "Idle": { "fw", "fh", "d": [ticks at 60/s], "frames", "rows" }, ... } } }
Sprites: PMD SpriteCollab (CC BY-NC 4.0), credits per Pokémon in app/public/pet/CREDITS.md.
"""
import io, json, os, sys, urllib.request
import xml.etree.ElementTree as ET
from PIL import Image

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, '..', 'app', 'public', 'pet')
RAW = 'https://raw.githubusercontent.com/PMDCollab/SpriteCollab/master'
# what the pet screen uses: daily life, eating, sleeping, playing, reacting
ANIMS = ['Idle', 'Walk', 'Sleep', 'Eat', 'Hop', 'Pose', 'Attack', 'Strike', 'Hurt', 'Cringe', 'Charge', 'Rotate', 'Double', 'Nod', 'DeepBreath', 'Sit', 'Shake', 'Laying', 'Wake']
LIST = {'zeraora': '0807'}  # Showdown id -> national dex (forms: '0807/0001' style paths later)

def get(url):
    with urllib.request.urlopen(url, timeout=60) as r: return r.read()

def build(key, dex):
    entry = {'dex': dex, 'anims': {}}
    for shiny in (False, True):
        base = f'{RAW}/sprite/{dex}' + ('/0000/0001' if shiny else '')
        try: xml = ET.fromstring(get(base + '/AnimData.xml'))
        except Exception as e:
            if shiny: entry['shiny'] = False; continue
            raise
        anims = {a.findtext('Name'): a for a in xml.iter('Anim')}
        folder = os.path.join(OUT, key + ('-shiny' if shiny else ''))
        os.makedirs(folder, exist_ok=True)
        for name in ANIMS:
            a = anims.get(name)
            if a is None: continue
            src = a.findtext('CopyOf') or name
            s = anims.get(src)
            if s is None or s.findtext('FrameWidth') is None: continue
            fw, fh = int(s.findtext('FrameWidth')), int(s.findtext('FrameHeight'))
            d = [int(x.text) for x in s.iter('Duration')]
            png = get(f'{base}/{src}-Anim.png')
            im = Image.open(io.BytesIO(png))
            frames, rows = im.width // fw, im.height // fh
            im.save(os.path.join(folder, name + '.png'), optimize=True)
            if not shiny: entry['anims'][name] = {'fw': fw, 'fh': fh, 'd': d, 'frames': frames, 'rows': rows}
        if shiny: entry['shiny'] = True
        # credits (sprite authors)
        if not shiny:
            try: entry['credit'] = get(f'{base}/credits.txt').decode('utf-8', 'replace').strip().splitlines()[:3]
            except Exception: pass
    return entry

if __name__ == '__main__':
    keys = sys.argv[1:] or list(LIST)
    idx_path = os.path.join(OUT, 'index.json')
    idx = json.load(open(idx_path)) if os.path.exists(idx_path) else {}
    for k in keys:
        idx[k] = build(k, LIST[k]); print(k, sorted(idx[k]['anims']), 'shiny' if idx[k].get('shiny') else '')
    os.makedirs(OUT, exist_ok=True)
    json.dump(idx, open(idx_path, 'w'), separators=(',', ':'))
