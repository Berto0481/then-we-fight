// Sprites for Pokémon that Pokémon Showdown hasn't drawn yet (mostly the newest Megas).
// Showdown is missing some views of each of these (the back or the shiny, or everything), so they always use
// the animated Legends: Z-A set hosted by pokestats.gg (front, back, shiny), then PokeAPI's still pixel sprite (GitHub).
// When Showdown has the full animated set for one, take it off this list.
// Keys are Showdown sprite ids; numbers are PokeAPI's ids for the same forms.
window.SPRITE_EXTRA = (() => {
	const ids = {
		'absol-megaz': 10307, 'barbaracle-mega': 10298, 'baxcalibur-mega': 10325, 'darkrai-mega': 10312, 'dragalge-mega': 10299,
		'eelektross-mega': 10290, 'falinks-mega': 10303, 'garchomp-megaz': 10309, 'golisopod-mega': 10316, 'lucario-megaz': 10310,
		'magearna-mega': 10317, 'magearna-originalmega': 10318, 'malamar-mega': 10297, 'pyroar-mega': 10295, 'raichu-megax': 10304,
		'raichu-megay': 10305, 'scolipede-mega': 10288, 'scrafty-mega': 10289, 'staraptor-mega': 10308, 'zeraora-mega': 10319, 'zygarde-mega': 10301,
	};
	// same look as another sprite
	const alias = { 'rockruff-dusk': 'rockruff' };
	const ANIM = 'https://assets.pokestats.gg/pokeapi/v1/anim/pokemon/versions/generation-ix/legends-za/';
	const STILL = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/';
	// facing: 'front' | 'back'
	const anim = (id, facing, shiny) => `${ANIM}${facing === 'back' ? 'back/' : ''}${shiny ? 'shiny/' : ''}${id}.webp`;
	const still = (id, facing, shiny) => `${STILL}${facing === 'back' ? 'back/' : ''}${shiny ? 'shiny/' : ''}${id}.png`;
	return { ids, alias, anim, still, isAnim: url => url.startsWith(ANIM), stillFor: url => {
		const m = url.match(/legends-za\/(back\/)?(shiny\/)?(\d+)\.webp/);
		return m ? still(m[3], m[1] ? 'back' : 'front', !!m[2]) : null;
	} };
})();
