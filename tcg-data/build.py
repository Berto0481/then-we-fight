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
	'Rare Holo LV.X': '1', 'Rare BREAK': '1', 'Rare Prime': '1', 'Rare Prism Star': '1', 'Radiant Rare': '1',
	'ACE SPEC Rare': '1', 'Rare ACE': '1', 'Pikachu Rare': '1', 'Classic Collection': 'H',
	'Trainer Gallery Rare Holo': '1',
	'Rare Ultra': '2', 'Ultra Rare': '2', 'Illustration Rare': '2', 'Rare Holo VMAX': '2', 'Holo Rare VMAX': '2',
	'Rare Holo VSTAR': '2', 'Holo Rare VSTAR': '2', 'Rare Shiny': '2', 'Shiny Rare': '2',
	'Amazing Rare': '2', 'LEGEND': '2', 'Rare Shining': '2', 'Rare Shiny GX': '2', 'Shiny Ultra Rare': '2',
	'MEGA_ATTACK_RARE': '2', 'Black White Rare': '2', 'Futuristic Rare': '2',
	'Rare Secret': '3', 'Rare Rainbow': '3', 'Special Illustration Rare': '3', 'Hyper Rare': '3', 'Mega Hyper Rare': '3',
	'Rare Holo Star': '3',  # the EX era's gold stars: each set's top chase, rarer than its secret rares
	# Japanese rarities (sets added ahead of their English release, from tcg-data/jp/)
	'Art Rare': '2', 'Super Rare': '2', 'Special Art Rare': '3', 'Mega Ultra Rare': '3',
}
# a rarity whose tier depends on the set (Dec 2026 rarity check)
TIER_SET = {('neo3', 'Rare Shining'): '3', ('neo4', 'Rare Shining'): '3',
	('cel25', 'Classic Collection'): '1'}  # Celebrations' Classic Collection: about 1 in 2.5 packs, like its V cards  # Neo's Shining Pokémon: about 1 in 70 packs, the set's secret chase
NICE = {'MEGA_ATTACK_RARE': 'Mega Attack Rare'}
# sub-sets that came in another set's packs
PARENT = {'sma': 'sm115', 'swsh45sv': 'swsh45', 'cel25c': 'cel25', 'swsh9tg': 'swsh9', 'swsh10tg': 'swsh10', 'swsh11tg': 'swsh11',
	'swsh12tg': 'swsh12', 'swsh12pt5gg': 'swsh12pt5', 'me55c': 'me55'}
SKIP = re.compile(r'Promo|Trainer Kit|McDonald|Futsal|Best of Game|Rumble|Kalos Starter|Southern Islands|Energies')


# ---------- where each card can turn up in a pack (its "slot class") ----------
# C U R H: common, uncommon, rare, holo rare. X: the rare slot's usual hits (ex, GX, V, Double Rare, LV.X, Prime, LEGEND...).
# UR: ultra / full art (and VMAX / VSTAR before Sword & Shield). VX: Sword & Shield's regular VMAX / VSTAR. SR: secret, rainbow, gold, gold star. IR SIR HR MAR: Scarlet & Violet's second
# reverse slot hits (illustration, special illustration, hyper, Mega attack). ACE: ACE SPEC (first reverse slot from
# Temporal Forces). RAD: Radiant (reverse slot). SH SHU SHX: shiny vault (baby shiny, shiny ex/GX/V, shiny golds).
# TG TGU / GG GGU: Trainer / Galarian Gallery (holo, ultra). CC: Classic Collection. PIKA: 30th Celebration Pikachu.
# RCC RCU RCX: Generations Radiant Collection. FUT: Futuristic Rare. E: basic Energy.
# 30th Celebration's RGB Mews: the open data lists them as "Common"; really about 1 in 4,000 packs (any colour)
RGB_MEW = {'me55-R', 'me55-G', 'me55-B'}
# other cards the open data labels with the wrong rarity: id -> (slot class, sell tier, rarity shown)
FIX = {**{f'pl2-RT{n}': ('RT', '2', 'Rotom Rare') for n in range(1, 7)},           # Rising Rivals Rotoms (data: Rare)
	**{f'col1-SL{n}': ('SL', '2', 'Shiny Legendary') for n in range(1, 12)},       # Call of Legends shinies (data: Rare Holo)
	'dv1-21': ('SR', '3', 'Secret Rare'),                                           # Dragon Vault Kyurem (data: Common)
	'zsv10pt5-171': ('HR', '3', 'Black White Rare'), 'rsv10pt5-172': ('HR', '3', 'Black White Rare'),  # Victini (data: Rare)
	'rsv10pt5-131': ('IR', '2', 'Illustration Rare'),                              # White Flare Archen (data: Uncommon)
	'cel25-25': ('SR', '3', 'Secret Rare')}                                         # Celebrations' gold Mew (data: Rare Holo)                              # White Flare Archen (data: Uncommon)
