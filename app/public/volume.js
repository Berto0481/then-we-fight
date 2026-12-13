// Volume for the whole site: two levels, Music and Sound effects (0–100), used by battles, the card packs and
// the pet. Any 🎵 / 🔊 button can open a small panel with both sliders (VOL.bind), so the site's sound can be
// set without touching the computer's or browser's volume. Changes apply straight away everywhere (the
// 'atwf-volume' event) and are saved to the account like other settings (dr-vol-music / dr-vol-fx).
'use strict';

const VOL = {
	KEYS: { music: 'dr-vol-music', fx: 'dr-vol-fx' },
	DEFAULT: { music: 40, fx: 60 },
	get(kind) { const v = Number(localStorage.getItem(VOL.KEYS[kind])); return Number.isFinite(v) && localStorage.getItem(VOL.KEYS[kind]) !== null ? Math.max(0, Math.min(100, v)) : VOL.DEFAULT[kind]; },
	set(kind, v) {
		v = Math.max(0, Math.min(100, Math.round(v)));
		localStorage.setItem(VOL.KEYS[kind], String(v));
		if (v > 0) localStorage.setItem(VOL.KEYS[kind] + '-last', String(v));
		window.dispatchEvent(new CustomEvent('atwf-volume', { detail: { kind, value: v } }));
		VOL.refreshButtons();
	},
	// 0..1, with a gentle curve (sliders feel even to the ear)
	// loudness for a level, on a curve that feels even to the ear (0..1)
	gain(kind, v = VOL.get(kind)) { return Math.pow(v / 100, 1.3); },
	// compared with the default level (1 = as tuned; up to ~1.9 at 100, 0 when muted)
	rel(kind) { return VOL.gain(kind) / VOL.gain(kind, VOL.DEFAULT[kind]); },
	muted(kind) { return VOL.get(kind) === 0; },
	toggleMute(kind) { if (VOL.muted(kind)) VOL.set(kind, Number(localStorage.getItem(VOL.KEYS[kind] + '-last')) || VOL.DEFAULT[kind]); else VOL.set(kind, 0); },
	// 🔈 (no waves) reads as "off", so any level above 0 shows waves
	icon(kind) { const v = VOL.get(kind); return kind === 'music' ? (v ? '🎵' : '<s>🎵</s>') : (v === 0 ? '🔇' : v < 50 ? '🔉' : '🔊'); },
	// once per account: sound on for everyone. Levels carried over from the old battle sliders left some players
	// muted or nearly silent in the new pack opening; this puts both back to the defaults (the setting syncs, so
	// it happens once, not on every device). Runs after the account's settings are pulled.
	resetOnce() {
		if (localStorage.getItem('dr-vol-v2') === '1') return false;
		localStorage.setItem('dr-vol-v2', '1');
		VOL.set('music', VOL.DEFAULT.music); VOL.set('fx', VOL.DEFAULT.fx);
		return true;
	},
	LABEL: { music: 'Music', fx: 'Sound effects' },
	// a button that shows the level's icon and opens the panel
	button(kind, kinds = ['music', 'fx'], cls = '') { return `<button class="volbtn ${cls}" data-vol="${kind}" data-volkinds="${kinds.join(',')}" aria-haspopup="dialog" aria-label="${VOL.LABEL[kind]} volume" title="${VOL.LABEL[kind]} volume">${VOL.icon(kind)}</button>`; },
	bind(root) { (root || document).querySelectorAll('[data-vol]').forEach(b => { b.onclick = e => { e.stopPropagation(); VOL.open(b, b.dataset.volkinds.split(',')); }; }); },
	refreshButtons() {
		document.querySelectorAll('[data-vol]').forEach(b => { const k = b.dataset.vol; b.innerHTML = VOL.icon(k); });
		const pop = document.querySelector('.volpop');
		if (pop) pop.querySelectorAll('[data-vrow]').forEach(r => { const k = r.dataset.vrow, v = VOL.get(k); r.querySelector('input').value = v; r.querySelector('.volnum').textContent = v; r.querySelector('.volmute').innerHTML = VOL.icon(k); r.querySelector('input').style.setProperty('--p', v + '%'); });
	},
	// the panel: one row per kind, a mute button, a slider and the level
	open(anchor, kinds) {
		const old = document.querySelector('.volpop');
		if (old) { const same = old.__anchor === anchor; old.__close(); if (same) return; }
		const pop = document.createElement('div');
		pop.className = 'volpop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Volume');
		pop.innerHTML = kinds.map(k => `<div class="volrow" data-vrow="${k}">
			<button class="volmute" aria-label="Mute or unmute ${VOL.LABEL[k].toLowerCase()}" title="${VOL.muted(k) ? 'Unmute' : 'Mute'}">${VOL.icon(k)}</button>
			<label><span>${VOL.LABEL[k]}</span><input type="range" min="0" max="100" step="1" value="${VOL.get(k)}" style="--p:${VOL.get(k)}%" aria-label="${VOL.LABEL[k]} volume"></label>
			<b class="volnum">${VOL.get(k)}</b></div>`).join('') + '<div class="volnote">Only this site\'s sound: other tabs aren\'t affected.</div>';
		document.body.appendChild(pop);
		pop.__anchor = anchor;
		// place it under the button (or above, if there's no room), kept on screen
		const r = anchor.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
		let left = Math.min(window.innerWidth - w - 8, Math.max(8, r.right - w)), top = r.bottom + 8;
		if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 8);
		pop.style.left = left + 'px'; pop.style.top = top + 'px';
		pop.querySelectorAll('[data-vrow]').forEach(row => {
			const k = row.dataset.vrow, input = row.querySelector('input');
			input.oninput = () => { input.style.setProperty('--p', input.value + '%'); VOL.set(k, Number(input.value)); };
			// let them hear the effects level
			input.onchange = () => { if (k === 'fx' && typeof TCG !== 'undefined' && TCG.sfx) { TCG.sfx.unlock(); TCG.sfx.tink(2); } };
			row.querySelector('.volmute').onclick = () => { VOL.toggleMute(k); if (k === 'fx' && !VOL.muted('fx') && typeof TCG !== 'undefined' && TCG.sfx) { TCG.sfx.unlock(); TCG.sfx.tink(2); } };
		});
		const close = () => { pop.remove(); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', esc, true); };
		const outside = e => { if (!pop.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) close(); };
		const esc = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); anchor.focus(); } };
		pop.__close = close;
		setTimeout(() => { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', esc, true); }, 0);
		const first = pop.querySelector('input'); if (first) first.focus({ preventScroll: true });
	},
};
// if another device changes the levels (account sync), show them
window.addEventListener('storage', e => { if (e.key === VOL.KEYS.music || e.key === VOL.KEYS.fx) { VOL.refreshButtons(); window.dispatchEvent(new CustomEvent('atwf-volume', { detail: {} })); } });

