// In-app battles: Showdown's battle simulator runs in the host's browser (or yours, in test mode), and each
// player watches it in Showdown's own battle viewer (battle-view.html) and picks moves here.
// Seat 0 (the host) is p1, seat 1 is p2.
'use strict';

const BT = {
	open: false,
	status: null, // { phase: 'waiting' | 'battle' | 'over', ready: [bool, bool], score: [n, n], game, names, doubles, winner }
	logs: { p1: [], p2: [], spectator: [] }, // protocol lines each side has seen
	req: { p1: null, p2: null }, // what each side has to choose now
	chosen: { p1: false, p2: false }, // sent a choice, waiting for the other player
	plan: [], // doubles: choices so far this turn, one per active slot
	pendingTarget: null, // doubles: { slot, move } waiting for a target
	tera: false,
	order: [], // team preview: chosen order
	view: { side: null, sent: 0, idle: true, ready: false, plain: false },
	vol: { music: VOL.get('music'), fx: VOL.get('fx') },
};
let HB = null; // host only: { teams: [sets|null, sets|null], battle, seed, inputLog, score, game, doubles }
let engineLoad = null;

const sideOf = seat => seat === 0 ? 'p1' : 'p2';
const battleSeat = () => MODE === 'test' ? testSeat : MODE === 'host' || MODE === 'cpu' ? 0 : 1;
const battleOK = () => ['host', 'guest', 'test', 'cpu'].includes(MODE);
const watching = () => MODE === 'watch';
const viewSide = () => watching() ? 'spectator' : sideOf(battleSeat()); // whose view of the battle this page shows
const runsBattles = () => MODE === 'host' || MODE === 'test' || MODE === 'cpu';

function loadBattleEngine() {
	if (window.DraftBattleEngine) return Promise.resolve();
	if (!engineLoad) engineLoad = new Promise((resolve, reject) => {
		const s = document.createElement('script');
		s.src = 'battle/battle-engine.js?v=__BUILD__';
		s.onload = resolve;
		s.onerror = () => { engineLoad = null; reject(new Error('engine')); };
		document.head.appendChild(s);
	});
	return engineLoad;
}

