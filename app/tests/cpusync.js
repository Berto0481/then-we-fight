// A match vs Claudio started on one device and finished on another. Two pages ("PC" and "phone") share one
// stand-in database (in Node), signed in as the same player.
'use strict';
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 8127, BASE = `http://localhost:${PORT}/`;
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) failures++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// the stand-in database: documents by path, each with a version for transactions
const store = new Map();
const api = {
	get: p => { const d = store.get(p); return d ? { data: d.data, v: d.v } : null; },
	set: (p, data) => { const d = store.get(p); store.set(p, { data, v: (d ? d.v : 0) + 1 }); return true; },
	del: p => { store.delete(p); return true; },
	commit: (p, data, v) => { const d = store.get(p); if ((d ? d.v : 0) !== v) return false; if (data === null) store.delete(p); else store.set(p, { data, v: v + 1 }); return true; },
};
// in the page: an ACCOUNT.db with just what Claudio's sync uses
const MOCK = () => {
	const call = (f, ...a) => window.__db(f, JSON.stringify(a)).then(r => JSON.parse(r));
	const doc = p => ({
		get: async () => { const d = await call('get', p); return { data: () => d ? d.data : undefined, exists: !!d }; },
		set: data => call('set', p, JSON.parse(JSON.stringify(data))),
		delete: () => call('del', p),
		onSnapshot(cb) { let last = '?'; const t = setInterval(async () => { const d = await call('get', p); const k = JSON.stringify(d); if (k !== last) { last = k; cb({ data: () => d ? d.data : undefined }); } }, 150); return () => clearInterval(t); },
		_p: p,
	});
	ACCOUNT.db = {
		doc,
		async runTransaction(fn) {
			for (let i = 0; i < 5; i++) {
				let v = 0, write = null;
				const tx = { get: async ref => { const d = await call('get', ref._p); v = d ? d.v : 0; return { data: () => d ? d.data : undefined }; }, set: (ref, data) => { write = [ref._p, JSON.parse(JSON.stringify(data))]; }, delete: ref => { write = [ref._p, null]; } };
				await fn(tx);
				if (!write || await call('commit', write[0], write[1], v)) return;
			}
			throw new Error('contention');
		},
		collection: () => ({ add: async () => {} }),
	};
	ACCOUNT.profile = { uid: 'U1', name: 'Ash' };
	GROUP.on = () => true;
	GROUP.saveLook = async () => {};
	CPU.fast = true;
};

