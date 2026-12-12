"""Builds the TCG card data for the site from the open Pokémon TCG data (github.com/PokemonTCG/pokemon-tcg-data, MIT).

  python3 tcg-data/build.py <path to a clone of pokemon-tcg-data>

Writes app/public/tcg/sets.json (the booster sets you can buy) and app/public/tcg/cards/<set>.json (each set's cards).
Only sets that were sold in booster packs; galleries / shiny vaults / classic collections are folded into the set whose
packs they came in. Each card gets a rarity tier used for pack odds and sell prices:
  C common, U uncommon, R rare, H holo rare, 1/2/3 hits (1: ex/GX/V-type, 2: ultra/illustration, 3: secret/special)
"""
import json, os, re, sys

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(__file__), '..', 'app', 'public', 'tcg')
TIER = {
	'Common': 'C', None: 'C', 'Uncommon': 'U', 'Rare': 'R', 'Rare Holo': 'H',
	'Double Rare': '1', 'Rare Holo EX': '1', 'Rare Holo ex': '1', 'Rare Holo GX': '1', 'Rare Holo V': '1', 'Holo Rare V': '1',
	'Rare Holo LV.X': '1', 'Rare BREAK': '1', 'Rare Prime': '1', 'Rare Prism Star': '1', 'Radiant Rare': '1', 'Amazing Rare': '1',
	'ACE SPEC Rare': '1', 'Rare ACE': '1', 'LEGEND': '1', 'Rare Shining': '1', 'Pikachu Rare': '1', 'Classic Collection': '1',
	'Trainer Gallery Rare Holo': '1',
	'Rare Ultra': '2', 'Ultra Rare': '2', 'Illustration Rare': '2', 'Rare Holo VMAX': '2', 'Holo Rare VMAX': '2',
	'Rare Holo VSTAR': '2', 'Holo Rare VSTAR': '2', 'Rare Shiny': '2', 'Shiny Rare': '2', 'Rare Holo Star': '2',
	'MEGA_ATTACK_RARE': '2', 'Black White Rare': '2', 'Futuristic Rare': '2',
	'Rare Secret': '3', 'Rare Rainbow': '3', 'Special Illustration Rare': '3', 'Hyper Rare': '3', 'Rare Shiny GX': '3',
	'Shiny Ultra Rare': '3', 'Mega Hyper Rare': '3',
}
NICE = {'MEGA_ATTACK_RARE': 'Mega Attack Rare'}
# sub-sets that came in another set's packs
PARENT = {'sma': 'sm115', 'swsh45sv': 'swsh45', 'cel25c': 'cel25', 'swsh9tg': 'swsh9', 'swsh10tg': 'swsh10', 'swsh11tg': 'swsh11',
	'swsh12tg': 'swsh12', 'swsh12pt5gg': 'swsh12pt5', 'me55c': 'me55'}
SKIP = re.compile(r'Promo|Trainer Kit|McDonald|Futsal|Best of Game|Rumble|Kalos Starter|Southern Islands|Energies')


