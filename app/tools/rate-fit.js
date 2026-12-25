// Draft help ratings, step 2b: fits a rating for every Pokémon, ability (and, in Fusion/Mega Stone, typing and stone)
// from the games rate-sim.js wrote: the chance a team wins = logistic(sum of its members' ratings - the other team's).
// In modes with the Pokémon's own abilities it also uses the 1-v-1 results of the proven-sets library (8.6 million
// fights) for each Pokémon + ability. Ratings shrink toward 0 when there's little data. 10% of games are held out to
// check how well the ratings predict winners.
//   node tools/rate-fit.js games.jsonl[.gz] ... > public/data/draft-ratings.json
'use strict';
const fs = require('fs'), zlib = require('zlib'), path = require('path');
const rows = [];
for (const f of process.argv.slice(2)) {
	const txt = f.endsWith('.gz') ? zlib.gunzipSync(fs.readFileSync(f)).toString() : fs.readFileSync(f, 'utf8');
	for (const l of txt.split('\n')) if (l.trim()) { try { const r = JSON.parse(l); if (r.w) rows.push(r); } catch { /* */ } }
}
const LIB = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/data/library.json'), 'utf8'));
const libOf = k => { const e = LIB[k]; return e && e[0] ? (e[0][5] - 50) / 50 : null; }; // best set's 1-v-1 win rate, -1..1
const OWN = ['standard', 'legendary', 'mega', 'generations'];
const tokens = (mode, k) => {
	const p = k.split('|');
	if (mode === 'fusion') return ['mon:' + p[0], 'tdon:' + p[1], 'ab:' + p[2]];
	if (mode === 'megastone') return ['mon:' + p[0], 'stone:' + p[1], 'ab:' + p[2]];
	return ['mon:' + p[0], 'ab:' + p[1]];
};
const out = { v: 1, n: {}, modes: {} };
const byMode = {};
for (const r of rows) (byMode[r.m] = byMode[r.m] || []).push(r);
for (const [mode, games] of Object.entries(byMode)) {
	const idx = new Map(), name = [];
	const id = t => { if (!idx.has(t)) { idx.set(t, name.length); name.push(t); } return idx.get(t); };
	const useLib = OWN.includes(mode) || mode === 'random';
	const X = games.map(g => {
		const f = new Map(); let lib = 0;
		for (const [team, sgn] of [[g.A, 1], [g.B, -1]]) for (const k of team) {
			for (const t of tokens(mode, k)) { const j = id(t); f.set(j, (f.get(j) || 0) + sgn); }
			if (useLib) { const v = libOf(k.split('|').slice(0, 2).join('|')); if (v !== null) lib += sgn * v; }
		}
		return { f: [...f.entries()], lib, y: g.w === 'A' ? 1 : 0 };
	});
	const nTest = Math.floor(X.length * 0.1), test = X.slice(0, nTest), train = X.slice(nTest);
	// logistic regression, full-batch gradient with L2 shrinkage (Adam steps)
	const fitOn = (data, lam) => {
		const w = new Float64Array(name.length); let g0 = 0; // g0: weight on the library's 1-v-1 sum
		const m = new Float64Array(name.length + 1), v = new Float64Array(name.length + 1), lr = 0.05;
		for (let it = 1; it <= 400; it++) {
			const grad = new Float64Array(name.length + 1);
			for (const x of data) {
				let z = g0 * x.lib; for (const [j, c] of x.f) z += w[j] * c;
				const p = 1 / (1 + Math.exp(-z)), e = p - x.y;
				for (const [j, c] of x.f) grad[j] += e * c;
				grad[name.length] += e * x.lib;
			}
			for (let j = 0; j < name.length; j++) grad[j] = grad[j] / data.length + lam * w[j];
			grad[name.length] /= data.length;
			for (let j = 0; j <= name.length; j++) {
				m[j] = 0.9 * m[j] + 0.1 * grad[j]; v[j] = 0.999 * v[j] + 0.001 * grad[j] * grad[j];
				const step = lr * (m[j] / (1 - 0.9 ** it)) / (Math.sqrt(v[j] / (1 - 0.999 ** it)) + 1e-8);
				if (j < name.length) w[j] -= step; else g0 -= step;
			}
		}
		return { w, g0 };
	};
	const score = (mdl, data) => { let ll = 0, acc = 0; for (const x of data) { let z = mdl.g0 * x.lib; for (const [j, c] of x.f) z += mdl.w[j] * c; const p = 1 / (1 + Math.exp(-z)); ll -= Math.log(x.y ? p : 1 - p); acc += (p > 0.5) === !!x.y; } return { ll: ll / data.length, acc: acc / data.length }; };
	// pick the shrinkage on the held-out games
	let best = null;
	for (const lam of [3e-4, 1e-3, 3e-3, 1e-2]) { const mdl = fitOn(train, lam), s = score(mdl, test); if (!best || s.ll < best.s.ll) best = { lam, mdl, s }; }
	const final = fitOn(X, best.lam);
	const tab = {};
	name.forEach((t, j) => { const [kind, n] = [t.slice(0, t.indexOf(':')), t.slice(t.indexOf(':') + 1)]; (tab[kind] = tab[kind] || {})[n] = Math.round(final.w[j] * 1000) / 1000; });
	if (useLib) tab.libW = Math.round(final.g0 * 1000) / 1000; // × the library's 1-v-1 score (-1..1) of a Pokémon + ability
	out.modes[mode] = tab;
	out.n[mode] = { games: games.length, lam: best.lam, heldOut: { logLoss: +best.s.ll.toFixed(4), accuracy: +(best.s.acc * 100).toFixed(1) }, libWeight: +final.g0.toFixed(3) };
	process.stderr.write(`${mode}: ${games.length} games, ${name.length} ratings, held-out accuracy ${(best.s.acc * 100).toFixed(1)}% (log-loss ${best.s.ll.toFixed(3)}, λ ${best.lam}, 1v1 weight ${final.g0.toFixed(2)})\n`);
}
process.stdout.write(JSON.stringify(out));
