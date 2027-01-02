// And Then We Fight: the group page (records, leaderboard, head-to-head) and open rooms.
// Shared data in Firestore (members only, see firestore.rules):
//   players/{uid}  { name, lastSeen, trainer, fav: { s, n, shiny }, motto, pet, hearts, heartBy, heartAt }   each player's profile, written by them
//                  (friends may only add 1 to hearts: see pet.js; petBest: best minigame scores, see the Pets tab)
//   results/{hostUid}_{room}-{match}  { players: [hostUid, guestUid], names, score, winner, status, mode, started, updated }
//                                     written by the host's browser: 'live' when a match starts, 'done' when someone wins 2 games
//   rooms/{hostUid} { code, name, mode, rounds, friend, friendName, phase, updated }   a host's open room (public unless made private)
// Only results are shared: teams, builds and replays stay private.
const GROUP = {
	results: [], players: [], rooms: [], loaded: false, roomsUnsub: null,
	MIN_RATE: 5,                         // matches before a player is ranked by win rate
	STALE_ROOM: 3 * 60 * 1000,           // a room not refreshed for this long is gone
	STALE_LIVE: 2 * 3600 * 1000,         // a 'live' match not updated for this long counts as unfinished
};
GROUP.on = () => typeof ACCOUNT !== 'undefined' && ACCOUNT.db && ACCOUNT.profile && !ACCOUNT.bypass();
GROUP.esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
GROUP.modeName = m => ({ innate: 'Standard', standard: 'Random Abilities', legendary: 'Legendary', mega: 'Mega', fusion: 'Fusion' })[m] || (m ? m[0].toUpperCase() + m.slice(1) : 'Draft');

// ---------- seasons: Jan–Mar, Apr–Jun, Jul–Sep, Oct–Dec ----------
GROUP.seasonOf = t => { const d = new Date(t); return `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`; };
GROUP.seasonName = s => {
	if (s === 'all') return 'All-time';
	const [y, q] = s.split('-Q');
	return `${['Jan–Mar', 'Apr–Jun', 'Jul–Sep', 'Oct–Dec'][q - 1]} ${y}`;
};
GROUP.seasons = results => {
	const set = new Set(results.map(r => GROUP.seasonOf(r.updated)));
	set.add(GROUP.seasonOf(Date.now()));
	return [...set].sort().reverse();
};

// ---------- the numbers ----------
// state of one result: 'done' (counts), 'live' (being played now) or 'unfinished' (abandoned)
GROUP.state = (r, now = Date.now()) => r.status === 'done' && (r.winner === 0 || r.winner === 1) ? 'done' : now - (r.updated || 0) > GROUP.STALE_LIVE ? 'unfinished' : 'live';
GROUP.stats = (results, season = 'all', now = Date.now()) => {
	const by = {};
	const row = (uid, name) => (by[uid] = by[uid] || { uid, name, mw: 0, ml: 0, gw: 0, gl: 0, unfinished: 0, last: 0 });
	for (const r of results) {
		if (!r.players || r.players.length !== 2 || !r.players[0] || !r.players[1]) continue;
		if (season !== 'all' && GROUP.seasonOf(r.updated) !== season) continue;
		const st = GROUP.state(r, now);
		if (st === 'live') continue;
		r.players.forEach((uid, s) => {
			const p = row(uid, r.names[s]);
			if ((r.updated || 0) > p.last) { p.last = r.updated; p.name = r.names[s]; }
			if (st === 'unfinished') { p.unfinished++; return; }
			if (r.winner === s) p.mw++; else p.ml++;
			p.gw += (r.score || [0, 0])[s]; p.gl += (r.score || [0, 0])[1 - s];
		});
	}
	return Object.values(by).map(p => ({ ...p, matches: p.mw + p.ml, rate: p.mw + p.ml ? p.mw / (p.mw + p.ml) : 0 }));
};
// sort: 'wins' (match wins, then game wins) or 'rate' (win rate among players with enough matches)
GROUP.rank = (rows, sort = 'wins') => {
	const tie = (a, b) => (b.gw - b.gl) - (a.gw - a.gl) || b.gw - a.gw || a.name.localeCompare(b.name);
	if (sort === 'rate') {
		const ranked = rows.filter(p => p.matches >= GROUP.MIN_RATE).sort((a, b) => b.rate - a.rate || b.mw - a.mw || tie(a, b));
		const waiting = rows.filter(p => p.matches < GROUP.MIN_RATE).sort((a, b) => b.matches - a.matches || a.name.localeCompare(b.name));
		return { ranked, waiting };
	}
	return { ranked: rows.filter(p => p.matches || p.unfinished).sort((a, b) => b.mw - a.mw || a.ml - b.ml || tie(a, b)), waiting: [] };
};
GROUP.headToHead = (results, a, b, now = Date.now()) => {
	const list = results.filter(r => r.players && r.players.includes(a) && r.players.includes(b) && a !== b && GROUP.state(r, now) === 'done')
		.sort((x, y) => y.updated - x.updated);
	const out = { mw: [0, 0], gw: [0, 0], list };
	for (const r of list) {
		const sa = r.players.indexOf(a);
		out.mw[r.winner === sa ? 0 : 1]++;
		out.gw[0] += r.score[sa]; out.gw[1] += r.score[1 - sa];
	}
	return out;
};

// ---------- writing: who's around, open rooms, match results ----------
GROUP.touch = () => {
	if (!GROUP.on()) return;
	ACCOUNT.db.doc(`players/${ACCOUNT.profile.uid}`).set({ name: ACCOUNT.profile.name, lastSeen: Date.now(), trainer: GROUP.myTrainer() }, { merge: true }).catch(e => console.warn('players', e.code || e));
};
GROUP.roomKey = '';
GROUP.listed = () => localStorage.getItem('dr-room-private') !== '1';
GROUP.syncRoom = (force) => {
	if (!GROUP.on() || !ACCOUNT.db) return;
	const ref = ACCOUNT.db.doc(`rooms/${ACCOUNT.profile.uid}`);
	const cpu = typeof MODE !== 'undefined' && MODE === 'cpu' && NET && NET.cpu;
	const hosting = typeof MODE !== 'undefined' && (MODE === 'host' || cpu) && NET && NET.code && S;
	const tour = typeof TOUR !== 'undefined' && TOUR.cur; // tournament matches aren't open rooms
	if (!hosting || !GROUP.listed() || tour) {
		if (GROUP.roomKey) { GROUP.roomKey = ''; ref.delete().catch(() => {}); }
		return;
	}
	const room = {
		code: NET.code, name: ACCOUNT.profile.name, mode: (S.settings && S.settings.mode) || 'innate', rounds: Number(S.settings && S.settings.rounds) || 0,
		friend: !!NET.friend, friendName: cpu ? `${CPU.name} (${CPU.level[0].toUpperCase() + CPU.level.slice(1)})` : NET.friend && S.players && S.players[1] ? String(S.players[1].name) : '',
		phase: S.phase === 'done' ? (HB && HB.battle && !HB.battle.ended ? 'battle' : 'teams') : S.phase === 'lobby' ? 'lobby' : 'draft',
	};
	const key = JSON.stringify(room);
	if (!force && key === GROUP.roomKey) return;
	GROUP.roomKey = key;
	ref.set({ ...room, updated: Date.now() }).catch(e => { GROUP.roomKey = ''; console.warn('rooms', e.code || e); });
};
GROUP.leaveRoom = () => {
	if (!GROUP.on() || !GROUP.roomKey) return;
	GROUP.roomKey = '';
	ACCOUNT.db.doc(`rooms/${ACCOUNT.profile.uid}`).delete().catch(() => {});
};
setInterval(() => { GROUP.syncRoom(true); }, 60 * 1000); // heartbeat: a room that stops refreshing disappears from the list
setInterval(() => { if (!document.hidden) GROUP.touch(); }, 5 * 60 * 1000);

