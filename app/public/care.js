// Keeping everyone on the newest version and hearing about problems:
//  - "Update ready" bar: the page checks every few minutes whether a newer version is live and offers a refresh.
//  - Report a problem: a short note from the player, sent with what was on screen and any recent errors.
//    Errors the page hits are also sent on their own (a few per visit at most). The admin reads both in Group admin.
//  - What's new: a short note shown once after an update.
'use strict';

const CARE = { BUILD: '__BUILD__', latest: null, errors: [], autoSent: 0, sentKeys: new Set() };
CARE.NEWS_KEY = /--/.test(location.hostname) ? 'dr-news-seen-preview' : 'dr-news-seen';
const careEsc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ---------- what's new (newest first; ids are dates, keep them increasing) ----------
CARE.NEWS = [
	{ id: '2026-12-26a', items: [
		'<b>✨ Recommend team is now a team builder:</b> it builds the 7 as one team, not 7 Pokémon side by side. It picks game 1\'s six and builds the 7th to step in after a ban, makes sure their Pokémon all have someone who hits them super effectively, spreads out the team\'s weaknesses, and keeps roles from doubling up (one Stealth Rock, no clashing weathers). Tested in thousands of simulated Bo3 matches: it wins a bit more than before.',
		'<b>Team plan panel</b> in the team builder: the game plan, game 1\'s six and the 7th, who brings each role (hazards, removal, speed control, an answer to set-up, a pivot, recovery), a weakness chart, and what each ban would cost the team.',
		'<b>✨ Recommend 6</b> brings the six the team was built around. Sets are built once for the whole match: no editing between games.',
	] },
	{ id: '2026-12-25b', items: [
		'<b>✨ Recommend builds make more sense:</b> after checking 60,000 of its sets from random drafts, it no longer picks two attacks of the same type, skips its own type\'s attacks, pairs Choice Specs with a defensive nature, or throws in an attack off its weaker stat. Natures, EVs and items now have to fit the moves. Tested in 5,000 battles: just as strong, and the sets read like a person built them.',
	] },
	{ id: '2026-12-25a', items: [
		'<b>👀 Watching a Claudio match:</b> you now follow the player\'s draft step by step, seeing their rolls, picks and choices as they make them, while Claudio\'s picks fill in on the board to the right. Then the battle, as before.',
	] },
	{ id: '2026-12-24a', items: [
		'<b>✨ Draft help:</b> while you draft, the option that fits your team best gets a ✨ <b>Suggested</b> tag with the reason, every option gets ★ stars, and a <b>Your team</b> panel shows weak spots piling up, speed, physical/special balance and missing roles (hazards, hazard removal, a pivot). It also helps in Fusion (which roles to give), Mega Stone (which stone goes where, what to ban, which to keep) and with abilities. Only you see your hints.',
		'Its suggestions are tuned on about 200,000 simulated battles: it knows which Pokémon and abilities actually win in each mode, not just which have big stats.',
		'Against Claudio it\'s on for Easy and Normal and off for Hard and Expert: switch it with the <b>✨ Draft help</b> button on the draft screen. In rooms, the host can allow it or not in the draft settings.',
	] },
	{ id: '2026-12-23a', items: [
		'<b>📦 Packs fly in:</b> your packs swoop in as a row, swing round to face you and the view moves in close. With several packs, one swipe opens them all: each one pops its top in turn as the view glides down the row, and the ones with a hit inside light up as they come forward.',
		'<b>💥 New pack openings:</b> the pack tears along a jagged edge with scraps of wrapper flying, and light pours out of the cut when there\'s a hit inside. Sparkles are now real light: streaks, glints and swirling embers. A hit arrives face down with light leaking round its edges while the screen darkens and leans in, then lands with light beams, a shockwave and a screen shake. The rarer the card, the bigger the moment.',
		'<b>✨ God packs:</b> a star warp rushes out of the screen as rainbow beams turn behind GOD PACK, then it all bursts into light.',
	] },
	{ id: '2026-12-22a', items: [
		'<b>🧠 Expert Claudio</b> (new 4th level): he builds his team with the full battle-tested ✨ Recommend and, in singles, plays each turn forward a few ways against your likely replies before choosing. He still plays fair: anything you haven\'t shown yet (moves, item, EVs, Tera type) he only guesses. A win pays 450 BP plus a free pack.',
		'<b>Claudio\'s levels, retuned:</b> Easy stays as it is. Normal is gentler now (more mistakes, stays in bad matchups more often, sets up less), a real step between Easy and Hard. Hard keeps his brain but goes back to the classic builds. Your ✨ Recommend button keeps the new smarter builds.',
	] },
	{ id: '2026-12-21a', items: [
		'<b>✨ Smarter Recommend:</b> it now tries many sets for each Pokémon (including combos built around its ability, like Contrary + Leaf Storm or Magic Guard + Life Orb), tests each one in fights against the other team\'s actual Pokémon with the real damage calculator, and picks the six that work best together. Each set says its role on the team and which of their Pokémon it beats. It also fine-tunes each set (swapping moves, items and EV spreads and keeping what wins), picks Tera types the same way, and learned from tens of thousands of simulated battles. In test battles across every draft mode, teams built this way beat the old builds about 2 out of 3 times. Claudio (Hard) builds this way too.',
	] },
	{ id: '2026-12-20b', items: [
		'<b>💎 Mega Stone Draft</b> (new mode): any Pokémon can Mega Evolve. Turn by turn, roll 3 fully evolved Pokémon (hidden) and 3 Mega Stones (everyone sees them) and drag a stone onto each one (tap a stone to see what it gives). Your opponent looks at the stones and bans one (and sees the Pokémon it was on), a new pair takes its place, and you keep one: a type from the Pokémon, a type from the Mega, an ability from the Pokémon\'s own or the Mega\'s, and the Mega\'s stat gains. In the team builder: 1 move from the rolled Pokémon, 1 from the Mega, then any 2 from either, and any item. In battle it goes by its stone\'s name, and the damage calc knows the other side\'s stone too.',
	] },
	{ id: '2026-12-20a', items: [
		'<b>New sell prices:</b> opening a pack and selling all of it now gives back about 30% of its box price, in every set, so packs are for collecting, not for making BP. Hits still sell for the most (a Prismatic SIR 65 BP, an ex 15), commons and uncommons for 1 or 2, and the RGB Mews and Mega Hyper Rares for 500. Finishing sets, winning battles and the daily rewards are what pay.',
	] },
	{ id: '2026-12-19a', items: [
		'<b>✨ God packs:</b> like the real ones, these sets can now give a pack where every hit slot is a hit (about 1 in 100 packs): <b>Prismatic Evolutions</b> (all 9 Eevee-family SIRs), <b>Black Bolt</b> and <b>White Flare</b> (9 IR + 1 SIR), <b>Ascended Heroes</b> (3 MAR + 7 SIR), and <b>151</b>\'s demi-god pack (a whole starter line: 2 IR + the ex SIR).',
		'<b>Sell all duplicates</b> of every set at once, from the Binder.',
	] },
	{ id: '2026-12-17a', items: [
		'<b>👀 Watch matches vs Claudio:</b> while a friend plays him, their match shows in Open rooms on the home screen ("MEI vs Claudio (Normal)"). Tap Watch to follow the draft and the battle live. You see it from the stands: his hidden picks stay hidden.',
	] },
	{ id: '2026-12-16d', items: [
		'<b>🔔 Notifications</b> on your phone: a trade for you or an answer to yours, new messages, your free packs at 8 a.m., and your partner Pokémon when it needs you (never at night). Turn them on in your profile → 🔔 Notifications, on each device. On Android, install the site from Chrome first (⋮ → Install app).',
	] },
	{ id: '2026-12-16c', items: [
		'<b>Bigger trades</b>: no more 6-card limit (up to 5,000 a side), and trades don\'t have to be even. Your friend sees it all before accepting.',
		'<b>⚡ Quick swap</b> now fills in one copy of every spare the other one is missing, from the set picked on each side (or all sets). Or use <b>Give all they need</b> / <b>Ask for all I need</b> for just one side. Your other spares stay yours.',
	] },
	{ id: '2026-12-16b', items: [
		'<b>What\'s it worth?</b> Tap any card: its market price (TCGplayer, updated daily), and <b>📈 graded prices</b> from PSA 8 to PSA 10, plus CGC, BGS and TAG. Links to TCGplayer, PriceCharting and recent eBay PSA 10 sales too.',
	] },
	{ id: '2026-12-16a', items: [
		'<b>Every set has its chase card</b> now: THE hit of the set (Base Charizard, Shining Charizard, Umbreon VMAX, the gold Mega Rayquaza and its SIR...). Pull one and you get the 👑 moment, the same as the RGB Mews. Its odds and price don\'t change.',
		'Celebrations: the gold Mew is now a secret rare (about 1 in 150 packs) and a chase card, and Classic Collection cards are hits with a pull animation.',
	] },
	{ id: '2026-12-15b', items: [
		'<b>Smaller packs cost less</b>: 10 BP a card. POP Series 20 BP, Celebrations and Detective Pikachu 40, Dragon Vault and Aura Seeker 50, 30th Celebration 60. Their boxes and set-of-the-week packs are cheaper too.',
		'<b>Pack tracker</b> in the Packs tab: packs opened per set, paid and free, boxes and BP spent. Each set also shows its count. Packs from before today are lost to time 🕰️: the tracker shows how much of each set you already had.',
	] },
	{ id: '2026-12-15a', items: [
		'New set: <b>Aura Seeker (Japanese)</b>, with Mega Lucario Z ex, Mega Garchomp Z ex and Mega Absol Z ex. 114 cards in Japanese, 5 to a pack, with Japanese pull rates. When the English version (Flowing Fists) comes out in February, your Aura Seeker cards turn into their English versions.',
	] },
	{ id: '2026-12-14c', items: [
		'<b>💬 Messages</b>: chat with anyone in the group, live, while you play. Tap 💬 at the top, or <b>💬 Message</b> on someone\'s profile. Conversations are saved and only the two of you can read them.',
		'<b>BP history</b> in the Packs tab: every Battle Point you earn or spend, with the reason. And a win whose BP didn\'t save (bad connection) is now paid the next time you open the site.',
	] },
	{ id: '2026-12-14b', items: [
		'<b>Easier trading</b>: picking a friend shows how many cards each of you has that the other is missing. Their side lists only cards you\'re missing (filters: You need · Spares · All).',
		'<b>⚡ Quick swap</b> fills in a fair trade for you: your spares they\'re missing for their spares you\'re missing, matched by rarity. Change anything before sending.',
		'Tap a card you\'re missing in your binder to see <b>which friends have it</b>, and ask for it in one tap.',
	] },
	{ id: '2026-12-14a', items: [
		'<b>Battle emotes</b>: tap 💬 in a battle for quick reactions. Your <b>partner Pokémon</b> pulls the matching face (happy, angry, surprised, crying…) in your bubble, and your opponent sees it too. 🔇 hides theirs.',
		'<b>Claudio answers your emotes</b>: friendly on Easy, banter on Normal, smug on Hard. Be nice. Or don\'t.',
		'"Favorite Pokémon" is now called your <b>partner Pokémon</b> everywhere.',
	] },
	{ id: '2026-12-13c', items: [
		'<b>Every price and reward doubled</b>: a pack is 100 BP and the cheapest card sells for 5, and your saved Battle Points doubled too.',
		'<b>Lots more Battle Points and packs</b>: matches pay more, no daily Claudio limit, 3 free packs a day (saved with no limit), a daily check-in streak (day 7: 5 free packs), and your partner Pokémon pays for visits, being happy and new hearts.',
		'<b>Finishing sets pays</b>: +2,000 BP and 5 free packs per set, +400 BP every 100 different cards. <b>Booster boxes</b> (36 packs for 2,880) and a <b>set of the week</b> at 60 BP a pack.',
		'<b>No more endless hunting</b>: every 10th pack of a set has a card you\'re missing, long runs without a special card end with one, cards you have lots of are drawn again, and you can <b>craft</b> any missing card with BP (tap it in your binder).',
		'<b>Back pay</b>: everything you\'d already done counts. Open the site to collect it.',
	] },
	{ id: '2026-12-13b', items: [
		'<b>Smarter ✨ Recommend</b>: abilities shape the moves (Prankster status, Regenerator pivots, Guts Facade…), EVs aim at real Speed numbers against the Pokémon you can see, the team gets priority and switching moves, and Tera is planned for the whole team. Claudio builds with it too.',
	] },
	{ id: '2026-12-13', items: [
		'<b>One Open button per set</b>: it asks how many packs you want (1 to start, or 5, 10, Max), instead of separate Open and Open several buttons.',
	] },
	{ id: '2026-12-12d', items: [
		'<b>New home screen</b>: two ways to play, with a friend (host, join or pick an open room) or vs Claudio (choose his level right there), plus your Cards (Battle Points, saved free packs, streaks, best pulls), your partner Pokémon and the group (who\'s around, latest matches). Cards, your partner and the group moved here from the top bar.',
		'<b>⌂ Home</b> at the top, during a draft or a battle: back to the home screen any time. A match vs Claudio stays there to resume, and so does a room you host.',
	] },
	{ id: '2026-12-12c', items: [
		'<b>Win streaks</b> 🔥: from your 3rd win in a row you get bonus Battle Points, and more from the 5th on: friend matches +25 / +50, Claudio easy +5 / +15, normal +15 / +30, hard +25 / +50. Friends and each Claudio level keep their own streak; a loss resets it. Your streaks show under the packs.',
		'<b>Forfeits</b>: losing a match you forfeited a game in gives no Battle Points (not even the first-match bonus) and ends your streak. Leaving a Claudio match unfinished ends that level\'s streak too.',
		'<b>Sound is on</b>: music and sound effects are back at their normal levels for everyone (some were left muted or very quiet). Tap 🎵 or 🔊 to change them.',
	] },
	{ id: '2026-12-12b', items: [
		'<b>Free packs save up</b>: you get one free pack a day, and up to 5 are kept for you, so you don\'t lose them if you miss a few days. Opening several packs uses them first.',
		'<b>Peek at the cards behind</b>: while opening, drag the card slowly and the stack tilts to show the edges of what\'s coming (gold, rainbow or 👑 edges mean a hit). Flick to send the card away.',
		'<b>Volume sliders</b>: tap any 🎵 or 🔊 button (cards, pet, battles) to set the music and sound-effects volume for this site only, without changing your computer\'s volume.',
		'<b>New pack opening</b>, like TCG Pocket: slide along the top of the pack to cut it (several packs are cut together). Packs with a hit glow and burst with light; hits build up and spin round with a flash, and every rarity has its own fanfare. With music 🎵 and sound effects 🔊 (each can be turned off).',
		'<b>Open several packs at once</b>: tap <b>Open several</b> on a set, pick how many (1, 5, 10 or as many as you can afford) and open them in one go. Flip through each pack or skip to one summary of everything you pulled.',
	] },
	{ id: '2026-12-12', title: "What's new", items: [
		'<b>Change your name</b>: open your profile (👤 at the top) → Account &amp; sync → Change name. You still log in with your username. Once a week.',
		'<b>Card sell prices follow pull rates</b>: rarer cards never sell for less than more common ones. RGB Mew and the Mega Hyper Rares sell for 500 BP.',
		'<b>Real pull rates</b> for every set\'s packs.',
		'<b>More rerolls</b>: Poison Puppeteer (only works on Pecharunt), and abilities that need moves your Pokémon can\'t learn, like Sheer Force with no moves that have added effects, Huge Power with no physical moves, or Liquid Voice with no sound moves.',
		'<b>Report a problem</b>: in your profile. It sends what was on your screen so bugs get fixed faster.',
	] },
];

