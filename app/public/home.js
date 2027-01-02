// The home screen's lower row: your Cards, your partner Pokémon and the group, each as its own section.
// (The ways to play, with a friend or vs Claudio, are drawn by menuHTML in index.html.) These sections replace the
// 🃏, 🐾 and 👥 header buttons; they fill in as the account's data arrives and redraw when it changes.
'use strict';

const HOME = { ONLINE: 10 * 60e3, groupAt: 0 };
const homeEsc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
HOME.signedIn = () => typeof GROUP !== 'undefined' && GROUP.on();

// ---------- 🃏 cards ----------
HOME.cardsHTML = () => {
	if (typeof TCG === 'undefined') return '';
	const st = TCG.st;
	if (!st) return `<section class="panel homecard hcards"><h3 class="hometitle">🃏 Cards</h3><div class="note">Loading your collection…</div></section>`;
	const test = TCG.test(), free = test ? 0 : TCG.freeCount(), inbox = (TCG.incoming || []).length;
	const unique = Object.keys(st.cards || {}).length;
	const show = ((st.showcaseCards || []).filter(c => st.cards[c.i]).concat(st.best || [])).filter((c, i, a) => a.findIndex(x => x.i === c.i) === i).slice(0, 3);
	const sk = st.streak || {}, name = { online: 'Friends', easy: 'Easy', normal: 'Normal', hard: 'Hard', expert: 'Expert' };
	const streaks = Object.keys(TCG.STREAK).filter(k => sk[k] > 0);
	return `<section class="panel homecard hcards">
		<h3 class="hometitle">🃏 Cards${test ? ' <span class="note">(test collection)</span>' : ''}</h3>
		<div class="hcrow">
			<div class="hcstats">
				<div class="hcbp"><b>${st.bp.toLocaleString()}</b> <span>Battle Points</span></div>
				<div class="note">${unique.toLocaleString()} different cards${st.opened ? ` · ${st.opened.toLocaleString()} packs opened` : ''}</div>
				<div class="hcfree ${free ? 'on' : ''}">${free ? `🎁 ${free} free pack${free > 1 ? 's' : ''} saved` : 'Next free pack tomorrow'}</div>
				${inbox ? `<div class="hcfree on">🤝 ${inbox} trade offer${inbox > 1 ? 's' : ''} waiting</div>` : ''}
				${streaks.length ? `<div class="hcstreaks">${streaks.map(k => `<span class="chip">🔥 ${name[k]} ${sk[k]}</span>`).join('')}</div>` : ''}
			</div>
			<div class="hcshow" aria-label="Your best cards">${show.length ? show.map(c => `<button class="hccard" data-scard="${homeEsc(c.i)}" ${(st.showcaseCards || []).some(p => p.i === c.i) ? 'data-pin="1"' : ''} title="${homeEsc(c.n)}"><img src="${homeEsc(c.img)}" alt="${homeEsc(c.n)}" loading="lazy" draggable="false"></button>`).join('')
				: '<div class="hcempty note">Your best pulls show here.</div>'}</div>
		</div>
		<div class="hcbtns"><button class="${free ? 'primary' : ''}" data-hcards="packs">${free ? 'Open a free pack' : 'Packs'}</button><button data-hcards="binder">Binder</button><button data-hcards="trades">Trades${inbox ? ` (${inbox})` : ''}</button></div>
	</section>`;
};

