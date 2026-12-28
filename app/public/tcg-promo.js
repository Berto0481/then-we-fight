// And Then We Fight! Promos: cards made for one player each. Only one copy of each exists anywhere.
//  - its owner gets one free pack, once: it opens with its own heavenly reveal ("ONE OF ONE"), never again, no dupes
//  - it never comes in a normal pack, can't be crafted or sold (priceless), and only changes hands by trade
//  - it keeps its original trainer, shown with the card wherever it goes
//  - a missing one shows face down in the binder: only its holder knows what it looks like up close
// The set sits in the binder like any other, but stays out of the shop and out of the set-count badges; owning a
// 1-of-1 earns its own badge (badges.js: "One of One").
'use strict';
TCG.PROMO = {
	set: { id: 'atwf', name: 'And Then We Fight! Promos', series: 'And Then We Fight!', date: '2026/12/28', cards: 2, shop: false, promo: true },
	cards: [
		{ i: 'atwf-1', n: "MEI's Mew", no: '001/001', t: '5', r: 'One of One', img: 'tcg/img/atwf-1.jpg', k: 'P', s: '1OF1', owner: 'lDnMrIfmWPZDt8rdgfQOYvRNt643', ot: 'MEI' },
		{ i: 'atwf-2', n: "Berto's Zeraora", no: '001/001', t: '5', r: 'One of One', img: 'tcg/img/atwf-2.jpg', k: 'P', s: '1OF1', owner: 'gmxCw9i4aUNO92qoKEDlkEoI5pN2', ot: 'Berto' },
	],
};
TCG.isPromo = c => !!c && (typeof c === 'string' ? c.startsWith('atwf-') : String(c.t) === '5');
TCG.promoCard = id => TCG.PROMO.cards.find(c => c.i === id);
// Bond Cards made since (bondcards.js): kept in the database, loaded once a visit (again after the admin sends one)
TCG.loadPromo = async () => {
	if (TCG.promoLoaded || typeof ACCOUNT === 'undefined' || !ACCOUNT.db || !ACCOUNT.profile) return;
	try {
		const made = (await ACCOUNT.db.collection('promocards').get()).docs.map(d => d.data()).filter(c => c && c.i && c.img).sort((a, b) => (a.at || 0) - (b.at || 0));
		for (const c of made) if (!TCG.PROMO.cards.some(x => x.i === c.i)) TCG.PROMO.cards.push(c);
		TCG.PROMO.set.cards = TCG.PROMO.cards.length;
		TCG.promoLoaded = true;
	} catch (e) { console.warn('promo cards', e.code || e); }
};
// 1-of-1s that have ever been in your binder (opened or traded in): once held, always shown face up (greyed when gone)
TCG.promoSeen = id => { const st = TCG.st || {}; return (st.cards || {})[id] > 0 || (st.promoSeen || []).includes(id) || (st.promoOpened || []).includes(id); };
TCG.notePromoSeen = () => {
	const st = TCG.st; if (!st || !st.cards) return;
	const add = TCG.PROMO.cards.map(c => c.i).filter(id => st.cards[id] > 0 && !(st.promoSeen || []).includes(id));
	if (add.length) TCG.apply({ set: { promoSeen: [...(st.promoSeen || []), ...add] } });
};

// the set and its cards, alongside the real ones
(() => {
	const loadSets = TCG.loadSets, loadSet = TCG.loadSet;
	TCG.loadSets = async () => { const s = await loadSets(); if (!s.some(x => x.id === TCG.PROMO.set.id)) s.unshift(TCG.PROMO.set); return s; }; // first in the list (the binder shows the newest first, so it sits at the end)
	TCG.loadSet = async id => { if (id !== TCG.PROMO.set.id) return loadSet(id); await TCG.loadPromo(); return (TCG.cards[id] = TCG.PROMO.cards); };
	// priceless: no BP for it, no crafting it
	const sellValue = TCG.sellValue, sell = TCG.sell, craft = TCG.craft;
	TCG.sellValue = c => TCG.isPromo(c) ? 0 : sellValue(c);
	TCG.sell = (c, n) => TCG.isPromo(c) ? 0 : sell(c, n);
	TCG.craft = c => { if (TCG.isPromo(c)) { toast('Only one of this card exists. It can only be traded.'); return false; } return craft(c); };
	const load = TCG.load;
	TCG.load = async (...a) => { const r = await load(...a); try { await TCG.loadPromo(); TCG.promoNudge(); TCG.notePromoSeen(); } catch { /* not ready */ } return r; };
	const refresh = TCG.refresh;
	TCG.refresh = (...a) => { const r = refresh(...a); try { TCG.notePromoSeen(); } catch { /* not ready */ } return r; };
	const packsHTML = TCG.packsHTML, bind = TCG.bind;
	TCG.packsHTML = () => TCG.promoPackHTML() + packsHTML();
	TCG.bind = card => { bind(card); card.querySelectorAll('[data-promo]').forEach(b => b.onclick = () => TCG.openPromo(b.dataset.promo)); };
})();

