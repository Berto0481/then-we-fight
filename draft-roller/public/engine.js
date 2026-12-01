// Draft engine — the rules of the draft, shared by the server (server.js) and
// the browser-only test mode (GitHub Pages). It knows nothing about networking.
//
//   const draft = DraftEngine.create(POKEMON, ABILITIES, randomInt);
//   draft.act('roll', {}, seat)      -> throws a string on a rule error
//   draft.view(seat)                 -> state as that seat may see it (null = spectator, 'all' = everything)
//
// Standard Draft:
//   1. Players alternate rolling Pokémon and picking one. Every pick becomes its final
//      evolution (you choose when the line branches). Anything rolled, and its whole
//      evolution line, leaves the pool for both players until a new draft.
//   2. When both teams are full, players alternate rolling abilities and giving one
//      to a Pokémon on their team.
(function (root, factory) {
	if (typeof module === 'object' && module.exports) module.exports = factory();
	else root.DraftEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
	'use strict';

	const DEFAULT_SETTINGS = {
		rounds: 7, monOptions: 3, increment: 0, maxOptions: 10, abilityOptions: 3,
		// pool filters, one per label. Megas/Primals and Gigantamax/Eternamax follow ONLY their own
		// toggle (Mega Mewtwo is controlled by "megas", not "legendary").
		// all off by default: a standard pool of regular Pokémon
		megas: false, gmax: false, legendary: false, mythical: false, ultraBeasts: false, paradox: false,
		// hidden by default: the opponent sees nothing until the draft ends
		showOptions: false, // opponent can see the Pokémon you roll
		showPicks: false, // opponent can see the Pokémon you draft
		showAbilityOptions: false, // opponent can see the abilities you roll
		showAbilityPicks: false, // opponent can see the abilities you give out
	};
	const MON_PHASES = ['roll', 'pickMon', 'chooseEvo'];

	function freshState(settings) {
		return {
			phase: 'lobby', // lobby | roll | pickMon | chooseEvo | pickAbility | done
			settings: settings || { ...DEFAULT_SETTINGS },
			players: [null, null], // { name, team: [{ mon, final, ability }] }
			first: 0,
			turn: 0,
			round: 1,
			options: [],
			used: [], // sprite ids rolled this draft
			usedFamilies: [], // evolution families rolled this draft
			usedBase: [], // base species rolled this draft (covers forms without a family link)
			log: [], // { t: full text, h: text for players who can't see it, seat, k: 'opt' | 'pick' | 'aopt' | 'apick' }
		};
	}

	function create(POKEMON, ABILITIES, randomInt) {
		randomInt = randomInt || (n => Math.floor(Math.random() * n));
		let state = freshState();

		const log = (t, extra) => {
			state.log.push({ t, ...extra });
			if (state.log.length > 80) state.log.shift();
		};
		const shuffle = arr => {
			const a = arr.slice();
			for (let i = a.length - 1; i > 0; i--) {
				const j = randomInt(i + 1);
				[a[i], a[j]] = [a[j], a[i]];
			}
			return a;
		};
		const name = seat => state.players[seat].name;
		const R = () => state.settings.rounds;

		function allowedByFilters(p, s) {
			if (p.m) return s.megas; // Megas & Primals: only the Mega toggle matters
			if (p.x) return s.gmax; // Gigantamax & Eternamax: only the Gigantamax toggle matters
			return (s.legendary || !p.tag.includes('L')) && (s.mythical || !p.tag.includes('M')) &&
				(s.ultraBeasts || !p.tag.includes('U')) && (s.paradox || !p.tag.includes('P'));
		}
		function availablePool() {
			const s = state.settings;
			const used = new Set(state.used), fams = new Set(state.usedFamilies), bases = new Set(state.usedBase);
			return POKEMON.filter(p => !used.has(p.s) &&
				!fams.has(p.f) && !bases.has(p.b) && // a rolled Pokémon takes its whole evolution line and forms with it
				allowedByFilters(p, s));
		}
		function rollMons(n) {
			// never two from the same evolution line in one roll
			const picks = [], fams = new Set();
			for (const p of shuffle(availablePool())) {
				if (picks.length >= n) break;
				if (fams.has(p.f)) continue;
				picks.push(p);
				fams.add(p.f);
			}
			return picks;
		}
		function optionsThisRound() {
			const s = state.settings;
			return Math.max(1, Math.min(s.maxOptions || 30, s.monOptions + s.increment * (state.round - 1)));
		}
		const teamFull = seat => state.players[seat].team.length >= R();
		const unassigned = seat => state.players[seat].team.map((e, i) => e.ability ? -1 : i).filter(i => i >= 0);

		function finishMonPick(me) {
			// next player's Pokémon turn, or on to abilities
			const other = 1 - me;
			if (teamFull(me) && teamFull(other)) return startAbilities();
			state.turn = teamFull(other) ? me : other;
			state.round = Math.min(state.players[state.turn].team.length + 1, R());
			state.options = [];
			state.phase = 'roll';
		}
		function startAbilities() {
			state.turn = state.first;
			log(`All Pokémon drafted! Now abilities, starting with ${name(state.turn)}.`);
			rollAbilities();
		}
		function rollAbilities() {
			state.phase = 'pickAbility';
			state.round = R() - unassigned(state.turn).length + 1;
			state.options = shuffle(ABILITIES).slice(0, state.settings.abilityOptions);
			log(`${name(state.turn)} rolled abilities: ${state.options.map(a => a.n).join(', ')}.`,
				{ h: `${name(state.turn)} rolled ${state.options.length} abilities.`, seat: state.turn, k: 'aopt' });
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
				if (taken) taken.name = who; else state.players[seat] = { name: who, team: [] };
				log(`${who} sat in seat ${seat + 1}.`);
				return { seat };
			},
			leave(_, me) {
				if (me === undefined) throw 'You are not seated.';
				if (state.phase !== 'lobby' && state.phase !== 'done') throw 'Finish or reset the draft before leaving.';
				log(`${name(me)} left seat ${me + 1}.`);
				state.players[me] = null;
				return { left: me };
			},
			settings({ settings, first }, me) {
				if (me === undefined) throw 'Take a seat first.';
				if (state.phase !== 'lobby') throw 'Settings can only change before the draft starts.';
				const n = (v, lo, hi, d) => v !== '' && v !== undefined && Number.isFinite(+v) ? Math.max(lo, Math.min(hi, Math.round(+v))) : d;
				const b = (v, d) => v === undefined ? d : !!v;
				const s = state.settings;
				state.settings = {
					rounds: n(settings.rounds, 1, 20, s.rounds),
					monOptions: n(settings.monOptions, 1, 30, s.monOptions),
					increment: n(settings.increment, -10, 10, s.increment),
					maxOptions: n(settings.maxOptions, 1, 30, s.maxOptions),
					abilityOptions: n(settings.abilityOptions, 1, 30, s.abilityOptions),
					megas: b(settings.megas, s.megas), gmax: b(settings.gmax, s.gmax),
					legendary: b(settings.legendary, s.legendary), mythical: b(settings.mythical, s.mythical),
					ultraBeasts: b(settings.ultraBeasts, s.ultraBeasts), paradox: b(settings.paradox, s.paradox),
					showOptions: b(settings.showOptions, s.showOptions), showPicks: b(settings.showPicks, s.showPicks),
					showAbilityOptions: b(settings.showAbilityOptions, s.showAbilityOptions),
					showAbilityPicks: b(settings.showAbilityPicks, s.showAbilityPicks),
				};
				const f = first !== undefined ? first : settings.first;
				if (f !== undefined) state.first = Number(f) === 1 ? 1 : 0;
			},
			start(_, me) {
				if (me === undefined) throw 'Take a seat first.';
				if (state.phase !== 'lobby') throw 'The draft already started.';
				if (!state.players[0] || !state.players[1]) throw 'Both seats need a player.';
				state.turn = state.first;
				state.round = 1;
				state.phase = 'roll';
				log(`Draft started: ${R()} Pokémon each, then abilities. ${name(state.turn)} goes first.`);
			},
			roll(_, me) {
				if (state.phase !== 'roll') throw 'Not time to roll.';
				if (me !== state.turn) throw "It's not your turn.";
				const picks = rollMons(optionsThisRound());
				if (!picks.length) throw 'The pool is empty! Start a new draft.';
				state.options = picks;
				for (const p of picks) {
					state.used.push(p.s);
					if (!state.usedFamilies.includes(p.f)) state.usedFamilies.push(p.f);
					if (!state.usedBase.includes(p.b)) state.usedBase.push(p.b);
				}
				state.phase = 'pickMon';
				log(`${name(me)} rolled ${picks.map(p => p.n).join(', ')}.`,
					{ h: `${name(me)} rolled ${picks.length} Pokémon.`, seat: me, k: 'opt' });
			},
			pickMon({ index }, me) {
				if (state.phase !== 'pickMon') throw 'Not time to pick a Pokémon.';
				if (me !== state.turn) throw "It's not your turn.";
				const mon = state.options[Number(index)];
				if (!mon) throw 'Pick one of the rolled Pokémon.';
				const entry = { mon, final: null, ability: null };
				state.players[me].team.push(entry);
				if (mon.e.length > 1) {
					state.options = mon.e;
					state.phase = 'chooseEvo';
					log(`${name(me)} picked ${mon.n}.`, { h: `${name(me)} picked a Pokémon.`, seat: me, k: 'pick' });
					return;
				}
				entry.final = mon.e[0] || mon;
				log(`${name(me)} picked ${mon.n}${entry.final !== mon ? ` → ${entry.final.n}` : ''}.`,
					{ h: `${name(me)} picked a Pokémon.`, seat: me, k: 'pick' });
				finishMonPick(me);
			},
			chooseEvo({ index }, me) {
				if (state.phase !== 'chooseEvo') throw 'Not time to choose an evolution.';
				if (me !== state.turn) throw "It's not your turn.";
				const fin = state.options[Number(index)];
				if (!fin) throw 'Pick one of the evolutions.';
				const team = state.players[me].team, entry = team[team.length - 1];
				entry.final = fin;
				log(`${name(me)}'s ${entry.mon.n} will be ${fin.n}.`, { h: `${name(me)} chose an evolution.`, seat: me, k: 'pick' });
				finishMonPick(me);
			},
			pickAbility({ index, slot }, me) {
				if (state.phase !== 'pickAbility') throw 'Not time to pick an ability.';
				if (me !== state.turn) throw "It's not your turn.";
				const ability = state.options[Number(index)];
				if (!ability) throw 'Pick one of the rolled abilities.';
				const open = unassigned(me);
				if (slot === undefined || slot === null) {
					if (open.length !== 1) throw 'Now click which of your Pokémon gets it.';
					slot = open[0];
				}
				slot = Number(slot);
				if (!open.includes(slot)) throw 'That Pokémon already has an ability.';
				const entry = state.players[me].team[slot];
				entry.ability = ability;
				log(`${name(me)}'s ${entry.final.n} gets ${ability.n}.`, {
					h: `${name(me)} gave out an ability.`, // nothing shown
					hm: `${name(me)} gave an ability to ${entry.final.n}.`, // Pokémon shown, ability hidden
					ha: `${name(me)} gave ${ability.n} to a Pokémon.`, // ability shown, Pokémon hidden
					seat: me, k: 'apick',
				});
				const other = 1 - me;
				if (!unassigned(me).length && !unassigned(other).length) {
					state.phase = 'done';
					state.options = [];
					log('Draft complete!');
					return;
				}
				state.turn = unassigned(other).length ? other : me;
				rollAbilities();
			},
			reset(_, me) {
				if (me === undefined) throw 'Take a seat first.';
				const players = state.players.map(p => p && { name: p.name, team: [] });
				const { settings, first } = state;
				state = freshState(settings);
				state.players = players;
				state.first = first;
				log(`${players[me].name} started a new draft. The full pool is back.`);
			},
		};

		// What `viewer` is allowed to see. viewer: 0 / 1 = that seat, null = spectator, 'all' = everything.
		function view(viewer) {
			const s = state.settings, open = state.phase === 'done' || state.phase === 'lobby';
			const all = viewer === 'all' || open;
			const mine = seat => all || viewer === seat;
			// rolled options: Pokémon follow showOptions, abilities follow showAbilityOptions,
			// evolution choices would reveal the pick so they also need showPicks
			const optionsVisible = state.phase === 'pickAbility' ? s.showAbilityOptions
				: state.phase === 'chooseEvo' ? s.showOptions && s.showPicks : s.showOptions;
			const seesOptions = mine(state.turn) || optionsVisible;
			const seesMons = seat => mine(seat) || s.showPicks;
			const seesAbilities = seat => mine(seat) || s.showAbilityPicks;
			return {
				...state,
				used: undefined, usedFamilies: undefined, usedBase: undefined,
				options: seesOptions ? state.options : state.options.map(() => ({ hidden: true })),
				optionsHidden: !seesOptions,
				players: state.players.map((p, seat) => p && {
					name: p.name,
					team: p.team.map(e => {
						const out = seesMons(seat) ? { mon: e.mon, final: e.final } : { hidden: true };
						if (seesAbilities(seat)) out.ability = e.ability;
						else { out.abilityHidden = true; out.hasAbility = !!e.ability; }
						return out;
					}),
					hidden: !seesMons(seat),
					abilitiesHidden: !seesAbilities(seat),
				}),
				log: state.log.map(l => {
					if (!l.k || mine(l.seat)) return l.t;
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
				poolLeft: availablePool().length,
			};
		}

		return {
			act(type, data, me) {
				const fn = actions[type];
				if (!fn) throw 'Unknown action';
				return fn(data || {}, me) || {};
			},
			view,
			get state() { return state; },
			// save/restore the whole draft (used so an online host can refresh without losing it)
			exportState() { return JSON.parse(JSON.stringify(state)); },
			restore(saved) {
				if (!saved || !Array.isArray(saved.players)) return false;
				state = { ...freshState(), ...saved, settings: { ...DEFAULT_SETTINGS, ...saved.settings } };
				return true;
			},
		};
	}

	return { create, DEFAULT_SETTINGS };
});
