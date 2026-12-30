// And Then We Fight: Battle Points and free packs beyond matches (Dec 2026).
//   Daily check-in streak · your partner Pokémon (daily visit, happy bonus, new hearts) · finished sets and every 100 cards
//   · a one-time back pay when these rewards arrived (from what each account already had) with a welcome screen.
// Saved in the card collection (members/{uid}/tcg/state): checkDay, checkRun, petDay, happyDay, petHearts: { species: hearts paid },
// setsDone: [set ids paid], milestone: hundreds of cards paid, backpay1: the day the back pay was paid (and backpayInfo: what it was).
'use strict';
Object.assign(TCG, {
	CHECK: [100, 150, 200, 250, 300, 350], CHECK_PACKS: 5,  // check-in days 1–6 in BP; day 7: free packs, then it starts over
	PET_VISIT: 100, PET_HAPPY: [100, 50], PET_HEART_PACKS: 3, // daily visit; happy bonus = 100 + 50 a heart; free packs for each new heart
	SET_DONE: { bp: 2000, packs: 5 }, MILESTONE: { every: 100, bp: 400 },
	GIFT: { bp: 1000, packs: 10 },                           // everyone, once, with the back pay
});
TCG.yesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return d.toLocaleDateString('en-CA'); };
TCG.heartsOf = bond => typeof PET !== 'undefined' ? PET.hearts(bond || 0) : [0, 50, 100, 150, 250, 400].filter(x => (bond || 0) >= x).length - 1;
// free packs go into the saved bank (top it up for today first, so the two writes agree)
TCG.packsInc = n => { TCG.freeTopUp(); return n ? { freeBank: n } : {}; };

TCG.afterLoad = async () => {
	if (typeof window !== 'undefined' && window.ATWF_NO_AUTO_REWARDS) return; // (tests)
	try { if (!TCG.test()) await TCG.backPay(); } catch (e) { console.warn('back pay', e); }
	try { await TCG.packsStart(); } catch (e) { console.warn('pack tracker', e); } // (on the preview's test collection: the tracker's estimates, no refund)
	TCG.checkIn();
	TCG.collSoon();
};

