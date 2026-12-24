// Card foils and pull effects (pack openings and the card close-up).
// - Foils: each rarity gets its own light-reactive finish that follows your finger, mouse or (on phones) the way you
//   tilt the phone: glitter (reverse holos), rainbow bands (holo rares), bands and glitter (ex/V), etched lines (full
//   arts), a prism (special illustration rares) and gold metal with shifting colors (the set's chase card). When
//   nothing moves the card, the light drifts across it on its own.
// - Impact frames: the anime-style freeze when a big hit lands: a high-contrast black-and-white frame with speed lines,
//   a shockwave, a screen shake and a colour split on the card. Only for ex/V and up; off with "reduce motion".
TCG.foil = (() => {
	const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
	// which finish a card gets
	const kind = (c, set) => {
		const r = TCG.pullRank(c);
		if (r >= 7) return 'chase';
		if (r >= 6) return 'sir';
		if (r >= 5) return 'fa';
		if (r >= 4) return 'ex';
		if (r >= 3) return 'holo';
		if (c.rev || (set && set.foil)) return 'rev';
		return '';
	};
	const html = k => k ? `<i class="tcgfoil f-${k} idle" aria-hidden="true"><i class="fg"></i><i class="fl"></i></i>` : '';
	// the glitter texture: drawn once, a dark sheet of tiny coloured specks and a few star glints
	let glitter = false;
	const makeGlitter = () => {
		if (glitter || typeof document === 'undefined') return; glitter = true;
		const S = 220, c = document.createElement('canvas'); c.width = c.height = S;
		const g = c.getContext('2d');
		g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
		for (let i = 0; i < 1100; i++) {
			const x = Math.random() * S, y = Math.random() * S, s = Math.random() < 0.85 ? 1 : 2;
			g.fillStyle = `hsl(${Math.random() * 360} 100% ${55 + Math.random() * 40}%)`; g.globalAlpha = 0.35 + Math.random() * 0.65;
			g.fillRect(x, y, s, s);
		}
		g.globalAlpha = 1;
		for (let i = 0; i < 26; i++) {
			const x = Math.random() * S, y = Math.random() * S, l = 3 + Math.random() * 5;
			g.strokeStyle = `hsl(${Math.random() * 360} 100% 85%)`; g.lineWidth = 1;
			g.beginPath(); g.moveTo(x - l, y); g.lineTo(x + l, y); g.moveTo(x, y - l); g.lineTo(x, y + l); g.stroke();
		}
		document.documentElement.style.setProperty('--tcg-glitter', `url(${c.toDataURL('image/png')})`);
	};
	// move the light: x, y from 0 to 1 across the card
	const idleT = new WeakMap();
	const point = (el, x, y) => {
		if (!el) return;
		makeGlitter();
		el.querySelectorAll('.tcgfoil').forEach(f => {
			f.classList.remove('idle', 'sweep');
			f.style.setProperty('--mx', (x * 100).toFixed(1) + '%'); f.style.setProperty('--my', (y * 100).toFixed(1) + '%');
			f.style.setProperty('--hyp', Math.min(1, Math.hypot(x - 0.5, y - 0.5) * 2).toFixed(2));
			clearTimeout(idleT.get(f));
			idleT.set(f, setTimeout(() => { f.style.removeProperty('--mx'); f.style.removeProperty('--my'); f.classList.add('idle'); }, 2600));
		});
	};
	// a quick shine across the card as it arrives
	const sweep = el => {
		if (!el || reduced()) return;
		makeGlitter();
		el.querySelectorAll('.tcgfoil').forEach(f => { f.classList.remove('idle', 'sweep'); void f.offsetWidth; f.classList.add('sweep'); setTimeout(() => { if (f.classList.contains('sweep')) { f.classList.remove('sweep'); f.classList.add('idle'); } }, 1300); });
	};
	// ---- tilting the phone
	const subs = new Set(); let base = null, listening = false, raf = 0, lastXY = null, asked = false;
	const onOri = e => {
		if (e.gamma == null || e.beta == null) return;
		if (!base) base = { b: e.beta, g: e.gamma };
		const cl = v => Math.max(-1, Math.min(1, v));
		lastXY = [cl((e.gamma - base.g) / 28), cl((e.beta - base.b) / 28)];
		if (!raf) raf = requestAnimationFrame(() => { raf = 0; const [x, y] = lastXY; subs.forEach(fn => fn(x, y)); });
	};
	const gyro = fn => {
		if (reduced() || typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) return () => {};
		base = null; subs.add(fn);
		if (!listening) { listening = true; window.addEventListener('deviceorientation', onOri); }
		return () => { subs.delete(fn); if (!subs.size && listening) { listening = false; window.removeEventListener('deviceorientation', onOri); } };
	};
	// iPhones ask before a page may read the tilt: call this inside a tap
	const askMotion = () => {
		if (asked || reduced()) return; asked = true;
		try { const D = window.DeviceOrientationEvent; if (D && typeof D.requestPermission === 'function') D.requestPermission().catch(() => {}); } catch { /* fine */ }
	};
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
	return { kind, html, point, sweep, gyro, askMotion, impact, makeGlitter, reduced };
})();

