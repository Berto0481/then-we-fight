// Tries ✨ Recommend settings on the same drafts and battles: node tools/rec-tune.js '<json list of setting overrides>' [drafts] [seedBase]
// Each setting plays new-built vs old-built teams (standard and random abilities, Easy/Normal/Hard AI). Two at a time.
'use strict';
const { spawn } = require('child_process'), path = require('path');
const configs = JSON.parse(process.argv[2] || '[{}]'), N = Number(process.argv[3] || 25), BASE = Number(process.argv[4] || 200);
const runs = [];
const MODES = (process.env.MODES || 'standard,random').split(',');
for (const cfg of configs) MODES.forEach((mode, k) => runs.push({ cfg, mode, seed: BASE + k + 1 }));
const out = new Map();
let next = 0, active = 0;
function start() {
	while (active < 2 && next < runs.length) {
		const r = runs[next++]; active++;
		const p = spawn('node', [path.join(__dirname, 'rec-eval.js'), String(N), r.mode, String(r.seed)], { env: { ...process.env, JSON: 1, QUIET: 1, RECW: JSON.stringify(r.cfg.__base ? { ...r.cfg, __base: undefined } : r.cfg) } });
		let buf = '';
		p.stdout.on('data', d => buf += d);
		p.on('close', () => {
			active--;
			const line = buf.trim().split('\n').pop();
			try { const j = JSON.parse(line); const k = JSON.stringify(r.cfg); const o = out.get(k) || { w: 0, l: 0, lv: {} }; o.w += j.tot.w; o.l += j.tot.l;
				for (const [l, v] of Object.entries(j.res)) { o.lv[l] = o.lv[l] || { w: 0, l: 0 }; o.lv[l].w += v.w; o.lv[l].l += v.l; } out.set(k, o); } catch (e) { console.error('bad run', r, buf.slice(-300)); }
			if (next >= runs.length && active === 0) report(); else start();
		});
	}
}
function report() {
	for (const cfg of configs) {
		const o = out.get(JSON.stringify(cfg)); if (!o) continue;
		const pct = x => (x.w / Math.max(1, x.w + x.l) * 100).toFixed(1);
		console.log(`${pct(o).padStart(5)}%  (${o.w}/${o.w + o.l})  ${Object.entries(o.lv).map(([l, v]) => `${l} ${pct(v)}`).join('  ')}  ${JSON.stringify(cfg)}`);
	}
}
start();
