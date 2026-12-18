// And Then We Fight: battle emotes. A fixed set of quick reactions (free for everyone), shown as a speech bubble from
// your trainer with your partner Pokémon's face pulling the matching expression (PMD SpriteCollab emotion portraits,
// built by pet-sprites/ into atwf-pet.pages.dev/face/<id>.png). Your opponent sees it too (over the same connection
// as the battle). Claudio answers yours, in character for his difficulty (with his MissingNo).
// A short cooldown stops spam; 🔇 hides the other side's emotes (dr-emote-mute).
'use strict';
const EMOTE = { faces: null, loading: null, last: 0, COOLDOWN: 4000 };
// id, what it says, and the face it pulls
EMOTE.LIST = [
	{ id: 'lol', t: '😂', f: 'Joyous' }, { id: 'wow', t: '😮', f: 'Surprised' }, { id: 'grr', t: '😤', f: 'Angry' }, { id: 'fire', t: '🔥', f: 'Determined' },
	{ id: 'dead', t: '💀', f: 'Dizzy' }, { id: 'clap', t: '👏', f: 'Inspired' },
	{ id: 'gl', t: 'Good luck!', f: 'Happy' }, { id: 'nice', t: 'Nice!', f: 'Joyous' }, { id: 'lucky', t: 'Lucky…', f: 'Angry' }, { id: 'oops', t: 'Oops', f: 'Teary-Eyed' },
	{ id: 'calc', t: 'Calculated.', f: 'Determined' }, { id: 'move', t: 'Your move.', f: 'Normal' }, { id: 'se', t: 'It\'s super effective!', f: 'Joyous' },
	{ id: 'nve', t: 'Not very effective…', f: 'Sigh' }, { id: 'crit', t: 'Crit?! Really?', f: 'Surprised' }, { id: 'gg', t: 'GG', f: 'Inspired' },
];
EMOTE.byId = id => EMOTE.LIST.find(e => e.id === id);
// the portrait strip's order (pet-sprites/build.py FACES), and what to show when a Pokémon lacks one
EMOTE.FACES = ['Normal', 'Happy', 'Joyous', 'Angry', 'Surprised', 'Crying', 'Sad', 'Determined', 'Inspired', 'Sigh', 'Dizzy', 'Teary-Eyed', 'Worried'];
EMOTE.FALLBACK = { Joyous: ['Happy'], Inspired: ['Joyous', 'Happy'], Dizzy: ['Crying', 'Sad', 'Worried'], 'Teary-Eyed': ['Crying', 'Sad', 'Worried'],
	Crying: ['Teary-Eyed', 'Sad'], Sigh: ['Sad', 'Worried'], Angry: ['Determined'], Surprised: ['Worried'], Determined: ['Angry'], Sad: ['Crying', 'Worried'], Happy: ['Joyous'] };
EMOTE.ready = () => EMOTE.loading || (EMOTE.loading = fetch((typeof PMDPET !== 'undefined' ? PMDPET.BASE : 'https://atwf-pet.pages.dev/') + 'faces.json')
	.then(r => r.ok ? r.json() : {}).catch(() => ({})).then(j => (EMOTE.faces = j)));
EMOTE.muted = () => localStorage.getItem('dr-emote-mute') === '1';
// my partner Pokémon ({ s, shiny }), or null
EMOTE.myFav = () => { try { const f = typeof HOME !== 'undefined' && HOME.fav ? HOME.fav() : null; return f && f.s ? { s: f.s, shiny: !!f.shiny } : null; } catch { return null; } };
EMOTE.cleanFav = f => f && typeof f.s === 'string' && /^[a-z0-9-]{1,40}$/.test(f.s) ? { s: f.s, shiny: !!f.shiny } : null;
// <span> with this Pokémon's face for an emotion ('' when it has no portraits)
EMOTE.faceHTML = (fav, want) => {
	const fe = fav && EMOTE.faces && EMOTE.faces[fav.s];
	if (!fe) return '';
	const has = i => i >= 0 && (fe[0] >> i) & 1;
	let i = EMOTE.FACES.indexOf(want);
	if (!has(i)) i = [...(EMOTE.FALLBACK[want] || []), 'Normal'].map(n => EMOTE.FACES.indexOf(n)).find(has) ?? -1;
	if (i < 0) return '';
	const base = typeof PMDPET !== 'undefined' ? PMDPET.BASE : 'https://atwf-pet.pages.dev/';
	return `<span class="emface" style="background-image:url('${base}face/${fav.s}.png');background-position:${-i * 40}px ${fav.shiny && fe[1] ? -40 : 0}px" aria-hidden="true"></span>`;
};
EMOTE.names = () => { const st = BT.status || (typeof runsBattles === 'function' && runsBattles() && typeof hbStatus === 'function' ? hbStatus() : null); return st ? st.names : ['Player 1', 'Player 2']; };
// which seat is drawn at the bottom of the battle (you; player 1 for spectators)
EMOTE.nearSeat = () => watching() ? 0 : battleSeat();