// ---------- daily check-in ----------
TCG.checkRunNow = () => { const st = TCG.st; return !st ? 0 : st.checkDay === tcgToday() || st.checkDay === TCG.yesterday() ? st.checkRun || 0 : 0; };
TCG.checkIn = () => {
	const st = TCG.st, today = tcgToday();
	if (!st || st.checkDay === today) return;
	const run = st.checkDay === TCG.yesterday() ? (st.checkRun || 0) % 7 + 1 : 1;
	const ch = { set: { checkDay: today, checkRun: run }, inc: {} };
	let note;
	if (run === 7) { Object.assign(ch.inc, TCG.packsInc(TCG.CHECK_PACKS), { packsCheck: TCG.CHECK_PACKS }); note = `📅 Day 7 check-in: ${TCG.CHECK_PACKS} free packs!`; }
	else { const bp = TCG.CHECK[run - 1]; Object.assign(ch.inc, { bp, earnCheck: bp }); note = `📅 Day ${run} check-in: +${bp} BP${run === 6 ? ' · tomorrow: 5 free packs' : ''}`; }
	TCG.apply(ch, note);
};
// the line at the top of the Packs tab: this week's check-ins and the saved free packs
TCG.rewardsBar = () => {
	if (!TCG.st) return '';
	const run = TCG.checkRunNow(), bank = TCG.test() ? 0 : TCG.freeCount();
	const days = Array.from({ length: 7 }, (_, i) => `<span class="${i < run ? 'on' : ''}" title="Day ${i + 1}: ${i === 6 ? `${TCG.CHECK_PACKS} free packs` : `${TCG.CHECK[i]} BP`}">${i === 6 ? '🎁' : i + 1}</span>`).join('');
	return `<div class="tcgrew"><div class="tcgcheck" title="Open the site on days in a row">📅 Check-in <span class="tcgdays">${days}</span></div>
		${bank ? `<div class="note">🎁 <b>${bank}</b> free pack${bank > 1 ? 's' : ''} saved</div>` : ''}
		${TCG.test() ? '<button class="chip" id="tcgBackPrev">Preview the back-pay screen</button>' : ''}</div>
		${TCG.bpLogHTML()}${TCG.packTrackerHTML()}`;
};
// every BP change, newest first (kept since Dec 14 2026)
TCG.bpLogHTML = () => {
	const log = (TCG.st && TCG.st.bpLog) || [];
	const when = t => { const d = new Date(t), today = new Date().toDateString() === d.toDateString();
		return today ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
	return `<details class="tcgbplog"><summary>BP history</summary>${log.length
		? `<ul>${log.map(x => `<li><span class="note">${tcgEsc(when(x.t))}</span><b class="${x.bp > 0 ? 'up' : 'down'}">${x.bp > 0 ? '+' : '−'}${Math.abs(x.bp).toLocaleString()}</b><span>${tcgEsc(x.w || '')}</span></li>`).join('')}</ul>`
		: '<div class="note">Nothing yet. From now on every BP you earn or spend shows up here.</div>'}</details>`;
};

// ---------- BP from the admin (Group admin → Cards → Give BP) ----------
// The admin leaves a gift at members/{uid}/gifts/{id}; this pays it once (giftsGot remembers which) and then deletes it.
// A negative gift takes BP away (never below 0); it counts against their gift total, so earned/spent still add up.
TCG.claimGifts = async () => {
	if (!TCG.st || !TCG.uid() || TCG.test() || TCG.claiming || typeof ACCOUNT === 'undefined' || !ACCOUNT.db) return;
	TCG.claiming = true;
	try {
		const snap = await ACCOUNT.db.collection(`members/${TCG.uid()}/gifts`).get();
		for (const doc of snap.docs) {
			const g = doc.data(), got = TCG.st.giftsGot || [];
			if (!got.includes(doc.id)) {
				let bp = Math.round(Number(g.bp) || 0);
				if (bp < 0) bp = -Math.min(-bp, Math.max(0, TCG.st.bp || 0)); // taking BP away: never below 0
				const by = g.by || 'the admin', note = g.note ? `: ${g.note}` : '', set = { giftsGot: [doc.id, ...got].slice(0, 50) }, say = [];
				if (bp) say.push(bp > 0 ? `+${bp.toLocaleString()} BP` : `${bp.toLocaleString()} BP`);
				// ⚙ Adjust (admin-adjust.js): saved free packs, this week's discounted packs back, cards
				const free = Math.round(Number(g.free) || 0);
				if (free) { set.freeBank = Math.max(0, (TCG.st.freeBank || 0) + free); say.push(`${free > 0 ? '+' : ''}${free} free pack${Math.abs(free) === 1 ? '' : 's'}`); }
				const week = Math.round(Number(g.week) || 0), wb = TCG.st.weekBuy || {};
				if (week > 0 && wb.k === TCG.weekKey()) { set.weekBuy = { k: wb.k, n: Math.max(0, (wb.n || 0) - week) }; say.push(`${week} discounted pack${week === 1 ? '' : 's'} back`); }
				const cards = {};
				for (const [id, n0] of Object.entries(g.cards || {})) { const n = Math.round(Number(n0) || 0), have = TCG.st.cards[id] || 0; const d = n < 0 ? -Math.min(-n, have) : n; if (d && !TCG.isPromo(id)) cards[id] = d; }
				if (Object.keys(cards).length) say.push(`${Object.values(cards).reduce((a, b) => a + b, 0) > 0 ? '+' : ''}${Object.values(cards).reduce((a, b) => a + b, 0)} card${Math.abs(Object.values(cards).reduce((a, b) => a + b, 0)) === 1 ? '' : 's'}`);
				const ch = { why: `${bp >= 0 ? 'Gift from' : 'Removed by'} ${by}${note}`, inc: bp ? { bp, earnGift: bp } : {}, set, cards };
				const saved = await TCG.apply(ch, say.length ? `🎁 ${by}: ${say.join(', ')}${note}` : null);
				if (!saved) continue;
				if (g.pet && g.pet.s && typeof PET !== 'undefined') await PET.adminSet(g.pet.s, Number(g.pet.bond) || 0, `${by}${note}`).catch(err => console.warn('pet gift', err));
			}
			await doc.ref.delete().catch(() => {});
		}
	} catch (e) { console.warn('tcg gifts', e.code || e); }
	finally { TCG.claiming = false; }
};
if (typeof document !== 'undefined') document.addEventListener('click', e => { if (e.target && e.target.id === 'tcgBackPrev') TCG.backPayPreview(); if (e.target && e.target.id === 'tcgSmallPrev') TCG.packsPreview(); });

// ---------- your partner Pokémon ----------
TCG.petVisit = async () => {
	if (!TCG.st || !TCG.ready) return; // the collection loads at sign-in; nothing to pay into before that
	const today = tcgToday();
	if (TCG.st.petDay === today) return;
	TCG.apply({ inc: { bp: TCG.PET_VISIT, earnPet: TCG.PET_VISIT }, set: { petDay: today } }, `🐾 Daily visit: +${TCG.PET_VISIT} BP`);
};
// petting a friend's partner: a little BP, once a day per friend (kept with the collection, so it's paid once)
TCG.petFriendBP = async uid => {
	if (!TCG.st) await TCG.load();
	if (!TCG.st || TCG.test()) return 0;
	const today = tcgToday(), fp = TCG.st.friendPets && TCG.st.friendPets.d === today ? TCG.st.friendPets : { d: today, u: [] };
	if (fp.u.includes(uid)) return 0;
	const bp = typeof PET !== 'undefined' ? PET.FRIEND_BP : 25, who = ((typeof GROUP !== 'undefined' && GROUP.players) || []).filter(p => p.uid === uid).map(p => p.name)[0] || '';
	const ok = await TCG.apply({ why: `Petted ${who ? who + "'s" : "a friend's"} partner`, inc: { bp, earnPet: bp }, set: { friendPets: { d: today, u: [...fp.u, uid] } } });
	return ok ? bp : 0;
};
TCG.petHappyBP = hearts => TCG.PET_HAPPY[0] + TCG.PET_HAPPY[1] * (hearts || 0);
TCG.petHappyReady = () => !!TCG.st && TCG.st.happyDay !== tcgToday();
TCG.petHappy = hearts => {
	if (!TCG.petHappyReady()) return;
	const bp = TCG.petHappyBP(hearts);
	TCG.apply({ inc: { bp, earnPet: bp }, set: { happyDay: tcgToday() } }, `😊 Happy partner: +${bp} BP`);
};
TCG.petHearts = (s, hearts) => {
	const st = TCG.st;
	if (!st || !s) return;
	const paid = (st.petHearts || {})[s] || 0;
	if (hearts <= paid) return;
	const n = (hearts - paid) * TCG.PET_HEART_PACKS;
	TCG.apply({ inc: { ...TCG.packsInc(n), packsPet: n }, set: { petHearts: { ...(st.petHearts || {}), [s]: hearts } } }, `💖 ${hearts - paid === 1 ? 'A new heart' : `${hearts - paid} new hearts`}: ${n} free packs!`);
};

// ---------- finished sets and every 100 cards ----------
TCG.collSoon = () => { clearTimeout(TCG.collTimer); TCG.collTimer = setTimeout(() => TCG.checkCollection().catch(e => console.warn('collection', e)), 400); };
TCG.collectionDue = async (st) => {
	const sets = await TCG.loadSets(), done = new Set(st.setsDone || []), own = {};
	for (const id in st.cards || {}) { const sid = TCG.setIdOf(id); own[sid] = (own[sid] || 0) + 1; }
	const fresh = sets.filter(s => s.cards && !done.has(s.id) && (own[s.id] || 0) >= s.cards);
	const hundreds = Math.floor(Object.keys(st.cards || {}).length / TCG.MILESTONE.every), newMs = Math.max(0, hundreds - (st.milestone || 0));
	return { fresh, hundreds, newMs, done };
};
TCG.checkCollection = async () => {
	const st = TCG.st;
	if (!st || (!st.backpay1 && !TCG.test())) return; // the back pay counts what was there before
	const { fresh, hundreds, newMs, done } = await TCG.collectionDue(st);
	if (!fresh.length && !newMs) return;
	const bp = fresh.length * TCG.SET_DONE.bp + newMs * TCG.MILESTONE.bp, packs = fresh.length * TCG.SET_DONE.packs;
	TCG.apply({ inc: { bp, earnSets: bp, ...TCG.packsInc(packs), ...(packs ? { packsSets: packs } : {}) }, set: { setsDone: [...done, ...fresh.map(s => s.id)], milestone: Math.max(hundreds, st.milestone || 0) } });
	TCG.whenRevealed(() => { if (fresh.length) TCG.celebrate(fresh, bp, packs, newMs ? hundreds * TCG.MILESTONE.every : 0); else toast(`🎉 ${hundreds * TCG.MILESTONE.every} different cards: +${bp} BP`); });
};
// while packs are being opened, the cards are already known: hold the news until the results screen, so it never
// spoils the reveal (tcg-open.js calls TCG.revealed() when the results show, and when the opening closes)
TCG.held = [];
TCG.whenRevealed = fn => { if (TCG.opening && !TCG.atResults) TCG.held.push(fn); else fn(); };
TCG.revealed = () => { const list = TCG.held.splice(0); list.forEach((fn, k) => setTimeout(fn, 900 + k * 400)); };
TCG.celebrate = (sets, bp, packs, ms) => {
	const e = tcgEsc, m = document.createElement('div');
	m.className = 'modal tcgwelm';
	m.innerHTML = `<div class="panel modal-card tcgwel" role="dialog" aria-label="Set complete">
		<h2>🏆 Set complete!</h2>
		<div class="tcgwellogos">${sets.map(s => s.logo ? `<img src="${e(s.logo)}" alt="${e(s.name)}">` : `<b>${e(s.name)}</b>`).join('')}</div>
		<p>You've collected every card in <b>${sets.map(s => e(s.name)).join('</b> and <b>')}</b>.</p>
		<div class="tcgwelsum">+${bp.toLocaleString()} BP · ${packs} free packs (any set)${ms ? ` · includes ${ms} different cards bonus` : ''}</div>
		<button class="primary" id="welOk">Nice!</button></div>`;
	document.body.appendChild(m);
	m.querySelector('#welOk').onclick = () => m.remove();
	m.onclick = ev => { if (ev.target === m) m.remove(); };
};

// ---------- the one-time back pay ----------
// What an account would have had if these rewards had always been here, from what's saved: finished sets, every 100
// cards, hearts with each partner Pokémon, matches already played (topped up to the new pay; a Hard win adds a free
// pack), plus the same gift for everyone (for the daily check-ins and free packs nobody could have counted).
TCG.backPayData = async uid => {
	const pets = [], matches = [];
	let cpu = {};
	if (uid && typeof ACCOUNT !== 'undefined' && ACCOUNT.db) {
		const [p, m, pl] = await Promise.all([
			ACCOUNT.db.collection(`members/${uid}/pets`).get().catch(() => null),
			ACCOUNT.db.collection(`members/${uid}/matches`).get().catch(() => null),
			ACCOUNT.db.doc(`players/${uid}`).get().catch(() => null),
		]);
		if (p) p.forEach(d => pets.push(d.data()));
		if (m) m.forEach(d => { try { matches.push(JSON.parse(d.data().json)); } catch { /* skip */ } });
		cpu = (pl && pl.exists && pl.data().cpu) || {};
	} else if (typeof localStorage !== 'undefined') {
		for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('dr-pet:')) { try { pets.push(JSON.parse(localStorage.getItem(k))); } catch { /* skip */ } } }
		try { matches.push(...JSON.parse(localStorage.getItem('dr-history') || '[]')); } catch { /* none */ }
	}
	return { pets, matches, cpu };
};
TCG.backPayCompute = async (st, data, uid, myName) => {
	const lines = [], add = (label, bp, packs) => { if (bp || packs) lines.push({ label, bp: bp || 0, packs: packs || 0 }); };
	const set = {};
	// prices and rewards doubled: so does what you had saved
	if (st.bp > 0) add(`Prices doubled, so your ${st.bp.toLocaleString()} BP doubled too`, st.bp, 0);
	// finished sets and every 100 cards
	const { fresh, hundreds, newMs, done } = await TCG.collectionDue(st);
	if (fresh.length) add(`${fresh.length} finished set${fresh.length > 1 ? 's' : ''} (${fresh.map(s => s.name).join(', ')})`, fresh.length * TCG.SET_DONE.bp, fresh.length * TCG.SET_DONE.packs);
	if (newMs) add(`${hundreds * TCG.MILESTONE.every} different cards`, newMs * TCG.MILESTONE.bp, 0);
	set.setsDone = [...done, ...fresh.map(s => s.id)]; set.milestone = Math.max(hundreds, st.milestone || 0);
	// hearts with each partner Pokémon
	const petHearts = { ...(st.petHearts || {}) };
	let hearts = 0;
	for (const p of data.pets) { if (!p || !p.s) continue; const h = TCG.heartsOf(p.bond), paid = petHearts[p.s] || 0; if (h > paid) { hearts += h - paid; petHearts[p.s] = h; } }
	if (hearts) add(`${hearts} heart${hearts > 1 ? 's' : ''} with your partner Pokémon`, 0, hearts * TCG.PET_HEART_PACKS);
	set.petHearts = petHearts;
	// matches vs Claudio (his win/loss record) and friend matches (match history), topped up to the new pay
	const lvName = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };
	for (const lv of ['easy', 'normal', 'hard']) {
		const r = data.cpu[lv] || {}, w = r.w || 0, l = r.l || 0;
		if (!w && !l) continue;
		const bp = w * (TCG.CPU[lv][0] - TCG.OLD_PAY[lv][0]) + l * (TCG.CPU[lv][1] - TCG.OLD_PAY[lv][1]);
		add(`Claudio ${lvName[lv]}: ${w} win${w === 1 ? '' : 's'}, ${l} loss${l === 1 ? '' : 'es'}${lv === 'hard' && w ? ' (+1 free pack a win)' : ''}`, bp, lv === 'hard' ? w : 0);
	}
	let fw = 0, fl = 0;
	for (const m of data.matches) {
		if (!m || !m.rewarded || m.vs === 'claudio' || String(m.id || '').startsWith('test-')) continue;
		const mine = m.uids ? m.uids.indexOf(uid) : (m.names || []).indexOf(myName);
		if (mine < 0) continue;
		if (m.winner && m.winner === (m.names || [])[mine]) fw++; else fl++;
	}
	if (fw || fl) add(`Friend matches: ${fw} win${fw === 1 ? '' : 's'}, ${fl} loss${fl === 1 ? '' : 'es'}`, fw * (TCG.WIN - TCG.OLD_PAY.online[0]) + fl * (TCG.LOSS - TCG.OLD_PAY.online[1]), 0);
	add('Welcome gift (for the check-ins and free packs before today)', TCG.GIFT.bp, TCG.GIFT.packs);
	return { lines, set, bp: lines.reduce((a, x) => a + x.bp, 0), packs: lines.reduce((a, x) => a + x.packs, 0) };
};
TCG.backPay = async () => {
	const st = TCG.st;
	if (!st || st.backpay1) return;
	const uid = TCG.uid(), today = tcgToday();
	// claim it first (only once, even with the site open on two devices)
	if (uid && typeof ACCOUNT !== 'undefined' && ACCOUNT.db && ACCOUNT.db.runTransaction) {
		const ref = TCG.db.ref();
		const mine = await ACCOUNT.db.runTransaction(async tx => { const d = (await tx.get(ref)).data() || {}; if (d.backpay1) return false; tx.set(ref, { backpay1: today }, { merge: true }); return true; }).catch(e => { console.warn('back pay claim', e.code || e); return false; });
		if (!mine) { st.backpay1 = st.backpay1 || today; return; }
	}
	const data = await TCG.backPayData(uid);
	const r = await TCG.backPayCompute(st, data, uid, TCG.myName());
	const info = { at: today, bp: r.bp, packs: r.packs, lines: r.lines };
	await TCG.apply({ inc: { bp: r.bp, earnGift: r.bp, ...TCG.packsInc(r.packs), packsBack: r.packs }, set: { ...r.set, backpay1: today, backpayInfo: info } });
	TCG.welcome(r);
};
// on the preview link (test collection): see the screen with your real account's numbers; nothing is paid
TCG.backPayPreview = async () => {
	const uid = TCG.uid();
	let real = TCG.st;
	if (uid) { try { real = { ...TCG.fresh(), ...((await ACCOUNT.db.doc(`members/${uid}/tcg/state`).get()).data() || {}) }; } catch (e) { console.warn(e); } }
	const r = real.backpayInfo ? { ...real.backpayInfo, set: {} } : await TCG.backPayCompute({ ...real, backpay1: null }, await TCG.backPayData(uid), uid, TCG.myName());
	TCG.welcome(r, true);
};
TCG.welcome = (r, preview) => {
	const e = tcgEsc, n = x => x.toLocaleString();
	document.querySelectorAll('.modal.tcgwelm').forEach(m => m.remove());
	const m = document.createElement('div');
	m.className = 'modal tcgwelm';
	m.innerHTML = `<div class="panel modal-card tcgwel" role="dialog" aria-label="New ways to earn">
		<h2>🎁 New ways to earn cards</h2>
		${preview ? `<div class="tcgtest"><b>Preview</b> · ${r.at ? `what your account got on ${e(r.at)}` : 'what your real account will get when this goes live'}. Nothing is paid here.</div>` : ''}
		<p>Battle Points and free packs now come from a lot more than matches, and everything you'd already done counts. Here's your back pay:</p>
		<table class="tcgwelt"><tbody>${r.lines.map(x => `<tr><td>${e(x.label)}</td><td>${x.bp ? `+${n(x.bp)} BP` : ''}</td><td>${x.packs ? `+${x.packs} pack${x.packs > 1 ? 's' : ''}` : ''}</td></tr>`).join('')}</tbody>
			<tfoot><tr><td>Total</td><td>+${n(r.bp)} BP</td><td>+${r.packs} free packs</td></tr></tfoot></table>
		<details class="tcgwelnew"><summary>What's new</summary><ul>
			<li>Every price and reward doubled (a pack is now ${TCG.PACK_PRICE} BP and the cheapest card sells for 5), and so did your saved BP.</li>
			<li>Matches pay more (friends ${TCG.WIN}/${TCG.LOSS}, Claudio up to ${TCG.CPU.hard[0]}) and there's no daily Claudio limit. A Hard win adds a free pack.</li>
			<li>${TCG.FREE_DAY} free packs a day, saved up with no limit.</li>
			<li>Daily check-in: ${TCG.CHECK[0]}–${TCG.CHECK[5]} BP, and day 7 gives ${TCG.CHECK_PACKS} free packs.</li>
			<li>Your partner Pokémon: +${TCG.PET_VISIT} BP a day for visiting, a happy bonus (more with more hearts) and ${TCG.PET_HEART_PACKS} free packs for each new heart.</li>
			<li>Finishing a set: +${n(TCG.SET_DONE.bp)} BP and ${TCG.SET_DONE.packs} free packs. Every ${TCG.MILESTONE.every} different cards: +${TCG.MILESTONE.bp} BP.</li>
			<li>Booster boxes (${TCG.BOX.packs} packs for ${n(TCG.BOX.price)}) and a set of the week at ${TCG.WEEK_PRICE} BP a pack.</li>
			<li>Every ${TCG.PITY_NEW}th pack of a set has a card you're missing, long dry runs end with a special card, cards you have lots of are drawn again, and any missing card can be crafted with BP.</li>
		</ul></details>
		<button class="primary" id="welOk">${preview ? 'Close' : 'Collect'}</button></div>`;
	document.body.appendChild(m);
	m.querySelector('#welOk').onclick = () => m.remove();
};

