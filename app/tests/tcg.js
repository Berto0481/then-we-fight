// The card collection: Battle Points, packs (each era's structure), opening, binder, selling, daily free pack,
// starter gift, showcase, and trading between two players (two pages sharing a stand-in database).
'use strict';
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 8128, BASE = `http://localhost:${PORT}/`;
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) failures++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// stand-in database for the trading test: each player's collection, public summaries, trades
const store = { tcg: {}, players: {}, trades: {}, n: 0 };
const api = {
	load: uid => store.tcg[uid] || null,
	write: (uid, ch, full) => {
		const d = store.tcg[uid] = store.tcg[uid] || JSON.parse(JSON.stringify(full));
		for (const [k, v] of Object.entries(ch.set || {})) d[k] = v;
		for (const [k, v] of Object.entries(ch.inc || {})) d[k] = (d[k] || 0) + v;
		d.cards = d.cards || {};
		for (const [id, n] of Object.entries(ch.cards || {})) { d.cards[id] = (d.cards[id] || 0) + n; if (d.cards[id] <= 0) delete d.cards[id]; }
		return true;
	},
	share: (uid, name, sum) => { store.players[uid] = { uid, name, tcg: sum }; return true; },
	players: () => Object.values(store.players),
	create: t => { const id = 't' + (++store.n); store.trades[id] = t; return id; },
	move: (id, from, to) => { const t = store.trades[id]; if (!t || t.status !== from) return null; t.status = to; t.updated = Date.now(); return t; },
	list: (field, uid) => Object.entries(store.trades).filter(([, t]) => t[field] === uid).map(([id, t]) => ({ id, ...t })),
};
const MOCK = ([uid, name]) => {
	const call = (f, ...a) => window.__db(f, JSON.stringify(a)).then(r => JSON.parse(r));
	ACCOUNT.profile = { uid, name }; GROUP.on = () => true; GROUP.saveLook = async () => {};
	TCG.db = {
		load: () => call('load', uid),
		write: ch => call('write', uid, ch, TCG.st),
		watch: () => () => {},
		shareSummary: sum => call('share', uid, name, sum),
	};
	TCG.trades = {
		create: t => call('create', t),
		move: (id, from, to) => call('move', id, from, to),
		watch(field, cb) { let last = ''; const t = setInterval(async () => { const l = await call('list', field, uid); const k = JSON.stringify(l); if (k !== last) { last = k; cb(l); } }, 120); return () => clearInterval(t); },
	};
	window.__players = async () => { GROUP.players = await call('players'); };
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
	const open = async (label, who) => {
		const ctx = await browser.newContext();
		const page = await ctx.newPage();
		await page.exposeFunction('__db', (f, args) => JSON.stringify(api[f](...JSON.parse(args))));
		await page.addInitScript(() => { window.ATWF_NO_AUTH = true; });
		await page.route(/gstatic\.com\/firebasejs/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
		await page.route(/pages\.dev|pokemonshowdown\.com|pokestats|githubusercontent|pokemontcg\.io|scrydex/, r => r.fulfill({ status: 404, body: '' }));
		page.on('pageerror', e => { if (!/play\(\) request was interrupted/.test(String(e))) errors.push(`${label}: ${e}`); });
		page.on('dialog', d => d.accept());
		await page.goto(BASE);
		await page.waitForFunction(() => typeof TCG !== 'undefined' && typeof GROUP !== 'undefined');
		if (who) await page.evaluate(MOCK, who);
		return page;
	};
	try {
		// ---------- single player (this browser) ----------
		const page = await open('solo');
		const packs = await page.evaluate(async () => {
			const sets = await TCG.loadSets(), out = {};
			for (const kind of ['wotc', 'ecard', 'ex', 'dp', 'modern', 'sv', 'special']) {
				const set = sets.filter(s => s.pack === kind).pop();
				const cards = await TCG.loadSet(set.id);
				const N = 2000, sizes = new Set(), tiers = {};
				let dupInPack = 0, revs = 0;
				for (let k = 0; k < N; k++) {
					const p = TCG.makePack(set, cards);
					sizes.add(p.length);
					if (new Set(p.map(c => c.i)).size < p.length) dupInPack++;
					const last = p[p.length - 1];
					tiers[last.t] = (tiers[last.t] || 0) + 1;
					revs += p.filter(c => c.rev).length;
				}
				out[kind] = { set: set.name, sizes: [...sizes], dupInPack, lastTiers: tiers, revPerPack: +(revs / N).toFixed(2), commons: cards.filter(c => c.t === 'C').length };
			}
			return out;
		});
		const want = { wotc: 11, ecard: 11, ex: 9, dp: 10, modern: 10, sv: 10, special: 4 };
		for (const [k, r] of Object.entries(packs)) {
			ok(r.sizes.length === 1 && r.sizes[0] === want[k], `${k} packs (${r.set}): ${r.sizes.join('/')} cards, best card last: ${JSON.stringify(r.lastTiers)}, reverse holos per pack ${r.revPerPack}`);
		}
		ok(packs.sv.revPerPack >= 1.8 && packs.modern.revPerPack >= 0.95 && packs.wotc.revPerPack === 0, 'reverse holo slots match each era (2 in Scarlet & Violet, 1 in modern, none in WotC)');
		const hit = r => Object.entries(r.lastTiers).filter(([t]) => ['1', '2', '3'].includes(t)).reduce((a, [, n]) => a + n, 0) / 2000;
		ok(hit(packs.modern) > 0.15 && hit(packs.modern) < 0.4 && hit(packs.wotc) < 0.08, `hit rates look real: modern ${(hit(packs.modern) * 100).toFixed(0)}%, WotC ${(hit(packs.wotc) * 100).toFixed(1)}%`);
		ok(Object.values(packs).every(r => r.dupInPack < 2000 * 0.02), 'almost never the same card twice in one pack');

		const flow = await page.evaluate(async () => {
			const out = {};
			TCG.start(); await TCG.load();
			await TCG.open();
			out.starter = TCG.st.bp === TCG.STARTER && TCG.st.starter;
			out.btn = /🃏/.test((document.getElementById('tcgBtn') || {}).textContent || '') || !!document.querySelector('.tcgcard');
			out.free = !!document.querySelector('[data-free="1"]');
			// open the free pack: tear, flip through, summary
			document.querySelector('[data-buy][data-free="1"]').click();
			for (let i = 0; i < 50 && !document.querySelector('.tcgpack'); i++) await new Promise(r => setTimeout(r, 50));
			document.querySelector('.tcgpack').click();
			await new Promise(r => setTimeout(r, 800));
			out.flipped = !!document.querySelector('.tcgflip');
			document.querySelector('.tcgflip').click(); await new Promise(r => setTimeout(r, 100));
			out.second = /2 \//.test(document.querySelector('.tcgreveal').textContent);
			document.querySelector('.tcgskip').click(); await new Promise(r => setTimeout(r, 100));
			out.summary = document.querySelectorAll('.tcgsumc').length;
			out.freeUsed = TCG.st.packDay === new Date().toLocaleDateString('en-CA') && TCG.st.bp === TCG.STARTER;
			out.cards = Object.values(TCG.st.cards).reduce((a, b) => a + b, 0);
			// a paid one
			document.querySelector('#tAgain').click();
			for (let i = 0; i < 50 && !document.querySelector('.tcgpack'); i++) await new Promise(r => setTimeout(r, 50));
			document.querySelector('.tcgpack').click(); await new Promise(r => setTimeout(r, 800));
			document.querySelector('.tcgskip').click(); await new Promise(r => setTimeout(r, 100));
			out.paid = TCG.st.bp === TCG.STARTER - TCG.PACK_PRICE && TCG.st.opened === 2;
			document.querySelector('#tDone').click(); await new Promise(r => setTimeout(r, 100));
			// binder: owned vs missing, sell a duplicate, sell all
			const id = Object.keys(TCG.st.cards)[0], sid = id.slice(0, id.lastIndexOf('-'));
			TCG.apply({ cards: { [id]: 3 } });
			TCG.view.tab = 'binder'; TCG.view.set = sid; await TCG.draw();
			out.binder = document.querySelectorAll('.tcgslot.own').length > 0 && document.querySelectorAll('.tcgslot.miss').length > 0;
			document.querySelector(`[data-card="${id}"]`).click(); await new Promise(r => setTimeout(r, 300));
			const before = TCG.st.bp, have = TCG.st.cards[id];
			document.querySelector('#zSell').click(); await new Promise(r => setTimeout(r, 100));
			out.sold1 = TCG.st.cards[id] === have - 1 && TCG.st.bp > before;
			await TCG.sellAllInSet(sid);
			out.soldAll = Object.entries(TCG.st.cards).every(([k, n]) => !k.startsWith(sid + '-') || n === 1);
			// pin to profile
			document.querySelector(`[data-card="${id}"]`).click(); await new Promise(r => setTimeout(r, 300));
			document.querySelector('#zPin').click(); await new Promise(r => setTimeout(r, 100));
			out.pinned = (TCG.st.showcaseCards || []).some(c => c.i === id);
			// Battle Points: online win/loss, daily bonus once, Claudio by difficulty with a daily cap, never twice for one match
			TCG.st.bp = 0; TCG.st.bonusDay = ''; TCG.st.cpuDay = ''; TCG.st.awarded = [];
			const a = await TCG.reward({ id: 'm1', won: true }), b = await TCG.reward({ id: 'm1', won: true }), c = await TCG.reward({ id: 'm2', won: false });
			const easy = await TCG.reward({ id: 'c1', won: true, cpu: true, level: 'easy' }), hard = await TCG.reward({ id: 'c2', won: true, cpu: true, level: 'hard' });
			let cap = 0; for (let k = 0; k < 10; k++) cap += await TCG.reward({ id: 'h' + k, won: true, cpu: true, level: 'hard' });
			out.bp = { a, b, c, easy, hard, capTotal: cap + easy + hard };
			// the group's view: profile and Cards tab
			const look = { tcg: { unique: 40, total: 52, sets: 1, best: TCG.st.best, showcase: TCG.st.showcaseCards } };
			out.profile = /40 different cards/.test(TCG.profileHTML(look)) && /tcgshow/.test(TCG.profileHTML(look));
			GROUP.players = [{ uid: 'A', name: 'Ash', tcg: { unique: 10, total: 12, sets: 0, best: [] } }, { uid: 'B', name: 'Brock', tcg: { unique: 30, total: 31, sets: 1, best: [] } }];
			const html = TCG.groupHTML(['A', 'B'], { A: 'Ash', B: 'Brock' }, 'A');
			out.group = html.indexOf('Brock') < html.indexOf('Ash');
			TCG.close();
			return out;
		});
		ok(flow.starter, `the first visit gives the ${300} BP starter gift`);
		ok(flow.free && flow.flipped && flow.second && flow.summary >= 4 && flow.freeUsed, 'open the free pack: tear it, flip the cards one by one, see the summary (no BP spent)');
		ok(flow.paid, 'a paid pack costs 100 BP');
		ok(flow.binder && flow.sold1 && flow.soldAll, 'binder shows owned and missing cards; selling one duplicate, or all of a set, keeps one of each');
		ok(flow.pinned && flow.profile && flow.group, 'pin a card to your profile; the profile and the Group "Cards" tab show collections');
		ok(flow.bp.a === 110 && flow.bp.b === 0 && flow.bp.c === 25 && flow.bp.easy === 15 && flow.bp.hard === 60 && flow.bp.capTotal === 300,
			`Battle Points: win 60 + 50 first today, never twice, loss 25, Claudio Easy 15 / Hard 60, 300 a day from Claudio (${JSON.stringify(flow.bp)})`);

		// ---------- trading between two players ----------
		const ash = await open('Ash', ['U1', 'Ash']), brock = await open('Brock', ['U2', 'Brock']);
		const setup = async (p, cards) => p.evaluate(async cards => { TCG.start(); await TCG.load(); TCG.apply({ cards }); await TCG.shareSummary(); }, cards);
		await setup(ash, { 'base1-58': 2, 'base1-4': 1 });       // Ash: Pikachu x2, Charizard
		await setup(brock, { 'base1-2': 3, 'base1-44': 1 });      // Brock: Blastoise x3, Bulbasaur
		const sent = await ash.evaluate(async () => {
			await window.__players();
			TCG.view.tab = 'trades'; await TCG.open('trades');
			document.querySelector('#tNew').click(); await new Promise(r => setTimeout(r, 200));
			document.querySelector('[data-tfriend="U2"]').click(); await new Promise(r => setTimeout(r, 400));
			document.querySelector('[data-tpick="give|base1-58"]').click(); await new Promise(r => setTimeout(r, 300));
			document.querySelector('[data-tpick="want|base1-2"]').click(); await new Promise(r => setTimeout(r, 300));
			document.querySelector('#tSend').click(); await new Promise(r => setTimeout(r, 400));
			return { pika: TCG.st.cards['base1-58'] };
		});
		ok(sent.pika === 1, 'Ash offers a Pikachu for one of Brock\'s spare Blastoise: the Pikachu is held in the offer');
		await sleep(500);
		const acc = await brock.evaluate(async () => {
			TCG.view.tab = 'trades'; await TCG.open('trades'); await new Promise(r => setTimeout(r, 400)); await TCG.draw();
			const shown = !!document.querySelector('[data-taccept]');
			document.querySelector('[data-taccept]').click(); await new Promise(r => setTimeout(r, 400));
			return { shown, blastoise: TCG.st.cards['base1-2'], pika: TCG.st.cards['base1-58'] };
		});
		ok(acc.shown && acc.blastoise === 2 && acc.pika === 1, 'Brock sees the offer and accepts: Blastoise out, Pikachu in');
		await sleep(700);
		const done = await ash.evaluate(() => ({ blastoise: TCG.st.cards['base1-2'], pika: TCG.st.cards['base1-58'] }));
		ok(done.blastoise === 1 && done.pika === 1 && Object.values(store.trades).every(t => t.status === 'done'), 'Ash\'s side finishes it: Blastoise added, trade done');
		// decline: cards come back; cancel: cards come back; accepting a cancelled trade is refused
		const offer = (p, give, want) => p.evaluate(async ([give, want]) => { await window.__players(); return TCG.sendTrade({ uid: 'U2', name: 'Brock' }, [give], [want]); }, [give, want]);
		const card = (i, n, t = 'R') => ({ i, n, t, img: '', r: 'Rare' });
		await offer(ash, card('base1-4', 'Charizard', 'H'), card('base1-2', 'Blastoise', 'H'));
		await sleep(400);
		await brock.evaluate(async () => { await new Promise(r => setTimeout(r, 300)); await TCG.answerTrade(TCG.incoming[0], false); });
		await sleep(700);
		ok(await ash.evaluate(() => TCG.st.cards['base1-4'] === 1), 'a declined offer gives the Charizard back');
		const tid = await offer(ash, card('base1-4', 'Charizard', 'H'), card('base1-2', 'Blastoise', 'H'));
		await sleep(400);
		await ash.evaluate(async id => { await new Promise(r => setTimeout(r, 200)); await TCG.cancelTrade(TCG.outgoing.find(t => t.id === id)); }, tid);
		const late = await brock.evaluate(async id => { await new Promise(r => setTimeout(r, 400)); const before = TCG.st.cards['base1-2']; await TCG.answerTrade({ ...Object.values(TCG.received || []).find(t => t.id === id), id }, true); return before === TCG.st.cards['base1-2']; }, tid);
		ok(await ash.evaluate(() => TCG.st.cards['base1-4'] === 1) && late, 'cancelling gives it back, and Brock can\'t accept it afterwards');
		ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
	} catch (e) { ok(false, 'crashed: ' + e.message); }
	await browser.close(); server.close();
	console.log(failures ? `\n${failures} failed` : '\nall passed');
	process.exit(failures ? 1 : 0);
})();
