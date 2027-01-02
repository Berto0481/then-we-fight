// And Then We Fight: what a card is worth, in the card view (TCG.zoom).
//   Market price: TCGplayer, via tcgcsv.com, saved daily per set in tcg/prices/<set>.json by .github/workflows/fetch-prices.yml
//     ({ at, cat, p: { cardId: [usd, tcgplayer product id] } }).
//   Graded prices: PokeInvest (completed sales, by grade), looked up by TCGplayer product id when someone asks, then kept for
//     everyone in Firestore cardprices/<product id> for a week (their free tier: 1,000 calls a month). The gradedPrice
//     function asks for them: the key lives in config/pokeinvest { key } (set in the Firebase console), out of players' reach. They ask for "Prices by PokeInvest" with a link wherever it shows.
'use strict';
TCG.PRICE_DAYS = 7;
TCG.PRICE_FN = 'https://us-central1-andthenwefight.cloudfunctions.net/gradedPrice';
TCG.marketSets = {};
TCG.market = setId => TCG.marketSets[setId] || (TCG.marketSets[setId] =
	fetch(`tcg/prices/${encodeURIComponent(setId)}.json?d=${new Date().toISOString().slice(0, 10)}`).then(r => (r.ok ? r.json() : null)).catch(() => null));
TCG.usd = v0 => { const v = Number(v0); return v0 == null || !Number.isFinite(v) ? '–' : v >= 1000 ? `$${Math.round(v).toLocaleString('en-US')}` : v >= 100 ? `$${Math.round(v)}` : `$${v.toFixed(2)}`; };
TCG.dayLabel = d => { try { const [y, m, dd] = d.split('-').map(Number); return new Date(y, m - 1, dd).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); } catch { return d; } };

// graded prices: from the shared week-long cache, or (ask = true) from PokeInvest
TCG.gradedCache = {};
TCG.graded = async (pid, ask) => {
	if (!pid) return null;
	if (TCG.gradedCache[pid]) return TCG.gradedCache[pid];
	const db = typeof ACCOUNT !== 'undefined' && ACCOUNT.db;
	if (!db) return null;
	const ref = db.doc(`cardprices/${pid}`);
	try {
		// any member's page can write this cache: numbers as numbers, the link only https, a date not in the future
		const raw = (await ref.get()).data(), d = raw && CLEAN.prices(raw);
		if (d && d.at <= Date.now() + 864e5 && Date.now() - d.at < TCG.PRICE_DAYS * 864e5) return (TCG.gradedCache[pid] = d);
	} catch (e) { console.warn('graded cache', e.code || e); }
	if (!ask) return null;
	// the gradedPrice function (app/functions): it holds the PokeInvest key and writes the shared cache
	try {
		const user = typeof firebase !== 'undefined' && firebase.auth && firebase.auth().currentUser;
		if (user) {
			const r = await fetch(`${TCG.PRICE_FN}?pid=${encodeURIComponent(pid)}`, { headers: { Authorization: 'Bearer ' + await user.getIdToken() } });
			if (r.status === 429) return { err: 1 };
			if (r.ok) { const j = await r.json(); if (j.off) return { off: 1 }; if (j.err) return { err: 1 }; return (TCG.gradedCache[pid] = CLEAN.prices(j)); }
			if (r.status !== 404) return { err: 1 };
		}
	} catch (e) { console.warn('graded price', e); }
	// until that function is installed: the old way, from this page
	if (TCG.piKey === undefined) { try { TCG.piKey = ((await db.doc('config/pokeinvest').get()).data() || {}).key || null; } catch { TCG.piKey = null; } }
	if (!TCG.piKey) return { off: 1 };
	let j;
	try {
		const r = await fetch(`https://www.pokeinvest.io/api/prices/${encodeURIComponent(pid)}`, { headers: { 'X-API-Key': TCG.piKey } });
		if (r.status === 404) j = null; else if (!r.ok) throw new Error(`PokeInvest ${r.status}`); else j = await r.json();
	} catch (e) { console.warn('pokeinvest', e); return { err: 1 }; }
	const g = j && Array.isArray(j.graded) ? j.graded : [];
	const d = { at: Date.now(), url: (j && (j.page_url || (j.card && j.card.page_url))) || '',
		raw: j && j.ungraded && j.ungraded.median_usd ? [j.ungraded.median_usd, j.ungraded.sales || 0] : null,
		g: g.slice(0, 40).map(x => ({ by: String(x.grader || ''), gr: String(x.grade || ''), v: x.median_usd, n: x.sales || 0, last: x.basis === 'last' ? 1 : 0, ch: x.change_vs_previous_window ?? null })).filter(x => x.v) };
	TCG.gradedCache[pid] = CLEAN.prices(d);
	ref.set(d).catch(e => console.warn('graded save', e.code || e));
	return TCG.gradedCache[pid];
};

