// And Then We Fight: your partner Pokémon as a pet (care ideas from TamaPoke: needs, berries, candy, poops, bath,
// sleep, the ball rally, the reaction test and the punching bag; no eggs, levels or evolution).
//
// Needs drop gently in real time and never below PET.FLOOR, so a pet left alone for days is a bit sad, never miserable.
// Each Pokémon you've had as partner keeps its own record (bond, favorite berry, best scores).
//   private:  members/{uid}/pets/{s}       the full record, only you can read it (also cached in localStorage 'dr-pet:<s>')
//   shared:   players/{uid}.pet            a snapshot friends use to show its mood (they work out the drop since then)
//             players/{uid}.hearts         friends' pets: +1 each, at most one every 30 s per player (see firestore.rules)
'use strict';
const PET = {
	FLOOR: 30,                                         // needs never drop below this on their own
	DRAIN: { food: 5, joy: 4, energy: 3, hyg: 3 },     // points per hour while awake (a quarter of that while asleep)
	SLEEP_GAIN: 120,                                   // energy per hour while asleep (2 a minute: empty to full in under an hour)
	POOP_EVERY: 4 * 3600e3,                            // a poop every 4 awake hours (if it has eaten), at most 3
	BOND_STEPS: [0, 50, 100, 150, 250, 400],           // bond points for 0..5 hearts (at 50 a day: days 1, 2, 3, 5, 8)
	OLD_STEPS: [0, 10, 40, 100, 200, 400],             // before 2026-12-28: a pet never shows fewer hearts than it had then
	BOND_DAY: 50,                                      // most bond points a day
	BERRIES: [{ n: 'Cheri Berry', i: 63, taste: 'spicy' }, { n: 'Oran Berry', i: 319, taste: 'bitter' }, { n: 'Pecha Berry', i: 333, taste: 'sweet' }],
	GAME_BOND: 5,                                      // bond for a minigame with any score (10 games fill a day)
	FRIEND_GAP: 10 * 60e3,                             // how often you can pet the same friend's Pokémon
	FRIEND_DAY: 2,                                     // pets that count per friend per day: each gives their partner +5 bond
	FRIEND_BOND: 5,                                    // bond per friend's pet (on top of the daily 50)
	FRIEND_BP: 25,                                     // BP for the one who pets, once a day per friend
	st: null, box: null, game: null, saveTimer: null,
};
// a bar counts as full only when it looks full: anything short of it can be topped up
PET.FULL = 99.5;
PET.clamp = v => Math.max(0, Math.min(100, v));
PET.fresh = (s, now = Date.now()) => ({ s, food: 80, joy: 80, energy: 80, hyg: 100, poops: 0, weight: 0, sleeping: false, t: now, poopT: now,
	bond: 0, bondDay: '', bondToday: 0, berryKnown: false, hi: { ball: 0, react: 0, bag: 0 }, seenHearts: null, petT: 0, saved: 0 });
// the favorite berry is fixed per Pokémon (hidden until it's fed one)
PET.favBerry = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 3; };

// time passing: works on a copy, so friends can run it on a snapshot too
PET.step = (src, now = Date.now()) => {
	const st = { ...src }, h = Math.max(0, (now - st.t) / 3600e3);
	if (!h) return st;
	const f = st.sleeping ? 0.25 : 1;
	const drop = (k, d) => { const v = st[k]; st[k] = Math.max(v - d, Math.min(v, PET.FLOOR)); };
	if (!st.sleeping) {
		const n = Math.floor((now - (st.poopT || st.t)) / PET.POOP_EVERY);
		if (n > 0) { if (st.food > 40) st.poops = Math.min(3, (st.poops || 0) + n); st.poopT = (st.poopT || st.t) + n * PET.POOP_EVERY; }
		drop('energy', (PET.DRAIN.energy + (st.weight > 50 ? 1.5 : 0)) * h);
	} else { st.energy = PET.clamp(st.energy + PET.SLEEP_GAIN * h); st.poopT = now; }
	drop('food', PET.DRAIN.food * h * f);
	drop('hyg', (PET.DRAIN.hyg + 1.5 * (st.poops || 0)) * h * f);
	drop('joy', (PET.DRAIN.joy + (st.food < 40 ? 2 : 0) + (st.hyg < 40 ? 2 : 0)) * h * f);
	st.weight = Math.max(0, (st.weight || 0) - 0.5 * h);
	st.t = now;
	return st;
};
PET.mood = st => {
	if (!st) return null;
	const low = Math.min(st.food, st.joy, st.energy, st.hyg);
	if (st.sleeping) return { k: 'sleep', e: '💤', t: 'Sleeping' };
	if (st.food < 45) return { k: 'hungry', e: '🍽️', t: 'Hungry' };
	if (st.hyg < 45 || st.poops >= 2) return { k: 'dirty', e: '🫧', t: 'Needs a bath' };
	if (st.energy < 35) return { k: 'tired', e: '🥱', t: 'Sleepy' };
	if (st.joy < 45) return { k: 'bored', e: '😕', t: 'Bored' };
	if (st.joy >= 75 && low >= 60) return { k: 'happy', e: '😊', t: 'Happy' };
	return { k: 'ok', e: '🙂', t: 'Content' };
};
// bond so far today and to the next heart
PET.bondLine = st => { const day = new Date().toDateString(), today = st.bondDay === day ? st.bondToday || 0 : 0, h = PET.hearts(st.bond || 0); return `💞 Bond today ${today}/${PET.BOND_DAY}` + (h < 5 ? ` · ${PET.BOND_STEPS[h + 1] - (st.bond || 0)} to the next heart` : ' · max bond'); };
PET.hearts = bond => PET.BOND_STEPS.filter(x => bond >= x).length - 1;
PET.addBond = (st, n) => {
	const day = new Date().toDateString();
	if (st.bondDay !== day) { st.bondDay = day; st.bondToday = 0; }
	const add = Math.max(0, Math.min(n, PET.BOND_DAY - st.bondToday));
	const before = PET.hearts(st.bond);
	st.bondToday += add; st.bond += add;
	if (add > 0 && st === PET.st) setTimeout(() => PET.float(`+${add} bond`, undefined, undefined, 'bondplus'), 250); // shown as it grows
	if (add > 0 && typeof BADGES !== 'undefined') BADGES.care(); // a day of caring for your partner (badges)
	if (typeof BOND !== 'undefined' && PET.hearts(st.bond) >= BOND.MAX) BOND.check(st); // max bond: a Bond Card
	if (PET.hearts(st.bond) > before && typeof TCG !== 'undefined' && TCG.petHearts) TCG.petHearts(st.s, PET.hearts(st.bond)); // free packs for a new heart
	return add;
};