// ---------- 1. the "update ready" bar ----------
CARE.check = async () => {
	if (CARE.BUILD.startsWith('__')) return; // a local copy: nothing to compare
	try {
		const txt = await (await fetch(`version.js?t=${Date.now()}`, { cache: 'no-store' })).text();
		const m = txt.match(/ATWF_LATEST\s*=\s*'([^']+)'/);
		if (m && !m[1].startsWith('__')) { CARE.latest = m[1]; if (m[1] !== CARE.BUILD) CARE.showUpdate(); }
	} catch { /* offline: try again later */ }
};
CARE.inGame = () => typeof MODE !== 'undefined' && MODE && MODE !== 'menu';
CARE.showUpdate = () => {
	if (document.getElementById('updBar')) return;
	const bar = document.createElement('div');
	bar.id = 'updBar'; bar.className = 'updbar'; bar.setAttribute('role', 'status');
	bar.innerHTML = `<span><b>Update ready.</b> ${CARE.inGame() ? 'Refresh when it suits you: your room picks up where it left off.' : 'Refresh to get the newest version.'}</span>
		<button id="updGo" class="primary">Refresh</button><button id="updLater" aria-label="Hide for now">Later</button>`;
	document.body.appendChild(bar);
	bar.querySelector('#updGo').onclick = () => location.reload();
	bar.querySelector('#updLater').onclick = () => { bar.remove(); CARE.snoozed = Date.now(); };
};
// check every 2 minutes, and whenever the player comes back to the page: a tab switch (visibilitychange) or,
// for the installed app and side-by-side windows, the window getting focus again (that doesn't change visibility)
CARE.lastCheck = 0;
CARE.recheck = () => { if (CARE.snoozed || Date.now() - CARE.lastCheck < 30e3) return; CARE.lastCheck = Date.now(); CARE.check(); };
setInterval(() => { if (!CARE.snoozed || Date.now() - CARE.snoozed > 30 * 60e3) { CARE.snoozed = 0; CARE.lastCheck = Date.now(); CARE.check(); } }, 2 * 60e3);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') CARE.recheck(); });
window.addEventListener('focus', CARE.recheck);
setTimeout(CARE.check, 15e3);

