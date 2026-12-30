// And Then We Fight: Bond Cards. When your partner Pokémon reaches max bond (5 hearts), you earn a 1-of-1 card of
// you and that Pokémon. The admin makes the art (Gemini, from a ready-made prompt and the reference images shown in
// the Admin section of their profile), uploads it, and your ONE OF ONE pack appears in Cards → Packs (tcg-promo.js).
// One per Pokémon per player; a shiny partner gets a shiny card.
//   bondcards/{uid}_{s}   a request: { uid, name, s, n, shiny, at, status: 'waiting' | 'done', card }
//   promocards/{id}       a made card: { i, n, owner, ot, s, shiny, img (JPEG data URL), at } (the admin writes these)
'use strict';
const BOND = { MAX: 5, mine: {}, started: false };
// the two cards made by hand before Bond Cards existed count as done
BOND.MADE = { 'gmxCw9i4aUNO92qoKEDlkEoI5pN2_zeraora': 'atwf-2', 'lDnMrIfmWPZDt8rdgfQOYvRNt643_mew': 'atwf-1' };
BOND.on = () => typeof ACCOUNT !== 'undefined' && ACCOUNT.db && ACCOUNT.profile && ACCOUNT.profile.uid && !(typeof MODE !== 'undefined' && MODE === 'test');
BOND.key = (uid, s) => `${uid}_${s}`;
BOND.cardId = (uid, s) => `atwf-b-${uid.slice(0, 8)}-${s}`;

// your partner just got a heart (pet.js), or you opened the site: ask for any Bond Card you've earned
BOND.check = async st => {
	if (!BOND.on() || !st || typeof PET === 'undefined' || PET.hearts(st.bond || 0) < BOND.MAX) return;
	const uid = ACCOUNT.profile.uid, key = BOND.key(uid, st.s);
	if (BOND.MADE[key] || BOND.mine[key]) return;
	try {
		const ref = ACCOUNT.db.doc(`bondcards/${key}`), d = await ref.get();
		if (d.exists) { BOND.mine[key] = d.data(); return; }
		const req = { uid, name: ACCOUNT.profile.name, s: st.s, n: st.n || st.s, shiny: !!st.shiny, at: Date.now(), status: 'waiting' };
		await ref.set(req);
		BOND.mine[key] = req;
		toast(`💞 Max bond with ${req.n}! Your Bond Card is being made. It'll show up in Cards → Packs.`);
	} catch (e) { console.warn('bond card', e.code || e); }
};
// on opening the site: your partners already at max bond, and (for the admin) the cards waiting to be made
BOND.start = async () => {
	if (BOND.started || !BOND.on()) return;
	BOND.started = true;
	const uid = ACCOUNT.profile.uid;
	try {
		(await ACCOUNT.db.collection('bondcards').where('uid', '==', uid).get()).docs.forEach(d => { BOND.mine[d.id] = d.data(); });
		const pets = (await ACCOUNT.db.collection(`members/${uid}/pets`).get()).docs.map(d => d.data());
		for (const st of pets) await BOND.check(st);
	} catch (e) { console.warn('bond cards', e.code || e); }
	if (ACCOUNT.profile.admin) setTimeout(async () => {
		const list = await BOND.waiting(), n = list.length; if (!n) return;
		const old = list.filter(r => Date.now() - r.at > 86400e3), days = old.length ? Math.floor((Date.now() - old[0].at) / 86400e3) : 0;
		toast(old.length ? `⏰ ${old[0].name}'s Bond Card with ${old[0].n} has waited ${days} day${days > 1 ? 's' : ''}${n > 1 ? ` (${n} waiting)` : ''}: your profile → Bond Cards.` : `🎨 ${n} Bond Card${n > 1 ? 's' : ''} waiting to be made (your profile → Bond Cards).`);
	}, 4000);
};
BOND.waiting = async () => {
	try { return (await ACCOUNT.db.collection('bondcards').where('status', '==', 'waiting').get()).docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.at - b.at); }
	catch (e) { console.warn('bond waiting', e.code || e); return []; }
};
// a line for the pet screen: where your Bond Card is at
BOND.status = s => {
	if (!BOND.on()) return '';
	const key = BOND.key(ACCOUNT.profile.uid, s), r = BOND.mine[key];
	const made = typeof TCG !== 'undefined' && (TCG.PROMO.cards || []).some(c => c.owner === ACCOUNT.profile.uid && c.s === s);
	if (BOND.MADE[key] || made || (r && r.status === 'done')) return '💞 Bond Card earned';
	if (r) return '💞 Max bond! Your Bond Card is being made';
	return '';
};