// ---------- saving ----------
PET.me = () => (typeof GROUP !== 'undefined' && GROUP.on() ? ACCOUNT.profile.uid : null);
PET.local = s => { try { return JSON.parse(localStorage.getItem('dr-pet:' + s)); } catch { return null; } };
PET.load = async s => {
	let best = PET.local(s);
	const uid = PET.me();
	if (uid) try {
		const d = (await ACCOUNT.db.doc(`members/${uid}/pets/${s}`).get()).data();
		if (d && (!best || (d.saved || 0) > (best.saved || 0))) best = d;
	} catch (e) { console.warn('pet load', e.code || e); }
	const st = { ...PET.fresh(s), ...(best || {}), hi: { ball: 0, react: 0, bag: 0, ...((best && best.hi) || {}) }, s };
	// gifts from the admin: a partner that already has its Bond Card goes straight to max bond (its heart rewards follow as usual)
	// the hearts moved on 2026-12-28: a pet that had more hearts under the old steps gets the bond for them now (once)
	if (!st.steps2) {
		const old = PET.OLD_STEPS.filter(x => (st.bond || 0) >= x).length - 1;
		if (PET.hearts(st.bond || 0) < old) st.bond = PET.BOND_STEPS[old];
		st.steps2 = true;
	}
	const gift = uid && (PET.GIFTS[uid] || {})[s];
	if (gift && (st.bond || 0) < gift) { st.bond = gift; st.gifted = true; }
	return st;
};
// ⚙ Adjust from the admin: set a partner's bond (its heart rewards follow when it goes up, as if earned)
PET.adminSet = async (s, bond, why) => {
	const st = PET.st && PET.st.s === s ? PET.st : await PET.load(s), before = PET.hearts(st.bond || 0);
	st.bond = Math.max(0, Math.min(PET.BOND_STEPS[5], bond));
	st.saved = Date.now();
	localStorage.setItem('dr-pet:' + s, JSON.stringify(st));
	const uid = PET.me();
	if (uid) { await ACCOUNT.db.doc(`members/${uid}/pets/${s}`).set(JSON.parse(JSON.stringify(st))); GROUP.saveLook({ pet: PET.snapshot(st) }).catch(() => {}); }
	const h = PET.hearts(st.bond);
	if (h > before && typeof TCG !== 'undefined' && TCG.petHearts) TCG.petHearts(s, h);
	if (typeof BOND !== 'undefined' && h >= 5) BOND.check(st);
	if (PET.st === st && typeof PET.drawBars === 'function') try { PET.drawBars(); } catch { /* not on screen */ }
	toast(`💞 ${why}: ${st.n || s} is at ${h}♥ now.`);
};
PET.GIFTS = { lDnMrIfmWPZDt8rdgfQOYvRNt643: { mew: 400 } }; // MEI's Mew (its 1-of-1 card came first)
PET.snapshot = st => {
	const r = v => Math.round(v * 10) / 10;
	return { s: st.s, food: r(st.food), joy: r(st.joy), energy: r(st.energy), hyg: r(st.hyg), poops: st.poops, weight: r(st.weight), sleeping: !!st.sleeping, t: st.t, poopT: st.poopT, bond: st.bond || 0 };
};
PET.save = (now) => {
	const st = PET.st;
	if (!st) return;
	st.saved = Date.now();
	localStorage.setItem('dr-pet:' + st.s, JSON.stringify(st));
	clearTimeout(PET.saveTimer);
	const write = () => {
		const uid = PET.me();
		if (!uid) return;
		ACCOUNT.db.doc(`members/${uid}/pets/${st.s}`).set(JSON.parse(JSON.stringify(st))).catch(e => console.warn('pet save', e.code || e));
		GROUP.saveLook({ pet: PET.snapshot(st) }).catch(e => console.warn('pet share', e.code || e));
	};
	if (now) write(); else PET.saveTimer = setTimeout(write, 1500);
};

// ---------- sound: its cry (uses the sound-effects volume) ----------
PET.soundOn = () => VOL.get('fx') > 0;
PET.cry = s => {
	if (!PET.soundOn()) return;
	const id = x => String(x).toLowerCase().replace(/[^a-z0-9]/g, '');
	const tries = [...new Set([id(s), id(String(s).split('-')[0])])];
	const vol = Math.min(1, 0.6 * VOL.rel('fx'));
	const play = i => { if (i >= tries.length || !vol) return; const a = new Audio(`${SD_COPY}audio/cries/${tries[i]}.mp3`); a.volume = vol; a.onerror = () => play(i + 1); a.play().catch(() => {}); };
	play(0);
};