// the panel beside the card: market price, then the grade ladder (Raw, PSA 8, 9, 10), other graders' 10s, links
TCG.priceHTML = (c, set, m, g) => {
	const e = tcgEsc, mk = m && m.p && m.p[c.i], pid = mk && mk[1], usd = mk && mk[0];
	const find = (by, gr) => g && g.g && g.g.find(x => x.by === by && x.gr === gr);
	const psa10 = find('PSA', '10');
	let ladder = '';
	if (!g) ladder = pid ? '<button class="chip" id="zGraded">📈 Show graded prices</button>' : '';
	else if (g.loading) ladder = '<div class="note">Loading graded prices…</div>';
	else if (g.off) ladder = '<div class="note">Graded prices aren\'t switched on yet. The links below show them.</div>';
	else if (g.err) ladder = '<div class="note">Couldn\'t load graded prices. Try again later, or use the links below.</div>';
	else {
		const raw = g.raw ? { v: g.raw[0], n: g.raw[1] } : usd ? { v: usd, n: 0 } : null;
		const rows = [['Raw', raw], ['PSA 8', find('PSA', '8')], ['PSA 9', find('PSA', '9')], ['PSA 10', psa10]];
		const max = Math.max(1, ...rows.map(r => (r[1] && r[1].v) || 0));
		const arrow = x => x && x.ch != null && Math.abs(x.ch) >= 0.05 ? `<i class="tcgtr ${x.ch > 0 ? 'up' : 'down'}" title="${x.ch > 0 ? 'up' : 'down'} ${Math.round(Math.abs(x.ch) * 100)}% on before">${x.ch > 0 ? '▲' : '▼'}</i>` : '';
		const other = [['CGC', '10'], ['CGC', 'Pristine 10'], ['BGS', '9.5'], ['BGS', '10'], ['BGS', 'Black Label 10'], ['TAG', '10']].map(([b, r]) => find(b, r)).filter(Boolean);
		ladder = (rows.some(r => r[1] && r[0] !== 'Raw') ? `<div class="tcgpsub">Graded · recent sales</div>
			<div class="tcgladder">${rows.map(([lab, x]) => `<div class="tcgrung ${lab === 'PSA 10' ? 'ten' : ''} ${x && (x.last || (x.n && x.n < 3)) ? 'thin' : ''}">
				<span>${lab}</span><i><b style="width:${x ? Math.max(3, Math.round(x.v / max * 100)) : 0}%"></b></i>
				<span>${x ? `${TCG.usd(x.v)}${arrow(x)} <em>${x.last ? 'last sale' : x.n ? `${Number(x.n) || 0} sale${x.n > 1 ? 's' : ''}` : 'market'}</em>` : '<em>too few sales</em>'}</span></div>`).join('')}</div>`
			: '<div class="note">No graded sales of this card yet.</div>')
			+ (other.length ? `<div class="tcgpchips">${other.map(x => `<span>${e(x.by)} ${e(x.gr)} · ${TCG.usd(x.v)}</span>`).join('')}</div>` : '')
			+ `<div class="tcgpcredit">Graded prices by <a href="${e(g.url || 'https://www.pokeinvest.io')}" target="_blank" rel="noopener">PokeInvest</a></div>`;
	}
	const mult = usd && psa10 && psa10.v / usd >= 1.2 ? `<span class="tcgpx">×${(psa10.v / usd).toFixed(1)} as PSA 10</span>` : '';
	// no sales on TCGplayer (the rarest cards, like Gold Stars, sell on eBay): the price from recent eBay sales instead
	const raw = !usd && g && g.raw ? g.raw : null;
	const head = usd ? `<span class="note">Market price</span> <b>${TCG.usd(usd)}</b>${mult}<div class="note">TCGplayer · ${e(TCG.dayLabel(m.at))}</div>`
		: raw ? `<span class="note">Recent sales</span> <b>${TCG.usd(raw[0])}</b>${psa10 && psa10.v / raw[0] >= 1.2 ? `<span class="tcgpx">×${(psa10.v / raw[0]).toFixed(1)} as PSA 10</span>` : ''}<div class="note">Ungraded${raw[1] ? `, ${Number(raw[1]) || 0} sale${raw[1] > 1 ? 's' : ''}` : ''} · not sold on TCGplayer lately</div>`
		: !m ? '<span class="note">Loading prices…</span>'
		: pid && g && g.loading ? '<span class="note">No recent TCGplayer sales. Looking up eBay sales…</span>'
		: pid && g && (g.off || g.err) ? '<span class="note">No recent sales on TCGplayer.</span>'
		: pid ? '<span class="note">No recent sales on TCGplayer or eBay for this card.</span>'
		: '<span class="note">No price for this card yet. The links below search for it.</span>';
	return `<div class="tcgpmarket">${head}</div>${ladder}`;
};
// where to see more: the card on TCGplayer, PriceCharting (every grade), recent PSA 10 sales on eBay
TCG.priceLinks = (c, set, pid) => {
	const q = encodeURIComponent(`${c.n} ${String(c.no).split('/')[0]} ${set.name.replace(' (Japanese)', '')}`);
	return `${pid ? `<a href="https://www.tcgplayer.com/product/${pid}" target="_blank" rel="noopener">TCGplayer ↗</a>` : ''}
		<a href="https://www.pricecharting.com/search-products?type=prices&q=${q}" target="_blank" rel="noopener">PriceCharting ↗</a>
		<a href="https://www.ebay.com/sch/i.html?_nkw=${q}+PSA+10&LH_Sold=1&LH_Complete=1" target="_blank" rel="noopener">eBay sold: PSA 10 ↗</a>`;
};
// fill the panel in an open card view (and keep it up to date as graded prices arrive)
TCG.pricePanel = async (z, c, set) => {
	const box = z.querySelector('.tcgprice');
	if (!box) return;
	const m = await TCG.market(set.id), pid = m && m.p && m.p[c.i] && m.p[c.i][1], lk = z.querySelector('.tcgplinks');
	if (lk) lk.innerHTML = TCG.priceLinks(c, set, pid);
	let g = await TCG.graded(pid, false);
	const draw = () => {
		if (!box.isConnected) return;
		box.innerHTML = TCG.priceHTML(c, set, m, g);
		const b = box.querySelector('#zGraded');
		if (b) b.onclick = async () => { g = { loading: 1 }; draw(); g = await TCG.graded(pid, true); draw(); };
	};
	draw();
	// no TCGplayer price: look up the eBay sales right away (the rest wait for the button, to stay within PokeInvest's free calls)
	const mk = m && m.p && m.p[c.i];
	if (mk && !mk[0] && pid && !g) { g = { loading: 1 }; draw(); g = await TCG.graded(pid, true); draw(); }
};

