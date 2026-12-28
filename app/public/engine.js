// Draft engine — the rules of the draft, shared by the server (server.js), the online host
// (GitHub Pages) and the one-screen test mode. It knows nothing about networking.
//
//   const draft = DraftEngine.create(POKEMON, ABILITIES, randomInt);
//   draft.act('roll', {}, seat)      -> throws a string on a rule error
//   draft.view(seat)                 -> state as that seat may see it (null = spectator, 'all' = everything)
//
// Standard Draft (both players draft at the same time, each at their own pace):
//   - When the draft starts, every roll for both players is generated up front: no Pokémon and no
//     evolution line appears twice across both players. Abilities never repeat within a player.
//   - Each round you reveal your next batch of Pokémon and pick one. Then you choose its stage:
//     the Pokémon you rolled or any later evolution (never an earlier one), branches included.
//   - After all your Pokémon, you get one ability roll per Pokémon. By default ability 1 goes to
//     Pokémon 1 and so on; a setting lets you choose which Pokémon gets each ability instead.
(function (root, factory) {
	if (typeof module === 'object' && module.exports) module.exports = factory();
	else root.DraftEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
	'use strict';

	// game modes: which Pokémon make up the pool
	const MODES = {
		innate: 'Standard Draft', // roll Pokémon, give each one of its own abilities, battle. Shinies are just for looks
		standard: 'Random Abilities Draft', // everything, shaped by the pool filters below; abilities are rolled at random (kept as 'standard' so old results keep their name)
		legendary: 'Legendary Draft', // only Legendary and Mythical Pokémon (no Megas, no Gigantamax)
		mega: 'Mega Draft', // only Megas and Primals
		generations: 'Generations Draft', // spin a wheel of Gens 1-9 each round; your roll comes from that Gen, which then leaves your wheel
		fusion: 'Fusion Draft', // roll 3 fully evolved Pokémon, fuse them: one gives the body, one the types, one the ability
		megastone: 'Mega Stone Draft', // turn by turn: roll 3 Pokémon + 3 Mega Stones, match them, the other player bans one, keep one
	};
	const DEFAULT_SETTINGS = {
		mode: 'innate',
		rounds: 7, monOptions: 3, increment: 0, maxOptions: 10, abilityOptions: 3,
		freeAbilities: false, // false: abilities go to Pokémon in pick order. true: you choose who gets each one
		battleTimer: 0, // seconds per battle decision (0 = no timer); when it runs out, the default move is picked
		shinyOdds: 100, // 1 in N rolled Pokémon is shiny (0 = off). In Random Abilities modes shinies can take any ability; in Standard they're just for looks. Not in Fusion Draft.
		format: 'singles', // singles | doubles: in singles, doubles-only abilities (Plus, Friend Guard...) count as dead
		// pool filters, one per label. Megas/Primals and Gigantamax/Eternamax follow ONLY their own toggle.
		megas: false, gmax: false, legendary: false, mythical: false, ultraBeasts: false, paradox: false,
		// hidden by default. What's hidden stays hidden, even after the draft.
		showOptions: false, // opponent can see the Pokémon you roll
		showPicks: false, // opponent can see the Pokémon you draft
		showAbilityOptions: false, // opponent can see the abilities you roll
		showAbilityPicks: false, // opponent can see the abilities you give out
		draftHelp: true, // players may turn on ✨ Draft help (hints only they see)
	};

	// ---- dead abilities: a card can be rerolled only while its ability can't work on the Pokémon it's for
	const DOUBLES_ONLY = ['Plus', 'Minus', 'Friend Guard', 'Healer', 'Telepathy', 'Battery', 'Power Spot', 'Symbiosis',
		'Receiver', 'Power of Alchemy', 'Curious Medicine', 'Costar', 'Hospitality', 'Stalwart', 'Propeller Tail'];
	// signature abilities: they only do something on this Pokémon (any of its forms)
	const SIGNATURE = {
		'Zen Mode': 'Darmanitan', 'Power Construct': 'Zygarde', 'Schooling': 'Wishiwashi', 'Shields Down': 'Minior',
		'Stance Change': 'Aegislash', 'Disguise': 'Mimikyu', 'Ice Face': 'Eiscue', 'Gulp Missile': 'Cramorant',
		'Hunger Switch': 'Morpeko', 'Zero to Hero': 'Palafin', 'Forecast': 'Castform', 'Flower Gift': 'Cherrim',
		'Commander': 'Tatsugiri', 'Tera Shift': 'Terapagos', 'Multitype': 'Arceus', 'RKS System': 'Silvally',
		'Battle Bond': 'Greninja', 'Embody Aspect (Teal)': 'Ogerpon', 'Embody Aspect (Wellspring)': 'Ogerpon',
		'Embody Aspect (Hearthflame)': 'Ogerpon', 'Embody Aspect (Cornerstone)': 'Ogerpon',
		'Poison Puppeteer': 'Pecharunt',
	};
	// need a form a drafted Pokémon can't start in (Terapagos-Terastal / -Stellar): dead everywhere
	// never do anything in a battle like ours: Terapagos-only form abilities, and abilities that only matter outside battle
	const NEVER_WORKS = ['Tera Shell', 'Teraform Zero', 'Honey Gather', 'Ball Fetch', 'Run Away'];
	// need the Pokémon to have a gender: dead on genderless ones (Azelf, Magnemite...)
	const GENDER_ONLY = ['Rivalry', 'Cute Charm'];
	const MASKS = { 'Ogerpon': 'Teal', 'Ogerpon-Wellspring': 'Wellspring', 'Ogerpon-Hearthflame': 'Hearthflame', 'Ogerpon-Cornerstone': 'Cornerstone' };

	// ---- forms (house rules) ----
	// Never rolled. Some of them can still be chosen when you pick the stage (see ALT_FORMS), and Greninja becomes
	// Greninja-Bond in the draft when it gets Battle Bond. Genesect's drives only matter in battle (the held drive).
	const NOT_ROLLED = s => /^pikachu-(?!gmax$)/.test(s) || /^genesect-/.test(s) || /^ogerpon-(wellspring|hearthflame|cornerstone)$/.test(s) ||
		/^oricorio-/.test(s) || /^tauros-paldea(blaze|aqua)$/.test(s) || s === 'greninja-bond' || s === 'rockruff-dusk';
	// When this form is one of your stage options, these forms are offered too (same Pokémon, same stats).
	const ROTOM = ['rotom-heat', 'rotom-wash', 'rotom-frost', 'rotom-fan', 'rotom-mow'];
	const ALT_FORMS = {
		pikachu: s => /^pikachu-(?!gmax$)/.test(s), // staying Pikachu: any cap or costume
		ogerpon: s => /^ogerpon-(wellspring|hearthflame|cornerstone)$/.test(s),
		oricorio: s => /^oricorio-/.test(s),
		'tauros-paldeacombat': s => /^tauros-paldea(blaze|aqua)$/.test(s),
		urshifu: s => s === 'urshifu-rapidstrike', 'urshifu-rapidstrike': s => s === 'urshifu',
		...Object.fromEntries(ROTOM.map(r => [r, s => ROTOM.includes(s) && s !== r])), // an appliance: any appliance (base Rotom stays Rotom)
	};
	// Evolutions changed from the games: Red-Striped Basculin -> Basculegion, Blue-Striped -> Basculegion-F (White-Striped: both);
	// Rockruff -> any Lycanroc, Dusk included.
	const EVO_OVERRIDE = { basculin: ['basculegion'], 'basculin-bluestriped': ['basculegion-f'], rockruff: ['lycanroc', 'lycanroc-midnight', 'lycanroc-dusk'] };
	// Regional forms are their own Pokémon: Alolan Vulpix and Vulpix can both show up in one draft.
	// (Pikachu-Alola is a cap, not a regional form.)
	const REGION = /-(Alola|Galar|Hisui|Paldea)\b/;
	// Forms that count as one Pokémon in Legendary / Mega Draft (Standard already counts whole evolution lines).

	// Megas of these count as one Pokémon too (Tatsugiri's Megas, Magearna's Megas); other Megas (Charizard X and Y) stay apart
	const SAME_MON = ['Arceus', 'Silvally', 'Genesect', 'Magearna', 'Zarude', 'Ogerpon', 'Urshifu', 'Keldeo', 'Tatsugiri', 'Meowstic', 'Rotom', 'Oricorio'];

	const GENS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
	const SHINY_ODDS = [0, 10, 25, 50, 100, 256, 512, 1024, 4096];
	function freshPlayer(name) {
		return {
			name, team: [], // [{ mon, final, ability }]
			stage: 'waiting', // waiting | roll | pickMon | chooseEvo | pickInnate | pickAbility | done
			round: 1, options: [],
			monRounds: [], abilityRounds: [], abilityReserve: [], // pre-generated, never sent to other players
			abilityNext: 0, // next pre-rolled ability set to show
			wheel: [], gen: null, wheelBefore: [], lastGen: null, // Generations Draft
		};
	}
	function freshState(settings) {
		return {
			phase: 'lobby', // lobby | drafting | done
			settings: settings || { ...DEFAULT_SETTINGS },
			players: [null, null],
			log: [], // { t: full text, h/hm/ha: text for players who can't see it, seat, k: 'opt' | 'pick' | 'aopt' | 'apick' }
		};
	}

	// abilities that only help certain moves: dead if the Pokémon can't learn a single move they help
	const MOVE_NEEDS = {
		'Gale Wings': m => m.t === 'Flying',
		'Aerilate': m => m.f.includes('N'), 'Pixilate': m => m.f.includes('N'),
		'Refrigerate': m => m.f.includes('N'), 'Galvanize': m => m.f.includes('N'),
		'Iron Fist': m => m.f.includes('P'), 'Strong Jaw': m => m.f.includes('B'), 'Mega Launcher': m => m.f.includes('U'),
		'Sharpness': m => m.f.includes('S'), 'Skill Link': m => m.f.includes('M'), 'Reckless': m => m.f.includes('R'),
		'Triage': m => m.f.includes('H'),
		'Steelworker': m => m.t === 'Steel' && m.c !== 'Status', 'Dragon\'s Maw': m => m.t === 'Dragon' && m.c !== 'Status',
		'Transistor': m => m.t === 'Electric' && m.c !== 'Status', 'Rocky Payload': m => m.t === 'Rock' && m.c !== 'Status',
		'Steely Spirit': m => m.t === 'Steel' && m.c !== 'Status', 'Fire Mane': m => m.t === 'Fire' && m.c !== 'Status',
		'Dragonize': m => m.f.includes('N'),
		// what kind of move it acts on (C contact, D sound, E added effects, K recoil)
		'Tough Claws': m => m.f.includes('C') && m.c !== 'Status', 'Unseen Fist': m => m.f.includes('C') && m.c !== 'Status',
		'Poison Touch': m => m.f.includes('C') && m.c !== 'Status', 'Piercing Drill': m => m.f.includes('C') && m.c !== 'Status',
		'Liquid Voice': m => m.f.includes('D') && m.c !== 'Status',
		'Sheer Force': m => m.f.includes('E') && m.c !== 'Status', 'Serene Grace': m => m.f.includes('E'),
		'Rock Head': m => m.f.includes('K'),
		'Technician': m => m.c !== 'Status' && ((m.p > 0 && m.p <= 60) || m.f.includes('M')),
		'Prankster': m => m.c === 'Status', 'Mycelium Might': m => m.c === 'Status',
		// only help one kind of attack
		'Huge Power': m => m.c === 'Physical', 'Pure Power': m => m.c === 'Physical', 'Hustle': m => m.c === 'Physical',
		'Gorilla Tactics': m => m.c === 'Physical', 'Guts': m => m.c === 'Physical', 'Toxic Boost': m => m.c === 'Physical',
		'Flare Boost': m => m.c === 'Special', 'Solar Power': m => m.c === 'Special',
	};

	// MOVEDATA (optional): { moves, learn } from moves.json / learnsets.json, for the move-based dead check
	function create(POKEMON, ABILITIES, randomInt, MOVEDATA) {
		randomInt = randomInt || (n => Math.floor(Math.random() * n));
		let state = freshState();
		const STONES = (MOVEDATA && MOVEDATA.stones) || [];
		const bySprite = new Map(POKEMON.map(p => [p.s, p]));
		const brief = m => ({ n: m.n, s: m.s, t: m.t, st: m.st });
		// evolutions (with the house-rule changes)
		const laterStages = mon => EVO_OVERRIDE[mon.s] ? EVO_OVERRIDE[mon.s].map(x => bySprite.get(x)).filter(Boolean).map(brief) : (mon.v || mon.e || []);
		// regional line of a Pokémon: its own region, or the region of the regional form it evolves from (Perrserker: Galar)
		const regionLine = new Map();
		for (const p of POKEMON) {
			const m = p.b !== 'Pikachu' && p.n.match(REGION);
			if (m) for (const x of [...(p.v || []), ...(p.e || [])]) if (!REGION.test(x.n) && !regionLine.has(x.s)) regionLine.set(x.s, m[1]);
		}
		const regionOf = p => { if (p.b === 'Pikachu') return ''; const m = p.n.match(REGION); return m ? m[1] : regionLine.get(p.s) || ''; };
		// stage options: as rolled or a later stage, plus the alternative forms of each (deduplicated)
		function stageOptions(mon, later) {
			const out = [], seen = new Set();
			const add = o => { if (o && !seen.has(o.s)) { seen.add(o.s); out.push(o); } };
			for (const o of [brief(mon), ...later]) {
				add(o);
				const alt = ALT_FORMS[o.s];
				if (alt) for (const p of POKEMON) if (alt(p.s)) add(brief(p));
			}
			return out;
		}

		const log = (t, extra) => {
			state.log.push({ t, ...extra });
			if (state.log.length > 120) state.log.shift();
		};
		const shuffle = arr => {
			const a = arr.slice();
			for (let i = a.length - 1; i > 0; i--) {
				const j = randomInt(i + 1);
				[a[i], a[j]] = [a[j], a[i]];
			}
			return a;
		};
		const R = () => state.settings.rounds;
		const baseOf = name => { const p = POKEMON.find(x => x.n === name); return p ? p.b : name; };
		const abilityByName = name => ABILITIES.find(a => a.n === name);
		// does this ability do anything on this Pokémon, in this format?
		function works(ab, mon) {
			const doubles = state.settings.format === 'doubles';
			if (DOUBLES_ONLY.includes(ab.n)) return doubles;
			if (NEVER_WORKS.includes(ab.n)) return false;
			if (GENDER_ONLY.includes(ab.n)) return !(POKEMON.find(x => x.n === mon.n) || mon).gn; // genderless Pokémon have no gender to compare
			if (ab.n === 'Commander') return doubles && baseOf(mon.n) === 'Tatsugiri';
			if (ab.n === 'Battle Bond') return mon.n === 'Greninja' || mon.n === 'Greninja-Bond'; // Greninja turns into Greninja-Bond
			if (SIGNATURE[ab.n]) return baseOf(mon.n) === SIGNATURE[ab.n] && !/-Mega/.test(mon.n);
			if (MOVE_NEEDS[ab.n]) { const ms = learnable(mon); return !ms || ms.some(MOVE_NEEDS[ab.n]); }
			return true;
		}
		const learnCache = new Map();
		function learnable(mon) { // null = unknown (no data): treat the ability as working
			if (!MOVEDATA || !MOVEDATA.learn) return null;
			if (!learnCache.has(mon.s)) {
				const li = MOVEDATA.learn.by[mon.s], list = li === undefined ? null : MOVEDATA.learn.lists[li];
				learnCache.set(mon.s, list ? list.split(',').map(x => MOVEDATA.moves[parseInt(x, 36)]).filter(Boolean) : null);
			}
			return learnCache.get(mon.s);
		}
		// Embody Aspect always becomes the one that matches Ogerpon's mask
		function resolveAbility(ab, mon) {
			if (/^Embody Aspect/.test(ab.n) && MASKS[mon.n]) return abilityByName(`Embody Aspect (${MASKS[mon.n]})`) || ab;
			return ab;
		}
		// who the current ability round is for: the next Pokémon in pick order, or anyone still without one
		function abilityTargets(seat) {
			const p = P(seat), open = unassigned(seat);
			return (state.settings.freeAbilities ? open : open.slice(0, 1)).map(i => p.team[i].final);
		}
		function cardInfo(seat, ab) {
			const targets = abilityTargets(seat);
			const live = targets.filter(t => works(ab, t));
			const shown = targets.length === 1 ? resolveAbility(ab, targets[0]) : ab;
			return { ...shown, dead: !live.length, sig: !!SIGNATURE[ab.n] && live.length > 0, liveFor: live.map(t => t.n) };
		}

		function allowedByFilters(p, s) {
			if (s.mode === 'legendary') return !p.m && !p.x && /[LM]/.test(p.tag) && !(p.v || p.e || []).length; // final forms only
			if (s.mode === 'mega') return !!p.m;
			if (s.mode === 'fusion' && (p.v || p.e || []).length) return false; // fully evolved only, then the usual filters
			if (s.mode === 'megastone' && ((p.v || p.e || []).length || p.m || p.x)) return false; // fully evolved, no Mega or Gigantamax forms: the stone does that
			if (p.m) return s.megas; // Megas & Primals: only the Mega toggle matters
			if (p.x) return s.gmax; // Gigantamax & Eternamax: only the Gigantamax toggle matters
			return (s.legendary || !p.tag.includes('L')) && (s.mythical || !p.tag.includes('M')) &&
				(s.ultraBeasts || !p.tag.includes('U')) && (s.paradox || !p.tag.includes('P'));
		}
		const filteredPool = () => POKEMON.filter(p => !NOT_ROLLED(p.s) && allowedByFilters(p, state.settings));
		// one Pokémon per evolution line: that's the most a draft can ever show
		// what can't repeat in a draft: Standard blocks whole evolution lines; Legendary and Mega block only
		// that Pokémon, all its forms together (Solgaleo and Lunala, or Charizard-Mega-X and -Y, can both show up; Giratina and Giratina-Origin can't)
		// (forms of one Pokémon count as one; regional forms are their own line)
		const lineKey = p => { const r = regionOf(p); return r ? `${p.f}:${r}` : p.f; };
		// Generations: a line only blocks itself within one Gen (Scyther in Gen 1, Scizor in Gen 2, Kleavor in Gen 8 are separate)
		const blockKey = p => state.settings.mode === 'generations' ? `${lineKey(p)}:${p.g}`
			: ['standard', 'innate', 'fusion', 'megastone'].includes(state.settings.mode) || !state.settings.mode ? lineKey(p)
			: (p.m || p.x) && !SAME_MON.includes(p.b) ? p.n : `${p.b}:${regionOf(p)}`; // every form of one Pokémon counts once (Giratina and Giratina-Origin); Megas and Gigantamax stay apart
		const linesAvailable = () => new Set(filteredPool().map(blockKey)).size;
		function optionsForRound(r) {
			const s = state.settings;
			if (s.mode === 'fusion') return 3;
			if (s.mode === 'megastone') return 4; // 3, and the one that replaces the banned one
			return Math.max(1, Math.min(s.maxOptions || 30, s.monOptions + s.increment * (r - 1)));
		}
		function monsNeeded(seats = 2) {
			let n = 0;
			for (let r = 1; r <= R(); r++) n += optionsForRound(r);
			return n * seats;
		}

		// seats: who drafts (both, or only one when the other brought a saved team); exclude: lines already taken
		function generatePools(seats = [0, 1], exclude = new Set()) {
			// pick one random Pokémon from each evolution line, in random order
			const byLine = new Map();
			for (const p of shuffle(filteredPool())) if (!byLine.has(blockKey(p)) && !exclude.has(blockKey(p))) byLine.set(blockKey(p), p);
			const lines = shuffle([...byLine.values()]);
			const need = monsNeeded(seats.length);
			if (lines.length < need) {
				throw `Not enough Pokémon for these settings: the draft needs ${need} different ${['standard', 'innate', 'fusion', 'megastone'].includes(state.settings.mode) ? 'evolution lines' : 'Pokémon'} but the pool has ${lines.length}. Lower the rolls or include more groups.`;
			}
			if (state.settings.mode === 'generations') state.usedLines = [...exclude]; // rolls are drawn when you spin, from that Gen
			if (state.settings.mode === 'megastone') { // rolled turn by turn, never a repeat (Pokémon lines and stones)
				state.usedLines = [...exclude]; state.usedStones = []; state.bans = [];
				if (STONES.length < need) throw `Not enough Mega Stones for ${R()} rounds (the draft uses 4 per player per round, ${STONES.length} exist). Lower the rounds to ${Math.floor(STONES.length / 8)} or fewer.`;
				return;
			}
			let k = 0;
			for (let r = 1; r <= R() && state.settings.mode !== 'generations'; r++) {
				for (const seat of seats) {
					state.players[seat].monRounds.push(lines.slice(k, k + optionsForRound(r)));
					k += optionsForRound(r);
				}
			}
			if (['fusion', 'innate'].includes(state.settings.mode)) return; // abilities come from the Pokémon themselves
			for (const seat of seats) {
				const abil = shuffle(ABILITIES);
				const n = state.settings.abilityOptions;
				if (abil.length < n * R()) throw `Not enough abilities for ${R()} rolls of ${n}.`;
				for (let r = 0; r < R(); r++) state.players[seat].abilityRounds.push(abil.slice(r * n, r * n + n));
				state.players[seat].abilityReserve = abil.slice(n * R()); // rerolls come from here: never a repeat
			}
		}

		const P = seat => state.players[seat];
		// ---------- Mega Stone Draft ----------
		// Each turn one player rolls 3 Pokémon (hidden) and 3 stones (public), gives a stone to each, the other player
		// bans one pair (and gets to see that Pokémon), a new Pokémon + stone takes its place, and the player keeps one
		// pair: one type from the Pokémon and one from the Mega, an ability from the Pokémon's own or the Mega's, and the
		// Mega's stat gains on the Pokémon's stats (max 255). Host first each round.
		const stoneByName = n => STONES.find(s => s.n === n);
		function megaDraw(nMons, nStones) {
			const used = new Set(state.usedLines), mons = [], seen = new Set();
			for (const m of shuffle(filteredPool())) { const k = blockKey(m); if (used.has(k) || seen.has(k)) continue; seen.add(k); mons.push(m); if (mons.length === nMons) break; }
			const stones = shuffle(STONES.filter(s => !state.usedStones.includes(s.n))).slice(0, nStones);
			if (mons.length < nMons) throw 'No Pokémon left with these filters.';
			if (stones.length < nStones) throw 'No Mega Stones left.';
			mons.forEach(m => state.usedLines.push(blockKey(m)));
			stones.forEach(s => state.usedStones.push(s.n));
			return { mons: mons.map(m => ({ n: m.n, s: m.s, t: m.t, st: m.st, a: m.a })), stones: stones.map(s => s.n) };
		}
		const megaStats = (st, d) => st.map((v, i) => Math.max(1, Math.min(255, v + ((d && d[i]) || 0))));
		function megaAbilities(mon, stone) { // the rolled Pokémon's own and the Mega's (not the stone Pokémon's regular ones)
			const s = stoneByName(stone);
			return [...new Set([...(mon.a || []), ...(s ? s.a : [])])].filter(Boolean);
		}
		const other = seat => 1 - seat;
		const unassigned = seat => P(seat).team.map((e, i) => e.ability ? -1 : i).filter(i => i >= 0);
		function requireStage(me, stage) {
			if (state.phase !== 'drafting') throw 'The draft is not running.';
			if (me === undefined || !P(me)) throw 'Take a seat first.';
			if (P(me).stage !== stage) throw ({ roll: 'Not time to roll or spin.', pickMon: 'Not time to pick a Pokémon.', chooseEvo: 'Not time to choose an evolution.', pickAbility: 'Not time to pick an ability.', pickInnate: 'Not time to pick an ability.', fuse: 'Not time to make a fusion.', assign: 'Not time to give out stones.', ban: 'Not your turn to ban.', megaPick: 'Not time to keep a Pokémon.' })[stage] || 'Not your turn.';
		}
		// Standard: each Pokémon takes one of its own abilities as soon as its stage is set
		function innateOptions(final) {
			const full = POKEMON.find(x => x.s === final.s) || POKEMON.find(x => x.n === final.n) || {};
			const names = [...new Set(full.a || [])];
			return names.map(n => { const ab = resolveAbility(abilityByName(n) || { n, d: '' }, final); return { n: ab.n, d: ab.d, dead: !works(ab, final) }; });
		}
		// Standard: with the whole team drafted, each Pokémon takes one of its own abilities (any order, changeable until locked in)
		function startInnate(me) {
			const p = P(me);
			p.stage = 'pickInnate';
			p.options = p.team.map(e => innateOptions(e.final));
			p.innatePicks = p.options.map(o => o.length === 1 ? 0 : null);
			p.round = R();
		}
		function nextMon(me) {
			const p = P(me);
			p.options = [];
			if (p.team.length >= R()) return state.settings.mode === 'fusion' ? finish(me) : state.settings.mode === 'innate' ? startInnate(me) : startAbilities(me);
			p.round = p.team.length + 1;
			p.stage = 'roll';
		}
		function finish(me) {
			const p = P(me);
			p.stage = 'done';
			p.options = [];
			log(`${p.name} finished drafting!`);
			if (state.players.every(x => x.stage === 'done')) {
				state.phase = 'done';
				log('Draft complete! Build your teams and battle.');
			}
		}
		// fusion: can this ability do anything on this body, with moves from all three Pokémon?
		function worksInFusion(ab, body, trio) {
			if (MOVE_NEEDS[ab.n]) return trio.some(m => { const ms = learnable(m); return !ms || ms.some(MOVE_NEEDS[ab.n]); });
			return works(ab, body);
		}
		function fusionOptions(p) {
			return p.options.map((m, i) => ({
				...m,
				ab: (m.a || []).map(n => {
					const ab = abilityByName(n) || { n, d: '' };
					// which of the other two rolled Pokémon it would do nothing on, as the body
					const deadOn = p.options.filter((o, j) => j !== i && !worksInFusion(ab, o, p.options)).map(o => o.n);
					return { n: ab.n, d: ab.d, deadOn };
				}),
			}));
		}
		function startAbilities(me) {
			const p = P(me);
			p.stage = 'pickAbility';
			p.round = 1;
			showAbilityRound(me);
		}
		// shinies choose any ability, so a turn that's only for shinies doesn't roll (or use up) a set of abilities
		function onlyShiniesWaiting(me) {
			const p = P(me), open = unassigned(me);
			const targets = state.settings.freeAbilities ? open : open.slice(0, 1);
			return targets.length > 0 && targets.every(i => p.team[i].final.shiny);
		}
		function showAbilityRound(me) {
			const p = P(me);
			if (p.abilityNext === undefined) p.abilityNext = p.round - 1;
			if (onlyShiniesWaiting(me)) {
				p.options = [];
				log(`${p.name} gets to choose any ability for a ✨shiny.`, { h: `${p.name} is choosing an ability.`, seat: me, k: 'aopt' });
				return;
			}
			p.options = p.abilityRounds[p.abilityNext++].slice();
			logAbilityRoll(me);
		}
		function logAbilityRoll(me) {
			const p = P(me);
			log(`${p.name} rolled abilities: ${p.options.map(a => a.n).join(', ')}.`,
				{ h: `${p.name} rolled ${p.options.length} abilities.`, seat: me, k: 'aopt' });
		}

		const actions = {
			join({ name: who, seat }, me) {
				who = String(who || '').trim().slice(0, 20);
				if (!who) throw 'Type a name first.';
				seat = Number(seat);
				if (![0, 1].includes(seat)) throw 'Pick seat 1 or 2.';
				if (me !== undefined && me !== seat) throw 'You already have a seat.';
				const taken = state.players[seat];
				if (taken && me !== seat && taken.name.toLowerCase() !== who.toLowerCase()) {
					throw `Seat ${seat + 1} is taken by ${taken.name}.`;
				}
				const same = taken && taken.name === who;
				if (taken) taken.name = who; else state.players[seat] = freshPlayer(who);
				if (!same) log(`${who} sat in seat ${seat + 1}.`); // reconnecting doesn't repeat it
				return { seat };
			},
			leave(_, me) {
				if (me === undefined) throw 'You are not seated.';
				if (state.phase === 'drafting') throw 'Finish or reset the draft before leaving.';
				log(`${P(me).name} left seat ${me + 1}.`);
				state.players[me] = null;
				return { left: me };
			},
			settings({ settings }, me) {
				if (me === undefined) throw 'Take a seat first.';
				if (state.phase !== 'lobby') throw 'Settings can only change before the draft starts.';
				const n = (v, lo, hi, d) => v !== '' && v !== undefined && Number.isFinite(+v) ? Math.max(lo, Math.min(hi, Math.round(+v))) : d;
				const b = (v, d) => v === undefined ? d : !!v;
				const s = state.settings;
				state.settings = {
					mode: MODES[settings.mode] ? settings.mode : s.mode,
					rounds: n(settings.rounds, 1, 20, s.rounds),
					monOptions: n(settings.monOptions, 1, 30, s.monOptions),
					increment: n(settings.increment, -10, 10, s.increment),
					maxOptions: n(settings.maxOptions, 1, 30, s.maxOptions),
					abilityOptions: n(settings.abilityOptions, 1, 30, s.abilityOptions),
					format: ['singles', 'doubles'].includes(settings.format) ? settings.format : (s.format || 'singles'),
					battleTimer: [0, 30, 60, 90, 120, 180, 300].includes(Number(settings.battleTimer)) ? Number(settings.battleTimer) : (s.battleTimer ?? 0),
					shinyOdds: SHINY_ODDS.includes(Number(settings.shinyOdds)) ? Number(settings.shinyOdds) : (s.shinyOdds ?? DEFAULT_SETTINGS.shinyOdds),
					freeAbilities: b(settings.freeAbilities, s.freeAbilities),
					megas: b(settings.megas, s.megas), gmax: b(settings.gmax, s.gmax),
					legendary: b(settings.legendary, s.legendary), mythical: b(settings.mythical, s.mythical),
					ultraBeasts: b(settings.ultraBeasts, s.ultraBeasts), paradox: b(settings.paradox, s.paradox),
					showOptions: b(settings.showOptions, s.showOptions), showPicks: b(settings.showPicks, s.showPicks),
					showAbilityOptions: b(settings.showAbilityOptions, s.showAbilityOptions),
					showAbilityPicks: b(settings.showAbilityPicks, s.showAbilityPicks),
					draftHelp: b(settings.draftHelp, s.draftHelp ?? true),
					bestOf: [3, 5].includes(Number(settings.bestOf)) ? Number(settings.bestOf) : (s.bestOf || 3), // 5: a tournament final
				};
			},
			start(_, me) {
				if (me === undefined) throw 'Take a seat first.';
				if (state.phase !== 'lobby') throw 'The draft already started.';
				if (!state.players[0] || !state.players[1]) throw 'Both seats need a player.';
				for (const seat of [0, 1]) {
					const keep = P(seat).name;
					state.players[seat] = freshPlayer(keep);
				}
				generatePools(); // throws if the pool is too small
				for (const seat of [0, 1]) { P(seat).stage = 'roll'; P(seat).wheel = GENS.slice(); }
				if (state.settings.mode === 'megastone') P(1).stage = 'waitTurn'; // turn by turn, the host first
				state.phase = 'drafting';
				if (state.settings.mode === 'megastone') log(`${MODES.megastone} started: ${R()} Pokémon each, one turn at a time. ${P(0).name} goes first.`);
				else log(state.settings.mode === 'fusion' ? `${MODES.fusion} started: ${R()} fusions each. Draft at your own pace!` : state.settings.mode === 'innate' ? `${MODES.innate} started: ${R()} Pokémon each, then each one takes one of its own abilities. Draft at your own pace!` : `${MODES[state.settings.mode] || MODES.standard} started: ${R()} Pokémon each, then abilities. Draft at your own pace!`);
			},
			// vs Claudio with a saved team: your seat starts with that team (done drafting); the other seat drafts fresh,
			// never rolling your Pokémon or their lines (fusions: none of the three donors either)
			startWithTeam({ team }, me) {
				if (me === undefined) throw 'Take a seat first.';
				if (state.settings.mode === 'megastone') throw 'Mega Stone Draft is played turn by turn: saved teams can\'t be used.';
				if (state.phase !== 'lobby') throw 'The draft already started.';
				if (!state.players[0] || !state.players[1]) throw 'Both seats need a player.';
				if (!Array.isArray(team) || team.length !== R() || !team.every(e => e && e.final && e.final.n && e.ability && e.ability.n)) throw 'That saved team doesn\'t fit these rules.';
				for (const seat of [0, 1]) state.players[seat] = freshPlayer(P(seat).name);
				const exclude = new Set();
				const full = m => m && (POKEMON.find(x => x.s === m.s) || POKEMON.find(x => x.n === m.n));
				for (const e of team) for (const m of [e.mon, e.final, ...((e.fusion && e.fusion.donors) || [])]) { const f = full(m); if (f) exclude.add(blockKey(f)); }
				const other = 1 - me;
				generatePools([other], exclude);
				const p = P(me);
				p.team = JSON.parse(JSON.stringify(team));
				p.round = R(); p.stage = 'done'; p.options = [];
				P(other).stage = 'roll'; P(other).wheel = GENS.slice();
				state.phase = 'drafting';
				log(`${p.name} brought a saved team. ${P(other).name} drafts ${R()} ${state.settings.mode === 'fusion' ? 'fusions' : 'Pokémon'} under the same rules.`);
				log(`${p.name}'s team: ${p.team.map(e => e.final.n).join(', ')}.`, { h: `${p.name}'s team is hidden until the battle.`, seat: me, k: 'pick' });
			},
			spin(_, me) {
				requireStage(me, 'roll');
				const p = P(me);
				if (state.settings.mode !== 'generations') throw 'There is no wheel in this mode.';
				if (p.gen !== null) throw 'You already spun this round.';
				if (!p.wheel.length) p.wheel = GENS.slice(); // more rounds than Gens: the wheel refills
				p.wheelBefore = p.wheel.slice();
				p.gen = p.wheel[randomInt(p.wheel.length)];
				p.wheel = p.wheel.filter(g => g !== p.gen);
				log(`${p.name} spun the wheel: Gen ${p.gen}!`, { h: `${p.name} spun the wheel.`, seat: me, k: 'opt' });
			},
			roll(_, me) {
				requireStage(me, 'roll');
				const p = P(me);
				if (state.settings.mode === 'megastone') {
					const { mons, stones } = megaDraw(3, 3);
					p.ms = { mons, stones, slots: null, banned: null };
					p.options = mons; p.stage = 'assign';
					log(`${p.name} rolled ${mons.map(m => m.n).join(', ')} and ${stones.join(', ')}.`, { h: `${p.name} rolled 3 Pokémon and ${stones.join(', ')}.`, seat: me, k: 'opt' });
					return;
				}
				if (state.settings.mode === 'generations') {
					if (p.gen === null) throw 'Spin the wheel first.';
					// one Pokémon per evolution line, from this Gen, never one either player has already rolled
					const used = new Set(state.usedLines), byLine = new Map();
					for (const m of shuffle(filteredPool())) if (m.g === p.gen && !used.has(blockKey(m)) && !byLine.has(blockKey(m))) byLine.set(blockKey(m), m);
					const sameGen = m => (m.v || []).filter(x => { const full = POKEMON.find(q => q.n === x.n); return full && full.g === m.g; });
					const opts = shuffle([...byLine.values()]).slice(0, optionsForRound(p.round)).map(m => ({ ...m, v: sameGen(m), e: [] }));
					if (!opts.length) throw `No Pokémon left from Gen ${p.gen} with these filters.`;
					opts.forEach(m => state.usedLines.push(blockKey(m)));
					p.monRounds[p.round - 1] = opts;
					p.lastGen = p.gen; p.gen = null;
				}
				p.options = p.monRounds[p.round - 1];
				// shiny odds, checked for each rolled Pokémon (not in Fusion Draft)
				const odds = state.settings.shinyOdds;
				if (odds && state.settings.mode !== 'fusion') p.options = p.options.map(m => randomInt(odds) === 0 ? { ...m, shiny: true } : m);
				p.stage = state.settings.mode === 'fusion' ? 'fuse' : 'pickMon';
				log(`${p.name} rolled ${p.options.map(o => (o.shiny ? '✨shiny ' : '') + o.n).join(', ')}.`,
					{ h: `${p.name} rolled ${p.options.length} Pokémon.`, seat: me, k: 'opt' });
			},
			pickMon({ index }, me) {
				requireStage(me, 'pickMon');
				const p = P(me);
				const mon = p.options[Number(index)];
				if (!mon) throw 'Pick one of the rolled Pokémon.';
				const entry = { mon, final: null, ability: null };
				p.team.push(entry);
				// you can keep it as rolled or take any later stage (Porygon -> Porygon, Porygon2 or Porygon-Z)
				let later = laterStages(mon);
				// Generations: you can only evolve into stages from the same Gen (Scyther can't become Scizor or Kleavor)
				if (state.settings.mode === 'generations') later = later.filter(x => { const full = POKEMON.find(q => q.n === x.n); return full && full.g === mon.g; });
				const choices = stageOptions(mon, later);
				if (choices.length > 1) {
					p.options = choices.map(o => mon.shiny ? { ...o, shiny: true } : o);
					p.stage = 'chooseEvo';
					log(`${p.name} picked ${mon.shiny ? 'a ✨shiny ' : ''}${mon.n}.`, { h: `${p.name} picked a Pokémon.`, seat: me, k: 'pick' });
					return;
				}
				entry.final = mon;
				log(`${p.name} picked ${mon.shiny ? 'a ✨shiny ' : ''}${mon.n}.`,
					{ h: `${p.name} picked a Pokémon.`, seat: me, k: 'pick' });
				nextMon(me);
			},
			fuse({ body, type, ability, abilityName }, me) {
				requireStage(me, 'fuse');
				const p = P(me);
				const roles = [body, type, ability].map(Number);
				if (roles.some(r => !p.options[r]) || new Set(roles).size !== 3) throw 'Give each Pokémon a different role: body, type and ability.';
				const [B, T, A] = roles.map(r => p.options[r]);
				if (!(A.a || []).includes(abilityName)) throw `Pick one of ${A.n}'s abilities.`;
				let ab = abilityByName(abilityName) || { n: abilityName, d: '' };
				const brief = m => ({ n: m.n, s: m.s, t: m.t, st: m.st });
				let bodyMon = brief(B), extra = '';
				if (ab.n === 'Battle Bond' && B.n === 'Greninja') { // works only on Greninja-Bond
					const bond = POKEMON.find(x => x.n === 'Greninja-Bond');
					if (bond) { bodyMon = brief(bond); extra = ' Greninja becomes Greninja-Bond!'; }
				}
				const entry = {
					mon: bodyMon,
					final: { ...bodyMon, t: T.t.slice() }, // body's stats, the type Pokémon's types
					ability: { n: ab.n, d: ab.d },
					fusion: { body: bodyMon.n, type: T.n, ab: A.n, donors: [bodyMon, brief(T), brief(A)] },
				};
				p.team.push(entry);
				log(`${p.name} fused ${bodyMon.n} (body) + ${T.n} (${T.t.join('/')}) + ${A.n} (${ab.n}).${extra}`, {
					h: `${p.name} made a fusion.`,
					hm: `${p.name} fused ${bodyMon.n} (body) + ${T.n} (${T.t.join('/')}) + ${A.n} (ability hidden).`,
					ha: `${p.name} made a fusion with ${ab.n}.`,
					seat: me, k: 'apick',
				});
				nextMon(me);
			},
			// Mega Stone Draft: which stone each rolled Pokémon gets (stones[k] is the index of the stone for Pokémon k)
			assignStones({ stones }, me) {
				requireStage(me, 'assign');
				const p = P(me), ix = (stones || []).map(Number);
				if (ix.length !== 3 || new Set(ix).size !== 3 || ix.some(i => !p.ms.stones[i])) throw 'Give each Pokémon a different stone.';
				p.ms.slots = p.ms.mons.map((m, k) => ({ mon: m, stone: p.ms.stones[ix[k]] }));
				p.stage = 'waitBan'; p.options = [];
				P(other(me)).stage = 'ban';
				log(`${p.name} gave ${p.ms.slots.map(x => `${x.stone} to ${x.mon.n}`).join(', ')}.`, { h: `${p.name} gave out their stones. ${P(other(me)).name} bans one.`, seat: me, k: 'opt' });
			},
			// the other player bans one pair (by its stone); that Pokémon is shown to them, and a new pair takes its place
			banStone({ slot }, me) {
				requireStage(me, 'ban');
				const owner = P(other(me)), k = Number(slot), x = owner.ms && owner.ms.slots && owner.ms.slots[k];
				if (!x) throw 'Ban one of the three stones.';
				const { mons, stones } = megaDraw(1, 1);
				owner.ms.banned = { ...x, slot: k };
				(state.bans = state.bans || []).push({ seat: me, owner: other(me), stone: x.stone, mon: brief(x.mon) }); // for the banner's reveal
				owner.ms.slots[k] = { mon: mons[0], stone: stones[0], fresh: true };
				P(me).stage = 'waitTurn';
				owner.stage = 'megaPick'; owner.options = [];
				log(`${P(me).name} banned ${x.stone} and ${x.mon.n} with it. In its place: ${mons[0].n} with ${stones[0]}.`, {
					h: `${P(me).name} banned ${x.stone}. In its place: a new Pokémon with ${stones[0]}.`, // what the other player sees
					seat: other(me), k: 'opt', ban: { seat: me, t: `${P(me).name} banned ${x.stone}: it was on ${x.mon.n}. In its place: a new Pokémon with ${stones[0]}.` },
				});
			},
			// keep one pair: one type from the Pokémon, one from the Mega, and the Pokémon's own ability or the Mega's
			megaPick({ slot, types, ability }, me) {
				requireStage(me, 'megaPick');
				const p = P(me), x = p.ms.slots[Number(slot)];
				if (!x) throw 'Pick one of your three Pokémon.';
				const s = stoneByName(x.stone);
				const [t1, t2] = types || [];
				if (!x.mon.t.includes(t1)) throw `Pick one of ${x.mon.n}'s types.`;
				if (!s.t.includes(t2)) throw `Pick one of ${s.mega}'s types.`;
				if (!megaAbilities(x.mon, x.stone).includes(ability)) throw `Pick one of the abilities on offer.`;
				const ab = abilityByName(ability) || { n: ability, d: '' };
				const t = t1 === t2 ? [t1] : [t1, t2];
				const mon = { n: x.mon.n, s: x.mon.s, t: x.mon.t, st: x.mon.st };
				const entry = {
					mon, final: { n: x.mon.n, s: x.mon.s, t, st: megaStats(x.mon.st, s.d) },
					ability: { n: ab.n, d: ab.d },
					mega: { stone: s.n, mega: s.mega, from: s.b, d: s.d, types: [t1, t2], donors: [mon, { n: s.b, s: s.bs, t: s.bt }] },
				};
				p.team.push(entry);
				p.ms = null; p.options = [];
				log(`${p.name} kept ${x.mon.n} with ${s.n}: ${t.join('/')}, ${ab.n}.`, { h: `${p.name} kept a Pokémon.`, hm: `${p.name} kept ${x.mon.n} with ${s.n} (${t.join('/')}).`, ha: `${p.name} kept a Pokémon with ${ab.n}.`, seat: me, k: 'apick' });
				const o = P(other(me));
				if (p.team.length >= R() && o.team.length >= R()) { p.stage = 'done'; o.stage = 'done'; state.phase = 'done'; log('Draft complete! Build your teams and battle.'); return; }
				p.round = p.team.length + 1;
				if (o.team.length < R()) { o.stage = 'roll'; o.round = o.team.length + 1; p.stage = p.team.length >= R() ? 'done' : 'waitTurn'; }
				else { p.stage = 'roll'; } // the other one is already done
			},
			pickInnate({ slot, index }, me) {
				requireStage(me, 'pickInnate');
				const p = P(me), k = Number(slot), i = Number(index);
				if (!p.options[k]) throw 'Pick one of your Pokémon.';
				if (!p.options[k][i]) throw 'Pick one of its abilities.';
				p.innatePicks[k] = i;
			},
			lockAbilities(_, me) {
				requireStage(me, 'pickInnate');
				const p = P(me);
				const missing = p.innatePicks.map((x, k) => x === null || x === undefined ? p.team[k].final.n : null).filter(Boolean);
				if (missing.length) throw `Choose an ability for ${missing.join(', ')} first.`;
				p.team.forEach((entry, k) => {
					const ab = p.options[k][p.innatePicks[k]];
					entry.ability = { n: ab.n, d: ab.d };
					log(`${p.name}'s ${entry.final.n} gets ${ab.n}.`, { h: `${p.name} gave out an ability.`, hm: `${p.name} gave an ability to ${entry.final.n}.`, ha: `${p.name} gave ${ab.n} to a Pokémon.`, seat: me, k: 'apick' });
				});
				delete p.innatePicks;
				finish(me);
			},
			chooseEvo({ index }, me) {
				requireStage(me, 'chooseEvo');
				const p = P(me);
				const fin = p.options[Number(index)];
				if (!fin) throw 'Pick one of the stages.';
				const entry = p.team[p.team.length - 1];
				entry.final = fin;
				log(fin.n === entry.mon.n ? `${p.name} keeps ${fin.n} as it is.` : `${p.name}'s ${entry.mon.n} will be ${fin.n}.`, { h: `${p.name} chose a stage.`, seat: me, k: 'pick' });
				nextMon(me);
			},
			pickAbility({ index, slot, any }, me) {
				requireStage(me, 'pickAbility');
				const p = P(me);
				const ability = any ? abilityByName(any) : p.options[Number(index)];
				if (!ability) throw any ? `"${any}" isn't an ability.` : 'Pick one of the rolled abilities.';
				const open = unassigned(me);
				if (!state.settings.freeAbilities) slot = open[0]; // in pick order
				else if (slot === undefined || slot === null) {
					if (open.length !== 1) throw 'Now click which of your Pokémon gets it.';
					slot = open[0];
				}
				slot = Number(slot);
				if (!open.includes(slot)) throw 'That Pokémon already has an ability.';
				const entry = p.team[slot];
				if (any) {
					// shiny buff: any ability you haven't given out yet
					if (!entry.final.shiny) throw 'Only shiny Pokémon can take any ability.';
					if (p.team.some(e => e.ability && e.ability.n === ability.n)) throw `You already gave out ${ability.n}.`;
					if (!works(ability, entry.final)) throw `${ability.n} would do nothing on ${entry.final.n}.`;
					// keep it out of your later rolls
					const swap = a => a.n === ability.n ? (p.abilityReserve.shift() || a) : a;
					for (let r = p.abilityNext || 0; r < p.abilityRounds.length; r++) p.abilityRounds[r] = p.abilityRounds[r].map(swap);
					p.options = p.options.map(swap);
					p.abilityReserve = p.abilityReserve.filter(a => a.n !== ability.n);
				}
				entry.ability = resolveAbility(ability, entry.final);
				let extra = '';
				if (entry.ability.n === 'Battle Bond' && entry.final.n === 'Greninja') {
					const bond = POKEMON.find(x => x.n === 'Greninja-Bond');
					if (bond) { entry.final = { n: bond.n, s: bond.s, t: bond.t, st: bond.st, shiny: entry.final.shiny }; extra = ' Greninja becomes Greninja-Bond!'; }
				}
				const ability2 = entry.ability;
				log(`${p.name}'s ${entry.final.n} gets ${ability2.n}${any ? ' (✨shiny pick)' : ''}.${extra}`, {
					h: `${p.name} gave out an ability.`,
					hm: `${p.name} gave an ability to ${entry.final.n}.`,
					ha: `${p.name} gave ${ability2.n} to a Pokémon.`,
					seat: me, k: 'apick',
				});
				if (!unassigned(me).length) {
					p.stage = 'done';
					p.options = [];
					log(`${p.name} finished drafting!`);
					if (state.players.every(x => x.stage === 'done')) {
						state.phase = 'done';
						log('Draft complete! Build your teams and battle.');
					}
					return;
				}
				p.round++;
				// a shiny's pick doesn't use up the abilities on screen: they stay for your next Pokémon
				if (any && p.options.length && !onlyShiniesWaiting(me)) return;
				showAbilityRound(me);
			},
			rerollAbility({ index }, me) {
				requireStage(me, 'pickAbility');
				const p = P(me);
				const i = Number(index);
				if (!p.options[i]) throw 'Pick one of the ability cards.';
				if (!cardInfo(me, p.options[i]).dead) throw 'You can only reroll an ability that would do nothing.';
				if (!p.abilityReserve.length) throw 'No abilities left to reroll into.';
				const old = p.options[i];
				p.options[i] = p.abilityReserve.shift();
				log(`${p.name} rerolled ${old.n} into ${p.options[i].n}.`,
					{ h: `${p.name} rerolled an ability.`, seat: me, k: 'aopt' });
			},
			reset(_, me) {
				if (me === undefined) throw 'Take a seat first.';
				const names = state.players.map(p => p && p.name);
				const { settings } = state;
				state = freshState(settings);
				state.players = names.map(n => n && freshPlayer(n));
				log(`${names[me]} started a new draft.`);
			},
		};

		// What `viewer` may see. viewer: 0 / 1 = that seat, null = spectator, 'all' = everything (test mode).
		// Hidden things stay hidden after the draft too: you only see them at the battle.
		function view(viewer) {
			const s = state.settings;
			const mine = seat => viewer === 'all' || viewer === seat || state.phase === 'lobby';
			const seesMons = seat => mine(seat) || s.showPicks;
			const seesAbilities = seat => mine(seat) || s.showAbilityPicks;
			function optionsFor(p, seat) {
				if (s.mode === 'megastone') {
					const ms = p.ms;
					if (!ms) return { options: [], optionsHidden: false, ms: null };
					if (mine(seat)) return { options: p.options, optionsHidden: false, ms: { ...ms, abilities: ms.slots ? ms.slots.map(x => megaAbilities(x.mon, x.stone)) : null } };
					// the other player: the stones (in slot order once given out), the Pokémon they banned, never the rest
					const showMons = s.showOptions;
					return { options: [], optionsHidden: true, ms: {
						stones: ms.stones, mons: showMons ? ms.mons : ms.mons.map(() => ({ hidden: true })),
						slots: ms.slots ? ms.slots.map(x => ({ stone: x.stone, fresh: !!x.fresh, mon: showMons ? x.mon : { hidden: true } })) : null,
						banned: ms.banned, // they banned it: they see what it was
					} };
				}
				if (mine(seat)) return {
					options: p.stage === 'pickAbility' ? p.options.map(a => cardInfo(seat, a)) : p.stage === 'fuse' ? fusionOptions(p) : p.options, optionsHidden: false,
					...(p.stage === 'pickInnate' ? { innatePicks: p.innatePicks } : {}),
					// shiny buff: abilities that would do nothing on each shiny still waiting for one (left out of its list)
					...(p.stage === 'pickAbility' ? { anyDead: Object.fromEntries(p.team.map((e, k) => [k, e]).filter(([, e]) => !e.ability && e.final.shiny)
						.map(([k, e]) => [k, ABILITIES.filter(a => !works(a, e.final) || (/^Embody Aspect/.test(a.n) && resolveAbility(a, e.final).n !== a.n)).map(a => a.n)])) } : {}),
				};
				const visible = p.stage === 'pickAbility' || p.stage === 'pickInnate' ? s.showAbilityOptions && (p.stage === 'pickAbility' || s.showPicks)
					: p.stage === 'chooseEvo' ? s.showOptions && s.showPicks : s.showOptions;
				if (p.stage === 'pickInnate') return visible ? { options: p.options, optionsHidden: false } : { options: [], optionsHidden: true };
				return visible ? { options: p.options, optionsHidden: false } : { options: p.options.map(() => ({ hidden: true })), optionsHidden: true };
			}
			return {
				phase: state.phase,
				settings: state.settings,
				players: state.players.map((p, seat) => p && {
					name: p.name, stage: p.stage, round: p.round,
					...optionsFor(p, seat),
					...(state.settings.mode === 'generations' && (mine(seat) || state.settings.showOptions) ? { wheel: p.wheel, gen: p.gen, wheelBefore: p.wheelBefore, lastGen: p.lastGen } : {}),
					team: p.team.map(e => {
						const out = seesMons(seat) ? { mon: e.mon, final: e.final, fusion: e.fusion, mega: e.mega } : { hidden: true };
						if (seesAbilities(seat)) out.ability = e.ability;
						else { out.abilityHidden = true; out.hasAbility = !!e.ability; }
						return out;
					}),
					hidden: !seesMons(seat),
					abilitiesHidden: !seesAbilities(seat),
				}),
				log: state.log.map(l => {
					if (!l.k || viewer === 'all' || viewer === l.seat) return l.t;
					if (l.ban && viewer === l.ban.seat) return l.ban.t; // you see what you banned
					if (l.k === 'opt') return s.showOptions ? l.t : l.h;
					if (l.k === 'pick') return s.showPicks ? l.t : l.h;
					if (l.k === 'aopt') return s.showAbilityOptions ? l.t : l.h;
					if (l.k === 'apick') {
						if (s.showPicks && s.showAbilityPicks) return l.t;
						if (s.showPicks) return l.hm;
						if (s.showAbilityPicks) return l.ha;
						return l.h;
					}
					return l.h;
				}),
				bans: (state.bans || []).filter(b => viewer === 'all' || viewer === b.seat), // what you banned, and the Pokémon it was on
				poolSize: filteredPool().length,
				linesAvailable: linesAvailable(),
				monsNeeded: monsNeeded(),
			};
		}

		return {
			act(type, data, me) {
				const fn = actions[type];
				if (!fn) throw 'Unknown action';
				return fn(data || {}, me) || {};
			},
			view,
			// for tests: the form rules
			rules: { rollable: () => filteredPool(), blockKey: p => blockKey(p), stageOptions: s => { const m = bySprite.get(s); return stageOptions(m, laterStages(m)).map(o => o.s); } },
			get state() { return state; },
			exportState() { return JSON.parse(JSON.stringify(state)); },
			restore(saved) {
				if (!saved || !Array.isArray(saved.players) || saved.phase === undefined) return false;
				if (saved.players.some(p => p && !('stage' in p))) return false; // saved by an older version
				state = { ...freshState(), ...saved, settings: { ...DEFAULT_SETTINGS, ...saved.settings } };
				return true;
			},
		};
	}

	return { create, DEFAULT_SETTINGS, MODES, NEVER_WORKS, SIGNATURE, MOVE_NEEDS, GENDER_ONLY };
});