// ---------- the pet screen ----------
PET.isNight = () => { const h = new Date().getHours(); return h >= 19 || h < 6; };
PET.open = async (fav) => {
	fav = fav || (typeof GROUP !== 'undefined' && PET.me() ? GROUP.lookOf(PET.me()).fav : null);
	if (!fav || !fav.s) { toast('Choose a partner Pokémon on your profile first.'); return; }
	document.querySelectorAll('.modal.petm').forEach(m => m.remove());
	const box = PET.box = document.createElement('div');
	box.className = 'modal petm';
	box.innerHTML = '<div class="panel modal-card petcard" role="dialog" aria-label="Your Pokémon"><div class="sub center" style="padding:30px">Loading…</div></div>';
	box.onclick = ev => { if (ev.target === box) PET.close(); };
	document.body.appendChild(box);
	if (typeof PMDPET !== 'undefined') await PMDPET.ready();
	let st = await PET.load(fav.s);
	st = PET.step(st);
	st.n = fav.n || st.n || fav.s; st.shiny = !!fav.shiny;
	PET.st = st;
	// friends' pets since you last looked
	const look = typeof GROUP !== 'undefined' ? GROUP.lookOf(PET.me()) : {};
	const hearts = Number(look.hearts) || 0;
	let gift = 0;
	if (st.seenHearts === null || st.seenHearts === undefined) st.seenHearts = hearts;
	else if (hearts > st.seenHearts) { gift = hearts - st.seenHearts; st.seenHearts = hearts; st.joy = PET.clamp(st.joy + Math.min(15, gift * 3)); PET.friendBond(st, gift); }
	PET.draw();
	PET.save(true);
	if (typeof TCG !== 'undefined' && TCG.petVisit) { TCG.petVisit().then(() => { TCG.petHearts(st.s, PET.hearts(st.bond)); PET.drawBars(); }).catch(e => console.warn('pet rewards', e)); }
	for (const k of ['ball', 'react', 'bag']) PET.shareBest(k, st.hi[k]); // scores from before the Pets tab existed
	if (st.gifted) { delete st.gifted; PET.save(true); if (typeof BADGES !== 'undefined') BADGES.soon(); setTimeout(() => PET.say(`💖 ${st.n} is at max bond! Its Bond Card is already in your binder, so the 5th heart is yours.`, 5000), gift ? 4200 : 300); }
	if (gift) PET.say(`💕 Friends petted ${st.n} ${gift === 1 ? 'once' : gift + ' times'} while you were away${st.friendGot ? ` (+${st.friendGot} bond)` : ''}.`, 4000);
	delete st.friendGot;
	PET.cry(st.s);
	clearInterval(PET.tickTimer);
	PET.tickTimer = setInterval(() => { if (!PET.box || !document.body.contains(PET.box)) return clearInterval(PET.tickTimer); if (PET.game) return; PET.st = PET.step(PET.st); PET.drawBars(); }, 5e3);
	PET.keys = ev => { if (ev.key === 'Escape') PET.close(); };
	document.addEventListener('keydown', PET.keys);
};
PET.close = () => {
	if (PET.game) PET.game.stop(true);
	PET.save(true);
	clearInterval(PET.tickTimer);
	document.removeEventListener('keydown', PET.keys);
	if (PET.pmd) PET.pmd.stop();
	PET.pmd = null; clearTimeout(PET.wanderT); cancelAnimationFrame(PET.walkRaf);
	if (PET.box) PET.box.remove();
	PET.box = null;
	PET.refreshButton();
};
PET.bar = (k, icon, name, v) => `<div class="pbar" data-k="${k}" title="${name}: ${Math.round(v)}"><span class="pbi">${icon}</span><span class="pbn">${name}</span><span class="pbt"><i style="width:${v}%;background:${v >= 60 ? '#58d858' : v >= 40 ? '#f8d030' : '#f85838'}"></i></span></div>`;
PET.draw = () => {
	const st = PET.st, e = GROUP.esc, card = PET.box.querySelector('.petcard');
	const berry = PET.BERRIES[PET.favBerry(st.s)];
	const night = PET.isNight();
	card.innerHTML = `
		<div class="pethead">
			<div><h2>${st.shiny ? '✨ ' : ''}${e(st.n)}</h2><div class="petsub"><span class="pethearts" title="Bond: grows a little with each bit of care (up to ${PET.BOND_DAY} a day)">${'♥'.repeat(PET.hearts(st.bond))}<span class="off">${'♥'.repeat(5 - PET.hearts(st.bond))}</span></span> <span class="petmood"></span></div><div class="petbondday" title="Bond grows with care: minigames +5, favorite berry +3, bath +2, other care +1 (up to ${PET.BOND_DAY} a day). Hearts at ${PET.BOND_STEPS.slice(1).join(' / ')} bond.">${PET.bondLine(st)}</div>${typeof BOND !== 'undefined' && BOND.status(st.s) ? `<div class="petbond">${BOND.status(st.s)}</div>` : ''}</div>
			<div class="petbtns">${VOL.button('fx', ['fx', 'music'], 'chip')}<button class="chip" id="petClose" aria-label="Close">✕</button></div>
		</div>
		<div class="petstage ${night ? 'night' : ''} ${st.sleeping ? 'asleep' : ''}" style="background-image:url('${SD_COPY}sprites/gen6bgs/${night ? 'bg-darkmeadow' : 'bg-meadow'}.jpg')">
			<div class="petpoops"></div>
			<div class="petwrap"><button class="petmonbtn" aria-label="Pet ${e(st.n)}">${sprite({ s: st.s, shiny: st.shiny }, 'petmon')}</button><div class="petzz">z<span>z</span><span>Z</span></div></div>
			<div class="petlayer"></div>
			<div class="petmsg"></div>
		</div>
		<div class="petbars"></div>
		<div class="pethappy"></div>
		<div class="petacts">
			<div class="petgroup"><span class="petlbl">Feed</span>${PET.BERRIES.map((b, i) => `<button class="petact" data-berry="${i}" title="${b.n}${st.berryKnown && PET.favBerry(st.s) === i ? ' (its favorite!)' : ''}"><span class="iicon" style="background-position:-${(b.i % 16) * 24}px -${Math.floor(b.i / 16) * 24}px"></span>${st.berryKnown && PET.favBerry(st.s) === i ? '<b class="favmark">♥</b>' : ''}</button>`).join('')}<button class="petact" data-act="candy" title="Candy: a treat. Very happy, but it adds weight.">🍬</button></div>
			<div class="petgroup"><span class="petlbl">Care</span><button class="petact" data-act="bath" title="Bath: cleans it and any poops">🫧</button><button class="petact" data-act="light" title="${st.sleeping ? 'Wake it up' : 'Lights out: let it sleep'}">${st.sleeping ? '☀️' : '🌙'}</button></div>
			<div class="petgroup"><span class="petlbl">Play</span><button class="petact" data-game="ball" title="Ball rally: keep the ball in the air">⚽</button><button class="petact" data-game="react" title="Reaction test: tap the berries before they vanish">🎯</button><button class="petact" data-game="bag" title="Punching bag: as many hits as you can in 10 seconds">🥊</button></div>
		</div>
		<div class="petfoot note">
			<span>${st.berryKnown ? `Favorite berry: <b>${berry.n}</b>` : 'Favorite berry: <b>???</b> (try them all)'}</span>
			<span>Best: ⚽ ${st.hi.ball} · 🎯 ${st.hi.react} · 🥊 ${st.hi.bag}</span>
		</div>`;
	const q = s => card.querySelector(s);
	q('#petClose').onclick = PET.close;
	VOL.bind(PET.box);
	q('.petmonbtn').onclick = ev => { if (!PET.pmd || PET.pmdHit(ev)) PET.caress(ev); };
	PET.mountPmd();
	card.querySelectorAll('[data-berry]').forEach(b => b.onclick = () => PET.feed(Number(b.dataset.berry), b));
	q('[data-act="candy"]').onclick = ev => PET.candy(ev.currentTarget);
	q('[data-act="bath"]').onclick = PET.bath;
	q('[data-act="light"]').onclick = PET.light;
	card.querySelectorAll('[data-game]').forEach(b => b.onclick = () => PET.play(b.dataset.game));
	PET.drawBars();
};
PET.drawBars = () => {
	if (!PET.box) return;
	const st = PET.st, card = PET.box.querySelector('.petcard'), m = PET.mood(st);
	card.querySelector('.petbars').innerHTML = PET.bar('food', '🍎', 'Food', st.food) + PET.bar('joy', '😊', 'Joy', st.joy) + PET.bar('energy', '⚡', 'Energy', st.energy) + PET.bar('hyg', '🫧', 'Clean', st.hyg);
	card.querySelector('.petmood').textContent = `${m.e} ${m.t}`;
	const ph = card.querySelector('.pethearts'), h = PET.hearts(st.bond);
	if (ph) ph.innerHTML = `${'♥'.repeat(h)}<span class="off">${'♥'.repeat(5 - h)}</span>`;
	const bt = card.querySelector('.petbondday');
	if (bt) bt.textContent = PET.bondLine(st);
	// once a day, a happy partner gives Battle Points (more with more hearts)
	const hb = card.querySelector('.pethappy');
	if (hb) {
		const ready = typeof TCG !== 'undefined' && TCG.petHappyReady && TCG.petHappyReady(), amt = ready ? TCG.petHappyBP(PET.hearts(st.bond)) : 0;
		const want = !ready ? '' : m.k === 'happy' ? `<button class="chip primary" id="petHappy">😊 Happy bonus: +${amt} BP</button>` : `<span class="note" title="Keep it fed, clean, rested and cheerful">😊 Make it happy for +${amt} BP today</span>`;
		if (hb.dataset.v !== want) { hb.dataset.v = want; hb.innerHTML = want; const b = hb.querySelector('#petHappy'); if (b) b.onclick = () => { TCG.petHappy(PET.hearts(PET.st.bond)); PET.drawBars(); }; }
	}
	const mon = card.querySelector('.petmon');
	if (mon) mon.style.setProperty('--wide', String(1 + Math.max(0, st.weight - 40) / 300));
	card.querySelector('.petwrap').classList.toggle('sad', ['hungry', 'dirty', 'bored'].includes(m.k));
	card.querySelector('.petwrap').classList.toggle('chubby', st.weight > 50);
	const poops = card.querySelector('.petpoops');
	poops.innerHTML = Array.from({ length: st.poops || 0 }, (_, i) => `<button class="petpoop" style="left:${[14, 76, 26][i]}%" title="Clean it up" aria-label="Clean up">💩</button>`).join('');
	poops.querySelectorAll('.petpoop').forEach(b => b.onclick = ev => { ev.stopPropagation(); PET.st.poops = Math.max(0, PET.st.poops - 1); PET.st.hyg = PET.clamp(PET.st.hyg + 5); PET.addBond(PET.st, 1); PET.drawBars(); PET.save(); });
};
// ---------- animated sprites (pet-pmd.js): it walks around, idles, eats, sleeps, hops… ----------
PET.mountPmd = async () => {
	if (PET.pmd) PET.pmd.stop();
	PET.pmd = null;
	clearTimeout(PET.wanderT); cancelAnimationFrame(PET.walkRaf);
	const st = PET.st, btn = PET.box.querySelector('.petmonbtn');
	if (typeof PMDPET === 'undefined' || !PMDPET.has(st.s, st.shiny) || !btn) return;
	let p;
	try { p = await PMDPET.make(st.s, st.shiny); } catch (e) { console.warn('pet sprite', e); return; } // keeps the game sprite
	if (!PET.box || !btn.isConnected || PET.st !== st) return p.stop(); // closed or redrawn meanwhile
	const stage = PET.box.querySelector('.petstage'), wrap = PET.box.querySelector('.petwrap');
	// size: whole pixels, a good part of the stage tall for its idle pose
	const idle = p.A.Idle || { fh: 40 };
	const S = Math.max(2, Math.floor(stage.clientHeight * 0.85 / idle.fh));
	p.el.className = 'petmon pmd';
	p.el.style.width = p.W * S + 'px'; p.el.style.height = p.H * S + 'px';
	p.el.style.marginBottom = -Math.round(p.footFromBottom * p.H * S) + 'px';
	btn.innerHTML = ''; btn.appendChild(p.el);
	wrap.classList.add('pmdwrap');
	PET.pmd = p; PET.pmdS = S; PET.pmdX = 50; PET.pmdBusy = 0;
	PET.wander();
	PET.drawBars();
};
// a tap counts only on the Pokémon itself, not on the empty space around it in its (large) frame
PET.pmdHit = ev => {
	const c = PET.pmd.el, r = c.getBoundingClientRect();
	const x = Math.floor((ev.clientX - r.left) / r.width * c.width), y = Math.floor((ev.clientY - r.top) / r.height * c.height);
	if (!ev.clientX && !ev.clientY) return true; // keyboard
	try {
		const pad = 3, d = c.getContext('2d').getImageData(Math.max(0, x - pad), Math.max(0, y - pad), pad * 2 + 1, pad * 2 + 1).data;
		for (let i = 3; i < d.length; i += 4) if (d[i] > 40) return true;
	} catch { return true; }
	return false;
};
// one-off reactions: returns true when it has its own animation for it
PET.pmdAct = (cls, ms) => {
	const p = PET.pmd, map = { hop: ['Hop', 'Pose'], eat: ['Eat', 'Nod', 'Charge'], punch: ['Strike', 'Attack'], shake: ['Cringe', 'Hurt'], wiggle: ['Rotate', 'Hop'] };
	const name = (map[cls] || []).find(n => p.has(n));
	if (!name) return false;
	cancelAnimationFrame(PET.walkRaf);
	const len = Math.max(ms, p.length(name));
	PET.pmdBusy = Date.now() + len;
	const loop = () => p.play(name, { once: true, dir: 0, then: () => (Date.now() < PET.pmdBusy - 80 ? loop() : PET.wander(true)) });
	loop();
	if (cls === 'shake') { const w = PET.box.querySelector('.petwrap'); w.classList.remove('shake'); void w.offsetWidth; w.classList.add('shake'); setTimeout(() => w.classList.remove('shake'), ms); }
	return true;
};
// daily life: stand around (idle), now and then walk somewhere else, sleep when the lights are out
PET.wander = (soon = false) => {
	const p = PET.pmd;
	clearTimeout(PET.wanderT); cancelAnimationFrame(PET.walkRaf);
	if (!p || !p.alive || !PET.box) return;
	const st = PET.st, wrap = PET.box.querySelector('.petwrap');
	if (Date.now() < PET.pmdBusy) { PET.wanderT = setTimeout(PET.wander, PET.pmdBusy - Date.now()); return; }
	if (st.sleeping) { p.play('Sleep'); PET.wanderT = setTimeout(PET.wander, 1500); return; }
	if (PET.game) { // games happen in the middle; it looks at the ball
		PET.pmdX = 50; wrap.style.left = '50%';
		p.play('Idle', { dir: wrap.classList.contains('lookright') ? PMDPET.DIR.right : wrap.classList.contains('lookleft') ? PMDPET.DIR.left : 0 });
		PET.wanderT = setTimeout(PET.wander, 300); return;
	}
	const m = PET.mood(st);
	p.play('Idle', { dir: 0 });
	const rest = (soon ? 1200 : 2500) + Math.random() * (m && m.k === 'tired' ? 7000 : 4000);
	PET.wanderT = setTimeout(() => {
		if (!PET.pmd || PET.st.sleeping || PET.game || Date.now() < PET.pmdBusy) return PET.wander();
		const mood = PET.mood(PET.st);
		// happy: sometimes a little hop or pose on the spot
		if (mood.k === 'happy' && Math.random() < 0.25) { const n = p.has('Pose') ? 'Pose' : 'Hop'; PET.pmdBusy = Date.now() + p.length(n); p.play(n, { once: true, dir: 0, then: () => PET.wander() }); return; }
		PET.walkTo(18 + Math.random() * 64);
	}, rest);
};
PET.walkTo = target => {
	const p = PET.pmd, wrap = PET.box && PET.box.querySelector('.petwrap'), stage = PET.box && PET.box.querySelector('.petstage');
	if (!p || !wrap) return;
	if (Math.abs(target - PET.pmdX) < 12) target = PET.pmdX < 50 ? PET.pmdX + 25 : PET.pmdX - 25;
	const right = target > PET.pmdX, slow = ['tired', 'hungry', 'bored'].includes(PET.mood(PET.st).k);
	p.play('Walk', { dir: right ? PMDPET.DIR.right : PMDPET.DIR.left, speed: slow ? 0.7 : 1 });
	const pxPerSec = 14 * PET.pmdS * (slow ? 0.7 : 1);
	let last = 0;
	const step = now => {
		if (!PET.pmd || !PET.box || PET.st.sleeping || PET.game || Date.now() < PET.pmdBusy) return PET.wander();
		const dt = last ? Math.min(0.1, (now - last) / 1000) : 0; last = now;
		const d = pxPerSec * dt / stage.clientWidth * 100;
		PET.pmdX = right ? Math.min(target, PET.pmdX + d) : Math.max(target, PET.pmdX - d);
		wrap.style.left = PET.pmdX + '%';
		if (PET.pmdX === target) return PET.wander();
		PET.walkRaf = requestAnimationFrame(step);
	};
	PET.walkRaf = requestAnimationFrame(step);
};
PET.say = (text, ms = 2200) => {
	if (!PET.box) return;
	const m = PET.box.querySelector('.petmsg');
	m.textContent = text; m.classList.add('on');
	clearTimeout(PET.sayTimer);
	PET.sayTimer = setTimeout(() => m.classList.remove('on'), ms);
};
PET.anim = (cls, ms = 900) => {
	const w = PET.box && PET.box.querySelector('.petwrap');
	if (!w) return;
	if (PET.pmd && PET.pmdAct(cls, ms)) return; // its own animation (hop, eat, attack…) instead of the bounce
	w.classList.remove(cls); void w.offsetWidth; w.classList.add(cls);
	setTimeout(() => w.classList.remove(cls), ms);
};
PET.float = (text, x, y, cls = '') => {
	const stage = PET.box && PET.box.querySelector('.petstage');
	if (!stage) return;
	const r = stage.getBoundingClientRect(), f = document.createElement('span');
	f.className = 'petfloat ' + cls; f.textContent = text;
	f.style.left = (x === undefined ? r.width / 2 : x - r.left) + 'px';
	f.style.top = (y === undefined ? r.height * 0.5 : y - r.top) + 'px';
	stage.appendChild(f);
	setTimeout(() => f.remove(), 1300);
};
PET.awake = () => {
	if (PET.game) return false;
	if (PET.st.sleeping) { PET.say(`Shh… ${PET.st.n} is asleep. Turn the light on first.`); return false; }
	return true;
};
PET.after = () => { PET.drawBars(); PET.save(); };

