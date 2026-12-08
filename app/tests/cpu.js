// Claudio, the computer opponent: full best-of-3 matches against him in every draft mode and difficulty,
// with the human side played by script. Checks that he drafts, builds, bans and battles to the end without
// a single refused choice, and that he never sees hidden picks.
'use strict';
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 8126, BASE = `http://localhost:${PORT}/`;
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
	const page = await browser.newPage();
	await page.addInitScript(() => { window.ATWF_NO_AUTH = true; });
	await page.route(/gstatic\.com\/firebasejs/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
	await page.route(/pages\.dev|pokemonshowdown\.com|pokestats|githubusercontent/, r => r.fulfill({ status: 404, body: '' }));
	const errors = [], refused = [];
	page.on('pageerror', e => { if (!/play\(\) request was interrupted/.test(String(e))) errors.push(String(e)); });
	page.on('console', m => { const t = m.text(); if (/^Claudio/.test(t)) refused.push(t); });
	page.on('dialog', d => d.dismiss());
	try {
		await page.goto(BASE);
		await page.waitForFunction(() => typeof CPU !== 'undefined' && document.querySelector('#cpuBtn'));
		ok(true, 'menu shows "Play vs Claudio"');
		const games = [
			['innate', 'easy', 'singles'], ['innate', 'normal', 'singles'], ['innate', 'hard', 'singles'],
			['standard', 'hard', 'singles'], ['standard', 'normal', 'doubles'], ['legendary', 'hard', 'singles'],
			['mega', 'normal', 'singles'], ['generations', 'hard', 'singles'], ['fusion', 'hard', 'singles'], ['innate', 'hard', 'doubles'],
		];
		for (const [mode, level, format] of games) {
			refused.length = 0;
			const r = await page.evaluate(async ([mode, level, format]) => {
				const sleep = ms => new Promise(r => setTimeout(r, ms));
				CPU.fast = true; CPU.setLevel(level);
				await CPU.start('Ash');
				LOCAL.act('settings', { settings: { mode, rounds: 7, format, shinyOdds: 10, showPicks: false } }, 0); localRefresh();
				LOCAL.act('start', {}, 0); localRefresh();
				// the human side: first option every time
				const step = () => {
					const p = LOCAL.view(0).players[0];
					if (p.stage === 'done') return false;
					const a = (t, d = {}) => { LOCAL.act(t, d, 0); localRefresh(); };
					if (p.stage === 'roll') { try { a('roll'); } catch (e) { a('spin'); } }
					else if (p.stage === 'spin') a('spin');
					else if (p.stage === 'pickMon') a('pickMon', { index: 0 });
					else if (p.stage === 'chooseEvo') a('chooseEvo', { index: p.options.length - 1 });
					else if (p.stage === 'fuse') a('fuse', { body: 0, type: 1, ability: 2, abilityName: p.options[2].a[0] });
					else if (p.stage === 'pickInnate') { const k = p.innatePicks.findIndex(x => x === null); if (k >= 0) a('pickInnate', { slot: k, index: 0 }); else a('lockAbilities'); }
					else if (p.stage === 'pickAbility') {
						const slot = p.team.findIndex(e => !e.ability);
						if (p.team[slot].final.shiny) { const taken = p.team.filter(e => e.ability).map(e => e.ability.n), dead = (p.anyDead && p.anyDead[slot]) || []; a('pickAbility', { any: DATA.abil.find(x => !dead.includes(x.n) && !taken.includes(x.n)).n, slot }); }
						else a('pickAbility', { index: 0, slot });
					}
					return true;
				};
				// Claudio only sees what his seat may see: before the end, your picks are hidden from him
				let hiddenFromHim = true;
				for (let i = 0; i < 400; i++) {
					if (!step() && LOCAL.state.phase === 'done') break;
					const his = LOCAL.view(1).players[0];
					if (LOCAL.state.players[0].team.length && !his.hidden) hiddenFromHim = false;
					await sleep(5);
				}
				for (let i = 0; i < 200 && LOCAL.state.phase !== 'done'; i++) await sleep(25);
				if (LOCAL.state.phase !== 'done') return { err: 'draft did not finish: ' + JSON.stringify(LOCAL.view('all').players.map(p => p.stage)) };
				const hisTeam = LOCAL.state.players[1].team.map(e => `${e.final.n} (${e.ability.n})`);
				// wait for his build
				for (let i = 0; i < 400 && !CPU.sets; i++) await sleep(25);
				if (!CPU.sets) return { err: 'he never built his team' };
				const allMoves = CPU.sets.every(s => s.moves.filter(Boolean).length > 0);
				// the human builds with ✨ Recommend and brings the first 6 not banned
				await openBuilder(0);
				const rec = recommendTeam(); BUILD.sets = BUILD.team.map((e, i) => rec.sets[i] || BUILD.sets[i]);
				const myPicks = () => { const banned = myBans(0); return BUILD.team.map((e, i) => i).filter(i => !banned.includes(i)).slice(0, 6); };
				const ready = async () => { const p = myPicks(); return hbAction(0, 'ready', { team: battleSets(p), picks: p, avatar: null }); };
				let err = await ready();
				if (err) return { err: 'human ready: ' + err };
				let turns = 0, games = 0, bans = 0;
				for (let i = 0; i < 6000; i++) {
					const st = BT.status;
					if (st && (st.matchWinner === 0 || st.matchWinner === 1)) break;
					if (st && st.banPending && st.banPending.by === 0) { await hbAction(0, 'ban', { index: st.banPending.options[0].i }); bans++; continue; }
					if (st && st.banPending && st.banPending.by === 1) { bans += 0; }
					if (st && st.phase === 'over' && !st.banPending) { games++; err = await ready(); if (err && !/already/.test(err)) return { err: 'next game: ' + err }; continue; }
					const r = BT.req.p1;
					if (st && st.phase === 'battle' && r && !r.wait && !BT.chosen.p1) { await hbAction(0, 'choose', { choice: 'default' }); turns++; }
					await sleep(2);
				}
				const st = BT.status;
				return { done: st && (st.matchWinner === 0 || st.matchWinner === 1), winner: st && st.matchWinner, score: st && st.score, turns, hisTeam, allMoves, hiddenFromHim, bans: (st.bans[0].length + st.bans[1].length) };
			}, [mode, level, format]);
			const tag = `${mode}/${level}/${format}`;
			if (r.err) { ok(false, `${tag}: ${r.err}`); continue; }
			ok(r.done, `${tag}: full match vs Claudio (${r.score.join('–')}, ${r.winner === 1 ? 'Claudio' : 'Ash'} wins, ${r.turns} turns, ${r.bans} bans)`);
			ok(r.allMoves, `${tag}: Claudio built every Pokémon (${r.hisTeam.slice(0, 3).join(', ')}…)`);
			ok(r.hiddenFromHim, `${tag}: your picks stayed hidden from him during the draft`);
			ok(!refused.length, `${tag}: no refused choices${refused.length ? ': ' + refused.slice(0, 3).join(' | ') : ''}`);
		}
		// he talks: a bubble shows up (and stays quiet when switched off)
		const talk = await page.evaluate(async () => {
			localStorage.setItem('dr-cpu-talk', '1'); CPU.lastSay = 0; CPU.said.clear();
			CPU.say('battleStart', {}, true);
			const b = document.getElementById('cpuSay'), shown = !!b && b.classList.contains('on') && b.textContent.includes('Claudio');
			localStorage.setItem('dr-cpu-talk', '0'); b.classList.remove('on'); CPU.say('ko', { foe: 'Pikachu' }, true);
			const quiet = !b.classList.contains('on');
			localStorage.removeItem('dr-cpu-talk');
			return { shown, quiet, said: CPU.history.length };
		});
		ok(talk.shown && talk.quiet, `Claudio's speech bubble shows, and stays quiet when switched off (${talk.said} lines said during the matches)`);
		ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
	} catch (e) { ok(false, 'crashed: ' + e.message); }
	await browser.close(); server.close();
	console.log(failures ? `\n${failures} failed` : '\nall passed');
	process.exit(failures ? 1 : 0);
})();
