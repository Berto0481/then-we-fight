// And Then We Fight: the group page (records, leaderboard, head-to-head) and open rooms.
// Shared data in Firestore (members only, see firestore.rules):
//   players/{uid}  { name, lastSeen }                         each player writes their own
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
GROUP.modeName = m => ({ standard: 'Standard', legendary: 'Legendary', mega: 'Mega', fusion: 'Fusion' })[m] || (m ? m[0].toUpperCase() + m.slice(1) : 'Draft');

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
	ACCOUNT.db.doc(`players/${ACCOUNT.profile.uid}`).set({ name: ACCOUNT.profile.name, lastSeen: Date.now() }).catch(e => console.warn('players', e.code || e));
};
GROUP.roomKey = '';
GROUP.listed = () => localStorage.getItem('dr-room-private') !== '1';
GROUP.syncRoom = (force) => {
	if (!GROUP.on()) return;
	const ref = ACCOUNT.db.doc(`rooms/${ACCOUNT.profile.uid}`);
	const hosting = typeof MODE !== 'undefined' && MODE === 'host' && NET && NET.code && S;
	if (!hosting || !GROUP.listed()) {
		if (GROUP.roomKey) { GROUP.roomKey = ''; ref.delete().catch(() => {}); }
		return;
	}
	const room = {
		code: NET.code, name: ACCOUNT.profile.name, mode: (S.settings && S.settings.mode) || 'standard', rounds: Number(S.settings && S.settings.rounds) || 0,
		friend: !!NET.friend, friendName: NET.friend && S.players && S.players[1] ? String(S.players[1].name) : '',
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
	const st = hbStatus();
	if (NET.friendUid === ACCOUNT.profile.uid) return; // playing yourself doesn't count
	const id = `${ACCOUNT.profile.uid}_${NET.code}-${st.matchId}`;
	const started = parseInt(st.matchId, 36) || Date.now();
	const done = st.matchWinner === 0 || st.matchWinner === 1;
	const data = {
		players: [ACCOUNT.profile.uid, NET.friendUid], names: st.names.map(String), score: st.score.map(Number),
		winner: done ? st.matchWinner : null, status: done ? 'done' : 'live', mode: String((S.settings && S.settings.mode) || 'standard'),
		started, updated: Date.now(),
	};
	const key = JSON.stringify([id, data.score, data.status]);
	if (GROUP.lastRecorded === key && !done) return;
	GROUP.lastRecorded = key;
	ACCOUNT.db.doc(`results/${id}`).set(data).catch(e => console.warn('results', e.code || e));
};

// ---------- reading ----------
GROUP.load = async () => {
	if (!GROUP.on()) return;
	const [res, pl] = await Promise.all([
		ACCOUNT.db.collection('results').orderBy('updated', 'desc').limit(2000).get(),
		ACCOUNT.db.collection('players').get(),
	]);
	GROUP.results = res.docs.map(d => ({ id: d.id, ...d.data() }));
	GROUP.players = pl.docs.map(d => ({ uid: d.id, ...d.data() }));
	GROUP.loaded = true;
};
GROUP.watchRooms = () => {
	if (!GROUP.on() || GROUP.roomsUnsub) return;
	GROUP.roomsUnsub = ACCOUNT.db.collection('rooms').onSnapshot(snap => {
		GROUP.rooms = snap.docs.map(d => ({ uid: d.id, ...d.data() }));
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
		<div><b>${e(r.name)}</b>${r.friend ? ` vs <b>${e(r.friendName || '?')}</b>` : ''} <span class="note">${e(GROUP.modeName(r.mode))}${r.rounds ? `, ${r.rounds} rounds` : ''} · ${r.friend ? e(phase(r)) : 'waiting for a player'}</span></div>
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
		return `<div class="gres">${tag} <b>${e(r.names[s])}</b> ${r.score[s]}–${r.score[o]} <b>${e(r.names[o])}</b> <span class="note">${e(GROUP.modeName(r.mode))} · ${new Date(r.updated).toLocaleDateString()}</span></div>`;
	};
	let body = '';
	if (v.tab === 'board') {
		const rows = GROUP.stats(GROUP.results, v.season, now), { ranked, waiting } = GROUP.rank(rows, v.sort);
		const line = (p, i) => `<tr class="${p.uid === me ? 'me' : ''}"><td>${i === null ? '' : i + 1}</td><td><button class="linkish" data-gplayer="${e(p.uid)}">${e(names[p.uid] || p.name)}</button></td>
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
			const open = v.player === uid, mine = GROUP.results.filter(r => r.players && r.players.includes(uid)).slice(0, 15);
			return `<div class="gplayer ${open ? 'open' : ''}"><button class="gprow" data-gplayer="${e(uid)}"><b>${e(names[uid])}</b>${uid === me ? ' <span class="note">(you)</span>' : ''}
				<span class="note">${rec(p)} in matches · ${p.gw}–${p.gl} in games${p.unfinished ? ` · ${p.unfinished} unfinished` : ''} · seen ${ago(seen[uid])}</span></button>
				${open ? `<div class="gplist">${mine.length ? mine.map(r => result(r, uid)).join('') : '<div class="note">No matches yet.</div>'}</div>` : ''}</div>`;
		}).join('') || '<div class="sub center">Nobody here yet.</div>'}</div>`;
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
		<div class="gtabs">${[['board', 'Leaderboard'], ['players', 'Players'], ['h2h', 'Head-to-head']].map(([t, n]) => `<button class="chip ${v.tab === t ? 'on' : ''}" data-gtab="${t}">${n}</button>`).join('')}</div>
		<div class="gbody">${body}</div>
		<div class="note">Everyone in the group sees results only (who played whom, the score and the date). Teams, builds and replays stay private.</div>
		<div class="center" style="padding-top:8px"><button id="gClose">Close</button></div>`;
	const q = s => box.querySelector(s), redraw = () => GROUP.draw(box);
	GROUP.bindRooms(box);
	q('#gClose').onclick = () => box.remove();
	box.querySelectorAll('[data-gtab]').forEach(b => b.onclick = () => { v.tab = b.dataset.gtab; redraw(); });
	box.querySelectorAll('[data-gsort]').forEach(b => b.onclick = () => { v.sort = b.dataset.gsort; redraw(); });
	box.querySelectorAll('[data-gplayer]').forEach(b => b.onclick = () => { const u = b.dataset.gplayer; v.player = v.tab === 'players' && v.player === u ? null : u; v.tab = 'players'; redraw(); });
	if (q('#gSeason')) q('#gSeason').onchange = ev => { v.season = ev.target.value; redraw(); };
	if (q('#gA')) q('#gA').onchange = ev => { v.a = ev.target.value; if (v.b === v.a) v.b = null; redraw(); };
	if (q('#gB')) q('#gB').onchange = ev => { v.b = ev.target.value; redraw(); };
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
GROUP.start = () => { if (!GROUP.on()) return; GROUP.showButton(); GROUP.touch(); GROUP.watchRooms(); };