# ---------- where each card can turn up in a pack (its "slot class") ----------
# C U R H: common, uncommon, rare, holo rare. X: the rare slot's usual hits (ex, GX, V, Double Rare, LV.X, Prime, LEGEND...).
# UR: ultra / full art / VMAX / VSTAR. SR: secret, rainbow, gold, gold star. IR SIR HR MAR: Scarlet & Violet's second
# reverse slot hits (illustration, special illustration, hyper, Mega attack). ACE: ACE SPEC (first reverse slot from
# Temporal Forces). RAD: Radiant (reverse slot). SH SHU SHX: shiny vault (baby shiny, shiny ex/GX/V, shiny golds).
# TG TGU / GG GGU: Trainer / Galarian Gallery (holo, ultra). CC: Classic Collection. PIKA: 30th Celebration Pikachu.
# RCC RCU RCX: Generations Radiant Collection. FUT: Futuristic Rare. E: basic Energy.
# 30th Celebration's RGB Mews: the open data lists them as "Common"; really about 1 in 4,000 packs (any colour)
RGB_MEW = {'me55-R', 'me55-G', 'me55-B'}
MAIN = {'Common': 'C', None: 'C', 'Uncommon': 'U', 'Rare': 'R', 'Rare Holo': 'H',
	'Rare Holo Star': 'SR', 'Rare Secret': 'SR', 'Rare Rainbow': 'SR', 'Rare Shiny GX': 'SR',
	'Rare Ultra': 'UR', 'Ultra Rare': 'UR', 'Rare Holo VMAX': 'UR', 'Holo Rare VMAX': 'UR', 'Rare Holo VSTAR': 'UR', 'Holo Rare VSTAR': 'UR',
	'Illustration Rare': 'IR', 'Special Illustration Rare': 'SIR', 'Hyper Rare': 'HR', 'Mega Hyper Rare': 'HR', 'Black White Rare': 'HR',
	'MEGA_ATTACK_RARE': 'MAR', 'ACE SPEC Rare': 'ACE', 'Radiant Rare': 'RAD', 'Shiny Rare': 'SH', 'Shiny Ultra Rare': 'SHU',
	'Pikachu Rare': 'PIKA', 'Futuristic Rare': 'FUT', 'Classic Collection': 'CC', 'Rare Shiny': 'SH'}
def slot_class(c, sub, era):
	r = c.get('rarity')
	if c['id'] in RGB_MEW: return 'RGB'
	if sub in ('cel25c', 'me55c'): return 'CC'
	if sub in ('sma', 'swsh45sv'):
		return 'SH' if r == 'Rare Shiny' else 'SHX' if r in ('Rare Secret', 'Rare Ultra') else 'SHU'
	if sub and sub.endswith('tg'): return 'TG' if r == 'Trainer Gallery Rare Holo' else 'TGU'
	if sub and sub.endswith('gg'): return 'GG' if r == 'Trainer Gallery Rare Holo' else 'GGU'
	if c['number'].startswith('RC'): return 'RCC' if r == 'Common' else 'RCU' if r == 'Uncommon' else 'RCX'
	if r == 'Rare ACE': return 'X'
	return MAIN.get(r, 'X')
# sell value tier per slot class where it differs from the printed rarity (common pulls shouldn't sell like hits)
TIER_OF = {'RGB': '4', 'SH': 'H', 'TG': '1', 'GG': 'H', 'CC': '1', 'PIKA': 'R', 'RCC': 'U', 'RCU': 'R', 'RCX': '2', 'E': 'C', 'RAD': '1'}

def era(series, sid):
	if sid == 'base6': return 'lc'
	return {'Base': 'wotc', 'Gym': 'wotc', 'Neo': 'wotc', 'E-Card': 'ecard', 'EX': 'ex', 'POP': 'pop',
		'Diamond & Pearl': 'dp', 'Platinum': 'dp', 'HeartGold & SoulSilver': 'dp', 'Black & White': 'bw', 'XY': 'bw',
		'Sun & Moon': 'sm', 'Sword & Shield': 'sm', 'Scarlet & Violet': 'sv', 'Mega Evolution': 'sv'}.get(series, 'sm')

# ---------- what each booster held, in pack order ----------
# a slot: [how many, {slot class: weight}, reverse holo?]. Weights are relative; classes a set doesn't have drop out.
REV = {'C': 50, 'U': 30, 'R': 14, 'H': 6}
def rare_slot(e):
	return {'wotc': {'R': 66, 'H': 33, 'X': 1.5, 'SR': 0.3}, 'lc': {'R': 66, 'H': 34},
		'ecard': {'R': 62, 'H': 34, 'SR': 1.5}, 'ex': {'R': 58, 'H': 28, 'X': 11, 'UR': 2, 'SR': 1.4},
		'dp': {'R': 58, 'H': 27, 'X': 11, 'UR': 2, 'SR': 1}, 'bw': {'R': 56, 'H': 25, 'X': 13, 'UR': 4, 'SR': 1.5},
		'sm': {'R': 50, 'H': 25, 'X': 15, 'UR': 7, 'SR': 3}, 'sv': {'R': 75, 'X': 17, 'UR': 6.5}}.get(e, {'R': 1})
