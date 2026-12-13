// Battle math check: every damage number the battle simulator produces (what really happens in a battle) against
// the damage calculator the battle screen's tooltips and Claudio use, in the same situations: stat stages, natures
// and EVs, attacking and defending abilities (also drafted onto other Pokémon), items, weather, terrain, screens,
// burns, Terastallization (same type, new type, Adaptability, Tera Blast, the 60-power floor, Stellar) and Fusion
// Draft's types. Plus: our Pokémon data and the team builder's stat numbers against the simulator's.
'use strict';
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) failures++; };
const fs = require('fs');
const P = require('path').join(__dirname, '../public/') ;
const E = new Function(fs.readFileSync(P + 'battle/battle-engine.js', 'utf8') + ';return DraftBattleEngine;')();
const C = new Function(fs.readFileSync(P + 'battle/calc.js', 'utf8') + ';return DraftCalc;')();

const set = (o) => ({ name: '', species: o.species, item: o.item || '', ability: o.ability || 'No Ability', moves: o.moves || ['splash'],
	nature: o.nature || 'Serious', evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0, ...(o.evs || {}) }, ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31, ...(o.ivs || {}) },
	level: o.level || 50, gender: '', teraType: o.tera || undefined, ...(o.fusionTypes ? { fusionTypes: o.fusionTypes } : {}) });
// one hit of `move` from att to def, with the damage roll pinned to min or max; no crits; everything hits
function hit(s, roll) {
	const b = new E.DraftBattle({ p1: { name: 'A', team: [set({ ...s.att, moves: [s.move] })] }, p2: { name: 'B', team: [set({ ...s.def, moves: ['splash'] })] }, seed: [1, 2, 3, 4] });
	const B = b.battle;
	B.randomChance = (n, d) => n / d >= 0.5; // moves hit; no crits, no secondary effects
	B.randomizer = x => roll === 'min' ? Math.floor(x * 85 / 100) : x;
	b.choose('p1', 'team 1'); b.choose('p2', 'team 1');
	const A = B.p1.active[0], D = B.p2.active[0];
	if (s.boostA) Object.assign(A.boosts, s.boostA);
	if (s.boostD) Object.assign(D.boosts, s.boostD);
	if (s.statusA) A.setStatus(s.statusA, A, null, true);
	if (s.weather) B.field.setWeather(s.weather, A);
	if (s.terrain) B.field.setTerrain(s.terrain, A);
	if (s.screens) B.p2.addSideCondition(s.screens, D);
	if (s.teraD) { D.canTerastallize = s.def.tera; B.actions.terastallize(D); }
	D.maxhp = D.baseMaxhp = D.hp = 100000; // never KO: read the full damage
	if (s.defHpFull === false) D.hp = 50000;
	let dealt = 0;
	const sd = B.spreadDamage.bind(B);
	B.spreadDamage = (damage, targets, source, effect, inst) => { const before = (targets || []).map(t => t && t.hp); const r = sd(damage, targets, source, effect, inst); if (effect && effect.effectType === 'Move') (targets || []).forEach((t, i) => { if (t === D) dealt += before[i] - t.hp; }); return r; };
	const err = b.choose('p1', 'move 1' + (s.tera ? ' terastallize' : '')) || b.choose('p2', 'move 1');
	if (err) return { err };
	const log = B.log.slice(-40).join('\n');
	return { dmg: dealt, log, A, D, B };
}
function sim(s) { const lo = hit(s, 'min'), hi = hit(s, 'max'); if (lo.err || hi.err) return { err: lo.err || hi.err }; return { min: lo.dmg, max: hi.dmg, log: hi.log, A: hi.A, D: hi.D }; }

