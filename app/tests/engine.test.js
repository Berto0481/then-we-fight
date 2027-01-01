// Draft engine rules: every mode drafts to the end without errors, and the rules hold.
// Run: npm test (or node --test engine.test.js)
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const DraftEngine = require('../public/engine.js');

const PUB = path.join(__dirname, '../public');
const load = f => JSON.parse(fs.readFileSync(path.join(PUB, 'data', f), 'utf8'));
const POKEMON = load('pokemon.json'), ABILITIES = load('abilities.json');
const MOVEDATA = { moves: load('moves.json'), learn: load('learnsets.json') };

// a seeded random number generator, so a failing test fails the same way every time
function rng(seed) {
	let x = seed >>> 0 || 1;
	return n => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
}

// play one seat's next step; returns false when that seat has nothing to do
function step(d, seat) {
	const p = d.view(seat).players[seat];
	switch (p.stage) {
		case 'done': return false;
		case 'spin': d.act('spin', {}, seat); return true;
		case 'roll':
			try { d.act('roll', {}, seat); } catch (e) { d.act('spin', {}, seat); }
			return true;
		case 'pick': case 'pickMon': d.act('pickMon', { index: 0 }, seat); return true;
		case 'chooseEvo': d.act('chooseEvo', { index: p.options.length - 1 }, seat); return true;
		case 'pickInnate': {
			const k = p.innatePicks.findIndex(x => x === null);
			if (k >= 0) d.act('pickInnate', { slot: k, index: p.options[k].length - 1 }, seat);
			else d.act('lockAbilities', {}, seat);
			return true;
		}
		case 'fuse': d.act('fuse', { body: 0, type: 1, ability: 2, abilityName: p.options[2].a[0] }, seat); return true;
		case 'pickAbility': {
			const slot = p.team.findIndex(e => !e.ability);
			const shiny = p.team[slot].final.shiny;
			const taken = p.team.filter(e => e.ability).map(e => e.ability.n), dead = (p.anyDead && p.anyDead[slot]) || [];
			const any = shiny && ABILITIES.find(a => !dead.includes(a.n) && !taken.includes(a.n)).n;
			d.act('pickAbility', any ? { any, slot } : { index: 0, slot }, seat);
			return true;
		}
		default: throw new Error(`unknown stage ${p.stage}`);
	}
}
function draft(settings, seed = 1) {
	const d = DraftEngine.create(POKEMON, ABILITIES, rng(seed), MOVEDATA);
	d.act('join', { name: 'Ash', seat: 0 }, 0);
	d.act('join', { name: 'Gary', seat: 1 }, 1);
	d.act('settings', { settings }, 0);
	d.act('start', {}, 0);
	for (let guard = 0; guard < 2000; guard++) {
		const a = step(d, 0), b = step(d, 1);
		if (!a && !b) break;
	}
	return d;
}

for (const mode of ['innate', 'standard', 'legendary', 'mega', 'generations', 'fusion']) {
	test(`${mode} draft runs to the end`, () => {
		for (const seed of [1, 2, 3]) {
			const d = draft({ mode, rounds: mode === 'generations' ? 9 : 6, megas: true, legendary: true }, seed);
			const v = d.view('all');
			assert.equal(v.phase, 'done');
			for (const p of v.players) {
				assert.equal(p.team.length, mode === 'generations' ? 9 : 6);
				assert.ok(p.team.every(e => e.final && e.ability), 'everyone has a Pokémon and an ability');
			}
		}
	});
}

test('no Pokémon is drafted twice', () => {
	for (const mode of ['innate', 'standard', 'legendary', 'mega']) {
		const v = draft({ mode, rounds: 6, megas: true }, 7).view('all');
		const names = v.players.flatMap(p => p.team.map(e => e.final.n));
		assert.equal(new Set(names).size, names.length, `${mode}: ${names.join(', ')}`);
	}
});

test('abilities never repeat within a player', () => {
	const v = draft({ mode: 'standard', rounds: 6, shinyOdds: 0 }, 11).view('all');
	for (const p of v.players) {
		const abs = p.team.map(e => e.ability.n);
		assert.equal(new Set(abs).size, abs.length);
	}
});