// the host's browser records each match it hosts (results only), so the two players can't report different winners
GROUP.recordMatch = () => {
	if (!GROUP.on() || typeof MODE === 'undefined' || MODE !== 'host' || !HB || !NET.friendUid) return;
	if (typeof TOUR !== 'undefined' && TOUR.cur) return; // tournament matches have their own leaderboard
	const st = hbStatus();
	if (NET.friendUid === ACCOUNT.profile.uid) return; // playing yourself doesn't count
	const id = `${ACCOUNT.profile.uid}_${NET.code}-${st.matchId}`;
	const started = parseInt(st.matchId, 36) || Date.now();
	const done = st.matchWinner === 0 || st.matchWinner === 1;
	const data = {
		players: [ACCOUNT.profile.uid, NET.friendUid], names: st.names.map(String), score: st.score.map(Number),
		winner: done ? st.matchWinner : null, status: done ? 'done' : 'live', mode: String((S.settings && S.settings.mode) || 'innate'),
		started, updated: Date.now(),
	};
	const key = JSON.stringify([id, data.score, data.status]);
	if (GROUP.lastRecorded === key && !done) return;
	GROUP.lastRecorded = key;
	// the guest says who they are; only their own page can mark their profile as being in this room, so the result
	// goes on the record only once that matches (not confirmed yet, or not saved: the next call tries again)
	const retry = why => { GROUP.lastRecorded = ''; console.warn('results', why); };
	GROUP.peerOk().then(ok => ok ? ACCOUNT.db.doc(`results/${id}`).set(data) : retry('the guest\'s account is not confirmed yet')).catch(e => retry(e.code || e));
};
// who's really on the other side of a room: each page marks its own profile with the room it's in (players/{uid}.seatRoom,
// which only that player can write), and the other page checks it before trusting the account id it was told
GROUP.peerOkNow = () => !!(NET.friendUid && GROUP.peerSeen && GROUP.peerSeen.uid === NET.friendUid && GROUP.peerSeen.code === NET.code);
GROUP.peerOk = async () => {
	if (!GROUP.on() || typeof NET === 'undefined' || !NET.friendUid || !NET.code) return false;
	if (GROUP.peerOkNow()) return true;
	const uid = NET.friendUid, code = NET.code, d = await ACCOUNT.db.doc(`players/${uid}`).get();
	const ok = d.exists && d.data().seatRoom === code && NET.friendUid === uid && NET.code === code;
	if (ok) GROUP.peerSeen = { uid, code };
	return ok;
};
setInterval(() => {
	if (!GROUP.on() || typeof MODE === 'undefined' || (MODE !== 'host' && MODE !== 'guest') || typeof NET === 'undefined' || !NET.code || GROUP.seatRoom === NET.code) return;
	GROUP.seatRoom = NET.code;
	GROUP.saveLook({ seatRoom: NET.code }).catch(() => { GROUP.seatRoom = ''; });
}, 2000);

// ---------- reading ----------
GROUP.load = async () => {
	if (!GROUP.on()) return;
	const [res, pl] = await Promise.all([
		ACCOUNT.db.collection('results').orderBy('updated', 'desc').limit(2000).get(),
		ACCOUNT.db.collection('players').get(),
	]);
	// written by players' browsers: cleaned before any page shows them (clean.js)
	GROUP.results = res.docs.map(d => CLEAN.result({ ...d.data(), id: d.id }));
	GROUP.players = pl.docs.map(d => CLEAN.player({ ...d.data(), uid: d.id }));
	GROUP.loaded = true;
};
GROUP.watchRooms = () => {
	if (!GROUP.on() || GROUP.roomsUnsub) return;
	GROUP.roomsUnsub = ACCOUNT.db.collection('rooms').onSnapshot(snap => {
		GROUP.rooms = snap.docs.map(d => ({ ...CLEAN.room(d.data()), uid: d.id }));
		GROUP.drawRooms();
	}, e => console.warn('rooms', e.code || e));
	setInterval(GROUP.drawRooms, 30 * 1000); // stale rooms drop off even when nothing changes
};
GROUP.openRooms = (now = Date.now()) => GROUP.rooms.filter(r => now - (r.updated || 0) < GROUP.STALE_ROOM && !(ACCOUNT.profile && r.uid === ACCOUNT.profile.uid))
	.sort((a, b) => (a.friend - b.friend) || b.updated - a.updated);

// ---------- open rooms (menu and group page) ----------
GROUP.roomsHTML = () => {
	if (!GROUP.on()) return '';
	const rooms = GROUP.openRooms(), e = GROUP.esc;
	const phase = r => ({ lobby: 'setting up', draft: 'drafting', teams: 'building teams', battle: 'battling' })[r.phase] || r.phase;
	return `<div class="openrooms"><h3>Open rooms</h3>${rooms.length ? rooms.map(r => `<div class="oroom">
		<div>${GROUP.favHTML(r.uid)}<b>${e(r.name)}</b>${r.friend ? ` vs <b>${e(r.friendName || '?')}</b>` : ''} <span class="note">${e(GROUP.modeName(r.mode))}${Number(r.rounds) ? `, ${Number(r.rounds)} rounds` : ''} · ${r.friend ? e(phase(r)) : 'waiting for a player'}</span></div>
		<div class="orbtns">${r.friend ? '' : `<button class="primary" data-ojoin="${e(r.code)}">Join</button>`}<button data-owatch="${e(r.code)}">Watch</button></div></div>`).join('')
		: '<div class="note">No open rooms right now. When someone hosts, their room shows up here.</div>'}</div>`;
};
GROUP.bindRooms = root => {
	root.querySelectorAll('[data-ojoin]').forEach(b => b.onclick = () => { document.querySelectorAll('.modal.groupm').forEach(m => m.remove()); joinRoom(ACCOUNT.profile.name, b.dataset.ojoin); });
	root.querySelectorAll('[data-owatch]').forEach(b => b.onclick = () => { document.querySelectorAll('.modal.groupm').forEach(m => m.remove()); watchRoom(b.dataset.owatch); });
};
GROUP.drawRooms = () => {
	document.querySelectorAll('.openrooms-slot').forEach(el => { el.innerHTML = GROUP.roomsHTML(); GROUP.bindRooms(el); });
};

