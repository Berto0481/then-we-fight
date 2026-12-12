// Opening booster packs, in the style of Pokémon TCG Pocket:
//  - swipe across the top of the pack to cut it (or tap it): the strip flies off and light pours out;
//    a pack with a hit inside glows and throws sparkles while you cut (rainbow for the rarest);
//  - the cards come out as a stack: swipe the top card away (or tap) for the next one;
//    hits come out face down and glowing: tap to flip them, with a flash and a chime;
//  - a summary where the cards pop in, hits last.
// Sounds are made in the browser (no files), follow the sound-effects volume, and can be muted here.
'use strict';

// ---------- sounds ----------
TCG.sfx = (() => {
	let ctx = null, noise = null;
	const on = () => localStorage.getItem('dr-tcg-sound') !== '0';
	const vol = () => Math.max(0, Math.min(1, Number(localStorage.getItem('dr-vol-fx') ?? 50) / 100)) * 0.5;
	const ac = () => {
		if (!on() || !vol()) return null;
		try {
			if (!ctx) {
				ctx = new (window.AudioContext || window.webkitAudioContext)();
				noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
				const d = noise.getChannelData(0);
				for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
			}
			if (ctx.state === 'suspended') ctx.resume();
			return ctx;
		} catch { return null; }
	};
	const out = (c, g = 1) => { const n = c.createGain(); n.gain.value = vol() * g; n.connect(c.destination); return n; };
	// a burst of noise through a moving filter (tearing, swishing)
	const hiss = (dur, type, f0, f1, g, q = 1) => {
		const c = ac(); if (!c) return;
		const t = c.currentTime, src = c.createBufferSource(), f = c.createBiquadFilter(), e = c.createGain();
		src.buffer = noise; f.type = type; f.Q.value = q;
		f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
		e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(1, t + 0.02); e.gain.exponentialRampToValueAtTime(0.0001, t + dur);
		src.connect(f); f.connect(e); e.connect(out(c, g));
		src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
	};
	// a soft bell note
	const bell = (freq, at, dur, g = 0.5, type = 'sine') => {
		const c = ac(); if (!c) return;
		const t = c.currentTime + at, o = c.createOscillator(), o2 = c.createOscillator(), e = c.createGain();
		o.type = type; o.frequency.value = freq; o2.type = 'sine'; o2.frequency.value = freq * 2.01;
		e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(1, t + 0.01); e.gain.exponentialRampToValueAtTime(0.0001, t + dur);
		const g2 = c.createGain(); g2.gain.value = 0.25;
		o.connect(e); o2.connect(g2); g2.connect(e); e.connect(out(c, g));
		o.start(t); o2.start(t); o.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
	};
	const NOTE = n => 440 * Math.pow(2, (n - 69) / 12);
	return {
		on, toggle() { localStorage.setItem('dr-tcg-sound', on() ? '0' : '1'); return on(); },
		unlock: () => ac(),
		cutStart: () => hiss(0.12, 'bandpass', 1500, 2200, 0.25, 2),
		rip: () => { hiss(0.38, 'bandpass', 700, 4200, 0.9, 1.2); hiss(0.25, 'highpass', 3000, 6000, 0.35); },
		whoosh: () => hiss(0.5, 'lowpass', 300, 2400, 0.35),
		swish: () => hiss(0.16, 'highpass', 5000, 1600, 0.45),
		snap: () => bell(NOTE(84), 0, 0.06, 0.12, 'triangle'),
		pop: (k = 0) => bell(NOTE(76 + (k % 5) * 2), 0, 0.12, 0.12),
		// the pack has something good in it: rising sparkle
		shimmer: tier => { const n = tier >= 6 ? 9 : tier >= 5 ? 6 : 4; for (let i = 0; i < n; i++) bell(NOTE(84 + Math.floor(Math.random() * 12)), i * 0.06, 0.35, 0.12); },
		// a hit is revealed: a chime that grows with the rarity
		reveal: rank => {
			const chord = rank >= 7 ? [72, 76, 79, 84, 88, 91, 96] : rank >= 6 ? [72, 76, 79, 84, 88] : rank >= 5 ? [72, 76, 79, 84] : [74, 79, 83];
			chord.forEach((n, i) => bell(NOTE(n), i * (rank >= 6 ? 0.09 : 0.07), rank >= 6 ? 1.4 : 0.8, 0.28));
			if (rank >= 6) hiss(1.2, 'highpass', 8000, 4000, 0.15);
		},
	};
})();

