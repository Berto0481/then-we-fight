// Recommended builds: the "✨ Recommend" buttons in the team builder.
// Looks at each Pokémon's stats, types, drafted ability and learnable moves, plus the rest of the team, and fills in
// moves, item, nature, EVs, IVs and Tera Type. Where Smogon has a competitive set that still works with the drafted
// (random) ability, it starts from that; otherwise it builds the set from rules. Every choice gets a short reason.
'use strict';

let REC = null; // { meta, sets, nfe:Set }
async function loadRecommendData() {
	if (REC) return REC;
	const d = await fetch('data/recommend.json?v=__BUILD__').then(r => r.json());
	REC = { meta: d.meta, sets: d.sets, nfe: new Set(d.nfe) };
	// the damage calculator, for ✨ search (it scores sets in 1v1 fights); without it the rules alone still work
	if (typeof loadCalc === 'function') try { await loadCalc(); } catch (e) { /* offline: rules only */ }
	// the proven-sets library (tools/lib-*.js: battle-tested sets per Pokémon + ability), if there is one
	try { const r = await fetch('data/library.json?v=__BUILD__'); REC_LIB = r.ok ? await r.json() : null; } catch (e) { REC_LIB = null; }
	return REC;
}
var REC_LIB = typeof REC_LIB !== 'undefined' ? REC_LIB : null, REC_LIB_RULES = false;

// ---------- type chart ----------
const R_TYPES = ['Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison', 'Ground', 'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy'];
const R_CHART = (() => { // attacking type -> { defending type: multiplier } (only the non-1 ones)
	const c = {}, set = (a, m, list) => { c[a] = c[a] || {}; for (const d of list.split(' ')) c[a][d] = m; };
	set('Normal', .5, 'Rock Steel'); set('Normal', 0, 'Ghost');
	set('Fire', 2, 'Grass Ice Bug Steel'); set('Fire', .5, 'Fire Water Rock Dragon');
	set('Water', 2, 'Fire Ground Rock'); set('Water', .5, 'Water Grass Dragon');
	set('Electric', 2, 'Water Flying'); set('Electric', .5, 'Electric Grass Dragon'); set('Electric', 0, 'Ground');
	set('Grass', 2, 'Water Ground Rock'); set('Grass', .5, 'Fire Grass Poison Flying Bug Dragon Steel');
	set('Ice', 2, 'Grass Ground Flying Dragon'); set('Ice', .5, 'Fire Water Ice Steel');
	set('Fighting', 2, 'Normal Ice Rock Dark Steel'); set('Fighting', .5, 'Poison Flying Psychic Bug Fairy'); set('Fighting', 0, 'Ghost');
	set('Poison', 2, 'Grass Fairy'); set('Poison', .5, 'Poison Ground Rock Ghost'); set('Poison', 0, 'Steel');
	set('Ground', 2, 'Fire Electric Poison Rock Steel'); set('Ground', .5, 'Grass Bug'); set('Ground', 0, 'Flying');
	set('Flying', 2, 'Grass Fighting Bug'); set('Flying', .5, 'Electric Rock Steel');
	set('Psychic', 2, 'Fighting Poison'); set('Psychic', .5, 'Psychic Steel'); set('Psychic', 0, 'Dark');
	set('Bug', 2, 'Grass Psychic Dark'); set('Bug', .5, 'Fire Fighting Poison Flying Ghost Steel Fairy');
	set('Rock', 2, 'Fire Ice Flying Bug'); set('Rock', .5, 'Fighting Ground Steel');
	set('Ghost', 2, 'Psychic Ghost'); set('Ghost', .5, 'Dark'); set('Ghost', 0, 'Normal');
	set('Dragon', 2, 'Dragon'); set('Dragon', .5, 'Steel'); set('Dragon', 0, 'Fairy');
	set('Dark', 2, 'Psychic Ghost'); set('Dark', .5, 'Fighting Dark Fairy');
	set('Steel', 2, 'Ice Rock Fairy'); set('Steel', .5, 'Fire Water Electric Steel');
	set('Fairy', 2, 'Fighting Dragon Dark'); set('Fairy', .5, 'Fire Poison Steel');
	return c;
})();
const effOf = (atk, defTypes) => defTypes.reduce((m, d) => m * ((R_CHART[atk] || {})[d] ?? 1), 1);

// ---------- abilities ----------
// Abilities a Smogon set may be built around: if the drafted ability is different, that set isn't used.
const AB_DEPENDENT = new Set(['Guts', 'Poison Heal', 'Magic Guard', 'Technician', 'Skill Link', 'Drought', 'Drizzle', 'Sand Stream',
	'Snow Warning', 'Chlorophyll', 'Swift Swim', 'Sand Rush', 'Slush Rush', 'Unburden', 'Prankster', 'Speed Boost', 'Huge Power',
	'Pure Power', 'Sheer Force', 'Contrary', 'Simple', 'Moody', 'Serene Grace', 'Protean', 'Libero', 'Iron Fist', 'Strong Jaw',
	'Tough Claws', 'Sharpness', 'Mega Launcher', 'Aerilate', 'Pixilate', 'Refrigerate', 'Galvanize', 'Normalize', 'Gale Wings',
	'Triage', 'No Guard', 'Harvest', 'Gluttony', 'Water Bubble', 'Steelworker', 'Transistor', "Dragon's Maw", 'Rocky Payload',
	'Electric Surge', 'Psychic Surge', 'Grassy Surge', 'Misty Surge', 'Orichalcum Pulse', 'Hadron Engine', 'Protosynthesis',
	'Quark Drive', 'Supreme Overlord', 'Toxic Boost', 'Flare Boost', 'Quick Feet', 'Marvel Scale', 'Adaptability', 'Reckless',
	'Punk Rock', 'Gorilla Tactics', 'Solar Power', 'Weak Armor', 'Stamina', 'Klutz', 'Truant', 'Slow Start', 'Defeatist',
	'Comatose', 'Purifying Salt', 'Good as Gold', 'Desolate Land', 'Primordial Sea', 'Delta Stream', 'Imposter', 'Wonder Guard',
	'Shadow Tag', 'Arena Trap', 'Magnet Pull', 'Sniper', 'Super Luck', 'Compound Eyes', 'Hustle', 'Sturdy', 'Multiscale',
	'Regenerator', 'Unaware', 'Magic Bounce', 'Disguise', 'Libero', 'Mold Breaker', 'Ripen', 'Cheek Pouch', 'Sword of Ruin',
	'Beads of Ruin', 'Sharpness', 'Liquid Voice', 'Stakeout', 'Analytic', 'Download', 'Beast Boost', 'Moxie', 'Intrepid Sword']);
const WEATHER_AB = { Drought: 'sun', 'Orichalcum Pulse': 'sun', 'Desolate Land': 'sun', Drizzle: 'rain', 'Primordial Sea': 'rain', 'Sand Stream': 'sand', 'Snow Warning': 'snow' };
const TERRAIN_AB = { 'Electric Surge': 'Electric', 'Hadron Engine': 'Electric', 'Grassy Surge': 'Grass', 'Psychic Surge': 'Psychic', 'Misty Surge': 'Fairy' };
const ATE = { Aerilate: 'Flying', Pixilate: 'Fairy', Refrigerate: 'Ice', Galvanize: 'Electric' };
// abilities that make every attack same-type, or turn some moves into another type
const ALL_STAB = new Set(['Protean', 'Libero']);
// speed abilities that need the team's weather / terrain
const WEATHER_SPEED = { 'Swift Swim': 'rain', Chlorophyll: 'sun', 'Sand Rush': 'sand', 'Slush Rush': 'snow' };
// attack-minded abilities: KOs (or hits) power it up, so it wants attacks over status moves
const SNOWBALL = new Set(['Moxie', 'Beast Boost', 'Chilling Neigh', 'Grim Neigh', 'As One (Glastrier)', 'As One (Spectrier)', 'Soul-Heart', 'Supreme Overlord']);
const FLINCH = new Set(['Air Slash', 'Iron Head', 'Rock Slide', 'Zen Headbutt', 'Headbutt', 'Bite', 'Waterfall', 'Dark Pulse', 'Icicle Crash', 'Extrasensory', 'Fake Out', 'Stomp', 'Astonish', 'Twister', 'Needle Arm', 'Upper Hand', 'Fiery Wrath']);
// how an ability changes the damage it takes from a type (immunities, halving, …)
const DEF_AB = {
	Levitate: { Ground: 0 }, 'Earth Eater': { Ground: 0 }, 'Flash Fire': { Fire: 0 }, 'Well-Baked Body': { Fire: 0 }, 'Water Absorb': { Water: 0 }, 'Storm Drain': { Water: 0 },
	'Dry Skin': { Water: 0, Fire: 1.25 }, 'Volt Absorb': { Electric: 0 }, 'Lightning Rod': { Electric: 0 }, 'Motor Drive': { Electric: 0 }, 'Sap Sipper': { Grass: 0 },
	'Thick Fat': { Fire: 0.5, Ice: 0.5 }, Heatproof: { Fire: 0.5 }, 'Water Bubble': { Fire: 0.5 }, 'Purifying Salt': { Ghost: 0.5 }, Fluffy: { Fire: 2 },
	'Wind Rider': {}, 'Good as Gold': {},
};
// damage multiplier from type `t` against types `types` with ability `ab` (Wonder Guard: only super effective hits land)
function takes(t, types, ab) {
	let e = effOf(t, types);
	const d = DEF_AB[ab];
	if (d && d[t] !== undefined) e = d[t] === 0 ? 0 : e * d[t];
	if (ab === 'Wonder Guard' && e < 2) e = 0;
	if (['Filter', 'Solid Rock', 'Prism Armor'].includes(ab) && e >= 2) e *= 0.75;
	return e;
}
const TYPE_BOOST_AB = { Steelworker: 'Steel', 'Steely Spirit': 'Steel', Transistor: 'Electric', "Dragon's Maw": 'Dragon', 'Rocky Payload': 'Rock', 'Water Bubble': 'Water' };

function statMul(ab) { // how the ability scales Attack / Sp. Atk for choosing physical vs special
	if (ab === 'Huge Power' || ab === 'Pure Power') return [2, 1];
	if (ab === 'Gorilla Tactics' || ab === 'Hustle' || ab === 'Guts' || ab === 'Toxic Boost') return [1.5, 1];
	if (ab === 'Flare Boost' || ab === 'Solar Power') return [1, 1.5];
	if (ab === 'Slow Start' || ab === 'Defeatist') return [0.6, 0.6];
	return [1, 1];
}

// ---------- the Pokémon we're building ----------
function profile(entry) {
	const st = entry.final.st, ab = entry.ability.n;
	const [am, sm] = statMul(ab);
	const atk = st[1] * am, spa = st[3] * sm;
	const bulk = Math.sqrt(st[0] * (st[2] + st[4]) / 2); // ~85 average, ~110+ bulky
	const off = Math.max(atk, spa);
	let role;
	if (off >= 95 && st[5] >= 75) role = 'sweeper';
	else if (off >= 95) role = 'bulkyattacker';
	else if (bulk >= 95) role = 'wall';
	else if (st[5] >= 90) role = 'support';
	else role = off >= 75 ? 'bulkyattacker' : 'wall';
	return { entry, st, ab, atk, spa, bulk, off, role, spe: st[5], types: entry.final.t.slice(0, 2), nfe: REC.nfe.has(entry.final.n) };
}

// once the team's weather/terrain is known: speed abilities that need it double its speed (and may make it a sweeper)
function retune(P, ctx) {
	if (WEATHER_SPEED[P.ab] && WEATHER_SPEED[P.ab] === ctx.weather || P.ab === 'Surge Surfer' && ctx.terrain === 'Electric') {
		P.spe = P.st[5] * 2; P.weatherSpeed = true;
		if (P.off >= 95) P.role = 'sweeper';
	}
	if (P.ab === 'Unburden' || P.ab === 'Speed Boost') P.boostsSpeed = true;
	return P;
}

// ---------- move value ----------
const mm = name => (REC.meta[name] || {});
const tagged = (m, ch) => (mm(m.n).t || '').includes(ch);
function moveType(m, P) {
	if (m.f && m.f.includes('N') && ATE[P.ab]) return ATE[P.ab];
	if (P.ab === 'Normalize') return 'Normal';
	if (P.ab === 'Liquid Voice' && tagged(m, 's')) return 'Water';
	return m.t;
}
function movePower(m, P) {
	const meta = mm(m.n);
	if (tagged(m, 'Z')) return 75; // Seismic Toss / Night Shade at level 50
	let bp = m.p || 0;
	if (tagged(m, 'B') || bp <= 1) {
		bp = ({ Eruption: 150, 'Water Spout': 150, 'Dragon Energy': 150, 'Low Kick': 70, 'Grass Knot': 70, 'Heavy Slam': 70, 'Heat Crash': 70,
			'Gyro Ball': P.spe < 50 ? 120 : 40, 'Electro Ball': P.spe > 100 ? 100 : 60, Facade: P.ab === 'Guts' ? 140 : 70, Acrobatics: 80,
			'Stored Power': 60, Reversal: 50, Flail: 50, 'Foul Play': 95, 'Body Press': 80,
			Return: 102, Frustration: 1 })[m.n] || bp || 0;
	}
	if (m.n === 'Facade' && ['Guts', 'Toxic Boost', 'Flare Boost', 'Quick Feet', 'Marvel Scale', 'Poison Heal'].includes(P.ab)) bp = 140; // always statused
	if (meta.mh) {
		const [lo, hi] = meta.mh;
		bp *= P.ab === 'Skill Link' ? hi : lo === hi ? lo : 3.1;
	}
	return bp;
}
// how good this attack is for this Pokémon (roughly: power × accuracy × STAB × stat × ability and team effects)
function attackValue(m, P, ctx) {
	if (m.c === 'Status' || tagged(m, 'I')) return 0;
	const t = moveType(m, P), meta = mm(m.n);
	let v = movePower(m, P);
	if (!v) return 0;
	let acc = m.a ? m.a / 100 : 1;
	if (P.ab === 'No Guard') acc = 1;
	if (P.ab === 'Compound Eyes') acc = Math.min(1, acc * 1.3);
	if (P.ab === 'Hustle' && m.c === 'Physical') acc *= 0.8;
	if (ctx.weather === 'rain' && ['Thunder', 'Hurricane'].includes(m.n)) acc = 1;
	if (ctx.weather === 'snow' && m.n === 'Blizzard') acc = 1;
	v *= acc;
	const teraT = P.types;
	if (teraT.includes(t) || ALL_STAB.has(P.ab)) v *= P.ab === 'Adaptability' ? 2 : 1.5;
	// the stat it hits with
	const stat = tagged(m, 'U') ? P.st[2] : tagged(m, 'Y') ? 100 : tagged(m, 'Z') ? 100 : m.c === 'Physical' ? P.atk : P.spa;
	v *= stat / 100;
	// ability boosts
	const f = m.f || '', ab = P.ab;
	if (ab === 'Technician' && (m.p || 0) <= 60 && m.p > 1) v *= 1.5;
	if (ab === 'Iron Fist' && f.includes('P')) v *= 1.2;
	if (ab === 'Strong Jaw' && f.includes('B')) v *= 1.5;
	if (ab === 'Mega Launcher' && f.includes('U')) v *= 1.5;
	if (ab === 'Sharpness' && f.includes('S')) v *= 1.5;
	if (ab === 'Reckless' && tagged(m, 'r')) v *= 1.2;
	if (ab === 'Tough Claws' && tagged(m, 'c')) v *= 1.3;
	if ((ab === 'Punk Rock' || ab === 'Liquid Voice') && tagged(m, 's')) v *= 1.3;
	if (ab === 'Sheer Force' && tagged(m, 'e')) v *= 1.3;
	if (ATE[ab] && f.includes('N')) v *= 1.2;
	if (TYPE_BOOST_AB[ab] === t) v *= 1.5;
	if (ab === 'Water Bubble' && t === 'Water') v *= 1.33; // (×2 total with the line above)
	if (['Blaze', 'Torrent', 'Overgrow', 'Swarm'].includes(ab) && t === { Blaze: 'Fire', Torrent: 'Water', Overgrow: 'Grass', Swarm: 'Bug' }[ab]) v *= 1.1;
	if (ab === 'Sniper' || ab === 'Super Luck') { if (tagged(m, 'k')) v *= 1.2; }
	if (ab === 'Serene Grace' && tagged(m, 'e')) v *= FLINCH.has(m.n) ? 1.35 : 1.2;
	if (ab === 'Sheer Force' && tagged(m, 'N') && tagged(m, 'e')) v *= 1.05;
	if ((ab === 'Rock Head' || ab === 'Magic Guard') && tagged(m, 'r')) v *= 1.08; // recoil without the cost
	if (ab === 'Scrappy' && ['Normal', 'Fighting'].includes(t)) v *= 1.05; // hits Ghosts too (see coverage)
	if (ab === 'Simple' && tagged(m, 'N')) v *= 0.85; // its drops are doubled too
	if (ab === 'Gale Wings' && t === 'Flying') v *= 1.15;
	if (ab === 'Triage' && tagged(m, 'D')) v *= 1.3;
	// drawbacks
	if (tagged(m, 'G')) v *= 0.5;
	if (tagged(m, 'J') && !(ctx.weather === 'sun' && ['Solar Beam', 'Solar Blade'].includes(m.n)) && !['Electro Shot', 'Meteor Beam'].includes(m.n)) v *= 0.5;
	if (tagged(m, 'O')) v *= 0.15;
	if (tagged(m, 'N')) v *= ab === 'Contrary' ? 1.25 : 0.88;
	if (tagged(m, 'r') && !['Rock Head', 'Magic Guard', 'Reckless'].includes(ab)) v *= 0.92;
	if (tagged(m, 'D')) v *= 1.08;
	if (m.n === 'Focus Punch' || m.n === 'Sky Attack' || m.n === 'Dream Eater' || m.n === 'Belch' || m.n === 'Last Resort' || m.n === 'Synchronoise' || m.n === 'Steel Roller' || m.n === 'Hyper Beam' && !tagged(m, 'G')) v *= 0.4;
	if (['Future Sight', 'Doom Desire'].includes(m.n)) v *= 0.6; // lands two turns later
	if (m.n === 'Fake Out' || m.n === 'First Impression') v *= ctx.doubles ? 0.8 : 0.45;
	if (m.n === 'Acrobatics') v *= 0.8; // needs no item
	// team weather / terrain
	if (ctx.weather === 'sun') { if (t === 'Fire') v *= 1.5; if (t === 'Water' && m.n !== 'Hydro Steam') v *= 0.5; }
	if (ctx.weather === 'rain') { if (t === 'Water') v *= 1.5; if (t === 'Fire') v *= 0.5; }
	if (ctx.terrain && ctx.terrain === t && ctx.terrain !== 'Fairy') v *= 1.3;
	if (ctx.terrain === 'Fairy' && t === 'Dragon') v *= 0.5;
	// Doubles: spread moves hit both foes
	if (ctx.doubles && mm(m.n).sp) v *= mm(m.n).sp === 2 ? 1.05 : 1.25;
	return v;
}

// ---------- choosing moves ----------
// Slot rules: normal Pokémon pick any 4 learnable moves; Fusion Draft slots 1-3 each come from one fused Pokémon.
function assignable(moves, slotLists) {
	if (!slotLists) return true;
	const n = moves.length, used = new Array(4).fill(false);
	const go = i => {
		if (i === n) return true;
		for (let k = 0; k < 4; k++) if (!used[k] && slotLists[k].has(moves[i].n)) { used[k] = true; if (go(i + 1)) return true; used[k] = false; }
		return false;
	};
	return go(0);
}
function toSlots(moves, slotLists) {
	if (!slotLists) return [...moves.map(m => m.n), '', '', '', ''].slice(0, 4);
	const out = ['', '', '', ''], used = new Array(4).fill(false);
	const go = i => {
		if (i === moves.length) return true;
		for (let k = 0; k < 4; k++) if (!used[k] && slotLists[k].has(moves[i].n)) { used[k] = true; out[k] = moves[i].n; if (go(i + 1)) return true; used[k] = false; out[k] = ''; }
		return false;
	};
	go(0);
	return out;
}
// how well a set of attacks covers the 18 types (and the opponent's visible Pokémon, which count extra)
function coverage(attacks, P, ctx) {
	let total = 0;
	const breaker = ['Mold Breaker', 'Teravolt', 'Turboblaze'].includes(P.ab);
	for (const [defTypes, w, defAb] of ctx.targets) {
		let best = 0;
		for (const a of attacks) {
			let e = breaker ? effOf(a.type, defTypes) : takes(a.type, defTypes, defAb);
			if (P.ab === 'Scrappy' && e === 0 && ['Normal', 'Fighting'].includes(a.type) && defTypes.includes('Ghost')) e = effOf(a.type, defTypes.filter(t => t !== 'Ghost'));
			if (P.ab === 'Tinted Lens' && e > 0 && e < 1) e *= 2;
			if (a.m.n === 'Freeze-Dry' && defTypes.includes('Water')) e *= 4;
			if (a.m.n === 'Thousand Arrows' && defTypes.includes('Flying')) e = Math.max(e, 1);
			best = Math.max(best, a.v * e);
		}
		total += best * w;
	}
	return total;
}