// ---------- the group page ----------
GROUP.view = { tab: 'board', season: null, sort: 'wins', player: null, a: null, b: null };
GROUP.open = async () => {
	const box = document.createElement('div');
	box.className = 'modal groupm';
	box.innerHTML = '<div class="panel modal-card groupcard" role="dialog" aria-label="Group"><div class="sub center" style="padding:30px">Loading the group…</div></div>';
	box.onclick = e => { if (e.target === box) box.remove(); };
	document.body.appendChild(box);
	try { await GROUP.load(); } catch (e) {
		console.error(e);
		box.querySelector('.groupcard').innerHTML = '<div class="sub center" style="padding:20px">Couldn\'t load the group. Check your connection and try again.</div><div class="center"><button id="gClose">Close</button></div>';
		box.querySelector('#gClose').onclick = () => box.remove();
		return;
	}
	GROUP.draw(box);
};
GROUP.draw = box => {
	const v = GROUP.view, e = GROUP.esc, now = Date.now();
	const seasons = GROUP.seasons(GROUP.results);
	if (!v.season) v.season = seasons[0];
	const me = ACCOUNT.profile ? ACCOUNT.profile.uid : null;
	const names = {};
	for (const p of GROUP.players) names[p.uid] = p.name;
	for (const r of GROUP.results) r.players && r.players.forEach((u, s) => { names[u] = names[u] || r.names[s]; });
	const people = Object.keys(names).sort((x, y) => names[x].localeCompare(names[y]));
	const rec = p => `${p.mw}–${p.ml}`, pct = p => p.matches ? `${Math.round(p.rate * 100)}%` : '–';
	const ago = t => { if (!t) return 'never'; const m = Math.round((now - t) / 60000); return m < 2 ? 'just now' : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString(); };
	const result = (r, pov) => {
		const s = pov && r.players.includes(pov) ? r.players.indexOf(pov) : 0, o = 1 - s, st = GROUP.state(r, now);
		const tag = st === 'done' ? (pov ? (r.winner === s ? '<span class="gwin">Won</span>' : '<span class="gloss">Lost</span>') : '') : st === 'live' ? '<span class="note">playing now</span>' : '<span class="note">not finished</span>';
		return `<div class="gres">${tag} <b>${e(GROUP.rn(r, s))}</b> ${r.score[s]}–${r.score[o]} <b>${e(GROUP.rn(r, o))}</b> <span class="note">${e(GROUP.modeName(r.mode))} · ${new Date(r.updated).toLocaleDateString()}</span></div>`;
	};
	let body = '';
	if (v.tab === 'board') {
		const rows = GROUP.stats(GROUP.results, v.season, now), { ranked, waiting } = GROUP.rank(rows, v.sort);
		const line = (p, i) => `<tr class="${p.uid === me ? 'me' : ''}"><td>${i === null ? '' : i + 1}</td><td><button class="linkish gname" data-gplayer="${e(p.uid)}">${GROUP.favHTML(p.uid)}${e(names[p.uid] || p.name)}</button>${GROUP.tt(p.uid)}</td>
			<td><b>${rec(p)}</b></td><td>${p.gw}–${p.gl}</td><td>${pct(p)}</td><td>${p.unfinished || ''}</td></tr>`;
		body = `<div class="gtools"><label class="note">Season <select id="gSeason">${['all', ...seasons].sort((x, y) => (x === 'all') - (y === 'all') || y.localeCompare(x)).map(s => `<option value="${s}" ${s === v.season ? 'selected' : ''}>${GROUP.seasonName(s)}${s === GROUP.seasonOf(now) ? ' (now)' : ''}</option>`).join('')}</select></label>
			<span class="note">Sort by</span> <button class="chip ${v.sort === 'wins' ? 'on' : ''}" data-gsort="wins">Wins</button><button class="chip ${v.sort === 'rate' ? 'on' : ''}" data-gsort="rate">Win rate</button></div>
			${ranked.length || waiting.length ? `<table class="gtable"><thead><tr><th>#</th><th>Player</th><th title="Best-of-3 matches won–lost">Matches</th><th title="Single battles won–lost">Games</th><th>Win %</th><th title="Matches that were left before anyone won 2 games. They don't count as a win or a loss.">Unfinished</th></tr></thead>
			<tbody>${ranked.map(line).join('')}${waiting.length ? `<tr><td colspan="6" class="note gwait">Not ranked yet: ${GROUP.MIN_RATE} matches needed for a win rate</td></tr>${waiting.map(p => line({ ...p }, null).replace('<td>' + pct(p) + '</td>', `<td class="note">${p.matches}/${GROUP.MIN_RATE}</td>`)).join('')}` : ''}</tbody></table>`
			: `<div class="sub center" style="padding:16px">No finished matches ${v.season === 'all' ? 'yet' : 'this season yet'}. Matches count once someone wins 2 games.</div>`}
			<div class="note">${v.sort === 'rate' ? 'Ranked by the share of matches won.' : 'Ranked by matches won.'} Games break ties. Unfinished matches don't count as a win or a loss.</div>`;
	} else if (v.tab === 'players') {
		const all = GROUP.stats(GROUP.results, 'all', now), seen = {};
		for (const p of GROUP.players) seen[p.uid] = p.lastSeen;
		body = `<div class="gplayers">${people.map(uid => {
			const p = all.find(x => x.uid === uid) || { mw: 0, ml: 0, gw: 0, gl: 0, unfinished: 0, matches: 0 };
			const look = GROUP.lookOf(uid);
			return `<div class="gplayer"><button class="gprow" data-gplayer="${e(uid)}">${GROUP.favHTML(uid)}<b>${e(names[uid])}</b>${uid === me ? ' <span class="note">(you)</span>' : ''}${GROUP.tt(uid)}
				${look.motto && GROUP.mottoOk(look.motto) ? `<i class="gmotto">"${e(look.motto)}"</i>` : ''}
				<span class="note">${rec(p)} in matches · ${p.gw}–${p.gl} in games${p.unfinished ? ` · ${p.unfinished} unfinished` : ''} · seen ${ago(seen[uid])}</span></button></div>`;
		}).join('') || '<div class="sub center">Nobody here yet.</div>'}</div>`;
	} else if (v.tab === 'cards') {
		body = typeof TCG !== 'undefined' ? TCG.groupHTML(people, names, me) : '';
	} else if (v.tab === 'cpu') {
		body = GROUP.cpuHTML(people, names, me);
	} else if (v.tab === 'pets') {
		body = GROUP.petsHTML(people, names, me);
	} else {
		v.a = v.a || me || people[0]; v.b = v.b && v.b !== v.a ? v.b : people.find(u => u !== v.a);
		const sel = (id, cur) => `<select id="${id}">${people.map(u => `<option value="${e(u)}" ${u === cur ? 'selected' : ''}>${e(names[u])}</option>`).join('')}</select>`;
		const h = v.a && v.b ? GROUP.headToHead(GROUP.results, v.a, v.b, now) : null;
		body = `<div class="gtools center">${sel('gA', v.a)} <b>vs</b> ${sel('gB', v.b)}</div>
			${!h ? '<div class="sub center">Two players are needed.</div>' : h.list.length ? `<div class="gh2h"><div class="display">${e(names[v.a])} ${h.mw[0]}–${h.mw[1]} ${e(names[v.b])}</div>
				<div class="note">in matches · ${h.gw[0]}–${h.gw[1]} in games · last played ${new Date(h.list[0].updated).toLocaleDateString()}</div></div>
				<div class="gplist">${h.list.slice(0, 30).map(r => result(r, v.a)).join('')}</div>` : `<div class="sub center" style="padding:16px">${e(names[v.a])} and ${e(names[v.b])} haven't finished a match against each other yet.</div>`}`;
	}
	box.querySelector('.groupcard').innerHTML = `<h2 style="margin:0 0 6px">Group</h2>
		<div class="openrooms-slot">${GROUP.roomsHTML()}</div>
		<div class="gtabs">${[['board', 'Leaderboard'], ['players', 'Players'], ['h2h', 'Head-to-head'], ['pets', 'Pets'], ['cards', 'Cards'], ['cpu', 'Claudio']].map(([t, n]) => `<button class="chip ${v.tab === t ? 'on' : ''}" data-gtab="${t}">${n}</button>`).join('')}</div>
		<div class="gbody">${body}</div>
		<div class="note">Everyone in the group sees results only (who played whom, the score and the date). Teams, builds and replays stay private.</div>
		<div class="center" style="padding-top:8px"><button id="gClose">Close</button></div>`;
	const q = s => box.querySelector(s), redraw = () => GROUP.draw(box);
	GROUP.bindRooms(box);
	q('#gClose').onclick = () => box.remove();
	box.querySelectorAll('[data-gtab]').forEach(b => b.onclick = () => { v.tab = b.dataset.gtab; redraw(); });
	box.querySelectorAll('[data-gsort]').forEach(b => b.onclick = () => { v.sort = b.dataset.gsort; redraw(); });
	box.querySelectorAll('[data-psort]').forEach(b => b.onclick = () => { v.psort = b.dataset.psort; redraw(); });
	box.querySelectorAll('[data-csort]').forEach(b => b.onclick = () => { v.csort = b.dataset.csort; redraw(); });
	box.querySelectorAll('[data-gplayer]').forEach(b => b.onclick = () => GROUP.openProfile(b.dataset.gplayer));
	if (q('#gSeason')) q('#gSeason').onchange = ev => { v.season = ev.target.value; redraw(); };
	if (q('#gA')) q('#gA').onchange = ev => { v.a = ev.target.value; if (v.b === v.a) v.b = null; redraw(); };
	if (q('#gB')) q('#gB').onchange = ev => { v.b = ev.target.value; redraw(); };
};

