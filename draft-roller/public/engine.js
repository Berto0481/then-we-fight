// Draft engine — the rules of the draft, shared by the server (server.js) and
// the browser-only test mode (GitHub Pages). It knows nothing about networking.
//
//   const draft = DraftEngine.create(POKEMON, ABILITIES, randomInt);
//   draft.act('roll', {}, seat)   -> throws a string on a rule error
//   draft.publicState()
(function (root, factory) {
	if (typeof module === 'object' && module.exports) module.exports = factory();
	else root.DraftEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
	'use strict';

	const DEFAULT_SETTINGS = {
		rounds: 7, monOptions: 3, increment: 0, maxOptions: 10, abilityOptions: 3,
		blockForms: true, megas: true, legends: true,
	};

	function freshState(settings) {
		return {
			phase: 'lobby', // lobby | roll | pickMon | pickAbility | done
			settings: settings || { ...DEFAULT_SETTINGS },
			players: [null, null], // { name, team: [{ mon, ability }] }
			first: 0,
			turn: 0,
			round: 1,
			options: [],
			used: [], // spriteids rolled this session
			usedBase: [], // base species rolled this session
			log: [],
		};
	}

	function create(POKEMON, ABILITIES, randomInt) {
		randomInt = randomInt || (n => Math.floor(Math.random() * n));
		let state = freshState();

		const log = text => {
			state.log.push(text);
			if (state.log.length > 60) state.log.shift();
		};
		const sample = (arr, n) => {
			const a = arr.slice();
			for (let i = a.length - 1; i > 0; i--) {
				const j = randomInt(i + 1);
				[a[i], a[j]] = [a[j], a[i]];
			}
			return a.slice(0, n);
		};
		function availablePool() {
			const s = state.settings;
			const used = new Set(state.used), usedBase = new Set(state.usedBase);
			return POKEMON.filter(p => !used.has(p.s) &&
				!(s.blockForms && usedBase.has(p.b)) &&
				(s.megas || !p.m) &&
				(s.legends || !['L', 'M', 'U'].includes(p.tag)));
		}
		function optionsThisRound() {
			const s = state.settings;
			return Math.max(1, Math.min(s.maxOptions || 30, s.monOptions + s.increment * (state.round - 1)));
		}

		const actions = {
			// seat claiming; returns { seat } — the server adds a token
			join({ name, seat }, me) {
				name = String(name || '').trim().slice(0, 20);
				if (!name) throw 'Type a name first.';
				seat = Number(seat);
				if (![0, 1].includes(seat)) throw 'Pick seat 1 or 2.';
				if (me !== undefined && me !== seat) throw 'You already have a seat.';
				const taken = state.players[seat];
				if (taken && me !== seat && taken.name.toLowerCase() !== name.toLowerCase()) {
					throw `Seat ${seat + 1} is taken by ${taken.name}.`;
				}
				if (taken) taken.name = name; else state.players[seat] = { name, team: [] };
				log(`${name} sat in seat ${seat + 1}.`);
				return { seat };
			},
			leave(_, me) {
				if (me === undefined) throw 'You are not seated.';
				if (state.phase !== 'lobby' && state.phase !== 'done') throw 'Finish or reset the draft before leaving.';
				log(`${state.players[me].name} left seat ${me + 1}.`);
				state.players[me] = null;
				return { left: me };
			},
			settings({ settings, first }, me) {
				if (me === undefined) throw 'Take a seat first.';
				if (state.phase !== 'lobby') throw 'Settings can only change before the draft starts.';
				const n = (v, lo, hi, d) => Number.isFinite(+v) && v !== '' ? Math.max(lo, Math.min(hi, Math.round(+v))) : d;
				const s = state.settings;
				state.settings = {
					rounds: n(settings.rounds, 1, 20, s.rounds),
					monOptions: n(settings.monOptions, 1, 30, s.monOptions),
					increment: n(settings.increment, -10, 10, s.increment),
					maxOptions: n(settings.maxOptions, 1, 30, s.maxOptions),
					abilityOptions: n(settings.abilityOptions, 1, 30, s.abilityOptions),
					blockForms: !!settings.blockForms, megas: !!settings.megas, legends: !!settings.legends,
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
				log(`Draft started: ${state.settings.rounds} rounds. ${state.players[state.turn].name} goes first.`);
			},
			roll(_, me) {
				if (state.phase !== 'roll') throw 'Not time to roll.';
				if (me !== state.turn) throw "It's not your turn.";
				const pool = availablePool();
				if (!pool.length) throw 'The pool is empty! Start a new draft.';
				const picks = sample(pool, optionsThisRound());
				state.options = picks;
				for (const p of picks) {
					state.used.push(p.s);
					if (!state.usedBase.includes(p.b)) state.usedBase.push(p.b);
				}
				state.phase = 'pickMon';
				log(`${state.players[me].name} rolled ${picks.map(p => p.n).join(', ')}.`);
			},
			pickMon({ index }, me) {
				if (state.phase !== 'pickMon') throw 'Not time to pick a Pokémon.';
				if (me !== state.turn) throw "It's not your turn.";
				const mon = state.options[Number(index)];
				if (!mon) throw 'Pick one of the rolled Pokémon.';
				state.players[me].team.push({ mon, ability: null });
				state.options = sample(ABILITIES, state.settings.abilityOptions);
				state.phase = 'pickAbility';
				log(`${state.players[me].name} picked ${mon.n}.`);
			},
			pickAbility({ index }, me) {
				if (state.phase !== 'pickAbility') throw 'Not time to pick an ability.';
				if (me !== state.turn) throw "It's not your turn.";
				const ability = state.options[Number(index)];
				if (!ability) throw 'Pick one of the rolled abilities.';
				const team = state.players[me].team;
				team[team.length - 1].ability = ability;
				log(`${state.players[me].name}'s ${team[team.length - 1].mon.n} gets ${ability.n}.`);
				state.options = [];
				const other = 1 - me;
				const R = state.settings.rounds;
				if (team.length >= R && state.players[other].team.length >= R) {
					state.phase = 'done';
					log('Draft complete!');
					return;
				}
				// strict alternation: you, then your friend, then you…
				state.turn = state.players[other].team.length < R ? other : me;
				state.round = Math.min(state.players[state.turn].team.length + 1, R);
				state.phase = 'roll';
			},
			reset(_, me) {
				if (me === undefined) throw 'Take a seat first.';
				const players = state.players.map(p => p && { name: p.name, team: [] });
				const { settings, first } = state;
				state = freshState(settings);
				state.players = players;
				state.first = first;
				log(`${players[me].name} started a new session. The full pool is back.`);
			},
		};

		return {
			act(type, data, me) {
				const fn = actions[type];
				if (!fn) throw 'Unknown action';
				return fn(data || {}, me) || {};
			},
			publicState() {
				return { ...state, poolLeft: availablePool().length };
			},
			get state() { return state; },
		};
	}

	return { create, DEFAULT_SETTINGS };
});
