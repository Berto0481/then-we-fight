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

// the version being tested, and (BASE=path) another recommend.js to play against
function makeCtx(recPath, recw) {
	const c = { console, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, __d: data, Math, Date, JSON };
	vm.createContext(c);
	vm.runInContext(fs.readFileSync(PUB + 'battle/calc.js', 'utf8'), c);
	vm.runInContext(fs.readFileSync(PUB + 'battle/battle-engine.js', 'utf8'), c);
	if (recw) c.__recW = recw;
	const libFile = process.env.LIBFILE || PUB + 'data/library.json';
	if (process.env.LIBFILE !== 'none' && fs.existsSync(libFile)) c.REC_LIB = JSON.parse(fs.readFileSync(libFile, 'utf8'));
	vm.runInContext(fs.readFileSync(PUB + 'builder.js', 'utf8'), c);
	vm.runInContext(fs.readFileSync(recPath, 'utf8'), c);
	vm.runInContext(`BD = { moves: __d.moves, items: __d.items, learn: __d.learnsets, moveByName: new Map(__d.moves.map(m => [m.n.toLowerCase(), m])), itemByName: new Map(__d.items.map(i => [i.n.toLowerCase(), i])) };
		REC = { meta: __d.recommend.meta, sets: __d.recommend.sets, nfe: new Set(__d.recommend.nfe) };`, c);
	return c;
}
const ctx = makeCtx(PUB + 'recommend.js', process.env.RECW ? JSON.parse(process.env.RECW) : null);
const baseCtx = process.env.BASE ? makeCtx(process.env.BASE, process.env.BASEW ? JSON.parse(process.env.BASEW) : null) : null;

