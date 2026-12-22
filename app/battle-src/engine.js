// And Then We Fight battles: Showdown's battle simulator (@pkmn/sim) running in the browser.
// The host runs the battle; each player gets their own view of it (hidden info stays hidden).
import { Battle, Dex, extractChannelMessages, Teams, PRNG, Pokemon, State } from '@pkmn/sim';

// our formats by id, so a saved battle can be restored (cloneBattle, for the battle AI's look-ahead)
const FORMATS = {};
{
	const get = Dex.formats.get.bind(Dex.formats);
	Dex.formats.get = (name, trusted) => { const id = typeof name === 'string' ? name.toLowerCase().replace(/[^a-z0-9]/g, '') : name && name.id; return FORMATS[id] || get(name, trusted); };
}

// [Gen 9] Custom Game rules (anything goes, like the Fusion Showdown server), plus fusion types:
// a set with `fusionTypes` keeps its stats but uses those types (Fusion Draft); one with `megaStats` also gets those
// base stats [hp, atk, def, spa, spd, spe] (Mega Stone Draft: a Pokémon with a Mega's stat gains, from the start).
function makeFormat(doubles) {
	const base = Dex.formats.get(doubles ? 'gen9doublescustomgame' : 'gen9customgame');
	const fmt = Object.assign(Object.create(Object.getPrototypeOf(base)), base);
	fmt.name = doubles ? 'And Then We Fight Doubles' : 'And Then We Fight Singles';
	fmt.id = doubles ? 'draftrollerdoubles' : 'draftrollersingles';
	fmt.ruleTable = null; fmt.customRules = null; // computed from the ruleset below, not the base format's
	fmt.baseRuleset = [];
	fmt.debug = false; // Custom Game shows everyone exact HP; we want Showdown's usual hidden info
	fmt.ruleset = ['Team Preview', 'Cancel Mod', 'Max Team Size = 24', 'Max Move Count = 24', 'Max Level = 9999', 'Default Level = 50', 'HP Percentage Mod', 'Endless Battle Clause'];
	fmt.onModifySpeciesPriority = 3;
	fmt.onModifySpecies = function (species, target, source, effect) {
		if (!target || !target.set || (!target.set.fusionTypes && !target.set.megaStats)) return;
		if (effect && ['imposter', 'transform'].includes(effect.id)) return;
		if (species.name !== target.set.species && species.baseSpecies !== this.dex.species.get(target.set.species).baseSpecies) return; // a forme change into something else
		const s = this.dex.deepClone(species);
		if (target.set.fusionTypes) s.types = target.set.fusionTypes.slice(0, 2);
		if (target.set.megaStats) { const st = target.set.megaStats; s.baseStats = { hp: st[0], atk: st[1], def: st[2], spa: st[3], spd: st[4], spe: st[5] }; }
		return s;
	};
	FORMATS[fmt.id] = fmt;
	fmt.onSwitchIn = function (pokemon) {
		const shown = pokemon.illusion || pokemon;
		if (!shown.set.fusionTypes) return;
		this.add('-start', pokemon, 'typechange', shown.getTypes(true).join('/'), '[silent]');
	};
	fmt.onBegin = function () {
		for (const side of this.sides) for (const p of side.pokemon) {
			if (p.set.megaStats) continue; // Mega Stone Draft: its types show when it comes out
			if (p.set.fusionTypes) this.add('message', `${side.name}'s ${p.set.name || p.species.name} is a fusion: ${p.set.fusionTypes.join('/')} type.`);
		}
	};
	return fmt;
}

// House rule: held items stay secret until the battle reveals them. Air Balloon normally announces itself on
// switch-in; here it only shows up when it pops, or when a Ground move fails because of it.
{
	const balloon = Dex.items.get('airballoon');
	balloon.onStart = undefined;
	const runImmunity = Pokemon.prototype.runImmunity;
	Pokemon.prototype.runImmunity = function (source, message) {
		const type = source && (typeof source === 'string' ? source : source.type);
		if (message && type === 'Ground' && this.item === 'airballoon' && !this.ignoringItem() && !this.itemState.revealed) {
			this.item = '';
			const grounded = this.isGrounded(); // would it be hit without the balloon?
			this.item = 'airballoon';
			if (grounded) { this.itemState.revealed = true; this.battle.add('-item', this, 'Air Balloon'); }
		}
		return runImmunity.call(this, source, message);
	};
}

// One battle. onOutput(who, text): who is 'p1' | 'p2' | 'spectator' | 'omniscient'; text is Showdown protocol.
// onRequest(who, request): what that player has to choose next.
export class DraftBattle {
	constructor({ doubles, seed, p1, p2, onOutput, onRequest, onEnd }) {
		this.inputLog = [];
		this.seed = seed || PRNG.generateSeed();
		this.ended = false;
		this.requests = {};
		const send = (type, data) => {
			if (type === 'update') {
				const text = Array.isArray(data) ? data.join('\n') : data;
				const ch = extractChannelMessages(text, [-1, 0, 1, 2]);
				onOutput && onOutput('omniscient', ch[-1].join('\n'));
				onOutput && onOutput('spectator', ch[0].join('\n'));
				onOutput && onOutput('p1', ch[1].join('\n'));
				onOutput && onOutput('p2', ch[2].join('\n'));
			} else if (type === 'sideupdate') {
				const [who, ...rest] = String(data).split('\n');
				const line = rest.join('\n');
				if (line.startsWith('|request|')) {
					const req = JSON.parse(line.slice(9));
					this.requests[who] = req;
					onRequest && onRequest(who, req);
				} else if (line.startsWith('|error|')) {
					onOutput && onOutput(who + 'error', line.slice(7));
				}
			} else if (type === 'end') {
				this.ended = true;
				onEnd && onEnd(JSON.parse(data));
			}
		};
		this.battle = new Battle({ format: makeFormat(doubles), seed: this.seed, send });
		this.battle.setPlayer('p1', { name: p1.name, team: p1.team, avatar: p1.avatar || undefined });
		this.battle.setPlayer('p2', { name: p2.name, team: p2.team, avatar: p2.avatar || undefined });
		this.battle.sendUpdates();
	}
	// choice: Showdown choice string, e.g. "move 1", "switch 3", "team 312456", "move 2 terastallize"
	choose(who, choice) {
		if (this.ended) return 'The battle is over.';
		const ok = this.battle.choose(who, choice);
		if (!ok) return this.battle[who].choice.error || 'Invalid choice.';
		this.inputLog.push([who, choice]);
		this.battle.sendUpdates();
		return null;
	}
	undo(who) { this.battle.undoChoice(who); this.battle.sendUpdates(); }
	forfeit(who) { if (!this.ended) { this.battle.add('message', `${this.battle[who].name} forfeited.`); this.battle.forceWin(who === 'p1' ? 'p2' : 'p1'); this.battle.sendUpdates(); } }
	get winner() { return this.battle.winner; }
}

// Showdown paste <-> sets
export const importTeam = text => Teams.import(text);
// A full copy of a running battle (same state, same random numbers) that can be played forward without touching the
// real one: the battle AI tries each option on copies.
export function cloneBattle(battle) { const c = State.deserializeBattle(State.serializeBattle(battle)); c.log = c.log.slice(); c.send = () => {}; c.sentLogPos = c.log.length; return c; } // own log: the copy must never write into the real battle's
export { Dex };