(() => {
	const css = document.createElement('style');
	css.textContent = `
.volbtn { min-width: 40px; height: 40px; border-radius: 50%; padding: 0 6px; font-size: 18px; line-height: 1; }
.volbtn s, .volmute s { text-decoration: none; opacity: .35; }
.volpop { position: fixed; z-index: 10000; width: min(300px, calc(100vw - 16px)); padding: 12px 14px 10px; border-radius: 16px; background: var(--panel, #fff); color: var(--text, #222);
	box-shadow: 0 10px 34px rgba(0,0,0,.28); border: 1px solid rgba(127,127,127,.25); display: flex; flex-direction: column; gap: 10px; animation: volin .14s ease-out; }
@keyframes volin { from { opacity: 0; transform: translateY(-4px) scale(.98); } to { opacity: 1; transform: none; } }
.volrow { display: grid; grid-template-columns: 40px 1fr 32px; align-items: center; gap: 8px; }
.volrow label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; font-weight: 600; }
.volmute { width: 40px; height: 40px; border-radius: 50%; padding: 0; font-size: 18px; }
.volnum { text-align: right; font-variant-numeric: tabular-nums; font-size: 13px; }
.volnote { font-size: 11px; opacity: .65; }
.volrow input[type=range] { -webkit-appearance: none; appearance: none; width: 100%; height: 8px; border-radius: 4px; margin: 6px 0; cursor: pointer;
	background: linear-gradient(to right, var(--p1, #3b82d6) 0 var(--p, 50%), rgba(127,127,127,.3) var(--p, 50%) 100%); }
.volrow input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 22px; height: 22px; border-radius: 50%; background: #fff; border: 3px solid var(--p1, #3b82d6); box-shadow: 0 1px 4px rgba(0,0,0,.3); }
.volrow input[type=range]::-moz-range-thumb { width: 18px; height: 18px; border-radius: 50%; background: #fff; border: 3px solid var(--p1, #3b82d6); box-shadow: 0 1px 4px rgba(0,0,0,.3); }
.volrow input[type=range]:focus-visible { outline: 2px solid var(--p1, #3b82d6); outline-offset: 4px; }`;
	document.head.appendChild(css);
})();
