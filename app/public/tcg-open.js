// Opening booster packs, in the style of Pokémon TCG Pocket (studied frame by frame from recordings of it):
//  - the pack (or the stack of packs) floats in; slide along the line at the top to cut it (or tap); the screen
//    dims while you cut, a light runs along the line; the strip flies off, light pours out, the pack drops away
//    and the cards rise out of it. Several packs are cut together, and the cards run through all of them.
//    A pack with a hit inside glows while you cut and throws sparks when it opens (rainbow for the rarest);
//  - the cards come face up, one at a time: the rarity marks pop in under it (◆ to ★★★, 👑 for the chase
//    cards) and NEW on cards you didn't have; swipe the card away (or tap) for the next;
//  - a hit gets its moment: the background turns iridescent (red/green/blue for the chase cards), the card spins
//    round, a white flash, a glowing rim and twinkling stars, then it calms down;
//  - the results, pack by pack.
// Sounds are made in the browser (nothing to download) to match the game's: a riser into a hit, a pause, a deep
// impact with a bright chord, a tearing cut, swishes and tinks. 🔊 turns them off; it's separate from the
// battle volume. On iPhones the page switches audio to "playback" so the silent switch doesn't mute it.
'use strict';

// ---------- sounds ----------
TCG.sfx = (() => {
	let ctx = null, noise = null, master = null, unlocked = false;
	const on = () => VOL.get('fx') > 0;
	// a short silent WAV: playing it once moves iOS audio to "playback" (not muted by the silent switch)
	const silentWav = () => {
		const n = 800, b = new ArrayBuffer(44 + n), v = new DataView(b), w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
		w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
		v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true);
		for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
		return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
	};
	// call from inside a tap: creates / wakes the audio (browsers only allow sound after a tap)
	const unlock = () => {
		try {
			if (navigator.audioSession) { try { navigator.audioSession.type = 'playback'; } catch { /* older browsers */ } }
			if (!ctx) {
				ctx = new (window.AudioContext || window.webkitAudioContext)();
				master = ctx.createGain(); master.gain.value = 0.7 * VOL.rel('fx'); master.connect(ctx.destination);
				window.addEventListener('atwf-volume', () => { master.gain.setTargetAtTime(0.7 * VOL.rel('fx'), ctx.currentTime, 0.05); });
				noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
				const d = noise.getChannelData(0);
				for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
			}
			if (ctx.state !== 'running') ctx.resume().catch(() => {});
			if (!unlocked) {
				unlocked = true;
				const s = ctx.createBufferSource(); s.buffer = ctx.createBuffer(1, 1, 22050); s.connect(ctx.destination); s.start(0);
				try { const a = new Audio(silentWav()); a.setAttribute('playsinline', ''); a.volume = 0.01; a.play().catch(() => {}); } catch { /* fine without */ }
			}
			return ctx;
		} catch { return null; }
	};
	const ac = () => (on() && ctx ? (ctx.state !== 'running' && ctx.resume().catch(() => {}), ctx) : null);
	const T = (c, at = 0) => c.currentTime + at;
	const env = (c, g, t, a, peak, dur) => {
		g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a);
		g.gain.exponentialRampToValueAtTime(0.0001, t + a + dur);
	};
	// noise through a moving filter: tearing, whooshes, crashes
	const hiss = ({ at = 0, dur, type = 'bandpass', f0, f1, q = 1, peak = 0.5, a = 0.01 }) => {
		const c = ac(); if (!c) return;
		const t = T(c, at), src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
		src.buffer = noise; f.type = type; f.Q.value = q;
		f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + a + dur);
		env(c, g, t, a, peak, dur);
		src.connect(f); f.connect(g); g.connect(master);
		src.start(t, Math.random()); src.stop(t + a + dur + 0.05);
	};
	// a tone (bells, chords, risers, thumps)
	const tone = ({ at = 0, freq, to, dur, type = 'sine', peak = 0.3, a = 0.005, glide, lp }) => {
		const c = ac(); if (!c) return;
		const t = T(c, at), o = c.createOscillator(), g = c.createGain();
		o.type = type; o.frequency.setValueAtTime(freq, t);
		if (to) o.frequency.exponentialRampToValueAtTime(to, t + (glide || dur));
		let node = o;
		if (lp) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(lp[0], t); f.frequency.exponentialRampToValueAtTime(lp[1], t + dur); o.connect(f); node = f; }
		env(c, g, t, a, peak, dur);
		node.connect(g); g.connect(master);
		o.start(t); o.stop(t + a + dur + 0.05);
	};
	const N = n => 440 * Math.pow(2, (n - 69) / 12);
	const bell = (n, at, dur = 0.6, peak = 0.12) => { tone({ at, freq: N(n), dur, peak }); tone({ at, freq: N(n) * 2.76, dur: dur * 0.5, peak: peak * 0.25 }); };
	return {
		on, unlock,
		state: () => (ctx ? ctx.state : 'none'),
		_tap: () => ({ ctx, master }), // for the tests: listen to what comes out
		// sliding along the cut line
		slide: () => hiss({ dur: 0.25, type: 'bandpass', f0: 900, f1: 2600, q: 3, peak: 0.12, a: 0.05 }),
		// the cut: a tearing burst (1–6 kHz, ~0.15 s) with a tail, and the strip flying off
		rip: () => {
			hiss({ dur: 0.16, type: 'bandpass', f0: 2000, f1: 5000, q: 0.7, peak: 0.9, a: 0.004 });
			hiss({ at: 0.03, dur: 0.35, type: 'highpass', f0: 3500, f1: 1200, peak: 0.3 });
			tone({ at: 0.02, freq: 180, to: 60, dur: 0.18, type: 'sine', peak: 0.35 });
		},
		// each pack in a multi-pack opening: a quicker tear, climbing as they go
		popCut: (k, n) => {
			const up = Math.min(1, k / Math.max(1, n - 1));
			hiss({ dur: 0.1, type: 'bandpass', f0: 2200 + up * 1600, f1: 5200 + up * 1500, q: 0.8, peak: 0.55, a: 0.003 });
			tone({ freq: 520 + up * 520, to: 900 + up * 700, dur: 0.07, type: 'triangle', peak: 0.05 });
		},
		// light pours out / the cards rise
		rise: () => { hiss({ dur: 0.55, type: 'lowpass', f0: 300, f1: 3500, peak: 0.28, a: 0.15 }); bell(84, 0.25, 0.8, 0.06); bell(91, 0.35, 0.8, 0.05); },
		// a card swiped away, and the next one settling
		swish: () => hiss({ dur: 0.18, type: 'highpass', f0: 6000, f1: 1500, peak: 0.4, a: 0.01 }),
		settle: () => tone({ freq: 1400, to: 900, dur: 0.05, type: 'triangle', peak: 0.06 }),
		// one rarity mark popping in (they go up the scale)
		tink: k => { bell(88 + [0, 4, 7, 12, 16][k % 5], 0, 0.35, 0.09); },
		newTag: () => { bell(91, 0, 0.3, 0.07); bell(95, 0.06, 0.4, 0.07); },
		// a hit in the pack: shimmer as you cut
		shimmer: big => { for (let i = 0; i < (big ? 9 : 5); i++) bell(84 + Math.floor(Math.random() * 14), i * 0.06, 0.5, 0.06); },
		// the hit's moment: a riser while it spins, a split-second pause, then an impact and a bright chord
		hit: (rank, spin = 0.62) => {
			const big = rank >= 6, top = rank >= 7;
			[0, 7, 12, 16].forEach((d, i) => tone({ freq: N(55 + d), to: N(67 + d + (big ? 5 : 0)), dur: spin, glide: spin, type: 'sawtooth', peak: 0.045 - i * 0.006, a: 0.15, lp: [500, 4500] }));
			hiss({ dur: spin, type: 'bandpass', f0: 600, f1: 6000, q: 2, peak: 0.12, a: spin * 0.8 });
			tone({ at: Math.max(0, spin - 0.18), freq: 200, to: 40, dur: 0.16, type: 'sine', peak: 0.3 }); // the bass drops just before
			const at = spin + 0.08; // …a short silence, then the hit
			tone({ at, freq: 95, to: 38, dur: 0.6, type: 'sine', peak: 0.75, glide: 0.5 });
			hiss({ at, dur: 0.9, type: 'highpass', f0: 2500, f1: 7000, peak: big ? 0.35 : 0.22 });
			const chord = top ? [48, 55, 60, 64, 67, 72, 76, 79, 84] : big ? [48, 55, 60, 64, 67, 72, 76] : [50, 57, 62, 66, 69, 74];
			chord.forEach(n => tone({ at, freq: N(n), dur: big ? 2 : 1.4, type: n < 60 ? 'triangle' : 'sawtooth', peak: n < 60 ? 0.12 : 0.03, a: 0.02, lp: [5000, 900] }));
			for (let i = 0; i < (top ? 16 : big ? 11 : 7); i++) bell(96 + Math.floor(Math.random() * 12), at + 0.05 + i * 0.07, 0.7, 0.05);
		},
		// the results popping in
		pop: k => tone({ freq: N(79 + (k % 6) * 2), dur: 0.09, type: 'triangle', peak: 0.06 }),
	};
})();
// wake the audio on the first tap anywhere, so the first pack already has sound
if (typeof document !== 'undefined') {
	const wake = () => { if (TCG.sfx.on() || (TCG.music && TCG.music.on())) TCG.sfx.unlock(); };
	// music turned back up mid-opening: let it carry on
	document.addEventListener('pointerdown', wake, { capture: true, passive: true });
	document.addEventListener('keydown', wake, { capture: true, passive: true });
}

