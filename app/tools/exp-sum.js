// Sums up a Recommend experiment: win % of each setting (new-built vs the base), overall, per AI level and per mode.
//   node tools/exp-sum.js results*.jsonl
'use strict';
const fs = require('fs');
const by = new Map();
for (const f of process.argv.slice(2)) for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
	if (!line.trim()) continue;
	let r; try { r = JSON.parse(line); } catch { continue; }
	const k = JSON.stringify(r.cfg), o = by.get(k) || { w: 0, l: 0, lv: {}, md: {} };
	o.w += r.tot.w; o.l += r.tot.l;
	for (const [l, v] of Object.entries(r.res)) { o.lv[l] = o.lv[l] || { w: 0, l: 0 }; o.lv[l].w += v.w; o.lv[l].l += v.l; }
	o.md[r.mode] = o.md[r.mode] || { w: 0, l: 0 }; o.md[r.mode].w += r.tot.w; o.md[r.mode].l += r.tot.l;
	by.set(k, o);
}
const pct = x => (x.w / Math.max(1, x.w + x.l) * 100).toFixed(1);
for (const [k, o] of by) console.log(`${pct(o).padStart(5)}% of ${o.w + o.l}  | ${Object.entries(o.lv).map(([l, v]) => `${l} ${pct(v)}`).join('  ')} | ${Object.entries(o.md).map(([m, v]) => `${m} ${pct(v)}`).join('  ')} | ${k}`);
