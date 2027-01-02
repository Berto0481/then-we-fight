// And Then We Fight: Pokémon TCG collection. Win Battle Points (BP) in matches, open booster packs of real sets,
// fill your binder, sell duplicates, show off your best cards and trade with friends.
//
// Card data: app/public/tcg (built by tcg-data/build.py from the open Pokémon TCG data); card images from the
// pokemontcg.io / Scrydex image servers. Each card has a rarity tier: C U R H (common, uncommon, rare, holo rare)
// and 1 2 3 (hits: ex/GX/V-type, ultra/illustration, secret/special illustration).
//
// Saved in your account (signed out: in this browser):
//   members/{uid}/tcg/state   { bp, cards: { id: count }, day, bonusDay, packDay, freeBank, freeDay, cpuDay, cpuBP, starter, awarded: [], streak: { online, easy, normal, hard }, cpuOpen: { id, level } (a Claudio match in play),
//                               opened, best: [card], showcase: [id],
//                               earnBattle, earnCpu, earnStreak, earnBonus, earnGift, earnSell, spentPacks, freePacks, ledSince }
//                               (only you, and the admin for the Cards page in Group admin; the earn/spent totals count from ledSince)
//   players/{uid}.tcg         { unique, total, sets, best: [card], showcase: [card], own: 'id:n,id:n…' }   (the group sees it)
//   trades/{id}               { from, fromName, to, toName, give: [card id], want: [card id], status, created, updated }
//                             (ids only, so a trade can hold thousands of cards; trades from before Dec 2026 hold card briefs)
// A trade holds the offered cards (they leave your binder when you send it); see the trading section for the steps.
'use strict';
const TCG = {
	// Dec 2026: every price and reward doubled (so the cheapest card sells for 5 BP); balances were doubled in the back pay
	PACK_PRICE: 100, STARTER: 1000, DAILY_BONUS: 400, CPU_DAY_CAP: Infinity, // no daily limit on Claudio
	WIN: 400, LOSS: 200, CPU: { easy: [100, 50], normal: [200, 80], hard: [300, 120], expert: [450, 150] }, // [win, loss]
	OLD_PAY: { online: [200, 100], easy: [60, 30], normal: [120, 40], hard: [200, 50] }, // the old pay in today's BP (doubled), for the back pay
	// win streaks, kept apart for friend matches and each Claudio level; a loss there resets it.
	// Wins 1–2 give the normal amount; wins 3 and 4 in a row add the first bonus; win 5 and on add the bigger one.
	STREAK: { online: [50, 100], easy: [10, 30], normal: [30, 60], hard: [50, 100], expert: [75, 150] },
	SELL: { C: 5, U: 10, R: 20, H: 40, 1: 70, 2: 120, 3: 300, 4: 500 }, // 4: the RGB Mews and Mega Hyper Rares (500 since Dec 20 2026; 1,000 before)
	TIER_NAME: { C: 'Common', U: 'Uncommon', R: 'Rare', H: 'Holo rare', 1: 'Hit', 2: 'Ultra rare', 3: 'Secret rare', 4: 'Chase rare' },
	SHOWCASE_MAX: 3, TRADE_MAX: 5000, // cards a side (the database rules allow the same)
	st: null, sets: null, cards: {}, box: null, ready: false,
};
const tcgEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const tcgToday = () => new Date().toLocaleDateString('en-CA');
TCG.fresh = () => ({ bp: 0, cards: {}, day: '', bonusDay: '', packDay: '', cpuDay: '', cpuBP: 0, starter: false, awarded: [], streak: {}, opened: 0, best: [], showcase: [] });
TCG.big = img => /pokemontcg\.io/.test(img) ? img.replace(/\.png$/, '_hires.png') : /^tcg\/img\//.test(img) ? img.replace(/\.jpg$/, '-l.jpg') : img.replace(/\/small$/, '/large');
// the same card on the other image server (they mirror each other), for when one is down
TCG.altSrc = u => {
	let m = u.match(/images\.pokemontcg\.io\/([^/]+)\/([^/]+?)(_hires)?\.png/);
	if (m) return `https://images.scrydex.com/pokemon/${m[1]}-${m[2]}/${m[3] ? 'large' : 'small'}`;
	m = u.match(/images\.scrydex\.com\/pokemon\/(.+)-([^-/]+)\/(small|large)/);
	if (m) return `https://images.pokemontcg.io/${m[1]}/${m[2]}${m[3] === 'large' ? '_hires' : ''}.png`;
	return null;
};
if (typeof document !== 'undefined') document.addEventListener('error', e => {
	const img = e.target;
	if (!img || img.tagName !== 'IMG' || img.dataset.alt) return;
	const alt = TCG.altSrc(img.src);
	if (alt) { img.dataset.alt = '1'; img.src = alt; }
}, true);
TCG.brief = c => ({ i: c.i, n: c.n, img: c.img, t: c.t, r: c.r });
TCG.rank = t => ({ C: 0, U: 1, R: 2, H: 3, 1: 4, 2: 5, 3: 6, 4: 7, 5: 8 })[t] || 0; // 4: the chase cards (RGB Mew), about 1 in 4,000 packs

// ---------- storage: a tiny layer (Firestore when signed in, this browser otherwise; tests swap it) ----------
TCG.uid = () => (typeof GROUP !== 'undefined' && GROUP.on() ? ACCOUNT.profile.uid : null);
// Test collection: the admin, on the preview link only, opens unlimited free packs into a separate collection
// (members/{uid}/tcg/preview). The real collection, the group's Cards tab and trades are never touched.
TCG.test = () => (typeof location !== 'undefined' && /--preview-/.test(location.hostname) && !!(typeof ACCOUNT !== 'undefined' && ACCOUNT.profile && ACCOUNT.profile.admin))
	|| !!(typeof window !== 'undefined' && window.ATWF_TCG_TEST);
TCG.who = (name, uid) => typeof GROUP !== 'undefined' && GROUP.currentName ? GROUP.currentName(name, uid) : name; // current names in trades
TCG.myName = () => (typeof ACCOUNT !== 'undefined' && ACCOUNT.profile && ACCOUNT.profile.name) || 'You';
TCG.db = {
	ref: () => ACCOUNT.db.doc(`members/${TCG.uid()}/tcg/${TCG.test() ? 'preview' : 'state'}`),
	async load() {
		if (!TCG.uid()) { try { return JSON.parse(localStorage.getItem(TCG.test() ? 'dr-tcg-test' : 'dr-tcg') || 'null'); } catch { return null; } }
		return (await TCG.db.ref().get()).data() || null;
	},
	// changes: { set: { field: value }, inc: { field: n }, cards: { id: n } } (card counts and bp change by increments, so two devices can't undo each other)
	async write(ch) {
		if (!TCG.uid()) { localStorage.setItem(TCG.test() ? 'dr-tcg-test' : 'dr-tcg', JSON.stringify(TCG.st)); return; }
		const FV = firebase.firestore.FieldValue, args = [];
		for (const [k, v] of Object.entries(ch.set || {})) args.push(k, v);
		for (const [k, v] of Object.entries(ch.inc || {})) args.push(k, FV.increment(v));
		for (const [id, n] of Object.entries(ch.cards || {})) args.push(new firebase.firestore.FieldPath('cards', id), FV.increment(n));
		if (!args.length) return;
		const ref = TCG.db.ref();
		// Firestore takes at most 500 increments on one document in one write: a big change (selling the duplicates of
		// every set, a large trade) is done in a transaction instead, with the new values worked out from the saved ones
		if (Object.keys(ch.cards || {}).length + Object.keys(ch.inc || {}).length > 400) {
			await ACCOUNT.db.runTransaction(async tx => {
				const cur = (await tx.get(ref)).data();
				if (!cur) { tx.set(ref, TCG.st); return; }
				const cards = { ...(cur.cards || {}) }, upd = { ...(ch.set || {}) };
				for (const [id, n] of Object.entries(ch.cards || {})) { const v = (cards[id] || 0) + n; if (v > 0) cards[id] = v; else delete cards[id]; }
				for (const [k, v] of Object.entries(ch.inc || {})) upd[k] = (cur[k] || 0) + v;
				upd.cards = cards;
				tx.update(ref, upd);
			});
			return;
		}
		try { await ref.update(...args); }
		catch (e) { if (e && e.code === 'not-found') { await ref.set(TCG.st); } else throw e; }
	},
	watch(cb) { if (!TCG.uid()) return () => {}; return TCG.db.ref().onSnapshot(s => { if (s.exists && !s.metadata.hasPendingWrites) cb(s.data()); }, e => console.warn('tcg watch', e.code || e)); },
	shareSummary(sum) { if (TCG.uid() && !TCG.test()) return GROUP.saveLook({ tcg: sum }); },
};
// counts saved as 0 (a card's last copy traded away or sold) mean you don't have it
TCG.clean = st => { const c = st.cards || {}; for (const id in c) if (!(c[id] > 0)) delete c[id]; return st; };
TCG.load = async () => {
	if (TCG.loading) return TCG.loading;
	TCG.loading = (async () => {
		// a failed load is NOT an empty collection: try again, and never save a fresh one over the real one
		let d = null, ok = false;
		for (let k = 0; k < 4 && !ok; k++) {
			try { d = await TCG.db.load(); ok = true; }
			catch (e) { console.warn('tcg load', e.code || e); if (k < 3) await new Promise(r => setTimeout(r, 800 * 2 ** k)); }
		}
		if (!ok) {
			TCG.loading = null;
			if (!TCG.loadWarned) { TCG.loadWarned = true; toast('Couldn\'t load your cards. Check your connection: they\'ll load when it\'s back.'); }
			setTimeout(() => { if (!TCG.st) TCG.load(); }, 20000);
			return null;
		}
		TCG.st = TCG.clean({ ...TCG.fresh(), ...(d || {}) });
		if (!d && TCG.uid()) { try { await TCG.db.ref().set(TCG.st); } catch (e) { console.warn('tcg create', e.code || e); } }
		if (TCG.unwatch) TCG.unwatch();
		TCG.unwatch = TCG.db.watch(data => { TCG.st = TCG.clean({ ...TCG.fresh(), ...data }); TCG.refresh(); });
		// from now on, count where BP comes from and goes (for the admin's Cards page)
		if (!TCG.st.ledSince && TCG.uid() && !TCG.test()) { TCG.st.ledSince = tcgToday(); TCG.db.write({ set: { ledSince: TCG.st.ledSince } }).catch(() => {}); }
		TCG.ready = true;
		TCG.button();
		if (TCG.afterLoad) setTimeout(TCG.afterLoad, 0); // daily check-in, back pay (tcg-rewards.js)
		setTimeout(TCG.retryRewards, 0); // matches whose BP didn't get saved
		if (TCG.claimGifts) setTimeout(TCG.claimGifts, 0); // BP the admin sent
		if (TCG.started) TCG.startRest();
		return TCG.st;
	})();
	return TCG.loading;
};
// apply a change here right away, then save it
TCG.LOG_MAX = 60; // BP history entries kept (newest first)
TCG.apply = (ch, note) => {
	const st = TCG.st, inc = ch.inc || {};
	// every change to BP goes in the history the player sees (Packs tab → BP history)
	if (inc.bp) {
		const why = ch.why || (note ? String(note).replace(/^[^\p{L}\p{N}]+/u, '') : '')
			|| (inc.opened ? `Opened ${inc.opened} pack${inc.opened > 1 ? 's' : ''}` : inc.earnSets ? 'Finished a set or 100 more cards' : inc.earnGift ? 'Gift' : 'Battle Points');
		ch = { ...ch, set: { ...(ch.set || {}), bpLog: [{ t: Date.now(), bp: inc.bp, w: why.slice(0, 100) }, ...(st.bpLog || [])].slice(0, TCG.LOG_MAX) } };
	}
	for (const [k, v] of Object.entries(ch.set || {})) st[k] = v;
	for (const [k, v] of Object.entries(ch.inc || {})) st[k] = (st[k] || 0) + v;
	for (const [id, n] of Object.entries(ch.cards || {})) { st.cards[id] = (st.cards[id] || 0) + n; if (st.cards[id] <= 0) delete st.cards[id]; }
	// resolves true once saved, false if the save failed
	if ((ch.cards || inc.opened) && typeof BADGES !== 'undefined' && !TCG.test()) BADGES.soon(8000); // a new set, more cards, packs opened
	const p = TCG.db.write(ch).then(() => true, e => { console.warn('tcg save', e.code || e); toast('Couldn\'t save your cards. Check your connection.'); return false; });
	TCG.summarySoon();
	if (TCG.collSoon && Object.values(ch.cards || {}).some(n => n > 0)) TCG.collSoon(); // finished a set? another 100 cards?
	TCG.refresh();
	if (note) toast(note);
	return p;
};

// ---------- earning Battle Points ----------
// called once per finished match (from noteHistory): online matches and matches vs Claudio
TCG.streakBonus = (kind, n) => { const b = TCG.STREAK[kind]; return !b || n < 3 ? 0 : n < 5 ? b[0] : b[1]; };
// a finished match stays on this device's "not paid yet" list until its BP is saved; TCG.retryRewards pays any left over
TCG.pendingKey = () => `dr-bp-pending-${TCG.uid() || 'guest'}${TCG.test() ? '-test' : ''}`;
TCG.pending = () => { try { return JSON.parse(localStorage.getItem(TCG.pendingKey()) || '[]'); } catch { return []; } };
TCG.setPending = list => { try { localStorage.setItem(TCG.pendingKey(), JSON.stringify(list.slice(0, 20))); } catch { /* full */ } };
TCG.unpend = id => TCG.setPending(TCG.pending().filter(r => r.id !== id));
TCG.reward = async (match) => {
	const { id, won, cpu, level, forfeit, retry } = match;
	if (!retry && typeof localStorage !== 'undefined' && !TCG.pending().some(r => r.id === id))
		TCG.setPending([{ id, won, cpu, level: level || null, forfeit: !!forfeit, at: Date.now() }, ...TCG.pending()]);
	if (!TCG.st) await TCG.load();
	if (!TCG.st) return 0; // couldn't load the collection: it stays pending and is paid when it loads
	const st = TCG.st;
	if (st.awarded.includes(id)) { TCG.unpend(id); return 0; }
	const today = tcgToday();
	let bp = 0, why = [], cpuSet = null;
	const led = {}; // where BP came from, for the admin's Cards page
	const kind = cpu ? (TCG.CPU[level] ? level : 'normal') : 'online';
	const streak = { ...(st.streak || {}) }, run = won ? (streak[kind] || 0) + 1 : 0;
	streak[kind] = run;
	const open = cpu && st.cpuOpen && st.cpuOpen.id === id ? { cpuOpen: null } : {};
	// lost a match you forfeited in: no Battle Points (not even today's first-match bonus), and the streak ends
	if (forfeit && !won) {
		if (await TCG.apply({ set: { streak, awarded: [id, ...st.awarded].slice(0, 100), ...open } }, '🃏 No Battle Points for a forfeited match.')) TCG.unpend(id);
		return 0;
	}
	const extra = won ? TCG.streakBonus(kind, run) : 0;
	let gotExtra = extra;
	if (cpu) {
		const [w, l] = TCG.CPU[kind];
		const used = st.cpuDay === today ? st.cpuBP : 0;
		const base = won ? w : l;
		bp += base; why.push(`${won ? 'win' : 'match'} vs Claudio`);
		led.earnCpu = base;
		cpuSet = { cpuDay: today, cpuBP: used + base + extra };
		if (won && (kind === 'hard' || kind === 'expert')) { led.freeBank = 1; led.packsHard = 1; why.push('🎁 a free pack'); } // a Hard or Expert win also gives a free pack
	} else { bp += won ? TCG.WIN : TCG.LOSS; why.push(won ? 'win' : 'match played'); led.earnBattle = bp; }
	if (gotExtra) { bp += gotExtra; why.push(`🔥 ${run}-win streak`); led.earnStreak = gotExtra; }
	const bonus = st.bonusDay !== today;
	if (bonus) { bp += TCG.DAILY_BONUS; why.push('first match today'); led.earnBonus = TCG.DAILY_BONUS; }
	if (led.freeBank) TCG.freeTopUp();
	const saved = await TCG.apply({ why: `${retry ? 'Paid late: ' : ''}${why.join(' + ')}`, inc: { bp, ...led }, set: { streak, ...open, awarded: [id, ...st.awarded].slice(0, 100), ...(bonus ? { bonusDay: today } : {}), ...(cpuSet || {}) } },
		bp ? `🃏 +${bp} Battle Points (${retry ? 'a match from earlier: ' : ''}${why.join(' + ')})` : null);
	if (saved) TCG.unpend(id);
	else TCG.st.awarded = TCG.st.awarded.filter(x => x !== id); // not saved: it can be paid on the next try
	return saved ? bp : 0;
};
// pay finished matches whose BP never got saved (connection dropped at the end, tab closed...): from the saved data, not this tab's copy
TCG.retryRewards = async () => {
	if (TCG.retrying || !TCG.st || typeof localStorage === 'undefined') return;
	const old = Date.now() - 14 * 864e5, list = TCG.pending().filter(r => r.at > old);
	TCG.setPending(list);
	if (!list.length) return;
	TCG.retrying = true;
	try {
		const d = await TCG.db.load();
		if (d) TCG.st = { ...TCG.fresh(), ...d };
		for (const r of list.slice().reverse()) await TCG.reward({ ...r, retry: true });
	} catch (e) { console.warn('tcg retry', e.code || e); }
	finally { TCG.retrying = false; }
};
if (typeof window !== 'undefined') window.addEventListener('online', () => { if (TCG.st) TCG.retryRewards(); });
// a match vs Claudio began: if the last one was left unfinished, that level's streak ends (no quitting to save it)
TCG.matchStarted = async (id, level) => {
	if (TCG.test && TCG.test()) return;
	if (!TCG.st) await TCG.load();
	if (!TCG.st) return;
	const st = TCG.st, was = st.cpuOpen;
	if (was && was.id === id) return; // the same match, picked up after a refresh
	const set = { cpuOpen: { id, level } };
	let note = null;
	if (was && (st.streak || {})[was.level] > 0 && !st.awarded.includes(was.id)) {
		set.streak = { ...st.streak, [was.level]: 0 };
		note = `🔥 Your Claudio ${was.level} streak ended: the last match wasn't finished.`;
	}
	TCG.apply({ set }, note);
};
// the streak line under the packs: what you're on and what the next win adds
TCG.streakHTML = () => {
	const sk = (TCG.st && TCG.st.streak) || {}, name = { online: 'Friends', easy: 'Claudio easy', normal: 'Claudio normal', hard: 'Claudio hard' };
	const on = Object.keys(TCG.STREAK).filter(k => sk[k] > 0);
	const next = k => TCG.streakBonus(k, (sk[k] || 0) + 1);
	const amt = k => `+${TCG.STREAK[k][0]} / +${TCG.STREAK[k][1]}`;
	return `<div class="note tcgstreak">🔥 Win streaks give bonus BP: 3rd and 4th win in a row, then more from the 5th on (friends ${amt('online')}, Claudio easy ${amt('easy')}, normal ${amt('normal')}, hard ${amt('hard')} a win). A loss resets that streak.${
		on.length ? '<br>' + on.map(k => `<b>${name[k]}: ${sk[k]} in a row</b> ${next(k) ? `(next win +${next(k)})` : `(${3 - sk[k]} more for a bonus)`}`).join(' · ') : ''}</div>`;
};