// ---------- 2. errors and problem reports ----------
const CARE_NOISE = /play\(\) request was interrupted|ResizeObserver loop|NotAllowedError|AbortError|Failed to fetch|NetworkError|Load failed|network-request-failed|unavailable|Script error\.?$/i;
CARE.addError = (msg, where) => {
	msg = String(msg || '').slice(0, 300);
	if (!msg || CARE_NOISE.test(msg)) return;
	const e = { at: new Date().toISOString(), msg, where: String(where || '').slice(0, 200) };
	CARE.errors.push(e); if (CARE.errors.length > 15) CARE.errors.shift();
	// send it on its own: once per kind of error, at most 3 per visit
	const key = msg.slice(0, 120);
	const signedIn = typeof ACCOUNT !== 'undefined' && ACCOUNT.db && ACCOUNT.profile;
	if (signedIn && CARE.autoSent < 3 && !CARE.sentKeys.has(key)) { CARE.sentKeys.add(key); CARE.autoSent++; CARE.send('error', msg).catch(() => {}); }
};
window.addEventListener('error', ev => CARE.addError(ev.message || (ev.error && ev.error.message), ev.error && ev.error.stack ? ev.error.stack.split('\n').slice(1, 3).join(' | ') : `${ev.filename || ''}:${ev.lineno || ''}`));
window.addEventListener('unhandledrejection', ev => { const r = ev.reason; CARE.addError(r && (r.message || r.code) || String(r), r && r.stack ? r.stack.split('\n').slice(1, 3).join(' | ') : 'promise'); });

