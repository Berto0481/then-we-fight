// ✨ Recommend, measured: random drafts, both teams built by the old rules (recommendClassic) and by the new search
// (recommendTeam), then real battles in the simulator (the site's battle engine), old-built vs new-built, both ways
// round, with the same simple battle AI on both sides.
//   node tools/rec-eval.js [drafts=30] [mode=standard|random] [seed=1]
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
const PUB = path.join(__dirname, '../public/');
const J = f => JSON.parse(fs.readFileSync(PUB + 'data/' + f + '.json', 'utf8'));
const data = { pokemon: J('pokemon'), moves: J('moves'), items: J('items'), learnsets: J('learnsets'), recommend: J('recommend'), abilities: J('abilities') };
const N = Number(process.argv[2] || 30), MODE = process.argv[3] || 'standard';
let seed = Number(process.argv[4] || 1);
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pickN = (arr, n) => { const a = arr.slice(), out = []; while (out.length < n && a.length) out.push(a.splice(Math.floor(rnd() * a.length), 1)[0]); return out; };

const ctx = { console, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, __d: data, Math, Date, JSON };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(PUB + 'battle/calc.js', 'utf8'), ctx);
vm.runInContext(fs.readFileSync(PUB + 'battle/battle-engine.js', 'utf8'), ctx);
if (process.env.RECW) ctx.__recW = JSON.parse(process.env.RECW);
vm.runInContext(fs.readFileSync(PUB + 'builder.js', 'utf8'), ctx);
vm.runInContext(fs.readFileSync(PUB + 'recommend.js', 'utf8'), ctx);
vm.runInContext(`BD = { moves: __d.moves, items: __d.items, learn: __d.learnsets, moveByName: new Map(__d.moves.map(m => [m.n.toLowerCase(), m])), itemByName: new Map(__d.items.map(i => [i.n.toLowerCase(), i])) };
	REC = { meta: __d.recommend.meta, sets: __d.recommend.sets, nfe: new Set(__d.recommend.nfe) };`, ctx);

// ---- drafts
const POOL = data.pokemon.filter(p => !p.m && !p.x && !(p.v || []).length && !(p.e || []).length && !/[LMUP]/.test(p.tag || '') && !/-(Totem|Gmax)/.test(p.n) && data.learnsets.by[p.s] !== undefined);
const ABIL = data.abilities.map(a => a.n).filter(n => !['Wonder Guard', 'Imposter', 'Truant', 'Slow Start', 'Defeatist', 'Comatose', 'Shadow Tag', 'Arena Trap', 'Moody', 'Huge Power', 'Pure Power', 'Power Construct', 'Shields Down', 'Zen Mode', 'Schooling', 'Disguise', 'Battle Bond', 'Stance Change', 'Multitype', 'RKS System', 'Gulp Missile', 'Ice Face', 'Hunger Switch', 'Zero to Hero', 'Commander', 'Tera Shift', 'Poison Puppeteer', 'As One (Glastrier)', 'As One (Spectrier)', 'Neutralizing Gas', 'Emergency Exit', 'Wimp Out', 'Illusion', 'Forecast', 'Flower Gift', 'Receiver', 'Power of Alchemy', 'Trace'].includes(n));
const entry = (p, ab) => ({ mon: p, final: p, ability: { n: ab, d: '' } });
function draft() {
	const mons = pickN(POOL, 12);
	const ab = p => MODE === 'random' ? ABIL[Math.floor(rnd() * ABIL.length)] : p.a[Math.floor(rnd() * p.a.length)];
	return [mons.slice(0, 6).map(p => entry(p, ab(p))), mons.slice(6).map(p => entry(p, ab(p)))];
}
function build(team, opp, fn) {
	ctx.__t = team; ctx.__o = opp;
	return vm.runInContext(`(() => {
		S = { settings: { format: 'singles' }, players: [{ team: __t }, { team: __o }] };
		BUILD = { seat: 0, team: __t, sets: __t.map(e => ({ item: '', moves: ['', '', '', ''], nature: 'Serious', level: 50, tera: e.final.t[0], evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }, ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 } })) };
		const r = ${fn}();
		return __t.map((e, i) => ({ name: '', species: e.final.n, item: r.sets[i].item || '', ability: e.ability.n, moves: r.sets[i].moves.filter(Boolean), nature: r.sets[i].nature, evs: r.sets[i].evs, ivs: r.sets[i].ivs, level: 50, gender: '' }));
	})()`, ctx);
}

