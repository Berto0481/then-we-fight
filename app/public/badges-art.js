// And Then We Fight: badge art. Every badge is drawn here as SVG from a small spec, so it stays sharp at any size:
// a metal body with real bevels (each facet is lit by the angle it faces, so turning the badge moves the light),
// a recessed rim, an enamel center with a gloss, a raised emblem and, for some, a ribbon with a banner.
//   BART.svg(spec, { size, layer, light, locked })  the badge as an SVG string
//   spec = { shape, metal, enamel, emblem, ribbon, banner, parts, img, imgs, laurel, rays }
//   layer: 'all' (default), or for the 3D viewer 'back' (the silhouette, for thickness), 'body', 'emblem', 'front'
// Shading uses data-a (each facet's angle) so the viewer can relight it as you tilt it: BART.relight(svgEl, angle).
'use strict';
const BART = { n: 0 };

// ---------- colors ----------
// metals: dark → light (6 stops); a facet's shade is picked along this by how much it faces the light
BART.METALS = {
	bronze: ['#3b1f0c', '#6e3d1c', '#a5622f', '#d18a52', '#f3c396', '#fff0dc'],
	silver: ['#2b323c', '#5a6573', '#96a2b1', '#c8d1dc', '#eef3f9', '#ffffff'],
	gold: ['#4a2f05', '#8a5d0e', '#c8921f', '#ebbd4c', '#fde08a', '#fff8dc'],
	platinum: ['#2f3a44', '#64727f', '#a8b8c4', '#d7e3ea', '#f3f8fb', '#ffffff'],
	crystal: ['#0c3448', '#1c6886', '#45a5c6', '#8dd7ee', '#d2f3ff', '#ffffff'],
	obsidian: ['#050508', '#121219', '#252533', '#41415a', '#6e6e8c', '#b9b9d6'],
	rose: ['#45181f', '#83343f', '#c05d70', '#e690a2', '#fac6d1', '#fff0f3'],
	copper: ['#3a160a', '#73301a', '#ad5430', '#d98055', '#f5b791', '#ffe7d8'],
	prism: null, // rainbow: the hue follows the facet's angle
};
// enamels: [deep, mid, light]
BART.ENAMELS = {
	green: ['#0f4a2a', '#1f8a52', '#5cc98c'], blue: ['#0d2366', '#1f45b0', '#5f86e8'], red: ['#5c0d18', '#a81e30', '#e2566a'],
	purple: ['#2a0f52', '#5a26a8', '#9a6ae6'], teal: ['#073f45', '#11808a', '#4ec3c9'], navy: ['#08143d', '#16307a', '#3d63c4'],
	crimson: ['#4a0612', '#8f1428', '#d0405a'], orange: ['#5a2304', '#b5520e', '#f29a4a'], yellow: ['#5a4200', '#c09200', '#f5d34a'],
	pink: ['#5a0f3a', '#b02c78', '#ee7ab8'], black: ['#050507', '#181820', '#3a3a4c'], cream: ['#c9bea4', '#efe7d2', '#fffaf0'],
	sky: ['#0b3a5c', '#1d78b5', '#6cc0ef'], maroon: ['#3a0610', '#6e1022', '#a83a52'], slate: ['#1c2733', '#3c5064', '#7590ab'],
	violet: ['#33104f', '#6f2ba0', '#b277e0'], lime: ['#2f4a06', '#5f9410', '#a6d94a'], white: ['#9aa6b4', '#e6ebf2', '#ffffff'],
};
BART.lerp = (a, b, t) => {
	const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
	const x = p(a), y = p(b);
	return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
};
// the shade of a facet facing angle a (radians, screen coordinates) with the light coming from angle L
BART.shade = (metal, a, L, depth = 1) => {
	const b = Math.cos(a - L);                    // 1 facing the light, -1 facing away
	let t = (b + 1) / 2;
	t = Math.pow(t, 1.15) * depth + (1 - depth) * 0.5;
	if (metal === 'prism') {
		const hue = ((a * 180 / Math.PI) + 360 + 200) % 360;
		return `hsl(${hue.toFixed(0)},72%,${(28 + t * 52).toFixed(0)}%)`;
	}
	const m = BART.METALS[metal] || BART.METALS.silver, x = t * (m.length - 1), i = Math.min(m.length - 2, Math.floor(x));
	return BART.lerp(m[i], m[i + 1], x - i);
};
BART.LIGHT = -2.35; // from the upper left

