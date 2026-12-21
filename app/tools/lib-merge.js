// Proven-sets library, step 3 of 3: the battle-tested winners become public/data/library.json, a compact file
// ✨ Recommend reads: "Species|Ability": [ best set, runner-up ], each [item, [moves], nature, [hp,atk,def,spa,spd,spe EVs], tera, win %, battles].
//   node tools/lib-merge.js results*.jsonl > library.json   (summary on stderr)
'use strict';
const fs = require('fs');
const lib = {};
let pairs = 0, battles = 0, beatRules = 0, withRules = 0, gain = 0;
for (const f of process.argv.slice(2)) for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
	if (!line.trim()) continue;
	let r; try { r = JSON.parse(line); } catch { continue; }
	const played = r.cands.filter(c => c.n > 0);
	if (!played.length) continue;
	pairs++; battles += played.reduce((a, c) => a + c.n, 0);
	// most battles = survived every cut; among those the best win rate
	const top = played.filter(c => c.n === played[0].n).sort((a, b) => b.w / b.n - a.w / a.n);
	const best = top.slice(0, 2);
	const pack = c => { const s = c.set, e = s.evs || {}; return [s.item || '', s.moves, s.nature, ['hp', 'atk', 'def', 'spa', 'spd', 'spe'].map(k => e[k] || 0), s.teraType || '', Math.round(c.w / c.n * 1000) / 10, c.n]; };
	lib[r.k] = best.map(pack);
	// how the rules' own set did on the same first-round battles
	const rules = played.find(c => c.src.includes('rules'));
	if (rules) {
		withRules++;
		const first = Math.min(...played.map(c => c.n));
		if (best[0] !== rules) beatRules++;
		gain += best[0].w / best[0].n - rules.w / rules.n;
	}
}
process.stdout.write(JSON.stringify(lib));
process.stderr.write(`${pairs} pairings, ${battles.toLocaleString()} battles. The winner beat the rules' own set in ${beatRules} of ${withRules} pairings (avg ${(gain / Math.max(1, withRules) * 100).toFixed(1)} points more wins)\n`);
