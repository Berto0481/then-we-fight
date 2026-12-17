"""Market prices of every card (TCGplayer, via the tcgcsv.com catalog mirror) -> tcg-data/prices.json
{ set: { card id: price in USD } }. Used to find each set's chase card (THE hit: the RGB-style animation) and cards whose
data rarity is wrong (a valuable card the data calls a common). Run by .github/workflows/fetch-prices.yml."""
import json, os, re, sys, time, urllib.request
HERE = os.path.dirname(__file__)
def get_json(url):
	for k in range(4):
		try:
			req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (And Then We Fight prices)'})
			return json.load(urllib.request.urlopen(req, timeout=60))
		except Exception as e:
			if k == 3: raise
			time.sleep(2 * (k + 1))
norm = lambda t: re.sub(r'[^a-z0-9]+', ' ', t.lower().replace('&', ' and ').replace('é', 'e')).strip()
sets = [x for x in json.load(open(os.path.join(HERE, '..', 'app', 'public', 'tcg', 'sets.json'))) if x.get('shop') is not False]
CAT = {'en': 3, 'ja': 85}
groups = {3: get_json('https://tcgcsv.com/tcgplayer/3/groups')['results']}
if any(x.get('lang') == 'ja' for x in sets): groups[85] = get_json('https://tcgcsv.com/tcgplayer/85/groups')['results']
EXTRA = {'base1': 'Base Set', 'base4': 'Base Set 2', 'base6': 'Legendary Collection', 'ecard1': 'Expedition', 'sv3pt5': '151',
	'hgss1': 'HeartGold SoulSilver', 'xy1': 'XY Base Set', 'sm1': 'SM Base Set', 'swsh1': 'Sword & Shield Base Set', 'sv1': 'Scarlet & Violet Base Set', 'hgss2': 'Unleashed', 'hgss3': 'Undaunted', 'hgss4': 'Triumphant', 'swsh35': 'Champion s Path'}
def num(t):  # "025/102" -> "25", "TG01/TG30" -> "TG1", "SV001" -> "SV1", "RC5" -> "RC5"
	t = str(t or '').split('/')[0].strip().upper()
	m = re.match(r'^([A-Z]*)0*(\d+)([A-Z]*)$', t)
	return f'{m.group(1)}{m.group(2)}{m.group(3)}' if m else t
SKIP_SUB = re.compile(r'reverse|1st edition|shadowless', re.I)
out, report = {}, {}
SITE = os.path.join(HERE, '..', 'app', 'public', 'tcg', 'prices')
TODAY = time.strftime('%Y-%m-%d', time.gmtime())
for st in sets:
	cat = CAT['ja' if st.get('lang') == 'ja' else 'en']
	want = norm(EXTRA.get(st['id'], st['name'].replace('HS—', '').replace(' (Japanese)', '')))
	gl = groups[cat]
	main = [g for g in gl if norm(g['name'].split(':', 1)[-1]) == want] or [g for g in gl if norm(g['name']).endswith(want)]
	main = [g for g in main if not re.search(r'promo|trainer kit|deck|jumbo' + ('' if cat == 85 else '|japanese'), g['name'], re.I)]
	if not main: report[st['id']] = 'no group'; continue
	g0 = main[0]
	# its subsets (Trainer Gallery, Galarian Gallery, Shiny Vault, Classic Collection...): groups named after it
	subs = [g for g in gl if g is not g0 and norm(g['name']).startswith(norm(g0['name']) + ' ') and not re.search(r'promo|deck|jumbo', g['name'], re.I)]
	cards = json.load(open(os.path.join(HERE, '..', 'app', 'public', 'tcg', 'cards', f"{st['id']}.json")))
	bynum = {}
	for c in cards: bynum.setdefault(num(c['no']), []).append(c)
	got, pid = {}, {}
	for g in [g0] + subs:
		try:
			prods = get_json(f"https://tcgcsv.com/tcgplayer/{cat}/{g['groupId']}/products")['results']
			prices = get_json(f"https://tcgcsv.com/tcgplayer/{cat}/{g['groupId']}/prices")['results']
		except Exception as e: report[st['id']] = f'failed: {e}'; continue
		best = {}
		for p in prices:
			if SKIP_SUB.search(p.get('subTypeName') or ''): continue
			v = p.get('marketPrice') or p.get('midPrice')
			if v: best[p['productId']] = max(best.get(p['productId'], 0), v)
		for p in prods:
			no = next((x['value'] for x in p.get('extendedData', []) if x['name'] == 'Number'), None)
			if not no: continue
			cand = bynum.get(num(no), [])
			if len(cand) > 1:  # same number in the set and a subset (cel25 / cel25c): match the name too
				first = norm(p['name']).split(' ')[0]
				cand = [c for c in cand if norm(c['n']).split(' ')[0] == first] or cand
			for c in cand[:1]:
				# no sales on TCGplayer (some of the rarest cards, like Gold Stars): keep the product anyway, for its link and
				# for PokeInvest (eBay sales), which the site looks up by this id
				if p['productId'] not in best:
					if c['i'] not in pid: pid[c['i']] = p['productId']
					continue
				v = round(best[p['productId']], 2)
				if v >= got.get(c['i'], 0): got[c['i']] = v; pid[c['i']] = p['productId']
	out[st['id']] = got
	# for the site's card view: market price and the TCGplayer product (its link, and graded prices by product id)
	os.makedirs(SITE, exist_ok=True)
	json.dump({'at': TODAY, 'cat': cat, 'p': {i: [got.get(i), pid[i]] for i in pid}}, open(os.path.join(SITE, f"{st['id']}.json"), 'w'), separators=(',', ':'), sort_keys=True)
	report[st['id']] = f"{g0['name']} + {len(subs)} subsets: {len(got)}/{len(cards)} priced, {len(pid)} on TCGplayer"
	print(st['id'], report[st['id']])
json.dump(out, open(os.path.join(HERE, 'prices.json'), 'w'), indent=0, sort_keys=True)
json.dump(report, open(os.path.join(HERE, 'prices-report.json'), 'w'), indent=1, ensure_ascii=False)