const W = { sunnyday: 'Sun', raindance: 'Rain', sandstorm: 'Sand', snowscape: 'Snow' };
const T = { electricterrain: 'Electric', grassyterrain: 'Grassy', psychicterrain: 'Psychic', mistyterrain: 'Misty' };
const STATUS = { brn: 'brn', par: 'par', psn: 'psn', tox: 'tox' };
function calc(s) {
	const o = x => ({ level: 50, ability: x.ability, item: x.item || undefined, nature: x.nature || 'Serious', evs: x.evs || {}, ivs: x.ivs || {} });
	const att = { species: s.att.species, opts: { ...o(s.att), abilityOn: s.att.ability === 'Slow Start' || undefined, boosts: s.boostA || {}, status: STATUS[s.statusA], teraType: s.tera ? s.att.tera : undefined,
		overrides: s.att.fusionTypes ? { types: s.att.fusionTypes } : undefined } };
	const def = { species: s.def.species, opts: { ...o(s.def), teraType: s.teraD ? s.def.tera : undefined, boosts: s.boostD || {}, overrides: s.def.fusionTypes ? { types: s.def.fusionTypes } : undefined } };
	const field = { weather: W[s.weather], terrain: T[s.terrain], defenderSide: { isReflect: s.screens === 'reflect', isLightScreen: s.screens === 'lightscreen' } };
	return C.damage(att, def, s.move, field, s.tera && s.att.tera === 'Stellar' ? { isStellarFirstUse: true } : undefined);
}
const S = [];
const add = (label, s, expect) => S.push({ label, s, expect });
const chomp = { species: 'Garchomp', ability: 'Rough Skin' }, tank = { species: 'Snorlax', ability: 'Immunity' };
// --- plain + stat stages
for (const st of [-6, -2, -1, 0, 1, 2, 3, 6]) add(`Atk ${st >= 0 ? '+' : ''}${st}`, { att: chomp, def: tank, move: 'Earthquake', boostA: { atk: st } });
for (const st of [-2, 2, 6]) add(`Def ${st >= 0 ? '+' : ''}${st}`, { att: chomp, def: tank, move: 'Earthquake', boostD: { def: st } });
add('SpA +2 vs SpD -1', { att: { species: 'Gengar', ability: 'Cursed Body' }, def: { species: 'Garchomp', ability: 'Rough Skin' }, move: 'Shadow Ball', boostA: { spa: 2 }, boostD: { spd: -1 } });
add('nature + EVs', { att: { ...chomp, nature: 'Adamant', evs: { atk: 252 } }, def: { ...tank, nature: 'Impish', evs: { hp: 252, def: 252 } }, move: 'Earthquake' });
// --- abilities (attacker)
const abil = [['Huge Power', 'Azumarill', 'Aqua Tail'], ['Adaptability', 'Porygon-Z', 'Hyper Beam'], ['Technician', 'Scizor', 'Bullet Punch'], ['Tough Claws', 'Barbaracle', 'Razor Shell'],
	['Sheer Force', 'Nidoking', 'Sludge Wave'], ['Iron Fist', 'Conkeldurr', 'Drain Punch'], ['Hustle', 'Durant', 'X-Scissor'], ['Strong Jaw', 'Tyrantrum', 'Crunch'], ['Sharpness', 'Gallade', 'Sacred Sword'],
	['Aerilate', 'Pinsir-Mega', 'Return'], ['Pixilate', 'Sylveon', 'Hyper Voice'], ['Refrigerate', 'Aurorus', 'Hyper Voice'], ['Galvanize', 'Golem-Alola', 'Double-Edge'], ['Transistor', 'Regieleki', 'Thunderbolt'],
	['Dragon\'s Maw', 'Regidrago', 'Dragon Pulse'], ['Steelworker', 'Dhelmise', 'Flash Cannon'], ['Water Bubble', 'Araquanid', 'Liquidation'], ['Punk Rock', 'Toxtricity', 'Overdrive'], ['Reckless', 'Staraptor', 'Brave Bird'],
	['Sand Force', 'Excadrill', 'Iron Head', 'sandstorm'], ['Solar Power', 'Charizard', 'Flamethrower', 'sunnyday'], ['Guts', 'Ursaluna', 'Facade', null, 'brn'], ['Toxic Boost', 'Zangoose', 'Facade', null, 'psn'],
	['Gorilla Tactics', 'Darmanitan-Galar', 'Icicle Crash'], ['Rocky Payload', 'Bombirdier', 'Rock Slide'], ['Supreme Overlord', 'Kingambit', 'Kowtow Cleave'], ['Analytic', 'Magnezone', 'Thunderbolt'],
	['Blaze', 'Infernape', 'Flare Blitz'], ['Mega Launcher', 'Clawitzer', 'Water Pulse'], ['Tinted Lens', 'Yanmega', 'Bug Buzz'], ['Neuroforce', 'Necrozma-Ultra', 'Photon Geyser']];
