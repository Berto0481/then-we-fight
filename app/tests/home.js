// The home screen (two ways to play, no seats or draft log) and the ⌂ Home button, which leaves a draft or a
// battle for the home screen and keeps a Claudio match (and a hosted room) resumable from there.
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const PUB = path.join(__dirname, '../public'), PORT = 8131;
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) failures++; };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.gif': 'image/gif' };
const server = http.createServer((req, res) => { const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html'; const file = path.join(PUB, rel);
	if (!file.startsWith(PUB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
	res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res); }).listen(PORT);
(async () => {
	const b = await chromium.launch();
	const errors = [];
	try {
		const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
		await page.addInitScript(() => { window.ATWF_NO_AUTH = true; window.ATWF_NO_AUTO_REWARDS = true; localStorage.setItem('dr-name', 'Ash'); });
		await page.route(/gstatic\.com\/firebasejs|pages\.dev|pokemonshowdown|pokemontcg|scrydex|githubusercontent/, r => r.fulfill({ status: 404, body: '' }));
		// the pet sprites (normally on Cloudflare Pages): a small copy with Zeraora only
		await page.route(/atwf-pet\.pages\.dev\//, r => { const f = path.join(__dirname, 'fixtures/pet', new URL(r.request().url()).pathname.slice(1));
			return fs.existsSync(f) ? r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': f.endsWith('.png') ? 'image/png' : 'application/json' } }) : r.fulfill({ status: 404, body: '' }); });
		page.on('pageerror', e => errors.push(String(e)));
		page.on('dialog', d => d.accept());
		await page.goto(`http://localhost:${PORT}/`);
		await page.waitForFunction(() => typeof MODE !== 'undefined' && MODE === 'menu' && document.querySelector('.homegrid'), null, { timeout: 30000 });
		const home = await page.evaluate(() => ({
			cards: [...document.querySelectorAll('.homegrid .hometitle')].map(h => h.textContent.trim()),
			noSeats: getComputedStyle($('team0')).display === 'none' && getComputedStyle($('team1')).display === 'none' && !/Seat/.test(document.querySelector('main').innerText),
			noLog: document.querySelector('.logwrap').style.display === 'none',
			noHome: getComputedStyle($('homeBtn')).display === 'none',
		}));
		ok(home.cards.join('|') === 'Draft with a friend|Play vs Claudio' && home.noSeats && home.noLog && home.noHome, `home screen: two cards, no seats or draft log, no Home button (${JSON.stringify(home)})`);
		await page.fill('#menuName', 'Ash');
		await page.click('[data-homelvl="hard"]');
		ok(await page.evaluate(() => CPU.level === 'hard' && /calcs/.test(document.querySelector('.homelvlnote').textContent) && !!document.querySelector('.homecpu .cpuart')), 'pick Claudio\'s level on the home screen (same art as the draft screen)');
		await page.click('#cpuBtn');
		await page.waitForFunction(() => MODE === 'cpu' && S.phase === 'lobby');
		ok(await page.evaluate(() => !document.querySelector('[data-cpulevel]') && /Claudio<\/b> \(Hard\)/.test($('stage').innerHTML)), 'the draft screen just shows his level (no level buttons there)');
		ok(await page.evaluate(() => getComputedStyle($('homeBtn')).display !== 'none' && getComputedStyle($('team0')).display !== 'none' && !document.querySelector('main').classList.contains('home')), 'in a draft: the seats are back and ⌂ Home shows');
		await page.evaluate(() => { LOCAL.act('start', {}, 0); localRefresh(); });
		await page.waitForTimeout(400);
		await page.click('#homeBtn');
		await page.waitForFunction(() => MODE === 'menu');
		await page.waitForTimeout(200);
		const back = await page.evaluate(() => ({ resume: !!document.querySelector('#cpuResume'), txt: (document.querySelector('.cpuresume') || {}).textContent || '' }));
		ok(back.resume && /Hard/.test(back.txt) && /draft in progress/.test(back.txt), 'Home from a Claudio draft: back on the home screen, and the match can be resumed');
		await page.click('#cpuResume');
		await page.waitForFunction(() => MODE === 'cpu' && S.phase === 'drafting');
		ok(true, 'Resume picks the draft up again');
		// the lower row: Cards, your partner and the group (the 🃏 🐾 👥 header buttons moved here)
		await page.click('#homeBtn').catch(() => {});
		await page.evaluate(() => { if (MODE !== 'menu') goHome(); });
		await page.waitForFunction(() => MODE === 'menu');
		const dash = await page.evaluate(async () => {
			if (!TCG.st) await TCG.load();
			ACCOUNT.profile = { uid: 'u1', name: 'Berto' }; ACCOUNT.db = {}; ACCOUNT.bypass = () => false;
			GROUP.load = async () => {}; GROUP.loaded = true; GROUP.rooms = [];
			GROUP.players = [{ uid: 'u1', name: 'Berto', fav: { s: 'pikachu', n: 'Pikachu' } }, { uid: 'u2', name: 'Blasthero', lastSeen: Date.now() - 60000 }, { uid: 'u3', name: 'Old', lastSeen: Date.now() - 3600e3 }];
			GROUP.results = [{ players: ['u1', 'u2'], names: ['Berto', 'Blasthero'], score: [2, 1], winner: 0, status: 'done', updated: Date.now() - 3600e3 }];
			TCG.st.bp = 1240; TCG.st.streak = { hard: 3 };
			render(); await new Promise(r => setTimeout(r, 300));
			const t = s => [...document.querySelectorAll('#homeDash .hometitle')].map(h => h.textContent.trim()).join('|');
			const r = { titles: t(), bp: /1,240/.test(document.querySelector('.hcards').textContent), streak: /Hard 3/.test(document.querySelector('.hcards').textContent),
				online: [...document.querySelectorAll('.hgp')].map(b => b.textContent.trim()).join(','), result: /Berto\s*2–1\s*Blasthero/.test(document.querySelector('.hgres').textContent),
				headerGone: ['tcgBtn', 'petBtn', 'groupBtn'].every(id => !document.getElementById(id) || getComputedStyle(document.getElementById(id)).display === 'none') };
			document.querySelector('[data-hcards="binder"]').click(); await new Promise(r => setTimeout(r, 600));
			r.binder = !!TCG.box && TCG.view.tab === 'binder'; TCG.close();
			return r;
		});
		ok(/Cards/.test(dash.titles) && /Pikachu/.test(dash.titles) && /Group/.test(dash.titles) && dash.bp && dash.streak, `home: Cards (BP, streaks), your partner and the group as sections (${JSON.stringify(dash)})`);
		ok(dash.online === 'Blasthero' && dash.result, 'the group section shows who is around and the latest results');
		ok(dash.headerGone && dash.binder, 'the 🃏 🐾 👥 header buttons are gone; Binder opens the binder');
		// the partner's bars: a newer copy saved from another device wins over this device's old one
		const pet = await page.evaluate(async () => {
			const now = Date.now();
			localStorage.setItem('dr-pet:pikachu', JSON.stringify({ s: 'pikachu', food: 10, joy: 10, energy: 10, hyg: 10, poops: 0, weight: 0, sleeping: false, t: now, poopT: now, bond: 0, saved: now - 3600e3 }));
			const server = { s: 'pikachu', food: 100, joy: 100, energy: 100, hyg: 100, poops: 0, weight: 0, sleeping: false, t: now, poopT: now, bond: 0, saved: now - 60e3 };
			const realDb = ACCOUNT.db;
			ACCOUNT.db = { doc: () => ({ get: async () => ({ data: () => server }) }) };
			HOME.draw();
			const before = document.querySelector('.hpbar b').style.width;
			HOME.petAt = 0; await HOME.syncPet();
			const after = document.querySelector('.hpbar b').style.width;
			ACCOUNT.db = realDb;
			return { before, after };
		});
		ok(pet.before === '10%' && pet.after === '100%', `the partner section picks up the newer copy from another device (${JSON.stringify(pet)})`);
		// the pet screen: Pokémon with PMD sprites (pet/index.json) walk around with real animations; others keep the game sprite
		const pmd = await page.evaluate(async () => {
			localStorage.setItem('dr-vol-fx', '0'); ACCOUNT.db = null; // signed out: the pet keeps to this browser
			await PET.open({ s: 'zeraora', n: 'Zeraora' }); await new Promise(z => setTimeout(z, 500));
			const r = { canvas: !!document.querySelector('.petmon.pmd'), idle: PET.pmd && PET.pmd.anim };
			PET.walkTo(80); await new Promise(z => setTimeout(z, 400));
			r.walk = PET.pmd.anim === 'Walk' && PET.pmd.dir === PMDPET.DIR.right && PET.pmdX > 50;
			PET.anim('hop', 600); r.hop = PET.pmd.anim === 'Hop';
			await new Promise(z => setTimeout(z, 900));
			PET.st.sleeping = false; PET.light(); await new Promise(z => setTimeout(z, 200)); r.sleep = PET.pmd.anim === 'Sleep';
			PET.light(); PET.close();
			await PET.open({ s: 'pikachu', n: 'Pikachu' });
			r.other = !document.querySelector('.petmon.pmd') && !!document.querySelector('img.petmon');
			PET.close();
			return r;
		});
		ok(pmd.canvas && pmd.idle === 'Idle' && pmd.walk && pmd.hop && pmd.sleep && pmd.other, `pet screen: Zeraora walks, hops and sleeps with its animated sprite; others keep the game sprite (${JSON.stringify(pmd)})`);
		const fr = await page.evaluate(async () => { for (let i = 0; i < 100 && !(window.BD && BD.moveByName && BD.moveByName.size); i++) await new Promise(z => setTimeout(z, 100)); return { f: moveInfo('Frustration', null, false), r: moveInfo('Return', null, false) }; });
		ok(/1 power here: use Return/.test(fr.f) && !/1 power/.test(fr.r), 'team builder: Frustration warns that it has 1 power here (use Return)');
		ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
	} catch (e) { ok(false, 'crashed: ' + e.message); }
	await b.close(); server.close();
	console.log(failures ? `\n${failures} failed` : '\nall passed');
	process.exit(failures ? 1 : 0);
})();
