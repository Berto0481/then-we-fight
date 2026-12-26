// Notifications: the 🔔 settings (per-kind switches saved to the account), the screen a tapped notification opens,
// the service worker, and the senders' time and pet rules (app/functions/logic.js).
'use strict';
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const L = require('../functions/logic');

const PORT = 8135, BASE = `http://localhost:${PORT}/`;
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) failures++; };

// ---------- the senders' rules ----------
const H = 3600e3, now = Date.UTC(2026, 11, 16, 12); // 8 a.m. in Puerto Rico
ok(L.local('America/Puerto_Rico', now).hour === 8 && L.local('America/Puerto_Rico', now).day === '2026-12-16', 'local time: 8 a.m. in Puerto Rico');
ok(L.local('Asia/Tokyo', now).day === '2026-12-16' && L.local('Asia/Tokyo', now).hour === 21, 'local time: another time zone');
ok(L.local('Not/AZone', now) === null, 'local time: a bad time zone is skipped');
const pet = { t: now, food: 90, joy: 90, energy: 90, hyg: 90, poops: 0, weight: 20 };
ok(L.petNeed(L.petStep(pet, now + H)) === null, 'pet: fine after an hour');
ok(/hungry/.test(L.petNeed(L.petStep(pet, now + 10 * H))), 'pet: hungry after ten hours alone');
ok(L.petNeed(L.petStep({ ...pet, sleeping: true }, now + 10 * H)) === null, 'pet: a sleeping pet never asks');
ok(L.petStep(pet, now + 100 * H).food >= 30, 'pet: needs stop at the floor');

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
	const page = await browser.newPage({ viewport: { width: 420, height: 860 } });
	await page.addInitScript(() => { window.ATWF_NO_AUTH = true; window.ATWF_NO_AUTO_REWARDS = true; localStorage.setItem('dr-vol-fx', '0'); localStorage.setItem('dr-vol-music', '0'); });
	await page.route(/gstatic\.com\/firebasejs/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
	await page.route(/pages\.dev|pokemonshowdown\.com|pokestats|githubusercontent/, r => r.fulfill({ status: 404, body: '' }));
	const errors = [];
	page.on('pageerror', e => { if (!/play\(\) request was interrupted/.test(String(e))) errors.push(String(e)); });
	try {
		await page.goto(BASE);
		await page.waitForFunction(() => typeof NOTIFY !== 'undefined');
		// a signed-in player with a tiny stand-in for Firestore, and a push service that hands out a token
		await page.evaluate(() => {
			window.DOCS = {};
			const ref = p => ({ get: async () => ({ exists: p in DOCS, data: () => DOCS[p], get: k => (DOCS[p] || {})[k] }), set: async (d, o) => { DOCS[p] = o && o.merge ? { ...(DOCS[p] || {}), ...d } : d; }, delete: async () => { delete DOCS[p]; } });
			ACCOUNT.profile = { uid: 'u1', name: 'Berto' };
			ACCOUNT.db = { doc: ref };
			window.firebase = { messaging: () => ({ getToken: async () => 'tok-123', deleteToken: async () => true, onMessage: () => {} }) };
			NOTIFY.VAPID = 'test-key';
			Object.defineProperty(window, 'Notification', { value: { permission: 'default', requestPermission: async () => { Notification.permission = 'granted'; return 'granted'; } }, configurable: true });
		});
		ok(await page.evaluate(() => NOTIFY.supported()), 'supported with a key and a push service');
		await page.evaluate(() => NOTIFY.dialog());
		await page.waitForSelector('.notifm');
		ok(await page.locator('.notifkind').count() === 5, 'five kinds to switch: trades, messages, packs, partner, your turn');
		ok(await page.locator('#nHere').textContent() === 'Turn on', 'off on this device at first');
		await page.click('#nHere');
		await page.waitForFunction(() => document.querySelector('#nHere') && document.querySelector('#nHere').textContent === 'Turn off here');
		const saved = await page.evaluate(() => ({ prefs: DOCS['members/u1/settings/notify'], push: Object.keys(DOCS).filter(k => k.startsWith('members/u1/push/')).map(k => DOCS[k].token) }));
		ok(saved.prefs && saved.prefs.on === true && typeof saved.prefs.tz === 'string', 'turning on saves "on" and the time zone');
		ok(saved.push.length === 1 && saved.push[0] === 'tok-123', 'this device\'s push token is saved to the account');
		await page.locator('[data-nk="pet"]').uncheck();
		await page.waitForFunction(() => (DOCS['members/u1/settings/notify'] || {}).pet === false);
		ok(true, 'a switch saves at once (partner Pokémon off)');
		await page.click('#nHere');
		await page.waitForFunction(() => document.querySelector('#nHere').textContent === 'Turn on');
		ok(await page.evaluate(() => !Object.keys(DOCS).some(k => k.startsWith('members/u1/push/'))), 'turning it off here forgets this device');
		await page.click('#nClose');
		// a tapped notification opens the right screen
		const opened = await page.evaluate(async () => {
			const got = [];
			TCG.open = t => got.push('tcg:' + t);
			CHAT.openWith = u => got.push('chat:' + u);
			for (const h of ['trades', 'packs', 'chat-u2']) { history.replaceState(null, '', '#' + h); NOTIFY.route(); await new Promise(r => setTimeout(r, 700)); }
			return { got, hash: location.hash };
		});
		ok(opened.got.join() === 'tcg:trades,tcg:packs,chat:u2', `a tap opens trades, packs and a chat (${opened.got.join()})`);
		ok(opened.hash === '', 'and the link is tidied up');
		// the service worker loads and handles taps
		const sw = fs.readFileSync(path.join(PUB, 'sw.js'), 'utf8');
		ok(/onBackgroundMessage/.test(sw) && /notificationclick/.test(sw) && /firebase-messaging-compat/.test(sw), 'service worker shows notifications and opens the site on a tap');
		ok(!errors.length, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
	} catch (e) { ok(false, 'notify test: ' + e.message); }
	await browser.close(); server.close();
	console.log(failures ? `\n${failures} failed` : '\nall notification checks passed');
	process.exit(failures ? 1 : 0);
})();
