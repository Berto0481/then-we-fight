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
	await page.addInitScript(() => { window.ATWF_NO_AUTH = true; window.ATWF_NO_AUTO_REWARDS = true; });
	await page.route(/gstatic\.com\/firebasejs/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
	await page.route(/pages\.dev|pokemonshowdown\.com|pokestats|githubusercontent/, r => r.fulfill({ status: 404, body: '' }));
	const errors = [], refused = [];
	page.on('pageerror', e => { if (!/play\(\) request was interrupted/.test(String(e))) errors.push(String(e)); });
	page.on('console', m => { const t = m.text(); if (/^Claudio/.test(t)) refused.push(t); if (m.type() === 'error' && !/Failed to load resource/.test(t)) refused.push('console.error: ' + t.slice(0, 400)); });
	page.on('dialog', d => d.dismiss());
	try {
		await page.goto(BASE);
		await page.waitForFunction(() => typeof CPU !== 'undefined' && document.querySelector('#cpuBtn'));
		ok(true, 'menu shows "Play vs Claudio"');
		const games = [
			['innate', 'easy', 'singles'], ['innate', 'normal', 'singles'], ['innate', 'hard', 'singles'],
			['standard', 'hard', 'singles'], ['standard', 'normal', 'doubles'], ['legendary', 'hard', 'singles'],
			['mega', 'normal', 'singles'], ['generations', 'hard', 'singles'], ['fusion', 'hard', 'singles'], ['innate', 'hard', 'doubles'],
			['standard', 'expert', 'singles'], ['mega', 'expert', 'singles'], ['fusion', 'expert', 'singles'], ['standard', 'expert', 'doubles'],
		];
		// ✨ Draft help: on for Easy (a suggested pick, stars, the team panel), off by default on Hard, and a toggle
		const help = await page.evaluate(async () => {
			const sleep = ms => new Promise(r => setTimeout(r, ms));
			const out = {};
			for (const level of ['easy', 'hard']) {
				localStorage.removeItem('dr-help-cpu-' + level);
				CPU.fast = true; CPU.setLevel(level); await CPU.start('Ash');
				LOCAL.act('settings', { settings: { mode: 'innate', rounds: 4, format: 'singles', shinyOdds: 0 } }, 0); localRefresh();
				LOCAL.act('start', {}, 0); localRefresh();
				for (let i = 0; i < 50 && LOCAL.view(0).players[0].stage !== 'pickMon'; i++) { try { LOCAL.act('roll', {}, 0); localRefresh(); } catch (e) { /* */ } await sleep(20); }
				render();
				out[level] = { toggle: !!document.querySelector('.dh-toggle'), panel: !!document.querySelector('.dh-panel'), badges: document.querySelectorAll('.dh-badge').length, stars: document.querySelectorAll('[data-mon] .dh-stars').length, options: document.querySelectorAll('[data-mon]').length };
				if (level === 'hard') { document.querySelector('.dh-toggle').click(); out.hardOn = { panel: !!document.querySelector('.dh-panel'), badges: document.querySelectorAll('.dh-badge').length }; localStorage.removeItem('dr-help-cpu-hard'); }
				CPU.stop();
			}
			return out;
		});
		ok(help.easy.panel && help.easy.badges === 1 && help.easy.stars === help.easy.options && !help.hard.panel && help.hard.toggle && help.hardOn.panel && help.hardOn.badges === 1, `✨ Draft help: on for Easy (1 suggestion, stars on all ${help.easy.options}), off on Hard until switched on (${JSON.stringify(help)})`);
		// ✨ what an ability does for this Pokémon: Contrary/Triage/Intrepid Sword on Zapdos, Contrary on Serperior
		const fx = await page.evaluate(async () => {
			if (typeof loadMoveData === 'function') await loadMoveData();
			const P = s => DATA.allMons.find(p => p.s === s), z = P('zapdos'), f = a => DHELP.abEffect(a, z);
			const sleep = ms => new Promise(r => setTimeout(r, ms));
			for (let i = 0; i < 100 && !(f('Triage') && f('Triage').v > 0); i++) await sleep(100);
			return { contrary: f('Contrary'), triage: f('Triage'), sword: f('Intrepid Sword'), serp: DHELP.abEffect('Contrary', P('serperior')), lev: DHELP.abEffect('Levitate', P('gengar')), more: [['Intimidate', 'gyarados'], ['Multiscale', 'dragonite'], ['Regenerator', 'slowbro'], ['Drizzle', 'pelipper'], ['Swift Swim', 'kingdra'], ['Magic Guard', 'clefable'], ['Prankster', 'whimsicott'], ['Serene Grace', 'togekiss']].map(([a, m]) => [a, m, (DHELP.abEffect(a, P(m)) || {}).t || '']),
				score: DHELP.abScore('Triage', z, [], false, false) > DHELP.abScore('Contrary', z, [], false, false),
				eel: DHELP.abScore('Eelevate', P('volcanion'), [], false, false) > DHELP.abScore('Levitate', P('volcanion'), [], false, false) && /after each KO/.test((DHELP.abEffect('Eelevate', P('volcanion')) || {}).t || '') };
		});
		ok(fx.contrary && fx.contrary.v < 0 && /no attacks that lower/.test(fx.contrary.t) && /Intimidate/.test(fx.contrary.t) && fx.triage && /Roost/.test(fx.triage.t) && fx.triage.v > 0 && fx.sword && fx.sword.v < 0
			&& fx.serp && /Leaf Storm/.test(fx.serp.t) && fx.score && fx.eel && fx.more.every(x => x[2]) && /Roost/.test(fx.more[1][2]) && /U-turn|Teleport|Flip Turn/.test(fx.more[2][2]) && /Hurricane/.test(fx.more[3][2]) && /Air Slash/.test(fx.more[7][2]), `✨ abilities say what they do for this Pokémon (${JSON.stringify(fx)})`);
		for (const [mode, level, format] of games) {
			refused.length = 0;
			const r = await page.evaluate(async ([mode, level, format]) => {
				const sleep = ms => new Promise(r => setTimeout(r, ms));
				CPU.fast = true; CPU.setLevel(level); CPU.thinkMs = null; CPU.thinkMax = 0;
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
				return { done: st && (st.matchWinner === 0 || st.matchWinner === 1), winner: st && st.matchWinner, score: st && st.score, turns, hisTeam, allMoves, hiddenFromHim, bans: (st.bans[0].length + st.bans[1].length), think: CPU.thinkMs, thinkMax: CPU.thinkMax };
			}, [mode, level, format]);
			const tag = `${mode}/${level}/${format}`;
			if (r.err) { ok(false, `${tag}: ${r.err}`); continue; }
			ok(r.done, `${tag}: full match vs Claudio (${r.score.join('–')}, ${r.winner === 1 ? 'Claudio' : 'Ash'} wins, ${r.turns} turns, ${r.bans} bans)`);
			ok(r.allMoves, `${tag}: Claudio built every Pokémon (${r.hisTeam.slice(0, 3).join(', ')}…)`);
			ok(r.hiddenFromHim, `${tag}: your picks stayed hidden from him during the draft`);
			if (level === 'expert') ok(r.think != null && r.thinkMax < 6000, `${tag}: the look-ahead brain played (slowest turn ${r.thinkMax} ms)`);
			ok(!refused.length, `${tag}: no refused choices${refused.length ? ': ' + refused.slice(0, 3).join(' | ') : ''}`);
		}
		// forfeiting vs Claudio: no Battle Points (no farming by forfeiting), and quitting a match ends that level's streak
		const ff = await page.evaluate(async () => {
			const sleep = ms => new Promise(r => setTimeout(r, ms));
			if (!TCG.st) await TCG.load();
			const r = {};
			const ready = () => { const p = BUILD.team.map((e, i) => i).filter(i => !myBans(0).includes(i)).slice(0, 6); return hbAction(0, 'ready', { team: battleSets(p), picks: p, avatar: null }); };
			const playOut = async forfeit => {
				for (let i = 0; i < 6000; i++) {
					const st = BT.status;
					if (st && (st.matchWinner === 0 || st.matchWinner === 1)) return st;
					if (st && st.banPending && st.banPending.by === 0) { await hbAction(0, 'ban', { index: st.banPending.options[0].i }); continue; }
					if (st && ((st.phase === 'over' && !st.banPending) || (st.phase === 'waiting' && !st.ready[0] && !st.banPending))) { await ready(); await sleep(5); continue; }
					if (st && st.phase === 'battle') { if (forfeit) { await hbAction(0, 'forfeit'); continue; } const q = BT.req.p1; if (q && !q.wait && !BT.chosen.p1) await hbAction(0, 'choose', { choice: 'default' }); }
					await sleep(2);
				}
				return BT.status;
			};
			CPU.setLevel('hard');
			TCG.st.streak = { hard: 4 }; TCG.st.bonusDay = ''; TCG.st.cpuDay = ''; TCG.st.cpuBP = 0;
			let bp0 = TCG.st.bp;
			r.nm = await hbAction(0, 'newmatch'); r.s0 = JSON.stringify(BT.status && { p: BT.status.phase, rd: BT.status.ready, mw: BT.status.matchWinner, bp: BT.status.banPending }); const st1 = await playOut(true); await sleep(300); r.s1 = JSON.stringify(st1 && { p: st1.phase, mw: st1.matchWinner, sc: st1.score, ff: st1.forfeit });
			r.lost = st1.matchWinner === 1; r.forfeitBp = TCG.st.bp - bp0; r.streakAfter = TCG.st.streak.hard; r.bonusKept = TCG.st.bonusDay !== tcgToday();
			// a match left unfinished: starting the next one ends the streak
			TCG.st.streak = { hard: 3 };
			await hbAction(0, 'newmatch'); await ready(); for (let i = 0; i < 400 && BT.status.phase !== 'battle'; i++) await sleep(5);
			const first = TCG.st.cpuOpen && TCG.st.cpuOpen.id;
			r.keptMid = TCG.st.streak.hard === 3;
			HB.battle.ended = true; await hbAction(0, 'newmatch');   // walk away from it (as a new draft or leaving would)
			HB.battle = null; await ready(); for (let i = 0; i < 400 && BT.status.phase !== 'battle'; i++) await sleep(5);
			r.abandoned = TCG.st.streak.hard === 0 && TCG.st.cpuOpen && TCG.st.cpuOpen.id !== first;
			// immunities he has seen, only while they still hold (the Heatran game: Air Balloon, Water Absorb)
			{
				for (let i = 0; i < 1500 && !(HB.battle && HB.battle.battle && HB.battle.battle.p1.active[0] && HB.battle.battle.p2.active[0]); i++) { const q = BT.req.p1; if (q && q.teamPreview && !BT.chosen.p1) await hbAction(0, 'choose', { choice: 'default' }); await sleep(5); }
				const B = HB.battle.battle, me = B.p2.active[0], set = CPU.setFor(me), board = CPU.board(), Dx = cpuDex(), im = {};
				const heat = { species: 'Heatran', types: ['Fire', 'Steel'], hp: 1, fainted: false, level: 50, boosts: {}, status: '', tera: null, ability: null, st: CPU.baseStats('Heatran'), item: 'Air Balloon', abOff: false, grounded: false };
				im.balloon = CPU.damage(me, set, 'earthquake', heat, board) === 0;
				im.popped = CPU.damage(me, set, 'earthquake', { ...heat, item: '' }, board) > 0.3;
				im.gravity = CPU.damage(me, set, 'earthquake', heat, { ...board, gravity: true }) > 0.3;
				im.smack = CPU.damage(me, set, 'earthquake', { ...heat, grounded: true }, board) > 0.3;
				const wa = { ...heat, item: '', ability: 'Water Absorb' };
				const breaks = me.ability && ['Mold Breaker', 'Teravolt', 'Turboblaze'].includes(Dx.abilities.get(me.ability).name); // his own random Pokémon may break through
				im.absorb = CPU.immune({ ability: 'pressure' }, Dx.moves.get('surf'), wa, { ...board, nGas: false }) === 'Water Absorb' && (breaks ? CPU.damage(me, set, 'surf', wa, { ...board, nGas: false }) > 0 : CPU.damage(me, set, 'surf', wa, { ...board, nGas: false }) === 0);
				im.nGas = CPU.immune({ ability: 'pressure' }, Dx.moves.get('surf'), wa, { ...board, nGas: true }) === false;
				im.gastro = CPU.immune({ ability: 'pressure' }, Dx.moves.get('surf'), { ...wa, abOff: true }, { ...board, nGas: false }) === false;
				const calm = { ...board, nGas: false }; // his own random Pokémon may have Neutralizing Gas
				im.mold = CPU.immune({ ability: 'moldbreaker' }, Dx.moves.get('surf'), wa, calm) === false && CPU.immune({ ability: 'pressure' }, Dx.moves.get('surf'), wa, calm) === 'Water Absorb';
				// the log line with no "of" now teaches him the ability, for his whole team
				const p1 = B.p1.active[0], at = CPU.logAt, was = CPU.seen.abilities[p1.species.name];
				BT.logs.p2.push(`|-immune|p1a: ${p1.name}|[from] ability: Water Absorb`); CPU.readLog();
				im.read = CPU.seen.abilities[p1.species.name] === 'Water Absorb';
				const eel = { ...heat, item: '', ability: 'Eelevate' }, calm2 = { ...board, nGas: false };
				im.eel = CPU.immune({ ability: 'pressure' }, Dx.moves.get('earthquake'), eel, calm2) === 'Eelevate' && CPU.immune({ ability: 'pressure' }, Dx.moves.get('earthquake'), eel, { ...calm2, gravity: true }) === false;
				BT.logs.p2.pop(); CPU.logAt = at; if (was) CPU.seen.abilities[p1.species.name] = was; else delete CPU.seen.abilities[p1.species.name];
				// your U-turn this turn: he knows the one on the field is leaving (until it has switched, or a new turn starts)
				const L = BT.logs.p2, n0 = L.length, pv = [];
				L.push(`|move|p1a: ${p1.name}|U-turn|p2a: x`); pv.push(CPU.foePivoting() === true);
				L.push(`|-damage|p2a: x|0 fnt`); pv.push(CPU.foePivoting() === true);
				L.push(`|switch|p1a: ${p1.name}|${p1.species.name}, L50|100/100|[from] U-turn`); pv.push(CPU.foePivoting() === false);
				L.length = n0; L.push(`|move|p1a: ${p1.name}|Tackle|p2a: x`); pv.push(CPU.foePivoting() === false);
				L.length = n0; L.push(`|move|p1a: ${p1.name}|U-turn|p2a: x`, '|turn|9'); pv.push(CPU.foePivoting() === false);
				L.length = n0; CPU.logAt = at;
				im.pivot = pv.every(Boolean);
				r.imm = im;
			}
			// and a match played to the end pays and clears the open one
			bp0 = TCG.st.bp; const st3 = await playOut(false); await sleep(300);
			r.played = TCG.st.bp > bp0 && !TCG.st.cpuOpen && st3.matchWinner !== undefined;
			return r;
		});
		ok(ff.lost && ff.forfeitBp === 0 && ff.streakAfter === 0 && ff.bonusKept, `forfeiting vs Claudio gives no Battle Points (not even the first-match bonus) and ends the streak (${JSON.stringify(ff)})`);
		ok(ff.keptMid && ff.abandoned, 'leaving a Claudio match unfinished ends that level\'s streak when the next one starts');
		ok(ff.imm && Object.values(ff.imm).every(Boolean), `Claudio counts immunities he has seen as 0 damage only while they hold: Air Balloon (until popped, Gravity, Smack Down), Water Absorb (unless Neutralizing Gas, Gastro Acid, Mold Breaker), read from the log; and he sees your U-turn coming (${JSON.stringify(ff.imm)})`);
		ok(ff.played, 'a match played to the end still pays');

		// match history: Claudio matches show up (labelled), with 💾 Save team
		const hist = await page.evaluate(() => {
			const list = loadHistory().filter(m => m.vs === 'claudio');
			const box = document.createElement('div'); box.innerHTML = historyHTML(); document.body.appendChild(box);
			const shown = box.querySelectorAll('[data-saveteam]').length, label = /vs Claudio \((Easy|Normal|Hard)\)/.test(box.textContent);
			box.remove();
			return { n: list.length, withTeam: list.filter(m => m.team && m.team.entries && m.team.sets).length, shown, label, ids: list.every(m => m.id.startsWith('cpu-')) };
		});
		ok(hist.n >= 10 && hist.ids && hist.label, `match history keeps Claudio matches (${hist.n}), labelled "vs Claudio (level)"`);
		ok(hist.withTeam === hist.n && hist.shown === hist.n, 'each one remembers its team and builds, with a 💾 Save team button');
		// save a team from history, then play it again on Hard
		const st1 = await page.evaluate(async () => {
			localStorage.removeItem('dr-saved-teams');
			const m = loadHistory().find(x => x.vs === 'claudio' && x.team.rules.mode === 'innate' && x.team.rules.format !== 'doubles');
			const box = document.createElement('div'); box.innerHTML = historyHTML(m.id); document.body.appendChild(box); bindHistory(box);
			box.querySelector('[data-saveteam]').click(); box.remove();
			document.querySelector('#stName').value = 'Mei\'s first team';
			document.querySelector('#stSave').click();
			const t = CPU.teams()[0];
			return { saved: CPU.teams().length, name: t && t.name, mons: t && t.entries.map(e => e.final.n + '/' + e.ability.n), sets: t && t.sets.map(x => x.moves.join('+')), rules: t && t.rules };
		});
		ok(st1.saved === 1 && st1.name === "Mei's first team", `saved "${st1.name}" (${(st1.mons || []).slice(0, 3).join(', ')}…)`);
		const replay = await page.evaluate(async () => {
			leaveOnline(); render();
			if (document.querySelector('#menuName')) document.querySelector('#menuName').value = 'Ash';
			const btn = document.querySelector('#cpuTeams'); if (!btn) return { err: 'no "My saved teams" button' };
			btn.click();
			document.querySelector('[data-stlvl="hard"]').click();
			const lit = [...document.querySelectorAll('[data-stlvl]')].map(b => b.classList.contains('primary') ? b.dataset.stlvl : '').join('');
			if (lit !== 'hard') return { err: `the chosen difficulty isn't highlighted (${lit})` };
			document.querySelector('[data-stplay]').click();
			for (let i = 0; i < 100 && !(MODE === 'cpu' && LOCAL && LOCAL.state.phase !== 'lobby'); i++) await new Promise(r => setTimeout(r, 50));
			const me = LOCAL.state.players[0];
			const out = { level: CPU.level, stage: me.stage, mons: me.team.map(e => e.final.n + '/' + e.ability.n), rules: LOCAL.state.settings.mode + '/' + LOCAL.state.settings.rounds };
			for (let i = 0; i < 400 && LOCAL.state.phase !== 'done'; i++) await new Promise(r => setTimeout(r, 25));
			const line = m => { const f = DATA.allMons.find(x => x.s === m.s) || DATA.allMons.find(x => x.n === m.n); return f && f.f; };
			const mine = new Set(me.team.flatMap(e => [e.mon, e.final]).map(line).filter(Boolean)); // a Pokémon with no line on record matches nothing
			const hit = LOCAL.state.players[1].team.filter(e => mine.has(line(e.final)) || mine.has(line(e.mon)));
			out.claudioClean = !hit.length; if (hit.length) out.clash = hit.map(e => e.final.n + '/' + line(e.final));
			await openBuilder(0);
			out.builds = BUILD.sets.map(x => x.moves.join('+'));
			return out;
		});
		ok(!replay.err && replay.level === 'hard' && replay.stage === 'done', `"Play" starts vs Hard Claudio with her team already drafted ${replay.err || ''}`);
		ok(JSON.stringify(replay.mons) === JSON.stringify(st1.mons) && replay.rules === `${st1.rules.mode}/${st1.rules.rounds}`, 'same Pokémon, abilities and rules');
		ok(JSON.stringify(replay.builds) === JSON.stringify(st1.sets), 'her builds load into the builder');
		ok(replay.claudioClean, `Claudio drafted a fresh team without her Pokémon or their lines${replay.clash ? ` (${replay.clash.join(', ')} vs ${replay.mons.join(', ')})` : ''}`);
		// up to 5: the 6th asks which to replace
		const cap = await page.evaluate(() => {
			const t = CPU.teams()[0];
			CPU.setTeams([1, 2, 3, 4, 5].map(i => ({ ...t, id: 'x' + i, name: 'Team ' + i })));
			CPU.saveTeamDialog({ rules: t.rules, entries: t.entries, sets: t.sets });
			const choices = document.querySelectorAll('input[name="stRep"]').length;
			document.querySelector('#stSave').click(); // nothing picked: refused
			const still = CPU.teams().length === 5 && !!document.querySelector('#stSave');
			document.querySelector('input[name="stRep"][value="x3"]').click();
			document.querySelector('#stName').value = 'New one';
			document.querySelector('#stSave').click();
			const names = CPU.teams().map(x => x.name);
			localStorage.removeItem('dr-saved-teams');
			return { choices, still, names };
		});
		ok(cap.choices === 5 && cap.still && cap.names.length === 5 && cap.names[0] === 'New one' && !cap.names.includes('Team 3'), `5 teams max: a 6th replaces the one she picks (${cap.names.join(', ')})`);

		// a refresh mid-match: the home screen offers Resume / Abandon, and Resume brings back the exact same match
		const humanStep = `(() => {
			const p = LOCAL.view(0).players[0];
			if (p.stage === 'done') return false;
			const a = (t, d = {}) => { LOCAL.act(t, d, 0); localRefresh(); };
			if (p.stage === 'roll') a('roll'); else if (p.stage === 'pickMon') a('pickMon', { index: 0 }); else if (p.stage === 'chooseEvo') a('chooseEvo', { index: p.options.length - 1 });
			else if (p.stage === 'pickInnate') { const k = p.innatePicks.findIndex(x => x === null); if (k >= 0) a('pickInnate', { slot: k, index: 0 }); else a('lockAbilities'); }
			return true;
		})()`;
		const snapshot = () => page.evaluate(() => ({
			phase: LOCAL.state.phase, stages: LOCAL.state.players.map(p => p.stage),
			teams: LOCAL.state.players.map(p => p.team.map(e => e.final ? e.final.n + '/' + (e.ability ? e.ability.n : '') : '?').join(',')),
			score: BT.status ? BT.status.score.join('-') : null, game: BT.status ? BT.status.game : null, turn: HB && HB.battle && HB.battle.battle ? HB.battle.battle.turn : null,
			bans: BT.status ? JSON.stringify(BT.status.bans) : null, banPending: BT.status ? JSON.stringify(BT.status.banPending) : null,
			sets: CPU.sets ? CPU.sets.map(x => x.moves.join('+')).join('|') : null, mode: MODE,
		}));
		const refreshAndResume = async () => {
			await page.evaluate(() => new Promise(r => setTimeout(r, 600))); // the save runs a moment after each change
			await page.reload();
			await page.waitForFunction(() => typeof CPU !== 'undefined' && document.querySelector('#cpuBtn'));
			const card = await page.evaluate(() => { const c = document.querySelector('.cpuresume'); return c ? c.textContent : null; });
			await page.evaluate(() => { CPU.fast = true; });
			await page.click('#cpuResume');
			await page.waitForFunction(() => MODE === 'cpu' && S && S.players[1]);
			await page.evaluate(() => new Promise(r => setTimeout(r, 400)));
			return card;
		};
		// 1. mid-draft
		await page.evaluate(async step => { CPU.fast = true; CPU.setLevel('hard'); await CPU.start('Ash');
			LOCAL.act('settings', { settings: { mode: 'innate', rounds: 7, format: 'singles', shinyOdds: 0 } }, 0); localRefresh(); LOCAL.act('start', {}, 0); localRefresh();
			for (let i = 0; i < 5; i++) { eval(step); await new Promise(r => setTimeout(r, 30)); } }, humanStep);
		let before = await snapshot();
		refused.length = 0;
		let card = await refreshAndResume();
		let after = await snapshot();
		ok(!!card && /Standard, Hard/.test(card) && /draft in progress/.test(card), `refresh mid-draft: home screen offers to resume ("${(card || '').replace(/\s+/g, ' ').trim().slice(0, 80)}")`);
		ok(after.mode === 'cpu' && after.teams[0] === before.teams[0] && after.stages[0] === before.stages[0], 'resume mid-draft: your picks and stage are back');
		// 2. finish the draft, build (Claudio built too), refresh before the battle
		await page.evaluate(async step => { for (let i = 0; i < 200; i++) { if (!eval(step) && LOCAL.state.phase === 'done') break; await new Promise(r => setTimeout(r, 10)); }
			for (let i = 0; i < 200 && !CPU.sets; i++) await new Promise(r => setTimeout(r, 25)); }, humanStep);
		before = await snapshot();
		card = await refreshAndResume();
		after = await snapshot();
		ok(/team building/.test(card || '') && after.teams.join() === before.teams.join() && after.sets === before.sets && !!after.sets, 'refresh while building: both teams and Claudio\'s builds are back');
		// 3. into the battle: a few turns, refresh, same turn and score
		const battleTurns = n => page.evaluate(async n => {
			if (!BT.status || BT.status.phase !== 'battle') {
				await openBuilder(0); const rec = recommendTeam(); BUILD.sets = BUILD.team.map((e, i) => rec.sets[i] || BUILD.sets[i]);
				const picks = BUILD.team.map((e, i) => i).filter(i => !myBans(0).includes(i)).slice(0, 6);
				await hbAction(0, 'ready', { team: battleSets(picks), picks, avatar: null });
			}
			let done = 0;
			for (let i = 0; i < 3000 && done < n; i++) {
				const st = BT.status;
				if (st && (st.matchWinner === 0 || st.matchWinner === 1)) break;
				if (st && st.banPending) break;
				const r = BT.req.p1;
				if (st && st.phase === 'battle' && r && !r.wait && !BT.chosen.p1) { await hbAction(0, 'choose', { choice: 'default' }); done++; }
				await new Promise(r => setTimeout(r, 3));
			}
			return done;
		}, n);
		await battleTurns(4);
		before = await snapshot();
		card = await refreshAndResume();
		after = await snapshot();
		ok(/game 1/.test(card || '') && after.turn === before.turn && after.score === before.score && after.teams.join() === before.teams.join(), `refresh mid-battle: back on turn ${after.turn}, score ${after.score}`);
		// 4. play until a ban is pending (or the match ends), refresh there too, then finish the match
		await battleTurns(500);
		before = await snapshot();
		card = await refreshAndResume();
		after = await snapshot();
		ok(after.score === before.score && after.bans === before.bans && after.banPending === before.banPending, `refresh after game ${before.game - (before.banPending !== 'null' ? 0 : 0)} (${before.score}${before.banPending !== 'null' ? ', ban pending' : ''}): score and bans are back`);
		const end = await page.evaluate(async () => {
			for (let i = 0; i < 8000; i++) {
				const st = BT.status;
				if (st && (st.matchWinner === 0 || st.matchWinner === 1)) break;
				if (st && st.banPending && st.banPending.by === 0) { await hbAction(0, 'ban', { index: st.banPending.options[0].i }); continue; }
				if (st && st.phase === 'over' && !st.banPending) { if (!BUILD || BUILD.seat !== 0 || !BUILD.sets.every(x => x.moves.some(Boolean))) { await openBuilder(0); const rec = recommendTeam(); BUILD.sets = BUILD.team.map((e, i) => rec.sets[i] || BUILD.sets[i]); } const picks = BUILD.team.map((e, i) => i).filter(i => !myBans(0).includes(i)).slice(0, 6); await hbAction(0, 'ready', { team: battleSets(picks), picks, avatar: null }); continue; }
				if (st && st.phase === 'waiting' && !st.ready[0] && !st.banPending) { if (!BUILD || BUILD.seat !== 0 || !BUILD.sets.every(x => x.moves.some(Boolean))) { await openBuilder(0); const rec = recommendTeam(); BUILD.sets = BUILD.team.map((e, i) => rec.sets[i] || BUILD.sets[i]); } const picks = BUILD.team.map((e, i) => i).filter(i => !myBans(0).includes(i)).slice(0, 6); await hbAction(0, 'ready', { team: battleSets(picks), picks, avatar: null }); continue; }
				const r = BT.req.p1;
				if (st && st.phase === 'battle' && r && !r.wait && !BT.chosen.p1) await hbAction(0, 'choose', { choice: 'default' });
				await new Promise(r => setTimeout(r, 3));
			}
			await new Promise(r => setTimeout(r, 700));
			return { done: BT.status && BT.status.matchWinner !== null && BT.status.matchWinner !== undefined, saveGone: !CPU.saved(), st: BT.status && { phase: BT.status.phase, ready: BT.status.ready, score: BT.status.score, bp: BT.status.banPending, mw: BT.status.matchWinner }, req: !!BT.req.p2, chosen: BT.chosen, sets: !!CPU.sets, timer: !!CPU.timer, busy: CPU.busy };
		});
		ok(end.done && end.saveGone, 'the resumed match plays to the end, and the save is cleared when it ends' + (end.done && end.saveGone ? '' : ' ' + JSON.stringify(end) + ' ' + refused.slice(0, 3).join(' | ')));
		// 5. Abandon clears it; starting a new match replaces it
		await page.evaluate(async step => { await CPU.start('Ash'); LOCAL.act('start', {}, 0); localRefresh(); eval(step); }, humanStep);
		await page.evaluate(() => new Promise(r => setTimeout(r, 600)));
		await page.reload();
		await page.waitForFunction(() => typeof CPU !== 'undefined' && document.querySelector('#cpuAbandon'));
		await page.click('#cpuAbandon');
		const gone = await page.evaluate(() => !CPU.saved() && !document.querySelector('.cpuresume'));
		ok(gone, 'Abandon removes the unfinished match');

		// he talks: a bubble shows up (and stays quiet when switched off)
		const talk = await page.evaluate(async () => {
			const said = (CPU.history || []).length;
			await CPU.start('Ash');
			localStorage.setItem('dr-cpu-talk', '1'); CPU.lastSay = 0; CPU.said.clear();
			CPU.say('battleStart', {}, true);
			const b = document.getElementById('cpuSay'), shown = !!b && b.classList.contains('on') && b.textContent.includes('Claudio');
			localStorage.setItem('dr-cpu-talk', '0'); b.classList.remove('on'); CPU.say('ko', { foe: 'Pikachu' }, true);
			const quiet = !b.classList.contains('on');
			localStorage.removeItem('dr-cpu-talk');
			return { shown, quiet, said: Math.max(said, CPU.history.length) };
		});
		ok(talk.shown && talk.quiet, `Claudio's speech bubble shows, and stays quiet when switched off (${talk.said} lines said during the matches)`);
		ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
	} catch (e) { ok(false, 'crashed: ' + e.message); }
	await browser.close(); server.close();
	console.log(failures ? `\n${failures} failed` : '\nall passed');
	process.exit(failures ? 1 : 0);
})();
