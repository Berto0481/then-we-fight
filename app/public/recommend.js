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
	return REC;
}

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
	if (P.nfe) add('Eviolite', 96, 'Eviolite: not fully evolved, so its defenses get 50%');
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
function recommendTeam(which) {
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
		if (plan.smogon && plan.smogon.i) cands[i].unshift(...plan.smogon.i.filter(n => BD.itemByName.has(n.toLowerCase())).map((n, k) => ({ n, s: 90 - k, why: `${n}: from the Smogon set` })));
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
	// reasons
	const g = best.group.map(i => info[i]);
	const why = [];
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
