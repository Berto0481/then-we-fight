// Fits which team-score parts actually win games (data from team-fit-collect.js): logistic regression of the game
// result on the difference of each part between the two teams, with the stat-total difference as a control.
// Prints each part's weight (log-odds per unit of the part) with its standard error, overall and per mode, and the
// tbK object to use (parts that don't help get 0).   node tools/team-fit.js teamfit.jsonl.gz ...
'use strict';
const fs = require('fs'), zlib = require('zlib');
const rows = [];
for (const f of process.argv.slice(2)) { const t = f.endsWith('.gz') ? zlib.gunzipSync(fs.readFileSync(f)).toString() : fs.readFileSync(f, 'utf8'); for (const l of t.split('\n')) if (l.trim()) rows.push(JSON.parse(l)); }
const K = ['weak', 'unresisted', 'nohit', 'oneSided', 'noHazards', 'noSpeed', 'noAnti', 'noPivot', 'noRemoval', 'dupRocks', 'dupHazards', 'dupRemoval', 'noRecovery', 'weather', 'twoWeathers', 'weatherNeed', 'trickRoom'];
function fit(R, lambda = 1) {
	const d = K.length + 2; // parts, stat total, intercept
	const X = R.map(r => [...K.map(k => (r.pa[k] || 0) - (r.pb[k] || 0)), (r.ba - r.bb) / 100, 1]), y = R.map(r => r.w);
	let b = new Array(d).fill(0);
	for (let it = 0; it < 30; it++) { // Newton steps
		const g = new Array(d).fill(0), H = Array.from({ length: d }, () => new Array(d).fill(0));
		for (let i = 0; i < X.length; i++) {
			const z = X[i].reduce((a, x, j) => a + x * b[j], 0), p = 1 / (1 + Math.exp(-z)), w = p * (1 - p);
			for (let j = 0; j < d; j++) { g[j] += (y[i] - p) * X[i][j]; for (let k = 0; k < d; k++) H[j][k] += w * X[i][j] * X[i][k]; }
		}
		for (let j = 0; j < d - 1; j++) { g[j] -= lambda * b[j]; H[j][j] += lambda; }
		const step = solve(H, g);
		b = b.map((v, j) => v + step[j]);
		if (Math.max(...step.map(Math.abs)) < 1e-7) { b.H = H; break; }
		b.H = H;
	}
	const inv = invert(b.H);
	return { b, se: inv.map((r, j) => Math.sqrt(Math.max(0, r[j]))) };
}
function solve(A, v) { const n = v.length, M = A.map((r, i) => [...r, v[i]]); for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r; [M[i], M[p]] = [M[p], M[i]]; const piv = M[i][i] || 1e-12; for (let r = 0; r < n; r++) if (r !== i) { const f = M[r][i] / piv; for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c]; } } return M.map((r, i) => r[n] / (r[i] || 1e-12)); }
function invert(A) { const n = A.length; return Array.from({ length: n }, (_, j) => solve(A, Array.from({ length: n }, (_, i) => +(i === j)))).reduce((M, col, j) => { col.forEach((v, i) => { M[i][j] = v; }); return M; }, Array.from({ length: n }, () => new Array(n).fill(0))); }
const show = (title, R) => {
	const { b, se } = fit(R);
	console.log(`\n== ${title} (${R.length} games)`);
	K.forEach((k, j) => { const n = R.filter(r => (r.pa[k] || 0) !== (r.pb[k] || 0)).length; console.log(`${k.padEnd(12)} ${b[j].toFixed(3).padStart(7)} ± ${se[j].toFixed(3)}  ${Math.abs(b[j]) > 2 * se[j] ? (b[j] > 0 ? 'helps' : 'HURTS') : '  -  '}  (differs in ${n})`); });
	console.log(`statTotal   ${b[K.length].toFixed(3).padStart(7)} ± ${se[K.length].toFixed(3)}`);
	return { b, se };
};
const all = show('all modes', rows);
const modes = [...new Set(rows.map(r => r.m))];
if (process.argv.includes('--modes') || true) for (const m of modes) show(m, rows.filter(r => r.m === m));
const tbK = Object.fromEntries(K.map((k, j) => [k, Math.abs(all.b[j]) > 2 * all.se[j] && all.b[j] > 0 ? +all.b[j].toFixed(3) : 0]));
console.log('\ntbK =', JSON.stringify(tbK));