// ---------- care ----------
PET.caress = ev => {
	const st = PET.st;
	if (PET.game) return;
	for (let i = 0; i < 3; i++) setTimeout(() => PET.float('♥', ev.clientX + (Math.random() * 40 - 20), ev.clientY - 10, 'heart'), i * 120);
	if (st.sleeping) { PET.say(`Zzz… it smiles in its sleep. ${PET.restText(st)}`); return; }
	PET.anim('hop', 600);
	// every pet counts (a short pause between them so mashing doesn't fill it in a second); the cry plays now and then
	if (Date.now() - (st.petT || 0) > 1500) {
		const before = st.joy;
		st.joy = PET.clamp(st.joy + 4);
		if (Date.now() - (st.cryT || 0) > 15e3) { st.cryT = Date.now(); PET.cry(st.s); PET.addBond(st, 1); }
		st.petT = Date.now();
		PET.float(st.joy > before ? `+${Math.round(st.joy - before)} Joy` : 'So happy!', ev.clientX, ev.clientY - 40, 'plus');
	}
	PET.after();
};
PET.feed = (i, btn) => {
	const st = PET.st;
	if (!PET.awake()) return;
	if (st.food >= PET.FULL) { PET.anim('shake', 600); PET.say(`${st.n} is full!`); return; }
	const fav = PET.favBerry(st.s) === i, b = PET.BERRIES[i];
	PET.fly(btn);
	setTimeout(() => {
		PET.anim('eat', 1200);
		if (fav) {
			st.food = PET.clamp(st.food + 35); st.joy = PET.clamp(st.joy + 10); PET.addBond(st, 3);
			const first = !st.berryKnown; st.berryKnown = true;
			if (first) { PET.draw(); PET.anim('eat', 1200); }
			PET.float('♥', undefined, undefined, 'heart big');
			PET.say(first ? `${st.n} loves ${b.n}s! That's its favorite.` : `${st.n} loves ${b.n}s!`, 3000);
		} else { st.food = PET.clamp(st.food + 25); PET.addBond(st, 1); PET.say(`Munch munch. ${b.taste[0].toUpperCase() + b.taste.slice(1)}!`); }
		PET.after();
	}, 450);
};
PET.candy = btn => {
	const st = PET.st;
	if (!PET.awake()) return;
	if (st.food >= PET.FULL) { PET.anim('shake', 600); PET.say(`${st.n} is full!`); return; }
	PET.fly(btn, '🍬');
	setTimeout(() => {
		PET.anim('eat', 1200);
		st.food = PET.clamp(st.food + 10); st.joy = PET.clamp(st.joy + 12); st.weight = Math.min(100, st.weight + 12); PET.addBond(st, 1);
		PET.say(st.weight > 50 ? 'Yum! (It\'s getting a little round. Playing burns it off.)' : 'Yum! A treat!');
		PET.after();
	}, 450);
};
// a berry/candy flies from its button to the Pokémon
PET.fly = (btn, emoji) => {
	const stage = PET.box.querySelector('.petstage'), mon = PET.box.querySelector('.petmon');
	if (!btn || !mon) return;
	const a = btn.getBoundingClientRect(), b = mon.getBoundingClientRect(), s = stage.getBoundingClientRect();
	const f = document.createElement('span');
	f.className = 'petfly';
	f.innerHTML = emoji || btn.querySelector('.iicon').outerHTML;
	f.style.left = (a.left + a.width / 2 - s.left) + 'px'; f.style.top = (a.top - s.top) + 'px';
	stage.appendChild(f);
	requestAnimationFrame(() => { f.style.left = (b.left + b.width / 2 - s.left) + 'px'; f.style.top = (b.top + b.height * 0.45 - s.top) + 'px'; f.style.opacity = '.2'; f.style.transform = 'translate(-50%,-50%) scale(.5)'; });
	setTimeout(() => f.remove(), 500);
};
PET.bath = () => {
	const st = PET.st;
	if (!PET.awake()) return;
	if (!st.poops && st.hyg >= PET.FULL) { PET.say(`${st.n} is already squeaky clean.`); return; }
	const layer = PET.box.querySelector('.petlayer');
	layer.innerHTML = Array.from({ length: 18 }, () => `<i class="bubble" style="left:${20 + Math.random() * 60}%;bottom:${8 + Math.random() * 40}%;animation-delay:${Math.random() * 0.9}s;--sz:${14 + Math.random() * 26}px"></i>`).join('');
	PET.anim('wiggle', 1800);
	PET.game = { stop() {} };
	setTimeout(() => {
		PET.game = null; layer.innerHTML = '';
		st.poops = 0; st.hyg = 100; st.joy = PET.clamp(st.joy + 3); PET.addBond(st, 2);
		PET.say('All clean! ✨'); PET.float('✨');
		PET.after();
	}, 2000);
};
PET.restText = st => { const m = Math.ceil((100 - st.energy) / PET.SLEEP_GAIN * 60); return m <= 0 ? 'It\'s already fully rested.' : `Fully rested in about ${m} min.`; };
PET.light = () => {
	const st = PET.st;
	if (PET.game) return;
	st.sleeping = !st.sleeping;
	if (!st.sleeping) PET.cry(st.s);
	PET.box.querySelector('.petstage').classList.toggle('asleep', st.sleeping);
	const b = PET.box.querySelector('[data-act="light"]');
	b.textContent = st.sleeping ? '☀️' : '🌙'; b.title = st.sleeping ? 'Wake it up' : 'Lights out: let it sleep';
	PET.say(st.sleeping ? `Good night, ${st.n}. ${PET.restText(st)}` : `Good morning, ${st.n}!`, 3200);
	if (PET.pmd) PET.wander(true);
	PET.after();
};

