// Pull effects for pack openings: a hit arrives face down with light leaking out, then lands with an anime-style
// impact frame (a high-contrast frame with speed lines), a shockwave, a screen shake and a colour split on the card.
// Only for ex/V and up; off with "reduce motion".
TCG.foil = (() => {
	const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
	// ---- the impact frame. ov: the opening screen; r: the card's box in it; rank: how big the hit is
	const speedLines = (W, H, cx, cy, clear, n) => {
		const c = document.createElement('canvas'), dpr = Math.min(2, window.devicePixelRatio || 1);
		c.width = W * dpr; c.height = H * dpr; c.className = 'tcgimpl';
		const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#000';
		const far = Math.hypot(W, H);
		for (let i = 0; i < n; i++) {
			const a = Math.random() * Math.PI * 2, w = 0.004 + Math.random() * 0.016, inner = clear * (1 + Math.random() * 0.9);
			g.beginPath();
			g.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
			g.lineTo(cx + Math.cos(a - w) * far, cy + Math.sin(a - w) * far);
			g.lineTo(cx + Math.cos(a + w) * far, cy + Math.sin(a + w) * far);
			g.closePath(); g.fill();
		}
		return c;
	};
	const impact = (ov, f, r, rank) => {
		if (reduced() || !ov || !f) return;
		const o = ov.getBoundingClientRect(), W = o.width, H = o.height, cx = r.x + r.w / 2, cy = r.y + r.h / 2;
		const big = rank >= 6, chase = rank >= 7;
		const box = document.createElement('div');
		box.className = `tcgimpact ${big ? 'big' : 'lite'}`;
		box.appendChild(speedLines(W, H, cx, cy, Math.hypot(r.w, r.h) * 0.55, big ? 170 : 110));
		// a stark copy of the card, right where it is
		const img = f.querySelector('.tcgfront img');
		if (big && img) {
			const cp = document.createElement('img'); cp.src = img.currentSrc || img.src; cp.className = 'tcgimpc'; cp.alt = '';
			Object.assign(cp.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
			box.appendChild(cp);
		}
		const ring = document.createElement('i'); ring.className = 'tcgshock'; ring.style.left = cx + 'px'; ring.style.top = cy + 'px';
		const ring2 = ring.cloneNode(); ring2.classList.add('two');
		ov.appendChild(box); ov.appendChild(ring); if (big) ov.appendChild(ring2);
		// the frames: a white one, an inverted black one, then it melts back into colour (never more than 3 flashes a second)
		const steps = big ? [['a', 0], ['b', chase ? 120 : 100], ['out', chase ? 250 : 210]] : [['a', 0], ['out', 140]];
		steps.forEach(([k, t]) => setTimeout(() => { box.className = `tcgimpact ${big ? 'big' : 'lite'} ${k}`; }, t));
		setTimeout(() => { box.remove(); ring.remove(); ring2.remove(); }, 1300);
		// the screen shakes, the card splits into colours for a moment, and the biggest pulls land in slow motion
		ov.classList.remove('tcgquake', 'q2'); void ov.offsetWidth; ov.classList.add('tcgquake'); if (big) ov.classList.add('q2');
		setTimeout(() => ov.classList.remove('tcgquake', 'q2'), 700);
		f.classList.remove('chroma', 'slowmo'); void f.offsetWidth; f.classList.add('chroma'); if (big) f.classList.add('slowmo');
		setTimeout(() => f.classList.remove('chroma'), 900); setTimeout(() => f.classList.remove('slowmo'), 1700);
	};
	return { impact, reduced };
})();

(() => {
	if (typeof document === 'undefined') return;
	const css = document.createElement('style');
	css.textContent = `
/* face down while a hit builds: light leaks out round the edges */
.tcgreveal .tcgflip:not(.up) .tcgback { box-shadow: 0 0 0 3px rgba(255,255,255,.95), 0 0 26px 8px var(--leak, #ffe9a0), 0 0 70px 24px var(--leak2, rgba(255,200,60,.55)); }
.tcgreveal .tcgflip:not(.up) .tcgback::after { content: ''; position: absolute; inset: 0; border-radius: inherit; box-shadow: inset 0 0 24px 8px var(--leak, #ffe9a0); animation: tcgleak .5s ease-in-out infinite alternate; mix-blend-mode: screen; }
.tcgreveal.r6 .tcgflip:not(.up) .tcgback { animation: tcgleakrb 1.4s linear infinite; } .tcgreveal.r6 .tcgflip:not(.up) .tcgback::after { --leak: #ff9be0; animation: tcgleak .4s ease-in-out infinite alternate, tcghue 1.4s linear infinite; }
.tcgreveal.r7 .tcgflip:not(.up) .tcgback { animation: tcgleakrb .8s linear infinite; } .tcgreveal.r7 .tcgflip:not(.up) .tcgback::after { --leak: #fff; animation: tcgleak .25s ease-in-out infinite alternate, tcghue .9s linear infinite; }
@keyframes tcgleakrb { 0%, 100% { box-shadow: 0 0 0 3px #fff, 0 0 28px 9px #ff6b8a, 0 0 80px 26px rgba(255,107,138,.55); } 25% { box-shadow: 0 0 0 3px #fff, 0 0 28px 9px #ffd36e, 0 0 80px 26px rgba(255,211,110,.55); } 50% { box-shadow: 0 0 0 3px #fff, 0 0 28px 9px #7cf0a5, 0 0 80px 26px rgba(124,240,165,.55); } 75% { box-shadow: 0 0 0 3px #fff, 0 0 28px 9px #7cc8ff, 0 0 80px 26px rgba(124,200,255,.55); } }
@keyframes tcgleak { from { opacity: .75; } to { opacity: 1; } }
@keyframes tcghue { to { filter: hue-rotate(360deg); } }
.tcgreveal.build.r6 .tcgflip, .tcgreveal.build.r7 .tcgflip { animation: tcgcharge .5s ease-in-out infinite alternate, tcgjit .07s steps(2) infinite; }
.tcgreveal.build.r7 .tcgflip { animation: tcgcharge .35s ease-in-out infinite alternate, tcgjit .05s steps(2) infinite; }
@keyframes tcgjit { 0% { translate: -1.5px 1px; } 100% { translate: 1.5px -1px; } }
.tcgflip.spinup { animation: tcgspinup .62s cubic-bezier(.45,.05,.35,1) forwards !important; }
@keyframes tcgspinup { 0% { transform: rotateY(0) scale(1); } 60% { transform: rotateY(400deg) scale(1.12); } 100% { transform: rotateY(540deg) scale(1); } }

/* the impact frame */
.tcgimpact { position: absolute; inset: 0; z-index: 8; pointer-events: none; }
.tcgimpact .tcgimpl { position: absolute; inset: 0; width: 100%; height: 100%; }
.tcgimpact .tcgimpc { position: absolute; border-radius: 14px; object-fit: cover; }
.tcgimpact.lite .tcgimpl { filter: invert(1); opacity: .9; }
.tcgimpact.lite.out { opacity: 0; transition: opacity .35s ease-out; }
.tcgimpact.big.a { background: #fff; } .tcgimpact.big.a .tcgimpc { filter: grayscale(1) contrast(7) brightness(.85); }
.tcgimpact.big.b { background: #000; } .tcgimpact.big.b .tcgimpl { filter: invert(1); } .tcgimpact.big.b .tcgimpc { filter: grayscale(1) contrast(7) invert(1); }
.tcgimpact.big.out { background: transparent; opacity: 0; transition: opacity .45s ease-out; }
.tcgimpact.big.out .tcgimpl { filter: invert(1); }
.tcgshock { position: absolute; z-index: 8; width: 40px; height: 40px; margin: -20px 0 0 -20px; border-radius: 50%; border: 6px solid #fff; pointer-events: none; box-shadow: 0 0 22px 6px rgba(255,255,255,.8), inset 0 0 18px 4px rgba(255,255,255,.7); animation: tcgshock .75s cubic-bezier(.1,.7,.3,1) forwards; }
.tcgshock.two { animation-delay: .12s; border-width: 3px; opacity: 0; }
@keyframes tcgshock { 0% { transform: scale(.3); opacity: 1; } 100% { transform: scale(22); opacity: 0; border-width: 1px; } }
.tcgopen.tcgquake .tcgstage { animation: tcgquake .45s cubic-bezier(.36,.07,.19,.97); }
.tcgopen.tcgquake.q2 .tcgstage { animation: tcgquake2 .65s cubic-bezier(.36,.07,.19,.97); }
@keyframes tcgquake { 10%, 90% { transform: translate(-2px, 1px); } 20%, 80% { transform: translate(4px, -2px); } 30%, 50%, 70% { transform: translate(-6px, 3px); } 40%, 60% { transform: translate(6px, -3px); } }
@keyframes tcgquake2 { 0% { transform: scale(1.06); } 10%, 90% { transform: translate(-3px, 2px); } 20%, 80% { transform: translate(8px, -5px) rotate(.6deg); } 30%, 50%, 70% { transform: translate(-12px, 6px) rotate(-.8deg); } 40%, 60% { transform: translate(12px, -6px) rotate(.8deg); } }
.tcgflip.chroma .tcgfront { animation: tcgchroma .9s ease-out; }
@keyframes tcgchroma { 0% { filter: drop-shadow(7px 0 0 rgba(255,0,70,.85)) drop-shadow(-7px 0 0 rgba(0,210,255,.85)) brightness(1.4); } 100% { filter: none; } }
.tcgpile .tcgflip.slowmo { scale: 1.1; transition: scale 1.6s cubic-bezier(.15,.85,.25,1); }
.tcgpile .tcgflip.slowmo.chroma { scale: 1.16; }
.tcgpile .tcgflip { scale: 1; transition: transform .25s ease, scale .9s cubic-bezier(.2,.8,.3,1); }

`;
	document.head.appendChild(css);
})();