// ---------- shapes: outlines as points around (0, 0), about 96 across the radius ----------
BART.R = 96;
const pt = (a, r) => [Math.cos(a) * r, Math.sin(a) * r];
BART.SHAPES = {
	circle: R => Array.from({ length: 72 }, (_, i) => pt(i / 72 * Math.PI * 2, R)),
	scallop: R => Array.from({ length: 120 }, (_, i) => { const a = i / 120 * Math.PI * 2; return pt(a, R * (0.93 + 0.07 * Math.cos(a * 12))); }),
	hex: R => Array.from({ length: 6 }, (_, i) => pt(i / 6 * Math.PI * 2 - Math.PI / 2, R * 1.02)),
	oct: R => Array.from({ length: 8 }, (_, i) => pt((i + 0.5) / 8 * Math.PI * 2, R)),
	diamond: R => [[0, -R * 1.08], [R * 0.86, 0], [0, R * 1.08], [-R * 0.86, 0]],
	star8: R => Array.from({ length: 16 }, (_, i) => pt(i / 16 * Math.PI * 2 - Math.PI / 2, i % 2 ? R * 0.74 : R * 1.04)),
	star6: R => Array.from({ length: 12 }, (_, i) => pt(i / 12 * Math.PI * 2 - Math.PI / 2, i % 2 ? R * 0.7 : R * 1.04)),
	star5: R => Array.from({ length: 10 }, (_, i) => pt(i / 10 * Math.PI * 2 - Math.PI / 2, i % 2 ? R * 0.58 : R * 1.06)),
	sun: R => Array.from({ length: 32 }, (_, i) => pt(i / 32 * Math.PI * 2 - Math.PI / 2, i % 2 ? R * 0.84 : R * 1.02)),
	shield: R => {
		const pts = [], seg = (p0, p1, p2, n) => { for (let i = 0; i < n; i++) { const t = i / n; pts.push([(1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0], (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1]]); } };
		seg([0, -R * 0.98], [R * 0.45, -R * 0.82], [R * 0.86, -R * 0.9], 10);
		seg([R * 0.86, -R * 0.9], [R * 0.92, R * 0.25], [0, R * 1.06], 18);
		seg([0, R * 1.06], [-R * 0.92, R * 0.25], [-R * 0.86, -R * 0.9], 18);
		seg([-R * 0.86, -R * 0.9], [-R * 0.45, -R * 0.82], [0, -R * 0.98], 10);
		return pts;
	},
	crest: R => { // a shield with a notched top
		const s = BART.SHAPES.shield(R).filter(p => p[1] > -R * 0.8);
		return [[-R * 0.9, -R * 0.92], [-R * 0.42, -R * 0.72], [0, -R * 1.0], [R * 0.42, -R * 0.72], [R * 0.9, -R * 0.92], ...s.filter(p => p[0] > 0).sort((a, b) => a[1] - b[1]), ...s.filter(p => p[0] <= 0).sort((a, b) => b[1] - a[1])];
	},
};
const P = p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;
const scale = (pts, k, dy = 0) => pts.map(p => [p[0] * k, p[1] * k + dy]);
const poly = pts => pts.map(P).join(' ');
const pathOf = pts => 'M' + pts.map(P).join('L') + 'Z';

// a bevel ring between an outline and a smaller copy: one quad per edge, lit by which way it faces
BART.bevel = (outer, inner, metal, invert, depth = 1) => {
	let s = '';
	for (let i = 0; i < outer.length; i++) {
		const j = (i + 1) % outer.length, a = outer[i], b = outer[j];
		let ang = Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.PI / 2; // outward normal (points go clockwise on screen)
		if (invert) ang += Math.PI;
		s += `<polygon data-a="${ang.toFixed(3)}" data-m="${metal}" data-d="${depth}" points="${P(a)} ${P(b)} ${P(inner[j])} ${P(inner[i])}" fill="${BART.shade(metal, ang, BART.LIGHT, depth)}" stroke="${BART.shade(metal, ang, BART.LIGHT, depth)}" stroke-width=".6"/>`;
	}
	return s;
};

