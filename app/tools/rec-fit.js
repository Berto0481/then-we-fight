// Fits which set features win (from tools/rec-learn.js output): logistic regression, features summed over the team and
// centred within each draft (so only differences between sets of the same draft count), L2-regularised.
//   node tools/rec-fit.js file.json [file2.json …]   (LVL=hard to fit one AI level)
'use strict';
const fs = require('fs');
let rows = [];
process.argv.slice(2).forEach((f, fi) => { for (const line of fs.readFileSync(f, 'utf8').split('\n')) { if (!line.trim()) continue; try { const r = JSON.parse(line); rows.push({ ...r, d: fi * 100000 + r.d }); } catch {} } });
if (process.env.LVL) rows = rows.filter(r => r.lvl === process.env.LVL);
const keys = Object.keys(rows[0].f);
// centre within (draft, opponent, level)
const groups = new Map();
for (const r of rows) { const g = `${r.d}|${r.opp}|${r.lvl}`; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); }
const X = [], Y = [], G = [];
for (const [g, rs] of groups) {
	if (rs.length < 2) continue;
	const mean = Object.fromEntries(keys.map(k => [k, rs.reduce((a, r) => a + r.f[k], 0) / rs.length]));
	const ym = rs.reduce((a, r) => a + r.y, 0) / rs.length;
	if (ym === 0 || ym === 1) continue; // no information within this group
	for (const r of rs) { X.push(keys.map(k => r.f[k] - mean[k])); Y.push(r.y); G.push(r.d); }
}
const sd = keys.map((k, j) => Math.sqrt(X.reduce((a, x) => a + x[j] ** 2, 0) / X.length) || 1);
const Xs = X.map(x => x.map((v, j) => v / sd[j]));
function fit(idx, lambda = 1) {
	let w = keys.map(() => 0), b = 0;
	for (let it = 0; it < 400; it++) {
		const g = keys.map(() => 0); let gb = 0;
		for (const i of idx) { const z = b + Xs[i].reduce((a, v, j) => a + v * w[j], 0); const p = 1 / (1 + Math.exp(-z)); const e = p - Y[i]; gb += e; Xs[i].forEach((v, j) => g[j] += e * v); }
		w = w.map((v, j) => v - 0.5 * (g[j] / idx.length + lambda * v / idx.length));
		b -= 0.5 * gb / idx.length;
	}
	return w;
}
const all = X.map((_, i) => i);
const w = fit(all);
// bootstrap over drafts for error bars
const drafts = [...new Set(G)];
const boots = [];
let s = 7; const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
for (let b = 0; b < 20; b++) {
	const pickD = new Map(); for (let k = 0; k < drafts.length; k++) { const d = drafts[Math.floor(rnd() * drafts.length)]; pickD.set(d, (pickD.get(d) || 0) + 1); }
	const idx = []; all.forEach(i => { const c = pickD.get(G[i]) || 0; for (let t = 0; t < c; t++) idx.push(i); });
	boots.push(fit(idx));
}
const se = keys.map((k, j) => Math.sqrt(boots.reduce((a, bw) => a + (bw[j] - w[j]) ** 2, 0) / boots.length));
console.log(`${Y.length} battles in ${groups.size} groups${process.env.LVL ? ' (' + process.env.LVL + ')' : ''}. Effect per 1 SD of the team total (log-odds), ±bootstrap SE:`);
keys.map((k, j) => ({ k, w: w[j], se: se[j], per: w[j] / sd[j] })).sort((a, b) => Math.abs(b.w) - Math.abs(a.w))
	.forEach(r => console.log(`${r.k.padEnd(11)} ${(r.w >= 0 ? '+' : '') + r.w.toFixed(3)} ±${r.se.toFixed(3)} ${Math.abs(r.w) > 2 * r.se ? '*' : ' '}  per unit ${(r.per >= 0 ? '+' : '') + r.per.toFixed(3)}`));
if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(Object.fromEntries(keys.map((k, j) => [k, { per: w[j] / sd[j], z: w[j] / (se[j] || 1) }]))));
