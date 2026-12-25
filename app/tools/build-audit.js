// ✨ Recommend audit, part 1: draft random teams in a mode and build every Pokémon with ✨ Recommend (recommendTeam,
// the button players press), writing each finished set down for build-check.js to look over.
//   LIBONLY=1 node tools/build-audit.js <drafts> <mode> <seed>   → one JSON line per team
'use strict';
process.env.LIBONLY = '1';
const N = +process.argv[2] || 1, MODE = process.argv[3] || 'standard', SEED = +process.argv[4] || 1;
const L = require('./rec-eval.js');
for (let g = 0; g < N; g++) {
	const s = SEED * 100003 + g * 7919;
	L.reseed(s);
	const [A, B] = L.draft();
	for (const [X, Y] of [[A, B], [B, A]]) {
		const sets = L.build(X, Y, 'recommendTeam');
		console.log(JSON.stringify({ m: MODE, seed: s, team: sets.map((x, i) => ({ ...x, types: X[i].final.t, st: X[i].final.st, base: X[i].mon && X[i].mon.n, fusion: X[i].fusion ? X[i].fusion.donors.map(d => d.n) : undefined })) }));
	}
}
