// ✨ Recommend audit, part 2: looks over the sets build-audit.js wrote and flags known mistakes: abilities with
// nothing to work with, items that clash with the set, wasted moves, natures and EVs pointing the wrong way.
//   node tools/build-check.js sets.jsonl[.gz] ... [--json]   → a report (most common problems first, with examples)
'use strict';
const fs = require('fs'), zlib = require('zlib');
process.env.LIBONLY = '1';
const L = require('./rec-eval.js');
const D = L.ctx.DraftBattleEngine.Dex;
const id = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const mv = n => D.moves.get(n);
const files = process.argv.slice(2).filter(f => !f.startsWith('--'));
const teams = [];
for (const f of files) { const t = f.endsWith('.gz') ? zlib.gunzipSync(fs.readFileSync(f)).toString() : fs.readFileSync(f, 'utf8'); for (const l of t.split('\n')) if (l.trim()) teams.push(JSON.parse(l)); }
const hasEvo = n => { const s = D.species.get(n); return s.exists && (s.evos || []).length > 0; };
const SELFDROP = ['overheat', 'leafstorm', 'dracometeor', 'superpower', 'closecombat', 'vcreate', 'makeitrain', 'psychoboost', 'fleurcannon', 'armorcannon', 'hammerarm', 'icehammer', 'headlongrush', 'clangingscales', 'spinout', 'dragonascent', 'hyperspacefury', 'shellsmash'];
const SUNMOVES = ['solarbeam', 'solarblade', 'weatherball', 'growth', 'morningsun', 'synthesis', 'moonlight'];
const CONSUMED = /Berry$|Herb$|Seed$|Gem$|Focus Sash|Booster Energy|Air Balloon|Weakness Policy|Eject (Button|Pack)|Red Card|Throat Spray|Blunder Policy|Room Service|Adrenaline Orb|Absorb Bulb|Cell Battery|Luminous Moss|Snowball/;
const TYPEITEM = { Charcoal: 'Fire', 'Mystic Water': 'Water', 'Miracle Seed': 'Grass', Magnet: 'Electric', 'Never-Melt Ice': 'Ice', 'Black Belt': 'Fighting', 'Poison Barb': 'Poison', 'Soft Sand': 'Ground', 'Sharp Beak': 'Flying', 'Twisted Spoon': 'Psychic', 'Silver Powder': 'Bug', 'Hard Stone': 'Rock', 'Spell Tag': 'Ghost', 'Dragon Fang': 'Dragon', 'Black Glasses': 'Dark', 'Metal Coat': 'Steel', 'Fairy Feather': 'Fairy', 'Silk Scarf': 'Normal' };
const TYPEAB = { 'Water Bubble': 'Water', Steelworker: 'Steel', Transistor: 'Electric', "Dragon's Maw": 'Dragon', 'Rocky Payload': 'Rock', 'Steely Spirit': 'Steel', Blaze: 'Fire' };
const SETUPPHYS = ['swordsdance', 'dragondance', 'bulkup', 'victorydance', 'coil', 'honeclaws', 'bellydrum', 'howl', 'filletaway'], SETUPSPEC = ['nastyplot', 'calmmind', 'quiverdance', 'tailglow', 'geomancy', 'torchsong'];
const NATURE = n => D.natures.get(n);
const issues = new Map();
const flag = (rule, kind, mode, set, note) => {
	const k = rule; if (!issues.has(k)) issues.set(k, { rule, kind, n: 0, byMode: {}, ex: [] });
	const o = issues.get(k); o.n++; o.byMode[mode] = (o.byMode[mode] || 0) + 1;
	if (o.ex.length < 5) o.ex.push(`${set.species} @ ${set.item || 'no item'} / ${set.ability}: ${set.moves.join(', ')}${note ? ' — ' + note : ''}`);
};
let nSets = 0; const perMode = {};
for (const T of teams) {
	const mode = T.m;
	const teamAbs = T.team.map(s => s.ability), teamMoves = T.team.flatMap(s => s.moves.map(id));
	for (const s of T.team) {
		nSets++; perMode[mode] = (perMode[mode] || 0) + 1;
		const ms = s.moves.map(mv).filter(m => m.exists), ids = ms.map(m => m.id);
		const atk = ms.filter(m => m.category !== 'Status'), stat = ms.filter(m => m.category === 'Status');
		const types = s.types || [], st = s.st || [50, 50, 50, 50, 50, 50];
		const phys = atk.filter(m => m.category === 'Physical'), spec = atk.filter(m => m.category === 'Special');
		const ab = s.ability, item = s.item || '';
		const F = (rule, kind, note) => flag(rule, kind, mode, s, note);
		// ---- abilities with nothing to work with
		const needs = { Technician: m => m.basePower > 0 && m.basePower <= 60, 'Skill Link': m => !!m.multihit, 'Iron Fist': m => m.flags.punch, 'Strong Jaw': m => m.flags.bite, Sharpness: m => m.flags.slicing, 'Mega Launcher': m => m.flags.pulse, 'Punk Rock': m => m.flags.sound, 'Liquid Voice': m => m.flags.sound, 'Tough Claws': m => m.flags.contact, Reckless: m => !!(m.recoil || m.hasCrashDamage), 'Sheer Force': m => !!(m.secondary || m.secondaries || (m.self && m.self.boosts)), 'Serene Grace': m => !!(m.secondary || m.secondaries), Pixilate: m => m.type === 'Normal', Aerilate: m => m.type === 'Normal', Refrigerate: m => m.type === 'Normal', Galvanize: m => m.type === 'Normal', 'Sand Force': m => ['Rock', 'Ground', 'Steel'].includes(m.type), Contrary: m => SELFDROP.includes(m.id) || !!(m.self && m.self.boosts && Object.values(m.self.boosts).some(v => v < 0)) };
		if (needs[ab] && !atk.some(needs[ab]) && !(ab === 'Contrary' && stat.some(m => SELFDROP.includes(m.id)))) F(`${ab} with no move it boosts`, 'ability');
		if (TYPEAB[ab] && ab !== 'Blaze' && !atk.some(m => m.type === TYPEAB[ab])) F(`${ab} without a ${TYPEAB[ab]} attack`, 'ability');
		if (ab === 'Prankster' && !stat.length) F('Prankster with no status moves', 'ability');
		if (ab === 'Simple' && !ids.some(x => SETUPPHYS.includes(x) || SETUPSPEC.includes(x))) F('Simple with no set-up move', 'ability');
		if (['Huge Power', 'Pure Power'].includes(ab) && spec.length > phys.length) F(`${ab} on mostly special attacks`, 'ability');
		if (['Guts', 'Toxic Boost', 'Flare Boost', 'Quick Feet', 'Marvel Scale'].includes(ab) && !/Flame Orb|Toxic Orb/.test(item)) F(`${ab} without a Flame/Toxic Orb`, 'combo');
		if (ab === 'Poison Heal' && item !== 'Toxic Orb') F('Poison Heal without a Toxic Orb', 'combo');
		if (ab === 'Unburden' && !CONSUMED.test(item)) F('Unburden without an item that gets used up', 'combo');
		if (['Drought', 'Desolate Land'].includes(ab) && !atk.some(m => m.type === 'Fire') && !ids.some(x => SUNMOVES.includes(x))) F(`${ab} with no Fire attack or sun move`, 'ability');
		if (['Drizzle', 'Primordial Sea'].includes(ab) && !atk.some(m => m.type === 'Water') && !ids.some(x => ['thunder', 'hurricane', 'weatherball'].includes(x))) F(`${ab} with no Water attack or rain move`, 'ability');
		const W = { 'Swift Swim': ['Drizzle', 'Primordial Sea', 'raindance'], Chlorophyll: ['Drought', 'Desolate Land', 'Orichalcum Pulse', 'sunnyday'], 'Sand Rush': ['Sand Stream', 'Sand Spit', 'sandstorm'], 'Slush Rush': ['Snow Warning', 'snowscape', 'chillyreception'] };
		if (W[ab] && !W[ab].some(w => teamAbs.includes(w) || teamMoves.includes(w))) F(`${ab} with no weather on the team`, 'ability');
		if (['Protosynthesis', 'Quark Drive'].includes(ab) && item !== 'Booster Energy' && !teamAbs.some(a => ['Drought', 'Electric Surge', 'Hadron Engine', 'Orichalcum Pulse'].includes(a))) F(`${ab} without Booster Energy or the field it needs`, 'combo');
		// ---- items that clash with the set
		if (/^Choice/.test(item) && stat.some(m => !['trick', 'switcheroo'].includes(m.id))) F('Choice item with status or set-up moves', 'item', stat.map(m => m.name).join(', '));
		if (item === 'Choice Band' && spec.length > phys.length) F('Choice Band on a special attacker', 'item');
		if (item === 'Choice Specs' && phys.length > spec.length) F('Choice Specs on a physical attacker', 'item');
		if (item === 'Assault Vest' && stat.length) F('Assault Vest with status moves (it blocks them)', 'item');
		if (item === 'Eviolite' && !hasEvo(s.base || s.species)) F('Eviolite on a Pokémon that can\'t evolve', 'item');
		if (/Flame Orb|Toxic Orb/.test(item) && !['Guts', 'Toxic Boost', 'Flare Boost', 'Quick Feet', 'Marvel Scale', 'Poison Heal', 'Magic Guard'].includes(ab) && !ids.includes('facade') && !ids.includes('psychoshift')) F('Flame/Toxic Orb with nothing that uses it', 'item');
		if (item === 'Booster Energy' && !['Protosynthesis', 'Quark Drive'].includes(ab)) F('Booster Energy without Protosynthesis/Quark Drive', 'item');
		if (item === 'Power Herb' && !ms.some(m => m.flags.charge)) F('Power Herb with no charging move', 'item');
		if (item === 'Throat Spray' && !atk.some(m => m.flags.sound)) F('Throat Spray with no sound move', 'item');
		if (item === 'White Herb' && !ids.some(x => SELFDROP.includes(x))) F('White Herb with no stat-lowering move', 'item');
		if (item === 'Black Sludge' && !types.includes('Poison')) F('Black Sludge on a non-Poison type (it hurts)', 'item');
		if (item === 'Life Orb' && atk.length <= 1) F('Life Orb with one attack or none', 'item');
		if (TYPEITEM[item] && !atk.some(m => m.type === TYPEITEM[item])) F(`${item} with no ${TYPEITEM[item]} attack`, 'item');
		if (item === 'Light Ball' && !/^Pikachu/.test(s.species)) F('Light Ball on a non-Pikachu', 'item');
		if (item === 'Weakness Policy' && st[0] + st[2] + st[4] < 200) F('Weakness Policy on a frail Pokémon', 'item');
		if (item === 'Heat Rock' && !teamAbs.includes('Drought') && !ids.includes('sunnyday')) F('Heat Rock without sun', 'item');
		if (item === 'Damp Rock' && !teamAbs.includes('Drizzle') && !ids.includes('raindance')) F('Damp Rock without rain', 'item');
		if (item === 'Light Clay' && !ids.some(x => ['reflect', 'lightscreen', 'auroraveil'].includes(x))) F('Light Clay without screens', 'item');
		if (!item && !ids.includes('acrobatics') && !s.name) F('No item at all', 'item');
		// ---- wasted moves
		if (atk.length && !atk.some(m => types.includes(m.type) || (ab === 'Pixilate' && m.type === 'Normal' && types.includes('Fairy')))) F('No attack of its own type', 'moves');
		const byType = {}; atk.filter(m => m.priority <= 0 && m.basePower > 0 && !m.selfSwitch).forEach(m => { byType[m.type] = (byType[m.type] || []).concat(m.name); });
		for (const [t, list] of Object.entries(byType)) if (list.length >= 2 && !['Normal'].includes(t) || list.length >= 3) { F('Two attacks of the same type', 'moves', `${t}: ${list.join(' + ')}`); break; }
		const ok = (m, a) => { const n = NATURE(s.nature); const at = st[1] * (n.plus === 'atk' ? 1.1 : n.minus === 'atk' ? 0.9 : 1), sa = st[3] * (n.plus === 'spa' ? 1.1 : n.minus === 'spa' ? 0.9 : 1); return a === 'p' ? at >= sa * 0.75 : sa >= at * 0.75; };
		const fixedDmg = m => ['bodypress', 'foulplay', 'seismictoss', 'nightshade', 'superfang', 'finalgambit', 'counter', 'mirrorcoat', 'metalburst', 'psyshock', 'psystrike', 'secretsword', 'photongeyser', 'shellsidearm', 'terablast', 'knockoff', 'uturn', 'voltswitch', 'flipturn', 'rapidspin', 'mortalspin', 'fakeout', 'suckerpunch', 'icywind', 'electroweb', 'snarl'].includes(m.id);
		const wrongP = phys.filter(m => !fixedDmg(m) && !ok(m, 'p')), wrongS = spec.filter(m => !fixedDmg(m) && !ok(m, 's'));
		if (wrongP.length) F('Physical attack on a special attacker', 'moves', wrongP.map(m => m.name).join(', '));
		if (wrongS.length) F('Special attack on a physical attacker', 'moves', wrongS.map(m => m.name).join(', '));
		if (ids.some(x => SETUPPHYS.includes(x)) && !phys.length) F('Physical set-up move with no physical attacks', 'moves');
		if (ids.some(x => SETUPSPEC.includes(x)) && !spec.length) F('Special set-up move with no special attacks', 'moves');
		if (ids.some(x => ['solarbeam', 'solarblade'].includes(x)) && !teamAbs.includes('Drought') && !teamMoves.includes('sunnyday') && item !== 'Power Herb') F('Solar Beam without sun or Power Herb', 'moves');
		if (ids.includes('dreameater') && !ids.some(x => ['spore', 'sleeppowder', 'hypnosis', 'yawn', 'darkvoid', 'lovelykiss', 'sing', 'grasswhistle'].includes(x))) F('Dream Eater with no sleep move', 'moves');
		if (ids.includes('belch') && !/Berry$/.test(item)) F('Belch without a berry', 'moves');
		if (ids.includes('lastresort')) F('Last Resort', 'moves');
		if (s.moves.length < 4) F('Fewer than 4 moves', 'moves');
		// ---- nature and EVs
		const n = NATURE(s.nature);
		if (n.minus === 'atk' && phys.filter(m => !fixedDmg(m)).length >= 2) F('Nature lowers Attack but it runs physical attacks', 'spread', s.nature);
		if (n.minus === 'spa' && spec.filter(m => !fixedDmg(m)).length >= 2) F('Nature lowers Sp. Atk but it runs special attacks', 'spread', s.nature);
		if (n.plus === 'atk' && !phys.length) F('Nature raises Attack but it has no physical attacks', 'spread', s.nature);
		if (n.plus === 'spa' && !spec.length) F('Nature raises Sp. Atk but it has no special attacks', 'spread', s.nature);
		if (s.evs.atk >= 100 && !phys.length) F('Attack EVs with no physical attacks', 'spread');
		if (s.evs.spa >= 100 && !spec.length) F('Sp. Atk EVs with no special attacks', 'spread');
		if (item === 'Choice Scarf' && n.minus === 'spe') F('Choice Scarf with a Speed-lowering nature', 'spread');
	}
}
const list = [...issues.values()].sort((a, b) => b.n - a.n);
if (process.argv.includes('--json')) { console.log(JSON.stringify({ sets: nSets, perMode, issues: list })); process.exit(0); }
console.log(`${nSets} sets from ${teams.length} teams (${Object.entries(perMode).map(([m, n]) => `${m} ${n}`).join(', ')})`);
const anySet = new Set();
for (const o of list) console.log(`\n${(o.n / nSets * 100).toFixed(1)}%  ${o.rule}  [${o.kind}]  (${Object.entries(o.byMode).map(([m, n]) => `${m} ${(n / perMode[m] * 100).toFixed(1)}%`).join(', ')})\n    ${o.ex.join('\n    ')}`);
