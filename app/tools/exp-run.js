// One worker of a Recommend experiment (the "Recommend experiments" workflow): runs its share of
// (setting × draft mode × seed block) units through rec-eval.js and prints one JSON line per unit.
//   node tools/exp-run.js <worker> <workers> '<json settings list>' <modes,comma> <drafts per unit> <blocks per setting> <seedBase>
'use strict';
const { spawnSync } = require('child_process'), path = require('path');
const [W, WS] = [Number(process.argv[2]), Number(process.argv[3])];
const configs = JSON.parse(process.argv[4]), modes = process.argv[5].split(','), N = process.argv[6], BLOCKS = Number(process.argv[7]), SEED = Number(process.argv[8]);
const units = [];
configs.forEach((cfg, ci) => modes.forEach((mode, mi) => { for (let b = 0; b < BLOCKS; b++) units.push({ ci, cfg, mode, seed: SEED + mi * 1000 + b * 17 }); }));
units.forEach((u, k) => {
	if (k % WS !== W) return;
	const r = spawnSync('node', [path.join(__dirname, 'rec-eval.js'), N, u.mode, String(u.seed)], { env: { ...process.env, JSON: '1', QUIET: '1', RECW: JSON.stringify(u.cfg) }, encoding: 'utf8', maxBuffer: 1 << 26 });
	const line = (r.stdout || '').trim().split('\n').pop();
	try { const j = JSON.parse(line); console.log(JSON.stringify({ ci: u.ci, cfg: u.cfg, mode: u.mode, seed: u.seed, res: j.res, tot: j.tot })); }
	catch (e) { console.error('unit failed', JSON.stringify(u), (r.stderr || '').slice(-400)); }
});
