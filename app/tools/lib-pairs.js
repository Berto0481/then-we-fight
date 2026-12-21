// Which Pokémon + ability pairings the proven-sets library covers.
//   std: every Pokémon in the draft pool with each of its own abilities
//   key: the abilities that change how a Pokémon is built (random-ability drafts) × the 150 strongest Pokémon
'use strict';
const KEY_ABILITIES = ['Huge Power', 'Pure Power', 'Contrary', 'Magic Guard', 'Speed Boost', 'Protean', 'Libero', 'Adaptability', 'Sheer Force', 'Technician',
	'Skill Link', 'Tough Claws', 'Strong Jaw', 'Iron Fist', 'Mega Launcher', 'Sharpness', 'Pixilate', 'Aerilate', 'Refrigerate', 'Galvanize', 'Tinted Lens',
	'Guts', 'Poison Heal', 'Regenerator', 'Intimidate', 'Unaware', 'Multiscale', 'Sturdy', 'Levitate', 'Prankster', 'Serene Grace', 'No Guard',
	'Compound Eyes', 'Drought', 'Drizzle', 'Sand Stream', 'Snow Warning', 'Desolate Land', 'Primordial Sea', 'Delta Stream', 'Electric Surge',
	'Psychic Surge', 'Grassy Surge', 'Swift Swim', 'Chlorophyll', 'Moxie', 'Beast Boost', 'Simple', 'Unburden', 'Gale Wings', 'Magic Bounce',
	'Thick Fat', 'Fur Coat', 'Filter', 'Water Bubble', 'Rock Head', 'Gorilla Tactics', 'Mold Breaker', 'Purifying Salt', 'Good as Gold'];
module.exports = L => ({
	KEY_ABILITIES,
	pairings(phase) {
		if (phase === 'key') {
			const ok = new Set(L.data.abilities.map(a => a.n)); // the site's random-ability drafts can roll any of them
			const top = L.POOL.slice().sort((a, b) => b.st.reduce((x, y) => x + y) - a.st.reduce((x, y) => x + y)).slice(0, 150);
			return top.flatMap(p => KEY_ABILITIES.filter(a => ok.has(a) || p.a.includes(a)).map(ab => ({ p, ab })));
		}
		return L.POOL.flatMap(p => [...new Set(p.a)].map(ab => ({ p, ab })));
	},
});
