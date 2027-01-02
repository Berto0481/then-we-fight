// Claudio: the computer opponent. Seat 2 (p2) in "vs Claudio" games (MODE 'cpu').
// He plays fair: in the draft he sees only his own seat's view (your hidden picks stay hidden from him), and in battle
// only public information (species, HP %, boosts, status, field, abilities that have been revealed), never your
// moves, items or spreads. His team is built with the same ✨ Recommend logic players have.
// Difficulty: easy (loose picks, mostly his hardest-hitting move), normal (good picks, type matchups, sometimes switches
// out of bad spots, finishes weakened Pokémon), hard (synergy drafting, damage calcs, set-ups, tera, smarter bans and
// leads), expert (hard's draft, plus the full ✨ Recommend search for his builds and the look-ahead battle brain in
// singles: it plays each option forward against your likely replies, with guesses in place of anything you haven't shown).
// Easy, Normal and Hard build with the rules-based Recommend (the one before the battle-tested search).
'use strict';

const CPU = {
	name: 'Claudio',
	seat: 1,
	level: ['easy', 'normal', 'hard', 'expert'].includes(localStorage.getItem('dr-cpu-level')) ? localStorage.getItem('dr-cpu-level') : 'normal',
	timer: null, busy: false,
	sets: null, // his built team (builder format), once his draft is done
	built: null, // which draft it was built for
	seen: { abilities: {} }, // battle: abilities he has seen revealed, by foe species
};
CPU.on = () => typeof MODE !== 'undefined' && MODE === 'cpu';
CPU.lv = () => ({ easy: 0, normal: 1, hard: 2, expert: 3 })[CPU.level];
CPU.LEVELS = ['easy', 'normal', 'hard', 'expert'];
CPU.setLevel = lvl => { CPU.level = lvl; localStorage.setItem('dr-cpu-level', lvl); };
const cpuRand = n => Math.floor(Math.random() * n);
const cpuDex = () => window.DraftBattleEngine && DraftBattleEngine.Dex;

// ---------- starting a game vs Claudio ----------
CPU.start = async name => {
	const { mons, abil, moveData } = await loadData();
	MODE = 'cpu'; testSeat = 0;
	LOCAL = DraftEngine.create(mons, abil, null, moveData);
	LOCAL.act('join', { name, seat: 0 }, undefined);
	LOCAL.act('join', { name: CPU.name, seat: 1 }, undefined);
	CPU.sets = null; CPU.built = null; CPU.seen = { abilities: {} }; CPU.picks = null; CPU.gameNotes = []; CPU.refusals = 0; CPU.said = new Set(); CPU.history = [];
	CPU.clearSave();
	CPU.session = Math.random().toString(36).slice(2, 10); CPU.claimedAt = Date.now(); CPU.yielded = false; CPU.synced = false;
	localRefresh();
	loadBattleEngine().catch(() => {}); // his draft uses Showdown's ability ratings; get it early
	loadBuilderData().catch(() => {});
	loadRecommendData().catch(() => {});
	loadCalc().catch(() => {});
};
// ---------- an unfinished match survives a refresh ----------
// Saved in this browser (dr-cpu-match) after every change: the draft, the battle (seed + every choice, replayed on
// resume) and what Claudio keeps in his head. The home screen then offers "Resume" or "Abandon". Cleared when the
// match ends, when you leave it, or when a new one starts.
CPU.SAVE = 'dr-cpu-match';
// a tournament match vs a bot has its own save (this browser only), so a match vs Claudio and a tournament match can
// both be left unfinished and picked up again, each from its own section
CPU.TOUR_SAVE = 'dr-tour-match';
CPU.tourOn = () => typeof TOUR !== 'undefined' && !!TOUR.cur;
CPU.saveKey = () => CPU.tourOn() ? CPU.TOUR_SAVE : CPU.SAVE;
// Signed in, the save also goes to your account (members/{uid}/cpu/match, only you can read it), so a match started
// on one device can be finished on another. The newest save wins; resuming on another device takes the match over,
// and the first device stops ("This match continued on another device"). Each page that plays has its own session id.
CPU.session = Math.random().toString(36).slice(2, 10);
// this browser, across page loads (so "last played on…" only shows for a match from another device)
CPU.deviceId = (() => { try { let id = localStorage.getItem('dr-device-id'); if (!id) { id = Math.random().toString(36).slice(2, 10); localStorage.setItem('dr-device-id', id); } return id; } catch { return 'x'; } })();
CPU.device = () => /iPad|Tablet/i.test(navigator.userAgent) ? 'tablet' : /Mobi|Android|iPhone/i.test(navigator.userAgent) ? 'phone' : 'computer';
CPU.cloudOn = () => typeof GROUP !== 'undefined' && GROUP.on();
// two kinds of saved match, each with its own copy in the account: vs Claudio (cpu/match) and a tournament match vs
// a bot (cpu/tour). CPU.cloud / CPU.deleting are the ones of the match being played (or of Claudio's, off a match).
CPU.kind = () => CPU.tourOn() ? 'tour' : 'cpu';
CPU.cloudRef = (k = CPU.kind()) => ACCOUNT.db.doc(`members/${ACCOUNT.profile.uid}/cpu/${k === 'tour' ? 'tour' : 'match'}`);
CPU.cs = { cpu: { cloud: undefined, deleting: false }, tour: { cloud: undefined, deleting: false } }; // cloud: undefined = not checked yet, null = none
Object.defineProperty(CPU, 'cloud', { get: () => CPU.cs[CPU.kind()].cloud, set: v => { CPU.cs[CPU.kind()].cloud = v; } });
Object.defineProperty(CPU, 'deleting', { get: () => CPU.cs[CPU.kind()].deleting, set: v => { CPU.cs[CPU.kind()].deleting = v; } });
CPU.snapshotNow = () => {
	const st = LOCAL.state;
	const mind = { sets: CPU.sets, picks: CPU.picks || null, seen: CPU.seen, gameNotes: CPU.gameNotes || [], refusals: CPU.refusals || 0,
		notedGame: CPU.notedGame || null, noted: CPU.noted || null, notedLead: CPU.notedLead || null, said: [...CPU.said], history: CPU.history || [] };
	const battle = HB && HB.teams && (HB.teams[0] || HB.teams[1] || HB.score[0] || HB.score[1] || HB.bans[0].length || HB.bans[1].length) ? hbSnapshot() : null;
	return { at: Date.now(), name: st.players[0].name, level: CPU.level, state: LOCAL.exportState(), battle, mind, tour: CPU.tourOn() ? { ...TOUR.cur, reported: false } : null, // (which tournament match, for another device)
		device: CPU.device(), deviceId: CPU.deviceId, session: CPU.session, uid: CPU.cloudOn() ? ACCOUNT.profile.uid : null, synced: !!CPU.synced };
};
CPU.save = () => {
	if (!CPU.on() || !LOCAL || CPU.restoring || CPU.yielded || CPU.saveTimer) return; // at most every quarter second
	CPU.saveTimer = setTimeout(() => {
		CPU.saveTimer = null;
		if (!CPU.on() || !LOCAL || CPU.yielded) return;
		const st = LOCAL.state;
		if (st.phase === 'lobby' || (BT.status && (BT.status.matchWinner === 0 || BT.status.matchWinner === 1))) { CPU.clearSave(); return; }
		const snap = CPU.snapshotNow();
		try { localStorage.setItem(CPU.saveKey(), JSON.stringify(snap)); } catch (e) { console.warn('Claudio save', e); }
		CPU.cloudQueue(snap);
	}, 250);
};
// to the account at most every 4 seconds (and right away when you switch apps or close the tab)
CPU.cloudQueue = snap => {
	if (!CPU.cloudOn()) return;
	CPU.cloudPending = snap; CPU.cloudPendingKind = CPU.kind(); // (it goes to its own kind's copy, even if you leave the match first)
	if (CPU.cloudTimer) return;
	CPU.cloudTimer = setTimeout(CPU.cloudFlush, 4000);
};
CPU.cloudFlush = async () => {
	clearTimeout(CPU.cloudTimer); CPU.cloudTimer = null;
	const snap = CPU.cloudPending, k = CPU.cloudPendingKind || CPU.kind(); CPU.cloudPending = null;
	if (!snap || !CPU.cloudOn() || CPU.yielded) return;
	const ref = CPU.cloudRef(k);
	try {
		// only if no other device has taken the match over since this page claimed it
		await ACCOUNT.db.runTransaction(async tx => {
			const cur = (await tx.get(ref)).data();
			if (cur && cur.session !== CPU.session && cur.at > (CPU.claimedAt || 0)) throw new Error('taken');
			tx.set(ref, { data: JSON.stringify(snap), at: snap.at, device: snap.device, session: snap.session });
		});
		CPU.cs[k].cloud = { ...snap };
		if (CPU.kind() === k) CPU.synced = true; // it's in the account now: if it disappears from there, it was ended elsewhere
	} catch (e) {
		if (String(e && e.message) === 'taken') { if (CPU.kind() === k && CPU.on()) CPU.yieldTo('moved'); }
		else console.warn('Claudio cloud save', e.code || e);
	}
};
if (typeof document !== 'undefined') {
	document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && CPU.cloudPending) CPU.cloudFlush(); });
	addEventListener('pagehide', () => { if (CPU.cloudPending) CPU.cloudFlush(); });
}
// clears this page's match. In the account, only if it's still this page's match (another device may have started a
// new one since); Abandon on the home screen card clears whatever match the card shows (any: true).
CPU.clearSave = (any = false) => {
	clearTimeout(CPU.saveTimer); CPU.saveTimer = null; clearTimeout(CPU.cloudTimer); CPU.cloudTimer = null; CPU.cloudPending = null;
	try { localStorage.removeItem(CPU.saveKey()); } catch {}
	if (CPU.cloudOn() && CPU.cloud !== null) {
		const ref = CPU.cloudRef(), mine = CPU.session;
		CPU.deleting = true;
		ACCOUNT.db.runTransaction(async tx => {
			const cur = (await tx.get(ref)).data();
			if (cur && (any || cur.session === mine)) tx.delete(ref);
		}).catch(e => console.warn('Claudio cloud clear', e.code || e)).finally(() => { CPU.deleting = false; });
		if (any || (CPU.cloud && CPU.cloud.session === mine)) CPU.cloud = null;
	}
	CPU.synced = false;
};
const cpuFresh = s => s && s.state && s.state.phase !== 'lobby' && Date.now() - s.at <= 14 * 86400e3 ? s : null;
// the save to offer: the newest of this browser's and the account's. Signed in, the account decides: a local save
// that was synced but is no longer in the account was finished or abandoned on another device.
CPU.saved = (kind = 'cpu') => {
	let local = null;
	try { local = cpuFresh(JSON.parse(localStorage.getItem(kind === 'tour' ? CPU.TOUR_SAVE : CPU.SAVE) || 'null')); } catch {}
	if (CPU.cloudOn()) {
		const cloud = CPU.cs[kind].cloud;
		if (cloud === undefined) return local && !local.uid ? local : null; // still checking the account
		// this browser's copy is out of date if the account has a newer one, or gone if it reached the account and
		// was later removed from there (finished or abandoned on another device)
		if (local && local.uid && ((cloud && cloud.at > local.at) || (!cloud && local.synced))) local = null;
		const c = cpuFresh(cloud);
		return c && (!local || c.at >= local.at) ? c : local;
	}
	return local;
};
// signed in: look for a match left unfinished on another device, and watch for one being taken over
CPU.cloudStart = async () => {
	if (!CPU.cloudOn() || CPU.cloudStarted) return;
	CPU.cloudStarted = true;
	const read = d => { if (!d) return null; try { return { ...JSON.parse(d.data), device: d.device, session: d.session, at: d.at }; } catch { return null; } };
	CPU.unwatch = {};
	for (const k of ['cpu', 'tour']) {
		const box = CPU.cs[k];
		try { box.cloud = read((await CPU.cloudRef(k).get()).data()); } catch (e) { console.warn('Claudio cloud', e.code || e); box.cloud = null; }
		if (typeof MODE !== 'undefined' && MODE === 'menu') render();
		CPU.unwatch[k] = CPU.cloudRef(k).onSnapshot(snap => {
			const d = snap.data();
			box.cloud = read(d);
			// only a match of this kind still being played here reacts (a finished one, or one still in the lobby, doesn't)
			const playing = CPU.on() && CPU.kind() === k && !CPU.yielded && !CPU.restoring && LOCAL && LOCAL.state.phase !== 'lobby' && !(BT.status && (BT.status.matchWinner === 0 || BT.status.matchWinner === 1));
			if (playing) {
				if (d && d.session !== CPU.session && d.at > (CPU.claimedAt || 0)) CPU.yieldTo('moved');
				else if (!d && !box.deleting && CPU.synced) CPU.yieldTo('ended');
			}
			if (typeof MODE !== 'undefined' && MODE === 'menu') render();
		}, e => console.warn('Claudio cloud watch', e.code || e));
	}
};
// another device took the match over (or ended it): stop here without touching the save
CPU.yieldTo = why => {
	if (CPU.yielded) return;
	CPU.yielded = true;
	clearTimeout(CPU.saveTimer); CPU.saveTimer = null; clearTimeout(CPU.cloudTimer); CPU.cloudTimer = null; CPU.cloudPending = null;
	CPU.stop();
	try { localStorage.removeItem(CPU.saveKey()); } catch {}
	if (typeof TOUR !== 'undefined') TOUR.left();
	if (typeof BT !== 'undefined' && BT.open) closeBattle();
	if (typeof BUILD !== 'undefined' && BUILD) closeBuilder();
	MODE = 'menu'; LOCAL = null; HB = null; BT.status = null; BT.logs = { p1: [], p2: [], spectator: [] }; BT.req = { p1: null, p2: null };
	showMenu();
	const box = document.createElement('div');
	box.className = 'modal';
	box.innerHTML = `<div class="panel modal-card" style="text-align:center"><h2>${why === 'moved' ? 'Continued on another device' : 'Match ended on another device'}</h2>
		<p class="sub">${why === 'moved' ? 'You resumed this match vs Claudio somewhere else, so it stopped here. Resume it from the home screen whenever you want it back on this device.' : 'This match vs Claudio was finished or abandoned on another device.'}</p>
		<button class="primary" id="cpuYieldOk">OK</button></div>`;
	document.body.appendChild(box);
	box.querySelector('#cpuYieldOk').onclick = () => box.remove();
	setTimeout(() => { CPU.yielded = false; }, 0); // (only this match; new ones play normally)
};
// ---------- friends can watch ----------
// While you play him, your page opens a watch-only room, like an online host's: the group's Open rooms show
// "<you> vs Claudio (Normal)" with a Watch button (and no Join). Spectators see everything, step by step: your draft
// screen as you go (look only) and his picks on the board, then the battle from the stands. Never your draft hints.
// Off with "Don't list my rooms" (the same switch as online rooms), and gone when you leave the match.
CPU.room = () => {
	const want = CPU.on() && !CPU.yielded && !CPU.restoring && typeof Peer !== 'undefined' && typeof GROUP !== 'undefined' && GROUP.on() && GROUP.listed();
	if (want && !CPU.net) CPU.openRoom();
	else if (!want && CPU.net) CPU.closeRoom();
	else if (want && NET === CPU.net) GROUP.syncRoom();
};
CPU.openRoom = () => {
	const net = CPU.net = NET = { peer: null, conn: null, code: makeCode(), friend: true, status: '', tries: 0, cpu: true, watchers: new Set() };
	const open = () => {
		if (NET !== net) return;
		const peer = new Peer(PEER_PREFIX + net.code, peerOptions());
		net.peer = peer;
		peer.on('open', () => { if (NET === net) GROUP.syncRoom(true); });
		peer.on('connection', conn => {
			setTimeout(() => { if (!conn.open) try { conn.close(); } catch {} }, 20000); // a spectator that never connects: don't keep it
			conn.on('error', () => { try { conn.close(); } catch {} });
			conn.on('data', msg => {
				if (!msg || typeof msg !== 'object' || NET !== net || !LOCAL) return;
				if (msg.type === 'watch') { net.watchers.add(conn); try { conn.send({ type: 'state', state: { ...LOCAL.view('all'), spectateAll: true } }); } catch {} hbWatchSync(conn); }
				else if (msg.type === 'battle-act' && msg.action === 'sync' && net.watchers.has(conn)) hbWatchSync(conn);
				else if (msg.type === 'hello') { try { conn.send({ type: 'denied', error: 'This is a match against Claudio. You can watch it instead.' }); } catch {} setTimeout(() => conn.close(), 500); }
			});
			conn.on('close', () => net.watchers.delete(conn));
		});
		peer.on('disconnected', () => setTimeout(() => { if (!peer.destroyed && peer.disconnected) try { peer.reconnect(); } catch {} }, 1500)); // (only while the room is still open)
		peer.on('error', err => { if (err.type === 'unavailable-id' && net.tries++ < 5) { peer.destroy(); net.code = makeCode(); setTimeout(open, 300); } });
	};
	open();
};
CPU.net = null;
CPU.closeRoom = () => {
	const net = CPU.net;
	CPU.net = null;
	if (!net) return;
	if (NET === net) NET = { peer: null, conn: null, code: '', friend: false };
	try { for (const c of net.watchers || []) c.close(); } catch {}
	try { if (net.peer) net.peer.destroy(); } catch {}
	if (typeof GROUP !== 'undefined') GROUP.syncRoom();
};
// leaving the match any way at all (menu, another device took over, a new online room): close it
setInterval(() => { if (CPU.net && (!CPU.on() || NET !== CPU.net)) CPU.closeRoom(); }, 3000);