function chooseMoves(P, pool, slotLists, ctx, opts) {
	const attacks = [], picked = [];
	const can = m => picked.length < 4 && !picked.includes(m) && assignable([...picked, m], slotLists);
	const add = m => { if (can(m)) { picked.push(m); return true; } return false; };
	const byName = n => pool.find(m => m.n === n);
	const withTag = ch => pool.filter(m => tagged(m, ch));
	const status = pool.filter(m => m.c === 'Status');
	// one main attacking side; the other side's attacks only if that stat is nearly as good
	const physical = P.atk >= P.spa, special = !physical;
	const offOk = Math.min(P.atk, P.spa) >= 0.9 * Math.max(P.atk, P.spa);
	const cands = pool.filter(m => m.c !== 'Status').map(m => ({ m, type: moveType(m, P), v: attackValue(m, P, ctx) })).filter(a => a.v > 0);
	// keep to the better attacking side (mixed sets only for truly mixed attackers)
	const side = a => (a.m.c === 'Physical' && !tagged(a.m, 'U') && !tagged(a.m, 'Y') && !tagged(a.m, 'Z') ? 'p' : a.m.c === 'Special' && !tagged(a.m, 'Z') ? 's' : 'x');
	const ok = a => offOk || !(physical && side(a) === 's') && !(special && side(a) === 'p');
	const atkCands = cands.filter(ok);
	const why = [];

	// 1) non-attack moves the plan calls for
	const extras = [];
	if (ctx.doubles && P.ab !== 'Truant') { const p = byName('Protect') || byName('Detect') || byName('Spiky Shield') || byName('Baneful Bunker') || byName("King's Shield") || byName('Silk Trap') || byName('Burning Bulwark'); if (p) extras.push([p, 'Protect: standard in Doubles']); }
	if (P.ab === 'Speed Boost' && !ctx.doubles) { const p = byName('Protect'); if (p) extras.push([p, 'Protect: a free Speed Boost turn']); }
	if (opts.hazard) extras.push([opts.hazard, `${opts.hazard.n}: this team's hazard setter`]);
	if (opts.removal) extras.push([opts.removal, `${opts.removal.n}: clears hazards for the team`]);
	if (opts.trickRoom) extras.push([opts.trickRoom, 'Trick Room: this team is slow, so it flips the speed order']);
	if (ctx.doubles && ctx.fakeOut === P.entry) extras.push([byName('Fake Out'), 'Fake Out: free turn for your partner']);
	if (ctx.doubles && opts.tailwind) extras.push([opts.tailwind, 'Tailwind: doubles your side\'s speed']);
	if (opts.screens) for (const s of opts.screens) extras.push([s, `${s.n}: Prankster/Light Clay screen support`]);
	const setupFor = () => {
		const want = physical ? ['atk'] : ['spa'];
		const list = status.filter(m => mm(m.n).b && want.some(k => (mm(m.n).b[k] || 0) > 0) && !(P.ab === 'Contrary' && Object.values(mm(m.n).b).some(x => x > 0)));
		const score = m => { const b = mm(m.n).b; return want.reduce((a, k) => a + (b[k] || 0), 0) * 2 + (b.spe || 0) * 1.5 + ((b.def || 0) + (b.spd || 0)) * 0.6 - (m.n === 'Shell Smash' && P.bulk > 100 ? 2 : 0) - (m.n === 'Belly Drum' ? 3 : 0) - (['Tidy Up', 'Growth', 'Work Up', 'Howl', 'Hone Claws', 'Charge'].includes(m.n) ? 1 : 0); };
		return list.sort((a, b) => score(b) - score(a))[0];
	};
	const recovery = withTag('H').filter(m => !['Rest', 'Wish', 'Swallow', 'Heal Pulse', 'Floral Healing', 'Life Dew', 'Jungle Healing', 'Lunar Blessing', 'Pollen Puff'].includes(m.n))
		.sort((a, b) => (b.n === 'Recover' || b.n === 'Roost' || b.n === 'Slack Off' ? 1 : 0) - (a.n === 'Recover' || a.n === 'Roost' || a.n === 'Slack Off' ? 1 : 0))[0];
	const statusMove = () => {
		const prefs = P.role === 'wall' ? ['Toxic', 'Will-O-Wisp', 'Thunder Wave', 'Yawn', 'Glare', 'Spore'] : ['Spore', 'Will-O-Wisp', 'Thunder Wave', 'Glare', 'Toxic', 'Yawn', 'Sleep Powder'];
		for (const n of prefs) { const m = byName(n); if (m) return m; }
		return null;
	};
	const pivot = pool.filter(m => tagged(m, 'V') && !['Baton Pass', 'Shed Tail'].includes(m.n)).sort((a, b) => (b.c !== 'Status' ? attackValue(b, P, ctx) : 30) - (a.c !== 'Status' ? attackValue(a, P, ctx) : 30))[0];

	if (!opts.allAttacks) {
		const s0 = setupFor();
		const speedSetup = s0 && ((mm(s0.n).b.spe || 0) > 0 || s0.n === 'Shell Smash'); // Dragon Dance, Shell Smash…: makes slower Pokémon sweepers too
		if (P.role === 'sweeper' || (P.role === 'bulkyattacker' && (P.bulk >= 90 || speedSetup))) {
			const s = s0;
			if (s && P.ab !== 'Gorilla Tactics' && !(ctx.doubles && P.role !== 'sweeper')) extras.push([s, `${s.n}: boosts it, then it sweeps`]);
		}
		if (P.role === 'wall') {
			if (recovery) extras.push([recovery, `${recovery.n}: keeps it healthy`]);
			const sm = statusMove(); if (sm) extras.push([sm, `${sm.n}: wears down or slows attackers`]);
			if (P.ab === 'Regenerator' && pivot) extras.push([pivot, `${pivot.n}: switch out and heal with Regenerator`]);
			if (P.ab === 'Prankster' || P.ab === 'Magic Bounce') { const t = byName('Taunt'); if (t) extras.push([t, 'Taunt: stops their setup']); }
		}
		if (P.role === 'support') {
			const sm = statusMove(); if (sm) extras.push([sm, `${sm.n}: cripples a threat`]);
			if (pivot) extras.push([pivot, `${pivot.n}: keeps momentum`]);
			if (recovery) extras.push([recovery, `${recovery.n}: sticks around longer`]);
		}
		if (P.role === 'bulkyattacker' && recovery && P.bulk >= 100) extras.push([recovery, `${recovery.n}: bulky and can heal`]);
		if (P.role === 'bulkyattacker' && pivot && pivot.c !== 'Status' && P.spe >= 60) extras.push([pivot, `${pivot.n}: hits and switches`]);
		// what its ability is good at
		if (P.ab === 'Prankster') {
			const sm = statusMove(); if (sm) extras.unshift([sm, `${sm.n}: goes first with Prankster`]);
			for (const n of ['Taunt', 'Encore', 'Thunder Wave', 'Will-O-Wisp', 'Parting Shot']) { const m = byName(n); if (m && m !== sm) { extras.push([m, `${m.n}: goes first with Prankster`]); break; } }
		}
		if (['Guts', 'Toxic Boost', 'Flare Boost', 'Quick Feet', 'Marvel Scale', 'Poison Heal'].includes(P.ab) && byName('Facade') && (P.atk >= P.spa || P.ab === 'Guts' || P.ab === 'Toxic Boost'))
			extras.unshift([byName('Facade'), `Facade: 140 power while it's ${P.ab === 'Toxic Boost' || P.ab === 'Poison Heal' ? 'poisoned' : 'burned'} for ${P.ab}`]);
		if (P.ab === 'Regenerator' && pivot && P.role !== 'wall') extras.unshift([pivot, `${pivot.n}: switch out and heal with Regenerator`]);
		if (P.ab === 'Intimidate' && pivot && P.role !== 'sweeper') extras.push([pivot, `${pivot.n}: switch out and come back for another Intimidate`]);
		if (['Multiscale', 'Shadow Shield'].includes(P.ab) && recovery) extras.unshift([recovery, `${recovery.n}: back to full HP keeps ${P.ab} working`]);
		if (['Simple', 'Unaware'].includes(P.ab) && P.role !== 'sweeper') { const su = setupFor(); if (su && P.ab === 'Simple') extras.unshift([su, `${su.n}: Simple doubles the boost`]); }
		if (P.ab === 'Magic Bounce' && P.role !== 'sweeper') { const t = byName('Taunt'); if (t && !extras.some(x => x[0] === t)) extras.push([t, 'Taunt: stops their setup']); }
	}
	// attackers keep at least two attacks; walls at least one
	const minAttacks = opts.allAttacks ? 4 : SNOWBALL.has(P.ab) ? 3 : P.ab === 'Prankster' ? 1 : P.role === 'wall' || P.role === 'support' ? 1 : 2;
	// a combo's moves come first (✨ search: the combo library)
	for (const [n, reason] of opts.force || []) {
		const m = typeof n === 'string' ? byName(n) : n;
		if (!m || picked.includes(m) || !add(m)) continue;
		if (reason) why.push(reason);
		if (m.c !== 'Status') { const a = cands.find(x => x.m === m) || { m, type: moveType(m, P), v: attackValue(m, P, ctx) }; attacks.push(a); }
	}
	for (const [m, reason] of extras) {
		if (!m || picked.includes(m)) continue;
		if (picked.length >= 4 - minAttacks) break;
		if (add(m)) why.push(reason);
	}
	// slot-bound sets (Fusion / Mega Stone Draft): fill the attack-only slots first, so they're never left empty
	if (slotLists && slotLists[0] && slotLists[1]) for (const k of [0, 1]) {
		if (picked.some(m => slotLists[k].has(m.n))) continue;
		const best = [...atkCands, ...cands].filter(a => slotLists[k].has(a.m.n) && (mm(a.m.n).p || 0) <= 0 && can(a.m)).sort((x, y) => y.v - x.v)[0]
			|| cands.filter(a => slotLists[k].has(a.m.n) && can(a.m)).sort((x, y) => y.v - x.v)[0];
		if (best) { attacks.push(best); add(best.m); }
	}
	// 2) attacks: its best same-type attack of each of its types first (if it's a decent one)…
	const top = Math.max(0, ...atkCands.map(a => a.v));
	for (const t of P.types) {
		const best = atkCands.filter(a => a.type === t && (mm(a.m.n).p || 0) <= 0 && can(a.m)).sort((a, b) => b.v - a.v)[0];
		if (best && best.v >= 0.55 * top && picked.length < 4) { attacks.push(best); add(best.m); }
	}
	// …then greedy best coverage, with a nudge for priority on slower attackers
	while (picked.length < 4) {
		const base = coverage(attacks, P, ctx);
		let best = null, gain = 0;
		for (const a of atkCands) {
			if (!can(a.m)) continue;
			let g = coverage([...attacks, a], P, ctx) - base;
			const pr = mm(a.m.n).p || 0;
			if (pr > 0 && a.m.n !== 'Fake Out' && P.spe < 100 && a.v >= 40 && !attacks.some(x => (mm(x.m.n).p || 0) > 0)) g += base * 0.12 + 20;
			if (g > gain) { gain = g; best = a; }
		}
		if (!best || gain <= 0.5) break;
		attacks.push(best); add(best.m);
	}
	// anything still empty: the best remaining status move, then whatever is learnable
	if (picked.length < 4) {
		const fill = [setupFor(), recovery, statusMove(), pivot, ...withTag('K'), byName('Protect'), ...status].filter(Boolean);
		for (const m of fill) { if (picked.length >= 4) break; add(m); }
	}
	if (attacks.length) {
		const stab = attacks.filter(a => P.types.includes(a.type)).map(a => a.m.n);
		const cov = attacks.filter(a => !P.types.includes(a.type)).map(a => a.m.n);
		why.unshift(`Attacks: ${stab.length ? `${stab.join(', ')} (same-type power)` : ''}${stab.length && cov.length ? '; ' : ''}${cov.length ? `${cov.join(', ')} for coverage` : ''}`);
	}
	return { moves: toSlots(picked, slotLists), picked, attacks, why };
}

// ---------- spread ----------
// Real level-50 numbers: just enough Speed to outspeed the opposing Pokémon that matter (the ones you can see, else
// common speed tiers), the rest into HP and the defense that matters more; the nature follows from that.
const L50 = (base, ev, iv = 31, nat = 1) => Math.floor((Math.floor((2 * base + iv + Math.floor(ev / 4)) * 50 / 100) + 5) * nat);
const HP50 = (base, ev, iv = 31) => Math.floor((2 * base + iv + Math.floor(ev / 4)) * 50 / 100) + 60;
const NAT_OF = { 'spe+spa': 'Jolly', 'spe+atk': 'Timid', 'atk+spa': 'Adamant', 'spa+atk': 'Modest', 'def+atk': 'Bold', 'def+spa': 'Impish', 'spd+atk': 'Calm', 'spd+spa': 'Careful', 'atk+spe': 'Brave', 'spa+spe': 'Quiet', 'def+spe': 'Relaxed', 'spd+spe': 'Sassy' }; // '+stat+-stat'
// the speeds to beat: visible foes at full Speed (with a Speed nature if they're fast), else common tiers
function speedTargets(ctx) {
	const foes = (ctx.oppMons || []).filter(f => f.st);
	// fast foes usually run a Speed nature too; slower ones max Speed at most
	if (foes.length) return foes.map(f => ({ v: L50(f.st[5], 252, 31, f.st[5] >= 70 ? 1.1 : 1), who: f.n })).sort((a, b) => a.v - b.v);
	return [70, 80, 90, 100, 110, 120].map(b => ({ v: L50(b, 252), who: `base ${b}` }));
}
// physical or special: which hits it can expect more of (the visible foes' better attacking stat), else its weaker side
function bulkSide(P, ctx) {
	const foes = (ctx.oppMons || []).filter(f => f.st);
	if (foes.length) {
		const phys = foes.filter(f => f.st[1] > f.st[3]).length, spec = foes.length - phys;
		if (phys !== spec) return phys > spec ? 'def' : 'spd';
	}
	return P.st[2] <= P.st[4] ? 'def' : 'spd';
}
function spreadFor(P, picked, ctx, item) {
	const phys = picked.filter(m => m.c === 'Physical' && !tagged(m, 'U') && !tagged(m, 'Y') && !tagged(m, 'Z')).length;
	const spec = picked.filter(m => m.c === 'Special' && !tagged(m, 'Z')).length;
	const bodyPress = picked.some(m => tagged(m, 'U'));
	const cat = phys > spec ? 'atk' : spec > phys ? 'spa' : P.atk >= P.spa ? 'atk' : 'spa';
	const minus = cat === 'atk' ? 'spa' : 'atk';
	const evs = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }, ivs = { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 };
	const attacker = phys + spec >= 2 && !bodyPress;
	const trick = ctx.trickRoom && P.st[5] <= 60, gyro = picked.some(m => m.n === 'Gyro Ball');
	const speedSetup = picked.some(m => m.c === 'Status' && ((mm(m.n).b || {}).spe || 0) > 0) || picked.some(m => m.n === 'Shell Smash');
	const mul = (item === 'Choice Scarf' ? 1.5 : 1) * (P.weatherSpeed ? 2 : 1);
	const parts = [];
	let nature, plus = null, label;
	const bulkTo = (left, side) => { // the rest: HP first (it counts for both sides), then the chosen defense
		const hp = Math.min(252, left); evs.hp += hp; left -= hp;
		const d = Math.min(252, left); evs[side] += d; left -= d;
		const o = side === 'def' ? 'spd' : 'def'; evs[o] += Math.min(252, left);
	};
	if (trick || gyro) {
		// slow on purpose: no Speed at all
		ivs.spe = 0;
		if (attacker) { evs[cat] = 252; bulkTo(256, bulkSide(P, ctx)); plus = cat; nature = cat === 'atk' ? 'Brave' : 'Quiet'; }
		else { const d = bodyPress ? 'def' : bulkSide(P, ctx); bulkTo(508, d); plus = d; nature = d === 'def' ? 'Relaxed' : 'Sassy'; }
		label = `${attacker ? 'Trick Room attacker' : 'Slow wall'}: no Speed (0 IVs, ${nature}), ${attacker ? `${cat === 'atk' ? 'Atk' : 'SpA'} 252, ` : ''}the rest into bulk`;
	} else {
		// how much Speed is worth it: outspeed the most foes it can reach with at most 252 EVs and a Speed nature
		const targets = speedTargets(ctx), fast = attacker && (P.role === 'sweeper' || speedSetup || P.role === 'support' || P.st[5] >= 80);
		let pick = null;
		if (fast || P.role === 'support') {
			for (const natUp of [false, true]) {
				for (let ev = 0; ev <= 252; ev += 4) {
					const sp = Math.floor(L50(P.st[5], ev, 31, natUp ? 1.1 : 1) * mul);
					const beats = targets.filter(t => sp > t.v);
					if (!pick || beats.length > pick.beats.length) pick = { ev, natUp, beats, sp };
				}
			}
			// cheapest way to beat that many: least EVs, neutral nature first
			if (pick && pick.beats.length) {
				const need = pick.beats.length;
				let cheap = null;
				for (const natUp of [false, true]) for (let ev = 0; ev <= 252; ev += 4) {
					const sp = Math.floor(L50(P.st[5], ev, 31, natUp ? 1.1 : 1) * mul);
					if (targets.filter(t => sp > t.v).length >= need) { if (!cheap || ev + (natUp ? 60 : 0) < cheap.ev + (cheap.natUp ? 60 : 0)) cheap = { ev, natUp, sp }; break; }
				}
				pick = { ...pick, ...cheap };
			}
		}
		const useful = pick && pick.beats.length && (pick.ev > 0 || pick.natUp || fast);
		if (useful) {
			evs.spe = pick.ev;
			const top = pick.beats[pick.beats.length - 1];
			parts.push(`Spe ${pick.ev}${pick.natUp ? '+' : ''}: outspeeds ${pick.beats.length >= targets.length ? 'everything you can see' : `up to ${top.who}`}${item === 'Choice Scarf' ? ' with Scarf' : ''}${P.weatherSpeed ? ` in ${ctx.weather}` : ''}`);
		}
		if (attacker) {
			evs[cat] = 252;
			plus = useful && pick.natUp ? 'spe' : cat;
			bulkTo(508 - 252 - evs.spe, bulkSide(P, ctx));
			nature = NAT_OF[`${plus}+${minus}`];
			label = `${P.role === 'sweeper' || useful ? 'Fast attacker' : 'Bulky attacker'}: ${cat === 'atk' ? 'Atk' : 'SpA'} 252${parts.length ? ', ' + parts.join(', ') : ''}, the rest HP/${bulkSide(P, ctx) === 'def' ? 'Def' : 'SpD'}; ${nature}`;
		} else {
			const d = bodyPress ? 'def' : bulkSide(P, ctx);
			bulkTo(508 - evs.spe, d);
			plus = useful && pick.natUp ? 'spe' : d;
			const lose = phys > spec ? 'spa' : 'atk';
			nature = NAT_OF[`${plus}+${plus === lose ? (lose === 'atk' ? 'spa' : 'atk') : lose}`];
			label = `${P.role === 'support' ? 'Support' : 'Wall'}: HP/${d === 'def' ? 'Def' : 'SpD'}${parts.length ? ', ' + parts.join(', ') : ''}; ${nature}${bodyPress ? ' (Body Press uses Defense)' : ''}`;
		}
	}
	// no physical attacks: 0 Attack IVs (weaker Foul Play and confusion hits against it)
	if (!phys && !picked.some(m => m.n === 'Foul Play')) ivs.atk = 0;
	// EVs come in steps of 4, at most 252 each and 508 in all
	for (const k of B_STATS) evs[k] = Math.min(252, Math.floor(evs[k] / 4) * 4);
	return { evs, ivs, nature, label, cat };
}

// ---------- items ----------
const TYPE_ITEM = { Normal: 'Silk Scarf', Fire: 'Charcoal', Water: 'Mystic Water', Electric: 'Magnet', Grass: 'Miracle Seed', Ice: 'Never-Melt Ice',
	Fighting: 'Black Belt', Poison: 'Poison Barb', Ground: 'Soft Sand', Flying: 'Sharp Beak', Psychic: 'Twisted Spoon', Bug: 'Silver Powder',
	Rock: 'Hard Stone', Ghost: 'Spell Tag', Dragon: 'Dragon Fang', Dark: 'Black Glasses', Steel: 'Metal Coat', Fairy: 'Fairy Feather' };
const WEATHER_ROCK = { sun: 'Heat Rock', rain: 'Damp Rock', sand: 'Smooth Rock', snow: 'Icy Rock' };
// candidate items with a score and a reason, best first
function itemCandidates(P, plan, ctx) {
	const c = [], add = (n, s, why) => c.push({ n, s, why });
	const ab = P.ab, picked = plan.picked, hasStatus = picked.some(m => m.c === 'Status');
	const atkCount = picked.filter(m => m.c !== 'Status').length;
	const setup = picked.some(m => m.c === 'Status' && mm(m.n).b);
	if (['Guts', 'Flare Boost', 'Quick Feet', 'Marvel Scale'].includes(ab)) add('Flame Orb', 100, `Flame Orb: burns itself to power up ${ab}`);
	if (['Toxic Boost', 'Poison Heal'].includes(ab)) add('Toxic Orb', 100, `Toxic Orb: poisons itself for ${ab}`);
	if (ab === 'Magic Guard') add('Life Orb', 95, 'Life Orb: Magic Guard means no recoil');
	if (ab === 'Protosynthesis' || ab === 'Quark Drive') add('Booster Energy', 85, `Booster Energy: turns on ${ab} right away`);
	if (ab === 'Harvest' || ab === 'Gluttony' || ab === 'Cheek Pouch' || ab === 'Ripen') add('Sitrus Berry', 80, `Sitrus Berry: works with ${ab}`);
	if (ab === 'Unburden') add(setup ? 'White Herb' : 'Sitrus Berry', 75, 'Consumable item: using it doubles speed with Unburden');
	if (/^Pikachu/.test(P.name || (P.entry && P.entry.final && P.entry.final.n) || '')) add('Light Ball', 99, 'Light Ball: doubles Pikachu\'s Attack and Sp. Atk');
	else if (P.nfe) add('Eviolite', 96, 'Eviolite: not fully evolved, so its defenses get 50%');
	if (picked.some(m => m.n === 'Shell Smash')) add('White Herb', 78, 'White Herb: undoes Shell Smash\'s defense drops');
	if (picked.some(m => m.c !== 'Status' && mm(m.n).mh && mm(m.n).mh[0] !== mm(m.n).mh[1]) && ab !== 'Skill Link') add('Loaded Dice', 76, 'Loaded Dice: multi-hit moves hit 4-5 times');
	if (picked.some(m => tagged(m, 'L'))) add('Light Clay', 72, 'Light Clay: screens last 8 turns');
	if (WEATHER_AB[ab]) add(WEATHER_ROCK[WEATHER_AB[ab]], 55, `${WEATHER_ROCK[WEATHER_AB[ab]]}: its weather lasts 8 turns`);
	if (TERRAIN_AB[ab]) add('Terrain Extender', 52, 'Terrain Extender: its terrain lasts 8 turns');
	if (!hasStatus && atkCount === 4) {
		const scarfOk = P.spe >= 60 && P.spe <= 105 && !ctx.trickRoom;
		if (scarfOk) add('Choice Scarf', P.role === 'sweeper' ? 70 : 58, 'Choice Scarf: four attacks and outspeeds more');
		const band = plan.spread.cat === 'atk' ? 'Choice Band' : 'Choice Specs';
		add(band, P.role === 'bulkyattacker' || P.spe > 105 ? 66 : 56, `${band}: four attacks, maximum power`);
		if (P.bulk >= 85) add('Assault Vest', P.role === 'bulkyattacker' ? 62 : 50, 'Assault Vest: bulky attacker, no status moves');
		add('Expert Belt', 42, 'Expert Belt: boosts its super effective hits');
	}
	if (setup && P.role !== 'wall') {
		add('Life Orb', 60, 'Life Orb: more power after setting up');
		if (P.bulk >= 95) add('Weakness Policy', 50, 'Weakness Policy: bulky enough to take a hit and get +2');
		if (P.bulk < 80 && !ctx.doubles) add('Focus Sash', 45, 'Focus Sash: survives one hit to set up');
	}
	if (P.role === 'wall' || P.role === 'support' || P.bulk >= 100) {
		add(P.types.includes('Poison') ? 'Black Sludge' : 'Leftovers', 60, P.types.includes('Poison') ? 'Black Sludge: recovers HP each turn (Poison type)' : 'Leftovers: recovers HP each turn');
		if (P.st[2] >= P.st[4] && P.role === 'wall') add('Rocky Helmet', 50, 'Rocky Helmet: punishes contact moves');
	}
	if (takes('Rock', P.types, P.ab) >= 2 && !ctx.doubles) add('Heavy-Duty Boots', P.role === 'wall' || P.role === 'support' || picked.some(m => tagged(m, 'V')) ? 58 : 44, 'Heavy-Duty Boots: weak to Stealth Rock');
	if (picked.some(m => tagged(m, 'K')) && P.bulk < 85) add('Focus Sash', 50, 'Focus Sash: lead that gets hazards up');
	if (takes('Ground', P.types, P.ab) >= 2) add('Air Balloon', 30, 'Air Balloon: dodges Ground moves until popped');
	if (ctx.doubles) { add('Sitrus Berry', 46, 'Sitrus Berry: a quick heal in Doubles'); add('Clear Amulet', 34, 'Clear Amulet: blocks Intimidate and stat drops'); add('Covert Cloak', 33, 'Covert Cloak: blocks Fake Out flinches and side effects'); }
	const main = plan.attacks.slice().sort((a, b) => b.v - a.v)[0];
	if (main) add(TYPE_ITEM[main.type], 36, `${TYPE_ITEM[main.type]}: boosts ${main.m.n}`);
	add(P.types.includes('Poison') ? 'Black Sludge' : 'Leftovers', 30, 'Leftovers: steady healing');
	add('Sitrus Berry', 25, 'Sitrus Berry: heals once at half HP');
	add('Life Orb', 24, 'Life Orb: more damage');
	add('Expert Belt', 20, 'Expert Belt: boosts super effective hits');
	for (const t of R_TYPES) add(TYPE_ITEM[t], 5, `${TYPE_ITEM[t]}`);
	const seen = new Set();
	return c.filter(x => BD.itemByName.has(x.n.toLowerCase()) && !seen.has(x.n) && seen.add(x.n)).sort((a, b) => b.s - a.s);
}

// ---------- Tera ----------
// Team-level: sweepers and Tera Blast users take an attacking Tera; everyone else picks the type that best fixes its own
// weaknesses, covers what the whole team is weak to and resists the visible foes' attacks, with different types
// across the team.
const weakPts = (types, ab) => R_TYPES.reduce((a, t) => { const e = takes(t, types, ab); return a + (e >= 4 ? 3 : e >= 2 ? 1 : e === 0 ? -0.7 : e <= 0.25 ? -0.6 : e <= 0.5 ? -0.4 : 0); }, 0);
function teraOffense(P, plan) {
	const tb = plan.picked.find(m => m.n === 'Tera Blast');
	const main = plan.attacks.slice().sort((a, b) => b.v - a.v)[0];
	const setup = plan.picked.some(m => m.c === 'Status' && mm(m.n).b);
	const fragile = R_TYPES.some(t => takes(t, P.types, P.ab) >= 4);
	if (tb) { // Tera Blast: the Tera type is the move's type; the best type for coverage it doesn't have yet
		return null; // decided in teraTeam (needs the team's coverage)
	}
	if (main && (P.role === 'sweeper' || setup || P.off >= 115) && !fragile && main.v >= 60) return main;
	return null;
}
function teraTeam(plans, which, ctx, keepTera) {
	const res = {};
	const taken = new Map(); // type -> how many already chose it
	for (const t of keepTera) taken.set(t, (taken.get(t) || 0) + 1);
	// what the team is weak to (each Pokémon's real weaknesses, abilities included)
	const teamWeak = {};
	for (const i of which) for (const t of R_TYPES) if (takes(t, plans[i].P.types, plans[i].P.ab) >= 2) teamWeak[t] = (teamWeak[t] || 0) + 1;
	const foeTypes = [...new Set((ctx.oppMons || []).flatMap(f => f.t || []))];
	const order = which.slice().sort((a, b) => (teraOffense(plans[b].P, plans[b]) ? 1 : 0) - (teraOffense(plans[a].P, plans[a]) ? 1 : 0));
	for (const i of order) {
		const plan = plans[i], P = plan.P;
		if (plan.smogon && plan.smogon.t && plan.smogon.t.length) {
			// Smogon's Tera, unless a teammate already has it (then its other listed options, then the team's own choice)
			const opts = plan.smogon.t.filter(x => TERA_TYPES.includes(x));
			const t = opts.find(x => !taken.get(x));
			if (t || opts.length === 1 && !plan.smogon.t.some(x => x === 'Steel' || x === 'Fairy')) {
				const tt = t || opts[0];
				res[i] = { tera: tt, why: `Tera ${tt}: from the Smogon set` }; taken.set(tt, (taken.get(tt) || 0) + 1); continue;
			}
		}
		const tb = plan.picked.find(m => m.n === 'Tera Blast');
		if (tb) {
			const have = new Set(plan.attacks.map(a => a.type));
			let best = null;
			for (const t of R_TYPES) {
				if (have.has(t)) continue;
				const asAtk = { m: { ...tb, t }, type: t, v: attackValue({ ...tb, t }, P, ctx) * 1.5 };
				const gain = coverage([...plan.attacks.filter(a => a.m !== tb), asAtk], P, ctx);
				if (!best || gain > best.g) best = { t, g: gain };
			}
			if (best) { res[i] = { tera: best.t, why: `Tera ${best.t}: Tera Blast becomes a ${best.t} attack with same-type power` }; taken.set(best.t, (taken.get(best.t) || 0) + 1); continue; }
		}
		const off = teraOffense(P, plan);
		if (off) {
			const t = off.type;
			res[i] = { tera: t, why: P.types.includes(t) ? `Tera ${t}: ${off.m.n} gets double same-type power` : `Tera ${t}: ${off.m.n} gets same-type power` };
			taken.set(t, (taken.get(t) || 0) + 1); continue;
		}
		// defensive: its own weaknesses, the team's, the visible foes' attacking types; a bonus if it also powers up one of its attacks
		const now = weakPts(P.types, P.ab);
		let best = null;
		for (const t of R_TYPES) {
			const after = weakPts([t], P.ab);
			let sc = now - after;
			for (const [w, n] of Object.entries(teamWeak)) if (n >= 2 && takes(w, [t], P.ab) < 1) sc += 0.35 * (n - 1);
			for (const f of foeTypes) { const e = takes(f, [t], P.ab); sc += e < 1 ? 0.3 : e > 1 ? -0.4 : 0; }
			if (plan.attacks.some(a => a.type === t)) sc += P.types.includes(t) ? 0.8 : 0.5;
			sc -= 2.2 * (taken.get(t) || 0) ** 1.3; // different types across the team
			if (!best || sc > best.sc) best = { t, sc };
		}
		const t = best.t;
		const fixed = R_TYPES.filter(x => takes(x, P.types, P.ab) >= 2 && takes(x, [t], P.ab) < 2);
		const teamFix = Object.entries(teamWeak).filter(([w, n]) => n >= 2 && takes(w, [t], P.ab) < 1).map(([w]) => w);
		const powered = plan.attacks.find(a => a.type === t);
		res[i] = { tera: t, why: `Tera ${t}: ${fixed.length ? `removes its ${fixed.slice(0, 3).join('/')} weakness${fixed.length > 1 ? 'es' : ''}` : 'a safer type when it needs one'}${teamFix.length ? `, and resists ${teamFix.slice(0, 3).join('/')} that the team is weak to` : ''}${powered ? `; ${powered.m.n} gets same-type power too` : ''}` };
		taken.set(t, (taken.get(t) || 0) + 1);
	}
	return res;
}