// ---------- the header button ----------
TCG.button = () => {
	if (typeof document === 'undefined') return;
	let b = document.getElementById('tcgBtn');
	if (!b) {
		const anchor = document.getElementById('petBtn') || document.getElementById('acctBtn') || document.getElementById('themeBtn');
		if (!anchor) return;
		b = document.createElement('button');
		b.id = 'tcgBtn'; b.className = 'acctbtn tcgbtn';
		anchor.parentNode.insertBefore(b, anchor);
		b.onclick = () => TCG.open();
	}
	const st = TCG.st, freeN = st && !TCG.test() ? TCG.freeCount() : 0, free = freeN > 0, inbox = (TCG.incoming || []).length;
	b.innerHTML = `🃏 <span>${TCG.test() ? 'TEST' : st ? st.bp : '…'}</span>${free || inbox ? `<i class="tcgdot" title="${inbox ? 'Trade offers waiting' : 'Free pack ready'}"></i>` : ''}`;
	b.title = `Cards: ${st ? st.bp : 0} Battle Points${free ? ` · ${freeN} free pack${freeN > 1 ? 's' : ''} ready` : ''}${inbox ? ` · ${inbox} trade offer${inbox > 1 ? 's' : ''}` : ''}`;
};

// ---------- card data ----------
TCG.V = '__BUILD__'; // replaced with the build id at deploy, so a new deploy never reads yesterday's card data from the cache
TCG.loadSets = async () => {
	if (!TCG.sets) TCG.sets = await (await fetch(`tcg/sets.json?v=${TCG.V}`)).json();
	return TCG.sets;
};
TCG.loadSet = async id => {
	if (!TCG.cards[id]) TCG.cards[id] = await (await fetch(`tcg/cards/${id}.json?v=${TCG.V}`)).json();
	return TCG.cards[id];
};
// which set a card belongs to: by its id prefix, including sub-sets filed under a set (sets.json "also": the
// Classic Collection, Trainer Galleries, Shiny Vaults, Galarian Gallery…)
TCG.setIdOf = cardId => {
	const pre = cardId.slice(0, cardId.lastIndexOf('-'));
	if (!TCG._setIdx || TCG._setIdx.src !== TCG.sets) {
		const m = new Map(); for (const s of TCG.sets || []) { m.set(s.id, s.id); for (const a of s.also || []) m.set(a, s.id); }
		TCG._setIdx = { src: TCG.sets, m };
	}
	return TCG._setIdx.m.get(pre) || pre;
};
TCG.setOf = cardId => { const sid = TCG.setIdOf(cardId); return (TCG.sets || []).find(s => s.id === sid); };
TCG.progress = set => {
	let own = 0;
	for (const id in TCG.st.cards) if (TCG.setIdOf(id) === set.id) own++;
	return own;
};

// ---------- booster packs ----------
// Each set carries its real pack layout (built by tcg-data/build.py): slots in pack order, each [how many,
// {slot class: weight}, reverse holo?], plus the Energy card for eras that had one. A card's slot class says where it can
// turn up (C U R H, X for the rare slot's ex/GX/V hits, IR/SIR/HR for Scarlet & Violet's second reverse slot,
// SH for shiny vault cards, TG/GG for galleries, CC for Classic Collection, PIKA for the 30th Celebration Pikachu...).
TCG.rand = Math.random;
TCG.PLAIN = new Set(['C', 'U', 'R', 'H']);
TCG.pick = (weights, byClass) => {
	const opts = Object.entries(weights).filter(([k, w]) => w > 0 && (byClass[k] || []).length);
	if (!opts.length) return null;
	let x = TCG.rand() * opts.reduce((a, [, w]) => a + w, 0);
	for (const [k, w] of opts) { if ((x -= w) <= 0) return k; }
	return opts[opts.length - 1][0];
};
TCG.packSize = set => (set.slots || []).reduce((a, [n]) => a + n, 0) + (set.energy ? 1 : 0);
// What a set's packs give, for the pity systems and sell prices (worked out once per set):
//   special: the slot classes of its special cards (ultra rare and up; in older sets, its rarest tier)
//   pity:    after this many packs in a row without a special card, the next pack has one (1.25 × the usual gap)
//   perPack: what an average pack's cards sell for at the base prices
TCG.PITY_NEW = 10;      // every 10th pack of a set has a card you don't have yet (while there are any)
TCG.DUPE_AT = 3;        // a card you already have 3+ of is drawn again once
TCG.packInfo = (set, cards) => {
	TCG._info = TCG._info || {};
	if (TCG._info[set.id]) return TCG._info[set.id];
	const byClass = {};
	for (const c of cards) (byClass[c.s] = byClass[c.s] || []).push(c);
	const rankOf = k => { const r = byClass[k].map(c => TCG.rank(c.t)).sort((a, b) => a - b); return r[Math.floor(r.length / 2)]; };
	const top = Math.max(...Object.keys(byClass).map(rankOf));
	const special = new Set(Object.keys(byClass).filter(k => rankOf(k) >= Math.min(5, top)));
	const ex = {};
	for (const [n, w] of set.slots || []) {
		const opts = Object.entries(w).filter(([k, v]) => v > 0 && byClass[k]);
		const tot = opts.reduce((a, [, v]) => a + v, 0);
		for (const [k, v] of opts) ex[k] = (ex[k] || 0) + n * v / tot;
	}
	const pSpecial = 1 - [...special].reduce((a, k) => a * Math.exp(-(ex[k] || 0)), 1);
	// what an average pack's cards sell for, in three parts: commons and uncommons (fixed prices), chase cards (about
	// 1 in 4,000 packs: fixed, they add almost nothing to an average pack) and everything else (scaled by TCG.sellMult)
	const part = test => Object.keys(ex).reduce((a, k) => a + ex[k] * byClass[k].reduce((b, c) => b + (test(String(c.t)) ? TCG.SELL[c.t] || 0 : 0), 0) / byClass[k].length, 0);
	const plainPart = part(t => t === 'C' || t === 'U'), chasePart = part(t => t === '4'), perPack = part(t => t !== 'C' && t !== 'U' && t !== '4');
	return (TCG._info[set.id] = { special, pity: pSpecial > 0 ? Math.max(4, Math.ceil(1.25 / pSpecial)) : Infinity, perPack, plainPart, chasePart, byClass, ex });
};
// Sell prices: an average pack of a set, sold as duplicates, gives back at most 30% of what a pack costs in a booster
// box of that set (80 BP for a 10-card pack, 15 for POP, 30 for Celebrations...), so opening and selling always costs
// BP; finishing sets and winning are what pay. Every card of a set scales down by the same factor until it fits
// (values under 5 BP are allowed: a common is often 3), so the order stays: common < uncommon < rare < hits.
// (Before Dec 20 2026 the cap was a flat 72 BP a pack, which made the small cheap packs a way to make BP.)
TCG.SELL_RATE = 0.30; // Dec 20 2026: 85% at first, then 30% (packs are for collecting, not for making BP)
TCG.sellMults = setId => {
	TCG._mults = TCG._mults || {};
	if (TCG._mults[setId]) return TCG._mults[setId];
	const set = (TCG.sets || []).find(s => s.id === setId), cards = TCG.cards[setId];
	if (!set || !cards || !set.slots || !set.slots.length) return null;
	const info = TCG.packInfo(set, cards), { plainPart: p, chasePart: x, perPack: r } = info, cap = TCG.SELL_RATE * TCG.boxPriceOf(setId) / TCG.BOX.packs;
	// every card of the set scales by the same amount, so a rare is still worth more than a common; then a few
	// corrections for the rounding (a common worth 1.6 sells for 2)
	let k = p + x + r > cap ? Math.max(0.02, (cap - x) / ((p + r) || 1)) : 1;
	const back = k => Object.entries(info.ex).reduce((a, [cl, n]) => a + n * info.byClass[cl].reduce((b, c) => b + (String(c.t) === '4' ? TCG.SELL[4] : TCG.sellRound((TCG.SELL[c.t] || 5) * k)), 0) / info.byClass[cl].length, 0);
	for (let i = 0; i < 8 && k < 1 && back(k) > cap; i++) k *= Math.max(0.85, cap / back(k));
	const m = { rare: k, plain: k };
	return (TCG._mults[setId] = m);
};
TCG.sellRound = v => v >= 20 ? TCG.round5(v) : Math.max(1, Math.round(v)); // 20 and up end in 0 or 5; under that, whole BP
TCG.sellMult = setId => (TCG.sellMults(setId) || { rare: 1 }).rare;
// every price ends in 0 or 5, and nothing sells for less than 5
TCG.round5 = v => Math.max(5, Math.round(v / 5) * 5);
TCG.makePack = (set, cards, energyCards, ctx = null) => {
	const byClass = {};
	for (const c of cards) (byClass[c.s] = byClass[c.s] || []).push(c);
	const used = new Set(), out = [];
	const draw = (k, preferMissing) => {
		const pool = byClass[k] || [];
		if (!pool.length) return null;
		const fresh = pool.filter(c => !used.has(c.i));
		let from = fresh.length ? fresh : pool;
		if (preferMissing && ctx) { const miss = from.filter(c => !ctx.have(c.i)); if (miss.length) from = miss; }
		let c = from[Math.floor(TCG.rand() * from.length)];
		// you already have plenty of this one: draw again once (same kind of card)
		if (ctx && ctx.have(c.i) >= TCG.DUPE_AT && from.length > 1) c = from[Math.floor(TCG.rand() * from.length)];
		used.add(c.i);
		return c;
	};
	// the Energy comes first: in real packs it sits behind the rare, and most people move it to the front so the rare is last
	if (set.energy && energyCards && energyCards.length) {
		const e = energyCards[Math.floor(TCG.rand() * energyCards.length)];
		out.push({ ...e, energy: true, ...(set.foilEnergy ? { rev: true } : {}) });
	}
	// special-card pity: the last slot that can hold a special card gets one (one you don't have, if any are left)
	const slots = set.slots || [];
	let forceAt = -1;
	if (ctx && ctx.forceSpecial && ctx.info) slots.forEach(([, w], i) => { if (Object.keys(w).some(k => ctx.info.special.has(k) && w[k] > 0 && byClass[k])) forceAt = i; });
	slots.forEach(([n, weights, rev], i) => { for (let k = 0; k < n; k++) {
		let cls, forced = false;
		if (i === forceAt && k === n - 1) { const w = Object.fromEntries(Object.entries(weights).filter(([x]) => ctx.info.special.has(x))); cls = TCG.pick(w, byClass); forced = !!cls; }
		if (!cls) cls = TCG.pick(weights, byClass);
		let c = cls && draw(cls, forced);
		if (!c) for (const f of ['C', 'U', 'R', 'H']) if ((c = draw(f))) break;
		if (c) out.push({ ...c, ...(rev && TCG.PLAIN.has(c.s) ? { rev: true } : {}), ...(forced ? { pity: 'special' } : {}) }); // only plain cards become reverse holos
	} });
	// new-card pity: a card you don't have yet (not already in this pack) takes the place of the plainest card, at the end
	if (ctx && ctx.forceNew) {
		const inPack = new Set(out.map(c => c.i)), miss = cards.filter(c => !ctx.have(c.i) && !inPack.has(c.i));
		if (miss.length) {
			const c = miss[Math.floor(TCG.rand() * miss.length)];
			let low = -1;
			out.forEach((x, q) => { if (!x.energy && !x.pity && (low < 0 || TCG.rank(x.t) < TCG.rank(out[low].t))) low = q; });
			if (low >= 0) out.splice(low, 1);
			out.push({ ...c, pity: 'new' });
		}
	}
	return out;
};
// ---------- god packs ----------
// The sets that really have them (Dec 2026): a pack where every hit slot holds a hit, about 1 in 100 packs of the set
// here (the real ones are rarer, but a small group opens far fewer packs of any one set). No pity: just the odds.
//   pick: [card class, how many] from the set, all different;  order: exactly these cards, in this order;  lines: one of these, whole
//   plain: the pack's other cards are exactly these (instead of the normal ones)
//   demi: only the three hit slots change, the commons and uncommons stay (151's starter lines)
// odds per set (1 in N packs), about one god pack per completed set (Dec 19 2026 simulation: 151 ~207 packs to complete,
// Prismatic ~357, Ascended Heroes ~397, Black Bolt ~428, White Flare ~423, with the pity)
TCG.GOD_ODDS = { sv3pt5: 150, sv8pt5: 300, me2pt5: 300, zsv10pt5: 350, rsv10pt5: 350 };
TCG.GOD_TEST_ODDS = 0; // set to 1 to make every test-collection pack of these sets a god pack on the preview (0: the real odds)
TCG.godOdds = sid => (TCG.test() && TCG.GOD_TEST_ODDS) || (typeof TCG.GOD_ODDS === 'number' ? TCG.GOD_ODDS : TCG.GOD_ODDS[sid] || 1e9);
TCG.GOD = {
	// the Eevee family's 9 SIRs, always in this order after the Energy and the common Eevee, as in the real packs
	sv8pt5: { plain: ['sv8pt5-74'], order: [144, 146, 149, 150, 153, 155, 156, 161, 167].map(n => `sv8pt5-${n}`) }, // Leafeon Flareon Vaporeon Glaceon Jolteon Espeon Sylveon Umbreon Eevee
	zsv10pt5: { pick: [['IR', 9], ['SIR', 1]] },
	rsv10pt5: { pick: [['IR', 9], ['SIR', 1]] },
	me2pt5: { pick: [['MAR', 3], ['SIR', 7]] },
	sv3pt5: { demi: true, lines: [[166, 167, 198], [168, 169, 199], [170, 171, 200]].map(l => l.map(n => `sv3pt5-${n}`)) }, // a starter line: 2 IR + the ex SIR
};
TCG.shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(TCG.rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
// turn a pack into its god pack: the Energy and the first (plain) cards stay, the hits fill the rest, the best last
TCG.godPack = (set, cards, pack) => {
	const g = TCG.GOD[set.id];
	if (!g) return null;
	const byId = Object.fromEntries(cards.map(c => [c.i, c]));
	const hits = g.lines ? g.lines[Math.floor(TCG.rand() * g.lines.length)].map(id => byId[id])
		: g.order ? g.order.map(id => byId[id])
		: g.pick.flatMap(([cls, n]) => TCG.shuffle(cards.filter(c => c.s === cls)).slice(0, n));
	const energy = pack.filter(c => c.energy), plain = pack.filter(c => !c.energy);
	const keep = g.plain ? g.plain.map(id => byId[id] && { ...byId[id] }) : plain.slice(0, plain.length - hits.length);
	if (hits.some(c => !c) || keep.some(c => !c) || hits.length > plain.length) return null;
	const out = [...energy, ...keep, ...hits.map(c => ({ ...c, god: true }))];
	out.god = g.demi ? 'demi' : 'god';
	return out;
};
// the Energy cards a set's packs use (its own, or Base Set's / the Scarlet & Violet Energies)
TCG.energyFor = async set => {
	if (!set.energy) return [];
	const out = [];
	for (const sid of [...new Set(set.energy.map(id => id.slice(0, id.lastIndexOf('-'))))]) {
		const cards = await TCG.loadSet(sid);
		out.push(...cards.filter(c => set.energy.includes(c.i)));
	}
	return out;
};
// buy packs (the first can be today's free one) and add them to the binder in one go
TCG.MAX_PACKS = 50;
// free packs: FREE_DAY a day, saved with no limit, so nobody loses them by missing a few days. Other rewards
// (check-ins, pet hearts, finished sets, Hard wins) add to the same bank.
// freeBank = how many are saved, freeDay = the last day the bank was topped up (FREE_DAY more for each day since).
TCG.FREE_DAY = 3;
TCG.FREE_MAX = Infinity;
TCG.dayGap = (from, to) => Math.max(0, Math.round((Date.parse(to + 'T12:00') - Date.parse(from + 'T12:00')) / 864e5)) || 0;
TCG.freeTopUp = () => {
	const st = TCG.st, today = tcgToday();
	if (!st || TCG.test()) return;
	if (st.freeDay === today) return;
	let bank;
	if (!st.freeDay) bank = st.packDay === today ? TCG.FREE_DAY - 1 : TCG.FREE_DAY; // first time: today's free packs (if not opened yet)
	else bank = Math.min(TCG.FREE_MAX, (st.freeBank || 0) + TCG.FREE_DAY * TCG.dayGap(st.freeDay, today));
	st.freeBank = bank; st.freeDay = today;
	TCG.db.write({ set: { freeBank: bank, freeDay: today } }).catch(e => console.warn('tcg free', e.code || e));
};
TCG.freeCount = () => { if (TCG.test()) return TCG.MAX_PACKS; TCG.freeTopUp(); return TCG.st ? TCG.st.freeBank || 0 : 0; };
TCG.freeLeft = () => TCG.freeCount() > 0;
// ---------- prices: the set of the week and the booster box ----------
TCG.WEEK_PRICE = 60; TCG.WEEK_MAX = 20;          // the set of the week: its first 20 packs each week cost 60
TCG.BOX = { packs: 36, price: 2880 };            // a booster box: 36 packs of one set (80 BP each)
// smaller packs cost less: under 8 cards, 10 BP a card (POP 2 cards → 20 BP; Celebrations, Detective Pikachu 4 → 40;
// Dragon Vault and Japanese packs 5 → 50; 30th Celebration 6 → 60). Their booster box and set-of-the-week price scale the same way.
TCG.r5 = x => Math.max(5, Math.round(x / 5) * 5);
TCG.priceOf = setId => { const set = (TCG.sets || []).find(x => x.id === setId), k = set ? TCG.packSize(set) : 10; return k >= 8 ? TCG.PACK_PRICE : TCG.r5(TCG.PACK_PRICE * k / 10); };
TCG.weekPriceOf = setId => TCG.r5(TCG.priceOf(setId) * TCG.WEEK_PRICE / TCG.PACK_PRICE);
TCG.boxPriceOf = setId => TCG.r5(TCG.priceOf(setId) * TCG.BOX.price / TCG.BOX.packs / TCG.PACK_PRICE) * TCG.BOX.packs; // a whole BP-per-pack price ending in 0 or 5 (POP 15)
TCG.weekKey = (d = new Date()) => { const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day); const y = t.getUTCFullYear(); return `${y}-w${Math.ceil(((t - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7)}`; };
TCG.weekSet = () => {
	if (typeof window !== 'undefined' && window.ATWF_NO_WEEK) return null; // (tests)
	const shop = (TCG.sets || []).filter(s => s.shop !== false && s.slots && s.slots.length && s.cards >= 60); // real-size sets only
	if (!shop.length) return null;
	const k = TCG.weekKey();
	if (TCG.WEEK_PIN[k]) { const pin = shop.find(s => s.id === TCG.WEEK_PIN[k]); if (pin) return pin; }
	// each set gets a score from the week and its own id; the highest wins. Adding a set never changes the week's pick
	// unless the new set itself wins (the old way picked by position in the list, so a new set reshuffled the week).
	const score = id => { let h = 7; for (const c of `${k}|${id}`) h = Math.imul(h ^ c.charCodeAt(0), 2654435761) >>> 0; h ^= h >>> 15; return Math.imul(h, 2246822519) >>> 0; };
	return shop.reduce((best, s) => (score(s.id) > score(best.id) ? s : best));
};
// weeks whose set is fixed: Dec 14-20 2026 keeps Shining Fates (adding Aura Seeker had switched it from Neo Revelation mid-week)
TCG.WEEK_PIN = { '2026-w51': 'swsh45' };
TCG.weekLeft = setId => { const ws = TCG.weekSet(); if (!ws || ws.id !== setId) return 0; const w = TCG.st.weekBuy || {}; return Math.max(0, TCG.WEEK_MAX - (w.k === TCG.weekKey() ? w.n : 0)); };
// what n packs of a set cost: this week's cheap packs first (free packs are never spent on those: they'd waste the
// discount), then saved free packs (when used), then the full price. Out of BP for the cheap ones: free packs still open.
TCG.packCost = (setId, n, useFree) => {
	if (TCG.test()) return { freeN: n, weekN: 0, cost: 0 };
	const wp = TCG.weekPriceOf(setId), afford = useFree ? Math.floor((TCG.st.bp || 0) / wp) : Infinity;
	const weekN = Math.min(TCG.weekLeft(setId), n, afford), freeN = useFree ? Math.min(TCG.freeCount(), n - weekN) : 0;
	return { freeN, weekN, cost: weekN * TCG.weekPriceOf(setId) + (n - freeN - weekN) * TCG.priceOf(setId) };
};
TCG.PICK_MAX = 10; // the how-many window goes up to 10; more than that is what the booster box is for
TCG.maxPacks = (free, setId) => {
	if (TCG.test()) return TCG.PICK_MAX;
	let n = 0; while (n < TCG.PICK_MAX && TCG.packCost(setId, n + 1, free).cost <= TCG.st.bp) n++;
	return n;
};
TCG.buyMany = async (setId, n = 1, free = false, opts = {}) => {
	const st = TCG.st, today = tcgToday(), test = TCG.test();
	n = opts.box ? TCG.BOX.packs : Math.max(1, Math.min(TCG.MAX_PACKS, Math.floor(n) || 1));
	if (opts.box) free = false;
	const bank = test ? n : free ? TCG.freeCount() : 0;
	if (!test && free && bank <= 0) { toast('No free packs saved right now: you get more every day.'); return null; }
	const pc = opts.box ? { freeN: test ? n : 0, weekN: 0, cost: test ? 0 : TCG.boxPriceOf(setId) } : TCG.packCost(setId, n, free);
	const freeN = pc.freeN, cost = pc.cost;
	if (st.bp < cost) { toast(opts.box ? `A booster box costs ${TCG.boxPriceOf(setId)} BP; you have ${st.bp}.` : n > 1 ? `${n} packs cost ${cost} BP; you have ${st.bp}.` : `A pack costs ${TCG.priceOf(setId)} BP. Win matches to earn more.`); return null; }
	const sets = await TCG.loadSets(), set = sets.find(s => s.id === setId);
	const cards = await TCG.loadSet(setId), energy = await TCG.energyFor(set);
	const packs = [], add = {};
	let gods = 0;
	// the pity systems (see TCG.makePack): every PITY_NEW-th pack of a set has a card you don't have yet, a long run
	// without a special card ends with one, and a card you already have plenty of is drawn again once
	const pity = { ...(st.pity || {}) }, p = { n: 0, dry: 0, ...(pity[setId] || {}) }, info = TCG.packInfo(set, cards);
	const have = id => (st.cards[id] || 0) + (add[id] || 0);
	for (let k = 0; k < n; k++) {
		const forceNew = (p.n + 1) % TCG.PITY_NEW === 0, forceSpecial = p.dry + 1 >= info.pity;
		let pack = TCG.makePack(set, cards, energy, { have, forceNew, forceSpecial, info });
		if (TCG.GOD[setId] && TCG.rand() < 1 / TCG.godOdds(setId)) { const g = TCG.godPack(set, cards, pack); if (g) { pack = g; gods++; } }
		p.n++; p.dry = pack.some(c => !c.energy && info.special.has(c.s)) ? 0 : p.dry + 1;
		for (const c of pack) { if (!st.cards[c.i] && !add[c.i]) c.nw = true; add[c.i] = (add[c.i] || 0) + 1; } // NEW only on the first copy
		packs.push(pack);
	}
	pity[setId] = p;
	// best pulls ever (top 6 by rarity), for the showcase and the group
	const best = [...st.best, ...packs.flat().filter(c => TCG.rank(c.t) >= 3).map(TCG.brief)]
		.filter((c, i, a) => a.findIndex(x => x.i === c.i) === i).sort((a, b) => TCG.rank(b.t) - TCG.rank(a.t)).slice(0, 6);
	// the per-set pack tracker: paid and free packs, boxes and BP spent (est: packs opened before it existed, see tcg-rewards.js)
	const packStats = { ...(st.packStats || {}) }, ps = { paid: 0, free: 0, boxes: 0, bp: 0, ...(packStats[setId] || {}) };
	ps.paid += n - freeN; ps.free += freeN; ps.bp += cost; if (opts.box) ps.boxes++; if (gods) ps.god = (ps.god || 0) + gods;
	packStats[setId] = ps;
	const week = pc.weekN ? { weekBuy: { k: TCG.weekKey(), n: TCG.WEEK_MAX - TCG.weekLeft(setId) + pc.weekN } } : {};
	TCG.apply({ inc: { bp: -cost, opened: n, ...(gods ? { godPacks: gods } : {}), ...(test ? {} : { ...(freeN ? { freePacks: freeN } : {}), ...(cost ? { spentPacks: cost } : {}) }) }, cards: add, set: { best, pity, packStats, ...week, ...(freeN && !test ? { packDay: today, freeBank: bank - freeN, freeDay: st.freeDay || today } : {}) } });
	return { set, packs, cost, freeN, box: !!opts.box };
};
TCG.buy = async (setId, free) => { const got = await TCG.buyMany(setId, 1, free); return got && { set: got.set, pack: got.packs[0] }; };

