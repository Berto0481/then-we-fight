// Pack-opening light, drawn on the graphics chip (WebGL2): sparkles and light beams.
// - Sparkles: thousands of glowing particles: soft dots, four-point star glints and streaks that stretch along their
//   motion, with white-hot centres and a wide faint halo (a cheap bloom). Same calls as the older 2D sparkles
//   (TCG.fx in tcg-open.js), which stay as the fallback where WebGL2 isn't available.
// - Beams: rays of light turning behind a hit (gold, rainbow, or the chase card's shifting colours), with a glowing
//   core and a horizontal lens streak; they fade in and out smoothly.
// It watches its own speed: if frames get slow (an older phone), it spawns fewer particles.
TCG.gl = (() => {
	let support = null;
	const ok = () => {
		if (support !== null) return support;
		try { const c = document.createElement('canvas'); support = !!c.getContext('webgl2'); } catch { support = false; }
		return support;
	};
	const hex = h => { const n = parseInt(h.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
	const prog = (g, vs, fs) => {
		const mk = (t, src) => { const s = g.createShader(t); g.shaderSource(s, src); g.compileShader(s); if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(s)); return s; };
		const p = g.createProgram(); g.attachShader(p, mk(g.VERTEX_SHADER, vs)); g.attachShader(p, mk(g.FRAGMENT_SHADER, fs)); g.linkProgram(p);
		if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error(g.getProgramInfoLog(p));
		return p;
	};
	// ---- particles
	const PVS = `#version 300 es
	layout(location=0) in vec2 corner;
	layout(location=1) in vec4 posSize;   // x, y, size, rotation
	layout(location=2) in vec4 colA;      // r, g, b, alpha
	layout(location=3) in vec4 velKind;   // vx, vy, kind, heat
	uniform vec2 view;
	out vec2 uv; out vec4 col; out float kind; out float heat; out float stretch;
	void main() {
		vec2 v = velKind.xy; float sp = length(v);
		float k = velKind.z; kind = k; heat = velKind.w; col = colA;
		vec2 c = corner;
		float s = posSize.z;
		vec2 dir = vec2(cos(posSize.w), sin(posSize.w));
		stretch = 1.0;
		if (k > 1.5 && k < 2.5) { // a streak: long along its motion
			dir = sp > 1.0 ? v / sp : vec2(1.0, 0.0);
			stretch = 1.0 + min(sp * 0.035, 7.0);
			c.x *= stretch;
		}
		vec2 p = posSize.xy + (dir * c.x + vec2(-dir.y, dir.x) * c.y) * s * 0.5;
		uv = corner;
		gl_Position = vec4(p / view * 2.0 - 1.0, 0.0, 1.0); gl_Position.y = -gl_Position.y;
	}`;
	const PFS = `#version 300 es
	precision mediump float;
	in vec2 uv; in vec4 col; in float kind; in float heat; in float stretch;
	out vec4 o;
	void main() {
		vec2 q = uv;
		float d2 = dot(q, q);
		float glow;
		if (kind > 2.5) { // a scrap of foil wrapper, tumbling: heat holds how much it faces us (-1..1)
			float f = heat, y = q.y / max(abs(f), 0.12);
			float m = step(abs(q.x), 0.9) * step(abs(y), 0.55);
			vec3 c = col.rgb * (0.5 + 0.55 * abs(f)) + vec3(pow(abs(f), 12.0)) * 0.9;
			float a = m * col.a;
			o = vec4(c * a, a);
			return;
		}
		if (kind > 1.5) { // streak: soft along, sharp across
			float a = q.x, b = q.y;
			glow = exp(-b * b * 18.0) * smoothstep(1.0, 0.2, abs(a));
		} else {
			float core = exp(-d2 * 26.0), halo = exp(-d2 * 4.5) * 0.35;
			glow = core + halo;
			if (kind > 0.5) { // a four-point glint
				float rx = exp(-abs(q.y) * 70.0) * exp(-abs(q.x) * 2.6), ry = exp(-abs(q.x) * 70.0) * exp(-abs(q.y) * 2.6);
				glow += (rx + ry) * 0.9;
			}
		}
		float hot = clamp(glow * glow * heat, 0.0, 1.0);
		vec3 c = mix(col.rgb, vec3(1.0), hot);
		float a = clamp(glow, 0.0, 1.0) * col.a;
		o = vec4(c * a, a * 0.85); // premultiplied: adds light and a little body (it shows on the light sky too)
	}`;
	// ---- beams
	const BVS = `#version 300 es
	layout(location=0) in vec2 corner; out vec2 px; uniform vec2 view;
	void main() { px = (corner * 0.5 + 0.5) * view; px.y = view.y - px.y; gl_Position = vec4(corner, 0.0, 1.0); }`;
	const BFS = `#version 300 es
	precision highp float;
	in vec2 px; out vec4 o;
	uniform vec2 center; uniform float t, power, mode, scale, cone, coneDir, coreAmt;
	float h(float n) { return fract(sin(n) * 43758.5453); }
	float n1(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h(i), h(i + 1.0), f); }
	vec3 hue(float x) { return clamp(abs(fract(x + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); }
	void main() {
		vec2 d = (px - center) / scale;
		float r = length(d), a = atan(d.y, d.x);
		// two layers of rays turning opposite ways, with noise so they shimmer
		float A = a / 6.2831853 + 0.5;
		float r1 = smoothstep(0.45, 0.95, n1(A * 30.0 + t * 0.35) * 0.65 + n1(A * 9.0 - t * 0.2) * 0.35);
		float r2 = pow(n1(A * 52.0 - t * 0.6 + 7.0), 7.0);
		float rays = (r1 * 1.5 + r2 * 1.1) * smoothstep(0.02, 0.3, r) * (exp(-r * 0.7) + 0.15 * exp(-r * 0.25));
		if (cone > 0.0) { float da = abs(mod(a - coneDir + 3.14159265, 6.2831853) - 3.14159265); rays *= smoothstep(cone, cone * 0.4, da); }
		float core = exp(-r * r * 14.0) * 0.9 + exp(-r * 3.2) * 0.25;
		float streak = exp(-abs(d.y) * 38.0) * exp(-abs(d.x) * 1.3) * 0.75; // a lens streak across
		float pulse = 0.85 + 0.15 * sin(t * 3.0);
		vec3 c;
		if (mode < 0.5) c = mix(vec3(1.0, 0.78, 0.28), vec3(1.0, 0.95, 0.75), r1); // gold
		else if (mode < 1.5) c = mix(hue(A * 2.0 + t * 0.06), vec3(1.0), 0.08); // rainbow
		else c = mix(hue(A * 3.0 + t * 0.35), vec3(1.0), 0.05); // the chase card: colours running round
		float L = (rays * pulse + core + streak) * power;
		L -= core * power * (1.0 - coreAmt);
		vec3 col = c * L + vec3(1.0) * core * core * power * 0.6 * coreAmt;
		o = vec4(col, clamp(L * 0.7, 0.0, 1.0));
	}`;

	const make = root => {
		// beams sit behind the cards (inserted before the stage); sparkles above them
		const bc = document.createElement('canvas'); bc.className = 'tcgglbeam';
		const stage = root.querySelector('.tcgstage'); root.insertBefore(bc, stage);
		const cv = document.createElement('canvas'); cv.className = 'tcgfxc tcgglfx'; root.appendChild(cv);
		const g = cv.getContext('webgl2', { premultipliedAlpha: true, antialias: false, alpha: true });
		const gb = bc.getContext('webgl2', { premultipliedAlpha: true, antialias: false, alpha: true });
		if (!g || !gb) { bc.remove(); cv.remove(); return null; }
		let W = 0, H = 0, dpr = 1;
		const fit = () => { const r = root.getBoundingClientRect(); dpr = Math.min(1.5, window.devicePixelRatio || 1); W = r.width; H = r.height; for (const c of [cv, bc]) { c.width = Math.max(1, W * dpr); c.height = Math.max(1, H * dpr); } };
		fit();
		const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null; if (ro) ro.observe(root);
		// particles program
		const P = prog(g, PVS, PFS), uView = g.getUniformLocation(P, 'view');
		const quad = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
		const vao = g.createVertexArray(); g.bindVertexArray(vao);
		const qb = g.createBuffer(); g.bindBuffer(g.ARRAY_BUFFER, qb); g.bufferData(g.ARRAY_BUFFER, quad, g.STATIC_DRAW);
		g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
		const MAX = 7000, STRIDE = 12, inst = new Float32Array(MAX * STRIDE);
		const ib = g.createBuffer(); g.bindBuffer(g.ARRAY_BUFFER, ib); g.bufferData(g.ARRAY_BUFFER, inst.byteLength, g.DYNAMIC_DRAW);
		[[1, 0], [2, 4], [3, 8]].forEach(([loc, off]) => { g.enableVertexAttribArray(loc); g.vertexAttribPointer(loc, 4, g.FLOAT, false, STRIDE * 4, off * 4); g.vertexAttribDivisor(loc, 1); });
		g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
		// beams program
		const B = prog(gb, BVS, BFS), bU = n => gb.getUniformLocation(B, n);
		const bu = { view: bU('view'), center: bU('center'), t: bU('t'), power: bU('power'), mode: bU('mode'), scale: bU('scale'), cone: bU('cone'), coneDir: bU('coneDir'), core: bU('coreAmt') };
		const bvao = gb.createVertexArray(); gb.bindVertexArray(bvao);
		const bqb = gb.createBuffer(); gb.bindBuffer(gb.ARRAY_BUFFER, bqb); gb.bufferData(gb.ARRAY_BUFFER, quad, gb.STATIC_DRAW);
		gb.enableVertexAttribArray(0); gb.vertexAttribPointer(0, 2, gb.FLOAT, false, 0, 0);
		gb.enable(gb.BLEND); gb.blendFunc(gb.ONE, gb.ONE_MINUS_SRC_ALPHA);
		// warm up both programs now (compiling on first use would stall the first burst)
		g.useProgram(P); g.bindVertexArray(vao); g.uniform2f(uView, cv.width, cv.height); g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, 4, 0);
		gb.useProgram(B); gb.bindVertexArray(bvao); gb.uniform1f(bu.power, 0); gb.drawArrays(gb.TRIANGLE_STRIP, 0, 4); gb.clear(gb.COLOR_BUFFER_BIT);
		const beam = { power: 0, target: 0, x: 0, y: 0, mode: 0, scale: 300, cone: 0, dir: -Math.PI / 2, core: 1 };

		let ps = [], raf = 0, last = 0, T = 0, quality = 1, slow = 0, frames = 0;
		const R = (a, b) => a + Math.random() * (b - a);
		const n = k => Math.max(1, Math.round(k * quality * 1.6)); // more than the old sparkles, scaled by speed
		const frame = now => {
			const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now; T += dt;
			// keep an eye on the speed
			if (dt > 0.026) slow++; if (++frames % 40 === 0) { if (slow > 14 && quality > 0.35) quality *= 0.7; slow = 0; }
			// particles
			let m = 0, keep = 0;
			for (let i = 0; i < ps.length; i++) { // (in place: no new array every frame)
				const p = ps[i];
				p.age += dt; if (p.age > p.life) continue;
				ps[keep++] = p; if (p.age < 0) continue;
				const k = Math.pow(p.drag, dt * 60);
				if (p.swirl) { // embers circling a point, drifting up
					const dx = p.x - p.cx, dy = p.y - p.cy, r = Math.hypot(dx, dy) || 1;
					p.vx += (-dy / r * p.swirl - dx / r * 40) * dt; p.vy += (dx / r * p.swirl - dy / r * 40) * dt - 30 * dt;
				}
				if (p.warp) { const dx = p.x - p.cx, dy = p.y - p.cy, r = Math.hypot(dx, dy) || 1; p.vx += dx / r * p.warp * dt; p.vy += dy / r * p.warp * dt; }
				if (p.flut) p.vx += Math.sin(p.age * p.flut + p.ph) * 220 * dt; // scraps flutter side to side
				p.vx *= k; p.vy = p.vy * k + p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
				if (p.kind === 3) { p.flip += p.vf * dt; p.heat = Math.cos(p.flip); }
				const u = p.age / p.life, fadeIn = Math.min(1, p.age / 0.05), fadeOut = u > 0.55 ? 1 - (u - 0.55) / 0.45 : 1;
				const tw = p.tw ? 0.5 + 0.5 * Math.sin(p.age * p.tw + p.ph) : 1;
				const pop = p.pop ? Math.sin(Math.min(1, u * 1.15) * Math.PI) : 1 - u * 0.5;
				if (m < MAX) {
					const o = m * STRIDE;
					inst[o] = p.x * dpr; inst[o + 1] = p.y * dpr; inst[o + 2] = p.size * pop * dpr; inst[o + 3] = p.rot;
					inst[o + 4] = p.c[0]; inst[o + 5] = p.c[1]; inst[o + 6] = p.c[2]; inst[o + 7] = Math.max(0, fadeIn * fadeOut * tw * p.a);
					inst[o + 8] = p.vx * dpr; inst[o + 9] = p.vy * dpr; inst[o + 10] = p.kind; inst[o + 11] = p.heat;
					m++;
				}
			}
			ps.length = keep;
			g.viewport(0, 0, cv.width, cv.height); g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT);
			if (m) {
				g.useProgram(P); g.bindVertexArray(vao); g.uniform2f(uView, cv.width, cv.height);
				g.bindBuffer(g.ARRAY_BUFFER, ib); g.bufferSubData(g.ARRAY_BUFFER, 0, inst, 0, m * STRIDE);
				g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, 4, m);
			}
			// beams
			beam.power += (beam.target - beam.power) * Math.min(1, dt * 4.5);
			gb.viewport(0, 0, bc.width, bc.height); gb.clearColor(0, 0, 0, 0); gb.clear(gb.COLOR_BUFFER_BIT);
			if (beam.power > 0.01) {
				gb.useProgram(B); gb.bindVertexArray(bvao);
				gb.uniform2f(bu.view, bc.width, bc.height); gb.uniform2f(bu.center, beam.x * dpr, beam.y * dpr);
				gb.uniform1f(bu.t, T); gb.uniform1f(bu.power, beam.power); gb.uniform1f(bu.mode, beam.mode); gb.uniform1f(bu.scale, beam.scale * dpr);
				gb.uniform1f(bu.cone, beam.cone); gb.uniform1f(bu.coneDir, beam.dir); gb.uniform1f(bu.core, beam.core);
				gb.drawArrays(gb.TRIANGLE_STRIP, 0, 4);
			}
			raf = (ps.length || beam.power > 0.01 || beam.target > 0) ? requestAnimationFrame(frame) : 0;
			if (!raf) last = 0;
		};
		const go = () => { if (!raf) raf = requestAnimationFrame(frame); };
		const add = p => { ps.push({ age: 0, rot: 0, vr: 0, drag: 0.985, grav: 0, a: 1, tw: 0, ph: Math.random() * 6, kind: 0, heat: 1.6, ...p }); };
		const col = colors => hex(colors[Math.floor(Math.random() * colors.length)]);
		const api = {
			gl: true,
			count: () => ps.filter(p => p.kind !== 3).length, // (sparkles only, not scraps of wrapper)
			// a fountain out of the cut: streaks and glints up and outwards, falling back
			fountain(x, y, w, k, colors) {
				for (let i = 0, N = n(k); i < N; i++) {
					const a = R(-Math.PI * 0.88, -Math.PI * 0.12), sp = R(280, 820), r = Math.random(), kind = r < 0.4 ? 2 : r < 0.7 ? 1 : 0;
					add({ x: x + R(-w / 2, w / 2), y, vx: Math.cos(a) * sp * 0.75, vy: Math.sin(a) * sp, grav: R(700, 950), drag: R(0.975, 0.99), life: R(0.9, 1.9),
						size: kind === 1 ? R(36, 76) : kind === 2 ? R(8, 13) : R(12, 22), c: col(colors), kind, vr: R(-3, 3), tw: kind === 1 ? R(14, 26) : 0, age: -R(0, 0.12) });
				}
				go();
			},
			// motes rising off the pack while you cut a pack with a hit
			motes(x, y, w, k, colors) {
				for (let i = 0, N = n(k); i < N; i++) add({ x: x + R(0, w), y: y + R(-6, 10), vx: R(-25, 25), vy: R(-170, -70), grav: -20, drag: 0.99, life: R(0.8, 1.6), size: R(10, 24), c: col(colors), kind: Math.random() < 0.3 ? 1 : 0, tw: R(8, 16) });
				go();
			},
			// embers circling the pack (a big hit inside)
			embers(rect, k, colors) {
				const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
				for (let i = 0, N = n(k); i < N; i++) {
					const a = R(0, Math.PI * 2), rr = R(0.55, 0.85) * Math.max(rect.w, rect.h) * 0.7;
					add({ x: cx + Math.cos(a) * rr, y: cy + Math.sin(a) * rr, cx, cy, vx: 0, vy: 0, swirl: R(160, 300) * (Math.random() < 0.85 ? 1 : -1), drag: 0.97, life: R(1.2, 2.2), size: R(6, 11), c: col(colors), kind: 2, heat: 2.2, a: 0.9 });
				}
				go();
			},
			// a burst all round the card, and glints popping at its edges
			reveal(rect, k, glints, colors) {
				const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
				for (let i = 0, N = n(k); i < N; i++) {
					const a = R(0, Math.PI * 2), sp = R(200, 760), r = Math.random(), kind = r < 0.45 ? 2 : r < 0.75 ? 1 : 0;
					add({ x: cx + Math.cos(a) * rect.w * 0.22, y: cy + Math.sin(a) * rect.h * 0.22, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, grav: 160, drag: R(0.94, 0.972), life: R(0.8, 1.8),
						size: kind === 1 ? R(40, 86) : kind === 2 ? R(8, 14) : R(12, 24), c: col(colors), kind, vr: R(-2, 2), tw: kind === 1 ? R(12, 22) : 0 });
				}
				for (let i = 0, N = n(glints); i < N; i++) {
					const edge = Math.random() < 0.5, x = edge ? rect.x + (Math.random() < 0.5 ? 0 : rect.w) + R(-14, 14) : rect.x + R(0, rect.w), y = edge ? rect.y + R(0, rect.h) : rect.y + (Math.random() < 0.5 ? 0 : rect.h) + R(-14, 14);
					add({ x, y, vx: 0, vy: 0, life: R(0.5, 0.9), size: R(50, 100), c: col(colors), kind: 1, pop: true, vr: R(-1, 1), age: -R(0, 1.4) });
				}
				// a ring of light rushing out
				for (let i = 0, N = n(60); i < N; i++) { const a = (i / N) * Math.PI * 2 + R(-0.05, 0.05), sp = R(900, 1200); add({ x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, drag: 0.93, life: R(0.35, 0.55), size: R(8, 12), c: [1, 1, 1], kind: 2, heat: 3 }); }
				go();
			},
			// scraps of the wrapper flying off a tear (x0..x1 along y)
			scraps(x0, x1, y, k, colors) {
				for (let i = 0, N = n(k); i < N; i++) {
					const a = R(-Math.PI * 0.95, -Math.PI * 0.05), sp = R(150, 520);
					add({ x: R(x0, x1), y: y + R(-4, 4), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, grav: R(500, 800), drag: R(0.955, 0.975), life: R(0.9, 1.6),
						size: R(9, 20), c: col(colors), kind: 3, flip: R(0, 6), vf: R(8, 20) * (Math.random() < 0.5 ? -1 : 1), rot: R(0, 6), vr: R(-9, 9), flut: R(6, 12), heat: 1 });
				}
				go();
			},
			// a star warp: streaks rushing out of a point, speeding up
			warp(x, y, k, colors) {
				for (let i = 0, N = n(k); i < N; i++) {
					const a = R(0, Math.PI * 2), r0 = R(6, 60);
					add({ x: x + Math.cos(a) * r0, y: y + Math.sin(a) * r0, cx: x, cy: y, vx: Math.cos(a) * R(60, 160), vy: Math.sin(a) * R(60, 160), warp: R(1400, 2600), drag: 1, life: R(0.6, 1.1), size: R(5, 9), c: col(colors), kind: 2, heat: 2.5, a: R(0.6, 1) });
				}
				go();
			},
			// move the beams into another layer (the god pack's screen) and back
			mountBeams(parent, before) { if (parent) parent.insertBefore(bc, before || null); else root.insertBefore(bc, root.querySelector('.tcgstage')); fit(); },
			// glitter falling from the top of the screen (god packs)
			rain(k, colors) {
				for (let i = 0, N = n(k); i < N; i++) { const star = Math.random() < 0.35; add({ x: R(0, W), y: R(-30, -5), vx: R(-25, 25), vy: R(60, 170), grav: R(10, 40), drag: 0.996, life: R(3, 5.5), size: star ? R(18, 38) : R(7, 14), c: col(colors), kind: star ? 1 : 0, vr: R(-1.5, 1.5), tw: R(5, 12), a: 0.85 }); }
				go();
			},
			// light beams: power 0 turns them off (they fade). mode: 0 gold, 1 rainbow, 2 chase. cone: a spread in radians
			// pointing `dir` (beams out of a pack's cut), or 0 for all the way round
			// (anything left out keeps its last value, so beams(0.8) just changes the strength)
			beams(power, x, y, mode, size, cone, dir, core) {
				beam.target = power; if (x != null) { beam.x = x; beam.y = y; }
				if (mode != null) beam.mode = mode; if (size != null) beam.scale = size; if (cone != null) beam.cone = cone; if (dir != null) beam.dir = dir; if (core != null) beam.core = core;
				if (power > 0 && beam.power < 0.02) beam.power = 0.02;
				go();
			},
			beamTarget: () => beam.target,
			beamsFlash(p) { beam.power = Math.max(beam.power, p); go(); },
			destroy() { cancelAnimationFrame(raf); if (ro) ro.disconnect(); cv.remove(); bc.remove(); ps = []; },
		};
		return api;
	};
	return { ok, make };
})();

(() => {
	if (typeof document === 'undefined') return;
	const css = document.createElement('style');
	css.textContent = `
.tcgglbeam { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.tcgopen.glb .tcgpile::before { display: none; } /* the drawn rays replace the old ones */
.tcgopen.glb .tcgbeams { display: none !important; }
.tcggodcine .tcgglbeam { z-index: 1; mix-blend-mode: screen; }
.tcgopen.godon .tcgglfx { z-index: 45; }
`;
	document.head.appendChild(css);
})();
