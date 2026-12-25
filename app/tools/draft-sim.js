// ✨ Draft help, measured: real-shaped drafts (3 options a round, 6 rounds) where one player follows the draft
// helper's suggestions (public/draft-help.js, the same code the site runs) and the other picks at random. Both teams
// are then built the same way (✨ Recommend) and battle with the same brain (Hard), so only the drafting differs.
// Each draft is played twice with the rolls swapped between the players, so luck of the rolls cancels out.
//   LIBONLY=1 node tools/draft-sim.js <drafts> <mode> <seed> [policyA=help] [policyB=rand]   → one JSON line per game
// modes: innate (Standard) random (Random Abilities) legendary mega generations fusion megastone
'use strict';
process.env.LIBONLY = '1';
const fs = require('fs'), path = require('path');
const L = require('./rec-eval.js');
const { ctx, vm } = L;
const PUB = path.join(__dirname, '../public/');
const N = +process.argv[2] || 1, MODE = process.argv[3] || 'innate', SEED = +process.argv[4] || 1;
const POLA = process.argv[5] || 'help', POLB = process.argv[6] || 'rand';
// the site's draft helper, running here: cpu.js (Claudio's scoring) + draft-help.js, with the page's globals stubbed
const J = f => JSON.parse(fs.readFileSync(PUB + 'data/' + f + '.json', 'utf8'));
const STONES = J('stones');
if (!ctx.CPU) {
	Object.assign(ctx, { __DHRT: null, window: ctx, document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ style: {} }) }, addEventListener() {}, navigator: { userAgent: 'node' }, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, MODE: 'sim' });
	const off = m => /^(arceus|silvally)-/.test(m.s);
	ctx.__DATA = { mons: L.data.pokemon.filter(m => !off(m)), allMons: L.data.pokemon, abil: L.data.abilities, moveData: { moves: L.data.moves, learn: L.data.learnsets, stones: STONES } };
	vm.runInContext('var DATA = __DATA; var S = null; var selectedAbility = null; const stoneOf = n => (DATA.moveData.stones || []).find(s => s.n === n); const esc = s => String(s);', ctx);
	// the ratings and weights to test: DHRATINGS=path (default: the site's file, if any), DHENV='{"k":150}'
	const rf = process.env.DHRATINGS || PUB + 'data/draft-ratings.json';
	if (fs.existsSync(rf)) ctx.__DHRT = JSON.parse(fs.readFileSync(rf, 'utf8'));
	if (process.env.DHENV) ctx.DHELP_W = JSON.parse(process.env.DHENV);
	vm.runInContext('globalThis.__DHRT = __DHRT; globalThis.DHELP_W = typeof DHELP_W !== "undefined" ? DHELP_W : null;', ctx);
	vm.runInContext(fs.readFileSync(PUB + 'cpu.js', 'utf8'), ctx);
	vm.runInContext(fs.readFileSync(PUB + 'draft-help.js', 'utf8') + '\nglobalThis.DHELP = DHELP;', ctx);
	vm.runInContext('globalThis.CPU = CPU;', ctx);
}
const H = ctx.DHELP;
let seed = SEED;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = a => a[Math.floor(rnd() * a.length)];
const pickN = (arr, n) => { const a = arr.slice(), out = []; while (out.length < n && a.length) out.push(a.splice(Math.floor(rnd() * a.length), 1)[0]); return out; };
const brief = m => ({ n: m.n, s: m.s, t: m.t, st: m.st, a: m.a });
const ROUNDS = 6;
const LEGENDS = L.data.pokemon.filter(p => /[LM]/.test(p.tag || '') && !p.m && !(p.e || []).length && !/-(Totem|Gmax)/.test(p.n) && !/^(Arceus|Silvally)-/.test(p.n) && L.data.learnsets.by[p.s] !== undefined);
const MEGAS = L.data.pokemon.filter(p => p.m && L.data.learnsets.by[p.s] !== undefined);
const poolFor = mode => mode === 'legendary' ? LEGENDS : mode === 'mega' ? MEGAS : L.POOL;
const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];