(async () => {
	const PUB = path.join(__dirname, '../public');
	const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.gif': 'image/gif' };
	const server = http.createServer((req, res) => {
		const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
		const file = path.join(PUB, rel);
		if (!file.startsWith(PUB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
		res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
		fs.createReadStream(file).pipe(res);
	}).listen(PORT);
	const browser = await chromium.launch();
	const errors = [];
	const open = async (label, ua) => {
		const ctx = await browser.newContext({ userAgent: ua }); // separate browsers: separate localStorage (and device ids)
		await ctx.addInitScript({ path: path.join(__dirname, 'fakepeer.js') }); // friends watching: PeerJS stand-in, pages in one browser
		await ctx.route(/unpkg\.com|vendor\/peerjs/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
		const page = await ctx.newPage();
		page.ctx = ctx;
		await page.exposeFunction('__db', (f, args) => JSON.stringify(api[f](...JSON.parse(args))));
		await page.addInitScript(() => { window.ATWF_NO_AUTH = true; window.ATWF_NO_AUTO_REWARDS = true; });
		await page.route(/gstatic\.com\/firebasejs/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
		await page.route(/pages\.dev|pokemonshowdown\.com|pokestats|githubusercontent/, r => r.fulfill({ status: 404, body: '' }));
		page.on('pageerror', e => { if (!/play\(\) request was interrupted/.test(String(e))) errors.push(`${label}: ${e}`); });
		page.on('dialog', d => d.accept());
		await page.goto(BASE);
		await page.waitForFunction(() => typeof CPU !== 'undefined' && document.querySelector('#cpuBtn'));
		await page.evaluate(MOCK);
		await page.evaluate(() => { CPU.cloudStarted = false; return CPU.cloudStart(); });
		return page;
	};
	const humanStep = `(() => {
		const p = LOCAL.view(0).players[0];
		if (p.stage === 'done') return false;
		const a = (t, d = {}) => { LOCAL.act(t, d, 0); localRefresh(); };
		if (p.stage === 'roll') a('roll'); else if (p.stage === 'pickMon') a('pickMon', { index: 0 }); else if (p.stage === 'chooseEvo') a('chooseEvo', { index: p.options.length - 1 });
		else if (p.stage === 'pickInnate') { const k = p.innatePicks.findIndex(x => x === null); if (k >= 0) a('pickInnate', { slot: k, index: 0 }); else a('lockAbilities'); }
		return true;
	})()`;
	const playTurns = (page, n) => page.evaluate(async n => {
		if (!BT.status || BT.status.phase !== 'battle') {
			if (!BUILD || BUILD.seat !== 0 || !BUILD.sets.every(x => x.moves.some(Boolean))) { await openBuilder(0); const rec = recommendTeam(); BUILD.sets = BUILD.team.map((e, i) => rec.sets[i] || BUILD.sets[i]); saveSets(); }
			const picks = BUILD.team.map((e, i) => i).filter(i => !myBans(0).includes(i)).slice(0, 6);
			await hbAction(0, 'ready', { team: battleSets(picks), picks, avatar: null });
		}
		let done = 0;
		for (let i = 0; i < 40000 && done < n; i++) {
			const st = BT.status;
			if (!st || st.matchWinner === 0 || st.matchWinner === 1 || MODE !== 'cpu') break;
			if (st.banPending && st.banPending.by === 0) { await hbAction(0, 'ban', { index: st.banPending.options[0].i }); continue; }
			if ((st.phase === 'over' || (st.phase === 'waiting' && !st.ready[0])) && !st.banPending) {
				if (!BUILD || BUILD.seat !== 0 || !BUILD.sets.every(x => x.moves.some(Boolean))) { await openBuilder(0); const rec = recommendTeam(); BUILD.sets = BUILD.team.map((e, i) => rec.sets[i] || BUILD.sets[i]); saveSets(); }
				const picks = BUILD.team.map((e, i) => i).filter(i => !myBans(0).includes(i)).slice(0, 6);
				await hbAction(0, 'ready', { team: battleSets(picks), picks, avatar: null }); continue;
			}
			const r = BT.req.p1;
			if (st.phase === 'battle' && r && !r.wait && !BT.chosen.p1) { await hbAction(0, 'choose', { choice: 'default' }); done++; }
			await new Promise(r => setTimeout(r, 3));
		}
		return done;
	}, n);
	const state = page => page.evaluate(() => ({ mode: MODE, turn: HB && HB.battle && HB.battle.battle ? HB.battle.battle.turn : null, score: BT.status ? BT.status.score.join('-') : null,
		teams: LOCAL ? LOCAL.state.players.map(p => p.team.map(e => e.final && e.final.n).join(',')).join(' | ') : null, card: (document.querySelector('.cpuresume') || {}).textContent || null }));
	try {
		const pc = await open('PC', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120');
		const phone = await open('phone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148');
		// on the PC: draft, build, a few turns
		await pc.evaluate(async step => { CPU.setLevel('hard'); await CPU.start('Ash');
			LOCAL.act('settings', { settings: { mode: 'innate', rounds: 7, shinyOdds: 0 } }, 0); localRefresh(); LOCAL.act('start', {}, 0); localRefresh();
			for (let i = 0; i < 300; i++) { if (!eval(step) && LOCAL.state.phase === 'done') break; await new Promise(r => setTimeout(r, 10)); }
			for (let i = 0; i < 200 && !CPU.sets; i++) await new Promise(r => setTimeout(r, 25)); }, humanStep);
		await playTurns(pc, 3);
		await sleep(600); await pc.evaluate(() => CPU.cloudFlush()); await sleep(600);
		const onPc = await state(pc);
		ok(!!store.get('members/U1/cpu/match'), 'the match is saved to the account');
		// a friend watches the match: it's in the open rooms as Ash vs Claudio, and the spectator gets the draft and the battle
		const room = (store.get('rooms/U1') || {}).data || {};
		ok(room.friend === true && room.friendName === 'Claudio (Hard)' && room.phase === 'battle' && room.code === await pc.evaluate(() => NET.code),
			`the match vs Claudio is listed for friends to watch (${JSON.stringify(room)})`);
		const friend = await pc.ctx.newPage();
		await friend.addInitScript(() => { window.ATWF_NO_AUTH = true; window.ATWF_NO_AUTO_REWARDS = true; });
		friend.on('pageerror', e => { if (!/play\(\) request was interrupted/.test(String(e))) errors.push(`friend: ${e}`); });
		await friend.goto(BASE);
		await friend.waitForFunction(() => typeof watchRoom === 'function');
		await friend.evaluate(c => watchRoom(c), room.code);
		await friend.waitForFunction(() => S && S.phase === 'done' && BT.status && BT.logs.spectator.some(l => l.startsWith('|move|')), null, { timeout: 15000 }).catch(() => {});
		const seen = await friend.evaluate(() => ({ mode: MODE, phase: S && S.phase, names: S && S.players.map(p => p.name), moves: BT.logs.spectator.filter(l => l.startsWith('|move|')).length, req: !!(BT.req && (BT.req.p1 || BT.req.p2)) }));
		const pcMoves = await pc.evaluate(() => BT.logs.spectator.filter(l => l.startsWith('|move|')).length);
		await playTurns(pc, 2); await sleep(800);
		const later = await friend.evaluate(() => BT.logs.spectator.filter(l => l.startsWith('|move|')).length);
		ok(seen.mode === 'watch' && seen.phase === 'done' && String(seen.names) === 'Ash,Claudio' && seen.moves === pcMoves && !seen.req && later > seen.moves,
			`a friend watches it live: the teams, the battle so far, then the new turns, no move choices (${JSON.stringify({ ...seen, pcMoves, later })})`);
		await friend.close();
		// the phone sees it
		await sleep(500);
		await phone.evaluate(() => render());
		let ph = await state(phone);
		ok(ph.card && /last played on a computer/.test(ph.card) && new RegExp(onPc.score.replace('-', '–')).test(ph.card), `the phone offers it: "${(ph.card || '').replace(/\s+/g, ' ').trim()}"`);
		// resume on the phone: same battle; the PC stops
		await phone.click('#cpuResume');
		await phone.waitForFunction(() => MODE === 'cpu' && BT.status);
		await sleep(1500);
		ph = await state(phone);
		const pcAfter = await state(pc);
		ok(ph.turn === onPc.turn && ph.teams === onPc.teams && ph.score === onPc.score, `the phone is on the same turn (${ph.turn}) with the same teams and score`);
		const pcMsg = await pc.evaluate(() => (document.querySelector('.modal h2') || {}).textContent || '');
		ok(pcAfter.mode === 'menu' && /another device/.test(pcMsg), `the PC stopped: "${pcMsg}"`);
		// the PC can't overwrite the phone's match after that
		const before = JSON.stringify(store.get('members/U1/cpu/match'));
		await pc.evaluate(() => { try { CPU.save(); } catch (e) {} }); await sleep(600);
		ok(JSON.stringify(store.get('members/U1/cpu/match')) === before, 'the PC no longer writes to the match');
		// play on and finish on the phone: the save disappears everywhere
		await playTurns(phone, 4000);
		await sleep(1200);
		const end = await phone.evaluate(() => ({ done: BT.status && (BT.status.matchWinner === 0 || BT.status.matchWinner === 1), saved: !!CPU.saved(),
			phase: BT.status.phase, ready: BT.status.ready, r1: BT.req.p1 && Object.keys(BT.req.p1).join(), r1wait: BT.req.p1 && BT.req.p1.wait, r2: BT.req.p2 && Object.keys(BT.req.p2).join(), c: BT.chosen, timer: !!CPU.timer, busy: CPU.busy, next: CPU.next(), last: BT.logs.p1.slice(-5) }));
		ok(end.done && !end.saved && !store.get('members/U1/cpu/match'), 'finished on the phone: the save is gone from the account' + (end.done && !end.saved ? '' : ' ' + JSON.stringify(end) + ' ' + JSON.stringify(await state(phone)) + ' modal:' + await phone.evaluate(() => (document.querySelector('.modal h2') || {}).textContent)));
		await pc.evaluate(() => render()); await sleep(400);
		ok(!(await state(pc)).card, 'and the PC no longer offers it');
		// abandon on one device clears it on the other
		await pc.evaluate(async step => { await CPU.start('Ash'); LOCAL.act('start', {}, 0); localRefresh(); eval(step); eval(step); }, humanStep);
		await sleep(600); await pc.evaluate(() => CPU.cloudFlush()); await sleep(600);
		await phone.evaluate(() => { leaveOnline(); }); // the phone goes back to the menu (its finished match)
		await sleep(400); await phone.evaluate(() => render());
		ok(/draft in progress/.test((await state(phone)).card || ''), 'a new match on the PC shows up on the phone');
		await phone.click('#cpuAbandon'); await sleep(700);
		ok(!store.get('members/U1/cpu/match'), 'abandoned on the phone: gone from the account');
		const pcEnded = await pc.evaluate(() => ({ mode: MODE, msg: (document.querySelector('.modal:last-child h2') || {}).textContent || '' }));
		ok(pcEnded.mode === 'menu' && /ended on another device/.test(pcEnded.msg), `the PC, still in that match, stopped: "${pcEnded.msg}"`);
		ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
	} catch (e) { ok(false, 'crashed: ' + e.message); }
	await browser.close(); server.close();
	console.log(failures ? `\n${failures} failed` : '\nall passed');
	process.exit(failures ? 1 : 0);
})();
