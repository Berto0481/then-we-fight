// Claudio vs Claudio: does each difficulty clearly beat the one below it?
// Both seats are played by Claudio's own code (draft, ✨ Recommend build, choosing 6, team preview, every battle
// choice), each at its own level, in the real app (headless browser, no sound). Each pairing plays the same number
// of games from each seat. Run from app/tools:  node claudio-arena.js [games per pairing] [modes]
//   e.g. node claudio-arena.js 40 innate,standard,fusion
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const PUB = path.join(__dirname, '../public'), PORT = +process.env.PORT || 8177; // PORT: to run several at once
const GAMES = Number(process.argv[2] || 30), MODES = (process.argv[3] || 'innate,standard,fusion').split(',');
const PAIRS = (process.argv[4] || 'easy-normal,normal-hard,easy-hard').split(',').map(p => p.split('-'));
const MIRROR = process.argv[5] === 'mirror';
const FORMAT = process.env.FORMAT === 'doubles' ? 'doubles' : 'singles'; // FORMAT=doubles: Doubles battles
// W1: changes to ✨ Recommend's settings (REC_W) for one side only (it alternates seats, as Expert plays best from p2), e.g. W1='{"tbD":0}' (an A/B test of one change, same levels)
let seat0W = 0, seat1W = 0;
// (also k=v,k=v: W1=tbD=0)
const W1 = !process.env.W1 ? null : process.env.W1.trim().startsWith('{') ? JSON.parse(process.env.W1)
	: Object.fromEntries(process.env.W1.split(',').map(kv => kv.split('=')).map(([k, v]) => [k, JSON.parse(v)]));
