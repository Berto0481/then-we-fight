// 🏆 Tournaments: a whole bot-vs-bot match (draft, ✨ Recommend builds, bring 6, every battle choice, bans between
// games), played by Claudio's brain for both trainers. It runs in a hidden copy of the site (index.html?tsim=1, see
// TOUR.simFrame in tour.js), so it never touches the page you're using.
// TSIM.run({ mode, format, rounds, need, level, names: [a, b], trainers: [a, b] })
//   → { w: 0 | 1, sc: [games a, games b], games: [{ w, log: [lines] }] }
'use strict';
const TSIM = {};
TSIM.on = () => new URLSearchParams(location.search).has('tsim');
TSIM.run = async opt => {
	const sleep = ms => new Promise(r => setTimeout(r, ms));
	const need = opt.need || 2, doubles = opt.format === 'doubles';
	// (no settings written here: this copy shares the player's saved settings, which sync to their account; it plays
	// no sound and shows nothing anyway)
	CPU.fast = true;
	const saveName = CPU.name, saveLevel = CPU.level;
	CPU.name = opt.names[1];
	await CPU.start(opt.names[0]);
	await Promise.all([loadBattleEngine(), loadBuilderData(), loadRecommendData(), loadCalc()]);
	MODE = 'test';
	localRefresh = () => {}; render = () => {};
	LOCAL.act('settings', { settings: { mode: opt.mode, rounds: opt.rounds || 7, format: opt.format || 'singles', shinyOdds: 0, showPicks: false } }, 0); localRefresh();
	LOCAL.act('start', {}, 0); localRefresh();
	const side = { 0: { seen: { abilities: {} } }, 1: { seen: { abilities: {} } } };
	const as = (seat, fn) => {
		CPU.seat = seat; CPU.level = opt.level;
		Object.assign(CPU, side[seat]);
		try { return fn(); } finally { side[seat] = { ...side[seat], seen: CPU.seen, logAt: CPU.logAt, sets: CPU.sets, picks: CPU.picks }; }
	};
	try {
		// the draft, both seats
		for (let n = 0; n < 600; n++) {
			let moved = false;
			for (const seat of [0, 1]) if (LOCAL.view(seat).players[seat].stage !== 'done' && LOCAL.view(seat).players[seat].stage) { as(seat, () => CPU.draftStep()); moved = true; }
			if (!moved || LOCAL.state.phase === 'done') break;
			if (n % 20 === 19) await sleep(0);
		}
		if (LOCAL.state.phase !== 'done') throw new Error('the draft did not finish');
		// builds (Expert: the full ✨ Recommend, the others: the rules)
		for (const seat of [0, 1]) {
			CPU.seat = seat; CPU.level = opt.level; Object.assign(CPU, side[seat]); CPU.sets = null;
			MODE = 'cpu'; await CPU.build(); MODE = 'test';
			side[seat] = { ...side[seat], sets: CPU.sets };
			await sleep(0);
		}
		const team = seat => LOCAL.state.players[seat].team;
		const bans = [[], []], sc = [0, 0], games = [];
		for (let g = 1; g <= 2 * need + 2 && Math.max(...sc) < need; g++) {
			// each side brings 6 (as Claudio does), banned ones left out
			const teams = {};
			for (const seat of [0, 1]) as(seat, () => {
				const avail = team(seat).map((e, i) => i).filter(i => !bans[seat].includes(i)), n = Math.min(6, avail.length);
				let picks = avail;
				if (avail.length > n) picks = (CPU.lv() >= 1 ? CPU.withHisView(() => { const r = recommendParty(avail, n); return r ? r.picks : null; }) : null) || avail.slice(0, n);
				CPU.picks = picks.slice().sort((a, b) => a - b);
				CPU.seen = { abilities: {} }; CPU.guess = null; CPU._env = null; CPU.logAt = 0;
				teams[seat] = CPU.teamFor(CPU.picks);
			});
			const r = await TSIM.battle(teams, side, opt, doubles, g);
			games.push({ w: r.w, log: r.log });
			if (r.w === 0 || r.w === 1) {
				sc[r.w]++;
				const w = r.w, l = 1 - w;
				// the loser bans one of the winner's (their strongest), while the winner still has more than 6 left
				if (sc[w] < need && team(w).length - bans[w].length > 6) {
					const opts = (side[w].picks || []).filter(i => !bans[w].includes(i));
					if (opts.length) {
						CPU.level = opt.level;
						const i = CPU.best(opts, k => CPU.monValue(team(w)[k].final));
						bans[w].push(opts[i]);
					}
				}
				void l;
			}
		}
		const w = sc[0] >= need ? 0 : sc[1] >= need ? 1 : sc[0] > sc[1] ? 0 : sc[1] > sc[0] ? 1 : Math.random() < 0.5 ? 0 : 1;
		return { w, sc, games };
	} finally { CPU.name = saveName; CPU.level = saveLevel; MODE = 'menu'; }
};
// one battle: Claudio's choices for each side (for seat 0 he sees it mirrored, as p2: Expert's look-ahead needs p2,
// so an Expert on the p1 side plays with Hard's brain there)
TSIM.battle = async (teams, side, opt, doubles, game) => {
	const sleep = ms => new Promise(r => setTimeout(r, ms));
	const reqs = { p1: null, p2: null }, logs = { p1: [], p2: [] }, chosen = { p1: false, p2: false }, spec = [];
	const p1Seat = 0, p2Seat = 1;
	const b = new DraftBattleEngine.DraftBattle({ doubles, p1: { name: opt.names[0], team: teams[0], avatar: opt.trainers[0] }, p2: { name: opt.names[1], team: teams[1], avatar: opt.trainers[1] },
		onOutput: (who, text) => { if (who === 'p1' || who === 'p2') logs[who].push(...String(text).split('\n')); else if (who === 'spectator' && text) spec.push(...String(text).split('\n')); },
		onRequest: (who, req) => { reqs[who] = req; chosen[who] = false; },
		onEnd: () => {} });
	const B = b.battle;
	const flipped = new Proxy(B, { get: (t, k) => k === 'p1' ? t.p2 : k === 'p2' ? t.p1 : t[k] });
	const swapIds = l => l.replace(/p1/g, '\u0001').replace(/p2/g, 'p1').replace(/\u0001/g, 'p2');
	const realAction = hbAction;
	try {
		for (let k = 0; k < 3000 && !B.ended; k++) {
			let acted = false;
			for (const [who, seat] of [['p1', p1Seat], ['p2', p2Seat]]) {
				const req = reqs[who];
				if (!req || req.wait || chosen[who] || B.ended) continue;
				let choice = null;
				hbAction = async (s, type, data) => { choice = data && data.choice; return null; };
				HB = { battle: { battle: who === 'p1' ? flipped : B } };
				BT.status = { phase: 'battle', doubles, matchId: 'tsim', game };
				BT.req = { p1: null, p2: req }; BT.chosen = { p1: false, p2: false };
				BT.logs = { p1: [], p2: who === 'p1' ? logs.p1.map(swapIds) : logs.p2, spectator: [] };
				CPU.seat = seat; Object.assign(CPU, side[seat]);
				CPU.level = who === 'p1' && opt.level === 'expert' ? 'hard' : opt.level;
				MODE = 'cpu';
				try { await CPU.choose(); } catch (e) { console.warn('tsim choose', e); }
				MODE = 'test';
				side[seat] = { ...side[seat], seen: CPU.seen, logAt: CPU.logAt, sets: CPU.sets, picks: CPU.picks };
				chosen[who] = true; acted = true;
				if (b.choose(who, choice || 'default')) b.choose(who, 'default');
			}
			if (!acted) await sleep(0);
			else if (k % 10 === 9) await sleep(0);
		}
	} finally { hbAction = realAction; HB = null; }
	const w = B.winner === opt.names[0] ? 0 : B.winner === opt.names[1] ? 1 : -1;
	return { w, log: spec.length ? spec : logs.p1 };
};
// the hidden copy tells the page it's ready
if (typeof window !== 'undefined' && TSIM.on()) window.TSIM = TSIM;
