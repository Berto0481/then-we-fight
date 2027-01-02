// And Then We Fight: Group admin → Cards → ⚙ Adjust. Fix a player's account without touching the database by hand:
// BP, saved free packs, cards, a partner's bond, and this week's discounted packs, with a note they see, plus their BP
// history to see what happened. Everything goes as a gift (members/{uid}/gifts/{id}) that the player's own site applies
// the next time it loads (TCG.claimGifts), so it's logged in their BP history like any other change.
'use strict';
const ADJ = {};
ADJ.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
ADJ.int = v => { const n = Math.round(Number(String(v || '').replace(/[,\s]/g, '').replace('−', '-'))); return Number.isFinite(n) ? n : 0; };

// p: { uid, name, st (their card collection), pet (their partner's snapshot: { s, bond }) }
ADJ.open = p => {
	document.querySelectorAll('.modal.adjm').forEach(m => m.remove());
	// the player writes their own collection and profile: only numbers reach this page where numbers go (clean.js)
	const e = ADJ.esc, st = CLEAN.tcgState(p.st || {}), wk = typeof TCG !== 'undefined' && TCG.weekKey ? TCG.weekKey() : '';
	const weekUsed = st.weekBuy && st.weekBuy.k === wk ? st.weekBuy.n || 0 : 0, pet = p.pet ? { ...p.pet, s: CLEAN.sprite(p.pet.s), n: CLEAN.str(p.pet.n, 40), bond: CLEAN.num(p.pet.bond) } : null;
	const box = document.createElement('div');
	box.className = 'modal adjm';
	box.onclick = ev => { if (ev.target === box) box.remove(); };
	const sets = (TCG.sets || []).filter(s => s.slots && s.slots.length && !s.promo);
	box.innerHTML = `<div class="panel modal-card adjcard">
		<h2>Adjust ${e(p.name)}</h2>
		<div class="note">Changes apply the next time the site loads for them (right away if they're on). They see the note with each change.</div>
		<div class="adjnow"><span><b>${(st.bp || 0).toLocaleString()}</b> BP</span><span><b>${st.freeBank || 0}</b> saved free packs</span><span><b>${weekUsed}/${TCG.WEEK_MAX || 20}</b> discounted packs used this week</span>${pet ? `<span>Partner <b>${e(pet.n || pet.s)}</b>: ${typeof PET !== 'undefined' ? PET.hearts(pet.bond || 0) : '?'}♥ (${pet.bond || 0} bond)</span>` : ''}</div>
		<div class="adjgrid">
			<label>Battle Points<input id="adjBp" inputmode="numeric" placeholder="e.g. 500 or -1080"></label>
			<label>Free packs<input id="adjFree" inputmode="numeric" placeholder="e.g. 18 or -3"></label>
			<label>Give back discounted packs<input id="adjWeek" inputmode="numeric" placeholder="0–${weekUsed}" ${weekUsed ? '' : 'disabled'}></label>
			<label>Partner bond${pet ? '' : ' <span class="note">(no partner yet)</span>'}<select id="adjPet" ${pet ? '' : 'disabled'}><option value="">No change</option>${pet ? [0, 1, 2, 3, 4, 5].map(h => `<option value="${h}">${h}♥ (${PET.BOND_STEPS[h]} bond)</option>`).join('') : ''}</select></label>
		</div>
		<div class="adjcards"><b>Cards</b> <span class="note">Pick a set, then a card, and how many to give (a minus number takes them away).</span>
			<div class="adjrow"><select id="adjSet"><option value="">Set…</option>${sets.map(s => `<option value="${e(s.id)}">${e(s.name)}</option>`).join('')}</select>
				<select id="adjCard" disabled><option value="">Card…</option></select><input id="adjN" inputmode="numeric" value="1" style="width:60px"><button id="adjAdd">Add</button></div>
			<div id="adjList" class="adjlist"></div></div>
		<label class="adjnote">Note they'll see<input id="adjNote" maxlength="120" placeholder="e.g. Fix for the weekly packs"></label>
		<div class="center"><button class="primary" id="adjSend">Send</button> <button id="adjClose">Close</button></div>
		<details class="adjhist"><summary><b>BP history</b> <span class="note">(their last ${(st.bpLog || []).length})</span></summary>
			${(st.bpLog || []).map(x => `<div class="adjh"><span class="note">${e(new Date(x.t).toLocaleString())}</span><b class="${x.bp < 0 ? 'neg' : ''}">${x.bp > 0 ? '+' : ''}${(x.bp || 0).toLocaleString()}</b><span>${e(x.w)}</span></div>`).join('') || '<div class="note">Nothing yet.</div>'}</details>
	</div>`;
	document.body.appendChild(box);
	const q = s => box.querySelector(s), cards = {};
	q('#adjClose').onclick = () => box.remove();
	const drawList = () => { q('#adjList').innerHTML = Object.entries(cards).map(([id, c]) => `<span class="chip">${c.n > 0 ? '+' : ''}${c.n} × ${e(c.name)} <a href="#" data-rm="${e(id)}">✕</a></span>`).join(' ');
		q('#adjList').querySelectorAll('[data-rm]').forEach(a => a.onclick = ev => { ev.preventDefault(); delete cards[a.dataset.rm]; drawList(); }); };
	q('#adjSet').onchange = async () => {
		const id = q('#adjSet').value, sel = q('#adjCard');
		sel.disabled = true; sel.innerHTML = '<option value="">Loading…</option>';
		if (!id) { sel.innerHTML = '<option value="">Card…</option>'; return; }
		const list = await TCG.loadSet(id).catch(() => null) || [];
		sel.innerHTML = '<option value="">Card…</option>' + list.map(c => `<option value="${e(c.i)}">${e(c.no || '')} ${e(c.n)} · ${e(c.r || '')}${st.cards && st.cards[c.i] ? ` (has ${st.cards[c.i]})` : ''}</option>`).join('');
		sel.disabled = false;
	};
	q('#adjAdd').onclick = () => {
		const id = q('#adjCard').value, n = ADJ.int(q('#adjN').value);
		if (!id || !n) { toast('Pick a card and how many (not 0).'); return; }
		const c = (TCG.cards[q('#adjSet').value] || []).find(x => x.i === id);
		cards[id] = { n: ((cards[id] && cards[id].n) || 0) + n, name: c ? c.n : id };
		if (!cards[id].n) delete cards[id];
		drawList();
	};
	q('#adjSend').onclick = async () => {
		const bp = ADJ.int(q('#adjBp').value), free = ADJ.int(q('#adjFree').value), week = Math.max(0, Math.min(weekUsed, ADJ.int(q('#adjWeek').value)));
		const h = q('#adjPet').value, note = q('#adjNote').value.trim().slice(0, 120);
		const g = { note, at: Date.now(), by: String((ACCOUNT.profile && ACCOUNT.profile.name) || 'the admin').slice(0, 40) };
		const say = [];
		if (bp) { if (Math.abs(bp) > 100000) { toast('BP: up to 100,000 at a time.'); return; } g.bp = bp; say.push(`${bp > 0 ? '+' : ''}${bp.toLocaleString()} BP`); }
		if (free) { if (Math.abs(free) > 500) { toast('Free packs: up to 500 at a time.'); return; } g.free = free; say.push(`${free > 0 ? '+' : ''}${free} free pack${Math.abs(free) === 1 ? '' : 's'}`); }
		if (week) { g.week = week; say.push(`${week} discounted pack${week === 1 ? '' : 's'} back`); }
		if (h !== '' && pet) { g.pet = { s: pet.s, bond: PET.BOND_STEPS[+h] }; say.push(`${pet.n || pet.s} to ${h}♥`); }
		const cl = Object.fromEntries(Object.entries(cards).map(([id, c]) => [id, c.n]));
		if (Object.keys(cl).length) { g.cards = cl; say.push(Object.entries(cards).map(([, c]) => `${c.n > 0 ? '+' : ''}${c.n} ${c.name}`).join(', ')); }
		if (!say.length) { toast('Nothing to change yet.'); return; }
		if (!confirm(`Send to ${p.name}?\n\n${say.join('\n')}${note ? `\n\nNote: ${note}` : ''}`)) return;
		try {
			await ACCOUNT.db.collection(`members/${p.uid}/gifts`).add(g);
			toast(`Sent. ${p.name} gets it the next time the site loads for them.`);
			box.remove();
		} catch (err) { console.error(err); toast(err && err.code === 'permission-denied' ? 'Not allowed.' : "Couldn't send it. Check your connection."); }
	};
};

if (typeof document !== 'undefined') {
	const css = document.createElement('style');
	css.textContent = `
.adjcard { width: min(720px, 95vw); max-height: 92dvh; overflow-y: auto; }
.adjnow { display: flex; flex-wrap: wrap; gap: 6px 16px; margin: 8px 0; font-size: 13px; }
.adjgrid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 8px 12px; margin: 8px 0; }
.adjgrid label, .adjnote { display: flex; flex-direction: column; gap: 3px; font-size: 13px; font-weight: 600; }
.adjnote { margin: 8px 0; }
.adjcards { margin: 8px 0; } .adjrow { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 4px; } .adjrow select { max-width: 260px; }
.adjlist { margin-top: 6px; display: flex; flex-wrap: wrap; gap: 4px; }
.adjhist { margin-top: 10px; } .adjh { display: grid; grid-template-columns: 150px 70px 1fr; gap: 8px; font-size: 12px; padding: 2px 0; border-top: 1px dashed var(--frame-in); }
.adjh b.neg { color: #d9534f; }
`;
	document.head.appendChild(css);
}