// a line for the home screen: what's waiting
CPU.savedSummary = s => {
	const mode = (DraftEngine.MODES[s.state.settings.mode] || 'Draft').replace(/ Draft$/, '');
	const lvl = s.level[0].toUpperCase() + s.level.slice(1);
	const b = s.battle, started = b && (b.seed || (b.score || [0, 0]).some(Boolean));
	const where = started ? `${(b.score || [0, 0]).join('–')}, game ${b.game || 1}` : s.state.phase === 'done' ? 'team building' : 'draft in progress';
	const ago = m => m < 2 ? 'just now' : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
	const elsewhere = s.deviceId && s.deviceId !== CPU.deviceId && s.device ? ` · last played on ${s.device === 'computer' ? 'a computer' : `a ${s.device}`}, ${ago(Math.round((Date.now() - s.at) / 60000))}` : '';
	return `${mode}, ${lvl} · ${where}${elsewhere}`;
};
CPU.resume = async (kind = 'cpu') => {
	const s = CPU.saved(kind);
	if (!s) return;
	CPU.restoring = true;
	try {
		const { mons, abil, moveData } = await loadData();
		MODE = 'cpu'; testSeat = 0; hbReset();
		CPU.sets = null; clearTimeout(CPU.timer); CPU.timer = null;
		LOCAL = DraftEngine.create(mons, abil, null, moveData);
		LOCAL.restore(s.state);
		if (kind === 'tour') CPU.level = s.level; else CPU.setLevel(s.level); // (a tournament's level isn't your Claudio level)
		const m = s.mind || {};
		CPU.sets = m.sets || null; CPU.picks = m.picks || null; CPU.seen = m.seen || { abilities: {} };
		CPU.gameNotes = m.gameNotes || []; CPU.refusals = m.refusals || 0;
		CPU.notedGame = m.notedGame; CPU.noted = m.noted; CPU.notedLead = m.notedLead;
		CPU.said = new Set(m.said || []); CPU.history = m.history || [];
		CPU.recorded = null;
		CPU.session = Math.random().toString(36).slice(2, 10); CPU.claimedAt = Date.now(); CPU.yielded = false; CPU.synced = false;
		await Promise.all([loadBattleEngine().catch(() => {}), loadBuilderData().catch(() => {}), loadRecommendData().catch(() => {}), loadCalc().catch(() => {})]);
		S = { version: (S ? S.version : 0) + 1, ...LOCAL.view(0) };
		if (s.battle) await hbRestore(s.battle);
		// he has already reacted to everything that happened before the refresh
		CPU.watchAt = BT.logs.p2.length; CPU.logAt = BT.logs.p2.length;
	} finally { CPU.restoring = false; }
	render();
	if (BT.status && BT.status.phase === 'battle') openBattle();
	CPU.save();
	if (CPU.cloudOn()) { CPU.cloudPending = CPU.snapshotNow(); CPU.cloudPendingKind = CPU.kind(); CPU.cloudFlush(); } // claim it now: another device playing it stops
	CPU.tick();
	setTimeout(() => { CPU.lastSay = 0; CPU.say('welcome', {}, true); }, 900);
};
CPU.stop = () => { clearTimeout(CPU.timer); CPU.timer = null; CPU.sets = null; CPU.built = null; const b = document.getElementById('cpuSay'); if (b) b.remove(); };

// called after every change (draft or battle): schedules his next move, if he has one
CPU.tick = () => {
	if (CPU.on()) { try { CPU.watch(); } catch (e) {} CPU.save(); try { CPU.room(); } catch (e) { console.warn('Claudio room', e); } }
	if (!CPU.on() || CPU.timer || CPU.busy) return;
	let wait = CPU.next();
	if (wait === null) return;
	if (CPU.fast) wait = 0; // tests
	CPU.timer = setTimeout(async () => {
		CPU.timer = null;
		if (!CPU.on()) return;
		CPU.busy = true;
		try { await CPU.step(); } catch (e) { console.warn('Claudio', e); }
		finally { CPU.busy = false; }
		CPU.tick();
	}, wait);
};
// how long until his next action (ms), or null if it's not his turn
CPU.next = () => {
	if (!LOCAL) return null;
	const st = LOCAL.state;
	if (st.phase === 'lobby') { CPU.sets = null; CPU.built = null; return null; }
	const me = st.players[CPU.seat];
	if (!me) return null;
	if (st.phase === 'drafting' && me.stage !== 'done') return 500 + cpuRand(700);
	if (me.stage === 'done' && !CPU.sets) return 300;
	if (st.phase !== 'done') return null; // you're still drafting: he waits with his team built
	CPU.noteDraft();
	const bs = BT.status;
	if (!CPU.sets || !bs) return CPU.sets && !HB ? 300 : null;
	if (bs.phase === 'over') CPU.noteGame();
	if (bs.matchWinner === 0 || bs.matchWinner === 1) { CPU.recordMatch(); return null; }
	if (bs.banPending && bs.banPending.by === CPU.seat) return 1200;
	if (bs.phase === 'waiting' && !bs.ready[CPU.seat] && !bs.banPending) return 600;
	if (bs.phase === 'battle') { const r = BT.req.p2; if (r && !r.wait && !BT.chosen.p2) return 700 + cpuRand(600); }
	return null;
};
CPU.step = async () => {
	const st = LOCAL.state, me = st.players[CPU.seat];
	if (st.phase === 'drafting' && me.stage !== 'done') return CPU.draftStep();
	if (me.stage === 'done' && !CPU.sets) return CPU.build();
	const bs = BT.status || (HB ? hbStatus() : null);
	if (!HB) { hbInit(); BT.status = hbStatus(); }
	if (BT.status.banPending && BT.status.banPending.by === CPU.seat) return CPU.ban();
	if (BT.status.phase === 'waiting' && !BT.status.ready[CPU.seat]) return CPU.ready();
	if (BT.status.phase === 'battle') return CPU.choose();
	return bs;
};
CPU.act = (type, data) => { LOCAL.act(type, data, CPU.seat); localRefresh(); };

// ---------- what he remembers about each player (Hard uses it) ----------
// Per opponent name, on this device: the types they tend to draft and the types they tend to lead with.
CPU.memAll = () => { try { return JSON.parse(localStorage.getItem('dr-cpu-mem') || '{}'); } catch { return {}; } };
CPU.mem = () => { const n = (LOCAL && LOCAL.state.players[0] && LOCAL.state.players[0].name || '').toLowerCase(); const all = CPU.memAll(); return all[n] || { drafted: {}, leads: {}, games: 0 }; };
CPU.saveMem = m => { const n = (LOCAL.state.players[0].name || '').toLowerCase(); const all = CPU.memAll(); all[n] = m; try { localStorage.setItem('dr-cpu-mem', JSON.stringify(all)); } catch {} };
CPU.top = (counts, n) => Object.entries(counts || {}).sort((a, b) => b[1] - a[1]).slice(0, n).map(x => x[0]);
CPU.noteDraft = () => {
	const key = 'd:' + LOCAL.state.players[0].team.map(e => e.final && e.final.n).join(',');
	if (CPU.noted === key) return; CPU.noted = key;
	const m = CPU.mem();
	for (const e of LOCAL.state.players[0].team) for (const t of (e.final && e.final.t) || []) m.drafted[t] = (m.drafted[t] || 0) + 1;
	CPU.saveMem(m);
};
CPU.noteLead = () => {
	const key = `l:${BT.status && BT.status.matchId}:${BT.status && BT.status.game}`;
	if (CPU.notedLead === key) return;
	const line = BT.logs.p2.find(l => /^\|switch\|p1a?: /.test(l));
	if (!line) return;
	CPU.notedLead = key;
	const sp = line.split('|')[3].split(',')[0], m = CPU.mem();
	for (const t of CPU.typesOf(sp)) m.leads[t] = (m.leads[t] || 0) + 1;
	m.games = (m.games || 0) + 1;
	CPU.saveMem(m);
};
CPU.typesOf = name => { const D = cpuDex(), sp = D && D.species.get(name); return sp && sp.types ? sp.types : ((DATA && DATA.mons.find(x => x.n === name)) || {}).t || []; };

// ---------- judging Pokémon and abilities ----------
const CPU_TYPES = ['Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison', 'Ground', 'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy'];
CPU.eff = (atk, defTypes) => effOf(atk, defTypes);
CPU.full = m => (DATA && (DATA.mons.find(x => x.s === m.s) || DATA.allMons.find(x => x.s === m.s))) || m;
CPU.abRating = name => {
	const D = cpuDex();
	const r = D ? D.abilities.get(name).rating : null;
	return typeof r === 'number' ? r : 2; // Showdown's ratings: -1 (bad) to 5 (game-changing)
};
// a Pokémon on its own: stats, how good its typing is defensively, a bit for speed and a strong attacking stat
CPU.monValue = (m, opts = {}) => {
	const st = (opts.st || m.st || CPU.full(m).st || [50, 50, 50, 50, 50, 50]).slice();
	if (opts.eviolite) { st[2] *= 1.5; st[4] *= 1.5; }
	const bst = st.reduce((a, b) => a + b, 0);
	let v = bst + 0.5 * Math.max(st[1], st[3]) + 0.25 * st[5] + 0.15 * (st[0] + (st[2] + st[4]) / 2);
	const t = opts.types || m.t || [];
	for (const a of CPU_TYPES) { const e = CPU.eff(a, t); v += e === 0 ? 14 : e < 1 ? 7 * Math.log2(1 / e) : -9 * Math.log2(e); }
	if (opts.eviolite) v -= 25; // uses up the item slot
	return v;
};
// how well an ability suits this Pokémon (and, on Hard, the team)
CPU.abFit = (abName, mon, team = []) => {
	let s = CPU.abRating(abName) * 22;
	const st = mon.st || CPU.full(mon).st || [];
	const phys = st[1] >= st[3];
	if (['Huge Power', 'Pure Power', 'Gorilla Tactics', 'Tough Claws', 'Guts', 'Sheer Force', 'Strong Jaw', 'Iron Fist', 'Sharpness', 'Moxie'].includes(abName) && !phys) s -= 50;
	if (CPU.lv() >= 2) {
		const W = typeof WEATHER_AB !== 'undefined' ? WEATHER_AB : {}, U = typeof WEATHER_USERS !== 'undefined' ? WEATHER_USERS : {};
		const weathers = team.map(e => e.ability && W[e.ability.n]).filter(Boolean);
		for (const w of Object.keys(U)) {
			if (U[w].includes(abName) && weathers.includes(w)) s += 45; // a user for the team's weather
			if (W[abName] === w && team.some(e => e.ability && U[w].includes(e.ability.n))) s += 45; // a setter for its users
		}
		if (W[abName] === 'rain' && team.filter(e => (e.final || e.mon || {}).t && (e.final || e.mon).t.includes('Water')).length >= 2) s += 25;
		if (W[abName] === 'sun' && team.filter(e => (e.final || e.mon || {}).t && (e.final || e.mon).t.some(x => x === 'Fire' || x === 'Grass')).length >= 2) s += 25;
	}
	return s;
};
// the team's weak spots: a new Pokémon that shares them is worth less, one that covers them is worth more
CPU.teamFit = (m, team, oppTypes = []) => {
	if (CPU.lv() < 1) return 0;
	const types = m.t || CPU.full(m).t || [];
	let s = 0;
	for (const a of CPU_TYPES) {
		const weak = team.filter(e => CPU.eff(a, (e.final || e.mon).t) > 1).length;
		const e = CPU.eff(a, types);
		if (e > 1 && weak >= 2) s -= 18 * (weak - 1);
		if (e < 1 && weak >= 2) s += 10;
	}
	const stabs = new Set(team.flatMap(e => (e.final || e.mon).t));
	for (const t of types) if (!stabs.has(t)) s += 8;
	if (CPU.lv() >= 2) {
		for (const o of oppTypes) { // Hard: Pokémon that hit what you've shown him
			if (types.some(t => CPU.eff(t, o) > 1)) s += 10;
			if (CPU.eff(o[0], types) < 1) s += 6;
		}
		for (const t of CPU.top(CPU.mem().drafted, 3)) { // ...and what you usually draft
			if (types.some(x => CPU.eff(x, [t]) > 1)) s += 5;
			if (CPU.eff(t, types) < 1) s += 4;
		}
	}
	return s;
};
CPU.oppTypes = () => {
	const opp = LOCAL.view(CPU.seat).players[1 - CPU.seat];
	return ((opp && opp.team) || []).map(e => e.final && e.final.t).filter(Boolean);
};
// pick the best by score; Easy adds a lot of noise, Normal a little
CPU.best = (items, score) => {
	const noise = [60, 30, 3, 3][CPU.lv()];
	let best = null, bs = -Infinity;
	items.forEach((x, i) => { const s = score(x, i) + Math.random() * noise; if (s > bs) { bs = s; best = i; } });
	return best;
};

