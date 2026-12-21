// Learning from battles: for each random draft, sample many combinations of each Pokémon's top candidate sets (from the
// ✨ search), play each combination against the same opponents (old builder and new search, Easy/Normal/Hard AI),
// then fit which set features win more (logistic regression, features centred within each draft).
//   node tools/rec-learn.js drafts configs mode seed > out.json
'use strict';
process.env.LIBONLY = '1';
const N = Number(process.argv[2] || 20), R = Number(process.argv[3] || 12), MODE = process.argv[4] || 'standard', SEED = Number(process.argv[5] || 1);
process.argv = [process.argv[0], process.argv[1], String(N), MODE, String(SEED)];
const L = require('./rec-eval.js');
const { ctx, vm, draft, build, play, setAI, rnd } = L;
const FEAT = `(c, P) => {
	const ms = c.picked, has = f => ms.some(f), it = c.item || '', ev = c.spread.evs || {}, nat = c.spread.nature || '';
	const f = {
		mean: c.mean, wins: c.m.filter(x => x.score >= 1).length / c.m.length,
		setup: +has(m => m.c === 'Status' && (mm(m.n).b || m.n === 'Belly Drum')), recovery: +has(m => m.c === 'Status' && tagged(m, 'H')),
		priority: +has(m => m.c !== 'Status' && (mm(m.n).p || 0) > 0), pivot: +has(m => isPivot(m)), hazard: +has(m => tagged(m, 'K')),
		statusMv: +has(m => !!STATUS_MOVES[m.n]), protect: +has(m => PROTECTS.has(m.n)), attacks: ms.filter(m => m.c !== 'Status').length / 4,
		scarf: +(it === 'Choice Scarf'), bandSpecs: +/^Choice (Band|Specs)/.test(it), lifeOrb: +(it === 'Life Orb'), lefties: +/Leftovers|Black Sludge/.test(it),
		sash: +(it === 'Focus Sash'), boots: +(it === 'Heavy-Duty Boots'), av: +(it === 'Assault Vest'), orb: +/Orb$/.test(it) && it !== 'Life Orb', berry: +/Berry$/.test(it),
		eviolite: +(it === 'Eviolite'), typeItem: +/Plate$|Charcoal|Mystic Water|Magnet|Miracle Seed|Never-Melt|Black Belt|Poison Barb|Soft Sand|Sharp Beak|Twisted Spoon|Silver Powder|Hard Stone|Spell Tag|Dragon Fang|Black Glasses|Metal Coat|Silk Scarf|Fairy Feather/.test(it),
		expertBelt: +(it === 'Expert Belt'), noItem: +!it, combo: +(c.tag === 'combo'), rulesSet: +(c.tag === 'rules'), smogon: +!!c.smogon,
		maxSpe: +((ev.spe || 0) >= 200), bulkHP: +((ev.hp || 0) >= 200), speNature: +['Jolly', 'Timid', 'Hasty', 'Naive'].includes(nat),
		fast: +(P.spe >= 100), slow: +(P.spe <= 60),
	};
	return f;
}`;
vm.runInContext(`__feat = ${FEAT}`, ctx);
const rows = [];
for (let d = 0; d < N; d++) {
	const [A, B] = draft();
	let exp = null;
	ctx.__recExport = x => { exp = x; };
	build(A, B, 'recommendTeam');
	ctx.__recExport = null;
	if (!exp) continue;
	// candidates as battle sets + features
	ctx.__exp = exp; ctx.__A = A;
	const C = vm.runInContext(`__exp.which.map(i => __exp.cands[i].slice(0, 6).map(c => ({ set: { name: '', species: __A[i].final.n, item: c.item || '', ability: __A[i].ability.n, moves: c.moves.filter(Boolean), nature: c.spread.nature, evs: c.spread.evs, ivs: c.spread.ivs, level: 50, gender: '' }, f: __feat(c, c.P) })))`, ctx);
	if (C.some(list => !list.length)) continue;
	const opps = [build(B, A, 'recommendClassic'), build(B, A, 'recommendTeam')];
	const draftRows = [];
	for (let r = 0; r < R; r++) {
		const pick = C.map(list => list[Math.floor(rnd() * list.length)]);
		const team = pick.map(x => x.set), feats = {};
		for (const x of pick) for (const [k, v] of Object.entries(x.f)) feats[k] = (feats[k] || 0) + v;
		for (const [oi, opp] of opps.entries()) for (const lvl of ['easy', 'normal', 'hard']) {
			setAI(lvl);
			const w = play(team, opp, d * 1000 + r * 31 + oi * 7 + lvl.length);
			if (w) { const row = { d, lvl, opp: oi, f: feats, y: w === 'A' ? 1 : 0 }; draftRows.push(row); process.stdout.write(JSON.stringify(row) + '\n'); }
		}
	}
	rows.push(...draftRows);
	process.stderr.write(`\rdraft ${d + 1}/${N}: ${rows.length} battles   `);
}

