// Damage calculator for the battle screen's move tooltips and Claudio: Smogon's damage calc (@smogon/calc) in the browser.
import { calculate, Generations, Pokemon, Move, Field } from '@smogon/calc';

const gen = Generations.get(9);

// att / def: { species, opts } where opts are @smogon/calc Pokémon options (level, ability, item, nature, evs,
// ivs, boosts, status, teraType, overrides: { types }, curHP). moveOpts: extra @smogon/calc Move options
// (isStellarFirstUse). Returns { min, max, hp } in HP points, or null when the calc doesn't know something.
// Checked against the battle simulator itself: app/tests/battle-math.js.
export function damage(att, def, move, field, moveOpts) {
	try {
		const a = make(att), d = make(def);
		// Frustration: our Pokémon always have full friendship, so it has its minimum power (the calc assumes 102)
		const fr = String(move).toLowerCase().replace(/[^a-z]/g, '') === 'frustration' ? { overrides: { basePower: 1 } } : {};
		const m = new Move(gen, move, { ability: a.ability, item: a.item, species: a.name, ...fr, ...(moveOpts || {}) });
		if (!m.bp && m.category === 'Status') return null;
		const r = calculate(gen, a, d, m, new Field(field || {}));
		const [min, max] = r.range();
		return { min, max, hp: d.maxHP(), cur: d.curHP() };
	} catch (e) {
		return null;
	}
}
// Fusion types replace the species' types completely. @smogon/calc merges `overrides` into the species data index by
// index (and again on every internal clone), so a one-type fusion on a two-type body would keep the body's second
// type: this keeps the exact types through clones.
class Typed extends Pokemon {
	clone() { const c = super.clone(); return fix(Object.setPrototypeOf(c, Typed.prototype), this.types); }
}
const fix = (p, types) => { p.types = types.slice(0, 2); p.species = { ...p.species, types: p.types }; return p; };
function make({ species, opts }) {
	const o = opts || {};
	const types = o.overrides && o.overrides.types && o.overrides.types.length ? o.overrides.types : null;
	return types ? fix(new Typed(gen, species, o), types) : new Pokemon(gen, species, o);
}
export const knows = species => { try { return !!gen.species.get(species.toLowerCase().replace(/[^a-z0-9]/g, '')); } catch { return false; } };