for (const [ab, sp, mv, w, stt] of abil) add(`ability ${ab}`, { att: { species: sp, ability: ab }, def: tank, move: mv, weather: w || undefined, statusA: stt || undefined });
// Huge Power on a different body (draft: any ability on any Pokémon)
add('Huge Power on Garchomp (drafted ability)', { att: { species: 'Garchomp', ability: 'Huge Power' }, def: tank, move: 'Earthquake' });
add('Adaptability on Garchomp', { att: { species: 'Garchomp', ability: 'Adaptability' }, def: tank, move: 'Earthquake' });
// --- defender abilities
const dab = [['Multiscale', 'Dragonite', 'Ice Beam', 'Gengar'], ['Fur Coat', 'Alolan Persian', 'Earthquake', 'Garchomp'], ['Ice Scales', 'Frosmoth', 'Flamethrower', 'Charizard'], ['Thick Fat', 'Snorlax', 'Flamethrower', 'Charizard'],
	['Filter', 'Mr. Mime', 'Earthquake', 'Garchomp'], ['Fluffy', 'Dubwool', 'Close Combat', 'Conkeldurr'], ['Heatproof', 'Bronzong', 'Flamethrower', 'Charizard'], ['Purifying Salt', 'Garganacl', 'Shadow Ball', 'Gengar'],
	['Solid Rock', 'Rhyperior', 'Surf', 'Starmie'], ['Punk Rock', 'Toxtricity', 'Hyper Voice', 'Porygon-Z'], ['Water Bubble', 'Araquanid', 'Flamethrower', 'Charizard']];
for (const [ab, sp, mv, at] of dab) add(`defender ${ab}`, { att: { species: at, ability: 'No Ability' }, def: { species: sp === 'Alolan Persian' ? 'Persian-Alola' : sp, ability: ab }, move: mv });
// --- items
for (const [it, mv] of [['Choice Band', 'Earthquake'], ['Life Orb', 'Earthquake'], ['Expert Belt', 'Stone Edge'], ['Soft Sand', 'Earthquake'], ['Dragon Fang', 'Dragon Claw'], ['Muscle Band', 'Earthquake'], ['Black Belt', 'Brick Break']])
	add(`item ${it}`, { att: { ...chomp, item: it }, def: { species: 'Tyranitar', ability: 'Unnerve' }, move: mv });