// ---------- the admin's side ----------
BOND.TYPES = { normal: 'Colorless', fire: 'Fire', water: 'Water', grass: 'Grass', electric: 'Lightning', psychic: 'Psychic', fighting: 'Fighting', dark: 'Darkness', steel: 'Metal', dragon: 'Dragon', fairy: 'Psychic', ghost: 'Psychic', poison: 'Darkness', ground: 'Fighting', rock: 'Fighting', bug: 'Grass', ice: 'Water', flying: 'Colorless' };
// what PokéAPI calls a Pokémon ("Zoroark-Hisui" → "zoroark-hisui"), for its official artwork, typing and stats
BOND.apiName = n => String(n).toLowerCase().replace(/♀/g, '-f').replace(/♂/g, '-m').replace(/[.'’:%]/g, '').replace(/é/g, 'e').replace(/\s+/g, '-');
BOND.lookup = async r => {
	try {
		const p = await fetch(`https://pokeapi.co/api/v2/pokemon/${BOND.apiName(r.n)}`).then(x => x.ok ? x.json() : null);
		if (!p) return null;
		const bst = p.stats.reduce((a, s) => a + s.base_stat, 0);
		return { art: p.sprites.other['official-artwork'][r.shiny ? 'front_shiny' : 'front_default'], hp: Math.max(60, Math.min(340, Math.round(bst / 4.6 / 10) * 10)), energy: BOND.TYPES[p.types[0].type.name] || 'Colorless' };
	} catch { return null; }
};
// the trainer's look on their earlier cards (for the prompt), and the card to attach as the style reference
BOND.LOOKS = {
	gmxCw9i4aUNO92qoKEDlkEoI5pN2: 'short black hair, black square glasses, a light beard, a blue short-sleeved button-up shirt over a navy tee, a green backpack, black cargo pants and a black watch',
	lDnMrIfmWPZDt8rdgfQOYvRNt643: 'long curly dark brown hair, round red glasses, a blue and teal track jacket over a navy top, a gold necklace and denim shorts',
};
BOND.refCard = uid => {
	const mine = (TCG.PROMO.cards || []).filter(c => c.owner === uid);
	return mine.length ? mine[mine.length - 1].img.replace(/\.jpg$/, '-l.jpg') : 'tcg/img/atwf-2-l.jpg';
};
BOND.prompt = (r, info) => {
	const who = r.name, mon = r.n, sh = r.shiny ? ' in its shiny coloring' : '', looks = BOND.LOOKS[r.uid];
	return `Create a brand-new full-art Pokémon Trading Card Game card, portrait 3:4, in exactly the same style, frame, layout, typography and painting quality as the first image I attached (a "Special Illustration" style card with a silver frame, the title bar at the top, an Ability box, one attack, the weakness/resistance/retreat row, flavor text and the "1 OF 1" and "001/001" marks at the bottom).
The trainer on the card is the same person as on that card${looks ? ` (${looks})` : ''}: same face, skin tone, hair, glasses and outfit, drawn in the same semi-realistic anime style, smiling and posing with their partner.
Their partner is ${mon}${sh}, as in the second image I attached (keep its exact design${r.shiny ? ' and its shiny colors' : ''}), standing beside the trainer, full body, like a close team.
The background is a dramatic scene that fits ${mon} and its type, with matching light effects.
Card text, spelled exactly: title "${who}'s ${mon}", the small line under it "${who}'s Pokémon", "BASIC", "HP ${info ? info.hp : 120}" with the ${info ? info.energy : 'matching'} energy symbol. Invent one fitting Ability (red Ability label) and one attack for ${mon} with a short effect, the right energy costs and damage. Write a one- or two-line flavor text about the bond between ${who} and ${mon}. At the bottom: "illus. TCG Special", "H", "1 OF 1", "001/001" and a gold star.
Keep all text sharp, correctly spelled and inside the card. No extra borders, no watermark, nothing outside the card.`;
};
// a picture → a JPEG small enough for one database record (under ~700 KB)
BOND.shrink = file => new Promise((res, rej) => {
	const img = new Image();
	img.onload = () => {
		let w = Math.min(760, img.naturalWidth), q = 0.86, url = '';
		for (let k = 0; k < 6; k++) {
			const h = Math.round(w * img.naturalHeight / img.naturalWidth), c = document.createElement('canvas');
			c.width = w; c.height = h; c.getContext('2d').drawImage(img, 0, 0, w, h);
			url = c.toDataURL('image/jpeg', q);
			if (url.length < 700e3) return res(url);
			q -= 0.08; w = Math.round(w * 0.9);
		}
		res(url);
	};
	img.onerror = () => rej(new Error('not a picture'));
	img.src = URL.createObjectURL(file);
});
BOND.openAdmin = async () => {
	document.querySelectorAll('.modal.bondadm').forEach(m => m.remove());
	const box = document.createElement('div'), e = BADGES.esc;
	box.className = 'modal bondadm';
	box.onclick = ev => { if (ev.target === box) box.remove(); };
	box.innerHTML = '<div class="panel modal-card bondcard"><div class="sub center" style="padding:24px">Loading…</div></div>';
	document.body.appendChild(box);
	const list = await BOND.waiting(), card = box.querySelector('.bondcard');
	if (!list.length) { card.innerHTML = '<h2>Bond Cards</h2><div class="sub">Nothing waiting. When someone\'s partner reaches max bond, it shows up here.</div><div class="center"><button id="bdClose">Close</button></div>'; card.querySelector('#bdClose').onclick = () => box.remove(); return; }
	const infos = await Promise.all(list.map(BOND.lookup));
	card.innerHTML = `<h2>Bond Cards waiting (${list.length})</h2>
		<div class="sub">For each: copy the prompt, attach the two pictures in the Gemini app (the card first, then the Pokémon), save what it makes, then upload it here and send.</div>
		${list.map((r, i) => `<div class="bdrow" data-i="${i}">
			<div class="bdhead"><b>${e(r.name)}'s ${e(r.n)}</b>${r.shiny ? ' <span class="chip">✨ shiny</span>' : ''}<span class="note">max bond ${new Date(r.at).toLocaleDateString()}</span></div>
			<div class="bdrefs"><a href="${e(BOND.refCard(r.uid))}" target="_blank" download><img src="${e(BOND.refCard(r.uid))}" alt="Style and likeness reference"><span>1 · Card (style, likeness)</span></a>
				${infos[i] && infos[i].art ? `<a href="${e(infos[i].art)}" target="_blank" download><img src="${e(infos[i].art)}" alt="${e(r.n)}"><span>2 · ${e(r.n)}${r.shiny ? ' (shiny)' : ''}</span></a>` : `<span class="note">Couldn't find ${e(r.n)}'s artwork: attach any good picture of it.</span>`}</div>
			<div class="bdbtns"><button class="bdcopy">📋 Copy prompt</button><button class="bddl">⬇ Both pictures</button><label class="bdup"><input type="file" accept="image/*" hidden><span class="chip">⬆ Upload card</span></label></div>
			<div class="bdprev"></div>
		</div>`).join('')}
		<div class="center"><button id="bdClose">Close</button></div>`;
	card.querySelector('#bdClose').onclick = () => box.remove();
	card.querySelectorAll('.bdrow').forEach(row => {
		const r = list[+row.dataset.i], info = infos[+row.dataset.i];
		row.querySelector('.bddl').onclick = async () => {
			const files = [[BOND.refCard(r.uid), `1-card-${r.name}.jpg`], [info && info.art, `2-${r.n}${r.shiny ? '-shiny' : ''}.png`]].filter(f => f[0]);
			for (const [url, name] of files) {
				try {
					const blob = await fetch(url).then(x => { if (!x.ok) throw new Error(x.status); return x.blob(); });
					const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name.replace(/[^\w.-]+/g, '-');
					document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
				} catch { window.open(url, '_blank'); }
				await new Promise(res => setTimeout(res, 400));
			}
			toast('Saved both pictures: attach them in Gemini, the card first.');
		};
		row.querySelector('.bdcopy').onclick = async () => { try { await navigator.clipboard.writeText(BOND.prompt(r, info)); toast('Prompt copied: paste it into Gemini with the two pictures.'); } catch { prompt('Copy this prompt:', BOND.prompt(r, info)); } };
		row.querySelector('input[type=file]').onchange = async ev => {
			const f = ev.target.files[0]; if (!f) return;
			let url; try { url = await BOND.shrink(f); } catch { toast("That doesn't look like a picture."); return; }
			const prev = row.querySelector('.bdprev');
			prev.innerHTML = `<img src="${url}" alt="The new card"><div><button class="primary bdsend">Send to ${e(r.name)}</button> <button class="bdagain">Pick another</button></div>`;
			prev.querySelector('.bdagain').onclick = () => row.querySelector('input[type=file]').click();
			prev.querySelector('.bdsend').onclick = async () => {
				const id = BOND.cardId(r.uid, r.s), c = { i: id, n: `${r.name}'s ${r.n}`, no: '001/001', t: '5', r: 'One of One', k: 'P', s: r.s, shiny: !!r.shiny, owner: r.uid, ot: r.name, img: url, at: Date.now() };
				try {
					await ACCOUNT.db.doc(`promocards/${id}`).set(c);
					await ACCOUNT.db.doc(`bondcards/${r.id}`).set({ status: 'done', card: id, made: Date.now() }, { merge: true });
					toast(`Sent! ${r.name}'s pack is waiting in Cards → Packs.`);
					TCG.promoLoaded = false;
					row.remove();
					if (!card.querySelector('.bdrow')) BOND.openAdmin();
				} catch (err) { console.warn(err); toast("Couldn't send it. Check your connection and try again."); }
			};
		};
	});
};

if (typeof document !== 'undefined') {
	const css = document.createElement('style');
	css.textContent = `
.bondcard { width: min(760px, 95vw); max-height: 92dvh; overflow-y: auto; }
.bdrow { padding: 10px 0; border-top: 1px dashed var(--frame-in); }
.bdhead { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
.bdrefs { display: flex; gap: 12px; margin: 8px 0; flex-wrap: wrap; }
.bdrefs a { display: flex; flex-direction: column; align-items: center; gap: 4px; color: inherit; text-decoration: none; font-size: 12px; }
.bdrefs img { height: 150px; border-radius: 8px; background: #fff; object-fit: contain; }
.bdbtns { display: flex; gap: 8px; align-items: center; } .bdup { cursor: pointer; }
.bdprev { display: flex; gap: 12px; align-items: center; margin-top: 8px; } .bdprev img { height: 220px; border-radius: 10px; }
.petbond { font-size: 12px; color: #e25b8f; font-weight: 700; }
`;
	document.head.appendChild(css);
}
