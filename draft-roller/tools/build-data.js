// Rebuilds public/data/pokemon.json and abilities.json from a Pokémon Showdown install.
//   node tools/build-data.js ../fusion-showdown/pokemon-showdown
// (run `node start.js` in fusion-showdown once first so Showdown is built)
//
// pokemon.json fields (short names keep the file small):
//   n name, s sprite id, b base species, t types, g gen, st base stats [hp,atk,def,spa,spd,spe]
//   m 1 if Mega/Primal, x 1 if Gigantamax/Eternamax, tag letters L/M/U/P (legendary, mythical, ultra beast, paradox)
//   f evolution family id (regional forms and Megas share their line's family)
//   e final evolutions [{n,s,t,st}] — empty when this Pokémon is already final
'use strict';
const path = require('path');
const fs = require('fs');

const psDir = path.resolve(process.argv[2] || '../fusion-showdown/pokemon-showdown');
const { Dex } = require(path.join(psDir, 'dist/sim'));
const AbilitiesText = require(path.join(psDir, 'dist/data/text/abilities')).AbilitiesText;
const dex = Dex.mod('gen9');
const all = dex.species.all().filter(s => s.exists && s.num > 0 && !['CAP', 'Pokestar', 'Custom'].includes(s.isNonstandard));
const byId = new Map(all.map(s => [s.id, s]));
const get = name => byId.get(dex.species.get(name).id);

// ---- evolution graph: children from `evos` and from other species' `prevo`
const children = new Map(all.map(s => [s.id, new Set()]));
for (const s of all) {
	for (const e of s.evos) { const c = get(e); if (c) children.get(s.id).add(c.id); }
	const p = s.prevo && get(s.prevo);
	if (p) children.get(p.id).add(s.id);
}
// evolutions Showdown's data doesn't link (e.g. Meltan evolves only in Pokémon GO)
for (const [from, to] of [['meltan', 'melmetal']]) if (byId.has(from) && byId.has(to)) children.get(from).add(to);

// ---- families via union-find over evolution links + base species links
const parent = new Map(all.map(s => [s.id, s.id]));
const find = x => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent.set(b, a); };
for (const s of all) {
	for (const c of children.get(s.id)) union(s.id, c);
	const base = get(s.baseSpecies);
	if (base) union(base.id, s.id);
}

function finals(s, seen = new Set()) {
	const kids = [...children.get(s.id)].filter(id => !seen.has(id));
	if (!kids.length) return [s];
	seen.add(s.id);
	const out = [];
	for (const id of kids) for (const f of finals(byId.get(id), seen)) if (!out.includes(f)) out.push(f);
	return out;
}
// L legendary, M mythical, U ultra beast, P paradox (can have several, e.g. "LP")
const EXTRA_PARADOX = ['gougingfire', 'ragingbolt', 'ironboulder', 'ironcrown']; // untagged in Showdown's data
function tagsOf(s) {
	const map = { 'Restricted Legendary': 'L', 'Sub-Legendary': 'L', 'Mythical': 'M', 'Paradox': 'P', 'Ultra Beast': 'U' };
	const letters = new Set((s.tags || []).map(t => map[t]).filter(Boolean));
	if (EXTRA_PARADOX.includes(dex.species.get(s.baseSpecies).id)) letters.add('P');
	return [...letters].join('');
}
const brief = s => ({ n: s.name, s: s.spriteid, t: s.types, st: Object.values(s.baseStats) });

// ---- pool: every Pokémon and form, minus cosmetic duplicates and gimmick-only forms
const seen = new Set();
const mons = [];
for (const s of all) {
	if (s.isNonstandard === 'LGPE') continue;
	if (/Totem/.test(s.forme)) continue;
	if (s.battleOnly && !s.isMega && !s.isPrimal) continue;
	if (seen.has(s.spriteid)) continue;
	seen.add(s.spriteid);
	const fin = finals(s).filter(f => f !== s);
	mons.push({
		n: s.name, s: s.spriteid, b: s.baseSpecies, t: s.types, g: s.gen, st: Object.values(s.baseStats),
		m: (s.isMega || s.isPrimal) ? 1 : 0,
		x: /Gmax|Eternamax/.test(s.forme) ? 1 : 0,
		tag: tagsOf(s),
		f: find(s.id),
		e: fin.map(brief),
	});
}
const abilities = dex.abilities.all()
	.filter(a => a.exists && a.num > 0 && !['CAP', 'Custom'].includes(a.isNonstandard))
	.map(a => ({ n: a.name, d: (AbilitiesText[a.id] && (AbilitiesText[a.id].shortDesc || AbilitiesText[a.id].desc)) || '' }));

const out = path.join(__dirname, '../public/data');
fs.writeFileSync(path.join(out, 'pokemon.json'), JSON.stringify(mons));
fs.writeFileSync(path.join(out, 'abilities.json'), JSON.stringify(abilities));
console.log(`${mons.length} Pokémon/forms, ${new Set(mons.map(m => m.f)).size} evolution families, ${abilities.length} abilities.`);
