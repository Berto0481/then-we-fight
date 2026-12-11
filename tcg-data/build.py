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
# which pack each era sold (see tcg.js PACKS)
def template(series, cards):
	tiers = {TIER.get(c.get('rarity'), 'R') for c in cards}
	if not ({'C', 'U'} <= tiers): return 'special'
	return {'Base': 'wotc', 'Gym': 'wotc', 'Neo': 'wotc', 'Other': 'wotc', 'E-Card': 'ecard', 'EX': 'ex',
		'Diamond & Pearl': 'dp', 'Platinum': 'dp', 'HeartGold & SoulSilver': 'dp',
		'Black & White': 'modern', 'XY': 'modern', 'Sun & Moon': 'modern', 'Sword & Shield': 'modern',
		'Scarlet & Violet': 'sv', 'Mega Evolution': 'sv'}.get(series, 'modern')

sets = json.load(open(os.path.join(SRC, 'sets', 'en.json'), encoding='utf-8'))
byid = {s['id']: s for s in sets}
pool = {}
for s in sets:
	if SKIP.search(s['name']): continue
	path = os.path.join(SRC, 'cards', 'en', f"{s['id']}.json")
	if not os.path.exists(path): continue
	cards = [c for c in json.load(open(path, encoding='utf-8')) if c.get('rarity') != 'Promo']
	pool.setdefault(PARENT.get(s['id'], s['id']), []).extend(cards)

os.makedirs(os.path.join(OUT, 'cards'), exist_ok=True)
out_sets, unknown = [], set()
for sid, cards in pool.items():
	s = byid[sid]
	if len(cards) < 10: continue
	rows = []
	for c in cards:
		r = c.get('rarity')
		if r not in TIER: unknown.add(r)
		rows.append({'i': c['id'], 'n': c['name'], 'no': c['number'], 't': TIER.get(r, 'R'), 'r': NICE.get(r, r or 'Common'),
			'img': c['images']['small'], 'k': c['supertype'][0]})  # k: P(okémon), T(rainer), E(nergy)
	json.dump(rows, open(os.path.join(OUT, 'cards', f'{sid}.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
	counts = {}
	for r in rows: counts[r['t']] = counts.get(r['t'], 0) + 1
	out_sets.append({'id': sid, 'name': s['name'], 'series': s['series'], 'date': s['releaseDate'], 'cards': len(rows),
		'logo': s['images'].get('logo'), 'symbol': s['images'].get('symbol'), 'pack': template(s['series'], cards), 'tiers': counts})
out_sets.sort(key=lambda x: x['date'])
json.dump(out_sets, open(os.path.join(OUT, 'sets.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(len(out_sets), 'sets,', sum(x['cards'] for x in out_sets), 'cards; unknown rarities:', unknown or 'none')
print({p: sum(1 for x in out_sets if x['pack'] == p) for p in {x['pack'] for x in out_sets}})
