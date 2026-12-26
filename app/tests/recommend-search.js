// ✨ Recommend's search (recommend.js, "✨ Search"): candidate sets scored in 1v1 fights with the real damage calc,
// chosen as a team. Node, no browser: legal sets, the combos that make drafted abilities work, team roles, speed.
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
const PUB = path.join(__dirname, '../public/');
const J = f => JSON.parse(fs.readFileSync(PUB + 'data/' + f + '.json', 'utf8'));
const data = { pokemon: J('pokemon'), moves: J('moves'), items: J('items'), learnsets: J('learnsets'), recommend: J('recommend'), stones: J('stones') };
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) failures++; };
const ctx = { console, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, __d: data };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(PUB + 'battle/calc.js', 'utf8'), ctx);
vm.runInContext(fs.readFileSync(PUB + 'builder.js', 'utf8'), ctx);
if (fs.existsSync(PUB + 'data/library.json')) ctx.REC_LIB = JSON.parse(fs.readFileSync(PUB + 'data/library.json', 'utf8'));
vm.runInContext(fs.readFileSync(PUB + 'recommend.js', 'utf8'), ctx);
vm.runInContext(`BD = { moves: __d.moves, items: __d.items, learn: __d.learnsets, moveByName: new Map(__d.moves.map(m => [m.n.toLowerCase(), m])), itemByName: new Map(__d.items.map(i => [i.n.toLowerCase(), i])) };
	REC = { meta: __d.recommend.meta, sets: __d.recommend.sets, nfe: new Set(__d.recommend.nfe) };`, ctx);
const P = n => data.pokemon.find(x => x.n === n);
const mon = (n, ab) => ({ mon: P(n), final: P(n), ability: { n: ab || P(n).a[0], d: '' } });
const build = (team, opp, format = 'singles') => { ctx.__t = team; ctx.__o = opp; ctx.__f = format; return vm.runInContext(`(() => {
	S = { settings: { format: __f }, players: [{ team: __t }, { team: __o }] };
	BUILD = { seat: 0, team: __t, sets: __t.map(e => ({ item: '', moves: ['', '', '', ''], nature: 'Serious', level: 50, tera: e.final.t[0], evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }, ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 } })) };
	const t = Date.now(); const r = recommendTeam(); __t.forEach((e, i) => { if (r.sets[i]) BUILD.sets[i] = r.sets[i]; });
	return { ms: Date.now() - t, searched: !!r.searched, rows: __t.map((e, i) => ({ set: r.sets[i], why: r.why[i], probs: problems([i]) })) };
})()`, ctx); };
const learnable = (e, n) => vm.runInContext(`learnSet(__e).has(${JSON.stringify(n)})`, Object.assign(ctx, { __e: e }));

