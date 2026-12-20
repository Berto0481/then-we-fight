// Builds public/data/stones.json for Mega Stone Draft from pokemon.json and items.json:
//   node tools/build-stones.js
// One entry per Mega Stone / Primal orb (and Dragon Ascent for Mega Rayquaza, which has no stone):
//   n stone, mega the form it gives, s its sprite, t its types, a its ability, b the Pokémon that holds it
//   (bs sprite, ba abilities, bt types), d what the Mega adds to each base stat [hp,atk,def,spa,spd,spe]
// Where one item covers several forms (Meowsticite, Tatsugirinite, Magearnite), the first form is used.
'use strict';
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '../public/data');
const P = JSON.parse(fs.readFileSync(path.join(dir, 'pokemon.json'), 'utf8'));
const items = JSON.parse(fs.readFileSync(path.join(dir, 'items.json'), 'utf8'));
const byName = new Map(P.map(p => [p.n, p]));
// the form a Mega comes from, when it isn't the base species
const FROM = { 'Floette-Mega': 'Floette-Eternal', 'Zygarde-Mega': 'Zygarde-Complete', 'Magearna-Original-Mega': 'Magearna-Original', 'Meowstic-F-Mega': 'Meowstic-F' };
// forms that aren't in pokemon.json (battle-only): their base stats, for what the Mega adds
const STATS = { 'Zygarde-Complete': [216, 100, 121, 91, 95, 85] };
const ONE_OF = { Meowsticite: 'Meowstic-M-Mega', Tatsugirinite: 'Tatsugiri-Curly-Mega', Magearnite: 'Magearna-Mega' };
const megas = P.filter(p => p.m);
const out = [];
for (const it of items) {
	let mega;
	if (it.n === 'Red Orb') mega = 'Groudon-Primal';
	else if (it.n === 'Blue Orb') mega = 'Kyogre-Primal';
	else if (/Mega Evolve/.test(it.d)) {
		if (ONE_OF[it.n]) mega = ONE_OF[it.n];
		else {
			const holder = (it.d.match(/held by an? (?:Eternal Flower )?(.+?)(?: in Complete Forme)?, this item/) || [])[1];
			const suffix = (it.n.match(/ ([XYZ])$/) || [])[1];
			const cands = megas.filter(m => m.b === holder && !/Primal/.test(m.n));
			mega = suffix ? (cands.find(m => m.n.endsWith('-Mega-' + suffix)) || {}).n : (cands.find(m => m.n === holder + '-Mega') || cands[0] || {}).n;
		}
	} else continue;
	if (!mega) { console.warn('no Mega for', it.n); continue; }
	out.push({ stone: it.n, mega });
}
out.push({ stone: 'Dragon Ascent', mega: 'Rayquaza-Mega' }); // Mega Rayquaza needs the move, not a stone
const stones = out.map(({ stone, mega }) => {
	const m = byName.get(mega), b = byName.get(FROM[mega] || mega.replace(/-(Mega(-[XYZ])?|Primal)$/, '')) || byName.get(m.b);
	const from = STATS[FROM[mega]] || b.st;
	return { n: stone, mega: m.n, s: m.s, t: m.t, a: m.a, st: m.st, b: b.n, bs: b.s, bt: b.t, ba: b.a, d: m.st.map((v, i) => v - from[i]) };
});
const used = new Set(stones.map(s => s.mega));
const left = megas.filter(m => !used.has(m.n)).map(m => m.n);
fs.writeFileSync(path.join(dir, 'stones.json'), JSON.stringify(stones));
console.log(`${stones.length} stones. Megas without their own stone: ${left.join(', ') || 'none'}`);