// ---------- emblems: drawn in a box about ±38 ----------
// each is { d } (filled, even-odd), { s } (stroked lines), or a function (spec, ids) returning parts
BART.EMBLEMS = {
	bolt: { d: 'M8,-38 L-20,4 L-2,4 L-10,38 L22,-8 L3,-8 L12,-38Z' },
	wind: { s: 'M-30,-12 C-18,-28 6,-28 10,-14 C13,-4 3,2 -4,-3 M-34,8 C-10,-1 18,-1 32,10 M-20,26 C-2,20 16,22 28,28', w: 7 },
	target: { d: 'M0,-36 A36,36 0 1,0 0.1,-36Z M0,-26 A26,26 0 1,1 -0.1,-26Z M0,-18 A18,18 0 1,0 0.1,-18Z M0,-9 A9,9 0 1,1 -0.1,-9Z' },
	hammer: { d: 'M-30,-30 L6,-30 L14,-22 L14,-8 L6,0 L-30,0 L-34,-6 L-34,-24Z M-6,0 L4,0 L10,36 L-2,38Z' },
	swords: { d: (() => { const sw = [[0,-40],[5,-32],[5,14],[14,14],[14,19],[4,19],[4,30],[7,33],[0,40],[-7,33],[-4,30],[-4,19],[-14,19],[-14,14],[-5,14],[-5,-32]]; return [0.72, -0.72].map(a => 'M' + sw.map(([x, y]) => `${(x * Math.cos(a) - y * Math.sin(a)).toFixed(1)},${(x * Math.sin(a) + y * Math.cos(a)).toFixed(1)}`).join('L') + 'Z').join(' '); })(), rule: 'nonzero' },
	flame: { d: 'M2,-38 C12,-20 30,-12 28,10 C26,28 14,38 0,38 C-16,38 -28,26 -28,10 C-28,-4 -18,-12 -14,-22 C-10,-10 -6,-6 -2,-6 C-6,-18 -4,-28 2,-38Z M0,8 C6,14 10,18 10,24 C10,30 5,33 0,33 C-6,33 -10,29 -10,23 C-10,17 -4,14 0,8Z' },
	twin: { d: 'M-12,-20 A20,20 0 1,0 -11.9,-20Z M-12,-12 A12,12 0 1,1 -12.1,-12Z M12,-20 A20,20 0 1,0 12.1,-20Z M12,-12 A12,12 0 1,1 11.9,-12Z' },
	shieldcheck: { d: 'M0,-38 L30,-28 L28,4 C26,22 14,32 0,38 C-14,32 -26,22 -28,4 L-30,-28Z M-14,-2 L-20,4 L-4,20 L22,-10 L16,-16 L-4,8Z' },
	mountain: { d: 'M-38,30 L-12,-14 L-4,-2 L8,-22 L38,30Z M8,-22 L8,-40 L24,-34 L10,-30 L10,-22Z' },
	trophy: { d: 'M-20,-32 L20,-32 L18,-4 C16,8 8,14 0,14 C-8,14 -16,8 -18,-4Z M-20,-28 C-34,-28 -34,-6 -16,-2 L-16,-7 C-27,-10 -27,-23 -20,-23Z M20,-28 C34,-28 34,-6 16,-2 L16,-7 C27,-10 27,-23 20,-23Z M-4,14 L4,14 L4,24 L-4,24Z M-14,24 L14,24 L16,34 L-16,34Z' },
	ticket: { d: 'M-34,-18 L34,-18 L34,-6 A6,6 0 0,0 34,6 L34,18 L-34,18 L-34,6 A6,6 0 0,0 -34,-6Z M14,-14 L16,-14 L16,14 L14,14Z' },
	crown: { d: 'M-34,-16 L-18,0 L0,-30 L18,0 L34,-16 L28,24 L-28,24Z M-28,28 L28,28 L28,36 L-28,36Z' },
	pennant: { d: 'M-26,-36 L-20,-36 L-20,38 L-26,38Z M-20,-34 L34,-18 L-20,-2Z' },
	clash: { d: 'M-38,-6 L-14,-6 L-14,-18 L4,0 L-14,18 L-14,6 L-38,6Z M38,-6 L14,-6 L14,-18 L-4,0 L14,18 L14,6 L38,6Z' },
	versus: { text: 'VS' },
	split: { d: 'M0,-36 A36,36 0 0,0 0,36 L6,8 L-6,-8Z M14,-20 L4,0 L14,0 L2,26 L28,-6 L16,-6 L24,-20Z' },
	gem: { d: 'M-22,-26 L22,-26 L36,-8 L0,36 L-36,-8Z M-22,-26 L-12,-8 L12,-8 L22,-26 L12,-8 L0,36 L-12,-8Z' },
	comeback: { s: 'M-22,30 L-22,-6 C-22,-28 18,-28 18,-6 L18,6', w: 8, extra: 'M6,2 L18,20 L30,2Z' },
	pack: { d: 'M-22,-36 L-17,-32 L-12,-36 L-7,-32 L-2,-36 L3,-32 L8,-36 L13,-32 L18,-36 L22,-32 L22,32 L18,36 L13,32 L8,36 L3,32 L-2,36 L-7,32 L-12,36 L-17,32 L-22,36Z M-10,-4 A10,10 0 1,0 -9.9,-4 Z' },
	cards: { d: 'M-34,-20 L-6,-30 L8,14 L-20,24Z M-14,-26 L14,-34 L22,12 L-6,20Z M4,-30 L32,-28 L28,20 L0,18Z' },
	burst: { d: Array.from({ length: 16 }, (_, i) => { const a = i / 16 * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 14 : 38; return `${i ? 'L' : 'M'}${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`; }).join('') + 'Z' },
	swap: { s: 'M-28,-6 C-28,-26 20,-30 26,-10 M28,6 C28,26 -20,30 -26,10', w: 7, extra: 'M18,-22 L32,-8 L16,-2Z M-18,22 L-32,8 L-16,2Z' },
	binder: { d: 'M-36,-26 C-24,-32 -10,-30 -2,-22 L-2,30 C-10,24 -24,22 -36,28Z M36,-26 C24,-32 10,-30 2,-22 L2,30 C10,24 24,22 36,28Z' },
	heart: { d: 'M0,34 C-30,14 -38,-4 -34,-18 C-30,-32 -10,-36 0,-20 C10,-36 30,-32 34,-18 C38,-4 30,14 0,34Z' },
	hearts: { d: 'M-8,30 C-30,16 -34,2 -30,-8 C-26,-18 -14,-20 -8,-10 C-2,-20 10,-18 14,-8 C18,2 14,16 -8,30Z M20,-8 C8,-16 6,-24 8,-30 C10,-36 17,-37 20,-31 C23,-37 30,-36 32,-30 C34,-24 32,-16 20,-8Z' },
	star: { d: Array.from({ length: 10 }, (_, i) => { const a = i / 10 * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 16 : 38; return `${i ? 'L' : 'M'}${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`; }).join('') + 'Z' },
	people: { d: 'M0,-30 A9,9 0 1,0 0.1,-30Z M-14,0 C-14,-12 14,-12 14,0 L14,6 L-14,6Z M-26,-16 A7,7 0 1,0 -25.9,-16Z M-38,8 C-38,-2 -16,-4 -16,6 L-16,12 L-38,12Z M26,-16 A7,7 0 1,0 26.1,-16Z M16,6 C16,-4 38,-2 38,8 L38,12 L16,12Z M-30,20 L30,20 L30,28 L-30,28Z' },
	snow: { s: 'M0,-36 L0,36 M-31,-18 L31,18 M-31,18 L31,-18 M-8,-30 L0,-22 L8,-30 M-8,30 L0,22 L8,30', w: 5 },
	number: { text: '' },
	modes: null, // drawn from parts (see below)
	symbol: null, // a set's own symbol image
};

