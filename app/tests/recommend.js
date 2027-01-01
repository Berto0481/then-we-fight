// ✨ Recommend: the team builder's auto-builder, checked on its own (Node, no browser): abilities shape the moves,
// EVs come from real level-50 numbers, the team gets priority and switching moves, Tera is planned for the team.
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
const PUB = path.join(__dirname, '../public/');
const J = f => JSON.parse(fs.readFileSync(PUB + 'data/' + f + '.json', 'utf8'));
const data = { pokemon: J('pokemon'), moves: J('moves'), items: J('items'), learnsets: J('learnsets'), recommend: J('recommend') };
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) failures++; };
const ctx = { console, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, __d: data };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(PUB + 'builder.js', 'utf8'), ctx);
vm.runInContext(fs.readFileSync(PUB + 'recommend.js', 'utf8'), ctx);
vm.runInContext(`BD = { moves: __d.moves, items: __d.items, learn: __d.learnsets, moveByName: new Map(__d.moves.map(m => [m.n.toLowerCase(), m])), itemByName: new Map(__d.items.map(i => [i.n.toLowerCase(), i])) };
	REC = { meta: __d.recommend.meta, sets: {}, nfe: new Set(__d.recommend.nfe) };`, ctx); // rules only (no Smogon sets), so the rules are what's tested
const mon = (n, ab, fusionTypes, donors) => { const m = data.pokemon.find(x => x.n === n); const f = fusionTypes ? { ...m, t: fusionTypes } : m;
	return { mon: m, final: f, ability: { n: ab || m.a[0], d: '' }, ...(donors ? { fusion: { body: n, type: donors[0], ab: donors[1], donors: [m, ...donors.map(d => data.pokemon.find(x => x.n === d))] } } : {}) }; };
const build = (team, opp = []) => { ctx.__t = team; ctx.__o = opp; return vm.runInContext(`(() => {
	S = { settings: { format: 'singles' }, players: [{ team: __t }, { team: __o }] };
	BUILD = { seat: 0, team: __t, sets: __t.map(e => ({ item: '', moves: ['', '', '', ''], nature: 'Serious', level: 50, tera: e.final.t[0], evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }, ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 } })) };
	const r = recommendTeam(); return __t.map((e, i) => ({ set: r.sets[i], why: r.why[i].join(' / ') }));
})()`, ctx); };
const L50 = (b, ev, nat = 1) => Math.floor((Math.floor((2 * b + 31 + Math.floor(ev / 4)) * 50 / 100) + 5) * nat);
const NAT = { Jolly: 1.1, Timid: 1.1, Hasty: 1.1, Naive: 1.1 };

