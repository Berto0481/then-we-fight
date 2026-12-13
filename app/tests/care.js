// The update-ready bar, problem reports (with what was on screen) and automatic error reports, and the
// one-time "What's new" note. Uses a stand-in for the database.
'use strict';
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 8130, BASE = `http://localhost:${PORT}/`;
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) failures++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
	const PUB = path.join(__dirname, '../public');
	const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };
	let latest = 'build-a';
	const server = http.createServer((req, res) => {
		const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
		if (rel === 'version.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(`window.ATWF_LATEST = '${latest}';`); }
		const file = path.join(PUB, rel);
		if (!file.startsWith(PUB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
		res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
		fs.createReadStream(file).pipe(res);
	}).listen(PORT);
	const browser = await chromium.launch();
	const errors = [];
	try {
		const page = await browser.newPage();
		await page.addInitScript(() => { window.ATWF_NO_AUTH = true; window.ATWF_NO_AUTO_REWARDS = true; });
		await page.route(/gstatic\.com\/firebasejs/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
		await page.route(/pages\.dev|pokemonshowdown\.com|pokestats|githubusercontent|pokemontcg\.io|scrydex/, r => r.fulfill({ status: 404, body: '' }));
		page.on('pageerror', e => errors.push(String(e)));
		await page.goto(BASE);
		await page.waitForFunction(() => typeof CARE !== 'undefined' && typeof ACCOUNT !== 'undefined');
		await page.evaluate(() => {
			window.__sent = [];
			window.firebase = { firestore: { FieldValue: { serverTimestamp: () => 'TS' } } };
			ACCOUNT.db = { collection: name => ({ add: async d => { window.__sent.push({ ...d, col: name }); return { id: 'r' + window.__sent.length }; } }) };
			ACCOUNT.user = { providerData: [] };
			ACCOUNT.profile = { uid: 'u1', username: 'ash', name: 'Ash', created: Date.now() - 30 * 864e5 };
		});

		// 1. update bar
		await page.evaluate(() => { CARE.BUILD = 'build-a'; });
		await page.evaluate(() => CARE.check());
		ok(!(await page.$('#updBar')), 'no bar while this page is the newest version');
		latest = 'build-b';
		await page.evaluate(() => CARE.check());
		ok(!!(await page.$('#updBar')), 'a newer version live: the "Update ready" bar shows');
		ok(/Refresh to get/.test(await page.textContent('#updBar')), 'it says to refresh');
		await page.click('#updLater');
		ok(!(await page.$('#updBar')), '"Later" hides it');
		// coming back to the window (focus, as in the installed app) checks again once it's not snoozed
		await page.evaluate(() => { CARE.snoozed = 0; CARE.lastCheck = 0; window.dispatchEvent(new Event('focus')); });
		await page.waitForTimeout(300);
		ok(!!(await page.$('#updBar')), 'coming back to the window checks for an update');
		await page.click('#updLater');
		ok(await page.evaluate(() => CARE.NEWS_KEY) === 'dr-news-seen', 'the live site uses the shared "seen" note (the preview link keeps its own)');

		// 2. reports
		await page.evaluate(() => { CARE.errors = []; CARE.sentKeys.clear(); CARE.autoSent = 0; });
		await page.evaluate(() => setTimeout(() => { throw new Error('Boom in the draft'); }, 0));
		await sleep(200);
		let sent = await page.evaluate(() => window.__sent);
		ok(sent.length === 1 && sent[0].col === 'reports' && sent[0].kind === 'error' && /Boom/.test(sent[0].text), 'a page error is sent on its own');
		await page.evaluate(() => setTimeout(() => { throw new Error('Boom in the draft'); }, 0));
		await sleep(200);
		ok((await page.evaluate(() => window.__sent.length)) === 1, 'the same error isn\'t sent twice');
		await page.evaluate(() => { for (let i = 0; i < 6; i++) setTimeout(() => { throw new Error('Other ' + i); }, 0); });
		await sleep(300);
		ok((await page.evaluate(() => window.__sent.length)) === 3, 'at most 3 error reports per visit');
		await page.evaluate(() => { window.__sent = []; MODE = 'test'; });
		await page.evaluate(() => CARE.reportDialog());
		await page.fill('#repForm textarea', 'Poison Puppeteer had no reroll');
		await page.click('#repForm [type=submit]');
		await page.waitForFunction(() => window.__sent.length === 1);
		sent = await page.evaluate(() => window.__sent[0]);
		const ctx = JSON.parse(sent.ctx);
		ok(sent.kind === 'report' && sent.text === 'Poison Puppeteer had no reroll' && sent.uid === 'u1' && sent.at === 'TS', 'a report is sent with the note');
		ok(ctx.mode === 'test' && ctx.v && ctx.screen && JSON.parse(sent.errors).length >= 3, 'with what was on screen and the recent errors');
		ok(sent.ctx.length <= 6000 && sent.errors.length <= 4000, 'within the size limits');
		ok(/Report a problem/.test(await page.evaluate(() => accountSectionHTML())), 'the profile has "Report a problem"');

		const adm = await page.evaluate(() => {
			ACCOUNT.profile.admin = true; GROUP.players = [{ uid: 'u1', name: 'Ash' }];
			GROUP.admin = { tab: 'reports', data: { members: [], invite: '', results: [], rooms: [], reports: [
				{ id: 'r1', uid: 'u1', name: 'Ash', kind: 'report', text: 'No <b>reroll</b>', at: { toDate: () => new Date() }, v: 'build-a', ctx: '{"mode":"host"}', errors: '[]' },
				{ id: 'r2', uid: 'u1', name: 'Ash', kind: 'error', text: 'Boom', at: null, v: 'build-a', ctx: '{}', errors: '[]', done: true }] } };
			const box = document.createElement('div'); box.innerHTML = '<div class="admincard"></div>'; document.body.appendChild(box); GROUP.drawAdmin(box);
			const r = { tab: box.querySelector('[data-atab="reports"]').textContent, items: box.querySelectorAll('.arep').length, done: box.querySelectorAll('.arep.done').length,
				escaped: !box.querySelector('.arep b b') && box.textContent.includes('No <b>reroll</b>'), btns: box.querySelectorAll('[data-arepdone]').length };
			box.remove(); return r;
		});
		ok(adm.tab === 'Reports (1)' && adm.items === 2 && adm.done === 1 && adm.btns === 1 && adm.escaped, `admin Reports tab: new count, handled ones dimmed, text escaped (${JSON.stringify(adm)})`);

		// 3. what's new
		await page.evaluate(() => { MODE = 'menu'; localStorage.removeItem('dr-news-seen'); document.querySelectorAll('.modal').forEach(m => m.remove()); CARE.afterSignIn(); });
		await page.waitForSelector('.newsm', { timeout: 4000 });
		ok(/What's new/.test(await page.textContent('.newsm')) && /Change your name/.test(await page.textContent('.newsm')), "after an update, What's new shows");
		await page.click('#newsOk');
		await page.evaluate(() => CARE.afterSignIn());
		await sleep(1600);
		ok(!(await page.$('.newsm')), 'only once');
		await page.evaluate(() => { localStorage.removeItem('dr-news-seen'); ACCOUNT.profile.created = Date.now() - 3600e3; CARE.afterSignIn(); });
		await sleep(1600);
		ok(!(await page.$('.newsm')) && (await page.evaluate(() => localStorage.getItem('dr-news-seen'))) === (await page.evaluate(() => CARE.NEWS[0].id)), 'brand-new players skip it');
		await page.evaluate(() => CARE.newsDialog(true));
		ok(!!(await page.$('.newsm')), 'the profile button can open it any time');
		const own = errors.filter(e => !/Boom in the draft|Other \d/.test(e));
		ok(!own.length, 'no other page errors' + (own.length ? ': ' + own.slice(0, 3).join(' | ') : ''));
	} catch (e) { ok(false, 'crashed: ' + e.message); }
	await browser.close(); server.close();
	console.log(failures ? `\n${failures} failed` : '\nall passed');
	process.exit(failures ? 1 : 0);
})();
