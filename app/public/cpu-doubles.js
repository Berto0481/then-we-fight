// Claudio in Doubles: two Pokémon on the field, so a different game from Singles. Each of his options (from
// CPU.options in cpu.js) is re-scored for Doubles: Fake Out on a Pokémon's first turn only, Protect when it's
// threatened or a foe still has Fake Out (never twice in a row), Tailwind and Trick Room when they flip the speed,
// redirection (Follow Me, Rage Powder) to keep his partner safe, healing and buffs for his partner (Pollen Puff,
// Life Dew, Helping Hand, Coaching), weather for the teammates who use it, spread moves only when his partner is
// safe from them, Wide Guard against spread moves.
//   Easy: none of this. Normal: the basics (Fake Out timing, no Protect twice, don't hit his partner).
//   Hard: every rule, one Pokémon at a time. Expert: Hard's rules, and the two moves planned together (focus one foe
//   for a knockout, no wasted overkill, Helping Hand on the big hit, redirect while his partner sets up).
'use strict';
const DBL = {};
DBL.PROTECT = new Set(['protect', 'detect', 'spikyshield', 'kingsshield', 'banefulbunker', 'silktrap', 'burningbulwark', 'obstruct']);
DBL.REDIRECT = new Set(['followme', 'ragepowder']);
DBL.ALLY_HEAL = { pollenpuff: 0.5, healpulse: 0.5, floralhealing: 0.5 }; // a share of the partner's HP
DBL.ALLY_BUFF = new Set(['coaching', 'decorate', 'aromaticmist', 'howl', 'acupressure']);
DBL.WEATHER = { raindance: 'RainDance', sunnyday: 'SunnyDay', sandstorm: 'Sandstorm', snowscape: 'Snowscape', hail: 'Snowscape' };
DBL.WEATHER_USERS = { RainDance: ['Swift Swim', 'Rain Dish', 'Dry Skin', 'Hydration'], SunnyDay: ['Chlorophyll', 'Solar Power', 'Protosynthesis', 'Flower Gift', 'Harvest'],
	Sandstorm: ['Sand Rush', 'Sand Force'], Snowscape: ['Slush Rush', 'Ice Body'] };
DBL.WEATHER_TYPE = { RainDance: 'Water', SunnyDay: 'Fire' };
DBL.ABSORB = { Levitate: 'Ground', 'Earth Eater': 'Ground', 'Flash Fire': 'Fire', 'Well-Baked Body': 'Fire', 'Water Absorb': 'Water', 'Storm Drain': 'Water', 'Dry Skin': 'Water',
	'Volt Absorb': 'Electric', 'Lightning Rod': 'Electric', 'Motor Drive': 'Electric', 'Sap Sipper': 'Grass' };
DBL.SPEED_DROP = new Set(['icywind', 'electroweb', 'bulldoze', 'rocktomb', 'lowsweep', 'bleakwindstorm', 'scaryface']);

// the rulebook's numbers in one place (tuned in self-play: tools/claudio-arena.js with DW1 / DWLIST)
DBL.W = { foBase: 30, foDanger: 45, prAt: 0.5, prThreat: 40, prFakeOut: 18, twBase: 18, twSlow: 14, trBase: 25, trPer: 12, rdBase: 12, rdAlly: 40,
	allyHurt: 110, koThreat: 25, slowMul: 0.6, setupRisk: 22, overkill: 0.6, focusKO: 40, helping: 0.45, rdBig: 28 };