if (typeof document !== 'undefined') (function () {
	const css = document.createElement('style');
	css.textContent = `
.tcgprice { width: 300px; max-width: 100%; font-size: 14px; }
.tcgpmarket b { font-size: 26px; margin: 0 4px; }
.tcgpx { display: inline-block; font-size: 12px; padding: 2px 8px; border-radius: 6px; background: rgba(255,203,5,.18); color: #ffd84d; vertical-align: 4px; }
.tcgpsub { font-size: 12px; opacity: .8; margin: 12px 0 6px; }
.tcgladder { display: grid; gap: 7px; }
.tcgrung { display: grid; grid-template-columns: 50px minmax(0, 1fr) 128px; align-items: center; gap: 8px; font-size: 13px; }
.tcgrung > i { height: 14px; border-radius: 4px; background: rgba(255,255,255,.08); overflow: hidden; }
.tcgrung > i > b { display: block; height: 100%; border-radius: 4px; background: #6fa8ff; }
.tcgrung.ten > i > b { background: #ffcb05; }
.tcgrung.thin > i > b { opacity: .45; }
.tcgrung em { font-style: normal; font-size: 11px; opacity: .65; margin-left: 4px; }
.tcgtr { font-style: normal; font-size: 10px; margin-left: 3px; } .tcgtr.up { color: #5fd07a; } .tcgtr.down { color: #ff7b72; }
.tcgpchips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; } .tcgpchips span { font-size: 12px; padding: 3px 8px; border-radius: 6px; background: rgba(255,255,255,.08); }
.tcgpcredit { font-size: 11px; opacity: .7; margin-top: 8px; } .tcgpcredit a { color: inherit; }
.tcgplinks { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 13px; flex: 1 1 220px; } .tcgplinks a { color: #8fc1ff; }
#zGraded { margin-top: 10px; }
`;
	document.head.appendChild(css);
})();
