// Team audit, part 1: real-shaped Bo3 drafts (7 Pokémon each), every set built with ✨ Recommend (recommendTeam), and
// ✨ Recommend 6's pick of who to bring in game 1. One JSON line per team for team-check.js.
//   node tools/team-audit.js <drafts> <mode> <seed> [buildFn]   (TEAM defaults to 7 here)
'use strict';
process.env.LIBONLY = '1';
if (!process.env.TEAM) process.env.TEAM = '7';
const N = +process.argv[2] || 1, MODE = process.argv[3] || 'standard', SEED = +process.argv[4] || 1, FN = process.argv[5] || 'recommendTeam';
process.env.MODE = MODE;
const L = require('./rec-eval.js');
for (let g = 0; g < N; g++) {
	const s = SEED * 100003 + g * 7919;
	L.reseed(s);
	const [A, B] = L.draft();
	for (const [X, Y] of [[A, B], [B, A]]) {
		const sets = L.build(X, Y, FN);
		L.ctx.__sets = sets;
		const party = L.vm.runInContext(`(() => { BUILD.sets = BUILD.sets.map((s, i) => ({ ...s, item: __sets[i].item, moves: __sets[i].moves.concat(['', '', '', '']).slice(0, 4), nature: __sets[i].nature, evs: __sets[i].evs, tera: __sets[i].teraType })); BUILD.plan = __plan ? { ...__plan, fp: planFp(BUILD.sets) } : null;
			const r = recommendParty(BUILD.team.map((e, i) => i), 6); return r ? (r.group || r.picks || r) : null; })()`, L.ctx);
		console.log(JSON.stringify({ m: MODE, seed: s, main: Array.isArray(party) ? party : null,
			team: sets.map((x, i) => ({ ...x, types: X[i].final.t, st: X[i].final.st })),
			opp: Y.map(e => ({ n: e.final.n, t: e.final.t, st: e.final.st, ab: e.ability.n })) }));
	}
}
