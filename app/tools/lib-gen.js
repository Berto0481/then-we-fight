// Proven-sets library, step 1 of 3: candidate sets. Every Pokémon + ability pairing is put in many random drafts and
// built by the current ✨ Recommend (search) and the rules; each set it gets is written as a candidate.
//   node tools/lib-gen.js <shard> <shards> <rounds> <phase: std|key>  > candidates.jsonl
'use strict';
const [SHARD, SHARDS, ROUNDS, PHASE] = [Number(process.argv[2] || 0), Number(process.argv[3] || 1), Number(process.argv[4] || 8), process.argv[5] || 'std'];
process.env.LIBONLY = '1';
process.argv = [process.argv[0], process.argv[1], '1', PHASE === 'key' ? 'random' : 'standard', '1'];
const L = require('./rec-eval.js');
const { pairings } = require('./lib-pairs.js')(L);
const list = pairings(PHASE);
let s = 12345;
const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
const t0 = Date.now();
let drafts = 0;
for (let r = 0; r < ROUNDS; r++) {
	// the same shuffle in every shard (seeded by the round), each shard takes its own drafts
	s = 1000 + r * 7919;
	const order = list.map(x => [rnd(), x]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
	for (let d = 0; d * 12 < order.length; d++) {
		if ((r * 100000 + d) % SHARDS !== SHARD) continue;
		const group = order.slice(d * 12, d * 12 + 12);
		while (group.length < 12) group.push(list[Math.floor(rnd() * list.length)]); // fill the last draft
		const ents = group.map(x => L.entry(x.p, x.ab));
		const A = ents.slice(0, 6), B = ents.slice(6);
		const out = [[A, B, L.build(A, B, 'recommendTeam')], [B, A, L.build(B, A, 'recommendTeam')]];
		if (r === 0) out.push([A, B, L.build(A, B, 'recommendClassic')], [B, A, L.build(B, A, 'recommendClassic')]);
		out.forEach(([T, , sets], k) => sets.forEach((set, i) => process.stdout.write(JSON.stringify({ k: `${T[i].final.n}|${T[i].ability.n}`, src: k < 2 ? 'search' : 'rules', set }) + '\n')));
		drafts++;
		if (drafts % 10 === 0) process.stderr.write(`shard ${SHARD}: ${drafts} drafts, ${Math.round((Date.now() - t0) / 1000)} s\n`);
	}
}
process.stderr.write(`shard ${SHARD} done: ${drafts} drafts in ${Math.round((Date.now() - t0) / 1000)} s\n`);
