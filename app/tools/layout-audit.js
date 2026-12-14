// Layout audit: opens the main screens at phone, tablet and PC sizes and reports anything that spills out of its box
// (a button or text past its card's edge), buttons that overlap each other, text cut off inside buttons, and pages wider
// than the screen. Usage (from app/tests, where Playwright is installed): node ../tools/layout-audit.js [shots-dir]
'use strict';
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const PUB = path.join(__dirname, '../public'), PORT = 8191, BASE = `http://localhost:${PORT}/`;
const SHOTS = process.argv[2] || null;
const SIZES = [[280, 640], [360, 740], [390, 844], [768, 1024], [1280, 800], [1920, 1080]]; // 280: a phone with large text
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.css': 'text/css', '.svg': 'image/svg+xml' };

// runs in the page: what's wrong on screen right now
const AUDIT = () => {
	const out = [], seen = new Set();
	const vis = el => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 1 && r.height > 1 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity > 0.05; };
	const name = el => { let s = el.tagName.toLowerCase(); if (el.id) s += '#' + el.id; else if (el.className && typeof el.className === 'string') s += '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.'); const t = (el.textContent || el.value || '').trim().replace(/\s+/g, ' ').slice(0, 30); return t ? `${s} "${t}"` : s; };
	const boxed = cs => cs.borderTopWidth !== '0px' || cs.borderLeftWidth !== '0px' || (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent') || cs.backgroundImage !== 'none';
	const add = (kind, el, extra) => { const k = kind + name(el); if (seen.has(k)) return; seen.add(k); out.push(`${kind}: ${name(el)}${extra ? ' ' + extra : ''}`); };
	// 1. things past the edge of the box they sit in
	for (const el of document.querySelectorAll('button, input, select, textarea, .chip, h1, h2, h3, h4, img, label, .note, b, span')) {
		if (!vis(el) || el.closest('.tcgopen, .petstage, .battle-frame, iframe, .scene, #scene, .tcgtilt, .petlayer')) continue;
		const cs0 = getComputedStyle(el);
		if (cs0.position === 'absolute' || cs0.position === 'fixed') continue;
		let p = el.parentElement, clip = false;
		while (p && p !== document.body) {
			const cs = getComputedStyle(p);
			if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') { clip = true; break; }
			if (boxed(cs) && p.clientWidth > 0) break;
			p = p.parentElement;
		}
		if (!p || p === document.body || clip) continue;
		const r = el.getBoundingClientRect(), q = p.getBoundingClientRect();
		const over = Math.max(r.right - q.right, q.left - r.left);
		if (over > 2) add('spills out', el, `by ${Math.round(over)}px of ${name(p)}`);
	}
	// 2. text cut off inside a button or a chip
	for (const el of document.querySelectorAll('button, .chip, select')) {
		if (!vis(el) || el.closest('.tcgopen')) continue;
		if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflowX !== 'visible') add('text cut off', el, `(${el.scrollWidth} > ${el.clientWidth})`);
	}
	// 3. buttons on top of each other
	const inView = el => { const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2; for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const cs = getComputedStyle(p); if (cs.overflowY !== 'visible' || cs.overflowX !== 'visible') { const q = p.getBoundingClientRect(); if (x < q.left || x > q.right || y < q.top || y > q.bottom) return false; } } return x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight; };
	// (only within the same layer: a window over the page isn't "overlapping" the page)
	const layer = el => { for (let p = el; p; p = p.parentElement) { const cs = getComputedStyle(p); if (p.matches('.modal, .tcgzoom, .tcgopen, header, .topbar, .volpop') || cs.position === 'fixed') return p; } return document.body; };
	const btns = [...document.querySelectorAll('button, select, input:not([type=checkbox]):not([type=radio]):not([type=range])')].filter(b => vis(b) && !b.closest('.tcgopen, .petstage, .tcgtilt') && getComputedStyle(b).position !== 'absolute');
	const rects = btns.map(b => b.getBoundingClientRect()), layers = btns.map(layer);
	const top = el => { const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2; if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return true; const t = document.elementFromPoint(x, y); return !t || el.contains(t) || t.contains(el); };
	const shownNow = btns.map(b => inView(b));
	for (let i = 0; i < btns.length; i++) for (let j = i + 1; j < btns.length; j++) {
		if (!shownNow[i] || !shownNow[j]) continue; // scrolled out of its box
		const a = rects[i], b = rects[j];
		if (btns[i].contains(btns[j]) || btns[j].contains(btns[i]) || layers[i] !== layers[j]) continue;
		const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
		if (w > 3 && h > 3) add('overlap', btns[i], `with ${name(btns[j])}`);
	}
	// 3b. a button hidden under something else in another layer (e.g. the header over a window's close button)
	for (const b of btns) {
		if (!inView(b) || top(b)) continue;
		const r = b.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
		const win = el => el && el.closest('.modal, .tcgzoom, .tcgopen, .volpop');
		if (t && win(t) === win(b)) add('covered', b, `by ${name(t)}`); // same window: something sits on it
		else if (t && t.closest('header, .topbar') && win(b)) add('covered', b, `by ${name(t)} (the top bar)`);
	}
	// 4. the page wider than the screen
	if (document.documentElement.scrollWidth > innerWidth + 1) {
		const wide = [...document.querySelectorAll('body *')].filter(e => vis(e) && e.getBoundingClientRect().right > innerWidth + 1 && !(e.parentElement && e.parentElement.getBoundingClientRect().right > innerWidth + 1));
		out.push(`page wider than the screen: ${document.documentElement.scrollWidth} > ${innerWidth} (${wide.slice(0, 4).map(name).join(', ')})`);
	}
	return out;
};

