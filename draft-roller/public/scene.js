// Living background: a meadow where Pokémon wander, eat at berry bushes, splash in the pond, sniff flowers,
// rest on logs, play tag and nap. Night: most Pokémon sleep, Umbreon prowls, ghost types drift, fireflies glow.
// Everything is placed in the parts of the screen you can actually see (around the panels), and the amount
// of life scales with that space. Sprites: PMD SpriteCollab (CC BY-NC 4.0), see scene/CREDITS.md.
//   Scene.setNight(true/false)   Scene.setPaused(true/false)
'use strict';
(function () {
	const reduceMotion = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
	const canvas = document.createElement('canvas');
	canvas.id = 'scene';
	canvas.setAttribute('aria-hidden', 'true');
	document.body.prepend(canvas);
	const ctx = canvas.getContext('2d');
	const bg = document.createElement('canvas'); // pre-painted landscape (low-res, scaled up for a pixel look)
	const bgx = bg.getContext('2d');
	const PIX = 3; // landscape pixel size
	const CELL = 32; // grid used to find the visible ground
	const BASE = 'scene/';
	const DIRS = [2, 1, 0, 7, 6, 5, 4, 3]; // octant (0 = right, clockwise) -> PMD sheet row

	let W = 0, H = 0, horizon = 0, SCALE = 2, night = false, paused = false, data = null, last = 0, acc = 0, layoutKey = '';
	let layout = {};
	let actors = [], ghosts = [], flyers = [], particles = [], butterflies = [], diggers = [];
	let blocked = [], freeCells = [];
	const imgs = {};
	const rand = (a, b) => a + Math.random() * (b - a);
	const pick = arr => arr[Math.floor(Math.random() * arr.length)];
	const shuffle = arr => arr.map(v => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map(v => v[1]);

	function sheet(dex, anim) {
		const key = dex + '-' + anim;
		if (!imgs[key]) { const im = new Image(); im.src = BASE + key + '.png?v=__BUILD__'; imgs[key] = im; }
		return imgs[key];
	}

	// ---------- what's visible ----------
	function uiRects() {
		return [...document.querySelectorAll('main > .panel, .textbox, #builder .panel, #battle .panel, header, .credits')]
			.filter(el => el.offsetParent !== null).map(el => el.getBoundingClientRect()).filter(r => r.width > 0 && r.height > 0);
	}
	function updateBlocked() {
		const rects = uiRects();
		blocked = rects.map(r => ({ l: r.left - 20, t: r.top - 18 * SCALE, r: r.right + 20, b: r.bottom + 8 }));
		// the UI block as a whole, gaps included (a Pokémon standing in a gap would be half hidden)
		const ui = rects.filter(r => r.width < W * 0.98);
		if (ui.length) blocked.push({ l: Math.min(...ui.map(r => r.left)) - 20, t: Math.min(...ui.map(r => r.top)) - 18 * SCALE, r: Math.max(...ui.map(r => r.right)) + 20, b: Math.max(...ui.map(r => r.bottom)) + 14 });
		freeCells = [];
		for (let y = horizon + 24; y < H - 14; y += CELL) {
			for (let x = 16; x < W - 16; x += CELL) {
				const cx = x + CELL / 2, cy = y + CELL / 2;
				if (cy < H - 10 && isFree(cx, cy) && !(layout.pond && inPond(cx, cy, 1.2))) freeCells.push({ x: cx, y: cy });
			}
		}
	}
	const isFree = (x, y) => !blocked.some(r => x > r.l && x < r.r && y > r.t && y < r.b);
	const visibleArea = () => freeCells.length * CELL * CELL;
	function freeGroundPoint() {
		if (!freeCells.length) return { x: rand(30, W - 30), y: rand(horizon + 30, H - 20) };
		const c = pick(freeCells);
		return { x: c.x + rand(-CELL / 2, CELL / 2), y: Math.min(H - 12, c.y + rand(-CELL / 2, CELL / 2)) };
	}
	// spread things out: keep a minimum distance from what's already placed
	function spacedPoints(n, minDist, taken = []) {
		const out = [];
		for (let tries = 0; out.length < n && tries < n * 40; tries++) {
			const p = freeGroundPoint();
			if ([...taken, ...out].every(q => Math.hypot(q.x - p.x, q.y - p.y) > minDist)) out.push(p);
		}
		return out;
	}
	const isSwimmer = a => a.c && a.c.role === 'water';
	const inPond = (x, y, k = 1) => { const p = layout.pond; return p && ((x - p.x) / (p.rx * k)) ** 2 + ((y - p.y) / (p.ry * k)) ** 2 < 1; };
	const wading = a => isSwimmer(a) && inPond(a.x, a.y, 0.9) && inPond(a.x, a.y - 16, 0.9);
	function freeNear(x, y) { return isFree(x, y) && y > horizon + 10 && y < H - 10 && x > 10 && x < W - 10 ? { x, y } : freeGroundPoint(); }
	const near = (p, d) => freeNear(p.x + rand(-d, d), p.y + rand(-d * 0.5, d * 0.5));

	// ---------- layout ----------
	function openAreas() {
		const panels = [...document.querySelectorAll('main, .textbox, #builder, #battle')].filter(el => el.offsetParent !== null).map(el => el.getBoundingClientRect()).filter(r => r.width > 0 && r.height > 0);
		if (!panels.length) return { left: W / 2, right: W / 2, bottom: horizon };
		return { left: Math.max(0, Math.min(...panels.map(r => r.left))), right: Math.min(W, Math.max(...panels.map(r => r.right))), bottom: Math.min(H, Math.max(...panels.map(r => r.bottom))) };
	}
	const keyFor = o => `${W}x${H}:${SCALE}:${Math.round(o.left / 40)}:${Math.round(o.bottom / 60)}`;
	function planLayout() {
		const o = openAreas();
		layoutKey = keyFor(o);
		layout = {};
		const strip = H - o.bottom - 20, side = Math.max(o.left, W - o.right);
		// pond: in the strip below the panels when there's room, otherwise in the widest side margin
		const pk = SCALE / 2;
		if (strip > 150) layout.pond = { x: W * rand(0.4, 0.6), y: H - strip * 0.5, rx: Math.min(200 * pk, W * 0.14, strip * 0.9), ry: Math.min(52 * pk, strip * 0.22) };
		else if (side > 190) {
			const leftSide = o.left > W - o.right;
			layout.pond = { x: leftSide ? o.left / 2 : o.right + side / 2, y: horizon + (H - horizon) * 0.62, rx: Math.min(120, side * 0.36), ry: 36 };
		} else layout.pond = { x: W / 2, y: H - 60, rx: Math.min(150, W * 0.15), ry: 32 };
		updateBlocked();
		const area = visibleArea(), k = SCALE / 2;
		const n = (per, lo, hi) => Math.max(lo, Math.min(hi, Math.round(area / (per * k * k))));
		const taken = [{ x: layout.pond.x, y: layout.pond.y }];
		layout.bushes = spacedPoints(n(70000, 3, 16), 140 * k, taken).map(p => ({ ...p, r: (22 + Math.random() * 10) * k }));
		taken.push(...layout.bushes);
		layout.flowers = spacedPoints(n(60000, 3, 18), 110 * k, taken).map(p => ({ ...p, r: rand(26, 44) * k, hue: pick(['#ff7eb3', '#ffd34d', '#ffffff', '#b98bff', '#ff8a5c']) }));
		taken.push(...layout.flowers);
		layout.logs = spacedPoints(n(260000, 1, 5), 160 * k, taken).map(p => ({ ...p, len: rand(46, 70) * k }));
		taken.push(...layout.logs);
		layout.holes = spacedPoints(n(300000, 2, 5), 120 * k, taken);
		taken.push(...layout.holes);
		layout.rocks = [...spacedPoints(n(140000, 2, 10), 90 * k, taken).map(p => ({ ...p, s: rand(0.8, 1.6) * k })),
			{ x: layout.pond.x - layout.pond.rx - 26, y: layout.pond.y + 6, s: 1.2 * k }, { x: layout.pond.x + layout.pond.rx + 20, y: layout.pond.y - 4, s: 0.9 * k }];
		layout.grass = spacedPoints(n(26000, 6, 60), 50 * k, []).map(p => ({ ...p, s: rand(0.8, 1.3) * k }));
		// trees: a back row along the horizon, plus groves in the visible space (good napping spots)
		layout.trees = [];
		for (let x = -20; x < W + 40; x += rand(70, 130)) layout.trees.push({ x, y: horizon + rand(-6, 10), s: rand(0.8, 1.25), far: true });
		const groves = spacedPoints(n(220000, 2, 9), 220 * k, taken);
		for (const g of groves) for (let i = 0, m = Math.floor(rand(1, 4)); i < m; i++) layout.trees.push({ x: g.x + rand(-40, 40) * k, y: g.y - rand(10, 30) * k, s: rand(1.3, 1.8) * k });
		layout.trees.push({ x: W * 0.015, y: H * 0.72, s: 1.6 * k }, { x: W * 0.985, y: H * 0.82, s: 1.7 * k });
		layout.groves = groves;
		// a dirt path from the edge of the meadow to the pond
		const startLeft = Math.random() < 0.5;
		layout.path = { x0: startLeft ? -20 : W + 20, y0: Math.min(H - 30, layout.pond.y + rand(30, 120)), cx: startLeft ? layout.pond.x * 0.5 : (W + layout.pond.x) / 2, cy: Math.min(H - 10, layout.pond.y + 80), x1: layout.pond.x + (startLeft ? -layout.pond.rx : layout.pond.rx) * 0.9, y1: layout.pond.y + layout.pond.ry * 0.6 };
		layout.waterfall = layout.pond.rx > 110 ? { x: layout.pond.x + layout.pond.rx * 0.35, y: layout.pond.y - layout.pond.ry * 0.95, h: Math.min(46, layout.pond.ry * 1.1) } : null;
		layout.moon = { x: o.left > 140 ? o.left * 0.45 : W * 0.07, y: Math.max(110, horizon * 0.35) };
		layout.clouds = Array.from({ length: Math.ceil(W / 240) }, () => ({ x: rand(0, W), y: rand(H * 0.08, horizon * 0.75), s: rand(0.7, 1.5), v: rand(4, 10) }));
		layout.stars = Array.from({ length: Math.ceil(W * horizon / 4500) }, () => ({ x: rand(0, W), y: rand(60, horizon * 0.95), p: rand(0, 6.3), s: Math.random() < 0.15 ? 2 : 1 }));
		layout.flies = Array.from({ length: Math.max(20, Math.min(220, Math.round(area / 7000))) }, () => { const p = freeGroundPoint(); return { x: p.x, y: p.y - rand(0, 40), p: rand(0, 6.3), vx: rand(-8, 8), vy: rand(-6, 6) }; });
		butterflies = layout.flowers.flatMap(f => Array.from({ length: Math.floor(rand(1, 3)) }, () => ({ f, a: rand(0, 6.3), r: rand(14, 34) * k, h: rand(14, 34) * k, sp: rand(0.6, 1.2), col: pick(['#fff', '#ffd34d', '#ff9ccc', '#9fd4ff']) })));
	}

	// ---------- landscape painting ----------
	const PAL = {
		day: { sky1: '#78c3f0', sky2: '#c4ebfb', hill1: '#a5d88a', hill2: '#8ccb6d', grass: '#8fd16a', blade1: '#7bbf58', blade2: '#a9df83', tall: '#5fa84a', tall2: '#79c35c',
			water: '#5db6e8', water2: '#8fd3f6', rim: '#a9aaa1', rim2: '#8a8b84', trunk: '#7a4f2a', leaf: '#4f9a3c', leaf2: '#6cba4f', path: '#d8c38a', path2: '#c9b277',
			bush: '#3f8f3a', bush2: '#57a84a', berry: '#e0483e', rock: '#b4b4ab', rock2: '#93938a', log: '#8a5a33', log2: '#b07a48', hole: '#5c4a32', hole2: '#3e3122' },
		night: { sky1: '#0a1433', sky2: '#253463', hill1: '#22433c', hill2: '#1c3a33', grass: '#2e5a3c', blade1: '#264d33', blade2: '#3b6c48', tall: '#21492f', tall2: '#2c5c3c',
			water: '#1d3d6c', water2: '#2f5a93', rim: '#56596b', rim2: '#45475a', trunk: '#3e2a1d', leaf: '#1e4631', leaf2: '#2a5a3d', path: '#4d5a4a', path2: '#434f40',
			bush: '#1c4a2b', bush2: '#275e37', berry: '#a23c49', rock: '#5c5f70', rock2: '#4a4c5c', log: '#4a3322', log2: '#5e4430', hole: '#2a2a22', hole2: '#1a1a14' },
	};
	function paintLandscape() {
		const c = night ? PAL.night : PAL.day;
		bg.width = Math.ceil(W / PIX); bg.height = Math.ceil(H / PIX);
		const X = v => Math.round(v / PIX);
		const b = bgx, k = SCALE / 2;
		b.imageSmoothingEnabled = false;
		const sky = b.createLinearGradient(0, 0, 0, X(horizon));
		sky.addColorStop(0, c.sky1); sky.addColorStop(1, c.sky2);
		b.fillStyle = sky; b.fillRect(0, 0, bg.width, X(horizon) + 1);
		for (const [col, amp, off, freq] of [[c.hill1, 26, -10, 0.006], [c.hill2, 18, 6, 0.011]]) {
			b.fillStyle = col; b.beginPath(); b.moveTo(0, X(horizon));
			for (let x = 0; x <= W; x += PIX * 2) b.lineTo(X(x), X(horizon + off - amp * (0.5 + 0.5 * Math.sin(x * freq + off))));
			b.lineTo(bg.width, X(horizon) + 2); b.closePath(); b.fill();
		}
		for (const t of layout.trees.filter(t => t.far)) tree(b, X(t.x), X(t.y), t.s * 0.7, c);
		b.fillStyle = c.grass; b.fillRect(0, X(horizon), bg.width, bg.height);
		for (let i = 0; i < bg.width * bg.height / 40; i++) {
			const x = Math.floor(Math.random() * bg.width), y = X(horizon) + Math.floor(Math.random() * (bg.height - X(horizon)));
			b.fillStyle = Math.random() < 0.5 ? c.blade1 : c.blade2; b.fillRect(x, y, 1, Math.random() < 0.3 ? 2 : 1);
		}
		const P = layout.path;
		b.lineCap = 'round';
		for (const [col, w] of [[c.path2, 9 * k], [c.path, 7 * k]]) {
			b.strokeStyle = col; b.lineWidth = w; b.beginPath(); b.moveTo(X(P.x0), X(P.y0)); b.quadraticCurveTo(X(P.cx), X(P.cy), X(P.x1), X(P.y1)); b.stroke();
		}
		for (const g of layout.grass) tallGrass(b, X(g.x), X(g.y), g.s, c);
		for (const f of layout.flowers) flowers(b, X(f.x), X(f.y), X(f.r), f.hue, c);
		for (const h of layout.holes) { ellipse(b, X(h.x), X(h.y), 5 * k, 2.5 * k, c.hole); ellipse(b, X(h.x), X(h.y), 3.5 * k, 1.5 * k, c.hole2); }
		const p = layout.pond;
		if (layout.waterfall) {
			const wf = layout.waterfall;
			for (let i = -2; i <= 2; i++) rock(b, X(wf.x + i * 16), X(wf.y - wf.h - 2 + Math.abs(i) * 8), 1.8, c);
		}
		ellipse(b, X(p.x), X(p.y), X(p.rx) + 4, X(p.ry) + 3, c.rim2);
		ellipse(b, X(p.x), X(p.y) - 1, X(p.rx) + 3, X(p.ry) + 2, c.rim);
		ellipse(b, X(p.x), X(p.y), X(p.rx), X(p.ry), c.water);
		ellipse(b, X(p.x) - X(p.rx) * 0.25, X(p.y) - X(p.ry) * 0.3, X(p.rx) * 0.35, X(p.ry) * 0.25, c.water2);
		for (const l of layout.logs) log(b, X(l.x), X(l.y), X(l.len), c);
		for (const r of layout.rocks) rock(b, X(r.x), X(r.y), r.s, c);
		for (const bu of layout.bushes) bush(b, X(bu.x), X(bu.y), X(bu.r), c);
		for (const t of layout.trees.filter(t => !t.far).sort((m, n) => m.y - n.y)) tree(b, X(t.x), X(t.y), t.s, c);
	}
	function ellipse(b, x, y, rx, ry, col) { b.fillStyle = col; b.beginPath(); b.ellipse(x, y, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2); b.fill(); }
	function tree(b, x, y, s, c) {
		b.fillStyle = c.trunk; b.fillRect(x - Math.round(2 * s), y - Math.round(10 * s), Math.round(4 * s), Math.round(10 * s));
		ellipse(b, x, y - 16 * s, 11 * s, 10 * s, c.leaf);
		ellipse(b, x - 6 * s, y - 12 * s, 7 * s, 6 * s, c.leaf);
		ellipse(b, x + 6 * s, y - 12 * s, 7 * s, 6 * s, c.leaf);
		ellipse(b, x - 3 * s, y - 19 * s, 5 * s, 4 * s, c.leaf2);
	}
	function bush(b, x, y, r, c) {
		ellipse(b, x, y, r, r * 0.7, c.bush);
		ellipse(b, x - r * 0.45, y + 1, r * 0.6, r * 0.5, c.bush);
		ellipse(b, x + r * 0.45, y + 1, r * 0.6, r * 0.5, c.bush);
		ellipse(b, x - r * 0.2, y - r * 0.3, r * 0.45, r * 0.3, c.bush2);
		b.fillStyle = c.berry;
		for (let i = 0; i < 7; i++) b.fillRect(Math.round(x + rand(-r * 0.8, r * 0.8)), Math.round(y + rand(-r * 0.4, r * 0.4)), 2, 2);
	}
	function rock(b, x, y, s, c) { ellipse(b, x, y, 6 * s, 4 * s, c.rock2); ellipse(b, x - 1, y - 1, 5 * s, 3 * s, c.rock); }
	function log(b, x, y, len, c) {
		b.fillStyle = c.log; b.fillRect(Math.round(x - len / 2), y - 3, len, 6);
		b.fillStyle = c.log2; b.fillRect(Math.round(x - len / 2), y - 3, len, 2);
		ellipse(b, x + len / 2, y, 2, 3, c.log2); ellipse(b, x + len / 2, y, 1, 1.5, c.log);
	}
	function tallGrass(b, x, y, s, c) {
		for (let i = -3; i <= 3; i++) { b.fillStyle = i % 2 ? c.tall : c.tall2; const h = Math.round((4 + (3 - Math.abs(i))) * s); b.fillRect(x + i * Math.max(1, Math.round(s)), y - h, 1, h); }
	}
	function flowers(b, x, y, r, hue, c) {
		for (let i = 0; i < r * 2.5; i++) {
			const a = rand(0, 6.3), d = Math.sqrt(Math.random()) * r;
			const fx = Math.round(x + Math.cos(a) * d), fy = Math.round(y + Math.sin(a) * d * 0.55);
			b.fillStyle = c.blade1; b.fillRect(fx, fy + 1, 1, 1);
			b.fillStyle = night ? shade(hue) : hue; b.fillRect(fx, fy, 1, 1);
		}
	}
	const shade = hex => '#' + hex.slice(1).match(/../g).map(h => Math.round(parseInt(h, 16) * 0.45).toString(16).padStart(2, '0')).join('');

	// ---------- actors ----------
	function makeActor(c, at) {
		const p = at || freeGroundPoint();
		return { c, x: p.x, y: p.y, dir: Math.floor(rand(0, 8)), anim: 'Idle', t: 0, frame: 0, task: null, phase: 'do', timer: rand(0, 2), tx: 0, ty: 0, inWater: false, walked: 0, speedMul: 1 };
	}
	function setAnim(a, name) {
		if (!a.c.anims[name]) name = a.c.anims.Idle ? 'Idle' : 'Walk';
		if (a.anim !== name) { a.anim = name; a.frame = 0; a.t = 0; }
	}
	// walking straight from here to there without passing behind a panel?
	function clearPath(x0, y0, x1, y1) {
		const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 24);
		for (let i = 1; i < n; i++) { const t = i / n; if (!isFree(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)) return false; }
		return true;
	}
	function goTo(a, p, task, timer) {
		if (isFree(a.x, a.y) && !clearPath(a.x, a.y, p.x, p.y)) {
			// the way there goes behind the UI: pick a place on this side instead
			let q = null;
			for (let i = 0; i < 14 && !q; i++) { const c = freeGroundPoint(); if (clearPath(a.x, a.y, c.x, c.y)) q = c; }
			if (q) { p = q; if (task !== 'flee') { task = 'wander'; timer = 0; } }
		}
		a.task = task; a.tx = p.x; a.ty = p.y; a.phase = 'go'; a.timer = timer; a.walked = 0; a.speedMul = 1; }
	const busy = o => o.phase === 'go' || o.task === 'sleep' || o.task === 'nap' || o.task === 'chase' || o.task === 'flee' || o.inWater;
	function plan(a) {
		const role = a.c.role, k = SCALE / 2;
		const asleepTime = role === 'night-ground' ? !night : night;
		a.inWater = false; a.partner = null; a.speedMul = 1;
		if (asleepTime) {
			const r = Math.random();
			if (r < 0.88) { a.task = 'sleep'; a.phase = 'do'; a.timer = rand(40, 120); setAnim(a, 'Sleep'); return; }
			if (r < 0.95) { a.task = 'idle'; a.phase = 'do'; a.timer = rand(3, 7); setAnim(a, 'Idle'); return; }
			return goTo(a, freeGroundPoint(), 'wander', 0);
		}
		// awake: pick something to do, weighted by personality
		const w = role === 'water' ? { bathe: 40, wander: 15, eat: 10, social: 10, flowers: 5, rest: 5, idle: 10, chase: 5 }
			: role === 'sleepy' ? { nap: 45, eat: 25, wander: 10, rest: 15, idle: 5 }
			: role === 'night-ground' ? { wander: 45, rest: 20, idle: 20, flowers: 15 }
			: { wander: 20, eat: 15, bathe: 7, flowers: 12, rest: 10, nap: 5, social: 13, chase: 8, idle: 10 };
		let r = Math.random() * Object.values(w).reduce((s, v) => s + v, 0), task = 'idle';
		for (const [t, v] of Object.entries(w)) { if ((r -= v) < 0) { task = t; break; } }
		if (task === 'wander') return goTo(a, freeGroundPoint(), 'wander', 0);
		if (task === 'eat' && layout.bushes.length) { const bu = pick(layout.bushes); a.face = bu; return goTo(a, freeNear(bu.x + (Math.random() < 0.5 ? -1 : 1) * (bu.r + 12 * k), bu.y + rand(4, 14) * k), 'eat', rand(5, 9)); }
		if (task === 'bathe') {
			const p = layout.pond;
			const spot = role === 'water' ? { x: p.x + rand(-0.55, 0.55) * p.rx, y: p.y + rand(0.05, 0.45) * p.ry } : (() => { const ang = rand(0.2, Math.PI - 0.2); return { x: p.x + Math.cos(ang) * p.rx * 1.18, y: p.y + Math.sin(ang) * p.ry * 1.25 + 6 }; })();
			if (role !== 'water' && (!isFree(spot.x, spot.y) || spot.y > H - 10)) return goTo(a, freeGroundPoint(), 'wander', 0);
			a.face = p; return goTo(a, spot, 'bathe', rand(6, 11));
		}
		if (task === 'flowers' && layout.flowers.length) { const f = pick(layout.flowers); a.face = f; return goTo(a, near(f, f.r * 0.6), 'flowers', rand(4, 8)); }
		if (task === 'rest' && (layout.logs.length || layout.rocks.length)) { const s = pick([...layout.logs, ...layout.rocks]); a.face = { x: s.x, y: s.y + 40 }; return goTo(a, freeNear(s.x + rand(-14, 14) * k, s.y + 12 * k), 'rest', rand(6, 12)); }
		if (task === 'nap' && layout.groves.length) { const g = pick(layout.groves); return goTo(a, near(g, 40 * k), 'nap', rand(15, 35)); }
		if (task === 'social') {
			const other = pick(actors.filter(o => o !== a && !busy(o) && o.c.role !== 'night-ground'));
			if (other) { a.partner = other; return goTo(a, freeNear(other.x + (Math.random() < 0.5 ? -1 : 1) * 30 * k, other.y + rand(-6, 6)), 'social', rand(4, 8)); }
		}
		if (task === 'chase') {
			const other = pick(actors.filter(o => o !== a && !busy(o) && o.c.role !== 'sleepy' && o.c.role !== 'night-ground' && Math.hypot(o.x - a.x, o.y - a.y) < 400 * k));
			if (other) {
				// tag! the other one runs off, this one follows
				goTo(other, freeGroundPoint(), 'flee', 0); other.speedMul = 1.8; other.partner = a;
				a.partner = other; a.task = 'chase'; a.phase = 'go'; a.timer = rand(5, 9); a.walked = 0; a.speedMul = 1.9;
				return;
			}
		}
		a.task = 'idle'; a.phase = 'do'; a.timer = rand(2.5, 6); a.dir = Math.floor(rand(0, 8)); setAnim(a, 'Idle');
	}
	function arrive(a) {
		a.phase = 'do'; a.walked = 0; a.speedMul = 1;
		const t = a.task;
		if (t === 'wander' || t === 'flee') { a.task = null; return; }
		if (t === 'eat') { setAnim(a, 'Eat'); a.dir = dirTo(a.face.x - a.x, a.face.y - a.y); }
		else if (t === 'bathe') { a.inWater = wading(a); setAnim(a, 'Hop'); a.dir = dirTo(a.face.x - a.x, a.face.y - a.y); }
		else if (t === 'flowers' || t === 'rest') { setAnim(a, 'Idle'); a.dir = dirTo(a.face.x - a.x, a.face.y - a.y); }
		else if (t === 'nap') setAnim(a, 'Sleep');
		else if (t === 'social') {
			setAnim(a, 'Idle'); const o = a.partner;
			if (o) { a.dir = dirTo(o.x - a.x, o.y - a.y); if (!busy(o)) { o.dir = dirTo(a.x - o.x, a.y - o.y); setAnim(o, 'Idle'); o.timer = Math.max(o.timer, a.timer); } }
		} else setAnim(a, 'Idle');
	}
	function stepActor(a, dt) {
		if (!a.task) plan(a);
		const k = SCALE / 2;
		if (a.task === 'chase') {
			const o = a.partner;
			a.timer -= dt;
			if (!o || o.task !== 'flee' || a.timer <= 0) { a.task = 'celebrate'; a.phase = 'do'; a.timer = 1.6; a.speedMul = 1; setAnim(a, 'Hop'); if (o && o.task === 'flee') o.speedMul = 1; return; }
			const dx = o.x - a.x, dy = o.y - a.y, d = Math.hypot(dx, dy);
			if (d > 26 * k) { a.dir = dirTo(dx, dy); setAnim(a, 'Walk'); a.x += dx / d * 30 * k * a.speedMul * dt; a.y += dy / d * 30 * k * a.speedMul * dt; }
			else setAnim(a, 'Idle');
			if (o.phase !== 'go') { goTo(o, freeGroundPoint(), 'flee', 0); o.speedMul = 1.8; }
			return;
		}
		if (a.phase === 'go') {
			const dx = a.tx - a.x, dy = a.ty - a.y, d = Math.hypot(dx, dy);
			const speed = (a.c.role === 'sleepy' ? 16 : 30) * k * a.speedMul;
			if (d < 3) return arrive(a);
			a.walked += dt;
			if (a.walked > 25) { a.task = null; return; } // never walk toward one spot forever
			a.dir = dirTo(dx, dy);
			setAnim(a, 'Walk');
			const step = Math.min(d, speed * dt);
			a.x += dx / d * step; a.y += dy / d * step;
			if (isSwimmer(a)) a.inWater = wading(a);
		} else {
			a.timer -= dt;
			if ((a.task === 'sleep' || a.task === 'nap') && Math.random() < dt * 0.6) particles.push({ kind: 'z', x: a.x + 10 * k, y: a.y - 26 * k, vy: -9, vx: 4, life: 2.2 });
			if (a.task === 'eat' && Math.random() < dt * 0.8) particles.push({ kind: 'berry', x: a.x + rand(-8, 8), y: a.y - 20 * k, vy: -14, vx: rand(-6, 6), life: 0.9 });
			if (a.task === 'bathe' && Math.random() < dt * 2.5) particles.push({ kind: 'drop', x: a.x + rand(-12, 12), y: a.y - rand(0, 10), vy: rand(-26, -12), vx: rand(-10, 10), life: 0.8 });
			if (a.task === 'social' && Math.random() < dt * 0.25) particles.push({ kind: 'note', x: a.x, y: a.y - 30 * k, vy: -10, vx: rand(-3, 3), life: 1.6 });
			if (a.timer <= 0) a.task = null;
		}
	}
	function dirTo(dx, dy) { return DIRS[((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8]; }
	function advance(a, dt) {
		const an = a.c.anims[a.anim];
		if (!an) return;
		if (a.frame >= an.frames) a.frame = 0;
		a.t += dt * 60;
		while (a.t >= an.d[a.frame % an.d.length]) { a.t -= an.d[a.frame % an.d.length]; a.frame = (a.frame + 1) % an.frames; }
	}
	function drawSprite(a, alpha = 1, clipBottom = null) {
		const an = a.c.anims[a.anim];
		const im = sheet(a.c.dex, a.anim);
		if (!an || !im.complete || !im.naturalWidth) return;
		const row = an.rows > 1 ? a.dir : 0;
		const w = an.fw * SCALE, h = an.fh * SCALE;
		const dx = Math.round(a.x - w / 2), dy = Math.round(a.y - h / 2 - 4 * SCALE);
		ctx.globalAlpha = alpha;
		if (a.inWater || clipBottom !== null) {
			ctx.save(); ctx.beginPath();
			const bottom = clipBottom !== null ? clipBottom : a.y - 3 * SCALE; // everything below this line is hidden (water / ground)
			ctx.rect(dx, dy - h, w, bottom - (dy - h)); ctx.clip();
			ctx.drawImage(im, a.frame * an.fw, row * an.fh, an.fw, an.fh, dx, dy, w, h);
			ctx.restore();
			if (a.inWater) { ctx.strokeStyle = night ? 'rgba(160,200,255,.5)' : 'rgba(255,255,255,.7)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(a.x, a.y - 2, 8 * SCALE, 2.5 * SCALE, 0, 0, Math.PI * 2); ctx.stroke(); }
		} else ctx.drawImage(im, a.frame * an.fw, row * an.fh, an.fw, an.fh, dx, dy, w, h);
		ctx.globalAlpha = 1;
	}
	const shadow = (x, y) => { ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.beginPath(); ctx.ellipse(x, y, 6.5 * SCALE, 2 * SCALE, 0, 0, Math.PI * 2); ctx.fill(); };

	// Diglett: pops out of a hole, looks around, ducks back in, reappears somewhere else
	function stepDigger(g, dt) {
		g.timer -= dt;
		if (g.state === 'hidden' && g.timer <= 0) {
			if ((night && Math.random() < 0.85) || !layout.holes.length) { g.timer = rand(10, 30); return; } // mostly asleep underground at night
			const free = layout.holes.filter(h => !diggers.some(o => o !== g && o.state !== 'hidden' && o.hx === h.x));
			if (!free.length) { g.timer = rand(2, 5); return; }
			const h = pick(free); g.hx = h.x; g.x = h.x; g.y = h.y; g.state = 'up'; g.rise = 0; g.timer = rand(3, 7); g.dir = Math.floor(rand(0, 8)); g.anim = 'Idle';
		} else if (g.state === 'up') {
			g.rise = Math.min(1, g.rise + dt * 2.5);
			if (Math.random() < dt * 0.4) g.dir = Math.floor(rand(0, 8));
			if (g.timer <= 0) g.state = 'down';
		} else if (g.state === 'down') {
			g.rise -= dt * 2.5;
			if (g.rise <= 0) { g.state = 'hidden'; g.timer = rand(2, 6); }
		}
	}

	// ghosts: drift through the night, bobbing, half transparent
	function makeGhost(c) {
		const p = freeGroundPoint();
		return { c, x: p.x, y: p.y - rand(10, 60), dir: 0, anim: 'Walk', t: 0, frame: 0, tx: p.x, ty: p.y, phase: rand(0, 6.3), wait: 0, alpha: 0 };
	}
	function stepGhost(g, dt) {
		g.phase += dt * 2;
		g.alpha = night ? Math.min(0.82, g.alpha + dt * 0.4) : Math.max(0, g.alpha - dt);
		const dx = g.tx - g.x, dy = g.ty - g.y, d = Math.hypot(dx, dy);
		if (d < 4) {
			if ((g.wait -= dt) <= 0) { const fp = freeGroundPoint(); g.tx = fp.x; g.ty = fp.y - rand(10, 60); g.wait = rand(1, 4); }
			setGhostAnim(g, g.c.anims.Idle ? 'Idle' : 'Walk');
		} else {
			setGhostAnim(g, 'Walk'); g.dir = dirTo(dx, dy);
			const sp = 22 * SCALE / 2; g.x += dx / d * sp * dt; g.y += dy / d * sp * dt;
		}
	}
	function setGhostAnim(g, name) { if (g.anim !== name) { g.anim = name; g.frame = 0; g.t = 0; } }

	// flyers: cross the screen now and then (day: Pidgey flocks, Butterfree, Swablu... night: Zubat, Noctowl, Murkrow...)
	let nextFlyer = 3;
	function spawnFlyer() {
		const pool = data.cast.filter(c => c.role === (night ? 'night-flyer' : 'flyer'));
		if (!pool.length) return;
		const c = pick(pool), fromLeft = Math.random() < 0.5;
		const y = Math.random() < 0.6 || !freeCells.length ? rand(70, Math.max(90, horizon * 0.85)) : pick(freeCells).y - 60;
		const n = ['Pidgey', 'Swablu', 'Zubat', 'Murkrow'].includes(c.name) ? Math.floor(rand(2, 6)) : 1;
		for (let i = 0; i < n; i++) {
			flyers.push({ c, x: fromLeft ? -40 - i * rand(30, 50) : W + 40 + i * rand(30, 50), y: y + rand(-24, 24), vx: (fromLeft ? 1 : -1) * rand(45, 75) * SCALE / 2,
				dir: fromLeft ? 2 : 6, anim: 'Walk', t: rand(0, 20), frame: 0, bob: rand(0, 6.3) });
		}
	}

	// ---------- population ----------
	const wantCount = () => Math.max(6, Math.min(70, Math.round(visibleArea() / (15000 * (SCALE / 2) ** 2))));
	function populate() {
		if (!data) return;
		const k = SCALE / 2;
		const ground = data.cast.filter(c => ['ground', 'water', 'sleepy', 'night-ground'].includes(c.role) && c.name !== 'Diglett');
		const count = wantCount();
		const chosen = [];
		let d = shuffle(ground);
		while (chosen.length < count) { if (!d.length) d = shuffle(ground); chosen.push(d.pop()); }
		if (!chosen.some(c => c.name === 'Pikachu')) chosen[0] = ground.find(c => c.name === 'Pikachu');
		// families hang out together: the Eevee family starts side by side
		const fam = freeGroundPoint();
		actors = chosen.map(c => makeActor(c, ['Eevee', 'Vaporeon', 'Jolteon', 'Flareon', 'Umbreon'].includes(c.name) ? freeNear(fam.x + rand(-60, 60) * k, fam.y + rand(-25, 25) * k) : null));
		const dig = data.cast.find(c => c.name === 'Diglett');
		diggers = dig ? Array.from({ length: Math.min(3, layout.holes.length) }, () => ({ c: dig, x: 0, y: 0, dir: 0, anim: 'Idle', t: 0, frame: 0, state: 'hidden', timer: rand(0, 4), rise: 0 })) : [];
		ghosts = shuffle(data.cast.filter(c => c.role === 'ghost')).slice(0, Math.max(4, Math.min(16, Math.round(visibleArea() / (60000 * k * k))))).map(makeGhost);
		flyers = []; particles = [];
	}
	function computeScale() { return (W >= 2200 && H >= 1100) ? 3 : 2; }
	function relayout(repopulate) {
		planLayout(); paintLandscape();
		if (repopulate) populate();
		else {
			for (const a of actors) { if (!isFree(a.x, a.y) || (!isSwimmer(a) && inPond(a.x, a.y, 1.08))) { const p = freeGroundPoint(); a.x = p.x; a.y = p.y; } a.task = null; a.inWater = false; }
			for (const g of diggers) { g.state = 'hidden'; g.timer = rand(0, 3); }
			for (const g of ghosts) { const p = freeGroundPoint(); g.x = g.tx = p.x; g.y = g.ty = p.y - 30; }
		}
	}
	function resize() {
		W = canvas.width = window.innerWidth; H = canvas.height = window.innerHeight;
		horizon = Math.round(H * 0.42);
		const s = computeScale(), scaleChanged = s !== SCALE;
		SCALE = s;
		relayout(scaleChanged || actors.length === 0);
	}

	// ---------- loop ----------
	function frame(now) {
		const dt = Math.min(0.1, (now - (last || now)) / 1000);
		last = now;
		if (!paused && !document.hidden) { update(dt); draw(now / 1000); }
		if (!reduceMotion) requestAnimationFrame(frame);
	}
	function update(dt) {
		acc += dt;
		if (acc > 1) {
			acc = 0; updateBlocked();
			if (keyFor(openAreas()) !== layoutKey) {
				// the panels grew or shrank: re-plan the meadow, and repopulate if there's a lot more or less room now
				const before = actors.length;
				relayout(false);
				if (Math.abs(wantCount() - before) > Math.max(4, before * 0.3)) populate();
			}
			// anyone behind a panel, a land Pokémon on the water, or someone heading somewhere hidden: go somewhere visible
			for (const a of actors) {
				if (a.task === 'chase') continue;
				const onWater = !isSwimmer(a) && inPond(a.x, a.y, 1.08);
				if ((a.phase !== 'go' && (onWater || (!a.inWater && !isFree(a.x, a.y)))) || (a.phase === 'go' && !isFree(a.tx, a.ty) && !(isSwimmer(a) && inPond(a.tx, a.ty)))) goTo(a, freeGroundPoint(), 'wander', 0);
			}
		}
		for (const a of actors) { stepActor(a, dt); advance(a, dt); }
		for (const g of diggers) { stepDigger(g, dt); advance(g, dt); }
		for (const g of ghosts) { stepGhost(g, dt); advance(g, dt); }
		for (const f of flyers) { f.x += f.vx * dt; f.bob += dt * 4; advance(f, dt); }
		flyers = flyers.filter(f => f.x > -260 && f.x < W + 260);
		if ((nextFlyer -= dt) <= 0) { spawnFlyer(); nextFlyer = rand(night ? 9 : 4, night ? 18 : 10) * Math.max(0.5, Math.min(1.5, 1600 / W)); }
		for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; if (p.kind === 'drop') p.vy += 70 * dt; p.life -= dt; }
		particles = particles.filter(p => p.life > 0);
		for (const c of layout.clouds) { c.x += c.v * dt; if (c.x > W + 120) c.x = -160; }
		for (const f of layout.flies) { f.x += f.vx * dt; f.y += f.vy * dt; if (Math.random() < dt * 0.5) { f.vx = rand(-10, 10); f.vy = rand(-8, 8); } f.x = (f.x + W) % W; if (f.y < horizon * 0.85 || f.y > H) f.vy *= -1; }
		for (const b of butterflies) b.a += dt * b.sp;
	}
	function draw(time) {
		ctx.imageSmoothingEnabled = false;
		ctx.drawImage(bg, 0, 0, bg.width * PIX, bg.height * PIX);
		if (night) {
			for (const s of layout.stars) { ctx.fillStyle = `rgba(255,255,230,${0.45 + 0.45 * Math.sin(time * 2 + s.p)})`; ctx.fillRect(s.x, s.y, s.s * 2, s.s * 2); }
			const mx = layout.moon.x, my = layout.moon.y, mr = Math.min(40, Math.max(24, W * 0.025));
			const glow = ctx.createRadialGradient(mx, my, mr * 0.8, mx, my, mr * 2.4);
			glow.addColorStop(0, 'rgba(255,248,200,.28)'); glow.addColorStop(1, 'rgba(255,248,200,0)');
			ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(mx, my, mr * 2.4, 0, 7); ctx.fill();
			ctx.fillStyle = '#fff7cf'; ctx.beginPath(); ctx.arc(mx, my, mr, 0, 7); ctx.fill();
			ctx.fillStyle = PAL.night.sky1; ctx.beginPath(); ctx.arc(mx + mr * 0.45, my - mr * 0.2, mr * 0.85, 0, 7); ctx.fill();
		} else for (const c of layout.clouds) cloud(c.x, c.y, c.s);
		// pond shimmer + waterfall
		const p = layout.pond;
		ctx.fillStyle = night ? 'rgba(170,210,255,.35)' : 'rgba(255,255,255,.55)';
		for (let i = 0; i < 4; i++) ctx.fillRect(Math.round(p.x + Math.sin(time * 0.8 + i * 1.7) * p.rx * 0.5 - 10), Math.round(p.y + (i - 1.5) * p.ry * 0.35), 20, 2);
		if (layout.waterfall) {
			const wf = layout.waterfall, top = wf.y - wf.h;
			ctx.fillStyle = night ? '#3f6ea8' : '#8fd3f6'; ctx.fillRect(wf.x - 12, top, 24, wf.h);
			ctx.fillStyle = night ? 'rgba(190,220,255,.5)' : 'rgba(255,255,255,.85)';
			for (let i = 0; i < 4; i++) { const yy = top + ((time * 60 + i * wf.h / 4) % wf.h); ctx.fillRect(wf.x - 10 + i * 6, yy, 2, 8); }
			for (let i = 0; i < 5; i++) { const a = time * 3 + i; ctx.fillRect(wf.x - 14 + i * 7 + Math.sin(a) * 2, wf.y + Math.cos(a) * 2, 4, 3); }
		}
		// Diglett rising out of its hole (clipped at the hole)
		for (const g of diggers) if (g.state !== 'hidden') {
			const an = g.c.anims[g.anim], h = an ? an.fh * SCALE : 40, hy = g.y;
			g.y = hy + (1 - Math.max(0, g.rise)) * h * 0.6; drawSprite(g, 1, hy + 1); g.y = hy;
		}
		// creatures, back to front
		const all = [...actors.map(a => ({ y: a.y, a })), ...ghosts.filter(g => g.alpha > 0.02).map(g => ({ y: g.y + 30, a: g, ghost: true }))].sort((m, n) => m.y - n.y);
		for (const it of all) {
			const a = it.a;
			if (it.ghost) {
				ctx.fillStyle = `rgba(160,110,255,${0.18 * a.alpha})`; ctx.beginPath(); ctx.ellipse(a.x, a.y + 34, 8 * SCALE, 2.5 * SCALE, 0, 0, 7); ctx.fill();
				const y0 = a.y; a.y = y0 + Math.sin(a.phase) * 6; drawSprite(a, a.alpha); a.y = y0;
			} else { if (!a.inWater) shadow(a.x, a.y + 4 * SCALE); drawSprite(a); }
		}
		if (!night) for (const b of butterflies) {
			const x = b.f.x + Math.cos(b.a) * b.r, y = b.f.y - b.h + Math.sin(b.a * 1.7) * b.r * 0.4, flap = Math.sin(time * 18 + b.a) > 0 ? 2 : 1, u = SCALE / 2;
			ctx.fillStyle = b.col; ctx.fillRect(Math.round(x - 1 - flap * u), Math.round(y), flap * u + 1, 3 * u); ctx.fillRect(Math.round(x + 1), Math.round(y), flap * u + 1, 3 * u);
			ctx.fillStyle = '#3b2b2b'; ctx.fillRect(Math.round(x), Math.round(y), 1, 3 * u);
		}
		for (const f of flyers) { const y0 = f.y; f.y += Math.sin(f.bob) * 5; drawSprite(f); f.y = y0; }
		for (const q of particles) {
			ctx.globalAlpha = Math.max(0, Math.min(1, q.life));
			if (q.kind === 'z') { ctx.fillStyle = night ? '#cfe0ff' : '#5c6e9a'; ctx.font = `bold ${7 * SCALE}px "Pixelify Sans", monospace`; ctx.fillText('z', q.x, q.y); }
			else if (q.kind === 'note') { ctx.fillStyle = night ? '#ffd1e6' : '#e2487a'; ctx.font = `bold ${7 * SCALE}px "Pixelify Sans", monospace`; ctx.fillText('♪', q.x, q.y); }
			else if (q.kind === 'berry') { ctx.fillStyle = '#e0483e'; ctx.fillRect(q.x, q.y, 2 * SCALE, 2 * SCALE); }
			else { ctx.fillStyle = night ? '#9cc4ff' : '#e9f8ff'; ctx.fillRect(q.x, q.y, 1.5 * SCALE, 1.5 * SCALE); }
		}
		ctx.globalAlpha = 1;
		if (night) for (const f of layout.flies) { const a = 0.35 + 0.65 * Math.max(0, Math.sin(time * 2.2 + f.p)); ctx.fillStyle = `rgba(214,255,120,${a})`; ctx.fillRect(f.x, f.y, 3, 3); ctx.fillStyle = `rgba(214,255,120,${a * 0.2})`; ctx.fillRect(f.x - 3, f.y - 3, 9, 9); }
	}
	function cloud(x, y, s) {
		ctx.fillStyle = 'rgba(255,255,255,.92)';
		const u = 8 * s * SCALE / 2;
		for (const [dx, dy, w, h] of [[0, 2, 9, 3], [2, 0, 5, 2], [1, 1, 7, 2], [6, 1, 3, 2]]) ctx.fillRect(Math.round(x + dx * u), Math.round(y + dy * u), Math.round(w * u), Math.round(h * u));
	}

	// ---------- public ----------
	window.Scene = {
		setNight(v) {
			night = !!v;
			if (!W || !layout.pond) return;
			paintLandscape();
			for (const a of actors) a.task = null; // everyone reconsiders: time for bed / time to get up
			flyers = [];
			if (reduceMotion) draw(0);
		},
		setPaused(v) { paused = !!v; },
		_debug: () => ({ actors, ghosts, diggers, layout, wading, freeCells, SCALE, blocked }), // for testing
	};

	window.addEventListener('resize', () => { clearTimeout(resize.t); resize.t = setTimeout(resize, 150); });
	window.addEventListener('scroll', () => { clearTimeout(updateBlocked.t); updateBlocked.t = setTimeout(updateBlocked, 120); }, { passive: true });
	W = canvas.width = window.innerWidth; H = canvas.height = window.innerHeight; horizon = Math.round(H * 0.42); SCALE = computeScale();
	fetch(BASE + 'scene.json?v=__BUILD__').then(r => r.json()).then(d => {
		data = d;
		data.cast.forEach(c => Object.keys(c.anims).forEach(a => sheet(c.dex, a)));
		// wait for the panels to be drawn, so nobody starts out hidden behind them
		requestAnimationFrame(() => setTimeout(() => {
			relayout(true);
			if (reduceMotion) {
				for (const a of actors) { a.task = night ? 'sleep' : 'idle'; setAnim(a, night ? 'Sleep' : 'Idle'); }
				setTimeout(() => draw(0), 600);
			} else requestAnimationFrame(frame);
		}, 350));
	});
})();
