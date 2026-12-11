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
# booster pack wrappers (tcg-data/pack-art-sources.json, from Bulbapedia's pack art gallery) -> tcg/packs/<set>-<n>.webp
PACKS = os.path.join(HERE, '..', 'app', 'public', 'tcg', 'packs')
os.makedirs(PACKS, exist_ok=True)
art = json.load(open(os.path.join(HERE, 'pack-art-sources.json')))
for sid, urls in art.items():
	for n, url in enumerate(urls):
		dest = os.path.join(PACKS, f'{sid}-{n}.webp')
		if os.path.exists(dest): continue
		try:
			req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (And Then We Fight pack art mirror)'})
			im = Image.open(io.BytesIO(urllib.request.urlopen(req, timeout=30).read()))
			im = im.convert('RGBA') if im.mode in ('RGBA', 'LA', 'P') else im.convert('RGB')
			if im.height > 600: im = im.resize((round(im.width * 600 / im.height), 600), Image.LANCZOS)
			im.save(dest, 'WEBP', quality=82, method=6)
			print('ok pack', sid, n, im.size)
		except Exception as e:
			bad += 1; print('FAIL pack', sid, n, url, e)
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
sys.exit(1 if bad else 0)