// ---------- selling duplicates ----------
TCG.sellValue = c => {
	const t = String(c.t), base = TCG.SELL[t] || 5;
	if (t === '4') return base; // the chase cards keep their price (1 in thousands of packs)
	const m = TCG.sellMults(TCG.setIdOf(c.i)) || { rare: 1, plain: 1 }, v = base * (t === 'C' || t === 'U' ? m.plain : m.rare);
	return TCG.sellRound(v);
};
// crafting: buy a card you don't have for 8 × its base sell price
TCG.CRAFT_X = 8;
TCG.craftPrice = c => String(c.t) === '4' ? 8000 : TCG.round5((TCG.SELL[c.t] || 5) * TCG.CRAFT_X); // the chase cards stay 8,000 to craft
TCG.craft = c => {
	const cost = TCG.craftPrice(c);
	if ((TCG.st.cards[c.i] || 0) > 0) return false;
	if (!TCG.test() && TCG.st.bp < cost) { toast(`Crafting ${c.n} costs ${cost} BP; you have ${TCG.st.bp}.`); return false; }
	TCG.apply({ inc: TCG.test() ? {} : { bp: -cost, spentCraft: cost }, cards: { [c.i]: 1 } }, `🔨 Crafted ${c.n}${TCG.test() ? '' : ` for ${cost} BP`}`);
	return true;
};
TCG.sell = (card, n = 1) => {
	const have = TCG.st.cards[card.i] || 0;
	n = Math.min(n, have - 1); // always keep one
	if (n <= 0) return 0;
	const bp = TCG.sellValue(card) * n;
	TCG.apply({ inc: { bp, earnSell: bp }, cards: { [card.i]: -n } }, `Sold ${n} × ${card.n} for ${bp} BP`);
	return bp;
};
TCG.sellAllInSet = async setId => {
	const cards = await TCG.loadSet(setId), add = {};
	let bp = 0, n = 0;
	for (const c of cards) { const extra = (TCG.st.cards[c.i] || 0) - 1; if (extra > 0) { add[c.i] = -extra; bp += extra * TCG.sellValue(c); n += extra; } }
	if (!n) return 0;
	TCG.apply({ inc: { bp, earnSell: bp }, cards: add }, `Sold ${n} duplicate${n > 1 ? 's' : ''} for ${bp} BP`);
	return bp;
};
// every set at once: what selling all duplicates would give (keeps one of each), by set
TCG.dupesAll = async () => {
	const st = TCG.st, ids = new Set();
	for (const id in st.cards) if (st.cards[id] > 1) ids.add(TCG.setIdOf(id));
	const bySet = [], add = {};
	let bp = 0, n = 0;
	for (const sid of ids) {
		if (!TCG.sets.find(s => s.id === sid)) continue;
		const cards = await TCG.loadSet(sid);
		let sb = 0, sn = 0;
		for (const c of cards) { const extra = (st.cards[c.i] || 0) - 1; if (extra > 0) { add[c.i] = -extra; sb += extra * TCG.sellValue(c); sn += extra; } }
		if (sn) { bySet.push({ id: sid, name: TCG.sets.find(s => s.id === sid).name, bp: sb, n: sn }); bp += sb; n += sn; }
	}
	bySet.sort((a, b) => b.bp - a.bp);
	return { bp, n, add, bySet };
};
TCG.sellAllDupes = async () => {
	const d = await TCG.dupesAll();
	if (!d.n) return 0;
	TCG.apply({ inc: { bp: d.bp, earnSell: d.bp }, cards: d.add }, `Sold ${d.n.toLocaleString()} duplicate${d.n > 1 ? 's' : ''} from ${d.bySet.length} set${d.bySet.length > 1 ? 's' : ''} for ${d.bp.toLocaleString()} BP`);
	return d.bp;
};
// the confirmation: totals and the sets it sells the most from
TCG.sellAllDialog = async () => {
	const d = await TCG.dupesAll(), e = tcgEsc;
	if (!d.n) { toast('No duplicates to sell.'); return; }
	const m = document.createElement('div');
	m.className = 'modal tcgsellm';
	const top = d.bySet.slice(0, 6), rest = d.bySet.slice(6);
	m.innerHTML = `<div class="panel modal-card" role="dialog" aria-label="Sell all duplicates" style="max-width:420px">
		<h2 style="margin:0 0 6px">Sell all duplicates?</h2>
		<p class="sub" style="margin:0 0 10px"><b>${d.n.toLocaleString()} card${d.n > 1 ? 's' : ''}</b> from ${d.bySet.length} set${d.bySet.length > 1 ? 's' : ''} for <b>+${d.bp.toLocaleString()} BP</b>. You keep one of each card. Cards held in trade offers aren't touched.</p>
		<div class="tcgsellsets">${top.map(s => `<div><span>${e(s.name)}</span><span class="note">${s.n} · ${s.bp.toLocaleString()} BP</span></div>`).join('')}
			${rest.length ? `<div class="note">and ${rest.length} more set${rest.length > 1 ? 's' : ''} (${rest.reduce((a, s) => a + s.n, 0)} cards · ${rest.reduce((a, s) => a + s.bp, 0).toLocaleString()} BP)</div>` : ''}</div>
		<div class="center" style="padding-top:12px;display:flex;gap:8px;justify-content:center"><button id="sellAllNo">Cancel</button><button class="primary" id="sellAllYes">Sell · +${d.bp.toLocaleString()} BP</button></div></div>`;
	document.body.appendChild(m);
	m.querySelector('#sellAllNo').onclick = () => m.remove();
	m.onclick = ev => { if (ev.target === m) m.remove(); };
	m.querySelector('#sellAllYes').onclick = async ev => { ev.target.disabled = true; await TCG.sellAllDupes(); m.remove(); TCG.draw(); };
};

