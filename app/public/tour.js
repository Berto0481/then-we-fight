// 🏆 Tournaments: an 8-player single-elimination bracket (quarterfinals, semifinals, the final and a match for 3rd).
// Anyone creates one (one at a time each): a mode (or a random mode each round), Singles or Doubles, and how strong
// the bots are. Players join for a 200 BP buy-in (back if it's cancelled before it starts) and the creator starts it
// whenever they like; empty seats go to bots: trainers picked at random (no repeats, none of the players' own, no
// trainers made for one player), playing with Claudio's brain at the chosen level, silent. Players are spread out
// so they meet as late as possible (two players: opposite halves, only the final).
// Bo3 every round, Bo5 the final (8 drafted then, so two bans still leave 6). A match must be finished within 24 hours
// of opening, or it's lost (the one ahead in games wins it; level, the one who showed up; nobody: both are out).
// Bot-vs-bot matches are played in a hidden copy of the site (tour-sim.js) by a player's page, and their results only
// show once that round's players have finished their own matches.
// Prizes (BP, and free packs to open on any set) are paid by each player's own page, once.
//   tournaments/{id} = { creator, creatorName, mode ('random' too), format, level, status: open|running|done|cancelled,
//     created, started, ended, entrants: [{ uid, name, trainer }], slots: [8 × { h: 1|0, uid?, name, trainer }],
//     rm: { round: mode }, m: { q0..q3, s0, s1, f, t: match }, places: { uid: place } }
//   match = { a, b (slot index, -1 = nobody, null = not known yet), w, l, sc: [a, b], st: wait|open|live|done,
//     op, dl (opened, deadline), rd: { uid: time } (showed up), code, host (the room, between two players), need,
//     sim: { by, at } (a bot-vs-bot match being played), wo (a walkover), why ('time')
//   tournaments/{id}/replays/{key} = { games: [{ w, log }] } (bot-vs-bot matches)
'use strict';
const TOUR = { list: [], loaded: false, cur: null, view: { tab: 'now', id: null }, busy: false };
// what it costs and pays scales with the bots' level (Dec 27 2026): a tournament pays about what the same matches vs
// Claudio would for the same record, plus a prize on top that grows the further you go (an early exit costs a little).
//   buy-in: Easy 100, Normal 200, Hard 300, Expert 400
//   prizes: the buy-in × 5 (1st), 2 (2nd), 1.25 (3rd), 0.75 (4th), 0.6 (out in the quarterfinals); free packs by level
//   each match also pays: vs a bot, Claudio's pay at that level (no free pack, no streaks: those stay
//   Claudio's); vs a player, the full friend-match pay; and the day's first-match bonus, like any match
TOUR.BUYINS = { easy: 100, normal: 200, hard: 300, expert: 400 };
TOUR.MULT = { 1: 5, 2: 2, 3: 1.25, 4: 0.75, 5: 0.6 };
TOUR.PACKS = { easy: { 1: 1 }, normal: { 1: 2, 2: 1 }, hard: { 1: 3, 2: 2, 3: 1 }, expert: { 1: 4, 2: 3, 3: 2 } };
TOUR.buyin = t => TOUR.BUYINS[t && t.level] || 200;
TOUR.prize = (t, place) => place ? [Math.round(TOUR.buyin(t) * (TOUR.MULT[place] || 0)), (TOUR.PACKS[t.level] || {})[place] || 0] : [0, 0];
TOUR.DAY = 24 * 3600e3;
// place → [BP, packs]; 5 = out in the quarterfinals
TOUR.ROUNDS = [['q0', 'q1', 'q2', 'q3'], ['s0', 's1'], ['f', 't']];
TOUR.FEED = { s0: ['q0', 'q1', 'w'], s1: ['q2', 'q3', 'w'], f: ['s0', 's1', 'w'], t: ['s0', 's1', 'l'] };
TOUR.PAIRS = { q0: [0, 1], q1: [2, 3], q2: [4, 5], q3: [6, 7] };
TOUR.SPREAD = [0, 4, 2, 6, 1, 5, 3, 7]; // where players go, in order: as far apart as the bracket allows
TOUR.KEY_NAME = { q0: 'Quarterfinal 1', q1: 'Quarterfinal 2', q2: 'Quarterfinal 3', q3: 'Quarterfinal 4', s0: 'Semifinal 1', s1: 'Semifinal 2', f: 'Final', t: 'Match for 3rd' };
TOUR.LEVELS = [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard'], ['expert', 'Expert']];
TOUR.PLAY_MODES = ['innate', 'standard', 'legendary', 'mega', 'generations', 'fusion', 'megastone'];
TOUR.roundOf = k => k[0] === 'q' ? 0 : k[0] === 's' ? 1 : 2;
TOUR.on = () => typeof GROUP !== 'undefined' && GROUP.on() && !(typeof TSIM !== 'undefined' && TSIM.on());
TOUR.me = () => ACCOUNT.profile && ACCOUNT.profile.uid;
TOUR.col = () => ACCOUNT.db.collection('tournaments');
TOUR.esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
TOUR.modeName = m => m === 'random' ? 'Random each round' : (typeof DraftEngine !== 'undefined' && DraftEngine.MODES && DraftEngine.MODES[m]) || m;
TOUR.levelName = l => (TOUR.LEVELS.find(x => x[0] === l) || [l, l])[1];
TOUR.get = id => TOUR.list.find(t => t.id === id);
TOUR.shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// ---------- the bracket's rules (pure: change t, say whether anything changed) ----------
TOUR.isBot = (t, s) => s >= 0 && t.slots[s] && !t.slots[s].h;
TOUR.isHuman = (t, s) => s >= 0 && t.slots[s] && !!t.slots[s].h;
TOUR.blank = () => ({ a: null, b: null, w: null, l: null, sc: [0, 0], st: 'wait', op: 0, dl: 0, rd: {}, code: '', host: '', need: 2, sim: null, wo: false, why: '' });
TOUR.settle = (t, now = Date.now()) => {
	if (t.status !== 'running') return false;
	let ch = false;
	const M = t.m;
	TOUR.ROUNDS.forEach((keys, r) => keys.forEach(k => {
		const m = M[k];
		// who plays: from the matches before
		if (r > 0) {
			const [x, y, which] = TOUR.FEED[k];
			if (m.a === null && M[x].st === 'done') { m.a = which === 'w' ? M[x].w : M[x].l; ch = true; }
			if (m.b === null && M[y].st === 'done') { m.b = which === 'w' ? M[y].w : M[y].l; ch = true; }
		}
		if (m.st === 'wait' && m.a !== null && m.b !== null) {
			ch = true;
			if (m.a < 0 || m.b < 0) { // nobody on one side (or either): a walkover
				m.st = 'done'; m.wo = true; m.w = m.a >= 0 ? m.a : m.b >= 0 ? m.b : -1; m.l = m.w === m.a ? m.b : m.w === m.b ? m.a : -1; m.done = now;
			} else {
				if (!t.rm[r]) t.rm[r] = t.mode === 'random' ? TOUR.PLAY_MODES[Math.floor(Math.random() * TOUR.PLAY_MODES.length)] : t.mode;
				m.st = 'open'; m.op = now; m.dl = now + TOUR.DAY; m.need = k === 'f' ? 3 : 2;
			}
		}
		// 24 hours to finish a match with a player in it
		if ((m.st === 'open' || m.st === 'live') && now > m.dl && (TOUR.isHuman(t, m.a) || TOUR.isHuman(t, m.b))) {
			let w;
			if (m.sc[0] !== m.sc[1]) w = m.sc[0] > m.sc[1] ? m.a : m.b; // ahead in games
			else if (TOUR.isBot(t, m.a) || TOUR.isBot(t, m.b)) w = TOUR.isBot(t, m.a) ? m.a : m.b; // the player didn't finish
			else {
				const ra = !!m.rd[t.slots[m.a].uid], rb = !!m.rd[t.slots[m.b].uid];
				w = ra && !rb ? m.a : rb && !ra ? m.b : -1; // the one who showed up; nobody: both are out
			}
			m.st = 'done'; m.w = w; m.l = w === m.a ? m.b : w === m.b ? m.a : -1; m.why = 'time'; m.done = now;
			ch = true;
		}
	}));
	if (M.f.st === 'done' && M.t.st === 'done') {
		t.status = 'done'; t.ended = now; t.places = {};
		const put = (s, p) => { if (TOUR.isHuman(t, s) && !t.places[t.slots[s].uid]) t.places[t.slots[s].uid] = p; };
		put(M.f.w, 1); put(M.f.l, 2); put(M.t.w, 3); put(M.t.l, 4);
		for (const k of TOUR.ROUNDS[0]) put(M[k].l, 5);
		ch = true;
	}
	return ch;
};
// a bot-vs-bot result shows once every player's match in that round is over
TOUR.hidden = (t, k) => {
	const m = t.m[k];
	if (!(TOUR.isBot(t, m.a) && TOUR.isBot(t, m.b)) || t.status === 'done') return false;
	const r = TOUR.roundOf(k);
	return TOUR.ROUNDS[r].some(x => { const n = t.m[x]; return (TOUR.isHuman(t, n.a) || TOUR.isHuman(t, n.b)) && n.st !== 'done'; });
};
// the slot shown in a match (a hidden result's winner stays unknown until it's revealed)
TOUR.shownSlot = (t, k, side) => {
	const m = t.m[k], s = m[side];
	if (s === null || TOUR.roundOf(k) === 0) return s;
	const from = TOUR.FEED[k][side === 'a' ? 0 : 1];
	return TOUR.hidden(t, from) ? null : s;
};
// seats: players spread out, bots in the rest (random trainers, no repeats, none of the players' own, no one-player trainers)
TOUR.seat = t => {
	const humans = TOUR.shuffle(t.entrants), slots = new Array(8).fill(null);
	humans.forEach((h, i) => { slots[TOUR.SPREAD[i]] = { h: 1, uid: h.uid, name: h.name, trainer: h.trainer || '' }; });
	const taken = new Set(humans.map(h => h.trainer).filter(Boolean));
	const names = new Set(humans.map(h => h.name.toLowerCase()));
	const pool = TOUR.shuffle((typeof TRAINERS !== 'undefined' ? TRAINERS : []).filter(x => !taken.has(x)));
	for (let s = 0; s < 8; s++) if (!slots[s]) {
		let tr = pool.shift();
		while (tr && names.has(trainerName(tr).toLowerCase())) tr = pool.shift();
		slots[s] = { h: 0, name: tr ? trainerName(tr) : `Trainer ${s + 1}`, trainer: tr || '' };
		names.add(slots[s].name.toLowerCase());
	}
	t.slots = slots;
	t.m = {};
	for (const keys of TOUR.ROUNDS) for (const k of keys) t.m[k] = TOUR.blank();
	for (const [k, [a, b]] of Object.entries(TOUR.PAIRS)) { t.m[k].a = a; t.m[k].b = b; }
	t.rm = {};
	return t;
};

// ---------- loading ----------
TOUR.watch = () => {
	if (!TOUR.on() || TOUR.unsub || !ACCOUNT.db || typeof ACCOUNT.db.collection !== 'function') return;
	TOUR.unsub = () => {}; // (set first: the first snapshot can arrive before onSnapshot returns)
	try {
		TOUR.unsub = TOUR.col().orderBy('created', 'desc').limit(60).onSnapshot(snap => {
			TOUR.list = snap.docs.map(d => ({ ...CLEAN.tour(d.data()), id: d.id })); // every member's page writes these: scores as numbers
			TOUR.loaded = true;
			TOUR.changed();
		}, e => console.warn('tournaments', e.code || e));
	} catch (e) { console.warn('tournaments', e); }
};
TOUR.changed = () => {
	if (TOUR.box && TOUR.box.isConnected) TOUR.draw();
	if (typeof HOME !== 'undefined' && HOME.draw && typeof MODE !== 'undefined' && MODE === 'menu') setTimeout(() => HOME.draw(), 0);
	TOUR.tickSoon();
	TOUR.claimSoon();
};
// a change to one tournament, safely (everyone's page can move a bracket along)
TOUR.tx = (id, fn) => ACCOUNT.db.runTransaction(async tr => {
	const ref = TOUR.col().doc(id), snap = await tr.get(ref);
	if (!snap.exists) throw new Error('This tournament is gone.');
	const t = snap.data();
	const r = fn(t);
	if (r === false) return false;
	tr.set(ref, t);
	return t;
});

// ---------- creating, joining, starting ----------
TOUR.myTrainer = () => (typeof GROUP !== 'undefined' && GROUP.myTrainer && GROUP.myTrainer()) || (GROUP.lookOf(TOUR.me()) || {}).trainer || '';
TOUR.mineOpen = () => TOUR.list.find(t => t.creator === TOUR.me() && (t.status === 'open' || t.status === 'running'));
TOUR.create = async ({ mode, format, level }) => {
	if (TOUR.mineOpen()) return toast('You already have a tournament going: finish or cancel it first.');
	const doc = { creator: TOUR.me(), creatorName: ACCOUNT.profile.name, mode, format, level, status: 'open', created: Date.now(), started: 0, ended: 0,
		entrants: [], slots: [], rm: {}, m: {}, places: {} };
	const ref = await TOUR.col().add(doc);
	TOUR.view = { tab: 'now', id: ref.id };
	await TOUR.join(ref.id, doc);
};
TOUR.paid = id => !!(TCG.st && (TCG.st.tourPaid || []).includes(id));
TOUR.settled = id => !!(TCG.st && (TCG.st.tourGot || []).includes(id));
TOUR.join = async (id, known) => {
	if (!TCG.st) await TCG.load();
	if (!TCG.st) return toast("Couldn't load your Battle Points. Try again.");
	const t = known || TOUR.get(id);
	if (!t || t.status !== 'open') return toast('This tournament has already started.');
	if ((t.entrants || []).some(e => e.uid === TOUR.me())) return;
	const cost = TOUR.buyin(t);
	if ((TCG.st.bp || 0) < cost) return toast(`You need ${cost} BP to join (you have ${TCG.st.bp || 0}).`);
	const ok = await TCG.apply({ why: 'Tournament buy-in', inc: { bp: -cost, spentTour: cost }, set: { tourPaid: [id, ...(TCG.st.tourPaid || [])].slice(0, 60) } });
	if (!ok) return;
	try {
		const r = await TOUR.tx(id, d => {
			if (d.status !== 'open' || d.entrants.length >= 8 || d.entrants.some(e => e.uid === TOUR.me())) return false;
			d.entrants.push({ uid: TOUR.me(), name: ACCOUNT.profile.name, trainer: TOUR.myTrainer() });
		});
		if (r === false) throw new Error('full or started');
		toast(`🏆 You're in! ${cost} BP buy-in paid.`);
	} catch (e) {
		console.warn('tour join', e);
		await TOUR.refund(id, "Couldn't join the tournament", false, cost);
		toast("Couldn't join (it may be full or already started). Your BP is back.");
	}
};
// the buy-in back. Cancelled: that tournament is settled for you. Left it: not (you can join it again and win it).
TOUR.refund = (id, why, settled = true, amount = TOUR.buyin(TOUR.get(id))) => TCG.apply({ why: why || 'Tournament buy-in back', inc: { bp: amount, spentTour: -amount },
	set: { tourPaid: (TCG.st.tourPaid || []).filter(x => x !== id), ...(settled ? { tourGot: [id, ...(TCG.st.tourGot || [])].slice(0, 80) } : {}) } });
TOUR.leave = async id => {
	const r = await TOUR.tx(id, d => {
		if (d.status !== 'open' || !d.entrants.some(e => e.uid === TOUR.me())) return false;
		d.entrants = d.entrants.filter(e => e.uid !== TOUR.me());
	}).catch(e => { toast(e.message || "Couldn't leave."); return false; });
	if (r !== false && TOUR.paid(id)) { await TOUR.refund(id, 'Left a tournament: buy-in back', false); toast(`You left the tournament. ${TOUR.buyin(TOUR.get(id))} BP back.`); }
};
TOUR.cancel = async id => {
	if (!confirm('Cancel this tournament? Everyone who joined gets their buy-in back.')) return;
	await TOUR.tx(id, d => { if (d.status !== 'open' || d.creator !== TOUR.me()) return false; d.status = 'cancelled'; d.ended = Date.now(); }).catch(e => toast(e.message || "Couldn't cancel."));
};
TOUR.start = async id => {
	const t = TOUR.get(id);
	if (!t || !t.entrants.length) return toast('Nobody has joined yet.');
	const left = 8 - t.entrants.length;
	if (!confirm(`Start the tournament now? ${left ? `${left} empty seat${left > 1 ? 's go' : ' goes'} to bot trainers at ${TOUR.levelName(t.level)}.` : 'All 8 seats are players.'}`)) return;
	await TOUR.tx(id, d => {
		if (d.status !== 'open' || d.creator !== TOUR.me()) return false;
		TOUR.seat(d);
		d.status = 'running'; d.started = Date.now();
		TOUR.settle(d);
	}).catch(e => toast(e.message || "Couldn't start."));
};

// ---------- moving brackets along: deadlines, walkovers, bot-vs-bot matches ----------
TOUR.tickSoon = () => { clearTimeout(TOUR.tickT); TOUR.tickT = setTimeout(TOUR.tick, 1500); };
TOUR.tick = async () => {
	if (!TOUR.on()) return;
	const now = Date.now();
	for (const t of TOUR.list) {
		if (t.status !== 'running') continue;
		const copy = JSON.parse(JSON.stringify(t));
		if (TOUR.settle(copy, now)) await TOUR.tx(t.id, d => TOUR.settle(d, now) ? undefined : false).catch(e => console.warn('tour settle', e.message || e));
	}
	TOUR.simNext();
};
setInterval(() => { if (TOUR.list.some(t => t.status === 'running')) TOUR.tick(); }, 60e3);
// bot-vs-bot matches: played by the page of someone in the tournament, one at a time
TOUR.SIM_STALE = 15 * 60e3;
TOUR.simNext = async () => {
	if (TOUR.simming || !TOUR.on()) return;
	const now = Date.now();
	for (const t of TOUR.list) {
		if (t.status !== 'running' || !t.entrants.some(e => e.uid === TOUR.me())) continue;
		const k = Object.keys(t.m).find(k => { const m = t.m[k]; return m.st === 'open' && TOUR.isBot(t, m.a) && TOUR.isBot(t, m.b) && (!m.sim || now - m.sim.at > TOUR.SIM_STALE); });
		if (!k) continue;
		const claimed = await TOUR.tx(t.id, d => { const m = d.m[k]; if (m.st !== 'open' || (m.sim && Date.now() - m.sim.at < TOUR.SIM_STALE)) return false; m.sim = { by: TOUR.me(), at: Date.now() }; }).catch(() => false);
		if (!claimed) continue;
		TOUR.simming = true;
		try {
			const m = t.m[k], A = t.slots[m.a], Bb = t.slots[m.b];
			const r = await TOUR.simRun({ mode: t.rm[TOUR.roundOf(k)] || t.mode, format: t.format, rounds: k === 'f' ? 8 : 7, need: k === 'f' ? 3 : 2, level: t.level,
				names: [A.name, Bb.name], trainers: [A.trainer, Bb.trainer] });
			await TOUR.col().doc(t.id).collection('replays').doc(k).set({ games: r.games.map(g => ({ w: g.w, log: g.log.join('\n').slice(0, 300000) })), at: Date.now() }).catch(e => console.warn('tour replay', e.code || e));
			await TOUR.tx(t.id, d => {
				const n = d.m[k];
				if (n.st === 'done') return false;
				n.st = 'done'; n.w = r.w === 0 ? n.a : n.b; n.l = r.w === 0 ? n.b : n.a; n.sc = r.sc; n.done = Date.now(); n.replay = true;
				TOUR.settle(d);
			});
		} catch (e) {
			console.warn('tour sim', e);
			await TOUR.tx(t.id, d => { d.m[k].sim = null; }).catch(() => {});
		} finally { TOUR.simming = false; }
		return TOUR.simNext();
	}
};
// the hidden copy of the site that plays bot-vs-bot matches
TOUR.simFrame = () => {
	if (TOUR.frame && TOUR.frame.isConnected) return TOUR.frameReady;
	const f = document.createElement('iframe');
	f.style.cssText = 'position:fixed;width:10px;height:10px;left:-50px;top:-50px;opacity:0;pointer-events:none;border:0';
	f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1;
	f.src = `index.html?tsim=1&v=${Date.now()}`;
	document.body.appendChild(f);
	TOUR.frame = f;
	TOUR.frameReady = new Promise((res, rej) => {
		const t0 = Date.now();
		const wait = () => { try { if (f.contentWindow && f.contentWindow.TSIM && f.contentWindow.TSIM_READY) return res(f.contentWindow); } catch (e) { return rej(e); } if (Date.now() - t0 > 60e3) return rej(new Error('the match player did not load')); setTimeout(wait, 300); };
		wait();
	});
	return TOUR.frameReady;
};
TOUR.simRun = async opt => { const w = await TOUR.simFrame(); return JSON.parse(JSON.stringify(await w.TSIM.run(opt))); }; // a plain copy: Firestore refuses objects made in another page (the hidden copy)

// ---------- prizes and refunds (each player's own page, once) ----------
TOUR.claimSoon = () => { clearTimeout(TOUR.claimT); TOUR.claimT = setTimeout(TOUR.claim, 2000); };
TOUR.claim = async () => {
	if (!TOUR.on() || TOUR.claiming || typeof TCG === 'undefined') return;
	if (!TCG.st) await TCG.load();
	if (!TCG.st) return; // (on the preview, the admin's test collection gets them too)
	TOUR.claiming = true;
	try {
		for (const t of TOUR.list) if (t.status === 'running' || t.status === 'done') await TOUR.payMatches(t);
		for (const t of TOUR.list) {
			if (TOUR.settled(t.id)) continue;
			if (t.status === 'cancelled' && TOUR.paid(t.id)) { await TOUR.refund(t.id, 'Tournament cancelled: buy-in back'); toast(`🏆 A tournament was cancelled: ${TOUR.buyin(t)} BP back.`); continue; }
			if (t.status !== 'done' || !TOUR.paid(t.id)) continue;
			const place = t.places && t.places[TOUR.me()];
			const [bp, packs] = TOUR.prize(t, place);
			const why = place ? `Tournament: ${TOUR.placeName(place)}` : 'Tournament';
			await TCG.apply({ why, inc: { ...(bp ? { bp, earnTour: bp } : {}), ...TCG.packsInc(packs) }, set: { tourGot: [t.id, ...(TCG.st.tourGot || [])].slice(0, 80) } },
				bp ? `🏆 ${TOUR.placeName(place)}! +${bp} BP${packs ? ` and ${packs} free pack${packs > 1 ? 's' : ''}` : ''}` : null);
		}
	} catch (e) { console.warn('tour claim', e); }
	finally { TOUR.claiming = false; }
};
// each of your finished matches pays once (not walkovers, nor a match lost because time ran out without playing it)
TOUR.matchPay = (t, m, won) => {
	const opp = won ? m.l : m.w;
	if (TOUR.isHuman(t, opp)) return won ? TCG.WIN : TCG.LOSS; // vs a player: the friend-match pay
	const [w, l] = TCG.CPU[t.level] || TCG.CPU.normal;
	return won ? w : l; // vs a bot: Claudio's pay (his free pack and streaks stay his)
};
TOUR.payMatches = async t => {
	const me = TOUR.me(), got = new Set(TCG.st.tourMatches || []);
	for (const k of Object.keys(t.m)) {
		const m = t.m[k], key = `${t.id}:${k}`;
		if (m.st !== 'done' || m.wo || got.has(key) || m.w < 0 && m.l < 0) continue;
		const mine = [m.a, m.b].find(s => TOUR.isHuman(t, s) && t.slots[s].uid === me);
		if (mine === undefined) continue;
		if (m.why === 'time' && !(m.sc[0] + m.sc[1])) { await TCG.apply({ set: { tourMatches: [key, ...(TCG.st.tourMatches || [])].slice(0, 200) } }); got.add(key); continue; } // not played
		const won = m.w === mine, bp0 = TOUR.matchPay(t, m, won);
		const today = tcgToday(), bonus = TCG.st.bonusDay !== today;
		const bp = bp0 + (bonus ? TCG.DAILY_BONUS : 0);
		const why = `Tournament ${TOUR.KEY_NAME[k].toLowerCase()}: ${won ? 'win' : 'match played'}${bonus ? ' + first match today' : ''}`;
		await TCG.apply({ why, inc: { bp, earnTour: bp0, ...(bonus ? { earnBonus: TCG.DAILY_BONUS } : {}) }, set: { tourMatches: [key, ...(TCG.st.tourMatches || [])].slice(0, 200), ...(bonus ? { bonusDay: today } : {}) } },
			`🃏 +${bp} Battle Points (${why})`);
		got.add(key);
	}
};
TOUR.placeName = p => ({ 1: 'Champion', 2: '2nd place', 3: '3rd place', 4: '4th place', 5: 'Quarterfinals' })[p] || '';

// ---------- playing your match ----------
TOUR.CUR = 'dr-tour-cur';
TOUR.mySlot = (t, m) => [m.a, m.b].find(s => TOUR.isHuman(t, s) && t.slots[s].uid === TOUR.me());
TOUR.myMatch = t => {
	if (!t || t.status !== 'running') return null;
	for (const keys of TOUR.ROUNDS) for (const k of keys) { const m = t.m[k]; if ((m.st === 'open' || m.st === 'live') && TOUR.mySlot(t, m) !== undefined) return k; }
	return null;
};
TOUR.settingsFor = c => ({ mode: c.mode, format: c.format, rounds: c.rounds, bestOf: c.need === 3 ? 5 : 3, shinyOdds: S.settings ? S.settings.shinyOdds : undefined });
TOUR.play = async (id, k) => {
	const t = TOUR.get(id), m = t && t.m[k];
	if (!m || !(m.st === 'open' || m.st === 'live')) return toast('This match is over.');
	const me = TOUR.mySlot(t, m);
	if (me === undefined) return;
	const opp = me === m.a ? m.b : m.a, O = t.slots[opp];
	const c = { id, k, me, opp, need: m.need, rounds: m.need === 3 ? 8 : 7, mode: t.rm[TOUR.roundOf(k)] || t.mode, format: t.format, level: t.level,
		bot: O.h ? null : { name: O.name, trainer: O.trainer }, oppName: O.name, title: TOUR.KEY_NAME[k] };
	if (!c.bot && !m.code && me !== m.a) return toast(`${O.name} opens the match room: you'll see "Join" here once they have.`);
	const sv = TOUR.saved();
	if (c.bot && sv && sv.c.id === id && sv.c.k === k) return TOUR.resumeMatch(); // already started: carry on where you left it
	await TOUR.tx(id, d => { const n = d.m[k]; if (n.st === 'done') return false; n.rd[TOUR.me()] = Date.now(); if (c.bot) n.st = 'live'; }).catch(e => console.warn('tour ready', e));
	if (TOUR.box) { TOUR.box.remove(); TOUR.box = null; }
	TOUR.begin(c);
	const name = ACCOUNT.profile.name;
	if (c.bot) {
		await CPU.start(name);
		LOCAL.act('settings', { settings: TOUR.settingsFor(c) }, 0); localRefresh();
	} else if (me === m.a) {
		const hs = TOUR.hostSaved();
		if (hs && hs.c.id === id && hs.c.k === k) { TOUR.begin({ ...c, code: hs.saved.code }); return startHosting(name, hs.saved.code, hs.saved.state); } // your room for it: same code, as you left it
		await startHosting(name);
		LOCAL.act('settings', { settings: TOUR.settingsFor(c) }, 0); hostSync && hostSync();
		TOUR.cur.code = NET.code; TOUR.begin(TOUR.cur);
		await TOUR.tx(id, d => { const n = d.m[k]; if (n.st === 'done') return false; n.code = NET.code; n.host = TOUR.me(); }).catch(e => console.warn('tour code', e));
	} else {
		TOUR.cur.code = m.code; TOUR.begin(TOUR.cur);
		await joinRoom(name, m.code);
	}
};
// a tournament match on this page: Claudio becomes the bot trainer (quiet, under its name and sprite). Its save
// (CPU.TOUR_SAVE) is separate from your match vs Claudio, so both can be left unfinished.
TOUR.begin = c => {
	TOUR.cur = c;
	try { localStorage.setItem(TOUR.CUR, JSON.stringify(c)); } catch {}
	if (c.bot) {
		if (!TOUR.cpuSave) TOUR.cpuSave = { name: CPU.name, level: CPU.level };
		CPU.name = c.bot.name; CPU.level = c.level;
	}
};
// off this page (left or paused): the match's save and its details stay, to continue it later
TOUR.end = () => {
	if (!TOUR.cur) return;
	TOUR.cur = null;
	if (TOUR.cpuSave) { CPU.name = TOUR.cpuSave.name; CPU.level = TOUR.cpuSave.level; TOUR.cpuSave = null; }
};
// the match is over (or its result is in): nothing to continue
TOUR.finish = () => {
	try { localStorage.removeItem(TOUR.CUR); localStorage.removeItem(CPU.TOUR_SAVE); localStorage.removeItem('dr-tour-host'); } catch {}
	if (CPU.cloudOn() && CPU.cs.tour.cloud) { CPU.cs.tour.cloud = null; CPU.cloudRef('tour').delete().catch(() => {}); } // and the account's copy
};
// an unfinished tournament match vs a bot on this browser, still open in its tournament
TOUR.saved = () => {
	let c = null;
	try { c = JSON.parse(localStorage.getItem(TOUR.CUR) || 'null'); } catch {}
	const s = typeof CPU !== 'undefined' && CPU.saved ? CPU.saved('tour') : null;
	if (s && s.tour && (!c || s.at > (c.at || 0))) c = s.tour; // started on another device: its details came with the save
	if (!c || !c.bot || !s) return null;
	const t = TOUR.get(c.id), m = t && t.m[c.k];
	if (TOUR.loaded && (!m || m.st === 'done' || t.status !== 'running')) { TOUR.finish(); return null; } // finished or timed out meanwhile
	return { c, s };
};
// your room for a tournament match between players (you're its host), left unfinished on this browser
TOUR.hostSaved = () => {
	let saved = null;
	try { saved = JSON.parse(localStorage.getItem('dr-tour-host') || 'null'); } catch {}
	const c = saved && saved.tour;
	if (!c || !saved.code) return null;
	const t = TOUR.get(c.id), m = t && t.m[c.k];
	if (TOUR.loaded && (!m || m.st === 'done' || t.status !== 'running')) { try { localStorage.removeItem('dr-tour-host'); } catch {} return null; }
	return { c, saved };
};
// after a refresh, the joining player rejoins the tournament match (its fixed rules) and not an ordinary room
TOUR.rejoinGuest = code => {
	let c = null;
	try { c = JSON.parse(localStorage.getItem(TOUR.CUR) || 'null'); } catch {}
	if (c && !c.bot && c.code && c.code.toUpperCase() === String(code).toUpperCase()) TOUR.begin(c);
};
// what the Tournaments section offers to continue: a match vs a bot, or your room for a match between players
TOUR.unfinished = () => { const b = TOUR.saved(); if (b) return { kind: 'bot', c: b.c }; const h = TOUR.hostSaved(); return h ? { kind: 'host', c: h.c } : null; };
TOUR.resumeMatch = async () => {
	const h = !TOUR.saved() && TOUR.hostSaved();
	if (h) {
		if (TOUR.box) { TOUR.box.remove(); TOUR.box = null; }
		TOUR.begin({ ...h.c, reported: false });
		return startHosting(ACCOUNT.profile.name, h.saved.code, h.saved.state);
	}
	const sv = TOUR.saved();
	if (!sv) return toast('That match is over.');
	if (TOUR.box) { TOUR.box.remove(); TOUR.box = null; }
	TOUR.begin({ ...sv.c, reported: false });
	await CPU.resume('tour');
};
TOUR.boot = () => {};
TOUR.botAvatar = () => TOUR.cur && TOUR.cur.bot && TOUR.cur.bot.trainer ? TOUR.cur.bot.trainer : null;
// the host's page (or yours, vs a bot) reports each game and the result
TOUR.report = (st) => {
	const c = TOUR.cur;
	if (!c || !st || c.reported) return;
	const mine = MODE === 'cpu' ? 0 : (typeof battleSeat === 'function' ? battleSeat() : 0);
	if (MODE !== 'cpu' && MODE !== 'host') return; // the host's page reports
	const scMine = st.score[mine], scOpp = st.score[1 - mine];
	const over = st.matchWinner === 0 || st.matchWinner === 1;
	if (over) c.reported = true;
	TOUR.tx(c.id, d => {
		const n = d.m[c.k];
		if (n.st === 'done') return false;
		n.sc = c.me === n.a ? [scMine, scOpp] : [scOpp, scMine];
		if (!over) { n.st = 'live'; return; }
		const iWon = st.matchWinner === mine;
		n.w = iWon ? c.me : c.opp; n.l = iWon ? c.opp : c.me; n.st = 'done'; n.done = Date.now();
		TOUR.settle(d);
	}).then(() => { if (over) TOUR.finish(); }).catch(e => { console.warn('tour report', e); c.reported = false; });
};
TOUR.left = () => { if (TOUR.cur) TOUR.end(); }; // leaving the match screen
// the draft setup screen during a tournament match: its rules are fixed
TOUR.lobbyHTML = seat => {
	const c = TOUR.cur, e = TOUR.esc, st = S.settings;
	const want = TOUR.settingsFor(c);
	const host = MODE === 'cpu' || MODE === 'host';
	if (host && (st.mode !== want.mode || st.format !== want.format || st.rounds !== want.rounds || (st.bestOf || 3) !== want.bestOf)) setTimeout(() => { act('settings', { settings: want }); }, 0);
	const both = S.players[0] && S.players[1];
	return `<h2>🏆 ${e(c.title)}</h2>
		<div class="panel tlobby"><div class="tlrow"><b>${e(TOUR.modeName(c.mode))}</b> · ${c.format === 'doubles' ? 'Doubles' : 'Singles'} · ${c.need === 3 ? 'Best of 5 (8 drafted)' : 'Best of 3'}</div>
		<div class="note">Against <b>${e(c.oppName)}</b>${c.bot ? ` (a bot at ${e(TOUR.levelName(c.level))})` : ''}. The tournament sets the rules.</div></div>
		<div class="center">${host ? `<button class="primary" id="startBtn" ${both ? '' : 'disabled'}>Start draft</button>` : ''}
		<div class="sub">${both ? (host ? '' : 'Waiting for the host to start the draft…') : 'Waiting for your opponent to join…'}</div>
		<button id="menuBtn" style="font-size:13px;padding:6px 12px">Back to menu</button></div>`;
};

// ---------- the leaderboard ----------
TOUR.board = () => {
	const rows = {};
	for (const t of TOUR.list) {
		if (t.status !== 'done') continue;
		for (const s of t.slots) if (s.h) rows[s.uid] = rows[s.uid] || { uid: s.uid, name: s.name, played: 0, won: 0, finals: 0, bp: 0, mw: 0, ml: 0 };
		for (const s of t.slots) if (s.h) { const r = rows[s.uid], p = t.places[s.uid]; r.played++; if (p === 1) r.won++; if (p <= 2) r.finals++; r.bp += TOUR.prize(t, p)[0] - TOUR.buyin(t); }
		for (const k of Object.keys(t.m)) {
			const m = t.m[k];
			if (m.st !== 'done' || m.wo || m.w < 0) continue;
			for (const s of [m.a, m.b]) if (TOUR.isHuman(t, s)) { const r = rows[t.slots[s].uid]; if (s === m.w) r.mw++; else r.ml++; }
		}
	}
	return Object.values(rows).sort((a, b) => b.won - a.won || b.finals - a.finals || b.bp - a.bp || b.mw - a.mw);
};

// ---------- the screens ----------
TOUR.open = (id) => {
	if (!TOUR.on()) return toast('Sign in to play tournaments.');
	TOUR.watch();
	if (id) TOUR.view = { tab: 'now', id };
	if (TOUR.box) TOUR.box.remove();
	const box = document.createElement('div');
	box.className = 'modal tourm';
	box.innerHTML = '<div class="panel modal-card tourcard" role="dialog" aria-label="Tournaments"></div>';
	box.onclick = e => { if (e.target === box) { box.remove(); TOUR.box = null; } };
	document.body.appendChild(box);
	TOUR.box = box;
	TOUR.draw();
	TOUR.tickSoon();
};
TOUR.countdown = ms => { if (ms <= 0) return 'time is up'; const h = Math.floor(ms / 3600e3), m = Math.floor(ms % 3600e3 / 60e3); return h ? `${h} h ${m} min left` : `${m} min left`; };
TOUR.slotHTML = (t, s, won) => {
	const e = TOUR.esc;
	if (s === null || s === undefined) return '<div class="tslot tq">?</div>';
	if (s < 0) return '<div class="tslot tnone">nobody</div>';
	const p = t.slots[s], me = p.h && p.uid === TOUR.me();
	const img = p.trainer && typeof trainerImg === 'function' ? `<img src="${e(trainerImg(p.trainer))}" alt="" loading="lazy" onerror="this.remove()">` : '';
	return `<div class="tslot ${p.h ? 'th' : 'tb'} ${me ? 'tme' : ''} ${won ? 'tw' : ''}">${img}<span>${e(p.name)}${p.h && typeof BADGES !== 'undefined' ? BADGES.titleHTML(p.uid, 'btitle small tslottitle') : ''}</span></div>`;
};
TOUR.matchHTML = (t, k) => {
	const m = t.m[k], hid = TOUR.hidden(t, k), e = TOUR.esc;
	const a = TOUR.shownSlot(t, k, 'a'), b = TOUR.shownSlot(t, k, 'b');
	const done = m.st === 'done' && !hid;
	let note = '';
	if (m.st === 'done' && hid) note = 'played · the result shows when this round\'s players finish';
	else if (done) note = m.wo ? 'walkover' : `${Number(m.sc[0]) || 0}–${Number(m.sc[1]) || 0}${m.why === 'time' ? ' · time ran out' : ''}${m.replay ? ` · <button class="linkish" data-treplay="${e(t.id)}|${k}">replays</button>` : ''}`;
	else if (m.st === 'open' || m.st === 'live') note = TOUR.isBot(t, m.a) && TOUR.isBot(t, m.b) ? 'being played' : `${m.st === 'live' ? `playing · ${Number(m.sc[0]) || 0}–${Number(m.sc[1]) || 0} · ` : ''}${TOUR.countdown(m.dl - Date.now())}`;
	return `<div class="tmatch ${k}"><div class="tmname">${e(TOUR.KEY_NAME[k])}${m.need === 3 ? ' · Bo5' : ''}</div>${TOUR.slotHTML(t, a, done && m.w === a)}${TOUR.slotHTML(t, b, done && m.w === b)}<div class="note">${note}</div></div>`;
};
TOUR.bracketHTML = t => `<div class="tbracket">
	<div class="tcol">${TOUR.ROUNDS[0].map(k => TOUR.matchHTML(t, k)).join('')}</div>
	<div class="tcol">${TOUR.ROUNDS[1].map(k => TOUR.matchHTML(t, k)).join('')}</div>
	<div class="tcol tfin">${TOUR.matchHTML(t, 'f')}${TOUR.matchHTML(t, 't')}</div></div>`;
TOUR.summaryLine = t => `${TOUR.esc(TOUR.modeName(t.mode))} · ${t.format === 'doubles' ? 'Doubles' : 'Singles'} · bots: ${TOUR.esc(TOUR.levelName(t.level))}`;
TOUR.detailHTML = t => {
	const e = TOUR.esc, me = TOUR.me(), inIt = (t.entrants || []).some(x => x.uid === me), mineT = t.creator === me;
	let body = `<div class="thead"><button class="linkish" data-tback="1">← All tournaments</button><h3>🏆 ${e(t.creatorName)}'s tournament</h3><div class="note">${TOUR.summaryLine(t)}</div></div>`;
	if (t.status === 'open') {
		body += `<div class="tinfo">Buy-in ${TOUR.buyin(t)} BP · ${t.entrants.length}/8 players. Empty seats go to bot trainers when ${mineT ? 'you start' : `${e(t.creatorName)} starts`} it.</div>
			<div class="tents">${t.entrants.map(x => `<span class="chip">${e(x.name)}</span>`).join('') || '<span class="note">Nobody yet.</span>'}</div>
			<div class="tbtns">${inIt ? `<button data-tleave="${e(t.id)}">Leave (buy-in back)</button>` : `<button class="primary" data-tjoin="${e(t.id)}">Join · ${TOUR.buyin(t)} BP</button>`}
			${mineT ? `<button class="primary" data-tstart="${e(t.id)}">Start now</button><button data-tcancel="${e(t.id)}">Cancel tournament</button>` : ''}</div>
			${TOUR.prizesHTML(t.level)}`;
		return body;
	}
	if (t.status === 'cancelled') return body + '<div class="tinfo">Cancelled before it started: everyone got their buy-in back.</div>';
	const k = TOUR.myMatch(t);
	if (k) {
		const m = t.m[k], mySlot = TOUR.mySlot(t, m), opp = mySlot === m.a ? m.b : m.a, O = t.slots[opp];
		const canPlay = !O.h || mySlot === m.a || m.code;
		body += `<div class="panel tyour"><div class="tyl"><b>Your match: ${e(TOUR.KEY_NAME[k])}</b> vs <b>${e(O.name)}</b>${O.h ? '' : ` (bot, ${e(TOUR.levelName(t.level))})`} · ${e(TOUR.modeName(t.rm[TOUR.roundOf(k)] || t.mode))} · ${m.need === 3 ? 'Bo5' : 'Bo3'}</div>
			<div class="note">${TOUR.countdown(m.dl - Date.now())} to finish it, or it's lost.${!O.h ? '' : mySlot === m.a ? ' You open the room; they join.' : m.code ? '' : ` ${e(O.name)} opens the room first.`}</div>
			<button class="primary" data-tplay="${e(t.id)}|${k}" ${canPlay ? '' : 'disabled'}>${O.h && mySlot !== m.a ? 'Join match' : (u => u && u.c.id === t.id && u.c.k === k)(TOUR.unfinished()) ? 'Continue match' : 'Play match'}</button></div>`;
	} else if (t.status === 'running' && inIt) {
		const lost = k => { const m = t.m[k]; return m.st === 'done' && m.l >= 0 && TOUR.isHuman(t, m.l) && t.slots[m.l].uid === me; };
		const out = TOUR.ROUNDS[0].some(lost) || lost('t') || lost('f'); // a semifinal loss still has the match for 3rd
		body += `<div class="tinfo">${out ? 'You\'re out of the bracket. Prizes are paid when the tournament ends.' : 'Waiting for the other matches of this round…'}</div>`;
	}
	if (t.status === 'done') {
		const p = t.places || {};
		const top = [1, 2, 3, 4].map(n => { const s = n === 1 ? t.m.f.w : n === 2 ? t.m.f.l : n === 3 ? t.m.t.w : t.m.t.l; return s >= 0 ? `<div>${['🥇', '🥈', '🥉', '4th'][n - 1]} ${e(t.slots[s].name)}</div>` : ''; }).join('');
		body += `<div class="tinfo tplaces">${top}${p[me] ? `<div class="note">You: ${e(TOUR.placeName(p[me]))} (+${TOUR.prize(t, p[me])[0]} BP${TOUR.prize(t, p[me])[1] ? `, ${TOUR.prize(t, p[me])[1]} free pack${TOUR.prize(t, p[me])[1] > 1 ? 's' : ''}` : ''})</div>` : ''}</div>`;
	}
	body += TOUR.bracketHTML(t);
	return body;
};
TOUR.prizesHTML = level => {
	const t = { level }, pz = p => { const [bp, n] = TOUR.prize(t, p); return `${bp} BP${n ? ` + ${n} free pack${n > 1 ? 's' : ''}` : ''}`; };
	const [w, l] = TCG.CPU[level] || TCG.CPU.normal;
	return `<details class="tprize" open><summary>Prizes · ${TOUR.esc(TOUR.levelName(level))} (buy-in ${TOUR.buyin(t)} BP)</summary><div class="note">🥇 ${pz(1)} · 🥈 ${pz(2)} · 🥉 ${pz(3)} · 4th ${pz(4)} · out in the quarterfinals ${pz(5)}.
		Every match also pays: ${w} BP for a win and ${l} for a loss vs a bot (like Claudio), ${TCG.WIN}/${TCG.LOSS} vs a player, plus the day's first-match bonus. Free packs open on any set, whenever you like.</div></details>`;
};
TOUR.createHTML = () => {
	const e = TOUR.esc;
	if (TOUR.mineOpen()) return `<div class="tinfo">You already have a tournament going. Finish or cancel it to make another.</div>`;
	return `<div class="tcreate"><label>Mode <select id="tMode">${[...TOUR.PLAY_MODES, 'random'].map(m => `<option value="${m}">${e(TOUR.modeName(m))}</option>`).join('')}</select></label>
		<label>Battles <select id="tFormat"><option value="singles">Singles</option><option value="doubles">Doubles</option></select></label>
		<label>Bot trainers <select id="tLevel">${TOUR.LEVELS.map(([l, n]) => `<option value="${l}" ${l === 'hard' ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
		<div class="note">Bo3 every round, Bo5 the final. 24 hours to finish each match. You join it too (the buy-in depends on the bots' level).</div>
		<button class="primary" id="tCreate">Create tournament</button></div><div id="tPrizes">${TOUR.prizesHTML('hard')}</div>`;
};
TOUR.listHTML = () => {
	const e = TOUR.esc, me = TOUR.me();
	const now = TOUR.list.filter(t => t.status === 'open' || t.status === 'running');
	const row = t => {
		const inIt = (t.entrants || []).some(x => x.uid === me), k = TOUR.myMatch(t);
		const st = t.status === 'open' ? `${t.entrants.length}/8 joined` : t.status === 'running' ? (k ? '<b class="tgo">your match is ready</b>' : 'in progress') : t.status === 'done' ? `🥇 ${e(t.m.f && t.m.f.w >= 0 ? t.slots[t.m.f.w].name : '–')}` : 'cancelled';
		return `<button class="trow ${inIt ? 'mine' : ''}" data-topen="${e(t.id)}"><b>${e(t.creatorName)}'s tournament</b><span class="note">${TOUR.summaryLine(t)}</span><span>${st}</span></button>`;
	};
	return `${now.length ? now.map(row).join('') : '<div class="note center" style="padding:10px">No tournaments right now. Make one!</div>'}`;
};
TOUR.draw = () => {
	const box = TOUR.box;
	if (!box) return;
	const card = box.querySelector('.tourcard'), v = TOUR.view, e = TOUR.esc;
	const t = v.id && TOUR.get(v.id);
	let body;
	if (!TOUR.loaded) body = '<div class="sub center" style="padding:30px">Loading tournaments…</div>';
	else if (t) body = TOUR.detailHTML(t);
	else {
		const tabs = [['now', 'Now'], ['new', 'Create'], ['past', 'Finished'], ['board', 'Leaderboard']];
		let inner = '';
		if (v.tab === 'now') inner = TOUR.listHTML();
		else if (v.tab === 'new') inner = TOUR.createHTML();
		else if (v.tab === 'past') {
			const past = TOUR.list.filter(x => x.status === 'done');
			inner = past.length ? past.map(x => `<button class="trow" data-topen="${e(x.id)}"><b>${e(x.creatorName)}'s tournament</b><span class="note">${TOUR.summaryLine(x)} · ${new Date(x.ended).toLocaleDateString()}</span><span>🥇 ${e(x.m.f.w >= 0 ? x.slots[x.m.f.w].name : '–')}</span></button>`).join('') : '<div class="note center" style="padding:10px">No finished tournaments yet.</div>';
		} else {
			const rows = TOUR.board();
			inner = rows.length ? `<table class="gtable"><thead><tr><th>#</th><th>Player</th><th title="Tournaments won">🏆</th><th title="Finals reached">Finals</th><th title="Tournaments played">Played</th><th title="Matches won–lost (walkovers don't count)">Matches</th><th title="BP won minus buy-ins">BP</th></tr></thead>
				<tbody>${rows.map((r, i) => `<tr class="${r.uid === TOUR.me() ? 'me' : ''}"><td>${i + 1}</td><td>${e(r.name)}${typeof GROUP !== 'undefined' && GROUP.tt ? GROUP.tt(r.uid) : ''}</td><td><b>${r.won}</b></td><td>${r.finals}</td><td>${r.played}</td><td>${r.mw}–${r.ml}</td><td>${r.bp >= 0 ? '+' : ''}${r.bp}</td></tr>`).join('')}</tbody></table>
				<div class="note">Ranked by tournaments won, then finals reached, then BP won (prizes minus buy-ins).</div>` : '<div class="note center" style="padding:10px">No finished tournaments yet.</div>';
		}
		body = `<h2 style="margin:0 0 6px">🏆 Tournaments</h2><div class="gtabs">${tabs.map(([k, n]) => `<button class="chip ${v.tab === k ? 'on' : ''}" data-ttab="${k}">${n}</button>`).join('')}</div><div class="tbody">${inner}</div>`;
	}
	card.innerHTML = `${body}<div class="center" style="padding-top:8px"><button data-tclose="1">Close</button></div>`;
	TOUR.bind(card);
};
TOUR.guard = fn => async (...a) => { if (TOUR.busy) return; TOUR.busy = true; try { await fn(...a); } catch (e) { console.warn('tour', e); toast(e.message || 'Something went wrong.'); } finally { TOUR.busy = false; TOUR.draw(); } };
TOUR.bind = card => {
	const q = s => card.querySelectorAll(s);
	q('[data-ttab]').forEach(b => b.onclick = () => { TOUR.view = { tab: b.dataset.ttab, id: null }; TOUR.draw(); });
	q('[data-topen]').forEach(b => b.onclick = () => { TOUR.view = { tab: TOUR.view.tab, id: b.dataset.topen }; TOUR.draw(); });
	q('[data-tback]').forEach(b => b.onclick = () => { TOUR.view = { tab: TOUR.view.tab || 'now', id: null }; TOUR.draw(); });
	q('[data-tclose]').forEach(b => b.onclick = () => { TOUR.box.remove(); TOUR.box = null; });
	q('[data-tjoin]').forEach(b => b.onclick = TOUR.guard(() => TOUR.join(b.dataset.tjoin)));
	q('[data-tleave]').forEach(b => b.onclick = TOUR.guard(() => TOUR.leave(b.dataset.tleave)));
	q('[data-tstart]').forEach(b => b.onclick = TOUR.guard(() => TOUR.start(b.dataset.tstart)));
	q('[data-tcancel]').forEach(b => b.onclick = TOUR.guard(() => TOUR.cancel(b.dataset.tcancel)));
	q('[data-tplay]').forEach(b => b.onclick = TOUR.guard(() => { const [id, k] = b.dataset.tplay.split('|'); return TOUR.play(id, k); }));
	q('[data-treplay]').forEach(b => b.onclick = TOUR.guard(async () => {
		const [id, k] = b.dataset.treplay.split('|'), t = TOUR.get(id), m = t.m[k];
		const snap = await TOUR.col().doc(id).collection('replays').doc(k).get();
		const games = snap.exists ? snap.data().games || [] : [];
		if (!games.length) return toast('No replays saved for this match.');
		games.forEach((g, i) => setTimeout(() => downloadReplay(String(g.log || '').split('\n'), [t.slots[m.a].name, t.slots[m.b].name], i + 1), i * 400));
	}));
	const lv = card.querySelector('#tLevel');
	if (lv) lv.onchange = () => { card.querySelector('#tPrizes').innerHTML = TOUR.prizesHTML(lv.value); };
	const cr = card.querySelector('#tCreate');
	if (cr) cr.onclick = TOUR.guard(() => TOUR.create({ mode: card.querySelector('#tMode').value, format: card.querySelector('#tFormat').value, level: card.querySelector('#tLevel').value }));
};
// the home screen's section
TOUR.homeHTML = () => {
	if (!TOUR.on()) return '';
	TOUR.watch();
	const e = TOUR.esc, me = TOUR.me();
	const mine = TOUR.list.filter(t => t.status === 'running' && t.entrants.some(x => x.uid === me));
	const ready = mine.map(t => [t, TOUR.myMatch(t)]).filter(x => x[1]);
	const open = TOUR.list.filter(t => t.status === 'open');
	const u = TOUR.loaded && TOUR.unfinished(), ut = u && TOUR.get(u.c.id);
	let status;
	if (!TOUR.loaded) status = '<div class="note">Loading…</div>';
	else if (ut) status = `<div class="cpuresume"><div><b>Unfinished match</b><div class="note">${e(TOUR.KEY_NAME[u.c.k])} vs ${e(u.c.oppName)} · ${TOUR.countdown(ut.m[u.c.k].dl - Date.now())}</div></div><button class="primary" data-htcont="1">Continue</button></div>`;
	else if (ready.length) status = ready.map(([t, k]) => `<div class="tgo">Your ${e(TOUR.KEY_NAME[k])} is ready · ${TOUR.countdown(t.m[k].dl - Date.now())}</div>`).join('');
	else if (mine.length) status = '<div class="note">You\'re in a tournament: waiting for the next round.</div>';
	else if (open.length) status = `<div class="note">${open.length} open to join.</div>`;
	else status = '<div class="note">8-player brackets: you, your friends and bot trainers. BP for every place, packs for the top 3.</div>';
	return `<section class="panel homecard htour"><h3 class="hometitle">🏆 Tournaments</h3>${status}
		<button data-htour="1">${ready.length && !ut ? 'Go to your match' : 'Tournaments'}</button></section>`;
};
TOUR.homeBind = el => {
	el.querySelectorAll('[data-htour]').forEach(b => b.onclick = () => { const r = TOUR.list.find(t => TOUR.myMatch(t)); TOUR.open(r ? r.id : null); });
	el.querySelectorAll('[data-htcont]').forEach(b => b.onclick = () => TOUR.resumeMatch());
};
if (typeof window !== 'undefined') setTimeout(() => { if (typeof TSIM === 'undefined' || !TSIM.on()) TOUR.boot(); }, 0);