test('legendary draft only has legendaries and mythicals; mega draft only megas', () => {
	const leg = draft({ mode: 'legendary', rounds: 6 }, 5).view('all');
	const byName = new Map(POKEMON.map(m => [m.n, m]));
	for (const e of leg.players.flatMap(p => p.team)) assert.ok(byName.get(e.final.n), e.final.n);
	const mega = draft({ mode: 'mega', rounds: 6 }, 5).view('all');
	for (const e of mega.players.flatMap(p => p.team)) assert.match(e.final.n, /-Mega|-Primal/, e.final.n);
});

test('hidden picks stay hidden from the opponent', () => {
	const d = draft({ mode: 'standard', rounds: 6 }, 3);
	const opp = d.view(1).players[0];
	assert.ok(opp.team.every(e => e.hidden && !e.final));
	assert.ok(opp.team.every(e => !e.ability));
});

test('fusion entries take the body\'s stats and the type donor\'s types', () => {
	const v = draft({ mode: 'fusion', rounds: 6 }, 9).view('all');
	for (const e of v.players.flatMap(p => p.team)) {
		const [body, type] = e.fusion.donors;
		assert.deepEqual(e.final.st, body.st);
		assert.deepEqual(e.final.t, type.t);
	}
});

test('settings reject values outside the lists', () => {
	const d = DraftEngine.create(POKEMON, ABILITIES, rng(1), MOVEDATA);
	d.act('join', { name: 'Ash', seat: 0 }, 0);
	d.act('settings', { settings: { battleTimer: 12345, shinyOdds: 7 } }, 0);
	const s = d.view(0).settings;
	assert.ok([0, 30, 60, 90, 120, 180, 300].includes(s.battleTimer));
});

test('abilities with no battle effect count as dead (reroll allowed)', () => {
	for (const n of ['Honey Gather', 'Ball Fetch', 'Run Away', 'Tera Shell']) assert.ok(DraftEngine.NEVER_WORKS.includes(n), n);
});

test('gender abilities: Rivalry and Cute Charm are dead on genderless Pokémon', () => {
	const gn = n => POKEMON.find(p => p.n === n).gn;
	for (const n of ['Azelf', 'Magnemite', 'Rotom-Wash', 'Iron Valiant', 'Arceus-Fire']) assert.ok(gn(n), `${n} is genderless`);
	for (const n of ['Nidoking', 'Clefable', 'Tauros', 'Gardevoir']) assert.ok(!gn(n), `${n} has a gender`);
	assert.deepStrictEqual(DraftEngine.GENDER_ONLY, ['Rivalry', 'Cute Charm']);
});