// ---------- opening ----------
TCG.reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
TCG.particles = (root, x, y, n, colors, spread = 1) => {
	if (TCG.reduced()) return;
	for (let k = 0; k < n; k++) {
		const s = document.createElement('i');
		s.className = 'tcgp';
		const a = Math.random() * Math.PI * 2, d = (60 + Math.random() * 160) * spread;
		s.style.left = x + 'px'; s.style.top = y + 'px';
		s.style.setProperty('--dx', Math.cos(a) * d + 'px'); s.style.setProperty('--dy', (Math.sin(a) * d - 40 * spread) + 'px');
		s.style.background = colors[k % colors.length];
		s.style.animationDelay = (Math.random() * 0.25) + 's';
		const sz = 4 + Math.random() * 6; s.style.width = s.style.height = sz + 'px';
		root.appendChild(s);
		setTimeout(() => s.remove(), 1500);
	}
};
const TCG_GOLD = ['#fff6b0', '#ffe066', '#ffd23f', '#fff'], TCG_RAINBOW = ['#ff6b6b', '#ffd93d', '#6bff95', '#6bd5ff', '#c56bff', '#fff'];

TCG.openPacks = async (setId, n = 1, free = false) => {
	if (TCG.opening) return;
	TCG.opening = true;
	let got = null;
	try { got = await TCG.buyMany(setId, n, free); } finally { if (!got) TCG.opening = false; }
	if (!got) return;
	TCG.sfx.unlock();
	const { set, packs } = got, many = packs.length > 1;
	const ov = document.createElement('div');
	ov.className = 'tcgopen';
	TCG.box.appendChild(ov);
	const best = pack => Math.max(...pack.map(c => TCG.rank(c.t)));
	const soundBtn = () => `<button class="tcgsnd" aria-label="${TCG.sfx.on() ? 'Mute pack sounds' : 'Turn pack sounds on'}" title="Pack sounds">${TCG.sfx.on() ? '🔊' : '🔇'}</button>`;
	const bindSound = () => { const b = ov.querySelector('.tcgsnd'); if (b) b.onclick = e => { e.stopPropagation(); TCG.sfx.toggle(); b.outerHTML = soundBtn(); bindSound(); }; };

	// ---- the pack: swipe across the top to cut it, or tap it
	const packScreen = k => {
		const pack = packs[k], top = best(pack), aura = top >= 6 ? 'rainbow' : top >= 4 ? 'gold' : '';
		const art = set.art ? `tcg/packs/${set.id}-${Math.floor(TCG.rand() * set.art)}.webp?v=${TCG.V}` : '';
		const face = art ? `<img class="tcgpackimg" src="${art}" alt="${tcgEsc(set.name)} booster pack" draggable="false">` : `${set.logo ? `<img src="${tcgEsc(set.logo)}" alt="" draggable="false">` : ''}<b>${tcgEsc(set.name)}</b>`;
		ov.innerHTML = `${soundBtn()}<div class="tcgpackwrap">
			<div class="tcgpackhold ${aura}">
				<div class="tcgpack ${art ? 'art' : ''}" tabindex="0" role="button" aria-label="Open the ${tcgEsc(set.name)} pack">${face}<div class="tcgpackfoil"></div></div>
				<div class="tcgpack tcgstrip ${art ? 'art' : ''}" aria-hidden="true">${face}</div>
				<div class="tcgcutline"><i class="tcgcutdot"></i><b class="tcgcutfill"></b></div>
			</div>
			<div class="tcgpackhint">${many ? `Pack ${k + 1} of ${packs.length} · ` : ''}Swipe across the top to open</div>
			${many ? '<button class="tcgskipall">Skip to the summary</button>' : ''}</div>`;
		bindSound();
		const hold = ov.querySelector('.tcgpackhold'), packEl = hold.querySelector('.tcgpack:not(.tcgstrip)'), fill = hold.querySelector('.tcgcutfill');
		let cut = false, drag = null, moved = false, glowing = false, pending = false;
		const glow = () => { // a hit inside: the pack starts to shine as you cut
			if (glowing || !aura) return; glowing = true;
			hold.classList.add('glowing'); TCG.sfx.shimmer(top);
			const r = hold.getBoundingClientRect(), o = ov.getBoundingClientRect();
			const spray = () => { if (!hold.isConnected || cut) return; TCG.particles(ov, r.left - o.left + r.width * Math.random(), r.top - o.top + r.height * 0.2, aura === 'rainbow' ? 6 : 3, aura === 'rainbow' ? TCG_RAINBOW : TCG_GOLD, 0.6); setTimeout(spray, 160); };
			spray();
		};
		const doCut = () => {
			if (cut) return; cut = true;
			packEl.onclick = packEl.onkeydown = null;
			fill.style.width = '100%';
			hold.classList.add('cut');
			TCG.sfx.rip();
			const r = hold.getBoundingClientRect(), o = ov.getBoundingClientRect(), x = r.left - o.left + r.width / 2, y = r.top - o.top + r.height * 0.12;
			TCG.particles(ov, x, y, aura === 'rainbow' ? 70 : aura ? 40 : 14, aura === 'rainbow' ? TCG_RAINBOW : aura ? TCG_GOLD : ['#fff', '#cfe3ff'], aura ? 1.3 : 0.8);
			if (aura) { const f = document.createElement('div'); f.className = `tcgburst ${aura}`; f.style.left = x + 'px'; f.style.top = y + 'px'; ov.appendChild(f); }
			setTimeout(() => { TCG.sfx.whoosh(); stack(k, 0); }, TCG.reduced() ? 150 : 520);
		};
		// swipe
		const x0 = e => { const r = hold.getBoundingClientRect(); return { r, x: e.clientX - r.left, y: e.clientY - r.top }; };
		hold.addEventListener('pointerdown', e => {
			if (cut) return;
			const p = x0(e);
			if (p.y > p.r.height * 0.45) return; // cut near the top
			drag = { start: p.x, w: p.r.width }; moved = false;
			hold.setPointerCapture(e.pointerId); TCG.sfx.cutStart();
		});
		hold.addEventListener('pointermove', e => {
			if (!drag || cut) return;
			const p = x0(e), d = Math.abs(p.x - drag.start);
			if (d > 8) { moved = true; glow(); }
			const from = Math.min(drag.start, p.x), to = Math.max(drag.start, p.x);
			fill.style.left = (from / drag.w * 100) + '%'; fill.style.width = ((to - from) / drag.w * 100) + '%';
			if (d > drag.w * 0.6) { fill.style.left = '0'; doCut(); }
		});
		const end = () => { if (!drag || cut) return; drag = null; if (moved) { fill.style.width = '0'; } };
		hold.addEventListener('pointerup', end); hold.addEventListener('pointercancel', end);
		// a tap (or Enter) cuts it for you
		const autoCut = () => {
			if (cut || pending) return;
			if (moved) { moved = false; return; }
			pending = true; glow();
			fill.style.transition = 'width .2s ease-out'; fill.style.left = '0'; fill.style.width = '100%';
			TCG.sfx.cutStart();
			setTimeout(doCut, 200);
		};
		packEl.onclick = autoCut;
		hold.onclick = e => { if (e.target !== packEl && !packEl.contains(e.target)) autoCut(); };
		packEl.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); autoCut(); } };
		const all = ov.querySelector('.tcgskipall');
		if (all) all.onclick = e => { e.stopPropagation(); summary(); };
		setTimeout(() => packEl.focus(), 50);
	};

	// ---- the cards: a stack; swipe (or tap) the top one away; hits come face down: tap to flip
	const nextPack = k => (k + 1 < packs.length ? packScreen(k + 1) : summary());
	const stack = (k, i) => {
		const pack = packs[k];
		if (i >= pack.length) return nextPack(k);
		const c = pack[i], rank = TCG.rank(c.t), hit = rank >= 4, holo = set.foil || c.rev || rank >= 3, left = pack.length - i - 1;
		ov.innerHTML = `${soundBtn()}<div class="tcgreveal">
			<div class="tcgpile">${Array.from({ length: Math.min(3, left) }, (_, j) => `<i style="--o:${j + 1}"></i>`).join('')}
				<div class="tcgflip ${hit ? 'hit face' : ''} t${c.t} ${i === 0 ? 'rise' : ''}" tabindex="0" role="button" aria-label="${hit ? 'Flip the card' : 'Next card'}">
					<div class="tcgfront ${holo ? 'holo' : ''}"><img src="${tcgEsc(TCG.big(c.img))}" alt="${tcgEsc(c.n)}" draggable="false"></div>
					<div class="tcgback"></div>
				</div></div>
			<div class="tcgcap" ${hit ? 'style="visibility:hidden"' : ''}><b>${tcgEsc(c.n)}</b> <span class="note">${c.energy ? 'Basic Energy' : tcgEsc(c.r)}${c.rev && !set.foil && !c.energy ? ' · reverse holo' : ''}</span>${c.nw ? ' <b class="tcgnew">NEW</b>' : ''}</div>
			<div class="note">${many ? `Pack ${k + 1} of ${packs.length} · ` : ''}${i + 1} / ${pack.length} · ${hit ? 'something special… tap to flip' : 'swipe or tap for the next card'}</div>
			<div class="tcgskips">${many && k + 1 < packs.length ? '<button class="tcgskippack">Next pack</button>' : ''}<button class="tcgskip">${many ? 'Skip to the summary' : 'Skip to the end'}</button></div>
		</div>`;
		bindSound();
		const f = ov.querySelector('.tcgflip');
		let flipped = !hit, done = false;
		if (!hit) requestAnimationFrame(() => setTimeout(() => f.classList.add('up'), 20));
		if (i > 0) TCG.sfx.snap();
		const flip = () => {
			flipped = true; f.classList.add('up'); f.classList.remove('face');
			TCG.sfx.reveal(rank);
			ov.querySelector('.tcgcap').style.visibility = '';
			ov.querySelector('.tcgreveal > .note').textContent = `${many ? `Pack ${k + 1} of ${packs.length} · ` : ''}${i + 1} / ${pack.length} · swipe or tap for the next card`;
			const fl = document.createElement('div'); fl.className = `tcgflash t${c.t}`; ov.appendChild(fl); setTimeout(() => fl.remove(), 900);
			const r = f.getBoundingClientRect(), o = ov.getBoundingClientRect();
			TCG.particles(ov, r.left - o.left + r.width / 2, r.top - o.top + r.height / 2, rank >= 7 ? 120 : rank >= 6 ? 80 : rank >= 5 ? 50 : 28, rank >= 6 ? TCG_RAINBOW : TCG_GOLD, rank >= 6 ? 1.6 : 1.1);
		};
		// the card leaves (a copy flies off) and the next one shows straight away
		const away = (dir = -1) => {
			if (done) return; done = true;
			TCG.sfx.swish();
			const r = f.getBoundingClientRect(), o = ov.getBoundingClientRect(), ghost = f.cloneNode(true);
			ghost.classList.add('ghost'); ghost.style.left = (r.left - o.left) + 'px'; ghost.style.top = (r.top - o.top) + 'px'; ghost.style.width = r.width + 'px'; ghost.style.height = r.height + 'px';
			ghost.style.setProperty('--dir', dir); ghost.style.setProperty('--rot', f.style.getPropertyValue('--rot') || '0deg'); ghost.style.setProperty('--x', f.style.getPropertyValue('--x') || '0px');
			stack(k, i + 1);
			ov.appendChild(ghost); setTimeout(() => ghost.remove(), 500);
		};
		const tap = () => { if (!flipped) flip(); else away(-1); };
		f.onclick = () => { if (f.dataset.dragged) { delete f.dataset.dragged; return; } tap(); };
		f.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(); } else if (e.key === 'ArrowLeft' && flipped) away(-1); else if (e.key === 'ArrowRight' && flipped) away(1); };
		// drag the card sideways to send it away
		let d = null;
		f.addEventListener('pointerdown', e => { if (!flipped) return; d = { x: e.clientX }; f.setPointerCapture(e.pointerId); f.classList.add('drag'); });
		f.addEventListener('pointermove', e => {
			if (!d) return; const dx = e.clientX - d.x;
			if (Math.abs(dx) > 6) f.dataset.dragged = '1';
			f.style.setProperty('--x', dx + 'px'); f.style.setProperty('--rot', (dx / 18) + 'deg');
		});
		const up = e => {
			if (!d) return; const dx = e.clientX - d.x; d = null; f.classList.remove('drag');
			if (Math.abs(dx) > 70) away(Math.sign(dx)); else { f.style.setProperty('--x', '0px'); f.style.setProperty('--rot', '0deg'); }
		};
		f.addEventListener('pointerup', up); f.addEventListener('pointercancel', up);
		ov.querySelector('.tcgskip').onclick = e => { e.stopPropagation(); done = true; summary(); };
		const sp = ov.querySelector('.tcgskippack');
		if (sp) sp.onclick = e => { e.stopPropagation(); done = true; nextPack(k); };
		setTimeout(() => f.focus(), 60);
	};

	// ---- everything you got
	const summary = () => {
		const st = TCG.st, cards = packs.flat().filter(c => !c.energy || !many);
		const holo = c => set.foil || c.rev || TCG.rank(c.t) >= 3;
		let list;
		if (!many) list = packs[0].map(c => ({ c, n: 1, nw: !!c.nw }));
		else {
			// several packs: each card once (×count), rarest first
			const g = new Map();
			for (const c of cards) { const k = c.i + (c.rev ? 'r' : ''); const e = g.get(k); if (e) { e.n++; e.nw = e.nw || c.nw; } else g.set(k, { c, n: 1, nw: !!c.nw }); }
			list = [...g.values()].sort((a, b) => TCG.rank(b.c.t) - TCG.rank(a.c.t) || TCG.sellValue(b.c) - TCG.sellValue(a.c) || a.c.n.localeCompare(b.c.n));
		}
		const grid = list.map(({ c, n, nw }, j) => `<div class="tcgsumc t${c.t} ${holo(c) ? 'holo' : ''}" style="--d:${Math.min(j, 40) * (many ? 0.025 : 0.07)}s"><img src="${tcgEsc(c.img)}" alt="${tcgEsc(c.n)}" loading="lazy">${nw ? '<b class="tcgnew">NEW</b>' : ''}${n > 1 ? `<b class="tcgx">×${n}</b>` : ''}</div>`).join('');
		const hits = packs.flat().filter(c => TCG.rank(c.t) >= 4).length, newN = packs.flat().filter(c => c.nw).length;
		const freeNow = TCG.freeLeft(), cost = k => Math.max(0, k - (freeNow ? 1 : 0)) * TCG.PACK_PRICE;
		const canMany = many && (TCG.test() || st.bp >= cost(packs.length));
		ov.innerHTML = `${soundBtn()}<div class="tcgsum"><h2>${tcgEsc(set.name)}${many ? ` · ${packs.length} packs` : ''}</h2>
			${many ? `<div class="note">${hits ? `${hits} hit${hits > 1 ? 's' : ''} (ex, V and rarer) · ` : ''}${newN} new for your binder${got.cost ? ` · spent ${got.cost} BP` : ''}</div>` : ''}
			<div class="tcgsumgrid ${many ? 'many' : ''}">${grid}</div>
			<div class="note">${many ? '' : `${newN} new for your binder · `}${TCG.progress(set)}/${set.cards} of this set${many ? ` · ${st.bp} BP left` : ''}</div>
			<div class="seat-row" style="margin-top:10px">
				${canMany ? `<button class="primary" id="tAgainMany">Open ${packs.length} more${TCG.test() ? ' (test)' : ` · ${cost(packs.length)} BP`}</button>` : ''}
				${TCG.test() || freeNow ? `<button class="${canMany ? '' : 'primary'}" id="tAgainFree">Open another (${TCG.test() ? 'test' : 'free'})</button>` : `<button class="${canMany ? '' : 'primary'}" id="tAgain" ${st.bp < TCG.PACK_PRICE ? 'disabled' : ''}>Open another · ${TCG.PACK_PRICE} BP</button>`}
				<button id="tMore">Open several…</button>
				<button id="tDone">Done</button>
			</div></div>`;
		bindSound();
		if (!many) packs[0].forEach((c, j) => setTimeout(() => TCG.sfx.pop(j), j * 70));
		const close = () => { ov.remove(); TCG.opening = false; };
		ov.querySelector('#tDone').onclick = () => { close(); TCG.draw(); };
		const again = ov.querySelector('#tAgain') || ov.querySelector('#tAgainFree');
		again.onclick = () => { close(); TCG.openPacks(set.id, 1, again.id === 'tAgainFree'); };
		const againMany = ov.querySelector('#tAgainMany');
		if (againMany) againMany.onclick = () => { close(); TCG.openPacks(set.id, packs.length, freeNow); };
		ov.querySelector('#tMore').onclick = () => { close(); TCG.draw(); TCG.chooseCount(set.id); };
	};
	packScreen(0);
};