// ---- the battle AI (the same for both sides): best damage, KOs first, sets up / heals / statuses when it's safe,
// switches out of a matchup it clearly loses
const toId = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const MV = new Map(data.moves.map(m => [toId(m.n), m]));
const meta = n => data.recommend.meta[n] || {};
const SETUP = new Set(['swordsdance', 'dragondance', 'nastyplot', 'calmmind', 'quiverdance', 'bulkup', 'shellsmash', 'shiftgear', 'coil', 'victorydance', 'tidyup', 'tailglow', 'agility', 'rockpolish', 'irondefense', 'cosmicpower', 'bellydrum', 'geomancy', 'curse', 'growth', 'workup', 'honeclaws']);
const HEAL = new Set(['recover', 'roost', 'slackoff', 'softboiled', 'milkdrink', 'shoreup', 'synthesis', 'morningsun', 'moonlight', 'strengthsap']);
const STATUS = { willowisp: 'brn', thunderwave: 'par', toxic: 'tox', spore: 'slp', sleeppowder: 'slp', glare: 'par', hypnosis: 'slp', yawn: 'slp' };
const HAZ = { stealthrock: 'stealthrock', spikes: 'spikes', toxicspikes: 'toxicspikes', stickyweb: 'stickyweb' };
function spec(p) {
	const set = p.set, ov = set.fusionTypes || set.megaStats ? { types: (set.fusionTypes || p.getTypes()).slice(0, 2), ...(set.megaStats ? { baseStats: Object.fromEntries(['hp', 'atk', 'def', 'spa', 'spd', 'spe'].map((k, i) => [k, set.megaStats[i]])) } : {}) } : undefined;
	return { species: p.species.name, opts: { level: p.level, ability: p.ability ? ctx.DraftBattleEngine.Dex.abilities.get(p.ability).name : undefined, item: p.item ? ctx.DraftBattleEngine.Dex.items.get(p.item).name : undefined,
		nature: set.nature, evs: set.evs, ivs: set.ivs, boosts: { ...p.boosts }, status: p.status || undefined, curHP: p.hp, ...(ov ? { overrides: ov } : {}) } };
}
function dmg(a, d, moveName, field) {
	const r = ctx.DraftCalc.damage(spec(a), spec(d), moveName, field);
	if (!r || !d.maxhp) return 0;
	const m = MV.get(toId(moveName));
	return (r.min + r.max) / 2 / d.maxhp * (m && m.a ? m.a / 100 : 1);
}
function fieldOf(battle) {
	const w = battle.field.weather, t = battle.field.terrain;
	const W = { sunnyday: 'Sun', raindance: 'Rain', sandstorm: 'Sand', snow: 'Snow', snowscape: 'Snow', desolateland: 'Harsh Sunshine', primordialsea: 'Heavy Rain', deltastream: 'Strong Winds' }[w];
	const T = { electricterrain: 'Electric', grassyterrain: 'Grassy', psychicterrain: 'Psychic', mistyterrain: 'Misty' }[t];
	return { gameType: 'Singles', weather: W, terrain: T };
}
const bestHit = (a, d, field) => Math.max(0, ...a.moveSlots.map(s => { const m = MV.get(s.id); return m && m.c !== 'Status' ? dmg(a, d, m.n, field) : 0; }));
const speedOf = p => p.getStat('spe', false, false);
function chooseMove(battle, side) {
	const me = battle[side].active[0], foe = battle[side === 'p1' ? 'p2' : 'p1'].active[0];
	const field = fieldOf(battle), req = battle[side].activeRequest;
	if (!req || !req.active) return 'default';
	const opts = req.active[0].moves.map((m, k) => ({ k: k + 1, id: m.id, disabled: m.disabled })).filter(o => !o.disabled);
	if (!opts.length) return 'move 1';
	const myHp = me.hp / me.maxhp, foeHp = foe.hp / foe.maxhp;
	const incoming = bestHit(foe, me, field);
	const faster = speedOf(me) > speedOf(foe) * (battle.field.pseudoWeather.trickroom ? -1 : 1);
	let best = null, bestV = -1;
	for (const o of opts) {
		const m = MV.get(o.id); if (!m) continue;
		let v;
		if (m.c !== 'Status') {
			const d = dmg(me, foe, m.n, field), pr = meta(m.n).p || 0;
			v = d >= foeHp && (faster || pr > 0) ? 10 + pr : d;
		} else if (SETUP.has(o.id)) {
			const total = Object.values(me.boosts).reduce((a, b) => a + Math.max(0, b), 0);
			v = myHp > 0.6 && incoming < 0.4 && total < 4 ? 0.9 - total * 0.15 : 0;
		} else if (HEAL.has(o.id)) v = myHp < 0.5 && incoming < 0.45 ? 0.85 : 0;
		else if (STATUS[o.id]) v = !foe.status && incoming < 0.5 ? (o.id === 'thunderwave' && faster ? 0.1 : 0.6) : 0;
		else if (HAZ[o.id]) v = !battle[side === 'p1' ? 'p2' : 'p1'].sideConditions[HAZ[o.id]] && incoming < 0.5 ? 0.55 : 0;
		else if (['protect', 'detect'].includes(o.id)) v = me.ability === 'speedboost' && !me.volatiles.protect && me.activeTurns === 0 ? 0.95 : 0.02;
		else v = 0.05;
		if (v > bestV) { bestV = v; best = o; }
	}
	// a matchup it clearly loses: switch to the teammate that takes the least from this foe
	if (bestV < 0.35 && incoming >= myHp && !faster && !me.trapped && req.side) {
		const sw = switchTo(battle, side, foe, field, req);
		if (sw) return sw;
	}
	return `move ${best ? best.k : 1}`;
}
function switchTo(battle, side, foe, field, req) {
	let best = null, bestV = -Infinity;
	req.side.pokemon.forEach((p, k) => {
		if (p.active || p.condition.endsWith(' fnt')) return;
		const mon = battle[side].pokemon.find(x => x.ident === p.ident || x.fullname === p.ident) || battle[side].pokemon[k];
		if (!mon || mon.fainted) return;
		const taken = bestHit(foe, mon, field), dealt = foe ? bestHit(mon, foe, field) : 0;
		const v = dealt - taken * 1.2 + mon.hp / mon.maxhp * 0.2;
		if (v > bestV) { bestV = v; best = k + 1; }
	});
	return best ? `switch ${best}` : null;
}
function play(teamA, teamB, s) {
	if (process.env.DBG) console.log(JSON.stringify(teamA).slice(0, 400));
	let winner = null;
	const bt = new ctx.DraftBattleEngine.DraftBattle({ doubles: false, seed: [s, s + 1, s + 2, s + 3], p1: { name: 'A', team: teamA }, p2: { name: 'B', team: teamB }, onEnd: () => {} });
	const B = bt.battle;
	for (let turn = 0; turn < 400 && !B.ended; turn++) {
		for (const side of ['p1', 'p2']) {
			const req = B[side].activeRequest;
			if (!req || req.wait) continue;
			let c = 'default';
			if (req.teamPreview) c = 'team 123456';
			else if (req.forceSwitch) { const foe = B[side === 'p1' ? 'p2' : 'p1'].active[0]; c = switchTo(B, side, foe, fieldOf(B), req) || 'default'; }
			else c = chooseMove(B, side);
			if (bt.choose(side, c)) bt.choose(side, 'default');
		}
	}
	return B.winner === 'A' ? 'A' : B.winner === 'B' ? 'B' : null;
}

let newWins = 0, oldWins = 0, ties = 0, msNew = 0;
for (let d = 0; d < N; d++) {
	const [A, B] = draft();
	const aOld = build(A, B, 'recommendClassic'), bOld = build(B, A, 'recommendClassic');
	const t = Date.now();
	const aNew = build(A, B, 'recommendTeam'), bNew = build(B, A, 'recommendTeam');
	msNew += Date.now() - t;
	for (const [x, y, newSide] of [[aNew, bOld, 'A'], [aOld, bNew, 'B']]) {
		for (const s of [11, 29]) {
			const w = play(x, y, d * 100 + s);
			if (!w) ties++; else if (w === newSide) newWins++; else oldWins++;
		}
	}
	process.stdout.write(`\rdraft ${d + 1}/${N}: new ${newWins} – old ${oldWins} (ties ${ties})   `);
}
console.log(`\n${MODE}: new search won ${newWins} of ${newWins + oldWins} decided battles (${Math.round(newWins / Math.max(1, newWins + oldWins) * 100)}%), ${ties} unfinished. Search time per team: ${Math.round(msNew / (2 * N))} ms`);
