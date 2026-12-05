// Maps each Pokémon to a PokeAPI sprite id, for the draft summary image (PokeAPI's sprites can be drawn on a
// canvas and saved; Showdown's can't). Needs PokeAPI's pokemon.csv and pokemon_species.csv:
//   node tools/build-art-map.js pokemon.csv pokemon_species.csv
'use strict';
const fs = require('fs'), path = require('path');
const [pokemonCsv, speciesCsv] = process.argv.slice(2);
const rows = f => fs.readFileSync(f, 'utf8').trim().split('\n').slice(1).map(l => l.split(','));
const byIdent = new Map(rows(pokemonCsv).map(r => [r[1], { id: +r[0], species: +r[2], def: r[7] === '1' }]));
const speciesId = new Map(rows(speciesCsv).map(r => [r[1], +r[0]]));
const defaultFor = new Map([...byIdent.values()].filter(p => p.def).map(p => [p.species, p.id]));
const slug = n => n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[.'’:%]/g, '').replace(/[é]/g, 'e').replace(/[♀]/g, '-f').replace(/[♂]/g, '-m').replace(/\s+/g, '-');
const mons = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/data/pokemon.json'), 'utf8'));
const out = {}; let exact = 0, base = 0, miss = [];
for (const m of mons) {
	const e = byIdent.get(slug(m.n));
	if (e) { out[m.s] = e.id; exact++; continue; }
	const sp = speciesId.get(slug(m.b));
	if (sp && defaultFor.has(sp)) { out[m.s] = defaultFor.get(sp); base++; continue; }
	miss.push(m.n);
}
fs.writeFileSync(path.join(__dirname, '../public/data/art.json'), JSON.stringify(out));
console.log(`exact ${exact}, base species ${base}, missing ${miss.length}: ${miss.slice(0, 20).join(', ')}`);