const foes = ['Dragapult', 'Garchomp', 'Ferrothorn', 'Kingambit', 'Iron Valiant', 'Toxapex'].map(n => mon(n));
const team = [mon('Serperior', 'Contrary'), mon('Clefable', 'Magic Guard'), mon('Breloom', 'Poison Heal'), mon('Conkeldurr', 'Guts'), mon('Gyarados', 'Moxie'), mon('Hawlucha', 'Unburden')];
const r = build(team, foes);
const by = n => r.rows[team.findIndex(e => e.final.n === n)];
ok(r.searched, 'the search runs when the damage calc and their team are there');
ok(vm.runInContext(`(() => { const W = recW(); return W.hc === 1 && W.teraFights === 1 && W.swMix > 0 && W.hcMs > 0 && W.turns === 16 && W.hcStarts > 0 && W.hcPasses > 0; })()`, ctx), 'the search settings are all there (tuning, Tera in fights, switch-ins, 16-turn fights)');
ok(r.ms < 9000, `fast enough (${r.ms} ms for a team of 6)`);
const items = r.rows.map(x => x.set.item).filter(Boolean);
ok(new Set(items).size === items.length, `one of each item (${items.join(', ')})`);
ok(r.rows.every((x, i) => x.set.moves.filter(Boolean).every(m => learnable(team[i], m))), 'every move is learnable');
ok(r.rows.every(x => Object.values(x.set.evs).reduce((a, b) => a + b, 0) <= 508 && Object.values(x.set.evs).every(v => v <= 252 && v % 4 === 0)), 'valid EVs');
ok(by('Clefable').set.item === 'Life Orb', `Magic Guard gets Life Orb (${by('Clefable').set.item})`);
ok(by('Breloom').set.item === 'Toxic Orb', `Poison Heal gets Toxic Orb (${by('Breloom').set.item})`);
ok(by('Conkeldurr').set.item === 'Flame Orb' || by('Conkeldurr').set.item === 'Toxic Orb', `Guts gets its Orb (${by('Conkeldurr').set.item}: ${by('Conkeldurr').set.moves.join(', ')})`);
ok(by('Serperior').set.moves.includes('Leaf Storm'), `Contrary uses Leaf Storm (${by('Serperior').set.moves.join(', ')})`);
ok(r.rows.every(x => /^Team role: /.test(x.why[0]) && / 1v1s against their team/.test(x.why[1])), `each set explains its role on the team and its 1v1s (${r.rows[0].why.slice(0, 2).join(' | ')})`);
for (const x of r.rows) {
	const s = x.set, atk = s.moves.map(n => data.moves.find(m => m.n === n)).filter(m => m && m.c !== 'Status');
	if (s.item === 'Choice Specs' && atk.some(m => m.c === 'Physical')) ok(false, `Choice Specs with a physical move: ${s.moves.join(', ')}`);
	if (s.item === 'Choice Band' && atk.some(m => m.c === 'Special')) ok(false, `Choice Band with a special move: ${s.moves.join(', ')}`);
}
ok(true, 'Choice items only with attacks they boost');
// Mega Stone Draft and Fusion Draft entries: slot rules hold and the fights use their real stats and types
const st = data.stones.find(s => s.n === 'Hawluchanite');
const tyr = P('Tyranitar'), hawl = P('Hawlucha');
const mega = { mon: tyr, final: { n: tyr.n, s: tyr.s, t: ['Rock', 'Flying'], st: tyr.st.map((v, i) => Math.min(255, v + st.d[i])) }, ability: { n: 'Sand Stream', d: '' },
	mega: { stone: st.n, mega: st.mega, from: st.b, d: st.d, types: ['Rock', 'Flying'], donors: [{ n: tyr.n, s: tyr.s, t: tyr.t }, { n: hawl.n, s: hawl.s, t: hawl.t }] } };