// ---------- the per-set pack tracker (from the day it went live for each player) and the small-pack refund ----------
// From now on every pack opened is counted per set (paid, free, boxes, BP: see TCG.buyMany). Packs opened before that
// are estimated once ("est"): the higher of the set's pity counter (counted since Dec 13, free packs included) and the
// copies of its cards you own ÷ cards a pack (sold dupes not counted); for a set you'd finished, at least the packs it
// usually takes to finish it with the pity systems (TCG.simFinish). Not exact, and the tracker says so.
// Small packs (under 8 cards) used to cost the full 100 BP; now 10 BP a card. Everyone gets the difference back on
// their estimated packs of those sets, plus TCG.SMALL_SORRY for each one they'd finished (for the dupes they sold).
TCG.SMALL_SORRY = 500;
// (Dec 2026: the admin settled it with a flat gift to the two players who'd bought lots of small packs instead, so the
// automatic refund is off: packsStart only sets up the tracker. Flip this on to pay it to everyone.)
TCG.SMALL_REFUND = false;
// 30th Celebration: most of its packs were bought in booster boxes (80 BP a pack, now 50), so it's refunded at the box rate;
// and its RGB Mews were drawn as commons when it came out (Dec 10-13), so finishing it is simulated without them.
TCG.REFUND_BOX = new Set(['me55']);
TCG.SIM_SKIP = { me55: c => c.s === 'RGB' };
// the day the tracker started for this player (when this went live for them): "Dec 16"
TCG.trackDay = st => { const d = /^\d{4}-\d\d-\d\d$/.test((st && st.packs1) || '') ? st.packs1 : tcgToday(), [y, m, dd] = d.split('-').map(Number); return new Date(y, (m || 1) - 1, dd || 1).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
TCG.pct = (a, b) => b ? Math.min(100, Math.floor(a / b * 100)) : 0;
TCG.packEstimate = (st, set) => {
	let copies = 0;
	for (const id in st.cards) if (TCG.setIdOf(id) === set.id) copies += st.cards[id] || 0;
	const perPack = (set.slots || []).reduce((a, [n]) => a + n, 0) || 10; // (their Energy cards belong to other sets)
	return Math.max(((st.pity || {})[set.id] || {}).n || 0, Math.ceil(copies / perPack));
};
// a set you'd finished: how many packs finishing it usually takes with the pity systems (the middle of 9 simulated runs)
TCG.simFinish = (set, cards, runs = 9) => {
	const info = TCG.packInfo(set, cards), res = [];
	for (let r = 0; r < runs; r++) {
		const have = new Map(); let n = 0, dry = 0;
		while (have.size < cards.length && n < 3000) {
			const pack = TCG.makePack(set, cards, [], { have: id => have.get(id) || 0, forceNew: (n + 1) % TCG.PITY_NEW === 0, forceSpecial: dry + 1 >= info.pity, info });
			n++; dry = pack.some(c => !c.energy && info.special.has(c.s)) ? 0 : dry + 1;
			for (const c of pack) if (!c.energy) have.set(c.i, (have.get(c.i) || 0) + 1);
		}
		res.push(n);
	}
	return res.sort((a, b) => a - b)[Math.floor(runs / 2)];
};
TCG.packsCompute = async st => {
	await TCG.loadSets(); // (the set list may not be loaded yet when the site starts)
	const stats = { ...(st.packStats || {}) }, lines = [];
	for (const set of TCG.sets || []) {
		if (!set.slots || !set.slots.length) continue;
		let est = TCG.packEstimate(st, set), own = 0;
		for (const id in st.cards) if (TCG.setIdOf(id) === set.id) own++;
		if (own >= set.cards) { try { const all = await TCG.loadSet(set.id), skip = TCG.SIM_SKIP[set.id]; est = Math.max(est, TCG.simFinish(set, skip ? all.filter(c => !skip(c)) : all)); } catch (e) { console.warn('sim', set.id, e); } }
		if (!est) continue;
		stats[set.id] = { paid: 0, free: 0, boxes: 0, bp: 0, ...(stats[set.id] || {}), est, pre: Math.min(own, set.cards) };
		const price = TCG.priceOf(set.id);
		if (price >= TCG.PACK_PRICE) continue;
		const per = TCG.REFUND_BOX.has(set.id) ? TCG.BOX.price / TCG.BOX.packs - TCG.boxPriceOf(set.id) / TCG.BOX.packs : TCG.PACK_PRICE - price;
		lines.push({ label: `${set.name} (🕰️ ${TCG.pct(own, set.cards)}% lost to time)`, bp: est * per });
		if (own >= set.cards) lines.push({ label: `You finished ${set.name}: +${TCG.SMALL_SORRY} for the dupes you sold`, bp: TCG.SMALL_SORRY });
	}
	return { stats, lines, bp: lines.reduce((a, x) => a + x.bp, 0) };
};
TCG.packsStart = async () => {
	const st = TCG.st;
	if (st && st.packs1 && !st.packs2 && TCG.test()) { // (the preview's test collection, set up before "pre" existed)
		const r = await TCG.packsCompute({ ...st, packStats: {} }), ps = { ...(st.packStats || {}) };
		for (const id in r.stats) ps[id] = { ...(ps[id] || {}), est: r.stats[id].est, pre: r.stats[id].pre };
		await TCG.apply({ set: { packStats: ps, packs2: tcgToday() } }); TCG.refresh && TCG.refresh(); return;
	}
	if (!st || st.packs1) return;
	const uid = TCG.uid(), today = tcgToday();
	if (TCG.test()) { const r = await TCG.packsCompute(st); await TCG.apply({ set: { packStats: r.stats, packs1: today, packs2: today } }); TCG.refresh && TCG.refresh(); return; }
	if (uid && typeof ACCOUNT !== 'undefined' && ACCOUNT.db && ACCOUNT.db.runTransaction) { // only once, even on two devices
		const ref = TCG.db.ref();
		const mine = await ACCOUNT.db.runTransaction(async tx => { const d = (await tx.get(ref)).data() || {}; if (d.packs1) return false; tx.set(ref, { packs1: today }, { merge: true }); return true; }).catch(e => { console.warn('pack tracker claim', e.code || e); return false; });
		if (!mine) { st.packs1 = st.packs1 || today; return; }
	}
	const r = await TCG.packsCompute(st);
	if (!TCG.SMALL_REFUND) { r.bp = 0; r.lines = []; }
	const info = { at: today, bp: r.bp, lines: r.lines };
	await TCG.apply({ why: 'Smaller packs now cost less: refund', inc: r.bp ? { bp: r.bp, earnGift: r.bp } : {}, set: { packStats: r.stats, packs1: today, packs2: today, packsInfo: info } });
	if (r.bp) TCG.smallWelcome(r);
};
TCG.packsPreview = async () => {
	const uid = TCG.uid();
	let real = TCG.st;
	if (uid) { try { real = { ...TCG.fresh(), ...((await ACCOUNT.db.doc(`members/${uid}/tcg/state`).get()).data() || {}) }; } catch (e) { console.warn(e); } }
	TCG.smallWelcome(real.packsInfo || await TCG.packsCompute(real), true);
};
TCG.smallWelcome = (r, preview) => {
	const e = tcgEsc, n = x => x.toLocaleString();
	document.querySelectorAll('.modal.tcgsmallm').forEach(m => m.remove());
	const m = document.createElement('div');
	m.className = 'modal tcgwelm tcgsmallm';
	m.innerHTML = `<div class="panel modal-card tcgwel" role="dialog" aria-label="Smaller packs cost less">
		<h2>📦 Smaller packs cost less now</h2>
		${preview ? `<div class="tcgtest"><b>Preview</b> · ${r.at ? `what your account got on ${e(r.at)}` : 'what your real account will get when this goes live'}. Nothing is paid here.</div>` : ''}
		<p>Packs with fewer cards now cost 10 BP a card: POP Series ${TCG.priceOf('pop1')} BP, Celebrations and Detective Pikachu ${TCG.priceOf('cel25')}, Dragon Vault and Aura Seeker ${TCG.priceOf('dv1')}, 30th Celebration ${TCG.priceOf('me55')}. You paid the full ${TCG.PACK_PRICE} before, so here's the difference back:</p>
		${r.lines.length ? `<table class="tcgwelt"><tbody>${r.lines.map(x => `<tr><td>${e(x.label)}</td><td>+${n(x.bp)} BP</td></tr>`).join('')}</tbody>
			<tfoot><tr><td>Total</td><td>+${n(r.bp)} BP</td></tr></tfoot></table>` : '<p class="note">You hadn\'t opened any of these packs yet.</p>'}
		<p class="note">The site only started counting packs per set today, so the packs you opened before are lost to time 🕰️. The refund is worked out from your cards, the pity counter and, for sets you'd finished, how many packs finishing that set usually takes. From now on every pack is counted: see <b>Pack tracker</b> in the Packs tab.</p>
		<button class="primary" id="welOk">${preview ? 'Close' : 'Collect'}</button></div>`;
	document.body.appendChild(m);
	m.querySelector('#welOk').onclick = () => m.remove();
};
// the tracker: packs opened per set since it started, paid and free (exact), and how much of the set was lost to time before
TCG.packStatLine = (st, setId) => {
	const p = (st.packStats || {})[setId], set = (TCG.sets || []).find(x => x.id === setId);
	if (!p || !set) return '';
	const since = (p.paid || 0) + (p.free || 0), lost = p.pre ? TCG.pct(p.pre, set.cards) : 0;
	let own = 0; for (const id in st.cards) if (TCG.setIdOf(id) === setId) own++;
	const gained = p.pre ? TCG.pct(own, set.cards) - lost : 0;
	const bits = [p.paid ? `${p.paid} paid` : '', p.free ? `${p.free} free` : '', p.boxes ? `${p.boxes} box${p.boxes > 1 ? 'es' : ''}` : '', p.bp ? `${p.bp.toLocaleString()} BP` : '', p.god ? `✨ ${p.god} god pack${p.god > 1 ? 's' : ''}` : ''].filter(Boolean);
	const exact = since ? `${since} pack${since > 1 ? 's' : ''}${bits.length ? ` (${bits.join(' · ')})` : ''}` : '';
	if (!lost) return exact;
	return `${lost}% lost to time${exact ? ` · since ${TCG.trackDay(st)}: ${exact}${gained > 0 ? `, +${gained}% of the set` : ''}` : ''}`;
};
TCG.packTrackerHTML = () => {
	const st = TCG.st; if (!st) return '';
	const rows = (TCG.sets || []).map(s => ({ s, p: (st.packStats || {})[s.id] })).filter(x => x.p && (x.p.pre || x.p.paid || x.p.free))
		.map(x => ({ ...x, tot: (x.p.paid || 0) + (x.p.free || 0), lost: x.p.pre ? TCG.pct(x.p.pre, x.s.cards) : 0 })).sort((a, b) => b.tot - a.tot || b.lost - a.lost);
	const sum = k => rows.reduce((a, x) => a + (x.p[k] || 0), 0);
	return `<details class="tcgbplog tcgtrack"><summary>Pack tracker</summary>${rows.length ? `
		<table><thead><tr><th>Set</th><th title="How much of the set you had before ${TCG.trackDay(st)}">Before ${TCG.trackDay(st)}</th><th>Packs</th><th>Paid</th><th>Free</th><th>BP</th></tr></thead><tbody>
		${rows.map(x => `<tr><td>${tcgEsc(x.s.name)}${x.p.boxes ? ` <span class="note">📦×${x.p.boxes}</span>` : ''}</td><td>${x.lost ? `🕰️ ${x.lost}%` : '–'}</td><td>${x.tot}</td><td>${x.p.paid || 0}</td><td>${x.p.free || 0}</td><td>${(x.p.bp || 0).toLocaleString()}</td></tr>`).join('')}
		</tbody><tfoot><tr><td>All sets</td><td></td><td>${rows.reduce((a, x) => a + x.tot, 0).toLocaleString()}</td><td>${sum('paid').toLocaleString()}</td><td>${sum('free').toLocaleString()}</td><td>${sum('bp').toLocaleString()}</td></tr></tfoot></table>
		${rows.some(x => x.lost) ? `<div class="note">🕰️ How much of each set you had before ${TCG.trackDay(st)}, when the site started counting packs. The packs behind it are lost to time; every pack since is counted.</div>` : ''}`
		: '<div class="note">Open a pack and it shows up here.</div>'}</details>`;
};

// ---------- looks ----------
if (typeof document !== 'undefined') (function () {
	const css = document.createElement('style');
	css.textContent = `
.tcgrew { display: flex; align-items: center; gap: 10px 16px; flex-wrap: wrap; margin-bottom: 8px; font-size: 13px; }
.tcgcheck { display: flex; align-items: center; gap: 8px; }
.tcgbplog { margin: 0 0 10px; font-size: 13px; }
.tcgbplog summary { cursor: pointer; width: fit-content; }
.tcgbplog ul { list-style: none; margin: 6px 0 0; padding: 0; max-height: 260px; overflow-y: auto; border-radius: 8px; background: var(--box2, rgba(255,255,255,.06)); }
.tcgbplog li { display: grid; grid-template-columns: 8.5em 5.5em minmax(0, 1fr); gap: 8px; align-items: baseline; padding: 4px 10px; }
.tcgbplog li + li { border-top: 1px solid rgba(127,127,127,.18); }
.tcgbplog li b { text-align: right; font-variant-numeric: tabular-nums; } .tcgbplog li b.up { color: #3fae5a; } .tcgbplog li b.down { color: #d9534f; }
.tcgbplog li span:last-child { overflow-wrap: anywhere; }
.tcgtrack table { width: 100%; margin-top: 6px; border-collapse: collapse; font-size: 13px; display: block; max-height: 300px; overflow-y: auto; border-radius: 8px; background: var(--box2, rgba(255,255,255,.06)); }
.tcgtrack th, .tcgtrack td { padding: 4px 8px; text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.tcgtrack th:first-child, .tcgtrack td:first-child { text-align: left; white-space: normal; width: 100%; }
.tcgtrack thead th { position: sticky; top: 0; background: var(--panel2, #222); font-weight: 600; }
.tcgtrack tfoot td { border-top: 1px solid rgba(127,127,127,.3); font-weight: 700; }
.tcgtrack > .note { margin-top: 6px; }
@media (max-width: 420px) { .tcgbplog li { grid-template-columns: 5.5em minmax(0, 1fr); } .tcgbplog li span:first-child { grid-column: 1 / -1; } }
.tcgdays { display: inline-flex; gap: 3px; }
.tcgdays span { width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; font-size: 11px; background: var(--box2, rgba(255,255,255,.08)); opacity: .7; }
.tcgdays span.on { background: #f8d030; color: #222; opacity: 1; font-weight: 700; }
.tcgweek { display: flex; align-items: center; gap: 8px 12px; flex-wrap: wrap; background: rgba(248,208,48,.1); border: 1px solid rgba(248,208,48,.45); border-radius: 10px; padding: 7px 10px; margin-bottom: 8px; font-size: 14px; }
.tcgweek button { margin-left: auto; padding: 4px 14px; }
.tcgboxrow { display: flex; flex-direction: column; gap: 4px; align-items: center; border-top: 1px solid rgba(255,255,255,.1); padding-top: 10px; }
.pethappy { flex: none; min-height: 30px; display: flex; justify-content: center; align-items: center; margin: 6px 0 2px; } /* (flex: none: the pet window never squeezes it) */
.pethappy .chip { max-width: 100%; white-space: normal; }
.modal .modal-card.tcgwel { width: min(560px, 94vw); text-align: left; display: flex; flex-direction: column; gap: 10px; max-height: 88vh; overflow: auto; }
.tcgwel h2 { margin: 0; }
.tcgwel p { margin: 0; }
.tcgwelt { width: 100%; border-collapse: collapse; font-size: 14px; }
.tcgwelt td { padding: 5px 4px; border-bottom: 1px solid rgba(255,255,255,.08); }
.tcgwelt td:nth-child(2), .tcgwelt td:nth-child(3) { text-align: right; white-space: nowrap; color: #c28f00; font-weight: 600; }
html[data-theme="night"] .tcgwelt td:nth-child(2), html[data-theme="night"] .tcgwelt td:nth-child(3), html[data-theme="night"] .tcgwelsum { color: #f8d030; }
.tcgwelt tfoot td { font-weight: 700; border-bottom: 0; font-size: 15px; }
.tcgwelnew { font-size: 13px; } .tcgwelnew ul { margin: 6px 0 0; padding-left: 20px; } .tcgwelnew li { margin: 3px 0; }
.tcgwellogos { display: flex; gap: 12px; justify-content: center; } .tcgwellogos img { max-height: 70px; max-width: 200px; }
.tcgwelsum { font-size: 18px; color: #c28f00; text-align: center; font-weight: 700; }
.tcgwel > button { align-self: center; padding: 8px 26px; }
`;
	document.head.appendChild(css);
})();