// ---------- records and match logs ----------
// players/{uid}.cpu = { easy: { w, l }, normal: { w, l }, hard: { w, l } }   matches won/lost against Claudio
// cpulogs/{id}: a short summary of each match (his team and picks, what happened), for the admin to read so
// Claudio can be improved. Your own team shows only as species and abilities, no builds.
CPU.recordMatch = () => {
	const st = BT.status;
	if (!st || !(st.matchWinner === 0 || st.matchWinner === 1)) return;
	const key = `${st.matchId}`;
	if (CPU.recorded === key) return;
	CPU.recorded = key;
	const won = st.matchWinner === 0; // you won
	CPU.clearSave();
	if (typeof TOUR !== 'undefined' && TOUR.cur) return; // a tournament bot, not Claudio: his records stay his
	setTimeout(() => CPU.say(won ? 'loseMatch' : 'winMatch', {}, true), 4500);
	if (typeof GROUP === 'undefined' || !GROUP.on()) return;
	const uid = ACCOUNT.profile.uid, look = GROUP.lookOf(uid);
	const cpu = JSON.parse(JSON.stringify(look.cpu || {}));
	const r = cpu[CPU.level] = cpu[CPU.level] || { w: 0, l: 0 };
	if (won) r.w++; else r.l++;
	GROUP.saveLook({ cpu, ...(typeof BADGES !== 'undefined' ? { cpuS: BADGES.cpuSeason(look, won) } : {}) }).catch(e => console.warn('cpu record', e.code || e));
	const brief = seat => LOCAL.state.players[seat].team.map(e => ({ n: e.final.n, a: e.ability && e.ability.n }));
	const log = {
		uid, name: ACCOUNT.profile.name, at: Date.now(), level: CPU.level, mode: LOCAL.state.settings.mode, format: LOCAL.state.settings.format || 'singles',
		score: st.score.slice(), winner: won ? 'player' : 'claudio',
		claudio: brief(1).map((x, i) => ({ ...x, m: ((CPU.sets || [])[i] || {}).moves || [], i: ((CPU.sets || [])[i] || {}).item || '' })),
		player: brief(0), games: CPU.gameNotes || [], refused: CPU.refusals || 0,
	};
	ACCOUNT.db.collection('cpulogs').add(JSON.parse(JSON.stringify(log))).catch(e => console.warn('cpu log', e.code || e));
	CPU.gameNotes = []; CPU.refusals = 0;
};
// one line per game: who led, who knocked out whom, how many turns
CPU.noteGame = () => {
	const st = BT.status;
	const key = `${st.matchId}:${st.game}`;
	if (CPU.notedGame === key) return;
	CPU.notedGame = key;
	const lines = BT.logs.p2, kos = [];
	let lastP1 = null, lastP2 = null, turns = 0;
	for (const l of lines) {
		const a = l.split('|');
		if (a[1] === 'turn') turns = Number(a[2]);
		if (['switch', 'drag'].includes(a[1])) { if (a[2].startsWith('p1')) lastP1 = a[3].split(',')[0]; else lastP2 = a[3].split(',')[0]; }
		if (a[1] === 'faint') kos.push(a[2].startsWith('p1') ? `${lastP2} KO'd ${lastP1}` : `${lastP1} KO'd ${lastP2}`);
	}
	CPU.gameNotes = CPU.gameNotes || [];
	CPU.gameNotes.push({ game: st.game, turns, winner: st.winner === CPU.name ? 'claudio' : 'player', kos: kos.slice(0, 12) });
};

// ---------- the draft ----------
CPU.draftStep = () => {
	const v = LOCAL.view(CPU.seat), me = v.players[CPU.seat], mode = v.settings.mode;
	const team = me.team.filter(e => e.final || e.mon);
	switch (me.stage) {
		case 'roll':
			if (mode === 'generations' && (me.gen === null || me.gen === undefined)) return CPU.act('spin', {});
			return CPU.act('roll', {});
		case 'spin': return CPU.act('spin', {});
		case 'pickMon': {
			const opp = CPU.oppTypes();
			const i = CPU.best(me.options, m => {
				let s = CPU.monValue(m) + CPU.teamFit(m, team, opp);
				// a Pokémon that can evolve counts as its best later stage (he'll pick that next)
				const full = CPU.full(m);
				const later = (full.e || []).filter(x => mode !== 'generations' || ((CPU.full(x).g || full.g) === full.g));
				if (later.length) s = Math.max(s, ...later.map(x => CPU.monValue(x) + CPU.teamFit(x, team, opp)));
				if (mode === 'innate') { const abs = full.a || []; if (abs.length) s += Math.max(...abs.map(a => CPU.abRating(a))) * 18; }
				if (me.options.length && m.shiny && CPU.lv() >= 1 && mode !== 'innate' && mode !== 'fusion') s += 30; // a shiny takes any ability
				return s;
			});
			const picked = me.options[i];
			if (CPU.monValue(picked) > 650 || picked.shiny) CPU.say(v.settings.showPicks ? 'pickStrong' : 'pickHidden', { mon: picked.n });
			else if (me.round === 1) CPU.say('draftStart', {}, true);
			return CPU.act('pickMon', { index: i });
		}
		case 'chooseEvo': {
			const i = CPU.best(me.options, m => {
				const full = CPU.full(m), nfe = (full.e || []).length > 0;
				const plain = CPU.monValue(m);
				return CPU.lv() >= 1 && nfe ? Math.max(plain - 40, CPU.monValue(m, { eviolite: true })) : plain;
			});
			return CPU.act('chooseEvo', { index: i });
		}
		case 'pickInnate': {
			const picks = me.innatePicks || [];
			const k = picks.findIndex(x => x === null || x === undefined);
			if (k < 0) { CPU.say('locked', {}, true); return CPU.act('lockAbilities', {}); }
			const mon = me.team[k].final;
			const others = me.team.map((e, j) => j === k ? null : { final: e.final, ability: picks[j] !== null && picks[j] !== undefined ? me.options[j][picks[j]] : null }).filter(Boolean);
			const i = CPU.best(me.options[k], a => (a.dead ? -300 : 0) + CPU.abFit(a.n, mon, others));
			if (CPU.abFit(me.options[k][i].n, mon, others) - CPU.abRating(me.options[k][i].n) * 22 >= 40) CPU.say('combo');
			return CPU.act('pickInnate', { slot: k, index: i });
		}
		case 'pickAbility': return CPU.pickAbility(v, me);
		case 'fuse': return CPU.fuse(me, team);
		// Mega Stone Draft
		case 'assign': return CPU.megaAssign(me, team);
		case 'ban': return CPU.megaBan(v);
		case 'megaPick': return CPU.megaPick(me, team);
		default: return null;
	}
};
// Mega Stone Draft: how good a Pokémon is with a stone (its best pair of types), and with which types
CPU.megaBest = (mon, stoneName, team = []) => {
	const s = (DATA.moveData.stones || []).find(x => x.n === stoneName);
	if (!s) return { v: CPU.monValue(mon), t1: mon.t[0], t2: mon.t[0] };
	const st = mon.st.map((x, i) => Math.max(1, Math.min(255, x + s.d[i]))), opp = CPU.oppTypes();
	let best = null;
	for (const t1 of mon.t) for (const t2 of s.t) {
		const t = t1 === t2 ? [t1] : [t1, t2];
		const v = CPU.monValue(mon, { st, types: t }) + CPU.teamFit({ ...mon, t, st }, team, opp);
		if (!best || v > best.v) best = { v, t1, t2, st, t };
	}
	return best;
};
CPU.megaAssign = (me, team) => {
	const { mons, stones } = me.ms, perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
	// the best spread: what's left after they ban the best pair still has to be good (Easy: just the total)
	const score = p => { const vs = mons.map((m, k) => CPU.megaBest(m, stones[p[k]], team).v).sort((a, b) => b - a); return CPU.lv() >= 1 ? vs[1] * 2 + vs[2] : vs[0] + vs[1] + vs[2]; };
	const i = CPU.best(perms, score);
	return CPU.act('assignStones', { stones: perms[i] });
};
CPU.megaBan = v => {
	const theirs = v.players[1 - CPU.seat].ms, slots = (theirs && theirs.slots) || [];
	if (!slots.length) return null;
	// the stone that gives the most (Easy sometimes bans at random)
	const gain = n => { const s = (DATA.moveData.stones || []).find(x => x.n === n); return s ? s.d.reduce((a, b) => a + Math.max(0, b), 0) + (/Primal|Rayquaza/.test(s.mega) ? 60 : 0) : 0; };
	const k = CPU.lv() === 0 && Math.random() < 0.4 ? Math.floor(Math.random() * slots.length) : CPU.best(slots, x => gain(x.stone));
	return CPU.act('banStone', { slot: k });
};
CPU.megaPick = (me, team) => {
	const slots = me.ms.slots, abs = me.ms.abilities;
	const k = CPU.best(slots, (x, j) => CPU.megaBest(x.mon, x.stone, team).v + Math.max(...abs[j].map(a => CPU.abRating(a))) * 18);
	const x = slots[k], b = CPU.megaBest(x.mon, x.stone, team);
	const mon = { ...x.mon, t: b.t, st: b.st };
	const ai = CPU.best(abs[k], a => CPU.abFit(a, mon, team));
	if (CPU.monValue(mon) > 680) CPU.say(LOCAL.state.settings.showPicks ? 'pickStrong' : 'pickHidden', { mon: x.mon.n });
	return CPU.act('megaPick', { slot: k, types: [b.t1, b.t2], ability: abs[k][ai] });
};
CPU.pickAbility = (v, me) => {
	const free = v.settings.freeAbilities;
	const open = me.team.map((e, k) => ({ e, k })).filter(x => !x.e.ability);
	const targets = free ? open : open.slice(0, 1);
	// a shiny waiting: any ability he likes (he always takes it)
	const shiny = targets.find(x => x.e.final.shiny);
	if (shiny) {
		const taken = new Set(me.team.filter(e => e.ability).map(e => e.ability.n));
		const dead = new Set((me.anyDead || {})[shiny.k] || []);
		const pool = (DATA.abil || []).filter(a => !taken.has(a.n) && !dead.has(a.n));
		const i = CPU.best(pool, a => CPU.abFit(a.n, shiny.e.final, me.team));
		if (i !== null) return CPU.act('pickAbility', { any: pool[i].n, slot: shiny.k });
	}
	if (!me.options.length) return null;
	// a dead card: Normal and Hard reroll it (Easy sometimes)
	const deadIdx = me.options.findIndex(a => a.dead);
	if (deadIdx >= 0 && (CPU.lv() >= 1 || Math.random() < 0.5)) {
		const live = me.options.filter(a => !a.dead);
		const bestLive = live.length ? Math.max(...live.map(a => CPU.abRating(a.n))) : -1;
		if (!live.length || bestLive < 3 || CPU.lv() >= 2) {
			try { LOCAL.act('rerollAbility', { index: deadIdx }, CPU.seat); localRefresh(); return; } catch (e) { /* no rerolls left */ }
		}
	}
	if (!free) {
		const mon = targets[0].e.final;
		const i = CPU.best(me.options, a => (a.dead ? -300 : 0) + (a.sig ? 60 : 0) + CPU.abFit(a.n, mon, me.team));
		return CPU.act('pickAbility', { index: i, slot: targets[0].k });
	}
	// free: the best ability on the Pokémon it suits best
	let best = null;
	me.options.forEach((a, i) => targets.forEach(({ e, k }) => {
		const live = (a.liveFor || []).includes(e.final.n);
		const s = (live ? 0 : -300) + CPU.abFit(a.n, e.final, me.team) + (a.sig && live ? 60 : 0) + Math.random() * [60, 30, 3, 3][CPU.lv()];
		if (!best || s > best.s) best = { s, i, k };
	}));
	return CPU.act('pickAbility', { index: best.i, slot: best.k });
};
CPU.fuse = (me, team) => {
	const o = me.options, perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
	let best = null;
	const opp = CPU.oppTypes();
	for (const [b, t, a] of perms) {
		const B = o[b], T = o[t], A = o[a];
		for (const ab of A.ab || []) {
			const dead = (ab.deadOn || []).includes(B.n);
			const body = { ...B, t: T.t };
			// STAB that matches the body's better attacking stat is worth a bit more
			const s = (dead ? -300 : 0) + CPU.monValue(B, { types: T.t }) + CPU.abFit(ab.n, body, team) + CPU.teamFit(body, team, opp) + Math.random() * [80, 35, 3, 3][CPU.lv()];
			if (!best || s > best.s) best = { s, body: b, type: t, ability: a, abilityName: ab.n };
		}
	}
	return CPU.act('fuse', best);
};

