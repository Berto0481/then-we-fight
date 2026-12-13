// Pet sprites with real animations (PMD SpriteCollab, the meadow's art): walking, idling, eating, sleeping,
// hopping, attacking… Only the pet screen and the home screen's partner use them, and only for Pokémon listed in
// pet/index.json (pet-sprites/build.py); everything else keeps the game sprites.
//   PMDPET.ready()            loads the list (once)
//   PMDPET.has(s, shiny)      this Pokémon has them
//   PMDPET.make(s, shiny)     a player: { el (canvas), play(name, { once, dir, then }), dir, has(name), stop() }
'use strict';
const PMDPET = { list: null, loading: null, imgs: {} };
PMDPET.V = '__BUILD__';
PMDPET.ready = () => PMDPET.loading || (PMDPET.loading = fetch(`pet/index.json?v=${PMDPET.V}`).then(r => r.ok ? r.json() : {}).catch(() => ({})).then(j => (PMDPET.list = j)));
PMDPET.has = (s, shiny) => { const e = PMDPET.list && PMDPET.list[s]; return !!e && (!shiny || e.shiny); };
PMDPET.sheet = (folder, name) => {
	const k = folder + '/' + name;
	if (!PMDPET.imgs[k]) { const im = new Image(); im.src = `pet/${k}.png?v=${PMDPET.V}`; PMDPET.imgs[k] = im; }
	return PMDPET.imgs[k];
};
// PMD sheet rows by facing: 0 down, 1 down-right, 2 right, 3 up-right, 4 up, 5 up-left, 6 left, 7 down-left
PMDPET.DIR = { down: 0, right: 2, left: 6, up: 4 };
PMDPET.FOOT = 4; // the feet sit this many pixels below a frame's centre (as in the meadow)
PMDPET.make = (s, shiny) => {
	const e = PMDPET.list[s], folder = s + (shiny && e.shiny ? '-shiny' : '');
	const A = e.anims;
	// one canvas big enough for every animation, each frame drawn centred on the same point
	const W = Math.max(...Object.values(A).map(a => a.fw)), H = Math.max(...Object.values(A).map(a => a.fh));
	const el = document.createElement('canvas');
	el.width = W; el.height = H;
	el.className = 'pmdmon';
	const ctx = el.getContext('2d');
	ctx.imageSmoothingEnabled = false;
	Object.keys(A).forEach(n => PMDPET.sheet(folder, n)); // load them all up front
	const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
	const p = { el, W, H, anim: 'Idle', dir: 0, frame: 0, t: 0, once: false, then: null, alive: true, speed: 1 };
	p.has = name => !!A[name];
	p.pick = (...names) => names.find(n => A[n]) || 'Idle';
	p.play = (name, o = {}) => {
		name = A[name] ? name : 'Idle';
		if (p.anim === name && !o.once && !p.once && o.dir === undefined) return;
		p.anim = name; p.frame = 0; p.t = 0; p.once = !!o.once; p.then = o.then || null;
		if (o.dir !== undefined) p.dir = o.dir;
		p.speed = o.speed || 1;
		draw();
	};
	p.length = name => { const a = A[name]; return a ? a.d.reduce((x, y) => x + y, 0) / 60 * 1000 : 0; };
	const draw = () => {
		const a = A[p.anim], im = PMDPET.sheet(folder, p.anim);
		ctx.clearRect(0, 0, W, H);
		if (!a || !im.complete || !im.naturalWidth) return;
		const row = a.rows > 1 ? Math.min(p.dir, a.rows - 1) : 0;
		ctx.drawImage(im, (p.frame % a.frames) * a.fw, row * a.fh, a.fw, a.fh, Math.round((W - a.fw) / 2), Math.round((H - a.fh) / 2), a.fw, a.fh);
	};
	let last = 0;
	const tick = now => {
		if (!p.alive) return;
		if (!el.isConnected && last) { p.alive = false; return; } // removed from the page: stop
		const dt = last ? Math.min(0.1, (now - last) / 1000) : 0; last = now;
		const a = A[p.anim];
		if (a && !reduce) {
			p.t += dt * 60 * p.speed;
			while (p.t >= a.d[p.frame % a.d.length]) {
				p.t -= a.d[p.frame % a.d.length];
				p.frame++;
				if (p.frame >= a.frames) {
					if (p.once) { const then = p.then; p.once = false; p.then = null; p.frame = a.frames - 1; if (then) then(); else p.play('Idle'); break; }
					p.frame = 0;
				}
			}
		}
		draw();
		requestAnimationFrame(tick);
	};
	requestAnimationFrame(tick);
	p.stop = () => { p.alive = false; };
	// where the feet are, as a share of the canvas height from the bottom (to stand it on the ground)
	p.footFromBottom = (H / 2 - PMDPET.FOOT) / H;
	return p;
};
