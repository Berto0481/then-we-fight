// Living background: a meadow where Pokémon wander, eat at berry bushes, splash in the pond and nap.
// Night: most Pokémon sleep, ghost types drift around, fireflies glow.
// Sprites: PMD SpriteCollab (CC BY-NC 4.0), see scene/CREDITS.md.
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
	const SCALE = 2; // sprite scale
	const BASE = 'scene/';
	const DIRS = [2, 1, 0, 7, 6, 5, 4, 3]; // octant (0 = right, clockwise) -> PMD sheet row

	let layoutKey = '';
	let W = 0, H = 0, horizon = 0, night = false, paused = false, data = null, last = 0, acc = 0;
	let layout = { pond: null, bushes: [], trees: [], rocks: [], clouds: [], stars: [], flies: [] };
	let actors = [], ghosts = [], flyers = [], particles = [], blocked = [];
	const imgs = {};
	const rand = (a, b) => a + Math.random() * (b - a);
	const pick = arr => arr[Math.floor(Math.random() * arr.length)];

	// ---------- assets ----------
	function sheet(dex, anim) {
		const key = dex + '-' + anim;
		if (!imgs[key]) { const im = new Image(); im.src = BASE + key + '.png?v=__BUILD__'; imgs[key] = im; }
		return imgs[key];
	}

	// ---------- landscape ----------
	const PAL = {
		day: { sky1: '#78c3f0', sky2: '#c4ebfb', hill1: '#a5d88a', hill2: '#8ccb6d', grass: '#8fd16a', blade1: '#7bbf58', blade2: '#a9df83',
			water: '#5db6e8', water2: '#8fd3f6', rim: '#a9aaa1', rim2: '#8a8b84', trunk: '#7a4f2a', leaf: '#4f9a3c', leaf2: '#6cba4f',
			bush: '#3f8f3a', bush2: '#57a84a', berry: '#e0483e', rock: '#b4b4ab', rock2: '#93938a', path: '#cfe39f' },
		night: { sky1: '#0a1433', sky2: '#253463', hill1: '#22433c', hill2: '#1c3a33', grass: '#2e5a3c', blade1: '#264d33', blade2: '#3b6c48',
			water: '#1d3d6c', water2: '#2f5a93', rim: '#56596b', rim2: '#45475a', trunk: '#3e2a1d', leaf: '#1e4631', leaf2: '#2a5a3d',
			bush: '#1c4a2b', bush2: '#275e37', berry: '#a23c49', rock: '#5c5f70', rock2: '#4a4c5c', path: '#3a5e45' },
	};
	// visible areas around the UI: side margins and the strip below the panels
	function openAreas() {
		const panels = [...document.querySelectorAll('main, .textbox, #builder')].filter(el => el.offsetParent !== null).map(el => el.getBoundingClientRect());
		const left = panels.length ? Math.max(0, Math.min(...panels.map(r => r.left))) : W / 2;
		const right = panels.length ? Math.min(W, Math.max(...panels.map(r => r.right))) : W / 2;
		const bottom = panels.length ? Math.min(H, Math.max(...panels.map(r => r.bottom))) : horizon;
		return { left, right, bottom };
	}
	function planLayout() {
		const o = openAreas();
		layoutKey = `${W}x${H}:${Math.round(o.left / 40)}:${Math.round(o.bottom / 60)}`;
		const strip = H - o.bottom;
		const g = (fx, fy) => ({ x: fx * W, y: horizon + fy * (H - horizon) });
		// pond: in the strip below the panels when there's room, otherwise in the widest side margin
		if (strip > 130) layout.pond = { x: W * 0.5, y: o.bottom + strip * 0.55, rx: Math.min(190, W * 0.12), ry: Math.min(46, strip * 0.28) };
		else if (Math.max(o.left, W - o.right) > 180) {
			const leftSide = o.left > W - o.right, mw = leftSide ? o.left : W - o.right;
			layout.pond = { x: leftSide ? mw / 2 : o.right + mw / 2, y: horizon + (H - horizon) * 0.6, rx: Math.min(110, mw * 0.38), ry: 34 };
		} else layout.pond = { ...g(0.5, 0.75), rx: Math.min(190, W * 0.13), ry: 40 };
		const bushes = [];
		if (o.left > 90) bushes.push({ x: o.left * 0.5, y: horizon + (H - horizon) * 0.35 }, { x: o.left * 0.4, y: H - 60 });
		if (W - o.right > 90) bushes.push({ x: o.right + (W - o.right) * 0.5, y: horizon + (H - horizon) * 0.45 }, { x: o.right + (W - o.right) * 0.6, y: H - 50 });
		if (strip > 90) bushes.push({ x: W * 0.22, y: o.bottom + strip * 0.6 }, { x: W * 0.78, y: o.bottom + strip * 0.65 });
		if (bushes.length < 3) bushes.push(g(0.1, 0.35), g(0.88, 0.42), g(0.3, 0.85));
		layout.bushes = bushes.map(p => ({ ...p, r: 24 + Math.random() * 10 }));
		layout.trees = [];
		for (let x = -20; x < W + 40; x += rand(70, 130)) layout.trees.push({ x, y: horizon + rand(-6, 10), s: rand(0.8, 1.25), far: true });
		layout.trees.push({ x: W * 0.02, y: H * 0.7, s: 1.6 }, { x: W * 0.985, y: H * 0.8, s: 1.7 });
		if (strip > 160) layout.trees.push({ x: W * 0.36, y: H - 8, s: 1.2 }, { x: W * 0.66, y: H - 4, s: 1.1 });
		layout.rocks = [{ x: layout.pond.x - layout.pond.rx - 26, y: layout.pond.y + 6, s: 1.2 }, { x: layout.pond.x + layout.pond.rx + 20, y: layout.pond.y - 4, s: 0.9 }, g(0.06, 0.92), g(0.95, 0.6)];
		layout.moon = { x: o.left > 140 ? o.left * 0.45 : W * 0.06, y: Math.max(110, horizon * 0.35) };
		layout.clouds = Array.from({ length: Math.ceil(W / 260) }, () => ({ x: rand(0, W), y: rand(H * 0.09, horizon * 0.7), s: rand(0.7, 1.4), v: rand(4, 10) }));
		layout.stars = Array.from({ length: Math.ceil(W * horizon / 5000) }, () => ({ x: rand(0, W), y: rand(60, horizon * 0.95), p: rand(0, 6.3), s: Math.random() < 0.15 ? 2 : 1 }));
		layout.flies = Array.from({ length: Math.ceil(W / 45) }, () => ({ x: rand(0, W), y: rand(horizon * 0.9, H), p: rand(0, 6.3), vx: rand(-8, 8), vy: rand(-6, 6) }));
	}
	function paintLandscape() {
		const c = night ? PAL.night : PAL.day;
		bg.width = Math.ceil(W / PIX); bg.height = Math.ceil(H / PIX);
		const X = v => Math.round(v / PIX);
		const b = bgx;
		b.imageSmoothingEnabled = false;
		// sky
		const sky = b.createLinearGradient(0, 0, 0, X(horizon));
		sky.addColorStop(0, c.sky1); sky.addColorStop(1, c.sky2);
		b.fillStyle = sky; b.fillRect(0, 0, bg.width, X(horizon) + 1);
		// hills
		for (const [col, amp, off, freq] of [[c.hill1, 26, -10, 0.006], [c.hill2, 18, 6, 0.011]]) {
			b.fillStyle = col; b.beginPath(); b.moveTo(0, X(horizon));
			for (let x = 0; x <= W; x += PIX * 2) b.lineTo(X(x), X(horizon + off - amp * (0.5 + 0.5 * Math.sin(x * freq + off))));
			b.lineTo(bg.width, X(horizon) + 2); b.closePath(); b.fill();
		}
		// distant tree line
		for (const t of layout.trees.filter(t => t.far)) tree(b, X(t.x), X(t.y), t.s * 0.7, c);
		// grass
		b.fillStyle = c.grass; b.fillRect(0, X(horizon), bg.width, bg.height);
		for (let i = 0; i < bg.width * bg.height / 40; i++) {
			const x = Math.floor(Math.random() * bg.width), y = X(horizon) + Math.floor(Math.random() * (bg.height - X(horizon)));
			b.fillStyle = Math.random() < 0.5 ? c.blade1 : c.blade2; b.fillRect(x, y, 1, Math.random() < 0.3 ? 2 : 1);
		}
		// pond with stone rim
		const p = layout.pond;
		ellipse(b, X(p.x), X(p.y), X(p.rx) + 4, X(p.ry) + 3, c.rim2);
		ellipse(b, X(p.x), X(p.y) - 1, X(p.rx) + 3, X(p.ry) + 2, c.rim);
		ellipse(b, X(p.x), X(p.y), X(p.rx), X(p.ry), c.water);
		ellipse(b, X(p.x) - X(p.rx) * 0.25, X(p.y) - X(p.ry) * 0.3, X(p.rx) * 0.35, X(p.ry) * 0.25, c.water2);
		for (const r of layout.rocks) rock(b, X(r.x), X(r.y), r.s, c);
		for (const bu of layout.bushes) bush(b, X(bu.x), X(bu.y), X(bu.r), c);
		for (const t of layout.trees.filter(t => !t.far)) tree(b, X(t.x), X(t.y), t.s, c);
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

	// ---------- where Pokémon can go (not behind the panels) ----------
	function updateBlocked() {
		const rects = [...document.querySelectorAll('main > .panel, .textbox, #builder .panel, header, .credits')]
			.filter(el => el.offsetParent !== null).map(el => el.getBoundingClientRect());
		blocked = rects.map(r => ({ l: r.left - 24, t: r.top - 40, r: r.right + 24, b: r.bottom + 10 }));
		// the whole UI block, including the gaps between panels (a Pokémon standing there would be half hidden)
		const ui = rects.filter(r => r.width < W * 0.98);
		if (ui.length) blocked.push({ l: Math.min(...ui.map(r => r.left)) - 24, t: Math.min(...ui.map(r => r.top)) - 40, r: Math.max(...ui.map(r => r.right)) + 24, b: Math.max(...ui.map(r => r.bottom)) + 16 });
	}
	const isFree = (x, y) => !blocked.some(r => x > r.l && x < r.r && y > r.t && y < r.b);
	function freeGroundPoint(tries = 40) {
		for (let i = 0; i < tries; i++) {
			const x = rand(30, W - 30), y = rand(horizon + 30, H - 20);
			if (isFree(x, y) && !inPond(x, y, 1.15)) return { x, y };
		}
		return { x: rand(30, W - 30), y: rand(horizon + 30, H - 20) };
	}
	const isSwimmer = a => a.c.role === 'water';
	// wading only when there's water around the body, not just under the feet (near the far rim the body sticks up over grass)
	const wading = a => isSwimmer(a) && inPond(a.x, a.y, 0.9) && inPond(a.x, a.y - 16, 0.9);
	const inPond = (x, y, k = 1) => { const p = layout.pond; return ((x - p.x) / (p.rx * k)) ** 2 + ((y - p.y) / (p.ry * k)) ** 2 < 1; };

	// ---------- actors ----------
	function makeActor(c) {
		const p = freeGroundPoint();
		return { c, x: p.x, y: p.y, dir: 0, anim: 'Idle', t: 0, frame: 0, task: null, timer: rand(0, 2), tx: 0, ty: 0, inWater: false };
	}
	function setAnim(a, name) {
		if (!a.c.anims[name]) name = a.c.anims.Idle ? 'Idle' : 'Walk';
		if (a.anim !== name) { a.anim = name; a.frame = 0; a.t = 0; }
	}
	function plan(a) {
		const water = a.c.role === 'water', sleepy = a.c.role === 'sleepy';
		a.inWater = false;
		const r = Math.random();
		let task;
		if (night) task = r < 0.88 ? 'sleep' : r < 0.95 ? 'idle' : 'wander';
		else if (sleepy) task = r < 0.55 ? 'sleep' : r < 0.8 ? 'eat' : 'wander';
		else if (water) task = r < 0.45 ? 'bathe' : r < 0.75 ? 'wander' : r < 0.9 ? 'eat' : 'idle';
		else task = r < 0.42 ? 'wander' : r < 0.62 ? 'eat' : r < 0.8 ? 'idle' : r < 0.92 ? 'bathe' : 'sleep';
		a.task = task;
		if (task === 'wander') { const p = freeGroundPoint(); a.tx = p.x; a.ty = p.y; a.phase = 'go'; }
		else if (task === 'eat') { const bu = pick(layout.bushes); const side = Math.random() < 0.5 ? -1 : 1; a.tx = bu.x + side * (bu.r + 12); a.ty = bu.y + rand(4, 14); a.face = bu; a.phase = 'go'; a.timer = rand(5, 9); }
		else if (task === 'bathe') {
			const p = layout.pond;
			if (water) { a.tx = p.x + rand(-0.55, 0.55) * p.rx; a.ty = p.y + rand(0.05, 0.45) * p.ry; }
			else { const ang = rand(0, Math.PI * 2); a.tx = p.x + Math.cos(ang) * p.rx * 1.18; a.ty = p.y + Math.sin(ang) * p.ry * 1.18; }
			a.phase = 'go'; a.timer = rand(6, 11);
		}
		else if (task === 'sleep') { a.phase = 'do'; a.timer = night ? rand(40, 120) : rand(12, 30); setAnim(a, 'Sleep'); }
		else { a.phase = 'do'; a.timer = rand(2.5, 6); a.dir = Math.floor(rand(0, 8)); setAnim(a, 'Idle'); }
	}
	// anyone behind a panel, or a land Pokémon standing on the water (the pond can move when the panels resize), walks to open ground
	function evictStuck() {
		for (const a of actors) {
			const onWater = !isSwimmer(a) && inPond(a.x, a.y, 1.08);
			if ((a.phase !== 'go' || onWater) && (onWater || (!a.inWater && !isFree(a.x, a.y)))) {
				const p = freeGroundPoint(); a.task = 'wander'; a.tx = p.x; a.ty = p.y; a.phase = 'go';
			}
			if (isSwimmer(a)) a.inWater = wading(a);
		}
	}
	function stepActor(a, dt) {
		if (!a.task) plan(a);
		if (a.phase === 'go') {
			const dx = a.tx - a.x, dy = a.ty - a.y, d = Math.hypot(dx, dy);
			const speed = (a.c.role === 'sleepy' ? 16 : 30) * (night ? 0.7 : 1);
			if (d < 3) {
				a.phase = 'do';
				if (a.task === 'wander') { a.task = null; return; }
				if (a.task === 'eat') { setAnim(a, 'Eat'); a.dir = dirTo(a, a.face.x - a.x, a.face.y - a.y); }
				if (a.task === 'bathe') { a.inWater = wading(a); setAnim(a, a.c.anims.Hop ? 'Hop' : 'Idle'); a.dir = dirTo(a, layout.pond.x - a.x, layout.pond.y - a.y); }
				return;
			}
			let mx = dx / d, my = dy / d;
			// land Pokémon walk around the pond instead of across it
			if (!isSwimmer(a) && inPond(a.x + mx * speed * dt * 4, a.y + my * speed * dt * 4, 1.12)) {
				const p = layout.pond;
				let nx = (a.x - p.x) / (p.rx * p.rx), ny = (a.y - p.y) / (p.ry * p.ry); // outward normal of the ellipse
				const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
				let tx = -ny, ty = nx; // along the rim, whichever way heads toward the target
				if (tx * mx + ty * my < 0) { tx = -tx; ty = -ty; }
				const push = inPond(a.x, a.y, 1.1) ? 0.6 : 0; // step out if already on the water
				mx = tx + nx * push; my = ty + ny * push;
				const ml = Math.hypot(mx, my) || 1; mx /= ml; my /= ml;
			}
			a.dir = dirTo(a, mx, my);
			setAnim(a, 'Walk');
			a.x += mx * speed * dt; a.y += my * speed * dt;
			if (isSwimmer(a)) a.inWater = wading(a);
		} else {
			a.timer -= dt;
			if (a.task === 'sleep' && Math.random() < dt * 0.6) particles.push({ kind: 'z', x: a.x + 10, y: a.y - 26, vy: -9, vx: 4, life: 2.2 });
			if (a.task === 'eat' && Math.random() < dt * 0.8) particles.push({ kind: 'berry', x: a.x + rand(-8, 8), y: a.y - 20, vy: -14, vx: rand(-6, 6), life: 0.9 });
			if (a.task === 'bathe' && Math.random() < dt * 2.5) particles.push({ kind: 'drop', x: a.x + rand(-12, 12), y: a.y - rand(0, 10), vy: rand(-26, -12), vx: rand(-10, 10), life: 0.8 });
			if (a.timer <= 0) a.task = null;
		}
	}
	function dirTo(a, dx, dy) {
		const oct = ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8;
		return DIRS[oct];
	}
	function advance(a, dt) {
		const an = a.c.anims[a.anim];
		if (!an) return;
		a.t += dt * 60;
		while (a.t >= an.d[a.frame % an.d.length]) { a.t -= an.d[a.frame % an.d.length]; a.frame = (a.frame + 1) % an.frames; }
	}
	function drawSprite(a, alpha = 1) {
		const an = a.c.anims[a.anim];
		const im = sheet(a.c.dex, a.anim);
		if (!an || !im.complete || !im.naturalWidth) return;
		const row = an.rows > 1 ? a.dir : 0;
		const w = an.fw * SCALE, h = an.fh * SCALE;
		ctx.globalAlpha = alpha;
		if (a.inWater) {
			// only the top of the body shows above the water
			ctx.save(); ctx.beginPath(); ctx.rect(a.x - w / 2, a.y - h * 1.5, w, h * 1.5 - 6); ctx.clip(); // hide what's below the waterline
			ctx.drawImage(im, a.frame * an.fw, row * an.fh, an.fw, an.fh, Math.round(a.x - w / 2), Math.round(a.y - h / 2 - 8), w, h);
			ctx.restore();
			ctx.strokeStyle = night ? 'rgba(160,200,255,.5)' : 'rgba(255,255,255,.7)'; ctx.lineWidth = 2;
			ctx.beginPath(); ctx.ellipse(a.x, a.y - 2, 16, 5, 0, 0, Math.PI * 2); ctx.stroke();
		} else {
			ctx.drawImage(im, a.frame * an.fw, row * an.fh, an.fw, an.fh, Math.round(a.x - w / 2), Math.round(a.y - h / 2 - 8), w, h);
		}
		ctx.globalAlpha = 1;
	}
	function shadow(x, y, s = 1) { ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.beginPath(); ctx.ellipse(x, y, 13 * s, 4 * s, 0, 0, Math.PI * 2); ctx.fill(); }

	// ghosts: drift through the night, bobbing, half transparent
	function makeGhost(c) {
		const p = { x: rand(0, W), y: rand(horizon * 0.6, H - 40) };
		return { c, x: p.x, y: p.y, dir: 0, anim: 'Walk', t: 0, frame: 0, tx: p.x, ty: p.y, phase: rand(0, 6.3), wait: 0, alpha: 0 };
	}
	function stepGhost(g, dt) {
		g.phase += dt * 2;
		g.alpha = night ? Math.min(0.82, g.alpha + dt * 0.4) : Math.max(0, g.alpha - dt); // fade in at night, out at dawn
		const dx = g.tx - g.x, dy = g.ty - g.y, d = Math.hypot(dx, dy);
		if (d < 4) {
			if ((g.wait -= dt) <= 0) {
				const fp = Math.random() < 0.7 ? freeGroundPoint() : { x: rand(0, W), y: rand(horizon * 0.5, H - 40) };
				g.tx = fp.x; g.ty = fp.y - rand(10, 50); g.wait = rand(1, 4);
			}
			g.anim = g.c.anims.Idle ? 'Idle' : 'Walk';
		} else {
			g.anim = 'Walk'; g.dir = dirTo(g, dx, dy);
			g.x += dx / d * 22 * dt; g.y += dy / d * 22 * dt;
		}
	}

	// flyers: cross the sky now and then (day: Pidgey flocks, Butterfree, Hoppip; night: Zubat, Hoothoot)
	let nextFlyer = 3;
	function spawnFlyer() {
		const pool = data.cast.filter(c => c.role === (night ? 'night-flyer' : 'flyer'));
		if (!pool.length) return;
		const c = pick(pool), fromLeft = Math.random() < 0.5, y = rand(horizon * 0.15, horizon * 0.8);
		const n = c.name === 'Pidgey' ? Math.floor(rand(2, 5)) : 1;
		for (let i = 0; i < n; i++) {
			flyers.push({ c, x: fromLeft ? -40 - i * rand(30, 50) : W + 40 + i * rand(30, 50), y: y + rand(-18, 18), vx: (fromLeft ? 1 : -1) * rand(45, 70),
				dir: fromLeft ? 2 : 6, anim: 'Walk', t: rand(0, 20), frame: 0, bob: rand(0, 6.3) });
		}
	}

	// ---------- loop ----------
	function populate() {
		if (!data) return;
		const ground = data.cast.filter(c => ['ground', 'water', 'sleepy'].includes(c.role));
		const count = Math.max(6, Math.min(ground.length, Math.round(W / 95)));
		const chosen = [...ground].sort(() => Math.random() - 0.5).slice(0, count);
		if (!chosen.some(c => c.name === 'Pikachu')) chosen[0] = ground.find(c => c.name === 'Pikachu');
		actors = chosen.map(makeActor);
		ghosts = data.cast.filter(c => c.role === 'ghost').sort(() => Math.random() - 0.5).slice(0, Math.max(4, Math.round(W / 260))).map(makeGhost);
		flyers = []; particles = [];
	}
	function resize() {
		W = canvas.width = window.innerWidth; H = canvas.height = window.innerHeight;
		horizon = Math.round(H * 0.42);
		planLayout(); paintLandscape(); updateBlocked();
		if (data) { for (const a of actors) { a.x = Math.min(a.x, W - 20); a.y = Math.min(Math.max(a.y, horizon + 20), H - 10); a.task = null; } }
	}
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
			evictStuck();
			// the panels grew or shrank: move the pond and bushes into the visible space again
			const o = openAreas(), key = `${W}x${H}:${Math.round(o.left / 40)}:${Math.round(o.bottom / 60)}`;
			if (key !== layoutKey) { planLayout(); paintLandscape(); for (const a of actors) if (a.task === 'eat' || a.task === 'bathe') a.task = null; evictStuck(); }
		}
		for (const a of actors) { stepActor(a, dt); advance(a, dt); }
		for (const g of ghosts) { stepGhost(g, dt); advance(g, dt); }
		for (const f of flyers) { f.x += f.vx * dt; f.bob += dt * 4; advance(f, dt); }
		flyers = flyers.filter(f => f.x > -200 && f.x < W + 200);
		if ((nextFlyer -= dt) <= 0) { spawnFlyer(); nextFlyer = rand(night ? 10 : 5, night ? 20 : 12); }
		for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; if (p.kind === 'drop') p.vy += 70 * dt; p.life -= dt; }
		particles = particles.filter(p => p.life > 0);
		for (const c of layout.clouds) { c.x += c.v * dt; if (c.x > W + 120) c.x = -160; }
		for (const f of layout.flies) { f.x += f.vx * dt; f.y += f.vy * dt; if (Math.random() < dt * 0.5) { f.vx = rand(-10, 10); f.vy = rand(-8, 8); } f.x = (f.x + W) % W; if (f.y < horizon * 0.85 || f.y > H) f.vy *= -1; }
	}
	function draw(time) {
		ctx.imageSmoothingEnabled = false;
		ctx.drawImage(bg, 0, 0, bg.width * PIX, bg.height * PIX);
		// sky life
		if (night) {
			for (const s of layout.stars) { ctx.fillStyle = `rgba(255,255,230,${0.45 + 0.45 * Math.sin(time * 2 + s.p)})`; ctx.fillRect(s.x, s.y, s.s * 2, s.s * 2); }
			const mx = layout.moon.x, my = layout.moon.y, mr = Math.min(40, Math.max(24, W * 0.025));
			const glow = ctx.createRadialGradient(mx, my, mr * 0.8, mx, my, mr * 2.4);
			glow.addColorStop(0, 'rgba(255,248,200,.28)'); glow.addColorStop(1, 'rgba(255,248,200,0)');
			ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(mx, my, mr * 2.4, 0, 7); ctx.fill();
			ctx.fillStyle = '#fff7cf'; ctx.beginPath(); ctx.arc(mx, my, mr, 0, 7); ctx.fill();
			ctx.fillStyle = PAL.night.sky1; ctx.beginPath(); ctx.arc(mx + mr * 0.45, my - mr * 0.2, mr * 0.85, 0, 7); ctx.fill();
		} else {
			for (const c of layout.clouds) cloud(c.x, c.y, c.s);
		}
		// pond shimmer
		const p = layout.pond;
		ctx.fillStyle = night ? 'rgba(170,210,255,.35)' : 'rgba(255,255,255,.55)';
		for (let i = 0; i < 4; i++) {
			const ox = Math.sin(time * 0.8 + i * 1.7) * p.rx * 0.5, oy = (i - 1.5) * p.ry * 0.35;
			ctx.fillRect(Math.round(p.x + ox - 10), Math.round(p.y + oy), 20, 2);
		}
		// creatures, back to front
		const all = [...actors.map(a => ({ y: a.y, a, kind: 'g' })), ...ghosts.filter(g => g.alpha > 0.02).map(g => ({ y: g.y + 30, a: g, kind: 'ghost' }))].sort((m, n) => m.y - n.y);
		for (const it of all) {
			const a = it.a;
			if (it.kind === 'ghost') {
				const bob = Math.sin(a.phase) * 6;
				ctx.fillStyle = `rgba(160,110,255,${0.18 * a.alpha})`; ctx.beginPath(); ctx.ellipse(a.x, a.y + 34, 16, 5, 0, 0, 7); ctx.fill();
				const y0 = a.y; a.y = y0 + bob; drawSprite(a, a.alpha); a.y = y0;
			} else {
				if (!a.inWater) shadow(a.x, a.y + 8);
				drawSprite(a);
			}
		}
		for (const f of flyers) { const y0 = f.y; f.y += Math.sin(f.bob) * 5; drawSprite(f); f.y = y0; }
		for (const q of particles) {
			ctx.globalAlpha = Math.max(0, Math.min(1, q.life));
			if (q.kind === 'z') { ctx.fillStyle = night ? '#cfe0ff' : '#5c6e9a'; ctx.font = 'bold 14px "Pixelify Sans", monospace'; ctx.fillText('z', q.x, q.y); }
			else if (q.kind === 'berry') { ctx.fillStyle = '#e0483e'; ctx.fillRect(q.x, q.y, 4, 4); }
			else { ctx.fillStyle = night ? '#9cc4ff' : '#e9f8ff'; ctx.fillRect(q.x, q.y, 3, 3); }
		}
		ctx.globalAlpha = 1;
		if (night) for (const f of layout.flies) { const a = 0.35 + 0.65 * Math.max(0, Math.sin(time * 2.2 + f.p)); ctx.fillStyle = `rgba(214,255,120,${a})`; ctx.fillRect(f.x, f.y, 3, 3); ctx.fillStyle = `rgba(214,255,120,${a * 0.2})`; ctx.fillRect(f.x - 3, f.y - 3, 9, 9); }
	}
	function cloud(x, y, s) {
		ctx.fillStyle = 'rgba(255,255,255,.92)';
		const u = 8 * s;
		for (const [dx, dy, w, h] of [[0, 2, 9, 3], [2, 0, 5, 2], [1, 1, 7, 2], [6, 1, 3, 2]]) ctx.fillRect(Math.round(x + dx * u), Math.round(y + dy * u), Math.round(w * u), Math.round(h * u));
	}

	// ---------- public ----------
	window.Scene = {
		setNight(v) {
			night = !!v;
			if (!W) return;
			paintLandscape();
			for (const a of actors) a.task = null; // everyone reconsiders: time for bed / time to get up
			flyers = [];
			if (reduceMotion) draw(0);
		},
		setPaused(v) { paused = !!v; },
		_debug: () => ({ actors, layout, wading }), // for testing
	};

	window.addEventListener('resize', () => { clearTimeout(resize.t); resize.t = setTimeout(resize, 150); });
	window.addEventListener('scroll', () => { clearTimeout(updateBlocked.t); updateBlocked.t = setTimeout(updateBlocked, 120); }, { passive: true });
	resize();
	fetch(BASE + 'scene.json?v=__BUILD__').then(r => r.json()).then(d => {
		data = d;
		data.cast.forEach(c => Object.keys(c.anims).forEach(a => sheet(c.dex, a)));
		updateBlocked();
		populate();
		if (reduceMotion) {
			// still picture: everyone resting where they are
			for (const a of actors) { a.task = night ? 'sleep' : 'idle'; setAnim(a, night ? 'Sleep' : 'Idle'); }
			setTimeout(() => draw(0), 600);
		} else requestAnimationFrame(frame);
	});
})();