// ---------- building his team ----------
// The builder's ✨ Recommend works on BUILD and S: he borrows them for a moment, with his own view of the draft.
CPU.withHisView = fn => {
	const saveB = BUILD, saveS = S;
	const v = LOCAL.view(CPU.seat);
	S = { ...S, ...v };
	BUILD = { seat: CPU.seat, team: v.players[CPU.seat].team, sets: CPU.sets || v.players[CPU.seat].team.map(e => ({
		item: '', moves: ['', '', '', ''], nature: 'Serious', level: 50, tera: e.final.t[0],
		evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }, ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
	})) };
	try { return fn(); } finally { BUILD = saveB; S = saveS; }
};
CPU.build = async () => {
	await Promise.all([loadBuilderData(), loadRecommendData(), loadBattleEngine().catch(() => {})]);
	if (!CPU.on()) return;
	CPU.withHisView(() => {
		const r = CPU.lv() >= 3 ? recommendTeam() : recommendClassic(); // Expert: the full search (team builder included); the others: the rules
		CPU.sets = BUILD.team.map((e, i) => r.sets[i] || BUILD.sets[i]);
	});
	CPU.sets = CPU.plainer(CPU.sets, LOCAL.state.players[CPU.seat].team);
	CPU.built = LOCAL.state.players[CPU.seat].team.map(e => e.final && e.final.n).join(',');
	if (LOCAL.state.settings.mode !== 'innate') CPU.say('built');
};
// Hard and Expert keep their full ✨ Recommend builds (EVs tuned to your team, a team Tera plan). Normal builds the simple way:
// max attack and Speed, Tera in its own type. Easy does that too and also leaves some items off.
CPU.plainer = (sets, team) => {
	const lv = CPU.lv();
	if (lv >= 2) return sets;
	return sets.map((set, i) => {
		const e = team[i];
		if (!set || !e || !e.final) return set;
		const st = e.final.st || [50, 50, 50, 50, 50, 50];
		const phys = (set.moves || []).filter(Boolean).length && typeof BD !== 'undefined' && BD && BD.moveByName
			? set.moves.filter(Boolean).reduce((n, m) => { const mv = BD.moveByName.get(m.toLowerCase()); return n + (mv ? (mv.c === 'Physical' ? 1 : mv.c === 'Special' ? -1 : 0) : 0); }, 0) >= 0 && st[1] >= st[3] * 0.8
			: st[1] >= st[3];
		const out = { ...set,
			evs: { hp: 4, atk: phys ? 252 : 0, def: 0, spa: phys ? 0 : 252, spd: 0, spe: 252 },
			ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
			nature: phys ? 'Jolly' : 'Timid', tera: e.final.t[0] };
		if (lv === 0 && i % 2 === 1) out.item = '';
		return out;
	});
};
CPU.teamFor = picks => {
	const team = LOCAL.view(CPU.seat).players[CPU.seat].team;
	return picks.map(i => {
		const e = team[i], set = CPU.sets[i];
		return {
			name: e.mega ? e.mega.stone : '', species: e.final.n, item: set.item || '', ability: e.ability.n, // Mega Stone Draft: nicknamed after its stone
			moves: set.moves.map(m => m.trim()).filter(Boolean), nature: set.nature || 'Serious',
			evs: { ...set.evs }, ivs: { ...set.ivs }, level: set.level || 50, gender: '',
			shiny: !!e.final.shiny, teraType: set.tera || e.final.t[0],
			...(e.fusion || e.mega ? { fusionTypes: e.final.t.slice() } : {}),
			...(e.mega ? { megaStats: e.final.st.slice(), megaStone: e.mega.stone } : {}),
		};
	});
};
CPU.ready = async () => {
	const team = LOCAL.state.players[CPU.seat].team;
	const banned = ((BT.status && BT.status.bans && BT.status.bans[CPU.seat]) || []).map(b => b.i);
	const avail = team.map((e, i) => i).filter(i => !banned.includes(i));
	const n = Math.min(6, avail.length);
	let picks = avail;
	if (avail.length > n) {
		if (CPU.lv() >= 1) picks = CPU.withHisView(() => { const r = recommendParty(avail, n); return r ? r.picks : null; }) || avail.slice(0, n);
		else picks = avail.slice().sort((a, b) => CPU.monValue(team[b].final) - CPU.monValue(team[a].final)).slice(0, n);
	}
	picks = picks.slice().sort((a, b) => a - b);
	CPU.picks = picks;
	CPU.seen = { abilities: {} }; CPU.guess = null;
	const err = await hbAction(CPU.seat, 'ready', { team: CPU.teamFor(picks), picks, avatar: (typeof TOUR !== 'undefined' && TOUR.botAvatar()) || 'claudio' });
	if (err) console.warn('Claudio ready:', err);
};
CPU.ban = async () => {
	const b = BT.status.banPending;
	const opts = b.options || [];
	if (!opts.length) return;
	// who hurt him most last game: the foe Pokémon that knocked out the most of his (Hard), else the strongest
	const kos = {};
	if (CPU.lv() >= 2) {
		let lastFoe = null;
		for (const line of BT.logs.p2) {
			const a = line.split('|');
			if (['switch', 'drag'].includes(a[1]) && a[2].startsWith('p1')) lastFoe = a[3].split(',')[0];
			if (a[1] === 'faint' && a[2].startsWith('p2') && lastFoe) kos[lastFoe] = (kos[lastFoe] || 0) + 1;
		}
	}
	const team = LOCAL.state.players[b.target].team;
	const i = CPU.best(opts, o => (kos[o.n] || 0) * 200 + CPU.monValue(team[o.i].final));
	const err = await hbAction(CPU.seat, 'ban', { index: opts[i].i });
	if (err) console.warn('Claudio ban:', err);
	CPU.say('ban', { mon: opts[i].n }, true);
};

// ---------- battle ----------
// what he can see of the battle: public info only
CPU.board = () => {
	const B = HB && HB.battle && HB.battle.battle;
	if (!B) return null;
	const foe = B.p1, mine = B.p2;
	const pub = p => p && {
		species: p.species.name, types: p.getTypes(), hp: p.hp / p.maxhp, fainted: p.fainted || p.hp <= 0, level: p.level,
		boosts: { ...p.boosts }, status: p.status, tera: p.terastallized || null,
		ability: CPU.seen.abilities[p.species.name] || null, st: CPU.baseStats(p.species.name),
		item: p.item || '', // an item it has shown and still holds ('' once used up, like a popped Air Balloon)
		abOff: !!(p.volatiles && (p.volatiles.gastroacid || p.volatiles.neutralizinggas)), grounded: !!(p.volatiles && (p.volatiles.smackdown || p.volatiles.ingrain)),
	};
	return {
		foe: foe.active.map(pub), foeTeam: foe.pokemon.map(pub),
		mine: mine.active, myTeam: mine.pokemon,
		weather: B.field.weather, terrain: B.field.terrain, trickRoom: !!B.field.pseudoWeather.trickroom,
		foeSide: Object.keys(foe.sideConditions), mySide: Object.keys(mine.sideConditions),
		doubles: B.gameType === 'doubles', turn: B.turn, gravity: !!B.field.pseudoWeather.gravity,
		// Neutralizing Gas on the field turns every other ability off (his own Pokémon's he knows; yours once shown)
		nGas: [...foe.active.map(p => p && !p.fainted && CPU.seen.abilities[p.species.name]), ...mine.active.map(p => p && !p.fainted && p.ability && cpuDex().abilities.get(p.ability).name)].includes('Neutralizing Gas'),
	};
};
CPU.baseStats = name => {
	const D = cpuDex(), sp = D && D.species.get(name);
	if (sp && sp.baseStats) { const b = sp.baseStats; return [b.hp, b.atk, b.def, b.spa, b.spd, b.spe]; }
	const m = DATA && DATA.mons.find(x => x.n === name);
	return m ? m.st : [80, 80, 80, 80, 80, 80];
};
// level 50, 31 IVs; ev/nature for a guess at an unknown foe
CPU.stat = (base, k, ev = 0, nat = 1) => Math.floor((Math.floor((2 * base + 31 + Math.floor(ev / 4)) * 50 / 100) + 5) * nat);
CPU.hpOf = base => Math.floor((2 * base + 31) * 50 / 100) + 60;
CPU.boost = b => b >= 0 ? (2 + b) / 2 : 2 / (2 - b);
// remember abilities as the battle reveals them
CPU.readLog = () => {
	for (const line of BT.logs.p2.slice(CPU.logAt || 0)) {
		const a = line.split('|');
		if (a[1] === '-ability' && a[2] && a[2].startsWith('p1')) { const sp = CPU.speciesOf(a[2]); if (sp) CPU.seen.abilities[sp] = a[3]; }
		const from = line.match(/\[from\] ability: ([^|]+)\|\[of\] (p1[ab]?: [^|]+)/);
		if (from) { const sp = CPU.speciesOf(from[2]); if (sp) CPU.seen.abilities[sp] = from[1]; }
		// …and on the Pokémon's own line, with no "of": "-immune|p1a: Heatran|[from] ability: Water Absorb"
		const own = !from && a[2] && a[2].startsWith('p1') && line.match(/\[from\] ability: ([^|]+)/);
		if (own) { const sp = CPU.speciesOf(a[2]); if (sp) CPU.seen.abilities[sp] = own[1].trim(); }
		// items your Pokémon have shown (Expert's look-ahead guesses the rest)
		if (['-item', '-enditem'].includes(a[1]) && a[2] && a[2].startsWith('p1')) { const sp = CPU.speciesOf(a[2]); if (sp) (CPU.seen.items = CPU.seen.items || {})[sp] = true; }
		const it = line.match(/\[from\] item: [^|]+(?:\|\[of\] (p[12][ab]?: [^|]+))?/);
		if (it) { const who = it[1] || a[2]; if (who && who.startsWith('p1')) { const sp = CPU.speciesOf(who); if (sp) (CPU.seen.items = CPU.seen.items || {})[sp] = true; } }
		// the moves your Pokémon have used (Hard plans around them)
		if (a[1] === 'move' && a[2] && a[2].startsWith('p1') && a[3]) {
			const sp = CPU.speciesOf(a[2]);
			if (sp) { const ms = (CPU.seen.moves = CPU.seen.moves || {})[sp] = CPU.seen.moves[sp] || []; if (!ms.includes(a[3])) ms.push(a[3]); }
		}
	}
	CPU.logAt = BT.logs.p2.length;
};
CPU.speciesOf = ident => {
	const B = HB && HB.battle && HB.battle.battle;
	const nm = ident.split(': ')[1];
	const p = B && B.p1.pokemon.find(x => x.name === nm);
	return p ? p.species.name : null;
};

// expected damage as a share of the target's max HP, plus the chance part
// an immunity he has SEEN and that still holds right now: an Air Balloon not yet popped, an ability not turned off
// (Neutralizing Gas, Gastro Acid) or broken through (his Mold Breaker, Teravolt, Turboblaze). Normal and up.
CPU.ABSORB = { Levitate: ['Ground'], Eelevate: ['Ground'], 'Earth Eater': ['Ground'], 'Flash Fire': ['Fire'], 'Well-Baked Body': ['Fire'], 'Water Absorb': ['Water'], 'Storm Drain': ['Water'], 'Dry Skin': ['Water'],
	'Volt Absorb': ['Electric'], 'Lightning Rod': ['Electric'], 'Motor Drive': ['Electric'], 'Sap Sipper': ['Grass'] };
