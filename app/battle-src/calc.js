// Damage calculator for the battle screen's move tooltips: Smogon's damage calc (@smogon/calc) in the browser.
import { calculate, Generations, Pokemon, Move, Field } from '@smogon/calc';

const gen = Generations.get(9);

// att / def: { species, opts } where opts are @smogon/calc Pokémon options (level, ability, item, nature, evs,
// ivs, boosts, status, teraType, overrides: { types }, curHP). Returns { min, max, hp } in HP points, or null
// when the calc doesn't know something (a Pokémon or move it has no data for).
export function damage(att, def, move, field) {
	try {
		const a = new Pokemon(gen, att.species, att.opts || {});
		const d = new Pokemon(gen, def.species, def.opts || {});
		const m = new Move(gen, move, { ability: a.ability, item: a.item, species: a.name });
		if (!m.bp && m.category === 'Status') return null;
		const r = calculate(gen, a, d, m, new Field(field || {}));
		const [min, max] = r.range();
		return { min, max, hp: d.maxHP(), cur: d.curHP() };
	} catch (e) {
		return null;
	}
}
export const knows = species => { try { return !!gen.species.get(species.toLowerCase().replace(/[^a-z0-9]/g, '')); } catch { return false; } };