MAIN = {'Common': 'C', None: 'C', 'Uncommon': 'U', 'Rare': 'R', 'Rare Holo': 'H',
	'Rare Holo Star': 'SR', 'Rare Secret': 'SR', 'Rare Rainbow': 'SR', 'Rare Shiny GX': 'SR',
	'Rare Ultra': 'UR', 'Ultra Rare': 'UR', 'Rare Holo VMAX': 'UR', 'Holo Rare VMAX': 'UR', 'Rare Holo VSTAR': 'UR', 'Holo Rare VSTAR': 'UR',
	'Illustration Rare': 'IR', 'Special Illustration Rare': 'SIR', 'Hyper Rare': 'HR', 'Mega Hyper Rare': 'HR', 'Black White Rare': 'HR',
	'MEGA_ATTACK_RARE': 'MAR', 'ACE SPEC Rare': 'ACE', 'Radiant Rare': 'RAD', 'Shiny Rare': 'SH', 'Shiny Ultra Rare': 'SHU',
	'Pikachu Rare': 'PIKA', 'Futuristic Rare': 'FUT', 'Classic Collection': 'CC', 'Rare Shiny': 'SH',
	'Art Rare': 'IR', 'Super Rare': 'UR', 'Special Art Rare': 'SIR', 'Mega Ultra Rare': 'HR'}  # (Japanese: AR, SR, SAR, MUR)
def slot_class(c, sub, era):
	r = c.get('rarity')
	if c['id'] in RGB_MEW: return 'RGB'
	if c['id'] in FIX: return FIX[c['id']][0]
	if sub in ('cel25c', 'me55c'): return 'CC'
	if sub in ('sma', 'swsh45sv'):
		return 'SH' if r == 'Rare Shiny' else 'SHX' if r in ('Rare Secret', 'Rare Ultra') else 'SHU'
	if sub and sub.endswith('tg'): return 'TG' if r == 'Trainer Gallery Rare Holo' else 'TGU'
	if sub and sub.endswith('gg'): return 'GG' if r == 'Trainer Gallery Rare Holo' else 'GGX' if r == 'Rare Secret' else 'GGU'  # GGX: the gold VSTARs
	if c['number'].startswith('RC'): return 'RCC' if r == 'Common' else 'RCU' if r == 'Uncommon' else 'RCX'
	if r == 'Rare ACE': return 'X'
	return MAIN.get(r, 'X')
# sell value tier per slot class where it differs from the printed rarity (common pulls shouldn't sell like hits)
TIER_OF = {'RGB': '4', 'SH': 'H', 'TG': '1', 'GG': 'H', 'GGX': '3', 'CC': 'H', 'PIKA': 'R', 'RCC': 'U', 'RCU': 'R', 'RCX': '2', 'E': 'C', 'RAD': '1'}

def era(series, sid):
	if sid == 'base6': return 'lc'
	return {'Base': 'wotc', 'Gym': 'wotc', 'Neo': 'wotc', 'E-Card': 'ecard', 'EX': 'ex', 'POP': 'pop',
		'Diamond & Pearl': 'dp', 'Platinum': 'dp', 'HeartGold & SoulSilver': 'dp', 'Black & White': 'bw', 'XY': 'bw',
		'Sun & Moon': 'sm', 'Sword & Shield': 'sm', 'Scarlet & Violet': 'sv', 'Mega Evolution': 'sv'}.get(series, 'sm')

