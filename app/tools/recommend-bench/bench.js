// Usage (from this folder): git show HEAD~1:app/public/recommend.js > old.js && node bench.js old.js ../../public/recommend.js 150 11 [fusion share 0-1]
// Prints how often teams built by the new recommender beat the same teams built by the old one (50% = no change).
// Old vs new recommender: random drafts, each team built by both versions, battles with the same simple AI on
// both sides (so the sets are the only difference). Every pair of teams plays twice, swapping who gets which builder.
//   node bench.js <old recommend.js> <new recommend.js> [pairs] [seed] [fusion share 0-1]
const fs = require('fs');
const { E, C, data, recommender } = require('./env.js');
const Dex = E.Dex;
const [oldF, newF] = [process.argv[2], process.argv[3]];
const PAIRS = Number(process.argv[4] || 50);
let seed = Number(process.argv[5] || 1);
const FUSION = Number(process.argv[6] || 0.3);
const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
const pick = a => a[rnd(a.length)];
const recOld = recommender(fs.readFileSync(oldF, 'utf8')), recNew = recommender(fs.readFileSync(newF, 'utf8'));

// ---------- drafts ----------
const finals = data.pokemon.filter(m => !(m.e || []).length && !m.m && !m.x && Dex.species.get(m.n).exists && C.knows(m.n) && m.n !== 'Shedinja' && !/Arceus-|Silvally-|Ditto|Smeargle|Unown|Wobbuffet|Wynaut/.test(m.n)
	&& m.st.reduce((a, b) => a + b, 0) >= 420 && m.st.reduce((a, b) => a + b, 0) <= 620);
const abil = data.abilities;
function draft(fusion) {
	const team = [], used = new Set();
	while (team.length < 6) {
		if (!fusion) {
			const m = pick(finals); if (used.has(m.b)) continue; used.add(m.b);
			team.push({ mon: m, final: m, ability: { n: pick(m.a), d: '' } });
		} else {
			const [B, T, A] = [pick(finals), pick(finals), pick(finals)];
			if ([B, T, A].some(x => used.has(x.b)) || new Set([B.b, T.b, A.b]).size < 3) continue;
			[B, T, A].forEach(x => used.add(x.b));
			const brief = m => ({ n: m.n, s: m.s, t: m.t, st: m.st });
			team.push({ mon: brief(B), final: { ...brief(B), t: T.t.slice() }, ability: { n: pick(A.a), d: '' }, fusion: { body: B.n, type: T.n, ab: A.n, donors: [brief(B), brief(T), brief(A)] } });
		}
	}
	return team;
}
const toSim = (team, built) => team.map((e, i) => {
	const s = built[i].set;
	return { name: '', species: e.final.n, item: s.item || '', ability: e.ability.n, moves: s.moves.map(m => m.trim()).filter(Boolean), nature: s.nature,
		evs: { ...s.evs }, ivs: { ...s.ivs }, level: 50, gender: '', teraType: s.tera || e.final.t[0], ...(e.fusion ? { fusionTypes: e.final.t.slice() } : {}) };
});

// ---------- the AI (same for both sides) ----------
const W = { sunnyday: 'Sun', raindance: 'Rain', sandstorm: 'Sand', snowscape: 'Snow', desolateland: 'Harsh Sunshine', primordialsea: 'Heavy Rain' };
const TR = { electricterrain: 'Electric', grassyterrain: 'Grassy', psychicterrain: 'Psychic', mistyterrain: 'Misty' };
const opts = (p, asTera) => ({ species: p.species.name, opts: { level: p.level, ability: p.getAbility().name, item: p.getItem().name || undefined, nature: p.set.nature,
	evs: p.set.evs, ivs: p.set.ivs, boosts: { ...p.boosts }, status: p.status || undefined, curHP: p.hp,
	teraType: p.terastallized || asTera || undefined, overrides: { types: p.getTypes(true, true) } } });
