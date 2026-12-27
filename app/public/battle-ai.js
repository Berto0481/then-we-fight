// The look-ahead battle AI ("Expert"). Every turn it tries each option it has (each move, with and without Tera, and
// each switch) against the opponent's likely replies, by playing that turn out on a copy of the battle in the real
// simulator, and scores where each one leaves it: HP and Pokémon left on both sides, boosts, status, hazards, and how
// the Pokémon now facing each other match up. It picks the option that does best against their good replies
// (cautious: their best reply counts more than their average one).
// env: { clone(battle), dmg(attacker, defender, moveName, field) → expected damage as a fraction of the defender's max HP,
//        field(battle), move(id) → { n, c (category), p (power) } | null, prio(moveName) → priority }
(function (root) {
	const STATUS_COST = { brn: 0.12, par: 0.12, tox: 0.15, psn: 0.06, slp: 0.22, frz: 0.25 };
	function makeExpertAI(env, opts = {}) {
		const K_REPLIES = opts.replies || 4, CAUTION = opts.caution ?? 0.1, SAMPLES = opts.samples || 2, BETA = opts.beta || 4;
		const foeOf = side => side === 'p1' ? 'p2' : 'p1';
		const alive = s => s.pokemon.filter(p => !p.fainted);
		const bestHit = (a, d, field) => {
			let best = 0;
			for (const s of a.moveSlots) { const m = env.move(s.id); if (m && m.c !== 'Status' && s.pp > 0) best = Math.max(best, env.dmg(a, d, m.n, field)); }
			return best;
		};
		const speed = p => p.getStat('spe', false, false) * (p.status === 'par' ? 0.5 : 1);
		// how good a battle position is for `side` (higher is better)
		function value(b, side) {
			const me = b[side], foe = b[foeOf(side)];
			if (b.ended) return b.winner === me.name ? 100 : b.winner === foe.name ? -100 : 0;
			const field = env.field(b);
			const sideVal = s => s.pokemon.reduce((a, p) => a + (p.fainted ? 0 : 0.3 + p.hp / p.maxhp - (STATUS_COST[p.status] || 0)), 0);
			let v = sideVal(me) - sideVal(foe);
			const boostVal = p => p && !p.fainted ? ['atk', 'spa', 'spe'].reduce((a, k) => a + Math.max(-2, Math.min(4, p.boosts[k])) * 0.08, 0) + ['def', 'spd'].reduce((a, k) => a + Math.max(-2, Math.min(4, p.boosts[k])) * 0.04, 0) : 0;
			const A = me.active[0], B = foe.active[0];
			v += boostVal(A) - boostVal(B);
			const haz = s => (s.sideConditions.stealthrock ? 0.06 : 0) + (s.sideConditions.spikes ? 0.04 * s.sideConditions.spikes.layers : 0) + (s.sideConditions.toxicspikes ? 0.04 : 0) + (s.sideConditions.stickyweb ? 0.05 : 0);
			v += (haz(foe) * alive(foe).length - haz(me) * alive(me).length) / 3;
			// the matchup on the field: who threatens whom, and who moves first
			if (A && B && !A.fainted && !B.fainted) {
				const ours = Math.min(1.2, bestHit(A, B, field) / Math.max(0.01, B.hp / B.maxhp)), theirs = Math.min(1.2, bestHit(B, A, field) / Math.max(0.01, A.hp / A.maxhp));
				const first = speed(A) > speed(B) ? 0.15 : speed(A) < speed(B) ? -0.15 : 0;
				v += 0.35 * (ours - theirs) + (ours >= 1 && theirs >= 1 ? first * 2 : first * 0.5);
			}
			return v;
		}
		// a quick switch choice (forced switches inside a look-ahead, and the opponent's switch replies)
		function quickSwitch(b, side, req) {
			const foe = b[foeOf(side)].active[0], field = env.field(b);
			let best = null, bestV = -Infinity;
			(req.side.pokemon || []).forEach((p, k) => {
				if (p.active || p.condition.endsWith(' fnt')) return;
				const mon = b[side].pokemon[k];
				if (!mon || mon.fainted) return;
				const taken = foe && !foe.fainted ? bestHit(foe, mon, field) : 0, dealt = foe && !foe.fainted ? bestHit(mon, foe, field) : 0;
				const v = dealt - 1.2 * taken + 0.3 * mon.hp / mon.maxhp + (foe && speed(mon) > speed(foe) ? 0.1 : 0);
				if (v > bestV) { bestV = v; best = `switch ${k + 1}`; }
			});
			return best;
		}
		function options(b, side) {
			const req = b[side].activeRequest;
			if (!req || req.wait) return [];
			if (req.teamPreview) return [];
			if (req.forceSwitch) { const out = []; (req.side.pokemon || []).forEach((p, k) => { if (!p.active && !p.condition.endsWith(' fnt')) out.push(`switch ${k + 1}`); }); return out; }
			const a = req.active && req.active[0];
			if (!a) return [];
			const out = [];
			a.moves.forEach((m, k) => {
				if (m.disabled) return;
				out.push(`move ${k + 1}`);
				if (a.canTerastallize) out.push(`move ${k + 1} terastallize`);
			});
			if (!a.trapped && !a.maybeTrapped) (req.side.pokemon || []).forEach((p, k) => { if (!p.active && !p.condition.endsWith(' fnt')) out.push(`switch ${k + 1}`); });
			return out.length ? out : ['default'];
		}
		// the opponent's likely replies: its strongest attacks, its best switch, and a boosting/status move if it has one
		function replies(b, side) {
			const all = options(b, side);
			if (all.length <= K_REPLIES) return all.length ? all : [''];
			if (!b[side].activeRequest.active) return all.slice(0, K_REPLIES); // a forced switch: a few of its switches
			const me = b[side].active[0], foe = b[foeOf(side)].active[0], field = env.field(b), req = b[side].activeRequest;
			if (!me || !foe) return all.slice(0, K_REPLIES);
			const scored = [];
			req.active[0].moves.forEach((m, k) => {
				if (m.disabled) return;
				const mv = env.move(m.id); if (!mv) return;
				const d = mv.c === 'Status' ? 0.25 : env.dmg(me, foe, mv.n, field);
				scored.push([d, `move ${k + 1}`]);
				if (req.active[0].canTerastallize && mv.c !== 'Status') scored.push([d * 1.1 - 0.05, `move ${k + 1} terastallize`]);
			});
			scored.sort((x, y) => y[0] - x[0]);
			const out = scored.slice(0, K_REPLIES - 1).map(x => x[1]);
			const sw = !req.active[0].trapped && quickSwitch(b, side, req);
			if (sw) out.push(sw); else if (scored[K_REPLIES - 1]) out.push(scored[K_REPLIES - 1][1]);
			return out;
		}
		function settle(c) { // forced switches after a faint inside the look-ahead
			for (let k = 0; k < 4 && !c.ended; k++) {
				let any = false;
				for (const s of ['p1', 'p2']) {
					const req = c[s].activeRequest;
					if (req && req.forceSwitch && !req.wait) { any = true; const sw = quickSwitch(c, s, req); if (!sw || !c.choose(s, sw)) c.choose(s, 'default'); }
				}
				if (!any) break;
			}
		}
		// both sides choose at once: a table of our options × their likely replies (each played on copies, with
		// SAMPLES different random seeds), their reply guessed from their own point of view, our best on average
		function choose(b, side) {
			const req = b[side].activeRequest;
			if (!req || req.wait) return null;
			if (req.teamPreview) return 'default';
			const mine = options(b, side);
			if (mine.length <= 1) return mine[0] || 'default';
			const foeSide = foeOf(side), foeReq = b[foeSide].activeRequest;
			const theirs = foeReq && !foeReq.wait ? replies(b, foeSide) : [null];
			const M = [];
			for (const o of mine) {
				const row = [];
				for (const r of theirs) {
					let sum = 0, n = 0;
					for (let k = 0; k < SAMPLES; k++) {
						const c = env.clone(b);
						if (k) for (let j = 0; j < k * 17; j++) c.prng.random(); // another roll of the dice: same battle, later random numbers
						if (!c.choose(side, o)) { sum = null; break; }
						if (r && !c.choose(foeSide, r)) c.choose(foeSide, 'default');
						settle(c);
						sum += value(c, side); n++;
					}
					row.push(sum == null ? null : sum / n);
				}
				M.push(row);
			}
			// their reply: what looks best for them against our options on average (softly: they're not sure either)
			const valid = M.map(row => row.every(v => v != null));
			const avgFor = j => { let a = 0, n = 0; M.forEach((row, i) => { if (valid[i]) { a += row[j]; n++; } }); return n ? a / n : 0; };
			const theirScore = theirs.map((r, j) => -avgFor(j));
			const top = Math.max(...theirScore);
			let q = theirScore.map(v => Math.exp(BETA * (v - top)));
			const qs = q.reduce((a, x) => a + x, 0); q = q.map(x => x / qs);
			let best = mine[0], bestScore = -Infinity;
			M.forEach((row, i) => {
				if (!valid[i]) return;
				const exp = row.reduce((a, v, j) => a + q[j] * v, 0), worst = Math.min(...row);
				const score = (1 - CAUTION) * exp + CAUTION * worst;
				if (score > bestScore) { bestScore = score; best = mine[i]; }
			});
			return best;
		}
		// ---------- Doubles: both Pokémon on each side choose at once ----------
		const aliveActive = s => s.active.filter(p => p && !p.fainted);
		const sideSpeed = (b, s) => { const a = aliveActive(b[s]); return a.length ? a.reduce((x, p) => x + speed(p), 0) / a.length : 0; };
		function valueD(b, side) {
			const me = b[side], foe = b[foeOf(side)];
			if (b.ended) return b.winner === me.name ? 100 : b.winner === foe.name ? -100 : 0;
			const field = env.field(b);
			const sideVal = s => s.pokemon.reduce((a, p) => a + (p.fainted ? 0 : 0.3 + p.hp / p.maxhp - (STATUS_COST[p.status] || 0)), 0);
			let v = sideVal(me) - sideVal(foe);
			const boostVal = p => p && !p.fainted ? ['atk', 'spa', 'spe'].reduce((a, k) => a + Math.max(-2, Math.min(4, p.boosts[k])) * 0.08, 0) + ['def', 'spd'].reduce((a, k) => a + Math.max(-2, Math.min(4, p.boosts[k])) * 0.04, 0) : 0;
			for (const p of me.active) v += boostVal(p);
			for (const p of foe.active) v -= boostVal(p);
			// speed control: Tailwind (turns left), Trick Room (good for the slower side)
			const tw = s => s.sideConditions.tailwind ? 0.12 * Math.min(4, s.sideConditions.tailwind.duration || 2) / 4 + 0.1 : 0;
			v += tw(me) - tw(foe);
			if (b.field.pseudoWeather.trickroom) { const d = sideSpeed(b, side) - sideSpeed(b, foeOf(side)); v += d < 0 ? 0.2 : d > 0 ? -0.2 : 0; }
			const scr = s => (s.sideConditions.reflect ? 0.08 : 0) + (s.sideConditions.lightscreen ? 0.08 : 0) + (s.sideConditions.auroraveil ? 0.12 : 0);
			v += scr(me) - scr(foe);
			// the field: what each of ours threatens and takes
			const A = aliveActive(me), B = aliveActive(foe);
			if (A.length && B.length) {
				let ours = 0, theirs = 0;
				for (const a of A) ours += Math.max(...B.map(d => Math.min(1.2, bestHit(a, d, field) / Math.max(0.01, d.hp / d.maxhp))));
				for (const d of B) theirs += Math.max(...A.map(a => Math.min(1.2, bestHit(d, a, field) / Math.max(0.01, a.hp / a.maxhp))));
				v += 0.25 * (ours - theirs);
				const sp = sideSpeed(b, side) - sideSpeed(b, foeOf(side)), trick = b.field.pseudoWeather.trickroom ? -1 : 1;
				v += 0.08 * Math.sign(sp * trick);
			}
			return v;
		}
		const NEEDS_TARGET = new Set(['normal', 'any', 'adjacentFoe']);
		const PROTECTS = new Set(['protect', 'detect', 'spikyshield', 'kingsshield', 'banefulbunker', 'silktrap', 'burningbulwark', 'obstruct']);
		// forced switches for every slot that needs one
		function switchesD(b, side, req) {
			const used = new Set(), foes = aliveActive(b[foeOf(side)]), field = env.field(b);
			return req.forceSwitch.map(must => {
				if (!must) return 'pass';
				let best = null, bestV = -Infinity;
				(req.side.pokemon || []).forEach((p, k) => {
					if (p.active || p.condition.endsWith(' fnt') || used.has(k)) return;
					const mon = b[side].pokemon[k];
					if (!mon || mon.fainted) return;
					const v = foes.reduce((a, f) => a + bestHit(mon, f, field) - 1.2 * bestHit(f, mon, field), 0) + 0.3 * mon.hp / mon.maxhp;
					if (v > bestV) { bestV = v; best = k; }
				});
				if (best === null) return 'pass';
				used.add(best); return `switch ${best + 1}`;
			}).join(', ');
		}
		function settleD(c) {
			for (let k = 0; k < 4 && !c.ended; k++) {
				let any = false;
				for (const s of ['p1', 'p2']) {
					const req = c[s].activeRequest;
					if (req && req.forceSwitch && !req.wait) { any = true; if (!c.choose(s, switchesD(c, s, req))) c.choose(s, 'default'); }
				}
				if (!any) break;
			}
		}
		// the other side's likely moves: for each of its two, its two best (attacks on the best target, Protect when
		// threatened, Fake Out on its first turn), as up to 4 pairs
		function repliesD(b, side) {
			const req = b[side].activeRequest;
			if (!req || req.wait) return [null];
			if (req.forceSwitch) return [switchesD(b, side, req)];
			const field = env.field(b), foes = b[foeOf(side)].active;
			const per = (req.active || []).map((a, j) => {
				const me = b[side].active[j];
				if (!a || !me || me.fainted) return [['pass', 0]];
				const out = [];
				const threat = foes.reduce((x, f) => x + (f && !f.fainted ? bestHit(f, me, field) : 0), 0) / Math.max(0.01, me.hp / me.maxhp);
				a.moves.forEach((m, k) => {
					if (m.disabled || m.pp === 0) return;
					const dm = b.dex.moves.get(m.id), mv = env.move(m.id);
					if (!dm) return;
					if (dm.id === 'fakeout') { if (me.activeTurns === 0) foes.forEach((f, t) => { if (f && !f.fainted) out.push([0.7 + bestHit(f, me, field) * 0.3, `move ${k + 1} ${t + 1}`]); }); return; }
					if (PROTECTS.has(dm.id)) { if (!(me.lastMove && PROTECTS.has(me.lastMove.id))) out.push([threat >= 1 ? 0.55 : 0.1, `move ${k + 1}`]); return; }
					if (dm.category === 'Status' || !mv) { out.push([0.12, `move ${k + 1}${NEEDS_TARGET.has(dm.target) ? ' 1' : ''}`]); return; }
					if (NEEDS_TARGET.has(dm.target)) {
						foes.forEach((f, t) => { if (!f || f.fainted) return; const d = env.dmg(me, f, mv.n, field), hp = f.hp / f.maxhp; out.push([Math.min(d, hp) + (d >= hp ? 0.35 : 0), `move ${k + 1} ${t + 1}`]); });
					} else {
						let sum = 0; for (const f of foes) if (f && !f.fainted) { const d = env.dmg(me, f, mv.n, field) * 0.75, hp = f.hp / f.maxhp; sum += Math.min(d, hp) + (d >= hp ? 0.35 : 0); }
						out.push([sum, `move ${k + 1}`]);
					}
				});
				out.sort((x, y) => y[0] - x[0]);
				return out.length ? out.slice(0, 2) : [['default', 0]];
			});
			if (per.length === 1) return per[0].map(x => x[1]);
			const pairs = [];
			for (const x of per[0]) for (const y of per[1]) pairs.push([x[0] + y[0], `${x[1]}, ${y[1]}`]);
			return pairs.sort((x, y) => y[0] - x[0]).slice(0, K_REPLIES).map(x => x[1]);
		}
		// mine: the pairs to try (from the Doubles rulebook's shortlist), each played against their likely pairs
		function chooseDoubles(b, side, mine) {
			if (!mine || !mine.length) return null;
			if (mine.length === 1) return mine[0];
			const foeSide = foeOf(side);
			const theirs = repliesD(b, foeSide);
			const M = [];
			for (const o of mine) {
				const row = [];
				for (const r of theirs) {
					let sum = 0, n = 0;
					for (let k = 0; k < SAMPLES; k++) {
						const c = env.clone(b);
						if (k) for (let j = 0; j < k * 17; j++) c.prng.random();
						if (!c.choose(side, o)) { sum = null; break; }
						if (r && !c.choose(foeSide, r)) c.choose(foeSide, 'default');
						settleD(c);
						sum += valueD(c, side); n++;
					}
					row.push(sum == null ? null : sum / n);
				}
				M.push(row);
			}
			const valid = M.map(row => row.every(v => v != null));
			if (!valid.some(Boolean)) return null;
			const avgFor = j => { let a = 0, n = 0; M.forEach((row, i) => { if (valid[i]) { a += row[j]; n++; } }); return n ? a / n : 0; };
			const theirScore = theirs.map((r, j) => -avgFor(j));
			const top = Math.max(...theirScore);
			let q = theirScore.map(v => Math.exp(BETA * (v - top)));
			const qs = q.reduce((a, x) => a + x, 0); q = q.map(x => x / qs);
			let best = null, bestScore = -Infinity;
			M.forEach((row, i) => {
				if (!valid[i]) return;
				const exp = row.reduce((a, v, j) => a + q[j] * v, 0), worst = Math.min(...row);
				const score = (1 - CAUTION) * exp + CAUTION * worst;
				if (score > bestScore) { bestScore = score; best = mine[i]; }
			});
			return best;
		}
		return { choose, value, chooseDoubles, valueD };
	}
	// Fair play: in a copy of the battle, replace what `foeSide` hasn't shown yet with guesses, so the look-ahead
	// never uses the other player's real hidden moves, item, ability, spread or Tera type, nor their choice this
	// turn, nor the battle's future random numbers.
	// info[k] (k = index in c[foeSide].pokemon) = { moves: [shown move names], item: shown?, ability: shown?,
	//   guess: { moves: [names], item, ability, evs, ivs, nature, tera } }
	function hideUnknown(c, foeSide, info) {
		const id = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
		const side = c[foeSide];
		c.prng = new c.prng.constructor(); // fresh dice
		if (side.clearChoice) side.clearChoice();
		side.team = side.team.slice();
		side.pokemon.forEach((p, k) => {
			const g = info[k];
			if (!g || !g.guess) return;
			const G = g.guess, known = new Set((g.moves || []).map(id));
			if (!p.transformed && G.moves && G.moves.length) {
				const keep = p.baseMoveSlots.filter(s => known.has(s.id));
				for (const n of G.moves) {
					if (keep.length >= 4) break;
					const m = c.dex.moves.get(n);
					if (!m || !m.exists || keep.some(s => s.id === m.id)) continue;
					const pp = c.calculatePP ? c.calculatePP(m, m.noPPBoosts ? 0 : 3) : Math.floor(m.pp * 8 / 5);
					keep.push({ move: m.name, id: m.id, pp, maxpp: pp, target: m.target, disabled: false, disabledSource: '', used: false });
				}
				if (keep.length) { p.baseMoveSlots = keep; p.moveSlots = keep.slice(); }
			}
			if (!g.item && p.item && G.item !== undefined) { p.item = id(G.item); p.itemState = c.initEffectState({ id: p.item, target: p }); }
			if (!g.ability && G.ability && p.ability === p.baseAbility && c.dex.abilities.get(G.ability).exists) {
				p.baseAbility = p.ability = id(G.ability); p.abilityState = c.initEffectState({ id: p.ability, target: p });
			}
			if (G.evs && G.nature) {
				const ti = side.team.indexOf(p.set); // the copy shares set objects with the real battle: swap in a new one, never edit it
				const ns = { ...p.set, evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0, ...G.evs }, ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31, ...(G.ivs || {}) }, nature: G.nature };
				p.set = ns; if (ti >= 0) side.team[ti] = ns;
				const st = c.spreadModify(p.species.baseStats, p.set);
				if (p.species.maxHP) st.hp = p.species.maxHP;
				const frac = p.maxhp ? p.hp / p.maxhp : 1;
				p.baseStoredStats = st;
				if (!p.transformed) for (const s in p.storedStats) p.storedStats[s] = st[s];
				if (!p.volatiles.dynamax) { p.baseMaxhp = p.maxhp = st.hp; if (p.hp > 0) p.hp = Math.max(1, Math.min(st.hp, Math.round(frac * st.hp))); }
				p.speed = p.storedStats.spe;
			}
			if (!p.terastallized && !g.tera && G.tera) { p.teraType = G.tera; if (p.canTerastallize) p.canTerastallize = G.tera; }
		});
		if (c.requestState && side.activeRequest) { // their options as they'd look with the guessed sets
			const r = c.getRequests(c.requestState)[c.sides.indexOf(side)];
			if (r) side.activeRequest = r;
		}
		return c;
	}
	makeExpertAI.hideUnknown = hideUnknown;
	root.makeExpertAI = makeExpertAI;
	if (typeof module !== 'undefined') module.exports = makeExpertAI;
})(typeof globalThis !== 'undefined' ? globalThis : this);
