// 🏆 A tournament match between two players: Berto hosts (the first seat of the match opens the room), Mei joins with
// the code from the tournament. The room's save is the tournament's (continued from the Tournaments section, never
// "Resume your room"), a refresh on either side gets back into the same tournament match, and the result reaches the
// bracket. Two "devices": each page has its own saved data; one shared in-memory Firestore; PeerJS replaced by
// fakepeer.js.
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const PUB = path.join(__dirname, '../public'), PORT = 8143, BASE = `http://localhost:${PORT}/`;
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) failures++; };
const w8 = ms => new Promise(r => setTimeout(r, ms));

(async () => {
	const server = http.createServer((req, res) => {
		const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html', f = path.join(PUB, rel);
		if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
		res.writeHead(200, { 'Content-Type': f.endsWith('.js') ? 'text/javascript' : f.endsWith('.html') ? 'text/html' : 'application/json' });
		fs.createReadStream(f).pipe(res);
	}).listen(PORT);
	// the shared "Firestore"
	const store = new Map();
	const browser = await chromium.launch();
	const ctx = await browser.newContext();
	await ctx.addInitScript({ path: path.join(__dirname, 'fakepeer.js') });
	await ctx.addInitScript(() => { window.ATWF_NO_AUTH = true; window.ATWF_NO_AUTO_REWARDS = true; });
	await ctx.route(/gstatic\.com\/firebasejs/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
	await ctx.route(/unpkg\.com|vendor\/peerjs|pages\.dev|pokemonshowdown|pokestats|githubusercontent/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
	await ctx.exposeFunction('dbGet', p => store.has(p) ? JSON.parse(store.get(p)) : null);
	await ctx.exposeFunction('dbSet', (p, d) => { if (d === null) store.delete(p); else store.set(p, JSON.stringify(d)); });
	await ctx.exposeFunction('dbList', p => [...store.keys()].filter(k => k.startsWith(p + '/') && !k.slice(p.length + 1).includes('/')).map(k => [k.split('/').pop(), JSON.parse(store.get(k))]));
	const errors = [];
	// each page: its own saved data (like a device of its own), the shared Firestore, signed in as its player
	const open = async (who, uid, prefix, url = BASE) => {
		const p = await ctx.newPage();
		p.on('pageerror', e => { if (!/play\(\) request was interrupted/.test(String(e))) errors.push(`${who}: ${e.message}`); });
		p.on('dialog', d => d.accept());
		await p.addInitScript(pre => {
			const g = Storage.prototype.getItem, s = Storage.prototype.setItem, r = Storage.prototype.removeItem;
			Storage.prototype.getItem = function (k) { return this === localStorage ? g.call(this, pre + k) : g.call(this, k); };
			Storage.prototype.setItem = function (k, v) { return this === localStorage ? s.call(this, pre + k, v) : s.call(this, k, v); };
			Storage.prototype.removeItem = function (k) { return this === localStorage ? r.call(this, pre + k) : r.call(this, k); };
			localStorage.setItem('dr-vol-fx', '0'); localStorage.setItem('dr-vol-music', '0');
		}, prefix);
		await p.goto(url);
		await p.waitForFunction(() => typeof TOUR !== 'undefined' && typeof GROUP !== 'undefined');
		await p.evaluate(([uid, name]) => {
			const docRef = path => ({ id: path.split('/').pop(), get: async () => { const d = await dbGet(path); return { exists: !!d, id: path.split('/').pop(), data: () => d || undefined }; },
				set: async d => dbSet(path, JSON.parse(JSON.stringify(d))), delete: async () => dbSet(path, null), collection: c => coll(`${path}/${c}`),
				onSnapshot: cb => { let last; const run = async () => { const d = await dbGet(path); const j = JSON.stringify(d); if (j !== last) { last = j; cb({ exists: !!d, data: () => d || undefined }); } }; run(); const t = setInterval(run, 300); return () => clearInterval(t); } });
			let n = 0;
			const coll = (path, q = {}) => ({ doc: id => docRef(`${path}/${id || 'a' + Date.now() + (++n)}`), add: async d => { const r = docRef(`${path}/t${Date.now()}${++n}`); await r.set(d); return r; },
				orderBy: (f, dir) => coll(path, { ...q, order: f, dir }), limit: k => coll(path, { ...q, limit: k }),
				onSnapshot: cb => { let last; const run = async () => { let l = await dbList(path); if (q.order) l.sort((a, b) => (q.dir === 'desc' ? -1 : 1) * ((a[1][q.order] || 0) - (b[1][q.order] || 0))); const j = JSON.stringify(l); if (j !== last) { last = j; cb({ docs: l.map(([id, d]) => ({ id, data: () => d })) }); } }; run(); const t = setInterval(run, 300); return () => clearInterval(t); } });
			ACCOUNT.db = { collection: coll, doc: docRef, runTransaction: async fn => { const w = []; const out = await fn({ get: r => r.get(), set: (r, d) => w.push([r, d]), delete: r => w.push([r, null]) }); for (const [r, d] of w) await (d === null ? r.delete() : r.set(d)); return out; } };
			ACCOUNT.profile = { uid, name }; ACCOUNT.bypass = () => false;
			TCG.st = { bp: 1000, cards: {}, awarded: [], bpLog: [], best: [], freeBank: 0, freeDay: tcgToday() }; TCG.db = { write: async () => {} }; TCG.load = async () => {}; TCG.test = () => false;
			TOUR.unsub = null; TOUR.watch();
			if (MODE === 'menu') showMenu(); // (a page rejoining a room on its own is left alone)
		}, [uid, who]);
		return p;
	};
	try {
		const host = await open('Berto', 'aaa', 'h:'), guest = await open('Mei', 'bbb', 'g:');
		// a tournament with the two of them in Quarterfinal 1
		const id = await host.evaluate(async () => {
			const t = TOUR.seat({ creator: 'aaa', creatorName: 'Berto', mode: 'standard', format: 'singles', level: 'easy', status: 'running', created: Date.now(), started: Date.now(), ended: 0, places: {},
				entrants: [{ uid: 'aaa', name: 'Berto', trainer: 'iono' }, { uid: 'bbb', name: 'Mei', trainer: 'misty' }] });
			const mei = t.slots.findIndex(s => s.h && s.uid === 'bbb'), berto = t.slots.findIndex(s => s.h && s.uid === 'aaa');
			[t.slots[0], t.slots[berto]] = [t.slots[berto], t.slots[0]];
			const m2 = t.slots.findIndex(s => s.h && s.uid === 'bbb');
			[t.slots[1], t.slots[m2]] = [t.slots[m2], t.slots[1]];
			TOUR.settle(t);
			const ref = await TOUR.col().add(t);
			return ref.id;
		});
		await host.waitForFunction(i => TOUR.get(i), id); await guest.waitForFunction(i => TOUR.get(i), id);
		ok(await guest.evaluate(i => TOUR.myMatch(TOUR.get(i)) === 'q0', id), 'Berto and Mei meet in Quarterfinal 1');
		// Mei can't open the room: Berto (the first seat) does
		await guest.evaluate(i => TOUR.play(i, 'q0'), id);
		ok(await guest.evaluate(() => MODE === 'menu' && !TOUR.cur), 'the second seat waits for the room (no code yet)');
		await host.evaluate(i => TOUR.play(i, 'q0'), id);
		await host.waitForFunction(i => TOUR.get(i).m.q0.code && NET.code === TOUR.get(i).m.q0.code, id, { timeout: 15000 });
		const hs = await host.evaluate(() => ({ tourHost: !!localStorage.getItem('dr-tour-host'), room: !!localStorage.getItem('dr-host'), lobby: !!document.querySelector('.tlobby'), rules: S.settings.mode + '/' + S.settings.bestOf }));
		ok(hs.tourHost && !hs.room, 'the room is saved as the tournament\'s, not as "your room"');
		ok(hs.lobby && hs.rules === 'standard/3', 'the host sees the tournament\'s fixed rules');
		await guest.waitForFunction(i => TOUR.get(i).m.q0.code, id);
		await guest.evaluate(i => TOUR.play(i, 'q0'), id);
		await host.waitForFunction(() => NET.friend, null, { timeout: 15000 });
		await guest.waitForFunction(() => document.querySelector('.tlobby'), null, { timeout: 15000 });
		ok(await guest.evaluate(() => !!TOUR.cur && /Waiting for the host/.test(document.querySelector('main').innerText)), 'Mei joins: the tournament match, waiting for Berto to start');
		await host.waitForSelector('#startBtn:not([disabled])', { timeout: 15000 });
		await host.click('#startBtn');
		await guest.waitForFunction(() => S && S.phase === 'drafting', null, { timeout: 15000 });
		ok(true, 'the draft starts on both screens');
		// Berto refreshes: "Resume your room" isn't there, the Tournaments section offers to continue
		await host.close(); // (closing and opening again: each new page sets up its stand-in database)
		const host2 = await open('Berto', 'aaa', 'h:');
		await host2.waitForSelector('.htour', { timeout: 15000 });
		await host2.waitForFunction(() => TOUR.loaded);
		await host2.evaluate(() => render());
		const menu = await host2.evaluate(() => ({ resume: !!document.querySelector('#resumeBtn'), cont: !!document.querySelector('.htour [data-htcont]') }));
		ok(!menu.resume && menu.cont, `after a refresh: Continue in the Tournaments section, no "Resume your room" (${JSON.stringify(menu)})`);
		await host2.click('.htour [data-htcont]');
		await host2.waitForFunction(i => MODE === 'host' && NET.code === TOUR.get(i).m.q0.code && TOUR.cur && S.phase === 'drafting', id, { timeout: 15000 });
		await host2.waitForFunction(() => NET.friend, null, { timeout: 20000 });
		ok(true, 'Berto continues: same room code, the draft as he left it, and Mei is back in');
		// Mei refreshes (her page rejoins on its own): still the tournament match
		const code = await host2.evaluate(() => NET.code);
		await guest.close();
		const guest2 = await open('Mei', 'bbb', 'g:', BASE + '?join=' + code);
		try { await guest2.waitForFunction(() => MODE === 'guest' && S && S.phase === 'drafting', null, { timeout: 40000 }); }
		catch (e) { throw new Error('Mei did not get back in: ' + await guest2.evaluate(() => JSON.stringify({ MODE, phase: S && S.phase, status: NET.status, url: location.search, guest: localStorage.getItem('dr-guest') }))); }
		ok(await guest2.evaluate(() => !!TOUR.cur && TOUR.cur.k === 'q0'), 'Mei refreshes: back in, as the tournament match');
		// the result (the battles themselves are tested in online.js): Berto wins 2–1
		await host2.evaluate(() => TOUR.report({ score: [2, 1], matchWinner: 0 }));
		await host2.waitForFunction(i => TOUR.get(i).m.q0.st === 'done', id, { timeout: 10000 });
		const res = await host2.evaluate(i => { const m = TOUR.get(i).m.q0; return { w: m.w, sc: m.sc.join('–'), saved: !!localStorage.getItem('dr-tour-host') }; }, id);
		ok(res.w === 0 && res.sc === '2–1' && !res.saved, `the result reaches the bracket (${res.sc}), and the room's save is gone`);
		ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
	} catch (e) {
		ok(false, String(e && e.stack || e).slice(0, 700));
	} finally {
		await browser.close(); server.close();
		process.exit(failures ? 1 : 0);
	}
})();