(() => {
	if (typeof document === 'undefined') return;
	const css = document.createElement('style');
	css.textContent = `
@property --mx { syntax: '<percentage>'; inherits: true; initial-value: 50%; }
@property --my { syntax: '<percentage>'; inherits: true; initial-value: 50%; }
.tcgfoil { position: absolute; inset: 0; border-radius: inherit; pointer-events: none; overflow: hidden; z-index: 2; --mx: 50%; --my: 50%; --hyp: .3; }
.tcgfoil > i { position: absolute; inset: 0; border-radius: inherit; opacity: 0; }
.tcgfoil::before, .tcgfoil::after { content: ''; position: absolute; inset: 0; border-radius: inherit; }
/* rainbow bands that slide as the light moves */
.tcgfoil::before { opacity: 0; mix-blend-mode: color-dodge; filter: brightness(.62) contrast(1.5) saturate(1.3);
	background: repeating-linear-gradient(115deg, hsl(355 95% 64%) 0%, hsl(45 100% 60%) 4.5%, hsl(120 90% 58%) 9%, hsl(190 100% 60%) 13.5%, hsl(250 95% 68%) 18%, hsl(310 95% 66%) 22.5%, hsl(355 95% 64%) 27%);
	background-size: 400% 400%; background-position: calc(var(--mx) * 1.6 - 30%) calc(var(--my) * 1.6 - 30%);
	-webkit-mask-image: radial-gradient(farthest-corner circle at var(--mx) var(--my), #000 0%, rgba(0,0,0,.7) 30%, rgba(0,0,0,.25) 75%); mask-image: radial-gradient(farthest-corner circle at var(--mx) var(--my), #000 0%, rgba(0,0,0,.7) 30%, rgba(0,0,0,.25) 75%); }
/* the glare: a soft highlight where the light hits, darker away from it */
.tcgfoil::after { mix-blend-mode: overlay; opacity: .55;
	background: radial-gradient(farthest-corner circle at var(--mx) var(--my), rgba(255,255,255,.85) 0%, rgba(255,255,255,.3) 18%, rgba(0,0,0,0) 45%, rgba(0,0,0,.28) 100%); }
.tcgfoil .fg { background: var(--tcg-glitter) 0 0 / 160px; background-position: calc(var(--mx) * -.7) calc(var(--my) * -.7); mix-blend-mode: color-dodge;
	-webkit-mask-image: radial-gradient(circle at var(--mx) var(--my), #000 0%, rgba(0,0,0,.55) 35%, rgba(0,0,0,.15) 75%); mask-image: radial-gradient(circle at var(--mx) var(--my), #000 0%, rgba(0,0,0,.55) 35%, rgba(0,0,0,.15) 75%); }
.tcgfoil .fl { mix-blend-mode: overlay; }
/* reverse holo: mostly glitter */
.f-rev::before { opacity: .12; } .f-rev .fg { opacity: .45; }
/* holo rare: bold bands */
.f-holo::before { opacity: .38; } .f-holo .fg { opacity: .1; }
/* ex / V: bands and glitter, brighter */
.f-ex::before { opacity: .4; filter: brightness(.7) contrast(1.6) saturate(1.4); } .f-ex .fg { opacity: .32; } .f-ex::after { opacity: .6; }
/* full art: an etched crosshatch catching a rainbow */
.f-fa::before { opacity: .36; } .f-fa .fg { opacity: .25; }
.f-fa .fl { opacity: .65; background: repeating-linear-gradient(45deg, rgba(255,255,255,0) 0 3px, rgba(255,255,255,.28) 3px 4px), repeating-linear-gradient(-45deg, rgba(255,255,255,0) 0 3px, rgba(255,255,255,.18) 3px 4px);
	-webkit-mask-image: radial-gradient(circle at var(--mx) var(--my), #000 10%, transparent 70%); mask-image: radial-gradient(circle at var(--mx) var(--my), #000 10%, transparent 70%); }
/* special illustration rare: a prism turning around the light */
.f-sir::before { opacity: .38; filter: brightness(.68) contrast(1.6) saturate(1.5); background-size: 100% 100%;
	background: conic-gradient(from calc(var(--mx) * 3.6deg) at var(--mx) var(--my), hsl(355 95% 64%), hsl(45 100% 60%), hsl(120 90% 58%), hsl(190 100% 60%), hsl(250 95% 68%), hsl(310 95% 66%), hsl(355 95% 64%)); }
.f-sir .fg { opacity: .42; } .f-sir::after { opacity: .6; }
.f-sir .fl { opacity: .45; background: repeating-radial-gradient(circle at var(--mx) var(--my), rgba(255,255,255,0) 0 6px, rgba(255,255,255,.3) 6px 7px); }
/* the chase card: gold metal, colours running through it, glitter that twinkles */
.f-chase::before { opacity: .3; mix-blend-mode: color-dodge; background-size: 300% 300%; }
.f-chase .fl { opacity: .5; mix-blend-mode: overlay; background: linear-gradient(115deg, #5a3f00 0%, #c99a1a calc(var(--mx) - 28%), #fff3c4 calc(var(--mx) - 4%), #ffffff var(--mx), #ffd04a calc(var(--mx) + 8%), #7a5a00 calc(var(--mx) + 34%), #3d2a00 100%); }
.f-chase .fg { opacity: .5; animation: tcgtwinkle 1.6s ease-in-out infinite alternate; } .f-chase::after { opacity: .6; }
@keyframes tcgtwinkle { from { filter: brightness(1); } to { filter: brightness(1.8) hue-rotate(40deg); } }
/* when nothing moves it, the light drifts on its own; a sweep runs across once as a card arrives */
.tcgfoil.idle { animation: tcgfoilidle 7s ease-in-out infinite; }
.tcgfoil.sweep { animation: tcgfoilsweep 1.15s cubic-bezier(.3,.1,.3,1) forwards; }
@keyframes tcgfoilidle { 0%, 100% { --mx: 22%; --my: 28%; } 33% { --mx: 78%; --my: 40%; } 66% { --mx: 55%; --my: 78%; } }
@keyframes tcgfoilsweep { from { --mx: -20%; --my: 10%; } to { --mx: 120%; --my: 90%; } }
.f-chase.idle .fl, .f-chase.sweep .fl { transition: none; }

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

/* the close-up: same foils */
.tcgtilt .tcgfoil { border-radius: 12px; }
@media (prefers-reduced-motion: reduce) { .tcgfoil.idle, .tcgfoil.sweep, .f-chase .fg { animation: none !important; } }
`;
	document.head.appendChild(css);
})();