const gar = P('Garchomp'), azu = P('Azumarill'), cle = P('Clefable');
const fus = { mon: gar, final: { ...gar, t: ['Water', 'Fairy'] }, ability: { n: 'Huge Power', d: '' }, fusion: { body: gar.n, type: azu.n, ab: azu.n, donors: [gar, azu, cle] } };
const r2 = build([mega, fus, mon('Corviknight'), mon('Rotom-Wash'), mon('Weavile'), mon('Toxapex')], foes);
ok(r2.searched && r2.rows.slice(0, 2).every(x => !x.probs.some(p => /isn't|needs a/.test(p))), `Mega Stone and Fusion sets follow their slot rules (${r2.rows.slice(0, 2).map(x => x.set.moves.join('/') + (x.probs.length ? ': ' + x.probs.join('; ') : '')).join(' | ')})`);
// without their team (or without the calc) the rules alone still build
const r3 = build(team, []);
ok(!r3.searched && r3.rows.every(x => x.set.moves.filter(Boolean).length >= 1), 'no visible foes: the rules alone build the sets');
if (ctx.REC_LIB) ok(r3.rows.some(x => x.why.some(w => /^Proven set: won/.test(w))) && !r.rows.some(x => x.why.some(w => /^Proven set: won/.test(w))), `no visible foes: the proven-sets library replaces the rules' sets (${r3.rows.map(x => x.why[0]).slice(0, 2).join(' | ')}); with foes the search decides`);
// hidden picks: the team builder still runs, against stand-ins from the mode's pool (nothing about their team)
vm.runInContext(`DATA = { allMons: __d.pokemon }`, ctx);
const rb = build(team, []);
const rbWhy = rb.rows.flatMap(x => x.why || []);
ok(rb.searched, `hidden picks: the team builder runs against stand-ins (${rb.ms} ms)`);
ok(rbWhy.some(w => /strong Pokémon from this mode \(their team is hidden\)/.test(w)), 'hidden picks: the reasons say the fights were against stand-ins');
ok(!rbWhy.some(w => /answer to|into a win/.test(w)), 'hidden picks: no stand-in is named as if it were on their team');
ok(rb.rows.every(x => x.set.moves.filter(Boolean).length >= 1 && !x.probs.length), `hidden picks: legal sets (${rb.rows.map(x => x.probs.join(',')).filter(Boolean).join(' | ')})`);
const blindNames = vm.runInContext(`(() => { S = { settings: { mode: 'legendary' }, players: [{ team: [] }, { team: [] }] }; BUILD = { seat: 0, team: [] }; return blindFoes(9).map(e => e.final.n + ':' + e.final.tag); })()`, ctx);
ok(blindNames.length === 9 && blindNames.every(x => /:[^:]*[LM]/.test(x)), `hidden picks: stand-ins come from the mode's pool (Legendary Draft: ${blindNames.join(', ')})`);
vm.runInContext(`DATA = undefined`, ctx);
// Doubles: the team builder judges pairs (speed control, Fake Out, Protect, spread moves), not hazards
const dTeam = [mon('Incineroar', 'Intimidate'), mon('Amoonguss', 'Regenerator'), mon('Garchomp', 'Rough Skin'), mon('Tornadus', 'Prankster'), mon('Gholdengo', 'Good as Gold'), mon('Rillaboom', 'Grassy Surge')];
const dFoes = ['Flutter Mane', 'Urshifu-Rapid-Strike', 'Iron Hands', 'Chi-Yu', 'Ogerpon-Hearthflame', 'Farigiraf'].map(n => mon(n));
ctx.__recW = { tbD: 1 }; // the Doubles team score (off by default for now)
const rd = build(dTeam, dFoes, 'doubles');
const dMoves = rd.rows.flatMap(x => x.set.moves.filter(Boolean));
const dSpd = ['Tailwind', 'Trick Room', 'Icy Wind', 'Electroweb', 'Thunder Wave', 'Bleakwind Storm', 'Glare', 'Nuzzle'];
ok(rd.searched, 'Doubles: the search runs');
ok(dMoves.includes('Fake Out'), `Doubles: someone brings Fake Out (${rd.rows.map(x => x.set.moves.join('/')).join(' | ')})`);
ok(dMoves.some(m => dSpd.includes(m)), 'Doubles: someone brings speed control');
ok(!dMoves.some(m => ['Stealth Rock', 'Spikes', 'Toxic Spikes', 'Defog', 'Rapid Spin'].includes(m)), 'Doubles: no hazards or hazard removal');
const PROT = ['Protect', 'Detect', 'Spiky Shield', "King's Shield", 'Baneful Bunker', 'Silk Trap', 'Burning Bulwark'];
const covered = rd.rows.filter(x => x.set.moves.some(m => PROT.includes(m) || ['Follow Me', 'Rage Powder'].includes(m)) || /^Choice |^Assault Vest$/.test(x.set.item)).length;
ok(covered >= 4, `Doubles: most of the team has Protect (or redirects, or holds a Choice item / Assault Vest that can't use it) (${covered} of 6)`);
const locked = rd.rows.filter(x => /^Choice |^Assault Vest$/.test(x.set.item)).length;
ok(locked <= 2, `Doubles: at most two locked into Choice / Assault Vest (${locked})`);
ok(rd.rows.some(x => x.set.moves.some(m => (data.recommend.meta[m] || {}).sp)), 'Doubles: at least one spread attack');
// the Doubles score itself: Fake Out and speed control count; a spread move that hits a partner who isn't immune costs
const dfit = (sets, opp) => vm.runInContext(`(() => { const t = __t.map(e => e); const parts = teamParts(t, __sets, __opp, true); return parts; })()`, Object.assign(ctx, { __t: dTeam, __sets: sets, __opp: opp }));
const base6 = [['Flare Blitz', 'Knock Off', 'Parting Shot', 'Protect'], ['Spore', 'Pollen Puff', 'Protect', 'Giga Drain'], ['Earthquake', 'Dragon Claw', 'Rock Slide', 'Protect'],
	['Bleakwind Storm', 'Heat Wave', 'Protect', 'Taunt'], ['Make It Rain', 'Shadow Ball', 'Nasty Plot', 'Protect'], ['Wood Hammer', 'Grassy Glide', 'U-turn', 'Protect']];
const pd = dfit(base6.map(m => ({ moves: m, item: '' })), dFoes);
ok(pd.noFakeOut < 0 && pd.noHazards === undefined && pd.noRemoval === undefined, `Doubles score: missing Fake Out costs, hazards don't count (${JSON.stringify(pd)})`);
const pd2 = dfit(base6.map((m, i) => ({ moves: i === 0 ? ['Fake Out', 'Flare Blitz', 'Knock Off', 'Parting Shot'] : i === 3 ? ['Bleakwind Storm', 'Tailwind', 'Protect', 'Taunt'] : m, item: '' })), dFoes);
ok(pd2.noFakeOut === undefined && pd2.noSpeedCtl === undefined, `Doubles score: Fake Out and Tailwind fill those needs (${JSON.stringify(pd2)})`);
ok(pd.allyHit < 0 || pd.allyHit > 0, `Doubles score: Garchomp's Earthquake is judged by whether partners are safe from it (${pd.allyHit})`);
ctx.__recW = undefined;
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
