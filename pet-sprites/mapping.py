"""Showdown id -> PMD SpriteCollab path ('0006/0001'), for every Pokémon and form the site knows that has
animated sprites (at least Idle, Walk and Sleep). Uses SpriteCollab's tracker.json (names of species and forms)."""
import json, re, urllib.request, os

RAW = 'https://raw.githubusercontent.com/PMDCollab/SpriteCollab/master'
HERE = os.path.dirname(os.path.abspath(__file__))
NEED = {'Idle', 'Walk', 'Sleep'}
norm = lambda s: re.sub(r'[^a-z0-9]', '', s.lower().replace('♀', 'f').replace('♂', 'm').replace('é', 'e'))
# Showdown form words -> SpriteCollab form names (both normalised)
FORM = {'gmax': 'gigantamax', 'megax': 'megax', 'megay': 'megay', 'mega': 'mega', 'alola': 'alola', 'galar': 'galar',
        'hisui': 'hisui', 'paldea': 'paldea', 'primal': 'primal', 'origin': 'origin', 'therian': 'therian', 'f': 'female',
        'spikyeared': 'spiky', 'sandy': 'sand', 'bluestriped': 'blue', 'whitestriped': 'white', 'paldeacombat': 'paldea'}

def tracker():
    path = os.path.join(HERE, 'tracker.json')
    if not os.path.exists(path):
        open(path, 'wb').write(urllib.request.urlopen(RAW + '/tracker.json', timeout=120).read())
    return json.load(open(path))

def ours():
    d = json.load(open(os.path.join(HERE, '..', 'app', 'public', 'data', 'pokemon.json')))
    out = {}
    for m in d:
        for x in [m] + m.get('e', []) + m.get('v', []):
            out.setdefault(x['s'], (x['n'], m['b'] if x is m else None))
    return out

def has(node): return NEED <= set(node.get('sprite_files') or [])

def build():
    t = tracker()
    by_name = {norm(v['name']): k for k, v in t.items() if v.get('name')}
    res = {}
    for sid, (name, base) in ours().items():
        # base species name: the part before a form suffix ("Charizard-Mega-X" -> Charizard)
        parts = name.split('-')
        dex = None
        for i in range(len(parts), 0, -1):
            key = norm('-'.join(parts[:i]))
            if key in by_name: dex = by_name[key]; form = norm(''.join(parts[i:])); break
        if not dex: continue
        node, path = t[dex], dex
        if form:
            want = FORM.get(form, form)
            sub = next((k for k, v in (node.get('subgroups') or {}).items() if k != '0000' and norm(v.get('name', '')) == want), None)
            if not sub: continue
            node, path = node['subgroups'][sub], f'{dex}/{sub}'
        if not has(node): continue
        # shiny: <path>/0000/0001 for a base species, <path>/0001 for a form
        sh = (node.get('subgroups') or {}).get('0001') if form else ((node.get('subgroups') or {}).get('0000') or {}).get('subgroups', {}).get('0001')
        res[sid] = {'p': path, 'shiny': bool(sh and has(sh)), 'name': name}
    return res

if __name__ == '__main__':
    r = build()
    json.dump(r, open(os.path.join(HERE, 'map.json'), 'w'), indent=0, sort_keys=True)
    print(len(r), 'with sprites;', sum(v['shiny'] for v in r.values()), 'with shiny')
