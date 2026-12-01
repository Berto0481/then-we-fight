/**
 * Fusions chat plugin — lets each player give any Pokémon custom types and
 * base stats, on the spot, for the "National Dex Hackmons Fusions" formats.
 *
 *   /fusion Gyarados, Dragon/Fire, 95/125/79/60/100/81
 *   /fusion Gyarados, Charizard, atk:Garchomp spe:Dragapult
 *   /fusion list | /fusion clear Gyarados | /fusion clear all | /fusion show USER
 *
 * Saved per player in config/fusions.json; battles read it when they start.
 */

import { FS, Utils } from '../../lib';

type StatID6 = 'hp' | 'atk' | 'def' | 'spa' | 'spd' | 'spe';
type StatTable = { [k in StatID6]: number };
interface FusionEntry { types?: string[]; baseStats?: StatTable; note?: string }
type FusionFile = { [userid: string]: { [speciesid: string]: FusionEntry } };

const FILE = 'config/fusions.json';
const STATS: StatID6[] = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const STAT_ALIASES: { [k: string]: StatID6 } = {
	hp: 'hp', atk: 'atk', attack: 'atk', def: 'def', defense: 'def', defence: 'def',
	spa: 'spa', spatk: 'spa', specialattack: 'spa', spd: 'spd', spdef: 'spd', specialdefense: 'spd',
	spe: 'spe', speed: 'spe', spec: 'spa',
};

function load(): FusionFile {
	try {
		const raw = FS(FILE).readIfExistsSync();
		return raw ? JSON.parse(raw) : {};
	} catch {
		return {};
	}
}
function save(data: FusionFile) {
	FS(FILE).writeSync(JSON.stringify(data, null, '\t'));
}

const dex = () => Dex.mod('gen9');

function getSpecies(name: string) {
	const species = dex().species.get(name.trim());
	return species.exists ? species : null;
}

function parseTypes(text: string): { types: string[], note?: string } | string {
	text = text.trim();
	if (!text || toID(text) === 'same' || toID(text) === 'keep') return { types: [] };
	// a Pokémon name (can contain spaces, like "Iron Valiant") copies its types
	const whole = getSpecies(text);
	const isTypeName = dex().types.get(text).exists;
	if (whole && !isTypeName) return { types: [...whole.types], note: `types from ${whole.name}` };
	const parts = text.split(/[/+&,]|\s+and\s+|\s+/i).map(p => p.trim()).filter(Boolean);
	const types: string[] = [];
	for (const part of parts) {
		const type = dex().types.get(part);
		if (type.exists && type.name !== 'Stellar' && type.name !== '???') {
			types.push(type.name);
			continue;
		}
		if (parts.length === 1) {
			const donor = getSpecies(part);
			if (donor) return { types: [...donor.types], note: `types from ${donor.name}` };
		}
		return `"${part}" isn't a type or a Pokémon.`;
	}
	if (types.length > 2) return `A Pokémon can have at most 2 types.`;
	if (types.length === 2 && types[0] === types[1]) types.pop();
	return { types };
}

function parseStats(text: string, base: StatTable): { stats: StatTable | null, note?: string } | string {
	text = text.trim();
	if (!text || toID(text) === 'same' || toID(text) === 'keep') return { stats: null };
	// 6 plain numbers: 95/125/79/60/100/81
	const nums = text.split(/[/\s]+/).filter(Boolean);
	if (nums.length === 6 && nums.every(n => /^\d+$/.test(n))) {
		const stats = {} as StatTable;
		STATS.forEach((s, i) => { stats[s] = parseInt(nums[i]); });
		for (const s of STATS) {
			if (stats[s] < 1 || stats[s] > 999) return `Base stats must be between 1 and 999.`;
		}
		return { stats };
	}
	// a single Pokémon name: take all of its stats
	if (!text.includes(':') && !text.includes('=')) {
		const donor = getSpecies(text);
		if (donor) return { stats: { ...donor.baseStats }, note: `stats from ${donor.name}` };
		return `Stats should be 6 numbers (like 95/125/79/60/100/81), a Pokémon name, or picks like "atk:Garchomp spe:150".`;
	}
	// picks: atk:Garchomp spe:150 hp=Blissey
	const stats = { ...base };
	const notes: string[] = [];
	const statWord = Object.keys(STAT_ALIASES).join('|');
	const re = new RegExp(`(\\w+)\\s*[:=]\\s*(.+?)(?=[\\s,]+(?:${statWord})\\s*[:=]|$)`, 'gi');
	const leftover = text.replace(re, '').replace(/[\s,]+/g, '');
	if (leftover) return `Couldn't read "${leftover}". Use picks like atk:Garchomp or spe:150.`;
	for (const match of text.matchAll(re)) {
		const stat = STAT_ALIASES[toID(match[1])];
		const value = match[2].replace(/,\s*$/, '').trim();
		if (!stat || !value) return `Couldn't read "${match[0].trim()}". Use picks like atk:Garchomp or spe:150.`;
		if (/^\d+$/.test(value)) {
			const n = parseInt(value);
			if (n < 1 || n > 999) return `Base stats must be between 1 and 999.`;
			stats[stat] = n;
		} else {
			const donor = getSpecies(value);
			if (!donor) return `"${value}" isn't a Pokémon.`;
			stats[stat] = donor.baseStats[stat];
			notes.push(`${stat.toUpperCase()} from ${donor.name}`);
		}
	}
	return { stats, note: notes.join(', ') || undefined };
}