CPU.immune = (att, mv, def, board) => {
	if (!def || !mv || mv.category === 'Status') return false;
	const groundOk = board && board.gravity || def.grounded || mv.id === 'thousandarrows';
	if (mv.type === 'Ground' && def.item === 'Air Balloon' && !groundOk) return 'Air Balloon';
	const ab = def.ability, D = cpuDex();
	const mine = att && att.ability ? D.abilities.get(att.ability).name : '';
	if (!ab || def.abOff || (board && board.nGas) || ['Mold Breaker', 'Teravolt', 'Turboblaze'].includes(mine)) return false;
	if ((CPU.ABSORB[ab] || []).includes(mv.type) && !((ab === 'Levitate' || ab === 'Eelevate') && groundOk)) return ab;
	if (ab === 'Wonder Guard' && CPU.eff(mv.type, def.types) <= 1) return ab;
	return false;
};
CPU.damage = (att, attSet, move, def, board) => {
	const D = cpuDex(), mv = D.moves.get(move);
	if (!mv || mv.category === 'Status' || !mv.basePower && !['seismictoss', 'nightshade', 'superfang', 'finalgambit'].includes(mv.id)) return 0;
	if (CPU.lv() >= 1 && CPU.immune(att, mv, def, board)) return 0;
	if (['seismictoss', 'nightshade'].includes(mv.id)) return CPU.eff(mv.type, def.types) === 0 ? 0 : 50 / CPU.hpOf(def.st[0]);
	// the real damage calc when it's loaded (it knows items, abilities, weather...), else the formula
	if (window.DraftCalc && CPU.lv() >= 2) { // Hard: the real damage calc; Normal estimates with the basic formula
		const r = DraftCalc.damage(
			{ species: att.species.name, opts: { level: att.level, ability: att.ability ? D.abilities.get(att.ability).name : undefined, item: att.item ? D.items.get(att.item).name : undefined,
				nature: attSet.nature, evs: attSet.evs, ivs: attSet.ivs, boosts: { ...att.boosts }, status: att.status || undefined, teraType: att.terastallized || undefined,
				overrides: { types: att.getTypes(true, true) } } }, // its real types before Tera (a fusion's come from its type donor)
			{ species: def.species, opts: { level: def.level, ability: def.abOff || (board && board.nGas) || ((def.ability === 'Levitate' || def.ability === 'Eelevate') && (board && board.gravity || def.grounded)) ? undefined : def.ability || undefined,
				item: def.item === 'Air Balloon' && (board && board.gravity || def.grounded) ? undefined : def.item || undefined, boosts: { ...def.boosts }, status: def.status || undefined, teraType: def.tera || undefined,
				overrides: def.tera || !def.types ? undefined : { types: def.types } } },
			mv.name, { gameType: board.doubles ? 'Doubles' : 'Singles', weather: CALC_WEATHER[board.weather] || undefined,
				terrain: { electricterrain: 'Electric', grassyterrain: 'Grassy', psychicterrain: 'Psychic', mistyterrain: 'Misty' }[board.terrain] || undefined },
			att.terastallized === 'Stellar' ? { isStellarFirstUse: !(att.stellarBoostedTypes || []).includes(mv.type) } : undefined);
		if (r && r.hp) return ((r.min + r.max) / 2) / r.hp * ((mv.accuracy === true ? 100 : mv.accuracy) / 100);
	}
	const myTypes = att.getTypes();
	const phys = mv.category === 'Physical';
	const A = (phys ? att.storedStats.atk : att.storedStats.spa) * CPU.boost(att.boosts[phys ? 'atk' : 'spa']);
	const Dd = CPU.stat(def.st[phys ? 2 : 4], 0) * CPU.boost(def.boosts[phys ? 'def' : 'spd']);
	const hp = CPU.hpOf(def.st[0]);
	const eff = CPU.eff(mv.type, def.types), stab = myTypes.includes(mv.type) ? 1.5 : 1;
	const dmg = (Math.floor(Math.floor(22 * mv.basePower * A / Dd) / 50) + 2) * stab * eff * 0.925;
	return dmg / hp * ((mv.accuracy === true ? 100 : mv.accuracy) / 100) * (mv.multihit ? (Array.isArray(mv.multihit) ? 3 : mv.multihit) : 1);
};
// how hard a foe can probably hit one of his Pokémon: a strong STAB move of each of its types (he can't see its moves)
CPU.threat = (foe, mon, board) => {
	if (!foe || foe.fainted) return 0;
	const myTypes = mon.getTypes ? mon.getTypes() : mon.types;
	// Hard: the moves it has already shown, through the real damage calc (assuming full investment); its
	// abilities' immunities (Levitate, Flash Fire…) count too
	let seenBest = 0;
	const shown = CPU.lv() >= 2 && CPU.seen.moves && CPU.seen.moves[foe.species] || [];
	// moves it has shown, plus (until it has shown four) the ones it most likely has: its strongest same-type attacks and coverage
	const seen = CPU.lv() >= 2 ? shown : null;
	if (seen && seen.length && window.DraftCalc && mon.set && mon.species && typeof mon.getAbility === 'function') {
		const D = cpuDex(), set = CPU.setFor(mon);
		for (const name of seen) {
			const mv = D.moves.get(name);
			if (!mv || mv.category === 'Status') continue;
			const phys = mv.category === 'Physical';
			const r = DraftCalc.damage({ species: foe.species, opts: { level: foe.level, ability: foe.ability || undefined, evs: { [phys ? 'atk' : 'spa']: 252 }, nature: phys ? 'Adamant' : 'Modest',
				boosts: { ...foe.boosts }, status: foe.status || undefined, teraType: foe.tera || undefined, overrides: foe.tera ? undefined : { types: foe.types } } },
				{ species: mon.species.name, opts: { level: mon.level, ability: mon.getAbility().name, item: mon.getItem().name || undefined, nature: set.nature, evs: set.evs, ivs: set.ivs,
					boosts: { ...mon.boosts }, teraType: mon.terastallized || undefined, overrides: { types: mon.getTypes(true, true) } } },
				mv.name, board ? { weather: CALC_WEATHER[board.weather] || undefined } : {});
			if (r && r.hp) seenBest = Math.max(seenBest, (r.min + r.max) / 2 / r.hp);
		}
		if (shown.length >= 4) return seenBest; // it has shown all its moves
	}
	const ab = CPU.lv() >= 2 && mon.getAbility ? mon.getAbility().name : null;
	const phys = foe.st[1] >= foe.st[3];
	const A = CPU.stat(foe.st[phys ? 1 : 3], 0, 252, 1.1) * CPU.boost(foe.boosts[phys ? 'atk' : 'spa']);
	const Dd = (mon.storedStats ? mon.storedStats[phys ? 'def' : 'spd'] : 100) * CPU.boost((mon.boosts || {})[phys ? 'def' : 'spd'] || 0);
	const hp = mon.maxhp || 150;
	let best = 0;
	for (const t of foe.types) {
		const eff = ab && typeof takes === 'function' ? takes(t, myTypes, ab) : CPU.eff(t, myTypes);
		const dmg = (Math.floor(Math.floor(22 * 85 * A / Dd) / 50) + 2) * 1.5 * eff * 0.925;
		best = Math.max(best, dmg / hp);
	}
	return Math.max(best, seenBest);
};
CPU.speedOf = (mon, board) => {
	const s = (mon.storedStats ? mon.storedStats.spe : 100) * CPU.boost((mon.boosts || {}).spe || 0) * (mon.status === 'par' ? 0.5 : 1);
	return s;
};
CPU.foeSpeed = (foe, max) => CPU.stat(foe.st[5], 0, max ? 252 : 0, max ? 1.1 : 1) * CPU.boost(foe.boosts.spe || 0) * (foe.status === 'par' ? 0.5 : 1);

const CPU_SETUP = { swordsdance: 2, nastyplot: 2, dragondance: 2, calmmind: 1.5, quiverdance: 2, shellsmash: 2.5, bulkup: 1.5, agility: 1, coil: 1.5, irondefense: 0.6, amnesia: 0.6, tidyup: 1.5, victorydance: 2, shiftgear: 2, workup: 1, growth: 1, curse: 1, bellydrum: 2.5, tailglow: 2.5, geomancy: 3, filletaway: 2.5, clangoroussoul: 2.5, noretreat: 2, honeclaws: 1 };
const CPU_HEAL = ['recover', 'roost', 'slackoff', 'softboiled', 'moonlight', 'synthesis', 'morningsun', 'milkdrink', 'shoreup', 'strengthsap', 'healorder', 'junglehealing', 'lunarblessing', 'lifedew'];
const CPU_STATUS = { toxic: ['tox', ['Poison', 'Steel']], willowisp: ['brn', ['Fire']], thunderwave: ['par', ['Electric', 'Ground']], spore: ['slp', ['Grass']], sleeppowder: ['slp', ['Grass']], hypnosis: ['slp', []], yawn: ['slp', []], glare: ['par', []], stunspore: ['par', ['Grass', 'Electric']], nuzzle: null, darkvoid: ['slp', []], lovelykiss: ['slp', []], sing: ['slp', []] };
const CPU_HAZARD = { stealthrock: 'stealthrock', spikes: 'spikes', toxicspikes: 'toxicspikes', stickyweb: 'stickyweb' };

