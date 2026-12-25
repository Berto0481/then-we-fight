// Team audit, part 2: looks over whole teams from team-audit.js. Game 1's six (✨ Recommend 6's pick) and, as in the
// real Bo3, every "one of those six gets banned, the 7th comes in" team. It flags team problems: shared weaknesses,
// attacking types nobody resists, opposing Pokémon nobody answers, missing or doubled roles, game plans that don't work.
// It uses the battle engine's own type chart and move data (not ✨ Recommend's), so it doesn't grade Recommend with
// Recommend's own ideas.
//   node tools/team-check.js teams.jsonl[.gz] ... [--json] [--ex N]
'use strict';
const fs = require('fs'), zlib = require('zlib');
process.env.LIBONLY = '1';
const L = require('./rec-eval.js');
const D = L.ctx.DraftBattleEngine.Dex;
const id = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const TYPES = ['Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison', 'Ground', 'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy'];
const files = process.argv.slice(2).filter(f => !f.startsWith('--') && !/^\d+$/.test(f));
const EXN = +(process.argv[process.argv.indexOf('--ex') + 1]) || 3;
const teams = [];
for (const f of files) { const t = f.endsWith('.gz') ? zlib.gunzipSync(fs.readFileSync(f)).toString() : fs.readFileSync(f, 'utf8'); for (const l of t.split('\n')) if (l.trim()) teams.push(JSON.parse(l)); }