// ---------- the admin's Cards page (Group admin → Cards) ----------
// Reads every player's collection (the database rules let only the admin do this) and the trades, and sums up the
// card economy: where BP comes from, what it's spent on, and whether pack prices and rewards are in balance.
TCG.adminLoad = async (db, members) => {
	await TCG.loadSets();
	const players = await Promise.all(members.map(async m => {
		let st = null;
		try { const d = await db.doc(`members/${m.uid}/tcg/state`).get(); st = d.exists ? CLEAN.tcgState(d.data()) : null; } catch (e) { console.warn('tcg admin', e.code || e); return { uid: m.uid, name: m.name, denied: true }; } // the player writes it: numbers only
		return { uid: m.uid, name: m.name, st };
	}));
	// card values: load the sets these collections use
	const setIds = new Set();
	for (const p of players) for (const id of Object.keys((p.st && p.st.cards) || {})) setIds.add(TCG.setIdOf(id));
	const byId = {};
	await Promise.all([...setIds].filter(id => TCG.sets.some(s => s.id === id)).map(async id => { for (const c of await TCG.loadSet(id)) byId[c.i] = c; }));
	let trades = [];
	try { trades = (await db.collection('trades').get()).docs.map(d => d.data()); } catch (e) { console.warn('tcg admin trades', e.code || e); }
	return { players, byId, trades };
};
TCG.adminStats = data => {
	const rows = data.players.filter(p => p.st).map(p => {
		const st = { ...TCG.fresh(), ...p.st };
		let total = 0, unique = 0, value = 0, spare = 0, best = null;
		for (const [id, n] of Object.entries(st.cards)) {
			const c = data.byId[id]; total += n; unique++;
			if (!c) continue;
			const v = TCG.sellValue(c); value += v * n; spare += v * (n - 1);
			if (!best || TCG.rank(c.t) > TCG.rank(best.t)) best = c;
		}
		const earned = ['earnBattle', 'earnCpu', 'earnStreak', 'earnBonus', 'earnCheck', 'earnPet', 'earnSets', 'earnGift', 'earnSell'].reduce((a, k) => a + (st[k] || 0), 0);
		return { uid: p.uid, name: p.name, st, total, unique, value, spare, best, earned, spent: st.spentPacks || 0 };
	});
	const sum = k => rows.reduce((a, r) => a + (typeof k === 'function' ? k(r) : r.st[k] || 0), 0);
	const g = {
		players: rows.length, bp: sum('bp'), opened: sum('opened'), free: sum('freePacks'), value: sum(r => r.value), spare: sum(r => r.spare),
		earn: { battle: sum('earnBattle'), cpu: sum('earnCpu'), streak: sum('earnStreak'), bonus: sum('earnBonus'), check: sum('earnCheck'), pet: sum('earnPet'), sets: sum('earnSets'), gift: sum('earnGift'), sell: sum('earnSell') },
		spent: sum('spentPacks'),
		since: rows.map(r => r.st.ledSince).filter(Boolean).sort()[0] || null,
		trades: { done: data.trades.filter(t => t.status === 'done' || t.status === 'accepted').length, open: data.trades.filter(t => t.status === 'open').length, all: data.trades.length },
	};
	g.earned = Object.values(g.earn).reduce((a, b) => a + b, 0);
	// what a pack gives back if you sold everything in it but one copy is kept: value of all cards / packs opened
	g.perPack = g.opened ? Math.round(g.value / g.opened) : 0;
	return { rows: rows.sort((a, b) => b.value - a.value), g, denied: data.players.filter(p => p.denied).length, empty: data.players.filter(p => !p.denied && !p.st).length };
};
TCG.adminHTML = (data, nameOf) => {
	const e = tcgEsc, { rows, g, denied, empty } = TCG.adminStats(data), n = x => Math.round(x).toLocaleString();
	const pct = (a, b) => b ? `${Math.round(100 * a / b)}%` : '–';
	const tip = [];
	if (g.perPack > TCG.PACK_PRICE) tip.push(`Packs are worth more than they cost: the cards from an average pack sell for about ${g.perPack} BP vs ${TCG.PACK_PRICE} BP to buy, so selling makes BP grow. If BP piles up, lower sell prices or raise the pack price.`);
	else if (g.opened >= 20) tip.push(`An average pack's cards sell for about ${g.perPack} BP vs ${TCG.PACK_PRICE} BP to buy: selling can't make BP out of nothing.`);
	if (g.players && g.bp / g.players > 3000) tip.push(`Players are saving up BP (about ${n(g.bp / g.players)} each): rewards may be more than people spend. Fine if they're saving for something.`);
	if (g.earned && g.earn.cpu / g.earned > 0.6) tip.push('Most BP comes from Claudio matches.');
	const best = rows.map(r => r.best && { r, c: r.best }).filter(Boolean).sort((a, b) => TCG.rank(b.c.t) - TCG.rank(a.c.t) || TCG.sellValue(b.c) - TCG.sellValue(a.c)).slice(0, 6);
	return `<div class="note">Everyone's card collection, from their saved data. Earned and spent count from ${g.since ? e(new Date(g.since + 'T12:00').toLocaleDateString()) : 'when players next open the site'} (when tracking started); balances, packs and cards are all-time.</div>
		<div class="tcgadm">
			<div><b>${n(g.bp)}</b><span>BP held by ${g.players} player${g.players === 1 ? '' : 's'}</span></div>
			<div><b>${n(g.opened)}</b><span>packs opened (${n(g.free)} free daily)</span></div>
			<div><b>${n(g.value)}</b><span>BP if every card were sold</span></div>
			<div><b>${g.perPack || '–'}</b><span>BP of cards per pack (pack costs ${TCG.PACK_PRICE})</span></div>
			<div><b>${g.trades.done}</b><span>trades done${g.trades.open ? ` · ${g.trades.open} open` : ''}</span></div>
		</div>
		<h4>Where BP came from</h4>
		<div class="tcgadmbar">${[['battle', 'Friend matches'], ['cpu', 'Claudio'], ['streak', 'Win streaks'], ['bonus', 'First match of the day'], ['check', 'Daily check-ins'], ['pet', 'Partner Pokémon'], ['sets', 'Finished sets & milestones'], ['gift', 'Gifts & back pay'], ['sell', 'Selling cards']].map(([k, l]) => `<div><span>${l}</span><b>${n(g.earn[k])}</b><i style="width:${g.earned ? 100 * g.earn[k] / g.earned : 0}%"></i><em>${pct(g.earn[k], g.earned)}</em></div>`).join('')}</div>
		<div class="note">Earned ${n(g.earned)} BP · spent ${n(g.spent)} BP on packs (${pct(g.spent, g.earned)} of what came in).</div>
		${tip.length ? `<h4>Balance</h4>${tip.map(t => `<div class="note">• ${e(t)}</div>`).join('')}` : ''}
		<h4>Players</h4>
		<table class="gtable atable"><thead><tr><th>Player</th><th>BP</th><th>Packs</th><th class="ahide">Cards</th><th>Value</th><th class="ahide">Earned / spent</th><th class="ahide">Best pull</th><th></th></tr></thead><tbody>
		${rows.map(r => `<tr><td><b>${e(nameOf(r.name, r.uid))}</b></td><td>${n(r.st.bp)}</td><td>${n(r.st.opened)}</td><td class="ahide">${n(r.unique)} <span class="note">(${n(r.total)})</span></td><td>${n(r.value)}</td>
			<td class="ahide">${n(r.earned)} / ${n(r.spent)}</td><td class="ahide">${r.best ? `${e(r.best.n)} <span class="note">${e(r.best.r)}</span>` : '–'}</td>
			<td><button class="chip" data-agift="${e(r.uid)}" data-aname="${e(nameOf(r.name, r.uid))}" title="Change their BP, free packs, cards or partner, or see their BP history">⚙ Adjust</button></td></tr>`).join('') || '<tr><td colspan="8" class="note">Nobody has started collecting yet.</td></tr>'}</tbody></table>
		${empty ? `<div class="note">${empty} member${empty === 1 ? " hasn't" : "s haven't"} opened the cards yet.</div>` : ''}
		${denied ? `<div class="note">Couldn't read ${denied} collection${denied === 1 ? '' : 's'} (database rules).</div>` : ''}
		${best.length ? `<h4>Top pulls</h4><div class="tcgadmbest">${best.map(({ r, c }) => `<figure><img src="${e(c.img)}" alt="${e(c.n)}" loading="lazy"><figcaption>${e(c.n)}<br><span class="note">${e(nameOf(r.name, r.uid))} · ${TCG.sellValue(c)} BP</span></figcaption></figure>`).join('')}</div>` : ''}
		<h4>Rates now</h4>
		<div class="note">Pack ${TCG.PACK_PRICE} BP · friend match ${TCG.WIN} win / ${TCG.LOSS} loss · first match of the day +${TCG.DAILY_BONUS} · Claudio ${Object.entries(TCG.CPU).map(([k, [w, l]]) => `${k} ${w}/${l}`).join(', ')} (no daily limit; Hard or Expert win +1 free pack) · streak bonus (wins 3–4 / 5+): ${Object.entries(TCG.STREAK).map(([k, [a, b]]) => `${k} +${a}/+${b}`).join(', ')} · ${TCG.FREE_DAY} free packs daily · booster box ${TCG.BOX.packs} for ${TCG.BOX.price} · set of the week ${TCG.WEEK_PRICE} · crafting ${TCG.CRAFT_X}× sell price · starter ${TCG.STARTER}.</div>`;
};

// ---------- what the group sees ----------
TCG.summarySoon = () => { clearTimeout(TCG.sumTimer); TCG.sumTimer = setTimeout(TCG.shareSummary, 1500); };
TCG.shareSummary = async () => {
	if (!TCG.st || !TCG.uid()) return;
	const sets = await TCG.loadSets().catch(() => []);
	const ids = Object.keys(TCG.st.cards);
	let complete = 0;
	for (const s of sets) if (s.cards && TCG.progress(s) >= s.cards) complete++;
	// the whole collection, compact, so friends can ask for any card in a trade
	const own = ids.map(id => `${id}:${TCG.st.cards[id]}`).join(',');
	const sum = { unique: ids.length, total: ids.reduce((a, id) => a + TCG.st.cards[id], 0), sets: complete,
		best: TCG.st.best.slice(0, 3), showcase: (TCG.st.showcaseCards || []).filter(c => TCG.st.cards[c.i]).slice(0, TCG.SHOWCASE_MAX), own, dupes: [] }; // dupes: the old duplicates-only list, now empty
	try { await TCG.db.shareSummary(sum); } catch (e) { console.warn('tcg share', e.code || e); }
};
// pin a card you own to your profile (up to 3; the oldest drops off)
TCG.pin = card => {
	const cur = (TCG.st.showcaseCards || []).filter(c => c.i !== card.i);
	const next = [TCG.brief(card), ...cur].slice(0, TCG.SHOWCASE_MAX);
	TCG.apply({ set: { showcaseCards: next, showcase: next.map(c => c.i) } }, `📌 ${card.n} is on your profile`);
};
// swap two pinned cards' places (drag one onto another on home or your profile)
TCG.swapPins = (a, b) => {
	const list = [...(TCG.st.showcaseCards || [])], i = list.findIndex(c => c.i === a), j = list.findIndex(c => c.i === b);
	if (i < 0 || j < 0 || i === j) return;
	[list[i], list[j]] = [list[j], list[i]];
	TCG.apply({ set: { showcaseCards: list, showcase: list.map(c => c.i) } }, '📌 Swapped');
};
// pinned cards outside the Cards window (home, profiles): tap one to see it up close;
// your own pinned ones ([data-pin]) can be dragged onto each other to swap places (mouse or finger)
TCG.bindShowcase = (root, canSwap) => {
	root.querySelectorAll('[data-scard]').forEach(el => {
		let start = null, ghost = null, over = null, dragged = false;
		const stop = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); };
		const cleanup = () => { stop(); if (ghost) ghost.remove(); ghost = null; el.classList.remove('tcgdragging'); if (over) over.classList.remove('tcgdropon'); over = null; start = null; };
		// the pointer is followed on the whole page, so a quick drag that leaves the card still counts
		const move = e => {
			if (!start || e.pointerId !== start.id) return;
			if (!ghost) {
				if (!canSwap || !el.dataset.pin || Math.hypot(e.clientX - start.x, e.clientY - start.y) < 8) return;
				const r = el.getBoundingClientRect();
				ghost = el.cloneNode(true); ghost.classList.add('tcgghost'); ghost.style.width = r.width + 'px';
				document.body.appendChild(ghost); el.classList.add('tcgdragging'); dragged = true;
			}
			ghost.style.left = e.clientX + 'px'; ghost.style.top = e.clientY + 'px';
			const t = document.elementsFromPoint(e.clientX, e.clientY).map(x => x.closest && x.closest('[data-scard][data-pin]')).find(x => x && x !== el && root.contains(x)) || null;
			if (over !== t) { if (over) over.classList.remove('tcgdropon'); over = t; if (over) over.classList.add('tcgdropon'); }
		};
		const up = e => {
			if (!start || e.pointerId !== start.id) return;
			move(e);
			const target = over;
			cleanup();
			if (!target) return;
			// swap them on screen right away, then save
			const mark = document.createComment('');
			target.replaceWith(mark); el.replaceWith(target); mark.replaceWith(el);
			TCG.swapPins(el.dataset.scard, target.dataset.scard);
		};
		const cancel = () => cleanup();
		el.addEventListener('pointerdown', e => {
			if (e.button) return;
			cleanup(); start = { x: e.clientX, y: e.clientY, id: e.pointerId }; dragged = false;
			window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancel);
		});
		el.addEventListener('click', () => { if (dragged) { dragged = false; return; } TCG.loadSets().then(() => TCG.zoom(el.dataset.scard)); });
	});
};
TCG.unpin = card => {
	const next = (TCG.st.showcaseCards || []).filter(c => c.i !== card.i);
	TCG.apply({ set: { showcaseCards: next, showcase: next.map(c => c.i) } }, 'Removed from your profile');
};

// ---------- the screen ----------
TCG.view = { tab: 'packs', set: null, q: '' };
TCG.open = async (tab) => {
	if (!TCG.st) await TCG.load();
	if (!TCG.st) return; // couldn't load (it said so)
	if (TCG.claimGifts) TCG.claimGifts(); // BP the admin sent since the site loaded
	// the starter gift went up from 300 to 500: top up anyone who got the old one
	if (TCG.st.starter && !TCG.st.starter2 && !TCG.test()) TCG.apply({ inc: { bp: TCG.STARTER - 600, earnGift: TCG.STARTER - 600 }, set: { starter2: true } }, `🎁 Packs got cheaper and battles pay more! Here are ${TCG.STARTER - 600} extra BP.`); // the very first starter was 300 (600 today)
	if (!TCG.st.starter && !TCG.test()) TCG.apply({ inc: { bp: TCG.STARTER, earnGift: TCG.STARTER }, set: { starter: true, starter2: true } }, `🎉 Welcome to the card collection! Here are ${TCG.STARTER} BP to get you started.`);
	await TCG.loadSets();
	if (tab) TCG.view.tab = tab;
	document.querySelectorAll('.modal.tcgm').forEach(m => m.remove());
	const box = TCG.box = document.createElement('div');
	box.className = 'modal tcgm';
	box.innerHTML = '<div class="panel modal-card tcgcard"></div>';
	box.onclick = ev => { if (ev.target === box) TCG.close(); };
	document.body.appendChild(box);
	TCG.draw();
};
TCG.close = () => { if (TCG.box) TCG.box.remove(); TCG.box = null; };
TCG.refresh = () => { TCG.button(); if (typeof HOME !== 'undefined' && typeof MODE !== 'undefined' && MODE === 'menu') HOME.draw(); if (TCG.box && !TCG.opening && !TCG.box.querySelector('.tcgzoom')) TCG.draw(); };
TCG.draw = async () => {
	const box = TCG.box;
	if (!box) return;
	const gen = TCG._drawGen = (TCG._drawGen || 0) + 1; // a newer draw wins (an older one still loading cards doesn't overwrite it)
	const st = TCG.st, v = TCG.view, card = box.querySelector('.tcgcard'), today = tcgToday(), free = !TCG.test() && TCG.freeCount() > 0;
	const keepScroll = card.querySelector('.tcgbody') ? card.querySelector('.tcgbody').scrollTop : 0;
	let body = '';
	if (v.tab === 'packs') body = TCG.packsHTML();
	else if (v.tab === 'binder') body = await TCG.binderHTML();
	else if (v.tab === 'trades') body = await TCG.tradesHTML();
	if (TCG.box !== box || gen !== TCG._drawGen) return;
	card.innerHTML = `<div class="tcghead">
			<h2>Cards</h2>
			<div class="tcgbp">${TCG.test() ? '<b>∞</b> test packs' : `<b>${st.bp}</b> BP`}</div>
			<button class="chip" id="tcgClose" aria-label="Close">✕</button>
		</div>
		<div class="tcgtabs">${[['packs', 'Packs'], ['binder', 'Binder'], ['trades', `Trades${(TCG.incoming || []).length ? ` (${TCG.incoming.length})` : ''}`]].map(([k, n]) => `<button class="chip ${v.tab === k ? 'on primary' : ''}" data-ttab="${k}">${n}</button>`).join('')}
			${free ? '<span class="tcgfree">🎁 Free pack ready: pick any set</span>' : ''}</div>
		${TCG.test() ? `<div class="tcgtest"><b>Test collection</b> · preview link only, unlimited free packs. Your real collection, BP and the group's Cards tab aren't touched. <button id="tcgReset">Empty test collection</button></div>` : ''}
		<div class="tcgbody">${body}</div>
		<div class="note tcgfoot">Battle Points: ${TCG.WIN} a win, ${TCG.LOSS} a loss vs friends; vs Claudio ${Object.entries(TCG.CPU).map(([k, [w, l]]) => `${k} ${w}/${l}`).join(', ')} (win/loss; a Hard or Expert win adds a free pack), +${TCG.DAILY_BONUS} for your first match each day. Daily check-in, your partner Pokémon, finished sets and every 100 cards pay too. A pack is ${TCG.PACK_PRICE} BP, and you get ${TCG.FREE_DAY} free a day (they save up). Every ${TCG.PITY_NEW}th pack of a set has a card you're missing; long runs without a special card end with one; any missing card can be crafted.</div>${TCG.streakHTML()}`;
	card.querySelector('.tcgbody').scrollTop = keepScroll;
	const q = s => card.querySelectorAll(s);
	card.querySelector('#tcgClose').onclick = TCG.close;
	const reset = card.querySelector('#tcgReset');
	if (reset) reset.onclick = async () => { if (!confirm('Empty the test collection? (Your real collection is not affected.)')) return; TCG.st = { ...TCG.fresh(), starter: true }; try { if (TCG.uid()) await TCG.db.ref().set(TCG.st); else await TCG.db.write({}); } catch (e) { console.warn(e); } toast('Test collection emptied'); TCG.draw(); TCG.button(); };
	q('[data-ttab]').forEach(b => b.onclick = () => { TCG.view.tab = b.dataset.ttab; TCG.draw(); });
	TCG.bind(card);
};
TCG.bind = card => {
	const q = s => card.querySelectorAll(s), v = TCG.view;
	const search = card.querySelector('#tcgSearch');
	if (search) search.oninput = () => { v.q = search.value; const pos = search.selectionStart; TCG.draw().then(() => { const s = TCG.box && TCG.box.querySelector('#tcgSearch'); if (s) { s.focus(); s.setSelectionRange(pos, pos); } }); };
	// one Open button per set: it asks how many (1 by default), or opens straight away when only one is possible
	q('[data-buy]').forEach(b => b.onclick = () => TCG.chooseCount(b.dataset.buy));
	q('[data-binder]').forEach(b => b.onclick = () => { v.tab = 'binder'; v.set = b.dataset.binder; TCG.draw(); });
	const pick = card.querySelector('#tcgSetPick');
	if (pick) pick.onchange = () => { v.set = pick.value; TCG.draw(); };
	if (typeof BADGES !== 'undefined') BADGES.bindSet(card);
	q('[data-card]').forEach(b => b.onclick = () => TCG.zoom(b.dataset.card));
	const sellAll = card.querySelector('#tcgSellAll');
	if (sellAll) sellAll.onclick = async () => { if (confirm(`Sell every duplicate in this set for ${sellAll.dataset.bp} BP? You keep one of each.`)) { await TCG.sellAllInSet(v.set); } };
	const every = card.querySelector('#tcgSellEvery');
	if (every) every.onclick = () => TCG.sellAllDialog();
	const own = card.querySelector('#tcgOwnOnly');
	if (own) own.onchange = () => { v.ownOnly = own.checked; TCG.draw(); };
	TCG.bindTrades(card);
};
TCG.packsHTML = () => {
	const st = TCG.st, v = TCG.view, test = TCG.test(), bank = TCG.freeCount(), free = test || bank > 0, q = v.q.trim().toLowerCase();
	const sets = TCG.sets.filter(s => s.shop !== false).filter(s => !q || s.name.toLowerCase().includes(q) || s.series.toLowerCase().includes(q)).slice().reverse();
	const bySeries = [];
	for (const s of sets) { let g = bySeries.find(x => x.series === s.series); if (!g) bySeries.push(g = { series: s.series, sets: [] }); g.sets.push(s); }
	const ws = TCG.weekSet(), wl = ws ? TCG.weekLeft(ws.id) : 0;
	return `${TCG.rewardsBar ? TCG.rewardsBar() : ''}
		${ws ? `<div class="tcgweek">⭐ <b>Set of the week: ${tcgEsc(ws.name)}</b> <span class="note">${wl ? `${wl} pack${wl > 1 ? 's' : ''} left at ${TCG.weekPriceOf(ws.id)} BP this week` : 'all cheap packs used this week'}</span>${wl || free ? `<button class="primary" data-buy="${ws.id}">Open</button>` : ''}</div>` : ''}
		<input id="tcgSearch" class="tcgsearch" placeholder="Search sets (e.g. Base, Evolving Skies, Scarlet)" value="${tcgEsc(v.q)}">
		${bySeries.map(g => `<h3 class="tcgseries">${tcgEsc(g.series)}</h3><div class="tcgsets">${g.sets.map(s => {
			const own = TCG.progress(s), pct = Math.floor(own / s.cards * 100), pity = (st.pity || {})[s.id] || { n: 0 }, toNew = TCG.PITY_NEW - (pity.n % TCG.PITY_NEW), price = TCG.weekLeft(s.id) ? TCG.weekPriceOf(s.id) : TCG.priceOf(s.id);
			return `<div class="tcgset">
				<div class="tcglogo">${s.logo ? `<img src="${tcgEsc(s.logo)}" alt="" loading="lazy" onerror="this.replaceWith(document.createTextNode(''))">` : ''}</div>
				<div class="tcgsetname"><b>${ws && ws.id === s.id ? '⭐ ' : ''}${tcgEsc(s.name)}</b><span class="note">${s.date.slice(0, 4)} · ${TCG.packSize(s)} cards a pack · ${own}/${s.cards} (${pct}%)${own && own < s.cards ? ` · new card guaranteed in ${toNew} pack${toNew > 1 ? 's' : ''}` : ''}${TCG.packStatLine ? (l => l ? `<br>📦 ${l}` : '')(TCG.packStatLine(st, s.id)) : ''}</span></div>
				<div class="tcgbar"><i style="width:${pct}%"></i></div>
				<div class="tcgsetbtns">${free ? `<button class="primary" data-buy="${s.id}" data-free="1">${test ? 'Open (test)' : `Open free${bank > 1 ? ` (${bank})` : ''}`}</button>` : `<button class="primary" data-buy="${s.id}"${st.bp < price ? 'disabled' : ''}>Open · ${price} BP</button>`}
				<button data-binder="${s.id}" title="See this set in your binder">Binder</button></div>
			</div>`;
		}).join('')}</div>`).join('') || '<div class="sub center">No set matches that search.</div>'}`;
};
TCG.binderHTML = async () => {
	const v = TCG.view, sets = TCG.sets.slice().reverse();
	if (!v.set) { const owned = sets.find(s => TCG.progress(s) > 0); v.set = (owned || sets[0]).id; }
	const set = TCG.sets.find(s => s.id === v.set), cards = await TCG.loadSet(set.id), st = TCG.st;
	let dupeBP = 0;
	for (const c of cards) { const extra = (st.cards[c.i] || 0) - 1; if (extra > 0) dupeBP += extra * TCG.sellValue(c); }
	const own = TCG.progress(set);
	const shown = v.ownOnly ? cards.filter(c => st.cards[c.i]) : cards;
	return `<div class="tcgbinderbar">
			${typeof BADGES !== 'undefined' && !TCG.test() ? BADGES.setHTML(set.id) : ''}
			<select id="tcgSetPick">${sets.map(s => `<option value="${s.id}" ${s.id === set.id ? 'selected' : ''}>${tcgEsc(s.name)} (${TCG.progress(s)}/${s.cards})</option>`).join('')}</select>
			<span class="note">${own}/${cards.length} collected</span>
			<label class="note"><input type="checkbox" id="tcgOwnOnly" ${v.ownOnly ? 'checked' : ''}> Only cards I have</label>
			${dupeBP ? `<button id="tcgSellAll" data-bp="${dupeBP}">Sell duplicates · +${dupeBP} BP</button>` : ''}
			${Object.values(st.cards).some(n => n > 1) ? '<button id="tcgSellEvery" title="Sell the duplicates of every set at once">Sell all duplicates (every set)</button>' : ''}
		</div>
		<div class="tcggrid">${shown.map(c => { const n = st.cards[c.i] || 0; return `<button class="tcgslot ${n ? 'own' : 'miss'} t${c.t}" data-card="${c.i}" title="${tcgEsc(c.n)} · ${tcgEsc(c.r)} · #${tcgEsc(c.no)}">
			<img src="${tcgEsc(!n && TCG.isPromo && TCG.isPromo(c) && !TCG.promoSeen(c.i) ? 'tcg/img/back.jpg' : c.img)}" alt="${!n && TCG.isPromo && TCG.isPromo(c) && !TCG.promoSeen(c.i) ? 'Face down' : tcgEsc(c.n)}" loading="lazy">${n > 1 ? `<b class="tcgcount">×${n}</b>` : ''}${(st.showcase || []).includes(c.i) ? '<b class="tcgpinmark">📌</b>' : ''}</button>`; }).join('') || '<div class="sub center">None yet: open a pack of this set.</div>'}</div>`;
};
// a card up close: rarity, how many you have, sell / pin / trade
// (over the pack results too: opts.over = the opening screen; closing goes back to it without redrawing)
TCG.zoom = async (id, opts = {}) => {
	const set = TCG.setOf(id);
	if (!set) return;
	const cards = await TCG.loadSet(set.id), c = cards.find(x => x.i === id);
	if (!c) return;
	const n = TCG.st.cards[id] || 0, pinned = (TCG.st.showcase || []).includes(id);
	// a card you're missing: which friends have it (spares first), with a button to ask for it
	const holders = !n && !opts.over && TCG.uid() && !TCG.test() && typeof GROUP !== 'undefined' && GROUP.players
		? GROUP.players.filter(p => p.uid !== TCG.uid()).map(p => ({ p, x: TCG.ownOf(p)[id] || 0 })).filter(h => h.x).sort((a, b) => b.x - a.x) : [];
	const z = document.createElement('div');
	z.className = 'tcgzoom';
	const foil = TCG.rank(c.t) >= 3 || (opts.rev && n);
	// a 1-of-1 (tcg-promo.js) you don't have stays face down: only its holder sees it up close
	const promo = TCG.isPromo && TCG.isPromo(c), hidden = promo && !n && !TCG.promoSeen(id), img = hidden ? 'tcg/img/back.jpg' : c.img;
	const nowWith = promo && !n && !hidden && typeof GROUP !== 'undefined' && GROUP.players ? (GROUP.players.find(p => p.uid !== TCG.uid() && TCG.ownOf(p)[id]) || {}).name : '';
	// top: what it is · middle: the card, and what it's worth (tcg-prices.js) · bottom: friends who have it, links, buttons
	z.innerHTML = `<div class="tcgzoomin zv2">
		<div class="tcgzhead"><h3>${hidden ? 'A 1 of 1 card' : tcgEsc(c.n)}</h3>
			<div class="note">${tcgEsc(set.name)} · #${tcgEsc(c.no)} · ${tcgEsc(c.r)} · <span class="tcgzhave">${n ? `You have <b>${n}</b>` : hidden ? 'Only one exists. It can only be traded.' : promo ? `Once in your binder${nowWith ? ` · now with ${tcgEsc(nowWith)}` : ''}` : 'Not in your binder yet'}</span></div>${promo && !hidden ? `<div class="note">Original trainer: <span class="tcgot">${tcgEsc(c.ot)}</span></div>` : ''}</div>
		<div class="tcgzmid">
			<div class="tcgtilt ${n || hidden ? '' : 'miss'} ${foil && !hidden ? 'foil' : ''}" style="background-image:url('${tcgEsc(img).replace(/'/g, '%27')}')"><img class="tcgbig" src="${tcgEsc(hidden ? img : TCG.big(img))}" alt="${hidden ? 'Face down' : tcgEsc(c.n)}" draggable="false"><i class="tcgtiltshine"></i></div>
			${promo ? '<div class="tcgprice tcgpriceless"><b>Priceless</b><div class="note">1 of 1: it can be traded, never sold</div></div>' : TCG.priceHTML ? '<div class="tcgprice"><span class="note">Loading prices…</span></div>' : ''}
		</div>
		${holders.length ? `<div class="tcgholders"><div class="note">Friends who have it:</div>${holders.map(h => `<button data-zask="${tcgEsc(h.p.uid)}">🤝 ${tcgEsc(h.p.name || 'Player')} <span class="note">${h.x > 1 ? `${h.x} (spare)` : 'their only copy'}</span></button>`).join('')}</div>` : ''}
		<div class="tcgzfoot"><div class="tcgplinks"></div>
			<div class="tcgzoombtns">
				${n > 1 ? `<button id="zSell">Sell 1 · +${TCG.sellValue(c)} BP</button>` : ''}
				${!n && !opts.over && !promo ? `<button id="zCraft" ${TCG.test() || TCG.st.bp >= TCG.craftPrice(c) ? '' : 'disabled'} title="Make this card with Battle Points">🔨 Craft · ${TCG.test() ? 'free (test)' : `${TCG.craftPrice(c).toLocaleString()} BP`}</button>` : ''}
				${n ? `<button id="zPin">${pinned ? 'Unpin from profile' : '📌 Pin to profile'}</button>` : ''}
				<button id="zClose" class="primary">Close</button>
			</div></div></div>`;
	z.onclick = ev => { if (ev.target === z) close(); };
	const close = () => { z.remove(); if (!opts.over && TCG.box) TCG.draw(); };
	// from home or a profile (the Cards window isn't open): over the whole page
	if (!opts.over && !TCG.box) z.classList.add('tcgzfix');
	(opts.over || TCG.box || document.body).appendChild(z);
	// the card follows the mouse (or a finger): it tilts in 3D and the shine moves across it
	const tilt = z.querySelector('.tcgtilt');
	const move = e => {
		const r = tilt.getBoundingClientRect(), px = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), py = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
		tilt.style.setProperty('--ry', ((px - 0.5) * 24).toFixed(1) + 'deg'); tilt.style.setProperty('--rx', ((0.5 - py) * 20).toFixed(1) + 'deg');
		tilt.style.setProperty('--sx', (px * 100).toFixed(0) + '%'); tilt.style.setProperty('--sy', (py * 100).toFixed(0) + '%'); tilt.classList.add('on');
	};
	const rest = () => { tilt.style.setProperty('--ry', '0deg'); tilt.style.setProperty('--rx', '0deg'); tilt.classList.remove('on'); };
	if (!(typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches)) {
		tilt.addEventListener('pointermove', move); tilt.addEventListener('pointerdown', move);
		tilt.addEventListener('pointerleave', rest); tilt.addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') rest(); });
	}
	z.querySelector('#zClose').onclick = close;
	// ask a friend for it: a new trade with this card already in "you ask for"
	z.querySelectorAll('[data-zask]').forEach(b => b.onclick = () => { const open = !!TCG.box; z.remove(); TCG.view.tab = 'trades'; TCG.view.trade = { friend: b.dataset.zask, give: [], want: [TCG.brief(c)], myFilter: 'need', theirFilter: 'need' }; TCG.view.tq = ''; if (open) TCG.draw(); else { document.querySelectorAll('.modal.groupm').forEach(m => m.remove()); TCG.open('trades'); } });
	if (z.querySelector('#zSell')) z.querySelector('#zSell').onclick = () => { TCG.sell(c, 1); close(); };
	if (z.querySelector('#zCraft')) z.querySelector('#zCraft').onclick = () => { if (!confirm(`Craft ${c.n} for ${TCG.test() ? 'free (test)' : `${TCG.craftPrice(c)} BP`}?`)) return; if (TCG.craft(c)) close(); };
	if (z.querySelector('#zPin')) z.querySelector('#zPin').onclick = () => { pinned ? TCG.unpin(c) : TCG.pin(c); close(); };
	if (TCG.pricePanel && !promo) TCG.pricePanel(z, c, set);
};

