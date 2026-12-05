// In-app battles: Showdown's battle simulator runs in the host's browser (or yours, in test mode), and each
// player watches it in Showdown's own battle viewer (battle-view.html) and picks moves here.
// Seat 0 (the host) is p1, seat 1 is p2.
'use strict';

const BT = {
	open: false,
	status: null, // { phase: 'waiting' | 'battle' | 'over', ready: [bool, bool], score: [n, n], game, names, doubles, winner }
	logs: { p1: [], p2: [] }, // protocol lines each side has seen
	req: { p1: null, p2: null }, // what each side has to choose now
	chosen: { p1: false, p2: false }, // sent a choice, waiting for the other player
	plan: [], // doubles: choices so far this turn, one per active slot
	pendingTarget: null, // doubles: { slot, move } waiting for a target
	tera: false,
	order: [], // team preview: chosen order
	view: { side: null, sent: 0, idle: true, ready: false, plain: false },
	muted: localStorage.getItem('dr-mute') !== '0',
};
let HB = null; // host only: { teams: [sets|null, sets|null], battle, seed, inputLog, score, game, doubles }
let engineLoad = null;

const sideOf = seat => seat === 0 ? 'p1' : 'p2';
const battleSeat = () => MODE === 'test' ? testSeat : MODE === 'host' ? 0 : 1;
const battleOK = () => ['host', 'guest', 'test'].includes(MODE);
const runsBattles = () => MODE === 'host' || MODE === 'test';

function loadBattleEngine() {
	if (window.DraftBattleEngine) return Promise.resolve();
	if (!engineLoad) engineLoad = new Promise((resolve, reject) => {
		const s = document.createElement('script');
		s.src = 'battle/battle-engine.js?v=__BUILD__';
		s.onload = resolve;
		s.onerror = () => { engineLoad = null; reject(new Error('engine')); };
		document.head.appendChild(s);
	});
	return engineLoad;
}