const IMMUNE_AB = { levitate: 'Ground', eartheater: 'Ground', flashfire: 'Fire', wellbakedbody: 'Fire', waterabsorb: 'Water', stormdrain: 'Water', dryskin: 'Water', voltabsorb: 'Electric', lightningrod: 'Electric', motordrive: 'Electric', sapsipper: 'Grass', purifyingsalt: 'Ghost' };
function eff(atk, types, ab, item) { // type effectiveness on a defender, with ability/item immunities
	const a = id(ab);
	if (IMMUNE_AB[a] === atk || (atk === 'Ground' && id(item) === 'airballoon')) return 0;
	if (!D.getImmunity(atk, types)) return 0;
	let m = Math.pow(2, D.getEffectiveness(atk, types));
	if (a === 'thickfat' && (atk === 'Fire' || atk === 'Ice')) m /= 2;
	if (a === 'heatproof' && atk === 'Fire') m /= 2;
	if (a === 'waterbubble' && atk === 'Fire') m /= 2;
	if (['filter', 'solidrock', 'prismarmor'].includes(a) && m > 1) m *= 0.75;
	if (a === 'wonderguard' && m <= 1) return 0;
	return m;
}
const HAZ = new Set(['stealthrock', 'spikes', 'toxicspikes', 'stickyweb', 'stoneaxe', 'ceaselessedge']);
const REMOVE = new Set(['defog', 'rapidspin', 'mortalspin', 'tidyup', 'courtchange']);
const PIVOT = new Set(['uturn', 'voltswitch', 'flipturn', 'partingshot', 'teleport', 'shedtail', 'chillyreception', 'batonpass']);
const SPEEDCTL = new Set(['thunderwave', 'icywind', 'electroweb', 'trickroom', 'tailwind', 'stickyweb', 'glare', 'nuzzle', 'bulldoze', 'rocktomb', 'lowsweep']);
const ANTISETUP = new Set(['haze', 'clearsmog', 'whirlwind', 'roar', 'dragontail', 'circlethrow', 'encore', 'perishsong', 'yawn', 'taunt', 'spectralthief']);
const SETUP = new Set(['swordsdance', 'dragondance', 'nastyplot', 'calmmind', 'quiverdance', 'bulkup', 'shellsmash', 'shiftgear', 'coil', 'victorydance', 'tailglow', 'geomancy', 'bellydrum', 'agility', 'rockpolish', 'curse', 'irondefense', 'cosmicpower', 'filletaway', 'tidyup', 'clangoroussoul', 'noretreat', 'growth', 'workup', 'honeclaws', 'autotomize']);
const WEATHER_SET = { drought: 'sun', desolateland: 'sun', orichalcumpulse: 'sun', drizzle: 'rain', primordialsea: 'rain', sandstream: 'sand', sandspit: 'sand', snowwarning: 'snow' };
const WEATHER_MOVE = { sunnyday: 'sun', raindance: 'rain', sandstorm: 'sand', snowscape: 'snow', chillyreception: 'snow' };
const WEATHER_USE = { chlorophyll: 'sun', solarpower: 'sun', protosynthesis: 'sun', flowergift: 'sun', harvest: 'sun', swiftswim: 'rain', raindish: 'rain', hydration: 'rain', sandrush: 'sand', sandforce: 'sand', sandveil: 'sand', slushrush: 'snow', icebody: 'snow', snowcloak: 'snow', iceface: 'snow' };
function mon(s) { // what the checker needs to know about one set
	const ms = s.moves.map(n => D.moves.get(n)).filter(m => m.exists), ids = ms.map(m => m.id);
	const ab = id(s.ability), types = s.types;
	const atks = ms.filter(m => m.category !== 'Status' && (m.basePower > 0 || ['seismictoss', 'nightshade', 'superfang', 'finalgambit', 'counter', 'mirrorcoat', 'ruination'].includes(m.id)));
	const atkType = m => { let t = m.type; if (m.id === 'terablast') t = s.teraType || t; if (t === 'Normal' && { pixilate: 'Fairy', aerilate: 'Flying', refrigerate: 'Ice', galvanize: 'Electric', dragonize: 'Dragon' }[ab]) t = { pixilate: 'Fairy', aerilate: 'Flying', refrigerate: 'Ice', galvanize: 'Electric', dragonize: 'Dragon' }[ab]; if (ab === 'normalize') t = 'Normal'; return t; };
	const st = s.st || [80, 80, 80, 80, 80, 80];
	const spe = st[5];
	return {
		n: s.species, types, ab, item: id(s.item), ids, st, spe,
		atkTypes: [...new Set(atks.filter(m => !['seismictoss', 'nightshade', 'superfang', 'finalgambit', 'counter', 'mirrorcoat', 'ruination'].includes(m.id)).map(atkType))],
		phys: atks.some(m => m.category === 'Physical'), spec: atks.some(m => m.category === 'Special'),
		hazard: ids.some(x => HAZ.has(x)), rocks: ids.includes('stealthrock'), removal: ids.some(x => REMOVE.has(x)) || ab === 'magicbounce',
		pivot: ids.some(x => PIVOT.has(x)) || id(s.item) === 'ejectbutton' || ab === 'regenerator',
		speed: id(s.item) === 'choicescarf' || ms.some(m => m.priority > 0 && m.category !== 'Status' && m.basePower > 0) || ids.some(x => SPEEDCTL.has(x)) || ['speedboost', 'galewings', 'prankster', 'quickdraw'].includes(ab) || (WEATHER_USE[ab] && ['swiftswim', 'chlorophyll', 'sandrush', 'slushrush'].includes(ab)),
		antiSetup: ids.some(x => ANTISETUP.has(x)) || ab === 'unaware' || ids.includes('haze'),
		setup: ids.some(x => SETUP.has(x)), trickRoom: ids.includes('trickroom'),
		weatherSet: WEATHER_SET[ab] || ids.map(x => WEATHER_MOVE[x]).find(Boolean) || null,
		weatherUse: WEATHER_USE[ab] || null,
		srWeak: !(['magicguard'].includes(ab) || id(s.item) === 'heavydutyboots') && eff('Rock', types, '', '') >= 2,
		boots: id(s.item) === 'heavydutyboots',
		recovery: ms.some(m => m.flags && m.flags.heal && m.category === 'Status') || ab === 'regenerator',
		def: t => eff(t, types, s.ability, s.item),
	};
}
// ---- the checks on one group of six (and the opponent's visible team)
function check(G, opp) {
	const P = [];
	const add = (k, note) => P.push([k, note || G.map(x => x.n).join(', ')]);
	// defense: weaknesses shared by several, types nobody resists
	for (const t of TYPES) {
		const weak = G.filter(x => x.def(t) >= 2), res = G.filter(x => x.def(t) <= 0.5);
		if (weak.length >= 3 && res.length === 0) add(`3+ weak to ${t}-type attacks, nobody resists it`, `${t}: ${weak.map(x => x.n).join(', ')} weak`);
		else if (weak.length - res.length >= 3) add(`Weaknesses stacked (3 more weak than resist one type)`, `${t}: ${weak.length} weak, ${res.length} resist`);
	}
	const unresisted = TYPES.filter(t => !G.some(x => x.def(t) <= 0.5));
	if (unresisted.length >= 3) add('3+ attacking types nobody on the team resists', unresisted.join(', '));
	// offense
	const noSE = TYPES.filter(t => !G.some(x => x.atkTypes.some(a => eff(a, [t], '', '') >= 2)));
	if (noSE.length >= 3) add('3+ single types nobody hits super effectively', noSE.join(', '));
	const unanswered = opp.filter(o => {
		const hit = G.some(x => x.atkTypes.some(a => eff(a, o.t.slice(0, 2), o.ab, '') >= 2));
		const wall = G.some(x => o.t.slice(0, 2).every(t => x.def(t) <= 0.5));
		return !hit && !wall;
	});
	if (unanswered.length) add('An opposing Pokémon with no answer at all (no super effective hit, nobody resists its types)', unanswered.map(o => o.n).join(', '));
	const notHit = opp.filter(o => !G.some(x => x.atkTypes.some(a => eff(a, o.t.slice(0, 2), o.ab, '') >= 2)));
	if (notHit.length >= 2) add('2+ opposing Pokémon nobody hits super effectively', notHit.map(o => o.n).join(', '));
	if (!G.some(x => x.phys) || !G.some(x => x.spec)) add('Only physical or only special attackers', G.some(x => x.phys) ? 'all physical' : 'all special');
	// roles
	if (!G.some(x => x.hazard)) add('No entry hazards', '');
	if (!G.some(x => x.speed)) add('No speed control (Scarf, priority, paralysis, Trick Room…)', '');
	if (!G.some(x => x.antiSetup) && opp.length) add('No answer to set-up moves (Haze, phazing, Encore, Unaware…)', '');
	if (!G.some(x => x.pivot)) add('No pivot (U-turn, Volt Switch, Regenerator…)', '');
	const srWeak = G.filter(x => x.srWeak);
	if (srWeak.length >= 2 && !G.some(x => x.removal)) add('2+ weak to Stealth Rock, no hazard removal', srWeak.map(x => x.n).join(', '));
	if (G.filter(x => x.rocks).length >= 2) add('Stealth Rock on 2+ Pokémon', G.filter(x => x.rocks).map(x => x.n).join(', '));
	if (G.filter(x => x.hazard).length >= 3) add('3+ hazard setters', G.filter(x => x.hazard).map(x => x.n).join(', '));
	if (G.filter(x => x.removal).length >= 3) add('3+ hazard removers', '');
	if (G.filter(x => x.recovery).length === 0 && G.filter(x => !x.setup).length >= 5) add('No recovery or Regenerator on a non-set-up team', '');
	if (G.filter(x => x.setup).length === 0) add('No set-up move or win condition booster on the team', '');
	// game plans
	const setters = new Set(G.map(x => x.weatherSet).filter(Boolean));
	for (const x of G) if (x.weatherUse && !setters.has(x.weatherUse)) { add('Weather ability with no weather on the team', `${x.n} (${x.ab})`); break; }
	for (const w of setters) if (!G.some(x => x.weatherUse === w) && !G.some(x => x.weatherSet !== w && x.atkTypes.some(a => (w === 'sun' && a === 'Fire') || (w === 'rain' && a === 'Water')))) add('Weather setter with nobody using its weather', w);
	if (G.some(x => x.trickRoom) && G.filter(x => x.spe >= 90).length >= 4) add('Trick Room on a mostly fast team', '');
	if (setters.size >= 2) add('Two different weathers on one team', [...setters].join(' + '));
	return P;
}
// ---- run
const stat = {}; let nTeams = 0, nBan = 0;
const bump = (scope, k, note, t) => { const key = scope + '|' + k; const o = stat[key] || (stat[key] = { scope, k, n: 0, byMode: {}, ex: [] }); o.n++; o.byMode[t.m] = (o.byMode[t.m] || 0) + 1; if (o.ex.length < EXN) o.ex.push(note); };
const perMode = {}, banHurt = { n: 0, sum: 0, worst: 0 };
const problemsOf = (G, opp) => { const seen = new Map(); for (const [k, note] of check(G, opp)) if (!seen.has(k)) seen.set(k, note); return seen; };
for (const T of teams) {
	nTeams++; perMode[T.m] = (perMode[T.m] || 0) + 1;
	const all = T.team.map(mon);
	const main = (T.main && T.main.length === 6 ? T.main : all.map((_, i) => i).slice(0, 6));
	const flex = all.map((_, i) => i).find(i => !main.includes(i));
	const base = problemsOf(main.map(i => all[i]), T.opp);
	for (const [k, note] of base) bump('main6', k, note, T);
	if (flex === undefined) continue;
	// each ban: the banned one out, the 7th in
	const newOnes = new Map(); let worst = 0;
	for (const b of main) {
		const G = main.filter(i => i !== b).concat(flex).map(i => all[i]);
		const P = problemsOf(G, T.opp);
		let extra = 0;
		for (const [k, note] of P) if (!base.has(k)) { extra++; if (!newOnes.has(k)) newOnes.set(k, `ban ${all[b].n} → ${all[flex].n} in: ${note}`); }
		worst = Math.max(worst, extra); banHurt.sum += extra; nBan++;
	}
	banHurt.n++; banHurt.worst += worst;
	for (const [k, note] of newOnes) bump('ban', k, note, T);
}
const list = Object.values(stat).sort((a, b) => b.n - a.n);
if (process.argv.includes('--json')) { console.log(JSON.stringify({ teams: nTeams, perMode, list, banAvg: banHurt.sum / Math.max(1, nBan), banWorst: banHurt.worst / Math.max(1, banHurt.n) })); process.exit(0); }
console.log(`${nTeams} teams (${Object.entries(perMode).map(([m, n]) => `${m} ${n}`).join(', ')})`);
const avgMain = list.filter(o => o.scope === 'main6').reduce((a, o) => a + o.n, 0) / nTeams;
console.log(`problems per game-1 team: ${avgMain.toFixed(2)} · new problems a ban adds: ${(banHurt.sum / Math.max(1, nBan)).toFixed(2)} on average, ${(banHurt.worst / Math.max(1, banHurt.n)).toFixed(2)} for the worst ban`);
for (const scope of ['main6', 'ban']) {
	console.log(`\n==== ${scope === 'main6' ? "Game 1's six (Recommend 6's pick)" : 'New problems when one of the six is banned and the 7th comes in (teams where at least one ban causes it)'}`);
	for (const o of list.filter(o => o.scope === scope)) console.log(`${(o.n / nTeams * 100).toFixed(1).padStart(5)}%  ${o.k}  (${Object.entries(o.byMode).map(([m, n]) => `${m} ${(n / perMode[m] * 100).toFixed(0)}%`).join(', ')})\n        ${o.ex.filter(Boolean).join('\n        ')}`);
}