// ---------- looks ----------
(() => {
	if (typeof document === 'undefined') return;
	const css = document.createElement('style');
	css.textContent = `
.tcgsnd { position: absolute; top: 10px; right: 10px; z-index: 3; background: rgba(255,255,255,.12); border: 0; color: #fff; font-size: 18px; width: 40px; height: 40px; border-radius: 50%; padding: 0; }
.tcgpackhold { position: relative; touch-action: none; user-select: none; -webkit-user-select: none; }
.tcgpackhold .tcgpack { animation: tcgfloat 2.4s ease-in-out infinite; }
.tcgpackhold .tcgstrip { position: absolute; inset: 0; pointer-events: none; clip-path: inset(0 0 87% 0); opacity: 0; animation: none; }
.tcgpackhold.cut .tcgpack:not(.tcgstrip) { clip-path: inset(13% 0 0 0); animation: tcgpackdrop .65s ease-in .15s forwards; }
.tcgpackhold.cut .tcgstrip { opacity: 1; animation: tcgstripfly .6s cubic-bezier(.3,.7,.4,1) forwards; }
@keyframes tcgstripfly { 0% { transform: translate(0,0) rotate(0); } 100% { transform: translate(55%, -60%) rotate(28deg); opacity: 0; } }
@keyframes tcgpackdrop { 0% { transform: translateY(0); } 30% { transform: translateY(-4%) scale(1.02); } 100% { transform: translateY(70%) scale(.9); opacity: 0; } }
.tcgcutline { position: absolute; left: 3%; right: 3%; top: 12.5%; height: 0; border-top: 3px dashed rgba(255,255,255,.9); filter: drop-shadow(0 0 3px rgba(0,0,0,.9)) drop-shadow(0 0 6px rgba(255,255,255,.6)); pointer-events: none; z-index: 2; }
.tcgpackhold .tcgpack:focus { outline: none; } .tcgpackhold .tcgpack:focus-visible { outline: 3px solid #fff; outline-offset: 4px; }
.tcgreveal .tcgflip:focus { outline: none; } .tcgreveal .tcgflip:focus-visible { outline: 3px solid #fff; outline-offset: 4px; }
.tcgcutdot { position: absolute; top: -7px; left: 0; width: 12px; height: 12px; border-radius: 50%; background: #fff; box-shadow: 0 0 12px 4px rgba(255,255,255,.8); animation: tcgcutguide 1.6s ease-in-out infinite; }
@keyframes tcgcutguide { 0% { left: 0; opacity: 0; } 15% { opacity: 1; } 85% { opacity: 1; } 100% { left: calc(100% - 12px); opacity: 0; } }
.tcgcutfill { position: absolute; top: -3px; left: 0; width: 0; height: 4px; border-radius: 2px; background: #fff; box-shadow: 0 0 14px 5px rgba(255,255,255,.9), 0 0 30px 10px rgba(255,230,120,.6); }
.tcgpackhold.cut .tcgcutline { opacity: 0; transition: opacity .3s .2s; }
.tcgpackhold.glowing.gold .tcgpack:not(.tcgstrip) { box-shadow: 0 0 30px 10px rgba(255,214,64,.75), 0 0 80px 20px rgba(255,214,64,.35); animation: tcgfloat 2.4s ease-in-out infinite, tcgshake .35s ease-in-out infinite; }
.tcgpackhold.glowing.rainbow .tcgpack:not(.tcgstrip) { animation: tcgfloat 2.4s ease-in-out infinite, tcgshake .22s ease-in-out infinite, tcgrainbow 1.2s linear infinite; }
@keyframes tcgshake { 0%,100% { translate: 0 0; } 25% { translate: -2px 1px; } 75% { translate: 2px -1px; } }
@keyframes tcgrainbow { 0% { box-shadow: 0 0 34px 12px #ff6b6b, 0 0 90px 24px rgba(255,107,107,.4); } 25% { box-shadow: 0 0 34px 12px #ffd93d, 0 0 90px 24px rgba(255,217,61,.4); } 50% { box-shadow: 0 0 34px 12px #6bff95, 0 0 90px 24px rgba(107,255,149,.4); } 75% { box-shadow: 0 0 34px 12px #6bd5ff, 0 0 90px 24px rgba(107,213,255,.4); } 100% { box-shadow: 0 0 34px 12px #ff6b6b, 0 0 90px 24px rgba(255,107,107,.4); } }
.tcgburst { position: absolute; width: 20px; height: 20px; margin: -10px 0 0 -10px; border-radius: 50%; pointer-events: none; z-index: 2; animation: tcgburst .9s ease-out forwards; }
.tcgburst.gold { background: radial-gradient(circle, #fff 0%, rgba(255,224,102,.9) 30%, rgba(255,224,102,0) 70%); }
.tcgburst.rainbow { background: conic-gradient(from 0deg, #ff6b6b, #ffd93d, #6bff95, #6bd5ff, #c56bff, #ff6b6b); filter: blur(6px); }
@keyframes tcgburst { 0% { transform: scale(0); opacity: 1; } 100% { transform: scale(40); opacity: 0; } }
.tcgp { position: absolute; border-radius: 50%; pointer-events: none; z-index: 4; box-shadow: 0 0 8px currentColor; animation: tcgp 1.2s cubic-bezier(.15,.7,.3,1) forwards; }
@keyframes tcgp { 0% { transform: translate(0,0) scale(.4); opacity: 1; } 70% { opacity: 1; } 100% { transform: translate(var(--dx), var(--dy)) scale(1); opacity: 0; } }
.tcgpile { position: relative; }
.tcgpile > i { position: absolute; inset: 0; border-radius: 14px; background: #1d3b8f url(tcg/img/back.jpg) center / cover no-repeat; transform: translate(calc(var(--o) * 5px), calc(var(--o) * 5px)); box-shadow: 0 6px 18px rgba(0,0,0,.5); z-index: 0; }
.tcgpile .tcgflip { z-index: 1; transform: translateX(var(--x, 0)) rotate(var(--rot, 0deg)); transition: transform .25s ease; touch-action: none; }
.tcgpile .tcgflip.drag { transition: none; }
.tcgflip.rise { animation: tcgrise .45s cubic-bezier(.2,.8,.3,1.2); }
@keyframes tcgrise { 0% { transform: translateY(60%) scale(.8); opacity: 0; } 100% { transform: translateY(0) scale(1); opacity: 1; } }
.tcgflip.face .tcgback { box-shadow: 0 0 26px 8px rgba(255,214,64,.8); animation: tcgpulse 1s ease-in-out infinite; }
.tcgflip.face.t2 .tcgback, .tcgflip.face.t3 .tcgback { box-shadow: 0 0 34px 12px rgba(255,120,220,.85); }
.tcgflip.face.t4 .tcgback { animation: tcgpulse .7s ease-in-out infinite, tcgrainbow 1s linear infinite; }
@keyframes tcgpulse { 0%,100% { filter: brightness(1); } 50% { filter: brightness(1.35); } }
.tcgflip.ghost { position: absolute; z-index: 5; pointer-events: none; transform: none; animation: tcgaway .45s ease-in forwards; }
.tcgflip.ghost > div { transition: none; }
@keyframes tcgaway { 0% { transform: translateX(var(--x)) rotate(var(--rot)); } 100% { transform: translateX(calc(var(--dir) * 120vw)) rotate(calc(var(--dir) * 35deg)); opacity: .6; } }
.tcgflash { position: absolute; inset: 0; pointer-events: none; z-index: 3; background: radial-gradient(circle at 50% 45%, rgba(255,255,255,.95), rgba(255,230,140,.5) 30%, transparent 65%); animation: tcgflash .8s ease-out forwards; }
.tcgflash.t2, .tcgflash.t3 { background: radial-gradient(circle at 50% 45%, #fff, rgba(255,140,230,.6) 32%, transparent 68%); }
.tcgflash.t4 { background: radial-gradient(circle at 50% 45%, #fff, rgba(255,107,107,.5) 22%, rgba(107,213,255,.45) 40%, rgba(107,255,149,.35) 55%, transparent 72%); animation-duration: 1.3s; }
@keyframes tcgflash { 0% { opacity: 0; } 15% { opacity: 1; } 100% { opacity: 0; } }
.tcgsum .tcgsumc { animation: tcgpopin .35s cubic-bezier(.2,.9,.3,1.3) both; animation-delay: var(--d, 0s); }
@keyframes tcgpopin { 0% { transform: scale(.6) translateY(12px); opacity: 0; } 100% { transform: none; opacity: 1; } }
@media (prefers-reduced-motion: reduce) {
	.tcgpackhold .tcgpack, .tcgflip.rise, .tcgsum .tcgsumc, .tcgcutdot, .tcgflip.face .tcgback { animation: none !important; }
	.tcgpackhold.cut .tcgpack:not(.tcgstrip), .tcgpackhold.cut .tcgstrip { animation: none; opacity: 0; }
}`;
	document.head.appendChild(css);
})();