// score each thing he could do with one active Pokémon: { choice, s }
CPU.options = (req, slot, board, used) => {
	const D = cpuDex(), act = req.active[slot], me = board.mine[slot];
	const set = CPU.setFor(me);
	const foes = board.foe.map((f, i) => ({ f, i })).filter(x => x.f && !x.f.fainted);
	const out = [];
	if (!me || !act) return [{ choice: 'pass', s: 0 }];
	const myHp = me.hp / me.maxhp;
	const threat = Math.max(0, ...foes.map(x => CPU.threat(x.f, me, board)));
	const mySpe = CPU.speedOf(me, board);
	const faster = foes.every(x => (board.trickRoom ? mySpe < CPU.foeSpeed(x.f, false) : mySpe > CPU.foeSpeed(x.f, true)));
	const canTera = act.canTerastallize && CPU.lv() >= 1;
	act.moves.forEach((m, k) => {
		if (m.disabled || m.pp === 0) return;
		const mv = D.moves.get(m.id);
		const needsTarget = board.doubles && ['normal', 'any', 'adjacentFoe'].includes(m.target);
		const targets = needsTarget ? foes : [foes[0] || { f: null, i: 0 }];
		for (const { f, i } of targets) {
			let s = 0;
			if (mv.category !== 'Status' && f) {
				const d = CPU.damage(me, set, m.id, f, board);
				const left = f.hp;
				s = Math.min(d, left) * 100;
				// Hard: if the foe is in a bad spot it will probably switch, so the move should also hurt whoever comes in
				if (CPU.lv() >= 2 && !board.doubles) {
					const bad = d >= left || CPU.threat(f, me, board) < 0.25;
					const bench = board.foeTeam.filter(p => p && !p.fainted && p.species !== f.species);
					if (bad && bench.length) {
						const sw = bench.map(p => Math.min(CPU.damage(me, set, m.id, p, board), p.hp) * 100);
						const avg = sw.reduce((a, b) => a + b, 0) / sw.length;
						s = s * 0.75 + avg * 0.25 + (d >= left ? 12 : 0);
					}
				}
				if (d >= left) s += 45 + (mv.priority > 0 && !faster ? 25 : 0); // a knockout, better still if it moves first
				// Hard: any hit pops an Air Balloon, so a hit now can open the way for a much stronger Ground move next turn
				if (CPU.lv() >= 2 && d > 0 && d < left && f.item === 'Air Balloon' && mv.type !== 'Ground') {
					const popped = { ...f, item: '' };
					const g = Math.max(0, ...act.moves.filter(x => !x.disabled && x.pp !== 0 && D.moves.get(x.id).type === 'Ground').map(x => CPU.damage(me, set, x.id, popped, board)));
					if (g > d) s += Math.min(g, left - d) * 100 * 0.5;
				}
				if (mv.priority > 0 && d < left) s -= 5;
				if (mv.self && mv.self.volatileStatus === 'mustrecharge') s -= 25;
				if (mv.recoil || mv.mindBlownRecoil) s -= 6;
				if (board.doubles && ['allAdjacentFoes', 'allAdjacent'].includes(m.target)) s *= foes.length > 1 ? 1.35 : 1;
				if (m.target === 'allAdjacent' && board.doubles) s -= 15; // hits his partner too
			} else if (mv.category === 'Status') {
				s = CPU.statusValue(mv, me, f, board, myHp, threat, faster);
			}
			if (CPU.lv() === 0) s = mv.category === 'Status' ? s * 0.3 + Math.random() * 20 : (mv.basePower || 40) * (f ? CPU.eff(mv.type, f.types) : 1) * 0.5 + Math.random() * 30;
			const target = needsTarget ? ` ${i + 1}` : '';
			out.push({ choice: `move ${k + 1}${target}`, s, mv, f });
			// tera: when it makes the attack strong enough to knock out, or (Hard) to dodge a hit he can't take
			if (canTera && mv.category !== 'Status' && f && act.canTerastallize === mv.type && !me.getTypes().includes(mv.type)) {
				const d = CPU.damage(me, set, m.id, f, board) * 1.5;
				if (d >= f.hp) out.push({ choice: `move ${k + 1}${target} terastallize`, s: s + 40, mv, f });
			}
			if (canTera && CPU.lv() >= 2 && mv.category !== 'Status' && threat > myHp && f && CPU.damage(me, set, m.id, f, board) > 0) {
				const teraTypes = [act.canTerastallize];
				const after = Math.max(0, ...foes.map(x => { const fake = { ...me, getTypes: () => teraTypes, storedStats: me.storedStats, boosts: me.boosts, maxhp: me.maxhp }; return CPU.threat(x.f, fake); }));
				if (after < myHp * 0.6) out.push({ choice: `move ${k + 1}${target} terastallize`, s: s + 30, mv, f });
			}
		}
	});
	// switching out
	if (!act.trapped && !act.maybeTrapped) {
		req.side.pokemon.forEach((p, k) => {
			if (p.active || p.condition.endsWith(' fnt') || used.has(k)) return;
			const mon = board.myTeam[k];
			const val = CPU.matchup(mon, foes.map(x => x.f), board);
			const stay = CPU.matchup(me, foes.map(x => x.f), board);
			let s = (val - stay) * [0, 0.55, 1, 1][CPU.lv()] - (CPU.lv() === 1 ? 32 : 22) - (board.mySide.includes('stealthrock') ? 8 : 0);
			if (threat >= myHp && !faster) s += 20; // he'd go down before moving
			if (CPU.lv() === 0) s = -100;
			out.push({ choice: `switch ${k + 1}`, s, k });
		});
	}
	return out;
};
CPU.statusValue = (mv, me, f, board, myHp, threat, faster) => {
	const id = mv.id, lv = CPU.lv();
	const safe = threat < myHp * 0.45;
	if (CPU_SETUP[id]) {
		const already = Math.max(me.boosts.atk || 0, me.boosts.spa || 0, me.boosts.spe || 0);
		if (already >= 4) return 2;
		return ((safe ? 28 + 14 * CPU_SETUP[id] : 4) - already * 10 + (lv >= 2 && safe && myHp > 0.7 ? 10 : 0)) * (lv === 1 ? 0.6 : 1); // Normal sets up less
	}
	if (CPU_HEAL.includes(id)) return myHp < 0.45 ? 55 : myHp < 0.65 ? 25 : 1;
	if (id === 'wish') return myHp < 0.6 ? 30 : 6;
	if (CPU_HAZARD[id]) {
		const has = board.foeSide.includes(CPU_HAZARD[id]);
		const left = board.foeTeam.filter(p => p && !p.fainted).length;
		return has && id !== 'spikes' ? 0 : left >= 3 ? (id === 'stealthrock' ? 38 : 26) : 6;
	}
	if (['rapidspin', 'defog', 'mortalspin', 'tidyup'].includes(id)) return board.mySide.some(c => Object.values(CPU_HAZARD).includes(c)) ? 34 : 0;
	if (CPU_STATUS[id] && f) {
		const [st, immune] = CPU_STATUS[id];
		if (f.status || f.types.some(t => immune.includes(t))) return -10;
		if (st === 'slp') return board.foeTeam.some(p => p && p.status === 'slp') ? -10 : 42;
		if (st === 'brn') return f.st[1] > f.st[3] ? 40 : 18;
		if (st === 'par') return CPU.foeSpeed(f, false) > CPU.speedOf(me, board) ? 36 : 18;
		return 30;
	}
	if (id === 'trickroom') return board.trickRoom ? -20 : (CPU.speedOf(me, board) < 80 ? 40 : -10);
	if (['protect', 'detect', 'spikyshield', 'kingsshield', 'banefulbunker', 'silktrap', 'burningbulwark'].includes(id)) return board.doubles ? 12 : (board.foe.some(x => x && (x.status === 'tox' || x.status === 'psn' || x.status === 'brn')) ? 14 : 3);
	if (['substitute'].includes(id)) return safe && myHp > 0.6 ? 18 : 0;
	if (['reflect', 'lightscreen', 'auroraveil'].includes(id)) return board.mySide.includes(id) ? -10 : 22;
	if (['raindance', 'sunnyday', 'sandstorm', 'snowscape', 'hail'].includes(id)) return 10;
	if (['tailwind'].includes(id)) return board.mySide.includes('tailwind') ? -10 : 25;
	if (['fakeout'].includes(id)) return 0;
	return 4; // something he doesn't have a plan for
};
// how good this Pokémon looks against these foes: damage it can do minus damage it can take, and speed
CPU.matchup = (mon, foes, board) => {
	if (!mon || !mon.hp) return -999;
	const set = CPU.setFor(mon);
	let s = 0;
	for (const f of foes) {
		if (!f) continue;
		const mine = Math.max(0, ...mon.moveSlots.map(ms => CPU.damage(mon, set, ms.id, f, board)));
		const theirs = CPU.threat(f, mon, board);
		const left = mon.hp / mon.maxhp;
		s += Math.min(mine, f.hp) * 100 - Math.min(theirs, left) * 90 + (CPU.speedOf(mon, board) > CPU.foeSpeed(f, false) ? 10 : 0) + left * 15;
	}
	return s;
};
CPU.setFor = mon => {
	const i = (CPU.picks || []).findIndex((teamIdx, k) => { const e = LOCAL.state.players[CPU.seat].team[teamIdx]; return e && e.final.n === mon.species.name; });
	const teamIdx = i >= 0 ? CPU.picks[i] : LOCAL.state.players[CPU.seat].team.findIndex(e => e.final.n === mon.set.species || e.final.n === mon.species.name);
	return (CPU.sets && CPU.sets[teamIdx]) || { nature: 'Serious', evs: {}, ivs: {} };
};
// pick who comes in: after a knockout, or a forced switch
// did your Pokémon just use U-turn (Volt Switch, Flip Turn, Parting Shot…) this turn? Then it is leaving: when he picks
// his replacement at the same time as you pick yours, the one on the field now is the one he WON'T face
CPU.PIVOTS = ['U-turn', 'Volt Switch', 'Flip Turn', 'Parting Shot', 'Teleport', 'Baton Pass', 'Shed Tail', 'Chilly Reception'];
CPU.foePivoting = () => {
	const log = (typeof BT !== 'undefined' && BT.logs && BT.logs.p2) || [];
	for (let i = log.length - 1; i >= 0 && i > log.length - 80; i--) {
		const a = log[i].split('|');
		if (a[1] === 'turn') return false;
		if (a[1] === 'switch' && a[2] && a[2].startsWith('p1')) return false; // already came in
		if (a[1] === 'move' && a[2] && a[2].startsWith('p1') && CPU.PIVOTS.includes(a[3])) return true;
	}
	return false;
};
CPU.switchIn = (req, board, used) => {
	let foes = board.foe.filter(f => f && !f.fainted);
	// Hard: after your pivot, rate his options against everything you could bring in (on average), not the one leaving
	if (CPU.lv() >= 2 && !board.doubles && CPU.foePivoting()) {
		const bench = board.foeTeam.filter(p => p && !p.fainted && !foes.some(f => f.species === p.species));
		if (bench.length) {
			const opts0 = req.side.pokemon.map((p, k) => ({ p, k })).filter(x => !x.p.active && !x.p.condition.endsWith(' fnt') && !used.has(x.k));
			if (!opts0.length) return null;
			const i = CPU.best(opts0, x => CPU.matchup(board.myTeam[x.k], bench, board) / bench.length);
			return opts0[i].k;
		}
	}
	const opts = req.side.pokemon.map((p, k) => ({ p, k })).filter(x => !x.p.active && !x.p.condition.endsWith(' fnt') && !used.has(x.k));
	if (!opts.length) return null;
	const i = CPU.best(opts, x => CPU.matchup(board.myTeam[x.k], foes, board));
	return opts[i].k;
};
CPU.choose = async () => {
	const req = BT.req.p2;
	if (!req || req.wait || BT.chosen.p2) return;
	CPU.readLog();
	CPU.noteLead();
	const board = CPU.board();
	if (!board) return;
	let choice;
	// Expert (singles): the look-ahead brain; anything it can't handle falls back to Hard's
	if (CPU.lv() >= 3 && !req.teamPreview && (!board.doubles || !req.forceSwitch && !CPU.noDblLook && typeof DBL !== 'undefined')) {
		try { choice = await CPU.expertChoice(); } catch (e) { console.warn('Claudio expert:', e); choice = null; }
	}
	if (choice) { /* decided */ }
	else if (req.teamPreview) choice = CPU.preview(req, board);
	else if (req.forceSwitch) {
		const used = new Set();
		choice = req.forceSwitch.map((must, slot) => {
			if (!must) return 'pass';
			const k = CPU.switchIn(req, board, used);
			if (k === null) return 'pass';
			used.add(k); return `switch ${k + 1}`;
		}).join(', ');
	} else if (req.active && board.doubles && typeof DBL !== 'undefined' && DBL.on()) {
		// Doubles: his own playbook (cpu-doubles.js)
		try { choice = DBL.choose(req, board); } catch (e) { console.warn('Claudio doubles:', e); choice = null; }
	}
	if (!choice && req.active && !req.teamPreview && !req.forceSwitch) {
		const used = new Set();
		choice = req.active.map((a, slot) => {
			if (board.mine[slot] && (board.mine[slot].fainted || board.mine[slot].hp <= 0)) return 'pass';
			const opts = CPU.options(req, slot, board, used);
			if (!opts.length) return 'move 1';
			// Easy: noisy; Normal: a little; Hard: the best (ties broken at random)
			const i = CPU.best(opts, o => o.s);
			const pick = opts[i];
			if (pick.k !== undefined) used.add(pick.k);
			return pick.choice;
		});
		// tera once per team per turn
		let tera = false;
		choice = choice.map(c => { if (/terastallize/.test(c)) { if (tera) return c.replace(' terastallize', ''); tera = true; } return c; }).join(', ');
	}
	if (!choice) return;
	let err = await hbAction(CPU.seat, 'choose', { choice });
	if (err) {
		console.warn('Claudio choice refused:', choice, err);
		CPU.refusals = (CPU.refusals || 0) + 1;
		err = await hbAction(CPU.seat, 'choose', { choice: 'default' });
		if (err) console.warn('Claudio default refused:', err);
	}
};
// ---------- Expert: the look-ahead brain (public/battle-ai.js) ----------
// It plays each of his options forward on copies of the battle. In those copies, everything of yours he hasn't seen
// (moves you haven't used, item, ability if the draft hid it, EVs/nature, Tera type) is swapped for what ✨ Recommend
// would build for your Pokémon, your choice this turn is wiped, and the dice are re-rolled: no peeking.
CPU.toId = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
CPU.guessFoes = () => {
	const foe = 1 - CPU.seat, full = LOCAL.state.players[foe].team, view = (LOCAL.view(CPU.seat).players[foe] || {}).team || [];
	const firstAb = n => { const m = DATA && (DATA.mons.find(x => x.n === n) || DATA.allMons.find(x => x.n === n)); return m && m.a && m.a[0]; };
	const entries = full.map((e, i) => {
		const v = view[i] || {};
		const shown = v.ability && v.ability.n;
		return { mon: e.mon, final: e.final, fusion: e.fusion, mega: e.mega, abilityShown: !!shown,
			ability: shown ? v.ability : { n: CPU.seen.abilities[e.final.n] || firstAb(e.final.n) || firstAb(e.mon && e.mon.n) || 'Pressure', d: '' } };
	});
	const sets = CPU.withHisView(() => predictOpp(entries)) || [];
	const out = {};
	entries.forEach((e, i) => {
		const s = sets[i];
		if (s) out[e.final.n] = { moves: (s.moves || []).filter(Boolean), item: s.item || '', ability: e.ability.n, abilityShown: e.abilityShown,
			evs: s.evs, ivs: s.ivs, nature: s.nature, tera: s.tera || e.final.t[0] };
	});
	return out;
};
CPU.expertEnv = () => {
	if (CPU._env) return CPU._env;
	const D = cpuDex(), id = CPU.toId;
	const MV = new Map(BD.moves.map(m => [id(m.n), m]));
	const spec = p => {
		const set = p.set, ov = set.fusionTypes || set.megaStats ? { types: (set.fusionTypes || p.getTypes()).slice(0, 2), ...(set.megaStats ? { baseStats: Object.fromEntries(['hp', 'atk', 'def', 'spa', 'spd', 'spe'].map((k, i) => [k, set.megaStats[i]])) } : {}) } : undefined;
		return { species: p.species.name, opts: { level: p.level, ability: p.ability ? D.abilities.get(p.ability).name : undefined, item: p.item ? D.items.get(p.item).name : undefined,
			nature: set.nature, evs: set.evs, ivs: set.ivs, boosts: { ...p.boosts }, status: p.status || undefined, curHP: p.hp, teraType: p.terastallized || undefined, ...(ov ? { overrides: ov } : {}) } };
	};
	const dmg = (a, d, moveName, field) => {
		const r = DraftCalc.damage(spec(a), spec(d), moveName, field);
		if (!r || !d.maxhp) return 0;
		const m = MV.get(id(moveName));
		return (r.min + r.max) / 2 / d.maxhp * (m && m.a ? m.a / 100 : 1);
	};
	const field = b => ({ gameType: b.gameType === 'doubles' ? 'Doubles' : 'Singles', weather: CALC_WEATHER[b.field.weather] || undefined,
		terrain: { electricterrain: 'Electric', grassyterrain: 'Grassy', psychicterrain: 'Psychic', mistyterrain: 'Misty' }[b.field.terrain] || undefined });
	const clone = b => { const c = DraftBattleEngine.cloneBattle(b); c.prng = new c.prng.constructor(); return c; };
	CPU._env = { clone, dmg: (a, d, m, f) => { try { return dmg(a, d, m, f); } catch (e) { return 0; } }, field, move: x => MV.get(x) || null };
	return CPU._env;
};
CPU.expertChoice = async () => {
	if (typeof makeExpertAI === 'undefined' || !DraftBattleEngine.cloneBattle) return null;
	await Promise.all([loadBuilderData(), loadRecommendData(), window.DraftCalc ? null : loadCalc().catch(() => {})]);
	if (!window.DraftCalc) return null;
	const B = HB && HB.battle && HB.battle.battle;
	if (!B) return null;
	const doubles = B.gameType === 'doubles';
	if (!doubles && B.gameType !== 'singles') return null;
	let pairs = null;
	if (doubles) { // the Doubles rulebook's best pairs, to play forward
		const req = BT.req.p2, board = CPU.board();
		if (!req || !req.active || req.forceSwitch || !board) return null;
		pairs = DBL.shortlist(req, board);
		if (!pairs.length) return null;
	}
	if (!CPU.guess) CPU.guess = CPU.guessFoes();
	const env = CPU.expertEnv();
	CPU._ai = CPU._ai || makeExpertAI(env);
	const seen = CPU.seen, has = (o, keys) => keys.some(k => o && o[k]);
	const info = B.p1.pokemon.map(p => {
		const keys = [p.species.name, p.baseSpecies.name, p.set.species];
		const g = keys.map(k => CPU.guess[k]).find(Boolean);
		if (!g) return null;
		const moves = [...new Set(keys.flatMap(k => (seen.moves && seen.moves[k]) || []))];
		return { moves, item: has(seen.items, keys), ability: g.abilityShown || has(seen.abilities, keys), tera: !!p.terastallized,
			guess: { ...g, ability: keys.map(k => seen.abilities[k]).find(Boolean) || g.ability } };
	});
	const base = env.clone(B);
	if (!base.p2.activeRequest) base.p2.activeRequest = base.getRequests(base.requestState)[1];
	makeExpertAI.hideUnknown(base, 'p1', info);
	await new Promise(r => setTimeout(r, 0)); // let the page draw before the heavy part
	const t0 = Date.now();
	const choice = doubles ? CPU._ai.chooseDoubles(base, 'p2', pairs) : CPU._ai.choose(base, 'p2');
	CPU.thinkMs = Date.now() - t0; CPU.thinkMax = Math.max(CPU.thinkMax || 0, CPU.thinkMs);
	return choice && choice !== 'default' ? choice : null;
};
// team preview: Hard leads with the best answer to what you brought, Normal with a hazard setter or his fastest
CPU.preview = (req, board) => {
	const mons = req.side.pokemon.map((p, k) => ({ k, mon: board.myTeam[k] }));
	const foes = board.foeTeam.filter(Boolean);
	let lead;
	if (CPU.lv() >= 2) {
		const usual = CPU.top(CPU.mem().leads, 2);
		lead = mons[CPU.best(mons, x => CPU.matchup(x.mon, foes, board) / Math.max(1, foes.length)
			+ usual.reduce((a, t) => a + (x.mon.moveSlots.some(ms => { const mv = cpuDex().moves.get(ms.id); return mv.category !== 'Status' && CPU.eff(mv.type, [t]) > 1; }) ? 12 : 0) + (CPU.eff(t, x.mon.getTypes()) < 1 ? 8 : 0), 0))].k;
	}
	else if (CPU.lv() === 1) {
		const rocker = mons.find(x => x.mon.moveSlots.some(m => m.id === 'stealthrock'));
		lead = rocker ? rocker.k : mons[CPU.best(mons, x => x.mon.storedStats.spe)].k;
	} else lead = cpuRand(mons.length);
	const order = [lead, ...mons.map(x => x.k).filter(k => k !== lead)];
	if (board.doubles && CPU.lv() >= 1) { // second lead: the one that pairs best (Fake Out / speed control) or the next best matchup
		const rest = order.slice(1);
		const j = CPU.best(rest, k => CPU.matchup(board.myTeam[k], foes, board) + (board.myTeam[k].moveSlots.some(m => ['fakeout', 'tailwind', 'trickroom'].includes(m.id)) ? 60 : 0));
		const second = rest[j];
		order.splice(order.indexOf(second), 1); order.splice(1, 0, second);
	}
	return 'team ' + order.map(k => k + 1).join('');
};