// ---------- 🐾 partner ----------
HOME.fav = () => {
	if (!HOME.signedIn()) return null;
	let fav = GROUP.lookOf(ACCOUNT.profile.uid).fav;
	if (!fav || !fav.s) try { fav = JSON.parse(localStorage.getItem('dr-pet-fav:' + ACCOUNT.profile.uid)); } catch { fav = null; }
	return fav && fav.s ? fav : null;
};
HOME.petHTML = () => {
	if (typeof PET === 'undefined' || !HOME.signedIn()) return '';
	const fav = HOME.fav();
	if (!fav) return `<section class="panel homecard hpet"><h3 class="hometitle">🐾 Your partner</h3>
		<div class="hpetnone"><div class="note">Pick a partner Pokémon on your profile and it lives here: feed it, play minigames and build your bond.</div>
		<button data-hpet="pick">Choose a Pokémon</button></div></section>`;
	const own = PET.local(fav.s), st = own ? PET.step(own) : null, m = st ? PET.mood(st) : null;
	const bar = (k, label) => `<div class="hpbar" title="${label}"><span>${label}</span><i><b style="width:${Math.round(st[k])}%" class="${st[k] < 45 ? 'low' : ''}"></b></i></div>`;
	const hearts = st ? PET.hearts(st.bond || 0) : 0;
	return `<section class="panel homecard hpet">
		<h3 class="hometitle">🐾 ${homeEsc(fav.n || 'Your partner')}</h3>
		<button class="hpetstage" data-hpet="play" aria-label="Play with ${homeEsc(fav.n || 'your Pokémon')}">${typeof sprite === 'function' ? sprite({ s: fav.s, shiny: !!fav.shiny }, 'hpetimg') : ''}
			${m ? `<span class="hpetmood">${m.e} ${homeEsc(m.t)}</span>` : ''}</button>
		${st ? `<div class="hpbars">${bar('food', 'Food')}${bar('joy', 'Fun')}${bar('energy', 'Energy')}${bar('hyg', 'Clean')}</div>
			<div class="note hphearts">${'♥'.repeat(Math.max(0, hearts))}${'♡'.repeat(Math.max(0, 5 - hearts))} bond</div>` : '<div class="note">Say hello: it\'s waiting for you.</div>'}
		<button class="primary" data-hpet="play">Play</button>
	</section>`;
};