// ---------- opening a pack ----------
TCG.openPack = (setId, free) => TCG.openPacks(setId, 1, free);
// opening packs (cutting, the card stack, sounds): tcg-open.js
// how many packs? (the Open button on each set)
TCG.chooseCount = setId => {
	const set = TCG.sets.find(s => s.id === setId), test = TCG.test(), bank = TCG.freeCount(), freeNow = bank > 0, max = TCG.maxPacks(true, setId);
	const canBox = test || TCG.st.bp >= TCG.boxPriceOf(setId);
	if (max < 1) { toast(`A pack costs ${TCG.priceOf(setId)} BP. Win matches to earn more.`); return; }
	if (max === 1 && !canBox) return TCG.openPacks(setId, 1, freeNow); // nothing to choose
	let n = Math.min(max, TCG.view.lastCount || 1);
	const z = document.createElement('div');
	z.className = 'tcgzoom tcgcount';
	TCG.box.appendChild(z);
	const draw = () => {
		const pc = TCG.packCost(setId, n, true), useFree = test ? n : pc.freeN, cost = pc.cost, weekLeft = TCG.weekLeft(setId);
		z.innerHTML = `<div class="tcgcountin" role="dialog" aria-label="How many packs">
			<h3>${tcgEsc(set.name)}</h3>
			<div class="note">How many packs? ${test ? 'Test packs are free.' : `You have ${TCG.st.bp} BP · ${TCG.priceOf(setId)} BP a pack${weekLeft ? ` (⭐ set of the week: ${weekLeft} more at ${TCG.weekPriceOf(setId)})` : ''}${freeNow ? ` · your ${bank} saved free pack${bank > 1 ? 's come' : ' comes'} first` : ''}.`}</div>
			<div class="tcgstep"><button id="cMinus" aria-label="One less" ${n <= 1 ? 'disabled' : ''}>−</button><input id="cN" type="number" min="1" max="${max}" value="${n}" aria-label="Number of packs"><button id="cPlus" aria-label="One more" ${n >= max ? 'disabled' : ''}>+</button></div>
			<div class="tcgchips">${[1, 5, 10, max].filter((v, i, a) => v <= max && a.indexOf(v) === i).map(v => `<button class="chip ${v === n ? 'on' : ''}" data-cn="${v}">${v === max && ![1, 5, 10].includes(v) ? `Max (${v})` : v}</button>`).join('')}</div>
			<div class="tcgcost">${n} pack${n > 1 ? 's' : ''} · <b>${test ? 'free (test)' : cost ? `${useFree ? `${useFree} free + ` : ''}${cost} BP` : 'free'}</b>${!test && cost ? ` <span class="note">(${TCG.st.bp - cost} BP left)</span>` : ''}</div>
			<div class="tcgzoombtns"><button class="primary" id="cGo">Open ${n} pack${n > 1 ? 's' : ''}</button><button id="cCancel">Cancel</button></div>
			<div class="tcgboxrow"><button id="cBox" ${canBox ? '' : 'disabled'}>📦 Booster box · ${TCG.BOX.packs} packs · ${test ? 'free (test)' : `${TCG.boxPriceOf(setId).toLocaleString()} BP`}</button><span class="note">${TCG.boxPriceOf(setId) / TCG.BOX.packs} BP a pack instead of ${TCG.priceOf(setId)}${canBox ? '' : ` · you have ${TCG.st.bp}`}</span></div></div>`;
		const set_ = v => { n = Math.max(1, Math.min(max, Math.floor(Number(v)) || 1)); draw(); };
		z.querySelector('#cMinus').onclick = () => set_(n - 1);
		z.querySelector('#cPlus').onclick = () => set_(n + 1);
		z.querySelector('#cN').onchange = e => set_(e.target.value);
		z.querySelectorAll('[data-cn]').forEach(b => b.onclick = () => set_(b.dataset.cn));
		z.querySelector('#cCancel').onclick = () => z.remove();
		z.querySelector('#cGo').onclick = () => { TCG.view.lastCount = n; z.remove(); TCG.openPacks(setId, n, freeNow); };
		z.querySelector('#cBox').onclick = () => { z.remove(); TCG.openPacks(setId, TCG.BOX.packs, false, { box: true }); };
	};
	z.onclick = ev => { if (ev.target === z) z.remove(); };
	draw();
	setTimeout(() => { const g = z.querySelector('#cGo'); if (g) g.focus(); }, 50);
};
TCG.sparkle = (root, n) => {
	if (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
	for (let k = 0; k < n; k++) {
		const s = document.createElement('i');
		s.className = 'tcgspark';
		s.style.left = (Math.random() * 100) + '%'; s.style.top = (Math.random() * 70 + 10) + '%';
		s.style.animationDelay = (Math.random() * 0.6) + 's';
		s.style.background = ['#ffe066', '#ff8fd8', '#8fe9ff', '#b8ff8f', '#fff'][k % 5];
		root.appendChild(s);
		setTimeout(() => s.remove(), 1800);
	}
};

// ---------- trading ----------
// 1. You pick a friend, cards of yours to give and cards from their duplicates to get. Sending puts your cards in the
//    trade (they leave your binder).  2. They accept (their cards go out, yours come in) or decline.
// 3. Your browser finishes it: on accept you get their cards; on decline (or if you cancel) yours come back.
TCG.trades = {
	col: () => ACCOUNT.db.collection('trades'),
	async create(t) { return (await TCG.trades.col().add(t)).id; },
	// a status change only if it's still in the expected state (so a cancel and an accept can't both happen)
	async move(id, from, to) {
		const ref = TCG.trades.col().doc(id);
		return ACCOUNT.db.runTransaction(async tx => {
			const d = (await tx.get(ref)).data();
			if (!d || d.status !== from) return null;
			tx.update(ref, { status: to, updated: Date.now() });
			return d;
		});
	},
	// the sender writes the offer (and can pick its id): a safe id, a known status, and cards only from the card data
	watch(field, cb) { return TCG.trades.col().where(field, '==', TCG.uid()).onSnapshot(s => cb(s.docs.filter(d => CLEAN.tradeOk(d.id)).map(d => CLEAN.trade(d.id, d.data()))), e => console.warn('trades watch', e.code || e)); },
};
TCG.incoming = []; TCG.outgoing = [];
// a trade's cards: ids (or, in older trades, card briefs) → full cards, loading their sets
TCG.tid = x => { const i = typeof x === 'string' ? x : x && x.i; return typeof i === 'string' ? CLEAN.id(i) : null; };
TCG.tradeIds = list => (Array.isArray(list) ? list : []).map(TCG.tid).filter(Boolean);
TCG.cardById = id => { const sid = TCG.setIdOf(id); return (TCG.cards[sid] || []).find(x => x.i === id); };
TCG.tradeCards = async list => {
	const ids = TCG.tradeIds(list);
	await Promise.all([...new Set(ids.map(TCG.setIdOf))].map(sid => TCG.loadSet(sid).catch(() => null)));
	return ids.map((id, k) => { const c = TCG.cardById(id), o = list[k]; return c ? TCG.brief(c) : (o && typeof o === 'object' ? CLEAN.card(o) : { i: id, n: id, img: '', t: 'C', r: '' }); });
};
TCG.countIds = ids => { const m = {}; for (const id of ids) m[id] = (m[id] || 0) + 1; return m; };
TCG.cardsWord = n => `${n.toLocaleString()} card${n === 1 ? '' : 's'}`;
TCG.startTrades = () => {
	if (!TCG.uid() || TCG.tradesOn || TCG.test()) return;
	TCG.tradesOn = true;
	TCG.trades.watch('to', list => { TCG.incoming = list.filter(t => t.status === 'open').sort((a, b) => b.created - a.created); TCG.received = list; TCG.refresh(); });
	TCG.trades.watch('from', list => { TCG.outgoing = list.sort((a, b) => b.created - a.created); TCG.settle(); TCG.refresh(); });
};
// finish trades you sent once they're answered (or cancelled): cards in or back
TCG.settle = async () => {
	for (const t of TCG.outgoing) {
		if (t.status !== 'accepted' && t.status !== 'declined') continue;
		if (TCG.settling && TCG.settling.has(t.id)) continue;
		(TCG.settling = TCG.settling || new Set()).add(t.id);
		try {
			const d = await TCG.trades.move(t.id, t.status, t.status === 'accepted' ? 'done' : 'closed');
			if (!d) continue;
			const back = TCG.tradeIds(t.status === 'accepted' ? t.want : t.give);
			TCG.apply({ cards: TCG.countIds(back) }, t.status === 'accepted' ? `🤝 ${TCG.who(t.toName, t.to)} accepted your trade: ${TCG.cardsWord(back.length)} added to your binder` : `${TCG.who(t.toName, t.to)} declined your trade; your cards are back`);
		} catch (e) { console.warn('settle', e.code || e); }
	}
};
TCG.sendTrade = async (friend, give, want) => {
	const gi = TCG.tradeIds(give), wi = TCG.tradeIds(want), need = TCG.countIds(gi);
	if (!gi.length && !wi.length) throw new Error('Pick some cards first.');
	if (gi.length > TCG.TRADE_MAX || wi.length > TCG.TRADE_MAX) throw new Error(`At most ${TCG.TRADE_MAX.toLocaleString()} cards a side.`);
	for (const id in need) if ((TCG.st.cards[id] || 0) < need[id]) { const c = TCG.cardById(id); throw new Error(`You don't have enough ${c ? c.n : id}.`); }
	const t = { from: TCG.uid(), fromName: TCG.myName(), to: friend.uid, toName: friend.name, give: gi, want: wi, status: 'open', created: Date.now(), updated: Date.now() };
	const id = await TCG.trades.create(t);
	const out = {};
	for (const k in need) out[k] = -need[k];
	TCG.apply({ cards: out }, `Trade offer sent to ${friend.name}`);
	return id;
};
TCG.answerTrade = async (t, accept) => {
	const wn = TCG.countIds(TCG.tradeIds(t.want));
	if (accept) for (const id in wn) if ((TCG.st.cards[id] || 0) < wn[id]) { const c = TCG.cardById(id); toast(`You no longer have ${c ? c.n : 'one of the cards'} to trade.`); return; }
	const d = await TCG.trades.move(t.id, 'open', accept ? 'accepted' : 'declined');
	if (!d) { toast('That trade was already cancelled or answered.'); return; }
	if (accept) {
		const ch = {};
		for (const id of TCG.tradeIds(t.want)) ch[id] = (ch[id] || 0) - 1;
		for (const id of TCG.tradeIds(t.give)) ch[id] = (ch[id] || 0) + 1;
		TCG.apply({ cards: ch }, `🤝 Trade done with ${TCG.who(t.fromName, t.from)}`);
	} else toast(`Declined ${TCG.who(t.fromName, t.from)}'s trade`);
};
TCG.cancelTrade = async t => {
	const d = await TCG.trades.move(t.id, 'open', 'cancelled');
	if (!d) { toast('Too late: it was already answered.'); return; }
	TCG.apply({ cards: TCG.countIds(TCG.tradeIds(t.give)) }, 'Trade cancelled; your cards are back');
};
// a trade side: up to 12 cards as pictures; more as one line per set (rarest first), each opening to its cards
TCG.tradeSide = list => {
	if (list.length <= 12) return TCG.cardsRow(list);
	const by = new Map();
	for (const c of list) { const sid = TCG.setIdOf(c.i); if (!by.has(sid)) by.set(sid, []); by.get(sid).push(c); }
	return `<div class="tcgsideset"><div class="note">${TCG.cardsWord(list.length)} from ${by.size} set${by.size > 1 ? 's' : ''}</div>${[...by].map(([sid, cs]) => {
		const set = (TCG.sets || []).find(s => s.id === sid), hits = cs.filter(c => TCG.rank(c.t) >= 4).length;
		return `<details><summary>${tcgEsc(set ? set.name : sid)} · <b>${cs.length}</b>${hits ? ` <span class="note">(${hits} hit${hits > 1 ? 's' : ''})</span>` : ''}</summary>${TCG.cardsRow(cs.sort((a, b) => TCG.rank(b.t) - TCG.rank(a.t)))}</details>`;
	}).join('')}</div>`;
};
TCG.cardsRow = list => `<div class="tcgrow">${list.map(c => `<img class="t${tcgEsc(c.t)}" src="${tcgEsc(c.img)}" alt="${tcgEsc(c.n)}" title="${tcgEsc(c.n)} · ${tcgEsc(c.r)}">`).join('') || '<span class="note">nothing</span>'}</div>`;
TCG.tradesHTML = async () => {
	if (TCG.test()) return '<div class="sub center" style="padding:20px">Trading is off in the test collection. Use the live site to trade real cards.</div>';
	if (!TCG.uid()) return '<div class="sub center" style="padding:20px">Sign in to trade with friends.</div>';
	TCG.startTrades();
	const v = TCG.view;
	if (v.trade) return TCG.newTradeHTML();
	const open = TCG.outgoing.filter(t => t.status === 'open');
	const past = [...TCG.outgoing, ...(TCG.received || [])].filter(t => t.status !== 'open').sort((a, b) => b.updated - a.updated).slice(0, 10);
	const R = {}; // resolved cards per trade
	for (const t of [...TCG.incoming, ...open, ...past]) R[t.id] = { give: await TCG.tradeCards(t.give), want: await TCG.tradeCards(t.want) };
	const side = (t, k) => TCG.tradeSide(R[t.id][k]);
	const names = cs => (cs.length > 6 ? TCG.cardsWord(cs.length) : cs.map(c => tcgEsc(c.n)).join(', ') || 'nothing');
	const label = { done: 'done', closed: 'declined', accepted: 'accepted', declined: 'declined', cancelled: 'cancelled' };
	return `<div class="seat-row" style="justify-content:flex-start"><button class="primary" id="tNew">New trade</button></div>
		<h3 class="tcgseries">Offers for you</h3>
		${TCG.incoming.length ? TCG.incoming.map(t => `<div class="tcgtrade"><div><b>${tcgEsc(TCG.who(t.fromName, t.from))}</b> offers</div>${side(t, 'give')}
			<div>for your</div>${side(t, 'want')}
			<div class="seat-row" style="justify-content:flex-start"><button class="primary" data-taccept="${t.id}">Accept</button><button data-tdecline="${t.id}">Decline</button></div></div>`).join('') : '<div class="note">No offers right now.</div>'}
		<h3 class="tcgseries">Your offers</h3>
		${open.length ? open.map(t => `<div class="tcgtrade"><div>To <b>${tcgEsc(TCG.who(t.toName, t.to))}</b>: you give</div>${side(t, 'give')}<div>for</div>${side(t, 'want')}
			<div class="seat-row" style="justify-content:flex-start"><span class="note">Waiting for an answer. Your cards are held in the offer.</span><button data-tcancel="${t.id}">Cancel</button></div></div>`).join('') : '<div class="note">None waiting.</div>'}
		${past.length ? `<h3 class="tcgseries">Recent</h3>${past.map(t => `<div class="note">${t.from === TCG.uid() ? `You → ${tcgEsc(TCG.who(t.toName, t.to))}` : `${tcgEsc(TCG.who(t.fromName, t.from))} → you`}: ${names(R[t.id].give)} for ${names(R[t.id].want)} · ${label[t.status] || t.status}</div>`).join('')}` : ''}`;
};
// a friend's collection from their shared summary: { id: count }
TCG.ownOf = p => {
	const t = (p && p.tcg) || {}, out = {};
	if (typeof t.own === 'string' && t.own) for (const part of t.own.split(',')) { const k = part.lastIndexOf(':'); out[part.slice(0, k)] = +part.slice(k + 1) || 1; }
	else for (const c of t.dupes || []) out[c.i] = (Number(c.x) || 1) + 1; // older summary: only duplicates were shared
	return out;
};
// cards (full data) for a { id: count } collection, optionally one set only, rarest first
TCG.cardsOf = async (counts, setId) => {
	const out = [], ids = Object.keys(counts);
	for (const s of TCG.sets) {
		if (setId && s.id !== setId) continue;
		if (!ids.some(id => TCG.setIdOf(id) === s.id)) continue;
		for (const c of await TCG.loadSet(s.id)) if (counts[c.i]) out.push({ ...c, x: counts[c.i] });
	}
	return out.sort((a, b) => TCG.rank(b.t) - TCG.rank(a.t) || (b.x - a.x));
};
// trading matches with a friend (from their shared collection): what they have that you're missing, and the reverse
TCG.matches = own => {
	const mine = TCG.st.cards;
	let theyHave = 0, theySpare = 0, youHave = 0, youSpare = 0;
	for (const id in own) if (!mine[id]) { theyHave++; if (own[id] >= 2) theySpare++; }
	for (const id in mine) if (!own[id]) { youHave++; if (mine[id] >= 2) youSpare++; }
	return { theyHave, theySpare, youHave, youSpare };
};
// ⚡ quick picks: one copy of each spare (a card you have 2+ of) the other one is missing, from one set or all, rarest first.
// give: yours they need · want: theirs you need. Uncapped and not paired: the other one sees it all before accepting.
TCG.quickPick = (have, other, setId) => Object.keys(have)
	.filter(id => have[id] >= 2 && !other[id] && (!setId || TCG.setIdOf(id) === setId))
	.map(TCG.cardById).filter(Boolean).sort((a, b) => TCG.rank(b.t) - TCG.rank(a.t)).map(TCG.brief);
TCG.quickSwap = (theirs, mySet, theirSet) => ({ give: TCG.quickPick(TCG.st.cards, theirs, mySet), want: TCG.quickPick(theirs, TCG.st.cards, theirSet) });
// cards load per set: make sure both collections' sets are in memory (for the quick swap and the counts)
TCG.loadSetsOf = async (...counts) => { const sids = new Set(); for (const c of counts) for (const id in c) sids.add(TCG.setIdOf(id)); await Promise.all([...sids].map(sid => TCG.loadSet(sid).catch(() => null))); };
// a new offer: friend → your cards → any of their cards (nothing moves until they accept)
TCG.newTradeHTML = async () => {
	const tr = TCG.view.trade, me = TCG.uid();
	const friends = GROUP.players.filter(p => p.uid !== me);
	if (!tr.friend) return `<h3 class="tcgseries">Trade with…</h3><div class="tcgfriends">${friends.map(p => { const own = TCG.ownOf(p), n = Object.keys(own).length, m = TCG.matches(own); return `<button data-tfriend="${tcgEsc(p.uid)}" ${n ? '' : 'disabled'}>${GROUP.favHTML ? GROUP.favHTML(p.uid) : ''}${tcgEsc(p.name || 'Player')} <span class="note">${n ? `🎯 has <b>${m.theyHave}</b> you need${m.theySpare ? ` (${m.theySpare} spare)` : ''} · needs <b>${m.youHave}</b> of yours${m.youSpare ? ` (${m.youSpare} spare)` : ''}` : 'no cards yet'}</span></button>`; }).join('') || '<div class="note">Nobody else in the group yet.</div>'}</div>
		<button id="tBack">Back</button>`;
	const friend = friends.find(p => p.uid === tr.friend), theirCounts = TCG.ownOf(friend);
	await TCG.loadSetsOf(theirCounts, TCG.st.cards);
	const setOpts = counts => { const ids = Object.keys(counts); return TCG.sets.filter(s => ids.some(id => TCG.setIdOf(id) === s.id)).reverse(); };
	const mineAll = await TCG.cardsOf(TCG.st.cards, tr.mySet), theirsAll = await TCG.cardsOf(theirCounts, tr.theirSet);
	// what's worth trading: cards the other one doesn't have (and of those, spares: copies past the first)
	const mf = tr.myFilter || 'need', tf = tr.theirFilter || 'need';
	const keep = (list, other, f) => f === 'all' ? list : list.filter(c => !other[c.i] && (f === 'need' || c.x >= 2));
	const mine = keep(mineAll, theirCounts, mf), theirs = keep(theirsAll, TCG.st.cards, tf);
	const chips = (side, list, other, cur) => `<span class="tcgfilt">${[['need', side === 'mine' ? 'They need' : 'You need'], ['spare', 'Spares'], ['all', 'All']].map(([k, n]) => `<button class="chip ${cur === k ? 'on primary' : ''}" data-tfilt="${side}|${k}">${n} (${keep(list, other, k).length})</button>`).join('')}</span>`;
	const q = (TCG.view.tq || '').toLowerCase();
	const pickRow = (list, side) => `<div class="tcggrid small">${list.filter(c => !q || c.n.toLowerCase().includes(q)).slice(0, 150).map(c => {
		const k = tr[side].filter(x => x.i === c.i).length;
		return `<button class="tcgslot own t${tcgEsc(c.t)} ${k ? 'picked' : ''}" data-tpick="${side}|${tcgEsc(c.i)}" title="${tcgEsc(c.n)} · ${tcgEsc(c.r)}${c.x === 1 ? ' · only copy' : ''}"><img src="${tcgEsc(c.img)}" alt="${tcgEsc(c.n)}" loading="lazy"><b class="tcgcount">${k ? `${k}/` : ''}${c.x}</b>${c.x === 1 ? '<b class="tcglast">only 1</b>' : ''}</button>`;
	}).join('') || `<div class="note">${side === 'give' ? `Nothing of yours here that ${tcgEsc(friend.name)} is missing.` : `${tcgEsc(friend.name)} has nothing here that you're missing.`} Try another filter or set.</div>`}</div>`;
	const setPick = (id, counts, cur) => `<select id="${id}" class="tcgsetsel"><option value="">All sets</option>${setOpts(counts).map(s => `<option value="${s.id}" ${s.id === cur ? 'selected' : ''}>${tcgEsc(s.name)}</option>`).join('')}</select>`;
	TCG.tradeLists = { mine: mineAll, theirs: theirsAll };
	const sw = TCG.quickSwap(theirCounts, tr.mySet, tr.theirSet), setName = id => id ? tcgEsc((TCG.sets.find(s => s.id === id) || {}).name || id) : 'all sets';
	return `<div class="tcgtradehead"><b>Trade with ${tcgEsc(friend.name)}</b> <button id="tBack">Back</button></div>
		<div class="tcgquick"><div class="tcgquickbtns"><button class="primary" id="tQuick" ${sw.give.length || sw.want.length ? '' : 'disabled'}>⚡ Quick swap</button>
			<button id="tQuickGive" ${sw.give.length ? '' : 'disabled'}>Give all ${tcgEsc(friend.name)} needs (${sw.give.length})</button>
			<button id="tQuickWant" ${sw.want.length ? '' : 'disabled'}>Ask for all I need (${sw.want.length})</button></div>
			<span class="note">One copy of each spare the other is missing: <b>${sw.give.length}</b> of yours from ${setName(tr.mySet)}, <b>${sw.want.length}</b> of ${tcgEsc(friend.name)}'s from ${setName(tr.theirSet)}. The sets are the ones picked below. It doesn't have to be even: ${tcgEsc(friend.name)} sees everything before accepting.</span></div>
		<input id="tSearch" class="tcgsearch" placeholder="Search cards by name" value="${tcgEsc(TCG.view.tq || '')}">
		<h3 class="tcgseries">You give (${tr.give.length}) ${setPick('tMySet', TCG.st.cards, tr.mySet)}</h3>${chips('mine', mineAll, theirCounts, mf)}${pickRow(mine, 'give')}
		<h3 class="tcgseries">You ask for, from ${tcgEsc(friend.name)}'s cards (${tr.want.length}) ${setPick('tTheirSet', theirCounts, tr.theirSet)}</h3>${chips('theirs', theirsAll, TCG.st.cards, tf)}${pickRow(theirs, 'want')}
		<div class="tcgtradesum"><div><div class="note">You give · ${TCG.cardsWord(tr.give.length)}</div>${TCG.tradeSide(tr.give)}</div><span>⇄</span><div><div class="note">You get · ${TCG.cardsWord(tr.want.length)}</div>${TCG.tradeSide(tr.want)}</div>
			${tr.give.length || tr.want.length ? '<button id="tClear">Clear both</button>' : ''}</div>
		<button class="primary" id="tSend" ${tr.give.length || tr.want.length ? '' : 'disabled'}>Send offer</button>
		<span class="note">You can offer or ask for any card, even someone's only copy: nothing changes hands unless ${tcgEsc(friend.name)} accepts. Your cards are held in the offer until they answer; cancel anytime before that.</span>`;
};
TCG.bindTrades = card => {
	const q = s => card.querySelectorAll(s), v = TCG.view;
	const byId = id => TCG.incoming.find(t => t.id === id) || TCG.outgoing.find(t => t.id === id);
	q('[data-taccept]').forEach(b => b.onclick = async () => { b.disabled = true; await TCG.answerTrade(byId(b.dataset.taccept), true); TCG.draw(); });
	q('[data-tdecline]').forEach(b => b.onclick = async () => { b.disabled = true; await TCG.answerTrade(byId(b.dataset.tdecline), false); TCG.draw(); });
	q('[data-tcancel]').forEach(b => b.onclick = async () => { b.disabled = true; await TCG.cancelTrade(byId(b.dataset.tcancel)); TCG.draw(); });
	const nw = card.querySelector('#tNew');
	if (nw) nw.onclick = () => { v.trade = { friend: null, give: [], want: [] }; v.tq = ''; TCG.draw(); };
	const ms = card.querySelector('#tMySet'), ths = card.querySelector('#tTheirSet');
	if (ms) ms.onchange = () => { v.trade.mySet = ms.value; TCG.draw(); };
	if (ths) ths.onchange = () => { v.trade.theirSet = ths.value; TCG.draw(); };
	const back = card.querySelector('#tBack');
	if (back) back.onclick = () => { if (v.trade && v.trade.friend) v.trade = { friend: null, give: [], want: [] }; else v.trade = null; TCG.draw(); };
	q('[data-tfriend]').forEach(b => b.onclick = () => { v.trade.friend = b.dataset.tfriend; TCG.draw(); });
	q('[data-tfilt]').forEach(b => b.onclick = () => { const [side, f] = b.dataset.tfilt.split('|'); v.trade[side === 'mine' ? 'myFilter' : 'theirFilter'] = f; TCG.draw(); });
	const qs = card.querySelector('#tQuick');
	const quick = (give, want) => { const f = GROUP.players.find(p => p.uid === v.trade.friend), sw = TCG.quickSwap(TCG.ownOf(f), v.trade.mySet, v.trade.theirSet); if (give) v.trade.give = sw.give; if (want) v.trade.want = sw.want; TCG.draw(); };
	if (qs) qs.onclick = () => quick(true, true);
	const qg = card.querySelector('#tQuickGive'), qw = card.querySelector('#tQuickWant'), clr = card.querySelector('#tClear');
	if (qg) qg.onclick = () => quick(true, false);
	if (qw) qw.onclick = () => quick(false, true);
	if (clr) clr.onclick = () => { v.trade.give = []; v.trade.want = []; TCG.draw(); };
	const ts = card.querySelector('#tSearch');
	if (ts) ts.oninput = () => { v.tq = ts.value; const pos = ts.selectionStart; TCG.draw().then(() => { const s = TCG.box && TCG.box.querySelector('#tSearch'); if (s) { s.focus(); s.setSelectionRange(pos, pos); } }); };
	q('[data-tpick]').forEach(b => b.onclick = () => {
		const [side, id] = b.dataset.tpick.split('|'), list = side === 'give' ? TCG.tradeLists.mine : TCG.tradeLists.theirs;
		const c = list.find(x => x.i === id), k = v.trade[side].filter(x => x.i === id).length;
		if (k < c.x && v.trade[side].length < TCG.TRADE_MAX) v.trade[side].push(TCG.brief(c));
		else v.trade[side] = v.trade[side].filter(x => x.i !== id); // tap again past the max: clear it
		TCG.draw();
	});
	const send = card.querySelector('#tSend');
	if (send) send.onclick = async () => {
		send.disabled = true;
		const friend = GROUP.players.find(p => p.uid === v.trade.friend);
		try { await TCG.sendTrade({ uid: friend.uid, name: friend.name }, v.trade.give, v.trade.want); v.trade = null; }
		catch (e) { toast(String(e.message || e)); }
		TCG.draw();
	};
};

// ---------- profile and group (stage 2) ----------
TCG.profileHTML = (look, mine) => {
	const t = look && look.tcg;
	if (!t || !t.unique) return '';
	// your own: straight from your collection, so a swap or a new pin shows at once
	const own = mine && TCG.st && (TCG.st.showcaseCards || []).filter(c => TCG.st.cards[c.i]).slice(0, TCG.SHOWCASE_MAX);
	if (own && own.length) t.showcase = own;
	const cards = (t.showcase && t.showcase.length ? t.showcase : t.best || []).slice(0, TCG.SHOWCASE_MAX), pinned = !!(t.showcase && t.showcase.length);
	return `<div class="psection"><h3>Cards</h3>
		<div class="note">${Number(t.unique) || 0} different cards · ${Number(t.total) || 0} in total${Number(t.sets) ? ` · ${Number(t.sets)} set${t.sets > 1 ? 's' : ''} complete` : ''}</div>
		${cards.length ? `<div class="tcgshow">${cards.map(c => `<button class="tcgshowc" data-scard="${tcgEsc(c.i)}" ${mine && pinned ? 'data-pin="1"' : ''} title="${tcgEsc(c.n)} · ${tcgEsc(c.r)}"><img class="t${tcgEsc(c.t)} ${TCG.rank(c.t) >= 3 ? 'holo' : ''}" src="${tcgEsc(TCG.big(c.img))}" alt="${tcgEsc(c.n)}" draggable="false"></button>`).join('')}</div>
			<div class="note">${pinned ? `Pinned cards${mine && cards.length > 1 ? ' · tap one to see it up close, drag one onto another to swap them' : ''}` : 'Best pulls'}</div>` : ''}</div>`;
};
TCG.groupHTML = (people, names, me) => {
	const v = GROUP.view, sort = v.csort || 'unique';
	const rows = people.map(uid => ({ uid, t: GROUP.lookOf(uid).tcg })).filter(r => r.t && r.t.unique)
		.sort((a, b) => (b.t[sort] || 0) - (a.t[sort] || 0));
	return `<div class="gtools"><span class="note">Sort by</span> ${[['unique', 'Different cards'], ['total', 'Total cards'], ['sets', 'Sets complete']].map(([k, n]) => `<button class="chip ${sort === k ? 'on' : ''}" data-csort="${k}">${n}</button>`).join('')}</div>
		${rows.length ? `<table class="gtable"><thead><tr><th>#</th><th>Player</th><th>Different</th><th>Total</th><th>Sets</th><th>Best pull</th></tr></thead>
		<tbody>${rows.map((r, i) => { const b = (r.t.best || [])[0]; return `<tr class="${r.uid === me ? 'me' : ''}"><td>${i + 1}</td><td><button class="linkish gname" data-gplayer="${tcgEsc(r.uid)}">${GROUP.favHTML(r.uid)}${tcgEsc(names[r.uid] || 'Player')}</button></td>
			<td>${Number(r.t.unique) || 0}</td><td>${Number(r.t.total) || 0}</td><td>${Number(r.t.sets) || 0}</td><td>${b ? `<img class="gbest t${tcgEsc(b.t)}" src="${tcgEsc(b.img)}" alt="" title="${tcgEsc(b.n)} · ${tcgEsc(b.r)}"> <span class="note">${tcgEsc(b.n)}</span>` : '<span class="note">–</span>'}</td></tr>`; }).join('')}</tbody></table>`
		: '<div class="sub center" style="padding:16px">Nobody has opened a pack yet. Open the 🃏 button at the top.</div>'}
		<div class="note">Win matches for Battle Points, then open packs of any set from the 🃏 button.</div>`;
};

TCG.startRest = () => { if (TCG.startedRest) return; TCG.startedRest = true; TCG.startTrades(); TCG.summarySoon(); TCG.refresh(); };
TCG.start = () => {
	if (TCG.started || typeof document === 'undefined') return;
	TCG.started = true;
	TCG.load().then(st => { if (st) TCG.startRest(); }); // (if this load fails, the retry in TCG.load starts them)
};

// ---------- looks ----------
if (typeof document !== 'undefined') (function () {
	const css = document.createElement('style');
	css.textContent = `
.tcgbtn { position: relative; }
.tcgdot { position: absolute; top: 3px; right: 3px; width: 8px; height: 8px; border-radius: 50%; background: #ff5a5a; box-shadow: 0 0 0 2px var(--panel, #1d2440); }
.modal .modal-card.tcgcard { width: min(1040px, calc(96vw / var(--ui, 1))); max-width: none; height: min(88vh, 900px); display: flex; flex-direction: column; text-align: left; padding-bottom: 10px; position: relative; overflow: hidden; }
.tcghead { display: flex; align-items: center; gap: 12px; }
.tcghead h2 { margin: 0; flex: 1; }
.tcgbp { font-size: 18px; } .tcgbp b { font-size: 24px; color: #f8d030; }
.tcgtabs { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; margin: 8px 0; }
.tcgfree { margin-left: auto; font-size: 13px; color: #f8d030; }
.tcgbody { flex: 1; overflow-y: auto; overflow-x: hidden; padding-right: 4px; }
.tcgfoot { margin-top: 6px; }
.tcgstreak { margin-top: 4px; }
.tcgtest { background: rgba(248,208,48,.12); border: 1px solid rgba(248,208,48,.5); border-radius: 10px; padding: 6px 10px; margin-bottom: 8px; font-size: 13px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.tcgtest button { padding: 3px 10px; font-size: 12px; margin-left: auto; }
.tcgsearch { width: 100%; margin-bottom: 6px; }
.tcgseries { margin: 14px 0 6px; font-size: 15px; }
.tcgsets { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(220px, 100%), 1fr)); gap: 10px; }
.tcgset { background: var(--panel2); border-radius: 12px; padding: 10px; display: flex; flex-direction: column; gap: 6px; min-width: 0; overflow: hidden; }
.tcglogo { height: 56px; display: flex; align-items: center; justify-content: center; }
.tcglogo img { max-height: 56px; max-width: 100%; object-fit: contain; }
.tcgsetname { display: flex; flex-direction: column; }
.tcgbar { height: 6px; border-radius: 4px; background: rgba(127,127,127,.25); overflow: hidden; }
.tcgbar i { display: block; height: 100%; background: linear-gradient(90deg, #58d858, #f8d030); }
.tcgsetbtns { display: flex; flex-wrap: wrap; gap: 6px; } .tcgsetbtns button { flex: 1 1 auto; min-width: 0; margin: 0; white-space: nowrap; padding-left: 10px; padding-right: 10px; font-size: 13px; } .tcgsetbtns .primary { flex-grow: 2; }
.tcgbinderbar { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 8px; }
.tcgbinderbar select { max-width: 320px; }
.tcggrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: 8px; }
.tcggrid.small { grid-template-columns: repeat(auto-fill, minmax(78px, 1fr)); }
.tcgslot { position: relative; padding: 0; border: 0; background: none !important; box-shadow: none !important; cursor: pointer; border-radius: 6px; min-width: 0; }
.tcgslot img { width: 100%; aspect-ratio: 63 / 88; object-fit: cover; border-radius: 5px; display: block; background: rgba(127,127,127,.15); }
.tcgslot.miss img { filter: grayscale(1) brightness(.6); opacity: .28; }
.tcgslot.own.t4 img { box-shadow: 0 0 0 3px #ff4fd8, 0 0 14px #4fd2ff; }
.tcgslot.own.t1 img, .tcgslot.own.t2 img, .tcgslot.own.t3 img { box-shadow: 0 0 0 2px #f8d030, 0 0 10px rgba(248,208,48,.5); }
.tcgslot.picked img { outline: 3px solid #58d858; }
.tcgcount { position: absolute; right: 4px; bottom: 4px; background: rgba(0,0,0,.75); color: #fff; font-size: 12px; padding: 1px 6px; border-radius: 8px; }
.tcglast { position: absolute; left: 3px; bottom: 4px; background: rgba(200,60,60,.85); color: #fff; font-size: 10px; padding: 1px 5px; border-radius: 7px; }
.tcgsetsel { font-size: 12px; margin-left: 8px; max-width: 220px; }
.tcgpinmark { position: absolute; left: 3px; top: 3px; font-size: 14px; }
.tcgzoom { color: #eef2ff; position: absolute; inset: 0; background: rgba(8,10,30,.85); display: grid; place-items: center; z-index: 5; padding: 12px; overflow: hidden; container-type: size; }
.tcgzoomin { display: flex; gap: 22px; align-items: center; flex-wrap: wrap; justify-content: center; max-height: 100%; overflow: visible; }
/* sized to the window's height too (with room for the tilt), so it never needs scrolling */
.tcgtilt { position: relative; flex: none; width: min(340px, 70vw, calc((100dvh - 120px) * 63 / 88)); width: min(340px, 62cqw, calc((100cqh - 70px) * 63 / 88)); aspect-ratio: 63 / 88; border-radius: 12px; background: #eef1f8 center / 100% 100% no-repeat; box-shadow: 0 8px 30px rgba(0,0,0,.5);
	transform: perspective(900px) rotateX(var(--rx, 0deg)) rotateY(var(--ry, 0deg)); transition: transform .5s cubic-bezier(.2,.9,.3,1.2), box-shadow .3s; touch-action: none; cursor: grab; overflow: hidden; }
.tcgtilt.on { transition: transform .08s linear; box-shadow: calc(var(--ry, 0deg) / 1deg * -0.8px) 16px 40px rgba(0,0,0,.55); }
.tcgtilt .tcgbig { width: 100%; height: 100%; display: block; border-radius: 12px; object-fit: cover; box-shadow: none; }
.tcgtilt.miss { filter: grayscale(1); opacity: .5; }
.tcgtiltshine { position: absolute; inset: 0; pointer-events: none; border-radius: inherit; opacity: 0; transition: opacity .3s; mix-blend-mode: soft-light;
	background: radial-gradient(circle at var(--sx, 50%) var(--sy, 30%), rgba(255,255,255,.85), rgba(255,255,255,0) 45%); }
.tcgtilt.on .tcgtiltshine { opacity: 1; }
.tcgtilt.foil .tcgtiltshine { mix-blend-mode: color-dodge; opacity: .35; background: radial-gradient(circle at var(--sx, 50%) var(--sy, 30%), rgba(255,255,255,.9), transparent 40%),
	linear-gradient(115deg, transparent 20%, rgba(255,120,200,.55) calc(var(--sx, 50%) - 18%), rgba(120,220,255,.55) var(--sx, 50%), rgba(150,255,170,.5) calc(var(--sx, 50%) + 16%), transparent 80%); }
.tcgtilt.foil.on .tcgtiltshine { opacity: .75; }
.tcgopen .tcgzoom { z-index: 20; }
@media (max-width: 640px) { .tcgtilt { width: min(70vw, calc((100dvh - 300px) * 63 / 88)); width: min(78cqw, calc((100cqh - 250px) * 63 / 88)); } .tcgzoomin { gap: 12px; } .tcgzoominfo { text-align: center; } .tcgzoombtns { justify-content: center; } }
.tcgzoominfo { max-width: 280px; } .tcgzoominfo h3 { margin: 0 0 4px; }
.tcgzoom .note { color: rgba(238,242,255,.72); } /* (always on the dark backdrop, in the day theme too) */
/* the card view: name on top, the card and its prices side by side, then links and buttons */
.tcgzoom:has(.zv2) { background: rgba(8,10,30,.93); }
.tcgzoomin.zv2 { max-height: none; flex-direction: column; align-items: stretch; flex-wrap: nowrap; gap: 12px; max-width: min(720px, 100%); }
.zv2 .tcgzhead h3 { margin: 0 0 2px; } .zv2 .tcgzhead { border-bottom: 1px solid rgba(255,255,255,.12); padding-bottom: 8px; }
.zv2 .tcgzmid { display: flex; gap: 22px; align-items: flex-start; justify-content: center; }
.zv2 .tcgtilt { width: min(320px, 46cqw, calc((100cqh - 200px) * 63 / 88)); }
.zv2 .tcgzfoot { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; border-top: 1px solid rgba(255,255,255,.12); padding-top: 10px; }
.zv2 .tcgzfoot .tcgzoombtns { margin-left: auto; }
@media (max-width: 640px) {
	.tcgzoom:has(.zv2) { overflow-y: auto; place-items: start center; }
	.zv2 .tcgzmid { flex-direction: column; align-items: center; gap: 14px; } .zv2 .tcgtilt { width: min(62vw, 260px); }
	.zv2 .tcgzhead { text-align: center; } .zv2 .tcgzfoot .tcgzoombtns { margin: 0 auto; justify-content: center; } .zv2 .tcgplinks { justify-content: center; }
}
.tcgzoombtns { display: flex; flex-wrap: wrap; gap: 6px; }
.holo { position: relative; }
.tcgopen { position: absolute; inset: 0; z-index: 6; background: radial-gradient(circle at 50% 40%, #2a3270, #0c0f2a 70%); display: grid; place-items: center; overflow: hidden; }
.tcgpack { width: min(260px, 60vw); aspect-ratio: 5 / 8; border-radius: 14px; position: relative; overflow: hidden; cursor: pointer; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 16px; text-align: center; color: #fff; background: linear-gradient(160deg, #3b4bd8, #c0582f 55%, #f8d030); box-shadow: 0 10px 40px rgba(0,0,0,.6); animation: tcgfloat 2.4s ease-in-out infinite; }
.tcgpack img { max-width: 90%; max-height: 40%; object-fit: contain; filter: drop-shadow(0 2px 4px rgba(0,0,0,.5)); position: relative; }
.tcgpack b { font-size: 18px; position: relative; text-shadow: 0 1px 3px #000; } .tcgpack span { font-size: 13px; opacity: .9; position: relative; }
.tcgpackfoil { position: absolute; inset: 0; background: linear-gradient(115deg, transparent 30%, rgba(255,255,255,.45) 45%, transparent 60%); background-size: 250% 100%; animation: tcgshine 2.6s linear infinite; }
.tcgpackwrap { display: flex; flex-direction: column; align-items: center; gap: 10px; }
.tcgpackhint { color: #fff; font-size: 13px; opacity: .85; }
.tcgpack.art { width: auto; height: min(62vh, 470px); aspect-ratio: auto; padding: 0; background: none; border-radius: 6px; }
.tcgpack.art .tcgpackimg { height: 100%; width: auto; max-width: none; max-height: none; object-fit: contain; filter: none; display: block; border-radius: 6px; }
.tcgpack.art .tcgpackfoil { border-radius: 6px; mix-blend-mode: screen; opacity: .35; }
.tcgpack.torn { animation: tcgtear .65s ease-in forwards; }
@keyframes tcgfloat { 0%,100% { transform: translateY(0) rotate(-1deg); } 50% { transform: translateY(-8px) rotate(1deg); } }
@keyframes tcgshine { from { background-position: 150% 0; } to { background-position: -100% 0; } }
@keyframes tcgtear { 0% { transform: scale(1); } 40% { transform: scale(1.06) rotate(-3deg); } 100% { transform: scale(.4) translateY(-60vh) rotate(25deg); opacity: 0; } }
.tcgreveal { display: flex; flex-direction: column; align-items: center; gap: 8px; color: #fff; text-align: center; padding: 10px; }
.tcgflip { width: min(300px, 64vw); aspect-ratio: 63 / 88; position: relative; perspective: 1200px; cursor: pointer; }
.tcgflip > div { position: absolute; inset: 0; border-radius: 14px; backface-visibility: hidden; transition: transform .55s cubic-bezier(.2,.8,.2,1); overflow: hidden; }
.tcgfront { transform: rotateY(180deg); box-shadow: 0 10px 40px rgba(0,0,0,.6); }
.tcgfront img { width: 100%; height: 100%; object-fit: cover; display: block; }
.tcgback { background: #1d3b8f url(tcg/img/back.jpg) center / cover no-repeat; box-shadow: 0 10px 40px rgba(0,0,0,.6); }
.tcgflip.up .tcgfront { transform: rotateY(0); } .tcgflip.up .tcgback { transform: rotateY(-180deg); }
.tcgflip.hit.up .tcgfront { box-shadow: 0 0 30px 6px rgba(248,208,48,.75), 0 10px 40px rgba(0,0,0,.6); }
.tcgflip.t4.up .tcgfront { box-shadow: 0 0 50px 14px rgba(255,80,80,.7), 0 0 80px 24px rgba(80,200,255,.55), 0 0 110px 30px rgba(120,255,120,.4); }
.tcgflip.t3.up .tcgfront { box-shadow: 0 0 40px 10px rgba(255,120,220,.8), 0 10px 40px rgba(0,0,0,.6); }
.holo::after { content: ''; position: absolute; inset: 0; pointer-events: none; border-radius: inherit; background: linear-gradient(115deg, transparent 25%, rgba(255,255,255,.35) 40%, rgba(160,220,255,.25) 50%, rgba(255,170,240,.25) 58%, transparent 72%); background-size: 260% 100%; mix-blend-mode: screen; animation: tcgshine 3.2s linear infinite; }
.tcgcap { font-size: 16px; } .tcgnew { background: #58d858; color: #102010; font-size: 11px; padding: 1px 6px; border-radius: 6px; margin-left: 4px; }
.tcgskip, .tcgskippack, .tcgskipall { font-size: 12px; padding: 4px 12px; opacity: .8; }
.tcgskips { display: flex; gap: 8px; justify-content: center; flex-wrap: wrap; }
.tcgsumgrid.many { grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 6px; max-width: 900px; margin: 6px auto; }
.tcgsumc .tcgx { position: absolute; right: 4px; bottom: 4px; background: rgba(10,12,30,.85); color: #fff; font-size: 12px; padding: 1px 6px; border-radius: 6px; }
.tcgcountin { background: var(--panel); color: var(--text); border-radius: 14px; padding: 16px 18px; width: min(360px, 92vw); display: flex; flex-direction: column; gap: 10px; text-align: center; box-shadow: 0 10px 40px rgba(0,0,0,.5); }
.tcgcountin h3 { margin: 0; }
.tcgstep { display: flex; justify-content: center; align-items: center; gap: 8px; }
.tcgstep button { width: 44px; height: 44px; font-size: 22px; padding: 0; }
.tcgstep input { width: 80px; height: 44px; text-align: center; font-size: 22px; font-weight: bold; border-radius: 10px; }
.tcgchips { display: flex; gap: 6px; justify-content: center; flex-wrap: wrap; }
.tcgcost { font-size: 15px; }
.tcgsum { width: 100%; max-height: 100%; overflow: auto; padding: 16px; text-align: center; color: #fff; }
.tcgsum h2 { margin: 0 0 10px; }
.tcgsumgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: 8px; max-width: 760px; margin: 0 auto; }
.tcgsumc { position: relative; border-radius: 6px; overflow: hidden; aspect-ratio: 63 / 88; background: rgba(255,255,255,.08); }
.tcgsumc img { width: 100%; height: 100%; object-fit: cover; display: block; }
.tcgsumc .tcgnew { position: absolute; left: 4px; top: 4px; margin: 0; }
.tcgsumc.t4 { box-shadow: 0 0 0 3px #ff4fd8, 0 0 16px #4fd2ff; }
.tcgsumc.t1, .tcgsumc.t2, .tcgsumc.t3 { box-shadow: 0 0 0 2px #f8d030, 0 0 12px rgba(248,208,48,.6); }
.tcgspark { position: absolute; width: 8px; height: 8px; border-radius: 50%; pointer-events: none; animation: tcgspark 1.6s ease-out forwards; z-index: 7; }
@keyframes tcgspark { 0% { transform: scale(0); opacity: 1; } 60% { opacity: 1; } 100% { transform: scale(2.2) translateY(-60px); opacity: 0; } }
.tcgtrade { background: var(--panel2); border-radius: 12px; padding: 10px; margin-bottom: 8px; display: flex; flex-direction: column; gap: 6px; }
.tcgrow { display: flex; gap: 6px; flex-wrap: wrap; }
.tcgrow img { width: 64px; border-radius: 4px; }
.tcgfriends { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; }
.tcgfriends button { text-align: left; display: flex; align-items: center; gap: 8px; }
.tcgsellsets { display: grid; gap: 4px; max-height: 240px; overflow: auto; }
.tcgsellsets > div { display: flex; justify-content: space-between; gap: 10px; }
.tcgholders { display: flex; flex-direction: column; gap: 5px; margin: 0 0 10px; }
.tcgholders button { display: flex; justify-content: space-between; gap: 8px; text-align: left; }
.tcgfilt { display: flex; gap: 6px; flex-wrap: wrap; margin: -2px 0 8px; }
.tcgfilt .chip { font-size: 12px; padding: 4px 10px; }
.tcgquick { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin: 4px 0 10px; padding: 8px 10px; background: var(--panel2); border-radius: 12px; }
.tcgquick .note { flex: 1 1 200px; }
.tcgquickbtns { display: flex; flex-wrap: wrap; gap: 6px; }
.tcgtradesum > div { flex: 1 1 240px; min-width: 0; }
.tcgsideset details { margin: 2px 0; } .tcgsideset summary { cursor: pointer; } .tcgsideset .tcgrow { margin: 6px 0 4px; max-height: 260px; overflow-y: auto; }
.tcgfriends button .note b { color: inherit; }
.tcgtradehead { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; }
.tcgtradesum { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin: 12px 0 8px; padding: 8px; background: var(--panel2); border-radius: 12px; }
.tcgtradesum > span { font-size: 22px; }
.tcgshow { display: flex; gap: 8px; margin-top: 6px; }
.tcgshowc { padding: 0; border: 0; box-shadow: none; background: none; width: 30%; max-width: 140px; border-radius: 8px; transition: transform .15s; }
.tcgshowc:hover:not(:disabled) { background: none; transform: translateY(-3px); }
.tcgshowc img { width: 100%; display: block; border-radius: 8px; box-shadow: 0 4px 12px rgba(0,0,0,.35); }
[data-scard][data-pin] { touch-action: none; cursor: grab; }
.tcgdragging { opacity: .35; }
.tcgdropon { outline: 3px dashed #ffd54a; outline-offset: 3px; transform: scale(1.04); }
.tcgghost { position: fixed; z-index: 100; pointer-events: none; transform: translate(-50%, -50%) rotate(-4deg) scale(1.05); opacity: .92; filter: drop-shadow(0 10px 18px rgba(0,0,0,.5)); }
.tcgzoom.tcgzfix { position: fixed; z-index: 60; }
.gbest { width: 26px; vertical-align: middle; border-radius: 2px; }
@media (max-width: 600px) { .tcgfoot { display: none; } .tcggrid { grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); } .tcgsets { grid-template-columns: 1fr; } .tcgfree { margin-left: 0; width: 100%; } }
@media (prefers-reduced-motion: reduce) { .tcgpack, .tcgpackfoil, .holo::after { animation: none !important; } .tcgflip > div { transition: none; } }
`;
	document.head.appendChild(css);
})();
if (typeof window !== 'undefined') setTimeout(() => { try { if (typeof GROUP !== 'undefined' && GROUP.on()) TCG.start(); } catch (e) {} }, 0);
if (typeof module !== 'undefined') module.exports = TCG;