// ---------- host side: runs the battle ----------
function hbInit() {
	if (!HB) HB = { teams: [null, null], battle: null, seed: null, inputLog: [], score: [0, 0], game: 1, doubles: false, winner: null,
		picks: [null, null], bans: [[], []], banPending: null, matchWinner: null, matchId: Date.now().toString(36) };
	if (!HB.bans) { HB.picks = [null, null]; HB.bans = [[], []]; HB.banPending = null; HB.matchWinner = null; }
	return HB;
}
function hbStatus() {
	const h = hbInit();
	return {
		phase: h.battle ? (h.battle.ended ? 'over' : 'battle') : 'waiting',
		ready: [!!h.teams[0], !!h.teams[1]],
		score: h.score.slice(), game: h.game, doubles: h.doubles, winner: h.winner,
		timer: Number(S.settings.battleTimer) || 0, matchId: h.matchId || 'm',
		timeLeft: ['p1', 'p2'].map(s => h.battle && !h.battle.ended && h.deadline && h.deadline[s] && !BT.chosen[s] ? Math.max(0, h.deadline[s] - Date.now()) : null),
		names: [S.players[0] ? S.players[0].name : 'Player 1', S.players[1] ? S.players[1].name : 'Player 2'],
		bans: [0, 1].map(seat => h.bans[seat].map(i => monBrief(seat, i))),
		banPending: h.banPending ? { ...h.banPending, options: (h.picks[h.banPending.target] || []).filter(i => !h.bans[h.banPending.target].includes(i)).map(i => monBrief(h.banPending.target, i)) } : null,
		matchWinner: h.matchWinner, forfeit: (h.forfeit || [false, false]).slice(),
		teamSizes: [0, 1].map(seat => draftedTeam(seat).length),
	};
}
// Bo3 match rules: bring up to 6 per game; with more than 6 drafted, the loser of a game bans one of the
// Pokémon the winner brought (for the rest of the match); first to 2 wins takes the match.
function hbSafeSet(t, e) {
	t = t && typeof t === 'object' ? t : {};
	const int = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
	const txt = v => String(v == null ? '' : v).replace(/[<>"|\]\n\r]/g, '').slice(0, 40);
	const stats = (o, max, d) => Object.fromEntries(['hp', 'atk', 'def', 'spa', 'spd', 'spe'].map(k => [k, int((o || {})[k], 0, max, d)]));
	return {
		name: e.mega ? e.mega.stone : '', species: e.final.n, ability: e.ability.n, shiny: !!e.final.shiny, gender: '',
		item: txt(t.item), nature: txt(t.nature) || 'Serious', teraType: txt(t.teraType) || e.final.t[0],
		moves: (Array.isArray(t.moves) ? t.moves : []).slice(0, 4).map(txt).filter(Boolean),
		level: int(t.level, 1, 100, 50), evs: stats(t.evs, 252, 0), ivs: stats(t.ivs, 31, 31),
		...(e.fusion || e.mega ? { fusionTypes: e.final.t.slice() } : {}),
		...(e.mega ? { megaStats: e.final.st.slice(), megaStone: e.mega.stone } : {}),
	};
}
function draftedTeam(seat) { const p = LOCAL && LOCAL.state.players[seat]; return (p && p.team) || []; }
// ---------- trainers (cosmetic): the trainer sprite that stands for you in battle ----------
const TRAINERS = 'red,red-gen7,blue,blue-gen7,leaf-gen3,ethan,lyra,lyra-masters,kris,brendan,may,lucas,dawn,barry,hilbert,hilda,rosa,nate,n,cheren,bianca,calem,serena,shauna,tierno,trevor,elio,selene,hau,gladion,lillie,lillie-z,victor,victor-dojo,gloria,gloria-dojo,hop,marnie,bede,leon,florian-s,juliana-s,nemona-s,arven-s,penny,kieran,carmine,akari,rei,volo,ash,ash-alola,ash-hoenn,serena-anime,liko,roy,cynthia,cynthia-gen7,steven,steven-gen6,wallace,lance,diantha,lysandre,alder,iris,lusamine,guzma,acerola,mallow,lana,kiawe,sophocles,hapu,olivia,kukui,nessa,kabu,bea,allister,opal,piers,raihan,rose,sonia,mustard,peony,iono,geeta,rika,poppy,larry,hassel,grusha,ryme,tulip,katy,brassius,kofu,jacq,sada,turo,briar,drayton,lacey,crispin,amarys,giacomo,mela,atticus,ortega,eri,brock,misty,ltsurge,erika,sabrina,blaine,giovanni,whitney,morty,clair,jasmine,elesa,skyla,roxie,korrina,valerie,olympia,wikstrom,malva,drasna,siebold,zinnia,wally,colress,ghetsis,cyrus,mars,jupiter,teamrocket,rocketgrunt,rocketgruntf,galacticgrunt,plasmagrunt,youngster,lass,acetrainer,acetrainerf,veteran,veteranf,hiker,fisherman,swimmer,swimmerf,beauty,blackbelt,battlegirl,psychic,psychicf,scientist,pokemonranger,pokemonrangerf,dragontamer,kimonogirl,ninjaboy,clown,maid,nurse,doctor,gentleman,lady,richboy,bugcatcher,artist,baker,dancer,musician,guitarist,pilot,worker,policeman,sailor,cowgirl,rancher,skier,jogger,cyclist,tuber,tuberf,camper,picnicker,schoolkid,schoolkidf,twins,pokefan,pokefanf,idol,sage,medium,supernerd'.split(',');
// trainers made for one player (a thank-you): only that player's account can choose them (and the admin, on the preview
// only, to check them). Everyone sees them when that player uses one, like any trainer.
const CUSTOM_TRAINERS = {
	mei: { name: 'MEI', img: 'trainers/mei.png', owner: 'lDnMrIfmWPZDt8rdgfQOYvRNt643', gift: true }, // gift: set as hers when she next signs in
	'mei-mew': { name: 'MEI & Mew', img: 'trainers/mei-mew.png', owner: 'lDnMrIfmWPZDt8rdgfQOYvRNt643' },
	berto: { name: 'Berto', img: 'trainers/berto.png', owner: 'gmxCw9i4aUNO92qoKEDlkEoI5pN2' },
	'berto-zeraora': { name: 'Berto & Zeraora', img: 'trainers/berto-zeraora.png', owner: 'gmxCw9i4aUNO92qoKEDlkEoI5pN2' },
};
const knownTrainer = t => TRAINERS.includes(t) || Object.prototype.hasOwnProperty.call(CUSTOM_TRAINERS, t || ''); // can be shown
function canUseTrainer(t) { // can be chosen by the player signed in on this device
	if (TRAINERS.includes(t)) return true;
	const c = Object.prototype.hasOwnProperty.call(CUSTOM_TRAINERS, t || '') && CUSTOM_TRAINERS[t];
	const p = typeof ACCOUNT !== 'undefined' && ACCOUNT.profile;
	return !!(c && p && (p.uid === c.owner || (p.admin && /--preview-/.test(location.hostname))));
}
const myCustomTrainers = () => Object.keys(CUSTOM_TRAINERS).filter(canUseTrainer);
// a surprise: a trainer made for a player (gift: true) quietly becomes their trainer once, the first time they sign in after it
// arrives. 'dr-trainer-gifts' (synced to their account) remembers it was given, so a change they make afterwards sticks.
function giftTrainers() {
	const p = typeof ACCOUNT !== 'undefined' && ACCOUNT.profile;
	if (!p) return;
	const mine = Object.keys(CUSTOM_TRAINERS).filter(t => CUSTOM_TRAINERS[t].owner === p.uid);
	let given = [];
	try { given = JSON.parse(localStorage.getItem('dr-trainer-gifts') || '[]'); } catch {}
	const t = mine.find(x => CUSTOM_TRAINERS[x].gift && !given.includes(x));
	if (!t) return;
	localStorage.setItem('dr-trainer-gifts', JSON.stringify([...new Set([...given, ...mine])]));
	localStorage.removeItem('dr-trainer-0'); localStorage.removeItem('dr-trainer-1');
	localStorage.setItem('dr-trainer', t);
	if (typeof GROUP !== 'undefined' && GROUP.on && GROUP.on()) GROUP.saveLook({ trainer: t }).catch(() => {}); // silently: no message, she finds it herself
}
const trainerImg = t => knownTrainer(t) && CUSTOM_TRAINERS[t] ? CUSTOM_TRAINERS[t].img : `https://atwf-showdown.pages.dev/sprites/trainers/${t}.png`; // our copy of Showdown's (showdown-mirror/)
const trainerName = t => CUSTOM_TRAINERS[t] && knownTrainer(t) ? CUSTOM_TRAINERS[t].name : t.replace(/-(gen\d+|s|z|dojo|masters|anime|alola|hoenn)$/, m => ({ '-s': ' (SV)', '-z': ' (Z)', '-dojo': ' (Dojo)', '-masters': ' (Masters)', '-anime': ' (anime)', '-alola': ' (Alola)', '-hoenn': ' (Hoenn)' })[m] || ` (${m.slice(1)})`)
	.replace(/^./, c => c.toUpperCase()).replace(/^Ltsurge/, 'Lt. Surge').replace(/(acetrainer|rocketgrunt|pokemonranger|swimmer|psychic|veteran|pokefan|schoolkid|tuber)f$/i, '$1 ♀')
	.replace(/^(Teamrocket|Rocketgrunt|Galacticgrunt|Plasmagrunt|Acetrainer|Battlegirl|Pokemonranger|Dragontamer|Kimonogirl|Bugcatcher|Schoolkid)/, w => TRAINER_WORDS[w]); // spaces back in one-word class names
const TRAINER_WORDS = { Teamrocket: 'Team Rocket', Rocketgrunt: 'Rocket Grunt', Galacticgrunt: 'Galactic Grunt', Plasmagrunt: 'Plasma Grunt', Acetrainer: 'Ace Trainer', Battlegirl: 'Battle Girl', Pokemonranger: 'Pokémon Ranger', Dragontamer: 'Dragon Tamer', Kimonogirl: 'Kimono Girl', Bugcatcher: 'Bug Catcher', Schoolkid: 'School Kid' };
// no trainer chosen: the host picks one, so both screens show the same trainer
const DEFAULT_TRAINERS = ['red', 'ethan', 'lyra', 'brendan', 'may', 'lucas', 'dawn', 'hilbert', 'hilda', 'nate', 'rosa', 'calem', 'serena', 'elio', 'selene', 'victor', 'gloria', 'florian-s', 'juliana-s'];
function defaultTrainer(seat) {
	let n = (HB && HB.game) || 1;
	for (const c of String((HB && HB.matchId) || 'm')) n = (n * 31 + c.charCodeAt(0)) >>> 0;
	return DEFAULT_TRAINERS[(n + seat * 7) % DEFAULT_TRAINERS.length];
}
// groups for the picker's filter
const TRAINER_GROUPS = {
	'Player characters': 'red,red-gen7,leaf-gen3,ethan,lyra,lyra-masters,kris,brendan,may,lucas,dawn,hilbert,hilda,rosa,nate,calem,serena,elio,selene,victor,victor-dojo,gloria,gloria-dojo,florian-s,juliana-s,akari,rei',
	'Rivals & friends': 'blue,blue-gen7,barry,n,cheren,bianca,shauna,tierno,trevor,hau,gladion,lillie,lillie-z,hop,marnie,bede,nemona-s,arven-s,penny,kieran,carmine,wally,sonia',
	'Champions & Elite Four': 'cynthia,cynthia-gen7,steven,steven-gen6,wallace,lance,diantha,alder,iris,leon,geeta,kukui,mustard,wikstrom,malva,drasna,siebold,acerola,olivia,hapu,rika,poppy,larry,hassel,crispin,amarys,drayton,lacey',
	'Gym Leaders & captains': 'brock,misty,ltsurge,erika,sabrina,blaine,whitney,morty,clair,jasmine,elesa,skyla,roxie,korrina,valerie,olympia,nessa,kabu,bea,allister,opal,piers,raihan,iono,katy,brassius,kofu,ryme,tulip,grusha,mallow,lana,kiawe,sophocles',
	'Villains': 'giovanni,teamrocket,rocketgrunt,rocketgruntf,cyrus,mars,jupiter,galacticgrunt,ghetsis,colress,plasmagrunt,lysandre,lusamine,guzma,rose,volo,giacomo,mela,atticus,ortega,eri',
	'Professors & others': 'turo,sada,jacq,peony,briar,zinnia,akari',
	'Anime': 'ash,ash-alola,ash-hoenn,serena-anime,liko,roy',
};
const trainerGroup = t => CUSTOM_TRAINERS[t] && knownTrainer(t) ? 'Just for you' : Object.keys(TRAINER_GROUPS).find(g => TRAINER_GROUPS[g].split(',').includes(t)) || 'Trainer classes';
function myTrainer(seat) { const t = localStorage.getItem('dr-trainer-' + seat) || localStorage.getItem('dr-trainer'); return canUseTrainer(t) ? t : null; }
function openTrainerPicker(seat, onPick) {
	const box = document.createElement('div');
	box.className = 'modal';
	let cur = myTrainer(seat), group = 'All', query = '';
	const mine = myCustomTrainers(), ALL = [...mine, ...TRAINERS]; // trainers made just for this player come first
	const groups = ['All', ...(mine.length ? ['Just for you'] : []), ...Object.keys(TRAINER_GROUPS), 'Trainer classes'];
	const list = () => {
		const q = query.trim().toLowerCase().replace(/[^a-z0-9 ]/g, '');
		const shown = ALL.filter((t, k) => ALL.indexOf(t) === k && (group === 'All' || trainerGroup(t) === group) && (!q || trainerName(t).toLowerCase().replace(/[^a-z0-9 ]/g, '').includes(q) || t.includes(q)));
		const grid = box.querySelector('.trainers');
		grid.innerHTML = shown.length ? shown.map(t => `<button class="trainer ${t === cur ? 'on' : ''}" data-tr="${t}" title="${esc(trainerName(t))}"><img src="${trainerImg(t)}" alt="" loading="lazy"><span>${esc(trainerName(t))}</span></button>`).join('')
			: '<div class="sub" style="grid-column:1/-1;padding:20px;text-align:center">No trainer by that name. Try another search or group.</div>';
		grid.querySelectorAll('[data-tr]').forEach(b => b.onclick = () => { cur = b.dataset.tr; grid.querySelectorAll('.trainer').forEach(x => x.classList.toggle('on', x === b)); });
		box.querySelectorAll('[data-trg]').forEach(b => b.classList.toggle('on', b.dataset.trg === group));
	};
	const draw = () => {
		box.innerHTML = `<div class="panel modal-card party trainerpick" role="dialog" aria-label="Choose your trainer">
			<button class="dicebtn" id="trDice" title="Random trainer (press again for another)" aria-label="Random trainer">🎲</button>
			<h2 style="margin:0 0 4px">Choose your trainer</h2>
			<div class="sub">The trainer that stands for you in battle. Both players see it. It's just for looks.</div>
			<div class="trtools"><input type="search" id="trSearch" placeholder="Search trainers (Cynthia, Ash, Lass…)" autocomplete="off">
				<div class="trgroups">${groups.map(g => `<button class="chip" data-trg="${esc(g)}">${esc(g)}</button>`).join('')}</div></div>
			<div class="trainers"></div>
			<div class="center trbtns"><button class="primary" id="trDone">Done</button><button id="trNone">Use the default</button></div></div>`;
		box.querySelector('#trSearch').oninput = e => { query = e.target.value; list(); };
		box.querySelectorAll('[data-trg]').forEach(b => b.onclick = () => { group = b.dataset.trg; list(); });
		// a random trainer from the group you're looking at; press again for another, Done saves it
		box.querySelector('#trDice').onclick = ev => {
			const pool = [...new Set(ALL)].filter(t => group === 'All' || trainerGroup(t) === group);
			if (!pool.length) return;
			let t; do { t = pool[Math.floor(Math.random() * pool.length)]; } while (pool.length > 1 && t === cur);
			cur = t; query = ''; box.querySelector('#trSearch').value = ''; list();
			const d = ev.currentTarget; d.classList.remove('roll'); void d.offsetWidth; d.classList.add('roll');
			const on = box.querySelector('.trainer.on'); if (on) on.scrollIntoView({ block: 'center', behavior: 'smooth' });
		};
		list();
		const toProfile = t => { if (typeof GROUP !== 'undefined' && GROUP.on() && MODE !== 'test') GROUP.saveLook({ trainer: t || '' }).catch(() => {}); };
		box.querySelector('#trDone').onclick = () => { if (cur) { localStorage.setItem('dr-trainer-' + seat, cur); localStorage.setItem('dr-trainer', cur); toProfile(cur); } box.remove(); onPick && onPick(cur); };
		box.querySelector('#trNone').onclick = () => { localStorage.removeItem('dr-trainer-' + seat); localStorage.setItem('dr-trainer', ''); toProfile(''); box.remove(); onPick && onPick(null); };
	};
	draw();
	box.onclick = e => { if (e.target === box) box.remove(); };
	document.body.appendChild(box);
	const on = box.querySelector('.trainer.on'); if (on) on.scrollIntoView({ block: 'center' });
}
function monBrief(seat, i) { const e = draftedTeam(seat)[i], f = e && e.final; return f ? { i, n: f.n, s: f.s, shiny: !!f.shiny } : { i, n: '?' }; }
function bringCount(seat) { return Math.min(6, draftedTeam(seat).length - hbInit().bans[seat].length); }
// everything needed to rebuild the battle: the teams, the random seed and every choice so far (replayed on restore)
function hbSnapshot() {
	const h = HB;
	return { code: NET.code, teams: h.teams, seed: h.seed, inputLog: h.inputLog, score: h.score, game: h.game, doubles: h.doubles, winner: h.winner, counted: h.counted, picks: h.picks, avatars: h.avatars || [null, null], bans: h.bans, banPending: h.banPending, matchWinner: h.matchWinner, matchId: h.matchId, forfeit: h.forfeit || [false, false] };
}
function hbSave() {
	if (MODE === 'cpu' && typeof CPU !== 'undefined') return CPU.save(); // a match vs Claudio saves itself (draft, battle and his memory)
	if (MODE !== 'host') return;
	try { localStorage.setItem('dr-battle', JSON.stringify(hbSnapshot())); } catch {}
}
async function hbStart(replay) {
	const h = HB;
	await loadBattleEngine();
	h.doubles = S.settings.format === 'doubles';
	BT.logs = { p1: [], p2: [], spectator: [] }; BT.req = { p1: null, p2: null }; BT.chosen = { p1: false, p2: false };
	h.lastSent = { p1: 0, p2: 0, spectator: 0 };
	const names = hbStatus().names;
	// vs Claudio: note the match as started, so leaving it unfinished ends that level's win streak
	if (MODE === 'cpu' && typeof TCG !== 'undefined' && TCG.matchStarted) TCG.matchStarted(historyId(h.matchId), CPU.level);
	h.battle = new DraftBattleEngine.DraftBattle({
		doubles: h.doubles, seed: h.seed || undefined,
		p1: { name: names[0], team: JSON.parse(JSON.stringify(h.teams[0])), avatar: (h.avatars || [])[0] || defaultTrainer(0) },
		p2: { name: names[1], team: JSON.parse(JSON.stringify(h.teams[1])), avatar: (h.avatars || [])[1] || defaultTrainer(1) },
		onOutput: (who, text) => {
			if ((who === 'p1' || who === 'p2' || who === 'spectator') && text) BT.logs[who].push(...text.split('\n'));
			if (who.endsWith('error')) toast(text.replace(/^\[[^\]]*\] /, ''));
		},
		onRequest: (who, req) => {
			BT.req[who] = req; BT.chosen[who] = false;
			const t = Number(S.settings.battleTimer) || 0;
			h.deadline = h.deadline || {};
			h.deadline[who] = t && !req.wait ? Date.now() + t * 1000 : null;
		},
		onEnd: info => {
			h.winner = info.winner || null;
			if (!h.counted) {
				h.counted = true;
				const w = h.winner === names[0] ? 0 : h.winner === names[1] ? 1 : null; // null: a tie, replay the game
				if (w !== null) {
					h.score[w]++;
					if (h.score[w] >= (Number(S.settings.bestOf) === 5 ? 3 : 2)) h.matchWinner = w; // first to 2 (a tournament final: first to 3)
					else if (draftedTeam(w).length > 6 && draftedTeam(w).length - h.bans[w].length > 6) h.banPending = { by: 1 - w, target: w };
				}
			}
			if (typeof GROUP !== 'undefined') setTimeout(() => GROUP.recordMatch(), 0);
			if (typeof TOUR !== 'undefined' && TOUR.cur) setTimeout(() => TOUR.report(hbStatus()), 0);
		},
	});
	h.seed = h.battle.seed;
	if (replay) for (const [who, choice] of replay) h.battle.choose(who, choice); // after a refresh: rebuild the same battle
	h.inputLog = h.battle.inputLog;
	if (typeof GROUP !== 'undefined') GROUP.recordMatch(); // the match is on: 'live' until someone wins 2 games
}
async function hbAction(seat, action, data = {}) {
	const h = hbInit(), side = sideOf(seat);
	if (action === 'ready') {
		if (h.battle && !h.battle.ended) return 'The battle already started.';
		if (h.banPending) return `Waiting for ${hbStatus().names[h.banPending.by]} to ban a Pokémon.`;
		if (h.matchWinner !== null) return 'The match is over. Start a new match first.';
		if (h.battle && h.battle.ended) { h.battle = null; h.teams = [null, null]; h.picks = [null, null]; h.seed = null; h.inputLog = []; h.winner = null; h.counted = false; h.game++; }
		if (!Array.isArray(data.team) || !data.team.length) return 'Your team is empty.';
		const picks = Array.isArray(data.picks) ? data.picks.map(Number) : null;
		if (!picks || picks.length !== data.team.length || new Set(picks).size !== picks.length) return 'Choose which Pokémon to bring.';
		if (picks.some(i => h.bans[seat].includes(i) || !draftedTeam(seat)[i])) return 'You can\'t bring a banned Pokémon.';
		if (picks.length !== bringCount(seat)) return `Bring ${bringCount(seat)} Pokémon.`;
		// the guest's page isn't trusted: each Pokémon is what they drafted (species, ability, Mega or fusion stats and
		// types come from our own copy of the draft), with a real level, EVs, IVs and at most 4 moves
		if (MODE === 'host' && seat === 1) data.team = data.team.map((t, k) => hbSafeSet(t, draftedTeam(seat)[picks[k]]));
		h.teams[seat] = data.team; h.picks[seat] = picks;
		h.avatars = h.avatars || [null, null];
		h.avatars[seat] = knownTrainer(data.avatar) || (MODE === 'cpu' && seat === 1 && data.avatar === 'claudio') ? data.avatar : null;
		if (h.teams[0] && h.teams[1]) {
			try { await hbStart(); } catch (e) { console.error(e); h.battle = null; return "Couldn't load the battle engine. Check your connection and try again."; }
		}
	} else if (action === 'ban') {
		const b = h.banPending, i = Number(data.index);
		if (!b || b.by !== seat) return 'Not your ban.';
		if (!(h.picks[b.target] || []).includes(i) || h.bans[b.target].includes(i)) return 'Ban one of the Pokémon they brought.';
		h.bans[b.target].push(i); h.banPending = null;
	} else if (action === 'newmatch') {
		if (h.battle && !h.battle.ended) return 'Finish or forfeit the current game first.';
		if (MODE === 'host' && seat === 1 && h.matchWinner === null && (h.score[0] + h.score[1]) > 0) return 'The match isn\'t over yet.'; // the guest can't wipe a score they're losing
		HB = null; hbInit().game = 1; BT.logs = { p1: [], p2: [], spectator: [] }; BT.req = { p1: null, p2: null };
	} else if (action === 'unready') {
		if (h.battle && !h.battle.ended) return 'The battle already started.';
		h.teams[seat] = null;
	} else if (action === 'choose') {
		if (!h.battle) return 'No battle yet.';
		BT.chosen[side] = true; // (a finished turn sends new requests right away, which clears this)
		const err = h.battle.choose(side, String(data.choice || ''));
		if (err) { BT.chosen[side] = false; return err.replace(/^\[[^\]]*\] /, ''); }
	} else if (action === 'undo') {
		if (!h.battle) return null;
		h.battle.undo(side);
		BT.chosen[side] = false;
	} else if (action === 'forfeit') {
		if (!h.battle || h.battle.ended) return null;
		(h.forfeit = h.forfeit || [false, false])[seat] = true; // a match you forfeited a game in earns no Battle Points if you lose it
		h.battle.forfeit(side);
	} else if (action === 'sync') {
		// guest reconnected or reloaded: resend everything
		if (h.lastSent) h.lastSent.p2 = 0;
	}
	hbSave();
	hbBroadcast();
	return null;
}
function hbBroadcast() {
	const h = HB, status = hbStatus();
	BT.status = status;
	noteHistory();
	if (!BT.open && S) render();
	if (MODE === 'host' && NET.conn && NET.conn.open) {
		const from = (h.lastSent && h.lastSent.p2) || 0;
		try { NET.conn.send({ type: 'battle', status, from, lines: BT.logs.p2.slice(from), req: BT.req.p2, chosen: BT.chosen.p2 }); if (h.lastSent) h.lastSent.p2 = BT.logs.p2.length; } catch {} // (a dropped connection gets the whole battle on reconnect)
	}
	if ((MODE === 'host' || MODE === 'cpu') && NET && NET.watchers && NET.watchers.size) {
		const from = (h.lastSent && h.lastSent.spectator) || 0;
		sendWatchers({ type: 'battle', status, from, lines: BT.logs.spectator.slice(from), req: null });
		if (h.lastSent) h.lastSent.spectator = BT.logs.spectator.length;
	}
	renderBattle();
	if (MODE === 'cpu' && typeof CPU !== 'undefined') CPU.tick();
}
// restore a battle after the host refreshes the page
async function hbRestore(fromSave) {
	let saved = fromSave || null;
	if (!saved) try { saved = JSON.parse(localStorage.getItem('dr-battle') || 'null'); } catch {}
	if (!saved || (!fromSave && saved.code !== NET.code) || !S || S.phase !== 'done') return;
	HB = { teams: saved.teams, battle: null, seed: saved.seed, inputLog: [], score: saved.score || [0, 0], game: saved.game || 1, doubles: !!saved.doubles, winner: saved.winner || null, counted: !!saved.counted,
		picks: saved.picks || [null, null], avatars: saved.avatars || [null, null], bans: saved.bans || [[], []], banPending: saved.banPending || null, matchWinner: saved.matchWinner ?? null, matchId: saved.matchId || 'm', forfeit: saved.forfeit || [false, false] };
	if (saved.teams[0] && saved.teams[1] && saved.seed) {
		try { await hbStart(saved.inputLog || []); } catch (e) { console.error(e); } // (a game that already ended was counted before: HB.counted stops a double count)
	}
	BT.status = hbStatus();
	if (HB.lastSent) HB.lastSent = { p1: 0, p2: 0, spectator: 0 }; // the guest gets the whole battle again
	hbBroadcast(); // shows "Back to the battle" right away, and tells the guest if it's connected
}
// a spectator joined (or got out of step): send them the whole battle so far
function hbWatchSync(conn) {
	if (!HB) return;
	try { conn.send({ type: 'battle', status: hbStatus(), from: 0, lines: BT.logs.spectator.slice(), req: null }); } catch {}
}
function hbReset() { HB = null; BT.status = null; BT.logs = { p1: [], p2: [], spectator: [] }; BT.req = { p1: null, p2: null }; if (MODE === 'host' || MODE === 'guest' || MODE === 'menu') try { localStorage.removeItem('dr-battle'); } catch {} } // (test and Claudio games never touch a saved online room)