# ---------- what each booster held, in pack order ----------
# a slot: [how many, {slot class: weight}, reverse holo?]. Weights are relative; classes a set doesn't have drop out.
REV = {'C': 50, 'U': 30, 'R': 14, 'H': 6}
# ---------- pull rates ----------
# Every hit is given as its real chance per pack (1 in N), from measured pack openings:
#   Sun & Moon / Sword & Shield: elitefourum "Pull Rates in S&M - SwSh Sets" (thousands of packs per set), card codex
#   Scarlet & Violet / Mega Evolution: TCGplayer Authentication Center studies (5,000-8,000 packs per set) as reported
#     by PokeBeach and others; 30th Celebration: Tommy13's 4,063-pack count; older eras: box ratios from the E4 rarity guide.
# P(base, hits): the slot's regular cards share whatever chance the hits leave. Hits a set doesn't have drop out.
def P(base, hits, classes):
	hits = {k: v for k, v in hits.items() if k in classes}
	base = {k: v for k, v in base.items() if k in classes} or {'R': 1}
	left = max(0.0, 1 - sum(hits.values())); tot = sum(base.values())
	return {**{k: round(v / tot * left * 1000, 3) for k, v in base.items()}, **{k: round(v * 1000, 3) for k, v in hits.items()}}
N = lambda n: 1 / n  # "1 in n packs"
def rare_slot(e, sid, series, date, classes):
	plain = {'R': 2, 'H': 1} if 'R' in classes else {'H': 1}  # without plain rares, holos fill the slot
	if e == 'wotc': return P(plain, {'X': N(70), 'SR': N(300)}, classes)        # holo in 1 of 3 packs; Shining / Dark Raichu rare
	if e == 'lc': return P(plain, {}, classes)
	if e == 'ecard': return P(plain, {'SR': N(60)}, classes)                     # crystal cards
	if e == 'ex': return P(plain, {'X': N(14), 'UR': N(50), 'SR': N(80)}, classes)  # ex about 2.5 a box, gold stars about 1 in 2 boxes
	if e == 'dp': return P(plain, {'X': N(16), 'UR': N(40), 'SR': N(36)}, classes)  # LV.X / Prime about 2 a box, secret rares 1 a box
	if e == 'bw': return P(plain, {'X': N(10), 'UR': N(25), 'SR': N(80)}, classes)  # EX about 3.5 a box, full arts 1.5, secrets 1 in 2 boxes
	if series == 'Sun & Moon': return P(plain, {'X': N(9), 'UR': N(24), 'SR': N(44)}, classes)  # GX 1 in 9, full art 1 in 24, rainbow 1 in 68 + gold 1 in 123
	# Sword & Shield: regular VMAX / VSTAR (VX) apart from full arts (UR), since a regular VMAX is far easier to pull than a full art
	if sid == 'pgo': return P(plain, {'X': N(6), 'VX': N(40) + N(53), 'UR': N(19.4), 'SR': N(38.7) + N(63)}, classes)  # Pokémon GO (card codex)
	if sid == 'swsh12pt5': return P(plain, {'X': N(8.1), 'VX': N(30.7) + N(49.1), 'UR': N(35.1), 'SR': N(133.3)}, classes)  # Crown Zenith (card codex)
	if sid == 'swsh10': return P(plain, {'X': N(7.8), 'VX': N(37.1) + N(129.7), 'UR': N(25.3), 'SR': N(78.1) + N(131.6)}, classes)  # Astral Radiance (card codex)
	if series == 'Sword & Shield': return P(plain, {'X': N(9), 'VX': N(23), 'UR': N(29), 'SR': N(40)}, classes)  # V 1 in 9, VMAX/VSTAR 1 in 23, full art 1 in 29, rainbow 1 in 67 + gold 1 in 105
	if sid == 'me2pt5': return P({'R': 1}, {'X': N(5), 'UR': N(21)}, classes)  # Ascended Heroes: Ultra Rare 4.8% (Mega Attack Rares take the rest)
	if series == 'Mega Evolution': return P({'R': 1}, {'X': N(5), 'UR': N(12)}, classes)  # Double Rare 1 in 5, Ultra Rare 1 in 12
	return P({'R': 1}, {'X': N(6), 'UR': N(15)}, classes)  # Scarlet & Violet: Double Rare 1 in 6, Ultra Rare 1 in 15