// ---- drafts
// fully evolved only, plus the few not-fully-evolved Pokémon people really use (Eviolite, Light Ball)
const NICHE = ['Chansey', 'Porygon2', 'Dusclops', 'Pikachu', 'Scyther', 'Gligar', 'Doublade', 'Rhydon', 'Piloswine', 'Magneton', 'Sneasel'];
const POOL = data.pokemon.filter(p => (NICHE.includes(p.n) || !p.m && !p.x && !(p.v || []).length && !(p.e || []).length && !/[LMUP]/.test(p.tag || '') && !/-(Totem|Gmax)/.test(p.n)) && data.learnsets.by[p.s] !== undefined);
const ABIL = data.abilities.map(a => a.n).filter(n => !['Wonder Guard', 'Imposter', 'Truant', 'Slow Start', 'Defeatist', 'Comatose', 'Shadow Tag', 'Arena Trap', 'Moody', 'Huge Power', 'Pure Power', 'Power Construct', 'Shields Down', 'Zen Mode', 'Schooling', 'Disguise', 'Battle Bond', 'Stance Change', 'Multitype', 'RKS System', 'Gulp Missile', 'Ice Face', 'Hunger Switch', 'Zero to Hero', 'Commander', 'Tera Shift', 'Poison Puppeteer', 'As One (Glastrier)', 'As One (Spectrier)', 'Neutralizing Gas', 'Emergency Exit', 'Wimp Out', 'Illusion', 'Forecast', 'Flower Gift', 'Receiver', 'Power of Alchemy', 'Trace'].includes(n));
const LEGENDS = data.pokemon.filter(p => /[LM]/.test(p.tag || '') && !p.m && !(p.e || []).length && !/-(Totem|Gmax)/.test(p.n) && !/^(Arceus|Silvally)-/.test(p.n) && data.learnsets.by[p.s] !== undefined);
const MEGAS = data.pokemon.filter(p => p.m && data.learnsets.by[p.s] !== undefined);
const entry = (p, ab) => ({ mon: p, final: p, ability: { n: ab, d: '' } });
const STONES = JSON.parse(fs.readFileSync(PUB + 'data/stones.json', 'utf8'));
const brief = m => ({ n: m.n, s: m.s, t: m.t, st: m.st });
const TN = +process.env.TEAM || 6; // team size (7: the real Bo3 draft, 6 brought and the loser of a game bans one)
function draft() {
	if (MODE === 'fusion') { // like Fusion Draft: body (stats), type, ability from three different Pokémon
		const mons = pickN(POOL, 6 * TN), out = [];
		for (let k = 0; k < 2 * TN; k++) {
			const [B, T, A] = mons.slice(k * 3, k * 3 + 3), ab = A.a[Math.floor(rnd() * A.a.length)];
			out.push({ mon: brief(B), final: { ...brief(B), t: T.t.slice() }, ability: { n: ab, d: '' }, fusion: { body: B.n, type: T.n, ab: A.n, donors: [brief(B), brief(T), brief(A)] } });
		}
		return [out.slice(0, TN), out.slice(TN)];
	}
	if (MODE === 'megastone') { // like Mega Stone Draft: a Pokémon + a unique stone, a type from each, the Mega's stat gains
		const mons = pickN(POOL, 2 * TN), stones = pickN(STONES, 2 * TN), out = [];
		mons.forEach((m, k) => {
			const s = stones[k], t1 = m.t[Math.floor(rnd() * m.t.length)], t2 = s.t[Math.floor(rnd() * s.t.length)];
			const abs = [...new Set([...m.a, ...s.a])], ab = abs[Math.floor(rnd() * abs.length)];
			const st = m.st.map((v, i) => Math.max(1, Math.min(255, v + s.d[i])));
			out.push({ mon: brief(m), final: { n: m.n, s: m.s, t: t1 === t2 ? [t1] : [t1, t2], st }, ability: { n: ab, d: '' },
				mega: { stone: s.n, mega: s.mega, from: s.b, d: s.d, types: [t1, t2], donors: [brief(m), { n: s.b, s: s.bs, t: s.bt }] } });
		});
		return [out.slice(0, TN), out.slice(TN)];
	}
	if (MODE === 'legendary') { // Legendary Draft: legendary and mythical Pokémon only, final forms, their own abilities
		const mons = pickN(LEGENDS, 2 * TN), ab = p => p.a[Math.floor(rnd() * p.a.length)];
		return [mons.slice(0, TN).map(p => entry(p, ab(p))), mons.slice(TN).map(p => entry(p, ab(p)))];
	}
	if (MODE === 'mega') { // Mega Draft: Megas and Primals only (no two of one Pokémon on a team)
		const ab = p => p.a[Math.floor(rnd() * p.a.length)], team = () => { const out = [], used = new Set(); for (const p of pickN(MEGAS, MEGAS.length)) { if (out.length >= TN) break; if (used.has(p.b)) continue; used.add(p.b); out.push(entry(p, ab(p))); } return out; };
		return [team(), team()];
	}
	if (MODE === 'generations') { // Generations Draft: each player spins a wheel of Gens 1-9, one Pokémon from each gen rolled (it leaves the wheel)
		const ab = p => p.a[Math.floor(rnd() * p.a.length)], taken = new Set();
		const team = () => pickN([1, 2, 3, 4, 5, 6, 7, 8, 9], TN).map(g => { const p = pickN(POOL.filter(x => x.g === g && !taken.has(x.n)), 1)[0]; taken.add(p.n); return entry(p, ab(p)); });
		return [team(), team()];
	}
	const mons = pickN(POOL, 2 * TN);
	const ab = p => MODE === 'random' ? ABIL[Math.floor(rnd() * ABIL.length)] : p.a[Math.floor(rnd() * p.a.length)];
	return [mons.slice(0, TN).map(p => entry(p, ab(p))), mons.slice(TN).map(p => entry(p, ab(p)))];
}
function build(team, opp, fn, c = ctx) {
	c.__t = team; c.__o = opp;
	return vm.runInContext(`(() => {
		S = { settings: { format: 'singles' }, players: [{ team: __t }, { team: __o }] };
		BUILD = { seat: 0, team: __t, sets: __t.map(e => ({ item: '', moves: ['', '', '', ''], nature: 'Serious', level: 50, tera: e.final.t[0], evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }, ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 } })) };
		const r = ${fn}(); __plan = r.plan || null;
		return __t.map((e, i) => ({ name: e.mega ? e.mega.stone : '', species: e.final.n, item: r.sets[i].item || '', ability: e.ability.n, moves: r.sets[i].moves.filter(Boolean), nature: r.sets[i].nature, evs: r.sets[i].evs, ivs: r.sets[i].ivs, level: 50, gender: '', teraType: r.sets[i].tera || e.final.t[0],
			...(e.fusion || e.mega ? { fusionTypes: e.final.t.slice() } : {}), ...(e.mega ? { megaStats: e.final.st.slice(), megaStone: e.mega.stone } : {}) }));
	})()`, c);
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
		nature: set.nature, evs: set.evs, ivs: set.ivs, boosts: { ...p.boosts }, status: p.status || undefined, curHP: p.hp, teraType: p.terastallized || (p.__teraTry ? set.teraType : undefined), ...(ov ? { overrides: ov } : {}) } };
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
let AI = 'hard'; // easy / normal / hard, like Claudio's levels; expert = the look-ahead AI (public/battle-ai.js)
let AI1 = process.env.AI1 || null, AI2 = process.env.AI2 || null; // per side (p1 = team A)
// FAIR=1: the expert plays like the live one: fresh dice in every copy, and (with FAIRG set) guesses in place of the
// other side's hidden moves, item, spread and Tera type
const FAIR = !!process.env.FAIR;
const FAIRG = {};
vm.runInContext(fs.readFileSync(PUB + 'battle-ai.js', 'utf8'), ctx);
const toVm = o => vm.runInContext('(' + JSON.stringify(o) + ')', ctx);
const fairBase = (B, side) => {
	const foe = side === 'p1' ? 'p2' : 'p1', G = FAIRG[side];
	const c = ctx.DraftBattleEngine.cloneBattle(B); c.prng = new c.prng.constructor();
	if (!G) return c;
	const info = B[foe].pokemon.map(p => { const g = G[p.set.species] || G[p.species.name]; return g ? { moves: p.baseMoveSlots.filter(m => m.used).map(m => m.move), item: !p.item, ability: true, tera: !!p.terastallized, guess: g } : null; });
	return ctx.makeExpertAI.hideUnknown(c, foe, toVm(info));
};
const EXPERT = require(PUB + 'battle-ai.js')({ clone: b => { const c = ctx.DraftBattleEngine.cloneBattle(b); if (FAIR) c.prng = new c.prng.constructor(); return c; }, dmg: (a, d, m, f) => dmg(a, d, m, f), field: b => fieldOf(b), move: id => MV.get(id) || null });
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
	if (AI === 'easy') { // Easy: rough power × type, lots of noise, status moves rarely, never switches by choice
		for (const o of opts) { const m = MV.get(o.id); if (!m) continue; const eff = m.c === 'Status' ? 0 : dmg(me, foe, m.n, field) > 0 ? 1 : 0;
			const v = m.c === 'Status' ? 0.3 * 40 * rnd() + rnd() * 20 : (m.p || 40) * eff * 0.5 + rnd() * 30; if (v > bestV) { bestV = v; best = o; } }
		return `move ${best ? best.k : 1}${req.active[0].canTerastallize && rnd() < 0.15 ? ' terastallize' : ''}`;
	}
	for (const o of opts) {
		const m = MV.get(o.id); if (!m) continue;
		let v;
		if (m.c !== 'Status') {
			const d = dmg(me, foe, m.n, field), pr = meta(m.n).p || 0;
			v = d >= foeHp && (faster || pr > 0) ? 10 + pr : d;
		} else if (SETUP.has(o.id)) {
			const total = Object.values(me.boosts).reduce((a, b) => a + Math.max(0, b), 0);
			v = myHp > 0.6 && incoming < 0.4 && total < 4 ? 0.9 - total * 0.15 : 0;
		} else if (HEAL.has(o.id)) v = myHp < 1 && incoming < 0.48 && myHp <= (faster ? incoming + 0.04 : 2 * incoming + 0.02) ? 0.85 : 0; // heal before the next hit can KO
		else if (STATUS[o.id]) v = !foe.status && incoming < 0.5 ? (o.id === 'thunderwave' && faster ? 0.1 : 0.6) : 0;
		else if (HAZ[o.id]) v = !battle[side === 'p1' ? 'p2' : 'p1'].sideConditions[HAZ[o.id]] && incoming < 0.5 ? 0.55 : 0;
		else if (['protect', 'detect'].includes(o.id)) v = me.ability === 'speedboost' && !me.volatiles.protect && me.activeTurns === 0 ? 0.95 : 0.02;
		else if (TEAM_AI) v = roleMove(o.id, battle, side, me, foe, myHp, incoming, faster);
		else v = 0.05;
		if (TEAM_AI && m.c !== 'Status' && ROLE_ATK[o.id]) v = Math.max(v, roleMove(o.id, battle, side, me, foe, myHp, incoming, faster));
		if (AI === 'normal') v = v * (0.85 + rnd() * 0.3) + rnd() * 0.08; // Normal: same ideas, noisier
		if (v > bestV) { bestV = v; best = o; }
	}
	// a matchup it clearly loses: switch to the teammate that takes the least from this foe
	if (bestV < 0.35 && incoming >= myHp && !faster && !me.trapped && req.side && (AI === 'hard' || AI === 'normal' && rnd() < 0.5)) {
		const sw = switchTo(battle, side, foe, field, req);
		if (sw) return sw;
	}
	// Tera: when it turns a hit into a KO, or saves it from a KO (Hard always, Normal half the time)
	let tera = '';
	if (req.active[0].canTerastallize && best && (AI === 'hard' || rnd() < 0.5)) {
		const m = MV.get(best.id), before = m && m.c !== 'Status' ? dmg(me, foe, m.n, field) : 0, inBefore = incoming;
		me.__teraTry = true;
		const after = m && m.c !== 'Status' ? dmg(me, foe, m.n, field) : 0, inAfter = bestHit(foe, me, field);
		me.__teraTry = false;
		if ((after >= foeHp && before < foeHp) || (inBefore >= myHp && inAfter < myHp) || (after > before * 1.3 && inAfter <= inBefore)) tera = ' terastallize';
	}
	return `move ${best ? best.k : 1}${tera}`;
}
// the team-role moves, used the way a person would (TEAM_AI, on by default; TEAM_AI=0: the old test AI, which barely
// used them): Haze/phazing against boosts, hazard removal when hazards are up, Encore after a status move, Trick Room
// when its side is slower, weather moves when the team uses the weather, Tailwind when slower
const TEAM_AI = process.env.TEAM_AI !== '0';
const ROLE_ATK = { clearsmog: 1, dragontail: 1, circlethrow: 1, rapidspin: 1, mortalspin: 1, uturn: 1, voltswitch: 1, flipturn: 1 };
const W_USERS = { sunnyday: ['chlorophyll', 'solarpower', 'protosynthesis', 'flowergift', 'harvest', 'leafguard'], raindance: ['swiftswim', 'raindish', 'hydration', 'dryskin'], sandstorm: ['sandrush', 'sandforce', 'sandveil'], snowscape: ['slushrush', 'icebody', 'snowcloak', 'iceface'] };
const W_ID = { sunnyday: 'sunnyday', raindance: 'raindance', sandstorm: 'sandstorm', snowscape: 'snowscape' };
const W_TYPE = { sunnyday: 'Fire', raindance: 'Water' };
function roleMove(id, battle, side, me, foe, myHp, incoming, faster) {
	const foeSide = battle[side === 'p1' ? 'p2' : 'p1'], mySide = battle[side];
	const foeBoost = Object.values(foe.boosts || {}).reduce((a, b) => a + Math.max(0, b), 0);
	const myHaz = ['stealthrock', 'spikes', 'toxicspikes', 'stickyweb'].filter(k => mySide.sideConditions[k]).length;
	const foeLeft = foeSide.pokemon.filter(p => !p.fainted).length, myLeft = mySide.pokemon.filter(p => !p.fainted).length;
	const foeHaz = ['stealthrock', 'spikes', 'toxicspikes'].filter(k => foeSide.sideConditions[k]).length;
	const last = foe.lastMove && MV.get(foe.lastMove.id);
	switch (id) {
		case 'haze': case 'clearsmog': return foeBoost >= 2 ? 0.7 + 0.05 * foeBoost : 0;
		case 'whirlwind': case 'roar': case 'dragontail': case 'circlethrow': return foeBoost >= 2 ? 0.72 : foeHaz && foeLeft >= 3 && incoming < 0.4 ? 0.4 : 0;
		case 'defog': return myHaz && myLeft >= 2 ? 0.45 + 0.12 * myHaz : 0;
		case 'rapidspin': case 'mortalspin': case 'tidyup': case 'courtchange': return myHaz && myLeft >= 2 ? 0.45 + 0.12 * myHaz : 0;
		case 'encore': return last && last.c === 'Status' && faster && !foe.volatiles.encore ? 0.75 : 0;
		case 'taunt': return last && last.c === 'Status' && !foe.volatiles.taunt ? 0.55 : 0;
		case 'trickroom': {
			if (battle.field.pseudoWeather.trickroom) return 0;
			const avg = s => { const a = s.pokemon.filter(p => !p.fainted); return a.reduce((x, p) => x + speedOf(p), 0) / Math.max(1, a.length); };
			return avg(mySide) < avg(foeSide) * 0.85 && myLeft >= 2 && incoming < 0.6 ? 0.8 : 0;
		}
		case 'tailwind': return !mySide.sideConditions.tailwind && !faster && myLeft >= 2 ? 0.6 : 0;
		case 'sunnyday': case 'raindance': case 'sandstorm': case 'snowscape': {
			if (battle.field.weather === W_ID[id] || (id === 'snowscape' && battle.field.weather === 'snow')) return 0;
			const team = mySide.pokemon.filter(p => !p.fainted);
			const uses = team.some(p => W_USERS[id].includes(p.ability) || (W_TYPE[id] && p !== me && p.moveSlots.some(sl => { const mv = MV.get(sl.id); return mv && mv.t === W_TYPE[id] && mv.c !== 'Status'; })) || p.moveSlots.some(sl => ['solarbeam', 'solarblade', 'weatherball'].includes(sl.id) && id === 'sunnyday'));
			return uses && incoming < 0.5 ? 0.55 : 0;
		}
		case 'partingshot': case 'teleport': case 'uturn': case 'voltswitch': case 'flipturn': return incoming >= myHp * 0.6 && myLeft >= 2 ? 0.45 : 0;
		case 'wish': return myHp < 0.7 && incoming < 0.4 ? 0.5 : 0;
		case 'substitute': return !me.volatiles.substitute && myHp > 0.5 && incoming < 0.25 ? 0.35 : 0;
		default: return 0.05;
	}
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
	const levelOf = side => (side === 'p1' ? AI1 : AI2) || AI;
	for (let turn = 0; turn < 400 && !B.ended; turn++) {
		// both sides decide from the same position, then both choices go in (nobody sees the other's choice)
		const picks = [];
		for (const side of ['p1', 'p2']) {
			const req = B[side].activeRequest;
			if (!req || req.wait) continue;
			const lvl = levelOf(side), save = AI;
			AI = lvl === 'expert' ? 'hard' : lvl;
			let c = 'default';
			if (req.teamPreview) c = 'team 123456';
			else if (lvl === "expert") { c = EXPERT.choose(FAIR ? fairBase(B, side) : B, side) || "default"; if (process.env.TRACE) { const me = B[side].active[0], foe = B[side === "p1" ? "p2" : "p1"].active[0]; console.log(`T${B.turn} ${side} ${me && me.name}(${me && Math.round(me.hp / me.maxhp * 100)}%) vs ${foe && foe.name}(${foe && Math.round(foe.hp / foe.maxhp * 100)}%): ${c} [${(me.moveSlots || []).map(m => m.id).join(",")}]`); } }
			else if (req.forceSwitch) { const foe = B[side === 'p1' ? 'p2' : 'p1'].active[0]; c = AI === 'easy' ? 'default' : switchTo(B, side, foe, fieldOf(B), req) || 'default'; }
			else c = chooseMove(B, side);
			AI = save;
			picks.push([side, c]);
		}
		if (!picks.length) break;
		for (const [side, c] of picks) if (bt.choose(side, c)) bt.choose(side, 'default');
	}
	if (process.env.TERACOUNT) global.__tera = (global.__tera || 0) + B.log.filter(l => l.startsWith("|-terastallize|")).length;
	global.__lastB = B; // the finished battle (the Bo3 tool reads its log)
	return B.winner === "A" ? "A" : B.winner === "B" ? "B" : null;
}

