// 🏅 Badges and titles in the page: create (the buy-in is paid), start (bots fill the seats), bot-vs-bot matches played in
// the hidden copy of the site (replays saved, results hidden until your match is over), your match vs a bot (the
// tournament's rules, the bot's name and trainer, Claudio quiet), the bracket moving on to the final (Bo5, 8 drafted),
// prizes paid once, the home screen's section, and the leaderboard. A small in-memory Firestore stands in.
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const PORT = 8143, BASE = `http://localhost:${PORT}/`;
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
				set: async (d, o) => { plain(d); docs.set(p, clone(o && o.merge ? { ...(docs.get(p) || {}), ...d } : d)); fire(); },
				delete: async () => { docs.delete(p); fire(); },
				onSnapshot: cb => { const run = () => cb({ exists: docs.has(p), data: () => docs.has(p) ? clone(docs.get(p)) : undefined }); subs.add(run); run(); return () => subs.delete(run); },
				collection: c => coll(`${p}/${c}`) });
			let n = 0;
			const coll = (p, q = {}) => ({
				doc: id => docRef(`${p}/${id || 'auto' + (++n)}`),
				add: async d => { const r = docRef(`${p}/t${++n}`); await r.set(d); return r; },
				orderBy: (f, dir) => coll(p, { ...q, order: f, dir }),
				where: (f, op, v) => coll(p, { ...q, where: [...(q.where || []), [f, v]] }),
				limit: k => coll(p, { ...q, limit: k }),
				get: async () => ({ docs: [...docs.entries()].filter(([k, d]) => k.startsWith(p + '/') && !k.slice(p.length + 1).includes('/') && (q.where || []).every(([f, v]) => d[f] === v)).map(([k, d]) => ({ id: k.split('/').pop(), data: () => clone(d), ref: docRef(k) })) }),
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
		// what's already there: Claudio records, history, friend results, a tournament, cards, a trade, a partner
		await page.evaluate(async () => {
			const db = FAKEDB, day = 86400e3, t0 = new Date(2026, 10, 1).getTime();
			ACCOUNT.profile.created = new Date(2026, 9, 1).getTime();
			await db.doc('players/aaa').set({ name: 'Berto', lastSeen: Date.now(), trainer: 'iono', cpu: { easy: { w: 30, l: 2 }, normal: { w: 4, l: 1 }, hard: { w: 1, l: 3 } }, hearts: 26 });
			await db.doc('players/bbb').set({ name: 'Jaleina', lastSeen: Date.now(), badges: { 'first-win': { t: 1, at: 1 } }, title: 'Pokémon Fan' });
			await db.doc('players/ccc').set({ name: 'Mei', lastSeen: Date.now() });
			// friend matches: 12 vs Jaleina (Berto wins 11, one 2–0), 1 win vs Mei
			for (let i = 0; i < 12; i++) await db.doc(`results/aaa_R${i}-m`).set({ players: ['aaa', 'bbb'], names: ['Berto', 'Jaleina'], score: i ? [2, 1] : [2, 0], winner: i === 5 ? 1 : 0, status: 'done', mode: i < 3 ? 'legendary' : 'innate', started: t0, updated: t0 + i * day });
			await db.doc('results/ccc_X-m').set({ players: ['ccc', 'aaa'], names: ['Mei', 'Berto'], score: [1, 2], winner: 1, status: 'done', mode: 'mega', started: t0, updated: t0 });
			// history: 6 Claudio wins in a row (one in Doubles, one 2–0 without losing anyone), a comeback, and a tournament match (doesn't count for Claudio)
			const hist = [];
			for (let i = 0; i < 6; i++) hist.push({ id: `cpu-h${i}`, code: '', date: t0 + i * day, names: ['Berto', 'Claudio'], uids: ['aaa', 'claudio'], vs: 'claudio', level: 'easy', mode: 'innate', format: i === 2 ? 'doubles' : 'singles',
				score: i === 4 ? [2, 0] : [2, 1], winner: 'Berto', games: i === 4 ? [{ game: 1, winner: 'Berto', lost: 0 }, { game: 2, winner: 'Berto', lost: 0 }] : [{ game: 1, winner: 'Claudio', lost: 6 }, { game: 2, winner: 'Berto', lost: 2 }, { game: 3, winner: 'Berto', lost: 1 }] });
			hist.push({ id: 'cpu-tour', date: t0 + 9 * day, names: ['Berto', 'Brock'], uids: ['aaa', 'claudio'], vs: 'claudio', level: 'hard', mode: 'innate', format: 'doubles', tour: 'T1', score: [2, 0], winner: 'Berto', games: [] });
			localStorage.setItem('dr-history', JSON.stringify(hist.reverse()));
			// a finished Easy tournament: Berto won it
			await db.doc('tournaments/T1').set({ status: 'done', level: 'easy', mode: 'innate', created: t0, ended: t0 + 10 * day, slots: [{ h: 1, uid: 'aaa', name: 'Berto' }, ...Array.from({ length: 7 }, (_, i) => ({ h: 0, name: 'Bot' + i }))], m: {}, places: { aaa: 1 } });
			// cards: the 16-card Energies set complete, 120 packs, a god pack; 5 trades
			await TCG.loadSets();
			const cards = await TCG.loadSet('sve'); TCG.st.cards = {}; cards.forEach(c => { TCG.st.cards[c.i] = 2; }); TCG.st.opened = 120; TCG.st.godPacks = 1;
			for (let i = 0; i < 5; i++) await db.doc(`trades/tr${i}`).set({ from: i % 2 ? 'aaa' : 'bbb', to: i % 2 ? 'bbb' : 'aaa', status: i < 3 ? 'done' : 'accepted' });
			await db.doc('trades/tr9').set({ from: 'aaa', to: 'bbb', status: 'declined' });
			// a partner with 400 bond points (at least 8 days of care at 50 a day)
			await db.doc('members/aaa/pets/807').set({ s: '807', bond: 400 });
			GROUP.loaded = false;
		});
		await page.evaluate(() => BADGES.check());
		const got = await page.evaluate(() => Object.fromEntries(Object.entries(BADGES.earned).map(([k, v]) => [k, v.t])));
		const want = { 'first-win': 1, 'lvl-easy': 1, streak: 1, doubles: 1, untouchable: 1, climber: undefined, 'tour-entrant': 1, 'champ-easy': 1, 'friendly-fire': 1, 'friend-rival': 1, 'full-house': 1, grudge: 1, flawless: 1, comeback: 1,
			'pack-rat': 1, 'sets-done': 1, 'set:sve': 1, blessed: 1, trader: 1, 'best-friends': 1, popular: 1, original: 1, rival: 1 };
		for (const [k, v] of Object.entries(want)) ok(got[k] === v, `${k}: ${v === undefined ? 'not earned' : 'tier ' + v} (got ${got[k]})`);
		ok(!got['lvl-hard'] && !got.dynasty && !got['mode-master'], 'nothing that isn\'t earned');
		const prog = await page.evaluate(() => ({ climber: BADGES.prog.climber.parts, modes: BADGES.prog['mode-master'].n, streak: BADGES.prog.streak.n, care: BADGES.prog['best-friends'].n, trades: BADGES.prog.trader.n, rival: BADGES.prog.rival.n }));
		ok(prog.climber.join() === 'true,true,true,false', `Climber: three levels lit (${prog.climber})`);
		ok(prog.modes === 3, `Mode Master: 3 of 7 modes (${prog.modes})`);
		ok(prog.streak === 6, `best streak 6 (the tournament match doesn't count) (${prog.streak})`);
		ok(prog.care === 8 && prog.trades === 5 && prog.rival === 35, `care days ${prog.care}, trades ${prog.trades}, Claudio wins ${prog.rival}`);
		// the first time: one screen with everything, and it's saved on the profile
		ok(await page.isVisible('.modal.bsum'), 'the first check shows one summary screen');
		const saved = await page.evaluate(() => FAKEDB.docs.get('players/aaa').badges);
		ok(saved && saved['set:sve'] && saved['set:sve'].t === 1 && saved['set:sve'].at > 0, 'earned badges are saved on the profile');
		await sleep(2500); await page.screenshot({ path: '/tmp/badges-summary.png' });
		await page.click('#bSumClose');
		// nothing new: no screen, no writes
		await page.evaluate(() => { window.__w = 0; const s = GROUP.saveLook; GROUP.saveLook = p => { window.__w++; return s(p); }; });
		await page.evaluate(() => BADGES.check());
		ok(await page.evaluate(() => window.__w === 0 && !document.querySelector('.modal.bsum')), 'checking again with nothing new changes nothing');
		// earned is forever, and a new tier shows as a toast
		await page.evaluate(() => { TCG.st.cards = {}; TCG.st.opened = 520; });
		await page.evaluate(() => BADGES.check());
		const after = await page.evaluate(() => ({ set: BADGES.earned['set:sve'] && BADGES.earned['set:sve'].t, rat: BADGES.earned['pack-rat'].t }));
		ok(after.set === 1, 'selling the cards keeps the set badge');
		ok(after.rat === 2 && await page.isVisible('.btoast'), 'Pack Rat goes up to silver, with a toast');
		// titles: starters plus the ones badges unlock; a made-up title isn't shown
		const titles = await page.evaluate(() => BADGES.titlesFor(BADGES.earned).map(x => x.text));
		ok(['Rookie Trainer', 'Just Here for the Packs', "Claudio's Rival", 'Easy Breezy', 'Untouchable', 'Tournament Champion', 'Group Conqueror'].every(x => titles.includes(x)), `titles: ${titles.join(', ')}`);
		ok(!titles.includes('Unstoppable') && !titles.includes('Grand Champion'), 'no titles from badges not earned');
		ok(await page.evaluate(() => BADGES.titleOf('bbb') === 'Pokémon Fan'), 'a starter title shows');
		await page.evaluate(() => FAKEDB.doc('players/bbb').set({ title: 'Grand Champion' }, { merge: true }).then(() => { GROUP.loaded = false; return GROUP.load(); }));
		ok(await page.evaluate(() => BADGES.titleOf('bbb') === ''), 'a title they haven\'t earned doesn\'t show');
		// the profile: the title picker, the badges (rarest first), all badges, one up close
		await page.evaluate(() => document.querySelectorAll('.btoast').forEach(t => t.remove()));
		await page.evaluate(() => { window.accountSectionHTML = () => ''; window.bindAccountSection = () => {}; return GROUP.openProfile('aaa'); });
		await page.waitForSelector('.pbadges .bshowb');
		ok(await page.locator('.pbadges .bshowb').count() === 6, 'the profile shows 6 badges');
		await page.selectOption('#bTitle', 'Untouchable');
		await page.waitForFunction(() => (FAKEDB.docs.get('players/aaa') || {}).title === 'Untouchable');
		await page.waitForSelector('.pwho .btitle');
		ok(await page.textContent('.pwho .btitle') === 'Untouchable', 'the title shows under your name');
		await sleep(400); await page.screenshot({ path: '/tmp/badges-profile.png' });
		await page.click('#bAll');
		await page.waitForSelector('.bcoll .btile');
		const tiles = await page.locator('.bcoll .btile').count();
		ok(tiles >= 25, `all badges: ${tiles} on the Battles tab`);
		await sleep(600); await page.screenshot({ path: '/tmp/badges-coll.png' });
		await page.click('[data-btab="cards"]');
		await page.click('.bseries[data-series="Scarlet & Violet"] summary');
		await page.waitForSelector('.bseries[open] .btile');
		ok(await page.locator('.bseries[open] .btile.got').count() >= 1, 'the Cards tab: the series opens with its set badges (one earned)');
		await page.screenshot({ path: '/tmp/badges-cards.png' });
		await page.click('.bseries[open] .btile.got');
		await page.waitForSelector('.bzoom .b3d');
		await page.mouse.move(400, 300); await sleep(200);
		const box = await page.locator('.b3wrap').boundingBox();
		await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.3); await sleep(500);
		const tf = await page.evaluate(() => document.querySelector('.b3d').style.transform);
		ok(/rotateY\((?!0\.00)/.test(tf), `the badge turns with the pointer (${tf})`);
		await page.screenshot({ path: '/tmp/badges-zoom.png' });
		await page.click('#bPin');
		await page.waitForFunction(() => ((FAKEDB.docs.get('players/aaa') || {}).showcase || []).includes('set:sve'));
		ok(true, 'a badge can be pinned to the profile');
		await page.click('#bZClose');
		ok(await page.evaluate(() => { const s = TCG.sets.find(x => x.logo && !x.promo); const svg = BART.svg(BADGES.setArt(s), { size: 92 }); return svg.includes('data-smoke') && !svg.includes('fill="#fffaf0"'); }), 'a set badge shows its logo on smoke (no plain white disc over it)');
		// 🌟 the 1-of-1 promo cards: a pack only its owner can open, once
		await page.evaluate(() => { document.querySelectorAll('.modal').forEach(m => m.remove()); TCG.PROMO.cards[1].owner = 'aaa'; });
		ok(await page.evaluate(() => TCG.promoPending().map(c => c.i).join() === 'atwf-2' && TCG.promoPackHTML().includes('data-promo')), 'your promo pack waits in Packs (only yours)');
		await page.evaluate(() => TCG.openPromo('atwf-2'));
		await page.waitForSelector('.promoov .pmpack');
		await sleep(1000); await page.click('.promoov .pmpack', { force: true });
		await page.waitForSelector('.promoov.card', { timeout: 10000 }); await sleep(1400);
		await page.screenshot({ path: '/tmp/promo-reveal.png' });
		const pr = await page.evaluate(() => ({ have: TCG.st.cards['atwf-2'], opened: (TCG.st.promoOpened || []).join(), pending: TCG.promoPending().length, sell: TCG.sellValue(TCG.promoCard('atwf-2')), craft: TCG.craft(TCG.promoCard('atwf-1')) }));
		ok(pr.have === 1 && pr.opened === 'atwf-2' && pr.pending === 0, `opened once: the card is yours and the pack is gone (${JSON.stringify(pr)})`);
		ok(pr.sell === 0 && pr.craft === false, 'priceless: no BP for it, and a 1-of-1 can\'t be crafted');
		await page.waitForSelector('.promoov.done', { timeout: 10000 });
		await page.click('#pmDone');
		await sleep(800);
		await page.evaluate(() => BADGES.check(true));
		ok(await page.evaluate(() => (BADGES.earned['one-of-one'] || {}).t === 1 && !BADGES.earned['set:atwf'] && BADGES.setTiers().slice(-1)[0] === TCG.sets.filter(s => !s.promo).length), 'the One of One badge; the promo set stays out of the set badges');
		await page.evaluate(() => TCG.zoom('atwf-1'));
		await page.waitForSelector('.tcgzoom');
		ok(await page.evaluate(() => /A 1 of 1 card/.test(document.querySelector('.tcgzoom h3').textContent) && !document.querySelector('#zCraft') && /Priceless/.test(document.querySelector('.tcgzoom').textContent)), 'a 1-of-1 you don\'t have stays face down, priceless, not craftable');
		await page.evaluate(() => document.querySelectorAll('.tcgzoom').forEach(z => z.remove()));
		// held once, always remembered: traded away, it stays face up (greyed); one never held stays face down
		await page.evaluate(async () => { await TCG.apply({ cards: { 'atwf-2': -1 } }); });
		const seen = await page.evaluate(async () => { TCG.view.tab = 'binder'; TCG.view.set = 'atwf'; await TCG.open('binder'); await new Promise(r => setTimeout(r, 300));
			const imgs = [...document.querySelectorAll('.tcgslot img')].map(i => i.getAttribute('src')); TCG.close(); return { imgs, list: TCG.st.promoSeen || [] }; });
		ok(seen.list.includes('atwf-2') && seen.imgs.some(u => /atwf-2/.test(u)) && seen.imgs.some(u => /back\.jpg/.test(u)), `a 1-of-1 you held stays face up after it's gone; the other stays face down (${seen.imgs.join(', ')})`);
		await page.evaluate(() => TCG.zoom('atwf-2'));
		await page.waitForSelector('.tcgzoom');
		ok(await page.evaluate(() => /Once in your binder/.test(document.querySelector('.tcgzoom').textContent) && document.querySelector('.tcgzoom .tcgtilt').classList.contains('miss')), 'up close: greyed, "once in your binder"');
		await page.evaluate(() => document.querySelectorAll('.tcgzoom').forEach(z => z.remove()));
		// 💞 Bond Cards: max bond asks for one; the admin uploads the art; the player's ONE OF ONE pack appears
		await page.evaluate(async () => { ACCOUNT.profile.admin = true; BOND.started = false; await BOND.check({ s: 'zoroark', n: 'Zoroark', shiny: true, bond: 400 }); });
		const req = await page.evaluate(() => FAKEDB.docs.get('bondcards/aaa_zoroark'));
		ok(req && req.status === 'waiting' && req.shiny === true && req.n === 'Zoroark', 'max bond asks for a Bond Card (shiny partner → shiny card)');
		await page.evaluate(() => BOND.check({ s: 'zoroark', n: 'Zoroark', bond: 400 }));
		ok(await page.evaluate(() => [...FAKEDB.docs.keys()].filter(k => k.startsWith('bondcards/')).length === 1), 'only one per Pokémon');
		await page.evaluate(() => BOND.check({ s: 'eevee', n: 'Eevee', bond: 399 }));
		ok(await page.evaluate(() => !FAKEDB.docs.get('bondcards/aaa_eevee')), 'not before max bond');
		await page.evaluate(() => BOND.openAdmin());
		await page.waitForSelector('.bondadm .bdrow');
		ok(await page.evaluate(() => /aaa|Berto/.test(document.querySelector('.bdhead').textContent) && /shiny/.test(document.querySelector('.bdhead').textContent) && !!document.querySelector('.bondadm .bddl')), 'the admin sees it waiting, with a button for both pictures');
		ok(await page.evaluate(() => BOND.prompt({ name: 'Berto', n: 'Zoroark', shiny: true, uid: 'x' }, { hp: 110, energy: 'Darkness' }).includes('"Berto\'s Zoroark"')), 'the prompt has the card text');
		const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
		await page.setInputFiles('.bondadm input[type=file]', { name: 'card.png', mimeType: 'image/png', buffer: png });
		await page.waitForSelector('.bondadm .bdsend');
		await page.click('.bondadm .bdsend');
		await page.waitForFunction(() => FAKEDB.docs.get('bondcards/aaa_zoroark').status === 'done');
		const made = await page.evaluate(() => FAKEDB.docs.get('promocards/atwf-b-aaa-zoroark'));
		ok(made && made.owner === 'aaa' && made.shiny && /^data:image\/jpeg/.test(made.img) && made.n.endsWith("'s Zoroark"), 'sent: the card is saved with its picture');
		await page.evaluate(() => document.querySelectorAll('.modal').forEach(m => m.remove()));
		await page.evaluate(async () => { TCG.promoLoaded = false; await TCG.loadPromo(); });
		ok(await page.evaluate(() => TCG.promoPending().some(c => c.i === 'atwf-b-aaa-zoroark') && TCG.PROMO.set.cards === TCG.PROMO.cards.length), 'and its ONE OF ONE pack is waiting');
		await page.evaluate(() => TCG.openPromo('atwf-b-aaa-zoroark'));
		await page.waitForSelector('.promoov .pmpack'); await sleep(900); await page.click('.promoov .pmpack', { force: true });
		await page.waitForSelector('.promoov.done', { timeout: 10000 }); await page.click('#pmDone'); await sleep(600);
		ok(await page.evaluate(() => TCG.st.cards['atwf-b-aaa-zoroark'] === 1 && BOND.status('zoroark') === '💞 Bond Card earned'), 'opened: it\'s in the binder');
		// ⚙ Adjust from the admin: BP, free packs, discounted packs back, cards and a partner's bond, applied by the player's site
		const adj = await page.evaluate(async () => {
			const st = TCG.st, wk = TCG.weekKey();
			const bp0 = st.bp; st.freeBank = 2; st.weekBuy = { k: wk, n: 20 }; st.cards['sv1-1'] = 1;
			ADJ.open({ uid: 'aaa', name: 'Berto', st, pet: { s: 'eevee', bond: 40 } });
			const ui = !!document.querySelector('.adjm #adjBp') && /BP history/.test(document.querySelector('.adjm').textContent) && document.querySelectorAll('.adjm #adjPet option').length === 7;
			document.querySelectorAll('.modal.adjm').forEach(m => m.remove());
			await FAKEDB.collection('members/aaa/gifts').add({ bp: -200, free: 18, week: 18, cards: { 'sv1-1': -3, 'sv1-2': 2, 'atwf-1': 1 }, pet: { s: 'eevee', bond: 150 }, note: 'fix', by: 'Berto', at: Date.now() });
			TCG.claiming = false; await TCG.claimGifts();
			const pet = FAKEDB.docs.get('members/aaa/pets/eevee');
			return { ui, bp: st.bp === bp0 - 200, free: st.freeBank >= 20, week: st.weekBuy.n === 2, cards: !st.cards['sv1-1'] && st.cards['sv1-2'] === 2 && !st.cards['atwf-1'],
				pet: pet && pet.bond === 150, log: /Removed by Berto: fix/.test(st.bpLog[0].w), gone: ![...FAKEDB.docs.keys()].some(k => k.startsWith('members/aaa/gifts/')) };
		});
		ok(Object.values(adj).every(Boolean), `⚙ Adjust: BP, free packs, discounted packs back, cards (no 1-of-1s), partner bond, logged, gift used up (${JSON.stringify(adj)})`);
		const fbp = await page.evaluate(async () => { const b0 = TCG.st.bp; const a = await TCG.petFriendBP('bbb'), b = await TCG.petFriendBP('bbb'), c = await TCG.petFriendBP('ccc'); return a === 25 && b === 0 && c === 25 && TCG.st.bp === b0 + 50 && /Petted/.test(TCG.st.bpLog[0].w); });
		ok(fbp, 'petting a friend\'s partner: +25 BP, once a day per friend');
		await page.evaluate(() => document.querySelectorAll('.modal').forEach(m => m.remove()));
		// a new match is noted with its format, Pokémon lost and tournament
		ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
	} catch (err) { console.error(err); failures++; }
	await browser.close(); server.close();
	console.log(failures ? `\n${failures} failed` : '\nall passed');
	process.exit(failures ? 1 : 0);
})();
