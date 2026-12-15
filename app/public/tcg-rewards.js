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
TCG.heartsOf = bond => typeof PET !== 'undefined' ? PET.hearts(bond || 0) : [0, 10, 40, 100, 200, 400].filter(x => (bond || 0) >= x).length - 1;
// free packs go into the saved bank (top it up for today first, so the two writes agree)
TCG.packsInc = n => { TCG.freeTopUp(); return n ? { freeBank: n } : {}; };

TCG.afterLoad = async () => {
	if (typeof window !== 'undefined' && window.ATWF_NO_AUTO_REWARDS) return; // (tests)
	try { if (!TCG.test()) await TCG.backPay(); } catch (e) { console.warn('back pay', e); }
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
		${TCG.bpLogHTML()}`;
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
TCG.claimGifts = async () => {
	if (!TCG.st || !TCG.uid() || TCG.test() || TCG.claiming || typeof ACCOUNT === 'undefined' || !ACCOUNT.db) return;
	TCG.claiming = true;
	try {
		const snap = await ACCOUNT.db.collection(`members/${TCG.uid()}/gifts`).get();
		for (const doc of snap.docs) {
			const g = doc.data(), got = TCG.st.giftsGot || [];
			if (!got.includes(doc.id)) {
				const bp = Math.max(0, Math.round(Number(g.bp) || 0));
				if (!bp) continue;
				const saved = await TCG.apply({ why: `Gift from ${g.by || 'the admin'}${g.note ? `: ${g.note}` : ''}`, inc: { bp, earnGift: bp }, set: { giftsGot: [doc.id, ...got].slice(0, 50) } },
					`🎁 +${bp} BP from ${g.by || 'the admin'}${g.note ? `: ${g.note}` : ''}`);
				if (!saved) continue;
			}
			await doc.ref.delete().catch(() => {});
		}
	} catch (e) { console.warn('tcg gifts', e.code || e); }
	finally { TCG.claiming = false; }
};
if (typeof document !== 'undefined') document.addEventListener('click', e => { if (e.target && e.target.id === 'tcgBackPrev') TCG.backPayPreview(); });

// ---------- your partner Pokémon ----------
TCG.petVisit = async () => {
	if (!TCG.st || !TCG.ready) return; // the collection loads at sign-in; nothing to pay into before that
	const today = tcgToday();
	if (TCG.st.petDay === today) return;
	TCG.apply({ inc: { bp: TCG.PET_VISIT, earnPet: TCG.PET_VISIT }, set: { petDay: today } }, `🐾 Daily visit: +${TCG.PET_VISIT} BP`);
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