// your best score in each game across all your Pokémon, for the group's Pets tab
PET.shareBest = (kind, score) => {
	const uid = PET.me();
	if (!uid || !score) return;
	const look = GROUP.lookOf(uid), cur = (look.petBest && look.petBest[kind]) || null;
	if (cur && cur.v >= score) return;
	const petBest = { ...(look.petBest || {}), [kind]: { v: score, s: PET.st.s, n: PET.st.n || PET.st.s, shiny: !!PET.st.shiny } };
	look.petBest = petBest; // so a second best in the same moment builds on this one
	GROUP.saveLook({ petBest }).catch(e => console.warn('pet best', e.code || e));
};

// ---------- games ----------
PET.play = kind => {
	const st = PET.st;
	if (!PET.awake()) return;
	if (st.energy < 10) { PET.anim('shake', 600); PET.say(`${st.n} is too tired to play. Let it sleep a bit.`); return; }
	PET.box.querySelector('.petcard').classList.add('gaming');
	PET[kind + 'Game']();
};
PET.endGame = (kind, score, joy, energy, weight, label) => {
	const st = PET.st;
	PET.game = null;
	PET.box && PET.box.querySelector('.petcard').classList.remove('gaming');
	const best = score > (st.hi[kind] || 0);
	if (best) st.hi[kind] = score;
	PET.shareBest(kind, score);
	st.joy = PET.clamp(st.joy + joy); st.energy = PET.clamp(st.energy - energy); st.weight = Math.max(0, st.weight - weight);
	if (score) PET.addBond(st, PET.GAME_BOND);
	PET.draw();
	if (score) PET.anim('hop', 600);
	PET.say(`${label}${best && score ? ' New best!' : ''}${joy ? ` (+${joy} joy)` : ''}`, 3200);
	PET.save();
};
PET.gameShell = (title, onStop) => {
	const layer = PET.box.querySelector('.petlayer');
	layer.innerHTML = `<div class="gamehud"><span class="ghs">${title}</span><b class="gscore">0</b><button class="chip gstop">Stop</button></div>`;
	layer.querySelector('.gstop').onclick = ev => { ev.stopPropagation(); onStop(); };
	return { layer, score: v => { layer.querySelector('.gscore').textContent = v; }, hud: t => { layer.querySelector('.ghs').textContent = t; } };
};
// keep the Poké Ball in the air: tap it to bounce it
PET.ballGame = () => {
	const stage = PET.box.querySelector('.petstage'), W = () => stage.clientWidth, H = () => stage.clientHeight;
	let rally = 0, x = W() / 2, y = 30, vx = (Math.random() - 0.5) * 80, vy = 0, last = 0, raf = 0, over = false;
	const shell = PET.gameShell('Tap the ball!', () => stop());
	const ball = document.createElement('div'); ball.className = 'pball'; shell.layer.appendChild(ball);
	const R = 22, G = () => 700 * Math.max(0.8, H() / 340);
	const stop = (quiet) => {
		if (over) return; over = true; cancelAnimationFrame(raf); stage.removeEventListener('pointerdown', hit);
		shell.layer.innerHTML = '';
		if (!quiet) PET.endGame('ball', rally, rally ? Math.min(35, 5 + 2 * rally) : 0, 2, 3, `Rally of ${rally}!`); else PET.game = null;
	};
	const hit = ev => {
		const r = stage.getBoundingClientRect(), px = ev.clientX - r.left, py = ev.clientY - r.top;
		if (Math.hypot(px - x, py - y) > R + 34) return;
		ev.preventDefault();
		vy = -Math.min(760, 470 + rally * 9) * Math.max(0.85, H() / 340); vx = (x - px) * 7 + (Math.random() - 0.5) * 120;
		rally++; shell.score(rally); shell.hud('Rally');
		PET.anim('hop', 500);
	};
	const frame = t => {
		const dt = last ? Math.min(0.04, (t - last) / 1000) : 0; last = t;
		vy += G() * dt; x += vx * dt; y += vy * dt;
		if (x < R) { x = R; vx = Math.abs(vx); } if (x > W() - R) { x = W() - R; vx = -Math.abs(vx); }
		if (y < R) { y = R; vy = Math.abs(vy) * 0.5; }
		ball.style.transform = `translate(${x - R}px, ${y - R}px) rotate(${x * 2}deg)`;
		const mon = PET.box && PET.box.querySelector('.petwrap'); if (mon) mon.classList.toggle('lookright', x > W() / 2);
		if (y > H() - 8 - R) return stop();
		raf = requestAnimationFrame(frame);
	};
	stage.addEventListener('pointerdown', hit);
	PET.game = { stop };
	raf = requestAnimationFrame(frame);
};
// a berry appears and shrinks away; tap it in time. The window gets shorter as you go; 3 misses or 20 seconds ends it.
PET.reactGame = () => {
	const stage = PET.box.querySelector('.petstage');
	let hits = 0, miss = 0, win = 1500, over = false, timer = 0, spawnT = 0, cur = null;
	const shell = PET.gameShell('Tap the berries!', () => stop());
	const end = Date.now() + 20e3;
	const stop = (quiet) => {
		if (over) return; over = true; clearTimeout(timer); clearTimeout(spawnT); clearInterval(clock);
		shell.layer.innerHTML = '';
		if (!quiet) PET.endGame('react', hits, hits ? Math.min(25, 3 + hits) : 0, 2, 2, `${hits} caught!`); else PET.game = null;
	};
	const clock = setInterval(() => { const left = Math.ceil((end - Date.now()) / 1000); shell.hud(`${'✕'.repeat(miss)}${'○'.repeat(3 - miss)}  ${Math.max(0, left)}s`); if (left <= 0) stop(); }, 250);
	const spawn = () => {
		if (over) return;
		const b = PET.BERRIES[Math.floor(Math.random() * 3)];
		cur = document.createElement('button');
		cur.className = 'ptarget';
		cur.style.left = (10 + Math.random() * 80) + '%'; cur.style.top = (22 + Math.random() * 50) + '%';
		cur.style.setProperty('--win', win + 'ms');
		cur.innerHTML = `<span class="iicon" style="background-position:-${(b.i % 16) * 24}px -${Math.floor(b.i / 16) * 24}px"></span>`;
		cur.setAttribute('aria-label', 'Catch');
		const me = cur;
		me.onpointerdown = ev => {
			ev.preventDefault(); ev.stopPropagation();
			if (over || me.done) return; me.done = true; clearTimeout(timer);
			hits++; shell.score(hits); win = Math.max(550, win * 0.95);
			PET.float('+1', ev.clientX, ev.clientY, 'plus'); me.remove();
			spawnT = setTimeout(spawn, 250);
		};
		shell.layer.appendChild(me);
		timer = setTimeout(() => { if (me.done) return; me.done = true; me.remove(); miss++; if (miss >= 3) return stop(); spawnT = setTimeout(spawn, 300); }, win);
	};
	PET.game = { stop };
	spawnT = setTimeout(spawn, 600);
};
// 10 seconds: hit the bag as many times as you can
PET.bagGame = () => {
	let hits = 0, over = false, started = 0, clock = 0;
	const shell = PET.gameShell('Tap the bag!', () => stop());
	const bag = document.createElement('button'); bag.className = 'pbag'; bag.setAttribute('aria-label', 'Hit the bag');
	bag.innerHTML = '<i class="rope"></i><i class="sack"></i>';
	shell.layer.appendChild(bag);
	PET.box.querySelector('.petwrap').classList.add('boxing');
	const stop = (quiet) => {
		if (over) return; over = true; clearInterval(clock);
		shell.layer.innerHTML = ''; PET.box && PET.box.querySelector('.petwrap').classList.remove('boxing');
		if (!quiet) PET.endGame('bag', hits, hits ? Math.min(20, 4 + Math.floor(hits / 4)) : 0, 2, 4, `${hits} hits!`); else PET.game = null;
	};
	bag.onpointerdown = ev => {
		ev.preventDefault(); ev.stopPropagation();
		if (over) return;
		if (!started) { started = Date.now(); clock = setInterval(() => { const left = 10 - (Date.now() - started) / 1000; shell.hud(`${Math.max(0, left).toFixed(1)}s`); if (left <= 0) stop(); }, 100); }
		hits++; shell.score(hits);
		bag.classList.remove('swing'); void bag.offsetWidth; bag.classList.add('swing');
		PET.anim('punch', 250);
		PET.float('POW', ev.clientX, ev.clientY, 'pow');
	};
	PET.game = { stop };
};