// ---------- helpers ----------
// move focus to the pack / card only for people using the keyboard (no outline after a tap)
TCG.kbd = false;
if (typeof document !== 'undefined') {
	document.addEventListener('keydown', e => { if (e.key === 'Tab' || e.key === 'Enter' || e.key === ' ' || e.key.startsWith('Arrow')) TCG.kbd = true; }, true);
	document.addEventListener('pointerdown', () => { TCG.kbd = false; }, true);
}
TCG.focus = el => { if (TCG.kbd && el && el.isConnected) el.focus({ preventScroll: true }); };
TCG.pressedAt = 0; // when the last press on a card collected it (its follow-up click is ignored)
TCG.reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
// ---- sparkles: a small particle system on a canvas (glowing four-point glints, additive light, gravity, drag,
// twinkle), so bursts look like light rather than flat dots. One canvas per opening screen.
TCG.fx = (() => {
	const sprites = new Map();
	// a glint: a soft round core in the colour, a white centre, and a thin cross of light
	const sprite = (color, star) => {
		const key = color + (star ? '*' : 'o');
		if (sprites.has(key)) return sprites.get(key);
		const S = 96, c = document.createElement('canvas'); c.width = c.height = S;
		const g = c.getContext('2d'), m = S / 2;
		const rgb = (a) => { const n = parseInt(color.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
		// a coloured halo with a white-hot centre: visible on the light sky and on the bright backgrounds
		const core = g.createRadialGradient(m, m, 0, m, m, m * (star ? 0.36 : 0.5));
		core.addColorStop(0, 'rgba(255,255,255,1)'); core.addColorStop(0.22, 'rgba(255,255,255,.95)'); core.addColorStop(0.4, rgb(1)); core.addColorStop(0.7, rgb(0.35)); core.addColorStop(1, rgb(0));
		g.fillStyle = core; g.beginPath(); g.arc(m, m, m, 0, Math.PI * 2); g.fill();
		if (star) {
			// a four-point flare: thin, long, coloured at the tips, white in the middle
			for (const vert of [false, true]) {
				const lin = vert ? g.createLinearGradient(m, 0, m, S) : g.createLinearGradient(0, m, S, m);
				lin.addColorStop(0, rgb(0)); lin.addColorStop(0.3, rgb(0.85)); lin.addColorStop(0.5, 'rgba(255,255,255,1)'); lin.addColorStop(0.7, rgb(0.85)); lin.addColorStop(1, rgb(0));
				g.fillStyle = lin; g.beginPath();
				if (vert) { g.moveTo(m, 0); g.lineTo(m + 3.2, m); g.lineTo(m, S); g.lineTo(m - 3.2, m); } else { g.moveTo(0, m); g.lineTo(m, m - 3.2); g.lineTo(S, m); g.lineTo(m, m + 3.2); }
				g.closePath(); g.fill();
			}
		}
		sprites.set(key, c); return c;
	};
	const make = root => {
		const cv = document.createElement('canvas'); cv.className = 'tcgfxc'; root.appendChild(cv);
		const g = cv.getContext('2d'); let W = 0, H = 0, dpr = 1, ps = [], raf = 0, last = 0;
		const fit = () => { const r = root.getBoundingClientRect(); dpr = Math.min(2, window.devicePixelRatio || 1); W = r.width; H = r.height; cv.width = W * dpr; cv.height = H * dpr; };
		fit();
		const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null; if (ro) ro.observe(root);
		const R = (a, b) => a + Math.random() * (b - a);
		const frame = t => {
			const dt = Math.min(0.05, (t - (last || t)) / 1000); last = t;
			g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H); g.globalCompositeOperation = 'source-over';
			ps = ps.filter(p => {
				p.age += dt; if (p.age < 0) return true; if (p.age > p.life) return false;
				const k = Math.pow(p.drag, dt * 60);
				p.vx *= k; p.vy = p.vy * k + p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
				const u = p.age / p.life, fadeIn = Math.min(1, p.age / 0.06), fadeOut = u > 0.6 ? 1 - (u - 0.6) / 0.4 : 1;
				const tw = p.tw ? 0.55 + 0.45 * Math.sin(p.age * p.tw + p.ph) : 1;
				const pop = p.pop ? Math.sin(Math.min(1, u * 1.15) * Math.PI) : 1; // glints that grow and shrink in place
				const size = p.size * (p.pop ? pop : 1 - u * 0.55);
				g.globalAlpha = Math.max(0, fadeIn * fadeOut * tw * p.a);
				g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.drawImage(p.img, -size / 2, -size / 2, size, size); g.restore();
				return true;
			});
			g.globalAlpha = 1;
			raf = ps.length ? requestAnimationFrame(frame) : 0; if (!raf) { last = 0; g.clearRect(0, 0, W, H); }
		};
		const go = () => { if (!raf) raf = requestAnimationFrame(frame); };
		const add = p => { ps.push({ age: 0, rot: 0, vr: 0, drag: 0.985, grav: 0, a: 1, tw: 0, ph: Math.random() * 6, ...p }); };
		return {
			count: () => ps.length,
			// a fountain out of the cut: up and outwards, then falling back
			fountain(x, y, w, n, colors) {
				for (let i = 0; i < n; i++) {
					const a = R(-Math.PI * 0.85, -Math.PI * 0.15), sp = R(260, 720), star = Math.random() < 0.45;
					add({ x: x + R(-w / 2, w / 2), y, vx: Math.cos(a) * sp * 0.75, vy: Math.sin(a) * sp, grav: R(650, 900), drag: R(0.975, 0.99), life: R(0.9, 1.7), size: star ? R(30, 60) : R(12, 22),
						img: sprite(colors[i % colors.length], star), vr: R(-3, 3), tw: star ? R(14, 26) : 0, age: -R(0, 0.12) });
				}
				go();
			},
			// motes rising off the pack while you cut a pack with a hit
			motes(x, y, w, n, colors) {
				for (let i = 0; i < n; i++) add({ x: x + R(0, w), y: y + R(-6, 10), vx: R(-20, 20), vy: R(-140, -60), grav: -20, drag: 0.99, life: R(0.8, 1.5), size: R(14, 28), img: sprite(colors[i % colors.length], Math.random() < 0.3), tw: R(8, 16) });
				go();
			},
			// a burst all round the card, and glints popping at its edges
			reveal(rect, n, glints, colors) {
				const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
				for (let i = 0; i < n; i++) {
					const a = R(0, Math.PI * 2), sp = R(180, 620), star = Math.random() < 0.4;
					add({ x: cx + Math.cos(a) * rect.w * 0.25, y: cy + Math.sin(a) * rect.h * 0.25, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, grav: 140, drag: R(0.95, 0.975), life: R(0.8, 1.6),
						size: star ? R(32, 66) : R(12, 22), img: sprite(colors[i % colors.length], star), vr: R(-2, 2), tw: star ? R(12, 22) : 0 });
				}
				for (let i = 0; i < glints; i++) {
					const edge = Math.random() < 0.5, x = edge ? rect.x + (Math.random() < 0.5 ? 0 : rect.w) + R(-14, 14) : rect.x + R(0, rect.w), y = edge ? rect.y + R(0, rect.h) : rect.y + (Math.random() < 0.5 ? 0 : rect.h) + R(-14, 14);
					add({ x, y, vx: 0, vy: 0, life: R(0.5, 0.9), size: R(48, 96), img: sprite(colors[i % colors.length], true), pop: true, vr: R(-1, 1), age: -R(0, 1.4) });
				}
				go();
			},
			// a god pack: glitter falling from the top of the screen
			rain(n, colors) {
				for (let i = 0; i < n; i++) { const star = Math.random() < 0.35; add({ x: R(0, W), y: R(-30, -5), vx: R(-25, 25), vy: R(50, 150), grav: R(10, 40), drag: 0.996, life: R(3, 5.5), size: star ? R(20, 40) : R(8, 16), img: sprite(colors[i % colors.length], star), vr: R(-1.5, 1.5), tw: R(5, 12), a: 0.85 }); }
				go();
			},
			destroy() { cancelAnimationFrame(raf); if (ro) ro.disconnect(); cv.remove(); ps = []; },
		};
	};
	return { make };
})();
const TCG_GOLD = ['#ffd84a', '#ffe9a0', '#ffc21a', '#fff3c4'], TCG_RAINBOW = ['#ff5a6e', '#ffc93d', '#4dff8a', '#45c8ff', '#b15cff', '#ff8adf'], TCG_RGB = ['#ff3045', '#30ff6a', '#3a6bff', '#ffffff'];
// how big a card's moment is when it's pulled: its tier, or the top one for a set's chase card ("ch": THE hit, see build.py)
TCG.pullRank = c => (c.ch ? 7 : TCG.rank(c.t));
// rarity marks under a card, like the game's diamonds and stars (👑: the set's chase card)
TCG.marks = c => {
	if (c.energy) return [];
	const r = TCG.pullRank(c);
	return r >= 7 ? ['👑'] : r >= 4 ? Array(r - 3).fill('★') : Array(r + 1).fill('◆');
};

// ---------- opening ----------
TCG.openPacks = async (setId, n = 1, free = false, opts = {}) => {
	if (TCG.opening) return;
	TCG.sfx.unlock(); // still inside the tap: browsers only allow sound that starts here
	TCG.opening = true; TCG.atResults = false;
	let got = null;
	try { got = await TCG.buyMany(setId, n, free, opts); } finally { if (!got) TCG.opening = false; }
	if (!got) return;
	const { set, packs } = got, many = packs.length > 1, sfx = TCG.sfx;
	// start loading the cards now (during the cut): every small image, and the first two sharp ones
	packs.flat().forEach((c, q) => { const im = new Image(); im.src = c.img; if (q < 2) { const big = new Image(); big.src = TCG.big(c.img); } });
	const ov = document.createElement('div');
	ov.className = 'tcgopen';
	TCG.box.appendChild(ov);
	// background layers: the soft sky, the colors a hit brings, the dim while cutting
	ov.innerHTML = '<div class="tcgsky"></div><div class="tcgrare"></div><div class="tcgdim"></div><div class="tcgstage"></div><div class="tcgvig"></div>';
	const stage = ov.querySelector('.tcgstage'), rareBg = ov.querySelector('.tcgrare'), dim = ov.querySelector('.tcgdim');
	const noop = () => {};
	let fx = TCG.reduced() ? { fountain: noop, motes: noop, reveal: noop, rain: noop, count: () => 0, destroy: noop } : null;
	if (!fx && TCG.gl && TCG.gl.ok()) { try { fx = TCG.gl.make(ov); } catch (e) { console.warn('sparkles (GPU):', e); fx = null; } }
	if (fx && fx.gl) ov.classList.add('glb'); // the drawn light beams replace the CSS ones
	if (!fx) fx = TCG.fx.make(ov);
	if (window.Scene) Scene.setPaused(true); // the moving background behind is covered: stop drawing it
	for (const k of ['beams', 'beamsFlash', 'embers']) if (!fx[k]) fx[k] = noop;
	TCG.fxNow = fx; // (for the tests)
	const mus = TCG.music;
	// 🎵 / 🔊: each opens the volume sliders (the same levels as everywhere on the site)
	ov.insertAdjacentHTML('beforeend', `<div class="tcgsnds">${VOL.button('music', ['music', 'fx'], 'tcgsnd tcgmus')}${VOL.button('fx', ['music', 'fx'], 'tcgsnd tcgfx')}</div>`);
	VOL.bind(ov);
	const rel = el => { const r = el.getBoundingClientRect(), o = ov.getBoundingClientRect(); return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height }; };
	const top = Math.max(0, ...packs.flat().map(TCG.pullRank)), aura = top >= 6 ? 'rainbow' : top >= 4 ? 'gold' : '';
	const edgeOf = c => { const r = TCG.pullRank(c); return r >= 7 ? 'rgb' : r >= 6 ? 'rainbow' : r >= 4 ? 'gold' : (r === 3 || c.rev || set.foil) && !c.energy ? 'holo' : 'plain'; };
	const order = packs.flatMap((p, k) => p.map((c, i) => ({ c, k, i }))); // every card, pack after pack
	const auraOf = p => { const t = Math.max(0, ...p.map(TCG.pullRank)); return t >= 6 ? 'rainbow' : t >= 4 ? 'gold' : ''; };

	// ---- the pack (or the stack of packs): slide along the top to cut, or tap
	const packScreen = () => {
		mus.start('calm'); mus.jingle();
		const art = set.art ? `tcg/packs/${set.id}-${Math.floor(TCG.rand() * set.art)}.webp?v=${TCG.V}` : '';
		const face = art ? `<img class="tcgpackimg" src="${art}" alt="${tcgEsc(set.name)} booster pack" draggable="false">` : `${set.logo ? `<img src="${tcgEsc(set.logo)}" alt="" draggable="false">` : ''}<b>${tcgEsc(set.name)}</b>`;
		const quick = TCG.reduced();
		// the packs stand in a row, one behind the other (up to 12 drawn; with more, each one stands for a few)
		const V = Math.min(packs.length, 12), per = V > 1 ? (packs.length - 1) / (V - 1) : 0;
		const groupOf = v => v === 0 ? [0] : Array.from({ length: Math.round(1 + v * per) - Math.round(1 + (v - 1) * per) }, (_, q) => Math.round(1 + (v - 1) * per) + q);
		const auraGroup = v => { const g = groupOf(v).map(k => auraOf(packs[k])); return g.includes('rainbow') ? 'rainbow' : g.includes('gold') ? 'gold' : ''; };
		const pkHTML = v => `<div class="tcgpk ${v ? '' : 'front'} ${auraGroup(v) ? 'a-' + auraGroup(v) : ''}" style="--k:${v}">
				<div class="tcgpack ${art ? 'art' : ''} tcgpbody${v ? '' : ' tcgmain'}" ${v ? 'aria-hidden="true"' : `tabindex="0" role="button" aria-label="Open the ${tcgEsc(set.name)} pack${many ? 's' : ''}"`}>${face}${v ? '' : '<div class="tcgpackfoil"></div>'}</div>
				<div class="tcgpack ${art ? 'art' : ''} tcgpstrip" aria-hidden="true">${face}</div></div>`;
		stage.innerHTML = `<div class="tcgpackwrap">
			<div class="tcgpackhold zoom ${aura} ${quick ? '' : 'fly'}" style="--v:${V}">
				<div class="tcgrow">${Array.from({ length: V }, (_, j) => pkHTML(V - 1 - j)).join('')}</div>
				<div class="tcgbeams ${auraOf(packs[0])}"></div>
				<div class="tcgcutline"><i class="tcgcutdot"></i><b class="tcgcutfill"></b></div>
			</div>
			<div class="tcgpackhint">${many ? `<b class="tcgleft">${packs.length}</b> packs · ` : ''}Slide along the line to open</div>
			${many ? '<button class="tcgskipall">Skip to the results</button>' : ''}</div>`;
		const hold = stage.querySelector('.tcgpackhold'), row = hold.querySelector('.tcgrow'), packEl = hold.querySelector('.tcgmain'), fill = hold.querySelector('.tcgcutfill');
		const pks = [...hold.querySelectorAll('.tcgpk')].sort((a, b) => a.style.getPropertyValue('--k') - b.style.getPropertyValue('--k'));
		// a god pack inside: the pack won't sit still, and light leaks out of it in every colour
		if (packs.some(p => p.god) && !quick) { hold.classList.add('godhold'); hold.insertAdjacentHTML('afterbegin', '<div class="gcaura"></div>'); stage.querySelector('.tcgpackhint').insertAdjacentHTML('afterbegin', '<b class="tcggodhint">…is it shaking?</b> '); }
		// they fly in from the side, swing round to face you, and the view moves in close to the top of the front one
		if (!quick) { sfx.slide(); setTimeout(() => { if (hold.isConnected) hold.classList.remove('fly'); }, 1200); }
		let cut = false, drag = null, moved = false, glowing = false, pending = false;
		const glow = () => { // something good inside: it starts to shine as you cut
			dim.classList.add('on');
			if (glowing || !aura) return; glowing = true;
			hold.classList.add('glowing'); sfx.shimmer(aura === 'rainbow');
			const cols = aura === 'rainbow' ? TCG_RAINBOW : TCG_GOLD;
			const spray = () => { if (!hold.isConnected || cut) return; const r = rel(packEl); fx.motes(r.x, r.y + r.h * 0.1, r.w, aura === 'rainbow' ? 4 : 2, cols); fx.embers(r, aura === 'rainbow' ? 3 : 2, cols); setTimeout(spray, 90); };
			spray();
			// light leaking out of the top of the pack
			const r = rel(packEl); fx.beams(aura === 'rainbow' ? 0.55 : 0.4, r.x + r.w / 2, r.y + r.h * 0.12, aura === 'rainbow' ? 1 : 0, r.w * 1.1, 0.9, -Math.PI / 2, 1);
		};
		const SCRAP = ['#eef2fa', '#c9d2e4', '#ffffff', '#aeb9d2', '#dfe6f3'];
		// each pack opens in the front pack's place, so its spot on screen is measured once (no measuring mid-motion)
		let frontRect = null;
		const jolt = () => { try { stage.animate([{ transform: 'translate(0,0)' }, { transform: 'translate(5px,-3px)' }, { transform: 'translate(-5px,3px)' }, { transform: 'translate(3px,-2px)' }, { transform: 'translate(0,0)' }], { duration: 260, easing: 'ease-out' }); } catch { /* old browser */ } };
		// one pack opens: a jagged tear, its top flips away, its body drops; light and sparkles if there's a hit inside
		const openPk = (el, a, first) => {
			const body = el.querySelector('.tcgpbody'), strip = el.querySelector('.tcgpstrip');
			if (!quick) {
				const pts = [], N = 22;
				for (let q = 0; q <= N; q++) pts.push([q / N * 100, 13 + (q % 2 ? 1.6 : -1.2) * (0.5 + Math.random())]);
				const edge = pts.map(([px, py]) => `${px.toFixed(1)}% ${py.toFixed(1)}%`);
				body.style.clipPath = `polygon(${edge.join(',')}, 100% 100%, 0% 100%)`;
				strip.style.clipPath = `polygon(0% 0%, 100% 0%, ${edge.slice().reverse().join(',')})`;
				strip.style.setProperty('--sx', (40 + Math.random() * 50).toFixed(0) + '%');
			}
			el.classList.remove('lit'); el.classList.add('open');
			const r = frontRect || rel(body), x = r.x + r.w / 2, y = r.y + r.h * 0.12;
			fx.scraps && fx.scraps(r.x, r.x + r.w, y, first ? 34 : 18, SCRAP);
			if (a) {
				const big = first || a === 'rainbow';
				fx.fountain(x, y, r.w * 0.8, a === 'rainbow' ? (big ? 120 : 80) : (big ? 70 : 45), a === 'rainbow' ? TCG_RAINBOW : TCG_GOLD);
				fx.beams(0.9, x, y, a === 'rainbow' ? 1 : 0, r.w * 1.3, 1.0, -Math.PI / 2, 1); fx.beamsFlash(a === 'rainbow' ? 2.2 : 1.6);
				setTimeout(() => fx.beams(0), first ? 650 : 300);
				if (!first && !quick) { jolt(); vib(30); }
			}
		};
		const doCut = () => {
			if (cut) return; cut = true;
			packEl.onclick = packEl.onkeydown = null;
			fill.style.left = '0'; fill.style.width = '100%';
			frontRect = rel(packEl);
			hold.classList.add('cut');
			sfx.rip(); mus.start('full');
			openPk(pks[0], auraOf(packs[0]), true);
			const left = stage.querySelector('.tcgleft');
			if (left) left.textContent = packs.length - 1;
			// several packs: the view glides to the next one, which pops, and on down the row
			// several packs: the view glides down the row in one steady move, and each pack tears as the view reaches it
			const steps = many && !quick ? V - 1 : 0;
			const per = Math.max(150, Math.min(260, 2400 / V)), T = steps * per, lead = 280;
			let opened = 1;
			if (steps) {
				row.getAnimations().forEach(an => { if (an.animationName === 'tcgflyin') an.finish(); });
				hold.classList.remove('fly');
				const glide = row.animate([{ transform: 'translateZ(0) translateY(0)' }, { transform: `translateZ(${steps * 85}px) translateY(${steps * 7}px)` }],
					{ duration: T, delay: lead, easing: 'cubic-bezier(.35,0,.65,1)', fill: 'forwards' });
				// when the view reaches pack v (with that easing): find the time by sampling the curve once
				const ease = x => { // the same curve, sampled: cubic-bezier(.35,0,.65,1)
					let lo = 0, hi = 1; const bx = t => 3 * (1 - t) * (1 - t) * t * .35 + 3 * (1 - t) * t * t * .65 + t * t * t, by = t => 3 * (1 - t) * t * t + t * t * t;
					for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (bx(m) < x) lo = m; else hi = m; }
					return by((lo + hi) / 2);
				};
				const timeAt = prog => { let lo = 0, hi = 1; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (ease(m) < prog) lo = m; else hi = m; } return lead + (lo + hi) / 2 * T; };
				for (let v = 1; v <= steps; v++) {
					const a = auraGroup(v);
					if (a) setTimeout(() => { if (hold.isConnected) pks[v].classList.add('lit'); }, timeAt(Math.max(0, (v - 1.6) / steps)));
					setTimeout(() => {
						if (!hold.isConnected) return;
						openPk(pks[v], a, false);
						sfx.popCut(v, V);
						opened += groupOf(v).length;
						if (left) left.textContent = Math.max(0, packs.length - opened);
					}, timeAt(Math.max(0, (v - 0.45) / steps)));
				}
				hold.__glide = glide;
			}
			const allOpen = steps ? lead + T + 120 : 0;
			setTimeout(() => { sfx.rise(); dim.classList.remove('on'); }, quick ? 0 : 260 + allOpen);
			setTimeout(() => card(0), quick ? 150 : 560 + allOpen);
		};
		// slide along the top
		const at = e => { const r = hold.getBoundingClientRect(); return { r, x: e.clientX - r.left, y: e.clientY - r.top }; };
		hold.addEventListener('pointerdown', e => {
			if (cut) return;
			const p = at(e);
			if (p.y > p.r.height * 0.45) return;
			drag = { start: p.x, w: p.r.width }; moved = false;
			hold.setPointerCapture(e.pointerId); sfx.slide();
		});
		hold.addEventListener('pointermove', e => {
			if (!drag || cut) return;
			const p = at(e), d = Math.abs(p.x - drag.start);
			if (d > 8) { moved = true; glow(); }
			const from = Math.max(0, Math.min(drag.start, p.x)), to = Math.min(drag.w, Math.max(drag.start, p.x));
			fill.style.left = (from / drag.w * 100) + '%'; fill.style.width = ((to - from) / drag.w * 100) + '%';
			if (d > drag.w * 0.6) doCut();
		});
		const end = () => { if (!drag || cut) return; drag = null; if (moved) { fill.style.width = '0'; dim.classList.remove('on'); } };
		hold.addEventListener('pointerup', end); hold.addEventListener('pointercancel', end);
		// a tap (or Enter) cuts it for you
		const autoCut = () => {
			if (cut || pending) return;
			if (moved) { moved = false; return; }
			pending = true; glow();
			fill.style.transition = 'width .22s ease-out'; fill.style.left = '0'; fill.style.width = '100%';
			sfx.slide();
			setTimeout(doCut, 220);
		};
		packEl.onclick = autoCut;
		hold.onclick = e => { if (!packEl.contains(e.target)) autoCut(); };
		packEl.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); autoCut(); } };
		const all = stage.querySelector('.tcgskipall');
		if (all) all.onclick = e => { e.stopPropagation(); results(); };
		setTimeout(() => TCG.focus(packEl), 50);
	};

	// ---- ✨ a god pack's entrance: the screen goes white, then dark; rainbow light starts to turn; GOD slams in, then
	// PACK, then everything explodes in colour and the god theme starts. Tap to go on once it has landed.
	let rainT = null;
	const rainOn = on => { clearInterval(rainT); rainT = null; if (on && !TCG.reduced()) rainT = setInterval(() => { if (!ov.isConnected) return rainOn(false); fx.rain(3, TCG_RAINBOW); }, 150); };
	const vib = pattern => { try { if (navigator.vibrate && sfx.on()) navigator.vibrate(pattern); } catch { /* not on this device */ } };
	const godCine = (kind, next) => {
		const demi = kind === 'demi', words = demi ? ['DEMI-GOD', 'PACK'] : ['GOD', 'PACK'], quick = TCG.reduced();
		clearTimeout(calmTimer); stage.innerHTML = ''; dim.classList.remove('on'); rareBg.className = 'tcgrare';
		const c = document.createElement('div');
		c.className = 'tcggodcine';
		c.innerHTML = `<div class="gcdark"></div><div class="gcrays"></div><div class="gcglow"></div>
			<div class="gctitle${demi ? ' demi' : ''}"><b class="gcw">${words[0]}</b><b class="gcw">${words[1]}</b></div>
			<div class="gcring"></div><div class="gcflash"></div><div class="gcskip">Tap to open it</div>`;
		ov.appendChild(c);
		// the drawn beams move into this screen (between the dark sky and the title); sparkles go over everything
		if (fx.gl) { fx.mountBeams(c, c.querySelector('.gcrays')); ov.classList.add('godon'); c.classList.add('gl'); }
		const t0 = performance.now(), T = [], later = (fn, s) => T.push(setTimeout(fn, s * 1000));
		const mid = () => { const r = rel(c); return [r.x + r.w / 2, r.y + r.h / 2, Math.max(r.w, r.h)]; };
		let warpT = null;
		const warpOn = on => { clearInterval(warpT); warpT = null; if (on && fx.warp && !quick) warpT = setInterval(() => { if (!c.isConnected) return warpOn(false); const [mx, my] = mid(); fx.warp(mx, my, 10, ['#ffffff', '#cfe3ff', '#ffd6f5', '#fff3c4']); }, 60); };
		const at = quick ? { god: 0.2, pack: 0.5, hit: 0.8 } : mus.on() ? mus.godIntro(demi) : { god: 1.25, pack: 1.95, hit: 2.7 };
		if (!quick && !mus.on() && sfx.on()) sfx.hit(7, at.hit);
		const shake = () => { if (quick) return; ov.classList.remove('gshake'); void ov.offsetWidth; ov.classList.add('gshake'); };
		const burst = (x, n) => { const r = rel(c); fx.fountain(r.x + r.w * x, r.y + r.h * 0.66, r.w * 0.18, n, TCG_RAINBOW); };
		const [w1, w2] = c.querySelectorAll('.gcw');
		later(() => { c.classList.add('rays'); const [mx, my, ms] = mid(); fx.beams(0.45, mx, my, 1, ms * 0.35, 0, 0, 0.15); warpOn(true); }, 0.25);
		later(() => { w1.classList.add('in'); shake(); burst(0.3, 45); vib(70); fx.beamsFlash(1.1); fx.beams(0.6); }, at.god);
		later(() => { w2.classList.add('in'); shake(); burst(0.7, 45); vib(70); fx.beamsFlash(1.4); fx.beams(0.75); }, at.pack);
		later(() => {
			c.classList.add('hit'); shake(); vib([140, 70, 260]);
			const r = rel(c);
			warpOn(false);
			{ const [mx, my, ms] = mid(); fx.beams(0.9, mx, my, 2, ms * 0.5, 0, 0, 0.2); fx.beamsFlash(2.4); if (fx.warp) fx.warp(mx, my, 160, TCG_RAINBOW); }
			if (TCG.foil) { const t = c.querySelector('.gctitle'); TCG.foil.impact(ov, t, rel(t), 7); }
			fx.reveal({ x: r.x + r.w * 0.3, y: r.y + r.h * 0.35, w: r.w * 0.4, h: r.h * 0.3 }, 240, 36, TCG_RAINBOW);
			burst(0.08, 90); burst(0.92, 90); burst(0.5, 60);
			rainOn(true);
		}, at.hit);
		later(() => c.classList.add('ready'), at.hit + 0.7);
		let gone = false;
		const finish = () => {
			if (gone) return; gone = true;
			T.forEach(clearTimeout); warpOn(false); c.classList.add('out'); fx.beams(0);
			setTimeout(() => { if (fx.gl) { fx.mountBeams(null); ov.classList.remove('godon'); } c.remove(); }, 650);
			if (mus.on() && mus.state() !== 'god') mus.start('god');
			rainOn(true); next();
		};
		later(finish, at.hit + 4);
		c.onclick = () => { if (performance.now() - t0 > (at.hit + 0.6) * 1000) finish(); };
	};
	// ---- the cards, face up, one at a time
	let calmTimer = null;
	const card = j => {
		if (j < 0 || j >= order.length) return results();
		const { c, k, i } = order[j], pack = packs[k], rank = TCG.pullRank(c), hit = rank >= 4, holo = set.foil || c.rev || rank >= 3;
		const down = hit && !TCG.reduced(); // a hit arrives face down, light leaking out
		// a god pack: its entrance first; while its cards show, the god theme, the rainbow sky and the glitter stay on
		if (i === 0 && pack.god && !pack.entered) { pack.entered = true; return godCine(pack.god, () => card(j)); }
		const sky = pack.god ? 'tcgrare on god' : 'tcgrare';
		if (!pack.god && (rainT || mus.state() === 'god')) { rainOn(false); if (mus.state() === 'god') mus.start('full'); }
		const godHits = pack.god ? pack.filter(x => x.god) : [], godN = c.god ? godHits.indexOf(c) + 1 : 0;
		const left = order.length - j - 1;
		clearTimeout(calmTimer); rareBg.className = sky; fx.beams(0); ov.classList.remove('building', 'bg4', 'bg5', 'bg6', 'bg7');
		stage.innerHTML = `<div class="tcgreveal">
			<div class="tcgpile"><div class="tcgstack">${pack.slice(i + 1).slice(0, 14).map((b, m) => `<i class="tcgedge e-${edgeOf(b)}" style="--z:${m + 1};background-image:url('${tcgEsc(b.img).replace(/'/g, '%27')}')"></i>`).join('')}
				<div class="tcgflip ${down ? '' : 'up'} t${c.t} ${hit ? 'hit' : ''} ${j === 0 ? 'rise' : 'settle'}" tabindex="0" role="button" aria-label="${tcgEsc(c.n)}: next card">
					<div class="tcgfront ${holo ? 'holo' : ''}" style="background-image:url('${tcgEsc(c.img).replace(/'/g, '%27')}')"><img src="${tcgEsc(TCG.big(c.img))}" alt="${tcgEsc(c.n)}" draggable="false"><i class="tcgsheen"></i></div>
					<div class="tcgback"></div>
					${c.nw ? '<b class="tcgnewtag">NEW</b>' : ''}
				</div></div>
				<span class="tcgarrow l" aria-hidden="true">‹</span><span class="tcgarrow r" aria-hidden="true">›</span>
			</div>
			<div class="tcgmarks ${hit ? 'gold' : ''}" aria-label="${tcgEsc(c.r)}">${TCG.marks(c).map((m, q) => `<i style="--q:${q}">${m}</i>`).join('')}</div>
			<div class="tcgcap"><b>${tcgEsc(c.n)}</b> <span class="note">${c.energy ? 'Basic Energy' : tcgEsc(c.r)}${c.rev && !set.foil && !c.energy ? ' · reverse holo' : ''}</span></div>
			<div class="note tcgpos">${many ? `Pack ${k + 1} of ${packs.length} · ` : ''}${i + 1} / ${pack.length}${j === 0 && pack.length > 1 ? ' · <span class="tcgpeekhint">drag to peek at the cards behind</span>' : ''}</div>
			${pack.god ? `<div class="tcggodcount">✨ ${pack.god === 'demi' ? 'Demi-god pack' : 'God pack'}${godN ? ` · hit ${godN} of ${godHits.length}` : ''}</div>` : ''}
			<div class="tcgskips">${many && k + 1 < packs.length ? '<button class="tcgskippack">Next pack</button>' : ''}<button class="tcgskip">${many ? 'Skip to the results' : 'Skip to the end'}</button></div>
		</div>`;
		const f = stage.querySelector('.tcgflip'), marks = stage.querySelector('.tcgmarks'), reveal = stage.querySelector('.tcgreveal');
		// the next cards' sharp images load now, so they're ready when you get there (their small ones already show behind)
		for (const o of order.slice(j + 1, j + 3)) { const im = new Image(); im.decoding = 'async'; im.src = TCG.big(o.c.img); }
		let busy = hit && !TCG.reduced(), done = false;
		if (j > 0) sfx.settle();
		// the rarity marks, then NEW
		const showMarks = delay => {
			setTimeout(() => {
				if (!f.isConnected) return;
				marks.classList.add('in');
				[...marks.children].forEach((m, q) => setTimeout(() => { if (m.isConnected) sfx.tink(q); }, q * 110));
				if (c.nw) setTimeout(() => { if (!f.isConnected) return; f.classList.add('newin'); sfx.newTag(); }, marks.children.length * 110 + 60);
			}, delay);
		};
		if (!hit) showMarks(j === 0 ? 420 : 160);
		else {
			// the hit's moment: the music steps back and a fanfare starts; the background changes, light rays turn behind
			// the card while it builds, then it spins round and the flash lands right on the fanfare's hit
			const start = j === 0 ? 520 : 260;
			reveal.classList.add('hitting');
			let lead = 0.7;
			setTimeout(() => {
				if (!f.isConnected) return;
				rareBg.className = `tcgrare on ${rank >= 7 ? 'rgb' : rank >= 6 ? 'rainbow' : 'sunset'}`;
				reveal.classList.add(`build`, `r${Math.min(rank, 7)}`);
				f.classList.remove('rise', 'settle'); // (or its entrance would play again once the build ends)
				const bmode = rank >= 7 ? 2 : rank >= 6 ? 1 : 0, br = () => { const q = rel(f); return [q.x + q.w / 2, q.y + q.h / 2, q.h * 1.25]; };
				{ const [bx, by, bs] = br(); fx.beams(0.7, bx, by, bmode, bs, 0, 0, 1); }
				ov.classList.add('building', `bg${Math.min(rank, 7)}`); // the world dims at the edges and the camera leans in
				lead = mus.on() ? mus.fanfare(rank) : 0.7;
				if (!mus.on() && sfx.on()) sfx.hit(rank, 0.62); // no music: the effects' own riser and impact
				const spinAt = Math.max(0, lead - 0.62) * 1000, hitAt = lead * 1000 + 30;
				if (!TCG.reduced()) setTimeout(() => { if (f.isConnected) f.classList.add(down ? 'spinup' : 'spin'); }, spinAt);
				setTimeout(() => {
					if (!f.isConnected) return;
					ov.classList.remove('building', 'bg4', 'bg5', 'bg6', 'bg7');
					f.classList.remove('spin', 'spinup'); f.classList.add('up', 'rim'); reveal.classList.remove('build'); reveal.classList.add('landed');
					if (TCG.foil) TCG.foil.impact(ov, f, rel(f), rank);
					const fl = document.createElement('div'); fl.className = `tcgflash t${c.t}`; ov.appendChild(fl); setTimeout(() => fl.remove(), 1400);
					const r = rel(f);
					fx.beams(rank >= 6 ? 1.25 : 1, r.x + r.w / 2, r.y + r.h / 2, bmode, r.h * 1.35, 0, 0, 1); fx.beamsFlash(rank >= 7 ? 3.2 : rank >= 6 ? 2.6 : 2);
					fx.reveal(r, rank >= 7 ? 150 : rank >= 6 ? 110 : rank >= 5 ? 80 : 55, rank >= 7 ? 30 : rank >= 6 ? 22 : 14, rank >= 7 ? TCG_RGB : rank >= 6 ? TCG_RAINBOW : TCG_GOLD);
					busy = false; reveal.classList.remove('hitting');
					showMarks(420);
					calmTimer = setTimeout(() => { rareBg.className = sky; f.classList.remove('rim'); reveal.classList.remove('landed'); fx.beams(0.35); }, rank >= 7 ? 3200 : 2200);
					// the god pack's last card: fireworks from both corners
					if (pack.god && i === pack.length - 1 && !TCG.reduced()) [0, 450, 900].forEach((d, q) => setTimeout(() => { if (!ov.isConnected) return; const o = rel(ov); fx.fountain(o.w * (q % 2 ? 0.92 : 0.08), o.h, o.w * 0.15, 80, TCG_RAINBOW); if (q === 1) fx.fountain(o.w / 2, o.h, o.w * 0.3, 90, TCG_RAINBOW); vib(60); }, 300 + d));
				}, hitAt);
			}, start);
		}
		// the card leaves (a copy flies off) and the next one is already there
		const away = (dir = -1) => {
			if (done || busy) return; // a hit finishes its moment first
			done = true;
			sfx.swish();
			const r = rel(f), ghost = f.cloneNode(true);
			ghost.className = `tcgflip up ghost t${c.t}`; ghost.removeAttribute('tabindex'); ghost.removeAttribute('role');
			Object.assign(ghost.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
			ghost.style.setProperty('--dir', dir); ghost.style.setProperty('--rot', f.style.getPropertyValue('--rot') || '0deg'); ghost.style.setProperty('--x', f.style.getPropertyValue('--x') || '0px');
			card(j + 1);
			ov.appendChild(ghost); setTimeout(() => ghost.remove(), 500);
		};
		// click / tap: next card. Press and hold, or drag slowly: peek (the stack tilts to show the edges behind; letting
		// go always springs back). A quick swipe: next card too.
		const stack = stage.querySelector('.tcgstack'), pile = stage.querySelector('.tcgpile'); // the whole card area takes clicks and drags
		const HOLD = 200, MOVE = 12;
		let d = null;
		// the click that follows a tap/press is that same press: ignore it, even when it lands on the next card's
		// elements (phones send it after the next card is already up, which collected two cards per tap)
		f.onclick = e => { if (e && e.isTrusted && performance.now() - TCG.pressedAt < 450) return; away(-1); }; // keyboard / programmatic clicks
		f.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowLeft') { e.preventDefault(); away(-1); } else if (e.key === 'ArrowRight') away(1); };
		const startPeek = () => { if (!d || d.mode !== 'press') return; d.mode = 'peek'; f.classList.add('drag'); stack.classList.add('peeking', 'held'); };
		pile.addEventListener('pointerdown', e => {
			if (busy || e.button > 0) return;
			const mouse = e.pointerType === 'mouse';
			d = { x: e.clientX, y: e.clientY, t: performance.now(), mode: 'press', mouse, vx: 0, lx: e.clientX, lt: performance.now() };
			try { pile.setPointerCapture(e.pointerId); } catch { /* fine */ }
			if (mouse) d.timer = setTimeout(startPeek, HOLD);
		});
		pile.addEventListener('pointermove', e => {
			if (d) {
				const dx = e.clientX - d.x, dy = e.clientY - d.y, now = performance.now();
				d.vx = (e.clientX - d.lx) / Math.max(1, now - d.lt); d.lx = e.clientX; d.lt = now;
				if (!d.mouse && d.mode === 'press' && Math.abs(dx) > 6) startPeek(); // touch: drag = peek straight away
				if (d.mouse && d.mode === 'press' && Math.hypot(dx, dy) > MOVE) {
					// moving off: fast = a swipe (next card), slow = a peek
					clearTimeout(d.timer);
					const speed = Math.hypot(dx, dy) / Math.max(1, performance.now() - d.t);
					if (speed > 0.6) d.mode = 'swipe'; else startPeek();
				}
				if (d.mode === 'peek') {
					const peek = Math.max(-52, Math.min(52, dx * 0.42)), peekx = Math.max(-18, Math.min(18, -dy * 0.15));
					stack.style.setProperty('--peek', peek.toFixed(1) + 'deg'); stack.style.setProperty('--peekx', peekx.toFixed(1) + 'deg');
				} else if (d.mode === 'swipe') { f.classList.add('drag'); f.style.setProperty('--x', dx + 'px'); f.style.setProperty('--rot', (dx / 18) + 'deg'); }
				return;
			}
			if (busy || TCG.reduced()) return;
			const r = f.getBoundingClientRect(), px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
			stack.style.setProperty('--hy', (px * 10).toFixed(1) + 'deg'); stack.style.setProperty('--hx', (-py * 8).toFixed(1) + 'deg'); f.style.setProperty('--sx', ((px + 0.5) * 100).toFixed(0) + '%');
		});
		pile.addEventListener('pointerleave', () => { if (!d) { stack.style.setProperty('--hy', '0deg'); stack.style.setProperty('--hx', '0deg'); } });
		const up = e => {
			if (!d) return;
			const g = d, dx = e.clientX - g.x; d = null; clearTimeout(g.timer);
			f.classList.remove('drag'); stack.classList.remove('peeking', 'held');
			stack.style.setProperty('--peek', '0deg'); stack.style.setProperty('--peekx', '0deg');
			f.style.setProperty('--x', '0px'); f.style.setProperty('--rot', '0deg');
			if (e.type === 'pointercancel') return;
			TCG.pressedAt = performance.now(); // the click that follows is this same press
			if (g.mode === 'press') away(-1); // a click / tap
			else if (g.mode === 'swipe' && Math.abs(dx) > 50) away(Math.sign(dx)); // mouse: a quick swipe
			else if (!g.mouse && g.mode === 'peek' && ((Math.abs(g.vx) > 0.55 && Math.abs(dx) > 30) || Math.abs(dx) > 150)) away(Math.sign(dx)); // touch: a flick or a long drag
			// otherwise a peek: just springs back
		};
		pile.addEventListener('pointerup', up); pile.addEventListener('pointercancel', up);
		pile.onclick = e => { if (e.target !== f && !f.contains(e.target)) f.onclick(e); }; // a click that landed beside the face (edges, arrows)
		stage.querySelector('.tcgskip').onclick = e => { e.stopPropagation(); done = true; results(); };
		const sp = stage.querySelector('.tcgskippack');
		if (sp) sp.onclick = e => { e.stopPropagation(); done = true; card(order.findIndex(o => o.k === k + 1)); };
		setTimeout(() => TCG.focus(f), 60);
	};

	// ---- the results: the best pulls, then pack by pack
	const results = () => {
		clearTimeout(calmTimer); rareBg.className = 'tcgrare'; dim.classList.remove('on');
		const st = TCG.st, holo = c => set.foil || c.rev || TCG.rank(c.t) >= 3;
		const cardHTML = (c, d) => `<button class="tcgsumc t${c.t} ${holo(c) ? 'holo' : ''}" style="--d:${d}s" data-zoom="${tcgEsc(c.i)}" title="${tcgEsc(c.n)}: see it up close"><img src="${tcgEsc(c.img)}" alt="${tcgEsc(c.n)}" loading="lazy">${c.nw ? '<b class="tcgnew">NEW</b>' : ''}${c.x > 1 ? `<b class="tcgx">×${c.x}</b>` : ''}</button>`;
		// every hit, once per card: copies pulled in this opening show ×N (NEW if any copy was new)
		const hitsList = [...packs.flat().filter(c => TCG.pullRank(c) >= 4).reduce((m, c) => {
			const h = m.get(c.i); if (h) { h.x++; h.nw = h.nw || c.nw; } else m.set(c.i, { ...c, x: 1 }); return m;
		}, new Map()).values()].sort((a, b) => TCG.pullRank(b) - TCG.pullRank(a));
		const hitsN = hitsList.reduce((n, c) => n + c.x, 0);
		const newN = packs.flat().filter(c => c.nw).length;
		const body = !many ? `<div class="tcgsumgrid${packs[0].god ? ' godgrid' : ''}">${packs[0].map((c, q) => cardHTML(c, q * 0.07)).join('')}</div>`
			: `${hitsList.length ? `<h3 class="tcgsumh">Best pulls</h3><div class="tcgsumgrid many best">${hitsList.map((c, q) => cardHTML(c, Math.min(q * 0.05, 0.8))).join('')}</div>` : ''}
			${packs.map((p, k) => `<h3 class="tcgsumh">Pack ${k + 1}${p.god ? ` <span class="tcggodtag">✨ ${p.god === 'demi' ? 'Demi-god pack' : 'God pack'}</span>` : ''}</h3><div class="tcgsumgrid many${p.god ? ' godgrid' : ''}">${p.filter(c => !c.energy).map((c, q) => cardHTML(c, Math.min(0.3 + k * 0.05 + q * 0.02, 1))).join('')}</div>`).join('')}`;
		const freeNow = TCG.freeLeft(), cost = q => TCG.packCost(set.id, q, true).cost, one = TCG.packCost(set.id, 1, false).cost;
		const pityN = packs.flat().filter(c => c.pity).length;
		const boxAgain = got.box, manyCost = boxAgain ? TCG.boxPriceOf(set.id) : cost(packs.length);
		const canMany = many && (TCG.test() || st.bp >= manyCost);
		const godN = packs.filter(p => p.god).length;
		stage.innerHTML = `<div class="tcgsum"><h2>${tcgEsc(set.name)}${many ? ` · ${packs.length} packs` : ''}</h2>
			${godN ? `<div class="tcggodtag big">✨ ${godN > 1 ? `${godN} god packs!` : packs.find(p => p.god).god === 'demi' ? 'Demi-god pack!' : 'God pack!'}</div>` : ''}
			<div class="note">${hitsN ? `${hitsN} hit${hitsN > 1 ? 's' : ''} (ex, V and rarer) · ` : ''}${newN} new for your binder${pityN ? ` (${pityN} guaranteed)` : ''}${got.cost ? ` · spent ${got.cost} BP` : ''} · ${TCG.progress(set)}/${set.cards} of this set${many ? ` · ${st.bp} BP left` : ''}</div>
			${body}
			<div class="seat-row" style="margin-top:10px">
				${canMany ? `<button class="primary" id="tAgainMany">${boxAgain ? 'Open another box' : `Open ${packs.length} more`}${TCG.test() ? ' (test)' : ` · ${manyCost.toLocaleString()} BP`}</button>` : ''}
				${TCG.test() || freeNow ? `<button class="${canMany ? '' : 'primary'}" id="tAgainFree">Open another (${TCG.test() ? 'test' : 'free'})</button>` : `<button class="${canMany ? '' : 'primary'}" id="tAgain" ${st.bp < one ? 'disabled' : ''}>Open another · ${one} BP</button>`}
				<button id="tMore">Choose how many…</button>
				<button id="tDone">Done</button>
			</div></div>`;
		stage.querySelectorAll('[data-zoom]').forEach(b => { b.onclick = () => TCG.zoom(b.dataset.zoom, { over: ov }); }); // up close, like in the binder
		if (godN) { stage.querySelector('.tcgsum').classList.add('godsum'); rareBg.className = 'tcgrare on god'; rainOn(true); if (mus.on()) { if (mus.state() !== 'god') mus.start('god'); mus.godFinale(); } }
		else rainOn(false);
		const pops = Math.min(stage.querySelectorAll('.tcgsumc').length, 12);
		for (let q = 0; q < pops; q++) setTimeout(() => sfx.pop(q), q * 60);
		TCG.atResults = true; if (TCG.revealed) TCG.revealed(); // now a finished set (or 100 more cards) can be celebrated
		const close = () => { rainOn(false); fx.destroy(); ov.remove(); if (window.Scene) Scene.setPaused(false); TCG.opening = false; TCG.atResults = false; if (TCG.revealed) TCG.revealed(); mus.stop(); document.querySelectorAll('.volpop').forEach(p => p.__close && p.__close()); };
		stage.querySelector('#tDone').onclick = () => { close(); TCG.draw(); };
		const again = stage.querySelector('#tAgain') || stage.querySelector('#tAgainFree');
		again.onclick = () => { close(); TCG.openPacks(set.id, 1, again.id === 'tAgainFree'); };
		const againMany = stage.querySelector('#tAgainMany');
		if (againMany) againMany.onclick = () => { close(); TCG.openPacks(set.id, packs.length, !boxAgain && freeNow, boxAgain ? { box: true } : {}); };
		stage.querySelector('#tMore').onclick = () => { close(); TCG.draw(); TCG.chooseCount(set.id); };
	};
	packScreen();
};