def sv_rev2(sid, series, date, classes):
	"""Scarlet & Violet / Mega Evolution second reverse slot: Illustration, Special Illustration and Hyper rares."""
	if series == 'Mega Evolution':
		if sid == 'me2pt5' or 'MAR' in classes: return P(REV, {'IR': N(9), 'SIR': N(70), 'HR': N(540), 'MAR': N(29)}, classes)  # Ascended Heroes
		return P(REV, {'IR': N(9), 'SIR': N(101), 'HR': N(1260)}, classes)  # Mega Evolution, Phantasmal Flames: gold 1 in 1,260
	if sid == 'sv8pt5': return P(REV, {'SIR': N(45), 'HR': N(180)}, classes)  # Prismatic Evolutions
	if sid == 'sv4pt5': return P(REV, {'IR': N(12), 'SIR': N(67), 'HR': N(90), 'UR': N(14)}, classes)  # Paldean Fates (gold in this slot)
	if date < '2023/11/01': return P(REV, {'IR': N(13), 'SIR': N(32), 'HR': N(54)}, classes)  # Scarlet & Violet to 151
	if date < '2024/03/01': return P(REV, {'IR': N(13), 'SIR': N(47), 'HR': N(82)}, classes)  # Paradox Rift
	if date < '2024/11/01': return P(REV, {'IR': N(13), 'SIR': N(86), 'HR': N(139)}, classes)  # Temporal Forces to Stellar Crown
	return P(REV, {'IR': N(12), 'SIR': N(90), 'HR': N(170)}, classes)  # Surging Sparks onward (1 in 87-94, gold 1 in 149-189)
