// Opens 60,000 simulated packs of every set with the site's own pack code and prints how often each kind of hit
// turns up (1 in N packs), to compare with real pull rates. Run: node tcg-data/check_odds.js
// simulate every set's packs with the site's own pack code; per-pack rate of each class (1 in N)
global.document = undefined; global.window = undefined;
const fs = require('fs'), T = require(require('path').join(__dirname, '../app/public/tcg.js'));
const dir = require('path').join(__dirname, '../app/public/tcg/') + '/';
const sets = JSON.parse(fs.readFileSync(dir + 'sets.json')).filter(s => s.shop !== false);
const out = {};
for (const set of sets) {
	const cards = JSON.parse(fs.readFileSync(`${dir}cards/${set.id}.json`));
	const N = 60000, packs = {};
	for (let k = 0; k < N; k++) { const seen = new Set(T.makePack(set, cards, []).filter(c => !['C', 'U', 'R', 'E'].includes(c.s)).map(c => c.s)); for (const s of seen) packs[s] = (packs[s] || 0) + 1; }
	out[set.id] = { name: set.name, series: set.series, rates: Object.fromEntries(Object.entries(packs).map(([k, v]) => [k, +(N / v).toFixed(1)])) };
}

for (const [id, o] of Object.entries(out)) console.log(id.padEnd(10), o.name.slice(0, 22).padEnd(22), Object.entries(o.rates).map(([k, v]) => `${k} 1/${v}`).join('  '));