// ---------- guest side ----------
function guestBattle(msg) {
	BT.status = msg.status;
	setTimeout(noteHistory, 0); // (after the new lines are in)
	const key = watching() ? 'spectator' : 'p2';
	if (msg.from === 0 || msg.from === BT.logs[key].length) {
		BT.logs[key] = msg.from === 0 ? msg.lines.slice() : BT.logs[key].concat(msg.lines);
		if (msg.from === 0) BT.view.sent = 0, BT.view.side = null; // (re)load the viewer from the start
	} else {
		if (NET.conn && NET.conn.open) try { NET.conn.send({ type: 'battle-act', action: 'sync' }); } catch {} // missed something: ask for everything again (on reconnect it comes anyway)
		return;
	}
	if (!watching()) { BT.req.p2 = msg.req; BT.chosen.p2 = !!msg.chosen; }
	if (BT.status && BT.status.phase !== 'waiting' && !BT.open && (watching() ? !BT.watchClosed : document.querySelector('#builder').style.display !== 'none')) openBattle();
	if (!BT.open && typeof render === 'function' && S) render();
	renderBattle();
}
const guestPending = new Map();
let guestMsgId = 0;
function battleAct(action, data = {}) {
	if (runsBattles()) return hbAction(battleSeat(), action, data).then(err => { if (err) toast(err); return !err; });
	if (!NET.conn || !NET.conn.open) { toast('Not connected to the host.'); return Promise.resolve(false); }
	const id = ++guestMsgId;
	try { NET.conn.send({ type: 'battle-act', id, action, data }); } catch { toast('Not connected to the host.'); return Promise.resolve(false); }
	return new Promise(resolve => {
		guestPending.set(id, resolve);
		setTimeout(() => { if (guestPending.has(id)) { guestPending.delete(id); toast('The host did not answer.'); resolve(false); } }, 10000);
	});
}
function guestBattleResult(msg) {
	const r = guestPending.get(msg.id);
	if (!r) return;
	guestPending.delete(msg.id);
	if (msg.error) toast(msg.error);
	r(!msg.error);
}