// ---------- 👥 group ----------
HOME.groupHTML = () => {
	if (!HOME.signedIn()) return '';
	const me = ACCOUNT.profile.uid, now = Date.now(), e = homeEsc;
	const online = GROUP.players.filter(p => p.uid !== me && now - (p.lastSeen || 0) < HOME.ONLINE).sort((a, b) => b.lastSeen - a.lastSeen);
	const recent = GROUP.results.filter(r => GROUP.state(r, now) === 'done').slice(0, 3);
	const nm = (r, s) => e(GROUP.currentName ? GROUP.currentName(r.names[s], r.players[s]) : r.names[s]);
	const ago = t => { const m = Math.round((now - t) / 60000); return m < 60 ? `${Math.max(1, m)} min` : m < 48 * 60 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`; };
	return `<section class="panel homecard hgroup">
		<h3 class="hometitle">👥 Group</h3>
		<div class="hgsub">Around now</div>
		${!GROUP.loaded ? '<div class="note">Loading…</div>' : online.length ? `<div class="hgonline">${online.slice(0, 6).map(p => `<button class="hgp" data-hgplayer="${e(p.uid)}">${GROUP.favHTML(p.uid)}<span>${e(p.name)}</span></button>`).join('')}</div>`
			: '<div class="note">Nobody else right now.</div>'}
		<div class="hgsub">Latest matches</div>
		${!GROUP.loaded ? '' : recent.length ? `<div class="hgres">${recent.map(r => `<div><b class="${r.winner === 0 ? 'w' : ''}">${nm(r, 0)}</b> ${(r.score || [0, 0]).map(x => Number(x) || 0).join('–')} <b class="${r.winner === 1 ? 'w' : ''}">${nm(r, 1)}</b><span class="note">${ago(r.updated)}</span></div>`).join('')}</div>`
			: '<div class="note">No matches yet this season.</div>'}
		<button data-hgroup="1">Leaderboard &amp; players</button>
	</section>`;
};

// ---------- drawing ----------
HOME.dashHTML = () => `${HOME.cardsHTML()}${HOME.petHTML()}${typeof TOUR !== 'undefined' ? TOUR.homeHTML() : ''}${HOME.groupHTML()}`;
HOME.draw = () => {
	const el = document.getElementById('homeDash');
	if (!el) return;
	el.innerHTML = HOME.dashHTML();
	el.classList.toggle('empty', !el.children.length);
	HOME.bind(el);
	HOME.pmdPartner(el);
};
HOME.bind = el => {
	el.querySelectorAll('[data-hcards]').forEach(b => b.onclick = () => { TCG.view.tab = b.dataset.hcards; TCG.view.set = null; TCG.open(); });
	if (el.querySelector('.hcshow')) TCG.bindShowcase(el.querySelector('.hcshow'), true);
	el.querySelectorAll('[data-hpet]').forEach(b => b.onclick = () => {
		if (b.dataset.hpet === 'pick') return GROUP.openProfile(ACCOUNT.profile.uid);
		const fav = HOME.fav(); PET.open(PET.ready ? null : fav);
	});
	el.querySelectorAll('[data-hgplayer]').forEach(b => b.onclick = () => GROUP.openProfile(b.dataset.hgplayer));
	el.querySelectorAll('[data-hgroup]').forEach(b => b.onclick = () => GROUP.open());
	if (typeof TOUR !== 'undefined') TOUR.homeBind(el);
};
// the partner section reads this device's copy of your pet; bring in the account's copy when it's newer
// (you played on another device), so the bars match what the pet screen shows
HOME.syncPet = async () => {
	const fav = HOME.fav();
	if (!fav || typeof PET === 'undefined' || PET.box || Date.now() - (HOME.petAt || 0) < 60e3) return;
	HOME.petAt = Date.now();
	try {
		const st = await PET.load(fav.s), mine = PET.local(fav.s);
		if (st && st.saved && (!mine || st.saved > (mine.saved || 0))) { localStorage.setItem('dr-pet:' + fav.s, JSON.stringify(st)); HOME.draw(); }
	} catch (e) { console.warn('home pet', e.code || e); }
};
// the partner with its animated sprite, when it has one (otherwise the game sprite stays)
HOME.pmdPartner = async el => {
	const img = el.querySelector('.hpetimg'), fav = HOME.fav();
	if (!img || !fav || typeof PMDPET === 'undefined') return;
	if (!PMDPET.list) { PMDPET.ready().then(() => { if (PMDPET.has(fav.s, !!fav.shiny)) HOME.draw(); }); return; }
	if (!PMDPET.has(fav.s, !!fav.shiny)) return;
	let p;
	try { p = await PMDPET.make(fav.s, !!fav.shiny); } catch (e) { return; } // keeps the game sprite
	if (!img.isConnected) return p.stop();
	const own = PET.local(fav.s), st = own ? PET.step(own) : null;
	const idle = p.A.Idle || { fh: 40 }, S = Math.max(2, Math.ceil(120 / idle.fh));
	p.el.className = 'hpetimg pmd';
	p.el.style.width = p.W * S + 'px'; p.el.style.height = p.H * S + 'px';
	p.el.style.marginBottom = -Math.round(p.footFromBottom * p.H * S) + 'px';
	img.replaceWith(p.el);
	if (st && st.sleeping) { p.play('Sleep'); return; }
	// stand around, now and then a little pace or hop
	const life = () => {
		if (!p.alive || !p.el.isConnected) return;
		const r = Math.random();
		if (r < 0.2 && p.has('Hop')) p.play('Hop', { once: true, dir: 0, then: () => p.play('Idle', { dir: 0 }) });
		else if (r < 0.45) { p.play('Walk', { dir: Math.random() < 0.5 ? 2 : 6 }); setTimeout(() => p.play('Idle', { dir: 0 }), 1600); }
		else p.play('Idle', { dir: 0 });
		setTimeout(life, 3000 + Math.random() * 4000);
	};
	setTimeout(life, 2500);
};
// called when the home screen is drawn: fetch the group's data now and then (it isn't watched live)
HOME.start = () => {
	HOME.draw();
	HOME.syncPet();
	if (HOME.signedIn() && Date.now() - HOME.groupAt > 2 * 60e3) {
		HOME.groupAt = Date.now();
		GROUP.load().then(() => { GROUP.loadedAt = Date.now(); HOME.draw(); }).catch(e => console.warn('home group', e.code || e));
	}
};
setInterval(() => { if (typeof MODE !== 'undefined' && MODE === 'menu' && !document.hidden) HOME.start(); }, 3 * 60e3);

// ---------- looks ----------
(function () {
	const css = document.createElement('style');
	css.textContent = `
#tcgBtn, #petBtn, #groupBtn { display: none !important; } /* these live on the home screen now */
.homedash { display: grid; grid-template-columns: 1.35fr 1fr 1fr; gap: 16px; margin-top: 16px; align-items: stretch; }
.homedash.empty { display: none; }
.homedash .homecard { padding: 16px 18px; gap: 8px; }
.hcrow { display: flex; gap: 14px; align-items: flex-start; flex: 1; }
.hcstats { flex: 1; display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.hcbp b { font: 400 30px 'Silkscreen', Nunito, sans-serif; color: var(--ink); }
.hcbp span { font-size: 13px; color: var(--dim); font-weight: 700; }
.hcfree { font-size: 13px; font-weight: 700; color: var(--dim); }
.hcfree.on { color: var(--good); }
.hcstreaks { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 2px; }
.hcstreaks .chip { font-size: 12px; padding: 3px 8px; box-shadow: none; border-width: 2px; cursor: default; }
.hcshow { display: flex; gap: 6px; flex: none; }
.hccard { padding: 0; border: 0; box-shadow: none; background: none; width: 74px; border-radius: 6px; transition: transform .15s; }
.hccard:hover:not(:disabled) { background: none; transform: translateY(-4px) rotate(-2deg); }
.hccard img { width: 100%; display: block; border-radius: 5px; box-shadow: 0 3px 10px rgba(0,0,0,.35); aspect-ratio: 63 / 88; object-fit: cover; }
.hcempty { width: 120px; text-align: center; padding: 26px 6px; border: 2px dashed var(--frame-in); border-radius: 8px; }
.hcbtns { display: flex; gap: 8px; flex-wrap: wrap; }
.hcbtns button { flex: 1; font-size: 14px; padding: 8px 10px; }
.hcbtns button.primary { font-size: 14px; flex: 1.6; }
.hpet { align-items: stretch; }
.hpetstage { position: relative; display: flex; align-items: flex-end; justify-content: center; height: 132px; padding: 0 0 6px; border: 0; box-shadow: none; border-radius: 10px;
	background: radial-gradient(ellipse 55% 16% at 50% 88%, rgba(0,0,0,.22), transparent 70%), linear-gradient(180deg, var(--box2), transparent); }
.hpetstage:hover:not(:disabled) { background: radial-gradient(ellipse 55% 16% at 50% 88%, rgba(0,0,0,.22), transparent 70%), linear-gradient(180deg, var(--hover), transparent); }
.hpetstage:active:not(:disabled) { transform: none; }
.hpetimg { max-height: 96px; max-width: 120px; image-rendering: pixelated; animation: hpetbob 2.4s ease-in-out infinite; }
.hpetimg.pmd { max-height: none; max-width: none; animation: none; }
.hpetstage { overflow: hidden; }
@keyframes hpetbob { 50% { transform: translateY(-4px); } }
.hpetmood { position: absolute; top: 6px; right: 8px; font: 700 12px Nunito, sans-serif; background: var(--pillbg); border: 2px solid var(--frame-in); border-radius: 999px; padding: 1px 8px; }
.hpbars { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 10px; }
.hpbar { display: flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 700; color: var(--dim); }
.hpbar span { width: 44px; }
.hpbar i { flex: 1; height: 7px; border-radius: 4px; background: var(--box2); border: 1px solid var(--frame-in); overflow: hidden; }
.hpbar b { display: block; height: 100%; background: var(--good); }
.hpbar b.low { background: var(--hi); }
.hphearts { color: var(--p2); letter-spacing: .1em; }
.hpetnone { display: flex; flex-direction: column; gap: 10px; flex: 1; justify-content: center; }
.hpet > .primary { font-size: 15px; padding: 8px; }
.hgsub { font: 400 11px 'Silkscreen', Nunito, sans-serif; color: var(--dim); margin-top: 2px; }
.hgonline { display: flex; flex-wrap: wrap; gap: 6px; }
.hgp { display: inline-flex; align-items: center; gap: 4px; font: 700 13px Nunito, sans-serif; padding: 2px 10px 2px 4px; border-width: 2px; box-shadow: none; border-radius: 999px; }
.hgp img { width: 26px; height: 26px; object-fit: contain; image-rendering: pixelated; }
.hgp::after { content: ''; width: 7px; height: 7px; border-radius: 50%; background: var(--good); margin-left: 2px; }
.hgres { display: flex; flex-direction: column; gap: 3px; font-size: 13px; }
.hgres div { display: flex; gap: 6px; align-items: baseline; flex-wrap: wrap; }
.hgres b { font-weight: 700; color: var(--dim); }
.hgres b.w { color: var(--ink); }
.hgres .note { margin-left: auto; }
.hgroup > button { margin-top: auto; font-size: 14px; padding: 8px; }
@media (max-width: 1100px) { .homedash { grid-template-columns: 1fr 1fr; } .hcards { grid-column: 1 / -1; } }
@media (max-width: 640px) { .homedash { grid-template-columns: minmax(0, 1fr); } .hcrow { flex-direction: column; } .hcshow { align-self: center; } .hccard { width: 84px; } }`;
	document.head.appendChild(css);
})();