def recipe(sid, e, classes, series='', date=''):
	if sid in JP:  # a Japanese pack: 5 cards, no Energy. Art Rares and SARs come in the 4th card, the rest in the rare slot.
		# Per 30-pack box (community counts for Japanese Mega Evolution sets, Samurai Sword Tokyo's Storm Emeralda guide):
		# about 6 RR, 4-5 AR, 2-3 SR, a SAR every 2-3 boxes, the MUR every 50-100 boxes.
		return [[2, {'C': 1}, 0], [1, {'U': 1}, 0], [1, P({'C': 60, 'U': 30, 'R': 10}, {'IR': N(6.7), 'SIR': N(75)}, classes), 1],
			[1, P({'R': 1}, {'X': N(5), 'UR': N(12), 'HR': N(2250)}, classes), 0]]
	rare = rare_slot(e, sid, series, date, classes)
	rev = P(REV, {}, classes)
	if sid == 'me55':  # 30th Celebration: all foil; 2 commons, a common that can upgrade, a Pikachu, the rare slot (+ foil Energy)
		return [[2, {'C': 1}, 0], [1, P({'C': 1}, {'IR': N(5), 'CC': N(10)}, classes), 0], [1, {'PIKA': 1}, 0],
			[1, P({'R': 1}, {'X': N(4), 'SIR': N(19), 'FUT': N(100), 'RGB': N(4000)}, classes), 0]]
	if sid == 'cel25':  # Celebrations: 4 foil cards; Classic Collection about 2 in 5 packs, a V about 1 in 3
		return [[3, P({'R': 2, 'H': 1}, {'X': N(40)}, classes), 0], [1, P({'H': 1}, {'CC': 0.4, 'X': 0.28, 'UR': N(16), 'SR': N(150)}, classes), 0]]
	if e == 'pop': return [[1, {'C': 1, 'U': 1}, 0], [1, {'U': 1, 'R': 1}, 0]]
	if sid == 'dv1': return [[1, {'C': 1}, 0], [3, {'H': 1}, 0], [1, P({'H': 1}, {'SR': N(36)}, classes), 0]]  # Dragon Vault: 5 cards; Kyurem secret about 1 a box
	if sid == 'det1': return [[3, {'C': 60, 'R': 40}, 0], [1, P({'R': 1}, {'UR': N(4)}, classes), 0]]  # Detective Pikachu: 4 cards
	if sid == 'g1':  # Generations: 4 commons, 2 uncommons, a reverse, a Radiant Collection common, a RC uncommon/ultra, the rare
		return [[4, {'C': 1}, 0], [2, {'U': 1}, 0], [1, rev, 1], [1, {'RCC': 1}, 0], [1, P({'RCU': 1}, {'RCX': N(4)}, classes), 0], [1, rare, 0]]
	if e == 'wotc': return [[6, {'C': 1}, 0], [3, {'U': 1}, 0], [1, rare, 0]]
	if e == 'lc': return [[6, {'C': 1}, 0], [3, {'U': 1}, 0], [1, rev, 1], [1, rare, 0]]
	if e in ('ecard', 'ex'): return [[5, {'C': 1}, 0], [2, {'U': 1}, 0], [1, rev, 1], [1, rare, 0]]
	if sid == 'bw11': rev = P(REV, {'RCC': N(5), 'RCU': N(8), 'RCX': N(25)}, classes)  # Legendary Treasures: Radiant Collection
	if sid == 'pl2': rev = P(REV, {'RT': N(18)}, classes)    # Rising Rivals: Rotom cards 1 in 18
	if sid == 'col1': rev = P(REV, {'SL': N(18)}, classes)   # Call of Legends: Shiny Legendaries 1 in 18
	if e in ('dp', 'bw'): return [[5, {'C': 1}, 0], [3, {'U': 1}, 0], [1, rev, 1], [1, rare, 0]]
	if e == 'sm':
		extra = {'RAD': N(13), 'TG': N(9), 'TGU': N(30)}  # Radiant 1 in 13; Trainer Gallery about 1 in 7 in all
		if sid == 'sm115': extra = {'SH': N(4), 'SHU': N(12), 'SHX': N(60)}   # Hidden Fates shiny vault
		if sid == 'swsh45': extra = {'SH': N(3), 'SHU': N(14), 'SHX': N(100)}  # Shining Fates shiny vault
		if sid == 'swsh12pt5': extra = {'GG': N(4.5), 'GGU': N(26.7) + N(26.7) + N(29.6) + N(88.9), 'GGX': N(125), 'RAD': N(22)}  # Crown Zenith Galarian Gallery (card codex)
		if sid == 'pgo': extra = {'RAD': N(17)}                                   # Pokémon GO: Radiant 1 in 17
		if sid == 'swsh10': extra = {'RAD': N(20), 'TG': N(11.4), 'TGU': N(56.6) + N(101.9) + N(128.6) + N(254.9)}  # Astral Radiance
		return [[5, {'C': 1}, 0], [3, {'U': 1}, 0], [1, P(REV, extra, classes), 1], [1, rare, 0]]
	# Scarlet & Violet and Mega Evolution: 4 commons, 3 uncommons, two reverse slots, the rare
	rev1 = P(REV, {'ACE': N(20), 'SH': N(4.1), 'SHU': N(11)}, classes)  # ACE SPEC 1 in 20; Paldean Fates shinies 1 in 4 / 1 in 11
	if sid == 'sv8pt5': rev1 = P(REV, {'ACE': N(21)}, classes)
	if sid == 'sv4pt5': rare = P({'R': 1}, {'X': N(7.5)}, classes)  # Paldean Fates: Ultra Rares come in the second reverse slot
	if sid == 'sv8pt5': rare = P({'R': 1}, {'X': N(6), 'UR': N(13)}, classes)
	return [[4, {'C': 1}, 0], [3, {'U': 1}, 0], [1, rev1, 1], [1, sv_rev2(sid, series, date, classes), 1], [1, rare, 0]]

def has_energy_slot(e, sid):
	return e in ('wotc', 'sm', 'sv') and sid not in ('cel25', 'det1', 'dv1') and sid not in JP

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

