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
	const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.jpg': 'image/jpeg' };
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
		await page.addInitScript(() => { window.ATWF_NO_AUTH = true; window.ATWF_NO_AUTO_REWARDS = true; window.ATWF_NO_WEEK = true; });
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
		// sell prices follow pull rates: in every set, a kind of hit at least twice as rare never sells for less
		{
			const SELL = { C: 2, U: 3, R: 10, H: 20, 1: 35, 2: 60, 3: 150, 4: 500 }, PLAIN = new Set(['C', 'U', 'R', 'H', 'E']), bad = [];
			for (const set of JSON.parse(fs.readFileSync(path.join(PUB, 'tcg/sets.json'))).filter(s => s.slots)) {
				const p = {}, lo = {}, hi = {};
				for (const [n, w] of set.slots) { const tot = Object.values(w).reduce((a, b) => a + b, 0); for (const [k, v] of Object.entries(w)) p[k] = (p[k] || 0) + n * v / tot; }
				for (const c of JSON.parse(fs.readFileSync(path.join(PUB, `tcg/cards/${set.id}.json`)))) if (p[c.s]) { lo[c.s] = Math.min(lo[c.s] ?? 1e9, SELL[c.t]); hi[c.s] = Math.max(hi[c.s] || 0, SELL[c.t]); }
				for (const a in lo) for (const b in hi) if (!PLAIN.has(a) && p[a] * 2 <= p[b] && lo[a] < hi[b]) bad.push(`${set.id} ${a} < ${b}`);
			}
			ok(!bad.length, 'rarer kinds of hits never sell for less than more common ones' + (bad.length ? ': ' + bad.slice(0, 5).join(', ') : ''));
		}
		// ---------- single player (this browser) ----------
		const page = await open('solo');
		const packs = await page.evaluate(async () => {
			const sets = (await TCG.loadSets()).filter(s => s.shop !== false), out = { bad: [], sizes: {}, sets: sets.length };
			for (const set of sets) {
				const cards = await TCG.loadSet(set.id), energy = await TCG.energyFor(set);
				const N = set.id === 'me55' || set.id === 'sv1' || set.id === 'base1' || set.id === 'swsh12pt5' ? 3000 : 150;
				const st = { n: N, size: new Set(), dup: 0, rev: 0, energy: 0, pika: 0, hits: 0, cls: {} };
				for (let k = 0; k < N; k++) {
					const p = TCG.makePack(set, cards, energy);
					st.size.add(p.length);
					const ids = p.filter(c => !c.energy).map(c => c.i);
					if (new Set(ids).size < ids.length) st.dup++;
					st.rev += p.filter(c => c.rev && !c.energy).length;
					st.energy += p.filter(c => c.energy).length;
					st.pika += p.filter(c => c.s === 'PIKA').length;
					if (p.some(c => !['C', 'U', 'R', 'H', 'E', 'PIKA'].includes(c.s))) st.hits++;
					for (const c of p) st.cls[c.s] = (st.cls[c.s] || 0) + 1;
				}
				const size = [...st.size];
				if (size.length !== 1 || size[0] !== TCG.packSize(set)) out.bad.push(`${set.name}: sizes ${size}`);
				if (st.dup > N * 0.02) out.bad.push(`${set.name}: repeats in ${st.dup}/${N} packs`);
				if (!!set.energy !== (st.energy === N)) out.bad.push(`${set.name}: energy ${st.energy}/${N}`);
				out.sizes[set.series] = out.sizes[set.series] || new Set(); out.sizes[set.series].add(size[0]);
				if (['me55', 'sv1', 'base1', 'base6', 'ex1', 'dp1', 'xy1', 'sm1', 'swsh12pt5', 'sm115', 'cel25', 'g1'].includes(set.id))
					out[set.id] = { size: size[0], revPerPack: +(st.rev / N).toFixed(2), energy: st.energy / N, pika: st.pika / N, hitPacks: +(st.hits / N).toFixed(2), cls: st.cls };
			}
			for (const k in out.sizes) out.sizes[k] = [...out.sizes[k]].join('/');
			return out;
		});
		ok(!packs.bad.length, `all ${packs.sets} sets make full packs of the right size, Energy where the era had one, no repeats` + (packs.bad.length ? ': ' + packs.bad.slice(0, 5).join(' | ') : ''));
		console.log('     pack sizes by series (incl. Energy):', JSON.stringify(packs.sizes));
		const rgb = await page.evaluate(async () => {
			const set = (await TCG.loadSets()).find(s => s.id === 'me55'), cards = await TCG.loadSet('me55'), energy = await TCG.energyFor(set);
			let hits = 0; const N = 40000;
			for (let k = 0; k < N; k++) hits += TCG.makePack(set, cards, energy).filter(c => c.s === 'RGB').length;
			const mew = cards.find(c => c.i === 'me55-R');
			return { hits, N, sell: TCG.sellValue(mew), want: Math.round(500 * TCG.sellMult('me55')), pika: TCG.sellValue(cards.find(c => c.s === 'PIKA')), r: mew.r };
		});
		ok(rgb.hits >= 2 && rgb.hits <= 30 && rgb.sell === 500 && rgb.sell > rgb.pika * 10 && rgb.r === 'RGB Rare',
			`30th Celebration RGB Mew: ${rgb.hits} in ${rgb.N} packs (about 1 in 4,000), sells for ${rgb.sell} BP (Pikachu ${rgb.pika})`);
		const fixes = await page.evaluate(async () => {
			const get = async (sid, id) => (await TCG.loadSet(sid)).find(c => c.i === id);
			const rot = await get('pl2', 'pl2-RT1'), sl = await get('col1', 'col1-SL1'), kyu = await get('dv1', 'dv1-21'), vic = await get('zsv10pt5', 'zsv10pt5-171');
			// Ultra Rares that land in a reverse slot (Paldean Fates) must not be marked reverse holo
			const set = (await TCG.loadSets()).find(s => s.id === 'sv4pt5'), cards = await TCG.loadSet('sv4pt5');
			let urRev = 0; for (let k = 0; k < 3000; k++) urRev += TCG.makePack(set, cards, []).filter(c => c.s === 'UR' && c.rev).length;
			return { rot: [rot.s, rot.t], sl: [sl.s, sl.t], kyu: [kyu.s, kyu.t], vic: [vic.s, vic.r], urRev };
		});
		ok(fixes.rot[0] === 'RT' && fixes.sl[0] === 'SL' && fixes.kyu.join() === 'SR,3' && fixes.vic.join() === 'HR,Black White Rare' && fixes.urRev === 0,
			`mislabelled cards fixed (Rising Rivals Rotoms, Call of Legends shinies, Dragon Vault Kyurem, Victini) and Ultra Rares are never shown as reverse holos (${JSON.stringify(fixes)})`);
		const m = packs.me55;
		ok(m.size === 6 && m.pika === 1 && m.energy === 1 && !m.cls.U && m.cls.CC > 0 && m.cls.IR > 0,
			`30th Celebration: 6 cards (2 commons, a common/IR/Classic slot, a Pikachu, the rare slot, a foil Energy), 1 Pikachu and 1 Energy every pack; Classic ${(m.cls.CC / 30).toFixed(1)}% / IR ${(m.cls.IR / 30).toFixed(1)}% of packs`);
		ok(packs.sv1.size === 11 && packs.sv1.revPerPack >= 1.6 && packs.sv1.energy === 1, `Scarlet & Violet: 4 commons, 3 uncommons, 2 reverse slots, a rare, an Energy (11); hits in ${(packs.sv1.hitPacks * 100).toFixed(0)}% of packs`);
		ok(packs.base1.size === 11 && packs.base1.revPerPack === 0 && packs.base1.energy === 1, 'Base Set: 6 commons, 3 uncommons, a rare, an Energy (11), no reverse holos');
		ok(packs.ex1.size === 9 && packs.dp1.size === 10 && packs.xy1.size === 10 && packs.sm1.size === 11 && packs.base6.revPerPack === 1, 'EX 9, Diamond & Pearl 10, XY 10, Sun & Moon 11 with its Energy, Legendary Collection adds the first reverse holo');
		ok(packs.swsh12pt5.cls.GG > 0 && packs.sm115.cls.SH > 0 && packs.cel25.size === 4 && packs.cel25.cls.CC > 0 && packs.g1.cls.RCC === 150,
			'special sets: Crown Zenith Galarian Gallery, Hidden Fates shiny vault, Celebrations 4 cards with Classic Collection, Generations Radiant Collection every pack');

		const flow = await page.evaluate(async () => {
			const out = {};
			TCG.start(); await TCG.load();
			await TCG.open();
			TCG.st.freeBank = 1; TCG.st.freeDay = tcgToday(); TCG.st.weekBuy = { k: TCG.weekKey(), n: TCG.WEEK_MAX }; await TCG.draw(); // one free pack left today; no cheap set-of-the-week packs
			out.starter = TCG.st.bp === TCG.STARTER && TCG.st.starter;
			out.starterAmt = TCG.STARTER;
			out.btn = /🃏/.test((document.getElementById('tcgBtn') || {}).textContent || '') || !!document.querySelector('.tcgcard');
			out.free = !!document.querySelector('[data-free="1"]');
			// open the free pack: tear, flip through, summary
			document.querySelector('[data-buy][data-free="1"]').click();
			// Open asks how many, starting at 1
			for (let i = 0; i < 50 && !document.querySelector('.tcgcountin'); i++) await new Promise(r => setTimeout(r, 50));
			out.askOne = document.querySelector('#cN').value === '1' && !document.querySelector('[data-several]');
			document.querySelector('#cGo').click();
			for (let i = 0; i < 50 && !document.querySelector('.tcgpack'); i++) await new Promise(r => setTimeout(r, 50));
			const pimg = document.querySelector('.tcgpackimg'); await new Promise(r => setTimeout(r, 400));
			out.packArt = !!pimg && pimg.complete && pimg.naturalWidth > 100;
			document.querySelector('.tcgpack').click();
			for (let i = 0; i < 60 && !document.querySelector('.tcgflip'); i++) await new Promise(r => setTimeout(r, 50));
			out.flipped = !!document.querySelector('.tcgflip');
			out.back = getComputedStyle(document.querySelector('.tcgback')).backgroundImage.includes('back.jpg');
			document.querySelector('.tcgflip').click(); await new Promise(r => setTimeout(r, 100));
			out.second = /2 \//.test(document.querySelector('.tcgreveal').textContent);
			document.querySelector('.tcgskip').click(); await new Promise(r => setTimeout(r, 100));
			out.summary = document.querySelectorAll('.tcgsumc').length;
			out.freeUsed = TCG.st.freeBank === 0 && TCG.st.bp === TCG.STARTER;
			out.cards = Object.values(TCG.st.cards).reduce((a, b) => a + b, 0);
			// a paid one
			document.querySelector('#tAgain').click();
			for (let i = 0; i < 50 && !document.querySelector('.tcgpack'); i++) await new Promise(r => setTimeout(r, 50));
			document.querySelector('.tcgpack').click();
			for (let i = 0; i < 60 && !document.querySelector('.tcgskip'); i++) await new Promise(r => setTimeout(r, 50));
			document.querySelector('.tcgskip').click(); await new Promise(r => setTimeout(r, 100));
			out.paidSet = (TCG.view && TCG.view.set) || TCG.sets[TCG.sets.length - 1].id;
			out.paid = TCG.st.bp === TCG.STARTER - TCG.priceOf(out.paidSet) && TCG.st.opened === 2;
			// smaller packs cost less (10 BP a card under 8 cards), and so do their boxes and set-of-the-week packs
			out.prices = { sv1: TCG.priceOf('sv1'), pop1: TCG.priceOf('pop1'), cel25: TCG.priceOf('cel25'), me55: TCG.priceOf('me55'), m7ja: TCG.priceOf('m7ja'), m7jaBox: TCG.boxPriceOf('m7ja'), m7jaWeek: TCG.weekPriceOf('m7ja'), sv1Box: TCG.boxPriceOf('sv1'), popBox: TCG.boxPriceOf('pop1') / 36, celBox: TCG.boxPriceOf('cel25') / 36, me55Box: TCG.boxPriceOf('me55') / 36 };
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
			// every set at once: duplicates in two sets, one confirmation, one of each kept
			const other = (await TCG.loadSet(TCG.sets.find(x => x.id !== sid && x.shop !== false).id))[0].i; // a card from another set
			TCG.apply({ cards: { [id]: 2, ...(other ? { [other]: 4 } : {}) } }); await TCG.draw();
			const bp0 = TCG.st.bp, dd = await TCG.dupesAll();
			document.querySelector('#tcgSellEvery').click();
			for (let i = 0; i < 40 && !document.querySelector('#sellAllYes'); i++) await new Promise(r => setTimeout(r, 50));
			const sum = document.querySelector('.tcgsellm .sub').textContent;
			document.querySelector('#sellAllYes').click();
			for (let i = 0; i < 40 && document.querySelector('.tcgsellm'); i++) await new Promise(r => setTimeout(r, 50));
			// a big change goes to the database in one transaction (Firestore refuses more than 500 increments in a write)
			{
				const realUid = TCG.uid, realDb = ACCOUNT.db, realFb = window.firebase;
				const saved = { bp: 10, cards: { a: 1, b: 2 } }; let updates = 0, txs = 0;
				const ref = { update: async (...args) => { updates++; if (args.length / 2 > 500) throw new Error('too many'); }, set: async () => {} };
				TCG.uid = () => 'U1'; window.firebase = { firestore: Object.assign(() => {}, { FieldValue: { increment: n => ({ inc: n }) }, FieldPath: function () {} }) };
				ACCOUNT.db = { doc: () => ref, runTransaction: async fn => { txs++; await fn({ get: async () => ({ data: () => JSON.parse(JSON.stringify(saved)) }), update: (r, upd) => Object.assign(saved, upd), set: () => {} }); } };
				const big = {}; for (let k = 0; k < 900; k++) big['x' + k] = 2; big.b = -1;
				await TCG.db.write({ inc: { bp: 50 }, cards: big });
				await TCG.db.write({ inc: { bp: 1 }, cards: { a: 1 } });
				out.bigWrite = { txs, updates, bp: saved.bp, b: saved.cards.b, x: saved.cards.x5, n: Object.keys(saved.cards).length, clean: Object.keys(TCG.clean({ cards: { a: 0, b: 2, c: -1 } }).cards).join() };
				TCG.uid = realUid; ACCOUNT.db = realDb; window.firebase = realFb;
			}
			out.sellEvery = { sets: dd.bySet.length, wantSets: other && TCG.setIdOf(other) !== sid ? 2 : 1, n: dd.n, wantN: other ? 5 : 2, bp: TCG.st.bp - bp0 === dd.bp, sum: /\+[\d,]+ BP/.test(sum), left: Object.values(TCG.st.cards).every(n => n === 1), btn: !document.querySelector('#tcgSellEvery') };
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
			TCG.st.bp = 0; TCG.st.starter2 = false; await TCG.open(); out.topUp = TCG.st.bp; await TCG.open(); out.topUpOnce = TCG.st.bp; TCG.close();
			// the group's view: profile and Cards tab
			const look = { tcg: { unique: 40, total: 52, sets: 1, best: TCG.st.best, showcase: TCG.st.showcaseCards } };
			out.profile = /40 different cards/.test(TCG.profileHTML(look)) && /tcgshow/.test(TCG.profileHTML(look));
			// pinned cards outside the Cards window: a tap opens the card up close; your own can swap places
			const ids3 = Object.keys(TCG.st.cards).filter(k => k !== id).slice(0, 2);
			for (const k of ids3) { const sc = await TCG.loadSet(k.slice(0, k.lastIndexOf('-'))); TCG.pin(sc.find(x => x.i === k)); }
			const holder = document.createElement('div'); holder.className = 'modal groupm';
			holder.innerHTML = TCG.profileHTML({ tcg: { unique: 40, total: 52, sets: 1, best: [] } }, true); document.body.appendChild(holder);
			TCG.bindShowcase(holder, true);
			out.pinnedOwn = holder.querySelectorAll('[data-scard][data-pin]').length === 3;
			holder.querySelector('[data-scard]').click(); await new Promise(r => setTimeout(r, 600));
			out.tapZoom = !!document.querySelector('body > .tcgzoom.tcgzfix');
			if (document.querySelector('#zClose')) document.querySelector('#zClose').click();
			const order0 = TCG.st.showcaseCards.map(c => c.i);
			TCG.swapPins(order0[0], order0[2]);
			const order1 = TCG.st.showcaseCards.map(c => c.i);
			out.swapped = order1[0] === order0[2] && order1[2] === order0[0] && order1[1] === order0[1];
			holder.remove();
			GROUP.players = [{ uid: 'A', name: 'Ash', tcg: { unique: 10, total: 12, sets: 0, best: [] } }, { uid: 'B', name: 'Brock', tcg: { unique: 30, total: 31, sets: 1, best: [] } }];
			const html = TCG.groupHTML(['A', 'B'], { A: 'Ash', B: 'Brock' }, 'A');
			out.group = html.indexOf('Brock') < html.indexOf('Ash');
			TCG.close();
			return out;
		});
		ok(flow.starter && flow.starterAmt === 1000, `the first visit gives the 1,000 BP starter gift`);
		ok(flow.free && flow.flipped && flow.second && flow.summary >= 4 && flow.freeUsed, 'open the free pack: tear it, flip the cards one by one, see the summary (no BP spent)');
		ok(flow.askOne, 'one Open button per set: it asks how many, starting at 1 (no separate Open several)');
		ok(flow.packArt && flow.back, 'packs show the set\'s real booster art, cards flip from the real card back');
		ok(flow.paid, `a paid pack costs its price (${flow.paidSet})`);
		ok(JSON.stringify(flow.prices) === JSON.stringify({ sv1: 100, pop1: 20, cel25: 40, me55: 60, m7ja: 50, m7jaBox: 1440, m7jaWeek: 30, sv1Box: 2880, popBox: 15, celBox: 30, me55Box: 50 }), `smaller packs cost less: 10 BP a card (${JSON.stringify(flow.prices)})`);
		ok(flow.binder && flow.sold1 && flow.soldAll, 'binder shows owned and missing cards; selling one duplicate, or all of a set, keeps one of each');
		ok(flow.topUp === 400 && flow.topUpOnce === 400, 'players who got the very first starter get the difference once');
		ok(flow.bigWrite && flow.bigWrite.txs === 1 && flow.bigWrite.updates === 1 && flow.bigWrite.bp === 60 && flow.bigWrite.b === 1 && flow.bigWrite.x === 2 && flow.bigWrite.n === 902 && flow.bigWrite.clean === 'b', `big changes are saved in one transaction, small ones as increments; 0 counts aren't owned (${JSON.stringify(flow.bigWrite)})`);
		ok(flow.sellEvery && flow.sellEvery.sets === flow.sellEvery.wantSets && flow.sellEvery.n === flow.sellEvery.wantN && flow.sellEvery.bp && flow.sellEvery.sum && flow.sellEvery.left && flow.sellEvery.btn, `sell all duplicates (every set): one confirmation, one of each kept (${JSON.stringify(flow.sellEvery)})`);
		ok(flow.pinnedOwn && flow.tapZoom && flow.swapped, `pinned cards on a profile: tap opens the card up close (outside the Cards window), and your own swap places (${JSON.stringify([flow.pinnedOwn, flow.tapZoom, flow.swapped])})`);
		ok(flow.pinned && flow.profile && flow.group, 'pin a card to your profile; the profile and the Group "Cards" tab show collections');
		ok(flow.bp.a === 800 && flow.bp.b === 0 && flow.bp.c === 200 && flow.bp.easy === 100 && flow.bp.hard === 300 && flow.bp.capTotal === 4200,
			`Battle Points: win 400 + 400 first today, never twice, loss 200, Claudio Easy 100 / Hard 300, no daily Claudio limit (${JSON.stringify(flow.bp)})`);

		// ---------- the admin's test collection (preview link only) ----------
		const test = await page.evaluate(async () => {
			const real = JSON.stringify(TCG.st);
			window.ATWF_TCG_TEST = true; TCG.st = null; TCG.loading = null;
			let shared = 0; const share = TCG.db.shareSummary; TCG.db.shareSummary = () => { shared++; };
			await TCG.load(); await TCG.open();
			const bp0 = TCG.st.bp;
			for (let k = 0; k < 15; k++) await TCG.buy('sv1', true);
			const out = { opened: TCG.st.opened, bpSame: TCG.st.bp === bp0, noStarter: bp0 === 0, banner: !!document.querySelector('.tcgtest'),
				btn: /TEST/.test(document.getElementById('tcgBtn')?.textContent || ''), realUntouched: localStorage.getItem('dr-tcg') === real || JSON.parse(localStorage.getItem('dr-tcg')).opened === JSON.parse(real).opened };
			TCG.view.tab = 'trades'; await TCG.draw(); out.tradesOff = /Trading is off/.test(document.querySelector('.tcgbody').textContent);
			await TCG.shareSummary(); out.shared = shared;
			TCG.close(); window.ATWF_TCG_TEST = false; TCG.db.shareSummary = share; TCG.st = null; TCG.loading = null; await TCG.load();
			out.backToReal = TCG.st.opened === JSON.parse(real).opened;
			return out;
		});
		ok(test.opened === 15 && test.bpSame && test.noStarter && test.banner && test.btn && test.tradesOff && test.shared === 0 && test.realUntouched && test.backToReal,
			`admin test collection: 15 free packs in a row, separate from the real collection, no group summary, trading off (${JSON.stringify(test)})`);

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
		// finding trades: who has what you're missing, ⚡ quick swap, and "friends who have it" on a missing card
		await ash.evaluate(async () => { TCG.apply({ cards: { 'base1-60': 2 } }); await TCG.shareSummary(); });   // Ash: a spare Ponyta
		await brock.evaluate(async () => { TCG.apply({ cards: { 'base1-61': 2 } }); await TCG.shareSummary(); }); // Brock: a spare Rattata
		const find = await ash.evaluate(async () => {
			const sleep = ms => new Promise(r => setTimeout(r, ms));
			await window.__players();
			const brock = GROUP.players.find(p => p.uid === 'U2'), m = TCG.matches(TCG.ownOf(brock));
			await TCG.loadSetsOf(TCG.ownOf(brock), TCG.st.cards);
			const sw = TCG.quickSwap(TCG.ownOf(brock));
			TCG.view.tab = 'trades'; TCG.view.trade = { friend: null, give: [], want: [] }; await TCG.draw();
			const friendLine = document.querySelector('[data-tfriend="U2"]').textContent;
			document.querySelector('[data-tfriend="U2"]').click(); await sleep(400);
			const before = [...document.querySelectorAll('[data-tpick^="want|"]')].map(b => b.dataset.tpick.split('|')[1]);
			document.querySelector('#tQuick').click(); await sleep(300);
			const filled = { give: TCG.view.trade.give.map(c => c.i), want: TCG.view.trade.want.map(c => c.i) };
			TCG.view.trade = null; TCG.close && TCG.close();
			await TCG.open('binder'); TCG.view.set = 'base1'; await TCG.draw();
			await TCG.zoom('base1-61'); await sleep(300);
			const ask = document.querySelector('[data-zask="U2"]'), askText = ask && ask.textContent;
			if (ask) ask.click(); await sleep(400);
			const preset = TCG.view.trade && TCG.view.trade.friend === 'U2' && TCG.view.trade.want.map(c => c.i).join();
			TCG.view.trade = null;
			return { m, sw: { give: sw.give.map(c => c.i), want: sw.want.map(c => c.i) }, friendLine, before, filled, askText, preset };
		});
		ok(find.m.theyHave >= 2 && find.m.theySpare >= 1 && find.m.youSpare >= 1 && /has \d+ you need/.test(find.friendLine), `the friend list shows how many cards each of you has that the other needs (${find.friendLine.trim()})`);
		ok(find.before.includes('base1-61') && !find.before.includes('base1-58'), 'their side lists only cards you\'re missing (not the Pikachu you already have)');
		ok(find.sw.give.join() === 'base1-60' && find.sw.want.join() === 'base1-61' && find.filled.want.join() === 'base1-61', `⚡ quick swap: your spare Ponyta for their spare Rattata (${JSON.stringify(find.filled)})`);
		ok(/Brock/.test(find.askText || '') && /spare/.test(find.askText) && find.preset === 'base1-61', 'a missing card shows which friends have it; "ask" starts a trade with it already picked');
		// any card, even someone's only copy, when both agree
		const only = await ash.evaluate(async () => {
			await window.__players();
			const brock = GROUP.players.find(p => p.uid === 'U2'), counts = TCG.ownOf(brock);
			TCG.view.trade = { friend: 'U2', give: [], want: [] }; TCG.view.tab = 'trades'; await TCG.draw();
			const shown = !!document.querySelector('[data-tpick="want|base1-44"] .tcglast');
			TCG.view.trade = null;
			await TCG.sendTrade({ uid: 'U2', name: 'Brock' }, [{ i: 'base1-4', n: 'Charizard', t: 'H', img: '', r: 'Rare Holo' }], [{ i: 'base1-44', n: 'Bulbasaur', t: 'C', img: '', r: 'Common' }]);
			return { bulba: counts['base1-44'], shown };
		});
		await sleep(400);
		await brock.evaluate(async () => { await new Promise(r => setTimeout(r, 300)); await TCG.answerTrade(TCG.incoming[0], true); });
		await sleep(700);
		const onlyDone = await ash.evaluate(() => ({ bulba: TCG.st.cards['base1-44'], zard: TCG.st.cards['base1-4'] || 0 }));
		const brockNow = await brock.evaluate(() => ({ bulba: TCG.st.cards['base1-44'] || 0, zard: TCG.st.cards['base1-4'] }));
		ok(only.bulba === 1 && only.shown && onlyDone.bulba === 1 && onlyDone.zard === 0 && brockNow.bulba === 0 && brockNow.zard === 1,
			'trade for any card: Ash asks for Brock\'s only Bulbasaur (marked "only 1"), Brock agrees, they swap');
		await ash.evaluate(() => TCG.apply({ cards: { 'base1-4': 1 } })); // give Ash a Charizard back for the next checks
		await sleep(300);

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
		// big, uneven trades: "Give all he needs" fills one copy of each spare Brock is missing (from the picked set), no 6-card cap
		const base = await ash.evaluate(async () => (await TCG.loadSet('base1')).map(c => c.i));
		const mineBig = Object.fromEntries(base.slice(62, 102).map(id => [id, 3])); // 40 cards Brock doesn't have, 3 copies each
		await ash.evaluate(async c => { TCG.apply({ cards: c }); await TCG.shareSummary(); }, mineBig);
		const big = await ash.evaluate(async () => {
			const sleep = ms => new Promise(r => setTimeout(r, ms));
			await window.__players();
			TCG.view.tab = 'trades'; TCG.view.trade = { friend: 'U2', give: [], want: [], mySet: 'base1', theirSet: 'base1' }; await TCG.draw();
			document.querySelector('#tQuickGive').click(); await sleep(300);
			const give = TCG.view.trade.give.length, want = TCG.view.trade.want.length, oneEach = new Set(TCG.view.trade.give.map(c => c.i)).size === give;
			const sum = document.querySelector('.tcgtradesum').textContent;
			document.querySelector('#tSend').click(); await sleep(500);
			return { give, want, oneEach, grouped: /4\d cards from 1 set/.test(sum), held: TCG.st.cards['base1-63'] };
		});
		await sleep(500);
		const stored = Object.values(store.trades).find(t => t.status === 'open');
		const bigAcc = await brock.evaluate(async () => {
			await new Promise(r => setTimeout(r, 300)); TCG.view.tab = 'trades'; TCG.view.trade = null; await TCG.open('trades'); await TCG.draw();
			const shown = /4\d cards from 1 set/.test(document.querySelector('.tcgbody').textContent);
			await TCG.answerTrade(TCG.incoming[0], true);
			return { shown, got: Object.keys(TCG.st.cards).filter(id => /^base1-(6[3-9]|[7-9]\d|10[0-2])$/.test(id)).length };
		});
		await sleep(700);
		ok(big.give >= 40 && big.want === 0 && big.oneEach && big.grouped && big.held === 2,
			`"Give all he needs": one copy of each spare Brock is missing (the 40 new ones and more), nothing asked back, shown grouped by set (${JSON.stringify(big)})`);
		ok(stored && stored.give.length >= 40 && typeof stored.give[0] === 'string' && stored.want.length === 0 && bigAcc.shown && bigAcc.got >= 39,
			`saved as card ids (so thousands fit), Brock sees it grouped and accepts a 40-for-0 trade (${JSON.stringify(bigAcc)})`);
		// open several packs at once: choose how many, one purchase, skip to one summary
		const multi = await ash.evaluate(async () => {
			const wait = async (sel, ms = 3000) => { for (let t = 0; t < ms / 50 && !document.querySelector(sel); t++) await new Promise(r => setTimeout(r, 50)); return document.querySelector(sel); };
			(TCG.st.freeBank = 0, TCG.st.freeDay = new Date().toLocaleDateString('en-CA')); // free pack already used today
			TCG.st.bp = 1020; TCG.view.tab = 'packs'; await TCG.open(); await TCG.draw();
			const before = { bp: TCG.st.bp, opened: TCG.st.opened, cards: Object.values(TCG.st.cards).reduce((a, b) => a + b, 0) };
			TCG.view.lastCount = 0; document.querySelector('[data-buy="sv1"]').click();
			await wait('.tcgcountin');
			const max = Number(document.querySelector('#cN').max);
			document.querySelector('[data-cn="10"]').click();
			const cost = document.querySelector('.tcgcost').textContent;
			document.querySelector('#cGo').click();
			await wait('.tcgpack');
			const hint = document.querySelector('.tcgpackhint').textContent;
			const stacked = document.querySelectorAll('.tcgpk:not(.front)').length;
			await new Promise(r => setTimeout(r, 950)); // the packs gather into a stack
			const popsBefore = document.querySelectorAll('.tcgpk:not(.open)').length;
			document.querySelector('.tcgmain').click();
			await new Promise(r => setTimeout(r, 900)); const popping = document.querySelectorAll('.tcgpk.open').length, fewer = document.querySelectorAll('.tcgpk:not(.open)').length < popsBefore;
			await wait('.tcgflip', 6000);
			const nextPack = !!document.querySelector('.tcgskippack');
			const first = /Pack 1 of 10/.test(document.querySelector('.tcgpos').textContent);
			document.querySelector('.tcgskippack').click(); await new Promise(r => setTimeout(r, 100));
			const second = first && /Pack 2 of 10 · 1 \//.test(document.querySelector('.tcgpos').textContent) && !document.querySelector('.tcgpackhold');
			document.querySelector('.tcgskip').click(); await wait('.tcgsum');
			const sum = document.querySelector('.tcgsum');
			const got = Object.values(TCG.st.cards).reduce((a, b) => a + b, 0) - before.cards;
			const packsShown = [...sum.querySelectorAll('.tcgsumh')].filter(h => /^Pack \d+$/.test(h.textContent)).length;
			const shown = [...sum.querySelectorAll('.tcgsumgrid:not(.best) .tcgsumc')].length;
			const r = { max, cost, hint, stacked, popsBefore, popping, fewer, packsShown, nextPack, second, bp: TCG.st.bp, opened: TCG.st.opened - before.opened, got, shown, title: sum.querySelector('h2').textContent,
				again: (sum.querySelector('#tAgainMany') || {}).disabled === undefined ? 'none' : 'shown' };
			// not enough BP: the chooser stops at what you can afford
			sum.querySelector('#tDone').click(); await new Promise(r => setTimeout(r, 100));
			TCG.st.bp = 220; TCG.chooseCount('sv1'); await wait('.tcgcountin');
			r.max2 = Number(document.querySelector('#cN').max);
			document.querySelector('#cCancel').click();
			r.tooMany = await TCG.buyMany('sv1', 5, false);
			return r;
		});
		ok(multi.max === 10 && /10 packs · 1000 BP/.test(multi.cost) && /10 packs/.test(multi.hint) && multi.stacked === 9, `choose how many packs: up to what you can afford, total cost shown (${JSON.stringify(multi)})`);
		ok(multi.bp === 20 && multi.opened === 10 && multi.got >= 90 && multi.title.includes('10 packs'), 'one purchase: 1,000 BP, 10 packs into the binder');
		ok(multi.popping > 0 && multi.fewer, `after your cut, the packs open one after another, each popping its own top, and the stack shrinks (${multi.popping} popping, stack ${multi.popsBefore} → fewer)`);
		ok(multi.nextPack && multi.second, 'all 10 packs are cut at once; the cards run through them, "Next pack" jumps to the next one');
		ok(multi.packsShown === 10 && multi.shown >= 90 && multi.shown <= multi.got, 'the results show every card, pack by pack (Energy left out)');
		ok(multi.max2 === 2 && multi.tooMany === null, "with 220 BP: at most 2 packs, and buying 5 is refused");

		// TCG Pocket-style opening: swipe across the top to cut, cards in a stack, hits face down until tapped
		await ash.evaluate(async () => {
			const cards = await TCG.loadSet('base1'), pick = t => cards.find(c => c.t === t);
			window.__mk = TCG.makePack; TCG.makePack = () => [pick('C'), pick('U'), pick('R'), { ...cards.find(c => c.t === 'H' && !c.ch) }];
			TCG.st.bp = 500; (TCG.st.freeBank = 0, TCG.st.freeDay = new Date().toLocaleDateString('en-CA')); localStorage.setItem('dr-vol-fx', '60');
			TCG.opening = false; document.querySelectorAll('.tcgopen').forEach(o => o.remove());
			TCG.openPacks('base1', 1, false);
		});
		await ash.waitForSelector('.tcgpackhold');
		const box = await ash.locator('.tcgpackhold').boundingBox();
		await ash.mouse.move(box.x + 10, box.y + box.height * 0.12); await ash.mouse.down();
		await ash.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.12, { steps: 5 });
		const glowing = await ash.evaluate(() => document.querySelector('.tcgpackhold').classList.contains('glowing'));
		await ash.mouse.move(box.x + box.width - 5, box.y + box.height * 0.12, { steps: 5 }); await ash.mouse.up();
		const cutOk = await ash.evaluate(() => document.querySelector('.tcgpackhold.cut') !== null);
		await ash.waitForTimeout(120);
		const plainSparks = await ash.evaluate(() => ({ n: TCG.fxNow.count(), beams: getComputedStyle(document.querySelector('.tcgbeams')).display }));
		await ash.waitForSelector('.tcgflip:not(.ghost)', { timeout: 3000 });
		await ash.evaluate(async () => { for (let i = 0; i < 60; i++) { const f = document.querySelector('.tcgreveal .tcgflip'); if (f && !f.getAnimations().some(an => an.playState === 'running')) break; await new Promise(r => setTimeout(r, 25)); } }); // (its entrance done)
		const fb = await ash.locator('.tcgreveal .tcgflip').boundingBox();
		await ash.mouse.move(fb.x + fb.width / 2, fb.y + fb.height / 2); await ash.mouse.down();
		await ash.mouse.move(fb.x + fb.width / 2 + 160, fb.y + fb.height / 2, { steps: 6 }); await ash.mouse.up();
		await ash.waitForTimeout(150);
		const swiped = await ash.evaluate(() => /2 \/ 4/.test(document.querySelector('.tcgreveal').textContent));
		const hit = await ash.evaluate(async () => {
			const step = async () => { document.querySelector('.tcgreveal .tcgflip').click(); await new Promise(r => setTimeout(r, 120)); };
			await step(); await step(); // to the 4th card: Charizard, a holo rare (not a hit)
			const f = document.querySelector('.tcgreveal .tcgflip');
			return { n: /4 \/ 4/.test(document.querySelector('.tcgreveal').textContent), face: f.classList.contains('face') };
		});
		// peek: drag slowly and the stack tilts to show the edges of the cards behind (a hit's edge glows gold);
		// letting go springs it back on the same card; a flick still sends the card away
		await ash.evaluate(async () => {
			document.querySelectorAll('.tcgopen').forEach(o => o.remove()); TCG.opening = false;
			const sv = await TCG.loadSet('sv1'), ex = sv.find(c => c.t === '1'), c0 = sv.find(c => c.t === 'C');
			TCG.makePack = () => [{ ...c0 }, { ...c0 }, { ...ex }];
			TCG.openPacks('sv1', 1, false);
			for (let i = 0; i < 40 && !document.querySelector('.tcgmain'); i++) await new Promise(r => setTimeout(r, 50));
			document.querySelector('.tcgmain').click();
			for (let i = 0; i < 60 && !document.querySelector('.tcgreveal'); i++) await new Promise(r => setTimeout(r, 50));
			await new Promise(r => setTimeout(r, 600));
		});
		const fb2 = await ash.locator('.tcgreveal .tcgflip').boundingBox();
		const edges = await ash.evaluate(() => [...document.querySelectorAll('.tcgedge')].map(e => e.className.replace('tcgedge ', '')));
		await ash.mouse.move(fb2.x + fb2.width / 2, fb2.y + fb2.height / 2); await ash.mouse.down();
		for (let i = 1; i <= 8; i++) { await ash.mouse.move(fb2.x + fb2.width / 2 + i * 10, fb2.y + fb2.height / 2); await ash.waitForTimeout(40); }
		const peeking = await ash.evaluate(() => parseFloat(document.querySelector('.tcgstack').style.getPropertyValue('--peek')));
		await ash.waitForTimeout(80); await ash.mouse.up(); await ash.waitForTimeout(150);
		const after = await ash.evaluate(() => ({ same: /1 \/ 3/.test(document.querySelector('.tcgpos').textContent), peek: document.querySelector('.tcgstack').style.getPropertyValue('--peek') }));
		const fb3 = await ash.locator('.tcgreveal .tcgflip').boundingBox();
		await ash.mouse.move(fb3.x + fb3.width / 2, fb3.y + fb3.height / 2); await ash.mouse.down(); await ash.mouse.move(fb3.x + fb3.width / 2 - 90, fb3.y + fb3.height / 2, { steps: 2 }); await ash.mouse.up();
		await ash.waitForTimeout(150);
		const flicked = await ash.evaluate(() => /2 \/ 3/.test(document.querySelector('.tcgpos').textContent));
		await ash.evaluate(() => { document.querySelector('.tcgskip').click(); document.querySelector('#tDone').click(); TCG.makePack = window.__mk; });
		ok(edges.join() === 'e-plain,e-gold' && peeking > 15, `drag slowly: the stack tilts and shows the edges behind, the ex glowing gold (${edges.join()}, tilt ${peeking}°)`);
		ok(after.same && after.peek === '0deg', 'let go: it springs back, still on the same card');
		ok(flicked, 'a quick swipe sends the card away');
		// on a PC: a click with a little wobble still collects the card; a long hold that doesn't move peeks and doesn't
		const clicks = await ash.evaluate(async () => {
			const sleep = ms => new Promise(r => setTimeout(r, ms));
			document.querySelectorAll('.tcgopen').forEach(o => o.remove()); TCG.opening = false;
			const sv = await TCG.loadSet('sv1'), c0 = sv.find(c => c.t === 'C');
			TCG.makePack = () => [{ ...c0 }, { ...c0 }, { ...c0 }, { ...c0 }];
			TCG.openPacks('sv1', 1, false);
			for (let i = 0; i < 40 && !document.querySelector('.tcgmain'); i++) await sleep(50);
			document.querySelector('.tcgmain').click();
			for (let i = 0; i < 60 && !document.querySelector('.tcgreveal'); i++) await sleep(50);
			await sleep(400);
		});
		const pos = () => ash.evaluate(() => document.querySelector('.tcgpos').textContent.match(/(\d) \//)[1]);
		const pos2 = () => ash.evaluate(() => document.querySelector('.tcgpos').textContent.match(/(\d+) \//)[1]);
		let fb4 = await ash.locator('.tcgreveal .tcgflip').boundingBox();
		await ash.mouse.move(fb4.x + 100, fb4.y + 150); await ash.mouse.down(); await ash.mouse.move(fb4.x + 104, fb4.y + 152); await ash.waitForTimeout(80); await ash.mouse.up(); await ash.waitForTimeout(150);
		const afterWobble = await pos();
		fb4 = await ash.locator('.tcgreveal .tcgflip').boundingBox();
		await ash.mouse.move(fb4.x + 100, fb4.y + 150); await ash.mouse.down(); await ash.waitForTimeout(450);
		const held = await ash.evaluate(() => document.querySelector('.tcgstack').classList.contains('held'));
		await ash.mouse.move(fb4.x + 160, fb4.y + 150, { steps: 3 }); await ash.waitForTimeout(100); await ash.mouse.move(fb4.x + 260, fb4.y + 150, { steps: 2 }); await ash.mouse.up(); await ash.waitForTimeout(200);
		const afterHold = await pos();
		await ash.evaluate(() => { document.querySelector('.tcgskip').click(); document.querySelector('#tDone').click(); TCG.makePack = window.__mk; });
		// every part of the card takes a click, wherever the mouse has been (hovering tilts the whole stack, never just the top card)
		await ash.evaluate(async () => {
			const sleep = ms => new Promise(r => setTimeout(r, ms));
			document.querySelectorAll('.tcgopen').forEach(o => o.remove()); TCG.opening = false;
			const sv = await TCG.loadSet('sv1'), c0 = sv.find(c => c.t === 'C');
			TCG.makePack = () => Array.from({ length: 11 }, () => ({ ...c0 }));
			TCG.openPacks('sv1', 1, false);
			for (let i = 0; i < 40 && !document.querySelector('.tcgmain'); i++) await sleep(50);
			document.querySelector('.tcgmain').click();
			for (let i = 0; i < 60 && !document.querySelector('.tcgreveal'); i++) await sleep(50);
			await sleep(500);
		});
		const spots = [[0.06, 0.05], [0.94, 0.05], [0.5, 0.5], [0.06, 0.95], [0.94, 0.95], [0.5, 0.03], [0.97, 0.5], [0.03, 0.5], [0.5, 0.97]];
		const got = [];
		for (const [sx, sy] of spots) {
			const fb5 = await ash.locator('.tcgreveal .tcgflip').boundingBox();
			await ash.mouse.move(fb5.x + fb5.width * 0.92, fb5.y + fb5.height * 0.9, { steps: 3 }); await ash.waitForTimeout(120); // hover a corner first
			const before = await pos2();
			await ash.mouse.move(fb5.x + fb5.width * sx, fb5.y + fb5.height * sy); await ash.mouse.down(); await ash.waitForTimeout(60); await ash.mouse.up(); await ash.waitForTimeout(160);
			got.push(Number(await pos2()) - Number(before));
		}
		const faceTilt = await ash.evaluate(() => getComputedStyle(document.querySelector('.tcgreveal .tcgflip')).transform);
		await ash.evaluate(() => { document.querySelector('.tcgskip').click(); document.querySelector('#tDone').click(); TCG.makePack = window.__mk; });
		ok(got.every(g => g === 1), `a click anywhere on the card collects it, even after hovering a corner (${got.join(',')})`);
		ok(!/matrix3d/.test(faceTilt), `hovering never tilts the top card on its own, so nothing pokes through it (${faceTilt.slice(0, 30)})`);
		// god packs: the real sets' contents, at 1 in 100 (here forced), and their own moment when opened
		const gods = await ash.evaluate(async () => {
			const sleep = ms => new Promise(r => setTimeout(r, ms));
			document.querySelectorAll('.tcgopen').forEach(o => o.remove()); TCG.opening = false;
			const odds = TCG.GOD_ODDS, out = {}; TCG.st.bp = 1e7;
			TCG.GOD_ODDS = 1;
			for (const sid of ['sv8pt5', 'zsv10pt5', 'rsv10pt5', 'me2pt5', 'sv3pt5']) {
				const got = await TCG.buyMany(sid, 2, false), p = got.packs[0], plain = p.filter(c => !c.energy && !c.god);
				out[sid] = { order: p.filter(c => !c.energy).map(c => c.i.split('-')[1]).join(','), god: p.god, n: p.filter(c => !c.energy).length, hits: p.filter(c => c.god).map(c => c.s).join(','), plain: plain.map(c => c.s).join(''), uniq: new Set(p.map(c => c.i)).size === p.length, names: p.filter(c => c.god).map(c => c.n).join('|'), stat: (TCG.st.packStats[sid] || {}).god };
			}
			TCG.GOD_ODDS = 1e9; // and never when the odds say no
			const plainPack = (await TCG.buyMany('zsv10pt5', 5, false)).packs.some(p => p.god);
			TCG.GOD_ODDS = 1;
			TCG.openPacks('zsv10pt5', 1, false);
			for (let i = 0; i < 40 && !document.querySelector('.tcgmain'); i++) await sleep(50);
			const shaking = !!document.querySelector('.tcgpackhold.godhold');
			document.querySelector('.tcgmain').click();
			let banner = '';
			for (let i = 0; i < 60 && !banner; i++) { await sleep(50); const b = document.querySelector('.tcggodcine'); if (b) banner = b.querySelector('.gctitle').textContent + (b.querySelector('.gcsub') ? ' +sub' : ''); }
			for (let i = 0; i < 120 && !document.querySelector('.tcggodcine.ready'); i++) await sleep(50);
			const landed = document.querySelector('.tcggodcine').classList.contains('hit');
			document.querySelector('.tcggodcine').click();
			for (let i = 0; i < 60 && !document.querySelector('.tcgreveal'); i++) await sleep(50);
			document.querySelector('.tcgreveal .tcgflip').click(); await sleep(200); // past the Energy, to the first hit
			const during = { sky: document.querySelector('.tcgrare').classList.contains('god'), count: (document.querySelector('.tcggodcount') || {}).textContent || '' };
			document.querySelector('.tcgskip').click();
			await sleep(300);
			const tag = (document.querySelector('.tcgsum .tcggodtag') || {}).textContent || '', glow = !!document.querySelector('.tcgsum.godsum .godgrid');
			document.querySelector('#tDone').click();
			TCG.GOD_ODDS = odds;
			return { out, plainPack, banner, tag, odds, shaking, landed, during, glow };
		});
		const G = gods.out, demi = G.sv3pt5;
		ok(JSON.stringify(gods.odds) === '{"sv3pt5":150,"sv8pt5":300,"me2pt5":300,"zsv10pt5":350,"rsv10pt5":350}' && !gods.plainPack, `god packs: odds per set, and none when the roll says no (${JSON.stringify(gods.odds)}, ${gods.plainPack})`);
		ok(G.sv8pt5.order === '74,144,146,149,150,153,155,156,161,167', `Prismatic Evolutions: the common Eevee, then Leafeon, Flareon, Vaporeon, Glaceon, Jolteon, Espeon, Sylveon, Umbreon, Eevee (${G.sv8pt5.order})`);
		ok(G.sv8pt5.god === 'god' && G.sv8pt5.hits.split(',').length === 9 && /^SIR(,SIR){8}$/.test(G.sv8pt5.hits) && ['Eevee', 'Vaporeon', 'Jolteon', 'Flareon', 'Espeon', 'Umbreon', 'Leafeon', 'Glaceon', 'Sylveon'].every(n => G.sv8pt5.names.includes(n)) && G.sv8pt5.uniq,
			`Prismatic Evolutions: the Eevee family's 9 SIRs (${G.sv8pt5.names})`);
		ok(['zsv10pt5', 'rsv10pt5'].every(s => G[s].hits === 'IR,IR,IR,IR,IR,IR,IR,IR,IR,SIR' && G[s].n === 10 && G[s].uniq), `Black Bolt and White Flare: 9 IR + 1 SIR (${G.zsv10pt5.hits})`);
		ok(G.me2pt5.hits === 'MAR,MAR,MAR,SIR,SIR,SIR,SIR,SIR,SIR,SIR' && G.me2pt5.uniq, `Ascended Heroes: 3 MAR + 7 SIR (${G.me2pt5.hits})`);
		ok(demi.god === 'demi' && demi.hits === 'IR,IR,SIR' && /^(Bulbasaur\|Ivysaur\|Venusaur ex|Charmander\|Charmeleon\|Charizard ex|Squirtle\|Wartortle\|Blastoise ex)$/.test(demi.names) && demi.plain.length === 7 && /^[CU]+$/.test(demi.plain),
			`151 demi-god pack: one starter line, the other 7 cards normal (${demi.names}; ${demi.plain})`);
		ok(Object.values(G).every(x => x.stat === 2), `the pack tracker counts them (${Object.values(G).map(x => x.stat)})`);
		ok(gods.shaking && /GOD\s*PACK/.test(gods.banner) && gods.landed && gods.during.sky && /hit \d+ of 10/.test(gods.during.count) && /God pack/.test(gods.tag) && gods.glow,
			`opening one: the pack shakes, the GOD PACK entrance lands, a rainbow sky and a hit counter during it, a glowing results grid (${JSON.stringify({ ...gods, out: undefined })})`);
		// phones: one tap collects one card (the tap's follow-up click used to land on the next card and take it too)
		{
			const tctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 400, height: 800 } });
			const tp = await tctx.newPage();
			await tp.addInitScript(() => { window.ATWF_NO_AUTH = true; window.ATWF_NO_AUTO_REWARDS = true; window.ATWF_NO_WEEK = true; localStorage.setItem('dr-vol-fx', '0'); localStorage.setItem('dr-vol-music', '0'); });
			await tp.route(/gstatic\.com\/firebasejs/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
			await tp.route(/pages\.dev|pokemonshowdown|pokestats|githubusercontent|pokemontcg\.io|scrydex/, r => r.fulfill({ status: 404, body: '' }));
			await tp.goto(BASE); await tp.waitForFunction(() => typeof TCG !== 'undefined');
			await tp.evaluate(async () => {
				const sleep = ms => new Promise(r => setTimeout(r, ms));
				await TCG.load(); TCG.st.starter = TCG.st.starter2 = true; TCG.st.bp = 500; await TCG.open('packs');
				const sv = await TCG.loadSet('sv1'), cs = sv.filter(c => c.t === 'C').slice(0, 5);
				TCG.makePack = () => cs.map(c => ({ ...c }));
				TCG.openPacks('sv1', 1, false);
				for (let i = 0; i < 40 && !document.querySelector('.tcgmain'); i++) await sleep(50);
				document.querySelector('.tcgmain').click();
				for (let i = 0; i < 60 && !document.querySelector('.tcgreveal .tcgflip:not(.ghost)'); i++) await sleep(50);
				await sleep(400);
			});
			const at = () => tp.evaluate(() => (document.querySelector('.tcgreveal').textContent.match(/(\d+) \/ 5/) || [])[1]);
			const before = await at();
			const fb2 = await tp.locator('.tcgreveal .tcgflip:not(.ghost)').boundingBox();
			await tp.touchscreen.tap(fb2.x + fb2.width / 2, fb2.y + fb2.height / 2); await tp.waitForTimeout(600);
			const one = await at();
			await tp.touchscreen.tap(fb2.x + fb2.width / 2, fb2.y + fb2.height / 2); await tp.waitForTimeout(600);
			const two = await at();
			ok(before === '1' && one === '2' && two === '3', `on a phone, each tap collects one card (${before} → ${one} → ${two})`);
			await tctx.close();
		}
		// slow sharp images: the top card still shows itself at once (its small image), never the card behind it
		const slow = await browser.newPage({ viewport: { width: 420, height: 760 } });
		await slow.addInitScript(() => { window.ATWF_NO_AUTH = true; window.ATWF_NO_AUTO_REWARDS = true; window.ATWF_NO_WEEK = true; localStorage.setItem('dr-vol-fx', '0'); localStorage.setItem('dr-vol-music', '0'); });
		await slow.route(/gstatic\.com\/firebasejs/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
		await slow.route(/pages\.dev|pokemonshowdown|pokestats|githubusercontent/, r => r.fulfill({ status: 404, body: '' }));
		const tiny = fs.readFileSync(path.join(PUB, 'tcg/img/mee-1.jpg'));
		await slow.route(/pokemontcg\.io|scrydex/, async r => { if (/_hires|\/large/.test(r.request().url())) await new Promise(z => setTimeout(z, 2500)); r.fulfill({ status: 200, contentType: 'image/jpeg', body: tiny }); });
		await slow.goto(BASE); await slow.waitForFunction(() => typeof TCG !== 'undefined');
		const seen = await slow.evaluate(async () => {
			const sleep = ms => new Promise(r => setTimeout(r, ms));
			await TCG.load(); TCG.st.starter = TCG.st.starter2 = true; TCG.st.bp = 500; (TCG.st.freeBank = 0, TCG.st.freeDay = new Date().toLocaleDateString('en-CA')); await TCG.open('packs');
			const sv = await TCG.loadSet('sv1'), cs = sv.filter(c => c.t === 'C').slice(0, 4);
			TCG.makePack = () => cs.map(c => ({ ...c }));
			TCG.openPacks('sv1', 1, false);
			for (let i = 0; i < 40 && !document.querySelector('.tcgmain'); i++) await sleep(50);
			document.querySelector('.tcgmain').click();
			for (let i = 0; i < 60 && !document.querySelector('.tcgreveal'); i++) await sleep(50);
			await sleep(300);
			document.querySelector('.tcgreveal .tcgflip').click(); await sleep(30);
			const face = document.querySelector('.tcgreveal .tcgfront'), cs2 = getComputedStyle(face);
			return { own: cs2.backgroundImage.includes(cs[1].img), opaque: cs2.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs2.backgroundColor !== 'transparent', name: document.querySelector('.tcgcap b').textContent === cs[1].n,
				preloaded: performance.getEntriesByType('resource').some(e => e.name.includes(TCG.big(cs[2].img).split('/').slice(-2).join('/'))) || !!document.querySelector('img') };
		});
		await slow.close();
		ok(seen.own && seen.opaque && seen.name, `the next card shows itself straight away, even while its sharp image is still loading (${JSON.stringify(seen)})`);
		ok(afterWobble === '2', `a click with a little mouse wobble collects the card (now on card ${afterWobble})`);
		ok(held && afterHold === '2', `press and hold peeks (the stack lifts); letting go never throws the card, even after a big drag (still on card ${afterHold})`);

		// a real hit: an ex card spins round on its own, with a flash and the rare background
		const hit2 = await ash.evaluate(async () => {
			const sleep = ms => new Promise(r => setTimeout(r, ms));
			document.querySelectorAll('.tcgopen').forEach(o => o.remove()); TCG.opening = false;
			const sv = await TCG.loadSet('sv1'), ex = sv.find(c => c.t === '1'), c0 = sv.find(c => c.t === 'C');
			TCG.makePack = () => [{ ...c0 }, { ...ex }];
			TCG.openPacks('sv1', 1, false);
			for (let i = 0; i < 40 && !document.querySelector('.tcgmain'); i++) await sleep(50);
			const aura = document.querySelector('.tcgpackhold').className;
			document.querySelector('.tcgmain').click();
			await sleep(330); const fountain = TCG.fxNow.count(), beamsOn = getComputedStyle(document.querySelector('.tcgbeams')).display !== 'none' || (TCG.fxNow.beamTarget && TCG.fxNow.beamTarget() > 0);
			for (let i = 0; i < 60 && !document.querySelector('.tcgreveal'); i++) await sleep(50);
			const firstMarks = () => document.querySelectorAll('.tcgmarks i').length;
			const plain = { up: document.querySelector('.tcgreveal .tcgflip').classList.contains('up'), marks: firstMarks() };
			document.querySelector('.tcgreveal .tcgflip').click(); await sleep(250);
			const f = document.querySelector('.tcgreveal .tcgflip');
			for (let i = 0; i < 30 && !f.classList.contains('spin') && !f.classList.contains('spinup'); i++) await sleep(20);
			const during = { spin: f.classList.contains('spin') || f.classList.contains('spinup'), bg: document.querySelector('.tcgrare').classList.contains('on'), stars: firstMarks() };
			f.click(); await sleep(50);
			const blocked = document.querySelector('.tcgreveal .tcgflip') === f; // a tap mid-spin doesn't skip it
			await sleep(700);
			const after = { up: f.classList.contains('up'), rim: f.classList.contains('rim'), flash: !!document.querySelector('.tcgflash'), sparks: TCG.fxNow.count(), canvas: !!document.querySelector('.tcgfxc') };
			f.click(); await sleep(150);
			const sum = !!document.querySelector('.tcgsum');
			const musicWas = TCG.music.state();
			// 🔊 opens the volume panel: a slider and a mute button for music and for effects
			document.querySelector('.tcgfx').click();
			const pop = document.querySelector('.volpop'), fxRow = pop && pop.querySelector('[data-vrow="fx"]');
			const panel = !!pop && pop.querySelectorAll('input[type=range]').length === 2;
			fxRow.querySelector('.volmute').click();
			const muted = localStorage.getItem('dr-vol-fx') === '0' && document.querySelector('.tcgfx').textContent === '🔇' && !TCG.sfx.on();
			fxRow.querySelector('.volmute').click();
			const back = localStorage.getItem('dr-vol-fx') === '60';
			const slider = fxRow.querySelector('input'); slider.value = 25; slider.dispatchEvent(new Event('input'));
			const slid = VOL.get('fx') === 25 && document.querySelector('.tcgfx').textContent === '🔉' && fxRow.querySelector('.volnum').textContent === '25';
			slider.value = 60; slider.dispatchEvent(new Event('input'));
			await new Promise(r => setTimeout(r, 30)); // a real tap comes later than the click that opened it
			document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
			const closed = !document.querySelector('.volpop');
			TCG.makePack = window.__mk; document.querySelector('#tDone').click();
			return { aura: /gold/.test(aura), fountain, beamsOn, plain, during, blocked, after, sum, muted, soundBack: back, panel, slid, closed, audio: TCG.sfx.state(), musicWas, musicAfter: TCG.music.state() };
		});
		// sound really comes out: listen to the output while each sound plays
		const loud = await ash.evaluate(async () => {
			localStorage.setItem('dr-vol-fx', '60'); TCG.sfx.unlock();
			const { ctx, master } = TCG.sfx._tap(), an = ctx.createAnalyser(); an.fftSize = 2048; master.connect(an);
			const buf = new Float32Array(an.fftSize), peak = async ms => { let m = 0; const end = performance.now() + ms; while (performance.now() < end) { an.getFloatTimeDomainData(buf); for (const v of buf) m = Math.max(m, Math.abs(v)); await new Promise(r => setTimeout(r, 15)); } return +m.toFixed(3); };
			const out = { state: ctx.state, quiet: await peak(150) };
			for (const [k, fn] of [['rip', () => TCG.sfx.rip()], ['rise', () => TCG.sfx.rise()], ['swish', () => TCG.sfx.swish()], ['tink', () => TCG.sfx.tink(0)], ['hit', () => TCG.sfx.hit(6)]]) { fn(); out[k] = await peak(k === 'hit' ? 1200 : 350); await new Promise(r => setTimeout(r, 200)); }
			await new Promise(r => setTimeout(r, 2500));
			localStorage.setItem('dr-vol-fx', '0'); out.mutedRip = (TCG.sfx.rip(), await peak(300)); localStorage.setItem('dr-vol-fx', '60');
			master.disconnect(an);
			return out;
		});
		ok(loud.state === 'running' && ['rip', 'rise', 'swish', 'tink', 'hit'].every(k => loud[k] > 0.02) && loud.mutedRip < 0.005, `every pack sound actually plays (peak levels ${JSON.stringify(loud)}); muted = silent`);
		const mloud = await ash.evaluate(async () => {
			localStorage.setItem('dr-vol-music', '40'); TCG.sfx.unlock();
			const M = TCG.music; M.start('full');
			const { ctx, out } = M._tap(), an = ctx.createAnalyser(); an.fftSize = 2048; out.connect(an);
			const buf = new Float32Array(an.fftSize), peak = async ms => { let m = 0; const end = performance.now() + ms; while (performance.now() < end) { an.getFloatTimeDomainData(buf); for (const v of buf) m = Math.max(m, Math.abs(v)); await new Promise(r => setTimeout(r, 15)); } return +m.toFixed(3); };
			const r = { groove: await peak(1500) };
			r.leads = [4, 5, 6, 7].map(k => k).join();
			const lead = M.fanfare(7); r.lead7 = lead; r.fanfare = await peak(2800);
			M.stop(0.1); await new Promise(z => setTimeout(z, 4500)); r.after = await peak(300);
			localStorage.setItem('dr-vol-music', '0'); M.start('full'); r.offState = M.state(); M.stop(0); localStorage.setItem('dr-vol-music', '40');
			out.disconnect(an);
			return r;
		});
		ok(mloud.groove > 0.02 && mloud.fanfare > mloud.groove * 0.8 && mloud.lead7 > 2 && mloud.after < 0.02, `the music and the 👑 fanfare actually play, and stop (${JSON.stringify(mloud)})`);
		ok(!glowing && cutOk && plainSparks.n === 0 && plainSparks.beams === 'none', `swipe across the top cuts the pack; no glow, sparkles or rays when there's no hit inside (glow ${glowing}, cut ${cutOk}, ${JSON.stringify(plainSparks)})`);
		ok(swiped, 'swipe a card sideways for the next one');
		ok(hit.n && !hit.face, 'cards come face up');
		ok(hit2.fountain > 30 && hit2.beamsOn, `a pack with a hit bursts gold glints and light rays when cut (${hit2.fountain} glints)`);
		ok(hit2.aura && hit2.plain.up && hit2.plain.marks === 1, `a pack with a hit glows gold; a common comes face up with one ◆ (${JSON.stringify(hit2.plain)})`);
		ok(hit2.during.spin && hit2.during.bg && hit2.blocked, `the hit spins round on its own with the rare background; a tap can't skip it mid-spin (${JSON.stringify(hit2.during)})`);
		ok(hit2.after.up, 'the ex lands face up after arriving face down');
		ok(hit2.after.rim && hit2.after.flash && hit2.after.sparks > 40 && hit2.after.canvas, `then a flash, a glowing rim and a burst of glints (${JSON.stringify(hit2.after)})`);
		ok(hit2.musicWas === 'full' && hit2.musicAfter === 'off', `music plays during the opening and stops when you're done (${hit2.musicWas} → ${hit2.musicAfter})`);
		ok(hit2.panel && hit2.slid && hit2.closed, `🔊 opens a panel with music and effects sliders; sliding changes the level and the icon; tapping outside closes it (${JSON.stringify({ panel: hit2.panel, slid: hit2.slid, closed: hit2.closed })})`);
		const vr = await ash.evaluate(() => {
			const r = {};
			localStorage.removeItem('dr-vol-v2'); VOL.set('fx', 0); VOL.set('music', 12);
			r.first = VOL.resetOnce(); r.levels = [VOL.get('music'), VOL.get('fx')];
			VOL.set('fx', 30); r.second = VOL.resetOnce(); r.kept = VOL.get('fx');
			r.icons = [0, 10, 49, 50, 100].map(v => { VOL.set('fx', v); return VOL.icon('fx'); }).join('');
			r.synced = SYNC_PREFS.includes('dr-vol-v2');
			VOL.set('fx', VOL.DEFAULT.fx);
			return r;
		});
		ok(vr.first && vr.levels.join() === '40,60' && vr.second === false && vr.kept === 30 && vr.synced, `sound is switched on once per account (music 40, effects 60), then left as players set it (${JSON.stringify(vr)})`);
		ok(vr.icons === '🔇🔉🔉🔊🔊', 'the effects icon only shows muted at 0');
		ok(hit2.sum && hit2.muted && hit2.soundBack && hit2.audio !== 'none', `then the results; the sound button mutes and unmutes; audio started (${hit2.audio})`);

		// every card in every set opens up close (sub-sets like the 30th Celebration's Classic Collection included),
		// and counts toward its set; result cards open up close too, and the close-up tilts with the mouse
		const zoomAll = await ash.evaluate(async () => {
			const sets = await TCG.loadSets(), wrong = [];
			for (const s of sets) for (const c of await TCG.loadSet(s.id)) if (TCG.setIdOf(c.i) !== s.id) wrong.push(c.i);
			const pika = (await TCG.loadSet('me55')).find(c => c.i.startsWith('me55c-'));
			TCG.apply({ cards: { [pika.i]: 1 } });
			const prog = TCG.progress(sets.find(s => s.id === 'me55'));
			TCG.view.tab = 'binder'; TCG.view.set = 'me55'; await TCG.draw();
			document.querySelector(`[data-card="${pika.i}"]`).click(); await new Promise(r => setTimeout(r, 300));
			const z = document.querySelector('.tcgzoom'), opened = !!z && z.textContent.includes(pika.n);
			const tilt = z && z.querySelector('.tcgtilt'), r = tilt.getBoundingClientRect();
			tilt.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: r.left + r.width * 0.9, clientY: r.top + r.height * 0.2 }));
			const tilted = { ry: tilt.style.getPropertyValue('--ry'), rx: tilt.style.getPropertyValue('--rx'), on: tilt.classList.contains('on') };
			z.querySelector('#zClose').click();
			return { wrong: wrong.length, sample: wrong.slice(0, 3), opened, prog, tilted };
		});
		ok(zoomAll.wrong === 0, `every card of every set belongs to its set, sub-sets included (${zoomAll.wrong} wrong ${zoomAll.sample.join(',')})`);
		ok(zoomAll.opened && zoomAll.prog >= 1, 'a 30th Celebration Classic Collection card opens up close and counts toward the set');
		ok(parseFloat(zoomAll.tilted.ry) > 5 && parseFloat(zoomAll.tilted.rx) > 3 && zoomAll.tilted.on, `the close-up tilts toward the mouse and the shine follows (${JSON.stringify(zoomAll.tilted)})`);
		const resZoom = await ash.evaluate(async () => {
			const sleep = ms => new Promise(r => setTimeout(r, ms));
			TCG.st.bp = 500; TCG.opening = false; TCG.openPacks('sv1', 1, false);
			for (let i = 0; i < 40 && !document.querySelector('.tcgskip, .tcgmain'); i++) await sleep(50);
			document.querySelector('.tcgmain').click();
			for (let i = 0; i < 60 && !document.querySelector('.tcgskip'); i++) await sleep(50);
			document.querySelector('.tcgskip').click(); await sleep(200);
			const first = document.querySelector('.tcgsum [data-zoom]'); first.click(); await sleep(300);
			const z = document.querySelector('.tcgopen .tcgzoom'), shown = !!z && getComputedStyle(z).zIndex === '20';
			z.querySelector('#zClose').click(); await sleep(100);
			const back = !!document.querySelector('.tcgsum') && !document.querySelector('.tcgzoom');
			document.querySelector('#tDone').click();
			return { shown, back };
		});
		ok(resZoom.shown && resZoom.back, `on the results, a card opens up close over them, and closing goes back to the results (${JSON.stringify(resZoom)})`);

		// free packs bank up: one a day, up to 5; several packs use the saved free ones first
		const bank = await ash.evaluate(async () => {
			const day = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.toLocaleDateString('en-CA'); };
			const r = {};
			TCG.st.freeBank = 1; TCG.st.freeDay = day(2); r.after2 = TCG.freeCount();          // 1 saved + 2 days = 3
			TCG.st.freeBank = 2; TCG.st.freeDay = day(30); r.capped = TCG.freeCount();         // never more than 5
			r.sameDay = TCG.freeCount();                                                        // no double top-up today
			TCG.st.freeBank = 3; TCG.st.bp = 500; TCG.view.tab = 'packs'; await TCG.draw();
			r.button = (document.querySelector('[data-buy][data-free="1"]') || {}).textContent;
			TCG.opening = false;
			TCG.chooseCount('sv1'); await new Promise(z => setTimeout(z, 100));
			document.querySelector('[data-cn="5"]').click(); r.cost = document.querySelector('.tcgcost').textContent; document.querySelector('#cCancel').click();
			const got = await TCG.buyMany('sv1', 5, true); r.bp = TCG.st.bp; r.left = TCG.st.freeBank; r.freeUsed = got.freeN;
			r.none = await TCG.buyMany('sv1', 1, true);
			delete TCG.st.freeDay; TCG.st.packDay = day(0); r.legacyUsed = (TCG.freeTopUp(), TCG.st.freeBank);   // an old account that opened today's: 0
			delete TCG.st.freeDay; TCG.st.packDay = day(1); r.legacyNew = (TCG.freeTopUp(), TCG.st.freeBank);    // hasn't yet: 1 (no back-pay)
			return r;
		});
		ok(bank.after2 === 7 && bank.capped === 92 && bank.sameDay === 92, `free packs save up, three a day, no limit (${JSON.stringify(bank)})`);
		ok(/Open free \(3\)/.test(bank.button) && /3 free \+ 200 BP/.test(bank.cost) && bank.bp === 300 && bank.left === 0 && bank.freeUsed === 3 && bank.none === null, 'the button shows how many; 5 packs with 3 saved: 3 free + 200 BP');
		ok(bank.legacyUsed === 2 && bank.legacyNew === 3, 'existing players start with today\'s free packs');

		// win streaks: bonus grows each win in a row up to 5, per kind (friends / each Claudio level), a loss resets
		const sk = await ash.evaluate(async () => {
			const r = {}; let k = 0;
			TCG.st.streak = {}; TCG.st.bonusDay = tcgToday(); TCG.st.cpuDay = ''; TCG.st.cpuBP = 0;
			const win = (cpu, level) => TCG.reward({ id: 'sk' + k++, won: true, cpu, level });
			r.friends = []; for (let i = 0; i < 6; i++) r.friends.push(await win(false));             // 100,100,125,125,150,150
			r.reset = await TCG.reward({ id: 'sk' + k++, won: false }); r.after = await win(false);  // 50, then back to 100
			r.easy = []; for (let i = 0; i < 3; i++) r.easy.push(await win(true, 'easy'));           // 30,30,35
			r.hard = await win(true, 'hard');                                                          // its own streak: 100
			r.easyStill = TCG.st.streak.easy;
			r.streakLed = TCG.st.earnStreak > 0;
			TCG.st.cpuBP = 480; r.capped = await win(true, 'easy');                                   // 50 + 5 bonus: no daily limit
			r.line = TCG.streakHTML();
			TCG.st.cpuBP = 0; TCG.st.cpuDay = ''; TCG.st.bonusDay = '';
			return r;
		});
		ok(sk.friends.join() === '400,400,450,450,500,500' && sk.reset === 200 && sk.after === 400, `friend wins in a row: normal for 2, +50 on the 3rd and 4th, +100 from the 5th; a loss resets (${JSON.stringify(sk)})`);
		ok(sk.easy.join() === '100,100,110' && sk.hard === 300 && sk.easyStill === 3 && sk.streakLed, 'each Claudio level has its own streak and bonus');
		ok(sk.capped === 110, 'no daily limit on Claudio\'s Battle Points');
		ok(/Claudio easy: 4 in a row/.test(sk.line) && /Friends: 1 in a row/.test(sk.line) && /next win \+30/.test(sk.line) && /2 more for a bonus/.test(sk.line), 'the packs page shows your streaks and what the next win adds');

		// earn / spend tracking and the admin's Cards page
		const led = await ash.evaluate(async () => {
			const before = { ...TCG.st };
			await TCG.reward({ id: 'led-1', won: true, cpu: false });
			await TCG.reward({ id: 'led-2', won: false, cpu: true, level: 'hard' });
			const paid = true;
			await TCG.openPack('base1', false);
			const d = k => (TCG.st[k] || 0) - (before[k] || 0);
			return { battle: d('earnBattle'), cpu: d('earnCpu'), bonus: d('earnBonus'), spent: d('spentPacks'), free: d('freePacks'), paid, since: !!TCG.st.ledSince || TCG.uid() === null };
		});
		ok(led.battle === 400 && led.cpu === 120 && (led.paid ? led.spent === 100 : led.free === 1), `BP earned and spent are counted by kind (${JSON.stringify(led)})`);
		const adm = await ash.evaluate(async () => {
			const base1 = await TCG.loadSet('base1'), byId = Object.fromEntries(base1.map(c => [c.i, c]));
			const data = { byId, trades: [{ status: 'done' }, { status: 'open' }], players: [
				{ uid: 'a', name: 'Ash', st: { bp: 900, opened: 10, freePacks: 2, cards: { 'base1-4': 2, 'base1-60': 5 }, earnBattle: 400, earnCpu: 200, earnBonus: 100, earnGift: 500, earnSell: 50, spentPacks: 400, ledSince: '2026-12-12' } },
				{ uid: 'b', name: 'Brock', st: { bp: 100, opened: 2, cards: { 'base1-2': 1 } } },
				{ uid: 'c', name: 'Misty', st: null }, { uid: 'd', name: 'Gary', denied: true }] };
			const s = TCG.adminStats(data), html = TCG.adminHTML(data, n => n);
			return { bp: s.g.bp, opened: s.g.opened, earned: s.g.earned, spent: s.g.spent, trades: s.g.trades.done, first: s.rows[0].name, best: s.rows[0].best && s.rows[0].best.n,
				html: /Charizard/.test(html) && /1 member hasn't opened/.test(html) && /Couldn't read 1 collection/.test(html) && /Where BP came from/.test(html) };
		});
		ok(adm.bp === 1000 && adm.opened === 12 && adm.earned === 1250 && adm.spent === 400 && adm.trades === 1 && adm.first === 'Ash' && adm.best === 'Charizard' && adm.html,
			`admin Cards page: totals, earned by kind, players by value, best pull (${JSON.stringify(adm)})`);
		// each set's chase card (THE hit, picked by market price at build time): the top 👑 moment, its odds and price unchanged
		const chase = await ash.evaluate(async () => {
			await TCG.loadSets();
			const me6 = await TCG.loadSet('me6'), cel = await TCG.loadSet('cel25'), base = await TCG.loadSet('base1');
			const names = (set, list) => list.filter(c => c.ch).map(c => `${c.n} ${c.r}`).sort();
			const zard = base.find(c => c.i === 'base1-4'), gold = cel.find(c => c.i === 'cel25-25');
			return { me6: names(me6, me6), cel: names(cel, cel), every: TCG.sets.filter(s => s.slots && s.slots.length && s.cards >= 20).every(s => (s.chase || []).length >= 1),
				zard: TCG.pullRank(zard) === 7 && TCG.marks(zard).join() === '👑' && zard.t === 'H', gold: gold.ch === 1 && gold.t === '3' && gold.s === 'SR',
				cc: cel.find(c => c.i === 'cel25c-24_A').t === '1' };
		});
		ok(chase.me6.includes('Mega Rayquaza ex Mega Hyper Rare') && chase.me6.includes('Mega Rayquaza ex Special Illustration Rare') && chase.every && chase.zard,
			`every set has its chase card with the 👑 moment (Delta Reign: ${chase.me6.join(', ')}; Base Charizard stays a holo in price and odds)`);
		ok(chase.gold && chase.cel.includes('Mew Secret Rare') && chase.cc, `Celebrations: the gold Mew is a secret rare and a chase, Classic Collection cards are hits (${chase.cel.join(', ')})`);
		// the card view: name on top, the card and its prices side by side (TCGplayer market price, graded ladder), links and buttons below
		const zv = await ash.evaluate(async () => {
			const real = TCG.graded;
			TCG.graded = async (pid, ask) => (ask ? { at: Date.now(), url: '', raw: [270, 283], g: [{ by: 'PSA', gr: '10', v: 1136, n: 46, ch: 0.12 }, { by: 'PSA', gr: '9', v: 380, n: 7 }, { by: 'CGC', gr: '10', v: 705, n: 4 }] } : null);
			TCG.marketSets.me6 = Promise.resolve({ at: '2026-12-16', cat: 3, p: { 'me6-138': [252.4, 999] } });
			document.querySelectorAll('.tcgzoom').forEach(z => z.remove());
			await TCG.zoom('me6-138');
			await new Promise(r => setTimeout(r, 50));
			const z = document.querySelector('.tcgzoom'), out = { head: z.querySelector('.tcgzhead h3').textContent, market: z.querySelector('.tcgpmarket b') && z.querySelector('.tcgpmarket b').textContent,
				links: [...z.querySelectorAll('.tcgplinks a')].map(a => a.textContent.trim()), tcgp: (z.querySelector('.tcgplinks a') || {}).href };
			z.querySelector('#zGraded').click();
			await new Promise(r => setTimeout(r, 50));
			out.rungs = [...z.querySelectorAll('.tcgrung')].map(r => r.textContent.replace(/\s+/g, ' ').trim());
			out.mult = (z.querySelector('.tcgpx') || {}).textContent; out.credit = !!z.querySelector('.tcgpcredit a');
			z.remove();
			// a card with no TCGplayer sales (a Gold Star): its eBay sales are looked up straight away, no button needed
			let asked = 0;
			TCG.graded = async (pid, ask) => (ask ? (asked++, { at: Date.now(), url: '', raw: [5200, 9], g: [{ by: 'PSA', gr: '10', v: 26000, n: 3 }] }) : null);
			TCG.marketSets.me6 = Promise.resolve({ at: '2026-12-16', cat: 3, p: { 'me6-138': [null, 998] } });
			await TCG.zoom('me6-138');
			await new Promise(r => setTimeout(r, 80));
			const z2 = document.querySelector('.tcgzoom');
			out.noTcgp = { asked, head: z2.querySelector('.tcgpmarket').textContent.replace(/\s+/g, ' ').trim(), link: (z2.querySelector('.tcgplinks a') || {}).href, rungs: z2.querySelectorAll('.tcgrung').length };
			z2.remove(); TCG.graded = real; delete TCG.marketSets.me6;
			return out;
		});
		ok(zv.head === 'Mega Rayquaza ex' && zv.market === '$252' && zv.links.join() === 'TCGplayer ↗,PriceCharting ↗,eBay sold: PSA 10 ↗' && /tcgplayer\.com\/product\/999/.test(zv.tcgp),
			`card view: name on top, TCGplayer market price, links to TCGplayer / PriceCharting / eBay (${JSON.stringify({ m: zv.market, l: zv.links })})`);
		ok(zv.rungs.length === 4 && /PSA 10 \$1,136/.test(zv.rungs[3]) && /PSA 8 too few sales/.test(zv.rungs[1]) && zv.mult === '×4.5 as PSA 10' && zv.credit,
			`graded prices: a ladder from raw to PSA 10, ×4.5 as PSA 10, credited to PokeInvest (${JSON.stringify(zv.rungs)})`);
		ok(zv.noTcgp.asked === 1 && /Recent sales \$5,200/.test(zv.noTcgp.head) && /9 sales/.test(zv.noTcgp.head) && /×5\.0 as PSA 10/.test(zv.noTcgp.head) && /product\/998/.test(zv.noTcgp.link) && zv.noTcgp.rungs === 4,
			`no TCGplayer sales (Gold Stars): the eBay price shows by itself, with the TCGplayer link and the graded ladder (${JSON.stringify(zv.noTcgp)})`);
		ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
	} catch (e) { ok(false, 'crashed: ' + e.message); }
	await browser.close(); server.close();
	console.log(failures ? `\n${failures} failed` : '\nall passed');
	process.exit(failures ? 1 : 0);
})();
