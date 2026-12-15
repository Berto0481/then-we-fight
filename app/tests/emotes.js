// Battle emotes: the 💬 panel, your partner's face in the bubble, the cooldown, Claudio's answers (with MissingNo's
// face, depending on his difficulty), hiding the other side's emotes, emotes arriving from the other player, and junk
// from the network being ignored.
'use strict';
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 8133, BASE = `http://localhost:${PORT}/`;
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
	const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
	await page.addInitScript(() => { window.ATWF_NO_AUTH = true; window.ATWF_NO_AUTO_REWARDS = true; localStorage.setItem('dr-vol-fx', '0'); localStorage.setItem('dr-vol-music', '0'); });
	await page.route(/gstatic\.com\/firebasejs/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
	await page.route(/pokemonshowdown\.com|pokestats|githubusercontent/, r => r.fulfill({ status: 404, body: '' }));
	await page.route(/pages\.dev/, r => {
		const u = new URL(r.request().url());
		if (u.hostname !== 'atwf-pet.pages.dev') return r.fulfill({ status: 404, body: '' });
		const f = path.join(__dirname, 'fixtures/pet', u.pathname.slice(1));
		if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
		r.fulfill({ status: 200, contentType: f.endsWith('.json') ? 'application/json' : 'image/png', body: fs.readFileSync(f) });
	});
	const errors = [];
	page.on('pageerror', e => { if (!/play\(\) request was interrupted/.test(String(e))) errors.push(String(e)); });
	page.on('dialog', d => d.dismiss());
	try {
		await page.goto(BASE);
		await page.waitForFunction(() => typeof CPU !== 'undefined' && typeof EMOTE !== 'undefined');
		// a quick match vs Claudio (Normal), into the battle screen
		const start = await page.evaluate(async () => {
			const sleep = ms => new Promise(r => setTimeout(r, ms));
			HOME.fav = () => ({ s: 'zeraora', shiny: false }); // your partner Pokémon
			CPU.fast = true; CPU.setLevel('normal'); localStorage.setItem('dr-cpu-talk', '1');
			await CPU.start('Ash');
			LOCAL.act('settings', { settings: { mode: 'standard', rounds: 7, format: 'singles', shinyOdds: 0, showPicks: false } }, 0); localRefresh();
			LOCAL.act('start', {}, 0); localRefresh();
			for (let i = 0; i < 400; i++) {
				const p = LOCAL.view(0).players[0];
				if (p.stage === 'done' && LOCAL.state.phase === 'done') break;
				const a = (t, d = {}) => { try { LOCAL.act(t, d, 0); localRefresh(); } catch (e) {} };
				if (p.stage === 'roll') a('roll'); else if (p.stage === 'pickMon') a('pickMon', { index: 0 }); else if (p.stage === 'chooseEvo') a('chooseEvo', { index: p.options.length - 1 });
				else if (p.stage === 'pickAbility') a('pickAbility', { index: 0, slot: p.team.findIndex(e => !e.ability) });
				await sleep(5);
			}
			for (let i = 0; i < 400 && !CPU.sets; i++) await sleep(25);
			await openBuilder(0);
			const rec = recommendTeam(); BUILD.sets = BUILD.team.map((e, i) => rec.sets[i] || BUILD.sets[i]);
			const p = BUILD.team.map((e, i) => i).slice(0, 6);
			const err = await hbAction(0, 'ready', { team: battleSets(p), picks: p, avatar: null });
			if (err) return err;
			openBattle();
			for (let i = 0; i < 200 && !(BT.status && BT.status.phase === 'battle'); i++) await sleep(25);
			return BT.status && BT.status.phase;
		});
		ok(start === 'battle', `a battle vs Claudio is on (${start})`);
		await page.waitForSelector('#emBtn', { timeout: 10000 });
		const spot = await page.evaluate(() => {
			const v = document.getElementById('bview'), f = v.contentDocument && v.contentDocument.querySelector('.battle');
			const vr = v.getBoundingClientRect(), sc = vr.width / v.offsetWidth, fr = f.getBoundingClientRect(), b = document.getElementById('emBtn').getBoundingClientRect();
			const fieldRight = vr.left + fr.right * sc, fieldBottom = vr.top + fr.bottom * sc;
			if (fr.width < 200) return { inField: true, skipped: 'the battle viewer did not load here' };
			return { inField: b.right <= fieldRight + 1 && b.right > fieldRight - 70 && b.bottom <= fieldBottom + 1 && b.bottom > fieldBottom - 70, b: [Math.round(b.right), Math.round(b.bottom)], f: [Math.round(fieldRight), Math.round(fieldBottom)] };
		});
		ok(spot.inField, `💬 sits in the battle field's bottom-right corner, not over the turn log (${JSON.stringify(spot)})`);
		await page.click('#emBtn');
		const panel = await page.evaluate(() => ({ shown: !document.getElementById('emPanel').hidden, n: document.querySelectorAll('#emPanel [data-em]').length }));
		ok(panel.shown && panel.n === 16, `💬 opens the emote panel (${panel.n} emotes)`);
		await page.click('[data-em="gg"]');
		await page.waitForTimeout(600);
		const mine = await page.evaluate(() => { const b = document.getElementById('emSayN'); const f = b && b.querySelector('.emface'); return { on: !!b && b.classList.contains('on'), text: b && b.textContent, face: f && f.style.backgroundImage, pos: f && f.style.backgroundPosition, closed: document.getElementById('emPanel').hidden }; });
		ok(mine.on && /GG/.test(mine.text) && /face\/zeraora\.png/.test(mine.face) && mine.pos === '-320px 0px' && mine.closed,
			`your emote shows by your trainer with your partner's face, "Inspired" for GG (${JSON.stringify(mine)})`);
		// cooldown: a second one right away is ignored
		await page.evaluate(() => { document.getElementById('emPanel').hidden = false; });
		await page.click('[data-em="nice"]');
		await page.waitForTimeout(200);
		ok(await page.evaluate(() => /GG/.test(document.getElementById('emSayN').textContent)), 'a second emote within a few seconds is ignored (cooldown)');
		// Claudio answers, in character for Normal, with MissingNo pulling a face
		await page.waitForTimeout(2200);
		const his = await page.evaluate(() => { const b = document.getElementById('cpuSay'); const f = b && b.querySelector('.emface'); return { text: b && b.textContent, on: b && b.classList.contains('on'), face: f && f.getAttribute('src'), lines: CPU.EMOTE_REPLY.gg.normal }; });
		ok(his.on && his.lines.some(l => his.text.includes(l)) && /missingno/.test(his.face || ''), `Claudio answers GG in character, with his MissingNo ("${(his.text || '').replace('Claudio', '')}")`);
		// his Hard replies are different
		const hard = await page.evaluate(() => CPU.EMOTE_REPLY.lucky.hard.join() !== CPU.EMOTE_REPLY.lucky.easy.join());
		ok(hard, 'his answers depend on his difficulty');
		// hiding the other side's emotes: Claudio's answer doesn't show
		const muted = await page.evaluate(async () => {
			const sleep = ms => new Promise(r => setTimeout(r, ms));
			localStorage.setItem('dr-emote-mute', '1');
			document.getElementById('cpuSay').classList.remove('on');
			EMOTE.last = 0; CPU.lastEmoteReply = 0; EMOTE.send('lol');
			await sleep(2200);
			const shown = document.getElementById('cpuSay').classList.contains('on');
			EMOTE.got(1, { e: 'lucky', fav: { s: 'zeraora' } }); await sleep(300);
			const theirs = document.getElementById('emSayF');
			localStorage.setItem('dr-emote-mute', '0');
			return { shown, theirs: !!(theirs && theirs.classList.contains('on')), mine: /😂/.test(document.getElementById('emSayN').textContent) };
		});
		ok(!muted.shown && !muted.theirs && muted.mine, `🔇 hides the other side's emotes (and his answers), not yours (${JSON.stringify(muted)})`);
		// from the other player (over the network): shows by their trainer; junk is ignored
		const net = await page.evaluate(async () => {
			const sleep = ms => new Promise(r => setTimeout(r, ms));
			EMOTE.got(1, { e: 'crit', fav: { s: 'zeraora', shiny: true } }); await sleep(300);
			const b = document.getElementById('emSayF'), f = b.querySelector('.emface');
			const r = { on: b.classList.contains('on'), text: b.textContent, pos: f && f.style.backgroundPosition, theirs: b.classList.contains('theirs') };
			EMOTE.got(1, { e: '<img src=x onerror=alert(1)>', fav: { s: 'zeraora' } });
			EMOTE.got(7, { e: 'gg' });
			r.badFav = EMOTE.cleanFav({ s: '../../x"' }) === null && EMOTE.cleanFav({ s: 'zeraora', shiny: 'yes' }).shiny === true;
			await sleep(100); r.stillCrit = /Crit/.test(document.getElementById('emSayF').textContent);
			return r;
		});
		ok(net.on && net.theirs && /Crit\?! Really\?/.test(net.text) && net.pos === '-160px -40px', `the other player's emote shows by their trainer, shiny face "Surprised" (${JSON.stringify(net)})`);
		ok(net.badFav && net.stillCrit, 'unknown emotes, seats and Pokémon ids from the network are ignored');
		// a Pokémon without portraits: the emote still shows, without a face
		const noFace = await page.evaluate(async () => { EMOTE.got(1, { e: 'gg', fav: { s: 'notapokemon' } }); await new Promise(r => setTimeout(r, 300)); const b = document.getElementById('emSayF'); return /GG/.test(b.textContent) && !b.querySelector('.emface'); });
		ok(noFace, 'a partner without portraits: the emote shows without a face');
		// in battle he waits for the animation: a line about something the screen hasn't shown yet waits
		const wait = await page.evaluate(async () => {
			const sleep = ms => new Promise(r => setTimeout(r, ms));
			localStorage.setItem('dr-emote-mute', '0');
			const b = document.getElementById('cpuSay'); b.classList.remove('on');
			BT.view.idle = false; BT.view.plain = false; CPU.lastSay = 0; CPU.said.clear(); CPU.spokeAt = 0;
			CPU.say('critMine', {}, true);
			await sleep(800); const early = b.classList.contains('on');
			BT.view.sent = (BT.logs[viewSide()] || []).length; BT.view.idle = true; // the animation caught up
			await sleep(700); const after = b.classList.contains('on');
			return { early, after };
		});
		ok(!wait.early && wait.after, `in battle Claudio waits until the animation has shown what he's talking about (${JSON.stringify(wait)})`);
		// the bubbles stay on screen
		const inView = await page.evaluate(() => ['emSayN', 'emSayF', 'cpuSay'].map(id => document.getElementById(id)).filter(Boolean).every(b => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1; }));
		ok(inView, 'the bubbles stay inside the screen');
		ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
	} catch (e) { ok(false, 'crashed: ' + e.message); }
	await browser.close(); server.close();
	console.log(failures ? `\n${failures} failed` : '\nall passed');
	process.exit(failures ? 1 : 0);
})();
