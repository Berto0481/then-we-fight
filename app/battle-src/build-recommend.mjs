// Builds public/data/recommend.json for the team builder's "Recommend" buttons:
//   - move details the recommender needs (priority, spread, setup boosts, hazards, pivots, recovery…)
//   - Smogon's competitive sets (from https://github.com/pkmn/smogon), compacted
//   - which Pokémon aren't fully evolved (for Eviolite)
// Run: npm install && node build-recommend.mjs   (needs internet for the Smogon sets)
import { Dex } from '@pkmn/sim';
import fs from 'fs';

const PUB = new URL('../public/data/', import.meta.url);
const read = f => JSON.parse(fs.readFileSync(new URL(f, PUB)));
const dex = Dex.forGen(9);

// ---- moves
const meta = {};
for (const m0 of read('moves.json')) {
	const m = dex.moves.get(m0.n);
	if (!m.exists) continue;
	let t = '';
	const selfBoost = m.category === 'Status' && m.boosts && ['self', 'adjacentAllyOrSelf', 'allies'].includes(m.target) ? m.boosts : null;
	const b = selfBoost || (m.selfBoost && m.selfBoost.boosts) || null;
	if (m.category === 'Status' && m.flags.heal && m.target === 'self') t += 'H';
	if (m.drain) t += 'D';
	if (m.sideCondition && ['spikes', 'stealthrock', 'toxicspikes', 'stickyweb'].includes(m.id)) t += 'K';
	if (['rapidspin', 'defog', 'mortalspin', 'tidyup', 'courtchange'].includes(m.id)) t += 'C';
	if (m.selfSwitch) t += 'V';
	if (m.stallingMove) t += 'T';
	if (m.category === 'Status' && (m.status || m.volatileStatus === 'confusion' || m.id === 'yawn')) t += 'W';
	if (['reflect', 'lightscreen', 'auroraveil'].includes(m.id)) t += 'L';
	if (m.weather) t += 'E';
	if (m.terrain) t += 'R';
	if (m.id === 'trickroom') t += 'Q';
	if (m.id === 'tailwind') t += 'A';
	if (m.id === 'fakeout') t += 'F';
	if (m.self && m.self.volatileStatus === 'mustrecharge') t += 'G';
	if (m.flags.charge) t += 'J';
	if (m.selfdestruct) t += 'O';
	if (m.self && m.self.boosts && Object.values(m.self.boosts).some(v => v < 0)) t += 'N';
	if (m.overrideOffensiveStat === 'def') t += 'U';
	if (m.overrideOffensivePokemon === 'target') t += 'Y';
	if (m.damage === 'level') t += 'Z';
	if (m.ohko) t += 'I';
	if (m.basePowerCallback && !m.multihit) t += 'B';
	if (m.flags.contact) t += 'c';
	if (m.flags.sound) t += 's';
	if (m.secondaries || m.secondary) t += 'e';
	if (m.recoil || m.hasCrashDamage) t += 'r';
	if (m.willCrit) t += 'k';
	if (['spore', 'sleeppowder', 'hypnosis', 'lovelykiss', 'darkvoid', 'sing', 'grasswhistle', 'yawn'].includes(m.id)) t += 'S';
	if (m.id === 'knockoff' || m.id === 'uturn' || m.id === 'voltswitch' || m.id === 'flipturn') t += 'u'; // generally useful
	const o = {};
	if (t) o.t = t;
	if (m.priority) o.p = m.priority;
	if (['allAdjacentFoes', 'allAdjacent'].includes(m.target)) o.sp = m.target === 'allAdjacent' ? 2 : 1;
	if (b) o.b = b;
	if (m.multihit) o.mh = Array.isArray(m.multihit) ? m.multihit : [m.multihit, m.multihit];
	if (m.status && m.category === 'Status') o.st = m.status;
	if (Object.keys(o).length) meta[m0.n] = o;
}

// ---- Smogon sets
const FILES = ['gen9', 'gen9nationaldex', 'gen9nationaldexubers', 'gen9nationaldexdoubles', 'gen8', 'gen7'];
const pick = x => (Array.isArray(x) ? x : x == null ? [] : [x]);
const sets = {};
for (const f of FILES) {
	const res = await fetch(`https://raw.githubusercontent.com/pkmn/smogon/main/data/sets/${f}.json`);
	if (!res.ok) throw new Error(`${f}: HTTP ${res.status}`);
	const data = await res.json();
	for (const [species, formats] of Object.entries(data)) {
		// older generations only fill gaps (Pokémon or Megas that Gen 9 sets don't have)
		if (/^gen[78]$/.test(f) && sets[species] && sets[species].some(s => s.g === 9)) continue;
		for (const [format, named] of Object.entries(formats)) {
			for (const [name, s] of Object.entries(named)) {
				if (!s.moves || s.moves.length < 2) continue;
				const out = {
					g: Number(f[3]),
					f: (f.includes('doubles') || /doubles|vgc|2v2|battlestadiumdoubles/.test(format)) ? 'D' : 'S',
					k: format, n: name,
					m: s.moves.map(pick),
				};
				if (s.ability) out.a = pick(s.ability);
				if (s.item) out.i = pick(s.item);
				if (s.nature) out.na = pick(s.nature);
				if (s.evs) out.e = Array.isArray(s.evs) ? s.evs[0] : s.evs;
				if (s.ivs) out.iv = Array.isArray(s.ivs) ? s.ivs[0] : s.ivs;
				if (s.teratypes) out.t = pick(s.teratypes);
				(sets[species] = sets[species] || []).push(out);
			}
		}
	}
}

// keep the most useful few per Pokémon: newest generation, main tiers first
const TIER = ['ou', 'ubers', 'uu', 'doublesou', 'vgc', 'nationaldex', 'ru', 'nu', 'pu', 'zu', 'lc', 'nfe', 'monotype', 'anythinggoes', '1v1'];
const rank = s => (9 - s.g) * 100 + (TIER.findIndex(t => s.k.startsWith(t)) + 1 || 50);
for (const [sp, list] of Object.entries(sets)) {
	const seen = new Set();
	sets[sp] = list.sort((a, b) => rank(a) - rank(b)).filter(s => {
		const key = s.f + s.m.map(o => o[0]).sort().join();
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	}).filter((s, i, arr) => arr.slice(0, i).filter(x => x.f === s.f).length < 5);
}

// ---- not fully evolved
const nfe = read('pokemon.json').filter(p => p.e && p.e.length).map(p => p.n);

fs.writeFileSync(new URL('recommend.json', PUB), JSON.stringify({ meta, sets, nfe }));
console.log(`${Object.keys(meta).length} move details, sets for ${Object.keys(sets).length} Pokémon, ${nfe.length} not fully evolved`);