// the rolls for one seat, fixed in advance (choices don't change what comes up, so the two players can swap them)
function rollStream(mode, used) {
	const out = [];
	const take = (pool, n) => { const got = pickN(pool.filter(p => !used.has(p.b || p.n)), n); got.forEach(p => used.add(p.b || p.n)); return got; };
	if (mode === 'generations') { const wheel = pickN([1, 2, 3, 4, 5, 6, 7, 8, 9], ROUNDS); for (const g of wheel) out.push({ mons: take(L.POOL.filter(p => p.g === g), 3) }); }
	else if (mode === 'megastone') for (let r = 0; r < ROUNDS; r++) out.push({ mons: take(L.POOL, 4), stones: pickN(STONES, 4).map(s => s.n) }); // 3 + the replacement after a ban
	else for (let r = 0; r < ROUNDS; r++) out.push({ mons: take(poolFor(mode), 3), abs: Array.from({ length: 3 }, () => pick(L.ABIL)) });
	return out;
}
const withS = (P, other, fn) => { ctx.__P = P; ctx.__O = other; vm.runInContext(`S = { settings: { mode: ${JSON.stringify(MODE)}, freeAbilities: false }, players: [__P, __O] }`, ctx); return fn(); };
const toVm = o => vm.runInContext('(' + JSON.stringify(o) + ')', ctx);