// ---------- host side: runs the battle ----------
function hbInit() {
	if (!HB) HB = { teams: [null, null], battle: null, seed: null, inputLog: [], score: [0, 0], game: 1, doubles: false, winner: null };
	return HB;
}
function hbStatus() {
	const h = hbInit();
	return {
		phase: h.battle ? (h.battle.ended ? 'over' : 'battle') : 'waiting',
		ready: [!!h.teams[0], !!h.teams[1]],
		score: h.score.slice(), game: h.game, doubles: h.doubles, winner: h.winner,
		names: [S.players[0] ? S.players[0].name : 'Player 1', S.players[1] ? S.players[1].name : 'Player 2'],
	};
}
function hbSave() {
	if (MODE !== 'host') return;
	const h = HB;
	try { localStorage.setItem('dr-battle', JSON.stringify({ code: NET.code, teams: h.teams, seed: h.seed, inputLog: h.inputLog, score: h.score, game: h.game, doubles: h.doubles, winner: h.winner, counted: h.counted })); } catch {}
}
async function hbStart(replay) {
	const h = HB;
	await loadBattleEngine();
	h.doubles = S.settings.format === 'doubles';
	BT.logs = { p1: [], p2: [] }; BT.req = { p1: null, p2: null }; BT.chosen = { p1: false, p2: false };
	h.lastSent = { p1: 0, p2: 0 };
	const names = hbStatus().names;
	h.battle = new DraftBattleEngine.DraftBattle({
		doubles: h.doubles, seed: h.seed || undefined,
		p1: { name: names[0], team: JSON.parse(JSON.stringify(h.teams[0])) },
		p2: { name: names[1], team: JSON.parse(JSON.stringify(h.teams[1])) },
		onOutput: (who, text) => {
			if ((who === 'p1' || who === 'p2') && text) BT.logs[who].push(...text.split('\n'));
			if (who.endsWith('error')) toast(text.replace(/^\[[^\]]*\] /, ''));
		},
		onRequest: (who, req) => { BT.req[who] = req; BT.chosen[who] = false; },
		onEnd: info => {
			h.winner = info.winner || null;
			if (!h.counted) {
				h.counted = true;
				if (h.winner === names[0]) h.score[0]++; else if (h.winner === names[1]) h.score[1]++;
			}
		},
	});
	h.seed = h.battle.seed;
	if (replay) for (const [who, choice] of replay) h.battle.choose(who, choice); // after a refresh: rebuild the same battle
	h.inputLog = h.battle.inputLog;
}
async function hbAction(seat, action, data = {}) {
	const h = hbInit(), side = sideOf(seat);
	if (action === 'ready') {
		if (h.battle && !h.battle.ended) return 'The battle already started.';
		if (h.battle && h.battle.ended) { h.battle = null; h.teams = [null, null]; h.seed = null; h.inputLog = []; h.winner = null; h.counted = false; h.game++; }
		if (!Array.isArray(data.team) || !data.team.length) return 'Your team is empty.';
		h.teams[seat] = data.team;
		if (h.teams[0] && h.teams[1]) {
			try { await hbStart(); } catch (e) { console.error(e); h.battle = null; return "Couldn't load the battle engine. Check your connection and try again."; }
		}
	} else if (action === 'unready') {
		if (h.battle && !h.battle.ended) return 'The battle already started.';
		h.teams[seat] = null;
	} else if (action === 'choose') {
		if (!h.battle) return 'No battle yet.';
		BT.chosen[side] = true; // (a finished turn sends new requests right away, which clears this)
		const err = h.battle.choose(side, String(data.choice || ''));
		if (err) { BT.chosen[side] = false; return err.replace(/^\[[^\]]*\] /, ''); }
	} else if (action === 'undo') {
		if (!h.battle) return null;
		h.battle.undo(side);
		BT.chosen[side] = false;
	} else if (action === 'forfeit') {
		if (!h.battle || h.battle.ended) return null;
		h.battle.forfeit(side);
	} else if (action === 'sync') {
		// guest reconnected or reloaded: resend everything
		if (h.lastSent) h.lastSent.p2 = 0;
	}
	hbSave();
	hbBroadcast();
	return null;
}
function hbBroadcast() {
	const h = HB, status = hbStatus();
	BT.status = status;
	if (!BT.open && S) render();
	if (MODE === 'host' && NET.conn && NET.conn.open) {
		const from = (h.lastSent && h.lastSent.p2) || 0;
		NET.conn.send({ type: 'battle', status, from, lines: BT.logs.p2.slice(from), req: BT.req.p2, chosen: BT.chosen.p2 });
		if (h.lastSent) h.lastSent.p2 = BT.logs.p2.length;
	}
	renderBattle();
}
// restore a battle after the host refreshes the page
async function hbRestore() {
	let saved = null;
	try { saved = JSON.parse(localStorage.getItem('dr-battle') || 'null'); } catch {}
	if (!saved || saved.code !== NET.code || !S || S.phase !== 'done') return;
	HB = { teams: saved.teams, battle: null, seed: saved.seed, inputLog: [], score: saved.score || [0, 0], game: saved.game || 1, doubles: !!saved.doubles, winner: saved.winner || null, counted: !!saved.counted };
	if (saved.teams[0] && saved.teams[1] && saved.seed) {
		try { await hbStart(saved.inputLog || []); } catch (e) { console.error(e); } // (a game that already ended was counted before: HB.counted stops a double count)
	}
	BT.status = hbStatus();
}
function hbReset() { HB = null; BT.status = null; BT.logs = { p1: [], p2: [] }; BT.req = { p1: null, p2: null }; try { localStorage.removeItem('dr-battle'); } catch {} }

