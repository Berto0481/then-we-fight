// Sprites for Pokémon that Pokémon Showdown hasn't fully drawn: it's missing an animated view
// (front, back, shiny or shiny back), or everything. These always use one full animated set instead, so
// the Pokémon looks the same everywhere (draft, team builder, battle): the 3D animated sprites from the
// game they're from, hosted by pokestats.gg. If one of those doesn't load, PokeAPI's still sprite (GitHub).
// Keys are Showdown sprite ids; numbers are PokeAPI's ids. When Showdown has the full animated set for one, take it off.
// Still on Showdown's sprites, as nothing better exists: Pikachu-Libre, Pichu-Spiky-eared.
window.SPRITE_EXTRA = (() => {
	const GAMES = { za: 'generation-ix/legends-za', sv: 'generation-ix/scarlet-violet', swsh: 'generation-viii/sword-shield' };
	const sets = {
		za: { // Legends: Z-A (the new Megas)
			'absol-megaz': 10307, 'barbaracle-mega': 10298, 'baxcalibur-mega': 10325, 'chandelure-mega': 10291, 'chesnaught-mega': 10292, 'chimecho-mega': 10306,
			'crabominable-mega': 10315, 'darkrai-mega': 10312, 'delphox-mega': 10293, 'dragalge-mega': 10299, 'drampa-mega': 10302, 'eelektross-mega': 10290,
			'excadrill-mega': 10287, 'falinks-mega': 10303, 'floette-mega': 10296, 'garchomp-megaz': 10309, 'glimmora-mega': 10321, 'golisopod-mega': 10316,
			'golurk-mega': 10313, 'greninja-bond': 10116, 'greninja-mega': 10294, 'hawlucha-mega': 10300, 'heatran-mega': 10311, 'lucario-megaz': 10310,
			'magearna-mega': 10317, 'magearna-originalmega': 10318, 'malamar-mega': 10297, 'meowstic-mmega': 10314, 'meowstic-fmega': 10326, 'pyroar-mega': 10295,
			'raichu-megax': 10304, 'raichu-megay': 10305, 'scolipede-mega': 10288, 'scovillain-mega': 10320, 'scrafty-mega': 10289, 'staraptor-mega': 10308,
			'tatsugiri-curlymega': 10322, 'tatsugiri-droopymega': 10323, 'tatsugiri-stretchymega': 10324, 'zeraora-mega': 10319, 'zygarde-mega': 10301,
		},
		sv: { // Scarlet / Violet
			'dialga-origin': 10245, 'ironbundle': 991, 'ironboulder': 1022, 'ironcrown': 1023, 'ironhands': 992, 'ironjugulis': 993,
			'ironleaves': 1010, 'ironmoth': 994, 'ironthorns': 995, 'ironvaliant': 1006, 'irontreads': 990, 'miraidon': 1008,
			'ogerpon-cornerstone': 10275, 'ogerpon': 1017, 'ogerpon-hearthflame': 10274, 'ogerpon-wellspring': 10273, 'palkia-origin': 10246, 'pecharunt': 1025,
			'pikachu-alola': 10099, 'pikachu-hoenn': 10095, 'pikachu-kalos': 10098, 'pikachu-original': 10094, 'pikachu-unova': 10097, 'pikachu-sinnoh': 10096,
			'pikachu-world': 10160, 'terapagos': 1024,
		},
		swsh: { // Sword / Shield (Gigantamax)
			'blastoise-gmax': 10197, 'cinderace-gmax': 10210, 'inteleon-gmax': 10211, 'rillaboom-gmax': 10209, 'urshifu-gmax': 10226, 'venusaur-gmax': 10195,
		},
	};
	const ids = {}; // sprite id -> [game, PokeAPI id]
	for (const [g, list] of Object.entries(sets)) for (const [s, id] of Object.entries(list)) ids[s] = [g, id];
	const norm = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
	const byNorm = new Map(Object.entries(ids).map(([s, v]) => [norm(s), v]));
	// same look as another sprite
	const alias = { 'rockruff-dusk': 'rockruff' };
	const ANIM = 'https://assets.pokestats.gg/pokeapi/v1/anim/pokemon/versions/';
	const STILL = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/';
	const path = (facing, shiny) => `${facing === 'back' ? 'back/' : ''}${shiny ? 'shiny/' : ''}`;
	const anim = ([g, id], facing, shiny) => `${ANIM}${GAMES[g]}/${path(facing, shiny)}${id}.webp`;
	const still = ([, id], facing, shiny) => `${STILL}${path(facing, shiny)}${id}.png`;
	return {
		ids, alias, anim, still,
		find: name => ids[name] || byNorm.get(norm(name)) || null, // by sprite id, or any spelling of the name
		isAnim: url => url.startsWith(ANIM),
		stillFor: url => { const m = url.match(/\/(back\/)?(shiny\/)?(\d+)\.webp$/); return m ? still([null, m[3]], m[1] ? 'back' : 'front', !!m[2]) : null; },
	};
})();
