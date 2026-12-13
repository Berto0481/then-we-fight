// Pet sprites with real animations (PMD SpriteCollab, the meadow's art): walking, idling, eating, sleeping,
// hopping, attacking… Only the pet screen and the home screen's partner use them, for every Pokémon/form that has
// them (pet-sprites/, published to Cloudflare Pages like the 3D sprites); everything else keeps the game sprites.
//   await PMDPET.ready()          the list of who has them (once)
//   PMDPET.has(s, shiny)          this Pokémon has them
//   await PMDPET.make(s, shiny)   a player: { el (canvas), play(name, { once, dir, then, speed }), has(name), length(name), stop() }
'use strict';
const PMDPET = { list: null, loading: null, meta: {}, imgs: {} };
PMDPET.BASE = 'https://atwf-pet.pages.dev/';
PMDPET.ready = () => PMDPET.loading || (PMDPET.loading = fetch(PMDPET.BASE + 'index.json').then(r => r.ok ? r.json() : {}).catch(() => ({})).then(j => (PMDPET.list = j)));
PMDPET.has = (s, shiny) => { const e = PMDPET.list && PMDPET.list[s]; return !!e && (!shiny || e === 2); };
// facings: 0 down, 2 right, 6 left (the sheets only keep the ones the pet uses)
PMDPET.DIR = { down: 0, right: 2, left: 6 };
PMDPET.FOOT = 4; // the feet sit this many pixels below a frame's centre (as in the meadow)
const pmdLoad = (map, key, make) => map[key] || (map[key] = make().catch(e => { delete map[key]; throw e; }));
PMDPET.make = async (s, shiny) => {
	const file = s + (shiny && PMDPET.has(s, true) ? '-shiny' : '');
	const meta = await pmdLoad(PMDPET.meta, s, () => fetch(`${PMDPET.BASE}${s}.json`).then(r => { if (!r.ok) throw new Error('no sprite'); return r.json(); }));
	const im = await pmdLoad(PMDPET.imgs, file, () => new Promise((ok, no) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = no; i.src = `${PMDPET.BASE}${file}.png`; }));
	const A = meta.a;
	// one canvas big enough for every animation, each frame drawn centred on the same point
	const W = Math.max(...Object.values(A).map(a => a.fw)), H = Math.max(...Object.values(A).map(a => a.fh));
	const el = document.createElement('canvas');
	el.width = W; el.height = H;
	el.className = 'pmdmon';
	const ctx = el.getContext('2d');
	ctx.imageSmoothingEnabled = false;
	const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
	const p = { el, W, H, A, anim: 'Idle', dir: 0, frame: 0, t: 0, once: false, then: null, alive: true, speed: 1 };
	p.has = name => !!A[name];
	p.play = (name, o = {}) => {
		name = A[name] ? name : 'Idle';
		if (p.anim === name && !o.once && !p.once && (o.dir === undefined || o.dir === p.dir)) return;
		p.anim = name; p.frame = 0; p.t = 0; p.once = !!o.once; p.then = o.then || null;
		if (o.dir !== undefined) p.dir = o.dir;
		p.speed = o.speed || 1;
		draw();
	};
	p.length = name => { const a = A[name]; return a ? a.d.reduce((x, y) => x + y, 0) / 60 * 1000 : 0; };
	const draw = () => {
		const a = A[p.anim];
		ctx.clearRect(0, 0, W, H);
		if (!a) return;
		const row = Math.max(0, a.r.indexOf(p.dir));
		ctx.drawImage(im, (p.frame % a.f) * a.fw, a.y + row * a.fh, a.fw, a.fh, Math.round((W - a.fw) / 2), Math.round((H - a.fh) / 2), a.fw, a.fh);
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
				if (p.frame >= a.f) {
					if (p.once) { const then = p.then; p.once = false; p.then = null; p.frame = a.f - 1; if (then) then(); else p.play('Idle'); break; }
					p.frame = 0;
				}
			}
		}
		draw();
		requestAnimationFrame(tick);
	};
	draw();
	requestAnimationFrame(tick);
	p.stop = () => { p.alive = false; };
	// where the feet are, as a share of the canvas height from the bottom (to stand it on the ground)
	p.footFromBottom = (H / 2 - PMDPET.FOOT) / H;
	return p;
};