// ---------- the bubble ----------
// from a trainer's sprite in the battle (above it, or below if there's no room); one bubble per side
EMOTE.bubble = (seat, html, cls = '') => {
	const near = seat === EMOTE.nearSeat(), id = 'emSay' + (near ? 'N' : 'F');
	let b = document.getElementById(id);
	if (!b) { b = document.createElement('div'); b.id = id; b.setAttribute('role', 'status'); b.setAttribute('aria-live', 'polite'); document.body.appendChild(b); }
	b.className = `cpusay emsay pointed ${cls}`;
	b.innerHTML = html;
	const W = Math.min(260, innerWidth - 16);
	b.style.width = 'max-content'; b.style.maxWidth = W + 'px'; b.style.left = '0px'; b.style.top = '0px';
	const view = document.getElementById('bview');
	let spr = null;
	try { spr = view && view.contentDocument && view.contentDocument.querySelector(`.trainer-${near ? 'near' : 'far'} .trainersprite`); } catch (e) {}
	const sr = spr && spr.getBoundingClientRect(), fr = view && view.getBoundingClientRect();
	const bw = Math.min(W, Math.ceil(parseFloat(getComputedStyle(b).width)) + 2 || W), h = b.offsetHeight || 60;
	b.style.width = bw + 'px';
	let sx, sy, sw, sh;
	if (sr && sr.width) { const sc = fr.width / (view.offsetWidth || fr.width); sx = fr.left + sr.left * sc + scrollX; sy = fr.top + sr.top * sc + scrollY; sw = sr.width * sc; sh = sr.height * sc; }
	else if (fr && fr.width) { sx = fr.left + scrollX + (near ? 20 : fr.width - 80); sy = fr.top + scrollY + (near ? fr.height - 60 : 30); sw = 60; sh = 40; } // (no trainer sprite drawn)
	else return;
	const left = Math.max(scrollX + 8, Math.min(scrollX + innerWidth - bw - 8, sx + sw / 2 - (near ? 34 : bw - 34)));
	b.style.left = left + 'px';
	b.style.setProperty('--tail', Math.max(16, Math.min(bw - 16, sx + sw / 2 - left)) + 'px');
	const header = (document.querySelector('header') || { offsetHeight: 56 }).offsetHeight || 56;
	b.classList.remove('tail-down', 'tail-up');
	if (sy - h - 4 >= scrollY + header + 4) { b.style.top = (sy - h - 4) + 'px'; b.classList.add('tail-down'); }
	else { b.style.top = (sy + sh + 6) + 'px'; b.classList.add('tail-up'); }
	b.classList.remove('on'); void b.offsetWidth; b.classList.add('on');
	clearTimeout(b._t); b._t = setTimeout(() => b.classList.remove('on'), 3200);
};
// show an emote from a seat (a player's, or Claudio's with MissingNo)
EMOTE.show = async (seat, id, fav, who) => {
	const e = EMOTE.byId(id);
	if (!e || !BT.open) return;
	if (seat !== EMOTE.nearSeat() && EMOTE.muted()) return;
	await EMOTE.ready();
	const big = /^\p{Extended_Pictographic}/u.test(e.t);
	EMOTE.bubble(seat, `<div class="cpusaytxt emtxt">${EMOTE.faceHTML(fav, e.f)}<div><b>${esc(who || EMOTE.names()[seat] || '')}</b><span class="${big ? 'embig' : ''}">${esc(e.t)}</span></div></div>`, seat === EMOTE.nearSeat() ? 'mine' : 'theirs');
};