// what was on screen: the draft or battle state in short (no codes, tokens or passwords)
CARE.context = () => {
	const c = { v: CARE.BUILD, latest: CARE.latest, screen: `${innerWidth}×${innerHeight}`, ua: navigator.userAgent.slice(0, 160), online: navigator.onLine };
	try {
		if (typeof MODE !== 'undefined') c.mode = MODE;
		if (typeof S !== 'undefined' && S) {
			c.phase = S.phase; c.draft = S.settings && S.settings.mode; c.format = S.settings && S.settings.format;
			const seat = typeof viewSide === 'function' ? viewSide() : (me && me.seat);
			const p = S.players && S.players[seat];
			if (p) {
				c.seat = seat; c.stage = p.stage;
				if (p.options) c.options = p.options.slice(0, 8).map(o => (o && (o.n || o.s)) + (o && o.dead ? ' (dead)' : ''));
				if (p.team) c.team = p.team.map(t => `${t.final ? t.final.n : t.mon && t.mon.n}${t.ability ? ' / ' + t.ability.n : ''}`);
			}
		}
		if (typeof BT !== 'undefined' && BT.status) c.battle = { phase: BT.status.phase, game: BT.status.game, score: BT.status.score };
		if (typeof NET !== 'undefined' && NET.status) c.net = NET.status;
	} catch (e) { c.ctxError = String(e); }
	return c;
};
CARE.send = async (kind, text) => {
	if (typeof ACCOUNT === 'undefined' || !ACCOUNT.db || !ACCOUNT.profile) throw new Error('Sign in first.');
	await ACCOUNT.db.collection('reports').add({
		uid: ACCOUNT.profile.uid, name: ACCOUNT.profile.name, kind, text: String(text).slice(0, 2000),
		at: firebase.firestore.FieldValue.serverTimestamp(), v: CARE.BUILD,
		ctx: JSON.stringify(CARE.context()).slice(0, 6000), errors: JSON.stringify(CARE.errors).slice(0, 4000),
	});
};
CARE.reportDialog = () => {
	const box = document.createElement('div');
	box.className = 'modal';
	box.innerHTML = `<div class="panel modal-card" role="dialog" aria-label="Report a problem"><h2 style="margin:0 0 4px">Report a problem</h2>
		<div class="sub">What happened, and what did you expect? Your note goes to the admin with what's on your screen right now (the draft or battle, your team, any errors). No passwords or room codes.</div>
		<form id="repForm" class="authform"><textarea name="text" rows="5" maxlength="2000" required placeholder="e.g. Poison Puppeteer on my Charizard had no reroll button"></textarea>
		<div class="autherr" id="repErr"></div>
		<div class="center" style="display:flex;gap:8px;justify-content:center;padding-top:6px"><button class="primary" type="submit">Send report</button><button type="button" id="repCancel">Cancel</button></div></form></div>`;
	document.body.appendChild(box);
	const close = () => box.remove(), ta = box.querySelector('textarea');
	box.onclick = e => { if (e.target === box) close(); };
	box.querySelector('#repCancel').onclick = close;
	ta.focus();
	box.querySelector('#repForm').onsubmit = async ev => {
		ev.preventDefault();
		const btn = box.querySelector('[type=submit]'); btn.disabled = true;
		try { await CARE.send('report', ta.value.trim()); close(); toast('Report sent. Thanks!'); }
		catch (e) { box.querySelector('#repErr').textContent = "Couldn't send it. Check your connection and try again."; btn.disabled = false; }
	};
};