def recipe(sid, e, classes):
	rare = dict(rare_slot(e))
	if 'R' not in classes and 'H' in classes: rare['H'] = rare.get('H', 0) + rare.pop('R', 0)  # sets with no plain rares
	rev = dict(REV)
	if sid == 'me55':  # 30th Celebration: all foil; 2 commons, a common that can upgrade, a Pikachu, the rare slot (+ foil Energy)
		return [[2, {'C': 1}, 0], [1, {'C': 70, 'IR': 19.7, 'CC': 10.2}, 0], [1, {'PIKA': 1}, 0], [1, {'R': 73, 'X': 21, 'SIR': 4.9, 'FUT': 0.8, 'RGB': 0.025}, 0]]  # RGB: 0.025 of ~99.7 = about 1 in 4,000
	if sid == 'cel25':  # Celebrations: 4 foil cards, one can be a Classic Collection card (about 2 in 5 packs)
		return [[3, {'R': 60, 'H': 30, 'X': 10}, 0], [1, {'CC': 40, 'X': 36, 'H': 14, 'UR': 6, 'SR': 1.5}, 0]]
	if e == 'pop': return [[1, {'C': 1, 'U': 1}, 0], [1, {'U': 1, 'R': 1}, 0]]
	if sid == 'dv1': return [[1, {'C': 1}, 0], [4, {'H': 1}, 0]]  # Dragon Vault: 5 cards, nearly all holo
	if sid == 'det1': return [[3, {'C': 60, 'R': 40}, 0], [1, {'R': 75, 'UR': 25}, 0]]  # Detective Pikachu: 4 cards
	if sid == 'g1':  # Generations: 4 commons, 2 uncommons, a reverse, a Radiant Collection common, a RC uncommon/ultra, the rare
		return [[4, {'C': 1}, 0], [2, {'U': 1}, 0], [1, rev, 1], [1, {'RCC': 1}, 0], [1, {'RCU': 72, 'RCX': 28}, 0], [1, {'R': 55, 'H': 25, 'X': 18, 'UR': 2}, 0]]
	if e == 'wotc': return [[6, {'C': 1}, 0], [3, {'U': 1}, 0], [1, rare, 0]]
	if e == 'lc': return [[6, {'C': 1}, 0], [3, {'U': 1}, 0], [1, rev, 1], [1, rare, 0]]
	if e in ('ecard', 'ex'): return [[5, {'C': 1}, 0], [2, {'U': 1}, 0], [1, rev, 1], [1, rare, 0]]
	if sid == 'bw11': rev.update({'RCC': 20, 'RCU': 12, 'RCX': 4})  # Legendary Treasures: Radiant Collection in the reverse slot
	if e in ('dp', 'bw'): return [[5, {'C': 1}, 0], [3, {'U': 1}, 0], [1, rev, 1], [1, rare, 0]]
	if e == 'sm':
		rev.update({'RAD': 7, 'TG': 9, 'TGU': 4})
		if sid == 'sm115': rev.update({'SH': 35, 'SHU': 12, 'SHX': 4})   # Hidden Fates: shiny vault in the reverse slot
		if sid == 'swsh45': rev.update({'SH': 30, 'SHU': 6, 'SHX': 0.8})  # Shining Fates
		if sid == 'swsh12pt5': rev.update({'GG': 19, 'GGU': 12, 'RAD': 6})  # Crown Zenith: Galarian Gallery
		return [[5, {'C': 1}, 0], [3, {'U': 1}, 0], [1, rev, 1], [1, rare, 0]]
	# Scarlet & Violet and Mega Evolution: 4 commons, 3 uncommons, two reverse slots, the rare
	rev1 = dict(REV, ACE=5, SH=25, SHU=7.7)
	rev2 = dict(REV, IR=10, SIR=2.5, HR=1.5, MAR=1.5)
	if sid == 'sv4pt5': rev2['UR'] = 2; rare.pop('UR', None)  # Paldean Fates: gold ultra rares in the second reverse slot
	return [[4, {'C': 1}, 0], [3, {'U': 1}, 0], [1, rev1, 1], [1, rev2, 1], [1, rare, 0]]