// ---------- the badge ----------
// layer 'all' draws everything; the 3D viewer stacks 'back' (thickness), 'body', 'emblem' and 'front' (banner) apart
BART.svg = (spec, o = {}) => {
	const id = 'b' + (++BART.n), L = o.light ?? BART.LIGHT, R = BART.R, layer = o.layer || 'all';
	const shape = BART.SHAPES[spec.shape] || BART.SHAPES.circle, metal = spec.metal || 'silver';
	const out = shape(R), rim = scale(out, 0.87), groove = scale(out, 0.83), face = scale(out, 0.78);
	const en = BART.ENAMELS[spec.enamel] || BART.ENAMELS.blue, er = spec.enR || 0.56;
	const enShape = spec.enShape ? BART.SHAPES[spec.enShape](R * er) : BART.SHAPES.circle(R * er);
	const emMetal = spec.emMetal || (metal === 'gold' || metal === 'prism' ? 'gold' : metal === 'obsidian' ? 'gold' : 'gold');
	const has = l => layer === 'all' || layer === l;
	const h = spec.ribbon || spec.banner ? 262 : 236, vb = `-125 -118 250 ${h}`;
	let s = `<svg class="bart${o.locked ? ' locked' : ''}" viewBox="${vb}" width="${o.size || 120}" height="${((o.size || 120) * h / 250).toFixed(0)}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">`;
	s += `<defs>
		<linearGradient id="${id}f" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${BART.shade(metal, -2.35, L, 0.7)}"/><stop offset=".55" stop-color="${BART.shade(metal, 0.4, L, 0.55)}"/><stop offset="1" stop-color="${BART.shade(metal, 0.8, L, 0.75)}"/></linearGradient>
		<radialGradient id="${id}e" cx=".38" cy=".32" r=".85"><stop offset="0" stop-color="${en[2]}"/><stop offset=".55" stop-color="${en[1]}"/><stop offset="1" stop-color="${en[0]}"/></radialGradient>
		<linearGradient id="${id}m" x1="0" y1="0" x2=".9" y2="1"><stop offset="0" stop-color="${BART.METALS[emMetal][5]}"/><stop offset=".25" stop-color="${BART.METALS[emMetal][4]}"/><stop offset=".6" stop-color="${BART.METALS[emMetal][3]}"/><stop offset="1" stop-color="${BART.METALS[emMetal][1]}"/></linearGradient>
		<linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
		<clipPath id="${id}c"><path d="${pathOf(enShape)}"/></clipPath>
		<clipPath id="${id}b"><path d="${pathOf(out)}"/></clipPath>
	</defs>`;
	// thickness: the silhouette in the darkest metal (the viewer stacks a few of these behind the badge)
	if (layer === 'back') return s + `<path d="${pathOf(out)}" fill="${BART.shade(metal, 1, L, 1)}" stroke="${BART.METALS[metal] ? BART.METALS[metal][0] : '#222'}" stroke-width="2"/></svg>`;
	if (has('body')) {
		// ribbon tails behind
		if (spec.ribbon) {
			const r = BART.ENAMELS[spec.ribbon] || BART.ENAMELS.red;
			s += `<path d="M-46,40 L-70,128 L-50,118 L-38,136 L-14,56Z" fill="${r[1]}"/><path d="M-46,40 L-58,84 L-34,92 L-14,56Z" fill="${r[2]}" opacity=".35"/>
				<path d="M46,40 L70,128 L50,118 L38,136 L14,56Z" fill="${r[0]}"/><path d="M46,40 L58,84 L34,92 L14,56Z" fill="${r[1]}" opacity=".5"/>`;
		}
		if (spec.rays) s += Array.from({ length: 24 }, (_, i) => { const a = i / 24 * Math.PI * 2, b = a + 0.06; return `<polygon points="0,0 ${P(pt(a - 0.06, 112))} ${P(pt(b, 112))}" fill="${BART.METALS.gold[4]}" opacity="${i % 2 ? .25 : .5}"/>`; }).join('');
		if (spec.laurel) s += BART.laurel(spec.laurel, id);
		// edge, bevel, rim, groove, face
		s += `<path d="${pathOf(scale(out, 1.03))}" fill="${BART.METALS[metal] ? BART.METALS[metal][0] : '#222'}"/>`;
		s += BART.bevel(out, rim, metal, false);
		s += BART.bevel(rim, groove, metal, true, 0.8);
		s += `<path d="${pathOf(groove)}" fill="url(#${id}f)"/>`;
		s += BART.bevel(groove, face, metal, false, 0.6);
		s += `<path d="${pathOf(face)}" fill="url(#${id}f)"/>`;
		// a fine engraved ring on the face
		s += `<path d="${pathOf(scale(out, 0.7))}" fill="none" stroke="${BART.shade(metal, 1, L, 1)}" stroke-opacity=".45" stroke-width="1.2" stroke-dasharray="2 3"/>`;
		// engraved lettering around the face, on the bigger pictures
		if ((o.size || 120) >= 150 && spec.engrave && !spec.rivets && ['circle', 'scallop', 'sun', 'oct', 'star8', 'star6'].includes(spec.shape)) {
			const r = R * 0.735, t = `\u2605 AND THEN WE FIGHT! \u2605 ${String(spec.engrave).toUpperCase()} `;
			s += `<path id="${id}t" d="M0,${r} A${r},${r} 0 1,1 0.1,${r}" fill="none"/>
				<text font-size="8.2" font-weight="800" letter-spacing="1.6" font-family="system-ui, sans-serif" fill="${BART.shade(metal, 1, L, 1)}" fill-opacity=".8"><textPath href="#${id}t" startOffset="50%" text-anchor="middle">${BART.esc(t)}</textPath></text>
				<text font-size="8.2" font-weight="800" letter-spacing="1.6" font-family="system-ui, sans-serif" fill="#fff" fill-opacity=".35" transform="translate(-.5 -.6)"><textPath href="#${id}t" startOffset="50%" text-anchor="middle">${BART.esc(t)}</textPath></text>`;
		}
		// guilloché: fine radial engraving on the face, and a few glints
		s += `<g clip-path="url(#${id}b)" opacity=".28">${Array.from({ length: 90 }, (_, i) => { const a = i / 90 * Math.PI * 2; return `<line x1="${(Math.cos(a) * R * er * 1.16).toFixed(1)}" y1="${(Math.sin(a) * R * er * 1.16).toFixed(1)}" x2="${(Math.cos(a) * R * 0.8).toFixed(1)}" y2="${(Math.sin(a) * R * 0.8).toFixed(1)}" stroke="${i % 2 ? BART.shade(metal, 0.8, L) : BART.shade(metal, -2.35, L)}" stroke-width=".7"/>`; }).join('')}</g>`;
		s += `<g fill="#fff">${[[-0.62, -0.58, 5], [0.7, 0.42, 3.4], [-0.2, -0.9, 3]].map(([x, y, r]) => `<path d="M${x * R},${y * R - r * 2} L${x * R + r * .45},${y * R - r * .45} L${x * R + r * 2},${y * R} L${x * R + r * .45},${y * R + r * .45} L${x * R},${y * R + r * 2} L${x * R - r * .45},${y * R + r * .45} L${x * R - r * 2},${y * R} L${x * R - r * .45},${y * R - r * .45}Z" class="bartglint"/>`).join('')}</g>`;
		// the enamel well: a recessed lip, the enamel, a gloss
		const lip = enShape.map(p => [p[0] * 1.1, p[1] * 1.1]);
		s += BART.bevel(lip, enShape, metal, true, 0.9);
		s += `<path d="${pathOf(enShape)}" fill="url(#${id}e)"/>`;
		if (spec.img && spec.logo) { s += BART.smoke(spec, id, enShape, R * er); BART.logoPalette(spec.img); }
		else if (spec.img) s += `<g clip-path="url(#${id}c)"><path d="${pathOf(enShape)}" fill="${BART.ENAMELS.cream[2]}"/><image href="${BART.esc(spec.img)}" x="${-R * er * 0.72}" y="${-R * er * 0.72}" width="${R * er * 1.44}" height="${R * er * 1.44}" preserveAspectRatio="xMidYMid meet"/></g>`;
		if (spec.imgs) s += `<g clip-path="url(#${id}c)">${spec.imgs.slice(0, 3).map((u, i) => { const p = [[-24, -12], [24, -12], [0, 26]][i]; return `<circle cx="${p[0]}" cy="${p[1]}" r="20" fill="${BART.ENAMELS.cream[2]}" opacity=".95"/><image href="${BART.esc(u)}" x="${p[0] - 15}" y="${p[1] - 15}" width="30" height="30" preserveAspectRatio="xMidYMid meet"/>`; }).join('')}</g>`;
		s += `<g clip-path="url(#${id}c)"><ellipse cx="-12" cy="${-R * er * 0.62}" rx="${R * er * 0.95}" ry="${R * er * 0.5}" fill="url(#${id}g)" opacity="${spec.logo ? .22 : .55}"/>
			${spec.logo ? '' : `<path d="M${-R * er},${R * er * 0.15} Q0,${R * er * 0.45} ${R * er},${R * er * 0.05}" stroke="#fff" stroke-opacity=".12" stroke-width="6" fill="none"/>`}</g>`;
		// rivets on the face for the larger shapes
		if (spec.rivets) s += Array.from({ length: spec.rivets }, (_, i) => { const a = i / spec.rivets * Math.PI * 2 - Math.PI / 2, p = pt(a, R * 0.69); return `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3.2" fill="${BART.shade(metal, 1, L)}"/><circle cx="${(p[0] - .9).toFixed(1)}" cy="${(p[1] - .9).toFixed(1)}" r="1.9" fill="${BART.shade(metal, -2.35, L)}"/>`; }).join('');
	}
	if (has('emblem')) s += BART.emblem(spec, id, emMetal);
	if (has('front') && spec.banner !== undefined && spec.banner !== null) s += BART.banner(spec, id);
	if (has('body') || layer === 'all') s += `<g class="bartsheen" clip-path="url(#${id}b)"><rect x="-200" y="-110" width="70" height="230" fill="#fff" opacity=".0" transform="skewX(-20)"/></g>`;
	return s + '</svg>';
};
BART.esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// a set's logo on smoke, like a pack's art: a dark sky, three drifting smokes in the logo's own colors (read from the
// logo once it loads; teal, violet and gold until then), embers, a warm light behind the logo and a shadow under it.
// Every set gets its own smoke (seeded by its logo).
BART.SMOKE_DEFAULT = ['#3fb6c4', '#9b5de5', '#f2a93b'];
BART.pal = {};
BART.smoke = (spec, id, enShape, r) => {
	let seed = 0; for (const c of String(spec.img)) seed = (seed * 31 + c.charCodeAt(0)) % 997;
	const pal = BART.pal[spec.img] || BART.SMOKE_DEFAULT, rnd = (k => () => (k = (k * 16807) % 2147483647) / 2147483647)(seed + 11);
	const mat = (hex, a, b) => { const [x, y, z] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255); return `0 0 0 0 ${x.toFixed(3)}  0 0 0 0 ${y.toFixed(3)}  0 0 0 0 ${z.toFixed(3)}  ${a} 0 0 0 ${b}`; };
	const layer = (k, c, type, f1, f2, a, b, blur) => `<filter id="${id}s${k}" x="0" y="0" width="100%" height="100%"><feTurbulence type="${type}" baseFrequency="${f1} ${f2}" numOctaves="${type === 'turbulence' ? 2 : 4}" seed="${seed + k * 31}"/><feColorMatrix class="bsmk${c}" type="matrix" values="${mat(pal[c], a, b)}"/><feGaussianBlur stdDeviation="${blur}"/></filter>`;
	const embers = Array.from({ length: 26 }, () => { const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * r * 0.95, sz = 0.4 + rnd() * 1.3; return `<circle cx="${(Math.cos(a) * d).toFixed(1)}" cy="${(Math.sin(a) * d).toFixed(1)}" r="${sz.toFixed(2)}" fill="${rnd() < 0.7 ? '#ffd27a' : '#fff'}" opacity="${(0.35 + rnd() * 0.6).toFixed(2)}"/>`; }).join('');
	return `<defs>
		<radialGradient id="${id}sg" cx=".5" cy=".5" r=".62"><stop offset="0" stop-color="#1c1a33"/><stop offset=".7" stop-color="#0a0b1a"/><stop offset="1" stop-color="#030308"/></radialGradient>
		${layer(0, 0, 'fractalNoise', 0.011, 0.02, 2.4, -1.05, 2)}${layer(1, 1, 'fractalNoise', 0.014, 0.024, 2.4, -1.1, 2)}${layer(2, 1, 'turbulence', 0.012, 0.03, -8, 1.2, 1.3)}${layer(3, 2, 'turbulence', 0.01, 0.024, -8, 1.15, 1.3)}${layer(4, 0, 'turbulence', 0.016, 0.034, -9, 1.1, 1)}
		<radialGradient id="${id}sl" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff6d8" stop-opacity=".85"/><stop offset=".4" class="bsmglow" stop-color="${pal[2]}" stop-opacity=".55"/><stop offset="1" stop-color="${pal[2]}" stop-opacity="0"/></radialGradient>
		<radialGradient id="${id}pmg" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#fff" stop-opacity=".85"/><stop offset="1" stop-color="#fff" stop-opacity=".15"/></radialGradient>
		<mask id="${id}pm"><rect x="${-r}" y="${-r}" width="${2 * r}" height="${2 * r}" fill="url(#${id}pmg)"/></mask>
		<filter id="${id}ls" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="#05040c" flood-opacity=".9"/></filter>
		<filter id="${id}p1" x="-50%" y="-50%" width="200%" height="200%"><feTurbulence type="fractalNoise" baseFrequency="0.022 0.04" numOctaves="3" seed="${seed + 3}" result="n"/><feGaussianBlur in="SourceGraphic" stdDeviation="${(r * 0.13).toFixed(1)}" result="b"/><feDisplacementMap in="b" in2="n" scale="${(r * 0.7).toFixed(0)}" xChannelSelector="R" yChannelSelector="G"/><feColorMatrix type="saturate" values="2.2"/><feComponentTransfer><feFuncA type="linear" slope=".9"/></feComponentTransfer></filter>
		<filter id="${id}p2" x="-50%" y="-50%" width="200%" height="200%"><feTurbulence type="turbulence" baseFrequency="0.016 0.03" numOctaves="3" seed="${seed + 9}" result="n"/><feGaussianBlur in="SourceGraphic" stdDeviation="${(r * 0.05).toFixed(1)}" result="b"/><feDisplacementMap in="b" in2="n" scale="${(r * 1.1).toFixed(0)}" xChannelSelector="R" yChannelSelector="B"/><feGaussianBlur stdDeviation="${(r * 0.025).toFixed(1)}"/><feColorMatrix type="hueRotate" values="75"/><feColorMatrix type="saturate" values="2.6"/><feComponentTransfer><feFuncA type="linear" slope=".85"/></feComponentTransfer></filter>
		<filter id="${id}p3" x="-50%" y="-50%" width="200%" height="200%"><feTurbulence type="turbulence" baseFrequency="0.016 0.03" numOctaves="3" seed="${seed + 21}" result="n"/><feGaussianBlur in="SourceGraphic" stdDeviation="${(r * 0.05).toFixed(1)}" result="b"/><feDisplacementMap in="b" in2="n" scale="${(r * 1.1).toFixed(0)}" xChannelSelector="R" yChannelSelector="B"/><feGaussianBlur stdDeviation="${(r * 0.025).toFixed(1)}"/><feColorMatrix type="hueRotate" values="-105"/><feColorMatrix type="saturate" values="2.6"/><feComponentTransfer><feFuncA type="linear" slope=".85"/></feComponentTransfer></filter>
	</defs><g clip-path="url(#${id}c)" class="bsmoke" data-logo="${BART.esc(spec.img)}">
		<path d="${pathOf(enShape)}" fill="url(#${id}sg)"/>
		${[[0, .55], [1, .5], [2, .45], [3, .35], [4, .3]].map(([k, op]) => `<rect x="${-r * 1.3}" y="${-r * 1.3}" width="${2.6 * r}" height="${2.6 * r}" filter="url(#${id}s${k})" opacity="${op}" transform="rotate(${(seed * (k * 6 + 1)) % 360})"/>`).join('')}
		<g mask="url(#${id}pm)"><g opacity=".8"><image href="${BART.esc(spec.img)}" x="${-r * 1.25}" y="${-r * 0.85}" width="${r * 2.5}" height="${r * 1.7}" preserveAspectRatio="xMidYMid meet" filter="url(#${id}p1)"/></g>
		<g opacity=".5" transform="scale(-1.15 1.25) rotate(8)"><image href="${BART.esc(spec.img)}" x="${-r * 1.2}" y="${-r * 0.8}" width="${r * 2.4}" height="${r * 1.6}" preserveAspectRatio="xMidYMid meet" filter="url(#${id}p2)"/></g>
		<g opacity=".5" transform="scale(1.35 -1.5) rotate(-12)"><image href="${BART.esc(spec.img)}" x="${-r * 1.1}" y="${-r * 0.75}" width="${r * 2.2}" height="${r * 1.5}" preserveAspectRatio="xMidYMid meet" filter="url(#${id}p3)"/></g></g>
		<ellipse cx="0" cy="0" rx="${r * 0.8}" ry="${r * 0.5}" fill="url(#${id}sl)" opacity=".7"/>
		${embers}
		${Array.from({ length: 6 }, () => { const a = rnd() * Math.PI * 2, d = (0.45 + rnd() * 0.5) * r, x = Math.cos(a) * d, y = Math.sin(a) * d, k = 1.5 + rnd() * 2.2; return `<path d="M${x},${y - k * 2} L${x + k * .35},${y - k * .35} L${x + k * 2},${y} L${x + k * .35},${y + k * .35} L${x},${y + k * 2} L${x - k * .35},${y + k * .35} L${x - k * 2},${y} L${x - k * .35},${y - k * .35}Z" fill="#fff8e0" opacity="${(0.6 + rnd() * 0.4).toFixed(2)}"/>`; }).join('')}
		<image href="${BART.esc(spec.img)}" x="${-r * 0.9}" y="${-r * 0.56}" width="${r * 1.8}" height="${r * 1.12}" preserveAspectRatio="xMidYMid meet" filter="url(#${id}ls)"/>
	</g>`;
};
// the logo's three main colors (bright, saturated ones), so its smoke matches it; badges already drawn are recolored
BART.logoPalette = url => {
	if (BART.pal[url] || BART._palBusy?.[url] || typeof Image === 'undefined') return;
	(BART._palBusy = BART._palBusy || {})[url] = true;
	const img = new Image();
	img.crossOrigin = 'anonymous';
	img.onload = () => {
		try {
			const w = 48, h = Math.max(8, Math.round(48 * img.height / img.width)), c = document.createElement('canvas');
			c.width = w; c.height = h; const g = c.getContext('2d'); g.drawImage(img, 0, 0, w, h);
			const d = g.getImageData(0, 0, w, h).data, bins = {};
			for (let i = 0; i < d.length; i += 4) {
				if (d[i + 3] < 160) continue;
				const R = d[i] / 255, G = d[i + 1] / 255, B = d[i + 2] / 255, mx = Math.max(R, G, B), mn = Math.min(R, G, B), l = (mx + mn) / 2, sat = mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1));
				if (sat < 0.35 || l < 0.18 || l > 0.9) continue;
				let hue = mx === R ? ((G - B) / (mx - mn)) % 6 : mx === G ? (B - R) / (mx - mn) + 2 : (R - G) / (mx - mn) + 4;
				hue = Math.round(((hue * 60 + 360) % 360) / 30) % 12;
				const b = bins[hue] = bins[hue] || { n: 0, r: 0, g: 0, b: 0 }; b.n++; b.r += d[i]; b.g += d[i + 1]; b.b += d[i + 2];
			}
			const top = Object.values(bins).sort((a, b) => b.n - a.n).slice(0, 3).map(b => '#' + [b.r, b.g, b.b].map(v => Math.round(v / b.n).toString(16).padStart(2, '0')).join(''));
			if (!top.length) return;
			while (top.length < 3) top.push(BART.SMOKE_DEFAULT[top.length]);
			// the warmest goes last: it lights up the logo from behind
			// smoke 1: the logo's main color; smoke 2: a second color far enough from it (or teal / violet, whichever
			// contrasts more); the light behind the logo: its warmest color
			const hueOf = h => { const [R, G, B] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255), mx = Math.max(R, G, B), mn = Math.min(R, G, B); if (mx === mn) return 0; const x = mx === R ? ((G - B) / (mx - mn)) % 6 : mx === G ? (B - R) / (mx - mn) + 2 : (R - G) / (mx - mn) + 4; return (x * 60 + 360) % 360; };
			const far = (a, b) => { const d = Math.abs(hueOf(a) - hueOf(b)) % 360; return Math.min(d, 360 - d); };
			const warm = h => parseInt(h.slice(1, 3), 16) - parseInt(h.slice(5, 7), 16);
			const main = top[0], second = top.slice(1).find(h => far(h, main) >= 70) || ['#3fb6c4', '#9b5de5'].sort((a, b) => far(b, main) - far(a, main))[0];
			const glow = top.slice().sort((a, b) => warm(b) - warm(a))[0];
			top.length = 0; top.push(main, second, glow);
			BART.pal[url] = top;
			for (const el of document.querySelectorAll('.bsmoke')) {
				if (el.dataset.logo !== url) continue;
				const svg = el.ownerSVGElement;
				top.forEach((hex, k) => svg.querySelectorAll(`.bsmk${k}`).forEach(m => { const [x, y, z] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255); m.setAttribute('values', m.getAttribute('values').replace(/^.*?(\s+\S+\s+0\s+0\s+0\s+\S+)$/, `0 0 0 0 ${x.toFixed(3)}  0 0 0 0 ${y.toFixed(3)}  0 0 0 0 ${z.toFixed(3)} $1`)); }));
				svg.querySelectorAll('.bsmglow').forEach(st => st.setAttribute('stop-color', top[2]));
			}
		} catch (e) { /* the image server doesn't allow reading it: keep the default smoke */ }
	};
	img.src = url;
};
// the raised emblem: a shadow, a metal body, a light top edge
BART.emblem = (spec, id, emMetal) => {
	const k = spec.emScale || (spec.enR ? spec.enR / 0.56 : 1), M = BART.METALS[emMetal];
	const wrap = inner => `<g transform="scale(${k.toFixed(3)})">${inner}</g>`;
	if (spec.emblem === 'modes') return wrap(BART.modesWheel(spec.parts || [], spec.partsN || 7, M));
	if (spec.emblem === 'levels') return wrap(BART.levelsMtn(spec.parts || [], M, id));
	const e = BART.EMBLEMS[spec.emblem];
	if (!e) return '';
	if (e.text !== undefined) {
		const t = spec.text ?? e.text, fs = t.length > 2 ? 30 : 44;
		return wrap(`<text x="2.5" y="${fs * .36 + 3}" text-anchor="middle" font-size="${fs}" font-weight="900" font-style="italic" font-family="Arial Black, Arial, sans-serif" fill="#000" opacity=".4">${BART.esc(t)}</text>
			<text x="0" y="${fs * .36}" text-anchor="middle" font-size="${fs}" font-weight="900" font-style="italic" font-family="Arial Black, Arial, sans-serif" fill="url(#${id}m)" stroke="${M[1]}" stroke-width="1.2">${BART.esc(t)}</text>`);
	}
	if (e.s) {
		const ex = e.extra ? `<path d="${e.extra}" fill="url(#${id}m)" stroke="${M[1]}" stroke-width="1"/>` : '', exs = e.extra ? `<path d="${e.extra}" fill="#000" opacity=".4" transform="translate(2,3)"/>` : '';
		return wrap(`<path d="${e.s}" fill="none" stroke="#000" stroke-opacity=".4" stroke-width="${e.w}" stroke-linecap="round" stroke-linejoin="round" transform="translate(2,3)"/>${exs}
			<path d="${e.s}" fill="none" stroke="${M[1]}" stroke-width="${e.w + 2}" stroke-linecap="round" stroke-linejoin="round"/>
			<path d="${e.s}" fill="none" stroke="url(#${id}m)" stroke-width="${e.w}" stroke-linecap="round" stroke-linejoin="round"/>
			<path d="${e.s}" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="${Math.max(1.2, e.w / 4)}" stroke-linecap="round" transform="translate(-1,-1.2)"/>${ex}`);
	}
	return wrap(`<path d="${e.d}" fill="#000" opacity=".42" fill-rule="${e.rule || 'evenodd'}" transform="translate(2.2,3.2)"/>
		<path d="${e.d}" fill="url(#${id}m)" fill-rule="${e.rule || 'evenodd'}" stroke="${M[1]}" stroke-width="1.4" stroke-linejoin="round"/>
		<path d="${e.d}" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1" stroke-linejoin="round" transform="translate(-.8,-1)" clip-path="none"/>`);
};
// Mode Master: a wheel with a wedge per mode, lit for each mode you've won in
BART.modesWheel = (parts, n, M) => {
	let s = `<circle r="38" fill="#000" opacity=".4" cx="2" cy="3"/><circle r="38" fill="${M[1]}"/>`;
	for (let i = 0; i < n; i++) {
		const a0 = i / n * Math.PI * 2 - Math.PI / 2 + 0.05, a1 = (i + 1) / n * Math.PI * 2 - Math.PI / 2 - 0.05, on = !!parts[i];
		const p0 = pt(a0, 35), p1 = pt(a1, 35), q0 = pt(a0, 12), q1 = pt(a1, 12);
		s += `<path d="M${P(q0)} L${P(p0)} A35,35 0 0,1 ${P(p1)} L${P(q1)} A12,12 0 0,0 ${P(q0)}Z" fill="${on ? M[4] : '#2a2f3a'}" stroke="${on ? M[2] : '#11141a'}" stroke-width="1"/>`;
		if (on) s += `<path d="M${P(pt(a0 + .08, 31))} A31,31 0 0,1 ${P(pt(a1 - .08, 31))}" stroke="#fff" stroke-opacity=".7" stroke-width="1.6" fill="none"/>`;
	}
	return s + `<circle r="10" fill="${M[3]}" stroke="${M[1]}" stroke-width="1.5"/><circle r="4" cx="-2" cy="-2" fill="${M[5]}"/>`;
};
// Climber: a mountain with a flag at each of four heights, lit for each level beaten
BART.levelsMtn = (parts, M, id) => {
	const flags = [[-24, 18], [-8, 2], [8, -14], [20, -30]], cols = ['#5cc98c', '#5f86e8', '#e2566a', '#b277e0'];
	let s = `<path d="M-38,34 L-6,-26 L2,-14 L16,-36 L38,34Z" fill="#000" opacity=".4" transform="translate(2,3)"/>
		<path d="M-38,34 L-6,-26 L2,-14 L16,-36 L38,34Z" fill="url(#${id}m)" stroke="${M[1]}" stroke-width="1.4"/>
		<path d="M-6,-26 L-14,-10 L-8,-12 L-4,-6 L2,-14Z M16,-36 L8,-20 L14,-22 L18,-16 L22,-22Z" fill="#fff" opacity=".8"/>`;
	flags.forEach(([x, y], i) => {
		const on = !!parts[i];
		s += `<path d="M${x},${y} L${x},${y - 14}" stroke="${M[0]}" stroke-width="1.6"/><path d="M${x},${y - 14} L${x + 11},${y - 10} L${x},${y - 6}Z" fill="${on ? cols[i] : '#3a3f4a'}" stroke="${on ? '#fff' : '#222'}" stroke-width=".6"/>`;
	});
	return s;
};
// laurel branches around the badge (gold, silver or bronze)
BART.laurel = (metal, id) => {
	const M = BART.METALS[metal] || BART.METALS.gold;
	let s = '';
	for (const side of [-1, 1]) {
		s += `<path d="M${side * 30},100 Q${side * 112},70 ${side * 96},-60" fill="none" stroke="${M[1]}" stroke-width="3"/>`;
		for (let i = 0; i < 10; i++) {
			const t = i / 9, deg = 108 + t * 128, a = deg * Math.PI / 180, r = 103 + Math.sin(t * Math.PI) * 4;
			const x = side * -Math.cos(a) * r, y = Math.sin(a) * r * 0.98 + 4, tang = side < 0 ? deg + 90 : 90 - deg;
			for (const o of [-1, 1]) s += `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="5" ry="12" transform="rotate(${(tang + o * 38 * side).toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)}) translate(0 ${-9})" fill="${o > 0 ? M[3] : M[2]}" stroke="${M[1]}" stroke-width=".9"/>`;
		}
	}
	return s;
};
// the banner across the bottom, with a short label
BART.banner = (spec, id) => {
	const r = BART.ENAMELS[spec.ribbon] || BART.ENAMELS[spec.bannerColor] || BART.ENAMELS.red, t = String(spec.banner || ''), w = Math.max(96, Math.min(176, t.length * 9.5 + 34));
	const y = 78;
	return `<path d="M${-w / 2 - 16},${y + 4} L${-w / 2},${y + 2} L${-w / 2},${y + 28} L${-w / 2 - 16},${y + 30} L${-w / 2 - 8},${y + 16}Z" fill="${r[0]}"/>
		<path d="M${w / 2 + 16},${y + 4} L${w / 2},${y + 2} L${w / 2},${y + 28} L${w / 2 + 16},${y + 30} L${w / 2 + 8},${y + 16}Z" fill="${r[0]}"/>
		<rect x="${-w / 2}" y="${y}" width="${w}" height="30" rx="2" fill="${r[1]}"/>
		<rect x="${-w / 2}" y="${y}" width="${w}" height="11" rx="2" fill="${r[2]}" opacity=".55"/>
		<rect x="${-w / 2}" y="${y + 26}" width="${w}" height="4" fill="${r[0]}" opacity=".7"/>
		<text x="0" y="${y + 20.5}" text-anchor="middle" font-size="${t.length > 14 ? 12 : 14}" font-weight="700" font-family="system-ui, sans-serif" fill="#fff8ec" stroke="${r[0]}" stroke-width=".6" paint-order="stroke">${BART.esc(t)}</text>`;
};

// relight a drawn badge for a light angle (the viewer calls this as you tilt it)
BART.relight = (el, L) => {
	for (const f of el.querySelectorAll('polygon[data-a]')) {
		const c = BART.shade(f.dataset.m, +f.dataset.a, L, +f.dataset.d || 1);
		f.setAttribute('fill', c); f.setAttribute('stroke', c);
	}
};
if (typeof module !== 'undefined') module.exports = BART;