const parseW = v => !v ? null : v.trim().startsWith('{') ? JSON.parse(v) : Object.fromEntries(v.split(',').map(kv => kv.split('=')).map(([k, x]) => [k, JSON.parse(x)]));
const W0 = parseW(process.env.W0);
// DW1: the Doubles rulebook's numbers (DBL.W) for the changed side; DWLIST: variants separated by ';', one per worker
// (JOBI picks it), e.g. DWLIST='prThreat=60;prThreat=20;allyHurt=55'
const DWL = (process.env.DWLIST || '').split(';').filter(Boolean);
const DW1 = DWL.length ? parseW(DWL[(+process.env.JOBI || 0) % DWL.length]) : parseW(process.env.DW1);
const CPU1 = parseW(process.env.CPU1), CPU0 = parseW(process.env.CPU0); // CPU0: the same for the other side
const AB_P2 = process.env.AB_P2 === '1'; // the changed side always plays p2 (where Claudio sits on the site; Expert's look-ahead needs it) // CPU1: settings on Claudio himself for the changed side, e.g. CPU1=noDblLook=1 (Expert without the Doubles look-ahead) // W0: the same for the other side
const PICKS = process.env.PICKS === '1';
const OLDDBL1 = process.env.OLDDBL1 === '1'; // OLDDBL1=1: seat 1 plays Doubles the old way (without cpu-doubles.js), to measure it // PICKS=1: each side sees the other's picks (so ✨ Recommend's team builder runs: it needs their team)
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.css': 'text/css' };
const server = http.createServer((req, res) => {
	const file = path.join(PUB, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
	if (!file.startsWith(PUB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
	res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res);
}).listen(PORT);

// one game in the page: levels = { 0: seat 0's level, 1: seat 1's }
async function oneGame(levels, mode, mirror, format, w1, picks, oldDbl1, wSeat, w0, cpu1, dw1, cpu0) {
	const doubles = format === 'doubles';
	const sleep = ms => new Promise(r => setTimeout(r, ms));
	localStorage.setItem('dr-cpu-talk', '0'); localStorage.setItem('dr-vol-fx', '0'); localStorage.setItem('dr-vol-music', '0');
	CPU.fast = true;
	await CPU.start('Rival');
	await Promise.all([loadBattleEngine(), loadBuilderData(), loadRecommendData(), loadCalc()]);
	MODE = 'test'; // nothing runs on its own: this script drives both seats
	localRefresh = () => {}; render = () => {}; // no screen updates needed
	LOCAL.act('settings', { settings: { mode, rounds: 7, format, shinyOdds: 0, showPicks: !!picks } }, 0); localRefresh();
	LOCAL.act('start', {}, 0); localRefresh();
	const side = { 0: { seen: { abilities: {} } }, 1: { seen: { abilities: {} } } };
	if (!window.__rtWrapped) { window.__rtWrapped = 1; const rt = recommendTeam; recommendTeam = (...a) => { const t = Date.now(); const r = rt(...a); if (window.__dbg) console.log('search took', Date.now() - t, 'ms, searched', !!r.searched, 'format', S.settings.format, 'opp', (S.players[1 - BUILD.seat].team || []).length); return r; }; }
	const as = (seat, fn) => { // run fn as Claudio in `seat`, at that seat's level
		CPU.seat = seat; CPU.level = levels[seat];
		Object.assign(CPU, side[seat]);
		try { return fn(); } finally { side[seat] = { seen: CPU.seen, logAt: CPU.logAt, sets: CPU.sets, picks: CPU.picks }; }
	};
	// draft, both seats
	for (let n = 0; n < 400; n++) {
		let moved = false;
		for (const seat of [0, 1]) if (LOCAL.view(seat).players[seat].stage !== 'done' && LOCAL.view(seat).players[seat].stage) { as(seat, () => CPU.draftStep()); moved = true; }
		if (!moved || LOCAL.state.phase === 'done') break;
	}
	if (LOCAL.state.phase !== 'done') return { err: 'draft did not finish: ' + LOCAL.state.players.map(p => p.stage).join('/') };
	// build, then choose 6 (as CPU.ready does)
	const teams = {};
	for (const seat of [0, 1]) {
		CPU.seat = seat; CPU.level = levels[seat]; Object.assign(CPU, side[seat]); CPU.sets = null;
		const wSave = {};
		const wx = seat === wSeat ? w1 : w0;
		if (wx) for (const k of Object.keys(wx)) { wSave[k] = REC_W[k]; REC_W[k] = wx[k]; }
		try { MODE = 'cpu'; await CPU.build(); MODE = 'test'; } finally { for (const k of Object.keys(wSave)) REC_W[k] = wSave[k]; }
		side[seat] = { ...side[seat], sets: CPU.sets };
		if (window.__dbg) console.log('SETS seat ' + seat + ': ' + CPU.sets.map((x, i) => `${LOCAL.state.players[seat].team[i].final.n} @ ${x.item}: ${(x.moves || []).filter(Boolean).join('/')}`).join(' | '));
		as(seat, () => {
			const team = LOCAL.state.players[seat].team, avail = team.map((e, i) => i), n = Math.min(6, avail.length);
			let picks = avail;
			if (avail.length > n) {
				if (CPU.lv() >= 1) picks = CPU.withHisView(() => { const r = recommendParty(avail, n); return r ? r.picks : null; }) || avail.slice(0, n);
				else picks = avail.slice().sort((a, b) => CPU.monValue(team[b].final) - CPU.monValue(team[a].final)).slice(0, n);
			}
			CPU.picks = picks.slice().sort((a, b) => a - b);
			teams[seat] = CPU.teamFor(CPU.picks);
		});
	}
	if (mirror) { // the same team on both sides: only the battle decisions differ
		LOCAL.state.players[1].team = LOCAL.state.players[0].team;
		side[1] = { ...side[1], sets: side[0].sets, picks: side[0].picks };
		teams[1] = JSON.parse(JSON.stringify(teams[0]));
	}
	// battle: Claudio's choices for each side; for seat 0 he sees the battle mirrored (his side as p2)
	const reqs = { p1: null, p2: null }, logs = { p1: [], p2: [] }, chosen = { p1: false, p2: false };
	let ended = false, winner = null;
	// Claudio always plays as p2 on the site; Expert's look-ahead copies the battle, so it can't use the flipped view: the
	// Expert seat goes on the p2 side (the other levels only read the battle and play from the flipped view fine)
	const p2Seat = levels[0] === 'expert' && levels[1] !== 'expert' ? 0 : 1, p1Seat = 1 - p2Seat;
	const b = new DraftBattleEngine.DraftBattle({ doubles, p1: { name: 'Seat' + p1Seat, team: teams[p1Seat] }, p2: { name: 'Seat' + p2Seat, team: teams[p2Seat] },
		onOutput: (who, text) => { if (who === 'p1' || who === 'p2') logs[who].push(...String(text).split('\n')); },
		onRequest: (who, req) => { reqs[who] = req; chosen[who] = false; },
		onEnd: r => { ended = true; winner = r.winner; } });
	const B = b.battle;
	const flipped = new Proxy(B, { get: (t, k) => k === 'p1' ? t.p2 : k === 'p2' ? t.p1 : t[k] });
	const swapIds = l => l.replace(/p1/g, '\u0001').replace(/p2/g, 'p1').replace(/\u0001/g, 'p2');
	const realAction = hbAction;
	let refused = 0;
	try {
		for (let k = 0; k < 2000 && !B.ended; k++) {
			let acted = false;
			for (const [who, seat] of [['p1', p1Seat], ['p2', p2Seat]]) {
				const req = reqs[who];
				if (!req || req.wait || chosen[who] || B.ended) continue;
				let choice = null;
				hbAction = async (s, type, data) => { choice = data && data.choice; return null; };
				HB = { battle: { battle: who === 'p1' ? flipped : B } };
				BT.status = { phase: 'battle', doubles, matchId: 'arena', game: 1 };
				BT.req = { p1: null, p2: req }; BT.chosen = { p1: false, p2: false };
				BT.logs = { p1: [], p2: who === 'p1' ? logs.p1.map(swapIds) : logs.p2, spectator: [] };
				CPU.seat = seat; CPU.level = levels[seat]; Object.assign(CPU, side[seat]);
				CPU.noDbl = !!(oldDbl1 && seat === wSeat);
				const cSave = {};
				const cx = seat === wSeat ? cpu1 : cpu0;
				if (cx) for (const k of Object.keys(cx)) { cSave[k] = CPU[k]; CPU[k] = cx[k]; }
				const dSave = {};
				if (dw1 && seat === wSeat && typeof DBL !== 'undefined') for (const k of Object.keys(dw1)) { dSave[k] = DBL.W[k]; DBL.W[k] = dw1[k]; }
				const tt = Date.now();
				try { MODE = 'cpu'; await CPU.choose(); MODE = 'test'; } finally { for (const k of Object.keys(cSave)) CPU[k] = cSave[k]; for (const k of Object.keys(dSave)) DBL.W[k] = dSave[k]; }
				window.__think = Math.max(window.__think || 0, Date.now() - tt);
				CPU.noDbl = false;
				side[seat] = { seen: CPU.seen, logAt: CPU.logAt, sets: CPU.sets, picks: CPU.picks };
				if (window.__trace) { const me = (who === 'p1' ? B.p1 : B.p2).active, fo = (who === 'p1' ? B.p2 : B.p1).active; console.log(`TRACE T${B.turn} seat${seat} [${me.map(p => p ? p.name + ' ' + Math.round(p.hp / p.maxhp * 100) + '% (' + p.moveSlots.map(m => m.id).join(',') + ')' : '-').join(' + ')}] vs [${fo.map(p => p ? p.name + ' ' + Math.round(p.hp / p.maxhp * 100) + '%' : '-').join(' + ')}] => ${choice}`); }
				chosen[who] = true; acted = true;
				let err = b.choose(who, choice || 'default');
				if (err) { refused++; b.choose(who, 'default'); }
			}
			if (!acted) await sleep(0);
		}
	} finally { hbAction = realAction; HB = null; }
	const w = B.winner === 'Seat0' ? 0 : B.winner === 'Seat1' ? 1 : -1;
	return { w, turns: B.turn, refused, teams: [0, 1].map(s => teams[s].map(x => x.species).join(', ')) };
}

(async () => {
	const browser = await chromium.launch();
	const page = await browser.newPage();
	await page.addInitScript(() => { window.ATWF_NO_AUTH = true; });
	await page.route(/gstatic\.com\/firebasejs/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
	await page.route(/pages\.dev|pokemonshowdown\.com|pokestats|githubusercontent/, r => r.fulfill({ status: 404, body: '' }));
	page.on('dialog', d => d.dismiss());
	if (process.env.DBG) { await page.addInitScript(() => { window.__dbg = 1; }); }
	if (process.env.TRACE) await page.addInitScript(() => { window.__trace = 1; });
	if (process.env.DBG) page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning' || /search|SETS|TRACE/.test(m.text())) console.log('PAGE', m.type(), m.text().slice(0, 600)); });
	await page.goto(`http://localhost:${PORT}/`);
	await page.waitForFunction(() => typeof CPU !== 'undefined' && document.querySelector('#cpuBtn'));
	await page.evaluate(`window.__oneGame = ${oneGame.toString()}`);
	const t0 = Date.now();
	for (const [lo, hi] of PAIRS) {
		let hiW = 0, loW = 0, none = 0, refused = 0, errs = 0, turns = 0;
		const byMode = {};
		for (let g = 0; g < GAMES; g++) {
			const mode = MODES[g % MODES.length], hiSeat = g % 2; // alternate seats
			const levels = hiSeat ? { 0: lo, 1: hi } : { 0: hi, 1: lo };
			const r = await page.evaluate(([lv, m, mi, f, w, pk, od, ws, w0, c1, d1, c0]) => window.__oneGame(lv, m, mi, f, w, pk, od, ws, w0, c1, d1, c0), [levels, mode, MIRROR, FORMAT, W1, PICKS, OLDDBL1, AB_P2 ? 1 : hiSeat, W0, CPU1, DW1, CPU0]).catch(e => ({ err: String(e).slice(0, 200) }));
			if (r.err) { errs++; console.log('  error:', r.err); continue; }
			refused += r.refused; turns += r.turns;
			const bm = byMode[mode] = byMode[mode] || [0, 0];
			if (r.w === -1) none++; else if (r.w === hiSeat) { hiW++; bm[0]++; } else { loW++; bm[1]++; }
			const ws = AB_P2 ? 1 : hiSeat;
			if (r.w === ws) seat1W++; else if (r.w === 1 - ws) seat0W++; // the changed side (W1 / OLDDBL1) alternates seats with hiSeat
			if (process.env.SHOW) console.log(JSON.stringify(r));
		}
		const pct = hiW / Math.max(1, hiW + loW) * 100;
		console.log(`${hi} vs ${lo}: ${hi} wins ${hiW}–${loW} (${pct.toFixed(0)}%)${none ? `, ${none} unfinished` : ''}${errs ? `, ${errs} errors` : ''} · by mode: ${Object.entries(byMode).map(([m, [a, b]]) => `${m} ${a}–${b}`).join(', ')} · ${(turns / Math.max(1, GAMES - errs)).toFixed(0)} turns/game${refused ? ` · ${refused} refused choices` : ''}`);
	}
	if (process.env.SHOW) console.log('slowest choice', await page.evaluate(() => window.__think), 'ms');
	if (W1 || OLDDBL1 || CPU1 || DW1) console.log(`seat 0 (normal settings${W0 ? ' ' + JSON.stringify(W0) : ''}) ${seat0W} – seat 1 (W1 ${JSON.stringify(W1 || CPU1 || DW1 || { oldDoubles: 1 })}) ${seat1W}`);
	console.log(`(${((Date.now() - t0) / 1000).toFixed(0)}s)`);
	await browser.close(); server.close();
})();