add('item Choice Specs', { att: { species: 'Gengar', ability: 'Cursed Body', item: 'Choice Specs' }, def: { species: 'Garchomp', ability: 'Rough Skin' }, move: 'Shadow Ball' });
add('Assault Vest def', { att: { species: 'Gengar', ability: 'Cursed Body' }, def: { species: 'Garchomp', ability: 'Rough Skin', item: 'Assault Vest' }, move: 'Shadow Ball' });
add('Eviolite def', { att: chomp, def: { species: 'Chansey', ability: 'Natural Cure', item: 'Eviolite' }, move: 'Earthquake' });
// --- field
add('rain Surf', { att: { species: 'Starmie', ability: 'Natural Cure' }, def: tank, move: 'Surf', weather: 'raindance' });
add('sun Surf', { att: { species: 'Starmie', ability: 'Natural Cure' }, def: tank, move: 'Surf', weather: 'sunnyday' });
add('electric terrain', { att: { species: 'Jolteon', ability: 'Volt Absorb' }, def: tank, move: 'Thunderbolt', terrain: 'electricterrain' });
add('Reflect', { att: chomp, def: tank, move: 'Earthquake', screens: 'reflect' });
add('burned physical', { att: chomp, def: tank, move: 'Earthquake', statusA: 'brn' });
// --- Tera
add('Tera same type (Ground→Ground, 2x STAB)', { att: { ...chomp, tera: 'Ground' }, def: tank, move: 'Earthquake', tera: true });
add('Tera new type (Fire, Fire Fang 1.5x)', { att: { ...chomp, tera: 'Fire' }, def: tank, move: 'Fire Fang', tera: true });
add('Tera new type keeps old STAB (Dragon Claw)', { att: { ...chomp, tera: 'Fire' }, def: tank, move: 'Dragon Claw', tera: true });
add('Tera + Adaptability same type (2.25x)', { att: { species: 'Porygon-Z', ability: 'Adaptability', tera: 'Normal' }, def: { species: 'Garchomp', ability: 'Rough Skin' }, move: 'Hyper Beam', tera: true });
add('Tera + Adaptability new type (2x)', { att: { species: 'Porygon-Z', ability: 'Adaptability', tera: 'Ghost' }, def: { species: 'Garchomp', ability: 'Rough Skin' }, move: 'Shadow Ball', tera: true });
add('Tera Blast physical (Atk>SpA)', { att: { ...chomp, tera: 'Fire' }, def: tank, move: 'Tera Blast', tera: true });
add('Tera Blast special', { att: { species: 'Gengar', ability: 'Cursed Body', tera: 'Fairy' }, def: tank, move: 'Tera Blast', tera: true });
add('Tera 60 BP floor (Mach Punch)', { att: { species: 'Conkeldurr', ability: 'Guts', tera: 'Fighting' }, def: tank, move: 'Mach Punch', tera: true });
add('Tera 60 BP floor + Technician', { att: { species: 'Breloom', ability: 'Technician', tera: 'Fighting' }, def: tank, move: 'Mach Punch', tera: true });
add('Tera Stellar (Earthquake first use)', { att: { ...chomp, tera: 'Stellar' }, def: tank, move: 'Earthquake', tera: true });
add('Tera Stellar non-STAB (Fire Fang)', { att: { ...chomp, tera: 'Stellar' }, def: tank, move: 'Fire Fang', tera: true });
add('defender Tera changes weakness', { att: chomp, def: { ...tank, tera: 'Flying' }, move: 'Earthquake', teraD: true });

// a few more: one-type fusions (the calc used to keep the body's second type), Frustration, Slow Start
add('one-type fusion defender (Water on Grass/Ghost body)', { att: { species: 'Torkoal', ability: 'White Smoke' }, def: { species: 'Decidueye', ability: 'Overgrow', fusionTypes: ['Water'] }, move: 'Jump Kick' });
add('one-type fusion attacker loses body STAB', { att: { species: 'Toxapex', ability: 'Regenerator', fusionTypes: ['Grass'] }, def: tank, move: 'Sludge Bomb' });
add('one-type fusion attacker new STAB', { att: { species: 'Toxapex', ability: 'Regenerator', fusionTypes: ['Grass'] }, def: tank, move: 'Giga Drain' });
add('Frustration (full friendship: 1 power)', { att: chomp, def: tank, move: 'Frustration' });
add('Return (full friendship: 102 power)', { att: chomp, def: tank, move: 'Return' });
add('Slow Start halves Attack', { att: { species: 'Regigigas', ability: 'Slow Start' }, def: { species: 'Garchomp', ability: 'Rough Skin' }, move: 'Body Slam' });
// --- Fusion (types from another Pokémon, stats from the body)
const fz = { species: 'Garchomp', ability: 'Rough Skin', fusionTypes: ['Water', 'Fairy'] };
add('fusion: lost body STAB (EQ)', { att: fz, def: tank, move: 'Earthquake' });
add('fusion: new STAB (Moonblast)', { att: fz, def: tank, move: 'Moonblast' });
add('fusion: new STAB (Liquidation)', { att: fz, def: tank, move: 'Liquidation' });
add('fusion + Tera matching fusion type (2x)', { att: { ...fz, tera: 'Water' }, def: tank, move: 'Liquidation', tera: true });
add('fusion + Tera body type (1.5x, not 2x)', { att: { ...fz, tera: 'Ground' }, def: tank, move: 'Earthquake', tera: true });
add('fusion + Adaptability', { att: { ...fz, ability: 'Adaptability' }, def: tank, move: 'Liquidation' });
add('fusion defender type chart (Dragon vs Fairy)', { att: chomp, def: { species: 'Snorlax', ability: 'Immunity', fusionTypes: ['Fairy', 'Steel'] }, move: 'Dragon Claw' });
add('fusion defender weakness (Ground vs Fire/Steel)', { att: chomp, def: { species: 'Snorlax', ability: 'Immunity', fusionTypes: ['Fire', 'Steel'] }, move: 'Earthquake' });
add('fusion + Protean-free Pixilate', { att: { species: 'Garchomp', ability: 'Pixilate', fusionTypes: ['Fairy', 'Flying'] }, def: tank, move: 'Return' });

