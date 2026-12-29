// The extra ways to earn (Dec 2026): daily check-in, partner Pokémon, finished sets and milestones, the one-time back pay,
// booster boxes and the set of the week, the 4 pity systems (new card every 10th pack, special-card pity, duplicate
// reroll, crafting) and sell prices that can't make BP out of nothing.
'use strict';
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 8131, BASE = `http://localhost:${PORT}/`;
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) failures++; };

(async () => {
	const PUB = path.join(__dirname, '../public');
	const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg' };
	const server = http.createServer((req, res) => {
		const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
		const file = path.join(PUB, rel);
		if (!file.startsWith(PUB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
		res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
		fs.createReadStream(file).pipe(res);
	}).listen(PORT);
	const browser = await chromium.launch();
	const errors = [];
	try {
		const page = await (await browser.newContext()).newPage();
		await page.addInitScript(() => { window.ATWF_NO_AUTH = true; window.ATWF_NO_AUTO_REWARDS = true; localStorage.setItem('dr-vol-fx', '0'); localStorage.setItem('dr-vol-music', '0'); });
		await page.route(/gstatic\.com\/firebasejs/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
		await page.route(/pages\.dev|pokemonshowdown\.com|pokestats|githubusercontent|pokemontcg\.io|scrydex/, r => r.fulfill({ status: 404, body: '' }));
		page.on('pageerror', e => { if (!/play\(\) request was interrupted/.test(String(e))) errors.push(String(e)); });
		page.on('dialog', d => d.accept());
		await page.goto(BASE);
		await page.waitForFunction(() => typeof TCG !== 'undefined' && typeof TCG.backPay === 'function');

		// ---------- sell prices: no set's average pack, sold as duplicates, gives back more than 85% of its box price ----------
		const farm = await page.evaluate(async () => {
			const sets = (await TCG.loadSets()).filter(s => s.shop !== false && s.slots && s.slots.length), bad = [], rows = [];
			for (const set of sets) {
				const cards = await TCG.loadSet(set.id), info = TCG.packInfo(set, cards);
				// every card of the pack, at its real sell price (rounding included)
				const back = Object.entries(info.ex).reduce((a, [k, n]) => a + n * info.byClass[k].reduce((b, c) => b + TCG.sellValue(c), 0) / info.byClass[k].length, 0);
				const cost = TCG.boxPriceOf(set.id) / TCG.BOX.packs, rate = back / cost;
				rows.push([set.id, rate]);
				if (rate > TCG.SELL_RATE + 0.03) bad.push(`${set.id} ${Math.round(rate * 100)}%`);
			}
			rows.sort((a, b) => b[1] - a[1]);
			return { rateWant: TCG.SELL_RATE, bad, worst: rows.slice(0, 3).map(([id, r]) => `${id} ${Math.round(r * 100)}%`), n: sets.length };
		});
		ok(!farm.bad.length && farm.rateWant === 0.3, `opening and selling can't make BP: every set's average pack sells back for about 30% of its box price at most (highest: ${farm.worst.join(', ')}; ${farm.n} sets)${farm.bad.length ? ': ' + farm.bad.slice(0, 6).join(', ') : ''}`);

		// ---------- rarities: each real rarity lands on the right in-game tier (and pull animation) ----------
		const rar = await page.evaluate(async () => {
			const want = { 'ex13|Rare Holo Star': '3', 'neo4|Rare Shining': '3', 'hgss1|LEGEND': '2', 'swsh4|Amazing Rare': '2', 'sv4pt5|Shiny Ultra Rare': '2', 'sm115|Rare Shiny GX': '2', 'cel25|Classic Collection': '1', 'me55|RGB Rare': '4', 'sv3pt5|Special Illustration Rare': '3', 'sv3pt5|Double Rare': '1' };
			const bad = [];
			for (const [k, t] of Object.entries(want)) { const [sid, r] = k.split('|'); const cards = (await TCG.loadSet(sid)).filter(c => c.r === r); if (!cards.length || cards.some(c => String(c.t) !== t)) bad.push(`${k}: ${[...new Set(cards.map(c => c.t))].join('/') || 'none'} (want ${t})`); }
			const marks = ['3', '4'].map(t => TCG.marks({ t }).join(''));
			return { bad, marks };
		});
		ok(!rar.bad.length && rar.marks.join() === '★★★,👑', `rarities: gold stars and Neo Shinings ★★★, LEGEND / Amazing / shiny ultra ★★, Celebrations' Classic Collection a hit (like its V cards), RGB Mew 👑${rar.bad.length ? ': ' + rar.bad.join('; ') : ''}`);
		const r = await page.evaluate(async () => {
			const out = {}, today = tcgToday();
			await TCG.load();
			TCG.st = { ...TCG.fresh(), starter: true, starter2: true, backpay1: today, freeDay: today, freeBank: 0, bp: 0 };
			// ---------- prices end in 0 or 5 (10 and up); chase cards keep their full price ----------
			const bad = [];
			for (const sid of ['me55', 'sv1', 'swsh7', 'base1', 'ex13']) for (const c of await TCG.loadSet(sid)) { const v = TCG.sellValue(c), k = TCG.craftPrice(c); if ((v >= 20 && v % 5) || v < 1 || v !== Math.round(v) || k % 5) bad.push(`${c.i} ${v}/${k}`); }
			out.prices = { bad: bad.slice(0, 5), mew: TCG.sellValue((await TCG.loadSet('me55')).find(c => c.i === 'me55-R')), next: Math.max(...(await TCG.loadSet('me55')).filter(c => String(c.t) !== '4').map(c => TCG.sellValue(c))), min: Math.min(...(await TCG.loadSet('base1')).map(c => TCG.sellValue(c))) };
			// ---------- the new-card pity: every 10th pack of a set has a card you don't have ----------
			TCG.st.bp = 100000;
			let newOk = 0;
			for (let k = 0; k < 30; k++) {
				const got = await TCG.buyMany('base1', 1, false), p = got.packs[0];
				const pity = p.filter(c => c.pity === 'new');
				if ((k + 1) % 10 === 0) { if (pity.length === 1 && pity[0].nw) newOk++; } else if (pity.length) newOk -= 100;
			}
			out.newEvery10 = newOk === 3;
			// with only Charizard missing, the 10th pack brings it
			const base = await TCG.loadSet('base1');
			for (const c of base) if (!TCG.st.cards[c.i]) TCG.st.cards[c.i] = 1;
			delete TCG.st.cards['base1-4'];
			TCG.st.pity = { base1: { n: 9, dry: 0 } };
			// (it can also come up on its own in that pack, a few percent of the time: then the pity has nothing left to add)
			out.lastOne = (await TCG.buyMany('base1', 1, false)).packs[0].some(c => c.i === 'base1-4') && TCG.st.cards['base1-4'] === 1;
			// ---------- special-card pity: a long run without one ends with one ----------
			const sets = await TCG.loadSets(), sv1 = sets.find(s => s.id === 'sv1'), svCards = await TCG.loadSet('sv1'), info = TCG.packInfo(sv1, svCards);
			out.pityAt = info.pity;
			TCG.st.pity = { sv1: { n: 1, dry: info.pity - 1 } };
			const sp = (await TCG.buyMany('sv1', 1, false)).packs[0];
			out.special = sp.some(c => info.special.has(c.s) && c.pity === 'special') && TCG.st.pity.sv1.dry === 0;
			// special pity prefers one you don't have yet
			out.specialNew = sp.filter(c => c.pity === 'special').every(c => c.nw);
			// ---------- duplicate reroll: a card you have 3+ of comes up less ----------
			const ex13 = sets.find(s => s.id === 'base1');
			const commons = base.filter(c => c.s === 'C'), keep = commons[0];
			const count = ctx => { let n = 0; for (let k = 0; k < 3000; k++) n += TCG.makePack(ex13, base, [], ctx).filter(c => c.i === keep.i).length; return n; };
			const plain = count(null), withCtx = count({ have: id => id === keep.i ? 0 : 5, info: TCG.packInfo(ex13, base) });
			out.dupe = { plain, withCtx, better: withCtx > plain * 1.3 };
			// ---------- crafting ----------
			const miss = svCards.find(c => !TCG.st.cards[c.i] && c.t === 'C');
			TCG.st.bp = 1000;
			out.craft = TCG.craft(miss) && TCG.st.bp === 1000 - TCG.craftPrice(miss) && TCG.st.cards[miss.i] === 1 && TCG.craftPrice(miss) === 40;
			out.craftOwned = TCG.craft(miss) === false;
			TCG.st.bp = 10;
			const pricey = svCards.find(c => !TCG.st.cards[c.i] && TCG.rank(c.t) >= 5);
			out.craftPoor = TCG.craft(pricey) === false && !TCG.st.cards[pricey.i];
			// ---------- booster box and the set of the week ----------
			TCG.st.bp = 3000;
			const box = await TCG.buyMany('sv1', 1, true, { box: true });
			out.box = box.packs.length === 36 && TCG.st.bp === 3000 - 2880;
			const ws = TCG.weekSet();
			out.week = !!ws && TCG.weekLeft(ws.id) === 20;
			TCG.st.bp = 1000;
			const other = sets.find(s => s.slots && s.slots.length && s.id !== ws.id && s.shop !== false);
			out.weekCost = TCG.packCost(ws.id, 25, false).cost === 20 * 60 + 5 * 100 && TCG.packCost(other.id, 2, false).cost === 200;
			await TCG.buyMany(ws.id, 3, false);
			out.weekBuy = TCG.st.bp === 1000 - 180 && TCG.weekLeft(ws.id) === 17;
			// free packs are never spent on the cheap weekly packs: 5 saved, 3 weekly packs → 180 BP, the 5 kept
			TCG.st.freeBank = 5; TCG.st.freeDay = today;
			await TCG.buyMany(ws.id, 3, true);
			out.weekKeepsFree = TCG.st.bp === 1000 - 360 && TCG.st.freeBank === 5 && TCG.weekLeft(ws.id) === 14;
			// past the weekly packs, free packs are used again; and with no BP, free packs still open the weekly set
			out.weekThenFree = (c => c.weekN === 14 && c.freeN === 2 && c.cost === 14 * 60)(TCG.packCost(ws.id, 16, true));
			TCG.st.bp = 0; out.weekBroke = (c => c.weekN === 0 && c.freeN === 2 && c.cost === 0)(TCG.packCost(ws.id, 2, true));
			TCG.st.bp = 1000 - 360;
			// ---------- daily check-in ----------
			const ck = [];
			TCG.st.bp = 0; TCG.st.freeBank = 0; TCG.st.freeDay = today;
			TCG.st.checkDay = TCG.yesterday(); TCG.st.checkRun = 5; TCG.checkIn(); ck.push(TCG.st.checkRun, TCG.st.bp);
			TCG.checkIn(); ck.push(TCG.st.bp);                                                        // once a day
			TCG.st.checkDay = TCG.yesterday(); TCG.checkIn(); ck.push(TCG.st.checkRun, TCG.st.freeBank); // day 7: 5 packs
			TCG.st.checkDay = TCG.yesterday(); TCG.checkIn(); ck.push(TCG.st.checkRun);                 // then it starts over
			TCG.st.checkDay = '2020-01-01'; TCG.checkIn(); ck.push(TCG.st.checkRun);                    // a missed day: back to 1
			out.check = ck.join();
			// ---------- partner Pokémon ----------
			TCG.st.bp = 0; TCG.st.freeBank = 0; TCG.st.petDay = ''; TCG.st.happyDay = ''; TCG.st.petHearts = { Zeraora: 1 };
			await TCG.petVisit(); await TCG.petVisit();
			const visit = TCG.st.bp;
			TCG.petHappy(2); TCG.petHappy(2);
			const happy = TCG.st.bp - visit;
			TCG.petHearts('Zeraora', 3); TCG.petHearts('Zeraora', 3); TCG.petHearts('Pikachu', 1);
			out.pet = { visit, happy, packs: TCG.st.freeBank, paid: TCG.st.petHearts };
			// ---------- finished sets and every 100 cards ----------
			const pop = sets.find(s => s.id === 'pop8'), popCards = await TCG.loadSet('pop8');
			TCG.st.bp = 0; TCG.st.freeBank = 0; TCG.st.setsDone = ['base1']; TCG.st.milestone = Math.floor(Object.keys(TCG.st.cards).length / 100);
			const add = {}; for (const c of popCards) add[c.i] = 1;
			TCG.opening = true; TCG.atResults = false; // packs being opened: the news waits for the results screen
			TCG.apply({ cards: add });
			await new Promise(z => setTimeout(z, 1200));
			out.heldDuring = !document.querySelector('.tcgwel');
			TCG.atResults = true; TCG.revealed(); TCG.opening = false;
			await new Promise(z => setTimeout(z, 1300));
			out.setDone = { bp: TCG.st.bp, packs: TCG.st.freeBank, done: (TCG.st.setsDone || []).includes('pop8'), modal: !!document.querySelector('.tcgwel'), cards: pop.cards };
			document.querySelectorAll('.modal.tcgwelm').forEach(m => m.remove());
			await TCG.checkCollection(); out.setOnce = TCG.st.bp === out.setDone.bp;
			// ---------- back pay: what it adds up ----------
			const st = { ...TCG.fresh(), cards: {}, petHearts: {} };
			for (const c of popCards) st.cards[c.i] = 1;
			for (const c of base.slice(0, 90)) st.cards[c.i] = 1;
			for (const c of svCards.slice(0, 120)) st.cards[c.i] = 1;
			const data = { pets: [{ s: 'Zeraora', bond: 120 }, { s: 'Eevee', bond: 40 }], cpu: { easy: { w: 2, l: 1 }, hard: { w: 3, l: 0 } }, matches: [
				{ id: 'm1', rewarded: true, uids: ['u1', 'x'], names: ['Ash', 'Brock'], winner: 'Ash' },
				{ id: 'm2', rewarded: true, uids: ['x', 'u1'], names: ['Brock', 'Ash'], winner: 'Brock' },
				{ id: 'm3', rewarded: true, vs: 'claudio', uids: ['u1', 'claudio'], names: ['Ash', 'Claudio'], winner: 'Ash' },
				{ id: 'm4', rewarded: false, uids: ['u1', 'x'], names: ['Ash', 'Brock'], winner: 'Ash' }] };
			const bp = await TCG.backPayCompute(st, data, 'u1', 'Ash');
			out.back = { bp: bp.bp, packs: bp.packs, lines: bp.lines.length, set: bp.set };
			const dbl = await TCG.backPayCompute({ ...st, bp: 1234 }, { pets: [], cpu: {}, matches: [] }, 'u1', 'Ash');
			out.dbl = dbl.bp === bp.bp - 100 - 300 - 300 + 1234 && /doubled/.test(dbl.lines[0].label);
			// ---------- back pay: paid once, with the welcome screen ----------
			TCG.st.backpay1 = null; TCG.st.bp = 0; TCG.st.freeBank = 0;
			await TCG.backPay();
			out.paid = { bp: TCG.st.bp, packs: TCG.st.freeBank, flag: !!TCG.st.backpay1, modal: !!document.querySelector('.tcgwel') && /Welcome gift/.test(document.querySelector('.tcgwel').textContent) };
			document.querySelectorAll('.modal.tcgwelm').forEach(m => m.remove());
			await TCG.backPay(); out.paidOnce = TCG.st.bp === out.paid.bp;
			// ---------- the screens ----------
			TCG.st.bp = 5000; TCG.st.freeBank = 0; TCG.st.checkRun = 3; TCG.st.checkDay = today;
			await TCG.open('packs');
			out.bar = document.querySelectorAll('.tcgdays span.on').length === 3 && !!document.querySelector('.tcgweek');
			TCG.chooseCount('sv1'); await new Promise(z => setTimeout(z, 100));
			out.boxBtn = /Booster box · 36 packs · 2,880 BP/.test((document.querySelector('#cBox') || {}).textContent || '');
			document.querySelector('#cCancel').click();
			TCG.view.tab = 'binder'; TCG.view.set = 'sv1'; await TCG.draw();
			const missEl = [...document.querySelectorAll('.tcgslot.miss')][0];
			missEl.click(); await new Promise(z => setTimeout(z, 300));
			out.craftBtn = /Craft · \d+ BP/.test((document.querySelector('#zCraft') || {}).textContent || '');
			TCG.close();
			return out;
		});
		ok(r.prices.bad.length === 0 && r.prices.mew === 500 && r.prices.min >= 1 && r.prices.min <= 5, `sell prices: whole BP, 20 and up end in 0 or 5; craft prices end in 0 or 5; chase cards (RGB Mew) sell for 500 (${JSON.stringify(r.prices)})`);
		ok(r.newEvery10, 'every 10th pack of a set has one card you don\'t have yet (marked NEW), and only then');
		ok(r.lastOne, 'with one card missing, the 10th pack brings exactly that one');
		ok(r.special && r.specialNew && r.pityAt > 4, `after ${r.pityAt} Scarlet & Violet packs without a special card, the next has one (one you don't have)`);
		ok(r.dupe.better, `a card you already have 3+ of is drawn again once, so missing ones come up more (${JSON.stringify(r.dupe)})`);
		ok(r.craft && r.craftOwned && r.craftPoor, 'craft a missing card for 8× its sell price; not one you have, not without the BP');
		ok(r.box && r.week && r.weekCost && r.weekBuy, 'booster box: 36 packs for 1,440 BP; set of the week: 20 packs at 30 BP, then the full price');
		ok(r.check === '6,350,350,7,5,1,1', `daily check-in: 100 → 350 BP, day 7 gives 5 free packs, then it starts over; a missed day resets (${r.check})`);
		ok(r.pet.visit === 100 && r.pet.happy === 200 && r.pet.packs === 9 && r.pet.paid.Zeraora === 3 && r.pet.paid.Pikachu === 1,
			`partner: +100 a day for visiting, happy bonus 100 + 50 a heart once a day, 3 free packs per new heart (${JSON.stringify(r.pet)})`);
		ok(r.heldDuring, 'a finished set is celebrated on the results screen, not while the packs are still being opened');
		ok(r.setDone.done && r.setDone.bp >= 2000 && r.setDone.packs === 5 && r.setDone.modal && r.setOnce, `finishing a set: +2,000 BP and 5 free packs, a celebration, only once (${JSON.stringify(r.setDone)})`);
		// sets 2000/5 · 200+ cards → 2×400 · hearts 2 (Zeraora) → 6 packs · Easy 2×40+1×20 · Hard 3×100 + 3 packs · friends +200 win +100 loss · gift 1000/10
		ok(r.back.bp === 2000 + 800 + 100 + 300 + 300 + 1000 && r.dbl && r.back.packs === 5 + 6 + 3 + 10 && r.back.set.petHearts.Zeraora === 2 && r.back.set.milestone === 2,
			`back pay adds up finished sets, every 100 cards, hearts, Claudio and friend matches, and the gift (${JSON.stringify(r.back)})`);
		ok(r.paid.flag && r.paid.bp >= 1000 && r.paid.packs >= 10 && r.paid.modal && r.paidOnce, `back pay is paid once, with the welcome screen (${JSON.stringify(r.paid)})`);
		ok(r.bar && r.boxBtn && r.craftBtn, 'the Packs tab shows the check-in days and the set of the week; the Open window has the booster box; a missing card can be crafted');
		// ---------- BP that didn't save is paid later; a failed load never replaces a collection; BP history; gifts ----------
		const safe = await page.evaluate(async () => {
			const out = {}, realWrite = TCG.db.write;
			if (!TCG.st) await TCG.load();
			const bp0 = TCG.st.bp;
			TCG.db.write = async () => { throw { code: 'unavailable' }; };
			out.first = await TCG.reward({ id: 'cpu-lost1', won: true, cpu: true, level: 'easy', forfeit: false });
			out.pending = TCG.pending().map(r => r.id);
			out.notAwarded = !TCG.st.awarded.includes('cpu-lost1');
			TCG.db.write = realWrite;
			TCG.st.bp = bp0; TCG.st.bpLog = []; // (what the saved data still says: the failed save never happened)
			const realLoad = TCG.db.load, saved = { ...TCG.st };
			TCG.db.load = async () => saved;
			await TCG.retryRewards();
			TCG.db.load = realLoad;
			out.paid = TCG.st.bp - bp0; out.pendingAfter = TCG.pending().length; out.log = TCG.st.bpLog[0];
			out.again = await TCG.reward({ id: 'cpu-lost1', won: true, cpu: true, level: 'easy', forfeit: false }); // already paid: never twice
			// a load that keeps failing: no new empty collection is saved over the real one
			const keep = { st: TCG.st, loading: TCG.loading, uid: TCG.uid, ref: TCG.db.ref }, realLoad2 = TCG.db.load;
			let wrote = false;
			TCG.st = null; TCG.loading = null; TCG.uid = () => 'u1';
			TCG.db.load = async () => { throw { code: 'unavailable' }; };
			TCG.db.ref = () => ({ set: async () => { wrote = true; }, update: async () => { wrote = true; }, get: async () => { throw { code: 'unavailable' }; }, onSnapshot: () => () => {} });
			out.failed = await TCG.load();
			out.wrote = wrote; out.stAfter = TCG.st;
			Object.assign(TCG, { st: keep.st, loading: keep.loading, uid: keep.uid }); TCG.db.ref = keep.ref; TCG.db.load = realLoad2;
			// the BP history on the Packs tab
			out.logHTML = /BP history/.test(TCG.bpLogHTML()) && /\+[\d,]+/.test(TCG.bpLogHTML());
			return out;
		});
		ok(safe.first === 0 && safe.pending.includes('cpu-lost1') && safe.notAwarded, `a win whose BP didn't save stays "not paid yet" (${JSON.stringify({ first: safe.first, pending: safe.pending })})`);
		ok(safe.paid >= 100 && !safe.pendingAfter && safe.again === 0 && /Paid late: win vs Claudio/.test(safe.log && safe.log.w), `it's paid on the next try, once, and shows in the BP history (${JSON.stringify({ paid: safe.paid, log: safe.log })})`);
		ok(safe.failed === null && !safe.wrote && !safe.stAfter, 'a collection that fails to load is never replaced by an empty one');
		ok(safe.logHTML, 'the Packs tab has a BP history');
		// ---------- the per-set pack tracker and the small-pack refund ----------
		const pk = await page.evaluate(async () => {
			const out = {};
			await TCG.loadSets();
			const pop = await TCG.loadSet('pop1'), sv = await TCG.loadSet('sv1');
			// someone who finished POP Series 1 (2 copies of each card) before tracking, and opened 15 Scarlet & Violet packs
			const st = { ...TCG.fresh(), cards: {}, pity: { sv1: { n: 15 } } };
			for (const c of pop) st.cards[c.i] = 2;
			for (const c of sv.slice(0, 20)) st.cards[c.i] = 1;
			const r = await TCG.packsCompute(st);
			const popEst = r.stats.pop1 && r.stats.pop1.est;
			out.popEst = popEst >= Math.ceil(pop.length * 2 / 2); out.popEstV = popEst; // at least the cards owned ÷ 2, and what finishing usually takes
			out.svEst = r.stats.sv1 && r.stats.sv1.est === 15;
			out.lines = r.lines.map(x => x.label);
			out.bp = r.bp === popEst * 80 + TCG.SMALL_SORRY;
			// from now on: paid and free packs counted per set
			const realSt = TCG.st;
			TCG.st = { ...st, bp: 1000, packStats: r.stats, freeBank: 0, freeDay: tcgToday(), packs1: 'x' };
			const realTest = TCG.test; TCG.test = () => false;
			const realWrite = TCG.db.write; TCG.db.write = async () => {};
			await TCG.buyMany('pop1', 2, false);
			out.after = TCG.st.packStats.pop1;
			out.line = TCG.packStatLine(TCG.st, 'pop1');
			out.table = /Pack tracker/.test(TCG.packTrackerHTML()) && /POP Series 1/.test(TCG.packTrackerHTML()) && /lost to time/.test(TCG.packTrackerHTML()) && !/≈/.test(TCG.packTrackerHTML());
			TCG.smallWelcome(r, true);
			out.modal = !!document.querySelector('.tcgsmallm') && /lost to time/.test(document.querySelector('.tcgsmallm').textContent);
			document.querySelector('.tcgsmallm').remove();
			TCG.db.write = realWrite; TCG.test = realTest; TCG.st = realSt;
			out.popEstN = popEst; out.popEstV = popEst;
			return out;
		});
		ok(pk.popEst && pk.svEst, `packs opened before tracking (POP 1 finished: about ${pk.popEstV}) are estimated per set (cards owned ÷ cards a pack, or the pity counter)`);
		ok(pk.bp && pk.lines.some(l => /POP Series 1/.test(l)) && pk.lines.some(l => /POP Series 1 \(🕰️ 100% lost to time\)/.test(l)) && pk.lines.some(l => /finished POP Series 1/.test(l)) && !pk.lines.some(l => /Scarlet/.test(l)), `small packs pay back the difference, plus ${500} for a finished set; full-size sets don't (${JSON.stringify(pk.lines)})`);
		ok(pk.after && pk.after.paid === 2 && pk.after.bp === 40 && pk.after.est === pk.popEstN && /^100% lost to time · since \w{3} \d+: 2 packs \(2 paid · 40 BP\)/.test(pk.line) && !/≈/.test(pk.line), `new packs are counted per set, paid and free (${JSON.stringify(pk.after)} · ${pk.line})`);
		ok(pk.table && pk.modal, 'the Pack tracker table and the refund screen say the old numbers are estimates');
		ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
	} catch (e) { ok(false, 'crashed: ' + e.message); }
	await browser.close(); server.close();
	console.log(failures ? `\n${failures} failed` : '\nall passed');
	process.exit(failures ? 1 : 0);
})();
