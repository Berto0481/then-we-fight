#!/usr/bin/env python3
"""Pet sprites: animated PMD SpriteCollab sheets (the meadow's art, and TamaPoke's) for the pet screen and the home
screen's partner. Everything else on the site keeps the game sprites.

For every Pokémon/form in map.json (mapping.py: Showdown id -> SpriteCollab path, only ones with animations):
    dist/<id>.png          one atlas with the animations the pet uses (only the facings it uses)
    dist/<id>-shiny.png    the same, shiny (when SpriteCollab has it)
    dist/<id>.json         { "a": { "Idle": { "fw", "fh", "d": [ticks at 60/s], "f": frames, "y": top in the atlas, "r": [facings] } } }
    dist/index.json        { "<id>": 1 | 2 }   (2: shiny too)
    dist/face/<id>.png     its PMD emotion portraits for battle emotes: 40×40 each, one per FACES emotion in a row
                           (row 2: shiny, when SpriteCollab has shiny portraits); also MissingNo (Claudio's partner)
    dist/faces.json        { "<id>": [mask of the emotions it has (bit i = FACES[i]), 1 if shiny row] }
    dist/CREDITS.md, dist/_headers
Reads SpriteCollab from a local checkout when SPRITECOLLAB=<dir> is set (the GitHub workflow does a sparse clone),
otherwise from raw.githubusercontent.com.
    python3 pet-sprites/build.py               # everything in map.json
    python3 pet-sprites/build.py zeraora eevee # just these
"""
import io, json, os, sys, time, urllib.request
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
    for attempt in range(8):  # GitHub's raw files rate-limit now and then: back off and try again
        try:
            with urllib.request.urlopen(f'{RAW}/{rel}', timeout=60) as r: return r.read()
        except urllib.error.HTTPError as e:
            if e.code == 404: raise FileNotFoundError(rel)
        except Exception: pass
        time.sleep(min(60, 2 ** attempt))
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

FACES = ['Normal', 'Happy', 'Joyous', 'Angry', 'Surprised', 'Crying', 'Sad', 'Determined', 'Inspired', 'Sigh', 'Dizzy', 'Teary-Eyed', 'Worried']
TRACKER = None
def tnode(path):
    global TRACKER
    if TRACKER is None: TRACKER = json.load(open(os.path.join(HERE, 'tracker.json')))
    parts = path.split('/'); n = TRACKER.get(parts[0])
    for q in parts[1:]: n = n and (n.get('subgroups') or {}).get(q)
    return n
def faces(sid, p):
    """-> [mask, shiny] after writing dist/face/<sid>.png, or None"""
    def row(path):
        n = tnode(path)
        have = (n or {}).get('portrait_files') or {}
        if 'Normal' not in have: return None, 0
        img, mask = Image.new('RGBA', (40 * len(FACES), 40)), 0
        for i, e in enumerate(FACES):
            if e not in have: continue
            try: im = Image.open(io.BytesIO(read(f'portrait/{path}/{e}.png'))).convert('RGBA')
            except Exception: continue
            img.paste(im.resize((40, 40)), (40 * i, 0)); mask |= 1 << i
        return img, mask
    img, mask = row(p)
    if not img: return None
    sh, smask = row(p + ('/0001' if '/' in p else '/0000/0001'))
    out = Image.new('RGBA', (img.width, 80 if sh else 40)); out.paste(img, (0, 0))
    if sh: out.paste(sh, (0, 40))
    os.makedirs(os.path.join(DIST, 'face'), exist_ok=True)
    out.save(os.path.join(DIST, 'face', sid + '.png'), optimize=True)
    return [mask, 1 if sh and smask == mask else 0]

def one(sid, info, names):
    # (faces first: a Pokémon whose animation is missing can still have portraits)
    face = faces(sid, info['p'])
    base = 'sprite/' + info['p']
    got = atlas(base)
    if not got: return sid, ({'face': face} if face else None)
    meta, img = got
    img.save(os.path.join(DIST, sid + '.png'), optimize=True)
    json.dump(meta, open(os.path.join(DIST, sid + '.json'), 'w'), separators=(',', ':'))
    shiny = False
    if info.get('shiny'):
        sh = atlas(base + ('/0001' if '/' in info['p'] else '/0000/0001'))
        if sh and sh[0]['a'].keys() == meta['a'].keys() and all(sh[0]['a'][k]['y'] == meta['a'][k]['y'] for k in meta['a']):
            sh[1].save(os.path.join(DIST, sid + '-shiny.png'), optimize=True); shiny = True
    return sid, {'shiny': shiny, 'who': credits(base, names), 'name': info['name'], 'face': face, 'whoFace': credits('portrait/' + info['p'], names) if face else []}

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
    if not only or 'missingno' in only: todo['missingno'] = {'name': 'MissingNo.', 'p': '0000', 'faceOnly': True}  # Claudio's partner
    fpath = os.path.join(DIST, 'faces.json')
    fidx = json.load(open(fpath)) if only and os.path.exists(fpath) else {}
    cred = {}
    with ThreadPoolExecutor(int(os.environ.get('WORKERS', 12))) as ex:
        for n, (sid, r) in enumerate(ex.map(lambda kv: one(kv[0], kv[1], names) if not kv[1].get('faceOnly') else (kv[0], {'face': faces(kv[0], kv[1]['p']), 'name': kv[1]['name'], 'who': [], 'whoFace': credits('portrait/' + kv[1]['p'], names)}), todo.items())):
            if r and r.get('face'): fidx[sid] = r['face']
            if r and 'shiny' in r: idx[sid] = 2 if r['shiny'] else 1; cred[sid] = r
            elif r and r.get('face'): cred[sid] = r
            if n % 50 == 0: print(n, '/', len(todo), flush=True)
    json.dump(idx, open(idx_path, 'w'), separators=(',', ':'), sort_keys=True)
    json.dump(fidx, open(fpath, 'w'), separators=(',', ':'), sort_keys=True)
    with open(os.path.join(DIST, 'CREDITS.md'), 'w') as f:
        f.write('# Pet sprite credits\n\nAnimated sprites from **PMD SpriteCollab** (https://sprites.pmdcollab.org), used under CC BY-NC 4.0.\n'
                'Pokémon is © Nintendo / Creatures / GAME FREAK. Non-commercial fan project.\n\n')
        for sid in sorted(cred):
            if cred[sid].get('who'): f.write(f"- **{cred[sid]['name']}**: {', '.join(cred[sid]['who'])}\n")
        f.write('\n## Emote portraits\n\nEmotion portraits from **PMD SpriteCollab**, used under CC BY-NC 4.0.\n\n')
        for sid in sorted(cred):
            if cred[sid].get('face'): f.write(f"- **{cred[sid]['name']}**: {', '.join(cred[sid].get('whoFace') or []) or 'PMD SpriteCollab'}\n")
    open(os.path.join(DIST, '_headers'), 'w').write('/*\n  Access-Control-Allow-Origin: *\n  Cache-Control: public, max-age=604800\n')
    print(len(idx), 'sprites,', sum(v == 2 for v in idx.values()), 'with shiny')