// ---------- guest side ----------
function guestBattle(msg) {
	BT.status = msg.status;
	if (msg.from === 0 || msg.from === BT.logs.p2.length) {
		if (msg.from === 0 && BT.logs.p2.length && msg.lines.length < BT.logs.p2.length) BT.view.side = null; // new battle: reset the viewer
		BT.logs.p2 = msg.from === 0 ? msg.lines.slice() : BT.logs.p2.concat(msg.lines);
		if (msg.from === 0) BT.view.sent = 0, BT.view.side = null;
	} else {
		NET.conn.send({ type: 'battle-act', action: 'sync' }); // missed something: ask for everything again
		return;
	}
	BT.req.p2 = msg.req; BT.chosen.p2 = !!msg.chosen;
	if (BT.status && BT.status.phase !== 'waiting' && !BT.open && document.querySelector('#builder').style.display !== 'none') openBattle();
	if (!BT.open && typeof render === 'function' && S) render();
	renderBattle();
}
const guestPending = new Map();
let guestMsgId = 0;
function battleAct(action, data = {}) {
	if (runsBattles()) return hbAction(battleSeat(), action, data).then(err => { if (err) toast(err); return !err; });
	if (!NET.conn || !NET.conn.open) { toast('Not connected to the host.'); return Promise.resolve(false); }
	const id = ++guestMsgId;
	NET.conn.send({ type: 'battle-act', id, action, data });
	return new Promise(resolve => {
		guestPending.set(id, resolve);
		setTimeout(() => { if (guestPending.has(id)) { guestPending.delete(id); toast('The host did not answer.'); resolve(false); } }, 10000);
	});
}
function guestBattleResult(msg) {
	const r = guestPending.get(msg.id);
	if (!r) return;
	guestPending.delete(msg.id);
	if (msg.error) toast(msg.error);
	r(!msg.error);
}

// ---------- opening the battle screen ----------
function battleSets() { // the team builder's sets, in the simulator's format
	return BUILD.team.map((e, i) => {
		const set = BUILD.sets[i];
		return {
			name: '', species: e.final.n, item: set.item || '', ability: e.ability.n,
			moves: set.moves.map(m => m.trim()).filter(Boolean), nature: set.nature || 'Serious',
			evs: { ...set.evs }, ivs: { ...set.ivs }, level: set.level || 50, gender: '',
			shiny: !!e.final.shiny, teraType: set.tera || e.final.t[0],
			...(e.fusion ? { fusionTypes: e.final.t.slice() } : {}),
		};
	});
}
async function pressBattle() {
	if (!battleOK()) return toast('Battles work in online play and test mode.');
	const issues = problems();
	if (issues.length) return toast(`Fix your team first: ${issues[0]}`);
	if (MODE === 'test' && BUILD.seat !== testSeat) testSeat = BUILD.seat;
	saveSets();
	if (runsBattles()) toast('Loading the battle engine…');
	const ok = await battleAct('ready', { team: battleSets() });
	if (ok) openBattle();
}
function openBattle() {
	BT.open = true;
	closePicker && closePicker();
	$('builder').style.display = 'none';
	document.querySelector('main').style.display = 'none';
	$('battle').style.display = '';
	BT.view.side = null; // (re)load the viewer for this seat
	renderBattle(true);
	window.scrollTo(0, 0);
}
function closeBattle() {
	BT.open = false;
	$('battle').style.display = 'none';
	if (BUILD) { $('builder').style.display = ''; renderBuilder(); } else document.querySelector('main').style.display = '';
}

// ---------- the viewer iframe ----------
window.addEventListener('message', e => {
	const d = e.data || {};
	if (d.from !== 'battle-view') return;
	if (d.ev === 'ready') { BT.view.ready = true; BT.view.plain = !!d.plain; BT.view.side = null; syncViewer(); }
	else if (d.ev === 'idle') { BT.view.idle = true; renderControls(); }
	else if (d.ev === 'busy') { BT.view.idle = false; renderControls(); }
	else if (d.ev === 'size' && $('bview')) $('bview').style.height = Math.max(240, Math.ceil(d.height)) + 'px';
});
function viewerWin() { const f = $('bview'); return f && f.contentWindow; }
function syncViewer() {
	const w = viewerWin();
	if (!w || !BT.view.ready || !BT.status || BT.status.phase === 'waiting') return;
	const side = sideOf(battleSeat()), log = BT.logs[side];
	if (BT.view.side !== side || BT.view.game !== BT.status.game || BT.view.sent > log.length) {
		BT.view.side = side; BT.view.game = BT.status.game; BT.view.sent = log.length; BT.view.idle = false;
		w.postMessage({ cmd: 'mute', on: BT.muted }, '*');
		BT.view.req = null;
		w.postMessage({ cmd: 'reset', side, lines: log.slice() }, '*');
	} else if (BT.view.sent < log.length) {
		const lines = log.slice(BT.view.sent);
		BT.view.sent = log.length; BT.view.idle = false;
		w.postMessage({ cmd: 'add', lines }, '*');
	}
	const req = BT.req[side];
	if (req && req.side && BT.view.req !== req) { BT.view.req = req; w.postMessage({ cmd: 'request', req }, '*'); }
}