// ---------- friends: their pet's mood on their profile, and a pet ----------
PET.friendState = look => (look && look.pet && look.fav && look.pet.s === look.fav.s ? PET.step(look.pet) : null);
PET.friendHTML = (look, name) => {
	const st = PET.friendState(look), m = PET.mood(st);
	if (!m) return '';
	return `<div class="pfmood">${m.e} ${GROUP.esc(m.t)}</div><button class="chip ppet" title="Give ${GROUP.esc(name)}'s ${GROUP.esc(look.fav.n || 'Pokémon')} a pet">🐾 Pet</button>`;
};
// friends' pets add bond on top of the daily 50: +5 each (they can send 2 a day each; a few friends at most, so up to
// 10 a day per other player in the group, which also caps a pile-up from before this existed)
PET.friendBond = (st, n) => {
	const day = new Date().toDateString(), friends = typeof GROUP !== 'undefined' && GROUP.players ? Math.max(1, GROUP.players.length - 1) : 1;
	if (st.friendDay !== day) { st.friendDay = day; st.friendToday = 0; }
	const add = Math.max(0, Math.min(n * PET.FRIEND_BOND, PET.FRIEND_DAY * PET.FRIEND_BOND * friends - st.friendToday));
	if (!add) return 0;
	const before = PET.hearts(st.bond);
	st.friendToday += add; st.bond = Math.min(PET.BOND_STEPS[5], (st.bond || 0) + add); st.friendGot = add;
	if (PET.hearts(st.bond) > before && typeof TCG !== 'undefined' && TCG.petHearts) TCG.petHearts(st.s, PET.hearts(st.bond));
	if (typeof BOND !== 'undefined' && PET.hearts(st.bond) >= BOND.MAX) BOND.check(st);
	return add;
};
PET.petFriend = async (uid, btn) => {
	const key = 'dr-petfriend:' + uid, lastT = Number(localStorage.getItem(key)) || 0;
	const dkey = 'dr-petfriend-day:' + uid, today = new Date().toDateString();
	let dayN = 0; try { const d = JSON.parse(localStorage.getItem(dkey) || 'null'); if (d && d.d === today) dayN = d.n; } catch { /* */ }
	const r = btn.getBoundingClientRect();
	const heart = () => { const h = document.createElement('span'); h.className = 'petfloat heart fixed'; h.textContent = '♥'; h.style.left = (r.left + r.width / 2 + Math.random() * 30 - 15) + 'px'; h.style.top = (r.top - 4) + 'px'; document.body.appendChild(h); setTimeout(() => h.remove(), 1300); };
	for (let i = 0; i < 3; i++) setTimeout(heart, i * 120);
	if (dayN >= PET.FRIEND_DAY) { toast(`It enjoyed that! (Your ${PET.FRIEND_DAY} pets for today already count. Come back tomorrow.)`); return; }
	if (Date.now() - lastT < PET.FRIEND_GAP) { toast('It enjoyed that! (Your pets count again in a few minutes.)'); return; }
	try {
		await ACCOUNT.db.doc(`players/${uid}`).update({ hearts: firebase.firestore.FieldValue.increment(1), heartBy: ACCOUNT.profile.uid, heartAt: firebase.firestore.FieldValue.serverTimestamp() });
		localStorage.setItem(key, String(Date.now())); localStorage.setItem(dkey, JSON.stringify({ d: today, n: dayN + 1 }));
		const bp = typeof TCG !== 'undefined' && TCG.petFriendBP ? await TCG.petFriendBP(uid).catch(() => 0) : 0;
		toast(`💕 It loved that! +${PET.FRIEND_BOND} bond for their partner${bp ? `, +${bp} BP for you` : ''}.`);
	} catch (e) { console.warn('pet friend', e.code || e); toast('It enjoyed that! (Try again in a moment to send it.)'); }
};

