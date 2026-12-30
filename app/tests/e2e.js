// End-to-end: the real page in a headless browser, in one-screen test mode.
// Drafts a team, builds it (paste import, spread presets, backup codes), then battles a few turns with
// damage calcs in the move tooltips. Run: npm test (needs `npx playwright install chromium` once).
'use strict';
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 8123, BASE = `http://localhost:${PORT}/`;
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) failures++; };

(async () => {
	// serve public/ as plain files, like GitHub Pages does (server.js would switch the page to its own server mode)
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
	const page = await browser.newPage();
	await page.addInitScript(() => { window.ATWF_NO_AUTH = true; window.ATWF_NO_AUTO_REWARDS = true; }); // login is skipped on the local test server
	await page.route(/gstatic\.com\/firebasejs/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
	const errors = [];
	page.on('pageerror', e => { if (!/play\(\) request was interrupted/.test(String(e))) errors.push(String(e) + ' @ ' + String(e.stack || '').split('\n').slice(1, 4).join(' <')); }); // Showdown's sounds being cut short is harmless
	page.on('dialog', d => d.dismiss());
	try {
		await page.goto(BASE);
		await page.click('#testBtn');
		await page.waitForFunction(() => typeof LOCAL !== 'undefined' && LOCAL);

		// ---- draft: 7 Pokémon each, Standard Draft, through the engine the page uses
		await page.evaluate(() => {
			LOCAL.act('join', { name: 'Ash', seat: 0 }, 0);
			LOCAL.act('join', { name: 'Gary', seat: 1 }, 1);
			LOCAL.act('settings', { settings: { mode: 'standard', rounds: 7, shinyOdds: 0 } }, 0);
			LOCAL.act('start', {}, 0);
			const step = seat => {
				const p = LOCAL.view(seat).players[seat];
				if (p.stage === 'done') return false;
				if (p.stage === 'roll') LOCAL.act('roll', {}, seat);
				else if (p.stage === 'chooseEvo') LOCAL.act('chooseEvo', { index: p.options.length - 1 }, seat);
				else if (p.stage === 'pickAbility') LOCAL.act('pickAbility', { index: 0 }, seat);
				else LOCAL.act('pickMon', { index: 0 }, seat);
				return true;
			};
			for (let i = 0; i < 200 && (step(0) | step(1)); i++);
			localRefresh();
		});
		ok(await page.evaluate(() => S.phase === 'done'), 'draft finishes');

		// ---- builder: import a Showdown paste with four learnable attacks for each Pokémon
		for (const seat of [0, 1]) {
			await page.evaluate(s => openBuilder(s), seat);
			await page.waitForSelector('.bcard');
			const paste = await page.evaluate(() => BUILD.team.map(e => {
				const all = learnableMoves(e.final.s) || [];
				const strong = all.filter(m => m.c !== 'Status' && m.p >= 60 && !/Explosion|Self-Destruct|Misty Explosion|Memento|Final Gambit/.test(m.n));
				const moves = (strong.length ? strong : all).slice(0, 4).map(m => m.n);
				return `Nick (${e.final.n}) (M)\nAbility: ${e.ability.n}\nLevel: 50\nTera Type: ${e.final.t[0]}\nEVs: 252 HP / 252 Atk / 6 Spe\nAdamant Nature\nIVs: 0 SpA\n${moves.map(m => `- ${m}`).join('\n')}`;
			}).join('\n\n'));
			await page.click('#bImport');
			await page.fill('#impText', paste);
			await page.click('#impGo');
			const s0 = await page.evaluate(() => BUILD.sets[0]);
			if (!(s0.nature === 'Adamant' && s0.moves.filter(Boolean).length)) console.log('     import debug:', await page.evaluate(() => BUILD.team[0].final.n), JSON.stringify(s0), paste.split('\n\n')[0]);
			ok(s0.nature === 'Adamant' && s0.evs.hp === 252 && s0.evs.atk === 252 && s0.ivs.spa === 0 && s0.moves.filter(Boolean).length > 0, `seat ${seat}: paste import fills nature, EVs, IVs and moves`);
		}

		// ✨ Recommend team: every Pokémon gets moves, an item (no repeats), nature, EVs within the limits, and reasons
		await page.click('#bRecAll');
		await page.waitForSelector('#bUndo', { timeout: 15000 });
		await page.click('#bRecAll'); // the same again changes nothing, so no extra undo step
		await page.waitForTimeout(300);
		const rec = await page.evaluate(() => ({ sets: BUILD.sets, why: BUILD.why, names: BUILD.team.map(e => `${e.final.n} (${e.ability.n})`), problems: problems() }));
		if (process.env.SHOW_RECS) rec.sets.forEach((s, i) => console.log(`\n${rec.names[i]} @ ${s.item} | ${s.nature} | Tera ${s.tera} | ${JSON.stringify(s.evs)}\n  ${s.moves.join(' / ')}\n  - ${(rec.why[i] || []).join('\n  - ')}`));
		const items = rec.sets.map(s => s.item).filter(Boolean);
		const thin = await page.evaluate(() => BUILD.sets.map((s, i) => [BUILD.team[i].final.n, s.moves.filter(Boolean).length, (learnableMoves(BUILD.team[i].final.s) || []).length]).filter(([, n, l]) => n < Math.min(4, l)));
		ok(thin.length === 0, `recommend: every Pokémon gets 4 moves (or all it can learn)${thin.length ? ': ' + JSON.stringify(thin) + ' ' + JSON.stringify(rec.sets.map(s => s.moves)) : ''}`);
		ok(new Set(items).size === items.length && rec.sets.every(s => s.item || s.moves.includes('Acrobatics')), `recommend: an item each (none only for Acrobatics), no repeats (${items.join(', ')})`);
		ok(rec.sets.every(s => Object.values(s.evs).every(v => v <= 252) && Object.values(s.evs).reduce((a, b) => a + b, 0) <= 510), 'recommend: EVs within 252 / 510');
		ok(rec.problems.length === 0, `recommend: team passes the builder's checks${rec.problems.length ? ': ' + rec.problems.join(' | ') : ''}`);
		ok(Object.keys(rec.why).length === rec.sets.length, 'recommend: every Pokémon has reasons');
		const tp = await page.evaluate(() => { const el = document.querySelector('.tplan'); return el ? { arch: (el.querySelector('.tp-arch') || {}).textContent, types: el.querySelectorAll('.tp-t').length, planned: !!(BUILD.plan && BUILD.plan.main && BUILD.plan.main.length === 6) } : null; });
		ok(tp && tp.arch && tp.types === 18 && tp.planned, `team builder: the Team plan panel shows the plan, game 1's six and the weakness chart (${JSON.stringify(tp)})`);
		// recommend twice (team, then one card), then undo twice: back to the pasted sets
		await page.evaluate(() => { BUILD.sets[0].nature = 'Hasty'; }); // a change, so recommending this card again is a new step
		await page.click('[data-rec="0"]');
		await page.waitForTimeout(300);
		const steps = await page.$eval('#bUndo', b => b.textContent);
		ok(/\(2\)/.test(steps), `two undo steps after two recommends (${steps.trim()})`);
		await page.click('#bUndo');
		await page.click('#bUndo');
		ok(await page.evaluate(() => BUILD.sets[0].nature === 'Adamant' && !document.getElementById('bUndo')), 'recommend: Undo steps back through every recommend to the previous sets');

		// spread preset on card 2
		await page.selectOption('.bcard[data-i="1"] [data-f="spread"]', 'Fast special');
		const s1 = await page.evaluate(() => BUILD.sets[1]);
		ok(s1.nature === 'Timid' && s1.evs.spa === 252 && s1.evs.spe === 252 && s1.evs.hp === 6 && s1.evs.atk === 0, 'preset spread sets EVs and nature');
		ok(await page.$eval('.bcard[data-i="1"] [data-ev="spa"]', el => el.value) === '252', 'preset shows in the EV boxes');

		// backup code round trip
		const code = await page.evaluate(() => backupCode());
		await page.evaluate(() => { localStorage.setItem('dr-builds', '{}'); });
		const n = await page.evaluate(c => restoreCode(c), code);
		ok(n >= 14, `backup code restores every saved build (${n})`);

		// trainer picker: choose Cynthia for seat 1
		await page.evaluate(() => openBuilder(0));
		await page.click('#bTrainer');
		await page.click('[data-tr="cynthia"]');
		await page.click('#trDone');
		ok(await page.evaluate(() => myTrainer(0) === 'cynthia'), 'trainer picker saves your trainer');

		// ---- battle: both seats bring 6 of their 7 (the party picker), then play turns
		for (const seat of [0, 1]) {
			await page.evaluate(s => { testSeat = s; return openBuilder(s); }, seat);
			await page.waitForSelector('#bBattle');
			await page.click('#bRecAll'); // recommended builds for everyone (and checks they're battle-ready)
			await page.waitForSelector('#bUndo');
			const probs = await page.evaluate(() => problems());
			ok(probs.length === 0, `seat ${seat}: recommended team is battle-ready${probs.length ? ': ' + probs.join(' | ') : ''}`);
			await page.click('#bBattle');
			await page.waitForSelector('.modal-card.party');
			await page.click('#partyRec'); // ✨ Recommend 6
			await page.waitForSelector('.modal-card.party .bwhy');
			const party = await page.evaluate(() => ({ on: document.querySelectorAll('.modal-card.party .bmon.on').length, why: [...document.querySelectorAll('.modal-card.party .bwhy li')].map(l => l.textContent) }));
			if (process.env.SHOW_RECS) console.log('     party:', JSON.stringify(party));
			ok(party.on === 6 && party.why.some(w => w.startsWith('Sits out')) && party.why.some(w => w.startsWith('The six the team was built around')), `seat ${seat}: Recommend 6 brings the six the team was built around and says who sits out and why`);
			await page.click('.modal-card.party button.primary');
			await page.waitForTimeout(300);
		}
		await page.waitForFunction(() => BT.status && BT.status.phase === 'battle', null, { timeout: 20000 });
		ok(true, 'battle starts');
		ok(await page.evaluate(() => BT.logs.p1.some(l => /^\|player\|p1\|[^|]*\|cynthia/.test(l))), 'your trainer shows in the battle');
		ok(await page.evaluate(() => BT.logs.p1.some(l => /^\|player\|p2\|[^|]*\|[a-z]/.test(l))), 'a player with no trainer chosen still gets one (the same on both screens)');

		// team preview, then a move: hover it and look for the damage calc
		let calcSeen = false;
		const turnLog = [];
		for (let turn = 0; turn < 60 && !calcSeen; turn++) {
			await page.waitForTimeout(400);
			if (await page.evaluate(() => BT.status.phase !== 'battle')) break;
			// team preview: both sides take their default order
			const preview = await page.evaluate(() => ['p1', 'p2'].find(s => BT.req[s] && BT.req[s].teamPreview && !BT.chosen[s]));
			if (preview) {
				await page.evaluate(s => { testSeat = s === 'p1' ? 0 : 1; BT.plan = []; renderBattle(); return battleAct('choose', { choice: 'default' }); }, preview);
				continue;
			}
			await page.evaluate(() => { const me = sideOf(battleSeat()); if (!BT.req[me] || BT.req[me].wait || !BT.req[me].active) { testSeat = 1 - testSeat; renderBattle(); } });
			// an attacking move (status moves have no damage calc)
			const atkIdx = await page.evaluate(() => [...document.querySelectorAll('#bcontrols [data-tip-move]')].findIndex(b => !b.disabled && (BD.moveByName.get(b.dataset.tipMove.toLowerCase()) || BD.moveByName.get(b.dataset.tipMove.toLowerCase().replace(/ \d+$/, '')) || {}).c !== 'Status'));
			if (atkIdx < 0) {
				// no attack to hover right now (still waiting on the server, a forced switch, or only status moves): move the
				// battle along with a default choice for whoever is asked, and look again
				const st = await page.evaluate(() => { const me = sideOf(battleSeat()), r = BT.req[me]; return { me, wait: !r || !!r.wait, force: !!(r && r.forceSwitch), moves: document.querySelectorAll('#bcontrols [data-tip-move]').length, phase: BT.status.phase }; });
				turnLog.push(st);
				if (!st.wait && (st.force || st.moves)) await page.evaluate(() => battleAct('choose', { choice: 'default' })).catch(() => {});
				continue;
			}
			const sel = `#bcontrols [data-tip-move] >> nth=${atkIdx}`;
			const stub = async () => {
			// the Showdown viewer may not load offline: give the calc a minimal battle state if so
			await page.evaluate(() => {
				const w = viewerWin();
				if (w.peekBattle && w.peekBattle()) return;
				const me = sideOf(battleSeat()), foe = me === 'p1' ? 'p2' : 'p1';
				const fr = BT.req[foe].side.pokemon.find(p => p.active);
				const mon = { speciesForme: fr.details.split(',')[0], level: 50, hp: 100, maxhp: 100, boosts: {}, status: '', volatiles: {}, item: '', ability: '' };
				w.peekBattle = () => ({ [me]: { active: [{ boosts: {} }], sideConditions: {} }, [foe]: { active: [mon], sideConditions: {} }, pseudoWeather: [], weather: '' });
			});
			};
			await stub();
			await page.hover(sel);
			await page.waitForFunction(() => window.DraftCalc, null, { timeout: 15000 });
			await page.waitForTimeout(500);
			await stub();
			await page.mouse.move(0, 0);
			await page.hover(sel);
			// the tooltip can redraw a moment after the hover (viewer catching up): give it a few tries
			let tip = '';
			for (let t = 0; t < 8; t++) {
				tip = (await page.$eval('.btip', el => el.textContent)).replace(/\s+/g, ' ');
				if (/vs /.test(tip)) break;
				await page.waitForTimeout(400); await stub(); await page.mouse.move(0, 0); await page.hover(sel);
			}
			if (!/vs /.test(tip)) console.log('     calc debug:', await page.evaluate(() => { const me = sideOf(battleSeat()), foe = me === 'p1' ? 'p2' : 'p1'; const vb = viewerBattle(); return JSON.stringify({ foe: vb && vb[foe].active.map(f => f && f.speciesForme), mine: BT.req[me].side.pokemon.filter(p => p.active).map(p => p.details), knows: vb && vb[foe].active.map(f => f && DraftCalc.knows(f.speciesForme)) }); }));
			ok(/vs .*(%|no effect|no damage calc)/.test(tip), `move tooltip has a damage calc: ${(tip.match(/vs [^·]*·[^%]*%|vs .*no effect/) || [tip])[0]}`);
			calcSeen = true;
			// type hints: every attacking move says how well it works; switches get matchup notes; the chart opens
			const hints = await page.evaluate(() => ({
				moves: [...document.querySelectorAll('#bcontrols .bmove-btn')].map(b => [b.dataset.name, (b.querySelector('.eff') || {}).textContent || '', (BD.moveByName.get(b.dataset.name.toLowerCase()) || {}).c]),
				sw: [...document.querySelectorAll('#bcontrols .bmon .swhint')].map(x => x.textContent),
			}));
			if (process.env.SHOW_HINTS) console.log('     hints:', JSON.stringify(hints));
			if (!hints.sw.length) console.log('     foe debug:', await page.evaluate(() => JSON.stringify({ foes: foeActives(battleSeat()), opp: (S.players[1 - battleSeat()].team || []).map(e => e.final && e.final.n), view: foeView(battleSeat()) })));
			ok(hints.moves.filter(m => m[2] !== 'Status' && !/Seismic Toss|Night Shade|Super Fang|Endeavor|Counter|Mirror Coat|Metal Burst|Final Gambit|Ruination/.test(m[0])).every(m => m[1]), 'type hints on every attacking move');
			ok(hints.sw.length > 0, 'switch buttons show matchup notes');
			await page.click('#btTypes');
			ok(await page.$eval('.typechart', el => el.querySelectorAll('.tcgrid td').length === 324 && /Against/.test(el.textContent)), 'type chart opens with the 18×18 grid and the current foe');
			await page.click('#tcClose');
			await page.uncheck('#hintsOn');
			ok(await page.evaluate(() => !!document.querySelector('#bcontrols .eff') && !document.querySelector('#bcontrols .swhint')), 'Hints switch hides switch suggestions but move effectiveness stays');
			await page.hover(sel);
			ok(!/vs .*%/.test(await page.$eval('.btip', el => el.textContent)), 'Hints switch hides the damage calc');
			await page.mouse.move(0, 0);
			await page.check('#hintsOn');
			// a fainted foe is gone: no hints about it (and so nothing while both sides pick their next Pokémon)
			const afterFaint = await page.evaluate(() => {
				const seat = battleSeat(), me = sideOf(seat), foe = me === 'p1' ? 'p2' : 'p1', key = me;
				const name = foeActives(seat)[0], saved = BT.logs[key];
				BT.logs[key] = saved.concat([`|faint|${foe}a: ${name}`]);
				const n = foeView(seat).filter(Boolean).length;
				BT.logs[key] = saved;
				return { name, n };
			});
			ok(afterFaint.name && afterFaint.n === 0, `no type hints about a fainted foe (${afterFaint.name})`);
			// and a full turn goes through
			await page.click(sel);
			await page.waitForTimeout(400);
		}
		if (!calcSeen) console.log('     turns:', JSON.stringify(turnLog.slice(-8)), await page.evaluate(() => BT.status.phase));
		ok(calcSeen, 'reached a move choice');

		// Revival Blessing asks for a fainted Pokémon, not a healthy one
		const rb = await page.evaluate(() => { const plan = BT.plan; BT.plan = []; const h = choiceHTML({ forceSwitch: [true], side: { pokemon: [
			{ active: true, reviving: true, details: 'Rabsca, L50', condition: '150/150' },
			{ active: false, details: 'Arbok, L50', condition: '135/135' },
			{ active: false, details: 'Noivern, L50', condition: '0 fnt' }] } }, battleSeat()); BT.plan = plan; return h; });
		ok(/revive/i.test(rb) && rb.includes('data-sw="3"') && !rb.includes('data-sw="2"'), 'Revival Blessing offers only fainted Pokémon');
		// New draft from the battle screen: everyone goes back to the draft setup
		await page.evaluate(() => act('reset'));
		await page.waitForTimeout(300);
		ok(await page.evaluate(() => S.phase === 'lobby' && $('battle').style.display === 'none' && $('builder').style.display === 'none' && document.querySelector('main').style.display !== 'none' && !document.getElementById('bview')), 'New draft goes back to the draft setup screen and closes the battle viewer (no music left playing)');
		// group page: records, leaderboard (wins / win rate), seasons, unfinished, head-to-head
		const grp = await page.evaluate(async () => {
			const now = new Date(2026, 11, 6).getTime(), day = 86400000, old = new Date(2026, 8, 10).getTime();
			const R = (a, b, sa, sb, t, status = 'done') => ({ players: [a, b], names: [{ A: 'Ash', B: 'Brock', C: 'Cyn', D: 'Dawn' }[a], { A: 'Ash', B: 'Brock', C: 'Cyn', D: 'Dawn' }[b]], score: [sa, sb], winner: status === 'done' ? (sa > sb ? 0 : 1) : null, status, mode: 'standard', started: t, updated: t });
			const res = [R('A', 'B', 2, 0, now - day), R('B', 'A', 2, 1, now - 2 * day), R('A', 'C', 2, 1, now - 3 * day), R('A', 'C', 2, 0, now - 4 * day),
				R('A', 'B', 2, 1, now - 5 * day), R('C', 'B', 2, 0, now - 6 * day), R('A', 'B', 1, 0, now - 7 * day, 'live'), R('D', 'A', 1, 1, now - 60000, 'live'), R('B', 'C', 2, 0, old)];
			const rows = GROUP.stats(res, '2026-Q4', now), A = rows.find(p => p.uid === 'A'), B = rows.find(p => p.uid === 'B');
			const wins = GROUP.rank(rows, 'wins').ranked.map(p => p.uid).join(''), rate = GROUP.rank(rows, 'rate');
			const all = GROUP.stats(res, 'all', now).find(p => p.uid === 'B');
			const h = GROUP.headToHead(res, 'A', 'B', now);
			// draw the page with this data (no account in tests, so it's drawn straight from the numbers)
			GROUP.results = res; GROUP.players = [{ uid: 'A', name: 'Ash', lastSeen: now }, { uid: 'D', name: 'Dawn', lastSeen: now - day }];
			GROUP.view = { tab: 'board', season: '2026-Q4', sort: 'wins' };
			const box = document.createElement('div'); box.className = 'modal groupm'; box.innerHTML = '<div class="panel modal-card groupcard"></div>'; document.body.appendChild(box);
			GROUP.draw(box);
			const board = box.querySelector('.gtable').textContent;
			box.querySelector('[data-gsort="rate"]').click(); const rateTxt = box.querySelector('.gbody').textContent;
			box.querySelector('[data-gtab="h2h"]').click(); const h2hTxt = box.querySelector('.gbody').textContent;
			box.querySelector('[data-gtab="players"]').click(); box.querySelector('[data-gplayer="A"]').click(); await new Promise(r => setTimeout(r, 300));
			const pm = document.querySelector('.profilem'); const plTxt = pm ? pm.textContent : ''; if (pm) pm.remove();
			box.remove();
			return { A, B, wins, rateRanked: rate.ranked.map(p => p.uid).join(''), rateWaiting: rate.waiting.map(p => p.uid).join(''), allB: all, h, board, rateTxt, h2hTxt, plTxt,
				season: GROUP.seasonName(GROUP.seasonOf(now)), seasonOld: GROUP.seasonName(GROUP.seasonOf(old)) };
		});
		ok(grp.A.mw === 4 && grp.A.ml === 1 && grp.A.gw === 9 && grp.A.gl === 4 && grp.A.unfinished === 1, `records: matches and games counted, old 'live' match is unfinished (${JSON.stringify(grp.A)})`);
		ok(grp.B.mw === 1 && grp.B.ml === 3 && grp.B.unfinished === 1, 'records: the other side of each match');
		ok(grp.wins.startsWith('A') && grp.wins.length === 3, `leaderboard by wins (${grp.wins}); a match being played now doesn't show yet`);
		ok(grp.rateRanked === 'A' && grp.rateWaiting.length === 2, `win rate: only players with 5+ matches are ranked (${grp.rateRanked} | ${grp.rateWaiting})`);
		ok(grp.allB.mw === 2, 'all-time includes earlier seasons');
		ok(grp.h.mw[0] === 2 && grp.h.mw[1] === 1 && grp.h.gw[0] === 5 && grp.h.gw[1] === 3, `head-to-head (${JSON.stringify(grp.h.mw)} ${JSON.stringify(grp.h.gw)})`);
		ok(grp.season === 'Oct–Dec 2026' && grp.seasonOld === 'Jul–Sep 2026', 'seasons are quarters');
		ok(/Ash\s*4–1\s*9–4/.test(grp.board) && /Not ranked yet/.test(grp.rateTxt) && /Ash 2–1 Brock/.test(grp.h2hTxt) && /Won/.test(grp.plTxt), 'group page draws the leaderboard, win rate, head-to-head and a player\'s matches');
		// profile: motto filter, profile page draws (editable for yourself, read-only for others)
		const prof = await page.evaluate(() => {
			const filt = ['Gotta draft em all', 'sh1t happens', 'f u c k', 'assassin main', 'Scunthorpe'].map(GROUP.mottoOk);
			GROUP.players = [{ uid: 'A', name: 'Ash', trainer: 'red', fav: { s: 'pikachu', n: 'Pikachu', shiny: true }, motto: 'Gotta draft em all' }, { uid: 'B', name: 'Brock', motto: 'sh1t' }];
			const mk = () => { const b = document.createElement('div'); b.className = 'modal profilem'; b.innerHTML = '<div class="panel modal-card profilecard"></div>'; document.body.appendChild(b); return b; };
			const other = mk(); GROUP.drawProfile(other, 'A');
			const o = { txt: other.textContent, edit: !!other.querySelector('#pMotto') }; other.remove();
			const bad = mk(); GROUP.drawProfile(bad, 'B'); const badTxt = bad.textContent; bad.remove();
			return { filt, o, badTxt };
		});
		ok(JSON.stringify(prof.filt) === '[true,false,false,true,true]', `motto filter blocks swearing (also spaced out / l33t) but not words that only contain one (${prof.filt})`);
		ok(/Ash/.test(prof.o.txt) && /Gotta draft em all/.test(prof.o.txt) && !prof.o.edit, 'someone else\'s profile shows their motto, read-only');
		ok(!/sh1t/.test(prof.badTxt), 'a motto that fails the filter is hidden from others');
		// pet: needs drop gently (never below the floor), sleep restores energy, care raises needs, games and friends' view
		const pet = await page.evaluate(async () => {
			const H = 3600e3, out = {};
			const a = PET.step(PET.fresh('pikachu', 0), 72 * H);
			out.floor = [a.food, a.joy, a.energy, a.hyg].every(v => v === PET.FLOOR) && a.poops === 3;
			const b = PET.step(PET.fresh('pikachu', 0), 2 * H);
			out.gentle = b.food === 70 && b.energy === 74;
			const z = { ...PET.fresh('pikachu', 0), energy: 40, sleeping: true };
			out.sleep = PET.step(z, H / 4).energy === 70 && PET.step(z, H / 4).food > 79 && PET.mood(z).k === 'sleep';
			out.hungry = PET.mood({ ...a, sleeping: false }).k === 'hungry';
			const bd = PET.fresh('x'); PET.addBond(bd, 30); PET.addBond(bd, 30); out.bondCap = bd.bond === PET.BOND_DAY;
			{ const me0 = PET.me; PET.me = () => 'giftee'; PET.GIFTS.giftee = { x2: 400 }; const g = await PET.load('x2'); PET.me = me0; out.gift = PET.hearts(g.bond) === 5 && g.gifted === true; out.giftOnce = PET.GIFTS.lDnMrIfmWPZDt8rdgfQOYvRNt643.mew === 400; }
			// the new heart steps never take a heart away: an old 3-heart pet (120 bond) moves up to 150; once only
			for (const [bond, want, hearts] of [[120, 150, 3], [40, 100, 2], [5, 5, 0], [210, 250, 4], [300, 300, 4]]) { localStorage.setItem('dr-pet:old' + bond, JSON.stringify({ s: 'old' + bond, bond, saved: Date.now() })); const o = await PET.load('old' + bond); out['keepHearts' + bond] = o.bond === want && PET.hearts(o.bond) === hearts && o.steps2 === true; }
			{ localStorage.setItem('dr-pet:new40', JSON.stringify({ s: 'new40', bond: 40, steps2: true, saved: Date.now() })); out.stepsOnce = (await PET.load('new40')).bond === 40; }
			// a day's bond in 10 minigames, even from the lowest energy; the line shows it
			{ const t = { ...PET.fresh('farm'), energy: PET.FLOOR }; let games = 0; while (t.energy >= 10 && games < 20) { PET.addBond(t, PET.GAME_BOND); t.energy -= 2; games++; } out.farm = games >= 10 && t.bond === PET.BOND_DAY && /Bond today 50\/50/.test(PET.bondLine(t)); }
			// friends' pets: +5 bond each on top of the daily 50, up to 2 per friend a day
			{ const t = { ...PET.fresh('fr'), bond: 100, bondToday: 50, bondDay: new Date().toDateString() }; const g1 = PET.friendBond(t, 1), g2 = PET.friendBond(t, 5); out.friendBond = g1 === 5 && t.bond === 100 + 5 + g2 && t.friendToday <= PET.FRIEND_DAY * PET.FRIEND_BOND * Math.max(1, ((GROUP.players || []).length || 2) - 1) && PET.friendBond(t, 3) === 0; }
			out.steps = [1, 2, 3, 5, 8].every((d, k) => PET.hearts(d * PET.BOND_DAY) === k + 1 && PET.hearts((d - 1) * PET.BOND_DAY) === k);
			out.berry = new Set(['pikachu', 'eevee', 'mew', 'snorlax', 'gengar', 'ditto', 'lucario', 'garchomp'].map(PET.favBerry)).size > 1;
			localStorage.removeItem('dr-pet:eevee');
			await PET.open({ s: 'eevee', n: 'Eevee', shiny: false });
			const card = () => document.querySelector('.petcard');
			out.drawn = !!card() && card().querySelectorAll('.pbar').length === 4 && /Eevee/.test(card().textContent) && !!card().querySelector('.petmon');
			PET.st.food = 50; const fav = PET.favBerry('eevee');
			card().querySelector(`[data-berry="${fav}"]`).click(); await new Promise(r => setTimeout(r, 600));
			out.fed = PET.st.food === 85 && PET.st.berryKnown && /Favorite berry: (Cheri|Oran|Pecha)/.test(card().textContent) && /loves/.test(card().querySelector('.petmsg').textContent);
			PET.st.poops = 2; PET.st.hyg = 50; PET.drawBars();
			out.poops = card().querySelectorAll('.petpoop').length === 2;
			card().querySelector('[data-act="bath"]').click(); await new Promise(r => setTimeout(r, 2200));
			out.bath = PET.st.poops === 0 && PET.st.hyg === 100;
			// nearly full (97%) still takes a top-up; only a full bar says no
			PET.st.food = 97; card().querySelector('[data-berry="0"]').click(); await new Promise(r => setTimeout(r, 600));
			const topped = PET.st.food === 100;
			card().querySelector('[data-berry="0"]').click(); await new Promise(r => setTimeout(r, 300));
			const fullNow = /is full/.test(card().querySelector('.petmsg').textContent) && PET.st.food === 100;
			PET.st.poops = 0; PET.st.hyg = 97; card().querySelector('[data-act="bath"]').click(); await new Promise(r => setTimeout(r, 2200));
			out.topUp = topped && fullNow && PET.st.hyg === 100;
			card().querySelector('[data-act="light"]').click();
			card().querySelector('[data-berry="0"]').click();
			out.asleep = PET.st.sleeping && /asleep/.test(card().querySelector('.petmsg').textContent);
			card().querySelector('[data-act="light"]').click();
			card().querySelector('[data-game="bag"]').click();
			const bag = card().querySelector('.pbag');
			for (let i = 0; i < 5; i++) bag.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 10 }));
			card().querySelector('.gstop').click();
			out.bag = PET.st.hi.bag === 5 && !PET.game;
			card().querySelector('[data-game="ball"]').click(); await new Promise(r => setTimeout(r, 2500));
			out.ball = !PET.game && !card().querySelector('.pball');
			card().querySelector('[data-game="react"]').click(); await new Promise(r => setTimeout(r, 900));
			const t = card().querySelector('.ptarget'); if (t) t.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
			card().querySelector('.gstop').click();
			out.react = PET.st.hi.react === 1;
			PET.st.energy = 5; card().querySelector('[data-game="ball"]').click();
			out.tired = !PET.game && /too tired/.test(card().querySelector('.petmsg').textContent);
			PET.close();
			out.saved = (JSON.parse(localStorage.getItem('dr-pet:eevee')) || {}).berryKnown === true && !document.querySelector('.petm');
			// a friend's profile shows their pet's mood (worked out from their snapshot) and a Pet button
			GROUP.players = [{ uid: 'F', name: 'Fern', fav: { s: 'mew', n: 'Mew' }, pet: { ...PET.fresh('mew', Date.now() - 10 * H), food: 40 } }];
			const pb = document.createElement('div'); pb.className = 'modal profilem'; pb.innerHTML = '<div class="panel modal-card profilecard"></div>'; document.body.appendChild(pb);
			GROUP.drawProfile(pb, 'F'); out.friend = /Hungry/.test(pb.textContent) && !!pb.querySelector('.ppet'); pb.remove();
			return out;
		});
		for (const [k, v] of Object.entries(pet)) ok(v, `pet: ${k}`);
		// Standard Draft (own abilities): the ability screen shows the Pokémon's own abilities, and a click gives it one
		const innate = await page.evaluate(async () => {
			const out = {};
			LOCAL.act('reset', {}, 0);
			LOCAL.act('settings', { settings: { mode: 'innate', rounds: 3, shinyOdds: 10 } }, 0);
			LOCAL.act('start', {}, 0);
			localRefresh();
			let guard = 0, seen = false;
			while (guard++ < 60) {
				const p = LOCAL.view(0).players[0];
				if (p.stage === 'done') break;
				if (p.stage === 'roll') LOCAL.act('roll', {}, 0);
				else if (p.stage === 'pickMon') LOCAL.act('pickMon', { index: 0 }, 0);
				else if (p.stage === 'chooseEvo') LOCAL.act('chooseEvo', { index: 0 }, 0);
				else if (p.stage === 'pickInnate') {
					out.allDraftedFirst = p.team.length === 3;
					testSeat = 0; localRefresh(); await new Promise(r => setTimeout(r, 50));
					const rows = [...document.querySelectorAll('.innrow')];
					out.rowsPerMon = rows.length === 3;
					out.cardsAreOwn = rows.every((r, k) => { const full = DATA.mons.find(x => x.s === p.team[k].final.s);
						return [...r.querySelectorAll('.innab b')].every(b => full.a.includes(b.textContent) || /Embody/.test(b.textContent)); });
					out.noShinyButton = !document.querySelector('.shinybtn');
					for (const r of rows) { const b = r.querySelectorAll('[data-iidx]'); b[b.length - 1].click(); await new Promise(x => setTimeout(x, 30)); }
					out.lockEnabled = !document.querySelector('#lockAb').disabled;
					document.querySelector('#lockAb').click(); await new Promise(r => setTimeout(r, 50));
					seen = true;
				} else throw new Error('unexpected stage ' + p.stage);
			}
			out.sawChoice = seen;
			const me = LOCAL.view(0).players[0];
			out.done = me.stage === 'done' && me.team.every(e => e.ability);
			return out;
		});
		for (const [k, v] of Object.entries(innate)) ok(v, `standard (own abilities): ${k}`);
		// favorite picker: the whole list scrolls (drawn in batches); filter by name, type (up to two) and form
		const fav = await page.evaluate(async () => {
			const out = {}, all = (await GROUP.allMons()).length;
			await GROUP.openFavPicker(null, () => {});
			const fb = document.querySelector('.favpick'), grid = fb.querySelector('.favgrid'), n = () => grid.querySelectorAll('[data-fav]').length;
			out.all = all; out.first = n();
			for (let i = 0; i < 40 && n() < all; i++) { grid.scrollTop = grid.scrollHeight; grid.dispatchEvent(new Event('scroll')); await new Promise(r => setTimeout(r, 20)); }
			out.scrolledAll = n() === all;
			fb.querySelector('[data-ftype="Fire"]').click(); fb.querySelector('[data-ftype="Flying"]').click();
			const names = [...grid.querySelectorAll('[data-fav] span')].map(x => x.textContent);
			out.fireFlying = names.includes('Charizard') && !names.includes('Charmander') && names.includes('Moltres');
			fb.querySelector('[data-fkind="mega"]').click();
			out.megaFF = [...grid.querySelectorAll('[data-fav] span')].map(x => x.textContent);
			fb.querySelector('[data-ftype="Fire"]').click(); fb.querySelector('[data-ftype="Flying"]').click();
			fb.querySelector('[data-fkind="regional"]').click();
			const reg = [...grid.querySelectorAll('[data-fav] span')].map(x => x.textContent);
			out.regional = reg.includes('Raichu-Alola') && reg.every(x => /-(Alola|Galar|Hisui|Paldea)/.test(x));
			fb.querySelector('[data-fkind="base"]').click();
			out.count = fb.querySelector('.favcount').textContent;
			const srch = fb.querySelector('#favSearch'), find = q => { srch.value = q; srch.dispatchEvent(new Event('input')); return [...grid.querySelectorAll('[data-fav] span')].map(x => x.textContent); };
			out.baseHasHoOh = find('ho-oh').includes('Ho-Oh') && find('raichu').join() === 'Raichu';
			fb.closest('.modal').remove();
			return out;
		});
		ok(fav.first === 120 && fav.scrolledAll && fav.all > 1300, `favorite picker: all ${fav.all} Pokémon reachable by scrolling (120 at a time)`);
		ok(fav.fireFlying && fav.megaFF.join() === 'Charizard-Mega-Y' && fav.regional && fav.baseHasHoOh, `favorite picker filters: Fire+Flying, Mega (${fav.megaFF.join(', ')}), Regional, Regular (${fav.count})`);
		// dice: random favorite / trainer, can be pressed again, saved only on Done
		const dice = await page.evaluate(async () => {
			const out = {}; let got = null;
			await GROUP.openFavPicker(null, f => { got = f; });
			const fb = document.querySelector('.favpick'), seen = new Set();
			for (let i = 0; i < 5; i++) { fb.querySelector('#favDice').click(); seen.add(fb.querySelector('.favgrid .trainer.on').dataset.fav); }
			const last = fb.querySelector('.favgrid .trainer.on').dataset.fav;
			out.favNoSaveYet = got === null && seen.size >= 4 && fb.querySelector('.favgrid .trainer').dataset.fav === last;
			fb.querySelector('#favDone').click(); out.favSaved = got && got.s === last;
			let tr = null; const keep = localStorage.getItem('dr-trainer');
			openTrainerPicker(0, t => { tr = t; });
			const tb = document.querySelector('.trainerpick'), tseen = new Set();
			for (let i = 0; i < 5; i++) { tb.querySelector('#trDice').click(); tseen.add(tb.querySelector('.trainer.on').dataset.tr); }
			const tl = tb.querySelector('.trainer.on').dataset.tr;
			out.trNoSaveYet = tr === null && tseen.size >= 4;
			tb.querySelector('#trDone').click(); out.trSaved = tr === tl;
			if (keep === null) localStorage.removeItem('dr-trainer'); else localStorage.setItem('dr-trainer', keep);
			localStorage.removeItem('dr-trainer-0');
			// Pets tab: sorted by the chosen game, crown on the best, another Pokémon's record shows its icon
			GROUP.results = []; GROUP.players = [
				{ uid: 'A', name: 'Ash', fav: { s: 'pikachu', n: 'Pikachu' }, pet: { ...PET.fresh('pikachu', Date.now()), bond: 50 }, petBest: { ball: { v: 12, s: 'pikachu', n: 'Pikachu' }, bag: { v: 40, s: 'machamp', n: 'Machamp' } } },
				{ uid: 'B', name: 'Brock', fav: { s: 'onix', n: 'Onix' }, petBest: { ball: { v: 30, s: 'onix', n: 'Onix' }, react: { v: 9, s: 'onix', n: 'Onix' } } },
				{ uid: 'C', name: 'Cyn' }];
			GROUP.view = { tab: 'pets', season: 'all', sort: 'wins' };
			const box = document.createElement('div'); box.className = 'modal groupm'; box.innerHTML = '<div class="panel modal-card groupcard"></div>'; document.body.appendChild(box);
			GROUP.draw(box);
			const order = () => [...box.querySelectorAll('.ptable tbody tr')].map(r => r.querySelector('.gname').textContent).join(',');
			out.ballOrder = order() === 'Brock,Ash';
			box.querySelector('[data-psort="bag"]').click(); out.bagOrder = order() === 'Ash,Brock' && !!box.querySelector('.pby') && /👑/.test(box.querySelector('.ptable tbody tr').textContent);
			box.querySelector('[data-psort="bond"]').click(); out.bond = order().startsWith('Ash');
			box.remove();
			return out;
		});
		for (const [k, v] of Object.entries(dice)) ok(v, `dice & pets tab: ${k}`);
		// test mode games stay out of match history (and old ones are cleared)
		const th = await page.evaluate(() => {
			const st = BT.status; BT.status = { phase: 'over', matchId: 'zz', names: ['A', 'B'], bans: [[], []], score: [1, 0], game: 1, winner: 'A', matchWinner: null };
			noteHistory(); BT.status = st;
			localStorage.setItem('dr-history', JSON.stringify([{ id: 'test-old', games: [] }, { id: 'ABCDE-x', names: ['A', 'B'], games: [], date: 1 }]));
			return loadHistory().map(m => m.id).join(',');
		});
		ok(th === 'ABCDE-x', `test-mode games aren't saved to match history (${th})`);
		// admin page draws: everyone listed, Remove only for others, bad mottos flagged
		const adm = await page.evaluate(() => {
			const prof = ACCOUNT.profile; ACCOUNT.profile = { uid: 'A', name: 'Ash', admin: true };
			GROUP.admin = { tab: 'members', data: { members: [{ uid: 'A', name: 'Ash', username: 'ash', admin: true, created: 1, look: {} }, { uid: 'B', name: 'Brock', username: 'brock', created: 2, look: { motto: 'sh1t' } }], invite: 'abcdefgh', results: [], rooms: [] } };
			const box = document.createElement('div'); box.innerHTML = '<div class="admincard"></div>'; document.body.appendChild(box); GROUP.drawAdmin(box);
			const out = { removes: [...box.querySelectorAll('[data-aremove]')].map(b => b.dataset.aremove).join(), bad: box.querySelectorAll('.abad').length };
			box.querySelector('[data-atab="invite"]').click(); out.invite = box.querySelector('#aInvite').value;
			box.remove(); ACCOUNT.profile = prof; return out;
		});
		ok(adm.removes === 'B' && adm.bad === 1 && adm.invite === 'abcdefgh', `admin page: members, flagged motto, invite code (${JSON.stringify(adm)})`);
		// Arceus and Silvally: only their normal forms anywhere
		const arc = await page.evaluate(async () => { const { mons } = await loadData(); const ids = [];
			for (const m of mons) for (const x of [m, ...(m.e || []), ...(m.v || [])]) if (/^(arceus|silvally)/.test(x.s)) ids.push(x.s);
			return [...new Set(ids)].sort().join(','); });
		ok(arc === 'arceus,silvally', `Arceus / Silvally type forms can't be drafted (${arc})`);
		const favArc = await page.evaluate(async () => (await GROUP.allMons()).filter(m => /^arceus-/.test(m.s)).length);
		ok(favArc === 17, `…but they're still in the partner Pokémon picker (${favArc})`);
		ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
	} catch (e) {
		ok(false, String(e && e.stack || e));
		await page.screenshot({ path: path.join(__dirname, 'failure.png') }).catch(() => {});
	} finally {
		await browser.close();
		server.close();
		process.exit(failures ? 1 : 0);
	}
})();