// ---------- Smogon sets ----------
function formatName(k) {
	const nd = k.startsWith('nationaldex'), rest = nd ? k.slice(11) : k;
	const names = { '': '', ou: 'OU', ubers: 'Ubers', uu: 'UU', ru: 'RU', nu: 'NU', pu: 'PU', zu: 'ZU', lc: 'LC', nfe: 'NFE', doublesou: 'Doubles OU', doubles: 'Doubles', monotype: 'Monotype', anythinggoes: 'Anything Goes', '1v1': '1v1', ubersuu: 'Ubers UU', cap: 'CAP' };
	const t = names[rest] ?? (/^vgc/.test(rest) ? 'VGC' : /^battlestadium/.test(rest) ? 'Battle Stadium' : rest.toUpperCase());
	return (nd ? 'National Dex ' + t : t).trim();
}
function smogonFor(P, ctx, learn) {
	const n = P.entry.final.n;
	const keys = [n, n.replace(/-(Mega(-[XYZ])?|Gmax|Totem|Cosplay|Rock-Star|Belle|Pop-Star|PhD|Libre|Original|Hoenn|Sinnoh|Unova|Kalos|Alola|Partner|World|Starter)$/, '')];
	let list = [];
	for (const k of keys) if (REC.sets[k]) { list = REC.sets[k]; break; }
	if (!list.length || P.entry.fusion || P.entry.mega) return null;
	// Mega Stones: sets built around Mega Evolving only fit Megas (and a Mega needs no stone: it already is one)
	const stone = n => /Mega Evolve|Primal Reversion/.test((BD.itemByName.get(String(n).toLowerCase()) || {}).d || '') || /ium Z$/.test(n);
	const isMega = /-(Mega|Primal)/.test(n);
	// a Mega uses only sets for its own Mega form (Charizardite Y for Charizard-Mega-Y), since its stats are different
	const form = (n.match(/-Mega-([XYZ])$/) || [])[1];
	const rightStone = x => stone(x) && !/ium Z$/.test(x) && (form ? new RegExp(` ${form}$`).test(x) : !/ [XYZ]$/.test(x)) && (!/Primal/.test(n) || /Orb$/.test(x)) && (/Primal/.test(n) || !/Orb$/.test(x));
	list = list.filter(s => isMega ? (s.i || []).some(rightStone) : !(s.i && s.i.length && s.i.every(stone))).map(s => ({ ...s, i: s.i && s.i.filter(x => !stone(x)), mega: isMega }));
	if (AB_DEPENDENT.has(P.ab)) list = list.filter(s => s.a && s.a.includes(P.ab)); // our ability changes everything: only sets built for it
	list = list.filter(s => !s.a || s.a.includes(P.ab) || !s.a.some(a => AB_DEPENDENT.has(a)));
	const fmt = ctx.doubles ? 'D' : 'S';
	const scored = list.map(s => ({ s, score: (s.f === fmt ? 10 : 0) + (isMega && s.mega ? 6 : 0) + (s.a && s.a.includes(P.ab) ? 3 : 0) + (s.g === 9 ? 2 : 0)
		- s.m.filter(o => !o.some(x => learn.has(x))).length * 4 - s.m.filter(o => o.some(x => ['Stealth Rock', 'Spikes'].includes(x)) && ctx.hazardTaken).length * 2 }));
	scored.sort((a, b) => b.score - a.score);
	return scored.length && scored[0].score > -4 ? scored[0].s : null;
}

// ---------- team roles: priority and switching ----------
// moves that go first: priority attacks (not Fake Out in Singles), Gale Wings Flying moves, Prankster status, Triage healing
const isPriority = (m, P, doubles) => (mm(m.n).p || 0) > 0 && m.c !== 'Status' && (doubles || m.n !== 'Fake Out') && !['Protect', 'Detect', 'Endure'].includes(m.n)
	|| P.ab === 'Gale Wings' && m.t === 'Flying' && m.c !== 'Status' || P.ab === 'Prankster' && m.c === 'Status' && (mm(m.n).st || ['Taunt', 'Encore'].includes(m.n))
	|| P.ab === 'Triage' && tagged(m, 'D');
const isPivot = m => tagged(m, 'V') && !['Baton Pass', 'Shed Tail'].includes(m.n);
// swap the least useful attack (keeping its best same-type attack) for `m`; returns true if it fit the move slots
function swapIn(plan, m, ctx, slotLists, reason) {
	const P = plan.P;
	if (plan.picked.includes(m)) return false;
	const atk = plan.picked.filter(x => x.c !== 'Status');
	const stabBest = atk.filter(x => P.types.includes(moveType(x, P))).sort((a, b) => attackValue(b, P, ctx) - attackValue(a, P, ctx))[0];
	const asAtk = x => ({ m: x, type: moveType(x, P), v: attackValue(x, P, ctx) });
	const base = coverage(atk.map(asAtk), P, ctx);
	let out = null;
	for (const x of atk) {
		if (x === stabBest || isPriority(x, P, ctx.doubles) || isPivot(x)) continue;
		const rest = plan.picked.filter(y => y !== x).concat([m]);
		if (!assignable(rest, slotLists)) continue;
		const loss = base - coverage(rest.filter(y => y.c !== 'Status').map(asAtk), P, ctx);
		if (!out || loss < out.loss) out = { x, loss, rest };
	}
	if (!out && plan.picked.length < 4 && assignable([...plan.picked, m], slotLists)) out = { x: null, loss: 0, rest: [...plan.picked, m] };
	if (!out || out.loss > base * 0.25) return false; // it would cost too much coverage
	plan.picked = out.rest;
	plan.attacks = out.rest.filter(y => y.c !== 'Status').map(asAtk);
	plan.moves = toSlots(out.rest, slotLists);
	plan.why = [...(plan.why || []), `${reason}${out.x ? ` (instead of ${out.x.n})` : ''}`];
	return true;
}
// the team needs 1-2 Pokémon that go first (priority) and 1-2 that switch out with momentum (U-turn and friends)
function teamRoles(plans, which, pools, team, ctx, keepIdx) {
	const P = i => plans[i] ? plans[i].P : null;
	const has = (i, f) => (plans[i] ? plans[i].picked : (BUILD.sets[i].moves || []).map(n => BD.moveByName.get(String(n).toLowerCase())).filter(Boolean)).some(m => f(m, P(i) || profile(team[i])));
	const all = [...which, ...keepIdx];
	const want = (f, max) => all.filter(i => has(i, f)).length < max;
	// priority: slow or frail hard hitters first
	for (let k = 0; k < 2 && want((m, p) => isPriority(m, p, ctx.doubles), k === 0 ? 1 : 2); k++) {
		let best = null;
		for (const i of which) {
			const pl = plans[i]; if (!pl || pl.smogon || has(i, (m, p) => isPriority(m, p, ctx.doubles))) continue;
			const p = pl.P, topV = Math.max(1, ...pl.attacks.map(a => a.v));
			for (const m of pools[i]) {
				if (!isPriority(m, p, ctx.doubles)) continue;
				if (m.c === 'Physical' && p.atk < 0.85 * p.spa || m.c === 'Special' && p.spa < 0.85 * p.atk) continue; // its weaker attacking side
				const v = m.c === 'Status' ? 60 : attackValue(m, p, ctx);
				if (m.c !== 'Status' && v < 0.3 * topV) continue;
				const score = v / topV * 100 + (p.off >= 100 ? 30 : 0) + (p.spe < 80 ? 30 : 0) + (p.bulk < 85 ? 15 : 0) - (k ? 25 : 0);
				if (!best || score > best.score) best = { i, m, score };
			}
		}
		if (!best || !swapIn(plans[best.i], best.m, ctx, slotListsFor(team[best.i]), `${best.m.n}: the team's ${k ? 'second ' : ''}priority move, to finish off faster foes`)) break;
	}
	// switching moves: Regenerator, bulky and support Pokémon first
	for (let k = 0; k < 2 && want(m => isPivot(m), k === 0 ? 1 : 2); k++) {
		let best = null;
		for (const i of which) {
			const pl = plans[i]; if (!pl || pl.smogon || has(i, m => isPivot(m))) continue;
			const p = pl.P;
			for (const m of pools[i]) {
				if (!isPivot(m)) continue;
				const score = (m.c !== 'Status' ? attackValue(m, p, ctx) / 2 : 20) + (p.ab === 'Regenerator' ? 60 : 0) + (p.ab === 'Intimidate' ? 30 : 0) + (p.role === 'support' || p.role === 'wall' ? 25 : 0) + (p.spe >= 90 ? 15 : 0) - (p.role === 'sweeper' ? 30 : 0) - (k ? 20 : 0);
				if (!best || score > best.score) best = { i, m, score };
			}
		}
		if (!best || !swapIn(plans[best.i], best.m, ctx, slotListsFor(team[best.i]), `${best.m.n}: switches out and keeps the team's momentum`)) break;
	}
}

// ---------- team plan ----------
function teamContext(profiles, doubles) {
	const ctx = { doubles, weather: null, terrain: null, trickRoom: false, targets: [] };
	for (const P of profiles) { if (WEATHER_AB[P.ab] && !ctx.weather) ctx.weather = WEATHER_AB[P.ab]; if (TERRAIN_AB[P.ab] && !ctx.terrain) ctx.terrain = TERRAIN_AB[P.ab]; }
	const slow = profiles.filter(P => P.spe <= 55).length;
	ctx.trickRoom = slow >= Math.ceil(profiles.length / 2);
	for (const t of R_TYPES) ctx.targets.push([[t], 1]);
	// the opponent's Pokémon you can see count extra
	const opp = typeof S !== 'undefined' && S.players[1 - BUILD.seat];
	if (opp) for (const e of opp.team || []) if (e.final && e.final.t) ctx.targets.push([e.final.t.slice(0, 2), 3, e.ability && e.ability.n]);
	ctx.oppMons = opp ? (opp.team || []).filter(e => e.final && e.final.st).map(e => ({ n: e.final.n, st: e.final.st, t: e.final.t, ab: e.ability && e.ability.n })) : [];
	return ctx;
}
const learnSet = entry => {
	if (entry.fusion || entry.mega) return new Set((entry.fusion || entry.mega).donors.flatMap(d => (learnableMoves(d.s) || []).map(m => m.n)));
	const l = learnableMoves(entry.final.s);
	return new Set((l || BD.moves).map(m => m.n));
};
function slotListsFor(entry) {
	if (!entry.fusion && !entry.mega) return null;
	return [0, 1, 2, 3].map(k => new Set((slotMoves(entry, k) || BD.moves).map(m => m.n)));
}

