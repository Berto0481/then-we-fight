// And Then We Fight!: the "How to play" guide. A button on the home screen opens it any time; it opens once by itself
// for a new player (signed in, no matches played yet). Short pages, one per part of the site.
'use strict';
const GUIDE = {
	PAGES: [
		['start', 'Start here', `
			<p><b>And Then We Fight!</b> is a Pokémon draft game. You roll Pokémon, draft a team of 7, build their sets, then battle a best of 3.</p>
			<ol>
				<li><b>Draft:</b> roll Pokémon and pick your team, one at a time.</li>
				<li><b>Build:</b> choose moves, items and natures, or let ✨ Recommend do it.</li>
				<li><b>Battle:</b> first to 2 wins takes the match.</li>
			</ol>
			<p>Play a friend online (<b>Host online</b> gives you a room code to send them), or play <b>Claudio</b>, the site's own opponent, any time.</p>
			<p>Winning earns <b>Battle Points</b> for card packs, and your <b>partner Pokémon</b> waits for you on the home screen.</p>`],
		['draft', 'Drafting', `
			<p>Each round you roll Pokémon and keep one. The two of you draft at your own pace.</p>
			<ul>
				<li><b>Standard Draft:</b> after the draft, each Pokémon picks one of its own abilities.</li>
				<li><b>Random Abilities Draft:</b> abilities are rolled at random. You can reroll one only if it would do nothing on that Pokémon.</li>
				<li><b>Legendary</b>, <b>Mega</b> and <b>Generations</b> drafts change which Pokémon can roll. <b>Fusion</b> fuses three Pokémon into one, and <b>Mega Stone</b> matches Pokémon with stones.</li>
			</ul>
			<p>In Standard Draft you can keep a Pokémon as rolled or take any later evolution.</p>
			<p><b>✨ Draft help</b> marks a suggested pick and shows what your team still needs. Only you see your hints, and you can turn them off.</p>`],
		['build', 'Building your team', `
			<p>Open the team builder to give each Pokémon its moves, item, nature and EVs.</p>
			<ul>
				<li><b>✨ Recommend team</b> builds all 7 as one team: it covers the other team, spreads out your weaknesses and keeps roles from doubling up.</li>
				<li><b>Team plan</b> shows your game plan, who brings each role, a weakness chart, and what each possible ban would cost you.</li>
				<li><b>✨ Recommend 6</b> picks who to bring.</li>
			</ul>
			<p>You build once for the whole match: the same sets play every game.</p>`],
		['battle', 'Battles', `
			<ul>
				<li>Each match is a <b>best of 3</b>. You bring 6 of your 7 each game.</li>
				<li>When you lose a game, you <b>ban one</b> of the Pokémon your opponent brought, for the rest of the match.</li>
				<li>Your opponent's held items stay hidden until they show up in battle.</li>
				<li>A move's info shows how much damage it does to the Pokémon in front of you.</li>
			</ul>
			<p>After a match: <b>🔁 Rematch</b> for a new draft against the same opponent, or <b>Same teams again</b>. Replays are saved in 📜 Match history.</p>`],
		['claudio', 'Playing Claudio', `
			<p>Claudio drafts and battles on his own, and only sees what a real opponent would.</p>
			<ul>
				<li><b>Easy</b> and <b>Normal</b> to learn, <b>Hard</b> for a real fight, <b>Expert</b> once you beat Hard.</li>
				<li>Harder levels pay more Battle Points.</li>
				<li>An unfinished match waits on the home screen, even on your other devices.</li>
			</ul>`],
		['friends', 'Friends', `
			<ul>
				<li><b>Host online</b> and send your friend the room code, or join theirs. Open rooms also show on the home screen.</li>
				<li>Turn on <b>🔔 Notifications</b> in your profile for trades, messages, your free packs, your partner, and <b>⚔ Your turn</b> when a friend is waiting on your move.</li>
				<li>Tap a player's name to see their profile and send them a message. Trade cards from your binder.</li>
			</ul>`],
		['cards', 'Cards', `
			<ul>
				<li>Matches give you <b>Battle Points (BP)</b>, and you get free packs every day.</li>
				<li>Spend BP on booster packs from every set. Every 10th pack of a set brings a card you don't have yet.</li>
				<li>Keep cards in your binder, sell duplicates for BP, and trade with friends: any card, as long as you both agree.</li>
			</ul>`],
		['partner', 'Your partner', `
			<p>Pick a <b>partner Pokémon</b> in your profile. It lives on the home screen: feed it, play with it and give it a bath.</p>
			<p>Friends can see how it's doing and pet it too.</p>
			<p>In your profile you can also choose your trainer and a motto, and use <b>Report a problem</b> if something looks wrong.</p>`],
	],
	open(page = 'start') {
		document.querySelectorAll('.guidem').forEach(m => m.closest('.modal').remove());
		const box = document.createElement('div');
		box.className = 'modal';
		const draw = id => {
			const k = Math.max(0, GUIDE.PAGES.findIndex(p => p[0] === id)), [pid, title, html] = GUIDE.PAGES[k];
			box.innerHTML = `<div class="panel modal-card guidem" role="dialog" aria-label="How to play">
				<h2 style="margin:0 0 8px">📖 How to play</h2>
				<div class="guidetabs" role="tablist">${GUIDE.PAGES.map(([p, t]) => `<button class="chip ${p === pid ? 'on primary' : ''}" role="tab" aria-selected="${p === pid}" data-gpage="${p}">${t}</button>`).join('')}</div>
				<div class="guidebody"><h3>${title}</h3>${html}</div>
				<div class="guidenav">${k > 0 ? `<button data-gpage="${GUIDE.PAGES[k - 1][0]}">← ${GUIDE.PAGES[k - 1][1]}</button>` : '<span></span>'}
					${k < GUIDE.PAGES.length - 1 ? `<button class="primary" data-gpage="${GUIDE.PAGES[k + 1][0]}">${GUIDE.PAGES[k + 1][1]} →</button>` : '<button class="primary" id="guideDone">Let\'s play</button>'}</div>
			</div>`;
			box.querySelectorAll('[data-gpage]').forEach(b => b.onclick = () => draw(b.dataset.gpage));
			const done = box.querySelector('#guideDone'); if (done) done.onclick = () => box.remove();
			const body = box.querySelector('.guidebody'); if (body) body.scrollTop = 0;
		};
		draw(page);
		box.onclick = e => { if (e.target === box) box.remove(); };
		document.body.appendChild(box);
		try { localStorage.setItem('dr-guide-seen', '1'); } catch {}
	},
	// once, by itself, for a new player: signed in, never opened the guide, no matches yet
	maybeAuto() {
		try {
			if (localStorage.getItem('dr-guide-seen')) return;
			if (typeof ACCOUNT === 'undefined' || !ACCOUNT.profile) return;
			const hist = JSON.parse(localStorage.getItem('dr-history') || '[]');
			if (Array.isArray(hist) && hist.length) { localStorage.setItem('dr-guide-seen', '1'); return; } // already playing: no need
			if (typeof MODE !== 'undefined' && MODE !== 'menu') return;
			GUIDE.open();
		} catch {}
	},
};
(() => {
	const css = document.createElement('style');
	css.textContent = `
.guidem { width: min(620px, 100%); max-height: min(86vh, 760px); display: flex; flex-direction: column; }
.guidetabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.guidebody { overflow-y: auto; line-height: 1.5; padding-right: 4px; }
.guidebody h3 { margin: 4px 0 8px; }
.guidebody p { margin: 0 0 10px; }
.guidebody ul, .guidebody ol { margin: 0 0 10px; padding-left: 22px; }
.guidebody li { margin-bottom: 6px; }
.guidenav { display: flex; justify-content: space-between; gap: 8px; padding-top: 10px; }
`;
	document.head.appendChild(css);
})();