// ---------- looks ----------
(() => {
	if (typeof document === 'undefined') return;
	const css = document.createElement('style');
	css.textContent = `
.tcgopen { background: #c9d6f2; color: #23314f; display: block; }
.tcgsky { position: absolute; inset: 0; background: radial-gradient(ellipse at 50% 38%, #ffffff 0%, #eef3ff 30%, #cdd9f4 70%, #b7c6ea 100%); }
.tcggodcine { position: absolute; inset: 0; z-index: 40; overflow: hidden; cursor: default; }
.tcggodcine.ready { cursor: pointer; }
.tcggodcine .gcdark { position: absolute; inset: 0; background: radial-gradient(ellipse at 50% 50%, #2a1650 0%, #120a26 45%, #05030c 100%); }
.tcggodcine .gcdark::before { content: ''; position: absolute; inset: 0; background-image: radial-gradient(1.5px 1.5px at 12% 20%, #fff, transparent), radial-gradient(1px 1px at 30% 70%, #fff, transparent), radial-gradient(2px 2px at 68% 30%, #fff, transparent), radial-gradient(1px 1px at 85% 75%, #fff, transparent), radial-gradient(1.5px 1.5px at 50% 88%, #fff, transparent), radial-gradient(1px 1px at 92% 12%, #fff, transparent), radial-gradient(1.5px 1.5px at 6% 60%, #fff, transparent), radial-gradient(1px 1px at 40% 15%, #fff, transparent); animation: gctwinkle 1.6s ease-in-out infinite alternate; }
.tcggodcine .gcrays { position: absolute; left: 50%; top: 50%; width: 260vmax; height: 260vmax; transform: translate(-50%, -50%) rotate(0deg) scale(.6); opacity: 0; transition: opacity 1.6s ease, transform 2.4s cubic-bezier(.2, .8, .2, 1);
	background: repeating-conic-gradient(from 0deg, rgba(255,90,110,.55) 0deg 6deg, transparent 6deg 15deg, rgba(255,201,61,.55) 15deg 21deg, transparent 21deg 30deg, rgba(77,255,138,.5) 30deg 36deg, transparent 36deg 45deg, rgba(69,200,255,.55) 45deg 51deg, transparent 51deg 60deg, rgba(177,92,255,.55) 60deg 66deg, transparent 66deg 75deg, rgba(255,138,223,.55) 75deg 81deg, transparent 81deg 90deg);
	-webkit-mask-image: radial-gradient(circle, #000 0%, rgba(0,0,0,.6) 25%, transparent 55%); mask-image: radial-gradient(circle, #000 0%, rgba(0,0,0,.6) 25%, transparent 55%); animation: gcspin 14s linear infinite; }
.tcggodcine.rays .gcrays { opacity: .75; }
.tcggodcine.hit .gcrays { opacity: 1; animation-duration: 5s; }
.tcggodcine .gcglow { position: absolute; left: 50%; top: 50%; width: 70vmin; height: 70vmin; transform: translate(-50%, -50%) scale(.2); border-radius: 50%; background: radial-gradient(circle, #fff 0%, rgba(255,245,200,.85) 18%, rgba(255,160,230,.35) 45%, transparent 70%); opacity: 0; transition: opacity .3s, transform 1.4s cubic-bezier(.1, .9, .2, 1); }
.tcggodcine.rays .gcglow { opacity: .35; transform: translate(-50%, -50%) scale(.6); animation: gcpulse .9s ease-in-out infinite; }
.tcggodcine.hit .gcglow { opacity: .9; transform: translate(-50%, -50%) scale(1.5); animation: none; }
.tcggodcine .gctitle { position: absolute; left: 0; right: 0; top: 50%; transform: translateY(-50%); display: flex; justify-content: center; gap: .35em; flex-wrap: wrap; font-family: var(--pixel, inherit); font-size: clamp(48px, 15vw, 150px); line-height: 1; text-transform: uppercase; letter-spacing: .04em; pointer-events: none; }
.tcggodcine .gctitle.demi { font-size: clamp(34px, 10vw, 110px); }
.tcggodcine .gcw { display: inline-block; opacity: 0; transform: scale(4) rotate(-8deg); filter: blur(10px); color: #fff; text-shadow: 0 0 30px #fff; transition: opacity .12s ease-out, transform .32s cubic-bezier(.2, 1.4, .4, 1), filter .2s; }
.tcggodcine .gcw.in { opacity: 1; transform: scale(1) rotate(0deg); filter: none; }
.tcggodcine.hit .gcw { background: linear-gradient(90deg, #ff5a6e, #ffc93d, #4dff8a, #45c8ff, #b15cff, #ff8adf, #ff5a6e); background-size: 200% 100%; -webkit-background-clip: text; background-clip: text; color: transparent; text-shadow: none;
	filter: drop-shadow(0 4px 0 rgba(0,0,0,.6)) drop-shadow(0 0 24px rgba(255,255,255,.75)); animation: tcggodslide 1.1s linear infinite, gcbreathe 1.6s ease-in-out infinite; }
.tcggodcine .gcring { position: absolute; left: 50%; top: 50%; width: 20px; height: 20px; border-radius: 50%; transform: translate(-50%, -50%) scale(0); border: 6px solid #fff; box-shadow: 0 0 40px #fff, inset 0 0 40px #fff; opacity: 0; }
.tcggodcine.hit .gcring { animation: gcring 1.1s cubic-bezier(.1, .8, .3, 1) forwards; }
.tcggodcine .gcflash { position: absolute; inset: 0; background: #fff; animation: gcwhite .7s ease-out forwards; pointer-events: none; }
.tcggodcine.hit .gcflash { animation: gcwhite2 1s ease-out forwards; }
.tcggodcine .gcskip { position: absolute; left: 0; right: 0; bottom: 9%; text-align: center; color: #fff; font-weight: 700; opacity: 0; transition: opacity .6s; }
.tcggodcine.ready .gcskip { opacity: .85; animation: gcpulse 1.4s ease-in-out infinite; }
.tcggodcine.out { transition: opacity .6s ease; opacity: 0; }
.tcgopen.gshake { animation: gcshake .45s cubic-bezier(.36, .07, .19, .97); }
@keyframes gcspin { to { transform: translate(-50%, -50%) rotate(360deg) scale(1); } }
@keyframes gcpulse { 50% { opacity: .55; } }
@keyframes gctwinkle { to { opacity: .4; } }
@keyframes gcbreathe { 50% { transform: scale(1.06); } }
@keyframes gcring { 0% { opacity: 1; transform: translate(-50%, -50%) scale(0); } 100% { opacity: 0; transform: translate(-50%, -50%) scale(90); border-width: 1px; } }
@keyframes gcwhite { from { opacity: 1; } to { opacity: 0; } }
@keyframes gcwhite2 { 0% { opacity: .95; } 100% { opacity: 0; } }
@keyframes gcshake { 10%, 90% { transform: translate(-3px, 2px); } 20%, 80% { transform: translate(6px, -4px); } 30%, 50%, 70% { transform: translate(-10px, 6px); } 40%, 60% { transform: translate(10px, -6px); } }
@keyframes tcggodslide { to { background-position: 200% 0; } }
/* the pack that won't sit still */
.tcgpackhold.godhold:not(.cut) .tcgmain { animation: gcrattle 1.8s ease-in-out infinite; }
.tcgpackhold .gcaura { position: absolute; inset: -14% -22%; pointer-events: none; border-radius: 40%; background: conic-gradient(from 0deg, #ff5a6e, #ffc93d, #4dff8a, #45c8ff, #b15cff, #ff8adf, #ff5a6e); filter: blur(28px); opacity: .75; animation: gcspin2 3s linear infinite, gcpulse 1.2s ease-in-out infinite; }
.tcgpackhold.cut .gcaura { transition: opacity .4s; opacity: 0; }
.tcggodhint { background: linear-gradient(90deg, #ff5a6e, #ffc93d, #4dff8a, #45c8ff, #b15cff); -webkit-background-clip: text; background-clip: text; color: transparent; }
@keyframes gcrattle { 0%, 55%, 100% { transform: none; } 60% { transform: rotate(-3deg) translateX(-3px); } 65% { transform: rotate(3deg) translateX(3px); } 70% { transform: rotate(-2deg); } 75% { transform: rotate(2deg); } 80% { transform: none; } }
@keyframes gcspin2 { to { transform: rotate(360deg); } }
/* while its cards show */
.tcgrare.god { background-image: linear-gradient(120deg, #ff9aa8, #ffd36e, #8ff0b0, #8fd3ff, #d09bff, #ff9aa8); background-size: 400% 400%; animation: gcaurora 6s linear infinite; }
@keyframes gcaurora { 0% { background-position: 0% 50%; } 100% { background-position: 400% 50%; } }
.tcggodcount { margin-top: 6px; display: inline-block; padding: 3px 12px; border-radius: 999px; font-weight: 800; font-size: 13px; color: #1b1030; background: linear-gradient(90deg, #ffb3c7, #ffe08a, #a8ffc4, #a8e3ff, #e0b3ff); box-shadow: 0 2px 10px rgba(120, 60, 255, .3); }
/* the results */
.tcgsum.godsum h2 { background: linear-gradient(90deg, #ff5a6e, #ffc93d, #4dff8a, #45c8ff, #b15cff, #ff8adf, #ff5a6e); background-size: 200% 100%; -webkit-background-clip: text; background-clip: text; color: transparent; animation: tcggodslide 2s linear infinite; }
.tcgsumgrid.godgrid { position: relative; padding: 10px; border-radius: 16px; background: rgba(255,255,255,.35); box-shadow: 0 0 0 3px #fff, 0 0 26px 6px rgba(255, 120, 220, .55), 0 0 60px 10px rgba(90, 180, 255, .4); animation: gcglowgrid 2.4s linear infinite; }
@keyframes gcglowgrid { 0%, 100% { box-shadow: 0 0 0 3px #fff, 0 0 26px 6px rgba(255, 120, 220, .55), 0 0 60px 10px rgba(90, 180, 255, .4); } 50% { box-shadow: 0 0 0 3px #fff, 0 0 30px 8px rgba(255, 210, 90, .6), 0 0 70px 14px rgba(140, 255, 170, .45); } }
@media (prefers-reduced-motion: reduce) { .tcggodcine *, .tcgpackhold.godhold * , .tcgrare.god, .tcgsumgrid.godgrid { animation: none !important; transition: none !important; } .tcggodcine .gcw { opacity: 1; transform: none; filter: none; } }
.tcggodtag { display: inline-block; padding: 2px 10px; border-radius: 999px; font-size: 13px; font-weight: 800; color: #1b1030; background: linear-gradient(90deg, #ffb3c7, #ffe08a, #a8ffc4, #a8e3ff, #e0b3ff); }
.tcggodtag.big { font-size: 18px; margin: 6px 0; animation: gcbreathe 1.4s ease-in-out infinite; }
.tcgrare { position: absolute; inset: 0; opacity: 0; transition: opacity .45s ease; background-size: 300% 300%; }
.tcgrare.on { opacity: 1; animation: tcgiri 3s ease-in-out infinite; }
.tcgrare.sunset { background-image: linear-gradient(135deg, #ffb3c7, #ff9a76 30%, #f5a3ff 60%, #9fb8ff 100%); }
.tcgrare.rainbow { background-image: linear-gradient(135deg, #ff9aa8, #ffd36e 25%, #8ff0b0 50%, #8fd3ff 75%, #d09bff 100%); }
.tcgrare.rgb { background-image: conic-gradient(from 200deg at 50% 45%, #ff1e3c, #20e04a 33%, #1d3cff 66%, #ff1e3c); background-size: 100% 100%; animation: tcgrgb 2.2s linear infinite; }
@keyframes tcgiri { 0%, 100% { background-position: 0% 50%; } 50% { background-position: 100% 50%; } }
@keyframes tcgrgb { from { filter: hue-rotate(0deg) saturate(1.2); } to { filter: hue-rotate(360deg) saturate(1.2); } }
.tcgdim { position: absolute; inset: 0; background: rgba(10, 20, 50, .38); opacity: 0; transition: opacity .3s; pointer-events: none; }
.tcgdim.on { opacity: 1; }
.tcgstage { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; overflow: hidden; }
.tcgstage > * { margin: auto; }
.tcgopen .note, .tcgopen .tcgpackhint { color: #3d4d72; opacity: 1; }
.tcgdim.on ~ .tcgstage .tcgpackhint { color: #fff; }
.tcgsnds { position: absolute; top: 10px; right: 10px; z-index: 8; display: flex; gap: 6px; }
.tcgsnd s { text-decoration: none; opacity: .35; }
.tcgsnd.volbtn { position: relative; background: rgba(255,255,255,.75); border: 0; color: #23314f; font-size: 18px; width: 40px; height: 40px; border-radius: 50%; padding: 0; box-shadow: 0 2px 8px rgba(0,0,0,.15); }
.tcgpackhold { position: relative; touch-action: none; user-select: none; -webkit-user-select: none; animation: tcgpackin .5s cubic-bezier(.2,.9,.3,1.15); }
.tcgpackhold.fly, .tcgpackhold.zoom { animation: none; }
@keyframes tcgpackin { from { transform: scale(.6) translateY(30px); opacity: 0; } to { transform: none; opacity: 1; } }
.tcgpackhold .tcgpack { box-shadow: 0 18px 40px rgba(30,40,90,.35); }
/* smooth motion: each pack is its own layer that only gets moved (never repainted); only the front pack has a shadow */
.tcgrow, .tcgpk { will-change: transform; backface-visibility: hidden; }
.tcgpk:not(.front) .tcgpack { box-shadow: none; }
.tcgpk .tcgpstrip { visibility: hidden; } .tcgpk.open .tcgpstrip { visibility: visible; }
.tcgpackhold .tcgpackfoil { inset: 0 auto 0 0; width: 400%; background: linear-gradient(115deg, transparent 40%, rgba(255,255,255,.5) 50%, transparent 60%); background-size: auto; mix-blend-mode: normal; opacity: .4; animation: tcgshinet 2.6s linear infinite; will-change: transform; }
@keyframes tcgshinet { from { transform: translateX(-75%); } to { transform: translateX(0); } }
/* the row of packs: one behind another, seen from a little above (so the tops of the ones behind peek out) */
.tcgpackhold { perspective: 1300px; perspective-origin: 50% -40%; }
.tcgrow { position: relative; transform-style: preserve-3d; transform: translateZ(0); animation: tcgbob 3s ease-in-out 1.15s infinite; }
@keyframes tcgbob { 0%, 100% { translate: 0 0; } 50% { translate: 0 -7px; } }
.tcgpk { position: absolute; inset: 0; transform-style: preserve-3d; transform: translateZ(calc(var(--k) * -85px)) translateY(calc(var(--k) * -7px)); }
.tcgpk.front { position: relative; }
.tcgpk .tcgpbody { position: relative; }
.tcgpk:not(.front) .tcgpbody { position: absolute; inset: 0; pointer-events: none; }
.tcgpk .tcgpstrip { position: absolute; inset: 0; pointer-events: none; clip-path: inset(0 0 87% 0); opacity: 0; box-shadow: none; }
.tcgpk.open .tcgpbody { animation: tcgpkdrop .3s cubic-bezier(.45,0,.85,.45) .02s forwards; }
.tcgpk.front.open .tcgpbody { animation-duration: .5s; animation-delay: .15s; }
@keyframes tcgpkdrop { 0% { translate: 0 0; } 45% { opacity: .75; } 100% { translate: 0 170%; opacity: 0; } }
.tcgpk.open .tcgpstrip { opacity: 1; animation: tcgpkstrip .75s cubic-bezier(.25,.7,.4,1) forwards; }
@keyframes tcgpkstrip { 0% { transform: none; } 18% { transform: translateY(-14%) rotate(-4deg); } 100% { transform: translate(var(--sx, 65%), -110%) rotate(38deg); opacity: 0; } }
.tcgpk.lit .tcgpbody { box-shadow: 0 0 26px 8px rgba(255,214,64,.8), 0 0 70px 20px rgba(255,214,64,.4); }
.tcgpk.lit.a-rainbow .tcgpbody { animation: tcgrainbow .8s linear infinite; }
/* entering: the row flies in from the upper left, turned side-on so you see the packs one behind another, and swings round */
/* one unbroken move: it comes in from the upper left already turned side-on and eases round into place, no stops */
.tcgpackhold.fly .tcgrow { animation: tcgflyin 1.15s cubic-bezier(.16,.84,.3,1) both, tcgfadein .25s ease-out both; }
@keyframes tcgfadein { from { opacity: 0; } to { opacity: 1; } }
.tcgpackhold.fly .tcgcutline { opacity: 0; } .tcgpackhold .tcgcutline { transition: opacity .3s; }
@keyframes tcgflyin { from { transform: translate3d(-95%, -75%, -420px) rotateY(68deg) rotateX(12deg) rotateZ(-14deg); } to { transform: translateZ(0); } }
/* then the view moves in close on the top of the front pack */
.tcgpackhold.zoom { scale: 1.12; translate: 0 6%; }
.tcgpackhint, .tcgskipall { position: relative; z-index: 3; }
.tcgpackhint { background: rgba(255,255,255,.75); padding: 3px 12px; border-radius: 999px; }
@keyframes tcgstripfly { 0% { transform: translate(0,0) rotate(0); } 100% { transform: translate(70%, -90%) rotate(32deg); opacity: 0; } }
@keyframes tcgpackdrop { 0% { translate: 0 0; } 100% { translate: 0 85%; opacity: 0; } }
@keyframes tcggather { from { transform: translate(calc(var(--b) * -46%), calc(var(--b) * 7%)) rotate(calc(var(--b) * -7deg)) scale(.9); } to { transform: translate(calc(var(--b) * 9px), calc(var(--b) * -7px)) rotate(calc(var(--b) * 2.5deg)); } }
@keyframes tcggatherfront { from { transform: translateX(46%) rotate(7deg) scale(.9); } to { transform: none; } }
.tcgpop { position: absolute; inset: 0; pointer-events: none; z-index: 3; }
.tcgpop .tcgpack { position: absolute; inset: 0; animation: none; box-shadow: 0 14px 30px rgba(30,40,90,.3); }
.tcgpop .tcgpbody { clip-path: inset(13% 0 0 0); transform: translate(9px, -7px) rotate(2.5deg); }
.tcgpop .tcgpstrip { clip-path: inset(0 0 87% 0); box-shadow: none; transform: translate(9px, -7px) rotate(2.5deg); }
.tcgpop.go .tcgpbody { animation: tcgpopbody .42s cubic-bezier(.4,0,.6,1) forwards; }
.tcgpop.go .tcgpstrip { animation: tcgpopstrip .6s cubic-bezier(.25,.7,.4,1) forwards; }
@keyframes tcgpopbody { 0% { transform: translate(9px, -7px) rotate(2.5deg); } 22% { transform: none; opacity: 1; } 100% { transform: translateY(18%) scale(.9); opacity: 0; } }
@keyframes tcgpopstrip { 0% { transform: translate(9px, -7px) rotate(2.5deg); } 15% { transform: none; } 100% { transform: translate(var(--sx, 65%), -95%) rotate(30deg); opacity: 0; } }
.tcgpop .tcgpline { position: absolute; left: 3%; right: 3%; top: 12.5%; height: 4px; margin-top: -2px; border-radius: 2px; background: #fff; box-shadow: 0 0 12px 5px rgba(255,255,255,.9); opacity: 0; }
.tcgpop.go .tcgpline { animation: tcgpline .25s ease-out forwards; }
@keyframes tcgpline { 0% { opacity: 1; clip-path: inset(0 100% 0 0); } 50% { opacity: 1; clip-path: inset(0 0 0 0); } 100% { opacity: 0; } }
.tcgpop.go .tcgbeams { animation: tcgbeams .8s ease-out forwards; }
.tcgpop::after { content: ''; position: absolute; left: -20%; right: -20%; top: 12%; height: 26%; translate: 0 -50%; opacity: 0; background: radial-gradient(ellipse at 50% 50%, rgba(255,255,255,.9), rgba(255,255,255,.3) 40%, transparent 70%); }
.tcgpop.go::after { animation: tcgsoftglow .6s ease-out forwards; }
.tcgleft { display: inline-block; min-width: 1.4em; }
.tcgfxc { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 6; }
/* a hit building: the edges darken and the camera leans in, then snaps back as it lands */
.tcgvig { position: absolute; inset: 0; pointer-events: none; z-index: 5; opacity: 0; transition: opacity .6s ease; background: radial-gradient(ellipse at 50% 45%, transparent 38%, rgba(10,6,30,.55) 80%, rgba(5,3,15,.85) 100%); }
.tcgopen.building .tcgvig { opacity: 1; animation: tcgvigp .9s ease-in-out infinite alternate; }
.tcgopen.building.bg6 .tcgvig, .tcgopen.building.bg7 .tcgvig { background: radial-gradient(ellipse at 50% 45%, transparent 30%, rgba(10,6,30,.7) 72%, rgba(0,0,0,.95) 100%); }
@keyframes tcgvigp { from { opacity: .8; } to { opacity: 1; } }
.tcgopen .tcgstage { transition: scale .3s cubic-bezier(.2,.9,.3,1.3); }
.tcgopen.building .tcgstage { scale: 1.06; transition: scale 1.4s cubic-bezier(.4,0,.2,1); }
.tcgopen.building.bg7 .tcgstage { scale: 1.1; }
.tcgopen.building .tcgsky, .tcgopen.building .tcgrare { filter: saturate(1.35) contrast(1.08); }
.tcggodcine.gl .gcrays { opacity: .35 !important; }
.tcgbeams:not(.gold):not(.rainbow) { display: none; }
.tcgpackhold::after { content: ''; position: absolute; left: -20%; right: -20%; top: 12%; height: 26%; translate: 0 -50%; pointer-events: none; opacity: 0;
	background: radial-gradient(ellipse at 50% 50%, rgba(255,255,255,.95), rgba(255,255,255,.35) 40%, transparent 70%); }
.tcgpackhold.cut::after { animation: tcgsoftglow .8s ease-out forwards; }
@keyframes tcgsoftglow { 0% { opacity: 0; transform: scaleX(.3); } 30% { opacity: 1; } 100% { opacity: 0; transform: scaleX(1.1) scaleY(1.6); } }
.tcgbeams { position: absolute; left: -35%; right: -35%; bottom: 87%; height: 130%; pointer-events: none; opacity: 0; transform-origin: 50% 100%; filter: blur(7px);
	background: repeating-conic-gradient(from -64deg at 50% 100%, transparent 0deg 9deg, rgba(255,250,235,.85) 11deg 13deg, transparent 15deg 24deg);
	-webkit-mask: radial-gradient(ellipse 60% 100% at 50% 100%, #000 15%, transparent 75%); mask: radial-gradient(ellipse 60% 100% at 50% 100%, #000 15%, transparent 75%); }
.tcgbeams.gold { background: repeating-conic-gradient(from -64deg at 50% 100%, transparent 0deg 9deg, rgba(255,226,120,.9) 11deg 13deg, transparent 15deg 24deg); }
.tcgbeams.rainbow { background: conic-gradient(from -64deg at 50% 100%, transparent 0deg 8deg, rgba(255,140,160,.85) 10deg 13deg, transparent 15deg 22deg, rgba(255,215,120,.85) 24deg 27deg, transparent 29deg 37deg, rgba(140,240,170,.85) 39deg 42deg, transparent 44deg 52deg, rgba(140,210,255,.85) 54deg 57deg, transparent 59deg 67deg, rgba(200,150,255,.85) 69deg 72deg, transparent 74deg 82deg, rgba(255,140,160,.85) 84deg 87deg, transparent 89deg 97deg, rgba(255,215,120,.85) 99deg 102deg, transparent 104deg 112deg, rgba(140,210,255,.85) 114deg 117deg, transparent 119deg 128deg); }
.tcgpackhold.cut .tcgbeams { animation: tcgbeams 1s ease-out forwards; }
@keyframes tcgbeams { 0% { opacity: 0; transform: scaleY(.2); } 25% { opacity: 1; } 100% { opacity: 0; transform: scaleY(1.1); } }
.tcgcutline { position: absolute; left: 3%; right: 3%; top: 12.5%; height: 0; border-top: 3px dashed rgba(255,255,255,.95); filter: drop-shadow(0 0 2px rgba(20,30,70,.9)) drop-shadow(0 0 6px rgba(255,255,255,.7)); pointer-events: none; z-index: 2; }
.tcgcutdot { position: absolute; top: -8px; left: 0; width: 14px; height: 14px; border-radius: 50%; background: #fff; box-shadow: 0 0 14px 5px rgba(255,255,255,.9); animation: tcgcutguide 1.7s ease-in-out infinite; }
@keyframes tcgcutguide { 0% { left: 0; opacity: 0; } 15% { opacity: 1; } 85% { opacity: 1; } 100% { left: calc(100% - 14px); opacity: 0; } }
.tcgcutfill { position: absolute; top: -3px; left: 0; width: 0; height: 5px; border-radius: 3px; background: #fff; box-shadow: 0 0 14px 6px rgba(255,255,255,.95), 0 0 34px 12px rgba(160,220,255,.7); }
.tcgpackhold.gold .tcgcutfill { box-shadow: 0 0 14px 6px #fff, 0 0 34px 12px rgba(255,214,64,.9); }
.tcgpackhold.rainbow .tcgcutfill { box-shadow: 0 0 14px 6px #fff, 0 0 30px 10px rgba(255,107,107,.7), 0 0 50px 16px rgba(107,213,255,.6); }
.tcgpackhold.cut .tcgcutline { opacity: 0; transition: opacity .25s .15s; }
.tcgpackhold.glowing.gold .tcgmain { box-shadow: 0 0 30px 10px rgba(255,214,64,.85), 0 0 80px 24px rgba(255,214,64,.45); animation: tcgfloat 2.6s ease-in-out infinite, tcgshake .35s ease-in-out infinite; }
.tcgpackhold.glowing.rainbow .tcgmain { animation: tcgfloat 2.6s ease-in-out infinite, tcgshake .22s ease-in-out infinite, tcgrainbow 1.2s linear infinite; }
@keyframes tcgshake { 0%,100% { translate: 0 0; } 25% { translate: -2px 1px; } 75% { translate: 2px -1px; } }
@keyframes tcgrainbow { 0% { box-shadow: 0 0 34px 12px #ff6b6b, 0 0 90px 24px rgba(255,107,107,.4); } 25% { box-shadow: 0 0 34px 12px #ffd93d, 0 0 90px 24px rgba(255,217,61,.4); } 50% { box-shadow: 0 0 34px 12px #6bff95, 0 0 90px 24px rgba(107,255,149,.4); } 75% { box-shadow: 0 0 34px 12px #6bd5ff, 0 0 90px 24px rgba(107,213,255,.4); } 100% { box-shadow: 0 0 34px 12px #ff6b6b, 0 0 90px 24px rgba(255,107,107,.4); } }
.tcgreveal { color: #23314f; gap: 6px; }
.tcgpile { position: relative; perspective: 1100px; }
.tcgstack { position: relative; z-index: 1; transform-style: preserve-3d; transform: rotateY(calc(var(--peek, 0deg) + var(--hy, 0deg))) rotateX(calc(var(--peekx, 0deg) + var(--hx, 0deg))); transition: transform .45s cubic-bezier(.2,.9,.3,1.25); }
.tcgstack.peeking { transition: transform .06s linear; }
.tcgstack.held { scale: 1.03; } .tcgstack { transition: transform .45s cubic-bezier(.2,.9,.3,1.25), scale .15s ease-out; }
.tcgreveal .tcgflip { cursor: pointer; } .tcgstack.held .tcgflip { cursor: grabbing; }
.tcgreveal.hitting .tcgedge, .tcgreveal.build .tcgedge { visibility: hidden; }
.tcgreveal .tcgfront { background: #eef1f8 center / 100% 100% no-repeat; }
.tcgedge { pointer-events: none; position: absolute; inset: 0; border-radius: 14px; transform: translateZ(calc(var(--z) * -9px)); background: #e9ebf2 center / 100% 100% no-repeat; box-shadow: 0 0 0 1px rgba(40,50,90,.18), 0 3px 8px rgba(30,40,90,.18); }
.tcgedge::after { content: ''; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; }
.tcgedge.e-holo::after { background: linear-gradient(115deg, rgba(160,200,255,.35), rgba(255,170,235,.35) 35%, rgba(170,255,215,.35) 65%, rgba(210,180,255,.35)); mix-blend-mode: screen; }
.tcgedge.e-gold { box-shadow: 0 0 0 1px rgba(200,140,0,.5), 0 0 9px 2px rgba(255,200,40,.6); }
.tcgedge.e-gold::after { background: linear-gradient(115deg, rgba(255,240,160,.35), rgba(255,200,60,.2) 50%, rgba(255,250,200,.35)); mix-blend-mode: screen; }
.tcgedge.e-rainbow { box-shadow: 0 0 0 1px rgba(255,255,255,.7), 0 0 11px 3px rgba(255,140,220,.6); }
.tcgedge.e-rainbow::after { background: linear-gradient(115deg, rgba(255,107,138,.35), rgba(255,211,110,.35) 25%, rgba(124,240,165,.35) 50%, rgba(124,200,255,.35) 75%, rgba(197,139,255,.35)); mix-blend-mode: screen; }
.tcgedge.e-rgb { box-shadow: 0 0 0 1px #fff, 0 0 14px 4px rgba(255,255,255,.8), 0 0 24px 7px rgba(255,60,80,.45); }
.tcgedge.e-rgb::after { background: linear-gradient(180deg, rgba(255,42,64,.4), rgba(42,255,102,.4) 50%, rgba(42,156,255,.4)); mix-blend-mode: screen; }
.tcgpeekhint { opacity: .8; }
.tcgpile .tcgflip { z-index: 1; transform: translateX(var(--x, 0)) rotate(var(--rot, 0deg)); transition: transform .25s ease; touch-action: none; transform-style: preserve-3d; perspective: none; }
.tcgpile .tcgflip.drag { transition: none; }
.tcgpile .tcgflip > div { transition: none; }
.tcgflip.rise { animation: tcgrise .5s cubic-bezier(.2,.8,.3,1.15); }
.tcgflip.settle { animation: tcgsettle .22s ease-out; }
@keyframes tcgrise { 0% { transform: translateY(70%) scale(.85); opacity: 0; } 100% { transform: none; opacity: 1; } }
@keyframes tcgsettle { 0% { transform: scale(.96); } 100% { transform: none; } }
.tcgflip.spin { animation: tcgspin .62s cubic-bezier(.45,.05,.4,1) forwards; }
@keyframes tcgspin { 0% { transform: rotateY(0) scale(1); } 50% { transform: rotateY(180deg) scale(1.08); } 100% { transform: rotateY(360deg) scale(1); } }
.tcgflip.rim .tcgfront { box-shadow: 0 0 0 4px #fff, 0 0 26px 10px rgba(255,255,255,.95), 0 0 60px 20px rgba(255,255,255,.55); animation: tcgrim .5s ease-in-out 3 alternate; }
.tcgflip.rim.t4 .tcgfront { box-shadow: 0 0 0 4px #fff, 0 0 30px 12px #fff, 0 0 70px 26px rgba(255,80,80,.6), 0 0 110px 40px rgba(80,160,255,.5); }
@keyframes tcgrim { from { filter: brightness(1.25); } to { filter: brightness(1); } }
.tcgsheen { position: absolute; inset: 0; pointer-events: none; mix-blend-mode: soft-light; opacity: .25; background: linear-gradient(105deg, transparent 20%, rgba(255,255,255,.9) calc(var(--sx, 50%) - 6%), transparent calc(var(--sx, 50%) + 14%)); }
.tcgfront.holo .tcgsheen { opacity: .6; }
.tcgnewtag { position: absolute; left: -6px; top: -10px; z-index: 3; background: #ff4f7a; color: #fff; font-size: 12px; padding: 2px 8px; border-radius: 8px; box-shadow: 0 2px 6px rgba(0,0,0,.25); transform: scale(0); transform-origin: 30% 70%; }
.tcgflip.newin .tcgnewtag { animation: tcgnewin .4s cubic-bezier(.2,.9,.3,1.5) forwards; }
@keyframes tcgnewin { 0% { transform: scale(0) rotate(-20deg); } 100% { transform: scale(1) rotate(-6deg); } }
.tcgarrow { position: absolute; top: 50%; translate: 0 -50%; font-size: 34px; color: rgba(60,80,130,.35); pointer-events: none; animation: tcgnudge 1.6s ease-in-out infinite; }
.tcgarrow.l { left: -34px; } .tcgarrow.r { right: -34px; animation-direction: reverse; }
@keyframes tcgnudge { 0%, 100% { transform: translateX(0); } 50% { transform: translateX(-5px); } }
.tcgreveal.hitting .tcgarrow, .tcgreveal.hitting .tcgskips { visibility: hidden; }
.tcgpile::before { content: ''; position: absolute; left: 50%; top: 50%; width: 260%; aspect-ratio: 1; translate: -50% -50%; z-index: 0; pointer-events: none; opacity: 0; transition: opacity .5s;
	background: repeating-conic-gradient(from 0deg, rgba(255,255,255,.75) 0deg 7deg, rgba(255,255,255,0) 7deg 22deg); -webkit-mask: radial-gradient(circle, #000 18%, transparent 62%); mask: radial-gradient(circle, #000 18%, transparent 62%); animation: tcgturn 9s linear infinite; }
.tcgreveal.build .tcgpile::before, .tcgreveal.landed .tcgpile::before { opacity: 1; }
.tcgreveal.build.r7 .tcgpile::before, .tcgreveal.landed.r7 .tcgpile::before { background: repeating-conic-gradient(from 0deg, rgba(255,90,90,.8) 0deg 6deg, transparent 6deg 15deg, rgba(90,255,140,.8) 15deg 21deg, transparent 21deg 30deg, rgba(90,160,255,.8) 30deg 36deg, transparent 36deg 45deg); }
.tcgreveal.build .tcgpile::before { animation-duration: 3s; }
@keyframes tcgturn { to { rotate: 360deg; } }
.tcgreveal.build .tcgflip:not(.spin) { animation: tcgcharge .5s ease-in-out infinite alternate; }
.tcgreveal.build .tcgfront { box-shadow: 0 0 22px 6px rgba(255,255,255,.9), 0 0 60px 18px rgba(255,230,160,.6); }
.tcgreveal.build.r7 .tcgfront { box-shadow: 0 0 26px 8px #fff, 0 0 70px 24px rgba(255,90,90,.5), 0 0 100px 30px rgba(90,160,255,.45); }
@keyframes tcgcharge { from { transform: scale(1); filter: brightness(1); } to { transform: scale(1.035); filter: brightness(1.18); } }
.tcgpile > i, .tcgpile .tcgflip { z-index: 1; }
.tcgmarks { height: 26px; display: flex; gap: 4px; justify-content: center; align-items: center; }
.tcgmarks i { font-style: normal; font-size: 18px; color: #6f86c7; text-shadow: 0 1px 0 #fff; opacity: 0; transform: scale(0); }
.tcgmarks.gold i { color: #e8b400; text-shadow: 0 0 6px rgba(255,200,40,.8); }
.tcgmarks.in i { animation: tcgmark .35s cubic-bezier(.2,.9,.3,1.6) forwards; animation-delay: calc(var(--q) * .11s); }
@keyframes tcgmark { 0% { opacity: 0; transform: scale(0) rotate(-30deg); } 60% { opacity: 1; transform: scale(1.5); } 100% { opacity: 1; transform: scale(1); } }
.tcgcap { color: #23314f; background: rgba(255,255,255,.82); padding: 3px 12px; border-radius: 12px; box-shadow: 0 2px 8px rgba(30,40,90,.15); } .tcgcap .note { color: #4b5d86; }
.tcgpos { background: rgba(255,255,255,.6); padding: 1px 8px; border-radius: 8px; }
.tcgpos { font-size: 12px; }
.tcgskip, .tcgskippack, .tcgskipall { background: rgba(255,255,255,.75); color: #23314f; }
.tcgflip.ghost { position: absolute; z-index: 5; pointer-events: none; transform: none; animation: tcgaway .45s ease-in forwards; }
@keyframes tcgaway { 0% { transform: translateX(var(--x)) rotate(var(--rot)); } 100% { transform: translateX(calc(var(--dir) * 120vw)) rotate(calc(var(--dir) * 35deg)); opacity: .7; } }
.tcgflash { position: absolute; inset: 0; pointer-events: none; z-index: 7; background: radial-gradient(circle at 50% 45%, #fff, rgba(255,255,255,.85) 30%, rgba(255,240,200,.3) 60%, transparent 80%); animation: tcgflash .9s ease-out forwards; }
.tcgflash.t4 { background: radial-gradient(circle at 50% 45%, #fff, rgba(255,255,255,.9) 25%, rgba(255,107,107,.45) 45%, rgba(107,213,255,.4) 60%, transparent 80%); animation-duration: 1.3s; }
@keyframes tcgflash { 0% { opacity: 0; } 12% { opacity: 1; } 100% { opacity: 0; } }
.tcgsum { color: #23314f; }
.tcgsumh { margin: 12px auto 4px; max-width: 900px; text-align: left; font-size: 14px; color: #4b5d86; }
button.tcgsumc { padding: 0; border: 0; background: none; font: inherit; cursor: zoom-in; display: block; width: 100%; }
button.tcgsumc:hover { translate: 0 -3px; } button.tcgsumc:focus-visible { outline: 3px solid #3d6bff; outline-offset: 3px; }
.tcgsum .tcgsumc { animation: tcgpopin .35s cubic-bezier(.2,.9,.3,1.3) both; animation-delay: var(--d, 0s); box-shadow: 0 3px 8px rgba(30,40,90,.2); }
.tcgsumgrid.best .tcgsumc { box-shadow: 0 0 0 2px #f8d030, 0 0 14px rgba(248,208,48,.7); }
@keyframes tcgpopin { 0% { transform: scale(.6) translateY(12px); opacity: 0; } 100% { transform: none; opacity: 1; } }
.tcgpackhold .tcgpack:focus { outline: none; } .tcgpackhold .tcgpack:focus-visible { outline: 3px solid #3d6bff; outline-offset: 4px; }
.tcgreveal .tcgflip:focus { outline: none; } .tcgreveal .tcgflip:focus-visible .tcgfront { outline: 3px solid #3d6bff; outline-offset: 4px; }
@media (prefers-reduced-motion: reduce) {
	.tcgstack, .tcgpile::before, .tcgreveal.build .tcgflip, .tcgpackhold, .tcgpackhold .tcgpack, .tcgflip.rise, .tcgflip.settle, .tcgflip.spin, .tcgsum .tcgsumc, .tcgcutdot, .tcgarrow, .tcgrare.on { animation: none !important; }
	.tcgpackhold.cut .tcgpack { animation: none !important; opacity: 0; }
	.tcgrow, .tcgpackhold.fly .tcgrow { animation: none !important; } .tcgpackhold { transition: none !important; }
	.tcgmarks.in i, .tcgflip.newin .tcgnewtag { animation: none; opacity: 1; transform: none; }
}`;
	document.head.appendChild(css);
})();