for (const { label, s } of S) {
	const r = sim(s), c = calc(s);
	ok(!r.err && c && r.min === c.min && r.max === c.max, `${label}: battle ${r.err ? 'error ' + r.err : r.min + '–' + r.max} · calc ${c ? c.min + '–' + c.max : 'none'}`);
}
const mons = JSON.parse(fs.readFileSync(P + 'data/pokemon.json', 'utf8'));
const Dex = E.Dex; const K = ['hp','atk','def','spa','spd','spe'];
let st = 0, ty = 0, ab = 0, missing = 0, n = 0;
const seen = new Set();
for (const m of mons) for (const x of [m, ...(m.e || []), ...(m.v || [])]) {
	if (seen.has(x.n)) continue; seen.add(x.n); n++;
	const s = Dex.species.get(x.n);
	if (!s.exists) { missing++; console.log('  not in sim', x.n); continue; }
	const bs = K.map(k => s.baseStats[k]);
	if (x.st && bs.join() !== x.st.join()) { st++; console.log('  stats', x.n, x.st.join(), 'sim', bs.join()); }
	if (x.t && s.types.join() !== x.t.join()) { ty++; console.log('  types', x.n, x.t.join(), 'sim', s.types.join()); }
	if (x.a) { const sa = Object.values(s.abilities); for (const a of x.a) if (!sa.includes(a)) { ab++; console.log('  ability', x.n, a, 'sim', sa.join('/')); } }
}
ok(!missing && !st && !ty && !ab, `Pokémon data matches the simulator: stats, types, abilities (${n} Pokémon; ${missing} missing, ${st} stats, ${ty} types, ${ab} abilities differ)`);
// builder stat formula vs the sim's stats
const NAT = { Serious: [], Adamant: ['atk','spa'], Modest: ['spa','atk'], Jolly: ['spe','spa'], Bold: ['def','atk'], Brave: ['atk','spe'] };
const calcStats = (base, set) => K.map((s, i) => { const core = Math.floor((2 * base[i] + set.ivs[s] + Math.floor(set.evs[s] / 4)) * set.level / 100); if (s === 'hp') return set.n === 'Shedinja' ? 1 : core + set.level + 10; const nat = NAT[set.nature]; const mod = nat[0] === s ? 1.1 : nat[1] === s ? 0.9 : 1; return Math.floor((core + 5) * mod); });
let bad = 0, cnt = 0;
for (const name of ['Garchomp','Shedinja','Blissey','Shuckle','Pikachu','Eternatus','Chansey','Charizard-Mega-X','Kyogre-Primal','Zygarde-Complete']) for (const nature of Object.keys(NAT)) for (const ev of [0, 4, 100, 252]) for (const iv of [0, 31]) for (const level of [50, 100, 1]) {
	const set = { n: name, nature, level, evs: Object.fromEntries(K.map(k => [k, ev])), ivs: Object.fromEntries(K.map(k => [k, iv])) };
	const s = Dex.species.get(name);
	const mine = calcStats(K.map(k => s.baseStats[k]), set);
	const b = new E.DraftBattle({ p1: { name: 'A', team: [{ species: name, ability: 'No Ability', moves: ['splash'], nature, evs: set.evs, ivs: set.ivs, level }] }, p2: { name: 'B', team: [{ species: 'Magikarp', moves: ['splash'], level: 50 }] } });
	const p = b.battle.p1.pokemon[0];
	const sim = [p.maxhp, ...['atk','def','spa','spd','spe'].map(k => p.storedStats[k])];
	cnt++; if (sim.join() !== mine.join()) { bad++; if (bad < 8) console.log('  ','stat calc', name, nature, ev, iv, level, mine.join(), 'sim', sim.join()); }
}
ok(!bad, `team builder's stat numbers match the simulator (${cnt} combos of Pokémon, nature, EVs, IVs, level)`);

console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
