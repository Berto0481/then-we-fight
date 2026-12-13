#!/usr/bin/env python3
"""Pet sprites: animated PMD SpriteCollab sheets (the meadow's art, and TamaPoke's) for the pet screen and the home
screen's partner. Everything else on the site keeps the game sprites.

For every Pokémon/form in map.json (mapping.py: Showdown id -> SpriteCollab path, only ones with animations):
    dist/<id>.png          one atlas with the animations the pet uses (only the facings it uses)
    dist/<id>-shiny.png    the same, shiny (when SpriteCollab has it)
    dist/<id>.json         { "a": { "Idle": { "fw", "fh", "d": [ticks at 60/s], "f": frames, "y": top in the atlas, "r": [facings] } } }
    dist/index.json        { "<id>": 1 | 2 }   (2: shiny too)
    dist/CREDITS.md, dist/_headers
Reads SpriteCollab from a local checkout when SPRITECOLLAB=<dir> is set (the GitHub workflow does a sparse clone),
otherwise from raw.githubusercontent.com.
    python3 pet-sprites/build.py               # everything in map.json
    python3 pet-sprites/build.py zeraora eevee # just these
"""
import io, json, os, sys, urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(HERE, 'dist')
RAW = 'https://raw.githubusercontent.com/PMDCollab/SpriteCollab/master'
LOCAL = os.environ.get('SPRITECOLLAB')
# the animations the pet uses, and which facings (0 down, 2 right, 6 left); [a, b] = the first one that exists
WANT = [('Idle', [0, 2, 6]), ('Walk', [2, 6]), ('Sleep', [0]), ('Eat', [0]), ('Hop', [0]), ('Pose', [0]), ('Nod', [0]),
        ('Charge', [0]), ('Rotate', [0]), (['Strike', 'Attack'], [0]), (['Cringe', 'Hurt'], [0])]

def read(rel):
    if LOCAL:
        with open(os.path.join(LOCAL, rel), 'rb') as f: return f.read()
    for attempt in range(4):
        try:
            with urllib.request.urlopen(f'{RAW}/{rel}', timeout=60) as r: return r.read()
        except urllib.error.HTTPError as e:
            if e.code == 404: raise FileNotFoundError(rel)
        except Exception: pass
    raise IOError(rel)

def atlas(folder):
    """-> (meta, image) for one SpriteCollab sprite folder, or None"""
    try: xml = ET.fromstring(read(f'{folder}/AnimData.xml'))
    except FileNotFoundError: return None
    anims = {a.findtext('Name'): a for a in xml.iter('Anim')}
    def resolve(n):
        a = anims.get(n)
        while a is not None and a.findtext('CopyOf'): a = anims.get(a.findtext('CopyOf'))
        return a
    blocks, meta = [], {}
    for names, rows in WANT:
        for n in names if isinstance(names, list) else [names]:
            a = resolve(n)
            if a is None or a.findtext('FrameWidth') is None: continue
            try: sheet = Image.open(io.BytesIO(read(f"{folder}/{a.findtext('Name')}-Anim.png"))).convert('RGBA')
            except FileNotFoundError: continue
            fw, fh = int(a.findtext('FrameWidth')), int(a.findtext('FrameHeight'))
            nrows = sheet.height // fh
            keep = [r for r in rows if r < nrows] or [0]
            part = Image.new('RGBA', (sheet.width, fh * len(keep)))
            for i, r in enumerate(keep): part.paste(sheet.crop((0, r * fh, sheet.width, (r + 1) * fh)), (0, i * fh))
            blocks.append((n, part))
            meta[n] = {'fw': fw, 'fh': fh, 'd': [int(x.text) for x in a.iter('Duration')], 'f': sheet.width // fw, 'r': keep if nrows > 1 else [0]}
            break
    if not {'Idle', 'Walk', 'Sleep'} <= set(meta): return None
    W, H = max(p.width for _, p in blocks), sum(p.height for _, p in blocks)
    img, y = Image.new('RGBA', (W, H)), 0
    for n, p in blocks: img.paste(p, (0, y)); meta[n]['y'] = y; y += p.height
    return {'a': meta}, img

def credits(folder, names):
    try: lines = read(f'{folder}/credits.txt').decode('utf-8', 'replace').splitlines()
    except Exception: return []
    who = []
    for l in lines:
        c = l.split('\t')
        if len(c) > 1:
            n = names.get(c[1], c[1])
            if n not in who: who.append(n)
    return who

def one(sid, info, names):
    base = 'sprite/' + info['p']
    got = atlas(base)
    if not got: return sid, None
    meta, img = got
    img.save(os.path.join(DIST, sid + '.png'), optimize=True)
    json.dump(meta, open(os.path.join(DIST, sid + '.json'), 'w'), separators=(',', ':'))
    shiny = False
    if info.get('shiny'):
        sh = atlas(base + ('/0001' if '/' in info['p'] else '/0000/0001'))
        if sh and sh[0]['a'].keys() == meta['a'].keys() and all(sh[0]['a'][k]['y'] == meta['a'][k]['y'] for k in meta['a']):
            sh[1].save(os.path.join(DIST, sid + '-shiny.png'), optimize=True); shiny = True
    return sid, {'shiny': shiny, 'who': credits(base, names), 'name': info['name']}

if __name__ == '__main__':
    os.makedirs(DIST, exist_ok=True)
    m = json.load(open(os.path.join(HERE, 'map.json')))
    only = sys.argv[1:]
    todo = {k: v for k, v in m.items() if not only or k in only}
    try:
        names = {}
        for l in read('credit_names.txt').decode('utf-8', 'replace').splitlines()[1:]:
            c = l.split('\t')
            if len(c) > 1: names[c[1]] = c[0]
    except Exception: names = {}
    idx_path = os.path.join(DIST, 'index.json')
    idx = json.load(open(idx_path)) if only and os.path.exists(idx_path) else {}
    cred = {}
    with ThreadPoolExecutor(int(os.environ.get('WORKERS', 12))) as ex:
        for n, (sid, r) in enumerate(ex.map(lambda kv: one(kv[0], kv[1], names), todo.items())):
            if r: idx[sid] = 2 if r['shiny'] else 1; cred[sid] = r
            if n % 50 == 0: print(n, '/', len(todo), flush=True)
    json.dump(idx, open(idx_path, 'w'), separators=(',', ':'), sort_keys=True)
    with open(os.path.join(DIST, 'CREDITS.md'), 'w') as f:
        f.write('# Pet sprite credits\n\nAnimated sprites from **PMD SpriteCollab** (https://sprites.pmdcollab.org), used under CC BY-NC 4.0.\n'
                'Pokémon is © Nintendo / Creatures / GAME FREAK. Non-commercial fan project.\n\n')
        for sid in sorted(cred): f.write(f"- **{cred[sid]['name']}**: {', '.join(cred[sid]['who']) or 'PMD SpriteCollab'}\n")
    open(os.path.join(DIST, '_headers'), 'w').write('/*\n  Access-Control-Allow-Origin: *\n  Cache-Control: public, max-age=604800\n')
    print(len(idx), 'sprites,', sum(v == 2 for v in idx.values()), 'with shiny')
