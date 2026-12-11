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
print(len(src), 'cards,', bad, 'failed')
sys.exit(1 if bad else 0)