const foes = ['Dragapult', 'Garchomp', 'Ferrothorn', 'Kingambit', 'Iron Valiant', 'Toxapex'].map(n => mon(n));
const team = [mon('Klefki', 'Prankster'), mon('Slowbro', 'Regenerator'), mon('Gengar', 'Cursed Body'), mon('Conkeldurr', 'Guts'), mon('Weavile', 'Pressure'), mon('Rotom-Wash', 'Levitate')];
const r = build(team, foes);
const by = n => r[team.findIndex(e => e.final.n === n)];
// abilities
const kl = by('Klefki').set.moves;
ok(kl.some(m => ['Thunder Wave', 'Will-O-Wisp', 'Taunt', 'Encore'].includes(m)), `Prankster: status moves that go first (${kl.join(', ')})`);
ok(by('Slowbro').set.moves.some(m => ['U-turn', 'Flip Turn', 'Teleport', 'Volt Switch', 'Parting Shot'].includes(m)), `Regenerator: a switching move (${by('Slowbro').set.moves.join(', ')})`);
ok(by('Conkeldurr').set.item === 'Flame Orb' && by('Conkeldurr').set.moves.includes('Facade'), `Guts: Flame Orb and Facade (${by('Conkeldurr').set.item}; ${by('Conkeldurr').set.moves.join(', ')})`);
ok(by('Rotom-Wash').set.item !== 'Air Balloon', 'Levitate: no Air Balloon (it already avoids Ground)');
// team roles
const prio = r.filter(x => x.set.moves.some(m => ['Bullet Punch', 'Mach Punch', 'Ice Shard', 'Sucker Punch', 'Aqua Jet', 'Shadow Sneak', 'Extreme Speed', 'Quick Attack', 'Vacuum Wave', 'Accelerock', 'Jet Punch', 'Grassy Glide'].includes(m)) || /goes first with Prankster/.test(x.why));
ok(prio.length >= 1, `the team has a priority move (${prio.length})`);
const piv = r.filter(x => x.set.moves.some(m => ['U-turn', 'Flip Turn', 'Teleport', 'Volt Switch', 'Parting Shot'].includes(m)));
ok(piv.length >= 1 && piv.length <= 3, `the team has 1-3 switching moves (${piv.length})`);
// EVs: real numbers
for (const x of r) { const t = Object.values(x.set.evs).reduce((a, b) => a + b, 0); if (t > 508 || Object.values(x.set.evs).some(v => v > 252 || v % 4)) ok(false, `EVs valid: ${JSON.stringify(x.set.evs)}`); }
ok(true, 'every spread is valid (multiples of 4, ≤252 each, ≤508 total)');
const wv = by('Weavile').set, wSpe = L50(125, wv.evs.spe, NAT[wv.nature] || 1), foeSp = foes.map(f => L50(f.final.st[5], 252, f.final.st[5] >= 70 ? 1.1 : 1));
ok(wSpe > Math.max(...foeSp.filter(s => s < L50(125, 252, 1.1))), `Weavile's Speed (${wSpe}) outspeeds every foe it can reach (${foeSp.join(', ')}): ${wv.nature} ${wv.evs.spe}`);
ok(!by('Gengar').set.moves.some(m => (data.moves.find(x => x.n === m) || {}).c === 'Physical' && m !== 'Foul Play') ? by('Gengar').set.ivs.atk === 0 : true, 'no physical attacks: 0 Attack IVs');
// Tera: planned for the team
const teras = r.map(x => x.set.tera), most = Math.max(...Object.values(teras.reduce((a, t) => (a[t] = (a[t] || 0) + 1, a), {})));
ok(most <= 2, `different Tera types across the team (${teras.join(', ')})`);
// fusions: the fused types and the donors' moves
const fz = [mon('Garchomp', 'Rough Skin', ['Water', 'Fairy'], ['Azumarill', 'Clefable']), mon('Dragonite'), mon('Scizor', 'Technician'), mon('Toxapex', 'Regenerator'), mon('Rotom-Wash'), mon('Weavile')];
const rf = build(fz, foes)[0];
ok(rf.set.moves.some(m => ['Liquidation', 'Play Rough', 'Aqua Tail', 'Waterfall', 'Moonblast'].includes(m)), `fusion: attacks of its new types get same-type power (${rf.set.moves.join(', ')})`);
const un = build([mon('Unown'), mon('Wobbuffet'), mon('Ditto')]);
ok(un.every(x => x.set.moves.filter(Boolean).length >= 1), `Pokémon whose only attack is Hidden Power still get a move (${un.map(x => x.set.moves.filter(Boolean).join('/')).join('; ')})`);
// two Pokémon that both want the same item (Meteor Beam users and Power Herb): never the same item twice
const mb = build([mon('Archaludon'), mon('Minior'), mon('Cradily'), mon('Iron Moth'), mon('Garchomp'), mon('Toxapex')].filter(e => e.final), foes);
const mbItems = mb.map(x => x.set.item).filter(Boolean);
ok(new Set(mbItems).size === mbItems.length, `two Meteor Beam users: each item once (${mb.map(x => `${x.set.item || '-'}: ${x.set.moves.filter(Boolean).join('/')}`).join('; ')})`);
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
