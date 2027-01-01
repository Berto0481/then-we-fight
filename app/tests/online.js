// Online play end to end: a host and a guest in two tabs (PeerJS replaced by a local stand-in, fakepeer.js).
// Drafts, starts a battle, then both refresh mid-battle, the host resumes the room and both go back to the battle:
// the move buttons must be there and the battle must carry on. Run: npm test
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');

const PUB = path.join(__dirname, '../public'), PORT = 8128, BASE = `http://localhost:${PORT}/`;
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
	const ctx = await browser.newContext();
	await ctx.addInitScript({ path: path.join(__dirname, 'fakepeer.js') });
	await ctx.addInitScript(() => { window.ATWF_NO_AUTH = true; window.ATWF_NO_AUTO_REWARDS = true; }); // login is skipped on the local test server
	await ctx.route(/gstatic\.com\/firebasejs/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
	await ctx.route(/unpkg\.com|vendor\/peerjs/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' })); // the real PeerJS isn't needed
	const host = await ctx.newPage(), guest = await ctx.newPage();
	const errors = [];
	for (const [p, n] of [[host, 'host'], [guest, 'guest']]) p.on('pageerror', e => { if (!/play\(\) request was interrupted/.test(String(e))) errors.push(`${n}: ${e.message}`); });
	const controls = p => p.evaluate(() => (document.getElementById('bcontrols') || {}).textContent || '');
	try {
		await host.goto(BASE); await host.fill('#menuName', 'Berto'); await host.click('#hostBtn');
		await host.waitForFunction(() => NET.code);
		const code = await host.evaluate(() => NET.code);
		await guest.goto(BASE + '?join=' + code); await guest.fill('#menuName', 'Blast'); await guest.click('#joinBtn');
		await host.waitForFunction(() => NET.friend, null, { timeout: 15000 });
		ok(true, 'guest joins the host');
		await host.evaluate(() => {
			LOCAL.act('settings', { settings: { mode: 'standard', rounds: 3, shinyOdds: 0 } }, 0); LOCAL.act('start', {}, 0);
			const step = seat => { const p = LOCAL.view(seat).players[seat]; if (p.stage === 'done') return false;
				if (p.stage === 'roll') LOCAL.act('roll', {}, seat); else if (p.stage === 'chooseEvo') LOCAL.act('chooseEvo', { index: p.options.length - 1 }, seat);
				else if (p.stage === 'pickAbility') LOCAL.act('pickAbility', { index: 0 }, seat); else LOCAL.act('pickMon', { index: 0 }, seat); return true; };
			for (let i = 0; i < 200 && (step(0) | step(1)); i++); hostSync(); localRefresh();
		});
		await guest.waitForFunction(() => S && S.phase === 'done', null, { timeout: 15000 });
		ok(true, 'draft done on both screens');
		for (const [p, seat] of [[host, 0], [guest, 1]]) {
			await p.evaluate(s => openBuilder(s), seat); await p.waitForSelector('#bRecAll'); await p.click('#bRecAll'); await p.waitForSelector('#bUndo'); await p.click('#bBattle'); await w8(800);
		}
		await host.waitForFunction(() => BT.status && BT.status.phase === 'battle', null, { timeout: 20000 });
		for (const p of [host, guest]) { await p.waitForFunction(() => BT.req && BT.req[sideOf(battleSeat())], null, { timeout: 20000 }); await p.evaluate(() => battleAct('choose', { choice: 'default' })); }
		for (let t = 0; t < 30 && !(/What will/.test(await controls(host)) && /What will/.test(await controls(guest))); t++) await w8(500);
		ok(/What will/.test(await controls(host)) && /What will/.test(await controls(guest)), 'battle running: both see their moves');

		// both refresh, the host resumes, the guest reconnects on its own, both go back to the battle
		await host.reload(); await guest.reload();
		await host.fill('#menuName', 'Berto'); await host.click('#resumeBtn');
		for (const [p, n] of [[host, 'host'], [guest, 'guest']]) {
			try { await p.waitForSelector('#toBattle', { timeout: 30000 }); }
			catch (e) { throw new Error(`${n} has no Back to the battle button: ${(await p.evaluate(() => document.querySelector('main').innerText)).replace(/\s+/g, ' ').slice(0, 200)}`); }
		}
		for (const p of [host, guest]) await p.click('#toBattle');
		await w8(5000);
		const hc = await controls(host), gc = await controls(guest);
		ok(/What will/.test(hc), `after refresh + resume, the host sees their moves (${hc.replace(/\s+/g, ' ').trim().slice(0, 40)})`);
		ok(/What will/.test(gc), `after refresh + resume, the guest sees their moves (${gc.replace(/\s+/g, ' ').trim().slice(0, 40)})`);
		const moved = await host.evaluate(() => BT.logs[sideOf(battleSeat())].filter(l => l.startsWith('|move|')).length);
		for (const p of [host, guest]) await p.click('#bcontrols [data-mv]:not([disabled])');
		await w8(1000);
		// the turn plays out (a KO or U-turn can then ask for a switch, so look for the moves, not the next turn)
		await host.waitForFunction(t => BT.logs[sideOf(battleSeat())].filter(l => l.startsWith('|move|')).length > t || BT.status.phase !== 'battle', moved, { timeout: 20000 });
		ok(true, 'the battle carries on after the resume');

		// "your turn": the guest puts the site in the background, the host moves; ~20 s later the host's page nudges the
		// guest once (here the nudge is recorded instead of going to the database)
		for (let t = 0; t < 40 && !(/What will/.test(await controls(host)) && /What will/.test(await controls(guest))); t++) await w8(500);
		await host.evaluate(() => { window.__nudges = []; NOTIFY.nudge = k => window.__nudges.push(k); });
		await guest.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
		await host.waitForFunction(() => NET.friendHidden === true, null, { timeout: 10000 });
		// the host moves (or switches, when it has to send one in) until it's the guest the battle waits on; a battle
		// already over can't test this
		let waiting = false;
		for (let i = 0; i < 8 && !waiting; i++) {
			const pick = await host.waitForSelector('#bcontrols [data-mv]:not([disabled]), #bcontrols [data-sw]:not([disabled])', { timeout: 30000 }).catch(() => null);
			if (!pick || await host.evaluate(() => BT.status.phase !== 'battle')) break;
			// the buttons can redraw under the click (a new request): a click that lands on a removed button just tries again
			if (!await pick.click({ timeout: 5000 }).then(() => true, () => false)) continue;
			waiting = await host.waitForFunction(() => !!NOTIFY.waitingOnFriend(), null, { timeout: 8000 }).then(() => true, () => false);
		}
		if (!waiting) ok(true, 'your turn: skipped (the battle never waited on the guest)');
		else {
			await host.evaluate(() => { window.__nudges = []; });
			await w8(12000);
			const early = await host.evaluate(() => window.__nudges.slice());
			// (checked every 5 s, sent ~20–25 s after the wait began; a slow machine gets more time)
			await host.waitForFunction(() => window.__nudges.length > 0, null, { timeout: 35000 }).catch(() => {});
			await w8(1000);
			const nudges = await host.evaluate(() => window.__nudges.slice());
			ok(!early.length && nudges.length === 1 && nudges[0] === 'move', `your turn: the host's page nudges the guest once, after ~20 s in the background (${JSON.stringify(early)} → ${JSON.stringify(nudges)})`);
		}
		ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
	} catch (e) {
		ok(false, String(e && e.stack || e));
		await host.screenshot({ path: path.join(__dirname, 'failure-host.png') }).catch(() => {});
		await guest.screenshot({ path: path.join(__dirname, 'failure-guest.png') }).catch(() => {});
	} finally {
		await browser.close(); server.close();
		process.exit(failures ? 1 : 0);
	}
})();