// ---------- Claudio talks ----------
// A speech bubble by his column in the draft, or at the top of the battle. Only at moments worth reacting to,
// never the same line twice in a match. Easy Claudio is encouraging, Hard Claudio is smug (but a good sport).
// "Claudio talks" can be switched off (dr-cpu-talk = '0').
CPU.talks = () => localStorage.getItem('dr-cpu-talk') !== '0';
CPU.LINES = {
	draftStart: { all: ['Alright, let\'s see what the dice give us.', 'Good luck. You\'ll need a little.', 'I\'ve been looking forward to this.', 'Draft time. May the rolls be kind.'],
		easy: ['Take your time, no rush!', 'Let\'s have fun with this one.'], hard: ['I\'ve already run the numbers. Have you?', 'Every pick matters. Choose wisely.'],
		expert: ['Expert mode. I\'ll be thinking a few turns ahead.', 'I\'ve simulated this draft a thousand times. Mostly.'] },
	pickStrong: { all: ['Oh, {mon}. Yes please.', 'I\'ll take {mon}, thank you very much.', '{mon}! That\'s a keeper.', 'Can\'t say no to {mon}.'],
		hard: ['{mon}. Write that one down.', 'You let {mon} get to me? Bold.'] },
	pickHidden: { all: ['Ooh, I like this one.', 'That one\'s staying a secret.', 'You\'ll meet this one in battle.', 'Nice. Very nice.'] },
	combo: { all: ['Oh, these two are going to get along.', 'I see a plan forming...', 'That\'s a combo. You\'ll see.'] },
	locked: { all: ['Abilities locked in. Ready when you are.', 'Done drafting. Take your time building.', 'My team\'s set. Your move.'] },
	battleStart: { all: ['Let\'s battle!', 'Show me what you drafted.', 'Ready? I am.', 'Here we go!'],
		easy: ['Good luck! Have fun!'], hard: ['I\'ve studied your type chart. Let\'s go.', 'Best of three. I only need two.'] },
	superEffective: { all: ['Super effective. Love to see it.', 'That one stung, didn\'t it?', 'Type chart says hi.', 'Right where it hurts.'] },
	ko: { all: ['Down goes {foe}!', '{foe} needs a nap.', 'One down.', 'Sorry, {foe}. Nothing personal.', 'And that\'s a KO.'],
		easy: ['Got one! Your turn to hit back.'], hard: ['{foe} was a liability anyway.', 'Calculated.'] },
	koed: { all: ['{mon}, no!', 'Okay, okay. Nice hit.', 'I\'ll remember that.', 'Didn\'t see that coming.', 'Rest up, {mon}.'],
		hard: ['A sacrifice. Totally planned. Probably.'] },
	critMine: { all: ['Critical hit! Sometimes luck is a skill.', 'Ooh, crit. I\'ll take it.'] },
	critTheirs: { all: ['A crit? Really?', 'The RNG likes you today.', 'Okay, that was lucky.'] },
	missMine: { all: ['...it missed. We don\'t talk about that.', 'Missed. Of course.', 'My {mon} needs glasses.'] },
	missTheirs: { all: ['Ha! Missed!', 'Swing and a miss!', 'The accuracy gods are on my side.'] },
	badSwitch: { all: ['Bringing {foe} in here? Bold move.', 'Are you sure about {foe}?', 'Oh, {foe}. Interesting choice.'], hard: ['{foe} into this? I was hoping you\'d do that.'] },
	lastMon: { all: ['Last one standing. Let\'s make it count, {mon}.', 'All on you now, {mon}.', 'It\'s not over yet!'] },
	winGame: { all: ['That\'s game one for me!', 'Game to Claudio!', 'GG. Ready for the next?'], easy: ['GG! You almost had it!'], hard: ['As expected.'] },
	loseGame: { all: ['GG. You got that one.', 'Fine, fine. Next game.', 'Okay, you\'ve got my attention.'], hard: ['Interesting. I\'ll adjust.'] },
	ban: { all: ['{mon} is benched for the rest of the match. Sorry!', 'No more {mon}. It scared me.', 'Banning {mon}. You know why.'] },
	built: { all: ['Team built. I went with the recommended sets, like a pro.', 'My builds are done. Take your time.'] },
	welcome: { all: ['Welcome back. I kept your seat warm.', 'Oh, you\'re back! Where were we?', 'There you are. Shall we continue?', 'Back for more? Let\'s pick up where we left off.'] },
	winMatch: { all: ['Match goes to Claudio! Rematch?', 'GG! That was a great match.', 'I win this time. Come back anytime.'],
		easy: ['GG! You\'re getting better, I can tell.'], hard: ['Hard mode stays hard. Rematch?'], expert: ['Expert holds. Want to try Hard first?'] },
	loseMatch: { all: ['You beat me! Well played. Seriously.', 'GG. I\'ll be studying this one.', 'Okay, you win this round. Rematch?'],
		hard: ['You beat Hard Claudio. That\'s worth bragging about.'], expert: ['You beat Expert Claudio?! Screenshot that.', 'Expert, beaten. I need to rethink everything.'] },
};
CPU.said = new Set();
CPU.lastSay = 0;
CPU.say = (event, vars = {}, force) => {
	if (!CPU.on() || !CPU.talks() || (typeof TOUR !== 'undefined' && TOUR.cur)) return; // tournament bots don't talk
	const now = Date.now();
	if (!force && now - CPU.lastSay < 3500) return; // he doesn't talk over himself
	const p = CPU.LINES[event];
	if (!p) return;
	const pool = [...(p.all || []), ...(p[CPU.level] || (CPU.level === 'expert' && p.hard) || [])].filter(l => !CPU.said.has(l));
	if (!pool.length) return;
	const line = pool[cpuRand(pool.length)];
	CPU.said.add(line);
	CPU.lastSay = now;
	const text = line.replace(/\{(\w+)\}/g, (_, k) => vars[k] || '');
	CPU.speak(text, ['ko', 'koed', 'winMatch', 'loseMatch', 'loseGame', 'winGame'].includes(event), CPU.FACE[event]);
};
// In a battle the engine knows a turn's result before your screen has played it, so he waits: a line is said once the
// battle animation has caught up with everything in the log at the time (a KO, a crit, the win), never before.
// Several lines from one turn come one after another.
CPU.queue = [];
CPU.speak = (text, glitch, face) => {
	const inBattle = typeof BT !== 'undefined' && BT.open && BT.view && BT.status && BT.status.phase !== 'waiting' && typeof viewSide === 'function';
	if (!inBattle) return CPU.bubble(text, glitch, face);
	const side = viewSide();
	CPU.queue.push({ text, glitch, face, upTo: ((BT.logs && BT.logs[side]) || []).length, at: Date.now() });
	if (!CPU.queueTimer) CPU.queueTimer = setInterval(CPU.drain, 250);
};
CPU.drain = () => {
	const q = CPU.queue[0];
	if (!q) { clearInterval(CPU.queueTimer); CPU.queueTimer = null; return; }
	if (!BT.open) { CPU.queue.length = 0; return; }
	const caughtUp = BT.view.plain || (BT.view.sent >= q.upTo && BT.view.idle);
	if (!caughtUp && Date.now() - q.at < 30000) return; // (never wait forever)
	if (Date.now() - (CPU.spokeAt || 0) < 2200) return;   // a moment between lines
	CPU.queue.shift(); CPU.spokeAt = Date.now();
	CPU.bubble(q.text, q.glitch, q.face);
};
// in battle, MissingNo pulls a face to go with what he says (PMD portraits, like the players' emotes)
CPU.FACE = { battleStart: 'Determined', superEffective: 'Joyous', ko: 'Joyous', koed: 'Crying', critMine: 'Happy', critTheirs: 'Angry', missMine: 'Sigh',
	missTheirs: 'Joyous', badSwitch: 'Happy', lastMon: 'Determined', winGame: 'Inspired', loseGame: 'Sad', winMatch: 'Joyous', loseMatch: 'Teary-Eyed', ban: 'Determined' };
// your emotes: he answers (sometimes with one of his own), in character for his difficulty
CPU.EMOTE_REPLY = {
	gl: { easy: ['Thanks! Good luck to you too!', 'Let\'s both have fun!'], normal: ['Good luck. May the best drafter win.', 'You too.'], hard: ['Luck won\'t be the problem.', 'I don\'t need luck. But thanks.'], f: 'Happy' },
	gg: { easy: ['GG! That was fun!', 'GG! You played great.'], normal: ['GG. Good game.', 'GG! Rematch sometime?'], hard: ['GG. Same time next week?', 'Good game. Mostly mine.'], f: 'Inspired' },
	nice: { easy: ['Thanks! You\'re doing great too.', 'Hehe, thanks!'], normal: ['Thanks. I\'ll take it.', 'Appreciate it.'], hard: ['I know.', 'Nice of you to notice.'], f: 'Happy' },
	lucky: { easy: ['Sorry! The dice like me today.', 'Hehe, a little lucky, yes.'], normal: ['Luck? That was skill.', 'Lucky? I prefer "well positioned".'], hard: ['Luck is just preparation you didn\'t see.', 'Keep telling yourself that.'], f: 'Joyous' },
	crit: { easy: ['Oops, sorry about that!', 'That one surprised me too!'], normal: ['Hey, I don\'t control the crits.', 'Crits happen. Mostly to you, apparently.'], hard: ['The game rewards the deserving.', 'Yes. Really.'], f: 'Joyous' },
	calc: { easy: ['Wow, nice plan!', 'Ooh, sneaky!'], normal: ['Calculated, or lucky?', 'We\'ll see about that.'], hard: ['Cute. I calculated that you\'d say that.', 'My calculator is bigger.'], f: 'Surprised' },
	move: { easy: ['Okay, okay! Thinking...', 'My turn? Let me see...'], normal: ['Patience. I\'m thinking.', 'Working on it.'], hard: ['Already decided. Three turns ago.', 'Rushing me won\'t help you.'], f: 'Determined' },
	se: { easy: ['Ouch! Good hit!', 'That one hurt!'], normal: ['Okay, that hurt.', 'Type chart strikes again.'], hard: ['Enjoy it while it lasts.', 'One good hit. Noted.'], f: 'Sad' },
	nve: { easy: ['Aw, so close!', 'Maybe try something else?'], normal: ['Resisted. Tough luck.', 'Should\'ve checked the type chart.'], hard: ['Did you check the type chart?', 'Resisted. As planned.'], f: 'Happy' },
	oops: { easy: ['It happens! Shake it off.', 'Don\'t worry, it\'s just a game!'], normal: ['Oops indeed.', 'I\'ll take that.'], hard: ['Thank you for your donation.', 'Mistakes were made. By you.'], f: 'Joyous' },
	lol: { easy: ['Haha!', 'Hehe, this is fun!'], normal: ['Glad someone\'s having fun.', 'Haha. Okay.'], hard: ['Laugh now.', 'Enjoy the moment.'], f: 'Joyous' },
	wow: { easy: ['I know, right?!', 'Surprised me too!'], normal: ['Didn\'t see that coming?', 'Wild, huh?'], hard: ['Surprised? I wasn\'t.', 'Should have seen it coming.'], f: 'Surprised' },
	grr: { easy: ['Sorry! Deep breaths.', 'Don\'t be mad, we\'re having fun!'], normal: ['Frustrated already?', 'Stay calm. It\'s just a battle.'], hard: ['Tilted already?', 'Anger is a weakness. Water type, probably.'], f: 'Happy' },
	fire: { easy: ['Ooh, you\'re fired up!', 'Let\'s go!'], normal: ['Bring it.', 'Fired up? Good.'], hard: ['Fire is weak to many things. So are you.', 'Bring the heat. I brought water.'], f: 'Determined' },
	dead: { easy: ['Oh no! You okay?', 'Hang in there!'], normal: ['Rest in peace.', 'That bad, huh?'], hard: ['Yes. That\'s what losing feels like.', 'Expected.'], f: 'Joyous' },
	clap: { easy: ['Thank you, thank you!', 'Aww, thanks!'], normal: ['Thanks. Bowing now.', 'Appreciated.'], hard: ['I accept your applause.', 'Save some for the end of the match.'], f: 'Inspired' },
};
CPU.onEmote = id => {
	const r = CPU.EMOTE_REPLY[id];
	if (!r || !CPU.on() || !CPU.talks()) return;
	if (Date.now() - (CPU.lastEmoteReply || 0) < 5000) return; // he doesn't answer every single one
	CPU.lastEmoteReply = Date.now();
	const pool = r[CPU.level] || (CPU.level === 'expert' && r.hard) || r.normal, line = pool[cpuRand(pool.length)];
	setTimeout(() => { if (typeof EMOTE !== 'undefined' && EMOTE.muted()) return; CPU.lastSay = Date.now(); CPU.bubble(line, false, r.f); }, 900 + cpuRand(900));
};
CPU.bubble = (text, glitch, face) => {
	let b = document.getElementById('cpuSay');
	if (!b) {
		b = document.createElement('div');
		b.id = 'cpuSay'; b.className = 'cpusay'; b.setAttribute('role', 'status'); b.setAttribute('aria-live', 'polite');
		document.body.appendChild(b);
	}
	const W = Math.min(300, innerWidth - 16);
	b.style.width = W + 'px';
	const view = BT.open && document.getElementById('bview');
	// in battle, MissingNo shows up with what he says (SpriteCollab's MissingNo "portraits" are placeholders with the
	// emotion's name written on them, so it's his own sprite, glitching when things go badly)
	const faceHTML = view && face ? `<img class="emface emmissing${['Crying', 'Sad', 'Teary-Eyed', 'Angry', 'Surprised', 'Sigh'].includes(face) ? ' emglitch' : ''}" src="claudio/missingno@3x.gif" alt="">` : '';
	const txt = faceHTML ? `<div class="cpusaytxt emtxt">${faceHTML}<div><b>Claudio</b><span>${esc(text)}</span></div></div>` : `<div class="cpusaytxt"><b>Claudio</b><span>${esc(text)}</span></div>`;
	let spr = null;
	try { spr = view && view.contentDocument && view.contentDocument.querySelector('.trainer-far .trainersprite'); } catch (e) {}
	const sr = spr && spr.getBoundingClientRect();
	b.className = 'cpusay';
	if (sr && sr.width) {
		// in battle: a speech bubble coming from Claudio's trainer sprite, above him (below him if there's no room)
		const fr = view.getBoundingClientRect(), sc = fr.width / (view.offsetWidth || fr.width);
		const sx = fr.left + sr.left * sc + scrollX, sy = fr.top + sr.top * sc + scrollY, sw = sr.width * sc, sh = sr.height * sc;
		b.innerHTML = txt;
		b.classList.add('pointed');
		b.style.width = 'max-content'; b.style.maxWidth = W + 'px'; b.style.left = '0px';
		// its layout width (not the on-screen one: it's drawn at 97% while it pops in), rounded up: a fraction short wraps the line
		const bw = Math.min(W, Math.ceil(parseFloat(getComputedStyle(b).width)) + 2 || W);
		b.style.width = bw + 'px';
		const left = Math.max(scrollX + 8, Math.min(scrollX + innerWidth - bw - 8, sx + sw / 2 - bw + 34));
		b.style.left = left + 'px';
		b.style.setProperty('--tail', Math.max(16, Math.min(bw - 16, sx + sw / 2 - left)) + 'px');
		b.style.top = '0px';
		const h = b.offsetHeight || 60;
		const header = (document.querySelector('header') || { offsetHeight: 56 }).offsetHeight || 56;
		if (sy - h - 4 >= scrollY + header + 4) { b.style.top = (sy - h - 4) + 'px'; b.classList.add('tail-down'); }
		else { b.style.top = (sy + sh + 6) + 'px'; b.classList.add('tail-up'); }
	} else {
		// draft (or no battle on screen): at the top of his column, with MissingNo
		const r = (document.getElementById('team1') || document.querySelector('main')).getBoundingClientRect();
		b.style.maxWidth = ''; b.innerHTML = `<img class="cpusaymon" src="claudio/missingno@3x.gif" alt="">${txt}`;
		b.style.top = Math.max(scrollY + 70, r.top + scrollY - 6) + 'px';
		b.style.left = Math.max(scrollX + 8, Math.min(scrollX + innerWidth - W - 8, r.right + scrollX - W)) + 'px';
	}
	b.classList.remove('on', 'glitch'); void b.offsetWidth;
	b.classList.add('on'); if (glitch) b.classList.add('glitch');
	clearTimeout(CPU.bubbleTimer);
	CPU.bubbleTimer = setTimeout(() => b.classList.remove('on'), 4200);
	CPU.history = (CPU.history || []).concat(text).slice(-20);
};
// battle events, read from the log he gets (the same lines your screen shows)
CPU.watch = () => {
	if (!CPU.on() || !BT.logs || CPU.restoring) return;
	const lines = BT.logs.p2, from = CPU.watchAt || 0;
	if (lines.length < from) CPU.watchAt = 0;
	const nm = id => (id || '').split(': ')[1] || '';
	let lastP2Move = null;
	for (const l of lines.slice(from)) {
		const a = l.split('|');
		if (a[1] === 'start') { CPU.said.clear(); CPU.say('battleStart', {}, true); }
		else if (a[1] === 'move' && a[2] && a[2].startsWith('p2')) lastP2Move = nm(a[2]);
		else if (a[1] === '-supereffective' && a[2] && a[2].startsWith('p1') && Math.random() < 0.6) CPU.say('superEffective');
		else if (a[1] === 'faint' && a[2] && a[2].startsWith('p1')) CPU.say('ko', { foe: nm(a[2]) }, true);
		else if (a[1] === 'faint' && a[2] && a[2].startsWith('p2')) {
			CPU.say('koed', { mon: nm(a[2]) }, Math.random() < 0.5);
			const B = HB && HB.battle && HB.battle.battle, left = B ? B.p2.pokemon.filter(p => p.hp > 0).length : 2;
			if (left === 1) setTimeout(() => { const last = B.p2.pokemon.find(p => p.hp > 0); CPU.say('lastMon', { mon: last ? last.name : '' }, true); }, 1800);
		}
		else if (a[1] === '-crit' && a[2] && a[2].startsWith('p1')) CPU.say('critMine');
		else if (a[1] === '-crit' && a[2] && a[2].startsWith('p2')) CPU.say('critTheirs');
		else if (a[1] === '-miss' && a[2] && a[2].startsWith('p2')) CPU.say('missMine', { mon: nm(a[2]) || lastP2Move });
		else if (a[1] === '-miss' && a[2] && a[2].startsWith('p1')) CPU.say('missTheirs');
		else if (a[1] === 'switch' && a[2] && a[2].startsWith('p1') && CPU.lastFoeSwitchBad(a) && Math.random() < 0.5) CPU.say('badSwitch', { foe: nm(a[2]) });
		else if (a[1] === 'win') CPU.say(a[2] === CPU.name ? 'winGame' : 'loseGame', {}, true);
	}
	CPU.watchAt = lines.length;
};
// you switched in something his active Pokémon hits super effectively
CPU.lastFoeSwitchBad = a => {
	const B = HB && HB.battle && HB.battle.battle;
	if (!B || !B.p2.active[0] || B.turn < 1) return false;
	const types = CPU.typesOf(a[3].split(',')[0]);
	return B.p2.active[0].moveSlots.some(ms => { const mv = cpuDex().moves.get(ms.id); return mv.category !== 'Status' && CPU.eff(mv.type, types) > 1; });
};