DBL.on = () => typeof CPU !== 'undefined' && !CPU.noDbl && CPU.lv() >= 1;
DBL.battle = () => HB && HB.battle && HB.battle.battle;
// his partner as the damage calc sees a target (the shape of the board's foes)
DBL.asTarget = p => p && !p.fainted && p.hp > 0 && {
	species: p.species.name, types: p.getTypes(), hp: p.hp / p.maxhp, fainted: false, level: p.level, boosts: { ...p.boosts }, status: p.status,
	tera: p.terastallized || null, ability: p.getAbility ? p.getAbility().name : null, st: CPU.baseStats(p.species.name),
};
// is his partner safe from this move (immune by type or ability, or Telepathy)?
DBL.partnerSafe = (type, ally) => {
	if (!ally) return true;
	const ab = ally.getAbility ? ally.getAbility().name : '';
	if (ab === 'Telepathy' || DBL.ABSORB[ab] === type) return true;
	return CPU.eff(type, ally.getTypes()) === 0;
};
DBL.foeTurns = i => { const B = DBL.battle(); const p = B && B.p1.active[i]; return p ? p.activeTurns : 9; };
DBL.foeMayFakeOut = board => board.foe.some((f, i) => f && !f.fainted && DBL.foeTurns(i) === 0 && (!CPU.seen.moves || !CPU.seen.moves[f.species] || CPU.seen.moves[f.species].length < 4 || CPU.seen.moves[f.species].includes('Fake Out')));
DBL.seenSpread = board => {
	const D = cpuDex();
	return board.foe.some(f => f && (CPU.seen.moves && CPU.seen.moves[f.species] || []).some(n => { const m = D.moves.get(n); return m && ['allAdjacentFoes', 'allAdjacent'].includes(m.target) && m.category !== 'Status'; }));
};
// speed: how many of his side's Pokémon (left alive) are slower than the foes on the field
DBL.slowerCount = board => {
	const foes = board.foe.filter(f => f && !f.fainted);
	if (!foes.length) return { slow: 0, fast: 0 };
	const fs = foes.reduce((a, f) => a + CPU.foeSpeed(f, false), 0) / foes.length;
	let slow = 0, fast = 0;
	for (const p of board.myTeam) { if (!p || p.fainted || p.hp <= 0) continue; if (CPU.speedOf(p, board) < fs) slow++; else fast++; }
	return { slow, fast };
};
DBL.weatherUsers = (board, w) => board.myTeam.filter(p => p && !p.fainted && p.hp > 0 && (DBL.WEATHER_USERS[w] || []).includes(p.getAbility().name)
	|| DBL.WEATHER_TYPE[w] && p && !p.fainted && p.hp > 0 && p.moveSlots.some(m => { const mv = cpuDex().moves.get(m.id); return mv && mv.type === DBL.WEATHER_TYPE[w] && mv.category !== 'Status'; })).length;
DBL.threatTo = (mon, board) => !mon ? 0 : board.foe.reduce((a, f) => a + (f && !f.fainted ? CPU.threat(f, mon, board) : 0), 0); // both foes can hit it