// Build recommended sets for team indices `which` (default: everyone). Returns { sets: {i: set}, why: {i: [..]} }.
function recommendClassic(which) {
	const team = BUILD.team, all = team.map((_, i) => i);
	which = which || all;
	const doubles = S.settings.format === 'doubles';
	const profiles = team.map(profile);
	const ctx = teamContext(profiles, doubles);
	for (const P of profiles) retune(P, ctx);
	const out = { sets: {}, why: {} };
	const keepIdx = all.filter(i => !which.includes(i));
	// hazards & roles already covered by the Pokémon we're keeping as they are
	const kept = keepIdx.map(i => BUILD.sets[i]);
	const hasMove = n => kept.some(s => s.moves.includes(n));
	ctx.hazardTaken = hasMove('Stealth Rock');
	const pools = {}, learns = {};
	for (const i of which) {
		learns[i] = learnSet(team[i]);
		pools[i] = BD.moves.filter(m => learns[i].has(m.n) && !/^Hidden Power/.test(m.n)); // Hidden Power's type comes from IVs: leave it out
		if (!pools[i].some(m => m.c !== 'Status')) pools[i] = BD.moves.filter(m => learns[i].has(m.n)); // …unless it's all it has (Unown)
	}
	// pick one hazard setter, one hazard remover, one Trick Room setter, one Fake Out user (Doubles), one Tailwind user (Doubles)
	const roles = {};
	const pickOne = (names, scoreFn) => {
		let best = null;
		for (const i of which) for (const n of names) { const m = pools[i].find(x => x.n === n); if (m) { const s = scoreFn(profiles[i], n); if (!best || s > best.s) best = { i, m, s }; break; } }
		return best && best.s > -500 ? best : null;
	};
	const smog = {};
	for (const i of which) smog[i] = smogonFor(profiles[i], ctx, learns[i]);
	const smogHas = n => which.some(i => smog[i] && smog[i].m.some(o => o[0] === n));
	if (!ctx.hazardTaken && !smogHas('Stealth Rock') && !doubles) {
		const h = pickOne(['Stealth Rock', 'Spikes'], P => P.bulk + (P.role === 'wall' || P.role === 'support' ? 30 : 0) - (P.role === 'sweeper' ? 1000 : 0));
		if (h) roles[h.i] = { ...roles[h.i], hazard: h.m };
	}
	if (!doubles && !hasMove('Rapid Spin') && !hasMove('Defog') && !smogHas('Rapid Spin') && !smogHas('Defog')) {
		const r = pickOne(['Mortal Spin', 'Rapid Spin', 'Defog', 'Tidy Up'], P => P.bulk + (P.role === 'wall' || P.role === 'support' ? 20 : 0) - (P.role === 'sweeper' ? 1000 : 0));
		if (r && !(roles[r.i] && roles[r.i].hazard)) roles[r.i] = { ...roles[r.i], removal: r.m };
	}
	if (ctx.trickRoom && !hasMove('Trick Room')) {
		const t = pickOne(['Trick Room'], P => P.bulk - P.spe);
		if (t) roles[t.i] = { ...roles[t.i], trickRoom: t.m };
	}
	if (doubles && !hasMove('Fake Out')) { const f = pickOne(['Fake Out'], P => P.spe + (P.role === 'support' ? 30 : 0)); if (f) ctx.fakeOut = team[f.i]; }
	if (doubles && !ctx.trickRoom && !hasMove('Tailwind')) { const t = pickOne(['Tailwind'], P => P.spe + (P.role === 'support' ? 40 : 0) - (P.ab === 'Speed Boost' ? 200 : 0)); if (t) roles[t.i] = { ...roles[t.i], tailwind: t.m }; }
	for (const i of which) {
		const P = profiles[i];
		if (P.ab === 'Prankster') {
			const scr = ['Reflect', 'Light Screen'].map(n => pools[i].find(m => m.n === n)).filter(Boolean);
			if (scr.length === 2) roles[i] = { ...roles[i], screens: scr };
		}
	}

	// build each set
	const plans = {};
	for (const i of which) {
		const P = profiles[i], entry = team[i], slotLists = slotListsFor(entry);
		// the proven-sets library first: the set that won the most test battles for this Pokémon with this ability
		const lb = (recW().libClassic || REC_LIB_RULES) && REC_LIB && !entry.fusion && !entry.mega ? REC_LIB[`${entry.final.n}|${P.ab}`] : null;
		if (lb && lb[0]) {
			const [item, names, nature, ev, tera, wr, nb] = lb[0];
			const picked = names.map(n => BD.moveByName.get(String(n).toLowerCase())).filter(Boolean);
			if (picked.length === names.length && picked.every(m => learns[i].has(m.n)) && !(ctx.hazardTaken && picked.some(m => m.n === 'Stealth Rock'))) {
				if (picked.some(m => m.n === 'Stealth Rock')) ctx.rocker = i;
				const evs = Object.fromEntries(STAT_KEYS.map((k, j) => [k, ev[j] || 0]));
				plans[i] = { P, picked, attacks: picked.filter(m => m.c !== 'Status').map(m => ({ m, type: moveType(m, P), v: attackValue(m, P, ctx) })), moves: toSlots(picked, slotLists),
					smogon: { i: item ? [item] : [], lib: true }, libTera: tera,
					spread: { evs, ivs: spreadFor(P, picked, ctx, item).ivs, nature, label: `Proven set: won ${wr}% of ${nb.toLocaleString()} test battles` }, why: [] };
				continue;
			}
		}
		const sm = smog[i];
		if (sm) {
			const picked = [], used = new Set();
			for (const raw of sm.m) {
				// Frustration is at 1 power here (full friendship): Smogon's Frustration sets get Return instead
				const opts = raw.map(n => n === 'Frustration' ? 'Return' : n);
				const choice = opts.find(n => learns[i].has(n) && !used.has(n) && !(n === 'Stealth Rock' && (ctx.hazardTaken || ctx.rocker !== undefined && ctx.rocker !== i)));
				const m = choice && BD.moveByName.get(choice.toLowerCase());
				if (m) { picked.push(m); used.add(m.n); if (m.n === 'Stealth Rock') ctx.rocker = i; }
			}
			if (picked.length >= 3) {
				const attacks = picked.filter(m => m.c !== 'Status').map(m => ({ m, type: moveType(m, P), v: attackValue(m, P, ctx) }));
				// fill a missing slot from the rules
				if (picked.length < 4) { const more = chooseMoves(P, pools[i].filter(m => !used.has(m.n)), null, ctx, {}); for (const m of more.picked) { if (picked.length >= 4) break; picked.push(m); if (m.c !== 'Status') attacks.push({ m, type: moveType(m, P), v: attackValue(m, P, ctx) }); } }
				const evs = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0, ...(sm.e || {}) };
				const ivs = { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31, ...(sm.iv || {}) };
				if (!picked.some(m => m.c === 'Physical' || m.n === 'Foul Play')) ivs.atk = 0; // no physical attacks: weaker Foul Play / confusion against it
				const nature = (sm.na || []).find(n => NATURES[n]) || spreadFor(P, picked, ctx).nature;
				plans[i] = { P, picked, attacks, moves: picked.map(m => m.n).concat(['', '', '', '']).slice(0, 4), smogon: sm,
					spread: { evs, ivs, nature, label: `Smogon's ${formatName(sm.k)} "${sm.n}" set${sm.a && sm.a.includes(P.ab) ? '' : ` (its ${(sm.a || ['ability']).join('/')} isn't needed, so ${P.ab} works too)`}`, cat: P.atk >= P.spa ? 'atk' : 'spa' },
					why: [] };
				continue;
			}
		}
		const r = roles[i] || {};
		const plan = chooseMoves(P, pools[i], slotLists, ctx, r);
		plan.P = P;
		plan.spread = spreadFor(P, plan.picked, ctx);
		plans[i] = plan;
	}

	teamRoles(plans, which, pools, team, ctx, keepIdx);

	// items: one of each per team; best overall matches first
	const taken = new Set(keepIdx.map(i => BUILD.sets[i].item).filter(Boolean));
	const itemOf = {};
	const cands = {};
	for (const i of which) {
		const plan = plans[i];
		cands[i] = itemCandidates(plan.P, plan, ctx);
		if (plan.smogon && plan.smogon.i) cands[i].unshift(...plan.smogon.i.filter(n => BD.itemByName.has(n.toLowerCase())).map((n, k) => ({ n, s: (plan.smogon.lib ? 99 : 90) - k, why: plan.smogon.lib ? `${n}: from the proven set` : `${n}: from the Smogon set` })));
	}
	const pending = new Set(which);
	while (pending.size) {
		let best = null;
		for (const i of pending) { const c = cands[i].find(x => !taken.has(x.n)); if (c && (!best || c.s > best.c.s)) best = { i, c }; }
		if (!best) break;
		itemOf[best.i] = best.c; taken.add(best.c.n); pending.delete(best.i);
	}
	// a Choice item means no status moves: swap them for attacks
	for (const i of which) {
		const plan = plans[i], it = itemOf[i];
		if (it && /^Choice|Assault Vest/.test(it.n) && plan.picked.some(m => m.c === 'Status')) {
			const again = chooseMoves(plan.P, pools[i], slotListsFor(team[i]), ctx, { allAttacks: true });
			if (again.picked.filter(m => m.c !== 'Status').length === 4) { Object.assign(plan, { moves: again.moves, picked: again.picked, attacks: again.attacks, why: again.why }); plan.spread = plan.smogon ? plan.spread : spreadFor(plan.P, plan.picked, ctx); }
			else itemOf[i] = cands[i].find(x => !/^Choice|Assault Vest/.test(x.n) && ![...which].some(j => j !== i && itemOf[j] && itemOf[j].n === x.n) && !keepIdx.some(j => BUILD.sets[j].item === x.n));
		}
	}

	// EVs again now that the item is known (a Choice Scarf needs less Speed investment)
	for (const i of which) if (!plans[i].smogon && itemOf[i] && itemOf[i].n === 'Choice Scarf') plans[i].spread = spreadFor(plans[i].P, plans[i].picked, ctx, 'Choice Scarf');
	// Tera: planned for the whole team
	const teras = teraTeam(plans, which, ctx, keepIdx.map(i => BUILD.sets[i].tera).filter(Boolean));
	for (const i of which) {
		const plan = plans[i];
		const { tera, why: twhy } = teras[i];
		const old = BUILD.sets[i];
		const it = itemOf[i];
		out.sets[i] = { ...old, item: it ? it.n : '', moves: plan.moves, evs: plan.spread.evs, ivs: plan.spread.ivs, nature: plan.spread.nature, tera, level: old.level || 50 };
		out.why[i] = [plan.spread.label, ...(plan.why || []), it ? it.why : null, twhy].filter(Boolean);
	}
	if (ctx.weather) for (const i of which) if (!WEATHER_AB[profiles[i].ab] && plans[i].attacks.some(a => (ctx.weather === 'sun' && a.type === 'Fire') || (ctx.weather === 'rain' && a.type === 'Water'))) out.why[i].push(`Uses the team's ${ctx.weather}`);
	Object.defineProperty(out, '_in', { value: { plans, profiles, ctx, pools, learns, roles, itemOf, keepIdx, which, team } }); // for the search
	return out;
}

// ---------- ✨ Recommend 6: which Pokémon to bring (Bo3 party picker) ----------
// Tries every group of `n` out of the available Pokémon and scores it on: how strong each one is (stats and how
// finished its build is), shared weaknesses, attack coverage (the opponent's visible Pokémon count extra), answers to
// each opposing Pokémon, and team roles (hazards, hazard removal, speed control, weather setter + users).
const ABSORB_AB = { Levitate: 'Ground', 'Earth Eater': 'Ground', 'Flash Fire': 'Fire', 'Well-Baked Body': 'Fire', 'Water Absorb': 'Water',
	'Storm Drain': 'Water', 'Dry Skin': 'Water', 'Volt Absorb': 'Electric', 'Lightning Rod': 'Electric', 'Motor Drive': 'Electric', 'Sap Sipper': 'Grass' };
const WEATHER_USERS = { sun: ['Chlorophyll', 'Solar Power', 'Protosynthesis', 'Flower Gift', 'Harvest', 'Leaf Guard'], rain: ['Swift Swim', 'Rain Dish', 'Dry Skin', 'Hydration'],
	sand: ['Sand Rush', 'Sand Force', 'Sand Veil'], snow: ['Slush Rush', 'Ice Body', 'Snow Cloak', 'Ice Face'] };
// ---------- the team plan panel in the builder (read from the sets as they are now) ----------
const TB_ROLE_LABEL = { hazard: 'Entry hazards', removal: 'Hazard removal', speed: 'Speed control', anti: 'Answer to set-up', pivot: 'Pivot', recovery: 'Recovery' };
const TB_ROLE_LABEL_D = { speedCtl: 'Speed control', fakeOut: 'Fake Out', redirect: 'Redirection', spread: 'Spread attacks', intimidate: 'Intimidate', antiD: 'Answer to set-up' };
function teamParts(team, sets, oppTeam, doubles) { // for the tools: each part of tbFit for these six sets against their team
	const profiles = team.map(profile);
	const F = sets.map((x, i) => tbFeat({ picked: (x.moves || []).map(n => BD.moveByName.get(String(n).toLowerCase())).filter(Boolean), item: x.item || '' }, profiles[i]));
	const ls = doubles ? team.map(learnSet) : [];
	const foeInfo = { stab: R_TYPES.map(t => oppTeam.some(e => e.final.t.slice(0, 2).includes(t))), types: oppTeam.map(e => ({ n: e.final.n, t: e.final.t.slice(0, 2) })), doubles: !!doubles,
		canFakeOut: ls.some(l => l.has('Fake Out')), canSpeedCtl: ls.some(l => [...TB_SPEEDCTL_D].some(n => l.has(n))) };
	const parts = {};
	tbFit(F, foeInfo, parts);
	return parts;
}
function teamPlanInfo() {
	if (typeof BUILD === 'undefined' || !BUILD || !BUILD.team || !BUILD.team.length || typeof BD === 'undefined' || !BD.moveByName || typeof REC === 'undefined' || !REC) return null;
	const profiles = BUILD.team.map(profile), sets = BUILD.sets;
	const cs = sets.map(s => ({ picked: (s.moves || []).map(n => BD.moveByName.get(String(n).toLowerCase())).filter(Boolean), item: s.item || '' }));
	if (cs.filter(c => c.picked.length).length < Math.min(3, cs.length)) return null;
	const F = cs.map((c, i) => tbFeat(c, profiles[i]));
	const n = BUILD.team.length, all = BUILD.team.map((e, i) => i);
	const plan = BUILD.plan && BUILD.plan.fp === planFp(sets) && BUILD.plan.main ? BUILD.plan : null;
	let main = all, flex = null;
	if (plan) { main = plan.main; flex = plan.flex; }
	else if (n > 6) { try { const r = recommendParty(all, 6); if (r && r.picks) { main = r.picks; flex = all.find(i => !main.includes(i)); } } catch (e) { main = all.slice(0, 6); flex = 6; } }
	const name = i => BUILD.team[i].final.n;
	const Fm = main.map(i => F[i]);
	// the game plan
	const setters = [...new Set(Fm.map(f => f.weatherSet).filter(Boolean))];
	const users = Fm.filter(f => f.weatherUse && setters.includes(f.weatherUse)).length;
	const slow = Fm.filter(f => f.slow).length;
	const setupers = main.filter(i => F[i].setup || /^Choice (Band|Specs)$/.test(cs[i].item)).length, walls = main.filter(i => F[i].recovery && !F[i].setup).length;
	const W_NAME = { sun: 'Sun', rain: 'Rain', sand: 'Sand', snow: 'Snow' };
	const doubles = typeof S !== 'undefined' && S.settings && S.settings.format === 'doubles';
	const archetype = setters.length === 1 && users ? `${W_NAME[setters[0]]} team` : Fm.some(f => f.tr) && slow >= 3 ? 'Trick Room'
		: doubles ? (Fm.some(f => f.tailwind) ? 'Tailwind offense' : Fm.filter(f => f.spread).length >= 3 ? 'Spread offense' : 'Goodstuffs (flexible pairs)')
		: setupers >= 4 ? 'Hyper offense' : walls >= 3 ? 'Balance (bulky core)' : 'Bulky offense';
	// roles: who brings each
	const LABELS = doubles ? TB_ROLE_LABEL_D : TB_ROLE_LABEL;
	const roles = Object.keys(LABELS).map(k => ({ k, label: LABELS[k], who: main.filter(i => F[i][k]).map(name), flex: flex !== null && F[flex] && F[flex][k] }));
	if (doubles) for (const r of roles) if (r.k === 'intimidate' && !r.who.length) r.notNeeded = 'nice to have, not needed';
	const srw = main.filter(i => F[i].srWeak).length;
	for (const r of roles) if (r.k === 'removal' && !r.who.length && srw < 2) r.notNeeded = true;
	// weaknesses of game 1's six
	const types = R_TYPES.map((t, k) => { const weak = main.filter(i => F[i].def[k] >= 2).length, res = main.filter(i => F[i].def[k] <= 0.5).length; return { t, weak, res, bad: weak - res >= 2 || (weak >= 3 && !res) }; });
	// bans: what each of the six alone brings, and whether the 7th covers it (resists: only to the types their team has)
	const opp = typeof S !== 'undefined' && S.players && S.players[1 - BUILD.seat];
	const theirs = [...new Set(((opp && opp.team) || []).filter(e => e.final && e.final.t && !e.hidden).flatMap(e => e.final.t.slice(0, 2)))];
	const bans = flex === null ? [] : main.map(b => {
		const rest = main.filter(i => i !== b), lost = [], kept = [];
		for (const r of roles) if (F[b][r.k] && !rest.some(i => F[i][r.k])) (F[flex][r.k] ? kept : lost).push(r.label.toLowerCase());
		R_TYPES.forEach((t, k) => { if (theirs.length && !theirs.includes(t)) return; if (F[b].def[k] <= 0.5 && !rest.some(i => F[i].def[k] <= 0.5)) (F[flex].def[k] <= 0.5 ? kept : lost).push(`the only ${t} resist`); });
		return { b: name(b), lost, kept };
	});
	// Doubles: the lead pair (Fake Out or speed control next to the strongest attacker)
	let lead = null;
	if (doubles && main.length >= 2) {
		const sup = main.find(i => F[i].fakeOut) ?? main.find(i => F[i].speedCtl || F[i].redirect);
		const hit = main.filter(i => i !== sup).sort((a, b) => (profiles[b].off || 0) - (profiles[a].off || 0))[0];
		if (sup !== undefined && hit !== undefined) lead = [sup, hit];
	}
	return { archetype, main, flex, roles, types, bans, lead, planned: !!plan, kits: all.map(i => cs[i].picked.length ? kitRole(cs[i], profiles[i]) : '') };
}
function teamPlanHTML() {
	let I = null;
	try { I = teamPlanInfo(); } catch (e) { console.error(e); return ''; }
	if (!I) return '';
	const name = i => esc(BUILD.team[i].final.n);
	const chip = t => `<span class="type" style="background:${(typeof TYPE_COLORS !== 'undefined' && TYPE_COLORS[t]) || '#777'}">${t}</span>`;
	const roleRow = r => `<li class="${r.who.length || r.notNeeded ? '' : 'tp-miss'}"><b>${r.label}:</b> ${r.who.length ? esc(r.who.join(', ')) : r.notNeeded ? `<span class="muted">${r.notNeeded === true ? 'not needed (few are hurt by Stealth Rock)' : esc(r.notNeeded)}</span>` : 'nobody'}${r.flex && !r.who.length ? ` <span class="muted">(only ${name(I.flex)}, who sits out)</span>` : ''}</li>`;
	const bad = I.types.filter(x => x.bad), noRes = I.types.filter(x => !x.res);
	const banLines = I.bans.filter(x => x.lost.length || x.kept.length).map(x => `<li>If <b>${esc(x.b)}</b> is banned: ${x.kept.length ? `${name(I.flex)} covers ${esc(x.kept.join(', '))}` : ''}${x.kept.length && x.lost.length ? '; ' : ''}${x.lost.length ? `<span class="tp-warn">loses ${esc(x.lost.join(', '))}</span>` : ''}</li>`);
	return `<div class="panel tplan">
		<div class="tp-head"><h3 class="display">Team plan</h3><span class="tp-arch">${esc(I.archetype)}</span>${I.planned ? '<span class="note">from ✨ Recommend team</span>' : ''}</div>
		<div class="tp-grid">
			<div><div class="tp-sub">Game 1's six${I.flex !== null ? ` · ${name(I.flex)} sits out and steps in after a ban` : ''}</div>
				${I.lead ? `<div class="note" style="margin:2px 0 4px">Lead: <b>${name(I.lead[0])}</b> + <b>${name(I.lead[1])}</b></div>` : ''}
				<ul class="tp-list">${I.main.map(i => `<li><b>${name(i)}</b> <span class="muted">${esc(I.kits[i] || 'no moves yet')}</span></li>`).join('')}${I.flex !== null ? `<li class="tp-flex"><b>${name(I.flex)}</b> <span class="muted">${esc(I.kits[I.flex] || 'no moves yet')} · the 7th</span></li>` : ''}</ul></div>
			<div><div class="tp-sub">What the team needs</div><ul class="tp-list">${I.roles.map(roleRow).join('')}</ul></div>
			<div><div class="tp-sub">Weaknesses (game 1's six)</div>
				<div class="tp-types">${I.types.map(x => `<div class="tp-t${x.bad ? ' bad' : ''}" title="${x.weak} weak, ${x.res} resist or immune">${chip(x.t)}<span class="tp-w">${x.weak ? '−' + x.weak : ''}</span><span class="tp-r">${x.res ? '+' + x.res : ''}</span></div>`).join('')}</div>
				<div class="note" style="margin-top:6px">${bad.length ? `Watch out for ${bad.map(x => x.t).join(', ')}: more of the team is weak to it than resists it.` : 'No weakness shared by most of the team.'}${noRes.length ? ` Nobody resists ${noRes.map(x => x.t).join(', ')}.` : ''}</div></div>
			${I.flex !== null ? `<div><div class="tp-sub">If one gets banned (${name(I.flex)} comes in)</div><ul class="tp-list">${banLines.length ? banLines.join('') : '<li class="muted">Nothing only one of them brings: any ban leaves the team whole.</li>'}</ul></div>` : ''}
		</div>
	</div>`;
}
function planFp(sets) { return JSON.stringify((sets || []).map(x => [x.item || '', (x.moves || []).filter(Boolean)])); } // a team plan holds while the sets match
function recommendParty(avail, n) {
	const doubles = S.settings.format === 'doubles';
	const ctx = teamContext(BUILD.team.map(profile), doubles);
	const oppBanned = new Set(((typeof BT !== 'undefined' && BT.status && BT.status.bans && BT.status.bans[1 - BUILD.seat]) || []).map(b => b.n));
	const opp = ((S.players[1 - BUILD.seat] || {}).team || []).map(e => e.final).filter(f => f && f.t && !oppBanned.has(f.n)); // what you can see of theirs, minus what's banned
	const info = {};
	for (const i of avail) {
		const entry = BUILD.team[i], P = profile(entry), set = BUILD.sets[i] || { moves: [] };
		const moves = set.moves.map(m => m && BD.moveByName.get(m.toLowerCase())).filter(Boolean);
		const attacks = moves.filter(m => m.c !== 'Status').map(m => ({ m, type: moveType(m, P), v: attackValue(m, P, ctx) }));
		const def = {};
		for (const t of R_TYPES) def[t] = ABSORB_AB[P.ab] === t ? 0 : effOf(t, P.types);
		const bst = P.st.reduce((a, b) => a + b, 0);
		const has = ch => moves.some(m => tagged(m, ch));
		info[i] = {
			P, name: entry.final.n, attacks, def, bst,
			strength: bst / 100 + Math.min(4, moves.length) * 0.25 + (set.item ? 0.3 : 0) + (attacks.length ? 0 : -1.5),
			hazard: has('K'), removal: has('C'), pivot: has('V'),
			speed: set.item === 'Choice Scarf' || moves.some(m => (mm(m.n).p || 0) > 0 && m.c !== 'Status') || has('Q') || has('A') || moves.some(m => m.n === 'Thunder Wave' || m.n === 'Icy Wind' || m.n === 'Electroweb'),
			fakeOut: moves.some(m => m.n === 'Fake Out'),
			phys: attacks.some(a => a.m.c === 'Physical'), spec: attacks.some(a => a.m.c === 'Special'),
			weather: WEATHER_AB[P.ab] || null, weatherUser: Object.keys(WEATHER_USERS).find(w => WEATHER_USERS[w].includes(P.ab)) || null,
		};
	}
	const parts = group => {
		const g = group.map(i => info[i]);
		const out = { strength: 0, weak: 0, coverage: 0, answers: 0, roles: 0 };
		out.strength = g.reduce((a, x) => a + x.strength, 0);
		for (const t of R_TYPES) {
			const weak = g.filter(x => x.def[t] >= 2).length, resist = g.filter(x => x.def[t] <= 0.5).length;
			if (weak - resist >= 2) out.weak -= (weak - resist - 1) * 1.2;
			if (weak >= 3) out.weak -= 0.8;
		}
		const targets = [...R_TYPES.map(t => [[t], 1]), ...opp.map(f => [f.t.slice(0, 2), 2.5])];
		for (const [types, w] of targets) {
			let best = 0;
			for (const x of g) for (const a of x.attacks) best = Math.max(best, effOf(a.type, types));
			out.coverage += (best >= 2 ? 0.5 : best >= 1 ? 0 : -0.7) * w * 0.4;
		}
		for (const f of opp) {
			const walls = g.some(x => f.t.slice(0, 2).every(t => x.def[t] <= 0.5));
			const hits = g.some(x => x.attacks.some(a => effOf(a.type, f.t.slice(0, 2)) >= 2));
			out.answers += (walls ? 0.6 : -0.3) + (hits ? 0.6 : -0.6);
		}
		if (!doubles) { if (g.some(x => x.hazard)) out.roles += 1; if (g.some(x => x.removal)) out.roles += 0.5; }
		if (g.some(x => x.speed)) out.roles += 0.8;
		if (g.some(x => x.phys) && g.some(x => x.spec)) out.roles += 0.6;
		if (doubles && g.some(x => x.fakeOut)) out.roles += 0.6;
		const setters = new Set(g.map(x => x.weather).filter(Boolean));
		for (const x of g) if (x.weatherUser) out.roles += setters.has(x.weatherUser) ? 1 : -0.3;
		for (const w of setters) out.roles += g.some(x => x.weatherUser === w || (x !== g.find(y => y.weather === w) && x.attacks.some(a => (w === 'sun' && a.type === 'Fire') || (w === 'rain' && a.type === 'Water')))) ? 0.6 : 0;
		return out;
	};
	const total = p => p.strength + p.weak + p.coverage + p.answers + p.roles;
	// every group of n
	let best = null;
	const all = [];
	const walk = (start, group) => {
		if (group.length === n) { const p = parts(group), s = total(p); all.push({ group: group.slice(), p, s }); if (!best || s > best.s) best = { group: group.slice(), p, s }; return; }
		for (let k = start; k < avail.length; k++) { group.push(avail[k]); walk(k + 1, group); group.pop(); }
	};
	walk(0, []);
	if (!best) return null;
	// ✨ Recommend built the team around six of them: bring those (the 7th is the one built to step in after a ban)
	const plan = typeof BUILD !== 'undefined' && BUILD.plan;
	let planned = false;
	if (plan && n === 6 && plan.main && plan.fp === planFp(BUILD.sets) && plan.main.every(i => avail.includes(i))) {
		const key = plan.main.slice().sort((a, b) => a - b).join();
		const hit = all.find(c => c.group.slice().sort((a, b) => a - b).join() === key);
		if (hit) { best = hit; planned = true; }
	}
	// reasons
	const g = best.group.map(i => info[i]);
	const why = [];
	if (planned) why.push(`The six the team was built around${plan.flex !== undefined && BUILD.team[plan.flex] ? `: ${BUILD.team[plan.flex].final.n} is built to step in if one gets banned` : ''}`);
	const weakTypes = R_TYPES.filter(t => g.filter(x => x.def[t] >= 2).length - g.filter(x => x.def[t] <= 0.5).length >= 2);
	const covered = opp.filter(f => g.some(x => x.attacks.some(a => effOf(a.type, f.t.slice(0, 2)) >= 2))).map(f => f.n);
	if (opp.length) why.push(covered.length === opp.length ? `Has a super effective hit on all ${opp.length} of their Pokémon` : `Super effective hits on ${covered.length} of their ${opp.length} Pokémon${covered.length < opp.length ? ` (nothing for ${opp.filter(f => !covered.includes(f.n)).map(f => f.n).join(', ')})` : ''}`);
	why.push(weakTypes.length ? `Watch out for ${weakTypes.join(', ')}: several share that weakness` : 'No weakness shared by most of the team');
	const roles = [];
	const named = (k, label) => { const x = g.find(y => y[k]); if (x) roles.push(`${label}: ${x.name}`); };
	if (!doubles) { named('hazard', 'hazards'); named('removal', 'hazard removal'); }
	named('speed', 'speed control'); if (doubles) named('fakeOut', 'Fake Out');
	const setter = g.find(x => x.weather); if (setter) roles.push(`${setter.weather} from ${setter.name}`);
	if (roles.length) why.push(`Roles: ${roles.join(', ')}`);
	// why each left-out Pokémon sits out: the part that drops most in the best group that includes it
	const LABEL = { strength: 'lower stats or a less finished build', weak: 'it stacks weaknesses with the others', coverage: 'it adds less coverage', answers: 'others handle their Pokémon better', roles: 'the team loses a role without the one it would replace' };
	for (const i of avail.filter(i => !best.group.includes(i))) {
		const alt = all.filter(c => c.group.includes(i)).sort((a, b) => b.s - a.s)[0];
		if (!alt) continue;
		const drop = Object.keys(LABEL).map(k => [k, alt.p[k] - best.p[k]]).sort((a, b) => a[1] - b[1])[0];
		why.push(`Sits out: ${info[i].name} (${LABEL[drop[0]]})`);
	}
	// a lead: hazard setter, Fake Out user, or the best answer to their team
	const lead = (!doubles && g.find(x => x.hazard)) || (doubles && g.find(x => x.fakeOut)) || g.slice().sort((a, b) => b.strength - a.strength)[0];
	if (lead) why.push(`Lead idea: ${lead.name}${lead.hazard ? ' (sets hazards early)' : lead.fakeOut ? ' (Fake Out on turn 1)' : ''}`);
	return { picks: best.group, why };
}

// =====================================================================================================================
// ✨ Search: instead of trusting one rule-built set, build many candidate sets per Pokémon (the rules' set, Smogon's,
// role variants and the combo library below), score each one in short 1v1 fights against the opponent's actual
// drafted Pokémon with the real damage calculator (speed order, boosts over turns, items, abilities, status), then
// choose the combination that works best as a team: every foe should have an answer, plus hazards, pivots, speed
// control. Roles come out of each Pokémon's whole kit. Without the calculator or visible foes, the rules alone decide.
// =====================================================================================================================

// attacks that lower the user's own stats (Contrary turns these into boosts)
const SELF_DROP = { Overheat: { spa: -2 }, 'Leaf Storm': { spa: -2 }, 'Draco Meteor': { spa: -2 }, 'Psycho Boost': { spa: -2 }, 'Fleur Cannon': { spa: -2 },
	'Make It Rain': { spa: -1 }, Superpower: { atk: -1, def: -1 }, 'Close Combat': { def: -1, spd: -1 }, 'Headlong Rush': { def: -1, spd: -1 },
	'V-create': { def: -1, spd: -1, spe: -1 }, 'Hammer Arm': { spe: -1 }, 'Ice Hammer': { spe: -1 }, 'Clanging Scales': { def: -1 },
	'Dragon Ascent': { def: -1, spd: -1 }, 'Armor Cannon': { def: -1, spd: -1 }, 'Spin Out': { spe: -2 }, 'Hyperspace Fury': { def: -1 } };
// attacks that raise the user's stats (for sure)
const SELF_UP = { 'Flame Charge': { spe: 1 }, 'Power-Up Punch': { atk: 1 }, 'Torch Song': { spa: 1 }, 'Aqua Step': { spe: 1 }, 'Rapid Spin': { spe: 1 },
	Trailblaze: { spe: 1 }, 'Esper Wing': { spe: 1 }, 'Meteor Beam': { spa: 1 }, 'Electro Shot': { spa: 1 }, 'Mortal Spin': {}, 'Lunge': {}, 'Chilling Water': {} };
const RECOIL = { 'Head Smash': 0.5, 'Light of Ruin': 0.5, 'Brave Bird': 0.33, 'Flare Blitz': 0.33, 'Wood Hammer': 0.33, 'Double-Edge': 0.33, 'Wave Crash': 0.33,
	'Volt Tackle': 0.33, 'Wild Charge': 0.25, 'Take Down': 0.25, 'Head Charge': 0.25, Submission: 0.25 };
const HALF_HP_COST = new Set(['Steel Beam', 'Mind Blown', 'Chloroblast']);
const STATUS_MOVES = { 'Will-O-Wisp': 'brn', 'Thunder Wave': 'par', Glare: 'par', 'Stun Spore': 'par', Toxic: 'tox', 'Poison Powder': 'psn',
	Spore: 'slp', 'Sleep Powder': 'slp', Hypnosis: 'slp', 'Lovely Kiss': 'slp', 'Dark Void': 'slp', Yawn: 'slp' };
const PROTECTS = new Set(['Protect', 'Detect', 'Spiky Shield', 'Baneful Bunker', "King's Shield", 'Silk Trap', 'Burning Bulwark', 'Obstruct']);
const CALC_W = { sun: 'Sun', rain: 'Rain', sand: 'Sand', snow: 'Snow' };
const PRIMAL_W = { 'Desolate Land': 'Harsh Sunshine', 'Primordial Sea': 'Heavy Rain', 'Delta Stream': 'Strong Winds' };
const STAT_KEYS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const natMul = (nature, k) => { const n = NATURES[nature] || []; return n[0] === k && n[1] !== k ? 1.1 : n[1] === k && n[0] !== k ? 0.9 : 1; };
const stageMul = b => b >= 0 ? (2 + b) / 2 : 2 / (2 - b);

// ---------- the combo library: sets that only work because of an ability, an item or a move pairing ----------
// Each returns seeds: { force: [[move, reason]], item, why }. A seed only counts if its key moves are learnable.
function comboSeeds(P, has, pool) {
	const out = [], ab = P.ab;
	const best = (list, n = 2) => list.filter(has).slice(0, n);
	const seed = (moves, reason, item, why) => { const f = moves.filter(has); if (f.length) out.push({ force: f.map(m => [m, reason]), item, why: why || reason }); };
	const setupMoves = ['Shell Smash', 'Quiver Dance', 'Dragon Dance', 'Victory Dance', 'Tidy Up', 'Shift Gear', 'Coil', 'Bulk Up', 'Swords Dance', 'Nasty Plot', 'Calm Mind', 'Tail Glow', 'Belly Drum', 'Agility', 'Rock Polish', 'Iron Defense', 'Cosmic Power', 'Curse'];
	const recovery = ['Recover', 'Roost', 'Slack Off', 'Soft-Boiled', 'Milk Drink', 'Shore Up', 'Synthesis', 'Morning Sun', 'Moonlight', 'Strength Sap', 'Jungle Healing'];
	const physical = P.atk >= P.spa;
	const sideSetup = physical ? ['Dragon Dance', 'Victory Dance', 'Tidy Up', 'Swords Dance', 'Bulk Up', 'Coil', 'Shift Gear', 'Belly Drum'] : ['Quiver Dance', 'Nasty Plot', 'Tail Glow', 'Calm Mind', 'Torch Song'];
	// abilities
	if (ab === 'Contrary') { const d = best(Object.keys(SELF_DROP).filter(n => !/Hammer|Spin Out/.test(n)), 2); if (d.length) seed(d, 'Contrary: its stat drops become boosts, so it gets stronger every hit', null, `Contrary + ${d.join(' / ')}`); }
	if (ab === 'Magic Guard') { seed([...best(['Mind Blown', 'Steel Beam'], 1), ...best(['Belly Drum'], 1)], 'Magic Guard: no recoil or HP cost', 'Life Orb', 'Magic Guard + Life Orb: free extra power'); out.push({ force: [], item: 'Life Orb', why: 'Magic Guard + Life Orb: free extra power' }); }
	if (ab === 'Unburden') seed([...best(['Acrobatics'], 1), ...best(sideSetup, 1)], 'Unburden: once its item is used, Speed doubles', has('Belly Drum') ? 'Sitrus Berry' : 'White Herb', 'Unburden combo');
	if (ab === 'Poison Heal') seed([...best(['Protect', 'Detect'], 1), ...best(['Toxic', 'Leech Seed', 'Swords Dance'], 2)], 'Poison Heal: heals every turn while poisoned', 'Toxic Orb', 'Poison Heal + Toxic Orb');
	if (['Guts', 'Flare Boost', 'Toxic Boost', 'Quick Feet', 'Marvel Scale'].includes(ab)) seed(['Facade'], `${ab}: status powers it up`, ['Toxic Boost'].includes(ab) ? 'Toxic Orb' : 'Flame Orb', `${ab} + Orb`);
	if (ab === 'Skill Link' || ab === 'Technician') { const mh = pool.filter(m => m.c !== 'Status' && mm(m.n).mh).sort((a, b) => movePower(b, P) - movePower(a, P)).slice(0, 2).map(m => m.n); if (mh.length) seed(mh, `${ab}: multi-hit moves hit ${ab === 'Skill Link' ? '5 times' : 'harder'}`, ab === 'Technician' ? 'Loaded Dice' : null); }
	if (ab === 'Simple') seed([...best(sideSetup.concat(['Cosmic Power', 'Iron Defense']), 1), ...best(['Stored Power', 'Power Trip'], 1)], 'Simple: every boost is doubled');
	if (ab === 'Moody' || ab === 'Speed Boost') seed([...best(['Protect', 'Detect'], 1), ...best(sideSetup, 1)], ab === 'Speed Boost' ? 'Speed Boost: Protect for a free boost, then sweep' : 'Moody: Protect and let it boost', ab === 'Speed Boost' ? 'Life Orb' : 'Leftovers');
	if (ab === 'Prankster') seed(best(['Will-O-Wisp', 'Thunder Wave', 'Encore', 'Taunt', 'Reflect', 'Light Screen', 'Tailwind', 'Substitute'], 3), 'Prankster: status moves go first');
	if (ab === 'Serene Grace') seed(best(['Air Slash', 'Iron Head', 'Body Slam', 'Zen Headbutt', 'Headbutt', 'Rock Slide', 'Nuzzle', 'Dark Pulse', 'Icicle Crash'], 2), 'Serene Grace: twice the side-effect chance (flinches, paralysis)');
	if (ab === 'No Guard') { const l = pool.filter(m => m.c !== 'Status' && m.a && m.a < 90).sort((a, b) => movePower(b, P) - movePower(a, P)).slice(0, 2).map(m => m.n); seed(l, 'No Guard: its inaccurate moves never miss'); }
	if (ab === 'Compound Eyes') seed([...best(['Sleep Powder', 'Hypnosis', 'Stun Spore'], 1), ...pool.filter(m => m.c !== 'Status' && m.a && m.a < 90).sort((a, b) => movePower(b, P) - movePower(a, P)).slice(0, 1).map(m => m.n)], 'Compound Eyes: inaccurate moves hit far more');
	if (ab === 'Sheer Force') { const l = pool.filter(m => m.c !== 'Status' && tagged(m, 'e')).sort((a, b) => attackValue(b, P, {}) - attackValue(a, P, {})).slice(0, 2).map(m => m.n); seed(l, 'Sheer Force: no side effects, 30% more power, no Life Orb recoil', 'Life Orb'); }
	if (ATE[ab] || ab === 'Normalize') { const l = pool.filter(m => m.c !== 'Status' && m.t === 'Normal').sort((a, b) => movePower(b, P) - movePower(a, P)).slice(0, 2).map(m => m.n); seed(l, `${ab}: its Normal moves become strong ${ATE[ab] || 'Normal'} moves`); }
	const flagAb = { 'Strong Jaw': 'B', 'Iron Fist': 'P', 'Mega Launcher': 'U', Sharpness: 'S' }[ab];
	if (flagAb) { const l = pool.filter(m => m.c !== 'Status' && (m.f || '').includes(flagAb)).sort((a, b) => movePower(b, P) - movePower(a, P)).slice(0, 2).map(m => m.n); seed(l, `${ab} boosts these`); }
	if (['Punk Rock', 'Liquid Voice'].includes(ab)) seed(best(['Boomburst', 'Hyper Voice', 'Bug Buzz', 'Overdrive', 'Sparkling Aria', 'Torch Song'], 2), `${ab} boosts sound moves`);
	if (['Reckless', 'Rock Head'].includes(ab)) seed(best(['Head Smash', 'Brave Bird', 'Flare Blitz', 'Wood Hammer', 'Double-Edge', 'Wave Crash', 'Volt Tackle', 'Head Charge'], 2), `${ab}: recoil moves ${ab === 'Rock Head' ? 'with no recoil' : 'hit harder'}`);
	if (['Drought', 'Desolate Land', 'Orichalcum Pulse'].includes(ab)) seed(['Solar Beam', 'Solar Blade', 'Weather Ball', 'Growth', 'Morning Sun', 'Synthesis'].filter(has).slice(0, 3), 'Its own sun: Solar Beam with no charge, Growth doubled, Weather Ball is Fire');
	if (['Drizzle', 'Primordial Sea'].includes(ab)) seed(['Hurricane', 'Thunder', 'Weather Ball'].filter(has).slice(0, 2), 'Its own rain: Hurricane and Thunder never miss');
	if (ab === 'Snow Warning') seed(['Blizzard', 'Aurora Veil'].filter(has), 'Its own snow: Blizzard never misses, Aurora Veil works');
	if (ab === 'Electric Surge' || ab === 'Hadron Engine') seed(['Rising Voltage'], 'Its Electric Terrain doubles Rising Voltage');
	if (ab === 'Psychic Surge') seed(['Expanding Force'], 'Its Psychic Terrain powers up Expanding Force');
	if (ab === 'Grassy Surge') seed(['Grassy Glide'], 'Its Grassy Terrain gives Grassy Glide priority');
	if (ab === 'Regenerator' || ab === 'Intimidate') seed(best(['Parting Shot', 'U-turn', 'Flip Turn', 'Volt Switch', 'Teleport', 'Shed Tail'], 1), `${ab}: switch out and come back for more`);
	if (ab === 'Unaware') seed([...best(recovery, 1), ...best(['Toxic', 'Will-O-Wisp', 'Haze'], 1)], 'Unaware: ignores their boosts, so it walls setup sweepers');
	if (['Multiscale', 'Shadow Shield', 'Sturdy'].includes(ab)) seed([...best(sideSetup, 1), ...best(recovery, 1)], `${ab}: takes the first hit, so it can set up safely`);
	if (ab === 'Gale Wings') seed(best(['Brave Bird', 'Roost', 'Swords Dance', 'Dual Wingbeat'], 3), 'Gale Wings: Flying moves first at full HP');
	if (ab === 'Triage') seed(best(['Drain Punch', 'Draining Kiss', 'Giga Drain', 'Horn Leech', 'Leech Life', 'Drain Punch', 'Strength Sap'], 2), 'Triage: healing moves go first');
	if (ab === 'Wonder Guard') seed(best(['Protect', 'Will-O-Wisp', 'Toxic', 'Substitute'], 3), 'Wonder Guard: only super effective hits land');
	if (ab === 'Purifying Salt' || ab === 'Comatose') seed(best(['Salt Cure', 'Recover', 'Iron Defense', 'Body Press', 'Rest'], 3), `${ab}: can't be statused, so it walls`);
	if (ab === 'Parental Bond') seed(best(['Power-Up Punch', 'Seismic Toss', 'Body Slam'], 1), 'Parental Bond: hits twice');
	if (ab === 'Libero' || ab === 'Protean') out.push({ force: [], allAttacks: true, why: `${ab}: every attack gets same-type power` });
	// moves (any ability)
	if (has('Belly Drum') && physical && ab !== 'Contrary') seed(['Belly Drum', ...pool.filter(m => (mm(m.n).p || 0) > 0 && m.c === 'Physical').slice(0, 1).map(m => m.n)], 'Belly Drum: maximum Attack in one turn', ab === 'Gluttony' || ab === 'Ripen' || ab === 'Unburden' ? 'Sitrus Berry' : 'Sitrus Berry');
	if (has('Shell Smash') && ab !== 'Contrary') seed(['Shell Smash'], 'Shell Smash: +2 Attack, Sp. Atk and Speed', 'White Herb');
	if (has('Geomancy')) seed(['Geomancy'], 'Geomancy: +2 Sp. Atk, Sp. Def and Speed', 'Power Herb');
	if (has('Meteor Beam') || has('Electro Shot')) seed(best(['Meteor Beam', 'Electro Shot'], 1), 'Hits at once with Power Herb, and boosts Sp. Atk', 'Power Herb');
	if (has('Body Press') && P.st[2] >= 100) seed(['Body Press', ...best(['Iron Defense', 'Cosmic Power'], 1), ...best(recovery, 1)], 'Body Press with its Defense: boosting Defense boosts its damage too');
	if (has('Stored Power') || has('Power Trip')) seed([...best(['Stored Power', 'Power Trip'], 1), ...best(['Calm Mind', 'Cosmic Power', 'Quiver Dance', 'Nasty Plot', 'Dragon Dance', 'Swords Dance', 'Iron Defense'], 2)], 'Stored Power gets stronger with every boost');
	if (has('Acrobatics') && physical) out.push({ force: [['Acrobatics', 'Acrobatics: double power with no item']], item: '', why: 'Acrobatics with no item' });
	return out;
}

// the search's settings (tuned on simulated battles: tools/rec-eval.js)
const REC_W = {
	cap1: 1.3, second: 0.35, cap2: 1.2, mean: 0.25, keep: 12, uScale: 1, rulesBonus: 0, // team scoring
	winHp: 0.5, loseChip: 0.6, drawChip: 0.4, drawHp: 0.2, turns: 16, plainMix: 0, // a fight's score; plainMix: weight of just attacking (no setup/status plan)
	wallOff: 95, wallBulk: 90, fastSpe: 80, foeHeal: 1, foePrio: 1, foeLefties: 1, roll: 0.5, // what we assume about their Pokémon; roll: 0 min damage … 1 max
	setupMargin: 0.05, setupMax: 2, combos: 1, itemsPer: 3, predict: 1, learn: 0.1, // learn: weight of REC_LEARN in the team score
	// library / libClassic: also use the proven-sets library in the search / always (both tested: no gain)
	learnSort: 0, library: 0, libBonus: 0, libClassic: 0, hc: 1, hcStarts: 2, hcPasses: 2, hcMs: 2500, hcPrior: 0.4, swMix: 0.3, teraFights: 1, sane: 1, tb: 1, tbFit: 3, tbBan: 0.5, tbBanL: 2, tbSeeds: 0, tbTune: 1, tbTuneMs: 2500, tbTuneRounds: 2, tbD: 1, tbFitD: 4, tbKD: {}, blind: 9, // tbD: the Doubles team score, on for every Doubles build (players and Claudio) so everyone gets the same kind of builds
	// (in self-play the Singles-style builds won 56–62%, 5 points less with Expert's look-ahead; tbD 0 brings them back)
	// blind: hidden picks, the team builder against 9 stand-ins (won 53% of 1,000 Expert games against the rules; not in Fusion Draft, where it lost)
	// tbK: how much each part of the team score counts, fitted on 123,372 games (tools/team-fit.js): coverage of their team
	// and shared weaknesses win; role moves that cost an attack slot (hazards, Haze, removal, Trick Room, weather) didn't
	// …plus common-sense team rules that cost nothing in battle (the dup* parts, two weathers, a weather move without its weather)
	tbK: { weak: 0.036, unresisted: 0.078, nohit: 0.336, oneSided: 0, noHazards: 0, noSpeed: 0, noAnti: 0, noPivot: 0, noRemoval: 0, dupRocks: 0.6, dupHazards: 0.5, dupRemoval: 0.5, noRecovery: 0, weather: 0, twoWeathers: 0.5, weatherNeed: 0.5, trickRoom: 0, needRecovery: 0.3, needSetup: 0.3 }, // needRecovery/needSetup: a nudge when the team has a natural user // tb: the team builder (team scored as a unit, ban-proof 7); // sane: the audit's sanity rules (sane/spreadOk); predict: their sets as ✨ Recommend would build them
};
// learned from ~17,600 simulated battles (tools/rec-learn.js + rec-fit.js): how much each set feature adds to a team's
// chance to win beyond what the 1v1 fights show (log-odds per set; shrunk toward 0 when uncertain)
const REC_LEARN = {"setup": 0.078, "recovery": 0.067, "priority": -0.086, "hazard": 0.041, "statusMv": 0.02, "protect": -0.148, "attacks": 0.423, "bandSpecs": -0.065, "lifeOrb": -0.028, "boots": -0.131, "typeItem": -0.034, "noItem": -0.123, "combo": 0.042, "smogon": 0.154, "maxSpe": -0.069, "bulkHP": -0.026};
function setFeatures(c) {
	const ms = c.picked, has = f => ms.some(f), it = c.item || '', ev = (c.spread && c.spread.evs) || {};
	return {
		setup: +has(m => m.c === 'Status' && (mm(m.n).b || m.n === 'Belly Drum')), recovery: +has(m => m.c === 'Status' && tagged(m, 'H')),
		priority: +has(m => m.c !== 'Status' && (mm(m.n).p || 0) > 0), pivot: +has(m => isPivot(m)), hazard: +has(m => tagged(m, 'K')),
		statusMv: +has(m => !!STATUS_MOVES[m.n]), protect: +has(m => PROTECTS.has(m.n)), attacks: ms.filter(m => m.c !== 'Status').length / 4,
		scarf: +(it === 'Choice Scarf'), bandSpecs: +/^Choice (Band|Specs)/.test(it), lifeOrb: +(it === 'Life Orb'), lefties: +/Leftovers|Black Sludge/.test(it),
		sash: +(it === 'Focus Sash'), boots: +(it === 'Heavy-Duty Boots'), av: +(it === 'Assault Vest'), orb: +(/Orb$/.test(it) && it !== 'Life Orb'), berry: +/Berry$/.test(it),
		typeItem: +/Plate$|Charcoal|Mystic Water|Magnet|Miracle Seed|Never-Melt|Black Belt|Poison Barb|Soft Sand|Sharp Beak|Twisted Spoon|Silver Powder|Hard Stone|Spell Tag|Dragon Fang|Black Glasses|Metal Coat|Silk Scarf|Fairy Feather/.test(it),
		expertBelt: +(it === 'Expert Belt'), noItem: +!it, combo: +(c.tag === 'combo'), rulesSet: +(c.tag === 'rules'), smogon: +!!c.smogon,
		maxSpe: +((ev.spe || 0) >= 200), bulkHP: +((ev.hp || 0) >= 200),
	};
}
const setPrior = c => { const f = setFeatures(c); let v = 0; for (const [k, w] of Object.entries(REC_LEARN)) v += w * (f[k] || 0); return v; };
const recW = () => ({ ...REC_W, ...((typeof globalThis !== 'undefined' && globalThis.__recW) || {}) });
// ---------- 1v1 fights with the real damage calculator ----------
function searchReady(ctx) { return typeof DraftCalc !== 'undefined' && DraftCalc && DraftCalc.damage && (ctx.oppEntries || []).length > 0; }
function calcSpec(entry, o) {
	const ov = entry.mega ? { types: entry.final.t.slice(0, 2), baseStats: Object.fromEntries(STAT_KEYS.map((k, i) => [k, entry.final.st[i]])) }
		: entry.fusion ? { types: entry.final.t.slice(0, 2) } : undefined;
	return { species: entry.final.n, opts: { ...o, ...(ov ? { overrides: ov } : {}) } };
}
const statAt = (base, ev, iv, nat, lvl = 50, hp = false) => hp ? Math.floor((2 * base + iv + Math.floor(ev / 4)) * lvl / 100) + lvl + 10 : Math.floor((Math.floor((2 * base + iv + Math.floor(ev / 4)) * lvl / 100) + 5) * nat);
// what we assume about an opponent's Pokémon (their sets are hidden): a full-power attacker, fast ones invest Speed
function foeModel(e, idx, level, set) {
	const W = recW();
	if (W.predict && set && (set.moves || []).some(Boolean)) {
		// their set as ✨ Recommend would build it for them (it's what most players bring)
		const ms = set.moves.map(n => n && BD.moveByName.get(String(n).toLowerCase())).filter(Boolean);
		const atk = ms.filter(m => m.c !== 'Status' && !['Fake Out'].includes(m.n));
		if (atk.length) {
			const ab = e.ability && e.ability.n, item = set.item || undefined, st = e.final.st;
			const spe = statAt(st[5], (set.evs || {}).spe || 0, (set.ivs || {}).spe ?? 31, natMul(set.nature, 'spe'), level) * (item === 'Choice Scarf' ? 1.5 : 1);
			return { idx, e, n: e.final.n, ab, spe, item, phys: atk.filter(m => m.c === 'Physical').length >= atk.length / 2, predicted: true,
				moves: atk.filter(m => (mm(m.n).p || 0) <= 0 || atk.length === 1), prio: W.foePrio ? atk.find(m => (mm(m.n).p || 0) > 0) || null : null,
				heal: ms.some(m => m.c === 'Status' && tagged(m, 'H') && m.n !== 'Wish'), lefties: item === 'Leftovers' || item === 'Black Sludge' && e.final.t.includes('Poison'),
				lifeOrb: item === 'Life Orb', sash: item === 'Focus Sash', statusMove: ms.find(m => STATUS_MOVES[m.n]) || null,
				spec: o => calcSpec(e, { level, ability: ab, item, nature: set.nature, evs: set.evs, ivs: set.ivs, ...o }), weather: ab && (PRIMAL_W[ab] || CALC_W[WEATHER_AB[ab]]) };
		}
	}
	const st = e.final.st, phys = st[1] >= st[3], fast = st[5] >= W.fastSpe;
	const off = Math.max(st[1], st[3]), bulk = Math.sqrt(st[0] * (st[2] + st[4]) / 2);
	const wall = off < W.wallOff && bulk >= W.wallBulk; // walls invest in bulk and keep themselves healthy
	const evs = wall ? { hp: 252, atk: 0, def: 128, spa: 0, spd: 128, spe: 0 } : { hp: fast ? 4 : 252, atk: phys ? 252 : 0, def: 0, spa: phys ? 0 : 252, spd: 0, spe: fast ? 252 : 0 };
	const nature = wall ? 'Serious' : phys ? (fast ? 'Jolly' : 'Adamant') : (fast ? 'Timid' : 'Modest');
	const ab = e.ability && e.ability.n;
	const spe = statAt(st[5], evs.spe, 31, fast ? 1.1 : 1, level);
	// its likely attacks: the best one of each type it learns, for its better attacking side (and its strongest other-side one)
	const learn = learnSet(e), byT = {};
	for (const m of BD.moves) {
		if (!learn.has(m.n) || m.c === 'Status' || !m.p || m.p < 40 || tagged(m, 'J') || tagged(m, 'G') || tagged(m, 'O') || ['Focus Punch', 'Dream Eater', 'Last Resort', 'Belch', 'Fake Out', 'Synchronoise', 'Steel Roller', 'Future Sight', 'Doom Desire', 'Sky Attack', 'Hyper Beam', 'Giga Impact'].includes(m.n)) continue;
		const stat = m.c === 'Physical' ? st[1] : st[3];
		const v = m.p * (m.a ? m.a / 100 : 1) * (e.final.t.includes(m.t) ? 1.5 : 1) * stat * (tagged(m, 'N') ? 0.85 : 1) * (tagged(m, 'r') ? 0.92 : 1);
		if (!byT[m.t] || byT[m.t].v < v) byT[m.t] = { m, v };
	}
	const moves = Object.values(byT).sort((a, b) => b.v - a.v).slice(0, 7).map(x => x.m);
	const prio = BD.moves.filter(m => learn.has(m.n) && m.c !== 'Status' && (mm(m.n).p || 0) > 0 && m.n !== 'Fake Out' && m.p >= 40).sort((a, b) => b.p * (e.final.t.includes(b.t) ? 1.5 : 1) - a.p * (e.final.t.includes(a.t) ? 1.5 : 1))[0];
	const heal = ['Recover', 'Roost', 'Slack Off', 'Soft-Boiled', 'Milk Drink', 'Shore Up', 'Synthesis', 'Morning Sun', 'Moonlight', 'Strength Sap', 'Wish'].some(n => learn.has(n));
	return { idx, e, n: e.final.n, ab, spe, phys, moves, prio: W.foePrio ? prio : null, heal: W.foeHeal && heal, lefties: W.foeLefties && (wall || bulk >= 100), regen: ab === 'Regenerator', spec: o => calcSpec(e, { level, ability: ab, nature, evs, ivs: {}, ...o }), weather: ab && (PRIMAL_W[ab] || CALC_W[WEATHER_AB[ab]]) };
}
// a candidate set's numbers for the fights
function candModel(entry, P, c, level, tera) {
	const set = c.spread, ab = P.ab, item = c.item || '';
	const spe = statAt(entry.final.st[5], set.evs.spe || 0, set.ivs.spe ?? 31, natMul(set.nature, 'spe'), level) * (item === 'Choice Scarf' ? 1.5 : 1) * (P.weatherSpeed ? 2 : 1);
	const orb = item === 'Flame Orb' ? 'brn' : item === 'Toxic Orb' ? 'tox' : null;
	return { entry, P, c, ab, item, spe, orb, tera, key: `${ab}|${item}|${set.nature}|${STAT_KEYS.map(k => set.evs[k] || 0).join(',')}|${set.ivs.atk ?? 31}|${tera || ''}`,
		spec: o => calcSpec(entry, { level, ability: ab, item: item || undefined, nature: set.nature, evs: set.evs, ivs: set.ivs, ...(tera ? { teraType: tera } : {}), ...o }) };
}
function makeSim(ctx, level) {
	const W = recW();
	const cache = new Map();
	const calc = (key, a, d, move, field) => {
		if (cache.has(key)) return cache.get(key);
		const r = DraftCalc.damage(a, d, move, field);
		const v = r && r.hp ? (r.min * (1 - W.roll) + r.max * W.roll) / r.hp : r ? 0 : null;
		cache.set(key, v);
		return v;
	};
	// our expected damage (fraction of their HP) with a move, at our current boosts
	const ourDmg = (C, F, m, b, status, field, fkey) => calc(`o|${C.key}|${F.idx}|${m.n}|${b.atk},${b.spa},${b.def}|${status || ''}|${fkey}`,
		C.spec({ boosts: { atk: b.atk, spa: b.spa, def: b.def }, status: status || undefined }), F.spec({}), m.n, field);
	const foeDmg = (C, F, m, b, fstatus, field, fkey) => calc(`f|${C.key}|${F.idx}|${m.n}|${b.def},${b.spd}|${fstatus || ''}|${fkey}`,
		F.spec({ status: fstatus || undefined }), C.spec({ boosts: { def: b.def, spd: b.spd } }), m.n, field);
	// one fight: returns { score, note }
	function fight(C, F, policy, init) {
		const P = C.P, moves = C.c.picked;
		const ourW = WEATHER_AB[C.ab] ? (PRIMAL_W[C.ab] || CALC_W[WEATHER_AB[C.ab]]) : null;
		// whose weather is up: the slower setter's (it comes in / acts last); the team's otherwise
		let weather = ctx.weather ? (PRIMAL_W[ctx.weatherAb] || CALC_W[ctx.weather]) : undefined;
		if (F.weather && ourW) weather = C.spe <= F.spe ? ourW : F.weather; else if (F.weather) weather = F.weather; else if (ourW) weather = ourW;
		const terrain = TERRAIN_AB[C.ab] || ctx.terrain || undefined;
		const field = { gameType: ctx.doubles ? 'Doubles' : 'Singles', weather, terrain };
		const fkey = `${weather || ''}${terrain || ''}`;
		const contrary = C.ab === 'Contrary', simple = C.ab === 'Simple' ? 2 : 1;
		const b = init && init.b ? { ...init.b } : { atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
		let us = init ? init.us : 1, them = init ? init.them : 1, status = init && init.status || null, fstatus = null, sleep = 0, ftox = 0, tox = 0, usedItem = !!(init && init.usedItem), whiteHerb = C.item === 'White Herb' && !usedItem;
		let sashUs = C.item === 'Focus Sash' || C.ab === 'Sturdy', sashThem = F.ab === 'Sturdy' || !!F.sash, setups = 0, usleep = 0, fstatusUsed = false, protectedLast = false, note = '', fheals = 0;
		const boost = (delta, k) => { for (const [s, v] of Object.entries(delta)) { if (!(s in b)) continue; let d = v * simple * (contrary ? -1 : 1); if (d < 0 && whiteHerb) { whiteHerb = false; usedItem = true; continue; } b[s] = Math.max(-6, Math.min(6, b[s] + d)); } };
		const powerHerb = C.item === 'Power Herb';
		const attacks = moves.filter(m => m.c !== 'Status');
		const setupsAvail = moves.filter(m => m.c === 'Status' && (mm(m.n).b || m.n === 'Belly Drum') && !(contrary && Object.values(mm(m.n).b || {}).some(v => v > 0)));
		const recov = moves.find(m => m.c === 'Status' && tagged(m, 'H') && m.n !== 'Rest' && m.n !== 'Wish');
		const statusMv = moves.find(m => STATUS_MOVES[m.n]);
		const protect = moves.find(m => PROTECTS.has(m.n));
		const immune = (st, m) => {
			const T = F.e.final.t;
			if (st === 'brn') return T.includes('Fire') || ['Water Veil', 'Water Bubble', 'Comatose', 'Thermal Exchange', 'Purifying Salt', 'Good as Gold', 'Magic Bounce'].includes(F.ab);
			if (st === 'par') return T.includes('Electric') || (m.n === 'Thunder Wave' && T.includes('Ground')) || ['Limber', 'Comatose', 'Purifying Salt', 'Good as Gold', 'Magic Bounce'].includes(F.ab);
			if (st === 'tox' || st === 'psn') return (T.includes('Poison') || T.includes('Steel')) && C.ab !== 'Corrosion' || ['Immunity', 'Comatose', 'Purifying Salt', 'Good as Gold', 'Magic Bounce', 'Poison Heal'].includes(F.ab);
			if (st === 'slp') return ((mm(m.n).t || '').includes('w') || /Spore|Powder/.test(m.n)) && T.includes('Grass') || ['Insomnia', 'Vital Spirit', 'Sweet Veil', 'Comatose', 'Purifying Salt', 'Good as Gold', 'Magic Bounce'].includes(F.ab);
			return false;
		};
		const acc = m => C.ab === 'No Guard' || F.ab === 'No Guard' ? 1 : !m.a ? 1 : Math.min(1, m.a / 100 * (C.ab === 'Compound Eyes' ? 1.3 : 1) * (C.ab === 'Hustle' && m.c === 'Physical' ? 0.8 : 1) * ((weather === 'Rain' || weather === 'Heavy Rain') && ['Thunder', 'Hurricane'].includes(m.n) ? 100 / m.a : 1) * (weather === 'Snow' && m.n === 'Blizzard' ? 100 / m.a : 1));
		const charge = m => tagged(m, 'J') && !powerHerb && !((weather === 'Sun' || weather === 'Harsh Sunshine') && ['Solar Beam', 'Solar Blade'].includes(m.n)) && !(m.n === 'Electro Shot' && (weather === 'Rain' || weather === 'Heavy Rain'));
		const dmgOf = m => { const d = ourDmg(C, F, m, b, status, field, fkey); if (d == null) return 0; return d * acc(m) * (charge(m) ? 0.5 : 1) * (tagged(m, 'G') ? 0.5 : 1) * (status === 'par' && C.ab !== 'Quick Feet' ? 0.75 : 1); };
		const T = P.types || C.entry.final.t;
		const usImmune = st => st === 'brn' ? T.includes('Fire') || ['Water Veil', 'Water Bubble', 'Comatose', 'Thermal Exchange', 'Purifying Salt', 'Good as Gold', 'Magic Bounce', 'Guts'].includes(C.ab) || !!C.orb
			: st === 'par' ? T.includes('Electric') || T.includes('Ground') || ['Limber', 'Comatose', 'Purifying Salt', 'Good as Gold', 'Magic Bounce'].includes(C.ab) || !!C.orb
			: st === 'tox' || st === 'psn' ? T.includes('Poison') || T.includes('Steel') || ['Immunity', 'Comatose', 'Purifying Salt', 'Good as Gold', 'Magic Bounce', 'Poison Heal'].includes(C.ab) || !!C.orb
			: st === 'slp' ? ['Insomnia', 'Vital Spirit', 'Sweet Veil', 'Comatose', 'Purifying Salt', 'Good as Gold', 'Magic Bounce'].includes(C.ab) || T.includes('Grass') : false;
		const foeBest = () => { let best = 0; for (const m of F.moves) { const d = foeDmg(C, F, m, b, fstatus, field, fkey); if (d != null) best = Math.max(best, d * (m.a ? Math.min(1, m.a / 100) : 1)); } return best * (fstatus === 'par' ? 0.75 : 1); };
		const speedOf = () => C.spe * stageMul(b.spe) * (C.ab === 'Unburden' && usedItem ? 2 : 1) * (status === 'par' && C.ab !== 'Quick Feet' ? 0.5 : 1);
		const foeSpe = () => F.spe * (fstatus === 'par' ? 0.5 : 1);
		let first = '';
		if (init && init.preHit) { // it switched in on their attack: takes that hit first
			let d = foeBest();
			if (sashUs && us >= 1 && d >= 1) { d = us - 0.01; sashUs = false; }
			us -= d;
			if (us <= 0) return { score: 0, us: 0, them, b: { ...b }, status, usedItem, note: '' };
		}
		for (let t = 1; t <= W.turns; t++) {
			const hit = foeBest();
			// our choice
			let act = null, best = null, bestD = 0;
			for (const m of attacks) { const d = dmgOf(m); const pr = mm(m.n).p || 0; const score = d + (d >= them ? 1 + pr : 0); if (!best || score > bestD) { best = m; bestD = score; } }
			const killNow = best && dmgOf(best) >= them;
			const weFirst = m => (mm(m ? m.n : '').p || 0) > 0 || speedOf() > foeSpe();
			const prioKill = attacks.find(m => (mm(m.n).p || 0) > 0 && dmgOf(m) >= them);
			if (prioKill && !weFirst(best)) act = prioKill;
			else if (killNow) act = best;
			else if (policy === 'protect' && protect && !protectedLast && (C.ab === 'Speed Boost' || C.ab === 'Moody' || C.ab === 'Poison Heal' && status || ftox)) act = protect;
			else if (policy === 'status' && statusMv && !fstatus && !sleep && !immune(STATUS_MOVES[statusMv.n], statusMv)) act = statusMv;
			else if (policy === 'setup' && setupsAvail.length && setups < (setupsAvail.some(m => m.n === 'Belly Drum' || m.n === 'Shell Smash') ? 1 : W.setupMax) && us - hit * (weFirst(null) ? 1 : 2) > W.setupMargin) act = setupsAvail[0];
			// heal before it's in range of the next hit (a faster foe hits first, so two hits)
			else if (recov && hit < 0.48 && us < 1 && us <= (weFirst(recov) ? hit + 0.04 : 2 * hit + 0.02) + (W.healPad || 0)) act = recov;
			else act = best || recov || statusMv || moves[0];
			if (!act) break;
			if (t === 1) first = act.n;
			protectedLast = PROTECTS.has(act.n);
			const ourTurn = () => {
				if (act.c !== 'Status') {
					const d = dmgOf(act);
					let dealt = Math.min(them, d);
					if (sashThem && them >= 1 && d >= 1) { dealt = them - 0.01; sashThem = false; }
					them -= dealt;
					const rc = RECOIL[act.n];
					if (rc && !['Rock Head', 'Magic Guard'].includes(C.ab)) us -= dealt * rc;
					if (HALF_HP_COST.has(act.n) && C.ab !== 'Magic Guard') us -= 0.5;
					if (C.item === 'Life Orb' && C.ab !== 'Magic Guard' && !(C.ab === 'Sheer Force' && tagged(act, 'e'))) us -= 0.1;
					if (SELF_DROP[act.n]) boost(SELF_DROP[act.n]);
					else if (tagged(act, 'N') && !SELF_DROP[act.n]) boost(act.c === 'Physical' ? { atk: -1 } : { spa: -1 });
					if (SELF_UP[act.n]) boost(SELF_UP[act.n]);
					if (tagged(act, 'D')) us = Math.min(1, us + dealt * 0.5 * 0.7);
					if (act.n === 'Acrobatics' && !C.item) { /* full power already in the calc (no item) */ }
				} else if (PROTECTS.has(act.n)) { /* blocks their hit below */ }
				else if (act.n === 'Belly Drum') { if (us > 0.5) { us -= 0.5; b.atk = 6; if (C.item === 'Sitrus Berry') { us += 0.25; usedItem = true; } } }
				else if (mm(act.n).b) { boost(mm(act.n).b); setups++; if (act.n === 'Clangorous Soul') us -= 0.33; }
				else if (tagged(act, 'H')) us = Math.min(1, us + 0.5);
				else if (STATUS_MOVES[act.n]) { const st = STATUS_MOVES[act.n]; if (!immune(st, act)) { if (st === 'slp') sleep = 2; else fstatus = st; } }
			};
			const theirTurn = () => {
				if (sleep > 0) { sleep--; return; }
				if (PROTECTS.has(act.n)) return;
				// their status move first, when it's worth more than chip damage
				if (F.statusMove && !fstatusUsed && !status && !usleep) { const st = STATUS_MOVES[F.statusMove.n]; if (!usImmune(st) && foeBest() < 0.4) { fstatusUsed = true; if (st === 'slp') usleep = 2; else status = st; return; } }
				if (F.heal && them <= 0.5 && them > 0 && fheals < 3) { const ours = best ? dmgOf(best) : 0; if (ours < 0.5) { them = Math.min(1, them + 0.5); fheals++; return; } }
				let d = foeBest();
				if (sashUs && us >= 1 && d >= 1) { d = us - 0.01; sashUs = false; }
				us -= d;
				if (F.lifeOrb && d > 0) them -= 0.1;
				if (C.item === 'Sitrus Berry' && !usedItem && us > 0 && us <= 0.5) { us += 0.25; usedItem = true; }
			};
			// their priority move finishes us before we move
			const fp = F.prio && (mm(act.n).p || 0) <= (mm(F.prio.n).p || 0) ? foeDmg(C, F, F.prio, b, fstatus, field, fkey) : null;
			if (fp != null && fp >= us && sleep <= 0 && !PROTECTS.has(act.n)) { us -= fp; break; }
			if (usleep > 0) { const real = act; act = { n: '(asleep)', c: 'Status' }; usleep--; theirTurn(); act = real; if (us <= 0) break; }
			else if (weFirst(act)) { ourTurn(); if (them <= 0) break; theirTurn(); }
			else { theirTurn(); if (us <= 0) break; ourTurn(); if (them <= 0) break; }
			if (us <= 0) break;
			// end of turn
			if (C.orb && !status) status = C.orb;
			if (status === 'tox') { tox++; if (C.ab === 'Poison Heal') us = Math.min(1, us + 0.125); else if (C.ab !== 'Magic Guard') us -= tox / 16; }
			else if (status === 'brn' && C.ab !== 'Magic Guard') us -= 1 / 16;
			if (C.item === 'Leftovers' || C.item === 'Black Sludge' && P.types.includes('Poison')) us = Math.min(1, us + 1 / 16);
			if (C.ab === 'Speed Boost') boost({ spe: 1 });
			if (fstatus === 'tox') { ftox++; if (F.ab !== 'Magic Guard') them -= ftox / 16; } else if ((fstatus === 'brn' || fstatus === 'psn') && F.ab !== 'Magic Guard') them -= 1 / 16;
			if (F.lefties && them > 0) them = Math.min(1, them + 1 / 16);
			if (them <= 0 || us <= 0) break;
		}
		const win = them <= 0 && us > 0;
		const score = win ? 1 + W.winHp * Math.max(0, us) : us > 0 && them > 0 ? W.drawChip * (1 - them) + W.drawHp * us : W.loseChip * (1 - Math.max(0, them));
		return { score, us: Math.max(0, us), them: Math.max(0, them), b: { ...b }, status, usedItem, note: win ? `beats ${F.n} 1v1${first && setupsAvail.some(m => m.n === first) ? ` (after ${first})` : ''}` : '' };
	}
	function matchup(C, F) {
		let best = { score: -1, note: '' };
		for (const pol of ['attack', 'setup', 'status', 'protect']) {
			if (pol === 'setup' && !C.c.picked.some(m => m.c === 'Status' && (mm(m.n).b || m.n === 'Belly Drum'))) continue;
			if (pol === 'status' && !C.c.picked.some(m => STATUS_MOVES[m.n])) continue;
			if (pol === 'protect' && !C.c.picked.some(m => PROTECTS.has(m.n))) continue;
			const r = fight(C, F, pol);
			if (r.score > best.score) best = r;
		}
		if (W.plainMix && best.score > 0) { const plain = fight(C, F, 'attack').score; best = { ...best, score: best.score * (1 - W.plainMix) + plain * W.plainMix }; }
		return best;
	}
	const policies = C => ['attack', 'setup', 'status', 'protect'].filter(pol => pol === 'attack' || pol === 'setup' && C.c.picked.some(m => m.c === 'Status' && (mm(m.n).b || m.n === 'Belly Drum')) || pol === 'status' && C.c.picked.some(m => STATUS_MOVES[m.n]) || pol === 'protect' && C.c.picked.some(m => PROTECTS.has(m.n)));
	// a whole 6v6 as a chain of 1v1s: HP, boosts and status carry over; each side sends in its best answer to what's out
	// ours: [{ C, m: [scores vs each foe] }], foes: [F]. Returns the KO margin from our side (+1: we KO all, they KO none).
	function chain(ours, foes, lead) {
		const st = ours.map(() => ({ us: 1, b: null, status: null, usedItem: false })), fh = foes.map(() => 1);
		const pickOur = f => { let bi = -1, bv = -1; ours.forEach((o, i) => { if (st[i].us <= 0) return; const v = o.m[f] * (0.4 + 0.6 * st[i].us); if (v > bv) { bv = v; bi = i; } }); return bi; };
		const pickFoe = o => { let bi = -1, bv = Infinity; foes.forEach((F, k) => { if (fh[k] <= 0) return; const v = ours[o].m[k] * (0.4 + 0.6 * fh[k]); if (v < bv) { bv = v; bi = k; } }); return bi; };
		let f = lead, o = pickOur(f);
		for (let g = 0; g < 14 && o >= 0 && f >= 0; g++) {
			let best = null;
			for (const pol of policies(ours[o].C)) { const r = fight(ours[o].C, foes[f], pol, { us: st[o].us, them: fh[f], b: st[o].b, status: st[o].status, usedItem: st[o].usedItem }); if (!best || r.score > best.score) best = r; }
			st[o] = { us: best.us, b: best.b, status: best.status, usedItem: best.usedItem }; fh[f] = best.them;
			if (fh[f] > 0 && st[o].us > 0) { // nobody fell in the turn limit: whoever is lower switches out
				if (fh[f] <= st[o].us) { const n = foes.findIndex((F, k) => k !== f && fh[k] > 0); if (n < 0) break; f = n; } else { const n = pickOur(f); if (n < 0 || n === o) break; o = n; }
				continue;
			}
			if (fh[f] <= 0) f = pickFoe(o);
			if (st[o].us <= 0) o = f >= 0 ? pickOur(f) : -1;
		}
		const ourKO = foes.filter((F, k) => fh[k] <= 0).length, theirKO = st.filter(x => x.us <= 0).length;
		return (ourKO - theirKO) / foes.length + 0.1 * (st.reduce((a, x) => a + x.us, 0) / ours.length - fh.reduce((a, x) => a + x, 0) / foes.length);
	}
	function switchIn(C, F) {
		let best = 0;
		for (const pol of policies(C)) { const r = fight(C, F, pol, { us: 1, them: 1, preHit: true }); if (r.score > best) best = r.score; }
		return best;
	}
	return { matchup, chain, switchIn };
}

// ---------- team value of a set beyond 1v1s ----------
function utilityOf(c, P, ctx) {
	const ms = c.picked, has = f => ms.some(f), u = {};
	if (has(m => m.n === 'Stealth Rock')) u.rocks = 0.14;
	if (has(m => ['Spikes', 'Toxic Spikes', 'Sticky Web'].includes(m.n))) u.spikes = 0.05;
	if (!ctx.doubles && has(m => tagged(m, 'C'))) u.removal = 0.07;
	if (has(m => isPivot(m))) u.pivot = P.ab === 'Regenerator' ? 0.07 : 0.04;
	if (has(m => m.n === 'Trick Room') && ctx.trickRoom) u.tr = 0.12;
	if (ctx.doubles && has(m => m.n === 'Fake Out')) u.fakeout = 0.07;
	if (ctx.doubles && has(m => m.n === 'Tailwind')) u.tailwind = 0.08;
	if (has(m => tagged(m, 'L')) && P.ab === 'Prankster') u.screens = 0.06;
	if (has(m => m.n === 'Knock Off')) u.knock = 0.02;
	if (ctx.doubles && has(m => mm(m.n).sp)) u.spread = 0.04;
	// the drafted ability is the point: a status ability without its Orb is wasted
	const orbFor = { Guts: 'Flame Orb', 'Flare Boost': 'Flame Orb', 'Toxic Boost': 'Toxic Orb', 'Poison Heal': 'Toxic Orb', 'Quick Feet': 'Flame Orb', 'Marvel Scale': 'Flame Orb' }[P.ab];
	if (orbFor && c.item !== orbFor && !(P.ab === 'Guts' && c.item === 'Toxic Orb')) u.penalty = -0.1;
	if (P.ab === 'Magic Guard' && c.item !== 'Life Orb' && !c.picked.some(m => HALF_HP_COST.has(m.n))) u.penalty = (u.penalty || 0) - 0.03;
	return u;
}
function kitRole(c, P) {
	const ms = c.picked, has = f => ms.some(f), it = c.item || '';
	const setup = has(m => m.c === 'Status' && (mm(m.n).b || m.n === 'Belly Drum')) || P.ab === 'Contrary' && has(m => SELF_DROP[m.n]);
	const parts = [];
	if (/^Choice Scarf/.test(it)) parts.push('revenge killer (Scarf)');
	else if (/^Choice (Band|Specs)/.test(it)) parts.push('wallbreaker');
	else if (setup && ms.filter(m => m.c !== 'Status').length >= 2) parts.push('setup sweeper');
	else if (has(m => tagged(m, 'H')) && has(m => STATUS_MOVES[m.n] || tagged(m, 'K'))) parts.push('wall');
	else if (P.ab === 'Prankster' || ms.filter(m => m.c === 'Status').length >= 2) parts.push('support');
	else parts.push('attacker');
	if (has(m => tagged(m, 'K'))) parts.push('hazard setter');
	if (has(m => tagged(m, 'C'))) parts.push('hazard remover');
	if (has(m => isPivot(m))) parts.push('pivot');
	return parts.join(', ');
}

// sets that make sense as a whole: a Choice item's attacks match it, setup moves have attacks they boost
function coherent(picked, item, P, ctx) {
	const atks = picked.filter(m => m.c !== 'Status');
	const sun = ctx && ctx.weather === 'sun' || ['Drought', 'Desolate Land', 'Orichalcum Pulse'].includes(P.ab);
	// two-turn moves only when something makes them one turn
	if (picked.some(m => tagged(m, 'J') && !(item === 'Power Herb') && !(sun && ['Solar Beam', 'Solar Blade'].includes(m.n)) && !(m.n === 'Electro Shot' && ctx && ctx.weather === 'rain'))) return false;
	if (item === 'Power Herb' && !picked.some(m => tagged(m, 'J'))) return false;
	// boosting a stat and then throwing it away with a self-lowering move of the same stat
	if (P.ab !== 'Contrary') for (const m of picked) { const b = m.c === 'Status' && mm(m.n).b; if (!b) continue; for (const x of picked) { const d = SELF_DROP[x.n]; if (d && Object.keys(d).some(k => (b[k] || 0) > 0 && d[k] < 0)) return false; } }
	const phys = atks.filter(m => m.c === 'Physical' && !tagged(m, 'U') && !tagged(m, 'Y') && !tagged(m, 'Z'));
	const spec = atks.filter(m => m.c === 'Special' && !tagged(m, 'Z'));
	if (item === 'Choice Band' && (spec.length || atks.some(m => tagged(m, 'U')))) return false;
	if (item === 'Choice Specs' && phys.length) return false;
	if (/^Choice|Assault Vest/.test(item) && picked.some(m => m.c === 'Status')) return false;
	for (const m of picked) {
		const b = m.c === 'Status' && mm(m.n).b;
		if (!b || P.ab === 'Contrary') continue;
		const up = k => (b[k] || 0) > 0;
		if (up('atk') && !up('spa') && !phys.length && !atks.some(x => tagged(x, 'U') || ['Stored Power', 'Power Trip'].includes(x.n))) return false;
		if (up('spa') && !up('atk') && !spec.length && !atks.some(x => ['Stored Power', 'Power Trip'].includes(x.n))) return false;
		if ((up('def') || up('spd')) && !up('atk') && !up('spa') && !up('spe') && !picked.some(x => tagged(x, 'H') || tagged(x, 'U') || ['Stored Power', 'Power Trip'].includes(x.n))) return false;
	}
	// one main side unless it's a real mixed attacker
	const mixedOk = Math.min(P.atk, P.spa) >= 0.85 * Math.max(P.atk, P.spa);
	if (!mixedOk && phys.length && spec.length && (P.atk >= P.spa ? spec.length : phys.length) > 1) return false;
	return true;
}
// sanity rules on top of coherent(), from the ✨ Recommend audit (tools/build-audit.js + build-check.js): the 1v1 fights
// that tune a set always start at full HP against one foe, so on their own they let through sets that only work there
// (Focus Sash on a wall, Choice Specs on a Bold spread, two attacks of one type, no same-type attack at all)
const DUP_OK = new Set(['Freeze-Dry', 'Knock Off', 'Rapid Spin', 'Mortal Spin', 'Body Press', 'Foul Play', 'Sucker Punch', 'Scald', 'Final Gambit']);
const SANE_ORB = new Set(['Guts', 'Toxic Boost', 'Flare Boost', 'Quick Feet', 'Marvel Scale', 'Poison Heal', 'Magic Guard']);
function offSide(m) { return tagged(m, 'U') || tagged(m, 'Y') || tagged(m, 'Z') || isPivot(m) || DUP_OK.has(m.n) || (mm(m.n).p || 0) > 0; }
function sane(picked, item, P, pool, ctxSun) {
	if (!REC_W.sane) return true;
	const atks = picked.filter(m => m.c !== 'Status');
	const name = (P.entry && P.entry.final && P.entry.final.n) || '';
	// at least one attack of its own type, when it learns a real one
	const stab = m => P.types.includes(moveType(m, P)) || ALL_STAB.has(P.ab);
	if (atks.length && !atks.some(stab) && !atks.some(m => tagged(m, 'U') || tagged(m, 'Z')) && (pool || []).some(m => m.c !== 'Status' && stab(m) && (m.p || 0) >= 60 && !tagged(m, 'J'))) return false;
	// no two attacks of the same type (priority, pivots and a few utility attacks aside)
	const seen = new Set();
	for (const m of atks) { if (offSide(m) || (m.p || 0) <= 1) continue; const t = moveType(m, P); if (seen.has(t)) return false; seen.add(t); }
	// attacks off its weaker attacking stat only when the two are close
	const ratio = Math.min(P.atk, P.spa) / Math.max(1, Math.max(P.atk, P.spa));
	if (ratio < 0.75 && atks.some(m => !offSide(m) && (P.atk >= P.spa ? m.c === 'Special' : m.c === 'Physical'))) return false;
	// items
	const charge = picked.filter(m => tagged(m, 'J')).length;
	const sun = ['Drought', 'Desolate Land', 'Orichalcum Pulse'].includes(P.ab) || (ctxSun && ctxSun.weather === 'sun');
	if (picked.some(m => tagged(m, 'J') && item !== 'Power Herb' && !(sun && ['Solar Beam', 'Solar Blade'].includes(m.n)) && !['Meteor Beam', 'Electro Shot'].includes(m.n) || ['Meteor Beam', 'Electro Shot'].includes(m.n) && item !== 'Power Herb' && !(m.n === 'Electro Shot' && ctxSun && ctxSun.weather === 'rain'))) return false;
	if (item === 'Power Herb' && charge > 1) return false;
	if (item === 'Focus Sash' && P.bulk >= 85) return false;
	if (item === 'Air Balloon' && takes('Ground', P.types, P.ab) < 2) return false;
	if (item === 'Weakness Policy' && P.bulk < 85) return false;
	if (item === 'Eviolite' && !P.nfe) return false;
	if (item === 'Black Sludge' && !P.types.includes('Poison')) return false;
	if (item === 'Light Ball' && !/^Pikachu/.test(name)) return false;
	if (/^(Flame|Toxic) Orb$/.test(item) && !SANE_ORB.has(P.ab) && !picked.some(m => ['Facade', 'Psycho Shift'].includes(m.n))) return false;
	if (item === 'Life Orb' && atks.length < 2) return false;
	if (item === 'Throat Spray' && !atks.some(m => tagged(m, 's'))) return false;
	if (item === 'White Herb' && !picked.some(m => SELF_DROP[m.n] || m.n === 'Shell Smash')) return false;
	if (item === 'Sitrus Berry' && atks.length === 4 && !['Harvest', 'Gluttony', 'Cheek Pouch', 'Ripen', 'Unburden'].includes(P.ab)) return false;
	const tItem = Object.entries(TYPE_ITEM).find(([, it]) => it === item);
	if (tItem && !atks.some(m => moveType(m, P) === tItem[0])) return false;
	return true;
}
// the spread fits the set: no nature that lowers a stat it attacks with, and power items with the attacking stat invested
function spreadOk(sp, picked, item, P) {
	if (!REC_W.sane || !sp || !sp.nature) return true;
	const n = REC_NATURE[sp.nature] || {};
	const atks = picked.filter(m => m.c !== 'Status' && !tagged(m, 'U') && !tagged(m, 'Y') && !tagged(m, 'Z') && !['Foul Play', 'Final Gambit'].includes(m.n));
	const ph = atks.filter(m => m.c === 'Physical').length, spc = atks.filter(m => m.c === 'Special').length;
	if (n.minus === 'atk' && ph) return false;
	if (n.minus === 'spa' && spc) return false;
	if (n.minus === 'spe' && item === 'Choice Scarf') return false;
	if (!ph && !spc) return true;
	const main = ph > spc ? 'atk' : spc > ph ? 'spa' : P.atk >= P.spa ? 'atk' : 'spa';
	if (/^Choice (Band|Specs)$|^Life Orb$|^Expert Belt$/.test(item) && (sp.evs[main] || 0) < 100) return false;
	if (item === 'Choice Scarf' && (sp.evs.spe || 0) < 100) return false;
	return true;
}
const REC_NATURE = { Lonely: { plus: 'atk', minus: 'def' }, Brave: { plus: 'atk', minus: 'spe' }, Adamant: { plus: 'atk', minus: 'spa' }, Naughty: { plus: 'atk', minus: 'spd' },
	Bold: { plus: 'def', minus: 'atk' }, Relaxed: { plus: 'def', minus: 'spe' }, Impish: { plus: 'def', minus: 'spa' }, Lax: { plus: 'def', minus: 'spd' },
	Timid: { plus: 'spe', minus: 'atk' }, Hasty: { plus: 'spe', minus: 'def' }, Jolly: { plus: 'spe', minus: 'spa' }, Naive: { plus: 'spe', minus: 'spd' },
	Modest: { plus: 'spa', minus: 'atk' }, Mild: { plus: 'spa', minus: 'def' }, Quiet: { plus: 'spa', minus: 'spe' }, Rash: { plus: 'spa', minus: 'spd' },
	Calm: { plus: 'spd', minus: 'atk' }, Gentle: { plus: 'spd', minus: 'def' }, Sassy: { plus: 'spd', minus: 'spe' }, Careful: { plus: 'spd', minus: 'spa' } };
// team scoring weights (tuned on simulated battles: tools/rec-eval.js)
// their sets, as ✨ Recommend (the rules) would build them from their side
function predictOpp(entries) {
	const saveB = BUILD;
	try {
		BUILD = { seat: 1 - saveB.seat, team: entries, sets: entries.map(e => ({ item: '', moves: ['', '', '', ''], nature: 'Serious', level: 50, tera: e.final.t[0], evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }, ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 } })) };
		const r = recommendClassic();
		return entries.map((e, i) => r.sets[i]);
	} catch (e) { return null; } finally { BUILD = saveB; }
}
// spread options to try: the rules' own, plus the classic shapes
function spreadOptions(P, picked, ctx, item) {
	const base = spreadFor(P, picked, ctx, item);
	const ph = picked.filter(m => m.c === 'Physical' && !tagged(m, 'U')).length, sp = picked.filter(m => m.c === 'Special').length;
	const phys = ph > sp || ph === sp && P.atk >= P.spa, a = phys ? 'atk' : 'spa', A = phys ? 'Atk' : 'SpA';
	const ivs = { ...base.ivs };
	const mk = (evs, nature, label) => ({ evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0, ...evs }, ivs, nature, label });
	return [base,
		mk({ [a]: 252, spe: 252, hp: 4 }, phys ? 'Jolly' : 'Timid', `Fast attacker: ${A} 252, Spe 252 (${phys ? 'Jolly' : 'Timid'})`),
		mk({ [a]: 252, spe: 252, hp: 4 }, phys ? 'Adamant' : 'Modest', `All-out attacker: ${A} 252 (${phys ? 'Adamant' : 'Modest'}), Spe 252`),
		mk({ [a]: 252, hp: 252, spd: 4 }, phys ? 'Adamant' : 'Modest', `Bulky attacker: HP 252, ${A} 252 (${phys ? 'Adamant' : 'Modest'})`),
		mk({ hp: 252, def: 252, spd: 4 }, phys ? 'Impish' : 'Bold', `Physically bulky: HP 252, Def 252 (${phys ? 'Impish' : 'Bold'})`),
		mk({ hp: 252, spd: 252, def: 4 }, phys ? 'Careful' : 'Calm', `Specially bulky: HP 252, SpD 252 (${phys ? 'Careful' : 'Calm'})`),
	];
}
const HC_ITEMS = ['Life Orb', 'Leftovers', 'Choice Scarf', 'Choice Band', 'Choice Specs', 'Focus Sash', 'Assault Vest', 'Expert Belt', 'Sitrus Berry', 'Heavy-Duty Boots', 'Rocky Helmet', 'Weakness Policy', 'Lum Berry', 'Black Sludge', 'Flame Orb', 'Toxic Orb', 'Eviolite', 'Loaded Dice', 'White Herb', 'Power Herb', 'Throat Spray'];
// ---------- the search ----------
// last resort, whatever path made the sets: a Pokémon never comes back with no moves (Unown: Hidden Power is all it has)
function fillEmptyMoves(r) {
	if (!r || !r.sets) return r;
	for (const i of Object.keys(r.sets)) {
		const s = r.sets[i], e = BUILD.team[i];
		if (!s || !e || (s.moves || []).some(m => m && String(m).trim())) continue;
		const ls = slotListsFor(e), learn = learnSet(e);
		const atk = BD.moves.filter(m => learn.has(m.n) && m.c !== 'Status').sort((a, b) => (b.p || 0) - (a.p || 0));
		const st = BD.moves.filter(m => learn.has(m.n) && m.c === 'Status');
		const picked = [...atk, ...st].slice(0, 4);
		if (!picked.length) continue;
		const moves = ls ? toSlots(picked, ls) : picked.map(m => m.n);
		r.sets[i] = { ...s, moves: [...moves, '', '', '', ''].slice(0, 4) };
		r.why && (r.why[i] = [...(r.why[i] || []), 'Moves: everything it can learn']);
	}
	return r;
}
function recommendTeam(which) { return fillEmptyMoves(recommendTeamSets(which)); }
// hidden picks: the team builder still runs, against stand-ins: strong Pokémon this mode could have drafted, one per
// type so every kind of threat is there (nothing about their real team is used, so hidden picks stay hidden)
function blindFoes(n) {
	const all = typeof DATA !== 'undefined' && DATA && DATA.allMons;
	if (!all || !all.length) return [];
	const st = (typeof S !== 'undefined' && S.settings) || {}, mode = st.mode || 'standard';
	const mine = new Set((BUILD.team || []).map(e => e.final && e.final.n));
	const ok = p => {
		if (!p.st || !p.t || mine.has(p.n) || /^(Pikachu-|Genesect-|Arceus-|Silvally-)/.test(p.n)) return false;
		if (mode === 'legendary') return !p.m && !p.x && /[LM]/.test(p.tag || '') && !(p.e || []).length;
		if (mode === 'mega') return !!p.m;
		if ((p.e || []).length || p.x) return false; // fully evolved (what players bring), no Gigantamax
		if (p.m) return mode !== 'megastone' && !!st.megas;
		const tag = p.tag || '';
		return (st.legendary || !tag.includes('L')) && (st.mythical || !tag.includes('M')) && (st.ultraBeasts || !tag.includes('U')) && (st.paradox || !tag.includes('P'));
	};
	const bst = p => p.st.reduce((a, x) => a + x, 0);
	const pool = all.filter(ok).sort((a, b) => bst(b) - bst(a));
	const out = [], seen = new Set();
	for (const t of R_TYPES) { const p = pool.find(x => x.t.includes(t) && !seen.has(x.n)); if (p) { seen.add(p.n); out.push(p); } }
	return out.sort((a, b) => bst(b) - bst(a)).slice(0, n).map(p => ({ mon: p, final: p, ability: { n: (p.a || [])[0] || '', d: '' }, standIn: true }));
}
function recommendTeamSets(which) {
	const opp = typeof S !== 'undefined' && S.players[1 - BUILD.seat];
	const oppEntries = opp ? (opp.team || []).filter(e => e.final && e.final.st && !e.hidden) : [];
	// the proven-sets library replaces the rules' sets only when the search can't run (their team isn't known yet):
	// tested in simulated battles, it helps the rules (+2.5%) but not the search
	const ready = searchReady({ oppEntries });
	REC_LIB_RULES = !ready;
	let base;
	try { base = recommendClassic(which); } finally { REC_LIB_RULES = false; }
	const I = base._in;
	I.ctx.oppEntries = oppEntries;
	if (!oppEntries.length && recW().blind && S.settings.mode !== 'fusion') { const st = blindFoes(recW().blind); if (st.length) { I.ctx.oppEntries = st; I.ctx.blind = true; } }
	if (searchReady(I.ctx) && recW().predict) I.ctx.oppSets = predictOpp(I.ctx.oppEntries);
	if (!searchReady(I.ctx)) return base;
	try { const r = searchTeam(base, I); if (I.ctx.blind && r !== base) r.blind = true; return r; } catch (e) { if (typeof console !== 'undefined') console.error('✨ search failed, rules only:', e, e.stack); return base; }
}
// ---------- team builder: the team as one unit (the Bo3 draft: 7 drafted, 6 brought, the loser of a game bans one) ----------
// Each set is still chosen in fights against their team, but the whole team is scored together: shared weaknesses,
// what nobody resists, their Pokémon nobody hits, the roles a team needs (hazards, removal, speed control, an answer to
// set-up, a pivot, recovery), and game plans that work (weather setter + users, Trick Room on slow teams). With 7, it
// scores game 1's six and every "one of the six banned, the 7th comes in" team, the likelier bans counting more.
const TB_ANTI = new Set(['Haze', 'Clear Smog', 'Whirlwind', 'Roar', 'Dragon Tail', 'Circle Throw', 'Encore', 'Perish Song', 'Yawn', 'Taunt', 'Spectral Thief']);
const TB_REMOVE = new Set(['Defog', 'Rapid Spin', 'Mortal Spin', 'Tidy Up', 'Court Change']);
const TB_HAZ = new Set(['Stealth Rock', 'Spikes', 'Toxic Spikes', 'Sticky Web', 'Stone Axe', 'Ceaseless Edge']);
const TB_SPEED = new Set(['Thunder Wave', 'Icy Wind', 'Electroweb', 'Trick Room', 'Tailwind', 'Sticky Web', 'Glare', 'Nuzzle']);
const TB_WMOVE = { 'Sunny Day': 'sun', 'Rain Dance': 'rain', Sandstorm: 'sand', Snowscape: 'snow', 'Chilly Reception': 'snow' };
const TB_WUSE = { Chlorophyll: 'sun', 'Solar Power': 'sun', Protosynthesis: 'sun', 'Flower Gift': 'sun', Harvest: 'sun', 'Swift Swim': 'rain', 'Rain Dish': 'rain', Hydration: 'rain',
	'Sand Rush': 'sand', 'Sand Force': 'sand', 'Slush Rush': 'snow', 'Ice Body': 'snow' };