// one player's draft with a policy ('help' follows the helper; 'rand' picks at random)
function draftOne(stream, pol, otherTeam) {
	const P = { team: [], options: [] }, other = { team: otherTeam };
	const help = pol === 'help';
	const stoneOf = n => STONES.find(s => s.n === n);
	for (const R of stream) {
		if (MODE === 'fusion') {
			const o = R.mons.map(m => ({ ...brief(m), ab: (m.a || []).map(n => ({ n, deadOn: [] })) }));
			let c;
			if (help) { P.options = o; c = withS(toVm(P), toVm(other), () => H.advFuse(ctx.S.players[0], 0)); }
			if (!c) { const p = pick(perms); c = { b: p[0], t: p[1], a: p[2], ab: pick(o[p[2]].ab).n }; }
			const B = o[c.b], T = o[c.t], A = o[c.a];
			P.team.push({ mon: brief(B), final: { ...brief(B), t: T.t.slice() }, ability: { n: c.ab, d: '' }, fusion: { body: B.n, type: T.n, ab: A.n, donors: [brief(B), brief(T), brief(A)] } });
			continue;
		}
		if (MODE === 'megastone') {
			const mons = R.mons.slice(0, 3).map(brief), stones = R.stones.slice(0, 3);
			let p = help ? withS(toVm({ ...P, ms: { mons, stones } }), toVm(other), () => H.advMegaAssign(ctx.S.players[0])) : null;
			const perm = p ? p.p : pick(perms);
			let slots = mons.map((m, k) => ({ mon: m, stone: stones[perm[k]] }));
			const banned = H.advMegaBan(toVm(slots)); // the opponent bans the stone that gives the most (the same for everyone)
			slots[banned] = { mon: brief(R.mons[3]), stone: R.stones[3] };
			const abilities = slots.map(x => [...new Set([...(x.mon.a || []), ...((stoneOf(x.stone) || {}).a || [])])]);
			let j, types, ab;
			if (help) {
				const r = withS(toVm({ ...P, ms: { slots, abilities } }), toVm(other), () => H.advMegaPick(ctx.S.players[0]));
				j = r.b; types = r.rs[j].mb.t.slice();
				const mon = { ...slots[j].mon, t: types, st: r.rs[j].mb.st };
				const team = P.team.map(e => ({ final: e.final, ability: e.ability }));
				ab = abilities[j].map(n => ({ n, v: withS(toVm(P), toVm(other), () => H.abScore(n, toVm(mon), toVm(team), false, false)) })).sort((a, b) => b.v - a.v)[0].n;
			} else {
				j = Math.floor(rnd() * 3); const s = stoneOf(slots[j].stone);
				const t1 = pick(slots[j].mon.t), t2 = pick(s ? s.t : slots[j].mon.t); types = t1 === t2 ? [t1] : [t1, t2]; ab = pick(abilities[j]);
			}
			const x = slots[j], s = stoneOf(x.stone);
			const st = x.mon.st.map((v, i) => Math.max(1, Math.min(255, v + (s ? s.d[i] : 0))));
			P.team.push({ mon: x.mon, final: { n: x.mon.n, s: x.mon.s, t: types, st }, ability: { n: ab, d: '' }, mega: { stone: x.stone, mega: s && s.mega, from: s && s.b, d: s && s.d, types, donors: [x.mon, { n: s && s.b, s: s && s.bs, t: s && s.bt }] } });
			continue;
		}
		// a Pokémon (any later stage allowed in Standard/Random/Generations: the helper picks the stage too)
		P.options = R.mons.map(brief);
		let i, final;
		if (help) {
			const rs = withS(toVm(P), toVm(other), () => P.options.map(m => H.monScore(m, ctx.S.players[0], 0)));
			i = H.bestOf(rs); final = rs[i].evo ? brief(ctx.CPU.full({ s: rs[i].x.s })) : P.options[i];
		} else { i = Math.floor(rnd() * 3); final = P.options[i]; }
		P.team.push({ mon: P.options[i], final, abRoll: R.abs });
	}
	// abilities
	if (MODE === 'random') { // three rolled abilities for each Pokémon in turn
		P.team.forEach((e, k) => {
			const opts = e.abRoll.map(n => ({ n }));
			if (help) { const Q = { team: P.team.map((x, j) => j < k ? x : { final: x.final }), options: opts }; const r = withS(toVm(Q), toVm(other), () => H.advAbility(ctx.S.players[0])); e.ability = { n: opts[r ? r.b : 0].n, d: '' }; }
			else e.ability = { n: pick(opts).n, d: '' };
		});
	} else if (!['fusion', 'megastone'].includes(MODE)) { // each Pokémon takes one of its own abilities
		const options = P.team.map(e => (e.final.a || CPU_A(e.final)).map(n => ({ n })));
		const picks = P.team.map(() => null);
		P.team.forEach((e, k) => {
			if (help) { const r = withS(toVm({ team: P.team, options, innatePicks: picks }), toVm(other), () => H.advInnate(ctx.S.players[0], k)); picks[k] = r ? r.b : 0; }
			else picks[k] = Math.floor(rnd() * options[k].length);
			e.ability = { n: options[k][picks[k]].n, d: '' };
		});
	}
	return P.team.map(e => { const { abRoll, ...rest } = e; return rest; });
}
const CPU_A = m => (L.data.pokemon.find(x => x.s === m.s) || { a: ['Pressure'] }).a;

if (process.env.DHNORUN) { module.exports = { L, ctx, vm, H }; return; }
for (let d = 0; d < N; d++) {
	seed = SEED * 100003 + d * 7919;
	const used = new Set();
	const sA = rollStream(MODE, used), sB = rollStream(MODE, used);
	for (const swap of [false, true]) {
		const [s1, s2] = swap ? [sB, sA] : [sA, sB];
		const t1 = draftOne(s1, POLA, []), t2 = draftOne(s2, POLB, t1);
		const b1 = L.build(t1, t2, 'recommendTeam'), b2 = L.build(t2, t1, 'recommendTeam');
		L.setSides('hard', 'hard');
		const p1first = (d + (swap ? 1 : 0)) % 2 === 0;
		const w = L.play(p1first ? b1 : b2, p1first ? b2 : b1, (seed % 100000) + (swap ? 7 : 0));
		const winA = w ? ((w === 'A') === p1first) : null;
		console.log(JSON.stringify({ mode: MODE, d, swap, seed: SEED, win: winA === null ? 'tie' : winA ? POLA : POLB, A: t1.map(e => e.final.n + '/' + e.ability.n), B: t2.map(e => e.final.n + '/' + e.ability.n) }));
	}
}
