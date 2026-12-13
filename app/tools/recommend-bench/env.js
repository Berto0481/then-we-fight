// Loads the team builder + recommender (any version of recommend.js) in a Node sandbox, plus the battle engine and calc.
const fs = require('fs'), vm = require('vm'), path = require('path');
const PUB = path.join(__dirname, '../../public/');
const J = f => JSON.parse(fs.readFileSync(PUB + 'data/' + f + '.json', 'utf8'));
const E = new Function(fs.readFileSync(PUB + 'battle/battle-engine.js', 'utf8') + ';return DraftBattleEngine;')();
const C = new Function(fs.readFileSync(PUB + 'battle/calc.js', 'utf8') + ';return DraftCalc;')();
const data = { pokemon: J('pokemon'), moves: J('moves'), items: J('items'), learnsets: J('learnsets'), abilities: J('abilities'), recommend: J('recommend') };
function recommender(recSource) {
	const ctx = { console, Map, Set, Math, JSON, Object, Array, String, Number, RegExp, Promise, Date, Error,
		fetch: async () => ({ json: async () => data.recommend }), document: undefined, window: undefined, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
	vm.createContext(ctx);
	vm.runInContext(fs.readFileSync(PUB + 'builder.js', 'utf8'), ctx);
	vm.runInContext(recSource, ctx);
	vm.runInContext(`BD = { moves: __d.moves, items: __d.items, learn: __d.learnsets, moveByName: new Map(__d.moves.map(m => [m.n.toLowerCase(), m])), itemByName: new Map(__d.items.map(i => [i.n.toLowerCase(), i])) };
		REC = { meta: __d.recommend.meta, sets: __d.recommend.sets, nfe: new Set(__d.recommend.nfe) };`, Object.assign(ctx, { __d: data }));
	// build sets for a team: entries like the draft makes; opp: the other team's entries (visible)
	return (team, opp, doubles = false) => {
		ctx.__t = team; ctx.__o = opp; ctx.__db = doubles;
		return vm.runInContext(`(() => {
			S = { settings: { format: __db ? 'doubles' : 'singles' }, players: [{ team: __t }, { team: __o }] };
			BUILD = { seat: 0, team: __t, sets: __t.map(e => ({ item: '', moves: ['', '', '', ''], nature: 'Serious', level: 50, tera: e.final.t[0],
				evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }, ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 } })) };
			const r = recommendTeam();
			return __t.map((e, i) => ({ set: r.sets[i], why: r.why[i] }));
		})()`, ctx);
	};
}
module.exports = { E, C, data, recommender, PUB };