const TB_TEAM_MOVES = ['Haze', 'Clear Smog', 'Whirlwind', 'Roar', 'Dragon Tail', 'Encore', 'Yawn', 'Taunt', 'Defog', 'Rapid Spin', 'Mortal Spin', 'Spikes', 'Toxic Spikes', 'Sticky Web',
	'Trick Room', 'Parting Shot', 'Teleport', 'U-turn', 'Volt Switch', 'Flip Turn', 'Sunny Day', 'Rain Dance', 'Sandstorm', 'Snowscape', 'Knock Off', 'Wish'];
// Doubles: the moves a Doubles team wants someone to bring
const TB_PROTECT = new Set(['Protect', 'Detect', 'Spiky Shield', "King's Shield", 'Baneful Bunker', 'Silk Trap', 'Burning Bulwark', 'Obstruct', 'Max Guard']);
const TB_REDIRECT = new Set(['Follow Me', 'Rage Powder', 'Spotlight']);
const TB_SPEEDCTL_D = new Set(['Tailwind', 'Trick Room', 'Icy Wind', 'Electroweb', 'Thunder Wave', 'Bleakwind Storm', 'Glare', 'Nuzzle', 'Scary Face', 'String Shot', 'Bulldoze', 'Rock Tomb', 'Low Sweep']);
const TB_ANTI_D = new Set(['Taunt', 'Encore', 'Haze', 'Clear Smog', 'Perish Song', 'Roar', 'Whirlwind', 'Spore', 'Yawn', 'Imprison', 'Disable', 'Quash']);
const TB_SUPPORT_D = ['Fake Out', 'Follow Me', 'Rage Powder', 'Tailwind', 'Icy Wind', 'Electroweb', 'Helping Hand', 'Spore', 'Wide Guard', 'Snarl', 'Trick Room', 'Pollen Puff', 'Taunt', 'Encore', 'Parting Shot', 'Life Dew'];
const TB_TEAM_MOVES_D = ['Fake Out', 'Tailwind', 'Trick Room', 'Follow Me', 'Rage Powder', 'Icy Wind', 'Electroweb', 'Thunder Wave', 'Helping Hand', 'Wide Guard', 'Snarl', 'Taunt',
	'Encore', 'Haze', 'Clear Smog', 'Spore', 'Protect', 'Detect', 'Parting Shot', 'U-turn', 'Volt Switch', 'Sunny Day', 'Rain Dance', 'Sandstorm', 'Snowscape', 'Heat Wave', 'Rock Slide',
	'Dazzling Gleam', 'Hyper Voice', 'Muddy Water', 'Make It Rain', 'Bleakwind Storm', 'Breaking Swipe', 'Struggle Bug', 'Pollen Puff', 'Life Dew', 'Coaching', 'Ally Switch'];
