// Expert vs Hard with the same teams: each draft's two teams play twice, sides swapped
process.env.LIBONLY = '1';
const N = Number(process.argv[2] || 5), MODE = process.argv[3] || 'standard', SEED = process.argv[4] || '5', OTHER = process.argv[5] || 'hard';
process.argv = [process.argv[0], process.argv[1], String(N), MODE, SEED];
const L = require('/home/claude/then-we-fight/app/tools/rec-eval.js');
let w = 0, l = 0, t = 0; const t0 = Date.now();
for (let d = 0; d < N; d++) {
	const [A, B] = L.draft();
	const a = L.build(A, B, 'recommendClassic'), b = L.build(B, A, 'recommendClassic');
	for (const [x, y, ex] of [[a, b, 'p1'], [b, a, 'p2'], [a, b, 'p2'], [b, a, 'p1']]) {
		L.setSides(ex === 'p1' ? 'expert' : OTHER, ex === 'p2' ? 'expert' : OTHER);
		const r = L.play(x, y, d * 100 + 7);
		if (!r) t++; else if ((r === 'A') === (ex === 'p1')) w++; else l++;
	}
	process.stdout.write(`\r${d + 1}/${N}: expert ${w} - ${OTHER} ${l} (ties ${t}), ${((Date.now() - t0) / 1000 / ((d + 1) * 4)).toFixed(1)} s/battle   `);
}
console.log();