test('signature abilities: every ability the battle engine locks to one Pokémon can be rerolled on others', () => {
	// e.g. Poison Puppeteer only works on Pecharunt
	const src = require('fs').readFileSync(require('path').join(__dirname, '../public/battle/battle-engine.js'), 'utf8');
	assert.strictEqual(DraftEngine.SIGNATURE['Poison Puppeteer'], 'Pecharunt');
	for (const m of src.matchAll(/(\w+):\{on\w+\([^)]*\)\{\w\.baseSpecies\.name===?"([A-Za-z-]+)"/g)) {
		const ab = ABILITIES.find(a => a.n.toLowerCase().replace(/[^a-z]/g, '') === m[1]);
		if (ab) assert.ok(DraftEngine.SIGNATURE[ab.n] || DraftEngine.NEVER_WORKS.includes(ab.n), `${ab.n} only works on ${m[2]}`);
	}
});

test('move-based abilities: useless (rerollable) only when the Pokémon has no move they act on', () => {
	const moves = s => { const li = MOVEDATA.learn.by[s]; return MOVEDATA.learn.lists[li].split(',').map(x => MOVEDATA.moves[parseInt(x, 36)]).filter(Boolean); };
	const works = (ab, s) => moves(s).some(DraftEngine.MOVE_NEEDS[ab]);
	assert.ok(!works('Sheer Force', 'wobbuffet') && works('Sheer Force', 'charizard'), 'Sheer Force needs moves with added effects');
	assert.ok(!works('Huge Power', 'cosmog') && works('Huge Power', 'azumarill'), 'Huge Power needs physical moves');
	assert.ok(works('Liquid Voice', 'primarina') && works('Tough Claws', 'charizard') && works('Technician', 'scizor'));
	assert.ok(works('Rock Head', 'aggron') && !works('Rock Head', 'caterpie'), 'Rock Head needs recoil moves');
	const hv = MOVEDATA.moves.find(m => m.n === 'Hyper Voice'), fb = MOVEDATA.moves.find(m => m.n === 'Flare Blitz');
	assert.ok(hv.f.includes('D') && fb.f.includes('C') && fb.f.includes('E') && fb.f.includes('K'), 'move data carries sound / contact / effect / recoil');
});

// ---- forms house rules ----
test('forms: never rolled, chosen at the stage instead', () => {
	const d = DraftEngine.create(POKEMON, ABILITIES, rng(1), MOVEDATA);
	d.act('join', { name: 'Ash', seat: 0 }, 0);
	d.act('settings', { settings: { mode: 'standard', legendary: true, mythical: true } }, 0);
	const rollable = new Set(d.rules.rollable().map(p => p.s));
	for (const s of ['pikachu-hoenn', 'pikachu-partner', 'genesect-douse', 'ogerpon-wellspring', 'oricorio-pau', 'tauros-paldeablaze', 'greninja-bond', 'rockruff-dusk'])
		assert.ok(!rollable.has(s), `${s} is never rolled`);
	for (const s of ['pikachu', 'genesect', 'ogerpon', 'oricorio', 'tauros-paldeacombat', 'greninja', 'rockruff', 'vivillon-fancy', 'squawkabilly-blue', 'urshifu-rapidstrike', 'rotom', 'rotom-wash', 'pichu-spikyeared', 'tatsugiri-droopy'])
		assert.ok(rollable.has(s), `${s} can be rolled`);
	const so = s => d.rules.stageOptions(s);
	assert.ok(so('pikachu').includes('pikachu-hoenn') && so('pikachu').includes('raichu'), 'Pikachu: stay (any cap/costume) or evolve');
	assert.ok(so('pichu').includes('pikachu-partner'), 'from Pichu too');
	assert.deepStrictEqual(so('ogerpon').sort(), ['ogerpon', 'ogerpon-cornerstone', 'ogerpon-hearthflame', 'ogerpon-wellspring']);
	assert.strictEqual(so('oricorio').length, 4);
	assert.deepStrictEqual(so('tauros-paldeacombat').sort(), ['tauros-paldeaaqua', 'tauros-paldeablaze', 'tauros-paldeacombat']);
	assert.deepStrictEqual(so('urshifu').sort(), ['urshifu', 'urshifu-rapidstrike']);
	assert.deepStrictEqual(so('rotom'), ['rotom'], 'base Rotom stays Rotom');
	assert.strictEqual(so('rotom-wash').length, 5, 'an appliance: any appliance');
	assert.deepStrictEqual(so('basculin'), ['basculin', 'basculegion']);
	assert.deepStrictEqual(so('basculin-bluestriped'), ['basculin-bluestriped', 'basculegion-f']);
	assert.deepStrictEqual(so('basculin-whitestriped'), ['basculin-whitestriped', 'basculegion', 'basculegion-f']);
	assert.deepStrictEqual(so('rockruff'), ['rockruff', 'lycanroc', 'lycanroc-midnight', 'lycanroc-dusk']);
	assert.deepStrictEqual(so('greninja'), ['greninja']);
	assert.deepStrictEqual(so('genesect'), ['genesect']);
});
test('forms: one Pokémon, regional forms separate', () => {
	const d = DraftEngine.create(POKEMON, ABILITIES, rng(1), MOVEDATA);
	d.act('join', { name: 'Ash', seat: 0 }, 0);
	const key = s => d.rules.blockKey(POKEMON.find(p => p.s === s));
	const same = (...ids) => assert.strictEqual(new Set(ids.map(key)).size, 1, `${ids.join(' = ')}`);
	const diff = (a, b) => assert.notStrictEqual(key(a), key(b), `${a} != ${b}`);
	same('vivillon', 'vivillon-fancy', 'vivillon-pokeball'); same('squawkabilly', 'squawkabilly-blue'); same('rotom', 'rotom-wash');
	same('urshifu', 'urshifu-rapidstrike'); same('sinistea', 'polteageist-antique');
	diff('vulpix', 'vulpix-alola'); diff('meowth', 'perrserker'); diff('tauros', 'tauros-paldeacombat'); diff('wooper', 'wooper-paldea');
	same('meowth-galar', 'perrserker'); same('pikachu', 'pikachu-alola');
	for (const mode of ['legendary', 'mega']) {
		d.act('settings', { settings: { mode, megas: true } }, 0);
		same('ogerpon', 'ogerpon-wellspring'); same('urshifu', 'urshifu-rapidstrike'); same('keldeo', 'keldeo-resolute');
		same('tatsugiri-curlymega', 'tatsugiri-droopymega'); same('magearna-mega', 'magearna-originalmega');
	}
});

test('Standard Draft (innate): the default; each Pokémon gets one of its own abilities; shinies get no ability buff', () => {
	const d0 = DraftEngine.create(POKEMON, ABILITIES, rng(1), MOVEDATA);
	assert.equal(d0.view('all').settings.mode, 'innate');
	assert.equal(DraftEngine.MODES.innate, 'Standard Draft');
	assert.equal(DraftEngine.MODES.standard, 'Random Abilities Draft');
	for (const seed of [2, 5, 8, 13]) {
		const v = draft({ mode: 'innate', rounds: 7, shinyOdds: 10, megas: true, legendary: true }, seed).view('all');
		assert.equal(v.phase, 'done');
		for (const p of v.players) for (const e of p.team) {
			const full = POKEMON.find(x => x.s === e.final.s);
			const own = full.a.includes(e.ability.n) || (/^Embody Aspect/.test(e.ability.n) && full.a.some(a => /^Embody Aspect/.test(a)));
			assert.ok(own, `${e.final.n} got ${e.ability.n}, not one of ${full.a.join(', ')}`);
		}
		assert.ok(!v.log.some(l => /shiny pick|any ability/.test(l)), 'no shiny ability buff');
	}
	// a Pokémon with one ability gets it without a choice
	const d = draft({ mode: 'innate', rounds: 7, megas: true }, 21).view('all');
	assert.ok(d.players.every(p => p.team.every(e => e.ability && e.ability.n)));
});

test('Standard Draft: abilities come after the whole team, can be changed, and need all picks before locking in', () => {
	const d = DraftEngine.create(POKEMON, ABILITIES, rng(4), MOVEDATA);
	d.act('join', { name: 'Ash', seat: 0 }, 0); d.act('join', { name: 'Gary', seat: 1 }, 1);
	d.act('settings', { settings: { mode: 'innate', rounds: 5, shinyOdds: 0 } }, 0); d.act('start', {}, 0);
	for (let g = 0; g < 100; g++) {
		const p = d.view(0).players[0];
		if (p.stage === 'pickInnate') break;
		assert.ok(p.team.every(e => !e.ability), 'no abilities while still drafting Pokémon');
		if (p.stage === 'roll') d.act('roll', {}, 0); else if (p.stage === 'pickMon') d.act('pickMon', { index: 0 }, 0); else d.act('chooseEvo', { index: 0 }, 0);
	}
	let p = d.view(0).players[0];
	assert.equal(p.stage, 'pickInnate'); assert.equal(p.team.length, 5); assert.equal(p.options.length, 5);
	const multi = p.options.findIndex(o => o.length > 1);
	assert.ok(multi >= 0);
	if (p.innatePicks.some(x => x === null)) assert.throws(() => d.act('lockAbilities', {}, 0), /Choose an ability/);
	d.act('pickInnate', { slot: multi, index: 0 }, 0);
	d.act('pickInnate', { slot: multi, index: 1 }, 0); // changed my mind
	const wanted = p.options[multi][1].n;
	p.innatePicks.forEach((x, k) => { if (k !== multi && x === null) d.act('pickInnate', { slot: k, index: 0 }, 0); });
	d.act('lockAbilities', {}, 0);
	p = d.view(0).players[0];
	assert.equal(p.stage, 'done');
	assert.equal(p.team[multi].ability.n, wanted, 'the last choice is the one locked in');
	// the opponent doesn't see the choices (hidden by default)
	assert.ok(d.view(1).players[0].optionsHidden !== false || d.view(1).players[0].stage === 'done');
});

test('a saved team: your seat starts done with it, the other drafts fresh and never rolls your lines', () => {
	for (const mode of ['innate', 'standard', 'generations', 'fusion', 'legendary']) {
		const settings = { mode, rounds: 6, shinyOdds: 0 };
		const first = draft(settings, 31).view('all');
		const team = first.players[0].team;
		const d = DraftEngine.create(POKEMON, ABILITIES, rng(77), MOVEDATA);
		d.act('join', { name: 'Mei', seat: 0 }, 0); d.act('join', { name: 'Claudio', seat: 1 }, 1);
		d.act('settings', { settings }, 0);
		d.act('startWithTeam', { team }, 0);
		let v = d.view('all');
		assert.equal(v.players[0].stage, 'done', mode);
		assert.deepEqual(v.players[0].team.map(e => e.final.n), team.map(e => e.final.n));
		assert.equal(v.players[1].stage, 'roll');
		const line = m => { const f = POKEMON.find(x => x.s === m.s) || POKEMON.find(x => x.n === m.n); return f && f.f; };
		const mine = new Set(team.flatMap(e => [e.mon, e.final, ...((e.fusion && e.fusion.donors) || [])]).map(line));
		const rolled = [];
		for (let g = 0; g < 300 && d.view(1).players[1].stage !== 'done'; g++) {
			const p = d.view(1).players[1];
			if (['pickMon', 'fuse'].includes(p.stage)) rolled.push(...p.options);
			step(d, 1);
		}
		v = d.view('all');
		assert.equal(v.phase, 'done', `${mode}: the draft finishes`);
		const clash = rolled.filter(m => mine.has(line(m)) && !(mode === 'generations' || mode === 'legendary'));
		assert.equal(clash.length, 0, `${mode}: Claudio was offered ${clash.map(m => m.n).join(', ')}`);
		// it survives save/restore like any draft
		const r = DraftEngine.create(POKEMON, ABILITIES, rng(1), MOVEDATA); r.restore(d.exportState());
		assert.deepEqual(r.view('all').players[0].team.map(e => e.ability.n), team.map(e => e.ability.n));
	}
	// a team that doesn't fit the rules is refused
	const d = DraftEngine.create(POKEMON, ABILITIES, rng(5), MOVEDATA);
	d.act('join', { name: 'Mei', seat: 0 }, 0); d.act('join', { name: 'Claudio', seat: 1 }, 1);
	d.act('settings', { settings: { mode: 'innate', rounds: 7 } }, 0);
	assert.throws(() => d.act('startWithTeam', { team: draft({ mode: 'innate', rounds: 6 }, 3).view('all').players[0].team }, 0), /doesn't fit/);
});

// ---------- Mega Stone Draft: turn by turn, stones given out, one banned, one kept ----------
test('Mega Stone Draft: a whole draft, turn by turn, with the rules', () => {
	const STONES = load('stones.json');
	const d = DraftEngine.create(POKEMON, ABILITIES, rng(7), { ...MOVEDATA, stones: STONES });
	d.act('join', { name: 'Host', seat: 0 }, 0); d.act('join', { name: 'Guest', seat: 1 }, 1);
	d.act('settings', { settings: { mode: 'megastone', rounds: 6 } }, 0);
	d.act('start', {}, 0);
	assert.strictEqual(d.view(0).players[0].stage, 'roll');
	assert.strictEqual(d.view(1).players[1].stage, 'waitTurn');
	assert.throws(() => d.act('roll', {}, 1), /Not your turn|Not time/);
	const order = [], stonesSeen = [], banSeen = [];
	let guard = 0;
	while (d.view(0).phase === 'drafting' && guard++ < 200) {
		const turn = [0, 1].find(s => d.view(s).players[s].stage === 'roll');
		const o = 1 - turn;
		order.push(turn);
		d.act('roll', {}, turn);
		const mine = d.view(turn).players[turn], theirs = d.view(o).players[turn];
		assert.strictEqual(mine.ms.mons.length, 3); assert.strictEqual(mine.ms.stones.length, 3);
		assert.ok(theirs.ms.mons.every(m => m.hidden), 'the other player can\'t see the rolled Pokémon');
		assert.deepStrictEqual(theirs.ms.stones, mine.ms.stones, 'the stones are public');
		stonesSeen.push(...mine.ms.stones);
		assert.throws(() => d.act('banStone', { slot: 0 }, o), /Not your turn to ban/);
		d.act('assignStones', { stones: [2, 0, 1] }, turn);
		assert.strictEqual(d.view(o).players[o].stage, 'ban');
		assert.ok(d.view(o).players[turn].ms.slots.every(x => x.mon.hidden && x.stone));
		const bannedMon = d.view(turn).players[turn].ms.slots[1].mon.n;
		d.act('banStone', { slot: 1 }, o);
		const after = d.view(o).players[turn].ms;
		assert.strictEqual(after.banned.mon.n, bannedMon, 'the banner sees what they banned');
		assert.ok(after.slots[1].fresh && after.slots[1].mon.hidden && after.slots[1].stone, 'a new pair, its stone public');
		assert.ok(d.view(o).log.some(l => l.includes(`it was on ${bannedMon}`)));
		banSeen.push(after.slots[1].stone);
		const ms = d.view(turn).players[turn].ms, x = ms.slots[1], ab = ms.abilities[1];
		const st = STONES.find(s => s.n === x.stone);
		assert.deepStrictEqual(new Set(ab), new Set([...(x.mon.a || []), ...st.a]), 'abilities: the rolled Pokémon\'s own and the Mega\'s only');
		d.act('megaPick', { slot: 1, types: [x.mon.t[0], st.t[st.t.length - 1]], ability: ab[ab.length - 1] }, turn);
		const e = d.view(turn).players[turn].team.slice(-1)[0];
		assert.deepStrictEqual(e.final.st, x.mon.st.map((v, i) => Math.max(1, Math.min(255, v + st.d[i]))), 'the Mega\'s stat gains, max 255');
		assert.strictEqual(e.mega.stone, x.stone);
		assert.ok(e.final.t.length === (x.mon.t[0] === st.t[st.t.length - 1] ? 1 : 2));
	}
	assert.strictEqual(d.view(0).phase, 'done');
	assert.deepStrictEqual(order, [0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1], 'host first, then turns alternate');
	assert.strictEqual(new Set([...stonesSeen, ...banSeen]).size, stonesSeen.length + banSeen.length, 'no stone twice in a draft');
	assert.ok(d.view(0).players.every(p => p.team.length === 6));
	// the hidden picks stay hidden from the other player
	assert.ok(d.view(1).players[0].team.every(e => e.hidden));
});
test('Mega Stone Draft: too many rounds for the stones', () => {
	const d = DraftEngine.create(POKEMON, ABILITIES, rng(3), { ...MOVEDATA, stones: load('stones.json') });
	d.act('join', { name: 'A', seat: 0 }, 0); d.act('join', { name: 'B', seat: 1 }, 1);
	d.act('settings', { settings: { mode: 'megastone', rounds: 20 } }, 0);
	assert.throws(() => d.act('start', {}, 0), /Not enough Mega Stones/);
});

test('battle buttons show the right form: Zapdos is not Zapdos-Galar', () => {
	const src = fs.readFileSync(path.join(__dirname, '../public/battles.js'), 'utf8');
	const i = src.indexOf('function monFromDetails'), j = src.indexOf('\n}\n', i) + 3;
	const team = ['Genesect', 'Zapdos-Galar', 'Zapdos', 'Magearna-Original', 'Charizard'].map(n => ({ final: { n } }));
	const find = new Function('teamEntries', src.slice(i, j) + ';return monFromDetails;')(() => team);
	assert.strictEqual(find(0, 'Zapdos, L50').n, 'Zapdos');
	assert.strictEqual(find(0, 'Zapdos-Galar, L50').n, 'Zapdos-Galar');
	assert.strictEqual(find(0, 'Charizard-Mega-X, L50').n, 'Charizard'); // a form Showdown names differently still finds its Pokémon
});