# Japanese sets, ahead of their English release (tcg-data/jp/<id>.json: the set and its cards, images from the same
# server as the rest). When the English set comes out it replaces the Japanese one and players' cards move over to it.
JP = {}
_jp = os.path.join(os.path.dirname(__file__), 'jp')
for f in sorted(os.listdir(_jp)) if os.path.isdir(_jp) else []:
	d = json.load(open(os.path.join(_jp, f), encoding='utf-8'))
	JP[d['set']['id']] = d['set']; byid[d['set']['id']] = d['set']
	pool[d['set']['id']] = [(c, None) for c in d['cards']]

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
# Sell prices follow how hard a card is to pull, not only its printed rarity: in each set,
#  - a kind of hit that's at least twice as rare as another kind sells for at least as much as it, and
#  - a kind of hit you'd pull less than once in 400 packs is a top chase card (the highest price).
# Plain commons, uncommons, rares and holos keep their price; only the special slots (hits) move up, never down.
ORDER = ['C', 'U', 'R', 'H', '1', '2', '3', '4']
PLAIN = {'C', 'U', 'R', 'H', 'E'}
def fair_prices(rows, slots):
	p = {}
	for n, w, _rev in slots:
		tot = sum(w.values())
		for k, v in w.items(): p[k] = p.get(k, 0) + n * v / tot
	top = {}
	for r in rows:
		if p.get(r['s']): top[r['s']] = max(top.get(r['s'], 0), ORDER.index(r['t']))
	floor = {}
	for k in top:
		if k in PLAIN: continue
		f = max([top[o] for o in top if p[o] >= 2 * p[k]] + [0])
		if p[k] < 1 / 400: f = len(ORDER) - 1
		floor[k] = f
	for r in rows:
		f = floor.get(r['s'], 0)
		if r['i'] not in FIX and ORDER.index(r['t']) < f: r['t'] = ORDER[f]

# card market prices (tcg-data/prices.json, from .github/workflows/fetch-prices.yml) pick each set's chase card
_pp = os.path.join(os.path.dirname(__file__), 'prices.json')
PRICES = json.load(open(_pp)) if os.path.exists(_pp) else {}
CHASE_EXTRA = {'cel25-25'}  # Celebrations' gold Mew: the set's secret rare, the pull everyone hopes for (Charizard's worth more)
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
		if k == 'UR' and s['series'] == 'Sword & Shield' and sid != 'cel25' and r in ('Rare Holo VMAX', 'Holo Rare VMAX', 'Rare Holo VSTAR', 'Holo Rare VSTAR'): k = 'VX'  # regular VMAX / VSTAR
		rows.append({'i': c['id'], 'n': c['name'], 'no': c['number'], 't': FIX[c['id']][1] if c['id'] in FIX else TIER_SET.get((sid, r)) or TIER_OF.get(k, TIER.get(r, 'R')), 'r': FIX[c['id']][2] if c['id'] in FIX else 'RGB Rare' if k == 'RGB' else NICE.get(r, r or 'Common'),
			'img': c['images']['small'], 'k': c['supertype'][0], 's': k})
	classes = {}
	for r in rows: classes[r['s']] = classes.get(r['s'], 0) + 1
	entry = {'id': sid, 'name': s['name'], 'series': s['series'], 'date': s['releaseDate'], 'cards': len(rows),
		'logo': s['images'].get('logo'), 'symbol': s['images'].get('symbol'), 'tiers': {}, 'classes': classes, **({'lang': s['lang']} if s.get('lang') else {})}
	if sid in ('sve', 'mee', 'sme', 'swshe'): entry['shop'] = False  # only come as the Energy in packs
	else:
		entry['slots'] = recipe(sid, e, classes, s['series'], s['releaseDate'])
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
		fair_prices(rows, entry['slots'])
	counts = {}
	for r in rows: counts[r['t']] = counts.get(r['t'], 0) + 1
	entry['tiers'] = counts
	# cards filed under a sub-set (Classic Collection, Trainer Gallery, Shiny Vault…) have that sub-set's id prefix
	also = sorted({r['i'][:r['i'].rindex('-')] for r in rows} - {sid})
	if also: entry['also'] = also
	# THE chase card(s) of the set: its most valuable holo-or-better card on TCGplayer (prices.json), and any worth at least
	# half as much (up to 3: the RGB Mews). They get the top pull animation and sound ("ch"); their price and odds don't change.
	val = PRICES.get(sid, {})
	low = 3 if any(ORDER.index(r['t']) >= 3 for r in rows if r['s'] != 'E') else 2  # holo or better (rares in the POP Series, which have no holos)
	cand = sorted((r for r in rows if r['s'] != 'E' and ORDER.index(r['t']) >= low and val.get(r['i'])), key=lambda r: -val[r['i']])
	if cand:
		for r in cand[:3]:
			if val[r['i']] >= val[cand[0]['i']] / 2: r['ch'] = 1
	for r in rows:
		if r['i'] in CHASE_EXTRA: r['ch'] = 1
	entry['chase'] = [r['i'] for r in rows if r.get('ch')]
	json.dump(rows, open(os.path.join(OUT, 'cards', f'{sid}.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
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