// ---------- opening the battle screen ----------
function battleSets(picks) { // the team builder's sets for the Pokémon you bring, in the simulator's format
	return picks.map(i => {
		const e = BUILD.team[i];
		const set = BUILD.sets[i];
		return {
			name: e.mega ? e.mega.stone : '', species: e.final.n, item: set.item || '', ability: e.ability.n, // Mega Stone Draft: nicknamed after its stone
			moves: set.moves.map(m => m.trim()).filter(Boolean), nature: set.nature || 'Serious',
			evs: { ...set.evs }, ivs: { ...set.ivs }, level: set.level || 50, gender: '',
			shiny: !!e.final.shiny, teraType: set.tera || e.final.t[0],
			...(e.fusion || e.mega ? { fusionTypes: e.final.t.slice() } : {}),
			...(e.mega ? { megaStats: e.final.st.slice(), megaStone: e.mega.stone } : {}),
		};
	});
}
async function pressBattle() {
	if (!battleOK()) return toast('Battles work in online play and test mode.');
	if (MODE === 'test' && BUILD.seat !== testSeat) testSeat = BUILD.seat;
	const st = BT.status;
	if (st && st.banPending) return toast(`Waiting for ${st.names[st.banPending.by]} to ban a Pokémon.`);
	if (st && st.matchWinner !== null && st.matchWinner !== undefined) return openBattle();
	const banned = myBans(BUILD.seat);
	const avail = BUILD.team.map((e, i) => i).filter(i => !banned.includes(i));
	const n = Math.min(6, avail.length);
	if (avail.length > n) return chooseParty(avail, n); // more than 6: pick who comes
	sendParty(avail);
}
// straight into the next game with the sets you already built (the party picker opens if there's a choice to make)
async function nextGame() {
	const seat = battleSeat();
	if (!BUILD || BUILD.seat !== seat) { await openBuilder(seat); if (MODE === 'test') testSeat = seat; }
	await pressBattle();
}
function myBans(seat) { return ((BT.status && BT.status.bans && BT.status.bans[seat]) || []).map(b => b.i); }
async function sendParty(picks) {
	const issues = problems(picks);
	if (issues.length) return toast(`Fix your team first: ${issues[0]}`);
	saveSets();
	try { localStorage.setItem('dr-party-' + BUILD.seat, JSON.stringify(picks)); } catch {}
	if (runsBattles()) toast('Loading the battle engine…');
	const ok = await battleAct('ready', { team: battleSets(picks), picks, avatar: myTrainer(BUILD.seat) });
	if (ok) openBattle();
}
function chooseParty(avail, n) {
	let last = [];
	try { last = JSON.parse(localStorage.getItem('dr-party-' + BUILD.seat) || '[]'); } catch {}
	let chosen = last.filter(i => avail.includes(i)).slice(0, n);
	for (const i of avail) if (chosen.length < n && !chosen.includes(i)) chosen.push(i);
	const box = document.createElement('div');
	box.className = 'modal';
	let why = null;
	const draw = () => {
		box.innerHTML = `<div class="panel modal-card party" role="dialog" aria-label="Choose your party">
			<h2 style="margin:0 0 4px">Choose your ${n}</h2>
			<div class="sub">Pick ${n} of your ${avail.length} Pokémon for this game.${myBans(BUILD.seat).length ? ` Banned this match: ${myBans(BUILD.seat).map(i => esc(BUILD.team[i].final.n)).join(', ')}.` : ''}</div>
			<div class="bmons">${avail.map(i => { const f = BUILD.team[i].final; const on = chosen.includes(i);
				return `<button class="bmon ${on ? 'on' : ''}" data-party="${i}">${sprite(f)}<b>${esc(f.n)}</b>${on ? '<span class="ord">✓</span>' : ''}</button>`; }).join('')}</div>
			${why ? `<details class="bwhy" open><summary>Why these ${n}</summary><ul>${why.map(w => `<li>${esc(w)}</li>`).join('')}</ul></details>` : ''}
			<div class="center" style="padding-top:10px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><button id="partyRec" title="Picks the best ${n} from your builds: strength, shared weaknesses, coverage against their team, and roles">✨ Recommend ${n}</button>
				<button class="primary" id="partyGo" ${chosen.length === n ? '' : 'disabled'}>⚔ Battle with these ${n}</button> <button id="partyCancel">Cancel</button></div></div>`;
		box.querySelector('#partyRec').onclick = async () => {
			try { await loadRecommendData(); } catch (e) { return toast("Couldn't load the recommendation data. Check your connection and try again."); }
			const r = recommendParty(avail, n);
			if (!r) return;
			chosen = r.picks.slice(); why = r.why; draw();
		};
		box.querySelectorAll('[data-party]').forEach(b => b.onclick = () => {
			const i = Number(b.dataset.party), k = chosen.indexOf(i);
			if (k >= 0) chosen.splice(k, 1); else if (chosen.length < n) chosen.push(i); else { chosen.shift(); chosen.push(i); }
			why = null; draw();
		});
		box.querySelector('#partyCancel').onclick = () => box.remove();
		box.querySelector('#partyGo').onclick = () => { box.remove(); sendParty(chosen.slice().sort((a, b) => a - b)); };
	};
	draw();
	document.body.appendChild(box);
}
async function openBattle() {
	// move and item data (move buttons, tooltips, type hints): normally loaded by the team builder, but after a
	// refresh you can come straight back to the battle without opening it
	if (!BD) { try { await loadBuilderData(); } catch (e) { console.error(e); } }
	BT.open = true;
	closePicker && closePicker();
	$('builder').style.display = 'none';
	document.querySelector('main').style.display = 'none';
	$('battle').style.display = '';
	BT.view.side = null; // (re)load the viewer for this seat
	if (!watching()) loadCalc().catch(() => {}); // ready before the first hover
	renderBattle(true);
	window.scrollTo(0, 0);
}
function closeBattle() {
	BT.open = false;
	$('battle').style.display = 'none';
	if (BUILD) { $('builder').style.display = ''; renderBuilder(); } else document.querySelector('main').style.display = '';
}

// ---------- the viewer iframe ----------
window.addEventListener('message', e => {
	const d = e.data || {};
	if (d.from !== 'battle-view' || e.origin !== location.origin || e.source !== viewerWin()) return; // our own viewer only
	if (d.ev === 'ready') { BT.view.ready = true; BT.view.plain = !!d.plain; BT.view.side = null; syncViewer(); }
	else if (d.ev === 'idle') { BT.view.idle = true; clearTimeout(BT.view.watchdog); renderControls(); }
	else if (d.ev === 'busy') { BT.view.idle = false; armWatchdog(); renderControls(); }
	else if (d.ev === 'log' && $('blogwrap')) $('blogwrap').style.display = d.outside ? '' : 'none';
	else if (d.ev === 'relayout') { BT.view.side = null; syncViewer(); }
	else if (d.ev === 'size' && $('bview')) $('bview').style.height = Math.max(120, Math.ceil(d.height)) + 'px';
});
// Your options wait for the animations to finish, but never more than a few seconds: a phone that was asleep or
// in the background can leave the viewer's animation queue paused, and the move buttons must still show up.
function armWatchdog() {
	clearTimeout(BT.view.watchdog);
	BT.view.watchdog = setTimeout(() => { if (!BT.view.idle) { BT.view.idle = true; renderControls(); } }, 8000);
}
// one number per game, the same on both screens (and for spectators): the viewer picks the stage and music from it
function stageNumber() {
	const key = `${NET.code || 'test'}|${(BT.status && BT.status.matchId) || 'm'}|${(BT.status && BT.status.game) || 1}`;
	let h = 7;
	for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0;
	return 1 + (h % 999983);
}
function viewerWin() { const f = $('bview'); return f && f.contentWindow; }
function syncViewer() {
	const w = viewerWin();
	if (!w || !BT.view.ready || !BT.status || BT.status.phase === 'waiting') return;
	const side = viewSide(), log = BT.logs[side];
	if (BT.view.side !== side || BT.view.game !== BT.status.game || BT.view.sent > log.length) {
		BT.view.side = side; BT.view.game = BT.status.game; BT.view.sent = log.length; BT.view.idle = false; armWatchdog();
		w.postMessage({ cmd: 'volume', ...BT.vol }, location.origin);
		BT.view.req = null;
		w.postMessage({ cmd: 'reset', side, lines: log.slice(), num: stageNumber() }, location.origin);
	} else if (BT.view.sent < log.length) {
		const lines = log.slice(BT.view.sent);
		BT.view.sent = log.length; BT.view.idle = false; armWatchdog();
		w.postMessage({ cmd: 'add', lines }, location.origin);
	}
	const req = BT.req[side];
	if (req && req.side && BT.view.req !== req) { BT.view.req = req; w.postMessage({ cmd: 'request', req }, location.origin); }
}