// sign-in may finish before this file loads: start the account check now in that case (GROUP.start also calls it)
if (typeof window !== 'undefined') setTimeout(() => { try { CPU.cloudStart(); } catch (e) {} }, 0);
if (typeof module !== 'undefined') module.exports = CPU;

// ---------- saved teams: bring a team back against Claudio ----------
// dr-saved-teams (synced with the account like other settings): up to CPU.TEAM_MAX teams,
// [{ id, name, saved, rules, entries, sets }]. rules = the draft settings it was drafted under; entries = the drafted
// Pokémon (stages, abilities, fusions); sets = builds. Saved from a Claudio match in Match history.
CPU.TEAM_MAX = 5;
CPU.teams = () => { try { return JSON.parse(localStorage.getItem('dr-saved-teams') || '[]'); } catch { return []; } };
CPU.setTeams = list => { localStorage.setItem('dr-saved-teams', JSON.stringify(list.slice(0, CPU.TEAM_MAX))); };
// your team right now: the drafted Pokémon, your builds for them, and the rules
CPU.teamSnapshot = () => {
	const team = LOCAL.state.players[0].team;
	let sets = null;
	try { sets = BUILD && BUILD.seat === 0 && BUILD.team.length === team.length ? BUILD.sets : loadSets(0, team); } catch (e) { sets = null; }
	const keep = ['mode', 'rounds', 'format', 'monOptions', 'increment', 'maxOptions', 'abilityOptions', 'shinyOdds', 'battleTimer', 'freeAbilities', 'showOptions', 'showPicks', 'showAbilityOptions', 'showAbilityPicks', 'legendary', 'mythical', 'ultraBeasts', 'paradox', 'megas', 'gmax'];
	const rules = {};
	for (const k of keep) if (LOCAL.state.settings[k] !== undefined) rules[k] = LOCAL.state.settings[k];
	return { rules, entries: JSON.parse(JSON.stringify(team)), sets: sets ? JSON.parse(JSON.stringify(sets)) : null };
};
CPU.teamSummary = t => {
	const mode = (DraftEngine.MODES[t.rules.mode] || 'Draft').replace(/ Draft$/, '');
	return `${mode} · ${t.entries.length} Pokémon · ${t.rules.format === 'doubles' ? 'Doubles' : 'Singles'}`;
};
CPU.teamSprites = t => t.entries.map(e => sprite({ s: e.final.s, shiny: !!e.final.shiny }, 'stsprite')).join('');
CPU.modal = (html, cls = '') => {
	const box = document.createElement('div');
	box.className = 'modal ' + cls;
	box.innerHTML = `<div class="panel modal-card stcard">${html}</div>`;
	box.onclick = ev => { if (ev.target === box) box.remove(); };
	document.body.appendChild(box);
	return box;
};
// "Save team": name it; with 5 saved already, pick one to replace
CPU.saveTeamDialog = snap => {
	const list = CPU.teams();
	const def = snap.entries.slice(0, 3).map(e => e.final.n.split('-')[0]).join(', ') + (snap.entries.length > 3 ? '…' : '');
	const full = list.length >= CPU.TEAM_MAX;
	const box = CPU.modal(`<h2>Save team</h2>
		<div class="stteam">${CPU.teamSprites(snap)}</div>
		<div class="note">${esc(CPU.teamSummary(snap))}${snap.sets ? '' : ' · builds not found: you\'ll build it again'}</div>
		<label class="sub" style="display:block;margin-top:10px">Name<br><input id="stName" maxlength="30" value="${esc(def)}" style="width:100%"></label>
		${full ? `<div class="sub" style="margin-top:10px">You have ${CPU.TEAM_MAX} saved teams. Pick one to replace:</div>
			<div class="stlist">${list.map(t => `<label class="strow"><input type="radio" name="stRep" value="${esc(t.id)}"> <b>${esc(t.name)}</b> <span class="note">${esc(CPU.teamSummary(t))}</span></label>`).join('')}</div>` : ''}
		<div class="seat-row" style="margin-top:12px"><button class="primary" id="stSave">Save</button><button id="stCancel">Cancel</button></div>`);
	box.querySelector('#stCancel').onclick = () => box.remove();
	box.querySelector('#stSave').onclick = () => {
		const name = box.querySelector('#stName').value.trim() || def;
		let teams = CPU.teams();
		if (teams.length >= CPU.TEAM_MAX) {
			const rep = box.querySelector('input[name="stRep"]:checked');
			if (!rep) { toast('Pick a team to replace.'); return; }
			teams = teams.filter(t => t.id !== rep.value);
		}
		teams.unshift({ id: Date.now().toString(36), name, saved: Date.now(), ...snap });
		CPU.setTeams(teams);
		box.remove();
		toast(`💾 Saved "${name}". Play it from the main menu: "My saved teams".`);
		if (typeof MODE !== 'undefined' && MODE === 'menu') render();
	};
};
// the saved teams list: play one vs Claudio (choose the difficulty), rename or delete
CPU.teamsDialog = () => {
	const list = CPU.teams();
	let lvl = CPU.level;
	const box = CPU.modal('', 'stmodal');
	const draw = () => {
		const teams = CPU.teams();
		box.querySelector('.stcard').innerHTML = `<h2>My saved teams</h2>
			<div class="sub">Play Claudio again with a team you saved. Same rules as when you drafted it; he drafts a fresh team. Only the difficulty changes.</div>
			<div class="seat-row" style="margin:10px 0 4px">${CPU.LEVELS.map(l => `<button class="chip ${lvl === l ? 'on primary' : ''}" data-stlvl="${l}" aria-pressed="${lvl === l}">${l[0].toUpperCase() + l.slice(1)}</button>`).join('')}</div>
			${teams.length ? teams.map(t => `<div class="stitem">
				<div class="stteam">${CPU.teamSprites(t)}</div>
				<div class="stmeta"><b>${esc(t.name)}</b><span class="note">${esc(CPU.teamSummary(t))} · saved ${new Date(t.saved).toLocaleDateString()}</span></div>
				<div class="stbtns"><button class="primary" data-stplay="${esc(t.id)}">Play</button><button data-stren="${esc(t.id)}" title="Rename">✏️</button><button data-stdel="${esc(t.id)}" title="Delete">🗑️</button></div>
			</div>`).join('') : '<div class="sub center" style="padding:16px">No saved teams yet. After a match vs Claudio, open Match history and press 💾 Save team.</div>'}
			<div class="note">${teams.length}/${CPU.TEAM_MAX} saved.</div>
			<div class="center" style="margin-top:8px"><button id="stClose">Close</button></div>`;
		const q = sel => box.querySelectorAll(sel);
		box.querySelector('#stClose').onclick = () => box.remove();
		q('[data-stlvl]').forEach(b => b.onclick = () => { lvl = b.dataset.stlvl; draw(); });
		q('[data-stdel]').forEach(b => b.onclick = () => { const t = CPU.teams().find(x => x.id === b.dataset.stdel); if (t && confirm(`Delete "${t.name}"?`)) { CPU.setTeams(CPU.teams().filter(x => x.id !== t.id)); draw(); if (MODE === 'menu') render(); } });
		q('[data-stren]').forEach(b => b.onclick = () => { const teams = CPU.teams(), t = teams.find(x => x.id === b.dataset.stren); const n = t && prompt('Team name', t.name); if (n && n.trim()) { t.name = n.trim().slice(0, 30); CPU.setTeams(teams); draw(); } });
		q('[data-stplay]').forEach(b => b.onclick = async () => {
			const t = CPU.teams().find(x => x.id === b.dataset.stplay);
			const name = (typeof ACCOUNT !== 'undefined' && ACCOUNT.profile && ACCOUNT.profile.name) || ((document.getElementById('menuName') || {}).value || '').trim();
			if (!name) { toast('Type your name on the main menu first.'); return; }
			if (!t) return;
			if (CPU.saved() && !confirm('Start a new match vs Claudio? Your unfinished one will be abandoned.')) return;
			box.remove();
			CPU.setLevel(lvl);
			try { await CPU.startWithTeam(name, t); } catch (e) { toast(String(e.message || e)); }
		});
	};
	draw();
};
CPU.startWithTeam = async (name, t) => {
	await CPU.start(name);
	LOCAL.act('settings', { settings: t.rules }, 0);
	// your builds go where the builder looks for them (this draft's slots)
	if (t.sets) {
		let saved = {};
		try { saved = JSON.parse(localStorage.getItem('dr-builds') || '{}'); } catch {}
		t.entries.forEach((e, i) => { if (t.sets[i]) saved[`${name}|${i}|${e.final.n}`] = t.sets[i]; });
		try { localStorage.setItem('dr-builds', JSON.stringify(saved)); } catch {}
	}
	LOCAL.act('startWithTeam', { team: t.entries }, 0);
	localRefresh();
	CPU.say('draftStart', {}, true);
};
