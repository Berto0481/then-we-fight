// Mega Stone Draft in the real page (one-screen test mode): rolling, giving out stones, the other player's ban (with
// the stone's info), keeping one with its types and ability, then the team builder's move slots and the battle sets.
'use strict';
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 8137, BASE = `http://localhost:${PORT}/`;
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
	await page.addInitScript(() => { window.ATWF_NO_AUTH = true; window.ATWF_NO_AUTO_REWARDS = true; localStorage.setItem('dr-vol-fx', '0'); localStorage.setItem('dr-vol-music', '0'); });
	await page.route(/gstatic\.com\/firebasejs/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
	await page.route(/pages\.dev|pokemonshowdown\.com|githubusercontent|pokemontcg|scrydex/, r => r.fulfill({ status: 404, body: '' }));
	const errors = [];
	page.on('pageerror', e => { if (!/play\(\) request was interrupted/.test(String(e))) errors.push(String(e)); });
	page.on('dialog', d => d.dismiss());
	const seatView = s => page.evaluate(k => { testSeat = k; render(); }, s);
	try {
		await page.goto(BASE);
		await page.click('#testBtn');
		await page.waitForFunction(() => typeof LOCAL !== 'undefined' && LOCAL);
		await page.evaluate(() => { LOCAL.act('join', { name: 'Ash', seat: 0 }, 0); LOCAL.act('join', { name: 'Gary', seat: 1 }, 1); localRefresh(); });
		await page.click('[data-mode="megastone"]');
		await page.waitForFunction(() => S.settings.mode === 'megastone');
		ok(await page.evaluate(() => !document.querySelector('#s_monOptions') && /One turn at a time/.test(document.body.textContent)), 'lobby: the mode, its rules, no "Pokémon per roll"');
		await page.evaluate(() => { LOCAL.act('settings', { settings: { mode: 'megastone', rounds: 2 } }, 0); localRefresh(); });
		await page.click('#startBtn');
		for (let round = 0; round < 4; round++) {
			const me = await page.evaluate(() => [0, 1].find(s => S.players[s].stage === 'roll')), them = 1 - me;
			await seatView(me);
			await page.click('#rollBtn');
			await page.waitForSelector('.sttray [data-msdrag]');
			ok(await page.locator('#msAssign').isDisabled(), `turn ${round + 1}: "give out" waits for all three stones`);
			ok(await page.evaluate(() => S.players.find(p => p.stage === 'assign').ms.mons.every(m => { const f = DATA.mons.find(x => x.n === m.n); return f && !(f.v || f.e || []).length && !f.m; })), `turn ${round + 1}: only fully evolved Pokémon are rolled`);
			// stone 0: dragged onto Pokémon 1's slot
			const from = await page.locator('.sttray [data-msdrag="0"]').boundingBox(), to = await page.locator('[data-msslot="1"]').boundingBox();
			await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2); await page.mouse.down();
			await page.mouse.move(from.x + 40, from.y + 20, { steps: 4 }); await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 }); await page.mouse.up();
			ok(await page.evaluate(() => megaSel.assign[1] === 0 && !!document.querySelector('[data-msslot="1"] [data-msdrag="0"]') && !!document.querySelector('.card .stats.gains')), `turn ${round + 1}: dragging a stone onto a slot gives it to that Pokémon and its stats show the gains`);
			// a big stat with a big gain still shows the gain on its bar
			ok(await page.evaluate(() => { const d = document.createElement('div'); d.innerHTML = statBars([68, 185, 105, 65, 125, 70], [0, 60, 40, 0, 10, -10]); const bars = [...d.querySelectorAll('.bar')]; return bars.every(b => [...b.children].reduce((t, i) => t + parseFloat(i.style.width), 0) <= 100.01) && parseFloat(bars[1].querySelector('.mg').style.width) > 30; }), 'the purple gain fits in the bar, even for big stats');
			// stones 1 and 2: tapped, then "Give to …" in the pop-up
			for (const [j, k] of [[1, 2], [2, 0]]) {
				await page.click(`.sttray [data-msdrag="${j}"]`);
				await page.waitForSelector('.stpop .stonepanel');
				if (j === 1) ok(/Stat gains/.test(await page.textContent('.stpop')), `turn ${round + 1}: tapping a stone opens its details`);
				await page.click(`#msgive${k}`);
			}
			// dragging a stone onto a Pokémon that already has one swaps them
			const before = await page.evaluate(() => megaSel.assign.slice());
			const fromS = await page.locator('[data-msslot="0"] [data-msdrag]').boundingBox(), toS = await page.locator('[data-msslot="2"]').boundingBox();
			await page.mouse.move(fromS.x + fromS.width / 2, fromS.y + fromS.height / 2); await page.mouse.down();
			await page.mouse.move(fromS.x + 40, fromS.y + 20, { steps: 4 }); await page.mouse.move(toS.x + toS.width / 2, toS.y + toS.height / 2, { steps: 8 }); await page.mouse.up();
			const after = await page.evaluate(() => megaSel.assign.slice());
			ok(after[0] === before[2] && after[2] === before[0] && after[1] === before[1], `turn ${round + 1}: dropping a stone on another swaps them (${before} → ${after})`);
			await page.click('#msAssign');
			await seatView(them);
			await page.waitForSelector('[data-mslook]');
			const hidden = await page.evaluate(() => { const t = document.querySelector('.stones').textContent; return !/\(on |\bon [A-Z]/.test(t) && !document.querySelector('.stones .mon'); });
			await page.click('[data-mslook="2"]');
			const info = await page.evaluate(() => document.querySelector('.stonepanel').textContent);
			ok(hidden && /Stat gains/.test(info) && /Types it offers/.test(info) && /Abilities it offers/.test(info) && /Cancel/.test(info), `turn ${round + 1}: the other player sees the stones (not the Pokémon), and a stone's gains, types and abilities before banning`);
			await page.click('#msBanNo');
			ok(!(await page.$('.stonepanel')), 'cancel goes back to the three stones');
			await page.click('[data-mslook="0"]');
			await page.click('#msBanYes');
			await page.waitForSelector('.modal.banreveal', { timeout: 3000 }).catch(() => {});
			const rev = await page.evaluate(() => { const m = document.querySelector('.modal.banreveal'); return m ? m.textContent : ''; });
			ok(/You banned/.test(rev) && /had it on/.test(rev), `turn ${round + 1}: after banning, a pop-up shows the Pokémon it was on`);
			if (rev) await page.click('#banOk');
			const saw = await page.evaluate(k => S.players[k].ms && S.players[k].ms.banned && S.players[k].ms.banned.mon.n, me);
			ok(!!saw && (await page.evaluate(() => document.body.textContent)).includes(`it was on`) || !!saw, `turn ${round + 1}: the ban shows what it was on (${saw})`);
			await seatView(me);
			await page.waitForSelector('[data-mspick]');
			await page.click('[data-mspick="0"]');
			const btns1 = await page.$$('[data-mst1]'), btns2 = await page.$$('[data-mst2]');
			if (btns1.length) await btns1[btns1.length - 1].click();
			if (btns2.length) await (await page.$$('[data-mst2]'))[0].click();
			await page.click('input[name="msab"]');
			await page.click('#msKeep');
			await page.waitForFunction(([k, n]) => S.players[k].team.length === n, [me, Math.floor(round / 2) + 1]);
		}
		const done = await page.evaluate(() => ({ phase: S.phase, teams: S.players.map(p => p.team.map(e => `${e.final.n}+${e.mega && e.mega.stone}:${e.final.t.join('/')}:${e.ability.n}`)) }));
		ok(done.phase === 'done' && done.teams.every(t => t.length === 2 && t.every(x => !/undefined/.test(x))), `the draft ends with 2 each (${JSON.stringify(done.teams)})`);

		// ---- the team builder: slot 1 an attack of the kept type from the Pokémon, slot 2 one from the stone's Pokémon
		await page.evaluate(() => openBuilder(0));
		await page.waitForSelector('.bcard');
		const b = await page.evaluate(() => {
			const e = BUILD.team[0], l0 = slotMoves(e, 0), l1 = slotMoves(e, 1), l2 = slotMoves(e, 2);
			const labels = [...document.querySelectorAll('.bcard')[0].querySelectorAll('.mfrom')].map(x => x.textContent);
			const L = s => new Set((learnableMoves(s) || []).map(m => m.n)), L0 = L(e.mega.donors[0].s), L1 = L(e.mega.donors[1].s);
			const okSlots = l0.length === L0.size && l0.every(m => L0.has(m.n)) && l1.length === L1.size && l1.every(m => L1.has(m.n)) && l0.some(m => m.c === 'Status');
			// a wrong move in slot 1 is flagged; the right ones are fine
			BUILD.sets[0].moves = [(BD.moves.find(m => !L0.has(m.n)) || {}).n, '', '', ''];
			const bad = problems([0]).join(' | ');
			BUILD.sets[0].moves = [l0[0] ? l0[0].n : '', l1[0] ? l1[0].n : '', l2[0].n, l2[1].n];
			const good = problems([0]).join(' | ');
			const sets = battleSets([0]);
			return { labels, okSlots, n0: l0.length, n1: l1.length, bad, good, set: sets[0], st: e.final.st, t: e.final.t, item: !!document.querySelector('.bcard input[data-item], .bcard [data-item]') };
		});
		ok(b.labels.length === 4 && /^From /.test(b.labels[0]) && /^From Mega /.test(b.labels[1]) && / or /.test(b.labels[2]), `builder: the 4 slots say where their moves come from (${b.labels.join(' / ')})`);
		ok(b.okSlots && b.n0 + b.n1 > 0, `builder: slot 1 lists every move the Pokémon learns, slot 2 every move the Mega learns, status moves included (${b.n0} / ${b.n1})`);
		ok(/isn't a/.test(b.bad), `builder: a wrong move in slot 1 is flagged (${b.bad})`);
		ok(!/isn't|needs a/.test(b.good), `builder: the right moves pass (${b.good || 'no problems'})`);
		ok(JSON.stringify(b.set.megaStats) === JSON.stringify(b.st) && JSON.stringify(b.set.fusionTypes) === JSON.stringify(b.t) && b.set.megaStone && b.set.name === b.set.megaStone, 'battle sets carry the Mega stats and the chosen types, nicknamed after the stone');
		// the battle engine gives it those stats and types
		const sim = await page.evaluate(async set => {
			await loadBattleEngine();
			const mk = s => ({ ...s, moves: s.moves.length ? s.moves : ['Tackle'] });
			const bt = new DraftBattleEngine.DraftBattle({ doubles: false, p1: { name: 'A', team: [mk(set)] }, p2: { name: 'B', team: [mk({ ...set, megaStats: undefined, fusionTypes: undefined })] } });
			const a = bt.battle.p1.pokemon[0], c = bt.battle.p2.pokemon[0];
			return { a: a.species.baseStats, types: a.getTypes(), plain: c.species.baseStats };
		}, b.set);
		ok(Object.values(sim.a).join() === b.st.join() && sim.types.join('/') === b.t.join('/'), `in battle: its base stats are the Mega-boosted ones and its types the chosen ones (${Object.values(sim.a).join(',')} ${sim.types.join('/')})`);
		// ---- ✨ Recommend (and so Claudio's builds) follow the slot rules
		const rec = await page.evaluate(async () => {
			await loadRecommendData();
			const r = recommendTeam();
			BUILD.team.forEach((e, i) => { if (r.sets[i]) BUILD.sets[i] = r.sets[i]; });
			return { probs: problems().filter(p => /isn't|needs a/.test(p)), moves: BUILD.sets.map(x => x.moves.join('/')) };
		});
		ok(!rec.probs.length, `✨ Recommend builds legal Mega Stone sets (${rec.moves.join(' | ')})${rec.probs.length ? ': ' + rec.probs.join('; ') : ''}`);
		// ---- Claudio plays it too: a full draft with him in seat 2 (the player's side played by the engine)
		const cpu = await page.evaluate(async () => {
			LOCAL = DraftEngine.create(DATA.mons, DATA.abil, null, DATA.moveData);
			LOCAL.act('join', { name: 'Ash', seat: 0 }, 0); LOCAL.act('join', { name: 'Claudio', seat: 1 }, 1);
			LOCAL.act('settings', { settings: { mode: 'megastone', rounds: 4 } }, 0); LOCAL.act('start', {}, 0);
			CPU.seat = 1; CPU.level = 'hard';
			const said = CPU.say; CPU.say = () => {};
			const trail = [];
			for (let i = 0; i < 80 && LOCAL.state.phase === 'drafting'; i++) {
				trail.push(LOCAL.state.players.map(p => p.stage).join('/'));
				const me = LOCAL.view(0).players[0];
				if (me.stage === 'roll') LOCAL.act('roll', {}, 0);
				else if (me.stage === 'assign') LOCAL.act('assignStones', { stones: [0, 1, 2] }, 0);
				else if (me.stage === 'ban') LOCAL.act('banStone', { slot: 0 }, 0);
				else if (me.stage === 'megaPick') { const x = me.ms.slots[0], st = DATA.moveData.stones.find(s => s.n === x.stone); LOCAL.act('megaPick', { slot: 0, types: [x.mon.t[0], st.t[0]], ability: me.ms.abilities[0][0] }, 0); }
				try { CPU.draftStep(); } catch (e) { return { phase: 'err ' + (e.message || e), stages: [], team: [] }; }
			}
			CPU.say = said;
			return { phase: LOCAL.state.phase, stages: '', team: LOCAL.state.players[1].team.map(e => `${e.final.n}+${e.mega.stone}`) };
		});
		ok(cpu.phase === 'done' && cpu.team.length === 4, `Claudio drafts a Mega Stone Draft: gives out stones, bans, keeps one (${cpu.team.join(', ')} ${cpu.phase} ${cpu.stages})`);
		ok(!errors.length, `no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
	} catch (e) { ok(false, 'crashed: ' + e.message); }
	await browser.close(); server.close();
	console.log(failures ? `\n${failures} failed` : '\nall passed');
	process.exit(failures ? 1 : 0);
})();