// the options for one slot, re-scored for Doubles (plus moves aimed at his partner)
DBL.options = (req, slot, board) => {
	const W = DBL.W;
	const lv = CPU.lv(), full = lv >= 2;
	const opts = CPU.options(req, slot, board, new Set());
	const me = board.mine[slot], ally = board.mine[1 - slot];
	const allyOk = ally && !ally.fainted && ally.hp > 0;
	const act = req.active[slot];
	if (!me || !act) return opts;
	const myHp = me.hp / me.maxhp, set = CPU.setFor(me);
	const threat = DBL.threatTo(me, board);
	const allyT = allyOk ? DBL.asTarget(ally) : null;
	const sp = full ? DBL.slowerCount(board) : null;
	const mySpe = CPU.speedOf(me, board), foesUp = board.foe.filter(f => f && !f.fainted);
	const faster = foesUp.every(f => board.trickRoom ? mySpe < CPU.foeSpeed(f, false) : mySpe > CPU.foeSpeed(f, true));
	const D = cpuDex();
	// moves aimed at his partner: heal it, buff it
	if (allyOk) act.moves.forEach((m, k) => {
		if (m.disabled || m.pp === 0) return;
		const id = m.id;
		if (DBL.ALLY_HEAL[id] || DBL.ALLY_BUFF.has(id) && m.target === 'adjacentAlly') opts.push({ choice: `move ${k + 1} ${slot === 0 ? -2 : -1}`, s: 0, mv: D.moves.get(id), f: null, ally: true });
	});
	// moves aimed at his partner (Helping Hand, Acupressure…) need the partner as their target, and nobody to aim at: no move
	for (const o of opts) if (o.mv && ['adjacentAlly', 'adjacentAllyOrSelf'].includes(o.mv.target) && /^move \d+( terastallize)?$/.test(o.choice)) {
		if (allyOk) o.choice = o.choice.replace(/^(move \d+)/, `$1 ${slot === 0 ? -2 : -1}`); else o.s = -999;
	}
	for (const o of opts) {
		const mv = o.mv;
		if (!mv) continue;
		const id = mv.id;
		// Fake Out / First Impression: only on its first turn out (after that it fails)
		if (id === 'fakeout' || id === 'firstimpression') {
			if (me.activeTurns > 0) { o.s = -60; continue; }
			if (id === 'fakeout' && o.f) {
				const immune = o.f.types.includes('Ghost') || ['Inner Focus', 'Shield Dust'].includes(o.f.ability) || board.terrain === 'psychicterrain' && !o.f.types.includes('Flying');
				const danger = Math.max(CPU.threat(o.f, me, board), allyOk ? CPU.threat(o.f, ally, board) : 0);
				o.s = immune ? -30 : o.s + W.foBase + Math.min(1, danger) * (full ? W.foDanger : 25);
			}
			continue;
		}
		// Protect: never twice in a row; worth it when threatened, or while a foe still has Fake Out
		if (DBL.PROTECT.has(id)) {
			const again = me.lastMove && DBL.PROTECT.has(me.lastMove.id) && me.volatiles && me.volatiles.stall;
			if (again) { o.s = -50; continue; }
			let s = 4;
			if (full) {
				if (threat >= myHp * W.prAt) s += W.prThreat * Math.min(1, threat / Math.max(0.1, myHp));
				if (DBL.foeMayFakeOut(board) && board.turn <= 1) s += W.prFakeOut;
				if (me.getAbility().name === 'Speed Boost' && me.activeTurns === 0) s += 30;
				if (board.foeSide.includes('tailwind') || board.trickRoom && sp && sp.fast > sp.slow) s += 8; // stall out their speed turns
			} else s += threat >= myHp ? 20 : 0;
			o.s = s;
			continue;
		}
		if (!full) {
			// Normal: just don't throw spread moves into his own partner
			if (mv.target === 'allAdjacent' && mv.category !== 'Status' && allyOk && !DBL.partnerSafe(mv.type, ally)) o.s -= 20;
			continue;
		}
		// ---- Hard and Expert
		if (id === 'tailwind') { o.s = board.mySide.includes('tailwind') ? -40 : board.trickRoom ? 2 : W.twBase + W.twSlow * Math.min(3, sp.slow) - 6 * sp.fast; continue; }
		if (id === 'trickroom') {
			const wantTR = sp.slow - sp.fast;
			o.s = board.trickRoom ? (wantTR < 0 ? 40 : -45) : (wantTR > 0 ? W.trBase + W.trPer * wantTR : -20);
			continue;
		}
		if (DBL.REDIRECT.has(id)) {
			if (!allyOk) { o.s = -20; continue; }
			const allyHp = ally.hp / ally.maxhp, allyThreat = DBL.threatTo(ally, board);
			const powder = id === 'ragepowder' && board.foe.every(f => !f || f.fainted || f.types.includes('Grass') || f.ability === 'Overcoat');
			o.s = powder ? -20 : W.rdBase + W.rdAlly * Math.min(1, allyThreat / Math.max(0.1, allyHp)) - (threat >= myHp ? 25 : 0);
			o.redirect = true;
			continue;
		}
		if (id === 'helpinghand') { o.s = allyOk ? 2 : -20; o.helping = true; continue; }
		if (DBL.ALLY_HEAL[id] && o.ally) { const h = ally.hp / ally.maxhp; o.s = h < 0.55 ? 30 + (1 - h) * 45 : -10; continue; }
		if (id === 'lifedew' || id === 'junglehealing') { const miss = (1 - myHp) + (allyOk ? 1 - ally.hp / ally.maxhp : 0); o.s = miss > 0.5 ? 20 + miss * 40 : 0; continue; }
		if (DBL.ALLY_BUFF.has(id)) { o.s = allyOk && ally.hp / ally.maxhp > 0.5 ? 14 : -10; continue; }
		if (id === 'wideguard') { o.s = DBL.seenSpread(board) ? 30 : 3; continue; }
		if (DBL.WEATHER[id]) { const w = DBL.WEATHER[id]; o.s = board.weather === w ? -20 : 6 + 14 * Math.min(3, DBL.weatherUsers(board, w)); continue; }
		if (mv.category !== 'Status') {
			// spread moves: what it costs his partner (none if it's safe or gone)
			if (mv.target === 'allAdjacent' && allyOk) {
				o.s += 15; // undo cpu.js's flat cost, then the real one
				if (!DBL.partnerSafe(mv.type, ally)) { const hurt = Math.min(1, CPU.damage(me, set, id, allyT, board)); o.allyHurt = hurt * W.allyHurt; o.s -= o.allyHurt; }
			}
			if (DBL.SPEED_DROP.has(id) && !board.trickRoom && sp.slow > sp.fast) o.s += 14;
			if (o.f) {
				o.d = CPU.damage(me, set, id, o.f, board);
				// a knockout counts more when that foe is the bigger danger to his side
				if (o.d >= o.f.hp) o.s += W.koThreat * Math.min(1, Math.max(CPU.threat(o.f, me, board), allyOk ? CPU.threat(o.f, ally, board) : 0));
			}
			// slower and likely to go down first: the attack may never happen
			if (!faster && threat >= myHp && (mv.priority || 0) <= 0) o.s *= W.slowMul;
		}
		// set-up: in Doubles both foes can hit it, so only when that's safe
		if (typeof CPU_SETUP !== 'undefined' && CPU_SETUP[id] && threat > myHp * 0.6) o.s -= W.setupRisk;
	}
	return opts;
};
// Expert: the two moves together
DBL.pairBonus = (a, b, board) => {
	const W = DBL.W;
	let s = 0;
	if (a.k !== undefined && a.k === b.k) return -1e9; // the same Pokémon can't come in twice
	const atk = o => o.mv && o.mv.category !== 'Status' && o.f;
	if (atk(a) && atk(b) && a.f === b.f) {
		const hp = a.f.hp, da = a.d || 0, db = b.d || 0;
		if (da >= hp || db >= hp) s -= Math.min(a.s, b.s) * W.overkill; // one alone knocks it out: the other is wasted there
		else if (da + db >= hp) s += W.focusKO; // together they knock it out
	}
	if (a.helping && atk(b)) s += b.s * W.helping; if (b.helping && atk(a)) s += a.s * W.helping;
	const big = o => o.mv && (typeof CPU_SETUP !== 'undefined' && CPU_SETUP[o.mv.id] || ['trickroom', 'tailwind'].includes(o.mv.id));
	if (a.redirect && big(b)) s += W.rdBig; if (b.redirect && big(a)) s += W.rdBig;
	if (a.allyHurt && b.mv && DBL.PROTECT.has(b.mv.id)) s += a.allyHurt; if (b.allyHurt && a.mv && DBL.PROTECT.has(a.mv.id)) s += b.allyHurt;
	if (a.mv && b.mv && DBL.PROTECT.has(a.mv.id) && DBL.PROTECT.has(b.mv.id)) s -= 15;
	if (a.mv && b.mv && ['tailwind', 'trickroom'].includes(a.mv.id) && ['tailwind', 'trickroom'].includes(b.mv.id)) s -= 50;
	if (a.mv && b.mv && a.mv.id === 'fakeout' && b.mv.id === 'fakeout' && a.f === b.f) s -= 40;
	if (a.redirect && b.redirect) s -= 30;
	return s;
};
// Expert's shortlist for the look-ahead: the best pairs by the rulebook (each slot's top options, paired)
DBL.shortlist = (req, board, n = 14) => {
	const slots = req.active.map((a, slot) => (board.mine[slot] && (board.mine[slot].fainted || board.mine[slot].hp <= 0)) ? null : DBL.options(req, slot, board));
	const top = l => l.slice().sort((x, y) => y.s - x.s).slice(0, 7);
	if (!slots[0] || !slots[1]) { const l = slots[0] || slots[1]; if (!l) return []; const one = top(l).slice(0, 6).map(o => slots[0] ? `${o.choice}, pass` : `pass, ${o.choice}`); return one; }
	const A = top(slots[0]), Bs = top(slots[1]), pairs = [];
	for (const a of A) for (const b of Bs) {
		if (/terastallize/.test(a.choice) && /terastallize/.test(b.choice)) continue;
		const v = a.s + b.s + DBL.pairBonus(a, b, board);
		if (v > -1e8) pairs.push([v, `${a.choice}, ${b.choice}`]);
	}
	return pairs.sort((x, y) => y[0] - x[0]).slice(0, n).map(x => x[1]);
};
DBL.choose = (req, board) => {
	const lv = CPU.lv(), noise = [60, 30, 3, 3][lv];
	const slots = req.active.map((a, slot) => (board.mine[slot] && (board.mine[slot].fainted || board.mine[slot].hp <= 0)) || (req.forceSwitch && !req.forceSwitch[slot]) ? null : DBL.options(req, slot, board));
	const pickOne = (opts, used) => { const ok = opts.filter(o => o.k === undefined || !used.has(o.k)); const i = CPU.best(ok, o => o.s); return ok[i]; };
	let picks;
	if (lv >= 3 && slots[0] && slots[1] && slots[0].length && slots[1].length) {
		const top = l => l.slice().sort((x, y) => y.s - x.s).slice(0, 10);
		const A = top(slots[0]), Bs = top(slots[1]);
		let best = null, bs = -Infinity;
		for (const a of A) for (const b of Bs) { const v = a.s + b.s + DBL.pairBonus(a, b, board) + Math.random() * noise; if (v > bs) { bs = v; best = [a, b]; } }
		picks = best;
	} else {
		// Normal and Hard: one at a time; Hard's second Pokémon takes the first one's move into account
		const used = new Set();
		picks = [];
		slots.forEach((opts, slot) => {
			if (!opts) { picks.push(null); return; }
			if (!opts.length) { picks.push({ choice: 'move 1' }); return; }
			const prev = slot === 1 && picks[0];
			const ok = opts.filter(o => o.k === undefined || !used.has(o.k));
			const i = CPU.best(ok, o => o.s + (lv >= 2 && prev && prev.mv !== undefined ? DBL.pairBonus(prev, o, board) : 0));
			const p = ok[i];
			if (p && p.k !== undefined) used.add(p.k);
			picks.push(p);
		});
	}
	let tera = false;
	return picks.map(p => {
		if (!p) return 'pass';
		let c = p.choice;
		if (/terastallize/.test(c)) { if (tera) c = c.replace(' terastallize', ''); tera = true; }
		return c;
	}).join(', ');
};