// ---------- the 🐾 button in the header ----------
PET.refreshButton = () => {
	if (typeof GROUP === 'undefined' || !GROUP.on()) return;
	const key = 'dr-pet-fav:' + ACCOUNT.profile.uid;
	let fav = GROUP.lookOf(ACCOUNT.profile.uid).fav;
	// remembered on this device, so the button shows together with the others instead of after the profile loads
	if (PET.ready) { if (fav && fav.s) localStorage.setItem(key, JSON.stringify(fav)); else localStorage.removeItem(key); }
	else if (!fav) try { fav = JSON.parse(localStorage.getItem(key)); } catch { fav = null; }
	let b = document.getElementById('petBtn');
	if (!fav || !fav.s) { if (b) b.remove(); return; }
	if (!b) {
		b = document.createElement('button');
		b.id = 'petBtn'; b.className = 'acctbtn petbtn';
		const chip = document.getElementById('acctBtn') || document.getElementById('themeBtn');
		chip.parentNode.insertBefore(b, chip);
		b.onclick = () => PET.open(PET.ready ? null : fav);
	}
	const own = PET.local(fav.s), m = own ? PET.mood(PET.step(own)) : null;
	b.innerHTML = `${sprite({ s: fav.s, shiny: !!fav.shiny }, 'petbtnimg')}${m && m.k !== 'happy' && m.k !== 'ok' ? `<span class="petbtnmood">${m.e}</span>` : ''}`;
	b.title = `${fav.n || 'Your Pokémon'}${m ? `: ${m.t}` : ''}. Tap to play.`;
	if (typeof HOME !== 'undefined' && typeof MODE !== 'undefined' && MODE === 'menu') { HOME.draw(); HOME.syncPet(); }
};
PET.start = async () => {
	if (typeof GROUP === 'undefined' || !GROUP.on() || PET.started) return;
	PET.started = true;
	PET.refreshButton(); // right away from this device's copy; checked against the server below
	// straight from the server: a just-written "last seen" can leave a partial copy of your profile in the local cache
	const fetchMe = async () => {
		const ref = ACCOUNT.db.doc(`players/${ACCOUNT.profile.uid}`);
		try {
			const d = (await ref.get({ source: 'server' }).catch(() => ref.get())).data();
			if (d) { let p = GROUP.players.find(x => x.uid === ACCOUNT.profile.uid); if (!p) GROUP.players.push(p = { uid: ACCOUNT.profile.uid }); Object.assign(p, d); }
			return !!(d && d.fav);
		} catch (e) { console.warn('pet start', e.code || e); return false; }
	};
	if (!(await fetchMe())) await new Promise(r => setTimeout(r, 4000)).then(fetchMe);
	PET.ready = true;
	PET.refreshButton();
	setInterval(() => { if (!PET.box) PET.refreshButton(); }, 10 * 60e3);
};

