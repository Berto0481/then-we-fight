// Free pace: one player finishes the draft early, builds a team and presses Battle while the other is still drafting.
// Their team builder / "waiting" screen must stay put as the other player keeps drafting. Checked both ways round
// (host finishes first, guest finishes first). Run: npm test
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');

const PUB = path.join(__dirname, '../public'), PORT = 8129, BASE = `http://localhost:${PORT}/`;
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
	const browser = await chromium.launch();
	try {
		for (const early of [0, 1]) {
			const ctx = await browser.newContext();
			await ctx.addInitScript({ path: path.join(__dirname, 'fakepeer.js') });
			await ctx.addInitScript(() => { window.ATWF_NO_AUTH = true; window.ATWF_NO_AUTO_REWARDS = true; });
			await ctx.route(/gstatic\.com\/firebasejs/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
			await ctx.route(/unpkg\.com|vendor\/peerjs/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
			const host = await ctx.newPage(), guest = await ctx.newPage();
			await host.goto(BASE); await host.fill('#menuName', 'Berto'); await host.click('#hostBtn');
			await host.waitForFunction(() => NET.code);
			const code = await host.evaluate(() => NET.code);
			await guest.goto(BASE + '?join=' + code); await guest.fill('#menuName', 'Blast'); await guest.click('#joinBtn');
			await host.waitForFunction(() => NET.friend, null, { timeout: 15000 });
			// both draft on the host (it runs the rules); the early one finishes, the other is left mid-draft
			const draft = (seat, steps) => host.evaluate(([seat, steps]) => {
				const step = s => { const p = LOCAL.view(s).players[s]; if (p.stage === 'done') return false;
					if (p.stage === 'roll') LOCAL.act('roll', {}, s); else if (p.stage === 'chooseEvo') LOCAL.act('chooseEvo', { index: 0 }, s);
					else if (p.stage === 'pickAbility') LOCAL.act('pickAbility', { index: 0 }, s); else LOCAL.act('pickMon', { index: 0 }, s); return true; };
				for (let i = 0; i < steps && step(seat); i++);
				hostSync(); localRefresh();
			}, [seat, steps]);
			await host.evaluate(() => { LOCAL.act('settings', { settings: { mode: 'standard', rounds: 3, shinyOdds: 0 } }, 0); LOCAL.act('start', {}, 0); hostSync(); localRefresh(); });
			await draft(early, 200); await draft(1 - early, 2);
			const me = early ? guest : host, who = early ? 'guest' : 'host';
			await me.waitForFunction(s => S && S.players[s].stage === 'done', early, { timeout: 15000 });
			await me.evaluate(s => openBuilder(s), early); await me.waitForSelector('#bRecAll'); await me.click('#bRecAll'); await me.waitForSelector('#bUndo');
			// the other keeps drafting: the builder must stay open
			await draft(1 - early, 3); await w8(800);
			ok(await me.evaluate(() => document.getElementById('builder').style.display !== 'none'), `${who} finished first: the team builder stays open while the other drafts`);
			await me.click('#bBattle'); await w8(800);
			const waiting = () => me.evaluate(() => (document.querySelector('#battle') || {}).innerText || '');
			ok(/Waiting for/i.test(await waiting()), `${who} pressed Battle: waiting screen`);
			await draft(1 - early, 4); await w8(800);
			ok(/Waiting for/i.test(await waiting()), `${who} stays on the waiting screen while the other drafts`);
			await draft(1 - early, 200); await w8(1000);
			ok(/Waiting for/i.test(await waiting()), `${who} still waiting once the other finishes the draft`);
			await ctx.close();
		}
	} catch (e) {
		ok(false, String(e && e.stack || e));
	} finally {
		await browser.close(); server.close();
		process.exit(failures ? 1 : 0);
	}
})();
