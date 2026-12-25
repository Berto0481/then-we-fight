// Bo3 matches the way the site plays them: 7 drafted each, built once (no changes between games), 6 brought per game
// (✨ Recommend 6's pick), and the loser of a game bans one of the Pokémon the winner brought, for the rest of the match.
// Compares this recommend.js ("new") with BASE=<another recommend.js> ("old"): each draft is played twice, new as A
// and as B, both sides with the same battle AI (Hard). Counts matches and games won by the new builds.
//   BASE=/tmp/old-recommend.js node tools/bo3-eval.js <drafts> <mode> <seed>
'use strict';
process.env.LIBONLY = '1';
if (!process.env.TEAM) process.env.TEAM = '7';
const N = +process.argv[2] || 1, MODE = process.argv[3] || 'standard', SEED = +process.argv[4] || 1;
process.env.MODE = MODE;
const L = require('./rec-eval.js');
if (!L.baseCtx) throw new Error('BASE=<old recommend.js> needed');
L.setAI('hard');
const FN = process.env.EVALFN || 'recommendTeam';
// ✨ Recommend 6 in a given version: who to bring from `avail`
function party(c, team, opp, sets, avail, plan) {
	if (avail.length <= 6) return avail;
	c.__t = team; c.__o = opp; c.__sets = sets; c.__avail = avail; c.__plan2 = plan || null;
	const r = require('vm').runInContext(`(() => {
		S = { settings: { format: 'singles' }, players: [{ team: __t }, { team: __o }] };
		BUILD = { seat: 0, team: __t, sets: __sets.map(s => ({ item: s.item, moves: s.moves.concat(['', '', '', '']).slice(0, 4), nature: s.nature, evs: s.evs, ivs: s.ivs, level: 50, tera: s.teraType })) };
		BUILD.plan = typeof planFp === 'function' && __plan2 ? { ...__plan2, fp: planFp(BUILD.sets) } : null;
		const r = recommendParty(__avail.slice(), 6); return r && r.picks ? r.picks.slice() : null; })()`, c);
	return r && r.length === 6 ? r : avail.slice(0, 6);
}
// who did the KOs: an opposing faint while a Pokémon was in counts for it
function kos(B, side) {
	const act = {}, cnt = {};
	for (const l of B.log) {
		const p = l.split('|');
		if (p[1] === 'switch' || p[1] === 'drag') act[p[2].slice(0, 2)] = p[2].split(': ')[1];
		if (p[1] === 'faint' && p[2].slice(0, 2) !== side) { const who = act[side]; if (who) cnt[who] = (cnt[who] || 0) + 1; }
	}
	return cnt;
}
const bst = e => e.final.st.reduce((a, b) => a + b, 0);
function match(teams, sets, ctxs, seed, plans) { // teams[0]=A side entries, sets[k] built sets, ctxs[k] the version for Recommend 6
	const bans = [[], []], wins = [0, 0];
	let lastWinner = null, g = 0;
	while (wins[0] < 2 && wins[1] < 2 && g < 7) {
			const picks = [0, 1].map(k => party(ctxs[k], teams[k], teams[1 - k], sets[k], teams[k].map((_, i) => i).filter(i => !bans[k].includes(i)), plans && plans[k]));
		const w = L.play(picks[0].map(i => sets[0][i]), picks[1].map(i => sets[1][i]), seed + g * 101);
		g++;
		if (!w) continue; // a tie: replay
		const k = w === 'A' ? 0 : 1; wins[k]++;
		if (wins[k] >= 2) break;
		if (teams[k].length - bans[k].length > 6) { // the loser bans one of the winner's six: the one with most KOs (then the biggest stats)
			const B = global.__lastB, ko = kos(B, k === 0 ? 'p1' : 'p2');
			const cand = picks[k].slice().sort((a, b) => ((ko[sets[k][b].species] || 0) - (ko[sets[k][a].species] || 0)) || (bst(teams[k][b]) - bst(teams[k][a])));
			bans[k].push(cand[0]);
		}
		lastWinner = k;
	}
	return { wins, games: g };
}
const res = { mw: 0, ml: 0, gw: 0, gl: 0 };
for (let d = 0; d < N; d++) {
	const s = SEED * 100003 + d * 7919;
	L.reseed(s);
	const [A, B] = L.draft();
	const P = c => c.__plan || null;
	const aNew = L.build(A, B, FN), pANew = P(L.ctx), bNew = L.build(B, A, FN), pBNew = P(L.ctx);
	const aOld = L.build(A, B, FN, L.baseCtx), pAOld = P(L.baseCtx), bOld = L.build(B, A, FN, L.baseCtx), pBOld = P(L.baseCtx);
	for (const [sa, sb, ca, cb, newK, pa, pb] of [[aNew, bOld, L.ctx, L.baseCtx, 0, pANew, pBOld], [aOld, bNew, L.baseCtx, L.ctx, 1, pAOld, pBNew]]) {
		const r = match([A, B], [sa, sb], [ca, cb], d * 1000 + 17, [pa, pb]);
		if (r.wins[newK] >= 2) res.mw++; else if (r.wins[1 - newK] >= 2) res.ml++;
		res.gw += r.wins[newK]; res.gl += r.wins[1 - newK];
	}
	if (!process.env.QUIET) process.stderr.write(`\r${MODE} ${d + 1}/${N}: matches ${res.mw}-${res.ml}, games ${res.gw}-${res.gl}   `);
}
console.log(JSON.stringify({ mode: MODE, seed: SEED, ...res }));
