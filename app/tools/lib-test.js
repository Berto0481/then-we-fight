// Proven-sets library, step 2 of 3: battle-test each pairing's candidate sets. 3v3 battles: the Pokémon with the set
// being tested + 2 random teammates against 3 random opponents (all from the candidate bank, i.e. built by ✨ Recommend),
// Easy/Normal/Hard AI. Every candidate plays the same battles (same teammates, foes, seed); the weaker half is cut after
// each round and the rest play more.
//   node tools/lib-test.js <shard> <shards> <phase: std|key> <bank.jsonl …>  > results.jsonl
'use strict';
const fs = require('fs');
const [SHARD, SHARDS, PHASE] = [Number(process.argv[2] || 0), Number(process.argv[3] || 1), process.argv[4] || 'std'];
const FILES = process.argv.slice(5);
process.env.LIBONLY = '1';
process.argv = [process.argv[0], process.argv[1], '1', 'standard', '1'];
const L = require('./rec-eval.js');
const { pairings } = require('./lib-pairs.js')(L);
const ROUNDS = process.env.ROUNDS ? JSON.parse(process.env.ROUNDS) : PHASE === "key" ? [32, 64, 128] : [64, 128, 256], MAXC = PHASE === 'key' ? 8 : 12;
// candidates per pairing, deduplicated, most often built first
const sig = s => [s.item, s.moves.slice().sort().join('/'), s.nature, Object.values(s.evs || {}).join(','), s.teraType].join('|');
const byKey = new Map();
for (const f of FILES) for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
	if (!line.trim()) continue;
	let r; try { r = JSON.parse(line); } catch { continue; }
	if (!r.set || !r.set.moves || !r.set.moves.length) continue;
	const m = byKey.get(r.k) || new Map(); byKey.set(r.k, m);
	const g = sig(r.set), cur = m.get(g) || { set: r.set, freq: 0, src: new Set() };
	cur.freq++; cur.src.add(r.src); m.set(g, cur);
}
// the bank of teammates and foes: each pairing's most-built set
const bank = [...byKey.entries()].map(([k, m]) => [...m.values()].sort((a, b) => b.freq - a.freq)[0].set);
let s = 777 + SHARD;
const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
const pickBank = (avoid, n) => { const out = []; while (out.length < n) { const b = bank[Math.floor(rnd() * bank.length)]; if (!avoid.has(b.species)) { avoid.add(b.species); out.push(b); } } return out; };
const levels = ['hard', 'hard', 'hard', 'hard', 'hard', 'normal', 'normal', 'normal', 'normal', 'easy']; // Hard 50%, Normal 40%, Easy 10%
const list = pairings(PHASE).map(x => `${x.p.n}|${x.ab}`);
const t0 = Date.now();
let done = 0, battles = 0;
list.forEach((k, idx) => {
	if (idx % SHARDS !== SHARD) return;
	const m = byKey.get(k);
	if (!m) return;
	let cands = [...m.values()].sort((a, b) => b.freq - a.freq);
	const rules = cands.find(c => c.src.has('rules'));
	cands = cands.slice(0, MAXC);
	if (rules && !cands.includes(rules)) cands[cands.length - 1] = rules; // always test the rules' set too
	cands = cands.map(c => ({ ...c, w: 0, n: 0 }));
	s = 99991 + idx * 31; // the same contexts for every candidate of this pairing
	const contexts = [];
	const total = ROUNDS.reduce((a, b) => a + b, 0);
	for (let j = 0; j < total; j++) {
		const avoid = new Set([cands[0].set.species]);
		const mates = pickBank(avoid, 2), foes = pickBank(avoid, 3);
		contexts.push({ mates, foes, at: Math.floor(rnd() * 3), lvl: levels[j % levels.length], seed: idx * 10007 + j });
	}
	let from = 0, alive = cands;
	ROUNDS.forEach((n, r) => {
		for (const c of alive) for (let j = from; j < from + n; j++) {
			const x = contexts[j], team = x.mates.slice(); team.splice(x.at, 0, c.set);
			L.setAI(x.lvl);
			const w = L.play(team, x.foes, x.seed);
			if (w) { c.n++; if (w === 'A') c.w++; }
			battles++;
		}
		from += n;
		alive = alive.slice().sort((a, b) => b.w / Math.max(1, b.n) - a.w / Math.max(1, a.n)).slice(0, Math.max(1, Math.ceil(alive.length / (r === 0 ? 2 : 2))));
	});
	const ranked = cands.slice().sort((a, b) => (b.n - a.n) || (b.w / Math.max(1, b.n) - a.w / Math.max(1, a.n)));
	process.stdout.write(JSON.stringify({ k, cands: ranked.map(c => ({ set: c.set, w: c.w, n: c.n, freq: c.freq, src: [...c.src] })) }) + '\n');
	done++;
	if (done % 5 === 0) process.stderr.write(`shard ${SHARD} ${PHASE}: ${done} pairings, ${battles} battles, ${Math.round((Date.now() - t0) / 1000)} s\n`);
});
process.stderr.write(`shard ${SHARD} ${PHASE} done: ${done} pairings, ${battles} battles in ${Math.round((Date.now() - t0) / 1000)} s\n`);
