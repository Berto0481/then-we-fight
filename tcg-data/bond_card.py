# A Bond Card, drawn by Gemini (Nano Banana): the trainer from their existing 1-of-1 card, together with a new partner
# Pokémon, in the same full-art style, with the card text in the picture.
# Test run (GitHub Actions "Bond card test"): python tcg-data/bond_card.py <trainer: berto|mei> <pokemon> <shiny 0|1> [model]
# Needs GEMINI_API_KEY in the environment. Writes bond-card.png (+ bond-card.json with what was asked and answered).
import base64, json, os, sys, urllib.request, urllib.error

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TRAINERS = {
	'berto': {'name': 'Berto', 'card': 'app/public/tcg/img/atwf-2-l.jpg', 'looks': 'the man with short black hair, black square glasses, a light beard, a blue short-sleeved button-up shirt over a navy tee, a green backpack, black cargo pants and a black watch'},
	'mei': {'name': 'MEI', 'card': 'app/public/tcg/img/atwf-1-l.jpg', 'looks': 'the woman with long curly dark brown hair, round red glasses, a blue and teal track jacket over a navy top, a gold necklace and denim shorts'},
}
TYPES = {'normal': 'Colorless', 'fire': 'Fire', 'water': 'Water', 'grass': 'Grass', 'electric': 'Lightning', 'psychic': 'Psychic', 'fighting': 'Fighting', 'dark': 'Darkness',
	'steel': 'Metal', 'dragon': 'Dragon', 'fairy': 'Psychic', 'ghost': 'Psychic', 'poison': 'Darkness', 'ground': 'Fighting', 'rock': 'Fighting', 'bug': 'Grass', 'ice': 'Water', 'flying': 'Colorless'}

def get(url, binary=False):
	req = urllib.request.Request(url, headers={'User-Agent': 'atwf-bond-card'})
	with urllib.request.urlopen(req, timeout=60) as r:
		return r.read() if binary else json.loads(r.read())

def main():
	trainer, mon, shiny = sys.argv[1].lower(), sys.argv[2].lower().strip(), sys.argv[3] == '1'
	model = sys.argv[4] if len(sys.argv) > 4 and sys.argv[4] else 'gemini-2.5-flash-image'
	t = TRAINERS[trainer]
	p = get(f'https://pokeapi.co/api/v2/pokemon/{mon}')
	species = get(p['species']['url'])
	name = next((n['name'] for n in species['names'] if n['language']['name'] == 'en'), mon.title())
	art = p['sprites']['other']['official-artwork']['front_shiny' if shiny else 'front_default']
	bst = sum(s['base_stat'] for s in p['stats'])
	hp = max(60, min(340, round(bst / 4.6 / 10) * 10))
	energy = TYPES.get(p['types'][0]['type']['name'], 'Colorless')
	card = open(os.path.join(ROOT, t['card']), 'rb').read()
	mon_png = get(art, binary=True)
	title = f"{t['name']}'s {name}"
	prompt = f"""Create a brand-new full-art Pokémon Trading Card Game card, portrait 3:4, in exactly the same style, frame, layout, typography and painting quality as the first reference image (a "Special Illustration" style card with a silver frame, the title bar at the top, an Ability box, one attack, weakness/resistance/retreat row, flavor text and the "1 OF 1" and "001/001" marks at the bottom).
The trainer on the card is the same person as in the first reference image — {t['looks']} — with the same face, skin tone, hair, glasses and outfit, drawn in the same semi-realistic anime style, smiling and posing with their partner.
Their partner is {name}{' in its shiny coloring' if shiny else ''}, as in the second reference image (keep its exact design{' and its shiny colors' if shiny else ''}), standing beside the trainer full body, confident, like a close team.
The background is a dramatic scene that fits {name} and its type, with matching light effects.
Card text, spelled exactly: title "{title}", the small line under it "{t['name']}'s Pokémon", "BASIC", "HP {hp}" with the {energy} energy symbol. Invent one fitting Ability (red Ability label) and one attack for {name} with a short effect, the right energy costs and damage. Write a one- or two-line flavor text about the bond between {t['name']} and {name}. At the bottom: "illus. TCG Special", "H", "1 OF 1", "001/001" and a gold star.
Keep all text sharp, correctly spelled and inside the card. No extra borders, no watermark, nothing outside the card."""
	body = {'contents': [{'parts': [
		{'text': prompt},
		{'inline_data': {'mime_type': 'image/jpeg', 'data': base64.b64encode(card).decode()}},
		{'inline_data': {'mime_type': 'image/png', 'data': base64.b64encode(mon_png).decode()}},
	]}], 'generationConfig': {'responseModalities': ['IMAGE', 'TEXT'], 'imageConfig': {'aspectRatio': '3:4'}}}
	key = os.environ['GEMINI_API_KEY']
	req = urllib.request.Request(f'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent', data=json.dumps(body).encode(),
		headers={'Content-Type': 'application/json', 'x-goog-api-key': key})
	try:
		with urllib.request.urlopen(req, timeout=240) as r: out = json.loads(r.read())
	except urllib.error.HTTPError as e:
		err = e.read().decode()[:2000]
		print('Gemini said', e.code, err)
		json.dump({'model': model, 'error': e.code, 'detail': err}, open('bond-card.json', 'w'), indent=1)
		sys.exit(1)
	parts = (out.get('candidates') or [{}])[0].get('content', {}).get('parts', [])
	img = next((x for x in parts if 'inlineData' in x or 'inline_data' in x), None)
	texts = [x.get('text') for x in parts if x.get('text')]
	info = {'model': model, 'title': title, 'hp': hp, 'energy': energy, 'shiny': shiny, 'text': texts, 'finish': (out.get('candidates') or [{}])[0].get('finishReason'), 'usage': out.get('usageMetadata'), 'feedback': out.get('promptFeedback')}
	json.dump(info, open('bond-card.json', 'w'), indent=1)
	print(json.dumps(info, indent=1))
	if not img:
		print('No image came back.'); sys.exit(1)
	d = img.get('inlineData') or img.get('inline_data')
	open('bond-card.png', 'wb').write(base64.b64decode(d['data']))
	print('saved bond-card.png')

main()
