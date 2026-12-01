// Fusion Battles — custom formats for a private server.
// Every Pokémon and every form is allowed, any ability, any move, and each
// player can give any Pokémon custom types and base stats with the /fusion
// chat command (see server/chat-plugins/fusions.ts). Fusions are stored in
// config/fusions.json and read fresh at the start of every battle, so you
// can change them between battles without restarting the server.

import { FS } from '../lib/fs';

type StatTable = { hp: number, atk: number, def: number, spa: number, spd: number, spe: number };
interface FusionEntry { types?: string[]; baseStats?: StatTable; note?: string }
type FusionFile = { [userid: string]: { [speciesid: string]: FusionEntry } };

function toID(text: any): string {
	return `${text || ''}`.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function loadFusions(): FusionFile {
	try {
		const raw = FS('config/fusions.json').readIfExistsSync();
		return raw ? JSON.parse(raw) : {};
	} catch {
		return {};
	}
}

// Shared battle logic for both singles and doubles.
const fusionHandlers: Partial<import('../sim/dex-formats').FormatData> = {
	onBegin() {
		this.add('rule', 'Fusion Mod: Pokémon use the types and base stats their trainer set with /fusion');
		const data: FusionFile = (this as any).fusionData || ((this as any).fusionData = loadFusions());
		for (const side of this.sides) {
			const mine = data[toID(side.name)] || {};
			for (const pokemon of side.pokemon) {
				const entry = mine[toID(pokemon.baseSpecies.name)];
				if (!entry) continue;
				const s = pokemon.species.baseStats;
				this.add('message', `${side.name}'s ${pokemon.set.name || pokemon.species.name} is fused: ` +
					`${pokemon.species.types.join('/')} — ${s.hp}/${s.atk}/${s.def}/${s.spa}/${s.spd}/${s.spe}` +
					`${entry.note ? ` (${entry.note})` : ''}`);
			}
		}
	},
	onModifySpeciesPriority: 3,
	onModifySpecies(species, target, source, effect) {
		if (!target) return; // chat commands like /dt
		if (effect && ['imposter', 'transform'].includes(effect.id)) return;
		const data: FusionFile = (this as any).fusionData || ((this as any).fusionData = loadFusions());
		const mine = data[toID(target.side.name)];
		if (!mine) return;
		const entry = mine[toID(species.name)];
		if (!entry) return;
		const newSpecies = this.dex.deepClone(species);
		if (entry.types?.length) newSpecies.types = entry.types.slice(0, 2);
		if (entry.baseStats) {
			newSpecies.baseStats = { ...entry.baseStats };
			newSpecies.bst = Object.values(entry.baseStats).reduce((a: number, b: number) => a + b, 0);
		}
		return newSpecies;
	},
	onSwitchIn(pokemon) {
		const shown = pokemon.illusion || pokemon;
		const types = shown.getTypes(true).join('/');
		if (types === this.dex.species.get(shown.species.name).types.join('/')) return;
		this.add('-start', pokemon, 'typechange', types, '[silent]');
	},
	onAfterMega(pokemon) {
		const types = pokemon.getTypes(true).join('/');
		if (types === this.dex.species.get(pokemon.species.name).types.join('/')) return;
		this.add('-start', pokemon, 'typechange', types, '[silent]');
	},
};

const anythingGoes = [
	'Team Preview', 'Cancel Mod', 'Max Team Size = 24', 'Max Move Count = 24', 'Max Level = 9999', 'Default Level = 100',
];

export const Formats: import('../sim/dex-formats').FormatList = [
	{
		section: "Fusion Battles",
		column: 1,
	},
	{
		// The name matters: "National Dex" + "Hackmons" makes the official
		// teambuilder show every Pokémon, every ability and every move.
		name: "[Gen 9] National Dex Hackmons Fusions",
		desc: `Every Pok&eacute;mon and form, any ability, any move. Use <code>/fusion</code> to give Pok&eacute;mon custom types and base stats.`,
		mod: 'gen9',
		ruleset: anythingGoes,
		...fusionHandlers,
	},
	{
		name: "[Gen 9] National Dex Hackmons Fusions Doubles",
		desc: `Doubles version. Use <code>/fusion</code> to give Pok&eacute;mon custom types and base stats.`,
		mod: 'gen9',
		gameType: 'doubles',
		ruleset: anythingGoes,
		...fusionHandlers,
	},
];