function tbFeat(c, P) { // what the team needs to know about one set (cached per moves + item)
	const k = c.picked.map(m => m.n).join('/') + '|' + (c.item || '');
	if (c._tfk === k) return c._tf;
	const ms = c.picked, has = n => ms.some(m => m.n === n), it = c.item || '';
	const atk = ms.filter(m => m.c !== 'Status' && (m.p || 0) > 1);
	const f = {
		def: R_TYPES.map(t => t === 'Ground' && it === 'Air Balloon' ? 0 : takes(t, P.types, P.ab)),
		atkTypes: [...new Set(atk.map(m => moveType(m, P)))],
		phys: atk.some(m => m.c === 'Physical'), spec: atk.some(m => m.c === 'Special'),
		hazard: ms.some(m => TB_HAZ.has(m.n)), rocks: has('Stealth Rock'),
		removal: ms.some(m => TB_REMOVE.has(m.n)) || P.ab === 'Magic Bounce',
		pivot: ms.some(m => isPivot(m)) || P.ab === 'Regenerator' || it === 'Eject Button',
		speed: it === 'Choice Scarf' || ms.some(m => (mm(m.n).p || 0) > 0 && m.c !== 'Status' && (m.p || 0) > 1) || ms.some(m => TB_SPEED.has(m.n)) || ['Speed Boost', 'Gale Wings', 'Prankster', 'Quick Draw'].includes(P.ab) || !!P.weatherSpeed,
		anti: ms.some(m => TB_ANTI.has(m.n)) || P.ab === 'Unaware',
		setup: ms.some(m => m.c === 'Status' && (mm(m.n).b || m.n === 'Belly Drum')),
		recovery: ms.some(m => tagged(m, 'H')) || P.ab === 'Regenerator',
		weatherSet: WEATHER_AB[P.ab] || ms.map(m => TB_WMOVE[m.n]).find(Boolean) || null,
		weatherUse: TB_WUSE[P.ab] || null,
		weatherNeed: it !== 'Power Herb' && ms.some(m => ['Solar Beam', 'Solar Blade'].includes(m.n)) ? 'sun' : null, // a move that needs the team's weather
		srWeak: takes('Rock', P.types, P.ab) >= 2 && it !== 'Heavy-Duty Boots' && P.ab !== 'Magic Guard',
		tr: has('Trick Room'), slow: P.st[5] <= 60, fast: P.st[5] >= 90,
		// Doubles
		fakeOut: has('Fake Out'), redirect: ms.some(m => TB_REDIRECT.has(m.n)) || ['Lightning Rod', 'Storm Drain'].includes(P.ab),
		protect: ms.some(m => TB_PROTECT.has(m.n)), locked: /^Choice /.test(it) || it === 'Assault Vest',
		tailwind: has('Tailwind'), speedCtl: ms.some(m => TB_SPEEDCTL_D.has(m.n)) || it === 'Choice Scarf' || P.ab === 'Prankster' && ms.some(m => ['Thunder Wave', 'Tailwind'].includes(m.n)),
		antiD: ms.some(m => TB_ANTI_D.has(m.n)) || P.ab === 'Unaware',
		spread: atk.some(m => mm(m.n).sp), allyHit: [...new Set(atk.filter(m => mm(m.n).sp === 2).map(m => moveType(m, P)))],
		intimidate: P.ab === 'Intimidate', telepathy: P.ab === 'Telepathy',
	};
	c._tfk = k; c._tf = f;
	return f;
}
function tbFit(Fs, foeInfo, parts, wk) { // the team as a unit (higher is better); parts: what each part added; wk: a weight per part
	if (foeInfo.doubles) return tbFitD(Fs, foeInfo, parts, wk);
	let s = 0;
	const note = (k, v) => { const c = k.split(':')[0]; if (wk && wk[c] !== undefined) v *= wk[c]; s += v; if (parts && v) parts[c] = (parts[c] || 0) + v; };
	let unres = 0;
	for (let t = 0; t < R_TYPES.length; t++) {
		let weak = 0, res = 0;
		for (const f of Fs) { const e = f.def[t]; if (e >= 2) weak++; else if (e <= 0.5) res++; }
		const wt = foeInfo.stab[t] ? 1.5 : 1; // types their team attacks with count more
		if (weak - res >= 2) note('weak:' + R_TYPES[t], -(weak - res - 1) * 0.5 * wt);
		if (weak >= 3 && !res) note('weak:' + R_TYPES[t], -0.6 * wt);
		if (!res) unres += wt;
	}
	note('unresisted', -Math.max(0, unres - 2) * 0.25);
	for (const ft of foeInfo.types) if (!Fs.some(f => f.atkTypes.some(a => effOf(a, ft.t) >= 2))) note('nohit:' + ft.n, foeInfo.blind ? -0.2 : -0.4);
	if (!Fs.some(f => f.phys) || !Fs.some(f => f.spec)) note('oneSided', -0.3);
	if (!Fs.some(f => f.hazard)) note('noHazards', -0.5);
	if (!Fs.some(f => f.speed)) note('noSpeed', -0.4);
	if (!Fs.some(f => f.anti)) note('noAnti', -0.4);
	if (!Fs.some(f => f.pivot)) note('noPivot', -0.2);
	const srw = Fs.filter(f => f.srWeak).length;
	if (srw >= 2 && !Fs.some(f => f.removal)) note('noRemoval', -0.4 * (srw - 1));
	if (Fs.filter(f => f.rocks).length >= 2) note('dupRocks', -0.4);
	if (Fs.filter(f => f.hazard).length >= 3) note('dupHazards', -0.3);
	if (Fs.filter(f => f.removal).length >= 2) note('dupRemoval', -0.2);
	if (!Fs.some(f => f.recovery) && !Fs.some(f => f.setup)) note('noRecovery', -0.3);
	// recovery and set-up when the team has a natural user for them (a bulky Pokémon that learns recovery, a strong
	// attacker that learns a set-up move): a nudge for close calls, never forced
	if (foeInfo.canRecover && !Fs.some(f => f.recovery)) note('needRecovery', -0.4);
	if (foeInfo.canSetup && !Fs.some(f => f.setup)) note('needSetup', -0.4);
	const setters = new Set(Fs.map(f => f.weatherSet).filter(Boolean));
	for (const f of Fs) if (f.weatherUse) note('weather', setters.has(f.weatherUse) ? 0.3 : -0.2);
	for (const f of Fs) if (f.weatherNeed && !setters.has(f.weatherNeed)) note('weatherNeed', -0.5);
	if (setters.size >= 2) note('twoWeathers', -0.3);
	if (Fs.some(f => f.tr)) note('trickRoom', Fs.filter(f => f.slow).length >= 3 ? 0.3 : Fs.filter(f => f.fast).length >= 4 ? -0.4 : 0);
	return s;
}
// Doubles: two on the field at once, so the team is judged on what pairs need: speed control (Tailwind, Trick Room,
// Icy Wind), Fake Out, redirection, Protect on most of the team, spread attacks, and partners that don't mind its
// Earthquake or Surf. No hazards or hazard removal (they matter little in Doubles).
function tbFitD(Fs, foeInfo, parts, wk) {
	let s = 0;
	const note = (k, v) => { const c = k.split(':')[0]; if (wk && wk[c] !== undefined) v *= wk[c]; s += v; if (parts && v) parts[c] = (parts[c] || 0) + v; };
	let unres = 0;
	for (let t = 0; t < R_TYPES.length; t++) {
		let weak = 0, res = 0;
		for (const f of Fs) { const e = f.def[t]; if (e >= 2) weak++; else if (e <= 0.5) res++; }
		const wt = foeInfo.stab[t] ? 1.5 : 1;
		if (weak - res >= 2) note('weak:' + R_TYPES[t], -(weak - res - 1) * 0.5 * wt);
		if (weak >= 3 && !res) note('weak:' + R_TYPES[t], -0.6 * wt);
		if (!res) unres += wt;
	}
	note('unresisted', -Math.max(0, unres - 2) * 0.25);
	for (const ft of foeInfo.types) if (!Fs.some(f => f.atkTypes.some(a => effOf(a, ft.t) >= 2))) note('nohit:' + ft.n, foeInfo.blind ? -0.2 : -0.4);
	if (!Fs.some(f => f.phys) || !Fs.some(f => f.spec)) note('oneSided', -0.3);
	// speed control: the biggest thing in Doubles
	if (!Fs.some(f => f.speedCtl)) note('noSpeedCtl', foeInfo.canSpeedCtl ? -0.6 : -0.3);
	else if (!Fs.some(f => f.speed)) note('noSpeed', -0.1);
	const tw = Fs.some(f => f.tailwind), tr = Fs.some(f => f.tr);
	if (tw && tr && Fs.filter(f => f.slow).length < 3) note('twAndTr', -0.25); // two speed plans pulling against each other
	if (tr) note('trickRoom', Fs.filter(f => f.slow).length >= 3 ? 0.35 : Fs.filter(f => f.fast).length >= 4 ? -0.5 : 0);
	if (tw) note('tailwind', Fs.filter(f => f.fast || !f.slow).length >= 4 ? 0.15 : 0);
	// Fake Out and redirection
	const fo = Fs.filter(f => f.fakeOut).length;
	if (!fo && foeInfo.canFakeOut) note('noFakeOut', -0.3);
	if (fo >= 3) note('dupFakeOut', -0.2 * (fo - 2));
	const rd = Fs.filter(f => f.redirect).length;
	if (rd) note('redirect', Fs.some(f => f.setup || f.tr) ? 0.3 : 0.12); // Follow Me / Rage Powder protects the partner (and lets set-up or Trick Room go up)
	if (rd >= 2) note('dupRedirect', -0.2);
	// Protect on most of the team (Choice and Assault Vest sets can't, redirectors want the hits)
	const noProt = Fs.filter(f => !f.protect && !f.locked && !f.redirect).length;
	if (noProt >= 3) note('noProtect', -(noProt - 2) * 0.15);
	const locked = Fs.filter(f => f.locked).length; // Choice and Assault Vest sets: fine for one or two, not half the team
	if (locked >= 3) note('manyLocked', -(locked - 2) * 0.25);
	const hz = Fs.filter(f => f.hazard).length; // hazards are a wasted slot in Doubles
	if (hz) note('hazardD', -0.25 * hz);
	// spread attacks, and partners that are safe from them
	const sp = Fs.filter(f => f.spread).length;
	note('spread', sp ? 0.12 * Math.min(sp, 3) : -0.3);
	for (const f of Fs) {
		if (!f.allyHit.length) continue;
		const safe = Fs.filter(g => g !== f && (g.telepathy || f.allyHit.every(t => g.def[R_TYPES.indexOf(t)] === 0))).length;
		note('allyHit', safe ? 0.12 : -0.25);
	}
	if (Fs.some(f => f.intimidate)) note('intimidate', 0.15);
	if (!Fs.some(f => f.antiD)) note('noAnti', -0.2);
	const setters = new Set(Fs.map(f => f.weatherSet).filter(Boolean));
	for (const f of Fs) if (f.weatherUse) note('weather', setters.has(f.weatherUse) ? 0.35 : -0.2);
	for (const f of Fs) if (f.weatherNeed && !setters.has(f.weatherNeed)) note('weatherNeed', -0.5);
	if (setters.size >= 2) note('twoWeathers', -0.3);
	return s;
}
function searchTeam(base, I) {
	const { plans, profiles, ctx, pools, learns, roles, itemOf, keepIdx, which, team } = I;
	const level = n => (BUILD.sets[n] && BUILD.sets[n].level) || 50;
	ctx.weatherAb = (profiles.find(P => WEATHER_AB[P.ab]) || {}).ab;
	const foes = ctx.oppEntries.map((e, k) => foeModel(e, k, 50, ctx.oppSets && ctx.oppSets[k])).filter(F => F.moves.length);
	if (!foes.length) return base;
	const sim = makeSim(ctx, 50);
	const W = recW();
	const cands = {};
	const t0 = Date.now();
	// candidates for each Pokémon we're building
	for (const i of which) {
		const P = profiles[i], entry = team[i], pool = pools[i], slotLists = slotListsFor(entry);
		const hasN = n => learns[i].has(n) && pool.some(m => m.n === n);
		const list = [], seen = new Set();
		const push = (plan, item, why, tag) => {
			if (!plan || !plan.picked || !plan.picked.length) return;
			if (slotLists && !assignable(plan.picked, slotLists)) return;
			if (tag !== 'rules' && !coherent(plan.picked, item, P, ctx)) return; // the rules' own set always stays in (so there's at least one)
			const insane = !sane(plan.picked, item, P, pool, ctx);
			if (insane && list.length) return; // the first (the rules' own set) stays in for now, so there's at least one
			const key = plan.picked.map(m => m.n).sort().join('/') + '|' + (item || '');
			if (seen.has(key)) return; seen.add(key);
			const spread = plan.smogon ? plan.spread : spreadFor(P, plan.picked, ctx, item);
			list.push({ i, P, picked: plan.picked, attacks: plan.attacks || [], moves: plan.smogon ? plan.moves : toSlots(plan.picked, slotLists), item: item || '', spread, why: [...(why ? [why] : []), ...(plan.why || [])], tag, smogon: plan.smogon, planWhy: plan.why || [], insane });
		};
		// 1) the rules' own set (Smogon's when there is one), with its item
		push(plans[i], itemOf[i] ? itemOf[i].n : '', null, 'rules');
		// 1b) the proven-sets library: sets that won the most test battles for this Pokémon with this ability
		const lib = W.library && REC_LIB && !entry.fusion && !entry.mega ? REC_LIB[`${entry.final.n}|${P.ab}`] : null;
		for (const [item, names, nature, ev, tera, wr, nb] of lib || []) {
			const picked = names.map(n => BD.moveByName.get(String(n).toLowerCase())).filter(Boolean);
			if (picked.length !== names.length || picked.some(m => !learns[i].has(m.n)) || !sane(picked, item, P, pool, ctx)) continue;
			const key = picked.map(m => m.n).sort().join('/') + '|' + (item || '');
			if (seen.has(key)) continue; seen.add(key);
			const ivs = spreadFor(P, picked, ctx, item).ivs, evs = Object.fromEntries(STAT_KEYS.map((k, j) => [k, ev[j] || 0]));
			list.push({ i, P, picked, attacks: picked.filter(m => m.c !== 'Status').map(m => ({ m, type: moveType(m, P), v: attackValue(m, P, ctx) })), moves: toSlots(picked, slotLists), item: item || '',
				spread: { evs, ivs, nature, label: `Proven spread: ${STAT_KEYS.filter((k, j) => ev[j] >= 100).map((k, j) => `${k.toUpperCase()} ${evs[k]}`).join(', ')} (${nature})` },
				why: [`Proven set: won ${wr}% of ${nb.toLocaleString()} test battles`], tag: 'library', libTera: tera, planWhy: [] });
		}
		// 2) variants and combos, each with its best items
		const r = roles[i] || {};
		const seeds = [{ why: null }, { allAttacks: true, why: null }];
		const add1 = (names, why) => { const n = names.find(hasN); if (n) seeds.push({ force: [[n, why]], why: null }); };
		for (const n of ['Swords Dance', 'Dragon Dance', 'Nasty Plot', 'Calm Mind', 'Quiver Dance', 'Bulk Up', 'Shell Smash', 'Shift Gear', 'Coil', 'Victory Dance', 'Tidy Up', 'Tail Glow', 'Agility', 'Iron Defense'].filter(hasN).slice(0, 2)) seeds.push({ force: [[n, `${n}: boosts it, then it sweeps`]], why: null });
		add1(['Recover', 'Roost', 'Slack Off', 'Soft-Boiled', 'Milk Drink', 'Shore Up', 'Strength Sap', 'Synthesis', 'Morning Sun', 'Moonlight'], 'Recovery: stays healthy');
		for (const n of ['Will-O-Wisp', 'Thunder Wave', 'Toxic', 'Spore', 'Sleep Powder', 'Glare', 'Hypnosis'].filter(hasN).slice(0, 2)) seeds.push({ force: [[n, `${n}: cripples a foe`]], why: null });
		const prio = pool.filter(m => (mm(m.n).p || 0) > 0 && m.c !== 'Status' && m.n !== 'Fake Out').sort((a, b) => attackValue(b, P, ctx) - attackValue(a, P, ctx))[0];
		if (prio) seeds.push({ force: [[prio.n, `${prio.n}: priority to finish off faster foes`]], why: null });
		const piv = pool.filter(m => isPivot(m)).sort((a, b) => (b.c !== 'Status' ? attackValue(b, P, ctx) : 20) - (a.c !== 'Status' ? attackValue(a, P, ctx) : 20))[0];
		if (piv) seeds.push({ force: [[piv.n, `${piv.n}: keeps momentum`]], why: null });
		if (!ctx.doubles) add1(['Stealth Rock', 'Spikes'], 'Hazards: chip every switch-in');
		if (W.tb && W.tbSeeds && !ctx.doubles) { // the moves a team needs, so the team can pick who brings them
			add1(['Haze', 'Whirlwind', 'Roar', 'Dragon Tail', 'Encore', 'Clear Smog', 'Yawn'], 'Stops set-up sweepers');
			add1(['Defog', 'Rapid Spin', 'Mortal Spin', 'Court Change'], 'Hazard removal for the team');
			add1(['Spikes', 'Toxic Spikes'], 'Hazards: chip every switch-in');
			const users = profiles.filter((Q, j) => j !== i && TB_WUSE[Q.ab]).map(Q => TB_WUSE[Q.ab]);
			const setterOn = new Set(profiles.map(Q => WEATHER_AB[Q.ab]).filter(Boolean));
			for (const [n, w] of Object.entries(TB_WMOVE)) if (users.includes(w) && !setterOn.has(w) && hasN(n)) { seeds.push({ force: [[n, `${n}: sets up the weather a teammate needs`]], why: null }); break; }
			if (profiles.filter(Q => Q.st[5] <= 60).length >= 3) add1(['Trick Room'], 'Trick Room: the slow team moves first');
		}
		if (W.combos) for (const sd of comboSeeds(P, hasN, pool)) seeds.push(sd);
		for (const sd of seeds) {
			// the team's planned roles (hazards, removal…) only on the plain seeds: the others explore freely
			const plain = !sd.force || !sd.force.length;
			const plan = chooseMoves(P, pool, slotLists, ctx, { ...(plain ? r : {}), allAttacks: !!sd.allAttacks, force: sd.force || [] });
			plan.P = P;
			if (sd.item !== undefined) { push(plan, sd.item, sd.why, 'combo'); continue; }
			plan.spread = spreadFor(P, plan.picked, ctx);
			const items = itemCandidates(P, plan, ctx).slice(0, W.itemsPer).map(x => x.n);
			for (const it of items) {
				// a Choice item or Assault Vest: attacks only
				if (/^Choice|Assault Vest/.test(it) && plan.picked.some(m => m.c === 'Status')) continue;
				push(plan, it, sd.why, sd.force && sd.force.length ? 'variant' : 'rules');
			}
		}
		cands[i] = list.some(c => !c.insane) ? list.filter(c => !c.insane) : list; // the rules' set goes if it failed and anything else passed
	}
	// kept Pokémon (not being rebuilt): their sets as they are
	for (const i of keepIdx) {
		const set = BUILD.sets[i], P = profiles[i];
		const picked = (set.moves || []).map(n => BD.moveByName.get(String(n).toLowerCase())).filter(Boolean);
		cands[i] = [{ i, P, picked, attacks: [], moves: set.moves, item: set.item || '', spread: { evs: set.evs, ivs: set.ivs, nature: set.nature }, why: [], tag: 'kept' }];
	}
	// score every candidate against every foe
	const members = [...which, ...keepIdx];
	for (const i of members) {
		for (const c of cands[i]) {
			const C = candModel(team[i], profiles[i], c, level(i));
			c.m = foes.map(F => { if (Date.now() - t0 > 6000) return { score: 0.3, note: '' }; const r = sim.matchup(C, F); return r; });
			c.mean = c.m.reduce((a, x) => a + x.score, 0) / foes.length + (c.tag === 'rules' ? W.rulesBonus : 0) + (c.tag === 'library' ? W.libBonus : 0);
			c.prior = setPrior(c);
			c.util = utilityOf(c, profiles[i], ctx);
		}
		cands[i].sort((a, b) => b.mean + W.learnSort * b.prior - a.mean - W.learnSort * a.prior);
		if (which.includes(i)) cands[i] = cands[i].slice(0, W.keep);
	}
	// tuning: from the best few sets, swap one move, the item or the spread at a time and keep what wins more fights
	const evalC = (i, c) => {
		const C = candModel(team[i], profiles[i], c, level(i));
		c.m = foes.map(F => sim.matchup(C, F));
		c.mean = c.m.reduce((a, x) => a + x.score, 0) / foes.length;
		c.prior = setPrior(c); c.util = utilityOf(c, profiles[i], ctx);
		return c.mean + W.hcPrior * c.prior;
	};
	// one move, the item or the spread at a time; a swap stays if value() goes up (one set's fights, or the whole team)
	const hcPools = {};
	const climb = (i, start, value, tStop, P, pool, slotLists, movePool, itemPool, startV) => {
		movePool = movePool || (hcPools[i] || {}).movePool || []; itemPool = itemPool || (hcPools[i] || {}).itemPool || [];
		if (value.team) movePool = [...new Set([...movePool, ...pool.filter(m => (ctx.doubles && W.tbD !== 0 ? TB_TEAM_MOVES_D : TB_TEAM_MOVES).includes(m.n))])]; // tuning for the team: the moves a team needs too
		let cur = start, curV = startV !== undefined ? startV : value(start);
		const tryC = c => { if (Date.now() > tStop) return false; const v = value(c); if (v > curV + 1e-4) { cur = c; curV = v; return true; } return false; };
		for (let pass = 0; pass < W.hcPasses; pass++) {
			let improved = false;
			for (let k = 0; k < cur.picked.length; k++) for (const mv of movePool) {
				if (cur.picked.includes(mv)) continue;
				const picked = cur.picked.slice(); picked[k] = mv;
				if (slotLists && !assignable(picked, slotLists)) continue;
				if (!coherent(picked, cur.item, P, ctx) || !sane(picked, cur.item, P, pool, ctx) || !spreadOk(cur.spread, picked, cur.item, P)) continue;
				if (tryC({ ...cur, picked, moves: toSlots(picked, slotLists), attacks: [], tag: 'tuned', smogon: false })) improved = true;
			}
			for (const it of itemPool) {
				if (it === cur.item || !coherent(cur.picked, it, P, ctx) || !sane(cur.picked, it, P, pool, ctx) || !spreadOk(cur.spread, cur.picked, it, P)) continue;
				if (tryC({ ...cur, item: it, tag: 'tuned', smogon: false })) improved = true;
			}
			for (const sp of spreadOptions(P, cur.picked, ctx, cur.item)) {
				if (sp.nature === cur.spread.nature && STAT_KEYS.every(k => (sp.evs[k] || 0) === (cur.spread.evs[k] || 0))) continue;
				if (!spreadOk(sp, cur.picked, cur.item, P)) continue;
				if (tryC({ ...cur, spread: sp, tag: 'tuned', smogon: false })) improved = true;
			}
			if (!improved || Date.now() > tStop) break;
		}
		return cur;
	};
	if (W.hc) {
		const tEnd = Date.now() + W.hcMs, per = W.hcMs / Math.max(1, which.length);
		for (const i of which) {
			const P = profiles[i], entry = team[i], pool = pools[i], slotLists = slotListsFor(entry), tStop = Math.min(tEnd, Date.now() + per);
			// the moves worth trying: its strongest attacks (two per type) and the useful status moves it learns
			const byType = {};
			for (const m of pool) if (m.c !== 'Status') { const v = attackValue(m, P, ctx); (byType[m.t] = byType[m.t] || []).push({ m, v }); }
			const atkPool = Object.values(byType).flatMap(l => l.sort((a, b) => b.v - a.v).slice(0, 2)).sort((a, b) => b.v - a.v).slice(0, 12).map(x => x.m);
			const stNames = ['Swords Dance', 'Dragon Dance', 'Nasty Plot', 'Calm Mind', 'Quiver Dance', 'Bulk Up', 'Shell Smash', 'Coil', 'Victory Dance', 'Tidy Up', 'Belly Drum', 'Agility', 'Iron Defense',
				'Recover', 'Roost', 'Slack Off', 'Soft-Boiled', 'Milk Drink', 'Shore Up', 'Strength Sap', 'Synthesis', 'Morning Sun', 'Moonlight', 'Will-O-Wisp', 'Thunder Wave', 'Toxic', 'Spore', 'Sleep Powder', 'Glare', 'Protect', 'Stealth Rock', 'Substitute'];
			const stPool = pool.filter(m => m.c === 'Status' && (ctx.doubles && W.tbD !== 0 ? stNames.filter(n => !TB_HAZ.has(n)).concat(TB_SUPPORT_D) : stNames).includes(m.n));
			const movePool = [...new Set([...atkPool, ...stPool])];
			const itemPool = [...new Set([...itemCandidates(P, { P, picked: cands[i][0].picked, attacks: cands[i][0].attacks || [], spread: cands[i][0].spread }, ctx).slice(0, 6).map(x => x.n), ...HC_ITEMS])].filter(n => BD.itemByName.get(n.toLowerCase()));
			const starts = cands[i].slice(0, W.hcStarts);
			for (const start of starts) {
				if (Date.now() > tStop) break;
				const cur = climb(i, start, c => evalC(i, c), tStop, P, pool, slotLists, movePool, itemPool, start.mean + W.hcPrior * start.prior);
				if (cur !== start) {
					const removed = start.picked.filter(m => !cur.picked.includes(m)).map(m => m.n);
					cur.why = [ctx.blind ? 'Tuned: move, item and spread swaps tested in fights against strong Pokémon from this mode' : 'Tuned: move, item and spread swaps tested in fights against their team', ...cur.why.filter(w => w && !removed.some(n => w.includes(n)))];
					cands[i].push(cur);
				}
			}
			hcPools[i] = { movePool, itemPool };
			cands[i].sort((a, b) => b.mean + W.learnSort * b.prior - a.mean - W.learnSort * a.prior);
			cands[i] = cands[i].filter((c, k, a) => a.findIndex(x => x.item === c.item && x.picked.map(m => m.n).sort().join() === c.picked.map(m => m.n).sort().join() && x.spread.nature === c.spread.nature) === k).slice(0, W.keep);
		}
	}
	// switching in: how it does after taking their hit on the way in
	if (W.swMix) for (const i of members) for (const c of cands[i]) { const C = candModel(team[i], profiles[i], c, level(i)); c.sw = foes.map(F => sim.switchIn(C, F)); }
	if (typeof globalThis !== 'undefined' && globalThis.__recExport) globalThis.__recExport({ cands, foes, members, which });
	// the team: every foe answered (and ideally twice), plus roles nobody else covers
	const REC_MOVES = ['Recover', 'Roost', 'Slack Off', 'Soft-Boiled', 'Milk Drink', 'Shore Up', 'Strength Sap', 'Synthesis', 'Morning Sun', 'Moonlight', 'Wish'];
	const SETUP_MOVES = ['Swords Dance', 'Dragon Dance', 'Nasty Plot', 'Calm Mind', 'Quiver Dance', 'Bulk Up', 'Shell Smash', 'Shift Gear', 'Coil', 'Victory Dance', 'Tail Glow', 'Agility', 'Belly Drum'];
	const foeInfo = { stab: R_TYPES.map(t => ctx.oppEntries.some(e => e.final.t.slice(0, 2).includes(t))), types: ctx.oppEntries.map(e => ({ n: e.final.n, t: e.final.t.slice(0, 2) })),
		canRecover: members.some(i => profiles[i].bulk >= 90 && REC_MOVES.some(n => learns[i] && learns[i].has(n))) || members.some(i => profiles[i].ab === 'Regenerator'),
		canSetup: members.some(i => profiles[i].off >= 100 && SETUP_MOVES.some(n => learns[i] && learns[i].has(n))),
		doubles: !!ctx.doubles && W.tbD !== 0, blind: !!ctx.blind,
		canFakeOut: members.some(i => learns[i] && learns[i].has('Fake Out')),
		canSpeedCtl: members.some(i => learns[i] && [...TB_SPEEDCTL_D].some(n => learns[i].has(n))) };
	const teamScore = (pick, G = members) => {
		let s = 0;
		for (let f = 0; f < foes.length; f++) {
			const sc = G.map(i => W.swMix && pick[i].sw ? Math.max(pick[i].m[f].score * (1 - W.swMix) + pick[i].sw[f] * W.swMix, 0) : pick[i].m[f].score).sort((a, b) => b - a);
			s += Math.min(sc[0] || 0, W.cap1) + W.second * Math.min(sc[1] || 0, W.cap2);
		}
		s /= foes.length;
		s += W.mean * G.reduce((a, i) => a + pick[i].mean, 0) / G.length;
		const u = {};
		let pen = 0;
		for (const i of G) for (const [k, v] of Object.entries(pick[i].util)) { if (v < 0) { pen += v; continue; } u[k] = Math.max(u[k] || 0, v) + (u[k] ? v * 0.15 : 0); }
		s += pen;
		s += W.uScale * Object.values(u).reduce((a, v) => a + v, 0);
		if (W.learn) s += W.learn * G.reduce((a, i) => a + (pick[i].prior || 0), 0);
		if (W.tb) s += (foeInfo.doubles ? W.tbFitD : W.tbFit) * tbFit(G.map(i => tbFeat(pick[i], profiles[i])), foeInfo, null, foeInfo.doubles ? W.tbKD : W.tbK);
		for (const i of members) if (!pick[i].item && !pick[i].picked.some(m => m.n === 'Acrobatics') && pick[i].tag !== 'kept') s -= 0.05;
		// one of each item
		const items = members.map(i => pick[i].item).filter(Boolean);
		if (new Set(items).size < items.length) s -= 5;
		return s;
	};
	// with 7: game 1's best six, plus every "one of them banned, the 7th comes in" team (their likeliest bans count more)
	let plan = null;
	const total = pick => {
		if (!W.tb || members.length <= 6) return teamScore(pick);
		let best = null;
		for (const out of members) { const G = members.filter(j => j !== out); const v = teamScore(pick, G); if (!best || v > best.v) best = { v, G, out }; }
		if (members.length > 7) return best.v;
		const th = best.G.map(b => Math.exp(W.tbBanL * (pick[b].mean || 0))), z = th.reduce((a, x) => a + x, 0);
		let e = 0;
		best.G.forEach((b, k) => { e += th[k] / z * teamScore(pick, best.G.filter(j => j !== b).concat(best.out)); });
		plan = { main: best.G.slice(), flex: best.out };
		return (1 - W.tbBan) * best.v + W.tbBan * e;
	};
	const pick = {};
	const takenItems = new Set();
	for (const i of keepIdx) { pick[i] = cands[i][0]; if (pick[i].item) takenItems.add(pick[i].item); }
	for (const i of [...which].sort((a, b) => (cands[b][0] ? cands[b][0].mean : 0) - (cands[a][0] ? cands[a][0].mean : 0))) {
		pick[i] = cands[i].find(c => !c.item || !takenItems.has(c.item));
		// every build it has uses an item already taken (two Meteor Beam users both want Power Herb): keep its best build
		// with a free, safe item instead, rather than hold the same item twice
		if (!pick[i] && cands[i][0]) {
			const free = ['Leftovers', 'Sitrus Berry', 'Expert Belt', 'Life Orb', 'Lum Berry', 'Shuca Berry', 'Chesto Berry'].find(n => !takenItems.has(n));
			pick[i] = { ...cands[i][0], item: free || '' };
		}
		if (pick[i] && pick[i].item) takenItems.add(pick[i].item);
	}
	if (which.some(i => !pick[i])) return base;
	// each item once per team: a build may not take an item another Pokémon already holds
	const clash = (i, c) => !!(c && c.item) && Object.keys(pick).some(j => +j !== +i && pick[j] && pick[j].item === c.item);
	let cur = total(pick);
	for (let pass = 0; pass < 6; pass++) {
		let improved = false;
		for (const i of which) {
			for (const c of cands[i]) {
				if (c === pick[i] || clash(i, c)) continue;
				const old = pick[i]; pick[i] = c;
				const sc = total(pick);
				if (sc > cur + 1e-6) { cur = sc; improved = true; } else pick[i] = old;
			}
		}
		if (!improved) break;
	}
	// tuning for the team: swap one move, the item or the spread of one Pokémon at a time, kept if the TEAM scores higher
	if (W.tb && W.tbTune && which.length > 1) {
		const tEnd = Date.now() + W.tbTuneMs, per = W.tbTuneMs / Math.max(1, which.length * W.tbTuneRounds);
		for (let round = 0; round < W.tbTuneRounds; round++) for (const i of which) {
			if (Date.now() > tEnd) break;
			const P = profiles[i], pool = pools[i], slotLists = slotListsFor(team[i]), tStop = Math.min(tEnd, Date.now() + per);
			const value = c => { evalC(i, c); if (W.swMix) { const C = candModel(team[i], profiles[i], c, level(i)); c.sw = foes.map(F => sim.switchIn(C, F)); } const o = pick[i]; pick[i] = c; const v = total(pick); pick[i] = o; return v; };
			value.team = true;
			const res = climb(i, pick[i], value, tStop, P, pool, slotLists, hcPools[i] ? null : pool.filter(m => m.c !== 'Status').slice(0, 12), hcPools[i] ? null : HC_ITEMS.filter(n => BD.itemByName.get(n.toLowerCase())));
			if (res !== pick[i] && !clash(i, res)) {
				const removed = pick[i].picked.filter(m => !res.picked.includes(m)).map(m => m.n);
				res.why = ['Tuned for the team: swaps kept when the whole team scored higher', ...res.why.filter(w => w && !/^Tuned/.test(w) && !removed.some(n => w.includes(n)))];
				pick[i] = res; cur = total(pick);
			}
		}
	}
	if (W.tb) total(pick); // the plan (game 1's six and the 7th) for the final team
	// the result, in the same shape as the rules' (Tera planned for the chosen sets)
	const chosen = {};
	for (const i of which) { const c = pick[i]; chosen[i] = { P: profiles[i], picked: c.picked, attacks: c.attacks.length ? c.attacks : c.picked.filter(m => m.c !== 'Status').map(m => ({ m, type: moveType(m, profiles[i]), v: attackValue(m, profiles[i], ctx) })), moves: c.moves, spread: c.spread, why: c.why, smogon: c.smogon }; }
	const teras = teraTeam(chosen, which, ctx, keepIdx.map(i => BUILD.sets[i].tera).filter(Boolean));
	if (W.teraFights && !ctx.noTera) for (const i of which) {
		// Tera, chosen in the fights: the type that turns the most fights around (it only Terastallizes when that helps)
		const c = pick[i], base = c.m.map(x => x.score);
		const tryTypes = [...new Set([teras[i].tera, ...profiles[i].types, ...c.picked.filter(m => m.c !== 'Status').map(m => moveType(m, profiles[i])), 'Fairy', 'Steel', 'Ghost', 'Water', 'Flying', 'Normal', 'Fire', 'Dragon', 'Ground', 'Dark', 'Grass', 'Electric', 'Poison', 'Fighting', 'Ice', 'Bug', 'Rock', 'Psychic'])].filter(Boolean);
		let bestT = teras[i].tera, bestV = -1, bestFlips = [];
		for (const t of tryTypes) {
			const C = candModel(team[i], profiles[i], c, level(i), t);
			const sc = foes.map((F, f) => Math.max(base[f], sim.matchup(C, F).score));
			const v = sc.reduce((a, x) => a + x, 0) + (t === teras[i].tera ? 0.02 : 0);
			if (v > bestV) { bestV = v; bestT = t; bestFlips = foes.filter((F, f) => base[f] < 1 && sc[f] >= 1).map(F => F.n); }
		}
		if (ctx.blind) bestFlips = []; // stand-ins: don't name Pokémon they may not have
		if (bestT !== teras[i].tera) teras[i] = { tera: bestT, why: `Tera ${bestT}: ${bestFlips.length ? `turns ${bestFlips.join(', ')} into a win` : ctx.blind ? 'helps most in the test fights' : 'helps most in the fights against their team'}` };
		else if (bestFlips.length) teras[i] = { ...teras[i], why: `${teras[i].why || `Tera ${bestT}`}${bestFlips.length ? ` (turns ${bestFlips.join(', ')} into a win)` : ''}` };
	}
	const out = { sets: {}, why: {}, searched: true, plan: plan && which.length === members.length ? plan : null };
	for (const i of which) {
		const c = pick[i], old = BUILD.sets[i];
		const answers = foes.filter((F, f) => c.m[f].score >= 1 && members.every(j => j === i || pick[j].m[f].score <= c.m[f].score)).map(F => F.n);
		const beats = foes.filter((F, f) => c.m[f].score >= 1).length;
		const itemWhy = c.item ? (itemCandidates(profiles[i], { ...chosen[i], spread: c.spread }, ctx).find(x => x.n === c.item) || { why: `${c.item}` }).why : null;
		out.sets[i] = { ...old, item: c.item || '', moves: c.moves, evs: c.spread.evs, ivs: c.spread.ivs, nature: c.spread.nature, tera: teras[i].tera, level: old.level || 50 };
		if (!(c.moves || []).some(m => m && String(m).trim()) && base.sets[i]) { out.sets[i] = base.sets[i]; out.why[i] = base.why[i]; continue; } // never hand back a set with no moves
		out.why[i] = [
			`Team role: ${kitRole(c, profiles[i])}${answers.length && !ctx.blind ? ` · the team's answer to ${answers.join(', ')}` : ''}`,
			ctx.blind ? `Wins ${beats} of ${foes.length} 1v1s against strong Pokémon from this mode (their team is hidden)` : `Wins ${beats} of ${foes.length} 1v1s against their team (damage calc)`,
			c.spread.label, ...c.why.filter((w, k, a) => w && a.indexOf(w) === k), itemWhy, teras[i].why,
		].filter(Boolean);
	}
	return out;
}