// ---------- 3. what's new ----------
CARE.newsDialog = (all = false) => {
	const seen = localStorage.getItem(CARE.NEWS_KEY) || '';
	const list = all ? CARE.NEWS : CARE.NEWS.filter(n => n.id > seen);
	if (!list.length) return;
	localStorage.setItem(CARE.NEWS_KEY, CARE.NEWS[0].id);
	const box = document.createElement('div');
	box.className = 'modal newsm';
	box.innerHTML = `<div class="panel modal-card" role="dialog" aria-label="What's new"><h2 style="margin:0 0 6px">✨ What's new</h2>
		${list.map(n => `<div class="newsday"><div class="note">${careEsc(new Date(n.id.slice(0, 10) + 'T12:00').toLocaleDateString([], { month: 'long', day: 'numeric' }))}</div><ul>${n.items.map(i => `<li>${i}</li>`).join('')}</ul></div>`).join('')}
		<div class="center" style="padding-top:6px"><button class="primary" id="newsOk">Got it</button></div></div>`;
	document.body.appendChild(box);
	const close = () => box.remove();
	box.onclick = e => { if (e.target === box) close(); };
	box.querySelector('#newsOk').onclick = close;
};
// after sign-in: new players don't get a list of changes (everything is new to them)
CARE.afterSignIn = () => {
	const seen = localStorage.getItem(CARE.NEWS_KEY);
	const created = ACCOUNT.profile && ACCOUNT.profile.created;
	if (!seen && created && Date.now() - created < 3 * 864e5) { localStorage.setItem(CARE.NEWS_KEY, CARE.NEWS[0].id); return; }
	if (!CARE.inGame()) setTimeout(() => CARE.newsDialog(), 1200);
};
