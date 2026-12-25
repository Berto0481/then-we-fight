// Team-fit data: what team properties win games? Random drafts (6 each), both teams built with ✨ Recommend under a
// random team-builder setting (for variety), several Hard-vs-Hard games each. One line per game: the parts of the
// team score for each side (tbFit's parts against the other team), the stat totals, and who won. tools/team-fit.js
// fits the weights.   node tools/team-fit-collect.js <drafts> <mode> <seed>
'use strict';
process.env.LIBONLY = '1';
const N = +process.argv[2] || 1, MODE = process.argv[3] || 'standard', SEED = +process.argv[4] || 1, GAMES = +process.env.GAMES || 3;
process.env.MODE = MODE;
const L = require('./rec-eval.js');
L.setAI('hard');
const VARIANTS = [{ tb: 0 }, { tbFit: 0, tbTune: 0 }, { tbFit: 0.3, tbTune: 0 }, { tbFit: 0.6, tbTune: 0 }, { tbFit: 1.2, tbTune: 0 }];
const bst = T => T.reduce((a, e) => a + e.final.st.reduce((x, y) => x + y, 0), 0);
for (let d = 0; d < N; d++) {
	const s = SEED * 100003 + d * 7919;
	L.reseed(s);
	const [A, B] = L.draft();
	const va = VARIANTS[Math.floor(L.rnd() * VARIANTS.length)], vb = VARIANTS[Math.floor(L.rnd() * VARIANTS.length)];
	const build = (X, Y, v) => { L.ctx.__recW = { ...v }; return L.build(X, Y, 'recommendTeam'); };
	const sa = build(A, B, va), sb = build(B, A, vb);
	L.ctx.__recW = null;
	L.ctx.__x = [A, sa, B]; const pa = L.vm.runInContext('teamParts(__x[0], __x[1], __x[2])', L.ctx);
	L.ctx.__x = [B, sb, A]; const pb = L.vm.runInContext('teamParts(__x[0], __x[1], __x[2])', L.ctx);
	for (let g = 0; g < GAMES; g++) {
		const w = L.play(sa, sb, d * 1000 + g * 37 + 11);
		console.log(JSON.stringify({ m: MODE, pa, pb, ba: bst(A), bb: bst(B), va, vb, w: w === 'A' ? 1 : w === 'B' ? 0 : 0.5 }));
	}
}