function hardChoice(B, side) { const req = B[side].activeRequest; const save = AI; AI = 'hard'; try { if (req.forceSwitch) { const foe = B[side === 'p1' ? 'p2' : 'p1'].active[0]; return switchTo(B, side, foe, fieldOf(B), req) || 'default'; } return chooseMove(B, side); } finally { AI = save; } }
if (process.env.LIBONLY) { module.exports = { ctx, baseCtx, makeCtx, vm, draft, build, play, hardChoice, expertChoose: (b, s) => EXPERT.choose(b, s), expertClone: b => { const c = ctx.DraftBattleEngine.cloneBattle(b); c.prng = new c.prng.constructor(); return c; }, setAI: l => { AI = l; }, setSides: (a, b) => { AI1 = a; AI2 = b; }, rnd, POOL, ABIL, data, entry, reseed: v => { seed = v; }, MODE, EXPERT: () => EXPERT, FAIRG }; return; }
if (process.env.CALIB) {
// ---- calibration: predicted 1v1 (the search's fight model) vs real 1v1 battles in the simulator
const MOVES = data.moves;
function oneVone(setA, setB, s) { return play([setA], [setB], s); }
let agree = 0, total = 0, sqErr = 0; const cats = {};
for (let d = 0; d < N; d++) {
	const [A, B] = draft();
	const aSets = build(A, B, 'recommendClassic'), bSets = build(B, A, 'recommendClassic');
	ctx.__A = A; ctx.__B = B; ctx.__aS = aSets; ctx.__bS = bSets;
	const preds = vm.runInContext(`(() => {
		S = { settings: { format: 'singles' }, players: [{ team: __A }, { team: __B }] };
		const ctx = { weather: null, terrain: null, doubles: false };
		const sim = makeSim(ctx, 50), out = [];
		__A.forEach((e, i) => {
			const P = profile(e), set = __aS[i];
			const picked = set.moves.map(n => BD.moveByName.get(n.toLowerCase())).filter(Boolean);
			const C = candModel(e, P, { picked, item: set.item, spread: { evs: set.evs, ivs: set.ivs, nature: set.nature } }, 50);
			__B.forEach((f, k) => { const F = foeModel(f, k, 50, __bS[k]); out.push({ i, k, s: F.moves.length ? sim.matchup(C, F).score : null, tags: [P.ab, set.item, picked.some(m => m.c === 'Status' && (mm(m.n).b)) ? 'setup' : '', picked.some(m => STATUS_MOVES[m.n]) ? 'status' : ''].filter(Boolean) }); });
		});
		return out;
	})()`, ctx);
	for (const p of preds) {
		if (p.s == null) continue;
		let w = 0; for (let k = 0; k < 4; k++) if (oneVone(aSets[p.i], bSets[p.k], d * 100 + k * 7 + p.i * 13 + p.k) === 'A') w++;
		const actual = w / 4, pred = p.s >= 1 ? 1 : 0;
		total++; if ((actual >= 0.5) === (pred === 1)) agree++; sqErr += (actual - (p.s >= 1 ? 1 : 0)) ** 2;
		const cat = p.s >= 1 ? 'predicted win' : 'predicted loss';
		cats[cat] = cats[cat] || { n: 0, act: 0 }; cats[cat].n++; cats[cat].act += actual;
		for (const t of ['setup', 'status']) if (p.tags.includes(t)) { const c2 = `${cat} [${t}]`; cats[c2] = cats[c2] || { n: 0, act: 0 }; cats[c2].n++; cats[c2].act += actual; }
		if (process.env.SHOW && (actual >= 0.5) !== (pred === 1)) console.log(`MISS pred ${p.s.toFixed(2)} actual ${actual}: ${A[p.i].final.n}[${A[p.i].ability.n}] @${aSets[p.i].item} ${aSets[p.i].moves.join('/')}  vs  ${B[p.k].final.n}[${B[p.k].ability.n}] @${bSets[p.k].item} ${bSets[p.k].moves.join('/')}`);
	}
}
if (process.env.CALIB) {
	console.log(`agreement ${(agree / total * 100).toFixed(1)}% of ${total} 1v1s`);
	for (const [k, v] of Object.entries(cats)) console.log(`  ${k}: ${v.n} fights, actually won ${(v.act / v.n * 100).toFixed(0)}%`);
	process.exit(0);
}
}
if (process.env.CHAINTEST) {
	// does a 6v6 chain of 1v1s predict real battle winners better than the answer-each-foe team score?
	const judge = (T1, X, T2, Y) => { ctx.__T1 = T1; ctx.__X = X; ctx.__T2 = T2; ctx.__Y = Y; return vm.runInContext(`(() => {
		S = { settings: { format: 'singles' }, players: [{ team: __T1 }, { team: __T2 }] };
		const sim = makeSim({ weather: null, terrain: null, doubles: false }, 50);
		const ours = __T1.map((e, i) => { const set = __X[i], picked = set.moves.map(n => BD.moveByName.get(n.toLowerCase())).filter(Boolean);
			return { C: candModel(e, profile(e), { picked, item: set.item, spread: { evs: set.evs, ivs: set.ivs, nature: set.nature } }, 50) }; });
		const foes = __T2.map((f, k) => foeModel(f, k, 50, { ...__Y[k], moves: __Y[k].moves }));
		for (const o of ours) o.m = foes.map(F => F.moves.length ? sim.matchup(o.C, F).score : 0.5);
		let ch = 0; foes.forEach((F, k) => ch += sim.chain(ours, foes, k)); ch /= foes.length;
		let ts = 0; foes.forEach((F, k) => { const sc = ours.map(o => o.m[k]).sort((a, b) => b - a); ts += Math.min(sc[0], 1.3) + 0.35 * Math.min(sc[1], 1.2); }); ts /= foes.length;
		const mean = ours.reduce((a, o) => a + o.m.reduce((x, y) => x + y, 0) / o.m.length, 0) / ours.length;
		return { ch, ts, mean };
	})()`, ctx); };
	const acc = { ch: 0, ts: 0, mean: 0, n: 0 }; AI = process.env.AIL || 'hard';
	for (let d = 0; d < N; d++) {
		const [A, B] = draft();
		const sets = { aO: build(A, B, 'recommendClassic'), bO: build(B, A, 'recommendClassic'), aN: build(A, B, 'recommendTeam'), bN: build(B, A, 'recommendTeam') };
		for (const [x, y] of [['aN', 'bO'], ['aO', 'bN'], ['aO', 'bO'], ['aN', 'bN']]) {
			const j1 = judge(A, sets[x], B, sets[y]), j2 = judge(B, sets[y], A, sets[x]);
			for (let k = 0; k < 2; k++) {
				const w = play(sets[x], sets[y], d * 100 + k * 17 + 3); if (!w) continue;
				const aWon = w === 'A'; acc.n++;
				for (const key of ['ch', 'ts', 'mean']) if ((j1[key] > j2[key]) === aWon) acc[key]++;
			}
		}
		process.stdout.write(`\r${d + 1}/${N}: chain ${(acc.ch / acc.n * 100).toFixed(1)}%  teamScore ${(acc.ts / acc.n * 100).toFixed(1)}%  mean ${(acc.mean / acc.n * 100).toFixed(1)}%  (${acc.n})   `);
	}
	console.log(); process.exit(0);
}
const LEVELS = (process.env.LEVELS || 'easy,normal,hard').split(','), SEEDS = Number(process.env.SEEDS || 2);
const res = Object.fromEntries(LEVELS.map(l => [l, { w: 0, l: 0, t: 0 }]));
let msNew = 0;
for (let d = 0; d < N; d++) {
	const [A, B] = draft();
	const FN = process.env.EVALFN || 'recommendTeam'; // EVALFN=recommendClassic: compare the rules-only builds (with BASE)
	const aOld = baseCtx ? build(A, B, FN, baseCtx) : build(A, B, 'recommendClassic'), bOld = baseCtx ? build(B, A, FN, baseCtx) : build(B, A, 'recommendClassic');
	const t = Date.now();
	const aNew = build(A, B, FN), bNew = build(B, A, FN);
	msNew += Date.now() - t;
	for (const lvl of LEVELS) {
		AI = lvl;
		for (const [x, y, newSide] of [[aNew, bOld, 'A'], [aOld, bNew, 'B']]) for (let k = 0; k < SEEDS; k++) {
			const w = play(x, y, d * 1000 + k * 37 + 11);
			const r = res[lvl];
			if (!w) r.t++; else if (w === newSide) r.w++; else r.l++;
		}
	}
	if (!process.env.QUIET) process.stdout.write(`\rdraft ${d + 1}/${N}: ` + LEVELS.map(l => `${l} ${res[l].w}-${res[l].l}`).join(', ') + '   ');
}
const tot = LEVELS.reduce((a, l) => ({ w: a.w + res[l].w, l: a.l + res[l].l }), { w: 0, l: 0 });
if (process.env.TERACOUNT) console.log("tera uses:", global.__tera);
if (process.env.JSON) console.log(JSON.stringify({ mode: MODE, seed: process.argv[4], res, tot, ms: Math.round(msNew / (2 * N)) }));
else console.log(`\n${MODE}: ` + LEVELS.map(l => `${l} ${Math.round(res[l].w / Math.max(1, res[l].w + res[l].l) * 100)}% (${res[l].w}/${res[l].w + res[l].l})`).join(', ') + ` | all ${Math.round(tot.w / Math.max(1, tot.w + tot.l) * 100)}% of ${tot.w + tot.l}. Search ${Math.round(msNew / (2 * N))} ms/team`);
