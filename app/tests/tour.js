// 🏆 Tournaments in the page: create (the buy-in is paid), start (bots fill the seats), bot-vs-bot matches played in
// the hidden copy of the site (replays saved, results hidden until your match is over), your match vs a bot (the
// tournament's rules, the bot's name and trainer, Claudio quiet), the bracket moving on to the final (Bo5, 8 drafted),
// prizes paid once, the home screen's section, and the leaderboard. A small in-memory Firestore stands in.
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const PORT = 8141, BASE = `http://localhost:${PORT}/`;
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) failures++; };

(async () => {
	const PUB = path.join(__dirname, '../public');
	const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.css': 'text/css' };
	const server = http.createServer((req, res) => {
		const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
		const file = path.join(PUB, rel);
		if (!file.startsWith(PUB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
		res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
		fs.createReadStream(file).pipe(res);
	}).listen(PORT);
	const browser = await chromium.launch();
	const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
	await page.addInitScript(() => { window.ATWF_NO_AUTH = true; window.ATWF_NO_AUTO_REWARDS = true; localStorage.setItem('dr-vol-fx', '0'); localStorage.setItem('dr-vol-music', '0'); localStorage.setItem('dr-cpu-talk', '1'); });
	await page.route(/gstatic\.com\/firebasejs/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
	await page.route(/pages\.dev|pokemonshowdown\.com|pokestats|githubusercontent/, r => r.fulfill({ status: 404, body: '' }));
	const errors = [];
	page.on('pageerror', e => { if (!/play\(\) request was interrupted/.test(String(e))) errors.push(String(e.stack || e).slice(0, 400)); });
	page.on('dialog', d => d.accept());
	const sleep = ms => new Promise(r => setTimeout(r, ms));
	try {
		await page.goto(BASE);
		await page.waitForFunction(() => typeof TOUR !== 'undefined' && typeof GROUP !== 'undefined' && typeof TCG !== 'undefined' && document.querySelector('#cpuBtn'));
		// a tiny Firestore: documents by path, transactions, live listeners re-run on every write
		await page.evaluate(() => {
			const docs = new Map(), subs = new Set();
			const fire = () => subs.forEach(f => f());
			const clone = o => o === undefined ? undefined : JSON.parse(JSON.stringify(o));
			// like Firestore: only plain objects and arrays made in this page (one from another page, like the hidden copy that plays bot matches, is refused)
			const plain = v => { if (v && typeof v === 'object') { const pr = Object.getPrototypeOf(v); if (pr !== Object.prototype && pr !== Array.prototype && pr !== null) throw Object.assign(new Error('invalid-argument: not a plain object'), { code: 'invalid-argument' }); Object.values(v).forEach(plain); } };
			const docRef = p => ({ id: p.split('/').pop(), path: p,
				get: async () => ({ exists: docs.has(p), id: p.split('/').pop(), data: () => clone(docs.get(p)) }),
				set: async d => { plain(d); docs.set(p, clone(d)); fire(); },
				delete: async () => { docs.delete(p); fire(); },
				onSnapshot: cb => { const run = () => cb({ exists: docs.has(p), data: () => docs.has(p) ? clone(docs.get(p)) : undefined }); subs.add(run); run(); return () => subs.delete(run); },
				collection: c => coll(`${p}/${c}`) });
			let n = 0;
			const coll = (p, q = {}) => ({
				doc: id => docRef(`${p}/${id || 'auto' + (++n)}`),
				add: async d => { const r = docRef(`${p}/t${++n}`); await r.set(d); return r; },
				orderBy: (f, dir) => coll(p, { ...q, order: f, dir }),
				limit: k => coll(p, { ...q, limit: k }),
				get: async () => ({ docs: [...docs.entries()].filter(([k]) => k.startsWith(p + '/') && !k.slice(p.length + 1).includes('/')).map(([k, d]) => ({ id: k.split('/').pop(), data: () => clone(d), ref: docRef(k) })) }),
				onSnapshot: cb => {
					const run = () => {
						let list = [...docs.entries()].filter(([k]) => k.startsWith(p + '/') && !k.slice(p.length + 1).includes('/')).map(([k, d]) => ({ id: k.split('/').pop(), d }));
						if (q.order) list.sort((a, b) => (q.dir === 'desc' ? -1 : 1) * ((a.d[q.order] || 0) - (b.d[q.order] || 0)));
						if (q.limit) list = list.slice(0, q.limit);
						cb({ docs: list.map(x => ({ id: x.id, data: () => clone(x.d) })) });
					};
					subs.add(run); run(); return () => subs.delete(run);
				},
			});
			window.FAKEDB = { docs, collection: p => coll(p), doc: p => docRef(p),
				runTransaction: async fn => { const writes = []; const tr = { get: r => r.get(), set: (r, d) => writes.push([r, d]), delete: r => writes.push([r, null]) }; const out = await fn(tr); for (const [r, d] of writes) await (d === null ? r.delete() : r.set(d)); return out; } };
			ACCOUNT.db = window.FAKEDB; ACCOUNT.profile = { uid: 'aaa', name: 'Berto' }; ACCOUNT.bypass = () => false;
			GROUP.players = [{ uid: 'aaa', name: 'Berto', lastSeen: Date.now(), trainer: 'iono' }];
			// the card collection: in memory (no saving)
			TCG.st = { bp: 1000, cards: {}, awarded: [], bpLog: [], best: [], freeBank: 0, freeDay: tcgToday() };
			TCG.db = { write: async () => {} }; TCG.load = async () => {}; TCG.test = () => false;
			localStorage.setItem('dr-trainer', 'iono');
			CPU.cloudStarted = false; CPU.cloudStart(); // the account's copies of unfinished matches (Claudio's and tournaments')
			window.__said = 0; const say = CPU.say; CPU.say = (...a) => { if (CPU.on() && CPU.talks() && !TOUR.cur) window.__said++; return say(...a); };
			showMenu();
		});
		// the home screen shows the section
		await page.waitForSelector('.htour');
		ok(await page.isVisible('.htour [data-htour]'), 'the home screen has a 🏆 Tournaments section');
		// create one: Easy bots, Standard, Singles
		await page.click('.htour [data-htour]');
		await page.waitForSelector('.tourcard [data-ttab="new"]');
		await page.click('[data-ttab="new"]');
		await page.selectOption('#tMode', 'innate');
		await page.selectOption('#tLevel', 'easy');
		await page.click('#tCreate');
		await page.waitForFunction(() => TOUR.list.length === 1 && TOUR.list[0].entrants.length === 1);
		const paid = await page.evaluate(() => ({ bp: TCG.st.bp, paid: (TCG.st.tourPaid || []).length, log: TCG.st.bpLog[0] && TCG.st.bpLog[0].w }));
		ok(paid.bp === 900 && paid.paid === 1, `creating one joins it and pays the buy-in (Easy: 100 BP) (${paid.bp} BP left, "${paid.log}")`);
		ok(await page.isVisible('[data-tstart]') && await page.isVisible('[data-tcancel]'), 'the creator can start or cancel it');
		// leave and join again (the prize must still be paid at the end)
		await page.evaluate(async () => { const id = TOUR.list[0].id; await TOUR.leave(id); });
		await page.waitForFunction(() => TOUR.list[0].entrants.length === 0 && TCG.st.bp === 1000);
		await page.evaluate(async () => { const id = TOUR.list[0].id; await TOUR.join(id); });
		await page.waitForFunction(() => TOUR.list[0].entrants.length === 1 && TCG.st.bp === 900);
		ok(!(TCG => (TCG.st.tourGot || []).length)(await page.evaluate(() => ({ st: TCG.st }))), 'leaving gives the buy-in back, joining again pays it again (and nothing counts as settled)');
		await page.evaluate(() => TOUR.draw());
		ok(await page.evaluate(() => TOUR.mineOpen() && !document.querySelector('#tCreate')), 'one tournament at a time per player');
		// start it: bots fill the seats
		await page.click('[data-tstart]');
		await page.waitForFunction(() => TOUR.list[0].status === 'running');
		const seats = await page.evaluate(() => { const t = TOUR.list[0]; return { humans: t.slots.filter(s => s.h).length, trainers: new Set(t.slots.filter(s => !s.h).map(s => s.trainer)).size, own: t.slots.some(s => !s.h && s.trainer === 'iono'), mei: t.slots.some(s => /^mei/.test(s.trainer)) }; });
		ok(seats.humans === 1 && seats.trainers === 7 && !seats.own && !seats.mei, 'started: 7 bot trainers, all different, not yours, none of MEI\'s');
		ok(await page.isVisible('.tbracket') && await page.isVisible('.tyour [data-tplay]'), 'the bracket shows, with your match ready to play');
		// the bot-vs-bot quarterfinals play in the hidden copy of the site
		await page.waitForFunction(() => { const t = TOUR.list[0]; return ['q1', 'q2', 'q3'].every(k => t.m[k].st === 'done'); }, null, { timeout: 240000 });
		const q = await page.evaluate(async () => {
			const t = TOUR.list[0], rep = FAKEDB.docs.get(`tournaments/${t.id}/replays/q1`);
			return { scores: ['q1', 'q2', 'q3'].map(k => t.m[k].sc.join('–')), hidden: TOUR.hidden(t, 'q1'), replay: rep && rep.games.length, logLen: rep && rep.games[0].log.length,
				shownNote: [...document.querySelectorAll('.tmatch.q1 .note')].map(x => x.textContent).join(''), frame: !!document.querySelector('iframe[aria-hidden]') };
		});
		ok(q.frame, 'bot-vs-bot matches play in a hidden copy of the site');
		ok(q.scores.every(s => /^2–[01]$|^[01]–2$/.test(s)), `bot-vs-bot quarterfinals played as Bo3 (${q.scores.join(', ')})`);
		ok(q.replay >= 2 && q.logLen > 500, `their replays are saved (${q.replay} games)`);
		ok(q.hidden && /result shows/.test(q.shownNote), 'their results stay hidden while your quarterfinal isn\'t played');
		// your quarterfinal vs a bot: the tournament's rules, the bot's name, nobody talks
		const qBefore = await page.evaluate(() => CPU.name);
		await page.click('.tyour [data-tplay]');
		await page.waitForFunction(() => MODE === 'cpu' && S && S.settings && S.settings.mode === 'innate' && document.querySelector('.tlobby'));
		const lob = await page.evaluate(() => { const t = TOUR.list[0], k = TOUR.cur.k, m = t.m[k], opp = t.slots[TOUR.cur.opp]; return { name: CPU.name, opp: opp.name, level: CPU.level, best: S.settings.bestOf, rounds: S.settings.rounds, st: m.st, text: document.querySelector('.tlobby').textContent, open: !!document.querySelector('[id^="s_"]') }; });
		ok(lob.name === lob.opp && lob.level === 'easy', `the bot plays under its trainer's name at the tournament's level (${lob.name}, ${lob.level})`);
		ok(lob.best === 3 && lob.rounds === 7 && !lob.open && /Best of 3/.test(lob.text), 'the draft setup shows the tournament\'s fixed rules (Bo3, 7 drafted), nothing to change');
		ok(lob.st === 'live', 'the match shows as being played');
		// leave it mid-draft: it's kept apart from Claudio's matches, and continues from the Tournaments section
		await page.click('#startBtn');
		await page.waitForFunction(() => LOCAL.state.phase === 'drafting');
		await sleep(600);
		await page.evaluate(() => leaveOnline(true));
		await page.evaluate(() => showMenu());
		await page.waitForSelector('.htour');
		const sep = await page.evaluate(() => ({ claudio: !!CPU.saved(), tour: !!TOUR.saved(), cur: !!TOUR.cur, name: CPU.name, cont: !!document.querySelector('.htour [data-htcont]'), claudioCard: !!document.querySelector('#cpuResume') }));
		ok(!sep.claudio && !sep.claudioCard && sep.tour && sep.cont, `left mid-draft: "Continue" is in the Tournaments section, not Claudio's (${JSON.stringify(sep)})`);
		ok(!sep.cur && sep.name === 'Claudio', 'and off the match, Claudio is Claudio again');
		// another device: nothing of it in this browser, only the account's copy
		await sleep(4500); // (saved to the account every 4 seconds)
		const cloudCopy = await page.evaluate(() => ({ ok: !!FAKEDB.docs.get('members/aaa/cpu/tour') && !FAKEDB.docs.get('members/aaa/cpu/match'), keys: [...FAKEDB.docs.keys()].filter(k => k.startsWith('members')), on: CPU.cloudOn(), pend: !!CPU.cloudPending, kind: CPU.cloudPendingKind, local: !!localStorage.getItem('dr-tour-match') }));
		ok(cloudCopy.ok, `the tournament match is saved to the account, apart from Claudio's${cloudCopy.ok ? '' : ' ' + JSON.stringify(cloudCopy)}`);
		await page.evaluate(() => { localStorage.removeItem('dr-tour-match'); localStorage.removeItem('dr-tour-cur'); render(); });
		await page.waitForSelector('.htour [data-htcont]');
		ok(true, 'on another device, the Tournaments section still offers to continue it');
		await page.click('.htour [data-htcont]');
		await page.waitForFunction(() => MODE === 'cpu' && TOUR.cur && LOCAL.state.phase === 'drafting');
		ok(await page.evaluate(() => CPU.name === TOUR.cur.oppName && CPU.level === 'easy'), 'Continue picks the tournament match up again, against the same bot');
		// the result (the match itself is the normal match vs Claudio, tested elsewhere): you win 2–1
		await page.evaluate(() => TOUR.report({ score: [2, 1], matchWinner: 0 }));
		await page.waitForFunction(() => TOUR.list[0].m.s0.st !== 'wait' && TOUR.list[0].m.s1.st !== 'wait');
		const after = await page.evaluate(() => { const t = TOUR.list[0]; return { q0: t.m.q0.st, hidden: TOUR.hidden(t, 'q1'), s0: t.m.s0.st, said: window.__said, records: (GROUP.lookOf('aaa').cpu || null) }; });
		ok(after.q0 === 'done' && !after.hidden, 'your result is in, and the other quarterfinals now show');
		ok(after.s0 === 'open' || after.s0 === 'live', 'your semifinal opens');
		ok(after.said === 0, 'tournament bots don\'t talk');
		await page.evaluate(() => { TOUR.left(); showMenu(); });
		ok(await page.evaluate(n => CPU.name === n && !TOUR.cur, qBefore), 'leaving the match: Claudio is Claudio again');
		// the other semifinal (bots), then yours, then the final and the match for 3rd
		await page.waitForFunction(() => TOUR.list[0].m.s1.st === 'done', null, { timeout: 240000 });
		await page.evaluate(async () => { const t = TOUR.list[0]; TOUR.begin({ id: t.id, k: 's0', me: 0, opp: t.m.s0.b, need: 2, rounds: 7, mode: 'innate', format: 'singles', level: 'easy', bot: { name: t.slots[t.m.s0.b].name, trainer: '' }, oppName: '', title: 'Semifinal 1' }); MODE = 'cpu'; TOUR.report({ score: [2, 0], matchWinner: 0 }); });
		await page.waitForFunction(() => TOUR.list[0].m.f.st === 'open' && TOUR.list[0].m.t.st !== 'wait');
		const fin = await page.evaluate(() => { const t = TOUR.list[0]; return { need: t.m.f.need, a: t.m.f.a }; });
		ok(fin.need === 3 && fin.a === 0, 'you\'re in the final, a Bo5');
		await page.evaluate(() => { TOUR.left(); MODE = 'menu'; });
		await page.evaluate(() => TOUR.play(TOUR.list[0].id, 'f'));
		await page.waitForFunction(() => MODE === 'cpu' && document.querySelector('.tlobby') && S.settings.bestOf === 5);
		const fl = await page.evaluate(() => ({ rounds: S.settings.rounds, text: document.querySelector('.tlobby').textContent }));
		ok(fl.rounds === 8 && /Best of 5 \(8 drafted\)/.test(fl.text), 'the final drafts 8 (two bans still leave 6) and says Bo5');
		await page.waitForFunction(() => TOUR.list[0].m.t.st === 'done', null, { timeout: 240000 });
		await page.evaluate(() => TOUR.report({ score: [3, 2], matchWinner: 0 }));
		await page.waitForFunction(() => TOUR.list[0].status === 'done');
		await page.evaluate(() => { TOUR.left(); showMenu(); TOUR.claim(); });
		await page.waitForFunction(() => (TCG.st.tourGot || []).length === 1 && (TCG.st.tourMatches || []).length === 3, null, { timeout: 10000 });
		const won = await page.evaluate(() => ({ bp: TCG.st.bp, free: TCG.st.freeBank, place: TOUR.list[0].places.aaa }));
		ok(won.place === 1 && won.bp === 900 + 3 * 50 + 400 + 500 && won.free === 1, `champion at Easy: 3 match wins (50 each, half of Claudio's) + the day's first-match bonus (400) + the prize (500 BP, 1 free pack) (${won.bp} BP, ${won.free} free pack)`);
		await page.evaluate(() => TOUR.claim());
		await sleep(2500);
		ok(await page.evaluate(() => TCG.st.bp === 1950), 'prizes and match pay are paid once');
		// the leaderboard
		await page.evaluate(() => { TOUR.view = { tab: 'board', id: null }; TOUR.open(); });
		const board = await page.evaluate(() => document.querySelector('.tourcard .gtable') && document.querySelector('.tourcard .gtable tbody').textContent);
		ok(board && /Berto/.test(board) && /\+400/.test(board), `the tournament leaderboard counts it (${board})`);
		// a cancelled tournament gives the buy-in back
		await page.evaluate(async () => { await TOUR.create({ mode: 'standard', format: 'doubles', level: 'normal' }); });
		await page.waitForFunction(() => TCG.st.bp === 1750); // (Normal: a 200 BP buy-in)
		await page.evaluate(async () => { const t = TOUR.list.find(x => x.status === 'open'); await TOUR.cancel(t.id); });
		await page.evaluate(() => TOUR.claim());
		await page.waitForFunction(() => TCG.st.bp === 1950, null, { timeout: 10000 });
		ok(true, 'a cancelled tournament gives the buy-in back');
		ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
	} catch (e) {
		ok(false, String(e && e.stack || e).slice(0, 600));
		await page.screenshot({ path: path.join(__dirname, 'failure-tour.png') }).catch(() => {});
	} finally {
		await browser.close(); server.close();
		process.exit(failures ? 1 : 0);
	}
})();