// your promo pack, if it hasn't been opened yet (on the preview, the test collection has its own, for trying it out)
TCG.promoPending = () => {
	const uid = TCG.uid(), st = TCG.st;
	if (!uid || !st) return [];
	return TCG.PROMO.cards.filter(c => c.owner === uid && !(st.promoOpened || []).includes(c.i));
};
TCG.promoPackHTML = () => {
	const p = TCG.promoPending()[0];
	if (!p) return '';
	return `<div class="tcgpromo"><div class="tcgpromopack" aria-hidden="true"><i></i><b>★</b></div>
		<div><b>A pack only you can open</b><div class="note">There's exactly one of what's inside, anywhere. It's free, and it opens once.</div>
		<button class="primary" data-promo="${tcgEsc(p.i)}">Open it</button></div></div>`;
};

// ---------- the reveal ----------
TCG.openPromo = async id => {
	const c = TCG.promoCard(id);
	if (!c || !TCG.promoPending().some(x => x.i === id)) return;
	const quick = TCG.reduced(), sfx = TCG.sfx;
	if (sfx && sfx.unlock) sfx.unlock();
	// it's yours the moment you open it (the reveal can't lose it)
	const saved = TCG.apply({ cards: { [id]: 1 }, set: { promoOpened: [...(TCG.st.promoOpened || []), id] } });
	const ov = document.createElement('div');
	ov.className = 'promoov';
	ov.innerHTML = `<div class="pmsky"></div><div class="pmclouds"><i></i><i></i><i></i><i></i></div><div class="pmrays"></div><canvas class="pmdust"></canvas>
		<div class="pmpack"><i></i><b>★</b></div>
		<div class="pmtitle"><span>ONE</span><span>OF</span><span>ONE</span></div>
		<div class="pmcard"><div class="pmhalo"></div><div class="tcgtilt foil pmtilt" style="background-image:url('${tcgEsc(c.img)}')"><img class="tcgbig" src="${tcgEsc(TCG.big(c.img))}" alt="${tcgEsc(c.n)}" draggable="false"><i class="tcgtiltshine"></i></div></div>
		<div class="pminfo"><h2>${tcgEsc(c.n)}</h2><div>Original trainer: <b>${tcgEsc(c.ot)}</b></div><div class="note">The only one there is. It can be traded, never sold.</div><button class="primary" id="pmDone">Put it in my binder</button></div>
		<div class="pmflash"></div><div class="pmhint">Tap the pack</div>`;
	document.body.appendChild(ov);
	// gold dust drifting up, and a few feathers floating down
	const cv = ov.querySelector('.pmdust'), g = cv.getContext('2d'), dpr = Math.min(2, window.devicePixelRatio || 1);
	const size = () => { cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; };
	size(); addEventListener('resize', size);
	const P = Array.from({ length: quick ? 0 : 90 }, () => ({ x: Math.random(), y: Math.random(), v: 0.0006 + Math.random() * 0.0016, r: 0.6 + Math.random() * 2.2, a: Math.random() * 6.28, f: Math.random() < 0.08 }));
	let run = true, boost = 1;
	const tick = () => {
		if (!run || !ov.isConnected) return;
		g.clearRect(0, 0, cv.width, cv.height);
		for (const p of P) {
			p.a += 0.02;
			if (p.f) { p.y += p.v * 0.9; p.x += Math.sin(p.a) * 0.0009; if (p.y > 1.05) { p.y = -0.05; p.x = Math.random(); } }
			else { p.y -= p.v * boost; p.x += Math.sin(p.a) * 0.0004; if (p.y < -0.05) { p.y = 1.05; p.x = Math.random(); } }
			const x = p.x * cv.width, y = p.y * cv.height;
			if (p.f) { g.save(); g.translate(x, y); g.rotate(Math.sin(p.a) * 0.8); g.fillStyle = 'rgba(255,255,255,.9)'; g.beginPath(); g.ellipse(0, 0, 3 * dpr, 9 * dpr, 0, 0, 7); g.fill(); g.strokeStyle = 'rgba(220,200,150,.7)'; g.lineWidth = dpr; g.beginPath(); g.moveTo(0, -9 * dpr); g.lineTo(0, 9 * dpr); g.stroke(); g.restore(); }
			else { g.fillStyle = `rgba(255,${200 + (p.r * 20 | 0)},${110 + (p.r * 30 | 0)},${0.45 + 0.5 * Math.abs(Math.sin(p.a * 1.7))})`; g.beginPath(); g.arc(x, y, p.r * dpr, 0, 7); g.fill(); }
		}
		requestAnimationFrame(tick);
	};
	requestAnimationFrame(tick);
	// sound: a soft choir-like chord and bells (the effects volume; 🔊 off = silent)
	const chime = (big) => {
		try {
			if (!sfx || !sfx.on || !sfx.on()) return;
			const ac = sfx._tap && sfx._tap().ctx; if (!ac) return;
			const out = ac.createGain(); out.gain.value = 0.22 * (typeof VOL !== 'undefined' ? VOL.rel('fx') : 1); out.connect(ac.destination);
			const t = ac.currentTime;
			(big ? [523.25, 659.25, 783.99, 1046.5, 1318.5] : [783.99, 1174.66]).forEach((f, i) => {
				const o = ac.createOscillator(), e = ac.createGain();
				o.type = big && i < 3 ? 'sine' : 'triangle'; o.frequency.value = f;
				const at = t + (big ? i * 0.09 : i * 0.14), len = big ? 3.2 : 1.4;
				e.gain.setValueAtTime(0.0001, at); e.gain.linearRampToValueAtTime(big && i < 3 ? 0.5 : 0.35, at + (big && i < 3 ? 0.6 : 0.01)); e.gain.exponentialRampToValueAtTime(0.0001, at + len);
				o.connect(e); e.connect(out); o.start(at); o.stop(at + len + 0.1);
			});
		} catch { /* no sound here */ }
	};
	const pack = ov.querySelector('.pmpack'), hint = ov.querySelector('.pmhint');
	const later = (fn, s) => setTimeout(fn, quick ? Math.min(150, s * 1000) : s * 1000);
	later(() => { ov.classList.add('in'); chime(false); }, 0.05);
	let opened = false;
	const open = () => {
		if (opened) return; opened = true; hint.remove();
		ov.classList.add('glow'); boost = 4; chime(false);
		later(() => { ov.classList.add('burst'); chime(true); }, 1.4);
		later(() => ov.classList.add('words'), 1.7);
		later(() => { ov.classList.add('card'); boost = 1.4; }, 3.1);
		later(() => ov.classList.add('done'), 4.3);
	};
	pack.onclick = open; later(() => ov.classList.add('ready'), 0.9);
	if (quick) open();
	// the card follows the pointer, like in the binder
	const tilt = ov.querySelector('.pmtilt');
	tilt.addEventListener('pointermove', e => {
		const r = tilt.getBoundingClientRect(), px = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), py = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
		tilt.style.setProperty('--ry', ((px - 0.5) * 24).toFixed(1) + 'deg'); tilt.style.setProperty('--rx', ((0.5 - py) * 20).toFixed(1) + 'deg');
		tilt.style.setProperty('--sx', (px * 100).toFixed(0) + '%'); tilt.style.setProperty('--sy', (py * 100).toFixed(0) + '%'); tilt.classList.add('on');
	});
	tilt.addEventListener('pointerleave', () => { tilt.style.setProperty('--ry', '0deg'); tilt.style.setProperty('--rx', '0deg'); tilt.classList.remove('on'); });
	ov.querySelector('#pmDone').onclick = async () => {
		run = false; removeEventListener('resize', size);
		ov.classList.add('out'); setTimeout(() => ov.remove(), 600);
		await saved;
		TCG.view.tab = 'binder'; TCG.view.set = TCG.PROMO.set.id;
		if (TCG.box) TCG.draw(); else TCG.open('binder');
		if (typeof BADGES !== 'undefined') BADGES.soon(1500);
	};
};