function describe(speciesName: string, e: FusionEntry, base: Species) {
	const types = e.types?.length ? e.types : base.types;
	const s = e.baseStats || base.baseStats;
	const bst = STATS.reduce((a, k) => a + s[k], 0);
	return `<strong>${Utils.escapeHTML(speciesName)}</strong>: ${types.join('/')} — ` +
		`${s.hp} HP / ${s.atk} Atk / ${s.def} Def / ${s.spa} SpA / ${s.spd} SpD / ${s.spe} Spe (BST ${bst})` +
		(e.note ? ` <small>(${Utils.escapeHTML(e.note)})</small>` : '');
}

function listFor(userid: string, title: string) {
	const mine = load()[userid] || {};
	const keys = Object.keys(mine);
	if (!keys.length) return `${title}: no fusions set.`;
	return `${title}:<br />` + keys.map(id => {
		const species = dex().species.get(id);
		return describe(species.name, mine[id], species);
	}).join('<br />');
}

export const commands: Chat.ChatCommands = {
	fuse: 'fusion',
	fusion(target, room, user) {
		target = target.trim();
		if (!target || toID(target) === 'help') return this.parse('/help fusion');
		if (!user.named) {
			return this.errorReply('Choose a username first (click "Choose name" at the top right). Fusions are saved under your name.');
		}
		const [first, ...restParts] = target.split(',');
		const cmd = toID(first);

		if (cmd === 'list' && !restParts.length) {
			return this.sendReplyBox(listFor(user.id, 'Your fusions'));
		}
		if (cmd.startsWith('show') || cmd.startsWith('view')) {
			const who = toID(first.replace(/^\s*(show|view)/i, '') || restParts[0]);
			if (!who) return this.errorReply('Usage: /fusion show USERNAME');
			return this.sendReplyBox(listFor(who, `${Utils.escapeHTML(who)}'s fusions`));
		}
		if (cmd.startsWith('clear') || cmd.startsWith('reset') || cmd.startsWith('remove')) {
			const what = (first.replace(/^\s*(clear|reset|remove)/i, '') || restParts[0] || '').trim();
			const data = load();
			if (!what || toID(what) === 'all') {
				delete data[user.id];
				save(data);
				return this.sendReply('All your fusions were cleared.');
			}
			const species = getSpecies(what);
			if (!species || !data[user.id]?.[species.id]) return this.errorReply(`You have no fusion for "${what}".`);
			delete data[user.id][species.id];
			save(data);
			return this.sendReply(`${species.name} is back to normal.`);
		}

		// Define a fusion: /fusion Pokemon, types, stats
		const species = getSpecies(first);
		if (!species) return this.errorReply(`"${first.trim()}" isn't a Pokémon. Forms use a dash, like Charizard-Mega-X or Rotom-Wash.`);
		const typesText = restParts[0] || '';
		const statsText = restParts.slice(1).join(',');
		const typesResult = parseTypes(typesText);
		if (typeof typesResult === 'string') return this.errorReply(typesResult);
		const statsResult = parseStats(statsText, { ...species.baseStats });
		if (typeof statsResult === 'string') return this.errorReply(statsResult);
		if (!typesResult.types.length && !statsResult.stats) {
			return this.errorReply('Give new types, new stats, or both. Example: /fusion Gyarados, Dragon/Fire, 95/125/79/60/100/81');
		}

		const entry: FusionEntry = {};
		if (typesResult.types.length) entry.types = typesResult.types;
		if (statsResult.stats) entry.baseStats = statsResult.stats;
		const note = [typesResult.note, statsResult.note].filter(Boolean).join('; ');
		if (note) entry.note = note;

		const data = load();
		if (!data[user.id]) data[user.id] = {};
		data[user.id][species.id] = entry;
		save(data);
		this.sendReplyBox(`Fusion saved for your next battle.<br />${describe(species.name, entry, species)}`);
		if (room && room.type === 'chat') {
			// let the room see it too, so your opponent knows what they're facing
			room.add(`|c|~|/raw ${Utils.escapeHTML(user.name)} fused ${describe(species.name, entry, species)}`).update();
		}
	},
	fusionhelp: [
		`/fusion Pokémon, types, stats — give that Pokémon new types and/or base stats in your next Fusion battle.`,
		`Types: "Dragon/Fire", one type, a Pokémon name to copy its types, or "same" to keep them.`,
		`Stats: 6 numbers (HP/Atk/Def/SpA/SpD/Spe), a Pokémon name to copy all its stats, picks like "atk:Garchomp spe:150 hp:Blissey" (the rest stay), or "same".`,
		`Examples: /fusion Gyarados, Dragon/Fire, 95/125/79/60/100/81 · /fusion Gyarados, Charizard, atk:Garchomp spe:Dragapult · /fusion Gyarados, same, Mewtwo`,
		`/fusion list — your fusions · /fusion show USER — someone else's · /fusion clear Pokémon · /fusion clear all`,
		`Forms count separately: a fusion on Charizard doesn't change Charizard-Mega-X. Fuse the form you'll be battling as.`,
	],
};