(async () => {
	const server = http.createServer((req, res) => {
		const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
		const file = path.join(PUB, rel);
		if (!file.startsWith(PUB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
		res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
		fs.createReadStream(file).pipe(res);
	}).listen(PORT);
	const browser = await chromium.launch();
	const report = {};
	let page;
	const check = async (label, w, h) => {
		await page.waitForTimeout(250);
		const issues = await page.evaluate(AUDIT);
		const key = `${label} @ ${w}`;
		if (issues.length) report[key] = issues;
		if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${label.replace(/\W+/g, '-')}-${w}.png`), fullPage: true });
	};
	const LONG = ['Crabominable', 'Squawkabilly', 'Corviknight', 'Fletchinder', 'Brambleghast', 'Kilowattrel'];
	for (const [w, h] of SIZES) {
		if (page) await page.context().close();
		page = await (await browser.newContext()).newPage();
		await page.addInitScript(() => { window.ATWF_NO_AUTH = true; window.ATWF_NO_AUTO_REWARDS = true; localStorage.setItem('dr-vol-fx', '0'); localStorage.setItem('dr-vol-music', '0'); localStorage.setItem('dr-name', 'Ash'); localStorage.setItem('dr-news-seen', '9999'); });
		await page.route(/gstatic\.com\/firebasejs/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
		await page.route(/pages\.dev|pokestats|githubusercontent|pokemontcg\.io|scrydex/, r => r.fulfill({ status: 404, body: '' }));
		// the site's fonts (Silkscreen, Nunito) from a local copy, so widths match what players see:
		// FONTS=<dir with @fontsource/silkscreen and @fontsource/nunito> (npm i @fontsource/silkscreen @fontsource/nunito)
		const FONTS = process.env.FONTS;
		if (FONTS) {
			const f = (fam, w) => `@font-face { font-family: '${fam}'; font-weight: ${w}; src: url(https://fonts.local/${fam.toLowerCase()}/${w}.woff2) format('woff2'); }`;
			const css = [f('Silkscreen', 400), f('Silkscreen', 700), f('Nunito', 500), f('Nunito', 700), f('Nunito', 800)].join('\n');
			await page.route(/fonts\.googleapis\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: css }));
			await page.route(/fonts\.local/, r => { const [, fam, w] = r.request().url().match(/fonts\.local\/(\w+)\/(\d+)/); r.fulfill({ status: 200, contentType: 'font/woff2', body: fs.readFileSync(path.join(FONTS, `node_modules/@fontsource/${fam}/files/${fam}-latin-${w}-normal.woff2`)) }); });
		}
		page.on('dialog', d => d.accept());
		await page.setViewportSize({ width: w, height: h });
		await page.goto(BASE);
		await page.waitForFunction(() => typeof TCG !== 'undefined' && typeof HOME !== 'undefined');
		await page.waitForTimeout(600);
		await check('home', w, h);
		// a draft in test mode, then the builder with long names and Recommend, then the cards
		await page.click('#testBtn').catch(() => {});
		await page.waitForFunction(() => typeof LOCAL !== 'undefined' && LOCAL, null, { timeout: 15000 }).catch(() => {});
		await check('draft setup (names)', w, h);
		await page.click('#localSeatBtn').catch(() => {});
		await page.waitForTimeout(300);
		// the draft setup, in every mode
		for (const mode of ['innate', 'standard', 'legendary', 'mega', 'generations', 'fusion']) {
			await page.evaluate(m => { try { LOCAL.act('join', { name: 'Ash', seat: 0 }, 0); } catch (e) {} LOCAL.act('settings', { settings: { mode: m } }, 0); localRefresh(); }, mode).catch(e => console.log('setup', e.message));
			await check(`draft setup (${mode})`, w, h);
		}
		await page.evaluate(() => {
			LOCAL.act('join', { name: 'Ash', seat: 0 }, 0); LOCAL.act('join', { name: 'Gary', seat: 1 }, 1);
			LOCAL.act('settings', { settings: { mode: 'standard', rounds: 6, shinyOdds: 0 } }, 0); LOCAL.act('start', {}, 0);
			const p0 = LOCAL.view(0).players[0]; if (p0.stage === 'roll') LOCAL.act('roll', {}, 0);
			localRefresh();
		}).catch(e => console.log('draft start', e.message));
		await check('draft (picking)', w, h);
		await page.evaluate(() => {
			const step = seat => { const p = LOCAL.view(seat).players[seat]; if (p.stage === 'done') return false;
				if (p.stage === 'roll') LOCAL.act('roll', {}, seat); else if (p.stage === 'chooseEvo') LOCAL.act('chooseEvo', { index: p.options.length - 1 }, seat);
				else if (p.stage === 'pickAbility') LOCAL.act('pickAbility', { index: 0 }, seat); else LOCAL.act('pickMon', { index: 0 }, seat); return true; };
			for (let i = 0; i < 300 && (step(0) | step(1)); i++);
			localRefresh();
		}).catch(e => console.log('draft', e.message));
		await check('draft (done)', w, h);
		await page.evaluate(names => {
			const team = LOCAL.state.players[0].team;
			names.forEach((n, i) => { const m = DATA.allMons.find(x => x.n === n) || DATA.mons.find(x => x.n === n); if (m && team[i]) team[i].final = { ...m }; });
			team.forEach(e => { e.ability = { n: 'Shield Dust Overcoat', d: '' }; });
			localRefresh();
		}, LONG).catch(e => console.log('long names', e.message));
		await page.evaluate(() => openBuilder(0)).catch(e => console.log('builder', e.message));
		await page.waitForSelector('.bcard', { timeout: 15000 }).catch(() => {});
		await check('builder', w, h);
		await page.click('#bRecAll').catch(() => {});
		await page.waitForTimeout(1500);
		await check('builder (recommended)', w, h);
		// a battle (test mode), from the builder
		await page.evaluate(() => { const b = document.querySelector('#bBattle'); if (b) b.click(); }).catch(() => {});
		await page.waitForTimeout(6000);
		await check('battle', w, h);
		await page.evaluate(() => { const b = document.querySelector('#emBtn'); if (b) b.click(); }).catch(() => {});
		await check('battle: emote panel', w, h);
		await page.evaluate(() => { document.getElementById('builder').style.display = 'none'; document.querySelector('main').style.display = ''; }).catch(() => {});
		// cards
		await page.evaluate(async () => { await TCG.load(); Object.assign(TCG.st, { bp: 123456, starter: true, starter2: true, backpay1: tcgToday(), checkRun: 4, checkDay: tcgToday(), freeBank: 12, freeDay: tcgToday() }); await TCG.open('packs'); });
		await check('cards: packs', w, h);
		await page.evaluate(() => TCG.chooseCount('sv1')); await check('cards: how many', w, h);
		await page.evaluate(() => { const c = document.querySelector('#cCancel'); if (c) c.click(); });
		await page.evaluate(async () => { TCG.view.tab = 'binder'; TCG.view.set = 'sv1'; await TCG.draw(); });
		await check('cards: binder', w, h);
		await page.evaluate(async () => { const m = document.querySelector('.tcgslot.miss'); if (m) m.click(); }); await page.waitForTimeout(300);
		await check('cards: card up close', w, h);
		await page.evaluate(async () => { const z = document.querySelector('#zClose'); if (z) z.click(); TCG.view.tab = 'trades'; await TCG.draw(); });
		await check('cards: trades', w, h);
		await page.evaluate(() => { TCG.close(); TCG.welcome({ bp: 123450, packs: 245, lines: [{ label: 'Prices doubled, so your 61,725 BP doubled too', bp: 61725, packs: 0 }, { label: '12 finished sets (Base, Jungle, Fossil, Team Rocket, Gym Heroes, Holon Phantoms)', bp: 24000, packs: 60 }, { label: 'Claudio Normal: 120 wins, 45 losses', bp: 5700, packs: 0 }, { label: 'Welcome gift (for the check-ins and free packs before today)', bp: 1000, packs: 10 }] }); });
		await check('welcome / back pay', w, h);
		await page.evaluate(() => document.querySelectorAll('.modal.tcgwelm').forEach(m => m.remove()));
		// partner Pokémon
		await page.evaluate(() => PET.open({ s: 'Crabominable', n: 'Crabominable' })).catch(e => console.log('pet', e.message));
		await page.waitForTimeout(800);
		await check('pet', w, h);
		await page.evaluate(() => PET.close && PET.close()).catch(() => {});
		const closeAll = () => page.evaluate(() => { document.querySelectorAll('.modal, .tcgzoom').forEach(m => m.remove()); }).catch(() => {});
		// signed in (stand-in group): home with Cards / partner / Group, then the group windows
		await page.evaluate(async () => {
			goHome && goHome();
			ACCOUNT.profile = { uid: 'u1', name: 'Bertolomeu the Great', admin: true }; ACCOUNT.db = { collection: () => ({ get: async () => ({ docs: [], forEach() {} }), where: () => ({ get: async () => ({ docs: [] }) }) }), doc: () => ({ get: async () => ({ data: () => null, exists: false }), set: async () => {}, update: async () => {}, onSnapshot: () => () => {} }), runTransaction: async () => false }; ACCOUNT.bypass = () => false;
			GROUP.load = async () => {}; GROUP.loaded = true; GROUP.rooms = [{ code: 'ABCDE', host: 'Blasthero McLongname', hostUid: 'u2', mode: 'fusion', updated: Date.now() }];
			GROUP.players = [{ uid: 'u1', name: 'Bertolomeu the Great', fav: { s: 'crabominable', n: 'Crabominable' }, motto: 'Gotta draft them all, every single one of them', cpu: { hard: { w: 12, l: 3 } }, tcg: { unique: 1234, total: 5678, sets: 3, best: [] } },
				{ uid: 'u2', name: 'Blasthero McLongname', lastSeen: Date.now() - 60000, fav: { s: 'squawkabilly', n: 'Squawkabilly' } }, { uid: 'u3', name: 'Old', lastSeen: Date.now() - 3600e3 }];
			GROUP.results = [{ players: ['u1', 'u2'], names: ['Bertolomeu the Great', 'Blasthero McLongname'], score: [2, 1], winner: 0, status: 'done', updated: Date.now() - 3600e3 }];
			render && render();
		}).catch(e => console.log('group mock', e.message));
		await check('home (signed in)', w, h);
		for (const [label, fn] of [['group', 'GROUP.open()'], ['favorite picker', 'GROUP.openFavPicker()'], ['trainer picker', 'openTrainerPicker()'], ['match history', 'openHistory()'], ['type chart', 'openTypeChart()'], ['account menu', 'openAccountMenu()'], ['admin', 'GROUP.openAdmin()']]) {
			await page.evaluate(f => Promise.race([eval(f), new Promise(r => setTimeout(r, 2500))]), fn).catch(e => console.log(label, e.message.split('\n')[0]));
			await page.waitForTimeout(500);
			await check(label, w, h);
			await closeAll();
		}
		// vs Claudio: his draft screen
		await page.evaluate(() => { goHome && goHome(); }).catch(() => {});
		await page.click('#cpuBtn').catch(() => {});
		await page.waitForTimeout(800);
		await page.evaluate(() => { try { LOCAL.act('start', {}, 0); localRefresh(); } catch (e) {} });
		await page.waitForTimeout(800);
		await check('vs Claudio draft', w, h);
		await page.evaluate(() => { goHome && goHome(); }).catch(() => {});
	}
	await browser.close(); server.close();
	const keys = Object.keys(report);
	for (const k of keys) { console.log(`\n== ${k}`); for (const x of report[k].slice(0, 25)) console.log('  ' + x); if (report[k].length > 25) console.log(`  … ${report[k].length - 25} more`); }
	console.log(keys.length ? `\n${keys.length} screen/size combos with problems` : '\nno layout problems found');
})();