// ---------- rendering ----------
function teamEntries(seat) { return (S.players[seat] && S.players[seat].team) || []; }
function monFromDetails(seat, details) { // our drafted Pokémon (for sprites), from a Showdown "details" string
	const name = details.split(',')[0];
	return teamEntries(seat).map(e => e.final).find(f => f && (f.n === name || name.startsWith(f.n.split('-')[0]))) || null;
}
const hpText = cond => { if (!cond) return ''; if (cond.endsWith(' fnt')) return 'fainted'; const [hp] = cond.split(' '); const [a, b] = hp.split('/').map(Number); return b ? Math.max(1, Math.round(a / b * 100)) + '%' : hp; };
function renderBattle(forceFrame) {
	if (!BT.open) return;
	const st = BT.status || (runsBattles() ? hbStatus() : null);
	const seat = battleSeat();
	const head = $('battleHead');
	if (!head || forceFrame) {
		$('battle').innerHTML = `
			<div class="panel bbar" id="battleHead"></div>
			<div class="panel bviewwrap" id="bviewwrap"><iframe id="bview" title="Battle" src="battle-view.html?v=__BUILD__"></iframe></div>
			<div class="panel" id="bcontrols"></div>`;
		BT.view.ready = false;
	}
	const names = st ? st.names : ['Player 1', 'Player 2'];
	$('battleHead').innerHTML = `<button id="btBack">← Team builder</button>
		<div style="flex:1;text-align:center"><h2 style="margin:0">${esc(names[0])} <span class="score">${st ? st.score[0] : 0} – ${st ? st.score[1] : 0}</span> ${esc(names[1])}</h2>
		<div class="note">Game ${st ? st.game : 1}${st && st.doubles ? ' · Doubles' : ''}${MODE === 'test' ? ` · playing as <b>${esc(names[seat])}</b>` : ''}</div></div>
		${MODE === 'test' ? `<button id="btSwap">Play as ${esc(names[1 - seat])}</button>` : ''}
		<button id="btMute" title="Battle music and sounds">${BT.muted ? '🔇 Sound off' : '🔊 Sound on'}</button>`;
	$('btBack').onclick = closeBattle;
	$('btMute').onclick = () => { BT.muted = !BT.muted; localStorage.setItem('dr-mute', BT.muted ? '1' : '0'); const w = viewerWin(); if (w) w.postMessage({ cmd: 'mute', on: BT.muted }, '*'); renderBattle(); };
	if ($('btSwap')) $('btSwap').onclick = () => { testSeat = 1 - testSeat; BT.plan = []; BT.order = []; BT.pendingTarget = null; renderBattle(); };
	$('bviewwrap').style.display = st && st.phase !== 'waiting' ? '' : 'none';
	syncViewer();
	renderControls();
}
function renderControls() {
	const box = $('bcontrols');
	if (!box || !BT.open) return;
	const st = BT.status, seat = battleSeat(), side = sideOf(seat), names = st ? st.names : ['', ''];
	const req = BT.req[side];
	let html = '';
	if (!st || st.phase === 'waiting') {
		const mine = st && st.ready[seat], theirs = st && st.ready[1 - seat];
		html = `<h2 class="center">${mine ? `Waiting for ${esc(names[1 - seat])} to press Battle!` : 'Press Battle! in your team builder'}</h2>
			<div class="center sub">${mine ? 'Your team is locked in.' : ''} ${theirs ? `${esc(names[1 - seat])} is ready.` : ''}</div>
			<div class="center" style="padding-top:10px">${mine ? '<button id="btUnready">Change my team</button>' : ''}
			${MODE === 'test' && !theirs ? `<button class="primary" id="btOther">Build ${esc(names[1 - seat])}'s team</button>` : ''}</div>`;
	} else if (st.phase === 'over') {
		const won = st.winner === names[seat];
		html = `<h2 class="center">${st.winner ? `${esc(st.winner)} wins game ${st.game}!` : 'It\'s a tie!'}</h2>
			<div class="center sub">Score: ${esc(names[0])} ${st.score[0]} – ${st.score[1]} ${esc(names[1])}. ${MODE === 'test' ? '' : won ? 'Nice!' : 'Get them next game.'}</div>
			<div class="center" style="padding-top:10px"><button class="primary" id="btNext">Next game: back to the team builder</button> <button id="btSave">Save replay</button></div>`;
	} else if (!BT.view.idle && !BT.view.plain) {
		html = '<div class="center sub" style="padding:14px">…</div>';
	} else if (!req || req.wait) {
		html = `<div class="center sub" style="padding:14px">Waiting for ${esc(names[1 - seat])}…</div>`;
	} else if (BT.chosen[side]) {
		html = `<div class="center sub" style="padding:14px">Waiting for ${esc(names[1 - seat])}… <button id="btUndo">Cancel my choice</button></div>`;
	} else if (req.teamPreview) {
		html = teamPreviewHTML(req, seat);
	} else {
		html = choiceHTML(req, seat);
	}
	if (st && st.phase === 'battle') html += `<div class="center" style="padding-top:12px"><button class="ghost" id="btForfeit">Forfeit</button></div>`;
	hideTip();
	box.innerHTML = html;
	bindControls(req, seat);
}
function teamPreviewHTML(req, seat) {
	const mons = req.side.pokemon, need = (BT.status && BT.status.doubles) ? 2 : 1;
	BT.order = BT.order.filter(i => i <= mons.length);
	return `<h2 class="center">Team preview: choose your ${need === 2 ? 'two leads' : 'lead'}</h2>
		<div class="center sub">Click in the order you want them${need === 2 ? ' (first two lead)' : ' (first one leads)'}. You can just pick ${need === 2 ? 'two' : 'one'} and start.</div>
		<div class="bmons">${mons.map((p, i) => { const f = monFromDetails(seat, p.details) || {}; const pos = BT.order.indexOf(i + 1);
			return `<button class="bmon ${pos >= 0 ? 'on' : ''}" data-tp="${i + 1}" data-tip-mon="${i + 1}">${f.s ? sprite(f) : ''}<b>${esc(p.details.split(',')[0])}</b>${pos >= 0 ? `<span class="ord">${pos + 1}</span>` : ''}</button>`; }).join('')}</div>
		<div class="center" style="padding-top:10px"><button class="primary" id="btTeam" ${BT.order.length >= need ? '' : 'disabled'}>Start the battle</button> ${BT.order.length ? '<button id="btClear">Clear</button>' : ''}</div>`;
}
function choiceHTML(req, seat) {
	const doubles = BT.status && BT.status.doubles;
	const slots = req.forceSwitch ? req.forceSwitch : (req.active || []).map(() => true);
	// skip slots that have nothing to do
	while (BT.plan.length < slots.length && (req.forceSwitch ? !req.forceSwitch[BT.plan.length] : false)) BT.plan.push('pass');
	const slot = BT.plan.length;
	const mons = req.side.pokemon;
	const switchable = mons.map((p, i) => ({ p, i: i + 1 })).filter(x => !x.p.active && !x.p.condition.endsWith(' fnt') && !BT.plan.includes(`switch ${x.i}`));
	const switches = list => `<div class="bmons">${list.map(x => { const f = monFromDetails(seat, x.p.details) || {};
		return `<button class="bmon" data-sw="${x.i}" data-tip-mon="${x.i}">${f.s ? sprite(f) : ''}<b>${esc(x.p.details.split(',')[0])}</b><span class="hp">${hpText(x.p.condition)}</span></button>`; }).join('')}</div>`;
	const activeMon = mons.filter(p => p.active)[slot];
	const who = activeMon ? activeMon.details.split(',')[0] : '';
	if (req.forceSwitch) {
		if (!switchable.length) return '<div class="center sub">No one left to send out here.</div><div class="center" style="padding-top:8px"><button class="primary" id="btPass">Continue</button></div>';
		return `<h2 class="center">Choose who to send out${doubles ? ` (slot ${slot + 1})` : ''}</h2>${switches(switchable)}`;
	}
	const act = req.active[slot];
	if (BT.pendingTarget) {
		const t = BT.pendingTarget, foes = foeActives(seat), ally = slots.length > 1 ? (slot === 0 ? -2 : -1) : null;
		const opts = [];
		if (!['adjacentAlly', 'adjacentAllyOrSelf'].includes(t.target)) foes.forEach((n, k) => opts.push([k + 1, `Foe: ${n || '—'}`]));
		if (t.target === 'adjacentAllyOrSelf') opts.push([-(slot + 1), `Itself (${who})`]);
		if (ally !== null && t.target !== 'adjacentFoe') opts.push([ally, `Ally: ${(mons.filter(p => p.active)[slot === 0 ? 1 : 0] || { details: '—' }).details.split(',')[0]}`]);
		return `<h2 class="center">${esc(t.name)}: choose a target</h2><div class="center">${opts.map(([v, l]) => `<button data-target="${v}">${esc(l)}</button>`).join(' ')}</div>
			<div class="center" style="padding-top:8px"><button id="btBackTarget">← Back</button></div>`;
	}
	const moves = (act.moves || []).map((m, k) => {
		const info = (typeof BD !== 'undefined' && BD.moveByName && BD.moveByName.get(m.move.toLowerCase())) || null;
		const type = info ? info.t : '';
		const off = m.disabled || (m.pp === 0 && m.maxpp);
		return `<button class="bmove-btn" data-mv="${k + 1}" data-tip-move="${esc(m.move)}" data-target-kind="${m.target || ''}" data-name="${esc(m.move)}" ${off ? 'disabled' : ''} style="--mc:${TYPE_COLORS[type] || '#9aa3b8'}">
			<b>${esc(m.move)}</b><span>${type ? `${type}` : ''}${m.maxpp ? ` · ${m.pp}/${m.maxpp} PP` : ''}</span></button>`;
	}).join('');
	const tera = act.canTerastallize ? `<label class="note tera"><input type="checkbox" id="btTera" ${BT.tera ? 'checked' : ''}> Terastallize (${esc(act.canTerastallize)})</label>` : '';
	return `<h2 class="center">What will ${esc(who)} do?</h2>
		<div class="bmovegrid">${moves}</div>${tera}
		<h3 class="center" style="margin:14px 0 4px">${act.trapped ? `${esc(who)} can't switch out` : 'Switch'}</h3>
		${act.trapped ? '' : switches(switchable)}
		${BT.plan.length ? '<div class="center" style="padding-top:8px"><button id="btRedo">← Redo the previous slot</button></div>' : ''}`;
}
function foeActives(seat) { // names of the foe's active Pokémon by slot, read from the battle log
	const foe = seat === 0 ? 'p2' : 'p1', out = [];
	for (const line of BT.logs[sideOf(seat)]) {
		const a = line.split('|');
		if (['switch', 'drag', 'replace'].includes(a[1]) && a[2].startsWith(foe)) out[a[2][2] === 'b' ? 1 : 0] = a[2].split(': ')[1];
	}
	return (BT.status && BT.status.doubles) ? [out[0], out[1]] : [out[0]];
}
function bindControls(req, seat) {
	const side = sideOf(seat);
	const q2 = sel => document.querySelectorAll('#bcontrols ' + sel);
	if ($('btUnready')) $('btUnready').onclick = () => battleAct('unready').then(closeBattle);
	if ($('btOther')) $('btOther').onclick = () => { closeBattle(); testSeat = 1 - testSeat; openBuilder(testSeat); };
	if ($('btNext')) $('btNext').onclick = () => { closeBattle(); };
	if ($('btSave')) $('btSave').onclick = saveReplay;
	if ($('btUndo')) $('btUndo').onclick = () => { BT.plan = []; battleAct('undo'); };
	if ($('btForfeit')) $('btForfeit').onclick = () => { if (confirm('Forfeit this game?')) battleAct('forfeit'); };
	q2('[data-tp]').forEach(b => b.onclick = () => {
		const i = Number(b.dataset.tp), k = BT.order.indexOf(i);
		if (k >= 0) BT.order.splice(k, 1); else BT.order.push(i);
		renderControls();
	});
	if ($('btClear')) $('btClear').onclick = () => { BT.order = []; renderControls(); };
	if ($('btTeam')) $('btTeam').onclick = () => {
		const n = req.side.pokemon.length, order = BT.order.concat([...Array(n)].map((_, i) => i + 1).filter(i => !BT.order.includes(i)));
		BT.order = [];
		send(`team ${order.join('')}`);
	};
	if ($('btTera')) $('btTera').onchange = e => { BT.tera = e.target.checked; };
	q2('[data-mv]').forEach(b => b.onclick = () => {
		const k = Number(b.dataset.mv), target = b.dataset.targetKind;
		const doubles = BT.status && BT.status.doubles;
		const needs = doubles && ['normal', 'any', 'adjacentFoe', 'adjacentAlly', 'adjacentAllyOrSelf'].includes(target);
		if (needs) { BT.pendingTarget = { move: k, target, name: b.dataset.name }; return renderControls(); }
		addChoice(`move ${k}${BT.tera ? ' terastallize' : ''}`);
	});
	q2('[data-target]').forEach(b => b.onclick = () => { const t = BT.pendingTarget; BT.pendingTarget = null; addChoice(`move ${t.move} ${b.dataset.target}${BT.tera ? ' terastallize' : ''}`); });
	if ($('btBackTarget')) $('btBackTarget').onclick = () => { BT.pendingTarget = null; renderControls(); };
	q2('[data-sw]').forEach(b => b.onclick = () => addChoice(`switch ${b.dataset.sw}`));
	if ($('btPass')) $('btPass').onclick = () => addChoice('pass');
	if ($('btRedo')) $('btRedo').onclick = () => { BT.plan.pop(); renderControls(); };
	function addChoice(c) {
		if (c.includes('terastallize')) BT.tera = false;
		BT.plan.push(c);
		const slots = req.forceSwitch ? req.forceSwitch.length : (req.active || []).length;
		while (req.forceSwitch && BT.plan.length < slots && !req.forceSwitch[BT.plan.length]) BT.plan.push('pass'); // slots with nothing to do
		if (BT.plan.length >= slots) { const choice = BT.plan.join(', '); BT.plan = []; send(choice); } else renderControls();
	}
	function send(choice) {
		battleAct('choose', { choice }).then(ok => {
			if (!ok) { BT.plan = []; return renderControls(); }
			// test mode: hop over to the other seat if it still has to choose
			const other = sideOf(1 - battleSeat()), r = BT.req[other];
			if (MODE === 'test' && r && !r.wait && !BT.chosen[other]) { testSeat = 1 - testSeat; renderBattle(); }
		});
	}
}
function saveReplay() {
	const side = sideOf(battleSeat()), st = BT.status;
	const log = BT.logs[side].join('\n').replace(/<\/script/gi, '<\\/script');
	const html = `<!DOCTYPE html>\n<meta charset="utf-8">\n<title>${esc(st.names[0])} vs. ${esc(st.names[1])}, game ${st.game}</title>\n<div class="wrapper replay-wrapper" style="max-width:1180px;margin:0 auto">\n<input type="hidden" name="replayid" value="draftroller">\n<div class="battle"></div><div class="battle-log"></div><div class="replay-controls"></div><div class="replay-controls-2"></div>\n<script type="text/plain" class="battle-log-data">${log}</script>\n</div>\n<script src="https://play.pokemonshowdown.com/js/replay-embed.js"></script>\n`;
	const a = document.createElement('a');
	a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
	a.download = `${st.names[0]}-vs-${st.names[1]}-game${st.game}.html`.replace(/[^\w.-]+/g, '_');
	a.click();
	setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- tooltips on the move and switch buttons (the battle itself has Showdown's own) ----------
function moveTip(name) {
	const m = typeof BD !== 'undefined' && BD.moveByName && BD.moveByName.get(String(name).toLowerCase());
	if (!m) return `<b>${esc(name)}</b>`;
	return `<div class="tt-head"><b>${esc(m.n)}</b><span class="type" style="background:${TYPE_COLORS[m.t] || '#777'}">${m.t}</span><span class="cat ${({ Physical: 'cat-p', Special: 'cat-s' })[m.c] || 'cat-x'}">${m.c}</span></div>
		<div class="tt-row">Power <b>${m.p || '—'}</b> · Accuracy <b>${m.a ? m.a + '%' : '—'}</b> · PP <b>${Math.floor(m.pp * 8 / 5)}</b></div>
		<div class="tt-desc">${esc(m.d || '')}</div>`;
}
function monTip(seat, p) { // p: a Pokémon from the battle request (your own side)
	const f = monFromDetails(seat, p.details) || {};
	const st = p.stats || {};
	const item = p.item ? (BD.itemByName && [...BD.itemByName.values()].find(i => i.n.toLowerCase().replace(/[^a-z0-9]/g, '') === p.item)) : null;
	const ab = p.baseAbility || p.ability || '';
	const entry = teamEntries(seat).find(e => e.final === f);
	const abName = entry && entry.ability && entry.ability.n.toLowerCase().replace(/[^a-z0-9]/g, '') === ab ? entry.ability : null;
	return `<div class="tt-head"><b>${esc(p.details.split(',')[0])}</b>${(f.t || []).map(t => `<span class="type" style="background:${TYPE_COLORS[t] || '#777'}">${t}</span>`).join('')}${f.shiny ? ' ✨' : ''}</div>
		<div class="tt-row">HP <b>${hpText(p.condition)}</b>${p.condition && !p.condition.endsWith(' fnt') ? ` (${esc(p.condition.split(' ')[0])})` : ''}${p.condition && / (\w+)$/.test(p.condition) && !p.condition.endsWith(' fnt') ? ` · <b>${p.condition.split(' ')[1].toUpperCase()}</b>` : ''}</div>
		<div class="tt-row">Ability <b>${esc(abName ? abName.n : ab || '?')}</b> · Item <b>${esc(item ? item.n : (p.item || 'none'))}</b>${p.teraType ? ` · Tera <b>${esc(p.teraType)}</b>` : ''}</div>
		<div class="tt-row">Atk <b>${st.atk ?? '?'}</b> · Def <b>${st.def ?? '?'}</b> · SpA <b>${st.spa ?? '?'}</b> · SpD <b>${st.spd ?? '?'}</b> · Spe <b>${st.spe ?? '?'}</b></div>
		<div class="tt-desc">${(p.moves || []).map(id => { const m = BD.moveByName && [...BD.moveByName.values()].find(x => x.n.toLowerCase().replace(/[^a-z0-9]/g, '') === id); return '• ' + esc(m ? m.n : id); }).join('<br>')}</div>`;
}
let tipEl = null;
function showTip(target) {
	const html = target.dataset.tipMove ? moveTip(target.dataset.tipMove) : target.dataset.tipMon ? monTip(battleSeat(), BT.req[sideOf(battleSeat())].side.pokemon[Number(target.dataset.tipMon) - 1]) : '';
	if (!html) return;
	if (!tipEl) { tipEl = document.createElement('div'); tipEl.className = 'btip'; document.body.appendChild(tipEl); }
	tipEl.innerHTML = html;
	tipEl.style.display = 'block';
	const ui = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui')) || 1;
	const r = target.getBoundingClientRect(), w = tipEl.offsetWidth * ui, h = tipEl.offsetHeight * ui;
	let top = r.top - h - 8; if (top < 8) top = r.bottom + 8;
	const left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2));
	tipEl.style.left = (left + scrollX) / ui + 'px'; tipEl.style.top = (top + scrollY) / ui + 'px';
}
function hideTip() { if (tipEl) tipEl.style.display = 'none'; }
document.addEventListener('mouseover', e => { const t = e.target.closest && e.target.closest('#bcontrols [data-tip-move], #bcontrols [data-tip-mon]'); if (t) showTip(t); else hideTip(); });
document.addEventListener('focusin', e => { const t = e.target.closest && e.target.closest('#bcontrols [data-tip-move], #bcontrols [data-tip-mon]'); if (t) showTip(t); });
document.addEventListener('click', hideTip, true);
