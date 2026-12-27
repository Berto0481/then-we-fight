// And Then We Fight: the smoke behind a card set's logo on its badge (badges-art.js). A small WebGL shader paints
// glowing wisps that pour out from the logo's edges into a dark sky, in five colors taken from the logo
// (tcg/badge-palettes.json, made by tcg-data/badge_palettes.py), then a glow pass, stardust and sparkles.
// Each set is painted once per visit (one at a time, in the background) and kept as an image.
'use strict';
const SMOKE = { SIZE: 512, cache: {}, queue: [], busy: false, pal: null, gl: null,
	DEFAULT: ['#14d6c8', '#2ee86c', '#a24cf0', '#ffb22e', '#ff3ea5'] };
SMOKE.FS = `precision highp float;
uniform vec2 res; uniform vec3 c0,c1,c2,c3,c4; uniform float seed, time;
float h3(vec3 p){p=fract(p*.3183099+vec3(.1,.2,.3)+seed*.013);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float n3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
 return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*n3(p);p=p*2.03+vec3(1.7,9.2,3.1);a*=.5;}return v;}
void main(){
 vec2 uv=(gl_FragCoord.xy-res*.5)/res.y*2.; uv.y=-uv.y;
 // the logo: a wide shape in the middle; smoke pours out from its edge
 vec2 L=vec2(.74,.3); float e=length(uv/L); float th=atan(uv.y,uv.x); vec2 dir=vec2(cos(th),sin(th));
 float rr=log(max(e,.05));
 // curl: warp the angle and the distance with slow noise, so strands bend and swirl as they go out
 vec3 q=vec3(dir*1.2, rr*.9-time*.045);
 float wa=fbm(q*1.3+vec3(0,0,seed))-.5, wb=fbm(q*1.6+vec3(4.1,2.2,seed))-.5;
 float th2=th+wa*1.6*(.4+rr), rr2=rr+wb*.35;
 vec2 d2=vec2(cos(th2),sin(th2));
 // strands: fine across, long along the outward direction (ridges of the noise)
 float f1=fbm(vec3(d2*4.,rr2*1.3-seed-time*.11));
 float f2=fbm(vec3(d2*7.,rr2*2.1+seed-time*.17));
 float fil=pow(1.-abs(f1*2.-1.),9.)*1.1+pow(1.-abs(f2*2.-1.),14.)*.8;
 float haze=smoothstep(.45,.8,fbm(vec3(d2*2.2,rr2*.8-time*.06)));
 // strongest at the logo's edge, fading outward; a bit thinner straight up and down
 float out1=max(e-.82,0.);
 float dens=smoothstep(.6,.95,e)*exp(-out1*2.4)*(.3+.7*pow(abs(dir.x),.7));
 float sm=(fil*1.3+haze*.22)*dens;
 // colors by side: left teal/green, right gold/pink, under purple
 float t=th2+wa;
 float w0=pow(max(0.,-cos(t+.5)),2.), w1=pow(max(0.,-cos(t-.6)),2.), w2=pow(max(0.,sin(t)),2.5), w3=pow(max(0.,cos(t+.8)),2.), w4=pow(max(0.,cos(t-.4)),2.);
 vec3 col=(c0*w0+c1*w1+c2*w2+c3*w3+c4*w4)/(w0+w1+w2+w3+w4+1e-3);
 col=mix(col,vec3(1.,.95,.85),fil*.22);
 // the light behind the logo
 float core=exp(-pow(max(e-.2,0.),2.)*3.4);
 vec3 base=vec3(.012,.012,.03)+vec3(.035,.03,.07)*exp(-length(uv)*1.4);
 vec3 c=base+col*sm*2.6+mix(c3,vec3(1.,.92,.7),.5)*core*.8;
 c=1.-exp(-c*1.45);
 float l=dot(c,vec3(.299,.587,.114)); c=mix(vec3(l),c,2.1);
 float vig=smoothstep(1.08,.55,length(uv));
 gl_FragColor=vec4(clamp(c*mix(.55,1.,vig),0.,1.),1.);
}`;
SMOKE.palettes = () => SMOKE.pal || (SMOKE.pal = fetch(`tcg/badge-palettes.json?v=${typeof TCG !== 'undefined' ? TCG.V : 1}`).then(r => r.ok ? r.json() : {}).catch(() => ({})));
SMOKE.setup = () => {
	if (SMOKE.gl !== null) return SMOKE.gl;
	try {
		const cv = document.createElement('canvas'); cv.width = cv.height = SMOKE.SIZE;
		const gl = cv.getContext('webgl', { preserveDrawingBuffer: true, antialias: false });
		if (!gl) return (SMOKE.gl = false);
		const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
		const pr = gl.createProgram();
		gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0,1);}'));
		gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, SMOKE.FS)); gl.linkProgram(pr); gl.useProgram(pr);
		const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
		const l = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0);
		gl.uniform2f(gl.getUniformLocation(pr, 'res'), SMOKE.SIZE, SMOKE.SIZE);
		SMOKE.u = n => gl.getUniformLocation(pr, n);
		SMOKE.cv = cv;
		return (SMOKE.gl = gl);
	} catch (e) { console.warn('smoke', e); return (SMOKE.gl = false); }
};
const smokeRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
// on trial (one set first): the logo's own colors only, softer in the grid, and moving in the big view
SMOKE.TRIAL = new Set(['me6']);
SMOKE.palOf = (sid, pals) => {
	const p = pals[sid] || SMOKE.DEFAULT;
	if (!SMOKE.TRIAL.has(sid)) return p;
	const dk = h => (typeof BART !== 'undefined' ? BART.lerp(h, '#000000', .4) : h);
	return [p[0], dk(p[0]), p[1], dk(p[1]), p[2] || p[0]];
};
SMOKE.seedOf = sid => { let seed = 0; for (const c of String(sid)) seed = (seed * 31 + c.charCodeAt(0)) % 997; return seed; };
// the shader's picture for one moment
SMOKE.shade = (sid, pal, time = 0) => {
	const gl = SMOKE.setup(); if (!gl) return false;
	gl.uniform1f(SMOKE.u('seed'), (SMOKE.seedOf(sid) % 97) / 7);
	gl.uniform1f(SMOKE.u('time'), time);
	pal.slice(0, 5).forEach((h, i) => gl.uniform3f(SMOKE.u('c' + i), ...smokeRgb(h)));
	gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
	return true;
};
// stardust and sparkles for a set (drawn once, kept); twinkle: 0..1 phase for the sparkles' brightness
SMOKE.dust = (sid, N, twinkle) => {
	const o = document.createElement('canvas'); o.width = o.height = N; const g = o.getContext('2d');
	let k = SMOKE.seedOf(sid) * 1000 + 7; const r = () => (k = (k * 16807) % 2147483647) / 2147483647;
	for (let i = 0; i < 220; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * N * .49, x = N / 2 + Math.cos(a) * d, y = N / 2 + Math.sin(a) * d, s = (r() * 1.4 + .3) * N / 620;
		g.fillStyle = `rgba(255,${200 + r() * 55 | 0},${140 + r() * 100 | 0},${.25 + r() * .6})`; g.beginPath(); g.arc(x, y, s, 0, 7); g.fill(); }
	const sparks = [];
	for (let i = 0; i < 12; i++) { const a = r() * 6.283, d = (.2 + r() * .28) * N; sparks.push([N / 2 + Math.cos(a) * d, N / 2 + Math.sin(a) * d, (3 + r() * 6) * N / 620, r() * 6.283]); }
	return { canvas: o, sparks };
};
SMOKE.sparkle = (g, [x, y, s], a) => {
	g.globalAlpha = a;
	const gr = g.createRadialGradient(x, y, 0, x, y, s * 2.2); gr.addColorStop(0, 'rgba(255,240,200,.55)'); gr.addColorStop(1, 'rgba(255,240,200,0)');
	g.fillStyle = gr; g.beginPath(); g.arc(x, y, s * 2.2, 0, 7); g.fill();
	g.fillStyle = '#fff6dc'; g.beginPath(); g.moveTo(x, y - s * 1.6); g.quadraticCurveTo(x, y, x + s * 1.6, y); g.quadraticCurveTo(x, y, x, y + s * 1.6); g.quadraticCurveTo(x, y, x - s * 1.6, y); g.quadraticCurveTo(x, y, x, y - s * 1.6); g.fill();
	g.globalAlpha = 1;
};
// the shader's picture + its glow + dust onto a 2D canvas. soft: the trial look for grids (70% on true black)
SMOKE.compose = (g, N, sid, dust, soft, t = 0) => {
	g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
	g.fillStyle = '#000'; g.fillRect(0, 0, N, N);
	g.globalAlpha = soft ? .72 : 1; g.drawImage(SMOKE.cv, 0, 0, N, N);
	g.globalCompositeOperation = 'lighter';
	for (const [k, a] of [[10, .45], [28, .35]]) {
		const t2 = SMOKE['_t' + k] || (SMOKE['_t' + k] = document.createElement('canvas')); t2.width = t2.height = Math.max(4, Math.round(N / k));
		const tg = t2.getContext('2d'); tg.imageSmoothingQuality = 'high'; tg.drawImage(SMOKE.cv, 0, 0, t2.width, t2.height);
		g.globalAlpha = a * (soft ? .72 : 1); g.imageSmoothingQuality = 'high'; g.drawImage(t2, 0, 0, N, N);
	}
	g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
	if (soft) { g.globalCompositeOperation = 'multiply'; const gr = g.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2); gr.addColorStop(0, '#fff'); gr.addColorStop(.65, '#ddd'); gr.addColorStop(1, '#333'); g.fillStyle = gr; g.fillRect(0, 0, N, N); g.globalCompositeOperation = 'source-over'; }
	g.drawImage(dust.canvas, 0, 0, N, N);
	for (const sp of dust.sparks) SMOKE.sparkle(g, [sp[0] * N / dust.canvas.width, sp[1] * N / dust.canvas.width, sp[2] * N / dust.canvas.width], .55 + .45 * Math.sin(t * .9 + sp[3]));
};
// paint one set's background → an image (data URL), or null without WebGL
SMOKE.paint = (sid, pal) => {
	if (!SMOKE.shade(sid, pal, 0)) return null;
	const N = SMOKE.SIZE, o = document.createElement('canvas'); o.width = o.height = N;
	SMOKE.compose(o.getContext('2d'), N, sid, SMOKE.dust(sid, N), SMOKE.TRIAL.has(sid), Math.PI / 2);
	return o.toDataURL('image/jpeg', .9);
};
// the big view: the smoke keeps pouring out of the logo, slowly (stops when the view closes or the tab is hidden;
// still for anyone who asks for less motion)
SMOKE.live = async (canvas, sid) => {
	const pals = await SMOKE.palettes(), pal = SMOKE.palOf(sid, pals), N = canvas.width, g = canvas.getContext('2d'), dust = SMOKE.dust(sid, SMOKE.SIZE);
	const still = matchMedia('(prefers-reduced-motion: reduce)').matches, t0 = performance.now() - 20000;
	let last = 0;
	const frame = now => {
		if (!canvas.isConnected) return;
		if (!document.hidden && now - last > 40) {
			last = now;
			const t = still ? 0 : (now - t0) / 1000;
			if (!SMOKE.shade(sid, pal, t)) return;
			SMOKE.compose(g, N, sid, dust, false, t);
		}
		if (!still) requestAnimationFrame(frame);
	};
	requestAnimationFrame(frame);
};
// the background for a set: now if it's ready, else painted soon (then every badge showing it is updated)
SMOKE.get = sid => {
	if (SMOKE.cache[sid]) return SMOKE.cache[sid];
	if (!SMOKE.queue.includes(sid)) SMOKE.queue.push(sid);
	SMOKE.run();
	return '';
};
SMOKE.run = async () => {
	if (SMOKE.busy) return;
	SMOKE.busy = true;
	try {
		const pals = await SMOKE.palettes();
		while (SMOKE.queue.length) {
			const sid = SMOKE.queue.shift();
			if (SMOKE.cache[sid]) continue;
			const url = SMOKE.paint(sid, SMOKE.palOf(sid, pals));
			if (!url) { SMOKE.queue.length = 0; break; }
			SMOKE.cache[sid] = url;
			document.querySelectorAll(`image[data-smoke="${CSS.escape(sid)}"]`).forEach(im => im.setAttribute('href', url));
			await new Promise(r => setTimeout(r, 0)); // let the page breathe between sets
		}
	} finally { SMOKE.busy = false; }
};