// ---------- Claudio: everyone's record against the computer ----------
GROUP.CPU_LEVELS = [['expert', 'Expert'], ['hard', 'Hard'], ['normal', 'Normal'], ['easy', 'Easy']];
GROUP.cpuLine = cpu => {
	if (!cpu) return '';
	const parts = GROUP.CPU_LEVELS.filter(([k]) => cpu[k] && (cpu[k].w || cpu[k].l)).map(([k, n]) => `<span><b>${Number(cpu[k].w) || 0}–${Number(cpu[k].l) || 0}</b> ${n}</span>`);
	return parts.join('');
};
GROUP.cpuHTML = (people, names, me) => {
	const e = GROUP.esc;
	const rows = people.map(uid => ({ uid, c: GROUP.lookOf(uid).cpu || {} }))
		.filter(r => GROUP.CPU_LEVELS.some(([k]) => r.c[k] && (r.c[k].w || r.c[k].l)))
		.sort((a, b) => { for (const [k] of GROUP.CPU_LEVELS) { const d = ((b.c[k] || {}).w || 0) - ((a.c[k] || {}).w || 0); if (d) return d; } return 0; });
	const tot = { w: 0, l: 0 };
	for (const r of rows) for (const [k] of GROUP.CPU_LEVELS) { tot.w += (r.c[k] || {}).l || 0; tot.l += (r.c[k] || {}).w || 0; }
	const cell = c => c && (c.w || c.l) ? `<b>${c.w}</b>–${c.l}` : '<span class="note">–</span>';
	return `<div class="gcpuhead cpuart" style="justify-content:flex-start;gap:12px"><img class="cpt" src="claudio/trainer@2x.png" alt="" style="width:48px"><img class="cpm" src="claudio/missingno.gif" alt="" style="width:16px">
		<span>Claudio's record against the group: <b>${tot.w}–${tot.l}</b></span></div>
		${rows.length ? `<table class="gtable"><thead><tr><th>#</th><th>Player</th>${GROUP.CPU_LEVELS.map(([, n]) => `<th title="Matches won–lost against ${n} Claudio">${n}</th>`).join('')}</tr></thead>
		<tbody>${rows.map((r, i) => `<tr class="${r.uid === me ? 'me' : ''}"><td>${i + 1}</td><td><button class="linkish gname" data-gplayer="${e(r.uid)}">${GROUP.favHTML(r.uid)}${e(names[r.uid] || 'Player')}</button>${GROUP.tt(r.uid)}</td>${GROUP.CPU_LEVELS.map(([k]) => `<td>${cell(r.c[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>`
		: '<div class="sub center" style="padding:16px">Nobody has played Claudio yet. Start from the main menu: "Play vs Claudio".</div>'}
		<div class="note">Ranked by wins against Hard Claudio, then Normal, then Easy. Matches against Claudio don't count toward the leaderboard or head-to-head.</div>`;
};
// ---------- pets: everyone's pet Pokémon, bond and best minigame scores ----------
//   players/{uid}.petBest = { ball: { v, s, n, shiny }, react: {...}, bag: {...} }   best score in each game, and which Pokémon did it
GROUP.PET_GAMES = [['ball', '⚽', 'Ball rally'], ['react', '🎯', 'Reaction'], ['bag', '🥊', 'Punching bag']];
GROUP.petRows = (people, sort) => {
	const rows = people.map(uid => {
		const look = GROUP.lookOf(uid), best = look.petBest || {};
		const st = typeof PET !== 'undefined' ? PET.friendState(look) : null;
		return { uid, fav: look.fav, mood: st && PET.mood(st), bond: look.pet && look.fav && look.pet.s === look.fav.s ? Number(look.pet.bond) || 0 : 0,
			ball: best.ball || null, react: best.react || null, bag: best.bag || null };
	}).filter(r => (r.fav && r.fav.s) || r.ball || r.react || r.bag);
	const val = r => sort === 'bond' ? r.bond : (r[sort] && r[sort].v) || 0;
	return rows.sort((a, b) => val(b) - val(a));
};
GROUP.petsHTML = (people, names, me) => {
	const v = GROUP.view, e = GROUP.esc, sort = v.psort || 'ball';
	const rows = GROUP.petRows(people, sort);
	const top = {}; for (const [k] of GROUP.PET_GAMES) top[k] = Math.max(0, ...rows.map(r => (r[k] && r[k].v) || 0));
	const score = (r, k) => { const b = r[k]; if (!b || !b.v) return '<td class="note">–</td>';
		return `<td class="pscore"><b>${Number(b.v) || 0}</b>${b.v === top[k] ? ' 👑' : ''}${b.s && (!r.fav || b.s !== r.fav.s) ? `<span class="pby" title="Set by ${e(b.n || b.s)}">${sprite({ s: b.s, shiny: !!b.shiny }, 'gfav')}</span>` : ''}</td>`; };
	const hearts = n => { const h = typeof PET !== 'undefined' ? PET.hearts(n) : 0; return `<span class="pethearts">${'♥'.repeat(h)}<span class="off">${'♥'.repeat(5 - h)}</span></span>`; };
	return `<div class="gtools"><span class="note">Sort by</span> ${[...GROUP.PET_GAMES.map(([k, i, n]) => [k, `${i} ${n}`]), ['bond', '♥ Bond']].map(([k, n]) => `<button class="chip ${sort === k ? 'on' : ''}" data-psort="${k}">${n}</button>`).join('')}</div>
		${rows.length ? `<table class="gtable ptable"><thead><tr><th>#</th><th>Player</th><th>Pokémon</th>${GROUP.PET_GAMES.map(([, i, n]) => `<th title="${n}: best score">${i}</th>`).join('')}<th title="Bond with their current Pokémon">Bond</th></tr></thead>
		<tbody>${rows.map((r, i) => `<tr class="${r.uid === me ? 'me' : ''}"><td>${i + 1}</td><td><button class="linkish gname" data-gplayer="${e(r.uid)}">${e(names[r.uid] || 'Player')}</button>${GROUP.tt(r.uid)}</td>
			<td>${r.fav && r.fav.s ? `<span class="ppoke">${sprite({ s: r.fav.s, shiny: !!r.fav.shiny }, 'gfav')}<span>${e(r.fav.n || '')}${r.mood ? ` <span class="note" title="${e(r.mood.t)}">${r.mood.e}</span>` : ''}</span></span>` : '<span class="note">none</span>'}</td>
			${GROUP.PET_GAMES.map(([k]) => score(r, k)).join('')}<td>${hearts(r.bond)}</td></tr>`).join('')}</tbody></table>`
		: '<div class="sub center" style="padding:16px">No pets yet. Pick a partner Pokémon on your profile, then play with it from the home screen.</div>'}
		<div class="note">Best score in each minigame, from any of their Pokémon (a small icon shows when a different Pokémon set it). 👑 marks the group's best.</div>`;
};
// ---------- the header button ----------
GROUP.showButton = () => {
	if (!GROUP.on() || document.getElementById('groupBtn')) return;
	const b = document.createElement('button');
	b.id = 'groupBtn'; b.className = 'acctbtn'; b.textContent = '👥 Group'; b.title = 'Leaderboard, players, head-to-head and open rooms';
	b.onclick = () => GROUP.open();
	const chip = document.getElementById('acctBtn') || document.getElementById('themeBtn');
	chip.parentNode.insertBefore(b, chip);
};
// ---------- profiles ----------
GROUP.spriteMode = () => (window.SPRITE_EXTRA ? SPRITE_EXTRA.mode() : 'classic');
GROUP.lookOf = uid => GROUP.players.find(p => p.uid === uid) || {};
GROUP.myTrainer = () => { const t = localStorage.getItem('dr-trainer'); return typeof canUseTrainer === 'function' && canUseTrainer(t) ? t : ''; };
GROUP.mottoOk = m => !window.Obscenity || !Obscenity.bad(m);  // checked when saving and again when showing
GROUP.MOTTO_MAX = 40;
// the name a player goes by now (names can change): by account id, or by an old name seen in results or your past names
GROUP.currentName = (name, uid) => {
	const me = typeof ACCOUNT !== 'undefined' && ACCOUNT.profile;
	if (!uid && name && me) {
		const low = String(name).toLowerCase();
		if ((me.pastNames || []).some(n => n.toLowerCase() === low) || me.name.toLowerCase() === low) uid = me.uid;
		else for (const r of GROUP.results || []) { const k = (r.names || []).findIndex(n => String(n).toLowerCase() === low); if (k >= 0 && r.players) { uid = r.players[k]; break; } }
	}
	if (uid === 'claudio') return 'Claudio';
	if (uid && me && uid === me.uid) return me.name;
	const p = uid && (GROUP.players || []).find(x => x.uid === uid);
	return (p && p.name) || name || 'Player';
};
GROUP.tt = uid => typeof BADGES !== 'undefined' ? ' ' + BADGES.titleHTML(uid, 'btitle small') : ''; // a player's title, next to their name
GROUP.rn = (r, k) => GROUP.currentName(r.names && r.names[k], r.players && r.players[k]); // a result's player k, by current name
GROUP.favHTML = (uid, cls = 'gfav') => { const f = GROUP.lookOf(uid).fav; return f && f.s && typeof sprite === 'function' ? sprite({ s: f.s, shiny: !!f.shiny }, cls) : ''; };
GROUP.saveLook = async patch => {
	if (!GROUP.on()) return;
	const uid = ACCOUNT.profile.uid;
	await ACCOUNT.db.doc(`players/${uid}`).set({ name: ACCOUNT.profile.name, lastSeen: Date.now(), ...patch }, { merge: true });
	let p = GROUP.players.find(x => x.uid === uid);
	if (!p) GROUP.players.push(p = { uid, name: ACCOUNT.profile.name });
	Object.assign(p, patch);
};
// every Pokémon in the game (base forms, evolutions, regional forms, Megas), for the partner picker
GROUP.allMons = async () => {
	if (GROUP._mons) return GROUP._mons;
	const data = await loadData(), mons = data.allMons || data.mons, seen = new Map(); // every form, even ones the draft leaves out
	const species = new Set(mons.map(m => m.b).filter(Boolean)); // every species' plain name ("Ho-Oh" is a species, "Raichu-Alola" a form)
	const kind = n => species.has(n) ? 'base' : /-Mega/.test(n) ? 'mega' : /-Gmax/.test(n) ? 'gmax' : /-(Alola|Galar|Hisui|Paldea)/.test(n) ? 'regional' : 'form';
	const add = m => { if (m && m.s && !seen.has(m.s)) seen.set(m.s, { s: m.s, n: m.n, t: m.t || [], k: kind(m.n) }); };
	for (const m of mons) { add(m); (m.v || []).forEach(add); (m.e || []).forEach(add); }
	return (GROUP._mons = [...seen.values()].sort((a, b) => a.n.localeCompare(b.n)));
};
GROUP.openProfile = async uid => {
	document.querySelectorAll('.modal.profilem').forEach(m => m.remove());
	const box = document.createElement('div');
	box.className = 'modal profilem';
	box.dataset.uid = uid;
	box.innerHTML = '<div class="panel modal-card profilecard" role="dialog" aria-label="Profile"><div class="sub center" style="padding:30px">Loading…</div></div>';
	box.onclick = ev => { if (ev.target === box) box.remove(); };
	document.body.appendChild(box);
	try { if (!GROUP.loaded || Date.now() - (GROUP.loadedAt || 0) > 30000) { await GROUP.load(); GROUP.loadedAt = Date.now(); } } catch (err) { console.error(err); }
	GROUP.drawProfile(box, uid);
};
GROUP.drawProfile = (box, uid) => {
	const e = GROUP.esc, mine = ACCOUNT.profile && uid === ACCOUNT.profile.uid, look = GROUP.lookOf(uid), now = Date.now();
	const names = {}; for (const r of GROUP.results) r.players && r.players.forEach((u, k) => { names[u] = r.names[k]; });
	const name = mine ? ACCOUNT.profile.name : look.name || names[uid] || 'Player';
	const trainer = mine ? GROUP.myTrainer() : look.trainer;
	const season = GROUP.stats(GROUP.results, GROUP.seasonOf(now), now).find(p => p.uid === uid) || { mw: 0, ml: 0 };
	const all = GROUP.stats(GROUP.results, 'all', now).find(p => p.uid === uid) || { mw: 0, ml: 0, gw: 0, gl: 0 };
	const board = GROUP.rank(GROUP.stats(GROUP.results, GROUP.seasonOf(now), now), 'wins').ranked, place = board.findIndex(p => p.uid === uid);
	const recent = GROUP.results.filter(r => r.players && r.players.includes(uid) && GROUP.state(r, now) !== 'live').slice(0, 5);
	const motto = look.motto && (mine || GROUP.mottoOk(look.motto)) ? look.motto : '';
	const res = r => { const k = r.players.indexOf(uid), o = 1 - k, st = GROUP.state(r, now);
		return `<div class="gres">${st === 'done' ? (r.winner === k ? '<span class="gwin">Won</span>' : '<span class="gloss">Lost</span>') : '<span class="note">not finished</span>'} vs <b>${e(GROUP.rn(r, o))}</b> ${r.score[k]}–${r.score[o]} <span class="note">${e(GROUP.modeName(r.mode))} · ${new Date(r.updated).toLocaleDateString()}</span></div>`; };
	box.querySelector('.profilecard').innerHTML = `
		<div class="pfhead">
			<div class="ptrainer">${trainer ? `<img src="${e(trainerImg(trainer))}" alt="">` : '<div class="pnotrainer">?</div>'}</div>
			<div class="pwho"><h2>${e(name)}</h2>${typeof BADGES !== 'undefined' ? BADGES.titleHTML(uid) : ''}${motto ? `<div class="pmotto">"${e(motto)}"</div>` : mine ? '<div class="note">No motto yet.</div>' : ''}
				<div class="pstats"><span><b>${season.mw}–${season.ml}</b> this season${place >= 0 ? ` · #${place + 1}` : ''}</span><span><b>${all.mw}–${all.ml}</b> all-time</span><span class="note">${all.gw}–${all.gl} in games</span></div>
				${!mine && typeof CHAT !== 'undefined' && CHAT.on() ? `<button class="pmsg" id="pMsg">💬 Message</button>` : ''}</div>
			<div class="pfav">${look.fav && look.fav.s ? `${mine ? `<button class="pfavbtn" id="pPet" title="Play with ${e(look.fav.n || 'your Pokémon')}">${sprite({ s: look.fav.s, shiny: !!look.fav.shiny })}</button>` : sprite({ s: look.fav.s, shiny: !!look.fav.shiny })}<div class="note">${look.fav.shiny ? '✨ ' : ''}${e(look.fav.n || '')}</div>${mine ? '<div class="pfplay">🐾 Tap to play</div>' : typeof PET !== 'undefined' ? PET.friendHTML(look, name) : ''}` : ''}</div>
		</div>
		${mine ? `<div class="psection">
			<div class="pfrow"><span>Trainer</span><span>${trainer ? e(trainerName(trainer)) : '<span class="note">Default (changes each game)</span>'}</span><button id="pTrainer">Change</button></div>
			<div class="pfrow"><span>Partner Pokémon</span><span>${look.fav && look.fav.s ? `${look.fav.shiny ? '✨ ' : ''}${e(look.fav.n)}` : '<span class="note">None yet</span>'}</span><button id="pFav">Change</button></div>
			<div class="pfrow"><span>Sprites</span><span class="note">${GROUP.spriteMode() === 'classic' ? 'Classic: Pokémon Showdown\'s small sprites. Lighter on phone data.' : '3D models: smooth animated 3D. Bigger downloads the first time.'}</span>
				<span class="pspr"><button class="chip ${GROUP.spriteMode() === '3d' ? 'on' : ''}" data-spr="3d">3D</button><button class="chip ${GROUP.spriteMode() === 'classic' ? 'on' : ''}" data-spr="classic">Classic</button></span></div>
			<div class="pfrow"><span>Motto</span><input id="pMotto" maxlength="${GROUP.MOTTO_MAX}" placeholder="A short line others see on your profile" value="${e(look.motto || '')}"><button id="pMottoSave">Save</button></div>
			<div class="autherr" id="pErr"></div>
		</div>` : ''}
		${typeof BADGES !== 'undefined' ? BADGES.profileHTML(uid, mine) : ''}
		${typeof TCG !== 'undefined' ? TCG.profileHTML(look, mine) : ''}
		${GROUP.cpuLine(look.cpu) ? `<div class="psection"><h3>vs Claudio</h3><div class="pcpu">${GROUP.cpuLine(look.cpu)}</div></div>` : ''}
		<div class="psection"><h3>Recent matches</h3>${recent.length ? recent.map(res).join('') : '<div class="note">No matches yet.</div>'}</div>
		${mine && ACCOUNT.profile.admin ? `<div class="psection padmin"><h3>Admin</h3>
			<div class="pfrow"><span>Test mode</span><span class="note">One screen, you play both seats. Test games aren't saved to history or records.</span><button id="pTest">Open</button></div>
			<div class="pfrow"><span>Bond Cards</span><span class="note">Make the cards for partners that reached max bond: a ready prompt and pictures for Gemini, then upload.</span><button id="pBond">Open</button></div>
			<div class="pfrow"><span>Group admin</span><span class="note">Members, invite code, match results, open rooms, the card economy, problem reports.</span><button id="pAdmin">Open</button></div></div>` : ''}
		${mine ? `<details class="psection pacct"><summary>Account & sync</summary>${accountSectionHTML()}</details>` : ''}
		<div class="center" style="padding-top:8px"><button id="pClose">Close</button></div>`;
	const q = s => box.querySelector(s), close = () => box.remove(), redraw = () => GROUP.drawProfile(box, uid);
	q('#pClose').onclick = close;
	if (q('.ppet')) q('.ppet').onclick = ev => PET.petFriend(uid, ev.currentTarget);
	if (q('#pMsg')) q('#pMsg').onclick = () => { close(); CHAT.openWith(uid, name); };
	if (typeof TCG !== 'undefined' && TCG.bindShowcase) TCG.bindShowcase(box, mine);
	if (typeof BADGES !== 'undefined') BADGES.bindProfile(box, uid, mine, redraw);
	if (!mine) return;
	if (q('#pPet')) q('#pPet').onclick = () => PET.open(look.fav);
	bindAccountSection(box, close);
	if (q('#pAdmin')) q('#pAdmin').onclick = () => GROUP.openAdmin();
	if (q('#pBond')) q('#pBond').onclick = () => BOND.openAdmin();
	if (q('#pTest')) q('#pTest').onclick = () => { close(); document.querySelectorAll('.modal').forEach(m => m.remove()); startTestMode(); };
	q('#pTrainer').onclick = () => openTrainerPicker(0, t => { localStorage.setItem('dr-trainer', t || ''); localStorage.removeItem('dr-trainer-0'); localStorage.removeItem('dr-trainer-1');
		GROUP.saveLook({ trainer: t || '' }).catch(() => toast("Couldn't save. Check your connection.")).then(redraw); });
	q('#pFav').onclick = () => GROUP.openFavPicker(look.fav, fav => GROUP.saveLook({ fav }).then(() => { redraw(); if (typeof PET !== 'undefined') PET.refreshButton(); }, () => toast("Couldn't save. Check your connection.")));
	const save = async () => {
		const m = q('#pMotto').value.replace(/\s+/g, ' ').trim().slice(0, GROUP.MOTTO_MAX);
		if (m && !GROUP.mottoOk(m)) { q('#pErr').textContent = "That motto isn't allowed. Try different words."; return; }
		try { await GROUP.saveLook({ motto: m }); toast(m ? 'Motto saved.' : 'Motto removed.'); redraw(); }
		catch { q('#pErr').textContent = "Couldn't save. Check your connection."; }
	};
	q('#pMottoSave').onclick = save;
	box.querySelectorAll('[data-spr]').forEach(b => b.onclick = () => {
		localStorage.setItem('dr-sprites', b.dataset.spr);
		toast(b.dataset.spr === 'classic' ? 'Classic sprites on.' : '3D sprites on.');
		redraw();
		if (typeof render === 'function') try { render(); } catch {}
	});
	q('#pMotto').onkeydown = ev => { if (ev.key === 'Enter') save(); };
};
GROUP.FAV_TYPES = ['Normal', 'Fire', 'Water', 'Grass', 'Electric', 'Ice', 'Fighting', 'Poison', 'Ground', 'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy'];
GROUP.FAV_KINDS = [['', 'All'], ['base', 'Regular'], ['mega', 'Mega'], ['regional', 'Regional'], ['gmax', 'Gigantamax'], ['form', 'Other forms']];
// every Pokémon and form, A to Z: filter by name, type (pick up to two) and kind of form; the full list scrolls (drawn in batches)
GROUP.openFavPicker = async (cur, onPick) => {
	const mons = await GROUP.allMons(), e = GROUP.esc;
	let pick = cur && cur.s ? { ...cur } : null, query = '', types = [], kind = '', shown = [], drawn = 0, pin = true;
	const box = document.createElement('div');
	box.className = 'modal';
	box.innerHTML = `<div class="panel modal-card party favpick" role="dialog" aria-label="Choose your partner Pokémon">
		<button class="dicebtn" id="favDice" title="Random Pokémon (press again for another)" aria-label="Random Pokémon">🎲</button>
		<h2 style="margin:0 0 4px">Partner Pokémon</h2><div class="sub">Shown next to your name around the group, and it's your pet.</div>
		<div class="trtools"><input type="search" id="favSearch" placeholder="Search (Pikachu, Garchomp, Mega…)" autocomplete="off">
			<label class="note favshiny"><input type="checkbox" id="favShiny" ${pick && pick.shiny ? 'checked' : ''}> ✨ Shiny</label></div>
		<div class="favfilters">
			<div class="favtypes">${GROUP.FAV_TYPES.map(t => `<button class="favtype" data-ftype="${t}" style="--tc:${(typeof TYPE_COLORS !== 'undefined' && TYPE_COLORS[t]) || '#777'}">${t}</button>`).join('')}</div>
			<div class="favkinds">${GROUP.FAV_KINDS.map(([k, n]) => `<button class="chip ${k === '' ? 'on primary' : ''}" data-fkind="${k}">${n}</button>`).join('')}<span class="note favcount"></span></div>
		</div>
		<div class="favgrid"></div>
		<div class="center trbtns"><button class="primary" id="favDone">Done</button><button id="favNone">No partner</button></div></div>`;
	const grid = box.querySelector('.favgrid'), shiny = () => box.querySelector('#favShiny').checked;
	const card = m => `<button class="trainer ${pick && pick.s === m.s ? 'on' : ''}" data-fav="${e(m.s)}" title="${e(m.n)} · ${e(m.t.join('/'))}">${sprite({ s: m.s, shiny: shiny() })}<span>${e(m.n)}</span></button>`;
	const more = () => { // the next batch, as you scroll near the end
		if (drawn >= shown.length) return;
		const next = shown.slice(drawn, drawn + 120);
		drawn += next.length;
		const tail = grid.querySelector('.favend');
		if (tail) tail.remove();
		grid.insertAdjacentHTML('beforeend', next.map(card).join('') + (drawn < shown.length ? '<div class="favend note">Loading more…</div>' : ''));
	};
	const list = () => {
		const qy = query.trim().toLowerCase();
		shown = mons.filter(m => (!qy || m.n.toLowerCase().includes(qy)) && types.every(t => m.t.includes(t)) && (!kind || m.k === kind));
		if (pin && pick && shown.some(m => m.s === pick.s)) shown = [shown.find(m => m.s === pick.s), ...shown.filter(m => m.s !== pick.s)]; // your current / rolled pick first
		box.querySelector('.favcount').textContent = `${shown.length} Pokémon`;
		box.querySelectorAll('[data-ftype]').forEach(b => b.classList.toggle('on', types.includes(b.dataset.ftype)));
		box.querySelectorAll('[data-fkind]').forEach(b => { const on = b.dataset.fkind === kind; b.classList.toggle('on', on); b.classList.toggle('primary', on); });
		grid.innerHTML = shown.length ? '' : '<div class="sub" style="grid-column:1/-1;padding:20px;text-align:center">No Pokémon match. Try fewer filters.</div>';
		grid.scrollTop = 0; drawn = 0; more();
	};
	grid.onscroll = () => { if (grid.scrollTop + grid.clientHeight > grid.scrollHeight - 600) more(); };
	grid.onclick = ev => {
		const b = ev.target.closest('[data-fav]');
		if (!b) return;
		const m = mons.find(x => x.s === b.dataset.fav);
		pick = { s: m.s, n: m.n }; pin = false;
		grid.querySelectorAll('.trainer').forEach(x => x.classList.toggle('on', x === b));
	};
	box.querySelectorAll('[data-ftype]').forEach(b => b.onclick = () => {
		const t = b.dataset.ftype;
		types = types.includes(t) ? types.filter(x => x !== t) : [...types.slice(-1), t]; // up to two types
		list();
	});
	box.querySelectorAll('[data-fkind]').forEach(b => b.onclick = () => { kind = b.dataset.fkind; list(); });
	box.querySelector('#favSearch').oninput = ev => { query = ev.target.value; list(); };
	box.querySelector('#favShiny').onchange = list;
	// a random Pokémon from what's shown (shown first in the list); press again for another, Done saves it
	box.querySelector('#favDice').onclick = ev => {
		const from = shown.length ? shown : mons;
		let m; do { m = from[Math.floor(Math.random() * from.length)]; } while (from.length > 1 && pick && m.s === pick.s);
		pick = { s: m.s, n: m.n }; pin = true; list(); // keeps your filters: roll a random Fire type, a random Mega…
		const d = ev.currentTarget; d.classList.remove('roll'); void d.offsetWidth; d.classList.add('roll');
	};
	box.querySelector('#favDone').onclick = () => { box.remove(); if (pick) onPick({ s: pick.s, n: pick.n, shiny: shiny() }); };
	box.querySelector('#favNone').onclick = () => { box.remove(); onPick(null); };
	box.onclick = ev => { if (ev.target === box) box.remove(); };
	document.body.appendChild(box);
	list();
	box.querySelector('#favSearch').focus();
};

// ---------- admin tools (only work for the admin: the database rules check it) ----------
GROUP.admin = { tab: 'members', data: null };
// a reported conversation (💬 Report in Messages): its messages, readable
GROUP.dmReportHTML = r => {
	let dm = null; try { dm = JSON.parse(r.ctx).dm; } catch { /* not a conversation */ }
	if (!dm || !Array.isArray(dm.msgs)) return '';
	const e = GROUP.esc;
	return `<div class="admdm">${dm.msgs.map(m => `<div><span class="note">${e(new Date(m.at).toLocaleString())}</span> <b>${e(m.who)}:</b> ${e(m.text)}</div>`).join('')}</div>`;
};
GROUP.adminLoad = async () => {
	const db = ACCOUNT.db;
	const [mem, inv, res, pl, rooms] = await Promise.all([
		db.collection('members').get(), db.doc('config/invite').get(),
		db.collection('results').orderBy('updated', 'desc').limit(100).get(), db.collection('players').get(), db.collection('rooms').get()]);
	const players = {}; pl.docs.forEach(d => { players[d.id] = CLEAN.player({ ...d.data(), uid: d.id }); });
	GROUP.admin.data = {
		members: mem.docs.map(d => ({ uid: d.id, ...d.data(), look: players[d.id] || {} })).sort((a, b) => (a.created || 0) - (b.created || 0)),
		invite: inv.exists ? inv.data().code : '',
		results: res.docs.map(d => CLEAN.result({ ...d.data(), id: d.id })),
		rooms: rooms.docs.map(d => ({ ...CLEAN.room(d.data()), uid: d.id })),
		reports: [],
	};
	try { // separate, so the rest still loads if this part can't
		const rep = await db.collection('reports').orderBy('at', 'desc').limit(60).get();
		GROUP.admin.data.reports = rep.docs.map(d => ({ id: d.id, ...d.data() }));
	} catch (e) { console.warn('reports', e.code || e); }
	if (GROUP.admin.tab === 'cards') await GROUP.adminCards();
};
// the card economy: loaded only when the Cards tab is opened (it reads every collection)
GROUP.adminCards = async () => {
	const D = GROUP.admin.data;
	D.tcg = null; D.tcgErr = '';
	try { D.tcg = await TCG.adminLoad(ACCOUNT.db, D.members); } catch (e) { console.warn('cards', e); D.tcgErr = "Couldn't load the collections."; }
};
GROUP.openAdmin = async () => {
	document.querySelectorAll('.modal.adminm').forEach(m => m.remove());
	const box = document.createElement('div');
	box.className = 'modal adminm';
	box.innerHTML = '<div class="panel modal-card groupcard admincard" role="dialog" aria-label="Group admin"><div class="sub center" style="padding:30px">Loading…</div></div>';
	box.onclick = ev => { if (ev.target === box) box.remove(); };
	document.body.appendChild(box);
	try { await GROUP.adminLoad(); }
	catch (err) {
		console.error(err);
		box.querySelector('.admincard').innerHTML = `<div class="sub center" style="padding:20px">${err && err.code === 'permission-denied' ? 'Only the admin can open this.' : "Couldn't load. Check your connection and try again."}</div><div class="center"><button id="aClose">Close</button></div>`;
		box.querySelector('#aClose').onclick = () => box.remove();
		return;
	}
	GROUP.drawAdmin(box);
};
GROUP.drawAdmin = box => {
	const A = GROUP.admin, D = A.data, e = GROUP.esc, me = ACCOUNT.profile.uid, now = Date.now();
	D.reports = D.reports || [];
	const day = t => t ? new Date(t).toLocaleDateString() : '–';
	let body = '';
	if (A.tab === 'members') {
		body = `<div class="note">${D.members.length} member${D.members.length === 1 ? '' : 's'}. Removing someone signs them out and keeps them out; their match results stay in the records.</div>
		<table class="gtable atable"><thead><tr><th>Player</th><th class="ahide">Username</th><th class="ahide">Joined</th><th>Last seen</th><th>Motto</th><th></th></tr></thead><tbody>
		${D.members.map(m => `<tr class="${m.uid === me ? 'me' : ''}"><td>${GROUP.favHTML(m.uid)}<b>${e(m.name)}</b>${m.admin ? ' <span class="note">(admin)</span>' : ''}</td><td class="ahide">${e(m.username)}</td><td class="ahide">${day(m.created)}</td><td>${day(m.look.lastSeen)}</td>
			<td>${m.look.motto ? `<span class="${GROUP.mottoOk(m.look.motto) ? '' : 'abad'}" title="${GROUP.mottoOk(m.look.motto) ? '' : 'Fails the word filter: hidden from others'}">"${e(m.look.motto)}"</span> <button class="asmall" data-aclear="${e(m.uid)}">Clear</button>` : '<span class="note">–</span>'}</td>
			<td>${m.uid === me ? '' : `<button class="asmall danger" data-aremove="${e(m.uid)}">Remove</button>`}</td></tr>`).join('')}</tbody></table>
		<div class="note">Forgotten passwords: if the player linked Google, they sign in with Google. Otherwise reset it in the Firebase console (Authentication → Users), where the username shows as <i>username@players.andthenwefight.app</i>.</div>`;
	} else if (A.tab === 'invite') {
		body = `<div class="sub">New players need this code to create an account. Changing it doesn't affect anyone who already joined.</div>
		<div class="pfrow"><span>Invite code</span><input id="aInvite" value="${e(D.invite)}" maxlength="64" autocomplete="off" spellcheck="false"><button id="aInviteSave">Save</button></div>
		<div class="seat-row"><button id="aInviteNew">Make a new random code</button> <button id="aInviteCopy">Copy code</button></div>
		<div class="autherr" id="aErr"></div>`;
	} else if (A.tab === 'results') {
		body = `<div class="note">The last ${D.results.length} recorded matches. Delete a result to take it out of everyone's records (for example, a match played by mistake).</div>
		<div class="gplist">${D.results.map(r => { const st = GROUP.state(r, now);
			return `<div class="gres aresult"><span><b>${e(GROUP.rn(r, 0))}</b> ${Number(r.score[0]) || 0}–${Number(r.score[1]) || 0} <b>${e(GROUP.rn(r, 1))}</b> <span class="note">${e(GROUP.modeName(r.mode))} · ${day(r.updated)} · ${st === 'done' ? `🏆 ${e(GROUP.rn(r, r.winner))}` : st === 'live' ? 'playing now' : 'not finished'}</span></span>
				<button class="asmall danger" data-aresult="${e(r.id)}">Delete</button></div>`; }).join('') || '<div class="note">No matches recorded yet.</div>'}</div>`;
	} else if (A.tab === 'cards') {
		body = D.tcg ? TCG.adminHTML(D.tcg, GROUP.currentName) : `<div class="sub center" style="padding:20px">${D.tcgErr ? e(D.tcgErr) : 'Loading everyone\'s collections…'}</div>`;
	} else if (A.tab === 'reports') {
		const when = t => t && t.toDate ? t.toDate().toLocaleString() : '–';
		const pretty = s => { try { return JSON.stringify(JSON.parse(s), null, 1); } catch { return s || ''; } };
		body = `<div class="note">Problems players reported, and errors their pages hit (sent on their own). Newest first.</div>
		<div class="gplist">${D.reports.map(r => `<div class="gres arep ${r.done ? 'done' : ''}"><b>${r.kind === 'error' ? '⚠️ Error' : '📝 Report'}</b> · <b>${e(GROUP.currentName(r.name, r.uid))}</b> <span class="note">${e(when(r.at))} · version ${e(r.v)}</span>
			<div>${e(r.text)}</div>
			${GROUP.dmReportHTML(r)}<details><summary class="note">What was on screen${r.errors && r.errors !== '[]' ? ' + recent errors' : ''}</summary><pre>${e(pretty(r.ctx))}</pre>${r.errors && r.errors !== '[]' ? `<pre>${e(pretty(r.errors))}</pre>` : ''}</details>
			<div style="margin-top:6px">${r.done ? '' : `<button class="asmall" data-arepdone="${e(r.id)}">Mark handled</button> `}<button class="asmall danger" data-arepdel="${e(r.id)}">Delete</button></div></div>`).join('') || '<div class="note">Nothing reported. 🎉</div>'}</div>`;
	} else {
		const live = D.rooms.filter(r => now - (r.updated || 0) < GROUP.STALE_ROOM);
		body = `<div class="note">Rooms listed in Open rooms right now. Closing one only takes it off the list; the host's game keeps going.</div>
		<div class="gplist">${D.rooms.map(r => `<div class="gres aresult"><span><b>${e(r.name)}</b>${r.friend ? ` vs <b>${e(r.friendName)}</b>` : ''} <span class="note">room ${e(r.code)} · ${live.includes(r) ? 'open' : 'gone quiet'} · ${new Date(r.updated).toLocaleTimeString()}</span></span>
			<button class="asmall danger" data-aroom="${e(r.uid)}">Close</button></div>`).join('') || '<div class="note">No open rooms.</div>'}</div>
		<div class="note" style="margin-top:8px">Relay (for players whose networks block direct connections): usage and limits are on the <a href="https://dashboard.metered.ca" target="_blank" rel="noopener">Metered dashboard</a>.</div>`;
	}
	box.querySelector('.admincard').innerHTML = `<h2 style="margin:0 0 6px">Group admin</h2>
		<div class="gtabs">${[['members', 'Members'], ['invite', 'Invite code'], ['results', 'Match results'], ['rooms', 'Open rooms'], ['cards', 'Cards'], ['reports', `Reports${D.reports.filter(r => !r.done).length ? ` (${D.reports.filter(r => !r.done).length})` : ''}`]].map(([t, n]) => `<button class="chip ${A.tab === t ? 'on' : ''}" data-atab="${t}">${n}</button>`).join('')}</div>
		<div class="gbody">${body}</div>
		<div class="center" style="padding-top:8px"><button id="aClose">Close</button></div>`;
	const q = s => box.querySelector(s), redraw = () => GROUP.drawAdmin(box), db = ACCOUNT.db;
	const act = async (fn, okMsg) => { try { await fn(); if (okMsg) toast(okMsg); await GROUP.adminLoad(); GROUP.loaded = false; redraw(); } catch (err) { console.error(err); toast(err && err.code === 'permission-denied' ? 'Not allowed.' : "Couldn't do that. Check your connection."); } };
	q('#aClose').onclick = () => box.remove();
	box.querySelectorAll('[data-atab]').forEach(b => b.onclick = async () => {
		A.tab = b.dataset.atab; redraw();
		if (A.tab === 'cards' && !D.tcg) { await GROUP.adminCards(); if (A.tab === 'cards') redraw(); }
	});
	box.querySelectorAll('[data-arepdone]').forEach(b => b.onclick = () => act(() => db.doc(`reports/${b.dataset.arepdone}`).update({ done: true })));
	box.querySelectorAll('[data-arepdel]').forEach(b => b.onclick = () => act(() => db.doc(`reports/${b.dataset.arepdel}`).delete(), 'Deleted.'));
	box.querySelectorAll('[data-aclear]').forEach(b => b.onclick = () => act(() => db.doc(`players/${b.dataset.aclear}`).update({ motto: '' }), 'Motto cleared.'));
	box.querySelectorAll('[data-aremove]').forEach(b => b.onclick = () => {
		const m = D.members.find(x => x.uid === b.dataset.aremove);
		if (!confirm(`Remove ${m.name} from the group?\n\nThey'll be signed out and can't get back in. Their match results stay in the records. Their username stays taken.`)) return;
		act(async () => { await db.doc(`players/${m.uid}`).delete().catch(() => {}); await db.doc(`rooms/${m.uid}`).delete().catch(() => {}); await db.doc(`members/${m.uid}`).delete(); }, `${m.name} was removed.`);
	});
	box.querySelectorAll('[data-aresult]').forEach(b => b.onclick = () => { if (confirm('Delete this match result from everyone\'s records?')) act(() => db.doc(`results/${b.dataset.aresult}`).delete(), 'Result deleted.'); });
	// Cards → Give BP: leaves a gift their site pays out next time it loads (or right away if they're on)
	box.querySelectorAll('[data-agift]').forEach(b => b.onclick = () => {
		if (typeof ADJ !== 'undefined') {
			const pl = ((D.tcg && D.tcg.players) || []).find(x => x.uid === b.dataset.agift), m = D.members.find(x => x.uid === b.dataset.agift);
			return ADJ.open({ uid: b.dataset.agift, name: b.dataset.aname, st: pl && pl.st, pet: m && m.look && m.look.pet });
		}
		const name = b.dataset.aname, raw = prompt(`How many Battle Points to give ${name}?\n\nUse a minus sign to take BP away (for example -500).`, '100');
		if (raw === null) return;
		const bp = Math.round(Number(String(raw).replace(/[,\s]/g, '').replace('−', '-')));
		if (!bp || Math.abs(bp) > 100000) { toast('Give or take between 1 and 100,000 BP (use a minus sign to take).'); return; }
		const take = bp < 0, n = Math.abs(bp).toLocaleString();
		const note = (prompt(`A note ${name} will see with it (optional):`, '') || '').trim().slice(0, 120);
		if (!confirm(take ? `Take ${n} BP from ${name}?\n\nIf they have less than that, their BP goes to 0.` : `Give ${name} ${n} BP?`)) return;
		act(() => db.collection(`members/${b.dataset.agift}/gifts`).add({ bp, note, at: Date.now(), by: String((ACCOUNT.profile && ACCOUNT.profile.name) || 'the admin').slice(0, 40) }),
			take ? `Sent. ${name} loses ${n} BP the next time the site loads for them.` : `🎁 Sent. ${name} gets ${n} BP the next time the site loads for them.`);
	});
	box.querySelectorAll('[data-aroom]').forEach(b => b.onclick = () => act(() => db.doc(`rooms/${b.dataset.aroom}`).delete(), 'Room closed.'));
	if (q('#aInviteSave')) {
		const save = () => { const c = q('#aInvite').value.trim();
			if (c.length < 6) { q('#aErr').textContent = 'Use at least 6 characters.'; return; }
			act(() => db.doc('config/invite').update({ code: c }), 'Invite code changed.'); };
		q('#aInviteSave').onclick = save;
		q('#aInvite').onkeydown = ev => { if (ev.key === 'Enter') save(); };
		q('#aInviteNew').onclick = () => { const ch = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789', r = crypto.getRandomValues(new Uint32Array(12)); q('#aInvite').value = [...r].map(x => ch[x % ch.length]).join(''); q('#aErr').textContent = 'Not saved yet: press Save.'; };
		q('#aInviteCopy').onclick = () => { const c = q('#aInvite').value; (navigator.clipboard ? navigator.clipboard.writeText(c) : Promise.reject()).then(() => toast('Invite code copied.'), () => prompt('Copy this code:', c)); };
	}
};

GROUP.start = () => {
	if (!GROUP.on()) return;
	GROUP.showButton(); GROUP.touch(); GROUP.watchRooms();
	if (typeof PET !== 'undefined') PET.start();
	if (typeof CPU !== 'undefined') CPU.cloudStart();
	if (typeof TCG !== 'undefined') TCG.start();
	if (typeof CHAT !== 'undefined') CHAT.start();
	if (typeof NOTIFY !== 'undefined') NOTIFY.start();
	if (typeof BADGES !== 'undefined') BADGES.start();
	if (typeof BOND !== 'undefined') BOND.start();
	// a room left behind when the host closed the tab without leaving: clear it (unless this tab is hosting again)
	setTimeout(() => { if (typeof MODE === 'undefined' || MODE !== 'host') ACCOUNT.db.doc(`rooms/${ACCOUNT.profile.uid}`).delete().catch(() => {}); }, 5000);
};