// a nudge on the home screen when your pack is waiting (once a visit)
TCG.promoNudge = () => {
	if (TCG._promoNudged || !TCG.promoPending().length) return;
	TCG._promoNudged = true;
	setTimeout(() => toast('✨ A pack only you can open is waiting in Cards → Packs.'), 2500);
};

(() => {
	if (typeof document === 'undefined') return;
	const css = document.createElement('style');
	css.textContent = `
.tcgpromo { display: flex; gap: 16px; align-items: center; margin: 8px 0 14px; padding: 14px 16px; border-radius: 14px; background: linear-gradient(135deg, #fffdf6, #f4ead2 60%, #fff8e6); color: #4a3b12; border: 2px solid #e3c271; box-shadow: 0 0 24px rgba(255,214,120,.45); }
.tcgpromo .note { color: #6b5a2c; margin: 2px 0 8px; }
.tcgpromopack, .pmpack { position: relative; width: 64px; height: 92px; border-radius: 8px; flex: none; background: linear-gradient(160deg, #ffffff 0%, #f3efe6 40%, #e9e2d2 60%, #fffaf0 100%); box-shadow: inset 0 0 0 3px #d9b45a, inset 0 0 0 5px #fff6dc, 0 4px 14px rgba(160,120,40,.35); display: grid; place-items: center; overflow: hidden; }
.tcgpromopack b, .pmpack b { font-size: 26px; color: #d4a537; text-shadow: 0 0 10px #ffe7a6; }
.tcgpromopack i, .pmpack i { position: absolute; inset: 0; background: linear-gradient(115deg, transparent 30%, rgba(255,255,255,.9) 45%, transparent 60%); animation: pmsheen 2.6s ease-in-out infinite; }
@keyframes pmsheen { 0% { transform: translateX(-120%); } 60%, 100% { transform: translateX(120%); } }
.tcgslot.t5 img, .tcgsumc.t5 { box-shadow: 0 0 0 3px #f2cf6b, 0 0 16px #fff2c0, 0 0 30px rgba(255,214,120,.6); }
.tcgslot.miss.t5 img[alt='Face down'] { filter: none; opacity: 1; }
.promoov { position: fixed; inset: 0; z-index: 10000; overflow: hidden; display: grid; place-items: center; color: #4a3b12; transition: opacity .6s; }
.promoov.out { opacity: 0; }
.pmsky { position: absolute; inset: 0; background: radial-gradient(ellipse at 50% 45%, #ffffff 0%, #fff8ea 35%, #f3ead6 70%, #e8dcc2 100%); opacity: 0; transition: opacity .8s; }
.promoov.in .pmsky { opacity: 1; }
.pmclouds i { position: absolute; width: 60vmax; height: 26vmax; border-radius: 50%; background: radial-gradient(closest-side, rgba(255,255,255,.95), rgba(255,255,255,0)); filter: blur(6px); animation: pmcloud 26s linear infinite; }
.pmclouds i:nth-child(1) { top: -6vmax; left: -20vmax; } .pmclouds i:nth-child(2) { bottom: -8vmax; right: -24vmax; animation-duration: 32s; animation-direction: reverse; }
.pmclouds i:nth-child(3) { top: 30%; left: -34vmax; animation-duration: 40s; opacity: .7; } .pmclouds i:nth-child(4) { top: 55%; right: -36vmax; animation-duration: 36s; animation-direction: reverse; opacity: .7; }
@keyframes pmcloud { 0% { transform: translateX(0); } 50% { transform: translateX(12vmax); } 100% { transform: translateX(0); } }
.pmrays { position: absolute; left: 50%; top: 50%; width: 220vmax; height: 220vmax; margin: -110vmax 0 0 -110vmax; opacity: 0; transition: opacity 1.2s, transform 1.4s;
	background: repeating-conic-gradient(from 0deg, rgba(255,205,90,.0) 0deg 6deg, rgba(255,205,90,.55) 9deg, rgba(255,226,140,.0) 12deg 20deg);
	-webkit-mask: radial-gradient(circle, #000 0%, rgba(0,0,0,.85) 18%, transparent 55%); mask: radial-gradient(circle, #000 0%, rgba(0,0,0,.85) 18%, transparent 55%); animation: pmspin 60s linear infinite; }
@keyframes pmspin { to { rotate: 360deg; } }
.promoov.in .pmrays { opacity: .45; } .promoov.glow .pmrays { opacity: .8; } .promoov.burst .pmrays { opacity: 1; transform: scale(1.25); }
.pmdust { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.pmpack { width: min(46vw, 210px); height: min(64vw, 300px); border-radius: 14px; cursor: pointer; transform: translateY(40px) scale(.8); opacity: 0; transition: transform .9s cubic-bezier(.2,.9,.3,1.2), opacity .9s, box-shadow 1.2s; z-index: 2; }
.pmpack b { font-size: min(18vw, 84px); }
.promoov.in .pmpack { transform: none; opacity: 1; animation: pmfloat 3.4s ease-in-out infinite 1s; }
@keyframes pmfloat { 50% { translate: 0 -10px; } }
.promoov.glow .pmpack { animation: pmshake .12s linear infinite; box-shadow: inset 0 0 0 3px #d9b45a, inset 0 0 0 5px #fff6dc, 0 0 40px 18px #ffe08a, 0 0 120px 50px rgba(255,210,110,.7); }
@keyframes pmshake { 25% { translate: -2px 1px; } 50% { translate: 2px -1px; } 75% { translate: -1px -2px; } }
.promoov.burst .pmpack { transition: transform .5s ease-in, opacity .5s; transform: scale(1.6); opacity: 0; animation: none; }
.pmflash { position: absolute; inset: 0; background: #fff; opacity: 0; pointer-events: none; }
.promoov.burst .pmflash { animation: pmflash 1.6s ease-out; }
@keyframes pmflash { 0% { opacity: 0; } 12% { opacity: 1; } 100% { opacity: 0; } }
.pmtitle { position: absolute; top: 11%; left: 0; right: 0; text-align: center; font: 900 clamp(34px, 9vw, 84px)/1 Georgia, 'Times New Roman', serif; letter-spacing: .14em; z-index: 3; pointer-events: none; }
.pmtitle span { display: inline-block; margin: 0 .18em; opacity: 0; transform: translateY(20px) scale(.9); filter: blur(6px);
	background: linear-gradient(180deg, #fff6cf 0%, #f2c75a 45%, #b07d14 70%, #f7da82 100%); -webkit-background-clip: text; background-clip: text; color: transparent;
	text-shadow: 0 0 22px rgba(255,214,120,.55); transition: opacity 1s, transform 1.2s cubic-bezier(.2,.9,.3,1.1), filter 1s; }
.promoov.words .pmtitle span { opacity: 1; transform: none; filter: none; }
.promoov.words .pmtitle span:nth-child(2) { transition-delay: .35s; } .promoov.words .pmtitle span:nth-child(3) { transition-delay: .7s; }
.pmcard { position: absolute; top: 50%; left: 50%; width: min(64vw, 300px); transform: translate(-50%, 0) translateY(60vh) scale(.6); opacity: 0; transition: transform 1.6s cubic-bezier(.16,.85,.25,1), opacity 1.2s; z-index: 2; }
.promoov.card .pmcard { transform: translate(-50%, -54%); opacity: 1; }
.pmhalo { position: absolute; inset: -30%; border-radius: 50%; background: radial-gradient(closest-side, rgba(255,250,230,.95), rgba(255,214,120,.55) 45%, rgba(255,214,120,0)); animation: pmhalo 3s ease-in-out infinite; }
@keyframes pmhalo { 50% { transform: scale(1.08); opacity: .8; } }
.pmtilt { position: relative; width: 100%; aspect-ratio: 864 / 1152; border-radius: 12px; box-shadow: 0 0 0 3px #f2cf6b, 0 0 40px rgba(255,214,120,.9); }
.pmtilt img { width: 100%; height: 100%; object-fit: cover; border-radius: 12px; }
.pminfo { position: absolute; bottom: 4%; left: 0; right: 0; text-align: center; opacity: 0; transform: translateY(14px); transition: opacity .8s, transform .8s; z-index: 3; }
.pminfo h2 { margin: 0; color: #6b4b06; } .pminfo .note { color: #7b6a3c; margin: 2px 0 8px; }
.promoov.done .pminfo { opacity: 1; transform: none; }
.pmhint { position: absolute; bottom: 14%; left: 0; right: 0; text-align: center; color: #8a6d24; font-weight: 700; opacity: 0; transition: opacity .6s; z-index: 3; pointer-events: none; }
.promoov.ready .pmhint { opacity: .9; animation: pmpulse 1.6s ease-in-out infinite; }
@keyframes pmpulse { 50% { opacity: .45; } }
.tcgot { color: var(--bgold, #b07d14); font-weight: 700; }
@media (max-height: 640px) { .pmcard { width: min(52vw, 230px); } .pmtitle { top: 4%; } }
@media (prefers-reduced-motion: reduce) { .pmrays, .pmclouds i, .pmhalo, .tcgpromopack i, .pmpack i { animation: none !important; } }
`;
	document.head.appendChild(css);
})();
