"""Downloads the card images the site hosts itself (see tcg-data/hosted-images.json) into app/public/tcg/img as JPEGs:
<id>.jpg (small, for grids) and <id>-l.jpg (large, for opening and zoom). Run by .github/workflows/fetch-images.yml."""
import io, json, os, sys, urllib.request
from PIL import Image
HERE = os.path.dirname(__file__)
OUT = os.path.join(HERE, '..', 'app', 'public', 'tcg', 'img')
os.makedirs(OUT, exist_ok=True)
src = json.load(open(os.path.join(HERE, 'hosted-images.json')))
bad = 0
for cid, urls in src.items():
	for kind, suffix, width in (('small', '', 312), ('large', '-l', 734)):
		dest = os.path.join(OUT, f'{cid}{suffix}.jpg')
		if os.path.exists(dest): continue
		try:
			req = urllib.request.Request(urls[kind], headers={'User-Agent': 'Mozilla/5.0 (And Then We Fight card mirror)'})
			im = Image.open(io.BytesIO(urllib.request.urlopen(req, timeout=30).read())).convert('RGB')
			if im.width > width: im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
			im.save(dest, 'JPEG', quality=88, optimize=True)
			print('ok', cid, kind, im.size)
		except Exception as e:
			bad += 1; print('FAIL', cid, kind, urls[kind], e)
# booster pack wrappers: TCGplayer's product photos (via the tcgcsv.com catalog mirror) -> tcg/packs/<set>-<n>.webp
# Matches each of our sets to its TCGplayer group by name, takes its "Booster Pack" products (one per pack art when
# TCGplayer lists them), and writes tcg-data/pack-art.json { set: count } for build.py.
import re
PACKS = os.path.join(HERE, '..', 'app', 'public', 'tcg', 'packs')
os.makedirs(PACKS, exist_ok=True)
def get_json(url):
	req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (And Then We Fight pack art mirror)'})
	return json.load(urllib.request.urlopen(req, timeout=60))
norm = lambda t: re.sub(r'[^a-z0-9]+', ' ', t.lower().replace('&', ' and ').replace('é', 'e')).strip()
sets = [x for x in json.load(open(os.path.join(HERE, '..', 'app', 'public', 'tcg', 'sets.json'))) if x.get('shop') is not False]
groups = get_json('https://tcgcsv.com/tcgplayer/3/groups')['results']
jp_groups = get_json('https://tcgcsv.com/tcgplayer/85/groups')['results'] if any(x.get('lang') == 'ja' for x in sets) else []  # 85: Pokémon Japan
EXTRA = {'base1': 'Base Set', 'base4': 'Base Set 2', 'base6': 'Legendary Collection', 'ecard1': 'Expedition', 'sv3pt5': '151',
	'hgss1': 'HeartGold SoulSilver', 'xy1': 'XY Base Set', 'sm1': 'SM Base Set', 'swsh1': 'Sword & Shield Base Set', 'sv1': 'Scarlet & Violet Base Set', 'hgss2': 'Unleashed', 'hgss3': 'Undaunted', 'hgss4': 'Triumphant', 'swsh35': 'Champion s Path'}
report, counts = {}, {}
for st in sets:
	ja = st.get('lang') == 'ja'  # a Japanese set (added ahead of its English release): the Japanese pack
	want = norm(EXTRA.get(st['id'], st['name'].replace('HS—', '').replace(' (Japanese)', '')))
	pool_ = jp_groups if ja else groups
	cands = [g for g in pool_ if norm(g['name'].split(':', 1)[-1]) == want] or [g for g in pool_ if norm(g['name']).endswith(want)]
	cands = [g for g in cands if not re.search(r'promo|trainer kit|deck|jumbo' + ('' if ja else '|japanese'), g['name'], re.I)]
	if not cands: report[st['id']] = 'no group'; continue
	g = cands[0]
	try: prods = get_json(f"https://tcgcsv.com/tcgplayer/{85 if ja else 3}/{g['groupId']}/products")['results']
	except Exception as e: report[st['id']] = f'products failed: {e}'; continue
	packs = [p for p in prods if re.search(r'booster pack', p['name'], re.I) and not re.search(r'box|display|case|bundle|blister|sleeved|collection|lot|code', p['name'], re.I)]
	if not packs: packs = [p for p in prods if re.search(r'sleeved booster', p['name'], re.I)][:1]
	got = 0
	for p in packs[:6]:
		dest = os.path.join(PACKS, f"{st['id']}-{got}.webp")
		try:
			if not os.path.exists(dest):
				url = f"https://tcgplayer-cdn.tcgplayer.com/product/{p['productId']}_in_1000x1000.jpg"
				req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
				im = Image.open(io.BytesIO(urllib.request.urlopen(req, timeout=30).read())).convert('RGB')
				bbox = Image.eval(im.convert('L'), lambda v: 255 if v < 245 else 0).getbbox()  # trim the white background
				if bbox: im = im.crop(bbox)
				if im.height > 600: im = im.resize((round(im.width * 600 / im.height), 600), Image.LANCZOS)
				im.save(dest, 'WEBP', quality=82, method=6)
			got += 1
		except Exception as e: print('FAIL pack', st['id'], p['name'], e)
	counts[st['id']] = got
	report[st['id']] = f"{g['name']}: {got} of {len(packs)} ({'; '.join(p['name'] for p in packs[:6])})"
	print('pack', st['id'], report[st['id']])
json.dump({k: v for k, v in counts.items() if v}, open(os.path.join(HERE, 'pack-art.json'), 'w'), indent=1)
json.dump(report, open(os.path.join(HERE, 'pack-art-report.json'), 'w'), indent=1, ensure_ascii=False)
# the card back: the image server answers unknown cards with the real card back
BACK = os.path.join(OUT, 'back.jpg')
if not os.path.exists(BACK):
	try:
		req = urllib.request.Request('https://images.scrydex.com/pokemon/zz-1/large', headers={'User-Agent': 'Mozilla/5.0'})
		im = Image.open(io.BytesIO(urllib.request.urlopen(req, timeout=30).read())).convert('RGB')
		im.resize((600, round(im.height * 600 / im.width)), Image.LANCZOS).save(BACK, 'JPEG', quality=88, optimize=True)
		print('ok back', im.size)
	except Exception as e:
		bad += 1; print('FAIL back', e)
print(len(src), 'cards,', bad, 'failed')
sys.exit(0)  # keep whatever succeeded; failures are listed above