// ---------- rendering ----------
function teamEntries(seat) { return (S.players[seat] && S.players[seat].team) || []; }
function monFromDetails(seat, details) { // our drafted Pokémon (for sprites), from a Showdown "details" string
	const name = details.split(',')[0];
	const fs = teamEntries(seat).map(e => e.final).filter(Boolean);
	// the exact name first (Zapdos is not Zapdos-Galar), then a form Showdown names differently (a Mega, a battle form)
	return fs.find(f => f.n === name) || fs.find(f => name.startsWith(f.n.split('-')[0])) || null;
}
const hpText = cond => { if (!cond) return ''; if (cond.endsWith(' fnt')) return 'fainted'; const [hp] = cond.split(' '); const [a, b] = hp.split('/').map(Number); return b ? Math.max(1, Math.round(a / b * 100)) + '%' : hp; };
function renderBattle(forceFrame) {
	if (!BT.open) return;
	const st = BT.status || (runsBattles() ? hbStatus() : null);
	const seat = battleSeat();
	const head = $('battleHead');
	if (!head || forceFrame) {
		$('battle').innerHTML = `
			<div class="panel bbar" id="battleHead"></div>
			<div class="panel bviewwrap" id="bviewwrap"><iframe id="bview" title="Battle" src="battle-view.html?v=__BUILD__"></iframe></div>
			<div class="panel" id="bcontrols"></div>
			<div class="panel blogwrap" id="blogwrap" style="display:none"><div class="battle-log" id="blog"></div></div>`;
		BT.view.ready = false;
	}
	const names = st ? st.names : ['Player 1', 'Player 2'];
	$('battleHead').innerHTML = `<button id="btBack">${watching() ? '← Teams' : '← Team builder'}</button>
		<div style="flex:1;text-align:center"><h2 style="margin:0">${esc(names[0])} <span class="score">${st ? st.score[0] : 0} – ${st ? st.score[1] : 0}</span> ${esc(names[1])}</h2>
		${battleTitles()}
		<div class="note">Best of 3 · Game ${st ? st.game : 1}${st && st.doubles ? ' · Doubles' : ''}${MODE === 'test' ? ` · playing as <b>${esc(names[seat])}</b>` : ''}${watching() ? ' · 👀 Spectating' : ''}</div>
		${st && st.timer ? `<div class="timers"><span>${esc(names[0])} <b data-timer="0"></b></span> <span>${esc(names[1])} <b data-timer="1"></b></span></div>` : ''}</div>
		${MODE === 'test' ? `<button id="btSwap">Play as ${esc(names[1 - seat])}</button>` : ''}
		<div class="vols">${VOL.button('music')}${VOL.button('fx')}
		<label class="hintsw" title="Damage calcs in the move tooltips, and which of your Pokémon match up well to switch in (only you see these)"><input type="checkbox" id="hintsOn" ${hintsOn() ? 'checked' : ''}> Hints</label></div>`;
	$('btBack').onclick = () => { if (watching()) BT.watchClosed = true; closeBattle(); };
	$('hintsOn').onchange = e => { localStorage.setItem('dr-hints', e.target.checked ? 'on' : 'off'); renderControls(); };
	VOL.bind($('battleHead'));
	if ($('btSwap')) $('btSwap').onclick = () => { testSeat = 1 - testSeat; BT.plan = []; BT.order = []; BT.pendingTarget = null; renderBattle(); };
	$('bviewwrap').style.display = st && st.phase !== 'waiting' ? '' : 'none';
	if (typeof EMOTE !== 'undefined') EMOTE.mount();
	syncViewer();
	renderControls();
}
function renderControls() {
	const box = $('bcontrols');
	if (!box || !BT.open) return;
	const st = BT.status, seat = battleSeat(), side = sideOf(seat), names = st ? st.names : ['', ''];
	const req = BT.req[side];
	let html = '';
	if (watching()) { box.innerHTML = spectatorHTML(st, names); return; }
	if (!st || st.phase === 'waiting') {
		const mine = st && st.ready[seat], theirs = st && st.ready[1 - seat];
		html = `<h2 class="center">${mine ? `Waiting for ${esc(names[1 - seat])} to press Battle!` : 'Press Battle! in your team builder'}</h2>
			<div class="center sub">${mine ? 'Your team is locked in.' : ''} ${theirs ? `${esc(names[1 - seat])} is ready.` : ''}</div>
			<div class="center" style="padding-top:10px">${st && st.game > 1 ? (mine ? '' : '<button class="primary" id="btNext">⚔ Battle with my team</button>') /* games 2 and 3: the sets from game 1, no changes */ : mine ? '<button id="btUnready">Change my team</button>' : '<button class="primary" id="btReady">⚔ Battle with my team</button> <button id="btEdit">Open the team builder</button>'}
			${MODE === 'test' && !theirs ? `<button class="primary" id="btOther">Ready ${esc(names[1 - seat])}'s team</button>` : ''}</div>`;
	} else if (st.phase === 'over' && st.banPending) {
		const b = st.banPending;
		html = b.by === seat ? `<h2 class="center">${esc(names[b.target])} won game ${st.game}. Ban one of their Pokémon</h2>
			<div class="center sub">It can't be used for the rest of the match. You can ban any of the ${b.options.length} they brought.</div>
			<div class="bmons">${b.options.map(o => `<button class="bmon" data-ban="${o.i}">${o.s ? sprite(o) : ''}<b>${esc(o.n)}</b></button>`).join('')}</div>`
			: `<h2 class="center">You won game ${st.game}!</h2><div class="center sub">Score ${esc(names[0])} ${st.score[0]} – ${st.score[1]} ${esc(names[1])}. Waiting for ${esc(names[b.by])} to ban one of your Pokémon…</div>`;
		if (MODE === 'test' && b.by !== seat) html += `<div class="center" style="padding-top:10px"><button id="btSwapBan">Play as ${esc(names[b.by])} to ban</button></div>`;
	} else if (st.phase === 'over' && st.matchWinner !== null && st.matchWinner !== undefined) {
		html = `<h2 class="center">🏆 ${esc(names[st.matchWinner])} wins the match ${st.score[st.matchWinner]}–${st.score[1 - st.matchWinner]}!</h2>
			${banLine(st, names)}
			<div class="center" style="padding-top:10px">${MODE === 'test' || watching() ? '' : '<button class="primary" id="btRematch">🔁 Rematch</button> '}<button id="btNewMatch">Same teams again</button> <button id="btSave">Save replay of game ${st.game}</button></div>
			<div class="center sub">${MODE === 'test' || watching() ? 'Same teams again clears the score and bans.' : 'Rematch: a new draft against the same opponent, with the same settings. Same teams again: a new match with these teams.'}</div>`;
	} else if (st.phase === 'over') {
		const won = st.winner === names[seat];
		html = `<h2 class="center">${st.winner ? `${esc(st.winner)} wins game ${st.game}!` : 'It\'s a tie!'}</h2>
			<div class="center sub">Score: ${esc(names[0])} ${st.score[0]} – ${st.score[1]} ${esc(names[1])}. ${MODE === 'test' ? '' : won ? 'Nice!' : 'Get them next game.'}</div>
			${banLine(st, names)}
			<div class="center" style="padding-top:10px"><button class="primary" id="btNext">⚔ ${st.winner ? `Start game ${st.game + 1}` : 'Replay this game'}</button> <button id="btSave">Save replay</button></div>`; // sets are built once for the whole match: no editing between games
	} else if (!BT.view.idle && !BT.view.plain) {
		html = '<div class="center sub" style="padding:14px">… <button class="ghost" id="btSkipAnim">Skip animation</button></div>';
	} else if (!req || req.wait) {
		html = `<div class="center sub" style="padding:14px">Waiting for ${esc(names[1 - seat])}…</div>`;
	} else if (BT.chosen[side]) {
		html = `<div class="center sub" style="padding:14px">Waiting for ${esc(names[1 - seat])}… <button id="btUndo">Cancel my choice</button></div>`;
	} else {
		// never leave a blank panel: if drawing the options fails, still offer the moves the simulator allows
		try { html = req.teamPreview ? teamPreviewHTML(req, seat) : choiceHTML(req, seat); }
		catch (e) {
			console.error(e);
			html = `<h2 class="center">Choose</h2><div class="center">${req.teamPreview ? '<button class="primary" id="btTeamDefault">Start with the default order</button>'
				: `${((req.active || [])[0] || { moves: [] }).moves.map((m, k) => `<button data-mv="${k + 1}" data-name="${esc(m.move)}" ${m.disabled ? 'disabled' : ''}>${esc(m.move)}</button>`).join(' ')}`}</div>`;
		}
	}
	if (st && st.phase === 'battle') html += `<div class="center" style="padding-top:12px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><button class="ghost" id="btTypes">📖 Type chart</button><button class="ghost" id="btForfeit">Forfeit</button></div>`;
	if (st && st.phase === 'over') html += `<details class="hdetails"><summary>This match so far</summary>${historyHTML(`${NET.code || 'test'}-${st.matchId}`)}</details>`;
	hideTip();
	box.innerHTML = html;
	bindControls(req, seat);
	bindHistory(box);
}
function spectatorHTML(st, names) {
	if (!st || st.phase === 'waiting') return `<h2 class="center">Waiting for the players to start game ${st ? st.game : 1}…</h2>`;
	if (st.phase === 'battle') return `<div class="center sub" style="padding:10px">You're watching live. Hidden info stays hidden: you see what a spectator in Showdown would.</div>`;
	if (st.banPending) return `<h2 class="center">${esc(names[st.banPending.target])} won game ${st.game}!</h2><div class="center sub">${esc(names[st.banPending.by])} is choosing a Pokémon to ban…</div>${banLine(st, names)}`;
	if (st.matchWinner !== null && st.matchWinner !== undefined) return `<h2 class="center">🏆 ${esc(names[st.matchWinner])} wins the match ${st.score[st.matchWinner]}–${st.score[1 - st.matchWinner]}!</h2>${banLine(st, names)}`;
	return `<h2 class="center">${st.winner ? `${esc(st.winner)} wins game ${st.game}!` : 'A tie!'}</h2>${banLine(st, names)}<div class="center sub">Waiting for the next game…</div>`;
}
function banLine(st, names) {
	const parts = [0, 1].filter(s => st.bans[s].length).map(s => `${esc(names[s])}: ${st.bans[s].map(b => esc(b.n)).join(', ')}`);
	return parts.length ? `<div class="center sub">Banned this match: ${parts.join(' · ')}</div>` : '';
}
function teamPreviewHTML(req, seat) {
	const mons = req.side.pokemon, need = (BT.status && BT.status.doubles) ? 2 : 1;
	BT.order = BT.order.filter(i => i <= mons.length);
	return `<h2 class="center">Team preview: choose your ${need === 2 ? 'two leads' : 'lead'}</h2>
		<div class="center sub">Click in the order you want them${need === 2 ? ' (first two lead)' : ' (first one leads)'}. You can just pick ${need === 2 ? 'two' : 'one'} and start.</div>
		<div class="bmons">${mons.map((p, i) => { const f = monFromDetails(seat, p.details) || {}; const pos = BT.order.indexOf(i + 1);
			return `<button class="bmon ${pos >= 0 ? 'on' : ''}" data-tp="${i + 1}" data-tip-mon="${i + 1}">${f.s ? sprite(f) : ''}<b>${esc(p.details.split(',')[0])}</b>${pos >= 0 ? `<span class="ord">${pos + 1}</span>` : ''}</button>`; }).join('')}</div>
		<div class="center" style="padding-top:10px"><button class="primary" id="btTeam" ${BT.order.length >= need ? '' : 'disabled'}>Start the battle</button> ${BT.order.length ? '<button id="btClear">Clear</button>' : ''}</div>`;
}
function choiceHTML(req, seat) {
	const doubles = BT.status && BT.status.doubles;
	const slots = req.forceSwitch ? req.forceSwitch : (req.active || []).map(() => true);
	// skip slots that have nothing to do
	while (BT.plan.length < slots.length && (req.forceSwitch ? !req.forceSwitch[BT.plan.length] : false)) BT.plan.push('pass');
	const slot = BT.plan.length;
	const mons = req.side.pokemon;
	// Revival Blessing: the user's slot asks for a fainted Pokémon to bring back instead of a switch
	const reviving = !!(req.forceSwitch && (mons.filter(p => p.active)[slot] || {}).reviving);
	const switchable = mons.map((p, i) => ({ p, i: i + 1 })).filter(x => !x.p.active && x.p.condition.endsWith(' fnt') === reviving && !BT.plan.includes(`switch ${x.i}`));
	const switches = list => { const hints = reviving ? {} : switchHints(seat, list); return `<div class="bmons">${list.map(x => { const f = monFromDetails(seat, x.p.details) || {};
		return `<button class="bmon" data-sw="${x.i}" data-tip-mon="${x.i}">${f.s ? sprite(f) : ''}<b>${esc(x.p.details.split(',')[0])}</b><span class="hp">${hpText(x.p.condition)}</span>${hints[x.i] || ''}</button>`; }).join('')}</div>`; };
	const activeMon = mons.filter(p => p.active)[slot];
	const who = activeMon ? activeMon.details.split(',')[0] : '';
	if (req.forceSwitch) {
		if (!switchable.length) return `<div class="center sub">${reviving ? 'No fainted Pokémon to revive.' : 'No one left to send out here.'}</div><div class="center" style="padding-top:8px"><button class="primary" id="btPass">Continue</button></div>`;
		return reviving ? `<h2 class="center">Revival Blessing: choose who to revive</h2><div class="center sub">They come back with half their HP.</div>${switches(switchable)}`
			: `<h2 class="center">Choose who to send out${doubles ? ` (slot ${slot + 1})` : ''}</h2>${switches(switchable)}`;
	}
	const act = req.active[slot];
	if (BT.pendingTarget) {
		const t = BT.pendingTarget, foes = foeActives(seat), ally = slots.length > 1 ? (slot === 0 ? -2 : -1) : null;
		const opts = [];
		if (!['adjacentAlly', 'adjacentAllyOrSelf'].includes(t.target)) foes.forEach((n, k) => opts.push([k + 1, `Foe: ${n || '—'}`]));
		if (t.target === 'adjacentAllyOrSelf') opts.push([-(slot + 1), `Itself (${who})`]);
		if (ally !== null && t.target !== 'adjacentFoe') opts.push([ally, `Ally: ${(mons.filter(p => p.active)[slot === 0 ? 1 : 0] || { details: '—' }).details.split(',')[0]}`]);
		return `<h2 class="center">${esc(t.name)}: choose a target</h2><div class="center">${opts.map(([v, l]) => `<button data-target="${v}">${esc(l)}</button>`).join(' ')}</div>
			<div class="center" style="padding-top:8px"><button id="btBackTarget">← Back</button></div>`;
	}
	const moves = (act.moves || []).map((m, k) => {
		const info = (typeof BD !== 'undefined' && BD.moveByName && (BD.moveByName.get(m.move.toLowerCase()) || BD.moveByName.get(m.move.toLowerCase().replace(/ \d+$/, '')))) || null; // "Return 102": the name without its power
		const type = info ? info.t : '';
		const off = m.disabled || (m.pp === 0 && m.maxpp);
		return `<button class="bmove-btn" data-mv="${k + 1}" data-tip-move="${esc(m.move)}" data-target-kind="${m.target || ''}" data-name="${esc(m.move)}" ${off ? 'disabled' : ''} style="--mc:${TYPE_COLORS[type] || '#9aa3b8'}">
			<b>${esc(m.move)}</b><span>${type ? `${type}` : ''}${m.maxpp ? ` · ${m.pp}/${m.maxpp} PP` : ''}</span>${moveHintHTML(seat, act, k, activeMon)}</button>`;
	}).join('');
	const tera = act.canTerastallize ? `<label class="note tera"><input type="checkbox" id="btTera" ${BT.tera ? 'checked' : ''}> Terastallize (${esc(act.canTerastallize)})</label>` : '';
	return `<h2 class="center">What will ${esc(who)} do?</h2>
		${act.trapped ? '' : stayHint(seat, activeMon, switchable)}
		<div class="bmovegrid">${moves}</div>${tera}
		<h3 class="center" style="margin:14px 0 4px">${act.trapped ? `${esc(who)} can't switch out` : 'Switch'}</h3>
		${act.trapped ? '' : switches(switchable)}
		${BT.plan.length ? '<div class="center" style="padding-top:8px"><button id="btRedo">← Redo the previous slot</button></div>' : ''}`;
}
function foeActives(seat) { // names of the foe's active Pokémon by slot, read from the battle log
	const foe = seat === 0 ? 'p2' : 'p1', out = [];
	for (const line of BT.logs[sideOf(seat)]) {
		const a = line.split('|');
		if (['switch', 'drag', 'replace'].includes(a[1]) && a[2].startsWith(foe)) out[a[2][2] === 'b' ? 1 : 0] = a[2].split(': ')[1];
		if (a[1] === 'faint' && a[2].startsWith(foe)) out[a[2][2] === 'b' ? 1 : 0] = null; // fainted: that slot is empty until they send someone out
	}
	return (BT.status && BT.status.doubles) ? [out[0], out[1]] : [out[0]];
}
function bindControls(req, seat) {
	const side = sideOf(seat);
	const q2 = sel => document.querySelectorAll('#bcontrols ' + sel);
	if ($('btUnready')) $('btUnready').onclick = () => battleAct('unready').then(closeBattle);
	if ($('btOther')) $('btOther').onclick = () => { testSeat = 1 - testSeat; nextGame(); };
	if ($('btNext')) $('btNext').onclick = () => nextGame();
	if ($('btReady')) $('btReady').onclick = () => nextGame();
	if ($('btEdit')) $('btEdit').onclick = () => { closeBattle(); openBuilder(battleSeat()); };
	if ($('btSave')) $('btSave').onclick = saveReplay;
	if ($('btNewMatch')) $('btNewMatch').onclick = () => battleAct('newmatch').then(ok => { if (ok) closeBattle(); });
	// a rematch: a new draft in this room (same opponent, same settings), started right away
	if ($('btRematch')) $('btRematch').onclick = async () => {
		const b = $('btRematch'); b.disabled = true;
		closeBattle();
		const r = await act('reset');
		if (r === null) { b.disabled = false; return; } // (couldn't: the reason was shown)
		await act('start');
	};
	if ($('btSwapBan')) $('btSwapBan').onclick = () => { testSeat = 1 - testSeat; renderBattle(); };
	document.querySelectorAll('#bcontrols [data-ban]').forEach(b => b.onclick = () => { if (confirm(`Ban ${b.textContent.trim()} for the rest of the match?`)) battleAct('ban', { index: Number(b.dataset.ban) }); });
	if ($('btSkipAnim')) $('btSkipAnim').onclick = () => { const w = viewerWin(); if (w) w.postMessage({ cmd: 'skip' }, '*'); BT.view.idle = true; renderControls(); };
	if ($('btUndo')) $('btUndo').onclick = () => { BT.plan = []; battleAct('undo'); };
	if ($('btTypes')) $('btTypes').onclick = openTypeChart;
	if ($('btTeamDefault')) $('btTeamDefault').onclick = () => send('default');
	if ($('btForfeit')) $('btForfeit').onclick = () => { if (confirm('Forfeit this game?')) battleAct('forfeit'); };
	q2('[data-tp]').forEach(b => b.onclick = () => {
		const i = Number(b.dataset.tp), k = BT.order.indexOf(i);
		if (k >= 0) BT.order.splice(k, 1); else BT.order.push(i);
		renderControls();
	});
	if ($('btClear')) $('btClear').onclick = () => { BT.order = []; renderControls(); };
	if ($('btTeam')) $('btTeam').onclick = () => {
		const n = req.side.pokemon.length, order = BT.order.concat([...Array(n)].map((_, i) => i + 1).filter(i => !BT.order.includes(i)));
		BT.order = [];
		send(`team ${order.join('')}`);
	};
	if ($('btTera')) $('btTera').onchange = e => { BT.tera = e.target.checked; };
	q2('[data-mv]').forEach(b => b.onclick = () => {
		const k = Number(b.dataset.mv), target = b.dataset.targetKind;
		const doubles = BT.status && BT.status.doubles;
		const needs = doubles && ['normal', 'any', 'adjacentFoe', 'adjacentAlly', 'adjacentAllyOrSelf'].includes(target);
		if (needs) { BT.pendingTarget = { move: k, target, name: b.dataset.name }; return renderControls(); }
		addChoice(`move ${k}${BT.tera ? ' terastallize' : ''}`);
	});
	q2('[data-target]').forEach(b => b.onclick = () => { const t = BT.pendingTarget; BT.pendingTarget = null; addChoice(`move ${t.move} ${b.dataset.target}${BT.tera ? ' terastallize' : ''}`); });
	if ($('btBackTarget')) $('btBackTarget').onclick = () => { BT.pendingTarget = null; renderControls(); };
	q2('[data-sw]').forEach(b => b.onclick = () => addChoice(`switch ${b.dataset.sw}`));
	if ($('btPass')) $('btPass').onclick = () => addChoice('pass');
	if ($('btRedo')) $('btRedo').onclick = () => { BT.plan.pop(); renderControls(); };
	function addChoice(c) {
		if (c.includes('terastallize')) BT.tera = false;
		BT.plan.push(c);
		const slots = req.forceSwitch ? req.forceSwitch.length : (req.active || []).length;
		while (req.forceSwitch && BT.plan.length < slots && !req.forceSwitch[BT.plan.length]) BT.plan.push('pass'); // slots with nothing to do
		if (BT.plan.length >= slots) { const choice = BT.plan.join(', '); BT.plan = []; send(choice); } else renderControls();
	}
	function send(choice) {
		battleAct('choose', { choice }).then(ok => {
			if (!ok) { BT.plan = []; return renderControls(); }
			// test mode: hop over to the other seat if it still has to choose
			const other = sideOf(1 - battleSeat()), r = BT.req[other];
			if (MODE === 'test' && r && !r.wait && !BT.chosen[other]) { testSeat = 1 - testSeat; renderBattle(); }
		});
	}
}
function saveReplay() { downloadReplay(BT.logs[viewSide()], BT.status.names, BT.status.game); }
function downloadReplay(lines, names, game) {
	const st = { names, game };
	const log = lines.join('\n').replace(/<\/script/gi, '<\\/script');
	const html = `<!DOCTYPE html>\n<meta charset="utf-8">\n<title>${esc(st.names[0])} vs. ${esc(st.names[1])}, game ${st.game}</title>\n<div class="wrapper replay-wrapper" style="max-width:1180px;margin:0 auto">\n<input type="hidden" name="replayid" value="draftroller">\n<div class="battle"></div><div class="battle-log"></div><div class="replay-controls"></div><div class="replay-controls-2"></div>\n<script type="text/plain" class="battle-log-data">${log}</script>\n</div>\n<script src="https://atwf-showdown.pages.dev/js/replay-embed-atwf.js"></script>\n`;
	const a = document.createElement('a');
	a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
	a.download = `${st.names[0]}-vs-${st.names[1]}-game${st.game}.html`.replace(/[^\w.-]+/g, '_');
	a.click();
	setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- tooltips on the move and switch buttons (the battle itself has Showdown's own) ----------
function moveTip(name, slot) {
	// the battle names some moves with their power ("Return 102", "Frustration 1"): look them up by the name alone
	const m = typeof BD !== 'undefined' && BD.moveByName && (BD.moveByName.get(String(name).toLowerCase()) || BD.moveByName.get(String(name).toLowerCase().replace(/ \d+$/, '')));
	if (!m) return `<b>${esc(name)}</b>`;
	return `<div class="tt-head"><b>${esc(m.n)}</b><span class="type" style="background:${TYPE_COLORS[m.t] || '#777'}">${m.t}</span><span class="cat ${({ Physical: 'cat-p', Special: 'cat-s' })[m.c] || 'cat-x'}">${m.c}</span></div>
		<div class="tt-row">Power <b>${m.p || '—'}</b> · Accuracy <b>${m.a ? m.a + '%' : '—'}</b> · PP <b>${Math.floor(m.pp * 8 / 5)}</b></div>
		${m.c !== 'Status' ? calcHTML(m, slot) : ''}
		<div class="tt-desc">${esc(m.d || '')}</div>`;
}

// ---------- damage calc in the move tooltip (Smogon's calc, loaded on first use) ----------
// Your side: your real set. The foe: only what the battle has shown (species, types, HP, boosts, status, revealed
// item/ability, Tera). Its EVs are unknown, so the calc shows two cases: no bulk investment, and max bulk.
let calcLoad = null;
function loadCalc() {
	if (window.DraftCalc) return Promise.resolve();
	if (!calcLoad) calcLoad = new Promise((resolve, reject) => {
		const s = document.createElement('script');
		s.src = 'battle/calc.js?v=__BUILD__';
		s.onload = resolve;
		s.onerror = () => { calcLoad = null; reject(new Error('calc')); };
		document.head.appendChild(s);
	});
	return calcLoad;
}
const toId = x => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const CALC_WEATHER = { sunnyday: 'Sun', raindance: 'Rain', sandstorm: 'Sand', snowscape: 'Snow', snow: 'Snow', hail: 'Hail', desolateland: 'Harsh Sunshine', primordialsea: 'Heavy Rain', deltastream: 'Strong Winds' };
const CALC_STATUS = { brn: 'brn', par: 'par', psn: 'psn', tox: 'tox', slp: 'slp', frz: 'frz' };
function viewerBattle() { try { const w = viewerWin(); return w && w.peekBattle ? w.peekBattle() : null; } catch { return null; } }
// Tera Stellar boosts each type once: the types this Pokémon has already attacked with since it terastallized
function stellarUsed(vb, side, mon) {
	const used = new Set();
	if (!mon || !vb || !vb.stepQueue) return used;
	const who = `|${side}a: ${mon.name}|`, who2 = `|${side}b: ${mon.name}|`;
	let on = false;
	for (const line of vb.stepQueue) {
		if (line.startsWith('|-terastallize|') && (line.includes(who) || line.includes(who2))) on = true;
		else if (on && (line.startsWith('|move' + who) || line.startsWith('|move' + who2))) {
			const mv = BD.moveByName && BD.moveByName.get(String(line.split('|')[3]).toLowerCase());
			if (mv) used.add(mv.t);
		}
	}
	return used;
}
function calcHTML(m, slot) {
	if (watching() || !BT.req || !hintsOn()) return ''; // part of the Hints switch
	if (!window.DraftCalc) { loadCalc().then(() => { if (tipEl && tipEl.style.display === 'block' && tipTarget) showTip(tipTarget); }, () => {}); return '<div class="tt-row calc muted">Damage calc loading…</div>'; }
	const seat = battleSeat(), me = sideOf(seat), foe = me === 'p1' ? 'p2' : 'p1';
	const req = BT.req[me], vb = viewerBattle();
	if (!req || !req.side || !vb || !vb[foe]) return '';
	const actives = req.side.pokemon.filter(p => p.active);
	const mine = actives[slot || 0];
	if (!mine) return '';
	// attacker: our own set from the team builder, plus what the battle has changed
	const name = mine.details.split(',')[0];
	const lvl = Number((mine.details.match(/, L(\d+)/) || [])[1]) || 100;
	const teamI = teamEntries(seat).findIndex(e => e.final && e.final.n === name) ;
	const entry = teamEntries(seat)[teamI];
	const saved = entry && BUILD && BUILD.seat === seat ? BUILD.sets[teamI] : null;
	const vMine = (vb[me].active || [])[slot || 0];
	const itemName = id => { if (!id) return undefined; const it = [...BD.itemByName.values()].find(i => toId(i.n) === id); return it ? it.n : undefined; };
	const att = { species: name, opts: {
		level: lvl, ability: entry && toId(entry.ability.n) === mine.baseAbility ? entry.ability.n : (mine.ability || mine.baseAbility),
		item: itemName(mine.item), nature: saved ? saved.nature : 'Serious',
		evs: saved ? saved.evs : {}, ivs: saved ? saved.ivs : {},
		boosts: vMine ? { ...vMine.boosts } : {}, status: vMine ? CALC_STATUS[vMine.status] : undefined,
		teraType: mine.terastallized || undefined,
		abilityOn: !!(vMine && vMine.volatiles && vMine.volatiles.slowstart) || undefined, // Slow Start still counting down
		overrides: entry && entry.mega ? { types: entry.final.t.slice(0, 2), baseStats: Object.fromEntries(['hp', 'atk', 'def', 'spa', 'spd', 'spe'].map((k, i) => [k, entry.final.st[i]])) } : entry && entry.fusion ? { types: entry.final.t.slice(0, 2) } : undefined,
	} };
	// field
	const pw = (vb.pseudoWeather || []).map(x => toId(x[0]));
	const terrain = ['electric', 'grassy', 'psychic', 'misty'].find(t => pw.includes(t + 'terrain'));
	const sc = vb[foe].sideConditions || {};
	const field = {
		gameType: BT.status && BT.status.doubles ? 'Doubles' : 'Singles',
		weather: CALC_WEATHER[toId(vb.weather)], terrain: terrain ? terrain[0].toUpperCase() + terrain.slice(1) : undefined,
		isGravity: pw.includes('gravity'), isMagicRoom: pw.includes('magicroom'), isWonderRoom: pw.includes('wonderroom'),
		defenderSide: { isReflect: !!sc.reflect, isLightScreen: !!sc.lightscreen, isAuroraVeil: !!sc.auroraveil },
	};
	const rows = (vb[foe].active || []).filter(f => f && f.hp > 0).map(f => {
		const tc = f.volatiles && f.volatiles.typechange;
		const types = tc && tc[1] ? String(tc[1]).split('/').filter(Boolean) : null;
		// Mega Stone Draft: the opponent's stone is public, so its types and stat gains are too
		const fe = teamEntries(1 - seat).find(e => e.mega && e.final && (e.final.n === f.speciesForme || e.mega.stone === f.name));
		const megaOv = fe ? { types: fe.final.t.slice(0, 2), baseStats: Object.fromEntries(['hp', 'atk', 'def', 'spa', 'spd', 'spe'].map((k, i) => [k, fe.final.st[i]])) } : null;
		const base = {
			level: f.level || 100, ability: f.ability || 'No Ability', item: f.item || undefined,
			boosts: { ...f.boosts }, status: CALC_STATUS[f.status], teraType: f.terastallized || undefined,
			overrides: megaOv ? { ...megaOv, ...(types && !f.terastallized ? { types } : {}) } : types && !f.terastallized ? { types } : undefined,
		};
		const bulk = m.c === 'Physical' ? 'def' : 'spd';
		const mo = mine.terastallized === 'Stellar' ? { isStellarFirstUse: !stellarUsed(vb, me, vMine).has(m.t) } : undefined;
		const lo = DraftCalc.damage(att, { species: f.speciesForme, opts: { ...base, nature: 'Serious' } }, m.n, field, mo);
		const hi = DraftCalc.damage(att, { species: f.speciesForme, opts: { ...base, evs: { hp: 252, [bulk]: 252 }, nature: bulk === 'def' ? 'Bold' : 'Calm' } }, m.n, field, mo);
		if (!lo || !hi) return `<div class="tt-row calc muted">vs ${esc(f.speciesForme)}: no damage calc for this matchup (the calculator doesn't know this Pokémon or move yet)</div>`;
		const pct = r => r.max === 0 ? 'no effect' : `${Math.round(r.min / r.hp * 1000) / 10}–${Math.round(r.max / r.hp * 1000) / 10}%`;
		const left = f.maxhp ? Math.round(f.hp / f.maxhp * 100) : 100;
		const ko = r => r.max === 0 ? '' : r.min / r.hp * 100 >= left ? ' <b class="ko">KO</b>' : r.max / r.hp * 100 >= left ? ' <b class="ko">maybe KO</b>' : '';
		const who = (vb[foe].active || []).length > 1 ? `${esc(f.speciesForme)}: ` : `vs ${esc(f.speciesForme)} (${left}% left): `;
		if (lo.max === 0) return `<div class="tt-row calc">${who}<b>no effect</b></div>`;
		return `<div class="tt-row calc">${who}<b>${pct(lo)}</b>${ko(lo)} <span class="muted">· max bulk ${pct(hi)}${ko(hi)}</span></div>`;
	}).filter(Boolean);
	return rows.join('');
}
function monTip(seat, p) { // p: a Pokémon from the battle request (your own side)
	const f = monFromDetails(seat, p.details) || {};
	const st = p.stats || {};
	const item = p.item ? (BD.itemByName && [...BD.itemByName.values()].find(i => i.n.toLowerCase().replace(/[^a-z0-9]/g, '') === p.item)) : null;
	const ab = p.baseAbility || p.ability || '';
	const entry = teamEntries(seat).find(e => e.final === f);
	const abName = entry && entry.ability && entry.ability.n.toLowerCase().replace(/[^a-z0-9]/g, '') === ab ? entry.ability : null;
	return `<div class="tt-head"><b>${esc(p.details.split(',')[0])}</b>${(f.t || []).map(t => `<span class="type" style="background:${TYPE_COLORS[t] || '#777'}">${t}</span>`).join('')}${f.shiny ? ' ✨' : ''}</div>
		<div class="tt-row">HP <b>${hpText(p.condition)}</b>${p.condition && !p.condition.endsWith(' fnt') ? ` (${esc(p.condition.split(' ')[0])})` : ''}${p.condition && / (\w+)$/.test(p.condition) && !p.condition.endsWith(' fnt') ? ` · <b>${p.condition.split(' ')[1].toUpperCase()}</b>` : ''}</div>
		<div class="tt-row">Ability <b>${esc(abName ? abName.n : ab || '?')}</b> · Item <b>${esc(item ? item.n : (p.item || 'none'))}</b>${p.teraType ? ` · Tera <b>${esc(p.teraType)}</b>` : ''}</div>
		<div class="tt-row">Atk <b>${st.atk ?? '?'}</b> · Def <b>${st.def ?? '?'}</b> · SpA <b>${st.spa ?? '?'}</b> · SpD <b>${st.spd ?? '?'}</b> · Spe <b>${st.spe ?? '?'}</b></div>
		${abName && abName.d ? `<div class="tt-desc"><b>${esc(abName.n)}:</b> ${esc(abName.d)}</div>` : ''}${item && item.d ? `<div class="tt-desc"><b>${esc(item.n)}:</b> ${esc(item.d)}</div>` : ''}
		<div class="tt-desc">${(p.moves || []).map(id => { const m = BD.moveByName && [...BD.moveByName.values()].find(x => x.n.toLowerCase().replace(/[^a-z0-9]/g, '') === id); return '• ' + esc(m ? m.n : id); }).join('<br>')}</div>`;
}
let tipEl = null, tipTarget = null;
function showTip(target) {
	tipTarget = target;
	const html = target.dataset.tipMove ? moveTip(target.dataset.tipMove, (BT.plan || []).length) : target.dataset.tipMon ? monTip(battleSeat(), BT.req[sideOf(battleSeat())].side.pokemon[Number(target.dataset.tipMon) - 1]) : '';
	if (!html) return;
	if (!tipEl) { tipEl = document.createElement('div'); tipEl.className = 'btip'; document.body.appendChild(tipEl); }
	tipEl.innerHTML = html;
	tipEl.style.display = 'block';
	const ui = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui')) || 1;
	const r = target.getBoundingClientRect(), w = tipEl.offsetWidth * ui, h = tipEl.offsetHeight * ui;
	let top = r.top - h - 8; if (top < 8) top = r.bottom + 8;
	const left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2));
	tipEl.style.left = (left + scrollX) / ui + 'px'; tipEl.style.top = (top + scrollY) / ui + 'px';
}
function hideTip() { if (tipEl) tipEl.style.display = 'none'; }
document.addEventListener('mouseover', e => { const t = e.target.closest && e.target.closest('#bcontrols [data-tip-move], #bcontrols [data-tip-mon]'); if (t) showTip(t); else hideTip(); });
document.addEventListener('focusin', e => { const t = e.target.closest && e.target.closest('#bcontrols [data-tip-move], #bcontrols [data-tip-mon]'); if (t) showTip(t); });
document.addEventListener('click', hideTip, true);