// ---------- sending ----------
EMOTE.send = id => {
	if (!EMOTE.byId(id) || watching()) return;
	const now = Date.now();
	if (now - EMOTE.last < EMOTE.COOLDOWN) return;
	EMOTE.last = now;
	const seat = battleSeat(), fav = EMOTE.myFav();
	EMOTE.show(seat, id, fav);
	const msg = { type: 'emote', e: id, fav };
	if (MODE === 'host') { try { if (NET.conn && NET.conn.open) NET.conn.send({ ...msg, seat: 0 }); } catch {} if (typeof sendWatchers === 'function') sendWatchers({ ...msg, seat: 0 }); }
	else if (MODE === 'guest') { try { if (NET.conn && NET.conn.open) NET.conn.send(msg); } catch {} }
	else if (MODE === 'cpu' && typeof CPU !== 'undefined') { if (typeof sendWatchers === 'function') sendWatchers({ ...msg, seat: 0 }); if (CPU.onEmote) CPU.onEmote(id); }
	EMOTE.cool();
};
// from the network: the host gets the guest's (seat 1) and passes it on to spectators; guests and spectators get the seat
EMOTE.got = (seat, msg) => {
	if (!msg || !EMOTE.byId(msg.e) || (seat !== 0 && seat !== 1)) return;
	EMOTE.show(seat, msg.e, EMOTE.cleanFav(msg.fav));
};

// ---------- the 💬 button and the emote panel (over the battle's bottom-right corner) ----------
EMOTE.cool = () => {
	const btn = document.getElementById('emBtn');
	if (!btn) return;
	btn.classList.add('cool');
	clearTimeout(EMOTE.coolT); EMOTE.coolT = setTimeout(() => btn.classList.remove('cool'), EMOTE.COOLDOWN);
};
EMOTE.mount = () => {
	const wrap = document.getElementById('bviewwrap');
	if (!wrap || watching()) { const o = document.getElementById('emBox'); if (o) o.remove(); return; }
	if (document.getElementById('emBox')) return;
	EMOTE.ready();
	const box = document.createElement('div');
	box.id = 'emBox'; box.className = 'embox';
	box.innerHTML = `<button id="emBtn" class="embtn" title="Emotes" aria-label="Emotes" aria-expanded="false">💬</button>
		<div class="empanel" id="emPanel" hidden>
			<div class="emgrid">${EMOTE.LIST.map(e => `<button data-em="${e.id}" class="${/^\p{Extended_Pictographic}/u.test(e.t) ? 'emicon' : ''}">${esc(e.t)}</button>`).join('')}</div>
			<label class="emmute"><input type="checkbox" id="emMute" ${EMOTE.muted() ? 'checked' : ''}> 🔇 Hide ${MODE === 'cpu' ? 'Claudio\'s' : 'their'} emotes</label>
		</div>`;
	wrap.appendChild(box);
	EMOTE.place();
	clearInterval(EMOTE.placeT); EMOTE.placeT = setInterval(() => { if (!document.getElementById('emBox')) return clearInterval(EMOTE.placeT); EMOTE.place(); }, 1000);
	const panel = box.querySelector('#emPanel'), btn = box.querySelector('#emBtn');
	const open = on => { panel.hidden = !on; btn.setAttribute('aria-expanded', on ? 'true' : 'false'); };
	btn.onclick = e => { e.stopPropagation(); open(panel.hidden); };
	box.querySelectorAll('[data-em]').forEach(b => b.onclick = () => { if (Date.now() - EMOTE.last < EMOTE.COOLDOWN) return; open(false); EMOTE.send(b.dataset.em); });
	box.querySelector('#emMute').onchange = e => localStorage.setItem('dr-emote-mute', e.target.checked ? '1' : '0');
	document.addEventListener('click', e => { if (!box.contains(e.target)) open(false); });
};