// (asTera on a defender: the calc uses its Tera type for weaknesses)
function dmg(B, a, d, moveId, aTera, dTera) {
	const mv = Dex.moves.get(moveId);
	if (mv.category === 'Status') return 0;
	const field = { weather: W[B.field.weather], terrain: TR[B.field.terrain], defenderSide: { isReflect: !!d.side.sideConditions.reflect, isLightScreen: !!d.side.sideConditions.lightscreen, isAuroraVeil: !!d.side.sideConditions.auroraveil } };
	const r = C.damage(opts(a, aTera), opts(d, dTera), mv.name, field, (aTera || a.terastallized) === 'Stellar' ? { isStellarFirstUse: true } : undefined);
	if (!r) return 0;
	const acc = mv.accuracy === true ? 1 : mv.accuracy / 100;
	return (r.min + r.max) / 2 * acc / d.hp; // share of its current HP
}
const usable = p => p.moveSlots.filter(s => !s.disabled && s.pp > 0).map(s => s.id);
const speed = (B, p) => { let s = p.getStat('spe'); if (p.status === 'par') s /= 2; if (p.side.sideConditions.tailwind) s *= 2; if (B.field.pseudoWeather.trickroom) s = 10000 - s; return s; };
const best = (B, a, d, aTera) => Math.max(0, ...usable(a).map(m => dmg(B, a, d, m, aTera)));
function chooseMove(B, side) {
	const me = side.active[0], foe = side.foe.active[0];
	if (!me || !foe) return 'default';
	const req = side.activeRequest && side.activeRequest.active && side.activeRequest.active[0];
	const canTera = req && req.canTerastallize;
	const moves = usable(me);
	const foeBest = best(B, foe, me), faster = speed(B, me) > speed(B, foe);
	const score = (m, tera) => {
		const mv = Dex.moves.get(m), d = dmg(B, me, foe, m, tera);
		const first = faster || mv.priority > 0;
		let s = Math.min(d, 1.2);
		if (d >= 1 && first) s += 2; // a KO before it moves
		if (mv.category === 'Status') {
			const boosts = mv.boosts && mv.target === 'self' ? mv.boosts : mv.selfBoost && mv.selfBoost.boosts;
			if (boosts && foeBest < 0.4 && Object.entries(boosts).every(([k, v]) => v <= 0 || me.boosts[k] < 2)) s = 0.9;
			else if (mv.flags.heal && mv.target === 'self' && me.hp / me.maxhp < 0.55 && foeBest < 0.5) s = 0.85;
			else if (mv.sideCondition && ['stealthrock', 'spikes', 'toxicspikes', 'stickyweb'].includes(mv.id) && !foe.side.sideConditions[mv.sideCondition] && foeBest < 0.6) s = 0.8;
			else if (mv.status && !foe.status && foeBest < 0.6 && !(mv.status === 'par' && foe.hasType('Electric')) && !(mv.status === 'brn' && foe.hasType('Fire')) && !(['psn', 'tox'].includes(mv.status) && (foe.hasType('Poison') || foe.hasType('Steel')))) s = mv.status === 'slp' ? 1 : 0.7;
			else if (['reflect', 'lightscreen', 'auroraveil', 'tailwind', 'trickroom'].includes(mv.id) && !me.side.sideConditions[mv.id] && !B.field.pseudoWeather[mv.id] && foeBest < 0.5) s = 0.6;
			else if (mv.selfSwitch && foeBest > 0.6) s = 0.5;
			else if (['protect', 'detect'].includes(mv.id)) s = 0.05;
			else s = 0.1;
		}
		if (mv.selfSwitch && mv.category !== 'Status' && foeBest > 0.7) s += 0.2;
		return s;
	};
	// defensive Tera: their best hit would hurt a lot, and with its Tera type it wouldn't
	let defTera = false;
	if (canTera && foeBest >= 0.7) { const after = Math.max(0, ...usable(foe).map(m => dmg(B, foe, me, m, undefined, me.teraType))); if (after < foeBest * 0.5) defTera = true; }
	let top = null;
	for (const m of moves) { const s = score(m); if (!top || s > top.s) top = { m, s, tera: false }; if (canTera) { const t = score(m, me.teraType); if (t > top.s * 1.3 + 0.05) top = { m, s: t, tera: true }; } }
	// in big trouble (it would be KO'd first and can't KO): switch to a teammate that takes the hit well
	if (foeBest >= 1 && !faster && top.s < 2 && !me.volatiles.trapped && !me.side.lastSwitchTurn) {
		const sw = switchTarget(B, side, foe);
		if (sw && sw.score > 0.4) { me.side.lastSwitchTurn = B.turn; return `switch ${sw.slot}`; }
	}
	me.side.lastSwitchTurn = 0;
	if (!top) return 'default';
	const slot = me.moveSlots.findIndex(s => s.id === top.m) + 1;
	return `move ${slot}${top.tera || defTera ? ' terastallize' : ''}`;
}
function switchTarget(B, side, foe) {
	let bestS = null;
	side.pokemon.forEach((p, i) => {
		if (p.isActive || p.fainted || !foe) return;
		const taken = best(B, foe, p), given = best(B, p, foe);
		const s = (1 - Math.min(taken, 1)) + Math.min(given, 1) * 0.8;
		if (!bestS || s > bestS.score) bestS = { slot: i + 1, score: s };
	});
	return bestS;
}
function battle(teamA, teamB, s) {
	const b = new E.DraftBattle({ p1: { name: 'A', team: teamA }, p2: { name: 'B', team: teamB }, seed: [s, s * 7 % 65536, 3, 4] });
	const B = b.battle;
	b.choose('p1', 'team 123456'); b.choose('p2', 'team 123456');
	for (let turn = 0; turn < 300 && !B.ended; turn++) {
		for (const side of [B.p1, B.p2]) {
			const req = side.activeRequest;
			if (!req || req.wait) continue;
			let ch;
			if (req.forceSwitch) { const t = switchTarget(B, side, side.foe.active[0]); ch = t ? `switch ${t.slot}` : 'default'; }
			else ch = chooseMove(B, side);
			if (!b.battle[side.id].choice || !B.ended) { const err = b.choose(side.id, ch); if (err) b.choose(side.id, 'default'); }
		}
	}
	return B.winner === 'A' ? 0 : B.winner === 'B' ? 1 : -1;
}

let wNew = 0, wOld = 0, ties = 0, n = 0;
const t0 = Date.now();
for (let k = 0; k < PAIRS; k++) {
	const fusion = rnd(100) < FUSION * 100;
	const A = draft(fusion), Bt = draft(fusion);
	const AoldS = toSim(A, recOld(A, Bt)), AnewS = toSim(A, recNew(A, Bt));
	const BoldS = toSim(Bt, recOld(Bt, A)), BnewS = toSim(Bt, recNew(Bt, A));
	for (const [p1, p2, newIs] of [[AnewS, BoldS, 0], [AoldS, BnewS, 1]]) {
		for (let rep = 0; rep < 2; rep++) {
			let w; try { w = battle(p1, p2, k * 4 + rep + 1); } catch (e) { w = -1; }
			n++;
			if (w === -1) ties++; else if (w === newIs) wNew++; else wOld++;
		}
	}
}
console.log(`new ${wNew} · old ${wOld} · unfinished ${ties} of ${n} battles → new wins ${(wNew / Math.max(1, wNew + wOld) * 100).toFixed(1)}%  (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