// ---------- battle timer (optional) ----------
setInterval(() => {
	// host: when someone's time runs out, pick the default for them
	if (runsBattles() && HB && HB.battle && !HB.battle.ended && HB.deadline) {
		for (const [seat, side] of [[0, 'p1'], [1, 'p2']]) {
			const d = HB.deadline[side];
			if (d && Date.now() > d && !BT.chosen[side] && BT.req[side] && !BT.req[side].wait) {
				HB.deadline[side] = null;
				BT.plan = []; BT.pendingTarget = null;
				hbAction(seat, 'choose', { choice: 'default' }).then(err => { if (!err) toast(`Time's up for ${hbStatus().names[seat]}: picked their default.`); });
			}
		}
	}
	// everyone: tick the countdowns on screen
	const st = BT.status;
	if (!st || !st.timer || !BT.open) return;
	if (st.timeLeft && BT.timerBase !== st) { BT.timerBase = st; BT.timerAt = Date.now(); }
	document.querySelectorAll('[data-timer]').forEach(el => {
		const i = Number(el.dataset.timer), left = st.timeLeft && st.timeLeft[i];
		if (left === null || left === undefined) { el.textContent = ''; return; }
		const ms = Math.max(0, left - (Date.now() - BT.timerAt)), s = Math.ceil(ms / 1000);
		el.textContent = `⏱ ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
		el.classList.toggle('low', s <= 10);
	});
}, 500);

// ---------- match history (kept in this browser) ----------
// dr-history: [{ id, code, date, names, games: [{ game, winner, bans, log }], score, winner }] newest first
// the players' titles (badges.js) under the names in the battle header
function battleTitles() {
	if (typeof BADGES === 'undefined' || MODE === 'test' || typeof ACCOUNT === 'undefined' || !ACCOUNT.profile) return '';
	const me = battleSeat(), uid = k => k === me ? ACCOUNT.profile.uid : MODE === 'cpu' ? null : (NET.friendUid || null);
	const t = [0, 1].map(k => uid(k) ? BADGES.titleHTML(uid(k), 'btitle small') : '');
	return t[0] || t[1] ? `<div class="bttitles"><span>${t[0]}</span><span>${t[1]}</span></div>` : '';
}
const isTestMatch = m => !m || String(m.id || '').startsWith('test-'); // played in test mode (no room code)
function loadHistory() { try { return JSON.parse(localStorage.getItem('dr-history') || '[]').filter(m => !isTestMatch(m)); } catch { return []; } }
function saveHistory(list) {
	list = list.filter(m => !isTestMatch(m));
	for (let n = list.length; n > 0; n--) { // keep it small: drop old replays first, then old matches
		try { localStorage.setItem('dr-history', JSON.stringify(list.slice(0, n))); return; } catch {}
		list.forEach((m, k) => { if (k >= 3) m.games.forEach(g => { g.log = null; }); });
	}
}
// a match's id in the history ('cpu-' for Claudio matches; 'test-' ones are test mode and never shown)
const historyId = matchId => `${MODE === 'cpu' ? 'cpu' : NET.code || 'test'}-${matchId}`;
function noteHistory() {
	const st = BT.status;
	if (!st || st.phase !== 'over' || !st.matchId || MODE === 'test') return; // test games aren't real matches
	const id = historyId(st.matchId), list = loadHistory();
	let m = list.find(x => x.id === id);
	if (!m) { m = { id, code: NET.code || '', date: Date.now(), names: st.names, games: [], mode: S.settings.mode, format: S.settings.format || 'singles', ...(MODE === 'cpu' ? { vs: 'claudio', level: CPU.level } : {}), ...(typeof TOUR !== 'undefined' && TOUR.cur ? { tour: TOUR.cur.id || 1 } : {}) }; list.unshift(m); }
	// who played (account ids), so history shows players' current names if they change them
	if (!m.uids && typeof ACCOUNT !== 'undefined' && ACCOUNT.profile) {
		const u = [null, null], mine = battleSeat();
		u[mine] = ACCOUNT.profile.uid; u[1 - mine] = MODE === 'cpu' ? 'claudio' : (NET.friendUid || null);
		m.uids = u;
	}
	// vs Claudio: your team (with your current builds) and its rules, so it can be saved and brought back
	if (MODE === 'cpu' && typeof CPU !== 'undefined') m.team = CPU.teamSnapshot();
	const bans = st.bans.map(b => b.map(x => x.n));
	let g = m.games.find(x => x.game === st.game);
	if (!g) { g = { game: st.game, winner: st.winner, log: BT.logs[viewSide()].slice() }; m.games.push(g); }
	if (g.lost === undefined && g.log) g.lost = g.log.filter(l => l.startsWith(`|faint|p${battleSeat() + 1}`)).length; // Pokémon you lost (for badges)
	g.bans = bans;
	m.score = st.score.slice(); m.winner = st.matchWinner !== null && st.matchWinner !== undefined ? st.names[st.matchWinner] : null;
	// Battle Points for the card collection, once per finished match
	if (m.winner && !m.rewarded && typeof TCG !== 'undefined' && !(typeof TOUR !== 'undefined' && TOUR.cur)) { // tournaments pay their own prizes
		m.rewarded = true;
		TCG.reward({ id, won: st.matchWinner === battleSeat(), cpu: MODE === 'cpu', level: MODE === 'cpu' ? CPU.level : null, forfeit: !!(st.forfeit && st.forfeit[battleSeat()]) });
	}
	saveHistory(list);
	if (typeof BADGES !== 'undefined' && m.winner) BADGES.soon();
}
function historyHTML(filterId) {
	const list = loadHistory().filter(m => !filterId || m.id === filterId);
	if (!list.length) return '<div class="sub center">No battles yet. Finished games show up here, with replays.</div>';
	// "in progress" only for the match being played right now; an older match without a winner was left unfinished
	// (a new draft or a new match started before anyone won 2 games)
	const live = BT.status && BT.status.matchId && S && S.phase === 'done' ? historyId(BT.status.matchId) : null;
	const nm = (m, k) => typeof GROUP !== 'undefined' && GROUP.currentName ? GROUP.currentName(m.names[k], m.uids && m.uids[k]) : m.names[k];
	const wn = (m, w) => { const k = m.names.indexOf(w); return k >= 0 ? nm(m, k) : w; };
	return list.map(m => `<div class="hmatch"><div class="hhead"><b>${esc(nm(m, 0))} ${m.score ? m.score[0] : 0} – ${m.score ? m.score[1] : 0} ${esc(nm(m, 1))}</b>
		<span class="note">${m.vs === 'claudio' ? `vs Claudio (${esc((m.level || 'normal')[0].toUpperCase() + (m.level || 'normal').slice(1))}) · ` : ''}${new Date(m.date).toLocaleString()}${m.winner ? ` · 🏆 ${esc(wn(m, m.winner))}` : m.id === live ? ' · in progress' : ' · not finished'}</span>
		${m.team && typeof CPU !== 'undefined' ? `<button class="hsave" data-saveteam="${esc(m.id)}" title="Save this team to play Claudio with it again">💾 Save team</button>` : ''}</div>
		${m.games.map(g => `<div class="hgame">Game ${g.game}: ${g.winner ? `<b>${esc(wn(m, g.winner))}</b> won` : 'tie'}${g.bans && (g.bans[0].length || g.bans[1].length) ? ` <span class="note">· bans so far: ${[0, 1].filter(s => g.bans[s].length).map(s => `${esc(nm(m, s))}: ${g.bans[s].map(esc).join(', ')}`).join(' · ')}</span>` : ''}
			${g.log ? `<button class="hreplay" data-replay="${esc(m.id)}|${g.game}">Replay</button>` : ''}</div>`).join('')}</div>`).join('');
}
function bindHistory(root) {
	root.querySelectorAll('[data-saveteam]').forEach(b => b.onclick = () => {
		const m = loadHistory().find(x => x.id === b.dataset.saveteam);
		if (m && m.team) CPU.saveTeamDialog(m.team);
	});
	root.querySelectorAll('[data-replay]').forEach(b => b.onclick = () => {
		const [id, game] = b.dataset.replay.split('|'), m = loadHistory().find(x => x.id === id), g = m && m.games.find(x => x.game === Number(game));
		if (g && g.log) downloadReplay(g.log, m.names, g.game);
	});
}
function openHistory() {
	const box = document.createElement('div');
	box.className = 'modal';
	box.innerHTML = `<div class="panel modal-card hist" role="dialog" aria-label="Match history"><h2 style="margin:0 0 6px">Match history</h2>
		<div class="note">Kept in this browser. Replays download as a file you can open anytime.</div>
		<div class="hlist">${historyHTML()}</div><div class="center" style="padding-top:8px"><button id="histClose">Close</button></div></div>`;
	document.body.appendChild(box);
	bindHistory(box);
	box.querySelector('#histClose').onclick = () => box.remove();
	box.onclick = e => { if (e.target === box) box.remove(); };
}
// the volume sliders (anywhere on the site) also reach the battle viewer
window.addEventListener('atwf-volume', () => {
	BT.vol = { music: VOL.get('music'), fx: VOL.get('fx') };
	const w = typeof viewerWin === 'function' && viewerWin(); if (w) w.postMessage({ cmd: 'volume', ...BT.vol }, '*');
});