// the 💬 button goes in the battle field's own bottom-right corner (the viewer also holds the turn log, to the right
// of the field on wide screens and below it on narrow ones)
EMOTE.place = () => {
	const box = document.getElementById('emBox'), wrap = document.getElementById('bviewwrap'), view = document.getElementById('bview');
	if (!box || !wrap || !view) return;
	let field = null;
	try { const d = view.contentDocument; field = d && d.querySelector('.battle'); /* (the field as drawn: .stage is scaled twice on phones) */ } catch (e) {}
	const fr = field && field.getBoundingClientRect();
	if (!fr || fr.width < 200) { box.style.left = ''; box.style.top = ''; box.style.right = '10px'; box.style.bottom = '10px'; return; }
	// where the field's bottom-right corner is on the page (the viewer can be scaled; it has a border)
	const vr = view.getBoundingClientRect(), sc = vr.width / (view.offsetWidth || vr.width);
	const tx = vr.left + (view.clientLeft + fr.right) * sc - 8, ty = vr.top + (view.clientTop + fr.bottom) * sc - 8;
	// move the button so its own bottom-right corner lands there (measured, so borders and padding can't throw it off)
	box.style.right = 'auto'; box.style.bottom = 'auto';
	if (!box.style.left) { box.style.left = '0px'; box.style.top = '0px'; }
	const br = box.getBoundingClientRect();
	box.style.left = (parseFloat(box.style.left) + tx - br.right) + 'px';
	box.style.top = (parseFloat(box.style.top) + ty - br.bottom) + 'px';
};
if (typeof window !== 'undefined') window.addEventListener('resize', () => EMOTE.place && EMOTE.place());
if (typeof document !== 'undefined') (function () {
	const css = document.createElement('style');
	css.textContent = `
#bviewwrap { position: relative; }
.embox { position: absolute; right: 10px; bottom: 10px; z-index: 5; } /* bottom right: the corner with nothing in it */
.embtn { width: 44px; height: 44px; border-radius: 50%; padding: 0; font-size: 20px; line-height: 1; display: grid; place-items: center; box-shadow: 0 2px 8px rgba(0,0,0,.35); }
.embtn.cool { opacity: .5; }
.empanel { position: absolute; right: 0; bottom: 52px; width: min(420px, calc(100vw - 40px)); background: var(--panel, #fff); color: inherit; border: 2px solid rgba(128,128,160,.5); border-radius: 12px; padding: 8px; box-shadow: 0 6px 20px rgba(0,0,0,.35); }
.emgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(92px, 100%), 1fr)); gap: 5px; }
.emgrid button { padding: 6px 4px; font-size: 13px; min-height: 34px; white-space: normal; line-height: 1.15; text-transform: none; letter-spacing: 0; font-family: Nunito, sans-serif; font-weight: 700; }
.emgrid button.emicon { font-size: 20px; padding: 2px; }
@media (max-width: 600px) { /* phones: a sheet along the bottom of the screen, 4 across */
	.empanel { position: fixed; left: 8px; right: 8px; bottom: 8px; width: auto; z-index: 70; }
	.emgrid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
	.emgrid button { font-size: 12px; }
}
.emmute { display: flex; gap: 6px; align-items: center; font-size: 12px; margin-top: 7px; opacity: .85; }
.cpusaytxt.emtxt { display: flex; align-items: center; gap: 8px; padding: 6px 12px 6px 6px; }
.emsay.mine .cpusaytxt { border-color: #3a6fd8; } .emsay.mine .cpusaytxt b { color: #3a6fd8; }
.emsay.mine.pointed .cpusaytxt::before { border-top-color: #3a6fd8; } .emsay.mine.pointed.tail-up .cpusaytxt::before { border-top-color: transparent; border-bottom-color: #3a6fd8; }
.emsay.theirs .cpusaytxt { border-color: #c0582f; }
.emsay .embig { font-size: 26px; line-height: 1.1; }
.emface { display: block; flex: none; width: 40px; height: 40px; border-radius: 8px; image-rendering: pixelated; transform: scale(1.25); margin: 4px 6px; box-shadow: 0 0 0 2px rgba(0,0,0,.15); }
img.emface.emmissing { object-fit: contain; background: #e9e4f6; padding: 3px; box-sizing: border-box; }
img.emface.emglitch { animation: cpuglitch .5s steps(2) 3; }
`;
	document.head.appendChild(css);
})();
