// Expert vs Hard, the way they play on the site: a fresh draft every game; Expert builds with the full ✨ Recommend
// search (recommendTeam) and plays with the look-ahead brain, fairly (guesses for what the other side hasn't shown,
// fresh dice in its copies); Hard builds with the rules (recommendClassic) and plays with Hard's brain.
// Expert takes either half of the draft in turn, and either side of the field.
//   FAIR=1 LIBONLY=1 node tools/expert-vs-hard.js <games> <mode> <seed>   → one JSON line per game
// modes: standard random legendary mega generations fusion megastone
'use strict';
process.env.LIBONLY = '1'; process.env.FAIR = '1';
const L = require('./rec-eval.js');
const { ctx, vm } = L;
const N = +process.argv[2] || 2, MODE = process.argv[3], SEED = +process.argv[4] || 1;
for (let g = 0; g < N; g++) {
	const s = SEED * 100003 + g * 7919;
	L.reseed(s);
	const [A, B] = L.draft();
	const [X, Y] = g % 2 ? [B, A] : [A, B]; // Expert's half, Hard's half
	const t0 = Date.now();
	const ex = L.build(X, Y, 'recommendTeam'), hd = L.build(Y, X, 'recommendClassic');
	// what Expert expects the other side to run (the rules' prediction from its seat)
	ctx.__x = X; ctx.__y = Y;
	const guess = vm.runInContext(`(() => { S = { settings: { format: 'singles' }, players: [{ team: __x }, { team: __y }] }; BUILD = { seat: 0, team: __x, sets: [] }; return predictOpp(__y); })()`, ctx);
	const G = {}; Y.forEach((e, i) => { const q = guess && guess[i]; if (q) G[e.final.n] = { moves: q.moves.filter(Boolean), item: q.item || '', ability: e.ability.n, evs: q.evs, ivs: q.ivs, nature: q.nature, tera: q.tera || e.final.t[0] }; });
	const expertP1 = (g >> 1) % 2 === 0;
	for (const k of Object.keys(L.FAIRG)) delete L.FAIRG[k];
	L.FAIRG[expertP1 ? 'p1' : 'p2'] = G;
	L.setSides(expertP1 ? 'expert' : 'hard', expertP1 ? 'hard' : 'expert');
	const w = L.play(expertP1 ? ex : hd, expertP1 ? hd : ex, s % 100000);
	const win = w ? ((w === 'A') === expertP1 ? 'expert' : 'hard') : 'tie';
	console.log(JSON.stringify({ mode: MODE, g, seed: SEED, win, ms: Date.now() - t0 }));
}