// ---------- looks ----------
if (typeof document !== 'undefined') (function () {
	const css = document.createElement('style');
	css.textContent = `
.petbtn { display: inline-flex; align-items: center; gap: 2px; padding: 0 8px; position: relative; }
.petbtnimg { width: 30px; height: 30px; object-fit: contain; image-rendering: pixelated; margin: -4px 0; }
.petbtnmood { font-size: 13px; position: absolute; top: -6px; right: -4px; }
.dicebtn { position: absolute; top: 10px; right: 12px; font-size: 22px; padding: 4px 10px; line-height: 1; z-index: 2; font-family: 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', sans-serif; }
.dicebtn.roll { animation: diceroll .45s ease; }
@keyframes diceroll { 0% { transform: rotate(0) scale(1); } 50% { transform: rotate(200deg) scale(1.2); } 100% { transform: rotate(360deg) scale(1); } }
.modal-card.favpick, .modal-card.trainerpick { position: relative; }
.ptable .pscore { white-space: nowrap; }
.pby { display: inline-block; margin-left: 4px; opacity: .85; }
.pby .gfav { width: 22px; height: 22px; margin: 0; }
.ppoke { display: inline-flex; align-items: center; gap: 2px; }
.ptable .pethearts { font-size: 13px; letter-spacing: 0; }
@media (max-width: 560px) { .ptable .ppoke span { display: none; } .ptable td, .ptable th { padding: 4px 3px; font-size: 13px; } }
.pfavbtn { background: none; border: 0; padding: 0; cursor: pointer; display: block; margin: 0 auto; border-radius: 10px; }
.pfavbtn:hover img { transform: scale(1.06); }
.pfavbtn img { transition: transform .15s; }
.pfmood { font-size: 13px; margin-top: 2px; }
.ppet { font-size: 12px; padding: 3px 10px; margin-top: 4px; }
.pfplay { font-size: 12px; opacity: .75; }
.modal .modal-card.petcard { width: min(600px, calc(96vw / var(--ui, 1))); max-width: none; display: flex; flex-direction: column; gap: 10px; text-align: left; user-select: none; -webkit-user-select: none; }
.pethead { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
.pethead h2 { margin: 0; }
.petsub { font-size: 14px; display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.pethearts { color: #ec5d83; letter-spacing: 1px; font-size: 16px; }
.pethearts .off { opacity: .22; }
.petbtns { display: flex; gap: 6px; }
.petbtns .chip { padding: 4px 10px; }
.petstage { position: relative; height: min(330px, 46vh); border-radius: 14px; overflow: hidden; background: linear-gradient(#bfe6ff 0 55%, #8fd16f 55%); background-size: cover; background-position: center 70%; touch-action: manipulation; box-shadow: inset 0 0 0 2px rgba(0,0,0,.12); }
.petstage::after { content: ''; position: absolute; inset: 0; pointer-events: none; transition: background .6s; }
.petstage.night::after { background: rgba(20,24,70,.18); }
.petstage.asleep::after { background: rgba(8,10,40,.55); }
.petwrap { position: absolute; left: 50%; bottom: 9%; transform: translateX(-50%); height: 52%; display: flex; align-items: flex-end; justify-content: center; z-index: 1; }
.petcard .petmonbtn, .petcard .petpoop, .petcard .pbag, .petcard .ptarget, .profilecard .pfavbtn { box-shadow: none !important; border: 0 !important; min-width: 0; }
.petcard .petmonbtn, .petcard .petpoop, .petcard .pbag, .profilecard .pfavbtn { background: none !important; }
.petmonbtn { background: none; border: 0; padding: 0; cursor: pointer; height: 100%; display: flex; align-items: flex-end; -webkit-tap-highlight-color: transparent; }
.petmon { height: 100%; width: auto; max-width: 60vw; object-fit: contain; image-rendering: pixelated; transform-origin: 50% 100%; transform: scaleX(var(--wide, 1)); animation: petidle 2.6s ease-in-out infinite; filter: drop-shadow(0 6px 4px rgba(0,0,0,.25)); }
.petwrap.lookright .petmon { transform: scaleX(calc(var(--wide, 1) * -1)); }
/* animated sprites: real frames instead of the bounce, and it turns by itself */
.petwrap.pmdwrap { height: auto; }
.petwrap.pmdwrap::before { content: ''; position: absolute; left: 50%; bottom: -6px; width: 46%; height: 12px; transform: translateX(-50%); border-radius: 50%; background: rgba(0,0,0,.25); pointer-events: none; }
.petmon.pmd { height: auto; max-width: none; animation: none !important; image-rendering: pixelated; }
.petwrap.lookright .petmon.pmd { transform: scaleX(var(--wide, 1)); }
.petwrap.sad .petmon { animation-duration: 4.5s; filter: drop-shadow(0 6px 4px rgba(0,0,0,.25)) saturate(.7); }
.petstage.asleep .petmon { animation: petsleep 3.4s ease-in-out infinite; }
@keyframes petidle { 0%,100% { translate: 0 0; } 50% { translate: 0 -3%; } }
@keyframes petsleep { 0%,100% { scale: 1 1; } 50% { scale: 1.03 .97; } }
.petwrap.hop .petmonbtn { animation: pethop .5s ease; }
.petwrap.eat .petmonbtn { animation: peteat .3s ease 4; }
.petwrap.shake .petmonbtn { animation: petshake .15s linear 4; }
.petwrap.wiggle .petmonbtn { animation: petshake .3s ease-in-out 6; }
.petwrap.punch .petmonbtn { animation: petpunch .22s ease; }
.petwrap.boxing { left: 38%; }
@keyframes pethop { 0%,100% { transform: translateY(0); } 40% { transform: translateY(-18%); } }
@keyframes peteat { 0%,100% { transform: scaleY(1); } 50% { transform: scaleY(.93); } }
@keyframes petshake { 0%,100% { transform: translateX(0); } 25% { transform: translateX(-5%); } 75% { transform: translateX(5%); } }
@keyframes petpunch { 0%,100% { transform: translateX(0); } 40% { transform: translateX(14%); } }
.petzz { position: absolute; top: -6%; right: -14%; font-weight: 800; color: #fff; text-shadow: 0 1px 3px #000; font-size: 22px; display: none; }
.petzz span { display: inline-block; animation: zz 2.4s infinite; opacity: 0; }
.petzz { animation: zz 2.4s infinite; }
.petzz span:nth-child(1) { animation-delay: .5s; font-size: 26px; } .petzz span:nth-child(2) { animation-delay: 1s; font-size: 32px; }
.petstage.asleep .petzz { display: block; }
@keyframes zz { 0% { opacity: 0; transform: translate(0,0); } 30% { opacity: 1; } 100% { opacity: 0; transform: translate(10px,-18px); } }
.petpoops { position: absolute; inset: auto 0 6% 0; height: 30%; z-index: 2; pointer-events: none; } /* only the poops themselves take taps */
.petpoops .petpoop { pointer-events: auto; }
.petpoop { position: absolute; bottom: 0; font-size: 34px; background: none; border: 0; padding: 4px; cursor: pointer; animation: poopin .4s ease both; }
@keyframes poopin { from { transform: scale(0); } to { transform: scale(1); } }
.petlayer { position: absolute; inset: 0; z-index: 3; }
.petlayer:empty { pointer-events: none; }
.petmsg { position: absolute; left: 50%; top: 10px; transform: translate(-50%, -8px); max-width: 88%; text-align: center; background: rgba(255,255,255,.93); color: #1d2440; padding: 6px 12px; border-radius: 12px; font-size: 14px; font-weight: 600; opacity: 0; transition: opacity .25s, transform .25s; z-index: 4; pointer-events: none; box-shadow: 0 2px 8px rgba(0,0,0,.2); }
.petmsg.on { opacity: 1; transform: translate(-50%, 0); }
.petcard.gaming .petmsg { top: 48px; }
.petfloat { position: absolute; transform: translate(-50%,-50%); font-weight: 800; pointer-events: none; animation: petfloat 1.2s ease-out forwards; z-index: 5; font-size: 22px; color: #fff; text-shadow: 0 1px 3px rgba(0,0,0,.5); }
.petfloat.fixed { position: fixed; z-index: 100; }
.petfloat.heart { color: #ff5d8f; text-shadow: 0 1px 2px rgba(0,0,0,.25); }
.petfloat.big { font-size: 44px; }
.petfloat.pow { color: #ffd23f; font-size: 18px; -webkit-text-stroke: 1px #7a3b00; }
.petfloat.plus { color: #58d858; }
.petfloat.bondplus { color: #ff7eb6; margin-top: -28px; }
.petbondday { font-size: 12px; opacity: .8; margin-top: 2px; }
@keyframes petfloat { from { opacity: 1; margin-top: 0; } to { opacity: 0; margin-top: -60px; } }
.petfly { position: absolute; z-index: 5; transform: translate(-50%,-50%) scale(1.4); transition: left .42s ease-in, top .42s cubic-bezier(.3,-.6,.7,1), opacity .42s, transform .42s; font-size: 22px; pointer-events: none; }
.bubble { position: absolute; width: var(--sz); height: var(--sz); border-radius: 50%; background: radial-gradient(circle at 30% 30%, #fff 0 18%, rgba(190,230,255,.55) 40%, rgba(150,210,255,.25) 70%); border: 1px solid rgba(255,255,255,.8); animation: bubble 1.9s ease-in-out both; }
@keyframes bubble { 0% { transform: scale(0); opacity: 0; } 25% { transform: scale(1); opacity: 1; } 80% { opacity: 1; } 100% { transform: translateY(-40px) scale(1.1); opacity: 0; } }
.petbars { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 14px; }
.pbar { display: grid; grid-template-columns: 22px 52px 1fr; align-items: center; gap: 4px; font-size: 13px; }
.pbt { height: 10px; border-radius: 6px; background: var(--box2, rgba(127,127,127,.2)); overflow: hidden; box-shadow: inset 0 0 0 1px rgba(0,0,0,.1); }
.pbt i { display: block; height: 100%; border-radius: 6px; transition: width .4s, background .4s; }
.petacts { display: flex; flex-wrap: wrap; gap: 8px 14px; justify-content: space-between; }
.petgroup { display: flex; align-items: center; gap: 4px; }
.petlbl { font-size: 12px; opacity: .7; margin-right: 2px; }
.petact, .petpoop, .petfloat, .petfly, .petzz, .petbtnmood, .pbi { font-family: 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', Nunito, sans-serif; }
.petfloat.pow { font-family: Silkscreen, Nunito, sans-serif; }
.petact { width: 42px; height: 42px; padding: 0; display: grid; place-items: center; font-size: 20px; position: relative; border-radius: 12px; }
.petact .iicon { transform: scale(1.3); }
.favmark { position: absolute; top: -3px; right: 0; color: #ec5d83; font-size: 12px; }
.petcard.gaming .petact { opacity: .45; pointer-events: none; }
.petfoot { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; font-size: 13px; }
.gamehud { position: absolute; top: 8px; left: 8px; right: 8px; display: flex; align-items: center; gap: 10px; background: rgba(255,255,255,.9); color: #1d2440; border-radius: 10px; padding: 4px 6px 4px 12px; font-size: 14px; box-shadow: 0 2px 6px rgba(0,0,0,.15); }
.gamehud .ghs { flex: 1; font-weight: 600; } .gamehud .gscore { font-size: 20px; min-width: 30px; text-align: right; }
.gamehud .gstop { font-size: 12px; padding: 3px 10px; }
.pball { position: absolute; left: 0; top: 0; width: 44px; height: 44px; border-radius: 50%; background: linear-gradient(#e3350d 0 46%, #222 46% 54%, #fafafa 54%); box-shadow: inset -4px -4px 0 rgba(0,0,0,.15), 0 3px 6px rgba(0,0,0,.3); pointer-events: none; }
.pball::after { content: ''; position: absolute; left: 50%; top: 50%; width: 12px; height: 12px; transform: translate(-50%,-50%); border-radius: 50%; background: #fafafa; border: 3px solid #222; }
.ptarget { position: absolute; width: 74px; height: 74px; transform: translate(-50%,-50%); border-radius: 50%; border: 0; padding: 0; background: radial-gradient(circle, rgba(255,255,255,.95) 0 38%, rgba(255,210,80,.6) 39% 60%, rgba(255,160,40,.0) 61%); animation: shrink var(--win) linear forwards; display: grid; place-items: center; cursor: pointer; }
.ptarget .iicon { transform: scale(1.6); }
@keyframes shrink { from { scale: 1; } to { scale: 0; } }
.pbag { position: absolute; right: 12%; top: 0; width: 26%; height: 72%; background: none; border: 0; padding: 0; cursor: pointer; transform-origin: 50% 0; }
.pbag .rope { position: absolute; left: 50%; top: 0; width: 3px; height: 22%; background: #6b4b2a; transform: translateX(-50%); }
.pbag .sack { position: absolute; left: 50%; top: 20%; width: 64px; max-width: 80%; height: 70%; transform: translateX(-50%); border-radius: 26px 26px 30px 30px; background: linear-gradient(90deg, #a0522d, #c97a45 45%, #8b4513); box-shadow: inset 0 10px 0 rgba(0,0,0,.15), inset 0 -10px 0 rgba(0,0,0,.15), 0 4px 6px rgba(0,0,0,.25); }
.pbag.swing { animation: swing .35s ease-out; }
@keyframes swing { 0% { transform: rotate(0); } 30% { transform: rotate(14deg); } 65% { transform: rotate(-6deg); } 100% { transform: rotate(0); } }
@media (max-width: 560px) { .petbars { grid-template-columns: 1fr; } .petact { width: 40px; height: 40px; } .petacts { justify-content: center; } }
@media (prefers-reduced-motion: reduce) { .petmon, .petstage.asleep .petmon, .petzz, .petzz span { animation: none !important; } }
`;
	document.head.appendChild(css);
})();
// sign-in may finish before this file loads: start now in that case (GROUP.start also calls PET.start)
if (typeof window !== 'undefined') setTimeout(() => PET.start(), 0);
if (typeof module !== 'undefined') module.exports = PET;