def has_energy_slot(e, sid):
	return e in ('wotc', 'sm', 'sv') and sid not in ('cel25', 'det1', 'dv1')

sets = json.load(open(os.path.join(SRC, 'sets', 'en.json'), encoding='utf-8'))
byid = {s['id']: s for s in sets}
pool = {}
for s in sets:
	if SKIP.search(s['name']) and s['id'] != 'sve': continue
	path = os.path.join(SRC, 'cards', 'en', f"{s['id']}.json")
	if not os.path.exists(path): continue
	parent = PARENT.get(s['id'], s['id'])
	for c in json.load(open(path, encoding='utf-8')):
		if c.get('rarity') == 'Promo': continue
		pool.setdefault(parent, []).append((c, s['id'] if s['id'] != parent else None))

def is_basic_energy(c):
	return c['supertype'] == 'Energy' and 'Basic' in (c.get('subtypes') or []) and c.get('rarity') in (None, 'Common')

# Mega Evolution basic Energies (not in the open data yet): 1-8 come in Mega Evolution packs, 9-16 are the 30th Celebration
# foil Energies by YOSHIROTTEN. Images from the same server as the other Mega Evolution cards.
TYPES = ['Grass', 'Fire', 'Water', 'Lightning', 'Psychic', 'Fighting', 'Darkness', 'Metal']
byid['mee'] = {'id': 'mee', 'name': 'Mega Evolution Energies', 'series': 'Mega Evolution', 'releaseDate': '2025/09/26', 'images': {}}
pool['mee'] = [({'id': f'mee-{n}', 'name': f'Basic {TYPES[(n - 1) % 8]} Energy', 'number': str(n), 'rarity': 'Common', 'supertype': 'Energy',
	'subtypes': ['Basic'], 'images': {'small': f'https://images.scrydex.com/pokemon/mee-{n}/small'}}, None) for n in range(1, 17)]

# Sun & Moon and Sword & Shield basic Energies (unnumbered in packs; not in the open data). Images from pkmncards.com.
# Sun & Moon 1-9 came in packs until Lost Thunder, 10-18 from Team Up; Sword & Shield 1-9 until Fusion Strike, 10-17 from
# Brilliant Stars (which has no Fairy).
PK = 'https://pkmncards.com/wp-content/uploads/'
ETYPES = ['Grass', 'Fire', 'Water', 'Lightning', 'Psychic', 'Fighting', 'Darkness', 'Metal', 'Fairy']
def pk_energy(sid, name, date, code, nums, suffix):
	byid[sid] = {'id': sid, 'name': name, 'series': name.split(' Energies')[0], 'releaseDate': date, 'images': {}}
	pool[sid] = [({'id': f'{sid}-{n}', 'name': f'{ETYPES[(n - 1) % 9]} Energy', 'number': str(n), 'rarity': 'Common', 'supertype': 'Energy',
		'subtypes': ['Basic'], 'images': {'small': f"{PK}en_US-{code}_Energy-{n:03d}-{ETYPES[(n - 1) % 9].lower()}_energy{suffix(n)}"}}, None) for n in nums]
pk_energy('sme', 'Sun & Moon Energies', '2017/02/03', 'SM', range(1, 19), lambda n: '-1-312x435.jpg')
pk_energy('swshe', 'Sword & Shield Energies', '2020/02/07', 'SWSH', range(1, 18), lambda n: '-312x435.jpg' if n <= 9 else '-312x435.jpeg')

