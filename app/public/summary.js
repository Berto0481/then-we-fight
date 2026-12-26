// Draft summary image: both teams on one card you can save or copy (what you can see: hidden picks stay hidden).
// Sprites: the same ones the site shows (our own copy of Showdown's, which lets pages draw them on a canvas; an
// animated one gives its first frame), then PokeAPI's sprite collection only if none of those load.
'use strict';
let ART = null;
const ART_URL = (id, shiny) => `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${shiny ? 'shiny/' : ''}${id}.png`;
async function loadFirst(urls) { for (const u of urls) { const im = await loadImg(u); if (im) return im; } return null; } // (a picture that can't be drawn on a canvas fails to load here, so it's skipped)
function loadImg(src) {
	return new Promise(resolve => {
		const im = new Image();
		im.crossOrigin = 'anonymous';
		im.onload = () => resolve(im);
		im.onerror = () => resolve(null);
		im.src = src;
	});
}
async function draftSummary() {
	if (!ART) ART = await fetch('data/art.json?v=__BUILD__').then(r => r.json()).catch(() => ({}));
	try { await document.fonts.load('24px Silkscreen'); } catch {}
	const W = 1200, players = S.players, per = Math.max(...players.map(p => p.team.length), 1);
	const cols = Math.min(per, 4), rows = Math.ceil(per / 4), cellW = 135, cellH = 150;
	const H = 150 + rows * cellH + 40;
	const c = document.createElement('canvas'); c.width = W; c.height = H;
	const g = c.getContext('2d');
	const night = document.documentElement.dataset.theme === 'night';
	const bg = g.createLinearGradient(0, 0, 0, H);
	bg.addColorStop(0, night ? '#1c2747' : '#78c3f0'); bg.addColorStop(1, night ? '#11182e' : '#9fd98a');
	g.fillStyle = bg; g.fillRect(0, 0, W, H);
	g.textAlign = 'center';
	g.fillStyle = '#fff'; g.strokeStyle = '#26304f'; g.lineWidth = 6; g.lineJoin = 'round';
	g.font = '44px Silkscreen';
	g.strokeText('And Then We Fight!', W / 2, 62); g.fillText('And Then We Fight!', W / 2, 62);
	const modeName = (typeof DraftEngine !== 'undefined' && DraftEngine.MODES && DraftEngine.MODES[S.settings.mode]) || 'Draft';
	g.font = '18px Silkscreen'; g.lineWidth = 4;
	const sub = `${modeName} · ${new Date().toLocaleDateString()}`;
	g.strokeText(sub, W / 2, 92); g.fillText(sub, W / 2, 92);
	const sprites = await Promise.all(players.map(p => Promise.all(p.team.map(e => {
		const f = e.final || e.mon;
		if (!f) return null;
		return loadFirst([...(typeof spriteUrls === 'function' ? spriteUrls(f.s, f.shiny) : []), ...(ART[f.s] ? [ART_URL(ART[f.s], f.shiny)] : [])]);
	}))));
	players.forEach((p, side) => {
		const x0 = side === 0 ? 30 : W / 2 + 15, w = W / 2 - 45;
		// panel
		g.fillStyle = night ? 'rgba(20,28,52,.9)' : 'rgba(251,251,243,.94)';
		g.strokeStyle = '#26304f'; g.lineWidth = 5;
		roundRect(g, x0, 110, w, H - 130, 18); g.fill(); g.stroke();
		g.fillStyle = side === 0 ? '#3f7bd6' : '#d6455a';
		g.font = '24px Silkscreen'; g.textAlign = 'left';
		g.fillText(p.name, x0 + 20, 142);
		const gridW = cols * cellW, gx = x0 + (w - gridW) / 2;
		p.team.forEach((e, k) => {
			const cx = gx + (k % 4) * cellW + cellW / 2, cy = 160 + Math.floor(k / 4) * cellH;
			const f = e.final || e.mon, im = sprites[side][k];
			g.textAlign = 'center';
			if (e.hidden || !f) {
				g.fillStyle = night ? '#55608a' : '#b9bfd3'; g.font = '48px Silkscreen'; g.fillText('?', cx, cy + 62);
				return;
			}
			if (im) { g.imageSmoothingEnabled = false; const k = Math.min(96 / im.width, 96 / im.height, 1.6), w = im.width * k, h = im.height * k; g.drawImage(im, cx - w / 2, cy - 4 + 96 - h, w, h); }
			if (f.shiny) { g.font = '18px sans-serif'; g.fillText('✨', cx + 44, cy + 14); }
			g.fillStyle = night ? '#eef1fb' : '#26304f'; g.font = '13px Silkscreen';
			g.fillText(fit(g, f.n, cellW - 8), cx, cy + 104);
			// types
			const t = f.t || [], tw = 50, tx = cx - (t.length * (tw + 4) - 4) / 2;
			t.forEach((ty, j) => { g.fillStyle = TYPE_COLORS[ty] || '#888'; roundRect(g, tx + j * (tw + 4), cy + 110, tw, 14, 5); g.fill(); g.fillStyle = '#fff'; g.font = 'bold 9px sans-serif'; g.fillText(ty.toUpperCase(), tx + j * (tw + 4) + tw / 2, cy + 121); });
			g.fillStyle = night ? '#aeb6d3' : '#5d6680'; g.font = '11px sans-serif';
			const ab = e.abilityHidden ? '?' : e.ability ? e.ability.n : '';
			g.fillText(fit(g, (e.mega ? `${e.mega.stone} · ` : e.fusion ? `${e.fusion.type} type · ` : '') + ab, cellW - 6), cx, cy + 140);
		});
	});
	g.textAlign = 'right'; g.fillStyle = 'rgba(255,255,255,.75)'; g.font = '11px sans-serif';
	g.fillText('Sprites: PokeAPI · Pokémon © Nintendo / Game Freak / The Pokémon Company · fan project', W - 14, H - 10);
	return c;
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function fit(g, text, max) { if (g.measureText(text).width <= max) return text; while (text.length > 1 && g.measureText(text + '…').width > max) text = text.slice(0, -1); return text + '…'; }
async function openSummary() {
	toast('Making the summary image…');
	const c = await draftSummary();
	let url;
	try { url = c.toDataURL('image/png'); } catch { return toast("Couldn't make the image (sprites didn't load)."); }
	const box = document.createElement('div');
	box.className = 'modal';
	box.innerHTML = `<div class="panel modal-card sumcard"><h2 style="margin:0 0 6px">Draft summary</h2>
		<img src="${url}" alt="Both drafted teams" style="width:100%;border-radius:12px;border:3px solid var(--frame)">
		<div class="center" style="padding-top:8px"><a class="btnlike primary" download="and-then-we-fight-draft.png" href="${url}">Download</a>
		<button id="sumCopy">Copy image</button> <button id="sumClose">Close</button></div>
		<div class="note center">Shows what you can see: anything your opponent kept hidden stays a "?".</div></div>`;
	document.body.appendChild(box);
	box.querySelector('#sumClose').onclick = () => box.remove();
	box.onclick = e => { if (e.target === box) box.remove(); };
	box.querySelector('#sumCopy').onclick = () => c.toBlob(b => {
		if (!navigator.clipboard || !window.ClipboardItem) return toast('Your browser can\'t copy images: use Download.');
		navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]).then(() => toast('Image copied!'), () => toast('Couldn\'t copy: use Download.'));
	});
}
