// Draft help ratings, step 2: many games between random teams (the mode's own draft rules), both built by the rules
// (fast) and played by Hard's brain. Each game is written down as who was on each team and who won; rate-fit.js turns
// that into a rating for every Pokémon and ability in each mode.
//   LIBONLY=1 node tools/rate-sim.js <games> <mode> <seed>   → one JSON line per game
// modes (the simulator's names): standard (own abilities) random legendary mega generations fusion megastone
'use strict';
process.env.LIBONLY = '1';
const N = +process.argv[2] || 1, MODE = process.argv[3] || 'standard', SEED = +process.argv[4] || 1;
const L = require('./rec-eval.js');
const key = e => e.fusion ? `${e.fusion.body}|${e.fusion.type}|${e.ability.n}|${e.fusion.ab}` : e.mega ? `${e.mon.n}|${e.mega.stone}|${e.ability.n}|${e.final.t.join('/')}` : `${e.final.n}|${e.ability.n}`;
for (let g = 0; g < N; g++) {
	const s = SEED * 100003 + g * 7919;
	L.reseed(s);
	const [A, B] = L.draft();
	const a = L.build(A, B, 'recommendClassic'), b = L.build(B, A, 'recommendClassic');
	L.setSides('hard', 'hard');
	const w = L.play(a, b, s % 100000);
	console.log(JSON.stringify({ m: MODE, A: A.map(key), B: B.map(key), w: w || 0 }));
}