os.makedirs(os.path.join(OUT, 'cards'), exist_ok=True)
out_sets, unknown = [], set()
for sid, cards in pool.items():
	s = byid[sid]
	if len(cards) < 8: continue
	e = era(s['series'], sid)
	energy_slot = has_energy_slot(e, sid)
	rows = []
	for c, sub in cards:
		r = c.get('rarity')
		if r not in TIER: unknown.add(r)
		k = 'E' if (sid == 'sve' or (energy_slot and is_basic_energy(c))) else slot_class(c, sub, e)
		rows.append({'i': c['id'], 'n': c['name'], 'no': c['number'], 't': TIER_OF.get(k, TIER.get(r, 'R')), 'r': 'RGB Rare' if k == 'RGB' else NICE.get(r, r or 'Common'),
			'img': c['images']['small'], 'k': c['supertype'][0], 's': k})
	json.dump(rows, open(os.path.join(OUT, 'cards', f'{sid}.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
	counts, classes = {}, {}
	for r in rows: counts[r['t']] = counts.get(r['t'], 0) + 1; classes[r['s']] = classes.get(r['s'], 0) + 1
	entry = {'id': sid, 'name': s['name'], 'series': s['series'], 'date': s['releaseDate'], 'cards': len(rows),
		'logo': s['images'].get('logo'), 'symbol': s['images'].get('symbol'), 'tiers': counts, 'classes': classes}
	if sid in ('sve', 'mee', 'sme', 'swshe'): entry['shop'] = False  # only come as the Energy in packs
	else:
		entry['slots'] = recipe(sid, e, classes)
		if energy_slot:
			own = [r['i'] for r in rows if r['s'] == 'E']
			if own: entry['energy'] = own
			elif e == 'wotc': entry['energy'] = [f'base1-{n}' for n in range(97, 103)]
			elif sid == 'me55': entry['energy'] = [f'mee-{n}' for n in range(9, 17)]   # 30th Celebration YOSHIROTTEN foils
			elif s['series'] == 'Mega Evolution': entry['energy'] = [f'mee-{n}' for n in range(1, 9)]
			elif s['series'] == 'Sun & Moon': entry['energy'] = [f'sme-{n}' for n in (range(10, 19) if s['releaseDate'] >= '2019/02/01' else range(1, 10))]
			elif s['series'] == 'Sword & Shield': entry['energy'] = [f'swshe-{n}' for n in (range(10, 18) if s['releaseDate'] >= '2022/02/25' else range(1, 10))]
			else: entry['energy'] = [f'sve-{n}' for n in range(1, 9)]
			if sid == 'me55': entry['foilEnergy'] = True
		if sid in ('me55', 'cel25'): entry['foil'] = True  # every card in the pack is foil
	out_sets.append(entry)
# cards whose images live on the site itself (tcg/img/<id>.jpg small, <id>-l.jpg large): fetched once by
# .github/workflows/fetch-images.yml from the sources listed in tcg-data/hosted-images.json
HOSTED = ('sme', 'swshe', 'mee')
sources = {}
for sid in HOSTED:
	path = os.path.join(OUT, 'cards', f'{sid}.json')
	rows = json.load(open(path, encoding='utf-8'))
	for r in rows:
		src = r['img']
		big = re.sub(r'-312x435(\.\w+)$', r'\1', src) if 'pkmncards' in src else src.replace('/small', '/large')
		sources[r['i']] = {'small': src, 'large': big}
		r['img'] = f"tcg/img/{r['i']}.jpg"
	json.dump(rows, open(path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
json.dump(sources, open(os.path.join(os.path.dirname(__file__), 'hosted-images.json'), 'w'), indent=1)

_art = os.path.join(os.path.dirname(__file__), 'pack-art.json')  # written by fetch_images.py
ART = json.load(open(_art)) if os.path.exists(_art) else {}
for e in out_sets:
	if ART.get(e['id']): e['art'] = ART[e['id']]  # tcg/packs/<id>-<0..n-1>.webp
out_sets.sort(key=lambda x: x['date'])
json.dump(out_sets, open(os.path.join(OUT, 'sets.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(len(out_sets), 'sets,', sum(x['cards'] for x in out_sets), 'cards; unknown rarities:', unknown or 'none')
