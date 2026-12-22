// Expert (fair: guesses in place of the opponent's hidden info, re-rolled dice) vs Hard, singles.
// N=games node tools/expert-fair.js
process.env.LIBONLY = '1';
const L = require('./rec-eval.js');
const { ctx, vm, draft, build } = L;
vm.runInContext(require('fs').readFileSync(__dirname + '/../public/battle-ai.js', 'utf8'), ctx);
const makeExpertAI = ctx.makeExpertAI;
const toVm = o => vm.runInContext('(' + JSON.stringify(o) + ')', ctx);
const N = +process.env.N || 10;
let wins = 0, games = 0, ms = 0, calls = 0, maxMs = 0;
for (let d = 0; d < N; d++) {
	L.reseed(1000 + d);
	const [A, B] = draft();
	const aSets = build(A, B, 'recommendClassic'), bSets = build(B, A, 'recommendTeam');
	ctx.__o = A; ctx.__m = B;
	const guess = vm.runInContext(`(() => { S = { settings: { format: 'singles' }, players: [{ team: __o }, { team: __m }] }; BUILD = { seat: 1, team: __m, sets: [] }; return predictOpp(__o); })()`, ctx);
	const G = {}; A.forEach((e, i) => { const s = guess[i]; G[e.final.n] = { moves: s.moves.filter(Boolean), item: s.item || '', ability: A[i].mon.a ? A[i].mon.a[0] : e.ability.n, evs: s.evs, ivs: s.ivs, nature: s.nature, tera: s.tera }; });
	// expert = p2 with fair copies
	const env0 = { clone: b => { const c = ctx.DraftBattleEngine.cloneBattle(b); c.prng = new c.prng.constructor(); return c; } };
	const realAI = null;
	const bt = new ctx.DraftBattleEngine.DraftBattle({ doubles: false, seed: [d, d + 1, d + 2, d + 3], p1: { name: 'A', team: aSets }, p2: { name: 'B', team: bSets }, onEnd: () => {} });
	const Bt = bt.battle;
	L.setSides('hard', 'hard');
	// borrow rec-eval's env pieces through its EXPERT by monkeypatching: rebuild an expert AI with fair clones

	for (let t = 0; t < 400 && !Bt.ended; t++) {
		const picks = [];
		for (const side of ['p1', 'p2']) {
			const req = Bt[side].activeRequest;
			if (!req || req.wait) continue;
			let c;
			if (req.teamPreview) c = 'team 123456';
			else if (side === 'p2') {
				const info = Bt.p1.pokemon.map(p => { const g = G[p.set.species] || G[p.species.name]; return g && { moves: p.baseMoveSlots.filter(s => s.used).map(s => s.move), item: !p.item, ability: false, tera: !!p.terastallized, guess: g }; });
				const snap = JSON.stringify(Bt.p1.pokemon.map(p => [p.set, p.item, p.ability, p.maxhp, p.hp, p.moveSlots.map(m => m.id + m.pp)]));
				const base = makeExpertAI.hideUnknown(L.expertClone(Bt), 'p1', toVm(info));
				const t0 = Date.now(); c = L.expertChoose(base, 'p2') || 'default'; const dt = Date.now() - t0;
				if (snap !== JSON.stringify(Bt.p1.pokemon.map(p => [p.set, p.item, p.ability, p.maxhp, p.hp, p.moveSlots.map(m => m.id + m.pp)]))) throw new Error('real battle changed!');
				if (!global.__shown) { global.__shown = 1; const q = base.p1.pokemon[0], r = Bt.p1.pokemon[0]; console.log('real', r.species.name, r.moves.join(','), r.item, r.ability, r.maxhp, '| guess', q.moves.join(','), q.item, q.ability, q.maxhp); } ms += dt; calls++; maxMs = Math.max(maxMs, dt);
			} else c = L.hardChoice(Bt, side);
			picks.push([side, c]);
		}
		if (!picks.length) break;
		for (const [side, c] of picks) if (bt.choose(side, c)) bt.choose(side, 'default');
	}
	games++; if (Bt.winner === 'B') wins++;
	process.stdout.write(`game ${d}: ${Bt.winner} (turn ${Bt.turn})\n`);
}
console.log(`fair Expert won ${wins}/${games}; think ${Math.round(ms / calls)} ms avg, ${maxMs} ms max`);
